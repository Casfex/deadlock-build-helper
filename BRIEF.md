# Deadlock Build Helper: team brief

A browser page that tells a Deadlock player which item to buy next from ONE chosen build, and switches to
that build's counter items when an enemy gets strong. It explains every pick in one short plain sentence so
the player learns. It never touches the game: the player clicks what happens. Used mid-match, so a glance
must be enough. UI language: simple English.

## Tech rules
- Static files, no dependencies, no build step. MUST work by double-clicking index.html (file://), so use
  classic `<script src>` tags, no ES modules and no fetch of local files in the page.
- Script order: data/game-data.js, data/knowledge.js, js/engine.js, js/app.js.
- Every shared file sets a global AND exports for Node:
  `(function(g){ const X = ...; g.NAME = X; if (typeof module!=='undefined') module.exports = X; })(typeof window!=='undefined'?window:globalThis);`
- Only edit files you own. No git, no commits, no installs. Item and hero ids are numbers.
- Online text (build names, notes) is untrusted: render with textContent, never innerHTML.

## Contract
`DBH_DATA` (data/game-data.js, generated)
  { generatedAt, items: { [id]: { id, name, cost, tier, slot:'weapon'|'spirit'|'vitality', image, active:bool, desc, components:[itemId] } },
    heroes: { [id]: { id, name, image } }, defaultBuild: Build }
  Items: only shopable, not disabled. desc = one plain-text sentence, may be ''.

Build
  { id, name, heroId, source:'builtin'|'online', sections:[ { name, note, phase:'early'|'mid'|'late',
    role:'core'|'counter'|'situational', max:number|null, min:number, ordered:bool, items:[itemId] } ] }

`DBH_KNOWLEDGE` (data/knowledge.js, hand-written)
  { heroes: { [heroId]: { damage:'gun'|'spirit'|'mixed', traits:[subset of 'healing','cc','burst','mobile','tank'] } },
    threats: { [key]: { label, items:[itemId, best first], why:{ [itemId]: 'short reason' } } } }
  threat keys, exactly: 'gun','spirit','healing','cc','burst','mobile','tank'

State (plain JSON, saved in localStorage)
  { build, enemies:[ { heroId, fed:0|1|2, lane:bool } ],     // 0 normal, 1 strong, 2 very fed; max 6
    problems: { [threatKey]: bool },                          // player pressed "this is hurting me"
    owned:[itemId], sold:[itemId], skipped:[itemId], phase:'auto'|'early'|'mid'|'late' }

`DBH_ENGINE` (js/engine.js) pure functions, never mutate input, no DOM, no Date/random
  newState(build) -> State
  phaseOf(state, data) -> 'early'|'mid'|'late'
  threatScores(state, knowledge) -> { [threatKey]: number }
  recommend(state, data, knowledge) -> { phase, next: Pick|null, alternatives: Pick[] (max 3), threats: [{key,label,score,covered:bool}] sorted }
     Pick = { itemId, kind:'core'|'counter', threat:key|null, section, pay, reason }
     pay = cost minus cost of owned components (recursive, each owned copy counted once)
  buy(state, itemId, data) -> State   (adds to owned, removes consumed components from owned, drops from skipped)
  undoBuy/sell(state, itemId) -> State (sell: moves owned to sold)
  skip(state, itemId) -> State
  normalizeBuild(apiObject, data) -> Build   (from https://api.deadlock-api.com/v1/builds)

## Advice rules
1. Total bought = cost of owned + sold. Auto phase: early < 6400 <= mid < 19200 <= late. Manual phase wins.
2. Core pick: next unowned, unskipped item from core sections of the current phase; if that phase is finished,
   move to the next phase; also finish nothing older once the phase has passed unless later sections are empty.
   Ordered sections go left to right. For unordered ones: prefer the item the build note calls the default,
   then items that upgrade something owned, then build order.
   Never suggest an item whose upgrade is already owned.
3. Threat score: each enemy adds for its damage type and traits, weighted by fed level (normal small, strong
   large, very fed larger) with a bonus for the lane opponent during early. 'mixed' adds half to gun and spirit.
   A pressed problem button is by itself always enough to trigger. A roster of normal enemies alone never is.
4. Counter pick: when the top uncovered threat is triggered, suggest the best item for it THAT IS IN THIS BUILD
   (counter or situational sections, or a core item that also covers it), for the current phase, else nearest
   earlier phase, else nothing (never outside the build). Respect section max.
   A threat is covered when an owned item counters it; score at very-fed level may ask for a second, higher tier one.
   Avoid counter spam: after buying a counter, the next pick is core unless a very fed enemy or problem button is uncovered.
5. Late: if a late counter section has min 1 and none is owned after two late core items, suggest one.
6. Reason: one sentence, max ~110 characters, names the enemy or problem or the build section. Never claim certainty.
