import type { InferenceRoute, InferenceTelemetry } from '../types';

export interface TelemetrySnapshot {
  onDeviceCount: number;
  cloudCount: number;
  fallbackCount: number;
  avgOnDeviceMs: number;
  avgCloudMs: number;
  estimatedCloudTokensSaved: number;
  events: InferenceTelemetry[];
}

type Listener = (snap: TelemetrySnapshot) => void;

const events: InferenceTelemetry[] = [];
const listeners = new Set<Listener>();

function buildSnapshot(): TelemetrySnapshot {
  const onDev = events.filter(
    (e) => e.route === 'ON_DEVICE_FIREBASE' || e.route === 'ON_DEVICE_CHROME_API'
  );
  const cloud = events.filter((e) => e.route === 'CLOUD_FIREBASE');
  const fb = events.filter((e) => e.route === 'DETERMINISTIC_FALLBACK');

  const avgOnDeviceMs =
    onDev.length > 0
      ? Math.round(onDev.reduce((s, e) => s + e.latencyMs, 0) / onDev.length)
      : 0;
  const avgCloudMs =
    cloud.length > 0
      ? Math.round(cloud.reduce((s, e) => s + e.latencyMs, 0) / cloud.length)
      : 0;

  return {
    onDeviceCount: onDev.length,
    cloudCount: cloud.length,
    fallbackCount: fb.length,
    avgOnDeviceMs,
    avgCloudMs,
    // ~320 prompt+output tokens saved per local call
    estimatedCloudTokensSaved: (onDev.length + fb.length) * 320,
    events: [...events].slice(0, 12),
  };
}

export function recordTelemetryEvent(ev: InferenceTelemetry): void {
  events.unshift(ev);
  if (events.length > 50) events.pop();
  const snap = buildSnapshot();
  for (const fn of listeners) fn(snap);
}

export function getTelemetrySnapshot(): TelemetrySnapshot {
  return buildSnapshot();
}

export function subscribeTelemetry(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * Compute a tamper-evident SHA-256 fingerprint over the confirmed spray record
 * using the browser's built-in Web Crypto API (works 100% offline).
 */
export async function computeRecordIntegrityHash(payload: {
  productId: string;
  crop: string;
  plot: string;
  sprayDate: string;
  safeHarvestDate: string;
  createdAt: string;
}): Promise<string> {
  const canonical = `${payload.productId}|${payload.crop}|${payload.plot}|${payload.sprayDate}|${payload.safeHarvestDate}|${payload.createdAt}`;
  try {
    if (globalThis.crypto?.subtle) {
      const bytes = new TextEncoder().encode(canonical);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `sha256:${hex.slice(0, 16)}`;
    }
  } catch {
    // Fallback deterministic FNV-1a hash in non-secure contexts
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv32:${(h >>> 0).toString(16).padStart(8, '0')}`;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Plain synchronous SHA-256 (FIPS 180-4) for places that can't await Web Crypto. */
export function sha256HexSync(text: string): string {
  const msg = new TextEncoder().encode(text);
  const bitLen = msg.length * 8;
  const padded = new Uint8Array(((msg.length + 9 + 63) >> 6) << 6);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d;
    h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}

/**
 * Real SHA-256 fingerprint in the same `sha256:` + 16 hex format as confirmed records,
 * for sample data that is built synchronously.
 */
export function makeQuickSyncHash(seed: string): string {
  return `sha256:${sha256HexSync(seed).slice(0, 16)}`;
}
