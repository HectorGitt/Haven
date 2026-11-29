// End-to-end: the label table comes from Firestore, and a correction made on the server
// reaches an open phone without a reload. Same setup as coop.e2e.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { refreshCuratedLabels } from '../../functions/labels.js';

const requireFn = createRequire(new URL('../../functions/package.json', import.meta.url));
const { initializeApp, getApps } = requireFn('firebase-admin/app');
const { getFirestore } = requireFn('firebase-admin/firestore');

const PORT = 4174;
const APP_URL = `http://127.0.0.1:${PORT}/`;
let server;
let browser;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the Firestore emulator.');
  if (!getApps().length) initializeApp({ projectId: 'demo-haven' });
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(APP_URL)).ok) break;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
});

test('the label table is live from Firestore, and a correction reaches an open phone', async () => {
  const db = getFirestore();
  await refreshCuratedLabels({ db });

  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await page.goto(APP_URL);
  await page.locator('.nav').getByRole('button', { name: 'Under the hood' }).click();
  await page.getByText('Live from Firestore').waitFor({ timeout: 30000 });

  const karateRow = page.locator('tr', { hasText: 'Lambda-cyhalothrin' }).first();
  const before = (await karateRow.textContent()) ?? '';
  assert.match(before, /\b7 d\b/, 'starts at the reviewed 7-day wait');

  // A correction on the server (as refreshLabelTable or a reviewer would write it).
  await db.doc('label_products/lambda-cyhalothrin').update({ defaultPhiDays: 11 });
  await karateRow.getByText('11 d').waitFor({ timeout: 20000 });
});
