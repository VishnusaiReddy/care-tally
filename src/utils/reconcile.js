const SMALL = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15, पन्द्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19,
  इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25, छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29,
  पैंतीस: 35, पैंतालीस: 45, पचपन: 55, अट्ठावन: 58, पैंसठ: 65, पचहत्तर: 75, पचासी: 85, पचानवे: 95, डेढ़: 1.5, ढाई: 2.5,
  बीस: 20, तीस: 30, चालीस: 40, पचास: 50, साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90,
  సున్నా: 0, ఒక: 1, ఒకటి: 1, రెండు: 2, మూడు: 3, నాలుగు: 4, ఐదు: 5, ఆరు: 6, ఏడు: 7,
  ఎనిమిది: 8, తొమ్మిది: 9, పది: 10, ఇరవై: 20, ముప్పై: 30, నలభై: 40, యాభై: 50,
  పదకొండు: 11, పన్నెండు: 12, పదమూడు: 13, పద్నాలుగు: 14, పదిహేను: 15, పదహారు: 16,
  పదిహేడు: 17, పద్దెనిమిది: 18, పందొమ్మిది: 19, అరవై: 60, డెబ్బై: 70, ఎనభై: 80, తొంభై: 90, ఒకటిన్నర: 1.5,
}

const SCALES = {
  hundred: 100, सौ: 100, వంద: 100, వందల: 100,
  thousand: 1000, thousands: 1000, हजार: 1000, हज़ार: 1000, వేలు: 1000, వేల: 1000,
  lakh: 100000, lakhs: 100000, lac: 100000, lacs: 100000, लाख: 100000, లక్ష: 100000, లక్షలు: 100000, లక్షల: 100000,
  crore: 10000000, crores: 10000000, करोड़: 10000000, కోటి: 10000000, కోట్లు: 10000000,
}

const romanNumberWords = new Map(Object.entries({
  shunya: 'शून्य', ek: 'एक', do: 'दो', teen: 'तीन', char: 'चार', chaar: 'चार', panch: 'पाँच', paanch: 'पाँच',
  chhe: 'छह', chhah: 'छह', saat: 'सात', aath: 'आठ', nau: 'नौ', das: 'दस', bees: 'बीस',
  tees: 'तीस', chalis: 'चालीस', chaalis: 'चालीस', pachas: 'पचास', pachaas: 'पचास', pachis: 'पच्चीस', pachchis: 'पच्चीस',
  dedh: 'डेढ़', dhai: 'ढाई', sau: 'सौ', hazar: 'हज़ार', hazaar: 'हज़ार', hajaar: 'हज़ार', karod: 'करोड़',
  sunna: 'సున్నా', okati: 'ఒకటి', oka: 'ఒక', rendu: 'రెండు', moodu: 'మూడు', mudu: 'మూడు',
  nalugu: 'నాలుగు', naalugu: 'నాలుగు', aidu: 'ఐదు', aidhu: 'ఐదు', ayidu: 'ఐదు', aaru: 'ఆరు', aru: 'ఆరు',
  edu: 'ఏడు', yedu: 'ఏడు', enimidi: 'ఎనిమిది', tommidi: 'తొమ్మిది', padi: 'పది', iravai: 'ఇరవై',
  muppai: 'ముప్పై', nalabhai: 'నలభై', yabhai: 'యాభై', yaabhai: 'యాభై', vanda: 'వంద', vandala: 'వందల',
  veyyi: 'వేలు', veyi: 'వేలు', velu: 'వేలు', vela: 'వేల', veelu: 'వేలు',
  laksha: 'లక్ష', lakshalu: 'లక్షలు', lakshala: 'లక్షల', koti: 'కోటి', kotlu: 'కోట్లు',
}))

export const canonicalNumberWord = (word) => romanNumberWords.get(word) ?? word

const NUMERIC = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/
const MAX_AMOUNT = 999_999_999.99

export function normalizeDigits(value) {
  return value.normalize('NFC').replace(/[०-९౦-౯]/gu, (digit) => {
    const code = digit.charCodeAt(0)
    return String(code >= 0x0C66 ? code - 0x0C66 : code - 0x0966)
  })
}

export function parseIndianAmount(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= MAX_AMOUNT
      && Math.abs(value * 100 - Math.round(value * 100)) < 0.0001 ? value : null
  }
  if (typeof value !== 'string') return null

  const clean = normalizeDigits(value).toLowerCase().trim()
    .replace(/^(?:₹|rs\.?\s*|inr\s*)/u, '').replace(/\s*(?:rupees?|rupay[ea]?|rupey|ro{1,2}pa{1,2}yalu|रुपये|रुपए|రూపాయలు|రూ\.?)$/u, '').trim()
  if (NUMERIC.test(clean)) return parseIndianAmount(Number(clean.replaceAll(',', '')))
  if (!/^[\p{L}\p{M}\d\s,.-]+$/u.test(clean) || /^-|\s-\d/u.test(clean)) return null

  let total = 0
  let group = 0
  let lastScale = Infinity
  let previous = 'start'
  for (const word of clean.replace(/(?<=[\p{L}\p{M}])-(?=\p{L})/gu, ' ').split(/\s+/u)) {
    const token = canonicalNumberWord(word)
    if (['and', 'और', 'aur', 'మరియు', 'mariyu'].includes(token) && ['scale', 'hundred'].includes(previous)) continue
    const scale = Object.hasOwn(SCALES, token) ? SCALES[token] : undefined
    if (scale === 100) {
      if (previous === 'hundred' || group >= 100) return null
      group = (previous === 'start' || previous === 'scale' ? 1 : group) * scale
      previous = 'hundred'
    } else if (scale) {
      if (scale >= lastScale || previous === 'scale') return null
      total += (previous === 'start' ? 1 : group) * scale
      group = 0
      lastScale = scale
      previous = 'scale'
    } else {
      const numeric = NUMERIC.test(token)
      const amount = numeric ? Number(token.replaceAll(',', '')) : Object.hasOwn(SMALL, token) ? SMALL[token] : null
      if (amount === null) return null
      if (['value', 'tens'].includes(previous) && !(previous === 'tens' && !numeric && amount > 0 && amount < 10)) return null
      group += amount
      previous = !numeric && amount >= 20 && amount % 10 === 0 ? 'tens' : 'value'
    }
  }
  return parseIndianAmount(Math.round((total + group) * 100) / 100)
}

const paise = (value) => Math.round(value * 100)

export function requiresReceiptPhoto(amount) {
  return paise(amount) > 100_000
}

export function isUnverified(entry) {
  return requiresReceiptPhoto(entry.amount) && !entry.photo
}

export function sumAdvances(entries) {
  return entries.reduce((sum, entry) => sum + paise(entry.amount), 0) / 100
}

export function remainingCover(sumInsured, amountClaimed) {
  return (paise(sumInsured) - paise(amountClaimed)) / 100
}

export function reconcileDischarge(loggedAdvances, finalBill, hospitalDeducted) {
  const gap = (paise(loggedAdvances) - paise(hospitalDeducted)) / 100
  return {
    loggedAdvances,
    finalBill,
    hospitalDeducted,
    gap,
    billAfterDeductions: (paise(finalBill) - paise(hospitalDeducted)) / 100,
    hasDiscrepancy: gap !== 0,
    message: gap !== 0 ? 'Unverified discrepancy to confirm with the billing desk' : 'Logged advances match the hospital deduction',
  }
}
