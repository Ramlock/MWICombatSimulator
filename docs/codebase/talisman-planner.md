# Talisman planner

What a player should do about talismans now: wait, or roll, and what. It needs what each talisman line is worth to that player in their own party ("The line values"), and turns it, the market and the payback limit into one answer ("The answer") with the roll planner's own model (`tools/talisman/rollplan/`, described in its own files' heads).

| File | What it does |
|---|---|
| `tools/talisman/values/lines.mjs` | Pure: which runs a measurement needs (`cellsFor`, `setupsFor`), what a run says (`gainsOf`), the line values read off the runs (`lineValues`). |
| `tools/talisman/values/wait.mjs` | Pure: the game's belts (`beltsOf`, `beltWorn`) and the early stop's check (`noEarlyStop`, `settledWait`). |
| `tools/talisman/values/done.mjs` | Pure: the early stop's check for a player who wears a belt (`settledDone`). |
| `tools/talisman/plan/slot.mjs` | Pure: one slot planned with the others as they are now (`makeSlotPlanner`): next move, after the roll, keep or refuse, start prices. |
| `tools/talisman/plan/answer.mjs` | Pure: the answer for a player (`createAnswerer`): wait and the prices to watch, the next step, keep or refuse, done. |
| `tools/talisman/rollplan/market.mjs` | Pure: what a core, an orb or a belt costs (`marketPrices`). `prices.mjs` is the same with the game data read from disk. |
| `tools/talisman/values/measure.mjs` | The tool the runner forks: makes the runs in rounds, keeps them, writes the values after each round. |
| `tools/whatif/runner/talisman-job.mjs` | The measurement as a plan of the runner's job driver, `chain-job.mjs` (`whatif-places.md`). |

Tests: `tools/test/talisman-values.mjs` (synthetic scenario, then a few short runs of the real engine); `tools/test/talisman-answer.mjs` (the answer, its parts side by side).

## The line values

A **cell** is the player's own party with one thing changed on the player who wears the talismans. His own talismans are off in every cell, at Talisman Power 0; the others keep theirs.

| Cell | What changes | How it is read |
|---|---|---|
| `base` | Nothing | Every other cell is compared with it |
| `<line>\|G6` | One line at grade 6 | Lower grades: a straight line through 0 |
| `<unique line>\|G3`, `\|G6` | One unique line at two grades | Two straight pieces, 0 to G3 and G3 on |
| `level_<skill>` | The skill 3 levels up (`LEVEL_STEP`) | An experience line: the levels it keeps the player ahead by (`levelLead`), times what a level is worth |

- **Paired:** a cell's gain on a seed is its figure minus the base's on the same seed.
- **Two gains from the same runs** (`gainsOf`): `own`, the player's equal share of the party's loot after tax minus his own food and drinks; `party`, the whole party's loot after tax minus everyone's.
- **Belt power:** `lineValues` scales by 1 + Talisman Power, so one measurement serves every belt. A unique line is read at its scaled grade value, since its gain is not a straight line.
- **What counts** (`count`): `sure`, a line whose G6 gain is above 0 with its 95 % range, the others are worth 0; `most` and `least`, every line at the top or the bottom of its 99 % range (the early stop's checks).
- **The margin a player reads** (`marginOf`) is 99 %. A plan's gain is worked out on each seed by itself, so what the lines' errors share is in it.
- **A line that changes nothing** (a magic line on a melee player): after 2 seeds in which every run equals the base's, the cell is in `none` and gets no more runs. A skill that gets no experience is there too.

## The rounds and the early stop

`ROUNDS` (8, 16, 32, 64, 96 seeds a cell) of `HOURS` (20) sim hours. After each round but the last, `settledWait` asks: could the runs still to come change the answer "wait"? If not, the measurement ends there (`values.early`, `values.full: false`).

- **The check:** every line at the top of its 99 % range at once; for each belt with a price, the most its talismans could earn within the payback limit beyond what they cost, as slots x the best one-slot plan. When that is under the belt's own price for every belt, "wait" is settled.
- **A belt's price** is its ask or what it costs to craft, whichever is less, as for the cores (`rollplan/prices.mjs`).
- **Why it leans against "wait":** a later slot has fewer lines left than the first, and all lines are rarely at their top together.
- **What it leaves out:** lines count at the mean of their group (two groups of plain lines, the best unique line, the other unique lines), so it is close to the plan's own value and not a proven bound. A belt with no ask and no way to craft it is left out: nobody can buy it now.
- **A player who wears a belt** (`settledDone`): the lines on each talisman count at the bottom of their range and every other line at the top. When even so no step on any slot, and no bigger belt, pays back, "done" is settled. The request must name the talismans (`decision.talismans`).
- **No check** (`noStop`): with no payback limit given; for a player who wears a belt when the request does not name the talismans; when a core or an orb has no price.
- **How long it may take, before it starts:** `measureTime(rules, threads, threadSeconds?)`, at most: every cell to its last seed. `values.threadSeconds` is what a run took on one thread in a former measurement.
- **Time of a measurement:** one invented party of three on 8 threads took 69 minutes in full (3,774 runs, 38 cells beside the base) and 6 minutes when the early stop ended it after the first round.
- **Time of a check:** the state space takes a few seconds to build and is kept while the groups keep their sizes (`modelFor`). The first belt that may pay ends the check.

## The answer

`createAnswerer({ rules, items, actions, table }).open(ask)` takes a measurement, a market, the payback limit, whose gain counts, the belt worn, its talismans, savings and Coin per day. It makes no simulation run: new prices need a new `open` and nothing else.

| Call | What it gives | Time, one core |
|---|---|---|
| `answer()` | `wait`; `step` (buy a belt, create, add a line, an orb); `keep` (a roll waits: keep or refuse); `done` with `again`, the next things worth buying. With a belt, a card for each slot | 5 to 7 s the first time |
| `paybacks()` | For a player with no belt: each belt's shortest payback, its price included | about 25 s, 45 s when none pays back in ten years |
| `watch(days)` | The prices to watch: the belt, the Basic core and the Reshaping Orb falling together, every other price as today, for each limit in `days` | about 5 s |

- **What pays:** a plan is worth limit x profit per day less its Coin, the belt's own price included when it has to be bought. Above 0, it pays back within the limit.
- **The order:** a roll that waits first, then every empty slot, then the talismans in slot order, then a bigger belt.
- **Other slots, half rolled:** each talisman is planned with the others as they are now. A line another talisman holds counts for what it adds over that copy (`addedValues`); one held twice belongs to the better copy (`othersFor`).
- **An empty slot after another** plans without the three best plain lines and the best unique one, which the first is likely to take.
- **Groups:** two groups of plain lines, the best unique line, and the other unique lines at their mean. For the talisman in hand, the lines a move keeps count at their own worth.
- **After the roll** (`after`): the exact chance of each group of results that lead to the same step; rows under 1 % share one.
- **Prices to look again at** (`startPrices`): for a core or a belt, the price that changes the answer. For an orb it is on the low side, since later orbs of the same kind stay at today's price.
- **A bigger belt** counts what its Talisman Power adds to the lines held and what its extra slots can earn. The old belt is not sold.
- **Paybacks past ten years** (`LONGEST`) are null.
- **Not in it:** the plan for the exact Coin on hand (savings only say in how many days a step can be paid), and all owned talismans planned together.

## The job

The folder is `<results>/talisman/<id>/`: `talisman.json` (the record), `request.json`, `cells/<cell>/` (a setups folder per cell), `values/` (`runs.jsonl`, `values.json`, `progress.json`), `decision-market.json`.

| Call | Answer |
|---|---|
| `POST /api/talisman` `{ request, player, decision? }` | `{ id }`, and `resumed: true` when it goes on. `request` is a `/api/search` body: its setups and options are read, nothing is searched. `decision` is `{ limit (days), gain: 'own' \| 'party', market?, talismans? }`, `talismans` by slot, `{ lines: [{ id, grade }], lock }` or null; with no `market`, the request's own. 400 for a player not in the party or a bad decision; 409 while a search or another job runs |
| `GET /api/talisman` | The measurements, newest first |
| `GET /api/talisman/<id>` | The record: `state`, `values` (null until it ends), `decision`, `live: { progress }` while it runs |
| `POST /api/talisman/<id>/stop` | Stops it, or goes on with a stopped or failed one |

- **The decision is no part of the id** (`identity`): it only says when to stop early. Asked again with another limit, gain or market, the same measurement is checked again on the runs it has and goes on only if "wait" is no longer settled. One that ran in full is answered as it is.
- **Prices:** its runs keep the loot prices of the day it started; the decision's market is always the one given.
- **Runs** go through the search's own run processes and run key (`runkey.mjs`), so a change of the simulation starts a new measurement. Each cell has its own setups folder, since no change of `applyOps.mjs` puts a talisman on.
- **Progress:** `round` of `rounds`, `cells` still run, `runsDone`, `runsLeft`, `secondsLeft` (and both for this round), `check` (the last check's figures), `noStop`.

On a synthetic scenario, `cells` names what a cell adds (`{ '<cell>': { loot, supplies: { <player>: Coin } } }`, a day), and `model.expBySkill` the experience an hour by skill; a cell not named is the base's run again.
