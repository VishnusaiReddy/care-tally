import { isUnverified, normalizeDigits, parseIndianAmount } from './reconcile'

const amountAtEnd = /^(?<label>.+?)(?:\s+|\s*[:=]\s*|(?=₹))(?:₹\s*|(?:Rs\.?|INR|रु\.?|రూ\.?)\s*)?(?<amount>\d[\d,]*(?:\.\d{1,2})?)\s*(?:\/-)?$/iu
const totalLabel = /^(?:(?:sub\s*|grand\s+|net\s+|gross\s+|bill\s+|final\s+)?total|(?:net\s+|total\s+)?(?:amount\s+)?(?:due|paid|payable)|balance(?: due)?|(?:final|gross) bill)(?:\s+(?:amount|due|paid|payable|total))*\s*$|^(?:कुल(?: राशि)?|देय राशि|अंतिम बिल|మొత్తం(?: బిల్లు)?|చెల్లించాల్సిన మొత్తం|చివరి బిల్లు)$/iu
const metadataLabel = /^(?:receipt|invoice|bill|order|date|time|phone|tel|gstin|upi|ref(?:erence)?|transaction|patient)\b|^(?:रसीद|दिनांक|बिल संख्या|రసీదు|తేదీ|బిల్లు సంఖ్య)(?:\s|$)/iu

export function summarizeReceipt(entry, text) {
  const items = []
  const totals = []
  for (const line of normalizeDigits(text).split(/\r?\n/u)) {
    const match = amountAtEnd.exec(line.trim())
    if (!match) continue
    const label = match.groups.label.replace(/\s*[:=–-]\s*$/u, '')
    const amount = parseIndianAmount(match.groups.amount)
    if (amount === null || !/\p{L}/u.test(label)) continue
    if (totalLabel.test(label)) totals.push({ label, amount })
    else if (!metadataLabel.test(label)) items.push({ label, amount })
  }
  return { items, totals, text: text.trim(), photoVerified: Boolean(entry.photo) && !isUnverified(entry) }
}

export async function explainReceiptLocally(entry, signal, language) {
  const { readPhotoText } = await import('./ocr')
  return summarizeReceipt(entry, await readPhotoText(entry.photo, signal, language))
}
