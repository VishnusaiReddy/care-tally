# Care Tally

A voice-driven inpatient payment ledger for Indian hospital stays. Built with React, Vite and Tailwind CSS. It runs in the browser without a backend, account, or API key.

## Run locally

Use Node.js 20.19+ or 22.12+.

```sh
npm ci
npm run dev
npm test
npm run build
```

Vite writes the production build to `dist/`. Serve that directory on HTTPS for microphone and camera access, or run `npm run preview` on localhost.

## Use the voice assistant

Choose English, हिन्दी, or తెలుగు. Tap **Mic** once and grant the browser permission. Once active, speak directly or prefix a command with “Hey Care Tally.” Wait until the assistant finishes speaking before giving the next command. Say “Stop listening” to turn it off.

| Task | Say |
| --- | --- |
| Log an advance | “Paid 5000 to Suresh” or “Paid 15000 advance at counter 2 receipt 1234.” The assistant reads back the digits. Say “Yes” after the readback to save or “No” to clear the draft. |
| Attach receipt proof | “Open camera,” then “Capture” after the camera-ready prompt. Say “Retake” or “Upload” after the preview prompt. Upload attaches the image locally to the latest payment above ₹1,000 without photo proof. Say “Open camera for receipt 1234” to pick a specific slip. |
| Hear your ledger | “Open payments” or “Show ledger.” |
| Check cover | “Set sum insured five lakh and claimed one lakh” or “Check cover.” The remaining sum insured is the arithmetic difference. |
| Read schemes | “Open schemes.” The assistant reads the PM-JAY and Ayushman Vay Vandana summaries and directs you to the official portal to confirm eligibility. |
| Reconcile a bill | “Final bill 58500 and advance deducted 12000” or “Discharge check.” The gap is `logged advances − hospital deduction`. A positive gap means logged advances are higher. A negative gap means the hospital deduction is higher. |

Hindi examples include “पाँच हज़ार दिए”, “कवर देखें”, and “कैमरा खोलें”. Telugu examples include “ఐదు వేలు చెల్లించాను”, “కవర్ చూడండి”, and “కెమెరా తెరవండి”.

## Tap and keypad fallbacks

- **Load Sample Stay** restores the fictional case to its defaults each time. Its three advances total ₹15,800: ₹10,000 on 27 Nov (CT-041), ₹5,000 on 28 Nov (CT-052), and ₹800 on 29 Nov (no receipt). The final bill is ₹58,500 and the hospital deducted ₹12,000. **+ New Case** keeps another stay separate.
- The keypad works without microphone permission. Payments above ₹1,000 stay **UNVERIFIED** until a receipt photo is attached. A receipt reference alone leaves the stamp in place.
- Each unverified payment has camera and file-picker controls. A browser camera prompt can require manual approval. If camera access is unavailable, choose an existing photo from the file picker.
- Optional bill-summary OCR looks for labels such as `Grand total` and `Advances deducted`. Review and confirm the extracted amounts before applying them.
- **Share to WhatsApp** opens a text draft with entries, proof status, reconciliation and contacts. **Wipe All Local Data** clears stays, photos and language preferences after confirmation.

## Data and browser behavior

- Stay data and compressed receipt photos are saved in browser local storage. Stay timestamps are displayed in IST. The app has no cross-device sync. Clearing browser storage deletes the ledger.
- Bill photos are processed in a local Tesseract.js worker. The first scan can fetch public OCR engine and English language assets. OCR works best with clear, upright bills using English labels and printed numerals.
- Recognition uses the browser’s Web Speech API with `en-IN`, `hi-IN`, or `te-IN`. The browser may send audio to its speech service. Spoken replies use the speech voices available on the device and pause recognition until the reply finishes. Google Fonts are fetched when available, with system fallbacks.
- WhatsApp receives the counter card’s text when opened. Receipt image files stay on the device.
- Red-flag phrases trigger a full-screen emergency call prompt. Distress phrases open the Tele-MANAS prompt. Call buttons open the device dialler where available.
