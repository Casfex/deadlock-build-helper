// Gives a whole build one mark with the model of learn.mjs and the habits of habits.mjs, and checks on later days that a higher mark means more wins.
// Usage: node sim/judge-build.mjs <data dir> <first day of learning> <first check day> <day to stop before>
import fs from 'node:fs'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { HEROES, ITEMS, TIMES, HEAD, PLAYER, focusOf } from './pack.mjs'; import { leanOf } from './model.mjs'; import { habits, parts, mixOf, AT } from './habits.mjs';
const D = createRequire(import.meta.url)('../data/game-data.js'), NH = HEROES.length, NI = ITEMS.length, NT = TIMES.length, PRICE = [800, 1600, 3200, 6400], me = fileURLToPath(import.meta.url);
export const COST = ITEMS.map((i) => D.items[i].cost), dayOf = (iso) => Date.parse(iso + 'T00:00:00Z') / 86400000;
export function loadModel(S) { const j = JSON.parse(fs.readFileSync(S + '/model.json')), b = fs.readFileSync(S + '/model.bin'), m = new SharedArrayBuffer(b.length); new Uint8Array(m).set(b); return { ...j, buffer: m }; }
/** worth(hero, item, moment, items you have, ability that is maxed first): points of win chance compared with what players of this hero buy for the same price at that moment. */
export function scorer(model) {
  const V = {}; let o = 0; for (const [t, n] of model.terms) { V[t] = new Float32Array(model.buffer, o, n); o += n * 4; } const usual = new Float32Array(model.buffer, o, NH * NT * 4), stage = (t) => (t < 3 ? 0 : t < 5 ? 1 : 2);
  const worth = (h, i, t, had, f = 4) => { const p = PRICE.indexOf(COST[i]); let v = V.item[i * NT + t] + V.own[h * NI + i] + V.when[(h * NI + i) * 3 + stage(t)] + V.focusItem[(h * 5 + f) * NI + i] - (p < 0 ? 0 : usual[(h * NT + t) * 4 + p]); const l = leanOf(had); v += V.lean[(l * NI + i) * NT + t] + V.heroLean[(h * 4 + l) * NI + i]; for (const y of had) v += V.pair[y * NI + i] + V.heroPair[(h * NI + y) * NI + i]; return v; };
  /** Points for maxing this ability first, from 12 to 25 minutes, whatever you buy. Only differences between abilities of one hero mean something. */
  worth.focus = (h, f) => [3, 4, 5, 6].reduce((a, t) => a + V.focus[(h * 5 + f) * NT + t], 0) / 4;
  return worth;
}
/** Points for the mix of prices, only inside what players of this hero do. */
export const mixWorth = (habit, k, m) => [0, 1, 2].reduce((a, q) => a + habit.mix[k][q] * Math.max(habit.usual[k][q][0], Math.min(habit.usual[k][q][1], m[q])), 0);

if (!isMainThread && workerData?.judge) {
  const { S, part, from, to, model, H } = workerData.judge, b = fs.readFileSync(`${S}/pack/${part}.bin`), M = new Int32Array(b.buffer, b.byteOffset, b.length / 4), worth = scorer(model), out = AT.map(() => []);
  for (let a = 0, no = 0; a < M.length; no++) { const day = M[a + 2], win = M[a + 3], ps = []; a += HEAD; for (let k = 0; k < 12; k++) { ps.push(a); a += PLAYER + 2 * M[a + PLAYER - 1]; } if (day < from || day >= to) continue;
    AT.forEach((t, k) => { const s = [0, 0]; for (const p of ps) { if (!M[p + 4 + t]) return; s[M[p + 1]] += M[p + 4 + t]; }
      for (const p of ps) { const h = M[p], team = M[p + 1], f = focusOf(M[p + PLAYER - 3], M[p + PLAYER - 2]); let own = [], total = 0, weight = 0, n = 0; for (let q = 0; q < M[p + PLAYER - 1]; q++) { const x = M[p + PLAYER + 2 * q], sold = M[p + PLAYER + 2 * q + 1], i = x & 255, sec = x >> 8; if (sec > TIMES[t]) break; own = own.filter((y) => !parts[i].has(y[0]) && !(y[1] && y[1] <= sec)); if (own.some((y) => y[0] === i)) continue;
          let z = 0; while (z + 1 < NT && TIMES[z + 1] < sec) z++; const v = worth(h, i, z, own.map((y) => y[0]), f); total += v; weight += v * COST[i]; n += COST[i]; own.push([i, sold]); }
        const m = mixOf(own.filter((y) => !(y[1] && y[1] <= TIMES[t])).map((y) => y[0])); if (m[3] < 2400) continue; const A = Math.log(s[team] / s[1 - team]);
        out[k].push(no, h, win === team ? 100 : 0, A, Math.log(M[p + 4 + t] * 6 / s[1 - team]), A * A * A, Math.min(1, m[3] / M[p + 4 + t]), total, weight / n, mixWorth(H[h], k, m)); } }); }
  parentPort.postMessage(out.map((x) => Float32Array.from(x)));
}
/** Least squares inside a hero, uncertainty per match. rows: [match, hero, win, ...]. cols: which columns explain. */
export function within(blocks, W, cols, group = (R, o) => R[o + 1]) {
  const N = cols.length, g = new Map(); for (const R of blocks) for (let o = 0; o < R.length; o += W) { const k = group(R, o); let a = g.get(k); if (!a) g.set(k, a = new Float64Array(N + 2)); for (let j = 0; j < N; j++) a[j] += R[o + cols[j]]; a[N] += R[o + 2]; a[N + 1]++; }
  const L = Array.from({ length: N }, (_, i) => { const l = new Float64Array(2 * N + 1); l[N + i] = 1; return l; }), v = new Float64Array(N + 1), get = (R, o) => { const a = g.get(group(R, o)); for (let j = 0; j < N; j++) v[j] = R[o + cols[j]] - a[j] / a[N + 1]; v[N] = R[o + 2] - a[N] / a[N + 1]; }; let n = 0; const sd = new Float64Array(N);
  for (const R of blocks) for (let o = 0; o < R.length; o += W) { get(R, o); n++; for (let i = 0; i < N; i++) { sd[i] += v[i] * v[i]; for (let j = 0; j < N; j++) L[i][j] += v[i] * v[j]; L[i][2 * N] += v[i] * v[N]; } }
  for (let i = 0; i < N; i++) L[i][i] += 1e-9 * n; for (let i = 0; i < N; i++) { const d = L[i][i]; for (let j = 0; j <= 2 * N; j++) L[i][j] /= d; for (let k = 0; k < N; k++) if (k !== i) { const f = L[k][i]; for (let j = 0; j <= 2 * N; j++) L[k][j] -= f * L[i][j]; } }
  const b = L.map((l) => l[2 * N]), Z = Array.from({ length: N }, () => new Float64Array(N)); let q = new Float64Array(N), last = -1; const end = () => { for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) Z[i][j] += q[i] * q[j]; q.fill(0); };
  for (const R of blocks) for (let o = 0; o < R.length; o += W) { if (R[o] !== last) { end(); last = R[o]; } get(R, o); let e = v[N]; for (let j = 0; j < N; j++) e -= b[j] * v[j]; for (let j = 0; j < N; j++) q[j] += e * v[j]; } end();
  const V = b.map((_, i) => b.map((_, j) => { let s = 0; for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) s += L[i][N + x] * Z[x][y] * L[j][N + y]; return s; })); return { b, V, se: V.map((r, i) => Math.sqrt(r[i])), sd: [...sd].map((x) => Math.sqrt(x / n)), n };
}
if (isMainThread && process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(me)) {
  const [S, first, check, stop] = process.argv.slice(2), model = loadModel(S), H = await habits(S, dayOf(first), dayOf(check)), n = JSON.parse(fs.readFileSync(S + '/pack/info.json')).parts;
  const got = await Promise.all(Array.from({ length: n }, (_, part) => new Promise((ok, no) => { const w = new Worker(me, { workerData: { judge: { S, part, from: dayOf(check), to: dayOf(stop), model, H } } }); w.on('message', ok); w.on('error', no); })));
  AT.forEach((t, k) => { const rows = got.map((x) => x[k]), say = (cols, names) => { const f = within(rows, 10, [3, 4, 5, 6, ...cols]); return names.map((x, i) => `${x} ${f.b[4 + i].toFixed(3)} +-${(1.96 * f.se[4 + i]).toFixed(3)} (one spread: ${(f.b[4 + i] * f.sd[4 + i]).toFixed(2)})`).join(' | '); };
    console.log(`${TIMES[t] / 60} min: ${say([7], ['sum'])} || ${say([8], ['mean'])} || ${say([7, 8, 9], ['sum', 'mean', 'mix'])}`); });
}
