# Profit measure: predicted against recorded daily profit

`tools/calibration/profit.mjs` compares, one day at a time, the simulator's predicted daily profit for a party with the profit the Combat Tracker recorded for it, each as value ± its 99 % margin, and appends one line per day to a trend file. It also runs the "no recording after a day played" check. `tools/calibration/recording.mjs` holds the recording side as plain functions (no engine import), `tools/calibration/engines.mjs` picks each day's engine and keeps the trend file's sections, `tools/calibration/expected.mjs` values the recorded kills without drop luck; `tools/test/profit-measure.mjs` tests all three.

Every private input comes in by argument (recording folder, export folder, helper logs, output folder, trend file); the tool holds no name, figure or path of anyone's.

## Inputs

- `--combat`: the folder of the Combat Tracker's `combat-YYYY-MM.jsonl` files (one `{v, seen, rec}` per line, written by the local helper). Only `live` records are read: `encounter` (per player slot: `loot`, `consumablesUsed`) and `window` (zone, tier, party size, start and end, the players' abilities and buffs, and `group.export`, the party's group export when the Tracker took one).
- `--setups`: a folder of `group-export-*.json` files, taken at their file time.
- `--days 2026-12-01..2026-12-15` (default: yesterday), `--utc-offset` (hours; a day is a calendar day at that offset; default 0).
- `--prices`: a `marketplace.json`; default: the live one, fetched once per run and kept in `<out>/prices/`.
- `--seeds 24`, `--hours 24`: the prediction's runs.
- `--helper-logs`, `--check-day`: the helper's `helper-YYYY-MM-DD.log` folder and the day to check (default: yesterday).
- A day already in the trend file is skipped, and so is a part of a day (below) that has its own line or whose whole day has one.

## The engine of each day

A game patch changes the combat rules, so a day is predicted with the engine that holds the rules the game had that day.

- **The table:** `ENGINES` in `tools/calibration/engines.mjs`, one line per patch: `from`, the time the live server switched (UTC), and `commit`, an engine with the new rules. The first line has no start.
- **A new patch is one new line there.** Its commit must hold the profit measure itself (`NEEDS`: what `tools/whatif/engine.mjs` must export); the test unpacks, loads and runs every line's commit. A pin on a branch gets a tag, so the commit outlives the branch.
- **How a pin runs:** `engineTree` unpacks the commit's `src/` and `tools/` once, from the repo's own history, into `.engines/<commit>/` in the checkout (gitignored; safe to delete, it is made again). The day then uses that tree whole: its `batch.mjs`, its game data and its pricing, for the recorded side too. The commit must be fetched. The checkout's own engine is never used.
- **The day of a patch** is cut at the switch (`dayParts`) into parts named like `2026-12-23 until 23:02` and `2026-12-23 from 23:02`, each with its own fights, hours, setup, buff level, engine and line. A part with no recorded fight is skipped.
- **The trend file** starts a new section at each switch (`## Rules from <day> <time>, engine <commit>`), with its own table. A line goes to the end of its engine's section (in a new table there when the last one has other columns); every line already there stays as it is.
- **A line added late:** days measured between a patch and its line in the table were predicted with the old engine. Delete those lines from the trend file and run the days again.

## Recorded side

- **A day's fight:** the windows that overlap the day, grouped by zone, tier and party size; the group with the most hours that day is the day's fight, among those the day's engine can run (`canRun`: its game data gives the zone a fight; Labyrinth has none). Each window runs to its last encounter's end (snapshots are taken every few minutes). Hours of other fights are reported as excluded, and those the simulator cannot run are named in the flags. A day with fights but none it can run gets a line saying so ("none the simulator can run") and no prediction. A zone the engine's data does not know at all is not skipped: a day of it fails, as the game then has a patch that `ENGINES` has no line for.
- **Encounters:** deduplicated by record key; an encounter belongs to the window of its game combat session (`combatStartTime`) and size started last before it. One outside every window is counted apart and flagged.
- **Stopped combat:** the Combat Tracker up to 0.17.0 let the last fight before a stop, and its window, run on until combat was started again. The reader ends both at that fight's last recorded event (hit, kill, cast or ambiguous event), and a window's buff level is taken at that time (`createSessionEnds`, used by `tools/attribution/run.mjs` too; test `tools/test/recording-stopped-fights.mjs`). That fight is the last known one of its combat session and has `diffSkipped`. Its loot was never recorded, so it counts with none. Rows of 0.17.1 end right already and pass unchanged but for the moment between the last event and the last message.
- **Value:** each encounter's loot by `dropValue` and its foods and drinks by `consumableCost`, both exported by the day's engine (`tools/whatif/engine.mjs`), so both sides are priced by one code at the same prices.
- **Rate and margin:** the day is cut into 1-hour blocks; rate = total value / recorded hours x 24; margin = 2.576 x the ratio estimator's standard error (blocks of unequal hours), x 24. The block count is the sample count.
- **Community drop buff:** the mean level over the day's window snapshots (`flatBoost = 0.2 + 0.005 (level - 1)`).

## Recorded side without drop luck

A few rare drops make most of a day's profit, so the recorded figure alone cannot show an error of 10 %. This second figure takes the drops' luck out and keeps everything else recorded: the kills, the hours, the foods and drinks.

- **Kills** (`killsOf`): all the monsters of a completed fight, which is one with every monster seen killed, or with loot for anyone (then a kill the Tracker did not see counts too). A fight left or lost gives no loot and counts no kill, nor does a `diffSkipped` one, whose loot was never recorded.
- **Multipliers** (`killRules`): one run of the day's setup and fight in the day's engine gives each player's drop rate, rare find and drop quantity, the share of kills made with a drop rate coffee up, the level gap and the party split.
- **Mean loot** (`lootValueOfKills`): the recorded kills go into that run's result in place of its own, and the engine's `metrics` values them, so the drop arithmetic and the prices are the prediction's own, never a second copy.
- **Rate and margin:** as the recorded side, over the 1-hour blocks: mean loot less the recorded foods and drinks.
- **What it cannot show:** an error in the drop formula, in the multipliers or in the share of time a coffee is up, since both sides share them. Recorded drops against expected ones, item by item, show those. It shows errors in fights an hour, in the monsters met and in foods and drinks used.

## Predicted side

- **Party:** of the exports holding the day's fight's party size (a recorded export can hold only the recorder's own setup), the newest taken at or before the day's end, from the recorded exports and the export files; a day with none before it takes the earliest and is flagged "setup newer than the day". An export whose selected entries lack a `player` part is not a party.
- **Run:** the day's engine's `tools/whatif/batch.mjs` with one spec per engine, party, fight and buff level (the setups written to `<out>/setups/<export id>/`), every core, no core limit; runs are kept by spec in `<out>/runs/`, so a repeated day costs nothing.
- **Value and margin:** the mean over seeds of `profitAfterTaxPerDay` (also `profitPerDay` pre-tax, and the same less `rareAfterTaxPerDay`); margin = 2.576 sd / sqrt(seeds).

## Output

- **Gap:** recorded minus predicted, margins added in quadrature, also in % of predicted; for the party and per player (slots matched to setups by ability set, `matchSlots` in `tools/attribution/attribution-core.mjs`).
- **Without drop luck:** the second recorded figure and its gap to the same prediction, for the party and per player, in two columns of the trend file and as `withoutLuck` in the day's detail. Lines written before these columns have none.
- **Drift flags:** a recorded ability level or ability that differs from the setup, or a food or drink used that the setup lacks. Abilities are compared only with the day's last window that started after the export was taken (`abilitiesAfterExport`), since a window holds the levels at its start; with no such window they are not compared, and foods and drinks still are.
- **Setup from before the patch:** flagged when the setup's export is older than the switch the day's engine starts at.
- **Files:** `<out>/days/<day>.json` (a part's: `2026-12-23-from-2302.json`; detail: the engine's commit, pre-tax, after tax, without rare-table drops, per player, recorded and predicted fights per hour, export, prices, flags) and one line in the trend file.

## The recording check

For the check day, from that day's helper log (read only; Node opens it with read, write and delete sharing, so the helper is never blocked):

- **Played:** the game page posted to the helper that day: a chat batch (`POST /v1/lines`) or a live combat batch (`POST /v1/combat` without `server=test`).
- **Warns** when played and the recording holds no live encounter started that day, or when the day's helper log is missing.
- **Output:** the warning is written to `<out>/warning-<day>.txt` for the caller to pass on.
