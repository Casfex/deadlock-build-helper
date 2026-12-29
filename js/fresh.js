/* Keeps the item scores (data/evidence.js) up to date: after a big game update, or when they get old, it asks for the newest results
   of your hero, once a day. Only public match numbers are fetched; nothing about you is sent. */
(function (g) {
  'use strict';
  const API = 'https://api.deadlock-api.com/v1/', DAY = 86400, KEY = 'dbh.fresh.v1';
  const OLD = 28 * DAY;      // scores older than this are refreshed too
  const ENOUGH = 300;        // purchases before a new result counts
  const TRUST = 1.5;         // points a score can easily be off after an update

  /** The newest big update, when the scores are from before it; the start of the last two weeks when they are just old; otherwise null. */
  function since(made, updates, now) {
    const last = Math.max(0, ...(Array.isArray(updates) ? updates : []).map((d) => Date.parse(d) / 1000).filter((t) => t <= now));
    if (last > made) return { from: Math.max(last, now - 14 * DAY), update: last };
    return now - made > OLD ? { from: now - 14 * DAY, update: null } : null;
  }

  /** The stored scores of one hero moved toward new results: the surer the new result, the further. */
  function blend(own, rows, known) {
    const good = rows.filter((r) => known[r.item_id] && r.purchases >= ENOUGH && Number.isFinite(r.wpa) && r.standard_error > 0);
    // The website counts expensive items differently, so only take over differences between items of the same tier.
    const shift = {};
    for (const tier of new Set(good.map((r) => known[r.item_id].tier))) {
      const both = good.filter((r) => known[r.item_id].tier === tier && Number.isFinite(own[r.item_id])), sum = both.reduce((n, r) => n + r.purchases, 0);
      shift[tier] = sum ? both.reduce((n, r) => n + r.purchases * (own[r.item_id] - r.wpa), 0) / sum : 0;
    }
    const out = { ...own }, w0 = 1 / TRUST ** 2;
    for (const r of good) {
      const w = 1 / (r.standard_error ** 2 + 0.25), before = own[r.item_id] || 0;
      out[r.item_id] = Math.round((before * w0 + (r.wpa + shift[known[r.item_id].tier]) * w) / (w0 + w) * 100) / 100;
    }
    return { own: out, used: good.length };
  }

  if (typeof module !== 'undefined') module.exports = { since, blend };
  const app = g.DBH_APP, K = g.DBH_KNOWLEDGE, DATA = g.DBH_DATA;
  if (typeof document === 'undefined' || !app || !K || !K.own) return;

  let kept = {};
  try { kept = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage blocked */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage blocked */ } };
  if (kept.made !== K.made) kept = { made: K.made, heroes: {} };
  const stored = { ...K.own }, tried = {}, day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const get = async (q) => { const r = await fetch(API + q, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(r.status); return r.json(); };

  async function check() {
    const hero = app.state().build.heroId, now = Date.now() / 1000;
    if (!stored[hero] || now - (tried[hero] || 0) < 3600) return;
    tried[hero] = now;
    try {
      if (!Array.isArray(kept.updates) || now - kept.asked > DAY) {
        const days = await get('patches/big-days');
        if (!Array.isArray(days)) throw new Error('no list of updates'); // never keep an answer that can not be read
        kept.updates = days; kept.asked = now; save();
      }
      const old = since(K.made, kept.updates, now);
      if (!old) return;
      let mine = kept.heroes[hero];
      if (!mine || now - mine.at > DAY) {
        const rows = await get(`analytics/item-wpa-stats?hero_ids=${hero}&half_life_days=0&min_unix_timestamp=${Math.floor(old.from)}`);
        mine = kept.heroes[hero] = { at: now, ...blend(stored[hero], rows, DATA.items) };
        save();
      }
      K.own = { ...K.own, [hero]: mine.own };
      const name = DATA.heroes[hero].name;
      if (old.update) app.tell(mine.used >= 30 ? `Big game update on ${day(old.update)}: the advice for ${name} now uses results from after it. New items and prices need a new version of this app.`
        : `Big game update on ${day(old.update)}: there are too few new matches of ${name} yet, so item advice can be off for a few days.`);
      else app.tell('');
    } catch { tried[hero] = now - 3000; /* offline or busy: again in ten minutes */ }
  }
  check();
  setInterval(check, 60000); // cheap: only asks the website when your hero has no results of today
})(typeof window !== 'undefined' ? window : globalThis);
