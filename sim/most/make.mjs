// Writes data/kills.js, the builds behind the tab "Most kills", with the numbers of the last test. What to buy as an answer to an enemy is kept from the file that is there. Usage: node sim/most/make.mjs <data dir>. The two Grey Talon builds keep the items sim/kills chose; their numbers and their order are new.
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { D, INDEX, ITEMS } from './calc.mjs'; import { value } from './find.mjs'; import { comp } from './rows.mjs'; import { moments, order } from './order.mjs';
const r = createRequire(import.meta.url), DIR = process.argv[2], before = r('../../data/kills.js').list, tested = JSON.parse(fs.readFileSync(DIR + '/lasted.json')), model = JSON.parse(fs.readFileSync(DIR + '/model.json')).heroes, cost = (i) => D.items[i].cost;
const from = moments(DIR), clash = (list, i) => list.some((y) => y === i || comp[y].has(i) || comp[i].has(y)), pct = ([v, m]) => [Math.round(v * 100), Math.max(1, Math.round(m * 100))];
/** Sections of the core items, by what they cost together. */
function phases(core) { let spent = 0; const stage = core.map((i, k) => { spent += cost(i) - core.slice(0, k).filter((c) => comp[i].has(c)).reduce((a, c) => a + cost(c), 0); return spent <= 9000 ? 'early' : spent <= 23000 ? 'mid' : 'late'; });
  return ['early', 'mid', 'late'].map((phase) => ({ name: `${phase[0].toUpperCase() + phase.slice(1)}: buy left to right`, note: '', phase, role: 'core', max: null, min: 0, ordered: true, items: core.filter((_, k) => stage[k] === phase) })).filter((s) => s.items.length); }
function again(b, tail) { const all = b.sections.filter((s) => s.role === 'core').flatMap((s) => s.items); return { ...b, sections: [...phases([...order(all.filter((i) => !tail.includes(i)), b.heroId, from), ...tail]), ...b.sections.filter((s) => s.role !== 'core')] }; }
function build(x) { const M = model[x.hero][x.m], app = before.find((b) => b.build.id === -(x.hero * 1000 + (x.m ? 2 : 1)))?.build || { sections: [] }, core = order(x.list, x.hero, from), good = (l) => l.reduce((a, i) => a + M.kills[3 + INDEX.get(i)] - 0.5 * M.deaths[3 + INDEX.get(i)] + M.win[3 + INDEX.get(i)] - M.se[INDEX.get(i)], 0);
  // The search looks at the first 40,000 souls. For longer matches: the dear items that add most, one at a time. This tail is not in the test.
  while (core.reduce((a, i) => a + cost(i), 0) < 72000) { const act = core.filter((i) => D.items[i].active).length, next = ITEMS.filter((i) => cost(i) >= 3200 && M.count[INDEX.get(i)] > 300 && !clash(core, i) && !(D.items[i].active && act >= 4) && !['Golden Goose Egg', 'Trophy Collector', 'Cultist Sacrifice'].includes(D.items[i].name) && D.items[i].slot !== (x.m ? 'spirit' : 'weapon')).sort((a, b) => good([b]) * cost(b) ** 0.5 - good([a]) * cost(a) ** 0.5)[0]; if (!next) break; core.push(next); }
  const sections = phases(core);
  const used = [...core]; for (const s of app.sections.filter((s) => s.role !== 'core')) { const items = s.items.filter((i) => D.items[i]?.tier < 5 && !clash(used, i)); used.push(...items); if (items.length) sections.push({ name: s.name, note: '', phase: s.phase, role: 'counter', max: s.max ?? null, min: 0, ordered: false, items }); }
  const style = x.m ? 'Gun' : 'Abilities'; return { style, tail: core.slice(x.list.length), build: { id: -(x.hero * 1000 + (x.m ? 2 : 1)), name: `${D.heroes[x.hero].name}: most kills, ${style}`, heroId: x.hero, source: 'builtin', sections } }; }
const list = tested.map((x) => { const old = x.hero === 17 && before.find((b) => b.build.id === (x.m ? -17002 : -17001)), { style, tail, build: b } = old ? { ...old, build: again(old.build, old.tail || []) } : build(x), t = x.test, row = (name, o) => { const k = pct(o.kills), d = pct(o.deaths), h = pct(o.damage), s = pct(o.souls); return { name, kills: k[0], killsSure: k[1], deaths: d[0], deathsSure: d[1], damage: h[0], damageSure: h[1], souls: s[0], soulsSure: s[1] }; };
  return { heroId: x.hero, style, tail, usual: +(x.mean[0] * 10).toFixed(1), plays: Math.round(x.share * 100), win: [Math.round(t.all.win[0]), Math.max(1, Math.round(t.all.win[1]))], tested: [row('what most players buy', t.all)], build: b }; });
const MATCHES = { last: 69994, all: 266971 }; // as get.mjs counted them
list.sort((a, b) => b.tested[0].kills - a.tested[0].kills);
fs.writeFileSync(new URL('../../data/kills.js', import.meta.url), `// Builds that get the most kills, for every hero. Made by sim/most/make.mjs from real matches (deadlock-api.com). Do not edit by hand.
// tested: more kills, deaths, damage and souls in %, and give or take how much, than players of that hero who buy the usual things. win: points of win chance next to those, and give or take.
// usual: kills per 10 minutes after minute 9, whatever the build. plays: how many of 100 players of the hero play this way. tail: items the test did not cover.
(function (g) { const X = {
  made: ${Math.floor(Date.now() / 1000)}, patch: '2026-11-29', from: '2026-11-30', to: '2026-12-26', matches: ${MATCHES.last}, all: ${MATCHES.all}, list: [
${list.map((x) => '    ' + JSON.stringify(x)).join(',\n')}
  ] };
  g.DBH_KILLS = X; if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);\n`);
console.log(list.length, 'builds,', list.filter((x) => x.tested[0].kills > x.tested[0].killsSure).length, 'with more kills for sure');
