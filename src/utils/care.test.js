import { expect, it } from 'vitest'
import { careCheckupDate, careSpecialty, documentLines, medicineRunway, prepareMedicine } from './care'
import { speechAction } from './speech'

it.each([
  ['add medicine Thyronorm 50mcg 30 tablets 1 daily', 'Thyronorm 50mcg'],
  ['दवा जोड़ें Telma 40 ३० गोलियाँ १ रोज़', 'Telma 40'],
  ['మందు జోడించండి Telma 40 ౩౦ మాత్రలు ౧ రోజూ', 'Telma 40'],
])('parses the local medicine command %s', (phrase, name) => {
  expect(speechAction(phrase)).toEqual({ action: 'addMedicine', medicine: { name, dosage: '', tabletsTotal: 30, perDay: 1, durationDays: null } })
})

it.each([
  ['save care profile', { action: 'saveCareProfile' }],
  ['देखभाल की जानकारी सहेजें', { action: 'saveCareProfile' }],
  ['సంరక్షణ వివరాలు సేవ్ చేయండి', { action: 'saveCareProfile' }],
  ['rename minoxidil to Minoxidil 5%', { action: 'renameMedicine', target: 'minoxidil', name: 'Minoxidil 5%' }],
  ['दवा का नाम बदलें Telma से Telma 40', { action: 'renameMedicine', target: 'Telma', name: 'Telma 40' }],
  ['మందు పేరు మార్చండి Telma గా Telma 40', { action: 'renameMedicine', target: 'Telma', name: 'Telma 40' }],
  ['delete medicine minoxidil', { action: 'deleteMedicine', target: 'minoxidil' }],
  ['दवा Telma हटाएँ', { action: 'deleteMedicine', target: 'Telma' }],
  ['మందు Telma తొలగించండి', { action: 'deleteMedicine', target: 'Telma' }],
  ['add prescription', { action: 'addCareDocument', type: 'prescription' }],
  ['upload prescription for Fever', { action: 'addCareDocument', type: 'prescription', title: 'Fever' }],
  ['पर्ची जोड़ें', { action: 'addCareDocument', type: 'prescription' }],
  ['ల్యాబ్ రిపోర్ట్ జోడించండి', { action: 'addCareDocument', type: 'labReport' }],
  ['label prescription Skin Care', { action: 'labelCareDocument', type: 'prescription', title: 'Skin Care' }],
  ['rename prescription to Blood Report', { action: 'renameCareDocument', type: 'prescription', title: 'Blood Report' }],
  ['delete last report', { action: 'deleteCareDocument', type: 'labReport' }],
  ['आखिरी पर्ची हटाएँ', { action: 'deleteCareDocument', type: 'prescription' }],
  ['చివరి ల్యాబ్ రిపోర్ట్ తొలగించండి', { action: 'deleteCareDocument', type: 'labReport' }],
])('routes %s to the scoped Care action', (phrase, intent) => {
  expect(speechAction(phrase)).toEqual(intent)
})

it.each([
  ['paid 5000 at Apollo Hospital', 'Apollo Hospital', 5000],
  ['800 at Vijaya Diagnostics', 'Vijaya Diagnostics', 800],
  ['अपोलो अस्पताल में ५००० रुपये दिए', 'अपोलो अस्पताल', 5000],
  ['అపోలో ఆసుపత్రిలో ౫౦౦౦ రూపాయలు చెల్లించాను', 'అపోలో ఆసుపత్రి', 5000],
])('extracts the hospital without treating it as the payee in %s', (phrase, hospitalName, amount) => {
  expect(speechAction(phrase)).toMatchObject({ action: 'payment', amount, hospitalName })
  expect(speechAction(phrase).recipient).toBeUndefined()
})

it('keeps the hospital, category, patient, reference and funding from a combined command', () => {
  expect(speechAction('paid 2000 at Apollo pharmacy for Kiran receipt 7777 insurance')).toEqual({
    action: 'payment', amount: 2000, hospitalName: 'Apollo pharmacy', category: 'pharmacy', name: 'Kiran', receipt: '7777', funding: 'insurance',
  })
})

it('calculates full supply days at IST midnight and respects the planned course', () => {
  const medicine = { tabletsTotal: 8, perDay: 2, startedAt: '2026-11-30T09:00:00Z' }
  expect(medicineRunway(medicine, new Date('2026-11-30T18:29:59Z'))).toEqual({ days: 4, courseComplete: false, refill: false })
  expect(medicineRunway(medicine, new Date('2026-11-30T18:30:00Z'))).toEqual({ days: 3, courseComplete: false, refill: true })
  expect(medicineRunway({ ...medicine, durationDays: 1 }, new Date('2026-11-30T18:30:00Z')))
    .toEqual({ days: 0, courseComplete: true, refill: false })
  expect(prepareMedicine({ name: 'Example', tabletsTotal: 8, perDay: 0 })).toBeNull()
})

it('extracts likely instructions verbatim and keeps usable text when no key lines match', () => {
  expect(documentLines('City Clinic\nExample 25 mg 1-0-1 after food', 'prescription')).toEqual({
    lines: ['Example 25 mg 1-0-1 after food'], hasKeyLines: true,
  })
  expect(documentLines('Lab report\nRetest suggested', 'labReport')).toEqual({ lines: ['Lab report', 'Retest suggested'], hasKeyLines: false })
})

it('normalizes care dates using the Indian day boundary and rejects invalid dates', () => {
  const now = new Date('2026-11-29T18:30:00Z')
  expect(careCheckupDate('Today', now)).toBe('2026-11-30')
  expect(careCheckupDate('आज', now)).toBe('2026-11-30')
  expect(careCheckupDate('ఈ రోజు', now)).toBe('2026-11-30')
  expect(careCheckupDate('३० नवंबर २०२६')).toBe('2026-11-30')
  expect(careCheckupDate('౩౦ నవంబర్ ౨౦౨౬')).toBe('2026-11-30')
  expect(careCheckupDate('31 Nov 2026')).toBe('')
  expect(careSpecialty('bone')).toBe('ortho')
  expect(careSpecialty('बाल / त्वचा रोग')).toBe('dermatology')
})

it('parses the new care fields and keeps document capture contextual', () => {
  expect(speechAction('specialist hair')).toEqual({ action: 'careProfile', field: 'specialist', value: 'hair' })
  expect(speechAction('पिछली जाँच आज')).toEqual({ action: 'careProfile', field: 'lastCheckup', value: 'आज' })
  expect(speechAction('చివరి చెకప్ ఈ రోజు')).toEqual({ action: 'careProfile', field: 'lastCheckup', value: 'ఈ రోజు' })
  expect(speechAction('scan lab report for blood results', { careCapture: true }))
    .toEqual({ action: 'captureCareDocument', type: 'labReport', title: 'blood results' })
  expect(speechAction('scan lab report')).toEqual({ action: 'captureCareDocument', type: 'labReport' })
  expect(speechAction('open camera')).toEqual({ action: 'openCamera', receipt: '' })
})
