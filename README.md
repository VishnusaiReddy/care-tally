# Care Tally

A local ledger for family care payments, medicines, prescriptions and lab reports in India. The browser stores case data and runs the command parser and OCR without an account or API key.

## Quick start

### Mode A — Zero-Key Offline Mode

From the repository root, start Docker and run:

```sh
docker compose up --build
```

Open [Care Tally on localhost:8080](http://localhost:8080). A fresh clone needs no `.env` file. If you previously configured Gemini, leave `GEMINI_API_KEY` blank in both your shell and `.env` to use this mode.

After the first build downloads the dependencies, the ledger, typed commands, and bundled OCR work offline. Offline voice requires a compatible browser, an installed on-device language pack, and an installed local voice for spoken replies.

### Mode B — Optional Gemini API Mode

```sh
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env`. Set `GEMINI_API_KEY` in `.env` to your [Google AI Studio API key](https://aistudio.google.com/apikey), then run `docker compose up --build` and open [Care Tally on localhost:8080](http://localhost:8080).

This enables optional Gemini voice intent interpretation for Care & Meds, text-to-speech for reminders, and document explanation. The key is read only on the server. The three enhancement endpoints return HTTP 200 with `{"fallback":true}` when the key is blank or a Gemini request fails.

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

Choose English, हिन्दी, or తెలుగు. Tap **Mic** once and grant the browser permission. Once active, speak directly or prefix a command with “Hey Care Tally.” Wait until the assistant finishes speaking before giving the next command. Say “Stop listening” to turn it off.

| Task | Say |
| --- | --- |
| Log an advance | “Paid 5000 to Suresh” or “Paid 15000 advance at counter 2 receipt 1234.” The assistant reads back the digits. Say “Yes” after the readback to save or “No” to clear the draft. |
| Attach receipt proof | Say “Open camera,” capture or choose a photo, then tap a payment or say “Payment 1” in the chooser. A receipt reference in the camera command highlights a matching payment. |
| Care profile and medicines | Say “Open care,” “Hospital Apollo Hospitals,” “Doctor Dr. Rao,” or “Add medicine Telma 40 30 tablets 1 daily.” |
| Payment summaries | Say “Total paid today,” “How much paid this week” for the last seven IST calendar dates, “Paid this month,” or “Summary” for the case total. |
| Hear your ledger | “Open payments” or “Show ledger.” |
| Check cover | “Set sum insured five lakh and claimed one lakh” or “Check cover.” The remaining sum insured is the arithmetic difference. |
| Read schemes | “Open schemes.” The assistant reads the PM-JAY and Ayushman Vay Vandana summaries and directs you to the official portal to confirm eligibility. |
| Reconcile a bill | “Final bill 58500 and advance deducted 12000” or “Discharge check.” The gap is `logged advances − hospital deduction`. A positive gap means logged advances are higher. A negative gap means the hospital deduction is higher. |

Hindi examples include “पाँच हज़ार दिए”, “कवर देखें”, and “कैमरा खोलें”. Telugu examples include “ఐదు వేలు చెల్లించాను”, “కవర్ చూడండి”, and “కెమెరా తెరవండి”.

## Tap and keypad fallbacks

- **Load Sample Stay** restores the fictional case to its defaults. Its three payments total ₹15,800: ₹10,000 of own money on 27 Nov (CT-041), ₹5,000 from insurance on 28 Nov (CT-052), and an ₹800 pharmacy payment from own money on 29 Nov (no receipt). The final bill is ₹58,500 and the hospital deducted ₹12,000. **+ New Case** keeps another stay separate.
- The keypad works without microphone permission. When on-device recognition is unavailable, **Type voice command...** uses the same parser. Payments above ₹1,000 stay **UNVERIFIED** until a receipt photo is attached. A receipt reference alone leaves the stamp in place.
- **Care & Meds** keeps the hospital, doctor, medicines and document photos with their case. Refill estimates use the recorded stock and tablets per day starting on the date the medicine was added.
- Each unverified payment has camera and file-picker controls. A browser camera prompt can require manual approval. If camera access is unavailable, choose an existing photo from the file picker.
- Optional bill-summary OCR looks for labels such as `Grand total` and `Advances deducted`. Review and confirm the extracted amounts before applying them.
- **Share to WhatsApp** opens a text draft with entries, proof status, reconciliation and contacts. **Wipe All Local Data** clears stays, photos and language preferences after confirmation.

## Data and browser behavior

- Stay data and compressed receipt photos are saved in browser local storage. Stay timestamps are displayed in IST. The app has no cross-device sync. Clearing browser storage deletes the ledger.
- **Explain Receipt** shows line items and totals extracted from an attached receipt photo, along with the ledger's photo verification status. The app serves the Tesseract.js engine and English model with the frontend and processes photos on the device. OCR works best with clear, upright receipts using English labels and printed numerals.
- Voice input requires browser support for on-device speech recognition and an installed language pack. Spoken replies and medicine reminders use an installed device voice for the selected language. Document OCR uses the bundled English, Hindi or Telugu model for the active language.
- Optional Gemini requests send the relevant Care & Meds command, selected OCR lines, or reminder text to Gemini.
- WhatsApp receives the counter card’s text when opened. Receipt image files stay on the device.
- Red-flag phrases trigger a full-screen emergency call prompt. Distress phrases open the Tele-MANAS prompt. Call buttons open the device dialler where available.
