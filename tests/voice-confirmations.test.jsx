// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import { createVoiceLoop } from '../src/hooks/useVoiceAssistant'
import { translator } from '../src/i18n'
import { makeSample, makeStay, STORAGE_KEY } from '../src/utils/stay'

let root
let recognition

class TestRecognition {
  processLocally = false

  start() {
    this.results = []
    recognition = this
    this.onstart()
  }

  abort() {
    this.onend?.()
  }
}

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('SpeechRecognition', TestRecognition)
  vi.stubGlobal('webkitSpeechRecognition', undefined)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(document.querySelector('#root'))
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderApp(language, stay = makeStay('test', 'case', 1)) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ active: stay.id, language, stays: [stay], caseListVersion: 1 }))
  act(() => root.render(<App />))
  return translator(language)
}

function click(label, scope = document) {
  const button = [...scope.querySelectorAll('button')].find(({ textContent }) => textContent.trim() === label)
  expect(button).toBeDefined()
  act(() => button.click())
}

function emit(text, final = true) {
  if (recognition.results.at(-1)?.isFinal === false) recognition.results.pop()
  recognition.results.push(Object.assign([{ transcript: text }], { isFinal: final }))
  recognition.onresult({ results: recognition.results })
}

const speak = (text, final) => act(() => emit(text, final))
const dialog = () => document.querySelector('dialog[open]')
const headline = () => document.querySelector('.live-card .live-prompt').textContent
const question = () => dialog()?.querySelector('.live-prompt')?.textContent
const savedEntries = () => JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].entries
const savedStay = () => {
  const { active, stays } = JSON.parse(localStorage.getItem(STORAGE_KEY))
  return stays.find(({ id }) => id === active)
}

function mockRecorder({ deferStart = false } = {}) {
  const track = { stop: vi.fn() }
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }))
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  let activeRecorder
  vi.stubGlobal('MediaRecorder', class {
    static isTypeSupported(type) { return type === 'audio/webm;codecs=opus' }
    state = 'inactive'
    mimeType = 'audio/webm;codecs=opus'
    start() {
      this.state = 'recording'
      activeRecorder = this
      if (!deferStart) this.onstart?.()
    }
    stop() {
      this.state = 'inactive'
      this.ondataavailable({ data: new Blob(['clip'], { type: this.mimeType }) })
      void this.onstop()
    }
  })
  return { getUserMedia, track, finishClip: () => activeRecorder.stop(), emitStart: () => activeRecorder.onstart() }
}

it.each([null, 'network', 'not-allowed', 'service-not-allowed', 'audio-capture', 'aborted'])(
  'records a mobile command and handles its transcript through the cancellation path (%s)', async (failure) => {
    if (!failure) vi.stubGlobal('SpeechRecognition', undefined)
    vi.stubGlobal('Audio', undefined)
    const { getUserMedia, track } = mockRecorder()
    const api = vi.fn(async (path) => {
      if (path === '/api/capabilities') return Response.json({ gemini: true })
      if (path === '/api/voice-intent') return Response.json({ transcript: 'Dismiss', intent: { action: 'wipe' } })
      return Response.json({ fallback: true })
    })
    vi.stubGlobal('fetch', api)
    let t
    await act(async () => { t = renderApp('en') })
    expect(document.querySelector('input[placeholder="Type voice command..."]')).toBeNull()
    click('Emergency 108', document.querySelector('.thumb-dock'))
    const alert = dialog()
    await act(async () => {
      click(t('mic'), alert)
      if (failure) recognition.onerror({ error: failure })
    })
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true })
    await act(async () => {
      click(t('stopMic'), alert)
      await vi.waitFor(() => expect(api).toHaveBeenCalledWith('/api/voice-intent', expect.any(Object)))
    })
    expect(dialog()).toBeNull()
    expect(track.stop).toHaveBeenCalledOnce()
    const body = JSON.parse(api.mock.calls.find(([path]) => path === '/api/voice-intent')[1].body)
    expect(body).toMatchObject({ audioBase64: 'Y2xpcA==', mimeType: 'audio/webm', caseContext: {
      activeTab: 'payments', dialog: 'alert', allCases: [{ id: 'test', entries: [], medicines: [], documents: [] }],
    } })
  },
)

it.each(['en', 'hi', 'te'])('starts standard %s recognition while the offline pack check is pending', async (language) => {
  let finishOfflineCheck
  const offlineCheck = new Promise((resolve) => { finishOfflineCheck = resolve })
  vi.stubGlobal('SpeechRecognition', class extends TestRecognition {
    static available = vi.fn(() => offlineCheck)
  })
  const t = renderApp(language)
  click(t('mic'), document.querySelector('.thumb-dock'))
  expect(recognition).toMatchObject({ lang: `${language}-IN`, processLocally: false })
  expect(document.querySelector('.voice-status').textContent).toBe(t('listening'))
  await act(async () => finishOfflineCheck('downloadable'))
  expect(document.querySelector('.live-card').textContent).not.toContain(t('installOfflineVoice'))
})

it('aborts silent native startup at 1500 ms and waits for the recorder start event', async () => {
  vi.useFakeTimers()
  const { getUserMedia, emitStart } = mockRecorder({ deferStart: true })
  const abort = vi.fn()
  let stuckRecognition
  vi.stubGlobal('SpeechRecognition', class extends TestRecognition {
    static available = vi.fn(async () => 'downloadable')
    start() { stuckRecognition = this }
    abort = abort
  })
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ gemini: true })))
  let t
  await act(async () => { t = renderApp('hi') })
  click(t('mic'), document.querySelector('.thumb-dock'))
  const lateStart = stuckRecognition.onstart
  expect(document.querySelector('.voice-status').textContent).toBe(t('startingMic'))
  await act(async () => { vi.advanceTimersByTime(1499) })
  expect(getUserMedia).not.toHaveBeenCalled()
  await act(async () => { vi.advanceTimersByTime(1) })
  expect(abort).toHaveBeenCalledOnce()
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true })
  expect(document.querySelector('.voice-status').textContent).toBe(t('startingMic'))
  act(() => lateStart())
  expect(document.querySelector('.voice-status').textContent).toBe(t('startingMic'))
  act(() => emitStart())
  expect(document.querySelector('.voice-status').textContent).toBe(t('listening'))
  expect(document.querySelector('.live-card').textContent).not.toContain(t('installOfflineVoice'))
})

it('releases the microphone and leaves startup when the recorder never starts', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('SpeechRecognition', undefined)
  const { track, emitStart } = mockRecorder({ deferStart: true })
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ gemini: true })))
  let t
  await act(async () => { t = renderApp('te') })
  await act(async () => click(t('mic'), document.querySelector('.thumb-dock')))
  expect(document.querySelector('.voice-status').textContent).toBe(t('startingMic'))
  act(() => vi.advanceTimersByTime(1500))
  expect(track.stop).toHaveBeenCalledOnce()
  expect(document.querySelector('.voice-status').textContent).toBe(t('voiceFailed'))
  act(() => emitStart())
  expect(document.querySelector('.voice-status').textContent).toBe(t('voiceFailed'))
  expect(document.querySelector('.thumb-dock .mic-button').getAttribute('aria-pressed')).toBe('false')
})

it.each(['start-timeout', 'language-not-supported', 'aborted'])('tries a fresh standard recognizer after %s and stops if it also hangs', (reason) => {
  vi.useFakeTimers()
  const local = { processLocally: false, start: vi.fn(), abort: vi.fn() }
  const standard = { processLocally: true, start: vi.fn(), abort: vi.fn() }
  const createRecognition = vi.fn(() => standard)
  const onStatus = vi.fn()
  const loop = createVoiceLoop({ recognition: local, createRecognition, onStatus, onTranscript: vi.fn(), onHeard: vi.fn() })
  loop.setLanguage('te-IN')
  loop.setOfflineLocale('te-IN', 'te-IN')
  loop.start()
  expect(local.processLocally).toBe(true)
  if (reason === 'start-timeout') vi.advanceTimersByTime(1500)
  else local.onerror({ error: reason })
  expect(local.abort).toHaveBeenCalledOnce()
  expect(createRecognition).toHaveBeenCalledOnce()
  expect(standard).toMatchObject({ processLocally: false, lang: 'te-IN' })
  expect(standard.start).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(1500)
  expect(standard.abort).toHaveBeenCalledOnce()
  expect(onStatus).toHaveBeenLastCalledWith({ status: 'voiceFailed', assistantActive: false })
  loop.dispose()
})

it('starts standard recognition when the browser rejects processLocally', () => {
  const native = {
    get processLocally() { return false },
    set processLocally(_value) { throw new Error('Local processing unavailable') },
    start() { this.onstart() },
    abort: vi.fn(),
  }
  const onStatus = vi.fn()
  const loop = createVoiceLoop({ recognition: native, onStatus, onTranscript: vi.fn(), onHeard: vi.fn() })
  loop.setOfflineLocale('en-IN', 'en-US')
  loop.start()
  expect(native.lang).toBe('en-IN')
  expect(onStatus).toHaveBeenLastCalledWith({ status: 'listening', assistantActive: true })
  loop.dispose()
})

it.each([
  { language: 'en', command: 'open care', transcript: 'Can you take me to the care profile', spokenReply: 'Opening care.' },
  { language: 'hi', command: 'देखभाल और दवाएँ खोलो', transcript: 'मेरी देखभाल वाली जानकारी कहाँ है', spokenReply: 'देखभाल की जानकारी खोल रही हूँ।' },
  { language: 'te', command: 'కేర్ అండ్ మెడ్స్ తెరువు', transcript: 'నా సంరక్షణ వివరాలు ఎక్కడ ఉన్నాయి', spokenReply: 'మీ సంరక్షణ వివరాలు తెరుస్తున్నాను.' },
])('streams $language first with Gemini enabled and records only after native recognition fails', async ({ language, command, transcript, spokenReply }) => {
  vi.stubGlobal('Audio', undefined)
  const { getUserMedia, track } = mockRecorder()
  const nativeStart = vi.spyOn(TestRecognition.prototype, 'start')
  vi.stubGlobal('SpeechRecognition', undefined)
  vi.stubGlobal('webkitSpeechRecognition', class extends TestRecognition {
    static available = vi.fn(async () => 'available')
  })
  const api = vi.fn(async (path) => {
    if (path === '/api/capabilities') return Response.json({ gemini: true })
    if (path === '/api/voice-intent') return Response.json({ transcript, intent: { action: 'navigateTab', tab: 'care', spokenReply } })
    return Response.json({ fallback: true })
  })
  vi.stubGlobal('fetch', api)
  let t
  await act(async () => { t = renderApp(language) })
  await act(async () => click(t('mic'), document.querySelector('.thumb-dock')))
  expect(nativeStart).toHaveBeenCalledOnce()
  expect(recognition.lang).toBe(`${language}-IN`)
  speak(command, false)
  expect(headline()).toBe(command)
  expect(document.querySelector('.segments [aria-pressed="true"]').textContent).toBe(t('payments'))
  speak(command)
  expect(document.querySelector('.segments [aria-pressed="true"]').textContent).toBe(t('care'))
  expect(getUserMedia).not.toHaveBeenCalled()
  await act(async () => recognition.onerror({ error: 'language-not-supported' }))
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true })
  await act(async () => {
    click(t('stopMic'), document.querySelector('.thumb-dock'))
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith('/api/voice-intent', expect.any(Object)))
  })
  const body = JSON.parse(api.mock.calls.find(([path]) => path === '/api/voice-intent')[1].body)
  expect(body).toMatchObject({ language, audioBase64: 'Y2xpcA==', mimeType: 'audio/webm' })
  expect(headline()).toBe(spokenReply)
  expect(document.querySelector('.segments [aria-pressed="true"]').textContent).toBe(t('care'))
  expect(track.stop).toHaveBeenCalledOnce()
})

it.each([
  { language: 'hi', payment: 'maine paanch hazaar pharmacy ko diye', yes: 'haan' },
  { language: 'te', payment: 'pharmacy ki aidhu velu kattanu', yes: 'sare' },
])('keeps native $language-IN and saves a Romanized payment with the key disabled', async ({ language, payment, yes }) => {
  const { getUserMedia } = mockRecorder()
  vi.stubGlobal('SpeechRecognition', undefined)
  vi.stubGlobal('webkitSpeechRecognition', class extends TestRecognition {
    static available = vi.fn(async () => 'available')
  })
  const api = vi.fn(async () => Response.json({ gemini: false }))
  vi.stubGlobal('fetch', api)
  let t
  await act(async () => { t = renderApp(language) })
  click(t('mic'), document.querySelector('.thumb-dock'))
  expect(recognition.lang).toBe(`${language}-IN`)
  expect(recognition.processLocally).toBe(true)
  speak(payment)
  speak(yes)
  expect(savedEntries()).toMatchObject([{ amount: 5000, recipient: 'pharmacy' }])
  expect(getUserMedia).not.toHaveBeenCalled()
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/api/capabilities'])
})

it('keeps a regional native session running when Gemini capabilities finish loading', async () => {
  const { getUserMedia } = mockRecorder()
  let finishCapabilities
  vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { finishCapabilities = resolve })))
  const abort = vi.spyOn(TestRecognition.prototype, 'abort')
  const t = renderApp('te')
  click(t('mic'), document.querySelector('.thumb-dock'))
  expect(recognition.lang).toBe('te-IN')
  expect(getUserMedia).not.toHaveBeenCalled()
  await act(async () => finishCapabilities(Response.json({ gemini: true })))
  expect(abort).not.toHaveBeenCalled()
  expect(getUserMedia).not.toHaveBeenCalled()
})

it.each(['en-IN', 'hi-IN', 'te-IN'])('offers a recorder handoff after two empty %s sessions', (locale) => {
  vi.useFakeTimers()
  const native = { start: vi.fn(), abort: vi.fn() }
  const onFailure = vi.fn(() => true)
  const received = vi.fn(() => false)
  const loop = createVoiceLoop({ recognition: native, onStatus: vi.fn(), onTranscript: vi.fn(), onHeard: received, onFailure })
  loop.setLanguage(locale)
  loop.start()
  native.onend()
  expect(onFailure).not.toHaveBeenCalled()
  vi.advanceTimersByTime(100)
  native.onresult({ results: [[{ transcript: 'unrecognized' }]] })
  native.onend()
  expect(onFailure).not.toHaveBeenCalled()
  vi.advanceTimersByTime(100)
  native.onerror({ error: 'no-speech' })
  native.onend()
  expect(onFailure).not.toHaveBeenCalled()
  vi.advanceTimersByTime(100)
  native.onend()
  expect(onFailure).toHaveBeenCalledExactlyOnceWith('empty-result')
  loop.dispose()
})

it.each([
  { language: 'hi', payment: '5000 सुरेश को दिए', confirm: 'हाँ', recipient: 'सुरेश' },
  { language: 'te', payment: '5000 సురేష్ కి ఇచ్చాను', confirm: 'అవును', recipient: 'సురేష్' },
])('automatically records the next $language payment turn and confirms it', async ({ language, payment, confirm, recipient }) => {
  vi.stubGlobal('SpeechRecognition', undefined)
  vi.stubGlobal('Audio', undefined)
  const { getUserMedia, finishClip, track } = mockRecorder()
  const turns = [payment, confirm]
  const api = vi.fn(async (path) => {
    if (path === '/api/capabilities') return Response.json({ gemini: true })
    if (path === '/api/voice-intent') return Response.json({ transcript: turns.shift() })
    return Response.json({ fallback: true })
  })
  vi.stubGlobal('fetch', api)
  let t
  await act(async () => { t = renderApp(language) })
  await act(async () => click(t('mic'), document.querySelector('.thumb-dock')))
  await act(async () => {
    finishClip()
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2))
  })
  expect(savedEntries()).toEqual([])
  await act(async () => {
    finishClip()
    await vi.waitFor(() => expect(savedEntries()).toMatchObject([{ amount: 5000, recipient }]))
  })
  const voiceCalls = api.mock.calls.filter(([path]) => path === '/api/voice-intent')
  expect(JSON.parse(voiceCalls[1][1].body)).toMatchObject({ language, caseContext: { pendingConfirmation: { action: 'payment' } } })
  expect(track.stop).toHaveBeenCalledTimes(2)
})

it('drops an active recorder clip before TTS and restarts capture after cooldown', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('SpeechRecognition', undefined)
  const { getUserMedia, track } = mockRecorder()
  const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: 'en-IN', localService: true }] }
  vi.stubGlobal('speechSynthesis', speech)
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
  const api = vi.fn(async () => Response.json({ gemini: true }))
  vi.stubGlobal('fetch', api)
  let t
  await act(async () => { t = renderApp('en', makeSample(translator('en'))) })
  await act(async () => click(t('mic'), document.querySelector('.thumb-dock')))
  const remove = document.querySelector('button[aria-label^="Delete ₹"]')
  await act(async () => remove.click())
  expect(track.stop).toHaveBeenCalledOnce()
  expect(track.stop.mock.invocationCallOrder[0]).toBeLessThan(speech.speak.mock.invocationCallOrder[0])
  const [utterance] = speech.speak.mock.lastCall
  act(() => {
    utterance.onend()
    vi.advanceTimersByTime(599)
  })
  expect(getUserMedia).toHaveBeenCalledOnce()
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(getUserMedia).toHaveBeenCalledTimes(2)
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/api/capabilities'])
})

it('waits for cloud audio and the cooldown before recording again and drops its transcribed echo', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('SpeechRecognition', undefined)
  const { getUserMedia, finishClip } = mockRecorder()
  const players = []
  vi.stubGlobal('Audio', class {
    constructor() { players.push(this) }
    play = vi.fn(async () => {})
    pause = vi.fn()
  })
  const turns = ['Paid 5000 at billing receipt 7777', 'No', 'Yup']
  vi.stubGlobal('fetch', vi.fn(async (path) => {
    if (path === '/api/capabilities') return Response.json({ gemini: true })
    if (path === '/api/speak') return Response.json({ audio: 'YXVkaW8=' })
    return Response.json({ transcript: turns.shift() })
  }))
  let t
  await act(async () => { t = renderApp('en') })
  await act(async () => click(t('mic'), document.querySelector('.thumb-dock')))
  await act(async () => {
    finishClip()
    await vi.waitFor(() => expect(players[0]?.play).toHaveBeenCalledOnce())
    await vi.advanceTimersByTimeAsync(500)
  })
  expect(getUserMedia).toHaveBeenCalledOnce()
  await act(async () => {
    players[0].onended()
    await vi.advanceTimersByTimeAsync(599)
  })
  expect(getUserMedia).toHaveBeenCalledOnce()
  await act(async () => vi.advanceTimersByTimeAsync(100))
  expect(getUserMedia).toHaveBeenCalledTimes(2)
  await act(async () => {
    finishClip()
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(3))
  })
  expect(savedEntries()).toEqual([])
  expect(document.querySelector('.stage-review')).toBeTruthy()
  await act(async () => {
    finishClip()
    await vi.waitFor(() => expect(savedEntries()).toMatchObject([{ amount: 5000, receipt: '7777' }]))
  })
})

it('ignores interim Close during a speaking alert and retains the on-screen dismissal', () => {
  const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: 'en-IN', localService: true }] }
  vi.stubGlobal('speechSynthesis', speech)
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
  const t = renderApp('en')
  click(t('mic'), document.querySelector('.thumb-dock'))
  click('Emergency 108', document.querySelector('.thumb-dock'))
  expect(dialog()).toBeTruthy()
  speak('Close', false)
  expect(dialog()).toBeTruthy()
  click(t('dismiss'), dialog())
  expect(dialog()).toBeNull()
  expect(speech.cancel).toHaveBeenCalled()
  speak('Close')
  expect(dialog()).toBeNull()
})

const cases = [
  { language: 'en', remove: 'Delete payment 2', no: 'No!', yes: 'Yeah', paid: 'I paid five thousand', skips: ['Next', 'Leave it', 'No receipt'] },
  { language: 'hi', remove: 'भुगतान २ मिटाएँ', no: 'नहीं।', yes: 'हाँ।', paid: 'मैंने पाँच हज़ार दिए', skips: ['छोड़ें', 'आगे', 'नहीं है'] },
  { language: 'te', remove: 'చెల్లింపు ౨ తొలగించండి', no: 'వద్దు!', yes: 'సరే', paid: 'నేను ఐదు వేలు చెల్లించాను', skips: ['వదిలేయండి', 'తర్వాత', 'లేదు'] },
]

it.each(cases)('cancels and confirms deletion by voice in $language', ({ language, remove, no, yes }) => {
  vi.useFakeTimers()
  const t = renderApp(language, makeSample(translator(language)))
  click(t('mic'), document.querySelector('.thumb-dock'))
  speak(remove)
  expect(dialog()?.querySelector('h2').textContent).toBe(t('deletePayment'))
  speak(no, false)
  expect(dialog()).toBeNull()
  expect(headline()).toBe(t('deletionCancelled'))
  speak(no)
  expect(dialog()).toBeNull()
  expect(headline()).toBe(t('deletionCancelled'))
  expect(savedEntries()).toHaveLength(3)
  act(() => vi.advanceTimersByTime(3500))
  expect(headline()).toBe(t('prompt'))
  act(() => {
    emit(remove)
    emit(yes)
  })
  expect(dialog()).toBeNull()
  expect(savedEntries().map(({ id }) => id)).toEqual(['sample-1', 'sample-3'])
})

it.each(cases)('skips the optional fields and saves an edited payment in $language', ({ language, yes, paid, skips }) => {
  const t = renderApp(language)
  click(t('mic'), document.querySelector('.thumb-dock'))
  act(() => {
    emit(paid)
    emit(t('payeeBilling'))
  })
  expect(question()).toBe(t('askPaymentHospital'))
  speak(skips[0])
  expect(question()).toBe(t('askPaymentName'))
  speak(skips[1])
  expect(question()).toBe(t('askPaymentReceipt'))
  speak(skips[2])
  expect(question()).toContain(t('askFunding'))
  expect([...dialog().querySelectorAll('input[maxlength="60"], input[maxlength="120"]')].map(({ value }) => value))
    .toEqual(['', '', ''])
  speak(t('fundingOwn'))
  expect(dialog()).toBeNull()
  speak('Edit')
  expect(dialog()?.querySelector('#payment-amount').value).toBe('5000')
  expect(dialog()?.querySelectorAll('select')[1].value).toBe('own')
  expect(savedEntries()).toEqual([])
  speak(yes)
  expect(dialog()).toBeNull()
  expect(savedEntries()).toEqual([
    expect.objectContaining({ amount: 5000, recipient: t('payeeBilling'), name: '', receipt: '', funding: 'own' }),
  ])
  expect(savedEntries()[0]).not.toHaveProperty('hospitalName')
})

it.each(cases)('speaks the next payment question and resumes the mic in $language', ({ language, paid, skips }) => {
  vi.useFakeTimers()
  const speech = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [{ lang: `${language}-IN`, localService: true }] }
  vi.stubGlobal('speechSynthesis', speech)
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
  const t = renderApp(language)
  click(t('mic'), document.querySelector('.thumb-dock'))
  const finishPrompt = (key) => {
    const [utterance] = speech.speak.mock.lastCall
    expect(utterance.text).toContain(t(key))
    act(() => {
      utterance.onend()
      vi.advanceTimersByTime(600)
    })
    expect(document.querySelector('.voice-status').textContent).toBe(t('listening'))
    act(() => vi.advanceTimersByTime(4400))
  }
  speak(paid)
  finishPrompt('askPaidTo')
  speak(t('payeeBilling'))
  finishPrompt('askPaymentHospital')
  speak(skips[0], false)
  speak(skips[0])
  finishPrompt('askPaymentName')
  expect(question()).toBe(t('askPaymentName'))
  speak(skips[1], false)
  speak(skips[1])
  finishPrompt('askPaymentReceipt')
  speak(skips[2], false)
  finishPrompt('askFunding')
})

it('uses the same confirmation aliases through the typed command fallback', () => {
  vi.stubGlobal('SpeechRecognition', undefined)
  const t = renderApp('en')
  const input = document.querySelector('input[placeholder="Type voice command..."]')
  const type = (text) => {
    input.value = text
    click(t('runCommand'), input.form)
  }
  type('Paid 5000 at billing receipt 7777')
  type('Know.')
  expect(dialog()?.querySelector('#payment-amount').value).toBe('5000')
  click(t('reviewPayment'), dialog())
  type('Yup!')
  expect(savedEntries()).toMatchObject([{ amount: 5000, receipt: '7777' }])
})

it('keeps the existing save and cancel actions for voice-entered cover amounts', () => {
  const t = renderApp('en')
  click(t('mic'), document.querySelector('.thumb-dock'))
  speak('Sum insured 500000')
  speak('Nope')
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].insured).toBe('')
  speak('Sum insured 500000')
  speak('Okay')
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).stays[0].insured).toBe('500000')
})

it('saves, reads and clears doctor instructions while keeping the textarea in sync', () => {
  const t = renderApp('en')
  click(t('mic'), document.querySelector('.thumb-dock'))
  speak('Doctor instructions: take Telma 40 after breakfast')
  const textarea = document.querySelector('textarea[name="doctorNote"]')
  expect(textarea.value).toBe('take Telma 40 after breakfast')
  expect(savedStay().doctorNote).toBe(textarea.value)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(textarea, 'Manual note')
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  click(t('saveDoctorNote'), textarea.form)
  expect(savedStay().doctorNote).toBe('Manual note')
  speak('Read doctor instructions')
  expect(headline()).toBe('Manual note')
  speak('Doctor said rest for 5 days')
  expect(textarea.value).toBe('rest for 5 days')
  speak('Clear doctor note')
  expect(savedStay().doctorNote).toBe('')
  expect(textarea.value).toBe('')
  expect(headline()).toBe(t('doctorNoteCleared'))
})

it('edits a numbered payment, reads the filtered ledger total and records cover and discharge figures', () => {
  const t = renderApp('en')
  click(t('mic'), document.querySelector('.thumb-dock'))
  speak('Apollo lab ki 1200 kattanu')
  speak('Yes')
  speak('Edit payment 1 to 2500')
  expect(savedEntries()[0].amount).toBe(1200)
  speak('Yes')
  expect(savedEntries()[0].amount).toBe(2500)
  speak('How much did I spend at Apollo?')
  expect(headline()).toBe('Total paid · ₹2,500')
  speak('Paid 400 to someone else')
  speak('Yes')
  speak('Show payments at Apollo')
  expect(document.querySelectorAll('.payment-slip')).toHaveLength(1)
  expect(headline()).toContain('Apollo')
  speak('Show all payments')
  expect(document.querySelectorAll('.payment-slip')).toHaveLength(2)
  speak('My insurance cover is 5 lakh and 1 lakh is already claimed')
  speak('Record a new claim of 2500')
  expect(savedStay()).toMatchObject({ insured: '500000', claimed: '102500' })
  expect(headline()).toContain('₹3,97,500')
  speak('Final bill is 58500 and hospital deducted 12000')
  expect(savedStay()).toMatchObject({ finalBill: '58500', deducted: '12000' })
  const location = { replace: vi.fn() }
  const open = vi.spyOn(window, 'open').mockReturnValue({ location })
  speak('Share summary on WhatsApp')
  expect(open).toHaveBeenCalledOnce()
  const url = location.replace.mock.lastCall[0]
  expect(url).toBe(document.querySelector('a[href^="https://wa.me/"]').href)
  expect(decodeURIComponent(url)).toContain('₹46,500')
  speak('Delete payment to Apollo')
  expect(dialog().textContent).toContain('Apollo lab')
  speak('Stop', false)
  speak('Stop')
  expect(dialog()).toBeNull()
  expect(savedEntries()).toHaveLength(2)
  expect(document.querySelector('.voice-status').textContent).toBe(t('listening'))
})

it('switches cases and recognition languages hands-free', () => {
  vi.useFakeTimers()
  const t = renderApp('en')
  click(t('mic'), document.querySelector('.thumb-dock'))
  speak('Create a new case for Mother')
  expect(savedStay().name).toBe('Mother')
  speak('Rename this case to Vishnu')
  expect(savedStay().name).toBe('Vishnu')
  speak('Load sample stay')
  expect(savedStay().id).toBe('sample')
  speak('Open Vishnu case')
  expect(savedStay().name).toBe('Vishnu')
  for (const [command, language] of [['Switch to Hindi', 'hi'], ['Speak in Telugu', 'te'], ['Switch to English', 'en']]) {
    speak(command)
    act(() => vi.advanceTimersByTime(100))
    expect(document.documentElement.lang).toBe(language)
    expect(recognition.lang).toBe(`${language}-IN`)
    expect(headline()).toBe(translator(language)('languageChanged'))
  }
})

it('immediately cancels the camera, a photo, an explanation, a keypad, and an alert', async () => {
  const sample = makeSample(translator('en'))
  sample.entries[0].photo = 'data:image/jpeg;base64,photo'
  const t = renderApp('en', sample)
  click(t('mic'), document.querySelector('.thumb-dock'))
  for (const command of ['Show receipt 1', 'Explain receipt 1', 'Scan prescription', 'Open camera']) {
    speak(command)
    expect(dialog()).not.toBeNull()
    speak('Cancel', false)
    expect(dialog()).toBeNull()
    speak('Cancel')
    await act(async () => {})
  }
  speak('Open cover')
  click(`${t('keypad')}`, document.querySelector('#stay-view'))
  expect(dialog()).not.toBeNull()
  speak('No', false)
  expect(dialog()).toBeNull()
  speak('No')
  speak('Having chest pain')
  expect(dialog()).not.toBeNull()
  speak('Wrong', false)
  expect(dialog()).toBeNull()
})
