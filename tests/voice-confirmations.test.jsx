// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import { translator } from '../src/i18n'
import { makeSample, makeStay, STORAGE_KEY } from '../src/utils/stay'

let root
let recognition

class TestRecognition {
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
  vi.stubGlobal('webkitSpeechRecognition', undefined)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(document.querySelector('#root'))
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderApp(language, stay = makeStay('test', 'case', 1)) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ active: stay.id, language, stays: [stay], caseListVersion: 1 }))
  act(() => root.render(<App />))
  return translator(language)
}

function click(label, scope = document) {
  const button = [...scope.querySelectorAll('button')].find(({ textContent }) => textContent.trim() === label)
  expect(button).toBeDefined()
  act(() => button.click())
}

function emit(text, final = true) {
  if (recognition.results.at(-1)?.isFinal === false) recognition.results.pop()
  recognition.results.push(Object.assign([{ transcript: text }], { isFinal: final }))
  recognition.onresult({ results: recognition.results })
}

const speak = (text, final) => act(() => emit(text, final))
const dialog = () => document.querySelector('dialog[open]')
const headline = () => document.querySelector('.live-card .live-prompt').textContent
const question = () => dialog()?.querySelector('.live-prompt')?.textContent
const savedEntries = () => JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].entries

const cases = [
  { language: 'en', remove: 'Delete payment 2', no: 'No!', yes: 'Yeah', paid: 'Paid 5000', skips: ['Next', 'Leave it', 'No receipt'] },
  { language: 'hi', remove: 'भुगतान २ मिटाएँ', no: 'नहीं।', yes: 'हाँ।', paid: 'भुगतान ५०००', skips: ['छोड़ें', 'आगे', 'नहीं है'] },
  { language: 'te', remove: 'చెల్లింపు ౨ తొలగించండి', no: 'వద్దు!', yes: 'సరే', paid: 'చెల్లింపు ౫౦౦౦', skips: ['వదిలేయండి', 'తర్వాత', 'లేదు'] },
]

it.each(cases)('cancels and confirms deletion by voice in $language', ({ language, remove, no, yes }) => {
  vi.useFakeTimers()
  const t = renderApp(language, makeSample(translator(language)))
  click(t('mic'), document.querySelector('.thumb-dock'))
  speak(remove)
  expect(dialog()?.querySelector('h2').textContent).toBe(t('deletePayment'))
  const confirmPrompt = headline()
  speak(no, false)
  expect(headline()).toBe(confirmPrompt)
  speak(no)
  expect(dialog()).toBeNull()
  expect(headline()).toBe(t('deletionCancelled'))
  expect(savedEntries()).toHaveLength(3)
  act(() => vi.advanceTimersByTime(3500))
  expect(headline()).toBe(t('prompt'))
  act(() => {
    emit(remove)
    emit(yes)
  })
  expect(dialog()).toBeNull()
  expect(savedEntries().map(({ id }) => id)).toEqual(['sample-1', 'sample-3'])
})

it.each(cases)('skips the optional fields and saves a reopened payment in $language', ({ language, no, yes, paid, skips }) => {
  const t = renderApp(language)
  click(t('mic'), document.querySelector('.thumb-dock'))
  act(() => {
    emit(paid)
    emit(t('payeeBilling'))
  })
  expect(question()).toBe(t('askPaymentHospital'))
  speak(skips[0])
  expect(question()).toBe(t('askPaymentName'))
  speak(skips[1])
  expect(question()).toBe(t('askPaymentReceipt'))
  speak(skips[2])
  expect(question()).toContain(t('askFunding'))
  expect([...dialog().querySelectorAll('input[maxlength="60"], input[maxlength="120"]')].map(({ value }) => value))
    .toEqual(['', '', ''])
  speak(t('fundingOwn'))
  expect(dialog()).toBeNull()
  speak(no)
  expect(dialog()?.querySelector('#payment-amount').value).toBe('5000')
  expect(dialog()?.querySelectorAll('select')[1].value).toBe('own')
  expect(savedEntries()).toEqual([])
  speak(yes)
  expect(dialog()).toBeNull()
  expect(savedEntries()).toEqual([
    expect.objectContaining({ amount: 5000, recipient: t('payeeBilling'), name: '', receipt: '', funding: 'own' }),
  ])
  expect(savedEntries()[0]).not.toHaveProperty('hospitalName')
})

it('asks the next optional question over TTS and resumes the microphone after each prompt', () => {
  vi.useFakeTimers()
  const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: 'en-IN', localService: true }] }
  vi.stubGlobal('speechSynthesis', speech)
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
  const t = renderApp('en')
  click(t('mic'), document.querySelector('.thumb-dock'))
  const finishPrompt = (key) => {
    const [utterance] = speech.speak.mock.lastCall
    expect(utterance.text).toContain(t(key))
    act(() => {
      utterance.onend()
      vi.advanceTimersByTime(250)
    })
    expect(document.querySelector('.voice-status').textContent).toBe(t('listening'))
  }
  speak('Paid 5000')
  finishPrompt('askPaidTo')
  speak('Billing')
  finishPrompt('askPaymentHospital')
  act(() => emit('Next', false))
  expect(question()).toBe(t('askPaymentHospital'))
  for (const [reply, key] of [['Next', 'askPaymentName'], ['Skip', 'askPaymentReceipt'], ['No receipt', 'askFunding']]) {
    speak(reply)
    finishPrompt(key)
  }
})

it('uses the same confirmation aliases through the typed command fallback', () => {
  vi.stubGlobal('SpeechRecognition', undefined)
  const t = renderApp('en')
  const input = document.querySelector('input[placeholder="Type voice command..."]')
  const type = (text) => {
    input.value = text
    click(t('runCommand'), input.form)
  }
  type('Paid 5000 at billing receipt 7777')
  type('Know.')
  expect(dialog()?.querySelector('#payment-amount').value).toBe('5000')
  click(t('reviewPayment'), dialog())
  type('Yup!')
  expect(savedEntries()).toMatchObject([{ amount: 5000, receipt: '7777' }])
})

it('keeps the existing save and cancel actions for voice-entered cover amounts', () => {
  const t = renderApp('en')
  click(t('mic'), document.querySelector('.thumb-dock'))
  speak('Sum insured 500000')
  speak('Nope')
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].insured).toBe('')
  speak('Sum insured 500000')
  speak('Okay')
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].insured).toBe('500000')
})
