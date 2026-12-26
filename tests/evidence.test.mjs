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
test('dying to spirit damage brings the late answer of the build forward to the mid game, gun damage does not', () => {
  const RESILIENCE = 2163598980, b = { ...build([SHIELDING]), sections: [...build([]).sections.filter((x) => x.items.length), { name: 'Late answers', note: '', phase: 'late', role: 'situational', max: null, min: 0, ordered: false, items: [RESILIENCE, METAL] }] };
  const s = (problem, phase) => ({ ...state([], 0), build: b, phase, problems: problem ? { [problem]: true } : {} }), k = know({ [CORE[1]]: 0, [RESILIENCE]: 0, [METAL]: 0 });
  assert.equal(next(s('spirit', 'mid'), k).itemId, RESILIENCE); assert.equal(next(s('gun', 'mid'), k).kind, 'core');
  assert.equal(next(s('spirit', 'early'), k).kind, 'core'); assert.equal(next(s(null, 'mid'), k).kind, 'core');
});
test('without evidence the advice works as before', () => { delete K0.own; delete K0.foe; assert.equal(next(state([VEST], 2), K0).itemId, VEST); });

test('a later item of the same part goes first only when it is clearly better at this stage', () => {
  const [A, B, C] = [VEST, SHIELDING, 380806748].filter((i) => D.items[i]), three = { id: 1, name: 'x', heroId: 17, source: 'online', sections: [{ name: 'Core', note: 'L-R', phase: 'mid', role: 'core', max: null, min: 0, ordered: true, items: [A, B, METAL] }] };
  const s = { ...E.newState(three), enemies: [], owned: [] };
  assert.equal(next(s, know({})).itemId, A);
  assert.equal(next(s, know({ [B]: 0.5 })).itemId, A);
  const p = next(s, know({ [B]: 1 })); assert.equal(p.itemId, B); assert.match(p.reason, new RegExp('^Before ' + D.items[A].name)); assert.ok(p.reason.length <= 110);
  assert.equal(next(s, { ...know({}), when: [{ 17: { [B]: 1 } }, {}, {}] }).itemId, B); // better early
  assert.equal(next(s, { ...know({}), when: [{}, {}, { 17: { [B]: 1 } }] }).itemId, A); // only better late
  assert.equal(next(s, know({ [METAL]: 3 })).itemId, A); // another price: that is not a swap
});
test('with full slots the item goes that real players can best miss', () => {
  const cheap = Object.values(D.items).filter((i) => i.tier === 2 && !(i.components || []).length).slice(0, 12).map((i) => i.id), big = Object.values(D.items).find((i) => i.tier === 4 && !(i.components || []).length).id;
  const s = { ...E.newState({ id: 1, name: 'x', heroId: 17, source: 'online', sections: [{ name: 'Late', note: '', phase: 'late', role: 'core', max: null, min: 0, ordered: true, items: [big] }] }), owned: cheap, slots: 12 };
  assert.equal(E.recommend(s, D, { ...know({}), sell: { 17: { [cheap[5]]: 2 } } }).slots.sell, cheap[5]);
});
test('while laning a strong lane opponent is countered first, later on or outside the lane not', () => {
  const lane = (more = {}, on = true) => { const s = state([VEST], 1, { phase: 'early', ...more }); s.enemies[0].lane = on; return s; }, k = know({ [VEST]: 0.2 });
  const p = next(lane(), k); assert.equal(p.itemId, VEST); assert.match(p.reason, /^Haze in your lane is strong/); assert.ok(p.reason.length <= 110);
  assert.equal(next(lane({}, false), k).itemId, CORE[1]);
  assert.equal(next(lane({ phase: 'mid' }), k).itemId, CORE[1]);
  assert.equal(next(lane(), know({ [VEST]: 0.2, [CORE[1]]: 1 })).itemId, CORE[1]); // the build item does better, so that one first
});
test('while laning, what an item does against a strong lane opponent counts double', () => {
  const s = state([VEST, METAL], 1, { phase: 'early' }), k = know({ [VEST]: 1, [METAL]: 0.7 }, { 13: { [METAL]: 0.1 } });
  assert.equal(next(s, k).itemId, VEST); s.enemies[0].lane = true; assert.equal(next(s, k).itemId, METAL);
});
test('the enemy team changes which counter comes first, more than how good an item is in general', () => {
  const s = state([VEST, METAL], 2), own = { [VEST]: 1, [METAL]: 1.5 };
  assert.equal(next(s, know(own)).itemId, METAL);
  assert.equal(next(s, know(own, { 1: { [VEST]: 0.3 } })).itemId, VEST);
});
test('an item that is good whoever you play against is not called a counter', () => {
  const p = next(state([VEST], 0), know({ [VEST]: 2 }));
  assert.equal(p.strong, true); assert.match(p.reason, /whoever you play against/); assert.ok(p.reason.length <= 110);
  assert.equal(next(state([VEST], 0), know({ [VEST]: 1 }, { 13: { [VEST]: 0.4 } })).strong, false);
});
