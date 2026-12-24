/* Which ability to upgrade next. Uses the order in your build, and data/skills.js: orders that win in real matches. */
(function (g) {
  'use strict';
  const COST = [1, 2, 5]; // ability points for upgrade 1, 2 and 3; the unlock itself is free

  /** The order as steps with the souls you need for each. tier 0 = unlock. */
  function plan(order, levels) {
    const seen = {}; let unlocks = 0, points = 0;
    const need = (kind, n) => { let k = 0; for (const [souls, what] of levels) if (what === kind && ++k === n) return souls; return Infinity; };
    let before = 0;
    return order.map((id) => {
      const tier = seen[id] === undefined ? 0 : seen[id] + 1;
      seen[id] = tier;
      const souls = tier ? need('p', points += COST[tier - 1] || 0) : need('u', ++unlocks);
      before = Math.max(before, souls); // you follow the order, so a step never comes before the one ahead of it
      return { id, tier, souls: before };
    });
  }
  /** The ability that gets its third upgrade first. */
  const firstMax = (order) => { const n = {}; for (const id of order) if ((n[id] = (n[id] || 0) + 1) === 4) return id; return null; };
  const complete = (order) => { const n = {}; for (const id of order || []) n[id] = (n[id] || 0) + 1; const v = Object.values(n); return v.length === 4 && v.every((x) => x === 4); };

  /** What to show for a build: its own order when it has one, otherwise the winning one, and whether the two agree. */
  function choose(build, SKILLS) {
    const best = SKILLS.best[build.heroId] || null, own = complete(build.skills) ? build.skills : null;
    const order = own || (best && best.order);
    if (!order) return null;
    const mine = firstMax(order), theirs = best && firstMax(best.order);
    return { steps: plan(order, SKILLS.levels), from: own ? 'build' : 'matches', other: own && theirs && theirs !== mine ? theirs : null };
  }
  const X = { plan, choose, firstMax, complete };
  g.DBH_SKILLS = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
