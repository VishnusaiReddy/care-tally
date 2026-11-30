# Care Tally

A local ledger for family care payments, medicines, prescriptions and lab reports in India. The browser stores case data and runs the command parser and OCR without an account or API key.

## Quick start

### Mode A — Zero-Key Offline Mode

From the repository root, start Docker and run:

```sh
docker compose up --build
```

Open [Care Tally on localhost:8080](http://localhost:8080). A fresh clone needs no `.env` file. If you previously configured Gemini, leave `GEMINI_API_KEY` blank in both your shell and `.env` to use this mode.

After the first build downloads the dependencies, the ledger, local command parser, and bundled OCR work offline. Offline speech recognition requires a compatible browser and an on-device language pack. Offline readback uses an installed local voice.

### Mode B — Optional Gemini API Mode

```sh
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env`. Set `GEMINI_API_KEY` in `.env` to your [Google AI Studio API key](https://aistudio.google.com/apikey), then run `docker compose up --build` and open [Care Tally on localhost:8080](http://localhost:8080).

This enables Gemini 2.5 Flash interpretation of unmatched text commands and short microphone recordings, plus optional readback and document explanations. The key is read only on the server. The three enhancement endpoints return HTTP 200 with `{"fallback":true}` when the key is blank or a Gemini request fails.

### Deploy on Vercel

Import the repository as a Vite project and deploy. Leave the key unset for zero-key mode. To enable Gemini, open **Project Settings → Environment Variables**, add `GEMINI_API_KEY` as a server-side variable for the desired environments, and redeploy. [Vercel environment variable documentation](https://vercel.com/docs/environment-variables)

### Local development without Docker

Use Node.js 20.19+ or 22.12+.

```sh
npm ci
npm run dev
npm test
npm run build
```

Vite writes the production build to `dist/`. Serve that directory on HTTPS for microphone and camera access, or run `npm run preview` on localhost.

## Use the voice assistant

Choose English, हिन्दी, or తెలుగు. Tap **Mic** and grant the browser permission. In streaming mode, speak directly or prefix a command with “Hey Care Tally.” “No,” “Cancel,” and “Close” interrupt the readback and dismiss the current prompt or dialog as soon as the browser recognizes them. “Skip” advances a skippable payment question on interim speech. Give other answers after the prompt finishes. Say “Stop listening” to turn off the mic.

English, Hindi, and Telugu all start with streaming browser recognition when available. With Gemini configured, the app switches to recording when native recognition is unsupported, fails, or ends twice without a transcript. In recording mode, tap Mic to send the clip early or pause after speaking to send it automatically. Recording starts again after the readback when a dialog needs a follow-up answer. Microphone and camera permissions require localhost or HTTPS on browsers that enforce secure contexts.

| Task | Say |
| --- | --- |
| Log an advance | “Paid 5000 to Suresh” or “Paid 15000 advance at counter 2 receipt 1234.” The assistant reads back the digits. Say “Yes” after the readback to save or “No” to clear the draft. |
| Edit a ledger entry | “Edit payment 2 to 2500,” “Delete payment to Suresh,” or “Undo last payment.” For a new payment preview, say “Edit” to change it. |
| Work with receipts | “Open camera,” “Capture,” then “Payment 1” in the chooser. “Show receipt 1” opens the photo. “Explain the pharmacy receipt” reads back extracted amounts. |
| Care profile and medicines | “Hospital Apollo Hospitals,” “Doctor Dr. Rao,” “Save care profile,” “Add medicine Telma 40 30 tablets 1 daily,” or “How many tablets of Telma are left?” |
| Doctor notes and documents | “Doctor said rest for 5 days,” “Append to the doctor instructions: follow up on Friday,” “Read doctor instructions,” “Scan prescription,” “Hey give me my blood report,” or “Explain my latest report.” |
| Payment summaries | Say “Total paid today,” “How much paid this week” for the last seven IST calendar dates, “Paid this month,” or “Summary” for the case total. |
| Filter or hear the ledger | “Show payments at Apollo,” “How much did I spend this week at Apollo?” or “Show all payments.” |
| Track cover | “My insurance cover is 5 lakh and 1 lakh is already claimed,” “Record a new claim of 2500,” or “Check cover.” |
| Read schemes | “Open schemes.” The assistant reads the PM-JAY and Ayushman Vay Vandana summaries and directs you to the official portal to confirm eligibility. |
| Reconcile a bill | “Final bill 58500 and advance deducted 12000” or “Discharge check.” The gap is `logged advances − hospital deduction`. A positive gap means logged advances are higher. A negative gap means the hospital deduction is higher. |
| Scan and share discharge | “Scan final bill,” “Capture,” then “Upload.” Review the amount readback and say “Yes” to apply it. “Share summary on WhatsApp” opens the draft. |
| Change cases or languages | “List my cases,” “Create a new case for Mother,” “Rename this case to Vishnu,” “Load Sample Stay,” or “Speak in Telugu.” |

Hindi examples include “पाँच हज़ार दिए” or “paanch hazaar diye”. Telugu examples include “ఐదు వేలు చెల్లించాను” or “aidhu velu kattanu”. The local parser also accepts “cover choodandi”, “blood report chupinchu”, and replies such as “haan”, “nahin”, “avunu”, and “vaddu”.

## Tap and keypad fallbacks

- **Load Sample Stay** restores the fictional case to its defaults. Its three payments total ₹15,800: ₹10,000 of own money on 27 Nov (CT-041), ₹5,000 from insurance on 28 Nov (CT-052), and an ₹800 pharmacy payment from own money on 29 Nov (no receipt). The final bill is ₹58,500 and the hospital deducted ₹12,000. **+ New Case** keeps another stay separate.
- The keypad works without microphone permission. When both capture paths are unavailable, **Type voice command...** uses the same parser, including inside dialogs. Payments above ₹1,000 stay **UNVERIFIED** until a receipt photo is attached. A receipt reference alone leaves the stamp in place.
- **Care & Meds** keeps the hospital, doctor, medicines and document photos with their case. Refill estimates use the recorded stock and tablets per day starting on the date the medicine was added.
- Each unverified payment has camera and file-picker controls. A browser camera prompt can require manual approval. If camera access is unavailable, choose an existing photo from the file picker.
- Optional bill-summary OCR looks for labels such as `Grand total` and `Advances deducted`. Review and confirm the extracted amounts before applying them.
- **Share to WhatsApp** opens a text draft with entries, proof status, reconciliation and contacts. **Wipe All Local Data** clears stays, photos and language preferences after confirmation.

## Data and browser behavior

- Stay data and compressed receipt photos are saved in browser local storage. Stay timestamps are displayed in IST. The app has no cross-device sync. Clearing browser storage deletes the ledger.
- **Explain Receipt** shows line items and totals extracted from an attached receipt photo, along with the ledger's photo verification status. The app bundles the English, Hindi, and Telugu OCR models and processes photos on the device. OCR works best with clear, upright receipts in the selected language.
- Voice uses the browser’s speech engine when available and prefers its on-device mode. The optional Gemini mode uses the microphone recorder where supported. Spoken replies prefer an installed device voice for the selected language. Document OCR uses the bundled English, Hindi or Telugu model for the active language.
- With Gemini configured, unmatched commands and recorded clips send case context to Gemini. It includes the active tab and dialog, all cases, payment IDs and indices, photo availability, cover and discharge figures, care profiles, doctor notes, medicine details, and document titles. Document explanations send selected OCR lines separately. Photo image bytes stay on the device.
- WhatsApp receives the counter card’s text when opened. Receipt image files stay on the device.
- Red-flag phrases trigger a full-screen emergency call prompt. Distress phrases open the Tele-MANAS prompt. Call buttons open the device dialler where available.

## Voice coverage inventory

| File or component | Interactive coverage |
| --- | --- |
| `src/App.jsx` · Header, live card, dock, tabs | Language, case list and switch, case naming and deletion, sample reset, payment entry and preview, keypad, Mic, emergency and distress alert dismissal, and tab navigation. Starting the microphone for the first time uses the browser permission flow. |
| `src/App.jsx` · Dialogs | Payment review, amount keypad, receipt assignment, document naming, bill scan review, photo viewer, and payment, case, care-item and wipe confirmations. Global cancellation clears the active interaction and interrupts playback. |
| `src/Views.jsx` · Payments | Add, edit, undo, delete and clear payments, attach and retake receipts, view or explain receipt photos, and filter or read ledger totals by period, hospital or category. |
| `src/Views.jsx` · Cover, Counter, LocalNote | Set insurance and claimed amounts, record claims, read remaining cover and individual schemes, open the official portal, set discharge figures, review bill scans, hear reconciliation and contacts, open WhatsApp, and confirm or cancel a local-data wipe. |
| `src/CareView.jsx` · Profile, Notes, Medicines, Locker | Fill and save profile fields, edit or delete a saved profile, dictate or append doctor instructions, read or clear notes, manage medicines and read stock or reminders, and capture, name, find, view or explain saved documents. |
| `src/ReceiptCamera.jsx`, `src/ReceiptExplanation.jsx`, `DocumentExplanation` | Capture, retake, upload, assign, cancel, expand and read receipt OCR text, or repeat or simplify a document explanation. Browsers can require a tap to open or operate the system file picker. |
| `src/ui.jsx` · Shared controls | Dialog Mic and typed fallback, photo input, amount fields and digits, case menu and name editor, and payment category, payee, hospital, patient name, receipt and funding controls. |
| `src/hooks/useVoiceAssistant.js` | Streaming speech, interim cancellation and skip, recording fallback, media cleanup and reply interruption. |
| `src/utils/speech.js`, `src/utils/voiceReplies.js`, `src/utils/careIntent.mjs` | Local command parsing, document synonyms and recency, multilingual confirmation aliases, and validation of optional Gemini care intents. |
| `src/utils/payment.js`, `src/utils/categories.js`, `src/utils/stay.js`, `src/utils/live.js` | Shared guided fields, category and payee mapping, case and payment lookup, ledger periods, persistence and photo handling. |
| `src/utils/reconcile.js`, `src/utils/care.js`, `src/utils/ocr.js`, `src/utils/receipt.js` | Shared money validation, discharge calculation, care dates and stock calculations, and local OCR and receipt readback. |
| `src/main.jsx`, `src/i18n.js`, `src/styles.css`, `src/data/schemes.json` | App entry point, translated labels and prompts, mobile control layout, and scheme content. |
| `server.js`, `api.mjs` | Shared Gemini and zero-key routes and the standalone Node HTTP entry point used in Docker. |
| `tests/` | `api-fallback.test.js` covers zero-key, text and audio routing. `voice-confirmations.test.jsx` covers live dialog transitions and barge-in. `voice-replies.test.js` checks aliases. `voice-workflows.test.js` checks offline language routing and document lookup. |
| Tests in `src/` | `case-counter.test.jsx`, `case-management.test.jsx` and `case-names.test.jsx` verify case and discharge behavior. `live-card.test.jsx` covers the dock and end-to-end voice UI. `care.test.js`, `receipt.test.js` and `reconcile.test.js` cover care data, OCR summaries, calculations and streaming recognition. |
