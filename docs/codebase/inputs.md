# Inputs

Checked against the code of release 1.1.2 (2026-12-31). Every input the UI collects, where `src/main.js` reads it, and what the engine receives. `src/main.js` is a single module that runs at load: it grabs DOM elements, builds state in the module-level `player` (a `Player` instance), `food`, `drinks`, `abilities`, `triggerMap`, and calls the `init*` functions at the bottom.

## What the engine receives

`startSimulation` builds one message (details in `build-and-entry.md`): `players` (one DTO per ticked player), `zone` or `labyrinth`, `simulationTimeLimit` (ns), `extra`. `worker.js` turns each player DTO into a `Player` with `createSimPlayer` (`src/simSetup.js`), which calls `Player.createFromDTO` and then adds the talismans.

Player DTO fields the engine reads: `staminaLevel`, `intelligenceLevel`, `attackLevel`, `meleeLevel`, `defenseLevel`, `rangedLevel`, `magicLevel`, `hrid`, `equipment{ "/equipment_types/<slot>": {hrid, enhancementLevel} }`, `food[3]`, `drinks[3]` (`{hrid, triggers[]}`), `abilities[]` (`{hrid, level, triggers[]}`), `houseRooms{hrid: level}`, `labyrinthUpgrades{uniqueHrid: level}`, `guildBuffs{hrid: level}`, `achievements{hrid: bool}`, `talismans` (`talismans.md`), `debuffOnLevelGap`. Everything else on the cloned `Player` (e.g. `combatDetails`) is ignored.

## Input table

| Input | Where read / stored in `src/main.js` | Reaches the engine as |
|---|---|---|
| Levels (7 skills) | `inputLevel_<skill>`, `updateLevels`, stored in `player.<skill>Level`; combat level display `calcCombatLevel` | `<skill>Level` on the DTO |
| Equipment (15 types: head, body, legs, feet, hands, main_hand, two_hand, off_hand, pouch, neck, earrings, ring, back, charm, belt) and enhancement level | `selectEquipment_*` / `inputEquipmentEnhancementLevel_*`, `initEquipmentSection`, `updateEquipmentState`; weapon select shared by main_hand and two_hand | `equipment[type] = Equipment(hrid, enhancementLevel)`; stats via `getCombatStat` |
| Equipment sets | saved in `localStorage` (`loadEquipmentSets`), `getEquipmentSetFromUI`, `loadEquipmentSetIntoUI` | not sent; loading rewrites the inputs above |
| Imported group (all five player slots: name and each setup field a tab holds) | `localStorage` key `importedGroup`, `{ v: 1, slots }` (`src/savedGroup.mjs`); kept by `saveImportedGroup` after every Import, replacing the group kept before; a party pasted in the all-players field empties every tab it does not carry (`emptySlots`: the blank player `EMPTY_PLAYER_DATA` a fresh page shows, tab named Player N again), and each tab's Clear button (`.player-clear`, `common:clearPlayer`, no confirm step; `clearPlayerTab`) empties its tab the same way and rewrites the kept group when one is kept, so a reload keeps both blank; the per-player boxes and Solo empty nothing; restored on page load by `restoreImportedGroup` through `importGroupSlots`, the one function Import's group paths use; a value that is not usable is ignored; zone, duration and the group's tick boxes are page-wide, not per player, and are not restored; tests `tools/test/saved-group.mjs`, `saved-group-page.mjs` | not sent; restore rewrites the inputs above and the player tab names |
| Food (3 slots) and drink (3 slots) | `selectFood_i`, `selectDrink_i`, `updateFoodState`, `updateDrinksState`; triggers in `triggerMap[hrid]` (defaults copied from `itemDetailMap[..].consumableDetail.defaultCombatTriggers`) | at start: `new Consumable(hrid, triggerMap[hrid])` for slot `i` only if `i < combatStats.foodSlots/drinkSlots` (`buildSimPlayerDTO`); skipped entirely in labyrinth sims |
| Abilities (5 slots), level | `selectAbility_i`, `inputAbilityLevel_i`, `updateAbilityState`; triggers in `triggerMap[hrid]` (defaults from `abilityDetailMap[..].defaultCombatTriggers`) | `new Ability(hrid, Number(level), triggerMap[hrid])` only if `player.intelligenceLevel >= abilitySlotsLevelRequirementList[i+1]` (`buildSimPlayerDTO`) |
| Triggers (per food/drink/ability) | modal `initTriggerModal`; stored per item hrid in `triggerMap` (shared by every slot with that item) | `{dependencyHrid, conditionHrid, comparatorHrid, value}` array, evaluated in src/combatsimulator/trigger.js |
| House rooms (17) | `initHouseRoomsModal`, inputs 0-8 | `houseRooms{hrid: level}` — traced in `buffs-and-modifiers.md` |
| Achievements | `initAchievementsModal`, checkboxes into `player.achievements[hrid]` | `achievements{hrid: bool}`; a tier buff applies only if all of its achievements are true |
| Guild buffs | `initGuildBuffsModal`, levels 0-20 (`createGuildBuffInput`), all 10 guild buffs listed (an import writes the combat ones only, `applyGuildBuffsToState`) | `guildBuffs{hrid: level}` |
| Labyrinth upgrades | `initLabyrinthUpgradesModal`, `max = upgrade.maxLevel` | `labyrinthUpgrades{uniqueHrid: level}`, emptied to `{}` unless a labyrinth sim (`buildSimPlayerDTO`) |
| Moo Pass toggle | `mooPassToggle`, persisted in `localStorage` (`initExtraBuffSection`) | `extra.mooPass` |
| Community buffs (experience, combat drop) toggle + level | `comExpToggle/comExpInput`, `comDropToggle/comDropInput` | `extra.comExp`, `extra.comDrop` (0 when unchecked) |
| Personal buffs (7 seals) | `personalBuffsToggle` and checkboxes | `extra.personalBuffs`: `{ mode: "global" or "personal", buffs, byPlayer }` (`getPersonalBuffSelection`); which player gets which: `personalBuffHrids` |
| HP/MP visualization toggle | `hpMpVisualizationToggle` | `extra.enableHpMpVisualization` |
| Rules switch (live or test server), unverified rules | `getSimExtra`; `rules-and-typed-prices.md` | `extra.rules`, `extra.unverified` |
| Zone, difficulty tier | `selectZone`, `selectDifficulty`; zones listed from `actionDetailMap` combat actions that are not dungeons (`initZones`, `src/main.js`). A "Planets only" switch beside the picker (`#planetsOnlyToggle`, on by default, kept in `localStorage` key `zonesPlanetsOnly`) hides every zone that is not a planet; a planet is `isPlanetZone` (`src/zones.mjs`): a non-dungeon combat action with `maxSpawnCount > 1`, 11 in the game data, the same test the "Sim All Zones" list uses. The selected zone always stays listed, so a zone set with the switch off or by a load or import stays until another is picked; nothing changes the selection except a fresh page with the switch on, which starts on the first planet. The What-if window has the same switch (`#whatIfPlanetsOnlyToggle`, one state with the page's; `initPlanetsOnly`, `applyPlanetsOnly`). | `zone = {zoneHrid, difficultyTier}` |
| Dungeon | `simDungeonToggle`, `selectDungeon` (`initDungeons`) | `zone.zoneHrid` is replaced by the dungeon hrid |
| Labyrinth monster, room level, supply crates | `simLabyrinthToggle`, `selectLabyrinth`, `inputRoomLevel`, three crate selects (`initLabyrinth`) | `labyrinth = {labyrinthHrid, roomLevel, crates[]}` |
| Simulate all zones / all solo zones / all labyrinths | toggles and per-zone checkboxes (`getSimZoneSpecs`, `zonesToSim`); labyrinth room levels fixed at 40..220 step 20 | `start_simulation_all_zones` / `_all_labyrinths` messages to `multiWorker` |
| Simulation time | `inputSimulationTime` (hours, default 24, `initSimulationControls`) × `ONE_HOUR` | `simulationTimeLimit` (ns) |
| Party members | five player tabs; `savePreviousPlayer`, `updateNextPlayer`, data kept in `playerDataMap` (default `EMPTY_PLAYER_DATA`); checkboxes `.player-checkbox` choose who is simulated (`initSimulationControls`) | one DTO per selected player, `hrid = "player" + j` (`startSimulation`) |
| Level-gap debuff | computed, not entered | `debuffOnLevelGap` on each DTO |
| Prices and price mode | "Get prices" button, `selectPrices_drops`, `selectPrices_consumables`, editable price cells (`fetchPrices`) | never sent to the engine; used only for revenue/expense display |
| Import / export (group, solo, JSON file) | `initImportExportModal`, `doGroupExport`, `doSoloExport`, `doGroupImport` `src/main.js` (takes optional `selected` and `fight` next to the slots: ticks, zone, tier; `src/groupSelection.mjs`), `doSoloImport`, `parsePlayerJson`; the upload-and-simulate button is off (`observed-gaps.md`) | solo export fields: levels, equipment array, food, drinks, abilities, `triggerMap`, `zone`, `simulationTime`, `houseRooms`, `labyrinth`, `guildBuffs`, `guildShrineLevels`, `achievements`, `talismans` |
| Language, dark mode, patch notes, charts | `i18next`, `darkModeToggle`, `initPatchNotes` | not sent |

## Behaviours worth knowing

- After an import a green line beside the buttons names the players it wrote, for 6 s (`src/importNote.mjs`: `importedNames` leaves out a blank slot, such as the empty tabs of a whole group's export; `#importNote` is out of the flow, so no button moves). Tests: `tools/test/import-note.mjs`, `import-popup-page.mjs`.
- Switches (`.form-switch`) that are off are dark in Dark Mode by one style rule in `index.html`; greyed out keeps Bootstrap's half opacity. Plain checkboxes are not switches and keep Bootstrap's look.
- `startSimulation` calls `updateNextPlayer(j)`, `updateState()`, `updateUI()` for every selected player in turn so the shared module-level `player` is refilled from each tab, then `structuredClone`d.
- Food/drink arrays on the DTO hold `Consumable` objects whose `triggers` came from `triggerMap`; because `Consumable.createFromDTO` rebuilds them from `dto.triggers`, plain-object clones work.
- Houses/achievements/guild levels are per player tab (saved with the tab) while the extra buffs (Moo Pass, community, personal) are set once for the run (`extra`); personal buffs can also be given per player.
