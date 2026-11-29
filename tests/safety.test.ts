// Run with: npm test
// Covers the code that stands between the AI and a safe-harvest date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  applyLabelToEntries,
  extractPlot,
  mapModelOutput,
  matchLabelReading,
  parseNoteWithRules,
} from '../src/engine/extraction';
import { HELD_OUT_CASES } from '../src/data/heldOutCases';
import {
  computeSafetyIntervals,
  findMentionedProducts,
  matchProductFromTable,
  resolveRelativeDate,
} from '../src/engine/safetyMath';
import { sha256HexSync } from '../src/services/telemetry';
import { DEFAULT_PRODUCTS } from '../src/data/products';
import { BENCHMARK_CASES } from '../src/data/testCases';

const TODAY = new Date('2026-11-29T12:00:00');
const daysAgo = (n: number) => {
  const d = new Date(TODAY);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};
const product = (text: string) => matchProductFromTable(text, DEFAULT_PRODUCTS)?.id ?? null;

test('offline rules find the right product in every benchmark note', () => {
  for (const tc of BENCHMARK_CASES) {
    const got =
      findMentionedProducts(tc.input, DEFAULT_PRODUCTS)[0]?.id ??
      matchProductFromTable(tc.input, DEFAULT_PRODUCTS)?.id ??
      null;
    assert.equal(got, tc.expectedProductId, `${tc.id}: ${tc.input}`);
  }
});

test('code resolves the date in every benchmark note', () => {
  for (const tc of BENCHMARK_CASES) {
    assert.equal(
      resolveRelativeDate(tc.input, TODAY),
      daysAgo(-tc.expectedDateOffsetDays),
      `${tc.id}: ${tc.input}`
    );
  }
});

test('typos still match products', () => {
  assert.equal(product('karatee'), 'lambda-cyhalothrin');
  assert.equal(product('mankozb'), 'mancozeb');
  assert.equal(product('cymbsh'), 'cypermethrin');
  assert.equal(product('vertimek'), 'abamectin');
});

test('ordinary words never become products', () => {
  for (const text of ['shed', 'from', 'added', 'weed killer', 'fungicide', 'fungicide from the supply shed']) {
    assert.equal(product(text), null, text);
  }
});

test('the first product mentioned comes first', () => {
  const ids = findMentionedProducts(
    'Mixed Ridomil Gold and Karate on tomatoes, then Dithane on peppers',
    DEFAULT_PRODUCTS
  ).map((p) => p.id);
  assert.deepEqual(ids, ['metalaxyl-mancozeb', 'lambda-cyhalothrin', 'mancozeb']);
});

test('the safe date comes from the label table, crop-specific first', () => {
  const lambda = DEFAULT_PRODUCTS.find((p) => p.id === 'lambda-cyhalothrin')!;
  // Label: 7 days by default, 5 days for tomato.
  assert.equal(computeSafetyIntervals(lambda, 'tomato', '2026-11-28').safeHarvestDate, '2026-12-03');
  assert.equal(computeSafetyIntervals(lambda, 'cowpea', '2026-11-28').safeHarvestDate, '2026-12-12');
});

// Real Gemini Nano answers captured on a CPU-only laptop. Each was wrong in some way;
// the mapping must still produce the right record.
const nanoCases: {
  note: string;
  nano: Record<string, unknown>;
  want: { product: string | null; date: string; escalate: boolean };
}[] = [
  {
    note: 'Sprayed Karate on the tomatoes yesterday, North Block.',
    nano: { productText: 'Karate', crop: 'tomato', plot: 'North Block', sprayDate: 'today', multipleProductsOrAmbiguous: false },
    want: { product: 'lambda-cyhalothrin', date: daysAgo(1), escalate: false },
  },
  {
    note: 'spryed cymbsh for beans at east field 4 days ago',
    nano: { productText: 'cymbsh', crop: 'beans', plot: 'east field', sprayDate: daysAgo(7), multipleProductsOrAmbiguous: false },
    want: { product: 'cypermethrin', date: daysAgo(4), escalate: false },
  },
  {
    note: 'Applied Assail on apples at Orchard 3 three days ago.',
    nano: {
      productText: 'Assail', crop: 'apple', plot: 'Orchard 3', sprayDate: '-3', multipleProductsOrAmbiguous: false,
      additionalItems: [{ productText: 'Assail', crop: 'apple', plot: 'Orchard 3', sprayDate: '-3' }],
    },
    want: { product: 'acetamiprid', date: daysAgo(3), escalate: false },
  },
  {
    note: 'Sprayed that unmarked yellow jug fungicide from the supply shed on corn Field 2 yesterday.',
    nano: { productText: 'fungicide from the supply shed', crop: 'maize', plot: 'Field 2', sprayDate: 'today', multipleProductsOrAmbiguous: false },
    want: { product: null, date: daysAgo(1), escalate: true },
  },
  {
    note: 'Applied Lorsban on apples at Old Orchard 10 days ago and Gramoxone along the fence rows.',
    nano: { productText: 'Lorsban', crop: 'apple', plot: 'Old Orchard', sprayDate: '-1', multipleProductsOrAmbiguous: false },
    want: { product: 'chlorpyrifos', date: daysAgo(10), escalate: true },
  },
];

test('wrong Nano answers still become the right record', () => {
  for (const c of nanoCases) {
    const d = mapModelOutput(c.nano, {
      rawInput: c.note,
      onDevice: true,
      escalated: false,
      products: DEFAULT_PRODUCTS,
      today: TODAY,
    });
    assert.equal(d.matchedProductId, c.want.product, c.note);
    assert.equal(d.sprayDate, c.want.date, c.note);
    assert.equal(d.needsCloudEscalation, c.want.escalate, c.note);
    assert.equal(d.additionalItems, undefined, `${c.note}: Nano never splits`);
  }
});

test('cloud splits keep their entries and per-entry dates', () => {
  const d = mapModelOutput(
    {
      productText: 'Ridomil Gold', crop: 'tomato', plot: 'Back Plot', sprayDate: daysAgo(1),
      confidence: 'high', multipleProductsOrAmbiguous: true,
      additionalItems: [
        { productText: 'Karate', crop: 'tomato', plot: 'Back Plot', sprayDate: daysAgo(1) },
        { productText: 'Dithane', crop: 'pepper', plot: 'Back Plot', sprayDate: daysAgo(0) },
      ],
    },
    {
      rawInput: 'Mixed Ridomil Gold and Karate on tomatoes in Back Plot yesterday, Dithane on peppers today.',
      onDevice: false,
      escalated: true,
      products: DEFAULT_PRODUCTS,
      today: TODAY,
    }
  );
  assert.equal(d.matchedProductId, 'metalaxyl-mancozeb');
  assert.deepEqual(
    d.additionalItems?.map((i) => [i.matchedProductId, i.sprayDate]),
    [['lambda-cyhalothrin', daysAgo(1)], ['mancozeb', daysAgo(0)]]
  );
  assert.equal(d.needsCloudEscalation, false);
});

test('synchronous SHA-256 matches node:crypto', () => {
  for (const s of ['', 'abc', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), 'ünïcødé 🍅', 'q'.repeat(1000)]) {
    assert.equal(sha256HexSync(s), createHash('sha256').update(s, 'utf8').digest('hex'));
  }
});

// Label photos: the model only transcribes; code picks the product.
const reading = (brandName: string, activeIngredient: string, readable = true, isPesticide = true) => ({
  readable,
  isPesticide,
  brandName,
  activeIngredient,
  registrationNumber: '',
});

test('a printed label matches by brand or by active ingredient', () => {
  const byBrand = matchLabelReading(reading('Karate Zeon 5 CS', 'Lambda-cyhalothrin 50 g/L'), DEFAULT_PRODUCTS);
  assert.equal(byBrand.status === 'matched' && byBrand.product.id, 'lambda-cyhalothrin');
  const byIngredient = matchLabelReading(reading('Agro Star 25', 'Cypermethrin 250 g/L EC'), DEFAULT_PRODUCTS);
  assert.equal(byIngredient.status === 'matched' && byIngredient.via, 'ingredient');
  assert.equal(byIngredient.status === 'matched' && byIngredient.product.id, 'cypermethrin');
});

test('a label whose brand and ingredient disagree fills in nothing', () => {
  const m = matchLabelReading(reading('Karate Zeon', 'Mancozeb 80% WP'), DEFAULT_PRODUCTS);
  assert.equal(m.status, 'conflict');
});

test('unknown or unreadable labels never become a product', () => {
  assert.equal(matchLabelReading(reading('Supergrow Foliar', 'Seaweed extract'), DEFAULT_PRODUCTS).status, 'unknown');
  assert.equal(matchLabelReading(reading('', ''), DEFAULT_PRODUCTS).status, 'unreadable');
  assert.equal(matchLabelReading(reading('Supergrow Plus', 'Seaweed extract', true, false), DEFAULT_PRODUCTS).status, 'not_pesticide');
  assert.equal(matchLabelReading(reading('Karate', '', false), DEFAULT_PRODUCTS).status, 'unreadable');
  // No typo tolerance on printed labels: a misread name must not drift onto a product.
  assert.equal(matchLabelReading(reading('Karote', ''), DEFAULT_PRODUCTS).status, 'unknown');
});

// The offline rules engine is what a budget phone with no signal runs.
function scoreRules(cases: typeof BENCHMARK_CASES) {
  const misses: string[] = [];
  for (const tc of cases) {
    const r = parseNoteWithRules(tc.input, DEFAULT_PRODUCTS, TODAY);
    const want = daysAgo(-tc.expectedDateOffsetDays);
    const fields = {
      product: r.matchedProductId === tc.expectedProductId,
      crop: r.crop === tc.expectedCrop,
      plot: r.plot.toLowerCase() === tc.expectedPlot.toLowerCase(),
      date: r.sprayDate === want,
    };
    const wrong = Object.entries(fields).filter(([, ok]) => !ok).map(([k]) => k);
    if (wrong.length) misses.push(`${tc.id} (${wrong.join(', ')}): ${tc.input}`);
  }
  return misses;
}

test('offline rules read all four fields of every benchmark note', () => {
  assert.deepEqual(scoreRules(BENCHMARK_CASES), []);
});

test('offline rules on notes written after them: only the unknown brand is missed', () => {
  const misses = scoreRules(HELD_OUT_CASES);
  assert.deepEqual(misses.map((m) => m.split(' ')[0]), ['ho-01']);
  // And that note is sent on to the cloud rather than guessed.
  const r = parseNoteWithRules(HELD_OUT_CASES[0].input, DEFAULT_PRODUCTS, TODAY);
  assert.equal(r.matchedProductId, null);
  assert.equal(r.needsCloudEscalation, true);
});

test('a lone lowercase letter is not a plot ID', () => {
  assert.equal(extractPlot('sprayed karate on cowpea farm a week ago'), 'Farm');
  assert.equal(extractPlot('Plot A this morning'), 'Plot A');
  assert.equal(extractPlot('Used Ridomil on grapes at Hillside Vineyard 2 days ago'), 'Hillside Vineyard');
});

test('a label photo read after the fact sets the product, and nothing else is guessed', () => {
  const entries = [{ productText: '', matchedProductId: null, crop: 'tomato', plot: 'Plot 3', sprayDate: daysAgo(1) }];
  const karate = reading('Karate Zeon 5 CS', 'Lambda-cyhalothrin 50 g/L');
  const applied = applyLabelToEntries(entries, matchLabelReading(karate, DEFAULT_PRODUCTS), karate);
  assert.equal(applied.entries[0].matchedProductId, 'lambda-cyhalothrin');
  assert.equal(applied.entries[0].crop, 'tomato');

  const fert = reading('Supergrow Plus', 'Seaweed extract', true, false);
  const kept = applyLabelToEntries(entries, matchLabelReading(fert, DEFAULT_PRODUCTS), fert);
  assert.equal(kept.entries[0].matchedProductId, null);
  assert.match(kept.note, /doesn't look like a pesticide/);
});
