// Writes data/kills.js, the builds behind "Most kills". Usage: node sim/kills/make.mjs <data dir>, after find.mjs and test.mjs. The numbers in TESTED are what test.mjs said.
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { fight } from './shot.mjs'; import { gun } from './gun.mjs'; import { own as path } from './path.mjs';
const r = createRequire(import.meta.url), DIR = process.argv[2], D = r('../../data/game-data.js'), X = r('../../data/strongest.js').list.find((x) => x.heroId === 17).build, MD = JSON.parse(fs.readFileSync(DIR + '/model.json')), cost = (i) => D.items[i].cost;
const tree = (id, out = new Set()) => { if (!out.has(id)) { out.add(id); for (const c of D.items[id].components || []) tree(c, out); } return out; }, clash = (list, i) => list.some((y) => tree(y).has(i) || tree(i).has(y));
// [kills, give or take, deaths, give or take] in % for a player who buys everything from it, on the matches of get.mjs 'fresh'
const TESTED = { matches: 34498, all: 880000, shot: { app: [14, 11, -38, 11], b3: [9, 7, -51, 6], 'SN|P3R': [22, 7, -40, 7], win: [-3, 4] }, gun: { app: [45, 15, -21, 13], b3: [17, 13, -41, 12], 'SN|P3R': [21, 13, -36, 12], win: [6, 7] } };
const RIVAL = { b3: 415960, 'SN|P3R': 260435 }, NAME = { shot: ['Charged Shot', 1], gun: ['Gun', 2] };
const list = Object.entries(NAME).map(([mode, [style, no]]) => {
  const M = MD[mode].M.kills, l = JSON.parse(fs.readFileSync(`${DIR}/final-${mode}.json`)).l, value = (own) => M.c1 * Math.log(fight(own, 52000)) + M.c2 * Math.log(gun(own, 52000)) + own.reduce((a, i) => a + (M.val[i] || 0), 0);
  // The search stops at 40,000 souls. For longer matches: the dear item that adds most, one at a time. This tail is not in the test.
  const core = [...l], gains = (i) => value([...core, i]) - value(core); while (core.reduce((a, i) => a + cost(i), 0) < 66000) { const act = core.filter((i) => D.items[i].active).length, next = Object.keys(D.items).map(Number).filter((i) => D.items[i].tier < 5 && cost(i) === 6400 && D.items[i].slot !== (mode === 'gun' ? 'spirit' : 'weapon') && M.se[i] < 0.075 && !clash(core, i) && !(D.items[i].active && act >= 4)).sort((a, b) => gains(b) - gains(a))[0]; if (!next) break; core.push(next); }
  let spent = 0; const stage = core.map((i) => { spent += cost(i) - (D.items[i].components || []).filter((c) => core.includes(c)).reduce((a, c) => a + cost(c), 0); return spent <= 9000 ? 'early' : spent <= 23000 ? 'mid' : 'late'; });
  const sections = ['early', 'mid', 'late'].map((phase) => ({ name: `${phase[0].toUpperCase() + phase.slice(1)}: buy left to right`, note: '', phase, role: 'core', max: null, min: 0, ordered: true, items: core.filter((_, k) => stage[k] === phase) })).filter((s) => s.items.length);
  const used = [...core]; for (const s of X.sections.filter((s) => s.role !== 'core')) { const items = s.items.filter((i) => !clash(used, i)); used.push(...items); if (items.length) sections.push({ ...s, items }); }
  console.log(style, '\n  ' + sections.map((s) => s.name + ': ' + s.items.map((i) => D.items[i].name).join(', ')).join('\n  '), '\n  tail not in the test:', core.slice(l.length).map((i) => D.items[i].name).join(', '));
  const t = TESTED[mode]; return { heroId: 17, style, tail: core.slice(l.length), win: t.win, tested: [['app', null], ['b3', RIVAL.b3], ['SN|P3R', RIVAL['SN|P3R']]].map(([k, id]) => ({ name: k === 'app' ? 'our strongest build' : k, id, kills: t[k][0], killsSure: t[k][1], deaths: t[k][2], deathsSure: t[k][3] })), build: { id: -17000 - no, name: `Grey Talon: most kills, ${style}`, heroId: 17, source: 'builtin', sections } };
});
const data = { made: Math.floor(Date.now() / 1000), patch: '2026-11-29', from: '2026-11-30', to: '2026-12-26', matches: TESTED.matches, all: TESTED.all };
fs.writeFileSync(new URL('../../data/kills.js', import.meta.url), `// Builds that get the most kills, not the most wins. Made by sim/kills/make.mjs from real matches (deadlock-api.com). Do not edit by hand.
// tested: more kills and deaths in %, and give or take how much, than players who buy the other build. win: points of win chance next to our strongest build, and give or take. tail: items the test did not cover.
(function (g) { const X = {
  made: ${data.made}, patch: '${data.patch}', from: '${data.from}', to: '${data.to}', matches: ${data.matches}, all: ${data.all}, list: [
${list.map((x) => '    ' + JSON.stringify(x)).join(',\n')}
  ] };
  g.DBH_KILLS = X; if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);\n`);
