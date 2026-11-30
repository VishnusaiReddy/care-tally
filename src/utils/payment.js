import { parseIndianAmount } from './reconcile'
import { paymentPerson, receiptReference } from './speech'
import { detectCategory, paymentCategories } from './categories'
import { careName } from './care'
import { isSkipReply } from './voiceReplies'

export { isSkipReply } from './voiceReplies'

export function applyNumberKey(value, key) {
  const digits = value.replaceAll(',', '')
  if (key === 'delete') return digits.slice(0, -1)
  if (digits.length >= 12 || (key === '.' && digits.includes('.'))) return value
  return `${digits}${key}`
}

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
  amount: 'askPaymentAmount', recipient: 'askPaidTo', hospitalName: 'askPaymentHospital', name: 'askPaymentName',
  receipt: 'askPaymentReceipt', funding: 'askFunding',
}

const sourcePhrases = {
  own: /^(?:own (?:money|funds)|my (?:own )?money|out of pocket|अपने पैसे|अपना पैसा|खुद के पैसे|సొంత డబ్బు)$/iu,
  insurance: /^(?:insurance|health insurance|बीमा|బీమా)$/iu,
  scheme: /^(?:scheme|government scheme|योजना|पथకం|ప్రభుత్వ పథకం)$/iu,
}

const fieldLabels = {
  recipient: /^(?:paid to|to|at(?: the)?|भुगतान किसे किया|చెల్లించిన వ్యక్తి లేదా కౌంటర్)(?=$|[\s:=])\s*[:=]?\s*/iu,
  hospitalName: /^(?:hospital(?: name)?|clinic|at(?: the)?|अस्पताल(?: का नाम)?|क्लिनिक|ఆసుపత్రి(?: పేరు)?|క్లినిక్)(?=$|[\s:=])\s*[:=]?\s*/iu,
  name: /^(?:(?:patient |payee )?name|मरीज़ का नाम|రోగి పేరు)(?=$|[\s:=])\s*[:=]?\s*(?:is\s+)?/iu,
  receipt: /^(?:receipt(?: (?:number|no\.?))?|रसीद(?: नंबर)?|రసీదు(?: సంఖ్య)?)(?=$|[\s:=])\s*[:=]?\s*/iu,
  funding: /^(?:funding source|भुगतान का स्रोत|చెల్లింపు నిధుల మూలం)(?=$|[\s:=])\s*[:=]?\s*/iu,
}

export function canSkipPaymentField(field) {
  return field === 'name' || field === 'receipt'
}

export function canSkipSpokenPaymentField(field, draft) {
  return field === 'hospitalName' || canSkipPaymentField(field)
    || (draft.voiceGuided && ['recipient', 'funding'].includes(field))
}

export function nextPaymentField(draft) {
  if (!(parseIndianAmount(draft.amount) > 0)) return 'amount'
  if (!draft.recipient.trim()) return 'recipient'
  if (draft.voiceGuided && !draft.hospitalName.trim() && !draft.hospitalSkipped) return 'hospitalName'
  if (draft.name === null) return 'name'
  if (draft.receipt === null) return 'receipt'
  if (!Object.hasOwn(fundingSources, draft.funding)) return 'funding'
  return null
}

export function answerPaymentField(draft, field, heard, command, billing = 'Billing') {
  const text = heard.normalize('NFC').trim().replace(/[.!?।,;]+$/u, '')
  if (isSkipReply(text)) {
    if (field === 'hospitalName') return { ...draft, hospitalSkipped: true }
    if (draft.voiceGuided) {
      if (field === 'recipient') return { ...draft, recipient: billing }
      if (field === 'funding') return { ...draft, funding: 'own' }
    }
    return canSkipPaymentField(field) ? { ...draft, [field]: draft[field] ?? '' } : draft
  }
  switch (field) {
    case 'amount': {
      const amount = command?.amount ?? parseIndianAmount(text)
      if (!(amount > 0)) return draft
      return { ...draft, amount: String(amount), recipient: command?.recipient ?? draft.recipient,
        receipt: command?.receipt || draft.receipt, category: draft.category ?? command?.category,
        hospitalName: command?.hospitalName ?? draft.hospitalName }
    }
    case 'recipient': {
      const recipient = paymentPerson((command?.recipient ?? text).replace(fieldLabels.recipient, ''))
      return /\p{L}/u.test(recipient) && (!command || command.recipient)
        ? { ...draft, recipient, category: draft.category ?? detectCategory(recipient) } : draft
    }
    case 'hospitalName': {
      const hospitalName = careName(command?.value ?? command?.hospitalName ?? text.replace(fieldLabels.hospitalName, ''))
      return /\p{L}/u.test(hospitalName) ? { ...draft, hospitalName } : draft
    }
    case 'name': {
      const name = paymentPerson(text.replace(fieldLabels.name, ''))
      return /\p{L}/u.test(name) && !command ? { ...draft, name } : draft
    }
    case 'receipt': {
      const value = text.replace(fieldLabels.receipt, '').trim()
      return value ? { ...draft, receipt: receiptReference(value) } : draft
    }
    case 'funding': {
      const reply = text.replace(fieldLabels.funding, '').replace(/^(?:from|using|through)\s+/iu, '')
        .replace(/\s+(?:se|nunchi|dwara)$/iu, '').trim()
      const regionalSource = /^(?:bima|beema)$/iu.test(reply) ? 'insurance'
        : /^(?:yojana|pathakam)$/iu.test(reply) ? 'scheme'
          : /^(?:apne paise|apna paisa|sont[h]?a dabbu)$/iu.test(reply) ? 'own' : null
      if (regionalSource) return { ...draft, funding: regionalSource }
      const matched = Object.keys(sourcePhrases).find((source) => sourcePhrases[source].test(reply))
      return matched ? { ...draft, funding: matched } : draft
    }
    default: return draft
  }
}

export function fundingLabel(source, t) {
  return t(Object.hasOwn(fundingSources, source) ? fundingSources[source] : 'fundingUnknown')
}

export function paymentDraft({ amount, recipient, name, receipt, funding, payeeChoice, category, hospitalName, voiceGuided, hospitalSkipped } = {}) {
  return { amount: amount == null ? '' : String(amount), recipient: recipient ?? '',
    name: name ?? null, receipt: voiceGuided ? receipt ?? null : receipt || null, funding: funding ?? '', payeeChoice, category,
    hospitalName: hospitalName ?? '', voiceGuided, hospitalSkipped }
}

export function preparePayment(draft) {
  const amount = parseIndianAmount(draft.amount)
  const recipient = draft.recipient?.trim()
  const hospitalName = careName(draft.hospitalName)
  if (!(amount > 0) || !recipient || !Object.hasOwn(fundingSources, draft.funding)) return null
  return { amount, recipient, funding: draft.funding, name: paymentPerson(draft.name ?? ''), receipt: draft.receipt?.trim() ?? '',
    ...(hospitalName && { hospitalName }),
    ...(Object.hasOwn(paymentCategories, draft.category) && { category: draft.category }) }
}
