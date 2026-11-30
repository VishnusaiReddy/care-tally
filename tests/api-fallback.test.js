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

it('sends the case context as input data to Gemini Flash and accepts an explicit empty doctor note', async () => {
  const intent = { action: 'saveDoctorNote', note: '' }
  const upstream = vi.fn().mockResolvedValue(Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify(intent) }] } }],
  }))
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes('test-configured-key')
  const caseContext = { activeTab: 'care', allCases: [{ name: 'Mother' }], entries: [], medicines: [], doctorNote: 'Old note',
    documents: [], insured: '500000', claimed: '100000', finalBill: '58500', deducted: '12000' }
  const text = 'Please erase the instructions that were left by the doctor'
  const body = JSON.stringify({ text, language: 'en', caseContext })
  expect(await call(handlers, 'voice-intent', body)).toEqual({ status: 200, body: { intent } })
  const [url, request] = upstream.mock.lastCall
  expect(url).toContain('/models/gemini-2.5-flash:generateContent')
  const payload = JSON.parse(request.body)
  expect(payload.generationConfig.responseMimeType).toBe('application/json')
  expect(JSON.parse(payload.contents[0].parts[0].text)).toEqual({ utterance: text, caseContext })
  expect(payload.systemInstruction.parts[0].text).not.toContain('Old note')
})

it('sends Safari audio above the former body limit and returns its original-language transcript', async () => {
  const transcript = 'నా తాజా రిపోర్ట్ చూపించండి'
  const intent = { action: 'showDocument', documentQuery: 'latest report', spokenReply: 'రిపోర్ట్ తెరుస్తున్నాను' }
  const upstream = vi.fn().mockResolvedValue(Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ ...intent, transcript }) }] } }],
  }))
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes('test-configured-key')
  const audioBase64 = Buffer.alloc(460_000).toString('base64')
  const caseContext = { activeTab: 'care', allCases: [{ id: 'stay-1' }] }
  const body = JSON.stringify({ audioBase64, mimeType: 'audio/mp4;codecs=mp4a.40.2', language: 'te', caseContext })
  expect(await call(handlers, 'voice-intent', body)).toEqual({ status: 200, body: { intent, transcript } })
  const [context, audio] = JSON.parse(upstream.mock.lastCall[1].body).contents[0].parts
  expect(JSON.parse(context.text)).toEqual({ utterance: null, caseContext })
  expect(audio.inlineData).toEqual({ mimeType: 'audio/m4a', data: audioBase64 })
})

it('preserves the spoken cancellation when Gemini returns an out-of-scope action', async () => {
  const upstream = vi.fn().mockResolvedValue(Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ action: 'wipe', transcript: 'No!' }) }] } }],
  }))
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes('test-configured-key')
  const body = JSON.stringify({ audioBase64: 'dGVzdA==', mimeType: 'audio/webm', language: 'en',
    caseContext: { allowedActions: ['answerPaymentField'] } })
  expect(await call(handlers, 'voice-intent', body)).toEqual({ status: 200, body: { fallback: true, transcript: 'No!' } })
})

it.each([' audio/webm ; codecs=opus ', ' ; codecs=opus', undefined])('sends the base WebM type for %s', async (mimeType) => {
  const upstream = vi.fn().mockResolvedValue(Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ action: 'readCover', transcript: 'కవర్ చూపించు', spokenReply: 'Opening cover.' }) }] } }],
  }))
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes('test-configured-key')
  const body = JSON.stringify({ audioBase64: 'dGVzdA==', mimeType, language: 'te' })
  expect(await call(handlers, 'voice-intent', body)).toEqual({
    status: 200, body: { intent: { action: 'readCover' }, transcript: 'కవర్ చూపించు' },
  })
  expect(JSON.parse(upstream.mock.lastCall[1].body).contents[0].parts[1].inlineData.mimeType).toBe('audio/webm')
})

it.each([
  ['hi', 'Hindi in Devanagari script', 'भुगतान खोल रही हूँ।'],
  ['te', 'Telugu in Telugu script', 'చెల్లింపులు తెరుస్తున్నాను.'],
  ['en', 'English', 'Opening payments.'],
])('instructs Gemini to transcribe code-mixed speech and reply in %s', async (language, script, spokenReply) => {
  const transcript = 'आज payments చూపించండి'
  const intent = { action: 'navigateTab', tab: 'payments', spokenReply }
  const upstream = vi.fn().mockResolvedValue(Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ ...intent, transcript }) }] } }],
  }))
  vi.stubGlobal('fetch', upstream)
  const handlers = await loadRoutes('test-configured-key')
  const body = JSON.stringify({ audioBase64: 'dGVzdA==', mimeType: 'audio/webm', language })
  expect(await call(handlers, 'voice-intent', body)).toEqual({ status: 200, body: { intent, transcript } })
  const instruction = JSON.parse(upstream.mock.lastCall[1].body).systemInstruction.parts[0].text
  expect(instruction).toContain('transcribe English, Hindi, Telugu, and code-switching faithfully')
  expect(instruction).toContain(`"spokenReply" in ${script} (requested language code: ${language})`)
})
