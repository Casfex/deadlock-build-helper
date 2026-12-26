// Finds the strongest build of every hero in the current patch, tests it on days it was not made from, and writes data/strongest.js.
// Usage: node sim/strongest.mjs <data dir>          (after: node sim/matches.mjs <data dir>; about a minute, longer the first time)
//
// 1. Item scores (table.mjs) come from the matches before TEST. An own build takes, for each part of the match, the best items of every
//    price: compared with other items of the SAME price (a dear item is bought by who is doing well), and an item few players of this hero
//    buy has to do better to get in. How many of each price is what players really buy, so the order fits a real income.
// 2. The best public build is picked on the days before PICK2 and its win chance measured on the days after, from the counts of
//    deadlock-api.com (saved in <data dir>/strongest-cache), compared with other players of that hero in the same rank band.
// 3. On the days from TEST on: do players whose purchases look more like the build win more, at equal souls and with the same build loaded?
//    The days until HALF decide own or public, the days after give the numbers. So no number is picked because it happened to be high.
import { normalFile } from './events.mjs'; import { table, learn, HEROES, ITEMS } from './table.mjs';
import fs from 'node:fs'; import os from 'node:os'; import zlib from 'node:zlib'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const r = createRequire(import.meta.url), D = r('../data/game-data.js'), K = { ...r('../data/knowledge.js') }, APP = { ...K, ...r('../data/evidence.js') }, E = r('../js/engine.js'), S = process.argv[2], C = S + '/strongest-cache';
const PATCH = '2026-11-29', utc = (d) => Date.parse(d + 'T00:00:00Z') / 1000, FROM = '2026-11-30', PICK2 = '2026-12-10', TEST = '2026-12-14', HALF = '2026-12-18', UNTIL = '2026-12-22'; // UNTIL: the first day that is left out
const PARTS = Math.max(2, Math.min(8, os.cpus().length - 4)), PRICES = [800, 1600, 3200, 6400], AT = 1500; // looks are compared at 25 minutes
const PLAN = [{ 800: 3, 1600: 3 }, { 1600: 2, 3200: 3 }, { 3200: 1, 6400: 6 }], LEAST = 0.05, KNOWN = 0.5; // items per price for early, mid and late; share of players who buy it at least; points per ln(share / 10%)
const NAMES = [['Early: buy left to right', 'early'], ['Mid: buy left to right', 'mid'], ['Late: buy left to right', 'late']];
const cost = (i) => D.items[i].cost, stageOf = (t) => (t < 720 ? 0 : t < 1200 ? 1 : 2), sum = (v) => v.reduce((a, b) => a + b, 0), mean = (v) => sum(v) / v.length, usable = (i) => D.items[i]?.tier < 5;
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
const LADDER = Array.from({ length: 23 }, (_, i) => 1000 + i * 2000); // up to 45,000 souls, about 40 minutes
/** Names and notes inside a public build are the author's own words: only the items and their order go into the file. */
const plain = (b) => { const n = {}; return { ...b, sections: b.sections.map((s) => { const name = `${s.phase[0].toUpperCase() + s.phase.slice(1)}${s.role === 'core' ? '' : ' options'}`; n[name] = (n[name] || 0) + 1; return { ...s, name: n[name] > 1 ? `${name} ${n[name]}` : name, note: '' }; }) }; };
/** Advice from the first souls to a long match, alone and against a team with a strong lane opponent. */
const works = (b) => { const rich = Array.from({ length: 58 }, (_, i) => 800 * (i + 1)), team = HEROES.filter((h) => h !== b.heroId).slice(0, 6).map((heroId, i) => ({ heroId, fed: i === 0 ? 2 : i === 1 ? 1 : 0, lane: i === 0 }));
  return [{}, { know: APP, set: () => ({ enemies: team }) }].every((o) => { const x = replay(b, rich, o); return x.stuck < 0 && x.over <= 0 && x.actives <= 4; }); };

// ---------- the work that is split over processes ----------
if (process.env.PART) {
  const me = Number(process.env.PART), out = { use: {}, n: {}, test: [], cut: Infinity, late: Infinity, matches: 0, first: Infinity, last: 0, b: [] }, files = fs.readdirSync(S + '/real').filter(normalFile).filter((f) => Number(f.match(/-(\d+)/)[1]) < utc(UNTIL)).filter((_, i) => i % PARTS === me);
  const job = process.env.JOB ? JSON.parse(fs.readFileSync(process.env.JOB)) : null, stop = Date.now() + 30000, TIMES = [180, 360, 540, 720, 900, 1200, 1500, 1800, 2100]; let k = 0;
  for (const f of files) { const day = Number(f.match(/-(\d+)/)[1]); if (job && day < utc(HALF)) continue; if (job && Date.now() > stop) break;
    for (const m of JSON.parse(zlib.gunzipSync(fs.readFileSync(S + '/real/' + f)))) { if (m.p.length !== 12) continue;
      if (!job) { out.matches++; out.first = Math.min(out.first, day); out.last = Math.max(out.last, day); if (day >= utc(TEST)) out.cut = Math.min(out.cut, m.id); if (day >= utc(HALF)) out.late = Math.min(out.late, m.id);
        const at = m.p.map((p) => p.s.find((x) => x[0] === AT)?.[1]), full = m.len > AT + 60 && at.every(Boolean);
        for (const [i, p] of m.p.entries()) {
          if (day < utc(TEST)) { const n = (out.n[p.h] ??= [0, 0, 0]), u = (out.use[p.h] ??= [{}, {}, {}]); n[0]++; if (m.len > 900) n[1]++; if (m.len > AT) n[2]++; for (const [t, id] of p.i) if (usable(id)) u[stageOf(t)][id] = (u[stageOf(t)][id] || 0) + 1; } else if (full) {
            const w = [...new Set(p.i.filter((x) => x[0] <= AT && usable(x[1])).map((x) => x[1]))]; if (w.length < 6) continue; let us = 0, them = 0; m.p.forEach((q, j) => { if (q.t === p.t) us += at[j]; else them += at[j]; });
            out.test.push([m.id, day >= utc(HALF) ? 1 : 0, p.h, p.b || 0, m.win === p.t ? 1 : 0, Math.round(1e4 * Math.log(us / them)) / 1e4, Math.round(1e4 * Math.log(at[i] * 6 / them)) / 1e4, w]); } }
        continue; }
      // Both builds at the real income of one player of this match, judged with item scores of these same later days.
      if (m.len < 2160 || k++ % 3) continue; const i = k % 12, p = m.p[i], B = job.builds[p.h], J = job.judge, steps = TIMES.map((t) => m.p.map((q) => q.s.find((x) => x[0] === t)?.[1])); if (!B || steps.some((x) => !x.every(Boolean))) continue;
      const foes = m.p.map((q, j) => [q, j]).filter(([q]) => q.t !== p.t), value = (id, t, flat) => (J.own[p.h]?.[id] || 0) + (J.when[stageOf(t)][p.h]?.[id] || 0) + sum(foes.map(([q]) => J.foe[q.h]?.[id] || 0)) - (flat ? J.usual[p.h][stageOf(t)][cost(id)] || 0 : 0);
      const mark = (list) => [0, 1].map((flat) => sum(list.map(([q, id]) => cost(id) * value(id, TIMES[q], flat))) / sum(list.map(([, id]) => cost(id)))), income = steps.map((x) => x[i]);
      const enemies = (q) => { const w = steps[q], all = mean(w); return { enemies: foes.map(([x, j]) => ({ heroId: x.h, lane: x.lane === p.lane, fed: w[j] >= all * 1.35 && w[j] >= all + 1500 ? 2 : w[j] >= all * 1.15 && w[j] >= all + 500 ? 1 : 0 })) }; };
      const row = B.flatMap((b) => [replay(b, income).list, replay(b, income, { know: { ...K, ...job.know }, set: enemies }).list]); if (row.some((x) => !x.length)) continue; out.b.push([p.h, ...row.flatMap(mark)]); } }
  fs.writeFileSync(`${C}/part-${me}.json`, JSON.stringify(out)); process.exit(0);
}
const split = async (env = {}) => { await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((ok, no) => { const p = spawn(process.execPath, ['--max-old-space-size=3000', fileURLToPath(import.meta.url), S], { env: { ...process.env, ...env, PART: String(i) }, stdio: 'inherit' }); try { os.setPriority(p.pid, 10); } catch { /* not important */ } p.on('close', (c) => (c ? no(new Error('part ' + i)) : ok())); })));
  return Array.from({ length: PARTS }, (_, i) => { const f = `${C}/part-${i}.json`, x = JSON.parse(fs.readFileSync(f)); fs.unlinkSync(f); return x; }); };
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
const best = {}; for (const h of HEROES) { for (const x of [...pub[0].values()].filter((y) => y.h === h && y.n >= 4000 && pub[1].get(h + '|' + y.b)?.n >= 2000).sort((a, b) => b.eff - a.eff).slice(0, 12)) {
  const raw = (await api('build-' + x.b, `builds?only_latest=true&build_id=${x.b}`))[0], b = raw && plain(E.normalizeBuild(raw, D)); if (b && b.heroId === h && b.id === x.b && coreOf(b).length >= 10 && works(b)) { best[h] = { ...pub[1].get(h + '|' + x.b), build: b }; break; } } if (!best[h]) throw new Error('no public build loads for ' + D.heroes[h].name); }
// Every hero whatever the build, for an average player: the same spread over practice for each hero. easy: how much less newcomers lose than on other heroes.
const NEW = [0, 10], VET = [40, 160], seen = await api('hs-0-all', `analytics/hero-stats?${days[0]}&hero_matches_total_buckets=0,5,10,20,40,80,160,320`, true), now = await api('h-1', `analytics/hero-stats?${days[1]}`), base = {}, easy = {}, moves = [];
{ const tot = {}, H = {}; for (const x of seen || []) { (tot[x.bucket] ??= [0, 0])[0] += x.matches; tot[x.bucket][1] += x.wins; (H[x.hero_id] ??= {})[x.bucket] = [x.matches, x.wins]; }
  const all = sum(Object.values(tot).map((x) => x[0])), part = (m, [a, b]) => { const v = Object.entries(m).filter(([k]) => k >= a && k < b).map((x) => x[1]), n = sum(v.map((x) => x[0])); return [sum(v.map((x) => x[1])) / n, n]; }, gap = (m) => { const a = part(m, VET), b = part(m, NEW); return [100 * (a[0] - b[0]), 50 * Math.sqrt(1 / a[1] + 1 / b[1])]; }, drop = {};
  for (const h of HEROES) { const x = now.find((y) => y.hero_id === h), raw = 100 * x.wins / x.matches, m = H[h]; let off = 0; if (m) { const n = sum(Object.values(m).map((y) => y[0])); const was = 100 * sum(Object.values(m).map((y) => y[1])) / n; moves.push(raw - was); off = 100 * sum(Object.entries(tot).map(([k, y]) => y[0] / all * (m[k] ? m[k][1] / m[k][0] : was / 100))) - was;
      if ((m[320]?.[0] || 0) / n > 0.005) drop[h] = gap(m); } base[h] = raw + off; } // a hero that is new itself has no veterans to compare with
  const typical = mean(Object.values(drop).map((x) => x[0])); for (const h of HEROES) easy[h] = drop[h] && 1.96 * drop[h][1] < 1 ? Math.round(10 * (typical - drop[h][0])) / 10 : null; }
const baseDrift = moves.length ? Math.sqrt(mean(moves.map((x) => x * x)) / 2) : 1;
console.log(`builds move ${drift.toFixed(2)} points between the two periods, heroes ${baseDrift.toFixed(2)}`);

// ---------- 1. item scores and own builds ----------
const [parts, T] = await Promise.all([split(), table(S)]), cut = Math.min(...parts.map((x) => x.cut)), late = Math.min(...parts.map((x) => x.late)) /* match numbers go up with time */, use = {}, players = {}, last = Math.max(...parts.map((x) => x.last)), matches = sum(parts.map((x) => x.matches));
for (const x of parts) for (const h in x.use) { players[h] = (players[h] || [0, 0, 0]).map((v, i) => v + x.n[h][i]); const u = (use[h] ??= [{}, {}, {}]); x.use[h].forEach((m, s) => { for (const i in m) u[s][i] = (u[s][i] || 0) + m[i]; }); }
const NI = ITEMS.length, pack = (a, c, least) => Object.fromEntries(HEROES.map((h, k) => [h, Object.fromEntries(ITEMS.map((i, j) => [i, a[k * NI + j], c[k * NI + j]]).filter((x) => x[2] >= least).map(([i, v]) => [i, v]))]));
const scores = (test) => { const M = learn(T, test, { ownVar: 3, foeVar: 0.1 }), V = { own: pack(M.own, M.cnt, 300), foe: pack(M.foe, M.fc, 1500), when: M.when.map((w) => pack(w, M.cnt, 300)) };
  V.usual = Object.fromEntries(HEROES.map((h) => [h, [0, 1, 2].map((s) => Object.fromEntries(PRICES.map((c) => { let a = 0, n = 0; for (const i in use[h][s]) if (cost(i) === c && V.own[h][i] !== undefined) { n += use[h][s][i]; a += use[h][s][i] * (V.own[h][i] + V.when[s][h][i]); } return [c, n ? a / n : 0]; })))])); return V; };
const V = scores((q) => T.match[q] < cut), score = (h, i, s) => V.own[h][i] + V.when[s][h][i] - V.usual[h][s][cost(i)], bought = (h, i, s) => (use[h][s][i] || 0) / players[h][s];
function compose(h) {
  const all = ITEMS.filter((i) => V.own[h][i] !== undefined), rank = (i, s) => score(h, i, s) + KNOWN * Math.log(Math.max(0.001, bought(h, i, s)) / 0.1), got = [], sections = []; let active = 0;
  const pick = (s, c, n) => { const out = []; for (const i of all.filter((x) => cost(x) === c && bought(h, x, s) >= LEAST).sort((a, b) => rank(b, s) - rank(a, s))) { if (out.length >= n) break; if (got.some((g) => tree(g).has(i))) continue; // never a part of what you have
    const eaten = [...tree(i)].filter((x) => x !== i && got.includes(x) && D.items[x].active).length; if (D.items[i].active && active - eaten >= 4) continue; active += (D.items[i].active ? 1 : 0) - eaten; got.push(i); out.push(i); } return out; };
  PLAN.forEach((plan, s) => sections.push({ name: NAMES[s][0], note: '', phase: NAMES[s][1], role: 'core', max: null, min: 0, ordered: true, items: PRICES.flatMap((c) => pick(s, c, plan[c] || 0)) }));
  // Answers: for every threat the two items that do best on this hero, so the advice still has something to choose from.
  const have = closure(got), extra = [[], []]; for (const t of Object.values(K.threats)) for (const s of [1, 2]) { const i = t.items.filter((x) => usable(x) && V.own[h][x] !== undefined && !have.has(x) && !got.some((g) => tree(x).has(g)) && (s === 1 ? [1600, 3200] : [3200, 6400]).includes(cost(x)) && bought(h, x, s) >= 0.02 && score(h, x, s) > -1.5).sort((a, b) => rank(b, s) - rank(a, s)).find((x) => !extra.flat().includes(x)); if (i) extra[s - 1].push(i); }
  extra.forEach((items, s) => { if (items.length) sections.push({ name: s ? 'Late answers' : 'Answers', note: 'Only when the enemy team asks for it.', phase: s ? 'late' : 'mid', role: 'situational', max: null, min: 0, ordered: false, items }); });
  return { id: -h, name: `${D.heroes[h].name}: strongest items`, heroId: h, source: 'builtin', sections };
}
const own = Object.fromEntries(HEROES.map((h) => [h, compose(h)])); for (const h of HEROES) if (!works(own[h])) throw new Error('own build gets stuck: ' + D.heroes[h].name);

// ---------- 2. do players who buy like this win more? ----------
/** Least squares within groups, uncertainty per match. X: rows of columns. Gives b and the covariance. */
function fit(rows, group, x) {
  const N = x(rows[0]).length, g = new Map(), X = rows.map((q) => [...x(q), q[4]]); rows.forEach((q, i) => { const k = group(q); let a = g.get(k); if (!a) g.set(k, a = new Float64Array(N + 2)); X[i].forEach((v, j) => { a[j] += v; }); a[N + 1]++; });
  rows.forEach((q, i) => { const a = g.get(group(q)); for (let j = 0; j <= N; j++) X[i][j] -= a[j] / a[N + 1]; }); const A = Array.from({ length: N }, (_, i) => { const l = new Float64Array(2 * N); l[N + i] = 1; return l; }), c = new Float64Array(N);
  for (const v of X) for (let i = 0; i < N; i++) { c[i] += v[i] * v[N]; for (let j = 0; j < N; j++) A[i][j] += v[i] * v[j]; }
  for (let i = 0; i < N; i++) { const d = A[i][i]; for (let j = 0; j < 2 * N; j++) A[i][j] /= d; for (let k = 0; k < N; k++) if (k !== i) { const f = A[k][i]; for (let j = 0; j < 2 * N; j++) A[k][j] -= f * A[i][j]; } }
  const I = A.map((l) => [...l.slice(N)]), b = I.map((l) => sum(l.map((v, j) => v * c[j]))), per = new Map(); X.forEach((v, i) => { let e = v[N]; for (let j = 0; j < N; j++) e -= b[j] * v[j]; let q = per.get(rows[i][0]); if (!q) per.set(rows[i][0], q = new Float64Array(N)); for (let j = 0; j < N; j++) q[j] += e * v[j]; });
  const Z = Array.from({ length: N }, () => new Float64Array(N)); for (const q of per.values()) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) Z[i][j] += q[i] * q[j]; const L = I.map((l) => Z[0].reduce((o, _, j) => { o[j] = sum(l.map((v, k) => v * Z[k][j])); return o; }, []));
  return { b, V: L.map((l) => I.map((m) => sum(m.map((v, j) => v * l[j])))) };
}
const said = (f, i) => `${(100 * f.b[i]).toFixed(1)} +-${(196 * Math.sqrt(f.V[i][i])).toFixed(1)}`, rows = parts.flatMap((x) => x.test), sets = Object.fromEntries(HEROES.map((h) => [h, [closure(coreOf(own[h])), closure(coreOf(best[h].build))]]));
for (const q of rows) { q.s = sets[q[2]].map((s) => share(q[7], s)); q.x = [q.s[0], q.s[1], q[5], q[6], ...PRICES.map((c) => q[7].filter((i) => cost(i) === c).length)]; }
const HALVES = [rows.filter((q) => !q[1]), rows.filter((q) => q[1])], hero = (q) => q[2], loaded = (q) => q[2] * 1e8 + q[3];
console.log(`\n(a) OUTCOMES, ${rows.length} players in ${new Set(rows.map((q) => q[0])).size} held-out matches. Points of win chance for buying 100% from the build instead of 0%, until 25 minutes, at equal souls:`);
for (const [t, g] of [['all held-out days', rows], [`${TEST} until ${HALF}`, HALVES[0]], [`from ${HALF}`, HALVES[1]]]) { const a = fit(g, hero, (q) => [q.x[0], ...q.x.slice(2)]), b = fit(g, hero, (q) => q.x.slice(1)), c = fit(g, hero, (q) => q.x), d = fit(g, loaded, (q) => q.x); console.log(`  ${t}: own ${said(a, 0)}, public ${said(b, 0)} | together: own ${said(c, 0)}, public ${said(c, 1)} | same loaded build: own ${said(d, 0)}, public ${said(d, 1)}`); }
// What that means for following one build instead of the other: only the items that differ count, and players follow a build for a part (keep).
const until = (b) => replay(b, LADDER.filter((x) => x <= 25000)).list.map((x) => x[1]), keep = mean(rows.filter((q) => q[3] === best[q[2]].b).map((q) => q.s[1]));
const gains = HALVES.map((g) => { const weights = (h) => [keep * (1 - share(until(best[h].build), sets[h][0])), -keep * (1 - share(until(own[h]), sets[h][1]))];
  const over = (a, f) => [100 * (a[0] * f.b[0] + a[1] * f.b[1]), 1e4 * (a[0] ** 2 * f.V[0][0] + 2 * a[0] * a[1] * f.V[0][1] + a[1] ** 2 * f.V[1][1])], all = fit(g, loaded, (q) => q.x);
  // expect: what the heroes together say about builds that differ this much. One hero alone is noisy, so it is pulled towards that as far as the noise asks for.
  const raw = HEROES.map((h) => { const a = weights(h), e = over(a, all), x = over(a, fit(g.filter((q) => q[2] === h), loaded, (q) => q.x)); return { raw: x[0], v: x[1], expect: e[0], ve: e[1] }; });
  const w = raw.map((x) => (x.v > 0.01 ? 1 / x.v : 0)), Q = sum(raw.map((x, i) => w[i] * (x.raw - x.expect) ** 2)), tau = Math.max(0, (Q - w.filter(Boolean).length + 1) / (sum(w) - sum(w.map((x) => x * x)) / sum(w))), m = mean(raw.map((x) => x.expect)), vm = mean(raw.map((x) => Math.sqrt(x.ve))) ** 2;
  return { m, vm, tau, h: Object.fromEntries(HEROES.map((h, i) => { const x = raw[i], k = tau ? tau / (tau + x.v) : 0; return [h, { raw: x.raw, rawSe: Math.sqrt(x.v), expect: x.expect, mean: x.expect + k * (x.raw - x.expect), se: Math.sqrt(k * x.v + (1 - k) ** 2 * x.ve) }]; })) }; });
gains.forEach((g, i) => console.log(`  following own instead of public (players keep to ${(100 * keep).toFixed(0)}% of a build), ${i ? 'later' : 'first'} half: ${g.m.toFixed(2)} +-${(1.96 * Math.sqrt(g.vm)).toFixed(2)} points, real spread between heroes ${Math.sqrt(g.tau).toFixed(2)}`));

// ---------- 3. both builds at real incomes, judged with the item scores of the later days ----------
const J = scores((q) => T.match[q] >= late), file = C + '/job.json'; fs.writeFileSync(file, JSON.stringify({ builds: Object.fromEntries(HEROES.map((h) => [h, [own[h], best[h].build]])), judge: J, know: { own: V.own, foe: V.foe, when: V.when } }));
const played = (await split({ JOB: file })).flatMap((x) => x.b); fs.unlinkSync(file); const line = (a, b) => { const d = played.map((x) => x[a] - x[b]), m = mean(d); return `${m.toFixed(2)} +-${(1.96 * Math.sqrt(mean(d.map((x) => (x - m) ** 2)) / d.length)).toFixed(2)}`; };
console.log(`\n(b) SCORES, ${played.length} players of held-out matches, own less public build, points per item: left to right ${line(1, 5)}, compared with items of the same price ${line(2, 6)} | with the advice of the app ${line(3, 7)}, same price ${line(4, 8)}`);

// ---------- the choice and the file ----------
const one = (x) => Math.round(10 * x) / 10, list = HEROES.map((h) => {
  const p = best[h], a = gains[0].h[h], b = gains[1].h[h], mine = a.raw > 0 && a.mean - 1.96 * a.se > 0, build = mine ? own[h] : { ...p.build, name: `${D.heroes[h].name}: best public build` };
  // Uncertain: chance, that builds and heroes move from week to week, half of what was taken off for practice, and for an own build also half of its gain.
  const win = base[h] + p.eff + (mine ? b.mean : 0), sure = 1.96 * Math.sqrt(2500 / p.n + drift ** 2 + baseDrift ** 2 + (p.practice / 2) ** 2 + (mine ? b.se ** 2 + (b.mean / 2) ** 2 : 0)), n = mine ? rows.filter((q) => q[2] === h).length : p.n;
  const why = [...new Set(build.sections.filter((s) => s.role === 'core').flatMap((s) => s.items.filter((i) => usable(i) && cost(i) >= 1600 && V.own[h][i] !== undefined).map((i) => [i, score(h, i, ['early', 'mid', 'late'].indexOf(s.phase))])).filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1]).map((x) => x[0]))].slice(0, 4);
  console.log(`${D.heroes[h].name.padEnd(15)} win ${win.toFixed(1)} +-${sure.toFixed(1)} base ${base[h].toFixed(1)} ${(mine ? 'own' : 'public').padEnd(6)} n ${String(n).padStart(6)} easy ${easy[h]} | public ${p.b} ${p.eff.toFixed(1)} practice ${p.practice.toFixed(1)} | own-public first half ${a.raw.toFixed(1)} +-${(1.96 * a.rawSe).toFixed(1)} -> ${a.mean.toFixed(1)} +-${(1.96 * a.se).toFixed(1)}, later ${b.raw.toFixed(1)} -> ${b.mean.toFixed(1)}`);
  return { heroId: h, win: one(win), sure: one(sure), base: one(base[h]), matches: n, unsure: n < 1000 || sure > 4, kind: mine ? 'own' : 'public', easy: easy[h], why, build };
}).sort((a, b) => b.win - a.win || a.heroId - b.heroId);
// Did the choice hold? The heroes that got an own build, only their own players, on days that had no part in it.
for (const kind of ['own', 'public']) { const g = list.filter((x) => x.kind === kind).map((x) => gains[1].h[x.heroId]).filter((x) => x.rawSe > 0.1), w = g.map((x) => 1 / x.rawSe ** 2); if (g.length) console.log(`later half, heroes that got ${kind}: own less public ${(sum(g.map((x, i) => x.raw * w[i])) / sum(w)).toFixed(2)} +-${(1.96 / Math.sqrt(sum(w))).toFixed(2)}`); }
const data = { made: Math.floor(Date.now() / 1000), patch: PATCH, from: FROM, to: new Date(last * 1000).toISOString().slice(0, 10), matches, list };
fs.writeFileSync(new URL('../data/strongest.js', import.meta.url), `// The strongest build of every hero in this patch, best first. Made by sim/strongest.mjs from real matches (deadlock-api.com). Do not edit by hand.
// win: expected win chance in % for an average player, sure: +- points, base: the same hero whatever the build. matches at the top: the ones of which every purchase was read.
// kind own: made from the item scores of older days, and players who bought like it won more on later days. Otherwise the best public build.
(function (g) { const X = {
  made: ${data.made}, patch: '${data.patch}', from: '${data.from}', to: '${data.to}', matches: ${data.matches}, list: [
${list.map((x) => '    ' + JSON.stringify(x)).join(',\n')}
  ] };
  g.DBH_STRONGEST = X; if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);\n`);
console.log(`own ${list.filter((x) => x.kind === 'own').length}, public ${list.filter((x) => x.kind === 'public').length}, unsure ${list.filter((x) => x.unsure).length}`);
