// Builds data/game-data.js from the public Deadlock API and data/default-build.json.
// Usage: node tools/build-data.mjs [--from <dir with all.json and heroes.json>]
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'game-data.js');
const API = 'https://api.deadlock-api.com/v1/assets/';
const SLOTS = ['weapon', 'spirit', 'vitality'];
const LIMITS = { items: [120, 300], heroes: [25, 100] };

const check = (ok, message) => { if (!ok) throw new Error(message); };

async function load(dir, file, endpoint) {
  let data;
  if (dir) {
    data = JSON.parse(await readFile(join(dir, file), 'utf8'));
  } else {
    const res = await fetch(API + endpoint, { signal: AbortSignal.timeout(60000) });
    check(res.ok, `${API + endpoint} answered ${res.status}`);
    data = await res.json();
  }
  check(Array.isArray(data), `${endpoint}: expected a list`);
  return data;
}

// First sentence of a game text as plain text, or '' when it cannot be cleaned up.
function firstSentence(html) {
  if (typeof html !== 'string') return '';
  const text = html
    .replace(/\s+/g, ' ') // only <br> counts as a line break
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
  const line = text.split('\n').map((l) => l.replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim()).find(Boolean) || '';
  const sentence = line.split(/(?<=[.!?])\s+(?=[A-Z])/)[0].replace(/[:,;]$/, '');
  if (sentence.length < 8 || /[{}<>]|&\w+;/.test(sentence)) return '';
  return /[.!?]$/.test(sentence) ? sentence : sentence + '.';
}

// Items without any text only give stats: "+30% Max Ammo and +8% Weapon Damage."
function statSentence(raw) {
  const attrs = (raw.tooltip_sections || []).filter((s) => s.section_type === 'innate').flatMap((s) => s.section_attributes || []);
  const keys = [...attrs.flatMap((a) => a.elevated_properties || []), ...attrs.flatMap((a) => a.properties || [])];
  const stats = [];
  for (const key of new Set(keys)) {
    const p = raw.properties?.[key];
    const n = parseFloat(p?.value);
    if (!n || !p.label || /[{}<>]/.test(p.label)) continue;
    const unit = (p.postfix || '').trim();
    if (/[{}<>]/.test(unit)) continue;
    stats.push(`${n > 0 ? '+' : ''}${n}${unit} ${p.label.trim()}`);
  }
  const top = stats.slice(0, 3);
  if (!top.length) return '';
  return (top.length > 1 ? `${top.slice(0, -1).join(', ')} and ${top.at(-1)}` : top[0]) + '.';
}

function describe(raw) {
  const d = raw.description && typeof raw.description === 'object' ? raw.description : { desc: raw.description };
  const sections = (raw.tooltip_sections || []).flatMap((s) => (s.section_attributes || []).map((a) => a.loc_string));
  for (const text of [d.desc, d.active, d.passive, ...sections]) {
    const s = firstSentence(text);
    if (s) return s;
  }
  return statSentence(raw);
}

const firstUrl = (...urls) => urls.find((u) => typeof u === 'string' && u.startsWith('https://')) || '';

function buildItems(all) {
  const byClass = new Map(all.map((x) => [x.class_name, x]));
  // Seasonal items (the Christmas Broker's gifts) are marked as sold, but the shop does not sell them.
  const seasonal = (x) => [x.shop_image_webp, x.shop_image, x.image_webp, x.image].some((u) => String(u).includes('/items/seasonal/'));
  const sold = all.filter((x) => x.type === 'upgrade' && x.shopable === true && !x.disabled && !seasonal(x));
  const soldSet = new Set(sold);

  // A component that is not sold is replaced by the sold parts it is made of (possibly none).
  const components = (raw, seen) => (raw.component_items || []).flatMap((cls) => {
    const part = byClass.get(cls);
    if (!part) { console.warn(`warning: ${raw.name}: unknown component ${cls} dropped`); return []; }
    if (soldSet.has(part)) return [part.id];
    if (seen.has(cls)) return [];
    console.warn(`warning: ${raw.name}: component ${cls} is not sold, using its own parts`);
    return components(part, new Set([...seen, cls]));
  });

  const items = {};
  for (const x of sold) {
    check(Number.isInteger(x.id) && !items[x.id], `item ${x.name}: bad or duplicate id ${x.id}`);
    check(typeof x.name === 'string' && x.name, `item ${x.id}: no name`);
    check(Number.isFinite(x.cost) && x.cost > 0, `item ${x.name}: bad cost ${x.cost}`);
    check(Number.isInteger(x.item_tier), `item ${x.name}: bad tier ${x.item_tier}`);
    check(SLOTS.includes(x.item_slot_type), `item ${x.name}: unknown slot ${x.item_slot_type}`);
    const image = firstUrl(x.shop_image_webp, x.shop_image, x.image_webp, x.image);
    if (!image) console.warn(`warning: ${x.name}: no image`);
    items[x.id] = {
      id: x.id, name: x.name, cost: x.cost, tier: x.item_tier, slot: x.item_slot_type, image,
      active: x.is_active_item === true, desc: describe(x), components: components(x, new Set([x.class_name])),
    };
  }
  return items;
}

function buildHeroes(all) {
  const heroes = {};
  for (const h of all) {
    if (!h.player_selectable || h.disabled) continue; // new heroes can be playable while still marked as in development
    check(Number.isInteger(h.id) && !heroes[h.id] && h.name, `hero ${h.name}: bad or duplicate id ${h.id}`);
    const i = h.images || {};
    const image = firstUrl(i.icon_image_small_webp, i.icon_image_small, i.icon_hero_card_webp, i.icon_hero_card);
    if (!image) console.warn(`warning: hero ${h.name}: no image`);
    heroes[h.id] = { id: h.id, name: h.name, code: String(h.class_name || '').replace(/^hero_/, ''), image };
  }
  return heroes;
}

function validate({ items, heroes, defaultBuild }) {
  for (const [what, map] of [['items', items], ['heroes', heroes]]) {
    const n = Object.keys(map).length;
    const [min, max] = LIMITS[what];
    check(n >= min && n <= max, `${n} ${what} found, expected ${min} to ${max}`);
  }
  check(Array.isArray(defaultBuild.sections) && defaultBuild.sections.length, 'default build has no sections');
  check(heroes[defaultBuild.heroId], `default build: hero ${defaultBuild.heroId} is missing`);
  const missing = defaultBuild.sections.flatMap((s) => s.items).filter((id) => !items[id]);
  check(!missing.length, `default build: items missing from the shop: ${missing.join(', ')}`);
}

const table = (map) => `{\n${Object.values(map).map((v) => `${v.id}:${JSON.stringify(v)}`).join(',\n')}\n}`;

async function main() {
  const args = process.argv.slice(2);
  check(!args.length || (args.length === 2 && args[0] === '--from'), 'usage: node tools/build-data.mjs [--from <dir>]');
  const dir = args[1];

  const [rawItems, rawHeroes, buildText] = await Promise.all([
    load(dir, 'all.json', 'items'),
    load(dir, 'heroes.json', 'heroes'),
    readFile(join(ROOT, 'data', 'default-build.json'), 'utf8'),
  ]);
  const data = { items: buildItems(rawItems), heroes: buildHeroes(rawHeroes), defaultBuild: JSON.parse(buildText) };
  validate(data);

  const js = `// Generated by tools/build-data.mjs. Do not edit by hand.
(function(g){ const X = {
generatedAt:${JSON.stringify(new Date().toISOString())},
items:${table(data.items)},
heroes:${table(data.heroes)},
defaultBuild:${JSON.stringify(data.defaultBuild)}
}; g.DBH_DATA = X; if (typeof module!=='undefined') module.exports = X; })(typeof window!=='undefined'?window:globalThis);
`;
  const tmp = OUT + '.tmp';
  try {
    await writeFile(tmp, js);
    await rename(tmp, OUT); // the old file stays until the new one is complete
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
  const noDesc = Object.values(data.items).filter((i) => !i.desc).map((i) => i.name);
  console.log(`Wrote ${OUT}: ${Object.keys(data.items).length} items, ${Object.keys(data.heroes).length} heroes, ${Math.round(js.length / 1024)} KB`);
  if (noDesc.length) console.log(`No description: ${noDesc.join(', ')}`);
}

main().catch((e) => {
  console.error(`build-data failed, data/game-data.js was not changed: ${e.message}`);
  process.exitCode = 1;
});
