import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  AudioLines, CircleAlert, ClipboardCheck, Cross, FlaskConical,
  Grid2X2, HeartPulse, Mic, Phone, ReceiptText, ShieldCheck,
} from 'lucide-react'
import schemes from './data/schemes.json'
import { languages, schemeSummary, translator } from './i18n'
import { useVoiceAssistant } from './hooks/useVoiceAssistant'
import ReceiptCamera from './ReceiptCamera'
import ReceiptExplanation from './ReceiptExplanation'
import CareView, { DocumentExplanation } from './CareView'
import { Counter, Cover, LocalNote, Payments } from './Views'
import { CaseNameEditor, CaseSelector, Keypad, Modal, MoneyField, PaymentForm } from './ui'
import { categoryLabel } from './utils/categories'
import { careCheckupDate, careName, careProfileFields, latestHospital, prepareMedicine } from './utils/care'
import { isCareVoiceIntent } from './utils/careIntent.mjs'
import { answerPaymentField, canSkipSpokenPaymentField, fundingLabel, isSkipReply, nextPaymentField, paymentDraft, paymentQuestions, preparePayment } from './utils/payment'
import { isUnverified, parseIndianAmount, reconcileDischarge, sumAdvances } from './utils/reconcile'
import { coverAfterPayments, dischargeGapText, emptyState, findDeleteMatches, findReceiptTarget, makeNewCase, makeSample, money, readState, receiptPhoto, recordCoverClaim, removeActivePayments, removeCase, renameCase, stayName, STORAGE_KEY } from './utils/stay'
import { readDigits, safetyAlert, speechAction } from './utils/speech'
import { expireLiveResult, paymentPeriodTotal } from './utils/live'
import { confirmationReply, isBasicSkipReply } from './utils/voiceReplies'

const tabs = [
  { id: 'payments', icon: ReceiptText },
  { id: 'cover', icon: ShieldCheck },
  { id: 'counter', icon: ClipboardCheck },
  { id: 'care', icon: HeartPulse },
]

function voiceModalState(modal) {
  const payment = modal?.type === 'payment' ? modal : null
  const pendingDelete = modal?.type === 'deletePayments' && modal.title === 'deletePayment' ? modal : null
  return { modal, payment, pendingDelete, step: payment ? nextPaymentField(payment.draft) : null }
}

function BillReview({ modal, t, onClose, accept }) {
  const [finalBill, setFinalBill] = useState(modal.finalBill)
  const [deducted, setDeducted] = useState(modal.deducted)
  const valid = parseIndianAmount(finalBill) !== null && parseIndianAmount(deducted) !== null
  return <Modal title={t('reviewScan')} t={t} onClose={onClose}>
    <form className="dialog-form" onSubmit={(event) => {
      event.preventDefault()
      if (valid) accept({ finalBill, deducted })
    }}>
      <p>{t('scanReviewHelp')}</p>
      <MoneyField id="ocr-final" label={t('finalBill')} t={t} value={finalBill} onChange={setFinalBill} />
      <MoneyField id="ocr-deducted" label={t('deducted')} t={t} value={deducted} onChange={setDeducted} />
      <button className="action solid" type="submit" disabled={!valid}>{t('useAmounts')}</button>
    </form>
  </Modal>
}

export default function App() {
  const [state, setState] = useState(readState)
  const [view, setView] = useState('payments')
  const [caseEditor, setCaseEditor] = useState(null)
  const [modal, setModal] = useState(null)
  const [alert, setAlert] = useState(null)
  const [pending, setPending] = useState(null)
  const [notice, setNotice] = useState(null)
  const [dismissedLiveTranscript, setDismissedLiveTranscript] = useState(null)
  const [photoBusy, setPhotoBusy] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [careEdit, setCareEdit] = useState(null)
  const [careProfileDraft, setCareProfileDraft] = useState(null)
  const [careUpload, setCareUpload] = useState(null)
  const [careGemini, setCareGemini] = useState(false)
  const stateRef = useRef(state)
  const pendingRef = useRef(null)
  const voiceModalRef = useRef(null)
  pendingRef.current = pending
  voiceModalRef.current = voiceModalState(modal)
  const caseMenu = useRef(null)
  const camera = useRef(null)
  const ocrTask = useRef(null)
  const careProfileForm = useRef(null)
  const careVoiceRequest = useRef(null)
  const stay = state.stays.find(({ id }) => id === state.active)
  const t = translator(state.language)
  const stayLabel = stayName(stay, t)
  const editingCase = caseEditor === stay.id
  const lang = languages.find(({ id }) => id === state.language)?.speech ?? 'en-IN'
  const voice = useVoiceAssistant({ lang, onHeard: handleSpoken, shouldShowTranscript: (heard) => !getVoiceReply(heard) })
  const total = sumAdvances(stay.entries)
  const listening = voice.status === 'listening'
  const documentDraft = careUpload?.caseId === stay.id ? careUpload : { type: 'prescription', title: '' }

  useEffect(() => {
    document.documentElement.lang = state.language
  }, [state.language])

  useEffect(() => () => careVoiceRequest.current?.abort(), [stay.id, view, modal, state.language])

  useEffect(() => {
    const sync = (event) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return
      const next = readState()
      stateRef.current = next
      setState(next)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function commit(change) {
    try {
      const next = change(stateRef.current)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      stateRef.current = next
      setState(next)
      return true
    } catch {
      setNotice({ key: 'storageError' })
      return false
    }
  }

  function changeStay(id, update) {
    if (!stateRef.current.stays.some((item) => item.id === id)) return false
    return commit((current) => ({
      ...current, stays: current.stays.map((item) => item.id === id ? update(item) : item),
    }))
  }

  function cancelScan() {
    ocrTask.current?.abort()
    ocrTask.current = null
    setScanning(false)
  }

  function stage(action) {
    pendingRef.current = action
    setPending(action)
  }

  function setVoiceModal(next) {
    voiceModalRef.current = voiceModalState(next)
    setModal(next)
  }

  function resetEntry() {
    cancelScan()
    stage(null)
    voice.clearTranscript()
    setNotice(null)
    setVoiceModal(null)
    setCaseEditor(null)
  }

  function switchStay(value, { resetSample = false } = {}) {
    const latest = stateRef.current
    const hasSample = latest.stays.some(({ id }) => id === 'sample')
    const item = value === 'new' ? makeNewCase(latest.stays, crypto.randomUUID(), t)
      : value === 'sample' && (resetSample || !hasSample) ? makeSample(t) : null
    let stays = latest.stays
    if (item) {
      stays = item.id === 'sample' && hasSample
        ? stays.map((stay) => stay.id === 'sample' ? item : stay)
        : [...stays, item]
    }
    resetEntry()
    if (commit((current) => ({ ...current, active: item?.id ?? value, stays }))) {
      if (value === 'new') setCaseEditor(item.id)
      setView('payments')
      window.scrollTo(0, 0)
    }
  }

  function changeTab(tab) {
    setView(tab)
    window.scrollTo(0, 0)
  }

  function closeCaseEditor() {
    setCaseEditor(null)
    requestAnimationFrame(() => caseMenu.current?.querySelector('summary')?.focus())
  }

  function confirmCaseDeletion() {
    const latest = stateRef.current
    const target = latest.stays.find(({ id }) => id === modal.caseId)
    if (!target || target.id === 'sample'
      || stayName(target, t) !== modal.label || target.entries.length !== modal.count) return setModal(null)
    if (!commit((current) => removeCase(current, target.id, { allowInactive: true }))) return
    if (target.id === latest.active) {
      resetEntry()
      changeTab('payments')
    } else setModal(null)
  }

  function updateField(field, value) {
    changeStay(stay.id, (item) => ({ ...item, [field]: value }))
  }

  function paymentPrompt(draft, field = nextPaymentField(draft)) {
    const prompt = t(paymentQuestions[field] ?? '')
    const defaultLabel = { recipient: 'payeeBilling', funding: 'fundingOwn' }[field]
    return draft.voiceGuided && defaultLabel ? `${prompt} ${t('paymentSkipDefault', { value: t(defaultLabel) })}` : prompt
  }

  function openPayment(seed, keypad = false, fromPreview = false) {
    const draft = paymentDraft({ ...seed, hospitalName: seed?.hospitalName ?? latestHospital(activeStay()) })
    if (fromPreview) {
      draft.receipt = seed.receipt ?? ''
      draft.hospitalSkipped = true
    }
    cancelScan()
    stage(null)
    setNotice(null)
    voice.clearTranscript()
    setVoiceModal({ type: 'payment', caseId: stateRef.current.active, draft, keypad, entryId: seed?.entryId, fromPreview })
    changeTab('payments')
    const field = nextPaymentField(draft)
    if (voice.assistantActive && field) voice.speak(paymentPrompt(draft, field))
  }

  function openPad(field = null) {
    if (!field) return openPayment(undefined, true)
    cancelScan()
    setModal({ type: 'keypad', field, value: stay[field], caseId: stay.id })
  }

  function reviewPayment(payment, confirmed = false) {
    const current = voiceModalRef.current.payment
    if (!current || !payment || current.caseId !== stateRef.current.active) return
    const action = { action: 'payment', caseId: current.caseId, hospitalName: '', ...payment,
      payeeChoice: current.draft.payeeChoice, entryId: current.entryId,
      voiceGuided: current.draft.voiceGuided, hospitalSkipped: current.draft.hospitalSkipped }
    if (confirmed) {
      if (saveEntry(action)) setVoiceModal(null)
      return
    }
    setVoiceModal(null)
    queue(action)
  }

  function stageSpokenPayment(command) {
    const hasDetails = command.recipient || command.hospitalName || command.name || command.receipt || command.funding
    if (voice.assistantActive && !hasDetails) {
      return openPayment({ amount: command.amount, category: command.category, hospitalName: '', voiceGuided: true })
    }
    const fields = { ...command, recipient: command.recipient || t('payeeBilling'), funding: command.funding || 'own',
      hospitalName: command.hospitalName ?? latestHospital(activeStay()) }
    queue({ action: 'payment', ...preparePayment(fields) })
  }

  function editPayment() {
    const draft = pendingRef.current
    const current = activeStay()
    if (draft?.action === 'payment' && draft.caseId === current.id) return openPayment(draft, false, true)
    const entry = current.entries.at(-1)
    if (!entry) return announce('noPayments')
    openPayment({ ...entry, recipient: entry.recipient || t('payeeBilling'), funding: entry.funding || 'own', entryId: entry.id })
  }

  function fillSpokenPayment(heard, command) {
    const { payment: current, step } = voiceModalRef.current
    if (current?.caseId !== stateRef.current.active) return setVoiceModal(null)
    if (!current.draft.voiceGuided && isBasicSkipReply(heard) && !canSkipSpokenPaymentField(step, current.draft)) return cancelEntry()
    const draft = command?.action === 'confirm' || command?.action === 'addPayment' ? current.draft
      : answerPaymentField(current.draft, step, heard, command, t('payeeBilling'))
    const next = nextPaymentField(draft)
    if (!next) return reviewPayment(preparePayment(draft))
    setVoiceModal({ ...current, draft })
    if (voice.assistantActive) voice.speak(paymentPrompt(draft, next))
  }

  function announce(key, { amount, message } = {}) {
    setNotice({ key, amount, message })
    if (voice.assistantActive) voice.speak(message ?? `${t(key)}${amount == null ? '' : `. ${money.format(amount)}`}`)
  }

  function activeStay() {
    const latest = stateRef.current
    return latest.stays.find(({ id }) => id === latest.active)
  }

  function saveCareProfile(caseId, fields) {
    const profile = careProfileFields(fields)
    if (!Object.values(profile).some(Boolean)) return announce('careProfileEmpty')
    if (!changeStay(caseId, (item) => ({
      ...item, careProfiles: [...(item.careProfiles ?? []), { id: crypto.randomUUID(), ...profile }],
    }))) return false
    careProfileForm.current?.reset()
    setCareProfileDraft({ caseId, fields: {} })
    announce('careProfileSaved')
    return true
  }

  function careProfileInput(caseItem) {
    return careProfileDraft?.caseId === caseItem.id ? careProfileDraft.fields : caseItem.careProfiles?.at(-1)
  }

  function readCareProfileInput(caseItem) {
    return careProfileForm.current ? Object.fromEntries(new FormData(careProfileForm.current)) : careProfileInput(caseItem)
  }

  function saveMedicine(caseId, medicine) {
    const entry = { ...medicine, id: crypto.randomUUID(), startedAt: new Date().toISOString() }
    if (!changeStay(caseId, (item) => ({ ...item, medicines: [...(item.medicines ?? []), entry] }))) return false
    announce('medicineSaved')
    return true
  }

  function saveDocument(caseId, type, photo, title) {
    const entry = { id: crypto.randomUUID(), type, photo, title: careName(title), time: new Date().toISOString() }
    if (!changeStay(caseId, (item) => ({ ...item, documents: [...(item.documents ?? []), entry] }))) return false
    setCareUpload((current) => current?.caseId === caseId && current.type === type && current.title === title
      ? { ...current, title: '' } : current)
    if (stateRef.current.active === caseId) announce('documentSaved')
    return true
  }

  async function attachDocument(caseId, type, file, title) {
    try {
      saveDocument(caseId, type, await receiptPhoto(file), title)
    } catch {
      if (stateRef.current.active === caseId) announce('photoError')
    }
  }

  function openCareDocument(caseId, type, title, voiceCapture = false) {
    cancelScan()
    setModal({ type: 'camera', caseId, documentType: type, documentTitle: title, voiceCapture })
  }

  function askCareDocumentTitle(photo) {
    if (modal.caseId !== stateRef.current.active) return setModal(null)
    setModal({ type: 'nameCareDocument', caseId: modal.caseId, documentType: modal.documentType, photo })
    voice.clearTranscript()
    announce('askDocumentTitle')
    if (!voice.assistantActive) voice.speak(t('askDocumentTitle'))
  }

  function nameCareDocument(value) {
    if (modal.caseId !== stateRef.current.active) return setModal(null)
    const title = careName(value)
    if (!title) return
    if (saveDocument(modal.caseId, modal.documentType, modal.photo, title)) setModal(null)
    else setModal({ ...modal, titleSaveFailed: true })
  }

  function updateCareItem(caseId, collection, id, patch) {
    const records = stateRef.current.stays.find((item) => item.id === caseId)?.[collection]
    if (!records?.some((entry) => entry.id === id)) return false
    if (!changeStay(caseId, (item) => ({
      ...item,
      [collection]: patch ? item[collection].map((entry) => entry.id === id ? { ...entry, ...patch } : entry)
        : item[collection].filter((entry) => entry.id !== id),
    }))) return false
    setCareEdit((current) => current?.id === id && current.caseId === caseId ? null : current)
    const notices = {
      careProfiles: ['careProfileSaved', 'careProfileRemoved'],
      medicines: ['medicineSaved', 'medicineRemoved'],
      documents: ['documentSaved', 'documentRemoved'],
    }
    const key = notices[collection][patch ? 0 : 1]
    announce(key)
    return true
  }

  function applyCareVoice(command) {
    const current = activeStay()
    changeTab('care')
    switch (command.action) {
      case 'careProfile': {
        const value = command.field === 'lastCheckup' ? careCheckupDate(command.value) : careName(command.value)
        if (!value) return announce('checkupDateInvalid')
        const fields = careProfileFields({ ...readCareProfileInput(current), [command.field]: value })
        setCareProfileDraft({ caseId: current.id, fields })
        return
      }
      case 'saveCareProfile':
        return saveCareProfile(current.id, readCareProfileInput(current))
      case 'addMedicine': {
        const medicine = prepareMedicine(command.medicine)
        return medicine ? saveMedicine(current.id, medicine) : announce('medicineInvalid')
      }
      case 'renameMedicine':
      case 'editMedicine':
      case 'deleteMedicine': {
        const medicines = current.medicines ?? []
        const nameKey = (name) => careName(name).normalize('NFC').toLowerCase()
        const matches = command.target ? medicines.filter((item) => nameKey(item.name) === nameKey(command.target))
          : medicines.slice(-1)
        if (!matches.length) return announce('medicineNotFound')
        if (matches.length > 1) return announce('medicineAmbiguous')
        const [medicine] = matches
        if (command.action === 'deleteMedicine') return updateCareItem(current.id, 'medicines', medicine.id)
        if (command.action === 'renameMedicine') return updateCareItem(current.id, 'medicines', medicine.id, { name: careName(command.name) })
        const fields = Object.fromEntries(['dosage', 'tabletsTotal', 'perDay'].filter((field) => Object.hasOwn(command, field))
          .map((field) => [field, command[field]]))
        if (!Object.keys(fields).length) return setCareEdit({ caseId: current.id, id: medicine.id })
        const edit = prepareMedicine({ ...medicine, ...fields })
        return edit ? updateCareItem(current.id, 'medicines', medicine.id, edit) : announce('medicineInvalid')
      }
      case 'addCareDocument':
      case 'labelCareDocument': {
        const title = careName(command.title)
        setCareUpload({ caseId: current.id, type: command.type, title })
        if (command.action === 'addCareDocument') return openCareDocument(current.id, command.type, title, true)
        if (modal?.documentType === command.type && modal.caseId === current.id) setModal({ ...modal, documentTitle: title })
        return
      }
      case 'renameCareDocument':
      case 'deleteCareDocument': {
        const document = current.documents?.findLast((entry) => entry.type === command.type)
        if (!document) return announce('documentNotFound')
        const patch = command.action === 'renameCareDocument' ? { title: careName(command.title) } : undefined
        return updateCareItem(current.id, 'documents', document.id, patch)
      }
      default: return
    }
  }

  function findDocMatch(docs, query) {
    if (!docs?.length) return null
    const q = (query || '').toLowerCase().trim()
    if (!q) return docs.at(-1)
    const words = q.split(/\s+/).filter(Boolean)
    return docs.findLast((d) => {
      const hay = `${d.title || ''} ${d.type || ''}`.toLowerCase()
      return hay.includes(q) || words.some((w) => w.length > 2 && hay.includes(w))
    }) ?? docs.at(-1)
  }

  function findPaymentMatch(entries, query) {
    if (!entries?.length) return null
    const q = (query || '').toLowerCase().trim()
    if (!q) return entries.at(-1)
    return entries.findLast((e, i) =>
      String(i + 1) === q ||
      (e.recipient || '').toLowerCase().includes(q) ||
      (e.category || '').toLowerCase().includes(q) ||
      String(e.amount).includes(q) ||
      (e.receipt || '').toLowerCase().includes(q)
    ) ?? entries.at(-1)
  }

  async function resolveCareVoice(heard) {
    const caseId = stateRef.current.active
    const current = activeStay()
    const controller = new AbortController()
    careVoiceRequest.current = controller
    const caseContext = current ? {
      activeTab: view,
      activeCaseName: stayName(current, t),
      allCases: stateRef.current.stays.map((s) => ({ id: s.id, name: stayName(s, t) })),
      hospitalName: latestHospital(current),
      doctorNote: current.doctorNote || '',
      totalLogged: sumAdvances(current.entries),
      insured: current.insured,
      claimed: current.claimed,
      finalBill: current.finalBill,
      deducted: current.deducted,
      entries: current.entries.map((e, idx) => ({ number: idx + 1, amount: e.amount, recipient: e.recipient, category: e.category, funding: e.funding, hasPhoto: Boolean(e.photo), receipt: e.receipt })),
      medicines: (current.medicines ?? []).map(({ name, dosage, tabletsTotal, perDay }) => ({ name, dosage, tabletsTotal, perDay })),
      documents: (current.documents ?? []).map(({ id, type, title, time }) => ({ id, type, title, time })),
    } : null
    try {
      const result = await fetch('/api/voice-intent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: heard, language: state.language, caseContext }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      })
      const { intent } = result.ok ? await result.json() : {}
      if (controller.signal.aborted || stateRef.current.active !== caseId) return
      if (!intent) return setNotice({ key: 'tryAgain' })

      switch (intent.action) {
        case 'navigateTab':
          if (intent.tab) changeTab(intent.tab)
          return announce(intent.tab || 'payments', { message: intent.spokenReply })
        case 'switchCase': {
          const q = (intent.caseQuery || '').toLowerCase()
          const target = stateRef.current.stays.find((s) => stayName(s, t).toLowerCase().includes(q))
          if (target) {
            switchStay(target.id)
            return announce('payments', { message: intent.spokenReply || stayName(target, t) })
          }
          return announce('tryAgain', { message: intent.spokenReply })
        }
        case 'newCase':
          switchStay('new')
          if (intent.name) {
            const createdId = stateRef.current.active
            changeStay(createdId, (item) => renameCase(item, intent.name))
            setCaseEditor(null)
          }
          return announce('payments', { message: intent.spokenReply })
        case 'loadSample':
          switchStay('sample', { resetSample: true })
          return announce('loadSample', { message: intent.spokenReply })
        case 'showDocument': {
          changeTab('care')
          const doc = findDocMatch(current.documents, intent.documentQuery)
          if (!doc) return announce('documentNotFound', { message: intent.spokenReply })
          setModal({ type: 'photo', photo: doc.photo, title: doc.type })
          return announce('care', { message: intent.spokenReply || doc.title })
        }
        case 'explainDocument': {
          changeTab('care')
          const doc = findDocMatch(current.documents, intent.documentQuery)
          if (!doc) return announce('documentNotFound', { message: intent.spokenReply })
          setModal({ type: 'explainDocument', document: doc, gemini: careGemini })
          return announce('care', { message: intent.spokenReply || doc.title })
        }
        case 'showReceipt': {
          changeTab('payments')
          const entry = findPaymentMatch(current.entries, intent.paymentQuery)
          if (!entry?.photo) return announce('noPayments', { message: intent.spokenReply })
          setModal({ type: 'photo', photo: entry.photo })
          return announce('payments', { message: intent.spokenReply })
        }
        case 'explainReceipt': {
          changeTab('payments')
          const entry = findPaymentMatch(current.entries, intent.paymentQuery)
          if (!entry) return announce('noPayments', { message: intent.spokenReply })
          setModal({ type: 'explainReceipt', entry })
          return announce('payments', { message: intent.spokenReply })
        }
        case 'openCamera':
          if (intent.targetType === 'prescription' || intent.targetType === 'labReport') {
            changeTab('care')
            return openCareDocument(current.id, intent.targetType, intent.title || '', true)
          }
          return openCamera({ assign: true })
        case 'paymentDraft':
          if (intent.amount > 0) {
            return stageSpokenPayment({
              amount: intent.amount,
              recipient: intent.recipient,
              category: intent.category,
              funding: intent.funding,
            })
          }
          return openPayment(voice.assistantActive ? { voiceGuided: true } : undefined)
        case 'editPayment':
          return editPayment()
        case 'undoPayment':
          return undoPayment()
        case 'deletePayment':
          return requestVoiceDeletion(intent)
        case 'setCover':
          if (intent.insured != null) updateField('insured', String(intent.insured))
          if (intent.claimed != null) updateField('claimed', String(intent.claimed))
          return readCover()
        case 'readCover':
          return readCover()
        case 'readSchemes':
          changeTab('cover')
          return announce('schemes', { message: `${schemes.map((scheme) => `${scheme.name}. ${schemeSummary(scheme, state.language)}`).join(' ')} ${t('eligibility')}.` })
        case 'setDischarge':
          if (intent.finalBill != null) updateField('finalBill', String(intent.finalBill))
          if (intent.deducted != null) updateField('deducted', String(intent.deducted))
          return readDischarge()
        case 'readDischarge':
          return readDischarge()
        case 'saveDoctorNote':
          if (intent.note) changeStay(current.id, (item) => ({ ...item, doctorNote: intent.note }))
          changeTab('care')
          return announce('care', { message: intent.spokenReply })
        case 'answerQuery':
          return announce('total', { message: intent.spokenReply })
        default:
          if (isCareVoiceIntent(intent)) return applyCareVoice(intent)
      }
    } catch {
      if (controller.signal.aborted || stateRef.current.active !== caseId) return
    } finally {
      if (careVoiceRequest.current === controller) careVoiceRequest.current = null
    }
    setNotice({ key: 'tryAgain' })
  }

  function queue(action) {
    const caseId = stateRef.current.active
    stage({ ...action, caseId })
    setNotice(null)
    changeTab(action.action === 'payment' ? 'payments' : ['insured', 'claimed'].includes(action.field) ? 'cover' : 'counter')
    if (!voice.assistantActive) return
    const amount = action.action === 'payment' ? `${categoryLabel(action.category, t)}. ${money.format(action.amount)}.`
      : t('amountDigits', { label: t(action.field), digits: readDigits(action.amount, state.language) })
    const recipient = action.recipient ? `${t('recipient')} ${action.recipient}.` : ''
    const hospital = action.hospitalName ? `${t('hospital')} ${action.hospitalName}.` : ''
    const name = action.name ? `${t('patientOrPayee')} ${action.name}.` : ''
    const receipt = action.receipt ? `${t('receiptRef')}. ${readDigits(action.receipt, state.language)}.` : ''
    const funding = action.funding ? `${t('fundingSource')} ${fundingLabel(action.funding, t)}.` : ''
    voice.speak([amount, recipient, hospital, name, receipt, funding, t('sayYes')].filter(Boolean).join(' '))
  }

  function confirmEntry() {
    return saveEntry(pendingRef.current)
  }

  function saveEntry(draft) {
    if (!draft || draft.caseId !== stateRef.current.active) return
    const { action, caseId, amount, field, entryId } = draft
    const payment = action === 'payment' ? preparePayment(draft) : null
    if (action === 'payment' && !payment) return openPayment(draft)
    if (entryId && !activeStay().entries.some(({ id }) => id === entryId)) return cancelEntry()
    const saved = changeStay(caseId, (item) => {
      if (action !== 'payment') return { ...item, [field]: String(amount) }
      const entries = entryId
        ? item.entries.map((entry) => {
          if (entry.id !== entryId) return entry
          const updated = { ...entry, ...payment }
          if (!payment.hospitalName) delete updated.hospitalName
          return updated
        })
        : [...item.entries, { id: crypto.randomUUID(), ...payment, time: new Date().toISOString() }]
      return { ...item, entries }
    })
    if (!saved) return announce('storageError')
    stage(null)
    voice.clearTranscript()
    if (action === 'payment') announce('saved', { amount })
    else if (['insured', 'claimed'].includes(field)) readCover()
    else readDischarge()
    return true
  }

  function cancelEntry() {
    stage(null)
    voice.clearTranscript()
    setVoiceModal(null)
    announce('notSaved')
  }

  function undoPayment() {
    const current = activeStay()
    if (!current.entries.length) return announce('noPayments')
    if (!changeStay(current.id, (item) => ({ ...item, entries: item.entries.slice(0, -1) }))) return announce('storageError')
    changeTab('payments')
    voice.clearTranscript()
    announce('paymentUndone')
  }

  function confirmDeletion() {
    const deletion = voiceModalRef.current.modal
    if (deletion?.type !== 'deletePayments') return
    const current = activeStay()
    if (deletion.caseId !== current.id || !current.entries.some(({ id }) => deletion.ids.includes(id))) return rejectDeletion()
    if (!commit((current) => removeActivePayments(current, deletion.caseId, deletion.ids))) return
    setVoiceModal(null)
    voice.clearTranscript()
    const key = deletion.title === 'clearPayments' ? 'paymentsCleared' : 'deleted'
    setNotice({ key })
    voice.speak(t(key))
  }

  function askToDelete(ids, title, prompt) {
    cancelScan()
    setVoiceModal({ type: 'deletePayments', caseId: stateRef.current.active, ids, title, prompt })
    if (title === 'deletePayment' && voice.assistantActive) voice.speak(`${prompt} ${t('sayDeleteYesNo')}`)
  }

  function rejectDeletion() {
    const { pendingDelete } = voiceModalRef.current
    setVoiceModal(null)
    voice.clearTranscript()
    announce(pendingDelete ? 'deletionCancelled' : 'notDeleted')
  }

  function askToDeletePayment(entry) {
    askToDelete([entry.id], 'deletePayment',
      t('deletePaymentPrompt', { amount: money.format(entry.amount), payee: entry.recipient || t('payeeNotRecorded') }))
  }

  function requestVoiceDeletion(command) {
    const current = activeStay()
    const choices = findDeleteMatches(current.entries, command)
    changeTab('payments')
    voice.clearTranscript()
    if (choices.length === 0) return announce('noDeleteMatch')
    if (choices.length === 1) return askToDeletePayment(choices[0].entry)
    setVoiceModal({ type: 'chooseDeletion', caseId: current.id, choices })
    voice.speak(`${t('whichPayment')} ${choices.map(({ number, entry }) =>
      `${number}, ${entry.recipient || t('payeeNotRecorded')}`).join('. ')}.`)
  }

  function selectDeletion(number) {
    const { modal: selection } = voiceModalRef.current
    const current = activeStay()
    if (selection?.type !== 'chooseDeletion' || selection.caseId !== current.id) return rejectDeletion()
    const choice = selection.choices.find((item) => item.number === number)
    const entry = current.entries.find(({ id }) => id === choice?.entry.id)
    if (entry) askToDeletePayment(entry)
    else announce('noDeleteMatch')
  }

  function runAlert(type) {
    if (alert === 'emergency' || alert === type) return
    resetEntry()
    setAlert(type)
    const message = type === 'emergency' ? `${t('emergencyNow')}. ${t('ward')}` : `${t('distress')}. ${t('distressHelp')}.`
    voice.speak(message)
  }

  function toggleVoice() {
    if (voice.assistantActive) return voice.stop()
    if (!voice.supported) return openPad()
    window.scrollTo(0, 0)
    voice.clearTranscript()
    setNotice(null)
    voice.start()
  }

  function readCover() {
    changeTab('cover')
    const current = activeStay()
    const insured = parseIndianAmount(current.insured)
    const claimed = parseIndianAmount(current.claimed)
    if (insured === null || claimed === null) return announce('coverMissing')
    const amount = coverAfterPayments(insured, claimed, current.entries)
    announce('balance', { amount, message: t('coverSpeech', { amount: money.format(amount) }) })
  }

  function readDischarge() {
    changeTab('counter')
    const current = activeStay()
    const finalBill = parseIndianAmount(current.finalBill)
    const deducted = parseIndianAmount(current.deducted)
    if (finalBill === null || deducted === null) return announce('enterBoth', { message: t('dischargeVoiceHint') })
    const result = reconcileDischarge(sumAdvances(current.entries), finalBill, deducted)
    const key = result.hasDiscrepancy ? 'discrepancy' : 'match'
    const message = result.hasDiscrepancy
      ? `${t('logged')} ${money.format(result.loggedAdvances)}. ${t('deducted')} ${money.format(deducted)}. ${dischargeGapText(result.gap, t, current.entries)} ${t(key)}.`
      : t(key)
    announce(key, { amount: result.hasDiscrepancy ? result.gap : undefined, message })
  }

  function openCamera(selection = {}) {
    cancelScan()
    const current = activeStay()
    if (selection.assign && !current.entries.length) return announce('noPayments')
    const target = findReceiptTarget(current.entries, selection)
    setModal({ type: 'camera', caseId: current.id, target, selection })
    announce('cameraOpening')
  }

  function chooseReceiptPayment(photo) {
    const current = activeStay()
    if (current.id !== modal.caseId) return setModal(null)
    if (!current.entries.length) {
      setModal(null)
      return announce('noPayments')
    }
    const choices = current.entries.map((entry, index) => ({ entry, number: index + 1 }))
    setModal({ type: 'assignReceipt', caseId: current.id, photo, choices, selection: modal.selection, preferredId: modal.target?.id })
    voice.clearTranscript()
    announce('whichReceiptPayment')
  }

  function assignReceiptPhoto(number) {
    const current = activeStay()
    if (modal.caseId !== current.id) return setModal(null)
    const choice = modal.choices.find((item) => item.number === number)
    if (!current.entries.some(({ id }) => id === choice?.entry.id)) return announce('whichReceiptPayment')
    if (!savePhoto(current.id, choice.entry.id, modal.photo)) return announce('storageError')
    setModal(null)
    voice.clearTranscript()
    announce('photoUploaded')
  }

  function saveCameraPhoto(image) {
    const current = activeStay()
    const entryId = modal.target?.id
    if (modal.caseId !== current.id || !entryId || !findReceiptTarget(current.entries, { id: entryId })) return 'noPhotoTarget'
    if (!savePhoto(current.id, entryId, image)) return 'storageError'
    setModal(null)
    voice.clearTranscript()
    announce('photoUploaded')
  }

  function getVoiceReply(heard) {
    if (alert) return null
    const { modal: current, pendingDelete, payment, step } = voiceModalRef.current
    const caseId = stateRef.current.active
    if (pendingDelete?.caseId === caseId) return confirmationReply(heard, 'delete')
    if (current?.type === 'chooseDeletion' && current.caseId === caseId) {
      return confirmationReply(heard, 'delete') === 'rejectDeletion' ? 'rejectDeletion' : null
    }
    const pendingDraft = pendingRef.current
    if (!current && pendingDraft?.caseId === caseId) {
      return confirmationReply(heard, pendingDraft.action === 'payment' ? 'payment' : 'value')
    }
    if (payment?.caseId === caseId) {
      if (canSkipSpokenPaymentField(step, payment.draft) && isSkipReply(heard)) return 'skipPaymentField'
      if (payment.fromPreview && !step) return confirmationReply(heard, 'editedPayment')
    }
    return null
  }

  function handleSpoken(raw, final, negativeOnly = false) {
    const clean = raw.toLowerCase().replace(/[^a-z\u0900-\u097f\u0c00-\u0c7f\s]/g, '').trim();
    const isNo = confirmationReply(clean, 'delete') === 'rejectDeletion'
    if (isNo && final && !alert) {
      const { modal: current, pendingDelete } = voiceModalRef.current
      const caseId = stateRef.current.active
      const draft = pendingRef.current
      if (pendingDelete?.caseId === caseId) {
        console.debug('[voice] No → cancel payment deletion', { reply: clean, duringPrompt: negativeOnly })
        return rejectDeletion()
      }
      if (!current && draft?.action === 'payment' && draft.caseId === caseId) {
        console.debug('[voice] No → edit payment preview', { reply: clean, duringPrompt: negativeOnly })
        return editPayment()
      }
    }
    if (negativeOnly) return
    const heard = raw
    const urgent = safetyAlert(heard)
    if (final || urgent === 'emergency') careVoiceRequest.current?.abort()
    if (urgent === 'emergency' || (urgent && final)) return runAlert(urgent)
    const reply = getVoiceReply(heard)
    if (reply) {
      voice.clearTranscript()
      if (!final) return
      switch (reply) {
        case 'confirmDeletion': return confirmDeletion()
        case 'rejectDeletion': return rejectDeletion()
        case 'editPayment': return editPayment()
        case 'cancelValue': return cancelEntry()
        case 'confirmValue':
        case 'confirmPayment': return confirmEntry()
        case 'saveEditedPayment': return reviewPayment(preparePayment(voiceModalRef.current.payment.draft), true)
        case 'skipPaymentField': return fillSpokenPayment(heard)
        default: return
      }
    }
    if (!final) return

    const { modal } = voiceModalRef.current
    const cameraPhase = modal?.type === 'camera' ? camera.current?.phase() ?? 'opening' : null
    const paymentOpen = modal?.type === 'payment'
    const deletion = modal?.type === 'chooseDeletion' ? 'choose' : modal?.title === 'deletePayment' ? 'confirm' : null
    const receiptAssignment = modal?.type === 'assignReceipt'
    const command = speechAction(heard, { camera: cameraPhase, pending: Boolean(pendingRef.current) || paymentOpen,
      deletion, receiptAssignment, careCapture: view === 'care' && !modal })
    if (command?.action === 'stop') return voice.stop()
    if (alert) {
      if (command?.action === 'close') setAlert(null)
      return
    }
    if (modal?.type === 'nameCareDocument') {
      if (command?.action === 'close') return setModal(null)
      return nameCareDocument(heard)
    }
    if (deletion) {
      if (command?.action === 'confirmDeletion') confirmDeletion()
      if (command?.action === 'rejectDeletion') rejectDeletion()
      if (command?.action === 'chooseDeletion') selectDeletion(command.number)
      return
    }
    if (modal?.type === 'deletePayments' || modal?.type === 'deleteCase') return
    if (receiptAssignment) {
      if (command?.action === 'assignReceipt') return assignReceiptPhoto(command.number)
      if (command?.action === 'retake') return openCamera(modal.selection)
      if (command?.action === 'close') setModal(null)
      return
    }
    if (paymentOpen) {
      if (modal.draft.voiceGuided && isSkipReply(heard)) return fillSpokenPayment(heard, command)
      if (['cancel', 'close'].includes(command?.action)) return cancelEntry()
      if (command?.action === 'editPayment') return
      if (command?.action === 'careProfile' && command.field === 'hospitalName'
        && nextPaymentField(modal.draft) === 'hospitalName') return fillSpokenPayment(heard, command)
      if (!command || ['payment', 'confirm', 'addPayment'].includes(command.action)) return fillSpokenPayment(heard, command)
    }
    if (!cameraPhase && pendingRef.current?.action === 'payment' && isBasicSkipReply(heard)
      && (!pendingRef.current.voiceGuided || command?.action !== 'cancel')) return cancelEntry()
    if (command?.action === 'close') return setVoiceModal(null)
    if (cameraPhase) {
      if (modal?.documentType) {
        const careCommand = speechAction(heard)
        if (careCommand?.action === 'labelCareDocument' && careCommand.type === modal.documentType) return applyCareVoice(careCommand)
      }
      if (command?.action === 'cameraHint') camera.current?.hint()
      else if (command) camera.current?.[command.action]?.()
      return
    }
    if (!command) {
      if (!modal && !pendingRef.current) return resolveCareVoice(heard)
      return setNotice({ key: 'tryAgain' })
    }
    if (modal) setVoiceModal(null)
    if (isCareVoiceIntent(command)) return applyCareVoice(command)
    switch (command.action) {
      case 'addPayment': return openPayment(voice.assistantActive ? { voiceGuided: true } : undefined)
      case 'payment': return stageSpokenPayment(command)
      case 'set': return queue(command)
      case 'confirm': return confirmEntry()
      case 'cancel': return cancelEntry()
      case 'undoPayment': return undoPayment()
      case 'editPayment': return editPayment()
      case 'deleteLastPayment': return requestVoiceDeletion({ number: activeStay().entries.length })
      case 'deletePayment': return requestVoiceDeletion(command)
      case 'captureCareDocument':
        return openCareDocument(stay.id, command.type ?? documentDraft.type, command.title ?? '', true)
      case 'openCamera': return openCamera({ receipt: command.receipt, assign: true })
      case 'care': return changeTab('care')
      case 'paymentSummary':
        return announce(command.period, { amount: paymentPeriodTotal(activeStay().entries, command.period) })
      case 'payments':
        changeTab('payments')
        return announce('total', { amount: total, message: t('careTotalSpeech', { amount: money.format(total) }) })
      case 'schemes':
        changeTab('cover')
        return announce('schemes', { message: `${schemes.map((scheme) => `${scheme.name}. ${schemeSummary(scheme, state.language)}`).join(' ')} ${t('eligibility')}.` })
      case 'cover': return readCover()
      case 'claim': {
        const { insured, amount, source } = command
        const claim = { id: crypto.randomUUID(), insured, amount, source, time: new Date().toISOString() }
        if (!changeStay(activeStay().id, (item) => recordCoverClaim(item, claim))) return announce('storageError')
        return readCover()
      }
      case 'insurance':
        if (!changeStay(activeStay().id, (item) => ({ ...item, insured: String(command.insured), claimed: String(command.claimed) }))) return announce('storageError')
        return readCover()
      case 'counter': return readDischarge()
      case 'discharge':
        if (!changeStay(activeStay().id, (item) => ({ ...item, finalBill: String(command.finalBill), deducted: String(command.deducted) }))) return announce('storageError')
        return readDischarge()
      case 'help': return announce('listeningHint')
    }
  }

  function savePhoto(caseId, entryId, photo) {
    const item = stateRef.current.stays.find(({ id }) => id === caseId)
    if (!item?.entries.some((entry) => entry.id === entryId)) return false
    return changeStay(caseId, (current) => ({
      ...current, entries: current.entries.map((entry) => entry.id === entryId ? { ...entry, photo } : entry),
    }))
  }

  async function attach(entryId, file) {
    const caseId = stay.id
    setPhotoBusy(entryId)
    try {
      const photo = await receiptPhoto(file)
      if (savePhoto(caseId, entryId, photo) && stateRef.current.active === caseId) announce('photoUploaded')
    } catch {
      if (stateRef.current.active === caseId) setNotice({ key: 'photoError' })
    } finally {
      setPhotoBusy((current) => current === entryId ? null : current)
    }
  }

  async function scan(file) {
    const controller = new AbortController()
    const caseId = stay.id
    ocrTask.current = controller
    setScanning(true)
    try {
      const { scanBill } = await import('./utils/ocr')
      const values = await scanBill(file, controller.signal)
      if (ocrTask.current !== controller || stateRef.current.active !== caseId) return
      setModal({ type: 'ocr', caseId, ...values })
    } catch {
      if (!controller.signal.aborted) setNotice({ key: 'scanFailed' })
    } finally {
      if (ocrTask.current === controller) {
        ocrTask.current = null
        setScanning(false)
      }
    }
  }

  function wipe() {
    resetEntry()
    try {
      localStorage.removeItem(STORAGE_KEY)
      const next = emptyState()
      stateRef.current = next
      setState(next)
      setView('payments')
      setNotice({ key: 'wiped' })
    } catch {
      setNotice({ key: 'storageError' })
    }
  }

  const noticeText = notice && (notice.amount === undefined && notice.message ? notice.message : `${t(notice.key)}${notice.amount == null ? '' : ` · ${money.format(notice.amount)}`}`)
  const awaitingConfirmation = pending?.caseId === stay.id
  const draftSummary = awaitingConfirmation && `${t(pending.field ?? 'addPayment')} · ${money.format(pending.amount)}`
  const deletionPrompt = modal?.type === 'chooseDeletion' ? t('whichPayment') : modal?.title === 'deletePayment'
    ? `${modal.prompt}${voice.assistantActive ? ` ${t('sayDeleteYesNo')}` : ''}` : null
  const confirmationDialog = ['deletePayments', 'deleteCase', 'wipe'].includes(modal?.type)
  const noticeInHeadline = Boolean(notice && !voice.transcript?.interim && !deletionPrompt && !awaitingConfirmation && !confirmationDialog)
  const dismissLiveNotice = useEffectEvent((shownNotice) => {
    if (notice !== shownNotice || !noticeInHeadline) return
    setDismissedLiveTranscript(voice.transcript)
    setNotice((current) => current === shownNotice ? null : current)
  })
  useEffect(() => {
    if (noticeInHeadline) return expireLiveResult(notice.key, () => dismissLiveNotice(notice))
  }, [notice, noticeInHeadline])

  const liveTranscript = voice.transcript !== dismissedLiveTranscript ? voice.transcript?.text : null
  const prompt = voice.transcript?.interim ? voice.transcript.text : deletionPrompt || draftSummary || noticeText || liveTranscript || t('prompt')
  const fallback = ['micBlocked', 'voiceFailed'].includes(voice.status)
  const hint = t(!voice.supported ? 'commandFallback' : fallback ? 'fallback' : voice.assistantActive ? 'listeningHint' : 'voiceHint')
  const closeModal = () => setModal(null)

  return (
    <div className="frame max-w-md mx-auto min-h-dvh">
      <header className="top-bar">
        <div className="brand-row">
          <div className="brand"><span className="brand-mark"><Cross size={22} strokeWidth={2.7} aria-hidden="true" /></span>
            <div><h1>Care Tally</h1><p>{t('ledger')}</p></div>
          </div>
          <div className="language-pill" role="group" aria-label="Language">
            {languages.map(({ id, label }) => <button key={id} type="button" lang={id} aria-pressed={id === state.language}
              onClick={() => { voice.clearTranscript(); commit((current) => ({ ...current, language: id })) }}>{label}</button>)}
          </div>
        </div>
        <div className="case-row">
          <div className="case-control">
            {editingCase ? <CaseNameEditor key={stay.id} name={stayLabel}
              label={t('stayName')} required t={t} onClose={closeCaseEditor}
              onAccept={(value) => {
                if (stateRef.current.active !== stay.id || !changeStay(stay.id, (item) => renameCase(item, value))) return
                closeCaseEditor()
              }} /> : <CaseSelector menu={caseMenu} stay={stay} stays={state.stays} t={t} onSelect={switchStay}
              onEdit={() => setCaseEditor(stay.id)}
              onDelete={(item) => setModal({ type: 'deleteCase', caseId: item.id, label: item.label, count: item.entries.length })} />}
          </div>
          <button type="button" className="sample-button" onClick={() => switchStay('sample', { resetSample: true })}><FlaskConical size={16} aria-hidden="true" />{t('loadSample')}</button>
        </div>
      </header>

      <main className="workspace">
        <section className="live-card" aria-label={t('live')}>
          <div className="live-top">
            <h2><span className="stage-mark"><AudioLines size={20} aria-hidden="true" /></span>{t('live')}</h2>
            <span className={`voice-status ${listening ? 'is-listening' : ''}`} role="status">
              {listening ? <span className="wave" aria-hidden="true"><i /><i /><i /></span> : <span className="status-dot" aria-hidden="true" />}{t(voice.status)}
            </span>
          </div>
          <div className="live-copy" aria-live={voice.assistantActive ? 'off' : 'polite'} aria-atomic="true">
            <p className="live-prompt">{prompt}</p>
            {awaitingConfirmation ? <div className="stage-review"><div>
              <p>{voice.assistantActive ? t('sayYes') : `${t('confirm')} ✓`}</p>
              {pending.action === 'payment' && <p>{t('previewCategory')}: {categoryLabel(pending.category, t)}</p>}
              {pending.recipient && <p>{t('recipient')}: {pending.recipient}</p>}
              {pending.hospitalName && <p>{t('hospital')}: {pending.hospitalName}</p>}
              {pending.name && <p>{t('patientOrPayee')}: {pending.name}</p>}
              {pending.receipt && <p>{t('receiptNumber')}: <span className="numeric">{pending.receipt}</span></p>}
              {pending.funding && <p>{t('fundingSource')}: {fundingLabel(pending.funding, t)}</p>}
            </div><div className="review-actions">
              {pending.action === 'payment' && <button type="button" onClick={editPayment}>{t('editPayment')}</button>}
              <button type="button" onClick={cancelEntry}>{t('cancel')}</button>
            </div></div> : <p className="live-hint">{hint}</p>}
            {noticeText && noticeText !== prompt && notice.key !== 'tryAgain' && <p className="live-hint">{noticeText}</p>}
          </div>
          <div className="utility-chips">
            <button className="utility" onClick={() => openPad()}><Grid2X2 size={15} aria-hidden="true" />{t('keypad')}</button>
          </div>
          {!voice.supported && <form className="mt-2 flex gap-2" onSubmit={(event) => {
            event.preventDefault()
            const input = event.currentTarget.elements.namedItem('command')
            if (!input.value.trim()) return
            handleSpoken(input.value, true)
            input.value = ''
          }}>
            <input className="utility min-w-0 grow" type="search" name="command" aria-label={t('typeCommand')}
              placeholder={t('typeCommand')} autoComplete="off" />
            <button className="utility" type="submit">{t('runCommand')}</button>
          </form>}
          {voice.installable && <button className="utility mt-2" type="button" onClick={voice.installOfflineVoice}>{t('installOfflineVoice')}</button>}
        </section>

        <nav className="segments care-tabs" aria-label="Stay views">
          {tabs.map(({ id, icon: Icon }) => <button key={id} type="button" aria-pressed={view === id} aria-controls="stay-view"
            onClick={() => changeTab(id)}><Icon size={17} aria-hidden="true" />{t(id)}</button>)}
        </nav>

        <div id="stay-view">
          {view === 'payments' && <Payments stay={stay} total={total} t={t} openPad={() => openPayment()} attach={attach}
            photoBusy={photoBusy} undoPayment={undoPayment} openCamera={(id) => openCamera({ id })}
            deletePayment={askToDeletePayment}
            clearPayments={() => askToDelete(stay.entries.map(({ id }) => id), 'clearPayments',
              t('clearPaymentsPrompt', { count: stay.entries.length, total: money.format(total) }))}
            viewPhoto={(photo) => { cancelScan(); setModal({ type: 'photo', photo }) }}
            explainReceipt={(entry) => { cancelScan(); setModal({ type: 'explainReceipt', entry }) }} />}
          {view === 'cover' && <Cover stay={stay} t={t} language={state.language} updateField={updateField} openPad={openPad} />}
          {view === 'counter' && <Counter stay={stay} t={t} updateField={updateField} openPad={openPad}
            scan={scan} scanning={scanning} />}
          {view === 'care' && <CareView key={stay.id} stay={stay} t={t} language={state.language}
            profileForm={careProfileForm} profileDraft={careProfileInput(stay)} documentDraft={documentDraft}
            onDocumentDraft={(draft) => setCareUpload({ caseId: stay.id, ...draft })}
            editingId={careEdit?.caseId === stay.id ? careEdit.id : undefined}
            onEdit={(id) => setCareEdit(id ? { caseId: stay.id, id } : null)}
            onUpdate={(collection, id, patch) => updateCareItem(stay.id, collection, id, patch)}
            onGemini={setCareGemini}
            onProfile={(fields) => saveCareProfile(stay.id, fields)}
            onSaveDoctorNote={(doctorNote) => changeStay(stay.id, (item) => ({ ...item, doctorNote }))}
            onMedicine={(medicine) => saveMedicine(stay.id, medicine)}
            onPhoto={(file) => attachDocument(stay.id, documentDraft.type, file, documentDraft.title)}
            onCamera={() => openCareDocument(stay.id, documentDraft.type, documentDraft.title)}
            onView={(document) => setModal({ type: 'photo', photo: document.photo, title: document.type })}
            onExplain={(document, gemini) => setModal({ type: 'explainDocument', document, gemini })}
            onNotice={announce} speak={(message) => { if (!voice.speak(message)) announce('offlineSpeechMissing') }} />}
        </div>
        <LocalNote t={t} wipe={() => { cancelScan(); setModal({ type: 'wipe' }) }} />
      </main>

      <footer className="thumb-dock">
        <button className={`dock-action${awaitingConfirmation ? ' is-confirming' : ''}`} type="button"
          onClick={awaitingConfirmation ? confirmEntry : () => openPayment()}>
          {awaitingConfirmation ? `${t('confirm')} ✓` : `+ ${t('dockAddPayment')}`}
        </button>
        <button className="mic-button" type="button" aria-live="polite" aria-pressed={voice.assistantActive} onClick={toggleVoice}>
          <Mic size={27} strokeWidth={2.1} aria-hidden="true" /><span>{t(voice.assistantActive ? 'stopMic' : voice.supported ? 'mic' : 'keypad')}</span>
        </button>
        <button className="dock-emergency" type="button" onClick={() => runAlert('emergency')}>
          <Phone size={17} aria-hidden="true" /><span>{t('emergency')} <span className="numeric">108</span></span>
        </button>
      </footer>

      {alert ? <Modal title={t(alert === 'emergency' ? 'emergencyNow' : 'distress')} t={t} onClose={() => setAlert(null)} alert>
        <CircleAlert className="alert-symbol" size={38} aria-hidden="true" />
        <p>{t(alert === 'emergency' ? 'ward' : 'distressHelp')}</p>
        <div className="call-links">
          {(alert === 'emergency' ? ['108', '112'] : ['14416', '112']).map((number) => <a className="action" href={`tel:${number}`} key={number}>
            <Phone size={21} aria-hidden="true" />{t('call')} <span className="numeric">{number}</span>
          </a>)}
        </div>
        <button className="dismiss-alert" onClick={() => setAlert(null)}>{t('dismiss')}</button>
      </Modal> : modal?.type === 'camera' ? <ReceiptCamera ref={camera} t={t} target={modal.target}
        transcript={voice.transcript?.interim ? voice.transcript.text : null}
        documentType={modal.documentType} onClose={closeModal} onPrompt={announce}
        onUpload={modal.documentType ? (image) => {
          if (modal.caseId !== stateRef.current.active) return closeModal()
          if (!saveDocument(modal.caseId, modal.documentType, image, modal.documentTitle)) return 'storageError'
          closeModal()
        } : saveCameraPhoto}
        onPhotoReady={modal.documentType && modal.voiceCapture && !modal.documentTitle ? askCareDocumentTitle
          : modal.selection?.assign ? chooseReceiptPayment : undefined} />
        : modal?.type === 'nameCareDocument' ? <Modal title={t('documentTitle')} t={t} onClose={closeModal}>
          <form className="dialog-form" onSubmit={(event) => {
            event.preventDefault()
            nameCareDocument(new FormData(event.currentTarget).get('title'))
          }}>
            <p>{t('askDocumentTitle')}</p>
            <input className="utility" name="title" aria-label={t('documentTitle')} autoFocus maxLength={120} required />
            {modal.titleSaveFailed && <p role="alert">{t('storageError')}</p>}
            <div className="dialog-actions">
              <button className="action solid" type="submit">{t('save')}</button>
              <button className="action" type="button" onClick={closeModal}>{t('cancel')}</button>
            </div>
          </form>
        </Modal>
        : modal?.type === 'payment' ? <PaymentForm draft={modal.draft} t={t} keypad={modal.keypad} voice={voice} toggleVoice={toggleVoice}
          prompt={voice.transcript?.interim ? voice.transcript.text : paymentPrompt(modal.draft)}
          onClose={cancelEntry} onSkip={() => fillSpokenPayment('Skip')}
          onChange={(field, value) => {
            const { payment } = voiceModalRef.current
            if (payment) setVoiceModal({ ...payment, draft: { ...payment.draft, [field]: value } })
          }}
          onAccept={reviewPayment} />
        : modal?.type === 'keypad' ? <Keypad modal={modal} t={t} onClose={closeModal} onAccept={(amount) => {
        if (modal.caseId !== stateRef.current.active) return closeModal()
        if (changeStay(modal.caseId, (item) => ({ ...item, [modal.field]: String(amount) }))) closeModal()
      }} /> : modal?.type === 'ocr' ? <BillReview modal={modal} t={t} onClose={closeModal} accept={(values) => {
        if (modal.caseId !== stateRef.current.active || changeStay(modal.caseId, (item) => ({ ...item, ...values }))) closeModal()
      }} /> : modal?.type === 'photo' ? <Modal title={t(modal.title ?? 'photoAttached')} t={t} onClose={closeModal}>
        <img className="receipt-photo" src={modal.photo} alt={t(modal.title ?? 'photoAttached')} />
      </Modal> : modal?.type === 'explainReceipt' ? <ReceiptExplanation entry={modal.entry} t={t} onClose={closeModal} />
        : modal?.type === 'explainDocument' ? <DocumentExplanation document={modal.document} language={state.language} gemini={modal.gemini} t={t} onClose={closeModal} />
        : modal?.type === 'assignReceipt' ? <Modal title={t('whichReceiptPayment')} t={t} onClose={closeModal}>
          {voice.assistantActive && <p>{t('sayReceiptPayment')}</p>}
          <div className="dialog-form">{modal.choices.map(({ entry, number }) =>
            <button key={entry.id} className={`action numeric${entry.id === modal.preferredId ? ' solid' : ''}`}
              type="button" onClick={() => assignReceiptPhoto(number)}>
              {String(number).padStart(2, '0')} · {money.format(entry.amount)} · {entry.recipient || t('payeeNotRecorded')}
              {isUnverified(entry) && <span className="stamp">UNVERIFIED</span>}
            </button>)}
          </div>
          <button className="action" type="button" onClick={() => openCamera(modal.selection)}>{t('retake')}</button>
        </Modal>
        : modal?.type === 'chooseDeletion' ? <Modal title={t('whichPayment')} t={t} onClose={rejectDeletion}>
        <div className="dialog-form">{modal.choices.map(({ entry, number }) =>
          <button key={entry.id} className="action numeric" type="button" onClick={() => selectDeletion(number)}>
            {number} · {money.format(entry.amount)} · {entry.recipient || t('payeeNotRecorded')}
          </button>)}
        </div>
      </Modal> : modal?.type === 'deleteCase' ? <Modal title={t('deleteCase')} t={t} onClose={closeModal}>
        <p>{t('deleteCasePrompt', { label: modal.label, count: modal.count })}</p>
        <div className="dialog-actions">
          <button className="action" type="button" onClick={closeModal}>{t('no')}</button>
          <button className="action danger" type="button" onClick={confirmCaseDeletion}>{t('yes')}</button>
        </div>
      </Modal> : modal?.type === 'deletePayments' ? <Modal title={t(modal.title)} t={t} onClose={rejectDeletion}>
        <p className="numeric">{deletionPrompt || modal.prompt}</p>
        <div className="dialog-actions">
          <button className="action" type="button" onClick={rejectDeletion}>{t('no')}</button>
          <button className="action danger" type="button" onClick={confirmDeletion}>{t('yes')}</button>
        </div>
      </Modal> : modal?.type === 'wipe' ? <Modal title={t('wipe')} t={t} onClose={closeModal}>
        <p>{t('wipeText')}</p><div className="dialog-actions"><button className="action" onClick={closeModal}>{t('cancel')}</button>
          <button className="action danger" onClick={wipe}>{t('wipe')}</button></div>
      </Modal> : null}
    </div>
  )
}