import { useEffect, useRef, useState } from 'react'
import {
  AudioLines, CircleAlert, ClipboardCheck, Cross, FlaskConical,
  Grid2X2, Mic, Phone, ReceiptText, ShieldCheck,
} from 'lucide-react'
import schemes from './data/schemes.json'
import { languages, schemeSummary, translator } from './i18n'
import { useVoiceAssistant } from './hooks/useVoiceAssistant'
import ReceiptCamera from './ReceiptCamera'
import { Counter, Cover, LocalNote, Payments } from './Views'
import { CaseNameEditor, CaseSelector, Keypad, Modal, MoneyField, PaymentForm } from './ui'
import { answerPaymentField, canSkipPaymentField, fundingLabel, isSkipReply, nextPaymentField, paymentDraft, paymentQuestions, preparePayment } from './utils/payment'
import { parseIndianAmount, reconcileDischarge, sumAdvances } from './utils/reconcile'
import { coverAfterPayments, dischargeGapText, emptyState, findDeleteMatches, findReceiptTarget, makeNewCase, makeSample, money, readState, receiptPhoto, recordCoverClaim, removeActivePayments, removeCase, renameCase, stayName, STORAGE_KEY } from './utils/stay'
import { readDigits, safetyAlert, speechAction } from './utils/speech'
import { expireLiveResult } from './utils/live'

const tabs = [
  { id: 'payments', icon: ReceiptText },
  { id: 'cover', icon: ShieldCheck },
  { id: 'counter', icon: ClipboardCheck },
]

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
  const [photoBusy, setPhotoBusy] = useState(null)
  const [scanning, setScanning] = useState(false)
  const stateRef = useRef(state)
  const pendingRef = useRef(null)
  const caseMenu = useRef(null)
  const camera = useRef(null)
  const ocrTask = useRef(null)
  const stay = state.stays.find(({ id }) => id === state.active)
  const t = translator(state.language)
  const stayLabel = stayName(stay, t)
  const editingCase = caseEditor === stay.id
  const lang = languages.find(({ id }) => id === state.language)?.speech ?? 'en-IN'
  const voice = useVoiceAssistant({ lang, onHeard: handleSpoken })
  const total = sumAdvances(stay.entries)
  const listening = voice.status === 'listening'

  useEffect(() => {
    document.documentElement.lang = state.language
  }, [state.language])

  useEffect(() => expireLiveResult(notice?.key, () => setNotice(null)), [notice])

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

  function resetEntry() {
    cancelScan()
    stage(null)
    voice.clearTranscript()
    setNotice(null)
    setModal(null)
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

  function openPayment(seed, keypad = false) {
    const draft = paymentDraft(seed)
    cancelScan()
    stage(null)
    setNotice(null)
    voice.clearTranscript()
    setModal({ type: 'payment', caseId: stateRef.current.active, draft, keypad })
    changeTab('payments')
    const field = nextPaymentField(draft)
    if (voice.assistantActive && field) voice.speak(t(paymentQuestions[field]))
  }

  function openPad(field = null) {
    if (!field) return openPayment(undefined, true)
    cancelScan()
    setModal({ type: 'keypad', field, value: stay[field], caseId: stay.id })
  }

  function reviewPayment(payment) {
    if (modal.caseId !== stateRef.current.active) return setModal(null)
    setModal(null)
    queue({ action: 'payment', ...payment, payeeChoice: modal.draft.payeeChoice })
  }

  function fillSpokenPayment(heard, command) {
    if (modal.caseId !== stateRef.current.active) return setModal(null)
    const field = nextPaymentField(modal.draft)
    if (isSkipReply(heard) && !canSkipPaymentField(field)) return cancelEntry()
    const draft = command?.action === 'confirm' || command?.action === 'addPayment' ? modal.draft
      : answerPaymentField(modal.draft, field, heard, command)
    const next = nextPaymentField(draft)
    if (!next) return reviewPayment(preparePayment(draft))
    setModal({ ...modal, draft })
    if (voice.assistantActive) voice.speak(t(paymentQuestions[next]))
  }

  function announce(key, { amount, message } = {}) {
    setNotice({ key, amount })
    if (voice.assistantActive) voice.speak(message ?? `${t(key)}${amount == null ? '' : `. ${money.format(amount)}`}`)
  }

  function activeStay() {
    const latest = stateRef.current
    return latest.stays.find(({ id }) => id === latest.active)
  }

  function queue(action) {
    const caseId = stateRef.current.active
    stage({ ...action, caseId })
    setNotice(null)
    changeTab(action.action === 'payment' ? 'payments' : ['insured', 'claimed'].includes(action.field) ? 'cover' : 'counter')
    if (!voice.assistantActive) return
    const amount = action.action === 'payment' ? `${t('advance')}. ${money.format(action.amount)}.`
      : t('amountDigits', { label: t(action.field), digits: readDigits(action.amount, state.language) })
    const recipient = action.recipient ? `${t('recipient')} ${action.recipient}.` : ''
    const name = action.name ? `${t('patientOrPayee')} ${action.name}.` : ''
    const receipt = action.receipt ? `${t('receiptRef')}. ${readDigits(action.receipt, state.language)}.` : ''
    const funding = action.funding ? `${t('fundingSource')} ${fundingLabel(action.funding, t)}.` : ''
    voice.speak([amount, recipient, name, receipt, funding, t('sayYes')].filter(Boolean).join(' '))
  }

  function confirmEntry() {
    const draft = pendingRef.current
    if (!draft || draft.caseId !== stateRef.current.active) return
    const { action, caseId, amount, field } = draft
    const payment = action === 'payment' ? preparePayment(draft) : null
    if (action === 'payment' && !payment) return openPayment(draft)
    const saved = changeStay(caseId, (item) => action === 'payment' ? {
      ...item, entries: [...item.entries, { id: crypto.randomUUID(), ...payment, time: new Date().toISOString() }],
    } : { ...item, [field]: String(amount) })
    if (!saved) return announce('storageError')
    stage(null)
    voice.clearTranscript()
    if (action === 'payment') announce('saved', { amount })
    else if (['insured', 'claimed'].includes(field)) readCover()
    else readDischarge()
  }

  function cancelEntry() {
    stage(null)
    voice.clearTranscript()
    setModal(null)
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
    const current = activeStay()
    if (modal.caseId !== current.id || !current.entries.some(({ id }) => modal.ids.includes(id))) return rejectDeletion()
    if (!commit((current) => removeActivePayments(current, modal.caseId, modal.ids))) return
    setModal(null)
    voice.clearTranscript()
    const key = modal.title === 'clearPayments' ? 'paymentsCleared' : 'deleted'
    setNotice({ key })
    voice.speak(t(key))
  }

  function askToDelete(ids, title, prompt) {
    cancelScan()
    setModal({ type: 'deletePayments', caseId: stay.id, ids, title, prompt })
    if (title === 'deletePayment' && voice.assistantActive) voice.speak(`${prompt} ${t('sayDeleteYesNo')}`)
  }

  function rejectDeletion() {
    setModal(null)
    voice.clearTranscript()
    announce('notDeleted')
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
    setModal({ type: 'chooseDeletion', caseId: current.id, choices })
    voice.speak(`${t('whichPayment')} ${choices.map(({ number, entry }) =>
      `${number}, ${entry.recipient || t('payeeNotRecorded')}`).join('. ')}.`)
  }

  function selectDeletion(number) {
    const current = activeStay()
    if (modal.caseId !== current.id) return rejectDeletion()
    const choice = modal.choices.find((item) => item.number === number)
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
    if (!voice.supported) return openPad()
    if (voice.assistantActive) return voice.stop()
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
    const target = findReceiptTarget(current.entries, selection)
    setModal({ type: 'camera', caseId: current.id, target })
    announce('cameraOpening')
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

  function handleSpoken(heard, final) {
    const urgent = safetyAlert(heard)
    if (urgent === 'emergency' || (urgent && final)) return runAlert(urgent)
    if (!final) return

    const cameraPhase = modal?.type === 'camera' ? camera.current?.phase() ?? 'opening' : null
    const paymentOpen = modal?.type === 'payment'
    const deletion = modal?.type === 'chooseDeletion' ? 'choose' : modal?.title === 'deletePayment' ? 'confirm' : null
    const command = speechAction(heard, { camera: cameraPhase, pending: Boolean(pendingRef.current) || paymentOpen, deletion })
    if (command?.action === 'stop') return voice.stop()
    if (alert) {
      if (command?.action === 'close') setAlert(null)
      return
    }
    if (deletion) {
      if (command?.action === 'confirmDeletion') confirmDeletion()
      if (command?.action === 'rejectDeletion') rejectDeletion()
      if (command?.action === 'chooseDeletion') selectDeletion(command.number)
      return
    }
    if (modal?.type === 'deletePayments' || modal?.type === 'deleteCase') return
    if (paymentOpen) {
      if (['cancel', 'close'].includes(command?.action)) return cancelEntry()
      if (!command || ['payment', 'confirm', 'addPayment'].includes(command.action)) return fillSpokenPayment(heard, command)
    }
    if (!cameraPhase && pendingRef.current?.action === 'payment' && isSkipReply(heard)) return cancelEntry()
    if (command?.action === 'close') return setModal(null)
    if (cameraPhase) {
      if (command?.action === 'cameraHint') camera.current?.hint()
      else if (command) camera.current?.[command.action]?.()
      return
    }
    if (!command) return setNotice({ key: 'tryAgain' })
    if (modal) setModal(null)
    switch (command.action) {
      case 'addPayment': return openPayment()
      case 'payment': return openPayment(command)
      case 'set': return queue(command)
      case 'confirm': return confirmEntry()
      case 'cancel': return cancelEntry()
      case 'undoPayment': return undoPayment()
      case 'deletePayment': return requestVoiceDeletion(command)
      case 'openCamera': return openCamera({ receipt: command.receipt })
      case 'payments':
        changeTab('payments')
        return announce('total', { amount: total, message: t('advancesSpeech', { amount: money.format(total) }) })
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

  const noticeText = notice && `${t(notice.key)}${notice.amount == null ? '' : ` · ${money.format(notice.amount)}`}`
  const draftSummary = pending && `${t(pending.field ?? 'addPayment')} · ${money.format(pending.amount)}`
  const deletionPrompt = modal?.type === 'chooseDeletion' ? t('whichPayment') : modal?.title === 'deletePayment'
    ? `${modal.prompt}${voice.assistantActive ? ` ${t('sayDeleteYesNo')}` : ''}` : null
  const prompt = voice.transcript?.interim ? voice.transcript.text : deletionPrompt || draftSummary || noticeText || voice.transcript?.text || t('prompt')
  const fallback = ['unsupported', 'micBlocked', 'voiceFailed'].includes(voice.status)
  const hint = t(fallback ? 'fallback' : voice.assistantActive ? 'listeningHint' : 'voiceHint')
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
        <p className="case-heading">{stayLabel}</p>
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
            {pending ? <div className="stage-review"><div>
              <p>{voice.assistantActive ? t('sayYes') : `${t('confirm')} ✓`}</p>
              {pending.recipient && <p>{t('recipient')} {pending.recipient}</p>}
              {pending.name && <p>{t('patientOrPayee')} {pending.name}</p>}
              {pending.receipt && <p>{t('receiptRef')} <span className="numeric">{pending.receipt}</span></p>}
              {pending.funding && <p>{t('fundingSource')} {fundingLabel(pending.funding, t)}</p>}
            </div><div className="review-actions">
              {pending.action === 'payment' && <button type="button" onClick={() => openPayment(pending)}>{t('editPayment')}</button>}
              <button type="button" onClick={cancelEntry}>{t('cancel')}</button>
            </div></div> : <p className="live-hint">{hint}</p>}
            {noticeText && noticeText !== prompt && notice.key !== 'tryAgain' && <p className="live-hint">{noticeText}</p>}
          </div>
          <div className="utility-chips">
            <button className="utility" onClick={() => openPad()}><Grid2X2 size={15} aria-hidden="true" />{t('keypad')}</button>
          </div>
        </section>

        <nav className="segments" aria-label="Stay views">
          {tabs.map(({ id, icon: Icon }) => <button key={id} type="button" aria-pressed={view === id} aria-controls="stay-view"
            onClick={() => changeTab(id)}><Icon size={17} aria-hidden="true" />{t(id)}</button>)}
        </nav>

        <div id="stay-view">
          {view === 'payments' && <Payments stay={stay} total={total} t={t} openPad={() => openPayment()} attach={attach}
            photoBusy={photoBusy} undoPayment={undoPayment} openCamera={(id) => openCamera({ id })}
            deletePayment={askToDeletePayment}
            clearPayments={() => askToDelete(stay.entries.map(({ id }) => id), 'clearPayments',
              t('clearPaymentsPrompt', { count: stay.entries.length, total: money.format(total) }))}
            viewPhoto={(photo) => { cancelScan(); setModal({ type: 'photo', photo }) }} />}
          {view === 'cover' && <Cover stay={stay} t={t} language={state.language} updateField={updateField} openPad={openPad} />}
          {view === 'counter' && <Counter stay={stay} t={t} updateField={updateField} openPad={openPad}
            scan={scan} scanning={scanning} wipe={() => { cancelScan(); setModal({ type: 'wipe' }) }} />}
        </div>
        <LocalNote t={t} />
      </main>

      <footer className="thumb-dock">
        <button className="dock-confirm" type="button" disabled={!pending || pending.caseId !== stay.id} onClick={confirmEntry}>{t('confirm')} ✓</button>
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
        onClose={closeModal} onPrompt={announce} onUpload={saveCameraPhoto} />
        : modal?.type === 'payment' ? <PaymentForm draft={modal.draft} t={t} keypad={modal.keypad} voice={voice} toggleVoice={toggleVoice}
          prompt={voice.transcript?.interim ? voice.transcript.text : t(paymentQuestions[nextPaymentField(modal.draft)] ?? '')}
          onClose={cancelEntry} onSkip={() => fillSpokenPayment('Skip')}
          onChange={(field, value) => setModal((current) => current?.type === 'payment' ? { ...current, draft: { ...current.draft, [field]: value } } : current)}
          onAccept={reviewPayment} />
        : modal?.type === 'keypad' ? <Keypad modal={modal} t={t} onClose={closeModal} onAccept={(amount) => {
        if (modal.caseId !== stateRef.current.active) return closeModal()
        if (changeStay(modal.caseId, (item) => ({ ...item, [modal.field]: String(amount) }))) closeModal()
      }} /> : modal?.type === 'ocr' ? <BillReview modal={modal} t={t} onClose={closeModal} accept={(values) => {
        if (modal.caseId !== stateRef.current.active || changeStay(modal.caseId, (item) => ({ ...item, ...values }))) closeModal()
      }} /> : modal?.type === 'photo' ? <Modal title={t('photoAttached')} t={t} onClose={closeModal}>
        <img className="receipt-photo" src={modal.photo} alt={t('photoAttached')} />
      </Modal> : modal?.type === 'chooseDeletion' ? <Modal title={t('whichPayment')} t={t} onClose={rejectDeletion}>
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
