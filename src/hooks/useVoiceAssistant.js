import { useEffect, useEffectEvent, useRef, useState } from 'react'

const SPEECH_COOLDOWN = 250
const PERMISSION_ERRORS = new Set(['not-allowed', 'service-not-allowed'])

export function createVoiceLoop({ recognition, synthesis, makeUtterance, onStatus, onTranscript, onHeard }) {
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
      if (!assistantActive || pausing || reply) return
      const results = Array.from(event.results).slice(processed)
      const interimIndex = results.findIndex((result) => !result.isFinal)
      const newFinals = interimIndex === -1 ? results : results.slice(0, interimIndex)
      const heard = results.map((result) => result[0].transcript).join(' ').trim()
      if (!heard) return
      retryDelay = 0
      onTranscript({ text: heard, interim: interimIndex !== -1 })
      if (interimIndex !== -1) onHeard(heard, false)
      processed += newFinals.length
      const final = newFinals.map((result) => result[0].transcript).join(' ').trim()
      if (final && assistantActive && !pausing && !reply) onHeard(final, true)
    }
    recognition.onerror = ({ error }) => {
      if (!assistantActive || pausing) return
      if (PERMISSION_ERRORS.has(error)) block()
      else if (error !== 'no-speech' && error !== 'aborted') recover()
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
      if (!synthesis || !makeUtterance || !text) return
      const utterance = makeUtterance(text)
      utterance.lang = voiceLanguage
      utterance.rate = 0.9
      const voices = synthesis.getVoices()
      const preferred = voices.find((voice) => voice.lang.toLowerCase() === voiceLanguage.toLowerCase())
        ?? voices.find((voice) => voice.lang.split('-')[0] === voiceLanguage.split('-')[0])
      if (preferred) utterance.voice = preferred
      const wasSpeaking = reply?.started
      reply = { utterance, started: false }
      clearTimeout(timer)
      if (wasSpeaking) synthesis.cancel()
      report('speaking')
      pause()
      play()
    },
    dispose() {
      if (recognition) recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null
      stop()
    },
  }
}

export function useVoiceAssistant({ lang, onHeard }) {
  const recognition = useRef(null)
  const loop = useRef(null)
  const supported = typeof window !== 'undefined' && Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition)
  const [state, setState] = useState({ status: supported ? 'ready' : 'unsupported', assistantActive: false })
  const [transcript, setTranscript] = useState(null)
  const deliver = useEffectEvent(onHeard)

  useEffect(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
    recognition.current = Recognition ? new Recognition() : null
    const assistant = createVoiceLoop({
      recognition: recognition.current,
      synthesis: window.speechSynthesis,
      makeUtterance: window.SpeechSynthesisUtterance && ((text) => new window.SpeechSynthesisUtterance(text)),
      onStatus: setState,
      onTranscript: setTranscript,
      onHeard: (text, final) => deliver(text, final),
    })
    loop.current = assistant
    return () => {
      assistant.dispose()
      recognition.current = null
      loop.current = null
    }
  }, [])

  useEffect(() => {
    loop.current?.setLanguage(lang)
  }, [lang])

  return {
    ...state,
    transcript,
    supported,
    start: () => loop.current?.start(),
    stop: () => loop.current?.stop(),
    speak: (text) => loop.current?.speak(text),
    clearTranscript: () => setTranscript(null),
  }
}
