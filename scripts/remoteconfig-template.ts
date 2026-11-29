// Builds remoteconfig.template.json from the bundled label table so the
// over-the-air copy starts identical to the offline one.
// Usage: npx tsx scripts/remoteconfig-template.ts [cloudModelName]
import { writeFileSync } from 'node:fs';
import { DEFAULT_PRODUCTS } from '../src/data/products';

const cloudModel = process.argv[2] ?? 'gemini-3.8-flash';

const template = {
  parameters: {
    cloud_model_name: {
      defaultValue: { value: cloudModel },
      description: 'Cloud Gemini model used by Firebase AI Logic for hard notes and summaries.',
      valueType: 'STRING',
    },
    product_phi_table_json: {
      defaultValue: { value: JSON.stringify(DEFAULT_PRODUCTS) },
      description: 'Label table (waiting periods, re-entry, market rules). Sets every safe date.',
      valueType: 'JSON',
    },
  },
};

writeFileSync('remoteconfig.template.json', JSON.stringify(template, null, 2) + '\n');
console.log(`remoteconfig.template.json: ${DEFAULT_PRODUCTS.length} products, model ${cloudModel}`);
