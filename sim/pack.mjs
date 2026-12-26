// Packs the downloaded matches into numbers that fit in memory, so a measurement over a million matches takes seconds. Keeps no player names or ids.
// Usage: node sim/pack.mjs <data dir>     writes <data dir>/pack/<k>.bin, <data dir>/pack/info.json
// One match: [id low, id high, day (days since 1970), winning team, length, 12 players]. One player: [hero index, team, public build, lane, souls at TIMES (0 = unknown), skill order (two bits per step), number of skill steps, number of items, items as [second * 256 + item index, second it was sold]].
import { normalFile } from './events.mjs'; import fs from 'node:fs'; import os from 'node:os'; import zlib from 'node:zlib'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../data/game-data.js'), SKILLS = createRequire(import.meta.url)('../data/skills.js');
export const HEROES = Object.keys(D.heroes).map(Number).sort((a, b) => a - b), ITEMS = Object.keys(D.items).map(Number).filter((i) => D.items[i].tier < 5).sort((a, b) => a - b), TIMES = [180, 360, 540, 720, 900, 1200, 1500, 1800, 2100, 2400];
export const HEAD = 5, PLAYER = 7 + TIMES.length;
/** The four abilities of every hero, in the order used in the skill bits. */
export const ABILITIES = HEROES.map((h) => [...new Set(SKILLS.best[h].order)].sort((a, b) => a - b));
/** Skill order as places in ABILITIES. */
export const orderOf = (bits, steps) => Array.from({ length: steps }, (_, k) => (bits >>> (2 * k)) & 3);
/** Which ability got its third upgrade first: 0 to 3, or 4 when none did. That is what a player builds around. */
export function focusOf(bits, steps) { const n = [0, 0, 0, 0]; for (let k = 0; k < steps; k++) if (++n[(bits >>> (2 * k)) & 3] === 4) return (bits >>> (2 * k)) & 3; return 4; }
const me = fileURLToPath(import.meta.url);

if (!isMainThread && workerData?.pack) {
  const { S, part, parts } = workerData.pack, hi = new Map(HEROES.map((h, i) => [h, i])), ii = new Map(ITEMS.map((h, i) => [h, i])), seen = new Set(); let A = new Int32Array(1 << 26), n = 0, matches = 0, left = 0;
  for (const f of fs.readdirSync(S + '/real').filter(normalFile).sort().filter((_, i) => i % parts === part)) { const day = Math.floor(Number(f.match(/-(\d+)/)[1]) / 86400);
    for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(S + '/real/' + f)))) {
      if (seen.has(m.id) || m.p.length !== 12 || m.p.some((p) => !hi.has(p.h)) || m.p.filter((p) => p.t === 'Team0').length !== 6 || !/^Team[01]$/.test(m.win)) { left++; continue; }
      seen.add(m.id); matches++; if (n + 12000 > A.length) { const B = new Int32Array(A.length * 1.5 | 0); B.set(A); A = B; }
      A[n++] = m.id % 2 ** 30; A[n++] = Math.floor(m.id / 2 ** 30); A[n++] = day; A[n++] = Number(m.win[4]); A[n++] = m.len;
      for (const p of m.p) { const w = new Map(p.s), items = p.i.filter((x) => ii.has(x[1])).sort((a, b) => a[0] - b[0]).slice(0, 60); A[n++] = hi.get(p.h); A[n++] = Number(p.t[4]); A[n++] = p.b || 0; A[n++] = p.lane; for (const t of TIMES) A[n++] = t < m.len ? w.get(t) || 0 : 0;
        const ab = ABILITIES[hi.get(p.h)], steps = p.i.filter((x) => ab.includes(x[1])).sort((a, b) => a[0] - b[0]).slice(0, 16); A[n++] = steps.reduce((a, x, k) => a | (ab.indexOf(x[1]) << (2 * k)), 0); A[n++] = steps.length;
        A[n++] = items.length; for (const [t, id, sold] of items) { A[n++] = t * 256 + ii.get(id); A[n++] = sold; } } } }
  fs.writeFileSync(`${S}/pack/${part}.bin`, Buffer.from(A.buffer, 0, n * 4)); parentPort.postMessage({ matches, left, ints: n });
}
if (isMainThread && process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(me)) {
  const S = process.argv[2], parts = Math.max(2, Math.min(10, os.cpus().length - 8)); fs.mkdirSync(S + '/pack', { recursive: true });
  const got = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((ok, no) => { const w = new Worker(me, { workerData: { pack: { S, part, parts } }, resourceLimits: { maxOldGenerationSizeMb: 3000 } }); w.on('message', ok); w.on('error', no); })));
  const sum = (k) => got.reduce((a, x) => a + x[k], 0); fs.writeFileSync(S + '/pack/info.json', JSON.stringify({ parts, matches: sum('matches'), heroes: HEROES, items: ITEMS })); console.log('matches', sum('matches'), 'left out', sum('left'), 'MB', Math.round(sum('ints') * 4 / 1e6));
}
