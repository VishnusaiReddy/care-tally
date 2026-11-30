import { expect, it } from 'vitest'
import { findCareDocument, speechAction } from '../src/utils/speech'

it.each([
  ['Paid 5000 to Suresh', { action: 'payment', amount: 5000, recipient: 'Suresh' }],
  ['Maine kal 2500 pharmacy ko diya', { action: 'payment', amount: 2500, recipient: 'pharmacy', dayOffset: -1 }],
  ['मैंने कल २५०० फ़ार्मेसी को दिया', { action: 'payment', amount: 2500, recipient: 'फ़ार्मेसी', dayOffset: -1 }],
  ['Apollo lab ki 1200 kattanu', { action: 'payment', amount: 1200, recipient: 'Apollo lab' }],
  ['అపోలోకి ౧౨౦౦ కట్టాను', { action: 'payment', amount: 1200, recipient: 'అపోలో' }],
  ['aidhu velu kattanu', { action: 'payment', amount: 5000 }],
  ['nenu Apollo ki rendu vela aidhu vandala kattanu', { action: 'payment', amount: 2500, recipient: 'Apollo' }],
  ['paanch hazaar diye', { action: 'payment', amount: 5000 }],
  ['Maine kal dhai hazaar City Hospital ko diya', { action: 'payment', amount: 2500, recipient: 'City Hospital', dayOffset: -1 }],
  ['Payment add kijiye', { action: 'addPayment' }],
  ['chellimpulu chupinchandi', { action: 'payments' }],
  ['cover choodandi', { action: 'cover' }],
  ['beema mottam aidhu lakshalu', { action: 'set', field: 'insured', amount: 500000 }],
  ['बीमा कितना बचा है', { action: 'cover' }],
  ['బీమా ఎంత మిగిలింది', { action: 'cover' }],
  ['chivari bill yaabhai velu', { action: 'set', field: 'finalBill', amount: 50000 }],
  ['counter card kholo', { action: 'counter' }],
  ['bill scan cheyyandi', { action: 'scanDischarge' }],
  ['doctor note', { action: 'readDoctorNote' }],
  ['doctor chepparu: Bring the report on Friday', { action: 'saveDoctorNote', note: 'Bring the report on Friday' }],
  ['blood report chupinchu', { action: 'showDocument', documentQuery: 'blood report', documentType: 'labReport' }],
  ['खून की रिपोर्ट दिखाओ', { action: 'showDocument', documentType: 'labReport' }],
  ['బ్లడ్ రిపోర్ట్ చూపించు', { action: 'showDocument', documentType: 'labReport' }],
  ['Mother case kholo', { action: 'switchCase', caseQuery: 'Mother' }],
  ['kotha case create cheyandi Kiran', { action: 'newCase', name: 'Kiran' }],
  ['Hindi mein bolo', { action: 'switchLanguage', language: 'hi' }],
  ['Telugu lo maatlaadandi', { action: 'switchLanguage', language: 'te' }],
  ['Log 800 for medicines from insurance', { action: 'payment', amount: 800, category: 'pharmacy', funding: 'insurance' }],
  ['How much did I spend this week at Apollo?', { action: 'paymentSummary', period: 'paidThisWeek', paymentQuery: 'Apollo' }],
  ['How much did I spend on medicines this month?', { action: 'paymentSummary', period: 'paidThisMonth', paymentQuery: 'medicines' }],
  ['ఈ వారం నేను ఎంత ఖర్చు చేశాను?', { action: 'paymentSummary', period: 'paidThisWeek' }],
  ['आज मैंने कितना खर्च किया?', { action: 'paymentSummary', period: 'paidToday' }],
  ['Delete payment to Suresh', { action: 'deletePayment', recipient: 'Suresh' }],
  ['Edit payment 1 to 2500', { action: 'editPayment', paymentQuery: '1', amount: 2500 }],
  ['Show receipt 1', { action: 'showReceipt', paymentQuery: '1' }],
  ['Explain the pharmacy receipt', { action: 'explainReceipt', paymentQuery: 'pharmacy' }],
  ['My insurance cover is 5 lakh and 1 lakh is already claimed', { action: 'insurance', insured: 500000, claimed: 100000 }],
  ['Record a new insurance claim of 2500', { action: 'recordClaim', amount: 2500 }],
  ['Tell me about Ayushman Vay Vandana', { action: 'schemes', scheme: 'vay-vandana' }],
  ['Final bill is 58500 and hospital deducted 12000', { action: 'discharge', finalBill: 58500, deducted: 12000 }],
  ['Send discharge summary', { action: 'shareDischarge' }],
  ['బిల్లు స్కాన్ చేయండి', { action: 'scanDischarge' }],
  ['Doctor instructions: take Telma 40 after breakfast', { action: 'saveDoctorNote', note: 'take Telma 40 after breakfast' }],
  ['Doctor said rest for 5 days', { action: 'saveDoctorNote', note: 'rest for 5 days' }],
  ['Append to the doctor instructions: follow up on Friday', { action: 'appendDoctorNote', note: 'follow up on Friday' }],
  ['डॉक्टर ने कहा 5 दिन आराम करें', { action: 'saveDoctorNote', note: '5 दिन आराम करें' }],
  ['డాక్టర్ సూచనలు: ఐదు రోజులు విశ్రాంతి తీసుకోండి', { action: 'saveDoctorNote', note: 'ఐదు రోజులు విశ్రాంతి తీసుకోండి' }],
  ['Clear doctor note', { action: 'saveDoctorNote', note: '' }],
  ['How many tablets of Telma are left?', { action: 'readMedicines', target: 'Telma' }],
  ['Explain my hair prescription in simple language', { action: 'explainDocument', documentName: 'hair', documentType: 'prescription' }],
  ['Switch to Sample Stay', { action: 'switchCase', caseQuery: 'Sample Stay' }],
  ['Open Vishnu case', { action: 'switchCase', caseQuery: 'Vishnu' }],
  ['Create a new case for Mother', { action: 'newCase', name: 'Mother' }],
  ['Speak in Telugu', { action: 'switchLanguage', language: 'te' }],
  ['Hey give me my blood report', { action: 'showDocument', documentQuery: 'blood report', documentType: 'labReport' }],
  ['Show hair prescription', { action: 'showDocument', documentQuery: 'hair prescription', documentType: 'prescription' }],
  ['Explain my latest report', { action: 'explainDocument', documentQuery: 'latest report', documentType: 'labReport' }],
  ['Share to WhatsApp', { action: 'shareDischarge' }],
  ['Open final bill keypad', { action: 'openKeypad', field: 'finalBill' }],
])('routes “%s” with deterministic offline rules', (utterance, expected) => {
  expect(speechAction(utterance)).toMatchObject(expected)
})

it.each([
  ['हाँ', 'haan', 'confirm'], ['అవును', 'avunu', 'confirm'],
  ['नहीं', 'nahin', 'cancel'], ['వద్దు', 'vaddhu', 'cancel'],
  ['छोड़ो', 'chhodo', 'skip'], ['వదిలేయండి', 'vadileyyandi', 'skip'],
])('treats “%s” and “%s” as the same wizard reply', (nativeScript, romanized, action) => {
  const context = { pending: true, editingPayment: true }
  expect(speechAction(nativeScript, context)).toEqual({ action })
  expect(speechAction(romanized, context)).toEqual({ action })
})

it('prefers document title matches and limits recency and safe synonyms to the requested type', () => {
  const blood = { title: 'Blood count', type: 'labReport', time: '2026-11-26T08:50:00Z' }
  const hair = { title: 'Hair', type: 'prescription', time: '2026-11-29T08:50:00Z' }
  const latestReport = { title: 'Kidney panel', type: 'labReport', time: '2026-11-27T08:50:00Z' }
  const documents = [latestReport, hair, blood]
  expect(findCareDocument(documents, 'blood report')).toBe(blood)
  expect(findCareDocument(documents, 'खून की रिपोर्ट')).toBe(blood)
  expect(findCareDocument(documents, 'latest report')).toBe(latestReport)
  expect(findCareDocument(documents, 'new slip')).toBe(hair)
  expect(findCareDocument(documents, 'kidney')).toBe(latestReport)
  expect(findCareDocument(documents, 'heart prescription')).toBeUndefined()
})
