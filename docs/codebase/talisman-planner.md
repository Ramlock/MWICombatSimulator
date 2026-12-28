# Talisman planner

What a player should do about talismans now: wait, or roll, and what. It needs two things: what each talisman line is worth to that player in his own party (this page, "The line values"), and the roll planner that turns values and prices into a plan (`tools/talisman/rollplan/`, described in its own files' heads).

| File | What it does |
|---|---|
| `tools/talisman/values/lines.mjs` | Pure: which runs a measurement needs (`cellsFor`, `setupsFor`), what a run says (`gainsOf`), the line values read off the runs (`lineValues`). |
| `tools/talisman/values/wait.mjs` | Pure: the game's belts (`beltsOf`, `beltWorn`) and the early stop's check (`noEarlyStop`, `settledWait`). |
| `tools/talisman/values/measure.mjs` | The tool the runner forks: makes the runs in rounds, keeps them, writes the values after each round. |
| `tools/whatif/runner/talisman-job.mjs` | The measurement as a plan of the runner's job driver, `chain-job.mjs` (`whatif-places.md`). |

Test: `tools/test/talisman-values.mjs` (synthetic scenario, then a few short runs of the real engine).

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
- **What counts** (`count`): `sure`, a line whose G6 gain is above 0 with its 95 % range, the others are worth 0; `most`, every line at the top of its 99 % range (the early stop's check).
- **A line that changes nothing** (a magic line on a melee player): after 2 seeds in which every run equals the base's, the cell is in `none` and gets no more runs. A skill that gets no experience is there too.

## The rounds and the early stop

`ROUNDS` (8, 16, 32, 64, 96 seeds a cell) of `HOURS` (20) sim hours. After each round but the last, `settledWait` asks: could the runs still to come change the answer "wait"? If not, the measurement ends there (`values.early`, `values.full: false`).

- **The check:** every line at the top of its 99 % range at once; for each belt with a price, the most its talismans could earn within the payback limit beyond what they cost, as slots x the best one-slot plan. When that is under the belt's own price for every belt, "wait" is settled.
- **A belt's price** is its ask or what it costs to craft, whichever is less, as for the cores (`rollplan/prices.mjs`).
- **Why it leans against "wait":** a later slot has fewer lines left than the first, and all lines are rarely at their top together.
- **What it leaves out:** lines count at the mean of their group (two groups of plain lines, the best unique line, the other unique lines), so it is close to the plan's own value and not a proven bound. A belt with no ask and no way to craft it is left out: nobody can buy it now.
- **No check** (`noStop`): with no payback limit given; for a player who wears a belt, whose own talismans one more orb may improve; when a core or an orb has no price.
- **Time of a measurement:** one invented party of three on 8 threads took 69 minutes in full (3,774 runs, 38 cells beside the base) and 6 minutes when the early stop ended it after the first round.
- **Time of a check:** the state space takes a few seconds to build and is kept while the groups keep their sizes (`modelFor`). The first belt that may pay ends the check.

## The job

The folder is `<results>/talisman/<id>/`: `talisman.json` (the record), `request.json`, `cells/<cell>/` (a setups folder per cell), `values/` (`runs.jsonl`, `values.json`, `progress.json`), `decision-market.json`.

| Call | Answer |
|---|---|
| `POST /api/talisman` `{ request, player, decision? }` | `{ id }`, and `resumed: true` when it goes on. `request` is a `/api/search` body: its setups and options are read, nothing is searched. `decision` is `{ limit (days), gain: 'own' \| 'party', market? }`; with no `market`, the request's own. 400 for a player not in the party or a bad decision; 409 while a search or another job runs |
| `GET /api/talisman` | The measurements, newest first |
| `GET /api/talisman/<id>` | The record: `state`, `values` (null until it ends), `decision`, `live: { progress }` while it runs |
| `POST /api/talisman/<id>/stop` | Stops it, or goes on with a stopped or failed one |

- **The decision is no part of the id** (`identity`): it only says when to stop early. Asked again with another limit, gain or market, the same measurement is checked again on the runs it has and goes on only if "wait" is no longer settled. One that ran in full is answered as it is.
- **Prices:** its runs keep the loot prices of the day it started; the decision's market is always the one given.
- **Runs** go through the search's own run processes and run key (`runkey.mjs`), so a change of the simulation starts a new measurement. Each cell has its own setups folder, since no change of `applyOps.mjs` puts a talisman on.
- **Progress:** `round` of `rounds`, `cells` still run, `runsDone`, `runsLeft`, `secondsLeft` (and both for this round), `check` (the last check's figures), `noStop`.

On a synthetic scenario, `cells` names what a cell adds (`{ '<cell>': { loot, supplies: { <player>: Coin } } }`, a day), and `model.expBySkill` the experience an hour by skill; a cell not named is the base's run again.
