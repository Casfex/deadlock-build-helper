// Lets builds evolve: starts from known builds of a hero, changes an item, the order or the number of dear items, and keeps what gets a better mark from judge-build.mjs.
// Only items that enough players of the hero buy at that stage, and only together with items they were really bought with.
// Used by strongest.mjs. seeds: { hero id: [[item ids left to right], ...] }     out: { hero id: { items, stage, mark, seeds: [[mark, broken rules]] } }
import fs from 'node:fs'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { HEROES, ITEMS, TIMES } from './pack.mjs'; import { habits, parts, mixOf, AT } from './habits.mjs'; import { loadModel, scorer, mixWorth, COST, dayOf } from './judge-build.mjs';
const D = createRequire(import.meta.url)('../data/game-data.js'), NI = ITEMS.length, NT = TIMES.length, me = fileURLToPath(import.meta.url);
const LEAST = 0.05, PAIR = 0.01, TOTAL = [54000, 64000], USE = 0.95, GENERATIONS = 400, POOL = 60, ISLANDS = 3; // share of players who buy an item, and two items together; souls a whole build costs; part of the souls that is spent
const active = ITEMS.map((i) => !!D.items[i].active);
/** Buys the list left to right at the income of a normal player. Gives the mark, the stage every item is bought in and how many rules it breaks; null when it can not be bought at all. known: how much a common item counts for. */
export function mark(H, h, worth, list, weights, known = 0) {
  const habit = H[h], souls = habit.souls, own = []; let spent = 0, total = 0, weight = 0, cost = 0, k = 0, score = 0, w0 = 0, bad = 0; const stage = [], seen = new Set();
  const at = (s) => { if (s <= souls[0]) return TIMES[0] * s / souls[0]; for (let i = 1; i < NT; i++) if (s <= souls[i]) return TIMES[i - 1] + (TIMES[i] - TIMES[i - 1]) * (s - souls[i - 1]) / (souls[i] - souls[i - 1]); return TIMES[NT - 1] + (s - souls[NT - 1]) / 4; };
  const close = (until) => { while (k < weights.length && weights[k].t < until) { const q = weights[k++]; if (!cost) return false; const m = mixOf(own); const a = habit.alive[TIMES.indexOf(q.t)]; score += a * (q.sum * total + q.mean * weight / cost + (q.mix === null ? 0 : q.mix * mixWorth(habit, q.mix2, m))); w0 += a; } return true; };
  for (const i of list) { if (seen.has(i)) return null; for (const y of own) if (parts[y].has(i)) return null; let pay = COST[i]; const eaten = own.filter((y) => parts[i].has(y)); for (const y of eaten) pay -= COST[y]; const left = own.filter((y) => !parts[i].has(y)); let slots = Math.min(12, 9 + Math.floor((spent + pay) / USE / 9000));
    if (left.length >= slots) { let low = 0; for (let j = 1; j < left.length; j++) if (COST[left[j]] < COST[left[low]]) low = j; if (COST[left[low]] >= COST[i]) bad++; pay -= COST[left[low]] / 2; left.splice(low, 1); }
    spent += Math.max(0, pay); const t = at(spent / USE); if (!close(t)) return null; let z = 0; while (z + 1 < NT && TIMES[z + 1] < t) z++; const s = t < 720 ? 0 : t < 1200 ? 1 : 2; if (habit.bought[s][i] < LEAST) bad++;
    for (const y of seen) if (habit.together[y * NI + i] < PAIR * habit.players && !parts[i].has(y)) bad++; own.length = 0; own.push(...left); let act = active[i] ? 1 : 0; for (const y of seen) if (active[y] && ![i, ...seen].some((x) => parts[x].has(y))) act++; if (act > 4) bad++; // also counts what was sold: the app may keep it
    const v = worth(h, i, z, own) + known * Math.log(Math.max(0.01, habit.bought[s][i]) / 0.1); total += v; weight += v * COST[i]; cost += COST[i]; own.push(i); seen.add(i); stage.push(s); }
  bad += Math.max(0, TOTAL[0] - spent, spent - TOTAL[1]) / 3000; close(Infinity); return { score: score / w0, stage, bad };
}
if (!isMainThread && workerData?.evolve) {
  const { H, model, seeds, heroes, weights, known } = workerData.evolve, worth = scorer(model); let seed = 12345 + heroes[0]; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, int = (n) => Math.floor(rnd() * n);
  for (const h of heroes) { const pool = ITEMS.map((_, i) => i).filter((i) => [0, 1, 2].some((s) => H[h].bought[s][i] >= LEAST)), test = (l) => mark(H, h, worth, l, weights, known), better = (x, y) => x.m.bad - y.m.bad || y.m.score - x.m.score; // rules first, then the mark
    const change = (l) => { const x = [...l], n = 1 + int(3); for (let q = 0; q < n; q++) { const a = int(x.length), r = rnd(); if (r < 0.4) x[a] = pool[int(pool.length)]; else if (r < 0.65) { const [i] = x.splice(a, 1); x.splice(Math.max(0, Math.min(x.length, a + int(9) - 4)), 0, i); } else if (r < 0.8) x.splice(a, 0, pool[int(pool.length)]); else if (r < 0.9) x.splice(a, 1); else { const b = int(x.length); [x[a], x[b]] = [x[b], x[a]]; } } return x; };
    const start = (seeds[HEROES[h]] || []).map((l) => l.map((i) => ITEMS.indexOf(Number(i))).filter((i) => i >= 0)).map((l) => { const out = []; for (const i of l) if (!out.includes(i) && !out.some((y) => parts[y].has(i))) out.push(i); return out; }).filter(test); if (!start.length) { parentPort.postMessage({ h, none: true }); continue; }
    const ends = []; for (let isle = 0; isle < ISLANDS; isle++) { let P = start.map((l) => ({ l, m: test(l) })), known = new Set(P.map((x) => x.l.join()));
      for (let g = 0; g < GENERATIONS; g++) { const next = [...P]; for (let c = 0; c < POOL * 2; c++) { let l = P[Math.min(int(P.length), int(P.length))].l; if (rnd() < 0.25) { const b = P[int(P.length)].l, cut = int(l.length), head = l.slice(0, cut); l = [...head, ...b.filter((i, j) => j >= Math.min(cut, b.length - 1) && !head.includes(i))]; } l = change(l); const key = l.join(); if (known.has(key)) continue; const m = test(l); if (m) { known.add(key); next.push({ l, m }); } }
        next.sort(better); P = next.slice(0, POOL); } ends.push(P[0]); }
    ends.sort(better); parentPort.postMessage({ h, items: ends[0].l.map((i) => ITEMS[i]), stage: ends[0].m.stage, mark: ends[0].m.score, bad: ends[0].m.bad, isles: ends.map((x) => +x.m.score.toFixed(2)), seeds: start.map((l) => [+test(l).score.toFixed(2), +test(l).bad.toFixed(1)]) }); }
  parentPort.postMessage(null);
}
/** What the parts of a mark weigh at every moment, measured with judge-build.mjs on 14 and 15 December 2026. */
export const WEIGHTS = [[720, 0.13, 1.9, 0.4, 0], [900, 0.13, 1.9, 0.4, 1], [1200, 0.07, 2.1, 0.3, 2], [1500, 0.02, 2.3, 0.3, 3], [1800, 0.02, 2.2, null], [2100, 0.02, 2.2, null]].map(([t, sum, mean, mix, mix2]) => ({ t, sum, mean, mix, mix2 }));
export async function evolve(S, { first, before, seeds, weights = WEIGHTS, known = 0, H = null, model = null }) {
  model ??= loadModel(S); H ??= await habits(S, dayOf(first), dayOf(before)); const N = 8, out = {};
  await Promise.all(Array.from({ length: N }, (_, k) => new Promise((ok, no) => { const w = new Worker(me, { workerData: { evolve: { H, model, seeds, weights, known, heroes: HEROES.map((_, h) => h).filter((h) => h % N === k) } } }); w.on('error', no); w.on('message', (x) => { if (!x) return ok(); if (!x.none) out[HEROES[x.h]] = x; }); }))); return { out, H, model };
}
