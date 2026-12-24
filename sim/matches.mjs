// Downloads whole real matches (souls over time, purchases with their time) and keeps only what the measurements need.
// Usage: node sim/matches.mjs <data dir> [matches per day]. Days 20-9 ago are for tuning, days 8-1 for testing.
import fs from 'node:fs'; import zlib from 'node:zlib'; import { special } from './events.mjs';
const OUT = process.argv[2] + '/real', EACH = Number(process.argv[3] || 300), DAY = 86400, now = Math.floor(Date.now() / 1000 / DAY) * DAY;
fs.mkdirSync(OUT, { recursive: true });
const jobs = []; for (let d = 1; d <= 20; d++) for (let k = 0; k < EACH / 50; k++) { const a = now - d * DAY + Math.floor(k * DAY / (EACH / 50)); const f = `${OUT}/${d > 8 ? 'tune' : 'test'}-${a}.json.gz`; if (!special(a) && !fs.existsSync(f)) jobs.push([a, f]); }
const stop = Date.now() + 9 * 60000; let units = 0, bad = 0, got = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length && Date.now() < stop && units < 25000 && bad < 8) { const [a, f] = jobs.shift(); try {
  const q = new URLSearchParams({ include_info: true, include_player_info: true, include_player_stats: true, include_player_items: true, min_unix_timestamp: a, max_unix_timestamp: a + 3600, min_duration_s: 1200, game_mode: 'normal', limit: 50 });
  const r = await fetch('https://api.deadlock-api.com/v1/matches/metadata?' + q, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${r.status} retry-after ${r.headers.get('retry-after')}`);
  units += (Number(r.headers.get('x-ch-read-compressed-bytes')) || 0) / 1e6 * 2.7;
  const rows = (await r.json()).filter((m) => m.players?.length === 12 && !m.not_scored).map((m) => ({ id: m.match_id, badge: m.average_badge, win: m.winning_team, len: m.duration_s,
    p: m.players.map((p) => ({ h: p.hero_id, t: p.team, b: p.hero_build_id, lane: p.assigned_lane, i: p.items.filter((i) => i.net_worth_at_buy !== undefined).map((i) => [i.game_time_s, i.item_id, i.sold_time_s || 0]), s: p.stats.map((s) => [s.time_stamp_s, s.net_worth]) })) }));
  fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(rows))); got += rows.length;
} catch (e) { bad++; console.log(new Date(a * 1000).toISOString(), e.message); } } }));
console.log('new matches', got, 'files', fs.readdirSync(OUT).length, 'left', jobs.length, 'failed', bad, 'units', Math.round(units));
