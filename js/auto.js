/* Keeps the match up to date from what the desktop app sees on screen. The tracker is pure, so tests can run it in Node. */
(function (g) {
  'use strict';

  const SURE = 2;     // readings in a row before something counts (a reading takes 4 to 5 seconds)
  const FULL = 9;     // portraits with souls (or different faces) that make it a match; the practice range shows about 6
  const GONE = 3;     // readings in a row without an item before it counts as sold
  const STRONG = [1.15, 0.5], VERY = [1.35, 1.5]; // times the average souls, and thousands above it
  const RICHER = 1.25, ABOVE = 1.05; // also strong: this many times your souls and 1,000 more, and above the average of the enemy team
  const HIT = 0.4, DEATHS = 3; // an enemy who did this much of the damage in two of your last deaths is the one who kills you
  const LEAST = 200; // less damage than this kills nobody: something else was read as a damage report
  const CALM = 107; // looks alive without dying, about 8 minutes, after which what killed you before no longer counts
  const SLACK = 0.06; // keeps a hero from flipping between two levels
  const HOLD = 4;     // readings of his souls in a row before an enemy gets another level: from 10,000 souls on the game shows whole thousands, which jump over a limit and back

  const LOOKS = 40, MISS = 0.02; // looks to remember closed slots from, and how unlikely missing one has to be before it counts as opened

  /** How many of the 12 slots are open. The padlock is faint and often passes for an empty slot, so one look without it says
   *  little: a slot stays closed until its padlock is away longer than chance allows. counts = padlocks seen per look. */
  function openSlots(counts) {
    for (let closed = 3; closed > 0; closed--) {
      const hits = counts.map((n, i) => (n >= closed ? i : -1)).filter((i) => i >= 0);
      if (hits.length < 2) continue;
      const last = hits[hits.length - 1], seen = Math.min(0.9, hits.length / (last - hits[0] + 1));
      if ((1 - seen) ** (counts.length - 1 - last) > MISS) return 12 - closed;
    }
    return 12;
  }

  const median = (list) => { const v = list.slice().sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 0; };

  function makeTracker(DATA, ENGINE) {
    let m;
    const reset = () => {
      m = {
        full: false, bare: 0, slots: Array.from({ length: 12 }, () => ({ hero: null, next: null, count: 0, souls: [] })),
        side: null, sideNext: null, sideCount: 0, me: null, peak: 0, low: 0, asked: null,
        fed: new Map(), manual: new Set(), seen: new Map(), missing: new Map(), auto: new Set(), ignored: new Set(), build: null, carried: null, meNext: null, meCount: 0, absent: new Map(), turn: new Map(), insisted: new Set(), bar: null, drop: 0, hint: null, hintAge: 0, freeWith: new Map(), most: 0, closed: [], held: [0, 0], deaths: [], hits: [], report: null, hurt: {}, calm: 0, up: SURE, down: 0, strange: 0, unmarked: 0, masked: 0, blind: false, off: false, fell: false, back: 0, purses: [], used: [], owed: 0, purse: null, purseAge: 0, room: 0, roomCount: 0
      };
    };
    reset();

    const inside = (id, out = new Set()) => {
      for (const c of (DATA.items[id] || {}).components || []) if (!out.has(c)) { out.add(c); inside(c, out); }
      return out;
    };

    /** Your own portrait has a face the app does not know: a skin. Then it goes by the build you play. */
    function hidden(i, hero) { m.me = i; m.slots[i].hero = hero; m.blind = true; }

    /** Which portrait is yours. While you are dead the game marks the teammate you watch, so the mark alone is not enough:
     *  it only moves you to another hero when the one we had is alive on screen without the mark. */
    function findMe(all, buildHero, covered) {
      const sure = (i) => all[i].hero && all[i].hero === m.slots[i].hero;
      // Your build can be from another match and fit a teammate. So it only says who you are together with the mark,
      // or when nobody has the mark for a while. A portrait that hides the mark needs less time.
      m.bare = all.some((p) => p.me) || all.every((p) => !p.hero) ? 0 : m.bare + 1;
      if (m.me === null && m.side) {
        const mine = m.slots.findIndex((s, i) => s.hero === buildHero && (m.side === 'left') === (i >= 6));
        if (mine >= 0 && (all[mine].me || m.bare >= ((covered || []).includes(buildHero) ? 3 : 20))) m.me = mine;
      }
      // You may be a grey portrait right now, so first get to know the whole team.
      const team = m.side && m.slots.slice(...(m.side === 'left' ? [6, 12] : [0, 6]));
      // One or two teammates may stay unknown (a changed portrait); then the mark has to stay in place longer.
      const unknown = team ? team.filter((s) => !s.hero).length : 6;
      if (m.me === null && unknown > 2) return;
      const marked = all.findIndex((p, i) => p.me && sure(i));
      // Nobody has the mark for a while: it is hidden behind your portrait. That is a skin with a solid background,
      // or the one portrait nobody knows when your build's hero is not among the others.
      m.unmarked = all.some((p) => p.me) || !team || all.every((p) => !p.hero) ? 0 : m.unmarked + 1;
      if (m.me === null && m.unmarked >= 12) {
        const from = m.side === 'left' ? 6 : 0;
        const solid = team.map((s, i) => i + from).filter((i) => (covered || []).includes(m.slots[i].hero));
        if (solid.length === 1) m.me = solid[0];
        else if (!solid.length && unknown === 1 && !m.slots.some((s) => s.hero === buildHero)) hidden(from + team.findIndex((s) => !s.hero), buildHero);
      }
      // Or the mark is on the one face nobody knows, while all your teammates are alive and well. You watch a teammate only when you are dead yourself,
      // and then you would be one of those teammates. So that is you, with a skin.
      if (m.me === null && unknown === 1 && !m.slots.some((s) => s.hero === buildHero)) {
        const from = m.side === 'left' ? 6 : 0, i = from + team.findIndex((s) => !s.hero);
        const others = team.every((s, k) => k + from === i || (all[k + from].hero === s.hero && !all[k + from].dead));
        if (all[i].me && !all[i].hero && others && ++m.masked >= 3) hidden(i, buildHero);
      }
      if (marked < 0 || marked === m.me || (m.me !== null && !sure(m.me))) { if (marked === m.me) m.meCount = 0; return; }
      m.meCount = marked === m.meNext ? m.meCount + 1 : 1;
      m.meNext = marked;
      // The unknown one can be you, dead and watching a teammate, so wait longer than most deaths last.
      // In the first minutes nobody is dead yet.
      const start = median(all.map((p) => p.souls).filter((s) => s > 0)) < 1.5;
      if (m.meCount >= (m.me !== null ? 4 : !unknown || m.slots[marked].hero === buildHero ? SURE : start ? 4 : 25)) { m.me = marked; m.meCount = 0; }
    }

    /** The menu and the practice range also show portraits. Most faces should be the ones we know in the same places. */
    function isOtherTeam(r) {
      const seen = r.left.concat(r.right).map((p, i) => [p.hero, m.slots[i].hero]).filter(([now, known]) => now && known);
      const faces = new Set(r.left.concat(r.right).map((p) => p.hero).filter(Boolean)).size;
      if (m.slots.filter((s) => s.hero).length < 4 || faces < 4) return null;
      return seen.filter(([now, known]) => now === known).length < 0.6 * Math.max(seen.length, 1) ? faces : null;
    }

    /** Both teams are there. The practice range has mostly empty places, where the background can look like a hero. */
    function isFull(r) {
      const all = r.left.concat(r.right);
      return all.filter((p) => p.souls > 0).length >= FULL || new Set(all.map((p) => p.hero).filter(Boolean)).size >= FULL;
    }

    function readPlayers(r, buildHero) {
      const all = r.left.concat(r.right);
      if (all.length !== 12) return false;
      all.forEach((p, i) => {
        const s = m.slots[i];
        s.dead = !!p.dead;
        // Heroes do not change during a match. Another face on a place that is known, without souls to read, is an effect over the portrait.
        if (s.hero && p.hero && p.hero !== s.hero && !(p.souls > 0)) return;
        if (p.hero && DATA.heroes[p.hero]) {
          s.count = p.hero === s.next ? s.count + 1 : 1;
          s.next = p.hero;
          if (s.count >= SURE) s.hero = p.hero;
        }
        if (Number.isFinite(p.souls) && p.souls > 0) { s.souls.push(p.souls); if (s.souls.length > 3) s.souls.shift(); }
      });
      if (r.enemy) {
        m.sideCount = r.enemy === m.sideNext ? m.sideCount + 1 : 1;
        m.sideNext = r.enemy;
        if (m.sideCount >= SURE) m.side = r.enemy;
      }
      findMe(all, buildHero, r.covered);
      return true;
    }

    const souls = (i) => (m.slots[i].souls.length >= SURE ? median(m.slots[i].souls) : 0);
    const foes = () => (m.side ? m.slots.map((s, i) => ({ hero: s.hero, souls: souls(i) })).slice(...(m.side === 'left' ? [0, 6] : [6, 12])).filter((e) => e.hero) : []);

    function level(mine, average, now) {
      const over = ([times, extra], slack) => mine >= average * (times - slack) && mine >= average + extra * (slack ? 0.8 : 1);
      if (over(VERY, now === 2 ? SLACK : 0)) return 2;
      return over(STRONG, now >= 1 ? SLACK : 0) ? 1 : 0;
    }

    /** Everybody can be rich but you: then nobody stands out from the average, while the richest enemies are still far ahead of you.
     *  In 91,000 matches a counter against such an enemy won more than another item of the same price, as with a strong one. */
    function farAhead(his, yours, foes, now) {
      const slack = now >= 1 ? SLACK : 0;
      return yours > 0 && his >= yours * (RICHER - slack) && his >= yours + (slack ? 0.8 : 1) && his >= foes * (ABOVE - slack / 2);
    }

    /** Who did most of the damage in two of your last three deaths. Only shown: buying against such an enemy when he is not rich
     *  did not win more than another item (numbers in README). */
    const killers = () => foes().map((e) => e.hero).filter((id) => m.hits.filter((d) => {
      const all = d.reduce((n, x) => n + x[1], 0);
      return d.some((x) => x[0] === id && x[1] >= all * HIT);
    }).length >= 2);

    /** Your souls divided by the enemy average, once most of them are known. */
    function lead() {
      const all = foes().map((e) => e.souls).filter(Boolean), mine = m.me === null ? 0 : souls(m.me);
      return mine && all.length >= 4 ? mine / (all.reduce((a, b) => a + b, 0) / all.length) : null;
    }

    /** Average souls of everybody in the match, once nearly everybody is known. */
    function everybody() {
      const all = m.slots.map((_, i) => souls(i)).filter(Boolean);
      return all.length >= 9 ? Math.round(all.reduce((a, b) => a + b, 0) / all.length * 1000) : 0;
    }

    /** Souls of your team divided by theirs, once nearly everybody is known. */
    function teamLead() {
      if (!m.side) return null;
      const all = m.slots.map((_, i) => souls(i)), part = (from) => all.slice(from, from + 6).filter(Boolean);
      const [left, right] = [part(0), part(6)], mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
      if (left.length < 5 || right.length < 5) return null;
      return m.side === 'left' ? mean(right) / mean(left) : mean(left) / mean(right);
    }

    /** Your souls and the average of the other players in this match, once most of them are known. */
    const pace = () => {
      const mine = m.me === null ? 0 : souls(m.me), rest = m.slots.map((_, i) => (i === m.me ? 0 : souls(i))).filter(Boolean);
      return mine && rest.length >= 8 ? { mine: Math.round(mine * 1000), average: Math.round(rest.reduce((a, b) => a + b, 0) / rest.length * 1000) } : null;
    };
    /** Players on one side who are dead right now. Nobody when the top bar is hidden: then nobody knows, and an old number would be wrong. */
    const fallen = (side) => m.slots.slice(...(side === 'left' ? [0, 6] : [6, 12])).filter((s) => s !== m.slots[m.me] && s.dead).length;
    const away = () => (m.side ? fallen(m.side) : 0), lost = () => (m.side ? fallen(m.side === 'left' ? 'right' : 'left') : 0);

    /** Items the app saw you buy that are off the list now: you took them off, so do not put them back. Parts of an upgrade are not. */
    function leaveOut(owned) {
      const deep = new Set(owned.flatMap((id) => [...inside(id)]));
      for (const id of [...m.auto]) {
        if (owned.includes(id)) continue;
        m.auto.delete(id);
        if (!deep.has(id)) m.ignored.add(id);
      }
    }

    /** Is this your bar? Then it holds at least three quarters of your list. */
    const isOwn = (items, state) => state.owned.length >= 3 && state.owned.filter((id) => items.includes(id)).length >= state.owned.length * 0.75;

    /** Between two readings: is there an item in the bar that you just paid for? It only adds that one item (and takes off one you sold
     *  for it) and leaves everything that counts readings alone. g = { drop, before, purse, items, maybe, shop }; purse is null while the
     *  shop hides your souls. Returns null, or { state, says, id, purse }. */
    function glance(g, state) {
      if (!g || !m.full || m.off || state.build.heroId !== m.build) return null;
      const hidden = g.purse == null;
      // While you are dead the bar can be the one of a teammate. It is yours with the shop open, with the items of your list in it,
      // or when the very first item shows up while you pay for it and you were not dead at the last look.
      const own = isOwn(g.items, state) || (!hidden && !m.fell && !state.owned.length && g.items.length === 1);
      const bar = m.bar || (own ? state.owned : null);
      if (!bar || (m.dim && !g.shop && !own)) return null;
      if (hidden ? !g.shop : g.drop === m.drop) return null;
      leaveOut(state.owned); // Undo pressed since the last reading
      const parts = (id) => [...inside(id)].filter((c) => state.owned.includes(c));
      const price = (id) => DATA.items[id].cost - parts(id).reduce((sum, c) => sum + DATA.items[c].cost, 0);
      const gone = bar.filter((id) => !g.items.includes(id) && !g.maybe.includes(id));
      const unlisted = g.items.filter((id) => DATA.items[id] && !state.owned.includes(id) && !m.ignored.has(id));
      const match = (ids) => ids.flatMap((id) => {
        // Still your own bar? While you are dead it can turn into the one of a teammate. One icon can be hard to read for a moment.
        const other = gone.filter((x) => !inside(id).has(x));
        if (hidden) return other.length < 2 && m.purse !== null && m.purse >= price(id) * 0.95 && planned(state).has(id) ? [{ id, sold: null }] : [];
        if (other.length > 1) return [];
        const paid = g.before - g.purse, sold = other.length && state.owned.includes(other[0]) ? other[0] : null;
        const less = sold ? price(id) - DATA.items[sold].cost / 2 : 0; // half the price of what you sold came back
        if (sold && Math.abs(paid - less) <= 120 && Math.abs(paid - less) < Math.abs(paid - price(id))) return [{ id, sold, unsure: !!m.dim }];
        // Your souls can be out of sight for a while before you buy, and what came in then hides a part of the price. That needs a second look.
        const partly = paid < price(id) * 0.8;
        return paid >= price(id) * 0.5 && paid <= price(id) + 100 && (!partly || (isOwn(g.items, state) && planned(state).has(id))) ? [{ id, sold: null, unsure: partly }] : [];
      });
      // A reading may have seen it first, but not for long. Something that was not there yet goes before that.
      let buys = match(unlisted.filter((id) => !bar.includes(id)));
      if (!buys.length) buys = match(unlisted.filter((id) => bar.includes(id) && (m.seen.get(id) || 0) <= 2));
      // Without your souls as proof, or when it is not in your build, the item has to be there twice in a row.
      const only = buys.length === 1 ? buys[0] : null, deal = only && only.id + '/' + only.sold, twice = !!only && m.hint === deal;
      m.hint = deal; m.hintAge = 0;
      if (!only || ((hidden || only.unsure || !planned(state).has(only.id)) && !twice)) return null;
      const { id, sold } = only, says = ['Saw you buy ' + DATA.items[id].name];
      // Your souls pay for one item only. The last reading may have seen this drop already; otherwise the next one will.
      const cost = price(id) - (sold ? DATA.items[sold].cost / 2 : 0);
      if (!hidden && m.purses.length > 1 && m.purses.at(-1) < g.before - cost / 2) m.used[m.used.length - 1] += cost; else m.owed += cost;
      if (hidden) m.purse = Math.max(0, m.purse - price(id)); else { m.purse = g.purse; m.drop = g.drop; }
      m.auto.add(id); m.hint = null;
      m.bar = g.items.slice();
      if (sold) { state = ENGINE.sell(state, sold); m.auto.delete(sold); m.missing.delete(sold); says.push('Saw you sell ' + DATA.items[sold].name); }
      return { state: ENGINE.buy(state, id, DATA), says, id, purse: m.purse };
    }
    const planned = (state) => new Set(state.build.sections.flatMap((s) => s.items).flatMap((id) => [id, ...inside(id)]));

    // A build you picked in this app stays for your next matches with that hero, until you pick another one here or in the game.
    // Not after a restart: you may have picked another one in the game in the meantime.
    let before = null; // the picked build that was already there when the app started, false for none
    const keeps = (state) => !!state.byHand && before !== null && state.build.id !== before;
    const fresh = (state) => (keeps(state) ? { ...ENGINE.newState(state.build), byHand: true } : ENGINE.newState(state.build));

    /** Takes one reading. Returns the new state, what changed in words, and a hero to find a build for. */
    function step(r, state) {
      if (before === null) before = !!state.byHand && state.build.id;
      const says = [];
      if (r && r.damage && r.damage.gun + r.damage.spirit < LEAST) r = { ...r, damage: null };
      if (++m.hintAge > 1) m.hint = null; // twice in a row means within a few seconds, not in two visits to the shop
      m.off = !r; // the game is not in front: no quick looks until the next full one
      if (!r) { m.bar = null; m.hint = null; }
      if (!r) return { state, says, hero: null, foes: foes().length, purse: m.purse };
      // Other faces: a full new team counts after two looks, a few faces (menu, practice range) only when they stay.
      const faces = r.left.length ? isOtherTeam(r) : null;
      if (faces) {
        if (++m.strange < (faces >= 8 ? SURE : 6)) return { state, says, hero: null, foes: foes().length, purse: m.purse, other: true };
        reset();
        m.build = state.build.heroId;
        m.carried = { owned: new Set(), enemies: [], checked: true };
        return { state: fresh(state), says: ['New match'], hero: null, foes: 0, purse: null };
      }
      if (r.left.length) m.strange = 0;
      // Until both teams were seen, choose nothing: no hero, no build, no items.
      m.full = m.full || isFull(r);
      if (!m.full) return { state, says, hero: null, foes: 0, purse: null, other: true };
      const visible = readPlayers(r, state.build.heroId);
      if (r.purse != null) { m.purse = r.purse; m.purseAge = 0; m.purses.push(r.purse); m.used.push(m.owed); m.owed = 0; if (m.purses.length > 8) { m.purses.shift(); m.used.shift(); } } else if (++m.purseAge > 5) m.purse = null;
      // What was on the list before the app started watching: from earlier in this match, or from an old one.
      if (!m.carried) m.carried = { owned: new Set(state.owned), enemies: state.enemies.map((e) => e.heroId), checked: !state.owned.length };

      // A new match: the enemy team is different, or everybody is back to a small number of souls.
      const known = foes();
      const read = r.left.concat(r.right).map((p) => p.souls).filter((s) => s > 0), frame = median(read);
      if (visible && read.length >= FULL) { // a few numbers say nothing about everybody
        m.low = m.peak > 3 && frame < m.peak * 0.5 ? m.low + 1 : 0;
        if (!m.low) m.peak = Math.max(m.peak, frame);
      }
      const same = known.filter((e) => state.enemies.some((x) => x.heroId === e.hero)).length;
      const others = known.length >= 4 && state.enemies.length >= 4 && same <= 2;
      const stale = m.build === null && read.length >= FULL && frame < 1.2 && state.owned.length > 0;
      if (others || m.low >= 3 || stale) {
        const slots = m.low >= 3 ? null : m.slots, { side, me } = m;
        reset();
        if (slots) { m.slots = slots; m.side = side; m.me = me; }
        m.build = state.build.heroId;
        m.carried = { owned: new Set(), enemies: [], checked: true };
        state = fresh(state);
        says.push('New match');
        if (!slots) return { state, says, hero: null, foes: 0, purse: null };
      }
      // You pressed New match while this match goes on: read your items again instead of taking them for removed by you.
      if (m.fed.size && !state.enemies.length && !state.owned.length && !state.sold.length) {
        for (const x of [m.auto, m.ignored, m.fed, m.manual, m.seen, m.missing, m.absent, m.turn, m.insisted, m.freeWith]) x.clear();
        m.hurt = {};
      }
      if (m.build !== state.build.heroId) { m.auto.clear(); m.ignored.clear(); m.fed.clear(); m.build = state.build.heroId; }

      // Enemies and who is strong
      const now = foes();
      if (now.length) {
        const old = new Map(state.enemies.map((e) => [e.heroId, e]));
        const ids = now.map((e) => e.hero);
        const keep = now.length === 6 ? [] : state.enemies.map((e) => e.heroId).filter((id) => !ids.includes(id));
        const team = [...new Set(ids.concat(keep))].slice(0, 6);
        const rich = m.slots.map((_, i) => souls(i)).filter((s) => s > 0);
        const average = rich.length >= 8 ? rich.reduce((a, b) => a + b, 0) / rich.length : 0;
        const known = now.map((e) => e.souls).filter(Boolean), theirs = known.length >= 4 ? known.reduce((a, b) => a + b, 0) / known.length : Infinity, yours = m.me === null ? 0 : souls(m.me);
        const enemies = team.map((id) => {
          const e = old.get(id) || { heroId: id, fed: 0, lane: false };
          // You changed it yourself, so leave it. Back to what the app had set (Undo): the app follows this enemy again.
          if (m.fed.has(id)) { if (m.fed.get(id) !== e.fed) m.manual.add(id); else m.manual.delete(id); }
          const mine = (now.find((x) => x.hero === id) || {}).souls;
          if (m.manual.has(id) || !average || !mine) return e;
          const next = level(mine, average, e.fed) || (farAhead(mine, yours, theirs, e.fed) ? 1 : 0);
          const at = m.slots.findIndex((s) => s.hero === id);
          if (visible && r.left.concat(r.right)[at].souls > 0) m.turn.set(id, [...(m.turn.get(id) || []), next].slice(-HOLD)); // a number from before says nothing new
          // The last looks all have to be on the same side, and the level is one that each of them supports.
          const last = m.turn.get(id) || [], sure = last.length === HOLD;
          const fed = sure && last.every((n) => n > e.fed) ? Math.min(...last) : sure && last.every((n) => n < e.fed) ? Math.max(...last) : e.fed;
          m.fed.set(id, fed);
          if (fed > e.fed) says.push(DATA.heroes[id].name + (fed === 2 ? ' is very fed' : ' is getting strong'));
          return fed === e.fed ? e : { ...e, fed };
        });
        if (!state.enemies.length && enemies.length) says.push('Found the enemy team');
        if (enemies.length !== state.enemies.length || enemies.some((e, i) => e !== state.enemies[i])) state = { ...state, enemies };
      }

      // Your items. While you are dead the bar can show a teammate's items, so your own portrait has to be alive.
      const mySlot = m.me === null ? null : r.left.concat(r.right)[m.me];
      const blind = m.blind && mySlot && !mySlot.hero && !mySlot.dead;
      // A skin or an effect can make your portrait hard to read while you play on. The mark on it or a bar with the items of your list say you are
      // alive. With fewer than three items so do your souls in view: the game nearly always hides them while you watch a teammate.
      const yours = !!mySlot && !mySlot.hero && !mySlot.dead && !r.damage && (mySlot.me || isOwn(r.items, state) || (r.purse != null && state.owned.length < 3));
      const alive = visible && mySlot && !mySlot.dead && (mySlot.hero === m.slots[m.me].hero || (blind && !r.damage) || yours);
      if (visible) m.dim = !alive;
      const wrongHero = m.me !== null && m.slots[m.me].hero !== state.build.heroId;
      // Without the top bar it is your own bar when the shop is open, or when your souls and the items of your list are in view.
      // The screens at the end of a match can look like the shop, but without your souls and without a single item of yours, or an upgrade of one.
      const plain = !visible && m.me !== null && (r.purse != null ? r.shop || isOwn(r.items, state) : r.shop && (state.owned.length < 3 || r.items.some((x) => DATA.items[x] && [x, ...inside(x)].some((id) => state.owned.includes(id)))));
      if ((alive || plain) && !wrongHero) {
        const there = r.items.filter((id) => DATA.items[id]);
        m.bar = there; m.dim = !visible && m.fell; // the shop shows your own bar, but you can still be dead when it closes
        // Slots that are open now. The last ones unlock during the match.
        const room = r.items.length + (r.free || 0);
        m.roomCount = room === m.room ? m.roomCount + 1 : 1;
        m.room = room;
        // Older logs have no count of padlocks; there only a look without doubtful items tells.
        const closed = r.locked != null ? r.locked : r.free != null && !r.maybe.length && room >= 9 && room <= 12 ? 12 - room : null;
        if (closed !== null && (r.items.length || r.free)) { m.closed.push(Math.min(3, closed)); if (m.closed.length > LOOKS) m.closed.shift(); }
        // Slots never close again, so as many as you filled in two looks are open for sure.
        m.held = m.held.concat(Math.min(12, there.length)).sort((a, b) => b - a).slice(0, 2);
        const slots = Math.max(openSlots(m.closed), m.held[1]);
        if (m.closed.length >= SURE && state.slots !== slots) state = { ...state, slots };
        leaveOut(state.owned);
        // Every slot that ever opened is accounted for: a known item or empty. Then nothing can hide behind a dark icon.
        if (r.free != null && !r.maybe.length && room <= 12 && m.roomCount >= SURE) m.most = Math.max(m.most, room);
        // There are always 12 places, open or closed. Fewer than that in view: one icon is too dark to see. Exactly 12: nothing is hidden, also when
        // a missed padlock made it look like more were open before.
        const allSeen = r.free != null && !r.maybe.length && ((r.locked != null && room + r.locked === 12) || (m.most >= 9 && room >= m.most && (r.locked == null || room + r.locked >= 12)));
        /** Something else is in its place: no more empty slots than when we last saw it. A dark icon could pass for an empty slot,
         *  so for an item with a key that only counts when no slot is empty. */
        const replaced = (id) => allSeen && r.free <= m.freeWith.get(id) && (r.free === 0 || !DATA.items[id].active);
        if (r.free != null) there.forEach((id) => m.freeWith.set(id, r.free));
        if (!m.carried.checked && there.length && now.length >= 4) {
          m.carried.checked = true;
          const sameTeam = now.filter((e) => m.carried.enemies.includes(e.hero)).length >= 3;
          const known = (id) => there.includes(id) || r.maybe.includes(id) || there.some((x) => inside(x).has(id));
          if (!sameTeam && ![...m.carried.owned].some(known)) { // nothing matches, so the list is from an old match
            state = { ...fresh(state), enemies: state.enemies };
            m.carried.owned.clear(); m.auto.clear();
            says.push('New match');
          }
        }
        for (const id of [...m.seen.keys()]) if (!there.includes(id) && !r.maybe.includes(id)) m.seen.delete(id);
        there.forEach((id) => m.seen.set(id, (m.seen.get(id) || 0) + 1));
        // Buying costs souls. The icon and the right drop in your souls in the same look: bought.
        // Without a drop an item has to stay in view longer: an empty slot can look like one.
        const priceOf = (id) => {
          const parts = [...inside(id)].filter((c) => state.owned.includes(c)).reduce((sum, c) => sum + DATA.items[c].cost, 0);
          // Sold something in the same visit? Half its price came back, so your souls dropped less.
          const back = state.owned.filter((o) => m.auto.has(o) && !there.includes(o) && replaced(o) && !inside(id).has(o)).reduce((sum, o) => sum + DATA.items[o].cost / 2, 0);
          return Math.max(DATA.items[id].cost - parts - back, 400);
        };
        /** Which drop in your souls paid for this, less what other items already took from it. */
        const paid = (id, looks) => m.purses.findLastIndex((p, i) => i && i >= m.purses.length - looks && m.purses[i - 1] - p - m.used[i] >= priceOf(id) * 0.8);
        // The dearest item that fits the drop goes first, then the one that was in view longest.
        const bought = there.filter((id) => !state.owned.includes(id) && !m.ignored.has(id))
          .sort((a, b) => DATA.items[b].cost - DATA.items[a].cost || m.seen.get(b) - m.seen.get(a))
          .filter((id) => {
            const now = r.purse != null ? paid(id, 1) : -1, at = now > 0 ? now : paid(id, 8);
            if (m.seen.get(id) < (now > 0 ? 1 : m.purses.length < 2 || at > 0 ? SURE : 5)) return false;
            if (at > 0) m.used[at] += priceOf(id);
            return true;
          }).sort((a, b) => DATA.items[a].cost - DATA.items[b].cost || there.indexOf(a) - there.indexOf(b));
        for (const id of bought) { state = ENGINE.buy(state, id, DATA); m.auto.add(id); }
        if (bought.length) says.push('Saw you buy ' + bought.map((id) => DATA.items[id].name).join(', '));
        there.forEach((id) => { if (state.owned.includes(id)) m.auto.add(id); });

        // Marked by you but clearly not in the bar for a while: a slip, so take it off once. Mark it again and it stays.
        for (const id of state.owned) {
          if (m.auto.has(id) || m.carried.owned.has(id) || m.insisted.has(id)) continue;
          if (there.includes(id) || r.maybe.length || !there.length) { m.absent.delete(id); continue; }
          m.absent.set(id, (m.absent.get(id) || 0) + 1);
          if (m.absent.get(id) < 8) continue;
          m.absent.delete(id); m.insisted.add(id);
          state = ENGINE.undoBuy(state, id);
          says.push(DATA.items[id].name + ' is not in your item bar, so it is off the list');
        }
        const carried = [...m.carried.owned].filter((id) => state.owned.includes(id));
        // The most that selling everything out of sight pays, plus some income. More at once is a kill or an objective, not a sale.
        const sale = state.owned.filter((id) => !there.includes(id)).reduce((sum, id) => sum + DATA.items[id].cost / 2, 0) + 300;
        const packed = there.length === 12 && there.every((id) => state.owned.includes(id)); // all 12 places hold an item of your list: any other one is gone
        for (const id of new Set([...m.auto, ...m.ignored, ...carried])) {
          if (there.includes(id) || r.maybe.includes(id) || !there.length) { m.missing.delete(id); continue; }
          // Selling gives souls back, and an upgrade uses its parts. Otherwise the icon is probably dark while it recharges.
          const back = m.purses.some((p, i) => i && p - m.purses[i - 1] >= DATA.items[id].cost * 0.4 && p - m.purses[i - 1] <= sale);
          const into = there.filter((x) => inside(x).has(id)), usedUp = into.length > 0;
          if (into.some((x) => !m.ignored.has(x)) && state.owned.includes(id)) { m.missing.delete(id); continue; } // not sold: it goes when the upgrade in view counts as bought
          m.missing.set(id, (m.missing.get(id) || 0) + 1);
          if (!packed && m.missing.get(id) < (m.purses.length < 2 || back || usedUp || replaced(id) ? GONE : 15)) continue;
          m.missing.delete(id); m.auto.delete(id); m.ignored.delete(id); m.carried.owned.delete(id);
          if (state.owned.includes(id)) { state = ENGINE.sell(state, id); says.push('No longer in your item bar: ' + DATA.items[id].name); }
        }
      }

      // What killed you. One report per death; the last three deaths decide, and what you set yourself stays.
      // A grey portrait alone is not enough: with little health the screen turns red and your portrait is also hard to read.
      if (!visible) for (const x of m.slots) x.dead = false;
      if (visible) m.down = mySlot && !mySlot.hero && !yours ? m.down + 1 : 0;
      const by = (r.by || []).filter((x) => foes().some((e) => e.hero === x[0]));
      // A new report is a death, also when your portrait can still be read or the top bar is gone (then only with the face of an enemy in it).
      // The game can show the report of your last death again later: the same bars are the same death.
      const again = !!(r.damage && m.report && ['gun', 'spirit'].every((k) => Math.abs(r.damage[k] - m.report[k]) <= 12));
      const died = !!(r.damage && !again && m.up >= SURE && (visible ? mySlot : m.me !== null && by.length && !r.shop));
      if (r.damage) m.report = r.damage;
      const dead = died || !!(visible && mySlot && (mySlot.dead || !mySlot.hero && (r.damage || (!blind && m.down >= 3))));
      if (visible || died) { m.fell = dead; m.back = 0; }
      // Without the top bar: your souls and your own items in view outside the shop, three looks, mean that you are back.
      else if (m.fell && r.purse != null && !r.shop && !r.damage && isOwn(r.items, state) && ++m.back > SURE) m.fell = false;
      m.calm = dead ? 0 : m.calm + (alive ? 1 : 0);
      if (m.calm === CALM && m.deaths.length) {
        const problems = { ...state.problems }, off = ['gun', 'spirit'].filter((key) => m.hurt[key] === true && problems[key] === true);
        for (const key of off) { delete problems[key]; m.hurt[key] = false; }
        m.deaths = [];
        if (off.length) { state = { ...state, problems }; says.push('You have not died for a while, so ' + off.join(' and ') + ' damage is no longer marked as hurting you'); }
      }
      // The first look can come before the last hits are in the report. As long as you are not back, a changed report is the same death.
      const more = !!(r.damage && !again && !died && m.up === 0 && m.deaths.length && !r.shop);
      if (!died && !more) { if (alive && !r.damage) m.up++; } else { // with the report still there you are not back yet
        m.up = 0;
        const gun = r.damage.gun / (r.damage.gun + r.damage.spirit);
        const before = killers();
        if (more) { m.deaths.pop(); m.hits.pop(); }
        m.deaths.push(gun); m.hits.push(by);
        for (const list of [m.deaths, m.hits]) if (list.length > DEATHS) list.shift();
        for (const id of killers()) if (!before.includes(id)) says.push(DATA.heroes[id].name + ' did most of the damage in two of your last deaths');
        const usual = m.deaths.reduce((a, b) => a + b, 0) / m.deaths.length, problems = { ...state.problems };
        const words = [];
        for (const [key, share] of [['gun', usual], ['spirit', 1 - usual]]) {
          const was = problems[key] === true;
          if (was !== (m.hurt[key] === true)) { m.hurt[key] = null; continue; } // yours
          if (m.hurt[key] === null) continue;
          const now = share >= (was ? 0.5 : 0.6);
          if (now === was) continue;
          m.hurt[key] = now;
          if (now) problems[key] = true; else delete problems[key];
          words.push(key + ' damage is ' + (now ? 'now' : 'no longer') + ' marked as hurting you');
        }
        const main = gun >= 0.5 ? Math.round(gun * 100) + '% gun' : Math.round(100 - gun * 100) + '% spirit';
        if (!more || words.length) says.push('You died to ' + main + ' damage' + (words.length ? ', so ' + words.join(' and ') : ''));
        m.lastDeath = main;
        state = { ...state, problems };
      }

      // You play a hero this build is not for: ask once per match.
      const mine = m.me === null ? null : m.slots[m.me].hero;
      const hero = mine && mine !== state.build.heroId && m.asked !== mine ? mine : null;
      if (hero) m.asked = hero;
      return { state, says, hero, me: mine, foes: now.length, purse: m.purse, lead: lead(), teamLead: teamLead(), pace: pace(), away: away(), lost: lost(), souls: m.me === null ? 0 : Math.round(souls(m.me) * 1000), mean: everybody(), death: m.lastDeath, dead, down: dead || (!visible && m.fell && !!(r.purse == null || r.shop || r.damage)), alive: !!alive && !dead, killers: killers(), hurt: Object.keys(m.hurt).filter((k) => m.hurt[k] === true), unknown: m.side ? m.slots.filter((s) => !s.hero).length + (m.blind ? 1 : 0) : 0 };
    }

    /** The watcher starts again and counts the drops in your souls from one. */
    const restart = () => { m.drop = 0; m.hint = null; };

    return { step, glance, reset, restart, keeps };
  }

  const GLANCES = 12; // glances kept per look: there are about eight between two looks

  /** Writes down each look at a match. `send(command, args)` does the saving; `advise(state)` says what the app suggests. */
  function makeLog(send, advise, clock = () => new Date()) {
    let game = null, last = 0, pictures = 0, deadFor = 0, team = [], had = 0, unknown = 0, plan = '', glances = [], more = 0;
    const two = (n) => String(n).padStart(2, '0');
    const time = (d) => [d.getHours(), d.getMinutes(), d.getSeconds()].map(two);

    /** A glance goes into the line of the next look. did = the item it showed you bought, null for nothing, or 'busy' when the app could not use it.
     *  The same one again only counts up n: whether something was there twice in a row matters. */
    record.glance = (g, did) => {
      const { drop, before, purse, items, maybe, shop } = g, now = { drop, before, purse, items, maybe, shop, did };
      const same = glances.at(-1), what = ({ t, n, ...rest }) => JSON.stringify(rest);
      if (same && what(same) === what(now)) { same.n = (same.n || 1) + 1; return; }
      if (glances.length >= GLANCES && typeof did !== 'number') { more++; return; }
      glances.push({ t: time(clock()).join(':'), ...now });
    };
    return record;

    function record(r, out, extra) {
      const seen = glances.length ? { glances, ...(more ? { moreGlances: more } : {}) } : {};
      glances = []; more = 0;
      if (!r || out.other || !out.foes && !out.says.includes('New match')) return;
      const now = clock(), foes = out.state.enemies.map((e) => e.heroId), owned = out.state.owned.length;
      // Also when you pressed New match yourself, or the enemy team is another one.
      const others = foes.length >= 4 && team.length >= 4 && foes.filter((id) => team.includes(id)).length <= 2;
      const emptied = had >= 3 && owned === 0;
      had = owned;
      if (foes.length >= 4) team = foes;
      if (!game || others || emptied || out.says.includes('New match') || now - last > 20 * 60000) {
        game = now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate()) + ' ' + time(now).join('.');
        pictures = 0; deadFor = 0; unknown = 0; plan = '';
      }
      last = now;
      const s = out.state, who = (p) => [p.hero, p.souls].concat(p.me ? ['me'] : p.dead ? ['dead'] : []);
      const line = {
        t: time(now).join(':'), ms: r.ms, how: r.how, left: r.left.map(who), right: r.right.map(who), enemy: r.enemy, items: r.items, maybe: r.maybe, free: r.free, locked: r.locked, shop: r.shop, purse: r.purse, damage: r.damage, by: r.by && r.by.length ? r.by : undefined,
        down: out.away || out.lost ? [out.away, out.lost] : undefined, me: out.me, dead: out.dead, says: out.says, build: s.build.id, byHand: !!s.byHand, owned: s.owned, problems: Object.keys(s.problems), fed: s.enemies.filter((e) => e.fed).map((e) => [e.heroId, e.fed]), advice: advise(s), ...seen, ...extra
      };
      // What the build holds, so that the match can be played again later. With the time in UTC, for a log that is read somewhere else.
      const items = [...new Set(s.build.sections.flatMap((x) => x.items))], key = s.build.id + ':' + items;
      if (key !== plan) { plan = key; line.plan = items; line.epoch = Math.round(now / 1000); }
      deadFor = out.dead ? deadFor + 1 : 0;
      const jobs = [];
      // Two pictures per death: the report may still be sliding in on the first.
      if ((deadFor === 1 || deadFor === 2) && pictures < 60) { line.picture = ++pictures; jobs.push(send('log_picture', { game, number: pictures })); }
      // Someone stays unrecognised: keep one picture of the top bar to find out why.
      unknown = out.unknown && r.left.length ? unknown + 1 : 0;
      if (unknown === 30) jobs.push(send('log_top', { game }));
      jobs.push(send('log_line', { game, line: JSON.stringify(line) }));
      return Promise.all(jobs);
    }
  }

  /** Tells when a match is really going on with the build that is loaded. Another hero gets another build first. */
  function makeStart() {
    let looks = 0;
    return (out) => {
      if (out.me) return out.me === out.state.build.heroId;
      looks = out.foes >= 4 ? looks + 1 : 0;
      return looks >= 15; // your own portrait can stay hard to read
    };
  }

  /** Minutes since a moment the game's log wrote down as "12/25 03:27:12", without a year. */
  function minutesSince(stamp, now = new Date()) {
    const v = /^(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(stamp || '');
    if (!v) return null;
    const [mo, d, h, m, s] = v.slice(1).map(Number), at = (y) => new Date(y, mo - 1, d, h, m, s);
    const then = at(now.getFullYear()) - now > 86400000 ? at(now.getFullYear() - 1) : at(now.getFullYear());
    return (now - then) / 60000;
  }

  if (typeof module !== 'undefined') module.exports = { minutesSince, makeTracker, makeLog, openSlots, makeStart };
  const tauri = g.__TAURI__, app = g.DBH_APP, DATA = g.DBH_DATA;
  if (typeof document === 'undefined' || !tauri || !app) return;

  const KEY = 'dbh-watch';
  let on = true, line = '', bad = '', failed = false; // failed = the watcher stopped by itself
  try { on = localStorage.getItem(KEY) !== 'no'; } catch { /* storage blocked */ }
  const tracker = makeTracker(DATA, g.DBH_ENGINE), started = makeStart();
  if (on) app.wait(true);
  const box = document.createElement('div'), text = document.createElement('p'), button = document.createElement('button');
  box.className = 'watch'; button.type = 'button'; button.className = 'btn';
  const logButton = document.createElement('button');
  logButton.type = 'button'; logButton.className = 'btn';
  logButton.title = 'Saves what the app saw and advised, and a picture of the damage report when you die. It stays in the "matches" folder next to the app.';
  box.append(text, logButton, button);
  let logging = true;
  try { logging = localStorage.getItem('dbh-log') !== 'no'; } catch { /* storage blocked */ }
  const record = makeLog((name, args) => tauri.core.invoke(name, args), (s) => {
    const { next: n, slots } = app.advised() || g.DBH_ENGINE.recommend(s, DATA, g.DBH_KNOWLEDGE);
    return n && { item: n.itemId, kind: n.kind, sell: slots.sell || undefined };
  });
  logButton.addEventListener('click', () => {
    logging = !logging;
    try { localStorage.setItem('dbh-log', logging ? 'yes' : 'no'); } catch { /* storage blocked */ }
    show();
  });
  const show = () => {
    box.classList.toggle('on', on && !bad);
    text.textContent = bad || (on ? line || 'Waiting for Deadlock' : 'Not watching the game. You mark everything yourself.');
    logButton.hidden = !on;
    logButton.textContent = 'Match log: ' + (logging ? 'on' : 'off');
    logButton.setAttribute('aria-pressed', String(logging));
    button.textContent = failed ? 'Try again' : on ? 'Stop watching' : 'Watch the game';
  };
  const names = (list, folder) => Object.values(list).map((x) => ({ id: x.id, active: x.active === true, file: (String(x.image).split('/images/' + folder + '/')[1] || '').replace(/\.\w+$/, '').replace(folder === 'heroes' ? /_(sm|card)$/ : /$^/, '') })).filter((x) => x.file);
  const tell = () => { tracker.restart(); return tauri.core.invoke('watch', { on, heroes: names(DATA.heroes, 'heroes'), items: names(DATA.items, 'items') }).catch((e) => { bad = String(e); show(); }); };
  button.addEventListener('click', () => {
    on = failed || !on; failed = false; bad = ''; line = ''; app.setPurse(null); app.setCoach(null, 0); app.watch(null);
    if (!on) { app.wait(false); hush(); } // you mark everything yourself
    try { localStorage.setItem(KEY, on ? 'yes' : 'no'); } catch { /* storage blocked */ }
    tell(); show();
  });

  // Alerts and the match report (js/coach.js)
  const coach = g.DBH_COACH.makeCoach(DATA);
  let plan;
  let sound = true, voice = true, audio = null, later = 0;
  try { sound = localStorage.getItem('dbh-sound') !== 'no'; } catch { /* storage blocked */ }
  const soundButton = document.createElement('button');
  soundButton.type = 'button'; soundButton.className = 'btn';
  soundButton.title = 'A short sound for a counter you can buy, something to sell first, players who are down, or a tip. A longer one when you should shop now.';
  box.insertBefore(soundButton, logButton);
  const voiceButton = document.createElement('button'), speech = g.speechSynthesis;
  voiceButton.type = 'button'; voiceButton.className = 'btn';
  box.insertBefore(voiceButton, logButton);
  try { voice = localStorage.getItem('dbh-voice') !== 'no'; } catch { /* storage blocked */ }
  const voices = () => (speech ? speech.getVoices() : []);
  function hush() { clearTimeout(later); if (speech) speech.cancel(); }
  let spokeAt = 0; // when the last sentence was given
  /** Says it after the sound. An urgent sentence takes the place of one that is still going, another one waits for it. After ten seconds nothing can still be going. */
  function speak(text, urgent) {
    if (urgent || Date.now() - spokeAt > 10000) hush();
    if (!sound || !voice || !text || !speech) return;
    spokeAt = Date.now();
    later = setTimeout(() => {
      const own = g.DBH_COACH.pickVoice(voices());
      if (!own) return;
      const say = new SpeechSynthesisUtterance(text);
      say.voice = own; say.lang = own.lang;
      speech.speak(say);
    }, urgent ? 1250 : 450);
  }
  function showVoice() {
    const none = !speech || (voices().length > 0 && !g.DBH_COACH.pickVoice(voices()));
    voiceButton.disabled = none;
    voiceButton.textContent = none ? 'Voice: not found' : 'Voice: ' + (voice ? 'on' : 'off');
    voiceButton.title = none ? 'Windows has no English voice yet. Add one in the Windows settings, under Time & language, Speech.'
      : 'Says what to buy after the sound, so you do not have to look at this window. Needs Sound: on.';
    voiceButton.setAttribute('aria-pressed', String(voice && !none));
  }
  voiceButton.addEventListener('click', () => {
    voice = !voice;
    try { localStorage.setItem('dbh-voice', voice ? 'yes' : 'no'); } catch { /* storage blocked */ }
    showVoice(); hush(); speak('Shop now. Buy Extra Health.');
  });
  if (speech) speech.addEventListener('voiceschanged', showVoice); // the list comes in late
  showVoice();
  function beep(urgent) {
    if (!sound) return;
    const tones = [[660, 0], [990, .14]], loud = urgent ? .26 : .18;
    try {
      audio = audio || new AudioContext();
      audio.resume();
      // Urgent: the same two tones, three times in a row and a little louder.
      (urgent ? [0, .4, .8].flatMap((later) => tones.map(([tone, at]) => [tone, at + later])) : tones).forEach(([tone, at]) => {
        const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime + at;
        o.frequency.value = tone; v.gain.setValueAtTime(.0001, t); v.gain.exponentialRampToValueAtTime(loud, t + .02); v.gain.exponentialRampToValueAtTime(.0001, t + .22);
        o.connect(v).connect(audio.destination); o.start(t); o.stop(t + .25);
      });
    } catch { /* no sound device */ }
  }
  const showSound = () => { soundButton.textContent = sound ? 'Sound: on' : 'Sound: off'; soundButton.setAttribute('aria-pressed', String(sound)); };
  soundButton.addEventListener('click', () => { sound = !sound; try { localStorage.setItem('dbh-sound', sound ? 'yes' : 'no'); } catch { /* storage blocked */ } showSound(); hush(); beep(); });
  showSound();

  tauri.event.listen('watch-failed', (e) => { failed = true; app.watch(null); app.wait(false); bad = 'Cannot watch the game: ' + e.payload + '. You can still mark things yourself.'; show(); });
  tauri.event.listen('reading', (e) => {
    if (!on) return;
    if (app.busy()) { if (!e.payload) tracker.step(null, app.state()); return; } // the game is not in front, also with a window of the app open
    const before = app.state(), out = tracker.step(e.payload, before);
    if (left && e.payload && !out.other) { left = false; out.says.unshift('New match'); }
    if (out.says.some((t) => t.startsWith('Saw you buy'))) app.sawBuy = Date.now();
    if (out.hurt) app.hurt = out.hurt; // before the page is drawn again
    app.watch(out, minutesSince(clock)); // before the items change, so the next advice counts with your souls of now
    if (out.state !== before) { if (out.says.length) app.seen(out.says.join('. '), out.state); else app.quiet(out.state); }
    if (app.waiting() && started(out)) app.wait(false);
    if (out.killers) app.setKillers(out.killers);
    app.refresh();
    app.setPurse(out.purse);
    out.minute = minutesSince(clock); out.broker = app.broker(out.minute, clock);
    if (out.says.includes('New match') || plan === undefined) plan = g.DBH_TABS ? g.DBH_TABS.plan(Date.now() / 1000 - 120) : null; // the same tip for the whole match
    out.plan = plan;
    const heard = coach.step(e.payload, out, app.next());
    app.setCoach(heard, out.souls || 0);
    if (heard.ring) { beep(heard.urgent); speak(heard.say, heard.urgent); }
    line = !e.payload ? 'Waiting until Deadlock is in front'
      : out.foes ? 'Watching: ' + (out.purse === null ? '' : out.purse.toLocaleString('en-US') + ' souls, ') + out.state.owned.length + ' items, ' + out.foes + ' of 6 enemies' + (out.death ? '. Last death: ' + out.death : '') : lobby ? 'In the lobby as ' + lobby + '. Another hero in the match? Then the build changes by itself' : 'Watching. No match on screen yet';
    show();
    if (logging) {
      if (quick.length) out.says.push(...quick);
      const saving = record(e.payload, out, { ...(clock ? { start: clock } : {}), gameBuild: out.me ? inGame(out.me) : null });
      if (saving) saving.catch((x) => { line += '. Match log could not be saved: ' + x; show(); });
    }
    quick = [];
    me = out.me || null;
    if (out.hero) loadBuild(out.hero, e.payload.items, false, inGame(out.hero));
    else followGame(out);
    // The app picked this build before it knew what you like to buy. If your items do not fit it, look once more.
    const b = out.state.build, mine = out.state.owned;
    if (picked && !out.state.byHand && !app.lookups.open() && b.id === picked && mine.length >= 4 && app.fit(mine) < mine.length / 3) { picked = null; loadBuild(b.heroId, mine, true, null); }
  }).then(tell);

  // Your souls dropped between two readings: show the next item while you are still in the shop.
  let quick = []; // what was said about these purchases since the last reading, for the match log
  tauri.event.listen('glance', (e) => {
    if (!on || !e.payload) return;
    const busy = app.busy() || app.waiting(), out = busy ? null : tracker.glance(e.payload, app.state());
    if (logging) record.glance(e.payload, busy ? 'busy' : out && out.id);
    if (!out) return;
    app.sawBuy = Date.now();
    const text = out.says.join('. ');
    quick.push(text);
    app.watch(out, minutesSince(clock));
    app.seen(text, out.state);
    app.setPurse(out.purse);
  });

  // The hero you are in the lobby. Often not the one you get, so it only fills the screen until the match shows who you are.
  let shown = null, lobby = '', left = false, clock = null; // left = the old match is behind you, clock = when this one started
  tauri.event.listen('lobby', (e) => {
    clock = (e.payload && e.payload.start) || null;
    const { here, hero: code } = e.payload || {}, hero = code && Object.values(DATA.heroes).find((x) => x.code === code);
    if (!here) { shown = null; lobby = ''; return; }
    if (hero) lobby = hero.name;
    if (!on || !hero || code === shown || app.busy()) return;
    shown = code; left = true; me = null;
    tracker.reset(); // so that faces from the last match do not bring its hero back
    const from = app.state().build;
    if (from.heroId === hero.id && tracker.keeps(app.state())) { app.lookups.drop(); app.lobby(from, true); return; }
    const wanted = app.lookups.ask();
    app.buildFor(hero.id, [], false, inGame(hero.id)).then((build) => {
      if (wanted() && shown === code && lobby && !app.busy() && app.state().build === from) app.lobby(build);
    }, () => { wanted(); setTimeout(() => { if (shown === code) shown = null; }, 20000); });
  });

  // Which build you last used in the game, per hero. A build you pick in this app goes first (see keeps).
  let last = {}, tried = null, me = null;
  tauri.event.listen('last-builds', (e) => {
    const before = last, first = !Object.keys(before).length;
    last = app.gameBuilds = e.payload || {};
    if (first || !on || app.busy()) return;
    // You just chose a build in the game. That also tells which hero you play when your portrait is hard to read.
    const changed = Object.keys(last).filter((code) => last[code] !== before[code]);
    const now = changed.length === 1 && Object.values(DATA.heroes).find((x) => x.code === changed[0]);
    if (now && (me === null || me === now.id)) { tried = last[now.code]; loadBuild(now.id, [], true, tried); }
  });
  const inGame = (heroId) => last[DATA.heroes[heroId].code] || null;
  function followGame(out) {
    const id = out.me && out.me === out.state.build.heroId && !out.state.byHand ? inGame(out.me) : null;
    if (!id || id === out.state.build.id || id === tried || app.lookups.open()) return;
    tried = id; // once: a private build cannot be found online
    loadBuild(out.me, [], true, id);
  }

  let picked = null; // id of a build the app chose, not you
  function loadBuild(heroId, items, again, wanted) {
    const name = DATA.heroes[heroId].name, newest = app.lookups.ask();
    let from = app.state().build, early = false; // early = a saved build is there already
    const soon = (build) => { // the website is slow: a saved build until it answers
      if (!newest(true) || app.busy() || app.state().build !== from || build.id === from.id) return;
      app.useBuild(build, true);
      from = app.state().build; early = true;
    };
    // An answer that comes in while a window of the app is open waits until you close it.
    const whenFree = (f) => (x) => (app.busy() ? setTimeout(() => whenFree(f)(x), 1000) : f(x));
    app.buildFor(heroId, items, again, wanted, soon).then(whenFree((build) => {
      if (!newest() || app.state().build !== from) return;
      if (build.id !== from.id) app.useBuild(build, true); else if (!early) return;
      picked = again || build.id === wanted ? null : build.id;
    }), whenFree(() => {
      if (!newest() || (again && !wanted) || app.state().build !== from) return; // another build in the meantime is a choice, so it stays
      if (again && app.state().build.heroId !== heroId) { loadBuild(heroId, items, false, null); return; } // that hero has no build here yet, so take a public one
      if (again) { bad = 'Your build in the game is not public, so this one stays. Pick another with Change build.'; show(); setTimeout(() => { bad = ''; show(); }, 20000); return; }
      app.noBuild(heroId);
      bad = 'You play ' + name + ', but no build could be loaded' + (app.waiting() ? ' yet.' : '. Pick one with Change build.'); show();
      setTimeout(() => { bad = ''; show(); if (on && app.state().build === from && !app.lookups.open()) loadBuild(heroId, items, false, wanted); }, 20000);
    }));
  }
  document.body.prepend(box);
  show();
})(typeof window !== 'undefined' ? window : globalThis);
