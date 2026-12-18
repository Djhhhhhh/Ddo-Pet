'use strict';

const assert = require('assert');
const { PetStateStore } = require('../server/state');

function runTests() {
  const store = new PetStateStore();

  // 1. Default snapshot
  const init = store.getSnapshot();
  assert.strictEqual(init.base.mode, 'focus');
  assert.strictEqual(init.overlay, null);

  // 2. Mode switching updates defaults cleanly
  store.applyPatch({ mode: 'audio', text: 'MIDNIGHT CITY' });
  const audioSnap = store.getSnapshot();
  assert.strictEqual(audioSnap.base.mode, 'audio');
  assert.strictEqual(audioSnap.base.text, 'MIDNIGHT CITY');

  // 3. TTL overlay does NOT overwrite base state
  const events = [];
  const unsub = store.subscribe((p) => events.push(p));
  store.applyPatch({ label: 'MAC // NOTE', text: '喝口水休息一下', ttl: 0.2, accent: 'cyan' });
  const ovSnap = store.getSnapshot();
  assert.ok(ovSnap.overlay, 'overlay should exist');
  assert.strictEqual(ovSnap.overlay.text, '喝口水休息一下');
  assert.ok(ovSnap.overlay.remainingMs > 0, 'remainingMs should be positive');
  assert.strictEqual(ovSnap.base.text, 'MIDNIGHT CITY', 'base text must stay untouched');

  // 4. Overlay expires automatically and broadcasts clean state restore
  setTimeout(() => {
    const expiredSnap = store.getSnapshot();
    assert.strictEqual(expiredSnap.overlay, null, 'overlay should auto-expire');
    assert.strictEqual(expiredSnap.base.text, 'MIDNIGHT CITY', 'base text should remain intact');
    assert.ok(events.length >= 2, 'expiry should broadcast state event');

    // 5. restoreModeDefault restores mode default text
    store.applyPatch({ text: 'CUSTOM PINNED' });
    assert.strictEqual(store.getSnapshot().base.text, 'CUSTOM PINNED');
    store.applyPatch({ restoreModeDefault: true });
    assert.strictEqual(store.getSnapshot().base.text, 'NOW: PLAYING');

    // 6. Action trigger emits valid cue only
    const act = store.triggerAction({ cue: 'glassKnock', pulse: true });
    assert.strictEqual(act.cue, 'glassKnock');
    const badAct = store.triggerAction({ cue: 'nonexistent', pulse: false });
    assert.strictEqual(badAct.cue, null);

    // 7. Theme mount & unmount cleanly toggles tree + frostPine
    store.applyPatch({ theme: 'christmas' });
    const xmasSnap = store.getSnapshot();
    assert.strictEqual(xmasSnap.base.theme, 'christmas');
    assert.strictEqual(xmasSnap.base.coreShape, 'tree');
    assert.strictEqual(xmasSnap.base.palette, 'frostPine');
    store.applyPatch({ theme: 'default' });
    const defSnap = store.getSnapshot();
    assert.strictEqual(defSnap.base.theme, 'default');
    assert.strictEqual(defSnap.base.coreShape, 'auto');
    assert.strictEqual(defSnap.base.palette, 'cyanAmber');

    // 8. Reset restores standby
    store.reset();
    assert.strictEqual(store.getSnapshot().base.mode, 'standby');

    unsub();
    console.log('✓ All ddo-pet state tests passed (8/8)');
  }, 320);
}

runTests();
