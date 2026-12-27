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
You get the same advice, counters, "Compare builds" and "Strongest builds", but you click the enemies and the items you buy yourself. The shop alerts, the Broker reminder,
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
| Right edge | Only while somebody in your team is dead | The damage report: gun or spirit, and which heroes |

It compares them with the hero and item pictures in your own Deadlock folder (skin mods included). It also reads a few files: which build you
last used, and the game's `console.log`. The pictures never leave your computer, and only the damage report, and sometimes the top bar, are saved (see the match log below).
It does not read the game's memory, change game files, or press anything in the game.
"Stop watching" turns it off.

In your own lobby it shows a build for the hero you are there, and changes it when the match gives you another one. It reads that
from the `console.log` the game writes when started with `-condebug`. Without that log it waits for the match.

It also:
- loads the build you last used in the game for your hero, from a small file Deadlock keeps in your Steam folder (read-only).
  A build you pick in the app stays for your matches with that hero, until you pick another one in the app or in the game, or close the app. One of our own builds also stays when another build is active in the game, and after a restart. Private builds cannot be found online.
- reads the damage report while you are dead (keep it on "Incoming damage") and marks gun or spirit damage as hurting you. It also reads the portraits: an enemy who did most of the damage in two of your last three deaths gets "Kills you".
- says under "What is hurting you" what to watch out for and why: which strong enemies bring it, or that it killed you. You only tap there when the app misses something.
- keeps a match log in `matches` next to the app: `log.jsonl` with what it saw and advised at each look, and a picture of the
  damage report area when you die. When a portrait stays unrecognised, also `top.png`: the top bar with the portraits. The logs of the newest 100 matches and the pictures of the newest 10 stay, all on this computer. "Match log: on" turns it off.
- shows one line with what matters most right now (`js/coach.js`): time to shop (with a sound you can turn off; it turns red and sounds twice more when you keep walking around with enough souls), what keeps
  killing you, when to take an objective (two or more enemies down than teammates), and from minute 20 when not to fight (two or more teammates down than enemies). When nothing is urgent, the same line says how the match goes for you
  and your team, and what to go for. Who is down is a guess from grey portraits. The rules come from 7,360 public matches: `sim/moments.md`.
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

The tab "Compare builds" asks deadlock-api.com for real results of the last 14 days per build. The order uses the win rate and the number of matches: the fewer matches, the more the win rate is pulled towards the average of the hero. "Skill order" uses the order of your
build, or one that wins often (`data/skills.js`, made by `sim/start.mjs` and then `sim/make-skills.mjs`).

The tab "Strongest builds" ranks the hero and build combinations that win most in this patch (`data/strongest.js`), with the win chance, how far that can be off and on how many
matches it rests. Heroes with too few matches stand apart. "Our own build" was found by the computer: it tried thousands of builds per hero with items and combinations that real players buy, and kept what wins most. Nobody has played it as a whole, so its win chance is an estimate. "Public build" was made by a player. Every entry says what the build is built around: the gun, melee hits, one ability, the ultimate or all abilities, counted from its items. Open an entry to see how to play the hero,
which skills go first, the items in order and what makes it strong; "Use this" loads the build for your match. "Copy for the game", also on the page "Your match" for the build you use now, copies one of our own builds as text for Deadlock (Build Browser, "Create new Build", then the small button "Paste Build" at the top); for a public build you get its name and number to look it up there. "Not played here yet" marks heroes the app has not seen you play; with "I know this hero" in an open entry you take that off. The app remembers this on this computer only.
Without `data/strongest.js` the tab is not there.
The tab "Most kills" has for every hero the build that gets the most kills (`data/kills.js`), next to our strongest build: how many more kills and deaths, and how far that can be off. More kills is not the same as more wins, and the tab says so.
Builds without proven extra kills, or that win less, stand apart under "Think twice".

After a match, `node sim/review.mjs` reports how well the app followed it. It also looks the match up at deadlock-api.com and compares what you really bought
with what the app saw. That sends only your hero and the time of the match; `--offline` leaves it out. Not every match can be found there. In Claude Code: `/match-review`.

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
5. `js/coach.js` picks the one line that matters now, and `js/app.js` draws it all.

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
   Used: a first big spirit defence while most of the damage you take is spirit (+0.7 +- 0.3), and a counter against a spirit hero with 1.25 times your souls (+1.3 +- 0.9).
   The tab "Strongest builds" (`data/strongest.js`) has its own steps, with one data folder: `matches.mjs`, `pack.mjs`, `learn.mjs` (learns what an item is worth together with the
   items you have, the ability you max first and playing with gun, spirit or both; needs 6 GB of memory) and `strongest.mjs`, which evolves a build for each of the 292 ways heroes are played and lets the best compete with public builds. A new build only comes in when players who bought like it won more on later days. `--final`, run after that, does the last test, on days
   nothing was chosen with, and writes the file when the new builds are better. December 2026, 880,000 matches: the 11 builds that came in win 1.7 points more (+- 0.6) than the ones they replaced, at equal souls.
   A build for every way of playing did not beat them on the same days: one of 44 heroes got a new candidate, and in the last test it won 0.5 points more (+- 0.8), so nothing was replaced.
   "Most kills" (`data/kills.js`) comes from `sim/most`: `get.mjs`, `learn.mjs`, `find.mjs`, `test.mjs` with check, `choose.mjs`, `test.mjs` with last, and `make.mjs`, all with one data folder. It learns from the kills, deaths and wins in
   162,000 matches what every item adds on every hero, and picks one build per hero on 35,000 later ones. On 70,000 matches it had not seen, items that promised 1% more kills gave 0.99% (+- 0.01). 38 of the 45 builds surely kill more than our
   strongest build; the mean win chance does not differ (0.6 points more, +- 0.8). The two builds for Grey Talon come from `sim/kills`, which also calculates the damage of Charged Shot.

4. Moved interface? In `src-tauri`: `cargo test` checks the recognition against real match pictures in `tests/pictures`.
   Positions are at the top of `src/see.rs`.

## Sharing
Never share `fonts/local` or `src-tauri/tests/pictures`: those fonts and pictures belong to Valve and mod makers. The app does not contain them; it reads them from the
player's own Deadlock install and otherwise uses Grenze (SIL Open Font License, `fonts/OFL.txt`).

Fan-made, not affiliated with Valve. Data and builds: deadlock-api.com.
