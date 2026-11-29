import {
  HarvestSafetyState,
  PlotSafetySummary,
  ProductEntry,
  RepeatSprayWarning,
  SprayRecord,
} from '../types';

/** Normalize crop names across global English, Spanish, French, Portuguese & regional spellings */
export function normalizeCropName(raw: string): string {
  const c = raw.trim().toLowerCase();
  const map: Record<string, string> = {
    tomatoes: 'tomato',
    tomates: 'tomato',
    tometo: 'tomato',
    tomatos: 'tomato',
    peppers: 'pepper',
    pimientos: 'pepper',
    pepers: 'pepper',
    'bell pepper': 'pepper',
    'bell peppers': 'pepper',
    'chili pepper': 'pepper',
    'chili peppers': 'pepper',
    chili: 'pepper',
    chillies: 'pepper',
    atarodo: 'pepper',
    tatashe: 'pepper',
    okro: 'okra',
    okras: 'okra',
    bean: 'beans',
    frijoles: 'beans',
    feijao: 'beans',
    cowpeas: 'cowpea',
    onions: 'onion',
    cucumbers: 'cucumber',
    cucmber: 'cucumber',
    watermelons: 'watermelon',
    sandía: 'watermelon',
    sandia: 'watermelon',
    melons: 'watermelon',
    melon: 'watermelon',
    cabbages: 'cabbage',
    yams: 'yam',
    corn: 'maize',
    maíz: 'maize',
    maiz: 'maize',
    sweetcorn: 'maize',
    grapes: 'grape',
    uvas: 'grape',
    raisins: 'grape',
    vineyard: 'grape',
    strawberries: 'strawberry',
    fresas: 'strawberry',
    morango: 'strawberry',
    berries: 'strawberry',
    potatoes: 'potato',
    papas: 'potato',
    spuds: 'potato',
    apples: 'apple',
    manzanas: 'apple',
  };
  return map[c] ?? c;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function matchProductFromTable(
  productText: string,
  products: ProductEntry[]
): ProductEntry | null {
  if (!productText || !productText.trim()) return null;
  const q = productText.trim().toLowerCase();

  const byId = products.find((p) => p.id === q);
  if (byId) return byId;

  const mentioned = findMentionedProducts(q, products);
  if (mentioned.length > 0) return mentioned[0];

  for (const p of products) {
    if (q.length >= 4 && productTerms(p).some((c) => containsWord(c, q))) return p;
  }

  const tokens = q.split(/[\s,/.;:!?()-]+/).filter((t) => t.length >= 4);
  let bestProduct: ProductEntry | null = null;
  let bestDistance = Infinity;

  for (const p of products) {
    const candidates = [
      ...p.aliases.map((a) => a.toLowerCase()),
      ...p.commonBrands.map((b) => b.toLowerCase()),
    ];
    for (const token of tokens) {
      for (const cand of candidates) {
        const candWord = cand.split(' ')[0];
        if (candWord.length < 5) continue;
        const maxDist = candWord.length >= 7 ? 2 : 1;
        if (Math.abs(token.length - candWord.length) > maxDist) continue;
        const dist = levenshtein(token, candWord);
        if (dist <= maxDist && dist < bestDistance) {
          bestDistance = dist;
          bestProduct = p;
        }
      }
    }
  }

  return bestProduct;
}

function productTerms(p: ProductEntry): string[] {
  return [
    p.id,
    p.activeIngredient.toLowerCase(),
    ...p.commonBrands.map((b) => b.toLowerCase()),
    ...p.aliases.map((a) => a.toLowerCase()),
  ];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWord(text: string, term: string): boolean {
  if (!term) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}

export function findMentionedProducts(text: string, products: ProductEntry[]): ProductEntry[] {
  const lower = text.toLowerCase();
  const hits: { p: ProductEntry; at: number }[] = [];
  for (const p of products) {
    let first = Infinity;
    for (const term of productTerms(p)) {
      const m = new RegExp(
        `(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`,
        'iu'
      ).exec(lower);
      if (m && m.index < first) first = m.index;
    }
    if (first !== Infinity) hits.push({ p, at: first });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.p);
}

export function formatIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return formatIsoDate(dt);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = new Date(y1, m1 - 1, d1).getTime();
  const t2 = new Date(y2, m2 - 1, d2).getTime();
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

export function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function computeSafetyIntervals(
  product: ProductEntry,
  crop: string,
  sprayDateIso: string,
  todayIso: string = formatIsoDate(new Date()),
  loggedAtMs?: number
): {
  phiDays: number;
  reiHours: number;
  safeHarvestDate: string;
  safeReentryIso: string;
  daysRemaining: number;
  status: HarvestSafetyState;
  reentrySafe: boolean;
  reiMinutesRemaining: number;
} {
  const normalizedCrop = normalizeCropName(crop);
  const phiDays = product.cropPhiDays[normalizedCrop] ?? product.defaultPhiDays;
  const safeHarvestDate = addDaysIso(sprayDateIso, phiDays);
  const daysRemaining = diffDaysIso(todayIso, safeHarvestDate);

  const [y, m, d] = sprayDateIso.split('-').map(Number);
  // If sprayed today and we have the creation timestamp, start the REI clock at confirmation time;
  // otherwise start at 08:00 local on sprayDate.
  let sprayStartMs = new Date(y, m - 1, d, 8, 0, 0).getTime();
  if (loggedAtMs && sprayDateIso === todayIso) {
    sprayStartMs = loggedAtMs;
  }
  const safeReentryMs = sprayStartMs + product.reiHours * 60 * 60 * 1000;
  const nowMs = Date.now();
  const reiMinutesRemaining = Math.max(0, Math.ceil((safeReentryMs - nowMs) / 60_000));
  const reentrySafe = reiMinutesRemaining === 0;

  let status: HarvestSafetyState = daysRemaining <= 0 ? 'SAFE' : 'WAIT';
  if (product.restrictedWarning && daysRemaining > 0) {
    status = 'RESTRICTED';
  }

  return {
    phiDays,
    reiHours: product.reiHours,
    safeHarvestDate,
    safeReentryIso: new Date(safeReentryMs).toISOString(),
    daysRemaining: Math.max(0, daysRemaining),
    status,
    reentrySafe,
    reiMinutesRemaining,
  };
}

/**
 * Pure diary-based repeat-spray & mode-of-action stacking detector.
 * Flags when the same active ingredient OR same IRAC/FRAC chemical group is applied
 * multiple times to the same plot within 14 days (residue stacking + resistance risk).
 */
export function evaluateRepeatSprays(
  plotRecords: SprayRecord[],
  products: ProductEntry[] = []
): RepeatSprayWarning | undefined {
  if (plotRecords.length < 2) return undefined;
  const sorted = [...plotRecords].sort((a, b) => b.sprayDate.localeCompare(a.sprayDate));
  const latest = sorted[0];
  const groupById = new Map(products.map((p) => [p.id, p.chemicalGroup]));

  const sameActive14d = sorted.filter(
    (r) =>
      r.productId === latest.productId &&
      Math.abs(diffDaysIso(r.sprayDate, latest.sprayDate)) <= 14
  );
  const sameActive30d = sorted.filter(
    (r) =>
      r.productId === latest.productId &&
      Math.abs(diffDaysIso(r.sprayDate, latest.sprayDate)) <= 30
  );

  if (sameActive14d.length >= 2) {
    const shortName = latest.productName.split(' (')[0];
    return {
      kind: 'same_active',
      count14d: sameActive14d.length,
      count30d: sameActive30d.length,
      label: `Repeat active (${sameActive14d.length}× in 14d)`,
      detail: `${shortName} (${latest.activeIngredient}) was applied ${sameActive14d.length} times on this plot within 14 days. Back-to-back sprays can stack crop residue above MRLs even after a single waiting period ends, and speed up pest resistance.`,
    };
  }

  const latestGroup = groupById.get(latest.productId);
  if (latestGroup) {
    const sameGroup14d = sorted.filter(
      (r) =>
        groupById.get(r.productId) === latestGroup &&
        Math.abs(diffDaysIso(r.sprayDate, latest.sprayDate)) <= 14
    );
    if (sameGroup14d.length >= 2) {
      return {
        kind: 'same_group',
        count14d: sameGroup14d.length,
        count30d: sameGroup14d.length,
        label: `Same class (${sameGroup14d.length}× in 14d)`,
        detail: `${sameGroup14d.length} sprays from ${latestGroup} within 14 days on this plot. Switching brand names inside the same chemical group still stacks class residue and resistance.`,
      };
    }
  }

  return undefined;
}

export function summarizePlots(
  records: SprayRecord[],
  todayIso: string = formatIsoDate(new Date()),
  products: ProductEntry[] = []
): PlotSafetySummary[] {
  const groups = new Map<string, SprayRecord[]>();

  for (const rec of records) {
    const key = `${rec.plot.trim().toLowerCase()}__${normalizeCropName(rec.crop)}`;
    const list = groups.get(key) ?? [];
    list.push(rec);
    groups.set(key, list);
  }

  const summaries: PlotSafetySummary[] = [];
  const nowMs = Date.now();

  for (const list of groups.values()) {
    const sortedBySafeDate = [...list].sort((a, b) =>
      b.safeHarvestDate.localeCompare(a.safeHarvestDate)
    );
    const strictest = sortedBySafeDate[0];

    const sortedBySprayDate = [...list].sort(
      (a, b) =>
        b.sprayDate.localeCompare(a.sprayDate) || b.createdAt.localeCompare(a.createdAt)
    );
    const latest = sortedBySprayDate[0];

    const daysRemaining = Math.max(0, diffDaysIso(todayIso, strictest.safeHarvestDate));
    const safeReentryMs = new Date(latest.safeReentryIso).getTime();
    const reiMinutesRemaining = Number.isNaN(safeReentryMs)
      ? 0
      : Math.max(0, Math.ceil((safeReentryMs - nowMs) / 60_000));
    const reentrySafe = reiMinutesRemaining === 0;

    const areaRecord = sortedBySprayDate.find((r) => typeof r.plotAreaHa === 'number' && r.plotAreaHa > 0);
    const plotAreaHa = areaRecord?.plotAreaHa ?? 1.0;

    const euExportEligible = list.every((r) => r.markets?.euExportAllowed !== false);
    const usEpaEligible = list.every((r) => r.markets?.usEpaAllowed !== false);
    const omriOrganicEligible = list.every((r) => r.markets?.omriOrganic === true);

    let status: HarvestSafetyState = daysRemaining <= 0 ? 'SAFE' : 'WAIT';
    if (strictest.restrictedWarning && daysRemaining > 0) {
      status = 'RESTRICTED';
    }

    const repeatWarning = evaluateRepeatSprays(list, products);

    summaries.push({
      plot: latest.plot,
      crop: latest.crop,
      plotAreaHa,
      latestRecord: latest,
      recordCount: list.length,
      safeHarvestDate: strictest.safeHarvestDate,
      daysRemaining,
      status,
      reentrySafe,
      reiMinutesRemaining,
      euExportEligible,
      usEpaEligible,
      omriOrganicEligible,
      repeatWarning,
      restrictedWarning: strictest.restrictedWarning,
    });
  }

  return summaries.sort((a, b) => b.daysRemaining - a.daysRemaining);
}

export function resolveRelativeDate(
  text: string,
  today: Date = new Date()
): string | null {
  const t = text.toLowerCase();
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  const isoMatch = t.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  if (/\b(today|this morning|this evening|tonight|hoy|hoje)\b/.test(t) || t.includes("aujourd'hui")) {
    return formatIsoDate(base);
  }
  if (/\b(yesterday|yesterdy|yestaday|ayer|hier|ontem)\b/.test(t)) {
    base.setDate(base.getDate() - 1);
    return formatIsoDate(base);
  }
  if (/\b(a week ago|last week|1 week ago|hace una semana)\b/.test(t)) {
    base.setDate(base.getDate() - 7);
    return formatIsoDate(base);
  }

  const wordNums: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    dos: 2,
    tres: 3,
    cuatro: 4,
    cinco: 5,
  };

  const numDaysMatch = t.match(
    /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+days?\s+(ago|back)\b/
  );
  if (numDaysMatch) {
    const rawN = numDaysMatch[1];
    const n = wordNums[rawN] ?? parseInt(rawN, 10);
    if (!Number.isNaN(n)) {
      base.setDate(base.getDate() - n);
      return formatIsoDate(base);
    }
  }

  const esDaysMatch = t.match(/\bhace\s+(\d+|dos|tres|cuatro|cinco)\s+d[ií]as\b/);
  if (esDaysMatch) {
    const rawN = esDaysMatch[1];
    const n = wordNums[rawN] ?? parseInt(rawN, 10);
    if (!Number.isNaN(n)) {
      base.setDate(base.getDate() - n);
      return formatIsoDate(base);
    }
  }

  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (let i = 0; i < weekdays.length; i++) {
    if (t.includes(`last ${weekdays[i]}`) || t.includes(`on ${weekdays[i]}`)) {
      const currentDay = base.getDay();
      let delta = currentDay - i;
      if (delta <= 0) delta += 7;
      base.setDate(base.getDate() - delta);
      return formatIsoDate(base);
    }
  }

  return null;
}
