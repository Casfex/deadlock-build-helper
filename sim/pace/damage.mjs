// Which items go with more damage? After a purchase: the damage of the next 6 minutes against players of the same hero at the same minute with the same souls and damage so far.
// Learns on the first two thirds of the days and checks on the rest: scores of single items, and whether pairs of items add something of their own.
// Usage: node sim/pace/damage.mjs <data dir>  -> data/damage.js
import fs from 'node:fs'; import zlib from 'node:zlib'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../../data/game-data.js'), AFTER = 360, W = 8;
export const at = (s, t, k) => { let a = [0, 0, 0, 0, 0, 0, 0, 0]; for (const x of s) { if (x[0] >= t) return a[k] + (x[k] - a[k]) * (x[0] === a[0] ? 0 : (t - a[0]) / (x[0] - a[0])); a = x; } return a[k]; };
const TIMES = [360, 540, 720, 900, 1080, 1260, 1440, 1680, 1920]; // looked at: what you bought in the 3 minutes before
if (!isMainThread) {
  const { dir, files, base, know } = workerData, out = {}, add = (k, v) => { const o = out[k] || (out[k] = [0, 0, 0]); o[0]++; o[1] += v; o[2] += v * v; };
  for (const f of files) for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(dir + '/' + f)))) TIMES.forEach((t, k) => {
    if (m.len < t + AFTER) return;
    for (const p of m.p) {
      const nw = at(p.s, t, 1), y = at(p.s, t + AFTER, 5) - at(p.s, t, 5), souls = Math.min(19, Math.floor(nw / (1500 + 250 * k))), cell = `${p.h},${k},${souls}`;
      if (!base) { add(cell, y); continue; }
      const b = base[cell]; if (!b || b[0] < 60) continue;
      const v = Math.max(-1.5, Math.min(2.5, y / Math.max(200, b[1] / b[0]) - 1)), own = p.i.filter((x) => D.items[x[1]] && x[0] <= t && !(x[2] && x[2] <= t)), fresh = own.filter((x) => x[0] > t - 180 && D.items[x[1]].cost >= 1600);
      if (know) { // the check: does a pair say more than the item alone?
        for (const x of fresh) { const one = know.item[`${p.h},${x[1]}`]; if (one === undefined) continue; const two = own.map((o) => know.pair[`${p.h},${x[1]},${o[1]}`]).filter((q) => q !== undefined), t2 = two.length ? two.reduce((a, b) => a + b, 0) / two.length : 0;
          for (const [n, a, b] of [['11', one, one], ['22', t2, t2], ['12', one, t2], ['1y', one, v], ['2y', t2, v], ['1', one, 1], ['2', t2, 1], ['y', v, 1], ['yy', v, v]]) add(n, a * b); }
        continue;
      }
      add(`all,${p.h}`, v); if (fresh.length) for (const o of own) if (D.items[o[1]].cost >= 1600 && !fresh.includes(o)) add(`o,${p.h},${o[1]}`, v);
      for (const x of fresh) { add(`i,${p.h},${x[1]}`, v); for (const o of own) if (D.items[o[1]].cost >= 1600 && !fresh.includes(o)) add(`p,${p.h},${x[1]},${o[1]}`, v); }
    }
  });
  parentPort.postMessage(out);
} else {
  const dir = process.argv[2] + '/deep', all = fs.readdirSync(dir).sort(), cut = Math.floor(all.length * 2 / 3);
  const run = async (files, base, know) => { const parts = await Promise.all(Array.from({ length: W }, (_, w) => new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: { dir, files: files.filter((_, i) => i % W === w), base, know } }).on('message', ok).on('error', no)))), sum = {}; for (const p of parts) for (const k in p) { const s = sum[k] || (sum[k] = [0, 0, 0]); for (let i = 0; i < 3; i++) s[i] += p[k][i]; } return sum; };
  const base = await run(all, null), [A, B] = await Promise.all([run(all.slice(0, cut), base), run(all.slice(cut), base)]);
  const mean = (o) => o[1] / o[0], LEAST = 300;
  /** Scores in parts of the damage, pulled to 0 when there are few purchases. pair = what the new item does more with this one owned than both do by themselves. */
  const learn = (S) => { const item = {}, pair = {}, buys = {}; for (const k in S) if (k.startsWith('i,')) { const h = k.split(',')[1], b = buys[h] ||= [0, 0]; b[0] += S[k][0]; b[1] += S[k][1]; }
    for (const k in S) { const [kind, h, x, o] = k.split(','), a = S[k], m = buys[h] && buys[h][1] / buys[h][0]; if (a[0] < LEAST) continue; if (kind === 'i') item[`${h},${x}`] = (mean(a) - m) * a[0] / (a[0] + LEAST);
      if (kind === 'p' && S[`i,${h},${x}`] && S[`o,${h},${o}`]) pair[`${h},${x},${o}`] = (mean(a) - mean(S[`i,${h},${x}`]) - mean(S[`o,${h},${o}`]) + m) * a[0] / (a[0] + LEAST); } return { item, pair }; };
  const K = learn(A), C = await run(all.slice(cut), base, K), e = Object.fromEntries(Object.entries(C).map(([k, v]) => [k, mean(v)])), cov = (a, b, ab) => e[ab] - e[a] * e[b];
  const s11 = cov('1', '1', '11'), s22 = cov('2', '2', '22'), s12 = cov('1', '2', '12'), s1y = cov('1', 'y', '1y'), s2y = cov('2', 'y', '2y'), det = s11 * s22 - s12 * s12, b1 = (s1y * s22 - s2y * s12) / det, b2 = (s2y * s11 - s1y * s12) / det;
  console.log(`checked on ${C['1'][0]} new purchases. item alone: slope ${(s1y / s11).toFixed(2)}, spread ${(Math.sqrt(s11) * 100).toFixed(1)}%. with pairs: item ${b1.toFixed(2)}, pair ${b2.toFixed(2)}, spread of pairs ${(Math.sqrt(s22) * 100).toFixed(1)}%`);
  console.log(`explained: item ${(s1y * s1y / s11).toExponential(2)}, item and pairs ${(b1 * s1y + b2 * s2y).toExponential(2)}`);
  const full = learn(Object.fromEntries([...new Set([...Object.keys(A), ...Object.keys(B)])].map((k) => [k, [0, 1, 2].map((i) => (A[k]?.[i] || 0) + (B[k]?.[i] || 0))]))), score = {}, pairs = {};
  for (const k in full.item) { const [h, i] = k.split(','); (score[h] ||= {})[i] = Math.round(full.item[k] * 1000) / 10; }
  for (const k in full.pair) { const [h, x, o] = k.split(','), v = Math.round(full.pair[k] * 1000) / 10; if (Math.abs(v) >= 1.5) ((pairs[h] ||= {})[x] ||= {})[o] = v; }
  for (const h of [19, 13, 17]) { const l = Object.entries(score[h] || {}).sort((a, b) => b[1] - a[1]).map(([i, v]) => D.items[i].name + ' ' + v); console.log(D.heroes[h].name, l.slice(0, 9).join(', '), '...', l.slice(-6).join(', ')); }
  fs.writeFileSync(new URL('../../data/damage.js', import.meta.url), `// Generated by sim/pace/damage.mjs from public matches of 1 to 21 December 2026. Hero -> item -> percent more or less damage in the 6 minutes after buying it,
// against players of the same hero with the same souls at the same minute. Players who choose an item can also play in another way, so it is a hint, not proof.
(function (g) {
  const H = ${JSON.stringify(score).replace(/"(\d+)":/g, '$1:').replace(/\},/g, '},\n    ')};
  if (g.DBH_KNOWLEDGE) g.DBH_KNOWLEDGE.harm = H; if (typeof module !== 'undefined') module.exports = H;
})(typeof window !== 'undefined' ? window : globalThis);
`);
  console.log('pairs kept', Object.values(pairs).reduce((n, h) => n + Object.values(h).reduce((m, x) => m + Object.keys(x).length, 0), 0));
  const V = createRequire(import.meta.url)('../../data/evidence.js'), xy = []; for (const h in score) for (const i in score[h]) if (V.own[h]?.[i] !== undefined) xy.push([score[h][i], V.own[h][i]]); const n = xy.length, mx = xy.reduce((a, x) => a + x[0], 0) / n, my = xy.reduce((a, x) => a + x[1], 0) / n; let c = 0, p = 0, q = 0; for (const [x, y] of xy) { c += (x - mx) * (y - my); p += (x - mx) ** 2; q += (y - my) ** 2; } console.log('damage against win score: corr', (c / Math.sqrt(p * q)).toFixed(2), 'spread damage', Math.sqrt(p / n).toFixed(1), 'win', Math.sqrt(q / n).toFixed(2));
}
