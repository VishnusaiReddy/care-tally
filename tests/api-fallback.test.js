import { Readable } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'

const routes = ['voice-intent', 'speak', 'explain-doc']

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function loadRoutes(key) {
  vi.stubEnv('GEMINI_API_KEY', key)
  vi.resetModules()
  return {
    capabilities: (await import('../api/capabilities.js')).default,
    'voice-intent': (await import('../api/voice-intent.js')).default,
    speak: (await import('../api/speak.js')).default,
    'explain-doc': (await import('../api/explain-doc.js')).default,
  }
}

async function call(handlers, route, body) {
  const request = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
    method: body ? 'POST' : 'GET',
    url: `/api/${route}`,
    headers: body ? { 'content-type': 'application/json' } : {},
  })
  const response = { writeHead: vi.fn(), end: vi.fn() }
  await handlers[route](request, response)
  return { status: response.writeHead.mock.calls[0][0], body: JSON.parse(response.end.mock.calls[0][0]) }
}

it.each([undefined, '', '   '])('returns the zero-key fallback before reading the request body (%s)', async (key) => {
  const upstream = vi.fn()
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes(key)
  expect(await call(handlers, 'capabilities')).toEqual({ status: 200, body: { gemini: false } })
  for (const route of routes) {
    expect(await call(handlers, route, 'invalid JSON')).toEqual({ status: 200, body: { fallback: true } })
  }
  expect(upstream).not.toHaveBeenCalled()
})

it('returns HTTP 200 with the local fallback when Gemini rejects the configured key', async () => {
  const upstream = vi.fn(async () => new Response(null, { status: 403 }))
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes('test-invalid-key')
  expect(await call(handlers, 'capabilities')).toEqual({ status: 200, body: { gemini: true } })
  for (const route of routes) {
    const body = JSON.stringify({ text: 'Sample text', language: 'en', type: 'labReport' })
    expect(await call(handlers, route, body)).toEqual({ status: 200, body: { fallback: true } })
  }
  expect(upstream).toHaveBeenCalledTimes(routes.length)
})

it('returns the optional Gemini results when upstream requests succeed', async () => {
  const intent = { action: 'careProfile', field: 'hospitalName', value: 'Sample Hospital' }
  const content = (text) => ({ candidates: [{ content: { parts: [{ text }] } }] })
  const upstream = vi.fn()
    .mockResolvedValueOnce(Response.json(content(JSON.stringify(intent))))
    .mockResolvedValueOnce(Response.json({ steps: [{ content: [{ type: 'audio', data: 'sample-audio' }] }] }))
    .mockResolvedValueOnce(Response.json(content('Sample explanation')))
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes('test-configured-key')
  const body = JSON.stringify({ text: 'Sample text', language: 'en', type: 'labReport' })
  expect(await call(handlers, 'voice-intent', body)).toEqual({ status: 200, body: { intent } })
  expect(await call(handlers, 'speak', body)).toEqual({ status: 200, body: { audio: 'sample-audio' } })
  expect(await call(handlers, 'explain-doc', body)).toEqual({ status: 200, body: { explanation: 'Sample explanation' } })
  for (const [, request] of upstream.mock.calls) {
    expect(request.headers['x-goog-api-key']).toBe('test-configured-key')
  }
})
