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

  const DBH_PLAY = { profile, guide, rightNow, ROLES, HEROES };
  g.DBH_PLAY = DBH_PLAY;
  if (typeof module !== 'undefined') module.exports = DBH_PLAY;
})(typeof window !== 'undefined' ? window : globalThis);
