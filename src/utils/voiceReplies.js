const yes = /^(?:(?:yes|yeah|yep|yup|confirm|ok|okay)(?: please)?|go ahead|हाँ|हां|అవును|సరే)$/u
const no = /^(?:no|nope|nah|(?:cancel|stop)(?:\s+(?:it|(?:the\s+)?(?:payment|camera|deletion|assistant|scan|upload|edit)))?|close(?: (?:the )?(?:camera|photo|receipt|dialog|modal|preview|keypad|explanation|alert|case menu))?|dismiss(?: (?:the )?alert)?|no thanks|(?:no\s+)?don'?t(?: (?:save|delete|wipe|upload|send)(?: it)?)?|wrong|नहीं|ना|रद्द(?: करें)?|रुको|बंद करें|अलर्ट हटाएँ|వద్దు|కాదు|రద్దు చేయండి|ఆపు|మూసివేయండి|హెచ్చరికను మూసివేయండి)$/u
const paymentYes = /^(?:yes save(?: it)?|save(?: it)?|सहेजें|पुष्टि करें|సేవ్ చేయండి|నిర్ధారించండి)$/u
const basicSkip = /^(?:skips?|next|pass|leave(?: it)?|no need|none|nothing|ahead|छोड़ो|छोड़ें|आगे|कोई नहीं|స్కిప్|వదిలేయండి|దాటవేయండి)$/u
const skipAliases = /^(?:no receipt|नहीं है|లేదు|తర్వాత)$/u

function normalizeReply(raw) {
  return raw.normalize('NFC').trim().toLowerCase()
    .replace(/^(?:(?:hey|hi|okay|ok)[ ,]+care\s*tally|हे केयर टैली|హే కేర్ ట్యాలీ)[\s,!.:–-]*/iu, '')
    .replace(/[’‘]/gu, "'").replace(/[.,!?।…]/gu, '')
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '').replace(/\s+/gu, ' ')
    .replace(/^please\s+|\s+please$/gu, '')
}

export function isSkipReply(raw) {
  const reply = normalizeReply(raw)
  return basicSkip.test(reply) || skipAliases.test(reply)
}

export function isBasicSkipReply(raw) {
  return isSkipReply(raw)
}

export function isNegativeReply(raw) {
  return no.test(normalizeReply(raw))
}

export function confirmationReply(raw, context) {
  const reply = normalizeReply(raw)
  if (context === 'delete') {
    if (yes.test(reply) || reply === 'delete') return 'confirmDeletion'
    if (no.test(reply) || reply === 'know') return 'rejectDeletion'
  }
  if (context === 'payment') {
    if (yes.test(reply) || paymentYes.test(reply)) return 'confirmPayment'
    if (no.test(reply)) return 'cancelValue'
    if (/^(?:know|edit(?: (?:the )?payment)?|एडिट|बदलें|ఎడిట్|మార్చండి)$/u.test(reply)) return 'editPayment'
  }
  if (context === 'value') {
    if (yes.test(reply) || paymentYes.test(reply)) return 'confirmValue'
    if (no.test(reply)) return 'cancelValue'
  }
  if (context === 'editedPayment' && (yes.test(reply) || paymentYes.test(reply))) return 'saveEditedPayment'
  return null
}
