// Co-op rooms: roles (manager, grower, inspector) enforced by the security rules.
import { after, before, beforeEach, describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch } from 'firebase/firestore';

let env: RulesTestEnvironment;
const CODE = 'GREEN7';
const now = '2026-11-29T10:00:00.000Z';

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-haven',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(async () => env?.cleanup());
beforeEach(async () => env.clearFirestore());

const db = (uid: string) => env.authenticatedContext(uid).firestore();
const room = { code: CODE, name: 'GreenValley Co-op', createdByUid: 'mgr', createdAt: now, updatedAt: now };
const member = (role: string, name = 'Farm') => ({ role, growerName: name, farmCode: 'FARM-01', joinedAt: now });
/** A lot exactly as syncPlotsToCoopRoom publishes it. */
const lot = (owner: string, id = `${owner}_north-block_tomato`) => ({
  id,
  ownerUid: owner,
  growerName: 'Adebayo Farms',
  farmCode: 'FARM-01',
  plot: 'North Block',
  crop: 'tomato',
  estimatedKg: 1200,
  lastProduct: 'Karate (lambda-cyhalothrin)',
  lastSprayDate: '2026-11-27',
  safeHarvestDate: '2026-12-02',
  daysRemaining: 3,
  repeatSprays14d: 1,
  status: 'WAIT',
  euExportEligible: true,
  usEpaEligible: true,
  omriOrganicEligible: false,
  integrityHash: 'abc123def456',
  updatedAt: now,
});

/** Room with a manager, a grower and an inspector, set up without rules. */
async function seedRoom() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'coops', CODE), room);
    await setDoc(doc(f, 'coops', CODE, 'members', 'mgr'), member('manager'));
    await setDoc(doc(f, 'coops', CODE, 'members', 'grower1'), member('grower'));
    await setDoc(doc(f, 'coops', CODE, 'members', 'insp'), member('inspector'));
    await setDoc(doc(f, 'coops', CODE, 'lots', 'grower1_north-block_tomato'), lot('grower1'));
  });
}

describe('creating and joining a room', () => {
  test('the creator makes the room and becomes its manager in one batch', async () => {
    const f = db('mgr');
    const b = writeBatch(f);
    b.set(doc(f, 'coops', CODE), room);
    b.set(doc(f, 'coops', CODE, 'members', 'mgr'), member('manager'));
    await assertSucceeds(b.commit());
  });

  test('anyone with the code can join as a grower, but not as manager', async () => {
    await seedRoom();
    await assertSucceeds(setDoc(doc(db('newbie'), 'coops', CODE, 'members', 'newbie'), member('grower')));
    await assertFails(setDoc(doc(db('sneaky'), 'coops', CODE, 'members', 'sneaky'), member('manager')));
    await assertFails(setDoc(doc(db('sneaky'), 'coops', CODE, 'members', 'sneaky'), member('inspector')));
  });

  test("you can't add someone else as a member", async () => {
    await seedRoom();
    await assertFails(setDoc(doc(db('grower1'), 'coops', CODE, 'members', 'friend'), member('grower')));
  });

  test("a room's creator who has no membership yet (older rooms) can claim manager", async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'coops', CODE), room));
    await assertSucceeds(setDoc(doc(db('mgr'), 'coops', CODE, 'members', 'mgr'), member('manager')));
  });
});

describe('who can see and publish lots', () => {
  test('members read lots; outsiders who know the code do not', async () => {
    await seedRoom();
    for (const uid of ['mgr', 'grower1', 'insp']) {
      await assertSucceeds(getDocs(collection(db(uid), 'coops', CODE, 'lots')));
    }
    await assertFails(getDocs(collection(db('outsider'), 'coops', CODE, 'lots')));
    await assertFails(getDoc(doc(db('outsider'), 'coops', CODE, 'lots', 'grower1_north-block_tomato')));
  });

  test('growers and managers publish their own lots; inspectors cannot publish', async () => {
    await seedRoom();
    await assertSucceeds(setDoc(doc(db('mgr'), 'coops', CODE, 'lots', 'mgr_a'), lot('mgr', 'mgr_a')));
    await assertFails(setDoc(doc(db('insp'), 'coops', CODE, 'lots', 'insp_a'), lot('insp', 'insp_a')));
    await assertFails(setDoc(doc(db('outsider'), 'coops', CODE, 'lots', 'o_a'), lot('outsider', 'o_a')));
  });

  test("nobody can publish a lot as someone else, or edit another member's lot", async () => {
    await seedRoom();
    await assertFails(setDoc(doc(db('mgr'), 'coops', CODE, 'lots', 'fake'), lot('grower1', 'fake')));
    await assertFails(
      updateDoc(doc(db('mgr'), 'coops', CODE, 'lots', 'grower1_north-block_tomato'), { status: 'SAFE' })
    );
  });
});

describe('managing the room', () => {
  test('only a manager can rename the room', async () => {
    await seedRoom();
    await assertFails(updateDoc(doc(db('grower1'), 'coops', CODE), { name: 'Hijacked', updatedAt: now }));
    await assertSucceeds(updateDoc(doc(db('mgr'), 'coops', CODE), { name: 'GreenValley Growers', updatedAt: now }));
  });

  test('a manager can make someone an inspector; a grower cannot promote themselves', async () => {
    await seedRoom();
    await assertFails(updateDoc(doc(db('grower1'), 'coops', CODE, 'members', 'grower1'), { role: 'manager' }));
    await assertSucceeds(updateDoc(doc(db('mgr'), 'coops', CODE, 'members', 'grower1'), { role: 'inspector' }));
  });

  test("a manager can change roles but not a member's name", async () => {
    await seedRoom();
    await assertFails(updateDoc(doc(db('mgr'), 'coops', CODE, 'members', 'grower1'), { growerName: 'Renamed' }));
  });

  test("members can leave; managers can remove members and tidy up their lots; growers can't remove others", async () => {
    await seedRoom();
    await assertFails(deleteDoc(doc(db('grower1'), 'coops', CODE, 'members', 'insp')));
    await assertSucceeds(deleteDoc(doc(db('insp'), 'coops', CODE, 'members', 'insp')));
    await assertSucceeds(deleteDoc(doc(db('mgr'), 'coops', CODE, 'members', 'grower1')));
    await assertSucceeds(deleteDoc(doc(db('mgr'), 'coops', CODE, 'lots', 'grower1_north-block_tomato')));
  });

  test('a removed member loses access', async () => {
    await seedRoom();
    await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'coops', CODE, 'members', 'grower1')));
    await assertFails(getDocs(collection(db('grower1'), 'coops', CODE, 'lots')));
  });
});
