// Writes data/imbue.js: per hero, on which ability popular public builds put the items that work on one ability.
// Usage: node sim/make-imbue.mjs   (one request per hero, about half a minute)
import fs from 'node:fs';
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), D = need('../data/game-data.js'), S = need('../data/skills.js');
const API = 'https://api.deadlock-api.com/v1/', FEW = 3; // fewer builds than this say little about one item
const get = async (q) => { const r = await fetch(API + q, { signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error(`${q}: ${r.status}`); return r.json(); };
const [assets, people] = await Promise.all([get('assets/items'), get('assets/heroes')]), byClass = new Map(assets.map((i) => [i.class_name, i.id]));
const kind = new Map(assets.filter((i) => i.type === 'upgrade' && i.imbue && D.items[i.id]).map((i) => [i.id, i.imbue]));
const heroes = Object.keys(S.best).map(Number).filter((id) => D.heroes[id]), todo = heroes.slice(), best = {}, stats = { own: 0, alike: 0, other: 0, none: 0 };
const top = (votes) => [...votes].sort((a, b) => b[1] - a[1])[0];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (todo.length) {
    const id = todo.shift(), own = new Set(S.best[id].order), ult = byClass.get(people.find((h) => h.id === id).items.signature4);
    const builds = await get(`builds?hero_id=${id}&only_latest=true&sort_by=weekly_favorites&sort_direction=desc&limit=100`);
    const votes = new Map(), said = new Set(); // one vote per author and item, for the most liked build
    for (const b of builds) for (const m of (b.hero_build.details.mod_categories || []).flatMap((c) => c.mods || [])) {
      const item = m.ability_id, target = m.imbue_target_ability_id, key = b.hero_build.author_account_id + '/' + item;
      if (!kind.has(item) || !own.has(target) || said.has(key) || (target === ult && kind.get(item).includes('non_ult'))) continue;
      said.add(key);
      if (!votes.has(item)) votes.set(item, new Map());
      votes.get(item).set(target, (votes.get(item).get(target) || 0) + 1);
    }
    const count = (items, skip) => { const all = new Map(); for (const i of items) for (const [a, n] of votes.get(i) || []) if (a !== skip) all.set(a, (all.get(a) || 0) + n); return all; };
    const sum = (v) => [...v.values()].reduce((a, b) => a + b, 0);
    best[id] = {};
    for (const item of kind.keys()) {
      // Too few builds with this item: what they do with items of the same kind.
      const mine = count([item]), alike = count([...kind.keys()].filter((i) => kind.get(i) === kind.get(item)));
      // None at all: any other item that goes on an ability.
      const other = count([...kind.keys()], kind.get(item).includes('non_ult') ? ult : null);
      const use = sum(mine) >= FEW ? mine : sum(alike) ? alike : other;
      stats[!sum(use) ? 'none' : use === mine ? 'own' : use === alike ? 'alike' : 'other']++;
      if (sum(use)) best[id][item] = [top(use)[0], use === mine ? Math.round(100 * top(use)[1] / sum(use)) : 0];
    }
  }
}));
const sorted = Object.fromEntries(heroes.map((id) => [id, best[id]]));
fs.writeFileSync(new URL('../data/imbue.js', import.meta.url), `// Items that work on one of your abilities, and which ability popular public builds choose (deadlock-api.com), made by sim/make-imbue.mjs on ${new Date().toISOString().slice(0, 10)}.
// best: hero -> item -> [ability id, % of the builds that agree; 0 = too few builds, so taken from items that work the same way].
(function (g) {
  const items = ${JSON.stringify([...kind.keys()])};
  const best = ${JSON.stringify(sorted)};
  /** [ability id, where from] for this item in this build, or null when it does not go on an ability. */
  function choose(build, itemId) {
    if (!build || !items.includes(itemId)) return null;
    const own = build.imbue && build.imbue[itemId], usual = (best[build.heroId] || {})[itemId];
    return own ? { ability: own, from: 'build' } : usual ? { ability: usual[0], from: 'builds', share: usual[1] } : { ability: null, from: null };
  }
  const DBH_IMBUE = { items, best, choose };
  g.DBH_IMBUE = DBH_IMBUE;
  if (typeof module !== 'undefined') module.exports = DBH_IMBUE;
})(typeof window !== 'undefined' ? window : globalThis);
`);
console.log('heroes', heroes.length, 'items', kind.size, stats);
