import { useEffect, useEffectEvent, useRef, useState } from 'react'

const SPEECH_COOLDOWN = 250
const PERMISSION_ERRORS = new Set(['not-allowed', 'service-not-allowed'])
const RECORDER_ERRORS = new Set([...PERMISSION_ERRORS, 'network', 'language-not-supported', 'audio-capture'])
const RECORDING_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
const EMPTY_SESSION_LIMIT = 2

export function createVoiceLoop({ recognition, synthesis, makeUtterance, onStatus, onTranscript, onHeard, onFailure,
  shouldShowTranscript = () => true, localSpeech = false }) {
  let assistantActive = false
  let running = false
  let pausing = false
  let blocked = false
  let processed = 0
  let heardTranscript = false
  let emptySessions = 0
  let consumedInterim = -1
  let speechInterim = -1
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
    if (!assistantActive || running) return
    if (Date.now() < resumeAt) return schedule(SPEECH_COOLDOWN)
    processed = 0
    heardTranscript = false
    consumedInterim = -1
    speechInterim = -1
    recognition.lang = lang
    running = true
    try {
      recognition.start()
    } catch (error) {
      running = false
      if (onFailure?.('start-failed')) {
        stop()
      } else if (['NotAllowedError', 'SecurityError'].includes(error.name)) {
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
    try {
      recognition.abort()
    } catch {
      running = false
      pausing = false
      schedule(100)
    }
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
    if (!reply || reply.started) return
    const current = reply
    current.started = true
    function finish() {
      if (reply !== current) return
      reply = null
      resumeAt = Date.now() + SPEECH_COOLDOWN
      report(assistantActive ? (running ? 'listening' : 'startingMic') : idleStatus())
      if (!running) schedule(SPEECH_COOLDOWN)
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
      if (!standalone) processed = start + newFinals.length
      for (const [offset, result] of newFinals.entries()) {
        const index = start + offset
        const final = result[0].transcript.trim()
        if (final && index !== consumedInterim && assistantActive) deliver(final, true, index === speechInterim)
      }
      if (interimIndex === -1 || !assistantActive) return
      const index = start + interimIndex
      if (consumedInterim === index) return
      if (reply) speechInterim = index
      const interim = results.slice(interimIndex).map((result) => result[0].transcript).join(' ').trim()
      if (interim && deliver(interim, false) === true && index >= processed) consumedInterim = index
    }
    recognition.onerror = ({ error }) => {
      if (!assistantActive || pausing) return
      if (RECORDER_ERRORS.has(error) && onFailure?.(error)) stop()
      else if (PERMISSION_ERRORS.has(error)) block()
      else if (['language-not-supported', 'audio-capture'].includes(error)) {
        stop()
        report('unsupported')
      } else if (error !== 'no-speech' && error !== 'aborted') recover()
    }
    recognition.onend = () => {
      const endedNormally = !pausing
      running = false
      pausing = false
      if (assistantActive) {
        if (heardTranscript) emptySessions = 0
        else if (endedNormally && !reply) {
          emptySessions += 1
          if (emptySessions >= EMPTY_SESSION_LIMIT && onFailure?.('empty-result')) return stop()
        }
        if (!retryDelay && !reply) report('startingMic')
        schedule(retryDelay || 100)
      }
    }
  }

  function deliver(text, final, duringSpeech = false) {
    heardTranscript = true
    retryDelay = 0
    const interruptOnly = Boolean(pausing || reply || duringSpeech)
    if (!interruptOnly && shouldShowTranscript(text)) onTranscript({ text, interim: !final })
    return interruptOnly ? onHeard(text, final, true) : onHeard(text, final)
  }

  function interrupt() {
    if (!reply) return
    reply = null
    synthesis.cancel()
    if (assistantActive) {
      report(running ? 'listening' : 'startingMic')
      if (!running) schedule(0)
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
      emptySessions = 0
      report(reply ? 'speaking' : 'startingMic')
      begin()
    },
    stop,
    setLanguage(value) {
      if (value === lang) return
      lang = value
      emptySessions = 0
      if (assistantActive) {
        if (!reply) report('startingMic')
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
      if (wasSpeaking) synthesis.cancel()
      report('speaking')
      play()
      return true
    },
    interrupt,
    isSpeaking: () => Boolean(reply),
    dispose() {
      if (recognition) recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null
      stop()
    },
  }
}

function releaseRecording(session) {
  clearTimeout(session.timeout)
  clearInterval(session.silence)
  session.stream?.getTracks().forEach((track) => track.stop())
  if (session.audioContext) void session.audioContext.close().catch(() => {})
}

function watchSilence(session, finish) {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext
  if (!AudioContext) return
  try {
    const context = new AudioContext()
    session.audioContext = context
    void context.resume().catch(() => {})
    const analyser = context.createAnalyser()
    context.createMediaStreamSource(session.stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    let lastVoice = null
    session.silence = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      if (samples.some((sample) => Math.abs(sample) > 0.035)) lastVoice = Date.now()
      else if (lastVoice !== null && Date.now() - lastVoice >= 950) finish()
    }, 100)
  } catch { /* The recording time limit also works without Web Audio. */ }
}

export function useVoiceAssistant({ lang, geminiAvailable, onAudio, onHeard, shouldShowTranscript, shouldContinueAudio }) {
  const recognition = useRef(null)
  const loop = useRef(null)
  const recording = useRef(null)
  const serverReply = useRef(null)
  const [recordingStatus, setRecordingStatus] = useState(null)
  const [state, setState] = useState({ status: 'unsupported', assistantActive: false })
  const [availability, setAvailability] = useState(null)
  const [transcript, setTranscript] = useState(null)
  const [captureUnavailable, setCaptureUnavailable] = useState(false)
  const latestVoiceHandlerRef = useRef(onHeard)
  latestVoiceHandlerRef.current = onHeard
  const latestAudioHandler = useRef(onAudio)
  latestAudioHandler.current = onAudio
  const continueAudio = useRef(shouldContinueAudio)
  continueAudio.current = shouldContinueAudio
  const showTranscript = useEffectEvent((text) => shouldShowTranscript?.(text) ?? true)
  const canRecord = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)
  const canRecordWithGemini = canRecord && geminiAvailable

  function interrupt() {
    loop.current?.interrupt()
    const reply = serverReply.current
    serverReply.current = null
    reply?.controller.abort()
    reply?.audio?.pause()
  }

  function speak(text, locale = lang) {
    interrupt()
    if (loop.current?.speak(text, locale)) return true
    if (!geminiAvailable || !window.Audio || !text) return false
    const controller = new AbortController()
    const reply = { controller, audio: null }
    serverReply.current = reply
    void fetch('/api/speak', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: locale.split('-')[0] }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(17_000)]),
    }).then(async (response) => {
      const { audio } = response.ok ? await response.json() : {}
      if (controller.signal.aborted || !audio) return
      const player = new window.Audio(`data:audio/wav;base64,${audio}`)
      reply.audio = player
      await new Promise((resolve) => {
        player.onended = player.onerror = resolve
        controller.signal.addEventListener('abort', resolve, { once: true })
        player.play().catch(resolve)
      })
    }).catch(() => {}).finally(() => {
      if (serverReply.current === reply) serverReply.current = null
    })
    return true
  }

  function abortRecording(update = true) {
    const session = recording.current
    if (!session) return
    recording.current = null
    session.controller.abort()
    if (session.recorder?.state === 'recording') session.recorder.stop()
    releaseRecording(session)
    if (update) setRecordingStatus(null)
  }

  async function startRecording() {
    if (recording.current) return
    const session = { controller: new AbortController(), chunks: [], locale: lang }
    recording.current = session
    interrupt()
    setRecordingStatus('startingMic')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (recording.current !== session) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      session.stream = stream
      setCaptureUnavailable(false)
      const preferred = RECORDING_TYPES.find((type) => window.MediaRecorder.isTypeSupported?.(type))
      const recorder = new window.MediaRecorder(stream, { audioBitsPerSecond: 64000, ...(preferred && { mimeType: preferred }) })
      session.recorder = recorder
      recorder.ondataavailable = ({ data }) => { if (data.size) session.chunks.push(data) }
      recorder.onerror = () => {
        if (recording.current !== session) return
        abortRecording()
        setRecordingStatus('voiceFailed')
      }
      recorder.onstop = async () => {
        if (recording.current !== session) return
        releaseRecording(session)
        session.audioContext = null
        session.stream = null
        setRecordingStatus('transcribing')
        try {
          const mimeType = String(recorder.mimeType || session.chunks[0]?.type || preferred || 'audio/webm').split(';')[0].trim() || 'audio/webm'
          const blob = new Blob(session.chunks, { type: mimeType })
          if (!blob.size || blob.size > 1_000_000) throw new Error('Invalid recording')
          const encoded = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result.split(',')[1])
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(blob)
          })
          if (recording.current === session) {
            const handled = await latestAudioHandler.current({ audioBase64: encoded, mimeType, language: session.locale.split('-')[0] }, session.controller.signal)
            if (handled && recording.current === session && continueAudio.current) {
              session.followUp = true
              const deadline = Date.now() + 17_000
              const resume = () => {
                if (recording.current !== session) return
                if (!continueAudio.current?.()) return abortRecording()
                if (Date.now() < deadline && (serverReply.current || loop.current?.isSpeaking())) {
                  session.timeout = setTimeout(resume, 100)
                  return
                }
                recording.current = null
                void startRecording()
              }
              session.timeout = setTimeout(resume, SPEECH_COOLDOWN)
            }
          }
        } catch {
          if (recording.current === session) setRecordingStatus('voiceFailed')
        } finally {
          if (recording.current === session && !session.followUp) {
            recording.current = null
            setRecordingStatus((status) => status === 'voiceFailed' ? status : null)
          }
        }
      }
      const finish = () => { if (recorder.state === 'recording') recorder.stop() }
      recorder.start()
      setRecordingStatus('listening')
      session.timeout = setTimeout(finish, 8000)
      watchSilence(session, finish)
    } catch (error) {
      if (recording.current !== session) return
      abortRecording()
      setCaptureUnavailable(true)
      setRecordingStatus(error.name === 'NotAllowedError' ? 'micBlocked' : 'voiceFailed')
    }
  }

  const fallBackToRecorder = useEffectEvent(() => {
    if (!canRecordWithGemini) return false
    void startRecording()
    return true
  })

  useEffect(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
    try { recognition.current = Recognition ? new Recognition() : null } catch { recognition.current = null }
    if (recognition.current && 'processLocally' in recognition.current) recognition.current.processLocally = true
    const assistant = createVoiceLoop({
      recognition: recognition.current,
      synthesis: window.speechSynthesis,
      makeUtterance: window.SpeechSynthesisUtterance && ((text) => new window.SpeechSynthesisUtterance(text)),
      onStatus: setState,
      onTranscript: setTranscript,
      onHeard: (text, final, negativeOnly) => latestVoiceHandlerRef.current(text, final, negativeOnly || Boolean(serverReply.current?.audio)),
      onFailure: () => fallBackToRecorder(),
      shouldShowTranscript: (text) => !serverReply.current?.audio && showTranscript(text),
      localSpeech: true,
    })
    loop.current = assistant
    assistant.stop()
    return () => {
      assistant.dispose()
      abortRecording(false)
      interrupt()
      recognition.current = null
      loop.current = null
    }
  }, [])

  const cancelOldRecording = useEffectEvent(() => {
    if (recording.current && recording.current.locale !== lang) abortRecording()
  })
  useEffect(() => { cancelOldRecording() }, [lang])

  useEffect(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!recognition.current) return
    let current = true
    const assistant = loop.current
    assistant.setLanguage(lang)
    function ready(locale) {
      if (!current) return
      assistant.setLanguage(locale || lang)
      setAvailability({ language: lang, locale: locale || null })
    }
    if (!recognition.current.processLocally || typeof Recognition.available !== 'function') {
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
        assistant.setLanguage(lang)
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

  const nativeAvailable = Boolean(recognition.current)
  const supported = nativeAvailable || canRecordWithGemini
  function start() {
    setRecordingStatus(null)
    if (nativeAvailable) {
      loop.current?.setLanguage(availability?.language === lang && availability.locale || lang)
      loop.current?.start()
    } else if (canRecordWithGemini) void startRecording()
    else setRecordingStatus('voiceFailed')
  }
  function stop() {
    abortRecording()
    interrupt()
    setRecordingStatus(null)
    loop.current?.stop()
  }
  return {
    ...state,
    assistantActive: state.assistantActive || ['startingMic', 'listening', 'transcribing'].includes(recordingStatus),
    status: recordingStatus ?? (state.status === 'speaking' || nativeAvailable ? state.status : canRecordWithGemini ? 'ready' : 'unsupported'),
    transcript,
    supported,
    typedFallback: (!nativeAvailable || ['unsupported', 'micBlocked', 'voiceFailed'].includes(state.status))
      && (!canRecordWithGemini || captureUnavailable),
    installable: availability?.language === lang && Boolean(availability.downloadable),
    installOfflineVoice,
    start,
    stop,
    cancelCapture: () => abortRecording(),
    toggle() {
      if (recording.current?.recorder?.state === 'recording') return recording.current.recorder.stop()
      if (recording.current || state.assistantActive) return stop()
      start()
    },
    interrupt,
    speak,
    clearTranscript: () => setTranscript(null),
  }
}
