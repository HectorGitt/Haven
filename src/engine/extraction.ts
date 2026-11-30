import {
  findMentionedProducts,
  formatIsoDate,
  matchProductFromTable,
  normalizeCropName,
  resolveRelativeDate,
} from './safetyMath';
import type { ExtractedSprayItem, ParsedSprayDraft, ProductEntry } from '../types';

export interface LabelReading {
  readable: boolean;
  /** False when the label is clearly not a pesticide (a fertilizer, seed, food…). */
  isPesticide: boolean;
  brandName: string;
  activeIngredient: string;
  registrationNumber: string;
  /** Days-to-harvest (PHI) printed on the physical bottle label, or null when not visible. */
  printedPhiDays?: number | null;
  /** Restricted-entry interval (hours) printed on the physical bottle label, or null when not visible. */
  printedReiHours?: number | null;
}

export type LabelMatch =
  | { status: 'matched'; product: ProductEntry; via: 'brand' | 'ingredient' }
  | { status: 'conflict'; byBrand: ProductEntry; byIngredient: ProductEntry }
  | { status: 'unknown' }
  | { status: 'not_pesticide' }
  | { status: 'unreadable' };

/**
 * Match what a model read off a product label against the label table. The model only
 * transcribes; code decides the product. If brand and active ingredient point to
 * different products, nothing is filled in.
 */
export function matchLabelReading(reading: LabelReading, products: ProductEntry[]): LabelMatch {
  const brand = reading.brandName.trim();
  const active = reading.activeIngredient.trim();
  if (!reading.readable || (!brand && !active)) return { status: 'unreadable' };
  if (!reading.isPesticide) return { status: 'not_pesticide' };

  // Labels are printed text, so only exact name matches count here: a typo-tolerant match
  // on a misread label could put the wrong waiting period on a crop.
  const byBrand = brand ? (findMentionedProducts(brand, products)[0] ?? null) : null;
  const byIngredient = active ? (findMentionedProducts(active, products)[0] ?? null) : null;

  if (byBrand && byIngredient && byBrand.id !== byIngredient.id) {
    return { status: 'conflict', byBrand, byIngredient };
  }
  if (byBrand) return { status: 'matched', product: byBrand, via: 'brand' };
  if (byIngredient) return { status: 'matched', product: byIngredient, via: 'ingredient' };
  return { status: 'unknown' };
}

/** Rough language guess from telltale words; only used to label the note for the farmer. */
export function detectLanguage(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(ayer|apliqué|aplicamos|lote|tomates|uvas|fresas|hace)\b/.test(lower)) return 'es';
  if (/\b(hier|pulvérisé|parcelle|aujourd'hui)\b/.test(lower)) return 'fr';
  if (/\b(ontem|apliquei|talhão)\b/.test(lower)) return 'pt';
  return 'en';
}

/** Words that can join a second product or plot in a note (English, Spanish, French, Portuguese). */
const SECOND_ITEM_LINK = /\b(and|plus|then|also|with|mix|mixed|mixing|y|con|luego|et|avec|puis|e|com|depois)\b|&|\+/i;

export const EXPIRY_PATTERN =
  /\b(expired|expiry|out of date|exp\s*202[0-5]|vencid[oa]|caducad[oa]|périmé)\b/i;

/**
 * Turn a model's JSON answer into a draft. Pure (no Firebase, no clock unless `today` is
 * omitted) so it can be tested against real model outputs.
 *
 * The AI reads the note; the label sets the date: the product must resolve through the label table,
 * dates on the device come from code when the note has a phrase code understands, and
 * the fields Nano got wrong in testing (splits, confidence, notes) are worked out here.
 */
export function mapModelOutput(
  obj: Record<string, unknown>,
  ctx: {
    rawInput: string;
    onDevice: boolean;
    escalated: boolean;
    products: ProductEntry[];
    today?: Date;
  }
): Omit<ParsedSprayDraft, 'telemetry'> {
  const { rawInput, onDevice, escalated, products } = ctx;
  const today = ctx.today ?? new Date();
  const todayIso = formatIsoDate(today);

  const productText = String(obj.productText ?? '').trim();
  // Product: the model's text through the label table, or failing that a product the note
  // names outright. Never a typo-match over the whole sentence: that once turned
  // "supply shed" into Ridomil.
  const matched =
    (productText ? matchProductFromTable(productText, products) : null) ??
    findMentionedProducts(rawInput, products)[0] ??
    null;
  const crop = normalizeCropName(String(obj.crop ?? 'unknown'));
  const plot = String(obj.plot ?? 'Main Plot').trim() || 'Main Plot';

  // Date: on the device, code wins whenever the note has a date phrase it understands
  // (Nano has returned a plausible but wrong calendar date). Cloud splits keep their own
  // per-entry dates, since one note can hold several.
  const rawDate = String(obj.sprayDate ?? '').trim();
  const modelDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  const codeDate = resolveRelativeDate(rawInput, today);
  const sprayDate = (onDevice ? (codeDate ?? modelDate) : (modelDate ?? codeDate)) ?? todayIso;

  // Nano doesn't split notes (it copied the main spray into additionalItems in testing);
  // a note naming more than one product is flagged here and goes to the cloud.
  const rawExtra = !onDevice && Array.isArray(obj.additionalItems) ? obj.additionalItems : [];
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

  const mentioned = findMentionedProducts(rawInput, products);
  const multipleNamed = mentioned.length > 1;
  // Nano sets its "more than one spray" flag on plain one-product notes too. On the device,
  // code overrules it only when the note names exactly the one product that matched and has
  // no word that could join a second one; anything else still goes to the cloud.
  const nanoFlagOverruled =
    onDevice &&
    matched !== null &&
    mentioned.length === 1 &&
    mentioned[0].id === matched.id &&
    !SECOND_ITEM_LINK.test(rawInput);
  const modelFlag = Boolean(obj.multipleProductsOrAmbiguous) && !nanoFlagOverruled;
  const multiOrAmbig =
    modelFlag ||
    additionalItems.length > 0 ||
    multipleNamed ||
    !matched;
  const confidence: ParsedSprayDraft['confidence'] =
    !onDevice &&
    (obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low')
      ? obj.confidence
      : matched
        ? 'high'
        : 'low';
  // Nano's free-text notes were filler ("none", the note repeated), so on the device the
  // note says what code actually found.
  const ambiguityNote = !onDevice
    ? obj.ambiguityNote
      ? String(obj.ambiguityNote)
      : undefined
    : !matched
      ? "Haven couldn't find this product in the label table. Check the name on the label."
      : multipleNamed
        ? 'This note mentions more than one product.'
        : modelFlag
          ? 'Gemini Nano thinks this note may cover more than one spray.'
          : undefined;

  return {
    rawInput,
    detectedLanguage:
      !onDevice &&
      typeof obj.detectedLanguage === 'string' &&
      /^[a-z]{2}$/.test(obj.detectedLanguage)
        ? obj.detectedLanguage
        : detectLanguage(rawInput),
    productText: productText || (matched?.commonBrands[0] ?? ''),
    matchedProductId: matched?.id ?? null,
    crop,
    plot,
    sprayDate,
    additionalItems: additionalItems.length > 0 ? additionalItems : undefined,
    expiryFlagged: (!onDevice && Boolean(obj.expiryFlagged)) || EXPIRY_PATTERN.test(rawInput),
    confidence,
    needsCloudEscalation: !escalated && (multiOrAmbig || confidence === 'low'),
    ambiguityNote,
  };
}

/**
 * The offline rules engine: reads a note with plain matching, no model. This is what a
 * budget phone with no signal runs, so it has to be good on its own.
 */
export function parseNoteWithRules(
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
  const detectedLanguage = detectLanguage(input);

  const matchedProducts: ProductEntry[] = findMentionedProducts(lower, products);

  let primaryProduct: ProductEntry | null = matchedProducts[0] ?? null;
  if (!primaryProduct) {
    primaryProduct = matchProductFromTable(input, products);
  }

  const foundCrop = extractCrop(input);
  const foundPlot = extractPlot(input);

  const resolvedDate = resolveRelativeDate(input, today) ?? formatIsoDate(today);
  const multipleProducts = matchedProducts.length > 1 || /\band\b.*\b(then|also)\b/i.test(input);
  const unknownChemical = !primaryProduct;
  const expiryFlagged = EXPIRY_PATTERN.test(input);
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

// ---------------------------------------------------------------------------
// Crop and plot extraction for the offline rules engine. General patterns, not lists of
// known answers: measured on held-out notes it had never seen (src/data/heldOutCases.ts).
// ---------------------------------------------------------------------------

const CROP_TERMS: [string, string][] = [
  ['garden egg', 'garden egg'], ['eggplant', 'eggplant'], ['aubergine', 'eggplant'],
  ['bell pepper', 'pepper'], ['chili pepper', 'pepper'], ['chilli', 'pepper'], ['chili', 'pepper'],
  ['pepper', 'pepper'], ['peper', 'pepper'], ['pimiento', 'pepper'], ['atarodo', 'pepper'], ['tatashe', 'pepper'],
  ['tomato', 'tomato'], ['tomatoe', 'tomato'], ['tometo', 'tomato'], ['tomate', 'tomato'],
  ['pomme de terre', 'potato'], ['pommes de terre', 'potato'], ['potato', 'potato'], ['potatoe', 'potato'],
  ['papa', 'potato'], ['patata', 'potato'], ['spud', 'potato'],
  ['strawberries', 'strawberry'], ['strawberry', 'strawberry'], ['fresa', 'strawberry'], ['morango', 'strawberry'],
  ['watermelon', 'watermelon'], ['sandía', 'watermelon'], ['sandia', 'watermelon'], ['melon', 'watermelon'],
  ['cucumber', 'cucumber'], ['cucmber', 'cucumber'], ['pepino', 'cucumber'], ['concombre', 'cucumber'],
  ['cowpea', 'cowpea'], ['beans', 'beans'], ['bean', 'beans'], ['frijol', 'beans'], ['frijoles', 'beans'], ['feijão', 'beans'],
  ['grape', 'grape'], ['uva', 'grape'], ['raisin', 'grape'],
  ['apple', 'apple'], ['manzana', 'apple'], ['pomme', 'apple'],
  ['okra', 'okra'], ['okro', 'okra'], ['maize', 'maize'], ['maíz', 'maize'], ['maiz', 'maize'], ['corn', 'maize'],
  ['cabbage', 'cabbage'], ['chou', 'cabbage'], ['repollo', 'cabbage'], ['onion', 'onion'], ['cebolla', 'onion'], ['oignon', 'onion'],
  ['cassava', 'cassava'], ['yam', 'yam'], ['cocoa', 'cocoa'], ['sorghum', 'sorghum'],
];

/** The first crop the note mentions, as a whole word (plurals allowed). */
export function extractCrop(input: string): string {
  let best: { at: number; crop: string; len: number } | null = null;
  for (const [term, crop] of CROP_TERMS) {
    const m = new RegExp(String.raw`(?<![\p{L}])${term}(?:e?s)?(?![\p{L}])`, 'iu').exec(input);
    if (m && (!best || m.index < best.at || (m.index === best.at && term.length > best.len))) {
      best = { at: m.index, crop, len: term.length };
    }
  }
  return best?.crop ?? 'unknown';
}

const PLACE =
  'high tunnel|polytunnel|tunnel|greenhouse|polyhouse|nursery|plot|block|bed|field|farm|garden|orchard|vineyard|ranch|sector|terrace|section|ridge|strip|estate|lote|parcela|parcelle|invernadero|talhão';
const POSITION =
  'north|south|east|west|upper|lower|top|bottom|back|front|main|old|new|big|small|home|river|hill|hillside|valley|middle|inner|outer';
const NOT_A_NAME = /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|yesterday|the|my|our)$/i;

const titleCase = (s: string) =>
  s
    .split(/\s+/)
    .map((w) => (/^\d/.test(w) || w.length === 1 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');

/** Where the spray went, or "Main Plot" when the note doesn't say. */
export function extractPlot(rawInput: string): string {
  // "Vineyard 2 days ago" is not Vineyard 2: drop time counts before looking for an ID.
  const input = rawInput.replace(
    /\b\d+\s+(?:days?|weeks?|hours?|months?|días|dias|semanas?|jours?|semaines?)\b/giu,
    ','
  );

  // 1. A place word with an ID: "tunnel 3", "Block C", "Lote 9", "Lote Norte", "plot B".
  const withId = new RegExp(
    String.raw`(?<![\p{L}])(${PLACE})\s+(\d+[a-z]?|norte|sur|este|oeste|nord|sud|ouest|[ivx]+|[a-z])(?=$|[\s,.;:!?)])(\s+\S+)?`,
    'giu'
  );
  for (const m of input.matchAll(withId)) {
    const id = m[2];
    const next = (m[3] ?? '').trim();
    const isLetter = /^[a-z]$/i.test(id);
    // A lone letter only counts as an ID when it looks like one: "Plot A", "block b," or
    // "plot B 5 days", never "farm a week ago".
    if (isLetter && id === id.toLowerCase() && next && !/^\d/.test(next) && !/^[,.;]/.test(input.slice((m.index ?? 0) + m[1].length + 1 + id.length))) {
      continue;
    }
    if (/^[ivx]+$/i.test(id) && id.length > 1 && !/^(ii|iii|iv|vi|vii|viii|ix|xi|xii)$/i.test(id)) continue;
    return titleCase(`${m[1]} ${id}`);
  }

  // 2. A position and a place: "lower field", "North Farm", "back plot".
  const positioned = new RegExp(
    String.raw`(?<![\p{L}])((?:${POSITION})\s+(?:${PLACE}))(?![\p{L}])`,
    'iu'
  ).exec(input);
  if (positioned) return titleCase(positioned[1]);

  // 3. A named place: "at Hilltop", "in Hillside Vineyard". Names are capitalised.
  for (const m of input.matchAll(/\b(?:at|in)\s+((?:[A-Z][\p{L}'-]+)(?:\s+[A-Z0-9][\p{L}0-9'-]*)?)/gu)) {
    const first = m[1].split(/\s+/)[0];
    if (!NOT_A_NAME.test(first) && extractCrop(m[1]) === 'unknown') return m[1];
  }

  // 4. A landmark: "near the river", "behind the house", "by the shed".
  const landmark = /\b((?:near|behind|beside|by|next to|along|across from)\s+the\s+[\p{L}]+)/iu.exec(input);
  if (landmark) return landmark[1].toLowerCase();

  // 5. A bare place word: "in the greenhouse", "cowpea farm yesterday".
  const bare = new RegExp(String.raw`(?<![\p{L}])(${PLACE})(?![\p{L}])`, 'iu').exec(input);
  if (bare) return titleCase(bare[1]);

  return 'Main Plot';
}

/**
 * Combine a label photo read after the fact with the entries Cloud Gemini split from the
 * note. A matched label sets the first entry's product (the bottle beats the words, as when
 * scanning online); anything else is reported to the grower, never guessed.
 */
export function applyLabelToEntries(
  entries: ExtractedSprayItem[],
  match: LabelMatch,
  reading: LabelReading
): { entries: ExtractedSprayItem[]; note: string } {
  const printed = [reading.brandName, reading.activeIngredient].filter(Boolean).join(' · ');
  if (match.status === 'matched') {
    const [first, ...rest] = entries;
    const p = match.product;
    const replaced = first?.matchedProductId && first.matchedProductId !== p.id;
    const updated = first
      ? { ...first, matchedProductId: p.id, productText: reading.brandName || p.commonBrands[0] }
      : first;
    return {
      entries: updated ? [updated, ...rest] : entries,
      note: replaced
        ? `Label photo: ${printed}. The note named a different product; the label was used for the first entry. Check it.`
        : `Label photo: ${printed}. Product taken from the label.`,
    };
  }
  const note =
    match.status === 'conflict'
      ? `Label photo: the brand and the active ingredient point to different products (${match.byBrand.commonBrands[0]} vs ${match.byIngredient.activeIngredient}). Pick the product yourself.`
      : match.status === 'not_pesticide'
        ? `Label photo: "${printed}" doesn't look like a pesticide, so it has no waiting period.`
        : match.status === 'unknown'
          ? `Label photo: "${printed}" isn't in the label table, so Haven can't give a safe date for it.`
          : "Label photo: couldn't read a label in the photo.";
  return { entries, note };
}
