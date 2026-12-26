/* Watches how the match goes: when to shop, what keeps killing you, when to fight, and a short report. Pure, so tests can run it in Node. */
(function (g) {
  'use strict';
  const WAITED = 60, SPARE = 1600;    // urgent from this many seconds after you could pay, or with this many souls more than you need
  const REMIND = 90, TIMES = 6;       // seconds between two urgent alerts, and how many alerts until you buy something
  const WORTH = 1600;                 // cheaper items can wait until you pass the shop anyway
  const LATE = 25000;                 // own souls after about 27 minutes; from then on waiting costs next to nothing, so one alert is enough
  const SPIKE = 90, BIG = 3200;      // a big item gives you a good moment for this many seconds
  const AHEAD = 1.1, BEHIND = 0.9;    // your team's souls divided by theirs
  const TEAM_FROM = 5000, TEAM_SHOW = 45, TEAM_AGAIN = 300; // own souls before teams are compared; seconds shown, and until it is said again
  const NEAR = 500;                   // this many souls short: about one wave, so plan the shop visit now
  const LANE = [2000, 12000];         // average souls in the match from about minute 4 to 15
  const SLOW = [0.88, 500], SLOW_SHOW = 45, SLOW_AGAIN = 180; // behind: share of the average and souls below it; seconds shown, and until it is said again
  const BROKER = 60;                  // seconds the line about a free Broker item stays
  const HEAVY = 0.6;                  // share of the damage that makes a death a gun or spirit death
  const num = (n) => Math.round(n).toLocaleString('en-US');

  function makeCoach(DATA, clock = () => Date.now()) {
    let c;
    const reset = (now) => {
      c = { start: now, last: now, foes: [], can: 0, near: 0, slow: 0, slowAt: -Infinity, since: null, rings: 0, rungAt: -Infinity, urged: false, diedAt: false, up: 9, dying: null, deaths: [], owned: null, spike: null,
        damage: '', broker: null, brokerAt: 0, band: 0, bandAt: -Infinity, watched: 0, waited: 0, most: 0, buys: 0, lead: null, heroId: null, build: '' };
    };
    reset(clock() / 1000);

    /** Gives the line to show, and with every ring a short sentence to say out loud.
     *  r = one look, out = what the tracker made of it (and out.broker: the tier of a free Broker item), next = { id, name, pay, sell, on } or null. sell = the item that has to go first,
     *  on = the ability the item goes on. */
    function step(r, out, next) {
      const now = clock() / 1000;
      if (!r || out.other) return { message: null, ring: false, say: '', report: null, tips: [] };
      const foes = out.state.enemies.map((e) => e.heroId);
      const others = foes.length >= 4 && c.foes.length >= 4 && foes.filter((id) => c.foes.includes(id)).length <= 2;
      if (out.says.includes('New match') || others || now - c.last > 20 * 60) reset(now);
      if (foes.length >= 4) c.foes = foes;
      const passed = Math.min(10, now - c.last), purse = out.purse;
      c.last = now;
      if (out.me) { c.heroId = out.me; c.build = out.state.build.name; }
      if (out.lead) c.lead = out.lead;

      // Deaths. The dead look can flicker, so a new one counts only after some time alive.
      if (out.dead) {
        if (c.up >= 5) { c.dying = { kind: null }; c.deaths.push(c.dying); }
        c.up = 0;
        const damage = r.damage ? r.damage.gun + '/' + r.damage.spirit : '';
        // The same report again: still the death before this one.
        if (damage && c.dying && !c.dying.kind && damage === c.damage) { c.deaths.pop(); c.dying = c.deaths[c.deaths.length - 1] || null; }
        if (r.damage && c.dying && !c.dying.kind) {
          c.damage = damage;
          const gun = r.damage.gun / Math.max(1, r.damage.gun + r.damage.spirit);
          c.dying.kind = gun >= HEAVY ? 'gun' : gun <= 1 - HEAVY ? 'spirit' : 'mixed';
        }
      } else c.up++;

      // Items
      const owned = out.state.owned;
      if (c.owned) for (const id of owned) if (!c.owned.includes(id)) { c.buys++; c.since = null; if (DATA.items[id].cost >= BIG) c.spike = { id, at: now }; }
      c.owned = owned.slice();

      const can = !!next && purse !== null && purse >= next.pay;
      if (!out.dead && next && purse !== null) { c.watched += passed; if (can) c.waited += passed; c.most = Math.max(c.most, purse); }
      c.can = can ? c.can + 1 : 0;
      // How long you walk around with enough souls. Another advice in between does not start it again, a purchase does.
      if (!next || (purse !== null && !can)) c.since = null;
      if (c.since === null) { c.rings = 0; c.rungAt = -Infinity; c.urged = false; if (can) c.since = now; }
      if (!out.dead) c.diedAt = false;

      const all = [], known = c.deaths.map((d) => d.kind).filter(Boolean).slice(-4);
      let ring = false, urgent = false, say = '';
      const usual = ['spirit', 'gun'].map((k) => [k, known.filter((d) => d === k).length]).sort((a, b) => b[1] - a[1])[0];
      const pattern = usual[1] >= 2 && usual[1] >= known.length / 2 ? (usual[1] === known.length ? `Your last ${usual[1]} deaths` : `${usual[1]} of your last ${known.length} deaths`) + ` were mostly ${usual[0]} damage` : '';
      if (c.can >= 2 && !r.shop && purse >= WORTH) {
        const what = next.name + (next.on ? ` (put it on ${next.on})` : ''), buy = next.sell ? `sell ${next.sell}, then buy ${what}` : `buy ${what}`;
        const late = out.souls >= LATE, waited = now - c.since;
        urgent = !late && !out.dead && (waited >= WAITED || purse >= next.pay + SPARE);
        // One sound when you can pay, one when it gets urgent, and then again and again until you buy something.
        if (!out.dead && c.rings < (late ? 1 : TIMES) && (!c.rings || (urgent && (!c.urged || now - c.rungAt >= REMIND)))) { ring = true; c.rings++; c.rungAt = now; c.urged = urgent; }
        // While you are dead you cannot do anything else, and the shop opens.
        if (out.dead && !c.diedAt) { ring = true; c.diedAt = true; }
        if (ring) say = (out.dead ? 'Open the shop. ' : urgent ? 'Shop now. ' : '') + (next.sell ? `Sell ${next.sell}, then buy ${next.name}.` : `Buy ${next.name}.`);
        if (out.dead) all.push({ kind: 'shop', text: `Open the shop while you are dead: ${buy}. You carry ${num(purse)} souls.` });
        if (urgent) all.push({ kind: 'urgent', text: `Shop now: ${buy}. ${num(purse)} souls unspent${waited >= WAITED ? ` for ${Math.floor(waited / 60)} min` : ''}.` });
        if (!out.dead && pattern && c.deaths.length) all.push({ kind: 'danger', text: `${pattern} and you carry ${num(purse)} souls: shop first, then fight.` });
        else if (!out.dead && !urgent) all.push({ kind: 'shop', text: late ? `${next.sell ? 'When you pass the shop, ' + buy : `You can buy ${what} when you pass the shop`}. You carry ${num(purse)} souls.` : `Go shop now: ${next.sell ? buy : 'you can buy ' + what}. You carry ${num(purse)} souls.` });
      }
      // Nearly enough: no sound, only time to plan the way to the shop.
      const short = next && purse !== null ? next.pay - purse : 0;
      c.near = short > 0 && short <= NEAR && next.pay >= WORTH && out.souls < LATE ? c.near + 1 : 0;
      if (c.near >= 2 && !out.dead && !r.shop) all.push({ kind: 'shop', text: `${num(short)} souls to go for ${next.name}. Finish this wave, then shop.` });
      if (!out.dead && out.away >= 3) all.unshift({ kind: 'power', text: `${out.away} enemies look dead. Take a guardian, walker or the mid boss now.` });
      if (!out.dead && c.spike && now - c.spike.at < SPIKE) all.push({ kind: 'power', text: `You just got ${DATA.items[c.spike.id].name}. Good moment to fight with your team.` });
      const p = out.pace, behind = p && p.average >= LANE[0] && p.average <= LANE[1] && p.mine <= p.average * SLOW[0] && p.average - p.mine >= SLOW[1];
      c.slow = behind ? c.slow + 1 : 0;
      if (c.slow >= 3 && now - c.slowAt > SLOW_AGAIN) c.slowAt = now;
      if (behind && !out.dead && now - c.slowAt < SLOW_SHOW) all.push({ kind: 'farm', text: `You are ${num(Math.round((p.average - p.mine) / 100) * 100)} souls behind the match average. Farm the next waves before you fight.` });
      const band = !(out.souls >= TEAM_FROM) || !out.teamLead ? 0 : out.teamLead >= AHEAD ? 1 : out.teamLead <= BEHIND ? -1 : 0;
      if (band && (band !== c.band || now - c.bandAt > TEAM_AGAIN)) { c.band = band; c.bandAt = now; }
      const tell = band && band === c.band && now - c.bandAt < TEAM_SHOW;
      if (tell && band > 0) all.push({ kind: 'power', text: `Your team is ${Math.round((out.teamLead - 1) * 100)}% ahead on souls. Group up and take an objective.` });
      else if (tell) all.push({ kind: 'farm', text: `Your team is ${Math.round((1 - out.teamLead) * 100)}% behind on souls. Farm safe lanes, and fight only near your own objectives.` });
      if ((out.broker || null) !== c.broker) { c.broker = out.broker || null; c.brokerAt = now; if (c.broker) { ring = true; say = `Free tier ${c.broker} item at the Broker. ${say}`.trim(); } }
      if (c.broker && now - c.brokerAt < BROKER) all.unshift({ kind: 'shop', text: `${out.dead ? 'When you are back, visit the Broker: he' : 'The Broker'} has a free tier ${c.broker} item for you.` });
      return { message: all[0] || null, tips: all.slice(1, 3).map((x) => x.text), ring, urgent: ring && urgent, say, report: report() };
    }

    /** Null until the app followed the match for five minutes. */
    function report() {
      if (c.last - c.start < 300 || !c.heroId) return null;
      return { id: Math.round(c.start), minutes: Math.round((c.last - c.start) / 60), heroId: c.heroId, build: c.build, deaths: c.deaths.map((d) => d.kind),
        waited: c.watched ? Math.round(c.waited / c.watched * 100) : null, most: c.most, buys: c.buys, lead: c.lead };
    }
    return { step };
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
    const next = r.waited !== null && r.waited >= 35 ? 'Go to the shop at the first alert, before the next fight.'
      : main ? `Buy ${main === 'gun' ? 'bullet' : 'spirit'} resist earlier.`
        : r.deaths.length / Math.max(1, r.minutes) > 0.25 ? 'You died often. Stay closer to your team and leave fights earlier.' : 'Keep doing this. Nothing stood out.';
    return [['What killed you', killed], ['Your souls', souls], ['Next time', next]];
  }

  /** The voice to speak with: English and on this computer. Online voices send the text away, so without a local one the app stays silent. */
  function pickVoice(voices) {
    const own = (voices || []).filter((v) => v.localService === true && /^en([-_]|$)/i.test(v.lang));
    return own.find((v) => v.default) || own.find((v) => /^en[-_]US/i.test(v.lang)) || own[0] || null;
  }

  const X = { makeCoach, lines, pickVoice };
  g.DBH_COACH = X;
  if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);
