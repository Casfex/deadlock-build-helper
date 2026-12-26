// Learns the model of model.mjs on the matches before a day, checks it on the two days after, and keeps it in <data dir>/model.json + model.bin.
// Usage: node sim/learn.mjs <data dir> <first day> <day to stop before>          about four minutes for 600,000 matches; it needs 6 GB of memory
import { open, dayOf, TERMS } from './model.mjs'; import fs from 'node:fs';
const [S, first, last] = process.argv.slice(2), from = dayOf(first), cut = dayOf(last), M = await open(S, { from, to: cut + 2, days: [cut, cut + 2] }), slow = { pace: 0.3 };
const run = async (terms, rounds) => { for (let i = 0; i < rounds; i++) for (const [t, o] of terms) await M.step(t, o); }, say = async (what) => { const j = await M.judge(1); console.log(`${what.padEnd(28)} a purchase that scores one spread higher wins ${j.gain.toFixed(2)} +-${(1.96 * j.gainSe).toFixed(2)} points more on the next two days`); return j; };
console.log(`${M.matches} matches, ${M.rows} purchases`); await M.baseline(); await run([['hero'], ['foe', { pace: 0.4 }]], 6); await M.fix();
const single = [['item'], ['own'], ['when'], ['against', { pace: 0.4 }], ['had', slow], ['heroHad', slow]], pairs = [['pair', slow], ['heroPair', { pace: 0.3, spread: 0.15 }]];
await run(single, 5); await say('items one by one'); await run([...single, ...pairs], 10); const j = await say('with pairs of items'), keep = ['item', 'own', 'when', 'against', 'pair', 'heroPair'];
fs.writeFileSync(S + '/model.bin', Buffer.concat([...keep.map((t) => Buffer.from(M.value[t].buffer)), Buffer.from((await M.usual(0)).buffer)])); fs.writeFileSync(S + '/model.json', JSON.stringify({ from: first, before: last, matches: M.matches, terms: keep.map((t) => [t, TERMS[t].size]), gain: j.gain, gainSe: j.gainSe })); M.close();
