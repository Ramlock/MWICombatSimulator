# Engine

The files named here are in `src/combatsimulator/`. Time is in nanoseconds (`ONE_SECOND = 1e9`).

## Constants

- Intervals in `combatSimulator.js`: HoT tick 5 s, DoT tick 3 s, regen tick 10 s, enemy respawn 3 s, player respawn 150 s, restart (dungeon wipe) 3 s, enrage tick 60 s.
- Curse, fury and weaken buffs last 15 s each (`processAutoAttackEvent`). Max stacks: fury 5, curse 5, weaken 5, enrage 10 (`processEnrageTickEvent`). Labyrinth encounter timeout 120 s (`checkTimeout`).

## Event queue and time model

- `EventQueue` is a min-heap (`heap-js`) ordered by `event.time` only. No tie-break: equal-time order is the heap's.
- Every `clear*`, `getMatching` and `contains*` call scans the whole heap array; only `clearMatching` works on a copy.
- All events extend `CombatEvent{type,time}`. There is no real-time clock; `simulationTime` is set to each popped event's time (`processEvent`).

## Main loop (`CombatSimulator.simulate`)

1. `reset()` zeroes time, clears the queue, builds a fresh `SimResult`.
2. Pushes `CombatStartEvent(0)` (`simulate`).
3. `while (simulationTime < simulationTimeLimit)`: pop the next event, `await processEvent`. The last processed event may be past the limit; `simResult.simulatedTime` is set to the time of the last event processed. The queue is never empty: the regen tick re-queues itself, and whatever clears it queues a `CombatStartEvent`.
4. Every 1000 events a `progress` CustomEvent is dispatched (progress = `min(simulationTime/limit,1)`), plus an HP/MP snapshot when enabled (`simulate`).
5. After the loop: dungeon fields, `setDropRateMultipliers`/`setManaUsed` per player (the shown drop multipliers: their mean over the player's kills; loot is priced from the per-kill record, below), boss spawn lists, labyrinth attempt count (`simulate`).

**Kills and the drop multipliers.** Every death goes through `simResult.addDeath(unit, this.players)`. A monster's death also records, for each player of the party at that instant (alive or dead), the player's `1 + combatDropRate`, `1 + combatRareFind` and `combatDropQuantity` as they stand then: `addKillMultipliers` counts the kill per monster in `killMultipliers[player]["<dropRate>|<rareFind>|<dropQuantity>"]` (src/combatsimulator/simResult.js). It draws no random number and changes no event: `tools/test/loot-at-kill.mjs` runs a seed with and without it and compares the whole result. Before this record, loot was priced with the multipliers of the run's last instant, so a run ending while a player's drop buff was off (dead with a respawn pending, the buff cleared) priced all its kills without it.

`processEvent` switches on `event.type`, then always calls `checkTriggers()` after the event.

## Events (`src/combatsimulator/events/`)

| Event (type string) | Created where | Effect when processed |
|---|---|---|
| `CombatStartEvent` ("combatStart") | loop start; dungeon wipe restart (+3 s); labyrinth encounter end (`checkEncounterEnd`) | `processCombatStartEvent`: at time 0 calls `generatePermanentBuffs()` per player; `player.reset()` (labyrinth) or `player.reset(simulationTime)`; queues first `RegenTickEvent` (+10 s); `startNewEncounter()` |
| `PlayerRespawnEvent` ("playerRespawn") | player dies in a non-dungeon zone (+150 s, `checkEncounterEnd`) | `bringBack` (see Death and respawn), full HP; if all players were dead → `startAttacks()`, else `addNextAttackEvent` (`processPlayerRespawnEvent`) |
| `EnemyRespawnEvent` ("enemyRespawn") | all enemies dead (+3 s, `checkEncounterEnd`) | `startNewEncounter()` |
| `AutoAttackEvent` ("autoAttack") | `addNextAttackEvent` at `now + attackInterval` (never under 0.5 s) | `processAutoAttackEvent` (below) |
| `AbilityCastEndEvent` ("abilityCastEndEvent") | `addNextAttackEvent` at `now + castDuration/(1+castSpeed)` | `tryUseAbility` |
| `AwaitCooldownEvent` ("awaitCooldownEvent") | when a unit flagged `isOutOfMana` gains mana (regen or consumable) | `addNextAttackEvent(source)` (`processEvent`) |
| `CooldownReadyEvent` ("cooldownReady") | `tryUseConsumable`, at `now + consumable cooldown` | no handler body; exists so `checkTriggers()` runs then (`processEvent`) |
| `ConsumableTickEvent` ("consumableTick") | consumable with `recoveryDuration > 0` | heal/mana tick, reschedules +5 s until `currentTick == totalTicks` (`processConsumableTickEvent`) |
| `DamageOverTimeEvent` ("damageOverTime") | ability with `damageOverTimeRatio > 0` and `damageDone > 0` | one DoT tick, reschedules +3 s (`processDamageOverTimeTickEvent`); field `sourceRef` (not `source`) so it survives the source dying |
| `CheckBuffExpirationEvent` ("checkBuffExpiration") | every buff added via ability/consumable at `now + buff.duration` | `source.removeExpiredBuffs(now)` (`processCheckBuffExpirationEvent`) |
| `RegenTickEvent` ("regenTick") | start, then self-reschedules every 10 s | players only (enemy regen deliberately skipped): `floor(maxHp*hpRegenPer10)` and `floor(maxMp*mpRegenPer10)` (`processRegenTickEvent`) |
| `StunExpirationEvent` ("stunExpiration") | stun applied by an ability | `isStunned=false`, `addNextAttackEvent` (`processStunExpirationEvent`) |
| `BlindExpirationEvent` ("blindExpiration") | blind applied | `isBlinded=false`, `addNextAttackEvent` (`processBlindExpirationEvent`) |
| `SilenceExpirationEvent` ("silenceExpiration") | silence applied | `isSilenced=false` only (`processSilenceExpirationEvent`) |
| `ProvokeExposeExpirationEvent` | attack on a target that carries Provoke's Expose, +6 s, renewed by each one (`applyProvokeExpose`) | `removeExpiredBuffs` |
| `CurseExpirationEvent` ("curseExpiration") | auto/ability hit by a source with `curse > 0` | `removeExpiredBuffs`; constructor holds `curseAmount = min(prev+1, 5)` |
| `WeakenExpirationEvent` ("weakenExpiration") | hit against a target with `weaken > 0` | `removeExpiredBuffs`; `weakenAmount = min(prev+1, 5)` |
| `FuryExpirationEvent` ("furyExpiration") | attacker with `fury > 0`, `furyAmount > 0` | `removeExpiredBuffs` |
| `EnrageTickEvent` ("enrageTick") | every new encounter, +60 s, self-reschedules | see Enrage |

## Encounters

- `startNewEncounter`: if `allPlayersDead` → clear flag and, in a dungeon, `zone.failWave()` (not when its last wave was cleared before the wipe). Zone, non-dungeon → `zone.getRandomEncounter()`; dungeon → `zone.getNextWave()` and, when `dungeonsCompleted` rose, players are restored to full HP/MP, the dead ones through `bringBack`; labyrinth → `labyrinth.getMonster()` and records encounter start. Each enemy `reset(simulationTime)`. Enrage events are cleared and re-queued, pending casts are dropped (`clearCasts`, which also ends their charging state), `checkTriggers()` runs once (food/drink first), then `startAttacks()` (an attack event per living unit).
- `checkEncounterEnd`, called after attacks, ability casts and DoT ticks:
  - dead enemies with `experienceRate == 0` get `experienceRate = 1 + min(now - enrageBeginTime, enrageTime)/enrageTime` (`checkEncounterEnd`);
  - all enemies dead → clear autoattacks, queue `EnemyRespawnEvent`, `totalExp = Σ enemy.experience*experienceRate`, `addExperienceGain(player, totalExp/numberOfPlayers)` for every player (alive or not), `encounters++`, `lastEncounterFinishTime = now` (`checkEncounterEnd`);
  - a dead player with no pending respawn gets `PlayerRespawnEvent(+150 s)` in a non-dungeon zone; nothing is queued for dungeons (`checkEncounterEnd`);
  - all players dead: non-dungeon zones clear attack/cast events only (`clearCasts`); dungeons log a wipe (`saveWipeLogsToSimResult`), clear most event types (a queued `EnemyRespawnEvent` too: the last player can die to damage over time after the wave is cleared, when `enemies` is already null; such a wipe after the last wave counts the run as completed, its finish time being recorded at the clear; test `tools/test/dungeon-wipe-between-waves.mjs`) and queue `CombatStartEvent(+3 s)` (`checkEncounterEnd`);
  - labyrinth: on timeout (`now - encounterStart > 120 s`) or `encounterEnded`: `enemies=null`, queue fully cleared, new `CombatStartEvent(now)` (`checkEncounterEnd`).
- Zone encounters (`getRandomEncounter`): every `battlesPerBoss` (hard-set to 10, `zone.js`) the boss list spawns, else up to `randomSpawnInfo.maxSpawnCount` draws weighted by `rate`; each draw adds `strength` to a running total and stops at `maxTotalStrength` (the overflowing draw is discarded). Monster difficulty = `spawn.difficultyTier + zone.difficultyTier`. `encountersKilled` is only incremented on the random-draw path; it is reset to 1 on boss spawn.
- Dungeon waves (`getNextWave`): `encountersKilled > maxWaves` → `dungeonsCompleted++`, counter back to 1. Fixed spawns come from `fixedSpawnsMap[wave]`; otherwise the `randomSpawnInfoMap` entry for the wave bucket is drawn the same way as zone spawns. `failWave()` counts a failed run and resets to wave 1.
- Labyrinth (src/combatsimulator/labyrinth.js): one monster (`new Monster(hrid, 0, roomLevel)`) per attempt; `attemptCount` counts attempts; crates' buff arrays are concatenated into `labyrinth.buffs`. In `worker.js` those become `player.zoneBuffs`.

## Unit stats (`CombatUnit.updateCombatDetails`)

`combatDetails.combatStats` holds the "sum of sources" stats; the derived ratings are computed here from levels plus buffs. `getBuffBoost(type)` sums `ratioBoost`/`flatBoost` over the current buffs of that `typeHrid`, of each `uniqueHrid` only the strongest (`strongestPerKind`). `combatBuffs` is keyed by `uniqueHrid`, with the caster when the buff has one (`buffKey`), so a re-added buff replaces itself; permanent buffs are keyed by `typeHrid` (below).

- Regen (players only): `hpRegenPer10 = 0.01 + equipmentSum` (same for mp) (`updateCombatDetails`), then `+= stat*ratioBoost + flatBoost` from `hp_regen`/`mp_regen` buffs. Monsters take the data value unchanged.
- Level buffs: for each of stamina, intelligence, attack, melee, defense, ranged, magic: `level_eff = level + level*Σratio + Σflat` over `/buff_types/<skill>_level` (`updateCombatDetails`).
- `maxHitpoints = round((10*(10+staminaEff) + stat.maxHitpoints) * (1 + stat.maxHitpointsRatio + Σmax_hitpoints.ratio))`, to the nearest whole number as the game does (toolasha-loot-tracker.md, "Max HP and MP rounding"), for players and monsters; mana likewise with intelligence (`updateCombatDetails`). `stat.maxHitpointsRatio`/`maxManapointsRatio` are never assigned for players (default 0).
- Accuracy rating (stab/slash/smash/ranged/magic) `= (10+attackEff) * (1+stat.<style>Accuracy) * (1+Σaccuracy.ratio)` (Fury's part is in `Σaccuracy.ratio`) (`updateCombatDetails`). All styles use the attack level for accuracy.
- Max damage per style `= (10+levelEff) * (1+stat.<style>Damage) * (1+Σdamage.ratio)` (Fury's part is in `Σdamage.ratio`) with level = melee for stab/slash/smash, ranged, magic respectively (`updateCombatDetails`). `Σdamage.flat` is not read.
- `defensiveMaxDamage = (10+defenseEff) * (1+stat.defensiveDamage) * (1+Σdamage.ratio)` (`updateCombatDetails`). If the equipped two-hand item's hrid contains `"bulwark"`, `smashMaxDamage += defensiveMaxDamage`.
- Evasion rating per style `= base + Σ(flat + base*ratio)` over `evasion` buffs where `base = (10+defenseEff)*(1+stat.<style>Evasion)` (`updateCombatDetails`).
- `stat.damageTaken = Σ damage_taken.flatBoost + gearDamageTaken` (assigned; the second is the talismans' part) (`updateCombatDetails`).
- Amplifies: `physical/water/nature/fire/healingAmplify += Σflat` of the matching buff type (`updateCombatDetails`).
- Attack interval: `interval = weaponInterval / (1 + attackEff/2000) / (1 + stat.attackSpeed) / (1 + Σattack_speed.ratio)`, never under 0.5 s (`updateCombatDetails`). Weapon interval is read in `player.js` (main-hand first, else two-hand, else 3 s smash/physical).
- Armor `= (0.2*defenseEff + stat.armor)` then `+ Σ(flat + base*ratio)` from `armor` buffs; water/nature/fire resistance use the same pattern with their own buff types (`updateCombatDetails`). Defense level therefore contributes 0.2 per level to each of the four resistances. `totalOverallResistance` is the mean of armor and the mean of the three elemental resistances.
- Drops/XP/rare find: `combatDropRate`, `combatRareFind`, `combatDropQuantity` `+= (1+stat)*Σratio`, then `+= Σflat` (`updateCombatDetails`); `combatExperience += Σ wisdom.flat`. Buff types used: `combat_drop_rate`, `rare_find`, `combat_drop_quantity`, `wisdom`.
- `lifeSteal`, `physicalThorns`, `elementalThorns`, `criticalRate`, `criticalDamage`, `castSpeed` `+= Σflat` of their types (`updateCombatDetails`); `castSpeed += attackEff/2000`.
- Threat: `stat.threat = totalThreat = (100 + stat.threat) * (1+Σthreat.ratio) + Σthreat.flat` (src/combatsimulator/combatUnit.js, `updateCombatDetails`).
- `retaliation += Σflat`, `tenacity += Σflat` (`updateCombatDetails`).
- Because these `+=` lines run on every call, the base values must be reset first: `Player.updateCombatDetails` sets every stat in its list to the equipment sum (cached until a slot changes) plus the talismans' part before calling `super`; `Monster.updateCombatDetails` re-copies the data record and zeroes the listed stats absent from the record.
- Declared but never read: `combatStats.armorDamageRatio` and `hpDrainRatio` (an ability effect's own are read), `combatDetails.abilityHaste` and `combatDetails.tenacity` (the code reads the ones in `combatStats`).

## Players (`player.js`)

- `createFromDTO`: copies the seven levels, `hrid`, each equipment slot via `Equipment.createFromDTO`, food/drink via `Consumable.createFromDTO`, abilities via `Ability.createFromDTO`; `houseRooms`, `labyrinthUpgrades`, `guildBuffs` are `{hrid: level}` maps and only entries with level > 0 become objects; `new Achievement(dto.achievements)`; `debuffOnLevelGap`.
- Equipment stat: `getCombatStat(s) = base[s] + enhancementTable[level] * enhancementBonus[s]` only when `base[s]` is truthy (a stat whose base is 0/absent returns 0 even if an enhancement bonus exists). `enhancementTable` is src/combatsimulator/data/enhancementLevelTotalBonusMultiplierTable.json.
- Combat style, damage type and primary training come from the main-hand item, else the two-hand item (`updateCombatDetails`); focus training from `/equipment_types/charm`. Food/drink slots `= 1 + pouch.foodSlots/drinkSlots`.

## Monsters (`monster.js`)

- Level scaling by difficulty tier `t` (`updateCombatDetails`): `levelMultiplier = 1+0.25t` (stamina `1+0.5t`), `defMultiplier = 1+0.15t`, `bonus = 20t`; `level = mult * (dataLevel + bonus) * labyrinthScale` (defense uses `defMultiplier`). `labyrinthScale = roomLevel / 100` (roomLevel 0 → 100).
- `experience = (1+0.45t+0.15t^2) * (data.experience + 5t)` (`updateCombatDetails`).
- Combat style = first of `combatStyleHrids` (`updateCombatDetails`). Armor and the three resistances are multiplied by `labyrinthScale`. Other combat stats are copied unscaled.
- Abilities: `abilities[i]` created for each data ability whose `minDifficultyTier <= t`, level `floor(level*labyrinthScale)`. Slot indices follow the data array (so a skipped ability leaves a `null` hole; `addNextAttackEvent` filters nulls).
- Initial cooldown for non-players (`resetCooldowns`): 30-70 % of the cooldown is left, 10-40 % for a special ability. The Labyrinth's monsters take the same window (seen on the live game on 2026-12-26: 68 first casts, 0.305 to 0.698 of the cooldown, special abilities 0.101 to 0.385).
- `enrageTime` from data.

## Auto attack (`processAutoAttackEvent`)

- Targets: player source → `this.enemies`; enemy source → `this.players`. A loop runs over the living targets (`for i`).
- If the source is an enemy and more than one player is alive, the target is drawn by `stat.threat` weights (`processAutoAttackEvent`). A player source hits the first living enemy; the loop continues to the next only if the hit landed, no parry happened and `random < source.pierce` is true (the `break` that ends the loop).
- Parry (`checkParry`): each living defender with `parry > 0` rolls in order, and the first with `parry > random` parries. Source and target swap (the defender attacks the original source); the counter sets off no on-hit effect. The parry first heals the parrying side's lowest HP share unit for 100 HP (`healOnParry`, recorded as `parry` in `hitpointsGained`).
- Last enemy (`attack.lastEnemy`): an auto attack on the last living enemy deals 5 % more damage from a source with Mayhem, and has 10 % more armor penetration from one with Pierce (`CombatUtilities.processAttack`).
- Mayhem: `mayhem = source.mayhem > random`; a miss with mayhem continues to the next target; stats are only recorded on a hit, or on the last target (`processAutoAttackEvent`).
- Hit → `CombatUtilities.processAttack` (below); then curse (hit and `source.curse > 0`: target gets a `damage_taken` buff with `flatBoost = curse * stacks`, stacks ≤ 5, 15 s), fury (source `fury > 0`: stacks +1 on hit capped at 5, halved on miss, buffs of the plain types `accuracy` and `damage` with `ratioBoost = stacks*fury`, removed at 0), weaken (target `weaken > 0`, hit or miss: the attacker gets a `damage` buff `ratioBoost = -weaken*stacks`), Provoke's Expose (`applyProvokeExpose`: the attacker loses min(50 %, the target's overall resistance x the buff's ratio / 100) of its armor and resistances for 6 s) (`processAutoAttackEvent`). An ability's hit sets off the same ones (`processAbilityHit`).
- Results are recorded through `SimResult.addAttack/addHitpointsGained/addManapointsGained`, thorns and retaliation recorded as separate attack types; a death goes through `processDeath` (see Death and respawn).
- The next attack is queued unless `checkEncounterEnd()` returned true (`processAutoAttackEvent`).

## Damage resolution (`CombatUtilities.processAttack`)

1. Style and damage type come from the source's stats (auto attack) or from the ability effect (`processAttack`). Style selects the source's accuracy rating and max damage and the target's evasion rating. Damage type selects amplify, resistance, penetration and thorns type; thorns type: physical → `physicalThorns`, others → `elementalThorns`.
2. `hitChance = a^1.4 / (a^1.4 + e^1.4)`, with `a` = accuracy (times `1+bonusAccuracyRatio` for abilities) and `e` = evasion (`processAttack`). The `isWeakened`/`weakenPercentage` branch reads fields no code ever sets. Dragonbreath uses `10 + attack level` for both accuracy and maximum damage against `10 + defense level`.
3. `critChance = (ranged style ? 0.3*hitChance : 0) + stat.criticalRate` (`processAttack`).
4. `minDamage = amplify * (1 + flat + armorDamageRatio*armor)`; `maxDamage = amplify * (ratio*styleMaxDamage + flat + armorDamageRatio*armor)`, where flat/ratio/armorDamageRatio come from the ability effect (flat 0, ratio 1, armor ratio 0 for an auto attack) (`processAttack`). An ability's `overallResistanceDamageRatio * totalOverallResistance` is added in both like the armor term. A Dragonbreath's `min` is half its `max`. On an auto attack Consistency lifts `min` to at least its share of `max` (`talismans.md`). On a crit `max *= (1+criticalDamage)` and `min = max`.
5. `roll = randomInt(min, max)` — an integer draw that corrects for fractional ends; then `*= (1+taskDamage)` (against a task monster only, which no data marks yet), `*= (1+target.damageTaken)`, `*= ` Smite's factor (`talismans.md`), then for an auto attack `*= (1+autoAttackDamage)` and Mayhem's 5 % on the last enemy, for an ability `*= (1+abilityDamage)` (not for Blaze), then `*= (1+finisher)` when the target is at or under half its HP (`processAttack`).
6. The hit roll is independent of the crit roll: `random < hitChance` (`processAttack`). On a hit: effective resistance `= targetRes / (1+sourcePenetration)` if both positive; `takenRatio = 100/(100+res)` (for negative res `(100-res)/100`); `damage = min(ceil(takenRatio*roll), targetHp)`, plus Overkill's stored damage (`talismans.md`).
7. Thorns (`processAttack`): when the target's thorn stat > 0 and its resistance of that type > -99, the source takes `randomInt(1, mult * target.defensiveMaxDamage * (1+targetRes/100) * thornPower)` mitigated by the source's resistance (penetrated by the target's penetration). It takes the target's Amplify and Smite and rolls its own crit at the target's critical rate and damage; Shatter counts on that crit. This runs whether or not the original attack hit; never on Dragonbreath.
8. Retaliation (`processAttack`): if `target.retaliation > 0` and `retaliationHitChance = smashAcc(target)^1.4 / (… + smashEva(source)^1.4)` beats a roll, the source takes `randomInt(mult*ret*pre, mult*ret*(defMax+pre))` with `pre = min(roll, 5*target.defensiveMaxDamage)`, mitigated by the source's armor (penetrated by the target's armor penetration), with the same Amplify, Smite, crit and Shatter as thorns. Also runs regardless of the original hit.
9. Lifesteal (auto attacks only): `floor(lifeSteal*damage)` HP; ability `hpDrainRatio`: `floor(ratio*damage*(1+healingAmplify))`; mana leech (auto attacks only): `floor(manaLeech*damage)`. Lifesteal counts Overkill's damage, the other two do not (`processAttack`).

## Abilities

- Selection (`addNextAttackEvent`): nothing is done for a unit that is dead (it can die by its own attack), stunned (its stun's end comes back here) or already has a pending attack or cast event. Otherwise abilities are tested in slot order, a player's 0-cooldown ones last; the first whose `shouldTrigger` is true and which the unit can afford is queued as `AbilityCastEndEvent(now + castDuration/(1+castSpeed))`. If the first triggered ability is unaffordable, `skipNextAbility` blocks all later abilities. If none was queued, an auto attack is queued unless the unit is blinded (blinded → `isOutOfMana = true`).
- `Ability.shouldTrigger`: false when stunned or silenced, or `lastUsed + cooldown > now` where `cooldown = cooldownDuration*100/(100+abilityHaste)`; then all triggers must be active (AND). A trigger that waits for a buff to be inactive also lets a cast through that would give a stronger one.
- `tryUseAbility`: re-checks mana; adds the mana cost to `abilityManaCosts` and one use to `abilityUses` (players); sets `lastUsed` (a charged ability's at the charge's start; `interruptCharge` gives it back when a stun, a silence, a death or a new fight cuts the charge off and the unverified setting "an interrupted charge spends its cooldown" is off); sets `lastDamageDone` to 0, so a buff given per damage dealt (Shield Bash) counts this cast's hit only; adds extra `blaze` (fire 30% AoE) / `bloom` (heal) casts with probability `stat.blaze`/`stat.bloom`; runs each ability effect by `effectType`: `buff`, `damage`, `heal`, `spend_hp`, `revive`, `promote`; then Echo (`processEcho`, `talismans.md`); then `ripple` (probability: +10 mana and shaves 2 s off active cooldowns); then `addNextAttackEvent`, death check, `checkEncounterEnd`.
- Ability effect values scale with ability level L: `damageFlat = base + (L-1)*flatBonus`, `damageRatio`, `bonusAccuracyRatio`, `armorDamageRatio`, `overallResistanceDamageRatio` likewise; buffs are `new Buff(buff, L)`. `damageOverTimeRatio/Duration`, `hpDrainRatio`, pierce/blind/silence/stun chance and duration, and `spendHpRatio` are copied unscaled.
- Damage effect (`processAbilityDamageEffect`, each target through `processAbilityHit`): targets `enemy` (one) or `allEnemies`. Parry is checked only for the first target (never for Blaze). For an enemy casting a single-target ability the victim is chosen by threat and added to `avoidTarget`. On a hit: effect buffs are applied to the target, DoT is queued (`damageDone*ratio` total over `duration/3 s` ticks), stun/blind/silence roll `chance*100/(100+target.tenacity)`, then curse, fury, weaken and Expose as for auto attacks. Pierce: continues to the next target with `pierceChance` (`allEnemies` only effectively).
- Heal effect (`processAbilityHealEffect`; `processHeal`): `heal = randomInt(amp*(1+flat), amp*(ratio*magicMaxDamage + flat))`, `amp = 1+healingAmplify`. Targets: `allAllies`, `lowestHpAlly` (lowest HP percentage), `self`. Revive (`processAbilityReviveEffect`): the first dead ally is healed for the heal's maximum (no roll), respawn event cancelled, brought back by `bringBack`, attack queued. Spend HP: `floor(currentHp*spendHpRatio)` lost (`processSpendHp`). Promote: the unit's events are cleared and it is replaced, in its place in `this.enemies` and at the same share of its HP, by a new random `enchanted_rook/knight/bishop` of the same difficulty tier; the pawn's time alive ends there and the new piece's starts (`processAbilityPromoteEffect`, `tryUseAbility`).
- Buff effect (`processAbilityBuffEffect`): `allAllies` or `self`. For special abilities an `allAllies` buff with `multiplierForSkillHrid` is scaled by `1 + <skill>Level * multiplierPerSkillLevel` (`scaleAbilityBuff`, both flat and ratio). A `self` buff with `isPerDamageDealt` (Shield Bash) is its flat value times the cast's last hit. Each application queues a `CheckBuffExpirationEvent`.

## Triggers (`trigger.js`)

- Dependencies (`isActive`): `self`, `targeted_enemy` (single target; `targeted_enemy` is the first living enemy, `CombatUtilities.getTarget`), `all_allies`, `all_enemies` (multi-target; for enemies `all_enemies` with no enemies → false).
- Multi-target conditions: `number_of_active_units`, `number_of_dead_units`, `lowest_hp_percentage`; other conditions are summed over living units (`isActiveMultiTarget`).
- Single-target values (`getDependencyValue`): buff-presence conditions (by `/buff_uniques/<name>`, exact or as a prefix; the strongest when several casters gave one), `current_hp/mp`, `missing_hp/mp`, `stun/blind/silence_status` (true while active or if it expired at exactly `now`), `charging_status`. Unknown condition/dependency/comparator → throws.
- Comparators: `>=`, `<=`, `is_active`, `is_inactive` (`compareValue`). `value` is compared as given (no unit conversion). `is_inactive` also passes for a buff weaker than the one the cast would give (`updateExpectedBuffStrength`).
- `Consumable.shouldTrigger` is the same shape: false if stunned; cooldown `cooldownDuration/(1+foodHaste or drinkConcentration)`; all triggers AND-ed; empty list → true.

## Consumables

- `checkTriggers`: loops until nothing fires; for each living player then each living enemy, every food then every drink slot is tested.
- `tryUseConsumable`: sets `lastUsed`; queues a `CooldownReadyEvent` at the hasted cooldown; records use; instant (`recoveryDuration == 0`) restore of HP/MP, or `ConsumableTickEvent`s with `ticks = recoveryDuration/5 s`, first tick +5 s, per-tick value `floor(i*total/ticks) - floor((i-1)*total/ticks)` (`calculateTickValue`); each consumable buff is cloned and, for drinks with `drinkConcentration > 0`, `ratioBoost`, `flatBoost` multiplied by `(1+dc)` and duration divided by `(1+dc)`. The hasted-cooldown formula for food uses `foodHaste`, for drinks `drinkConcentration`.
- Consumables are only used by units that appear in `checkTriggersForUnit`; enemies have empty slot arrays.

## Enrage

`EnrageTickEvent` every 60 s of an encounter (`processEnrageTickEvent`): each living enemy gets `stack = min(10, floor(encounterTime/enemy.enrageTime))`; if > 0, it receives `enrage_damage` (type `damage`) and `enrage_accuracy` (type `accuracy`) buffs with `ratioBoost = 0.1*stack`. The two buffs are added with `addBuffs(buffs)` and **no `currentTime`**, so `startTime` stays `undefined` and `removeExpiredBuffs` (`startTime + duration <= now` → NaN comparison) never removes them. `simResult.maxEnrageStack` is updated. Enrage also raises kill XP via `experienceRate` (above).

## Death and respawn

- Dragonbreath against the live game (930 recorded fights on Dragon Planet, 2026-12-26 and 27, 13.8 h): it can miss, 26 % recorded over 3,265 breaths against 25 % simulated (margin 2 points), so the usual hit chance with 10 + Attack level against 10 + Defense level stands; and cast speed shortens its 5 s charge: between two recorded casts of the Frostfire Dragon with one breath between them lie 6.2 s (257 times), as 7 s / 1.135 gives, not the 6.8 s of an unshortened charge (4 times).
- A unit at 0 HP after an attack/ability/DoT goes through `processDeath`, the one place a death is counted: its charge ends, `clearEventsForUnit`, then once per life (`unit.deathCounted`) `addDeath` and (enemies) `updateTimeSpentAlive(false)`. `clearEventsForUnit` removes every event but the check that ends a buff, which a unit keeps through a revive; Curse, Weaken, Fury and Expose, whose end has an event of its own with the stack count, get a plain check in its place.
- A dead unit comes back by a respawn, a revive or the refill after a completed dungeon, always through `bringBack`: a new life to count, stun, silence, blind and charge gone, buffs past their end removed, full mana; the caller gives the HP. `CombatUnit.reset` does the same at a dungeon wipe's restart.
- Tests: `tools/test/engine-deaths.mjs` (each rule alone, then all of them after every event of whole runs).
- Players: 150 s respawn in zones (cooldowns not reset by `PlayerRespawnEvent`). In dungeons a wipe restarts via `CombatStartEvent` after 3 s; `reset(now>0)` for a player only removes expired buffs and keeps cooldowns. Labyrinth uses `player.reset()` (full reset) each attempt (`processCombatStartEvent`).

## Buff lifecycle (`CombatUnit`)

- `addBuff/addBuffs` store by `uniqueHrid` and, for an ability's buff, its caster (`casterHrid`; the same buff from two casters is kept twice and only the strongest counts), stamp `startTime`, and call `updateCombatDetails` only when ratio/flat changed. `removeExpiredBuffs(now)` deletes buffs with `startTime + duration <= now` and recomputes. `clearBuffs` resets `combatBuffs` to a clone of `permanentBuffs`.
- Permanent buffs: `generatePermanentBuffs()` (called once at time 0, `processCombatStartEvent`) adds every house-room buff, labyrinth-upgrade buff, guild buff, achievement-tier buff, zone buff and extra buff via `addPermanentBuff`, which **merges by `typeHrid`** (sums `flatBoost` and `ratioBoost`). See `buffs-and-modifiers.md`.
- `Buff`: `ratioBoost = base + (level-1)*ratioBoostLevelBonus`, same for flat; `level` defaults to 1.

## Experience

`SimResult.addExperienceGain`: per skill `rate` = 0.3 for the primary training skill plus 0.7 for the focus training skill (if set and in the style's `skillExpMap`) or 0.7 split equally across the style's `skillExpMap` skills; gained `= xp * (1+combatExperience) * rate*(1+<skill>Experience) * (1+debuffOnLevelGap)`.
