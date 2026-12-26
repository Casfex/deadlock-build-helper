---
name: match-review
description: Review a Deadlock match the Build Helper app recorded. Checks whether the app read the items right, whether its advice was followed and made sense, how souls were spent and what killed the player, and says what to fix. Use after a match, or when asked how the last match went.
---

# Match review

1. Run the report from the `deadlock-build-helper` folder. It only reads the log. It also looks the match up at deadlock-api.com, which sends the
   hero and the time of the match (no name, no account). Add `--offline` when the user does not want that.
   - Newest real match: `node sim/review.mjs`
   - All matches: `node sim/review.mjs --list`
   - One match: `node sim/review.mjs "2026-12-25 01.30"` (part of the folder name in `app/matches`)
2. If the report says the match may still be going on, say so and ask whether to review it anyway.
3. Something looks wrong? Look at the looks around that time in `app/matches/<match>/log.jsonl` before you name a cause.
   `glances` in a line are the quick looks at the item bar before it: `did` is the item it counted as bought, null for nothing, `busy` when the app could not use it.
   Death pictures are `death-NN.png` in the same folder.
4. Tell the user, in their language, short and concrete:
   - **Did the app follow the match?** Start with "Checked against the real match": purchases seen, missed and never made, and the delay. That is the only
     part that knows what was really bought; "List equal to the item bar" compares the app with its own reading, so a wrongly recognised icon counts as right there.
     When the match was not found, say that it could not be checked. Then the mistakes that lasted longest.
     Compare with "today's code": a mistake it no longer makes is already fixed.
   - **Advice:** what they bought instead of the advice, and whether the app said what to sell when all slots were full.
   - **You:** unspent souls and deaths. At most two tips, each with a time and a number from the report.
   - **To fix in the app:** at most three points, worst first. Leave it out when there is nothing.

## Rules

- Buying something else than the advice is not a mistake by itself.
- The log does not hold who won, kills, or whether other advice would have worked better. Ask or leave it out; never guess.
- Purchases marked `[by hand]` can be F8 pressed before the app saw the item. That is a miss only when the app never saw it.
- One match proves nothing about how good the advice is. Test advice changes on many matches (`sim/judge.mjs`).
- Change no code during a review. Name the fix and ask first.
- A match that is not on deadlock-api.com can show up later. Do not search with a name or account id.
- Match logs and pictures stay on this computer: never commit or upload `app/`.
