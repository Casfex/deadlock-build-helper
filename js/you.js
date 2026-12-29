/* Advice for you on top of a build: which items to add, how to play it, and what hurts you. The build itself stays as it is.
   Uses the build, the reports of your last matches (they stay on this computer) and the scores of real matches in data/evidence.js. */
(function (g) {
  'use strict';
  const LAST = 10, ENOUGH = 3, LONG = 12; // matches to look at, how many are needed, and how many minutes one has to last
  const OFTEN = 2.4;     // deaths per 10 minutes that are many; most players 1.8
  const MOSTLY = 0.6;    // this part of the deaths by one kind of damage is a pattern
  const FIRST = 8000;    // the first souls of a build, about 12 minutes
  const LITTLE = 0.35;   // less than this part of them in gun and spirit items is little damage
  const DEAR = 3200;     // an added item costs at most this: the core of the build comes first
  const SUM = (l, f) => l.reduce((n, x) => n + f(x), 0);

  /** The habits that show in your last matches, or null while there are too few. */
  function habits(reports) {
    const l = reports.filter((r) => r.minutes >= LONG).slice(0, LAST);
    if (l.length < ENOUGH) return null;
    const known = l.flatMap((r) => r.deaths).filter(Boolean), part = (k) => (known.length >= 5 ? known.filter((d) => d === k).length / known.length : 0);
    const deaths = SUM(l, (r) => r.deaths.length), souls = l.filter((r) => Number.isFinite(r.waited)), counted = l.filter((r) => Number.isFinite(r.few)), all = SUM(counted, (r) => r.deaths.length);
    return { matches: l.length, deaths: deaths / SUM(l, (r) => r.minutes) * 10, by: ['spirit', 'gun'].find((k) => part(k) >= MOSTLY) || null, share: Math.max(part('spirit'), part('gun')),
      few: all >= 8 ? SUM(counted, (r) => r.few) / all : 0, waited: souls.length ? SUM(souls, (r) => r.waited) / souls.length : 0 };
  }

  /** The core items in the order of the build. */
  const coreOf = (build) => [...new Set(['early', 'mid', 'late'].flatMap((p) => build.sections.filter((s) => s.role === 'core' && s.phase === p)).flatMap((s) => s.items))];

  /** Part of the first souls of a build that goes to gun and spirit items. */
  function damageShare(build, data, souls = FIRST) {
    let all = 0, hurt = 0;
    for (const id of coreOf(build)) {
      const it = data.items[id]; if (!it) continue;
      if (all >= souls) break;
      all += it.cost; if (it.slot !== 'vitality') hurt += it.cost;
    }
    return all ? hurt / all : 1;
  }

  /** { items: [{ id, when, why }], play: { early, mid, late }, hurts: [text], habits } */
  function advise(build, reports, data, know, play) {
    const me = habits(reports), core = coreOf(build).filter((id) => data.items[id]), own = (know.own || {})[build.heroId] || {}, harm = (know.harm || {})[build.heroId] || {}, score = (id) => (own[id] || 0) + (harm[id] || 0) / 10; // win chance, and damage for kills
    const optional = new Set(build.sections.filter((s) => s.role !== 'core').flatMap((s) => s.items)), has = new Set();
    const walk = (id) => { if (has.has(id) || !data.items[id]) return; has.add(id); (data.items[id].components || []).forEach(walk); };
    core.forEach(walk);
    const name = (id) => data.items[id].name, items = [], hurts = [], how = { early: [], mid: [], late: [] };
    /** The best item for this job that the core does not have; one the build itself names wins when it does about as well. */
    const add = (fits, most, why) => {
      const best = Object.values(data.items).filter((i) => i.tier < 5 && i.cost <= most && !has.has(i.id) && !items.some((x) => x.id === i.id) && score(i.id) > 0 && fits(i))
        .sort((a, b) => score(b.id) + (optional.has(b.id) ? .5 : 0) - score(a.id) - (optional.has(a.id) ? .5 : 0))[0];
      if (best) items.push({ id: best.id, when: best.cost <= 800 ? 'early game' : best.cost <= 1600 ? 'end of the early game' : 'mid game', why: why + (optional.has(best.id) && !/^Of the options/.test(why) ? ' Your build has it as an option.' : '') });
    };
    const answers = (key) => ((know.threats || {})[key] || { items: [] }).items;

    // Kills need damage: say it when the build starts without.
    const kind = play && play.profile(build, data, know).gun > .5 ? 'weapon' : 'spirit', first = core.find((id) => data.items[id].slot !== 'vitality' && data.items[id].cost >= 1600);
    const slow = damageShare(build, data) < LITTLE;
    if (slow) {
      add((i) => i.slot === kind, 1600, 'This build starts with mostly defence. This gives you damage early, so you can get kills sooner.');
      how.early.push('You do little damage at first: take short trades and farm. Do not chase kills yet.');
    }
    if (first) how.mid.push(`${name(first)} is your first real damage item. Look for kills once you have it, not before.`);

    if (me) {
      if (me.by) {
        const have = core.find((id) => answers(me.by).includes(id)), text = `${Math.round(me.share * 100)}% of the deaths the app could read were mostly ${me.by} damage.`;
        hurts.push(text + (have ? ` This build answers that with ${name(have)}.` : ''));
        if (!have) add((i) => answers(me.by).includes(i.id), DEAR, text);
        how.mid.push(me.by === 'spirit' ? 'Wait until they used their first abilities, then go in.' : 'Fight around corners, not in the open.');
      }
      if (me.deaths >= OFTEN) {
        const text = `You die ${me.deaths.toFixed(1)} times per 10 minutes, most players 1.8 times.`;
        hurts.push(text);
        if (!core.some((id) => answers('burst').includes(id))) add((i) => answers('burst').includes(i.id), DEAR, text);
        how.late.push('One death costs the most now. Walk with your team and leave when the fight turns.');
      }
      if (me.few >= .5) { hurts.push(`${Math.round(me.few * 100)}% of your deaths came while your team had fewer players alive.`); how.late.push('Count the players first. With fewer than they have: farm, do not fight.'); }
      if (me.waited >= 35) { hurts.push(`You could already buy the next item ${Math.round(me.waited)}% of the time.`); how.early.push('Go to the shop as soon as you can pay the next item: unspent souls do no damage.'); }
    }
    // For kills: someone who gets away is no kill.
    if (items.length < 3 && !core.some((id) => answers('mobile').includes(id))) add((i) => answers('mobile').includes(i.id), DEAR, 'For more kills: this build has nothing that keeps an enemy from running away.');
    if (items.length < 3) add((i) => optional.has(i.id), DEAR, `Of the options in this build it does best on ${data.heroes[build.heroId].name} in real matches.`);
    return { items: items.slice(0, 3), play: Object.fromEntries(Object.entries(how).map(([k, v]) => [k, v.join(' ')])), hurts, habits: me };
  }

  const X = { habits, damageShare, advise };
  g.DBH_YOU = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
