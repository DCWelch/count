import { before, after, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, deleteDoc, serverTimestamp, Timestamp } from 'firebase/firestore';
let env, alice, bob;
const category = (parentId = null) => ({ name: 'Coffee', parentId, order: 0, archived: false, createdAt: serverTimestamp() });
const entry = (overrides = {}) => ({ categoryId: 'coffee', subcategoryId: null, quantity: 1, occurredAt: Timestamp.now(), createdAt: serverTimestamp(), localDate: '2026-12-30', timeZone: 'America/New_York', utcOffsetMinutes: -300, voided: false, ...overrides });
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-count', firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') } });
  alice = env.authenticatedContext('alice').firestore(); bob = env.authenticatedContext('bob').firestore();
  await setDoc(doc(alice, 'users/alice/categories/coffee'), category());
  await setDoc(doc(alice, 'users/alice/categories/matcha'), category('coffee'));
});
after(async () => { await env?.cleanup(); });
test('only the owner can read or write', async () => {
  await assertSucceeds(getDoc(doc(alice, 'users/alice/categories/coffee')));
  await assertFails(getDoc(doc(bob, 'users/alice/categories/coffee')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users/alice/categories/coffee')));
  await assertFails(setDoc(doc(bob, 'users/alice/entries/foreign'), entry()));
});
test('events require versioned edits and deletion is permanent and idempotent', async () => {
  const ref = doc(alice, 'users/alice/entries/valid');
  await assertSucceeds(setDoc(ref, entry({ subcategoryId: 'matcha' })));
  await assertFails(updateDoc(ref, { quantity: 50 }));
  const edit = change => ({ ...change, revision: 1, updatedAt: serverTimestamp() });
  await assertFails(updateDoc(ref, edit({ quantity: 0 })));
  await assertFails(updateDoc(ref, edit({ subcategoryId: 'missing' })));
  await assertFails(updateDoc(ref, edit({ createdAt: Timestamp.fromMillis(1) })));
  await assertFails(updateDoc(ref, edit({ occurredAt: Timestamp.fromMillis(Date.now() + 3600000) })));
  await assertFails(updateDoc(doc(bob, 'users/alice/entries/valid'), edit({ quantity: 2 })));
  await assertSucceeds(updateDoc(ref, edit({ quantity: 2, occurredAt: Timestamp.fromMillis(1609459200000), localDate: '2021-01-01' })));
  // A second device editing revision zero must not overwrite the first edit.
  await assertFails(updateDoc(ref, edit({ quantity: 3 })));
  await assertSucceeds(updateDoc(ref, { quantity: 3, revision: 2, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(ref, { voided: true }));
  await assertSucceeds(updateDoc(ref, { voided: true }));
  await assertFails(updateDoc(ref, { voided: false }));
  await assertFails(updateDoc(ref, { quantity: 4, revision: 3, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { voided: false, quantity: 4, revision: 3, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(ref));
});
test('reject invalid quantities, references, extra fields, timestamps and nesting', async () => {
  for (const [i, change] of [{ quantity: 0 }, { quantity: 1.5 }, { categoryId: 'missing' }, { subcategoryId: 'coffee' }, { extra: true }, { createdAt: Timestamp.fromMillis(1) }, { occurredAt: Timestamp.fromMillis(Date.now() + 3600000) }, { voided: true }].entries()) {
    await assertFails(setDoc(doc(alice, `users/alice/entries/bad${i}`), entry(change)));
  }
  await assertFails(setDoc(doc(alice, 'users/alice/categories/deep'), category('matcha')));
  await assertFails(updateDoc(doc(alice, 'users/alice/categories/matcha'), { parentId: null }));
  await assertFails(deleteDoc(doc(alice, 'users/alice/categories/coffee')));
});
test('rename/archive preserves historical events and accepts delayed offline counts', async () => {
  await assertSucceeds(updateDoc(doc(alice, 'users/alice/categories/coffee'), { name: 'Tea', archived: true }));
  await assertSucceeds(setDoc(doc(alice, 'users/alice/entries/delayed'), entry({ subcategoryId: 'matcha' })));
});


test('custom root deletion is an owner-only tombstone with immutable references', async () => {
  const ref = doc(alice, 'users/alice/categories/custom');
  await assertSucceeds(setDoc(ref, { ...category(), name: 'Books' }));
  await assertFails(updateDoc(ref, { deleted: 'true', archived: true }));
  await assertFails(updateDoc(doc(bob, 'users/alice/categories/custom'), { deleted: true, archived: true }));
  await assertFails(updateDoc(ref, { deleted: true }));
  await assertSucceeds(updateDoc(ref, { name: 'Reading' }));
  await assertSucceeds(updateDoc(ref, { deleted: true, archived: true }));
  await assertFails(updateDoc(ref, { deleted: false }));
  await assertFails(deleteDoc(ref));
  await assertFails(updateDoc(doc(alice, 'users/alice/categories/matcha'), { deleted: true, archived: true }));
  await assertSucceeds(setDoc(doc(alice, 'users/alice/categories/count-tea'), category()));
  await assertFails(updateDoc(doc(alice, 'users/alice/categories/count-tea'), { deleted: true, archived: true }));
  // A delayed offline count still retains a valid reference and remains in History.
  await assertSucceeds(setDoc(doc(alice, 'users/alice/entries/late-custom'), entry({ categoryId: 'custom' })));
});
