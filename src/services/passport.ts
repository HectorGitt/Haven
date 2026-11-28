import { doc, getDoc, setDoc } from 'firebase/firestore';
import { ensureGrowerUid, getFirebaseRuntime } from './firebase';
import { normalizeCropName } from '../engine/safetyMath';
import type { PlotSafetySummary, RegionPack, SprayRecord } from '../types';

/**
 * Public lot passport stored at lot_passports/{id}. Anyone holding the QR can `get` it;
 * nobody can list the collection. No grower PII: farm label, plot and spray facts only.
 */
export interface LotPassport {
  id: string;
  passportId: string;
  lotCode: string;
  farmName: string;
  plot: string;
  crop: string;
  regionId: string;
  standardName: string;
  status: 'SAFE' | 'WAIT' | 'RESTRICTED';
  phiDays: number;
  reiHours: number;
  safeHarvestDate: string;
  productName: string;
  activeIngredient: string;
  lastSprayDate: string;
  recordCount: number;
  euExportEligible: boolean;
  usEpaEligible: boolean;
  omriOrganicEligible: boolean;
  restrictedWarning?: string;
  summary?: string;
  integrityHash: string;
  createdAt: string;
  updatedAt: string;
  ownerUid: string;
}

export interface PublishedLot {
  id: string;
  lotCode: string;
  url: string;
  createdAt: string;
  integrityHash: string;
  publishedAt: string;
}

const STORE_KEY = 'haven_lot_passports_v1';

export function plotKey(plot: string, crop: string): string {
  return `${plot.trim().toLowerCase()}__${normalizeCropName(crop)}`;
}

export function verifyUrl(id: string): string {
  return `${window.location.origin}/verify/${id}`;
}

export function loadPublishedLots(): Record<string, PublishedLot> {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') as Record<string, PublishedLot>;
  } catch {
    return {};
  }
}

function savePublishedLots(lots: Record<string, PublishedLot>) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(lots));
  } catch {
    /* storage full or blocked: the QR still works, it just gets a new id next time */
  }
}

/** Unguessable id: the QR link is the only way to find a passport. */
function newPassportId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 over the plot's record fingerprints, oldest first, so the order is stable. */
export function lotDigest(records: SprayRecord[]): Promise<string> {
  const chain = [...records]
    .sort((a, b) => a.sprayDate.localeCompare(b.sprayDate) || a.id.localeCompare(b.id))
    .map((r) => r.integrityHash)
    .join('|');
  return sha256Hex(chain);
}

/**
 * Publish (or refresh) one passport per plot. A plot keeps the same id and QR across
 * refreshes, so a printed crate label always shows that plot's latest confirmed sprays.
 */
export async function publishLotPassports(input: {
  summaries: PlotSafetySummary[];
  records: SprayRecord[];
  farmName: string;
  region: RegionPack;
  buyerSummary?: string;
}): Promise<Record<string, PublishedLot>> {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.db) throw new Error('Firebase is not configured in this build.');
  if (!navigator.onLine) throw new Error('Needs signal to publish.');
  const uid = await ensureGrowerUid();
  if (!uid) throw new Error('Could not sign in. Try again with signal.');

  const lots = loadPublishedLots();
  const now = new Date().toISOString();

  for (const s of input.summaries) {
    const key = plotKey(s.plot, s.crop);
    const plotRecords = input.records.filter((r) => plotKey(r.plot, r.crop) === key);
    const existing = lots[key];
    const id = existing?.id ?? newPassportId();
    const createdAt = existing?.createdAt ?? now;
    const integrityHash = await lotDigest(plotRecords);
    const lotCode = `HVN-${id.slice(0, 6).toUpperCase()}`;
    // The strictest record (latest safe date) sets the label wait shown to the buyer.
    const strictest = plotRecords.find((r) => r.safeHarvestDate === s.safeHarvestDate) ?? s.latestRecord;

    const passport: LotPassport = {
      id,
      passportId: id,
      lotCode,
      farmName: input.farmName.trim().slice(0, 160) || 'Unnamed farm',
      plot: s.plot.slice(0, 120),
      crop: s.crop.slice(0, 80),
      regionId: input.region.id,
      standardName: input.region.standardName,
      status: s.status,
      phiDays: strictest.phiDays,
      reiHours: strictest.reiHours,
      safeHarvestDate: s.safeHarvestDate,
      productName: s.latestRecord.productName.slice(0, 200),
      activeIngredient: s.latestRecord.activeIngredient.slice(0, 200),
      lastSprayDate: s.latestRecord.sprayDate,
      recordCount: s.recordCount,
      euExportEligible: s.euExportEligible,
      usEpaEligible: s.usEpaEligible,
      omriOrganicEligible: s.omriOrganicEligible,
      restrictedWarning: s.restrictedWarning?.slice(0, 500),
      summary: input.buyerSummary?.slice(0, 2500),
      integrityHash,
      createdAt,
      updatedAt: now,
      ownerUid: uid,
    };

    await setDoc(doc(rt.db, 'lot_passports', id), passport);
    lots[key] = { id, lotCode, url: verifyUrl(id), createdAt, integrityHash, publishedAt: now };
  }

  savePublishedLots(lots);
  return lots;
}

export type FetchPassportResult =
  | { kind: 'found'; passport: LotPassport }
  | { kind: 'missing' }
  | { kind: 'offline' }
  | { kind: 'unconfigured' }
  | { kind: 'error'; message: string };

export async function fetchLotPassport(id: string): Promise<FetchPassportResult> {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.db) return { kind: 'unconfigured' };
  try {
    const snap = await getDoc(doc(rt.db, 'lot_passports', id));
    if (!snap.exists()) return navigator.onLine ? { kind: 'missing' } : { kind: 'offline' };
    return { kind: 'found', passport: snap.data() as LotPassport };
  } catch (err) {
    if (!navigator.onLine) return { kind: 'offline' };
    const code = (err as { code?: string }).code;
    // Rules deny reads of ids that don't exist the same way as malformed ones.
    if (code === 'permission-denied' || code === 'not-found') return { kind: 'missing' };
    return { kind: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}
