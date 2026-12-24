# Profit measure: predicted against recorded daily profit

`tools/calibration/profit.mjs` compares, one day at a time, the simulator's predicted daily profit for a party with the profit the Combat Tracker recorded for it, each as value ± its 99 % margin, and appends one line per day to a trend file. It also runs the "no recording after a day played" check. `tools/calibration/recording.mjs` holds the recording side as plain functions (no engine import); `tools/test/profit-measure.mjs` tests them.

Every private input comes in by argument (recording folder, export folder, helper logs, output folder, trend file); the tool holds no name, figure or path of anyone's.

## Inputs

- `--combat`: the folder of the Combat Tracker's `combat-YYYY-MM.jsonl` files (one `{v, seen, rec}` per line, written by the local helper). Only `live` records are read: `encounter` (per player slot: `loot`, `consumablesUsed`) and `window` (zone, tier, party size, start and end, the players' abilities and buffs, and `group.export`, the party's group export when the Tracker took one).
- `--setups`: a folder of `group-export-*.json` files, taken at their file time.
- `--days 2026-12-01..2026-12-15` (default: yesterday), `--utc-offset` (hours; a day is a calendar day at that offset; default 0).
- `--prices`: a `marketplace.json`; default: the live one, fetched once per run and kept in `<out>/prices/`.
- `--seeds 24`, `--hours 24`: the prediction's runs.
- `--helper-logs`, `--check-day`: the helper's `helper-YYYY-MM-DD.log` folder and the day to check (default: yesterday).
- A day already in the trend file is skipped.

## Recorded side

- **A day's fight:** the windows that overlap the day, grouped by zone, tier and party size; the group with the most hours that day is the day's fight. Each window runs to its last encounter's end (snapshots are taken every few minutes). Hours of other fights are reported as excluded.
- **Encounters:** deduplicated by record key; an encounter belongs to the window of its game combat session (`combatStartTime`) and size started last before it. One outside every window is counted apart and flagged.
- **Value:** each encounter's loot by `dropValue` and its foods and drinks by `consumableCost`, both exported by `tools/whatif/engine.mjs`, so both sides are priced by one code at the same prices.
- **Rate and margin:** the day is cut into 1-hour blocks; rate = total value / recorded hours x 24; margin = 2.576 x the ratio estimator's standard error (blocks of unequal hours), x 24. The block count is the sample count.
- **Community drop buff:** the mean level over the day's window snapshots (`flatBoost = 0.2 + 0.005 (level - 1)`).

## Predicted side

- **Party:** of the exports holding the day's fight's party size (a recorded export can hold only the recorder's own setup), the newest taken at or before the day's end, from the recorded exports and the export files; a day with none before it takes the earliest and is flagged "setup newer than the day". An export whose selected entries lack a `player` part is not a party.
- **Run:** `tools/whatif/batch.mjs` with one spec per party, fight and buff level (the setups written to `<out>/setups/<export id>/`), every core, no core limit; runs are kept by spec in `<out>/runs/`, so a repeated day costs nothing.
- **Value and margin:** the mean over seeds of `profitAfterTaxPerDay` (also `profitPerDay` pre-tax, and the same less `rareAfterTaxPerDay`); margin = 2.576 sd / sqrt(seeds).

## Output

- **Gap:** recorded minus predicted, margins added in quadrature, also in % of predicted; for the party and per player (slots matched to setups by ability set, `matchSlots` in `tools/attribution/attribution-core.mjs`).
- **Drift flags:** a recorded ability level or ability that differs from the setup, or a food or drink used that the setup lacks. Abilities are compared only with the day's last window that started after the export was taken (`abilitiesAfterExport`), since a window holds the levels at its start; with no such window they are not compared, and foods and drinks still are.
- **Files:** `<out>/days/<day>.json` (detail: pre-tax, after tax, without rare-table drops, per player, recorded and predicted fights per hour, export, prices, flags) and one line in the trend file.

## The recording check

For the check day, from that day's helper log (read only; Node opens it with read, write and delete sharing, so the helper is never blocked):

- **Played:** the game page posted to the helper that day: a chat batch (`POST /v1/lines`) or a live combat batch (`POST /v1/combat` without `server=test`).
- **Warns** when played and the recording holds no live encounter started that day, or when the day's helper log is missing.
- **Output:** the warning is written to `<out>/warning-<day>.txt` for the caller to pass on.
