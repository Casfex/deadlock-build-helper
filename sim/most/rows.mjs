// Reads the matches of get.mjs. One row per stretch between two samples of the game, for every player: what they had, and the kills, deaths and damage that followed.
import fs from 'node:fs'; import zlib from 'node:zlib'; import { calc, mode, HEROES, INDEX, D } from './calc.mjs';
export const comp = Object.fromEntries(Object.keys(D.items).map((i) => { const o = new Set(), f = (x) => (D.items[x].components || []).forEach((c) => { o.add(c); f(c); }); f(i); return [i, o]; }));
/** Souls that are usual at second t. The calculation uses these, so that it says nothing about who is ahead. */ export const usual = (t) => (t < 700 ? 8500 : t < 850 ? 11000 : t < 1100 ? 14500 : t < 1400 ? 21000 : t < 1700 ? 28000 : 36000);
const FROM = 540, at = ([T, W], t) => { let k = -1; while (k + 1 < T.length && T[k + 1] <= t) k++; return k < 0 ? 0 : k + 1 < T.length ? W[k] + (W[k + 1] - W[k]) * (t - T[k]) / (T[k + 1] - T[k]) : W[k]; };
export const BASE = ['souls', 'team', 'team3', 'early damage', 'early kills', 'early aim', 'ability 1', 'ability 2', 'ability 3', 'ability 4'];
/** Calls each({ hero, mode, id, a, base, calc, own, y: [kills, deaths, damage per minute, win, souls per minute] }). */
export function rows(file, each) {
  for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(file)))) for (const p of m.p) {
    const [T, W, dmg, kills, deaths, hit, miss] = p.s, hero = HEROES[p.h]; if (!hero || !T || T.length < 3) continue;
    const q = T.findIndex((t) => t >= FROM); if (q < 0) continue; const early = [dmg[q] / 5000, kills[q], hit[q] / Math.max(1, hit[q] + miss[q])];
    const buys = p.i.slice().sort((a, b) => a[0] - b[0]);
    for (let k = q; k + 1 < T.length; k++) { const a = T[k], len = T[k + 1] - a; if (len < 100) continue; const mid = a + len * 0.4; let have = []; const up = [0, 0, 0, 0];
      for (const [s, id, sold] of buys) { if (s > mid) break; const g = hero.sig.indexOf(id); if (g >= 0) { up[g]++; continue; } if (!INDEX.has(id)) continue; have = have.filter((y) => !comp[id].has(y[0]) && y[0] !== id); have.push([id, sold]); }
      const own = have.filter((y) => !(y[1] && y[1] <= mid)).map((y) => y[0]); if (own.length < 4) continue;
      let foe = 0, mate = 0; for (const x of m.p) { const w = x === p ? W[k] : at(x.s, a); if (x.t === p.t) mate += w; else foe += w; } if (!foe || !mate || !W[k]) continue; const lt = Math.log(mate / foe);
      each({ hero: p.h, mode: mode(own), id: m.id, a, own, base: [Math.log(W[k] * 6 / foe), lt, lt ** 3, ...early, ...up.map((n) => Math.max(0, n - 1))], calc: calc(own, usual(a), p.h), y: [(kills[k + 1] - kills[k]) / len * 60, (deaths[k + 1] - deaths[k]) / len * 60, (dmg[k + 1] - dmg[k]) / len * 60, p.w, (W[k + 1] - W[k]) / len * 60] }); } }
}
