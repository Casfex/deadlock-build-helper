/* The tab "Most kills" (data/kills.js): for every hero the build that kills most, tested against what most players of that hero buy. More kills is not the same as more wins, and the tab says so.
   Without the data file there is no tab. js/tabs.js puts it on the page. */
(function (g) {
  'use strict';
  /** The builds for the most kills that can be loaded; one hero can have more than one. */
  function killers(data, clean, heroes) {
    const list = data && Array.isArray(data.list) ? data.list : [];
    return list.flatMap((x) => {
      const build = x && Object.hasOwn(heroes, x.heroId) && Array.isArray(x.tested) && x.tested.length > 0 && clean(x.build);
      return build && build.heroId === x.heroId ? [{ ...x, build }] : [];
    });
  }
  /** Does it lose more than the usual build, whatever the margin? And does it surely kill more? */
  const loses = (x) => Array.isArray(x.win) && x.win[0] < -x.win[1], deadlier = (x) => x.tested[0].kills > x.tested[0].killsSure;
  const more = (n) => (n ? Math.abs(n) + '% ' + (n < 0 ? 'fewer' : 'more') : 'As many');
  /** Everything the build buys, per phase and in its own order. */
  const byPhase = (build) => ['early', 'mid', 'late'].map((phase) => ({ phase, parts: build.sections.filter((s) => s.phase === phase) })).filter((p) => p.parts.length);

  if (typeof module !== 'undefined') module.exports = { killers, loses, deadlier, more, byPhase };
  const app = g.DBH_APP, DATA = g.DBH_DATA;
  if (typeof document === 'undefined' || !app) return;

  const { h, fill, num, hero, heroPic, itemPic, picture, price, icon, cleanBuild, gameText, toClipboard } = app.ui, PHASE = { early: 'Early game', mid: 'Mid game', late: 'Late game' };
  const deadly = killers(g.DBH_KILLS, cleanBuild, DATA.heroes), opened = new Set();
  if (!deadly.length) return;
  let go = () => {};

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

  let copied = null; // the build whose text was copied last
  async function copy(id, text) {
    const ok = !!text && await toClipboard(text);
    copied = { id, ok }; drawKills();
  }
  /** How to get this build in the shop of the game. */
  function inGame(x) {
    const done = copied && copied.id === x.build.id;
    if (!g.DBH_GAMECODE) return null;
    return [h('h4', {}, 'Use it in the shop of the game'),
      h('p', {}, 'Copy it, then open Builds (B) in the game as ' + hero(x.heroId).name + ', go to Build Browser and choose Create new Build. At the top, click the first small button after the i: Paste Build. Then choose Save Changes. Only you see it until you publish it.'),
      h('p', { class: 'best-know' }, h('button', { type: 'button', class: 'seg', 'data-k': 'best-copy-' + x.build.id, on: { click: () => copy(x.build.id, gameText(x.build)) } }, 'Copy for the game'),
        h('span', { role: 'status' }, done && (copied.ok ? 'Copied.' : 'Could not copy. Try again.')))];
  }

  const signed = (n) => (n > 0 ? '+' : '') + n, sureKills = deadly.filter((x) => deadlier(x) && !loses(x)), otherKills = deadly.filter((x) => !sureKills.includes(x));
  function killDetails(x) {
    const K = g.DBH_KILLS, name = hero(x.heroId).name, tail = (x.tail || []).map((id) => DATA.items[id] && DATA.items[id].name).filter(Boolean), [by, sure] = x.win || [];
    return h('div', { class: 'best-more', id: 'kills-' + x.build.id },
      h('p', { class: 'hint' }, `Our own build for kills, for playing with ${x.style === 'Gun' ? 'the gun' : x.style === 'Abilities' ? 'abilities' : x.style}. ${x.plays} of 100 ${name} players play this way. The usual number of kills is ${x.usual} per 10 minutes.`),
      Number.isFinite(by) && Number.isFinite(sure) && h('p', { class: 'hint' }, loses(x) ? ['It ', h('strong', {}, 'wins less'), ' than what most players buy: '] : by > sure ? ['It also ', h('strong', {}, 'wins more'), ' than what most players buy: '] : ['More wins are ', h('strong', {}, 'not proven'), '. Next to what most players buy: '],
        (by ? `${Math.abs(by)} ${Math.abs(by) === 1 ? 'point' : 'points'} ${by < 0 ? 'less' : 'more'} chance to win` : 'the same chance to win') + `, give or take ${sure}.`),
      h('h4', {}, 'What the test said'), h('ul', { class: 'best-why' }, x.tested.map((t) => h('li', {}, h('span', { class: 'best-why-text' },
        h('strong', {}, 'Instead of ' + t.name), h('span', {}, `${more(t.kills)} kills, give or take ${t.killsSure}. ${more(t.damage)} damage, give or take ${t.damageSure}. ${more(t.souls)} souls, give or take ${t.soulsSure}. ${more(t.deaths)} deaths, give or take ${t.deathsSure}.`))))),
      h('p', { class: 'hint' }, `Measured on ${num(K.matches)} matches the computer had not seen, at equal souls. Few players buy the whole build, so this is an estimate from players who bought a part of it.`,
        tail.length > 0 && ` For long matches, not in the test: ${tail.join(', ')}.`),
      skills(x.build), inGame(x),
      h('h4', {}, 'Items, in the order you buy them'), byPhase(x.build).map((p) => h('section', {}, h('h5', {}, PHASE[p.phase]), p.parts.map(part))));
  }
  function killRow(x, i, list) {
    const id = x.build.id, on = opened.has(id), t = x.tested[0], used = !app.waiting() && app.state().build.id === id, ranked = list === sureKills;
    return h('li', { class: used ? 'on' : '' },
      h('div', { class: 'best-row' },
        h('button', { type: 'button', class: 'best-open', 'data-k': 'kills-' + id, 'aria-expanded': on, 'aria-controls': on ? 'kills-' + id : null, on: { click: () => { if (on) opened.delete(id); else opened.add(id); drawKills(); } } },
          h('span', { class: 'best-rank' }, ranked && [h('span', { class: 'sr' }, 'Number '), i + 1]), heroPic(hero(x.heroId)), h('strong', { class: 'best-name' }, hero(x.heroId).name, icon('down')),
          h('span', { class: 'best-win' }, h('b', {}, signed(t.kills) + '%'), ' ± ' + t.killsSure + ' kills'),
          h('span', { class: 'best-meta' }, ['damage', 'souls', 'deaths'].map((key) => [h('span', {}, `${signed(t[key])}% ${key}`), ' '])),
          h('span', { class: 'best-core' }, h('span', { class: 'best-title' }, x.style)),
          loses(x) && h('span', { class: 'best-tags' }, h('span', { class: 'warn' }, 'Wins less'))),
        used ? h('em', {}, 'In use') : h('button', { type: 'button', class: 'btn', 'data-k': 'kills-use-' + id, 'aria-label': `Use the ${x.style} build for ${hero(x.heroId).name}`, on: { click: () => { app.useBuild(x.build); go(); } } }, 'Use this')),
      on && killDetails(x));
  }
  function drawKills() {
    fill(document.getElementById('page-kills'), h('h2', { class: 'head page-head' }, 'The ', h('em', {}, 'most kills')),
      h('p', { class: 'hint' }, `For every hero the build that gets the most kills. The numbers compare it with what most players of that hero buy. Dear items come later, when real players buy them. Tested on ${num(g.DBH_KILLS.matches)} matches.`),
      h('ol', { class: 'best' }, sureKills.map(killRow)),
      otherKills.length > 0 && [h('h3', { class: 'head best-unsure' }, 'Think twice'), h('p', { class: 'hint' }, 'More kills are not proven here, or the build wins less.'), h('ul', { class: 'best' }, otherKills.map(killRow))]);
  }
  g.DBH_KILLS_PAGE = { show(then) { go = then; drawKills(); } };
})(typeof window !== 'undefined' ? window : globalThis);
