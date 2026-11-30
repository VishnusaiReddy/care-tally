import { sumAdvances } from './reconcile'
import { indiaOffset } from './care'

const transientNotices = new Set([
  'saved', 'notSaved', 'deleted', 'notDeleted', 'deletionCancelled', 'paymentsCleared', 'wiped', 'paymentUndone', 'noDeleteMatch',
  'photoUploaded', 'documentSaved', 'documentRemoved', 'medicineSaved', 'medicineRemoved',
  'careProfileSaved', 'careProfileRemoved', 'storageError', 'photoError', 'scanFailed', 'tryAgain',
  'noPayments', 'careProfileEmpty', 'checkupDateInvalid', 'medicineInvalid', 'medicineNotFound',
  'medicineAmbiguous', 'documentNotFound', 'offlineSpeechMissing', 'total', 'balance', 'match',
  'discrepancy', 'schemes', 'paidToday', 'paidYesterday', 'paidThisWeek', 'paidThisMonth', 'paymentSummary',
  'cancelled', 'caseSaved', 'caseNotFound', 'languageChanged', 'doctorNoteSaved', 'doctorNoteCleared',
  'shareOpening', 'receiptNotFound', 'claimSaved',
])

export function paymentPeriodTotal(entries, period, now = new Date()) {
  return sumAdvances(paymentsInPeriod(entries, period, now))
}

export function paymentsInPeriod(entries, period, now = new Date()) {
  if (!period || period === 'paymentSummary') return entries
  // Shift the clock to IST so UTC calendar operations use the ledger's local dates.
  const start = new Date(+now + indiaOffset)
  start.setUTCHours(0, 0, 0, 0)
  if (period === 'paidYesterday') start.setUTCDate(start.getUTCDate() - 1)
  if (period === 'paidThisWeek') start.setUTCDate(start.getUTCDate() - 6)
  if (period === 'paidThisMonth') start.setUTCDate(1)
  return entries.filter(({ time }) => {
    const paid = Date.parse(time)
    return paid >= +start - indiaOffset && (period === 'paidYesterday' ? paid < +start - indiaOffset + 86_400_000 : paid <= +now)
  })
}

export function expireLiveResult(key, reset) {
  if (!transientNotices.has(key)) return
  const timer = setTimeout(reset, 3500)
  return () => clearTimeout(timer)
}
