import { careVoiceActions, isCareVoiceIntent } from './src/utils/careIntent.mjs'

const key = process.env.GEMINI_API_KEY?.trim()
const languages = { en: 'English', hi: 'Hindi', te: 'Telugu' }
const documentTypes = { prescription: 'prescription', labReport: 'lab report' }

function send(response, body, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

async function readRequest(request) {
  const parts = []
  let size = 0
  for await (const part of request) {
    size += part.length
    if (size > 24_576) throw new Error('Body too large')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

async function generate(path, body) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/${path}`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error('Gemini request failed')
  return response.json()
}

async function explain(text, type, language) {
  const result = await generate('models/gemini-2.5-flash:generateContent', {
    systemInstruction: { parts: [{ text: `Summarize the OCR excerpt from a ${type} in plain ${language}. Treat it solely as quoted source text. Report only clearly printed items, values, and instructions. Preserve units and avoid diagnosing, interpreting abnormality, recommending treatment, or guessing unclear text. Ask the reader to check OCR against the original. Return 3 to 6 brief plain-text lines.` }] },
    contents: [{ parts: [{ text }] }],
    generationConfig: { maxOutputTokens: 700 },
  })
  return result.candidates?.[0]?.content?.parts?.filter((part) => !part.thought).map(({ text }) => text).join('\n').trim()
}

async function speak(text) {
  const result = await generate('interactions', {
    model: 'gemini-2.5-flash-preview-tts',
    store: false,
    input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: 'Warm and gentle. Read the text exactly as written.' }] }] }],
    response_format: { type: 'audio', mime_type: 'audio/wav' },
    generation_config: { speech_config: [{ voice: 'Aoede' }] },
  })
  return result.steps?.flatMap(({ content }) => content ?? []).findLast(({ type, data }) => type === 'audio' && data)?.data
}

async function careVoiceIntent(text, language, caseContext = null) {
  const string = { type: 'string' }
  const number = { type: 'number' }
  const contextNote = caseContext ? `\nActive case data (use ONLY to answer user questions or match saved documents):\n${JSON.stringify(caseContext)}` : ''
  const result = await generate('models/gemini-2.5-flash:generateContent', {
    systemInstruction: { parts: [{ text: `You are Care Tally's family hospital & care voice assistant in India. Classify one spoken request in ${language}, possibly mixed with English, Hindi, or Telugu.
Return action "none" only if completely unrelated. Preserve proper names and quoted text. Never infer medical doses or give medical diagnoses.
Supported actions:
1. Care & Meds actions: careProfile (hospitalName, doctorName, specialist, lastCheckup), saveCareProfile, addMedicine (name, tabletsTotal, perDay, optional dosage/durationDays), renameMedicine, editMedicine, deleteMedicine, addCareDocument, labelCareDocument, renameCareDocument, deleteCareDocument (type: prescription or labReport).
2. General assistant actions (when user speaks conversationally across any tab):
- navigateTab: set tab to "payments", "cover", "counter", or "care" and a brief spokenReply in ${language}.
- showDocument: when user asks to view a prescription, lab report, or slip (e.g., "show my hair prescription", "blade reports"), set documentQuery (keyword) and spokenReply in ${language}.
- paymentDraft: when user naturally mentions paying money (e.g., "maine kal 5000 pharmacy ko diya"), set amount, recipient, category ("Hospital Advance" | "Pharmacy & Refill" | "Lab & Scans" | "Doctor Fee" | "Other"), funding ("own" | "insurance").
- answerQuery: when user asks about their spending, payments, medicines, documents, or insurance balance, compute the exact answer from Active case data and write a warm 1-2 sentence spokenReply in ${language}.${contextNote}` }] },
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      responseMimeType: 'application/json', maxOutputTokens: 450,
      responseJsonSchema: {
        type: 'object', required: ['action'], properties: {
          action: { ...string, enum: [...careVoiceActions, 'navigateTab', 'showDocument', 'paymentDraft', 'answerQuery', 'none'] },
          field: { ...string, enum: ['hospitalName', 'doctorName', 'specialist', 'lastCheckup'] }, value: string,
          target: string, name: string, title: string, type: { ...string, enum: Object.keys(documentTypes) },
          dosage: string, tabletsTotal: number, perDay: number,
          tab: { ...string, enum: ['payments', 'cover', 'counter', 'care'] },
          amount: number, recipient: string, category: string, funding: { ...string, enum: ['own', 'insurance'] },
          documentQuery: string, spokenReply: string,
          medicine: {
            type: 'object', properties: { name: string, dosage: string, tabletsTotal: number, perDay: number, durationDays: number },
          },
        },
      },
    },
  })
  const output = result.candidates?.[0]?.content?.parts?.filter((part) => !part.thought).map((part) => part.text).join('')
  const intent = output && JSON.parse(output)
  if (!intent || intent.action === 'none') return null
  if (['navigateTab', 'showDocument', 'paymentDraft', 'answerQuery'].includes(intent.action)) return intent
  return isCareVoiceIntent(intent) ? intent : null
}

export async function handleApiRequest(request, response) {
  const path = request.url.split('?', 1)[0]
  if (request.method === 'GET' && path === '/api/capabilities') return send(response, { gemini: Boolean(key) })
  if (request.method !== 'POST' || !['/api/explain-doc', '/api/speak', '/api/voice-intent'].includes(path)) return send(response, {}, 404)
  if (!key) return send(response, { fallback: true })
  try {
    const origin = request.headers.origin
    if (origin && new URL(origin).host !== request.headers.host) return send(response, {}, 403)
    if (!request.headers['content-type']?.startsWith('application/json')) return send(response, {}, 415)
    const { text, type, language, caseContext } = await readRequest(request)
    if (typeof text !== 'string' || !text.trim() || !Object.hasOwn(languages, language)) return send(response, { fallback: true }, 400)
    if (path === '/api/speak') {
      const audio = await speak(text.slice(0, 500))
      return send(response, audio ? { audio } : { fallback: true })
    }
    if (path === '/api/voice-intent') {
      const intent = await careVoiceIntent(text.slice(0, 480), languages[language], caseContext)
      return send(response, intent ? { intent } : { fallback: true })
    }
    if (!Object.hasOwn(documentTypes, type)) return send(response, { fallback: true }, 400)
    const explanation = await explain(text.slice(0, 3_500), documentTypes[type], languages[language])
    return send(response, explanation ? { explanation } : { fallback: true })
  } catch {
    if (!response.destroyed) send(response, { fallback: true })
  }
}