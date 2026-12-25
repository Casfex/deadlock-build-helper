// The Broker's Christmas items (December 2026) and which of them suit a build.
// Hand-made from what the items do in the game files, not from win rates. When the Broker leaves the game: delete this
// file, #broker in index.html and renderBroker in js/app.js.
(function (g) {
  const IMAGES = 'https://assets-bucket.deadlock-api.com/assets-api-res/images/items/seasonal/christmas/';
  const TIMES = { 1: 7, 2: 14, 3: 21, 4: 28 }; // minutes into the match

  // [name, slot, score, why]. Score: gun and spirit count for how much of each the build is; the rest only when it applies.
  const TIERS = {
    1: [
      ['Hand Warmers', 'weapon', { gun: 3 }, 'You fire faster the longer you keep shooting'],
      ['Icicle Rounds', 'weapon', { gun: 2, far: .5 }, 'Your next bullet pierces, hits harder and slows'],
      ['Stocking Stuffer', 'weapon', { gun: 2 }, 'Kills give extra bullets that hit harder'],
      ['Christmas Cracker', 'weapon', { gun: 1.2, spirit: .5 }, 'Fire rate and endless ammo when you fight with an ally'],
      ['Peppermint', 'spirit', { spirit: 2.4, close: .6 }, 'Your abilities steal stamina from enemies'],
      ['Wind-Up Toy', 'spirit', { spirit: 2, far: 1 }, 'A stronger ability after not casting for a while'],
      ['Sugar Cookie', 'spirit', { spirit: 2, close: .8 }, 'A short burst of spirit power and healing'],
      ['Jack-in-the-Box', 'spirit', { spirit: 1.3 }, 'A trap that hits, lifts and reveals an enemy'],
      ['Gingerbread Man', 'vitality', { any: 1, close: .5 }, 'You run faster when an enemy hits you'],
      ['Snow Boots', 'vitality', { any: 1 }, 'Slows and knockbacks work less on you'],
    ],
    2: [
      ['Snowblind', 'weapon', { gun: 1.2, head: 2 }, 'Headshots do extra damage and blind the enemy'],
      ['Sleigh Bell', 'weapon', { gun: 1, head: 1.8 }, 'Headshots reveal enemies and hurt them when they move'],
      ['Yule Log', 'weapon', { gun: 2 }, 'Fire rate, damage and lifesteal near the log'],
      ['Snow Shovel', 'weapon', { any: .4, melee: 2.6 }, 'Your heavy melee also hits and slows around you'],
      ['Boxing Day', 'weapon', { any: .4, melee: 2.4 }, 'Heavy melee hits steal souls and give melee damage'],
      ['Advent Calendar', 'spirit', { spirit: 2.5 }, 'One ability gets stronger for the whole match'],
      ['Wish You Were Here', 'spirit', { spirit: 1.9, far: 1 }, 'More spirit damage from far away'],
      ['Icicle Drop', 'spirit', { spirit: 2 }, 'Damage that slows, and holds enemies in the middle'],
      ['Spiked Eggnog', 'vitality', { any: .8, close: 1.6 }, 'Big resists and healing, but you aim worse'],
      ['Return To Sender', 'vitality', { any: .5, melee: 1.5 }, 'Heavy melee and parry send bullets back'],
      ['Christmas Morning', 'vitality', { any: .7 }, 'More drops from crates and statues'],
    ],
    3: [
      ["New Year's Countdown", 'weapon', { gun: 2, head: 1.8 }, 'Headshots start a countdown that ends in a stun'],
      ['Naughty List', 'weapon', { gun: 2.6 }, 'Much more gun damage to enemies who killed you'],
      ['Two Turtle Doves', 'weapon', { gun: 2.3 }, 'Alt-fire hits harder and sends out two doves'],
      ["Scrooge's Ledger", 'weapon', { gun: 2 }, 'Your bullets steal part of what an enemy earns'],
      ['Stroke of Midnight', 'spirit', { spirit: 2.8, any: .2 }, 'Resets all your cooldowns at fixed times'],
      ['Christmas Snare', 'spirit', { spirit: 2.3, far: .3 }, 'Damage, and the enemy cannot get away'],
      ['Rolling Snowball', 'spirit', { spirit: 2.1 }, 'Damage that slows and throws enemies back'],
      ['Christmas Miracle', 'vitality', { any: 1.4, close: 1 }, 'Saves you once when you would die'],
      ['Static Sweater', 'vitality', { any: 1, close: .6 }, 'Stops enemies from shooting when they hit you hard'],
      ['Warm Mittens', 'vitality', { any: .4, melee: 1.6 }, 'Your melee gives allies a shield and fire rate'],
    ],
    4: [
      ['Deep Freeze Rounds', 'weapon', { gun: 3 }, 'Your bullets freeze enemies'],
      ['Popgun', 'weapon', { gun: 2.3, any: .2 }, 'A big blast that also gets you away'],
      ['Candy Cane Hook', 'weapon', { gun: 1.2, close: .6, melee: 1.4 }, 'Pulls you to an enemy with a heavy melee hit'],
      ['Second Helpings', 'spirit', { spirit: 2.8 }, 'Kills heal you and bring your ultimate back sooner'],
      ['Ghost of Christmas Present', 'spirit', { spirit: 2.6 }, 'Casts one of your abilities a second time'],
      ['Star of Wonder', 'spirit', { spirit: 2.4 }, 'Heavy damage that follows an enemy'],
      ['Krampusnacht', 'spirit', { spirit: 1.6, close: .6 }, 'Scares enemies and lowers their resists'],
      ['Letter to Santa', 'spirit', { any: 1.7 }, 'Becomes a Legendary item of your choice later'],
      ['Eight Maids a-Milking', 'vitality', { any: 1, close: 1, leech: .7 }, 'Lifesteal that turns into a shield'],
      ['Ghost of Christmas Past', 'vitality', { any: 1.5 }, 'Go back in time with your old health'],
      ["Long Winter's Nap", 'vitality', { any: 1.2, close: .5 }, 'Sleep to heal a lot'],
    ],
  };

  // A new tier is free at its minute. Nothing on screen tells the app that you took it, so it stops saying so after a while.
  const SAY = 4; // minutes
  /** The tier you can pick up now, or null. minutes = on the match clock. */
  const ready = (minutes, now = Date.now()) => {
    if (!(minutes >= 0) || !here(now)) return null;
    const tier = [4, 3, 2, 1].find((t) => minutes >= TIMES[t]);
    return tier && minutes < TIMES[tier] + SAY ? tier : null;
  };

  // While the Broker is in town you can own five active items instead of four (Valve, 22 December 2026). The update of 25 December
  // closed his stall. Does he come back? Then change this date: the reminder, his picks and the fifth active item all follow it.
  const LEAVES = Date.UTC(2026, 11, 26);
  const here = (now = Date.now()) => now < LEAVES;
  const activeLimit = (now) => (here(now) ? 5 : 4);
  if (g.DBH_KNOWLEDGE) g.DBH_KNOWLEDGE.maxActive = activeLimit(Date.now());

  const { profile } = g.DBH_PLAY || require('./playstyle.js');

  /** The three best Broker items of every tier for this build, best first. */
  function pick(build, DATA, KNOW) {
    const p = profile(build, DATA, KNOW);
    const score = (points) => Object.entries(points).reduce((t, [k, n]) => t + n * p[k], 0);
    return Object.entries(TIERS).map(([tier, rows]) => ({
      tier: Number(tier), minute: TIMES[tier],
      items: rows.map(([name, slot, points, why]) => ({ name, slot, why, score: score(points),
        image: IMAGES + name.toLowerCase().replace(/'/g, '').replace(/[^a-z]+/g, '_') + '.webp' }))
        .sort((a, b) => b.score - a.score).slice(0, 3),
    }));
  }

  const DBH_BROKER = { TIERS, pick, activeLimit, ready, here };
  g.DBH_BROKER = DBH_BROKER;
  if (typeof module !== 'undefined') module.exports = DBH_BROKER;
})(typeof window !== 'undefined' ? window : globalThis);
