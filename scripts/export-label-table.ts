// Writes the reviewed label table to functions/data/curated-labels.json, which the
// refreshLabelTable function loads into Firestore. tests/labels.test.ts fails if the two
// copies ever drift. Usage: npx tsx scripts/export-label-table.ts
import { writeFileSync } from 'node:fs';
import { DEFAULT_PRODUCTS } from '../src/data/products';

writeFileSync('functions/data/curated-labels.json', JSON.stringify(DEFAULT_PRODUCTS, null, 1) + '\n');
console.log(`functions/data/curated-labels.json: ${DEFAULT_PRODUCTS.length} products`);
