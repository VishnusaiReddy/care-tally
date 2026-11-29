import { normalizeDigits, parseIndianAmount } from './reconcile'

const RED_FLAG = /\b(?:chest pain|breathless(?:ness)?|(?:difficulty|trouble) breathing|can(?:not|'t) breathe|faint(?:ed|ing)|heavy bleeding)\b|सीने में दर्द|छाती में दर्द|साँस नहीं|सांस नहीं|साँस लेने में|सांस लेने में|बेहोश|बहुत खून|ఛాతి నొప్పి|ఛాతీ నొప్పి|ఊపిరి ఆడ|శ్వాస తీసుకోవడం కష్టం|స్పృహ కోల్పో|అధిక రక్తస్రావం|ఎక్కువ రక్తస్రావం/iu
const DISTRESS = /\b(?:mental distress|distress|panic attack|suicid\w*|self[- ]harm|harm myself)\b|मानसिक परेशानी|बहुत घबराहट|आत्महत्या|మానసిక ఆందోళన|ఆత్మహత్య/iu

export function safetyAlert(text) {
  if (RED_FLAG.test(text)) return 'emergency'
  if (DISTRESS.test(text)) return 'distress'
  return null
}

const fieldLabels = {
  finalBill: 'final bill(?: total)?|अंतिम बिल(?: की कुल राशि)?|చివరి బిల్లు(?: మొత్తం)?',
  deducted: 'advances? deducted(?: by (?:the )?hospital)?|hospital deduct(?:ed|ion)|अस्पताल की कटौती|ఆసుపత్రి తగ్గించిన అడ్వాన్సులు',
  insured: 'sum insured|बीमा राशि|బీమా మొత్తం',
  claimed: '(?:amount )?claimed|दावा राशि|క్లెయిమ్ మొత్తం',
}
const afterLabel = '(?:\\s*[:=]\\s*|\\s+(?:is\\s+|of\\s+)?)'
const pairs = [
  ['insurance', 'insured', 'claimed'],
  ['discharge', 'finalBill', 'deducted'],
].map(([action, first, second]) => ({
  action, first, second,
  pattern: new RegExp(`^(?:set\\s+)?(?:${fieldLabels[first]})${afterLabel}(.+?)(?:[,;]?\\s+(?:(?:and|और|మరియు)\\s+)?)(?:${fieldLabels[second]})${afterLabel}(.+)$`, 'iu'),
}))
const fields = Object.entries(fieldLabels).map(([field, label]) => [field, new RegExp(`^(?:set\\s+)?(?:${label})${afterLabel}(.+)$`, 'iu')])

const affirmative = /^(?:yes(?:[, ]+save(?: it)?)?|save(?: it)?|confirm|हाँ|हां|सहेजें|पुष्टि करें|అవును|సేవ్ చేయండి|నిర్ధారించండి)$/iu
const negative = /^(?:no|cancel|cancel it|no thanks|नहीं|रद्द करें|లేదు|కాదు|రద్దు చేయండి)$/iu
const openCamera = /^(?:open (?:the )?camera|scan (?:my |the )?receipt|take (?:a )?photo|कैमरा खोलें|रसीद स्कैन करें|फ़ोटो लें|फोटो लें|కెమెరా తెరవండి|రసీదు స్కాన్ చేయండి|ఫోటో తీయండి)(?:\s+(?:for )?(?:receipt|रसीद|రసీదు)\s+(.+))?$/iu
const close = /^(?:close(?: (?:the )?camera)?|dismiss alert|cancel(?: (?:the )?camera)?|बंद करें|अलर्ट हटाएँ|मिटाएँ|మూసివేయండి|హెచ్చరికను మూసివేయండి|రద్దు చేయండి)$/iu

const digitWords = {
  en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'],
  hi: ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ'],
  te: ['సున్నా', 'ఒకటి', 'రెండు', 'మూడు', 'నాలుగు', 'ఐదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది'],
}
const digitValues = new Map(Object.values(digitWords).flatMap((words) => words.map((word, index) => [word, String(index)])))
digitValues.set('oh', '0')
digitValues.set('पांच', '5')
digitValues.set('ఒక', '1')

function recognizedDigits(text) {
  const tokens = normalizeDigits(text).trim().toLowerCase().split(/\s+/u)
  const digits = tokens.map((word) => (/^\d+$/u.test(word) ? word : digitValues.get(word)))
  return digits.every(Boolean) ? digits.join('') : null
}

const spokenAmount = (text) => parseIndianAmount(text) ?? parseIndianAmount(recognizedDigits(text))

export function receiptReference(text) {
  const reference = normalizeDigits(text).trim()
  const number = parseIndianAmount(reference)
  const digits = recognizedDigits(reference.replace(/\bto\b/giu, 'two'))
  return (digits ?? (Number.isInteger(number) ? String(number) : reference)).slice(0, 60)
}

export function readDigits(value, language) {
  const point = { en: 'point', hi: 'दशमलव', te: 'దశాంశం' }[language] ?? 'point'
  const words = digitWords[language] ?? digitWords.en
  return [...normalizeDigits(String(value))].map((char) => words[char] ?? (char === '.' ? point : char)).join(' ')
}

function cameraAction(text, phase) {
  if (close.test(text) || negative.test(text)) return { action: 'close' }
  if (/^(?:capture|click|take (?:a )?photo|कैप्चर|फ़ोटो लें|फोटो लें|క్యాప్చర్|ఫోటో తీయండి)$/iu.test(text)) {
    return { action: phase === 'live' ? 'capture' : 'cameraHint' }
  }
  if (/^(?:retake|try again|दोबारा लें|फिर लें|మళ్లీ తీయండి)$/iu.test(text)) {
    return { action: ['preview', 'unavailable'].includes(phase) ? 'retake' : 'cameraHint' }
  }
  if (/^(?:upload|save photo|attach|फ़ोटो सहेजें|फोटो जोड़ें|अपलोड|ఫోటో జోడించండి|అప్‌లోడ్)$/iu.test(text)) {
    return { action: phase === 'preview' ? 'upload' : 'cameraHint' }
  }
  return null
}

export function speechAction(raw, { camera = null, pending = false, deletion = null } = {}) {
  const text = raw.normalize('NFC').trim().replace(/[.!?।,;]+$/u, '')
    .replace(/^(?:(?:hey|hi|okay|ok)[ ,]+care\s*tally|हे केयर टैली|హే కేర్ ట్యాలీ)[\s,!.:–-]*/iu, '').trim()
  if (/^(?:stop listening|pause assistant|सुनना बंद करें|వినడం ఆపండి)$/iu.test(text)) return { action: 'stop' }
  if (camera) return cameraAction(text, camera)
  if (deletion && (negative.test(text) || close.test(text))) return { action: 'rejectDeletion' }
  if (deletion === 'confirm') {
    return /^(?:yes|हाँ|हां|అవును)$/iu.test(text) ? { action: 'confirmDeletion' } : null
  }
  if (deletion === 'choose') {
    const number = spokenAmount(text.replace(/^(?:delete\s+)?payment\s+/iu, ''))
    return Number.isInteger(number) && number > 0 ? { action: 'chooseDeletion', number } : null
  }
  if (!text) return { action: 'help' }
  if (pending && affirmative.test(text)) return { action: 'confirm' }
  if (pending && negative.test(text)) return { action: 'cancel' }
  if (close.test(text)) return { action: 'close' }
  if (/^(?:add (?:a )?payment|open (?:the )?payment form|भुगतान जोड़ें|చెల్లింపు జోడించండి)$/iu.test(text)) return { action: 'addPayment' }
  if (/^(?:undo(?: (?:the )?last payment)?|पिछला भुगतान वापस लें|చివరి చెల్లింపును రద్దు చేయండి)$/iu.test(text)) return { action: 'undoPayment' }
  const deletionNumber = text.match(/^delete payment (.+)$/iu)
  if (deletionNumber) {
    const number = spokenAmount(deletionNumber[1])
    return Number.isInteger(number) && number > 0 ? { action: 'deletePayment', number } : null
  }
  const deletionAmount = text.match(/^delete\s+(?:the\s+)?(.+?)(?:\s+payment)?$/iu)
  if (deletionAmount) {
    const amount = spokenAmount(deletionAmount[1])
    return amount > 0 ? { action: 'deletePayment', amount } : null
  }

  if (/^(?:open schemes|show (?:government )?schemes|government schemes|सरकारी योजनाएँ|योजनाएं दिखाएं|योजनाएँ दिखाएँ|పథకాలు చూపించండి|ప్రభుత్వ పథకాలు)$/iu.test(text)) return { action: 'schemes' }
  if (/^(?:open payments|show (?:the )?ledger|show payments|भुगतान दिखाएँ|बहीखाता दिखाएँ|చెల్లింపులు చూపించండి|లెక్కలు చూపించండి)$/iu.test(text)) return { action: 'payments' }
  if (/^(?:open (?:the )?counter card|show (?:the )?counter card|discharge check|check discharge|काउंटर कार्ड दिखाएँ|डिस्चार्ज जाँच|डिस्चार्ज चेक|కౌంటర్ కార్డ్ చూపించండి|డిశ్చార్జ్ తనిఖీ)$/iu.test(text)) return { action: 'counter' }
  if (/^(?:how much (?:money )?do i have in (?:my )?insurance|check (?:my )?cover|remaining cover|cover|कवर देखें|बीमा कितना बचा है|కవర్ చూడండి|బీమా ఎంత మిగిలింది)$/iu.test(text)) return { action: 'cover' }
  const cameraMatch = text.match(openCamera)
  if (cameraMatch) return { action: 'openCamera', receipt: cameraMatch[1] ? receiptReference(cameraMatch[1]) : '' }

  const claim = text.match(/^claimed\s+(.+?)\s+from\s+(.+?)[,;]?\s+(?:and\s+)?used\s+(.+)$/iu)
  if (claim) {
    const insured = spokenAmount(claim[1])
    const amount = spokenAmount(claim[3])
    const source = claim[2].trim().slice(0, 60)
    return insured === null || amount === null || !source ? null : { action: 'claim', insured, amount, source }
  }

  for (const { action, first, second, pattern } of pairs) {
    const match = text.match(pattern)
    if (!match) continue
    const firstAmount = spokenAmount(match[1])
    const secondAmount = spokenAmount(match[2])
    return firstAmount === null || secondAmount === null ? null : { action, [first]: firstAmount, [second]: secondAmount }
  }

  for (const [field, pattern] of fields) {
    const match = text.match(pattern)
    if (!match) continue
    const amount = spokenAmount(match[1])
    return amount === null ? null : { action: 'set', field, amount }
  }

  // A save request bundled with a new payment is part of the draft, not a reply to its readback.
  let payment = text.replace(/(?:[,;]\s*|\s+and\s+|\s+और\s+|\s+మరియు\s+)(?:save(?: it)?|confirm|सहेजें|पुष्टि करें|సేవ్ చేయండి|నిర్ధారించండి)$/iu, '')
  const receipt = payment.match(/\s+(?:receipt(?: (?:number|no\.?))?|रसीद(?: नंबर)?|రసీదు(?: సంఖ్య)?)\s+(.+)$/iu)
  if (receipt) payment = payment.slice(0, receipt.index).replace(/[,;]\s*$/u, '')
  payment = payment.replace(/^(?:i paid|paid|pay|payment of|advance(?: of)?|भुगतान|अग्रिम|చెల్లింపు)\s+/iu, '')
    .replace(/\s+(?:paid|दिए|दिया|चुकाए|का भुगतान किया|చెల్లించాను|చెల్లించాం)$/iu, '')
  const destination = payment.match(/\s+(?:to|at(?: the)?)\s+(.+)$/iu)
  const nativeDestination = payment.match(/^(.+?)(?:\s+को|కు|కి)\s+(.+)$/u)
  const amountText = destination ? payment.slice(0, destination.index) : nativeDestination?.[2] ?? payment
  const amount = spokenAmount(amountText.replace(/\s+(?:advance(?: payment)?|अग्रिम|అడ్వాన్స్)$/iu, ''))
  if (!(amount > 0)) return null
  const recipient = (destination?.[1] ?? nativeDestination?.[1] ?? '').trim().slice(0, 60)
  return { action: 'payment', amount, receipt: receipt ? receiptReference(receipt[1]) : '', ...(recipient && { recipient }) }
}
