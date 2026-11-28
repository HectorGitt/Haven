import {
  getGenerativeModel,
  InferenceMode,
  InferenceSource,
  Schema,
} from 'firebase/ai';
import { getFirebaseRuntime } from './firebase';
import { recordTelemetryEvent } from './telemetry';
import {
  findMentionedProducts,
  formatIsoDate,
  matchProductFromTable,
  normalizeCropName,
  resolveRelativeDate,
  summarizePlots,
  formatDisplayDate,
} from '../engine/safetyMath';
import type {
  ExtractedSprayItem,
  InferenceRoute,
  InferenceTelemetry,
  ParsedSprayDraft,
  ProductEntry,
  SprayRecord,
} from '../types';

export interface NanoCapabilities {
  status: 'available' | 'downloadable' | 'downloading' | 'unavailable';
  apiVariant: 'LanguageModel' | 'window.ai' | 'none';
}

interface ChromeLanguageModelGlobal {
  availability?: () => Promise<string>;
  create?: (options?: Record<string, unknown>) => Promise<{
    prompt: (text: string, options?: Record<string, unknown>) => Promise<string>;
    destroy?: () => void;
  }>;
}

/**
 * Native JSON Schema shared with Chrome's Prompt API `responseConstraint`
 * for guaranteed valid JSON output from Gemini Nano on-device.
 */
const NANO_JSON_SCHEMA = {
  type: 'object',
  properties: {
    detectedLanguage: { type: 'string' },
    productText: { type: 'string' },
    crop: { type: 'string' },
    plot: { type: 'string' },
    sprayDate: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    multipleProductsOrAmbiguous: { type: 'boolean' },
    expiryFlagged: { type: 'boolean' },
    ambiguityNote: { type: 'string' },
    additionalItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          productText: { type: 'string' },
          crop: { type: 'string' },
          plot: { type: 'string' },
          sprayDate: { type: 'string' },
        },
        required: ['productText', 'crop', 'plot', 'sprayDate'],
      },
    },
  },
  required: [
    'productText',
    'crop',
    'plot',
    'sprayDate',
    'confidence',
    'multipleProductsOrAmbiguous',
  ],
};

/**
 * Firebase AI Logic `Schema.object` enforced on Cloud Gemini (`inCloudParams`).
 */
const CLOUD_FIREBASE_SCHEMA = Schema.object({
  properties: {
    detectedLanguage: Schema.string(),
    productText: Schema.string(),
    crop: Schema.string(),
    plot: Schema.string(),
    sprayDate: Schema.string(),
    confidence: Schema.enumString({ enum: ['high', 'medium', 'low'] }),
    multipleProductsOrAmbiguous: Schema.boolean(),
    expiryFlagged: Schema.boolean(),
    ambiguityNote: Schema.string(),
    additionalItems: Schema.array({
      items: Schema.object({
        properties: {
          productText: Schema.string(),
          crop: Schema.string(),
          plot: Schema.string(),
          sprayDate: Schema.string(),
        },
      }),
    }),
  },
  optionalProperties: ['detectedLanguage', 'expiryFlagged', 'ambiguityNote', 'additionalItems'],
});

/**
 * Inspect whether Chrome's built-in Gemini Nano Prompt API is available locally.
 */
export async function detectChromeNano(): Promise<NanoCapabilities> {
  try {
    const g = globalThis as unknown as {
      LanguageModel?: ChromeLanguageModelGlobal;
      ai?: {
        languageModel?: {
          capabilities?: () => Promise<{ available?: string }>;
          availability?: () => Promise<string>;
          create?: ChromeLanguageModelGlobal['create'];
        };
      };
    };

    if (g.LanguageModel?.availability) {
      const avail = await g.LanguageModel.availability();
      if (avail === 'available' || avail === 'readily') {
        return { status: 'available', apiVariant: 'LanguageModel' };
      }
      if (avail === 'downloadable' || avail === 'after-download') {
        return { status: 'downloadable', apiVariant: 'LanguageModel' };
      }
      if (avail === 'downloading') {
        return { status: 'downloading', apiVariant: 'LanguageModel' };
      }
    }

    if (g.ai?.languageModel) {
      const lm = g.ai.languageModel;
      const raw = lm.availability
        ? await lm.availability()
        : (await lm.capabilities?.())?.available ?? 'no';
      if (raw === 'available' || raw === 'readily') {
        return { status: 'available', apiVariant: 'window.ai' };
      }
      if (raw === 'downloadable' || raw === 'after-download') {
        return { status: 'downloadable', apiVariant: 'window.ai' };
      }
    }
  } catch {
    // Ignore unsupported browser errors
  }
  return { status: 'unavailable', apiVariant: 'none' };
}

/**
 * Must be invoked from a user gesture (button click) when Nano status is 'downloadable'.
 */
export async function initializeChromeNanoModel(
  onProgress?: (percent: number) => void
): Promise<NanoCapabilities> {
  const rt = getFirebaseRuntime();

  if (rt.configured && rt.ai) {
    try {
      const model = getGenerativeModel(rt.ai, {
        mode: InferenceMode.PREFER_ON_DEVICE,
        inCloudParams: { model: rt.cloudModelName },
        onDeviceParams: {
          createOptions: {
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }],
          },
        },
      });
      await model.initializeDeviceModel((p) => {
        onProgress?.(Math.round(p * 100));
      });
      return await detectChromeNano();
    } catch (err) {
      console.warn('[HarvestSafe] Firebase initializeDeviceModel warning, trying Chrome API directly:', err);
    }
  }

  const g = globalThis as unknown as {
    LanguageModel?: ChromeLanguageModelGlobal;
    ai?: {
      languageModel?: ChromeLanguageModelGlobal;
    };
  };

  const factory = g.LanguageModel?.create ? g.LanguageModel : g.ai?.languageModel;
  if (factory?.create) {
    const session = await factory.create({
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
      monitor(m: {
        addEventListener: (
          type: string,
          cb: (e: { loaded?: number; total?: number }) => void
        ) => void;
      }) {
        m.addEventListener('downloadprogress', (e) => {
          const ratio = typeof e.loaded === 'number' ? e.loaded : 0;
          const pct = ratio <= 1 ? Math.round(ratio * 100) : Math.min(100, Math.round(ratio));
          onProgress?.(pct);
        });
      },
    });
    session.destroy?.();
  }

  return await detectChromeNano();
}

function buildExtractionPrompt(input: string, todayIso: string, products: ProductEntry[]): string {
  const knownNames = products
    .map((p) => `${p.id} (${p.commonBrands.slice(0, 2).join('/')})`)
    .join(', ');

  return `Extract structured farm spray diary fields from a grower's note (may be in English, Spanish, French, Portuguese, or Pidgin).
Today's date is ${todayIso}.
Known products: ${knownNames}.

Rules:
- NEVER recommend what to spray or dosages. Only extract what the grower wrote.
- Translate crop names to singular English lowercase (e.g., "uvas"/"raisins" -> "grape", "tomates" -> "tomato", "maíz" -> "maize", "fresas" -> "strawberry").
- Resolve relative dates ("yesterday"/"ayer"/"hier" = -1 day, "today"/"hoy"/"aujourd'hui" = ${todayIso}).
- If multiple products or plots are mentioned in one note, put the first in the root fields, set "multipleProductsOrAmbiguous": true, and list the rest in "additionalItems".
- If an expired bottle/date is mentioned, set "expiryFlagged": true.

Grower note: "${input}"`;
}

function safeParseJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function deterministicParseFallback(
  input: string,
  products: ProductEntry[],
  today: Date
): {
  detectedLanguage: string;
  productText: string;
  matchedProductId: string | null;
  crop: string;
  plot: string;
  sprayDate: string;
  additionalItems?: ExtractedSprayItem[];
  expiryFlagged: boolean;
  confidence: 'high' | 'medium' | 'low';
  needsCloudEscalation: boolean;
  ambiguityNote?: string;
} {
  const lower = input.toLowerCase();

  let detectedLanguage = 'en';
  if (/\b(ayer|apliqué|aplicamos|lote|tomates|uvas|fresas|hace)\b/.test(lower)) {
    detectedLanguage = 'es';
  } else if (/\b(hier|pulvérisé|parcelle|aujourd'hui)\b/.test(lower)) {
    detectedLanguage = 'fr';
  } else if (/\b(ontem|apliquei|talhão)\b/.test(lower)) {
    detectedLanguage = 'pt';
  }

  const matchedProducts: ProductEntry[] = findMentionedProducts(lower, products);

  let primaryProduct: ProductEntry | null = matchedProducts[0] ?? null;
  if (!primaryProduct) {
    primaryProduct = matchProductFromTable(input, products);
  }

  const cropKeywords = [
    'bell peppers',
    'bell pepper',
    'chili peppers',
    'chili pepper',
    'strawberries',
    'strawberry',
    'fresas',
    'watermelons',
    'watermelon',
    'sandía',
    'tomatoes',
    'tomates',
    'tometo',
    'tomato',
    'peppers',
    'pimientos',
    'pepers',
    'pepper',
    'potatoes',
    'papas',
    'potato',
    'cowpeas',
    'cowpea',
    'beans',
    'frijoles',
    'grapes',
    'uvas',
    'raisins',
    'grape',
    'apples',
    'manzanas',
    'apple',
    'okro',
    'okra',
    'maize',
    'maíz',
    'corn',
    'cabbage',
    'onions',
    'onion',
    'cucumbers',
    'cucumber',
    'cucmber',
    'cassava',
    'yam',
    'cocoa',
  ];
  let foundCrop = 'unknown';
  for (const kw of cropKeywords) {
    if (lower.includes(kw)) {
      foundCrop = normalizeCropName(kw);
      break;
    }
  }

  let foundPlot = 'Main Plot';
  const plotPatterns = [
    /\b(north block|lote norte|lote sur|parcelle [a-z0-9]+|lote [a-z0-9]+|talhão [a-z0-9]+|back plot|front bed|upper farm|hillside vineyard|old orchard|east field|south field|north field|south ridge|valley plot|east strip|store plot|road side|gate side|near borehole|old farm|main plot)\b/i,
    /\b((?:high tunnel|plot|block|bed|farm|greenhouse|polyhouse|ranch|sector|terrace|orchard|vineyard|field)\s+[a-z0-9]+)\b/i,
  ];
  for (const pat of plotPatterns) {
    const m = input.match(pat);
    if (m) {
      foundPlot = m[1]
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
      break;
    }
  }

  const resolvedDate = resolveRelativeDate(input, today) ?? formatIsoDate(today);
  const multipleProducts = matchedProducts.length > 1 || /\band\b.*\b(then|also)\b/i.test(input);
  const unknownChemical = !primaryProduct;
  const expiryFlagged = /\b(expired|out of date|exp\s*202[0-5])\b/i.test(input);
  const needsCloudEscalation = multipleProducts || unknownChemical;

  const additionalItems: ExtractedSprayItem[] =
    matchedProducts.length > 1
      ? matchedProducts.slice(1).map((mp) => ({
          productText: mp.commonBrands[0],
          matchedProductId: mp.id,
          crop: foundCrop,
          plot: foundPlot,
          sprayDate: resolvedDate,
        }))
      : [];

  let ambiguityNote: string | undefined;
  if (multipleProducts) {
    ambiguityNote = `It mentions ${matchedProducts.length} products (${matchedProducts.map((p) => p.commonBrands[0]).join(' and ')}). Each one needs its own entry and its own waiting period.`;
  } else if (unknownChemical) {
    ambiguityNote = "The product isn't in the label table. Pick it from the list below, or let Cloud Gemini take a look.";
  }

  return {
    detectedLanguage,
    productText: primaryProduct ? primaryProduct.commonBrands[0] : '',
    matchedProductId: primaryProduct?.id ?? null,
    crop: foundCrop,
    plot: foundPlot,
    sprayDate: resolvedDate,
    additionalItems: additionalItems.length > 0 ? additionalItems : undefined,
    expiryFlagged,
    confidence: needsCloudEscalation ? 'low' : 'medium',
    needsCloudEscalation,
    ambiguityNote,
  };
}

async function runDirectChromeNano(prompt: string): Promise<string | null> {
  const g = globalThis as unknown as {
    LanguageModel?: ChromeLanguageModelGlobal;
    ai?: {
      languageModel?: ChromeLanguageModelGlobal;
    };
  };

  try {
    const factory = g.LanguageModel?.create ? g.LanguageModel : g.ai?.languageModel;
    if (!factory?.create) return null;
    // Only use Nano when it is already on the device. Calling create() while it is merely
    // "downloadable" tries to start a download and stalls the note for seconds.
    if ((await detectChromeNano()).status !== 'available') return null;

    const session = await factory.create({
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
    try {
      // Pass native JSON Schema constraint if supported by Chrome version, with fallback
      try {
        return await session.prompt(prompt, {
          responseConstraint: NANO_JSON_SCHEMA,
        });
      } catch {
        return await session.prompt(prompt);
      }
    } finally {
      session.destroy?.();
    }
  } catch (err) {
    console.warn('[HarvestSafe] Direct Chrome Nano call failed:', err);
    return null;
  }
}

/**
 * Primary Hybrid AI entry parser with native Structured Output Schemas
 * (`responseConstraint` on Gemini Nano + `Schema.object` on Cloud Gemini).
 */
export async function parseSprayEntryHybrid(
  rawInput: string,
  products: ProductEntry[],
  options?: { forceCloud?: boolean; today?: Date }
): Promise<ParsedSprayDraft> {
  const started = performance.now();
  const today = options?.today ?? new Date();
  const todayIso = formatIsoDate(today);
  const prompt = buildExtractionPrompt(rawInput, todayIso, products);
  const rt = getFirebaseRuntime();

  let rawModelText: string | null = null;
  let route: InferenceRoute = 'DETERMINISTIC_FALLBACK';
  let modelLabel = 'Local Deterministic Parser';
  let inferenceModeUsed = 'LOCAL_RULES';
  let escalated = Boolean(options?.forceCloud);
  let reason = 'Offline graceful fallback';

  // Path 1: Firebase AI Logic (Hybrid SDK with dual on-device + cloud JSON schemas)
  if (rt.configured && rt.ai) {
    try {
      const mode = options?.forceCloud
        ? InferenceMode.ONLY_IN_CLOUD
        : InferenceMode.PREFER_ON_DEVICE;
      inferenceModeUsed = mode;

      const model = getGenerativeModel(rt.ai, {
        mode,
        inCloudParams: {
          model: rt.cloudModelName,
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: CLOUD_FIREBASE_SCHEMA,
          },
        },
        onDeviceParams: {
          createOptions: {
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }],
          },
          promptOptions: {
            responseConstraint: NANO_JSON_SCHEMA,
          },
        },
      });

      const result = await model.generateContent(prompt);
      rawModelText = result.response.text();

      const inferenceSource = result.response.inferenceSource;
      if (options?.forceCloud || inferenceSource === InferenceSource.IN_CLOUD) {
        route = 'CLOUD_FIREBASE';
        modelLabel = `Cloud Gemini (${rt.cloudModelName})`;
        escalated = true;
        reason = options?.forceCloud
          ? 'Cloud Escalation (ONLY_IN_CLOUD) with Schema.object validation'
          : 'Firebase AI Logic routed to Cloud Gemini (Schema.object)';
      } else {
        route = 'ON_DEVICE_FIREBASE';
        modelLabel = 'Gemini Nano (Firebase Hybrid SDK)';
        escalated = false;
        reason = 'Executed locally on-device via PREFER_ON_DEVICE + responseConstraint';
      }
    } catch (err) {
      console.warn('[HarvestSafe] Firebase AI Logic call failed, trying local Nano / fallback:', err);
    }
  }

  // Path 2: Direct Chrome Prompt API with responseConstraint
  if (!rawModelText && !options?.forceCloud) {
    const nanoText = await runDirectChromeNano(prompt);
    if (nanoText) {
      rawModelText = nanoText;
      route = 'ON_DEVICE_CHROME_API';
      modelLabel = 'Gemini Nano (Chrome Prompt API)';
      inferenceModeUsed = 'CHROME_PROMPT_API_CONSTRAINT';
      escalated = false;
      reason = 'Executed 100% locally in Chrome with JSON responseConstraint (0 B network)';
    }
  }

  const latencyMs = Math.round(performance.now() - started);

  if (rawModelText) {
    const obj = safeParseJsonObject(rawModelText);
    if (obj) {
      const productText = String(obj.productText ?? '').trim();
      // No product named by the model: accept only a product the note names outright.
      // Typo-matching a whole sentence once turned "supply shed" into Ridomil.
      const matched = productText
        ? matchProductFromTable(productText, products)
        : (findMentionedProducts(rawInput, products)[0] ?? null);
      const crop = normalizeCropName(String(obj.crop ?? 'unknown'));
      const plot = String(obj.plot ?? 'Main Plot').trim() || 'Main Plot';

      const rawDate = String(obj.sprayDate ?? '').trim();
      const sprayDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : (resolveRelativeDate(rawInput, today) ?? todayIso);

      const rawExtra = Array.isArray(obj.additionalItems) ? obj.additionalItems : [];
      const additionalItems: ExtractedSprayItem[] = rawExtra
        .map((item) => {
          const rec = item as Record<string, unknown>;
          const pTxt = String(rec.productText ?? '').trim();
          const mProd = matchProductFromTable(pTxt, products);
          const itemDate = String(rec.sprayDate ?? '').trim();
          return {
            productText: pTxt || (mProd?.commonBrands[0] ?? ''),
            matchedProductId: mProd?.id ?? null,
            crop: normalizeCropName(String(rec.crop ?? crop)),
            plot: String(rec.plot ?? plot).trim() || plot,
            sprayDate: /^\d{4}-\d{2}-\d{2}$/.test(itemDate) ? itemDate : sprayDate,
          };
        })
        .filter((x) => Boolean(x.matchedProductId || x.productText));

      const multiOrAmbig =
        Boolean(obj.multipleProductsOrAmbiguous) || additionalItems.length > 0 || !matched;
      const confidence =
        obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low'
          ? obj.confidence
          : matched
            ? 'high'
            : 'low';

      const telemetry: InferenceTelemetry = {
        route,
        modelLabel,
        inferenceModeUsed,
        latencyMs,
        escalated,
        reason,
        rawJsonPreview: rawModelText.slice(0, 320),
        timestamp: new Date().toISOString(),
      };
      recordTelemetryEvent(telemetry);

      return {
        rawInput,
        detectedLanguage: obj.detectedLanguage ? String(obj.detectedLanguage) : 'en',
        productText: productText || (matched?.commonBrands[0] ?? ''),
        matchedProductId: matched?.id ?? null,
        crop,
        plot,
        sprayDate,
        additionalItems: additionalItems.length > 0 ? additionalItems : undefined,
        expiryFlagged: Boolean(obj.expiryFlagged),
        confidence,
        needsCloudEscalation: !escalated && (multiOrAmbig || confidence === 'low'),
        ambiguityNote: obj.ambiguityNote ? String(obj.ambiguityNote) : undefined,
        telemetry,
      };
    }
  }

  // Path 3: Deterministic offline fallback
  const fb = deterministicParseFallback(rawInput, products, today);
  const telemetry: InferenceTelemetry = {
    route: 'DETERMINISTIC_FALLBACK',
    modelLabel: 'Offline Deterministic Extractor',
    inferenceModeUsed: 'DETERMINISTIC_FALLBACK',
    latencyMs,
    escalated: false,
    reason: rt.configured
      ? 'Offline & Gemini Nano unavailable — graceful local fallback'
      : 'Local Demo Mode (Nano not yet downloaded & Firebase keys not set)',
    rawJsonPreview: JSON.stringify({
      product: fb.matchedProductId,
      crop: fb.crop,
      plot: fb.plot,
      sprayDate: fb.sprayDate,
      lang: fb.detectedLanguage,
    }),
    timestamp: new Date().toISOString(),
  };
  recordTelemetryEvent(telemetry);

  return {
    rawInput,
    ...fb,
    telemetry,
  };
}

/**
 * Offline Q&A: "Can I harvest North Block tomatoes today?"
 */
export async function answerHarvestQuestionHybrid(
  question: string,
  records: SprayRecord[]
): Promise<{
  answer: string;
  route: InferenceRoute;
  latencyMs: number;
}> {
  const started = performance.now();
  const summaries = summarizePlots(records);

  if (summaries.length === 0) {
    return {
      answer: 'Your spray diary has no logged applications yet. Log a spray first to check harvest safety dates.',
      route: 'DETERMINISTIC_FALLBACK',
      latencyMs: Math.round(performance.now() - started),
    };
  }

  const factSheet = summaries
    .map((s) => {
      const stateText =
        s.status === 'SAFE'
          ? `SAFE TO HARVEST TODAY (waiting period ended ${formatDisplayDate(s.safeHarvestDate)})`
          : `DO NOT HARVEST YET — wait ${s.daysRemaining} more day(s); safe from ${formatDisplayDate(s.safeHarvestDate)}`;
      return `- Plot: ${s.plot} | Crop: ${s.crop} | Last product: ${s.latestRecord.productName} on ${formatDisplayDate(s.latestRecord.sprayDate)} | Status: ${stateText} | EU Export MRL OK: ${s.euExportEligible ? 'Yes' : 'No'}${s.restrictedWarning ? ` | WARNING: ${s.restrictedWarning}` : ''}`;
    })
    .join('\n');

  const prompt = `You are a farm spray diary assistant. Answer the grower's harvest question using ONLY the verified facts below.
Never invent dates, never recommend sprays or dosages. Keep the answer to 2-3 clear sentences.

Verified Plot Safety Facts:
${factSheet}

Grower question: "${question}"
Answer:`;

  const rt = getFirebaseRuntime();
  if (rt.configured && rt.ai) {
    try {
      const model = getGenerativeModel(rt.ai, {
        mode: InferenceMode.PREFER_ON_DEVICE,
        inCloudParams: { model: rt.cloudModelName },
        onDeviceParams: {
          createOptions: {
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }],
          },
        },
      });
      const res = await model.generateContent(prompt);
      const src = res.response.inferenceSource;
      const route: InferenceRoute =
        src === InferenceSource.IN_CLOUD ? 'CLOUD_FIREBASE' : 'ON_DEVICE_FIREBASE';
      const latencyMs = Math.round(performance.now() - started);
      recordTelemetryEvent({
        route,
        modelLabel: route === 'CLOUD_FIREBASE' ? `Cloud Gemini (${rt.cloudModelName})` : 'Gemini Nano (Firebase)',
        inferenceModeUsed: InferenceMode.PREFER_ON_DEVICE,
        latencyMs,
        escalated: route === 'CLOUD_FIREBASE',
        reason: 'Diary Q&A over deterministic plot facts',
        timestamp: new Date().toISOString(),
      });
      return {
        answer: res.response.text().trim(),
        route,
        latencyMs,
      };
    } catch {
      // Fall through
    }
  }

  const nanoReply = await runDirectChromeNano(prompt);
  if (nanoReply) {
    const latencyMs = Math.round(performance.now() - started);
    recordTelemetryEvent({
      route: 'ON_DEVICE_CHROME_API',
      modelLabel: 'Gemini Nano (Chrome)',
      inferenceModeUsed: 'CHROME_PROMPT_API',
      latencyMs,
      escalated: false,
      reason: 'Offline Diary Q&A grounded in deterministic plot facts',
      timestamp: new Date().toISOString(),
    });
    return {
      answer: nanoReply.trim(),
      route: 'ON_DEVICE_CHROME_API',
      latencyMs,
    };
  }

  const q = question.toLowerCase();
  const matched = summaries.find(
    (s) => q.includes(s.plot.toLowerCase()) || q.includes(s.crop.toLowerCase())
  );

  const latencyMs = Math.round(performance.now() - started);
  if (matched) {
    const product = matched.latestRecord.productName.split(' (')[0];
    const days = `${matched.daysRemaining} more day${matched.daysRemaining === 1 ? '' : 's'}`;
    const answer =
      matched.status === 'SAFE'
        ? `Yes. ${matched.plot} ${matched.crop} is safe to harvest today. The ${matched.latestRecord.phiDays}-day waiting period after ${product} ended on ${formatDisplayDate(matched.safeHarvestDate)}.`
        : `Not yet. Wait ${days} before harvesting ${matched.plot} ${matched.crop}. It is safe from ${formatDisplayDate(matched.safeHarvestDate)}, ${matched.latestRecord.phiDays} days after the ${product} spray.${matched.restrictedWarning ? ' This product also has an export alert, so check with your buyer.' : ''}`;
    return { answer, route: 'DETERMINISTIC_FALLBACK', latencyMs };
  }

  const summaryLines = summaries.map((s) =>
    s.status === 'SAFE'
      ? `• ${s.plot} ${s.crop}: ready today`
      : `• ${s.plot} ${s.crop}: wait ${s.daysRemaining} day${s.daysRemaining === 1 ? '' : 's'} (safe from ${formatDisplayDate(s.safeHarvestDate)})`
  );
  const readyCount = summaries.filter((s) => s.status === 'SAFE').length;
  return {
    answer: `${readyCount} of ${summaries.length} plots are ready to harvest today.\n${summaryLines.join('\n')}`,
    route: 'DETERMINISTIC_FALLBACK',
    latencyMs,
  };
}

/**
 * Cloud Escalation feature: Executive Buyer / Cooperative Audit Summary (`ONLY_IN_CLOUD`).
 */
/** The summary is shown as plain text on the passport, so drop any markdown the model adds. */
function stripMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+.*$/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

export async function generateBuyerComplianceSummary(
  records: SprayRecord[],
  farmName: string
): Promise<{
  summary: string;
  route: InferenceRoute;
  latencyMs: number;
}> {
  const started = performance.now();
  const summaries = summarizePlots(records);

  const tableLines = records
    .map(
      (r) =>
        `${r.sprayDate} | ${r.plot} | ${r.crop} | ${r.productName} (${r.activeIngredient}) | PHI: ${r.phiDays}d | Safe Harvest: ${r.safeHarvestDate} | Hash: ${r.integrityHash}${r.restrictedWarning ? ' | [EXPORT MRL ALERT]' : ''}`
    )
    .join('\n');

  const prompt = `Write a concise, professional 1-paragraph Executive Food-Safety & PHI Compliance Summary for "${farmName}" based strictly on the verified spray diary below.
Highlight:
1. Total grower-confirmed applications and tamper-evident SHA-256 verification status.
2. Which blocks/plots have cleared their Pre-Harvest Interval (PHI) and are ready for market.
3. Any plots in mandatory waiting windows or flagged for EU/EPA export Maximum Residue Limit (MRL) holds.
Do not invent data or recommend chemicals.
Write plain text only: no markdown, no heading, no bullet points, at most 120 words.

Records:
${tableLines}`;

  const rt = getFirebaseRuntime();
  if (rt.configured && rt.ai && navigator.onLine) {
    try {
      const cloudModel = getGenerativeModel(rt.ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: { model: rt.cloudModelName },
      });
      const res = await cloudModel.generateContent(prompt);
      const latencyMs = Math.round(performance.now() - started);
      recordTelemetryEvent({
        route: 'CLOUD_FIREBASE',
        modelLabel: `Cloud Gemini (${rt.cloudModelName})`,
        inferenceModeUsed: InferenceMode.ONLY_IN_CLOUD,
        latencyMs,
        escalated: true,
        reason: 'Executive Buyer & Audit Compliance Summary',
        timestamp: new Date().toISOString(),
      });
      return {
        summary: stripMarkdown(res.response.text()),
        route: 'CLOUD_FIREBASE',
        latencyMs,
      };
    } catch (err) {
      console.warn('[HarvestSafe] Cloud summary failed:', err);
    }
  }

  const safeCount = summaries.filter((s) => s.status === 'SAFE').length;
  const waitCount = summaries.filter((s) => s.status !== 'SAFE').length;
  const restrictedCount = records.filter((r) => r.restrictedWarning).length;

  const fallbackText = `${farmName} recorded ${records.length} grower-confirmed, SHA-256 timestamped spray application(s) across ${summaries.length} active block(s). Currently, ${safeCount} block(s) have cleared their label Pre-Harvest Interval (PHI) and are cleared for harvest, while ${waitCount} block(s) remain in their mandatory waiting window.${
    restrictedCount > 0
      ? ` Export MRL Notice: ${restrictedCount} entry/entries involve active ingredients with strict EU/US destination residue restrictions.`
      : ' All logged active ingredients meet standard reference MRL profiles.'
  }`;

  return {
    summary: fallbackText,
    route: 'DETERMINISTIC_FALLBACK',
    latencyMs: Math.round(performance.now() - started),
  };
}
