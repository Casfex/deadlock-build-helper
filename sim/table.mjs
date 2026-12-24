// Turns the downloaded matches into one table: a row per purchase, with the souls of everybody just before it.
import { normalFile } from './events.mjs';
import fs from 'node:fs'; import os from 'node:os'; import zlib from 'node:zlib'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../data/game-data.js');
export const HEROES = Object.keys(D.heroes).map(Number).sort((a, b) => a - b), ITEMS = Object.keys(D.items).map(Number).filter((i) => D.items[i].tier < 5).sort((a, b) => a - b);
const NF = 5, NB = 17; // floats and bytes per row
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
if (process.env.TABLE_PART) {
  const [S, part, parts] = [process.argv[2], Number(process.env.TABLE_PART), Number(process.env.TABLE_PARTS)], hi = new Map(HEROES.map((h, i) => [h, i])), ii = new Map(ITEMS.map((h, i) => [h, i]));
  const F = [], B = [], seen = new Set(), day0 = Math.floor(Date.now() / 86400000) * 86400;
  for (const f of fs.readdirSync(S + '/real').filter(normalFile).filter((_, i) => i % parts === part)) { const day = Math.ceil((day0 - Number(f.match(/-(\d+)/)[1])) / 86400);
    for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(S + '/real/' + f)))) { if (seen.has(m.id)) continue; seen.add(m.id);
      const at = m.p.map((p) => new Map(p.s)), team = m.p.map((p) => Number(p.t.slice(4))); if (m.p.some((p) => !hi.has(p.h))) continue;
      for (const [t, to] of [[180, 360], [360, 540], [540, 720], [720, 900], [900, 1200], [1200, 1500], [1500, 1800], [1800, 2100], [2100, 2400]]) { const b = at.map((x) => x.get(t)); if (b.some((x) => !x)) continue;
        const all = mean(b), T = [0, 1].map((k) => mean(b.filter((_, j) => team[j] === k)));
        m.p.forEach((p, i) => { const k = team[i], foes = m.p.map((q, j) => [hi.get(q.h), Math.min(255, Math.round(b[j] / all * 100)), team[j]]).filter((q) => q[2] !== k); if (foes.length !== 6) return;
          for (const id of new Set(p.i.filter(([s]) => s > t && s <= to).map((x) => x[1]))) { if (!ii.has(id)) continue; F.push(m.id, Math.log(T[k] / T[1 - k]), Math.log(b[i] / T[1 - k]), t / 900, b[i]); B.push(day, hi.get(p.h), ii.get(id), m.win === p.t ? 1 : 0, 0, ...foes.map((q) => q[0]), ...foes.map((q) => q[1])); } }); } } }
  fs.writeFileSync(`${S}/table-${part}.bin`, Buffer.concat([Buffer.from(new Float64Array(F).buffer), Buffer.from(new Uint8Array(B))])); process.exit(0);
}
export async function table(S) {
  const parts = Math.max(2, Math.min(8, os.cpus().length - 4)), files = fs.readdirSync(S + '/real').filter(normalFile).length, mark = `${S}/table.json`;
  const old = fs.existsSync(mark) ? JSON.parse(fs.readFileSync(mark)) : {};
  if (old.files !== files || old.parts !== parts) { await Promise.all(Array.from({ length: parts }, (_, i) => new Promise((ok, no) => { const p = spawn(process.execPath, ['--max-old-space-size=4000', fileURLToPath(import.meta.url), S], { env: { ...process.env, TABLE_PART: String(i), TABLE_PARTS: String(parts) }, stdio: 'inherit' }); try { os.setPriority(p.pid, 10); } catch { /* not important */ } p.on('close', (c) => (c ? no(new Error('part ' + i)) : ok())); }))); fs.writeFileSync(mark, JSON.stringify({ files, parts })); }
  const owner = new Map(), P = [];
  for (let k = 0; k < parts; k++) { const b = fs.readFileSync(`${S}/table-${k}.bin`), n = b.length / (NF * 8 + NB), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); P.push({ n, F: new Float64Array(ab, 0, n * NF), B: new Uint8Array(ab, n * NF * 8) }); }
  let n = 0; P.forEach((p, k) => { for (let r = 0; r < p.n; r++) { const id = p.F[r * NF]; if (!owner.has(id)) owner.set(id, k); if (owner.get(id) === k) n++; } });
  const T = { n, matches: owner.size, match: new Float64Array(n), team: new Float32Array(n), lead: new Float32Array(n), t: new Float32Array(n), day: new Uint8Array(n), h: new Uint8Array(n), i: new Uint8Array(n), win: new Uint8Array(n), foe: new Uint8Array(n * 6), lvl: new Uint8Array(n * 6), rest: new Float32Array(n) };
  let o = 0; P.forEach((p, k) => { for (let r = 0; r < p.n; r++) { if (owner.get(p.F[r * NF]) !== k) continue; T.match[o] = p.F[r * NF]; T.team[o] = p.F[r * NF + 1]; T.lead[o] = p.F[r * NF + 2]; T.t[o] = p.F[r * NF + 3]; const q = r * NB; T.day[o] = p.B[q]; T.h[o] = p.B[q + 1]; T.i[o] = p.B[q + 2]; T.win[o] = p.B[q + 3]; for (let z = 0; z < 6; z++) { T.foe[o * 6 + z] = p.B[q + 5 + z]; T.lvl[o * 6 + z] = p.B[q + 11 + z]; } o++; } });
  // Expected result from the souls at that moment; the rest is what the scores have to explain (in points of win chance).
  const N = 7, w = new Float64Array(N), x = new Float64Array(N), X = (r) => { x[0] = 1; x[1] = T.team[r]; x[2] = T.lead[r]; x[3] = T.team[r] * T.t[r]; x[4] = T.lead[r] * T.t[r]; x[5] = T.team[r] * T.t[r] * T.t[r]; x[6] = T.t[r]; let s = 0; for (let i = 0; i < N; i++) s += w[i] * x[i]; return 1 / (1 + Math.exp(-s)); };
  for (let it = 0; it < 5; it++) { const H = Array.from({ length: N }, () => new Float64Array(N + 1)); for (let r = 0; r < n; r += 7) { const p = X(r), v = p * (1 - p); for (let i = 0; i < N; i++) { H[i][N] += x[i] * (T.win[r] - p); for (let j = 0; j < N; j++) H[i][j] += x[i] * x[j] * v; } }
    for (let i = 0; i < N; i++) { const d = H[i][i]; for (let j = i; j <= N; j++) H[i][j] /= d; for (let k = 0; k < N; k++) if (k !== i) { const f = H[k][i]; for (let j = i; j <= N; j++) H[k][j] -= f * H[i][j]; } } for (let i = 0; i < N; i++) w[i] += H[i][N]; }
  for (let r = 0; r < n; r++) T.rest[r] = 100 * (T.win[r] - X(r));
  return T;
}
const stage = (t) => (t < 0.79 ? 0 : t < 1.3 ? 1 : 2); // before 12 minutes, 12-20, later
/** own[hero][item] and foe[enemy][item] in points of win chance, from the rows that `use` accepts. Small numbers of matches count less.
 *  First comes out how strong every hero is at that stage of a match, for or against you: that says nothing about items.
 *  hero(r) gives that part for any row. At the end `moved` has to be close to 0. */
export function learn(T, use, { ownVar = 1.5, foeVar = 0.1, rounds = 5 } = {}) {
  const NH = HEROES.length, NI = ITEMS.length, NOISE = 2000, own = new Float64Array(NH * NI), foe = new Float64Array(NH * NI), cnt = new Float64Array(NH * NI), fc = new Float64Array(NH * NI);
  let n = 0; for (let r = 0; r < T.n; r++) if (use(r)) n++;
  const rows = new Uint32Array(n), d = new Float32Array(n); n = 0; for (let r = 0; r < T.n; r++) if (use(r)) rows[n++] = r;
  const W = 2 * NH, part = [0, 1, 2].map(() => ({ H: Array.from({ length: W }, () => new Float64Array(W + 1)) })), at = new Int32Array(7);
  for (let q = 0; q < n; q += 3) { const r = rows[q], H = part[stage(T.t[r])].H; at[0] = T.h[r]; for (let z = 0; z < 6; z++) at[z + 1] = NH + T.foe[r * 6 + z]; for (let a = 0; a < 7; a++) { const L = H[at[a]]; L[W] += T.rest[r]; for (let b = 0; b < 7; b++) L[at[b]]++; } }
  for (const p of part) { const H = p.H; for (let i = 0; i < W; i++) H[i][i] += 200; for (let i = 0; i < W; i++) { const v = H[i][i]; for (let j = i; j <= W; j++) H[i][j] /= v; for (let k = 0; k < W; k++) if (k !== i && H[k][i]) { const f = H[k][i]; for (let j = i; j <= W; j++) H[k][j] -= f * H[i][j]; } } p.w = H.map((q) => q[W]); }
  const hero = (r) => { const w = part[stage(T.t[r])].w; let s = w[T.h[r]]; for (let z = 0; z < 6; z++) s += w[NH + T.foe[r * 6 + z]]; return s; };
  for (let q = 0; q < n; q++) { const r = rows[q]; d[q] = T.rest[r] - hero(r); cnt[T.h[r] * NI + T.i[r]]++; for (let z = 0; z < 6; z++) fc[T.foe[r * 6 + z] * NI + T.i[r]]++; }
  let moved = 0;
  for (let it = 0; it < rounds; it++) { moved = 0;
    const so = new Float64Array(NH * NI); for (let q = 0; q < n; q++) { const r = rows[q]; so[T.h[r] * NI + T.i[r]] += d[q]; }
    for (let k = 0; k < so.length; k++) { const v = cnt[k] ? (own[k] * cnt[k] + so[k]) / (cnt[k] + NOISE / ownVar) : 0; so[k] = v - own[k]; own[k] = v; if (cnt[k] > 2000) moved = Math.max(moved, Math.abs(so[k])); }
    const sf = new Float64Array(NH * NI); for (let q = 0; q < n; q++) { const r = rows[q]; d[q] -= so[T.h[r] * NI + T.i[r]]; for (let z = 0; z < 6; z++) sf[T.foe[r * 6 + z] * NI + T.i[r]] += d[q]; }
    const next = new Float64Array(NH * NI); for (let k = 0; k < sf.length; k++) next[k] = fc[k] ? 0.4 * foe[k] + 0.6 * (foe[k] * fc[k] + sf[k]) / (fc[k] + NOISE / foeVar) : 0;
    // What an item does against everybody belongs to own, and what an enemy does to every item is no item effect.
    for (let c = 0; c < 2; c++) { for (let i = 0; i < NI; i++) { let a = 0, b = 0; for (let h = 0; h < NH; h++) { a += next[h * NI + i] * fc[h * NI + i]; b += fc[h * NI + i]; } for (let h = 0; h < NH; h++) next[h * NI + i] -= a / (b || 1); }
      for (let h = 0; h < NH; h++) { let a = 0, b = 0; for (let i = 0; i < NI; i++) { a += next[h * NI + i] * fc[h * NI + i]; b += fc[h * NI + i]; } for (let i = 0; i < NI; i++) next[h * NI + i] -= a / (b || 1); } }
    for (let k = 0; k < sf.length; k++) { sf[k] = next[k] - foe[k]; foe[k] = next[k]; if (fc[k] > 5000) moved = Math.max(moved, Math.abs(sf[k])); }
    for (let q = 0; q < n; q++) { const r = rows[q]; for (let z = 0; z < 6; z++) d[q] -= sf[T.foe[r * 6 + z] * NI + T.i[r]]; }
  }
  // On top of that: is the item better or worse than usual for this hero at this stage? when[stage][hero][item], and the same for all heroes together.
  const when = [0, 1, 2].map(() => new Float64Array(NH * NI)), wc = [0, 1, 2].map(() => new Float64Array(NH * NI)), g = [0, 1, 2].map(() => new Float64Array(NI)), gc = [0, 1, 2].map(() => new Float64Array(NI));
  for (let q = 0; q < n; q++) { const r = rows[q], s = stage(T.t[r]); g[s][T.i[r]] += d[q]; gc[s][T.i[r]]++; }
  for (let s = 0; s < 3; s++) for (let i = 0; i < NI; i++) g[s][i] /= gc[s][i] + NOISE / 1;
  for (let q = 0; q < n; q++) { const r = rows[q], s = stage(T.t[r]), k = T.h[r] * NI + T.i[r]; when[s][k] += d[q] - g[s][T.i[r]]; wc[s][k]++; }
  for (let s = 0; s < 3; s++) for (let k = 0; k < NH * NI; k++) when[s][k] = when[s][k] / (wc[s][k] + NOISE / 0.3) + g[s][k % NI];
  return { own, foe, when, stage, cnt, fc, hero, rows: n, moved };
}
