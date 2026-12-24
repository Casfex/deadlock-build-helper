import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const DATA = require('../data/game-data.js'), KNOW = require('../data/knowledge.js'), B = require('../data/broker.js');
const id = (n) => { const it = Object.values(DATA.items).find((x) => x.name === n); assert.ok(it, n); return it.id; };
const hero = (n) => Object.values(DATA.heroes).find((x) => x.name === n).id;
const build = (h, ...items) => ({ heroId: hero(h), sections: [{ role: 'core', items: items.map(id) }] });
const best = (b) => B.pick(b, DATA, KNOW).map((t) => t.items.map((i) => i.name));

test('a headshot gun build gets gun items', () => {
  const t = best(build('Holliday', 'Headshot Booster', 'Rapid Rounds', 'Sharpshooter', 'Lucky Shot', 'Dispel Magic'));
  assert.deepEqual(t.map((x) => x[0]), ['Hand Warmers', 'Snowblind', "New Year's Countdown", 'Deep Freeze Rounds']);
  assert.ok(!t[3].includes('Second Helpings'));
});
test('a long range spirit build and a close one differ', () => {
  const far = best(build('Grey Talon', 'Mystic Burst', 'Improved Spirit', 'Boundless Spirit'));
  const near = best(build('Shiv', 'Decay', 'Spirit Lifesteal', 'Torment Pulse', 'Spirit Resilience'));
  assert.equal(far[1][0], 'Wish You Were Here'); assert.equal(near[1][0], 'Advent Calendar');
  assert.ok(near[3].includes('Eight Maids a-Milking')); assert.ok(!far[3].includes('Eight Maids a-Milking'));
});
test('every hero gets three different items in each tier, also without a usable build', () => {
  for (const h of Object.keys(DATA.heroes)) for (const t of B.pick({ heroId: Number(h), sections: [] }, DATA, KNOW)) {
    assert.equal(new Set(t.items.map((i) => i.name)).size, 3); assert.ok(t.items.every((i) => Number.isFinite(i.score) && i.why));
  }
});
