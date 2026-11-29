# Haven — Global Offline-First Spray Diary, PHI & Export MRL Compliance

**Live App:** [https://haven-spray-diary.web.app](https://haven-spray-diary.web.app) · **License:** Apache-2.0

Built with **Firebase AI Logic** (`InferenceMode.PREFER_ON_DEVICE` + `InferenceMode.ONLY_IN_CLOUD`), **Chrome Built-in Gemini Nano**, **Firestore Offline Persistence & Live Co-op Rooms**, **Firebase Remote Config**, **Firebase Anonymous Auth**, and **Firebase App Check** (`reCAPTCHA Enterprise`).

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

## The Solution: *"The Model Is Helpful, Not Trusted"*
**Haven** strictly separates *messy human input understanding* (Hybrid AI) from *safety-critical compliance math* (deterministic code + sourced product labels):

1. **Records Only — Zero Dosage or Spray Advice:** Haven never tells anyone what to spray or how much. Growers speak, type, or photograph the bottle they used; plain TypeScript computes every safe harvest date and worker re-entry window, and **nothing enters the diary without explicit grower confirmation**.
2. **Three-Tier Hybrid Routing (`Firebase AI Logic`):**
   - **On-Device (`InferenceMode.PREFER_ON_DEVICE` · Gemini Nano):** Parses everyday notes in English, Spanish, French, Portuguese, regional slang, and hurried field typos locally at `$0.00` cloud cost and `0 B` network traffic using a deliberately minimal 5-field JSON `responseConstraint` schema.
   - **Cloud Escalation (`InferenceMode.ONLY_IN_CLOUD` · Cloud Gemini + `Schema.object`):** Splits multi-product tank-mix notes into individual plot entries and writes executive buyer compliance summaries.
   - **Dead-Zone Queue → Human Review:** Notes (and bottle photos) captured with zero signal are stored locally and automatically audited by Cloud Gemini when connectivity returns, landing in a grower confirmation queue (`ReviewQueue`) rather than auto-writing to the diary.
   - **Offline Rules Engine:** When neither Gemini Nano nor signal is available (e.g., a budget phone in airplane mode), deterministic extraction rules still parse notes offline (`25/25` on the multi-region benchmark and `19/20` on unseen held-out field notes, escalating the 1 unknown brand rather than guessing).
3. **Multimodal Bottle Label Reader + Grower's Farm Shelf:**
   - Photograph a pesticide container (`PREFER_ON_DEVICE` image input → Cloud Gemini fallback). AI *only transcribes* printed text; deterministic code matches against **32 EPA/manufacturer-cited active ingredients**, refusing brand/ingredient conflicts, non-pesticides, and fuzzy guesses on printed labels.
   - For bottles outside the reference table, growers can confirm the waiting period printed on their physical label to save it to their private **Farm Shelf** (explicitly badged `From your bottle label` and held from automatic export clearance).
4. **Repeat-Spray Stacking & Factual GPS Rain Checks:**
   - Detects back-to-back applications of the same active ingredient or IRAC/FRAC mode-of-action class within 14 days (residue stacking & resistance warning).
   - Queries Open-Meteo when GPS is pinned to report **factual spray-day rainfall (`mm`)** without inventing formulation rainfastness claims.
5. **Offline Farm Yard Layout, Live REI Keep-Out Clock & 21-Day Harvest Calendar:**
   - Zero-tile offline field block view scaled by hectare area, live minute-by-minute Worker Keep-Out (REI) countdowns, and a 21-day harvest unlock calendar.
6. **Live Multi-Device Co-op Gate & Scannable Crate QR Passports (`/verify/{id}`):**
   - Share a 6-character Co-op code across member phones and the packhouse desk (`Firestore onSnapshot`) to screen shared shipments against `EU export`, `US buyer`, `Organic`, or `Local market` rules.
   - Print real ISO QR crate labels (`qrcode-generator`) that open a zero-login `/verify/{id}` check page recomputing harvest readiness *for today* backed by a **SHA-256 chain digest** over every confirmed spray record.

---

## Empirical Findings from Testing Gemini Nano on CPU
While testing Chrome's built-in Gemini Nano on an integrated-GPU laptop, we captured several real failure modes and hardened [src/engine/extraction.ts](src/engine/extraction.ts) + [tests/safety.test.ts](tests/safety.test.ts) around them:
- Nano occasionally returned `"sprayDate": "today"` or `"-1"` on notes saying *"yesterday"* or *"10 days ago"* → Haven rejects non-ISO dates and prioritizes deterministic relative-date resolution on-device.
- Nano copied the primary spray into `additionalItems` when asked to split notes → Haven trimmed `NANO_JSON_SCHEMA` to 5 core fields (cutting CPU token latency) and routes multi-product tank mixes to Cloud Gemini.
- Naive sentence-wide fuzzy matching once turned `"supply shed"` into a product → Haven restricts typo matching to isolated tokens of length `>= 5` and verifies in `npm test` that ordinary English words never resolve to a chemical.

---

## Quick Start & Verification

```bash
# 1. Install dependencies
npm install

# 2. Run automated safety, extraction & held-out regression tests
npm test

# 3. Start local dev server
npm run dev

# 4. Production build (injects precache asset hashes into dist/sw.js)
npm run build
```

### Firebase & Chrome Gemini Nano Setup
1. Copy `.env.example` to `.env.local` and add your Firebase Web App config (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, etc.).
2. Enable **Anonymous Authentication** in Firebase Console → Authentication → Sign-in method.
3. Provision Firebase AI Logic & deploy rules/Remote Config:
   ```bash
   npx -y firebase-tools@latest init ailogic
   npx tsx scripts/remoteconfig-template.ts
   npx -y firebase-tools@latest deploy --only firestore:rules,remoteconfig,hosting
   ```
4. For local App Check development (`VITE_FIREBASE_APPCHECK_DEBUG=true`), register the debug token under **Firebase Console → App Check → Apps → Manage debug tokens**.
5. In Chrome Desktop, check `chrome://on-device-internals` (or enable `chrome://flags/#prompt-api-for-gemini-nano` and `#optimization-guide-on-device-model`), then click **Get on-device AI** in Haven's top bar.
