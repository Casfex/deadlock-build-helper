// Lets builds evolve: starts from known builds of a hero, changes an item, the order or the number of dear items, and keeps what gets a better mark from judge-build.mjs.
// Only items that enough players of the hero buy at that stage, and only together with items they were really bought with.
// Every way of playing (styles() of habits.mjs: the ability that is maxed first, with gun, spirit or both) evolves on its own, so a style that few players use is not lost among the others.
// Used by strongest.mjs. seeds: { hero id: [[item ids left to right], ...] }     out: [{ way: place in ways, items, stage, mark, bad, isles }]
import os from 'node:os'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { HEROES, ITEMS, TIMES } from './pack.mjs'; import { parts, mixOf } from './habits.mjs'; import { scorer, mixWorth, COST } from './judge-build.mjs';
const D = createRequire(import.meta.url)('../data/game-data.js'), NI = ITEMS.length, NT = TIMES.length, me = fileURLToPath(import.meta.url);
const LEAST = 0.02, PAIR = 0.003, FEW = 150, TOTAL = [54000, 64000], USE = 0.95, GENERATIONS = 400, POOL = 60, ISLANDS = 3; // share of players of this style who buy an item, and two items together, and never fewer than this many players; souls a whole build costs; part of the souls that is spent
const active = ITEMS.map((i) => !!D.items[i].active);
/** Buys the list left to right at the income of a normal player. Gives the mark, the stage every item is bought in and how many rules it breaks; null when it can not be bought at all. worth(item, moment, items you have). */
export function mark(habit, worth, list, weights) {
  const least = Math.max(LEAST, FEW / habit.players), pair = Math.max(PAIR * habit.players, FEW / 5), souls = habit.souls, own = []; let spent = 0, total = 0, weight = 0, cost = 0, k = 0, score = 0, w0 = 0, bad = 0; const stage = [], seen = new Set();
  const at = (s) => { if (s <= souls[0]) return TIMES[0] * s / souls[0]; for (let i = 1; i < NT; i++) if (s <= souls[i]) return TIMES[i - 1] + (TIMES[i] - TIMES[i - 1]) * (s - souls[i - 1]) / (souls[i] - souls[i - 1]); return TIMES[NT - 1] + (s - souls[NT - 1]) / 4; };
  const close = (until) => { while (k < weights.length && weights[k].t < until) { const q = weights[k++]; if (!cost) return false; const m = mixOf(own); const a = habit.alive[TIMES.indexOf(q.t)]; score += a * (q.sum * total + q.mean * weight / cost + (q.mix === null ? 0 : q.mix * mixWorth(habit, q.mix2, m))); w0 += a; } return true; };
  for (const i of list) { if (seen.has(i)) return null; for (const y of own) if (parts[y].has(i)) return null; let pay = COST[i]; const eaten = own.filter((y) => parts[i].has(y)); for (const y of eaten) pay -= COST[y]; const left = own.filter((y) => !parts[i].has(y)); let slots = Math.min(12, 9 + Math.floor((spent + pay) / USE / 9000));
    if (left.length >= slots) { let low = 0; for (let j = 1; j < left.length; j++) if (COST[left[j]] < COST[left[low]]) low = j; if (COST[left[low]] >= COST[i]) bad++; pay -= COST[left[low]] / 2; left.splice(low, 1); }
    spent += Math.max(0, pay); const t = at(spent / USE); if (!close(t)) return null; let z = 0; while (z + 1 < NT && TIMES[z + 1] < t) z++; const s = t < 720 ? 0 : t < 1200 ? 1 : 2; if (habit.bought[s][i] < least) bad++;
    for (const y of seen) if (habit.together[y * NI + i] < pair && !parts[i].has(y)) bad++; own.length = 0; own.push(...left); let act = active[i] ? 1 : 0; for (const y of seen) if (active[y] && ![i, ...seen].some((x) => parts[x].has(y))) act++; if (act > 4) bad++; // also counts what was sold: the app may keep it
    const v = worth(i, z, own); total += v; weight += v * COST[i]; cost += COST[i]; own.push(i); seen.add(i); stage.push(s); }
  bad += Math.max(0, TOTAL[0] - spent, spent - TOTAL[1]) / 3000; close(Infinity); return { score: score / w0, stage, bad };
}
if (!isMainThread && workerData?.evolve) {
  const { H, model, seeds, ways, next: turn, weights } = workerData.evolve, all = scorer(model); let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, int = (n) => Math.floor(rnd() * n);
  for (let way; (way = Atomics.add(turn, 0, 1)) < ways.length;) { const { h, f } = ways[way], habit = H[way], worth = (i, z, own) => all(h, i, z, own, f), least = Math.max(LEAST, FEW / habit.players); seed = 12345 + way;
    const pool = ITEMS.map((_, i) => i).filter((i) => [0, 1, 2].some((s) => habit.bought[s][i] >= least)), test = (l) => mark(habit, worth, l, weights), better = (x, y) => x.m.bad - y.m.bad || y.m.score - x.m.score; // rules first, then the mark
    const change = (l) => { const x = [...l], n = 1 + int(3); for (let q = 0; q < n; q++) { const a = int(x.length), r = rnd(); if (r < 0.4) x[a] = pool[int(pool.length)]; else if (r < 0.65) { const [i] = x.splice(a, 1); x.splice(Math.max(0, Math.min(x.length, a + int(9) - 4)), 0, i); } else if (r < 0.8) x.splice(a, 0, pool[int(pool.length)]); else if (r < 0.9) x.splice(a, 1); else { const b = int(x.length); [x[a], x[b]] = [x[b], x[a]]; } } return x; };
    const usual = []; [6, 5, 8].forEach((n, s) => pool.filter((i) => !usual.includes(i)).sort((a, b) => habit.bought[s][b] - habit.bought[s][a]).slice(0, n).forEach((i) => usual.push(i))); // what players of this style buy most
    const start = [...(seeds[HEROES[h]] || []), usual.map((i) => ITEMS[i])].map((l) => l.map((i) => ITEMS.indexOf(Number(i))).filter((i) => i >= 0)).map((l) => { const out = []; for (const i of l) if (!out.includes(i) && !out.some((y) => parts[y].has(i))) out.push(i); return out; }).filter(test); if (!start.length) { parentPort.postMessage({ way, none: true }); continue; }
    const ends = []; for (let isle = 0; isle < ISLANDS; isle++) { let P = start.map((l) => ({ l, m: test(l) })), known = new Set(P.map((x) => x.l.join()));
      for (let g = 0; g < GENERATIONS; g++) { const next = [...P]; for (let c = 0; c < POOL * 2; c++) { let l = P[Math.min(int(P.length), int(P.length))].l; if (rnd() < 0.25) { const b = P[int(P.length)].l, cut = int(l.length), head = l.slice(0, cut); l = [...head, ...b.filter((i, j) => j >= Math.min(cut, b.length - 1) && !head.includes(i))]; } l = change(l); const key = l.join(); if (known.has(key)) continue; const m = test(l); if (m) { known.add(key); next.push({ l, m }); } }
        next.sort(better); P = next.slice(0, POOL); } ends.push(P[0]); }
    ends.sort(better); parentPort.postMessage({ way, items: ends[0].l.map((i) => ITEMS[i]), stage: ends[0].m.stage, mark: ends[0].m.score, bad: ends[0].m.bad, isles: ends.map((x) => +x.m.score.toFixed(2)) }); }
  parentPort.postMessage(null);
}
/** What the parts of a mark weigh at every moment, measured with judge-build.mjs on 14 and 15 December 2026. */
export const WEIGHTS = [[720, 0.13, 1.9, 0.4, 0], [900, 0.13, 1.9, 0.4, 1], [1200, 0.07, 2.1, 0.3, 2], [1500, 0.02, 2.3, 0.3, 3], [1800, 0.02, 2.2, null], [2100, 0.02, 2.2, null]].map(([t, sum, mean, mix, mix2]) => ({ t, sum, mean, mix, mix2 }));
export async function evolve({ seeds, ways, H, model, weights = WEIGHTS }) {
  const N = Math.max(4, os.cpus().length - 2), out = [], next = new Int32Array(new SharedArrayBuffer(4)); // whoever is done takes the next way, so no core waits for another
  await Promise.all(Array.from({ length: N }, () => new Promise((ok, no) => { const w = new Worker(me, { workerData: { evolve: { H, model, seeds, weights, ways, next } } }); w.on('error', no); w.on('message', (x) => { if (!x) return ok(); if (!x.none) out.push(x); }); }))); return out;
}
