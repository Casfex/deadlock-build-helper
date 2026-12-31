// Advice rules for the Deadlock Build Helper. Pure functions: no DOM, no clock, no randomness, inputs are never changed.
//
// State has these fields on top of the contract in BRIEF.md:
//   history: [{ itemId, consumed: [itemId], skipped: bool }]   one entry per buy, oldest first; undoBuy removes it
//   advice: { id, at, seen }   what is advised now, how many buys there were when that started, and how many at the last look
//   later: [{ id, phase }]   advice you passed by: not first again in that phase (see letGo)
//   sec: the second of the match, when it is known (js/plan.js): then a section with a deadline closes in time
// The history tells undoBuy which components to give back and whether the item was skipped before, and tells recommend
// whether the last buys were counters. Saved states without it still work: undo then only removes the item, and
// the order of the owned items counts as the order of buying.
(function (g) {
  'use strict';

  const WORDS = g.DBH_WORDS || (typeof require === 'function' ? require('./words.js') : null);
  const PHASES = ['early', 'mid', 'late'];
  const MID_AT = 6400;
  const LATE_AT = 19200;
  const MAX_ENEMIES = 6;
  const MAX_ALTERNATIVES = 3;
  // 9 slots plus 3 flex slots that open during the match. The asset API does not list this; in 20 real matches of
  // 40+ minutes (December 2026) players filled up to 12 slots and stopped there.
  const MAX_SLOTS = 12;
  // Items you press a key for: the game lets you own four. knowledge.maxActive raises it during an event (data/broker.js).
  // Checked in 150 normal matches: nobody ever held more.
  const MAX_ACTIVE = 4;
  /** How many active items you may own now. */
  const activeLimit = (knowledge) => (Number.isInteger(knowledge && knowledge.maxActive) && knowledge.maxActive >= 1 ? knowledge.maxActive : MAX_ACTIVE);
  const MAX_COUNTERS_IN_A_ROW = 2;
  const LATE_COST = 3200; // cheapest item worth buying as a late upgrade
  const MISSED = 1; // points of win chance from which a part of a later item may be sold too: real players do better without it
  // Saving for a 6,400 item only pays off from about 12,000 souls spent (103,000 real matches: +1.6 points of win chance from
  // there, nothing before). Until then a counter that costs more than this waits, and the build goes on.
  const DEAR_FROM = 12000, EARLY_COUNTER = 3200;
  const MIN_GAIN = 1600; // how much more expensive a swap has to be
  const MAX_REASON = 110;
  const THREATS = ['gun', 'spirit', 'healing', 'cc', 'burst', 'mobile', 'tank'];

  // Threat points per enemy, by fed level. Six normal lane opponents give 6 * 0.15 * 1.5 = 1.35, just under TRIGGER.
  // A strong 'mixed' hero gives 1.5 to gun and to spirit, just enough for both.
  const FED_POINTS = [0.15, 3, 6];
  const TRAIT_FACTOR = 0.8; // a trait weighs a little less than the main damage type
  const LANE_FACTOR = 1.5;
  const LANE_GATE = 0; // while laning, a counter to a strong lane opponent goes first unless the next build item does better
  const LANE_WEIGHT = 2; // and what an item does against that opponent counts this many times
  const PROBLEM_POINTS = 10;
  const TRIGGER = 1.5;
  const GATE = 1; // points a counter has to be better than the next item of the build, to go first
  const EARLY = 1.5; // the same for an optional item when no enemy is strong yet
  const LEFT = 0.5; // points better than the next item before an item goes first that you passed by in an earlier part of the build
  const LEFT_COST = 1600; // cheaper ones are not worth going back for
  const SPENT = [7000, 15000]; // souls spent after about 12 and 20 minutes: items do better or worse at each stage of a match
  const FOE = 4; // how many times the enemy team counts when choosing a counter. For winning 1 to 4 make next to no difference (README), but with 4 the counters differ more from match to match
  const SUITS = 0.5; // points better than usual against this enemy team before an optional item is called a counter
  const HARM = 0.1; // points of win chance that one percent more damage counts for: you play for kills
  // An item for defence goes before the build only while enough of your items are gun or spirit: this many percent points under players who do a lot of damage
  // (data/pace.js), and further when it answers what keeps killing you. 25 to 40 points under them costs 10% damage and 13% kills, more costs 23% and 28% (sim/pace/share.mjs).
  const UNDER = 15, UNDER_HARD = 30, AIM_FROM = 3000, AIM_TO = 25000; // souls in items between which it counts
  const HELPS = 0; // points of win chance (data/evidence.js) a counter from the build needs
  const HELPS_OUTSIDE = 0.5; // and one that is not in the build
  const BETTER = 1; // points one from outside has to be better than the best answer in the build
  const MAX_OUTSIDE = 2; // it stays your build
  // The phase follows the souls you spent, but most early builds cost about twice as much as where the middle part starts. So the early core is finished first, up to this many souls.
  const FINISH = 19200;
  const FAIR = 0.25; // points of win chance an early leftover needs for that. Finishing all of them did 0.1 points per item worse in 3,559 real matches, with this it makes no difference
  const DEFEND = ['gun', 'spirit', 'healing', 'cc', 'burst']; // only to stay alive, not to change how you do damage
  const EARLIER = ['spirit']; // damage you die to that is worth an answer from the late part of the build in the mid game
  const PATIENCE = 3; // this many other buys, together at least as dear, and the player clearly does not want the advised item now
  const AT_ONCE = 2; // more new items than this in one look: you had them already, for example when the app starts during a match
  const VERY_FED = 4.75; // enemy points from which a second, higher tier counter is worth it

  // ---------- reading input safely ----------

  const list = (v) => (Array.isArray(v) ? v : []);
  const ids = (v) => list(v).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const itemsOf = (data) => (data && data.items) || {};
  const itemOf = (data, id) => (has(itemsOf(data), id) ? itemsOf(data)[id] : null);
  // Tier 5 items have a placeholder price and cannot be bought normally: never advise or count them.
  const usable = (item) => !!item && !(item.tier >= 5) && Number.isFinite(item.cost);
  const componentsOf = (data, id) => ids((itemOf(data, id) || {}).components);

  function sectionsOf(build) {
    return list(build && build.sections).filter((s) => s && typeof s === 'object').map((s) => ({
      name: typeof s.name === 'string' && s.name.trim() ? s.name : 'this build',
      note: typeof s.note === 'string' ? s.note : '',
      phase: PHASES.includes(s.phase) ? s.phase : 'mid',
      role: ['core', 'counter', 'situational'].includes(s.role) ? s.role : 'core',
      max: Number.isInteger(s.max) && s.max > 0 ? s.max : null,
      min: Number.isInteger(s.min) && s.min > 0 ? s.min : 0,
      until: Number.isInteger(s.until) && s.until > 0 ? s.until : null,
      ordered: s.ordered === true,
      extra: s.extra === true,
      items: ids(s.items),
    }));
  }

  function enemiesOf(state) {
    return list(state && state.enemies)
      .filter((e) => e && typeof e === 'object' && e.heroId != null)
      .slice(0, MAX_ENEMIES)
      .map((e) => ({ heroId: e.heroId, fed: Math.min(2, Math.max(0, Math.round(Number(e.fed)) || 0)), lane: !!e.lane }));
  }

  const historyOf = (state) => list(state && state.history)
    .filter((h) => h && Number.isInteger(h.itemId))
    .map((h) => ({ itemId: h.itemId, consumed: ids(h.consumed), skipped: h.skipped === true }));

  // A complete copy of the state. Unknown extra fields and empty enemy slots of the page are kept.
  function copyState(state) {
    const s = state && typeof state === 'object' ? state : {};
    return {
      ...s,
      build: s.build || null,
      enemies: list(s.enemies).map((e) => (e && typeof e === 'object' ? { ...e } : e)),
      problems: { ...(s.problems || {}) },
      owned: ids(s.owned),
      sold: ids(s.sold),
      skipped: ids(s.skipped),
      phase: PHASES.includes(s.phase) ? s.phase : 'auto',
      history: historyOf(s),
      later: list(s.later).filter((x) => x && Number.isInteger(x.id) && PHASES.includes(x.phase)).map((x) => ({ id: x.id, phase: x.phase })),
    };
  }

  const newState = (build) => copyState({ build });

  // ---------- items and money ----------

  // The item itself plus everything it is built from.
  function treeOf(data, id, seen = new Set()) {
    if (seen.has(id)) return seen;
    seen.add(id);
    componentsOf(data, id).forEach((c) => treeOf(data, c, seen));
    return seen;
  }

  // Owned components that buying this item uses up. Each owned copy is used once.
  function consumedBy(data, id, owned) {
    const left = ids(owned);
    const used = [];
    const visit = (item, path) => componentsOf(data, item).forEach((c) => {
      if (path.includes(c)) return;
      const at = left.indexOf(c);
      if (at >= 0) used.push(left.splice(at, 1)[0]);
      else visit(c, [...path, c]);
    });
    visit(id, [id]);
    return used;
  }

  const costOf = (data, id) => (usable(itemOf(data, id)) ? itemOf(data, id).cost : 0);
  const total = (data, itemIds) => itemIds.reduce((sum, id) => sum + costOf(data, id), 0);
  const payFor = (data, id, owned) => Math.max(0, costOf(data, id) - total(data, consumedBy(data, id, owned)));

  function phaseOf(state, data) {
    if (state && PHASES.includes(state.phase)) return state.phase;
    const bought = total(data, [...ids(state && state.owned), ...ids(state && state.sold)]);
    return bought < MID_AT ? 'early' : bought < LATE_AT ? 'mid' : 'late';
  }

  function buy(state, itemId, data) {
    const s = copyState(state);
    const id = Number(itemId);
    if (!itemOf(data, id) || s.owned.includes(id)) return s;
    const consumed = consumedBy(data, id, s.owned);
    consumed.forEach((c) => s.owned.splice(s.owned.indexOf(c), 1));
    s.owned.push(id);
    s.history.push({ itemId: id, consumed, skipped: s.skipped.includes(id) });
    s.skipped = s.skipped.filter((x) => x !== id);
    return s;
  }

  function undoBuy(state, itemId) {
    const s = copyState(state);
    const id = Number(itemId);
    const at = s.owned.lastIndexOf(id);
    if (at < 0) return s;
    const entry = s.history.map((h) => h.itemId).lastIndexOf(id);
    const { consumed, skipped } = entry < 0 ? { consumed: [], skipped: false } : s.history.splice(entry, 1)[0];
    s.owned.splice(at, 1);
    s.owned.splice(at, 0, ...consumed.filter((c) => !s.owned.includes(c))); // one may have been bought again since
    if (skipped && !s.skipped.includes(id)) s.skipped.push(id);
    return s;
  }

  function sell(state, itemId) {
    const s = copyState(state);
    const at = s.owned.lastIndexOf(Number(itemId));
    if (at >= 0) s.sold.push(s.owned.splice(at, 1)[0]);
    return s;
  }

  function skip(state, itemId) {
    const s = copyState(state);
    const id = Number(itemId);
    if (Number.isInteger(id) && id > 0 && !s.skipped.includes(id) && !s.owned.includes(id)) s.skipped.push(id);
    return s;
  }

  // ---------- threats ----------

  // How strongly a hero carries a threat: 0 to 1.
  function heroShare(knowledge, heroId, key) {
    const heroes = (knowledge && knowledge.heroes) || {};
    const hero = has(heroes, heroId) ? heroes[heroId] : null;
    if (!hero) return 0;
    if (key === 'gun' || key === 'spirit') return hero.damage === key ? 1 : hero.damage === 'mixed' ? 0.5 : 0;
    return list(hero.traits).includes(key) ? TRAIT_FACTOR : 0;
  }

  // Per threat: points from enemies, whether the button is pressed, and which strong enemies cause it.
  function readThreats(state, knowledge, early) {
    const enemies = enemiesOf(state);
    const problems = (state && state.problems) || {};
    const out = {};
    THREATS.forEach((key) => {
      const sources = enemies
        .map((e) => ({
          ...e,
          points: FED_POINTS[e.fed] * (e.lane && early ? LANE_FACTOR : 1) * heroShare(knowledge, e.heroId, key),
        }))
        .filter((e) => e.points > 0)
        .sort((a, b) => b.points - a.points);
      const enemyPoints = sources.reduce((sum, e) => sum + e.points, 0);
      const problem = has(problems, key) && problems[key] === true;
      const score = Math.round((enemyPoints + (problem ? PROBLEM_POINTS : 0)) * 100) / 100;
      out[key] = { key, score, enemyPoints, problem, strong: sources.filter((e) => e.fed > 0), triggered: score >= TRIGGER };
      out[key].laned = early && sources.some((e) => e.lane && e.fed > 0);
      out[key].wantsSecond = problem || enemyPoints >= VERY_FED;
    });
    return out;
  }

  // Pass data (optional third argument) so the lane bonus follows the automatic phase.
  // Without data an automatic phase counts as early.
  function threatScores(state, knowledge, data) {
    const phase = data ? phaseOf(state, data) : (state && state.phase) || 'auto';
    const threats = readThreats(state, knowledge, phase === 'early' || phase === 'auto');
    return Object.fromEntries(THREATS.map((k) => [k, threats[k].score]));
  }

  // ---------- build notes ----------

  // Finds an item in free text by full name, or by a word that only one item of the section has.
  function mentions(text, itemIds, data) {
    const low = text.toLowerCase();
    const words = (id) => String(itemOf(data, id).name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    const found = [];
    itemIds.forEach((id) => {
      const unique = words(id).filter((w) => !itemIds.some((o) => o !== id && words(o).includes(w)));
      for (const term of [String(itemOf(data, id).name).toLowerCase(), ...unique]) {
        const at = low.search(new RegExp(`\\b${term.replace(/[^a-z0-9 ]/g, '.')}\\b`));
        if (at >= 0) { found.push({ id, at }); break; }
      }
    });
    return found.sort((a, b) => a.at - b.at).map((f) => f.id);
  }

  // "X is the default, then Y" -> [X, Y]
  function defaultsIn(note, itemIds, data) {
    for (const clause of note.split(/[.;|\n]/)) {
      const at = clause.search(/\bdefault\b/i);
      if (at < 0) continue;
      const after = clause.slice(at);
      const first = mentions(clause.slice(0, at), itemIds, data).pop() || mentions(after, itemIds, data)[0];
      if (!first) continue;
      const then = after.match(/\bthen\b(.*)/i);
      const second = then ? mentions(then[1], itemIds, data).find((id) => id !== first) : null;
      return second ? [first, second] : [first];
    }
    return [];
  }

  // ---------- reasons ----------

  const short = (text, n) => {
    const chars = Array.from(String(text));
    return chars.length <= n ? chars.join('') : `${chars.slice(0, n - 3).join('').trimEnd()}...`;
  };
  const fit = (...options) => options.find((o) => o.length <= MAX_REASON) || short(options[options.length - 1], MAX_REASON);
  const quote = (section) => `"${short(section.name, 28)}"`;
  const lowerFirst = (text) => (/^[A-Z][a-z']*\b/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

  const THREAT_TEXT = {
    gun: ['hits hard with bullets', 'gun damage'],
    spirit: ['hits hard with spirit damage', 'spirit damage'],
    healing: ['heals a lot', 'enemy healing'],
    cc: ['can stun or slow you', 'being stunned or slowed'],
    burst: ['can take you down very fast', 'burst damage'],
    mobile: ['is hard to catch', 'chasing fast enemies'],
    tank: ['is hard to kill', 'killing tanky enemies'],
  };

  /** Items that answer this one hero, whatever kind of damage they do (data/knowledge.js, only). */
  const onlyFor = (knowledge, heroId) => Object.keys(((knowledge && knowledge.only) || {})[heroId] || {}).map(Number);

  function counterReason(threat, id, second, ctx, outside) {
    const info = ((ctx.knowledge && ctx.knowledge.threats) || {})[threat.key] || {};
    const special = threat.strong.find((e) => onlyFor(ctx.knowledge, e.heroId).includes(id)), text = special ? ctx.knowledge.only[special.heroId][id] : (info.why || {})[id];
    const why = typeof text === 'string' ? text.trim().replace(/\.$/, '') : '';
    const [does, noun] = THREAT_TEXT[threat.key];
    const top = special || (threat.laned && threat.strong.find((e) => e.lane)) || threat.strong[0];
    const heroes = (ctx.data && ctx.data.heroes) || {};
    const who = top && has(heroes, top.heroId) ? short(heroes[top.heroId].name, 24) + (threat.laned ? ' in your lane' : '') : 'An enemy';
    const state = top && (top.fed === 2 ? 'very fed' : 'strong');
    let start;
    if (second) start = threat.problem ? `You are struggling with ${noun}, so a second counter can help` : `${who} is ${state}, so a second counter can help`;
    else if (threat.problem) start = `You are struggling with ${noun}`;
    else if (threat.strong.length > 1) start = `${who} ${does}, and more than one enemy is strong`;
    else start = `${who} is ${state} and ${does}`;
    if (outside) {
      const lead = 'Not in your build, but it wins often on your hero against this team';
      return why ? fit(`${lead}: ${lowerFirst(why)}.`, `${lead}.`) : fit(`${lead}.`);
    }
    const plain = second ? `${start}.` : `${start}, and this should help.`;
    if (!why) return fit(plain);
    return fit(`${start}: ${lowerFirst(why)}.`, `${second ? 'A second counter for' : 'Against'} ${noun}: ${lowerFirst(why)}.`, plain);
  }

  /** The main part to name for an item: one with a moment goes before an extra part (extra: the author does not say when to buy it). */
  const homeOf = (sections, id) => { const all = sections.filter((s) => s.role === 'core' && s.items.includes(id)); return all.find((s) => !s.extra) || all[0] || null; };

  function coreReason(c, ctx) {
    const { id } = c, section = ctx.home(c);
    const name = quote(section);
    const used = consumedBy(ctx.data, id, ctx.owned);
    if (used.length) {
      const pay = payFor(ctx.data, id, ctx.owned);
      const from = itemOf(ctx.data, used[0]).name;
      return fit(`Upgrades your ${from}, so you only pay ${Number(pay).toLocaleString('en-US')} more souls.`, 'Upgrades something you own, so it costs less.');
    }
    const step = PHASES.indexOf(section.phase) - PHASES.indexOf(ctx.phase);
    if (section.extra) {
      const status = ctx.coreStatus((p) => p === ctx.phase);
      if (status === 'done') return fit(`Your ${ctx.phase} core items are done, so here is an extra from ${name}.`);
      if (status === 'skipped') return fit(`You skipped the rest of the ${ctx.phase} core items, so here is an extra from ${name}.`);
      return fit(`Extra from ${name}. The build does not say when to buy it${step === 0 ? `, but its price fits the ${ctx.phase} game` : ''}.`);
    }
    if (c.section.extra) { // also in an extra part, which brought it up now
      const does = String(itemOf(ctx.data, id).desc || '').trim().replace(/\.$/, '');
      return does ? fit(`Core item from ${name}: ${lowerFirst(does)}.`, `Core item from ${name}.`) : fit(`Core item from ${name}.`);
    }
    if (c.missed) {
      const does = String(itemOf(ctx.data, id).desc || '').trim().replace(/\.$/, '');
      const lead = `You still miss this from ${name}`;
      return does ? fit(`${lead}: ${lowerFirst(does)}.`, `${lead}, so get it before the ${ctx.phase} items.`) : fit(`${lead}.`);
    }
    if (step !== 0) {
      // Say why we are in another phase: that part of the build is done, was skipped, or never existed.
      const label = step > 0 ? ctx.phase : 'later';
      const status = ctx.coreStatus((p) => (step > 0 ? p === ctx.phase : PHASES.indexOf(p) > PHASES.indexOf(section.phase)));
      const cause = {
        none: `This build has no ${label} core items`,
        skipped: `You skipped the rest of the ${label} core items`,
        full: `The other ${label} core items are not worth a slot now`,
        done: `Your ${label} core items are done`,
      }[status];
      return fit(`${cause}, so ${step > 0 ? 'start on' : 'pick up what is left in'} ${name}.`);
    }
    if (c.rank === 0) return fit(`The build's note calls this the default buy in ${name}.`);
    if (c.rank === 1) return fit(`The build's note puts this right after the default buy in ${name}.`);
    const started = section.items.some((i) => ctx.passed.has(i));
    const last = started && section.items.every((i) => i === id || ctx.passed.has(i));
    const lead = last ? `Finishes ${name}`
      : section.ordered ? `${started ? 'Next in line in' : 'First up in'} ${name}`
        : `${started ? 'Another good pick from' : 'A good first buy from'} ${name}`;
    // Say what the item does when that fits, so the player learns something.
    const desc = String(itemOf(ctx.data, id).desc || '').trim().replace(/\.$/, '');
    const plain = `${lead}${section.ordered && !last ? ', which goes left to right' : ''}.`;
    return desc ? fit(`${lead}: ${lowerFirst(desc)}.`, plain) : fit(plain);
  }

  // ---------- recommend ----------

  function recommend(state, data, knowledge, lastResort = false) {
    const s = copyState(state);
    const phase = phaseOf(s, data);
    const sections = sectionsOf(s.build).map((sec) => ({ ...sec, items: sec.items.filter((id) => usable(itemOf(data, id))) }));
    const threats = readThreats(s, knowledge, phase === 'early');
    const gone = [...s.owned, ...s.sold];
    // Owned or sold items and all their components: no reason to buy any of those again.
    const passed = new Set(gone.flatMap((id) => [...treeOf(data, id)]));
    const ctx = { data, knowledge, phase, owned: s.owned, passed };

    const open = (id) => !passed.has(id) && !s.skipped.includes(id);
    // An owned upgrade of a section item counts for that section too.
    const takenFrom = (sec, from) => new Set(from.filter((o) => [...treeOf(data, o)].some((id) => sec.items.includes(id)))).size;
    const over = (sec) => sec.role !== 'core' && sec.until !== null && s.sec >= sec.until * 60; // "if sub 18 mins"
    const hasRoom = (sec) => !over(sec) && (sec.max === null || takenFrom(sec, sec.role === 'core' ? gone : s.owned) < sec.max);

    ctx.home = (c) => (c.section.extra && homeOf(sections, c.id)) || c.section;
    ctx.coreStatus = (inPhase) => {
      const group = sections.filter((sec) => sec.role === 'core' && !sec.extra && sec.items.length && inPhase(sec.phase));
      if (!group.length) return 'none';
      const left = group.filter(hasRoom).flatMap((sec) => sec.items).filter((id) => !passed.has(id));
      if (left.some((id) => !s.skipped.includes(id))) return 'full'; // passed over because no slot is worth giving up
      return left.length ? 'skipped' : 'done';
    };

    const pick = (id, kind, threat, sec, reason) => ({
      itemId: id, kind, threat, section: sec.name, pay: payFor(data, id, s.owned), reason,
    });

    // What real matches say (data/evidence.js), in points of win chance: how much an item helps your own hero, plus how much
    // better or worse than usual it does against each hero of the enemy team. How rich those are makes no clear difference.
    const own = ((knowledge && knowledge.own) || {})[s.build && s.build.heroId] || null;
    // While laning you mostly fight your lane opponents, so a strong one counts extra.
    const foes = enemiesOf(s).flatMap((e) => Array(phase === 'early' && e.lane && e.fed ? LANE_WEIGHT : 1).fill(((knowledge && knowledge.foe) || {})[e.heroId])).filter(Boolean);
    const proven = !!own;
    const spentNow = total(data, gone), stage = spentNow < SPENT[0] ? 0 : spentNow < SPENT[1] ? 1 : 2;
    const when = (((knowledge && knowledge.when) || [])[stage] || {})[s.build && s.build.heroId] || {};
    const versus = (id) => foes.reduce((n, f) => n + (f[id] || 0), 0);
    const harm = ((knowledge && knowledge.harm) || {})[s.build && s.build.heroId] || {}; // percent more or less damage after buying it (data/damage.js)
    const worth = (id) => ((own || {})[id] || 0) + (when[id] || 0) + versus(id) + HARM * (harm[id] || 0);
    // What orders the counters: the enemy team weighs more than how good an item is in general, so you do not get the same ones every match.
    const answer = (id) => worth(id) + (FOE - 1) * versus(id);
    // An optional item goes first only for the enemies in this match. The one it does best against says why.
    const earlyReason = (id) => {
      const best = enemiesOf(s).map((e) => [((knowledge.foe || {})[e.heroId] || {})[id] || 0, e.heroId]).sort((a, b) => b[0] - a[0])[0];
      const name = best && best[0] > 0 && has(data.heroes, best[1]) ? short(data.heroes[best[1]].name, 24) : null;
      return fit(`Does better in real matches than your next build item, ${name ? `also against ${name}` : 'against this enemy team'}.`);
    };
    const NOT_IN_BUILD = { name: 'Not in your build' };
    const inBuild = new Set(sections.flatMap((sec) => sec.items).flatMap((id) => [...treeOf(data, id)]));
    const outsiders = gone.filter((id) => !inBuild.has(id)).length;

    // While the early core is not done, only a counter you really need goes in between, and never one that costs a whole part of the build.
    const fair = (id) => !proven || worth(id) >= FAIR;
    const earlyLeft = sections.filter((sec) => sec.role === 'core' && sec.phase === 'early' && hasRoom(sec)).some((sec) => sec.items.some((id) => open(id) && fair(id)));
    const finishing = s.phase === 'auto' && phase !== 'early' && spentNow < FINISH && earlyLeft;

    // Core items, best first: this phase, then later ones, then what was left behind.
    const now = PHASES.indexOf(phase);
    const order = [...PHASES.slice(now), ...PHASES.slice(0, now).reverse()];
    // The phase follows the souls you spent, counters included. So late can start while big mid items
    // are still missing: those go first. Cheap leftovers do not, and neither does a phase the player picked by hand.
    const missed = (c) => (finishing && c.section.phase === 'early' && fair(c.id)) || s.phase === 'auto' && phase === 'late' && c.section.phase === 'mid' && costOf(data, c.id) >= LATE_COST;
    const core = order
      .flatMap((p) => sections.filter((sec) => sec.role === 'core' && sec.phase === p && hasRoom(sec)))
      .flatMap((section) => {
        const defaults = section.ordered ? [] : defaultsIn(section.note, section.items, data);
        const found = section.items.filter(open).map((id, index) => {
          const at = defaults.indexOf(id);
          const upgrade = consumedBy(data, id, s.owned).length ? 0 : 1;
          return { id, section, index, upgrade, rank: at < 0 ? 2 : at };
        });
        return section.ordered ? found : found.sort((a, b) => a.rank - b.rank || a.upgrade - b.upgrade || a.index - b.index);
      })
      .map((c) => ({ ...c, missed: missed(c) }))
      .sort((a, b) => b.missed - a.missed);

    // Counters
    const listFor = (key) => ids((((knowledge && knowledge.threats) || {})[key] || {}).items);
    const covering = (key, itemIds) => {
      const good = listFor(key);
      return itemIds.filter((o) => usable(itemOf(data, o)) && [...treeOf(data, o)].some((id) => good.includes(id)));
    };
    // An answer to one hero only covers a threat when every strong enemy behind it is such a hero and has been answered.
    const onlyOwned = (e) => s.owned.filter((o) => onlyFor(knowledge, e.heroId).some((id) => treeOf(data, o).has(id)));
    const cover = Object.fromEntries(THREATS.map((k) => {
      const found = covering(k, s.owned), { strong, problem } = threats[k];
      return [k, found.length || problem || !strong.length || !strong.every((e) => onlyOwned(e).length) ? found : onlyOwned(strong[0]).slice(0, 1)];
    }));

    // Items of this build against a threat, best first: this phase, then earlier ones. Never from a later phase.
    const tooDear = (id) => phase !== 'late' && (spentNow < DEAR_FROM || finishing) && core.length > 0 && payFor(data, id, s.owned) > EARLY_COUNTER;
    const countersFor = (key, minTier) => {
      const t = threats[key];
      const good = [...new Set([...listFor(key), ...t.strong.flatMap((e) => onlyFor(knowledge, e.heroId))])];
      if (proven) {
        const best = (a, b) => answer(b.id) - answer(a.id) || good.indexOf(a.id) - good.indexOf(b.id);
        const suits = (id) => open(id) && !tooDear(id) && itemOf(data, id).tier >= minTier;
        const from = (inPhase) => sections.filter((sec) => inPhase(PHASES.indexOf(sec.phase)) && hasRoom(sec))
          .flatMap((sec) => sec.items.map((id) => ({ id, section: sec })))
          .filter((c) => good.includes(c.id) && suits(c.id) && (t.problem || answer(c.id) >= HELPS)).sort(best);
        let found = from((p) => p <= now);
        // You keep dying to spirit damage and the build has its answer only in the late part: do not wait for that part. Real players who
        // did this won a little more than with another item of the same price; against gun damage they did not (91,000 matches).
        if (!found.length && t.problem && EARLIER.includes(key) && now === 1) found = from((p) => p === 2);
        // One from outside the build: against a very fed enemy when the build has no good answer, or when it is clearly the better answer to these enemies.
        if (!DEFEND.includes(key) || outsiders >= MAX_OUTSIDE) return found;
        const fed = t.strong.some((e) => e.fed === 2), least = found.length ? answer(found[0].id) + BETTER : fed ? -Infinity : null;
        if (least === null) return found;
        return good.filter((id) => !inBuild.has(id) && usable(itemOf(data, id)) && suits(id) && itemOf(data, id).tier <= now + 2 && worth(id) >= HELPS_OUTSIDE && answer(id) >= least)
          .map((id) => ({ id, section: NOT_IN_BUILD })).sort(best).concat(found);
      }
      return PHASES.slice(0, now + 1).reverse().flatMap((p) => sections
        .filter((sec) => sec.phase === p && hasRoom(sec))
        .flatMap((sec) => sec.items.map((id) => ({ id, section: sec })))
        .filter((c) => good.includes(c.id) && open(c.id) && !tooDear(c.id) && itemOf(data, c.id).tier >= minTier)
        .sort((a, b) => good.indexOf(a.id) - good.indexOf(b.id)));
    };

    const sorted = THREATS.map((k) => threats[k]).sort((a, b) => (b.problem || b.laned) - (a.problem || a.laned) || b.score - a.score);
    const triggered = sorted.filter((t) => t.triggered);

    // With all slots full, a new item needs room: sell the cheapest one that has no more use in this build.
    const held = s.owned.filter((id) => itemOf(data, id));
    // The desktop app can tell how many slots are open; the last ones unlock during the match.
    const maxSlots = Number.isInteger(s.slots) && s.slots >= 1 ? Math.min(s.slots, MAX_SLOTS) : MAX_SLOTS;
    const full = held.length >= maxSlots;
    const needed = new Set(sections.flatMap((sec) => sec.items).filter(open).flatMap((id) => [...treeOf(data, id)]));
    // Which item to sell: the one that real players of this hero can best miss (data/evidence.js), otherwise the cheapest.
    const sells = ((knowledge && knowledge.sell) || {})[s.build && s.build.heroId] || {};
    const spareScore = (id) => (Number.isFinite(sells[id]) ? sells[id] : -costOf(data, id) / 6400); // never seen sold: the dearer, the later
    const giveUp = (a, b) => spareScore(b) - spareScore(a) || costOf(data, a) - costOf(data, b);
    // A part of something you buy soon always stays, and so does what you only just bought. In 46,504 sales that were not learned from, this score mattered and
    // selling the cheapest item did worse (sim/sell.mjs).
    const soon = new Set([...core.slice(0, 2).flatMap((c) => [...treeOf(data, c.id)]), ...s.history.filter((x) => !x.skipped).slice(-2).map((x) => x.itemId)]);
    const spares = held.filter((id) => usable(itemOf(data, id)) && !soon.has(id) && (lastResort || !needed.has(id) || sells[id] >= MISSED)
      && !triggered.some((t) => covering(t.key, [id]).length))
      .sort(giveUp);
    const usesOwned = (id) => consumedBy(data, id, s.owned).length > 0;
    // One active item too many? Then another active item has to go, also with open slots. An upgrade of an active item is fine.
    const isActive = (id) => itemOf(data, id).active === true;
    const maxActive = activeLimit(knowledge);
    const actives = held.filter(isActive).length;
    const tooActive = (id) => isActive(id) && actives - consumedBy(data, id, s.owned).filter(isActive).length >= maxActive;
    const needsRoom = (id) => tooActive(id) || (full && !usesOwned(id));
    const spareFor = (id) => spares.find((x) => (!tooActive(id) || isActive(x)) && !treeOf(data, id).has(x)
      && (!lastResort || costOf(data, id) - costOf(data, x) >= MIN_GAIN)) || null;
    // Never advise a downgrade. An equal swap is only worth it against a problem button or a very fed enemy.
    const fits = (id, threat) => {
      if (!needsRoom(id)) return true;
      const spare = spareFor(id);
      if (!spare) return false;
      const gain = costOf(data, id) - costOf(data, spare);
      // With open slots a passive item is the better buy, unless the swap is a real step up.
      return gain >= (full && !lastResort ? 1 : MIN_GAIN) || (gain === 0 && !!threat && (threat.problem || threat.strong.some((e) => e.fed === 2)));
    };

    const answers = (group, second) => group.map((t) => {
      const minTier = second ? Math.max(...cover[t.key].map((id) => itemOf(data, id).tier)) + 1 : 0;
      return {
        threat: t,
        picks: countersFor(t.key, minTier).filter((c) => fits(c.id, t)).map((c) => pick(c.id, 'counter', t.key, c.section, counterReason(t, c.id, second, ctx, c.section === NOT_IN_BUILD)))
          .map((p) => { const e = t.strong.find((x) => onlyFor(knowledge, x.heroId).includes(p.itemId)); return e ? { ...p, foe: e.heroId } : p; }),
      };
    }).filter((a) => a.picks.length);
    const uncovered = answers(triggered.filter((t) => !cover[t.key].length), false);
    const seconds = answers(triggered.filter((t) => cover[t.key].length === 1 && t.wantsSecond), true);

    // How many of the last buys in a row were counters. A buy counts when it was the first answer (or the wanted
    // second one) to a threat that is triggered now, or when it comes from a counter section only.
    const buys = s.history.length ? s.history : s.owned.map((id) => ({ itemId: id, consumed: [] }));
    const inRole = (id, isCore) => sections.some((sec) => (sec.role === 'core') === isCore && sec.items.includes(id));
    const wasCounter = ({ itemId, consumed }, index) => {
      if (inRole(itemId, false) && !inRole(itemId, true)) return true;
      if (!inRole(itemId, true) && enemiesOf(s).some((e) => e.fed && onlyFor(knowledge, e.heroId).includes(itemId))) return true;
      const later = buys.slice(index).map((b) => b.itemId);
      const before = [...s.owned.filter((id) => !later.includes(id)), ...consumed];
      return triggered.some((t) => {
        if (!covering(t.key, [itemId]).length) return false;
        const had = covering(t.key, before);
        return !had.length || (had.length === 1 && t.wantsSecond && itemOf(data, itemId).tier > itemOf(data, had[0]).tier);
      });
    };
    let streak = 0;
    while (streak < buys.length && wasCounter(buys[buys.length - 1 - streak], buys.length - 1 - streak)) streak++;

    // A second counter in a row only for a problem button or a very fed enemy without any answer yet; never a third.
    const unanswered = (e) => !THREATS.some((k) => heroShare(knowledge, e.heroId, k) > 0 && cover[k].length);
    const urgent = streak >= MAX_COUNTERS_IN_A_ROW ? [] : uncovered.filter(({ threat }) => threat.problem || threat.strong.some((e) => e.fed === 2 && unanswered(e)));

    const corePicks = core.filter((c) => fits(c.id)).map((c) => pick(c.id, 'core', null, ctx.home(c), coreReason(c, ctx)));
    // Something from an earlier part of the build that you passed by goes first when it does better than the next item.
    if (proven && corePicks.length > 1 && !(core[0] && core[0].missed)) {
      const first = corePicks[0], at = (p) => PHASES.indexOf(core.find((c) => c.id === p.itemId).section.phase);
      const best = corePicks.slice(1).filter((p) => at(p) < now && at(p) < at(first) && costOf(data, p.itemId) >= LEFT_COST && p.pay <= first.pay && !treeOf(data, first.itemId).has(p.itemId))
        .sort((a, b) => worth(b.itemId) - worth(a.itemId))[0];
      if (best && worth(best.itemId) - worth(first.itemId) >= LEFT) {
        corePicks.splice(corePicks.indexOf(best), 1);
        const from = core.find((c) => c.id === best.itemId).section;
        corePicks.unshift({ ...best, reason: from.extra ? fit(`From ${quote({ name: best.section })}. It does better on your hero in real matches than ${itemOf(data, first.itemId).name}.`, 'It does better on your hero in real matches than the next one in line.') : fit(`You passed this by in ${quote({ name: best.section })}. It does better on your hero in real matches than ${itemOf(data, first.itemId).name}.`, 'You passed this by earlier, and it does better on your hero in real matches than the next one in line.') });
      }
    }

    // Sections beside the core that ask for a minimum: once that part of the match is over, or the core is done. The late ones after two late core items, or all of them when the build has fewer.
    const lateCore = sections.filter((sec) => sec.role === 'core' && sec.phase === 'late');
    const lateBought = new Set(lateCore.flatMap((sec) => gone.filter((o) => [...treeOf(data, o)].some((id) => sec.items.includes(id))))).size;
    const lateNeeded = Math.min(2, new Set(lateCore.flatMap((sec) => sec.items)).size);
    const due = (sec) => (sec.phase === 'late' ? phase === 'late' && (lateBought >= lateNeeded || !corePicks.length) : PHASES.indexOf(sec.phase) < now || (sec.phase === phase && !corePicks.length));
    const wanted = sections.filter((sec) => sec.role !== 'core' && sec.min > 0 && due(sec) && takenFrom(sec, gone) < sec.min && hasRoom(sec))
        .flatMap((sec) => {
          const free = sec.items.filter((id) => open(id) && fits(id));
          if (!free.length) return [];
          const threat = sorted.find((t) => t.score > 0 && listFor(t.key).some((id) => free.includes(id)));
          const id = threat ? listFor(threat.key).find((x) => free.includes(x)) : free[0];
          const reason = threat
            ? fit(`The build wants at least ${sec.min} from ${quote(sec)}, and this one helps against ${THREAT_TEXT[threat.key][1]}.`,
              `The build wants at least ${sec.min} from ${quote(sec)}.`)
            : fit(`${sec.phase === 'late' && lateBought >= 2 ? 'You have late core items now, and the' : 'The'} build wants at least ${sec.min} from ${quote(sec)}.`);
          return [pick(id, 'counter', threat ? threat.key : null, sec, reason)];
        });

    // Core done and it is late: trade up. First upgrades of something you own, then the most expensive options of the
    // build in place of your cheapest item.
    const upgrades = [];
    if (phase === 'late' && !corePicks.length) {
      const options = sections.filter((sec) => sec.role !== 'core' && hasRoom(sec)).map((section) => section.items
        .filter((id) => open(id) && costOf(data, id) >= LATE_COST)
        .map((id, index) => {
          const from = consumedBy(data, id, s.owned);
          const give = !needsRoom(id) ? null : held.filter((o) => usable(itemOf(data, o)) && !treeOf(data, id).has(o) && (!tooActive(id) || isActive(o))
            && !triggered.some((t) => covering(t.key, [o]).length)).sort(giveUp)[0] || null;
          return { id, section, index, from, give, answers: triggered.some((t) => listFor(t.key).includes(id)) };
        })
        .filter((c) => !needsRoom(c.id) || (c.give && costOf(data, c.id) - costOf(data, c.give) >= MIN_GAIN))
        .sort((a, b) => b.answers - a.answers || !!b.from.length - !!a.from.length || costOf(data, b.id) - costOf(data, a.id) || a.index - b.index));
      // One from every section in turn, so the choices differ.
      for (let i = 0; options.some((o) => i < o.length); i++) {
        options.filter((o) => i < o.length).map((o) => o[i])
          .sort((a, b) => b.answers - a.answers || !!b.from.length - !!a.from.length || (b.section.role === 'situational') - (a.section.role === 'situational'))
          .forEach((c) => {
            const reason = c.from.length && !c.give ? fit(`Your core items are done. This upgrades your ${itemOf(data, c.from[0]).name}, so it needs no extra slot.`)
              : c.give ? fit(`Your core items are done. This does more late in the game than your ${itemOf(data, c.give).name}.`)
                : fit(`Your core items are done. This is a strong extra from ${quote(c.section)}.`);
            upgrades.push({ ...pick(c.id, 'core', null, c.section, reason), upgrade: true, sell: c.give });
          });
      }
    }

    // "Left to right" or something else first? Only what real matches call better goes before the next item of the build.
    const ahead = corePicks[0];
    const gain = (p) => (ahead ? worth(p.itemId) + versus(p.itemId) - worth(ahead.itemId) : 0);
    const aims = ((knowledge && knowledge.aim) || {})[s.build && s.build.heroId], aim = aims ? aims[SPENT.filter((v) => spentNow >= v).length] : null;
    const soft = (p, hard) => {
      if (!Number.isFinite(aim) || !ahead || itemOf(data, p.itemId).slot !== 'vitality') return false;
      const kept = held.filter((id) => !consumedBy(data, p.itemId, s.owned).includes(id)), all = kept.reduce((n, id) => n + costOf(data, id), 0) + costOf(data, p.itemId);
      return all >= AIM_FROM && all < AIM_TO && kept.reduce((n, id) => n + (itemOf(data, id).slot === 'vitality' ? 0 : costOf(data, id)), 0) / all * 100 < aim - (hard ? UNDER_HARD : UNDER);
    };
    // Another answer to the same enemy that does not cost damage goes first.
    [...uncovered, ...seconds].forEach((a) => { const k = a.picks.findIndex((p) => !soft(p, a.threat.problem) && (!proven || Number.isFinite(own[p.itemId]))); if (k > 0) a.picks.unshift(a.picks.splice(k, 1)[0]); });
    // Without results on your hero nobody knows whether it is worth leaving the build for.
    const known = (p) => Number.isFinite(own[p.itemId]);
    const worthIt = (a) => !finishing || a.threat.problem || a.threat.laned || a.threat.strong.some((e) => e.fed === 2);
    const wins = (a) => !proven || !ahead || (known(a.picks[0]) && worthIt(a) && !soft(a.picks[0], a.threat.problem) && (a.threat.problem || gain(a.picks[0]) >= (a.threat.laned ? LANE_GATE : GATE)));
    const tierOf = (p) => itemOf(data, p.itemId).tier;
    const early = !proven || !ahead || finishing || enemiesOf(s).length < MAX_ENEMIES || streak > 0 ? [] : sections
      .filter((sec) => sec.role !== 'core' && PHASES.indexOf(sec.phase) <= now && hasRoom(sec))
      .flatMap((sec) => sec.items.filter((id) => open(id) && !tooDear(id) && fits(id) && Number.isFinite(own[id])).map((id) => pick(id, 'counter', null, sec, '')))
      .filter((p) => Math.abs(tierOf(p) - tierOf(ahead)) <= 1 && gain(p) >= EARLY && !soft(p) && versus(p.itemId) >= SUITS)
      .sort((a, b) => answer(b.itemId) - answer(a.itemId))
      .slice(0, 1)
      .map((p) => ({ ...p, reason: earlyReason(p.itemId) }));

    const counters = [...uncovered, ...seconds];
    const firsts = (group) => group.map((a) => a.picks[0]);
    // What you passed by several times goes last, until the next phase.
    const passedBy = (p) => !!p && s.later.some((x) => x.id === p.itemId && x.phase === phase);
    const choices = (streak > 0
      ? [...firsts(urgent.filter(wins)), ...corePicks, ...firsts(counters), ...wanted]
      : [...firsts(counters.filter(wins)), ...early, ...wanted, ...corePicks, ...firsts(counters)]).concat(upgrades);
    const next = choices.find((p) => !passedBy(p)) || choices[0] || null;

    // All slots full and every item still has a use later, which is common before the last slots open. Then one of them
    // goes for a clearly better item: waiting with full pockets costs more than buying a cheap part again.
    if (!next && full && !lastResort) {
      const swap = recommend(state, data, knowledge, true);
      if (swap.next) return swap;
    }

    /** What has to go before you can buy this. Null when there is room. */
    const sellFor = (p) => (!needsRoom(p.itemId) ? null : p.upgrade ? p.sell : spareFor(p.itemId));
    const slots = { used: held.length, max: maxSlots, sell: next ? sellFor(next) : null };
    // Only there when the limit on active items is what stands in the way, so the page can say so.
    if (next ? tooActive(next.itemId) : sections.some((sec) => hasRoom(sec) && sec.items.some((id) => open(id) && tooActive(id)))) slots.active = maxActive;

    const alternatives = [];
    const pool = [...choices.filter(passedBy).slice(0, 1), ...(next && next.kind === 'counter'
      ? [corePicks[0], ...firsts(counters), ...wanted, ...counters.flatMap((a) => a.picks), ...corePicks, ...upgrades]
      : [...firsts(counters).slice(0, 2), ...wanted, ...corePicks, ...upgrades])];
    pool.forEach((p) => {
      if (!p || alternatives.length >= MAX_ALTERNATIVES) return;
      if ([next, ...alternatives].some((x) => x.itemId === p.itemId)) return;
      // room: why something has to go first, 'active' (too many active items) or 'slots' (all slots full). limit: how many fit.
      alternatives.push({ ...p, sell: sellFor(p), room: !needsRoom(p.itemId) ? null : tooActive(p.itemId) ? 'active' : 'slots', limit: tooActive(p.itemId) ? maxActive : maxSlots });
    });

    const labels = (knowledge && knowledge.threats) || {};
    // Early core items the advice went past because they bring no clear gain on this hero, so the page can say so.
    const passedOver = s.phase !== 'auto' || phase === 'early' ? [] : sections
      .filter((sec) => sec.role === 'core' && sec.phase === 'early' && hasRoom(sec))
      .flatMap((sec) => sec.items).filter((id, i, all) => all.indexOf(id) === i && open(id) && !fair(id) && !(next && next.itemId === id));
    return {
      phase,
      next,
      alternatives,
      slots,
      passedOver,
      threats: sorted.filter((t) => t.score > 0).map((t) => ({
        key: t.key,
        label: (labels[t.key] && labels[t.key].label) || t.key,
        score: t.score,
        covered: cover[t.key].length > 0,
        problem: t.problem, // you marked it, or it killed you
        triggered: t.triggered, // counts in the advice right now
        from: t.strong.map((e) => e.heroId), // the strong enemies behind it, worst first
      })),
    };
  }

  // ---------- online builds ----------

  function cleanText(value, n) {
    if (typeof value !== 'string') return '';
    // control, zero-width and text-direction characters
    const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ');
    return short(text.replace(/\s+/g, ' ').trim(), n);
  }

  // '#Citadel_HeroBuilds_EarlyGame' -> 'Early Game'
  function readableName(value, n) {
    const text = cleanText(value, 200);
    if (!/^#\w+$/.test(text)) return short(text, n);
    return short(text.slice(1).replace(/^citadel_/i, '').replace(/^herobuilds?_/i, '')
      .replace(/_+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim(), n);
  }

  // "After lane" is over when the lane is: the middle part, unless the title names another one. "Sell after lane" says when to sell, not when to buy.
  const AFTER_LANE = /\b(?:after|post|p[oó]s)[ -]+(?:the )?(?:lan(?:e|es|ing)|line)\b(?: phase)?/gi;

  // Words that only say when at the start of a title: "End", "Line dmg", "Fim de jogo", "[2] Fase media". Not "frontline" or "weekend".
  const opens = (words) => new RegExp(String.raw`^[^\p{L}]*(?:(?:fase|juego|itens|items|minutos)\s+(?:de\s+)?)?(?:${words.source})(?!\p{L})`, 'iu');

  function phaseFromName(title) {
    const lane = title.replace(/\blate(?:r)?[ -](?=lan(?:e|es|ing)\b)/gi, ''); // the end of the lane is still early
    const name = /\bsell\b[^,;|()]*\b(?:after|post)\b/i.test(lane) ? lane : lane.replace(AFTER_LANE, ' ');
    const found = [
      ['early', /\bearly|\blan(?:e|es|ing)\b|\bstart|\bopening/i, /line(?! of sight)|l[ií]neas?|in[ií]ci(?:o|al|ais|ales)|initial|come[cç]o|d[eé]but/],
      ['mid', /\bmid(?:dle)?(?:\b|[ -]?game)/i, /medium(?![ -]range)|m[eé]dio|m[eé]dia(?! dist)|meio|milieux?/],
      ['late', /\b(?:hyper)?late(?:r|st)?(?:\b|[ -]?game)|\bend[ -]?game|\bfina(?:l|is\b)/i, /end(?:ing)?(?![ -]of\b)|fi[mn](?! d[aeo] (?:lan|l[ií]n))|avan[zç]ad[ao]/],
    ].map(([phase, re, first]) => ({ phase, at: [name.search(re), name.search(opens(first))].filter((at) => at >= 0).sort((a, b) => a - b)[0] })).filter((f) => f.at >= 0);
    return found.length ? found.sort((a, b) => a.at - b.at)[0].phase : name !== lane ? 'after' : null;
  }

  // A note that says nothing but when: "Buy in late game".
  const NOTE_WHEN = /^(?:(?:buy|get|take|pick|for|in|during|at|the|these|this|them|items?)\s+)*(early|mid|late)(?:[ -]?game)?\W*$/i;

  // Minutes in a title or a short note: "0-9 min", "after 20:00", "30+ min" say which part of the match; "before 10:00", "if sub 18 mins" also until when.
  const CLOCK = String.raw`(\d{1,2})(?::[0-5]\d|\s*(?:m|mins?|minutes?)\b)`;
  const SPAN = new RegExp(String.raw`\b(\d{1,2})(?::[0-5]\d|\s*(?:m|mins?|minutes?))?\s*(?:-|–|—|to)\s*${CLOCK}`, 'i');
  const UNTIL = new RegExp(String.raw`(?:\b(?:before|sub|under|until|till?|by|within|earlier than|less than)\s+(?:the\s+)?(?:min(?:ute)?\s*(\d{1,2})\b|${CLOCK})|<\s*${CLOCK})`, 'i');
  const SINCE = new RegExp(String.raw`\b(?:after|from|past)\s+(?:min(?:ute)?\s*(\d{1,2})\b|${CLOCK})|\b(\d{1,2})\s*\+\s*(?:m|mins?|minutes?)\b`, 'i');
  const said = (m) => (m ? Number(m.slice(1).find((x) => x !== undefined)) : null);
  const phaseAt = (minute) => (minute < 10 ? 'early' : minute < 20 ? 'mid' : 'late');
  function timeOf(text) {
    const span = text.match(SPAN), until = said(text.match(UNTIL)), since = said(text.match(SINCE));
    const phase = span ? phaseAt((Number(span[1]) + Number(span[2])) / 2) : since !== null ? phaseAt(since) : until !== null ? phaseAt(until - 1) : null;
    return { phase, until: until > 0 ? until : null };
  }

  function phaseFromCost(itemIds, data) {
    const average = total(data, itemIds) / itemIds.length;
    return average < 1900 ? 'early' : average < 4400 ? 'mid' : 'late';
  }

  const NOT_EARLY = 4400; // a part whose items cost this much on average is no early part, whatever its title says ("After lane", or a title of the game that was never changed)

  const COUNTER = /counter|\banti\b|\barmou?rs?\b|\bdef(?:en[sc]|esa)|^\W*contra\b|\bvs\b|\bversus\b|\bagainst\b|\bsurviv|\bif (?:they|he|she|enem|the enemy|someone)/i;
  const OPTIONAL = /\bsitua(?:tion|cion|tiv|[cç][oõ]es)|(?:\b|early|mid|late)op(?:tion|cion|[cç][oõ]es)|^(?:opt\b|sit\W*$)|\bjust in case\b|^se quiser\b|^(?:only )?(?:buy|get|pick|take)(?: \w+)? (?:when|as) needed$|\bse (?:precis|necess)|\bsi (?:necesit|hace falta)|\bflex|\bif\b|\bmaybe\b|\bsometim|\bextras?\b|\bluxury\b|\butility\b/i;
  const CORE = /\bcore\b/i;

  const ONLY_IF = /^(?:only |buy )*(?:(?:optional|situational|only if)|if (?:u |you )?need\w*(?:,? (?!(?:get|buy|take|pick|sell|skip|go|swap|use|don'?t|do|it'?s|prioriti\w+|rush|upgrade|start|build|focus|consider|delay|move(?!\s*speed)|replace|keep|then|just)\b)[\w'/&+-]+){0,6}(?:,? (?:get|buy|take|pick) (?:these|this|them|one|some))?\W*$)/i; // only a condition: "if you need shift - don't buy ..." is advice within a main part
  const THESE_IF = /^(?:only )?(?:get|buy|take|pick)(?: (?:these|this|them|it|one|some))?(?: only)? (?:if|vs|versus|against)\b/i; // "get these if they are fed"

  function roleOf(optional, name, note) {
    if (optional === true) return COUNTER.test(`${name} ${note}`) ? 'counter' : 'situational';
    if (CORE.test(name)) return 'core';
    if (COUNTER.test(name)) return 'counter';
    // "If your lane is comfortable, go left to right" is a main section too, "If sub 18 mins L-R" is not.
    if (OPTIONAL.test(isOrdered(name) && MAIN_IF.test(name) && !timeOf(name).until ? name.replace(/\bif\b/gi, ' ') : name)) return 'situational';
    if (ONLY_IF.test(note)) return 'situational';
    // Notes on a main section often mention counters in passing ("Mid game: choose armor"). So only trust a short one, and only when the title does not already say
    // that this is a part of the match or a row to buy in order.
    if (note.length <= 60 && COUNTER.test(note) && (THESE_IF.test(note) || (!phaseFromName(name) && !isOrdered(`${name} | ${note}`)))) return 'counter';
    return 'core';
  }

  // Also as Portuguese, Spanish and French authors write it.
  const LR = String.raw`(?:\besquerda\s+(?:para|pra|p/|a|à)\s*(?:a\s+)?direita\b|\bizq(?:uierda)?\.?\s*(?:a\s+(?:la\s+)?|-+\s*>*\s*)der(?:echa?|ch)?\b|\be\s*(?:-+\s*>+|→)\s*d\b|\bgauche\s+[aà]\s+(?:la\s+)?droite\b|\bl\s*(?:-+\s*>*|=+\s*>*|>+|→|➡|»|/|–|—|~|to|2)\s*r\b|\blr\b|\bleft\s*(?:-+\s*>*|>+|→)?\s*(?:to\s+)?(?:the\s+)?right\b)`;
  const IS_LR = new RegExp(LR, 'i');
  const MAIN_IF = new RegExp(String.raw`^if\b[^,]*,\s*(?:then |just )?(?:go|buy|get)\b[^,]*${LR}|\([^)]*${LR}[^)]*,(?!\s*(?:but )?only if\b)[^)]*\bif\b|^(?:(?!\bif\b)[^,;])*${LR}[^,;]*[,;].*\b(?:swap|switch|change|skip|rush)\b(?!\s+if\b).*\bif\b`, 'i'); // also "Mid (L-R, but if you are fed ...)" and "Mid L-R, swap order if behind"
  const NOT_LR = new RegExp(String.raw`\b(?:not|no|non|n[aã]o|sin|sem|pas|don'?t|never|isn'?t|without)\b[^.,;|]{0,24}?${LR}`, 'i');
  const NO_ORDER = /\b(?:no|any|not in|without)\s+(?:(?:a|an|fixed|particular|specific|strict|set|real|certain)\s+)*order|\border (?:does ?n[o']?t|does not|doesnt) matter|\bpref\w* order|\border interchangeable|\bflexible\b/i;
  const IN_ORDER = /\bin (?:this |the |that )?(?:exact )?order\b|\border(?:ed\b| matters)/i;
  // "Em ordem de compra", "na ordem", "en este orden". Not "em ordem de prioridade" or "na ordem que precisar".
  const EM_ORDEM = /\b(?:em|na|en(?: este| el mismo)?) orde[mn]\b(?! (?:de (?!compra)|do |que |ai se |se ))/i;
  const SEM_ORDEM = /\b(?:n[aã]o|no|sem|sin|don'?t|not)\b[^.,;|]{0,40}\b(?:orde[mn]|(?:exact|in) order)\b/i;

  function isOrdered(text) {
    const plain = text.replace(/[*_’]/g, (c) => (c === '’' ? "'" : ''));
    if (NOT_LR.test(plain) || NO_ORDER.test(plain)) return false;
    return IS_LR.test(plain) || (!SEM_ORDEM.test(plain) && (IN_ORDER.test(plain) || EM_ORDEM.test(plain)));
  }

  const NUM = String.raw`(\d|one|two|three|four)(?![\d.,]*\d|\s*k\b|st\b|nd\b|rd\b|th\b|\s*(?:%|by\b|min\b|sec))`;
  const toNumber = (w) => ({ one: 1, two: 2, three: 3, four: 4, um: 1, uma: 1, un: 1, uno: 1, una: 1, dos: 2, dois: 2, duas: 2 })[w.toLowerCase()] || Number(w);
  const MIN = new RegExp(String.raw`\b(?:at ?least|minimum(?: of)?|min)\s*:?\s*${NUM}`, 'i');
  const MAX = new RegExp(String.raw`\b(?:get|buy|pick|choose|chose|take|grab|select|only|max(?:imum)?|up to)\s+(?:(?:only|just|up to|max|any|either)\s+)*(?:${NUM}\s*(?:-|–|to|or)\s*)?${NUM}`, 'i');
  const PICK = /\b(?:escolh[ae]|eli[gj]e|esco[gj]e)\s+(?:(?:apenas|s[oó]|solo|no m[aá]ximo)\s+)?(?:[12]\s*(?:-|a|o|ou)\s*)?([1-4]|uma?|un[oa]?|dos|dois|duas)(?![\p{L}\d.,])/iu; // "escolha 1", "elige uno"
  const RANGE = /\b(\d)\s*(?:-|–|to|or)\s*(\d)\s+(?:usually|max|of (?:these|them|those))\b/i;
  const BOTH = /\b(?:one or both|(?:one|1) or (?:two|2))\b/i;
  const ALWAYS = /\balways\s+(?:(?:get|buy|pick|take)\s+)?(\d|one|two|three)(?:\s*(?:-|–|to|or)\s*(\d|one|two|three))?(?![\d.,]*\d|\s*k\b|\s*(?:%|min\b|sec))/i;
  const NEEDS = /\b(?:will need|need)\s+(\d)(?:\s*(?:-|–|to|or)\s*(\d))?\s+(?:items? )?(?:from|of) (?:this|these)\b/i;
  const N_OF = /^\s*(\d)\s*(?:of|\/)\s*(\d)\s*$/;
  // "Skip some items to rush one of these" is no limit, "buy one of these" is.
  const ONE_OF = /(?:^|[|.,;:(!-]\s*|\b(?:get|buy|pick|choose|take|grab|need|want|only|just|usually|either|least|always)\s+)(?:only |just )?one of(?: (?:these|them|those)\b|\s*$)|\b(?:pick|choose) (?:the )?one\b/i;
  const GROUPS = new RegExp(String.raw`\b(?:get|buy|pick|choose|take)\s+${NUM}\s+(?:of|from)\s[^.,;|]{2,50}?\s(?:and|\+|&)\s+${NUM}\s+(?:of|from)\b`, 'i'); // "pick 1 of X/Y and 1 of Z/W"


  function limitsOf(text, name = '', count = 0) {
    const least = text.match(MIN), always = text.match(ALWAYS) || text.match(NEEDS), part = name.match(N_OF);
    const min = least ? toNumber(least[1]) : always ? toNumber(always[1]) : 0;
    // "At least one of these" says how few, not how many at most.
    const rest = least ? text.replace(least[0], ' ').replace(/^\s*of (?:these|them|those)\b/i, ' ') : text;
    const most = rest.match(MAX) || rest.match(RANGE), pick = rest.match(PICK), groups = rest.match(GROUPS);
    let max = groups ? toNumber(groups[1]) + toNumber(groups[2]) : BOTH.test(rest) ? 2 : most ? toNumber(most[2]) : pick ? toNumber(pick[1]) : always && always[2] ? toNumber(always[2]) : part && Number(part[2]) === count ? Number(part[1]) : !least && ONE_OF.test(rest) ? 1 : null;
    if (max !== null && max < Math.max(1, min)) max = Math.max(1, min);
    return { min, max };
  }

  /** facts: filled with what else is known about each section, for markExtras. */
  function normalizeSection(cat, data, facts) {
    if (!cat || typeof cat !== 'object') return null;
    // "Do not buy", "never ever buy". Not "never ever buy this for your 1": that is about where to put it. And not a shelf the author says to ignore:
    // that holds the answers to rare enemies, and without it the counters get worse.
    const asIs = [cat.name, cat.description].map((t) => cleanText(t, 200).replace(/’/g, "'"));
    if (/\b(?:do not|don'?t|never)(?: ever)* buy\b(?!.*\bfor your\b)/i.test(asIs[0]) || asIs.some((t) => /^\W*(?:do not|don'?t|never)(?: ever)* buy\W*$|\bnever buy\W*$/i.test(t))) return null;
    const mods = list(cat.mods).map((m) => Number(m && typeof m === 'object' ? m.ability_id : m));
    const items = [...new Set(mods)].filter((id) => usable(itemOf(data, id)));
    if (!items.length) return null;
    // Texts in another language: shown in English where they are known, and their rules are understood (js/words.js).
    const said = WORDS.read(readableName(cat.name, 200), items.length, true), told = WORDS.read(cleanText(cat.description, 600), items.length, false);
    if (said.never || told.never || /^(?:please )?do not buy (?:this|these)\b/i.test(told.parse)) return null;
    const name = short(said.text, 60), note = short(told.text, 300);
    // The rules come from the whole title, also from the part that is too long to show.
    const text = `${said.original ? said.parse : said.text} | ${told.original || WORDS.foreign(note) ? told.parse : note}`;
    const time = timeOf(note.length <= 80 ? `${said.text} | ${note}` : said.text);
    const titled = phaseFromName(name) || time.phase || (NOTE_WHEN.exec(note) || [])[1]?.toLowerCase(), dear = total(data, items) / items.length >= NOT_EARLY;
    const phase = titled === 'after' ? (dear ? 'late' : 'mid') : titled && !(titled === 'early' && dear) ? titled : phaseFromCost(items, data);
    const role = roleOf(cat.optional, name, told.original || !WORDS.foreign(note) ? note : told.parse);
    const ordered = isOrdered(text);
    const limits = limitsOf(text, name, items.length);
    // "L-R, buy 1 extra ..." on a main section is a side remark, not a limit on the whole section. "Pick 1" in the title does count.
    if (role === 'core' && (ordered || note.length > 80)) {
      const title = said.original ? said.parse : said.text;
      limits.max = /\b(?:extra|more)\b/i.test(title) ? null : limitsOf(title, name, items.length).max;
    }
    if (limits.max !== null) limits.max = Math.max(limits.max, limits.min); // "pick 1" in the title, "at least 2" in the note
    const label = { core: 'core', counter: 'counter', situational: 'optional' }[role];
    const fallback = `${phase[0].toUpperCase()}${phase.slice(1)} ${label} items`;
    const original = [said.original, told.original].filter(Boolean).join(' | ');
    // Some authors write their whole explanation in the title: that goes under a plain title, so all of it can be read.
    const wordy = said.original && said.text.length > 60;
    const section = { name: wordy ? fallback : name || fallback, note: wordy ? short([said.text, note].filter(Boolean).join(' '), 500) : note, phase, role, max: limits.max, min: Math.min(limits.min, items.length), ordered, items, ...(role !== 'core' && time.until && { until: time.until }), ...(original && { original }) };
    facts.set(section, { moment: !!titled, at: PHASES.indexOf(phase), title: readableName(cat.name, 200), main: MAIN.test(`${said.text} | ${readableName(cat.name, 200)}`) });
    return section;
  }

  // Main part or a choice beside it? Measured on 1,290 builds whose authors use the "optional" tick of the game. Used for core parts whose title gives no moment.
  const MAIN = /\b(?:core|build|main|key|base|spikes?|upgrades?)\b|база|апгрейд|升级/i; // these words almost never stand above a ticked part
  const UNNAMED = /^(?:\d+ª\s*)?(?:[ck]at[eé]gor|категор|类别|類別|카테고리|カテゴリ|หมวด)/i; // "Category 4": the name the game gives, so its number says nothing
  const NUMBERED = /^[^\p{L}\d<]*\d{1,2}(?:[\]).,\s]|:(?!\d)|$)|^[\p{L} ]+ \d$/u; // "1", "[2] Gun", "Flex 3"
  const ENOUGH = 9; // items in the parts with a moment: that is a main build already

  /** Beside the main build? From how many players of this hero own the items. Learned from the same builds and judged on heroes it had not seen: right more often than
   *  the title and place alone. Only strong players (Phantom and up) did not make it better than all players. others: the items of the parts with a moment. */
  function hardlyBought(items, others, share, past, blank) {
    const mean = (ids) => ids.reduce((sum, id) => sum + share(id), 0) / ids.length, here = mean(items);
    return -0.08 - 2.7 * here - 0.23 * Math.log((here + 0.03) / (mean(others) + 0.03)) + 0.05 * Math.min(20, others.length) + (past ? 0.95 : 0) + (blank ? 1.3 : 0) > 0;
  }

  /** Sets extra: true on core parts that are most likely a choice beside the main build. The role stays core. share: item id -> 0 to 1, how many players of the hero own it. */
  function markExtras(sections, facts, ticks, share) {
    const core = sections.filter((s) => s.role === 'core'), named = core.filter((s) => facts.get(s).moment);
    const others = [...new Set(named.flatMap((s) => s.items))], numbered = (s) => NUMBERED.test(facts.get(s).title) && !UNNAMED.test(facts.get(s).title);
    if (ticks || !named.length) return sections; // the author said it himself, or there is no main row to stand beside
    const row = core.filter(numbered).length > 1;
    return sections.map((s, i) => {
      const f = facts.get(s);
      // The first part, a row to buy in order, "pick 1", "at least 2" and "1, 2, 3" are things you are told to buy.
      if (s.role !== 'core' || f.moment || !i || f.main || s.ordered || s.max !== null || s.min || (row && numbered(s))) return s;
      const past = sections.slice(0, i).some((x) => named.includes(x) && facts.get(x).at >= f.at); // the main row was already here, so this is no step of it
      return (share ? hardlyBought(s.items, others, share, past, !f.title) : others.length >= ENOUGH || past || !f.title) ? { ...s, extra: true } : s;
    });
  }

  // A build needs something to follow. If the author marked everything optional, promote the most general sections.
  function ensureCore(sections) {
    if (!sections.length || sections.some((s) => s.role === 'core')) return sections;
    // Never one with a deadline, when there is anything else.
    const lasting = sections.some((s) => !s.until) ? sections.filter((s) => !s.until) : sections;
    const situational = lasting.filter((s) => s.role === 'situational');
    const plain = situational.filter((s) => !OPTIONAL.test(s.name));
    const firstPerPhase = PHASES.map((p) => lasting.find((s) => s.phase === p)).filter(Boolean);
    const chosen = [plain, situational, firstPerPhase].find((group) => group.length);
    return sections.map((s) => (chosen.includes(s) ? { ...s, role: 'core' } : s));
  }

  // Items that go on one of your abilities, and the ability the author chose: item id -> ability id.
  function imbueOf(categories) {
    const out = {};
    list(categories).flatMap((c) => list(c && c.mods)).forEach((m) => {
      const item = Number(m && m.ability_id), ability = Number(m && m.imbue_target_ability_id);
      if (Number.isInteger(item) && Number.isInteger(ability) && ability > 0 && !out[item]) out[item] = ability;
    });
    return out;
  }

  // Accepts the API answer (a list), one entry of it, or the hero_build itself. usual(heroId, itemId): what js/plan.js knows about the players of a hero, null when it does not know the hero.
  function normalizeBuild(apiObject, data, usual) {
    const entry = (Array.isArray(apiObject) ? apiObject[0] : apiObject) || {};
    const raw = entry.hero_build && typeof entry.hero_build === 'object' ? entry.hero_build : entry;
    const details = raw.details && typeof raw.details === 'object' ? raw.details : {};
    const number = (v) => (v != null && Number.isInteger(Number(v)) ? Number(v) : null);
    // Ability ids in the order the author upgrades them; an entry per unlock and per upgrade.
    const steps = list(details.ability_order && details.ability_order.currency_changes).filter((c) => c && Number(c.delta) < 0).map((c) => Number(c.ability_id));
    const called = WORDS.buildName(readableName(raw.name, 200));
    const times = {}, facts = new Map(), parts = list(details.mod_categories), heroId = number(raw.hero_id);
    const share = (id) => { const u = usual(heroId, id); return u && u.share ? u.share / 100 : 0; };
    const sections = parts.map((c) => normalizeSection(c, data, facts)).filter(Boolean);
    const skills = steps.filter((id) => Number.isInteger(id) && (times[id] = (times[id] || 0) + 1) <= 4);
    return {
      id: number(raw.hero_build_id),
      name: short(called.text, 80) || 'Unnamed build',
      ...(called.original && { original: called.original }),
      heroId: number(raw.hero_id),
      source: 'online',
      skills,
      imbue: imbueOf(details.mod_categories),
      sections: ensureCore(markExtras(sections, facts, parts.some((c) => c && c.optional === true), usual && sections.some((s) => s.items.some((id) => usual(heroId, id))) ? share : null)),
    };
  }

  /** What comes after the advised item, when nothing else changes: the advice for the match as it is once you have that item. Null when nothing is left. */
  function after(state, data, knowledge, result) {
    const first = result && result.next, out = first && result.slots && result.slots.sell;
    if (!first) return null;
    const then = recommend(buy(out ? sell(state, out) : state, first.itemId, data), data, knowledge).next;
    return then && then.itemId !== first.itemId ? then : null;
  }

  /** Remembers what is advised and since when. After PATIENCE other buys that cost at least as much, the item steps back: it stays
   *  among the other good buys, and can come first again in the next phase. Gives the same state back when nothing changed. */
  function letGo(state, data, result) {
    const next = result && result.next, buys = historyOf(state), was = state.advice;
    if (!next) return state;
    const id = next.itemId, count = buys.length;
    if (!was || was.id !== id || !(was.at <= was.seen && was.seen <= count) || count - was.seen > AT_ONCE) return { ...state, advice: { id, at: count, seen: count } };
    const others = buys.slice(was.at).map((b) => b.itemId).filter((x) => !treeOf(data, id).has(x));
    if (others.length < PATIENCE || total(data, others) < costOf(data, id) || list(state.later).some((x) => x.id === id && x.phase === result.phase)) {
      return was.seen === count ? state : { ...state, advice: { ...was, seen: count } };
    }
    return { ...state, advice: null, later: [...list(state.later), { id, phase: result.phase }] };
  }

  const X = { activeLimit, letGo, newState, payFor, phaseOf, threatScores, recommend, after, buy, undoBuy, sell, skip, normalizeBuild };
  g.DBH_ENGINE = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
