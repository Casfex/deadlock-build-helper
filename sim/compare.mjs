// Real results: do players whose purchases look more like a build win more, at equal souls, with the same build loaded in the game? For several sets of builds at once.
import fs from 'node:fs'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { HEROES, ITEMS, TIMES, HEAD, PLAYER } from './pack.mjs'; import { parts } from './habits.mjs'; import { COST, within } from './judge-build.mjs';
const NH = HEROES.length, NI = ITEMS.length, T = 6, me = fileURLToPath(import.meta.url); // T: compared at 25 minutes
export const closed = (ids) => { const s = new Set(); for (const id of ids) { const i = ITEMS.indexOf(id); if (i < 0) continue; s.add(i); for (const y of parts[i]) s.add(y); } return [...s].map((i) => ITEMS[i]); }; // with everything the items are made of
if (!isMainThread && workerData?.compare) {
  const { S, part, from, to, sets, drop } = workerData.compare, b = fs.readFileSync(`${S}/pack/${part}.bin`), M = new Int32Array(b.buffer, b.byteOffset, b.length / 4), gone = new Set(drop), W = 11 + sets.length; let A = new Float64Array(1 << 22), n = 0, no = 0, matches = 0;
  const has = sets.map((s) => HEROES.map((_, h) => { const u = new Uint8Array(NI); for (const x of s[HEROES[h]] || []) u[ITEMS.indexOf(x)] = 1; return u; }));
  for (let a = 0; a < M.length; no++) { const id = M[a] + M[a + 1] * 2 ** 30, day = M[a + 2], win = M[a + 3], ps = []; a += HEAD; for (let k = 0; k < 12; k++) { ps.push(a); a += PLAYER + 2 * M[a + PLAYER - 1]; } if (day < from || day >= to || gone.has(id)) continue;
    const s = [0, 0]; let ok = true; for (const p of ps) { if (!M[p + 4 + T]) ok = false; s[M[p + 1]] += M[p + 4 + T]; } if (!ok) continue; matches++; if (n + 12 * W > A.length) { const B = new Float64Array(A.length * 2); B.set(A); A = B; }
    for (const p of ps) { const h = M[p], team = M[p + 1], got = new Set(); for (let q = 0; q < M[p + PLAYER - 1]; q++) { const x = M[p + PLAYER + 2 * q]; if (x >> 8 > TIMES[T]) break; got.add(x & 255); } if (got.size < 6) continue; let cost = 0; const c = [0, 0, 0, 0], inn = sets.map(() => 0); for (const i of got) { cost += COST[i]; const z = [800, 1600, 3200, 6400].indexOf(COST[i]); if (z >= 0) c[z]++; for (let k = 0; k < sets.length; k++) if (has[k][h][i]) inn[k] += COST[i]; }
      const d = Math.log(s[team] / s[1 - team]); A.set([no, h, win === team ? 100 : 0, d, Math.log(M[p + 4 + T] * 6 / s[1 - team]), d * d * d, ...c, M[p + 2], ...inn.map((x) => x / cost)], n); n += W; } }
  parentPort.postMessage({ rows: A.slice(0, n), matches });
}
/** sets: [{ hero id: [item ids] }], use closed() for whole builds. Gives per set the points for buying 100% from the build instead of 0%, alone and next to each other. */
export async function compare(S, { from, to, sets, drop = [] }) {
  const n = JSON.parse(fs.readFileSync(S + '/pack/info.json')).parts, got = await Promise.all(Array.from({ length: n }, (_, part) => new Promise((ok, no) => { const w = new Worker(me, { workerData: { compare: { S, part, from, to, sets, drop } } }); w.on('message', ok); w.on('error', no); }))), W = 11 + sets.length, blocks = got.map((x) => x.rows), base = [3, 4, 5, 6, 7, 8, 9], loaded = (R, o) => R[o + 10] * 100 + R[o + 1];
  let per = null; const split = () => { const n = new Float64Array(NH); for (const R of blocks) for (let o = 0; o < R.length; o += W) n[R[o + 1]] += W; const out = Array.from(n, (x) => new Float64Array(x)); n.fill(0); for (const R of blocks) for (let o = 0; o < R.length; o += W) { const h = R[o + 1]; out[h].set(R.subarray(o, o + W), n[h]); n[h] += W; } return out; };
  const fit = (cols, only = null) => within(only === null ? blocks : [(per ??= split())[only]], W, [...base, ...cols.map((c) => 11 + c)], loaded);
  return { fit, matches: got.reduce((a, x) => a + x.matches, 0), blocks, W, base: base.length };
}
