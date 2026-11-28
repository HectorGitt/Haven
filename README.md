# Haven — Global Offline-First Spray Diary, PHI & Export MRL Compliance

Built with **Firebase AI Logic** (`InferenceMode.PREFER_ON_DEVICE` + `InferenceMode.ONLY_IN_CLOUD`), **Chrome Built-in Gemini Nano**, **Firestore Offline Persistence**, **Firebase Remote Config**, **Firebase Anonymous Auth**, and **Firebase App Check**.

## The Problem
Every crop sprayed with an insecticide, fungicide, or herbicide has two mandatory legal clocks printed on its label:
1. **Worker Re-Entry Interval (REI):** How many hours farmworkers must stay out of the field after spraying to avoid acute poisoning.
2. **Pre-Harvest Interval (PHI) & Destination Maximum Residue Limits (MRLs):** How many days a grower must wait before harvesting so chemical residues degrade to safe legal limits—and whether that active ingredient is legally permitted in the destination market (e.g., EU EFSA 0.01 mg/kg default MRLs or US EPA food tolerances).

**Why compliance breaks down globally:**
- Farms, orchards, and rural cooperatives sit in **cellular dead zones**, so cloud-only apps fail where spraying actually happens.
- Paper notebooks get lost, smudged, or filled in from memory the night before an audit—leading to early harvesting, worker exposure, and **hundreds of millions of dollars in rejected export containers** when a single non-compliant farm lot contaminates a shared cooperative shipment.
- Conversely, generic AI farming chatbots are dangerous: **an LLM hallucinating chemical dosages or waiting days can harm people or ruin a harvest.**

## The Solution: Haven
**Haven** separates *messy human language understanding* (AI) from *life-and-market-critical safety math* (deterministic code):

1. **Zero Dosage or Spray Advice (Safety by Design):** Haven never tells anyone what to spray or how much. Growers speak or type what they sprayed in their own words—across English, Spanish, French, regional slang, or hurried field typos (*"Sprayed Karate on North Block tomatoes yesterday"* / *"Ayer apliqué Ridomil Gold en uvas, Lote Norte"*).
2. **Offline On-Device Parsing (`Gemini Nano` via `InferenceMode.PREFER_ON_DEVICE`):** Runs 100% locally in Chrome with native JSON Schema constraints (`responseConstraint`) at zero cloud cost and 0ms network dependency. Every extracted draft requires **explicit grower confirmation** and is signed with a **tamper-evident SHA-256 timestamp digest**.
3. **Deterministic PHI, REI & Destination MRL Engine:** Plain TypeScript looks up verified active-ingredient intervals and destination rules (`GlobalG.A.P. / EU Export`, `US EPA WPS`, `OMRI Organic`, `Domestic`)—flagging plots that clear local PHI but must be **held from EU/US export containers**.
4. **Automatic Dead-Zone → Cloud Escalation (`InferenceMode.ONLY_IN_CLOUD`):** Ambiguous multi-product tank mixes logged offline are queued locally and **automatically escalated to Cloud Gemini (`Schema.object`)** the instant connectivity returns, splitting complex notes into individual block records and generating **QR Harvest Passports** for buyers and cooperative packhouses.

---

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Run locally (works immediately in Local Demo Mode + Chrome Gemini Nano):**
   ```bash
   npm run dev
   ```

3. **Connect Firebase AI Logic + Auth + Firestore + Remote Config + App Check:**
   - Copy `.env.example` to `.env.local` and fill in your Firebase Web App config.
   - Enable **Anonymous Authentication** in Firebase Console → Authentication → Sign-in method.
   - Provision Firebase AI Logic:
     ```bash
     npx -y firebase-tools@latest init ailogic
     ```
   - Deploy Firestore Security Rules (`firestore.rules`):
     ```bash
     npx -y firebase-tools@latest deploy --only firestore:rules
     ```
   - With `VITE_FIREBASE_APPCHECK_DEBUG=true`, safelist the console-printed debug UUID under **Firebase Console → App Check → Apps → Manage debug tokens**.

4. **Enable Gemini Nano in Chrome (Desktop):**
   - Open `chrome://flags` and enable `#prompt-api-for-gemini-nano` and `#optimization-guide-on-device-model` (`Enabled BypassPerfRequirement`).
   - Restart Chrome and click **Click to Download Gemini Nano** directly in Haven's top header (or check `chrome://components` → **Optimization Guide On Device Model**).
