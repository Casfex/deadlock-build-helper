// Does having fewer gun and spirit items than good players cost damage, kills or wins? Same hero, same minute, same souls, same team lead.
// Usage: node sim/pace/share.mjs <data dir> [files]
import fs from 'node:fs'; import zlib from 'node:zlib'; import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), P = need('../../data/pace.js'), D = need('../../data/game-data.js'), dir = process.argv[2] + '/deep', all = fs.readdirSync(dir).sort(), n = Number(process.argv[3] || 56), files = all.filter((_, i) => i % Math.ceil(all.length / n) === 0);
const at = (s, t, k) => { let a = [0, 0, 0, 0, 0, 0, 0, 0]; for (const x of s) { if (x[0] >= t) return a[k] + (x[k] - a[k]) * (x[0] === a[0] ? 0 : (t - a[0]) / (x[0] - a[0])); a = x; } return a[k]; };
const cells = {}, rows = [], G = [[-99, -40], [-40, -25], [-25, -10], [-10, 10], [10, 25], [25, 99]];
for (const f of files) for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(dir + '/' + f)))) [10, 15, 20].forEach((t, k) => {
  const s = t * 60, e = s + 600; if (m.len < e) return; const nw = m.p.map((p) => at(p.s, s, 1)), team = {}; m.p.forEach((p, i) => { team[p.t] = (team[p.t] || 0) + nw[i]; }); const sum = nw.reduce((a, b) => a + b, 0);
  m.p.forEach((p, i) => { let c = 0, h = 0; for (const x of p.i) { const it = D.items[x[1]]; if (!it || x[0] > s || (x[2] && x[2] <= s)) continue; c += it.cost; if (it.slot !== 'vitality') h += it.cost; } if (!c || !P.heroes[p.h]) return;
    const lead = Math.max(-4, Math.min(4, Math.round((2 * team[p.t] / sum - 1) * 20))), key = [p.h, k, Math.min(15, Math.floor(nw[i] / (1500 * (k + 1)))), lead].join(), y = [at(p.s, e, 5) - at(p.s, s, 5), at(p.s, e, 2) - at(p.s, s, 2), p.d.filter((d) => d[0] >= s && d[0] < e).length, p.t === m.win || p.t === 'Team' + m.win ? 1 : 0];
    const q = cells[key] ||= [0, 0, 0, 0, 0]; q[0]++; y.forEach((v, j) => { q[j + 1] += v; }); rows.push([key, k, h / c * 100 - P.heroes[p.h].best.hurt[k], ...y]); });
});
for (let k = 0; k < 3; k++) for (const g of G) { const o = [0, 0, 0, 0, 0], x = [0, 0, 0, 0]; for (const r of rows) { if (r[1] !== k || r[2] < g[0] || r[2] >= g[1]) continue; const c = cells[r[0]]; if (c[0] < 20) continue; o[0]++; for (let j = 0; j < 4; j++) { o[j + 1] += r[3 + j]; x[j] += c[j + 1] / c[0]; } }
  const d = (j) => ((o[j + 1] / x[j] - 1) * 100).toFixed(1).padStart(5) + '%'; if (o[0] > 200) console.log(`minute ${[10, 15, 20][k]}, ${g[0]} to ${g[1]} percent points gun and spirit against good players:`.padEnd(78), String(o[0]).padStart(6), '| damage', d(0), 'kills', d(1), 'deaths', d(2), '| wins', ((o[4] - x[3]) / o[0] * 100).toFixed(1).padStart(5), 'points'); }
