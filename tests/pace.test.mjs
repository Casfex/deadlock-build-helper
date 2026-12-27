import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), P = r('../data/pace.js'), H = r('../data/damage.js'), M = r('../js/pace.js'), E = r('../js/engine.js'), { makeCoach } = r('../js/coach.js');
const best = P.heroes[19].best, at = (t) => { const k = P.minutes.findIndex((m) => m >= t), a = k ? P.minutes[k - 1] : 0, v = k ? best.souls[k - 1] : 0; return v + (best.souls[k] - v) * (t - a) / (P.minutes[k] - a); };
/** A match of 36 minutes that follows good players, times f(minute). */
const report = (o = {}, f = () => 1) => ({ id: 1, heroId: 19, minutes: 36, at: [], hurt: best.hurt.slice(), souls: Array.from({ length: 36 }, (_, i) => [i + 1, at(i + 1) * f(i + 1), at(i + 1)]), ...o });

test('the numbers cover every hero and only known items', () => {
  for (const id of Object.keys(D.heroes)) { const h = P.heroes[id]; assert.ok(h.n > 5000 && h.best.damage > h.usual.damage, id); h.usual.souls.reduce((a, b) => { assert.ok(b > a, id); return b; }, 0); assert.ok(H[id]); }
  for (const m of Object.values(H)) for (const i of Object.keys(m)) assert.ok(D.items[i], i);
});
test('keeping up costs nothing, falling behind and dying in one part is found there', () => {
  assert.equal(M.analyse(report(), P).worst, null);
  const dead = M.analyse(report({ at: [10, 12, 14, 16, 18] }), P).worst; assert.equal(dead.part, 1); assert.ok(dead.deathPoints > 5 && dead.soulPoints < 1);
  const poor = M.analyse(report({}, (t) => (t < 20 ? 1 : 1 - (Math.min(t, 30) - 20) * .03)), P).worst; assert.equal(poor.part, 2); assert.ok(poor.behind > 5000);
  assert.match(M.lines(report({ at: [10, 12, 14, 16, 18] }), P, 'Shiv')[0][1], /^Minute 9 to 20: you died 5 times, they \d\.\d\. That costs about \d+ points/);
});
test('old reports, short ones and holes give nothing instead of nonsense', () => {
  assert.equal(M.analyse({ heroId: 19, minutes: 30, deaths: [] }, P), null); assert.deepEqual(M.lines({ heroId: 19, minutes: 30, deaths: [] }, P, 'Shiv'), []);
  assert.deepEqual(M.analyse(report({ souls: [[1, 500, 500]] }), P).parts, []); assert.equal(M.plan([], P), null); assert.equal(M.progress([], P), null);
});
test('too few damage items is found, and comes first as the tip', () => {
  const low = report({ hurt: [0, 0, 24] }), x = M.analyse(low, P); assert.equal(x.damage.cost[0], 20); assert.match(M.lines(low, P, 'Shiv')[1][1], /costs about 20% damage and 25% kills/);
  const next = (o) => M.join(o, P, 'Shiv', [['What killed you', 'a'], ['Next time', 'Buy spirit resist earlier.']]).at(-1)[1]; assert.match(next(low), /gun or spirit items first/); assert.match(next(report()), /resist/);
  assert.equal(M.analyse(report({ hurt: [best.hurt[0] - 20, null, null] }), P).damage, null);
  const p = M.plan([low, low, report()], P); assert.equal(p.kind, 'items'); assert.match(p.text, /2 of your last 3 matches/); assert.equal(M.plan([low, low], P), null);
  const d = M.plan([1, 2, 3].map(() => report({ at: [21, 23, 25, 27] })), P); assert.deepEqual([d.kind, d.part, d.minute], ['deaths', 2, 19]);
});
test('progress says after three matches with the tip whether it helps', () => {
  const tip = { part: 2, kind: 'deaths' }, bad = report({ at: [21, 23, 25, 27, 28] }), good = report({ tip });
  assert.match(M.progress([good, bad, bad, bad], P).text, /1 so far/); assert.match(M.progress([good, good, good, bad, bad, bad], P).text, /^It gets better/);
  assert.match(M.progress([1, 2, 3].map(() => ({ ...bad, tip })).concat([good, good, good].map((x) => ({ ...x, tip: null }))), P).text, /^It does not help yet/);
});
test('the coach keeps souls and deaths by the minute, gives your tip once and warns once that dying costs more', () => {
  let t = 1e9; const c = makeCoach(D, () => t * 1000), said = [], texts = new Set(); let last;
  for (let m = 0; m < 32; m += 1 / 12) { t += 5; last = c.step({ shop: false, damage: null }, { says: [], state: { enemies: [], owned: [], build: { name: 'b' } }, me: 19, purse: 0, minute: m, dead: m > 20 && m < 20.5, away: 0, lost: 0, pace: { mine: 1000 * m, average: 1000 * m }, plan: { minute: 8, text: 'TIP', say: 'Tip.', part: 1, kind: 'souls' } }, null); if (last.say) said.push([Math.round(m), last.say]); if (last.message) texts.add(last.message.text); }
  assert.deepEqual(said, [[8, 'Tip.'], [25, 'Dying costs more from now on. Stay with your team.']]); assert.ok(texts.has('TIP'));
  assert.equal(last.report.at.length, 1); assert.ok(Math.abs(last.report.at[0] - 20) < .3); assert.ok(last.report.souls.length > 50); assert.deepEqual(last.report.tip, { part: 1, kind: 'souls' });
});
test('a counter for defence waits while you have too few damage items, unless it keeps killing you', () => {
  const VEST = 1235347618, vit = Object.values(D.items).filter((i) => i.slot === 'vitality' && i.tier < 5 && !i.active), SHIELD = 805079544, gun = Object.values(D.items).filter((i) => i.slot === 'weapon' && i.cost === 1600 && !(i.components || []).length).map((i) => i.id);
  const K = { ...r('../data/knowledge.js'), own: { 17: { [SHIELD]: 5 } }, foe: {}, when: [], aim: { 17: [80, 80, 80] } };
  const b = { id: 1, name: 'x', heroId: 17, source: 'online', sections: [{ name: 'Core', note: '', phase: 'early', role: 'core', max: null, min: 0, ordered: true, items: gun.filter((i) => i !== VEST).slice(0, 5) }, { name: 'Extra', note: '', phase: 'early', role: 'situational', max: null, min: 0, ordered: false, items: [SHIELD] }] };
  assert.equal(D.items[SHIELD].slot, 'vitality');
  const go = (owned, k = K, more = {}) => E.recommend({ ...E.newState(b), enemies: [13, 1, 2, 3, 4, 6].map((heroId, i) => ({ heroId, fed: i ? 0 : 2, lane: false })), owned, phase: 'mid', ...more }, D, k).next.itemId;
  const soft = vit.filter((i) => i.cost === 1600 && !(i.components || []).length && !K.threats.gun.items.includes(i.id)).slice(0, 1).map((i) => i.id), core = b.sections[0].items;
  assert.notEqual(go([...soft, core[0]]), SHIELD); assert.equal(go([...soft, core[0]], { ...K, aim: undefined }), SHIELD, 'without the numbers it works as before');
  assert.equal(go(core.slice(0, 4)), SHIELD, 'enough damage: the counter goes first');
});
