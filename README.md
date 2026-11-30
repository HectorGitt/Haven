# Haven — Global Offline-First Spray Diary, PHI & Export MRL Compliance

**Live App:** [https://haven-spray-diary.web.app](https://haven-spray-diary.web.app) · **License:** Apache-2.0 · [![CI](https://github.com/HectorGitt/Haven/actions/workflows/ci.yml/badge.svg)](https://github.com/HectorGitt/Haven/actions/workflows/ci.yml)

Built with **Firebase AI Logic** (`InferenceMode.PREFER_ON_DEVICE` + `InferenceMode.ONLY_IN_CLOUD`), **Chrome Built-in Gemini Nano**, **Firestore Offline Persistence & Live Co-op Rooms**, **Firebase Remote Config**, **Firebase Authentication** (anonymous first, linkable to Google or phone), **Firebase App Check** (`reCAPTCHA Enterprise`), **Cloud Functions for Firebase**, **Firebase Cloud Messaging**, **Firebase Performance Monitoring**, **Google Cloud Error Reporting**, **Google Maps Platform** (Maps Static satellite + Weather API) and **Cloud Text-to-Speech**.

---

## The Problem
Every crop sprayed with an insecticide, fungicide, or herbicide has two mandatory legal clocks printed on its container label:
1. **Worker Re-Entry Interval (REI):** How many hours farmworkers must stay out of the field after spraying to avoid acute exposure.
2. **Pre-Harvest Interval (PHI) & Destination Maximum Residue Limits (MRLs):** How many days a grower must wait before picking so residues degrade below legal limits—and whether that active ingredient is permitted in the destination market (e.g., EU EFSA `0.01 mg/kg` default MRLs or US EPA food tolerances).

**Why compliance breaks down in the real world:**
- Fields, orchards, and rural cooperatives sit in **cellular dead zones**, so cloud-only apps fail where spraying actually happens.
- Paper notebooks get lost or filled in from memory the night before an audit—causing premature harvests, **residue stacking** from repeated back-to-back sprays, and **rejected 20-ton export containers** when one non-compliant smallholder lot contaminates a shared cooperative load.
- Conversely, generic AI farming chatbots are unsafe: **an LLM hallucinating chemical dosages or waiting days can harm people or ruin a harvest.**

---

## The Solution: *"The AI Reads the Note. The Label Sets the Date."*
**Haven** strictly separates *messy human input understanding* (Hybrid AI) from *safety-critical compliance math* (deterministic code + sourced product labels):

1. **Records Only — Zero Dosage or Spray Advice:** Haven never tells anyone what to spray or how much. Growers speak, type, or photograph the bottle they used; plain TypeScript computes every safe harvest date and worker re-entry window, and **nothing enters the diary without explicit grower confirmation**.
2. **Hybrid Routing (`Firebase AI Logic`):**
   - **On-Device (`InferenceMode.PREFER_ON_DEVICE` · Gemini Nano):** Parses everyday notes in English, Spanish, French, Portuguese, regional slang, and hurried field typos locally at `$0.00` cloud cost and `0 B` network traffic using a deliberately minimal 5-field JSON `responseConstraint` schema.
   - **Cloud Escalation (`InferenceMode.ONLY_IN_CLOUD` · Cloud Gemini + `Schema.object`):** Splits multi-product tank-mix notes into individual plot entries and writes executive buyer compliance summaries.
   - **Dead-Zone Queue → Human Review:** Notes (and bottle photos) captured with zero signal are stored locally and automatically audited by Cloud Gemini when connectivity returns, landing in a grower confirmation queue (`ReviewQueue`) rather than auto-writing to the diary.
   - **Safety Net, Not a Third Engine:** When neither Gemini Nano nor signal is available (e.g., a budget phone in airplane mode), plain matching drafts the note so the diary never stops working, and anything hard waits for Cloud Gemini. On its own it scores `25/25` on the multi-region benchmark and `19/20` on unseen held-out field notes, escalating the 1 unknown brand rather than guessing.
3. **Multimodal Bottle Label Reader + Grower's Farm Shelf:**
   - Photograph a pesticide container (`PREFER_ON_DEVICE` image input → Cloud Gemini fallback). AI *only transcribes* printed text; deterministic code matches against **32 EPA/manufacturer-cited active ingredients**, refusing brand/ingredient conflicts, non-pesticides, and fuzzy guesses on printed labels.
   - For bottles outside the reference table, growers can confirm the waiting period printed on their physical label to save it to their private **Farm Shelf** (explicitly badged `From your bottle label` and held from automatic export clearance).
4. **Repeat-Spray Stacking & Factual GPS Rain Checks:**
   - Detects back-to-back applications of the same active ingredient or IRAC/FRAC mode-of-action class within 14 days (residue stacking & resistance warning).
   - Queries Open-Meteo when GPS is pinned to report **factual spray-day rainfall (`mm`)** without inventing formulation rainfastness claims.
5. **Farm Yard Home, Live REI Keep-Out Clock & 21-Day Harvest Calendar:**
   - The home screen is the farm itself: one tile per plot, scaled by hectare area and coloured by status (Ready / Wait / Export alert), with live minute-by-minute Worker Keep-Out (REI) countdowns and a 21-day harvest unlock calendar.
   - With signal, each pinned plot shows its **satellite view** (Maps Static API, browser key restricted by referrer). Offline, the tiles fall back to drawn crop rows, so the layout never depends on the network.
6. **Field Weather, Read-Aloud & Harvest-Day Reminders (Cloud Functions, `europe-west1`):**
   - **`weather`** callable (App Check enforced): Google **Weather API** current conditions plus the next 12 hours for the farm's location. The farm card shows rain chance and millimetres in the next 6 hours and points the farmer to the *rainfast time printed on their label*; Haven never decides whether to spray. The server key lives in Secret Manager; the last reading is cached on the phone for offline use.
   - **`speak`** callable: **Cloud Text-to-Speech** reads each plot's verdict aloud ("North Block, tomato. Do not harvest yet. 3 days left. Safe from 2 December.") for farmers who would rather listen than read. Offline it falls back to the phone's own voice (`speechSynthesis`).
   - **`harvestReminders`** (scheduled hourly): at **7 am in each phone's own time zone**, sends a **Firebase Cloud Messaging** web push on the morning a plot clears its strictest waiting period, flagging export restrictions. **`confirmReminders`** sends an immediate "reminders are on" notification so the farmer sees it work on their phone. Device tokens live under `users/{uid}/devices`, writable only by their owner.
7. **Live Multi-Device Co-op Gate & Scannable Crate QR Passports (`/verify/{id}`):**
   - Share a 6-character Co-op code across member phones and the packhouse desk (`Firestore onSnapshot`) to screen shared shipments against `EU export`, `US buyer`, `Organic`, or `Local market` rules.
   - **Roles, enforced by the security rules:** the room's creator is its **manager** (renames the room, changes roles, removes members); members who join with the code are **growers** (share their own plots); a manager can make anyone an **inspector** (packhouse, buyer or auditor: reads every lot, publishes nothing). Knowing a room's code is not enough to read its lots: only members can.
   - Print real ISO QR crate labels (`qrcode-generator`) that open a zero-login `/verify/{id}` check page recomputing harvest readiness *for today* backed by a **SHA-256 chain digest** over every confirmed spray record.

8. **A Live Label Table, Checked Against the EU Registry:**
   - Every waiting period comes from the **label table in Firestore** (`label_products`), written only by Cloud Functions and read live by every phone (`onSnapshot`, cached offline). A correction reaches open phones without an app update; the copy built into the app is the floor for a first launch with no signal.
   - Each week **`refreshEuLabels`** streams the **EU Pesticides Database** (European Commission, DG SANTE, CC BY 4.0): approval status for all **1,486 EU active substances** and the **9,288 maximum residue levels** currently in force on Haven's crops, through a reviewed name and crop-code mapping (never fuzzy matching). Unchanged rows are skipped, withdrawn rows are deleted, and an incomplete download writes nothing.
   - The registry can only make a label stricter. It caught two that the reviewed table still cleared for export: **spinetoram** and **spirotetramat**, both withdrawn by the EU in 2024. Haven now holds EU export for them and says why. Phones sync only the 32 labels; the wider EU data stays on the server for on-demand lookups.

---

## Built to Run for Real
Haven is built as a product farmers can rely on, not a demo:

- **No diary is ever stranded on a phone.** A record saved before the grower has an account (first use with no signal) or whose upload failed is kept as unsent and sent automatically when signal returns. Merging a phone's copy with the server never drops unsent work ([tests/sync.test.ts](tests/sync.test.ts)).
- **Room for the offline queue.** Notes and label photos saved with no signal live in IndexedDB, not ~5 MB `localStorage`, and Haven asks the browser to keep its storage persistent.
- **Save your diary to an account.** Growers start anonymous (no sign-up, works offline) and can link that same account to **Google** or a **phone number**, so the diary survives a lost or reset phone. Signing in on a new phone brings that phone's records into the existing account; sample plots are never copied.
- **Your data, your call.** *Download my data* exports the diary, Farm Shelf and offline notes as JSON. *Delete my account and data* runs the `deleteMyAccount` function: diary, shelf, reminder devices, crate passports, co-op lots in every room, then the sign-in account itself, in an order that is safe to retry.
- **Knowing when it breaks.** Uncaught errors are reported (message, stack and page only, never notes or locations) to **Google Cloud Error Reporting** through `reportClientError`; a crashed screen shows a reload button instead of a blank page; **Performance Monitoring** tracks load and network timings on real phones.
- **Cost and abuse limits.** `weather`, `speak` and `reportClientError` enforce per-grower hourly limits ([functions/limits.js](functions/limits.js)) on top of App Check.
- **Operations runbook.** Sign-in providers, SMS fraud protection, budget alerts, AI rate limits, failure alerts and Firestore backups: [docs/operations.md](docs/operations.md).

---

## Empirical Findings from Testing Gemini Nano on CPU
While testing Chrome's built-in Gemini Nano on an integrated-GPU laptop, we captured several real failure modes and hardened [src/engine/extraction.ts](src/engine/extraction.ts) + [tests/safety.test.ts](tests/safety.test.ts) around them:
- Nano occasionally returned `"sprayDate": "today"` or `"-1"` on notes saying *"yesterday"* or *"10 days ago"* → Haven rejects non-ISO dates and prioritizes deterministic relative-date resolution on-device.
- Nano copied the primary spray into `additionalItems` when asked to split notes → Haven trimmed `NANO_JSON_SCHEMA` to 5 core fields (cutting CPU token latency) and routes multi-product tank mixes to Cloud Gemini.
- Naive sentence-wide fuzzy matching once turned `"supply shed"` into a product → Haven restricts typo matching to isolated tokens of length `>= 5` and verifies in `npm test` that ordinary English words never resolve to a chemical.
- Nano flagged the plain one-product note *"Sprayed Karate on the tomatoes yesterday, North Block."* as "may cover more than one spray" in every take → on the device, code overrules that flag only when the note names exactly one known product and has no word that could join a second (*and, with, plus, then, mix* and their Spanish, French and Portuguese forms); anything else still goes to the cloud.

---

## Quick Start & Verification

```bash
# 1. Install dependencies
npm install

# 2. Lint, typecheck, and run the safety, extraction, held-out and sync tests
npm run lint && npm run typecheck && npm test

# 3. Start local dev server
npm run dev

# 4. Production build (injects precache asset hashes into dist/sw.js)
npm run build
```

### Tests and CI
Every push runs [GitHub Actions](.github/workflows/ci.yml): lint, typecheck, unit tests, Cloud Functions tests and the production build, plus three emulator suites (they need Java 21 locally):

```bash
# Security rules: owner-only diary, co-op roles, public-but-unlistable passports, read-only labels and EU data
npx firebase-tools emulators:exec --only firestore --project demo-haven "npm run test:rules"

# Account deletion removes all of one grower's data and none of anyone else's;
# the label table and EU import write, skip and delete exactly what they should
npm ci --prefix functions
npx firebase-tools emulators:exec --only firestore,auth --project demo-haven "npm run test:emulator"

# End-to-end: two browsers share a co-op room; the manager makes the grower an inspector
VITE_USE_EMULATORS=true VITE_FIREBASE_API_KEY=demo-api-key VITE_FIREBASE_PROJECT_ID=demo-haven \
  VITE_FIREBASE_AUTH_DOMAIN=demo-haven.firebaseapp.com VITE_FIREBASE_APP_ID=1:000000000000:web:0000000000000000 \
  npm run build
npx firebase-tools emulators:exec --only auth,firestore --project demo-haven "npm run test:e2e"
```

### Firebase & Chrome Gemini Nano Setup
1. Copy `.env.example` to `.env.local` and add your Firebase Web App config (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, etc.).
2. In Firebase Console → Authentication → Sign-in method, enable **Anonymous**, plus **Google** and **Phone** for "Save your diary" (see [docs/operations.md](docs/operations.md) for the SMS region policy).
3. Provision Firebase AI Logic & deploy rules, indexes, Remote Config and the app:
   ```bash
   npx -y firebase-tools@latest init ailogic
   npx tsx scripts/remoteconfig-template.ts
   npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes,remoteconfig,hosting
   ```
4. Optional Google APIs (each feature hides itself when its key is missing):
   - **Satellite fields:** a browser key restricted to the *Maps Static API* and your site's referrers → `VITE_MAPS_BROWSER_KEY`.
   - **Harvest-day reminders:** Firebase console → Project settings → Cloud Messaging → Web Push certificates → `VITE_FIREBASE_VAPID_KEY`.
   - **Weather & read-aloud (Cloud Functions, Blaze plan):** enable the *Weather API* and *Cloud Text-to-Speech API*, store a server key restricted to the Weather API as a secret, then deploy:
     ```bash
     npx -y firebase-tools@latest functions:secrets:set MAPS_SERVER_KEY
     npx -y firebase-tools@latest deploy --only functions
     ```
     For the label table and the weekly EU import, set an operator token and load the table once:
     ```bash
     npx -y firebase-tools@latest functions:secrets:set LABELS_ADMIN_TOKEN   # 32+ random characters
     curl -X POST -H "Authorization: Bearer $LABELS_ADMIN_TOKEN" -d '{}' https://<region>-<project>.cloudfunctions.net/refreshLabelTableNow
     curl -X POST -H "Authorization: Bearer $LABELS_ADMIN_TOKEN" -d '{}' "https://<region>-<project>.cloudfunctions.net/refreshLabelTableNow?source=eu"
     ```
     The default compute service account needs `Cloud Datastore User` and `Firebase Cloud Messaging API Admin` for the reminder functions. Function helpers are tested with `npm run test:functions`.
5. For local App Check development (`VITE_FIREBASE_APPCHECK_DEBUG=true`), register the debug token under **Firebase Console → App Check → Apps → Manage debug tokens**.
6. In Chrome Desktop, check `chrome://on-device-internals` (or enable `chrome://flags/#prompt-api-for-gemini-nano` and `#optimization-guide-on-device-model`), then click **Get on-device AI** in Haven's top bar.
