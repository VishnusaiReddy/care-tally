import { parseIndianAmount } from './reconcile'
import { receiptReference } from './speech'

export const fundingSources = {
  own: 'fundingOwn',
  insurance: 'fundingInsurance',
  scheme: 'fundingScheme',
}

export const payeeOptions = {
  Pharmacy: 'payeePharmacy',
  'Cash counter': 'payeeCashCounter',
  Billing: 'payeeBilling',
  Diagnostics: 'payeeDiagnostics',
  Other: 'payeeOther',
}

export function suggestedPayee(recipient, t) {
  const text = recipient.trim().normalize('NFC').toLowerCase()
  if (!text) return ''
  return Object.keys(payeeOptions).find((option) => [
    option.toLowerCase(), t(payeeOptions[option]).normalize('NFC').toLowerCase(),
  ].includes(text)) ?? 'Other'
}

export const paymentQuestions = {
  amount: 'askPaymentAmount', recipient: 'askPaidTo', name: 'askPaymentName',
  receipt: 'askPaymentReceipt', funding: 'askFunding',
}

const sourcePhrases = {
  own: /^(?:own (?:money|funds)|my (?:own )?money|out of pocket|अपने पैसे|अपना पैसा|खुद के पैसे|సొంత డబ్బు)$/iu,
  insurance: /^(?:insurance|health insurance|बीमा|బీమా)$/iu,
  scheme: /^(?:scheme|government scheme|योजना|पथకం|ప్రభుత్వ పథకం)$/iu,
}

const fieldLabels = {
  recipient: /^(?:paid to|to|at(?: the)?|भुगतान किसे किया|చెల్లించిన వ్యక్తి లేదా కౌంటర్)(?=$|[\s:=])\s*[:=]?\s*/iu,
  name: /^(?:(?:patient |payee )?name|मरीज़ का नाम|రోగి పేరు)(?=$|[\s:=])\s*[:=]?\s*(?:is\s+)?/iu,
  receipt: /^(?:receipt(?: (?:number|no\.?))?|रसीद(?: नंबर)?|రసీదు(?: సంఖ్య)?)(?=$|[\s:=])\s*[:=]?\s*/iu,
  funding: /^(?:funding source|भुगतान का स्रोत|చెల్లింపు నిధుల మూలం)(?=$|[\s:=])\s*[:=]?\s*/iu,
}

export function isSkipReply(text) {
  return /^(?:skip|none|छोड़ें|कोई नहीं|దాటవేయండి|లేదు)$/iu.test(text.normalize('NFC').trim().replace(/[.!?।,;]+$/u, ''))
}

export function canSkipPaymentField(field) {
  return field === 'name' || field === 'receipt'
}

export function nextPaymentField(draft) {
  if (!(parseIndianAmount(draft.amount) > 0)) return 'amount'
  if (!draft.recipient.trim()) return 'recipient'
  if (draft.name === null) return 'name'
  if (draft.receipt === null) return 'receipt'
  if (!Object.hasOwn(fundingSources, draft.funding)) return 'funding'
  return null
}

export function answerPaymentField(draft, field, heard, command) {
  const text = heard.normalize('NFC').trim().replace(/[.!?।,;]+$/u, '')
  if (isSkipReply(text)) {
    return canSkipPaymentField(field) ? { ...draft, [field]: '' } : draft
  }
  switch (field) {
    case 'amount': {
      const amount = command?.amount ?? parseIndianAmount(text)
      if (!(amount > 0)) return draft
      return { ...draft, amount: String(amount), recipient: command?.recipient ?? draft.recipient,
        receipt: command?.receipt || draft.receipt }
    }
    case 'recipient': {
      const recipient = (command?.recipient ?? text).replace(fieldLabels.recipient, '').trim()
      return /\p{L}/u.test(recipient) && (!command || command.recipient)
        ? { ...draft, recipient: recipient.slice(0, 60) } : draft
    }
    case 'name': {
      const name = text.replace(fieldLabels.name, '').trim()
      return /\p{L}/u.test(name) && !command ? { ...draft, name: name.slice(0, 60) } : draft
    }
    case 'receipt': {
      const value = text.replace(fieldLabels.receipt, '').trim()
      return value ? { ...draft, receipt: receiptReference(value) } : draft
    }
    case 'funding': {
      const reply = text.replace(fieldLabels.funding, '').replace(/^(?:from|using|through)\s+/iu, '').trim()
      const matched = Object.keys(sourcePhrases).find((source) => sourcePhrases[source].test(reply))
      return matched ? { ...draft, funding: matched } : draft
    }
    default: return draft
  }
}

export function fundingLabel(source, t) {
  return t(Object.hasOwn(fundingSources, source) ? fundingSources[source] : 'fundingUnknown')
}

export function paymentDraft({ amount, recipient, name, receipt, funding, payeeChoice } = {}) {
  return { amount: amount == null ? '' : String(amount), recipient: recipient ?? '',
    name: name ?? null, receipt: receipt || null, funding: funding ?? '', payeeChoice }
}

export function preparePayment(draft) {
  const amount = parseIndianAmount(draft.amount)
  const recipient = draft.recipient?.trim()
  if (!(amount > 0) || !recipient || !Object.hasOwn(fundingSources, draft.funding)) return null
  return { amount, recipient, funding: draft.funding, name: draft.name?.trim() ?? '', receipt: draft.receipt?.trim() ?? '' }
}
