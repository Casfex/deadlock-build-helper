import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), V = r('../data/evidence.js'), K = { ...r('../data/knowledge.js'), own: V.own }, P = r('../data/playstyle.js'), PATCHES = r('../data/patches.js');
const { habits, damageShare, advise } = r('../js/you.js'), { sinceFor } = r('../js/tabs.js'), { lastChanged } = await import('../tools/build-patches.mjs');
const items = Object.values(D.items).filter((i) => i.tier < 5), some = (slot, cost, n) => items.filter((i) => i.slot === slot && i.cost === cost && !i.active).slice(0, n).map((i) => i.id);
const build = (...core) => ({ heroId: 19, name: 'x', sections: [{ name: 'Core', phase: 'early', role: 'core', items: core }] });
const report = (minutes, deaths, more = {}) => ({ minutes, deaths, few: 0, waited: 10, ...more });

test('habits need three long matches, and a clear pattern', () => {
  assert.equal(habits([report(30, []), report(30, []), report(5, [])]), null);
  const me = habits([report(30, ['spirit', 'spirit', 'gun', null]), report(30, ['spirit', 'spirit']), report(40, ['spirit'])]);
  assert.equal(me.by, 'spirit'); assert.equal(me.deaths.toFixed(2), '0.70'); assert.equal(me.few, 0);
  assert.equal(habits([report(30, ['spirit', 'gun']), report(30, ['spirit', 'gun']), report(30, ['gun', 'spirit'])]).by, null);
});
test('a build that starts with defence gets a damage item, at most three items, never one of the core', () => {
  const tank = build(...some('vitality', 800, 4), ...some('vitality', 1600, 3)), x = advise(tank, [], D, K, P);
  assert.equal(damageShare(tank, D), 0); assert.notEqual(D.items[x.items[0].id].slot, 'vitality'); assert.match(x.play.early, /little damage/);
  const died = ['spirit', 'spirit', 'spirit', 'spirit', 'spirit', 'spirit', 'spirit', 'spirit', 'spirit'], y = advise(tank, [1, 2, 3].map(() => report(30, died, { few: 6, waited: 50 })), D, K, P);
  assert.ok(y.items.length <= 3); assert.equal(new Set(y.items.map((i) => i.id)).size, y.items.length);
  for (const i of y.items) { assert.ok(!tank.sections[0].items.includes(i.id)); assert.ok(D.items[i.id].cost <= 3200); assert.ok(V.own[19][i.id] > 0); }
  assert.equal(y.hurts.length, 4); assert.ok(y.play.early && y.play.late);
});
test('works for every hero, and without evidence or play texts', () => {
  for (const heroId of Object.keys(D.heroes)) assert.ok(advise({ ...build(...some('spirit', 800, 2)), heroId: Number(heroId) }, [], D, K, P).items.length <= 3);
  assert.deepEqual(advise({ heroId: 1, sections: [] }, [], D, {}, null).items, []);
});
test('results count since the hero last changed, or since a newer big update', () => {
  const p = { made: 2000, heroes: { 19: [1000, 'x'] } }, iso = (t) => new Date(t * 1000).toISOString();
  assert.equal(sinceFor(19, p, [iso(1500)], 5000), 1000); assert.equal(sinceFor(19, p, [iso(3000)], 5000), 3000); assert.equal(sinceFor(19, p, [iso(9000)], 5000), 1000);
  for (const id of Object.keys(D.heroes)) assert.ok(PATCHES.heroes[id][0] > 1.7e9, id);
});
test('the patch notes: the newest line about a hero counts, Street Brawl does not', () => {
  const heroes = { 1: { id: 1, name: 'Bebop' }, 2: { id: 2, name: 'The Doorman' }, 3: { id: 3, name: 'Ivy' } };
  const news = [{ date: 1, title: 'A', contents: '[p]- Bebop: x[/p][p]- Doorman: y[/p]' }, { date: 3, title: 'Street Brawl Hotfix', contents: '- Bebop: x' }, { date: 2, title: 'B', contents: '- Bebop: z\n- Now passes under Ivy: no' }];
  assert.deepEqual(lastChanged(news, heroes), { 1: [2, 'B'], 2: [1, 'A'] });
});
