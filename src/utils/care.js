import { normalizeDigits } from './reconcile'

const dayMs = 86_400_000
export const indiaOffset = (5 * 60 + 30) * 60_000

export const sampleCareProfile = {
  hospitalName: 'City General Hospital',
  doctorName: 'Dr. Ananya Sharma',
}

export function latestHospital(stay) {
  return stay.entries.findLast(({ hospitalName }) => hospitalName)?.hospitalName
    ?? stay.careProfiles?.findLast(({ hospitalName }) => hospitalName)?.hospitalName ?? stay.careProfile?.hospitalName ?? ''
}

export const careName = (value) => String(value ?? '').trim().slice(0, 120)

export const careSpecialties = {
  general: ['specialistGeneral', /^(?:general|general medicine|सामान्य|सामान्य चिकित्सा|జనరల్|సాధారణ వైద్యం)$/iu],
  ortho: ['specialistOrtho', /^(?:bone|ortho|orthop(?:a)?edics?|bone\s*\/\s*ortho|हड्डी(?:\s*\/\s*ऑर्थो)?|ऑर्थो|ఎముకలు(?:\s*\/\s*ఆర్థో)?|ఆర్థో)$/iu],
  dermatology: ['specialistDermatology', /^(?:hair|skin|dermatology|hair\s*\/\s*dermatology|बाल(?:\s*\/\s*त्वचा रोग)?|त्वचा(?: रोग)?|జుట్టు(?:\s*\/\s*చర్మ వైద్యం)?|చర్మ వైద్యం)$/iu],
  cardiology: ['specialistCardiology', /^(?:cardiology|heart|हृदय रोग|कार्डियोलॉजी|గుండె వైద్యం|కార్డియాలజీ)$/iu],
}

export function careSpecialty(value) {
  const text = careName(value).normalize('NFC')
  return Object.keys(careSpecialties).find((id) => id === text || careSpecialties[id][1].test(text)) ?? text
}

const checkupMonths = [
  ['jan', 'january', 'जनवरी', 'జనవరి'], ['feb', 'february', 'फ़रवरी', 'फरवरी', 'ఫిబ్రవరి'],
  ['mar', 'march', 'मार्च', 'మార్చి'], ['apr', 'april', 'अप्रैल', 'ఏప్రిల్'],
  ['may', 'मई', 'మే'], ['jun', 'june', 'जून', 'జూన్'], ['jul', 'july', 'जुलाई', 'జూలై'],
  ['aug', 'august', 'अगस्त', 'ఆగస్టు'], ['sep', 'sept', 'september', 'सितंबर', 'सितम्बर', 'సెప్టెంబర్'],
  ['oct', 'october', 'अक्टूबर', 'అక్టోబర్'], ['nov', 'november', 'नवंबर', 'नवम्बर', 'నవంబర్'],
  ['dec', 'december', 'दिसंबर', 'दिसम्बर', 'డిసెంబర్'],
]

export function careCheckupDate(value, now = new Date()) {
  const text = normalizeDigits(careName(value)).toLowerCase()
  if (/^(?:today|आज|ఈరోజు|ఈ రోజు|నేడు)$/u.test(text)) return new Date(+now + indiaOffset).toISOString().slice(0, 10)
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/u)
  const dmy = text.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s./-]+([^\s.,/-]+)[\s./,-]+(\d{4})$/u)
  if (!iso && !dmy) return ''
  const year = iso?.[1] ?? dmy[3]
  const month = iso?.[2] ?? (/^\d+$/u.test(dmy[2]) ? dmy[2] : checkupMonths.findIndex((names) => names.includes(dmy[2])) + 1)
  const day = iso?.[3] ?? dmy[1]
  const date = `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`
  const time = Date.parse(date)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? date : ''
}

export function careProfileFields(values = {}) {
  values ??= {}
  return { hospitalName: careName(values.hospitalName), doctorName: careName(values.doctorName),
    specialist: careSpecialty(values.specialist), lastCheckup: careCheckupDate(values.lastCheckup) }
}

export function prepareMedicine(values) {
  const name = careName(values.name)
  const dosage = careName(values.dosage)
  const tabletsTotal = Number(normalizeDigits(String(values.tabletsTotal)))
  const perDay = Number(normalizeDigits(String(values.perDay)))
  const duration = String(values.durationDays ?? '').trim()
  const durationDays = duration ? Number(normalizeDigits(duration)) : null
  if (!name || !Number.isInteger(tabletsTotal) || tabletsTotal <= 0 || tabletsTotal > 100_000
    || !Number.isFinite(perDay) || perDay < 0.01 || perDay > 100
    || (durationDays !== null && (!Number.isInteger(durationDays) || durationDays <= 0 || durationDays > 10_000))) return null
  return { name, dosage, tabletsTotal, perDay, durationDays }
}

export function medicineRunway(medicine, now = new Date()) {
  const localDay = (time) => Math.floor((time + indiaOffset) / dayMs)
  const elapsed = Math.max(0, localDay(+now) - localDay(Date.parse(medicine.startedAt)))
  const stockDays = Math.max(0, Math.floor(medicine.tabletsTotal / medicine.perDay + 1e-9) - elapsed)
  const courseDays = medicine.durationDays == null ? Infinity : Math.max(0, medicine.durationDays - elapsed)
  return {
    days: Math.min(stockDays, courseDays),
    courseComplete: courseDays === 0,
    refill: stockDays <= 3 && stockDays < courseDays,
  }
}

export function tabletsRemaining(medicine, now = new Date()) {
  const localDay = (time) => Math.floor((time + indiaOffset) / dayMs)
  const elapsed = Math.max(0, localDay(+now) - localDay(Date.parse(medicine.startedAt)))
  const days = Math.min(elapsed || 0, medicine.durationDays ?? Infinity)
  return Math.max(0, Number((medicine.tabletsTotal - days * medicine.perDay).toFixed(2)))
}

export function documentLines(text, type) {
  const lines = text.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean)
  const isKeyLine = type === 'prescription'
    ? /\p{N}\s*(?:mg|mcg|ml|tablets?\b|capsules?\b|गोली|మాత్ర)|\b(?:daily|before food|after food)\b|\p{N}\s*[-–]\s*\p{N}\s*[-–]\s*\p{N}|रोज़|खाने के|రోజూ|భోజనం/u
    : /\p{L}.*\p{N}|\b(?:result|reference range)\b|परिणाम|ఫలితం/u
  const matched = lines.filter((line) => isKeyLine.test(line.toLowerCase()))
  return { lines: (matched.length ? matched : lines).slice(0, 12), hasKeyLines: matched.length > 0 }
}
