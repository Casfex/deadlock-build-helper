// Writes data/skills.js: per hero an ability order that wins often in recent matches. Usage: node sim/make-skills.mjs <data dir>
import fs from 'node:fs';
const S = process.argv[2], DAY = 86400, from = (Math.floor(Date.now() / 1000 / DAY) - 14) * DAY, dir = S + '/skills'; fs.mkdirSync(dir, { recursive: true });
const heroes = JSON.parse(fs.readFileSync(S + '/api/heroes.json')).filter((h) => h.player_selectable && !h.disabled), items = JSON.parse(fs.readFileSync(S + '/api/items.json'));
const todo = heroes.filter((h) => !fs.existsSync(`${dir}/${h.id}.json`)), stop = Date.now() + 60000; let bad = 0;
await Promise.all(Array.from({ length: 5 }, async () => { while (todo.length && Date.now() < stop) { const h = todo.shift(); try {
  const r = await fetch(`https://api.deadlock-api.com/v1/analytics/ability-order-stats?hero_id=${h.id}&min_unix_timestamp=${from}&min_matches=5`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${r.status} wait ${r.headers.get('retry-after')}`);
  fs.writeFileSync(`${dir}/${h.id}.json`, JSON.stringify((await r.json()).map((x) => [x.abilities, x.wins, x.matches])));
} catch (e) { bad++; if (bad < 4) console.log(h.name, e.message); } } }));
if (bad || todo.length) { console.log('not complete: failed', bad, 'not asked', todo.length); process.exit(1); }
const best = {}, names = {}, byClass = new Map(items.map((i) => [i.class_name, i]));
for (const h of heroes) {
  const own = ['signature1', 'signature2', 'signature3', 'signature4'].map((s) => byClass.get(h.items[s])).filter(Boolean);
  for (const a of own) names[a.id] = [a.name, a.image_webp || a.image || ''];
  const ids = own.map((a) => a.id), rows = JSON.parse(fs.readFileSync(`${dir}/${h.id}.json`)).map(([a, w, n]) => [a.filter((x) => ids.includes(x)), w, n]);
  // Step by step: of the common next upgrades, the one whose players won most. Only players with the same start and at least one step more
  // are compared, so long matches do not count for one choice and not for the other.
  const order = [], count = {}; let group = rows;
  while (order.length < 16) {
    const next = new Map();
    for (const [a, w, n] of group) if (a.length > order.length && (count[a[order.length]] || 0) < 4) { const x = next.get(a[order.length]) || [0, 0]; x[0] += w; x[1] += n; next.set(a[order.length], x); }
    const total = [...next.values()].reduce((s, x) => s + x[1], 0); if (!total) break;
    const mean = [...next.values()].reduce((s, x) => s + x[0], 0) / total;
    const options = [...next].filter(([, x]) => x[1] >= total * 0.15).map(([id, [w, n]]) => [id, (w + mean * 200) / (n + 200)]).sort((a, b) => b[1] - a[1]);
    const id = total < 300 ? [...next].sort((a, b) => b[1][1] - a[1][1])[0][0] : options[0][0]; // too few left to judge: what most do
    order.push(id); count[id] = (count[id] || 0) + 1; group = group.filter(([a]) => a[order.length - 1] === id);
  }
  for (const id of ids) while ((count[id] || 0) < 4) { order.push(id); count[id] = (count[id] || 0) + 1; }
  if (ids.length === 4) best[h.id] = { order };
  if ([17, 13, 19].includes(h.id)) console.log(h.name, rows.reduce((s, r) => s + r[2], 0), order.map((i) => names[i][0]).join(' > '));
}
const levels = Object.values(heroes[0].level_info).flatMap((l) => (l.bonus_currencies || []).map((c) => [l.required_gold, c === 'EAbilityUnlocks' ? 'u' : c === 'EAbilityPoints' ? 'p' : null])).filter((l) => l[1]);
fs.writeFileSync(new URL('../data/skills.js', import.meta.url), `// Ability orders that win often, from public match results (deadlock-api.com), made by sim/make-skills.mjs on ${new Date().toISOString().slice(0, 10)}.
// levels: [souls, 'u' an unlock or 'p' an ability point]. best: ability ids per hero, first time = unlock, then upgrade 1, 2 and 3.
(function (g) {
  const levels = ${JSON.stringify(levels)};
  const names = ${JSON.stringify(names)};
  const best = ${JSON.stringify(best)};
  const DBH_SKILL_DATA = { levels, names, best };
  g.DBH_SKILL_DATA = DBH_SKILL_DATA;
  if (typeof module !== 'undefined') module.exports = DBH_SKILL_DATA;
})(typeof window !== 'undefined' ? window : globalThis);
`);
console.log('heroes', Object.keys(best).length, 'points', levels.filter((l) => l[1] === 'p').length, 'unlocks', levels.filter((l) => l[1] === 'u').length);
