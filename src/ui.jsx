import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Camera, ChevronDown, Delete, Grid2X2, Pencil, ReceiptText, Trash2, X } from 'lucide-react'
import { parseIndianAmount } from './utils/reconcile'
import { defaultCategory, paymentCategories } from './utils/categories'
import { applyNumberKey, canSkipPaymentField, fundingSources, nextPaymentField, payeeOptions, preparePayment, suggestedPayee } from './utils/payment'
import { stayName, timestamp } from './utils/stay'

export function PhotoInput({ label, children, onFile, disabled = false, className = '', inputRef }) {
  const fallbackRef = useRef(null)
  const input = inputRef ?? fallbackRef
  return (
    <>
      <input ref={input} type="file" accept="image/*" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) onFile(file)
      }} />
      <button className={className} type="button" disabled={disabled} onClick={() => input.current.click()}>
        {children ?? <Camera size={17} aria-hidden="true" />}{label}
      </button>
    </>
  )
}

export function MoneyField({ id, t, label, value, onChange, openPad }) {
  const invalid = value.trim() !== '' && parseIndianAmount(value) === null
  return (
    <div className="money-field">
      <label htmlFor={id}>{label}</label>
      <div className="amount-input">
        <span aria-hidden="true">₹</span>
        <input id={id} inputMode="decimal" value={value} placeholder="0" maxLength={32}
          onChange={(event) => onChange(event.target.value)} aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined} />
        {openPad && <button type="button" className="field-pad" onClick={openPad} aria-label={`${t('keypad')} · ${label}`}>
          <Grid2X2 size={15} aria-hidden="true" />{t('keypad')}
        </button>}
      </div>
      {invalid && <small className="field-error" id={`${id}-error`}>{t('invalid')}</small>}
    </div>
  )
}

export const ModalVoice = createContext(null)

export function Modal({ title, t, onClose, children, alert = false }) {
  const voice = useContext(ModalVoice)
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog ref={dialog} className={alert ? 'safety-dialog' : 'sheet'} aria-labelledby="dialog-title"
      role={alert ? 'alertdialog' : undefined} onCancel={(event) => {
        event.preventDefault()
        if (!alert) onClose()
      }}>
      <div className="dialog-content">
        <header className="dialog-header">
          <h2 id="dialog-title">{title}</h2>
          {voice && <button className="utility" type="button" aria-pressed={voice.active} onClick={voice.toggle}>{t(voice.active ? 'stopMic' : 'mic')}</button>}
          {!alert && <button type="button" className="close-button" onClick={onClose} aria-label={t('close')}><X aria-hidden="true" size={22} /></button>}
        </header>
        {voice?.typedFallback && <form className="flex gap-2" onSubmit={(event) => {
          event.preventDefault()
          const input = event.currentTarget.elements.namedItem('command')
          const command = input.value.trim()
          input.value = ''
          if (command) voice.run(command)
        }}>
          <input type="search" name="command" className="utility min-w-0 grow" aria-label={t('typeCommand')} placeholder={t('typeCommand')} autoComplete="off" />
          <button className="utility" type="submit">{t('runCommand')}</button>
        </form>}
        {children}
      </div>
    </dialog>
  )
}

export function CaseSelector({ menu, stay, stays, t, onSelect, onEdit, onDelete }) {
  const label = stayName(stay, t)
  const cases = stays.map((item) => ({
    ...item, label: stayName(item, t), date: Number.isFinite(Date.parse(item.createdAt)) ? timestamp(item.createdAt) : '',
  }))

  useEffect(() => {
    function closeOutside(event) {
      if (menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [menu])

  function closeMenu() {
    menu.current.open = false
    menu.current.querySelector('summary').focus()
  }

  function select(id) {
    closeMenu()
    onSelect(id)
  }

  return <div className="case-select">
    <details ref={menu} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
    }} onKeyDown={(event) => {
      if (event.key === 'Escape' && menu.current.open) {
        event.preventDefault()
        closeMenu()
      }
    }}>
      <summary className="case-trigger" aria-label={t('selectCase', { label })}>
        <ReceiptText className="case-receipt" size={17} aria-hidden="true" />
        <span className="case-label" title={label}>{label}</span>
        <ChevronDown className="case-chevron" size={15} aria-hidden="true" />
      </summary>
      <div className="case-menu">
        {cases.map((item) => {
          const sameLabel = cases.filter((other) => other.label === item.label)
          const selectCase = <button type="button" key={item.id} aria-current={item.id === stay.id || undefined} onClick={() => select(item.id)}>
            <span>{item.label}</span>
            {sameLabel.length > 1 && <small>
              {item.date ? <time dateTime={item.createdAt}>{item.date}</time> : t('unknownCaseDate')}
              {sameLabel.filter((other) => other.date === item.date).length > 1 && ` · #${String(item.number).padStart(2, '0')}`}
            </small>}
          </button>
          if (item.id === 'sample') return selectCase
          return <div className="case-menu-row" key={item.id}>
            {selectCase}
            <button type="button" className="case-trash" aria-label={t('deleteCaseLabel', { label: item.label })}
              title={t('deleteCaseLabel', { label: item.label })} onClick={() => { closeMenu(); onDelete(item) }}>
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        })}
        {!stays.some(({ id }) => id === 'sample') && <button type="button" onClick={() => select('sample')}><span>{t('sampleStay')}</span></button>}
        <button type="button" onClick={() => select('new')}>{t('newCase')}</button>
      </div>
    </details>
    {stay.id !== 'sample' && <button type="button" className="case-pencil" aria-label={t('renameStay')} title={t('renameStay')}
      onClick={onEdit}><Pencil size={16} aria-hidden="true" /></button>}
  </div>
}

export function CaseNameEditor({ ref, name, label, required, t, onClose, onAccept }) {
  const [value, setValue] = useState(name)
  return <form ref={ref} className="case-name-editor" onKeyDown={(event) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      onClose()
    }
  }} onSubmit={(event) => {
    event.preventDefault()
    if (!required || value.trim()) onAccept(value.trim())
  }}>
    <input aria-label={label} value={value} autoFocus required={required} onChange={(event) => setValue(event.target.value)} maxLength={60} />
    <button className="utility" type="submit" aria-label={t('saveName')} disabled={required && !value.trim()}>{t('save')}</button>
    <button className="utility case-cancel" type="button" aria-label={t('cancel')} title={t('cancel')} onClick={onClose}>
      <X size={16} aria-hidden="true" />
    </button>
  </form>
}

function NumberKeys({ value, change, t }) {
  return <div className="key-grid" aria-label={t('keypad')}>
    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'delete'].map((key) => (
      <button type="button" key={key} aria-label={key === 'delete' ? t('removeDigit') : undefined}
        onClick={() => change(applyNumberKey(value, key))}>
        {key === 'delete' ? <Delete size={20} aria-hidden="true" /> : key}
      </button>
    ))}
  </div>
}

export function PaymentForm({ draft, t, keypad, prompt, onChange, onClose, onSkip, onAccept }) {
  const payment = preparePayment(draft)
  const payee = draft.payeeChoice ?? suggestedPayee(draft.recipient, t)
  return <Modal title={t('addPayment')} t={t} onClose={onClose}>
    {prompt && <p className="live-prompt">{prompt}</p>}
    <form className="dialog-form" onSubmit={(event) => {
      event.preventDefault()
      if (payment) onAccept(payment)
    }}>
      <fieldset className="category-picker">
        <legend>{t('category')}</legend>
        <div className="category-pills">
          {Object.entries(paymentCategories).map(([id, label]) => <label key={id}>
            <input type="radio" name="payment-category" value={id} checked={(draft.category ?? defaultCategory) === id}
              onChange={() => onChange('category', id)} />
            <span>{t(label)}</span>
          </label>)}
        </div>
      </fieldset>
      <MoneyField id="payment-amount" t={t} label={t('amount')} value={draft.amount}
        onChange={(value) => onChange('amount', value)} openPad={() => onChange('keypad', !keypad)} />
      {keypad && <NumberKeys value={draft.amount} change={(value) => onChange('amount', value)} t={t} />}
      <label className="ref-field">{t('recipient')}
        <select value={payee} onChange={(event) => {
          const choice = event.target.value
          onChange('payeeChoice', choice)
          onChange('recipient', choice && choice !== 'Other' ? t(payeeOptions[choice]) : '')
        }} required>
          <option value="">{t('choosePayee')}</option>
          {Object.entries(payeeOptions).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
        </select>
      </label>
      {payee === 'Other' && <label className="ref-field">{t('otherPayee')}
        <input value={draft.recipient} onChange={(event) => onChange('recipient', event.target.value)} maxLength={60} required />
      </label>}
      <label className="ref-field">{t('paymentHospital')}
        <input value={draft.hospitalName} onChange={(event) => onChange('hospitalName', event.target.value)} maxLength={120} />
      </label>
      <label className="ref-field">{t('paymentName')}
        <input value={draft.name ?? ''} onChange={(event) => onChange('name', event.target.value)} maxLength={60} />
      </label>
      <label className="ref-field">{t('optionalRef')}
        <input value={draft.receipt ?? ''} onChange={(event) => onChange('receipt', event.target.value)} maxLength={60} placeholder="CT-001" />
      </label>
      <label className="ref-field">{t('fundingSource')}
        <select value={draft.funding} onChange={(event) => onChange('funding', event.target.value)} required>
          <option value="">{t('chooseFunding')}</option>
          {Object.entries(fundingSources).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
        </select>
      </label>
      <div className="dialog-actions">
        <button className="action" type="button" onClick={onClose}>{t('cancel')}</button>
        {canSkipPaymentField(nextPaymentField(draft)) && <button className="action" type="button" onClick={onSkip}>{t('skip')}</button>}
        <button className="action solid" type="submit" disabled={!payment}>{t('reviewPayment')}</button>
      </div>
    </form>
  </Modal>
}

export function Keypad({ modal, t, onClose, onAccept, onChange }) {
  const value = modal.value ?? ''
  const amount = parseIndianAmount(value)
  return (
    <Modal title={t(modal.field)} t={t} onClose={onClose}>
      <form className="dialog-form" onSubmit={(event) => {
        event.preventDefault()
        if (amount !== null) onAccept(amount)
      }}>
        <MoneyField id="pad-amount" label={t(modal.field)} t={t} value={value} onChange={onChange} />
        <NumberKeys value={value} change={onChange} t={t} />
        <button className="action solid" type="submit" disabled={amount === null}>{t('confirm')} ✓</button>
      </form>
    </Modal>
  )
}
