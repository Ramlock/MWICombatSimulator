# Rules switch and typed drop prices

## Rules: live / test server

One setting picks the game data set and the combat rules together. Default: live.

- `src/combatsimulator/rulesSetting.mjs`: where the setting is read. In Node: `MWI_RULES` or `--rules`; on the page: `localStorage` (`RULES_STORAGE_KEY`); a web worker gets it in its start message (`worker.js`, `extra.rules`). It is read once, when the module loads.
- `src/combatsimulator/dataSet.js`: `data/*.json` hold the test server's maps, `data/live/*.json` the live copy of the maps the patch changed. Every module keeps importing `data/*.json`; `useRules` swaps those map objects' contents in place and sets the patch rules with them. A module that builds anything from a map at load must import `dataSet.js` first, and rebuild it in a hook given to `onRulesSwap(fn)`, which runs after every swap (a web worker swaps after its modules load): `talismans.js` rebuilds its modifier table there from `talismanModifierDetailMap.json`. Once a `CombatSimulator` is set up the set is locked: a swap to the other set throws.
- `src/combatsimulator/patchRules.js`: `PATCH_RULES`, one flag per combat rule the patch changed (`false` = live, `true` = test server). Every engine path that differs reads its flag there and nothing else. Rules that come only with new game data need no flag. Each flag's comment there says what it changes and where; the rules of upstream's test build `fix-belt` `febf252` (parry, Fury, Fortify, Expose, ability order, charges, Echo, Blaze, buffs per caster, triggers, respawn, Promote, threat, attack interval, Consistency, Task Damage, Overkill, revive) are the flags after `TALISMAN_ATTACK_SPEED`, then `ECHO_HALVES_RATIOS` (upstream's Echo repeat on the test side), with Smite's test reading (`SMITE_BY_MAX_HP`) in `combatUtilities.js`. `UNVERIFIED_RULES`: settings for test-server readings no source settles.
- `tools/whatif/gameData.mjs`: the what-if tools read their own maps from disk, from the same setting (`startRules()`) and the same files (the live copy where one exists). A test-rules run never matches a live one in the what-if cache (`tools/whatif/core.mjs`, the key's `rules`).
- **The patch's final notes (2026-12-23):** upstream `fix-belt` `00be8b7` (merged the same day) brings the Constellation Temple, the renamed belts, the gear figures and the `finisher` stat, which is in the new data only and has no flag. Two rules of the notes are not in upstream's build and are ours: `LAST_ENEMY_AUTO_ATTACK` (Mayhem and Pierce against the last enemy) and `PARRY_HEALS_LOWEST_ALLY`. Two readings the notes leave open: the 5 % is its own multiplier after Auto Attack Damage, and the 100 HP is not raised by Healing Amplify.
- **Not modeled yet:** the 7 new Elite and Champion achievements (their tiers are in no public file). Until `achievementDetailMap.json` has them, an Elite tier complete before the patch still gives its 2 % damage under test rules.
- **Renamed items:** `src/renamedItems.mjs` turns the test server's early belt names into the final ones in the text of a paste, the kept group and the equipment sets.

Tests: `tools/test/rules-switch.mjs`, `tools/test/patch-rules-1207.mjs` (each `febf252` rule on both sides), `tools/test/patch-notes-1223.mjs` (the final notes, line by line), `tools/test/whatif-rules.mjs`.

## Typed prices for drops with no market price

New drops (the Dragon Planet's) are not on the live market yet, so they have no price. `src/typedDropPrices.mjs` is the one flow for the page and the Node tools:

- `hasNoMarketPrice(prices, itemHrid)`: true only when a price list is loaded and has no entry for the item. A listed item with no orders keeps its old price (vendor); coin always has a price; with no list loaded nothing counts (old behaviour).
- `cleanTypedPrices(raw)`: keeps finite prices >= 0 from untrusted input (a file, browser storage).
- `priceDrops(drops, prices, typed, marketPrice)`: splits a drop map into rows and into `marketRevenue` (drops with a market price, priced by the caller's own rule, unchanged) and `typedRevenue` (unpriced drops at their typed price, 0 with none).

Where it is used:

- Page (`src/main.js`): `showKills` prices both drop tables through it; `getDropProfit` (multi-zone rows) too. Under the results, `#unpricedDropsBox` (`renderUnpricedDrops`) lists each unpriced drop with its No RNG count per hour and a price box; profit per hour is shown without those drops and with the typed prices. Typed prices are kept in `localStorage` under `typedDropPrices`, marked with a "typed" badge; a change re-renders the result (which re-rolls the random drops view). The block is hidden when every drop has a market price.
- `tools/calibration/run.mjs --drop-prices <file>` (`{ itemHrid: price }`): fills only drops the prices file does not list; output adds `dailyProfitWithoutUnpriced` (panel and UI) and `unpricedDrops`.
- `tools/whatif/engine.mjs`: `runParty` takes `dropPrices`; `metrics` adds `profitWithoutUnpricedPerDay` and `unpricedDropsPerHour`. The what-if search's command line does not pass a prices file yet.
- A drop missing from the list was -1 per unit on the page and in the calibration tool's UI figures; it is now 0 without a typed price.

Tests: `tools/test/typed-drop-prices.mjs`, `tools/test/typed-drop-prices-page.mjs`.
