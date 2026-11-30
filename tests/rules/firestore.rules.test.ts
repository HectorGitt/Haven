// Firestore security rules, run against the emulator:
//   npx firebase-tools emulators:exec --only firestore --project demo-haven "npm run test:rules"
// Records come from the app's own builders, so the tests use exactly the shape it writes.
import { after, before, beforeEach, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, getDocs, collection, setDoc } from 'firebase/firestore';
import { buildSampleDemoRecords } from '../../src/services/storage';
import type { SprayRecord } from '../../src/types';

let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-haven',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(async () => env?.cleanup());
beforeEach(async () => env.clearFirestore());

const alice = () => env.authenticatedContext('alice').firestore();
const bob = () => env.authenticatedContext('bob').firestore();
const anon = () => env.unauthenticatedContext().firestore();

/** A record exactly as the app saves it (sample builder), marked as a real synced record. */
function aRecord(): SprayRecord {
  const r = buildSampleDemoRecords()[0];
  return { ...r, syncStatus: 'synced' };
}

describe('spray diary: users/{uid}/spray_records', () => {
  test('the owner can save and read their record', async () => {
    const r = aRecord();
    const ref = doc(alice(), 'users', 'alice', 'spray_records', r.id);
    await assertSucceeds(setDoc(ref, r));
    await assertSucceeds(getDoc(ref));
  });

  test('another grower can neither read nor write it', async () => {
    const r = aRecord();
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'users', 'alice', 'spray_records', r.id), r)
    );
    await assertFails(getDoc(doc(bob(), 'users', 'alice', 'spray_records', r.id)));
    await assertFails(getDocs(collection(bob(), 'users', 'alice', 'spray_records')));
    await assertFails(setDoc(doc(bob(), 'users', 'alice', 'spray_records', 'x1'), r));
    await assertFails(deleteDoc(doc(bob(), 'users', 'alice', 'spray_records', r.id)));
  });

  test('nobody signed out can read or write', async () => {
    const r = aRecord();
    await assertFails(setDoc(doc(anon(), 'users', 'alice', 'spray_records', r.id), r));
    await assertFails(getDoc(doc(anon(), 'users', 'alice', 'spray_records', r.id)));
  });

  test('a record without a safe-harvest date is refused', async () => {
    const r = aRecord();
    const broken = { ...r } as Partial<SprayRecord>;
    delete broken.safeHarvestDate;
    await assertFails(setDoc(doc(alice(), 'users', 'alice', 'spray_records', r.id), broken));
  });

  test('createdAt cannot be rewritten after saving', async () => {
    const r = aRecord();
    const ref = doc(alice(), 'users', 'alice', 'spray_records', r.id);
    await assertSucceeds(setDoc(ref, r));
    await assertFails(setDoc(ref, { ...r, createdAt: '2020-01-01T00:00:00.000Z' }));
  });
});

describe('reminder devices: users/{uid}/devices', () => {
  const device = { token: 'f'.repeat(160), tz: 'Africa/Lagos', createdAt: new Date().toISOString() };

  test('the owner can register this phone', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users', 'alice', 'devices', 'a'.repeat(32)), device));
  });

  test('unexpected fields are refused', async () => {
    await assertFails(
      setDoc(doc(alice(), 'users', 'alice', 'devices', 'a'.repeat(32)), { ...device, admin: true })
    );
  });

  test("another grower can't register a phone on someone else's account", async () => {
    await assertFails(setDoc(doc(bob(), 'users', 'alice', 'devices', 'a'.repeat(32)), device));
  });
});

describe('public crate passports: lot_passports', () => {
  test('anyone can open one by its QR id, but nobody can list them', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'lot_passports', 'p1'), { ownerUid: 'alice', id: 'p1' })
    );
    await assertSucceeds(getDoc(doc(anon(), 'lot_passports', 'p1')));
    await assertFails(getDocs(collection(anon(), 'lot_passports')));
    await assertFails(getDocs(collection(bob(), 'lot_passports')));
  });

  test("a grower can't delete someone else's passport", async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'lot_passports', 'p1'), { ownerUid: 'alice', id: 'p1' })
    );
    await assertFails(deleteDoc(doc(bob(), 'lot_passports', 'p1')));
    await assertSucceeds(deleteDoc(doc(alice(), 'lot_passports', 'p1')));
  });
});

describe('label table: label_products', () => {
  test('anyone can read the label table, signed in or not', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'label_products', 'lambda-cyhalothrin'), { id: 'lambda-cyhalothrin', defaultPhiDays: 7 })
    );
    await assertSucceeds(getDoc(doc(anon(), 'label_products', 'lambda-cyhalothrin')));
    await assertSucceeds(getDocs(collection(alice(), 'label_products')));
    await assertSucceeds(getDoc(doc(anon(), 'label_meta', 'current')));
  });

  test('no phone can add, change or delete a label', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'label_products', 'lambda-cyhalothrin'), { id: 'lambda-cyhalothrin', defaultPhiDays: 7 })
    );
    await assertFails(setDoc(doc(alice(), 'label_products', 'lambda-cyhalothrin'), { id: 'lambda-cyhalothrin', defaultPhiDays: 0 }));
    await assertFails(setDoc(doc(alice(), 'label_products', 'new-thing'), { id: 'new-thing' }));
    await assertFails(deleteDoc(doc(alice(), 'label_products', 'lambda-cyhalothrin')));
    await assertFails(setDoc(doc(alice(), 'label_meta', 'current'), { count: 0 }));
  });
});

describe('EU registry: eu_substances and eu_mrls', () => {
  test('anyone can read and search them; no phone can write', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'eu_substances', 'Spinetoram'), { name: 'Spinetoram', status: 'Not approved' });
      await setDoc(doc(ctx.firestore(), 'eu_mrls', '805_0231010'), { value: 0.01 });
    });
    await assertSucceeds(getDoc(doc(anon(), 'eu_substances', 'Spinetoram')));
    await assertSucceeds(getDocs(collection(anon(), 'eu_mrls')));
    await assertFails(setDoc(doc(alice(), 'eu_substances', 'Spinetoram'), { name: 'Spinetoram', status: 'Approved' }));
    await assertFails(setDoc(doc(alice(), 'eu_mrls', '805_0231010'), { value: 9 }));
    await assertFails(deleteDoc(doc(alice(), 'eu_mrls', '805_0231010')));
  });
});

describe('everything else', () => {
  test('the user root document and unknown collections are closed', async () => {
    await assertFails(getDoc(doc(alice(), 'users', 'alice')));
    await assertFails(setDoc(doc(alice(), 'users', 'alice'), { name: 'x' }));
    await assertFails(setDoc(doc(alice(), 'anything', 'x'), { a: 1 }));
  });
});
