# What-if in a dungeon

The what-if search on a dungeon (`tools/whatif/optimize.mjs --zone /actions/combat/<dungeon> --tier 0..2`): what a run is worth, the goals, and how a tier the party fails is searched. The abilities of the party: `whatif-loadout.md`, "In a dungeon". One module holds the rules, `src/whatif/dungeon.mjs` (pure; the engine tools, the search core and the page read it). Test: `tools/test/whatif-dungeon.mjs`. The window: "In the window", below.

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
- **Not searched** (`refusalOf`, `result.refused`): no run ended (`no-run`), or the goal is `tokens` and the token has no known trade (`no-token-price`). A tier the party fails is searched (next section); a result from before that was refused as `failed-runs`, and the window still has its text. The result is a finished one, with the figures and no steps.
- **Each chosen change** (`result.steps`) carries `dungeon: { completedPerHour, failedShare }` (`runFigures`): how the party's runs go with that change and every one above it, from the runs already made to check it (`withRuns` in `core.mjs`; no run is made for it). A row whose setup was never run as a whole, a books row measured alone against the start, carries none.
- **Checked at the start:** the tier against the dungeon's `maxDifficulty`, the party against its `maxPartySize`.

## A tier the party fails

The party fails a tier when more than 5 % of its runs fail (`result.dungeon.failing`, `failedLimit`). A party that finishes no run earns about nothing, whatever it changes, so its profit ranks nothing.

- **The measure** (`measureOf`): while the last row that would go on finishes 5 % of its runs or fewer (`WAVE_SHARE`), a stage ranks by the mean wave the runs reach, a finished run counting as one wave past the last; else by the search's own goal. Both sides of every comparison are read by the same one.
- **Where it is decided:** in the short look, after the first round of a race, and at the start of the final check. A race that changes its measure judges its earlier runs again; it makes none twice.
- **Named in the result:** `result.rankedBy` (stage -> measure, `result` for the end), and `rankedBy: 'wave'` on every row the waves ranked, whose gain is in waves. Such a row has no buyer's gain and no payback, so the payback limit does not apply to it; the budget does.
- **Order:** foods and coffees first, as on any tier, then the abilities, then the rest. Once the party passes with the changes found, the search goes on for its goal.
- **At the end** `result.dungeon.after` has the same figures with every chosen change in place, `failing` included. When no change gets the party through, the result says so, and every row how much further it took the party.
- **The books of the abilities held** (`whatif-loadout.md`) are left out while the waves rank: they are bought by payback alone.

## Run lengths

A run through a dungeon is steadier than a planet's, and there are far more rows than 50-hour runs can be spent on. So, in a dungeon only:

- **A short look first** (`core.mjs` `looked`): one run of 3 hours of every food filling, coffee set and ability loadout, and the best 100 of each player go on (`--fill-keep` for foods and coffees, `LOOK.keep` for loadouts, 30 for the splits of the auras). The progress record has `look: true` beside the stage's own name.
- **Then runs of 12 hours** (`RACE_HOURS`) in those races.
- **The foods and the coffees narrow** (`rounds.mjs` `narrowTo`, `FILL_STEPS` in `loadoutparty.mjs`, `--fill-steps 0` = off): after 2 runs each the best 40 sets of a player go on, after 4 the best 20, after 8 the best 5, and at 16 the race ends as below. A set left behind (`out` 'behind', `why` with its runs and how many went on) is not measured as worse than any one of them: its place is better spent, so what it had beaten stays out and it does not come back. A step waits until every set in the running has its runs. The run limit of such a race is where it would end as tied (16 runs, not 8): the sets still about at the player's limit there stop, and the best of them has its check.
- **The gear races look first too** (`gearlook.mjs`, `core.mjs` `gearLooked`, `--gear-keep` 100, 0 = off), before every race of a step, since a change moves what the others are worth: one run of 12 hours of every row, against 16 of the setup as it is, and three lists go on to the runs of 50 hours: the 100 paid rows that gain the most, the 100 that gain the most per Coin, the 100 best free ones. With no more paid and no more free rows than that there is no look. **A gear row left out by the look has one 12-hour run and no range**: the list of every change shows its figure without a margin and says so (`why.out` 'look'), unless an earlier race measured it, whose figure then stays.
- **Tied** (`rounds.mjs` `tieOf`, `--tie-runs`, 16 in a dungeon, 0 elsewhere): changes of one player that still stand together after that many runs each count as tied. The best estimate is the pick and still goes through the pick check on fresh runs. The tie width alone (1 % of the player's own profit) is no width for a party that earns nothing.
- **How the two were checked** (one kept search of an invented party of five, Constellation Temple T2, drawn again from its own runs, 100 draws, 99 % margins): narrowing against the race without it gave foods 0.12 ± 0.09 waves further, summed over the five, and no worse coffees; the gear look gave the same pick's worth within its margin. The gear figures rest on the runs of an unfinished first gear race.
- **How the coffee cut was checked:** 160 of the 723 sets of three invented players on two tiers, two looks each, against 12-hour runs: the best set of the long runs was among those kept in 12 of 12 looks.

## In the window

`src/whatif/dungeonPanel.mjs` decides and words it, without the DOM; `src/whatif/placeFields.mjs` is the DOM side of the place fields; `panel.mjs` calls the first where a result is drawn and `main.js` the second.

- **The Zone list** has two groups: the zones (headed Planets while "Hide single monsters" is on, else Zones) and Dungeons (party of up to 5), built from the page's own two lists (`fillZones`). That box, on its own line under Zone and Tier, is the page's "Planets only" setting under a name that stays true beside dungeons; it never hides a dungeon. The list comes from the game data (`dungeonsOf`), so a new dungeon is in it with no code change. The closed field shows the dungeon's name alone.
- **What follows the place** (`fitPlaceFields`, at every change of goal, zone or tier): only the tiers the dungeon has (a tier it lacks becomes T0); the goals `runs` and `tokens` in a dungeon only (on a planet they become profit); the Tokens field (at their best shop trade, or count as 0) for profit in a dungeon only. The Ability loadout box stands in place of Abilities, Ability order and New abilities, for every goal (`leverShown`).
- **The page and the window show one place.** The window opens on the page's: its dungeon while the page's dungeon switch is on, else its zone (`pageZone`). A pick in the window sets the page's lists, tier and dungeon switch with their own change events (`setPagePlace`). That switch ticks all five of the page's players, and unticks them when it goes off, so the ticks its first three players had are put back when a zone is picked again. The window's own players are never changed.
- **The request** carries `options.tokens: 'zero'` when that is picked and shown, and nothing otherwise; the summary bar then has a Tokens chip. The format is `RUNNER_API` 3: an older runner still opens its finished searches, and a new search runs in the page.
- **The result's top line** (`dungeonChips`): profit now, completed runs an hour, failed runs, tokens, and the profit with the tokens counted the other way, in amber when it is a loss. The hover texts hold the token's trade, the counted runs and the range's coverage and hours. **Figures are per player**, as every gain in the window is: a Coin figure of `result.dungeon` is the party's and is divided by `partySize`; runs an hour and the failed share are the party's own and are not. The limit in a ruled-out change's reason is divided the same way for the goals `runs` and `tokens` (the core's bar is the party's; the round's limit chip is already per player).
- **Runs an hour** are written as finely as their margin tells them apart (`runsHtml`, 6.29 ± 0.04), since two changes often differ by less than a tenth of a run.
- **Chosen changes** have two more columns, Runs/h and Failed (the step's `dungeon`, above); a dash where nothing was measured. A line under the top line says what one completed run is worth (`runLine`): chests, keys and what is left, the chests left shut, and what has no known price.
- **A tier the party fails** (`failingBlock`): how many runs fail and the wave they reach, with the changes and without, and the rule. The chosen changes have a third column, Wave: there a completed run counts as the last wave, not as the one past it that the ranking counts (`waveShown`), and a word takes the figure's place once every run is completed. The line on losing money at base is left out. A gain the waves ranked is in waves, with the word beside it.
- **A refused search** (`refusedBlock`) shows its reason with its figures, the measured figures if there are any, the line on one run, and no table.
- **Places** (`whatif-window.md`, "Search over places") are planets: a dungeon's own goal is refused there with a sentence, and the token setting is not sent.
- Tests of a failed tier: `tools/test/whatif-dungeon.mjs` (the measure, the looks), `whatif-dungeon-party.mjs` (planted searches: a healer without whom no run is finished, a change that only takes the party further, nothing that helps).
- Tests: `tools/test/whatif-dungeon-panel.mjs` (no browser: the rules, the request, the figures by hand, the four reasons, the texts in three languages), `tools/test/whatif-dungeon-page.mjs` (the built page in headless Chrome, `-- --shots <dir>` saves pictures) and `tools/test/whatif-page-search.mjs` (a dungeon search in the page reaches Node's result).

## A new dungeon

The fight, tiers, party size, rewards and keys come from the game data with no code change. The shop file does not: it is `shopItemDetailMap` of the game's `init_client_data`, the entries of `/shop_categories/dungeon`, as they are (v1.20261223.0: 35 trades, five dungeons; the 27 of the older four are those of v1.20260220.0). Source of the last update: the `init_client_data` that the public repositories `Metzlii/metz-combat-simulator` and `Polokikiki/Milkonomy` each hold, which agree on every trade. A trade missing here makes its token worth less or nothing.

A large treasure chest's cowbells count as 0 (about 0.26 M Coin a run at the prices of 2026-12-27) unless the Cowbell setting is on (`--cowbells`, `whatif-runner.md`); the refusal before any run follows the setting. The planet's short first look of the coffee race (`shortlook.mjs`) leaves dungeons out: they have their own ("Run lengths").
