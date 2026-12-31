import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const K = require('../data/knowledge.js');
const build = JSON.parse(readFileSync(new URL('../data/default-build.json', import.meta.url), 'utf8'));
const dataPath = fileURLToPath(new URL('../data/game-data.js', import.meta.url));
const D = existsSync(dataPath) ? require(dataPath) : null;
const skip = D ? false : 'data/game-data.js not generated yet';

const THREATS = ['gun', 'spirit', 'healing', 'cc', 'burst', 'mobile', 'tank'];
const TRAITS = ['healing', 'cc', 'burst', 'mobile', 'tank'];
// Lane sustain, not an answer to any threat.
const NOT_A_COUNTER = [2829638276]; // Extra Regen

test('threat keys are exactly the contract keys', () => {
  assert.deepEqual(Object.keys(K.threats).sort(), [...THREATS].sort());
});

test('heroes have a valid damage type and unique valid traits', () => {
  for (const [id, h] of Object.entries(K.heroes)) {
    assert.ok(['gun', 'spirit', 'mixed'].includes(h.damage), `hero ${id}: ${h.damage}`);
    assert.equal(new Set(h.traits).size, h.traits.length, `hero ${id}: duplicate trait`);
    for (const t of h.traits) assert.ok(TRAITS.includes(t), `hero ${id}: ${t}`);
  }
});

test('every threat item is unique and has a short why', () => {
  for (const [key, t] of Object.entries(K.threats)) {
    assert.ok(t.label, key);
    assert.equal(new Set(t.items).size, t.items.length, `${key}: duplicate item`);
    assert.deepEqual(Object.keys(t.why).sort(), t.items.map(String).sort(), key);
    for (const [id, why] of Object.entries(t.why)) {
      assert.ok(why.length > 0 && why.length < 70, `${key} ${id}: why is ${why.length} chars`);
    }
  }
});

test('the default build can answer every threat', () => {
  const inBuild = new Set(build.sections.flatMap((s) => s.items));
  for (const [key, t] of Object.entries(K.threats)) {
    assert.ok(t.items.some((id) => inBuild.has(id)), `${key}: no item in the default build`);
  }
});

test('every counter item in the default build answers a threat', () => {
  const known = new Set(Object.values(K.threats).flatMap((t) => t.items));
  const missing = build.sections
    .filter((s) => s.role !== 'core')
    .flatMap((s) => s.items)
    .filter((id) => !known.has(id) && !NOT_A_COUNTER.includes(id));
  assert.deepEqual(missing, []);
});

test('hero list matches the game data', { skip }, () => {
  assert.deepEqual(Object.keys(K.heroes).sort(), Object.keys(D.heroes).sort());
});

test('answers to one hero are real heroes and shop items, with a short why', { skip }, () => {
  for (const [hero, items] of Object.entries(K.only)) for (const [id, why] of Object.entries(items)) {
    assert.ok(D.heroes[hero] && D.items[id] && D.items[id].tier < 5, `${hero} ${id}`);
    assert.ok(why.length > 0 && why.length < 70, `${hero} ${id}`);
  }
});

test('every threat item is in the shop', { skip }, () => {
  for (const [key, t] of Object.entries(K.threats)) {
    for (const id of t.items) assert.ok(D.items[id], `${key}: ${id} not in the shop data`);
  }
});
