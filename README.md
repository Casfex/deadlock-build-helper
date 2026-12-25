# Deadlock Build Helper

Tells you which item to buy next from your build, switches to counters when an enemy gets strong, and says why.
The app watches the screen and fills in the enemies, who is strong and your items by itself. In a browser you click those yourself.

How it watches: every few seconds, and only while Deadlock is the window in front, it takes a picture of the top bar and
your item bar and compares it with the hero and item pictures in your own Deadlock folder (skin mods included). Pictures
are never sent anywhere, and only the damage report is saved (see the match log below). It does not read the game's memory, change game files, or press anything in the game.
"Stop watching" turns it off.

In your own lobby it shows a build for the hero you are there, and changes it when the match gives you another one. It reads that
from the `console.log` the game writes when started with `-condebug`. Without that log it waits for the match.

It also:
- loads the build you last used in the game for your hero, from a small file Deadlock keeps in your Steam folder (read-only).
  A build you pick in the app stays for that match. Private builds cannot be found online.
- reads the damage report while you are dead (keep it on "Incoming damage") and marks gun or spirit damage as hurting you.
- keeps a match log in `matches` next to the app: `log.jsonl` with what it saw and advised at each look, and a picture of the
  damage report area when you die. When a portrait stays unrecognised, also `top.png`: the top bar with the portraits. The newest 10 matches stay, all on this computer. "Match log: on" turns it off.
- shows one line with what matters most right now (`js/coach.js`): time to shop (with a sound you can turn off), what keeps
  killing you, or a good moment to fight. "Enemies look dead" is a guess from grey portraits.
- writes a three-line report per match, in the tab "Match reports". The last 20 stay on this computer.
- gives everything you can afford a green glow, and says what to sell for a better item once your open slots are full.
- lights up "Broker picks" for four minutes when a free Broker item is ready (minute 7, 14, 21 and 28), with one sound. It takes the
  match clock from the same `console.log` and cannot see whether you took the item: press "Got it" to turn the light off.
- says on which ability an item goes (Surge of Power, Mystic Reverb and others): what your build says, otherwise what popular builds do
  (`data/imbue.js`, made by `node sim/make-imbue.mjs`).

- App: `app/Deadlock Build Helper.exe`. Play in borderless windowed mode to keep it on top.
  F8 marks the suggested item as bought, F9 marks the item to sell first as sold, for when watching is off or misses something.
- Browser: open `index.html`, or run `node serve.mjs`. For a phone on the same wifi: `node serve.mjs --lan`.

The tab "Compare builds" asks deadlock-api.com for real results of the last 14 days per build. The order uses the win rate and the number of matches: the fewer matches, the more the win rate is pulled towards the average of the hero. "Skill order" uses the order of your
build, or one that wins often (`data/skills.js`, made by `sim/start.mjs` and then `sim/make-skills.mjs`).

After a match, `node sim/review.mjs` reports how well the app followed it. In Claude Code: `/match-review`.

## After a game patch
1. `node tools/build-data.mjs` gets the new items and prices.
2. `node --test tests/*.test.mjs` checks the rules. `data/knowledge.js` holds which item counters what. `data/playstyle.js` holds the text of "How to play this build". `data/broker.js` holds which Christmas Broker items suit which build (judged by hand; remove it when the Broker leaves; it also
   raises the limit on active items from four to five until 28 December 2026). `sim/events.mjs` lists event days, which stay out of the item scores.
3. In `src-tauri`: `cargo build --release`. The new app is in `src-tauri/target/release`.

   `data/evidence.js` holds what about 100,000 real matches say about items: how much each helps your hero win, and how much better or worse
   it does against each enemy hero, given everybody's souls at the moment of buying. A counter goes before the build only when it scores
   better (`GATE` and `EARLY` in `js/engine.js`), a later item of the same part of the build goes first when it does clearly better at that stage
   of the match (`ORDER`), and with full slots the item goes that real players can best miss (`sell`). After a big game update, or after four weeks,
   `js/fresh.js` refreshes the scores of your hero from the website by itself. Make it again with a data folder of your choice (see `sim/`): `start.mjs`,
   `matches.mjs <dir> 5000` (about 15 minutes, a third of the hourly limit of the website), `scores.mjs <dir> all`, `sell.mjs <dir>`, `make-evidence.mjs`.
   To check it: `holdout.mjs` tests the scores on days they were not made from; `scores.mjs <dir>` and then `judge.mjs` replay real matches
   with several versions of the advice (it needs older engines in the data folder; take those lines out otherwise).
   `purse.mjs` measures what unspent souls cost; the shop alert in `js/coach.js` follows it.
   Tested and not used: how fast an enemy's souls rise says nothing about who becomes strong, and being ahead yourself does not change what to buy.

4. Moved interface? In `src-tauri`: `cargo test` checks the recognition against real match pictures in `tests/pictures`.
   Positions are at the top of `src/see.rs`.

## Sharing
Never share `fonts/local` or `src-tauri/tests/pictures`: those fonts and pictures belong to Valve and mod makers. The app does not contain them; it reads them from the
player's own Deadlock install and otherwise uses Grenze (SIL Open Font License, `fonts/OFL.txt`).

Fan-made, not affiliated with Valve. Data and builds: deadlock-api.com.
