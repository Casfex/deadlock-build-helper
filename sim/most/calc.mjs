// The calculated part of "Most kills", for every hero: gun damage per second, spirit power and cooldowns of a set of items. The effects of the items come from sim/kills.
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { SPIRIT, CDR, SLOT as SPIRIT_SLOT, byName, levelOf } from '../kills/shot.mjs'; import { WP, FR, CLIP, CUT, SLOT as GUN_SLOT } from '../kills/gun.mjs';
export const D = createRequire(import.meta.url)('../../data/game-data.js'), HEROES = JSON.parse(fs.readFileSync(new URL('heroes.json', import.meta.url)));
export const ITEMS = Object.values(D.items).filter((i) => i.tier < 5).map((i) => i.id), INDEX = new Map(ITEMS.map((id, i) => [id, i])), cost = (i) => D.items[i].cost;
const B = Object.fromEntries(['Boundless Spirit', 'Lucky Shot', 'Active Reload', 'Mystic Shot', 'Tesla Bullets', 'Capacitor', 'Mercurial Magnum', 'Headshot Booster', 'Headhunter', 'Armor Piercer', 'Split Shot'].map((n) => [n, byName[n]])), step = (t, inv) => { let v = 0; for (const [from, x] of t) if (inv >= from) v = x; return v; };
/** [gun, spirit, cooldown], each as a logarithm: 0.1 more is about 10% more. */
export function calc(own, souls, hero) {
  const h = HEROES[hero], o = new Set(own), level = levelOf(souls); let sp = h.tech * (level - 1), w = 0, fr = 0, clip = 1, cut = 0, cd = 1, gunInv = 0, spInv = 0;
  for (const i of o) { sp += SPIRIT.get(i) || 0; w += WP.get(i) || 0; fr += FR.get(i) || 0; clip += (CLIP.get(i) || 0) / 100; cut += CUT.get(i) || 0; cd *= 1 - (CDR.get(i) || 0) / 100; const s = D.items[i].slot; if (s === 'weapon') gunInv += cost(i); else if (s === 'spirit') spInv += cost(i); }
  sp += step(SPIRIT_SLOT, spInv); if (o.has(B['Boundless Spirit'])) sp *= 1.15; w += step(GUN_SLOT, gunInv); fr += h.rateSp * sp;
  const rate = (1 + fr / 100) / h.cycle, mag = h.clip * clip + h.clipSp * sp, up = (mag / rate) / (mag / rate + h.reload * (o.has(B['Active Reload']) ? 0.6 : 1)), sps = rate * up, base = (h.dmg + h.lvl * (level - 1) + h.sp * sp) * h.pellets, res = 1 - (15 - cut) / 100, hits = Math.min(sps, 8), every = (s) => 1 / (s + 1 / sps);
  let d = sps * base * (1 + w / 100) * (1 + 0.2 * h.crit * (o.has(B['Lucky Shot']) ? 1.6 : 1)) * res;
  if (o.has(B['Headshot Booster'])) d += 45 * res * every(10); if (o.has(B.Headhunter)) d += (75 + 4 * level) * res * every(9); if (o.has(B['Mystic Shot'])) d += (40 + 0.9 * sp) * 0.85 * every(8); if (o.has(B['Tesla Bullets'])) d += hits * 0.15 * (33 + 0.19 * sp); if (o.has(B.Capacitor)) d += hits * 0.2 * (37 + 0.19 * sp); if (o.has(B['Mercurial Magnum'])) d += (20 + 0.38 * sp) * 0.85; if (o.has(B['Armor Piercer'])) d *= 1.08; if (o.has(B['Split Shot'])) d *= 1.05;
  return [Math.log(d), Math.log(1 + sp / 60), -Math.log(cd)];
}
/** 1 = gun, 0 = spirit: where most of the souls outside vitality went. */
export const mode = (own) => { let g = 0, s = 0; for (const i of own) { if (D.items[i].slot === 'weapon') g += cost(i); else if (D.items[i].slot === 'spirit') s += cost(i); } return g >= s ? 1 : 0; };
