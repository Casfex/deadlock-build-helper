// Looks ahead: which purchases, in which order and at which moment, make you strongest over the next 25 minutes?
// Every item earns its worth (data/plan.js: win chance, kills, damage and souls, per hero and moment, plus a little for the enemies) from the moment you can pay
// it. The search keeps the best few plans at every step, inside the rules of your build. The plan of the last look stays until a new one is clearly better.
// Only used while the app watches a match, because it needs the time and everybody's souls. Otherwise js/engine.js advises by itself.
// Tested on days it had not learned from: numbers in README.md, "Looking ahead".
(function (g) {
  const TAU = 1200, HORIZON = 1500, STEP = 30, STEPS = HORIZON / STEP; // seconds: how fast later counts less, how far it looks, in steps of
  const DEPTH = 6, WIDTH = 8, FIRST = 2; // purchases ahead, plans kept per step, plans kept per first purchase
  const FOE = 0.67; // the part of the numbers against enemies that held on new days
  const FOE_COUNTER = 3; // for counters the enemies weigh more than how good an item always is: just as much win chance, but 46% the same counters in two matches instead of 75%
  const STICK = 0.8; // points a new plan has to be better before the advice changes
  const NAMED = 1.6; // points a plan may be worth less when it starts with an item from "Early Game", "Mid Game" or "Late Game" instead of one from a part without a moment ("Category 4")
  const COUNTERS = 0.15, IN_A_ROW = 1; // while core items are left: at most this share of all purchases, one is always fine, and never two in a row
  const SELL_COST = 45; // points lost for every soul lost by selling, times the average souls
  const IDLE = 0.5, CHEAP = 1600; // with all 12 slots full: points for every 1,000 souls the next swap puts to use instead of leaving them unspent, for selling an item up to this price, while no upgrade of what you own would do that too
  const MARGIN = 90; // seconds you must be able to pay an item before the time in the title of its section is over, to start advising it
  const DEAR = 3200, DEAR_FROM = 12000; // a counter above this only from so many souls spent, while core items are left
  const ASK = [3200, 12000]; // souls spent from which a section that asks for a minimum gets it: early, mid. Late: after two late core items, or all of them when the build has fewer
  const SOON = 240; // or this many seconds before the time in its title is over
  const RARE = 3, KNOWN = 20; // leaves out what fewer than 3% of the players of your hero own then; what more of them own gets up to one point extra
  const MID = 3200, LATE = 9600, ACTIVES = 4, DEAREST = 6400;
  const PHASE = { early: 0, mid: 1, late: 2 };

  /** The table of data/plan.js, ready to use. */
  function ready(j) {
    return { ...j, own: Float32Array.from(j.own, (x) => x / 10), foe: Float32Array.from(j.foe, (x) => x / 100) };
  }

  const line = (points, x) => {
    let k = 0;
    while (k + 2 < points.length && points[k + 1][0] <= x) k++;
    const [a, b] = points[k], [c, d] = points[k + 1];
    return b + (d - b) * (x - a) / (c - a);
  };
  /** The second of the match at which players have this many souls on average, for when the app does not know when the match started. */
  function secondOf(T, souls) {
    let sec = 60;
    while (sec < 3600 && line(T.curve, sec) < souls) sec += 10;
    return sec;
  }

  /** advise(state, { sec, souls, purse, mean, foes: [heroId] }) => { id, sell, plan: [item ids], asked }, { hold: true } when keeping what you have is best,
   *  or null when it can not tell. asked = the number of the section that asks for this item by its minimum. */
  function makePlanner(T, items, asking = true) {
    const NI = T.items.length, NA = T.at.length, ix = new Map(T.items.map((id, i) => [id, i]));
    const it = T.items.map((id) => items[id] || { cost: Infinity }); // gone from the game: too dear to ever be advised
    const cost = it.map((x) => x.cost), act = it.map((x) => x.active === true), rowOf = new Map(T.heroes.map((h, i) => [h, i]));
    const parts = it.map((x) => (x.components || []).map((c) => ix.get(c)).filter((c) => c >= 0));
    const tree = it.map((_, i) => { const all = new Set(), walk = (x) => { for (const c of parts[x]) if (!all.has(c)) { all.add(c); walk(c); } }; walk(i); return [...all]; });
    const OWN = new Uint8Array(NI), SUB = new Uint8Array(NI), SOLD = new Uint8Array(NI);
    const momentOf = (sec) => { let a = 0; while (a + 1 < NA && T.at[a + 1] <= sec) a++; return a; };
    // How much every step counts, and how much is still to come from a step on.
    const weight = new Float64Array(STEPS + 1), left = new Float64Array(STEPS + 2);
    let sum = 0;
    for (let k = 0; k < STEPS; k++) { weight[k] = Math.exp(-(k + 0.5) * STEP / TAU); sum += weight[k]; }
    for (let k = 0; k < STEPS; k++) weight[k] /= sum;
    for (let k = STEPS - 1; k >= 0; k--) left[k] = left[k + 1] + weight[k];
    const phaseAt = (spent) => (spent < MID ? 0 : spent < LATE ? 1 : 2);

    function search(st, c, rare) {
      const h = rowOf.get(st.build.heroId);
      if (h === undefined) return null;
      const now = c.sec, core = new Uint8Array(NI), corePhase = new Uint8Array(NI).fill(9), otherPhase = new Uint8Array(NI).fill(9), named = new Uint8Array(NI), listed = [], sections = [];
      st.build.sections.forEach((s, at) => {
        const phase = PHASE[s.phase] ?? 1, isCore = s.role === 'core', its = [];
        for (const id of s.items) {
          const i = ix.get(id);
          if (i === undefined || cost[i] > DEAREST) continue;
          if (!listed.includes(i)) listed.push(i);
          its.push(i);
          if (isCore) { core[i] = 1; corePhase[i] = Math.min(corePhase[i], phase); } else otherPhase[i] = Math.min(otherPhase[i], s.until ? 0 : phase);
        }
        sections.push({ ordered: isCore && s.ordered, core: isCore, phase, max: s.max > 0 ? s.max : 0, min: s.min || 0, its, at, until: !isCore && s.until ? s.until * 60 : Infinity });
      });
      const lateNeeded = Math.min(2, new Set(sections.flatMap((s) => (s.core && s.phase === 2 ? s.its : []))).size); // core items of the late part before its minimums count
      const timed = sections.filter((s) => s.until < Infinity);
      const limits = sections.filter((s) => s.max), taken = (s, own) => own.filter((o) => s.its.includes(o) || tree[o].some((p) => s.its.includes(p))).length;
      const known = (list) => (list || []).map((id) => ix.get(id)).filter((i) => i !== undefined);
      const own0 = known(st.owned), sold0 = known(st.sold), banned = new Set(known(st.skipped));
      for (const o of sold0) { banned.add(o); for (const p of tree[o]) banned.add(p); }
      const cands = listed.filter((i) => !banned.has(i));
      // Named: in a main part that says when, and that is not full yet ("pick 1").
      sections.forEach((s, k) => { if (s.core && !st.build.sections[k].extra && !(s.max && taken(s, [...own0, ...sold0]) >= s.max)) for (const i of s.its) named[i] = 1; });

      // Money: what comes in follows the usual curve, scaled halfway to how rich you are now.
      const usual = line(T.curve, now), ratio = Math.sqrt(Math.max(0.3, Math.min(3, c.souls / usual))), income = new Float64Array(STEPS + 1);
      for (let k = 1; k <= STEPS; k++) income[k] = (line(T.curve, now + k * STEP) - usual) * ratio;
      /** The step at which you can have paid this much from now on. */
      const when = (x) => {
        const need = x - c.purse;
        if (need <= 0) return 0;
        if (income[STEPS] <= need) return STEPS + 1;
        let b = 1;
        while (income[b] < need) b++;
        return b - 1 + (need - income[b - 1]) / (income[b] - income[b - 1]);
      };

      // rest(i)[k]: what item i still earns from step k to the horizon.
      const memo = new Array(NI), soon = (k) => momentOf(now + k * STEP + 300);
      const rest = (i) => {
        if (memo[i]) return memo[i];
        const r = memo[i] = new Float64Array(STEPS + 2), foe = [0, 0, 0];
        for (let p = 0; p < 3; p++) for (const e of c.foes) { const q = rowOf.get(e); if (q !== undefined) foe[p] += T.foe[(q * 3 + p) * NI + i] * (core[i] ? FOE : FOE_COUNTER); }
        for (let k = STEPS - 1; k >= 0; k--) {
          const sec = now + (k + 0.5) * STEP, a = momentOf(sec), part = a + 1 < NA && sec > T.at[a] ? (sec - T.at[a]) / (T.at[a + 1] - T.at[a]) : 0, at = (h * NA + a) * NI + i;
          let v = T.own[at];
          if (part) v += (T.own[at + NI] - v) * part;
          r[k] = r[k + 1] + (v + foe[a < 3 ? 0 : a < 5 ? 1 : 2] + Math.min(1, T.use[at] / KNOWN)) * weight[k];
        }
        return r;
      };
      const from = (r, t) => { if (t >= STEPS) return 0; const k = Math.floor(t); return r[k] + (r[k + 1] - r[k]) * (t - k); };
      const loss = SELL_COST / Math.max(2000, c.mean), slotsNow = st.slots || 9, most = st.actives || ACTIVES, keeps = known(st.keep);
      // The purchase you are told to do now counts with the slots that are open now: nobody can be sure when the next one opens.
      const slotsAt = (t, first) => (first || t < 1 ? slotsNow : Math.max(slotsNow, Math.min(12, 9 + Math.floor((c.souls + income[Math.min(STEPS, Math.floor(t))]) / 9000))));

      const bought = known((st.history || []).map((x) => x.itemId));
      let row = 0;
      for (let k = bought.length - 1; k >= 0 && !core[bought[k]]; k--) row++;
      // The item you were promised: it may stay, also when the rules would no longer start with it.
      const promised = known(st.plan).find((i) => !own0.includes(i) && !own0.some((o) => tree[o].includes(i)));

      /** Every purchase that can follow a plan. */
      function expand(n, out) {
        const own = n.own, keep = n.up ? -1 : promised, gone = [];
        let actives = 0, give = null, shut = null, coreLeft = false, first = 9;
        for (const o of own) { OWN[o] = 1; for (const p of tree[o]) SUB[p] = 1; if (act[o]) actives++; }
        // What was sold on the way does not come back.
        for (let m = n; m.up; m = m.up) if (m.sold >= 0) { gone.push(m.sold); SOLD[m.sold] = 1; for (const p of tree[m.sold]) SOLD[p] = 1; }
        const recent = []; // the last two purchases, also those of the plan itself: these are not sold again
        for (let m = n; m.up && recent.length < 2; m = m.up) recent.push(m.i);
        for (let k = bought.length - 1; k >= 0 && recent.length < 2; k--) recent.push(bought[k]);
        for (const s of limits) if (taken(s, s.core ? [...own, ...sold0, ...gone] : own) >= s.max) (shut = shut || []).push(s);
        const at = now + n.t * STEP, room = (i, sec = at) => (!shut && !timed.length) || sections.some((s) => s.its.includes(i) && !(shut && shut.includes(s)) && s.until > sec); // one section has to allow it, by its maximum and by its time
        for (const i of cands) if (core[i] && !OWN[i] && !SUB[i] && !SOLD[i] && room(i)) { coreLeft = true; first = Math.min(first, corePhase[i]); }
        const phase = phaseAt(n.spent), upTo = Math.max(phase, first === 9 ? 2 : first);
        // Sections beside the core that ask for a minimum, when their moment is there: then the choice is only which item of that section.
        const due = (s) => !s.core && s.min && at < s.until && (at >= s.until - SOON || (s.phase < 2 ? n.spent >= ASK[s.phase] : phase === 2 && (!coreLeft || sections.reduce((a, x) => a + (x.core && x.phase === 2 ? taken(x, own) : 0), 0) >= lateNeeded)))
          && taken(s, [...own, ...sold0, ...gone]) < s.min;
        const usesOf = (i) => tree[i].filter((p) => OWN[p] && !(SUB[p] && tree[i].some((q) => OWN[q] && tree[q].includes(p)))); // a part of a part you own stays
        /** What buying i takes: the parts it uses, what has to be sold for it (-1 = nothing), and when you can pay it. full = nothing can make room. */
        const deal = (i) => {
          const uses = usesOf(i);
          let back = 0, used = 0, usedActive = 0, sold = -1;
          for (const p of uses) { back += cost[p]; used++; if (act[p]) usedActive++; }
          let x = n.x + cost[i] - back, t = when(x);
          const tooActive = act[i] && actives - usedActive >= most;
          if (tooActive || own.length - used >= slotsAt(t, !n.up)) {
            if (!give) { const l = loss * left[Math.floor(n.t)] / 2; give = own.filter((o) => !keeps.includes(o)).map((o) => [from(rest(o), n.t) + l * cost[o], o]).sort((a, b) => a[0] - b[0]); }
            // Never for something that costs the same or less, and never what you bought just now: both only throw souls away.
            const spare = give.find(([, o]) => (!tooActive || act[o]) && !tree[i].includes(o) && cost[o] < cost[i] && !recent.includes(o));
            if (!spare) return { uses, back, sold, x, t, full: true };
            sold = spare[1]; x -= cost[sold] / 2; t = when(x);
          }
          return { uses, back, sold, x, t, full: false };
        };
        const never = (o) => { // hardly anybody owns it by the time you can pay it
          const t = Math.max(n.t, deal(o).t);
          return rare && (t >= STEPS || T.use[(h * NA + soon(Math.floor(t))) * NI + o] < rare);
        };
        /** Is there still an upgrade to spend souls on: of the item to sell, or a better one of anything else you own? */
        const upgrade = (sold) => cands.some((o) => !OWN[o] && !SUB[o] && !SOLD[o] && room(o) && room(o, now + Math.max(n.t, deal(o).t) * STEP + MARGIN) && (tree[o].includes(sold) || (!never(o) && usesOf(o).length > 0 && rest(o)[0] > usesOf(o).reduce((a, p) => a + rest(p)[0], 0))));
        const must = asking ? sections.filter(due) : [], had = out.length;
        const pass = (only) => { for (const i of cands) {
          if (OWN[i] || SUB[i] || SOLD[i] || !room(i)) continue;
          const wants = must.filter((s) => s.its.includes(i));
          if (only && !wants.length) continue; // not even the promised item goes before what the build asks for now
          const asks = wants.length ? wants.find((s) => now + Math.max(n.t, deal(i).t) * STEP < s.until) : undefined; // too late to pay it: then the section can not ask for it
          if (only && !asks) continue;
          const counter = !core[i], stays = i === keep;
          const inTime = timed.some((s) => s.its.includes(i) && s.until > at); // "get 1 if sub 18 mins": only when it is worth it, but nothing holds it back
          if (!stays && coreLeft) {
            if (counter ? otherPhase[i] > phase : corePhase[i] > upTo) continue;
            if (counter && !asks && !inTime && cost[i] > DEAR && n.spent < DEAR_FROM) continue;
            const enough = (n.counters + 1 > 1 && n.counters + 1 > COUNTERS * (n.count + 1)) || n.row + 1 > IN_A_ROW;
            if (counter && enough && !asks && !inTime) continue;
          }
          // "Left to right" in the title of a core part. An item that is left out because hardly anybody owns it does not hold up the ones after it.
          if (!stays && sections.some((s) => s.ordered && s.its.includes(i) && s.its.some((o) => o !== i && s.its.indexOf(o) < s.its.indexOf(i) && !OWN[o] && !SUB[o] && !SOLD[o] && !banned.has(o) && !never(o)))) continue;
          const { uses, back, sold, x, full, t: can } = deal(i);
          if (full || can >= STEPS) continue;
          const t = Math.max(can, n.t);
          if (timed.length && !room(i, now + t * STEP + (stays || asks ? 0 : MARGIN))) continue; // too late by the time you can pay it
          if (!stays && !asks && !inTime && rare && T.use[(h * NA + soon(Math.floor(t))) * NI + i] < rare) continue;
          let value = n.value + from(rest(i), t);
          for (const p of uses) value -= from(rest(p), t);
          if (stays && sold < 0 && own0.length === 11 && slotsNow >= 12) value += (cost[i] - back) / 1000 * IDLE * left[Math.floor(t)]; // you just sold something for it: it counts the same as before the sale
          if (sold >= 0) {
            value -= from(rest(sold), t) + cost[sold] / 2 * loss * left[Math.floor(t)];
            if (!n.up && cost[sold] <= CHEAP && own0.length >= 12 && !upgrade(sold)) value += (cost[i] - back - cost[sold]) / 1000 * IDLE * left[Math.floor(t)];
          }
          out.push({ up: n, i, uses, x, t, value, sold, spent: n.spent + cost[i] - back, counters: n.counters + (counter ? 1 : 0), count: n.count + 1, row: counter ? n.row + 1 : 0, first: n.up ? n.first : i, asked: n.up ? n.asked : asks ? asks.at : -1, own: null });
        } };
        if (must.length) pass(true);
        if (out.length === had) pass(false);
        for (const o of own) { OWN[o] = 0; for (const p of tree[o]) SUB[p] = 0; }
        for (const o of gone) { SOLD[o] = 0; for (const p of tree[o]) SOLD[p] = 0; }
      }

      const start = { own: own0, spent: [...own0, ...sold0].reduce((a, o) => a + cost[o], 0), x: 0, t: 0, value: own0.reduce((a, o) => a + rest(o)[0], 0), counters: bought.filter((i) => !core[i]).length, count: bought.length, row, up: null, first: -1, sold: -1, asked: -1 };
      const best = new Map(); // the best plan per first purchase
      let beam = [start];
      for (let d = 0; d < DEPTH; d++) {
        const out = [], perFirst = new Map(), same = new Set(), cap = d ? FIRST * Math.max(1, Math.floor(WIDTH / 4)) : 1;
        for (const n of beam) expand(n, out);
        if (!out.length) break;
        out.sort((a, b) => b.value - a.value);
        beam = [];
        let mine = 0;
        for (const n of out) {
          const k = n.first, had = best.get(k), many = perFirst.get(k) || 0;
          if (!had || n.value > had.value) best.set(k, n);
          if (beam.length >= WIDTH && (k !== promised || mine >= 2)) continue;
          if (many >= cap && k !== promised) continue;
          n.own = [...n.up.own.filter((o) => o !== n.sold && !n.uses.includes(o)), n.i];
          // The same items in another order count once, but the plan that starts with the promised item always stays in the race.
          const key = (k === promised) + '|' + n.x + '|' + n.own.slice().sort((a, b) => a - b).join();
          if (same.has(key)) continue;
          same.add(key); perFirst.set(k, many + 1); beam.push(n);
          if (k === promised) mine++;
        }
      }
      let top = null;
      for (const n of best.values()) if (!top || n.value > top.value) top = n;
      // The search itself does not know about extra parts: they stay as good as they are, the named items only go first when that costs little.
      let main = top, near = false; // near = a named item goes before an extra one that is hardly better
      const firstSale = (n) => { while (n.up.up) n = n.up; return n.sold; };
      if (top && core[top.first] && !named[top.first] && top.asked < 0) {
        const fine = [...best.values()].filter((n) => named[n.first] && n.value >= top.value - NAMED && n.value >= start.value && firstSale(n) < 0);
        if (fine.length) main = fine.reduce((a, b) => (b.value > a.value ? b : a));
      }
      const stay = promised === undefined ? null : best.get(promised);
      if (top && stay && stay.value >= (named[promised] && firstSale(stay) < 0 ? main : top).value - STICK && (stay.asked >= 0 || stay.value >= start.value)) top = stay; // a promise worse than keeping your items is not kept
      else { near = main !== top; top = main; }
      if (!top) return null;
      if (top.asked < 0 && top.value < start.value) return own0.length >= slotsNow ? { hold: true } : null;
      const plan = [];
      let sell = null;
      for (let n = top; n.up; n = n.up) { plan.unshift(T.items[n.i]); sell = n.sold >= 0 ? T.items[n.sold] : null; }
      return { id: plan[0], sell, plan, asked: top.asked, ...(near && { near }), ...(core[top.first] && !named[top.first] && { extra: true }) };
    }
    return (st, c) => { const q = search(st, c, RARE); return q && q.id ? q : search(st, c, 0) || q; };
  }

  const short = (text, max) => (text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text);

  /** The advice of the engine without swaps the look-ahead would refuse: selling for something that costs the same or less, or selling what you bought just now. */
  function fairSwaps(state, data, result) {
    const cost = (id) => (data.items[id] || { cost: 0 }).cost, recent = (state.history || []).slice(-2).map((x) => x.itemId);
    const fair = (id, sell) => !sell || (cost(sell) < cost(id) && !recent.includes(sell));
    const alternatives = result.alternatives.filter((p) => fair(p.itemId, p.sell));
    if (!result.next || fair(result.next.itemId, result.slots.sell)) return alternatives.length < result.alternatives.length ? { ...result, alternatives } : result;
    const next = alternatives.shift() || null, slots = { ...result.slots, sell: next ? next.sell || null : null };
    if (!next || next.room !== 'active') delete slots.active;
    return { ...result, next, alternatives, slots };
  }

  /** The advice of js/engine.js (result) with the look-ahead on top. match = { sec, souls, purse, mean, foes }, null while the app does not watch a match.
   *  A phase you picked by hand keeps the advice of the engine. So does a problem without any answer among your items yet, when you marked it yourself or
   *  when it is spirit damage: against gun damage buying the answer first did not win more. marked = the problems the damage report marked. */
  function overlay(plan, state, data, knowledge, ENGINE, result, match, marked = []) {
    // The engine has no clock: once the deadline of a section is over, it has to advise again without that section.
    if (match && result && state.build.sections.some((s) => s.until && s.role !== 'core' && match.sec >= s.until * 60)) result = ENGINE.recommend({ ...state, sec: match.sec }, data, knowledge);
    if (!match || !result || state.phase !== 'auto') return result;
    const wanted = result.next;
    result = fairSwaps(state, data, result);
    const refused = wanted && wanted !== result.next;
    const treeOf = (id, all = new Set()) => { all.add(id); for (const c of (data.items[id] || {}).components || []) if (!all.has(c)) treeOf(c, all); return all; };
    // What you passed by several times (letGo of the engine) waits until the next phase, unless nothing else is left.
    const answersTo = (key) => { const good = ((knowledge.threats || {})[key] || {}).items || []; return state.owned.filter((id) => data.items[id] && [...treeOf(id)].some((x) => good.includes(x))); };
    // Never sell the only answer to a problem that is marked.
    const keep = Object.keys(state.problems || {}).filter((k) => state.problems[k]).map(answersTo).filter((x) => x.length === 1).flat();
    const st = { ...state, slots: result.slots.max, actives: ENGINE.activeLimit(knowledge), keep };
    const later = (state.later || []).filter((x) => x.phase === result.phase).map((x) => x.id), was = result.next;
    const without = later.length ? plan({ ...st, skipped: [...(state.skipped || []), ...later] }, match) : null, q = without && without.id ? without : plan(st, match);
    if (!q) return refused && !was && result.slots.used >= result.slots.max ? { ...result, hold: true } : result;
    if (was && was.threat && (state.problems || {})[was.threat] && (was.threat === 'spirit' || !marked.includes(was.threat))) {
      const good = ((knowledge.threats || {})[was.threat] || {}).items || [], answers = (x) => [...treeOf(x)].some((id) => good.includes(id));
      if (!(q.id && answers(q.id)) && !answersTo(was.threat).length) return result;
    }
    // All slots full and no swap makes you stronger: keep your items. The swap of the engine stays among the other choices.
    if (q.hold) {
      const swap = was ? [{ ...was, sell: result.slots.sell, room: result.slots.sell ? (result.slots.active ? 'active' : 'slots') : null, limit: result.slots.active || result.slots.max }] : [];
      return { ...result, next: null, then: null, hold: true, plan: [], slots: { ...result.slots, sell: null }, alternatives: [...swap, ...result.alternatives].slice(0, 3) };
    }
    const buying = (s, id, sell) => ENGINE.buy(sell ? ENGINE.sell(s, sell) : s, id, data), slots = { ...result.slots, sell: q.sell };
    delete slots.active;
    if (q.sell && slots.used < slots.max) slots.active = ENGINE.activeLimit(knowledge);
    const room = result.slots && result.slots.sell ? (result.slots.active ? 'active' : 'slots') : null;
    const others = [...(was ? [{ ...was, sell: result.slots.sell, room, limit: result.slots.active || result.slots.max }] : []), ...result.alternatives];
    const same = others.find((p) => p.itemId === q.id), sections = state.build.sections.filter((s) => s.items.includes(q.id)), section = (q.extra && sections.find((s) => s.role === 'core' && s.extra)) || sections.find((s) => s.role === 'core' && !s.extra) || sections.find((s) => s.role === 'core') || sections[0];
    const kind = section.role === 'core' ? 'core' : 'counter', name = short(section.name, 28);
    const foe = kind === 'counter' ? match.foes.map((h) => [((knowledge.foe || {})[h] || {})[q.id] || 0, h]).sort((a, b) => b[0] - a[0])[0] : null;
    const asks = state.build.sections[q.asked], told = same && (same.sell || null) === q.sell; // the reason of the engine can name what to sell
    const extra = kind === 'core' && section.extra === true, pay = ENGINE.payFor(data, q.id, state.owned); // an extra: why now is what the look-ahead knows, unless it upgrades something you own
    const reason = asks ? `The build wants at least ${asks.min} from "${short(asks.name, 28)}". This one helps your hero most now.` : q.near ? `Core item from "${name}". The main part of the build goes first: an extra item would hardly be better now.` : told && !(extra && same.kind === 'core' && pay === data.items[q.id].cost) ? same.reason : kind === 'core' ? `${extra ? 'Extra' : 'Core item'} from "${name}". Players of your hero get the most out of it at this moment.`
      : `Helps your hero most at this moment${foe && foe[0] > 0 && data.heroes[foe[1]] ? `, best against ${short(data.heroes[foe[1]].name, 24)}` : ''}.`;
    const next = { itemId: q.id, kind, threat: same ? same.threat : null, section: section.name, pay, reason };
    const then = q.plan[1];
    return {
      ...result, next, slots, plan: q.plan,
      then: then ? { itemId: then, pay: ENGINE.payFor(data, then, buying(state, q.id, q.sell).owned) } : null,
      alternatives: others.filter((p) => p.itemId !== q.id).slice(0, 3), passedOver: (result.passedOver || []).filter((id) => id !== q.id),
    };
  }

  /** When the players of a hero have this item: { minute, share } = the first moment at which half as many own it as ever do (0 = from the start), and how many
   *  percent that becomes. { rare: true } when hardly anybody ever has it, null when the table does not know the hero or the item. */
  function usual(T, heroId, itemId) {
    const h = T.heroes.indexOf(heroId), i = T.items.indexOf(itemId), NA = T.at.length;
    if (h < 0 || i < 0) return null;
    const own = T.at.map((_, a) => T.use[(h * NA + a) * T.items.length + i]), share = Math.max(...own), a = own.findIndex((x) => x >= share / 2);
    return share < RARE ? { rare: true } : { minute: a ? Math.round(T.at[a] / 60) : 0, share: Math.round(share) };
  }

  const X = { ready, makePlanner, secondOf, overlay, usual };
  g.DBH_PLAN = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
