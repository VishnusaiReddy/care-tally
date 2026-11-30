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
import { Counter, Cover, dischargeShareUrl, dischargeSummary, LocalNote, Payments } from './Views'
import { CaseNameEditor, CaseSelector, Keypad, Modal, ModalVoice, MoneyField, PaymentForm } from './ui'
import { categoryLabel } from './utils/categories'
import { careCheckupDate, careName, careProfileFields, latestHospital, medicineRunway, prepareMedicine, tabletsRemaining } from './utils/care'
import { isCareVoiceIntent } from './utils/careIntent.mjs'
import { answerPaymentField, applyNumberKey, canSkipSpokenPaymentField, fundingLabel, isSkipReply, nextPaymentField, paymentDraft, paymentQuestions, preparePayment, suggestedPayee } from './utils/payment'
import { isUnverified, parseIndianAmount, reconcileDischarge, sumAdvances } from './utils/reconcile'
import { coverAfterPayments, dischargeGapText, emptyState, findDeleteMatches, findReceiptTarget, makeNewCase, makeSample, money, paymentLookupText, paymentMatches, readState, receiptPhoto, recordCoverClaim, removeActivePayments, removeCase, renameCase, stayName, STORAGE_KEY } from './utils/stay'
import { findCareDocument, readDigits, receiptReference, safetyAlert, speechAction } from './utils/speech'
import { expireLiveResult, paymentPeriodTotal, paymentsInPeriod } from './utils/live'
import { confirmationReply, isNegativeReply } from './utils/voiceReplies'

const tabs = [
  { id: 'payments', icon: ReceiptText },
  { id: 'cover', icon: ShieldCheck },
  { id: 'counter', icon: ClipboardCheck },
  { id: 'care', icon: HeartPulse },
]

function spokenKey(heard) {
  const text = heard.trim().replace(/[!?।]+$/u, '')
  if (/^(?:backspace|delete (?:the |last )?digit|remove (?:the |last )?digit)\.?$/iu.test(text)) return 'delete'
  if (/^(?:(?:press|enter) )?(?:decimal(?: point)?|point)$/iu.test(text)) return '.'
  const key = text.match(/^(?:press|digit)\s+(.+?)\.?$/iu)
  const digit = key && receiptReference(key[1])
  return digit && /^\d$/u.test(digit) ? digit : null
}

function voiceModalState(modal) {
  const payment = modal?.type === 'payment' ? modal : null
  const pendingDelete = modal?.type === 'deletePayments' && modal.title === 'deletePayment' ? modal : null
  return { modal, payment, pendingDelete, step: payment ? nextPaymentField(payment.draft) : null }
}

function BillReview({ modal, t, onClose, accept, onChange }) {
  const { finalBill, deducted } = modal
  const valid = parseIndianAmount(finalBill) !== null && parseIndianAmount(deducted) !== null
  return <Modal title={t('reviewScan')} t={t} onClose={onClose}>
    <form className="dialog-form" onSubmit={(event) => {
      event.preventDefault()
      if (valid) accept({ finalBill, deducted })
    }}>
      <p>{t('scanReviewHelp')}</p>
      <MoneyField id="ocr-final" label={t('finalBill')} t={t} value={finalBill} onChange={(value) => onChange('finalBill', value)} />
      <MoneyField id="ocr-deducted" label={t('deducted')} t={t} value={deducted} onChange={(value) => onChange('deducted', value)} />
      <button className="action solid" type="submit" disabled={!valid}>{t('useAmounts')}</button>
    </form>
  </Modal>
}

export default function App() {
  const [state, setState] = useState(readState)
  const [view, setView] = useState('payments')
  const [ledgerFilter, setLedgerFilter] = useState(null)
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
  const [careProfileEditDraft, setCareProfileEditDraft] = useState(null)
  const [doctorNoteVersion, setDoctorNoteVersion] = useState(0)
  const [careUpload, setCareUpload] = useState(null)
  const [geminiAvailable, setGeminiAvailable] = useState(false)
  const stateRef = useRef(state)
  const pendingRef = useRef(null)
  const voiceModalRef = useRef(null)
  const lastSkip = useRef(null)
  const alertRef = useRef(null)
  pendingRef.current = pending
  voiceModalRef.current = voiceModalState(modal)
  const caseMenu = useRef(null)
  const caseNameForm = useRef(null)
  const camera = useRef(null)
  const ocrTask = useRef(null)
  const photoTasks = useRef(new Map())
  const careProfileForm = useRef(null)
  const profileEditForm = useRef(null)
  const reminderControls = useRef(new Map())
  const careVoiceRequest = useRef(null)
  const explanation = useRef(null)
  const voiceReadback = useRef(false)
  const stay = state.stays.find(({ id }) => id === state.active)
  const t = translator(state.language)
  const stayLabel = stayName(stay, t)
  const editingCase = caseEditor === stay.id
  const lang = languages.find(({ id }) => id === state.language)?.speech ?? 'en-IN'
  const voice = useVoiceAssistant({ lang, geminiAvailable, onAudio: resolveAudioVoice, onHeard: handleSpoken, shouldContinueAudio: waitingForVoiceAnswer,
    shouldShowTranscript: (heard) => !isNegativeReply(heard) && !getVoiceReply(heard) })
  const total = sumAdvances(stay.entries)
  const shownPayments = ledgerFilter?.caseId === stay.id
    ? paymentsInPeriod(stay.entries, ledgerFilter.period).filter((entry) => !ledgerFilter.query || paymentMatches(entry, ledgerFilter.query))
    : stay.entries
  const listening = voice.status === 'listening'
  const documentDraft = careUpload?.caseId === stay.id ? careUpload : { type: 'prescription', title: '' }

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/capabilities', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((value) => {
        if (!controller.signal.aborted) setGeminiAvailable(value?.gemini === true)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    document.documentElement.lang = state.language
  }, [state.language])

  useEffect(() => () => careVoiceRequest.current?.abort(), [stay.id, view, modal, pending, alert, state.language])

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

  function cancelPhotos() {
    photoTasks.current.clear()
    setPhotoBusy(null)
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
    cancelPhotos()
    careVoiceRequest.current?.abort()
    if (!voiceReadback.current) voice.cancelCapture()
    stage(null)
    voice.clearTranscript()
    setNotice(null)
    setVoiceModal(null)
    setCaseEditor(null)
    setCareEdit(null)
    setCareProfileEditDraft(null)
  }

  function switchStay(value, { resetSample = false, name } = {}) {
    const latest = stateRef.current
    const hasSample = latest.stays.some(({ id }) => id === 'sample')
    const created = value === 'new' ? makeNewCase(latest.stays, crypto.randomUUID(), t) : null
    const item = created ? (name ? renameCase(created, name) : created)
      : value === 'sample' && (resetSample || !hasSample) ? makeSample(t) : null
    let stays = latest.stays
    if (item) {
      stays = item.id === 'sample' && hasSample
        ? stays.map((stay) => stay.id === 'sample' ? item : stay)
        : [...stays, item]
    }
    resetEntry()
    if (commit((current) => ({ ...current, active: item?.id ?? value, stays }))) {
      setLedgerFilter(null)
      if (value === 'new' && !name) setCaseEditor(item.id)
      setView('payments')
      window.scrollTo(0, 0)
      return true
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
    const modal = voiceModalRef.current.modal
    const target = latest.stays.find(({ id }) => id === modal?.caseId)
    if (!target || target.id === 'sample'
      || stayName(target, t) !== modal.label || target.entries.length !== modal.count) return setVoiceModal(null)
    if (!commit((current) => removeCase(current, target.id, { allowInactive: true }))) return
    if (target.id === latest.active) {
      resetEntry()
      changeTab('payments')
    } else setVoiceModal(null)
    announce('deleted')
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
    if (fromPreview || seed?.entryId) {
      draft.name = seed.name ?? ''
      draft.receipt = seed.receipt ?? ''
      draft.hospitalSkipped = true
    }
    cancelScan()
    lastSkip.current = null
    stage(null)
    setNotice(null)
    voice.clearTranscript()
    setVoiceModal({ type: 'payment', caseId: stateRef.current.active, draft, keypad, entryId: seed?.entryId, dayOffset: seed?.dayOffset, fromPreview })
    changeTab('payments')
    const field = nextPaymentField(draft)
    if (voice.assistantActive && field) voice.speak(paymentPrompt(draft, field))
  }

  function openPad(field = null) {
    if (!field) return openPayment(undefined, true)
    cancelScan()
    setVoiceModal({ type: 'keypad', field, value: stay[field], caseId: stay.id })
  }

  function reviewPayment(payment, confirmed = false) {
    const current = voiceModalRef.current.payment
    if (!current || !payment || current.caseId !== stateRef.current.active) return
    const action = { action: 'payment', caseId: current.caseId, hospitalName: '', ...payment, dayOffset: current.dayOffset,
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

  function editPayment({ paymentQuery, amount } = {}) {
    const draft = pendingRef.current
    const current = activeStay()
    if (draft?.action === 'payment' && draft.caseId === current.id) return openPayment(draft, false, true)
    const entry = findPaymentMatch(current.entries, paymentQuery)
    if (!entry) return announce('noDeleteMatch')
    openPayment({ ...entry, recipient: entry.recipient || t('payeeBilling'), funding: entry.funding || 'own', entryId: entry.id })
    if (typeof amount === 'number' && parseIndianAmount(amount) > 0) return editPaymentFields({ amount: String(amount) })
    if (!voiceModalRef.current.step) announce('editPaymentVoice')
  }

  function fillSpokenPayment(heard, command, allowFallback = true) {
    const { payment: current, step } = voiceModalRef.current
    if (current?.caseId !== stateRef.current.active) return setVoiceModal(null)
    const draft = command?.action === 'confirm' || command?.action === 'addPayment' ? current.draft
      : answerPaymentField(current.draft, step, heard, command, t('payeeBilling'))
    if (step && draft === current.draft) {
      if (allowFallback && geminiAvailable && !isSkipReply(heard)) return resolveCareVoice({ text: heard }, ['answerPaymentField'])
      return announce(paymentQuestions[step], { message: paymentPrompt(draft, step) })
    }
    const next = nextPaymentField(draft)
    if (!next) return reviewPayment(preparePayment(draft))
    setVoiceModal({ ...current, draft })
    if (voice.assistantActive) voice.speak(paymentPrompt(draft, next))
  }

  function editPaymentFields(fields) {
    const { payment } = voiceModalRef.current
    if (!payment) return
    const draft = { ...payment.draft, ...fields, ...('recipient' in fields && { payeeChoice: suggestedPayee(fields.recipient, t) }) }
    setVoiceModal({ ...payment, draft })
    const next = nextPaymentField(draft)
    if (next) return announce(paymentQuestions[next])
    return reviewPayment(preparePayment(draft))
  }

  function announce(key, { amount, message, locale, audible } = {}) {
    voice.clearTranscript()
    setNotice({ key, amount, message })
    if (audible || voice.assistantActive || voiceReadback.current) voice.speak(message ?? `${t(key)}${amount == null ? '' : `. ${money.format(amount)}`}`, locale)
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

  function readCareProfileInput(caseItem, profile) {
    const form = profile ? profileEditForm.current : careProfileForm.current
    return form ? Object.fromEntries(new FormData(form)) : profile ?? careProfileInput(caseItem)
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
    const id = Symbol()
    photoTasks.current.set(id, id)
    try {
      const image = await receiptPhoto(file)
      if (photoTasks.current.has(id)) saveDocument(caseId, type, image, title)
    } catch {
      if (photoTasks.current.has(id) && stateRef.current.active === caseId) announce('photoError')
    } finally {
      photoTasks.current.delete(id)
    }
  }

  function openCareDocument(caseId, type, title, voiceCapture = false) {
    cancelScan()
    setVoiceModal({ type: 'camera', caseId, documentType: type, documentTitle: title, voiceCapture })
    announce('cameraOpening')
  }

  function askCareDocumentTitle(photo) {
    const current = voiceModalRef.current.modal
    if (current?.type !== 'camera' || current.caseId !== stateRef.current.active) return
    if (current.documentTitle) {
      if (saveDocument(current.caseId, current.documentType, photo, current.documentTitle)) setVoiceModal(null)
      return
    }
    setVoiceModal({ type: 'nameCareDocument', caseId: current.caseId, documentType: current.documentType, photo })
    voice.clearTranscript()
    announce('askDocumentTitle')
    if (!voice.assistantActive) voice.speak(t('askDocumentTitle'))
  }

  function nameCareDocument(value) {
    const current = voiceModalRef.current.modal
    if (current?.type !== 'nameCareDocument' || current.caseId !== stateRef.current.active) return
    const title = careName(value)
    if (!title) return
    if (saveDocument(current.caseId, current.documentType, current.photo, title)) setVoiceModal(null)
    else setVoiceModal({ ...current, titleSaveFailed: true })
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
    if (collection === 'careProfiles') setCareProfileEditDraft(null)
    const notices = {
      careProfiles: ['careProfileSaved', 'careProfileRemoved'],
      medicines: ['medicineSaved', 'medicineRemoved'],
      documents: ['documentSaved', 'documentRemoved'],
    }
    const key = notices[collection][patch ? 0 : 1]
    announce(key)
    return true
  }

  function askCareDeletion(caseId, collection, item, label) {
    const prompt = t('deleteCarePrompt', { name: label })
    setVoiceModal({ type: 'deleteCareItem', caseId, collection, id: item.id, prompt })
    if (voice.assistantActive) voice.speak(`${prompt} ${t('sayDeleteYesNo')}`)
  }

  function confirmCareDeletion() {
    const dialog = voiceModalRef.current.modal
    if (dialog?.type !== 'deleteCareItem' || dialog.caseId !== stateRef.current.active) return rejectDeletion()
    if (updateCareItem(dialog.caseId, dialog.collection, dialog.id)) setVoiceModal(null)
  }

  function applyCareVoice(command) {
    const current = activeStay()
    const editedProfile = careEdit?.caseId === current.id && current.careProfiles?.find(({ id }) => id === careEdit.id)
    changeTab('care')
    switch (command.action) {
      case 'careProfile': {
        const value = command.field === 'lastCheckup' ? careCheckupDate(command.value) : careName(command.value)
        if (!value) return announce('checkupDateInvalid')
        const fields = careProfileFields({ ...readCareProfileInput(current, editedProfile), [command.field]: value })
        if (editedProfile) setCareProfileEditDraft(fields)
        else setCareProfileDraft({ caseId: current.id, fields })
        return announce(command.field === 'hospitalName' ? 'hospital' : command.field, { message: value })
      }
      case 'saveCareProfile': {
        const fields = careProfileFields(readCareProfileInput(current, editedProfile))
        if (!Object.values(fields).some(Boolean)) return announce('careProfileEmpty')
        return editedProfile ? updateCareItem(current.id, 'careProfiles', editedProfile.id, fields) : saveCareProfile(current.id, fields)
      }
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
        if (command.action === 'deleteMedicine') return askCareDeletion(current.id, 'medicines', medicine, medicine.name)
        if (command.action === 'renameMedicine') return updateCareItem(current.id, 'medicines', medicine.id, { name: careName(command.name) })
        const fields = Object.fromEntries(['dosage', 'tabletsTotal', 'perDay', 'durationDays'].filter((field) => Object.hasOwn(command, field))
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
        if (modal?.documentType === command.type && modal.caseId === current.id) setVoiceModal({ ...modal, documentTitle: title })
        return
      }
      case 'renameCareDocument':
      case 'deleteCareDocument': {
        const document = current.documents?.findLast((entry) => entry.type === command.type)
        if (!document) return announce('documentNotFound')
        if (command.action === 'deleteCareDocument') return askCareDeletion(current.id, 'documents', document, document.title || t(document.type))
        return updateCareItem(current.id, 'documents', document.id, { title: careName(command.title) })
      }
      default: return
    }
  }

  function openSpokenDocument({ action, documentQuery, documentName, documentType, spokenReply }) {
    changeTab('care')
    const doc = findCareDocument(activeStay().documents ?? [], documentQuery || documentName, documentType)
    if (!doc) return announce('documentNotFound')
    setVoiceModal(action === 'explainDocument' ? { type: 'explainDocument', document: doc, gemini: geminiAvailable, simplify: true,
      audible: voice.assistantActive || voiceReadback.current }
      : { type: 'photo', photo: doc.photo, title: doc.type })
    return announce('care', { message: spokenReply || doc.title || t(doc.type) })
  }

  function findPaymentMatch(entries, query) {
    const q = paymentLookupText(query)
    if (!q || /^(?:last|latest|most recent|आखिरी|पिछला|చివరి)$/u.test(q)) return entries.at(-1)
    const ordinal = ['first', 'second', 'third'].indexOf(q) + 1
    const numbered = q.match(/^(?:payment |receipt |#)?(?:number )?(\d+)$/u)
    const amount = parseIndianAmount(q)
    const exact = entries.findLast((entry) => paymentLookupText(entry.receipt) === q)
    if (ordinal) return entries[ordinal - 1]
    return exact ?? (numbered ? entries[Number(numbered[1]) - 1] : undefined)
      ?? entries.findLast((entry) => entry.amount === amount || paymentMatches(entry, q))
  }

  function findVoiceCase(query) {
    const name = paymentLookupText(query)
    const cases = stateRef.current.stays
    if (/^(?:sample|sample stay|sample case)$/u.test(name)) return cases.find(({ id }) => id === 'sample')
    const number = name.match(/^(?:(?:case|stay) )?(?:number |#)?(\d+)$/u)?.[1]
    const matches = cases.filter((item) => (number && item.number === Number(number)) || paymentLookupText(stayName(item, t)) === name
      || paymentLookupText(stayName(item, t)) === name.replace(/\s+(?:case|stay)$/u, ''))
    return matches.length === 1 ? matches[0] : null
  }

  function askCaseDeletion(item) {
    if (!item || item.id === 'sample') return announce('caseNotFound')
    const details = { label: stayName(item, t), count: item.entries.length }
    setVoiceModal({ type: 'deleteCase', caseId: item.id, ...details })
    announce('deleteCase', { message: `${t('deleteCasePrompt', details)} ${t('sayDeleteYesNo')}` })
  }

  function saveDoctorNote(caseId, note) {
    if (typeof note !== 'string') return false
    if (!changeStay(caseId, (item) => ({ ...item, doctorNote: note }))) return false
    setDoctorNoteVersion((version) => version + 1)
    announce(note ? 'doctorNoteSaved' : 'doctorNoteCleared')
    return true
  }

  function readMedicines(target) {
    changeTab('care')
    const query = paymentLookupText(target)
    const medicines = (activeStay().medicines ?? []).filter(({ name }) => !query
      || paymentLookupText(name) === query || paymentLookupText(name).startsWith(`${query} `))
    if (!medicines.length) return announce('medicineNotFound')
    const now = new Date()
    const message = medicines.map((medicine) => {
      const { days, refill, courseComplete } = medicineRunway(medicine, now)
      return [t('tabletsLeft', { name: medicine.name, count: tabletsRemaining(medicine, now) }),
        medicine.dosage && t('loggedDose', { dose: medicine.dosage }),
        `${courseComplete ? t('courseComplete') : t(refill ? 'refillIn' : 'daysRemaining', { days })}.`].filter(Boolean).join(' ')
    }).join(' ')
    return announce('medicines', { message })
  }

  function readMedicineReminder(command) {
    const query = paymentLookupText(command.target)
    const match = (activeStay().medicines ?? []).findLast(({ name }) => !query || paymentLookupText(name) === query)
    if (!match) return announce('medicineNotFound')
    const controls = reminderControls.current.get(match.id)
    if (controls && command.enhanced) return controls.read(true)
    changeTab('care')
    const dose = match.dosage || t('dailyDose', { count: match.perDay })
    return announce('medicines', { message: t('medicineReminder', { name: match.name, dose }) })
  }

  function manageCareProfile(command) {
    const current = activeStay()
    const query = paymentLookupText(command.target)
    const profile = current.careProfiles?.findLast(({ hospitalName, doctorName }) => !query
      || [hospitalName, doctorName].some((name) => paymentLookupText(name).includes(query)))
    changeTab('care')
    if (!profile) return announce('careProfileEmpty')
    if (command.action === 'deleteCareProfile') return askCareDeletion(current.id, 'careProfiles', profile, profile.doctorName || profile.hospitalName)
    setCareProfileEditDraft(null)
    setCareEdit({ caseId: current.id, id: profile.id })
    return announce('careProfile')
  }

  function saveVoiceAmounts(command, fields, read) {
    const amounts = Object.fromEntries(fields.filter((field) => typeof command[field] === 'number' && parseIndianAmount(command[field]) !== null)
      .map((field) => [field, String(command[field])]))
    if (!Object.keys(amounts).length) return announce('tryAgain')
    if (!changeStay(activeStay().id, (item) => ({ ...item, ...amounts }))) return announce('storageError')
    return read()
  }

  function clearPayments() {
    const entries = activeStay().entries
    if (!entries.length) return announce('noPayments')
    return askToDelete(entries.map(({ id }) => id), 'clearPayments',
      t('clearPaymentsPrompt', { count: entries.length, total: money.format(sumAdvances(entries)) }))
  }

  function askWipe() {
    cancelScan()
    setVoiceModal({ type: 'wipe' })
    announce('wipe', { message: `${t('wipeText')} ${t('sayDeleteYesNo')}` })
  }

  function shareDischarge() {
    const url = dischargeShareUrl(activeStay(), t)
    changeTab('counter')
    announce('shareOpening')
    const target = window.open('', '_blank')
    if (target) {
      target.opener = null
      target.location.replace(url)
    } else window.location.assign(url)
  }

  function voiceCaseContext(allowedActions) {
    const summarize = (item) => ({
      ...item,
      name: stayName(item, t),
      doctorNote: item.doctorNote ?? '',
      careProfiles: item.careProfiles ?? [],
      medicines: item.medicines ?? [],
      claims: item.claims ?? [],
      entries: item.entries.map(({ photo, ...entry }, index) => ({ ...entry, number: index + 1, hasPhoto: Boolean(photo) })),
      documents: (item.documents ?? []).map(({ photo, ...doc }) => ({ ...doc, hasPhoto: Boolean(photo) })),
    })
    const current = activeStay()
    return {
      ...summarize(current),
      activeTab: view,
      dialog: voiceModalRef.current.modal?.type ?? (alertRef.current ? 'alert' : null),
      pendingConfirmation: pendingRef.current ? { action: pendingRef.current.action, field: pendingRef.current.field } : null,
      paymentStep: voiceModalRef.current.step,
      paymentDraft: voiceModalRef.current.payment?.draft,
      cameraPhase: camera.current?.phase() ?? null,
      allowedActions,
      activeCaseId: current.id,
      activeCaseName: stayName(current, t),
      allCases: stateRef.current.stays.map(summarize),
      hospitalName: latestHospital(current),
      totalLogged: sumAdvances(current.entries),
    }
  }

  async function resolveCareVoice(input, allowedActions, captureSignal, acceptTranscript) {
    if (!geminiAvailable) return announce('tryAgain')
    const caseId = stateRef.current.active
    careVoiceRequest.current?.abort()
    const controller = new AbortController()
    careVoiceRequest.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(17_000), ...(captureSignal ? [captureSignal] : [])])
    try {
      const result = await fetch('/api/voice-intent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: state.language, ...input, caseContext: voiceCaseContext(allowedActions) }),
        signal,
      })
      const { intent, transcript } = result.ok ? await result.json() : {}
      if (signal.aborted || stateRef.current.active !== caseId) return
      if (captureSignal) {
        if (typeof transcript !== 'string' || !transcript.trim()) {
          announce('tryAgain')
          return false
        }
        if (!acceptTranscript(transcript)) return false
        handleSpoken(transcript, true, { intent })
        return true
      }
      if (!intent || (allowedActions && !allowedActions.includes(intent.action))) return announce('tryAgain')

      return applyVoiceAction(intent)
    } catch {
      if (controller.signal.aborted || captureSignal?.aborted || stateRef.current.active !== caseId) return
    } finally {
      if (careVoiceRequest.current === controller) careVoiceRequest.current = null
    }
    announce('tryAgain')
  }

  async function resolveAudioVoice(input, signal, acceptTranscript) {
    voiceReadback.current = true
    try { return await resolveCareVoice(input, undefined, signal, acceptTranscript) }
    finally { voiceReadback.current = false }
  }

  function waitingForVoiceAnswer() {
    const type = voiceModalRef.current.modal?.type
    return Boolean(pendingRef.current || alertRef.current || caseEditor || (type && !['photo', 'explainDocument', 'explainReceipt'].includes(type)))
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
    voice.speak([amount, recipient, hospital, name, receipt, funding,
      t(action.action === 'payment' ? 'sayYes' : 'saySaveYesNo')].filter(Boolean).join(' '))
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
        : [...item.entries, { id: crypto.randomUUID(), ...payment, time: new Date(Date.now() + (draft.dayOffset === -1 ? -86_400_000 : 0)).toISOString() }]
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
    if (voice.assistantActive) voice.speak(`${prompt} ${t('sayDeleteYesNo')}`)
  }

  function rejectDeletion() {
    const { pendingDelete, modal } = voiceModalRef.current
    setVoiceModal(null)
    voice.clearTranscript()
    announce(pendingDelete || modal?.type === 'deleteCareItem' ? 'deletionCancelled' : 'notDeleted')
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
    if (alertRef.current === 'emergency' || alertRef.current === type) return
    resetEntry()
    alertRef.current = type
    setAlert(type)
    const message = type === 'emergency' ? `${t('emergencyNow')}. ${t('ward')}` : `${t('distress')}. ${t('distressHelp')}.`
    voice.speak(message)
  }

  function toggleVoice() {
    if (!voice.assistantActive && !voiceModalRef.current.modal && !alertRef.current) window.scrollTo(0, 0)
    voice.clearTranscript()
    setNotice(null)
    voice.toggle()
  }

  function readCover(prefix = '') {
    changeTab('cover')
    const current = activeStay()
    const insured = parseIndianAmount(current.insured)
    const claimed = parseIndianAmount(current.claimed)
    if (insured === null || claimed === null) return announce('coverMissing', { ...(prefix && { message: `${prefix} ${t('coverMissing')}` }) })
    const amount = coverAfterPayments(insured, claimed, current.entries)
    announce('balance', { amount, message: [prefix, t('coverSpeech', { amount: money.format(amount) })].filter(Boolean).join(' ') })
  }

  function readDischarge() {
    changeTab('counter')
    const current = activeStay()
    const finalBill = parseIndianAmount(current.finalBill)
    const deducted = parseIndianAmount(current.deducted)
    if (finalBill === null || deducted === null) return announce('enterBoth', { message: t('dischargeVoiceHint') })
    const result = reconcileDischarge(sumAdvances(current.entries), finalBill, deducted)
    const key = result.hasDiscrepancy ? 'discrepancy' : 'match'
    const message = [`${t('billBalance')} ${money.format(result.billAfterDeductions)}.`,
      `${t('logged')} ${money.format(result.loggedAdvances)}. ${t('deducted')} ${money.format(deducted)}.`,
      result.hasDiscrepancy && dischargeGapText(result.gap, t, current.entries), t(key)].filter(Boolean).join(' ')
    announce(key, { amount: result.hasDiscrepancy ? result.gap : undefined, message })
  }

  function openCamera(selection = {}) {
    cancelScan()
    const current = activeStay()
    if (selection.assign && !current.entries.length) return announce('noPayments')
    const target = findReceiptTarget(current.entries, selection)
    setVoiceModal({ type: 'camera', caseId: current.id, target, selection })
    announce('cameraOpening')
  }

  function acceptMoneyDialog(modal, values) {
    if (modal.caseId !== stateRef.current.active) return setVoiceModal(null)
    if (Object.values(values).some((value) => parseIndianAmount(value) === null)) return announce('tryAgain')
    if (!changeStay(modal.caseId, (item) => ({ ...item, ...values }))) return announce('storageError')
    setVoiceModal(null)
    return ['insured', 'claimed'].includes(modal.field) ? readCover() : readDischarge()
  }

  function handleMoneyDialog(modal, heard, command) {
    const confirm = confirmationReply(heard, 'value') === 'confirmValue' || command?.action === 'confirm'
    if (modal.type === 'ocr') {
      if (confirm || /^(?:accept(?: (?:the )?scan)?|use (?:the )?amounts|राशि इस्तेमाल करें|మొత్తాలను వాడండి)$/iu.test(heard.trim().replace(/[.!?।]+$/u, ''))) {
        return acceptMoneyDialog(modal, { finalBill: modal.finalBill, deducted: modal.deducted })
      }
      const fields = command?.action === 'discharge' ? { finalBill: command.finalBill, deducted: command.deducted }
        : command?.action === 'set' && ['finalBill', 'deducted'].includes(command.field) ? { [command.field]: command.amount } : null
      if (!fields) return announce('tryAgain')
      setVoiceModal({ ...modal, ...Object.fromEntries(Object.entries(fields).map(([field, amount]) => [field, String(amount)])) })
      return announce('reviewScan')
    }
    if (confirm) return acceptMoneyDialog(modal, { [modal.field]: modal.value })
    const key = spokenKey(heard)
    if (key !== null) return setVoiceModal({ ...modal, value: applyNumberKey(modal.value, key) })
    const amount = command?.action === 'set' && command.field === modal.field ? command.amount : parseIndianAmount(receiptReference(heard))
    if (amount === null) return announce('tryAgain')
    setVoiceModal({ ...modal, value: String(amount) })
    return announce(modal.field, { amount, message: `${t(modal.field)} ${money.format(amount)}. ${t('saySaveYesNo')}` })
  }

  function chooseReceiptPayment(photo) {
    const current = activeStay()
    if (current.id !== modal.caseId) return setVoiceModal(null)
    if (!current.entries.length) {
      setVoiceModal(null)
      return announce('noPayments')
    }
    const choices = current.entries.map((entry, index) => ({ entry, number: index + 1 }))
    setVoiceModal({ type: 'assignReceipt', caseId: current.id, photo, choices, selection: modal.selection, preferredId: modal.target?.id })
    voice.clearTranscript()
    announce('whichReceiptPayment')
  }

  function assignReceiptPhoto(number) {
    const current = activeStay()
    if (modal.caseId !== current.id) return setVoiceModal(null)
    const choice = modal.choices.find((item) => item.number === number)
    if (!current.entries.some(({ id }) => id === choice?.entry.id)) return announce('whichReceiptPayment')
    if (!savePhoto(current.id, choice.entry.id, modal.photo)) return announce('storageError')
    setVoiceModal(null)
    voice.clearTranscript()
    announce('photoUploaded')
  }

  function saveCameraPhoto(image) {
    const current = activeStay()
    const entryId = modal.target?.id
    if (modal.caseId !== current.id || !entryId || !findReceiptTarget(current.entries, { id: entryId })) return 'noPhotoTarget'
    if (!savePhoto(current.id, entryId, image)) return 'storageError'
    setVoiceModal(null)
    voice.clearTranscript()
    announce('photoUploaded')
  }

  function getVoiceReply(heard) {
    if (alertRef.current) return null
    const { modal: current, payment, step } = voiceModalRef.current
    const caseId = stateRef.current.active
    if (['deletePayments', 'deleteCase', 'deleteCareItem', 'wipe'].includes(current?.type)) {
      const decision = confirmationReply(heard, 'delete')
      if (decision !== 'confirmDeletion' || current.type === 'deletePayments') return decision
      if (current.type === 'deleteCase') return 'confirmCase'
      return current.type === 'deleteCareItem' ? 'confirmCareItem' : 'confirmWipe'
    }
    if (current?.type === 'chooseDeletion' && current.caseId === caseId) {
      return confirmationReply(heard, 'delete') === 'rejectDeletion' ? 'rejectDeletion' : null
    }
    const pendingDraft = pendingRef.current
    if (!current && pendingDraft?.caseId === caseId) {
      return confirmationReply(heard, pendingDraft.action === 'payment' ? 'payment' : 'value')
    }
    if (payment?.caseId === caseId) {
      if (canSkipSpokenPaymentField(step, payment.draft) && isSkipReply(heard)) return 'skipPaymentField'
      if ((payment.fromPreview || payment.entryId) && !step) return confirmationReply(heard, 'editedPayment')
    }
    return null
  }

  function cancelSpoken() {
    const { modal: current } = voiceModalRef.current
    const processingPhoto = Boolean(ocrTask.current || photoTasks.current.size)
    careVoiceRequest.current?.abort()
    cancelScan()
    cancelPhotos()
    voice.interrupt()
    reminderControls.current.forEach(({ stop }) => stop())
    voice.clearTranscript()
    if (caseMenu.current?.open) caseMenu.current.open = false
    if (alertRef.current) {
      dismissAlert()
      announce('cancelled')
    } else if (['deletePayments', 'chooseDeletion', 'deleteCase', 'deleteCareItem', 'wipe'].includes(current?.type)) {
      rejectDeletion()
    } else if (pendingRef.current || current?.type === 'payment') {
      cancelEntry()
    } else if (current || caseEditor || careEdit || processingPhoto) {
      setVoiceModal(null)
      setCareEdit(null)
      setCareProfileEditDraft(null)
      setCareProfileDraft(null)
      if (caseEditor) closeCaseEditor()
      announce('cancelled')
    } else {
      setCareProfileDraft(null)
      setNotice(null)
    }
    return true
  }

  function dismissAlert() {
    voice.interrupt()
    alertRef.current = null
    setAlert(null)
  }

  function handleSpoken(heard, final, audioResult) {
    const urgent = voiceModalRef.current.modal?.type === 'nameCareDocument' ? null : safetyAlert(heard)
    if ((urgent === 'emergency' || (urgent && final)) && !['saveDoctorNote', 'appendDoctorNote'].includes(speechAction(heard)?.action)) {
      careVoiceRequest.current?.abort()
      runAlert(urgent)
      return
    }
    const stopListening = speechAction(heard, { camera: 'opening' })?.action === 'stop'
    if (isNegativeReply(heard) || stopListening
      || (voiceModalRef.current.pendingDelete && confirmationReply(heard, 'delete') === 'rejectDeletion')) {
      const hasContext = alertRef.current || voiceModalRef.current.modal || pendingRef.current || caseEditor || careEdit || caseMenu.current?.open || ocrTask.current
      cancelSpoken()
      if (stopListening || (!hasContext && /^stop[.!]?$/iu.test(heard.trim()))) voice.stop()
      return true
    }
    const reply = getVoiceReply(heard)
    if (isSkipReply(heard)) {
      const now = Date.now()
      const word = heard.normalize('NFC').toLowerCase().trim().replace(/[.!?।]+$/u, '')
      if (lastSkip.current?.word === word && now - lastSkip.current.time < 700) {
        voice.clearTranscript()
        return true
      }
      if (reply === 'skipPaymentField') {
        lastSkip.current = { word, time: now }
        voice.interrupt()
        voice.clearTranscript()
        fillSpokenPayment('Skip')
        return true
      }
    }
    if (!final) return
    careVoiceRequest.current?.abort()
    function resolve(allowedActions) {
      if (!audioResult) return resolveCareVoice({ text: heard }, allowedActions)
      const intent = audioResult.intent
      return intent && (!allowedActions || allowedActions.includes(intent.action))
        ? applyVoiceAction(intent) : announce('tryAgain')
    }
    if (reply) {
      voice.clearTranscript()
      switch (reply) {
        case 'confirmDeletion': return confirmDeletion()
        case 'confirmCase': return confirmCaseDeletion()
        case 'confirmCareItem': return confirmCareDeletion()
        case 'confirmWipe': return wipe()
        case 'rejectDeletion': return rejectDeletion()
        case 'editPayment': return editPayment()
        case 'cancelValue': return cancelEntry()
        case 'confirmValue':
        case 'confirmPayment': return confirmEntry()
        case 'saveEditedPayment': return reviewPayment(preparePayment(voiceModalRef.current.payment.draft), true)
      }
    }

    const { modal } = voiceModalRef.current
    const cameraPhase = modal?.type === 'camera' ? camera.current?.phase() ?? 'opening' : null
    const paymentOpen = modal?.type === 'payment'
    const deletion = modal?.type === 'chooseDeletion' ? 'choose' : modal?.title === 'deletePayment' ? 'confirm' : null
    const receiptAssignment = modal?.type === 'assignReceipt'
    const command = speechAction(heard, { camera: cameraPhase, pending: Boolean(pendingRef.current) || paymentOpen || ['ocr', 'keypad'].includes(modal?.type),
      editingPayment: paymentOpen, deletion, receiptAssignment, careCapture: view === 'care' && !modal })
    if (alertRef.current) {
      const number = heard.trim().match(/^(?:call|dial)\s+(108|112|14416)[.!]?$/iu)?.[1]
      if (number && document.querySelector(`.safety-dialog a[href="tel:${number}"]`)) return window.location.assign(`tel:${number}`)
      return
    }
    if (command?.action === 'close') return cancelSpoken()
    if (modal?.type === 'nameCareDocument') {
      if (/^(?:retake|try again|दोबारा लें|फिर लें|మళ్లీ తీయండి)$/iu.test(heard.trim())) return openCareDocument(modal.caseId, modal.documentType, '', true)
      if (isSkipReply(heard)) return nameCareDocument(t(modal.documentType))
      const title = command?.action === 'labelCareDocument' ? command.title : heard
      return nameCareDocument(title.replace(/^(?:call it|name it|title is)\s+/iu, ''))
    }
    if (deletion) {
      if (command?.action === 'confirmDeletion') confirmDeletion()
      if (command?.action === 'rejectDeletion') rejectDeletion()
      if (command?.action === 'chooseDeletion') selectDeletion(command.number)
      return
    }
    if (['deletePayments', 'deleteCase', 'deleteCareItem', 'wipe'].includes(modal?.type)) return
    if (receiptAssignment) {
      if (command?.action === 'assignReceipt') return assignReceiptPhoto(command.number)
      if (command?.action === 'retake') return openCamera(modal.selection)
      const match = findPaymentMatch(modal.choices.map(({ entry }) => entry), heard)
      if (match) return assignReceiptPhoto(modal.choices.find(({ entry }) => entry.id === match.id).number)
      return resolve(['assignReceipt', 'closeDialog'])
    }
    if (modal?.type === 'keypad' || modal?.type === 'ocr') {
      const inferred = audioResult?.intent
      const inferredCommand = inferred?.action === 'setDischarge' && modal.type === 'ocr'
        ? { ...inferred, action: 'discharge' } : undefined
      return handleMoneyDialog(modal, heard, command ?? inferredCommand)
    }
    if (paymentOpen) {
      if (command?.action === 'paymentKeypad' || command?.action === 'openKeypad') {
        return setVoiceModal({ ...modal, keypad: /^toggle/i.test(heard) ? !modal.keypad : command.visible ?? true })
      }
      const key = modal.keypad ? spokenKey(heard) : null
      if (key !== null) return setVoiceModal({ ...modal, draft: { ...modal.draft, amount: applyNumberKey(modal.draft.amount, key) } })
      if (command?.action === 'editPaymentFields') return editPaymentFields(command.fields)
      if (command?.action === 'confirm') return reviewPayment(preparePayment(modal.draft))
      if (!command && audioResult?.intent?.action === 'answerPaymentField' && voiceModalRef.current.step) {
        return applyVoiceAction(audioResult.intent)
      }
      if (!voiceModalRef.current.step) return announce('editPaymentVoice')
      return fillSpokenPayment(heard, command, !audioResult)
    }
    if (cameraPhase) {
      if (modal?.documentType) {
        const title = heard.match(/^(?:call it|name it|(?:set )?(?:the )?title(?: is| to)?)[:\s]+(.+)$/iu)?.[1]
        if (title) return applyCareVoice({ action: 'labelCareDocument', type: modal.documentType, title })
        const careCommand = speechAction(heard)
        if (careCommand?.action === 'labelCareDocument' && careCommand.type === modal.documentType) return applyCareVoice(careCommand)
      }
      if (command?.action === 'cameraHint') camera.current?.hint()
      else if (command) camera.current?.[command.action]?.()
      else return resolve(['capturePhoto', 'retakePhoto', 'savePhoto', 'choosePhoto', 'closeDialog'])
      return
    }
    if (caseEditor && (confirmationReply(heard, 'value') === 'confirmValue' || /^save (?:the )?name[.!]?$/iu.test(heard.trim()))) return caseNameForm.current?.requestSubmit()
    if (caseEditor && !command) return applyVoiceAction({ action: 'renameCase', name: heard.replace(/^(?:call it|name it)\s+/iu, '') })
    if (caseMenu.current?.open && !command && findVoiceCase(heard)) return applyVoiceAction({ action: 'switchCase', caseQuery: heard })
    const named = !command && heard.match(/^(?:hey[, ]+)?(?:show|open|find|give me|explain)\s+(?:(?:my|the)\s+)?(.+?)[.!?]*$/iu)
    if (named && findCareDocument(activeStay().documents ?? [], named[1])) {
      return openSpokenDocument({ action: /\bexplain\b/iu.test(heard) ? 'explainDocument' : 'showDocument', documentQuery: named[1] })
    }
    if (!command) {
      if (pendingRef.current) void resolve(pendingRef.current.action === 'payment' ? ['editPayment', 'closeDialog'] : ['closeDialog'])
      else void resolve()
      return false
    }
    if (modal && !['readExplanation', 'simplifyExplanation', 'choosePhoto'].includes(command.action)) setVoiceModal(null)
    return applyVoiceAction(command)
  }

  function applyVoiceAction(command) {
    if (isCareVoiceIntent(command)) return applyCareVoice(command)
    const current = activeStay()
    switch (command.action) {
      case 'emergency': return runAlert('emergency')
      case 'openKeypad': {
        if (command.field && !['insured', 'claimed', 'finalBill', 'deducted'].includes(command.field)) return announce('tryAgain')
        openPad(command.field)
        return announce('keypad')
      }
      case 'choosePhoto':
        if (camera.current?.choosePhoto()) return
        return announce('choosePhoto')
      case 'readExplanation': return explanation.current?.read()
      case 'simplifyExplanation': return explanation.current?.enhance?.()
      case 'readContacts':
        changeTab('counter')
        return announce('contacts', { message: dischargeSummary(current, t).contacts.join('. ') })
      case 'callSchemeHelpline': return window.location.assign('tel:14555')
      case 'openSchemeLink': {
        changeTab('cover')
        const url = command.scheme ? schemes.find(({ id }) => id === command.scheme)?.sourceUrl : 'https://beneficiary.nha.gov.in/'
        if (url) window.open(url, '_blank', 'noopener,noreferrer')
        return announce('portal')
      }
      case 'closeDialog': return cancelSpoken()
      case 'capturePhoto': return camera.current?.capture()
      case 'retakePhoto': return camera.current?.retake()
      case 'savePhoto': return camera.current?.upload()
      case 'assignReceipt':
        if (voiceModalRef.current.modal?.type === 'assignReceipt' && Number.isInteger(command.number)) return assignReceiptPhoto(command.number)
        return announce('tryAgain')
      case 'answerPaymentField': {
        const value = typeof command.value === 'string' ? command.value : ''
        if (!value || !voiceModalRef.current.payment) return announce('tryAgain')
        const parsed = speechAction(value)
        return fillSpokenPayment(value, parsed?.action === 'payment' ? parsed : undefined, false)
      }
      case 'navigateTab':
        if (!tabs.some(({ id }) => id === command.tab)) return announce('tryAgain')
        changeTab(command.tab)
        return announce(command.tab, { message: command.spokenReply })
      case 'switchLanguage': {
        const language = languages.find(({ id }) => id === command.language)
        if (!language) return announce('tryAgain')
        if (!commit((state) => ({ ...state, language: language.id }))) return announce('storageError')
        voice.clearTranscript()
        return announce('languageChanged', { message: translator(language.id)('languageChanged'), locale: language.speech })
      }
      case 'switchCase': {
        if (caseMenu.current) caseMenu.current.open = false
        const target = findVoiceCase(command.caseQuery)
        if (!target && /^(?:sample|sample stay|sample case)$/iu.test(command.caseQuery ?? '')) {
          if (switchStay('sample')) return announce('caseOpened', { message: t('caseOpened', { name: t('sampleStay') }) })
        }
        if (!target) return announce('caseNotFound')
        if (switchStay(target.id)) return announce('caseOpened', { message: t('caseOpened', { name: stayName(target, t) }) })
        return
      }
      case 'showCases':
        if (!caseMenu.current) return
        caseMenu.current.open = true
        return announce('stayName', { message: stateRef.current.stays.map((item) => stayName(item, t)).join('. ') })
      case 'newCase':
        if (switchStay('new', { name: careName(command.name) })) return announce(command.name ? 'caseSaved' : 'stayName')
        return
      case 'renameCase':
        if (current.id === 'sample') return announce('caseNotFound')
        if (!careName(command.name)) {
          setCaseEditor(current.id)
          return announce('stayName')
        }
        if (!changeStay(current.id, (item) => renameCase(item, careName(command.name)))) return announce('storageError')
        closeCaseEditor()
        return announce('caseSaved')
      case 'loadSample':
        if (switchStay('sample', { resetSample: true })) return announce('caseOpened', { message: t('caseOpened', { name: t('sampleStay') }) })
        return
      case 'deleteCase': return askCaseDeletion(command.caseQuery ? findVoiceCase(command.caseQuery) : current)
      case 'clearPayments': return clearPayments()
      case 'wipe': return askWipe()
      case 'paymentDraft':
        if (typeof command.amount === 'number' && parseIndianAmount(command.amount) > 0) return stageSpokenPayment(command)
        return openPayment(voice.assistantActive ? { voiceGuided: true } : undefined)
      case 'addPayment': return openPayment(voice.assistantActive ? { voiceGuided: true } : undefined)
      case 'payment': return stageSpokenPayment(command)
      case 'set': return queue(command)
      case 'confirm': return confirmEntry()
      case 'cancel': return cancelEntry()
      case 'undoPayment': return undoPayment()
      case 'editPayment': return editPayment(command)
      case 'deleteLastPayment': return requestVoiceDeletion({ number: activeStay().entries.length })
      case 'deletePayment': return requestVoiceDeletion(command)
      case 'captureCareDocument':
        changeTab('care')
        return openCareDocument(current.id, command.type ?? documentDraft.type, command.title ?? '', true)
      case 'setDocumentType':
        if (!['prescription', 'labReport'].includes(command.type)) return announce('tryAgain')
        changeTab('care')
        setCareUpload({ ...documentDraft, caseId: current.id, type: command.type })
        return announce(command.type)
      case 'openCamera':
        if (['prescription', 'labReport'].includes(command.targetType)) {
          changeTab('care')
          return openCareDocument(current.id, command.targetType, careName(command.title), true)
        }
        if (command.paymentQuery) {
          const entry = findPaymentMatch(current.entries, command.paymentQuery)
          if (!entry) return announce('receiptNotFound')
          return openCamera({ id: entry.id })
        }
        return openCamera({ receipt: command.receipt, assign: true })
      case 'care':
        changeTab('care')
        return announce('care')
      case 'showDocument':
      case 'explainDocument': return openSpokenDocument(command)
      case 'showReceipt':
      case 'explainReceipt': {
        changeTab('payments')
        const entry = findPaymentMatch(current.entries, command.paymentQuery)
        if (!entry || (!entry.photo && command.action === 'showReceipt')) return announce('receiptNotFound')
        if (command.action === 'explainReceipt') {
          setVoiceModal({ type: 'explainReceipt', entry, audible: voice.assistantActive || voiceReadback.current })
          return announce('readingReceipt')
        }
        setVoiceModal({ type: 'photo', photo: entry.photo })
        return announce('photoAttached')
      }
      case 'paymentSummary': {
        changeTab('payments')
        const query = paymentLookupText(command.paymentQuery)
        const entries = query ? current.entries.filter((entry) => paymentMatches(entry, query)) : current.entries
        const amount = paymentPeriodTotal(entries, command.period)
        return announce(command.period, { amount, ...(query && { message: t('filteredSpend', {
          period: t(command.period), place: command.paymentQuery, amount: money.format(amount),
        }) }) })
      }
      case 'filterPayments': {
        changeTab('payments')
        const query = paymentLookupText(command.paymentQuery)
        const entries = paymentsInPeriod(current.entries, command.period).filter((entry) => !query || paymentMatches(entry, query))
        setLedgerFilter({ caseId: current.id, period: command.period, query })
        const message = entries.length ? entries.map((entry) =>
          `${current.entries.indexOf(entry) + 1}. ${entry.recipient || entry.hospitalName || categoryLabel(entry.category, t)}. ${money.format(entry.amount)}.`).join(' ')
          : t('noMatchingPayments')
        return announce('history', { message })
      }
      case 'clearPaymentFilter':
      case 'payments':
        setLedgerFilter(null)
        changeTab('payments')
        return announce('total', { amount: total, message: t('careTotalSpeech', { amount: money.format(total) }) })
      case 'readSchemes':
      case 'schemes': {
        changeTab('cover')
        const selected = command.scheme ? schemes.filter(({ id }) => id === command.scheme) : schemes
        if (!selected.length) return announce('tryAgain')
        return announce('schemes', { message: `${selected.map((scheme) => `${scheme.name}. ${schemeSummary(scheme, state.language)}`).join(' ')} ${t('eligibility')}.` })
      }
      case 'readCover':
      case 'cover': return readCover()
      case 'claim': {
        const { insured, amount, source } = command
        const claim = { id: crypto.randomUUID(), insured, amount, source, time: new Date().toISOString() }
        if (!changeStay(activeStay().id, (item) => recordCoverClaim(item, claim))) return announce('storageError')
        return readCover()
      }
      case 'recordClaim': {
        const insured = parseIndianAmount(current.insured)
        const amount = parseIndianAmount(command.amount)
        const claimed = (parseIndianAmount(current.claimed) ?? 0) + amount
        if (!(amount > 0) || parseIndianAmount(claimed) === null) return announce('tryAgain')
        const claim = { id: crypto.randomUUID(), insured, amount, source: careName(command.source), time: new Date().toISOString() }
        if (!changeStay(current.id, (item) => ({ ...item, claimed: String(claimed), claims: [...(item.claims ?? []), claim] }))) return announce('storageError')
        return readCover(t('claimSaved'))
      }
      case 'insurance':
      case 'setCover': return saveVoiceAmounts(command, ['insured', 'claimed'], readCover)
      case 'readDischarge':
      case 'counter': return readDischarge()
      case 'discharge':
      case 'setDischarge': return saveVoiceAmounts(command, ['finalBill', 'deducted'], readDischarge)
      case 'shareDischarge': return shareDischarge()
      case 'scanDischarge':
        changeTab('counter')
        setVoiceModal({ type: 'camera', caseId: current.id, billScan: true })
        return announce('cameraOpening')
      case 'saveDoctorNote':
        changeTab('care')
        return saveDoctorNote(current.id, command.note)
      case 'appendDoctorNote':
        changeTab('care')
        if (typeof command.note !== 'string' || !command.note.trim()) return announce('tryAgain')
        return saveDoctorNote(current.id, [current.doctorNote, command.note].filter(Boolean).join('\n'))
      case 'readDoctorNote':
        changeTab('care')
        return current.doctorNote ? announce('doctorNote', { message: current.doctorNote }) : announce('doctorNoteEmpty')
      case 'readMedicines': return readMedicines(command.target)
      case 'readMedicineReminder': return readMedicineReminder(command)
      case 'editCareProfile':
      case 'deleteCareProfile': return manageCareProfile(command)
      case 'answerQuery': return announce('total', { message: command.spokenReply })
      case 'help': return announce('listeningHint')
      default: return announce('tryAgain')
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
    const task = Symbol()
    const id = `${caseId}:${entryId}`
    photoTasks.current.set(id, task)
    setPhotoBusy(entryId)
    try {
      const photo = await receiptPhoto(file)
      if (photoTasks.current.get(id) !== task) return
      if (savePhoto(caseId, entryId, photo) && stateRef.current.active === caseId) announce('photoUploaded')
    } catch {
      if (photoTasks.current.get(id) === task && stateRef.current.active === caseId) setNotice({ key: 'photoError' })
    } finally {
      if (photoTasks.current.get(id) === task) {
        photoTasks.current.delete(id)
        setPhotoBusy((current) => current === entryId ? null : current)
      }
    }
  }

  async function scan(file) {
    cancelScan()
    const controller = new AbortController()
    const caseId = stay.id
    ocrTask.current = controller
    setScanning(true)
    try {
      const { scanBill } = await import('./utils/ocr')
      const values = await scanBill(file, controller.signal, state.language)
      if (ocrTask.current !== controller || stateRef.current.active !== caseId) return
      setVoiceModal({ type: 'ocr', caseId, ...values })
      announce('reviewScan', { message: `${t('finalBill')} ${values.finalBill || '—'}. ${t('deducted')} ${values.deducted || '—'}. ${t('saySaveYesNo')}` })
    } catch {
      if (!controller.signal.aborted) announce('scanFailed')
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
      setLedgerFilter(null)
      announce('wiped')
    } catch {
      setNotice({ key: 'storageError' })
    }
  }

  const noticeText = notice && (notice.amount === undefined
    ? notice.message ?? t(notice.key)
    : `${t(notice.key)} · ${money.format(notice.amount)}`)
  const awaitingConfirmation = pending?.caseId === stay.id
  const draftSummary = awaitingConfirmation && `${t(pending.field ?? 'addPayment')} · ${money.format(pending.amount)}`
  const deletionPrompt = modal?.type === 'chooseDeletion' ? t('whichPayment') : modal?.title === 'deletePayment'
    ? `${modal.prompt}${voice.assistantActive ? ` ${t('sayDeleteYesNo')}` : ''}` : null
  const confirmationDialog = ['deletePayments', 'deleteCase', 'deleteCareItem', 'wipe'].includes(modal?.type)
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
  const hint = t(voice.typedFallback ? 'commandFallback' : fallback || !voice.supported ? 'fallback' : voice.assistantActive ? 'listeningHint' : 'voiceHint')
  const closeModal = () => {
    careVoiceRequest.current?.abort()
    if (!voiceReadback.current) voice.cancelCapture()
    voice.interrupt()
    setVoiceModal(null)
  }
  const voiceControls = { active: voice.assistantActive, toggle: toggleVoice, typedFallback: voice.typedFallback, run: (text) => handleSpoken(text, true) }

  return (
    <ModalVoice value={voiceControls}><div className="frame max-w-md mx-auto min-h-dvh">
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
            {editingCase ? <CaseNameEditor ref={caseNameForm} key={stay.id} name={stayLabel}
              label={t('stayName')} required t={t} onClose={closeCaseEditor}
              onAccept={(value) => {
                if (stateRef.current.active !== stay.id || !changeStay(stay.id, (item) => renameCase(item, value))) return
                closeCaseEditor()
              }} /> : <CaseSelector menu={caseMenu} stay={stay} stays={state.stays} t={t} onSelect={switchStay}
              onEdit={() => setCaseEditor(stay.id)}
              onDelete={(item) => setVoiceModal({ type: 'deleteCase', caseId: item.id, label: item.label, count: item.entries.length })} />}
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
              <p>{voice.assistantActive ? t(pending.action === 'payment' ? 'sayYes' : 'saySaveYesNo') : `${t('confirm')} ✓`}</p>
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
          {voice.typedFallback && <form className="mt-2 flex gap-2" onSubmit={(event) => {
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
            shownPayments={shownPayments} onClearFilter={ledgerFilter?.caseId === stay.id ? () => applyVoiceAction({ action: 'clearPaymentFilter' }) : undefined}
            photoBusy={photoBusy} undoPayment={undoPayment} openCamera={(id) => openCamera({ id })}
            deletePayment={askToDeletePayment}
            clearPayments={clearPayments}
            viewPhoto={(photo) => { cancelScan(); setVoiceModal({ type: 'photo', photo }) }}
            explainReceipt={(entry) => { cancelScan(); setVoiceModal({ type: 'explainReceipt', entry }) }} />}
          {view === 'cover' && <Cover stay={stay} t={t} language={state.language} updateField={updateField} openPad={openPad} />}
          {view === 'counter' && <Counter stay={stay} t={t} updateField={updateField} openPad={openPad}
            scan={scan} scanning={scanning} />}
          {view === 'care' && <CareView key={stay.id} stay={stay} t={t} language={state.language}
            profileForm={careProfileForm} profileEditForm={profileEditForm} profileDraft={careProfileInput(stay)}
            profileEditDraft={careProfileEditDraft} reminderControls={reminderControls} documentDraft={documentDraft}
            onDocumentDraft={(draft) => setCareUpload({ caseId: stay.id, ...draft })}
            editingId={careEdit?.caseId === stay.id ? careEdit.id : undefined}
            onEdit={(id) => { setCareProfileEditDraft(null); setCareEdit(id ? { caseId: stay.id, id } : null) }}
            onUpdate={(collection, id, patch) => updateCareItem(stay.id, collection, id, patch)}
            gemini={geminiAvailable}
            onProfile={(fields) => saveCareProfile(stay.id, fields)}
            doctorNoteVersion={doctorNoteVersion} onSaveDoctorNote={(doctorNote) => saveDoctorNote(stay.id, doctorNote)}
            onMedicine={(medicine) => saveMedicine(stay.id, medicine)}
            onPhoto={(file) => attachDocument(stay.id, documentDraft.type, file, documentDraft.title)}
            onCamera={() => openCareDocument(stay.id, documentDraft.type, documentDraft.title)}
            onView={(document) => setVoiceModal({ type: 'photo', photo: document.photo, title: document.type })}
            onExplain={(document, gemini) => setVoiceModal({ type: 'explainDocument', document, gemini })}
            onNotice={announce} speak={(message) => { if (!voice.speak(message)) announce('offlineSpeechMissing') }} />}
        </div>
        <LocalNote t={t} wipe={askWipe} />
      </main>

      <footer className="thumb-dock">
        <button className={`dock-action${awaitingConfirmation ? ' is-confirming' : ''}`} type="button"
          onClick={awaitingConfirmation ? confirmEntry : () => openPayment()}>
          {awaitingConfirmation ? `${t('confirm')} ✓` : `+ ${t('dockAddPayment')}`}
        </button>
        <button className="mic-button" type="button" aria-live="polite" aria-pressed={voice.assistantActive} onClick={toggleVoice}>
          <Mic size={27} strokeWidth={2.1} aria-hidden="true" /><span>{t(voice.assistantActive ? 'stopMic' : 'mic')}</span>
        </button>
        <button className="dock-emergency" type="button" onClick={() => runAlert('emergency')}>
          <Phone size={17} aria-hidden="true" /><span>{t('emergency')} <span className="numeric">108</span></span>
        </button>
      </footer>

      {alert ? <Modal title={t(alert === 'emergency' ? 'emergencyNow' : 'distress')} t={t} onClose={dismissAlert} alert>
        <CircleAlert className="alert-symbol" size={38} aria-hidden="true" />
        <p>{t(alert === 'emergency' ? 'ward' : 'distressHelp')}</p>
        <div className="call-links">
          {(alert === 'emergency' ? ['108', '112'] : ['14416', '112']).map((number) => <a className="action" href={`tel:${number}`} key={number}>
            <Phone size={21} aria-hidden="true" />{t('call')} <span className="numeric">{number}</span>
          </a>)}
        </div>
        <button className="dismiss-alert" onClick={dismissAlert}>{t('dismiss')}</button>
      </Modal> : modal?.type === 'camera' ? <ReceiptCamera ref={camera} t={t} target={modal.target}
        transcript={voice.transcript?.interim ? voice.transcript.text : null}
        documentType={modal.documentType} billScan={modal.billScan} onClose={closeModal} onPrompt={announce}
        onUpload={modal.billScan ? (image) => {
          closeModal()
          void scan(image)
        } : modal.documentType ? (image) => {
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
        : modal?.type === 'payment' ? <PaymentForm draft={modal.draft} t={t} keypad={modal.keypad}
          prompt={voice.transcript?.interim ? voice.transcript.text : paymentPrompt(modal.draft)}
          onClose={cancelEntry} onSkip={() => fillSpokenPayment('Skip')}
          onChange={(field, value) => {
            const { payment } = voiceModalRef.current
            if (!payment) return
            setVoiceModal(field === 'keypad' ? { ...payment, keypad: value } : { ...payment, draft: { ...payment.draft, [field]: value } })
          }}
          onAccept={reviewPayment} />
        : modal?.type === 'keypad' ? <Keypad modal={modal} t={t} onClose={closeModal}
          onChange={(value) => setVoiceModal({ ...modal, value })}
          onAccept={(amount) => acceptMoneyDialog(modal, { [modal.field]: String(amount) })} />
        : modal?.type === 'ocr' ? <BillReview modal={modal} t={t} onClose={closeModal}
          onChange={(field, value) => setVoiceModal({ ...modal, [field]: value })}
          accept={(values) => acceptMoneyDialog(modal, values)} /> : modal?.type === 'photo' ? <Modal title={t(modal.title ?? 'photoAttached')} t={t} onClose={closeModal}>
        <img className="receipt-photo" src={modal.photo} alt={t(modal.title ?? 'photoAttached')} />
      </Modal> : modal?.type === 'explainReceipt' ? <ReceiptExplanation ref={explanation} entry={modal.entry} language={state.language} t={t} onClose={closeModal}
          onReadback={(key, detail) => announce(key, { ...detail, audible: modal.audible })} />
        : modal?.type === 'explainDocument' ? <DocumentExplanation ref={explanation} document={modal.document} language={state.language} gemini={modal.gemini}
          simplify={modal.simplify} t={t} onClose={closeModal} onReadback={(key, detail) => announce(key, { ...detail, audible: modal.audible })} />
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
      </Modal> : modal?.type === 'deleteCareItem' ? <Modal title={t('delete')} t={t} onClose={rejectDeletion}>
        <p>{modal.prompt}</p>
        <div className="dialog-actions">
          <button className="action" type="button" onClick={rejectDeletion}>{t('no')}</button>
          <button className="action danger" type="button" onClick={confirmCareDeletion}>{t('yes')}</button>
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
    </div></ModalVoice>
  )
}
