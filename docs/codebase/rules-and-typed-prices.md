# Rules switch and typed drop prices

## Rules: live / test server

One setting picks the game data set and the combat rules together. Default: live. **Both sets are the same now:** the live server took over the last test patch ("Talismans, Dragon Planet, and Constellation Temple") on 2026-12-23, so the engine holds its rules with no flag, `data/*.json` is the one set of maps, and both choices give the same results. The switch stays on the page, with a line beside it that says so (`#rulesSameNote`, `rulesSwitch.same`, shown while `rulesDiffer()` is false). The rules and the maps from before the patch: the tag `rules-before-2026-12-23`.

- `src/combatsimulator/rulesSetting.mjs`: where the setting is read. In Node: `MWI_RULES` or `--rules`; on the page: `localStorage` (`RULES_STORAGE_KEY`); a web worker gets it in its start message (`worker.js`, `extra.rules`). It is read once, when the module loads. `RULES_VERSION`: the date of the patch the live rules are at, part of every what-if run key.
- `src/combatsimulator/dataSet.js`: `MAP_PAIRS`, one `[map, live copy]` per game map that differs between the servers (empty now). Every module keeps importing `data/*.json`, which hold the test server's maps while a test patch is out; `useRules` swaps the paired map objects' contents in place and sets the patch rules with them. A module that builds anything from a map at load must import `dataSet.js` first, and rebuild it in a hook given to `onRulesSwap(fn)`, which runs after every swap (a web worker swaps after its modules load): `talismans.js` rebuilds its modifier table there from `talismanModifierDetailMap.json`. Once a `CombatSimulator` is set up the set is locked: a swap to the other set throws. `rulesDiffer()`: whether any map pair or flag is listed.
- `src/combatsimulator/patchRules.js`: `PATCH_RULES`, one flag per combat rule a test patch changes (`false` = live, `true` = test server), read at the one place the rule is applied (empty now). Rules that come only with new game data need no flag.
- **Unverified rules** (`UNVERIFIED_RULES` in `patchRules.js`, empty now, `SPECIAL_ONCE_AT_BEST_GRADE` in `talismans.js`, and the notes `UNVERIFIED_NOTES`): readings of the patch no source settles. They apply under both choices, so the page shows them under both (`#unverifiedRulesBlock`).
- `tools/whatif/gameData.mjs`: the what-if tools read their own maps from disk, from the same setting (`startRules()`): the live copy where one exists (`data/live/<name>.json`), else the one file. A test-rules run never matches a live one in the what-if cache, also now (`tools/whatif/runkey.mjs`, the key's `rules`).
- **The patch's final notes (2026-12-23):** upstream `fix-belt` `00be8b7` brings the Constellation Temple, the renamed belts, the gear figures and the `finisher` stat. Two rules of the notes are not in upstream's build and are ours: Mayhem and Pierce against the last enemy (`processAutoAttackEvent`'s `lastEnemy`), and a parry's heal for the ally with the lowest HP share (`healOnParry`). Two readings the notes leave open: the 5 % is its own multiplier after Auto Attack Damage, and the 100 HP is not raised by Healing Amplify.
- **Not modeled yet:** the 7 new Elite and Champion achievements (their tiers are in no public file). Until `achievementDetailMap.json` has them, an Elite tier complete before the patch still gives its 2 % damage.
- **Renamed items:** `src/renamedItems.mjs` turns the test server's early belt names into the final ones in the text of a paste, the kept group and the equipment sets.

**The next test patch:** put the test server's maps in `data/*.json`; put the live server's copy of each map the patch changes in `data/live/<same name>.json` and list the two in `MAP_PAIRS`; give each changed rule its flag. **When the live server takes it over:** tag the commit before, fix each flag to its test value where it is read and drop the old branch, empty both lists, drop `data/live/`, and give `RULES_VERSION` the patch's date.

Tests: `tools/test/rules-switch.mjs` (both starts the same; the swap, its hooks and the lock with an invented map pair and flag; tiers, first casts, Smite, thorns, a charge's cast speed), `tools/test/engine-deaths.mjs` (an interrupted charge spends its cooldown), `tools/test/patch-rules-1207.mjs` (the rules of upstream's `febf252`), `tools/test/patch-notes-1223.mjs` (the final notes, line by line), `tools/test/whatif-rules.mjs`, `tools/test/top-bar-page.mjs` (the switch's line and the unverified rules on the page).

## Typed prices for drops with no market price

New drops (the Dragon Planet's) are not on the live market yet, so they have no price. `src/typedDropPrices.mjs` is the one flow for the page and the Node tools:

- `hasNoMarketPrice(prices, itemHrid)`: true only when a price list is loaded and has no entry for the item. A listed item with no orders keeps its old price (vendor); coin always has a price; with no list loaded nothing counts (old behaviour).
- `cleanTypedPrices(raw)`: keeps finite prices >= 0 from untrusted input (a file, browser storage).
- `priceDrops(drops, prices, typed, marketPrice)`: splits a drop map into rows and into `marketRevenue` (drops with a market price, priced by the caller's own rule, unchanged) and `typedRevenue` (unpriced drops at their typed price, 0 with none).

Where it is used:

- Page (`src/main.js`): `showKills` prices both drop tables through it; `getDropProfit` (multi-zone rows) too. Under the results, `#unpricedDropsBox` (`renderUnpricedDrops`) lists each unpriced drop with its No RNG count per hour and a price box; profit per hour is shown without those drops and with the typed prices. Typed prices are kept in `localStorage` under `typedDropPrices`, marked with a "typed" badge; a change draws the results again with the same drops (`redrawPricedResults`, `results-and-profit.md`). The block is hidden when every drop has a market price.
- `tools/calibration/run.mjs --drop-prices <file>` (`{ itemHrid: price }`): fills only drops the prices file does not list; output adds `dailyProfitWithoutUnpriced` (panel and UI) and `unpricedDrops`.
- `tools/whatif/engine.mjs`: `runParty` takes `dropPrices`; `metrics` adds `profitWithoutUnpricedPerDay` and `unpricedDropsPerHour`. The what-if search's command line does not pass a prices file yet.
- A drop missing from the list was -1 per unit on the page and in the calibration tool's UI figures; it is now 0 without a typed price.

Tests: `tools/test/typed-drop-prices.mjs`, `tools/test/typed-drop-prices-page.mjs`.
