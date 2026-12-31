# Observed gaps

Checked against the code of release 1.1.2 (2026-12-31). Facts only, no opinion on whether an item is a bug. A gap that closes leaves this page.

## Data loaded but never used

- `communityBuffTypeDetailMap.json` and `personalBuffTypeDetailMap.json` (`src/combatsimulator/data/`) are imported by no file; the same values are typed in `buildExtraBuffs` (`src/simSetup.js`).
- Buffs that are built and stored but that no stat code reads: `efficiency`, `action_speed`, `enhancing_success` of house rooms, and the non-combat buffs of achievement tiers, guild shrines, consumables and labyrinth crates (listed per source in `buffs-and-modifiers.md`).
- The engine does not read `usableInActionTypeMap`: every house room's `actionBuffs` are applied (`houseRoom.js`).
- `Monster` fills `dropTable` and `rareDropTable` with `Drops` instances nothing reads; `lootPricing.js` reads the raw data.
- The ratings already worked out in `combatMonsterDetailMap.json` (`stabAccuracyRating`, `totalArmor`, `maxHitpoints`, ...) and `isGuildMonster` are not used: the engine works the ratings out from the levels.
- Item, action and achievement fields that nothing reads: `game-data.md`.

## Dead code

- Upload-and-simulate: `#buttonUploadJSONSimulate` is `disabled` in `index.html` and nothing enables it; its handler in `src/main.js` calls `mainWorkerOnMessage`, `customAlert` and `getProductCases`, which are defined nowhere.
- `isWeakened` and `weakenPercentage` are read in `CombatUtilities.processAttack` and never set; `weakenExpireTime` is set in `combatSimulator.js` and never read. Weaken works through its buff.
- No caller: `CombatSimulator.logAndResetWipeLogs`, `EventQueue.containsEventOfType`, `CombatUnit.removeBuff`. `Zone.finalWave` is never read.
- `CooldownReadyEvent` has an empty handler by design: the trigger check after every event does the work.
- `console.log` still runs at a dungeon's end (`simulate`) and at a wipe (`checkEncounterEnd`).
- The comment `TOOD dungeon wave spawns` stands above `initZones` (`src/main.js`).

## Hard-coded constants standing in for game values

| Value | Place |
|---|---|
| Event intervals | constants at the top of `combatSimulator.js` |
| Curse, fury, weaken: 15 s, 5 stacks | `processAutoAttackEvent`, `processAbilityHit` |
| Enrage: 10 stacks, +10 % damage and accuracy each | `processEnrageTickEvent` |
| `battlesPerBoss` = 10, over the data's own value | `zone.js` |
| Labyrinth time limit 120 s; base room level 100; room levels 40 to 220 by 20 | `labyrinth.js`; `monster.js`; `src/main.js` |
| Monster levels and experience per difficulty tier | `monster.js` |
| Hit chance exponent 1.4, ranged crit from hit chance, thorns and retaliation caps | `processAttack` in `combatUtilities.js` |
| Ratings, HP, MP, armor, resistances and regen from levels | `updateCombatDetails` in `combatUnit.js` |
| Attack without a weapon: smash, physical, 3 s | `player.js` |
| Ripple, Blaze and Bloom amounts | `combatSimulator.js`; `ability.js` |
| Promote targets: enchanted rook, knight, bishop | `combatSimulator.js` |
| Experience split 0.3 / 0.7 | `addExperienceGain` in `simResult.js` |
| Drop rate `1 + 0.2 × tier`; rare drops uncapped | `monsterDrops` and the rare drops in `lootPricing.js` |
| Level-gap debuff: from ratio 1.2, factor 3, at most 0.9 | `startSimulation` in `src/main.js` |
| Moo Pass, community buffs, seals | `buildExtraBuffs` in `src/simSetup.js` |
| Empty player tab | `EMPTY_PLAYER_DATA` in `src/main.js` |

## Inputs the engine ignores or does not check

- Prices and price settings: display only.
- Achievement tiers `beginner`, `adept`, `champion` and the `efficiency`, `action_speed`, `essence_find` guild buffs can be set but change nothing. `rarity_skilling` and `scholar_skilling` do raise rare find and experience in combat: `guildBuff.js` does not look at `isCombat`.
- The engine checks no level requirement of equipment and no upper bound of an ability's level.

## Behaviours worth knowing

- Enrage buffs are added with no start time and never run out.
- Thorns and retaliation are resolved even when the attack missed (`processAttack`).
- A gear stat whose base value is 0 gives 0 from `Equipment.getCombatStat`, even with an enhancement bonus.
- A dungeon run shows zero revenue on the page (`showKills`); the What-if prices its chests.
- Drops are divided by the number of simulated players, whoever is alive or shown (`lootPricing.js`).
- Revenue, expenses and profit on the page are totals over the simulated time (`results-and-profit.md`).
