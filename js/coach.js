/* Watches how the match goes: when to shop, what keeps killing you, when to take an objective or stay away, and a short report. Pure, so tests can run it in Node. */
(function (g) {
  'use strict';
  const WAITED = 60, SPARE = 1600;    // urgent from this many seconds after you could pay, or with this many souls more than you need
  const REMIND = 90, TIMES = 3;       // seconds between two urgent alerts, and how many alerts until you buy something
  const WORTH = 1600;                 // cheaper items can wait until you pass the shop anyway
  const LATE = 25000;                 // own souls after about 27 minutes; from then on waiting costs next to nothing, up to TOO_MUCH
  const TOO_MUCH = 6400;              // unspent souls late in the match that do cost: 1 to 2 points of win chance, below it almost nothing (35,000 public matches)
  const AHEAD = 1.1, BEHIND = 0.9;    // your team's souls divided by theirs, and yours by the match average
  const KEEP = 0.03, STAYS = 3;       // the status changes only when it is this far over the line, for this many looks
  const FROM = 2500;                  // average souls in the match before the status says who is ahead (about minute 4)
  const STAGES = [8900, 17800];       // average souls at minute 12 and 20
  const BACK = 3;                    // looks alive before another death can count
  const EDGE = 2, QUIET = 90;         // so many more down on one side than on the other is a moment; seconds between two sounds for it
  const SETTLE = 20;                  // seconds an urgent alert has the line for itself after its last sound
  const NEAR = 500;                   // this many souls short: about one wave, so plan the shop visit now
  const BROKER = 60;                  // seconds the line about a free Broker item stays
  // From minute 25 a death keeps you out for over a minute and costs 4 points of win chance, against 13 seconds and 2.7 points at minute 6 to 9 (84,000 matches, sim/pace/cost.mjs).
  const DEAR = 25, TELL = 60;         // the minute to say so, and the seconds that line and your own tip stay
  const HEAVY = 0.6;                  // share of the damage that makes a death a gun or spirit death
  /* What to do is measured in 7,360 public matches (sim/moments.md), against teams in the same situation:
   *  - two or more enemies down than teammates, and then a walker, their base or the mid boss: 7 to 12 points more wins; nothing taken: 0.
   *    Before minute 12 a guardian: 3 points.
   *  - from minute 20, two or more teammates down: fighting on costs 3.5 points on average, staying away 1.
   *  - whether you farm or fight more than your teammates makes no difference, also when you are behind. So the app does not tell you to. */
  const WHO = { '1,1': 'You and your team are ahead', '1,0': 'You are ahead', '1,-1': 'You are ahead, your team is behind', '0,1': 'Your team is ahead', '0,0': 'Even match',
    '0,-1': 'Your team is behind', '-1,1': 'Your team is ahead, you are behind', '-1,0': 'You are behind', '-1,-1': 'You and your team are behind' };
  const GOALS = ['a guardian', 'a walker', 'a walker, their base or the mid boss'];
  const advice = (side, stage) => `${WHO[side]}. ` + { 1: `Stay together and take ${GOALS[stage]}.`, 0: `Stay near your team, and take ${GOALS[stage]} when enemies are down.`,
    '-1': `Do not fight with fewer players. When enemies are down, take ${GOALS[stage]}.` }[side.split(',')[1]];
  const num = (n) => Math.round(n).toLocaleString('en-US');

  function makeCoach(DATA, clock = () => Date.now()) {
    let c;
    const reset = (now) => {
      c = { start: now, last: now, foes: [], can: 0, cannot: 0, near: 0, since: null, rings: 0, rungAt: -Infinity, urged: false, held: false, diedAt: false, alive: 0, up: 9, dying: null, deaths: [], owned: null,
        damage: '', broker: null, brokerAt: 0, side: null, sideNext: '', sideCount: 0, stage: 0, moment: 0, momentAt: -Infinity, watched: 0, waited: 0, most: 0, buys: 0, souls: [], hurt: [null, null, null], told: null, tipAt: null, dearAt: null, lead: null, heroId: null, build: '' };
    };
    reset(clock() / 1000);

    /** The line for when nothing is urgent. null while the match is too young, or the souls cannot be read. */
    function status(out) {
      const p = out.pace;
      if (!p || !out.teamLead || p.average < FROM) return c.side && advice(c.side, c.stage);
      const was = c.side ? c.side.split(',').map(Number) : [0, 0];
      const level = (v, now) => (v >= AHEAD - (now > 0 ? KEEP : -KEEP) ? 1 : v <= BEHIND + (now < 0 ? KEEP : -KEEP) ? -1 : 0);
      const side = [level(p.mine / p.average, was[0]), level(out.teamLead, was[1])].join();
      c.sideCount = side === c.sideNext ? c.sideCount + 1 : 1;
      c.sideNext = side;
      if (c.sideCount >= STAYS) c.side = side;
      return c.side && advice(c.side, c.stage);
    }

    /** More players down on one side: take something, or stay away. { text, say, kind, fresh } or null. */
    function moment(out, now) { // before minute 12 without a sound: a guardian gives little
      const p = out.pace, more = out.dead || out.down || !p || p.average < FROM ? 0 : (out.away || 0) - (out.lost || 0);
      const side = more >= EDGE ? 1 : more <= -EDGE && c.stage === 2 ? -1 : 0, fresh = side !== 0 && c.stage > 0 && side !== c.moment && now - c.momentAt >= QUIET;
      c.moment = side;
      if (fresh) c.momentAt = now;
      if (side > 0) return { kind: 'power', fresh, text: `${out.away} enemies are down${out.lost ? `, and ${out.lost} of your team` : ''}. Take ${GOALS[c.stage]} now.`, say: `${out.away} enemies down. Take ${GOALS[c.stage]}.` };
      if (side < 0) return { kind: 'danger', fresh, text: `${out.lost} teammates are down. Do not fight until they are back.`, say: `${out.lost} teammates down. Do not fight yet.` };
      return null;
    }

    /** Gives the line to show (or how the match goes, when nothing is urgent), and with a ring sometimes a short sentence to say out loud.
     *  r = one look, out = what the tracker made of it (and out.broker: the tier of a free Broker item), next = { id, name, pay, sell, on, against } or null. sell = the item that has to go first,
     *  on = the ability the item goes on, against = who or what a counter is for. after = what is left to say once your items or the advice change, until the next look. */
    function step(r, out, next) {
      const now = clock() / 1000;
      if (!r || out.other) return { message: null, ring: false, say: '', status: null, report: null, tips: [] };
      const foes = out.state.enemies.map((e) => e.heroId);
      const others = foes.length >= 4 && c.foes.length >= 4 && foes.filter((id) => c.foes.includes(id)).length <= 2;
      if (out.says.includes('New match') || others || now - c.last > 20 * 60) reset(now);
      if (foes.length >= 4) c.foes = foes;
      const passed = Math.min(10, now - c.last), purse = out.purse;
      const dead = !!(out.dead || out.down); // down = nobody saw you come back yet: the game hides the top bar for most of the time you lie dead
      c.last = now;
      if (out.me) { c.heroId = out.me; c.build = out.state.build.name; }
      if (out.lead) c.lead = out.lead;

      // Minutes since the match started, by the game's own log when it can be read.
      const minute = Number.isFinite(out.minute) && out.minute >= 0 && out.minute < 120 ? out.minute : (now - c.start) / 60;
      if (out.pace && (!c.souls.length || minute - c.souls.at(-1)[0] >= .5)) c.souls.push([Math.round(minute * 10) / 10, out.pace.mine, out.pace.average]);
      [10, 15, 20].forEach((m, k) => { // part of your items that is gun or spirit
        if (c.hurt[k] !== null || minute < m || minute > m + 1.5 || out.dead) return;
        const items = out.state.owned.map((id) => DATA.items[id]).filter(Boolean), all = sum(items, (i) => i.cost);
        if (all) c.hurt[k] = Math.round(sum(items, (i) => (i.slot === 'vitality' ? 0 : i.cost)) / all * 100);
      });

      // Deaths. The dead look can flicker, so a new one counts only after some time seen alive. With the top bar hidden nobody knows.
      if (out.dead) {
        if (c.up >= BACK) { c.dying = { kind: null, at: Math.round(minute * 10) / 10, few: (out.lost || 0) > (out.away || 0) }; c.deaths.push(c.dying); }
        c.up = 0;
        const damage = r.damage ? r.damage.gun + '/' + r.damage.spirit : '';
        // The same report again: still the death before this one.
        if (damage && c.dying && !c.dying.kind && damage === c.damage) { c.deaths.pop(); c.dying = c.deaths[c.deaths.length - 1] || null; }
        // The last hits can come into the report later: then it grows, and the kind of damage can change.
        const grown = r.damage && c.dying && c.dying.kind && !r.shop && r.damage.gun >= c.hit.gun && r.damage.spirit >= c.hit.spirit && damage !== c.damage;
        if (r.damage && c.dying && (!c.dying.kind || grown)) {
          c.damage = damage; c.hit = r.damage;
          const gun = r.damage.gun / Math.max(1, r.damage.gun + r.damage.spirit);
          c.dying.kind = gun >= HEAVY ? 'gun' : gun <= 1 - HEAVY ? 'spirit' : 'mixed';
        }
      } else if (out.alive !== false) c.up++;

      // Items
      const owned = out.state.owned;
      if (c.owned) for (const id of owned) if (!c.owned.includes(id)) { c.buys++; c.since = null; }
      c.owned = owned.slice();

      const can = !!next && purse !== null && purse >= next.pay;
      if (!dead && next && purse !== null) { c.watched += passed; if (can) c.waited += passed; c.most = Math.max(c.most, purse); }
      c.can = can ? c.can + 1 : 0;
      c.cannot = purse !== null && !can ? c.cannot + 1 : 0;
      // How long you walk around with enough souls. Another advice in between does not start it again, a purchase does.
      // One look with too few can be a number read wrong.
      if (!next || c.cannot >= 2) c.since = null;
      if (c.since === null) { c.rings = 0; c.rungAt = -Infinity; c.urged = c.held = false; if (can) c.since = now; }
      c.alive = dead ? 0 : c.alive + 1;
      if (c.alive >= BACK) c.diedAt = false; // one unclear look is no new life

      const all = [], known = c.deaths.map((d) => d.kind).filter(Boolean).slice(-4);
      let ring = false, urgent = false, loud = false, say = ''; // loud = this sound is for the urgent alert, not for something else said meanwhile
      const usual = ['spirit', 'gun'].map((k) => [k, known.filter((d) => d === k).length]).sort((a, b) => b[1] - a[1])[0];
      const pattern = usual[1] >= 2 && usual[1] > known.length / 2 ? // half is no pattern: the other half can be the other kind
        (usual[1] === known.length ? `Your last ${usual[1]} deaths` : `${usual[1]} of your last ${known.length} deaths`) + ` were mostly ${usual[0]} damage` : '';
      if (out.pace) c.stage = Math.max(c.stage, STAGES.filter((v) => out.pace.average >= v).length);
      // One order at a time. Enemies are back within a minute and the shop stays, so shopping waits, also its sound. In the shop it is the other way around: finish there first.
      const at = r.shop ? null : moment(out, now), take = !!at && at.kind === 'power';
      const late = out.souls >= LATE, waited = c.since === null ? 0 : now - c.since, ready = c.can >= 2 && !r.shop && purse >= WORTH;
      const much = ready && (late ? purse >= TOO_MUCH : waited >= WAITED || purse >= next.pay + SPARE), due = much && !dead;
      if (due && !c.urged) c.held = true; // this alert still comes, and stays for a minute, also when it is late in the match by then
      if (ready && !take) {
        const what = next.name + (next.on ? ` (put it on ${next.on})` : ''), buy = next.sell ? `sell ${next.sell}, then buy ${what}` : `buy ${what}`;
        urgent = due || (!dead && c.held && (!c.urged || now - c.rungAt < TELL));
        // One sound when you can pay, one when it gets urgent, and one more later. Only a counter, or something to sell first, is worth a sound at once:
        // following the order of the build gave no measurable gain. The rest waits until it is urgent.
        const news = !!next.against || !!next.sell;
        const again = c.rings < TIMES && (!c.urged || (!late && now - c.rungAt >= REMIND));
        if (!dead && (news || urgent) && c.rings < TIMES && (!c.rings || (urgent && again))) { ring = true; c.rings++; c.rungAt = now; c.urged = urgent; }
        // While you are dead you cannot do anything else, and the shop opens.
        if (dead && !c.diedAt) {
          c.diedAt = true; ring = news || (much && again);
          if (much && ring) { c.rings++; c.rungAt = now; c.urged = true; }
        }
        const words = (next.sell ? `Sell ${next.sell}, then buy ${next.name}` : `Buy ${next.name}`) + (next.against ? `, against ${next.against}.` : '.');
        loud = ring && urgent;
        if (ring) say = ((dead ? 'Open the shop. ' : urgent ? 'Shop now. ' : '') + words).trim();
        if (dead) all.push({ item: true, kind: 'shop', text: `Open the shop: ${buy}. You carry ${num(purse)} souls.` });
        if (urgent) all.push({ item: true, kind: 'urgent', text: `Shop now: ${buy}. ${num(purse)} souls unspent${waited >= WAITED ? ` for ${Math.floor(waited / 60)} min` : ''}.` });
        // What to buy comes first: a warning alone does not tell you what to do. The urgent line already says it.
        if (!dead && !urgent && pattern && !late) all.push({ item: true, kind: 'danger', text: `Shop first: ${buy}. ${pattern}.` });
        else if (!dead && !urgent) all.push({ item: true, kind: 'shop', text: late ? `${next.sell ? 'When you pass the shop, ' + buy : `You can buy ${what} when you pass the shop`}. You carry ${num(purse)} souls.` : `Go shop now: ${next.sell ? buy : 'you can buy ' + what}. You carry ${num(purse)} souls.` });
      }
      // Nearly enough: no sound, only time to plan the way to the shop.
      const short = next && purse !== null ? next.pay - purse : 0;
      c.near = short > 0 && short <= NEAR && next.pay >= WORTH && out.souls < LATE ? c.near + 1 : 0;
      if (c.near >= 2 && !dead && !r.shop && !take) all.push({ item: true, kind: 'shop', text: `${num(short)} souls to go for ${next.name}. Finish this wave, then shop.` });
      if (at) all.unshift({ kind: at.kind, text: at.text });
      if (at && at.fresh) { ring = true; say = `${at.say} ${say}`.trim(); }
      // Your own weak spot, a minute before it starts, and once that a death costs more from here on. These can wait a little: not while something else is urgent, or while you are in the shop.
      // An urgent alert that has no sound left gave its message: after that it does not hold them back for minutes.
      const told = c.urged && (late || c.rings >= TIMES) && now - c.rungAt >= SETTLE;
      const busy = (urgent && !told) || !!at || !!r.shop, slow = (line) => (busy ? all.push(line) : all.unshift(line));
      // "Buy damage items first" waits while the advice itself is a defence item.
      const fits = !out.plan || out.plan.kind !== 'items' || !next || (DATA.items[next.id] || {}).slot !== 'vitality';
      if (out.plan && fits && c.tipAt === null && !busy && !ring && minute >= out.plan.minute && minute < out.plan.minute + 3 && !dead) { c.tipAt = now; c.told = { part: out.plan.part, kind: out.plan.kind }; ring = true; say = out.plan.say; }
      if (c.dearAt === null && !busy && !ring && minute >= DEAR && minute < DEAR + 5 && !dead) { c.dearAt = now; ring = true; say = 'Dying costs more from now on. Stay with your team.'; }
      if (!dead && c.dearAt !== null && now - c.dearAt < TELL) slow({ kind: 'danger', text: 'Dying costs more from now on: over a minute out of the game. Stay with your team.' });
      if (!dead && c.tipAt !== null && now - c.tipAt < TELL) slow({ kind: 'power', text: out.plan ? out.plan.text : '' });
      if ((out.broker || null) !== c.broker) { c.broker = out.broker || null; c.brokerAt = now; if (c.broker) { ring = true; say = `Free tier ${c.broker} item at the Broker. ${say}`.trim(); } }
      if (c.broker && now - c.brokerAt < BROKER) all.unshift({ kind: 'shop', text: `${dead ? 'When you are back, visit the Broker: he' : 'The Broker'} has a free tier ${c.broker} item for you.` });
      const top = (list) => ({ message: list[0] || null, tips: list.slice(1, 3).map((x) => x.text) });
      return { ...top(all), after: top(all.filter((x) => !x.item)), ring, urgent: loud, say, status: status(out), report: report() };
    }

    /** Null until the app followed the match for five minutes. */
    function report() {
      if (c.last - c.start < 300 || !c.heroId) return null;
      return { id: Math.round(c.start), minutes: Math.round((c.last - c.start) / 60), heroId: c.heroId, build: c.build, deaths: c.deaths.map((d) => d.kind), few: c.deaths.filter((d) => d.few).length, at: c.deaths.map((d) => d.at), souls: c.souls, hurt: c.hurt, tip: c.told,
        waited: c.watched ? Math.round(c.waited / c.watched * 100) : null, most: c.most, buys: c.buys, lead: c.lead };
    }
    return { step };
  }

  /** The one habit to work on, from the last matches: { key, text } or null when nothing stands out or there are too few matches.
   *  The normal values are those of 7,360 public matches. */
  const LAST = 10, ENOUGH = 3, LONG = 12; // matches to look at, how many are needed, and how many minutes one has to last
  const HABITS = {
    short: { bad: .5, of: (l) => { const n = sum(l, (r) => r.deaths.length); return n >= 8 ? sum(l, (r) => r.few) / n : 0; }, goal: 'do not fight with fewer players',
      now: (v) => `${Math.round(v * 100)}% of your deaths came while more teammates than enemies were down` },
    deaths: { bad: 2.4, of: (l) => sum(l, (r) => r.deaths.length) / sum(l, (r) => r.minutes) * 10, goal: 'die less', now: (v) => `you died ${v.toFixed(1)} times per 10 minutes, and most players 1.8 times` },
    shop: { bad: 50, of: (l) => { const k = l.filter((r) => r.waited !== null); return k.length ? sum(k, (r) => r.waited) / k.length : 0; }, goal: 'go to the shop as soon as the line at the top says so',
      now: (v) => `you could already buy the next item ${Math.round(v)}% of the time` },
  };
  const sum = (l, f) => l.reduce((a, r) => a + f(r), 0);
  function goal(reports) {
    const l = reports.filter((r) => Number.isFinite(r.few) && r.minutes >= LONG).slice(0, LAST);
    if (l.length < ENOUGH) return null;
    const [worst] = Object.entries(HABITS).map(([key, x]) => ({ key, value: x.of(l), x })).sort((a, b) => b.value / b.x.bad - a.value / a.x.bad);
    return worst.value < worst.x.bad ? null : { key: worst.key, value: worst.value, text: `Your goal: ${worst.x.goal}. In your last ${l.length} matches ${worst.x.now(worst.value)}.` };
  }

  /** How this match went for the goal you had. */
  function result(r, earlier) {
    const was = goal(earlier);
    if (!was || !Number.isFinite(r.few) || r.minutes < LONG || (was.key === 'shop' && !Number.isFinite(r.waited))) return null; // souls that could not be read are no good result
    const x = HABITS[was.key], v = was.key === 'short' ? (r.deaths.length ? r.few / r.deaths.length : 0) : x.of([r]);
    const [line] = x.now(v).split(', and most');
    return `Goal: ${x.goal}. This match ${line}. ` + (v < was.value * .85 ? 'Better than before.' : v > was.value * 1.15 ? 'Worse than before.' : 'About the same as before.');
  }

  /** The three lines of a report. earlier = older reports, to compare with. */
  function lines(r, earlier) {
    const known = r.deaths.filter(Boolean), count = (k) => known.filter((d) => d === k).length, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const top = ['spirit', 'gun'].sort((a, b) => count(b) - count(a))[0], main = count(top) >= 2 && count(top) > known.length / 2 ? top : null;
    const past = earlier.map((e) => e.waited).filter((v) => v !== null), usual = past.length ? past.reduce((a, b) => a + b, 0) / past.length : null;
    const killed = !r.deaths.length ? 'The app saw no deaths.' : `The app saw ${plural(r.deaths.length, 'death')}. ` + (!known.length ? 'The damage could not be read.'
      : main ? `${count(main)} of the ${known.length} it could read were mostly ${main} damage.` : `No clear pattern in the ${known.length} it could read.`);
    const souls = r.waited === null ? 'Your souls could not be read.' : `You could already buy the next item ${r.waited}% of the time. Most souls unspent: ${num(r.most)}.`
      + (usual === null || Math.abs(r.waited - usual) < 5 ? '' : r.waited < usual ? ` Better than your usual ${Math.round(usual)}%.` : ` Worse than your usual ${Math.round(usual)}%.`);
    const next = r.waited !== null && r.waited >= 35 ? 'Go to the shop as soon as the line at the top says so, before the next fight.'
      : main ? `Buy ${main === 'gun' ? 'bullet' : 'spirit'} resist earlier.`
        : r.deaths.length / Math.max(1, r.minutes) > 0.25 ? 'You died often. Stay closer to your team and leave fights earlier.' : 'Keep doing this. Nothing stood out.';
    const mine = result(r, earlier);
    return [['What killed you', killed], ['Your souls', souls], mine ? ['Your goal', mine] : ['Next time', next]];
  }

  /** The voice to speak with: English and on this computer. Online voices send the text away, so without a local one the app stays silent. */
  function pickVoice(voices) {
    const own = (voices || []).filter((v) => v.localService === true && /^en([-_]|$)/i.test(v.lang));
    return own.find((v) => v.default) || own.find((v) => /^en[-_]US/i.test(v.lang)) || own[0] || null;
  }

  const X = { makeCoach, lines, goal, pickVoice };
  g.DBH_COACH = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
