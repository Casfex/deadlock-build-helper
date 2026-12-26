// What players of every hero really do, from the files of pack.mjs: how fast souls come in, what they buy when, and which mix of cheap and dear items wins at equal souls.
import fs from 'node:fs'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { HEROES, ITEMS, TIMES, HEAD, PLAYER, ABILITIES, focusOf, orderOf } from './pack.mjs'; import { leanOf } from './model.mjs';
const D = createRequire(import.meta.url)('../data/game-data.js'), NI = ITEMS.length, NT = TIMES.length, PRICE = [800, 1600, 3200, 6400];
export const AT = [3, 4, 5, 6]; // moments the mix is compared at: 12, 15, 20 and 25 minutes
const N = 7, Z = N + 2, BIN = 20, WIDE = 1000, NW = 80; // N things that explain, then the result and a 1; shares in 20 steps; souls in steps of 1,000
export const parts = ITEMS.map((i) => { const out = new Set(), f = (x) => (D.items[x].components || []).forEach((c) => { out.add(ITEMS.indexOf(c)); f(c); }); f(i); return out; });
/** Which part of the souls in items sits in items of 1,600, 3,200 and 6,400. */
export function mixOf(owned) { const c = [0, 0, 0, 0]; let all = 0; for (const i of owned) { const q = PRICE.indexOf(D.items[ITEMS[i]].cost); if (q >= 0) { c[q] += PRICE[q]; all += PRICE[q]; } } return all ? [c[1] / all, c[2] / all, c[3] / all, all] : [0, 0, 0, 0]; }

/** Way of playing: hero x ability that is maxed first x gun, spirit or both (items bought in the first 20 minutes). */
export const styleOf = (M, p) => { const f = focusOf(M[p + PLAYER - 3], M[p + PLAYER - 2]), own = []; for (let k = 0; k < M[p + PLAYER - 1]; k++) { const x = M[p + PLAYER + 2 * k]; if (x >> 8 > 1200) break; own.push(x & 255); } const l = leanOf(own); return f > 3 || l > 2 ? -1 : (M[p] * 4 + f) * 3 + l; };
if (!isMainThread && workerData?.styles) {
  const { S, part, from, to } = workerData.styles, b = fs.readFileSync(`${S}/pack/${part}.bin`), M = new Int32Array(b.buffer, b.byteOffset, b.length / 4), n = new Float64Array(HEROES.length * 12), orders = new Map();
  for (let a = 0; a < M.length;) { const day = M[a + 2], win = M[a + 3]; a += HEAD; for (let k = 0; k < 12; k++) { const p = a; a += PLAYER + 2 * M[a + PLAYER - 1]; if (day < from || day >= to) continue; const c = styleOf(M, p); if (c >= 0) n[c]++;
    if (c >= 0 && M[p + PLAYER - 2] === 16) { const key = Math.floor(c / 3) + '|' + (M[p + PLAYER - 3] >>> 0), o = orders.get(key); if (o) { o[0]++; o[1] += win === M[p + 1]; } else orders.set(key, [1, +(win === M[p + 1])]); } } }
  parentPort.postMessage({ n, orders: [...orders].filter((x) => x[1][0] > 2) });
}
/** Every way of playing with at least `least` players: [{ h, f, lean, players, share, order }]. order = the full skill order that won most, pulled towards the average for rare ones. */
export async function styles(S, from, to, least = 2500) {
  const parts = JSON.parse(fs.readFileSync(S + '/pack/info.json')).parts, got = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { styles: { S, part, from, to } } }); w.on('message', ok); w.on('error', no); })));
  const n = got[0].n, orders = new Map(); got.slice(1).forEach((g) => g.n.forEach((x, i) => { n[i] += x; })); for (const g of got) for (const [k, [a, b]] of g.orders) { const o = orders.get(k) || [0, 0]; orders.set(k, [o[0] + a, o[1] + b]); }
  const best = {}; for (const [k, [a, b]] of orders) (best[k.split('|')[0]] ??= []).push([Number(k.split('|')[1]), a, b]);
  return [...n].map((players, c) => { const hf = Math.floor(c / 3), h = Math.floor(hf / 4), all = n.slice(h * 12, h * 12 + 12).reduce((a, x) => a + x, 0), list = best[hf] || [], tot = list.reduce((a, x) => a + x[1], 0), mean = list.reduce((a, x) => a + x[2], 0) / tot;
    const top = list.filter((x) => x[1] >= Math.min(Math.max(100, 0.01 * tot), Math.max(...list.map((y) => y[1])))).map(([bits, a, b]) => [bits, (b + 600 * mean) / (a + 600)]).sort((x, y) => y[1] - x[1])[0]; return { h, f: hf % 4, lean: c % 3, players, share: players / all, order: top ? orderOf(top[0], 16).map((i) => ABILITIES[h][i]) : null }; }).filter((x) => x.players >= least);
}
if (!isMainThread && workerData?.habits) {
  const { S, part, from, to, NH, cells } = workerData.habits, cell = cells ? (M, p) => cells[styleOf(M, p)] ?? -1 : (M, p) => M[p], b = fs.readFileSync(`${S}/pack/${part}.bin`), M = new Int32Array(b.buffer, b.byteOffset, b.length / 4);
  const eq = new Float64Array(AT.length * NH * Z * Z), v = new Float64Array(Z), bought = new Float64Array(NH * 3 * NI), alive = new Float64Array(NH * (NT + 1)), together = new Float64Array(NH * NI * NI), souls = new Float64Array(NH * NT * NW), shares = new Float64Array(AT.length * NH * 3 * (BIN + 1));
  for (let a = 0; a < M.length;) { const day = M[a + 2], win = M[a + 3], len = M[a + 4], ps = []; a += HEAD; for (let k = 0; k < 12; k++) { ps.push(a); a += PLAYER + 2 * M[a + PLAYER - 1]; } if (day < from || day >= to) continue;
    for (const p of ps) { const h = cell(M, p); if (h < 0) continue; alive[h * (NT + 1)]++; TIMES.forEach((t, k) => { if (len > t) alive[h * (NT + 1) + k + 1]++; const w = M[p + 4 + k]; if (w) souls[(h * NT + k) * NW + Math.min(NW - 1, Math.floor(w / WIDE))]++; });
      const once = new Set(); for (let k = 0; k < M[p + PLAYER - 1]; k++) { const x = M[p + PLAYER + 2 * k], i = x & 255; if (!once.has(i)) { once.add(i); const s = x >> 8; bought[(h * 3 + (s < 720 ? 0 : s < 1200 ? 1 : 2)) * NI + i]++; } } const had = [...once]; for (const x of had) for (const y of had) together[(h * NI + x) * NI + y]++; }
    AT.forEach((t, ti) => { const s = [0, 0]; for (const p of ps) { if (!M[p + 4 + t]) return; s[M[p + 1]] += M[p + 4 + t]; }
      for (const p of ps) { const h = cell(M, p); if (h < 0) continue; const w = M[p + 4 + t], team = M[p + 1]; let own = []; for (let k = 0; k < M[p + PLAYER - 1]; k++) { const x = M[p + PLAYER + 2 * k], sold = M[p + PLAYER + 2 * k + 1], i = x & 255; if (x >> 8 > TIMES[t]) break; own = own.filter((y) => !parts[i].has(y)); if (!(sold && sold <= TIMES[t])) own.push(i); }
        const m = mixOf(own); if (m[3] < 2400) continue; const A = Math.log(s[team] / s[1 - team]); v[0] = A; v[1] = Math.log(w * 6 / s[1 - team]); v[2] = A * A * A; v[3] = m[0]; v[4] = m[1]; v[5] = m[2]; v[6] = Math.min(1, m[3] / w); v[7] = win === team ? 100 : 0; v[8] = 1;
        const o = (ti * NH + h) * Z * Z; for (let i = 0; i < Z; i++) for (let j = 0; j < Z; j++) eq[o + i * Z + j] += v[i] * v[j]; for (let q = 0; q < 3; q++) shares[((ti * NH + h) * 3 + q) * (BIN + 1) + Math.round(m[q] * BIN)]++; } }); }
  parentPort.postMessage({ eq, bought, alive, souls, shares, together });
}
/** Per hero, or per way of playing from styles(): together[a * items + b] = players who bought both, souls[k] = middle player at TIMES[k], alive[k] = share of matches that get there, bought[stage][item] = share of players, mix[moment] = [points for 1,600, 3,200, 6,400], usual[moment][q] = [low, high] of what players do. */
export async function habits(S, from, to, list = null) {
  const NH = list ? list.length : HEROES.length, cells = list && Object.fromEntries(list.map((x, i) => [(x.h * 4 + x.f) * 3 + x.lean, i]));
  const n = JSON.parse(fs.readFileSync(S + '/pack/info.json')).parts, got = await Promise.all(Array.from({ length: n }, (_, part) => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { habits: { S, part, from, to, NH, cells } } }); w.on('message', ok); w.on('error', no); })));
  const R = got[0]; for (const x of got.slice(1)) for (const k in R) for (let i = 0; i < R[k].length; i++) R[k][i] += x[k][i];
  const fit = (ti, hs) => { const L = Array.from({ length: N }, () => new Float64Array(2 * N + 1)); for (const h of hs) { const o = (ti * NH + h) * Z * Z, g = (i, j) => R.eq[o + i * Z + j], m = g(8, 8); if (!m) continue; for (let i = 0; i < N; i++) { for (let j = 0; j < N; j++) L[i][j] += g(i, j) - g(i, 8) * g(j, 8) / m; L[i][2 * N] += g(i, 7) - g(i, 8) * g(7, 8) / m; } }
    for (let i = 0; i < N; i++) { L[i][N + i] = 1; L[i][i] += 1e-6; } for (let i = 0; i < N; i++) { const d = L[i][i]; for (let j = 0; j <= 2 * N; j++) L[i][j] /= d; for (let k = 0; k < N; k++) if (k !== i) { const f = L[k][i]; for (let j = 0; j <= 2 * N; j++) L[k][j] -= f * L[i][j]; } } return [3, 4, 5].map((k) => [L[k][2 * N], L[k][N + k] * 2000]); };
  const ids = Array.from({ length: NH }, (_, h) => h), mix = AT.map((_, ti) => { const all = fit(ti, ids), each = ids.map((h) => fit(ti, [h])); return [0, 1, 2].map((q) => { const w = each.map((x) => 1 / x[q][1]), Q = each.reduce((a, x, i) => a + w[i] * (x[q][0] - all[q][0]) ** 2, 0), sw = w.reduce((a, x) => a + x, 0), tau = Math.max(0, (Q - NH + 1) / (sw - w.reduce((a, x) => a + x * x, 0) / sw)); return each.map((x) => all[q][0] + tau / (tau + x[q][1]) * (x[q][0] - all[q][0])); }); });
  const at = (a, o, size, part) => { let all = 0; for (let i = 0; i < size; i++) all += a[o + i]; let s = 0; for (let i = 0; i < size; i++) { s += a[o + i]; if (s >= all * part) return i; } return size - 1; };
  return ids.map((h) => ({ players: R.alive[h * (NT + 1)], together: R.together.slice(h * NI * NI, (h + 1) * NI * NI), souls: TIMES.map((_, k) => (at(R.souls, (h * NT + k) * NW, NW, 0.5) + 0.5) * WIDE), alive: TIMES.map((_, k) => R.alive[h * (NT + 1) + k + 1] / R.alive[h * (NT + 1)]), bought: [0, 1, 2].map((s) => ITEMS.map((_, i) => R.bought[(h * 3 + s) * NI + i] / (R.alive[h * (NT + 1) + [0, 4, 6][s]] || 1))),
    mix: AT.map((_, ti) => mix[ti].map((x) => x[h])), usual: AT.map((_, ti) => [0, 1, 2].map((q) => { const o = ((ti * NH + h) * 3 + q) * (BIN + 1); return [at(R.shares, o, BIN + 1, 0.1) / BIN, at(R.shares, o, BIN + 1, 0.9) / BIN]; })) }));
}
