import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const DATA = require('../data/game-data.js'), KNOW = require('../data/knowledge.js'), P = require('../data/playstyle.js'), E = require('../js/engine.js');
const id = (n) => { const it = Object.values(DATA.items).find((x) => x.name === n); assert.ok(it, n); return it.id; };
const sec = (name, phase, ...items) => ({ name, note: '', phase, role: 'core', max: null, min: 0, ordered: false, items: items.map(id) });
const talon = { heroId: 17, name: 'x', sections: [sec('Early', 'early', 'Extra Charge', 'Mystic Burst'), sec('Mid Game', 'mid', 'Tankbuster', 'Rapid Recharge', 'Boundless Spirit', 'Superior Cooldown'), sec('Late', 'late', 'Mystic Reverb', 'Transcendent Cooldown')] };

test('counters that push you into the late stage do not skip the big mid items', () => {
  const s = { ...E.newState(talon), owned: ["Enchanter's Emblem", 'Dispel Magic', 'Tankbuster', 'Spirit Resilience', 'Rapid Recharge', 'Metal Skin'].map(id) };
  const mid = [id('Boundless Spirit'), id('Superior Cooldown')];
  s.owned.push(id('Plated Armor')); assert.equal(E.phaseOf(s, DATA), 'late');
  const r = E.recommend(s, DATA, KNOW); assert.ok(mid.includes(r.next.itemId)); assert.match(r.next.reason, /^You still miss this from "Mid Game"/);
  const done = E.recommend({ ...s, owned: [...s.owned, ...mid] }, DATA, KNOW).next; // cheap early items stay behind
  assert.ok([id('Mystic Reverb'), id('Transcendent Cooldown')].includes(done.itemId));
  assert.ok(!mid.includes(E.recommend({ ...s, phase: 'late' }, DATA, KNOW).next.itemId));
});
test('the early part is finished before the mid items, unless what is left does badly on your hero', () => {
  const b = { ...talon, sections: [sec('Early', 'early', 'Stamina Mastery'), ...talon.sections.slice(1)] };
  const go = (k, more) => E.recommend({ ...E.newState(b), owned: ['Spirit Resilience', "Enchanter's Emblem", 'Dispel Magic'].map(id), ...more }, DATA, k).next.itemId, own = (n) => ({ ...KNOW, own: { [talon.heroId]: { [id('Stamina Mastery')]: n } }, foe: {}, when: [] });
  assert.equal(go(KNOW), id('Stamina Mastery')); assert.equal(go(own(1)), id('Stamina Mastery'));
  assert.equal(go(own(0)), id('Tankbuster')); assert.equal(go(KNOW, { phase: 'mid' }), id('Tankbuster'), 'you chose the mid part yourself');
  // What it goes past is named, so the page can say why. Not when you chose the part yourself, own it, skipped it, or have enough of a "choose" part.
  const S = id('Stamina Mastery'), past = (k, more, build = b) => E.recommend({ ...E.newState(build), owned: ['Spirit Resilience', "Enchanter's Emblem", 'Dispel Magic'].map(id), ...more }, DATA, k).passedOver;
  assert.deepEqual(past(own(0)), [S]); assert.deepEqual(past(own(1)), []); assert.deepEqual(past(own(0), { phase: 'mid' }), []); assert.deepEqual(past(own(0), { skipped: [S] }), []);
  assert.deepEqual(past(own(0), { owned: [] }), [], 'still early');
  const choose = { ...b, sections: [{ ...sec('Choose 1', 'early', 'Extra Charge', 'Stamina Mastery'), max: 1 }, ...b.sections.slice(1)] };
  assert.deepEqual(past(own(0), { owned: ['Extra Charge', 'Spirit Resilience', "Enchanter's Emblem", 'Dispel Magic'].map(id) }, choose), []);
});
test('every hero gets a style and three stages, and the hero text only fits its own kind of build', () => {
  for (const h of Object.keys(DATA.heroes)) { const t = P.guide({ heroId: Number(h), sections: [] }, DATA, KNOW); for (const k of ['style', 'early', 'mid', 'late']) assert.ok(t[k]); }
  assert.equal(P.guide(talon, DATA, KNOW), P.HEROES[17]);
  assert.equal(P.guide({ heroId: 17, sections: [sec('a', 'early', 'Rapid Rounds')] }, DATA, KNOW), P.ROLES.far);
});
test('right now follows your purse, strong enemies and what kills you', () => {
  const base = { state: { enemies: [], problems: {} }, next: { itemId: id('Boundless Spirit'), pay: 6400 }, purse: null };
  assert.deepEqual(P.rightNow(base, DATA, KNOW), []);
  const t = P.rightNow({ ...base, purse: 8627, state: { enemies: [{ heroId: 2, fed: 1 }, { heroId: 76, fed: 2 }], problems: { spirit: true } } }, DATA, KNOW);
  assert.equal(t.length, 3); assert.match(t[0], /8,627 souls. Buy Boundless Spirit/); assert.match(t[1], /^Graves is very fed/); assert.match(t[2], /^Spirit damage/);
});

test('every active item in the shop says when to use it, and no other item does', () => {
  const need = Object.values(DATA.items).filter((i) => i.active && i.tier < 5).map((i) => i.id).sort(), have = Object.keys(P.WHEN).map(Number).sort();
  assert.deepEqual(have, need);
  // The name behind each tip is the item it belongs to.
  const source = readFileSync(new URL('../data/playstyle.js', import.meta.url), 'utf8');
  for (const [, key, tip, name] of source.matchAll(/^ {4}(\d+): '(.+)', \/\/ (.+)$/gm)) {
    assert.equal(DATA.items[key].name, name); assert.equal(P.WHEN[key], tip); assert.ok(tip.length <= 140, name);
  }
});
