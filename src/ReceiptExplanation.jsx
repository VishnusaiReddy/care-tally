import { useEffect, useState } from 'react'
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

export default function ReceiptExplanation({ entry, t, onClose }) {
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    explainReceiptLocally(entry, controller.signal).then(
      (summary) => { if (!controller.signal.aborted) setResult({ summary }) },
      () => { if (!controller.signal.aborted) setResult({ failed: true }) },
    )
    return () => controller.abort()
  }, [entry])

  const { photoVerified, items, totals, text } = result?.summary ?? summarizeReceipt(entry, '')
  return <Modal title={t('explainReceipt')} t={t} onClose={onClose}>
    <p className="receipt-verification">{t(photoVerified ? 'receiptPhotoVerified' : 'receiptPhotoUnverified')}</p>
    <div className="receipt-summary" aria-live="polite" aria-busy={!result}>
      {!result ? <p>{t('readingReceipt')}</p> : result.failed ? <p>{t('receiptScanFailed')}</p> : <>
        {items.length > 0 || totals.length > 0 ? <p>{t('receiptReview')}</p> : <p>{t('receiptNoAmounts')}</p>}
        <ReceiptAmounts title={t('receiptItems')} rows={items} />
        <ReceiptAmounts title={t('receiptTotals')} rows={totals} />
        {text && <details><summary>{t('receiptText')}</summary><p className="ocr-text">{text}</p></details>}
      </>}
    </div>
  </Modal>
}
