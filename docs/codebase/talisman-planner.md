# Talisman planner

What a player should do about talismans now: wait, or roll, and what. It needs what each talisman line is worth to that player in their own party ("The line values"), and turns it, the market and the payback limit into one answer ("The answer") with the roll planner's own model (`tools/talisman/rollplan/`, described in its own files' heads). The player sees it in the Talisman planner window ("The window").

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
| `src/talisman/window.mjs` | The window (`#talismanModal`): reads the page, starts and follows the measurement, asks for the answer, draws. |
| `src/talisman/model.mjs` | Pure: the player's talismans, the request, when a kept measurement is too old, what the browser keeps. |
| `src/talisman/view.mjs` | Pure: every text and table of the window, as HTML. |
| `src/talisman/live.mjs` | The window's end of the live link with the game page, and what the game page is told of an answer. |
| `src/talisman/answerWorker.mjs` | The Web Worker that works the answer out. |

Tests: `tools/test/talisman-values.mjs` (synthetic scenario, then a few short runs of the real engine); `tools/test/talisman-answer.mjs` (the answer, its parts side by side); `tools/test/talisman-window.mjs` (the window's logic and text, in Node); `tools/test/talisman-window-page.mjs` (the window in the built page, with a real runner on a synthetic scenario). The last two share the invented party of `tools/test/synthetic/talisman-window.mjs`.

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
- **Time of a measurement:** one invented party of three on 8 threads took 69 minutes in full (3,774 runs, 38 cells beside the base) and 6 minutes when the early stop ended it after the first round. A lighter invented party, started in the window with a limit of 20,000 days, took 27 minutes in full on 8 threads (3,210 runs, 33 cells), and its answer about half a minute more.
- **Time of a check:** the state space takes a few seconds to build and is kept while the groups keep their sizes (`modelFor`). The first belt that may pay ends the check.

## The answer

`createAnswerer({ rules, items, actions, table }).open(ask)` takes a measurement, a market, the payback limit, whose gain counts, the belt worn, its talismans, savings and Coin per day. It makes no simulation run: new prices need a new `open` and nothing else.

| Call | What it gives | Time, one core |
|---|---|---|
| `answer()` | `wait`; `step` (buy a belt, create, add a line, an orb); `keep` (a roll waits: keep or refuse); `done` with `again`, the next things worth buying. With a belt, a card for each slot | 5 to 7 s the first time |
| `biggerNow()` | For a player with a belt: the bigger belt that already pays back within the limit while a slot still has a step, or null | about 2 s |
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

## The window

The Talisman planner button stands beside the What-if button. `createTalismanWindow(deps)` (`window.mjs`) gets everything of the page from `initTalismanPlanner` in `src/main.js`, and draws under the settings (`#tpAnswer`) at every change.

| What | Where it comes from |
|---|---|
| Party | The players the What-if window has ticked, or would tick at its first open (also when every player was unticked there). Two players of one name: a line says so, and nothing is measured |
| Place | The zone and tier picked on the page, named under Player. The page may be set to simulate a dungeon, a labyrinth or all zones instead: the window still takes that zone, as the What-if window does, and one line says so and names it |
| Belt | The game page ("The live link"), else the player's setup on the page, or chosen by hand |
| Talismans | The game page ("The live link"), else `talismanInventory` of the kept Tracker export, else the page's own lines by their slot, else typed ("Edit lines"). Lines with no slot on a belt of two or three are "not known": the window asks for the export |
| Savings | The Coin of the game page, else `coin` of the kept export, or typed |
| Coin per day | The measured party's own figure for the wearer (`ownPerDay`: the base cell plus what the belt's talismans add), or typed |
| Payback limit, whose gain | Settings, 180 days and "My share" until changed |

- **The runner:** found by the What-if window's own check (`whatIfCheckRunner`, `whatif-window.md`); `runnerLine` turns each of its views but `search` into one line that says what to do.
- **The measurement:** started with the market of now, the limit, the gain and the talismans, so it can stop early. The time shown before it starts is `measureTime`'s, with the seconds a run took last time when known. A closed window leaves it running; the next open follows it.
- **A roll that waits** is a question the early stop does not settle, so the talismans stay out of the request then and the measurement runs in full.
- **What the browser keeps** (localStorage): `talismanPlanner` (limit, gain) and `talismanPlanner:<player>`: the line values, the measurement's key (`measureKey`) and simulation version, the open job, what was typed, and the last state the game page told (`live`). That state stands over the export until an import brings others (`importMark`); typed talismans stand over both until an import or the game brings others.
- **The party sent and compared** is `settledSetup`'s: only what a run reads of a setup, in a fixed order. The page writes a player's setup anew when its tab is shown (another order, default triggers written out, rooms at 0), and that is no other party: no old note, and a stopped measurement goes on.
- **Too old** (`isStale`): the party, the place, an option or the simulation changed since. The answer stays, with a note and a button to measure again.
- **A waiting roll** is named by the game's own two buttons in each language, **Use New Roll** and **Keep Current** (`talismansPanel` of the game's texts in `js/i18n.js`; `talisman-window.mjs` compares them). "Keep" alone would mean the new roll to one player and the old lines to the next.
- **Without the live link** nobody has to type after each roll: the table "After the roll" already says what to do with each result, and the text under the step says that only a new roll that is used has to be typed.
- **The answer** comes in parts from the worker (`answer`, then the tables, `bigger`), each drawn as it arrives; a new question drops the older one between two parts. `more`: the measurement stopped early and does not settle this question, so the window asks to go on with it.
- **"If you bought today anyway"** holds each belt's quickest payback and stands under "Wait" only: a belt to buy now is the one worth most by the limit, which need not be the quickest.
- **"Look again when"** shows the nearest five, and none that would have to fall under 5 % of today's price.
- **Figures** follow the site's number format, a gain with its 99 % margin; days are whole.
- **Not read:** a talisman with no combat line shows as an empty slot.

## The live link

With the MWI Combat Tracker (`userscript/mwics-exporter.user.js`) in the same browser, no export and no import is needed while rolling: the game page tells each change, the open window answers, and the game page gets the answer.

| Part | Where |
|---|---|
| The window's end | `src/talisman/live.mjs` (`createLive`, `answerFor`), `heard` and `publish` in `window.mjs` |
| The game page's end | `createTalismanLink`, `talismanLinkState` (pure, tested in Node), wired by `startTalismanLink` and `tellTalismans` |
| What the game page says | `talismanSays` (pure: the box's words for each state, `TALISMAN_TEXT` in three languages), `createTalismanBox` (the element, with a shadow root of its own, that stands wherever it is put), `drawTalismanBox` and `syncTalismanBox` (the switch `talismanBox` in the Tracker's settings, on by default) |
| Between them | Two values of the script's storage, one a direction (`LINK.GAME_KEY`, `LINK.PLANNER_KEY`). On the simulator page the script passes them on as two events of the document (`startPlannerRelay`), and only to a page that has the planner window |

- **Events, no poll.** Each end hears the other's value the moment it is written (`GM_addValueChangeListener`). The planner's tab is hidden while its player plays, and Chrome slows the timers of a hidden page down to one a minute after five minutes; nothing on the way from a roll to its answer waits for a timer there. The window holds a shared Web Lock while it is open, as a page with one is not frozen. Two things of a hidden window do wait up to a minute: the look whether a measurement has ended, and typed settings.
- **What the game page tells:** character, belt, equipped talismans with a waiting roll, Coin. At the page's load, at every change, when a window opens or changes its player, and for the Coin alone at most every 30 s.
- **`sig`** names one exact state of the talismans (belt, and each talisman's id, slot, lock, lines and waiting roll). An answer carries the `sig` it was worked out for, and the game page shows it as current only while that is its own.
- **What the window tells:** the answer (`answerFor`: the step, its item, talisman, price and the figures of its reason; for a waiting roll which button, and `by`: how much more the new lines are worth over the limit, in Coin), with the game's names of its item and lines in every language (`namesFor`: the game may be in another one than the page), or why there is none: working, measuring or not measured (and how long it can take), "look at the page" (typed lines, no market, two players of one name), or that it shows another player.
- **No reply** within 3 s, twice: no planner page is open. A planner that says it is working or measuring is asked again after 30 s.
- **Two characters or two game pages:** each tells and takes only its own character's; the test server's carry `test:` before the id.
- **Kept:** the newest answer of each character with its time (`mwicsTalismanAnswer.<id>` in the script's storage).
- **Time of an answer:** most of it is solving the slots, some seconds for lines the belt never had. The last eight solved slots are kept (`solved` in `plan/slot.mjs`), and a waiting roll moves no other slot, so "use it or not" and the step after a refusal come at once. The step after a roll that is to be used is worked out ahead, while the player reads the answer (`answerWorker.mjs`).
- **Typed lines** stand only until the talismans change in the game, and are then gone for good, also when a refused roll brings the state they were typed over back.
- **Prices** older than 30 minutes are read again when the talismans change.
- **It only tells and shows.** Nothing is pressed in the game and nothing is sent to it. Without `GM_addValueChangeListener` or with the Tracker's recorder off there is no link, and the window works by typing.
- **The box in the game** names the talisman by its number, or "this talisman" when it stands at the one the answer is for. In a fight it says that the game refuses Use New Roll, or an added line, and only then: Keep Current and the orbs still work there. With the planner closed it gives the last answer to these same talismans with its time.
- **Tests:** `userscript/test/talisman-link.test.cjs`, `userscript/test/talisman-box.test.cjs` (`show` prints every box), `tools/test/talisman-window.mjs`, and `tools/test/talisman-live-page.mjs`: both pages in one browser, with `--hidden <minutes>` for the time an answer takes when the planner's tab has been hidden that long. There the script storage is a stand-in, so a script manager's own delivery is not measured.

## The job

The folder is `<results>/talisman/<id>/`: `talisman.json` (the record), `request.json`, `cells/<cell>/` (a setups folder per cell), `values/` (`runs.jsonl`, `values.json`, `progress.json`), `decision-market.json`.

| Call | Answer |
|---|---|
| `POST /api/talisman` `{ request, player, decision? }` | `{ id }`, and `resumed: true` when it goes on. `request` is a `/api/search` body: its setups and options are read, nothing is searched. `decision` is `{ limit (days), gain: 'own' \| 'party', market?, talismans? }`, `talismans` by slot, `{ lines: [{ id, grade }], lock }` or null; with no `market`, the request's own. 400 for a player not in the party or a bad decision; 409 while a search or another job runs |
| `GET /api/talisman` | The measurements, newest first |
| `GET /api/talisman/<id>` | The record: `state`, `values` (null until it ends), `decision`, `live: { progress }` while it runs |
| `POST /api/talisman/<id>/stop` | Stops it, or goes on with a stopped or failed one |

- **The wearer's talismans and talisman belt are no part of the id** either: every cell takes them off (`measuredParty`), so a new roll or a new belt needs no new measurement. The rest of the party and of the wearer's setup is.
- **The decision is no part of the id** (`identity`): it only says when to stop early. Asked again with another limit, gain or market, the same measurement is checked again on the runs it has and goes on only if "wait" is no longer settled. One that ran in full is answered as it is.
- **Prices:** its runs keep the loot prices of the day it started; the decision's market is always the one given.
- **Runs** go through the search's own run processes and run key (`runkey.mjs`), so a change of the simulation starts a new measurement. Each cell has its own setups folder, since no change of `applyOps.mjs` puts a talisman on.
- **Progress:** `round` of `rounds`, `cells` still run, `runsDone`, `runsLeft`, `secondsLeft` (and both for this round), `check` (the last check's figures), `noStop`.

On a synthetic scenario, `cells` names what a cell adds (`{ '<cell>': { loot, supplies: { <player>: Coin } } }`, a day), and `model.expBySkill` the experience an hour by skill; a cell not named is the base's run again.
