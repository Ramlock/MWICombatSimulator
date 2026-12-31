# Build and entry points

Checked against the code of release 1.1.2 (2026-12-31).

## Build

- `package.json`: name `mwicombatsimulator` 1.0.1; scripts `build` = `webpack`, `watch`, `start` = `webpack serve --mode development --open`; `test` is a placeholder. Dependency: `heap-js` (event queue); dev: `webpack`, `webpack-cli`, `webpack-dev-server`, `copy-webpack-plugin`. The `browser` field swaps `tools/whatif/gameData.mjs` for `gameData-page.mjs` in the page's build. `repository`/`bugs` point at `AmVoidGuy/MWICombatSimulator`.
- `webpack.config.js`: entry `./src/main.js`; output `dist/bundle.[contenthash:8].js` (worker chunks hashed too; the `CacheBustIndexHtml` plugin points `dist/index.html` at it), `clean: true`; `mode: 'development'`, `devtool: 'source-map'`; dev server on port 9000; `CopyWebpackPlugin` copies `patchNote.json`, `index.html`, `js/`, `locales/` into `dist/`; `DefinePlugin` sets `__SIM_VERSION__` (`tools/whatif/simversion.cjs`). Workers are created with `new Worker(new URL('worker.js', import.meta.url))`, which webpack splits into chunks of their own (`[name].[contenthash:8].js`).
- `dist/` is the committed webpack build the site serves. `js/i18n.js` is the translation/i18next setup (not documented further).
- `index.html` is the single page (loads the bundle, Bootstrap and the DOM ids that `src/main.js` looks up).

## `src/main.js`

Single module that owns all UI state, builds the simulation message, and renders results. Sections are `// #region` blocks: Worker, Equipment, food/drinks/abilities, triggers, zones/dungeons/labyrinth, Simulation Result, charts, import/export, prices, extra buffs. See `inputs.md` and `results-and-profit.md`.

## Starting a simulation

1. Click handler `buttonStartSimulation` (`initSimulationControls`): rejects if any `:invalid` element, `savePreviousPlayer(currentPlayerTabId)`, collects checked `.player-checkbox` (players 1-5), calls `startSimulation(selectedPlayers)`.
2. `startSimulation` builds `playersToSim`, level-gap debuffs, `extra`, then one of three messages.

### Single run → `worker.js`

`worker.postMessage`, listener `onWorkerMessage`:

```
{ type: "start_simulation", workerId, players: [DTO...], zone: {zoneHrid, difficultyTier} | null,
  labyrinth: {labyrinthHrid, roomLevel, crates[]} | null, simulationTimeLimit (ns),
  extra: {mooPass, comExp, comDrop, enableHpMpVisualization, personalBuffs: {mode, buffs, byPlayer}, rules, unverified} }
```

`worker.js`: `applyRuleSettings` for the rules in `extra`, then the shared setup of `src/simSetup.js`: `createZoneAndLabyrinth`, `buildExtraBuffs` and `createSimPlayer` per player; then `new CombatSimulator(players, zone, labyrinth, {enableHpMpVisualization})` and `await simulate(limit)`. The What-if and the calibration tools build their runs with the same `src/simSetup.js`.

### All zones / all labyrinths → `multiWorker.js`

`start_simulation_all_zones` carries `zones: [{zoneHrid, difficultyTier}...]`; `start_simulation_all_labyrinths` carries `labyrinths: [{labyrinthHrid, roomLevel, crates}...]`; both carry `players`, `extra`, `simulationTimeLimit`. `runAll` in `src/multiWorker.js`, for both: a pool of `min(navigator.hardwareConcurrency, tasks)` async loops; each task spawns a fresh `worker.js` Worker with a `start_simulation` message for one zone/labyrinth, awaits `simulation_result`, terminates it, stores the result at its index. Progress is the average of per-task progress.

## Messages back

| Message | From | Fields | Handler |
|---|---|---|---|
| `simulation_progress` | `worker.js` every 1000 events | `progress` (0-1), `zone`, `difficultyTier`, `labyrinth`, `roomLevel`, `timeSeriesData` | progress bar; HP/MP chart if enabled (`onWorkerMessage`) |
| `simulation_result` | `worker.js` | `simResult` (with `abilityLevels`, the ability levels the run was made with) | `showSimulationResult` |
| `simulation_error` | `worker.js` catch, the setup of the run included; `multiWorker.js`, for the first task that fails (every other worker is ended) or a worker that does not start | `error` (the Error object; the structured clone keeps its stack) | `showErrorModal(workerErrorReport(error))` |
| `simulation_progress` | `multiWorker.js` (`runAll`) | averaged `progress` | progress bar (`onMultiWorkerMessage`) |
| `simulation_result_allZones` / `simulation_result_allLabyrinths` | `multiWorker.js` (`runAll`) | `simResults[]` in task order | `showAllSimulationResults` |

The error window (`showErrorModal`, `src/main.js`) takes `{ message, stack }` from `src/errorReport.mjs`: `workerErrorReport` for `simulation_error` (both workers), `windowErrorReport` for a page `window` "error" event (the thrown error's stack, else `filename:lineno:colno`). Its copied JSON carries `error` (the text, as before) and `stack`. Test: `tools/test/error-report.mjs`.

Results are structured-cloned `SimResult` objects (class instances arrive as plain objects). Stop button terminates and recreates the workers.
