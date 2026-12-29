// Reads one match log and reports how the match went and how well the app followed it. Changes nothing.
// Usage: node sim/review.mjs [match]      match = (part of) a folder name in app/matches, a path, or nothing for the newest real match
//        node sim/review.mjs --list
// It also looks the match up at deadlock-api.com to compare with what you really bought. That sends your hero and the time of the match, no name
// or account. --offline leaves it out.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compare, find } from './real.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), need = createRequire(import.meta.url);
const D = need('../data/game-data.js'), BROKER = need('../data/broker.js'), E = need('../js/engine.js'), { makeTracker } = need('../js/auto.js');
const SHORT = 5 * 60;  // seconds; shorter is a menu, a practice range or a match that was left
const HOLE = 60;       // seconds without a look that are worth a mention
const LONG = 20;       // seconds a wrong list has to last before it is listed
const MAX_SLOTS = 12;

const itemName = (id) => D.items[id]?.name || 'unknown item ' + id, heroName = (id) => D.heroes[id]?.name || 'unknown hero';
const num = (n) => Math.round(n).toLocaleString('en-US'), pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : 'not known');
const long = (s) => (s >= 90 ? Math.round(s / 60) + ' min' : Math.round(s) + ' s');
const inside = (id, out = new Set()) => { for (const c of D.items[id]?.components || []) if (!out.has(c)) { out.add(c); inside(c, out); } return out; };

/** The looks of one log, with the seconds since the first (a match can pass midnight). A half-written last line is left out. */
export function read(file) {
  const looks = [];
  let bad = 0, day = 0, last = null;
  for (const text of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!text.trim()) continue;
    let x;
    try { x = JSON.parse(text); } catch { bad++; continue; }
    const s = String(x.t).split(':').reduce((a, v) => a * 60 + Number(v), 0);
    if (!Number.isFinite(s)) { bad++; continue; }
    if (last !== null && s < last - 12 * 3600) day += 24 * 3600;
    last = s;
    looks.push({ ...x, at: s + day });
  }
  return { looks, bad };
}

/** Is this your own item bar? While you are dead it can be a teammate's: then your portrait is grey, or the mark is on somebody else.
 *  With a skin only the mark tells. The end of a match shows other players too, without the portraits. */
export const isMine = (x) => !x.dead && (x.shop || [...(x.left || []), ...(x.right || [])].some((p) => (p[0] && p[0] === x.me) || p[2] === 'me'));

/** What the log says about one match. */
export function review(looks, day) {
  const start = looks[0].at, end = looks.at(-1).at;
  const r = { seconds: end - start, looks: looks.length, holes: [], drops: [], buys: [], says: [], byHand: [], wrong: [], full: [], deaths: [], advice: [], tooMany: 0, tooManyActive: 0, checked: 0, right: 0, unread: 0, alive: 0, carried: 0, waited: 0, most: 0, waits: [] };
  const open = new Map(); // item + what is wrong with it -> since when
  const close = (key) => { const w = open.get(key); open.delete(key); if (w.seconds >= LONG) r.wrong.push(w); };
  const next = looks.map((x, i) => (looks[i + 1]?.at ?? x.at) - x.at); // seconds until the next look
  let before = null, up = 9, wait = null;
  const stopWait = (now) => { if (wait && now - wait.at >= LONG) r.waits.push({ ...wait, seconds: now - wait.at }); wait = null; };
  // The limit on the day of the match, not today's.
  const limit = E.activeLimit({ maxActive: day ? BROKER.activeLimit(day) : undefined });
  r.limit = limit;

  for (const [i, x] of looks.entries()) {
    const passed = before ? x.at - before.at : 0;
    if (passed >= HOLE) r.holes.push({ t: before.t, seconds: passed });
    // Your souls dropped as much as an item costs. All glances with the same number are about one drop.
    for (const g of x.glances || []) {
      if (!g.drop) continue; // a look at the open shop while your souls were hidden
      let d = r.drops.at(-1);
      if (!d || d.drop !== g.drop || d.before !== g.before) r.drops.push(d = { t: g.t, drop: g.drop, before: g.before, purse: g.purse, dead: !!x.dead, busy: true, id: null, maybe: new Set(), at: x.at, later: null, back: false });
      if (typeof g.did === 'number') d.id = g.did;
      // The look before this one already saw fewer souls and what you bought with them.
      if (before && before.purse != null && d.purse !== null && before.purse < (d.before + d.purse) / 2) d.later ||= r.buys.findLast((b) => b.at === before.at && b.seen && !r.drops.some((o) => o.id === b.id && o !== d && d.at - o.at <= 15))?.id || null;
      if (g.purse !== null && g.purse >= d.before) d.back = true;
      if (g.did !== 'busy') d.busy = false;
      g.maybe.forEach((id) => d.maybe.add(id));
    }
    for (const s of x.says || []) r.says.push({ t: x.t, text: s });
    const owned = (x.owned || []).filter((id) => D.items[id]), bar = (x.items || []).filter((id) => D.items[id]), maybe = x.maybe || [];

    if (x.dead) {
      if (up >= 3) r.deaths.push({ t: x.t, gun: null, picture: x.picture || null });
      up = 0;
      const d = r.deaths.at(-1);
      if (d && x.damage && d.gun === null) d.gun = x.damage.gun / Math.max(1, x.damage.gun + x.damage.spirit);
    } else if ([...(x.left || []), ...(x.right || [])].some((p) => (p[0] && p[0] === x.me) || p[2] === 'me')) up++; // with the top bar hidden nobody knows whether you are back

    if (before && !(x.says || []).includes('New match')) {
      const told = (x.says || []).join(' ');
      const was = before.owned || [];
      for (const id of owned.filter((o) => !was.includes(o))) {
        const seen = told.includes(itemName(id)), next = before.advice?.item;
        if (!seen) r.byHand.push({ t: x.t, id, what: 'added' });
        const drop = r.drops.at(-1);
        if (drop && drop.id === null && x.at - drop.at <= 15) drop.later = id; // a full look found it
        r.buys.push({ t: x.t, at: x.at, id, seen, advised: next, followed: next === id, part: !!next && next !== id && inside(next).has(id) });
      }
      // Parts of an upgrade leave the list with the purchase.
      for (const id of was.filter((o) => D.items[o] && !owned.includes(o))) if (!told.includes(itemName(id)) && !owned.some((o) => inside(o).has(id))) r.byHand.push({ t: x.t, id, what: 'taken off' });
    }
    if (owned.length > MAX_SLOTS) r.tooMany++;
    if (owned.filter((id) => D.items[id].active && D.items[id].tier < 5).length > limit) r.tooManyActive++;

    // The list against the item bar. An empty bar is usually a menu.
    if (bar.length && isMine(x)) {
      r.checked++;
      const wrong = new Map();
      for (const id of bar) if (!owned.includes(id)) wrong.set(id + ' missing', { id, what: 'in the bar, not on the list' });
      for (const id of owned) if (!bar.includes(id) && !maybe.includes(id)) wrong.set(id + ' extra', { id, what: 'on the list, not in the bar' });
      if (!wrong.size) r.right++;
      for (const key of [...open.keys()]) if (!wrong.has(key)) close(key);
      // Only the time your own bar was in view counts: after one wrong look you can be dead, or in a menu, for minutes.
      for (const [key, w] of wrong) { if (!open.has(key)) open.set(key, { ...w, t: x.t, seconds: 0 }); open.get(key).seconds += Math.min(10, next[i]); }
    }

    // Souls you carried while you could already buy the advised item.
    if (!x.advice?.item) stopWait(x.at); // nothing advised any more: bought, or all slots full
    if (!x.dead) {
      r.alive++;
      if (x.purse == null) r.unread++;
      else if (x.advice?.item && D.items[x.advice.item]) {
        const can = x.purse >= E.payFor(D, x.advice.item, owned), step = Math.min(10, passed);
        r.carried += step; if (can) r.waited += step;
        r.most = Math.max(r.most, x.purse);
        if (!can || (wait && wait.id !== x.advice.item)) stopWait(x.at);
        if (can && !wait) wait = { t: x.t, at: x.at, id: x.advice.item, purse: x.purse };
        if (wait) wait.purse = Math.max(wait.purse, x.purse);
      }
    }
    // The shop advice when nothing fits: was it clear what had to go?
    if (x.advice?.sell && x.advice.sell !== before?.advice?.sell) r.full.push({ t: x.t, item: x.advice.item, sell: x.advice.sell });
    const a = x.advice || null, l = r.advice.at(-1);
    if (a && (!l || l.item !== a.item)) r.advice.push({ t: x.t, ...a });
    before = x;
  }
  stopWait(end);
  for (const key of [...open.keys()]) close(key);

  const last = looks.findLast((x) => x.me) || looks.at(-1), full = looks.findLast((x) => x.left?.length === 6 && x.right?.length === 6 && x.enemy && [...x.left, ...x.right].filter((p) => p[1] > 0).length >= 10);
  Object.assign(r, { me: last.me, build: last.build, gameBuild: last.gameBuild, chosen: !!last.byHand, owned: (looks.at(-1).owned || []), problems: looks.at(-1).problems || [], first: looks[0].t, last: looks.at(-1).t });
  if (full) {
    // A grey portrait or a number behind an effect cannot be read: take the last one that could.
    const lastOf = (side, i, k) => looks.findLast((x) => x.at <= full.at && x[side]?.[i]?.[k])?.[side][i][k] || null, team = (side) => full[side].map((_, i) => [lastOf(side, i, 0), lastOf(side, i, 1)]);
    const foes = team(full.enemy), mates = team(full.enemy === 'left' ? 'right' : 'left'), sum = (v) => v.reduce((a, p) => a + (p[1] || 0), 0);
    r.end = { t: full.t, foes, mates, foeSouls: sum(foes), teamSouls: sum(mates), mine: mates.find((p) => p[0] === last.me)?.[1] || null };
  }
  return r;
}

/** The same looks through today's code: is what went wrong already fixed? */
export function replay(looks) {
  const F = (list) => (list || []).map((p) => ({ hero: p[0], souls: p[1], me: p[2] === 'me', dead: p[2] === 'dead' })), me = looks.findLast((x) => x.me)?.me;
  if (!me) return null;
  const build = { ...D.defaultBuild, heroId: me }, t = makeTracker(D, E);
  let now = build, s = E.newState(now), checked = 0, right = 0, tooMany = 0, drop = 0;
  for (const x of looks) {
    if (x.plan) { now = { ...build, sections: [{ ...build.sections[0], items: x.plan }] }; s = { ...s, build: E.newState(now).build }; }
    // The glances came before this look. The count of drops starts again when watching does.
    for (const g of x.glances || []) {
      if (g.did === 'busy') continue;
      if (g.drop) { if (g.drop < drop) t.restart(); drop = g.drop; }
      for (let i = 0; i < (g.n || 1); i++) s = t.glance(g, s)?.state || s;
    }
    const out = t.step({ ...x, left: F(x.left), right: F(x.right), covered: [] }, s);
    s = out.hero ? E.newState({ ...now, heroId: out.hero }) : out.state;
    const bar = (x.items || []).filter((id) => D.items[id]);
    if (s.owned.length > MAX_SLOTS) tooMany++;
    if (!bar.length || !isMine(x)) continue;
    checked++;
    if (bar.every((id) => s.owned.includes(id)) && s.owned.every((id) => bar.includes(id) || (x.maybe || []).includes(id))) right++;
  }
  return { checked, right, tooMany };
}

/** What you really bought, from the public record of the match. */
function printReal({ why, result: c }, say, top) {
  say('\nCHECKED AGAINST THE REAL MATCH (deadlock-api.com)');
  if (why) { say(`Not checked: ${why}.`); return; }
  say(`Match ${c.id}. You bought ${c.bought} items while the app was watching: it saw ${c.seen.length} by itself (${pct(c.seen.length, c.bought)}), ${c.hand.length} were marked by hand first, ${c.missed.length} were missed`);
  top(c.missed, 10, (m) => `${clockOf(m.at)} ${itemName(m.id)}: missed, you had it for ${long(m.seconds)}`);
  if (c.delay !== null) say(`Seen ${c.delay} s after you bought it (the middle one), the slowest was ${itemName(c.worst.id)} after ${long(c.worst.seconds)}${c.clock === 'purchases' ? '. Counted from the fastest one, because the log has no match clock (-condebug)' : c.clock === 'website' ? '. The start of the match is not exact here' : ''}`);
  say(`On the list but never bought: ${c.never.length}. Put on the list again without buying: ${c.again.length}`);
  top([...c.never, ...c.again], 8, (m) => `${clockOf(m.at)} ${itemName(m.id)}`);
  if (c.sold || c.soldWrong.length) say(`Sold: ${c.soldSeen} of ${c.sold} noticed. Taken off the list while you still had it: ${c.soldWrong.length}${c.soldWrong.length ? ` (${c.soldWrong.slice(0, 5).map((w) => clockOf(w.at) + ' ' + itemName(w.id)).join(', ')})` : ''}`);
  say(`List equal to what you really had: ${pct(c.right, c.looks)} of ${c.looks} looks`);
  if (c.unwatched || c.brief) say(`Not counted: ${c.unwatched} bought while the app was not watching, ${c.brief} replaced or sold within seconds`);
}
const clockOf = (at) => [at / 3600 % 24, at / 60 % 60, at % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');

export function print(name, looks, bad, running, real) {
  const day = Date.parse(name.slice(0, 10)), r = review(looks, day || undefined), again = replay(looks), say = (...a) => console.log(...a);
  const top = (list, n, line) => { list.slice(0, n).forEach((x) => say('  ' + line(x))); if (list.length > n) say(`  and ${list.length - n} more`); };
  say(`MATCH ${name}${running ? ' (the log changed less than 2 minutes ago: the match may still be going on)' : ''}`);
  say(`${r.me ? heroName(r.me) : 'Hero not recognised'}, ${r.first} to ${r.last}, ${long(r.seconds)}, ${r.looks} looks${bad ? `, ${bad} unreadable lines` : ''}`);
  say(`Build ${r.build}${r.chosen ? ', chosen by you' : ''}. Build in the game: ${r.gameBuild || 'not known'}${r.gameBuild && r.gameBuild !== r.build ? ' (ANOTHER ONE)' : ''}`);
  if (r.end) {
    say(`At ${r.end.t}: you ${r.end.mine ? num(r.end.mine * 1000) : 'not readable'} souls, your team ${num(r.end.teamSouls * 1000)}, enemies ${num(r.end.foeSouls * 1000)}`);
    say('Enemies: ' + r.end.foes.slice().sort((a, b) => b[1] - a[1]).map((p) => `${p[0] ? heroName(p[0]) : 'unknown'} ${p[1] ? p[1] + 'k' : 'not readable'}`).join(', '));
  }
  say('Items at the end: ' + (r.owned.map(itemName).join(', ') || 'none'));

  say('\nDID THE APP FOLLOW THE MATCH');
  say(`List equal to the item bar: ${pct(r.right, r.checked)} of ${r.checked} looks${again ? `. Same looks with today's code: ${pct(again.right, again.checked)}` : ''}`);
  say(`More than ${MAX_SLOTS} items on the list: ${r.tooMany} looks${again ? ` (today's code: ${again.tooMany})` : ''}. More than ${r.limit} active items: ${r.tooManyActive} looks`);
  say(`Souls not readable: ${pct(r.unread, r.alive)} of the looks while alive`);
  say(`Longest wrong entries (${r.wrong.length} of ${LONG} s or more):`);
  top(r.wrong.slice().sort((a, b) => b.seconds - a.seconds), 8, (w) => `${w.t} ${itemName(w.id)}: ${w.what}, ${long(w.seconds)}`);
  if (r.drops.length) {
    const lost = r.drops.filter((d) => d.id === null), names = (ids) => [...ids].slice(0, 3).map(itemName).join(', ');
    say(`Drops in your souls between two looks: ${r.drops.length}, ${r.drops.length - lost.length} seen as a purchase at once${lost.length ? '. The others:' : ''}`);
    top(lost, 10, (d) => `${d.t} ${num(d.before)} to ${d.purse === null ? 'not readable' : num(d.purse)}: ${d.later ? `a full look found ${itemName(d.later)}` : d.back ? 'your souls were back at once, so nothing was bought' : d.busy ? 'the app was busy' : d.dead ? 'no item, you were dead' : 'no item'}${!d.later && !d.back && d.maybe.size ? ` (hard to read, maybe ${names(d.maybe)})` : ''}`);
  }
  say(`Changed by hand (F8, F9 or a click): ${r.byHand.length}`);
  top(r.byHand, 12, (b) => `${b.t} ${itemName(b.id)} ${b.what}`);
  say(`Not looking for ${HOLE} s or more (game not in front, or a menu): ${r.holes.length}`);
  top(r.holes, 5, (h) => `after ${h.t}, ${long(h.seconds)}`);

  if (real) printReal(real, say, top);

  const followed = r.buys.filter((b) => b.followed).length, parts = r.buys.filter((b) => b.part).length;
  say(`\nADVICE AND PURCHASES: ${r.buys.length} purchases, ${followed} as advised, ${parts} a part of the advised item`);
  top(r.buys, 40, (b) => `${b.t} ${itemName(b.id)}${b.followed ? ' (as advised)' : b.part ? ` (part of ${itemName(b.advised)})` : b.advised ? ` (advice was ${itemName(b.advised)})` : ''}${b.seen ? '' : ' [by hand]'}`);
  say(`Told you what to sell: ${r.full.length} times`);
  top(r.full, 12, (f) => `${f.t} sell ${itemName(f.sell)} for ${itemName(f.item)}`);
  say(`The advice changed ${Math.max(0, r.advice.length - 1)} times`);

  say(`\nSOULS: you could already buy the advised item ${pct(r.waited, r.carried)} of the time. Most carried: ${num(r.most)}`);
  top(r.waits.slice().sort((a, b) => b.seconds - a.seconds), 5, (w) => `${w.t} ${itemName(w.id)}: ${long(w.seconds)}, up to ${num(w.purse)} souls`);

  say(`\nDEATHS SEEN: ${r.deaths.length}. Marked as hurting you at the end: ${r.problems.join(', ') || 'nothing'}`);
  top(r.deaths, 25, (d) => `${d.t} ${d.gun === null ? 'damage not readable' : d.gun >= 0.5 ? Math.round(d.gun * 100) + '% gun' : Math.round(100 - d.gun * 100) + '% spirit'}${d.picture ? `, picture ${d.picture}` : ''}`);
  say('\nWHAT THE APP SAID');
  top(r.says, 60, (s) => `${s.t} ${s.text}`);
  if (r.seconds < SHORT) say('\nNOTE: shorter than 5 minutes, so there is little to conclude.');
  say('\nNOT IN THE LOG: who won, your kills, and whether other advice would have worked better.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.join(ROOT, 'app', 'matches'), offline = process.argv.includes('--offline'), arg = process.argv.slice(2).find((a) => a !== '--offline');
  const all = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => fs.existsSync(path.join(dir, f, 'log.jsonl'))).sort() : [];
  const load = (folder) => ({ folder, file: path.join(folder, 'log.jsonl'), ...read(path.join(folder, 'log.jsonl')) });
  const ELSE = 'The app saves them in a folder "matches" next to its exe. Give the path of one match in there.';
  const length = (m) => (m.looks.length ? m.looks.at(-1).at - m.looks[0].at : 0);
  if (arg === '--list') {
    if (!all.length) console.log(`No match logs in ${dir}. ${ELSE}`);
    for (const f of all) { const m = load(path.join(dir, f)), me = m.looks.findLast((x) => x.me)?.me; console.log(`${f}  ${long(length(m))}  ${me ? heroName(me) : 'hero not recognised'}`); }
  } else {
    let m = null;
    if (arg) {
      const hit = fs.existsSync(path.join(arg, 'log.jsonl')) ? arg : all.filter((f) => f.includes(arg)).map((f) => path.join(dir, f)).at(-1);
      if (hit) m = load(hit);
    } else for (const f of all.slice().reverse()) {
      m = load(path.join(dir, f));
      if (length(m) >= SHORT) break;
      console.log(`Skipped ${f}: only ${long(length(m))}.`);
      m = null;
    }
    if (!m || !m.looks.length) { console.error('No match log found' + (arg ? ' for "' + arg + '"' : '') + `. ${all.length ? 'See: node sim/review.mjs --list' : `There are no match logs in ${dir}. ${ELSE}`}`); process.exit(1); }
    const name = path.basename(m.folder);
    let real = null;
    if (!offline) {
      console.log('Looking this match up at deadlock-api.com. That sends your hero and the time of the match, nothing else. Skip it with --offline.\n');
      real = await find(m.looks, name);
      if (real.match) real = { result: compare(m.looks, name, real.match, real.player, D, isMine) };
    }
    print(name, m.looks, m.bad, Date.now() - fs.statSync(m.file).mtimeMs < 120000, real);
  }
}
