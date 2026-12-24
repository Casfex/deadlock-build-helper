import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K0 = { ...r('../data/knowledge.js') }, V = r('../data/evidence.js'), E = r('../js/engine.js');
const METAL = 1378931225, SHIELDING = 805079544, VEST = 1235347618, CORE = [3776945997, 968099481, 2121044373, 787198704];
const TEAM = [13, 1, 2, 3, 4, 6]; // Haze first
const build = (items) => ({ id: 1, name: 'x', heroId: 17, source: 'online', sections: [
  { name: 'Core', note: '', phase: 'early', role: 'core', max: null, min: 0, ordered: true, items: CORE },
  { name: 'Extra', note: '', phase: 'early', role: 'situational', max: null, min: 0, ordered: false, items }] });
const state = (items, fed, more = {}) => ({ ...E.newState(build(items)), enemies: TEAM.map((heroId, i) => ({ heroId, fed: i ? 0 : fed, lane: false })), owned: [CORE[0]], phase: 'mid', ...more });
const know = (own, foe = {}) => ({ ...K0, own: { 17: own }, foe }), next = (s, k) => E.recommend(s, D, k).next, all = (s, k) => { const x = E.recommend(s, D, k); return [x.next, ...x.alternatives].filter(Boolean); };

test('every hero and only known items are in the evidence', () => {
  assert.equal(Object.keys(V.own).length, Object.keys(D.heroes).length);
  for (const t of [V.own, V.foe]) for (const [h, m] of Object.entries(t)) { assert.ok(D.heroes[h], h); for (const [i, v] of Object.entries(m)) { assert.ok(D.items[i], i); assert.ok(Math.abs(v) < 15); } }
});
test('a counter goes before the build only when it does better in real matches', () => {
  assert.equal(next(state([VEST], 2), know({ [VEST]: 1 })).itemId, VEST);
  const s = state([VEST], 2), k = know({ [VEST]: 0.2 });
  assert.equal(next(s, k).itemId, CORE[1]); assert.ok(all(s, k).some((p) => p.itemId === VEST)); // still offered
});
test('of two counters the better one comes first, and the enemy team counts', () => {
  assert.equal(next(state([VEST, SHIELDING, METAL], 2), know({ [VEST]: 1, [METAL]: 2 })).itemId, METAL);
  assert.equal(next(state([VEST, METAL], 2), know({ [VEST]: 1, [METAL]: 1.2 }, { 1: { [VEST]: 0.5 } })).itemId, VEST);
});
test('a problem you marked yourself always gets an answer', () => {
  assert.equal(next(state([VEST], 0, { problems: { gun: true } }), know({ [VEST]: -3 })).itemId, VEST);
});
test('a clearly better optional item goes early, without a strong enemy, and says why', () => {
  const p = next(state([VEST], 0), know({ [VEST]: 1 }, { 13: { [VEST]: 0.4 } }));
  assert.equal(p.itemId, VEST); assert.match(p.reason, /also against Haze/); assert.ok(p.reason.length <= 110);
  assert.equal(next(state([VEST], 0), know({ [VEST]: 0.8 })).itemId, CORE[1]);
  assert.equal(next({ ...state([VEST], 0), enemies: [] }, know({ [VEST]: 2 })).itemId, CORE[1]); // team not known yet
});
test('never two early items in a row', () => {
  const s = E.buy(state([VEST, METAL], 0), VEST, D);
  assert.equal(next(s, know({ [VEST]: 2, [METAL]: 2 })).kind, 'core');
});
test('without a good answer in the build one from outside is advised against a very fed enemy', () => {
  const s = state([], 2), k = know({ [METAL]: 3 }), p = next(s, k);
  assert.equal(p.itemId, METAL); assert.match(p.reason, /^Not in your build/); assert.ok(p.reason.length <= 110);
  assert.ok(!all(state([], 1), k).some((x) => x.section === 'Not in your build'));
});
test('without evidence the advice works as before', () => { delete K0.own; delete K0.foe; assert.equal(next(state([VEST], 2), K0).itemId, VEST); });
