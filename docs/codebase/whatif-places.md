# What-if over places (zones and tiers)

A run of places searches one party over many places (a place is one planet zone at one tier) and compares them on one footing. Four files:

| File | What it does |
|---|---|
| `tools/whatif/places.mjs` | Pure (no `fs`, no `process`): the place list, a look's figure, the survival rule, the cut, and the order of steps as a state machine over a record (`newRecord`, `nextStep`, `foldStep`, `forcePlace`). |
| `tools/whatif/look.mjs` | The Node shell of a look: the base party with given changes, at each of a list of places, on given seeds and hours; one figure per place. Runs through the search's own run processes (`createNodePool`, `batch.mjs`), every core, lowest priority. |
| `tools/whatif/runner/places-job.mjs` | The run of places as a plan of the driver below: how its record starts, what is refused, Search anyway. |
| `tools/whatif/runner/chain-job.mjs` | The runner's driver for a job of several steps, shared with the run in level 95 gear (`whatif-gear.md`): takes the next step from the record, runs it (a look, or an ordinary search through the runner's `start()`), folds the outcome and saves the record. It goes on with the window closed. |

The run key both the search and the look use is `tools/whatif/runkey.mjs` (`runOptions`, `keyOptionsOf`, `runKey`), so a look finds a search's runs. The key holds the version of the combat rules and game data (`RULES_VERSION`, `src/combatsimulator/rulesSetting.mjs`), so no run from before a patch is reused after it; a new patch on the live server gives it a new date. It also holds the version of the simulation's own code (`whatif-runner.md`, "The simulation's version"); a run of places made with another version resumes as a new run, and Search anyway on it is refused. Test: `tools/test/whatif-places.mjs`.

## The place list

`placeList(actionDetailMap)`: every planet (`isPlanetZone`, `src/zones.mjs`) in the game's own order (`sortIndex`), at T0 to T5. The caller passes the map that the request's Rules switch picks (`gameMapFor('actionDetailMap', rules)`, `tools/whatif/gameData.mjs`). That gives 72 places (12 planets, the Dragon Planet included) under either choice while both sets are the same. A request may name its own `places`.

## The order of a run

1. **First look:** every place, on the party as it stands, with no change applied. Each place gets `FIGURE_MIN_SEEDS` (4) seeds of 50 h. This look is used only to pick the home place.
2. **Home:** the place with the best first-look figure for the goal (the first in list order on a tie). With a deaths limit set, the best first-look place whose first-look deaths are under it; when none is, the best as without a limit (`pickHome`). A version 1 record picks as before. Home never gets a survival search. The normal search runs there with the window's ticks. Its confirmation's changes (`result.confirmation.ops`, or none when it took no step) become `homeOps`. The allowance is twice its confirmed gain (`allowanceOf`; a loss counts as 0). Then a **closing look** measures the home result: its total.
3. **Second look:** every other place, with `homeOps` applied, at the size of the first look. The cut and the survival rule read this look. **Only the 5 best** (`SEARCHED_PLACES`, `src/whatif/placeKey.mjs`): once the look is done, `foldStep` keeps the 5 places with the best figure for the goal (a tie goes by the place list's order) and drops every other one at once: status `dropped`, `reason: { notBest: 5 }`, its looks kept. The 5 come on top of the home place. The set is fixed then: a place the cut or the deaths limit drops is not replaced by the sixth. With 5 or fewer other places, none is dropped here.
4. **Per place** of those 5, in descending order of the second-look figure (`record.order`):
   - **Survival rule** (the functions are in `src/whatif/placeKey.mjs`): deaths alone never drop a place, its goal figure decides. A place whose deaths are measurable (`deathsMeasurable`: the second look's 99 % range of deaths per player-hour, `deathsLo`, is above 0) gets a survival search first (`SURVIVAL_LEVERS`: abilities, order, triggers, foods), on `homeOps`, then a closing look of its result. A place with no measurable deaths gets none. The window's **deaths limit** (`record.deathsLimit`, deaths per player-hour that count as dying) is null by default: no limit, and no place is dropped for its deaths. When it is set, every place whose latest look (its survival search's closing look if it had one, else its second look) is at or over it gets status `dies` (`overDeathsLimit`), before the cut, whether or not it had a survival search, with `reason: { deathsPerPlayerHour, limit }`. Deaths per player-hour are the engine's party `deathsPerHour` divided by the number of players.
   - **The cut**, applied again before each place: the place is dropped (status `dropped`, with `reason: { hi, allowance, bestLo }`) when its look's upper end plus the allowance is below the best lower end so far. The best lower end comes from the closing looks' totals, home included. The look used is the second look, or the survival search's closing look when the place had one.
   - Otherwise **the search** runs with the window's ticks, on `homeOps` plus the survival result, followed by a closing look. The place's status becomes `searched`, its `total` is set, and its `ops` hold the whole change from the party as it stood: home, then survival, then its own.
   - **Search anyway** (`forcePlace`) puts a `dropped` or `dies` place back to waiting, marked `forced`. A forced place skips the survival rule and the cut, and is searched on top of the 5.

**The closing look** measures a search's final changes on the confirmation's own seeds and hours (`result.confirmation.seeds.result`, else `confirm-seed-offset` + 1 onward; `confirm-seeds` x `confirm-hours`, 16 x 300 h by default). It does this on the search's own setups folder and price file, and reads the search's `runs.jsonl` (`cacheFrom`). The confirmation's runs of the result are therefore reused, not run again (`runsReused` / `runsMade` on the figure). Places are compared on this total.

**A figure** (`figureOf`): `{ value, se, lo, hi, n, hours, deathsPerPlayerHour, deathsLo, deathsHi }`. `value` is the goal's mean over the runs: the party's profit after tax per day, or its EXP per hour. `lo` and `hi` are the 99 % t range (n - 1 degrees of freedom). `deathsLo` and `deathsHi` are the same range over the runs' own deaths per player-hour.

**A record made before the deaths rule** (`version` 1, written by `abf66ff`: `threshold` 0.5 and a flag beside it, no `deathsLimit`, looks without `deathsLo`) opens and resumes by its own rule, which is never rewritten: a survival search when the second look's deaths are at or over its `threshold`, and `dies` when they still are after it (`survivalDue`, `runDeathsLimit`). The window shows its `threshold` as the run's deaths limit. The deaths rule holds from version 2 on (`hasDeathsRule`).

**A record made before the 5 best rule** (`version` 1 or 2) likewise resumes by its own rule: every place that can still win is searched (`hasBestRule`, version 3 on). A new record is `version` 3 (`RECORD_VERSION`).

## The record (`places.json`) and the interface

One folder per run: `<results>/places/<id>/`. The id is a hash of the request, so the same request again resumes the run or returns it finished. The folder holds `request.json`, `setups/` (the party as it stood), `marketplace.json`, `places.json`, and one `look-<name>/` folder per look (spec, `runs.jsonl`, `progress.json`, `look.json`, `log.txt`). The searches are ordinary searches in the runner's own folders.

| Endpoint | |
|---|---|
| `POST /api/places` | body `{ request, places?, survivalLevers?, deathsLimit? }`. `request` is a `/api/search` body; `deathsLimit` is null or absent (no limit) or a positive number, else 400 (`deathsLimitOf`). Answers `{ id }`, plus `resumed: true` for a run that was stopped or failed. One run at a time. While it runs, a window search gets 409 `{ error, places: <id> }`, and a run of places posted while a search runs gets 409 `{ error, running }`. |
| `GET /api/places` | `[{ id, state, goal, home, updated }]`, newest first |
| `GET /api/places/<id>` | the record plus `state` (`running`, `stopped`, `done`, `error`), `error?`, `step` (the step running now) and `live: { searchId, progress, stopping } \| null` |
| `POST /api/places/<id>/stop` | stops the run: the look or search running now keeps its runs. On a stopped run, or one that failed (`error`), it resumes: the step that failed runs again, and `error` leaves the record. A stop of the inner search itself (`/api/search/<id>/stop`) also stops the run. |
| `POST /api/places/<id>/anyway` | body `{ place: '<zone>#<tier>' }`: Search anyway. A finished run goes on for that place; one that is stopped or failed resumes with it. |

**Record fields:** `version`, `goal`, `players`, `levers`, `survivalLevers`, `deathsLimit` (null: none), `confirm`, `look`, `places` (keys), `phase` (`first`, `home`, `second`, `places`, `done`), `home`, `homeOps`, `allowance`, `order`, `looks` (`{ first, second }`: `runsMade`, `runsReused`, `seconds`) and `rows`. Each `rows[<zone>#<tier>]` holds `{ zone, tier, status (waiting, searched, dropped, dies), first, second, home?, search? { id, ops, gain, se, accepted }, survival? { id, ops, gain, se, accepted, close }, total, ops, reason?, forced? }`. A step is one of `{ kind: 'look', name, places, ops }`, `{ kind: 'search', role: 'home' | 'survival' | 'search', place, levers, ops, searchId }`, `{ kind: 'close', role, place, searchId }`, `{ kind: 'mark', place, status, reason }` or `{ kind: 'done' }`. While a search step runs, `live.searchId` names it, and the window can poll `/api/search/<id>` for its own progress. A record saved as running when no job runs (the runner was closed mid-run) reads as `stopped`. Test of a failed run: `tools/test/whatif-places-error.mjs`.

**Cost:** `searchOutcome` keeps each search's confirmation `cost` (0 when it took no step), and a searched row's `cost` is the cost of its whole change from the party as it stood: the home search's, its survival search's and its own, added (`sumOf`; null for a row whose searches come from a record made before searches kept their cost). The window's Cost column reads it. `changes` goes the same way: how many changes a search's result is (each step, each member of a set taken together, each player's new foods and new drinks), not how many ops they are made of; the Changes column reads the row's sum, a dash on a record from before.

**The place key** (`placeKey`, `placeOf`), the fixed values (`TIERS`, `SURVIVAL_LEVERS`, `RECORD_VERSION`, `SEARCHED_PLACES`) and the deaths rule (`deathsMeasurable`, `deathsLimitOf`, `runDeathsLimit`, `survivalDue`, `overDeathsLimit`) live in `src/whatif/placeKey.mjs`, which `places.mjs` re-exports, so the window and the runner share one definition. A Search anyway refused because the run is going answers 409 `{ error, busy: true }`.

**The window side:** `docs/codebase/whatif-window.md`, "Search over places".

**Synthetic:** the runner's `--synthetic` makes both the searches and the looks answer from the scenario. A scenario's optional `places` (`{ '<zone>#<tier>': { model fields } }`, `tools/whatif/synthetic.mjs`) gives each place its own figures.
