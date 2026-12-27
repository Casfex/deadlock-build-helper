/* Compares your match, part by part, with players of the same hero who do the most damage: where you fell behind, where you died too often, and what that cost.
   data/pace.js holds their souls and deaths. The costs are measured in 84,000 public matches (sim/pace/cost.mjs). Pure, so tests can run it in Node. */
(function (g) {
  'use strict';
  const PARTS = [[0, 9], [9, 20], [20, 30], [30, 40]];
  // Points of win chance: one death more in a part, and a lead of 10% of all souls in the match at the end of it.
  const DEATH = [2.7, 2.8, 3.7, 4.3], LEAD = [22, 28, 32, 33];
  const LITTLE = 3;      // points in one match that are worth a word
  const USUAL = 2;       // and on average over your last matches, for a tip
  const ENOUGH = 3, LAST = 8;
  const DAMAGE = 25;     // this many percent less in gun and spirit items than good players costs damage and kills
  // [damage, kills] in percent less in the next 10 minutes at minute 10, 15 and 20, for 25 to 40 percent less and for more (same hero, souls and team lead; sim/pace/share.mjs).
  // It costs no wins, and much more than good players have does not help either.
  const COST = [[[3, 4], [10, 11]], [[5, 7], [20, 25]], [[10, 13], [23, 28]]];
  const num = (n) => (Math.round(n / 100) * 100).toLocaleString('en-US'), name = ([a, b]) => (b === 40 ? `after minute ${a}` : a ? `minute ${a} to ${b}` : `the first ${b} minutes`);
  /** A value of a line at a minute, straight between the points. */
  function at(minutes, line, t) {
    let k = minutes.findIndex((m) => m >= t); if (k < 0) k = minutes.length - 1;
    const m0 = k ? minutes[k - 1] : 0, v0 = k ? line[k - 1] : 0;
    return v0 + (line[k] - v0) * Math.min(1, (t - m0) / (minutes[k] - m0));
  }
  /** Your souls at a minute, from the ones that were seen around it; null when nothing was seen within 2 minutes. */
  function mine(souls, t) {
    const a = souls.filter((x) => x[0] <= t).at(-1), b = souls.find((x) => x[0] >= t);
    if (t === 0) return [0, 0];
    if (!a || !b || t - a[0] > 2 || b[0] - t > 2) return null;
    const f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
    return [1, 2].map((k) => a[k] + (b[k] - a[k]) * f);
  }

  /** { parts: [{ from, to, behind, deaths, usual, points }], worst, damage } or null when the report has no souls over time. */
  function analyse(r, P) {
    const h = P && P.heroes[r.heroId]; if (!h || !Array.isArray(r.souls) || !Array.isArray(r.at)) return null;
    const parts = [];
    PARTS.forEach(([from, to], k) => {
      const end = Math.min(to, r.minutes), a = mine(r.souls, from), b = mine(r.souls, end);
      if (end - from < 4 || !a || !b) return;
      const line = (l, t) => at(P.minutes, l, t), behind = line(h.best.souls, end) - line(h.best.souls, from) - (b[0] - a[0]);
      const deaths = r.at.filter((t) => t >= from && t < end).length, usual = line(h.best.deaths, end) - line(h.best.deaths, from);
      parts.push({ part: k, from, to: end, behind: Math.round(behind), deaths, usual, soulPoints: Math.max(0, behind / (12 * Math.max(b[1], 1000)) * 10 * LEAD[k]), deathPoints: Math.max(0, deaths - usual) * DEATH[k] });
    });
    for (const p of parts) p.points = p.soulPoints + p.deathPoints;
    const worst = parts.slice().sort((x, y) => y.points - x.points)[0];
    const low = [0, 1, 2].filter((k) => Number.isFinite((r.hurt || [])[k])).map((k) => ({ minute: [10, 15, 20][k], mine: r.hurt[k], best: h.best.hurt[k], gap: h.best.hurt[k] - r.hurt[k] })).map((x, _, all) => ({ ...x, of: all.length }));
    const cost = (x) => (x.gap <= DAMAGE ? [0, 0] : COST[[10, 15, 20].indexOf(x.minute)][x.gap > 40 ? 1 : 0]), top = low.map((x) => ({ ...x, cost: cost(x) })).sort((a, b) => b.cost[0] - a.cost[0])[0];
    return { parts, worst: worst && worst.points >= LITTLE ? worst : null, items: top || null, damage: top && top.cost[0] ? top : null };
  }

  /** The lines for a report: [[head, text]]. */
  function lines(r, P, hero) {
    const x = analyse(r, P); if (!x) return [];
    const out = [], w = x.worst;
    if (!x.parts.length) return out;
    if (w) out.push(['Your costliest part', `${name([w.from, PARTS[w.part][1]]).replace(/^./, (c) => c.toUpperCase())}: ` + [w.behind > 300 && `you earned ${num(w.behind)} souls less than ${hero} players who do a lot of damage`,
      w.deaths > w.usual + .5 && `you died ${w.deaths} ${w.deaths === 1 ? 'time' : 'times'}, they ${w.usual.toFixed(1)}`].filter(Boolean).join(', and ') + `. That costs about ${Math.round(w.points)} points of win chance.`]);
    else out.push(['Your costliest part', `None stands out: you stayed close to ${hero} players who do a lot of damage.`]);
    if (x.damage) out.push(['Your damage', `At minute ${x.damage.minute}, ${x.damage.mine}% of your items were gun or spirit items. ${hero} players who do a lot of damage have ${x.damage.best}%. That costs about ${x.damage.cost[0]}% damage and ${x.damage.cost[1]}% kills.`]);
    return out;
  }

  /** These lines with the ones of js/coach.js. With too few damage items the advice for next time is damage, not more defence. */
  function join(r, P, hero, others) {
    const x = analyse(r, P);
    return lines(r, P, hero).concat(others.map(([head, text]) => [head, head === 'Next time' && x && x.damage ? 'Follow the core of the build and buy gun or spirit items first. Defence comes after that.' : text]));
  }

  /** Where you lose the most in your last matches: { part, kind, points, matches } or null. Too few damage items in half of them comes first: that is what costs kills. */
  function weakSpot(reports, P) {
    const all = reports.map((r) => analyse(r, P)).filter((x) => x && x.parts.length).slice(0, LAST), found = [];
    PARTS.forEach((_, k) => { const l = all.flatMap((x) => x.parts.filter((p) => p.part === k)); if (l.length < ENOUGH) return;
      for (const [kind, key] of [['souls', 'soulPoints'], ['deaths', 'deathPoints']]) found.push({ part: k, kind, points: l.reduce((n, p) => n + p[key], 0) / l.length, matches: l.length }); });
    const seen = all.filter((x) => x.items), low = seen.filter((x) => x.damage);
    if (seen.length >= ENOUGH && low.length >= seen.length / 2) return { part: 1, kind: 'items', points: low.reduce((n, x) => n + x.damage.cost[0], 0) / seen.length, matches: seen.length, times: low.length };
    const top = found.sort((a, b) => b.points - a.points)[0];
    return top && top.points >= USUAL ? top : null;
  }

  const DO = {
    souls: ['take every last hit and shop when you can pay the next item', 'clear a lane or a camp between two fights', 'take the lane that is open before you join a fight', 'keep one lane pushed before every fight'],
    deaths: ['step back when you are low, one kill is not worth your life', 'do not go in alone, and leave at half health', 'only fight with your team next to you', 'only fight with your team next to you, and never go first'],
  };
  /** The one tip for this match, said a minute before your weak part starts: { minute, text, say, part, kind } or null. */
  function plan(reports, P) {
    const w = weakSpot(reports, P); if (!w) return null;
    if (w.kind === 'items') return { ...w, minute: 7, text: `Your weak spot: too few damage items, in ${w.times} of your last ${w.matches} matches. Now: buy gun or spirit items first, unless something keeps killing you.`, say: 'Buy damage items first.' };
    const what = w.kind === 'souls' ? 'you fall behind in souls' : 'you die too often', todo = DO[w.kind][w.part], where = name(PARTS[w.part]);
    return { ...w, minute: Math.max(0.5, PARTS[w.part][0] - 1), text: `Your weak spot: in ${where} ${what}. Now: ${todo}.`.replace('in after', 'after'), say: todo.replace(/^./, (c) => c.toUpperCase()) + '.' };
  }

  /** Did the tip work? The points lost on that weak spot in matches with the tip against the ones before: { before, after, matches } or null. */
  function progress(reports, P) {
    const told = reports.filter((r) => r.tip), last = told[0]; if (!last) return null;
    const { part, kind } = last.tip, items = kind === 'items', topic = items ? 'too few damage items' : name(PARTS[part]);
    const lost = (l) => l.map((r) => analyse(r, P)).filter(Boolean).flatMap((x) => (items ? (x.items ? [x.items.cost] : []) : x.parts.filter((p) => p.part === part))).map((p) => (items ? p[0] : p[kind === 'souls' ? 'soulPoints' : 'deathPoints'])), mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
    const same = (r) => r.tip && r.tip.part === part && r.tip.kind === kind, after = lost(told.filter(same)), before = lost(reports.filter((r) => !same(r)));
    if (after.length < ENOUGH || before.length < ENOUGH) return { part, kind, matches: after.length, text: `The app now warns you about ${topic}. After ${ENOUGH} matches with that tip you see here if it helps (${after.length} so far).` };
    const a = mean(before), b = mean(after), word = b < a - 1.5 ? 'It gets better' : b > a + 1.5 ? 'It does not help yet' : 'No clear difference yet';
    return { part, kind, matches: after.length, before: a, after: b, text: items ? `${word}: too few damage items cost you about ${a.toFixed(0)}% damage a match before the tip, and ${b.toFixed(0)}% in the ${after.length} matches with it.` : `${word}: in ${name(PARTS[part])} you lost ${a.toFixed(1)} points a match before the tip, and ${b.toFixed(1)} in the ${after.length} matches with it.`.replace('in after', 'after') };
  }

  const X = { analyse, lines, join, weakSpot, plan, progress, PARTS };
  g.DBH_MATCH = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
