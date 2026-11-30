import { normalizeDigits, parseIndianAmount } from './reconcile'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import englishModel from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import hindiModel from '@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz?url'
import teluguModel from '@tesseract.js-data/tel/4.0.0_best_int/tel.traineddata.gz?url'

const models = { en: ['eng', englishModel], hi: ['hin', hindiModel], te: ['tel', teluguModel] }

function extractField(lines, labels) {
  const values = new Set()
  for (const line of lines) {
    const label = line.match(labels)
    if (!label) continue
    const tail = line.slice(label.index + label[0].length)
    const value = tail.match(/^\s*(?:[:=–-]\s*)?(?:₹|Rs\.?\s*|INR\s*)?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:\/?-)?\s*$/iu)
    const amount = value && parseIndianAmount(value[1])
    if (amount !== null) values.add(amount)
  }
  return values.size === 1 ? String([...values][0]) : ''
}

export async function readPhotoText(photo, signal, language = 'en') {
  const { createWorker } = await import('tesseract.js')
  const [code, model] = models[language] ?? models.en
  const langPath = new URL('.', new URL(model, window.location.href)).href
  signal.throwIfAborted()
  let cancel
  let rejectWorker
  const aborted = new Promise((_, reject) => { cancel = () => reject(signal.reason) })
  const workerFailed = new Promise((_, reject) => { rejectWorker = reject })
  signal.addEventListener('abort', cancel, { once: true })
  const starting = createWorker(code, 1, {
    workerPath, corePath, langPath, workerBlobURL: false, cacheMethod: 'none', errorHandler: rejectWorker,
  })
  try {
    const worker = await Promise.race([starting, aborted, workerFailed])
    const { data: result } = await Promise.race([worker.recognize(photo), aborted, workerFailed])
    return result.text
  } finally {
    signal.removeEventListener('abort', cancel)
    void starting.then((worker) => worker.terminate(), () => {})
  }
}

export async function scanBill(file, signal, language = 'en') {
  const supported = typeof file === 'string' ? /^data:image\/(?:jpeg|png|webp);base64,/iu.test(file)
    : file.type.startsWith('image/') && file.type !== 'image/svg+xml'
  if (!supported) throw new Error('Unsupported image')
  const lines = normalizeDigits(await readPhotoText(file, signal, language)).split(/\r?\n/u)
  return {
    finalBill: extractField(lines, /\b(?:final bill(?: total)?|grand total|total bill(?: amount)?|gross bill(?: amount)?)\b|अंतिम बिल(?: की कुल राशि)?|చివరి బిల్లు(?: మొత్తం)?/iu),
    deducted: extractField(lines, /\b(?:advances? deducted(?: by (?:the )?hospital)?|hospital deductions?|advance adjustment|less\s*[:\-]?\s*advance)\b|अस्पताल की कटौती|ఆసుపత్రి తగ్గించిన అడ్వాన్సులు/iu),
  }
}
