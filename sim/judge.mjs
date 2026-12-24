// Replays real matches of the newest days with every version of the advice: real enemy team, real souls of everybody, real income.
// Judged with scores learned on those days, while the advice only knows older days. Usage: node sim/judge.mjs <data dir>
import { normalFile } from './events.mjs';
import fs from 'node:fs'; import os from 'node:os'; import zlib from 'node:zlib'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K = { ...r('../data/knowledge.js') }, S = process.argv[2], day0 = Math.floor(Date.now() / 86400000) * 86400;
const src = fs.readFileSync(new URL('../js/engine.js', import.meta.url), 'utf8'), make = (o = {}) => { let t = src; for (const [k, v] of Object.entries(o)) t = t.replace(new RegExp(`const ${k} = [-\\d.]+`), `const ${k} = ${v}`); const m = { exports: {} }; new Function('module', t)(m); return m.exports; };
const old = JSON.parse(fs.readFileSync(S + '/scores-old.json')), fresh = JSON.parse(fs.readFileSync(S + '/scores-new.json')), know = { ...K, own: old.own, foe: old.foe, when: old.when }, E = make(), raw = JSON.parse(fs.readFileSync(S + '/builds.json'));
delete K.own; delete K.against; delete K.foe; delete know.against;
const V = { 'plain build, left to right': [r(S + '/engine-before-early.js'), K, false]};
const C = r(S + '/engine-counters-only.js'); V['installed today'] = [C, { ...know, when: undefined }, true]; V['same, with stages'] = [make({ ORDER: 99 }), know, true];
for (const [o, l] of [[1.5, 4], [0.75, 4], [0.75, 8], [0.3, 4], [0.3, 8]]) V[`order (${o}, ${l} ahead)`] = [make({ ORDER: o, LOOK: l }), know, true];
const part = process.env.PART, PARTS = Math.max(2, Math.min(8, os.cpus().length - 4)), names = Object.keys(V);
if (part === undefined) {
  const got = (await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((ok, no) => { const p = spawn(process.execPath, [fileURLToPath(import.meta.url), S], { env: { ...process.env, PART: String(i) }, stdio: ['ignore', 'pipe', 'inherit'] }); try { os.setPriority(p.pid, 10); } catch { /* not important */ } let s = ''; p.stdout.on('data', (d) => { s += d; }); p.on('close', (c) => (c ? no(new Error('part ' + i)) : ok(JSON.parse(s)))); })))).flat();
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length, show = (title, g) => { console.log(`\n${title}: ${g.length} players`); const b = names.indexOf('plain build, left to right'); names.forEach((n, k) => { const v = g.map((x) => x.v[k][0]), d = g.map((x) => x.v[k][0] - x.v[b][0]), m = mean(d), se = Math.sqrt(mean(d.map((x) => (x - m) ** 2)) / d.length); console.log(n.padEnd(40), 'score', mean(v).toFixed(3).padStart(7), ' vs plain', (m >= 0 ? '+' : '') + m.toFixed(3), '+-' + (1.96 * se).toFixed(3), ' counters/early per match', mean(g.map((x) => x.v[k][1])).toFixed(2), ' changed purchases', mean(g.map((x) => x.v[k][2])).toFixed(2)); }); };
  show('Everybody', got); show('Ahead (1.1x+ at 15 minutes)', got.filter((x) => x.lead >= 1.1)); show('Behind', got.filter((x) => x.lead < 0.95)); process.exit(0);
}
const builds = Object.fromEntries(Object.keys(raw).map((h) => [h, raw[h].map((b) => E.normalizeBuild(b, D)).filter((b) => b.sections.length).slice(0, 3)])), out = [], TIMES = [180, 360, 540, 720, 900, 1200, 1500, 1800, 2100];
const files = fs.readdirSync(S + '/real').filter(normalFile).filter((f) => day0 - Number(f.match(/-(\d+)/)[1]) <= 5 * 86400).filter((_, i) => i % PARTS === Number(part)), stop = Date.now() + 40000; let n = 0;
for (const f of files) for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(S + '/real/' + f))).slice(0, 12)) { if (Date.now() > stop) break;
  const i = n++ % 12, p = m.p[i], b = builds[p.h]?.[n % (builds[p.h]?.length || 1)]; if (!b || !fresh.own[p.h]) continue;
  const steps = TIMES.map((t) => [t, m.p.map((q) => q.s.find((s) => s[0] === t)?.[1])]).filter((x) => x[1].every(Boolean)); if (steps.length < 5) continue;
  const foes = m.p.map((q, j) => [q, j]).filter(([q]) => q.t !== p.t), at = steps.find((x) => x[0] === 900)?.[1]; if (!at || foes.length !== 6) continue;
  const value = (id, t) => (fresh.own[p.h][id] || 0) + (fresh.when[t < 710 ? 0 : t < 1170 ? 1 : 2][p.h]?.[id] || 0) + foes.reduce((a, [q]) => a + (fresh.foe[q.h]?.[id] || 0), 0), res = []; let plain = null;
  for (const name of names) { const [G, kn, sees] = V[name]; let s = G.newState(b), spent = 0, total = 0, cost = 0, extra = 0; const list = [];
    for (const [t, w] of steps) { const all = w.reduce((a, x) => a + x, 0) / 12; s = { ...s, slots: Math.min(12, 9 + Math.floor(w[i] / 9000)), enemies: sees ? foes.map(([q, j]) => ({ heroId: q.h, lane: q.lane === p.lane, fed: w[j] >= all * 1.35 && w[j] >= all + 1500 ? 2 : w[j] >= all * 1.15 && w[j] >= all + 500 ? 1 : 0 })) : [] };
      for (let z = 0; z < 12; z++) { const q = G.recommend(s, D, kn); if (!q.next) break; const back = q.slots.sell ? D.items[q.slots.sell].cost / 2 : 0; if (spent + q.next.pay - back > w[i]) break; if (q.slots.sell) s = G.sell(s, q.slots.sell); s = G.buy(s, q.next.itemId, D); spent += q.next.pay - back; const c = D.items[q.next.itemId].cost; total += c * value(q.next.itemId, t); cost += c; list.push(q.next.itemId); if (q.next.kind === 'counter') extra++; } }
    if (!plain) plain = new Set(list); res.push([cost ? total / cost : 0, extra, list.filter((x) => !plain.has(x)).length]); }
  out.push({ lead: at[i] / (foes.reduce((a, [, j]) => a + at[j], 0) / 6), v: res }); }
fs.writeSync(1, JSON.stringify(out)); process.exit(0);
