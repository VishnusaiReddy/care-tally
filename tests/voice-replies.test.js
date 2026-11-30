import { expect, it } from 'vitest'
import { answerPaymentField, nextPaymentField, paymentDraft } from '../src/utils/payment'
import { confirmationReply, isBasicSkipReply, isNegativeReply, isSkipReply } from '../src/utils/voiceReplies'

it.each(['Yes!', 'yeah', 'yep', 'yup', 'confirm', 'ok', 'okay', 'हाँ', 'हां', 'అవును', 'సరే'])(
  'recognizes %s as Yes in both confirmation states', (reply) => {
    expect(confirmationReply(reply, 'delete')).toBe('confirmDeletion')
    expect(confirmationReply(reply, 'payment')).toBe('confirmPayment')
  },
)

it.each(['NO.', 'Hey Care Tally, no', 'nope', 'nah', 'cancel', 'stop', 'wrong', "don't", 'dont', 'don’t', 'नहीं।', 'ना', 'रद्द', 'వద్దు', 'కాదు'])(
  'recognizes %s as No in both confirmation states', (reply) => {
    expect(confirmationReply(reply, 'delete')).toBe('rejectDeletion')
    expect(isNegativeReply(reply)).toBe(true)
    expect(confirmationReply(reply, 'payment')).toBe('cancelValue')
  },
)

it('keeps the action-specific replies scoped to their confirmations', () => {
  expect(confirmationReply('delete', 'delete')).toBe('confirmDeletion')
  expect(confirmationReply('delete', 'payment')).toBeNull()
  expect(confirmationReply('save', 'delete')).toBeNull()
  expect(confirmationReply('save', 'payment')).toBe('confirmPayment')
  expect(confirmationReply('edit', 'payment')).toBe('editPayment')
  expect(confirmationReply('edit', 'delete')).toBeNull()
  expect(confirmationReply('yes', null)).toBeNull()
})

it.each(['Skip!', 'skips', 'Next.', 'None', 'no receipt', 'leave', 'leave it', 'no need', 'nothing', 'ahead', 'pass',
  'छोड़ो', 'छोड़ें।', 'आगे', 'नहीं है', 'స్కిప్', 'వదిలేయండి', 'తర్వాత', 'లేదు'])(
  'advances all optional payment fields on %s', (reply) => {
    expect(isSkipReply(reply)).toBe(true)
    expect(isBasicSkipReply(reply)).toBe(true)
    let draft = paymentDraft({ amount: 5000, recipient: 'Billing', voiceGuided: true })
    for (const field of ['hospitalName', 'name', 'receipt']) {
      expect(nextPaymentField(draft)).toBe(field)
      draft = answerPaymentField(draft, field, reply)
    }
    expect(nextPaymentField(draft)).toBe('funding')
    expect(draft).toMatchObject({ hospitalName: '', name: '', receipt: '' })
  },
)
