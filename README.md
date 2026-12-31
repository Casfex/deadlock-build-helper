# Deadlock Build Helper

Tells you which item to buy next from your build, switches to counters when an enemy gets strong, and says why.
The app watches the screen and fills in the enemies, who is strong and your items by itself. In a browser you click those yourself.

- [Install on Windows](#install-on-windows)
- [Use it on Mac or Linux](#use-it-on-mac-or-linux)
- [Use the Windows app](#use-the-windows-app)
- [What it does](#what-it-does)
- [How it is made](#how-it-is-made)
- [After a game patch](#after-a-game-patch)

## Install on Windows
There is no ready-made download: you build the app once from this code. You need Windows 10 or 11 (64-bit) and Deadlock from Steam.

1. Install the tools. In PowerShell:
   ```powershell
   winget install Git.Git
   winget install Rustlang.Rustup
   winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   ```
   The last one is Microsoft's C++ build tools, which Rust needs on Windows (a few GB). Skip what you already have.
   Windows 11 already has WebView2, which draws the window. On Windows 10 it may be missing: `winget install Microsoft.EdgeWebView2Runtime`.
2. Open a new PowerShell window, so it finds the new tools, and get the code:
   ```powershell
   git clone https://github.com/Casfex/deadlock-build-helper.git
   cd deadlock-build-helper
   ```
3. Build the app. The first time takes a few minutes, because it also downloads and builds the libraries:
   ```powershell
   cd src-tauri
   cargo build --release
   ```
4. Start `src-tauri\target\release\deadlock-build-helper.exe`. It is one file: copy it to any folder you like. The match logs
   are saved in a folder `matches` next to it.
5. In Steam: right-click Deadlock, Properties, Launch options, add `-condebug`. Optional, but the lobby hero and the Broker reminder need it.

**Update:** close the app, run `git pull` and then step 3 again.

**Only the page, without building:** open `index.html` in a browser. Everything works except watching the game: you click enemies and items yourself.

## Use it on Mac or Linux
Watching the game only works on Windows, also when you play Deadlock on Linux through Proton. On Mac and Linux you use the helper in your browser.
You get the same advice, counters, and "Compare builds", but you click the enemies and the items you buy yourself. The shop alerts, the Broker reminder,
match reports and the F8 and F9 keys need the Windows app. There is nothing to build.

1. Get the code. In a terminal:
   ```sh
   git clone https://github.com/Casfex/deadlock-build-helper.git
   cd deadlock-build-helper
   ```
   No git? On a Mac, the first `git` command offers to install it. On Ubuntu or Debian: `sudo apt install git`. On Fedora: `sudo dnf install git`.
   On Arch: `sudo pacman -S git`. Or skip git: on the GitHub page, choose Code, Download ZIP, and unpack it.
2. Open the page:
   ```sh
   open index.html      # Mac
   xdg-open index.html  # Linux
   ```
   Double-clicking `index.html` does the same.
3. Put the browser on a second screen, or use your phone or a laptop on the same wifi. That needs [Node.js](https://nodejs.org):
   ```sh
   node serve.mjs --lan
   ```
   It shows the address to open on the other device. Ctrl+C stops it.

**Update:** run `git pull` in the folder and reload the page.

## Use the Windows app
- Fullscreen and borderless windowed can both be used. In fullscreen the app may not stay on top of the game: put it on a second screen, or listen to the voice.
- When an ordinary copy of the screen does not work in fullscreen, the app asks the graphics card for the picture (Desktop Duplication).
  If it still keeps saying "No match on screen yet" during a match, try borderless. In the match log, `how` says which way was used: `gdi` or `dxgi`.
- Start the app before or during a match.
- It finds your hero, build, enemies and items by itself. "Change build" picks another build.
- F8 marks the suggested item as bought, F9 marks the item to sell first as sold, for when watching is off or misses something.
- On a phone on the same wifi, clicking things yourself: `node serve.mjs --lan` (needs Node.js).

## What it does
How it watches: about every 4 seconds, and only while Deadlock is the window in front, it copies a few small areas of the screen, never all of it:

| Area | When | What it reads |
| --- | --- | --- |
| Top bar | Every look | Heroes, everybody's souls, who is dead |
| Bottom left | Every look | Your items, your open slots and your unspent souls |
| Right edge | Each look, except in the shop | The damage report: gun or spirit, and which heroes |

It compares them with the hero and item pictures in your own Deadlock folder (skin mods included; a skin you add while the app runs counts as soon as you are back in the game). It also reads a few files: which build you
last used, and the game's `console.log`. The pictures never leave your computer, and only the damage report, and sometimes the top bar, are saved (see the match log below).
It does not read the game's memory, change game files, or press anything in the game.
"Stop watching" turns it off.

In your own lobby it shows a build for the hero you are there, and changes it when the match gives you another one. It reads that
from the `console.log` the game writes when started with `-condebug`. Without that log it waits for the match.

It also:
- loads the build you last used in the game for your hero, from a small file Deadlock keeps in your Steam folder (read-only).
  A build you pick in the app stays for your matches with that hero, until you pick another one in the app or in the game, or close the app. Private builds cannot be found online.
- reads the damage report while you are dead (keep it on "Incoming damage") and marks gun or spirit damage as hurting you. The same report shown again later is not another death. It also reads the portraits: an enemy who did most of the damage in two of your last three deaths gets "Kills you".
- says under "What is hurting you" what to watch out for and why: which strong enemies bring it, or that it killed you. You only tap there when the app misses something.
- keeps a match log in `matches` next to the app: `log.jsonl` with what it saw and advised at each look, and a picture of the
  damage report area when you die. When a portrait stays unrecognised, also `top.png`: the top bar with the portraits. The logs of the newest 100 matches and the pictures of the newest 10 stay, all on this computer. "Match log: on" turns it off.
- shows one line with what matters most right now (`js/coach.js`): time to shop (with a sound you can turn off; it turns red and sounds twice more when you keep walking around with enough souls), what keeps
  killing you, when to take an objective (two or more enemies down than teammates), and from minute 20 when not to fight (two or more teammates down than enemies). When nothing is urgent, the same line says how the match goes for you
  and your team, and what to go for. A dead player has a grey portrait with a countdown over it. While the top bar is hidden the app shows no number. The rules come from 7,360 public matches: `sim/moments.md`.
- says out loud what to do after that sound, when it matters: a counter, something to sell first, souls you keep carrying around, or a moment to take or avoid a fight ("Buy Metal Skin, against gun damage.", "3 enemies down. Take a walker."), with an English voice of Windows itself. Nothing is sent away for it. "Voice: on" turns it off.
- writes a three-line report per match, in the tab "Match reports". The last 20 stay on this computer.
  From three matches on it picks one habit to work on, when something stands out: dying while your team has fewer players, dying often, or walking around with enough souls. You see it at the start of the next match, and afterwards how it went.
- stops pushing an item you keep passing by: after three other buys it moves to "Or one of these", until the next phase of the match.
- shows under the advised item which one probably comes after it, so you can get ready for it. In our own recorded matches that was the next purchase 42 out of 58 times.
- checks your souls twice a second between two looks. When they drop, it looks at your items at once, so a purchase shows up in about a second.
- says who or what a counter is for, on the card and out loud ("Buy Armor Piercer, against Silver"), and which part of a big item you can buy first.
- gives everything you can afford a green glow, and says what to sell for a better item once your open slots are full.
- only while the Broker is in the game (he left on 25 December 2026): lights up "Broker picks" for four minutes when a free Broker item is ready (minute 7, 14, 21 and 28), with one sound. It takes the
  match clock from the same `console.log` and cannot see whether you took the item: press "Got it" to turn the light off.
- says on which ability an item goes (Surge of Power, Mystic Reverb and others): what your build says, otherwise what popular builds do
  (`data/imbue.js`, made by `node sim/make-imbue.mjs`).

The tab "Compare builds" asks deadlock-api.com for real results per build since the game last changed that hero; older matches do not count. It shows that day, and when each build was last updated. The order uses the win rate and the number of matches: the fewer matches, the more the win rate is pulled towards the average of the hero. "Most kills" is the same list, ordered by the average kills in a match, with the win rate and deaths next to it. "All heroes" there ranks the best kill build of each hero (asked once a day, 44 requests). The app itself keeps advising the build that wins most. "Skill order" uses the order of your
build, or one that wins often (`data/skills.js`, made by `sim/start.mjs` and then `sim/make-skills.mjs`).

The tab "Top players" shows the same list from matches in which the average rank is Phantom or higher, for builds with at least 100 of those matches. On 44 heroes, the first three of two weeks still won 0.5 ± 0.3 points more than average in the next two weeks. The app keeps advising the build that wins most for all players.

Without a build of your own the app starts from the public build with the best score: win rate and number of matches, counted since the game last changed that hero (`data/patches.js`, made by `node tools/build-patches.mjs` from the patch notes on Steam; run it after a game update).
The core of the early part is finished first (up to 19,200 souls), without the items that do badly on your hero (the page names those and says why); until then only a counter you really need goes in between, never one of 6,400. Replayed in 3,559 real matches, finishing all early items did worse (0.1 points of win chance per item), leaving out the weak ones made no difference.
A counter without results on your hero never goes before the build. What killed you stops counting after about 8 minutes without dying.
Parts such as "Category 4" or "SPIRIT" next to "Early Game" and "Late Game" do not say when to buy them. When few players of your hero own the items in such a part, the app shows them as extra items, with the minute from which they usually have them; when most own them, it is part of the main build. On builds whose authors mark their optional parts themselves, this is right in 78% of the unclear parts (74% before), on heroes it was not tried on. Looking only at players of rank Phantom and up was no better.
When an extra item is hardly better than one from the early, mid or late part, that part goes first. This did not change the win chance on builds and matches it was not tried on before (+0.01 ± 0.01 points); holding extra items back more made it worse.

Builds in Chinese, Korean, Japanese, Russian, Ukrainian and Thai are understood too (`js/words.js`): left to right, choose one, at least two, do not buy, core or optional, and which part of the match. The texts of the best ones are in English (`data/foreign.js`, written by hand, nothing goes to a translation website), with the original under "Original text". Other titles get a short English one made from known words, other notes stay as they are.
Items for defence go in between only while enough of your items are gun or spirit, compared with the players of your hero who do the most damage (`data/pace.js`). How much damage an item goes with counts too (`data/damage.js`).
"Match reports" compares your match, part by part, with those players: souls, deaths and damage items, and what that costs. After three matches the app picks your weakest spot, warns you a minute before it starts, and shows whether that helps. From minute 25 it says once that a death costs more.
All of this comes from 84,000 public matches; make it again with the scripts in `sim/pace/`.
"How to play this build" adds what fits you: up to three items, how to behave in each part of the match, what costs you the most in your last matches, and what every item with a key does and when to press it.
During the match it follows the order of that build. Only a counter goes in between, and only when it does clearly better against this enemy team. The best counter wins: one from the build itself, or at most two from outside it when those are clearly better. "Copy" on "Your match" copies the build you use now: of a public build the number, to look it up in the Build Browser of the game.
Two items answer one hero only: Rebuttal against Billy and Ricochet against Graves (`only` in `data/knowledge.js`). Of five such pairs from a list by players, these two held on 300,000 matches of 28 to 30 December 2026 they were not chosen on: +1.3 +- 0.8 and +0.8 +- 0.8 points of win chance for those who bought them.

**Looking ahead.** While it watches your match, `js/plan.js` works out which purchases, in which order, make you strongest over the next 25 minutes: win chance first, then kills, damage and souls (`data/plan.js`, learned from 276,000 matches of 1 to 27 December 2026; kills, damage and souls from the 168,000 of 1 to 14 December).
It knows your souls, what everybody earns on average, and which item can be paid when. It stays inside the rules of your build: core items in the order of the parts (and left to right where the build says so), at most one counter in a row while core items are left, no item that hardly anybody on your hero buys, and it keeps the item it promised unless another plan is clearly better.
Without a watched match, or with a part of the match picked by hand, `js/engine.js` advises by itself. So it does when you mark what is hurting you, or keep dying to spirit damage, and you have no answer to that yet.

How well does the advice do? Tested once on 19 to 27 December, days it had not learned from, against the advice of before:
- Calculated from what items did for real players at equal souls, 2,400 players: +1.30 +- 0.23 points of win chance. The advice of before did no better than buying the build left to right (+0.06 +- 0.10).
- Real players who bought what the new advice said against those who bought what the old one said, 43,627 purchases: +0.23 +- 0.78 points per purchase. So not worse, but not proven better this way.
- Estimated on earlier days: 0.09 more kills and 360 more damage per 10 minutes, with as many gun and spirit items as before (66%).
It also follows what the author writes above a part: "at least 1" or "always 1" is bought at its moment in that part of the match, "pick 1" stops at one, and "if sub 18 mins" is only advised when you can pay it before minute 18.
An item with such a time limit is only started when you can pay it at least 90 seconds before the end, so the advice does not jump to it and back.
When all slots are full and no swap in the build makes you stronger, it says to keep your items. Both made no measurable difference in win chance on earlier days (0.00 +- 0.01).
With 12 items and souls to spare it now swaps a cheap item for a dear one of the build more easily. Real players who sold an item of 1,600 for one of 6,400 after minute 25 won 3.1 +- 1.9 points more than those who could and did not within three minutes, at equal souls (1 to 18 December, 14,700 moments); for an item of 800 it was 2.3 +- 2.0. The app counts half a point per 1,000 souls put to use, but not while a useful upgrade of an item you own is left to spend them on. Players who do not swap may also simply play worse, so this is no proof.
After that test it also learned to follow "left to right" in a build and a few mistakes were taken out; on earlier days that made no measurable difference (-0.08 +- 0.10).
Later the middle and late part of a build were opened sooner (at 3,200 and 9,600 souls spent instead of 6,400 and 19,200) and more days were added to learn from. Calculated the same way on 15 to 18 December, 1,200 players: +0.41 +- 0.14 points together. The sooner parts alone gave +0.27 +- 0.11 there and +0.18 +- 0.11 on 19 to 27 December. The table in the app was then learned on all these days, so no days are left to test that one on.
In the choice between counters the enemies now weigh more than how good an item always is: in two matches with the same build 45% of the counters are the same instead of 75%, with just as much win chance (+0.02 +- 0.07). An item is no longer sold for one that costs the same or less, and an item that hardly anybody buys no longer holds up the rest of a left to right part.
Nobody has played matches with it to compare yet. Better players may also buy other items for reasons these numbers cannot see.

After a match, `node sim/review.mjs` reports how well the app followed it. It also looks the match up at deadlock-api.com and compares what you really bought
with what the app saw. That sends only your hero and the time of the match; `--offline` leaves it out. Not every match can be found there. In Claude Code: `/match-review`.
It looks in `app/matches` in this folder, so it finds your matches by itself when you copy the exe to a folder `app` here. Is the app somewhere else? Give it the folder of one match:
`node sim/review.mjs "src-tauri/target/release/matches/2026-12-25 01.30.00"`.

## How it is made
The app is a small Rust program with a web page inside, held together by [Tauri 2](https://tauri.app). The Rust part looks at the screen,
the page decides what to advise and shows it.

| Language | What it does | Where |
| --- | --- | --- |
| Rust | Takes the picture, recognises heroes, souls and items, reads Deadlock's own files, saves the match log | `src-tauri/src` |
| JavaScript | The advice, following the match, and everything on the page. No framework, no build step | `js`, `data` |
| HTML and CSS | The page and its looks | `index.html`, `css` |
| JavaScript in Node.js | Tests, and the scripts that learn from real matches. Not needed to use the app | `tests`, `sim`, `tools` |
| Python | Packs an experimental game mod. Not part of the app | `reader-mod` |

From screen to advice:
1. `screen.rs` (with `duplicate.rs` for fullscreen) copies the top bar and your item bar, about every 4 seconds.
2. `see.rs` compares them with the pictures from your own Deadlock folder (`pak.rs` reads those) and `report.rs` reads the damage report.
3. `js/auto.js` turns those looks into facts: who the enemies are, what you bought or sold, who is getting strong.
4. `js/engine.js` picks the next item from your build, the counters in `data/knowledge.js` and the results of real matches in `data/evidence.js`.
5. `js/plan.js` looks ahead with those facts and `data/plan.js`, and decides which item of the build comes first.
6. `js/coach.js` picks the one line that matters now, and `js/app.js` draws it all.

**What it costs your PC** (measured on a Ryzen 9 5900X with an RTX 2070): one look takes about 0.2 seconds of one processor core, every 4 seconds.
That is about 5% of one core, or 0.2% of that whole processor. It uses about 230 MB of memory and 46 MB of video memory. When Deadlock is not in front it does next to nothing.

**Tests:** `node --test tests/*.test.mjs` for the advice and `cargo test` in `src-tauri` for the recognition. The tests on real match pictures
are skipped in a fresh copy: those pictures are not shared.

## After a game patch
1. `node tools/build-data.mjs` gets the new items and prices.
2. `node --test tests/*.test.mjs` checks the rules. `data/knowledge.js` holds which item counters what. `data/playstyle.js` holds the text of "How to play this build". `data/broker.js` holds which Christmas Broker items suit which build (judged by hand; hidden since he left on 25 December 2026; the date `LEAVES` in it
   also decides whether the limit on active items is five or four). `sim/events.mjs` lists event days, which stay out of the item scores.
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
   Tested and not used: how fast an enemy's souls rise says nothing about who becomes strong, and being ahead yourself does not change what to buy. A second gun defence item wins no more than another item of the same price, also when most of the damage you take is gun damage (91,000 matches).
   Buying against the enemy who killed you in two of your last three deaths wins no more than another item of the same price when he is not rich (spirit 0.0 +- 0.4 points, gun -1.0 +- 0.7), so "Kills you" is only shown.
   A cheaper answer to spirit damage first, before saving for a dear one, does not help either: in 91,334 matches a 3,200 answer did as well as other items of 3,200 and a 6,400 answer as well as others of 6,400, also against mostly spirit teams.
   Counting the enemy team 2, 3 or 4 times when choosing a counter (`FOE` in `js/engine.js`) does no better than once: learned on one half of the days and replayed on the other (105,000 matches, two groups of 1,659 and 1,986 players),
   4 scored 0.007 to 0.009 +- 0.005 points per item lower than 2, and 1 scored 0.004 to 0.006 +- 0.004 higher. Playing without counters scored 0.080 lower, so the counters themselves do help.
   The app still uses 4: for winning it makes next to no difference, and the counters differ more from match to match (14 different ones per build against 12 enemy teams, with 1 it is 12).
   Used: a first big spirit defence while most of the damage you take is spirit (+0.7 +- 0.3), and a counter against a spirit hero with 1.25 times your souls (+1.3 +- 0.9).
   Tried and taken out: builds made by the computer, for wins and for kills (commit c12a622 has the last ones). Those for wins were mostly not proven better than the best public builds. Those for kills looked good on paper, for players who bought a part of them, but were not good to play:
   some were half defence, and the advice during a match changed their order. So the app starts from public builds that win in many matches.

4. Moved interface? In `src-tauri`: `cargo test` checks the recognition against real match pictures in `tests/pictures`.
   Positions are at the top of `src/see.rs`.

## Sharing
Never share `fonts/local` or `src-tauri/tests/pictures`: those fonts and pictures belong to Valve and mod makers. The app does not contain them; it reads them from the
player's own Deadlock install and otherwise uses Grenze (SIL Open Font License, `fonts/OFL.txt`).

Fan-made, not affiliated with Valve. Data and builds: deadlock-api.com.
