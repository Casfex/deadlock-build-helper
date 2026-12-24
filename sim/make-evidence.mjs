// Writes data/evidence.js from the item scores of scores.mjs. Usage: node sim/make-evidence.mjs <data dir> (after: node sim/scores.mjs <data dir> all, node sim/sell.mjs <data dir>)
import fs from 'node:fs';
const X = JSON.parse(fs.readFileSync(process.argv[2] + '/scores-all.json')), SELL = JSON.parse(fs.readFileSync(process.argv[2] + '/sell-scores-all.json')), OUT = new URL('../data/evidence.js', import.meta.url);
const short = (t, least) => JSON.stringify(Object.fromEntries(Object.entries(t).map(([h, m]) => [h, Object.fromEntries(Object.entries(m).filter(([, v]) => Math.abs(v) >= least))])));
fs.writeFileSync(OUT, `// What real matches say about items, in points of win chance. Made by sim/make-evidence.mjs on ${new Date().toISOString().slice(0, 10)} from
// ${X.matches} public matches (deadlock-api.com): who won after buying it, given everybody's souls just before. Make it again after a big game update.
// made: unix time of the newest match in it. when: better or worse than usual before 12 minutes, until 20 minutes, and later. sell: how well
// players did who sold it late to make room (higher = sell it first). own: how much an item helps this hero win. foe: how much better or worse than usual it does when this hero is an enemy.
(function (g) {
  const own = ${short(X.own, 0)};
  const foe = ${short(X.foe, 0.03)};
  const when = [${X.when.map((w) => short(w, 0.1)).join(', ')}];
  const sell = ${short(SELL, 0.1)};
  const made = ${Math.floor(Date.now() / 86400000) * 86400};
  const DBH_EVIDENCE = { own, foe, when, sell, made };
  if (g.DBH_KNOWLEDGE) Object.assign(g.DBH_KNOWLEDGE, DBH_EVIDENCE);
  if (typeof module !== 'undefined') module.exports = DBH_EVIDENCE;
})(typeof window !== 'undefined' ? window : globalThis);
`);
console.log('heroes', Object.keys(X.own).length, 'matches', X.matches, 'bytes', fs.statSync(OUT).size);
