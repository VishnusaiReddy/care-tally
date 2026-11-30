import { translator } from '../i18n'
import { careProfileFields, sampleCareProfile } from './care'
import { detectCategory, stripCategoryTerms } from './categories'
import { isUnverified, normalizeDigits, remainingCover, sumAdvances } from './reconcile'

export const STORAGE_KEY = 'care-tally.v1'
export const money = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2,
})

const time = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
})

export const timestamp = (date) => `${time.format(new Date(date))} IST`

export function makeStay(id, kind, number, t = translator('en')) {
  return {
    id, kind, number, name: stayName({ kind, number }, t), patientName: '', createdAt: new Date().toISOString(),
    entries: [], insured: '', claimed: '', finalBill: '', deducted: '',
  }
}

export function emptyState() {
  return { active: 'sample', language: 'en', stays: [makeSample()], caseListVersion: 1 }
}

function isTestCase(stay) {
  if (stay.id === 'sample') return false
  const label = [stay.name?.trim(), stay.patientName?.trim()].filter(Boolean).join(' · ')
  return label === 'jj' || label === 'b · gg'
}

function isUnusedDefault(stay) {
  return stay.id === 'current' && stay.kind === 'current' && !stay.patientName && !stay.entries?.length
    && !stay.claims?.length && !stay.insured && !stay.claimed && !stay.finalBill && !stay.deducted
    && !stay.careProfiles?.length && !Object.values(careProfileFields(stay.careProfile)).some(Boolean)
    && !stay.medicines?.length && !stay.documents?.length
    && (!stay.name || ['en', 'hi', 'te'].some((lang) => {
      const t = translator(lang)
      return stay.name === t('current') || stay.name === stayName({ kind: 'current', number: 1 }, t)
    }))
}

export function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (!saved?.stays?.some((stay) => stay.id === saved.active)) return emptyState()
    const t = translator(saved.language)
    const upgrade = saved.caseListVersion !== 1
    const migrateProfiles = saved.stays.some((stay) => Object.hasOwn(stay, 'careProfile')
      || (stay.id === 'sample' && !Array.isArray(stay.careProfiles)))
    const stays = upgrade ? saved.stays.filter((stay) => !isTestCase(stay) && !isUnusedDefault(stay)) : [...saved.stays]
    const active = stays.some(({ id }) => id === saved.active) ? saved.active : 'sample'
    if (active === 'sample' && !stays.some(({ id }) => id === 'sample')) stays.push(makeSample(t))
    const next = {
      ...saved,
      caseListVersion: 1,
      active,
      stays: stays.map((stay) => {
        const label = stayName(stay, t)
        const patient = stay.patientName?.trim()
        const name = stay.id === 'sample' ? t('sampleStay')
          : patient && patient !== label ? `${label} · ${patient}` : label
        const entries = stay.id === 'sample' ? stay.entries.map((entry) => {
          const preset = samplePayments.find(({ id }) => id === entry.id)
          if (!preset) return entry
          return { ...entry, funding: entry.funding ?? preset.funding, category: entry.category ?? preset.category,
            ...(!stay.careProfile && !stay.careProfiles && { hospitalName: entry.hospitalName ?? preset.hospitalName }) }
        }) : stay.entries
        const { careProfile, ...rest } = renameCase(stay, name)
        const legacy = careProfileFields(careProfile ?? (stay.id === 'sample' ? sampleCareProfile : undefined))
        const migrated = !Array.isArray(stay.careProfiles) && (Object.hasOwn(stay, 'careProfile') || stay.id === 'sample')
          ? { careProfiles: Object.values(legacy).some(Boolean) ? [{ id: 'legacy-care-profile', ...legacy }] : [] } : {}
        return { ...rest, ...migrated, entries, createdAt: stay.createdAt ?? null }
      }),
    }
    if (upgrade || migrateProfiles) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch { /* Use the normalized cases for this session. */ }
    }
    return next
  } catch {
    return emptyState()
  }
}

export function makeNewCase(stays, id, t) {
  const labels = new Set(stays.map((stay) => stayName(stay, t)))
  let index = 1
  while (labels.has(t('newCaseLabel', { index }))) index += 1
  const number = Math.max(0, ...stays.map((stay) => stay.number)) + 1
  return renameCase(makeStay(id, 'case', number, t), t('newCaseLabel', { index }))
}

export function renameCase(stay, name) {
  const { patientName, ...rest } = stay
  return { ...rest, name }
}

export function removeCase(state, id, { allowInactive = false } = {}) {
  if (id === 'sample' || (!allowInactive && state.active !== id) || !state.stays.some((stay) => stay.id === id)) return state
  const stays = state.stays.filter((stay) => stay.id !== id)
  if (state.active !== id) return { ...state, stays }
  if (!stays.some((stay) => stay.id === 'sample')) stays.push(makeSample(translator(state.language)))
  return { ...state, active: 'sample', stays }
}

const samplePayments = [
  { id: 'sample-1', amount: 10000, funding: 'own', receipt: 'CT-041', time: '2026-11-27T06:10:00.000Z' },
  { id: 'sample-2', amount: 5000, funding: 'insurance', receipt: 'CT-052', time: '2026-11-28T08:50:00.000Z' },
  { id: 'sample-3', amount: 800, funding: 'own', category: 'pharmacy', receipt: '', time: '2026-11-29T03:40:00.000Z' },
].map((entry) => ({ ...entry, hospitalName: sampleCareProfile.hospitalName }))

export function makeSample(t) {
  const sample = makeStay('sample', 'sample', 0, t)
  return {
    ...renameCase(sample, sample.name),
    careProfiles: [{ id: 'sample-care-profile', ...careProfileFields(sampleCareProfile) }],
    insured: '5,00,000', claimed: '1,25,000', finalBill: '58,500', deducted: '12,000',
    entries: samplePayments.map((entry) => ({ ...entry })),
  }
}

export function stayName(stay, t) {
  if (stay.id === 'sample') return t('sampleStay')
  if (stay.name) return stay.name
  return stay.kind === 'sample' ? t('sampleStay') : `${t('stay')} ${String(stay.number).padStart(2, '0')}`
}

export function recordCoverClaim(stay, claim) {
  return {
    ...stay,
    insured: String(claim.insured),
    claimed: String(claim.amount),
    claims: [...(stay.claims ?? []), claim],
  }
}

export function removeActivePayments(state, caseId, ids) {
  if (state.active !== caseId) return state
  return {
    ...state,
    stays: state.stays.map((stay) => stay.id === caseId
      ? { ...stay, entries: stay.entries.filter((entry) => !ids.includes(entry.id)) } : stay),
  }
}

export function findDeleteMatches(entries, { number, amount, recipient }) {
  const query = paymentLookupText(recipient)
  return entries.flatMap((entry, index) => {
    const matches = number !== undefined ? number === index + 1
      : (amount !== undefined || query) && (amount === undefined || entry.amount === amount)
        && (!query || paymentMatches(entry, query))
    return matches ? [{ entry, number: index + 1 }] : []
  })
}

export const paymentLookupText = (value) => String(value ?? '').normalize('NFC').trim().toLowerCase()

export function paymentMatches(entry, query) {
  const category = entry.category ?? 'hospital'
  return [entry.recipient, entry.hospitalName, category, entry.name, entry.receipt]
    .some((value) => paymentLookupText(value).includes(query))
    || (detectCategory(query) === category && !stripCategoryTerms(query))
}

export function dischargeGapText(gap, t, entries) {
  const amount = money.format(Math.abs(gap))
  if (gap < 0) return `${t('hospitalRecordedMore', { amount })}.`
  const refs = [...new Set(entries.map((entry) => entry.receipt).filter(Boolean))].join(', ')
  return `${t('familyRecordedMore', { amount })}. ${t(refs ? 'checkReceiptsWithRefs' : 'checkReceipts', { refs })}`
}

export function fundingBreakdown(entries) {
  const sources = ['own', 'insurance', 'scheme']
  return {
    ...Object.fromEntries(sources.map((source) => [source, sumAdvances(entries.filter((entry) => entry.funding === source))])),
    unknown: sumAdvances(entries.filter((entry) => !sources.includes(entry.funding))),
  }
}

export function coverAfterPayments(insured, claimed, entries) {
  const covered = entries.filter((entry) => entry.funding === 'insurance' || entry.funding === 'scheme')
  return remainingCover(remainingCover(insured, claimed), sumAdvances(covered))
}

export function findReceiptTarget(entries, { id, receipt } = {}) {
  const key = (value) => normalizeDigits(value ?? '').trim().toLowerCase()
  const matches = (entry) => isUnverified(entry) && (!id || entry.id === id)
    && (!receipt || key(entry.receipt) === key(receipt))
  return entries.findLast(matches)
}

export function imageSnapshot(source, width, height) {
  if (!width || !height) throw new Error('Image is not ready')
  const scale = Math.min(1, 1600 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  context.fillStyle = '#FFFFFF'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.84)
}

export async function receiptPhoto(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('Unsupported image')
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  const picture = new Image()
  picture.src = source
  await picture.decode()
  return imageSnapshot(picture, picture.naturalWidth, picture.naturalHeight)
}
