// Hand-written game knowledge: what each hero threatens you with, and which items answer it.
// Judged on the game data of December 2026. Only normal shop items (tiers 1-4), not the 9999-soul ones.
(function (g) {
  const hero = (damage, ...traits) => ({ damage, traits });

  const heroes = {
    1: hero('mixed'),                               // Infernus
    2: hero('spirit', 'cc'),                        // Seven
    3: hero('gun', 'burst', 'mobile'),              // Vindicta
    4: hero('spirit', 'healing'),                   // Lady Geist
    6: hero('mixed', 'healing', 'cc', 'tank'),      // Abrams
    7: hero('gun', 'cc', 'mobile'),                 // Wraith
    8: hero('spirit', 'healing'),                   // McGinnis
    10: hero('mixed', 'cc'),                        // Paradox
    11: hero('spirit', 'healing', 'cc'),            // Dynamo
    12: hero('spirit', 'healing', 'cc'),            // Kelvin
    13: hero('gun', 'cc'),                          // Haze
    14: hero('mixed', 'cc', 'burst'),               // Holliday
    15: hero('spirit', 'cc', 'burst'),              // Bebop
    16: hero('spirit', 'burst', 'mobile'),          // Calico
    17: hero('spirit', 'burst'),                    // Grey Talon
    18: hero('spirit', 'healing', 'cc', 'tank'),    // Mo & Krill
    19: hero('spirit', 'mobile', 'tank'),           // Shiv
    20: hero('mixed', 'healing', 'cc'),             // Ivy
    25: hero('mixed', 'cc', 'tank'),                // Warden
    27: hero('spirit', 'burst', 'mobile'),          // Yamato
    31: hero('spirit', 'cc', 'burst', 'mobile'),    // Lash
    35: hero('spirit', 'cc', 'tank'),               // Viscous
    50: hero('spirit', 'burst', 'mobile'),          // Pocket
    52: hero('mixed', 'burst'),                     // Mirage
    58: hero('gun', 'cc', 'mobile'),                // Vyper
    60: hero('spirit', 'cc', 'burst'),              // Sinclair
    63: hero('spirit', 'burst', 'mobile'),          // Mina
    64: hero('mixed', 'burst', 'mobile'),           // Drifter
    65: hero('gun', 'burst'),                       // Venator
    66: hero('spirit', 'healing', 'tank'),          // Victor
    67: hero('spirit', 'healing', 'cc'),            // Paige
    69: hero('spirit', 'cc'),                       // The Doorman
    72: hero('mixed', 'cc', 'tank'),                // Billy
    76: hero('mixed'),                              // Graves
    77: hero('spirit', 'burst', 'mobile'),          // Apollo
    78: hero('spirit', 'burst', 'mobile'),          // Deadman Danny
    79: hero('spirit', 'healing', 'cc'),            // Rem
    80: hero('gun', 'mobile', 'tank'),              // Silver
    81: hero('spirit', 'burst'),                    // Celeste
    84: hero('gun', 'tank'),                        // Rat King
    85: hero('spirit', 'cc'),                       // Solomon
    86: hero('spirit', 'cc'),                       // Violet
    87: hero('mixed', 'healing', 'cc'),             // Nurse Harrow
    88: hero('spirit', 'cc'),                       // Baba
  };

  // rows: [itemId, why], best first
  const threat = (label, rows) => ({
    label,
    items: rows.map((r) => r[0]),
    why: Object.fromEntries(rows),
  });

  const threats = {
    gun: threat('Gun damage', [
      [1378931225, 'Makes you immune to bullets for a few seconds'],            // T3 Metal Skin
      [3491236900, 'Has a chance to deflect bullets that hit you'],             // T4 Plated Armor
      [1250307611, 'Enemies who shoot you fire more slowly'],                   // T4 Juggernaut
      [805079544, 'Bullet resist, plus a shield when guns hit you hard'],       // T2 Weapon Shielding
      [2061878743, 'Stops one enemy from shooting for a few seconds'],          // T3 Disarming Hex
      [3140772621, 'Bullet resist, and more of it when you are low'],           // T3 Bullet Resilience
      [2481177645, 'Enemies near you fire more slowly'],                        // T3 Hunter's Aura
      [2407781327, 'Big bullet and spirit resist while it is active'],          // T4 Colossus
      [2037039379, 'Your bullets make the target deal less damage'],            // T4 Inhibitor
      [3270001687, 'Teleport away and gain bullet resist'],                     // T3 Warp Stone
      [1235347618, 'Bullet resist, plus gun damage while you are healthy'],     // T2 Battle Vest
      [1925087134, 'Your spirit damage slows their fire rate'],                 // T2 Suppressor
      [2463960640, 'Hitting heroes with bullets gives you bullet resist'],      // T3 Escalating Resilience
      [3361075077, 'Shoots back at anyone who damages you'],                    // T2 Return Fire
      [2922054143, 'Cheap way to slow one enemy\'s fire rate'],                 // T1 Rusted Barrel
      [2108215830, 'Bullet resist for you and your team when you press it'], // Heroic Aura
    ]),
    spirit: threat('Spirit damage', [
      [1955841979, 'Spirit resist, and cuts one big spirit hit'],               // T4 Spellbreaker
      [2163598980, 'Spirit resist, and more of it when you are low'],           // T3 Spirit Resilience
      [112198670, 'Spirit resist, plus a shield when spirit hits you hard'],    // T2 Spirit Shielding
      [3028234315, 'Spirit resist, and big spirit hits cut your cooldowns'],    // T4 Witchmail
      [2417568017, 'Big spirit resist for you or a friend while active'],       // T4 Scourge
      [2407781327, 'Big bullet and spirit resist while it is active'],          // T4 Colossus
      [2142980412, 'Silences one enemy and lowers their spirit power'],         // T4 Focus Lens
      [1414025773, 'A well-timed parry blocks an enemy ability'],               // T3 Counterspell
      [3190916303, 'Your melee hits steal spirit resist and spirit power'],     // T3 Spirit Snatch
      [3970837787, 'Spirit resist, plus spirit power while healthy'],           // T2 Enchanter's Emblem
      [1219329868, 'Lowers one enemy\'s spirit power'],                         // T2 Spirit Sap
      [2059712766, 'Stores enemy ability casts, then heals you'],               // T2 Restorative Locket
      [1113837674, 'Your bullets build up to a silence'], // Silencer
      [619484391, 'Silences several enemies at once'], // Silence Wave
      [2617435668, 'Stops one enemy from using abilities, gun and items'], // Cursed Relic
      [1409190604, 'Spirit resist while you keep shooting'], // Fury Trance
    ]),
    healing: threat('Healing', [
      [343572757, 'Burns enemies and strongly cuts their healing'],             // T4 Spirit Burn
      [3144988365, 'Drains one enemy and cuts their healing by half'],          // T3 Decay
      [2037039379, 'Your bullets cut their healing and their damage'],          // T4 Inhibitor
      [3696726732, 'Your bullets cause a bleed that cuts healing'],             // T3 Toxic Bullets
      [2603935618, 'Your spirit damage cuts their healing'],                    // T2 Healbane
      [3884003354, 'Your headshots cut their healing and resists'],             // T4 Crippling Headshot
    ]),
    cc: threat('Stuns and control', [
      [3357231760, 'Immune to stuns for a while, use it before they hit'],      // T4 Unstoppable
      [951866250, 'Removes the next stun or silence and shields you'],          // T4 Indomitable
      [1644605047, 'Shields you when you get stunned or silenced'],             // T2 Reactive Barrier
      [1047818222, 'Stuns, slows and other bad effects end sooner'],            // T2 Debuff Reducer
      [3731635960, 'Removes most bad effects, but not while stunned'],          // T3 Dispel Magic
      [1662311306, 'Removes bad effects except stuns, and adds a shield'],      // T4 Divine Barrier
      [1414025773, 'A well-timed parry blocks an enemy ability'],               // T3 Counterspell
      [2447176615, 'Enemy slows hurt you less'],                                // T2 Enduring Speed
    ]),
    burst: threat('Burst damage', [
      [1955841979, 'Cuts the damage of one big spirit hit'],                    // T4 Spellbreaker
      [3361811174, 'Keeps you alive for a moment when you would die'],          // T4 Cheat Death
      [3585132399, 'A lot of extra health to survive a combo'],                 // T3 Fortitude
      [2533252781, 'Cannot be hurt for a moment, use it to dodge'],             // T4 Ethereal Shift
      [1662311306, 'Gives a big shield when you press it'],                     // T4 Divine Barrier
      [112198670, 'Gives a shield after heavy spirit damage'],                  // T2 Spirit Shielding
      [805079544, 'Gives a shield after heavy gun damage'],                     // T2 Weapon Shielding
      [857669956, 'Gives you or a friend a shield when you press it'],          // T2 Guardian Ward
      [3633614685, 'Cheap extra health, so you die less quickly'],              // T1 Extra Health
      [1672893796, 'Cheap short shield when you press it'],                     // T1 Grit
      [2820116164, 'Gives a big shield when you use your ultimate'], // Diviner's Kevlar
      [600033864, 'Gets you out of a fight, with a shield'], // Majestic Leap
    ]),
    mobile: threat('Hard to catch', [
      [1813726886, 'Slows one enemy and blocks their movement abilities'],      // T2 Slowing Hex
      [710436191, 'Strong slow that also stops dashes and movement skills'],    // T4 Capacitor
      [1254091416, 'Stuns one enemy, and longer if they are in the air'],       // T3 Knockdown
      [1152158042, 'Pulls enemies together and slows them'],                    // T4 Vortex Web
      [1371725689, 'Teleports you to an enemy and pulls them down'],            // T4 Phantom Strike
      [3812615317, 'Freezes enemies near you, then slows them'],                // T4 Arctic Blast
      [3791587546, 'Your bullets build up a slow, and hit harder'],             // T3 Weighted Shots
      [393974127, 'Your bullets build up a slow'],                              // T2 Slowing Bullets
      [1102081447, 'Your spirit damage slows them'],                            // T2 Mystic Slow
      [1976391348, 'Ice blast that slows enemies near you'],                    // T2 Cold Front
    ]),
    tank: threat('Tanky enemies', [
      [3696726732, 'Bleed takes a part of their max health'],                   // T3 Toxic Bullets
      [3005970438, 'Your spirit damage grows the longer you hit them'],         // T4 Escalating Exposure
      [673001892, 'Your bullets can ignore their bullet resist'],               // T4 Armor Piercer
      [2121044373, 'Big ability hits also take part of their health'],          // T3 Tankbuster
      [3144988365, 'Damage over time based on their current health'],           // T3 Decay
      [1282141666, 'Your bullets steal max health for a while'],                // T4 Siphon Bullets
      [2417568017, 'Aura that takes a part of their max health'],               // T4 Scourge
      [3884003354, 'Your headshots lower their bullet and spirit resist'],      // T4 Crippling Headshot
      [4075861416, 'Your bullets lower their spirit resist'],                   // T3 Spirit Rend
      [2678489038, 'Your bullets lower their bullet resist while healthy'],     // T3 Hollow Point
      [1144549437, 'Your bullets lower their spirit resist'],                   // T2 Spirit Shredder
      [2971868509, 'Your spirit damage lowers their bullet resist'],            // T2 Bullet Resist Shredder
      [2081037738, 'Your spirit damage lowers their spirit resist'],            // T2 Mystic Vulnerability
      [1770441818, 'Your headshots lower their bullet resist'],                 // T2 Weakening Headshot
      [465043967, 'Your melee hits lower their spirit resist'],                 // T1 Spirit Strike
      [800008313, 'Your melee hits lower their bullet resist'], // Crushing Fists
      [1932939246, 'Burns an area and lowers their bullet resist'], // Alchemical Fire
    ]),
  };

  // Answers to one hero only, on top of the lists above. Each held on 300,000 matches of 28 to 30 December 2026 that it was not chosen on.
  const only = {
    72: { 4204808176: 'Parry a punch to heal and hit back' },                   // Billy: T1 Rebuttal
    76: { 2480592370: 'Your bullets also hit the enemies near your target' },   // Graves: T4 Ricochet
  };

  const DBH_KNOWLEDGE = { heroes, threats, only };
  g.DBH_KNOWLEDGE = DBH_KNOWLEDGE;
  if (typeof module !== 'undefined') module.exports = DBH_KNOWLEDGE;
})(typeof window !== 'undefined' ? window : globalThis);
