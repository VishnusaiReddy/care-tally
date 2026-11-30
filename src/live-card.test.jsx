// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { translator } from './i18n'
import { makeSample, makeStay, STORAGE_KEY } from './utils/stay'

vi.mock('./utils/stay', async (importOriginal) => ({
  ...await importOriginal(),
  receiptPhoto: async () => 'data:image/jpeg;base64,photo',
}))
vi.mock('./utils/ocr', () => ({
  readPhotoText: async () => 'City Lab\nHemoglobin 12 g/dL\nWBC 6200 cells/uL',
  scanBill: async () => ({ finalBill: '58500', deducted: '12000' }),
}))

let root
let recognition

class TestRecognition {
  results = []
  processLocally = false

  start() {
    this.results = []
    recognition = this
    this.onstart()
  }

  abort() {
    this.onend?.()
  }
}

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('SpeechRecognition', TestRecognition)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  recognition = null
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(document.querySelector('#root'))
})

afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderApp(stay) {
  if (stay) localStorage.setItem(STORAGE_KEY, JSON.stringify({ active: stay.id, language: 'en', stays: [stay], caseListVersion: 1 }))
  act(() => root.render(<App />))
}

function clickButton(label, scope = document) {
  const button = [...scope.querySelectorAll('button')].find((item) => item.textContent.trim() === label)
  expect(button, `Missing ${label} button`).toBeDefined()
  expect(button.disabled, `${label} button is disabled`).toBe(false)
  act(() => button.click())
}

function speak(text) {
  recognition.results.push(Object.assign([{ transcript: text }], { isFinal: true }))
  act(() => recognition.onresult({ results: recognition.results }))
}

function savedEntries() {
  return JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].entries
}

it('restores the default sample stay after deleting a payment and reloading', () => {
  renderApp()
  clickButton('Load Sample Stay')
  const deletedPayment = document.querySelector('button[aria-label^="Delete ₹800 at "]')
  act(() => deletedPayment.click())
  clickButton('Yes', document.querySelector('dialog[open]'))

  act(() => root.unmount())
  root = createRoot(document.querySelector('#root'))
  renderApp()
  expect(document.querySelector('.advance-total .hero-number').textContent).toBe('₹15,000')

  clickButton('Load Sample Stay')
  expect(document.querySelector('.advance-total .hero-number').textContent).toBe('₹15,800')
  const { active, stays } = JSON.parse(localStorage.getItem(STORAGE_KEY))
  expect(active).toBe('sample')
  expect(stays.find(({ id }) => id === 'sample')).toMatchObject({
    finalBill: '58,500',
    deducted: '12,000',
    entries: [
      { amount: 10000, receipt: 'CT-041', time: '2026-11-27T06:10:00.000Z' },
      { amount: 5000, receipt: 'CT-052', time: '2026-11-28T08:50:00.000Z' },
      { amount: 800, receipt: '', time: '2026-11-29T03:40:00.000Z' },
    ],
  })
})

it.each([
  { language: 'English', code: 'en', keypad: 'Keypad', mic: 'Mic', sample: 'Sample Stay' },
  { language: 'हिन्दी', code: 'hi', keypad: 'कीपैड', mic: 'माइक', sample: 'नमूना भर्ती' },
  { language: 'తెలుగు', code: 'te', keypad: 'కీప్యాడ్', mic: 'మైక్', sample: 'నమూనా చేరిక' },
])('shows the localized sample and no fixed-amount payment buttons in $language ($code)', ({ language, code, keypad, mic, sample }) => {
  renderApp()
  clickButton(language, document.querySelector('.language-pill'))
  expect(document.documentElement.lang).toBe(code)
  expect(document.querySelector('.case-label').textContent).toBe(sample)
  const buttons = document.querySelectorAll('.live-card button')
  expect([...buttons].map((button) => button.textContent.trim())).toEqual([keypad])
  expect(document.querySelector('.mic-button').textContent.trim()).toBe(mic)
})

it('opens the payment form with a blank amount and number keys from the live card Keypad', () => {
  renderApp()
  clickButton('Keypad', document.querySelector('.live-card'))
  expect(document.querySelector('dialog[open] h2').textContent).toBe('Add a payment')
  expect(document.querySelector('#payment-amount').value).toBe('')
  expect(document.querySelectorAll('dialog[open] .key-grid button')).toHaveLength(12)
})

it('logs a Keypad payment after review and confirmation', () => {
  renderApp(makeStay('test', 'case', 1))
  const dock = document.querySelector('.thumb-dock')
  clickButton('+ Add Payment', dock)
  expect(document.querySelector('dialog[open] h2').textContent).toBe('Add a payment')
  clickButton('Cancel', document.querySelector('dialog[open] .dialog-actions'))
  clickButton('Keypad', document.querySelector('.live-card'))
  const dialog = document.querySelector('dialog[open]')
  expect(dialog.querySelector('input[name="payment-category"]:checked').value).toBe('hospital')
  act(() => dialog.querySelector('input[name="payment-category"][value="opd"]').click())
  for (const digit of '1234') clickButton(digit, dialog.querySelector('.key-grid'))
  expect(dialog.querySelector('#payment-amount').value).toBe('1234')
  const [payee, funding] = dialog.querySelectorAll('select')
  for (const [select, value] of [[payee, 'Billing'], [funding, 'own']]) {
    act(() => {
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  clickButton('Review payment', dialog)
  expect(savedEntries()).toEqual([])
  clickButton('Confirm ✓', dock)
  expect(dock.querySelector('.dock-action').textContent).toBe('+ Add Payment')
  expect(savedEntries()).toMatchObject([{ amount: 1234, recipient: 'Billing', funding: 'own', category: 'opd' }])
  expect(document.querySelector('.payment-slip').textContent).toContain('₹1,234')
})

it('previews a payment with spoken details immediately and saves it after confirmation', () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  expect(document.querySelector('.live-card [role="status"]').textContent).toBe('Listening…')
  speak('Paid 2375 at billing receipt 0421')
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(document.querySelector('.live-card .live-prompt').textContent).toBe('Add a payment · ₹2,375')
  expect(savedEntries()).toEqual([])
  speak('Yes')
  expect(savedEntries()).toMatchObject([{ amount: 2375, recipient: 'billing', receipt: '0421', funding: 'own' }])
  expect(document.querySelector('.payment-slip').textContent).toContain('₹2,375')
})

it('guides an amount-only voice payment through each question before asking for confirmation', () => {
  renderApp({ ...makeStay('test', 'case', 1), careProfile: { hospitalName: 'Previous Hospital' } })
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('Paid 5000')
  const dialog = document.querySelector('dialog[open]')
  expect(dialog.querySelector('#payment-amount').value).toBe('5000')
  expect([...dialog.querySelectorAll('select')].map(({ value }) => value)).toEqual(['', ''])
  expect(dialog.querySelector('.ref-field input[maxlength="120"]').value).toBe('')
  const answers = [
    ['Where did you pay?', 'Billing'],
    ['Which hospital or clinic?', 'Hospital Apollo Hospitals'],
    ['What is the patient or payee name?', 'Kiran'],
    ['What is the receipt number?', '7777'],
    ['What funded the payment?', 'Insurance'],
  ]
  for (const [prompt, answer] of answers) {
    expect(dialog.querySelector('.live-prompt').textContent).toContain(prompt)
    speak(answer)
  }
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(document.querySelector('.stage-review').textContent).toContain('Say Yes to save, Edit to change, or No to cancel.')
  expect(savedEntries()).toEqual([])
  speak('Yes')
  expect(savedEntries()).toMatchObject([{
    amount: 5000, recipient: 'Billing', hospitalName: 'Apollo Hospitals', name: 'Kiran', receipt: '7777', funding: 'insurance',
  }])
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].careProfiles[0].hospitalName).toBe('Previous Hospital')
})

it('accepts typed commands only as the fallback and previews populated fields with colons', () => {
  vi.stubGlobal('SpeechRecognition', undefined)
  vi.stubGlobal('webkitSpeechRecognition', undefined)
  renderApp(makeStay('test', 'case', 1))
  expect(document.querySelector('.voice-status').textContent).toBe('Voice unavailable')
  const input = document.querySelector('input[placeholder="Type voice command..."]')
  const type = (command) => {
    input.value = command
    clickButton('Run', input.form)
  }
  type('paid 5000rs')
  let preview = document.querySelector('.stage-review').textContent
  expect(preview).toContain('Category: Hospital Advance')
  expect(preview).toContain('Paid to: Billing')
  expect(preview).toContain('Funding source: Own money')
  expect(preview).not.toMatch(/Patient or payee:|Receipt number:/u)
  type('yes')
  type('paid 2000 to pharmacy for Kiran receipt 7777 insurance')
  preview = document.querySelector('.stage-review').textContent
  expect(preview).toContain('Patient or payee: Kiran')
  expect(preview).toContain('Receipt number: 7777')
  expect(preview).toContain('Funding source: Insurance')
  type('yes')
  type('total paid today')
  expect(document.querySelector('.live-prompt').textContent).toBe('Total paid today · ₹7,000')
  expect(savedEntries()).toMatchObject([{ amount: 5000, recipient: 'Billing', funding: 'own' },
    { amount: 2000, recipient: 'pharmacy', name: 'Kiran', receipt: '7777', funding: 'insurance' }])
  expect(document.querySelector('.payment-log .section-heading button').textContent).toBe('Undo last payment')
})

it('uses the existing edit and delete confirmation flows for voice commands', () => {
  renderApp(makeStay('test', 'case', 1))
  expect(document.querySelector('input[name="command"]')).toBeNull()
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('567 rs')
  expect(document.querySelector('#payment-amount').value).toBe('567')
  for (const skip of ['Skip', 'Next', 'Pass', 'Leave it', 'None']) speak(skip)
  expect(document.querySelector('.stage-review').textContent).toContain('Paid to: Billing')
  expect(document.querySelector('.stage-review').textContent).toContain('Funding source: Own money')
  expect(document.querySelector('.stage-review').textContent).not.toMatch(/Hospital:|Patient or payee:|Receipt number:/u)
  speak('Edit')
  expect(document.querySelector('#payment-amount').value).toBe('567')
  clickButton('Review payment', document.querySelector('dialog[open]'))
  speak('yes')
  const [original] = savedEntries()
  speak('edit payment')
  const dialog = document.querySelector('dialog[open]')
  const funding = dialog.querySelectorAll('select')[1]
  act(() => {
    funding.value = 'scheme'
    funding.dispatchEvent(new Event('change', { bubbles: true }))
  })
  clickButton('Review payment', dialog)
  speak('yes')
  expect(savedEntries()).toEqual([{ ...original, funding: 'scheme' }])
  speak('delete last payment')
  expect(savedEntries()).toHaveLength(1)
  speak('yes')
  expect(savedEntries()).toEqual([])
})

it('cancels Delete payment when onresult supplies a bare No transcript', async () => {
  renderApp()
  clickButton('Load Sample Stay')
  clickButton('Mic', document.querySelector('.thumb-dock'))
  const original = savedEntries()
  speak('delete payment 1')
  expect(document.querySelector('dialog[open] h2').textContent).toBe('Delete payment')

  act(() => recognition.onresult({ results: [[{ transcript: 'No' }]] }))

  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(document.querySelector('.live-card .live-prompt').textContent).toBe('Deletion cancelled.')
  expect(savedEntries()).toEqual(original)
  await act(async () => speak('Yes'))
  expect(savedEntries()).toEqual(original)
})

it.each(['deletion', 'preview'])('ignores replies during the spoken %s prompt and accepts a fresh reply after cooldown', (flow) => {
  vi.useFakeTimers()
  try {
    const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: 'en-IN', localService: true }] }
    vi.stubGlobal('speechSynthesis', speech)
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
    renderApp()
    clickButton('Load Sample Stay')
    clickButton('Mic', document.querySelector('.thumb-dock'))
    const original = savedEntries()
    speak(flow === 'deletion' ? 'delete payment 1' : 'paid 5000 at billing receipt 7777')
    expect(document.querySelector('.voice-status').textContent).toBe('Speaking…')
    speak('Yes')
    expect(savedEntries()).toEqual(original)
    recognition.results.push(Object.assign([{ transcript: 'No' }], { isFinal: false }))
    act(() => recognition.onresult({ results: recognition.results }))
    expect(speech.cancel).not.toHaveBeenCalled()
    expect(savedEntries()).toEqual(original)
    const [utterance] = speech.speak.mock.lastCall
    act(() => {
      utterance.onend()
      vi.advanceTimersByTime(599)
    })
    speak('Yes')
    expect(savedEntries()).toEqual(original)
    act(() => vi.advanceTimersByTime(1))
    expect(document.querySelector('.voice-status').textContent).toBe('Listening…')
    speak('Nope')

    if (flow === 'deletion') {
      expect(document.querySelector('dialog[open]')).toBeNull()
      expect(document.querySelector('.live-card .live-prompt').textContent).toBe('Deletion cancelled.')
    } else {
      expect(document.querySelector('.stage-review')).toBeNull()
      expect(document.querySelector('.live-card .live-prompt').textContent).toBe(translator('en')('notSaved'))
    }
    expect(savedEntries()).toEqual(original)
  } finally {
    vi.useRealTimers()
  }
})

const negativeReplies = ['No', 'no.', 'NO!', 'nope', 'nah', 'cancel', 'stop', 'wrong', 'dont', "don't", 'don’t', 'नहीं', 'ना', 'रद्द', 'వద్దు', 'కాదు']

it.each(negativeReplies)('cancels a pending payment deletion on %s without stopping the mic', (reply) => {
  renderApp()
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('delete payment 1')
  expect(document.querySelector('dialog[open] h2').textContent).toBe('Delete payment')
  speak(reply)
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(document.querySelector('.live-card .live-prompt').textContent).toBe('Deletion cancelled.')
  expect(document.querySelectorAll('.payment-slip')).toHaveLength(3)
  expect(document.querySelector('.live-card [role="status"]').textContent).toBe('Listening…')
})

it.each(negativeReplies)('rejects a staged payment on %s without stopping the mic', (reply) => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('paid 2000 at Apollo pharmacy for Kiran receipt 7777 insurance')
  expect(document.querySelector('.stage-review')).not.toBeNull()
  speak(reply)
  expect(document.querySelector('.stage-review')).toBeNull()
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(document.querySelector('.live-card .live-prompt').textContent).toBe(translator('en')('notSaved'))
  expect(document.querySelector('.voice-status').textContent).toBe(translator('en')('listening'))
  expect(savedEntries()).toEqual([])
})

it('reopens the populated payment preview on Edit', () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('paid 2000 at Apollo pharmacy for Kiran receipt 7777 insurance')
  expect(document.querySelector('.stage-review')).not.toBeNull()
  speak('Edit')
  const dialog = document.querySelector('dialog[open]')
  expect(dialog.querySelector('h2').textContent).toBe('Add a payment')
  expect(dialog.querySelector('#payment-amount').value).toBe('2000')
  expect(dialog.querySelector('input[name="payment-category"]:checked').value).toBe('pharmacy')
  expect([...dialog.querySelectorAll('select')].map((select) => select.value)).toEqual(['Billing', 'insurance'])
  expect(dialog.querySelector('input[maxlength="120"]').value).toBe('Apollo pharmacy')
  expect(dialog.querySelector('input[maxlength="60"]:not([placeholder])').value).toBe('Kiran')
  expect(dialog.querySelector('input[placeholder="CT-001"]').value).toBe('7777')
  expect(savedEntries()).toEqual([])
})

it('uses the delete button cancellation feedback immediately on an interim No', () => {
  vi.useFakeTimers()
  try {
    renderApp()
    clickButton('Mic', document.querySelector('.thumb-dock'))
    speak('delete payment 1')
    const headline = document.querySelector('.live-card .live-prompt')
    recognition.results.push(Object.assign([{ transcript: 'NO' }], { isFinal: false }))
    act(() => recognition.onresult({ results: recognition.results }))
    expect(document.querySelector('dialog[open]')).toBeNull()
    expect(headline.textContent).toBe('Deletion cancelled.')
    act(() => vi.advanceTimersByTime(3500))
    expect(headline.textContent).toBe('What would you like to log?')
  } finally {
    vi.useRealTimers()
  }
})

it('displays and speaks the active case payment summary', () => {
  const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: 'en-IN', localService: true }] }
  vi.stubGlobal('speechSynthesis', speech)
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    constructor(text) { this.text = text }
  })
  renderApp()
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('summary')
  expect(document.querySelector('.live-prompt').textContent).toBe('Total paid · ₹15,800')
  expect(speech.speak).toHaveBeenCalledWith(expect.objectContaining({ text: 'Total paid. ₹15,800' }))
})

it('gives each new feedback message 3.5 seconds then restores the localized prompt', () => {
  vi.useFakeTimers()
  try {
    renderApp({ ...makeStay('test', 'case', 1), documents: [
      { id: 'report-1', type: 'labReport', time: new Date().toISOString() },
      { id: 'report-2', type: 'labReport', time: new Date().toISOString() },
    ] })
    clickButton('Mic', document.querySelector('.thumb-dock'))
    const headline = document.querySelector('.live-card .live-prompt')
    speak('delete last report')
    speak('yes')
    expect(headline.textContent).toBe('Document deleted.')
    act(() => vi.advanceTimersByTime(3000))
    speak('delete last report')
    speak('yes')
    act(() => vi.advanceTimersByTime(3499))
    expect(headline.textContent).toBe('Document deleted.')
    act(() => vi.advanceTimersByTime(1))
    expect(headline.textContent).toBe('What would you like to log?')
    clickButton('हिन्दी', document.querySelector('.language-pill'))
    expect(headline.textContent).toBe('आप क्या दर्ज करना चाहते हैं?')
  } finally {
    vi.useRealTimers()
  }
})

it('leaves the payment confirmation headline visible when an earlier feedback timer would expire', () => {
  vi.useFakeTimers()
  try {
    renderApp(makeStay('test', 'case', 1))
    clickButton('Mic', document.querySelector('.thumb-dock'))
    const headline = document.querySelector('.live-card .live-prompt')
    speak('delete last report')
    expect(headline.textContent).toBe('No document of that type in this case.')
    speak('Paid 5000 at billing receipt 7777')
    act(() => vi.advanceTimersByTime(4000))
    expect(headline.textContent).toBe('Add a payment · ₹5,000')
    expect(document.querySelector('.stage-review').textContent).toContain('Say Yes to save, Edit to change, or No to cancel.')
  } finally {
    vi.useRealTimers()
  }
})

async function selectCameraPhoto() {
  const input = document.querySelector('dialog[open] input[type="file"]')
  Object.defineProperty(input, 'files', { value: [new File(['photo'], 'receipt.jpg', { type: 'image/jpeg' })] })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
}

it('reviews, edits, cancels and applies the camera bill scan by voice', async () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('Scan final bill')
  await selectCameraPhoto()
  await act(async () => speak('Upload'))
  expect(document.querySelector('#ocr-final').value).toBe('58500')
  speak('Final bill is 60000')
  expect(document.querySelector('#ocr-final').value).toBe('60000')
  speak('Cancel')
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(document.querySelector('#finalBill').value).toBe('')
  speak('Scan final bill')
  await selectCameraPhoto()
  await act(async () => speak('Upload'))
  speak('Use amounts')
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(document.querySelector('#finalBill').value).toBe('58500')
  expect(document.querySelector('#deducted').value).toBe('12000')
})

it.each(['tap', 'voice'])('assigns the photo to the selected numbered payment by %s', async (method) => {
  renderApp()
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('scan receipt')
  await selectCameraPhoto()
  const dialog = document.querySelector('dialog[open]')
  expect(dialog.querySelector('h2').textContent).toBe('Which payment is this receipt for?')
  expect(dialog.querySelectorAll('.stamp')).toHaveLength(2)
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  if (method === 'voice') speak('payment 1')
  else act(() => [...dialog.querySelectorAll('button')].find((button) => button.textContent.startsWith('01')).click())
  expect(savedEntries().map(({ photo }) => Boolean(photo))).toEqual([true, false, false])
})

it('keeps direct camera attachment on the payment card without a chooser', async () => {
  renderApp()
  clickButton('Receipt camera', document.querySelectorAll('.payment-slip')[1])
  await selectCameraPhoto()
  const dialog = document.querySelector('dialog[open]')
  expect(dialog.querySelector('h2').textContent).toBe('Receipt camera')
  clickButton('Upload', dialog)
  expect(savedEntries().map(({ photo }) => Boolean(photo))).toEqual([false, true, false])
})

it('saves per-case care details by form and voice, and prefills the payment hospital', () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  expect(recognition.processLocally).toBe(false)
  speak('open medicines')
  const profile = document.querySelector('#stay-view form')
  profile.elements.namedItem('hospitalName').value = 'Vijaya Clinic'
  clickButton('Save care profile', profile)
  speak('hospital Vijaya Clinic')
  speak('doctor Dr. Rao')
  speak('save care profile')
  speak('add medicine Telma 40 30 tablets 1 daily')
  expect(document.querySelector('#stay-view').textContent).toContain('Telma 40')
  expect(document.querySelector('#stay-view').textContent).toContain('30 days remaining')
  expect(document.querySelector('#stay-view .receipt-list').textContent).toContain('Doctor: Dr. Rao')
  clickButton('+ Add Payment', document.querySelector('.thumb-dock'))
  const payment = document.querySelector('dialog[open]')
  expect(payment.querySelector('.ref-field input[maxlength="120"]').value).toBe('Vijaya Clinic')
  clickButton('Cancel', payment.querySelector('.dialog-actions'))
  speak('paid 800 at Apollo Hospital')
  expect(document.querySelector('.stage-review').textContent).toContain('Hospital: Apollo Hospital')
  speak('Yes')
  expect(savedEntries()).toMatchObject([{ amount: 800, recipient: 'Billing', hospitalName: 'Apollo Hospital' }])
  expect(document.querySelector('.payment-slip').textContent).toContain('Paid to: Billing — Apollo Hospital')
  speak('open counter card')
  expect(document.querySelector('.ticket-heading').textContent).toContain('Apollo Hospital')
  expect(decodeURIComponent(document.querySelector('a[href^="https://wa.me"]').href)).toContain('Apollo Hospital')
  clickButton('Load Sample Stay')
  clickButton('Care & Meds', document.querySelector('.segments'))
  expect(document.querySelector('input[name="hospitalName"]').value).toBe('City General Hospital')
  expect(document.querySelector('input[name="doctorName"]').value).toBe('Dr. Ananya Sharma')
  expect(document.querySelector('#stay-view').textContent).not.toContain('Telma 40')
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
  expect(saved.stays.find(({ id }) => id === 'test')).toMatchObject({
    careProfiles: [{ hospitalName: 'Vijaya Clinic', doctorName: '' }, { hospitalName: 'Vijaya Clinic', doctorName: 'Dr. Rao' }],
    medicines: [{ name: 'Telma 40', tabletsTotal: 30, perDay: 1 }],
  })
})

it('adds a medicine, speaks its logged dose, and explains an attached report with local OCR', async () => {
  const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: 'en-IN', localService: true }] }
  vi.stubGlobal('speechSynthesis', speech)
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    constructor(text) { this.text = text }
  })
  renderApp(makeStay('test', 'case', 1))
  clickButton('Care & Meds', document.querySelector('.segments'))
  const form = document.querySelector('input[name="dosage"]').form
  const values = { name: 'Example medicine', dosage: '1-0-1 after food', tabletsTotal: '6', perDay: '2', durationDays: '10' }
  for (const [field, value] of Object.entries(values)) form.elements.namedItem(field).value = value
  clickButton('Add medicine', form)
  expect(document.querySelector('.guidance').textContent).toBe('Refill in 3 days')
  clickButton('Speak Reminder')
  expect(speech.speak).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining(values.dosage) }))
  const selector = document.querySelector('#stay-view select')
  act(() => {
    selector.value = 'labReport'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const input = document.querySelector('#stay-view input[type="file"]')
  Object.defineProperty(input, 'files', { value: [new File(['photo'], 'lab.jpg', { type: 'image/jpeg' })] })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
  await act(async () => clickButton('Explain in Simple Language'))
  expect(document.querySelector('dialog[open]').textContent).toContain('Hemoglobin 12 g/dL')
  expect(document.querySelector('dialog[open]').textContent).not.toContain('City Lab')
})

it('shows the saved care summary and saves the profile form through voice', () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Care & Meds', document.querySelector('.segments'))
  const form = document.querySelector('#stay-view form')
  form.elements.namedItem('hospitalName').value = '  Apollo Hospitals  '
  form.elements.namedItem('doctorName').value = '  Dr. Rao  '
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('save care profile')
  const summary = document.querySelector('#stay-view section')
  expect(summary.textContent).toContain('Saved Care Summary')
  expect(summary.querySelector('[role="status"]').textContent).toBe('Saved')
  expect(summary.textContent).toContain('Hospital: Apollo Hospitals')
  expect(summary.textContent).toContain('Doctor: Dr. Rao')
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].careProfiles)
    .toMatchObject([{ hospitalName: 'Apollo Hospitals', doctorName: 'Dr. Rao' }])
  act(() => root.unmount())
  root = createRoot(document.querySelector('#root'))
  renderApp()
  clickButton('Care & Meds', document.querySelector('.segments'))
  expect(document.querySelector('#stay-view .payment-slip').textContent).toContain('Hospital: Apollo Hospitals')
})

it('edits and deletes saved medicine cards through inline controls and voice', () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('add medicine minoxidil 30 tablets 2 per day')
  const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].medicines
  const [original] = saved()
  speak('rename minoxidil to Minoxidil 5%')
  const card = document.querySelector('#stay-view .payment-slip')
  expect(card.querySelector('h3').textContent).toBe('Minoxidil 5%')
  act(() => card.querySelector('[aria-label="Edit Minoxidil 5%"]').click())
  card.querySelector('[name="dosage"]').value = 'After food'
  card.querySelector('[name="tabletsTotal"]').value = '45'
  clickButton('Save', card)
  expect(saved()).toEqual([{ ...original, name: 'Minoxidil 5%', dosage: 'After food', tabletsTotal: 45 }])
  speak('edit medicine Minoxidil 5% to 60 tablets 3 per day')
  expect(saved()[0]).toMatchObject({ tabletsTotal: 60, perDay: 3 })
  speak('delete medicine Minoxidil 5%')
  expect(saved()).toHaveLength(1)
  speak('No')
  expect(saved()).toHaveLength(1)
  speak('delete medicine Minoxidil 5%')
  speak('Yes')
  expect(saved()).toEqual([])
  speak('add medicine Example 30 tablets 2 per day')
  act(() => document.querySelector('#stay-view [aria-label="Delete Example"]').click())
  expect(saved()).toEqual([])
})

it('labels, renames, and deletes a saved document by voice and inline', async () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('upload prescription for Fever')
  expect(document.querySelector('dialog[open] h2').textContent).toBe('Prescription')
  speak('label prescription Skin Care')
  await selectCameraPhoto()
  clickButton('Upload', document.querySelector('dialog[open]'))
  const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].documents
  const [original] = saved()
  expect(original.title).toBe('Skin Care')
  expect(document.querySelector('#stay-view .payment-slip time')).not.toBeNull()
  speak('rename prescription to Dermatology Prescription')
  const card = document.querySelector('#stay-view .payment-slip')
  act(() => card.querySelector('[aria-label="Edit Dermatology Prescription"]').click())
  card.querySelector('[name="title"]').value = 'Skin follow-up'
  clickButton('Save', card)
  expect(saved()).toEqual([{ ...original, title: 'Skin follow-up' }])
  speak('delete last prescription')
  speak('yes')
  expect(saved()).toEqual([])
})

it('uses configured Gemini for an unmatched Care phrase and applies the scoped intent', async () => {
  vi.stubGlobal('Audio', undefined)
  const request = vi.fn(async (path) => Response.json(path === '/api/capabilities' ? { gemini: true }
    : { intent: { action: 'careProfile', field: 'hospitalName', value: 'Apollo' } }))
  vi.stubGlobal('fetch', request)
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  await act(async () => speak('open care'))
  await act(async () => speak('our care provider is Apollo'))
  expect(request).toHaveBeenCalledWith('/api/voice-intent', expect.objectContaining({ method: 'POST' }))
  expect(document.querySelector('#stay-view input[name="hospitalName"]').value).toBe('Apollo')
  speak('save care profile')
  expect(document.querySelector('#stay-view .payment-slip').textContent).toContain('Hospital: Apollo')
})

it('speaks navigation, the matching prescription, the local total, and a custom Gemini reply', async () => {
  vi.useFakeTimers()
  try {
    const spokenReply = 'You spent ₹15,800 on this case.'
    const request = vi.fn(async (path, options) => {
      if (path === '/api/capabilities') return Response.json({ gemini: true })
      const { text } = JSON.parse(options.body)
      return Response.json({ intent: text.includes('pull up')
        ? { action: 'showDocument', documentQuery: 'Hair prescription', spokenReply: 'Opening your hair prescription.' }
        : { action: 'answerQuery', spokenReply } })
    })
    const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: 'en-IN', localService: true }] }
    vi.stubGlobal('fetch', request)
    vi.stubGlobal('speechSynthesis', speech)
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
    const photo = 'data:image/jpeg;base64,aGFpcg=='
    renderApp({ ...makeSample(translator('en')), documents: [
      { id: 'hair', type: 'prescription', title: 'Hair prescription', photo, time: '2026-11-27T06:10:00Z' },
      { id: 'skin', type: 'prescription', title: 'Hair and skin prescription', photo: 'data:image/jpeg;base64,c2tpbg==', time: '2026-11-28T08:50:00Z' },
    ] })
    clickButton('Mic', document.querySelector('.thumb-dock'))
    const headline = () => document.querySelector('.live-card .live-prompt').textContent
    const expectSpoken = (text) => {
      const [utterance] = speech.speak.mock.lastCall
      expect(utterance.text).toBe(text)
      act(() => {
        utterance.onend()
        vi.advanceTimersByTime(600)
      })
    }

    await act(async () => speak('open care'))
    expect(document.querySelector('.segments [aria-pressed="true"]').textContent).toBe('Care & Meds')
    expectSpoken('Care & Meds')
    await act(async () => speak('Okay and'))
    expect(headline()).toBe('Care & Meds')
    speak('open my hair prescription')
    const dialog = document.querySelector('dialog[open]')
    expect(dialog.querySelector('img').getAttribute('src')).toBe(photo)
    expectSpoken('Hair prescription')
    act(() => dialog.querySelector('[aria-label="Close"]').click())
    speak('how much did I spend?')
    expect(headline()).toBe('Total paid · ₹15,800')
    expectSpoken('Total paid. ₹15,800')
    expect(request.mock.calls.map(([path]) => path)).not.toContain('/api/voice-intent')

    await act(async () => speak('could you pull up my hair prescription?'))
    const reopened = document.querySelector('dialog[open]')
    expect(reopened.querySelector('img').getAttribute('src')).toBe(photo)
    expectSpoken('Opening your hair prescription.')
    act(() => reopened.querySelector('[aria-label="Close"]').click())
    await act(async () => speak('what does this case say I spent altogether?'))
    expect(request).toHaveBeenCalledWith('/api/voice-intent', expect.objectContaining({ method: 'POST' }))
    expect(headline()).toBe(spokenReply)
    expectSpoken(spokenReply)
    expect(document.querySelector('dialog[open]')).toBeNull()
    expect(savedEntries()).toHaveLength(3)
  } finally {
    vi.useRealTimers()
  }
})

it('migrates the old profile, appends a voice profile and edits or deletes one card at a time', () => {
  renderApp({ ...makeStay('test', 'case', 1), careProfile: { hospitalName: 'Old Clinic', doctorName: 'Dr. A' } })
  clickButton('Mic', document.querySelector('.thumb-dock'))
  for (const phrase of ['hospital Apollo', 'doctor Dr. Rao', 'specialist hair', 'last checkup 30 Nov 2026']) speak(phrase)
  const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0]
  expect(saved().careProfile).toBeUndefined()
  expect(saved().careProfiles).toMatchObject([{ hospitalName: 'Old Clinic', doctorName: 'Dr. A' }])
  expect(document.querySelector('#stay-view input[name="lastCheckup"]').value).toBe('2026-11-30')
  speak('save care profile')
  const [legacy, added] = saved().careProfiles
  expect(added).toMatchObject({ hospitalName: 'Apollo', doctorName: 'Dr. Rao', specialist: 'dermatology', lastCheckup: '2026-11-30' })
  const card = [...document.querySelectorAll('#stay-view .payment-slip')].find((item) => item.textContent.includes('Dr. Rao'))
  expect(card.textContent).toContain('Specialist: Hair / Dermatology')
  expect(card.querySelector('time').dateTime).toBe('2026-11-30')
  act(() => card.querySelector('[aria-label="Edit Dr. Rao"]').click())
  card.querySelector('[name="doctorName"]').value = 'Dr. Ananya'
  clickButton('Save', card)
  expect(saved().careProfiles).toEqual([legacy, { ...added, doctorName: 'Dr. Ananya' }])
  act(() => card.querySelector('[aria-label="Delete Dr. Ananya"]').click())
  expect(saved().careProfiles).toEqual([legacy])
})

it.each([
  ['open camera', 'prescription', 'hair prescription', 'voice'],
  ['capture', 'prescription', 'hair prescription', 'typed'],
  ['scan prescription', 'prescription', 'hair prescription', 'voice'],
  ['scan lab report', 'labReport', 'blood reports', 'typed'],
])('asks for a document title after %s and saves it verbatim', async (phrase, type, title, method) => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak('open care')
  speak(phrase)
  await selectCameraPhoto()
  const dialog = document.querySelector('dialog[open]')
  expect(dialog.textContent).toContain('What should I name this document? For example, hair prescription or blood report.')
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].documents).toBeUndefined()
  if (method === 'voice') speak(title)
  else {
    dialog.querySelector('[name="title"]').value = title
    clickButton('Save', dialog)
  }
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].documents).toMatchObject([{ type, title }])
})

const checks = [
  { command: 'Check Cover', tab: 'Cover & Schemes', heading: 'Insurance balance', amount: '₹3,70,000', notice: 'Remaining balance · ₹3,70,000' },
  { command: 'Discharge Check', tab: 'Counter Card', heading: 'Discharge Check', amount: '₹3,800', notice: '₹3,800' },
]

it.each(checks)('opens $command from the $tab tab', ({ tab, heading, amount }) => {
  renderApp()
  clickButton(tab, document.querySelector('.segments'))
  expect(document.querySelector('.segments button[aria-pressed="true"]').textContent).toBe(tab)
  expect(document.querySelector('#stay-view h2').textContent).toBe(heading)
  expect(document.querySelector('#stay-view').textContent).toContain(amount)
})

it.each(checks)('opens $command from the live card voice flow', ({ command, tab, heading, amount, notice }) => {
  renderApp()
  clickButton('Mic', document.querySelector('.thumb-dock'))
  speak(command)
  expect(document.querySelector('.segments button[aria-pressed="true"]').textContent).toBe(tab)
  expect(document.querySelector('#stay-view h2').textContent).toBe(heading)
  expect(document.querySelector('#stay-view').textContent).toContain(amount)
  expect(document.querySelector('.live-card .live-prompt').textContent).toContain(notice)
})
