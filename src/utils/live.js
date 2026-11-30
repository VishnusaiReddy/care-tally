import { sumAdvances } from './reconcile'
import { indiaOffset } from './care'

const transientNotices = new Set([
  'saved', 'notSaved', 'deleted', 'notDeleted', 'deletionCancelled', 'paymentsCleared', 'wiped', 'paymentUndone', 'noDeleteMatch',
  'photoUploaded', 'documentSaved', 'documentRemoved', 'medicineSaved', 'medicineRemoved',
  'careProfileSaved', 'careProfileRemoved', 'storageError', 'photoError', 'scanFailed', 'tryAgain',
  'noPayments', 'careProfileEmpty', 'checkupDateInvalid', 'medicineInvalid', 'medicineNotFound',
  'medicineAmbiguous', 'documentNotFound', 'offlineSpeechMissing', 'total', 'balance', 'match',
  'discrepancy', 'schemes', 'paidToday', 'paidThisWeek', 'paidThisMonth', 'paymentSummary',
])

export function paymentPeriodTotal(entries, period, now = new Date()) {
  if (period === 'paymentSummary') return sumAdvances(entries)
  // Shift the clock to IST so UTC calendar operations use the ledger's local dates.
  const start = new Date(+now + indiaOffset)
  start.setUTCHours(0, 0, 0, 0)
  if (period === 'paidThisWeek') start.setUTCDate(start.getUTCDate() - 6)
  if (period === 'paidThisMonth') start.setUTCDate(1)
  return sumAdvances(entries.filter(({ time }) => {
    const paid = Date.parse(time)
    return paid >= +start - indiaOffset && paid <= +now
  }))
}

export function expireLiveResult(key, reset) {
  if (!transientNotices.has(key)) return
  const timer = setTimeout(reset, 3500)
  return () => clearTimeout(timer)
}
