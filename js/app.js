/* Page logic. All advice comes from DBH_ENGINE; this file only shows it and records what the player taps. */
(function (g) {
  'use strict';

  const PHASES = ['early', 'mid', 'late'];
  const MAX_UNDO = 40, MAX_ENEMIES = 6;

  /** Turns saved text back into a match. Pure, so tests can run it in Node. Anything unreadable is dropped. */
  function makeReader(DATA, KNOW, ENGINE) {
    const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    const ids = (x) => (Array.isArray(x) ? x.filter((i) => typeof i === 'number' && Object.hasOwn(DATA.items, i)) : []);
    const unique = (x) => [...new Set(x)];

    function cleanBuild(b) {
      if (!isObj(b) || !Array.isArray(b.sections) || !DATA.heroes[b.heroId]) return null;
      const sections = b.sections.filter(isObj).map((s) => ({
        name: String(s.name || ''), note: String(s.note || ''),
        phase: PHASES.includes(s.phase) ? s.phase : 'mid',
        role: ['core', 'counter', 'situational'].includes(s.role) ? s.role : 'core',
        max: Number.isFinite(s.max) ? s.max : null, min: Number.isFinite(s.min) ? s.min : 0,
        ordered: !!s.ordered, items: ids(s.items), ...(Number.isInteger(s.until) && s.until > 0 && { until: s.until }), ...(s.extra === true && { extra: true }), ...(typeof s.original === 'string' && s.original && { original: s.original })
      })).filter((s) => s.items.length);
      if (!sections.length) return null;
      if (b.skills !== undefined && !(Array.isArray(b.skills) && b.skills.length <= 16 && b.skills.every(Number.isInteger))) b = { ...b, skills: [] };
      if (b.imbue !== undefined && !(isObj(b.imbue) && Object.values(b.imbue).every(Number.isInteger))) b = { ...b, imbue: {} };
      return { ...b, name: String(b.name || 'Unnamed build'), heroId: Number(b.heroId), source: b.source === 'online' ? 'online' : 'builtin', sections };
    }

    function cleanState(s) {
      const build = isObj(s) && cleanBuild(s.build);
      if (!build) return null;
      const out = { ...ENGINE.newState(build) };
      const seen = new Set();
      out.enemies = (Array.isArray(s.enemies) ? s.enemies : [])
        .filter((e) => isObj(e) && DATA.heroes[e.heroId] && !seen.has(Number(e.heroId)) && seen.add(Number(e.heroId)))
        .slice(0, MAX_ENEMIES)
        .map((e) => ({ heroId: Number(e.heroId), fed: [0, 1, 2].includes(e.fed) ? e.fed : 0, lane: !!e.lane }));
      if (Number.isInteger(s.slots) && s.slots >= 1 && s.slots <= 12) out.slots = s.slots;
      if (s.byHand === true) out.byHand = true;
      out.problems = {};
      for (const k of Object.keys(KNOW.threats)) if (isObj(s.problems) && s.problems[k] === true) out.problems[k] = true;
      out.owned = unique(ids(s.owned)); out.sold = ids(s.sold); out.skipped = unique(ids(s.skipped));
      out.phase = PHASES.includes(s.phase) ? s.phase : 'auto';
      // The engine needs this to give components back and to space out counter picks.
      out.history = (Array.isArray(s.history) ? s.history : [])
        .filter((x) => isObj(x) && ids([x.itemId]).length)
        .map((x) => ({ itemId: x.itemId, consumed: ids(x.consumed), skipped: x.skipped === true }));
      out.later = (Array.isArray(s.later) ? s.later : []).filter((x) => isObj(x) && DATA.items[x.id] && PHASES.includes(x.phase)).map((x) => ({ id: x.id, phase: x.phase }));
      if (Array.isArray(s.plan)) out.plan = ids(s.plan);
      if (isObj(s.advice) && DATA.items[s.advice.id] && Number.isInteger(s.advice.at) && Number.isInteger(s.advice.seen)) out.advice = { id: s.advice.id, at: s.advice.at, seen: s.advice.seen };
      return out;
    }

    /** text from storage -> { state, undo, bad }. bad = something was saved but no match could be read from it. */
    function readMatch(text) {
      let raw = null;
      try { raw = JSON.parse(text); } catch (e) { return { state: null, undo: [], bad: true }; }
      if (raw === null) return { state: null, undo: [], bad: false };
      const state = isObj(raw) ? cleanState(raw.state) : null;
      const undo = !state || !Array.isArray(raw.undo) ? [] : raw.undo.filter(isObj)
        .map((u) => ({ text: String(u.text || ''), state: cleanState(u.state) }))
        .filter((u) => u.state).slice(-MAX_UNDO);
      return { state, undo, bad: !state };
    }
    const writeMatch = (state, undo) => JSON.stringify({ state, undo });

    return { cleanBuild, cleanState, readMatch, writeMatch };
  }

  /** True when the reason already tells (nearly) everything the item description says. */
  function repeats(reason, desc) {
    const words = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}.%]*[\p{L}\p{N}%]/gu) || [];
    const said = new Set(words(reason)), d = words(desc);
    return !d.length || d.filter((w) => said.has(w)).length / d.length >= 0.85;
  }

  /** Items of the build you could still buy: not owned, sold, skipped or already built into something you own. */
  function stillOpen(state, data) {
    const had = new Set();
    const walk = (id) => { if (had.has(id)) return; had.add(id); ((data.items[id] || {}).components || []).forEach(walk); };
    state.owned.concat(state.sold).forEach(walk);
    return [...new Set(state.build.sections.flatMap((s) => s.items))]
      .filter((id) => data.items[id] && data.items[id].tier < 5 && !had.has(id) && !state.skipped.includes(id));
  }

  /** How many of these items the build uses, directly or as a part of something bigger. */
  function fitOf(build, items, data) {
    const all = new Set();
    const walk = (id) => { if (all.has(id)) return; all.add(id); ((data.items[id] || {}).components || []).forEach(walk); };
    build.sections.forEach((s) => s.items.forEach(walk));
    return items.filter((id) => all.has(id)).length;
  }
  /** Written in letters you can read. */
  const readable = (b) => !/[^\u0000-\u024f\u2000-\u2bff\ufe0f\u{1f000}-\u{1faff}]/u.test(b.name + b.sections.map((s) => s.name).join(''));
  /** Read builds of this hero only, each once, whatever the website sends along. found = what readOnline gives. */
  const ofHero = (found, heroId) => found.filter((x, i) => x && x.build.heroId === heroId && found.findIndex((y) => y && y.build.id === x.build.id) === i);
  /** Picks from builds sorted by popularity: readable ones first, then what fits the items you already have. */
  function pickBuild(builds, items, data) {
    const clear = builds.filter(readable), list = clear.length ? clear : builds;
    const score = (b, i) => fitOf(b, items, data) - i * 0.05;
    return list.map((b, i) => [score(b, i), b]).sort((a, b) => b[0] - a[0]).map((x) => x[1])[0] || null;
  }

  /** How strong an enemy is changes by itself while the app watches. Older undo steps get the new level too, back to the step
   *  where the level last changed. Otherwise undoing something else would bring the old level back. */
  function keepLevels(undo, before, after) {
    const levels = (s) => new Map(s.enemies.map((e) => [e.heroId, e.fed])), was = levels(before), now = levels(after);
    const moved = new Set([...now.keys()].filter((id) => was.has(id) && was.get(id) !== now.get(id)));
    const out = undo.slice();
    for (let i = out.length - 1; i >= 0 && moved.size; i--) {
      const state = out[i].state, there = levels(state);
      for (const id of [...moved]) if (there.get(id) !== was.get(id)) moved.delete(id);
      if (moved.size) out[i] = { ...out[i], state: { ...state, enemies: state.enemies.map((e) => (moved.has(e.heroId) ? { ...e, fed: now.get(e.heroId) } : e)) } };
    }
    return out;
  }
  /** The part of a change that is not in the undo text: enemies who got weaker. */
  function weaker(before, after) {
    const now = new Map(after.enemies.map((e) => [e.heroId, e.fed]));
    return { ...before, enemies: before.enemies.map((e) => (now.get(e.heroId) < e.fed ? { ...e, fed: now.get(e.heroId) } : e)) };
  }

  /** Searching by name without minding spaces, signs and accents: "mo k" finds Mo & Krill, "metalskin" finds Metal Skin. */
  const plain = (t) => String(t).toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
  const nameHas = (name, q) => plain(name).includes(plain(q));

  /** You marked more active items than the game allows, so one of them must be wrong. '' when it is fine. */
  function tooMany(owned, data, max) {
    const n = owned.filter((id) => (data.items[id] || {}).active).length;
    return n > max ? `You marked ${n} active items, but the game allows ${max}. Tap one you do not have in "The whole build" and take it off.` : '';
  }

  /** Why the app thinks this hurts you, or '' when it does not. t = the threat as the engine sees it, died = what the app saw kill you. */
  function hurtWhy(t, marked, died, nameOf) {
    const from = ((t && t.triggered && t.from) || []).map(nameOf), who = from.slice(0, 2).join(from.length > 2 ? ', ' : ' and ') + (from.length > 2 ? ' and more' : '');
    return [marked && (died ? 'Killed you' : 'Marked by you'), who && who + (from.length > 1 ? ' are strong' : ' is strong')].filter(Boolean).join('. ');
  }

  /** Who or what a counter is for: the strongest enemy behind it, or the damage you marked or died to. '' when it is no counter to anyone. */
  function against(p, threats, nameOf, labelOf) {
    if (!p || p.kind !== 'counter' || !p.threat) return '';
    if (p.foe) return nameOf(p.foe); // an answer to this one hero
    const t = (threats || []).find((x) => x.key === p.threat);
    return t && !t.problem && t.from && t.from.length ? nameOf(t.from[0]) : labelOf(p.threat);
  }

  /** The part you can buy first when you do not have the souls for the whole item yet. One from your build goes first. */
  function startWith(id, state, data) {
    const have = new Set(), add = (x) => { have.add(x); ((data.items[x] || {}).components || []).forEach(add); };
    state.owned.forEach(add);
    const open = ((data.items[id] || {}).components || []).filter((c) => data.items[c] && !have.has(c) && !state.skipped.includes(c));
    const mine = new Set(state.build.sections.flatMap((s) => s.items));
    return open.find((c) => mine.has(c)) || open[0] || null;
  }

  /** Only in main parts that do not say when to buy them. An item that is also in a part with a moment is a core item. */
  function onlyExtra(build, id) {
    const parts = build.sections.filter((s) => s.role === 'core' && s.items.includes(id));
    return parts.length > 0 && parts.every((s) => s.extra);
  }

  /** A title for an extra part that has none of its own ("Category 4"), made from its items. '' when the author gave it a real one. */
  function extraName(section, data) {
    if (section.name && !/^(?:new )?(?:category|section|group)\s*\d*$/i.test(section.name.trim())) return '';
    const n = {}, slots = section.items.map((id) => (data.items[id] || {}).slot).filter(Boolean);
    for (const slot of slots) n[slot] = (n[slot] || 0) + 1;
    const top = Object.keys(n).sort((a, b) => n[b] - n[a])[0], share = top ? n[top] / slots.length : 0;
    return share === 1 ? top[0].toUpperCase() + top.slice(1) + ' items' : share >= .6 ? 'Mostly ' + top + ' items' : 'Mixed items';
  }

  /** The match with another build. clean = no match seen yet: what is on the list is from an older one, so nothing of it comes along. */
  function withBuild(state, build, clean, ENGINE) {
    if (clean) return ENGINE.newState(build);
    if (build.heroId === state.build.heroId) return { ...state, build, skipped: [], later: [], advice: null, plan: null };
    return { ...ENGINE.newState(build), enemies: state.enemies.filter((e) => e.heroId !== build.heroId) };
  }

  /** Of several questions that are still out, only the newest one counts. ask() gives a function for when the answer is in: true when it is still wanted.
   *  With true it only looks: a better answer is still to come. */
  function makeNewest() {
    let out = null;
    return {
      ask() { const mine = out = {}; return (more) => { const wanted = out === mine; if (wanted && !more) out = null; return wanted; }; },
      open: () => out !== null, drop() { out = null; }
    };
  }

  /** Remembers what each part of the page was drawn from. True when the new content is the same, so what is there can stay.
   *  "fresh" only plays the animation of a new card, so it is no difference. */
  function makeDrawn() {
    const last = new Map();
    return (id, html) => {
      const now = html.replace(' fresh"', '"');
      if (last.get(id) === now) return true;
      last.set(id, now);
      return false;
    };
  }

  if (typeof module !== 'undefined') module.exports = { makeDrawn, withBuild, makeNewest, against, startWith, hurtWhy, nameHas, tooMany, makeReader, repeats, stillOpen, fitOf, pickBuild, keepLevels, weaker, ofHero, onlyExtra, extraName };
  if (typeof document === 'undefined') return;

  const $ = (id) => document.getElementById(id);
  const DATA = g.DBH_DATA, KNOW = g.DBH_KNOWLEDGE, ENGINE = g.DBH_ENGINE;
  if (!DATA || !KNOW || !ENGINE) {
    const n = $('notice');
    n.hidden = false;
    n.textContent = 'Some files of this page did not load. Keep the whole folder together and open index.html again.';
    return;
  }

  const { cleanBuild, readMatch, writeMatch } = makeReader(DATA, KNOW, ENGINE);
  const KEY = 'dbh.match.v1', KEY_BUILDS = 'dbh.builds.v1', KEY_OPEN = 'dbh.open.v1';
  const API = 'https://api.deadlock-api.com/v1/builds';
  const TAP_GAP = 600; // ms
  const PHASE_NAME = { early: 'Early', mid: 'Mid', late: 'Late' };
  const FED = ['Normal', 'Strong', 'Very fed'];
  let killers = []; // enemies who did most of the damage in your last deaths, from the desktop app
  const SLOT = { weapon: 'Weapon', vitality: 'Vitality', spirit: 'Spirit' };
  const THREATS = Object.keys(KNOW.threats);

  /* ---------- small DOM helpers (text always goes in as text, never as HTML) ---------- */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || (v === false && !k.startsWith('aria-'))) continue;
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true && !k.startsWith('aria-') ? '' : String(v));
    }
    el.append(...kids.flat(3).filter((c) => c != null && c !== false).map((c) => (c instanceof Node ? c : String(c))));
    return el;
  }
  const ICONS = {
    souls: 'M12 1c1 5 7 7 7 13a7 7 0 0 1-14 0c0-3 2-4.500 3-7 1 1.500 1.500 2 2 3C11 7 11 4 12 1z',
    weapon: 'M9 22V10c0-4 1.500-7 3-9 1.500 2 3 5 3 9v12zM8 18h8v2H8z',
    vitality: 'M12 21C5 16 2 12.500 2 8.500A5 5 0 0 1 12 6a5 5 0 0 1 10 2.500C22 12.500 19 16 12 21z',
    spirit: 'M12 1l2.600 8.400L23 12l-8.400 2.600L12 23l-2.600-8.400L1 12l8.400-2.600z',
    tick: 'M9.500 19 2.500 12l2.800-2.800 4.200 4.200L18.700 4.200 21.500 7z',
    undo: 'M9 3v5h5a6.500 6.500 0 0 1 0 13H6v-3h8a3.500 3.500 0 0 0 0-7H9v5L2 9.500z'
  };
  /** Drawn with a line instead of a fill. */
  const LINES = {
    counter: 'M12 3l8 3v6c0 5-3.500 8-8 9.500C7.500 20 4 17 4 12V6zM12 8v5M12 16v.5',
    down: 'M6 9l6 6 6-6',
    swap: 'M8 10l4-4 4 4M8 14l4 4 4-4',
    fresh: 'M20 12a8 8 0 1 1-2.500-5.800M20 3v5h-5',
    bag: 'M5 8h14l1 12H4zM8.500 8a3.500 3.500 0 0 1 7 0',
    plus: 'M12 5v14M5 12h14',
    clock: 'M12 3a9 9 0 1 0 .01 0M12 7.500V12l3 2',
    danger: 'M12 4l9 16H3zM12 10v4.500M12 17v.5',
    power: 'M13 2L5 13.500h6L10 22l8-11.500h-6z',
    calm: 'M5 12.500l4.500 4.500L19 7.500',
    hurt: 'M12 20C5 15.500 3 12 3 8.500A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 9 1.500C21 12 19 15.500 12 20zM12 7l-2 4 4 2-2 3',
    book: 'M12 6c-2-1.500-5-2-8-2v14c3 0 6 .5 8 2 2-1.500 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14',
    broker: 'M4 4h16v16H4zM8.500 8.500v.01M15.500 8.500v.01M12 12v.01M8.500 15.500v.01M15.500 15.500v.01',
    layers: 'M12 3l9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5',
    app: 'M3 5h18v12H3zM8 21h8M12 17v4',
    key: 'M4 6h16v12H4zM8 14h8'
  };
  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', LINES[name] ? 'ico line' : 'ico'); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', LINES[name] || ICONS[name]); s.append(p);
    return s;
  }
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const price = (n) => h('span', { class: 'price' }, icon('souls'), num(n), h('span', { class: 'sr' }, ' souls'));
  const item = (id) => DATA.items[id];
  /** When to use an active item, or '' for items that work by themselves. */
  const whenOf = (it) => (it.active && g.DBH_PLAY && g.DBH_PLAY.WHEN[it.id]) || '';
  const whenLine = (it) => whenOf(it) && h('p', { class: 'when' }, h('strong', {}, 'When to use it: '), whenOf(it));
  /** For an item that goes on one of your abilities: which one, and who says so. Null for all other items. */
  function targetOf(it) {
    const S = g.DBH_SKILL_DATA, t = S && g.DBH_IMBUE && g.DBH_IMBUE.choose(state.build, it.id), known = t && S.names[t.ability];
    if (!known) return null;
    return { name: known[0], image: known[1], why: t.from === 'build' ? 'Your build says so' : t.share ? t.share + '% of popular builds with this item do that' : 'Best guess: few builds have this item on your hero' };
  }
  const targetLine = (it) => { const t = targetOf(it); return t && h('p', { class: 'target' }, picture(t.image, t.name, 'ability'), h('span', {}, 'Put it on ', h('strong', {}, t.name), h('small', {}, t.why))); };
  /** The text you see when the mouse rests on an item. */
  const hover = (it) => [it.desc, targetOf(it) && 'Put it on ' + targetOf(it).name + '.', whenOf(it) && 'When to use it: ' + whenOf(it)].filter(Boolean).join('\n\n') || null;
  const hero = (id) => DATA.heroes[id] || { id, name: 'Unknown hero', image: '' };
  const byName = (a, b) => a.name.localeCompare(b.name);

  const broken = new Set();
  function picture(url, name, cls) {
    const box = h('span', { class: 'pic ' + cls, 'aria-hidden': 'true' });
    const fallback = () => {
      const letters = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
      box.replaceChildren(h('span', { class: 'initials' }, letters));
    };
    if (!url || broken.has(url)) fallback();
    else box.append(h('img', { src: url, alt: '', decoding: 'async', on: { error: () => { broken.add(url); fallback(); } } }));
    return box;
  }
  const itemPic = (it, cls) => picture(it.image, it.name, 'item slot-' + it.slot + ' ' + (cls || ''));
  const heroPic = (hr, cls) => picture(hr.image, hr.name, 'hero ' + (cls || ''));

  const byKey = (key) => [...document.querySelectorAll('[data-k]')].find((n) => n.getAttribute('data-k') === key);
  /** Focus the first of these controls that exists and can be used. */
  function focusKey(...keys) {
    for (const key of keys) {
      const el = key && byKey(key);
      if (el && !el.disabled) { el.focus({ preventScroll: true }); if (document.activeElement === el) return; }
    }
  }
  /** Where the focus goes when the control that had it is gone. */
  const INSTEAD = {
    alt: ['buy', 'unskip', 'undo'], buy: ['unskip', 'undo'], skip: ['buy', 'unskip', 'undo'], unskip: ['buy', 'undo'], sellfirst: ['buy', 'undo'],
    new: ['new'], undo: ['buy', 'unskip', 'new'], add: ['edit-enemies', 'add-enemies'], edit: ['add-enemies'],
    fed: ['edit-enemies', 'add-enemies'], lane: ['edit-enemies', 'add-enemies'], chip: ['other-item'], phase: ['phases']
  };
  const refocus = (key) => focusKey(key, ...(INSTEAD[key.split('-')[0]] || ['buy', 'undo']));

  /** Swap a region's content but keep keyboard focus on the same control, or a sensible neighbour. */
  function fill(el, ...kids) {
    const a = document.activeElement;
    const key = a && el.contains(a) ? a.getAttribute('data-k') : null;
    el.replaceChildren(...kids.flat(3).filter(Boolean));
    if (key) refocus(key);
  }
  /** fill() for the parts of the match page, which are drawn again after every change. The same content stays where it is: a new button
   *  under the mouse would lose a click that is halfway. Only for controls that read `state` when you click them. */
  const drawn = makeDrawn();
  function refill(el, ...kids) {
    const box = document.createElement('div');
    box.append(...kids.flat(3).filter(Boolean));
    if (!drawn(el.id, box.innerHTML)) fill(el, ...box.childNodes);
  }

  /* ---------- parts that open and close ---------- */
  let opens = null;
  const isOpen = (id) => {
    if (!opens) { try { opens = JSON.parse(read(KEY_OPEN)); } catch (e) { opens = null; } }
    if (!opens || typeof opens !== 'object') opens = {};
    return opens[id] === true;
  };
  const setOpen = (id, on) => { if (isOpen(id) !== on) { opens[id] = on; store(KEY_OPEN, JSON.stringify(opens)); } };
  /** A native <details>, closed until you open it. What you opened stays open when the page redraws. */
  function fold(id, key, head, ...body) {
    const d = h('details', { class: 'fold', open: isOpen(id), on: { toggle: () => { if (d.isConnected) setOpen(id, d.open); } } },
      h('summary', { 'data-k': key }, head, icon('down')), h('div', { class: 'fold-body' }, ...body));
    return d;
  }
  const foldHead = (pic, id, title, sub) => [h('span', { class: 'fold-ico' }, icon(pic)),
    h('span', { class: 'fold-text' }, h('h2', { id }, title), sub && h('span', { class: 'fold-sub' }, sub))];

  /* ---------- storage ---------- */
  let canSave = true;
  function read(key) {
    try { return localStorage.getItem(key); } catch (e) { canSave = false; return null; }
  }
  function store(key, text) {
    try { localStorage.setItem(key, text); return true; } catch (e) { return false; }
  }

  /* ---------- app state ---------- */
  let state, undoStack = [], lastText = '', result = null, askNew = false, news = '', notice = '';
  let savedBuilds = [];
  let waiting = false; // desktop app: no match seen yet, so the saved one stays out of view
  let missing = null; // id of the hero you play while no build for that hero could be loaded

  function boot() {
    const text = read(KEY);
    if (text !== null) {
      const saved = readMatch(text);
      state = saved.state; undoStack = saved.undo;
      if (state) lastText = undoStack.length ? undoStack[undoStack.length - 1].text : '';
      if (saved.bad) notice = 'Your saved match could not be read, so this is a fresh one.';
    }
    // Older versions had builds of their own, with a number below zero. They are gone, also from what was saved.
    const gone = (b) => b.id < 0;
    undoStack = undoStack.filter((u) => !gone(u.state.build));
    if (state && gone(state.build)) { state = null; undoStack = []; lastText = ''; }
    if (!state) state = ENGINE.newState(DATA.defaultBuild);
    try {
      const list = JSON.parse(read(KEY_BUILDS));
      if (Array.isArray(list)) savedBuilds = list.map(cleanBuild).filter((b) => b && !gone(b)).slice(0, 8);
    } catch (e) { /* the list of imported builds is only a convenience */ }
    render();
  }

  function save() { canSave = store(KEY, writeMatch(state, undoStack)); }

  /** Every change goes through here, so undo covers every action. */
  function act(text, next) {
    undoStack.push({ text, state });
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    state = next; lastText = text; askNew = false; notice = '';
    save(); render();
  }
  function undo() {
    const u = undoStack.pop();
    if (!u) return;
    state = u.state;
    lastText = undoStack.length ? undoStack[undoStack.length - 1].text : '';
    askNew = false;
    save(); render('Undone: ' + u.text);
  }

  // After a tap the next thing lands under the same finger. Ignore a second tap that comes too fast.
  let lastPickTap = -TAP_GAP;
  const holdTaps = () => { lastPickTap = performance.now(); };
  function pickTap(fn) {
    return () => {
      if (performance.now() - lastPickTap < TAP_GAP) return;
      holdTaps(); fn();
    };
  }
  const buy = (id) => act('Bought ' + item(id).name, ENGINE.buy(state, id, DATA));
  const sell = (id) => act('Sold ' + item(id).name, ENGINE.sell(state, id));
  const skip = (id) => act('Skipped ' + item(id).name, ENGINE.skip(state, id));

  /* ---------- advice ---------- */
  // match = what the app sees of the match: { sec, souls, purse, mean, foes }. With it js/plan.js looks ahead; without it js/engine.js advises by itself.
  let match = null;
  let TABLE = null, ahead = null;
  try { TABLE = g.DBH_PLAN.ready(g.DBH_PLAN_TABLE); ahead = g.DBH_PLAN.makePlanner(TABLE, DATA.items); } catch (e) { console.error(e); }
  function advise(s) {
    const r = ENGINE.recommend(s, DATA, KNOW);
    if (!ahead || waiting || !match || match.hero !== s.build.heroId) return r;
    try { return g.DBH_PLAN.overlay(ahead, s, DATA, KNOW, ENGINE, r, match, g.DBH_APP && g.DBH_APP.hurt); }
    catch (e) { console.error(e); return r; }
  }
  const keyOf = (r) => (r && r.next ? [r.next.itemId, r.slots.sell, r.plan ? r.plan[1] : ''].join() : r && r.hold ? 'hold' : '');

  /* ---------- render ---------- */
  let announced = '';
  function render(prefix) {
    document.body.classList.toggle('waiting', waiting);
    try {
      result = advise(state);
      const passed = state.later, kept = ENGINE.letGo(state, DATA, result);
      if (kept !== state) { state = kept; save(); }
      if (kept.later !== passed) result = advise(state);
      if (result.plan && String(result.plan) !== String(state.plan)) { state = { ...state, plan: result.plan }; save(); } // the promise for the next look
    }
    catch (e) { console.error(e); result = null; }
    try { coming = result && result.plan ? result.then : ENGINE.after(state, DATA, KNOW, result); }
    catch (e) { console.error(e); coming = null; }
    dropOldLine(); renderTop(); renderNext(); renderLast(); renderAlts(); renderEnemies(); renderProblems(); renderBroker(); renderPlay(); renderSkills(); renderOverview(); renderNotice(); paintPurse();
    const p = result && result.next, sellId = p && slots().sell;
    const say = waiting ? $('next').querySelector('h2').textContent + '.' : (prefix || lastText ? (prefix || lastText) + '. ' : '') +
      (p ? 'Buy next: ' + item(p.itemId).name + ', ' + num(p.pay) + ' souls. ' + (sellId && item(sellId) ? 'Sell ' + item(sellId).name + ' first. ' : '') + (targetOf(item(p.itemId)) ? 'Put it on ' + targetOf(item(p.itemId)).name + '. ' : '') + p.reason
        : (($('next').querySelector('h2') || {}).textContent || '') + '.');
    if (say !== announced) { announced = say; $('live').textContent = say; }
  }

  function renderNotice() {
    const n = $('notice');
    // While the app watches, it corrects your items by itself.
    const text = notice || (!coach && tooMany(state.owned, DATA, ENGINE.activeLimit(KNOW))) || (!waiting && news) || (canSave ? '' : 'This browser blocks saving. The page works, but a reload starts a new match.');
    n.hidden = !text; n.textContent = text;
  }

  function spent() { return state.owned.concat(state.sold).reduce((t, id) => t + (item(id) ? item(id).cost : 0), 0); }

  /** Souls you have now, as read by the desktop app. Null when unknown. Marks everything you can afford. */
  let purse = null;
  function paintPurse() {
    document.querySelectorAll('[data-pay]').forEach((el) => {
      const can = purse !== null && Number(el.getAttribute('data-pay')) <= purse;
      el.classList.toggle('afford', can);
      const bar = el.querySelector('.saved');
      if (bar) bar.style.transform = 'scaleX(' + (purse === null ? 0 : Math.min(1, purse / Math.max(1, Number(el.getAttribute('data-pay'))))) + ')';
      const note = el.querySelector('.afford-text');
      if (note) note.textContent = purse === null ? '' : can ? 'You can buy this now' : num(Number(el.getAttribute('data-pay')) - purse) + ' souls to go';
    });
  }
  const payOf = (id) => ENGINE.payFor(DATA, id, state.owned);

  const slots = () => (result && result.slots) || { used: state.owned.length, max: 12, sell: null };

  let phaseOpen = false; // small windows only; wide ones always show the phases
  function renderTop() {
    if (waiting) {
      $('top').className = 'top';
      refill($('top'), h('button', { type: 'button', class: 'who', 'data-k': 'change', on: { click: openBuilds } },
        h('span', { class: 'who-text' }, h('strong', {}, 'No build yet'), h('span', { class: 'who-line' }, missing ? 'You play ' + hero(missing).name : 'Waiting for a match')),
        h('span', { class: 'who-change' }, h('span', {}, 'Pick'), icon('swap'))));
      return;
    }
    const hr = hero(state.build.heroId), now = result ? result.phase : ENGINE.phaseOf(state, DATA);
    const seg = (key, label) => {
      const on = state.phase === key, current = state.phase === 'auto' && key === now;
      return h('button', {
        type: 'button', class: 'seg' + (current ? ' current' : ''), 'aria-pressed': on, 'data-k': 'phase-' + key,
        on: { click: () => { phaseOpen = false; if (on) renderTop(); else act(key === 'auto' ? 'Phase set to auto' : 'Phase set to ' + label.toLowerCase(), { ...state, phase: key }); } }
      }, label, current && h('span', { class: 'now' }, 'now'));
    };
    $('top').className = 'top' + (phaseOpen ? ' show-phase' : '') + (askNew ? ' asking' : '');
    refill($('top'),
      h('button', { type: 'button', class: 'who', 'data-k': 'change', title: state.build.original || state.build.name, 'aria-label': 'Change build. Now: ' + state.build.name + ', ' + hr.name, on: { click: openBuilds } },
        heroPic(hr),
        h('span', { class: 'who-text' },
          h('strong', {}, state.build.name),
          h('span', { class: 'who-line' }, h('span', { class: 'who-hero' }, hr.name), price(spent()),
            h('span', { class: 'slots' + (slots().used >= slots().max ? ' full-up' : '') }, 'Slots ' + slots().used + '/' + slots().max))),
        h('span', { class: 'who-change' }, h('span', {}, 'Change'), icon('swap'))),
      h('button', { type: 'button', class: 'btn phase-btn', 'data-k': 'phases', 'aria-expanded': phaseOpen, 'aria-label': 'Game phase: ' + PHASE_NAME[now] + (state.phase === 'auto' ? ', auto' : ''), on: { click: () => { phaseOpen = !phaseOpen; renderTop(); } } }, icon('clock'), PHASE_NAME[now]),
      h('div', { class: 'phase', role: 'group', 'aria-label': 'Game phase' },
        seg('auto', 'Auto'), PHASES.map((p) => seg(p, PHASE_NAME[p]))),
      askNew
        ? h('div', { class: 'ask', role: 'group', 'aria-label': 'Start a new match?' },
          h('span', {}, 'Clear items and enemies?'),
          h('button', { type: 'button', class: 'btn danger', 'data-k': 'new-yes', on: { click: () => { match = null; act('Started a new match', ENGINE.newState(state.build)); } } }, 'New match'),
          h('button', { type: 'button', class: 'btn', 'data-k': 'new', on: { click: () => { askNew = false; renderTop(); } } }, 'Keep playing'))
        : h('button', { type: 'button', class: 'btn new', 'data-k': 'new', title: 'New match', 'aria-label': 'New match', on: { click: () => { askNew = true; renderTop(); } } }, icon('fresh'), h('span', { class: 'wide' }, 'New match'))
    );
  }

  const slotTag = (it) => h('span', { class: 'slot slot-' + it.slot }, icon(it.slot), SLOT[it.slot]);
  const threatLabel = (k) => (k && KNOW.threats[k] ? KNOW.threats[k].label : '');

  let shownPick = null, coming = null; // coming = the item that most likely follows the advised one
  const allFull = (max) => 'All ' + max + (max < 12 ? ' open' : '') + ' slots are full.';

  const versus = (p, label = threatLabel) => against(p, result && result.threats, (id) => hero(id).name, label);

  /** Why the advice went past early items of the build. '' when it did not. */
  const passedLine = (ids) => (ids.length ? 'Left out for now: ' + ids.map((id) => item(id).name).join(', ') + '. No clear gain on ' + hero(state.build.heroId).name + ' in real matches.' : '');

  function renderNext() {
    const box = $('next');
    if (waiting) {
      shownPick = null;
      refill(box, h('div', { class: 'card empty' }, h('h2', {}, missing ? 'No build for ' + hero(missing).name + ' yet' : 'No match yet'),
        h('p', {}, missing ? 'The app saw your match, but could not load a build. Check your internet. It keeps trying by itself.' : 'Start Deadlock. Your hero and build show up here by themselves once the match is on screen.'),
        h('div', { class: 'choices' },
          h('button', { type: 'button', class: 'btn', 'data-k': 'pick-build', on: { click: openBuilds } }, 'Pick a build now'),
          h('button', { type: 'button', class: 'btn', 'data-k': 'last-match', on: { click: () => wait(false) } }, 'Open the last match'))));
      return;
    }
    if (!result) {
      refill(box, h('div', { class: 'card empty' }, h('h2', {}, 'No advice right now'),
        h('p', {}, 'Something in this match confused the helper. Undo the last step, or pick another build.')));
      return;
    }
    const p = result.next, sl = slots(), full = sl.used >= sl.max;
    if (!p) {
      const skipped = state.skipped.length, left = stillOpen(state, DATA).length;
      const [title, text] = result.hold
        ? ['Keep your items', 'Your slots are full, and no swap in this build makes you clearly stronger right now.' + (result.alternatives.length ? ' Souls to spare? The choices below are the best of the rest.' : '')]
        : left && !full && sl.active
        ? ['You have ' + sl.active + ' active items', 'That is the most the game allows. To make room, tap an active item you own in the build below and choose "Sold it".']
        : left && full
        ? [allFull(sl.max).slice(0, -1), 'Nothing left in this build looks worth a swap right now. To make room anyway, tap an owned item in the build below and choose "Sold it".']
        : left ? ['Nothing you need right now', (left === 1 ? '1 item is' : left + ' items are') + ' left in this build, for when an enemy becomes a problem. Mark who is strong or what hurts you.']
          : skipped ? ['Nothing left except what you skipped', 'Bring the skipped items back, or tap any item in the build below.']
            : ['Build finished', 'You have had everything in this build. Tap any item below if you buy more.'];
      refill(box, h('div', { class: 'card empty' }, h('h2', {}, title), h('p', {}, text),
        !isOpen('overview') && h('button', { type: 'button', class: 'btn', 'data-k': 'show-build', on: { click: () => { setOpen('overview', true); render(); $('overview').scrollIntoView(); focusKey('overview'); } } }, 'Show the whole build'),
        skipped ? h('button', { type: 'button', class: 'btn big', 'data-k': 'unskip', on: { click: pickTap(() => act('Brought back skipped items', { ...state, skipped: [] })) } }, 'Bring back ' + skipped + ' skipped') : null));
      shownPick = null;
      return;
    }
    const it = item(p.itemId), counter = p.kind === 'counter', fresh = shownPick !== p.itemId + p.kind;
    shownPick = p.itemId + p.kind;
    const sellId = sl.sell !== null && item(sl.sell) ? sl.sell : null;
    // The build item this counter jumps ahead of: the engine puts it first among the alternatives.
    const first = counter && result.alternatives[0], ahead = first && first.kind === 'core' && !first.upgrade ? item(first.itemId) : null;
    const part = startWith(p.itemId, state, DATA), extra = [];
    if (p.pay < it.cost) extra.push('Upgrade: the full price is ' + num(it.cost) + '.');
    if (it.active && !whenOf(it)) extra.push('You have to press a key to use it.');
    const more = [!whenOf(it) && !repeats(p.reason, it.desc) && h('p', { class: 'desc' }, it.desc), extra.length > 0 && h('p', { class: 'extra' }, extra.join(' '))].filter(Boolean);
    refill(box, h('article', { class: 'card ' + p.kind + (fresh ? ' fresh' : ''), 'data-pay': p.pay },
      // Fixed height up to and including the buttons, so Bought stays in the same place for every pick.
      h('div', { class: 'band' }, h('h2', {}, 'Buy ', h('em', {}, 'next')),
        h('span', { class: 'kind' }, counter && icon('counter'), counter ? 'Counter' + (p.threat ? ': ' + versus(p) : ' pick') : p.upgrade ? 'Late game upgrade' : onlyExtra(state.build, it.id) ? 'Extra choice' : 'Core item')),
      h('div', { class: 'card-top', title: hover(it) },
        itemPic(it, 'xl'),
        h('div', { class: 'title' },
          h('h3', {}, it.name),
          h('p', { class: 'meta' }, h('span', { class: 'ticket' }, price(p.pay)), slotTag(it), h('span', { class: 'afford-text' })))),
      h('div', { class: 'actions' },
        h('span', { class: 'track', 'aria-hidden': 'true' }, h('i', { class: 'saved' })),
        h('button', { type: 'button', class: 'btn big buy', 'data-k': 'buy', on: { click: pickTap(() => buy(it.id)) } }, icon('tick'), 'Bought'),
        h('button', { type: 'button', class: 'btn big skip', 'data-k': 'skip', on: { click: pickTap(() => skip(it.id)) } }, 'Skip')),
      sellId && h('div', { class: 'sellfirst' }, itemPic(item(sellId)),
        h('p', {}, h('strong', {}, 'Sell ' + item(sellId).name + ' first'), sl.active ? 'You can have only ' + sl.active + ' active items.' : allFull(sl.max)),
        h('button', { type: 'button', class: 'btn', 'data-k': 'sellfirst', on: { click: pickTap(() => sell(sellId)) } }, 'Sold it')),
      !sellId && full && p.pay === it.cost && h('p', { class: 'sellfirst' }, allFull(sl.max) + ' Sell something before you buy this.'),
      targetLine(it),
      whenOf(it) && h('div', { class: 'press' }, h('p', {}, h('strong', {}, 'Press a key: '), it.desc), whenLine(it)),
      part && h('p', { class: 'before' }, 'You can start with', itemPic(item(part)), h('strong', {}, item(part).name), price(payOf(part))),
      more.length ? h('details', { class: 'why', open: isOpen('why'), on: { toggle: (e) => { if (e.target.isConnected) setOpen('why', e.target.open); } } },
        h('summary', { 'data-k': 'why' }, h('span', { class: 'reason' }, p.reason), icon('down')), more)
        : h('p', { class: 'why reason' }, p.reason),
      coming && h('p', { class: 'before then' }, 'Then probably', itemPic(item(coming.itemId)), h('strong', {}, item(coming.itemId).name), price(coming.pay)),
      ahead && !(coming && coming.itemId === ahead.id) && h('p', { class: 'before' }, 'Goes before', itemPic(ahead), h('strong', {}, ahead.name)),
      result.phase === 'mid' && passedLine(result.passedOver) && h('p', { class: 'note' }, passedLine(result.passedOver))
    ));
  }

  function renderLast() {
    const next = result && result.next ? item(result.next.itemId).name : null;
    refill($('last'),
      h('p', {}, h('span', { class: 'last-text' }, lastText || 'Tap Bought when you buy an item in the game.'),
        next && h('a', { class: 'last-next', href: '#next' }, 'Next: ' + next)),
      h('button', { type: 'button', class: 'btn', 'data-k': 'other-item', title: 'Bought an item not in this build', 'aria-label': 'Bought an item not in this build', on: { click: openShop } }, icon('bag'), 'Other item'),
      h('button', { type: 'button', class: 'btn', 'data-k': 'undo', disabled: !undoStack.length, on: { click: undo } }, icon('undo'), 'Undo'));
  }

  let altOpen = 0; // the tile whose reason is shown
  function renderAlts() {
    const alts = (result && result.alternatives || []).slice(0, 3);
    if (!alts.length) { refill($('alts')); return; }
    const why = alts.find((p) => p.itemId === altOpen);
    const sellOf = (p) => (p.sell ? 'Sell ' + item(p.sell).name + ' first' : p.room ? 'Sell something first' : '');
    const sellWhy = (p) => (p.room === 'active' ? 'You can have only ' + p.limit + ' active items.' : allFull(p.limit));
    refill($('alts'), h('h2', { class: 'head' }, 'Or one of these'),
      h('ul', { class: 'alts' }, alts.map((p) => {
        const it = item(p.itemId), on = p === why;
        return h('li', { class: 'alt ' + p.kind + (on ? ' on' : ''), 'data-pay': p.pay },
          h('button', { type: 'button', class: 'alt-info', 'data-k': 'why-' + it.id, 'aria-expanded': on, 'aria-controls': 'alt-why', title: hover(it), on: { click: () => { altOpen = on ? 0 : it.id; renderAlts(); paintPurse(); } } },
            itemPic(it),
            h('span', { class: 'alt-meta' }, price(p.pay), h('span', { class: 'alt-kind' }, p.kind === 'counter' && icon('counter'), p.kind === 'counter' ? 'Counter' : p.upgrade ? 'Upgrade' : onlyExtra(state.build, it.id) ? 'Extra' : 'Core')),
            h('strong', {}, it.name), targetOf(it) && h('span', { class: 'alt-target' }, 'On ' + targetOf(it).name), p.room && h('span', { class: 'alt-sell' }, p.sell && itemPic(item(p.sell)), sellOf(p))),
          h('button', { type: 'button', class: 'btn', 'aria-label': 'Bought ' + it.name, 'data-k': 'alt-' + it.id, on: { click: pickTap(() => buy(it.id)) } }, icon('tick'), 'Bought'));
      })),
      h('div', { class: 'alt-why', id: 'alt-why', hidden: !why }, why && [h('strong', {}, item(why.itemId).name + ': '), why.reason, targetLine(item(why.itemId)), whenLine(item(why.itemId)),
        why.room && h('div', { class: 'sellfirst' }, why.sell && itemPic(item(why.sell)), h('p', {}, h('strong', {}, sellOf(why)), sellWhy(why)),
          why.sell && h('button', { type: 'button', class: 'btn', 'data-k': 'alt-sold', on: { click: pickTap(() => sell(why.sell)) } }, 'Sold it'))]));
  }

  function patchEnemy(heroId, change) {
    return { ...state, enemies: state.enemies.map((e) => (e.heroId === heroId ? { ...e, ...change } : e)) };
  }

  function renderEnemies() {
    const list = state.enemies, lanes = isOpen('lanes');
    refill($('enemies'),
      h('div', { class: 'headrow' }, h('h2', { class: 'head', id: 'enemies-h' }, 'Enemies'),
        list.length ? [h('button', { type: 'button', class: 'btn', 'data-k': 'lanes', 'aria-expanded': lanes, on: { click: () => { setOpen('lanes', !lanes); renderEnemies(); } } }, 'My lane', icon('down')),
          h('button', { type: 'button', class: 'btn', 'data-k': 'edit-enemies', on: { click: openEnemies } }, 'Edit team')] : null),
      list.length
        ? [h('ul', { class: 'enemies' + (lanes ? ' lanes' : '') }, list.map((e) => {
            const hr = hero(e.heroId), kills = killers.includes(e.heroId);
            return h('li', { class: 'enemy fed' + e.fed + (kills ? ' kills' : '') },
              h('button', {
                type: 'button', class: 'fed-btn', 'data-k': 'fed-' + e.heroId, title: hr.name + (kills ? ': did most of the damage in two of your last deaths' : ''), 'aria-label': hr.name + ': ' + FED[e.fed] + (kills ? ', kills you' : '') + (e.lane ? ', in your lane' : '') + '. Tap to change.',
                on: { click: () => { const f = (e.fed + 1) % 3; act(hr.name + ' marked ' + FED[f].toLowerCase(), patchEnemy(e.heroId, { fed: f })); } }
              }, heroPic(hr), e.lane && h('span', { class: 'lane-tag' }, 'Lane'), h('span', { class: 'enemy-name' }, hr.name),
              h('i', { class: 'bars' }, h('b'), h('b'), h('b')), h('span', { class: 'fed-text' }, kills ? 'Kills you' : FED[e.fed])),
              lanes && h('button', {
                type: 'button', class: 'lane', 'data-k': 'lane-' + e.heroId, 'aria-pressed': e.lane, 'aria-label': hr.name + ' is in my lane',
                on: { click: () => act(hr.name + (e.lane ? ' no longer in your lane' : ' marked as in your lane'), patchEnemy(e.heroId, { lane: !e.lane })) }
              }, e.lane && icon('tick'), 'Lane'));
          })), lanes && h('p', { class: 'hint' }, 'Tap a hero who gets strong. Tap again if very fed.')]
        : h('button', { type: 'button', class: 'btn big add', 'data-k': 'add-enemies', on: { click: openEnemies } },
          h('strong', {}, icon('plus'), 'Pick the enemy team'), h('span', {}, 'Then the helper can spot who you need to counter')));
  }

  function renderProblems() {
    const info = {}, died = (g.DBH_APP && g.DBH_APP.hurt) || [];
    for (const t of (result && result.threats) || []) info[t.key] = t;
    const why = Object.fromEntries(THREATS.map((k) => [k, hurtWhy(info[k], !!state.problems[k], died.includes(k), (id) => hero(id).name)]));
    const now = THREATS.filter((k) => why[k]).sort((a, b) => ((info[b] || {}).score || 0) - ((info[a] || {}).score || 0));
    refill($('problems'), fold('problems', 'problems', foldHead('hurt', 'problems-h', 'What is hurting you', now.map(threatLabel).join(', ') || 'Nothing stands out yet'),
      h('p', { class: 'hint' }, 'Filled in from strong enemies and from what killed you. Tap one only when the app misses something.'),
      h('div', { class: 'problems' }, THREATS.map((k) => {
        const on = !!state.problems[k], label = threatLabel(k), covered = info[k] && info[k].covered;
        return h('button', {
          type: 'button', class: 'problem' + (why[k] ? ' seen' : ''), 'aria-pressed': on, 'data-k': 'prob-' + k,
          on: { click: () => {
            const problems = { ...state.problems };
            if (on) delete problems[k]; else problems[k] = true;
            act(on ? label + ' is no longer a problem' : 'Marked as a problem: ' + label, { ...state, problems });
          } }
        }, h('span', { class: 'box' }, on && icon('tick')), h('span', { class: 'problem-label' }, label),
        (why[k] || covered) && h('span', { class: 'covered' }, [why[k], covered && 'You have an answer'].filter(Boolean).join('. ')));
      }))));
  }

  /** How to play this build: per stage, and what matters right now. */
  let playFor = '', coach = null, mySouls = 0;
  function renderPlay() {
    if (!g.DBH_PLAY) return;
    const phase = (result && result.phase) || 'early', guide = g.DBH_PLAY.guide(state.build, DATA, KNOW);
    const tips = g.DBH_PLAY.rightNow({ state, next: result && result.next, purse, tips: coach && coach.tips }, DATA, KNOW);
    const you = g.DBH_YOU ? g.DBH_YOU.advise(state.build, g.DBH_TABS ? g.DBH_TABS.reports() : [], DATA, KNOW, g.DBH_PLAY) : { items: [], play: {}, hurts: [] };
    const active = [...new Set(state.build.sections.filter((s) => s.role === 'core').flatMap((s) => s.items).concat(you.items.map((x) => x.id), state.owned))].map(item).filter((it) => it && whenOf(it));
    const now = JSON.stringify([guide, phase, tips, you, you.items.map((x) => payOf(x.id)), active.map((it) => it.id)]);
    if (now === playFor) return;
    playFor = now;
    fill($('play'), fold('play', 'play', foldHead('book', 'play-h', 'How to play this build', tips.length ? tips.length + (tips.length === 1 ? ' tip' : ' tips') + ' for right now' : PHASE_NAME[phase] + ' game'),
      h('p', { class: 'play-style' }, guide.style),
      tips.length > 0 && h('div', { class: 'play-now' }, h('h3', {}, 'Right now'), h('ul', {}, tips.map((t) => h('li', {}, t)))),
      h('dl', { class: 'play' }, PHASES.map((p) => h('div', { class: p === phase ? 'on' : '' },
        h('dt', {}, PHASE_NAME[p], p === phase && h('span', { class: 'play-tag' }, 'now')), h('dd', {}, guide[p], you.play[p] && h('strong', { class: 'play-you' }, you.play[p]))))),
      you.items.length > 0 && [h('h3', { class: 'play-head' }, 'Worth adding for you'), h('p', { class: 'hint' }, 'The core of the build comes first. Add these when you have souls to spare.'),
        h('ul', { class: 'play-items' }, you.items.map((x) => h('li', {}, itemPic(item(x.id)), h('p', {}, h('strong', {}, item(x.id).name), ' ', price(payOf(x.id)), ', ' + x.when + '. ' + x.why))))],
      h('h3', { class: 'play-head' }, 'What hurts you'),
      you.hurts.length ? h('ul', { class: 'play-hurts' }, you.hurts.map((x) => h('li', {}, x))) : h('p', { class: 'hint' }, you.habits ? 'Nothing stands out in your last matches.' : 'After three matches with the app watching, this says what costs you the most.'),
      active.length > 0 && [h('h3', { class: 'play-head' }, 'Items you have to press'),
        h('ul', { class: 'play-items' }, active.map((it) => h('li', {}, itemPic(it), h('div', {}, h('p', {}, h('strong', {}, it.name), ': ' + it.desc), whenLine(it)))))]));
  }

  /** One line at the top: the most important thing right now, or else how the match goes. From js/coach.js. */
  let coachText = null, coachFor = ''; // coachFor = your items and the advice the line was made for
  const adviceNow = () => { const n = g.DBH_APP.next(); return [n && n.id, n && n.sell, state.owned].join(); };
  /** You bought something, or the advice changed: a line about the item from before is wrong until the next look. */
  function dropOldLine() {
    if (!coach || !coach.after || coachFor === adviceNow()) return;
    coach = { ...coach, ...coach.after, after: null, ring: false };
    renderCoach();
  }
  function renderCoach() {
    const el = $('coach'), msg = coach && coach.message, calm = (coach && coach.status) || (g.DBH_TABS && g.DBH_TABS.goal()) || 'Nothing urgent. Follow the build below.', text = msg ? msg.kind + msg.text : calm;
    el.hidden = !coach;
    if (coach && coach.ring) { el.classList.remove('ring'); void el.offsetWidth; el.classList.add('ring'); }
    else if (!msg) el.classList.remove('ring');
    if (text === coachText) return;
    coachText = text;
    el.setAttribute('data-kind', msg ? msg.kind : 'calm');
    fill(el, icon(msg && (LINES[msg.kind] ? msg.kind : ['shop', 'urgent'].includes(msg.kind) && 'bag') || 'calm'), h('p', {}, msg ? msg.text : calm));
  }

  let skillsFor = '';
  /** Builds saved by an older version have no skill order or abilities for items yet: get them once. */
  const asked = new Set();
  async function addSkills() {
    const b = state.build;
    if (b.source !== 'online' || (b.skills !== undefined && b.imbue !== undefined) || !b.id || asked.has(b.id)) return;
    asked.add(b.id);
    try {
      const res = await fetch(API + '?' + new URLSearchParams({ build_id: b.id, only_latest: 'true' }), { signal: AbortSignal.timeout(15000) });
      const found = res.ok && (await res.json()).map(readOnline).find((x) => x && x.build.id === b.id);
      if (!found || state.build.id !== b.id) return;
      state = { ...state, build: { ...state.build, skills: found.build.skills || [], imbue: found.build.imbue || {} } };
      skillsFor = ''; save(); render();
    } catch (e) { /* offline: the order from matches stays */ }
  }
  function renderSkills() {
    const S = g.DBH_SKILL_DATA;
    if (!S || !g.DBH_SKILLS) return;
    addSkills();
    const souls = mySouls || spent() + (purse || 0), pick = g.DBH_SKILLS.choose(state.build, S);
    const at = pick ? pick.steps.findIndex((s) => s.souls > souls) : -1, now = state.build.id + '|' + state.build.heroId + '|' + at + '|' + !!pick;
    if (now === skillsFor) return;
    skillsFor = now;
    if (!pick) { fill($('skills')); return; }
    const name = (id) => (S.names[id] || ['Ability'])[0], what = (s) => name(s.id) + (s.tier ? ' upgrade ' + s.tier : ' (unlock)');
    const next = pick.steps[at], done = at < 0 ? pick.steps.length : at;
    fill($('skills'), fold('skills', 'skills', [
      next ? picture((S.names[next.id] || [])[1], name(next.id), 'ability') : h('span', { class: 'fold-ico' }, icon('tick')),
      h('span', { class: 'fold-text' }, h('h2', { id: 'skills-h' }, next ? 'Next skill' : 'Skill order'),
        h('strong', {}, next ? what(next) : 'Every upgrade is yours')),
      next && h('span', { class: 'skill-from' }, 'from ', price(next.souls))],
      h('p', { class: 'skill-next' }, next ? ['You should have the first ' + done + ' of ' + pick.steps.length + ' steps. Next: ', h('strong', {}, what(next)), ', from ' + num(next.souls) + ' souls.'] : 'You can have every upgrade now.'),
      h('ol', { class: 'skills' }, pick.steps.map((s, i) => h('li', { class: i < done ? 'got' : i === at ? 'on' : '', title: what(s) + ', from ' + num(s.souls) + ' souls' },
        picture((S.names[s.id] || [])[1], name(s.id), 'ability'), h('span', { class: 'sr' }, name(s.id)), h('b', {}, s.tier ? '+' + s.tier : 'new')))),
      h('p', { class: 'hint' }, pick.from === 'build' ? 'This is the order from your build.' : 'Your build has no skill order, so this is one that wins often in recent matches.',
        pick.other && ' In recent matches, players who finished ' + name(pick.other) + ' first won more often.')));
  }

  /** The Broker offers three random items, so show a few good ones per tier to compare with. */
  let brokerFor = null;
  let brokerTier = null, brokerMatch = '', brokerGot = ''; // the free item waiting for you, and the one you already have
  function renderBroker() {
    if (!g.DBH_BROKER || !g.DBH_BROKER.here()) return; // he left: the section stays empty
    const now = state.build.heroId + '|' + state.build.id;
    if (now + '|' + brokerTier === brokerFor) return;
    brokerFor = now + '|' + brokerTier;
    const picks = g.DBH_BROKER.pick(state.build, DATA, KNOW), live = picks.find((t) => t.tier === brokerTier);
    $('broker').classList.toggle('live', !!live);
    fill($('broker'), fold('broker', 'broker', foldHead('broker', 'broker-h', live ? 'Free Broker item: tier ' + live.tier : 'Broker picks', live ? 'Best for you: ' + live.items.map((it) => it.name).join(', ') : 'Good ones for this build'),
      h('p', { class: 'broker-note' }, 'Best first. Check the drawback too: it is random, and a bad one can spoil a good item.'),
      h('div', { class: 'broker' }, picks.map((t) =>
        h('div', { class: 'broker-tier' + (t === live ? ' live' : '') }, h('h3', {}, 'Tier ' + t.tier, h('span', {}, ' from ' + t.minute + ' min')),
          h('ol', {}, t.items.map((it) => h('li', {}, itemPic(it), h('span', { class: 'broker-text' }, h('strong', {}, it.name), h('span', {}, it.why))))))))), live && h('button', { type: 'button', class: 'btn', 'data-k': 'broker-got', on: { click: () => { brokerGot = brokerMatch + live.tier; brokerTier = null; renderBroker(); } } }, icon('tick'), 'Got it'));
  }

  /** Items that were used up to build something you own, e.g. Extra Spirit inside Improved Spirit. */
  function usedUp() {
    const out = new Map();
    const walk = (id, into) => { for (const c of (item(id) && item(id).components) || []) if (!out.has(c)) { out.set(c, into); walk(c, into); } };
    state.owned.forEach((id) => walk(id, item(id).name));
    return out;
  }

  /** What you paste in the shop of the game: the number of a public build, or the whole build as text ("Paste Build"). null when there is no such text. */
  function gameText(build) {
    if (build.source === 'online' && build.id > 0) return String(build.id);
    const S = g.DBH_SKILL_DATA, pick = S && g.DBH_SKILLS && g.DBH_SKILLS.choose(build, S);
    try {
      return g.DBH_GAMECODE.code(build, { name: build.name, about: 'Copied from Deadlock Build Helper.', order: pick ? pick.steps.map((s) => s.id) : [],
        target: (id) => ((g.DBH_IMBUE && g.DBH_IMBUE.choose(build, id)) || {}).ability, now: Math.floor(Date.now() / 1000) });
    } catch { return null; }
  }
  async function toClipboard(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }
  let copied = null; // { id, ok } of the build that was copied last on this page
  /** The button that copies the build you use now, and what to do with it in the game. */
  function copyBuild() {
    const b = state.build, open = b.source === 'online' && b.id > 0, done = copied && copied.id === b.id;
    const how = open ? 'In the game: Builds (B), Build Browser, Public. Paste the number in the search box and press Enter.' : 'In the game: Builds (B), Build Browser, Create new Build, then the first small button after the i: Paste Build, and Save Changes.';
    return h('div', { class: 'copy-build' },
      h('button', { type: 'button', class: 'btn', 'data-k': 'copy-build', on: { click: async () => { const now = state.build, text = gameText(now); copied = { id: now.id, ok: !!text && await toClipboard(text) }; renderOverview(); } } }, open ? 'Copy the build number' : 'Copy for the game'),
      h('span', { role: 'status' }, done && (copied.ok ? 'Copied. ' + how : 'Could not copy. Try again.')));
  }

  /** Why this build, or which one does better. Looked up once per hero, and again when the website did not answer. */
  let advised = { heroId: null, pick: null };
  function bestLine() {
    const heroId = state.build.heroId;
    if (advised.heroId !== heroId && !waiting && g.DBH_TABS) {
      advised = { heroId, pick: null };
      const mine = advised;
      g.DBH_TABS.best(heroId).then((pick) => { if (advised === mine) { mine.pick = pick; renderOverview(); } },
        () => setTimeout(() => { if (advised === mine) { advised = { heroId: null, pick: null }; renderOverview(); } }, 600000)); // offline or busy: again in ten minutes
    }
    const { pick } = advised;
    if (!pick || advised.heroId !== heroId) return null;
    const mine = pick.build.id === state.build.id, wins = `wins ${pick.r.win.toFixed(1)}% of ${num(pick.r.matches)} matches since ${hero(heroId).name} last changed (${pick.since}).`;
    return h('div', { class: 'best-line' }, h('p', {}, mine ? `You use the best build for ${hero(heroId).name}: it ` : [`Best build for ${hero(heroId).name}: `, h('strong', {}, pick.build.name), '. It '], wins),
      !mine && h('button', { type: 'button', class: 'btn', 'data-k': 'use-best', on: { click: () => useBuild(pick.build) } }, 'Use this'));
  }

  function renderOverview() {
    const used = usedUp(), nextId = result && result.next && result.next.itemId;
    /** When most players of your hero who want this item have it: for parts where the author says nothing. */
    const usually = (id) => {
      const u = TABLE && g.DBH_PLAN.usual(TABLE, state.build.heroId, id);
      if (!u || u.rare) return u ? 'Rare on ' + hero(state.build.heroId).name : '';
      return (u.share < 10 ? 'Some' : 'Usually') + (u.minute ? ' from ' + u.minute + ' min' : ' early'); // under 10% of the players: only some
    };
    const chip = (id, extra) => {
      const it = item(id), when = extra === true ? usually(id) : '';
      if (!it) return null;
      let st = '', text = '';
      if (state.owned.includes(id)) { st = 'owned'; text = 'Owned'; }
      else if (id === nextId) { st = 'next'; text = 'Next'; }
      else if (used.has(id)) { st = 'used'; text = 'Upgraded'; }
      else if (state.skipped.includes(id)) { st = 'skipped'; text = 'Skipped'; }
      else if (state.sold.includes(id)) { st = 'sold'; text = 'Sold'; }
      const click = st === 'owned' || st === 'skipped' ? pickTap(() => openItem(id)) : pickTap(() => buy(id));
      return h('li', {}, h('button', {
        type: 'button', class: 'chip ' + st, 'data-pay': st === '' || st === 'next' ? payOf(id) : null, 'data-k': 'chip-' + id, title: hover(it), on: { click },
        'aria-label': it.name + ', ' + num(payOf(id)) + ' souls, ' + SLOT[it.slot] + (text ? ', ' + text : '') + (when && !text ? ', ' + when.toLowerCase() : '') + (st === 'owned' || st === 'skipped' ? '. Open options' : '. Mark as bought')
      }, itemPic(it), h('span', { class: 'chip-text' }, h('span', { class: 'chip-name' }, it.name),
        text ? h('span', { class: 'chip-state' }, st === 'owned' && icon('tick'), text) : price(payOf(id)), when && (!st || st === 'next') && h('span', { class: 'chip-when' }, when))));
    };
    const isExtra = (s) => s.role === 'core' && !!s.extra, extras = state.build.sections.filter(isExtra).map((s) => ({ ...s, items: s.items.filter((id) => onlyExtra(state.build, id)) })).filter((s) => s.items.length); // what is also in a part with a moment stands there
    const section = (s) => {
      const have = s.items.filter((i) => state.owned.includes(i) || used.has(i)).length;
      const amount = s.min && s.max ? (s.min === s.max ? 'Get ' + s.min : 'Get ' + s.min + ' to ' + s.max) : s.max ? 'Get at most ' + s.max : s.min ? 'Get at least ' + s.min : '';
      const rule = [amount, s.until && 'only before minute ' + s.until].filter(Boolean).join(', ').replace(/^o/, 'O') || (s.ordered ? 'Buy left to right' : '');
      const extra = isExtra(s), made = extra && extraName(s, DATA);
      return h('section', { class: 'part ' + s.role },
        h('div', { class: 'part-head' }, h('h4', {}, made || s.name || (s.role === 'core' ? 'Items' : 'If you need it')),
          h('span', { class: 'role' }, extra ? 'Extra' : s.role === 'core' ? 'Core' : s.role === 'counter' ? 'Counter' : 'If needed'),
          h('span', { class: 'have' }, have + ' of ' + s.items.length)),
        made && s.name && h('p', { class: 'note' }, 'Called "' + s.name + '" in the build.'),
        rule && h('p', { class: 'rule' }, rule),
        s.role === 'core' && s.phase === 'early' && result && passedLine(s.items.filter((i) => result.passedOver.includes(i))) && h('p', { class: 'rule' }, passedLine(s.items.filter((i) => result.passedOver.includes(i)))),
        s.note && h('p', { class: 'note' }, s.note),
        s.original && h('details', { class: 'original' }, h('summary', {}, 'Original text'), h('p', { class: 'note' }, s.original)),
        h('ul', { class: 'chips' }, s.items.map((id) => chip(id, extra))));
    };
    const inBuild = new Set(state.build.sections.flatMap((s) => s.items));
    const outside = [...new Set(state.owned.concat(state.sold))].filter((id) => !inBuild.has(id));
    const phaseNow = result ? result.phase : null, all = [...inBuild].filter(item);
    refill($('overview'), bestLine(), copyBuild(), fold('overview', 'overview', foldHead('layers', 'overview-h', 'The whole build', all.filter((i) => state.owned.includes(i) || used.has(i)).length + ' of ' + all.length + ' items'),
      h('p', { class: 'hint' }, 'Tap an item you bought. Tap an owned item to sell or correct it.'),
      outside.length ? h('section', { class: 'part outside' },
        h('h3', {}, 'Not in this build'),
        h('ul', { class: 'chips' }, outside.map((id) => chip(id)))) : null,
      h('div', { class: 'phases' }, PHASES.map((p) => {
        const parts = state.build.sections.filter((s) => s.phase === p && !isExtra(s));
        return parts.length ? h('div', { class: 'phase-col' + (p === phaseNow ? ' current' : '') },
          h('h3', {}, PHASE_NAME[p] + ' game', p === phaseNow && h('span', { class: 'now' }, 'now')), parts.map(section)) : null;
      })),
      extras.length > 0 && h('div', { class: 'phase-col extras' }, h('h3', {}, 'Extra items'),
        h('p', { class: 'hint' }, 'The build does not say when to buy these. The app picks the moment. Below each item: when players of your hero who take it have it.'),
        h('div', { class: 'phases' }, extras.map(section)))));
  }

  /* ---------- dialogs ---------- */
  let openerKey = '';
  function openDialog(d) {
    if (d.open) return;
    openerKey = (document.activeElement && document.activeElement.getAttribute('data-k')) || '';
    d.showModal();
  }
  function setUpDialog(d) {
    // Only a press and release on the real backdrop closes; the dialog's own padding does not.
    const outside = (e) => {
      const b = d.getBoundingClientRect();
      return e.target === d && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom);
    };
    let pressed = false;
    d.addEventListener('pointerdown', (e) => { pressed = outside(e); });
    d.addEventListener('click', (e) => { if (pressed && outside(e)) { holdTaps(); d.close(); } pressed = false; });
    // The control that opened the dialog may have been redrawn meanwhile.
    d.addEventListener('close', () => {
      const a = document.activeElement;
      if (openerKey && (!a || a === document.body || d.contains(a))) refocus(openerKey);
    });
  }
  const dlgHead = (id, text, d, close) => h('div', { class: 'dlg-head' }, h('h2', { id }, text),
    h('button', { type: 'button', class: 'btn', on: { click: () => d.close() } }, close));

  function openItem(id) {
    const d = $('dlg-item'), it = item(id), owned = state.owned.includes(id);
    const go = (fn) => pickTap(() => { d.close(); fn(); });
    const opt = (label, small, fn, cls) => h('button', { type: 'button', class: 'btn option ' + (cls || ''), on: { click: go(fn) } }, h('strong', {}, label), small && h('span', {}, small));
    d.replaceChildren(
      h('div', { class: 'dlg-item-top' }, itemPic(it), h('div', {}, h('h2', { id: 'dlg-item-h' }, it.name), slotTag(it))),
      it.desc ? h('p', { class: 'desc' }, it.desc) : '', targetLine(it) || '', whenLine(it) || '',
      ...(owned
        ? [opt('Sold it', 'You sold this item in the shop', () => sell(id)),
          opt('Never bought it', 'Marked by mistake, take it off the list', () => act('Took ' + it.name + ' off the list', ENGINE.undoBuy(state, id)))]
        : [opt('Bought', 'Add it to your items', () => buy(id)),
          opt('Stop skipping', 'The helper may suggest it again', () => act('Brought back ' + it.name, { ...state, skipped: state.skipped.filter((x) => x !== id) }))]),
      h('button', { type: 'button', class: 'btn', on: { click: () => d.close() } }, 'Close'));
    openDialog(d);
  }

  function openShop() {
    const d = $('dlg-shop');
    const all = Object.values(DATA.items).filter((it) => it.tier < 5).sort(byName);
    const search = h('input', { type: 'search', id: 'shop-q', placeholder: 'Type a name', autocomplete: 'off', spellcheck: 'false' });
    const list = h('ul', { class: 'chips shop' });
    const take = (id) => { d.close(); buy(id); };
    const found = () => all.filter((it) => nameHas(it.name, search.value));
    function draw() {
      const some = found();
      list.replaceChildren(...(some.length ? some.map((it) => {
        const owned = state.owned.includes(it.id);
        return h('li', {}, h('button', { type: 'button', class: 'chip' + (owned ? ' owned' : ''), disabled: owned, title: hover(it), on: { click: pickTap(() => take(it.id)) } },
          itemPic(it), h('span', { class: 'chip-text' }, h('span', { class: 'chip-name' }, it.name),
            owned ? h('span', { class: 'chip-state' }, icon('tick'), 'Owned') : price(payOf(it.id)))));
      }) : [h('li', { class: 'none' }, 'No item with that name.')]));
    }
    search.addEventListener('input', draw);
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const f = found().filter((it) => !state.owned.includes(it.id));
      if (search.value.trim() && f.length) take(f[0].id);
    });
    d.replaceChildren(dlgHead('dlg-shop-h', 'Which item did you buy?', d, 'Close'),
      h('div', { class: 'fields' }, h('label', { for: 'shop-q' }, 'Find an item'), search), list);
    draw(); openDialog(d); search.focus();
  }

  function openEnemies() {
    const d = $('dlg-enemies');
    const before = { state, undoStack, lastText };
    const heroIds = (list) => list.map((e) => e.heroId).join();
    let draft = state.enemies.slice();
    /** Every tap is saved at once, as one undo step for the whole edit. */
    const keep = () => {
      const changed = heroIds(draft) !== heroIds(before.state.enemies);
      lastText = changed ? (draft.length ? 'Enemy team changed' : 'Enemy team cleared') : before.lastText;
      state = changed ? { ...before.state, enemies: draft } : before.state;
      undoStack = changed ? before.undoStack.concat({ text: lastText, state: before.state }).slice(-MAX_UNDO) : before.undoStack.slice();
      askNew = false; save(); render();
    };
    // Every hero is in a match only once, so your own cannot be an enemy.
    const heroes = Object.values(DATA.heroes).filter((x) => x.id !== state.build.heroId || state.enemies.some((e) => e.heroId === x.id)).sort(byName);
    const count = h('p', { class: 'hint', role: 'status' }), grid = h('ul', { class: 'hero-grid' });
    const search = h('input', { type: 'search', id: 'enemy-q', placeholder: 'Type a name', autocomplete: 'off', spellcheck: 'false' });
    const matches = () => heroes.filter((x) => nameHas(x.name, search.value));
    const toggle = (id) => {
      if (draft.some((e) => e.heroId === id)) draft = draft.filter((e) => e.heroId !== id);
      else if (draft.length < MAX_ENEMIES) draft = draft.concat(before.state.enemies.find((e) => e.heroId === id) || { heroId: id, fed: 0, lane: false });
      keep(); draw();
    };
    function draw() {
      const full = draft.length >= MAX_ENEMIES, found = matches();
      count.textContent = full ? 'All 6 picked. Tap one again to swap it.' : draft.length + ' of 6 picked';
      fill(grid, found.length ? found.map((x) => {
        const on = draft.some((e) => e.heroId === x.id);
        return h('li', {}, h('button', { type: 'button', class: 'hero-btn', 'aria-pressed': on, disabled: full && !on, 'data-k': 'h' + x.id, on: { click: () => toggle(x.id) } },
          heroPic(x), on && icon('tick'), h('span', {}, x.name)));
      }) : h('li', { class: 'none' }, 'No hero with that name.'));
    }
    search.addEventListener('input', draw);
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const f = matches();
      if (search.value.trim() && f.length) { toggle(f[0].id); search.value = ''; draw(); }
    });
    d.replaceChildren(
      h('div', { class: 'dlg-head' }, h('h2', { id: 'dlg-enemies-h' }, 'Enemy team'),
        h('button', { type: 'button', class: 'btn quiet', on: { click: () => { draft = before.state.enemies.slice(); keep(); d.close(); } } }, 'Cancel'),
        h('button', { type: 'button', class: 'btn done', on: { click: () => d.close() } }, 'Done')),
      h('div', { class: 'fields' }, h('label', { for: 'enemy-q' }, 'Find a hero'), search), count, grid);
    draw(); openDialog(d);
    if (matchMedia('(hover: none)').matches) d.querySelector('.done').focus(); // no phone keyboard over the portraits
    else search.focus();
  }

  function wait(on) { if (waiting !== on) { waiting = on; render(); } }

  function useBuild(build, auto) {
    if (auto !== true) g.DBH_APP.lookups.drop(); // what is still being looked up does not replace your own choice
    const next = withBuild(state, build, waiting, ENGINE);
    if (waiting) match = null;
    waiting = false; missing = null;
    if (build.source === 'online' && auto !== true) { // builds the app picked by itself are not remembered as your choice
      savedBuilds = [build].concat(savedBuilds.filter((b) => b.id !== build.id)).slice(0, 8);
      store(KEY_BUILDS, JSON.stringify(savedBuilds));
    }
    $('dlg-build').close();
    if (auto === true) delete next.byHand; else next.byHand = true; // your own choice stays, see keeps in js/auto.js
    act('Now using ' + build.name, next);
  }

  function openBuilds() {
    const d = $('dlg-build');
    let timer = 0, ctrl = null;
    const heroSel = h('select', { id: 'b-hero' }, Object.values(DATA.heroes).sort(byName).map((x) => h('option', { value: x.id, selected: x.id === ((waiting && missing) || state.build.heroId) }, x.name)));
    const q = h('input', { type: 'search', id: 'b-name', placeholder: 'Any name', autocomplete: 'off', maxlength: 80 });
    const sort = h('select', { id: 'b-sort' }, h('option', { value: 'weekly_favorites' }, 'Popular this week'), h('option', { value: 'updated_at' }, 'Newest first'), h('option', { value: 'favorites' }, 'Most liked ever'));
    const results = h('div', { class: 'results' });
    const row = (b, info, fn) => h('li', {}, h('button', { type: 'button', class: 'result', on: { click: pickTap(fn) } }, heroPic(hero(b.heroId)),
      h('span', { class: 'result-text' }, h('strong', {}, b.name), h('span', {}, info), b.original && h('span', {}, b.original)),
      b.id === state.build.id && !waiting ? h('em', {}, 'In use') : null));
    const count = (b) => new Set(b.sections.flatMap((s) => s.items)).size;

    const local = [DATA.defaultBuild].concat(savedBuilds);
    const localList = h('ul', { class: 'result-list' }, local.map((b) =>
      row(b, hero(b.heroId).name + ', ' + count(b) + ' items' + (b.source === 'online' ? ', saved here' : ', always available'), () => useBuild(b))));

    const message = (title, text, retry) => results.replaceChildren(h('div', { class: 'msg', role: 'status' }, h('strong', {}, title), h('p', {}, text),
      retry ? h('button', { type: 'button', class: 'btn', on: { click: search } }, 'Try again') : ''));

    async function search() {
      clearTimeout(timer);
      if (ctrl) ctrl.abort();
      const mine = ctrl = new AbortController();
      const giveUp = setTimeout(() => mine.abort(), 15000);
      message('Searching builds', 'Usually a second or two.');
      try {
        const p = new URLSearchParams({ hero_id: heroSel.value, search_name: q.value.trim(), limit: '30', only_latest: 'true', sort_by: sort.value, sort_direction: 'desc' });
        const res = await fetch(API + '?' + p, { signal: mine.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const raw = await res.json();
        if (mine !== ctrl) return;
        const heroId = Number(p.get('hero_id')), found = ofHero((Array.isArray(raw) ? raw : []).map(readOnline), heroId);
        // First the build you last used in the game for this hero, so you do not end up with someone's copy of it.
        const used = !q.value.trim() && g.DBH_APP.gameBuilds[hero(heroId).code];
        const own = used ? await buildFor(heroId, [], true, used).catch(() => null) : null;
        if (mine !== ctrl) return;
        if (own) {
          const listed = found.findIndex((f) => f.build.id === own.id);
          if (listed >= 0) found.splice(listed, 1);
          found.unshift({ build: own, info: 'The build you last used in the game', game: true });
        }
        if (!found.length) message('No builds found', q.value.trim() ? 'Try a shorter name or another hero.' : 'Try another hero.');
        else results.replaceChildren(h('ul', { class: 'result-list' }, found.map((f) => row(f.build, f.info, () => useBuild(f.build, f.game))))); // the game's build keeps following the game
      } catch (e) {
        if (mine !== ctrl) return;
        message('Could not reach the build list', 'Check your internet. The builds above still work.', true);
      } finally { clearTimeout(giveUp); }
    }
    const soon = () => { clearTimeout(timer); timer = setTimeout(search, 400); };
    q.addEventListener('input', soon);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    heroSel.addEventListener('change', search); sort.addEventListener('change', search);

    d.replaceChildren(dlgHead('dlg-build-h', 'Choose a build', d, 'Close'),
      h('h3', { class: 'head' }, 'On this device'), localList,
      h('h3', { class: 'head' }, 'Online builds'),
      h('div', { class: 'fields three' },
        h('div', {}, h('label', { for: 'b-hero' }, 'Hero'), heroSel),
        h('div', {}, h('label', { for: 'b-sort' }, 'Show'), sort),
        h('div', {}, h('label', { for: 'b-name' }, 'Build name'), q)),
      results);
    d.onclose = () => { clearTimeout(timer); const c = ctrl; ctrl = null; if (c) c.abort(); };
    openDialog(d); search();
  }

  function readOnline(raw) {
    try {
      const build = cleanBuild(ENGINE.normalizeBuild(raw, DATA, TABLE && ((heroId, id) => g.DBH_PLAN.usual(TABLE, heroId, id))));
      if (!build) return null;
      build.source = 'online';
      const hb = raw.hero_build || {};
      const listed = new Set(((hb.details && hb.details.mod_categories) || []).flatMap((c) => (c.mods || []).map((m) => m.ability_id)));
      const gone = [...listed].filter((i) => !item(i)).length;
      const bits = [];
      if (hb.last_updated_timestamp) bits.push('Updated ' + new Date(hb.last_updated_timestamp * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }));
      const likes = raw.num_weekly_favorites || raw.num_favorites;
      if (likes) bits.push(num(likes) + ' likes' + (raw.num_weekly_favorites ? ' this week' : ''));
      bits.push(new Set(build.sections.flatMap((s) => s.items)).size + ' items');
      if (gone) bits.push(gone + ' no longer in the shop');
      return { build, info: bits.join(', ') };
    } catch (e) { return null; }
  }

  ['dlg-build', 'dlg-enemies', 'dlg-item', 'dlg-shop'].forEach((id) => setUpDialog($(id)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && askNew) { askNew = false; renderTop(); } });
  boot();

  /** Desktop app: its switches (js/desktop.js, js/auto.js) go into a part you can open, what they say stays in view. */
  document.addEventListener('DOMContentLoaded', () => {
    const parts = [...document.querySelectorAll('body > .pin, body > .watch, body > .hotkey-off')], box = $('app');
    if (!parts.length) return;
    const line = h('p', { class: 'status' });
    box.hidden = false;
    fill(box, fold('app', 'app', foldHead('app', 'app-h', 'App settings', 'Watching, sound, on top'), parts));
    document.querySelector('.bar').after(line);
    const show = () => {
      const watch = box.querySelector('.watch'), text = watch ? watch.querySelector('p').textContent : '', off = box.querySelector('.hotkey-off'), sub = box.querySelector('.fold-sub');
      line.classList.toggle('on', !!watch && watch.classList.contains('on'));
      if (line.textContent !== text) line.textContent = text;
      if (off && sub.textContent !== off.textContent) sub.textContent = off.textContent;
    };
    new MutationObserver(show).observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    show();
  });

  /** A build for the hero the app sees you play: one you chose before, or a popular one that fits your items. */
  const STANDARD = 1000, SLOW = 3000; // ms the website may take before you get a saved build to go on with
  const savedFor = (heroId) => savedBuilds.concat(DATA.defaultBuild).find((b) => b.heroId === heroId);
  /** soon(build) = called with your saved build when the website is slow. The real answer still follows. */
  async function buildFor(heroId, items, fresh, gameBuild, soon) {
    const known = soon && !fresh && savedFor(heroId), timer = known ? setTimeout(() => soon(known), SLOW) : 0;
    try { return await lookUp(heroId, items, fresh, gameBuild); } finally { clearTimeout(timer); }
  }
  async function lookUp(heroId, items, fresh, gameBuild) {
    // The build you last used in the game itself comes first, unless it is a standard one of the game (those have a low number).
    if (gameBuild >= STANDARD) {
      const have = savedBuilds.concat(DATA.defaultBuild).find((b) => b.id === gameBuild && b.heroId === heroId);
      if (have) return have;
      try {
        const res = await fetch(API + '?' + new URLSearchParams({ build_id: gameBuild, only_latest: 'true' }), { signal: AbortSignal.timeout(15000) });
        const b = res.ok && (await res.json()).map(readOnline).find((x) => x && x.build.id === gameBuild && x.build.heroId === heroId);
        if (b) return b.build;
      } catch (e) { /* offline: fall through */ }
      if (fresh) throw new Error('not online');
    }
    // Then the public build with the best score: win rate and number of matches since the hero last changed (js/tabs.js). During a match only when it fits the items you have.
    if (!fresh && g.DBH_TABS) {
      const top = await g.DBH_TABS.best(heroId).catch(() => null);
      if (top && fitOf(top.build, items, DATA) >= items.length / 2) return top.build;
    }
    const known = !fresh && savedFor(heroId);
    if (known) return known;
    const p = new URLSearchParams({ hero_id: heroId, limit: '30', only_latest: 'true', sort_by: 'weekly_favorites', sort_direction: 'desc' });
    const res = await fetch(API + '?' + p, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const found = pickBuild(ofHero((await res.json()).map(readOnline), heroId).map((x) => x.build), items, DATA);
    if (!found) throw new Error('no build');
    return found;
  }
  // For js/auto.js (desktop app): reads the match and changes it the same way a tap does.
  g.DBH_APP = {
    gameBuilds: {}, state: () => state, busy: () => !!document.querySelector('dialog[open]'), useBuild, buildFor, readable, fit: (items) => fitOf(state.build, items, DATA),
    /** For builds that are being looked up: an older answer that comes in late is not used. */
    lookups: makeNewest(),
    quiet(next) { undoStack = keepLevels(undoStack, state, next); state = next; save(); render(); },
    /** A change the app saw by itself, as one undo step. */
    seen(text, next) { const calm = weaker(state, next); undoStack = keepLevels(undoStack, state, calm); state = calm; act(text, next); },
    /** Draws again: js/tabs.js, which knows your matches and the best builds, loads after this file. */
    redraw: render,
    tell(text) { news = text; render(); }, // stays until the app closes

    setKillers(list) { if (list.join() !== killers.join()) { killers = list; renderEnemies(); } },
    setPurse(n) { if (n !== purse) { purse = n; paintPurse(); renderPlay(); } },
    waiting: () => waiting, wait,
    /** You play this hero, but no build could be loaded. Said once: opening the last match or picking a build yourself stays possible. */
    noBuild(heroId) {
      if (missing === heroId) return;
      missing = heroId;
      if (state.build.heroId !== heroId) waiting = true; // advice for another hero is worse than none
      if (waiting) render();
    },
    /** What the page advises now, for the match log. */
    advised: () => result,
    /** What the app sees of the match, before it changes your items. Keeps the last known numbers while something cannot be read. */
    watch(out, minutes) {
      if (!out || out.other || (out.says || []).includes('New match')) match = null;
      if (!out || !TABLE) return;
      if (!(out.souls > 0) || !(out.mean > 0)) { if (match && out.purse != null) match = { ...match, purse: out.purse }; return; }
      // Your souls out of sight for a while: what you had, and what came in since.
      const purse = out.purse != null ? out.purse : match ? Math.max(0, match.purse + out.souls - match.souls) : null;
      if (purse === null) return;
      const known = minutes > 0 && minutes < 120 ? minutes * 60 : g.DBH_PLAN.secondOf(TABLE, out.mean);
      match = { sec: Math.max(60, known), hero: out.state.build.heroId, souls: out.souls, purse, mean: out.mean, foes: out.state.enemies.map((e) => e.heroId).filter(Boolean) };
    },
    /** Draws again when the numbers of the match change the advice. */
    refresh() { if (!waiting && match && keyOf(advise(state)) !== keyOf(result)) render(); },
    /** Which free Broker item waits for you now. match = when it started. Returns the tier, or null. */
    broker(minutes, match) {
      const tier = g.DBH_BROKER ? g.DBH_BROKER.ready(minutes) : null;
      brokerMatch = match + ' ';
      const now = tier && brokerGot !== brokerMatch + tier ? tier : null;
      if (now !== brokerTier) { brokerTier = now; renderBroker(); }
      return now;
    },
    /** A first look at the build for the hero you are in the lobby. The match decides which hero it really is. */
    lobby(build, byHand) { waiting = false; missing = null; match = null; act('In the lobby as ' + hero(build.heroId).name, { ...ENGINE.newState(build), ...(byHand ? { byHand } : {}) }); },
    next() { const p = !waiting && result && result.next; const out = p && slots().sell; return p ? { id: p.itemId, name: item(p.itemId).name, pay: p.pay, sell: out ? item(out).name : null, on: (targetOf(item(p.itemId)) || { name: null }).name, against: versus(p, (k) => (k === 'mobile' ? 'enemies who are hard to catch' : threatLabel(k).toLowerCase())) } : null; },
    setCoach(heard, souls) { coach = heard; coachFor = adviceNow(); mySouls = souls; renderCoach(); renderPlay(); renderSkills(); if (heard && heard.report && g.DBH_TABS) g.DBH_TABS.keep(heard.report); },
    ui: { h, fill, num, hero, heroPic, itemPic, picture, price, cleanBuild, readOnline, icon, gameText, toClipboard }
  };
})(typeof window !== 'undefined' ? window : globalThis);
