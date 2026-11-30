import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { translator } from './i18n'
import { emptyState, makeNewCase, makeStay, readState, removeCase, renameCase } from './utils/stay'

const t = translator('en')
afterEach(() => vi.unstubAllGlobals())

function renderCase(state) {
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(state) })
  return renderToStaticMarkup(<App />)
}

it('offers only Sample Stay and + New Case in the default menu', () => {
  const html = renderCase(emptyState())
  const menu = html.match(/<div class="case-menu">(.*?)<\/div>/)[1]
  expect(menu.match(/<button/g)).toHaveLength(2)
  expect(menu).toMatch(/<span>Sample Stay<\/span><\/button><button[^>]*>\+ New Case<\/button>$/)
})

it('uses the next free New Case label', () => {
  const { stays } = emptyState()
  const alpha = makeNewCase(stays, 'alpha', t)
  const beta = makeNewCase([...stays, alpha], 'beta', t)
  expect(alpha.name).toBe('New Case 1')
  expect(beta.name).toBe('New Case 2')
  expect(alpha).not.toHaveProperty('patientName')
})

it('renders the saved case name in the selector without duplicating it above the selector', () => {
  const state = emptyState()
  const added = makeNewCase(state.stays, 'alpha', t)
  const renamed = renameCase(added, 'Ward A')
  const html = renderCase({ ...state, active: renamed.id, stays: [...state.stays, renamed] })
  expect(html).not.toContain('class="case-heading"')
  expect(html).toContain('<span class="case-label" title="Ward A">Ward A</span>')
})

it('removes only the confirmed case and its payments, and selects Sample Stay', () => {
  const state = emptyState()
  const alpha = { ...makeNewCase(state.stays, 'alpha', t), entries: [{ id: 'to-delete', amount: 800 }] }
  const beta = { ...makeNewCase([...state.stays, alpha], 'beta', t), entries: [{ id: 'keep', amount: 5000 }] }
  const active = { ...state, active: alpha.id, stays: [...state.stays, alpha, beta] }
  expect(removeCase(active, alpha.id)).toEqual({ ...state, stays: [...state.stays, beta] })
  expect(removeCase(active, beta.id)).toBe(active)
})

it('protects Sample Stay from deletion', () => {
  const state = emptyState()
  expect(removeCase(state, 'sample')).toBe(state)
  expect(renderCase(state)).not.toContain('Delete this case')
})

it('removes named test fixtures and their duplicates while preserving other duplicate labels', () => {
  const state = emptyState()
  const data = { ...state, caseListVersion: undefined, active: 'test-1', stays: [
    ...state.stays,
    { ...makeStay('test-1', 'case', 1), name: 'jj' },
    { ...makeStay('test-2', 'case', 2), name: 'jj' },
    { ...makeStay('test-3', 'case', 3), name: 'b', patientName: 'gg' },
    { ...makeStay('real-1', 'case', 4), name: 'Ward A' },
    { ...makeStay('real-2', 'case', 5), name: 'Ward A' },
  ] }
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(data), setItem })
  const cleaned = readState()
  expect(cleaned.active).toBe('sample')
  expect(cleaned.stays.map(({ id }) => id)).toEqual(['sample', 'real-1', 'real-2'])
  expect(setItem).toHaveBeenCalledWith('care-tally.v1', JSON.stringify(cleaned))
})

it('keeps newly created cases whose labels match old test fixtures', () => {
  const state = emptyState()
  const stay = renameCase(makeNewCase(state.stays, 'new-jj', t), 'jj')
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ ...state, active: stay.id, stays: [...state.stays, stay] }) })
  expect(readState().stays).toContainEqual(stay)
})

it('shows separate trash buttons on user case rows, with no Sample Stay trash or delete menu row', () => {
  const state = emptyState()
  const alpha = renameCase(makeNewCase(state.stays, 'alpha', t), 'Ward A')
  const beta = renameCase(makeNewCase([...state.stays, alpha], 'beta', t), 'Ward B')
  const html = renderCase({ ...state, active: alpha.id, stays: [...state.stays, alpha, beta] })

  expect(html.match(/class="case-trash"/g)).toHaveLength(2)
  for (const name of ['Ward A', 'Ward B']) {
    expect(html).toContain(`<span>${name}</span></button><button type="button" class="case-trash" aria-label="Delete ${name}"`)
  }
  expect(html).not.toContain('Delete Sample Stay')
  expect(html).not.toContain('Delete this case')
  expect(html).toContain('aria-label="Rename stay"')
})

it('removes an explicitly confirmed inactive case and leaves the selected case and its payments intact', () => {
  const state = emptyState()
  const alpha = { ...makeNewCase(state.stays, 'alpha', t), entries: [{ id: 'keep', amount: 5000 }] }
  const beta = { ...makeNewCase([...state.stays, alpha], 'beta', t), entries: [{ id: 'remove', amount: 800 }] }
  const active = { ...state, active: alpha.id, stays: [...state.stays, alpha, beta] }

  expect(removeCase(active, beta.id, { allowInactive: true })).toEqual({ ...active, stays: [...state.stays, alpha] })
  expect(removeCase(active, 'sample', { allowInactive: true })).toBe(active)
})
