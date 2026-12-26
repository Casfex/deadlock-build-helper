import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
import { ABILITIES, HEROES, ITEMS, PLAYER, focusOf, orderOf } from '../sim/pack.mjs'; import { leanOf } from '../sim/model.mjs'; import { styleOf } from '../sim/habits.mjs';
const D = createRequire(import.meta.url)('../data/game-data.js'), pack = (order) => order.reduce((a, x, k) => a | (x << (2 * k)), 0);
const of = (slot, cost) => ITEMS.map((_, i) => i).filter((i) => D.items[ITEMS[i]].slot === slot && D.items[ITEMS[i]].cost === cost);

test('every hero has four abilities', () => { assert.equal(ABILITIES.length, HEROES.length); for (const a of ABILITIES) assert.equal(a.length, 4); });
test('a skill order survives packing, also when the last bits are set', () => {
  const order = [0, 0, 1, 2, 0, 3, 3, 3, 0, 3, 1, 1, 2, 2, 2, 3]; assert.deepEqual(orderOf(pack(order), 16), order); assert.equal(focusOf(pack(order), 16), 0); });
test('no ability is maxed yet', () => { assert.equal(focusOf(pack([1, 1, 2, 1]), 4), 4); assert.equal(focusOf(0, 0), 4); });
test('gun, spirit, both or too early', () => {
  const gun = of('weapon', 3200), spirit = of('spirit', 3200), health = of('vitality', 3200);
  assert.equal(leanOf([gun[0]]), 2); assert.equal(leanOf([spirit[0]]), 0); assert.equal(leanOf([gun[0], spirit[0]]), 1); assert.equal(leanOf(health.slice(0, 2)), 3); assert.equal(leanOf([]), 3); });
test('the way of playing looks at the ability that is maxed first and the items of the first 20 minutes', () => {
  const M = new Int32Array(PLAYER + 4), gun = of('weapon', 3200)[0], spirit = of('spirit', 6400)[0]; M[0] = 5; M[PLAYER - 3] = pack([2, 2, 1, 2, 2]); M[PLAYER - 2] = 5; M[PLAYER - 1] = 2; M[PLAYER] = 600 * 256 + gun; M[PLAYER + 2] = 1300 * 256 + spirit;
  assert.equal(styleOf(M, 0), (5 * 4 + 2) * 3 + 2); });
