import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url), DATA = require('../data/game-data.js'), KNOW = require('../data/knowledge.js'), ENGINE = require('../js/engine.js');
const { entries, split, tags, filters, byPhase, about, focus } = require('../js/strongest.js'), { makeReader, isOwn, renew, ownPick } = require('../js/app.js');
const { cleanBuild, readMatch, writeMatch } = makeReader(DATA, KNOW, ENGINE);
const text = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

const [A, B] = Object.values(DATA.items).filter((i) => i.tier < 5).map((i) => i.id);
const section = (phase, items = [A]) => ({ name: phase, note: '', phase, role: 'core', max: null, min: 0, ordered: true, items });
const entry = (heroId, win, more = {}) => ({ heroId, win, sure: 1, base: 50, matches: 900, unsure: false, kind: 'own', easy: null, why: [A],
  build: { id: -heroId, name: 'Strongest items', heroId, source: 'builtin', sections: [section('early')] }, ...more });
const read = (list) => entries({ list }, cleanBuild, DATA.heroes);

test('entries that cannot be loaded are left out', () => {
  const twice = entry(1, 40), other = { ...entry(2, 52), build: entry(3, 1).build }, gone = { ...entry(4, 52), build: { ...entry(4, 1).build, sections: [section('early', [12345])] } };
  assert.deepEqual(read([entry(1, 54), twice, other, gone, entry(99999, 60), null, { heroId: 6 }]).map((x) => [x.heroId, x.win]), [[1, 54]]);
  for (const bad of [undefined, null, {}, { list: 5 }]) assert.deepEqual(entries(bad, cleanBuild, DATA.heroes), []);
});
test('best first with a number, the unsure ones apart', () => {
  const { ranked, unsure } = split(read([entry(1, 51), entry(2, 58, { unsure: true }), entry(3, 54)]));
  assert.deepEqual(ranked.map((x) => [x.rank, x.heroId]), [[1, 3], [2, 1]]);
  assert.deepEqual(unsure.map((x) => [x.rank, x.heroId]), [[undefined, 2]]);
});
test('labels: new needs a report, easy needs a known number', () => {
  const x = entry(1, 50);
  assert.equal(tags(x, new Set()).new, false);
  assert.equal(tags(x, new Set([2])).new, true);
  assert.equal(tags(x, new Set([1])).new, false);
  assert.deepEqual([null, undefined, 0.9, 1, 2.5].map((easy) => tags({ ...x, easy }, new Set()).easy), [false, false, false, true, true]);
});
test('a filter that would be empty is hidden, and with nothing to choose there is none', () => {
  const list = [entry(1, 50), entry(2, 50, { easy: 2 })], keys = (l, p) => filters(l, new Set(p)).map(([k]) => k);
  assert.deepEqual(keys(list, [1]), ['all', 'new', 'easy']);
  assert.deepEqual(keys(list, []), ['all', 'easy']);
  assert.deepEqual(keys(list, [1, 2]), ['all', 'easy']);
  assert.deepEqual(keys(list.slice(0, 1), []), []);
});
test('items per phase, in the order of the build', () => {
  const build = { sections: [section('late'), section('early', [B]), section('early', [A])] };
  assert.deepEqual(byPhase(build).map((p) => [p.phase, p.parts.map((s) => s.items[0])]), [['early', [B, A]], ['late', [A]]]);
});
test('the line on top says patch, dates and matches', () => {
  assert.match(about({ patch: '2026-11-29', from: '2026-11-30', to: '2026-12-25', matches: 12345 }), /^Patch of 29 November 2026\. Based on 12,345 real matches from 30 November to 25 December\. /);
  assert.match(about({}), /^Based on real matches\. /);
});
test('an own build survives saving and loading, and a saved one takes over the newest version', () => {
  const [x] = read([entry(13, 54)]), back = readMatch(writeMatch({ ...ENGINE.newState(x.build), byHand: true }, [])).state;
  assert.deepEqual([back.build.id, back.build.source, back.byHand], [-13, 'builtin', true]);
  assert.deepEqual([x.build, { id: 13 }, DATA.defaultBuild, { id: null }].map(isOwn), [true, false, false, false]);
  const now = { ...x.build, name: 'newer' }, online = { id: 13, name: 'online' };
  assert.deepEqual(renew([x.build, online], { list: [{ build: now }, { build: { id: 13, name: 'no' } }] }), [now, online]);
  assert.deepEqual(renew([x.build], undefined), [x.build]);
  assert.deepEqual(renew([x.build], { list: [null, {}] }), [x.build]);
});
test('everything the page loads is packed into the app', () => {
  const page = text('index.html'), packed = text('src-tauri/build.rs');
  for (const [, file] of page.matchAll(/<script src="([^"]+)"/g)) assert.ok(packed.includes('"' + file + '"'), file);
});

test('what a build is built around follows from its items', () => {
  const IMBUE = require('../data/imbue.js'), id = (name) => Object.values(DATA.items).find((i) => i.name === name && i.tier < 5).id;
  const of = (names, more = {}) => focus({ ...entry(13, 50).build, sections: [section('early', names.map(id))], ...more }, DATA, IMBUE);
  assert.equal(of(['Rapid Rounds', 'Lucky Shot', 'Extra Spirit']).kind, 'gun');
  assert.equal(of(['Lucky Shot', 'Boundless Spirit']).kind, 'both');
  assert.equal(of(['Extra Spirit', 'Boundless Spirit']).kind, 'all');
  assert.equal(of(['Lightning Scroll', "Diviner's Kevlar"]).kind, 'ultimate');
  assert.equal(of(['Melee Charge', 'Spirit Strike', 'Melee Lifesteal', 'Lifestrike']).kind, 'melee');
  const pair = ['Compress Cooldown', 'Mystic Expansion'], on = (a, b) => ({ imbue: { [id(pair[0])]: a, [id(pair[1])]: b } });
  assert.deepEqual([of(pair, on(5, 5)).kind, of(pair, on(5, 5)).ability], ['one', 5]);
  assert.equal(of(pair, on(5, 6)).kind, 'all', 'spread over two abilities');
  assert.equal(of(['Extra Spirit', 'Indomitable']).alive, true);
  assert.equal(focus({ ...entry(13, 50).build, sections: [] }, DATA, IMBUE), null);
});

test('a build of our own that you picked last goes before the one of the game', () => {
  const own = { id: -13, heroId: 13 }, online = { id: 500, heroId: 13 }, other = { id: 600, heroId: 2 };
  assert.equal(ownPick([other, own, online], 13), own);
  assert.equal(ownPick([online, own], 13), null, 'you picked an online one after it');
  assert.equal(ownPick([own], 2), null);
});
