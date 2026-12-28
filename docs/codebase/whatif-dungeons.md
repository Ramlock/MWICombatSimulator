# What-if in a dungeon

The what-if search on a dungeon (`tools/whatif/optimize.mjs --zone /actions/combat/<dungeon> --tier 0..2`): what a run is worth, the goals, and the tiers it does not search. One module holds the rules, `src/whatif/dungeon.mjs` (pure; the engine tools, the search core and the page read it). Test: `tools/test/whatif-dungeon.mjs`. The window does not offer dungeons yet.

## What a completed run is worth

Per player (`runRewards`, valued by `dungeonRun` in `tools/whatif/engine.mjs`):

- **Rewards:** the dungeon's own `rewardDropTable` (`actionDetailMap.json`), each entry at `dropRate + dropRatePerDifficultyTier x tier`, held in 0..1. Chests are opened: their contents (`openableLootDropMap.json`) are the drops, priced as a planet's drops are (ask, less the 4 % tax; an item with no market price counts as 0, or its typed price).
- **Keys, a cost at the ask:** one entry key (`dungeonInfo.keyItemHrid`), and for each chest opened the key that opens it (`openKeyItemHrid` in `itemDetailMap.json`). The refinement chest takes a chest key of its own, so a run takes 1, 1.3 and 1.9 chest keys at T0, T1 and T2.
- **A chest is left shut, for 0,** when its key costs more than its contents, and only when everything in it has a price (`perRun.shut`).
- **Tokens:** the best trade of the game's Dungeon Shop (`tokenTrade`: the item's price over the tokens it takes), from `src/combatsimulator/data/dungeonShopItemDetailMap.json`. A token with no priced trade in that file counts as 0 and is listed (`perRun.tokensUnpriced`); its price is never guessed. A typed price for the token wins.
- **No monster loot,** and a failed run costs no key.
- Not from the game's text, inferred: one chest per player per run; drop and rare-find bonuses do not change a chest.

## A dungeon's checkpoint

`metrics` adds `keysPerDay` and `tokenValuePerDay` (after tax) to each player and the party, and `dungeon`: `{ completed, failed, failedShare, completedPerHour, perRun }`. The runs an hour are the completed runs over the sim time the ended runs took: the last start of a run (`watchRuns`), so the run still going neither counts nor thins the rate. The page's own dungeon result divides by the last completed run's finish instead, which reads high where runs fail. Other places' checkpoints are unchanged.

The stored runs always hold tokens at their shop trade. `--tokens zero` is applied when a run is read (`tokensAtZero`), so the setting needs no new run. A dungeon run stored without the `dungeon` field (before 2026-12-26) counted monster loot; the core ignores it and runs it again.

## The search

- **Goals:** `profit` (the default), `exp`, and in a dungeon only `runs` (completed runs an hour) and `tokens` (the tokens' value a day). `goalFigure` gives the party total, so divided by the party's size it reads as runs an hour and one player's tokens. Like `exp`, the two have no buyer's gain and no payback limit.
- **Refused before any run** (`keysRefusal`, reason `keys-over-chests`, goal `profit` only): one finished run's keys cost more than its chests are worth, per player, at the search's own prices and `--tokens` setting. A faster party spends less food and drink a run, but the keys' price does not move, so no change can make that dungeon pay. Nothing is simulated: `result.dungeon` holds `perRun` alone, and `result.refused` both figures (`chests`, `keys`). Food and drink are left out of the comparison, so a party that loses Coin to them today is searched. A reward that could be sold and has no known price (`perRun.unknown`) holds the refusal back, and `result.md` names it; an item the game lets nobody sell (a cape) is worth 0 for sure and does not. The value comes from the shell (`sim.runValue`).
- **Measured first,** when not refused: 16 base seeds of 50 hours before anything else (progress stage `dungeon`), into `result.dungeon` (`dungeonFigures`): runs an hour, failed share, profit with tokens valued and at 0, token value, EXP, each `{ v, pm }` at the report's coverage, and `perRun`. The race uses the same runs.
- **Not searched** (`refusalOf`, `result.refused`): more than 5 % of the runs fail (`failed-runs`; such a tier needs about 120 times the simulated hours for a planet's margin), no run ended (`no-run`), or the goal is `tokens` and the token has no known trade (`no-token-price`). The result is a finished one, with the figures and no steps.
- **Checked at the start:** the tier against the dungeon's `maxDifficulty`, the party against its `maxPartySize`.

## A new dungeon

The fight, tiers, party size, rewards and keys come from the game data with no code change. The shop file does not: it is `shopItemDetailMap` of the game's `init_client_data`, the entries of `/shop_categories/dungeon`, as they are (v1.20261223.0: 35 trades, five dungeons; the 27 of the older four are those of v1.20260220.0). Source of the last update: the `init_client_data` that the public repositories `Metzlii/metz-combat-simulator` and `Polokikiki/Milkonomy` each hold, which agree on every trade. A trade missing here makes its token worth less or nothing.

A large treasure chest's cowbells count as 0 (about 0.26 M Coin a run at the prices of 2026-12-27) unless the Cowbell setting is on (`--cowbells`, `whatif-runner.md`); the refusal before any run follows the setting. The short first look of the coffee race leaves dungeons out (`shortlook.mjs`), and the loadout search is for planets only.
