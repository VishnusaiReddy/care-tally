import { normalizeDigits, parseIndianAmount } from './reconcile'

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

export async function scanBill(file, signal) {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('Unsupported image')
  const [{ createWorker }, { default: workerPath }] = await Promise.all([
    import('tesseract.js'), import('tesseract.js/dist/worker.min.js?url'),
  ])
  signal.throwIfAborted()
  const worker = await createWorker('eng', 1, { workerPath })
  const stop = () => { void worker.terminate() }
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', stop, { once: true })
    const text = await Promise.race([
      worker.recognize(file).then(({ data }) => data.text),
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    ])
    const lines = normalizeDigits(text).split(/\r?\n/u)
    return {
      finalBill: extractField(lines, /\b(?:final bill(?: total)?|grand total|total bill(?: amount)?|gross bill(?: amount)?)\b/iu),
      deducted: extractField(lines, /\b(?:advances? deducted(?: by (?:the )?hospital)?|hospital deductions?|advance adjustment|less\s*[:\-]?\s*advance)\b/iu),
    }
  } finally {
    signal.removeEventListener('abort', stop)
    if (!signal.aborted) await worker.terminate()
  }
}
