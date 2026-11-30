import { ArrowUpRight, Camera, CircleCheck, FileText, LockKeyhole, Plus, ReceiptText, ScanLine, Send, Trash2 } from 'lucide-react'
import schemes from './data/schemes.json'
import { schemeSummary } from './i18n'
import { categoryLabel } from './utils/categories'
import { latestHospital } from './utils/care'
import { fundingLabel } from './utils/payment'
import { isUnverified, parseIndianAmount, reconcileDischarge, sumAdvances } from './utils/reconcile'
import { coverAfterPayments, dischargeGapText, fundingBreakdown, money, stayName, timestamp } from './utils/stay'
import { MoneyField, PhotoInput } from './ui'

function FundingTag({ entry, t }) {
  return <span className="funding-tag">{fundingLabel(entry.funding, t)}</span>
}

function paymentDestination(entry, t) {
  if (!entry.recipient) return entry.hospitalName ? `${t('hospital')}: ${entry.hospitalName}` : ''
  return `${t('recipient')}: ${entry.recipient}${entry.hospitalName ? ` — ${entry.hospitalName}` : ''}`
}

export function Payments({ stay, total, shownPayments = stay.entries, onClearFilter, t, openPad, attach, photoBusy, undoPayment, openCamera, deletePayment, clearPayments, viewPhoto, explainReceipt }) {
  const missing = shownPayments.filter(isUnverified).length
  return (
    <div className="view-stack">
      <section className="advance-total" aria-label={t('total')}>
        <div>
          <h2>{t('total')}</h2>
          <p className="hero-number">{money.format(onClearFilter ? sumAdvances(shownPayments) : total)}</p>
        </div>
        <div className="entry-count"><strong>{String(shownPayments.length).padStart(2, '0')}</strong><span>{t('entries')}</span></div>
      </section>
      <section aria-labelledby="payment-heading" className="payment-log">
        <div className="section-heading">
          <h2 id="payment-heading">{t('history')}</h2>
          {onClearFilter && <button className="utility" type="button" onClick={onClearFilter}>{t('showAllPayments')}</button>}
          {missing > 0 && <span className="missing-count"><span className="numeric">{missing}</span> {t('proof')}</span>}
          {stay.entries.length > 0 && <button className="utility" type="button" onClick={undoPayment}>{t('undoPayment')}</button>}
        </div>
        {stay.entries.length === 0 ? (
          <div className="empty-ledger">
            <div className="receipt-mark"><ReceiptText size={26} strokeWidth={1.7} aria-hidden="true" /></div>
            <div><h3>{t('noPayments')}</h3><p>{t('firstPayment')}</p></div>
            <button className="action add-empty" onClick={openPad}><Plus size={17} aria-hidden="true" />{t('addPayment')}</button>
          </div>
        ) : (
          shownPayments.length === 0 ? <p>{t('noMatchingPayments')}</p> : <ol className="receipt-list">
            {shownPayments.map((entry) => (
              <li className="payment-slip" key={entry.id}>
                <div className="slip-top">
                  <span className="slip-index numeric">{String(stay.entries.indexOf(entry) + 1).padStart(2, '0')}</span>
                  <div><h3>{categoryLabel(entry.category, t)}</h3><time dateTime={entry.time}>{timestamp(entry.time)}</time></div>
                  <div className="slip-tags">
                    <strong className="numeric slip-amount">{money.format(entry.amount)}</strong>
                    <FundingTag entry={entry} t={t} />
                    <button className="small-action" type="button" title={t('deletePayment')}
                      aria-label={t('deletePaymentPrompt', { amount: money.format(entry.amount), payee: entry.recipient || t('payeeNotRecorded') })}
                      onClick={() => deletePayment(entry)}><Trash2 size={16} aria-hidden="true" /></button>
                  </div>
                </div>
                {(entry.recipient || entry.hospitalName) && <p className="receipt-ref">{paymentDestination(entry, t)}</p>}
                {entry.name && <p className="receipt-ref">{t('patientOrPayee')} {entry.name}</p>}
                {entry.receipt && <p className="receipt-ref">{t('receiptRef')} <span className="numeric">{entry.receipt}</span></p>}
                {(isUnverified(entry) || entry.photo) && <div className="slip-actions">
                  {isUnverified(entry) && <span className="stamp">UNVERIFIED</span>}
                  {entry.photo ? (
                    <div className="proof-actions">
                      <button className="small-action" type="button" onClick={() => viewPhoto(entry.photo)}><CircleCheck size={16} aria-hidden="true" />{t('photoAttached')}</button>
                      <button className="small-action" type="button" onClick={() => explainReceipt(entry)}><FileText size={16} aria-hidden="true" />{t('explainReceipt')}</button>
                    </div>
                  ) : (
                    <div className="proof-actions">
                      <button className="small-action" type="button" onClick={() => openCamera(entry.id)}>
                        <Camera size={16} aria-hidden="true" />{t('camera')}
                      </button>
                      <PhotoInput className="small-action" label={t('attach')} disabled={photoBusy === entry.id} onFile={(file) => attach(entry.id, file)} />
                    </div>
                  )}
                </div>}
              </li>
            ))}
          </ol>
        )}
        <p className="proof-help"><Camera size={17} aria-hidden="true" /><span>{t('proofHelp')}</span></p>
        {stay.entries.length > 0 && <button className="action wipe-button clear-payments" type="button" onClick={clearPayments}>
          <Trash2 size={16} aria-hidden="true" />{t('clearPayments')}
        </button>}
      </section>
    </div>
  )
}

function StayMoney({ field, stay, t, updateField, openPad }) {
  return <MoneyField id={field} label={t(field)} t={t} value={stay[field]}
    onChange={(value) => updateField(field, value)} openPad={() => openPad(field)} />
}

export function Cover({ stay, t, language, updateField, openPad }) {
  const insured = parseIndianAmount(stay.insured)
  const claimed = parseIndianAmount(stay.claimed)
  const balance = insured === null || claimed === null ? null : coverAfterPayments(insured, claimed, stay.entries)
  const { unknown } = fundingBreakdown(stay.entries)
  const coveredPayments = stay.entries.filter((entry) => entry.funding === 'insurance' || entry.funding === 'scheme')
  return (
    <div className="view-stack">
      <section className="panel">
        <h2>{t('calculator')}</h2>
        <p className="formula">{t('insured')} − {t('claimed')} − {t('coveredPayments')} = {t('balance')}</p>
        <StayMoney field="insured" {...{ stay, t, updateField, openPad }} />
        <StayMoney field="claimed" {...{ stay, t, updateField, openPad }} />
        {insured === null || insured === 0 ? <p className="cover-start" aria-live="polite">{t('coverStart')}</p> : <div className="cover-result" aria-live="polite">
          <div><strong>{t('balance')}</strong><p className="hero-number">{balance === null ? '—' : money.format(balance)}</p></div>
          <p>{t('coverNote')}</p>
        </div>}
        {unknown > 0 && <p className="guidance">{t('unknownCover', { amount: money.format(unknown) })}</p>}
      </section>
      {stay.claims?.length > 0 && <section className="panel">
        <h2>{t('claims')}</h2>
        <ul className="ticket-log claim-list">
          {stay.claims.map((claim) => <li key={claim.id}>
            <div><strong>{claim.source}</strong><time dateTime={claim.time}>{timestamp(claim.time)}</time></div>
            <div className="ticket-ref">
              <p>{t('insured')} <span className="numeric">{money.format(claim.insured)}</span></p>
              <p>{t('claimed')} <span className="numeric">{money.format(claim.amount)}</span></p>
            </div>
          </li>)}
        </ul>
      </section>}
      {coveredPayments.length > 0 && <section className="panel">
        <h2>{t('coveredPayments')}</h2>
        <ul className="ticket-log">
          {coveredPayments.map((entry) => <li key={entry.id}>
            <div><strong className="numeric">{money.format(entry.amount)}</strong><time dateTime={entry.time}>{timestamp(entry.time)}</time>
              {entry.recipient && <span className="ticket-ref">{t('recipient')} {entry.recipient}</span>}
            </div>
            <div className="slip-tags"><FundingTag entry={entry} t={t} /></div>
          </li>)}
        </ul>
      </section>}
      <section className="panel scheme-panel">
        <h2>{t('schemes')}</h2>
        <p className="guidance">{t('eligibility')}</p>
        {schemes.map((scheme) => (
          <article key={scheme.id}>
            <h3>{scheme.name}</h3>
            <p>{schemeSummary(scheme, language)}</p>
            <div className="scheme-meta">
              <a href={scheme.sourceUrl} target="_blank" rel="noreferrer">{t('source')} <ArrowUpRight size={15} aria-hidden="true" /></a>
              <small>{t('checked')} <time dateTime={scheme.dateChecked}>{scheme.dateChecked}</time></small>
            </div>
          </article>
        ))}
        <a className="action" href="https://beneficiary.nha.gov.in/" target="_blank" rel="noreferrer">{t('portal')} <ArrowUpRight size={17} aria-hidden="true" /></a>
      </section>
    </div>
  )
}

function breakdown(t, total, finalBill, deducted, result) {
  return [
    [t('billBalance'), result?.billAfterDeductions],
    [t('logged'), total], [t('finalBill'), finalBill], [t('deducted'), deducted],
  ]
}

const displayMoney = (amount) => amount == null ? '—' : money.format(amount)

const fundingBreakdownLabels = {
  own: 'fundingBreakdownOwn', insurance: 'fundingBreakdownInsurance',
  scheme: 'fundingBreakdownScheme', unknown: 'fundingBreakdownUnknown',
}

export function dischargeSummary(stay, t) {
  const total = sumAdvances(stay.entries)
  const hospital = latestHospital(stay)
  const sources = Object.entries(fundingBreakdown(stay.entries)).filter(([, amount]) => amount !== 0)
    .map(([source, amount]) => t(fundingBreakdownLabels[source], { amount: money.format(amount) }))
  const funding = sources.length ? t('fundingBreakdown', { sources: sources.join(', ') }) : ''
  const finalBill = parseIndianAmount(stay.finalBill)
  const deducted = parseIndianAmount(stay.deducted)
  const result = finalBill !== null && deducted !== null ? reconcileDischarge(total, finalBill, deducted) : null
  const rows = breakdown(t, total, finalBill, deducted, result)
  const gap = result?.hasDiscrepancy ? {
    label: t(result.gap > 0 ? 'gap' : 'hospitalGap'),
    text: dischargeGapText(result.gap, t, stay.entries),
  } : null
  const message = result ? t(result.hasDiscrepancy ? 'discrepancy' : 'match') : t('enterBoth')
  const contacts = [t('billing'), t('tpa'), `${t('helpline')} 14555`]
  const exported = [
    `Care Tally · ${t('ticket')}`, stayName(stay, t), ...(hospital ? [hospital] : []), '',
    ...rows.flatMap(([label, amount], index) => [`${label}: ${displayMoney(amount)}`, ...(index === 1 && funding ? [funding] : [])]),
    ...(gap ? [`${gap.label}: ${gap.text}`] : []), message, '',
    ...stay.entries.map((entry) => [timestamp(entry.time), money.format(entry.amount),
      paymentDestination(entry, t),
      entry.name && `${t('patientOrPayee')} ${entry.name}`, fundingLabel(entry.funding, t),
      entry.receipt && `${t('receiptRef')} ${entry.receipt}`, isUnverified(entry) && 'UNVERIFIED'].filter(Boolean).join(' · ')),
    '', ...contacts,
  ].join('\n')
  return { hospital, rows, gap, result, message, contacts, funding, shareUrl: `https://wa.me/?text=${encodeURIComponent(exported)}` }
}

export function dischargeShareUrl(stay, t) {
  return dischargeSummary(stay, t).shareUrl
}

export function Counter({ stay, t, updateField, openPad, scan, scanning }) {
  const { hospital, rows, gap, result, message, contacts, funding, shareUrl } = dischargeSummary(stay, t)
  return (
    <div className="view-stack">
      <section className="panel">
        <h2>{t('dischargeCheck')}</h2>
        <StayMoney field="finalBill" {...{ stay, t, updateField, openPad }} />
        <StayMoney field="deducted" {...{ stay, t, updateField, openPad }} />
        <div className="scan-block">
          <PhotoInput className="action scan-button" label={t(scanning ? 'scanning' : 'scan')} onFile={scan} disabled={scanning}>
            <ScanLine size={18} aria-hidden="true" />
          </PhotoInput>
          <p>{t('scanHelp')}</p>
        </div>
      </section>
      <section className="counter-ticket" aria-labelledby="ticket-title">
        <header className="ticket-heading"><FileText size={25} aria-hidden="true" /><div>
          <h2 id="ticket-title">{t('ticket')}</h2><p>{stayName(stay, t)}</p>{hospital && <p>{hospital}</p>}
        </div></header>
        <dl className="breakdown">
          {rows.map(([label, amount], index) => <div key={label}><dt>{label}</dt><dd className="numeric">{displayMoney(amount)}</dd>
            {index === 1 && funding && <dd className="numeric funding-breakdown">{funding}</dd>}
          </div>)}
          {gap && <div className="discharge-gap"><dt>{gap.label}</dt><dd className="numeric">{gap.text}</dd></div>}
        </dl>
        <p className={result?.hasDiscrepancy ? 'guidance' : 'counter-note'} aria-live="polite">{message}</p>
        <div className="tear-line" />
        <h3>{t('history')}</h3>
        {stay.entries.length ? <ol className="ticket-log">
          {stay.entries.map((entry) => <li key={entry.id}>
            <div><strong className="numeric">{money.format(entry.amount)}</strong><time dateTime={entry.time}>{timestamp(entry.time)}</time>
              {(entry.recipient || entry.hospitalName) && <span className="ticket-ref">{paymentDestination(entry, t)}</span>}
              {entry.name && <span className="ticket-ref">{t('patientOrPayee')} {entry.name}</span>}
              {entry.receipt && <span className="ticket-ref">{t('receiptRef')} <span className="numeric">{entry.receipt}</span></span>}
            </div>
            <div className="slip-tags"><FundingTag entry={entry} t={t} />
              {isUnverified(entry) && <span className="stamp">UNVERIFIED</span>}
            </div>
          </li>)}
        </ol> : <p className="counter-note">{t('noPayments')}</p>}
        <div className="tear-line" />
        <h3>{t('contacts')}</h3>
        <ul className="contact-list"><li>{contacts[0]}</li><li>{contacts[1]}</li><li><a href="tel:14555">{t('helpline')} <span className="numeric">14555</span></a></li></ul>
      </section>
      <a className="action solid" href={shareUrl} target="_blank" rel="noreferrer">
        <Send size={18} aria-hidden="true" />{t('share')}
      </a>
    </div>
  )
}

export function LocalNote({ t, wipe }) {
  return <div className="local-storage">
    <p className="local-note"><LockKeyhole size={14} aria-hidden="true" />{t('local')}</p>
    {wipe && <button className="wipe-link" type="button" onClick={wipe}>{t('wipe')}</button>}
  </div>
}
