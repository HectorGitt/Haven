import { getGenerativeModel, InferenceMode, InferenceSource, Schema } from 'firebase/ai';
import { getFirebaseRuntime } from './firebase';
import { recordTelemetryEvent } from './telemetry';
import { matchLabelReading, type LabelMatch, type LabelReading } from '../engine/extraction';
import type { InferenceRoute, ProductEntry } from '../types';

export interface LabelScanResult {
  match: LabelMatch;
  reading: LabelReading;
  route: InferenceRoute;
  latencyMs: number;
  /** Set when no model could be reached at all. */
  error?: string;
}

const LABEL_PROMPT = `This is a photo of a pesticide product container or its label.
Copy exactly what is printed, even if it is not a pesticide. Do not guess or fill in anything you cannot read.
- brandName: the product's trade name as printed (e.g. "Karate Zeon 5 CS").
- activeIngredient: the active ingredient line as printed (e.g. "Lambda-cyhalothrin 50 g/L").
- registrationNumber: the registration number if visible, otherwise "".
- printedPhiDays: integer pre-harvest interval (waiting days before harvest) ONLY if explicitly printed on the visible label; otherwise -1.
- printedReiHours: integer restricted-entry interval in hours ONLY if explicitly printed on the visible label; otherwise -1.
- isPesticide: false if the product is clearly not a pesticide (fertilizer, seed, food, etc.).
- readable: false only if there is no product label or its text cannot be read.
Never suggest products, uses or doses.`;

const NANO_LABEL_SCHEMA = {
  type: 'object',
  properties: {
    readable: { type: 'boolean' },
    isPesticide: { type: 'boolean' },
    brandName: { type: 'string' },
    activeIngredient: { type: 'string' },
    registrationNumber: { type: 'string' },
    printedPhiDays: { type: 'integer' },
    printedReiHours: { type: 'integer' },
  },
  required: [
    'readable',
    'isPesticide',
    'brandName',
    'activeIngredient',
    'registrationNumber',
    'printedPhiDays',
    'printedReiHours',
  ],
};

const CLOUD_LABEL_SCHEMA = Schema.object({
  properties: {
    readable: Schema.boolean(),
    isPesticide: Schema.boolean(),
    brandName: Schema.string(),
    activeIngredient: Schema.string(),
    registrationNumber: Schema.string(),
    printedPhiDays: Schema.integer(),
    printedReiHours: Schema.integer(),
  },
});

/** Shrink the photo before sending: label text stays legible and the request stays small. */
export async function toJpegBase64(file: Blob, maxSide = 1024): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

function parseOptionalInt(v: unknown, max: number): number | null {
  const n = typeof v === 'number' ? Math.round(v) : parseInt(String(v ?? ''), 10);
  if (Number.isNaN(n) || n < 0 || n > max) return null;
  return n;
}

function parseReading(text: string): LabelReading {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  const obj =
    start >= 0 && end > start
      ? (JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>)
      : {};
  return {
    readable: obj.readable !== false,
    isPesticide: obj.isPesticide !== false,
    brandName: String(obj.brandName ?? '').trim(),
    activeIngredient: String(obj.activeIngredient ?? '').trim(),
    registrationNumber: String(obj.registrationNumber ?? '').trim(),
    printedPhiDays: parseOptionalInt(obj.printedPhiDays, 365),
    printedReiHours: parseOptionalInt(obj.printedReiHours, 720),
  };
}

export async function readProductLabel(
  image: Blob,
  products: ProductEntry[]
): Promise<LabelScanResult> {
  let data: string;
  try {
    data = await toJpegBase64(image);
  } catch (err) {
    console.warn('[Haven] Could not open the photo:', err);
    return {
      match: { status: 'unreadable' },
      reading: {
        readable: false,
        isPesticide: false,
        brandName: '',
        activeIngredient: '',
        registrationNumber: '',
        printedPhiDays: null,
        printedReiHours: null,
      },
      route: 'DETERMINISTIC_FALLBACK',
      latencyMs: 0,
      error: "Couldn't open that photo. Try taking it again.",
    };
  }
  return readProductLabelBase64(data, products);
}

export async function readProductLabelBase64(
  data: string,
  products: ProductEntry[]
): Promise<LabelScanResult> {
  const started = performance.now();
  const empty: LabelReading = {
    readable: false,
    isPesticide: false,
    brandName: '',
    activeIngredient: '',
    registrationNumber: '',
    printedPhiDays: null,
    printedReiHours: null,
  };
  const rt = getFirebaseRuntime();

  if (!rt.configured || !rt.ai) {
    return {
      match: { status: 'unreadable' },
      reading: empty,
      route: 'DETERMINISTIC_FALLBACK',
      latencyMs: 0,
      error: 'Reading labels needs Firebase AI Logic, which this build is not connected to.',
    };
  }

  try {
    const model = getGenerativeModel(rt.ai, {
      mode: InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: {
        model: rt.cloudModelName,
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: CLOUD_LABEL_SCHEMA,
        },
      },
      onDeviceParams: {
        createOptions: {
          expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
          expectedOutputs: [{ type: 'text', languages: ['en'] }],
        },
        promptOptions: { responseConstraint: NANO_LABEL_SCHEMA },
      },
    });

    const res = await model.generateContent([
      LABEL_PROMPT,
      { inlineData: { mimeType: 'image/jpeg', data } },
    ]);
    const raw = res.response.text();
    const reading = parseReading(raw);
    const onDevice = res.response.inferenceSource !== InferenceSource.IN_CLOUD;
    const route: InferenceRoute = onDevice ? 'ON_DEVICE_FIREBASE' : 'CLOUD_FIREBASE';
    const latencyMs = Math.round(performance.now() - started);

    recordTelemetryEvent({
      route,
      modelLabel: onDevice
        ? 'Gemini Nano (Firebase Hybrid SDK)'
        : `Cloud Gemini (${rt.cloudModelName})`,
      inferenceModeUsed: InferenceMode.PREFER_ON_DEVICE,
      latencyMs,
      escalated: !onDevice,
      reason: onDevice
        ? 'Label photo read on-device (image input + responseConstraint)'
        : 'Label photo read by Cloud Gemini (image input + Schema.object)',
      rawJsonPreview: raw.slice(0, 320),
      timestamp: new Date().toISOString(),
    });

    return { match: matchLabelReading(reading, products), reading, route, latencyMs };
  } catch (err) {
    console.warn('[Haven] Label read failed:', err);
    return {
      match: { status: 'unreadable' },
      reading: empty,
      route: 'DETERMINISTIC_FALLBACK',
      latencyMs: Math.round(performance.now() - started),
      error: navigator.onLine
        ? "Couldn't read the label this time. Try again, or type the product name."
        : 'No signal, and on-device AI could not read the photo. Type the product name for now.',
    };
  }
}
