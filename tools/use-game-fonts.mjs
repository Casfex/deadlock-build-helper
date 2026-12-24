// Copies Deadlock's own fonts from YOUR game install to fonts/local/, for use on this PC only.
// They belong to Valve: never share or publish that folder. Without it the page uses Grenze.
// Usage: node tools/use-game-fonts.mjs "F:\SteamLibrary\steamapps\common\Deadlock"
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const game = process.argv[2];
if (!game) { console.error('Give the Deadlock folder, for example "F:\\SteamLibrary\\steamapps\\common\\Deadlock"'); process.exit(1); }
const from = path.join(game, 'game', 'citadel', 'panorama', 'fonts');
const to = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts', 'local');
const files = ['valveoracle-semibold.ttf', 'retaildemo-regular.otf', 'retaildemo-bold.otf', 'radiance-regular.otf', 'radiance-bold.otf'];
const missing = files.filter((f) => !fs.existsSync(path.join(from, f)));
if (missing.length) { console.error(`Not found in ${from}: ${missing.join(', ')}`); process.exit(1); }
fs.mkdirSync(to, { recursive: true });
for (const f of files) fs.copyFileSync(path.join(from, f), path.join(to, f));
console.log(`Copied ${files.length} fonts to fonts/local. Do not share that folder.`);
