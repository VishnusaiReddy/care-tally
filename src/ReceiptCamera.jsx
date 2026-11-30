import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'
import { Camera, RotateCcw, Upload } from 'lucide-react'
import { Modal, PhotoInput } from './ui'
import { imageSnapshot, money, receiptPhoto } from './utils/stay'

const prompts = {
  opening: 'cameraOpening', live: 'cameraReady', preview: 'cameraPreview', unavailable: 'cameraUnavailable',
}

export default function ReceiptCamera({ ref, t, target, transcript, onClose, onPrompt, onUpload, onPhotoReady, documentType, billScan }) {
  const [state, setState] = useState({ phase: 'opening' })
  const [error, setError] = useState(null)
  const current = useRef(state)
  const stream = useRef(null)
  const video = useRef(null)
  const request = useRef(0)
  const fileInput = useRef(null)

  function phasePrompt(phase) {
    return documentType && phase !== 'opening' ? `${prompts[phase]}Document` : prompts[phase]
  }

  function releaseVideo() {
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
    if (video.current) video.current.srcObject = null
  }

  function transition(phase, image) {
    if (phase === 'preview' && onPhotoReady) return onPhotoReady(image)
    const next = { phase, image }
    current.current = next
    setState(next)
    setError(null)
    if (phase !== 'opening') onPrompt(phasePrompt(phase))
  }

  function reportError(key, speak = onPrompt) {
    setError(key)
    speak(key)
  }

  async function openVideo() {
    const ticket = ++request.current
    releaseVideo()
    transition('opening')
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      if (ticket !== request.current || !video.current) {
        media.getTracks().forEach((track) => track.stop())
        return
      }
      stream.current = media
      video.current.srcObject = media
    } catch {
      if (ticket === request.current) transition('unavailable')
    }
  }

  const startVideo = useEffectEvent(openVideo)
  useEffect(() => {
    void startVideo()
    return () => {
      request.current += 1
      releaseVideo()
    }
  }, [])

  function capture() {
    if (current.current.phase !== 'live') return
    try {
      const image = imageSnapshot(video.current, video.current.videoWidth, video.current.videoHeight)
      transition('preview', image)
    } catch {
      reportError('photoError')
    }
  }

  function retake() {
    if (current.current.phase === 'preview' && stream.current?.getVideoTracks().some((track) => track.readyState === 'live')) {
      transition('live')
    } else {
      void openVideo()
    }
  }

  async function prepareFile(file) {
    const ticket = request.current
    try {
      const image = await receiptPhoto(file)
      if (ticket === request.current) transition('preview', image)
    } catch {
      if (ticket === request.current) reportError('photoError')
    }
  }

  function upload() {
    const image = current.current.image
    if (!image || current.current.phase !== 'preview') return
    const issue = onUpload(image)
    if (issue) reportError(issue)
  }

  useImperativeHandle(ref, () => ({
    phase: () => current.current.phase,
    capture, retake, upload,
    choosePhoto: () => {
      if (!fileInput.current) return false
      if (navigator.userActivation && !navigator.userActivation.isActive) return false
      fileInput.current.click()
      return true
    },
    hint: () => onPrompt(phasePrompt(current.current.phase)),
  }))

  const { phase, image } = state
  return <Modal title={t(billScan ? 'scan' : documentType ?? 'camera')} t={t} onClose={onClose}>
    {!documentType && !billScan && <p className="camera-target">{onPhotoReady ? t('cameraChooseAfter') : target ? t('photoTarget', { amount: money.format(target.amount) }) : t('noPhotoTarget')}
      {target?.receipt && <span className="numeric"> · {target.receipt}</span>}
    </p>}
    {transcript && <p className="live-prompt">{transcript}</p>}
    <video className="camera-image" ref={video} autoPlay muted playsInline hidden={!['opening', 'live'].includes(phase)}
      onCanPlay={() => {
        if (stream.current && current.current.phase === 'opening') transition('live')
      }} aria-label={t('camera')} />
    {phase === 'preview' && <img className="camera-image" src={image} alt={t(phasePrompt('preview'))} />}
    <p className="camera-instruction">{t(error ?? phasePrompt(phase))}</p>
    <div className="dialog-actions">
      {phase === 'live' && <button className="action solid" type="button" onClick={capture}><Camera size={18} aria-hidden="true" />{t('capture')}</button>}
      {phase === 'preview' && <>
        <button className="action" type="button" onClick={retake}><RotateCcw size={18} aria-hidden="true" />{t('retake')}</button>
        <button className="action solid" type="button" onClick={upload}><Upload size={18} aria-hidden="true" />{t('upload')}</button>
      </>}
      {phase === 'unavailable' &&
        <button className="action" type="button" onClick={retake}><RotateCcw size={18} aria-hidden="true" />{t('retake')}</button>
      }
      {phase !== 'preview' && <PhotoInput inputRef={fileInput} className="action" label={t('choosePhoto')} onFile={prepareFile} />}
    </div>
  </Modal>
}
