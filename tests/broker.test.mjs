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

test('says which free tier waits, from the match clock', () => {
  const { minutesSince } = require('../js/auto.js'), day = Date.UTC(2026, 11, 24);
  assert.deepEqual([null, 0, 6.9, 7, 10.9, 11.1, 14, 21.5, 28, 40].map((m) => B.ready(m, day)), [null, null, null, 1, 1, null, 2, 3, 4, null]);
  assert.equal(B.ready(7, Date.UTC(2026, 11, 26)), null); // the Broker has left
  assert.deepEqual([B.here(day), B.here(Date.UTC(2026, 11, 26))], [true, false]);
  assert.equal(minutesSince('12/25 03:27:12', new Date(2026, 11, 25, 3, 34, 12)), 7);
  assert.equal(minutesSince('12/31 23:58:00', new Date(2027, 0, 1, 0, 5, 0)), 7);
  assert.equal(minutesSince(null), null);
  const { makeCoach } = require('../js/coach.js'); let t = 1e6;
  const c = makeCoach(DATA, () => t * 1000), look = (broker) => { t += 5; return c.step({ shop: false, damage: null }, { says: [], state: { enemies: [], owned: [], build: { name: 'b' } }, me: 17, purse: 0, dead: false, away: 0, lead: 1, teamLead: 1, souls: 9000, broker }, null); };
  assert.equal(look(null).message, null);
  const first = look(1); assert.match(first.message.text, /Broker has a free tier 1 item/); assert.equal(first.ring, true);
  assert.equal(look(1).ring, false); // one sound
  assert.equal(look(null).message, null); // "Got it"
});
