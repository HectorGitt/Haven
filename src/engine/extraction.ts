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

export const EXPIRY_PATTERN =
  /\b(expired|expiry|out of date|exp\s*202[0-5]|vencid[oa]|caducad[oa]|périmé)\b/i;

/**
 * Turn a model's JSON answer into a draft. Pure (no Firebase, no clock unless `today` is
 * omitted) so it can be tested against real model outputs.
 *
 * The model is helpful, not trusted: the product must resolve through the label table,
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

  const multipleNamed = findMentionedProducts(rawInput, products).length > 1;
  const multiOrAmbig =
    Boolean(obj.multipleProductsOrAmbiguous) ||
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
        : obj.multipleProductsOrAmbiguous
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
