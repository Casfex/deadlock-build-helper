// Downloads real matches with souls, kills, deaths and damage over time, for pace.mjs. No names or accounts are kept.
// Usage: node sim/pace/get.mjs <data dir> <first day> <last day> [requests per day] [matches per request]
import fs from 'node:fs'; import zlib from 'node:zlib'; import { special } from '../events.mjs';
const [dir, first, last, PER = 4, SIZE = 500] = process.argv.slice(2), OUT = dir + '/deep', DAY = 86400, day = (d) => Date.parse(d + 'T00:00:00Z') / 1000;
const COLUMNS = 'items.item_id,items.game_time_s,items.sold_time_s,stats.time_stamp_s,stats.net_worth,stats.kills,stats.deaths,stats.assists,stats.player_damage,stats.creep_kills,stats.neutral_kills,death_details.game_time_s,death_details.death_duration_s';
fs.mkdirSync(OUT, { recursive: true });
const jobs = [];
for (let k = 0; k < PER; k++) for (let d = day(first); d <= day(last); d += DAY) { const a = d + Math.floor(k * DAY / PER), f = `${OUT}/deep-${a}.json.gz`; if (!special(a) && !fs.existsSync(f)) jobs.push([a, f]); }
let got = 0; const wait = (s) => new Promise((ok) => setTimeout(ok, s * 1000)), pick = (o, re) => Object.keys(o).find((k) => re.test(k));
/** The columns come back as "stats_kills" or "stats.kills", depending on the version of the website. */
const col = (p, name) => p[pick(p, new RegExp('^' + name.replace('.', '[._]') + '$'))] || [];
await Promise.all([1, 2, 3, 4].map(async () => { for (let j; (j = jobs.shift());) for (let turn = 0; turn < 4; turn++) try {
  const q = new URLSearchParams({ include_info: true, include_player_info: true, extra_player_columns: COLUMNS, min_unix_timestamp: j[0], max_unix_timestamp: j[0] + Math.floor(DAY / PER), min_duration_s: 1200, game_mode: 'normal', limit: SIZE });
  const r = await fetch('https://api.deadlock-api.com/v1/matches/metadata?' + q, { signal: AbortSignal.timeout(100000) });
  if (!r.ok) { await wait(Number(r.headers.get('retry-after')) || 10); throw new Error(r.status); }
  const rows = (await r.json()).filter((m) => m.players?.length === 12 && !m.not_scored).map((m) => ({ id: m.match_id, win: m.winning_team, len: m.duration_s, p: m.players.map((p) => {
    const s = ['time_stamp_s', 'net_worth', 'kills', 'deaths', 'assists', 'player_damage', 'creep_kills', 'neutral_kills'].map((x) => col(p, 'stats.' + x));
    return { h: p.hero_id, t: p.team, l: p.assigned_lane, s: s[0].map((t, i) => s.map((v) => v[i])), d: col(p, 'death_details.game_time_s').map((t, i) => [t, col(p, 'death_details.death_duration_s')[i]]), i: col(p, 'items.item_id').map((id, i) => [col(p, 'items.game_time_s')[i], id, col(p, 'items.sold_time_s')[i] || 0]) };
  }) }));
  if (!rows[0]?.p[0].s.length) throw new Error('no numbers over time');
  fs.writeFileSync(j[1], zlib.gzipSync(JSON.stringify(rows))); got += rows.length; break;
} catch (e) { if (turn === 3) console.log(new Date(j[0] * 1000).toISOString(), e.message); } }));
console.log('new matches', got, 'files', fs.readdirSync(OUT).length);
