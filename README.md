# Haven: offline spray diary and harvest safety

**Live:** https://haven-spray-diary.web.app · **Licence:** Apache 2.0 · Built for #BuildHybridAI 2026 with Firebase AI Logic

A farmer says or types what they sprayed, or photographs the bottle. Haven turns it into a
diary entry and tells them the exact day each plot is safe to harvest. A buyer scans a crate
and sees whether that lot is safe today.

**The rule Haven is built on: AI reads, code decides, the farmer confirms.**
- Haven never recommends a product, a rate or a dose.
- AI only extracts what the farmer wrote or what the label says.
- Every safe date comes from a label table and plain TypeScript, never from a model.
- Nothing enters the diary until the farmer confirms it.

---

## The problem

Every pesticide label carries two clocks. The **re-entry interval** says how long workers must
stay out of a sprayed field. The **pre-harvest interval** says how long to wait before
harvesting so residues fall to legal limits. Some ingredients are also barred from export
markets entirely.

In practice these live in a paper notebook, if anywhere. Plots get harvested early, workers go
back in too soon, and export lots get rejected at the border. Farms sit in dead zones, so a
cloud-only app fails exactly where the spraying happens. And a chatbot that "suggests" a
waiting period is worse than no app at all.

## What it does

| | |
|---|---|
| **Log a spray** | Type or speak a note in English, Spanish, French, Pidgin or field shorthand: *"sprayd karatee on tometo yesterdy, block b"*. Haven fills in product, crop, plot and date for the farmer to check. |
| **Snap the bottle** | Photograph the label. The model copies the brand, active ingredient and registration number; code matches them against the label table by exact name. An unknown product, a fertilizer, or a label whose brand and ingredient disagree is reported, never guessed. |
| **Works with no signal** | Notes and label photos taken offline are kept. Hard notes (tank mixes, unknown products) wait in a queue; when signal returns, Cloud Gemini splits them and the farmer confirms each entry. |
| **Harvest countdown** | Each plot shows days until it's safe, re-entry time, and EU / US export status. |
| **Crate QR codes** | One scannable QR per plot. A buyer scans it and lands on `/verify/{id}`: no app, no sign-in, the verdict worked out for today, and a SHA-256 fingerprint over every spray behind it. |
| **Co-op gate and passport** | A printable harvest passport for buyers and inspectors, and a co-op view of which lots clear each market. |
| **Under the hood** | Live call log (which engine answered, how long, raw JSON), route counts, a 25-note benchmark you can run in the app, and the label table served by Remote Config. |

## How the hybrid AI is split

Every model call goes through **Firebase AI Logic** (`firebase/ai`).

| Task | Mode | On the device | In the cloud |
|---|---|---|---|
| Read a spray note | `PREFER_ON_DEVICE` | Gemini Nano with a 5-field JSON `responseConstraint` | Gemini (`gemini-3.8-flash`) with a `Schema.object` |
| Read a label photo | `PREFER_ON_DEVICE`, image input | Gemini Nano where Chrome accepts images | Gemini with a `Schema.object` |
| Split a tank-mix note | `ONLY_IN_CLOUD` | – | Gemini, one entry per product |
| Buyer summary | `ONLY_IN_CLOUD` | – | Gemini, plain text |
| No model at all | – | Offline rules engine (plain TypeScript) | – |

**What runs on which device.** Gemini Nano in the browser is available in desktop Chrome,
not in Chrome on Android, and most farmers' phones couldn't run it anyway. So Haven
doesn't depend on it; it uses it when the device has it:

| Device | What reads the note |
|---|---|
| Laptop with Chrome and Gemini Nano (co-op office, extension officer) | Gemini Nano, on the device: free, private, no data cost |
| Any phone with signal | Gemini in the cloud (a few KB per note) |
| Any phone with no signal | The offline rules engine, instantly; hard notes and label photos wait in the queue |

**The model is helpful, not trusted.** Code checks everything a model returns:
- A product only counts if it resolves through the label table, and names match as whole
  words. That rule exists because an early typo-matcher turned *"supply shed"* into Ridomil.
- On the device, the date comes from code whenever the note has a phrase code understands.
- A note that names more than one product always goes to the cloud to be split.

## Results

All numbers come from real runs; each one says what it measured.

| What | Result |
|---|---|
| Cloud path, 25-note benchmark (5 regions, typos, Spanish, French, Pidgin, relative dates, tank mixes) | **25/25** (product, crop, date), about 6–8 s a note |
| Gemini Nano, same benchmark, on a CPU-only laptop (Intel UHD 620, 16 GB RAM) | **21/25** on the first run, about **31 s** a note |
| Offline rules engine, same benchmark, all four fields | **25/25** |
| Offline rules engine, 20 notes written after it (`src/data/heldOutCases.ts`) | **19/20**; the miss is a brand the table doesn't know, which goes to the cloud instead of being guessed |

**What the Nano run taught us.** Nano got the product and crop right on almost every note,
but three things went wrong:
- **Dates:** it returned `"today"` for *yesterday* and calendar dates off by days.
- **Duplicates:** it copied the main spray into `additionalItems`, which would have
  double-logged sprays.
- **Filler:** it wrote empty notes like `"none"`.

We cut its schema from ten fields to five, and code now handles dates, splits and notes. Those
real wrong answers are now test cases. The smaller schema hasn't been re-timed on the same
laptop yet.

The held-out notes were written to test the rules engine, and its plot and crop rules were then
improved while looking at them. Before that it read all four fields of only 7 of 20, so treat
19/20 as optimistic.

## Firebase products used

- **Firebase AI Logic:** hybrid inference (`PREFER_ON_DEVICE`, `ONLY_IN_CLOUD`, `InferenceSource`), JSON `responseConstraint` on device, `Schema.object` in the cloud, text and image input.
- **App Check:** reCAPTCHA Enterprise in production (enforced), a registered debug token for local development.
- **Anonymous Authentication:** no login; each browser gets a private ID.
- **Cloud Firestore:** offline persistence, per-farmer `users/{uid}/spray_records` with strict field validation, public `lot_passports/{id}` readable by id only (no listing).
- **Remote Config:** the label table and the cloud model name, updated without a release.
- **Hosting:** the PWA, with `no-cache` for the app shell and service worker and immutable hashed assets.

The app is an installable PWA: the service worker precaches the whole build, so it opens
with no signal.

## Code map

```
src/engine/safetyMath.ts     Label maths: waiting periods, safe dates, plot summaries, product matching
src/engine/extraction.ts     Offline rules engine, model-output checks, label matching (pure, tested)
src/services/hybridAi.ts     Firebase AI Logic calls and routing
src/services/labelReader.ts  Label photo reading (image input)
src/services/passport.ts     Crate QR passports and the /verify lookup
src/services/storage.ts      Firestore and local storage, offline queue
src/data/products.ts         The bundled label table (also served by Remote Config)
src/data/testCases.ts        The 25-note benchmark
src/data/heldOutCases.ts     20 notes written after the rules engine
tests/safety.test.ts         16 tests: matching, dates, label maths, Nano answers, labels, SHA-256
firestore.rules              Per-user records, get-only public passports
```

## Run it

```bash
npm install
npm run dev        # works without Firebase in local demo mode (offline rules engine)
npm test           # 16 tests
npm run build
```

**Connect your own Firebase project:**
1. Copy `.env.example` to `.env.local` and fill in your web app config
   (`npx firebase-tools apps:sdkconfig WEB <appId>`).
2. In the console, enable **AI Logic** (Gemini Developer API) and **Anonymous** sign-in.
3. Register an App Check debug token for local dev:
   `npx firebase-tools appcheck:debugtokens:create --app <appId>`, and put it in
   `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`. For production, add a reCAPTCHA Enterprise site key
   to `.env.production.local` (see `.env.example`).
4. Deploy rules, Remote Config and hosting:
   ```bash
   npx tsx scripts/remoteconfig-template.ts   # builds remoteconfig.template.json from the label table
   npx firebase-tools deploy --only firestore,remoteconfig,hosting
   ```

**Gemini Nano in Chrome:** open `chrome://on-device-internals` to check the model. If it
isn't downloaded, Haven's top bar shows **Get on-device AI**.

## Limitations

- **The label table is illustrative.** 20 common products with typical label intervals, not
  an authoritative registry. Always check the registered label in your country.
- **No login means no recovery.** The anonymous ID lives in one browser, so clearing data or
  changing phones starts a new diary. The planned fix is optional phone-number linking.
- **Gemini Nano is slow on CPU-only laptops** (about 30 s a note on our test machine) and
  isn't available in Chrome on Android. Cloud label reads take 5–20 s.
- **The QR passport** shows sprays the farmer logged and confirmed. Haven does not test
  produce for residues.

## Licence

Apache 2.0, see [LICENSE](LICENSE).
