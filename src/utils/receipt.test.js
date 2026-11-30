import { expect, it } from 'vitest'
import { summarizeReceipt } from './receipt'

it('recognizes Hindi and Telugu printed totals without treating receipt numbers as prices', () => {
  const result = summarizeReceipt({ amount: 700 }, 'रसीद १२\nकुल राशि रु ४००\nరసీదు ౩౪\nమొత్తం రూ ౩౦౦')
  expect(result.items).toEqual([])
  expect(result.totals).toEqual([{ label: 'कुल राशि', amount: 400 }, { label: 'మొత్తం', amount: 300 }])
})

it('extracts item prices and totals without treating a receipt number as a price', () => {
  const text = 'Receipt no 4251\nMedicine A 2 350.00\nLab test ₹ 1,250\nTotal: INR 1,600.00'
  const summary = summarizeReceipt({ amount: 1600, photo: 'data:image/jpeg;base64,photo' }, text)
  expect(summary).toEqual({
    items: [{ label: 'Medicine A 2', amount: 350 }, { label: 'Lab test', amount: 1250 }],
    totals: [{ label: 'Total', amount: 1600 }],
    text,
    photoVerified: true,
  })
  expect(summarizeReceipt({ amount: 500 }, '').photoVerified).toBe(false)
})
