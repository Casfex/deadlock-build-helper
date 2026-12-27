/* The tab "Strongest builds": which hero with which build wins most in this patch (data/strongest.js), and how to play it when you do
   not know that hero yet. "Most kills" shows the builds of data/kills.js, which kill more but are not proven to win more. Without the first data file there is no tab. js/tabs.js puts it on the page. */
(function (g) {
  'use strict';
  const EASY = 1; // points that new players of a hero have to do better before it counts as easy to start with
  const FILTERS = [['all', 'All'], ['new', 'Not played here yet'], ['easy', 'Easy to start with']];

  /** The entries that can be shown and loaded. clean = cleanBuild of js/app.js; anything it cannot read is left out. */
  function entries(data, clean, heroes) {
    const list = data && Array.isArray(data.list) ? data.list : [], seen = new Set();
    return list.flatMap((x) => {
      const build = x && Object.hasOwn(heroes, x.heroId) && Number.isFinite(x.win) && clean(x.build);
      if (!build || build.heroId !== x.heroId || seen.has(x.heroId)) return [];
      seen.add(x.heroId);
      return [{ ...x, build, why: Array.isArray(x.why) ? x.why : [] }];
    });
  }
  /** The builds for the most kills that can be loaded; one hero can have more than one. */
  function killers(data, clean, heroes) {
    const list = data && Array.isArray(data.list) ? data.list : [];
    return list.flatMap((x) => {
      const build = x && Object.hasOwn(heroes, x.heroId) && Array.isArray(x.tested) && x.tested.length > 0 && clean(x.build);
      return build && build.heroId === x.heroId ? [{ ...x, kind: 'own', build }] : [];
    });
  }
  /** The hardest rival a build was tested against: the one it gains the fewest kills on. */
  const hardest = (x) => x.tested.reduce((a, b) => (b.kills < a.kills ? b : a));
  const more = (n) => Math.abs(n) + '% ' + (n < 0 ? 'fewer' : 'more');
  /** The ranking, best first and numbered, and apart from it the ones nobody can be sure about. */
  function split(list) {
    const best = list.slice().sort((a, b) => b.win - a.win);
    return { ranked: best.filter((x) => !x.unsure).map((x, i) => ({ ...x, rank: i + 1 })), unsure: best.filter((x) => x.unsure) };
  }
  /** What to call an entry. played = the heroes the app saw you play or you say you know; without any of them nothing is new. */
  const tags = (x, played) => ({ new: played.size > 0 && !played.has(x.heroId), easy: Number.isFinite(x.easy) && x.easy >= EASY });
  /** The filters that leave something out and something over. None of those: no filter at all. */
  function filters(list, played) {
    const some = FILTERS.filter(([key]) => key === 'all' || list.some((x) => tags(x, played)[key]));
    return some.length > 1 ? some : [];
  }
  /** Everything the build buys, per phase and in its own order. */
  const byPhase = (build) => ['early', 'mid', 'late'].map((phase) => ({ phase, parts: build.sections.filter((s) => s.phase === phase) })).filter((p) => p.parts.length);

  const MELEE = [26002154, 465043967, 800008313, 1252627263, 1437614329, 3190916303]; // Melee Charge, Spirit Strike, Crushing Fists, Lifestrike, Melee Lifesteal, Spirit Snatch
  const ULTIMATE = ['Lightning Scroll', "Diviner's Kevlar"]; // these do nothing without the ultimate
  /** What the build is built around, from the items it always buys: 'melee', 'gun', 'both' (gun and abilities), 'one' (one ability), 'ultimate' or 'all' (abilities).
      share = part of the souls per kind of item, alive = half or more goes to health and defence, items = the ones that say so. */
  function focus(build, DATA, IMBUE) {
    const items = [...new Set(build.sections.filter((s) => s.role === 'core').flatMap((s) => s.items))].map((id) => DATA.items[id]).filter((it) => it && it.tier < 5);
    const souls = (slot) => items.reduce((n, it) => n + (it.slot === slot ? it.cost : 0), 0), gun = souls('weapon'), spirit = souls('spirit'), total = gun + spirit + souls('vitality');
    if (!total) return null;
    const share = { gun: gun / total, spirit: spirit / total, vitality: 1 - (gun + spirit) / total }, alive = share.vitality >= .5, on = {};
    for (const it of items) if (IMBUE.items.includes(it.id)) { // the same choice as "Put it on" in js/app.js
      const id = IMBUE.choose(build, it.id).ability;
      if (id) (on[id] ??= []).push(it);
    }
    const [first, second] = Object.entries(on).sort((a, b) => b[1].length - a[1].length), fists = items.filter((it) => MELEE.includes(it.id)), big = items.filter((it) => ULTIMATE.includes(it.name));
    const guns = gun + spirit ? gun / (gun + spirit) : 0, say = (kind, list = [], ability = null) => ({ kind, items: list, ability, share, alive });
    if (fists.length >= 4) return say('melee', fists);
    if (guns >= .65) return say('gun');
    if (guns >= .4) return say('both');
    if (first && first[1].length >= 2 && !(second && second[1].length === first[1].length)) return say('one', first[1], Number(first[0]));
    return big.length === 2 ? say('ultimate', big) : say('all');
  }

  const day = (iso, year) => { const d = new Date(iso + 'T00:00:00Z'); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC', ...(year ? { year: 'numeric' } : {}) }); };
  /** The honest line on top. */
  function about(data) {
    const patch = day(data.patch, true), from = day(data.from), to = day(data.to), n = Number(data.matches);
    return (patch ? 'Patch of ' + patch + '. ' : '') + 'Based on ' + (n > 0 ? n.toLocaleString('en-US') + ' ' : '') + 'real matches' + (from && to ? ' from ' + from + ' to ' + to : '')
      + '. "Strongest" means a few points more chance to win, and a strong hero is not always an easy one.';
  }

  if (typeof module !== 'undefined') module.exports = { entries, killers, hardest, more, split, tags, filters, byPhase, about, focus };
  const app = g.DBH_APP, DATA = g.DBH_DATA, KNOW = g.DBH_KNOWLEDGE;
  if (typeof document === 'undefined' || !app || !g.DBH_STRONGEST) return;

  const { h, fill, num, hero, heroPic, itemPic, picture, price, icon, cleanBuild } = app.ui, PHASE = { early: 'Early game', mid: 'Mid game', late: 'Late game' };
  const all = entries(g.DBH_STRONGEST, cleanBuild, DATA.heroes), { ranked, unsure } = split(all), opened = new Set();
  if (!all.length) return;
  const deadly = killers(g.DBH_KILLS, cleanBuild, DATA.heroes);
  let filter = 'all', go = () => {};

  const points = (n) => n.toFixed(1) + (n.toFixed(1) === '1.0' ? ' point' : ' points');
  /** focus() in words: short for the list, and with the reason for an open entry. */
  function around(x) {
    const f = g.DBH_IMBUE && focus(x.build, DATA, g.DBH_IMBUE);
    if (!f) return null;
    const names = ((g.DBH_SKILL_DATA || {}).names || {})[f.ability], what = { melee: 'melee hits', gun: 'the gun', both: 'the gun and abilities', one: names ? names[0] : 'one ability', ultimate: 'the ultimate', all: 'all abilities' }[f.kind];
    const pct = (n) => Math.round(n * 100) + '%', list = f.items.map((it) => it.name).join(', ');
    const why = { melee: `${f.items.length} items make your melee hits stronger or work through them: ${list}.`, one: `${f.items.length} items go on this one ability: ${list}.`, ultimate: `${list} only work when you use your ultimate.`,
      all: 'The spirit items help all abilities, or are spread over several.' }[f.kind];
    return { short: 'Built around ' + what + (f.alive ? ' and staying alive' : ''), why: [why, `Of the souls, ${pct(f.share.gun)} goes to gun items, ${pct(f.share.spirit)} to spirit items and ${pct(f.share.vitality)} to health and defence.`].filter(Boolean).join(' ') };
  }
  function whyItem(id, x) {
    const it = DATA.items[id], own = ((KNOW.own || {})[x.heroId] || {})[id];
    return it && h('li', {}, itemPic(it), h('span', { class: 'best-why-text' }, h('strong', {}, it.name),
      h('span', {}, own >= .5 && `About ${points(own)} more win chance on ${hero(x.heroId).name}. `, it.desc)));
  }
  function skills(build) {
    const S = g.DBH_SKILL_DATA, pick = S && g.DBH_SKILLS && g.DBH_SKILLS.choose(build, S);
    if (!pick) return null;
    const name = (id) => (S.names[id] || ['Ability'])[0], first = g.DBH_SKILLS.firstMax(pick.steps.map((s) => s.id));
    return [h('h4', {}, 'Skills, left to right'), first && h('p', { class: 'hint' }, 'Finish ', h('strong', {}, name(first)), ' first.'),
      h('ol', { class: 'skills' }, pick.steps.map((s) => h('li', { title: name(s.id) + (s.tier ? ' upgrade ' + s.tier : ' (unlock)') },
        picture((S.names[s.id] || [])[1], name(s.id), 'ability'), h('span', { class: 'sr' }, name(s.id)), h('b', {}, s.tier ? '+' + s.tier : 'new'))))];
  }
  /** A part named after its phase needs no line of its own: the heading above it says the same. */
  const plainPart = (s) => s.role === 'core' && !s.max && ['', s.phase, PHASE[s.phase].toLowerCase()].includes(s.name.trim().toLowerCase());
  const part = (s) => h('div', { class: 'best-part' }, !plainPart(s) && h('p', { class: 'hint' }, s.name || 'Items', s.role !== 'core' && ' (only if you need it)', s.max && ', at most ' + s.max),
    h('ul', { class: 'chips' }, s.items.map((id) => { const it = DATA.items[id]; return h('li', { class: 'chip', title: it.desc }, itemPic(it), h('span', { class: 'chip-text' }, h('span', { class: 'chip-name' }, it.name), price(it.cost))); })));

  /** The text for "Paste Build" in the game: the items in order, the ability an item goes on, and the skill order. */
  function gameCode(x) {
    const S = g.DBH_SKILL_DATA, pick = S && g.DBH_SKILLS && g.DBH_SKILLS.choose(x.build, S);
    return g.DBH_GAMECODE.code(x.build, { name: x.build.name, about: 'Made by Deadlock Build Helper from real matches. Patch of ' + g.DBH_STRONGEST.patch + '.', order: pick ? pick.steps.map((s) => s.id) : [],
      target: (id) => ((g.DBH_IMBUE && g.DBH_IMBUE.choose(x.build, id)) || {}).ability, now: g.DBH_STRONGEST.made });
  }
  let copied = null; // the build whose text was copied last
  async function copy(id, text) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* no access to the clipboard */ }
    copied = { id, ok }; draw();
  }
  /** How to get this build in the shop of the game. */
  function inGame(x) {
    const own = x.kind === 'own', done = copied && copied.id === x.build.id;
    if (own && !g.DBH_GAMECODE) return null;
    return [h('h4', {}, 'Use it in the shop of the game'),
      h('p', {}, own ? 'Copy it, then open Builds (B) in the game as ' + hero(x.heroId).name + ', go to Build Browser and choose Create new Build. At the top, click the first small button after the i: Paste Build. Then choose Save Changes. Only you see it until you publish it.'
        : ['In the game, open Builds (B) as ' + hero(x.heroId).name + ', go to Build Browser, Public, type ', h('strong', {}, String(x.build.id)), ' in the search box and press Enter. Its name is ', h('strong', {}, x.build.name), '.']),
      h('p', { class: 'best-know' }, h('button', { type: 'button', class: 'seg', 'data-k': 'best-copy-' + x.build.id, on: { click: () => copy(x.build.id, own ? gameCode(x) : String(x.build.id)) } }, own ? 'Copy for the game' : 'Copy the number'),
        h('span', { role: 'status' }, done && (copied.ok ? 'Copied.' : 'Could not copy. Try again.')))];
  }

  /** What the last test said about an own build next to the best public one, also when that is not flattering. */
  function tested(x) {
    const { by, sure, id, name } = x.over || {};
    if (!Number.isFinite(by) || !Number.isFinite(sure)) return null;
    const proven = by - sure > 0, says = Math.abs(by) < .05 ? 'did as well as' : 'did ' + points(Math.abs(by)) + (by > 0 ? ' better' : ' worse') + ' than';
    return h('p', { class: 'hint' }, `In the last test it ${says} the best public build, give or take ${sure.toFixed(1)}. `, proven ? null : ['So it is ', h('strong', {}, 'not proven better'), `. You can also try the public one: "${name}", number ${id}.`]);
  }

  function details(x) {
    const name = hero(x.heroId).name, core = around(x), mine = g.DBH_TABS.known()[x.heroId], guide = g.DBH_PLAY && g.DBH_PLAY.guide(x.build, DATA, KNOW), why = x.why.map((id) => whyItem(id, x)).filter(Boolean);
    return h('div', { class: 'best-more', id: 'best-' + x.heroId },
      h('p', { class: 'hint' }, x.kind === 'own' ? `Our own build: put together from items that win in real matches. Nobody has played it as a whole yet, so its win chance is an estimate, from ${num(x.matches)} players of this hero who bought more or fewer of these items.` : 'Public build: made by a player, and the best public one we found.',
        Number.isFinite(x.base) && ` ${name} wins ${x.base.toFixed(1)}% whatever the build.`,
        tags(x, new Set()).easy && ` Players new to ${name} lose ${points(x.easy)} less than players new to other heroes.`),
      x.kind === 'own' && tested(x),
      mine !== 'seen' && h('p', { class: 'hint best-know' }, `The app has not seen you play ${name}. `,
        h('button', { type: 'button', class: 'seg', 'aria-pressed': mine === 'said', 'data-k': 'best-know-' + x.heroId, on: { click: () => { g.DBH_TABS.know(x.heroId, mine !== 'said'); draw(); } } }, 'I know this hero')),
      core && [h('h4', {}, core.short), h('p', {}, core.why)],
      why.length > 0 && [h('h4', {}, 'What makes it strong'), h('ul', { class: 'best-why' }, why)],
      guide && [h('h4', {}, 'How to play it'), h('p', {}, guide.style), h('dl', { class: 'play' }, Object.keys(PHASE).map((p) => h('div', {}, h('dt', {}, PHASE[p]), h('dd', {}, guide[p]))))],
      skills(x.build),
      inGame(x),
      h('h4', {}, 'Items, in the order you buy them'),
      byPhase(x.build).map((p) => h('section', {}, h('h5', {}, PHASE[p.phase]), p.parts.map(part))));
  }

  function row(x, played) {
    const on = opened.has(x.heroId), t = tags(x, played), core = around(x), used = !app.waiting() && app.state().build.id === x.build.id;
    return h('li', { class: used ? 'on' : '' },
      h('div', { class: 'best-row' },
        h('button', { type: 'button', class: 'best-open', 'data-k': 'best-' + x.heroId, 'aria-expanded': on, 'aria-controls': on ? 'best-' + x.heroId : null, on: { click: () => { if (on) opened.delete(x.heroId); else opened.add(x.heroId); draw(); } } },
          h('span', { class: 'best-rank' }, x.rank && [h('span', { class: 'sr' }, 'Number '), x.rank]), heroPic(hero(x.heroId)),
          h('strong', { class: 'best-name' }, hero(x.heroId).name, icon('down')),
          h('span', { class: 'best-win' }, h('span', { class: 'sr' }, ' wins '), h('b', {}, x.win.toFixed(1) + '%'), Number.isFinite(x.sure) && h('span', {}, ' ± ' + x.sure.toFixed(1))),
          h('span', { class: 'best-meta' }, h('span', {}, x.kind === 'own' ? 'Our own build' : 'Public build'), ' ', h('span', {}, x.kind === 'own' ? 'Estimate' : num(x.matches) + ' matches')),
          h('span', { class: 'best-core' }, x.kind !== 'own' && h('span', { class: 'best-title' }, x.build.name), core && h('span', {}, core.short)),
          (t.new || t.easy) && h('span', { class: 'best-tags' }, t.new && h('span', {}, 'Not played here yet'), ' ', t.easy && h('span', { class: 'easy' }, 'Easy to start with'))),
        used ? h('em', {}, 'In use') : h('button', { type: 'button', class: 'btn', 'data-k': 'best-use-' + x.heroId, 'aria-label': 'Use this build for ' + hero(x.heroId).name, on: { click: () => { app.useBuild(x.build); go(); } } }, 'Use this')),
      on && details(x));
  }

  /** What a build for the most kills did in the last test, next to every build it was compared with. */
  function killDetails(x) {
    const K = g.DBH_KILLS, tail = (x.tail || []).map((id) => DATA.items[id] && DATA.items[id].name).filter(Boolean), [by, sure] = x.win || [];
    return h('div', { class: 'best-more', id: 'best-' + x.build.id },
      h('p', { class: 'hint' }, 'Our own build for kills, not for wins. ', Number.isFinite(by) && Number.isFinite(sure) && ['More wins are ', h('strong', {}, 'not proven'), `: next to our strongest build ${points(Math.abs(by))} ${by < 0 ? 'less' : 'more'} chance to win, give or take ${sure}.`]),
      h('h4', {}, 'What the test said'), h('ul', { class: 'best-why' }, x.tested.map((t) => h('li', {}, h('span', { class: 'best-why-text' },
        h('strong', {}, 'Instead of ' + t.name + (t.id ? ' (number ' + t.id + ')' : '')), h('span', {}, `${more(t.kills)} kills, give or take ${t.killsSure}. ${more(t.deaths)} deaths, give or take ${t.deathsSure}.`))))),
      h('p', { class: 'hint' }, `Measured on ${num(K.matches)} matches the computer had not seen, at equal souls. Few players buy the whole build, so this is an estimate from players who bought a part of it.`,
        tail.length > 0 && ` For long matches, not in the test: ${tail.join(', ')}.`),
      skills(x.build), inGame(x),
      h('h4', {}, 'Items, in the order you buy them'), byPhase(x.build).map((p) => h('section', {}, h('h5', {}, PHASE[p.phase]), p.parts.map(part))));
  }
  function killRow(x) {
    const id = x.build.id, on = opened.has(id), top = hardest(x), used = !app.waiting() && app.state().build.id === id;
    return h('li', { class: used ? 'on' : '' },
      h('div', { class: 'best-row' },
        h('button', { type: 'button', class: 'best-open', 'data-k': 'best-' + id, 'aria-expanded': on, 'aria-controls': on ? 'best-' + id : null, on: { click: () => { if (on) opened.delete(id); else opened.add(id); draw(); } } },
          h('span', { class: 'best-rank' }), heroPic(hero(x.heroId)), h('strong', { class: 'best-name' }, hero(x.heroId).name, icon('down')),
          h('span', { class: 'best-win' }, h('b', {}, (top.kills > 0 ? '+' : '') + top.kills + '%'), ' ± ' + top.killsSure),
          h('span', { class: 'best-meta' }, h('span', {}, 'Our own build'), ' ', h('span', {}, 'Estimate')),
          h('span', { class: 'best-core' }, h('span', { class: 'best-title' }, x.style), h('span', {}, 'Kills compared with the build of ' + top.name))),
        used ? h('em', {}, 'In use') : h('button', { type: 'button', class: 'btn', 'data-k': 'best-use-' + id, 'aria-label': `Use the ${x.style} build for ${hero(x.heroId).name}`, on: { click: () => { app.useBuild(x.build); go(); } } }, 'Use this')),
      on && killDetails(x));
  }

  function draw() {
    const played = new Set(Object.keys(g.DBH_TABS.known()).map(Number)), choices = filters(all, played);
    if (deadly.length) choices.push(...(choices.length ? [] : [FILTERS[0]]), ['kills', 'Most kills']);
    if (!choices.some(([key]) => key === filter)) filter = 'all';
    const keep = (list) => list.filter((x) => filter === 'all' || tags(x, played)[filter]), sure = keep(ranked), rest = keep(unsure);
    fill(document.getElementById('page-strongest'), h('h2', { class: 'head page-head' }, 'The ', h('em', {}, 'strongest'), ' builds'),
      h('p', { class: 'hint' }, filter === 'kills' ? 'These builds get you more kills. That is not the same as more wins, so they stand apart.' : about(g.DBH_STRONGEST)),
      choices.length > 0 && h('div', { class: 'best-filter', role: 'group', 'aria-label': 'Show' }, choices.map(([key, text]) =>
        h('button', { type: 'button', class: 'seg', 'aria-pressed': key === filter, 'data-k': 'best-show-' + key, on: { click: () => { filter = key; draw(); } } }, text))),
      filter === 'kills' && h('ul', { class: 'best' }, deadly.map(killRow)),
      sure.length > 0 && h('ol', { class: 'best' }, sure.map((x) => row(x, played))),
      rest.length > 0 && [h('h3', { class: 'head best-unsure' }, 'Not sure yet'), h('p', { class: 'hint' }, 'Too few matches to give these a place in the list.'),
        h('ul', { class: 'best' }, rest.map((x) => row(x, played)))]);
  }

  /** then = what to do after "Use this". */
  g.DBH_STRONGEST_PAGE = { show(then) { go = then; draw(); } };
})(typeof window !== 'undefined' ? window : globalThis);
