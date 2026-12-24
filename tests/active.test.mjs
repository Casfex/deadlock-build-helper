import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { special, normalFile } from '../sim/events.mjs';
const require = createRequire(import.meta.url), E = require('../js/engine.js'), B = require('../data/broker.js');
const item = (id, cost, active, components = []) => ({ id, name: 'Item ' + id, cost, tier: { 800: 1, 1600: 2, 3200: 3, 6400: 4 }[cost], slot: 'spirit', image: '', active, desc: '', components });
// 1-5 cheap active, 6 passive, 7 a big active, 8 an active upgrade of 1
const list = [1, 2, 3, 4, 5].map((i) => item(i, 1600, true)).concat(item(6, 3200, false), item(7, 6400, true), item(8, 3200, true, [1]));
const data = { items: Object.fromEntries(list.map((i) => [i.id, i])), heroes: {} }, none = { heroes: {}, threats: {} };
const state = (items, owned) => ({ ...E.newState({ id: 1, name: 'x', heroId: 1, source: 'online', sections: [{ name: 'A', note: '', phase: 'late', role: 'core', max: null, min: 0, ordered: true, items }] }), phase: 'late', owned });
const rec = (items, owned, know = none) => E.recommend(state(items, owned), data, know);

test('a fifth active item is passed over for the next passive one', () => {
  assert.equal(rec([5, 6], [1, 2, 3]).next.itemId, 5);
  const r = rec([5, 6], [1, 2, 3, 4]);
  assert.deepEqual([r.next.itemId, r.slots.sell, r.alternatives], [6, null, []]);
});
test('a much better active item replaces another active one, never a passive one', () => {
  const r = rec([7], [6, 1, 2, 3, 4]);
  assert.equal(r.next.itemId, 7); assert.equal(data.items[r.slots.sell].active, true); assert.equal(r.slots.active, 4);
});
test('an upgrade of an active item needs no room', () => {
  const r = rec([8], [1, 2, 3, 4]);
  assert.deepEqual([r.next.itemId, r.slots.sell, r.slots.active], [8, null, undefined]);
});
test('only active items left: no advice, and the page can say why', () => {
  const r = rec([5], [1, 2, 3, 4]);
  assert.deepEqual([r.next, r.slots.active], [null, 4]);
});
test('an event can raise the limit, and the Broker does so only while he is there', () => {
  assert.equal(rec([5, 6], [1, 2, 3, 4], { ...none, maxActive: 5 }).next.itemId, 5);
  assert.equal(B.activeLimit(Date.UTC(2026, 11, 24)), 5); assert.equal(B.activeLimit(Date.UTC(2026, 11, 28)), 4);
});
test('matches from the Broker days stay out of the item scores', () => {
  assert.ok(special(Date.UTC(2026, 11, 23) / 1000)); assert.ok(!special(Date.UTC(2026, 11, 21, 23) / 1000));
  assert.ok(!normalFile(`test-${Date.UTC(2026, 11, 24) / 1000}.json.gz`)); assert.ok(normalFile(`tune-${Date.UTC(2026, 11, 28) / 1000}.json.gz`));
});
test('an alternative says what has to be sold first, and why', () => {
  // Next is a passive item; the big active one is an alternative, but four active items are owned already.
  const r = rec([6, 7], [1, 2, 3, 4]), alt = r.alternatives.find((p) => p.itemId === 7);
  assert.equal(r.next.itemId, 6); assert.equal(r.slots.sell, null);
  assert.deepEqual([alt.room, alt.limit], ['active', 4]); assert.equal(data.items[alt.sell].active, true);
});
test('an alternative with room asks for nothing', () => {
  const alt = rec([6, 5], [1, 2, 3]).alternatives[0];
  assert.deepEqual([alt.itemId, alt.sell, alt.room], [5, null, null]);
});
test('with all slots full an alternative also says what to sell', () => {
  const s = { ...state([6, 7], [1, 2]), slots: 2 }, r = E.recommend(s, data, none);
  assert.equal(r.slots.sell !== null, true); assert.equal(r.alternatives.length, 1);
  assert.equal(r.alternatives[0].room, 'slots'); assert.ok([1, 2].includes(r.alternatives[0].sell));
});
