import { useEffect, useEffectEvent, useImperativeHandle, useState } from 'react'
import { Modal } from './ui'
import { explainReceiptLocally, summarizeReceipt } from './utils/receipt'
import { money } from './utils/stay'

function ReceiptAmounts({ title, rows }) {
  if (!rows.length) return null
  return <section className="receipt-amounts">
    <h3>{title}</h3>
    <dl className="breakdown">{rows.map(({ label, amount }, index) => <div key={index}>
      <dt>{label}</dt><dd className="numeric">{money.format(amount)}</dd>
    </div>)}</dl>
  </section>
}

export default function ReceiptExplanation({ ref, entry, language, t, onClose, onReadback }) {
  const [result, setResult] = useState(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    explainReceiptLocally(entry, controller.signal, language).then(
      (summary) => { if (!controller.signal.aborted) setResult({ summary }) },
      () => { if (!controller.signal.aborted) setResult({ failed: true }) },
    )
    return () => controller.abort()
  }, [entry, language])

  const { photoVerified, items, totals, text } = result?.summary ?? summarizeReceipt(entry, '')
  function read() {
    if (!result) return
    const verification = t(photoVerified ? 'receiptPhotoVerified' : 'receiptPhotoUnverified')
    const amounts = [...totals, ...items].map(({ label, amount }) => `${label} ${money.format(amount)}.`)
    const detail = t(result.failed ? 'receiptScanFailed' : amounts.length ? 'receiptReview' : 'receiptNoAmounts')
    onReadback?.('explainReceipt', { message: [verification, ...amounts, detail].join(' ') })
  }
  const readBack = useEffectEvent(read)
  useImperativeHandle(ref, () => ({
    read: () => {
      setExpanded(true)
      if (text) onReadback?.('receiptText', { message: text })
      else read()
    },
  }))
  useEffect(() => { readBack() }, [result])
  return <Modal title={t('explainReceipt')} t={t} onClose={onClose}>
    <p className="receipt-verification">{t(photoVerified ? 'receiptPhotoVerified' : 'receiptPhotoUnverified')}</p>
    <div className="receipt-summary" aria-live="polite" aria-busy={!result}>
      {!result ? <p>{t('readingReceipt')}</p> : result.failed ? <p>{t('receiptScanFailed')}</p> : <>
        {items.length > 0 || totals.length > 0 ? <p>{t('receiptReview')}</p> : <p>{t('receiptNoAmounts')}</p>}
        <ReceiptAmounts title={t('receiptItems')} rows={items} />
        <ReceiptAmounts title={t('receiptTotals')} rows={totals} />
        {text && <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
          <summary>{t('receiptText')}</summary><p className="ocr-text">{text}</p>
        </details>}
      </>}
    </div>
  </Modal>
}
