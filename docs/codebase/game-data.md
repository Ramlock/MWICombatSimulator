# Game data

Checked against the code of release 1.1.2 (2026-12-31). Directory `src/combatsimulator/data/`, imported as JSON by webpack. These are the live rules' files; the Rules switch can swap in another set (`rules-and-typed-prices.md`). "Never read" means the field name was found in no file of `src/`, `tools/` or `userscript/`; "What-if only" means `src/whatif/` or `tools/whatif/`.

## One row per file

| File | Holds | Read by | Fields never read |
|---|---|---|---|
| src/combatsimulator/data/abilityDetailMap.json | 59 abilities: cost, cooldown, cast time, `abilityEffects[]` (type, target, style, damage type, damage/accuracy/armor ratios and per-level bonuses, DoT, hp drain, pierce, blind/silence/stun, spend hp, buffs), default triggers | `ability.js`; `updateAbilityState` (default triggers for the UI) | none found; `name`, `description` only for display. `isCharged`: Dragonbreath and Meteor Shower |
| src/combatsimulator/data/abilitySlotsLevelRequirementList.json | `[0,1,1,20,50,90]` intelligence needed per ability slot | `updateAbilityUI`, `startSimulation` | n/a |
| src/combatsimulator/data/achievementDetailMap.json | 84 achievements with `tierHrid` | `achievement.js`; `main.js` | `steamAchievementId`, `target` |
| src/combatsimulator/data/achievementTierDetailMap.json | 6 tiers, each with one buff | `achievement.js`; `refreshAchievementStatics` | none; What-if only: `usableInActionTypeMap` |
| src/combatsimulator/data/actionDetailMap.json | 803 actions of all skills; combat zones and dungeons carry `combatZoneInfo` (spawns, bosses, dungeon waves) and `buffs` | `zone.js`; `initZones`, `initDungeons` | `levelRequirement`, `baseTimeCost`, `experienceGain`, `dropTable` (zone-level, 0 combat actions have one), `essenceDropTable`, `rareDropTable` on actions, `upgradeItemHrid`, `retainAllEnhancement`, `inputItems`, `outputItems`; all non-combat actions. Read by the what-if only (`whatif-dungeons.md`), not by the page: `maxPartySize`, `combatZoneInfo.dungeonInfo.keyItemHrid`, `combatZoneInfo.dungeonInfo.rewardDropTable` |
| src/combatsimulator/data/combatMonsterDetailMap.json | 105 monsters (8 guild, 10 labyrinth): `combatDetails` (levels, combat stats, attack interval), `abilities`, `dropTable`, `rareDropTable`, `enrageTime`, `experience`, `isLabyrinthMonster`, `isGuildMonster` | `updateCombatDetails`; `initLabyrinth`, `lootPricing.js` (drops) | `isGuildMonster`, `combatDetails.totalCastSpeed`; the pre-computed `combatDetails` ratings/HP/armor fields (`maxHitpoints`, `stabAccuracyRating`, `totalArmor`, …) are only read for the names listed in `monster.js` |
| src/combatsimulator/data/combatStyleDetailMap.json | 7 styles with `skillExpMap` | `addExperienceGain`; `updateCombatStatsUI` | none |
| src/combatsimulator/data/combatTriggerComparatorDetailMap.json | 4 comparators, `allowValue` | `fillTriggerComparatorSelect` (UI only) | n/a (engine uses hrid strings in `compareValue`) |
| src/combatsimulator/data/combatTriggerConditionDetailMap.json | 57 conditions, single/multi target, allowed comparators | `fillTriggerConditionSelect`, `fixTriggerMap` (UI only) | n/a (engine switches on hrid strings in `getDependencyValue`) |
| src/combatsimulator/data/combatTriggerDependencyDetailMap.json | 4 dependencies | `isActive` (`isSingleTarget`); `fillTriggerDependencySelect` | none |
| src/combatsimulator/data/communityBuffTypeDetailMap.json | 5 community buff types | **no importer** | all (values typed again in `buildExtraBuffs`, `src/simSetup.js`) |
| src/combatsimulator/data/damageTypeDetailMap.json | 5 damage types | `updateCombatStatsUI` | n/a |
| src/combatsimulator/data/enhancementLevelTotalBonusMultiplierTable.json | cumulative enhancement multiplier per level (21 entries) | `getCombatStat` | none |
| src/combatsimulator/data/guildBuffDetailMap.json | 10 guild buffs with `levelCosts` | `guildBuff.js`; `applyGuildBuffsToState`; `levelCosts` by `main.js` and the What-if | none |
| src/combatsimulator/data/houseRoomDetailMap.json | 17 rooms: `actionBuffs`, `globalBuffs`, `upgradeCostsMap` | `houseRoom.js`; `initHouseRoomsModal` | none; What-if only: `upgradeCostsMap`, `usableInActionTypeMap`. Buff types `efficiency`, `action_speed`, `enhancing_success` are carried but unused |
| src/combatsimulator/data/itemDetailMap.json | 1019 items: equipment combat stats and enhancement bonuses, consumable details (restores, cooldowns, buffs, default triggers), `sellPrice`, `categoryHrid`, `sortIndex` | `getCombatStat`; `consumable.js`; `updateEquipmentState` | `alchemyDetail`, `enhancementCosts`, `protectionItemHrids`, `baseItemHrids`. What-if only: `isTradable`, `itemLevel`, `guildCreditConversions`, `equipmentDetail.levelRequirements`, `noncombatStats`, `noncombatEnhancementBonuses` |
| src/combatsimulator/data/labyrinthCrateDetailMap.json | 9 crates → arrays of buffs | `labyrinth.js` | buff types for non-combat skills, `efficiency`, `labyrinth_double_progress`, `success_rate` |
| src/combatsimulator/data/labyrinthUpgradeDetailMap.json | 5 labyrinth upgrades (each is one buff + `maxLevel`) | `labyrinthUpgrade.js`; `initLabyrinthUpgradesModal` | none |
| src/combatsimulator/data/openableLootDropMap.json | loot tables of 24 openable items | `src/unitPrice.mjs` `addDerivedPrices` (small/medium/large treasure chest prices, page and tools), `tools/whatif/prices.mjs` `dropValueOf` (any openable drop), `tools/whatif/engine.mjs` (the dungeon chests, `whatif-dungeons.md`) | none |
| src/combatsimulator/data/dungeonShopItemDetailMap.json | the 35 trades of the game's Dungeon Shop (one dungeon token for one item each), the `/shop_categories/dungeon` entries of the game's `shopItemDetailMap` (v1.20261223.0) | `tools/whatif/engine.mjs` (what a token is worth, `whatif-dungeons.md`) | all but `itemHrid` and `costs` |
| src/combatsimulator/data/personalBuffTypeDetailMap.json | 12 personal buff types | **no importer** | all (values typed again in `buildExtraBuffs`) |
| src/combatsimulator/data/talismanModifierDetailMap.json | 88 talisman modifiers: type, target, group, six grade values, stat keys | `talismans.js` (`talismans.md`) | n/a |
| src/combatsimulator/data/talismanInfo.json | 11 entries on talismans | `tools/talisman/rollplan/` only | n/a |

## Whole files or field groups loaded but unused by the engine

| Item | Status |
|---|---|
| `communityBuffTypeDetailMap.json`, `personalBuffTypeDetailMap.json` | bundled in the repo, imported nowhere; the engine uses the values typed in `buildExtraBuffs` (`src/simSetup.js`) |
| `actionDetailMap.json` non-combat actions (all skills except combat zones/dungeons) | present, never filtered in by the code |
| `actionDetailMap.json` `combatZoneInfo.dungeonInfo.rewardDropTable` | not read by the page, whose dungeon revenue is 0; the what-if reads it (`whatif-dungeons.md`) |
| `itemDetailMap.json` `alchemyDetail`, `enhancementCosts`, `protectionItemHrids`, `baseItemHrids` | never read |
| `combatMonsterDetailMap.json` pre-computed rating fields (`stab/…AccuracyRating`, `…MaxDamage`, `…EvasionRating`, `maxHitpoints`, `totalArmor`, …) | the engine recomputes these from levels (`updateCombatDetails` and src/combatsimulator/combatUnit.js); the data copies are not used |
| `combatTriggerConditionDetailMap.json`, `combatTriggerComparatorDetailMap.json` | UI option lists only; the engine does not consult them |
| Buff types in data that no stat code reads | listed per source in `buffs-and-modifiers.md` |
