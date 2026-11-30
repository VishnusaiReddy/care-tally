import { describe, expect, it, vi } from 'vitest'
import { createVoiceLoop } from '../hooks/useVoiceAssistant'
import { answerPaymentField, fundingLabel, nextPaymentField, paymentDraft, preparePayment, suggestedPayee } from './payment'
import { isUnverified, parseIndianAmount, reconcileDischarge, remainingCover, requiresReceiptPhoto, sumAdvances } from './reconcile'
import { readDigits, safetyAlert, speechAction } from './speech'
import { findReceiptTarget, recordCoverClaim, stayName } from './stay'

it('uses a saved name for current, sample, and new stays while retaining legacy defaults', () => {
  const t = (key) => ({ stay: 'Stay', current: 'Current Stay', sampleStay: 'Sample Stay' })[key]
  expect(stayName({ kind: 'case', number: 2 }, t)).toBe('Stay 02')
  for (const kind of ['current', 'sample', 'case']) {
    expect(stayName({ kind, number: 2, name: 'Ward A' }, t)).toBe('Ward A')
  }
})

it('requires a payee and funding source when speech prefills only the amount', () => {
  const draft = paymentDraft(speechAction('Paid 5000'))
  expect(draft.amount).toBe('5000')
  expect(preparePayment(draft)).toBeNull()
  expect(preparePayment({ ...draft, recipient: 'cash counter' })).toBeNull()
  expect(preparePayment({ ...draft, funding: 'insurance' })).toBeNull()
  expect(preparePayment({ ...draft, recipient: ' cash counter ', name: ' Asha ', receipt: ' 0123 ', funding: 'own' }))
    .toEqual({ amount: 5000, recipient: 'cash counter', name: 'Asha', receipt: '0123', funding: 'own' })
})

it('keeps source labels distinct and leaves older entries explicitly unclassified', () => {
  expect(['own', 'insurance', 'scheme', undefined].map((source) => fundingLabel(source, (key) => key)))
    .toEqual(['fundingOwn', 'fundingInsurance', 'fundingScheme', 'fundingUnknown'])
})

it('fills the spoken payment fields in order and refuses to skip required details', () => {
  let draft = paymentDraft()
  expect(speechAction('Add a payment')).toEqual({ action: 'addPayment' })
  const answers = [
    ['amount', 'five thousand'], ['recipient', 'pharmacy'], ['name', 'Asha'],
    ['receipt', 'zero one two three'], ['funding', 'own money'],
  ]
  for (const [field, phrase] of answers) {
    expect(nextPaymentField(draft)).toBe(field)
    if (['recipient', 'funding'].includes(field)) {
      expect(answerPaymentField(draft, field, 'skip')).toBe(draft)
      expect(preparePayment(draft)).toBeNull()
    }
    draft = answerPaymentField(draft, field, phrase, speechAction(phrase))
  }
  expect(nextPaymentField(draft)).toBeNull()
  expect(preparePayment(draft)).toEqual({ amount: 5000, recipient: 'pharmacy', name: 'Asha', receipt: '0123', funding: 'own', category: 'pharmacy' })
})

it('accepts explicit skips for name and receipt and preserves fields already spoken', () => {
  let draft = paymentDraft(speechAction('Paid 3000 at billing'))
  expect(nextPaymentField(draft)).toBe('name')
  draft = answerPaymentField(draft, 'name', 'skip')
  draft = answerPaymentField(draft, 'receipt', 'skip')
  expect(nextPaymentField(draft)).toBe('funding')
  expect(answerPaymentField(draft, 'funding', 'cash')).toBe(draft)
  draft = answerPaymentField(draft, 'funding', 'scheme')
  expect(preparePayment(draft)).toEqual({ amount: 3000, recipient: 'billing', name: '', receipt: '', funding: 'scheme' })
})

it.each([
  ['recipient', 'Paid to: Cash counter', 'Cash counter'],
  ['name', 'Patient name Suresh', 'Suresh'],
  ['name', 'Nameeta', 'Nameeta'],
  ['receipt', 'Receipt number one two three', '123'],
  ['funding', 'Funding source own money', 'own'],
])('captures only the %s value from %s', (field, spoken, value) => {
  expect(answerPaymentField(paymentDraft(), field, spoken, speechAction(spoken))[field]).toBe(value)
})

it.each(['one two three', 'one to three'])('stores %s as 123 in a receipt and reads three individual digits', (phrase) => {
  const updated = answerPaymentField(paymentDraft(), 'receipt', phrase, speechAction(phrase))
  expect(updated.receipt).toBe('123')
  expect(readDigits(updated.receipt, 'en')).toBe('one two three')
  expect(speechAction('Paid 1500 receipt number ' + phrase)).toMatchObject({ amount: 1500, receipt: '123' })
})

it('keeps the receipt homophone out of amount and payee parsing', () => {
  expect(parseIndianAmount('one to three')).toBeNull()
  expect(speechAction('Paid 1500 to Suresh')).toMatchObject({ amount: 1500, recipient: 'Suresh' })
})

it.each([
  ['Paid 450 at the pharmacy', 450, 'pharmacy'],
  ['Paid 850 for a medicine refill', 850, 'pharmacy'],
  ['OPD 600', 600, 'opd'],
  ['Paid 750 to the doctor', 750, 'opd'],
  ['Paid 1200 for a lab test receipt LAB-01', 1200, 'lab'],
])('recognizes the amount and care category in "%s"', (input, amount, category) => {
  expect(speechAction(input)).toMatchObject({ action: 'payment', amount, category })
})

it.each([
  ['paid 5000rs', 5000], ['567 rs', 567], ['5000 rupees', 5000],
  ['मैंने ५००० रुपये दिए', 5000], ['నేను ౫౦౦౦ రూపాయలు చెల్లించాను', 5000],
])('parses a casual or amount-only payment “%s”', (phrase, amount) => {
  expect(speechAction(phrase)).toEqual({ action: 'payment', amount, receipt: '' })
})

it.each(['I', 'me', 'my', 'we', 'maine', 'nenu', 'मैंने', 'నేను'])('does not save %s as a patient or payee', (word) => {
  expect(speechAction(`paid 500 for ${word}`)).toMatchObject({ action: 'payment', amount: 500, name: '' })
  const draft = paymentDraft({ amount: 500, recipient: 'Billing', name: word, funding: 'own' })
  expect(preparePayment(draft).name).toBe('')
})

it.each([
  ['open cover', { action: 'cover' }], ['open discharge', { action: 'counter' }],
  ['भुगतान खोलें', { action: 'payments' }], ['డిశ్చార్జ్ తెరవండి', { action: 'counter' }],
  ['undo payment', { action: 'undoPayment' }], ['edit payment', { action: 'editPayment' }],
  ['delete last payment', { action: 'deleteLastPayment' }], ['भुगतान १ मिटाएँ', { action: 'deletePayment', number: 1 }],
  ['total insurance 5 lakhs', { action: 'set', field: 'insured', amount: 500000 }],
  ['sum insured 500000', { action: 'set', field: 'insured', amount: 500000 }],
  ['amount claimed 125000', { action: 'set', field: 'claimed', amount: 125000 }],
  ['final bill 58500', { action: 'set', field: 'finalBill', amount: 58500 }],
  ['deducted 12000', { action: 'set', field: 'deducted', amount: 12000 }],
  ['कुल बीमा राशि पाँच लाख', { action: 'set', field: 'insured', amount: 500000 }],
  ['మొత్తం బీమా ఐదు లక్షలు', { action: 'set', field: 'insured', amount: 500000 }],
  ['total paid today', { action: 'paymentSummary', period: 'paidToday' }],
  ['paid this week', { action: 'paymentSummary', period: 'paidThisWeek' }],
  ['paid this month', { action: 'paymentSummary', period: 'paidThisMonth' }],
  ['summary', { action: 'paymentSummary', period: 'paymentSummary' }],
  ['आज कुल भुगतान', { action: 'paymentSummary', period: 'paidToday' }],
  ['ఈ నెల చెల్లింపులు', { action: 'paymentSummary', period: 'paidThisMonth' }],
])('routes the local command “%s”', (phrase, action) => {
  expect(speechAction(phrase)).toEqual(action)
})
it.each([
  ['', ''], ['pharmacy', 'Pharmacy'], ['cash counter', 'Cash counter'],
  ['Billing', 'Billing'], ['Diagnostics', 'Diagnostics'], ['Suresh', 'Other'],
])('maps a spoken payee %s to the %s picker option', (source, option) => {
  expect(suggestedPayee(source, (key) => key)).toBe(option)
})

it('routes Yes as confirmation only while a complete payment review is pending', () => {
  const review = preparePayment(paymentDraft({ amount: 1500, recipient: 'Pharmacy', name: 'Suresh', receipt: '123', funding: 'own' }))
  expect(review).toMatchObject({ amount: 1500, name: 'Suresh', receipt: '123' })
  expect(speechAction('Yes', { pending: Boolean(review) })).toEqual({ action: 'confirm' })
  expect(speechAction('Yes', { pending: false })).toBeNull()
})

it.each([
  ['5000,', '5000'], ['5,000,', '5000'], ['5 thousand,', '5000'],
  ['five thousand,', '5000'], ['3000,', '3000'], ['three thousand', '3000'],
])('keeps the full value of %s in the guided amount field', (phrase, amount) => {
  const draft = answerPaymentField(paymentDraft(), 'amount', phrase, speechAction(phrase))
  expect(draft.amount).toBe(amount)
  expect(nextPaymentField(draft)).toBe('recipient')
})

describe('Indian amounts', () => {
  it.each([
    ['five thousand', 5000], ['one lakh twenty five thousand', 125000], ['2.5 lakh', 250000],
    ['₹1,25,000.50', 125000.5], ['₹0', 0], ['two lakh three thousand five hundred and fifty', 203550],
    ['१,२५,०००', 125000], ['पाँच हज़ार रुपये', 5000], ['ఐదు వేలు', 5000], ['౧౦౦౦', 1000],
  ])('parses %s', (input, expected) => expect(parseIndianAmount(input)).toBe(expected))

  it.each(['', '-1000', '₹1,2,3', '12 34', 'paid', 'infinity', '100.001', '12.000 lakh'])('rejects %s', (input) => {
    expect(parseIndianAmount(input)).toBeNull()
  })
})

describe('photo proof', () => {
  it('requires a photo only above ₹1,000, even when there is a receipt number', () => {
    expect(requiresReceiptPhoto(1000)).toBe(false)
    expect(isUnverified({ amount: 1000 })).toBe(false)
    expect(isUnverified({ amount: 1000.01, receipt: 'RC-123' })).toBe(true)
    expect(isUnverified({ amount: 5000, photo: 'data:image/jpeg;base64,receipt' })).toBe(false)
  })
})

describe('discharge reconciliation', () => {
  it('reports an unverified shortfall and keeps the bill calculation separate', () => {
    expect(reconcileDischarge(15000, 58500, 12000)).toEqual({
      loggedAdvances: 15000, finalBill: 58500, hospitalDeducted: 12000, gap: 3000,
      billAfterDeductions: 46500, hasDiscrepancy: true,
      message: 'Unverified discrepancy to confirm with the billing desk',
    })
  })

  it('preserves the sign when the hospital deducts more than was logged', () => {
    expect(reconcileDischarge(5000, 8000, 5500)).toMatchObject({ gap: -500, hasDiscrepancy: true })
  })

  it('compares and sums currency in paise', () => {
    const logged = sumAdvances([{ amount: 0.1 }, { amount: 0.2 }])
    expect(reconcileDischarge(logged, 0.5, 0.3)).toMatchObject({ gap: 0, hasDiscrepancy: false, billAfterDeductions: 0.2 })
    expect(remainingCover(0.3, 0.1)).toBe(0.2)
  })
})

describe('voice commands', () => {
  it('routes the explicit undo command for the most recent payment', () => {
    expect(speechAction('Undo last payment')).toEqual({ action: 'undoPayment' })
  })

  it('records a named cover claim and uses the amount used for the balance', () => {
    const { action, ...claim } = speechAction('claimed five lakh from Aarogyasri, used twenty thousand')
    expect(action).toBe('claim')
    expect(claim).toEqual({ insured: 500000, amount: 20000, source: 'Aarogyasri' })
    const updated = recordCoverClaim({ entries: [] }, claim)
    expect(updated).toMatchObject({ insured: '500000', claimed: '20000', claims: [claim], entries: [] })
    expect(remainingCover(parseIndianAmount(updated.insured), parseIndianAmount(updated.claimed))).toBe(480000)
    expect(speechAction('claimed five lakh from Aarogyasri, used unknown')).toBeNull()
  })

  it.each([
    ['5000', 5000], ['5,000', 5000], ['5 thousand', 5000], ['five thousand', 5000],
    ['3000', 3000], ['three thousand', 3000],
  ])('keeps the full value of %s in speech and typed amounts', (input, amount) => {
    expect(parseIndianAmount(input)).toBe(amount)
    expect(speechAction(`Paid ${input}`)).toMatchObject({ action: 'payment', amount })
    expect(speechAction(`Paid ${input},`)).toMatchObject({ action: 'payment', amount })
  })

  it.each([
    ['Hey Care Tally, open schemes', 'schemes'], ['show schemes', 'schemes'], ['government schemes', 'schemes'],
    ['सरकारी योजनाएँ', 'schemes'], ['పథకాలు చూపించండి', 'schemes'], ['open payments', 'payments'],
    ['show ledger', 'payments'], ['भुगतान दिखाएँ', 'payments'], ['లెక్కలు చూపించండి', 'payments'],
    ['open counter card', 'counter'], ['show counter card', 'counter'], ['discharge check', 'counter'],
    ['डिस्चार्ज जाँच', 'counter'], ['కౌంటర్ కార్డ్ చూపించండి', 'counter'],
    ['How much money do I have in insurance?', 'cover'], ['check cover', 'cover'], ['remaining cover', 'cover'],
    ['बीमा कितना बचा है', 'cover'], ['బీమా ఎంత మిగిలింది', 'cover'],
    ['stop listening', 'stop'], ['dismiss alert', 'close'],
  ])('routes “%s” to %s', (phrase, action) => {
    expect(speechAction(phrase)).toEqual({ action })
  })

  it.each([
    'set sum insured five lakh and claimed one lakh twenty five thousand',
    'बीमा राशि पाँच लाख और दावा राशि १,२५,०००',
    'బీమా మొత్తం ఐదు లక్షలు మరియు క్లెయిమ్ మొత్తం ౧,౨౫,౦౦౦',
  ])('extracts both cover amounts from “%s”', (phrase) => {
    const command = speechAction(phrase)
    expect(command).toEqual({ action: 'insurance', insured: 500000, claimed: 125000 })
    expect(remainingCover(command.insured, command.claimed)).toBe(375000)
  })

  it.each([
    'final bill fifty eight thousand five hundred and advance deducted twelve thousand',
    'अंतिम बिल ५८,५०० और अस्पताल की कटौती बारह हज़ार',
    'చివరి బిల్లు ౫౮,౫౦౦ మరియు ఆసుపత్రి తగ్గించిన అడ్వాన్సులు పన్నెండు వేలు',
  ])('extracts both discharge amounts from “%s”', (phrase) => {
    const command = speechAction(phrase)
    expect(command).toEqual({ action: 'discharge', finalBill: 58500, deducted: 12000 })
    expect(reconcileDischarge(15000, command.finalBill, command.deducted).gap).toBe(3000)
  })

  it('rejects a two-field command when either amount is invalid', () => {
    expect(speechAction('set sum insured 50000 and claimed unsure')).toBeNull()
    expect(speechAction('final bill 58000 and advance deducted -12000')).toBeNull()
  })

  it('stages “paid 5000 to Suresh and save it” for a separate voice confirmation', () => {
    expect(speechAction('paid 5000 to Suresh and save it')).toEqual({ action: 'payment', amount: 5000, receipt: '', recipient: 'Suresh' })
    expect(speechAction('save it')).toBeNull()
    for (const phrase of ['yes', 'save', 'save it', 'confirm', 'हाँ', 'అవును']) {
      expect(speechAction(phrase, { pending: true })).toEqual({ action: 'confirm' })
    }
    for (const phrase of ['no', 'cancel', 'नहीं', 'కాదు']) {
      expect(speechAction(phrase, { pending: true })).toEqual({ action: 'cancel' })
    }
  })

  it('separates a counter and receipt number from the amount and reads back individual digits', () => {
    expect(speechAction('Paid 15000 advance at counter 2 receipt zero one two three')).toEqual({
      action: 'payment', amount: 15000, receipt: '0123', recipient: 'counter 2',
    })
    expect(speechAction('Paid 15000 receipt one thousand two hundred thirty four')).toMatchObject({ receipt: '1234' })
    expect(readDigits(15000, 'en')).toBe('one five zero zero zero')
    expect(readDigits('०१२३', 'hi')).toBe('शून्य एक दो तीन')
    expect(readDigits('౦౧౨౩', 'te')).toBe('సున్నా ఒకటి రెండు మూడు')
  })

  it('preserves a spoken receipt reference without treating it as photo proof', () => {
    const payment = speechAction('Paid five thousand receipt CT-041')
    expect(payment).toEqual({ action: 'payment', amount: 5000, receipt: 'CT-041' })
    expect(isUnverified(payment)).toBe(true)
  })

  it('recognises an amount command in each supported language', () => {
    expect(speechAction('Final bill fifty eight thousand')).toMatchObject({ field: 'finalBill', amount: 58000 })
    expect(speechAction('पाँच हज़ार दिए')).toMatchObject({ action: 'payment', amount: 5000 })
    expect(speechAction('ఐదు వేలు చెల్లించాను')).toMatchObject({ action: 'payment', amount: 5000 })
  })

  it('routes distress and gives emergency symptoms priority', () => {
    expect(safetyAlert('I am having a panic attack')).toBe('distress')
    expect(safetyAlert('I feel in distress and have chest pain')).toBe('emergency')
    expect(safetyAlert('सांस लेने में दिक्कत')).toBe('emergency')
    expect(safetyAlert('అధిక రక్తస్రావం')).toBe('emergency')
    expect(safetyAlert('I paid five thousand')).toBeNull()
  })
})

describe('voice receipt camera', () => {
  it.each(['open camera', 'scan my receipt', 'take photo', 'कैमरा खोलें', 'కెమెరా తెరవండి'])('opens on “%s”', (phrase) => {
    expect(speechAction(phrase)).toEqual({ action: 'openCamera', receipt: '' })
  })

  it('routes capture, retake and upload according to the current camera phase', () => {
    expect(speechAction('capture', { camera: 'opening' })).toEqual({ action: 'cameraHint' })
    for (const phrase of ['capture', 'click', 'take photo', 'कैप्चर', 'క్యాప్చర్']) {
      expect(speechAction(phrase, { camera: 'live' })).toEqual({ action: 'capture' })
    }
    expect(speechAction('retake', { camera: 'preview' })).toEqual({ action: 'retake' })
    expect(speechAction('retake', { camera: 'unavailable' })).toEqual({ action: 'retake' })
    expect(speechAction('upload', { camera: 'live' })).toEqual({ action: 'cameraHint' })
    for (const phrase of ['upload', 'save photo', 'attach', 'अपलोड', 'అప్‌లోడ్']) {
      expect(speechAction(phrase, { camera: 'preview' })).toEqual({ action: 'upload' })
    }
    expect(speechAction('cancel', { camera: 'preview', pending: true })).toEqual({ action: 'close' })
  })

  it('targets the latest unverified slip or the explicitly selected receipt', () => {
    const entries = [
      { id: '1', amount: 1500, receipt: '001' }, { id: '2', amount: 5000, receipt: '002' },
      { id: '3', amount: 1000 }, { id: '4', amount: 6000, photo: 'data:image/jpeg;base64,verified' },
    ]
    const command = speechAction('scan my receipt for receipt zero zero one')
    expect(command).toEqual({ action: 'openCamera', receipt: '001' })
    expect(findReceiptTarget(entries)?.id).toBe('2')
    expect(findReceiptTarget(entries, command)?.id).toBe('1')
    expect(findReceiptTarget(entries, { id: '3' })).toBeUndefined()
    expect(findReceiptTarget(entries, { receipt: 'missing' })).toBeUndefined()
  })
})

describe('continuous Web Speech loop', () => {
  function voiceHarness() {
    const recognition = { start: vi.fn(), abort: vi.fn() }
    const synthesis = { speaking: false, pending: false, speak: vi.fn(), cancel: vi.fn(), getVoices: () => [] }
    const onStatus = vi.fn()
    const onTranscript = vi.fn()
    const onHeard = vi.fn()
    const loop = createVoiceLoop({ recognition, synthesis, onStatus, onTranscript, onHeard, makeUtterance: (text) => ({ text }) })
    const result = (text, isFinal) => Object.assign([{ transcript: text }], { isFinal })
    return { recognition, synthesis, onStatus, onTranscript, onHeard, loop, result }
  }

  it('streams interim words and never executes a final segment twice', () => {
    const { recognition, onTranscript, onHeard, loop, result } = voiceHarness()
    loop.setLanguage('hi-IN')
    loop.start()
    expect(recognition).toMatchObject({ continuous: true, interimResults: true, lang: 'hi-IN' })
    recognition.onresult({ results: [result('पाँच हज़ार', false)] })
    expect(onTranscript).toHaveBeenLastCalledWith({ text: 'पाँच हज़ार', interim: true })
    const paid = result('पाँच हज़ार दिए', true)
    recognition.onresult({ results: [paid] })
    recognition.onresult({ results: [paid, result('हाँ', false)] })
    expect(onTranscript).toHaveBeenLastCalledWith({ text: 'हाँ', interim: true })
    expect(onHeard.mock.calls.filter(([, final]) => final)).toEqual([['पाँच हज़ार दिए', true]])
    loop.dispose()
  })

  it.each(['onend', 'onerror'])('hard-mutes recognition until 600 ms after TTS %s', (event) => {
    vi.useFakeTimers()
    try {
      const { recognition, synthesis, onStatus, onTranscript, onHeard, loop, result } = voiceHarness()
      loop.start()
      recognition.onstart()
      let results = []
      const emit = (text, final = true) => {
        if (results.at(-1)?.isFinal === false) results.pop()
        results.push(result(text, final))
        recognition.onresult({ results })
      }
      emit('Old transcript', false)
      onHeard.mockClear()
      loop.speak('Hospital advance: ₹5,000')
      expect(onStatus).toHaveBeenLastCalledWith({ status: 'speaking', assistantActive: true })
      expect(recognition.abort).toHaveBeenCalledOnce()
      expect(recognition.abort.mock.invocationCallOrder[0]).toBeLessThan(synthesis.speak.mock.invocationCallOrder[0])
      expect(onTranscript).toHaveBeenLastCalledWith(null)
      const [utterance] = synthesis.speak.mock.calls[0]
      emit('No', false)
      recognition.onend()
      vi.advanceTimersByTime(1000)
      expect(recognition.start).toHaveBeenCalledOnce()
      utterance[event]()
      vi.advanceTimersByTime(599)
      emit('Open Care')
      expect(recognition.start).toHaveBeenCalledOnce()
      expect(onHeard).not.toHaveBeenCalled()
      expect(onTranscript).toHaveBeenLastCalledWith(null)
      vi.advanceTimersByTime(1)
      expect(recognition.start).toHaveBeenCalledTimes(2)
      results = []
      emit('hospital advance 5000')
      emit('advance 5000 now please', false)
      expect(onHeard).not.toHaveBeenCalled()
      expect(onTranscript).toHaveBeenLastCalledWith(null)
      emit('Open Care')
      expect(onHeard).toHaveBeenCalledExactlyOnceWith('Open Care', true)
      expect(onTranscript).toHaveBeenLastCalledWith({ text: 'Open Care', interim: false })
      vi.advanceTimersByTime(3400)
      emit('hospital advance 5000')
      expect(onHeard).toHaveBeenLastCalledWith('hospital advance 5000', true)
      loop.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['not-allowed', 'service-not-allowed'])('restarts on a browser disconnect and stops on %s', (error) => {
    vi.useFakeTimers()
    try {
      const { recognition, onStatus, loop } = voiceHarness()
      loop.start()
      recognition.onend?.()
      vi.advanceTimersByTime(100)
      expect(recognition.start).toHaveBeenCalledTimes(2)
      recognition.onerror({ error })
      recognition.onend?.()
      vi.advanceTimersByTime(3000)
      expect(recognition.start).toHaveBeenCalledTimes(2)
      expect(onStatus).toHaveBeenLastCalledWith({ status: 'micBlocked', assistantActive: false })
      loop.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
