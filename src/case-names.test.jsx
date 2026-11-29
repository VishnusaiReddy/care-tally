import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { Counter, Cover } from './Views'
import { translator } from './i18n'
import { sumAdvances } from './utils/reconcile'
import { makeStay, readState, renameCase, STORAGE_KEY } from './utils/stay'

const t = translator('en')

afterEach(() => vi.unstubAllGlobals())

function showCase(active, ...stays) {
  vi.stubGlobal('localStorage', {
    getItem: (key) => key === STORAGE_KEY ? JSON.stringify({ active, stays, language: 'en' }) : null,
  })
  return renderToStaticMarkup(<App />)
}

it('shows the active case label and restores the first case name when switching back', () => {
  const alpha = { ...makeStay('alpha', 'case', 2), name: 'Sample Stay', patientName: 'Vishnu' }
  const beta = makeStay('beta', 'case', 3)

  expect(showCase(beta.id, alpha, beta)).toContain('<p class="case-heading">Stay 03</p>')
  expect(showCase(alpha.id, alpha, beta)).toContain('<p class="case-heading">Sample Stay · Vishnu</p>')
})

it('stores the default case label, empty patient name, and creation date for a new case', () => {
  const stay = makeStay('new', 'case', 2)

  expect(stay).toMatchObject({ name: 'Stay 02', patientName: '' })
  expect(new Date(stay.createdAt).toISOString()).toBe(stay.createdAt)
  expect(makeStay('current', 'current', 1).name).toBe('Stay 01')
})

it('preserves names and ledger data when loading cases saved before creation dates were recorded', () => {
  const old = { id: 'current', kind: 'current', number: 1, name: 'Ward A', patientName: 'Vishnu', entries: [], insured: '50000' }
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ active: old.id, language: 'en', stays: [old] }) })

  expect(readState().stays[0]).toEqual({ ...renameCase(old, 'Ward A · Vishnu'), createdAt: null })
})

it('keeps the two patient names independent', () => {
  const alpha = { ...makeStay('alpha', 'case', 2), patientName: 'Vishnu' }
  const beta = { ...makeStay('beta', 'case', 3), patientName: 'Meera' }

  expect(showCase(beta.id, alpha, beta)).toContain('<p class="case-heading">Stay 03 · Meera</p>')
  expect(showCase(alpha.id, alpha, beta)).toContain('<p class="case-heading">Stay 02 · Vishnu</p>')
})

it('changes the displayed selector and heading when a case is renamed', () => {
  const stay = { ...makeStay('alpha', 'case', 2), patientName: 'Vishnu' }
  const renamed = renameCase(stay, 'Sample Stay')

  expect(showCase(stay.id, stay)).toContain('<span class="case-label" title="Stay 02 · Vishnu">Stay 02 · Vishnu</span>')
  const markup = showCase(renamed.id, renamed)
  expect(markup).toContain('<span class="case-label" title="Sample Stay">Sample Stay</span>')
  expect(markup).toContain('<p class="case-heading">Sample Stay</p>')
})

it('preserves legacy name text as one label across the heading, selector, and dropdown', () => {
  const stay = makeStay('alpha', 'case', 2)
  expect(showCase(stay.id, stay)).toContain('<p class="case-heading">Stay 02</p>')

  const named = { ...stay, patientName: 'Vishnu' }
  const markup = showCase(named.id, named)
  expect(markup).toContain('<span class="case-label" title="Stay 02 · Vishnu">Stay 02 · Vishnu</span>')
  expect(markup).toContain('<p class="case-heading">Stay 02 · Vishnu</p>')
  expect(markup).toContain('<span>Stay 02 · Vishnu</span>')
})

it('shows creation dates only for cases that share a label', () => {
  const alpha = { ...makeStay('alpha', 'case', 2), name: 'Sample Stay', createdAt: '2026-11-27T06:10:00.000Z' }
  const beta = { ...makeStay('beta', 'case', 3), name: 'Sample Stay', createdAt: '2026-11-29T07:10:00.000Z' }
  const other = { ...makeStay('other', 'case', 4), createdAt: '2026-11-28T06:10:00.000Z' }
  const markup = showCase(alpha.id, alpha, beta, other)

  for (const item of [alpha, beta]) expect(markup).toContain(`<small><time dateTime="${item.createdAt}">`)
  expect(markup).not.toContain(other.createdAt)
})

it('switches the header, ledger, total, Counter Card, and cover balance while preserving both ledgers', () => {
  const alpha = { ...makeStay('alpha', 'case', 2), patientName: 'Vishnu', insured: '50000', claimed: '2000' }
  const beta = { ...makeStay('beta', 'case', 3), patientName: 'Meera', insured: '200000', claimed: '7000' }
  const payment = (receipt, amount) => ({ id: receipt, receipt, amount, funding: 'own', time: '2026-11-29T08:00:00Z' })
  alpha.entries = [payment('WARD-A-01', 1500)]
  beta.entries = [payment('WARD-B-01', 5000)]

  for (const [stay, other, total, balance] of [
    [alpha, beta, '₹1,500', '₹48,000'],
    [beta, alpha, '₹5,000', '₹1,93,000'],
    [alpha, beta, '₹1,500', '₹48,000'],
  ]) {
    const screen = showCase(stay.id, alpha, beta)
    const state = readState()
    const selected = state.stays.find((item) => item.id === state.active)
    const receipt = stay.entries[0].receipt
    const otherReceipt = other.entries[0].receipt

    expect(screen).toContain(`<p class="case-heading">${stay.name} · ${stay.patientName}</p>`)
    expect(screen).toContain(receipt)
    expect(screen).not.toContain(otherReceipt)
    expect(screen).toContain(`class="hero-number">${total}</p>`)
    const card = renderToStaticMarkup(<Counter stay={selected} t={t} />)
    expect(card).toContain(receipt)
    expect(card).not.toContain(otherReceipt)
    expect(renderToStaticMarkup(<Cover stay={selected} t={t} language="en" />)).toContain(`class="hero-number">${balance}</p>`)
    expect(state.stays.map((item) => [item.entries, sumAdvances(item.entries)])).toEqual([[alpha.entries, 1500], [beta.entries, 5000]])
  }
})
