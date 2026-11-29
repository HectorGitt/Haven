// Per-grower limits on the functions that cost money (Weather API, Text-to-Speech,
// error reports), so one buggy phone or one abuser can't run up the bill.
import { HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

/** Calls allowed per grower in each rolling window. */
export const LIMITS = {
  weather: { max: 60, windowMs: 60 * 60 * 1000 }, // the app caches 30 min; 60/h is generous
  speak: { max: 40, windowMs: 60 * 60 * 1000 },
  reportClientError: { max: 30, windowMs: 60 * 60 * 1000 },
};

/**
 * Pure: given the stored window for one grower and endpoint, decide whether this call is
 * allowed and what to store next. A fixed window that resets once it has passed.
 */
export function consume(stored, now, { max, windowMs }) {
  const fresh = !stored || typeof stored.start !== 'number' || now - stored.start >= windowMs;
  const start = fresh ? now : stored.start;
  const count = fresh ? 0 : Number(stored.count) || 0;
  if (count >= max) return { allowed: false, next: { start, count }, retryAfterMs: start + windowMs - now };
  return { allowed: true, next: { start, count: count + 1 }, retryAfterMs: 0 };
}

/** Throw resource-exhausted if this grower is over the limit for `endpoint`. */
export async function enforceLimit(uid, endpoint) {
  const limit = LIMITS[endpoint];
  if (!limit) return;
  const ref = getFirestore().collection('rate_limits').doc(`${uid}_${endpoint}`);
  const verdict = await getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const result = consume(snap.exists ? snap.data() : null, Date.now(), limit);
    tx.set(ref, { ...result.next, uid, endpoint, updatedAt: FieldValue.serverTimestamp() });
    return result;
  });
  if (!verdict.allowed) {
    const minutes = Math.max(1, Math.ceil(verdict.retryAfterMs / 60000));
    throw new HttpsError('resource-exhausted', `Too many requests. Try again in ${minutes} min.`);
  }
}
