// Damage of Grey Talon's Charged Shot in one fight, from the numbers of the game (deadlock-api.com/v1/assets).
import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../../data/game-data.js');
export const name = (i) => D.items[i].name, byName = Object.fromEntries(Object.values(D.items).map((x) => [x.name, x.id]));
const T = (o) => new Map(Object.entries(o).map(([n, v]) => { if (!byName[n]) throw new Error(n); return [byName[n], v]; }));
// Spirit that is always there / spirit only for this ability / spirit from an effect that is up for part of a fight (already multiplied by that part)
export const SPIRIT = T({ 'Extra Spirit': 10, 'Improved Spirit': 18, 'Mystic Shot': 7, 'Spirit Lifesteal': 8, 'Suppressor': 6, 'Opening Rounds': 7, 'Healbane': 7, "Enchanter's Emblem": 15, 'Veil Walker': 6, 'Counterspell': 5, 'Alchemical Fire': 10, 'Healing Nova': 8, 'Decay': 8, 'Leech': 12, 'Phantom Strike': 8, 'Infuser': 8 + 20, 'Spiritual Overflow': 8 + 15, 'Boundless Spirit': 30, 'Magic Carpet': 14, 'Witchmail': 14, 'Mercurial Magnum': 7, 'Arcane Surge': 10, 'Shadow Weave': 12, 'Ethereal Shift': 7,
  'Extra Charge': 7, 'Rapid Recharge': 14, 'Surge of Power': 28 });
export const CDR = T({ 'Compress Cooldown': 18, 'Superior Cooldown': 20, 'Transcendent Cooldown': 25, "Enchanter's Emblem": 5, 'Spellslinger': 5, 'Witchmail': 7, 'Rapid Recharge': 14 }); export const CHARGE = T({ 'Extra Charge': 1, 'Rapid Recharge': 2 });
const SHRED = T({ 'Mystic Vulnerability': 8, 'Escalating Exposure': 8, 'Spirit Sap': 9, 'Focus Lens': 9, 'Spirit Shredder': 6, 'Spirit Rend': 9, 'Crippling Headshot': 8 }); // the ones that need bullets or aim count for a part
const has = (n) => byName[n]; export const SLOT = [[800, 7], [1600, 11], [2400, 15], [3200, 19], [4800, 38], [6400, 45], [8000, 52], [11200, 59], [16000, 66], [22400, 75], [28800, 100]];
const LEVELS = [0, 200, 500, 900, 1400, 2000, 2600, 3200, 3900, 4600, 5300, 6000, 6800, 7600, 8400, 9200];
export const levelOf = (w) => (w < 9200 ? LEVELS.filter((x) => x <= w).length : 16 + Math.floor((w - 9200) / 1000));
/** Spirit power of Grey Talon with these items. always: only what the shop panel shows. */
export function power(own, souls, always = false) { let sp = 1.6 * (levelOf(souls) - 1), inv = 0; for (const i of new Set(own)) { const n = D.items[i].name; if (!(always && ['Arcane Surge', 'Shadow Weave', 'Ethereal Shift', 'Extra Charge', 'Rapid Recharge', 'Surge of Power'].includes(n))) sp += always && (n === 'Infuser' || n === 'Spiritual Overflow') ? 8 : SPIRIT.get(i) || 0; if (D.items[i].slot === 'spirit') inv += D.items[i].cost; } for (let k = SLOT.length - 1; k >= 0; k--) if (inv >= SLOT[k][0]) { sp += SLOT[k][1]; break; } return new Set(own).has(byName['Boundless Spirit']) ? sp * 1.15 : sp; }
/** own: item ids, souls: total souls, secs: length of the fight. Damage to one hero who gets hit by every shot. */
export function fight(own, souls, { secs = 15, resist = 15, health = null, detail = false } = {}) {
  const o = new Set(own), level = levelOf(souls), hp = health ?? 740 + 40 * level + 200; let sp = 1.6 * (level - 1), inv = 0, cd = 17, n = 2, shred = 0;
  for (const i of o) { sp += SPIRIT.get(i) || 0; if (D.items[i].slot === 'spirit') inv += D.items[i].cost; cd *= 1 - (CDR.get(i) || 0) / 100; n += CHARGE.get(i) || 0; shred += SHRED.get(i) || 0; }
  for (let k = SLOT.length - 1; k >= 0; k--) if (inv >= SLOT[k][0]) { sp += SLOT[k][1]; break; } if (o.has(has('Boundless Spirit'))) sp *= 1.15;
  const t3 = souls >= 9000, one = 80 + 54 + (t3 ? 2 : 1) * sp, gap = 0.7 + 2 * (o.has(has('Rapid Recharge')) ? 0.7 : 1); let total = 0, left = hp, t = 0, stacks = 0, ready = n, next = cd, burst = 0, tank = 0, rev = 0, quick = 0, shots = 0; let echo = o.has(has('Echo Shard')) ? 1 : 0; const five = [];
  while (t <= secs) { while (next <= t) { ready++; next += cd; } if (ready < 1 && echo) { ready++; echo = 0; } if (ready < 1) { t = next; continue; }
    ready--; shots++; const cut = 1 - (resist - (shots > 1 ? shred : shred / 2)) / 100, amp = 1 + (o.has(has('Escalating Exposure')) ? 0.045 * Math.min(12, stacks) : 0); let hit = one;
    if (o.has(has('Mystic Burst')) && t >= burst) { hit += 40; burst = t + 14; } if (o.has(has('Quicksilver Reload')) && t >= quick) { hit += 44 + 0.16 * sp; quick = t + 18; } if (o.has(has('Mercurial Magnum')) && t >= quick) { hit += 60 + 0.16 * sp; quick = t + 14; }
    let d = hit * cut * amp; if (o.has(has('Mystic Reverb')) && t >= rev) { d += 0.5 * hit * cut * amp; rev = t + 6.25; } if (o.has(has('Tankbuster')) && t >= tank) { d += 40 + 0.075 * Math.max(0.3 * hp, left); tank = t + 14; }
    stacks++; if (o.has(has('Focus Lens')) && shots < 3) d *= 1.35; total += d; left -= d; five.push([t, d]); t += gap; }
  if (o.has(has('Spirit Burn')) && five.some(([a]) => five.filter(([b]) => b >= a && b < a + 5).reduce((s, x) => s + x[1], 0) >= 500)) total += (50 + 7 * (24 + 0.06 * sp)) * (1 - (resist - shred) / 100);
  return detail ? { total, shots, one, sp, cd, level } : total;
}
