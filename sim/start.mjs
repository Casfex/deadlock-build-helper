// First step: heroes, items and the three most liked builds per hero. Usage: node sim/start.mjs <data dir>
import fs from 'node:fs';
const OUT = process.argv[2], API = 'https://api.deadlock-api.com/v1/'; fs.mkdirSync(OUT + '/api', { recursive: true });
const get = async (q) => { const r = await fetch(API + q, { signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error(`${q}: ${r.status}`); return r.json(); };
const [heroes, items] = await Promise.all([get('assets/heroes'), get('assets/items')]);
fs.writeFileSync(OUT + '/api/heroes.json', JSON.stringify(heroes)); fs.writeFileSync(OUT + '/api/items.json', JSON.stringify(items));
const todo = heroes.filter((h) => h.player_selectable && !h.disabled), out = {};
await Promise.all(Array.from({ length: 6 }, async () => { while (todo.length) { const h = todo.shift(); out[h.id] = await get(`builds?hero_id=${h.id}&only_latest=true&sort_by=weekly_favorites&sort_direction=desc&limit=3`); } }));
fs.writeFileSync(OUT + '/builds.json', JSON.stringify(out)); console.log('heroes', Object.keys(out).length, 'items', items.length);
