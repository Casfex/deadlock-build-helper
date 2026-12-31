import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DATA = require('../data/game-data.js');
const KNOW = require('../data/knowledge.js');
const ENGINE = require('../js/engine.js');
const { makeDrawn, withBuild, makeNewest, against, startWith, hurtWhy, makeReader, repeats, stillOpen, tooMany, nameHas, ofHero, onlyExtra, extraName } = require('../js/app.js');
const R = makeReader(DATA, KNOW, ENGINE);

const EXTRA = 968099481, IMPROVED = 7409189; // Extra Spirit is a component of Improved Spirit
const start = () => ENGINE.newState(DATA.defaultBuild);
const reload = (state, undo = []) => R.readMatch(R.writeMatch(state, undo));

test('buy history survives save and load, so "Never bought it" gives the component back', () => {
  const s = ENGINE.buy(ENGINE.buy(start(), EXTRA, DATA), IMPROVED, DATA);
  const back = reload(s).state;
  assert.deepEqual(back.history, s.history);
  assert.deepEqual(ENGINE.undoBuy(back, IMPROVED).owned, [EXTRA]);
});

test('undo steps keep their history too', () => {
  const s = ENGINE.buy(ENGINE.buy(start(), EXTRA, DATA), IMPROVED, DATA);
  const { undo } = reload(start(), [{ text: 'Sold', state: s }]);
  assert.deepEqual(undo[0].state.history, s.history);
});

test('advice is the same before and after a reload, all through a match', () => {
  const haze = Object.values(DATA.heroes).find((h) => h.name === 'Haze').id;
  let s = { ...start(), enemies: [{ heroId: haze, fed: 2, lane: true }], problems: { spirit: true, healing: true } };
  let steps = 0;
  for (let next; (next = ENGINE.recommend(s, DATA, KNOW).next) && steps < 60; steps++) {
    s = steps % 5 === 4 ? ENGINE.skip(s, next.itemId) : ENGINE.buy(s, next.itemId, DATA);
    const back = reload(s).state;
    assert.deepEqual(back, s);
    assert.deepEqual(ENGINE.recommend(back, DATA, KNOW), ENGINE.recommend(s, DATA, KNOW));
  }
  assert.ok(steps > 10);
});

test('broken history entries are dropped, good ones stay', () => {
  const s = ENGINE.buy(start(), EXTRA, DATA);
  const good = s.history[0];
  s.history = [null, 5, { itemId: 'x' }, { itemId: 123 }, { itemId: IMPROVED, consumed: [EXTRA, 'a', 1], skipped: 'yes' }, good];
  assert.deepEqual(reload(s).state.history, [{ itemId: IMPROVED, consumed: [EXTRA], skipped: false }, good]);
  assert.deepEqual(reload({ ...s, history: 'no' }).state.history, []);
});

test('unreadable saves are reported, missing ones are not', () => {
  for (const text of ['{bad', '5', '[]', '{}', '{"state":{"build":5}}']) assert.equal(R.readMatch(text).bad, true, text);
  assert.equal(R.readMatch('null').bad, false);
  assert.equal(reload(start()).bad, false);
});

test('unknown items, heroes, problems and phases are dropped', () => {
  const s = reload({ ...start(), owned: [EXTRA, EXTRA, 1, 'x'], enemies: [{ heroId: 1, fed: 9 }, { heroId: 1 }, { heroId: 99999 }, null], problems: { gun: true, nope: true }, phase: 'x' }).state;
  assert.deepEqual(s.owned, [EXTRA]);
  assert.deepEqual(s.enemies, [{ heroId: 1, fed: 0, lane: false }]);
  assert.deepEqual(s.problems, { gun: true });
  assert.equal(s.phase, 'auto');
});

test('the description is hidden only when the reason already says it', () => {
  assert.equal(repeats('A good first buy from "Early": +18 Spirit Power and +1.5 Out of Combat Regen.', '+18 Spirit Power and +1.5 Out of Combat Regen.'), true);
  assert.equal(repeats('Upgrades your Extra Spirit.', '+18 Spirit Power and +1.5 Out of Combat Regen.'), false);
  assert.equal(repeats('Any reason', ''), true);
});

test('a build counts as finished only when nothing is left to buy', () => {
  const all = [...new Set(DATA.defaultBuild.sections.flatMap((x) => x.items))];
  let s = start();
  assert.equal(stillOpen(s, DATA).length, all.length);
  s = ENGINE.buy(s, IMPROVED, DATA);
  assert.ok(!stillOpen(s, DATA).includes(EXTRA), 'a component of an owned item is not left');
  assert.ok(stillOpen(s, DATA).length > 0);
  s = { ...s, sold: all.slice(0, 10), skipped: all.slice(10) };
  assert.deepEqual(stillOpen(s, DATA), []);
});
test('more active items than the game allows gives a warning', () => {
  const on = Object.values(DATA.items).filter((i) => i.active).map((i) => i.id), off = Object.values(DATA.items).filter((i) => !i.active).map((i) => i.id);
  assert.equal(tooMany([...on.slice(0, 4), ...off.slice(0, 8)], DATA, 4), '');
  assert.match(tooMany(on.slice(0, 5), DATA, 4), /5 active items, but the game allows 4/);
  assert.deepEqual([ENGINE.activeLimit(null), ENGINE.activeLimit({ maxActive: 5 })], [4, 5]);
});
test('search does not mind spaces, signs and capitals', () => {
  for (const [name, q] of [['Mo & Krill', 'mo k'], ['Metal Skin', 'metalskin'], ["Enchanter's Emblem", 'enchanters'], ['High-Velocity Rounds', 'high velocity'], ['Haze', '']]) assert.ok(nameHas(name, q), q);
  assert.ok(!nameHas('Metal Skin', 'haze'));
});

test('what is hurting you comes with the reason', () => {
  const why = (from, marked = false, died = false, triggered = true) => hurtWhy({ triggered, from }, marked, died, (id) => 'ABC'[id]);
  assert.equal(why([0]), 'A is strong');
  assert.equal(why([0, 1]), 'A and B are strong');
  assert.equal(why([0, 1, 2]), 'A, B and more are strong');
  assert.equal(why([0], true, true), 'Killed you. A is strong');
  assert.equal(why([], true), 'Marked by you');
  assert.equal(why([0], false, false, false), '', 'strong, but not enough of it to count');
  assert.equal(hurtWhy(undefined, false, false, String), '');
});

test('a counter says who or what it is for', () => {
  const name = (id) => ({ 7: 'Wraith', 80: 'Silver' })[id], label = (k) => k + ' damage', p = { kind: 'counter', threat: 'tank' };
  assert.equal(against(p, [{ key: 'tank', from: [80, 7] }], name, label), 'Silver');
  assert.equal(against({ ...p, threat: 'gun' }, [{ key: 'gun', from: [7], problem: true }], name, label), 'gun damage', 'it killed you, whoever did it');
  assert.equal(against({ ...p, kind: 'core' }, [{ key: 'tank', from: [80] }], name, label), '');
  assert.equal(against({ kind: 'counter', threat: null }, [], name, label), '');
  assert.equal(against({ ...p, foe: 7 }, [{ key: 'tank', from: [80, 7] }], name, label), name(7), 'an answer to one hero names that hero');
});
test('a big item says which part you can buy first', () => {
  const id = (n) => Object.values(DATA.items).find((i) => i.name === n).id, long = id('Long Range'), fast = id('High-Velocity Rounds'), sharp = id('Sharpshooter');
  const s = { owned: [], skipped: [], build: { sections: [{ items: [sharp, long] }] } };
  assert.equal(startWith(sharp, s, DATA), long);
  assert.equal(startWith(sharp, { ...s, owned: [long] }, DATA), fast);
  assert.equal(startWith(sharp, { ...s, owned: [long, id('Armor Piercer')] }, DATA), null, 'both parts are there or used up');
  assert.equal(startWith(id('Extra Health'), s, DATA), null);
});

test('of two builds that are being looked up, only the one asked for last is used', () => {
  const n = makeNewest(), first = n.ask(), second = n.ask();
  assert.equal(first(), false); assert.equal(n.open(), true); // the older answer comes in first: ignored, and the newer one still counts
  assert.equal(second(), true); assert.equal(n.open(), false);
  const third = n.ask(), fourth = n.ask();
  assert.equal(fourth(), true); assert.equal(third(), false);  // the other way around
  const slow = n.ask();
  assert.equal(slow(true), true); assert.equal(slow(), true);  // only looking does not use it up
  const fifth = n.ask(); n.drop();
  assert.equal(fifth(), false);
});

test('another build keeps your items during a match, and starts clean before one', () => {
  const old = { ...ENGINE.buy(start(), EXTRA, DATA), enemies: [{ heroId: 2, fed: 1, lane: false }], byHand: true }, saved = JSON.stringify(old);
  const build = { ...DATA.defaultBuild, id: 5000 };
  const during = withBuild(old, build, false, ENGINE);
  assert.deepEqual([during.owned, during.enemies.length, during.build.id], [[EXTRA], 1, 5000]);
  const before = withBuild(old, build, true, ENGINE);
  assert.deepEqual([before.owned, before.enemies, before.history, before.build.id, before.byHand], [[], [], [], 5000, undefined]);
  assert.equal(JSON.stringify(old), saved); // the match you had is untouched, so Undo can bring it back
});

test('only builds of the hero you asked for are offered, each once', () => {
  const x = (id, heroId) => ({ build: { id, heroId } });
  assert.deepEqual(ofHero([x(1, 14), null, x(2, 7), x(1, 14), x(3, 14)], 14).map((f) => f.build.id), [1, 3]);
});

test('a part of the page is only drawn again when it changed', () => {
  const same = makeDrawn(), card = (cls, name) => `<article class="card core${cls}"><h3>${name}</h3></article>`;
  assert.equal(same('next', card(' fresh', 'Extra Spirit')), false, 'the first time');
  assert.equal(same('next', card('', 'Extra Spirit')), true, 'the same item, no longer new');
  assert.equal(same('alts', card('', 'Extra Spirit')), false, 'every part has its own memory');
  assert.equal(same('next', card(' fresh', 'Healbane')), false, 'another item');
  assert.equal(same('next', card(' fresh', 'Extra Spirit')), false, 'and back again');
  assert.equal(same('alts', ''), false, 'emptied');
});

test('a part marked as extra stays so after saving, and only true counts', () => {
  const s = start(), [a, b] = s.build.sections, build = { ...s.build, sections: [{ ...a, extra: true }, { ...b, extra: 'yes' }] };
  const back = reload({ ...s, build }).state.build.sections;
  assert.equal(back[0].extra, true); assert.ok(!('extra' in back[1]));
});

test('an item is an extra only when no part with a moment has it', () => {
  const build = { sections: [{ role: 'core', items: [1] }, { role: 'core', extra: true, items: [1, 2] }, { role: 'counter', items: [2, 3] }] };
  assert.deepEqual([1, 2, 3, 4].map((id) => onlyExtra(build, id)), [false, true, false, false]);
  assert.ok(Object.keys(DATA.items).every((id) => !onlyExtra(DATA.defaultBuild, Number(id))));
});

test('an extra part without a real title gets one made from its items', () => {
  const of = (slot, n) => Object.values(DATA.items).filter((i) => i.slot === slot).slice(0, n).map((i) => i.id);
  const name = (title, items) => extraName({ name: title, items }, DATA);
  assert.equal(name('Category 4', of('spirit', 3)), 'Spirit items');
  assert.equal(name('Category 6', [...of('spirit', 3), ...of('weapon', 1)]), 'Mostly spirit items');
  assert.equal(name('', [...of('spirit', 1), ...of('weapon', 1)]), 'Mixed items');
  assert.equal(name('SPIRIT', of('spirit', 3)), '');
});

test('an extra part stays one after a reload', () => {
  const b = DATA.defaultBuild, build = { ...b, sections: b.sections.map((s, i) => (i ? s : { ...s, extra: true })) };
  assert.deepEqual(reload(ENGINE.newState(build)).state.build.sections.map((s) => s.extra), build.sections.map((s) => s.extra));
});

test('the reason for an extra says so, and an item with a moment stays a core item', () => {
  const spirit = Object.values(DATA.items).filter((i) => i.slot === 'spirit' && i.cost === 1600 && i.tier < 5).slice(0, 3).map((i) => i.id);
  const gun = Object.values(DATA.items).find((i) => i.slot === 'weapon' && i.cost === 1600).id;
  const part = (name, phase, items, extra) => ({ name, note: '', phase, role: 'core', max: null, min: 0, ordered: false, items, ...(extra && { extra }) });
  const next = (sections, more) => ENGINE.recommend({ ...ENGINE.newState({ ...DATA.defaultBuild, sections }), phase: 'mid', ...more }, DATA, KNOW).next;
  const extra = part('Category 4', 'mid', spirit, true);
  assert.equal(next([extra]).reason, 'Extra from "Category 4". The build does not say when to buy it, but its price fits the mid game.');
  assert.equal(next([part('Mid Game', 'mid', [gun]), extra], { owned: [gun] }).reason, 'Your mid core items are done, so here is an extra from "Category 4".');
  const both = next([extra, part('Late Game', 'late', spirit)]);
  assert.match(both.reason, /^Core item from "Late Game"/); assert.equal(both.section, 'Late Game');
});
