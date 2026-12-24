// Learns the item scores and saves them. Usage: node sim/scores.mjs <data dir> [all]
// Without "all": learned on older days (scores-old.json) and separately on the newest days (scores-new.json), to test one with the other.
import fs from 'node:fs'; import { table, learn, HEROES, ITEMS } from './table.mjs';
const S = process.argv[2], T = await table(S), NI = ITEMS.length, V = { ownVar: 3, foeVar: 0.1 };
const pack = (a, c, least) => Object.fromEntries(HEROES.map((h, k) => [h, Object.fromEntries(ITEMS.map((i, j) => [i, a[k * NI + j], c[k * NI + j]]).filter((x) => x[2] >= least).map(([i, v]) => [i, Math.round(v * 100) / 100]))]).filter(([, m]) => Object.keys(m).length));
const save = (name, use) => { const M = learn(T, use, V); fs.writeFileSync(`${S}/scores-${name}.json`, JSON.stringify({ matches: T.matches, own: pack(M.own, M.cnt, 300), foe: pack(M.foe, M.fc, 1500), when: M.when.map((w) => pack(w, M.cnt, 300)) })); console.log(name, 'purchases', M.rows, 'last change', M.moved.toFixed(3)); };
if (process.argv[3] === 'all') save('all', () => true); else { save('old', (r) => T.day[r] > 6); save('new', (r) => T.day[r] <= 5); }
