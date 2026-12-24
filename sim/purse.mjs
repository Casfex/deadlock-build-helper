// What do unspent souls cost? Same souls earned, same team score: does the player who spent more win more? Usage: node sim/purse.mjs <data dir>
import { normalFile } from './events.mjs';
import fs from 'node:fs'; import os from 'node:os'; import zlib from 'node:zlib'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../data/game-data.js'), S = process.argv[2], PARTS = Math.max(2, Math.min(8, os.cpus().length - 4)), TIMES = [360, 540, 720, 900, 1200, 1500, 1800, 2100], mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
if (process.env.PART === undefined) {
  const rows = (await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((ok, no) => { const p = spawn(process.execPath, [fileURLToPath(import.meta.url), S], { env: { ...process.env, PART: String(i) }, stdio: ['ignore', 'pipe', 'inherit'] }); try { os.setPriority(p.pid, 10); } catch { /* not important */ } const b = []; p.stdout.on('data', (d) => b.push(d)); p.on('close', (c) => (c ? no(new Error('part ' + i)) : ok(Buffer.concat(b)))); })))).map((b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
  const N = 7, n = rows.reduce((s, r) => s + r.length / N, 0), A = new Float32Array(n * N); let o = 0; for (const r of rows) { A.set(r, o); o += r.length; }
  // columns: match, t, team, lead, win, unspent souls, own souls
  console.log('moments', n); const row = (i, c) => A[i * N + c];
  for (const t of TIMES) { const g = []; for (let i = 0; i < n; i++) if (row(i, 1) === t) g.push(i); const u = g.map((i) => row(i, 5)).sort((a, b) => a - b); if (!g.length) continue;
    // logistic: win ~ 1 + team + lead + unspent (per 1,000)
    const w = [0, 0, 0, 0], X = (i) => [1, row(i, 2), row(i, 3), Math.min(row(i, 5), 8000) / 1000]; let H;
    for (let it = 0; it < 6; it++) { H = w.map(() => new Float64Array(5)); for (const i of g) { const x = X(i), p = 1 / (1 + Math.exp(-x.reduce((s, v, k) => s + v * w[k], 0))); for (let a = 0; a < 4; a++) { H[a][4] += x[a] * (row(i, 4) - p); for (let b = 0; b < 4; b++) H[a][b] += x[a] * x[b] * p * (1 - p); } } const M = H.map((q) => q.slice()); for (let a = 0; a < 4; a++) { const d = M[a][a]; for (let b = a; b < 5; b++) M[a][b] /= d; for (let k = 0; k < 4; k++) if (k !== a) { const f = M[k][a]; for (let b = a; b < 5; b++) M[k][b] -= f * M[a][b]; } } for (let a = 0; a < 4; a++) w[a] += M[a][4]; }
    const se = 1.96 / Math.sqrt(H[3][3]) * 25 * 1.3;
    const P = (i) => { const x = X(i); x[3] = 0; return 1 / (1 + Math.exp(-x.reduce((s, v, k) => s + v * w[k], 0))); };
    const bins = [[0, 800], [800, 1600], [1600, 3200], [3200, 4800], [4800, 6400], [6400, 1e9]].map(([a, b]) => { const q = g.filter((i) => row(i, 5) >= a && row(i, 5) < b); return q.length > 300 ? (100 * mean(q.map((i) => row(i, 4) - P(i)))).toFixed(1) : '-'; });
    console.log(`${t / 60} min`.padEnd(7), 'players', String(g.length).padStart(7), 'usual unspent', Math.round(u[u.length >> 1]), 'most (90%)', Math.round(u[Math.floor(u.length * .9)]), ' per 1,000 unspent', (w[3] * 25).toFixed(2), '+-' + se.toFixed(2), ' by amount (<800, 1600, 3200, 4800, 6400, more):', bins.join(' ')); }
  process.exit(0);
}
const day0 = Math.floor(Date.now() / 86400000) * 86400, tree = (id, out = new Set()) => { for (const c of D.items[id]?.components || []) if (!out.has(c)) { out.add(c); tree(c, out); } return out; }, T = Object.fromEntries(Object.keys(D.items).map((i) => [i, tree(i)])), out = [], seen = new Set();
for (const f of fs.readdirSync(S + '/real').filter(normalFile).filter((_, i) => i % PARTS === Number(process.env.PART)).filter((_, i) => i % 2 === 0)) for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(S + '/real/' + f)))) { if (seen.has(m.id)) continue; seen.add(m.id);
  // Souls spent by a moment: the price of every purchase, less the parts that went into it and half back for what was sold.
  const paid = m.p.map((p) => { const have = new Map(), pay = []; for (const [s, id, sold] of p.i.filter((x) => D.items[x[1]]?.tier < 5).sort((a, b) => a[0] - b[0])) { let c = D.items[id].cost; for (const k of T[id]) if (have.has(k)) { c -= D.items[k].cost; have.delete(k); } have.set(id, s); pay.push([s, Math.max(0, c)]); if (sold) pay.push([sold, -D.items[id].cost / 2]); } return pay; });
  for (const t of TIMES) { const b = m.p.map((q) => q.s.find((s) => s[0] === t)?.[1]); if (b.some((x) => !x)) continue; const side = [0, 1].map((k) => mean(b.filter((_, j) => m.p[j].t === 'Team' + k)));
    m.p.forEach((p, i) => { const k = Number(p.t.slice(4)), left = b[i] - paid[i].filter((x) => x[0] <= t).reduce((s, x) => s + x[1], 0); if (left < -400 || left > 25000) return; out.push(m.id % 1e6, t, Math.log(side[k] / side[1 - k]), Math.log(b[i] / side[1 - k]), m.win === p.t ? 1 : 0, Math.max(0, left), b[i]); }); } }
fs.writeSync(2, ''); const buf = Buffer.from(new Float32Array(out).buffer); let at = 0; while (at < buf.length) { try { at += fs.writeSync(1, buf, at); } catch (e) { if (e.code !== 'EAGAIN') throw e; } } process.exit(0);
