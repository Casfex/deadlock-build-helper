import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../js/engine.js');

// ---------- fixture ----------
const item = (id, name, cost, components = [], extra = {}) => ({
  id, name, cost, tier: { 800: 1, 1600: 2, 3200: 3, 6400: 4, 9999: 5 }[cost], slot: 'spirit', image: '', active: false, desc: '', components, ...extra,
});
const data = {
  items: Object.fromEntries([
    item(1, 'Extra Charge', 800), item(2, 'Extra Spirit', 800), item(3, 'Improved Spirit', 1600, [2]),
    item(4, 'Swift Striker', 1600), item(5, 'Boundless Spirit', 6400, [3]),
    item(10, 'Bullet Vest', 1600), item(11, 'Spirit Vest', 1600), item(12, 'Healbane', 1600),
    item(20, 'Long Duration', 3200), item(21, 'Toxic Bullets', 3200), item(22, 'Rapid Recharge', 3200, [1]),
    item(30, 'Metal Skin', 3200), item(31, 'Spirit Ward', 3200),
    item(40, 'Spiritual Overflow', 6400), item(41, 'Mystic Infuser', 6400), item(42, 'Ricochet', 6400),
    item(50, 'Plated Armor', 6400, [10]), item(51, 'Spellbreaker', 6400),
    item(60, 'Long Range', 800), item(61, 'High-Velocity Rounds', 800), item(62, 'Sharpshooter', 3200, [60, 61]),
    item(90, 'Shrink Ray', 9999), item(91, 'Infinite Rounds', 9999),
  ].map((i) => [i.id, i])),
  heroes: { 1: { id: 1, name: 'Haze' }, 2: { id: 2, name: 'Seven' }, 3: { id: 3, name: 'Mixer' }, 4: { id: 4, name: 'Healer' }, 5: { id: 5, name: 'Dodger' } },
};
const knowledge = {
  heroes: {
    1: { damage: 'gun', traits: [] }, 2: { damage: 'spirit', traits: [] }, 3: { damage: 'mixed', traits: [] },
    4: { damage: 'spirit', traits: ['healing'] }, 5: { damage: 'gun', traits: ['mobile'] },
  },
  threats: {
    gun: { label: 'Gun damage', items: [30, 50, 10], why: { 10: 'Gives bullet resist', 30: 'Blocks bullets for a moment' } },
    spirit: { label: 'Spirit damage', items: [51, 31, 11], why: {} },
    healing: { label: 'Healing', items: [21, 12], why: {} },
    cc: { label: 'Stuns', items: [], why: {} }, burst: { label: 'Burst', items: [], why: {} },
    mobile: { label: 'Mobility', items: [999], why: {} }, tank: { label: 'Tanks', items: [], why: {} },
  },
};
const sec = (name, phase, role, items, extra = {}) => ({ name, note: '', phase, role, max: null, min: 0, ordered: false, items, ...extra });
const build = () => ({
  id: 7, name: 'Test', heroId: 1, source: 'builtin', sections: [
    sec('Early', 'early', 'core', [1, 3, 2, 4], { note: 'not l-r, extra spirit is the default' }),
    sec('Early counters', 'early', 'counter', [10, 11, 12]),
    sec('Mid', 'mid', 'core', [20, 21, 22], { ordered: true }),
    sec('Mid counters', 'mid', 'counter', [30, 31], { max: 1 }),
    sec('Late', 'late', 'core', [42, 41, 40, 5], { note: 'not l - r overflow is the default buy tho then infuser' }),
    sec('Late counters', 'late', 'counter', [50, 51], { min: 1 }),
  ],
});
const freeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
const st = (extra = {}) => freeze({ ...E.newState(build()), ...extra });
const rec = (s) => E.recommend(s, data, knowledge);
const buyAll = (s, ...itemIds) => itemIds.reduce((x, id) => E.buy(x, id, data), s);
const foe = (heroId, fed = 0, lane = false) => ({ heroId, fed, lane });

// ---------- state ----------
test('buy uses up components, pays the difference, and undo gives them back', () => {
  let s = buyAll(st(), 1, 2);
  assert.equal(rec({ ...s, skipped: [4, 1] }).next.pay, 800);
  s = E.buy(s, 3, data);
  assert.deepEqual(s.owned, [1, 3]);
  assert.deepEqual(E.undoBuy(freeze(s), 3).owned, [1, 2]);
  assert.deepEqual(E.undoBuy(E.undoBuy(s, 3), 2).owned, [1]);
});

test('components of components count, and each owned copy only once', () => {
  const s = buyAll(st(), 2, 5);
  assert.deepEqual(s.owned, [5]);
  assert.deepEqual(E.undoBuy(s, 5).owned, [2]);
  const twice = { ...data, items: { ...data.items, 70: item(70, 'Double', 3200, [2, 2]) } };
  const b = { ...build(), sections: [sec('A', 'early', 'core', [70])] };
  assert.equal(E.recommend({ ...E.newState(b), owned: [2] }, twice, knowledge).next.pay, 2400);
});

test('an item with two components uses both', () => {
  const b = { ...build(), sections: [sec('A', 'early', 'core', [62])] };
  const s = buyAll(E.newState(b), 60, 61);
  assert.equal(rec(s).next.pay, 1600);
  assert.equal(rec(E.sell(s, 60)).next.pay, 2400);
  const done = E.buy(s, 62, data);
  assert.deepEqual(done.owned, [62]);
  assert.deepEqual(E.undoBuy(done, 62).owned, [60, 61]);
});

test('sell, skip and odd calls', () => {
  let s = E.sell(buyAll(st(), 1), 1);
  assert.deepEqual([s.owned, s.sold], [[], [1]]);
  assert.deepEqual(E.sell(s, 1).sold, [1]);
  s = E.skip(E.skip(s, 2), 2);
  assert.deepEqual(s.skipped, [2]);
  assert.deepEqual(E.buy(s, 2, data).skipped, []);
  assert.deepEqual(buyAll(s, 4, 4, 12345).owned, [4]);
  assert.deepEqual(E.undoBuy(s, 42).owned, []);
  assert.notEqual(rec(st({ sold: [2] })).next.itemId, 2);
});

// ---------- rule 1 ----------
test('rule 1: phase follows total bought, manual wins', () => {
  assert.equal(E.phaseOf(st(), data), 'early');
  assert.equal(E.phaseOf(st({ owned: [20, 4], sold: [1] }), data), 'early'); // 5600
  assert.equal(E.phaseOf(st({ owned: [20], sold: [21] }), data), 'mid');
  assert.equal(E.phaseOf(st({ owned: [40, 41, 20] }), data), 'mid');
  assert.equal(E.phaseOf(st({ owned: [40, 41, 42] }), data), 'late');
  assert.equal(E.phaseOf(st({ owned: [40, 41, 42], phase: 'early' }), data), 'early');
});

test('tier 5 items never count for the phase and are never advised', () => {
  assert.equal(E.phaseOf(st({ owned: [90, 91] }), data), 'early');
  const b = { ...build(), sections: [sec('A', 'early', 'core', [90, 1]), sec('B', 'early', 'counter', [91])] };
  const k = structuredClone(knowledge);
  k.threats.gun.items = [91];
  const r = E.recommend({ ...E.newState(b), problems: { gun: true } }, data, k);
  assert.equal(r.next.itemId, 1);
  assert.deepEqual(r.alternatives, []);
});

// ---------- rule 2 ----------
test('rule 2: default first, then upgrades of owned items, then build order', () => {
  let s = st();
  const order = [];
  for (let i = 0; i < 4; i++) { const n = rec(s).next; order.push(n.itemId); s = E.buy(s, n.itemId, data); }
  assert.deepEqual(order, [2, 3, 1, 4]);
  const late = st({ phase: 'late' });
  assert.equal(rec(late).next.itemId, 40);
  assert.equal(rec(E.buy(late, 40, data)).next.itemId, 41);
});

test('rule 2: ordered sections go left to right, even past a cheaper upgrade', () => {
  assert.equal(rec(st({ phase: 'mid', owned: [1] })).next.itemId, 20);
  assert.equal(rec(st({ phase: 'mid', owned: [1, 20] })).next.itemId, 21);
});

test('rule 2: moves on when a phase is done, goes back only when later phases are done', () => {
  assert.equal(rec(st({ phase: 'early', owned: [1, 3, 4] })).next.section, 'Mid');
  assert.equal(rec(st({ phase: 'mid' })).next.section, 'Mid');
  const r = rec(st({ phase: 'late', owned: [40, 41, 42, 5, 50] }));
  assert.equal(r.next.section, 'Mid');
  assert.match(r.next.reason, /left/);
});

test('rule 2: a component is not advised once its upgrade is owned, not as a counter either', () => {
  for (const owned of [[3], [5]]) {
    const r = rec(st({ owned, phase: 'early' }));
    [r.next, ...r.alternatives].forEach((p) => assert.ok(![2, ...(owned[0] === 5 ? [3] : [])].includes(p.itemId)));
  }
  const r = rec(st({ owned: [50], phase: 'early', problems: { gun: true } }));
  [r.next, ...r.alternatives].forEach((p) => assert.notEqual(p.itemId, 10));
});

test('rule 2: a "pick one" core section is finished after one', () => {
  const b = { ...build(), sections: [sec('One', 'early', 'core', [1, 4], { max: 1 }), sec('Two', 'early', 'core', [2])] };
  assert.equal(rec({ ...E.newState(b), owned: [4] }).next.itemId, 2);
});

test('all skipped or all bought gives no next item', () => {
  const all = build().sections.flatMap((x) => x.items);
  for (const s of [st({ skipped: all, problems: { gun: true } }), st({ owned: all })]) {
    assert.equal(rec(s).next, null);
    assert.deepEqual(rec(s).alternatives, []);
  }
});

// ---------- rule 3 ----------
test('rule 3: scores grow with fed level, lane counts early, mixed is half', () => {
  const score = (e, extra, key = 'gun') => E.threatScores(st({ enemies: [e], ...extra }), knowledge, data)[key];
  assert.ok(score(foe(1, 0)) < score(foe(1, 1)) && score(foe(1, 1)) < score(foe(1, 2)));
  assert.ok(score(foe(1, 1, true)) > score(foe(1, 1)));
  assert.equal(score(foe(1, 1, true), { phase: 'mid' }), score(foe(1, 1)));
  assert.equal(score(foe(3, 1)), score(foe(1, 1)) / 2);
  assert.equal(score(foe(3, 1)), score(foe(3, 1), {}, 'spirit'));
  assert.ok(score(foe(4, 1), {}, 'healing') > 0);
  assert.deepEqual(Object.keys(E.threatScores(st(), knowledge)), ['gun', 'spirit', 'healing', 'cc', 'burst', 'mobile', 'tank']);
});

test('rule 3: six normal enemies never trigger, a problem button always does', () => {
  const six = Array.from({ length: 6 }, () => foe(1, 0, true));
  assert.equal(rec(st({ enemies: six })).next.kind, 'core');
  assert.ok(rec(st({ enemies: six })).alternatives.every((p) => p.kind === 'core'));
  const next = rec(st({ problems: { gun: true } })).next;
  assert.deepEqual([next.itemId, next.kind, next.threat], [10, 'counter', 'gun']);
  assert.equal(rec(st({ enemies: [foe(3, 1)] })).next.kind, 'counter');
});

test('the same hero twice adds up', () => {
  const gun = (enemies) => E.threatScores(st({ enemies }), knowledge, data).gun;
  assert.equal(gun([foe(1, 1), foe(1, 1)]), 2 * gun([foe(1, 1)]));
});

// ---------- rule 4 ----------
test('rule 4: best counter of the current phase, else an earlier one, never a later one or outside the build', () => {
  const p = { problems: { gun: true } };
  assert.equal(rec(st({ ...p, phase: 'early' })).next.itemId, 10);
  assert.equal(rec(st({ ...p, phase: 'mid' })).next.itemId, 30);
  assert.equal(rec(st({ ...p, phase: 'mid', skipped: [30] })).next.itemId, 10);
  assert.equal(rec(st({ problems: { mobile: true } })).next.kind, 'core');
});

test('rule 4: a core item can be the counter', () => {
  const next = rec(st({ phase: 'mid', problems: { healing: true } })).next;
  assert.deepEqual([next.itemId, next.kind, next.section], [21, 'counter', 'Mid']);
});

test('rule 4: section max is respected', () => {
  const s = st({ phase: 'mid', owned: [30], problems: { spirit: true } });
  assert.equal(rec(s).next.itemId, 11);
  assert.equal(rec(E.sell(s, 30)).next.itemId, 31);
});

test('rule 4: covered by an owned counter or its upgrade; a very fed enemy asks for one higher tier item', () => {
  const strong = st({ phase: 'mid', enemies: [foe(1, 1)], owned: [10, 20] });
  assert.equal(rec(strong).next.kind, 'core');
  assert.equal(rec(strong).threats.find((t) => t.key === 'gun').covered, true);
  assert.equal(rec(st({ enemies: [foe(1, 1)], owned: [50] })).threats[0].covered, true);
  const very = { phase: 'late', enemies: [foe(1, 2)] };
  assert.equal(rec(st({ ...very, owned: [10, 20] })).next.itemId, 50);
  assert.equal(rec(st({ ...very, owned: [10, 30, 20] })).next.kind, 'core');
});

test('rule 4: no counter spam', () => {
  // Two strong enemies: counter, core, counter.
  let s = buyAll(st({ enemies: [foe(1, 1), foe(2, 1)] }), 10);
  let r = rec(s);
  assert.equal(r.next.kind, 'core');
  assert.equal(r.alternatives[0].itemId, 11);
  s = E.buy(s, r.next.itemId, data);
  assert.equal(rec(s).next.itemId, 11);
  // A problem button or a very fed enemy without any answer may follow at once.
  assert.equal(rec(buyAll(st({ enemies: [foe(1, 1)], problems: { spirit: true } }), 10)).next.kind, 'counter');
  assert.equal(rec(buyAll(st({ enemies: [foe(1, 2), foe(2, 2)] }), 10)).next.itemId, 11);
  // A very fed enemy that is already answered on one side may not.
  assert.equal(rec(buyAll(st({ enemies: [foe(4, 2)] }), 11)).next.kind, 'core');
});

// ---------- rule 5 ----------
test('rule 5: a late section with a minimum is offered after two late core items', () => {
  const one = buyAll(st({ phase: 'late' }), 40);
  assert.equal(rec(one).next.kind, 'core');
  const two = E.buy(one, 41, data);
  assert.deepEqual([rec(two).next.itemId, rec(two).next.threat], [50, null]);
  assert.equal(rec({ ...two, enemies: [foe(2)] }).next.itemId, 51);
  assert.equal(rec(E.buy(two, 51, data)).next.kind, 'core');
  assert.equal(rec({ ...two, skipped: [50, 51] }).next.kind, 'core');
});

// ---------- rule 6 ----------
test('rule 6: reasons are one short sentence and name their cause', () => {
  assert.match(rec(st({ enemies: [foe(1, 2)] })).next.reason, /^Haze is very fed .*gives bullet resist\.$/);
  assert.match(rec(st({ problems: { gun: true } })).next.reason, /^You are struggling with gun damage/);
  assert.match(rec(st()).next.reason, /default/);
  const b = { ...build(), sections: [sec('x'.repeat(400), 'early', 'core', [1])] };
  assert.ok(rec(E.newState(b)).next.reason.length <= 110);
});

test('alternatives: at most three, no repeats, core offered next to a counter', () => {
  const r = rec(st({ problems: { gun: true, spirit: true, healing: true } }));
  const all = [r.next, ...r.alternatives].map((p) => p.itemId);
  assert.equal(r.alternatives.length, 3);
  assert.equal(new Set(all).size, 4);
  assert.ok(r.alternatives.some((p) => p.kind === 'core'));
});

test('broken or old saved state does not throw', () => {
  const states = [null, undefined, {}, { build: null }, { build: { sections: 'x' } }, { build: build() },
    { build: { sections: [null, {}, { items: [1, null, 'a', 777], phase: 'x', role: 3 }] }, owned: 'no', enemies: [null, {}, { heroId: 999, fed: 'x' }], problems: { gun: 'yes', bogus: true }, phase: 'later', history: [null, {}] },
    { build: build(), owned: [888], sold: null, skipped: {}, problems: null }];
  for (const s of states) {
    const r = rec(s);
    assert.ok(['early', 'mid', 'late'].includes(r.phase));
    E.undoBuy(E.sell(E.skip(E.buy(s, 1, data), 2), 9), 1);
    E.threatScores(s, knowledge);
  }
  assert.equal(E.recommend({ build: build() }, data, null).next.itemId, 2);
  assert.equal(rec({ build: build(), owned: [3] }).next.itemId, 1);
  assert.deepEqual(E.undoBuy({ build: build(), owned: [3] }, 3).owned, []);
});

// ---------- fix round ----------
test('phase boundaries are exact', () => {
  const d = { ...data, items: { ...data.items, 80: item(80, 'Almost', 6399), 81: item(81, 'Nearly', 19199), 82: item(82, 'One', 1) } };
  assert.equal(E.phaseOf(st({ owned: [80] }), d), 'early');
  assert.equal(E.phaseOf(st({ owned: [80, 82] }), d), 'mid');
  assert.equal(E.phaseOf(st({ owned: [81] }), d), 'mid');
  assert.equal(E.phaseOf(st({ owned: [81, 82] }), d), 'late');
});

test('of two triggered threats the higher score comes first', () => {
  assert.equal(rec(st({ enemies: [foe(1, 1), foe(2, 2)] })).next.threat, 'spirit');
  assert.equal(rec(st({ enemies: [foe(1, 2), foe(2, 1)] })).next.threat, 'gun');
  assert.deepEqual(rec(st({ enemies: [foe(1, 1), foe(2, 2)] })).threats.map((t) => t.key), ['spirit', 'gun']);
});

test('a second counter must be of a higher tier', () => {
  const b = { ...build(), sections: [sec('Core', 'mid', 'core', [20]), sec('Counters', 'mid', 'counter', [30, 31, 10])] };
  const k = structuredClone(knowledge);
  k.threats.gun.items = [30, 31, 10];
  const next = (owned) => E.recommend({ ...E.newState(b), phase: 'mid', owned, enemies: [foe(1, 2)], history: [{ itemId: 1 }] }, data, k).next;
  assert.equal(next([10]).itemId, 30);
  assert.equal(next([31]).itemId, 20);
});

test('fix 1: a covered threat still decides the late minimum', () => {
  const s = st({ phase: 'late', owned: [11, 31, 40, 41] });
  assert.equal(rec({ ...s, enemies: [foe(2, 2)] }).next.itemId, 51);
});

test('fix 3: the reason for changing phase is true', () => {
  const only = (...sections) => ({ ...E.newState({ ...build(), sections }), phase: 'mid' });
  const early = sec('Early', 'early', 'core', [1]);
  const mid = sec('Mid', 'mid', 'core', [20]);
  const late = sec('Late', 'late', 'core', [42]);
  const why = (s) => rec(s).next.reason;
  assert.match(why({ ...only(early, mid), owned: [20] }), /^Your later core items are done/);
  assert.match(why({ ...only(early, mid), skipped: [20] }), /^You skipped the rest of the later core items/);
  assert.match(why(only(early)), /^This build has no later core items/);
  assert.match(why({ ...only(mid, late), owned: [20] }), /^Your mid core items are done/);
  assert.match(why({ ...only(mid, late), skipped: [20] }), /^You skipped the rest of the mid core items/);
  assert.match(why(only(late)), /^This build has no mid core items/);
});

test('fix 4: a problem button asks once for a higher tier counter', () => {
  const s = st({ phase: 'late', owned: [10, 20], problems: { gun: true } });
  const { next } = rec(s);
  assert.deepEqual([next.itemId, next.kind], [50, 'counter']);
  assert.match(next.reason, /^You are struggling with gun damage/);
  assert.equal(rec({ ...s, owned: [10, 30, 20] }).next.kind, 'core');
  assert.equal(rec({ ...s, phase: 'early' }).next.kind, 'core');
});

test('fix 5: slots, and what to sell when they are full', () => {
  const extra = Array.from({ length: 12 }, (_, i) => item(100 + i, `Filler ${i}`, 3200));
  const d = { ...data, items: { ...data.items, ...Object.fromEntries(extra.map((i) => [i.id, i])) } };
  const b = { ...build(), sections: [sec('A', 'late', 'core', [42, 5])] };
  const slots = (owned, more = {}) => E.recommend({ ...E.newState(b), phase: 'late', owned, ...more }, d, knowledge).slots;
  const fill = (n) => extra.slice(0, n).map((i) => i.id);
  assert.deepEqual(slots(fill(10)), { used: 10, max: 12, sell: null });
  assert.deepEqual(slots([4, ...fill(10)]), { used: 11, max: 12, sell: null });
  assert.deepEqual(slots([4, ...fill(11)]), { used: 12, max: 12, sell: 4 });
  // Extra Spirit is a part of Boundless Spirit, so it stays, unless that one is skipped.
  assert.equal(slots([2, 4, ...fill(10)], { skipped: [5] }).sell, 2);
  // next uses up an owned component, so no slot is needed
  assert.equal(slots([2, ...fill(11)]).sell, null);
  const both = { ...b, sections: [sec('A', 'late', 'core', [42, 5], { ordered: true })] };
  assert.equal(slots([2, 4, ...fill(10)], { build: both }).sell, 4);
  // an item that answers a triggered threat stays
  assert.equal(slots([10, 30, ...fill(10)], { problems: { gun: true } }).sell, 100);
  assert.equal(slots([10, ...fill(11)]).sell, 10);
  // nothing left to buy: nothing to sell
  assert.equal(slots([42, 5, ...fill(10)]).sell, null);
});

const crowded = (cost) => {
  const extra = Array.from({ length: 12 }, (_, i) => item(100 + i, `Filler ${i}`, cost));
  return { d: { ...data, items: { ...data.items, ...Object.fromEntries(extra.map((i) => [i.id, i])) } }, fill: (n) => extra.slice(0, n).map((i) => i.id) };
};

test('full slots: a downgrade or equal swap is passed over for a valid later pick', () => {
  const { d, fill } = crowded(3200);
  const b = { ...build(), sections: [sec('A', 'late', 'core', [4, 20, 42], { ordered: true })] };
  const r = E.recommend({ ...E.newState(b), phase: 'late', owned: fill(12) }, d, knowledge);
  assert.deepEqual([r.next.itemId, r.slots.sell, r.alternatives], [42, 100, []]);
  const room = E.recommend({ ...E.newState(b), phase: 'late', owned: fill(11) }, d, knowledge);
  assert.equal(room.next.itemId, 4);
  const back = { ...b, sections: [sec('Late', 'late', 'core', [4]), sec('Mid', 'mid', 'core', [42])] };
  assert.match(E.recommend({ ...E.newState(back), phase: 'late', owned: fill(12) }, d, knowledge).next.reason, /not worth a slot/);
});

test('full slots: an upgrade of an owned item needs no slot', () => {
  const { d, fill } = crowded(6400);
  const b = { ...build(), sections: [sec('A', 'late', 'core', [42, 22], { ordered: true })] };
  const r = E.recommend({ ...E.newState(b), phase: 'late', owned: [1, ...fill(11)] }, d, knowledge);
  assert.deepEqual([r.next.itemId, r.slots.sell], [22, null]);
});

test('full slots: no next item when nothing is worth a swap', () => {
  const { d, fill } = crowded(6400);
  const b = { ...build(), sections: [sec('A', 'late', 'core', [42, 20]), sec('C', 'late', 'counter', [51], { min: 1 })] };
  const r = E.recommend({ ...E.newState(b), phase: 'late', owned: fill(12) }, d, knowledge);
  assert.deepEqual([r.next, r.alternatives, r.slots], [null, [], { used: 12, max: 12, sell: null }]);
});

test('full slots: an equal swap is fine against a problem or a very fed enemy only', () => {
  const { d, fill } = crowded(6400);
  const b = { ...build(), sections: [sec('C', 'late', 'counter', [51, 31])] };
  const run = (more) => E.recommend({ ...E.newState(b), phase: 'late', owned: fill(12), ...more }, d, knowledge);
  for (const more of [{ problems: { spirit: true } }, { enemies: [foe(2, 2)] }]) {
    assert.deepEqual([run(more).next.itemId, run(more).slots.sell, run(more).alternatives], [51, 100, []]);
  }
  assert.equal(run({ enemies: [foe(2, 1)] }).next, null);
});

test('fix 6: a second counter says what it does', () => {
  const { reason } = rec(st({ phase: 'mid', owned: [10, 20], enemies: [foe(1, 2)] })).next;
  assert.match(reason, /blocks bullets for a moment/);
  assert.doesNotMatch(reason, /stronger/);
});

test('fix 7: undoing the buy of a skipped item restores the skip', () => {
  const s = E.buy(st({ skipped: [2, 4] }), 2, data);
  assert.deepEqual(s.skipped, [4]);
  assert.deepEqual([...E.undoBuy(s, 2).skipped].sort(), [2, 4]);
  assert.deepEqual(E.undoBuy(E.buy(st(), 2, data), 2).skipped, []);
});

test('fix 8: at most two counters in a row, then one core item', () => {
  let s = st({ phase: 'mid', problems: { gun: true, spirit: true, healing: true } });
  const kinds = [];
  for (let i = 0; i < 4; i++) { const { next } = rec(s); kinds.push(next.kind); s = E.buy(s, next.itemId, data); }
  assert.deepEqual(kinds, ['counter', 'counter', 'core', 'counter']);
});

// ---------- normalizeBuild ----------
const cat = (name, items, description = '', optional = null) => ({ name, description, optional, mods: items.map((ability_id) => ({ ability_id })) });
const norm = (cats, extra = {}) => E.normalizeBuild([{ hero_build: { hero_build_id: 5, hero_id: 1, name: 'N', details: { mod_categories: cats }, ...extra } }], data);

test('normalizeBuild: names, phases, duplicates, unknown and tier 5 items, empty sections', () => {
  const b = norm([
    cat('#Citadel_HeroBuilds_EarlyGame', [1, 1, 777, 90, 2]), cat('', [40, 41]), cat('Stuff', [20]), cat('Empty', [777, 90]), cat('DO NOT BUY', [4]),
  ]);
  assert.deepEqual([b.id, b.heroId, b.name, b.source], [5, 1, 'N', 'online']);
  assert.deepEqual(b.sections.map((s) => [s.name, s.phase, s.items]), [['Early Game', 'early', [1, 2]], ['Late core items', 'late', [40, 41]], ['Stuff', 'mid', [20]]]);
});

test('normalizeBuild: order notes', () => {
  const ordered = (note, name = 'Mid') => norm([cat(name, [20, 21], note)]).sections[0].ordered;
  for (const n of ['L-R', 'l-r prio', 'L > R', 'L->R', 'L --> R', 'Left -> Right (order matters)', 'buy left to right', 'in order!']) assert.equal(ordered(n), true, n);
  for (const n of ['', 'not L - R', 'not l-r please', "don't go L-R", '*NOT* a Strict L-R', 'No order', 'any order', 'no fixed order', 'not in order', 'Flexible buy order']) assert.equal(ordered(n), false, n);
  assert.equal(ordered('', 'Mid Game (L>R)'), true);
});

test('normalizeBuild: limits', () => {
  const lim = (note) => { const s = norm([cat('Counters', [10, 11, 12], note, true), cat('Core', [1])]).sections[0]; return [s.max, s.min]; };
  const cases = { 'get 1': [1, 0], 'pick one': [1, 0], 'at least 1': [null, 1], 'u have to get atleast 1': [null, 1], 'Pick 2-3, no fixed order': [3, 0], 'Usually buy 1 or 2': [2, 0], 'Usually one of': [1, 0], 'In most games you want to buy one of these': [1, 0], 'sometimes i skip some mid game to rush one of these': [null, 0], 'Pick 1 of Vest/Healbane and 1 of the others': [2, 0], 'Get 4.8k green spike': [null, 0], 'buy a 1.6k': [null, 0], 'buy 1600 first': [null, 0], 'Get your 1st green': [null, 0] };
  for (const [note, want] of Object.entries(cases)) assert.deepEqual(lim(note), want, note);
});

test('normalizeBuild: how many and until when, as authors write it', () => {
  const s = (name, note = '', n = 3) => { const x = norm([cat(name, [10, 11, 12].slice(0, n), note, true), cat('Core', [1])]).sections[0]; return [x.min, x.max, x.until || 0]; };
  assert.deepEqual(s('get 1 if sub 18 mins'), [0, 1, 18]);
  assert.deepEqual(s('Mid options/greens (always 1)'), [1, null, 0]);
  assert.deepEqual(s('Early OPTIONS (always 1 or 2 for green spike)'), [1, 2, 0]);
  assert.deepEqual(s('Late', 'You will need 1-2 items from this section almost every game.'), [1, 2, 0]);
  assert.deepEqual(s('Utility', 'You should always get at least one of these items'), [1, null, 0]);
  assert.deepEqual(s('Damage cut', 'Pick one or both', 2), [0, 2, 0]);
  assert.deepEqual(s('1 of 2', '', 2), [0, 1, 0]);
  assert.deepEqual(s('Extras', 'Buy before 10:00'), [0, null, 10]);
  assert.deepEqual(s('Extras', 'Always 4.8k green'), [0, null, 0]);
  const phase = (name) => norm([cat(name, [20, 21], '')]).sections[0].phase;
  assert.deepEqual(['Set (0-9 min)', 'Set (9-20 min)', 'Set 20 - 30 min', 'Set (30+ min)', 'After 20:00'].map(phase), ['early', 'mid', 'late', 'late', 'late']);
});

test('normalizeBuild: roles, and always some core', () => {
  const b = norm([cat('Early', [1]), cat('Anti-Gun', [10], '', true), cat('Late Options', [40], '', true), cat('Mid', [20], 'get these if they are fed'), cat('Core', [21])]);
  assert.deepEqual(b.sections.map((s) => s.role), ['core', 'counter', 'situational', 'counter', 'core']);
  assert.deepEqual(norm([cat('Early', [1], '', true), cat('Late Options', [40], '', true)]).sections.map((s) => s.role), ['core', 'situational']);
  assert.equal(norm([cat('Counters', [10], '', true)]).sections[0].role, 'core');
});

test('normalizeBuild: odd input never throws; an unknown hero still works', () => {
  for (const x of [null, undefined, [], {}, 'x', 5, [null], [{ hero_build: null }], [{ hero_build: { details: { mod_categories: [null, 1, {}, { mods: 'x' }, { mods: [null, {}, 'a'] }] } } }]]) {
    assert.deepEqual(E.normalizeBuild(x, data).sections, []);
  }
  const b = norm([cat('Early', [1, 2])], { hero_id: 4242, name: '<b>\u202ehi</b>' });
  assert.equal(b.heroId, 4242);
  assert.equal(b.name, '<b> hi</b>');
  assert.equal(rec({ ...E.newState(b), enemies: [foe(4242, 2)] }).next.itemId, 1);
});

// ---------- real data ----------
const at = (p) => new URL(p, import.meta.url);
const real = existsSync(at('../data/game-data.js')) ? require('../data/game-data.js') : null;
const realKnowledge = existsSync(at('../data/knowledge.js')) ? require('../data/knowledge.js') : knowledge;

// Follows the advice until there is none left and checks every pick on the way.
function playThrough(b, extra) {
  let s = { ...E.newState(b), ...extra };
  const inBuild = new Set(b.sections.flatMap((x) => x.items));
  for (let i = 0; ; i++) {
    assert.ok(i <= inBuild.size, 'advice must end');
    const r = E.recommend(s, real, realKnowledge);
    const passed = [...s.owned, ...s.sold];
    for (const p of [r.next, ...r.alternatives].filter(Boolean)) {
      assert.ok(inBuild.has(p.itemId) && real.items[p.itemId].tier < 5 && !passed.includes(p.itemId));
      assert.ok(p.reason.length > 10 && p.reason.length <= 110 && !/undefined|NaN|null/.test(p.reason), p.reason);
      assert.ok(p.pay >= 0 && p.pay <= real.items[p.itemId].cost);
    }
    const upgrades = (id) => real.items[id].components.some((c) => s.owned.includes(c) || real.items[c].components.some((d) => s.owned.includes(d)));
    if (!r.next) { assert.equal(r.slots.sell, null); return i; }
    if (r.slots.used >= r.slots.max && !upgrades(r.next.itemId)) {
      assert.ok(real.items[r.slots.sell].cost <= real.items[r.next.itemId].cost, 'never a downgrade');
      s = E.sell(s, r.slots.sell);
    }
    s = E.buy(s, r.next.itemId, real);
  }
}
const scenarios = [{}, { enemies: [foe(13, 2, true), foe(4, 1), foe(18, 2), foe(6), foe(3, 1), foe(3, 1)], problems: { burst: true, healing: true } }];

test('real data: the builtin build plays to the end', { skip: !real }, () => {
  scenarios.forEach((x) => assert.ok(playThrough(real.defaultBuild, x) >= 15));
  const first = E.recommend(E.newState(real.defaultBuild), real, realKnowledge).next;
  assert.equal(real.items[first.itemId].name, 'Extra Spirit');
});

test('real data: tier 5 items and two components', { skip: !real }, () => {
  const t5 = Object.values(real.items).filter((i) => i.tier === 5).map((i) => i.id);
  assert.ok(t5.length > 0);
  assert.equal(E.phaseOf({ ...E.newState(real.defaultBuild), owned: t5 }, real), 'early');
  assert.deepEqual(E.normalizeBuild({ details: { mod_categories: [cat('Early', t5)] } }, real).sections, []);
  for (const name of ['Sharpshooter', 'Leech']) {
    const up = Object.values(real.items).find((i) => i.name === name);
    assert.equal(up.components.length, 2);
    const b = { ...build(), sections: [sec('A', 'early', 'core', [up.id])] };
    const s = up.components.reduce((x, id) => E.buy(x, id, real), E.newState(b));
    const parts = up.components.reduce((sum, id) => sum + real.items[id].cost, 0);
    assert.equal(E.recommend(s, real, realKnowledge).next.pay, up.cost - parts);
    assert.deepEqual(E.buy(s, up.id, real).owned, [up.id]);
  }
});

const idOf = (name) => Object.values(real.items).find((i) => i.name === name).id;
const realRec = (s) => E.recommend(s, real, realKnowledge);
const follow = (s, n) => {
  const picks = [];
  for (let i = 0; i < n; i++) {
    const { next } = realRec(s);
    if (!next) break;
    picks.push(next);
    s = E.buy(s, next.itemId, real);
  }
  return { s, picks };
};
const longestCounterRun = (picks) => Math.max(0, ...picks.map((p) => (p.kind === 'counter' ? 'x' : ' ')).join('').split(' ').map((x) => x.length));

test('fix 1: the late minimum answers the biggest threat, also when it is covered', { skip: !real }, () => {
  const owned = ['Spirit Shielding', 'Spirit Resilience', 'Reactive Barrier', 'Dispel Magic', 'Spiritual Overflow', 'Boundless Spirit'].map(idOf);
  const s = { ...E.newState(real.defaultBuild), phase: 'late', owned };
  // The last buy is a core item here, so nothing is held back.
  assert.equal(real.items[realRec({ ...s, enemies: [foe(2, 2)] }).next.itemId].name, 'Spellbreaker');
  assert.doesNotMatch(realRec(s).next.reason, /against/);
});

test('fix 2: counters that are also core items do not come in a row', { skip: !real }, () => {
  const { s } = follow(E.newState(real.defaultBuild), 5);
  const { picks } = follow({ ...s, enemies: [foe(6, 2)] }, 6);
  assert.ok(picks.some((p) => p.kind === 'counter'));
  assert.ok(longestCounterRun(picks) <= 1, picks.map((p) => p.kind).join());
});

test('fix 6: Dispel Magic is not sold as an answer to being stunned', { skip: !real }, () => {
  const s = { ...E.newState(real.defaultBuild), phase: 'mid', owned: [idOf('Reactive Barrier'), idOf('Rapid Recharge')], enemies: [foe(13, 2)], skipped: [idOf('Metal Skin'), idOf('Warp Stone')] };
  const r = realRec(E.buy(s, idOf('Weapon Shielding'), real));
  const dispel = [r.next, ...r.alternatives].find((p) => p.itemId === idOf('Dispel Magic'));
  assert.equal(dispel.threat, 'cc');
  assert.match(dispel.reason, /not while stunned/);
  assert.doesNotMatch(dispel.reason, /stronger/);
});

// Raw API answers are too big for the project. Set DBH_SAMPLES to the folder that holds them to run this test.
const samples = process.env.DBH_SAMPLES;
const files = !samples ? [] : ['builds', 'b1', 'b2', 'b3'].map((f) => `${samples}/${f}.json`).filter((f) => existsSync(f));
test('fix 2: online build 1084803 with Abrams very fed', { skip: !real || !files.length }, () => {
  const entry = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8'))).find((x) => x.hero_build.hero_build_id === 1084803);
  const { picks } = follow({ ...E.newState(E.normalizeBuild([entry], real)), enemies: [foe(6, 2)] }, 12);
  assert.ok(longestCounterRun(picks) <= 1, picks.map((p) => p.kind).join());
});

test('real samples: every build is usable and plays to the end', { skip: !real || !files.length }, () => {
  let usable = 0;
  for (const entry of files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')))) {
    const b = E.normalizeBuild([entry], real);
    if (!b.sections.length) continue;
    usable++;
    assert.ok(b.sections.some((s) => s.role === 'core'));
    for (const s of b.sections) {
      assert.ok(s.items.length && new Set(s.items).size === s.items.length && s.name && !s.name.startsWith('#Citadel'));
      assert.ok(s.max === null || s.max >= Math.max(1, s.min));
    }
    scenarios.forEach((x) => assert.ok(playThrough(b, x) > 0));
  }
  assert.ok(usable > 0);
});

test('a counter of 6400 waits until 12000 is spent, a cheaper one does not', () => {
  const b = build();
  b.sections.find((s) => s.name === 'Mid counters').items = [50, 30];
  const know = { ...knowledge, threats: { ...knowledge.threats, gun: { ...knowledge.threats.gun, items: [50, 30] } } };
  const at = (owned, more = {}) => E.recommend(freeze({ ...E.newState(b), problems: { gun: true }, owned, ...more }), data, know).next;
  assert.equal(at([20, 21]).itemId, 30); // 6400 spent: the cheaper answer
  assert.equal(at([20, 21], { skipped: [30] }).kind, 'core'); // none left: on with the build
  assert.equal(at([20, 21, 31, 22], { phase: 'mid' }).itemId, 50); // 12800 spent
  assert.notEqual(at([20, 21, 31, 22]).itemId, 50); // the same, but the early part is not done yet
});

test('an answer to one hero only is a counter while that hero is strong, and names that hero', () => {
  const know = { ...knowledge, only: { 3: { 42: 'Hits everybody around the target' } }, own: { 1: { 42: 9 } } };
  const at = (enemies, more = {}) => E.recommend(st({ enemies, owned: [1, 2, 3, 4, 20, 21, 31], phase: 'late', ...more }), data, know);
  const picks = (r) => [r.next, ...r.alternatives].filter((p) => p && p.kind === 'counter' && p.itemId === 42);
  const [p] = picks(at([foe(1, 2), foe(3, 1)]));
  assert.equal(p.foe, 3); assert.match(p.reason, /hits everybody around the target/);
  assert.equal(picks(at([foe(1, 2), foe(3, 0)])).length, 0); // not strong
  assert.equal(picks(at([foe(1, 2), foe(5, 1)])).length, 0); // not there
  // Owning it does not count as an answer to another strong enemy with the same damage.
  const covered = (enemies) => at(enemies, { owned: [1, 2, 3, 4, 20, 21, 42] }).threats.find((t) => t.key === 'gun').covered;
  assert.equal(covered([foe(1, 1), foe(3, 1)]), false); assert.equal(covered([foe(3, 1)]), true);
});

test('the item after the advised one is what the advice becomes once you have it', () => {
  const D = require('../data/game-data.js'), K = require('../data/knowledge.js');
  let s = E.newState(D.defaultBuild), steps = 0;
  for (let r = E.recommend(s, D, K); r.next && steps < 25; steps++) {
    const before = JSON.stringify(s), then = E.after(s, D, K, r);
    assert.equal(JSON.stringify(s), before, 'looking ahead changes nothing');
    if (r.slots.sell) s = E.sell(s, r.slots.sell);
    s = E.buy(s, r.next.itemId, D); r = E.recommend(s, D, K);
    assert.equal(then && then.itemId, r.next && r.next.itemId);
  }
  assert.ok(steps > 5); assert.equal(E.after(s, D, K, { next: null }), null);
});

test('an early item you passed by comes back when it does clearly better than the next one', () => {
  const build = { heroId: 1, name: 'Test', sections: [
    { name: 'Early', note: '', phase: 'early', role: 'core', max: null, min: 0, ordered: true, items: [1, 4] },
    { name: 'Mid', note: '', phase: 'mid', role: 'core', max: null, min: 0, ordered: true, items: [20, 21] },
  ] };
  const next = (score, phase = 'mid') => E.recommend({ ...E.newState(build), owned: [1], phase }, data, { threats: {}, heroes: {}, own: { 1: { 4: score } } }).next;
  assert.equal(next(0.9).itemId, 4);
  assert.match(next(0.9).reason, /passed this by/);
  assert.equal(next(0.3).itemId, 20, 'a small difference keeps the order of the build');
});

test('a threat says whether it counts now and which strong enemies bring it', () => {
  const threat = (s, key) => rec(s).threats.find((t) => t.key === key);
  assert.deepEqual([threat(st({ enemies: [foe(1, 1), foe(2, 2)] }), 'spirit')].map((t) => [t.triggered, t.from]), [[true, [2]]]);
  const calm = threat(st({ enemies: [foe(1, 0)] }), 'gun');
  assert.deepEqual([calm.triggered, calm.from], [false, []], 'an enemy who is not strong is no reason');
});

test('advice you keep passing by steps back, until the next phase', () => {
  const r = rec(st({ phase: 'early' })), id = r.next.itemId, price = data.items[id].cost;
  const first = E.letGo(st({ phase: 'early' }), data, r);
  assert.deepEqual(first.advice, { id, at: 0, seen: 0 });
  assert.equal(E.letGo(first, data, r), first, 'nothing new, same state');
  const other = Object.values(data.items).filter((i) => i.id !== id && i.cost >= price && i.tier !== 5 && !(data.items[id].components || []).includes(i.id)).map((i) => ({ itemId: i.id, consumed: [], skipped: false }));
  assert.equal(E.letGo({ ...first, history: other.slice(0, 2) }, data, r).later, first.later, 'two other buys say little');
  const late = E.letGo({ ...first, history: other.slice(0, 3) }, data, r);
  assert.deepEqual([late.later, late.advice], [first.later, { id, at: 3, seen: 3 }], 'three at once: the app only now sees what you already had');
  const two = E.letGo({ ...first, history: other.slice(0, 2) }, data, r);
  const gone = E.letGo({ ...two, history: other.slice(0, 3) }, data, r);
  assert.deepEqual([gone.later, gone.advice], [[{ id, phase: r.phase }], null]);
  const now = rec(st({ phase: 'early', later: gone.later }));
  assert.notEqual(now.next.itemId, id);
  assert.ok(now.alternatives.some((a) => a.itemId === id), 'still one tap away');
  assert.equal(rec(st({ phase: 'early', later: [{ id, phase: 'late' }] })).next.itemId, id, 'only in the phase you passed it by');
});

test('the order of the build stays, also when a later item does better on this hero', () => {
  const build = { id: 7, name: 'T', heroId: 1, sections: [sec('Mid', 'mid', 'core', [20, 21, 22], { ordered: false }), sec('Late', 'late', 'core', [42, 41], { ordered: true })] };
  for (const own of [{}, { 41: 5 }, { 22: 5 }]) assert.equal(E.recommend({ ...E.newState(build), owned: [5, 40] }, data, { threats: {}, heroes: {}, own: { 1: own } }).next.itemId, 20);
});

test('a section with a deadline does not become the core of a build while there is another one', () => {
  const cat = (name, id) => ({ name, description: '', optional: true, mods: [{ ability_id: id }] });
  const b = E.normalizeBuild({ hero_build: { hero_build_id: 5, hero_id: 1, name: 'x', details: { mod_categories: [cat('If sub 18 mins', 42), cat('Counters', 30)] } } }, data);
  assert.deepEqual(b.sections.map((s) => [s.role, s.until]), [['situational', 18], ['core', undefined]]);
});

test('"pick 1" in the title of a main section counts, whatever the description says', () => {
  const max = (name, description) => E.normalizeBuild({ hero_build: { hero_build_id: 5, hero_id: 1, name: 'x', details: { mod_categories: [{ name, description, optional: false, mods: [{ ability_id: 20 }, { ability_id: 21 }] }] } } }, data).sections[0].max;
  for (const note of ['', 'buy in order', 'Both are good here, and which one you want depends a lot on who you are playing against.']) assert.equal(max('Pick 1', note), 1);
  assert.equal(max('Core', 'L-R, buy 1 extra when you need it'), null);
  assert.equal(max('Core L-R, buy 1 extra', ''), null);
});

test('normalizeBuild: a note in passing does not turn a main part into counters', () => {
  const role = (name, note = '', optional = false) => norm([cat(name, [20, 21], note, optional), cat('Core', [1])]).sections[0].role;
  for (const [name, note] of [['Mid Game', 'Choose Armors'], ['Late part', 'L-R. Plated Armor or Witchmail, look at the match'], ['Row 1', 'Left to right. Anti heal can wait'], ['1 Buy from left -> to right', 'If u need heal buy it earlier.'], ['If your lane is comfortable, go left to right.', '']]) assert.equal(role(name, note), 'core', name);
  for (const [name, note] of [['Mid', 'get these if they are fed'], ['Safe items', 'vs Lash and Paradox'], ['If the enemy heals', ''], ['Survival', 'L-R']]) assert.equal(role(name, note), 'counter', name);
  for (const [name, note] of [['Mid', 'Situational'], ['Mid', 'if needed'], ['Late Options, L-R', ''], ['Only Buy When Needed', ''], ['BUY SPIRIT WHEN NEEDED', ''], ['EarlyOptional', ''], ['Opt', ''], ['situaçoes', ''], ['If lane is hard', '']]) assert.equal(role(name, note), 'situational', name);
  assert.equal(role('Mid Game', 'Choose Armors', true), 'counter');
});

test('normalizeBuild: which part of the match', () => {
  const phase = (name, items) => norm([cat(name, items)]).sections[0].phase;
  assert.equal(phase('Late lane green spikes', [10, 11, 12]), 'early');
  assert.equal(phase('Late Game', [10, 11, 12]), 'late');
  assert.equal(phase('After lane', [40, 41, 20]), 'late');
  for (const t of ['After lane', 'POST-LANE', 'Core post laning spikes', 'Pós lane', 'После лайна', '对线期后', 'Post-Lane/Mid']) assert.equal(phase(t, [10, 11, 20]), 'mid', t);
  for (const t of ['Lane / Post-Lane', 'End of lane', 'Lane', 'Лайн', '对线期', 'Early, sell after lane']) assert.equal(phase(t, [10, 11, 20]), 'early', t);
  assert.equal(phase('After lane, late', [10, 11, 20]), 'late');
  assert.equal(phase('Early Game', [40]), 'late');
  assert.equal(phase('Early Game', [1, 2, 10, 20, 40]), 'early');
});

test('normalizeBuild: what you should not buy is left out', () => {
  const names = (name, note = '') => norm([cat(name, [20], note, true), cat('Core', [1])]).sections.map((s) => s.name);
  for (const [name, note] of [['never ever ever buy.'], ["Don't buy"], ['', '절대로 가지 않는 아이템 NEVER BUY']]) assert.deepEqual(names(name, note), ['Core'], name + note);
  for (const [name, note] of [['DO NOT EVER BUY THIS FOR YOUR 1'], ['Late', 'if you need shift - dont buy surge of power'], ['Ignore', 'Item Shelf']]) assert.equal(names(name, note).length, 2, name + note);
});

test('normalizeBuild: Portuguese, Spanish and French titles', () => {
  const s = (name, note = '') => { const x = norm([cat(name, [20, 21, 30], note, false), cat('Core', [1])]).sections[0]; return [x.role, x.ordered, x.max]; };
  for (const t of ['Comprar todos da esquerda pra direita', 'Esquerda para a direita.', 'de izquierda a derecha', 'Gauche a droite']) assert.deepEqual(s('BUILD', t), ['core', true, null], t);
  assert.deepEqual(s('BUILD', 'não da esquerda para a direita'), ['core', false, null]);
  assert.equal(s('Essenciais, fechar o mais rapido possivel. 1 2 3 4 5 esquerda pra direita 6 7 8')[1], true, 'also past the 60 characters that are shown');
  for (const t of ['Situacionais', 'Opcional', 'Opções', 'Se precisar']) assert.equal(s(t)[0], 'situational', t);
  assert.equal(s('Defesa')[0], 'counter');
  for (const [t, n] of [['Escolha 1', 1], ['escolha apenas um', 1], ['elige uno pibe', 1], ['Escoge 1 o 2', 2], ['Escolha alguns', null], ['Escolha', null]]) assert.equal(s('BUILD', t)[2], n, t);
});

test('normalizeBuild: a condition keeps a part optional, also in a title that goes left to right', () => {
  const one = (name, note = '') => { const { role, until } = norm([cat(name, [20, 21], note), cat('Core', [1])]).sections[0]; return until ? [role, until] : role; };
  assert.deepEqual(one('If sub 18 mins L-R'), ['situational', 18]);
  assert.deepEqual(one('If sub 18 mins, buy left to right'), ['situational', 18]);
  assert.equal(one('If lane is hard L-R'), 'situational'); assert.equal(one('Mid L-R, buy if needed'), 'situational');
  assert.equal(one('Mid L-R, but only if ahead'), 'situational'); assert.equal(one('Mid (L-R, only if ahead)'), 'situational'); assert.equal(one('Mid (L-R, sell boots only if full)'), 'core'); assert.equal(one('Mid game', 'If you need move speed'), 'situational'); assert.equal(one('Mid L-R, rush boots if behind'), 'core');
  assert.equal(one('Mid game L-R, swap order if behind'), 'core'); assert.equal(one('Mid game', 'If you need sustain, prioritize lifesteal'), 'core');
  for (const note of ['If you need healing reduction', 'If you need healing reduction, buy these', 'if u need it']) assert.equal(one('Mid game', note), 'situational', note);
  for (const note of ["if you need shift - don't buy surge of power", 'If needed get unstoppable after LS.', 'If u need heal buy it earlier.']) assert.equal(one('Mid game', note), 'core', note);
  assert.equal(one('Lane / Mid Transition (L-R sorta, e.g. if ur fed you rush some core upgrades)'), 'core');
  assert.equal(one('If your lane is comfortable, go left to right.'), 'core');
});

test('normalizeBuild: the most is never less than the least, also when the title and the note disagree', () => {
  const limits = (name, note) => { const { min, max } = norm([cat(name, [20, 21, 22], note)]).sections[0]; return [min, max]; };
  assert.deepEqual(limits('L-R pick 1', 'At least 2 of these'), [2, 2]);
  assert.deepEqual(limits('L-R pick 2', 'At least 1 of these'), [1, 2]);
  assert.deepEqual(limits('L-R', 'At least 2 of these'), [2, null]);
});
test('normalizeBuild: a limit or a time at the end of a long title counts too', () => {
  const pick = norm([cat('Mid - choose your preferred damage type depending on the enemy team - pick 1, left to right', [1, 2, 3])]).sections[0];
  assert.deepEqual([pick.ordered, pick.max], [true, 1]);
  const [, early] = norm([cat('Core', [1]), cat('Situational items for games where you have a strong advantage - before 10:00', [2, 3])]).sections;
  assert.equal(early.until, 10);
});
test('normalizeBuild: "sell boots" beside "after lane" does not make it the lane', () => {
  const phase = (name) => norm([cat(name, [1, 2])]).sections[0].phase;
  assert.equal(phase('After lane (sell boots)'), 'mid'); assert.equal(phase('Lane items, sell after lane'), 'early');
});

test('normalizeBuild: titles that give a moment in other words', () => {
  const one = (name) => { const { phase, role } = norm([cat(name, [10, 11, 20]), cat('Core', [1])]).sections[0]; return role === 'core' ? phase : role; };
  for (const t of ['Line', 'LINE DMG', '[1] Line Phase', 'Início do jogo', 'Começo de jogo', 'INITIAL', 'Fase de líneas', 'Début de game', 'Лейн', 'На линии']) assert.equal(one(t), 'early', t);
  for (const t of ['Medium', 'Meio do jogo', 'juego medio', 'Fase media 10k-25k', 'Milieux de partie']) assert.equal(one(t), 'mid', t);
  for (const t of ['End', 'END (LEFT-RIGHT)', 'fim', 'Minutos finais', 'Hyperlate', 'Fase avanzada 25k+', 'Конец', 'гиперлейт', 'Финал', '最后升级！']) assert.equal(one(t), 'late', t);
  assert.equal(one('End of lane'), 'early'); assert.notEqual(one('Первый концерт'), 'late');
  for (const t of ['Frontline', 'Weekend build', 'High end']) assert.equal(one(t), one('Something'), t + ' gives no moment');
  for (const t of ['Contra balas', 'contra spirit']) assert.equal(one(t), 'counter', t);
  for (const t of ['SIT', 'Just in case', 'Se quiser']) assert.equal(one(t), 'situational', t);
});

test('normalizeBuild: what players of the hero buy decides about a part without a moment, never about what the author says', () => {
  const cats = (title, note) => [cat('Early game', [1, 2, 3]), cat('Late game', [4, 5, 6]), cat(title, [21, 22], note)];
  const extras = (list, usual) => E.normalizeBuild([{ hero_build: { hero_build_id: 5, hero_id: 1, name: 'N', details: { mod_categories: list } } }], data, usual).sections.filter((s) => s.extra).length;
  const often = () => ({ minute: 5, share: 70 }), hardly = (hero, id) => (id > 20 ? { rare: true } : { minute: 5, share: 70 }), unknown = () => null;
  assert.equal(extras(cats('SPIRIT'), often), 0, 'nearly everybody has these: main build');
  assert.equal(extras(cats('SPIRIT'), hardly), 1, 'hardly anybody has these: a choice');
  assert.equal(extras(cats('SPIRIT', 'pick 1'), hardly), 0, 'the author says what to do');
  assert.equal(extras(cats('Core gun'), hardly), 0);
  assert.equal(extras(cats('SPIRIT'), unknown), extras(cats('SPIRIT')), 'a new hero: title and place only');
});
test('normalizeBuild: a main part without a moment is marked as extra when the main build stands beside it', () => {
  const extras = (cats) => norm(cats).sections.filter((s) => s.extra).map((s) => (assert.equal(s.role, 'core'), s.name));
  const main = [cat('Early', [1, 2, 3, 10]), cat('Mid', [11, 12, 20]), cat('Late', [40, 41, 42])];
  for (const t of ['Category 4', 'Категория 5', '4ª categoria', 'SPIRIT', 'Gun', 'Green Needle']) assert.deepEqual(extras([...main, cat(t, [21, 22])]), [t === 'Категория 5' ? 'Category 5' : t], t);
  assert.equal(extras([...main, cat('', [21, 22])]).length, 1, 'no title at all');
  for (const t of ['Core', 'Spirit spike', 'Upgrades', 'Pick 1', 'Gun, left to right', 'Base']) assert.deepEqual(extras([...main, cat(t, [21, 22])]), [], t + ' tells you to buy it');
  assert.deepEqual(extras([cat('Gun', [21, 22]), ...main]), [], 'the first part');
  assert.deepEqual(extras([...main, cat('Flex 1', [21]), cat('1', [21]), cat('2', [22])]), [], 'a numbered row');
  assert.equal(extras([...main, cat('Category 4', [21]), cat('Category 5', [22])]).length, 2, 'but not the numbers the game gives');
  assert.deepEqual(extras([cat('Early', [1, 2]), cat('Gun', [40, 41])]), [], 'the next step of a short main row');
  assert.deepEqual(extras([cat('Early', [1, 2]), cat('Mid', [20]), cat('Gun', [10, 11])]), ['Gun'], 'the main row was already further');
  assert.deepEqual(extras([cat('Gun', [1, 2]), cat('Spirit', [20]), cat('', [40])]), [], 'no part has a moment');
  assert.deepEqual(extras([...main, cat('Gun', [21, 22]), cat('Tank', [30], '', true)]), [], 'the author marks optional parts himself');
});
test('normalizeBuild: a clear moment in a title goes before a word that could mean something else', () => {
  const phase = (name, description) => norm([cat(name, [1, 2], description)]).sections[0].phase;
  for (const t of ['Line of sight (late game)', 'Medium range (late game)', 'Media distancia (late game)', 'End']) assert.equal(phase(t), 'late', t);
  for (const t of ['End-of-lane', 'End of lane', 'Fin de lane', 'В конце линии', '最后一件对线装', 'Line']) assert.equal(phase(t), 'early', t);
  const [, vague] = norm([cat('Early', [1]), cat('Category 4', [2], 'Buy in late game')]).sections; assert.deepEqual([vague.phase, vague.extra], ['late', undefined]);
  assert.equal(phase('Category 4', 'Good against heroes who are strong in the late game'), 'early', 'a remark is not a moment');
});
