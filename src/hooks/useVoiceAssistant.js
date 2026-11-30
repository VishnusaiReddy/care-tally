import { useEffect, useEffectEvent, useRef, useState } from 'react'

const SPEECH_COOLDOWN = 250
const PERMISSION_ERRORS = new Set(['not-allowed', 'service-not-allowed'])

export function createVoiceLoop({ recognition, synthesis, makeUtterance, onStatus, onTranscript, onHeard,
  shouldShowTranscript = () => true, localSpeech = false }) {
  let assistantActive = false
  let running = false
  let pausing = false
  let blocked = false
  let processed = 0
  let retryDelay = 0
  let resumeAt = 0
  let timer
  let reply = null
  let lang = 'en-IN'

  const idleStatus = () => blocked ? 'micBlocked' : recognition ? 'ready' : 'unsupported'
  const report = (status) => onStatus({ status, assistantActive })

  function schedule(delay) {
    clearTimeout(timer)
    if (assistantActive) timer = setTimeout(begin, Math.max(delay, resumeAt - Date.now()))
  }

  function begin() {
    if (!assistantActive || running || reply) return
    if (synthesis?.speaking || synthesis?.pending || Date.now() < resumeAt) return schedule(SPEECH_COOLDOWN)
    processed = 0
    recognition.lang = lang
    running = true
    try {
      recognition.start()
    } catch (error) {
      running = false
      if (['NotAllowedError', 'SecurityError'].includes(error.name)) {
        block()
      } else {
        recover()
        schedule(retryDelay)
      }
    }
  }

  function pause() {
    if (!running || pausing) return
    pausing = true
    recognition.abort()
  }

  function block() {
    assistantActive = false
    blocked = true
    clearTimeout(timer)
    report('micBlocked')
  }

  function recover() {
    retryDelay = Math.min(retryDelay ? retryDelay * 2 : 500, 4000)
    report('voiceFailed')
  }

  function play() {
    if (running || !reply || reply.started) return
    const current = reply
    current.started = true
    function finish() {
      if (reply !== current) return
      reply = null
      resumeAt = Date.now() + SPEECH_COOLDOWN
      report(assistantActive ? 'startingMic' : idleStatus())
      schedule(SPEECH_COOLDOWN)
    }
    current.utterance.onend = finish
    current.utterance.onerror = finish
    try {
      synthesis.speak(current.utterance)
    } catch {
      finish()
    }
  }

  if (recognition) {
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onstart = () => {
      if (assistantActive && !pausing && !reply) report('listening')
    }
    recognition.onresult = (event) => {
      if (!assistantActive) return
      // A bare transcript event is a standalone snapshot, without the browser's cumulative result metadata.
      const standalone = event.resultIndex === undefined && event.results[0]?.isFinal === undefined
      const start = standalone ? 0 : Math.max(processed, event.resultIndex ?? 0)
      const results = Array.from(event.results).slice(start)
      const interimIndex = results.findIndex((result) => result.isFinal === false)
      const newFinals = interimIndex === -1 ? results : results.slice(0, interimIndex)
      const final = newFinals.map((result) => result[0].transcript).join(' ').trim()
      if (!standalone) processed = start + newFinals.length
      if (pausing || reply) {
        // Recognition can deliver a final result after abort() has been requested.
        if (final) onHeard(final, true, true)
        return
      }
      const heard = results.map((result) => result[0].transcript).join(' ').trim()
      if (!heard) return
      retryDelay = 0
      if (shouldShowTranscript(heard)) onTranscript({ text: heard, interim: interimIndex !== -1 })
      if (interimIndex !== -1) onHeard(heard, false)
      if (final && assistantActive && !pausing && !reply) onHeard(final, true)
    }
    recognition.onerror = ({ error }) => {
      if (!assistantActive || pausing) return
      if (PERMISSION_ERRORS.has(error)) block()
      else if (['language-not-supported', 'audio-capture'].includes(error)) {
        stop()
        report('unsupported')
      } else if (error !== 'no-speech' && error !== 'aborted') recover()
    }
    recognition.onend = () => {
      running = false
      pausing = false
      if (reply) play()
      else if (assistantActive) {
        if (!retryDelay) report('startingMic')
        schedule(retryDelay || 100)
      }
    }
  }

  function stop() {
    assistantActive = false
    clearTimeout(timer)
    const wasSpeaking = reply?.started
    reply = null
    if (wasSpeaking) {
      synthesis.cancel()
      resumeAt = Date.now() + SPEECH_COOLDOWN
    }
    pause()
    report(idleStatus())
  }

  return {
    start() {
      if (!recognition || assistantActive) return
      assistantActive = true
      blocked = false
      retryDelay = 0
      report(reply ? 'speaking' : 'startingMic')
      begin()
    },
    stop,
    setLanguage(value) {
      if (value === lang) return
      lang = value
      if (assistantActive && !reply) {
        report('startingMic')
        if (running) pause()
        else begin()
      }
    },
    speak(text, voiceLanguage = lang) {
      if (!synthesis || !makeUtterance || !text) return false
      const voices = synthesis.getVoices().filter((voice) => !localSpeech || voice.localService)
      const preferred = voices.find((voice) => voice.lang.toLowerCase() === voiceLanguage.toLowerCase())
        ?? voices.find((voice) => voice.lang.split('-')[0] === voiceLanguage.split('-')[0])
      if (localSpeech && !preferred) return false
      const utterance = makeUtterance(text)
      utterance.lang = voiceLanguage
      utterance.rate = 0.9
      if (preferred) utterance.voice = preferred
      const wasSpeaking = reply?.started
      reply = { utterance, started: false }
      clearTimeout(timer)
      if (wasSpeaking) synthesis.cancel()
      report('speaking')
      pause()
      play()
      return true
    },
    dispose() {
      if (recognition) recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null
      stop()
    },
  }
}

export function useVoiceAssistant({ lang, onHeard, shouldShowTranscript }) {
  const recognition = useRef(null)
  const loop = useRef(null)
  const [state, setState] = useState({ status: 'unsupported', assistantActive: false })
  const [availability, setAvailability] = useState(null)
  const [transcript, setTranscript] = useState(null)
  const latestVoiceHandlerRef = useRef(onHeard)
  latestVoiceHandlerRef.current = onHeard
  const showTranscript = useEffectEvent((text) => shouldShowTranscript?.(text) ?? true)

  useEffect(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
    const engine = Recognition ? new Recognition() : null
    recognition.current = engine && 'processLocally' in engine ? engine : null
    if (recognition.current) recognition.current.processLocally = true
    const assistant = createVoiceLoop({
      recognition: recognition.current,
      synthesis: window.speechSynthesis,
      makeUtterance: window.SpeechSynthesisUtterance && ((text) => new window.SpeechSynthesisUtterance(text)),
      onStatus: setState,
      onTranscript: setTranscript,
      onHeard: (text, final, negativeOnly) => latestVoiceHandlerRef.current(text, final, negativeOnly),
      shouldShowTranscript: (text) => showTranscript(text),
      localSpeech: true,
    })
    loop.current = assistant
    return () => {
      assistant.dispose()
      recognition.current = null
      loop.current = null
    }
  }, [])

  useEffect(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!recognition.current) return
    let current = true
    const assistant = loop.current
    assistant.stop()
    function ready(locale) {
      if (!current) return
      setAvailability({ language: lang, locale: locale || null })
    }
    if (typeof Recognition.available !== 'function') {
      ready(lang)
    } else {
      const alternatives = lang === 'en-IN' ? [lang, 'en-US'] : [lang]
      Promise.all(alternatives.map(async (locale) => ({
        locale, status: await Recognition.available({ langs: [locale], processLocally: true }),
      }))).then((options) => {
        if (!current) return
        const installed = options.find(({ status }) => status === 'available')
        if (installed) return ready(installed.locale)
        const downloadable = options.find(({ status }) => status === 'downloadable')
        setAvailability({ language: lang, locale: null, downloadable: downloadable?.locale })
      }).catch(() => ready(null))
    }
    return () => { current = false }
  }, [lang])

  useEffect(() => {
    if (availability?.language === lang && availability.locale) loop.current?.setLanguage(availability.locale)
  }, [availability, lang])

  async function installOfflineVoice() {
    const locale = availability?.downloadable
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!locale || typeof Recognition?.install !== 'function') return
    try {
      if (!await Recognition.install({ langs: [locale], processLocally: true })) return
      setAvailability((current) => current?.language === lang ? { language: lang, locale } : current)
    } catch { /* The typed command fallback stays available. */ }
  }

  const supported = availability?.language === lang && Boolean(availability.locale)
    && !['unsupported', 'micBlocked', 'voiceFailed'].includes(state.status)
  return {
    ...state,
    status: availability?.locale ? state.status : 'unsupported',
    transcript,
    supported,
    installable: availability?.language === lang && Boolean(availability.downloadable),
    installOfflineVoice,
    start: () => { if (supported) loop.current?.start() },
    stop: () => loop.current?.stop(),
    speak: (text) => loop.current?.speak(text, lang),
    clearTranscript: () => setTranscript(null),
  }
}
