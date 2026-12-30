import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../data/game-data.js'); require('../data/knowledge.js');
const DATA = globalThis.DBH_DATA, KNOW = globalThis.DBH_KNOWLEDGE;
const ENGINE = require('../js/engine.js'), { makeTracker, makeStart } = require('../js/auto.js'), { keepLevels, weaker } = require('../js/app.js');

const hero = (n) => Object.values(DATA.heroes).find((h) => h.name === n).id;
const item = (n) => Object.values(DATA.items).find((i) => i.name === n).id;
const TEAM = ['Haze', 'Grey Talon', 'Paradox', 'Pocket', 'Vindicta', 'Infernus'];
const FOES = ['Celeste', 'Ivy', 'Yamato', 'Rat King', 'Graves', 'Seven'];
const OTHER = ['Abrams', 'Bebop', 'Lash', 'Kelvin', 'Dynamo', 'Mirage'];
const look = (o = {}) => {
  const p = (n, i) => ({ hero: hero(n), souls: 8, me: i === 5 });
  const r = { left: (o.team || TEAM).map(p), right: (o.foes || FOES).map((n) => ({ ...p(n), me: false })), enemy: 'right', items: (o.items || []).map(item), maybe: (o.maybe || []).map(item), shop: false };
  for (const [n, s] of Object.entries(o.souls || {})) r.right[FOES.indexOf(n)].souls = s;
  if (o.all) r.left.concat(r.right).forEach((x) => { x.souls = o.all; });
  return r;
};
const start = () => ENGINE.newState(DATA.defaultBuild);
const run = (t, s, r, n = 3) => { const says = []; let hero = null; for (let i = 0; i < n; i++) { const o = t.step(r, s); s = o.state; says.push(...o.says); hero = o.hero || hero; } return { s, says, hero }; };

test('finds the enemy team without a tap', () => {
  const { s, says } = run(makeTracker(DATA, ENGINE), start(), look());
  assert.deepEqual(s.enemies.map((e) => e.heroId), FOES.map(hero)); assert.ok(says.includes('Found the enemy team'));
});
test('a rich enemy becomes strong or very fed, and the advice turns into a counter', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  assert.equal(ENGINE.recommend(s, DATA, KNOW).next.kind, 'core');
  s = run(t, s, look({ souls: { Seven: 9.8 } }), 5).s; assert.equal(s.enemies[5].fed, 1);
  s = run(t, s, look({ souls: { Seven: 13 } }), 5).s; assert.equal(s.enemies[5].fed, 2);
  assert.equal(ENGINE.recommend(s, DATA, KNOW).next.kind, 'counter');
  s = run(t, s, look(), 5).s; assert.equal(s.enemies[5].fed, 0);
});
test('a number that jumps over the limit and back, or is read wrong twice, does not make an enemy strong', () => {
  const t = makeTracker(DATA, ENGINE), at = (seven) => { const r = look({ all: 19 }); r.right[5].souls = seven; return r; };
  let { s } = run(t, start(), at(19)); const says = [];
  const see = (seven, n) => { const o = run(t, s, at(seven), n); s = o.s; says.push(...o.says); };
  see(49, 2); see(19, 4); // 19 read as 49
  for (let i = 0; i < 4; i++) { see(23, 3); see(19, 3); }
  assert.ok(!says.some((x) => /strong|fed/.test(x)), says.join()); assert.equal(s.enemies[5].fed, 0);
  see(23, 5); assert.equal(s.enemies[5].fed, 1); // it lasts
  see(19, 3); assert.equal(s.enemies[5].fed, 1); see(19, 2); assert.equal(s.enemies[5].fed, 0);
});
test('one wrong number or face changes nothing', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  s = t.step(look({ souls: { Ivy: 33 }, foes: ['Celeste', 'Abrams', 'Yamato', 'Rat King', 'Graves', 'Seven'], items: ['Extra Health'] }), s).state;
  s = run(t, s, look()).s;
  assert.deepEqual(s.enemies.map((e) => [e.heroId, e.fed]), FOES.map((f) => [hero(f), 0])); assert.deepEqual(s.owned, []);
});
test('your own choice for an enemy is kept', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  s = { ...s, enemies: s.enemies.map((e, i) => (i === 1 ? { ...e, fed: 2 } : e)) };
  assert.equal(run(t, s, look(), 6).s.enemies[1].fed, 2);
});
test('items are added, upgraded and sold by itself', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ items: ['Extra Spirit', 'Headshot Booster'] }));
  assert.deepEqual(new Set(s.owned), new Set([item('Extra Spirit'), item('Headshot Booster')]));
  s = run(t, s, look({ items: ['Improved Spirit', 'Headshot Booster'] }), 8).s;
  assert.deepEqual(new Set(s.owned), new Set([item('Improved Spirit'), item('Headshot Booster')])); assert.deepEqual(s.sold, []);
  s = run(t, s, look({ items: ['Improved Spirit'], maybe: ['Headshot Booster'] }), 8).s; assert.equal(s.owned.length, 2);
  s = run(t, s, look({ items: ['Improved Spirit'] }), 5).s; assert.deepEqual(s.sold, [item('Headshot Booster')]);
});
test('an item you take off the list stays off, and F8 is not counted twice', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ items: ['Headshot Booster'] }));
  s = run(t, ENGINE.undoBuy(s, item('Headshot Booster')), look({ items: ['Headshot Booster'] }), 5).s; assert.deepEqual(s.owned, []);
  const u = makeTracker(DATA, ENGINE); s = ENGINE.buy(start(), item('Extra Spirit'), DATA);
  assert.deepEqual(run(u, s, look({ items: ['Extra Spirit'] }), 5).s.owned, [item('Extra Spirit')]);
});
test('a teammate\'s items are ignored while you are dead', () => {
  const t = makeTracker(DATA, ENGINE); const { s } = run(t, start(), look());
  const r = look({ items: ['Extra Health'] }); Object.assign(r.left[5], { hero: null, me: false, dead: true });
  assert.deepEqual(run(t, s, r, 5).s.owned, []);
});
test('what you buy while you are dead is seen at once when the bar holds your own items', () => {
  const names = ['Extra Health', 'Extra Charge', 'Extra Spirit', 'Extra Regen'], ids = names.map(item); // the last three are in the build
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ items: names.slice(0, 3) }), 6); assert.equal(s.owned.length, 3);
  const gone = look({ items: ['Healing Rite', 'Melee Charge'] }); Object.assign(gone.left[5], { hero: null, me: false, dead: true }); s = run(t, s, gone, 2).s;
  const g = (items, o = {}) => ({ drop: 1, before: 2000, purse: 1200, items, maybe: [], shop: false, ...o });
  assert.equal(t.glance(g([ids[3], item('Healing Rite'), item('Melee Charge')]), s), null, 'the bar of a teammate');
  // Your souls were out of sight for a while: less seems to be paid, so look twice.
  assert.equal(t.glance(g(ids, { purse: 1500 }), s), null); assert.deepEqual(t.glance(g(ids, { purse: 1500 }), s).state.owned, ids);
  // Something seems to be sold for it, but that can be an icon that is hard to read: look twice.
  const swap = g(ids.slice(1).concat(item('Battle Vest')), { purse: 800 }), had = t.glance(swap, s); assert.equal(had, null);
  // The game was not in front: nothing counts until the next full look.
  t.step(null, s); assert.equal(t.glance(g(ids), s), null);
  // The very first item, before the app knows which portrait is yours. Not while you are dead.
  const u = makeTracker(DATA, ENGINE), r = look(); r.left[5] = { hero: null, souls: 8, me: false }; s = run(u, start(), r, 3).s;
  assert.deepEqual(u.glance(g([ids[1]]), s).state.owned, [ids[1]]);
  const v = makeTracker(DATA, ENGINE), down = look(); s = run(v, start(), look()).s; Object.assign(down.left[5], { hero: null, me: false, dead: true }); s = run(v, s, down).s; assert.equal(v.glance(g([ids[1]]), s), null);
  // Still dead when the top bar is out of sight for a moment.
  s = run(v, s, { ...look(), left: [], right: [] }).s; assert.equal(v.glance(g([ids[1]]), s), null);
  // And when your portrait can be read while it counts down.
  const w = makeTracker(DATA, ENGINE), grey = look({ items: ['Extra Charge'] }); s = run(w, start(), look()).s; grey.left[5].dead = true; s = run(w, s, grey, 5).s;
  assert.deepEqual(s.owned, []); assert.equal(w.glance(g([ids[1]]), s), null);
});
test('an item that is out of sight in one of two quick looks while you are dead is not sold', () => {
  const names = ['Extra Health', 'Extra Charge', 'Extra Spirit', 'Extra Regen'], ids = names.map(item), more = item('Spirit Lifesteal');
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ items: names }), 6); const down = look(); Object.assign(down.left[5], { hero: null, me: false, dead: true }); s = run(t, s, down, 2).s;
  const cost = DATA.items[more].cost - 400, g = (items) => ({ drop: 1, before: 3000, purse: 3000 - cost, items, maybe: [], shop: false });
  assert.equal(t.glance(g([...ids, more]), s), null); assert.equal(t.glance(g([...ids.slice(1), more]), s), null);
});
test('a portrait that is hard to read is not death: the mark on it or your own items say you are alive', () => {
  const five = ['Extra Spirit', 'Extra Health', 'Battle Vest', 'Mystic Burst'], more = [...five, 'Headshot Booster'];
  for (const me of [true, false]) {
    const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ items: five }), 6); assert.equal(s.owned.length, 4);
    const r = look({ items: more }); r.left[5] = { hero: null, souls: 8, me };
    const o = run(t, s, r, 6); assert.equal(o.s.owned.length, 5, 'the purchase is seen'); assert.equal(t.step(r, o.s).dead, false);
    // The items of somebody else, or the seconds until you are back: dead.
    const other = look({ items: ['Healing Rite', 'Melee Charge', 'Rebuttal', 'Extra Regen'] }); other.left[5] = { hero: null, souls: 8, me: false };
    assert.equal(run(t, o.s, other, 6).s.owned.length, 5); assert.equal(t.step(other, o.s).dead, true);
    r.left[5].dead = true; assert.equal(t.step(r, o.s).dead, true);
  }
});
test('you are found within seconds with a skin nobody knows, when the mark is on it and your team is alive', () => {
  const s = start(), t = makeTracker(DATA, ENGINE), r = look({ items: ['Extra Spirit'] }); r.left[5] = { hero: null, souls: 8, me: true };
  const o = run(t, s, r, 6); assert.equal(o.hero, null); assert.deepEqual(o.s.owned, [item('Extra Spirit')]); assert.equal(t.step(r, o.s).me, s.build.heroId);
  const down = look({ items: ['Extra Health'] }); down.left[5] = { hero: null, souls: 8, me: false, dead: true }; assert.deepEqual(run(t, o.s, down, 5).s.owned, [item('Extra Spirit')], 'dead with a skin: the bar of a teammate');
  // A teammate is dead: that can be you, watching the one with the skin.
  const u = makeTracker(DATA, ENGINE), q = structuredClone(r); assert.equal(run(u, s, { ...q, left: q.left.map((p) => ({ ...p, me: false })) }, 2).hero, null);
  Object.assign(q.left[1], { hero: null, dead: true }); for (let i = 0; i < 8; i++) assert.equal(u.step(q, s).me, null);
});
test('an icon that is too dark to see is not taken for sold while one of the 12 places is missing', () => {
  const list = ['Extra Spirit', 'Extra Health', 'Battle Vest', 'Mystic Burst'], t = makeTracker(DATA, ENGINE), at = (items, free) => ({ ...look({ items }), purse: 500, free, locked: 0 });
  const { s } = run(t, start(), at(list, 8), 8); assert.equal(s.owned.length, 4);
  assert.equal(run(t, s, at(list.slice(0, 3), 8), 8).s.owned.length, 4, '11 of 12 places in view');
});
test('a new match clears the old one', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ items: ['Extra Spirit'] }));
  const a = run(t, s, look({ foes: OTHER, all: 0.8 }), 6); assert.deepEqual(a.s.owned, []); assert.deepEqual(a.s.enemies.map((e) => e.heroId), OTHER.map(hero));
  const b = run(makeTracker(DATA, ENGINE), s, look({ foes: OTHER }), 4); assert.deepEqual(b.s.owned, []); // app restarted in between
  const c = run(t, run(t, a.s, look({ foes: OTHER })).s, look({ foes: OTHER, all: 0.8 }), 8); assert.equal(c.says.filter((x) => x === 'New match').length, 1);
});
test('asks once for a build when you play another hero, and leaves items alone until then', () => {
  const t = makeTracker(DATA, ENGINE), r = look({ team: ['Haze', 'Grey Talon', 'Paradox', 'Pocket', 'Vindicta', 'Holliday'], items: ['Extra Health'] });
  const a = run(t, start(), r, 4); assert.equal(a.hero, hero('Holliday')); assert.deepEqual(a.s.owned, []);
  assert.equal(run(t, a.s, r, 4).hero, null);
  const s = { ...ENGINE.newState({ ...DATA.defaultBuild, heroId: hero('Holliday') }), enemies: a.s.enemies };
  assert.deepEqual(run(t, s, r, 3).s.owned, [item('Extra Health')]);
});
test('no game in front changes nothing', () => {
  const s = start(); assert.equal(makeTracker(DATA, ENGINE).step(null, s).state, s);
});
test('picks a readable build that fits what you buy', () => {
  const { pickBuild } = require('../js/app.js');
  const b = (name, ...items) => ({ name, sections: [{ name: 'Core', items: items.map(item) }] });
  const list = [b('Лучший', 'Titanic Magazine', 'Headshot Booster'), b('Spirit', 'Improved Spirit'), b('Gun 🔥', 'Titanic Magazine', 'Headshot Booster')];
  assert.equal(pickBuild(list, [], DATA).name, 'Spirit');
  assert.equal(pickBuild(list, [item('Titanic Magazine'), item('Headshot Booster')], DATA).name, 'Gun 🔥');
  assert.equal(pickBuild(list.slice(0, 1), [], DATA).name, 'Лучший'); assert.equal(pickBuild([], [], DATA), null);
});
test('started mid-game: takes over everything in the item bar', () => {
  const { s } = run(makeTracker(DATA, ENGINE), start(), look({ items: ['Improved Spirit', 'Headshot Booster', 'Battle Vest'] }));
  assert.equal(s.owned.length, 3); assert.equal(s.enemies.length, 6);
});
test('restarted mid-game: finds what you sold and bought while it was closed', () => {
  let { s } = run(makeTracker(DATA, ENGINE), start(), look({ items: ['Extra Spirit', 'Headshot Booster', 'Battle Vest'] }));
  s = run(makeTracker(DATA, ENGINE), s, look({ items: ['Improved Spirit', 'Battle Vest', 'Titanic Magazine'] }), 8).s;
  assert.deepEqual(new Set(s.owned), new Set(['Improved Spirit', 'Battle Vest', 'Titanic Magazine'].map(item)));
  assert.deepEqual(s.sold, [item('Headshot Booster')]);
});
test('restarted mid-game: an unclear item is not called sold', () => {
  let { s } = run(makeTracker(DATA, ENGINE), start(), look({ items: ['Headshot Booster', 'Battle Vest'] }));
  s = run(makeTracker(DATA, ENGINE), s, look({ items: ['Battle Vest'], maybe: ['Headshot Booster'] }), 8).s;
  assert.equal(s.owned.length, 2); assert.deepEqual(s.sold, []);
});
test('items left from an old match without enemies are cleared, not called sold', () => {
  const old = ENGINE.buy(ENGINE.buy(start(), item('Extra Health'), DATA), item('Mystic Burst'), DATA);
  const { s, says } = run(makeTracker(DATA, ENGINE), old, look({ items: ['Battle Vest', 'Titanic Magazine'] }), 8);
  assert.deepEqual(new Set(s.owned), new Set(['Battle Vest', 'Titanic Magazine'].map(item)));
  assert.deepEqual(s.sold, []); assert.equal(s.enemies.length, 6); assert.ok(says.includes('New match'));
});
test('a slip comes off the list once; mark it again and it stays', () => {
  const t = makeTracker(DATA, ENGINE), r = look({ items: ['Battle Vest'] }); let { s } = run(t, start(), r);
  s = ENGINE.buy(s, item('Extra Health'), DATA);
  assert.ok(run(t, s, r, 5).s.owned.includes(item('Extra Health')));
  const a = run(t, s, r, 8); assert.ok(!a.s.owned.includes(item('Extra Health'))); assert.deepEqual(a.s.sold, []);
  assert.ok(run(t, ENGINE.buy(a.s, item('Extra Health'), DATA), r, 15).s.owned.includes(item('Extra Health')));
});
test('watching a teammate while dead does not change your hero, build or items', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ items: ['Battle Vest'] }));
  const dead = look({ items: ['Extra Health', 'Mystic Burst'] }); dead.left[5] = { hero: null, souls: 8, me: false }; dead.left[1].me = true;
  const a = run(t, s, dead, 20); assert.equal(a.hero, null); assert.deepEqual(a.s.owned, [item('Battle Vest')]); assert.equal(a.s.build.heroId, s.build.heroId);
  // The app was started while you were dead: your build's hero is on your team, so that is you.
  assert.equal(run(makeTracker(DATA, ENGINE), s, dead, 20).hero, null);
});
test('a teammate with your old build\'s hero does not stop the app from finding you', () => {
  const r = look(); r.left[5].me = false; r.left[1].me = true;
  assert.equal(run(makeTracker(DATA, ENGINE), start(), r, 8).hero, hero('Grey Talon'));
});
test('knows how many slots are open and how many souls you can spend', () => {
  const t = makeTracker(DATA, ENGINE), names = ['Extra Health', 'Mystic Burst', 'Battle Vest', 'Titanic Magazine', 'Headshot Booster', 'Swift Striker', 'Recharging Rush', 'Restorative Shot', 'Rapid Rounds'];
  const o = { ...look({ items: names }), free: 0, purse: 6500 };
  let { s } = run(t, start(), o, 8); assert.equal(s.slots, 9); assert.equal(t.step(o, s).purse, 6500);
  const r = ENGINE.recommend(s, DATA, KNOW); assert.equal(r.slots.max, 9); assert.ok(r.slots.sell || r.next.pay < DATA.items[r.next.itemId].cost);
  for (let i = 0; i < 7; i++) t.step({ ...o, purse: null }, s); assert.equal(t.step({ ...o, purse: null }, s).purse, null);
});
test('late game with a finished core: upgrades what you own first, then swaps your cheapest item', () => {
  const sec = (name, role, phase, ...n) => ({ name, note: '', role, phase, max: null, min: 0, ordered: false, items: n.map(item) });
  const core = ['Swift Striker', 'Battle Vest', 'Recharging Rush', 'Titanic Magazine', 'Rapid Recharge', 'Sharpshooter', 'Spellslinger', 'Armor Piercer', 'Lucky Shot', 'Quicksilver Reload', 'Vampiric Burst', 'Headshot Booster'];
  const build = { id: 1, name: 'x', heroId: hero('Holliday'), source: 'online', sections: [sec('Core', 'core', 'mid', ...core), sec('Gun Options', 'situational', 'late', 'Ricochet', 'Frenzy', 'Crippling Headshot'), sec('Green', 'situational', 'late', 'Spellbreaker')] };
  const s = { ...ENGINE.newState(build), owned: core.map(item) }, r = ENGINE.recommend(s, DATA, KNOW);
  assert.ok(r.next.upgrade); assert.ok(r.next.reason.length <= 110);
  const uses = DATA.items[r.next.itemId].components.some((c) => s.owned.includes(c));
  if (!uses) assert.ok(DATA.items[r.slots.sell].cost < DATA.items[r.next.itemId].cost);
  let x = s; for (let i = 0; i < 30; i++) { const q = ENGINE.recommend(x, DATA, KNOW); if (!q.next) break; if (q.slots.sell) x = ENGINE.sell(x, q.slots.sell); x = ENGINE.buy(x, q.next.itemId, DATA); assert.ok(x.owned.length <= 12); assert.ok(i < 25, 'ends'); }
});

const dead = (gun, spirit) => { const r = look(); r.left[5] = { hero: null, souls: 8, me: false }; r.damage = { gun, spirit }; return r; };
test('what kills you is marked by itself, once per death, and changes with your last deaths', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  let o = run(t, s, dead(300, 100), 6); s = o.s;
  assert.deepEqual(s.problems, { gun: true }); assert.equal(o.says.filter((x) => x.startsWith('You died to 75% gun')).length, 1);
  s = run(t, s, look()).s; s = run(t, s, dead(0, 300)).s; assert.deepEqual(s.problems, { spirit: true });
  s = run(t, s, look()).s; s = run(t, s, dead(150, 150)).s; assert.deepEqual(s.problems, { spirit: true });
});
test('what killed you stops counting after a long time without dying, and what you marked yourself does not', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look()); s = run(t, s, dead(0, 300)).s; assert.deepEqual(s.problems, { spirit: true });
  s = run(t, s, look(), 90).s; assert.deepEqual(s.problems, { spirit: true });
  const o = run(t, s, look(), 30); assert.deepEqual(o.s.problems, {}); assert.equal(o.says.filter((x) => x.startsWith('You have not died for a while')).length, 1);
  s = run(t, { ...o.s, problems: { gun: true } }, look(), 150).s; assert.deepEqual(s.problems, { gun: true });
  s = run(t, { ...s, problems: {} }, dead(0, 340)).s; assert.deepEqual(s.problems, { spirit: true }, 'dying to it again marks it again');
});
test('an even mix marks nothing, and your own choice about damage stays', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  s = run(t, s, dead(100, 100)).s; assert.deepEqual(s.problems, {});
  s = run(t, s, look()).s; s = run(t, s, dead(400, 0)).s; s = run(t, s, look()).s; assert.deepEqual(s.problems, { gun: true });
  s = run(t, { ...s, problems: {} }, dead(440, 0)).s; s = run(t, s, look()).s; s = run(t, s, dead(480, 0)).s; assert.deepEqual(s.problems, {});
});
test('who did most of the damage in two of your last three deaths is the one who kills you, and that alone changes no advice', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  let n = 0; const die = (by) => { n += 20; const r = dead(100 + n, 100 + n); r.by = by; const o = run(t, s, r, 3), k = t.step(r, o.s).killers; s = run(t, o.s, look()).s; return { k, says: o.says }; };
  assert.deepEqual(die([[hero('Seven'), 300], [hero('Ivy'), 100]]).k, []); // once is not enough
  const two = die([[hero('Haze'), 900], [hero('Seven'), 120], [hero('Ivy'), 130]]); // Haze is in your own team, so not counted
  assert.deepEqual(two.k, [hero('Seven')]); assert.equal(two.says.filter((x) => x.startsWith('Seven did most')).length, 1);
  assert.ok(s.enemies.every((e) => e.fed === 0));
  assert.deepEqual(die([[hero('Ivy'), 200]]).k.sort(), [hero('Seven'), hero('Ivy')].sort());
  assert.deepEqual(die([]).k, [hero('Ivy')]); // a death without a readable portrait still counts as a death
});
test('an enemy far ahead of you is strong, also when the whole enemy team is rich', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  const r = look({ all: 11 }); r.left[5].souls = 8.8; r.right.forEach((p, i) => { p.souls = i === 2 ? 12 : 11; });
  s = run(t, s, r, 6).s; assert.deepEqual(s.enemies.map((e) => e.fed), [0, 0, 1, 0, 0, 0]);
  r.left[5].souls = 11; s = run(t, s, r, 6).s; assert.ok(s.enemies.every((e) => e.fed === 0));
});
test('a new report is a death, also when your portrait can still be read; the same report again is not', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look()); const r = look({ items: ['Extra Health'] }); r.damage = { gun: 300, spirit: 0 };
  const first = t.step(r, s); assert.equal(first.dead, true); assert.ok(first.says.some((x) => x.startsWith('You died to 100% gun'))); assert.deepEqual(first.state.problems, { gun: true });
  s = run(t, first.state, look(), 12).s;
  const later = t.step({ ...r, damage: { gun: 304, spirit: 0 } }, s); assert.equal(later.dead, false); assert.deepEqual(later.says, []); // looked at your last death again
  s = run(t, later.state, look(), 3).s; assert.equal(t.step({ ...r, damage: { gun: 90, spirit: 200 } }, s).dead, true);
});
test('the last hits can come into the report after the first look: the same death, with the newest numbers', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look()); const at = (gun, spirit) => ({ ...look(), left: [], right: [], enemy: null, damage: { gun, spirit }, by: [[hero('Seven'), 300]] });
  const a = t.step(at(300, 280), s); assert.deepEqual([a.dead, a.state.problems], [true, {}]);
  const b = t.step(at(100, 900), a.state); assert.deepEqual(b.state.problems, { spirit: true }); assert.ok(b.says.some((x) => x.startsWith('You died to 90% spirit')));
  s = run(t, b.state, look(), 3).s; const c = t.step(at(900, 90), s); assert.equal(c.dead, true, 'back in between: a new death'); assert.deepEqual(c.state.problems, {}, 'two deaths together: half gun, half spirit');
});
test('a report without the top bar counts only with the face of an enemy in it, and not in the shop', () => {
  const bare = (o) => ({ ...look(), left: [], right: [], enemy: null, damage: { gun: 300, spirit: 0 }, by: [[hero('Seven'), 300]], ...o });
  const go = (o) => { const t = makeTracker(DATA, ENGINE), { s } = run(t, start(), look()), x = t.step(bare(o), s); return [x.dead, !!x.state.problems.gun]; };
  assert.deepEqual(go({}), [true, true]); assert.deepEqual(go({ by: [] }), [false, false]); assert.deepEqual(go({ by: [[hero('Haze'), 300]] }), [false, false], 'a teammate');
  assert.deepEqual(go({ shop: true }), [false, false]);
});
test('an effect over a portrait does not turn an enemy into another hero', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look()); const r = look({ souls: { Ivy: 13 } }); s = run(t, s, r, 5).s; assert.equal(s.enemies[1].fed, 2);
  r.right[1] = { hero: hero('Abrams'), souls: null, me: false }; s = run(t, s, r, 20).s;
  assert.deepEqual(s.enemies.map((e) => [e.heroId, e.fed]), FOES.map((f) => [hero(f), f === 'Ivy' ? 2 : 0]));
  r.right[1].souls = 13; s = run(t, s, r, 3).s; assert.equal(s.enemies[1].heroId, hero('Abrams'), 'with souls to read it was wrong before');
});
test('the match log writes each look, starts over with a new match, and takes two pictures per death', () => {
  const { makeLog } = require('../js/auto.js'), sent = []; let now = new Date(2026, 11, 22, 23, 5, 7);
  const rec = makeLog((c, a) => { sent.push([c, a]); return Promise.resolve(); }, () => ({ item: 1 }), () => (now = new Date(+now + 4000)));
  const t = makeTracker(DATA, ENGINE); let s = start();
  const go = (r, n = 3) => { for (let i = 0; i < n; i++) { const o = t.step(r, s); s = o.state; rec(r, o, { gameBuild: 5 }); } };
  rec(null, t.step(null, s)); assert.equal(sent.length, 0);
  go(look({ all: 20 }), 5); const first = sent[0][1].game; assert.match(first, /^2026-12-22 23\.05\.\d\d$/);
  go(dead(300, 100), 5); assert.equal(sent.filter((x) => x[0] === 'log_picture').length, 2);
  const lines = sent.filter((x) => x[0] === 'log_line').map((x) => JSON.parse(x[1].line));
  assert.ok(lines.some((l) => l.dead && l.damage.gun === 300 && l.picture === 1 && l.gameBuild === 5 && l.advice.item === 1));
  go(look({ all: 1 }), 6); assert.notEqual(sent.at(-1)[1].game, first);
});

test('an item that shows up without costing souls needs longer, one you paid for does not', () => {
  const t = makeTracker(DATA, ENGINE), at = (purse, ...items) => ({ ...look({ items }), purse }); let { s } = run(t, start(), at(700), 3);
  s = run(t, s, at(770, 'Titanic Magazine'), 3).s; s = run(t, s, at(900), 3).s; assert.deepEqual(s.owned, []);
  s = run(t, s, at(100, 'Headshot Booster'), 2).s; assert.deepEqual(s.owned, [item('Headshot Booster')]);
  s = run(t, s, at(110, 'Headshot Booster', 'Extra Health'), 6).s; assert.equal(s.owned.length, 2);
});
test('the menu after a match changes nothing, a full new team is a new match', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look({ all: 30 }), 4);
  const menu = look({ all: 0.7, team: ['Haze', 'Haze', 'Holliday', 'Vindicta', 'Lash', 'Bebop'] }); menu.right.forEach((p, i) => { p.hero = i ? null : hero('Abrams'); });
  const o = run(t, s, menu, 5); assert.equal(o.s, s); assert.deepEqual(o.says, []);
  const n = run(t, s, look({ all: 1, team: OTHER, foes: TEAM }), 6); assert.ok(n.says.includes('New match')); assert.deepEqual(n.s.enemies.map((e) => e.heroId), TEAM.map(hero));
});
test('a portrait that is hard to read for a moment is not a death', () => {
  const t = makeTracker(DATA, ENGINE); const { s } = run(t, start(), look()); const r = look(); r.left[5] = { hero: null, souls: 8, me: false };
  assert.deepEqual([1, 2, 3].map(() => t.step(r, s).dead), [false, false, true]); assert.equal(t.step(dead(100, 50), s).dead, true);
});
test('one unknown teammate does not stop the app from finding you', () => {
  const r = look(); r.left[2].hero = null; assert.equal(run(makeTracker(DATA, ENGINE), start(), r, 3).hero, null);
  const b = start(); assert.equal(run(makeTracker(DATA, ENGINE), { ...b, build: { ...b.build, heroId: hero('Lash') } }, r, 27).hero, hero('Infernus'));
});

test('finds you when your own portrait hides the mark', () => {
  const none = look(); none.left[5].me = false; const other = { ...start() }; other.build = { ...other.build, heroId: hero('Lash') };
  assert.equal(run(makeTracker(DATA, ENGINE), other, { ...none, covered: [hero('Infernus')] }, 16).hero, hero('Infernus'));
  assert.equal(run(makeTracker(DATA, ENGINE), other, none, 30).hero, null);
  // Nobody knows the portrait, but the hero of your build is missing from the others.
  const r = look({ items: ['Extra Health'] }); r.left[5] = { hero: null, souls: 8, me: false };
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, other, r, 20); assert.deepEqual(s.owned, [item('Extra Health')]);
  assert.ok(run(t, s, { ...r, damage: { gun: 300, spirit: 10 } }, 1).says[0].startsWith('You died to 97% gun'));
});
test('an item that is dark while it recharges stays, a sold one goes', () => {
  const at = (purse, ...items) => ({ ...look({ items }), purse }), t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), at(5000), 3);
  s = run(t, s, at(1000, 'Slowing Hex'), 3).s; assert.equal(s.owned.length, 1); s = run(t, s, at(1100, 'Extra Health'), 10).s; assert.ok(s.owned.includes(item('Slowing Hex')));
  s = run(t, s, at(1900, 'Extra Health'), 3).s; assert.ok(!s.owned.includes(item('Slowing Hex'))); // half of 1,600 came back
});
test('souls from a kill are not taken for a sale', () => {
  const at = (purse, ...items) => ({ ...look({ items }), purse }), t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), at(5000), 3);
  s = run(t, s, at(3000, 'Quicksilver Reload', 'Extra Health'), 3).s; assert.ok(s.owned.includes(item('Quicksilver Reload')));
  s = run(t, s, at(4356, 'Extra Health'), 6).s; assert.ok(s.owned.includes(item('Quicksilver Reload')));
});
test('the practice range chooses no hero and marks no items', () => {
  const t = makeTracker(DATA, ENGINE), r = look({ items: ['Extra Spirit'] });
  r.left.concat(r.right).forEach((p, i) => { if (i % 2) p.souls = null; if (i > 6) p.hero = i % 2 ? null : hero('Haze'); });
  const { s, hero: asked } = run(t, start(), r, 30);
  assert.equal(asked, null); assert.deepEqual(s.owned, []); assert.deepEqual(s.enemies, []);
  assert.equal(run(t, s, look()).s.enemies.length, 6); // and then a real match starts
});
test('a build for the hero of a teammate does not make you that teammate', () => {
  const t = makeTracker(DATA, ENGINE), s = { ...start(), build: { ...DATA.defaultBuild, heroId: hero('Haze') } }, r = look(), seen = new Set(); // Infernus has the mark
  let now = s; for (let i = 0; i < 8; i++) { const o = t.step(r, now); now = o.state; if (o.me) seen.add(o.me); }
  assert.deepEqual([...seen], [hero('Infernus')]);
});

test('undoing a purchase does not bring back an old level of an enemy', () => {
  const t = makeTracker(DATA, ENGINE), rich = look({ souls: { Seven: 13 } });
  let s = run(t, start(), rich, 6).s; assert.equal(s.enemies[5].fed, 2);
  // You tap Bought, then Seven becomes normal by itself.
  let undo = [{ text: 'Seven is very fed', state: { ...s, enemies: s.enemies.map((e) => ({ ...e, fed: 0 })) } }, { text: 'Bought Extra Spirit', state: s }];
  s = ENGINE.buy(s, item('Extra Spirit'), DATA);
  const after = run(t, s, look({ items: ['Extra Spirit'] }), 5).s; assert.equal(after.enemies[5].fed, 0);
  undo = keepLevels(undo, s, after);
  assert.deepEqual(undo.map((u) => u.state.enemies[5].fed), [0, 0]);
  s = run(t, undo.pop().state, look(), 4).s; assert.equal(s.enemies[5].fed, 0);
  assert.equal(run(t, s, rich, 5).s.enemies[5].fed, 2, 'the app still follows this enemy');
});
test('keepLevels stops at the step where the level itself changed', () => {
  const at = (fed) => ({ enemies: [{ heroId: 1, fed }] }), steps = [at(2), at(1), at(2)].map((state) => ({ text: '', state }));
  assert.deepEqual(keepLevels(steps, at(2), at(0)).map((u) => u.state.enemies[0].fed), [2, 1, 0]);
  assert.deepEqual(steps.map((u) => u.state.enemies[0].fed), [2, 1, 2], 'the old list is not changed');
  assert.deepEqual([weaker(at(2), at(0)), weaker(at(0), at(2)), weaker(at(2), { enemies: [] })].map((x) => x.enemies[0].fed), [0, 0, 2]);
});
test('undoing your own choice for an enemy gives that enemy back to the app', () => {
  const t = makeTracker(DATA, ENGINE), before = run(t, start(), look()).s;
  const mine = { ...before, enemies: before.enemies.map((e, i) => (i === 5 ? { ...e, fed: 1 } : e)) };
  assert.equal(run(t, mine, look(), 4).s.enemies[5].fed, 1);
  assert.equal(run(t, before, look({ souls: { Seven: 13 } }), 5).s.enemies[5].fed, 2);
});
test('New match pressed by accident during a match: your items come back', () => {
  const t = makeTracker(DATA, ENGINE), bar = look({ items: ['Headshot Booster', 'Extra Health', 'Sprint Boots'] });
  assert.equal(run(t, start(), bar, 5).s.owned.length, 3);
  const { s } = run(t, start(), bar, 5); // what the button does: an empty match with the same build
  assert.equal(s.owned.length, 3); assert.equal(s.enemies.length, 6);
});
test('a swap with all slots full is seen quickly, also when your souls hardly change', () => {
  const nine = ['Headshot Booster', 'Extra Health', 'Sprint Boots', 'Extra Spirit', 'Extra Regen', 'Extra Stamina', 'High-Velocity Rounds', 'Rapid Rounds', 'Healing Rite'];
  const bar = (items, free, purse, o) => ({ ...look({ items, ...o }), free, purse });
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), bar(nine, 0, 900), 8); assert.equal(s.owned.length, 9);
  const swapped = ['Mystic Burst', ...nine.slice(1)];
  s = run(t, s, bar(swapped, 0, 700), 5).s;
  assert.deepEqual(new Set(s.owned), new Set(swapped.map(item))); assert.deepEqual(s.sold, [item('Headshot Booster')]);
});
test('a dark icon is not taken for a sale', () => {
  const nine = ['Headshot Booster', 'Extra Health', 'Sprint Boots', 'Extra Spirit', 'Extra Regen', 'Extra Stamina', 'High-Velocity Rounds', 'Healing Rite'];
  const bar = (items, free) => ({ ...look({ items }), free, purse: 900 });
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), bar(nine, 1), 8); assert.equal(s.owned.length, 8);
  // Healing Rite recharges: not recognised, and its slot counts as nothing, or as an empty one.
  assert.equal(run(t, s, bar(nine.slice(0, 7), 1), 6).s.owned.length, 8);
  assert.equal(run(t, s, bar(nine.slice(0, 7), 2), 6).s.owned.length, 8);
});
test('the icon and the right price in the same look: bought at once', () => {
  const t = makeTracker(DATA, ENGINE), bar = (items, purse) => ({ ...look({ items }), free: 9 - items.length, purse });
  let { s } = run(t, start(), bar([], 900), 4);
  assert.deepEqual(t.step(bar(['Extra Spirit'], 890), s).state.owned, [], 'the souls did not drop, so wait');
  const u = makeTracker(DATA, ENGINE); s = run(u, start(), bar([], 900), 4).s;
  assert.deepEqual(u.step(bar(['Extra Spirit'], 100), s).state.owned, [item('Extra Spirit')]);
});

test('the waiting screen ends when your hero is known, not in the menu and not with a build for another hero', () => {
  const t = makeTracker(DATA, ENGINE), started = makeStart();
  let s = ENGINE.buy(start(), item('Extra Spirit'), DATA), at = null;
  assert.equal(started(t.step(null, s)), false); // the game is not in front
  for (let i = 0; i < 12 && at === null; i++) { const out = t.step(look({ items: ['Extra Spirit'] }), s); s = out.state; if (started(out)) at = i; }
  assert.ok(at !== null && at < 8, 'took ' + at);
  assert.deepEqual(s.owned, [item('Extra Spirit')]); // restarted during a match: the items are still there
  const other = { me: 1, foes: 6, state: { build: { heroId: 2 } } };
  for (let i = 0; i < 40; i++) assert.equal(started(other), false);
  // Your own portrait cannot be read: it still opens after a while.
  const blind = makeStart(), out = { me: null, foes: 6, state: s };
  assert.equal(blind(out), false);
  assert.ok(Array.from({ length: 20 }, () => blind(out)).includes(true));
});

test('a purchase is seen between two readings when your souls drop', () => {
  const mine = new Set(start().build.sections.flatMap((x) => x.items)), all = Object.values(DATA.items).filter((i) => i.cost === 800), cheap = all.filter((i) => mine.has(i.id)).slice(0, 3).concat(all.filter((i) => !mine.has(i.id)).slice(-1)), [a, b, c, d] = cheap.map((i) => i.name), id = (n) => item(n);
  const go = (items = [a]) => { const t = makeTracker(DATA, ENGINE), { s } = run(t, start(), look({ items }), 6); assert.deepEqual(s.owned, items.map(id)); return { t, s }; };
  const g = (items, o = {}) => ({ drop: 1, before: 2000, purse: 1210, items: items.map(id), maybe: [], shop: true, ...o });
  let { t, s } = go(); const x = t.glance(g([a, b]), s);
  assert.deepEqual(x.state.owned, [id(a), id(b)]); assert.match(x.says[0], /^Saw you buy/);
  assert.equal(t.glance(g([a, b, c]), x.state), null, 'one drop pays for one item');
  const y = t.glance(g([a, b, c], { drop: 2, before: 1210, purse: 415 }), x.state); assert.deepEqual(y.state.owned, [a, b, c].map(id));
  assert.deepEqual(run(t, y.state, look({ items: [a, b, c] }), 6).s.owned, [a, b, c].map(id), 'the next readings change nothing');
  assert.equal(go().t.glance(g([a]), s), null, 'no new item');
  const odd = all.find((i) => !mine.has(i.id) && !i.components.length).name; ({ t, s } = go());
  assert.equal(t.glance(g([a, odd]), s), null, 'not in your build: look twice'); assert.deepEqual(t.glance(g([a, odd]), s).state.owned, [id(a), id(odd)]);
  assert.equal(go().t.glance(g([a, b], { purse: 1700 }), s), null, 'too little paid');
  assert.equal(go().t.glance(g([a, b], { purse: 300 }), s), null, 'too much paid');
  assert.equal(go().t.glance(g([a, b, c]), s), null, 'two could be it, so wait for the next reading');
  ({ t, s } = go([a, d])); assert.equal(t.glance(g([b]), s), null, 'another bar: a teammate you watch while dead');
  ({ t, s } = go()); assert.equal(makeTracker(DATA, ENGINE).glance(g([a, b]), s), null, 'not in a match');
  t.step(null, s); assert.equal(t.glance(g([a, b]), s), null, 'the game is not in front');
  ({ t, s } = go()); const grey = look({ items: [a] }); grey.left[5] = { hero: null, souls: 8, me: false, dead: true };
  s = run(t, s, grey, 1).s; assert.equal(t.glance(g([a, b], { shop: false }), s), null, 'your portrait is grey: dead, so this can be the bar of a teammate');
  assert.deepEqual(t.glance(g([a, b]), s).state.owned, [id(a), id(b)], 'dead with the shop open: your own bar');
  ({ t, s } = go()); s = run(t, s, look({ items: [a, b] }), 1).s; assert.deepEqual(s.owned, [id(a)]);
  assert.deepEqual(t.glance(g([a, b]), s).state.owned, [id(a), id(b)], 'a reading saw it first, before the souls dropped');
  ({ t, s } = go()); s = run(t, s, { ...look({ items: [a, b] }), purse: 2000 }, 4).s; assert.deepEqual(s.owned, [id(a)]);
  assert.equal(t.glance(g([a, b]), s), null, 'it was there for a while without being paid for: an empty slot that looks like it');
});
test('an upgrade seen between two readings takes its part along', () => {
  const up = Object.values(DATA.items).find((i) => i.cost === 3200 && i.components.length === 1 && DATA.items[i.components[0]].cost === 800 || i.cost === 1600 && i.components.length === 1), part = DATA.items[up.components[0]];
  const t = makeTracker(DATA, ENGINE), { s } = run(t, start(), look({ items: [part.name] }), 6), pay = up.cost - part.cost;
  const x = t.glance({ drop: 1, before: pay + 50, purse: 60, items: [up.id], maybe: [], shop: true }, s);
  assert.deepEqual(x.state.owned, [up.id]);
});
test('with your souls hidden a planned item counts when it is there twice', () => {
  const s0 = start(), planned = [...new Set(s0.build.sections.flatMap((x) => x.items))], cheap = Object.values(DATA.items).filter((i) => i.cost === 800 && !i.components.length);
  const yes = cheap.find((i) => planned.includes(i.id)), inPlan = new Set(planned.flatMap((i) => [i, ...DATA.items[i].components])), no = cheap.find((i) => !inPlan.has(i.id)), a = cheap.find((i) => i !== yes && i !== no);
  const go = (purse = 2000) => { const t = makeTracker(DATA, ENGINE), { s } = run(t, s0, { ...look({ items: [a.name] }), purse }, 6); return { t, s }; };
  const g = (ids, o = {}) => ({ drop: 0, before: 0, purse: null, items: ids, maybe: [], shop: true, ...o });
  let { t, s } = go(); assert.equal(t.glance(g([a.id, yes.id]), s), null, 'once is not enough');
  const x = t.glance(g([a.id, yes.id]), s); assert.deepEqual(x.state.owned, [a.id, yes.id]); assert.equal(x.purse, 1200);
  const twice = (t, s, y) => t.glance(y, s) || t.glance(y, s);
  ({ t, s } = go()); assert.equal(twice(t, s, g([a.id, no.id])), null, 'not in your build: wait for the next reading');
  ({ t, s } = go(300)); assert.equal(twice(t, s, g([a.id, yes.id])), null, 'you cannot pay for it');
  ({ t, s } = go()); assert.equal(twice(t, s, g([a.id, yes.id], { shop: false })), null, 'the shop is closed');
  const two = makeTracker(DATA, ENGINE), z = run(two, s0, { ...look({ items: [a.name, no.name] }), purse: 2000 }, 6).s;
  assert.equal(twice(two, z, g([yes.id])), null, 'other items are gone: not your bar');
});
test('selling one item for another between two readings changes both', () => {
  const plain = (cost) => Object.values(DATA.items).filter((i) => i.cost === cost && !i.components.length), old = plain(1600)[0], keep = plain(1600)[1], big = DATA.items[start().build.sections.flatMap((x) => x.items).find((i) => DATA.items[i].cost === 3200)];
  const go = () => { const t = makeTracker(DATA, ENGINE), { s } = run(t, start(), { ...look({ items: [old.name, keep.name] }), purse: 4000 }, 6); return { t, s }; };
  const g = (purse) => ({ drop: 1, before: 4000, purse, items: [keep.id, big.id], maybe: [], shop: true });
  let { t, s } = go(); const x = t.glance(g(1620), s);
  assert.deepEqual(x.state.owned, [keep.id, big.id]); assert.deepEqual(x.state.sold, [old.id]); assert.equal(x.says.length, 2);
  ({ t, s } = go()); const y = t.glance(g(810), s);
  assert.deepEqual(y.state.owned, [old.id, keep.id, big.id], 'the full price was paid, so the other icon is only hard to read');
});

const CHEAP = [...new Set(start().build.sections.flatMap((x) => x.items))].filter((i) => DATA.items[i].cost === 800 && !DATA.items[i].components.length);
const inShop = (o = {}) => { const t = makeTracker(DATA, ENGINE), { s } = run(t, start(), { ...look({ items: [DATA.items[CHEAP[0]].name] }), purse: 5000 }, 6); return { t, s, g: { drop: 0, before: 0, purse: null, items: CHEAP.slice(0, 2), maybe: [], shop: true, ...o } }; };
test('Undo in the shop stays undone, also while your souls are hidden', () => {
  const { t, s, g } = inShop(); t.glance(g, s);
  assert.deepEqual(t.glance(g, s).state.owned, CHEAP.slice(0, 2));
  for (let i = 0; i < 4; i++) assert.equal(t.glance(g, s), null); // s = the list from before the purchase, as Undo leaves it
});
test('one wrong look now and one minutes later are not twice in a row', () => {
  const { t, s, g } = inShop(), one = { ...look({ items: [DATA.items[CHEAP[0]].name] }), purse: 5000 };
  assert.equal(t.glance(g, s), null); const later = run(t, s, one, 5).s;
  assert.equal(t.glance(g, later), null);
  run(t, later, one, 1); // a full look comes in between now and then
  assert.deepEqual(t.glance(g, later).state.owned, CHEAP.slice(0, 2));
});
test('after watching starts again the first purchase counts', () => {
  const { t, s, g } = inShop({ drop: 1, before: 5000, purse: 4200 }), x = t.glance(g, s).state;
  const next = { ...g, before: 4200, purse: 3400, items: CHEAP.slice(0, 3) };
  assert.equal(t.glance(next, x), null, 'still the same drop');
  t.restart(); assert.deepEqual(t.glance(next, x).state.owned, CHEAP.slice(0, 3));
});
test('the log keeps every glance, also one that led to nothing, and the items of the build', async () => {
  const { makeLog } = require('../js/auto.js'), { replay, review } = await import('../sim/review.mjs'), lines = []; let now = new Date(2026, 11, 26, 20, 0, 0);
  const rec = makeLog((c, a) => { if (c === 'log_line') lines.push(JSON.parse(a.line)); return Promise.resolve(); }, () => null, () => (now = new Date(+now + 1000)));
  const t = makeTracker(DATA, ENGINE); let s = start();
  const go = (r) => { const o = t.step(r, s); s = o.state; rec(r, o); }, see = (g) => { const o = t.glance(g, s); rec.glance(g, o && o.id); s = o ? o.state : s; };
  const bar = (ids, purse) => ({ ...look({ items: ids.map((id) => DATA.items[id].name) }), purse });
  for (let i = 0; i < 8; i++) go(bar(CHEAP.slice(0, 1), 5000));
  const n = lines.length, g = { drop: 1, before: 5000, purse: 4200, items: CHEAP.slice(0, 1), maybe: [], shop: false };
  see(g); see(g); see({ ...g, items: CHEAP.slice(0, 2) }); go(bar(CHEAP.slice(0, 2), 4200));
  for (let i = 0; i < 40; i++) rec.glance({ ...g, drop: 2, before: 4200, purse: 3000 - i }, null);
  rec.glance({ ...g, drop: 2 }, 'busy'); go(bar(CHEAP.slice(0, 2), 3000));
  assert.deepEqual(lines[0].plan, [...new Set(s.build.sections.flatMap((x) => x.items))]);
  assert.equal(lines[0].epoch, Math.round(new Date(2026, 11, 26, 20, 0, Number(lines[0].t.slice(-2))) / 1000));
  assert.ok(lines.slice(1).every((l) => !l.plan));
  assert.deepEqual(lines[n].glances.map((x) => [x.n || 1, x.did, x.items.length]), [[2, null, 1], [1, CHEAP[1], 2]]);
  assert.equal(lines[n + 1].glances.length, 12); assert.equal(lines[n + 1].moreGlances, 29);
  const looks = lines.map((x, i) => ({ ...x, at: i * 4 })), r = review(looks);
  assert.deepEqual(r.drops.map((d) => d.id), [CHEAP[1], null]);
  const again = replay(looks); assert.equal(again.tooMany, 0);
  assert.equal(replay(looks.map(({ plan, epoch, glances, moreGlances, ...old }) => old)).checked, again.checked, 'an older log');
  // The purchase is on the list in the very look after it, thanks to the glance.
  assert.deepEqual([n, n + 1].map((k) => again.right - replay(looks.slice(0, k)).right), [2, 1]);
});

test('one payment is one purchase, also when a wrong icon shows up in the same look', () => {
  const plain = (cost) => Object.values(DATA.items).filter((i) => i.cost === cost && !i.components.length && !i.active), own = plain(800)[0], real = plain(6400)[0], wrong = plain(1600)[0], second = plain(1600)[1];
  const at = (items, purse) => ({ ...look({ items: items.map((i) => i.name) }), purse });
  const go = () => { const t = makeTracker(DATA, ENGINE); return { t, s: run(t, start(), at([own], 9000), 6).s }; };
  let { t, s } = go();
  s = run(t, s, at([own, wrong, real], 2620), 3).s;
  assert.deepEqual(s.owned, [own.id, real.id], 'the dear one took the whole drop');
  // The same when the item was seen between two looks: the next look sees the same drop once more.
  ({ t, s } = go());
  s = t.glance({ drop: 1, before: 9000, purse: 2600, items: [own.id, real.id], maybe: [], shop: true }, s);
  if (!s) { ({ t, s } = go()); const g = { drop: 1, before: 9000, purse: 2600, items: [own.id, real.id], maybe: [], shop: true }; t.glance(g, s); s = t.glance(g, s); } // not in this build: seen twice
  s = run(t, s.state, at([own, wrong, real], 2620), 3).s;
  assert.deepEqual(s.owned, [own.id, real.id]);
  // Two real purchases at once still count.
  ({ t, s } = go());
  assert.deepEqual(run(t, s, at([own, wrong, second], 5900), 2).s.owned, [own.id, wrong.id, second.id]);
  // And the next payment is free to pay for something else.
  ({ t, s } = go());
  s = run(t, s, at([own, real], 2620), 2).s;
  assert.deepEqual(run(t, s, at([own, real, wrong], 1050), 2).s.owned, [own.id, real.id, wrong.id]);
});

test('a build you picked stays in the next match, but not after a restart', () => {
  const other = look(); for (const [i, p] of other.left.concat(other.right).entries()) if (!p.me) p.hero = Object.keys(DATA.heroes).map(Number).filter((x) => !look().left.concat(look().right).some((q) => q.hero === x))[i];
  const second = (state) => run(state.t, state.s, other, 12).s;
  const go = (first, then) => { const t = makeTracker(DATA, ENGINE), { s } = run(t, first, look(), 6); return second({ t, s: then ? { ...s, ...then } : s }); };
  const plain = go(start()); assert.ok(!plain.byHand);
  assert.equal(go(start(), { byHand: true, build: { ...start().build, id: 99 } }).byHand, true, 'picked while the app was open');
  assert.ok(!go({ ...start(), byHand: true }).byHand, 'picked before the app started');
});
test('dead teammates and dead enemies are counted apart, without yourself', () => {
  const t = makeTracker(DATA, ENGINE), { s } = run(t, start(), look()), r = look(); let out;
  for (const p of [r.left[0], r.left[1], r.left[5], r.right[2]]) { p.hero = null; p.dead = true; } // left[5] is you
  r.left[2].hero = null; // hard to read, but not dead
  out = t.step(r, s); assert.deepEqual([out.lost, out.away, out.dead], [2, 1, true]);
  out = t.step({ ...look(), left: [], right: [], enemy: null }, out.state); assert.deepEqual([out.lost, out.away], [0, 0], 'the top bar is hidden: no old number');
  out = t.step(r, out.state); assert.deepEqual([out.lost, out.away], [2, 1]);
  out = t.step(look(), out.state); assert.deepEqual([out.lost, out.away], [0, 0]);
});
test('your souls in view say you are alive when your portrait cannot be read, also with one item', () => {
  const t = makeTracker(DATA, ENGINE), at = (over) => ({ ...look({ items: ['Extra Charge'] }), purse: 1200, ...over }); let { s } = run(t, start(), at());
  const hide = (r) => { r.left[5] = { hero: null, souls: 8, me: false }; return r; };
  for (let i = 0; i < 6; i++) { const o = t.step(hide(at({ purse: 1200 + i * 90 })), s); s = o.state; assert.equal(o.dead, false); assert.equal(o.alive, true); }
  let o; for (let i = 0; i < 3; i++) { o = t.step(hide(at({ purse: null, items: [item('Mystic Shot')] })), s); s = o.state; } // the souls are gone: you watch a teammate
  assert.equal(o.dead, true); assert.deepEqual(s.owned, [item('Extra Charge')]);
});
test('a damage report with too little damage to kill anybody is not a death', () => {
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), look());
  let o = t.step({ ...look(), damage: { gun: 68, spirit: 0 } }, s); assert.equal(o.dead, false); assert.deepEqual(o.says, []); assert.deepEqual(o.state.problems, {});
  o = t.step({ ...look(), damage: { gun: 249, spirit: 0 } }, o.state); assert.equal(o.dead, true); assert.equal(o.state.problems.gun, true);
});
test('without the top bar a purchase is still seen, as long as your souls and your own items are in view', () => {
  const own = ['Extra Charge', 'Mystic Burst', 'Extra Spirit'], at = (items, purse, top) => ({ ...look({ items }), ...(top ? {} : { left: [], right: [], enemy: null }), purse });
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), at(own, 2000, true), 8); assert.equal(s.owned.length, 3);
  assert.deepEqual(run(t, s, at(['Mystic Shot', 'Extra Health', 'Extra Regen'], null), 6).s.owned, s.owned, 'the bar of somebody else');
  s = run(t, s, at(own, 2000, true)).s;
  s = run(t, s, at([...own, 'Extra Health'], 1200), 2).s; assert.ok(s.owned.includes(item('Extra Health')));
});
test('screens at the end of a match that look like the shop do not take items off your list', () => {
  const own = ['Extra Charge', 'Mystic Burst', 'Extra Spirit'], at = (items, purse, top) => ({ ...look({ items }), ...(top ? {} : { left: [], right: [], enemy: null, shop: true }), purse });
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), at(own, 2000, true), 8); assert.equal(s.owned.length, 3);
  assert.equal(run(t, s, at(['Titanic Magazine'], null), 20).s, s);
  assert.deepEqual(run(t, s, at(own.slice(1), null), 20).s.sold, [item('Extra Charge')], 'your souls can be hidden in the real shop');
});
test('an upgrade that is hard to read now and then does not turn its part into a sale', () => {
  const own = ['Extra Charge', 'Mystic Burst', 'Extra Spirit'], at = (items, purse, top) => ({ ...look({ items }), ...(top ? {} : { left: [], right: [], enemy: null, shop: true }), purse });
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), at(own, 2000, true), 8);
  for (let i = 0; i < 24; i++) s = run(t, s, at(i % 2 ? own.slice(1) : ['Rapid Recharge', ...own.slice(1)], null)).s;
  assert.deepEqual(s.sold, []); s = run(t, s, at(['Rapid Recharge', ...own.slice(1)], null), 6).s;
  assert.deepEqual(s.sold, []); assert.ok(s.owned.includes(item('Rapid Recharge')));
});
test('a sold item leaves the list quickly, also when padlocks passed for empty slots before', () => {
  const own = ['Extra Charge', 'Mystic Burst', 'Extra Spirit', 'Headshot Booster'], at = (items, free, locked) => ({ ...look({ items }), purse: 2000, free, locked });
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), at(own, 8, 0), 6); assert.equal(s.owned.length, 4); // 3 padlocks missed
  s = run(t, s, at(own, 5, 3), 4).s;
  const swap = ['Extra Health', ...own.slice(1)];
  s = run(t, s, at(swap, 6, 2), 6).s; assert.ok(s.owned.includes(item('Extra Charge')), 'a dark icon can pass for an empty slot');
  s = run(t, s, at(swap, 5, 3), 4).s; assert.ok(!s.owned.includes(item('Extra Charge'))); assert.ok(s.owned.includes(item('Extra Health')));
});
test('with twelve items of your list in view a thirteenth is gone at once', () => {
  const t = makeTracker(DATA, ENGINE), ids = Object.values(DATA.items).filter((i) => !i.components?.length && i.tier < 5).slice(0, 13).map((i) => i.id);
  const at = (items) => ({ ...look(), items, purse: 2000, free: 12 - items.length, locked: 0 });
  let { s } = run(t, start(), at(ids.slice(0, 12)), 8); assert.equal(s.owned.length, 12);
  s = ENGINE.buy(s, ids[12], DATA); // tapped, while the first one was sold for it
  s = run(t, s, { ...at(ids.slice(2)), maybe: [ids[1]] }, 1).s; assert.equal(s.owned.length, 13, 'eleven in view say nothing');
  s = run(t, s, at(ids.slice(1)), 1).s; assert.deepEqual(s.sold, [ids[0]]);
});
test('upgrades of what you own are proof of your own bar, also without the top bar and your souls', () => {
  const own = ['Extra Charge', 'Mystic Burst', 'Extra Spirit'], up = ['Rapid Recharge', 'Tankbuster', 'Improved Spirit'], shop = (items) => ({ ...look({ items }), left: [], right: [], enemy: null, shop: true, purse: null });
  const t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), { ...look({ items: own }), purse: 2000 }, 8); assert.equal(s.owned.length, 3);
  s = run(t, s, shop(up), 6).s; assert.deepEqual(new Set(s.owned), new Set(up.map(item))); assert.deepEqual(s.sold, []);
});
test('only looks in which the souls of an enemy were read count for a new level, and each has to support that level', () => {
  const t = makeTracker(DATA, ENGINE), hidden = { ...look(), left: [], right: [], enemy: null }; let { s } = run(t, start(), look());
  const seven = (souls) => look({ souls: { Seven: souls } }), blind = () => { const r = seven(9.8); r.right[5].souls = null; return r; };
  s = run(t, s, seven(9.8), 2).s; s = run(t, s, hidden, 6).s; s = run(t, s, blind(), 6).s; assert.equal(s.enemies[5].fed, 0, 'an old number says nothing new');
  s = run(t, s, seven(9.8), 4).s; assert.equal(s.enemies[5].fed, 1);
  const u = makeTracker(DATA, ENGINE); s = run(u, start(), look()).s; s = run(u, s, seven(9.8), 4).s; s = run(u, s, seven(14), 2).s; assert.equal(s.enemies[5].fed, 1, 'one look of very fed is not enough for very fed');
  s = run(u, s, seven(14), 4).s; assert.equal(s.enemies[5].fed, 2);
});
test('after a death you are down until you are seen back, also while the top bar is hidden', () => {
  const own = ['Extra Charge', 'Mystic Burst', 'Extra Spirit'], hidden = { left: [], right: [], enemy: null }, t = makeTracker(DATA, ENGINE); let { s } = run(t, start(), { ...look({ items: own }), purse: 2000 }, 8);
  const see = (r) => { const o = t.step(r, s); s = o.state; return o.down; };
  assert.equal(see({ ...look({ items: own }), ...hidden, purse: 2000 }), false); assert.equal(see({ ...look({ items: own }), purse: 2000, damage: { gun: 500, spirit: 100 } }), true);
  assert.equal(see({ ...look(), ...hidden, purse: null }), true); assert.equal(see({ ...look({ items: own }), ...hidden, shop: true, purse: 2000 }), true, 'the shop opens while you are dead');
  assert.equal(see({ ...look({ items: own }), ...hidden, purse: 2000 }), false, 'your own souls and items on the screen of the game');
  assert.equal(see({ ...look({ items: own }), purse: 2000 }), false);
  // Back in the match, but the top bar stays hidden: three clear looks are enough, also when your souls cannot be read now and then.
  const clear = { ...look({ items: own }), ...hidden, purse: 2000 }; for (let i = 0; i < 4; i++) see({ ...look({ items: own }), purse: 2000 });
  assert.equal(see({ ...look({ items: own }), purse: 2000, damage: { gun: 100, spirit: 700 } }), true); assert.equal(see({ ...clear, purse: null }), true);
  see(clear); see({ ...clear, purse: null }); see(clear); see(clear); assert.equal(see({ ...clear, purse: null }), false);
});
test('one low number while the others cannot be read is not a new match', () => {
  const t = makeTracker(DATA, ENGINE), at = (souls, known = 12) => { const r = look({ items: ['Extra Charge'], all: souls }); r.left.concat(r.right).forEach((p, i) => { if (i >= known) p.souls = null; }); return r; };
  let { s } = run(t, start(), at(10), 8); assert.deepEqual(s.owned, [item('Extra Charge')]);
  let o = run(t, s, at(4, 1), 5); assert.ok(!o.says.includes('New match'), o.says.join()); assert.deepEqual(o.s.owned, [item('Extra Charge')]);
  o = run(t, o.s, at(0.6, 9), 3); assert.ok(o.says.includes('New match'), 'nearly everybody is back to a small number');
});
test('a damage report that grows while it stays on screen is one death, also when your portrait can be read', () => {
  const t = makeTracker(DATA, ENGINE), hit = (gun) => ({ ...look(), damage: { gun, spirit: 200 }, by: [[hero('Seven'), gun + 200]] });
  let { s } = run(t, start(), look(), 6); s = run(t, s, hit(800), 3).s;
  let o = run(t, s, hit(1100), 1); assert.deepEqual(o.says, []);
  s = run(t, o.s, look(), 3).s; // back in the match: the next report is another death
  o = run(t, s, hit(600), 1); assert.ok(o.says.some((x) => x.startsWith('Seven did most of the damage')), o.says.join()); assert.ok(o.says.some((x) => x.startsWith('You died')));
});
test('an enemy just under the limit stays strong, and one who really dropped back does not', () => {
  const t = makeTracker(DATA, ENGINE), at = (seven) => { const r = look({ all: 19 }); r.right[5].souls = seven; return r; }; // the average moves with him
  let s = run(t, run(t, start(), at(19)).s, at(23), 6).s; assert.equal(s.enemies[5].fed, 1);
  let o = run(t, s, at(21.1), 8); assert.equal(o.s.enemies[5].fed, 1, '1.10 times the average'); // he went up at 1.15
  o = run(t, o.s, at(23), 8); assert.deepEqual(o.says, [], 'nothing new to say');
  assert.equal(run(t, o.s, at(20), 8).s.enemies[5].fed, 0);
});
test('started again during a match: one low number does not clear your items', () => {
  const s = ENGINE.buy(run(makeTracker(DATA, ENGINE), start(), look({ items: ['Extra Charge'], all: 10 }), 6).s, item('Extra Charge'), DATA);
  const after = (left) => { const x = look({ items: ['Extra Charge'], all: 0.6 }); x.left.concat(x.right).slice(left).forEach((p) => { p.souls = null; }); return run(makeTracker(DATA, ENGINE), s, x, 3); };
  assert.ok(!after(1).says.includes('New match')); assert.deepEqual(after(1).s.owned, [item('Extra Charge')]);
  assert.ok(after(12).says.includes('New match'), 'everybody is low: the list is from an old match');
});
