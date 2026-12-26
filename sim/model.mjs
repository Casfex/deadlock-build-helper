// Learns what a purchase is worth: how much more a team wins than its souls predict, after this hero buys this item at this moment, with these items already bought.
// Every purchase gets the sum of small parts (TERMS). Each part starts at 0 and only moves as far as the number of matches allows, so rare things stay close to 0.
// Works on the files of pack.mjs, spread over threads. Used by evolve.mjs.
import fs from 'node:fs'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { HEROES, ITEMS, TIMES, HEAD, PLAYER, focusOf } from './pack.mjs';
const D = createRequire(import.meta.url)('../data/game-data.js'), NH = HEROES.length, NI = ITEMS.length, NT = TIMES.length, NOISE = 2300; // NOISE: spread of one result, in points squared
const PRICE = [800, 1600, 3200, 6400], priceOf = ITEMS.map((i) => PRICE.indexOf(D.items[i].cost)), stage = (t) => (t < 3 ? 0 : t < 5 ? 1 : 2); // before 12 minutes, 12-20, later
const slot = ITEMS.map((i) => ['weapon', 'spirit'].indexOf(D.items[i].slot)), price = ITEMS.map((i) => D.items[i].cost);
/** Way of playing so far, from the items you have: 0 spirit, 1 both, 2 gun, 3 too early to tell. */
export function leanOf(own) { let g = 0, s = 0; for (const i of own) { if (slot[i] === 0) g += price[i]; else if (slot[i] === 1) s += price[i]; } return g + s < 2400 ? 3 : g < 0.35 * (g + s) ? 0 : g < 0.65 * (g + s) ? 1 : 2; }
export const dayOf = (iso) => Date.parse(iso + 'T00:00:00Z') / 86400000;
/** size = number of keys, spread = how large the part is expected to be (points squared). */
export const TERMS = {
  hero: { size: NH * NT, spread: 4 }, foe: { size: NH * NT, spread: 2 }, // how strong heroes are at that moment: says nothing about items
  had: { size: NI * NT, spread: 1 }, heroHad: { size: NH * NI, spread: 0.5 }, // what you already have, whatever you buy next: counted when it was bought, so not again here
  item: { size: NI * NT, spread: 2 }, own: { size: NH * NI, spread: 1.5 }, when: { size: NH * NI * 3, spread: 0.3 }, against: { size: NH * NI, spread: 0.1 },
  focus: { size: NH * 5 * NT, spread: 2 }, // the ability that is maxed first, whatever you buy
  focusItem: { size: NH * 5 * NI, spread: 0.3 }, lean: { size: 4 * NI * NT, spread: 0.3 }, heroLean: { size: NH * 4 * NI, spread: 0.3 }, // an item next to that ability, and next to a gun or spirit way of playing
  pair: { size: NI * NI, spread: 0.1 }, heroPair: { size: NH * NI * NI, spread: 0.05 },
};
const MANY = { foe: 6, against: 6 }, ASIDE = ['hero', 'foe', 'had', 'heroHad', 'focus']; // ASIDE: not about the item that is bought

if (!isMainThread && workerData?.model) {
  const { S, part, W, A, from, to, keep, days, drop } = workerData.model, b = fs.readFileSync(`${S}/pack/${part}.bin`), M = new Int32Array(b.buffer, b.byteOffset, b.length / 4);
  const parents = ITEMS.map((id) => { const out = new Set(), add = (x) => (D.items[x].components || []).forEach((c) => { if (!out.has(c)) { out.add(c); add(c); } }); add(id); return [...out].map((c) => ITEMS.indexOf(c)).filter((c) => c >= 0); });
  let cap = 1 << 20, n = 0, no = 0, nm = 0, H = new Uint8Array(cap), I = new Uint8Array(cap), T = new Uint8Array(cap), P = new Uint8Array(cap), F = new Uint8Array(cap), L = new Uint8Array(cap), Q = new Uint32Array(cap), R = new Float32Array(cap), OF = new Uint32Array(cap + 1), O = new Uint8Array(cap * 8), FO = new Uint8Array(1 << 20), SO = new Float32Array(cap * 2);
  const grow = (x, k) => { const y = new x.constructor(k); y.set(x); return y; }, gone = new Set(drop || []);
  for (let a = 0; a < M.length;) { const id = M[a] + M[a + 1] * 2 ** 30, day = M[a + 2], win = M[a + 3], ps = []; a += HEAD; for (let k = 0; k < 12; k++) { ps.push(a); a += PLAYER + 2 * M[a + PLAYER - 1]; }
    if (day < from || day >= to || (keep && (id * 2654435761 % 4294967296) / 4294967296 >= keep) || gone.has(id)) continue; const phase = days ? days.findIndex((d) => day < d) : 0;
    const soul = TIMES.map((_, t) => { let s = [0, 0], ok = true; for (const p of ps) { const v = M[p + 4 + t]; if (!v) ok = false; s[M[p + 1]] += v; } return ok ? s : null; }), base = nm * 2; if (base * 6 + 12 > FO.length) FO = grow(FO, FO.length * 2);
    const c = [0, 0]; for (const p of ps) { const t = M[p + 1]; FO[(base + t) * 6 + c[t]++] = M[p]; } nm++;
    for (const p of ps) { const team = M[p + 1], ni = M[p + PLAYER - 1], had = [], focus = focusOf(M[p + PLAYER - 3], M[p + PLAYER - 2]); if (n + 64 > cap) { cap *= 2; H = grow(H, cap); I = grow(I, cap); T = grow(T, cap); P = grow(P, cap); F = grow(F, cap); L = grow(L, cap); Q = grow(Q, cap); R = grow(R, cap); OF = grow(OF, cap + 1); SO = grow(SO, cap * 2); } if (no + 64 * 16 > O.length) O = grow(O, O.length * 2);
      for (let k = 0; k < ni; k++) { const x = M[p + PLAYER + 2 * k], sold = M[p + PLAYER + 2 * k + 1], sec = x >> 8, i = x & 255; let t = -1; while (t + 1 < NT && TIMES[t + 1] < sec) t++;
        const now = had.filter((y) => !(y[1] && y[1] <= sec) && !parents[i].includes(y[0])); if (now.some((y) => y[0] === i)) continue;
        if (t >= 0 && soul[t] && sec < 2700) { // Souls at the second of the purchase, between the two moments that are known. With only the moment before, whoever got rich since then buys other items and wins more, and the item would get the credit.
          const u = t + 1 < NT && soul[t + 1] ? (sec - TIMES[t]) / (TIMES[t + 1] - TIMES[t]) : 0, mid = (a, b) => (u ? a + (b - a) * u : a), s = [0, 1].map((k) => mid(soul[t][k], u ? soul[t + 1][k] : 0)), mine = mid(M[p + 4 + t], u ? M[p + 5 + t] : 0); H[n] = M[p]; I[n] = i; T[n] = t; P[n] = phase; F[n] = focus; L[n] = leanOf(now.map((y) => y[0])); Q[n] = base + (1 - team); R[n] = win === team ? 100 : 0; SO[2 * n] = Math.log(s[team] / s[1 - team]); SO[2 * n + 1] = Math.log(mine * 6 / s[1 - team]); OF[n] = no; for (const y of now) if (no < O.length) O[no++] = y[0]; n++; OF[n] = no; }
        had.length = 0; had.push(...now, [i, sold]); } } }
  // Expected result from the souls: one small curve per moment.
  const NF = 5, X = (r, x) => { const a = SO[2 * r], c = SO[2 * r + 1]; x[0] = 1; x[1] = a; x[2] = c; x[3] = a * a * a; x[4] = a * c; };
  const x = new Float64Array(NF);
  const keys = { hero: (r) => H[r] * NT + T[r], item: (r) => I[r] * NT + T[r], own: (r) => H[r] * NI + I[r], when: (r) => (H[r] * NI + I[r]) * 3 + stage(T[r]),
    focus: (r) => (H[r] * 5 + F[r]) * NT + T[r], focusItem: (r) => (H[r] * 5 + F[r]) * NI + I[r], lean: (r) => (L[r] * NI + I[r]) * NT + T[r], heroLean: (r) => (H[r] * 4 + L[r]) * NI + I[r] };
  const many = { had: (r, z) => O[OF[r] + z] * NT + T[r], heroHad: (r, z) => H[r] * NI + O[OF[r] + z], foe: (r, z) => FO[Q[r] * 6 + z] * NT + T[r], against: (r, z) => FO[Q[r] * 6 + z] * NI + I[r], pair: (r, z) => O[OF[r] + z] * NI + I[r], heroPair: (r, z) => (H[r] * NI + O[OF[r] + z]) * NI + I[r] }, count = (term, r) => MANY[term] || OF[r + 1] - OF[r];
  const itemPart = new Float32Array(n), hadPart = new Float32Array(n); let real = null; // real: what every model is judged on, fixed once by 'fix'
  parentPort.on('message', ({ job, term, phase, delta, forward, groups }) => { let out = null;
    if (job === 'curve') { const w = new Float64Array(W.curve), a = new Float64Array(NT * NF * (NF + 1)); for (let r = 0; r < n; r++) { if (P[r] !== phase || r % 5) continue; X(r, x); const o = T[r] * NF; let s = 0; for (let i = 0; i < NF; i++) s += w[o + i] * x[i]; const p = 1 / (1 + Math.exp(-s)), v = p * (1 - p), y = R[r] / 100 - p, q = o * (NF + 1); for (let i = 0; i < NF; i++) { a[q + i * (NF + 1) + NF] += x[i] * y; for (let j = 0; j < NF; j++) a[q + i * (NF + 1) + j] += x[i] * x[j] * v; } } out = a; }
    if (job === 'rest') { const w = new Float64Array(W.curve); for (let r = 0; r < n; r++) { X(r, x); const o = T[r] * NF; let s = 0; for (let i = 0; i < NF; i++) s += w[o + i] * x[i]; R[r] -= 100 / (1 + Math.exp(-s)); } }
    if (job === 'sum') { const s = new Float32Array(A[term], 0), c = new Float32Array(A[term], TERMS[term].size * 4); s.fill(0); c.fill(0); const S2 = new Float64Array(TERMS[term].size), one = keys[term], f = many[term]; for (let r = 0; r < n; r++) { if (P[r] !== phase) continue; if (one) { const k = one(r); S2[k] += R[r]; c[k]++; } else for (let z = 0, e = count(term, r); z < e; z++) { const k = f(r, z); S2[k] += R[r]; c[k]++; } } s.set(S2); }
    if (job === 'apply') { const d = new Float32Array(W[delta]), one = keys[term], f = many[term], item = !ASIDE.includes(term), had = term === 'had' || term === 'heroHad'; for (let r = 0; r < n; r++) { let v = 0; if (one) v = d[one(r)]; else for (let z = 0, e = count(term, r); z < e; z++) v += d[f(r, z)]; R[r] -= v; if (item) itemPart[r] += v; else if (had) hadPart[r] += v; } }
    if (job === 'fix') real = R.slice();
    if (job === 'judge') { // Does the item part tell who wins? Compared inside hero x moment x price, next to what the player already had, so only the choice of item counts.
      const cell = (r) => ((H[r] * NT + T[r]) * 4 + priceOf[I[r]]) * 4, use = (r) => P[r] === phase && priceOf[I[r]] >= 0;
      if (!groups) { const a = out = new Float64Array(NH * NT * 16); for (let r = 0; r < n; r++) if (use(r)) { const g = cell(r); a[g]++; a[g + 1] += itemPart[r]; a[g + 2] += hadPart[r]; a[g + 3] += real[r]; } }
      else { const a = groups; let last = -1, u = null; const per = [], o = out = new Float64Array(7 + 4); for (let r = 0; r < n; r++) { if (!use(r)) continue; const q = Q[r] >> 1; if (q !== last) { per.push(u = [0, 0, 0, 0, 0]); last = q; } const g = cell(r), p = itemPart[r] - a[g + 1] / a[g], h = hadPart[r] - a[g + 2] / a[g], y = real[r] - a[g + 3] / a[g]; u[0] += p * p; u[1] += p * h; u[2] += h * h; u[3] += p * y; u[4] += h * y; o[5]++; }
        for (const v of per) for (let k = 0; k < 5; k++) o[k] += v[k]; if (delta) { const [b, c, f] = delta; for (const v of per) { const e = (v[3] - b * v[0] - c * v[1]) - f * (v[4] - b * v[1] - c * v[2]); o[6] += e * e; } } } }
    parentPort.postMessage(out); });
  parentPort.postMessage({ n, matches: nm });
}

export async function open(S, { from, to, days = null, keep = 0, drop = null }) {
  const parts = JSON.parse(fs.readFileSync(S + '/pack/info.json')).parts, W = { curve: new SharedArrayBuffer(NT * 5 * 8) }, value = {};
  for (const t in TERMS) { W[t] = new SharedArrayBuffer(TERMS[t].size * 4); value[t] = new Float32Array(TERMS[t].size); }
  const A = Array.from({ length: parts }, () => Object.fromEntries(Object.keys(TERMS).map((t) => [t, new SharedArrayBuffer(TERMS[t].size * 8)])));
  const ws = Array.from({ length: parts }, (_, part) => new Worker(fileURLToPath(import.meta.url), { workerData: { model: { S, part, W, A: A[part], from, to, keep, days, drop } }, resourceLimits: { maxOldGenerationSizeMb: 2000 } }));
  const all = (msg) => Promise.all(ws.map((w) => new Promise((ok, no) => { w.removeAllListeners(); w.once('message', ok); w.once('error', no); if (msg) w.postMessage(msg); }))), size = await all(null), add = (v) => v.reduce((a, x) => { for (let i = 0; i < a.length; i++) a[i] += x[i]; return a; });
  const O = { value, rows: size.reduce((a, x) => a + x.n, 0), matches: size.reduce((a, x) => a + x.matches, 0), close: () => ws.forEach((w) => w.terminate()) };
  O.baseline = async (phase = 0) => { const w = new Float64Array(W.curve), N = 5; for (let it = 0; it < 6; it++) { const a = add(await all({ job: 'curve', phase })); for (let t = 0; t < NT; t++) { const L = Array.from({ length: N }, (_, i) => Array.from(a.subarray((t * N + i) * (N + 1), (t * N + i + 1) * (N + 1)))); for (let i = 0; i < N; i++) L[i][i] += 1e-3;
    for (let i = 0; i < N; i++) { const d = L[i][i]; for (let j = i; j <= N; j++) L[i][j] /= d; for (let k = 0; k < N; k++) if (k !== i) { const f = L[k][i]; for (let j = i; j <= N; j++) L[k][j] -= f * L[i][j]; } } for (let i = 0; i < N; i++) w[t * N + i] += L[i][N]; } } await all({ job: 'rest' }); };
  /** One step for one part. More matches per key: closer to the average that was seen. */
  O.step = async (term, { spread = TERMS[term].spread, phase = 0, pace = 1 } = {}) => { await all({ job: 'sum', term, phase }); const Z = TERMS[term].size, d = new Float32Array(W[term]), v = value[term], pull = NOISE / spread, s = A.map((x) => new Float32Array(x[term], 0, Z)), c = A.map((x) => new Float32Array(x[term], Z * 4, Z)); let moved = 0;
    for (let k = 0; k < Z; k++) { let a = 0, m = 0; for (let p = 0; p < s.length; p++) { a += s[p][k]; m += c[p][k]; } d[k] = m ? pace * (a - pull * v[k]) / (m + pull) : 0; v[k] += d[k]; if (m > 5000) moved = Math.max(moved, Math.abs(d[k])); } await all({ job: 'apply', term, delta: term }); return moved; };
  O.counts = (term) => { const Z = TERMS[term].size, out = new Float64Array(Z); for (const x of A) { const c = new Float32Array(x[term], Z * 4, Z); for (let k = 0; k < Z; k++) out[k] += c[k]; } return out; };
  /** Later days: how many points more does a purchase win that scores one spread higher than others of the same price, for the same hero at the same moment. */
  /** Average item part per hero x moment x price: what a purchase of that price is usually worth there. */
  O.usual = async (phase) => { const a = add(await all({ job: 'judge', phase })), out = new Float32Array(NH * NT * 4); for (let g = 0; g < out.length; g++) out[g] = a[g * 4] ? a[g * 4 + 1] / a[g * 4] : 0; return out; };
  O.fix = () => all({ job: 'fix' });
  O.judge = async (phase) => { const groups = add(await all({ job: 'judge', phase })), [pp, ph, hh, py, hy, m] = add(await all({ job: 'judge', phase, groups })), det = hh ? pp * hh - ph * ph : 1, b = hh ? (py * hh - hy * ph) / det : py / pp, c = hh ? (hy * pp - py * ph) / det : 0, f = hh ? ph / hh : 0, left = pp - f * ph;
    const e = add(await all({ job: 'judge', phase, groups, delta: [b, c, f] }))[6], sd = Math.sqrt(left / m), se = Math.sqrt(e) / left; return { slope: b, sd, gain: b * sd, gainSe: se * sd, rows: m }; };
  return O;
}
