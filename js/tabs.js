/* The tabs at the top: your match, a comparison of builds on real results, and the reports of your last matches. */
(function (g) {
  'use strict';
  const STATS = 'https://api.deadlock-api.com/v1/analytics/hero-build-stats', BUILDS = 'https://api.deadlock-api.com/v1/builds';
  const DAYS = 14 /* for a hero without a known patch */, DAY = 86400, LEAST = 200; // matches a build needs
  // Every build starts with this many average matches, so a high number from few matches counts for less. Of the weights tried on
  // 44 heroes (rank on two weeks, check on the next two), 800 did about as well as any and gives builds with many matches the most say.
  const WEIGHT = 800;
  const KEEP = 20, KEY = 'dbh.reports.v1', KEY_STATS = 'dbh.buildstats.v2';

  /** Best builds first. score = the win rate pulled towards the average of the hero, more so with fewer matches. */
  function rank(rows, least = LEAST) {
    const all = rows.reduce((n, r) => [n[0] + r.wins, n[1] + r.matches], [0, 0]);
    if (!all[1]) return { average: null, list: [] };
    const average = all[0] / all[1];
    const list = rows.filter((r) => r.matches >= least).map((r) => {
      const win = r.wins / r.matches, error = Math.sqrt(win * (1 - win) / r.matches);
      const diff = win - average;
      return { id: r.hero_build_id, matches: r.matches, win: win * 100, diff: diff * 100, sure: Math.abs(diff) > 1.96 * error, score: (average + diff * r.matches / (r.matches + WEIGHT)) * 100 };
    }).sort((a, b) => b.score - a.score || b.matches - a.matches);
    return { average: average * 100, list };
  }
  /** From when results of a hero count: the last time the game changed that hero (data/patches.js), or a big update newer than that file. */
  function sinceFor(heroId, patches, updates, now) {
    const own = ((patches || { heroes: {} }).heroes[heroId] || [now - DAYS * DAY])[0];
    const big = Math.max(0, ...(updates || []).map((d) => Date.parse(d) / 1000).filter((x) => x <= now && x > ((patches || {}).made || now)));
    return Math.floor(Math.max(own, big));
  }
  /** Saved results that can be read; anything damaged is left out and fetched again. */
  const usable = (kept) => Object.fromEntries(Object.entries(kept && typeof kept === 'object' ? kept : {}).filter(([, v]) => v && Number.isFinite(v.at) && Array.isArray(v.rows)));
  if (typeof module !== 'undefined') module.exports = { rank, usable, sinceFor };
  const app = g.DBH_APP, COACH = g.DBH_COACH, MATCH = g.DBH_MATCH;
  if (typeof document === 'undefined' || !app) return;

  const { h, fill, num, hero, heroPic, readOnline } = app.ui, $ = (id) => document.getElementById(id);
  const PAGES = [['match', 'Your match'], ['builds', 'Compare builds'], ['reports', 'Match reports']];
  let page = 'match', chosen = null, ctrl = null;
  const load = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked */ } };

  function open(name) {
    page = name;
    fill($('tabs'), PAGES.map(([id, text]) => h('button', { type: 'button', class: 'tab', 'aria-pressed': id === page, 'data-k': 'tab-' + id, on: { click: () => open(id) } }, text)));
    for (const [id] of PAGES) $('page-' + id).hidden = id !== page;
    // The alert line of the desktop app stays in view on every page.
    const coach = $('coach');
    if (page === 'match') $('page-match').querySelector('.col-pick').prepend(coach); else $('page-match').before(coach);
    if (page === 'builds') showBuilds(app.state().build.heroId);
    if (page === 'reports') showReports();
  }

  /* ---------- compare builds ---------- */
  async function get(url, signal) {
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error(r.status === 429 ? 'busy' : 'HTTP ' + r.status);
    return r.json();
  }
  const since = (heroId) => sinceFor(heroId, g.DBH_PATCHES, (load('dbh.fresh.v1') || {}).updates, Date.now() / 1000);
  const dayOf = (time) => new Date(time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  /** Results per hero since the game last changed that hero, kept for a day. */
  async function results(heroId, signal) {
    const kept = usable(load(KEY_STATS)), now = Date.now() / 1000, from = since(heroId);
    if (kept[heroId] && now - kept[heroId].at < DAY && kept[heroId].from === from) return kept[heroId].rows;
    const rows = (await get(`${STATS}?hero_ids=${heroId}&min_unix_timestamp=${from}&min_matches=30`, signal)).filter((r) => r.hero_id === heroId)
      .map(({ hero_build_id, wins, matches }) => ({ hero_build_id, wins, matches }));
    kept[heroId] = { at: now, from, rows };
    save(KEY_STATS, Object.fromEntries(Object.entries(kept).filter(([, v]) => now - v.at < DAY)));
    return rows;
  }
  /** The build, null when it is not public, or { failed } when the website did not answer. */
  async function build(heroId, id, signal) {
    let list;
    try { list = await get(`${BUILDS}?build_id=${id}&only_latest=true`, signal); } catch (failed) { return { failed }; }
    const found = list.map(readOnline).find((x) => x && x.build.id === id && x.build.heroId === heroId), raw = list.map((x) => x.hero_build).find((x) => x && x.hero_build_id === id);
    return found ? { ...found, updated: (raw && raw.last_updated_timestamp) || null } : null;
  }

  const picks = new Map(); // hero -> the promise of the best build, for as long as the app is open
  /** { build, r, since }: the public build with the best score, or null when the website has none. */
  function best(heroId) {
    if (picks.has(heroId)) return picks.get(heroId);
    const work = (async () => {
      const signal = AbortSignal.timeout(15000), top = rank(await results(heroId, signal)).list.slice(0, 6);
      const found = (await Promise.all(top.map(async (r) => ({ r, build: ((await build(heroId, r.id, signal)) || {}).build })))).filter((x) => x.build);
      return found.length ? { ...found[0], since: dayOf(since(heroId)) } : null;
    })();
    picks.set(heroId, work);
    work.then((x) => { if (!x) picks.delete(heroId); }, () => picks.delete(heroId)); // try again next time
    return work;
  }

  const again = (heroId) => h('button', { type: 'button', class: 'btn', 'data-k': 'c-again', on: { click: () => showBuilds(heroId) } }, 'Try again');
  async function showBuilds(heroId) {
    chosen = heroId;
    if (ctrl) ctrl.abort();
    const mine = ctrl = new AbortController(), timer = setTimeout(() => mine.abort(), 30000), box = h('div', { class: 'compare', role: 'status' }, h('p', {}, 'Looking up real matches.'));
    const heroes = Object.values(g.DBH_DATA.heroes).sort((a, b) => a.name.localeCompare(b.name));
    const pick = h('select', { id: 'c-hero', 'data-k': 'c-hero', on: { change: () => showBuilds(Number(pick.value)) } }, heroes.map((x) => h('option', { value: x.id, selected: x.id === heroId }, x.name)));
    fill($('page-builds'), h('h2', { class: 'head page-head' }, 'Which build ', h('em', {}, 'wins'), ' most?'),
      h('p', { class: 'changed' }, `${hero(heroId).name} last changed: `, h('strong', {}, dayOf(since(heroId)))),
      h('p', { class: 'hint' }, `Only matches since that day count. Older ones do not, however popular a build was before. A build used by better players looks better too, so small differences mean little. The order uses the score: the win rate, pulled towards the average when a build has few matches.`),
      h('div', { class: 'fields' }, h('label', { for: 'c-hero' }, 'Hero'), pick), box);
    try {
      const { average, list } = rank(await results(heroId, mine.signal)), current = app.state().build.id;
      const from = new Date(since(heroId) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
      const top = list.slice(0, 8), used = list.find((r) => r.id === current);
      if (used && !top.includes(used)) top.push(used);
      const answers = await Promise.all(top.map(async (r) => ({ r, b: await build(heroId, r.id, mine.signal) })));
      if (mine !== ctrl) return;
      const missed = answers.filter((x) => x.b && x.b.failed), found = answers.map((x) => (missed.includes(x) ? { r: x.r, b: null } : x));
      if (missed.length && !found.some((x) => x.b)) throw missed[0].b.failed; // not one build came through: say so, with Try again
      const shown = found.filter((x) => x.b || x.r.id === current);
      if (!shown.length) { fill(box, h('p', {}, 'Not enough matches with a public build for this hero.')); return; }
      fill(box, h('p', {}, `${hero(heroId).name} wins ${average.toFixed(1)}% on average. ` + (heroId !== app.state().build.heroId ? '' : used ? `Your build is number ${list.indexOf(used) + 1} of ${list.length}.` : 'Your build has too few matches to compare.')),
        h('ol', { class: 'builds' }, shown.map(({ r, b }) => h('li', { class: r.id === current ? 'on' : '' },
          h('div', { class: 'build-win' }, h('strong', { class: !r.sure ? '' : r.diff > 0 ? 'up' : 'down' }, r.score.toFixed(1)), h('span', {}, 'score')),
          h('div', { class: 'build-text' }, h('strong', {}, b ? b.build.name : app.state().build.name), h('span', {}, `Wins ${r.win.toFixed(1)}% of ${num(r.matches)} matches since ${from}` + (r.sure ? '' : r.matches < 1000 ? ', not sure yet' : ', about average')), b && b.build.original && h('span', {}, b.build.original), b && b.updated && h('span', {}, `Build updated ${dayOf(b.updated)}`)),
          r.id === current ? h('em', {}, 'In use') : h('button', { type: 'button', class: 'btn', 'data-k': 'use-' + r.id, on: { click: () => { app.useBuild(b.build); open('match'); } } }, 'Use this')))),
        missed.length > 0 && [h('p', {}, `${missed.length} of ${top.length} builds could not be loaded.`), again(heroId)]);
    } catch (e) {
      if (mine !== ctrl) return;
      fill(box, h('p', {}, e.message === 'busy' ? 'The match website is busy. Try again in a while.' : 'Could not reach the match website. Check your internet.'),
        again(heroId));
    } finally { clearTimeout(timer); }
  }

  /* ---------- match reports ---------- */
  const reports = () => (Array.isArray(load(KEY)) ? load(KEY) : []).filter((r) => r && Array.isArray(r.deaths) && g.DBH_DATA.heroes[r.heroId]);
  let last = '';
  /** The newest version of the report of this match. */
  function keep(r) {
    const text = JSON.stringify(r);
    if (text === last) return;
    last = text;
    save(KEY, [r].concat(reports().filter((x) => x.id !== r.id)).sort((a, b) => b.id - a.id).slice(0, KEEP));
    if (page === 'reports') showReports();
  }
  function showReports() {
    const list = reports(), learned = MATCH.progress(list, g.DBH_PACE);
    fill($('page-reports'), h('h2', { class: 'head page-head' }, 'Your last ', h('em', {}, 'matches')),
      learned && h('p', { class: 'hint' }, learned.text),
      list.length ? list.map((r, i) => h('article', { class: 'report' },
        h('header', {}, heroPic(hero(r.heroId)), h('div', {}, h('h3', {}, hero(r.heroId).name), h('p', {}, new Date(r.id * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ', ' + r.minutes + ' minutes watched, ' + r.buys + ' items bought'))),
        h('dl', {}, MATCH.join(r, g.DBH_PACE, hero(r.heroId).name, COACH.lines(r, list.slice(i + 1))).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))))
        : h('p', { class: 'hint' }, 'After your next match a short report appears here. It needs the desktop app with watching turned on.'));
  }

  /** The habit to work on in this match, or ''. */
  const goal = () => (COACH.goal(reports()) || { text: '' }).text;

  /** The tip for this match, from the matches before it. */
  const plan = (start) => MATCH.plan(reports().filter((r) => !start || r.id < start), g.DBH_PACE);

  g.DBH_TABS = { open, keep, goal, plan, best, reports, page: () => page };
  open('match');
  app.redraw();
})(typeof window !== 'undefined' ? window : globalThis);
