// Finds the strongest build of every hero in the current patch, tests it on days it was not made from, and writes data/strongest.js.
// Usage, for one <data dir>: node sim/matches.mjs, node sim/pack.mjs, node sim/learn.mjs, and then
//        node sim/strongest.mjs <data dir> [other data dir]          stops before the last days: to try things
//        node sim/strongest.mjs <data dir> [other data dir] --final  after that: tests what it chose on the last days and writes the file. Once per change: looking twice makes luck look like skill
//
// 1. Every way of playing a hero (which ability is maxed first, with gun, spirit or both) gets a build of its own. learn.mjs learned from the matches before TEST what every purchase is worth, also together with what you already have. evolve.mjs looks for
//    the build with the best mark, starting from known builds, with only items and combinations that players of the hero really buy.
// 2. The best public build is picked on the days before PICK2 and its win chance measured on the days after, from the counts of
//    deadlock-api.com (saved in <data dir>/strongest-cache), compared with other players of that hero in the same rank band.
// 3. On the days from TEST on the best ways of playing and two more public builds compete with the build in the file: do players whose purchases look more like the new build win more than with the build that is in the file now, at equal souls
//    and with the same build loaded? The days until HALF decide, the days after give the numbers. So no number is picked because it happened to be high.
//    Matches that are also in the other data dir are left out of the last days: the builds in the file now were tested on those.
import { normalFile } from './events.mjs'; import { HEROES, ITEMS, ABILITIES } from './pack.mjs'; import { habits, parts, styles } from './habits.mjs'; import { loadModel, scorer, dayOf } from './judge-build.mjs'; import { evolve } from './evolve.mjs'; import { compare, closed } from './compare.mjs';
import fs from 'node:fs'; import zlib from 'node:zlib'; import { createRequire } from 'node:module';
const FINAL = process.argv.includes('--final'), [S, OTHER] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K = { ...r('../data/knowledge.js') }, APP = { ...K, ...r('../data/evidence.js') }, E = r('../js/engine.js'), SKILLS = r('../data/skills.js'), SK = r('../js/skills.js'), C = S + '/strongest-cache', OUT = new URL('../data/strongest.js', import.meta.url);
const PATCH = '2026-11-29', utc = (d) => Date.parse(d + 'T00:00:00Z') / 1000, FROM = '2026-11-30', PICK2 = '2026-12-10', TEST = '2026-12-14', HALF = '2026-12-18', UNTIL = '2026-12-22'; // UNTIL: the first day that is left out
const FULL = 45000, EARLY = 25000; // souls until which a build is compared, and what a normal player has at 25 minutes
const NAMES = [['Early: buy left to right', 'early'], ['Mid: buy left to right', 'mid'], ['Late: buy left to right', 'late']];
const cost = (i) => D.items[i].cost, sum = (v) => v.reduce((a, b) => a + b, 0), mean = (v) => sum(v) / v.length, usable = (i) => D.items[i]?.tier < 5;
const tree = (id, out = new Set()) => { if (!out.has(id)) { out.add(id); for (const c of D.items[id].components || []) tree(c, out); } return out; }, closure = (list) => new Set(list.flatMap((i) => [...tree(i)]));
const coreOf = (b) => b.sections.filter((s) => s.role === 'core').flatMap((s) => s.items).filter(usable);
const share = (list, set) => { let a = 0, n = 0; for (const i of list) { n += cost(i); if (set.has(i)) a += cost(i); } return n ? a / n : 0; };

/** What the app would let you buy from this build while `souls(k)` come in: [[k, item id]]. Stops when nothing is left to buy. */
function replay(build, incomes, { know = K, set = () => ({}) } = {}) {
  let s = E.newState(build), spent = 0, most = 0, actives = 0, stuck = -1; const list = [];
  incomes.forEach((w, k) => { s = { ...s, slots: Math.min(12, 9 + Math.floor(w / 9000)), ...set(k) };
    for (let z = 0; z < 15; z++) { const q = E.recommend(s, D, know); if (!q.next) { if (stuck < 0) stuck = k; break; } const back = q.slots.sell ? cost(q.slots.sell) / 2 : 0; if (spent + q.next.pay - back > w) break;
      if (q.slots.sell) s = E.sell(s, q.slots.sell); s = E.buy(s, q.next.itemId, D); spent += q.next.pay - back; list.push([k, q.next.itemId]); most = Math.max(most, s.owned.length - s.slots); actives = Math.max(actives, s.owned.filter((i) => D.items[i].active).length); } });
  return { list, stuck, over: most, actives };
}
/** Which ability a build maxes first, as a place in ABILITIES. */
const focusOfBuild = (h, b) => { const p = SK.choose(b, SKILLS); return p ? ABILITIES[HEROES.indexOf(h)].indexOf(SK.firstMax(p.steps.map((s) => s.id))) : 4; };
const SLOTS = 4, MORE = 2; // builds of our own and other public builds per hero that compete
const ASKED = { 17: [415960, 260435] }; // hero id: public builds that always compete, also with few matches
const until = (b, top) => replay(b, Array.from({ length: Math.floor(top / 400) }, (_, i) => 400 * (i + 1))).list.map((x) => x[1]);
/** Section names and notes inside a public build are the author's own words: only its title, to find it in the game, the items and their order go into the file. */
const plain = (b) => { const n = {}; return { ...b, sections: b.sections.map((s) => { const name = `${s.phase[0].toUpperCase() + s.phase.slice(1)}${s.role === 'core' ? '' : ' options'}`; n[name] = (n[name] || 0) + 1; return { ...s, name: n[name] > 1 ? `${name} ${n[name]}` : name, note: '' }; }) }; };
/** Advice from the first souls to a long match, alone and against a team with a strong lane opponent. */
const works = (b) => { const rich = Array.from({ length: 58 }, (_, i) => 800 * (i + 1)), team = HEROES.filter((h) => h !== b.heroId).slice(0, 6).map((heroId, i) => ({ heroId, fed: i === 0 ? 2 : i === 1 ? 1 : 0, lane: i === 0 }));
  return [{}, { know: APP, set: () => ({ enemies: team }) }].every((o) => { const x = replay(b, rich, o); return x.stuck < 0 && x.over <= 0 && x.actives <= 4; }); };

fs.mkdirSync(C, { recursive: true });

// ---------- counts of deadlock-api.com, a few calls, one at a time ----------
async function api(name, path, optional = false) {
  const f = `${C}/${name}.json`; if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f));
  const x = await fetch('https://api.deadlock-api.com/v1/' + path, { signal: AbortSignal.timeout(100000) }).catch(() => null); if (!x || !x.ok) { if (optional) return null; throw new Error(`${name}: ${x ? x.status : 'no answer'}, try again later`); }
  const j = await x.json(); fs.writeFileSync(f, JSON.stringify(j)); await new Promise((ok) => setTimeout(ok, 1000)); return j;
}
const BANDS = [[10, 49], [50, 79], [80, 116]], days = [[FROM, PICK2], [PICK2, UNTIL]].map(([a, b]) => `min_unix_timestamp=${utc(a)}&max_unix_timestamp=${utc(b)}`), pub = [];
for (const [k, q] of days.entries()) { // win chance of a build, less what players of this hero in the same rank bands win on average
  const all = await api(`bs-${k}-all`, `analytics/hero-build-stats?${q}&min_matches=30`), band = []; for (const [a, b] of BANDS) band.push(new Map((await api(`bs-${k}-${a}`, `analytics/hero-build-stats?${q}&min_average_badge=${a}&max_average_badge=${b}&min_matches=30`)).map((x) => [x.hero_id + '|' + x.hero_build_id, x])));
  const H = {}, list = all.map((x) => { const v = band.map((m) => m.get(x.hero_id + '|' + x.hero_build_id)).map((y) => (y ? [y.matches, y.wins] : [0, 0])); v.push([x.matches - sum(v.map((y) => y[0])), x.wins - sum(v.map((y) => y[1]))]); const h = (H[x.hero_id] ??= v.map(() => [0, 0])); v.forEach((y, i) => { h[i][0] += y[0]; h[i][1] += y[1]; }); return { h: x.hero_id, b: x.hero_build_id, n: x.matches, win: x.wins / x.matches, v, pp: x.matches / x.players }; });
  for (const x of list) x.eff = 100 * (x.win - sum(x.v.map((y, i) => y[0] * H[x.h][i][1] / H[x.h][i][0])) / x.n);
  // Builds whose players play the hero more often win more. That is practice, not the build, so it comes off: slope over all well known builds.
  const usual = {}; for (const h of HEROES) { const g = list.filter((x) => x.h === h); usual[h] = sum(g.map((x) => x.pp * x.n)) / sum(g.map((x) => x.n)); }
  const g = list.filter((x) => x.n >= 3000), slope = sum(g.map((x) => (x.pp - usual[x.h]) * x.eff)) / sum(g.map((x) => (x.pp - usual[x.h]) ** 2)); for (const x of list) { x.practice = slope * (x.pp - usual[x.h]); x.eff = (x.eff - x.practice) * x.n / (x.n + 700); }
  pub.push(new Map(list.map((x) => [x.h + '|' + x.b, x])));
}
const both = [...pub[0].values()].map((x) => [x, pub[1].get(x.h + '|' + x.b)]).filter(([a, b]) => b && a.n >= 10000 && b.n >= 10000), drift = Math.sqrt(mean(both.map(([a, b]) => (a.eff - b.eff) ** 2)) / 2); // how much a build moves from one week to the next
const best = {}, seeds = {}; for (const h of HEROES) { seeds[h] = []; for (const x of [...pub[0].values()].filter((y) => y.h === h && y.n >= 4000 && pub[1].get(h + '|' + y.b)?.n >= 2000).sort((a, b) => b.eff - a.eff).slice(0, 12)) {
  if (best[h] && seeds[h].length >= 5) break; const raw = (await api('build-' + x.b, `builds?only_latest=true&build_id=${x.b}`))[0], b = raw && plain(E.normalizeBuild(raw, D)); if (!b || b.heroId !== h || b.id !== x.b || coreOf(b).length < 10) continue; seeds[h].push(coreOf(b)); if (!best[h] && works(b)) best[h] = { ...pub[1].get(h + '|' + x.b), b: x.b, build: b }; } if (!best[h]) throw new Error('no public build loads for ' + D.heroes[h].name); }
// Builds that fewer people play compete too: eff is already pulled towards the average of the hero when there are few matches.
const more = {}; for (const h of HEROES) { more[h] = []; const known = [...pub[0].values()].filter((y) => y.h === h && y.n >= 500 && pub[1].get(h + '|' + y.b)?.n >= 500).sort((a, b) => b.eff - a.eff).slice(0, 7).map((y) => y.b); for (const id of new Set([...(ASKED[h] || []), ...known])) { const x = { b: id }; if (id === best[h].b) continue;
  if (more[h].length >= MORE) break; const raw = (await api('build-' + x.b, `builds?only_latest=true&build_id=${x.b}`, true))?.[0], b = raw && plain(E.normalizeBuild(raw, D)); if (b && b.heroId === h && b.id === x.b && coreOf(b).length >= 10 && works(b)) { more[h].push(b); seeds[h].push(coreOf(b)); } } }
// Every hero whatever the build, for an average player: the same spread over practice for each hero. easy: how much less newcomers lose than on other heroes.
const NEW = [0, 10], VET = [40, 160], seen = await api('hs-0-all', `analytics/hero-stats?${days[0]}&hero_matches_total_buckets=0,5,10,20,40,80,160,320`, true), now = await api('h-1', `analytics/hero-stats?${days[1]}`), base = {}, easy = {}, moves = [];
{ const tot = {}, H = {}; for (const x of seen || []) { (tot[x.bucket] ??= [0, 0])[0] += x.matches; tot[x.bucket][1] += x.wins; (H[x.hero_id] ??= {})[x.bucket] = [x.matches, x.wins]; }
  const all = sum(Object.values(tot).map((x) => x[0])), part = (m, [a, b]) => { const v = Object.entries(m).filter(([k]) => k >= a && k < b).map((x) => x[1]), n = sum(v.map((x) => x[0])); return [sum(v.map((x) => x[1])) / n, n]; }, gap = (m) => { const a = part(m, VET), b = part(m, NEW); return [100 * (a[0] - b[0]), 50 * Math.sqrt(1 / a[1] + 1 / b[1])]; }, drop = {};
  for (const h of HEROES) { const x = now.find((y) => y.hero_id === h), raw = 100 * x.wins / x.matches, m = H[h]; let off = 0; if (m) { const n = sum(Object.values(m).map((y) => y[0])); const was = 100 * sum(Object.values(m).map((y) => y[1])) / n; moves.push(raw - was); off = 100 * sum(Object.entries(tot).map(([k, y]) => y[0] / all * (m[k] ? m[k][1] / m[k][0] : was / 100))) - was;
      if ((m[320]?.[0] || 0) / n > 0.005) drop[h] = gap(m); } base[h] = raw + off; } // a hero that is new itself has no veterans to compare with
  const typical = mean(Object.values(drop).map((x) => x[0])); for (const h of HEROES) easy[h] = drop[h] && 1.96 * drop[h][1] < 1 ? Math.round(10 * (typical - drop[h][0])) / 10 : null; }
const baseDrift = moves.length ? Math.sqrt(mean(moves.map((x) => x * x)) / 2) : 1;
console.log(`builds move ${drift.toFixed(2)} points between the two periods, heroes ${baseDrift.toFixed(2)}`);

// ---------- 1. new builds ----------
const now0 = fs.existsSync(OUT) ? r('../data/strongest.js') : null, old = Object.fromEntries(HEROES.map((h) => [h, now0?.list.find((x) => x.heroId === h) || { kind: 'public', build: best[h].build }])); for (const h of HEROES) seeds[h].push(coreOf(old[h].build));
const model = loadModel(S); if (model.from !== FROM || model.before !== TEST) throw new Error(`learn.mjs has to learn from ${FROM} until ${TEST}`);
const kept = FINAL ? JSON.parse(fs.readFileSync(C + '/fresh.json')) : null; if (kept && kept.test !== TEST) throw new Error('run it without --final first'); // the last test is for exactly what the run before it chose
const H = kept ? [] : await habits(S, dayOf(FROM), dayOf(TEST)), ways = kept ? [] : await styles(S, dayOf(FROM), dayOf(TEST)), made = kept ? [] : await evolve({ ways, seeds, H: await habits(S, dayOf(FROM), dayOf(TEST), ways), model }), worth = scorer(model), index = (i) => ITEMS.indexOf(i), stages = ['early', 'mid', 'late'];
/** What every item of a build adds, bought left to right: [[item id, points]]. */
const points = (h, b) => { let own = []; return b.sections.filter((s) => s.role === 'core').flatMap((s) => s.items.filter(usable).map((id) => { const i = index(id), v = worth(HEROES.indexOf(h), i, [1, 4, 7][stages.indexOf(s.phase)], own, focusOfBuild(h, b)); own = [...own.filter((y) => !parts[i].has(y)), i]; return [id, v]; })); };
function compose(h, x) {
  const { f, order } = ways[x.way]; const sections = stages.map((phase, s) => ({ name: NAMES[s][0], note: '', phase, role: 'core', max: null, min: 0, ordered: true, items: x.items.filter((_, k) => x.stage[k] === s) })).filter((s) => s.items.length);
  // Answers: for every threat the two items that do best on this hero, so the advice still has something to choose from.
  const n = HEROES.indexOf(h), have = closure(x.items), extra = [[], []], own = x.items.map(index); for (const t of Object.values(K.threats)) for (const s of [1, 2]) { const value = (i) => worth(n, index(i), [1, 4, 7][s], own.filter((y) => H[n].bought[0][y] > 0.2), f); const i = t.items.filter((y) => usable(y) && index(y) >= 0 && !have.has(y) && !x.items.some((g) => tree(y).has(g)) && (s === 1 ? [1600, 3200] : [3200, 6400]).includes(cost(y)) && H[n].bought[s][index(y)] >= 0.02 && value(y) > -1.5).sort((a, b) => value(b) - value(a)).find((y) => !extra.flat().includes(y)); if (i) extra[s - 1].push(i); }
  // A threat without any answer yet: the best item that at least some players of the hero (0.5%) buy and that does not cost win chance. Few buy these, so this is a careful choice, not a proven one.
  for (const key of ['gun', 'spirit', 'healing', 'cc', 'burst']) { const all = [...x.items, ...extra.flat()]; if (all.some((y) => [...tree(y)].some((z) => K.threats[key].items.includes(z)))) continue;
    const value = (i) => mean([1, 2].map((s) => worth(n, index(i), [1, 4, 7][s], own.filter((y) => H[n].bought[0][y] > 0.2), f))), i = K.threats[key].items.filter((y) => usable(y) && index(y) >= 0 && !have.has(y) && !all.some((g) => tree(y).has(g) || tree(g).has(y)) && cost(y) >= 3200 && H[n].bought[2][index(y)] >= 0.005 && value(y) > 0).sort((a, b) => value(b) - value(a))[0]; if (i) extra[cost(i) > 3200 ? 1 : 0].push(i); }
  extra.forEach((items, s) => { if (items.length) sections.push({ name: s ? 'Late answers' : 'Answers', note: 'Only when the enemy team asks for it.', phase: s ? 'late' : 'mid', role: 'situational', max: null, min: 0, ordered: false, items }); });
  return { id: -h, name: `${D.heroes[h].name}: strongest items`, heroId: h, source: 'builtin', skills: order || SKILLS.best[h].order, sections };
}
// How strong a way of playing is: the mark of its build, and what maxing that ability first wins or loses next to the other abilities of the hero.
for (const x of made) { const w = ways[x.way], all = ways.filter((y) => y.h === w.h), n = sum(all.map((y) => y.players)); x.focus = worth.focus(w.h, w.f) - sum(all.map((y) => y.players * worth.focus(w.h, y.f))) / n; x.total = x.mark + x.focus; }
const LEAN = ['spirit', 'both', 'gun'], entrants = kept ? kept.entrants : Object.fromEntries(HEROES.map((h, i) => { const list = []; for (const x of made.filter((y) => ways[y.way].h === i && !y.bad).sort((a, b) => b.total - a.total)) { if (list.length >= SLOTS) break; const build = compose(h, x); if (build && works(build)) list.push({ kind: 'own', build, what: `${SKILLS.names[ABILITIES[i][ways[x.way].f]][0]} + ${LEAN[ways[x.way].lean]}`, mark: x.total }); }
  while (list.length < SLOTS) list.push(null); for (let k = 0; k < MORE; k++) list.push(more[h][k] ? { kind: 'public', build: more[h][k], what: `${more[h][k].id} ${more[h][k].name}`, mark: null } : null); list.push({ kind: 'public', build: best[h].build, what: `${best[h].b} ${best[h].build.name}`, mark: null }); return [h, list]; }));
if (!kept) for (const [i, h] of HEROES.entries()) console.log(`${D.heroes[h].name}: ${made.filter((x) => ways[x.way].h === i).sort((a, b) => a.bad - b.bad || b.total - a.total).map((x) => { const w = ways[x.way]; return `${SKILLS.names[ABILITIES[i][w.f]][0]} + ${LEAN[w.lean]} ${(100 * w.share).toFixed(0)}% ${x.mark.toFixed(1)}${x.focus < 0 ? '' : '+'}${x.focus.toFixed(1)}${x.bad ? '!' : ''}`; }).join(' | ')}`);

// ---------- 2. do players who buy like this win more? ----------
/** For lists of pairs [a, b] of builds per hero: points for following a instead of b. Only items that differ count, and players follow a build for a part (keep). */
async function versus(from, to, pairs, drop) {
  const bag = (b) => closed(until(b, FULL)), sets = pairs.flatMap((p) => { const [a, b] = [0, 1].map((k) => Object.fromEntries(HEROES.map((h) => [h, bag(p[h][k])]))), cut = (x, y, want) => Object.fromEntries(HEROES.map((h) => { const z = new Set(y[h]); return [h, x[h].filter((i) => z.has(i) === want)]; })); return [cut(a, b, false), cut(b, a, false), cut(a, b, true)]; }), foci = pairs.map((p) => HEROES.map((h) => p[h].map((b) => focusOfBuild(h, b))));
  const c = await compare(S, { from: dayOf(from), to: dayOf(to), sets, foci, drop }), B = c.base, count = HEROES.map(() => 0); let sum1 = 0, n1 = 0; for (const R of c.blocks) for (let o = 0; o < R.length; o += c.W) { count[R[o + 1]]++; if (R[o + 10] === best[HEROES[R[o + 1]]].b) { sum1 += R[o + 12] + R[o + 13]; n1++; } } const keep = pairs.keep ?? sum1 / n1;
  return { matches: c.matches, count, keep, pairs: pairs.map((p, k) => { const cols = [3 * k, 3 * k + 1, 3 * k + 2, sets.length + k], skill = HEROES.map((_, i) => (foci[k][i][0] === foci[k][i][1] ? 0 : 2)), early = HEROES.map((h) => [0, 1].map((q) => 1 - share(until(p[h][q], EARLY), new Set(bag(p[h][1 - q]))))), same = HEROES.map((h, i) => early[i][0] + early[i][1] < 0.02 && !skill[i]);
    const over = (f, [a, b], z) => { const w = [a, -b, b - a, z].map((x) => keep * x); return [sum(w.map((x, i) => x * f.b[B + i])), sum(w.map((x, i) => sum(w.map((y, j) => x * y * f.V[B + i][B + j]))))]; }, pooled = c.fit(cols);
    // expect: what the heroes together say about builds that differ this much. One hero alone is noisy, so it is pulled towards that as far as the noise asks for.
    const raw = HEROES.map((_, i) => { if (same[i]) return { raw: 0, v: 0, expect: 0, ve: 0 }; const e = over(pooled, early[i], 0), x = over(c.fit(cols, i), early[i], skill[i]); return { raw: x[0], v: x[1], expect: e[0], ve: e[1] }; }), use = raw.filter((x) => x.v > 1e-6), w = use.map((x) => 1 / x.v), Q = sum(use.map((x, i) => w[i] * (x.raw - x.expect) ** 2)), tau = use.length > 2 ? Math.max(0, (Q - use.length + 1) / (sum(w) - sum(w.map((x) => x * x)) / sum(w))) : 0;
    const d = [1, -1, 0, 0], full = [pooled.b[B] - pooled.b[B + 1], Math.sqrt(sum(d.map((x, i) => sum(d.map((y, j) => x * y * pooled.V[B + i][B + j])))))];
    return { full, tau, differ: mean(early.filter((_, i) => !same[i]).map((x) => x[0])), h: Object.fromEntries(HEROES.map((h, i) => { const x = raw[i], t = x.v ? tau / (tau + x.v) : 0; return [h, { same: same[i], raw: x.raw, rawSe: Math.sqrt(x.v), mean: x.expect + t * (x.raw - x.expect), se: Math.sqrt(t * x.v + (1 - t) ** 2 * x.ve) }]; })), together: (hs) => { const g = hs.map((h) => raw[HEROES.indexOf(h)]).filter((x) => x.v > 1e-6), u = g.map((x) => 1 / x.v); return [sum(g.map((x, i) => x.raw * u[i])) / sum(u), 1.96 / Math.sqrt(sum(u))]; } }; }) };
}
// Every entrant against the build in the file. The one that is most surely better wins; without one the file keeps its build.
const pm = ([a, b]) => `${a.toFixed(2)} +-${b.toFixed(2)}`, rivals = Array.from({ length: SLOTS + MORE + 1 }, (_, k) => k), first = [Object.fromEntries(HEROES.map((h) => [h, [best[h].build, best[h].build]])), ...rivals.map((k) => Object.fromEntries(HEROES.map((h) => [h, [entrants[h][k]?.build || old[h].build, old[h].build]])))], A = await versus(TEST, HALF, kept ? [first[0]] : first);
const floor = (x) => x.mean - 1.96 * x.se, chosen = kept ? kept.chosen : Object.fromEntries(HEROES.map((h) => { const k = rivals.filter((k) => { const x = A.pairs[k + 1].h[h]; return entrants[h][k] && !x.same && x.raw > 0 && floor(x) > 0; }).sort((a, b) => floor(A.pairs[b + 1].h[h]) - floor(A.pairs[a + 1].h[h]))[0]; return [h, k === undefined ? { kind: old[h].kind, build: old[h].build } : { ...entrants[h][k], k }]; })), changed = HEROES.filter((h) => chosen[h].k !== undefined);
if (!kept) { console.log(`\n${TEST} until ${HALF}, ${A.matches} matches, players keep to ${(100 * A.keep).toFixed(0)}% of a build. Buying everything from an entrant instead of the build in the file: ${rivals.map((k) => pm([A.pairs[k + 1].full[0], 1.96 * A.pairs[k + 1].full[1]])).join(' | ')}`);
for (const h of HEROES) { console.log(`  ${D.heroes[h].name}, in the file: ${old[h].kind}`); rivals.forEach((k) => { const e = entrants[h][k], x = A.pairs[k + 1].h[h]; if (e && !x.same) console.log(`    ${chosen[h].k === k ? 'NEW ' : '    '}${e.kind} ${e.what}${e.mark === null ? '' : ' mark ' + e.mark.toFixed(1)}: ${x.raw.toFixed(1)} +-${(1.96 * x.rawSe).toFixed(1)} -> ${x.mean.toFixed(1)} +-${(1.96 * x.se).toFixed(1)}`); }); }
console.log(`new for ${changed.length} heroes`); fs.writeFileSync(C + '/fresh.json', JSON.stringify({ test: TEST, entrants, chosen })); console.log('stopped before the last days; add --final for the last test'); process.exit(0); }

// ---------- 3. the last test, on days nothing was chosen with ----------
const drop = []; if (OTHER) for (const f of fs.readdirSync(OTHER + '/real').filter(normalFile).filter((f) => Number(f.match(/-(\d+)/)[1]) >= utc(HALF))) for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(OTHER + '/real/' + f)))) drop.push(m.id);
const last2 = Object.assign([Object.fromEntries(HEROES.map((h) => [h, [chosen[h].build, best[h].build]])), Object.fromEntries(HEROES.map((h) => [h, [chosen[h].build, old[h].build]]))], { keep: A.keep }), Z = await versus(HALF, UNTIL, last2, drop), verdict = Z.pairs[1].together(changed);
console.log(`\nLAST TEST ${HALF} until ${UNTIL}, ${Z.matches} matches: the ${changed.length} new builds instead of the ones in the file ${pm(verdict)} points for a player who keeps to ${(100 * A.keep).toFixed(0)}% of a build; buying everything from it ${pm([Z.pairs[1].full[0], 1.96 * Z.pairs[1].full[1]])}`);
fs.writeFileSync(C + '/final.json', JSON.stringify({ verdict, full: Z.pairs[1].full, matches: Z.matches, changed })); if (changed.length && verdict[0] - verdict[1] <= 0) { console.log('not proven better: the file stays as it is'); process.exit(0); }

// ---------- the file ----------
const matches = JSON.parse(fs.readFileSync(S + '/pack/info.json')).matches, last = utc(UNTIL) - 86400;
const one = (x) => Math.round(10 * x) / 10, list = HEROES.map((h) => {
  const { build } = chosen[h], p = chosen[h].kind === 'public' && pub[1].get(h + '|' + build.id) || best[h], b = Z.pairs[0].h[h], mine = chosen[h].kind === 'own';
  // Uncertain: chance, that builds and heroes move from week to week, half of what was taken off for practice, and for an own build also half of its gain.
  const win = base[h] + p.eff + (mine ? b.mean : 0), sure = 1.96 * Math.sqrt(2500 / p.n + drift ** 2 + baseDrift ** 2 + (p.practice / 2) ** 2 + (mine ? b.se ** 2 + (b.mean / 2) ** 2 : 0)), n = mine ? A.count[HEROES.indexOf(h)] + Z.count[HEROES.indexOf(h)] : p.n;
  const why = [...new Set(points(h, build).filter((x) => cost(x[0]) >= 1600 && x[1] > 0).sort((x, y) => y[1] - x[1]).map((x) => x[0]))].slice(0, 4);
  console.log(`${D.heroes[h].name.padEnd(15)} win ${win.toFixed(1)} +-${sure.toFixed(1)} base ${base[h].toFixed(1)} ${(mine ? 'own' : 'public').padEnd(6)} n ${String(n).padStart(6)} easy ${easy[h]} | public ${best[h].b} ${p.eff.toFixed(1)} | own less public ${b.raw.toFixed(1)} +-${(1.96 * b.rawSe).toFixed(1)} -> ${b.mean.toFixed(1)}`);
  return { heroId: h, win: one(win), sure: one(sure), base: one(base[h]), matches: n, unsure: n < 1000 || sure > 4, kind: mine ? 'own' : 'public', easy: easy[h], ...(mine ? { over: { by: one(b.raw), sure: one(1.96 * b.rawSe), id: best[h].b, name: best[h].build.name } } : {}), why, build };
}).sort((a, b) => b.win - a.win || a.heroId - b.heroId);
const data = { made: Math.floor(Date.now() / 1000), patch: PATCH, from: FROM, to: new Date(last * 1000).toISOString().slice(0, 10), matches, list };
fs.writeFileSync(OUT, `// The strongest build of every hero in this patch, best first. Made by sim/strongest.mjs from real matches (deadlock-api.com). Do not edit by hand.
// win: expected win chance in % for an average player, sure: +- points, base: the same hero whatever the build. matches at the top: the ones of which every purchase was read.
// over: how many points an own build won more than the best public one in the last test.
// kind own: made by a computer that tried thousands of builds, and players who bought like it won more on later days. Otherwise the best public build.
(function (g) { const X = {
  made: ${data.made}, patch: '${data.patch}', from: '${data.from}', to: '${data.to}', matches: ${data.matches}, list: [
${list.map((x) => '    ' + JSON.stringify(x)).join(',\n')}
  ] };
  g.DBH_STRONGEST = X; if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);\n`);
console.log(`own ${list.filter((x) => x.kind === 'own').length}, public ${list.filter((x) => x.kind === 'public').length}, unsure ${list.filter((x) => x.unsure).length}`);
