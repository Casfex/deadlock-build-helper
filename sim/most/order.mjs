// The order to buy a build in. The test says which items to own, not when: buying a dear item before real players do is not proven, and you play weak while you save for it.
import fs from 'node:fs'; import zlib from 'node:zlib'; import { D } from './calc.mjs'; import { comp } from './rows.mjs';
const FEW = 20, cost = (i) => D.items[i]?.cost || 0;
/** Per hero and item: the souls players had put in items when they bought it, at which 9 of 10 buyers had at least that much. From the matches in <dir>/check. Items hardly anyone buys on a hero use all heroes. */
export function moments(dir) {
  const seen = {}, add = (h, i, v) => ((seen[h] ??= {})[i] ??= []).push(v);
  for (const f of fs.readdirSync(dir + '/check').filter((x) => x.endsWith('.gz'))) for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(`${dir}/check/${f}`)))) for (const p of m.p) { let souls = 0; for (const [, i] of [...p.i].sort((a, b) => a[0] - b[0])) { if (!cost(i)) continue; add(p.h, i, souls); add('all', i, souls); souls += cost(i); } }
  const low = (list) => list.sort((a, b) => a - b)[Math.floor(list.length * 0.1)], out = {};
  for (const h of Object.keys(seen)) { out[h] = {}; for (const [i, l] of Object.entries(seen[h])) if (l.length >= FEW) out[h][i] = low(l); }
  return (hero, i) => out[hero]?.[i] ?? out.all[i] ?? 0;
}
/** Keeps the order of the list, but an item waits until players of this hero really buy it. Is nothing left that is not too early, then the one that is closest. */
export function order(list, hero, from) {
  const left = [...list], out = []; let souls = 0;
  while (left.length) { const free = left.filter((i) => !left.some((y) => comp[i].has(y))), next = free.find((i) => from(hero, i) <= souls) ?? free.reduce((a, i) => (from(hero, i) < from(hero, a) ? i : a)); left.splice(left.indexOf(next), 1); out.push(next); souls += cost(next); }
  return out;
}
