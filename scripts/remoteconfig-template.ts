// Builds remoteconfig.template.json: settings only. The label table lives in Firestore
// (label_products), loaded by the refreshLabelTable function.
// Usage: npx tsx scripts/remoteconfig-template.ts [cloudModelName]
import { writeFileSync } from 'node:fs';

const cloudModel = process.argv[2] ?? 'gemini-3.8-flash';

const template = {
  parameters: {
    cloud_model_name: {
      defaultValue: { value: cloudModel },
      description: 'Cloud Gemini model used by Firebase AI Logic for hard notes and summaries.',
      valueType: 'STRING',
    },
  },
};

writeFileSync('remoteconfig.template.json', JSON.stringify(template, null, 2) + '\n');
console.log(`remoteconfig.template.json: model ${cloudModel}`);
