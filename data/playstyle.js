// How to play a build: what kind of build it is, what to do per stage, and what matters right now.
// Hand-written general advice, not from win rates. Four heroes have their own text; the rest get the text of their role.
(function (g) {
  const FAR = [3, 14, 17]; // Vindicta, Holliday, Grey Talon
  const HEAD = [2010028405, 3884003354, 4053935515, 1770441818]; // Headshot Booster, Crippling Headshot, Headhunter, Weakening Headshot
  const MELEE = [26002154, 64550694, 800008313, 1437614329, 465043967, 3190916303]; // Melee Charge ... Spirit Snatch
  const LEECH = [876563814, 865846625, 1055679805, 499683006, 1797283378]; // Spirit Lifesteal, Leech, Vampiric Burst, Bullet Lifesteal, Infuser

  /** What kind of build this is, from the items it always wants. */
  function profile(build, DATA, KNOW) {
    const all = build.sections || [], core = all.filter((s) => s.role === 'core');
    const items = [...new Set((core.length ? core : all).flatMap((s) => s.items))].map((id) => DATA.items[id]).filter(Boolean);
    const souls = (slot) => items.reduce((t, it) => t + (it.slot === slot ? it.cost : 0), 0);
    const hero = KNOW.heroes[build.heroId] || { damage: 'mixed', traits: [] };
    const both = souls('weapon') + souls('spirit');
    const gun = both ? souls('weapon') / both : { gun: 1, spirit: 0 }[hero.damage] ?? .5;
    const has = (ids, n) => (items.filter((it) => ids.includes(it.id)).length >= n ? 1 : 0);
    return { gun, spirit: 1 - gun, any: 1, far: FAR.includes(build.heroId) ? 1 : 0, close: hero.traits.includes('tank') ? 1 : 0,
      head: has(HEAD, 1) * gun, melee: has(MELEE, 2), leech: has(LEECH, 1) };
  }

  /** When to press the key of an active item. Hand-written from the item descriptions in the game (December 2026). */
  const WHEN = {
    2462046703: 'Hatch it as late as you can: it is worth more the longer you keep it.', // Golden Goose Egg
    1672893796: 'At the start of a fight, or just before a big hit lands. Not when the fight is already over.', // Grit
    1710079648: 'Between fights, on you or a hurt teammate. Damage from enemy players stops it, so do not use it in a fight.', // Healing Rite
    2922054143: 'At the start of a duel, on the enemy who shoots you. Good against gun heroes.', // Rusted Barrel
    1976391348: 'When enemies are close: to catch someone who runs, or to slow a group that runs at you.', // Cold Front
    3403085434: 'To chase, to run away, or when an enemy slows you.', // Fleetfoot
    857669956: 'On a teammate who is being attacked: it comes back twice as fast than when you use it on yourself.', // Guardian Ward
    2059712766: 'Hurt or out of stamina in a fight, after enemies used many abilities near you. More stacks heal more.', // Restorative Locket
    3361075077: 'The moment someone starts to shoot you, best when several enemies do.', // Return Fire
    1813726886: 'On a hero who wants to jump or dash away, before they do it. It blocks movement abilities.', // Slowing Hex
    1219329868: 'Just before your team uses its spirit abilities on one enemy.', // Spirit Sap
    3647584222: 'With a full magazine, when enemies stand close together or a wave is in front of you.', // Split Shot
    1932939246: 'Where enemies have to stay: a narrow path, an objective, or on someone who is slowed or stunned.', // Alchemical Fire
    989206714: 'Turn it on when you start shooting and off right after. It keeps costing health.', // Blood Tribute
    709540378: 'As soon as it is ready, on an enemy NPC that gives many souls. The buff lasts long, so do it before a fight.', // Cultist Sacrifice
    3144988365: 'Early in a fight, on a healthy enemy with a lot of health. It cannot kill, so do not save it for the last hit.', // Decay
    2061878743: 'On the enemy with the strongest gun, when they start to shoot you or a teammate.', // Disarming Hex
    3731635960: 'Right after a bad effect hits you: a slow, silence, burn or curse. It does not work while you are stunned or asleep.', // Dispel Magic
    1409190604: 'When you can keep shooting for a few seconds. Use your abilities and dashes first: you cannot during it.', // Fury Trance
    2956256701: 'In a team fight, when you and teammates close to you are all hurt.', // Healing Nova
    2108215830: 'When your team starts a fight or attacks an objective, with teammates and minions close to you.', // Heroic Aura
    1254091416: 'On an enemy in the air, or one who flies or uses a big ability. The stun comes 2 seconds later, so be early.', // Knockdown
    600033864: 'Before the fight, to get high ground or to jump in, or to leave early. It is blocked for 5 seconds after an enemy hero hits you.', // Majestic Leap
    1378931225: 'When a gun hero starts to shoot you, or when you jump at one. It does not stop spirit damage.', // Metal Skin
    1804594021: 'On a teammate who is low or caught: it heals and can pull them to you.', // Rescue Beam
    1798666702: 'Before the fight, to walk up to someone unseen. Your first hits after it are stronger.', // Shadow Weave
    619484391: 'Just before enemies use their abilities, on several at once. It does not stop an ability that is already going.', // Silence Wave
    3270001687: 'To step out of danger or around a corner, or to get close enough for a kill.', // Warp Stone
    3812615317: 'In the middle of a group of enemies, so your team can hit them while they are frozen.', // Arctic Blast
    710436191: 'On a hero who gets away with dashes or movement abilities, at the start of the fight.', // Capacitor
    2407781327: 'When you go in first and enemies are close: you take less damage and they are slowed.', // Colossus
    2617435668: 'On the most dangerous enemy, when they start their big ability or go in. Let your team do the damage: yours is lower.', // Cursed Relic
    1662311306: 'On a teammate who is slowed, silenced or in trouble: it comes back twice as fast than on yourself. It does not remove a stun.', // Divine Barrier
    630839635: 'Right after you used the ability it is linked to, so you can use that one again at once.', // Echo Shard
    2533252781: 'Just before a big ability hits you, or when everybody attacks you. Look for a way out before it ends.', // Ethereal Shift
    2142980412: 'Just before your team bursts one enemy: part of that damage hits them again at the end.', // Focus Lens
    1797283378: 'Just before you use your abilities, best when you are hurt: their damage then heals you.', // Infuser
    2800629741: 'Between fights, to reach a lane or your team fast. Shooting or using an ability ends it.', // Magic Carpet
    1371725689: 'On an enemy far back or in the air, when your team is close enough to follow.', // Phantom Strike
    677738769: 'In a big fight, after you used your ultimate and other abilities. It takes 5 minutes to come back.', // Refresher
    2417568017: 'On the one who stands closest to the enemies, at the start of a team fight.', // Scourge
    3357231760: 'Just before you go in or use your ultimate, or before a stun comes. Once you are stunned or asleep it is too late.', // Unstoppable
    1055679805: 'In the middle of a gun fight, when you are hurt and have an enemy in sight.', // Vampiric Burst
    1152158042: 'When enemies are near each other, just before your team uses its big abilities on that spot.', // Vortex Web
  };

  const ROLES = {
    far: { style: 'Fight from far away. Hit first, and leave before they reach you.',
      early: 'Take safe last hits and hit the enemy when they step up for theirs.',
      mid: 'Join fights from the side or from high ground, behind your team.',
      late: 'Never stand in front. Pick off one enemy before the fight starts, then take an objective.' },
    close: { style: 'Fight up close and stay alive long enough to win it.',
      early: 'Trade when your abilities are ready, back off when they are not.',
      mid: 'Look for short fights near your team and push the lane after a kill.',
      late: 'Go in with your team, never alone. Keep one way out for when it goes wrong.' },
    dive: { style: 'Pick one weak target, burst it down and get out.',
      early: 'Farm well and only go in when your whole combo is ready.',
      mid: 'Look for enemies who farm alone. Two against one is the best fight.',
      late: 'Wait until the enemy has used their stuns, then jump on a damage hero in the back.' },
    control: { style: 'Hold enemies in place so your team can kill them.',
      early: 'Save your stun for when an enemy steps too far forward.',
      mid: 'Move with a teammate. Your control is worth most with someone next to you.',
      late: 'Keep your big ability for the most dangerous enemy, not for the first one you see.' },
    gun: { style: 'Keep shooting for as long as you can. Good position matters more than big plays.',
      early: 'Farm is everything: last hits first, fights second.',
      mid: 'Clear lanes and camps between fights, so your next item comes sooner.',
      late: 'Stay behind your front line and shoot the closest enemy that is safe to hit.' },
    spirit: { style: 'Fight when your abilities are ready, and step back while they recharge.',
      early: 'Use abilities to hit the enemy and the troopers at the same time.',
      mid: 'Group up when your ultimate is ready, farm when it is not.',
      late: 'Start fights with your abilities from cover, then wait for the next round.' },
  };

  const HEROES = {
    17: { needs: 'spirit', // Grey Talon
      style: 'Deal your damage from far away with Charged Shot, and finish with Guided Owl.',
      early: 'Land Charged Shots through the troopers so they hit the enemy too. Keep Spirit Snare for whoever runs at you.',
      mid: 'Farm safely and watch the other lanes: Guided Owl can finish low enemies there. Each kill with it gives permanent spirit power.',
      late: 'Stay far behind your team. Hurt them with Charged Shot first, then use Guided Owl on a low or stunned target.' },
    14: { needs: 'gun', // Holliday
      style: 'You win with headshots. Crackshot makes one hit extra hard, so aim before you shoot.',
      early: 'Hit troopers to get Crackshot back sooner, then use it on the enemy hero. Powder Keg clears the wave.',
      mid: 'Farm quickly between fights. Use Bounce Pad to reach high ground, or to get away.',
      late: 'Shoot from range first. Use Spirit Lasso only on a target your team can reach.' },
    19: { needs: 'spirit', // Shiv
      style: 'Stack knives until they bleed, stay alive, then finish with Killing Blow.',
      early: 'Keep the bleed going with Serrated Knives from range. Dash in only when they are already low.',
      mid: 'Take longer fights: Bloodletting delays the damage you take, so use it to clear part of that before you back off.',
      late: 'Let your team start. Stack bleeds on anyone in reach, then use Killing Blow on whoever gets low.' },
    1: { style: 'Set them on fire and keep them burning. Long fights are good for you.', // Infernus
      early: 'Build up Afterburn with your gun, then use Napalm to make them burn longer.',
      mid: 'Use Flame Dash to stay close or to leave. Keep refreshing the burn instead of going all in.',
      late: 'Flame Dash in with Concussive Combustion when several enemies stand together, and your team is right behind you.' },
  };

  const AGAINST = {
    cc: 'wait until their stun is used before you go in',
    burst: 'do not walk alone, and do not fight them at half health',
    mobile: 'do not chase, let them come to you and your team',
    healing: 'burst them quickly or fight someone else, long fights help them',
    tank: 'leave them for last and kill their team first',
    gun: 'use walls and corners, and do not duel them in the open',
    spirit: 'spread out, and stay out of reach until their abilities are used',
    mixed: 'only fight them with a teammate next to you',
  };
  const HURTS = {
    gun: 'Gun damage is hurting you: fight around corners, not in the open.',
    spirit: 'Spirit damage is hurting you: back off after their first abilities, then go back in while they recharge.',
    healing: 'They heal a lot: end fights quickly or walk away.',
    cc: 'Stuns are hurting you: let a teammate go in first.',
    burst: 'You die fast: stay near your team and heal up before the next fight.',
    mobile: 'They are hard to catch: stay together and stop chasing.',
    tank: 'They are hard to kill: go for the weaker heroes behind them.',
  };

  function guide(build, DATA, KNOW) {
    const p = profile(build, DATA, KNOW), own = HEROES[build.heroId];
    if (own && (!own.needs || p[own.needs] >= .5)) return own;
    const traits = (KNOW.heroes[build.heroId] || { traits: [] }).traits, has = (t) => traits.includes(t);
    return ROLES[p.far ? 'far' : p.close ? 'close' : has('burst') && has('mobile') ? 'dive' : has('cc') && p.spirit >= .5 ? 'control' : p.gun > .5 ? 'gun' : 'spirit'];
  }

  /** What matters most at this moment, at most three things. lead = your souls divided by the enemy average, or null. */
  function rightNow({ state, next, purse, lead, phase, tips }, DATA, KNOW) {
    const out = (tips || []).slice(), num = (n) => n.toLocaleString('en-US');
    if (!tips && next && purse !== null && purse >= next.pay) out.push(`You carry ${num(purse)} souls. Buy ${DATA.items[next.itemId].name} before your next fight.`);
    if (lead && lead < .85) out.push(phase === 'early' ? 'You are behind on souls. Play safe near your guardian and take every last hit you can.' : 'You are behind on souls. Farm the lanes near your side first, and fight only with your team.');
    if (lead && lead > 1.15) out.push('You are ahead on souls. Use it now: win a fight with your team, then take a guardian or walker.');
    const top = state.enemies.filter((e) => e.fed && DATA.heroes[e.heroId]).sort((a, b) => b.fed - a.fed)[0];
    if (top) {
      const k = KNOW.heroes[top.heroId] || { damage: 'mixed', traits: [] };
      const how = ['cc', 'burst', 'mobile', 'healing', 'tank'].find((t) => k.traits.includes(t)) || k.damage;
      out.push(`${DATA.heroes[top.heroId].name} is ${top.fed === 2 ? 'very fed' : 'strong'}: ${AGAINST[how]}.`);
    }
    for (const key of Object.keys(HURTS)) if (state.problems[key]) out.push(HURTS[key]);
    return out.slice(0, 3);
  }

  const DBH_PLAY = { WHEN, profile, guide, rightNow, ROLES, HEROES };
  g.DBH_PLAY = DBH_PLAY;
  if (typeof module !== 'undefined') module.exports = DBH_PLAY;
})(typeof window !== 'undefined' ? window : globalThis);
