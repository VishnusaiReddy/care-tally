const yes = /^(?:yes|yeah|yep|yup|confirm|ok|okay|हाँ|हां|అవును|సరే)$/u
const no = /^(?:no|know|nope|nah|cancel(?: it)?|no thanks|don'?t|नहीं|ना|रद्द(?: करें)?|వద్దు|కాదు|లేదు|రద్దు చేయండి)$/u
const paymentYes = /^(?:yes save(?: it)?|save(?: it)?|सहेजें|पुष्टि करें|సేవ్ చేయండి|నిర్ధారించండి)$/u
const basicSkip = /^(?:skip|none|छोड़ें|कोई नहीं|లేదు|దాటవేయండి)$/u
const skipAliases = /^(?:next|no receipt|leave it|pass|आगे|नहीं है|వదిలేయండి|తర్వాత)$/u

function normalizeReply(raw) {
  return raw.normalize('NFC').toLowerCase().replace(/[’‘]/gu, "'").replace(/[.,!?।…]/gu, '')
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '').replace(/\s+/gu, ' ')
}

export function isSkipReply(raw) {
  const reply = normalizeReply(raw)
  return basicSkip.test(reply) || skipAliases.test(reply)
}

export function isBasicSkipReply(raw) {
  return basicSkip.test(normalizeReply(raw))
}

export function confirmationReply(raw, context) {
  const reply = normalizeReply(raw)
  if (context === 'delete') {
    if (yes.test(reply) || reply === 'delete') return 'confirmDeletion'
    if (no.test(reply)) return 'rejectDeletion'
  }
  if (context === 'payment') {
    if (yes.test(reply) || paymentYes.test(reply)) return 'confirmPayment'
    if (no.test(reply) || /^edit(?: (?:the )?payment)?$/u.test(reply)) return 'editPayment'
  }
  if (context === 'value') {
    if (yes.test(reply) || paymentYes.test(reply)) return 'confirmValue'
    if (no.test(reply)) return 'cancelValue'
  }
  if (context === 'editedPayment' && (yes.test(reply) || paymentYes.test(reply))) return 'saveEditedPayment'
  return null
}
