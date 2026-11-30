import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'
import { Camera, FileText, Pencil, Trash2, Volume2 } from 'lucide-react'
import { Modal, PhotoInput } from './ui'
import { careName, careProfileFields, careSpecialties, documentLines, medicineRunway, prepareMedicine } from './utils/care'
import { timestamp } from './utils/stay'

const documentTypes = ['prescription', 'labReport']

function specialtyLabel(specialty, t) {
  return Object.hasOwn(careSpecialties, specialty) ? t(careSpecialties[specialty][0]) : specialty
}

function CareProfileFields({ profile = {}, t }) {
  return <>
    <label className="ref-field">{t('hospitalName')}<input name="hospitalName" defaultValue={profile.hospitalName} maxLength={120} /></label>
    <label className="ref-field">{t('doctorName')}<input name="doctorName" defaultValue={profile.doctorName} maxLength={120} /></label>
    <label className="ref-field">{t('specialist')}
      <input name="specialist" list="care-specialties" defaultValue={specialtyLabel(profile.specialist, t)} maxLength={120} />
    </label>
    <label className="ref-field">{t('lastCheckup')}<input name="lastCheckup" type="date" defaultValue={profile.lastCheckup} /></label>
  </>
}

async function optionalEnhancement(path, body, signal) {
  const response = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  })
  if (!response.ok) return { fallback: true }
  return response.json()
}

function MedicineForm({ t, medicine, onSave, onCancel, onNotice }) {
  return <form className="dialog-form" onSubmit={(event) => {
    event.preventDefault()
    const form = event.currentTarget
    const values = prepareMedicine(Object.fromEntries(new FormData(form)))
    if (!values) return onNotice('medicineInvalid')
    if (onSave(values) && !medicine) form.reset()
  }}>
    <label className="ref-field">{t('medicineName')}<input name="name" required maxLength={120} defaultValue={medicine?.name} /></label>
    <label className="ref-field">{t('doseInstruction')}<input name="dosage" maxLength={120} placeholder="1-0-1" defaultValue={medicine?.dosage} /></label>
    <div className="grid grid-cols-3 gap-2">
      <label className="ref-field min-w-0">{t('tabletsTotal')}<input className="w-full" name="tabletsTotal" type="number" min="1" max="100000" required
        placeholder={t('tabletsExample')} defaultValue={medicine?.tabletsTotal} /></label>
      <label className="ref-field min-w-0">{t('perDay')}<input className="w-full" name="perDay" type="number" min="0.01" max="100" step="0.01" required defaultValue={medicine?.perDay} /></label>
      <label className="ref-field min-w-0">{t('durationDays')}<input className="w-full" name="durationDays" type="number" min="1" max="10000" defaultValue={medicine?.durationDays ?? ''} /></label>
    </div>
    {medicine ? <div className="dialog-actions">
      <button className="action solid" type="submit">{t('save')}</button>
      <button className="action" type="button" onClick={onCancel}>{t('cancel')}</button>
    </div> : <button className="action solid" type="submit">{t('addMedicine')}</button>}
  </form>
}

function ItemActions({ t, name, onEdit, onDelete }) {
  const editLabel = t('editCareItem', { name })
  const deleteLabel = t('deleteCareItem', { name })
  return <>
    <button className="small-action" type="button" onClick={onEdit} aria-label={editLabel} title={editLabel}><Pencil size={16} aria-hidden="true" /></button>
    <button className="small-action" type="button" onClick={onDelete} aria-label={deleteLabel} title={deleteLabel}><Trash2 size={16} aria-hidden="true" /></button>
  </>
}

function MedicineCard({ medicine, t, now, speak, gemini, language, editing, onEdit, onSave, onDelete, onNotice, reminderControls }) {
  const { days, courseComplete, refill } = medicineRunway(medicine, now)
  const dose = medicine.dosage || t('dailyDose', { count: medicine.perDay })
  const reminder = t('medicineReminder', { name: medicine.name, dose })
  const [loading, setLoading] = useState(false)
  const [audioSource, setAudioSource] = useState(null)
  const audio = useRef(null)
  const request = useRef(null)

  async function enhancedReminder() {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    try {
      const result = await optionalEnhancement('/api/speak', { text: reminder, language },
        AbortSignal.any([controller.signal, AbortSignal.timeout(17_000)]))
      if (controller.signal.aborted) return
      if (!result.audio) return speak(reminder)
      setAudioSource(`data:audio/wav;base64,${result.audio}`)
    } catch {
      if (!controller.signal.aborted) speak(reminder)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const readReminder = useEffectEvent((enhance) => enhance && gemini ? enhancedReminder() : speak(reminder))
  const stopReminder = useEffectEvent(() => {
    request.current?.abort()
    audio.current?.pause()
    setAudioSource(null)
    setLoading(false)
  })
  useEffect(() => {
    const controls = reminderControls.current
    controls.set(medicine.id, { read: readReminder, stop: stopReminder })
    return () => {
      controls.delete(medicine.id)
      request.current?.abort()
    }
  }, [medicine.id, reminderControls, language])

  return <li className="payment-slip dialog-form">
    <div>
      <h3>{medicine.name}</h3>
      <p>{dose}</p>
      <p className="receipt-ref">{t('medicinePlan', { tablets: medicine.tabletsTotal, daily: medicine.perDay })}
        {medicine.durationDays != null && ` · ${t('medicineDuration', { days: medicine.durationDays })}`}</p>
    </div>
    {editing ? <MedicineForm key={JSON.stringify(medicine)} {...{ t, medicine, onSave, onNotice }} onCancel={() => onEdit(null)} /> : <p className={refill && !courseComplete ? 'guidance' : 'receipt-ref'}>
      {courseComplete ? t('courseComplete') : t(refill ? 'refillIn' : 'daysRemaining', { days })}
    </p>}
    <div className="proof-actions">
      <button className="small-action" type="button" onClick={() => speak(reminder)}><Volume2 size={16} aria-hidden="true" />{t('speakReminder')}</button>
      {gemini && <button className="small-action" type="button" onClick={enhancedReminder} disabled={loading}>{t('geminiVoice')}</button>}
      <ItemActions t={t} name={medicine.name} onEdit={() => onEdit(medicine.id)} onDelete={onDelete} />
    </div>
    {audioSource && <audio ref={audio} className="w-full" controls autoPlay src={audioSource} aria-label={t('geminiVoice')} />}
  </li>
}

function DoctorNote({ note, version, t, onSave }) {
  const [draft, setDraft] = useState(note ?? '')
  const [saveFailed, setSaveFailed] = useState(false)
  const [saved, setSaved] = useState({ note, version })
  if (saved.note !== note || saved.version !== version) {
    setSaved({ note, version })
    setDraft(note ?? '')
    setSaveFailed(false)
  }

  return <section className="panel" aria-labelledby="doctor-note-heading">
    <h2 id="doctor-note-heading">{t('doctorNote')}</h2>
    <p id="doctor-note-help">{t('doctorNoteHelp')}</p>
    <form className="dialog-form" onSubmit={(event) => {
      event.preventDefault()
      setSaveFailed(!onSave(event.currentTarget.elements.namedItem('doctorNote').value))
    }}>
      <textarea name="doctorNote" value={draft} onChange={(event) => setDraft(event.target.value)} rows={4}
        className="w-full resize-y rounded-sm border border-[var(--border)] bg-white p-2"
        aria-labelledby="doctor-note-heading" aria-describedby="doctor-note-help" />
      <button className="utility" type="submit">{t('saveDoctorNote')}</button>
      {saveFailed && <p role="alert">{t('storageError')}</p>}
    </form>
    {typeof note === 'string' && <div className="payment-slip dialog-form">
      <span className="funding-tag justify-self-start" role="status">{t('savedBadge')}</span>
      {note && <p className="whitespace-pre-wrap wrap-anywhere">{note}</p>}
    </div>}
  </section>
}

export default function CareView({ stay, t, language, profileForm, profileEditForm, profileDraft, profileEditDraft,
  reminderControls, documentDraft, onDocumentDraft,
  editingId, onEdit, onUpdate, gemini, onProfile, doctorNoteVersion, onSaveDoctorNote, onMedicine, onPhoto, onCamera, onView, onExplain, speak, onNotice }) {
  const checkupFormat = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' })
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  return <div className="view-stack">
    <section className="panel">
      <h2>{t('careProfile')}</h2>
      <datalist id="care-specialties">
        {Object.values(careSpecialties).map(([label]) => <option key={label} value={t(label)} />)}
      </datalist>
      <form ref={profileForm} key={JSON.stringify([language, profileDraft])} className="dialog-form" onSubmit={(event) => {
        event.preventDefault()
        onProfile(Object.fromEntries(new FormData(event.currentTarget)))
      }}>
        <CareProfileFields profile={profileDraft} t={t} />
        <button className="utility" type="submit">{t('saveCareProfile')}</button>
      </form>
      {stay.careProfiles?.length > 0 && <div className="dialog-form">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3>{t('savedCareSummary')}</h3>
          <span className="funding-tag" role="status">{t('savedBadge')}</span>
        </div>
        <ul className="receipt-list">
          {stay.careProfiles.map((profile) => <li key={profile.id} className="payment-slip dialog-form">
            {editingId === profile.id ? <form ref={profileEditForm} key={JSON.stringify([language, profile, profileEditDraft])} className="dialog-form" onSubmit={(event) => {
              event.preventDefault()
              const fields = careProfileFields(Object.fromEntries(new FormData(event.currentTarget)))
              if (!Object.values(fields).some(Boolean)) return onNotice('careProfileEmpty')
              onUpdate('careProfiles', profile.id, fields)
            }}>
              <CareProfileFields profile={profileEditDraft ?? profile} t={t} />
              <div className="dialog-actions">
                <button className="action solid" type="submit">{t('save')}</button>
                <button className="action" type="button" onClick={() => onEdit(null)}>{t('cancel')}</button>
              </div>
            </form> : <>
              <p>{t('hospital')}: {profile.hospitalName || '—'}</p>
              <p>{t('doctor')}: {profile.doctorName || '—'}</p>
              <p>{t('specialist')}: {specialtyLabel(profile.specialist, t) || '—'}</p>
              <p>{t('lastCheckup')}: {profile.lastCheckup
                ? <time dateTime={profile.lastCheckup}>{checkupFormat.format(new Date(profile.lastCheckup))}</time> : '—'}</p>
              <div className="proof-actions">
                <ItemActions t={t} name={profile.doctorName || profile.hospitalName || t('careProfile')}
                  onEdit={() => onEdit(profile.id)} onDelete={() => onUpdate('careProfiles', profile.id)} />
              </div>
            </>}
          </li>)}
        </ul>
      </div>}
    </section>
    <DoctorNote note={stay.doctorNote} version={doctorNoteVersion} t={t} onSave={onSaveDoctorNote} />
    <section className="panel">
      <h2>{t('medicines')}</h2>
      <MedicineForm t={t} onSave={onMedicine} onNotice={onNotice} />
      {(stay.medicines?.length ?? 0) > 0 && <>
        <p className="receipt-ref">{t('runwayEstimate')}</p>
        <ul className="receipt-list">
          {stay.medicines.map((medicine) => <MedicineCard key={medicine.id} {...{ medicine, t, now, speak, gemini, language, onEdit, onNotice, reminderControls }}
            editing={editingId === medicine.id} onSave={(fields) => onUpdate('medicines', medicine.id, fields)}
            onDelete={() => onUpdate('medicines', medicine.id)} />)}
        </ul>
      </>}
    </section>
    <section className="panel">
      <h2>{t('documentLocker')}</h2>
      <label className="ref-field">{t('documentType')}
        <select value={documentDraft.type} onChange={(event) => onDocumentDraft({ ...documentDraft, type: event.target.value })}>
          {documentTypes.map((id) => <option key={id} value={id}>{t(id)}</option>)}
        </select>
      </label>
      <label className="ref-field">{t('documentTitle')}
        <input maxLength={120} value={documentDraft.title} placeholder={t(documentDraft.type)}
          onChange={(event) => onDocumentDraft({ ...documentDraft, title: event.target.value })} />
      </label>
      <div className="dialog-actions">
        <button className="action" type="button" onClick={onCamera}><Camera size={17} aria-hidden="true" />{t('capture')}</button>
        <PhotoInput className="action" label={t('choosePhoto')} onFile={onPhoto} />
      </div>
      {(stay.documents?.length ?? 0) > 0 && <ul className="receipt-list">
        {stay.documents.map((document) => <li key={document.id} className="payment-slip dialog-form">
          <div><h3 className="wrap-anywhere">{document.title || t(document.type)}</h3><time className="receipt-ref" dateTime={document.time}>{timestamp(document.time)}</time></div>
          {editingId === document.id && <form key={document.title} className="dialog-form" onSubmit={(event) => {
            event.preventDefault()
            onUpdate('documents', document.id, { title: careName(new FormData(event.currentTarget).get('title')) })
          }}>
            <label className="ref-field">{t('documentTitle')}
              <input name="title" maxLength={120} defaultValue={document.title} placeholder={t(document.type)} />
            </label>
            <div className="dialog-actions">
              <button className="action solid" type="submit">{t('save')}</button>
              <button className="action" type="button" onClick={() => onEdit(null)}>{t('cancel')}</button>
            </div>
          </form>}
          <div className="proof-actions">
            <button className="small-action" type="button" onClick={() => onView(document)}>{t('viewDocument')}</button>
            <button className="small-action" type="button" onClick={() => onExplain(document, gemini)}><FileText size={16} aria-hidden="true" />{t('explainDocument')}</button>
            <ItemActions t={t} name={document.title || t(document.type)} onEdit={() => onEdit(document.id)}
              onDelete={() => onUpdate('documents', document.id)} />
          </div>
        </li>)}
      </ul>}
    </section>
  </div>
}

export function DocumentExplanation({ ref, document, language, gemini, t, onClose, onReadback, simplify }) {
  const [result, setResult] = useState(null)
  const [enhancement, setEnhancement] = useState(null)
  const enhancementRequest = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    import('./utils/ocr').then(({ readPhotoText }) => readPhotoText(document.photo, controller.signal, language)).then(
      (text) => { if (!controller.signal.aborted) setResult(documentLines(text, document.type)) },
      () => { if (!controller.signal.aborted) setResult({ lines: [], failed: true }) },
    )
    return () => {
      controller.abort()
      enhancementRequest.current?.abort()
    }
  }, [document, language])

  async function enhance() {
    if (!gemini || !result?.lines.length || enhancement?.loading) return
    enhancementRequest.current?.abort()
    const controller = new AbortController()
    enhancementRequest.current = controller
    setEnhancement({ loading: true })
    try {
      const { explanation } = await optionalEnhancement('/api/explain-doc', {
        text: result.lines.join('\n'), type: document.type, language,
      }, AbortSignal.any([controller.signal, AbortSignal.timeout(17_000)]))
      if (!controller.signal.aborted) setEnhancement(explanation ? { explanation } : { failed: true })
    } catch {
      if (!controller.signal.aborted) setEnhancement({ failed: true })
    }
  }

  function read() {
    if (enhancement?.explanation) return onReadback?.('explainDocument', { message: enhancement.explanation })
    if (!result) return
    if (!result.lines.length) return onReadback?.(result.failed ? 'documentFailed' : 'documentEmpty')
    const heading = t(result.hasKeyLines ? `${document.type}Explanation` : 'documentRawLines')
    onReadback?.('explainDocument', { message: [heading, ...result.lines, t('documentReview')].join(' ') })
  }
  const readBack = useEffectEvent(read)
  useImperativeHandle(ref, () => ({ read, enhance }))
  const simplifyResult = useEffectEvent(enhance)
  useEffect(() => {
    if (result?.lines.length && gemini && simplify) void simplifyResult()
  }, [result, gemini, simplify])
  useEffect(() => { readBack() }, [result, enhancement?.explanation])

  return <Modal title={t('explainDocument')} t={t} onClose={onClose}>
    <div className="receipt-summary" aria-live="polite" aria-busy={!result}>
      {!result ? <p>{t('readingDocument')}</p> : result.lines.length ? <>
        <p>{t(result.hasKeyLines ? `${document.type}Explanation` : 'documentRawLines')}</p>
        <ul className="grid gap-2 pl-5 list-disc">{result.lines.map((line, index) => <li className="wrap-anywhere" key={index}>{line}</li>)}</ul>
        <p className="receipt-ref">{t('documentReview')}</p>
        {gemini && <button className="action" type="button" disabled={enhancement?.loading} onClick={enhance}>{t('geminiExplain')}</button>}
        {enhancement?.explanation && <p className="ocr-text">{enhancement.explanation}</p>}
        {enhancement?.failed && <p>{t('geminiFallback')}</p>}
      </> : <p>{t(result.failed ? 'documentFailed' : 'documentEmpty')}</p>}
    </div>
  </Modal>
}
