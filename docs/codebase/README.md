# MWI Combat Simulator — codebase documentation

What the code of this fork does today, without fixes or judgments. The engine, inputs, results and data pages were checked against the code of release 1.1.2 (2026-12-31). Pages point to a function by name and file, never by line number. `upstream` is `https://github.com/shykai/MWICombatSimulatorTest.git`, branch `testing`.

## Files

- `build-and-entry.md`: `package.json`, webpack, `index.html`, `src/main.js` role, the two workers, message formats.
- `inputs.md`: every UI input, where it is read, how it reaches the engine.
- `engine.md`: event queue, main loop, events, unit stat formulas, damage resolution, abilities, triggers, consumables, enrage, zones, labyrinth.
- `buffs-and-modifiers.md`: every modifier source, its data file, reader and affected stats; the full house-room trace.
- `talismans.md`: the talisman module: the `talismans` field, the modifier table, the one setup step (`applyTalismans`) and its two call sites.
- `whatif-window.md`: the What-if window: how the public page reaches the local what-if runner and what it shows on the way, its files, the runner's interface, what it reads from a result, Apply.
- `whatif-window-states.md`: every state of the What-if window, which test visits it, and the walk: one real search driven through them under rules that hold in every state.
- `payback.md`: the payback as a break-even day (`src/whatif/payback.mjs`): the one payback function, the level clock, the evenness check, the stopping level, and the ability use counter it reads.
- `runner-zip.md`: the runner downloads: `WhatIfRunner.exe` for Windows (one file, a Node single executable application) and the zip for Linux (build scripts, pinned Node, the exe's entry and unpack folder, the release steps).
- `release-script.md`: `tools/release/release.ps1`, the one command that runs the fixed steps of a runner release (build, tests, release, download check, push, Pages, live page); its dry run and its test seam.
- `change-watch.md`: `tools/watch/change-watch.mjs`, the scheduled check of upstream's branches and the game's live and test client bundles (patch notes, item / monster / ability / zone hrids) against the fork, and the message it sends on a change.
- `test-loop.md`: `tools/test/run-tests.mjs`, the one way to run the test files (one log each, one line per file, under HeavyRun).
- `rules-and-typed-prices.md`: the Rules switch (live / test server: data set and patch rules) and typed prices for drops with no market price.
- `results-and-profit.md`: what `SimResult` counts; drop, revenue, expense and profit arithmetic and its assumptions.
- `profit-measure.md`: `tools/calibration/profit.mjs`, the simulator's predicted daily profit against the Combat Tracker's recorded profit, day by day with 99 % margins, and the check for a day played with no recording.
- `game-data.md`: one row per file in `src/combatsimulator/data/`, with unused fields.
- `observed-gaps.md`: unused data, dead code, hard-coded constants, ignored inputs.
- `game-data-fields.md`: where the game sends each kind of character data (message, field path), for our read-only exporter; why the HTML is not a source.
- `whatif-gear.md`: the what-if in level 95 gear: the gear rule, the repeat loop, the runner's run and its record.
- `whatif-places.md`: the what-if over places (zones and tiers): the place list, the first, second and closing looks, the survival rule, the cut, the runner's run of places and its record.
- `whatif-dungeons.md`: the what-if in a dungeon: what a completed run is worth (chests, keys, tokens), the goals, a tier the party fails (ranked by the waves it reaches), the run lengths, and the dungeon in the window.
- `whatif-runner.md`: the local what-if runner (runs the optimizer at the lowest priority for the public page), its interface, who may ask it, and the optimizer's per-player budget, progress, stop and result fields.
- `whatif-loadout.md`: the ability loadout search: which abilities each class may use, the full sets, the cast orders, the trigger values, the search over them, the final check at real levels with books and payback, the whole party together in a dungeon, its blocks in the window.
- `combat-tracker.md`: the live damage panel (what it counts, whose buffs were in a hit, how it watches the recorder, where it is kept); how the game draws damage numbers (notes kept from the per-player colouring, removed in userscript 0.6.0).
- `toolasha-loot-tracker.md`: how Toolasha tracks combat loot and what our exporter can read; `loot-capture-snippet.md`: the console script that captured the messages for it.
- `guild-chat.md`: how the game delivers guild chat (research and a proposal).

`js/i18n.js` is the i18next translation setup (about 1.3 MB of strings). `dist/` is the committed webpack build the site serves.

## Overview

```
index.html + src/main.js (UI, state, rendering)
   │ postMessage {type:"start_simulation", players[], zone|labyrinth, simulationTimeLimit, extra}
   ▼
src/worker.js ──(all zones / labyrinths)── src/multiWorker.js → one src/worker.js per task, pooled
   │ src/simSetup.js: Zone/Labyrinth, players, talismans, extra buffs (shared with the What-if)
   ▼
CombatSimulator.simulate (discrete-event loop over a min-heap of events, ns time)
   │ events → CombatUtilities.processAttack / abilities / consumables / regen
   ▼
SimResult (counts only: kills, deaths, damage, XP, consumables, mana, time alive)
   │ postMessage {type:"simulation_result", simResult} (+ progress every 1000 events)
   ▼
src/main.js: kills/h, XP/h, drops (calcDropMaps, src/combatsimulator/lootPricing.js), prices → revenue, expenses, profit
```

The engine never rolls item drops or prices anything; after the run, drops are computed in `src/combatsimulator/lootPricing.js` from the kills and their multipliers, and profit in `src/main.js`.
