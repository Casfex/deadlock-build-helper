// Finds the public record of a match from its log, and compares what you really bought with what the app saw. Used by sim/review.mjs.
// Only your hero and the time of the match are sent to deadlock-api.com: no name, no account.
const API = 'https://api.deadlock-api.com/v1/matches/metadata';
const SHORT = 10;   // seconds: an item that was replaced or sold within this time cannot be expected on the list
const WATCH = 90;   // seconds after a purchase in which the app needs a few looks at your bar, otherwise it was not watching
const STEP = 20 * 60; // seconds of matches per question
const EARLY = 8;    // seconds the log may be ahead of the match record

/** Seconds since 1970 of `at` = 0 in the looks. The log holds local time; newer logs also say what that was in UTC. */
export function zero(looks, name) {
  const x = looks.find((l) => l.epoch);
  if (x) return x.epoch - x.at;
  const v = /^(\d{4})-(\d\d)-(\d\d) \d\d\.\d\d\.\d\d/.exec(name || '');
  return v ? new Date(+v[1], v[2] - 1, +v[3]).getTime() / 1000 : null;
}

/** The heroes on each side, as most looks saw them: { left: [6 ids or null], right: [...] }. */
export function sides(looks) {
  const most = (side, i) => {
    const n = new Map();
    for (const x of looks) { const h = x[side]?.[i]?.[0]; if (h) n.set(h, (n.get(h) || 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  };
  return Object.fromEntries(['left', 'right'].map((s) => [s, Array.from({ length: 6 }, (_, i) => most(s, i))]));
}

/** Does this match have the two teams of the log? At least nine heroes known, and at most one of them read wrong. */
export function fits(match, { left, right }) {
  const teams = [...new Set(match.players.map((p) => p.team))];
  if (teams.length !== 2) return false;
  const of = teams.map((t) => match.players.filter((p) => p.team === t).map((p) => p.hero_id));
  const known = [...left, ...right].filter(Boolean).length;
  const best = Math.max(...[[0, 1], [1, 0]].map(([l, r]) => left.filter((h) => h && of[l].includes(h)).length + right.filter((h) => h && of[r].includes(h)).length));
  return known >= 9 && best >= known - 1;
}

/** { match, player } or { why }. */
export async function find(looks, name, get = fetch) {
  const me = looks.findLast((x) => x.me)?.me, from = zero(looks, name);
  if (!me || from === null) return { why: 'the log does not say which hero or day it was' };
  const teams = sides(looks), first = from + looks[0].at, last = from + looks.at(-1).at;
  if ([...teams.left, ...teams.right].filter(Boolean).length < 9) return { why: 'too few heroes were recognised' };
  // Everybody poor at the first look: the match had just started. Otherwise the app was started somewhere during it.
  const souls = [...(looks[0].left || []), ...(looks[0].right || [])].map((p) => p[1]).filter((v) => v > 0).sort((a, b) => a - b);
  const early = souls.length >= 6 && souls[souls.length >> 1] < 2;
  const ask = async (o) => {
    const r = await get(API + '?' + new URLSearchParams({ include_info: true, include_player_info: true, ...o }), { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('the website answered ' + r.status);
    return r.json();
  };
  try {
    // A popular hero is in hundreds of matches an hour and the website gives at most 1,000 at once, so go back in steps.
    let good = [], count = 0;
    for (let to = Math.ceil(first + 300), end = first - (early ? 15 : 80) * 60; !good.length && to > end; to -= STEP) {
      const some = await ask({ hero_ids: me, game_mode: 'normal', min_unix_timestamp: Math.floor(to - STEP), max_unix_timestamp: to, limit: 1000 });
      count += some.length;
      good = some.filter((m) => fits(m, teams) && m.players.some((p) => p.hero_id === me) && start(m) + m.duration_s > last - 15 * 60);
    }
    if (good.length !== 1) return { why: good.length ? 'more than one match fits' : `none of ${count} matches around that time has these teams. Not every match is on the website, and new ones can take a while` };
    const [match] = await ask({ match_ids: good[0].match_id, include_player_items: true, limit: 1 });
    const player = match?.players.find((p) => p.hero_id === me);
    return player?.items ? { match, player } : { why: 'the purchases of this match are not on the website' };
  } catch (e) { return { why: 'deadlock-api.com could not be reached (' + (e.cause?.code || e.message) + ')' }; }
}

const start = (m) => (typeof m.start_time === 'number' ? m.start_time : Date.parse(m.start_time.replace(' ', 'T') + 'Z') / 1000);

/** What you really held: [{ id, from, to, sold }] in seconds on the match clock. Rows of abilities are left out. */
export function held(player, D) {
  const inside = (id, out = new Set()) => { for (const c of D.items[id]?.components || []) if (!out.has(c)) { out.add(c); inside(c, out); } return out; };
  const rows = player.items.filter((i) => D.items[i.item_id]).sort((a, b) => a.game_time_s - b.game_time_s).map((i) => ({ id: i.item_id, from: i.game_time_s, to: i.sold_time_s || Infinity, sold: !!i.sold_time_s }));
  // An upgrade uses up its parts. The record calls that sold as well.
  for (const up of rows) for (const part of rows) {
    if (part !== up && inside(up.id).has(part.id) && part.from <= up.from && part.to >= up.from - 2) { part.to = up.from; part.sold = false; }
  }
  return rows;
}

const middle = (v) => { const s = v.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };

/** Every time an item came on the list or left it, with how: 'seen' by the app, or 'hand'. */
function changes(looks, D) {
  const byName = new Map(Object.values(D.items).map((i) => [i.name, i.id])), came = [], went = [];
  let before = null;
  for (const x of looks) {
    const says = (x.says || []).flatMap((s) => s.split('. ')), told = (start) => says.filter((s) => s.startsWith(start)).flatMap((s) => s.slice(start.length).split(', ')).map((n) => byName.get(n));
    const bought = told('Saw you buy '), gone = [...told('Saw you sell '), ...told('No longer in your item bar: ')], owned = (x.owned || []).filter((id) => D.items[id]);
    const fresh = !before || says.includes('New match');
    const glance = (id) => { // the glance that found it knows the time better than the look after it
      const t = (x.glances || []).find((g) => g.did === id)?.t;
      return t ? x.at - ((seconds(x.t) - seconds(t) + 86400) % 86400) : x.at;
    };
    for (const id of owned) if (fresh || !before.includes(id)) came.push({ id, at: glance(id), how: fresh ? 'there' : bought.includes(id) ? 'seen' : 'hand' });
    if (!fresh) for (const id of before) if (!owned.includes(id) && gone.includes(id)) went.push({ id, at: x.at });
    before = owned;
  }
  return { came, went };
}
const seconds = (t) => String(t).split(':').reduce((a, v) => a * 60 + Number(v), 0);

/** The second in the log at which the match clock was zero. */
function clock(looks, name, match, came, rows) {
  const from = zero(looks, name), once = (list, id) => list.filter((v) => v.id === id).length === 1;
  const gaps = came.filter((c) => c.how === 'seen' && once(came, c.id) && once(rows, c.id)).map((c) => c.at - rows.find((r) => r.id === c.id).from).sort((a, b) => a - b);
  const fast = gaps.length >= 4 ? gaps[Math.floor(gaps.length / 10)] : null; // hardly anything is seen faster than this
  const said = looks.findLast((x) => x.start && x.me)?.start, v = /^(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(said || '');
  if (v) {
    // The game's own log told when the clock started, in the same local time. The match can pass midnight.
    const day = Number(v[3]) * 3600 + Number(v[4]) * 60 + Number(v[5]), at = [day, day - 86400, day + 86400].sort((a, b) => Math.abs(a - looks[0].at) - Math.abs(b - looks[0].at))[0];
    if (fast === null || (fast - at > -EARLY && fast - at < 30)) return { at, how: 'log' };
  }
  if (fast !== null) return { at: fast, how: 'purchases' };
  return { at: start(match) - from, how: 'website' };
}

/** What you really bought against what the app saw. isMine(look) = that look shows your own item bar. */
export function compare(looks, name, match, player, D, isMine) {
  const rows = held(player, D), { came, went } = changes(looks, D), zeroAt = clock(looks, name, match, came, rows), T = (s) => s + zeroAt.at;
  const mine = looks.filter((x) => isMine(x) && (x.items || []).length), used = new Set();
  const r = { id: match.match_id, clock: zeroAt.how, bought: 0, seen: [], hand: [], missed: [], brief: 0, unwatched: 0, never: [], again: [], delays: [], delay: null, worst: null, sold: 0, soldSeen: 0, soldWrong: [], looks: 0, right: 0 };

  for (const row of rows) {
    const from = T(row.from), to = T(row.to), next = rows.find((o) => o !== row && o.id === row.id && o.from >= row.from && rows.indexOf(o) > rows.indexOf(row));
    const c = came.find((v) => !used.has(v) && v.id === row.id && v.at >= from - EARLY && v.at < Math.min(to + 30, next ? T(next.from) - EARLY : Infinity))
      // On the list from the first look on, or marked by hand before you paid.
      || came.find((v) => !used.has(v) && v.id === row.id && v.how === 'hand' && v.at < from && v.at > from - 60);
    if (c) used.add(c);
    if (row.to - row.from < SHORT) { r.brief++; continue; }
    if (c?.how === 'there') { r.unwatched++; continue; } // bought before the app started
    r.bought++;
    if (c) {
      (c.how === 'hand' ? r.hand : r.seen).push({ id: row.id, at: c.at });
      // The delay says something only when the app was looking at the moment you bought it.
      if (c.how === 'seen' && looks.some((x) => x.at <= from && x.at > from - 15)) r.delays.push({ id: row.id, seconds: Math.max(0, Math.round(c.at - from)), at: from });
      continue;
    }
    if (mine.filter((x) => x.at >= from && x.at <= Math.min(to, from + WATCH)).length < 3) { r.bought--; r.unwatched++; } else r.missed.push({ id: row.id, at: from, seconds: Math.round(Math.min(to, looks.at(-1).at) - from) });
  }
  // On the list by itself without a purchase: never bought at all, or a second time for one purchase.
  for (const c of came) if (!used.has(c) && c.how === 'seen') (rows.some((o) => o.id === c.id) ? r.again : r.never).push({ id: c.id, at: c.at });

  for (const row of rows.filter((o) => o.sold && o.to - o.from >= SHORT)) {
    const at = T(row.to);
    if (mine.filter((x) => x.at >= at && x.at <= at + WATCH).length < 3) continue;
    r.sold++;
    if (went.some((w) => w.id === row.id && w.at >= at - EARLY && w.at < at + 180) || !looks.find((x) => x.at > at + 60)?.owned.includes(row.id)) r.soldSeen++;
  }
  for (const w of went) if (rows.some((o) => o.id === w.id && T(o.from) < w.at - EARLY && T(o.to) > w.at + EARLY)) r.soldWrong.push(w);

  for (const x of mine) {
    const now = rows.filter((o) => T(o.from) <= x.at && T(o.to) > x.at).map((o) => o.id), owned = (x.owned || []).filter((id) => D.items[id]);
    r.looks++;
    if (now.length === owned.length && now.every((id) => owned.includes(id))) r.right++;
  }
  r.delay = middle(r.delays.map((d) => d.seconds));
  r.worst = r.delays.slice().sort((a, b) => b.seconds - a.seconds)[0] || null;
  return r;
}
