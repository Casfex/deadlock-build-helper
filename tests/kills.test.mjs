// The tab "Most kills": honest numbers, and builds you can really play from start to finish.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K = { ...r('../data/knowledge.js') }, V = r('../data/evidence.js'), E = r('../js/engine.js'), X = r('../data/kills.js');
const { killers, loses, deadlier, more } = r('../js/kills.js'), { makeReader, isOwn, renew, ownPick } = r('../js/app.js'), { code } = r('../js/gamecode.js'), { cleanBuild } = makeReader(D, K, E);
const core = (b) => b.sections.filter((s) => s.role === 'core').flatMap((s) => s.items), tree = (id, out = new Set()) => { if (!out.has(id)) { out.add(id); D.items[id].components.forEach((c) => tree(c, out)); } return out; };

test('every build can be loaded, has a number of its own and says what the test said', () => {
  const list = killers(X, cleanBuild, D.heroes), ids = X.list.map((x) => x.build.id); assert.equal(list.length, X.list.length); assert.deepEqual([...new Set(list.map((x) => x.heroId))].sort((a, b) => a - b), Object.keys(D.heroes).map(Number), 'every hero has one'); assert.equal(new Set(ids).size, ids.length);
  for (const x of X.list) { assert.ok(x.usual > 0 && x.plays >= 20 && x.plays <= 100); assert.ok(isOwn(x.build) && x.build.name.includes(x.style) && x.win.length === 2 && x.win[1] > 0); for (const t of x.tested) assert.ok(t.name && t.killsSure > 0 && t.deathsSure > 0 && t.damageSure > 0 && t.soulsSure > 0 && Number.isInteger(t.damage + t.souls) && Number.isInteger(t.kills)); assert.ok(x.tail.every((i) => core(x.build).includes(i))); }
});
test('left to right, nothing twice, no part after its upgrade, at most 4 active items', () => {
  for (const { build } of X.list) { const all = build.sections.flatMap((s) => s.items), list = core(build); assert.equal(new Set(all).size, all.length); assert.ok(all.every((i) => D.items[i]?.tier < 5));
    list.forEach((id, i) => assert.ok(!list.slice(0, i).some((b) => tree(b).has(id)), D.items[id].name)); assert.ok(list.filter((id) => D.items[id].active && !list.some((b) => b !== id && tree(b).has(id))).length <= 4); }
});
test('advice from the first souls to a long match, within slots and active items', () => {
  const others = Object.keys(D.heroes).map(Number).slice(0, 7), foesOf = (me) => others.filter((h) => h !== me).slice(0, 6).map((heroId, i) => ({ heroId, fed: i === 0 ? 2 : i === 1 ? 1 : 0, lane: i === 0 }));
  for (const { build } of X.list) for (const [know, enemies] of [[K, []], [{ ...K, own: V.own, foe: V.foe, when: V.when, sell: V.sell }, foesOf(build.heroId)]]) { let s = { ...E.newState(build), enemies }, spent = 0;
    for (let souls = 800; souls <= 45000; souls += 800) { s = { ...s, slots: Math.min(12, 9 + Math.floor(souls / 9000)) }; for (;;) { const q = E.recommend(s, D, know); assert.ok(q.next, `${build.name}: no advice at ${souls} souls`); const sell = q.slots.sell, back = sell ? D.items[sell].cost / 2 : 0; if (spent + q.next.pay - back > souls) break;
      if (sell) s = E.sell(s, sell); s = E.buy(s, q.next.itemId, D); spent += q.next.pay - back; assert.ok(s.owned.length <= s.slots && s.owned.filter((i) => D.items[i].active).length <= 4, build.name); } } }
});
test('a build goes up: cheap items first, dear ones later', () => {
  for (const { build } of X.list) { let souls = 0; for (const id of core(build)) { const { cost, name } = D.items[id]; if (cost >= 6400) { assert.ok(souls >= 9600, `${build.name}: ${name} after ${souls} souls`); break; } souls += cost; } assert.ok(D.items[core(build)[0]].cost <= 1600, build.name); }
});
test('surely more kills, surely fewer wins, and words that fit the sign', () => {
  const x = (kills, killsSure, win) => ({ tested: [{ kills, killsSure }], win }); assert.deepEqual([x(9, 7), x(7, 7), x(-9, 7)].map(deadlier), [true, false, false]); assert.deepEqual([x(1, 1, [-8, 7]), x(1, 1, [-7, 7]), x(1, 1, [9, 7]), x(1, 1)].map(loses), [true, false, false, false]); assert.deepEqual([more(9), more(-38), more(0)], ['9% more', '38% fewer', 'As many']);
  for (const bad of [undefined, null, {}, { list: 5 }, { list: [null, {}, { heroId: 17, tested: [], build: X.list[0].build }, { heroId: 1, tested: [{}], build: X.list[0].build }] }]) assert.deepEqual(killers(bad, cleanBuild, D.heroes), []);
});
test('a saved one takes over the newest version, stays your pick, and can be copied to the game', () => {
  const now = X.list.find((x) => x.heroId === 17).build, old = { ...now, name: 'old' }; assert.equal(renew([old], X)[0], now); assert.deepEqual(renew([old, { id: -5 }], undefined, null), [], 'one that is no longer made goes away'); assert.deepEqual(renew([{ id: 5 }], X), [{ id: 5 }]); assert.equal(ownPick([now], 17), now);
  for (const { build } of X.list) assert.ok(code(build, { name: build.name, about: 'x', now: X.made }).length > 300);
});
