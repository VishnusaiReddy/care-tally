import { canonicalNumberWord, normalizeDigits, parseIndianAmount } from './reconcile'
import { detectCategory, stripCategoryTerms } from './categories'
import { careName, prepareMedicine } from './care'
import { confirmationReply, isExplicitYesReply, isNegativeReply, isSkipReply } from './voiceReplies'

const RED_FLAG = /\b(?:chest pain|breathless(?:ness)?|(?:difficulty|trouble) breathing|can(?:not|'t) breathe|faint(?:ed|ing)|heavy bleeding)\b|सीने में दर्द|छाती में दर्द|साँस नहीं|सांस नहीं|साँस लेने में|सांस लेने में|बेहोश|बहुत खून|ఛాతి నొప్పి|ఛాతీ నొప్పి|ఊపిరి ఆడ|శ్వాస తీసుకోవడం కష్టం|స్పృహ కోల్పో|అధిక రక్తస్రావం|ఎక్కువ రక్తస్రావం/iu
const DISTRESS = /\b(?:mental distress|distress|panic attack|suicid\w*|self[- ]harm|harm myself)\b|मानसिक परेशानी|बहुत घबराहट|आत्महत्या|మానసిక ఆందోళన|ఆత్మహత్య/iu

export function safetyAlert(text) {
  if (RED_FLAG.test(text)) return 'emergency'
  if (DISTRESS.test(text)) return 'distress'
  return null
}

const fieldLabels = {
  finalBill: 'final bill(?: total)?|अंतिम बिल(?: की कुल राशि)?|చివరి బిల్లు(?: మొత్తం)?',
  deducted: 'advances? deducted(?: by (?:the )?hospital)?|(?:the )?hospital deduct(?:ed|ion)|deducted|अस्पताल की कटौती|कटौती|ఆసుపత్రి తగ్గించిన అడ్వాన్సులు|తగ్గించిన మొత్తం',
  insured: 'sum insured|total insurance|(?:my )?insurance cover|बीमा राशि|कुल बीमा(?: राशि)?|బీమా మొత్తం|మొత్తం బీమా',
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

const openCamera = /^(?:open (?:the )?camera|scan (?:my |the )?receipt|take (?:a )?photo|कैमरा खोलें|रसीद स्कैन करें|फ़ोटो लें|फोटो लें|కెమెరా తెరవండి|రసీదు స్కాన్ చేయండి|ఫోటో తీయండి)(?:\s+(?:for )?(?:receipt|रसीद|రసీదు)\s+(.+))?$/iu
const close = /^(?:close(?: (?:the )?(?:camera|photo|receipt|dialog|modal|preview|keypad|explanation))?|dismiss(?: (?:the )?alert)?|cancel(?: (?:the )?camera)?|बंद करें|अलर्ट हटाएँ|मिटाएँ|మూసివేయండి|హెచ్చరికను మూసివేయండి|రద్దు చేయండి)$/iu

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
  const digits = tokens.map((word) => (/^\d+$/u.test(word) ? word : digitValues.get(canonicalNumberWord(word))))
  return digits.every(Boolean) ? digits.join('') : null
}

const spokenAmount = (text) => {
  const value = normalizeDigits(text).replace(/(?:\s+|(?<=\d))(?:rs\.?|inr)$/iu, '').trim()
  return parseIndianAmount(value) ?? parseIndianAmount(recognizedDigits(value))
}

const pronoun = /^(?:i|me|my|we|us|our|maine|nenu|मैं|मैंने|मुझे|मेरा|मेरी|हम|हमने|నేను|నాకు|నా|మేము|మనము|మా)$/iu

export function paymentPerson(text) {
  const name = text.normalize('NFC').trim()
  return pronoun.test(name.replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '')) ? '' : name.slice(0, 60)
}

const summaryCommands = {
  paidToday: /^(?:(?:total )?paid today|today(?:'s)? payments|आज (?:(?:कुल )?भुगतान|कितना (?:दिया|भुगतान किया))|ఈ\s?రోజు (?:(?:మొత్తం )?చెల్లింపులు|ఎంత చెల్లించాను))$/iu,
  paidThisWeek: /^(?:(?:total |how much (?:did i )?)?paid (?:this week|(?:in the )?last (?:7|seven) days)|this week(?:'s)? payments|इस (?:सप्ताह|हफ़्ते) (?:का )?(?:(?:कुल )?भुगतान|कितना भुगतान किया)|ఈ వారం (?:(?:మొత్తం )?చెల్లింపులు|ఎంత చెల్లించాను))$/iu,
  paidThisMonth: /^(?:(?:total )?paid this month|this month(?:'s)? payments|इस महीने (?:का )?(?:(?:कुल )?भुगतान|कितना भुगतान किया)|ఈ నెల (?:(?:మొత్తం )?చెల్లింపులు|ఎంత చెల్లించాను))$/iu,
  paymentSummary: /^(?:(?:payment )?summary|how much (?:did i (?:spend|pay)|have i (?:spent|paid))|भुगतान का सारांश|सारांश|చెల్లింపుల సారాంశం|సారాంశం)$/iu,
}
const paymentPeriods = {
  today: 'paidToday', yesterday: 'paidYesterday', 'this week': 'paidThisWeek', 'this month': 'paidThisMonth',
  आज: 'paidToday', कल: 'paidYesterday', 'इस सप्ताह': 'paidThisWeek', 'इस महीने': 'paidThisMonth',
  ఈరోజు: 'paidToday', 'ఈ రోజు': 'paidToday', నిన్న: 'paidYesterday', 'ఈ వారం': 'paidThisWeek', 'ఈ నెల': 'paidThisMonth',
}

const fundingSuffix = /\s+(?<prefix>(?:from|using|through|via)\s+)?(?:(?<own>own (?:money|funds)|my own money|out of pocket|अपने पैसे|खुद के पैसे|సొంత డబ్బు)|(?<insurance>insurance|health insurance|बीमा|బీమా)|(?<scheme>scheme|government scheme|योजना|పథకం|ప్రభుత్వ పథకం))(?<postposition>\s+(?:से|ద్వారా|నుంచి))?$/iu
const receiptLabel = /\s+(?:receipt(?: (?:number|no\.?))?|रसीद(?: नंबर)?|రసీదు(?: సంఖ్య)?)\s+(.+)$/iu
const personLabel = /\s+(?:for|patient(?: name)?|payee name|मरीज़ का नाम|के लिए|రోగి పేరు|కోసం)\s+(.+)$/iu
const paymentNumberLabel = /^(?:payment|भुगतान|చెల్లింపు)\s+/iu
const careNavigation = /^(?:open (?:care(?:\s*(?:&|and)\s*meds)?|meds|medicines)|(?:देखभाल(?: और दवाएँ)?|दवाएँ) (?:दिखाएँ|दिखाओ|खोलें|खोलो)|(?:సంరక్షణ(?: మరియు మందులు)?|మందులు|కేర్(?: అండ్ మెడ్స్)?) (?:చూపించండి|చూపించు|తెరవండి|తెరువు))$/iu
const doctorLabel = /^(?:doctor(?: name)?|डॉक्टर(?: का नाम)?|చికిత్స చేసే వైద్యుడు|డాక్టర్(?: పేరు)?)(?:\s*[:=]\s*|\s+(?:is\s+|to\s+)?)(.+)$/iu
const hospitalLabel = /^(?:hospital(?: name)?|clinic|अस्पताल(?: का नाम)?|क्लिनिक|ఆసుపత్రి(?: పేరు)?|క్లినిక్)(?:\s*[:=]\s*|\s+(?:is\s+|to\s+)?)(.+)$/iu
const specialistLabel = /^(?:specialist|specialty|विशेषज्ञ(?:ता)?|స్పెషలిస్ట్|నిపుణుడు)\s*[:=]?\s+(.+)$/iu
const lastCheckupLabel = /^(?:last checkup|last check-up|पिछली जाँच|आखिरी जाँच|చివరి చెకప్|చివరి పరీక్ష)\s*[:=]?\s+(.+)$/iu
const medicineCommand = /^(?:add (?:a )?(?:medicine|med)|दवा जोड़ें|ఔషధం జోడించండి|మందు జోడించండి)\s+(.+?)\s+(\S+)\s+(?:tablets?|pills?|गोली|गोलियाँ|గోళీలు|మాత్రలు|goli|goliyan|ma?atralu)\s+(\S+)\s+(?:daily|per day|a day|रोज़|रोज|प्रतिदिन|రోజూ|రోజుకు|ప్రతిరోజూ|roz|rozu|roju|rojuku)(?:\s+(.*))?$/iu
const careDocumentKind = '(prescriptions?|slip|(?:lab |test )?reports?|test|scan|नुस्खा|पर्ची|प्रिस्क्रिप्शन|(?:लैब )?रिपोर्ट|ప్రిస్క్రిప్షన్|(?:ల్యాబ్ )?రిపోర్ట్|నివేదిక)'
const prescriptionKind = /^(?:prescriptions?|slip|नुस्खा|पर्ची|प्रिस्क्रिप्शन|ప్రిస్క్రిప్షన్)$/iu
const documentVerb = 'दिखाएँ|दिखाएं|दिखाओ|खोलें|खोलो|समझाएँ|समझाएं|समझाओ|చూపించండి|చూపించు|తెరవండి|తెరువు|వివరించండి|వివరించు'
const viewCareDocument = new RegExp(`^(?:(open|show|explain|read|find|give me|${documentVerb})\\s+)?(?:(?:my|the|मेरी|मेरा|నా)\\s+)?(?:(.+?)\\s+)?${careDocumentKind}(?:\\s+(${documentVerb}))?(?:\\s+in (?:simple|plain) (?:language|words))?$`, 'iu')
const recentDocument = /^(?:latest|last|new|newest|recent|most recent|आखिरी|पिछली|नई|చివరి|కొత్త|తాజా|akhiri|aakhiri|pichli|nayi|chivari|kotta|taaja|taja)$/iu
const untitledReport = /^(?:blood|lab|blood test|test|scan|medical|रक्त|खून|రక్త|రక్తం|khoon|khun|raktam)$/iu

export function findCareDocument(documents, query, requestedType) {
  const normalized = (value) => careName(value).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
  const text = normalized(query).replace(/^labreport$/u, 'lab report')
  const kind = text.match(new RegExp(`(?:^|\\s)${careDocumentKind}$`, 'iu'))
  const type = requestedType ?? (kind && (prescriptionKind.test(kind[1]) ? 'prescription' : 'labReport'))
  const byRecency = [...documents].reverse().sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0))
  const candidates = type ? byRecency.filter((doc) => doc.type === type) : byRecency
  if (!text || recentDocument.test(text)) return candidates[0]
  const exact = candidates.find(({ title }) => normalized(title) === text)
  if (exact) return exact
  const keyword = (kind ? text.slice(0, kind.index).trim() : text).replace(/\s+(?:की|ki|ka)$/u, '')
    .replace(/^(?:ब्लड|బ్లడ్)$/u, 'blood')
  if (!keyword || recentDocument.test(keyword)) return candidates[0]
  return candidates.find(({ title }) => normalized(title) === keyword)
    ?? candidates.find(({ title }) => keyword.split(' ').every((word) => normalized(title).split(' ').some((part) => part.startsWith(word))))
    ?? (/^(?:blood(?: test)?|रक्त|खून|రక్త|రక్తం|khoon|khun|raktam)$/u.test(keyword)
      ? candidates.find(({ title }) => /\b(?:blood|cbc|fbc|ha?emoglobin|ha?ematology)\b/u.test(normalized(title))) : undefined)
    ?? (type === 'labReport' && untitledReport.test(keyword) ? candidates[0] : undefined)
}
const careCaptureDocument = new RegExp(`^(?:scan|capture|स्कैन करें|స్కాన్ చేయండి)\\s+${careDocumentKind}(?:\\s+(?:(?:for|named|called|के लिए|కోసం)\\s+)?(.+))?$`, 'iu')
const careDocumentCommands = [
  ['addCareDocument', `^(?:add|upload|attach|जोड़ें|अपलोड करें|జోడించండి|అప్‌లోడ్ చేయండి)\\s+${careDocumentKind}(?:\\s+(?:(?:for|named|called|के लिए|కోసం)\\s+)?(.+))?$`],
  ['addCareDocument', `^${careDocumentKind}\\s+(?:जोड़ें|अपलोड करें|జోడించండి|అప్‌లోడ్ చేయండి)(?:\\s+(.+))?$`],
  ['labelCareDocument', `^(?:label|title|शीर्षक दें|పేరు పెట్టండి)\\s+${careDocumentKind}\\s+(.+)$`],
  ['renameCareDocument', `^(?:rename|नाम बदलें|పేరు మార్చండి)\\s+${careDocumentKind}\\s+(?:(?:to|से|గా)\\s+)?(.+)$`],
  ['deleteCareDocument', `^(?:delete|remove|मिटाएँ|हटाएँ|తొలగించండి)\\s+(?:(?:the )?last\\s+|(?:आखिरी|पिछली|చివరి)\\s+)?${careDocumentKind}$`],
  ['deleteCareDocument', `^(?:(?:आखिरी|पिछली|చివరి)\\s+)?${careDocumentKind}\\s+(?:मिटाएँ|हटाएँ|తొలగించండి)$`],
].map(([action, pattern]) => [action, new RegExp(pattern, 'iu')])
// Keep existing payee shortcuts while treating a named venue as a hospital or clinic.
const genericDestination = /^(?:billing|(?:cash )?counter(?:\s+\d+)?|pharmacy|diagnostics|बिलिंग|फ़ार्मेसी|जाँच विभाग|बिलिंग काउंटर|బిల్లింగ్|ఫార్మసీ|డయాగ్నస్టిక్స్|నగదు కౌంటర్)$/iu

function careEdits(text) {
  if (/^(?:save care profile|देखभाल की जानकारी सहेजें|देखभाल प्रोफ़ाइल सहेजें|సంరక్షణ వివరాలు సేవ్ చేయండి)$/iu.test(text)) return { action: 'saveCareProfile' }
  for (const [action, pattern] of careDocumentCommands) {
    const match = text.match(pattern)
    if (!match) continue
    const type = prescriptionKind.test(match[1]) ? 'prescription' : 'labReport'
    return { action, type, ...(match[2] && { title: careName(match[2]) }) }
  }
  if (/^(?:delete (?:the )?last medicine|(?:आखिरी|पिछली) दवा (?:मिटाएँ|हटाएँ)|చివరి మందు తొలగించండి)$/iu.test(text)) return { action: 'deleteMedicine' }
  const remove = text.match(/^(?:delete medicine|remove medicine|दवा हटाएँ|మందు తొలగించండి)\s+(.+)$/iu)
    ?? text.match(/^(?:दवा|మందు)\s+(.+?)\s+(?:मिटाएँ|हटाएँ|తొలగించండి)$/iu)
  if (remove) return { action: 'deleteMedicine', target: careName(remove[1]) }
  const rename = text.match(/^(?:rename (?:medicine )?|दवा का नाम बदलें\s+|మందు పేరు మార్చండి\s+)(.+?)\s+(?:to|से|से बदलकर|గా)\s+(.+)$/iu)
  if (rename) return { action: 'renameMedicine', target: careName(rename[1]), name: careName(rename[2]) }
  const edit = text.match(/^(?:edit medicine|दवा बदलें|మందు సవరించండి)\s+(.+?)$/iu)
  if (!edit) return null
  const regimen = edit[1].match(/^(.+?)\s+(?:to|से|గా)\s+(\S+)\s+(?:tablets?|pills?|गोली|गोलियाँ|మాత్రలు)\s+(\S+)\s+(?:daily|per day|रोज़|प्रतिदिन|రోజూ|రోజుకు)(?:\s+(.+))?$/iu)
  if (regimen) return { action: 'editMedicine', target: careName(regimen[1]),
    tabletsTotal: spokenAmount(regimen[2]), perDay: spokenAmount(regimen[3]), ...(regimen[4] && { dosage: careName(regimen[4]) }) }
  const tablets = edit[1].match(/^(.+?)\s+(?:to|से|గా)\s+(\S+)\s+(?:tablets?|pills?|गोली|गोलियाँ|మాత్రలు)$/iu)
  if (tablets) return { action: 'editMedicine', target: careName(tablets[1]), tabletsTotal: spokenAmount(tablets[2]) }
  const daily = edit[1].match(/^(.+?)\s+(?:to\s+)?(\S+)\s+(?:tablets?\s+)?(?:daily|per day|रोज़|प्रतिदिन|రోజూ|రోజుకు)$/iu)
  if (daily) return { action: 'editMedicine', target: careName(daily[1]), perDay: spokenAmount(daily[2]) }
  const dose = edit[1].match(/^(.+?)\s+(?:dose|खुराक|మోతాదు)\s+(.+)$/iu)
  if (dose) return { action: 'editMedicine', target: careName(dose[1]), dosage: careName(dose[2]) }
  const duration = edit[1].match(/^(.+?)\s+(?:duration(?: to)?|for)\s+(\S+)\s+(?:days?|दिन|రోజులు)$/iu)
  if (duration) return { action: 'editMedicine', target: careName(duration[1]), durationDays: spokenAmount(duration[2]) }
  return { action: 'editMedicine', target: careName(edit[1]) }
}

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
  if (close.test(text) || isNegativeReply(text)) return { action: 'close' }
  if (/^(?:capture(?: (?:the )?photo)?|click|take (?:a )?photo|कैप्चर|फ़ोटो लें|फोटो लें|క్యాప్చర్|ఫోటో తీయండి)$/iu.test(text)) {
    return { action: phase === 'live' ? 'capture' : 'cameraHint' }
  }
  if (/^(?:retake(?: (?:the )?photo)?|try again|दोबारा लें|फिर लें|మళ్లీ తీయండి)$/iu.test(text)) {
    return { action: ['preview', 'unavailable'].includes(phase) ? 'retake' : 'cameraHint' }
  }
  if (/^(?:(?:upload|save|attach)(?: (?:the )?photo)?|use (?:this |the )?photo|फ़ोटो सहेजें|फोटो जोड़ें|अपलोड|ఫోటో జోడించండి|అప్‌లోడ్)$/iu.test(text)) {
    return { action: phase === 'preview' ? 'upload' : 'cameraHint' }
  }
  return null
}

function workflowAction(text) {
  const append = text.match(/^(?:append|add)\s+to\s+(?:(?:my|the)\s+)?doctor(?:'s)? (?:instructions?|note)[\s:=]+(.+)$|^डॉक्टर के निर्देश में जोड़ें\s+(.+)$|^డాక్టర్ సూచనలకు జోడించండి\s+(.+)$/iu)
  if (append) return { action: 'appendDoctorNote', note: append.slice(1).find(Boolean) }
  if (/^(?:clear (?:the )?doctor(?:'s)? (?:note|instructions)|डॉक्टर के निर्देश (?:मिटाएँ|मिटाओ|हटाएँ|हटाओ)|డాక్టర్ సూచనలు (?:తొలగించండి|తొలగించు))$/iu.test(text)) return { action: 'saveDoctorNote', note: '' }
  if (/^(?:read (?:the )?doctor(?:'s)? (?:note|instructions)|डॉक्टर के निर्देश (?:पढ़ें|पढ़ो)|డాక్టర్ సూచనలు (?:చదవండి|చదువు))$/iu.test(text)) return { action: 'readDoctorNote' }
  const note = text.match(/^(?:(?:write|save|set|update)\s+(?:(?:my|the)\s+)?)?(?:doctor(?:'s)? (?:instructions?|note)|doctor said|डॉक्टर (?:के निर्देश|ने कहा)|డాక్టర్ (?:సూచనలు|చెప్పారు))[\s:=]+(.+)$/iu)
  if (note) return { action: 'saveDoctorNote', note: note[1] }
  const keypad = text.match(/^(?:(?:open|show|use) (?:the )?)?(?:(total insurance|amount claimed|final bill(?: total)?|advances? deducted) )?keypad$/iu)
  if (keypad) return { action: 'openKeypad', field: ({ 'total insurance': 'insured', 'amount claimed': 'claimed', 'final bill': 'finalBill', 'final bill total': 'finalBill', 'advance deducted': 'deducted', 'advances deducted': 'deducted' })[keypad[1]?.toLowerCase()] }
  if (/^(?:emergency(?: 108)?|open emergency(?: alert)?|आपातकाल|అత్యవసరం)$/iu.test(text)) return { action: 'emergency' }
  if (/^(?:help me (?:escalate|contact billing)|(?:read|show) (?:the )?(?:escalation )?contacts|escalation contacts|संपर्क बताएं|సంప్రదింపు వివరాలు చెప్పండి)$/iu.test(text)) return { action: 'readContacts' }
  if (/^(?:open|visit|go to) (?:the )?(?:beneficiary|scheme|ayushman) portal$/iu.test(text)) return { action: 'openSchemeLink' }
  const source = text.match(/^open (?:the )?(pm[\s-]*jay|(?:ayushman )?vay vandana) (?:source|website|link)$/iu)
  if (source) return { action: 'openSchemeLink', scheme: /vandana/iu.test(source[1]) ? 'vay-vandana' : 'pm-jay' }
  if (/^(?:choose|pick|select|browse for) (?:a |an |the )?(?:photo|image|file)$/iu.test(text)) return { action: 'choosePhoto' }
  if (/^(?:read|repeat) (?:the )?(?:receipt text|explanation|scan text)$/iu.test(text)) return { action: 'readExplanation' }
  if (/^(?:simplify|explain with gemini|simplify with gemini)$/iu.test(text)) return { action: 'simplifyExplanation' }
  const reminder = text.match(/^(?:(?:read|speak|play) (?:the )?)?(?:(gemini) )?(?:medicine |dose )?reminder(?: for (.+))?$/iu)
  if (reminder) return { action: 'readMedicineReminder', target: reminder[2], enhanced: Boolean(reminder[1]) }
  const profile = text.match(/^(edit|delete|remove) (?:the |last )?care profile(?: for (.+))?$/iu)
  if (profile) return { action: /^edit$/iu.test(profile[1]) ? 'editCareProfile' : 'deleteCareProfile', target: profile[2] }

  const language = text.match(/^(?:(?:switch to|speak in|change language to)\s+)?(english|hindi|telugu)$|^(अंग्रेज़ी|हिन्दी|हिंदी|तेलुगु)(?:\s+(?:में बोलें|चुनें))?$|^(ఇంగ్లీష్|హిందీ|తెలుగు)(?:\s+(?:మాట్లాడండి|లో మాట్లాడండి|ఎంచుకోండి))?$/iu)
  if (language) {
    const value = (language[1] ?? language[2] ?? language[3]).toLowerCase()
    return { action: 'switchLanguage', language: /^(?:hindi|हिन्दी|हिंदी|హిందీ)$/u.test(value) ? 'hi' : /^(?:telugu|तेलुगु|తెలుగు)$/u.test(value) ? 'te' : 'en' }
  }
  const newCase = text.match(/^(?:(?:create|start|add)\s+(?:a\s+)?)?new (?:case|stay)(?:\s+(?:for|named|called)\s+(.+))?$|^(?:नया केस बनाएँ|కొత్త కేసు సృష్టించండి)(?:\s+(.+))?$/iu)
  if (newCase) return { action: 'newCase', name: newCase[1] ?? newCase[2] }
  const rename = text.match(/^(?:rename (?:this |the |active )?(?:case|stay)(?: to)?|केस का नाम बदलें|కేసు పేరు మార్చండి)\s+(.+)$/iu)
  if (rename) return { action: 'renameCase', name: rename[1] }
  if (/^(?:rename (?:this |the )?(?:case|stay)|केस का नाम बदलें|కేసు పేరు మార్చండి)$/iu.test(text)) return { action: 'renameCase' }
  if (/^(?:switch case|list (?:my )?cases|(?:open|show) (?:the )?(?:case menu|case selector))$/iu.test(text)) return { action: 'showCases' }
  if (/^(?:load sample (?:stay|data)|नमूना केस लोड करें|నమూనా కేసు లోడ్ చేయండి)$/iu.test(text)) return { action: 'loadSample' }
  const caseQuery = text.match(/^(?:switch (?:case )?to|open (?:the )?(?:case|stay)(?: for)?)\s+(.+?)$|^open (.+?) (?:case|stay)$|^(.+?) (?:केस खोलें|కేసు తెరవండి)$/iu)
  if (caseQuery) return { action: 'switchCase', caseQuery: caseQuery.slice(1).find(Boolean) }
  const deleteCase = text.match(/^(?:delete|remove) (?:this |the )?(?:case|stay)(?:\s+(.+))?$|^(.+?) (?:केस मिटाएँ|కేసు తొలగించండి)$/iu)
  if (deleteCase) return { action: 'deleteCase', caseQuery: deleteCase[1] ?? deleteCase[2] }
  if (/^(?:clear (?:all )?payments|सभी भुगतान हटाएँ|అన్ని చెల్లింపులు తొలగించండి)$/iu.test(text)) return { action: 'clearPayments' }
  if (/^(?:wipe (?:all )?(?:local )?data|delete all local data|सारा स्थानीय डेटा मिटाएँ|స్థానిక డేటా తొలగించండి)$/iu.test(text)) return { action: 'wipe' }
  const receiptCamera = text.match(/^(?:scan|retake|capture) (?:the |my |a )?receipt(?: photo)? (?:for|of) (.+)$/iu)
  if (receiptCamera && !openCamera.test(text)) return { action: 'openCamera', paymentQuery: receiptCamera[1] }

  const receipt = text.match(/^(open|show|explain|read)\s+(?:(?:my|the)\s+)?(?:(.+?)\s+)?receipt(?:\s+(?:number\s+|for\s+)?(.+?))?(?:\s+in (?:simple|plain) (?:language|words))?$|^रसीद(?:\s+(.+?))?\s+(दिखाएँ|समझाएँ)$|^రసీదు(?:\s+(.+?))?\s+(చూపించండి|వివరించండి)$/iu)
  if (receipt) return { action: /^(?:explain|read|समझाएँ|వివరించండి)$/iu.test(receipt[1] ?? receipt[5] ?? receipt[7]) ? 'explainReceipt' : 'showReceipt',
    paymentQuery: [receipt[2], receipt[3], receipt[4], receipt[6]].find(Boolean) }
  const summary = text.match(/^how much (?:did (?:i|we) (?:spend|pay)|(?:have i|have we) (?:spent|paid))(?:\s+(today|yesterday|this week|this month))?(?:\s+(?:at|to|for|on)\s+(.+?))?(?:\s+(today|yesterday|this week|this month))?$/iu)
    ?? text.match(/^(ఈ\s?రోజు|నిన్న|ఈ వారం|ఈ నెల)\s+(?:నేను )?ఎంత ఖర్చు చేశాను$/iu)
    ?? text.match(/^(आज|कल|इस सप्ताह|इस महीने)\s+(?:मैंने )?कितना खर्च किया$/iu)
  if (summary) {
    return { action: 'paymentSummary', period: paymentPeriods[(summary[1] ?? summary[3])?.toLowerCase()] ?? 'paymentSummary', ...(summary[2] && { paymentQuery: summary[2] }) }
  }
  const filter = text.match(/^(?:show|filter|read|list)\s+(?:the\s+)?(?:payments|ledger)(?:\s+(today|yesterday|this week|this month))?(?:\s+(?:at|to|for|by)\s+(.+))?$/iu)
    ?? text.match(/^(आज|कल|इस सप्ताह|इस महीने)\s+(?:के\s+)?भुगतान (?:दिखाएँ|पढ़ें)$/iu)
    ?? text.match(/^(ఈ\s?రోజు|నిన్న|ఈ వారం|ఈ నెల)\s+చెల్లింపులు (?:చూపించండి|చదవండి)$/iu)
  if (filter && (filter[1] || filter[2])) {
    return { action: 'filterPayments', period: paymentPeriods[filter[1]?.toLowerCase()] ?? 'paymentSummary', paymentQuery: filter[2] }
  }
  if (/^(?:clear (?:the )?(?:payment |ledger )?filter|show all payments|सभी भुगतान दिखाएँ|అన్ని చెల్లింపులు చూపించండి)$/iu.test(text)) return { action: 'clearPaymentFilter' }
  const claim = text.match(/^(?:(?:record|add|log)\s+(?:a\s+)?(?:new\s+)?(?:insurance\s+)?claim(?:\s+(?:of|for))?|बीमा दावा दर्ज करें|బీమా క్లెయిమ్ నమోదు చేయండి)\s+(.+?)(?:\s+(?:from|through)\s+(.+))?$/iu)
  if (claim) {
    const amount = spokenAmount(claim[1])
    if (amount > 0) return { action: 'recordClaim', amount, source: claim[2] }
  }
  if (/^(?:how much (?:insurance|cover)(?: is)? (?:left|remaining)|(?:insurance )?cover balance|remaining (?:insurance )?cover|बीमा कितना बचा है|బీమా ఎంత మిగిలింది)$/iu.test(text)) return { action: 'cover' }
  if (/^(?:call|dial) (?:the )?(?:scheme helpline|ayushman helpline|14555)$/iu.test(text)) return { action: 'callSchemeHelpline' }
  const scheme = text.match(/^(?:(?:read|show|explain|tell me about|what is)\s+)?(?:the\s+)?(pm[\s-]*jay|(?:ayushman )?vay vandana|आयुष्मान (?:वय वंदना|भारत)|వయ వందన|ఆయుష్మాన్ భారత్)(?:\s*\(?70\+\)?)?(?:\s+(?:scheme|details|योजना|बताएँ|పథకం|గురించి చెప్పండి))*$/iu)
  if (scheme) return { action: 'schemes', scheme: /vandana|वंदना|వందన/iu.test(scheme[0]) ? 'vay-vandana' : 'pm-jay' }
  if (/^(?:share (?:the )?(?:(?:discharge )?summary )?(?:on|to|via) whatsapp|send (?:the )?discharge summary(?: on whatsapp)?|व्हाट्सऐप पर सारांश (?:भेजें|साझा करें)|వాట్సాప్‌లో సారాంశం పంపండి)$/iu.test(text)) return { action: 'shareDischarge' }
  if (/^(?:scan (?:the |my )?(?:final |discharge )?bill|बिल स्कैन करें|బిల్లు స్కాన్ చేయండి)$/iu.test(text)) return { action: 'scanDischarge' }

  const medicineCount = text.match(/^how many (?:tablets|pills)(?: of)? (.+?) (?:are )?left$|^(.+?) की कितनी गोलियाँ बची हैं$|^(.+?) మాత్రలు ఎన్ని మిగిలాయి$/iu)
  if (medicineCount) return { action: 'readMedicines', target: medicineCount.slice(1).find(Boolean) }
  const medicineStock = text.match(/^(?:read|check|show) (?:the )?(?:stock|refill|days left) for (.+)$|^when (?:do i|should i) refill (.+)$/iu)
  if (medicineStock) return { action: 'readMedicines', target: medicineStock.slice(1).find(Boolean) }
  if (/^(?:read (?:my |the )?medicines|(?:read )?(?:my )?refill reminders|मेरी दवाएँ पढ़ें|దవाओं की याद दिलाएँ|నా మందులు చదవండి|రీఫిల్ గుర్తింపులు చదవండి)$/iu.test(text)) return { action: 'readMedicines' }
  const paymentEdit = text.match(/^(?:edit|change|update) (?:the )?(?:(?:payment(?: number)?)\s+(.+?)|(.+?)\s+payment)(?:\s+(?:to|set amount to)\s+(.+))?$/iu)
  if (paymentEdit) {
    const amount = paymentEdit[3] && spokenAmount(paymentEdit[3])
    if (paymentEdit[3] && !(amount > 0)) return null
    return { action: 'editPayment', paymentQuery: paymentEdit[1] ?? paymentEdit[2], ...(amount && { amount }) }
  }
  return null
}

function paymentFieldEdit(text) {
  const edit = text.match(/^(?:set|change|update)\s+(?:the\s+)?(?:payment\s+)?(amount|payee|recipient|hospital(?: name)?|patient(?: name)?|receipt(?: number)?|funding(?: source)?|category)\s*(?:to\s+|[:=]\s*|\s+)(.+)$/iu)
  if (!edit) return null
  const label = edit[1].toLowerCase()
  let fields
  if (label === 'amount') {
    const amount = spokenAmount(edit[2])
    if (amount > 0) fields = { amount: String(amount) }
  } else if (label === 'category') {
    const category = detectCategory(edit[2])
    if (category) fields = { category }
  } else if (label.startsWith('funding')) {
    const source = (' ' + edit[2]).match(fundingSuffix)
    const funding = source && ['own', 'insurance', 'scheme'].find((key) => source.groups[key])
    if (funding) fields = { funding }
  } else {
    const field = label.startsWith('hospital') ? 'hospitalName' : label.startsWith('patient') ? 'name'
      : label.startsWith('receipt') ? 'receipt' : 'recipient'
    fields = { [field]: field === 'receipt' ? receiptReference(edit[2]) : careName(edit[2]) }
    if (field === 'recipient') fields.payeeChoice = undefined
  }
  return fields ? { action: 'editPaymentFields', fields } : null
}

const showRegional = 'दिखाओ|दिखाएँ|दिखाएं|बताओ|बताएँ|చూపించు|చూపించండి|చెప్పు|చెప్పండి|dikhao|dikhayen?|dikhaiye|batao|batayen?|bataiye|ch(?:u|uu|oo)(?:pinch|d)(?:u|andi)'
const openRegional = 'खोलो|खोलें|తెరువు|తెరవండి|kholo|khol(?:iye|en)|terav(?:u|andi)|teruvu'
const performRegional = 'करो|करें|कीजिए|చేయండి|చేయి|karo|kijiye|karen|kar(?: do| dijiye)|chey+(?:i|andi)|cheyyi'
const removeRegional = 'हटाओ|हटाएँ|मिटाओ|मिटाएँ|తొలగించు|తొలగించండి|hatao|hataiye|hataen|mitao|mitaiye|mitaen|tolaginch(?:u|andi)'
const paymentLabel = '(?:payment|भुगतान|पेमेंट|చెల్లింపు|పేమెంట్|bhugta?n|che[l]+limpu)'
const medicineLabel = '(?:medicine|med|दवा|दवाई|మందు|ఔషధం|dawai|dava|dawa|mandu)'
const regionalCommands = [
  [`^(english|hindi|telugu) (?:mein? (?:bolo|boliye|bolen)|me bolo|lo ma{1,2}tla{1,2}d(?:u|andi)|enchukondi)$`, '$1'],
  [`^(?:suno mat|sunna band (?:${performRegional})|vinadam aapandi|vinadam aapu)$`, 'stop listening'],
  [`^${paymentLabel} (?:add (?:${performRegional})|जोड़ो|जोड़ें|జోడించు|జోడించండి|jodo|jodiye|jodinch(?:u|andi))$`, 'add payment'],
  [`^(?:payments|bhugtaan|chellimpulu|ledger) (?:${showRegional}|${openRegional})$`, 'show payments'],
  [`^(?:last|pichl[ae]|aakhiri|akhiri|chivari|पिछला|आखिरी|अंतिम|చివరి) ${paymentLabel} (?:undo|वापस|wapas|vaapas|వెనక్కి)(?: (?:${performRegional}|lo|lijiye|लो|लें|తీసుకోండి|తీసుకో))?$`, 'undo last payment'],
  [`^(?:last|pichl[ae]|aakhiri|akhiri|chivari|पिछला|आखिरी|अंतिम|చివరి) ${paymentLabel} (?:delete (?:${performRegional})|${removeRegional})$`, 'delete last payment'],
  [`^${paymentLabel} (.+) (?:delete (?:${performRegional})|${removeRegional})$`, 'delete payment $1'],
  [`^(.+?)(?: (?:का|की|ka|ki|యొక్క))? ${paymentLabel} (?:delete (?:${performRegional})|${removeRegional})$`, 'delete payment to $1'],
  [`^${paymentLabel} (.+?) (?:(?:edit|change) (?:${performRegional})|बदलो|बदलें|సవరించు|సవరించండి|marchandi|badlo) (.+)$`, 'edit payment $1 to $2'],
  [`^${paymentLabel} (.+?) (?:(?:edit|change) (?:${performRegional})|बदलो|बदलें|సవరించు|సవరించండి|marchandi|badlo)$`, 'edit payment $1'],
  [`^(.+?)(?: (?:का|की|ka|ki|యొక్క))? ${paymentLabel} (?:(?:edit|change) (?:${performRegional})|बदलो|बदलें|సవరించు|సవరించండి|marchandi|badlo)$`, 'edit payment $1'],
  [`^(?:सभी|सारे|అన్ని|sabhi|saare|anni) (?:${paymentLabel}|payments|చెల్లింపులు|chellimpulu) (?:${removeRegional}|clear (?:${performRegional}))$`, 'clear all payments'],
  [`^(?:aaj kitna (?:kharch kiya|diya)|aaj ka total|ee ?roju enta (?:kharchu chesanu|kattanu)|ee ?roju total)$`, 'total paid today'],
  [`^(?:कल कितना खर्च किया|kal kitna kharch kiya|నిన్న ఎంత ఖర్చు చేశాను|ninna entha kharchu chesanu)$`, 'how much did I spend yesterday'],
  [`^(?:इस हफ्ते|इस सप्ताह|is hafte|ఈ వారం|ee vaaram) (?:कितना खर्च किया|kitna kharch kiya|ఎంత ఖర్చు చేశాను|entha kharchu chesanu|total)$`, 'how much did I spend this week'],
  [`^(?:इस महीने|is mahine|ఈ నెల|ee nela) (?:कितना खर्च किया|kitna kharch kiya|ఎంత ఖర్చు చేశాను|entha kharchu chesanu|total)$`, 'how much did I spend this month'],
  [`^(?:कुल भुगतान|कुल खर्च|మొత్తం చెల్లింపులు|kul bhugtan|mottam chellimpulu|payment summary)(?: (?:${showRegional}))?$`, 'payment summary'],
  [`^(?:cover|insurance|bima|beema|कवर|बीमा|కవర్|బీమా) (?:${showRegional}|${openRegional}|check (?:${performRegional}))$`, 'check cover'],
  [`^(?:bima kitna bacha hai|beema entha migilindi|bima enta migilindi)$`, 'check cover'],
  [`^(?:bima rashi|beema mottam|total insurance)(?: is| hai| set)? (.+)$`, 'total insurance $1'],
  [`^(?:claimed amount|claim amount|dawa rashi|claim mottam) (.+)$`, 'amount claimed $1'],
  [`^(?:insurance claim|bima claim|beema claim) (.+) (?:record|add) (?:${performRegional})$`, 'record insurance claim $1'],
  [`^(?:scheme|schemes|yojana|pathakalu) (?:${showRegional}|${openRegional})$`, 'read schemes'],
  [`^(pm[ -]?jay|(?:ayushman )?vay vandana) (?:ke baare mein |gurinchi )?(?:${showRegional}|cheppandi)$`, 'read $1'],
  [`^(?:counter(?: card)?|discharge(?: card)?|final bill|chivari bill|काउंटर कार्ड|डिस्चार्ज कार्ड|కౌంటర్ కార్డ్|డిశ్చార్జ్ కార్డ్) (?:${showRegional}|${openRegional}|check (?:${performRegional}))$`, 'open counter card'],
  [`^(?:antim bill|aakhri bill|chivari bill) (.+)$`, 'final bill $1'],
  [`^(?:hospital ki katauti|katauti|aasupatri tagginchina mottam) (.+)$`, 'advance deducted $1'],
  [`^(?:final bill|discharge bill|bill|अंतिम बिल|बिल|చివరి బిల్లు|బిల్లు) (?:scan|स्कैन|స్కాన్) (?:${performRegional})$`, 'scan final bill'],
  [`^(?:billing contacts|escalation contacts|संपर्क|సంప్రదింపు వివరాలు) (?:${showRegional})$`, 'read escalation contacts'],
  [`^(?:discharge summary )?whatsapp (?:par|pe|lo) (?:bhejo|bhejiye|bhejen|pampu|pampandi|share (?:${performRegional}))$`, 'share to whatsapp'],
  [`^(?:care(?: and meds)?|dekhbhaal|samrakshana|medicines|dawai|mandulu) (?:${showRegional}|${openRegional})$`, 'open care'],
  [`^(?:doctor(?: ke nirdesh| suchanalu| note)|doctor instructions)(?: (?:padho|padhiye|padhen|chadavandi|chaduvu|${showRegional}))?$`, 'read doctor instructions'],
  [`^(?:doctor(?: ke nirdesh| suchanalu| note)|doctor instructions) (?:clear (?:${performRegional})|${removeRegional})$`, 'clear doctor note'],
  [`^(?:डॉक्टर के निर्देश|డాక్టర్ సూచనలు|doctor note|doctor ke nirdesh|doctor suchanalu) (?:लिखो|सहेजो|सेव करो|రాయి|రాయండి|సేవ్ చేయి|సేవ్ చేయండి|likho|raayandi|save (?:${performRegional}))[:\\s]+(.+)$`, 'doctor said $1'],
  [`^(?:doctor ne kaha|doctor chepparu|doctor suchanalu)[:\\s]+(.+)$`, 'doctor said $1'],
  [`^(?:hospital ka naam|aspataal ka naam|aasupatri peru|hospital peru) (.+)$`, 'hospital name $1'],
  [`^doctor (?:ka naam|peru) (.+)$`, 'doctor name $1'],
  [`^(?:pichli jaanch|last checkup|chivari checkup) (.+)$`, 'last checkup $1'],
  [`^(?:care profile|देखभाल प्रोफ़ाइल|సంరక్షణ వివరాలు) (?:save (?:${performRegional})|सहेजो|सहेजें|సేవ్ చేయి|సేవ్ చేయండి)$`, 'save care profile'],
  [`^(?:mandulu|medicines|dawai) (?:chadavandi|chaduvu|padho|padhiye|padhen)$`, 'read medicines'],
  [`^${medicineLabel} (?:jodo|jodiye|jodinch(?:u|andi)|जोड़ो|జోడించు|add (?:${performRegional})) (.+)$`, 'add medicine $1'],
  [`^${medicineLabel} (.+?) (?:${removeRegional}|delete (?:${performRegional}))$`, 'delete medicine $1'],
  [`^(.+?) ${medicineLabel} (?:${removeRegional}|delete (?:${performRegional}))$`, 'delete medicine $1'],
  [`^${medicineLabel} (.+?) (?:बदलो|సవరించు|badlo|marchandi|edit (?:${performRegional}))(?: (.+))?$`, 'edit medicine $1 $2'],
  [`^(?:(?:meri|mera|naa) )?(.*(?:report|prescription|slip|scan)) (?:samjhao|samjhaiye|vivarinch(?:u|andi))$`, 'explain $1'],
  [`^(?:(?:meri|mera|naa) )?(.*(?:report|prescription|slip|scan)) (?:${showRegional}|${openRegional})$`, 'show $1'],
  [`^((?:lab |blood )?report|prescription|रिपोर्ट|पर्ची|రిపోర్ట్|నివేదిక|ప్రిస్క్రిప్షన్) (?:scan|स्कैन|స్కాన్) (?:${performRegional})(?: (.+))?$`, 'scan $1 $2'],
  [`^((?:lab )?report|prescription|रिपोर्ट|पर्ची|రిపోర్ట్|నివేదిక|ప్రిస్క్రిప్షన్) (?:${removeRegional}|delete (?:${performRegional}))$`, 'delete $1'],
  [`^(?:receipt|raseed|rasidu)(?: (.+?))? (?:${showRegional}|${openRegional})$`, 'show receipt $1'],
  [`^(?:camera|kaimara) (?:${openRegional}|open (?:${performRegional}))$`, 'open camera'],
  [`^(?:photo (?:lo|lijiye|teeyi|teeyandi|tiyandi)|capture (?:${performRegional}))$`, 'take photo'],
  [`^(?:photo (?:save|upload)|upload) (?:${performRegional})$`, 'save photo'],
  [`^(?:naya|nayaa|kotha|kottha|kotta) case (?:banao|banaye[n]?|banaiye|create (?:${performRegional}))(?: (.+))?$`, 'new case named $1'],
  [`^(.+) case (?:${openRegional}|switch (?:${performRegional}))$`, 'switch to $1'],
  [`^case (.+) (?:${openRegional}|switch (?:${performRegional}))$`, 'switch to $1'],
  [`^(?:is |ee )?case (?:ka naam badlo|peru marchandi|rename (?:${performRegional}))(?: (.+))?$`, 'rename case $1'],
  [`^sample (?:stay|case) load (?:${performRegional})$`, 'load sample stay'],
  [`^(?:case|stay)(?: (.+?))? (?:delete (?:${performRegional})|${removeRegional})$`, 'delete case $1'],
].map(([pattern, command]) => [new RegExp(pattern, 'iu'), command])

function normalizeCommand(text) {
  for (const [pattern, command] of regionalCommands) {
    if (!pattern.test(text)) continue
    const rewritten = text.replace(pattern, command).trim()
    return rewritten === 'new case named' ? 'new case' : rewritten
  }
  return text
}

export function speechAction(raw, { camera = null, pending = false, editingPayment = false, deletion = null, receiptAssignment = false, careCapture = false } = {}) {
  const text = normalizeCommand(raw.normalize('NFC').trim().replace(/[.!?।,;]+$/u, '')
    .replace(/^(?:(?:hey|hi|okay|ok)[ ,]+care\s*tally|हे केयर टैली|హే కేర్ ట్యాలీ)[\s,!.:–-]*/iu, '').trim()
    .replace(/^(?:hey|please)[\s,]+/iu, '').trim())
  if (/^(?:stop listening|(?:stop|pause) (?:the )?assistant|सुनना बंद करें|వినడం ఆపండి)$/iu.test(text)) return { action: 'stop' }
  if (camera) return cameraAction(text, camera) ?? (/^(?:choose|pick|select) (?:a |the )?(?:photo|image|file)$/iu.test(text) ? { action: 'choosePhoto' } : null)
  if (receiptAssignment) {
    if (close.test(text) || isNegativeReply(text)) return { action: 'close' }
    if (cameraAction(text, 'preview')?.action === 'retake') return { action: 'retake' }
    const number = spokenAmount(text.replace(/^(?:(?:assign|attach|save)(?: (?:it|this|the photo))? to |choose |select )/iu, '').replace(paymentNumberLabel, '').replace(/^number\s+/iu, ''))
    return Number.isInteger(number) && number > 0 ? { action: 'assignReceipt', number } : null
  }
  if (deletion && (isNegativeReply(text) || close.test(text))) return { action: 'rejectDeletion' }
  if (deletion === 'confirm') {
    return isExplicitYesReply(text) ? { action: 'confirmDeletion' } : null
  }
  if (deletion === 'choose') {
    const number = spokenAmount(text.replace(/^delete\s+/iu, '').replace(paymentNumberLabel, ''))
    return Number.isInteger(number) && number > 0 ? { action: 'chooseDeletion', number } : null
  }
  if (!text) return { action: 'help' }
  if (pending && confirmationReply(text, 'value') === 'confirmValue') return { action: 'confirm' }
  if (pending && isNegativeReply(text)) return { action: 'cancel' }
  if (editingPayment && isSkipReply(text)) return { action: 'skip' }
  if (close.test(text)) return { action: 'close' }
  if (editingPayment) {
    if (/^(?:review (?:the )?payment|review|preview payment)$/iu.test(text)) return { action: 'confirm' }
    if (/^(?:open|show|hide|toggle) (?:the )?(?:amount )?keypad$/iu.test(text)) {
      return { action: 'paymentKeypad', visible: !/^hide/iu.test(text) }
    }
    const edit = paymentFieldEdit(text)
    if (edit) return edit
  }
  const workflow = workflowAction(text)
  if (workflow) return workflow
  if (/^(?:add (?:a )?payment|open (?:the )?payment form|भुगतान जोड़ें|చెల్లింపు జోడించండి)$/iu.test(text)) return { action: 'addPayment' }
  const draftType = text.match(new RegExp(`^(?:set|choose|select) (?:document )?type(?: to)? ${careDocumentKind}$`, 'iu'))
  if (draftType) return { action: 'setDocumentType', type: prescriptionKind.test(draftType[1]) ? 'prescription' : 'labReport' }
  const scan = text.match(careCaptureDocument)
  if (scan) return { action: 'captureCareDocument', type: prescriptionKind.test(scan[1]) ? 'prescription' : 'labReport',
    ...(scan[2] && { title: careName(scan[2]) }) }
  if (careCapture) {
    if (/^(?:open (?:the )?camera|capture|कैमरा खोलें|कैप्चर|फ़ोटो लें|కెమెరా తెరవండి|ఫోటో తీయండి|క్యాప్చర్)$/iu.test(text)) return { action: 'captureCareDocument' }
  }
  const careEdit = careEdits(text)
  if (careEdit) return careEdit
  const document = text.match(viewCareDocument)
  if (document && (document[1] || document[4])) return { action: /^(?:explain|read|समझाएँ|समझाएं|समझाओ|వివరించండి|వివరించు)$/iu.test(document[1] ?? document[4]) ? 'explainDocument' : 'showDocument',
    documentQuery: [document[2], document[3]].filter(Boolean).join(' '), documentName: document[2],
    documentType: prescriptionKind.test(document[3]) ? 'prescription' : 'labReport' }
  if (/^(?:undo(?: (?:the )?(?:last )?payment)?|पिछला भुगतान वापस लें|भुगतान वापस लें|చివరి చెల్లింపును రద్దు చేయండి|చెల్లింపు రద్దు చేయండి)$/iu.test(text)) return { action: 'undoPayment' }
  if (/^(?:edit (?:the )?payment|भुगतान (?:बदलें|संपादित करें)|చెల్లింపు సవరించండి)$/iu.test(text)) return { action: 'editPayment' }
  if (/^(?:delete (?:the )?last payment|(?:पिछला|आखिरी) भुगतान (?:मिटाएँ|हटाएँ)|చివరి చెల్లింపు తొలగించండి)$/iu.test(text)) return { action: 'deleteLastPayment' }
  const deletionNumber = text.match(/^delete payment (.+)$/iu)
    ?? text.match(/^(?:भुगतान|చెల్లింపు)\s+(.+?)\s+(?:मिटाएँ|हटाएँ|తొలగించండి)$/iu)
  if (deletionNumber) {
    const query = deletionNumber[1].replace(/^number\s+/iu, '')
    const number = spokenAmount(query)
    return Number.isInteger(number) && number > 0 ? { action: 'deletePayment', number }
      : { action: 'deletePayment', recipient: query.replace(/^(?:to|for|at)\s+/iu, '') }
  }
  const deletionAmount = text.match(/^delete\s+(?:the\s+)?(.+?)(?:\s+payment)?$/iu)
  if (deletionAmount) {
    const amount = spokenAmount(deletionAmount[1])
    if (amount > 0) return { action: 'deletePayment', amount }
    if (/\s+payment$/iu.test(text)) return { action: 'deletePayment', recipient: deletionAmount[1] }
  }

  if (/^(?:(?:open|show|read) (?:government )?schemes|government schemes|सरकारी योजनाएँ|योजनाएं दिखाएं|योजनाएँ (?:दिखाएँ|खोलें|पढ़ें)|పథకాలు (?:చూపించండి|తెరవండి|చదవండి)|ప్రభుత్వ పథకాలు)$/iu.test(text)) return { action: 'schemes' }
  if (/^(?:(?:open |show )?payments|show (?:the )?ledger|भुगतान (?:दिखाएँ|खोलें)|बहीखाता दिखाएँ|చెల్లింపులు (?:చూపించండి|తెరవండి)|లెక్కలు చూపించండి)$/iu.test(text)) return { action: 'payments' }
  if (/^(?:(?:open |show )?cover\s*(?:&|and)\s*schemes|counter card|care(?:\s*(?:&|and)\s*meds)?)$/iu.test(text)) {
    return { action: 'navigateTab', tab: /^counter/iu.test(text) ? 'counter' : /^care/iu.test(text) ? 'care' : 'cover' }
  }
  if (/^(?:open (?:the )?(?:counter card|discharge)|show (?:the )?counter card|discharge check|check discharge|काउंटर कार्ड (?:दिखाएँ|खोलें)|डिस्चार्ज (?:जाँच|चेक|खोलें)|కౌంటర్ కార్డ్ (?:చూపించండి|తెరవండి)|డిశ్చార్జ్ (?:తనిఖీ|తెరవండి))$/iu.test(text)) return { action: 'counter' }
  if (/^(?:how much (?:money )?do i have in (?:my )?insurance|check (?:my )?cover|remaining cover|cover|open (?:cover|insurance)|(?:कवर|बीमा) (?:देखें|खोलें)|बीमा कितना बचा है|(?:కవర్|బీమా) (?:చూడండి|తెరవండి)|బీమా ఎంత మిగిలింది)$/iu.test(text)) return { action: 'cover' }
  if (careNavigation.test(text)) return { action: 'care' }
  const profileText = text.replace(/^(?:(?:set|change|update)\s+(?:(?:my|the)\s+)?|my\s+)/iu, '')
  const doctor = profileText.match(doctorLabel)
  if (doctor) return { action: 'careProfile', field: 'doctorName', value: careName(doctor[1]) }
  const hospital = profileText.match(hospitalLabel)
  if (hospital) return { action: 'careProfile', field: 'hospitalName', value: careName(hospital[1]) }
  const specialist = profileText.match(specialistLabel)
  if (specialist) return { action: 'careProfile', field: 'specialist', value: careName(specialist[1]) }
  const lastCheckup = profileText.match(lastCheckupLabel)
  if (lastCheckup) return { action: 'careProfile', field: 'lastCheckup', value: careName(lastCheckup[1]) }
  const medicine = text.match(medicineCommand)
  if (medicine) {
    const instruction = medicine[4] ?? ''
    const duration = instruction.match(/(?:^|\s+)(?:for\s+)?(\S+)\s+(?:days?|दिन|రోజులు)(?:\s+तक)?$/iu)
    const values = prepareMedicine({
      name: medicine[1], tabletsTotal: spokenAmount(medicine[2]), perDay: spokenAmount(medicine[3]),
      durationDays: duration ? spokenAmount(duration[1]) ?? 'invalid' : null,
      dosage: duration ? instruction.slice(0, duration.index) : instruction,
    })
    return values ? { action: 'addMedicine', medicine: values } : null
  }
  const summary = Object.keys(summaryCommands).find((key) => summaryCommands[key].test(text))
  if (summary) return { action: 'paymentSummary', period: summary }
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

  const coverPair = text.match(/^(?:my )?insurance cover(?: is)?\s+(.+?)\s+and\s+(.+?)\s+(?:is\s+)?(?:already\s+)?claimed$/iu)
  if (coverPair) {
    const insured = spokenAmount(coverPair[1])
    const claimed = spokenAmount(coverPair[2])
    if (insured !== null && claimed !== null) return { action: 'insurance', insured, claimed }
  }
  for (const [field, pattern] of fields) {
    const match = text.match(pattern)
    if (!match) continue
    const amount = spokenAmount(match[1])
    return amount === null ? null : { action: 'set', field, amount }
  }

  // A save request bundled with a new payment is part of the draft, not a reply to its readback.
  let payment = text.replace(/(?:[,;]\s*|\s+and\s+|\s+और\s+|\s+మరియు\s+)(?:save(?: it)?|confirm|सहेजें|पुष्टि करें|సేవ్ చేయండి|నిర్ధారించండి)$/iu, '')
    .replace(/^(?:log|record)\s+/iu, '')
  const hinglish = payment.match(/^(?:(?:maine|मैंने|nenu|నేను)\s+)?(?:(kal|aaj|कल|आज|ninna|నిన్న)\s+)?(.+?)(?:\s+(?:ko|को|ki|ku|కి|కు)|కి|కు)\s+(?:diya|diye|chukaya|दिया|दिए|चुकाए|kattanu|kattam|ichanu|icchanu|chellinchanu|కట్టాను|ఇచ్చాను|చెల్లించాను)$/iu)
  if (hinglish) {
    const words = hinglish[2].split(/\s+/u)
    for (let split = words.length - 1; split > 0; split -= 1) {
      const amount = spokenAmount(words.slice(0, split).join(' '))
      if (!(amount > 0)) continue
      const recipient = careName(words.slice(split).join(' '))
      return { action: 'payment', amount, receipt: '', recipient, category: detectCategory(recipient),
        ...(/^(?:kal|कल|ninna|నిన్న)$/iu.test(hinglish[1] ?? '') && { dayOffset: -1 }) }
    }
  }
  const tenglish = payment.match(/^(?:nenu\s+)?(.+?)(?:\s+(?:ki|ku)|కి|కు)\s+(.+?)\s+(?:kattanu|kattam|ichanu|icchanu|chellinchanu|కట్టాను|ఇచ్చాను|చెల్లించాను)$/iu)
  if (tenglish) {
    const amount = spokenAmount(tenglish[2])
    const recipient = careName(tenglish[1])
    if (amount > 0) return { action: 'payment', amount, receipt: '', recipient, category: detectCategory(recipient) }
  }
  const source = payment.match(fundingSuffix)
  const beforeSource = source && payment.slice(0, source.index).replace(/[,;]\s*$/u, '')
  const funding = source && (source.groups.prefix || source.groups.postposition || receiptLabel.test(beforeSource) || personLabel.test(beforeSource)
    || !/\s(?:to|at)\s+/iu.test(beforeSource) || /\s(?:pharmacy|billing|diagnostics|cash counter)$/iu.test(beforeSource))
    ? ['own', 'insurance', 'scheme'].find((key) => source.groups[key]) : undefined
  if (funding) payment = beforeSource
  const receipt = payment.match(receiptLabel)
  if (receipt) payment = payment.slice(0, receipt.index).replace(/[,;]\s*$/u, '')
  payment = payment.replace(/^(?:(?:i|we|मैंने|हमने|maine|నేను|మేము|nenu)\s+)?(?:paid|pay|payment of|advance(?: of)?|भुगतान|अग्रिम|చెల్లింపు)\s+|^(?:मैंने|हमने|maine|నేను|మేము|nenu)\s+/iu, '')
    .replace(/\s+(?:paid|diye|diya|chukaya|दिए|दिया|चुकाए|का भुगतान किया|kattanu|kattam|ichanu|icchanu|chellinchanu|చెల్లించాను|చెల్లించాం|కట్టాను|ఇచ్చాను)$/iu, '')
  const person = payment.match(personLabel)
  const hasPerson = person && (!/^for\s+/iu.test(person[0].trim()) || !detectCategory(person[1]))
  const name = hasPerson ? paymentPerson(person[1]) : undefined
  if (hasPerson) payment = payment.slice(0, person.index)
  const category = detectCategory(payment)
  const venue = payment.match(/\s+at(?: the)?\s+(.+)$/iu)
  const localVenue = payment.match(/^(.+?)\s+में\s+(.+)$/u)
    ?? payment.match(/^(.+?(?:ఆసుపత్రి|క్లినిక్|డయాగ్నస్టిక్స్))లో\s+(.+)$/u)
  const venueName = venue?.[1] ?? localVenue?.[1] ?? ''
  const hospitalName = genericDestination.test(venueName) ? '' : careName(venueName)
  if (hospitalName) payment = venue ? payment.slice(0, venue.index) : localVenue[2]
  const destination = payment.match(/\s+(?:to|at(?: the)?)\s+(.+)$/iu)
  const nativeDestination = payment.match(/^(.+?)(?:\s+को|కు|కి)\s+(.+)$/u)
  const amountText = destination ? payment.slice(0, destination.index) : nativeDestination?.[2] ?? payment
  const cleanAmount = amountText.replace(/\s+(?:advance(?: payment)?|अग्रिम|అడ్వాన్స్)$/iu, '')
  const amount = spokenAmount(cleanAmount) ?? (category && spokenAmount(stripCategoryTerms(cleanAmount)
    .replace(/^(?:(?:for|a|an|the|visit|fee|consultation|payment|of|bill)\s+|[:=,–]\s*)+/iu, '')
    .replace(/(?:\s+(?:for|a|an|the|visit|fee|consultation|payment|bill)|\s*[,:=–])+$/iu, '')))
  if (!(amount > 0)) return null
  const recipient = paymentPerson(destination?.[1] ?? nativeDestination?.[1] ?? '')
  return { action: 'payment', amount, receipt: receipt ? receiptReference(receipt[1]) : '',
    ...(recipient && { recipient }), ...(hospitalName && { hospitalName }), ...(hasPerson && { name }),
    ...(funding && { funding }), ...(category && { category }) }
}
