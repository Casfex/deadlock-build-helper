// Downloads public matches for "Most kills": what all twelve players bought, and their souls, kills, deaths and damage over time. Keeps no player names or ids.
// Usage: node sim/most/get.mjs <data dir>. learn/ = to learn from, check/ = later days, to choose between builds, last/ = other hours of those days, only for the last test.
import fs from 'node:fs'; import zlib from 'node:zlib'; import { special } from '../events.mjs';
const DAY = 86400, day = (d) => Date.parse(d + 'T00:00:00Z') / 1000, STATS = ['time_stamp_s', 'net_worth', 'player_damage', 'kills', 'deaths', 'shots_hit', 'shots_missed'];
const jobs = []; for (const [dir, from, to, each, shifts] of [['learn', '2026-11-30', '2026-12-17', 9, [0]], ['check', '2026-12-18', '2026-12-26', 7, [0]], ['last', '2026-12-18', '2026-12-26', 7, [1 / 3, 2 / 3]]]) {
  fs.mkdirSync(`${process.argv[2]}/${dir}`, { recursive: true });
  for (let d = day(from), n = 0; d <= day(to); d += DAY, n++) for (let k = 0; k < each; k++) for (const shift of shifts) { const at = d + Math.floor((((k + (n % 5) / 5 + shift) / each) % 1) * DAY), file = `${process.argv[2]}/${dir}/${at}.gz`; if (!special(at) && !fs.existsSync(file)) jobs.push([at, file]); } }
const columns = ['items.game_time_s', 'items.item_id', 'items.sold_time_s', ...STATS.map((s) => 'stats.' + s)].join(); let got = 0, bad = 0; const total = jobs.length, t0 = Date.now();
await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length && bad < 12) { const [at, file] = jobs.shift(); try {
  const r = await fetch('https://api.deadlock-api.com/v1/matches/metadata?' + new URLSearchParams({ include_info: true, include_player_info: true, extra_player_columns: columns, min_unix_timestamp: at, max_unix_timestamp: at + 3600, min_duration_s: 1200, game_mode: 'normal', limit: 1000 }), { signal: AbortSignal.timeout(100000) });
  if (r.status === 429) { jobs.push([at, file]); bad += 0.2; await new Promise((s) => setTimeout(s, 1000 * (+r.headers.get('retry-after') || 5))); continue; } if (!r.ok) throw new Error(r.status);
  const list = (await r.json()).filter((m) => m.players?.length === 12 && !m.not_scored).map((m) => ({ id: m.match_id, at: m.start_time, badge: m.average_badge, len: m.duration_s,
    p: m.players.map((p) => ({ h: p.hero_id, t: p.team === m.players[0].team ? 0 : 1, w: +(p.team === m.winning_team), i: p.items_item_id.map((id, k) => [p.items_game_time_s[k], id, p.items_sold_time_s[k] || 0]), s: STATS.map((s) => p['stats_' + s]) })) }));
  fs.writeFileSync(file + '.part', zlib.gzipSync(JSON.stringify(list))); fs.renameSync(file + '.part', file); got += list.length; } catch (e) { bad++; jobs.push([at, file]); console.log(at, e.message); } } }));
console.log('matches', got, 'requests', total, 'left', jobs.length, 'problems', bad.toFixed(1), Math.round((Date.now() - t0) / 1000) + 's');
