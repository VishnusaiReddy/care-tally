const explicitYes = /^(?:yes|हाँ|हां|h(?:aa|a)n?(?: ji)?|అవును|अవును|avunu|aunu)$/u
const yes = /^(?:yeah|yep|yup|confirm|ok|okay|go ahead|theek hai|thik hai|సరే|sare|sare nandi)$/u
const no = /^(?:no|nope|nah|(?:cancel|stop)(?:\s+(?:it|(?:the\s+)?(?:payment|camera|deletion|assistant|scan|upload|edit)))?|close(?: (?:the )?(?:camera|photo|receipt|dialog|modal|preview|keypad|explanation|alert|case menu))?|dismiss(?: (?:the )?alert)?|no thanks|(?:no\s+)?don'?t(?: (?:save|delete|wipe|upload|send)(?: it)?)?|wrong|नहीं|ना|रद्द(?: करें)?|रुको|बंद करें|अलर्ट हटाएँ|nahin?|naheen|nahi ji|naa|mat karo|band karo|radd karo|వద్దు|కాదు|రద్దు చేయండి|ఆపు|మూసివేయండి|హెచ్చరికను మూసివేయండి|vaddu|vaddhu|oddu|voddu|kaadu|kadu|aapu|aapandi|raddu cheyandi|moos[iu]veyandi)$/u
const paymentYes = /^(?:yes save(?: it)?|save(?: it)?|सहेजें|पुष्टि करें|सेव करें|save kar(?:o|en| do| dijiye)|సేవ్ చేయండి|నిర్ధారించండి|save chey(?:andi|yi|yandi)|save ch[eé]y)$/u
const basicSkip = /^(?:skips?|next|pass|leave(?: it)?|no need|none|nothing|ahead|छोड़ो|छोड़ें|आगे|कोई नहीं|chh?od(?:o| do| den| dijiye)|aage|aage badho|skip karo|స్కిప్|వదిలేయండి|దాటవేయండి|vadiley(?:andi|yi)|vadileyyandi|vadiley|daataveyandi|skip chey(?:andi|yi|yandi))$/u
const skipAliases = /^(?:no receipt|नहीं है|nahi hai|లేదు|ledu|తర్వాత|tarvata|taruvata)$/u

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

export function isExplicitYesReply(raw) {
  return explicitYes.test(normalizeReply(raw))
}

export function confirmationReply(raw, context) {
  const reply = normalizeReply(raw)
  const confirmed = explicitYes.test(reply) || yes.test(reply)
  if (context === 'delete') {
    if (confirmed || reply === 'delete') return 'confirmDeletion'
    if (no.test(reply) || reply === 'know') return 'rejectDeletion'
  }
  if (context === 'payment') {
    if (confirmed || paymentYes.test(reply)) return 'confirmPayment'
    if (no.test(reply)) return 'cancelValue'
    if (/^(?:know|edit(?: (?:the )?payment)?|एडिट|बदलें|बदलो|सुधारो|badlo|badal do|edit karo|ఎడిట్|మార్చండి|మార్చు|సవరించు|marchandi|marchu|edit cheyandi)$/u.test(reply)) return 'editPayment'
  }
  if (context === 'value') {
    if (confirmed || paymentYes.test(reply)) return 'confirmValue'
    if (no.test(reply)) return 'cancelValue'
  }
  if (context === 'editedPayment' && (confirmed || paymentYes.test(reply))) return 'saveEditedPayment'
  return null
}
