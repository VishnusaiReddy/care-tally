// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { makeStay, STORAGE_KEY } from './utils/stay'

let root
let recognition

class TestRecognition {
  results = []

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
  { language: 'English', code: 'en', keypad: 'Keypad', mic: 'Mic' },
  { language: 'हिन्दी', code: 'hi', keypad: 'कीपैड', mic: 'माइक' },
  { language: 'తెలుగు', code: 'te', keypad: 'కీప్యాడ్', mic: 'మైక్' },
])('shows no fixed-amount payment buttons in $language ($code)', ({ language, code, keypad, mic }) => {
  renderApp()
  clickButton(language, document.querySelector('.language-pill'))
  expect(document.documentElement.lang).toBe(code)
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
  clickButton('Keypad', document.querySelector('.live-card'))
  const dialog = document.querySelector('dialog[open]')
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
  clickButton('Confirm ✓', document.querySelector('.thumb-dock'))
  expect(savedEntries()).toMatchObject([{ amount: 1234, recipient: 'Billing', funding: 'own' }])
  expect(document.querySelector('.payment-slip').textContent).toContain('₹1,234')
})

it('logs a payment entered and confirmed with voice commands', () => {
  renderApp(makeStay('test', 'case', 1))
  clickButton('Mic', document.querySelector('.thumb-dock'))
  expect(document.querySelector('.live-card [role="status"]').textContent).toBe('Listening…')
  for (const command of ['Paid 2375 at billing receipt 0421', 'Skip', 'Own money']) speak(command)
  expect(document.querySelector('.live-card .live-prompt').textContent).toBe('Add a payment · ₹2,375')
  expect(savedEntries()).toEqual([])
  speak('Yes')
  expect(savedEntries()).toMatchObject([{ amount: 2375, recipient: 'billing', receipt: '0421', funding: 'own' }])
  expect(document.querySelector('.payment-slip').textContent).toContain('₹2,375')
})

const checks = [
  { command: 'Check Cover', tab: 'Cover & Schemes', heading: 'Insurance balance', amount: '₹3,75,000', notice: 'Remaining balance · ₹3,75,000' },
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
