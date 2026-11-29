// End-to-end: two growers on two devices share a co-op room, with roles.
// Needs a build made with VITE_USE_EMULATORS=true and the Auth and Firestore emulators:
//   npx firebase-tools emulators:exec --only auth,firestore --project demo-haven "npm run test:e2e"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}/`;
let server;
let browser;

async function waitForServer(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  await waitForServer(URL);
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
});

async function openCoop(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${name}] page error:`, e.message));
  await page.goto(URL);
  await page.locator('.nav').getByRole('button', { name: 'Co-op gate' }).click();
  await page.getByLabel('Your farm or grower name').fill(name);
  return page;
}

test('a manager creates a room, a grower joins, and the manager makes them an inspector', async () => {
  const manager = await openCoop('Manager Farm');
  await manager.getByRole('button', { name: /Create new 6-letter code/ }).click();
  const code = (await manager.locator('.coop-code-pill code').textContent({ timeout: 20000 })).trim();
  assert.match(code, /^[A-Z0-9]{6}$/);
  await manager.getByText('you are manager').waitFor({ timeout: 20000 });
  // The room is live on Firestore, not just this tab's local copy.
  await manager.getByText('Live Firestore room').waitFor({ timeout: 20000 });

  const grower = await openCoop('Grower Farm');
  await grower.getByLabel('Have a Co-op code?').fill(code);
  await grower.getByRole('button', { name: /Join code/ }).click();
  await grower.getByText('you are grower').waitFor({ timeout: 20000 });
  await grower.getByText('Manager Farm').waitFor();

  // The manager sees the new member live, and changes their role.
  const roleSelect = manager.getByLabel('Role for Grower Farm');
  await roleSelect.waitFor({ timeout: 20000 });
  await roleSelect.selectOption('inspector');

  // The grower's screen updates live to the new role.
  await grower.getByText('you are inspector').waitFor({ timeout: 20000 });

  // A grower (now inspector) gets no manager controls.
  assert.equal(await grower.getByLabel('Role for Manager Farm').count(), 0);
});
