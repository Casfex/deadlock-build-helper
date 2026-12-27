// Is what js/pace.js says true? Runs it on public matches as the app would see them, and compares the points it says you lost with who really won.
// Usage: node sim/pace/check.mjs <data dir> [files]
import fs from 'node:fs'; import zlib from 'node:zlib'; import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), P = need('../../data/pace.js'), { analyse } = need('../../js/pace.js'), dir = process.argv[2] + '/deep', all = fs.readdirSync(dir).sort(), n = Number(process.argv[3] || 16), files = all.filter((_, i) => i % Math.ceil(all.length / n) === 0);
const at = (s, t) => { let a = [0, 0]; for (const x of s) { if (x[0] >= t) return a[1] + (x[1] - a[1]) * (x[0] === a[0] ? 0 : (t - a[0]) / (x[0] - a[0])); a = x; } return a[1]; };
const bins = [[0, 1], [1, 3], [3, 6], [6, 10], [10, 15], [15, 25], [25, 999]].map((b) => ({ b, n: 0, w: 0, s: 0 })), worst = {}, kind = { souls: 0, deaths: 0 };
for (const f of files) for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(dir + '/' + f)))) for (const p of m.p) {
  const souls = []; for (let t = 1; t <= m.len / 60; t++) { const w = m.p.map((x) => at(x.s, t * 60)), mine = at(p.s, t * 60); souls.push([t, Math.round(mine / 1000 * (t < 10 ? 10 : 1)) * (t < 10 ? 100 : 1000), (w.reduce((a, b) => a + b, 0) - mine) / 11]); }
  const x = analyse({ heroId: p.h, minutes: Math.floor(m.len / 60), souls, at: p.d.map((d) => d[0] / 60), hurt: [] }, P); if (!x || !x.parts.length) continue;
  const lost = x.parts.reduce((a, q) => a + q.points, 0), b = bins.find((q) => lost < q.b[1]); b.n++; b.s += lost; b.w += p.t === m.win || p.t === 'Team' + m.win ? 1 : 0;
  const k = x.worst ? x.worst.part : 'none'; worst[k] = (worst[k] || 0) + 1; if (x.worst) kind[x.worst.soulPoints > x.worst.deathPoints ? 'souls' : 'deaths']++;
}
for (const b of bins) console.log(`says ${b.b[0]} to ${b.b[1]} points lost:`.padEnd(32), b.n, 'players,', 'mean', (b.s / b.n).toFixed(1), '-> really wins', (b.w / b.n * 100).toFixed(1) + '%');
console.log('costliest part', worst, kind);
