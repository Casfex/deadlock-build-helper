import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { compare, find, fits, held, zero } from '../sim/real.mjs';
import { isMine } from '../sim/review.mjs';

const D = createRequire(import.meta.url)('../data/game-data.js');
const LEFT = Object.keys(D.heroes).slice(0, 6).map(Number), RIGHT = Object.keys(D.heroes).slice(6, 12).map(Number), ME = LEFT[2];
const id = (name) => Object.values(D.items).find((i) => i.name === name).id, name = (i) => D.items[i].name;
const PART = id('Extra Spirit'), UP = id('Improved Spirit'), [A, B, C, F] = Object.values(D.items).filter((i) => i.cost === 800 && !i.components.length && i.id !== PART).map((i) => i.id);
const DAY = '2026-12-25 20.00.00', START = new Date(2026, 11, 25, 20, 0, 0).getTime() / 1000, AT = 20 * 3600;
const row = (item_id, game_time_s, sold_time_s = 0) => ({ item_id, game_time_s, sold_time_s });
const match = (items) => ({ match_id: 7, start_time: new Date(START * 1000).toISOString().slice(0, 19).replace('T', ' '), duration_s: 1800,
  players: [...LEFT.map((h) => [h, 'Team1']), ...RIGHT.map((h) => [h, 'Team0'])].map(([hero_id, team]) => ({ hero_id, team, items: hero_id === ME ? items : [] })) });

/** A look every 4 seconds. owned(t) = what is on the list then, hand = items you marked yourself. */
function log(owned, { from = 0, to = 600, hand = [], hole = [0, 0], ...more } = {}) {
  const looks = []; let before = [];
  for (let t = from; t <= to; t += 4) {
    if (t > hole[0] && t < hole[1]) continue;
    const now = owned(t), clock = new Date((START + t) * 1000).toTimeString().slice(0, 8);
    const says = [now.filter((i) => looks.length && !before.includes(i) && !hand.includes(i)).map(name)].filter((v) => v.length).map((v) => 'Saw you buy ' + v.join(', '))
      .concat(before.filter((i) => !now.includes(i) && !(i === PART && now.includes(UP))).map((i) => 'No longer in your item bar: ' + name(i)));
    looks.push({ t: clock, at: AT + t, left: LEFT.map((h) => [h, 0.8]), right: RIGHT.map((h) => [h, 0.8]), me: ME, dead: false, says, owned: now, items: now.length ? now : [F], maybe: [], start: '12/25 20:00:00', ...more });
    before = now;
  }
  return looks;
}
const check = (items, looks) => { const m = match(items); return compare(looks, DAY, m, m.players.find((p) => p.hero_id === ME), D, isMine); };
const after = (...list) => (t) => list.filter(([, from, to = Infinity]) => t >= from && t < to).map(([i]) => i);

test('purchases that were seen, missed and never made', () => {
  const r = check([row(A, 100), row(B, 200), row(999, 210), row(C, 300)], log(after([A, 104], [C, 320], [F, 400])));
  assert.deepEqual([r.bought, r.seen.map((x) => x.id), r.missed.map((x) => x.id), r.never.map((x) => x.id)], [3, [A, C], [B], [F]]);
  assert.deepEqual([r.clock, r.delays.map((d) => d.seconds), r.worst.id], ['log', [4, 20], C]);
  assert.equal(r.missed[0].at, AT + 200);
});
test('an upgrade uses up its part, and a part you had for a moment is not a miss', () => {
  const items = [row(PART, 100, 200), row(UP, 200)];
  assert.deepEqual(held({ items }, D).map((h) => [h.from, h.to, h.sold]), [[100, 200, false], [200, Infinity, false]]);
  assert.deepEqual(held({ items: [row(PART, 100), row(UP, 200)] }, D)[0].to, 200);
  let r = check(items, log(after([PART, 104, 204], [UP, 204]))); assert.deepEqual([r.seen.length, r.missed.length, r.sold], [2, 0, 0]);
  r = check([row(PART, 197, 200), row(UP, 200)], log(after([UP, 204]))); assert.deepEqual([r.bought, r.brief, r.missed.length], [1, 1, 0]);
});
test('sold items: noticed, not noticed, and taken off while you still had them', () => {
  let r = check([row(A, 100, 300), row(B, 120, 320)], log(after([A, 104, 312], [B, 124]))); assert.deepEqual([r.sold, r.soldSeen, r.soldWrong.length], [2, 1, 0]);
  r = check([row(A, 100)], log(after([A, 104, 200], [A, 240]))); assert.deepEqual([r.soldWrong.map((w) => w.id), r.again.map((w) => w.id), r.never.length, r.seen.length], [[A], [A], 0, 1]);
});
test('what happened while the app was not watching does not count', () => {
  let r = check([row(A, 100), row(B, 200, 280), row(C, 400)], log(after([A, 104], [C, 404]), { hole: [150, 290] })); assert.deepEqual([r.bought, r.unwatched, r.missed.length], [2, 1, 0]);
  r = check([row(A, 100), row(B, 400)], log(after([A, 300], [B, 404]), { from: 300 })); assert.deepEqual([r.bought, r.unwatched, r.delays.map((d) => d.seconds)], [1, 1, [4]], 'started later');
  r = check([row(A, 200)], log(after([A, 320]), { hole: [150, 316] })); assert.deepEqual([r.seen.length, r.delays.length], [1, 0], 'seen, but late because the app could not look');
});
test('marked by hand is not seen by the app', () => {
  const r = check([row(A, 100), row(B, 200)], log(after([A, 92], [B, 204]), { hand: [A] })); assert.deepEqual([r.hand.map((x) => x.id), r.seen.map((x) => x.id), r.missed.length], [[A], [B], 0]);
});
test('without the match clock the fastest purchases tell the time; a quick look knows it better', () => {
  const looks = log(after([A, 134], [B, 234], [C, 334], [F, 454]), { start: undefined }), r = check([row(A, 100), row(B, 200), row(C, 300), row(F, 400)], looks);
  assert.equal(r.clock, 'purchases'); assert.deepEqual(r.delays.map((d) => d.seconds), [0, 0, 0, 20]);
  const fast = log(after([A, 104])), x = fast.find((l) => l.owned.length); x.glances = [{ t: '20:01:41', did: A }];
  assert.deepEqual(check([row(A, 100)], fast).delays.map((d) => d.seconds), [1]);
  assert.equal(zero(log(() => []), DAY), START - AT); assert.equal(zero([{ at: 50, epoch: 1050 }], DAY), 1000);
});
test('only the match with both teams is taken, and only hero and time are sent', async () => {
  const m = match([row(A, 100)]), other = { ...m, match_id: 8, players: m.players.map((p, i) => ({ ...p, team: i % 2 ? 'Team0' : 'Team1' })) }, asked = [];
  const site = (list) => async (url) => { const q = new URL(url).searchParams; asked.push(q); return { ok: true, json: async () => (q.has('match_ids') ? list.filter((x) => x.match_id === +q.get('match_ids')) : list) }; };
  const looks = log(after([A, 104]));
  assert.equal((await find(looks, DAY, site([other, m]))).match.match_id, 7);
  assert.equal(asked[0].get('hero_ids'), String(ME)); assert.ok(+asked[0].get('min_unix_timestamp') < START && +asked[0].get('max_unix_timestamp') > START);
  assert.deepEqual([...new Set(asked.flatMap((q) => [...q.keys()]))].filter((k) => !k.startsWith('include_')).sort(), ['game_mode', 'hero_ids', 'limit', 'match_ids', 'max_unix_timestamp', 'min_unix_timestamp']);
  assert.match((await find(looks, DAY, site([other]))).why, /^none of/);
  assert.match((await find(looks, DAY, async () => { throw new Error('offline'); })).why, /could not be reached \(offline\)/);
  assert.match((await find(looks, DAY, async () => ({ ok: false, status: 429 }))).why, /429/);
  const swap = { left: [...LEFT.slice(0, 5), RIGHT[0]], right: RIGHT };
  assert.ok(fits(m, swap), 'one hero read wrong'); assert.ok(!fits(m, { left: [...LEFT.slice(0, 4), ...RIGHT.slice(0, 2)], right: RIGHT })); assert.ok(!fits(m, { left: LEFT, right: [null, null, null, null, null, null] }));
});

test('a fresh copy without logs in app/matches: the review says where the logs are', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbh-review-')), root = fileURLToPath(new URL('..', import.meta.url));
  try {
    for (const f of ['js', 'data', 'sim']) fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
    for (const args of [[], ['--list']]) {
      const r = spawnSync(process.execPath, [path.join(dir, 'sim/review.mjs'), '--offline', ...args], { encoding: 'utf8' });
      assert.match(r.stdout + r.stderr, /next to its exe/, args.join(' '));
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
