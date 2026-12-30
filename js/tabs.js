/* The tabs at the top: your match, a comparison of builds on real results, and the reports of your last matches. */
(function (g) {
  'use strict';
  const STATS = 'https://api.deadlock-api.com/v1/analytics/hero-build-stats', BUILDS = 'https://api.deadlock-api.com/v1/builds';
  const DAYS = 14 /* for a hero without a known patch */, DAY = 86400, LEAST = 200; // matches a build needs
  // Every build starts with this many average matches, so a high number from few matches counts for less. Of the weights tried on
  // 44 heroes (rank on two weeks, check on the next two), 800 did about as well as any and gives builds with many matches the most say.
  const WEIGHT = 800;
  const KEY_KILLS = 'dbh.killtop.v1', RANKED = 20; // heroes in the ranking of all heroes
  const KEEP = 20, KEY = 'dbh.reports.v1', KEY_STATS = 'dbh.buildstats.v3';
  // Top players: matches in which the average rank is Phantom (9) or higher. There are about a hundred times fewer of those, so a build needs fewer.
  const TOP_RANK = 91, TOP_LEAST = 100, KEY_TOP = 'dbh.topstats.v1';
  const SPREAD = 5; // about how far the kills in one match lie from the average, to tell luck from a real difference

  /** Only rows with real numbers: one without would make the average, and with it every score, unknown. */
  const sound = (rows, more = []) => (Array.isArray(rows) ? rows : []).filter((r) => r && ['wins', 'matches', ...more].every((k) => Number.isFinite(r[k]) && r[k] >= 0) && r.matches > 0 && r.wins <= r.matches);

  /** Best builds first. score = the win rate pulled towards the average of the hero, more so with fewer matches. */
  function rank(found, least = LEAST) {
    const rows = sound(found);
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
  /** Most kills first, with the same weight for builds with few matches. score = the average number of kills in a match. */
  function rankKills(found, least = LEAST) {
    const rows = sound(found, ['kills', 'deaths']);
    const all = rows.reduce((n, r) => [n[0] + r.kills, n[1] + r.matches], [0, 0]);
    if (!all[1]) return { average: null, list: [] };
    const average = all[0] / all[1];
    const list = rows.filter((r) => r.matches >= least).map((r) => {
      const kills = r.kills / r.matches, diff = kills - average;
      return { id: r.hero_build_id, matches: r.matches, kills, deaths: r.deaths / r.matches, win: r.wins / r.matches * 100, diff, sure: Math.abs(diff) > 1.96 * SPREAD / Math.sqrt(r.matches), score: average + diff * r.matches / (r.matches + WEIGHT) };
    }).sort((a, b) => b.score - a.score || b.matches - a.matches);
    return { average, list };
  }
  /** The best kill build of every hero, most kills first. rows: { hero id: its rows }. A few per hero, because not every build is public. */
  const killRanking = (rows, each = 3) => Object.entries(rows).map(([id, list]) => ({ heroId: Number(id), top: rankKills(list).list.slice(0, each) })).filter((x) => x.top.length).sort((a, b) => b.top[0].score - a.top[0].score);
  /** From when results of a hero count: the last time the game changed that hero (data/patches.js), or a big update newer than that file. */
  function sinceFor(heroId, patches, updates, now) {
    const own = ((patches || { heroes: {} }).heroes[heroId] || [now - DAYS * DAY])[0];
    const big = Math.max(0, ...(Array.isArray(updates) ? updates : []).map((d) => Date.parse(d) / 1000).filter((x) => x <= now && x > ((patches || {}).made || now)));
    return Math.floor(Math.max(own, big));
  }
  /** The best build that is public. tries: best score first, as { r, x }, where x is the build, null (not public) or { failed }. sure is false when a better one could not be read. */
  function firstPublic(tries) {
    const at = tries.findIndex(({ x }) => x && x.build);
    return { found: at < 0 ? null : tries[at], sure: !tries.slice(0, at < 0 ? tries.length : at).some(({ x }) => x && x.failed) };
  }
  /** Saved results that can be read; anything damaged is left out and fetched again. */
  const usable = (kept) => Object.fromEntries(Object.entries(kept && typeof kept === 'object' ? kept : {}).filter(([, v]) => v && Number.isFinite(v.at) && Array.isArray(v.rows)));
  if (typeof module !== 'undefined') module.exports = { rank, rankKills, killRanking, usable, sinceFor, firstPublic };
  const app = g.DBH_APP, COACH = g.DBH_COACH, MATCH = g.DBH_MATCH;
  if (typeof document === 'undefined' || !app) return;

  const { h, fill, num, hero, heroPic, readOnline } = app.ui, $ = (id) => document.getElementById(id);
  const PAGES = [['match', 'Your match', 'Match'], ['builds', 'Compare builds', 'Builds'], ['top', 'Top players', 'Top'], ['kills', 'Most kills', 'Kills'], ['reports', 'Match reports', 'Reports']]; // the short name is for a narrow window
  let page = 'match', chosen = null, ctrl = null, everyone = false; // everyone: the ranking of all heroes in Most kills
  const load = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked */ } };

  function open(name) {
    page = name;
    fill($('tabs'), PAGES.map(([id, text, short]) => h('button', { type: 'button', class: 'tab', 'aria-pressed': id === page, 'aria-label': text, 'data-k': 'tab-' + id, on: { click: () => open(id) } }, h('span', { class: 'long' }, text), h('span', { class: 'short' }, short))));
    for (const [id] of PAGES) $('page-' + id).hidden = id !== page;
    // The alert line of the desktop app stays in view on every page.
    const coach = $('coach');
    if (page === 'match') $('page-match').querySelector('.col-pick').prepend(coach); else $('page-match').before(coach);
    if (page === 'builds' || page === 'top' || page === 'kills') showBuilds(app.state().build.heroId);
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
  async function results(heroId, signal, pros) {
    const key = pros ? KEY_TOP : KEY_STATS, kept = usable(load(key)), now = Date.now() / 1000, from = since(heroId);
    if (kept[heroId] && now - kept[heroId].at < DAY && kept[heroId].from === from) return kept[heroId].rows;
    const rows = await fetchRows(heroId, from, signal, pros);
    kept[heroId] = { at: now, from, rows };
    save(key, Object.fromEntries(Object.entries(kept).filter(([, v]) => now - v.at < DAY)));
    return rows;
  }
  const fetchRows = async (heroId, from, signal, pros) => {
    const rows = await get(`${STATS}?hero_ids=${heroId}&min_unix_timestamp=${from}&min_matches=30&include_performance=true${pros ? '&min_average_badge=' + TOP_RANK : ''}`, signal);
    if (!Array.isArray(rows)) throw new Error('no list of results'); // so it is asked again, and not kept for a day
    return sound(rows).filter((r) => r.hero_id === heroId).map((r) => ({ hero_build_id: r.hero_build_id, wins: r.wins, matches: r.matches, kills: r.total_kills, deaths: r.total_deaths }));
  };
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
      // The website is busy at times: ask a second time before taking a build with a lower score.
      const ask = async (r) => { const x = await build(heroId, r.id, signal); return { r, x: x && x.failed ? await build(heroId, r.id, signal) : x }; };
      const { found, sure } = firstPublic(await Promise.all(top.map(ask)));
      if (!sure && !found) throw new Error('the website did not answer'); // so the one who asked tries again
      if (!sure) picks.delete(heroId); // good enough for now, and looked up again next time
      return found && { r: found.r, build: found.x.build, since: dayOf(since(heroId)) };
    })();
    picks.set(heroId, work);
    work.then((x) => { if (!x) picks.delete(heroId); }, () => picks.delete(heroId)); // try again next time
    return work;
  }

  const again = (heroId) => h('button', { type: 'button', class: 'btn', 'data-k': 'c-again', on: { click: () => showBuilds(heroId) } }, 'Try again');
  /** The best kill build of every hero, kept for a day. Four heroes at a time, so the website is not flooded. */
  async function allKills(signal, tell) {
    const kept = load(KEY_KILLS), now = Date.now() / 1000;
    if (kept && now - kept.at < DAY && Array.isArray(kept.list)) return kept.list;
    const ids = Object.keys(g.DBH_DATA.heroes).map(Number), rows = {}, stats = usable(load(KEY_STATS));
    let done = 0, failed = 0;
    await Promise.all([0, 1, 2, 3].map(async (n) => {
      for (let i = n; i < ids.length; i += 4) {
        const id = ids[i], from = since(id), k = stats[id];
        try { rows[id] = k && k.from === from && now - k.at < DAY ? k.rows : await fetchRows(id, from, signal); } catch (e) { if (signal.aborted || e.message === 'busy') throw e; failed++; }
        tell(++done, ids.length);
      }
    }));
    const list = killRanking(rows);
    if (!list.length) throw new Error('nothing');
    if (!failed) save(KEY_KILLS, { at: now, list });
    return list;
  }
  async function showEveryone(box, mine) {
    const wait = h('p', {}, 'Looking up real matches of every hero.'); fill(box, wait);
    const list = (await allKills(mine.signal, (n, all) => { wait.textContent = `Looking up real matches: ${n} of ${all} heroes.`; })).slice(0, RANKED);
    // The first public one of each hero.
    const found = await Promise.all(list.map(async (x) => { for (const r of x.top) { const b = await build(x.heroId, r.id, mine.signal); if (b && !b.failed) return { r, b, heroId: x.heroId }; } return null; }));
    if (mine !== ctrl) return;
    const shown = found.filter(Boolean).sort((a, b) => b.r.score - a.r.score);
    if (!shown.length) throw new Error('nothing');
    fill(box, h('ol', { class: 'builds' }, shown.map((x, i) => row(x.r, x.b, true, x.heroId, i + 1))));
  }
  /** The build you use now, or null: without a match the page says there is none yet, and the one of the last match can be picked like any other. */
  const inUse = () => (app.waiting() ? null : app.state().build);
  /** One build in a list. place = its number in the ranking of all heroes, which also shows the hero. */
  function row(r, b, kills, heroId, place) {
    const mine = inUse(), now = !!mine && r.id === mine.id, from = new Date(since(heroId) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    return h('li', { class: now ? 'on' : '' },
      h('div', { class: 'build-win' }, h('strong', { class: !r.sure ? '' : r.diff > 0 ? 'up' : 'down' }, r.score.toFixed(1)), h('span', {}, kills ? 'kill score' : 'score')),
      place && heroPic(hero(heroId)),
      h('div', { class: 'build-text' }, h('strong', {}, (place ? `${place}. ${hero(heroId).name}: ` : '') + (b ? b.build.name : app.state().build.name)), kills && h('span', {}, `${r.kills.toFixed(1)} kills and ${r.deaths.toFixed(1)} deaths a match`), h('span', {}, `Wins ${r.win.toFixed(1)}% of ${num(r.matches)} matches since ${from}` + (kills ? (r.matches < 1000 ? ', not sure yet' : '') : r.sure ? '' : r.matches < 1000 ? ', not sure yet' : ', about average')), b && b.build.original && h('span', {}, b.build.original), b && b.updated && h('span', {}, `Build updated ${dayOf(b.updated)}`)),
      now ? h('em', {}, 'In use') : h('button', { type: 'button', class: 'btn', 'data-k': 'use-' + r.id, on: { click: () => { app.useBuild(b.build); open('match'); } } }, 'Use this'));
  }
  async function showBuilds(heroId) {
    chosen = heroId;
    if (ctrl) ctrl.abort();
    const kills = page === 'kills', pros = page === 'top', all = kills && everyone, key = kills ? 'k-hero' : pros ? 't-hero' : 'c-hero'; // the same list, in another order
    const mine = ctrl = new AbortController(), timer = setTimeout(() => mine.abort(), all ? 90000 : 30000), box = h('div', { class: 'compare', role: 'status' }, h('p', {}, 'Looking up real matches.'));
    const heroes = Object.values(g.DBH_DATA.heroes).sort((a, b) => a.name.localeCompare(b.name));
    const pick = h('select', { id: key, 'data-k': key, on: { change: () => showBuilds(Number(pick.value)) } }, heroes.map((x) => h('option', { value: x.id, selected: x.id === heroId }, x.name)));
    fill($('page-' + page), h('h2', { class: 'head page-head' }, 'Which build ', h('em', {}, kills ? 'kills' : 'wins'), pros ? ' most for top players?' : ' most?'),
      kills && h('div', { class: 'one-or-all' }, [[false, 'One hero'], [true, 'All heroes']].map(([v, text]) => h('button', { type: 'button', class: 'seg', 'aria-pressed': v === everyone, 'data-k': 'who-' + v, on: { click: () => { everyone = v; showBuilds(heroId); } } }, text))),
      !all && h('p', { class: 'changed' }, `${hero(heroId).name} last changed: `, h('strong', {}, dayOf(since(heroId)))),
      h('p', { class: 'hint' }, all ? `The best kill build of each hero, the ${RANKED} highest. Average kills in a match since each hero last changed. With few matches the score is pulled towards the average of that hero. More kills is not more wins: look at the win rate too.`
        : kills ? 'Average kills in a match, only from matches since that day. With few matches the score is pulled towards the average. More kills is not more wins: look at the win rate too. The app keeps advising the build that wins most.'
        : pros ? 'Only matches since that day in which the average rank is Phantom or higher. These are far fewer matches, so the order is less certain than in Compare builds. Strong players also win with things that are harder to play. The app keeps advising the build that wins most for all players.'
        : `Only matches since that day count. Older ones do not, however popular a build was before. A build used by better players looks better too, so small differences mean little. The order uses the score: the win rate, pulled towards the average when a build has few matches.`),
      !all && h('div', { class: 'fields' }, h('label', { for: key }, 'Hero'), pick), box);
    try {
      if (all) { await showEveryone(box, mine); return; }
      const rows = await results(heroId, mine.signal, pros), { average, list } = kills ? rankKills(rows) : rank(rows, pros ? TOP_LEAST : LEAST), yours = inUse(), current = yours && yours.id;
      const top = list.slice(0, 8), used = list.find((r) => r.id === current);
      if (used && !top.includes(used)) top.push(used);
      const answers = await Promise.all(top.map(async (r) => ({ r, b: await build(heroId, r.id, mine.signal) })));
      if (mine !== ctrl) return;
      const missed = answers.filter((x) => x.b && x.b.failed), found = answers.map((x) => (missed.includes(x) ? { r: x.r, b: null } : x));
      if (missed.length && !found.some((x) => x.b)) throw missed[0].b.failed; // not one build came through: say so, with Try again
      const shown = found.filter((x) => x.b || x.r.id === current);
      if (!shown.length) { fill(box, h('p', {}, 'Not enough matches with a public build for this hero.')); return; }
      fill(box, h('p', {}, (kills ? `${hero(heroId).name} gets ${average.toFixed(1)} kills a match and wins ${rank(rows).average.toFixed(1)}% on average. ` : `${hero(heroId).name} wins ${average.toFixed(1)}% on average${pros ? ' in these matches' : ''}. `) + (!yours || heroId !== yours.heroId ? '' : used ? `Your build is number ${list.indexOf(used) + 1} of ${list.length}.` : 'Your build has too few matches to compare.')),
        h('ol', { class: 'builds' }, shown.map(({ r, b }) => row(r, b, kills, heroId))),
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
  for (const old of ['dbh.buildstats.v1', 'dbh.buildstats.v2']) try { localStorage.removeItem(old); } catch { /* storage blocked */ } // results kept by older versions
  open('match');
  app.redraw();
})(typeof window !== 'undefined' ? window : globalThis);
