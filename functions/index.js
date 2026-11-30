import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { TextToSpeechClient } from '@google-cloud/text-to-speech';
import { localDateAndHour, plotsClearingOn, reminderText } from './harvest.js';
import { enforceLimit } from './limits.js';
import { deleteGrowerData } from './account.js';
import { LABELS, labelHash, refreshCuratedLabels } from './labels.js';
import { refreshEuRegistry } from './registry.js';
import { timingSafeEqual } from 'node:crypto';

setGlobalOptions({ region: 'europe-west1', maxInstances: 5 });
initializeApp();

/** Weather API key (Google Maps Platform). Server-side only, restricted to the Weather API. */
const MAPS_SERVER_KEY = defineSecret('MAPS_SERVER_KEY');

const APP_URL = 'https://haven-spray-diary.web.app/';

function requireUser(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
}

function coord(value, min, max, name) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new HttpsError('invalid-argument', `${name} must be between ${min} and ${max}.`);
  }
  return Math.round(n * 1e4) / 1e4;
}

// ---------------------------------------------------------------------------
// Weather for the farm's location: current conditions plus the next 12 hours.
// ---------------------------------------------------------------------------

export const weather = onCall(
  { enforceAppCheck: true, invoker: 'public', secrets: [MAPS_SERVER_KEY] },
  async (req) => {
    requireUser(req);
    await enforceLimit(req.auth.uid, 'weather');
    const lat = coord(req.data?.lat, -90, 90, 'lat');
    const lon = coord(req.data?.lon, -180, 180, 'lon');
    const base = 'https://weather.googleapis.com/v1';
    const where = `location.latitude=${lat}&location.longitude=${lon}`;
    const key = `key=${encodeURIComponent(MAPS_SERVER_KEY.value())}`;

    const [curRes, hourRes] = await Promise.all([
      fetch(`${base}/currentConditions:lookup?${key}&${where}`),
      fetch(`${base}/forecast/hours:lookup?${key}&${where}&hours=12`),
    ]);
    if (!curRes.ok || !hourRes.ok) {
      logger.warn('Weather API error', { cur: curRes.status, hours: hourRes.status });
      throw new HttpsError('unavailable', 'Weather is unavailable right now.');
    }
    const cur = await curRes.json();
    const hours = (await hourRes.json()).forecastHours ?? [];

    const next12 = hours.slice(0, 12).map((h) => ({
      time: h.interval?.startTime ?? null,
      tempC: h.temperature?.degrees ?? null,
      rainChance: h.precipitation?.probability?.percent ?? 0,
      rainMm: h.precipitation?.qpf?.quantity ?? 0,
      icon: h.weatherCondition?.iconBaseUri ?? null,
    }));
    const next6 = next12.slice(0, 6);

    return {
      timeZone: cur.timeZone?.id ?? null,
      condition: cur.weatherCondition?.description?.text ?? null,
      icon: cur.weatherCondition?.iconBaseUri ?? null,
      isDaytime: cur.isDaytime ?? true,
      tempC: cur.temperature?.degrees ?? null,
      feelsLikeC: cur.feelsLikeTemperature?.degrees ?? null,
      humidity: cur.relativeHumidity ?? null,
      windKph: cur.wind?.speed?.value ?? null,
      rainChanceNext6h: next6.reduce((m, h) => Math.max(m, h.rainChance ?? 0), 0),
      rainMmNext6h: Math.round(next6.reduce((s, h) => s + (h.rainMm ?? 0), 0) * 10) / 10,
      hours: next12,
    };
  }
);

// ---------------------------------------------------------------------------
// Read a short verdict aloud with Cloud Text-to-Speech.
// ---------------------------------------------------------------------------

const tts = new TextToSpeechClient();
const VOICES = new Set(['en-GB', 'en-US', 'en-IN', 'es-ES', 'es-US', 'fr-FR', 'pt-BR']);

export const speak = onCall({ enforceAppCheck: true, invoker: 'public' }, async (req) => {
  requireUser(req);
  const text = String(req.data?.text ?? '').trim();
  if (!text || text.length > 400) {
    throw new HttpsError('invalid-argument', 'Text must be 1 to 400 characters.');
  }
  await enforceLimit(req.auth.uid, 'speak');
  const languageCode = VOICES.has(req.data?.languageCode) ? req.data.languageCode : 'en-GB';
  const [res] = await tts.synthesizeSpeech({
    input: { text },
    voice: { languageCode, ssmlGender: 'NEUTRAL' },
    audioConfig: { audioEncoding: 'MP3', speakingRate: 0.95 },
  });
  return { audio: Buffer.from(res.audioContent).toString('base64'), languageCode };
});

// ---------------------------------------------------------------------------
// Harvest-day reminders: every hour, find devices where it is 7 am locally and tell
// them which plots clear their label waiting period today.
// ---------------------------------------------------------------------------

export const harvestReminders = onSchedule({ schedule: 'every 60 minutes', timeZone: 'UTC' }, async () => {
  const db = getFirestore();
  const messaging = getMessaging();
  const now = new Date();
  const devices = await db.collectionGroup('devices').get();
  let sent = 0;

  for (const doc of devices.docs) {
    const d = doc.data();
    const uid = doc.ref.parent.parent?.id;
    if (!uid || !d.token) continue;
    let local;
    try {
      local = localDateAndHour(now, d.tz || 'UTC');
    } catch {
      local = localDateAndHour(now, 'UTC');
    }
    if (local.hour !== 7 || d.lastSentDate === local.date) continue;

    const records = (await db.collection('users').doc(uid).collection('spray_records').get()).docs.map((r) => r.data());
    const text = reminderText(plotsClearingOn(records, local.date));
    await doc.ref.update({ lastSentDate: local.date });
    if (!text) continue;

    try {
      await messaging.send({
        token: d.token,
        notification: text,
        webpush: { fcmOptions: { link: APP_URL } },
      });
      sent++;
    } catch (err) {
      const code = err?.errorInfo?.code ?? err?.code;
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-argument') {
        await doc.ref.delete();
      } else {
        logger.warn('Reminder send failed', { uid, code });
      }
    }
  }
  logger.info('Harvest reminders', { devices: devices.size, sent });
});

// ---------------------------------------------------------------------------
// Right after a farmer turns reminders on: one confirmation notification to their
// own devices, so they know it works on that phone. Max once a minute per user.
// ---------------------------------------------------------------------------

export const confirmReminders = onCall({ enforceAppCheck: true, invoker: 'public' }, async (req) => {
  requireUser(req);
  const db = getFirestore();
  const userRef = db.collection('users').doc(req.auth.uid);
  const devices = await userRef.collection('devices').get();
  if (devices.empty) throw new HttpsError('failed-precondition', 'No device registered yet.');

  const recent = devices.docs.some((d) => {
    const at = d.data().confirmedAt;
    return typeof at === 'number' && Date.now() - at < 60_000;
  });
  if (recent) throw new HttpsError('resource-exhausted', 'Just sent one. Try again in a minute.');

  let sent = 0;
  for (const doc of devices.docs) {
    try {
      await getMessaging().send({
        token: doc.data().token,
        notification: {
          title: 'Harvest-day reminders are on',
          body: 'Haven will tell you at 7 am on the day each plot is safe to harvest.',
        },
        webpush: { fcmOptions: { link: APP_URL } },
      });
      await doc.ref.update({ confirmedAt: Date.now() });
      sent++;
    } catch (err) {
      const code = err?.errorInfo?.code ?? err?.code;
      if (code === 'messaging/registration-token-not-registered') await doc.ref.delete();
      else logger.warn('Confirmation send failed', { code });
    }
  }
  return { sent };
});

// ---------------------------------------------------------------------------
// Errors from the app (crashes, unhandled rejections), written in the format Google Cloud
// Error Reporting picks up, so they are grouped and can alert by email. No personal data:
// the message, stack and page path only; never the grower's notes or location.
// ---------------------------------------------------------------------------

const clip = (v, n) => String(v ?? '').slice(0, n);

export const reportClientError = onCall({ enforceAppCheck: true, invoker: 'public' }, async (req) => {
  requireUser(req);
  await enforceLimit(req.auth.uid, 'reportClientError');
  const message = clip(req.data?.message, 500).trim();
  if (!message) throw new HttpsError('invalid-argument', 'message is required.');
  const stack = clip(req.data?.stack, 4000);
  const release = clip(req.data?.release, 40) || 'unknown';
  // Error Reporting groups by the stack; it needs the first line to name the error.
  const reportText = stack.startsWith(message) ? stack : `${message}\n${stack}`;
  logger.write({
    severity: 'ERROR',
    message: reportText,
    '@type': 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent',
    serviceContext: { service: 'haven-web', version: release },
    context: {
      httpRequest: {
        url: clip(req.data?.path, 200),
        userAgent: clip(req.rawRequest?.headers?.['user-agent'], 300),
      },
    },
    kind: clip(req.data?.kind, 40),
  });
  return { ok: true };
});

// ---------------------------------------------------------------------------
// "Delete my account and data", from the account panel. The app sends the word DELETE
// so a stray call can't wipe a diary.
// ---------------------------------------------------------------------------

export const deleteMyAccount = onCall({ enforceAppCheck: true, invoker: 'public' }, async (req) => {
  requireUser(req);
  if (req.data?.confirm !== 'DELETE') {
    throw new HttpsError('failed-precondition', 'Confirm by sending the word DELETE.');
  }
  const counts = await deleteGrowerData(req.auth.uid);
  logger.info('Grower deleted their account', { counts });
  return { ok: true, counts };
});

// ---------------------------------------------------------------------------
// The label table in Firestore. Refreshed daily from the reviewed list (and, from Phase 2,
// the registry imports); on demand by the operator with the LABELS_ADMIN_TOKEN key.
// ---------------------------------------------------------------------------

const LABELS_ADMIN_TOKEN = defineSecret('LABELS_ADMIN_TOKEN');

export const refreshLabelTable = onSchedule({ schedule: 'every 24 hours', timeZone: 'UTC' }, async () => {
  const result = await refreshCuratedLabels();
  logger.info('Label table refreshed', result);
});

function sameSecret(given, expected) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(String(expected ?? ''));
  return a.length === b.length && b.length >= 32 && timingSafeEqual(a, b);
}

async function refreshEu() {
  return refreshEuRegistry({ db: getFirestore(), labelHash, labelsCollection: LABELS });
}

// The EU files change slowly and the residue file is large (~370 MB, streamed): weekly.
export const refreshEuLabels = onSchedule(
  { schedule: 'every monday 03:00', timeZone: 'UTC', memory: '1GiB', timeoutSeconds: 540 },
  async () => {
    const result = await refreshEu();
    logger.info('EU registry refreshed', result);
  }
);

export const refreshLabelTableNow = onRequest(
  { invoker: 'public', secrets: [LABELS_ADMIN_TOKEN], memory: '1GiB', timeoutSeconds: 540 },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Use POST.');
      return;
    }
    const given = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!sameSecret(given, LABELS_ADMIN_TOKEN.value())) {
      res.status(403).send('Forbidden.');
      return;
    }
    // ?source=eu refreshes the EU registry data; otherwise the reviewed table.
    const result = req.query.source === 'eu' ? await refreshEu() : await refreshCuratedLabels();
    logger.info('Label table refreshed on demand', { source: req.query.source ?? 'curated', ...result });
    res.json({ ok: true, ...result });
  }
);
