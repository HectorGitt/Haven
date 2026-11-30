// EU registry import (Phase 2): approval status of each active substance and the current
// EU maximum residue levels (MRLs) for Haven's crops, from the EU Pesticides Database
// (European Commission, DG SANTE; licence CC BY 4.0). Haven's labels map to EU substances
// and crops to EU product codes through a reviewed table, never by fuzzy matching.
import { readFileSync } from 'node:fs';

export const EU_SOURCES = {
  substances:
    'https://api.datalake.sante.service.ec.europa.eu/sante/pesticides/active-substances-download?format=json&api-version=v3.0',
  mrls:
    'https://api.datalake.sante.service.ec.europa.eu/sante/pesticides/pesticide-residues-mrls-download?language_code=EN&format=json&api-version=v3.0',
};

/** When the EU sets no specific MRL, the default limit applies (Reg. (EC) No 396/2005, Art. 18(1)(b)). */
export const EU_DEFAULT_MRL = 0.01;

export function loadEuMapping() {
  return JSON.parse(readFileSync(new URL('./data/eu-mapping.json', import.meta.url), 'utf8'));
}

/** '31/01/2029' -> '2029-01-31'; anything else -> null. */
export function euDate(value) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value ?? '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** The residue id in a link like '...details?lg_code=EN&pest_res_id_list=140'. */
export function residueIdFromUrl(url) {
  const m = /pest_res_id_list=(\d+)/.exec(String(url ?? ''));
  return m ? Number(m[1]) : null;
}

/** Active-substance records -> name -> what Haven needs about it. */
export function indexSubstances(records) {
  const index = new Map();
  for (const r of records) {
    const name = r?.substance_name;
    if (!name || index.has(name)) continue; // the file repeats a substance once per linked record
    index.set(name, {
      name,
      status: r.substance_status ?? 'Unknown',
      approvalDate: euDate(r.approval_date),
      expiryDate: euDate(r.expiry_date),
      cas: r.as_cas_number ?? null,
      residueId: residueIdFromUrl(r.pest_res_mrl_webpage),
      residueName: r.pesticide_residue_linked ?? null,
    });
  }
  return index;
}

/** The residue ids and product codes the import needs, from the mapping and substance index. */
export function wantedPairs(mapping, substanceIndex) {
  const residueIds = new Set();
  for (const names of Object.values(mapping.substances)) {
    for (const n of names) {
      const id = substanceIndex.get(n)?.residueId;
      if (id) residueIds.add(id);
    }
  }
  const codes = new Set(Object.values(mapping.crops).flat());
  return { residueIds, codes };
}

/**
 * Keep the currently applicable MRL for each wanted (residue, product); when several apply,
 * the one in force from the latest date. `residueIds: null` keeps every residue on the
 * wanted products. Returns Map "residueId|productCode" -> limit.
 */
export function collectMrls(records, { residueIds = null, codes }) {
  const out = new Map();
  for (const r of records) {
    if (r?.applicability !== 1) continue; // 1 = Applicable; 2 = no longer, 0 = not yet
    const rid = r.pesticide_residue_id;
    if ((residueIds && !residueIds.has(rid)) || !codes.has(r.product_code)) continue;
    const value = Number(r.mrl_value_only);
    if (!Number.isFinite(value)) continue;
    const from = euDate(r.application_date);
    const key = `${rid}|${r.product_code}`;
    const prev = out.get(key);
    if (prev && (prev.from ?? '') >= (from ?? '')) continue;
    out.set(key, {
      value,
      atLod: String(r.mrl_value ?? '').includes('*'), // '*' = at the limit of determination
      regulation: r.regulation_number ?? null,
      regulationUrl: r.regulation_url ?? null,
      from,
      product: r.product_name ?? null,
      residueName: r.pesticide_residue_name ? String(r.pesticide_residue_name).replace(/\s+/g, ' ').trim() : null,
    });
  }
  return out;
}

/**
 * The `eu` section for one Haven label: substance status, and per crop the EU limit for each
 * residue (or the EU default where none is set).
 */
export function buildEuSection(labelId, mapping, substanceIndex, mrls) {
  const names = mapping.substances[labelId];
  if (!names) return null;
  const substances = names.map((n) => {
    const s = substanceIndex.get(n);
    return s
      ? { name: s.name, status: s.status, approvalDate: s.approvalDate, expiryDate: s.expiryDate, cas: s.cas, residue: s.residueName }
      : { name: n, status: 'Not found', approvalDate: null, expiryDate: null, cas: null, residue: null };
  });
  const crops = {};
  for (const [crop, codes] of Object.entries(mapping.crops)) {
    const limits = [];
    for (const n of names) {
      const s = substanceIndex.get(n);
      if (!s?.residueId) continue;
      for (const code of codes) {
        const found = mrls.get(`${s.residueId}|${code}`);
        const hit = { ...found };
        delete hit.residueName; // the label already names its residue
        limits.push(
          found
            ? { substance: n, productCode: code, ...hit, isDefault: false }
            : { substance: n, productCode: code, value: EU_DEFAULT_MRL, atLod: true, isDefault: true }
        );
      }
    }
    if (limits.length) crops[crop] = limits;
  }
  return {
    approved: substances.every((s) => s.status === 'Approved'),
    substances,
    crops,
    unmappedCrops: Object.keys(mapping.unmappedCrops ?? {}),
    source: mapping.source,
  };
}

// ---------------------------------------------------------------------------
// The import itself: stream both EU files, keep what Haven needs, write it to the labels.
// ---------------------------------------------------------------------------

/** Read a newline-delimited JSON download line by line, without holding it in memory. */
export async function* ndjson(url, fetchFn = fetch) {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`EU download failed (${res.status}): ${url}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line.trim()) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

/** Below these the download is treated as broken and nothing is written. */
export const EU_SANITY = { minSubstances: 1000, minLimits: 50, minCropLimits: 1000 };

// The wider EU data lives in its own collections. Phones never sync these; the app queries
// them on demand (for example a bottle Haven doesn't know), so they cost nothing offline.
export const EU_SUBSTANCES = 'eu_substances';
export const EU_MRLS = 'eu_mrls';
export const EU_META = 'label_meta/eu';

/** A Firestore document id for a substance name ('/' is not allowed in ids). */
export function substanceDocId(name) {
  return String(name).replace(/%/g, '%25').replace(/\//g, '%2F');
}

/** One eu_substances document per EU active substance. */
export function substanceDocs(index) {
  const docs = new Map();
  for (const s of index.values()) {
    docs.set(substanceDocId(s.name), { ...s, searchName: s.name.toLowerCase() });
  }
  return docs;
}

/** One eu_mrls document per (residue, EU product) on Haven's crops, with the Haven crop names. */
export function mrlDocs(mrls, index, mapping) {
  const linked = new Map(); // residue id -> the active substances it comes from
  for (const s of index.values()) {
    if (s.residueId) linked.set(s.residueId, [...(linked.get(s.residueId) ?? []), s.name]);
  }
  const cropsByCode = new Map();
  for (const [crop, codes] of Object.entries(mapping.crops)) {
    for (const code of codes) cropsByCode.set(code, [...(cropsByCode.get(code) ?? []), crop]);
  }
  const docs = new Map();
  for (const [key, limit] of mrls) {
    const [rid, productCode] = key.split('|');
    const residueId = Number(rid);
    docs.set(`${residueId}_${productCode}`, {
      residueId,
      substances: linked.get(residueId) ?? [],
      productCode,
      crops: cropsByCode.get(productCode) ?? [],
      ...limit,
    });
  }
  return docs;
}

/**
 * Make a collection hold exactly `docs`: write the new and changed ones (by content hash) and
 * delete the ones the EU no longer lists. Only called once the download has passed the checks.
 */
export async function syncCollection(db, name, docs, hashFn) {
  const existing = new Map();
  const snap = await db.collection(name).select('hash').get();
  for (const d of snap.docs) existing.set(d.id, d.get('hash'));
  const writer = db.bulkWriter();
  let written = 0;
  let deleted = 0;
  for (const [id, data] of docs) {
    const hash = hashFn(data);
    if (existing.get(id) === hash) continue;
    writer.set(db.collection(name).doc(id), { ...data, hash });
    written++;
  }
  for (const id of existing.keys()) {
    if (docs.has(id)) continue;
    writer.delete(db.collection(name).doc(id));
    deleted++;
  }
  await writer.close();
  return { written, deleted };
}

export async function refreshEuRegistry({ db, fetchFn = fetch, mapping = loadEuMapping(), labelHash, labelsCollection, now = new Date(), sanity = EU_SANITY }) {
  const substances = [];
  for await (const r of ndjson(EU_SOURCES.substances, fetchFn)) substances.push(r);
  const index = indexSubstances(substances);
  if (index.size < sanity.minSubstances) {
    throw new Error(`EU substances look incomplete (${index.size}); nothing written.`);
  }
  const want = wantedPairs(mapping, index);
  // Every current limit on Haven's crops, for every residue; the labels use a subset of it.
  const current = [];
  for await (const r of ndjson(EU_SOURCES.mrls, fetchFn)) {
    if (r?.applicability === 1 && want.codes.has(r.product_code)) current.push(r);
  }
  const mrls = collectMrls(current, { residueIds: null, codes: want.codes });
  let labelLimits = 0;
  for (const key of mrls.keys()) if (want.residueIds.has(Number(key.split('|')[0]))) labelLimits++;
  if (labelLimits < sanity.minLimits) throw new Error(`EU limits look incomplete (${labelLimits}); nothing written.`);
  if (mrls.size < sanity.minCropLimits) throw new Error(`EU crop limits look incomplete (${mrls.size}); nothing written.`);

  const snap = await db.collection(labelsCollection).get();
  let updated = 0;
  const writer = db.bulkWriter();
  for (const d of snap.docs) {
    const section = buildEuSection(d.id, mapping, index, mrls);
    if (!section) continue;
    const hash = labelHash(section);
    if (d.data().euHash === hash) continue;
    writer.update(d.ref, { eu: { ...section, importedAt: now.toISOString() }, euHash: hash });
    updated++;
  }
  await writer.close();

  const substanceSync = await syncCollection(db, EU_SUBSTANCES, substanceDocs(index), labelHash);
  const mrlSync = await syncCollection(db, EU_MRLS, mrlDocs(mrls, index, mapping), labelHash);
  const result = {
    substances: index.size,
    limits: labelLimits,
    cropLimits: mrls.size,
    updated,
    substancesWritten: substanceSync.written,
    substancesDeleted: substanceSync.deleted,
    mrlsWritten: mrlSync.written,
    mrlsDeleted: mrlSync.deleted,
  };
  await db.doc(EU_META).set({
    substances: index.size,
    cropLimits: mrls.size,
    crops: Object.keys(mapping.crops),
    source: mapping.source,
    importedAt: now.toISOString(),
  });
  return result;
}
