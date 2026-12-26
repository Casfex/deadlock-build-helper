// The generated file of the tab with the strongest builds: right shape, real items, and a build you can really play from start to finish.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K = { ...r('../data/knowledge.js') }, V = r('../data/evidence.js'), E = r('../js/engine.js'), X = r('../data/strongest.js');
const name = (x) => D.heroes[x.heroId].name, core = (b) => b.sections.filter((s) => s.role === 'core').flatMap((s) => s.items);
const tree = (id, out = new Set()) => { if (!out.has(id)) { out.add(id); D.items[id].components.forEach((c) => tree(c, out)); } return out; };

/** Buys what the app says while the souls come in. Throws when there is no advice before `top` souls. */
function play(x, know, enemies, top = 45000) {
  let s = { ...E.newState(x.build), enemies }, spent = 0; const bought = [];
  for (let souls = 800; souls <= top; souls += 800) { s = { ...s, slots: Math.min(12, 9 + Math.floor(souls / 9000)) };
    for (;;) { const q = E.recommend(s, D, know); assert.ok(q.next, `${name(x)}: no advice at ${souls} souls`); const sell = q.slots.sell, back = sell ? D.items[sell].cost / 2 : 0; if (spent + q.next.pay - back > souls) break;
      if (sell) s = E.sell(s, sell); s = E.buy(s, q.next.itemId, D); spent += q.next.pay - back; bought.push(q.next.itemId);
      assert.ok(s.owned.length <= s.slots, `${name(x)}: ${s.owned.length} items at ${souls} souls`); assert.ok(s.owned.filter((i) => D.items[i].active).length <= 4, `${name(x)}: more than 4 active items`); } }
  return bought;
}

test('every hero once, best first, with honest numbers', () => {
  const heroes = X.list.map((x) => x.heroId); assert.equal(new Set(heroes).size, heroes.length); assert.ok(heroes.length && heroes.every((h) => D.heroes[h]));
  X.list.forEach((x, i) => { if (i) assert.ok(x.win <= X.list[i - 1].win, name(x)); assert.ok(x.win > 35 && x.win < 70 && x.base > 35 && x.base < 65, name(x)); assert.ok(x.sure > 0 && x.sure < 10); assert.ok(Number.isInteger(x.matches) && x.matches > 0); assert.equal(typeof x.unsure, 'boolean'); assert.ok(x.easy === null || Math.abs(x.easy) < 15); });
  assert.match(X.patch + X.from + X.to, /^(\d{4}-\d\d-\d\d){3}$/); assert.ok(X.from <= X.to && X.patch <= X.from && X.made > 1.79e9 && X.matches > 1000);
});
test('builds have the shape of normalizeBuild, with items you can buy', () => {
  for (const x of X.list) { const b = x.build; assert.equal(b.heroId, x.heroId); assert.ok(b.name && b.sections.length); assert.ok(core(b).length >= 10, name(x));
    assert.deepEqual([b.source, b.id === -x.heroId], x.kind === 'own' ? ['builtin', true] : ['online', false], name(x)); if (x.kind === 'public') assert.ok(b.id > 0);
    for (const s of b.sections) { assert.ok(['early', 'mid', 'late'].includes(s.phase) && ['core', 'counter', 'situational'].includes(s.role) && typeof s.ordered === 'boolean' && s.items.length && s.name); for (const i of s.items) assert.ok(D.items[i]?.tier < 5, `${name(x)}: ${i}`); }
    assert.ok(x.why.length <= 4 && x.why.every((i) => core(b).includes(i)), name(x)); }
});
test('own builds say how they did against the best public build; Grey Talon has an answer to every threat', () => {
  for (const x of X.list) if (x.kind === 'own') { assert.ok(Number.isFinite(x.over.by) && x.over.sure > 0 && x.over.id > 0 && x.over.name, name(x)); } else assert.equal(x.over, undefined);
  const all = X.list.find((x) => x.heroId === 17).build.sections.flatMap((s) => s.items);
  for (const key of ['gun', 'spirit', 'healing', 'cc', 'burst']) assert.ok(all.some((i) => [...tree(i)].some((j) => K.threats[key].items.includes(j))), key);
});
test('own builds: left to right, nothing twice, no part after its upgrade, at most 4 active items', () => {
  for (const x of X.list.filter((y) => y.kind === 'own')) { const list = core(x.build), all = x.build.sections.flatMap((s) => s.items); assert.equal(new Set(all).size, all.length, name(x)); assert.ok(x.build.sections.filter((s) => s.role === 'core').every((s) => s.ordered));
    list.forEach((id, i) => assert.ok(!list.slice(0, i).some((b) => tree(b).has(id)), `${name(x)}: ${D.items[id].name}`)); const kept = list.filter((id) => !list.some((b) => b !== id && tree(b).has(id))); assert.ok(kept.filter((id) => D.items[id].active).length <= 4, name(x)); }
});
test('every build gives advice from the first souls to a long match, within slots and active items', () => {
  const foes = Object.keys(D.heroes).map(Number);
  for (const x of X.list) { play(x, K, []); play(x, { ...K, own: V.own, foe: V.foe, when: V.when, sell: V.sell }, foes.filter((h) => h !== x.heroId).slice(0, 6).map((heroId, i) => ({ heroId, fed: i === 0 ? 2 : i === 1 ? 1 : 0, lane: i === 0 }))); }
});
