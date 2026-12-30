// The look-ahead of js/plan.js: stays inside the rules of the build, keeps its promise, and leaves the advice of the engine alone where it should.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K = r('../data/knowledge.js'), E = r('../js/engine.js'), P = r('../js/plan.js'), T = P.ready(r('../data/plan.js'));
const plan = P.makePlanner(T, D.items), foes = [13, 1, 2, 3, 4, 6], build = D.defaultBuild;
const at = (sec, more = {}) => { let k = 0; while (T.curve[k + 1] && T.curve[k + 1][0] <= sec) k++; const souls = T.curve[k][1]; return { sec, souls, purse: 800, mean: souls, foes, ...more }; };
const see = (s, m) => P.overlay(plan, s, D, K, E, E.recommend(s, D, K), m);

test('the table fits the game data', () => {
  assert.equal(T.own.length, T.heroes.length * T.at.length * T.items.length);
  assert.equal(T.foe.length, T.heroes.length * 3 * T.items.length);
  assert.equal(T.use.length, T.own.length);
  for (const id of T.items) assert.ok(D.items[id], 'unknown item ' + id);
});

test('a whole match: buys from the build, never too many slots or active items, and never the same item twice', () => {
  const listed = new Set(build.sections.flatMap((x) => x.items));
  let s = E.newState(build), paid = 0, back = 0, buys = 0;
  for (let sec = 60; sec <= 2400; sec += 30) {
    const k = Math.max(0, T.curve.findIndex(([x]) => x > sec) - 1), [a, b] = T.curve[k], [c, d] = T.curve[k + 1] || [a + 1, b], souls = b + (d - b) * (sec - a) / (c - a);
    s = { ...s, slots: Math.min(12, 9 + Math.floor(souls / 9000)), enemies: foes.map((heroId) => ({ heroId, fed: 0, lane: false })) };
    for (let t = 0; t < 5; t++) {
      const q = plan(s, { sec, souls, purse: souls - paid + back, mean: souls, foes });
      if (!q) break;
      s.plan = q.plan;
      assert.ok(listed.has(q.id)); assert.ok(!s.owned.includes(q.id));
      const pay = E.payFor(D, q.id, s.owned), sold = q.sell ? D.items[q.sell].cost / 2 : 0;
      if (q.sell) assert.ok(s.owned.includes(q.sell));
      if (pay > souls - paid + back + sold) break;
      s = E.buy(q.sell ? E.sell(s, q.sell) : s, q.id, D); paid += pay; back += sold; buys++;
      assert.ok(s.owned.length <= s.slots); assert.ok(s.owned.filter((id) => D.items[id].active).length <= 4);
    }
  }
  assert.ok(buys >= 10, 'only ' + buys + ' purchases');
});

test('the promised item stays while your souls grow', () => {
  let s = { ...E.newState(build) }, was = null, changes = 0;
  for (let sec = 300; sec < 360; sec += 5) { const q = plan(s, at(300, { sec, purse: 100 + sec })); s = { ...s, plan: q.plan }; if (was && q.id !== was) changes++; was = q.id; }
  assert.equal(changes, 0);
});

test('without a match, or with a phase picked by hand, the engine advises by itself', () => {
  const s = E.newState(build), alone = E.recommend(s, D, K);
  assert.deepEqual(see(s, null), alone);
  const late = { ...s, phase: 'late' };
  assert.deepEqual(see(late, at(600)), E.recommend(late, D, K));
});

test('the page gets everything it needs', () => {
  const s = { ...E.newState(build), enemies: foes.map((heroId) => ({ heroId, fed: 0, lane: false })) }, x = see(s, at(600));
  assert.ok(x.plan.length > 1); assert.equal(x.next.itemId, x.plan[0]); assert.equal(x.then.itemId, x.plan[1]);
  assert.equal(x.next.pay, E.payFor(D, x.next.itemId, s.owned)); assert.ok(x.next.reason.length > 10 && x.next.reason.length <= 130);
  assert.ok(x.alternatives.length <= 3 && x.alternatives.every((p) => p.itemId !== x.next.itemId));
});

test('a marked problem keeps its counter unless the plan answers it too', () => {
  for (const problem of ['gun', 'spirit', 'healing']) {
    const s = { ...E.newState(build), problems: { [problem]: true }, enemies: foes.map((heroId) => ({ heroId, fed: 0, lane: false })) }, alone = E.recommend(s, D, K), x = see(s, at(900));
    if (!alone.next.threat) continue;
    const tree = (id) => [id, ...(D.items[id].components || []).flatMap(tree)];
    assert.ok(tree(x.next.itemId).some((id) => K.threats[problem].items.includes(id)));
  }
});

test('with enough souls for several items at once the promised one still stays first', () => {
  const s = { ...E.newState(build), slots: 9 }, m = at(900, { purse: 6000 }), free = plan(s, m), second = free.plan[1];
  assert.equal(plan({ ...s, plan: [second] }, m).id, second);
});

test('what you passed by several times steps back until the next phase', () => {
  const s = E.newState(build), first = see(s, at(600)), phase = first.phase;
  assert.notEqual(see({ ...s, later: [{ id: first.next.itemId, phase }] }, at(600)).next.itemId, first.next.itemId);
  assert.equal(see({ ...s, later: [{ id: first.next.itemId, phase: 'late' }] }, at(600)).next.itemId, first.next.itemId);
});

test('full now means full: it says what to sell, whatever the souls promise about the next slot', () => {
  const nine = T.items.filter((id) => D.items[id].cost === 1600 && !build.sections.some((x) => x.items.includes(id))).slice(0, 9);
  const s = { ...E.newState(build), owned: nine, slots: 9, history: nine.map((itemId) => ({ itemId, consumed: [], skipped: false })) }, x = see(s, at(720, { souls: 9500, purse: 4000 }));
  assert.ok(x.plan); assert.ok(x.slots.sell || E.payFor(D, x.next.itemId, nine) < D.items[x.next.itemId].cost);
});

test('an item that left the game does not break anything', () => {
  const { [T.items[0]]: gone, ...items } = D.items;
  assert.ok(gone); assert.ok(P.makePlanner(T, items)(E.newState(build), at(600)).id);
});

test('the only answer to a marked problem is not sold', () => {
  const answer = K.threats.gun.items.find((id) => T.items.includes(id) && D.items[id].cost === 1600) || K.threats.gun.items.find((id) => T.items.includes(id));
  const eight = T.items.filter((id) => D.items[id].cost === 1600 && !K.threats.gun.items.includes(id)).slice(0, 8), owned = [answer, ...eight];
  for (const sec of [720, 1200, 1800]) assert.notEqual(see({ ...E.newState(build), owned, slots: 9, problems: { gun: true } }, at(sec, { purse: 5000 })).slots.sell, answer);
});

test('"left to right" in a build is followed', () => {
  const items = T.items.filter((id) => D.items[id].cost === 1600 && !(D.items[id].components || []).length && T.at.every((_, a) => !a || T.use[(T.heroes.indexOf(build.heroId) * T.at.length + a) * T.items.length + T.items.indexOf(id)] >= 3)).slice(0, 5);
  assert.equal(items.length, 5);
  for (const list of [items, items.slice().reverse()]) {
    const b = { ...build, sections: [{ name: 'Core, left to right', role: 'core', phase: 'early', ordered: true, max: null, min: 0, note: '', items: list }] };
    assert.equal(plan(E.newState(b), at(600)).id, list[0]);
  }
});

test('the second of the match follows from everybody\'s souls', () => {
  assert.ok(Math.abs(P.secondOf(T, 12138) - 900) <= 10);
  assert.equal(P.secondOf(T, 0), 60);
});

const byName = (n) => Number(Object.keys(D.items).find((k) => D.items[k].name === n));
const part = (name, role, phase, items, more = {}) => ({ name, note: '', role, phase, max: null, min: 0, ordered: false, items: items.map(byName), ...more });
const HOLLIDAY = ['Extra Charge', 'Battle Vest', 'Recharging Rush', 'Rapid Recharge', 'Titanic Magazine', 'Swift Striker', 'Hollow Point', 'Dispel Magic', 'Bullet Resist Shredder', 'Sharpshooter', 'Mercurial Magnum', 'Lucky Shot'];
const holly = (sections, owned) => { let s = E.newState({ id: 1, name: 'x', heroId: 14, source: 'online', sections }); for (const n of owned) s = E.buy(s, byName(n), D); return s; };

test('all slots full and nothing better: keep your items', () => {
  const full = ['Glass Cannon', ...HOLLIDAY.slice(1)], s = { ...holly([part('Core', 'core', 'late', [...full, 'Counterspell'])], full), slots: 12 };
  assert.equal(s.owned.length, 12);
  const x = see(s, at(2040, { purse: 6400, foes: [] }));
  assert.equal(x.hold, true); assert.equal(x.next, null); assert.equal(x.slots.sell, null); assert.ok(x.alternatives.length <= 3);
  // With a free slot there is nothing to give up, so then it does not hold.
  const free = { ...s, owned: s.owned.slice(1) };
  assert.ok(!see(free, at(2040, { purse: 6400, foes: [] })).hold);
});

test('all slots full and souls to spare: swap a cheap item for a dear one of the build', () => {
  const full = ['Glass Cannon', ...HOLLIDAY.slice(1)], s = { ...holly([part('Core', 'core', 'late', [...full, 'Crippling Headshot'])], full), slots: 12 }, x = see(s, at(2040, { purse: 6400, foes: [] }));
  assert.equal(x.next.itemId, byName('Crippling Headshot')); assert.ok(D.items[x.slots.sell].cost <= 1600, D.items[x.slots.sell].name);
  assert.equal(see(s, at(2040, { purse: 3000, foes: [] })).next.itemId, x.next.itemId, 'the same goal while you save for it');
  // An upgrade whose time is over does not hold a swap back.
  const old = full.map((n) => (n === 'Recharging Rush' ? 'Improved Spirit' : n)), late = [part('Core', 'core', 'late', [...old, 'Crippling Headshot']), part('get 1 if sub 18 mins', 'situational', 'mid', ['Boundless Spirit'], { max: 1, until: 18 })];
  assert.equal(see({ ...holly(late, old), slots: 12 }, at(2040, { purse: 6400, foes: [] })).next?.itemId, byName('Crippling Headshot'));
  // Just after the sale the advice is still the same item.
  const sold = { ...E.sell(s, x.slots.sell), plan: x.plan }; assert.equal(see(sold, at(2040, { purse: 6400 + D.items[x.slots.sell].cost / 2, foes: [] })).next.itemId, x.next.itemId);
});

test('all slots full: a better upgrade of what you own goes before a swap for a worse item', () => {
  // The end of a real match: Boundless Spirit (sell Opening Rounds) came first, only because an upgrade did not count as spending the souls.
  const vyper = Number(Object.keys(D.heroes).find((h) => D.heroes[h].name === 'Vyper')), team = ['Seven', 'Abrams', 'Bebop', 'Mina', 'Paige', 'Rat King'].map((n) => Number(Object.keys(D.heroes).find((h) => D.heroes[h].name === n)));
  const own = ['Bullet Resist Shredder', 'Burst Fire', 'Fortitude', 'Spirit Resilience', 'Swift Striker', 'Opening Rounds', 'Split Shot', 'Glass Cannon', 'Mercurial Magnum', 'Point Blank', 'Ricochet', 'Bullet Lifesteal'];
  const s = { ...holly([part('Late core', 'core', 'late', [...own, 'Boundless Spirit', 'Vampiric Burst'])], own), slots: 12 };
  s.build = { ...s.build, heroId: vyper };
  for (const purse of [1600, 3000, 6000]) {
    const q = plan(s, at(2100, { purse, foes: team }));
    assert.equal(D.items[q.id].name, 'Vampiric Burst', 'with ' + purse + ' souls'); assert.equal(q.sell, null);
  }
});

test('an item with a deadline is not started when you can only just pay it in time, and then stays', () => {
  const s = holly([part('Core', 'core', 'mid', ['Titanic Magazine', 'Crippling Headshot']), part('get 1 if sub 18 mins', 'situational', 'mid', ['Glass Cannon'], { max: 1, until: 18 })], []), gun = byName('Glass Cannon');
  // With every soul already in your purse only the clock counts: a minute before the end is too late to start, but what was promised stays.
  assert.ok(plan(s, at(960, { purse: 6400 })).plan.includes(gun)); assert.ok(!plan(s, at(1020, { purse: 6400 })).plan.includes(gun));
  assert.ok(plan({ ...s, plan: [gun] }, at(1020, { purse: 6400 })).plan.includes(gun));
  const ask = holly([part('Core', 'core', 'mid', ['Titanic Magazine', 'Crippling Headshot']), part('Get at least 1 if sub 18 mins', 'situational', 'mid', ['Glass Cannon'], { min: 1, until: 18 })], []);
  assert.equal(plan(ask, at(1020, { purse: 6400 })).id, gun, 'what the build asks for goes on until the end');
});

test('"at least 1" is bought at its moment in every part of the match, and once is enough', () => {
  const core = part('Core', 'core', 'mid', HOLLIDAY), ask = part('Mid options (always 1)', 'situational', 'mid', ['Counterspell', 'Veil Walker'], { min: 1 });
  const s = holly([core, ask], HOLLIDAY.slice(0, 7));
  const x = see(s, at(900));
  assert.ok(ask.items.includes(x.next.itemId), D.items[x.next.itemId].name); assert.match(x.next.reason, /at least 1 from "Mid options/);
  assert.ok(!ask.items.includes(see(holly([core, ask], HOLLIDAY.slice(0, 3)), at(420)).next.itemId), 'too early');
  assert.ok(core.items.includes(see(E.buy(s, x.next.itemId, D), at(960)).next.itemId));
});

test('"only before minute 18" is over after minute 18', () => {
  const list = [part('Core', 'core', 'mid', ['Titanic Magazine', 'Crippling Headshot', 'Spellslinger']), part('get 1 if sub 18 mins', 'situational', 'mid', ['Glass Cannon'], { max: 1, until: 18 })];
  const s = holly(list, []), gun = byName('Glass Cannon');
  assert.ok(plan(s, at(900, { purse: 6400 })).plan.includes(gun));
  assert.ok(!plan(s, at(1100, { purse: 6400 })).plan.includes(gun));
  assert.ok(!plan(s, at(1000, { purse: 0 })).plan.includes(gun), 'can not be paid in time');
});

test('after the deadline in a title the engine does not bring the item back either', () => {
  const list = HOLLIDAY.slice(0, 7), s = holly([part('Core', 'core', 'early', list), part('If sub 18 mins', 'situational', 'early', ['Glass Cannon'], { min: 1, until: 18 })], list), gun = byName('Glass Cannon');
  assert.equal(see(s, at(900, { purse: 6400 })).next.itemId, gun);
  const x = see(s, at(1500, { purse: 6400 }));
  assert.ok(![x.next, ...x.alternatives].some((p) => p && p.itemId === gun));
});

test('the first purchase never counts on a slot that still has to open', () => {
  const nine = T.items.filter((id) => D.items[id].cost === 1600 && !(D.items[id].components || []).length).slice(0, 9);
  const s = { ...E.newState(build), owned: nine, slots: 9, history: nine.map((itemId) => ({ itemId, consumed: [], skipped: false })) };
  const q = plan(s, at(900, { souls: 13500, purse: 500 }));
  assert.ok(E.buy(q.sell ? E.sell(s, q.sell) : s, q.id, D).owned.length <= 9);
});

test('the reason never names another item to sell than the advice does', () => {
  const full = ['Glass Cannon', ...HOLLIDAY.slice(1)], s = { ...holly([part('Core', 'core', 'late', full), part('Late options', 'situational', 'late', ['Crippling Headshot', 'Spellslinger'])], full), slots: 12 }, m = at(2040, { purse: 6400, foes: [] });
  const own = E.recommend(s, D, K), out = s.owned.find((id) => id !== own.slots.sell), id = own.next.itemId;
  assert.match(own.next.reason, new RegExp(D.items[own.slots.sell].name));
  const other = P.overlay(() => ({ id, sell: out, plan: [id], asked: -1 }), s, D, K, E, own, m), same = P.overlay(() => ({ id, sell: own.slots.sell, plan: [id], asked: -1 }), s, D, K, E, own, m);
  assert.ok(!other.next.reason.includes(D.items[own.slots.sell].name)); assert.equal(other.slots.sell, out);
  assert.equal(same.next.reason, own.next.reason);
});

test('what the build asks for now goes before the promised item', () => {
  const core = part('Core', 'core', 'mid', HOLLIDAY), ask = part('Mid options (at least 2)', 'situational', 'mid', ['Counterspell', 'Veil Walker', 'Metal Skin'], { min: 2 });
  const s = holly([core, ask], HOLLIDAY.slice(0, 7));
  for (const promised of HOLLIDAY.slice(7)) assert.ok(ask.items.includes(see({ ...s, plan: [byName(promised)] }, at(900)).next.itemId), promised);
});

test('"at least 1" in the late part also counts in a build without late core items', () => {
  const s = holly([part('Core', 'core', 'mid', HOLLIDAY), part('Late (at least 1)', 'situational', 'late', ['Counterspell', 'Veil Walker'], { min: 1 })], HOLLIDAY.slice(0, 9)), late = ['Counterspell', 'Veil Walker'].map(byName);
  assert.ok(late.includes(see(s, at(1500)).next.itemId));
  assert.ok(late.includes(E.recommend({ ...s, owned: HOLLIDAY.slice(0, 11).map(byName) }, D, K).next.itemId));
});

test('nothing is sold for something as cheap, and not what you bought just now', () => {
  const nine = T.items.filter((id) => D.items[id].cost === 1600 && !(D.items[id].components || []).length && !D.items[id].active).slice(0, 9), at1600 = T.items.filter((id) => D.items[id].cost === 1600 && !nine.includes(id));
  const full = (owned, items) => ({ ...E.newState({ ...build, sections: [{ name: 'Core', role: 'core', phase: 'late', ordered: false, max: null, min: 0, note: '', items }] }), owned, slots: 9, history: owned.map((itemId) => ({ itemId, consumed: [], skipped: false })) });
  for (const heroId of T.heroes) for (const [k, list] of [[0, at1600], [1, T.items.filter((id) => D.items[id].cost === 6400)]]) {
    const s = full([...nine.slice(k), ...nine.slice(0, k)], list), q = plan({ ...s, build: { ...s.build, heroId } }, at(1500, { purse: 9000 }));
    if (!q || !q.sell) continue;
    assert.ok(D.items[q.sell].cost < D.items[q.id].cost); assert.ok(!s.owned.slice(-2).includes(q.sell));
  }
});

test('other enemies ask for other counters', () => {
  const counters = T.items.filter((id) => D.items[id].cost === 3200 && D.items[id].slot === 'vitality'), core = T.items.filter((id) => D.items[id].cost === 1600 && D.items[id].slot === 'weapon').slice(0, 6);
  const b = { ...build, sections: [{ name: 'Core', role: 'core', phase: 'early', ordered: false, max: null, min: 0, note: '', items: core }, { name: 'Counters', role: 'counter', phase: 'mid', ordered: false, max: null, min: 0, note: '', items: counters }] };
  const s = { ...E.newState(b), owned: core, slots: 9, history: core.map((itemId) => ({ itemId, consumed: [], skipped: false })) }, heroes = T.heroes.filter((h) => h !== b.heroId), first = new Set();
  for (let i = 0; i + 6 <= heroes.length; i++) first.add(plan(s, at(1200, { purse: 3200, foes: heroes.slice(i, i + 6) })).id);
  assert.ok(first.size >= 3, 'only ' + first.size + ' different counters');
});

test('a swap the look-ahead refuses does not come back through the engine', () => {
  const answer = byName('Spirit Shielding'), seven = Number(Object.keys(D.heroes).find((h) => D.heroes[h].name === 'Seven'));
  const nine = [byName('Melee Charge'), ...T.items.filter((id) => D.items[id].cost === 1600 && !D.items[id].active && !(D.items[id].components || []).length && !['Spirit Shielding', 'Melee Charge'].includes(D.items[id].name)).slice(0, 8)];
  const sections = [{ ...part('Core', 'core', 'early', []), items: nine }, { ...part('Counters', 'counter', 'early', []), items: [answer] }], team = [seven, 1, 2, 3, 4, 6];
  let engine = 0;
  for (const heroId of T.heroes) for (const problems of [{}, { spirit: true }]) {
    const s = { ...E.newState({ ...build, heroId, sections }), owned: nine, slots: 9, problems, history: nine.map((itemId) => ({ itemId, consumed: [], skipped: false })), enemies: team.map((h) => ({ heroId: h, fed: h === seven ? 2 : 0, lane: h === seven })) };
    const own = E.recommend(s, D, K), x = see(s, at(900, { purse: 3000, foes: team }));
    if (own.slots.sell && D.items[own.slots.sell].cost === D.items[own.next.itemId].cost) engine++;
    for (const [id, sell] of [[x.next && x.next.itemId, x.slots.sell], ...x.alternatives.map((p) => [p.itemId, p.sell])]) if (sell) assert.ok(D.items[sell].cost < D.items[id].cost, D.items[sell].name + ' for ' + D.items[id].name);
    assert.equal(!!x.hold, !x.next);
  }
  assert.ok(engine > 0, 'the engine alone should want the swap');
});

test('"left to right": an item hardly anybody owns does not hold up the ones after it', () => {
  const NA = T.at.length, NI = T.items.length, h = T.heroes.indexOf(build.heroId), use = (i) => T.at.map((_, a) => T.use[(h * NA + a) * NI + i]);
  const simple = T.items.map((id, i) => i).filter((i) => D.items[T.items[i]].cost === 1600 && !(D.items[T.items[i]].components || []).length);
  const rare = simple.filter((i) => Math.max(...use(i)) < 3).slice(0, 4), usual = simple.filter((i) => Math.min(...use(i).slice(1)) >= 10);
  assert.ok(rare.length && usual.length > 1);
  for (const i of rare) {
    const items = [i, ...usual.slice(0, 2)].map((x) => T.items[x]), s = E.newState({ ...build, sections: [{ name: 'Core, left to right', role: 'core', phase: 'early', ordered: true, max: null, min: 0, note: '', items }] });
    assert.equal(plan(s, at(600)).id, items[1]);
  }
});

test('"left to right" is only let go for an item that hardly anybody owns by the time you can pay it', () => {
  const id = (name) => T.items.find((x) => D.items[x].name === name), next = id('Rapid Rounds');
  for (const name of ['Quicksilver Reload', 'Battle Vest']) for (const sec of [150, 210]) {
    const s = E.newState({ ...build, heroId: 1, sections: [{ name: 'Core, left to right', role: 'core', phase: 'early', ordered: true, max: null, min: 0, note: '', items: [id(name), next] }] });
    assert.equal(plan(s, at(sec, { purse: 0, foes: [] })).id, id(name), name + ' at ' + sec);
  }
});

// A made-up table: every item is worth what the test says (1 when it says nothing), always and for everybody, so that a test shows only the rule.
const world = (worth) => { const n = T.items.length, t = { ...T, own: T.own.map((_, i) => worth[T.items[i % n]] ?? 1), foe: T.foe.map(() => 0), use: T.use.map(() => 50) }; return P.makePlanner(t, D.items); };
const simple = (cost, count) => T.items.filter((id) => D.items[id].cost === cost && !D.items[id].active && !(D.items[id].components || []).length && !T.items.some((o) => (D.items[o].components || []).includes(id))).slice(0, count);
const section = (name, items, more = {}) => ({ name, role: 'core', phase: 'late', ordered: false, max: null, min: 0, note: '', items, ...more });
const fullOf = (owned, sections) => ({ ...E.newState({ ...build, sections: [section('Owned', owned), ...sections] }), owned, slots: 12 });

test('a plan never counts on selling what it only just bought', () => {
  const dear = T.items.filter((id) => D.items[id].cost === 3200 && !D.items[id].active), own = [...simple(800, 1), ...dear.slice(0, 11)], a = simple(1600, 1)[0], b = dear[11];
  assert.ok(own.length === 12 && a && b);
  let s = fullOf(own, [section('Left to right', [a, b], { ordered: true })]);
  const see2 = world({ [b]: 40, [a]: 0.5, [own[0]]: 0.6 }), q = see2(s, at(1800, { purse: 9000, foes: [] }));
  const mine = [];
  for (const id of q.plan || []) { mine.push(id); assert.ok(!(id === b && mine.includes(a)), 'the plan sells ' + D.items[a].name + ' again for ' + D.items[b].name); }
});

test('a promise is not kept when keeping your items is better', () => {
  const parents = (p) => T.items.filter((o) => (D.items[o].components || []).join() === String(p) && !D.items[o].active), part0 = T.items.find((p) => !D.items[p].active && parents(p).length > 1), [a, b] = parents(part0);
  const own = [part0, ...simple(3200, 12), ...simple(1600, 12), ...simple(800, 12)].filter((id, i, l) => l.indexOf(id) === i && ![a, b].includes(id)).slice(0, 12), s = fullOf(own, [section('Upgrades', [a, b])]);
  assert.equal(own.length, 12);
  const w = world({ ...Object.fromEntries(own.map((id) => [id, 30])), [part0]: 2, [a]: 1.7, [b]: 2.3 }), m = at(1800, { purse: 9000, foes: [] });
  assert.equal(w(s, m).id, b);
  assert.equal(w({ ...s, plan: [a] }, m).id, b);
});

test('one section has to allow an item: its maximum and its deadline together', () => {
  const [a, b] = simple(1600, 2), dear = T.items.find((id) => D.items[id].cost === 6400 && !D.items[id].active && !(D.items[id].components || []).length);
  const s = { ...E.newState({ ...build, sections: [section('Pick 1', [a, dear], { max: 1, role: 'situational', phase: 'early' }), section('Before 12', [dear], { until: 12, role: 'situational', phase: 'early' }), section('Core', [b])] }), owned: [a] };
  const q = world({ [dear]: 40, [b]: 0.1 })(s, at(600, { purse: 0, foes: [] }));
  assert.ok(!(q.plan || []).includes(dear));
});

test('an upgrade you can no longer pay in time does not hold back a swap', () => {
  const part0 = T.items.find((p) => D.items[p].cost === 1600 && !D.items[p].active && T.items.some((o) => (D.items[o].components || []).join() === String(p) && D.items[o].cost === 3200)), up = T.items.find((o) => (D.items[o].components || []).join() === String(part0) && D.items[o].cost === 3200);
  const own = [simple(800, 1)[0], part0, ...simple(3200, 12), ...simple(1600, 12)].filter((id, i, l) => l.indexOf(id) === i && id !== up).slice(0, 12), dear = T.items.find((id) => D.items[id].cost === 6400 && !D.items[id].active && !(D.items[id].components || []).length);
  assert.equal(own.length, 12);
  const w = world({ ...Object.fromEntries(own.map((id) => [id, 30])), [own[0]]: 0, [dear]: 1.5, [up]: 40 });
  const ask = (until) => w(fullOf(own, [section('Dear', [dear]), section('Upgrade in time', [up], { until, role: 'situational' })]), at(600, { purse: 0, foes: [] }));
  assert.equal(ask(10).id, dear, 'its time is over'); assert.equal(ask(11).id, dear, 'too late to pay it');
});
test('a minimum that can not be paid before its deadline does not force that item', () => {
  const id = (n) => +Object.keys(D.items).find((i) => D.items[i].name === n), [frenzy, bane] = ['Frenzy', 'Healbane'].map(id);
  const sec = (name, role, phase, items, more = {}) => ({ name, note: '', phase, role, max: null, min: 0, ordered: false, items, ...more });
  const first = (min) => plan(E.newState({ ...build, sections: [sec('Before 11', 'situational', 'early', [frenzy], { min, until: 11 }), sec('Late', 'situational', 'late', [frenzy]), sec('Core', 'core', 'early', [bane])] }), at(600, { souls: 6047, purse: 0, foes: [] })).id;
  assert.equal(first(0), bane); assert.equal(first(1), bane);
});

test('a part without a moment in the title: its items stay core, but a named item goes first when that costs little', () => {
  const [a, b, ...rest] = T.items.filter((id) => D.items[id].cost === 1600 && !D.items[id].active && !(D.items[id].components || []).length).slice(0, 5);
  const part = (name, items, more = {}) => ({ name, role: 'core', phase: 'early', ordered: false, max: null, min: 0, note: '', items, ...more });
  const first = (worth, sections, more = {}) => world(worth)({ ...E.newState({ ...build, sections }), ...more }, at(600, { purse: 1600 })).id;
  const both = [part('Early Game', [a, ...rest]), part('Category 4', [b], { extra: true })], plain = both.map(({ extra, ...s }) => s);
  assert.equal(first({ [b]: 2 }, plain), b); // without the mark the best item goes first
  assert.ok([a, ...rest].includes(first({ [b]: 2 }, both)));
  assert.equal(first({ [b]: 60 }, both), b); // clearly better: then it does go first
  assert.equal(first({ [b]: 2 }, [part('Early Game', [a, b, ...rest]), both[1]]), b); // also in a named part: a named item
  assert.equal(first({ [b]: 2 }, both, { plan: [b] }), b); // a promise stays
});

test('when players of a hero usually have an item', () => {
  const NA = T.at.length, n = T.items.length, h = T.heroes[1], use = T.use.map(() => 0), set = (i, list) => list.forEach((x, a) => { use[(NA + a) * n + i] = x; });
  set(0, T.at.map((_, a) => (a < 3 ? 0 : 10 * a))); set(1, T.at.map((_, a) => 60 - 8 * a)); set(2, T.at.map(() => 2));
  const t = { ...T, use }, of = (i) => P.usual(t, h, T.items[i]);
  assert.equal(of(0).minute, Math.round(T.at[4] / 60)); assert.equal(of(0).share, 10 * (NA - 1));
  assert.deepEqual(of(1), { minute: 0, share: 60 }); assert.deepEqual(of(2), { rare: true });
  assert.equal(P.usual(t, -1, T.items[0]), null); assert.equal(P.usual(t, h, -1), null);
});
test('the reason does not claim an item is the best when it only goes first as part of the main build', () => {
  const [a, b] = simple(1600, 2), s = E.newState({ ...build, sections: [section('Early Game', [a], { phase: 'early' }), section('Category 4', [b], { phase: 'early', extra: true })] }), m = at(600, { purse: 1600 });
  const say = (worth) => P.overlay(world({ [b]: worth }), s, D, K, E, E.recommend(s, D, K), m).next;
  assert.equal(say(2).itemId, a); assert.match(say(2).reason, /^Core item from "Early Game"\. The main part of the build goes first/);
  assert.equal(say(60).itemId, b); assert.match(say(60).reason, /^Extra from "Category 4"/);
});
test('12 full slots: a promised main item does not make you sell something for an item that is no better', () => {
  const id = (n) => +Object.keys(D.items).find((i) => D.items[i].name === n), [m, g, b, r] = ['Mystic Expansion', 'Greater Expansion', 'Ballistic Enchantment', 'Spirit Resilience'].map(id);
  const owned = [m, ...Object.values(D.items).filter((x) => x.cost === 3200 && !x.active && ![g, b, r].includes(x.id) && !(x.components || []).includes(m)).slice(0, 11).map((x) => x.id)];
  const c = { sec: 2100, mean: 40000, souls: 40000, purse: 3200, foes: [] }, of = (sections, promised) => ({ ...E.newState({ ...build, heroId: 35, sections }), owned, slots: 12, plan: promised });
  assert.equal(plan(of([section('Late', [b, r]), section('Category 4', [g], { extra: true })], [r]), c).sell, null);
  // "Pick 1" is done: what is left of it is no main item any more, and the reason does not name that part.
  const s = of([section('Late pick 1', [owned[1], b], { max: 1 }), section('Category 4', [g, b], { extra: true })], []), q = plan(s, c);
  assert.ok(!q.near); const said = P.overlay(plan, s, D, K, E, E.recommend(s, D, K), c).next.reason; assert.ok(!said.includes('Late pick 1'), said);
});
