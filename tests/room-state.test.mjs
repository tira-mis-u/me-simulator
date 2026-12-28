import assert from 'node:assert/strict';
import test from 'node:test';
import { fsResolve, loadPersisted, persistState, saveDocument, saveNewEntries, saveTransfer, store } from '../src/core/state.js';

const saved = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  },
});

test('reset keeps saved files and persists the reset room', () => {
  store.set(state => {
    state.strip.on = true;
    state.pc.power = 'ON';
    state.time = 'night';
    state.fs.Documents.children.push({ name: 'saved.txt', type: 'file', content: 'Keep this' });
  });

  store.reset();
  loadPersisted();

  assert.equal(store.get().time, 'day');
  assert.equal(store.derived().screen, 'DARK');
  assert.equal(fsResolve(store.get().fs, 'Documents/saved.txt').content, 'Keep this');
});

test('second-floor props load from old and new saves and reset', () => {
  const doorIds = ['roomDoor', 'bathroomDoor', 'sittingDoor', 'balconyDoor', 'laundryDoor'];
  localStorage.setItem('me-sim-state-v1', JSON.stringify({ roomDoor: { open: true } }));
  loadPersisted();
  assert.deepEqual(doorIds.map(id => store.get()[id].open), [true, false, false, false, false]);
  assert.equal(store.get().sittingLight.on, false);
  assert.equal(store.get().sittingFan.on, false);
  assert.equal(store.get().sittingCurtains.closed, false);
  assert.deepEqual(store.get().bathPaper, { carried: false, x: null, z: null, spots: [] });

  store.set(state => {
    for (const id of doorIds) state[id].open = true;
    state.sittingLight.on = true;
    state.sittingFan.on = true;
    state.sittingCurtains.closed = true;
    state.bathPaper = { carried: false, x: null, z: null, spots: [[-4.5, 11], [-0.5, -2.1, 0.79]] };
  });
  persistState();
  loadPersisted();
  assert.ok(doorIds.every(id => store.get()[id].open));
  assert.equal(store.get().sittingLight.on, true);
  assert.equal(store.get().sittingFan.on, true);
  assert.equal(store.get().sittingCurtains.closed, true);
  assert.deepEqual(store.get().bathPaper, { carried: false, x: null, z: null, spots: [[-4.5, 11], [-0.5, -2.1, 0.79]] });

  store.reset();
  loadPersisted();
  assert.ok(doorIds.every(id => !store.get()[id].open));
  assert.equal(store.get().sittingLight.on, false);
  assert.equal(store.get().sittingFan.on, false);
  assert.equal(store.get().sittingCurtains.closed, false);
  assert.deepEqual(store.get().bathPaper, { carried: false, x: null, z: null, spots: [] });
});

test('cutting power shuts down a sleeping PC before the strip comes back on', () => {
  store.set(state => {
    state.strip.on = true;
    state.pc.power = 'ON';
    state.pc.sleeping = true;
  });
  store.set(state => { state.strip.on = false; });
  store.set(state => { state.strip.on = true; });

  assert.equal(store.get().pc.sleeping, false);
  assert.equal(store.derived().screen, 'NOSIGNAL');
  assert.equal(store.get().notifications[0].title, 'Mất điện');
  store.reset();
});

test('a full disk rolls back an overwrite and a new file before notifying open apps', () => {
  assert.equal(saveDocument('Documents', 'quota.txt', 'last saved').saved, true);
  const file = fsResolve(store.get().fs, 'Documents/quota.txt');
  const before = { ...file };
  const setItem = localStorage.setItem;
  let notifications = 0;
  const unsubscribe = store.subscribe(() => { notifications++; });
  localStorage.setItem = (key, value) => {
    if (key === 'me-sim-state-v1') throw new DOMException('Full', 'QuotaExceededError');
    setItem(key, value);
  };
  try {
    assert.deepEqual(saveDocument('Documents', 'quota.txt', 'retry me'), { saved: false, full: true });
    assert.deepEqual(saveDocument('Documents', 'new.txt', 'not yet saved'), { saved: false, full: true });
    assert.deepEqual(file, before);
    assert.equal(fsResolve(store.get().fs, 'Documents/new.txt'), null);
    assert.deepEqual(saveNewEntries('Downloads', [
      { name: 'first.txt', type: 'file', content: 'first' },
      { name: 'second.txt', type: 'file', content: 'second' },
    ]), { saved: false, full: true });
    assert.equal(fsResolve(store.get().fs, 'Downloads/first.txt'), null);
    assert.equal(fsResolve(store.get().fs, 'Downloads/second.txt'), null);
    assert.deepEqual(saveTransfer([{ f: file, dir: 'Documents' }], 'Downloads', { copy: false }),
      { saved: false, full: true });
    assert.equal(fsResolve(store.get().fs, 'Documents/quota.txt'), file);
    assert.equal(fsResolve(store.get().fs, 'Downloads/quota.txt'), null);
    assert.equal(notifications, 0);
  } finally {
    localStorage.setItem = setItem;
    unsubscribe();
  }
  assert.equal(saveDocument('Documents', 'quota.txt', 'retry me').saved, true);
  loadPersisted();
  assert.equal(fsResolve(store.get().fs, 'Documents/quota.txt').content, 'retry me');
});
