// Learns the scores on older days and checks them on the newest days. Usage: node sim/holdout.mjs <data dir>
import { table, learn, ITEMS } from './table.mjs';
const T = await table(process.argv[2]), NI = ITEMS.length, NEW = 5;
const M = learn(T, (r) => T.day[r] > NEW + 1); console.log('matches', T.matches, 'purchases', T.n, 'learned from', M.rows, 'last change', M.moved.toFixed(3));
const test = []; for (let r = 0; r < T.n; r++) if (T.day[r] <= NEW) test.push(r);
const foe = (r, f = () => 1) => { let s = 0; for (let z = 0; z < 6; z++) s += f(T.lvl[r * 6 + z]) * M.foe[T.foe[r * 6 + z] * NI + T.i[r]]; return s; }, own = (r) => M.own[T.h[r] * NI + T.i[r]];
// Compared within one player's hero, so a strong hero is not mistaken for a good item.
function slope(name, use, x, key = (r) => T.h[r]) { const rows = test.filter(use), g = new Map(), a = rows.map(x), b = rows.map((r) => T.rest[r] - M.hero(r)); rows.forEach((r, i) => { const q = g.get(key(r)) || [0, 0, 0]; q[0] += a[i]; q[1] += b[i]; q[2]++; g.set(key(r), q); });
  let xy = 0, xx = 0; rows.forEach((r, i) => { const q = g.get(key(r)); a[i] -= q[0] / q[2]; b[i] -= q[1] / q[2]; xy += a[i] * b[i]; xx += a[i] * a[i]; }); const k = xy / xx, per = new Map(); rows.forEach((r, i) => per.set(T.match[r], (per.get(T.match[r]) || 0) + a[i] * (b[i] - k * a[i]))); const se = Math.sqrt([...per.values()].reduce((s, v) => s + v * v, 0)) / xx;
  console.log(name.padEnd(56), String(rows.length).padStart(8), 'slope', k.toFixed(2).padStart(6), '+-' + (1.96 * se).toFixed(2), ' spread', Math.sqrt(xx / rows.length).toFixed(2), 'points'); }
const top = (r) => Math.max(...T.lvl.subarray(r * 6, r * 6 + 6)), all = () => true, sum = (r) => foe(r), ii = (r) => T.h[r] * 256 + T.i[r];
console.log('\nNew days; slope 1 = right, 0 = says nothing');
slope('own-hero score', all, own); slope('enemy-team score', all, sum, ii); slope('both together', all, (r) => own(r) + foe(r));
slope('enemy-team score, before 12 minutes', (r) => T.t[r] < 0.8, sum, ii); slope('enemy-team score, 12-20 minutes', (r) => T.t[r] >= 0.8 && T.t[r] < 1.34, sum, ii); slope('enemy-team score, later', (r) => T.t[r] >= 1.34, sum, ii);
console.log('\nDoes it matter how rich that enemy is?');
for (const [n, lo, hi] of [['poor, below 0.9x', 0, 90], ['0.9-1.05x', 90, 105], ['1.05-1.15x', 105, 115], ['strong, 1.15-1.35x', 115, 135], ['very fed, 1.35x+', 135, 999]]) slope('score against enemies who are ' + n, all, (r) => foe(r, (l) => (l >= lo && l < hi ? 1 : 0)), ii);
console.log('\nDoes it matter how you are doing?');
for (const [n, f] of [['you ahead 1.1x+', (r) => T.lead[r] > 0.095], ['about even', (r) => Math.abs(T.lead[r]) <= 0.095], ['you behind', (r) => T.lead[r] < -0.095]]) { slope('enemy-team score, ' + n, f, sum, ii); slope('  only the richest enemies (1.15x+), ' + n, (r) => f(r) && top(r) >= 115, (r) => foe(r, (l) => (l >= 115 ? 1 : 0)), ii); }

console.log('\nDoes it matter when you buy it?');
const when = (r) => M.when[M.stage(T.t[r])][T.h[r] * NI + T.i[r]];
slope('better or worse at this stage', all, when, ii); slope('hero score and stage together', all, (r) => own(r) + when(r)); slope('all three together', all, (r) => own(r) + when(r) + foe(r));
