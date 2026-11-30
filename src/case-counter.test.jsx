import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { Counter, Cover } from './Views'
import { translator } from './i18n'
import { sumAdvances } from './utils/reconcile'
import { expireLiveResult, paymentPeriodTotal } from './utils/live'
import { speechAction } from './utils/speech'
import { findDeleteMatches, makeStay, readState, removeActivePayments } from './utils/stay'

const t = translator('en')
const payment = (receipt, amount, funding = 'own') => ({
  id: receipt, amount, funding, receipt, recipient: 'Billing', time: '2026-11-29T08:00:00Z',
})

it('deletes only the requested payment and recalculates the total', () => {
  const entries = [payment('KEEP', 3800), payment('DELETE', 12000), payment('ALSO-KEEP', 500)]
  const stay = { ...makeStay('alpha', 'case', 2), entries }
  const next = removeActivePayments({ active: stay.id, stays: [stay] }, stay.id, ['DELETE'])

  expect(next.stays[0].entries).toEqual([entries[0], entries[2]])
  expect(sumAdvances(next.stays[0].entries)).toBe(4300)
})

it('resolves a voice delete by number and requires explicit Yes', () => {
  const entries = [payment('ONE', 3855), payment('TWO', 800)]
  const command = speechAction('Delete payment 1')
  expect(command.action).toBe('deletePayment')
  expect(findDeleteMatches(entries, command)).toEqual([{ entry: entries[0], number: 1 }])
  expect(speechAction('No', { deletion: 'confirm', pending: true })).toEqual({ action: 'rejectDeletion' })
  expect(speechAction('confirm', { deletion: 'confirm' })).toBeNull()
  expect(speechAction('Yes', { deletion: 'confirm' })).toEqual({ action: 'confirmDeletion' })
})

it('returns both ledger numbers for duplicate amounts and accepts an explicit selection', () => {
  const entries = [payment('ONE', 3855), payment('TWO', 800), payment('THREE', 3855)]
  for (const phrase of ['Delete 3855', 'Delete the 3,855 payment']) {
    expect(findDeleteMatches(entries, speechAction(phrase)).map(({ number }) => number)).toEqual([1, 3])
  }
  expect(speechAction('three', { deletion: 'choose' })).toEqual({ action: 'chooseDeletion', number: 3 })
})

it('clears transient live feedback after 3.5 seconds and keeps active prompts', () => {
  vi.useFakeTimers()
  try {
    const reset = vi.fn()
    for (const key of ['saved', 'notSaved', 'deleted', 'paymentsCleared', 'photoUploaded', 'documentRemoved', 'careProfileSaved']) {
      expireLiveResult(key, reset)
      vi.advanceTimersByTime(3499)
      expect(reset).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(reset).toHaveBeenCalledTimes(1)
      reset.mockClear()
    }
    expireLiveResult('saved', reset)()
    expireLiveResult('askDocumentTitle', reset)
    expireLiveResult('whichReceiptPayment', reset)
    vi.advanceTimersByTime(3500)
    expect(reset).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('sums payments for the local day, last seven days, and calendar month', () => {
  const now = new Date('2026-12-03T08:00:00Z')
  const entries = [
    { amount: 1.01, time: '2026-12-02T18:30:00Z' },
    { amount: 2, time: '2026-12-02T18:29:59Z' },
    { amount: 4, time: '2026-11-30T18:30:00Z' },
    { amount: 8, time: '2026-11-29T18:30:00Z' },
    { amount: 16, time: '2026-11-29T18:29:59Z' },
    { amount: 32, time: '2026-11-26T18:29:59Z' },
  ]
  expect(paymentPeriodTotal(entries, 'paidToday', now)).toBe(1.01)
  expect(paymentPeriodTotal(entries, 'paidThisWeek', now)).toBe(31.01)
  expect(paymentPeriodTotal(entries, 'paidThisMonth', now)).toBe(7.01)
  expect(paymentPeriodTotal(entries, 'paymentSummary', now)).toBe(63.01)
})
it('clears all payments only in the active case', () => {
  const alpha = { ...makeStay('alpha', 'case', 2), entries: [payment('SHARED', 3800), payment('SECOND', 12000)], insured: '50000' }
  const beta = { ...makeStay('beta', 'case', 3), entries: [payment('SHARED', 5000)] }
  const state = { active: alpha.id, stays: [alpha, beta] }
  const next = removeActivePayments(state, alpha.id, alpha.entries.map(({ id }) => id))

  expect(next.stays).toEqual([{ ...alpha, entries: [] }, beta])
  expect(sumAdvances(next.stays[0].entries)).toBe(0)
  expect(removeActivePayments(state, beta.id, ['SHARED'])).toBe(state)
})

function counterMarkup(entries, deducted) {
  const stay = { ...makeStay('alpha', 'case', 2), entries, finalBill: '58500', deducted }
  return renderToStaticMarkup(<Counter stay={stay} t={t} />)
}

it('omits empty funding buckets on the card and in WhatsApp', () => {
  const markup = counterMarkup([payment('CT-041', 10000)], '10000')
  for (const output of [markup, shareText(markup)]) {
    expect(output).toContain('of which own money ₹10,000')
    expect(output).not.toMatch(/(?:insurance|scheme|source not recorded) ₹0/u)
  }
  expect(shareText(counterMarkup([], '0'))).not.toContain('of which')
})

it('shows the cover helper for both blank and zero sum insured', () => {
  for (const insured of ['', '0']) {
    const stay = { ...makeStay('alpha', 'case', 2), insured, claimed: '0' }
    const markup = renderToStaticMarkup(<Cover stay={stay} t={t} />)
    expect(markup).toContain('Tap Keypad or speak your Total Insurance to track remaining cover')
    expect(markup).not.toContain('class="hero-number"')
  }
})

function shareText(markup) {
  const url = markup.match(/href="(https:\/\/wa\.me\/\?text=[^"]+)"/)[1]
  return new URL(url).searchParams.get('text')
}

it('shows the direction of a ₹3,800 discrepancy on the Counter Card and in WhatsApp', () => {
  const entries = [payment('OWN', 15800)]
  const excess = counterMarkup(entries, '12000')
  const shortfall = counterMarkup(entries, '19600')
  const excessText = 'Family paid ₹3,800 more than the hospital recorded'
  const shortfallText = 'Hospital recorded ₹3,800 more than the family paid'

  expect(excess).toContain(excessText)
  expect(shareText(excess)).toContain(excessText)
  expect(shortfall).toContain(shortfallText)
  expect(shareText(shortfall)).toContain(shortfallText)
})

it('omits the discrepancy line when the two totals are equal', () => {
  const markup = counterMarkup([payment('OWN', 15800)], '15800')
  expect(markup).not.toContain('class="discharge-gap"')
  expect(shareText(markup)).not.toMatch(/Paid by family but not recorded|Hospital recorded more/)
  expect(markup).toContain(t('match'))
})

it('includes all funding in the comparison and deducts only insurance and scheme payments from cover', () => {
  const own = payment('OWN', 15800)
  const insurance = payment('INSURANCE', 2000, 'insurance')
  const scheme = payment('SCHEME', 700, 'scheme')
  const unknown = { ...payment('LEGACY', 1500), funding: undefined }
  const entries = [own, insurance, scheme, unknown]
  const expected = 'Family paid ₹3,800 more than the hospital recorded'
  expect(counterMarkup([own], '12000')).toContain(expected)
  expect(counterMarkup(entries, '12000')).toContain('Family paid ₹8,000 more than the hospital recorded')
  expect(shareText(counterMarkup(entries, '12000'))).toContain('Total paid to hospital (all sources): ₹20,000')
  expect(counterMarkup(entries, '12000')).toContain('of which own money ₹15,800, insurance ₹2,000, scheme ₹700, source not recorded ₹1,500')

  const stay = { ...makeStay('alpha', 'case', 2), entries, insured: '50000', claimed: '2000' }
  const cover = renderToStaticMarkup(<Cover stay={stay} t={t} language="en" />)
  expect(cover).toContain('Insurance and scheme payments')
  expect(cover).toContain('₹2,000')
  expect(cover).toContain('₹700')
  expect(cover).toContain('₹45,300')
  expect(cover).toContain('Source not recorded for ₹1,500')
})

it('reconciles two advances without funding labels against the recorded deduction', () => {
  const entries = [payment('CT-041', 10000), payment('CT-052', 5000)].map((entry) => ({ ...entry, funding: undefined }))
  const share = shareText(counterMarkup(entries, '12000'))
  expect(share.split('\n')[3]).toBe('Balance still due to hospital: ₹46,500')
  expect(share).toContain('Total paid to hospital (all sources): ₹15,000')
  expect(share).toContain('Family paid ₹3,000 more than the hospital recorded. Ask the billing desk to check receipts CT-041, CT-052.')
  expect(counterMarkup(entries, '15000')).not.toContain('class="discharge-gap"')
})

afterEach(() => vi.unstubAllGlobals())

it('shows only the selected case payments, total, Counter Card, and cover balance', () => {
  const alpha = { ...makeStay('alpha', 'case', 2), name: 'Alpha', entries: [payment('ALPHA-01', 1500)], insured: '50000', claimed: '2000' }
  const beta = { ...makeStay('beta', 'case', 3), name: 'Beta', entries: [payment('BETA-01', 5000)], insured: '200000', claimed: '7000' }
  const cases = [alpha, beta]
  let active = alpha.id
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ active, language: 'en', stays: cases }) })

  for (const [selected, receipt, otherReceipt, total, balance] of [
    [alpha, 'ALPHA-01', 'BETA-01', '₹1,500', '₹48,000'],
    [beta, 'BETA-01', 'ALPHA-01', '₹5,000', '₹1,93,000'],
    [alpha, 'ALPHA-01', 'BETA-01', '₹1,500', '₹48,000'],
  ]) {
    active = selected.id
    const state = readState()
    const stay = state.stays.find((item) => item.id === state.active)
    const ledger = renderToStaticMarkup(<App />)
    const counter = renderToStaticMarkup(<Counter stay={stay} t={t} />)
    expect(ledger).toContain(receipt)
    expect(ledger).not.toContain(otherReceipt)
    expect(ledger).toContain(`class="hero-number">${total}</p>`)
    expect(counter).toContain(`<p>${selected.name}</p>`)
    expect(counter).toContain(receipt)
    expect(counter).not.toContain(otherReceipt)
    expect(renderToStaticMarkup(<Cover stay={stay} t={t} language="en" />)).toContain(`class="hero-number">${balance}</p>`)
  }
})
