import combatStyleDetailMap from "./data/combatStyleDetailMap.json"

class SimResult {
    constructor(zone, labyrinth, numberOfPlayers) {
        this.deaths = {};
        this.experienceGained = {};
        this.encounters = 0;
        this.attacks = {};
        this.consumablesUsed = {};
        this.hitpointsGained = {};
        this.manapointsGained = {};
        this.debuffOnLevelGap = {};
        this.dropRateMultiplier = {};
        this.rareFindMultiplier = {};
        this.combatDropQuantity = {};
        // Per player hrid, the monster kills grouped by the multipliers the player had at each kill (see addDeath):
        // { "<dropRate>|<rareFind>|<dropQuantity>": { dropRate, rareFind, dropQuantity, deaths: { monsterHrid: kills } } }.
        // Loot is priced from it (src/combatsimulator/lootPricing.js).
        this.killMultipliers = {};
        this.playerRanOutOfMana = {
            "player1": false,
            "player2": false,
            "player3": false,
            "player4": false,
            "player5": false
        };
        this.playerRanOutOfManaTime = {};
        // "Held by trigger": per player hrid, per ability hrid, one record per trigger condition (index order).
        // A condition holds the ability while the ability is ready but the condition fails; see updateTriggerHolds.
        this.triggerHolds = {};
        // "An earlier skill was out of mana": per player hrid, per ability hrid, one record; see updateSkipHold.
        this.skipHolds = {};
        // Per player hrid, the player's ability hrids in slot order, so the panel lists the holds in that order.
        this.abilityOrder = {};
        this.manaUsed = {};
        this.abilityUses = {}; // per player hrid, per ability hrid: casts (beside manaUsed; setManaUsed fills both)
        this.timeSpentAlive = [];
        this.bossSpawns = [];
        this.hitpointsSpent = {};
        this.zoneName = zone?.hrid;
        this.difficultyTier = zone?.difficultyTier;
        this.labyrinthName = labyrinth?.monsterHrid;
        this.roomLevel = labyrinth?.roomLevel;
        this.isDungeon = false;
        this.isLabyrinth = labyrinth ? true : false;
        this.dungeonsCompleted = 0;
        this.dungeonsFailed = 0;
        this.maxWaveReached = 0;
        this.numberOfPlayers = numberOfPlayers;
        this.maxEnrageStack = 0;
        this.minDungenonTime = 0;
        this.maxDungenonTime = 0;
        this.lastDungeonFinishTime = 0;
        this.lastEncounterFinishTime = 0;
        this.labyAttemptCount = 0;

        this.wipeEvents = [];
        
        // 时间序列数据用于图表显示
        this.timeSeriesData = {
            timestamps: [],
            players: {}
        };
    }

    addWipeEvent(logs, simulationTime, wave) {
        this.wipeEvents.push({
            simulationTime: simulationTime,
            logs: logs,
            wave: wave,
            timestamp: new Date().toISOString()
        });
    }
    
    // players: the party at that instant. A monster's death is recorded against each player's multipliers as they stand
    // now (killMultipliers), so its loot is priced with them.
    addDeath(unit, players) {
        if (!this.deaths[unit.hrid]) {
            this.deaths[unit.hrid] = 0;
        }

        this.deaths[unit.hrid] += 1;

        if (!unit.isPlayer && players) {
            for (const player of players) {
                this.addKillMultipliers(player, unit.hrid);
            }
        }
    }

    addKillMultipliers(player, monsterHrid) {
        const stats = player.combatDetails.combatStats;
        const dropRate = 1 + stats.combatDropRate;
        const rareFind = 1 + stats.combatRareFind;
        const dropQuantity = stats.combatDropQuantity;
        const byPlayer = this.killMultipliers[player.hrid] ??= {};
        const key = dropRate + "|" + rareFind + "|" + dropQuantity;
        const group = byPlayer[key] ??= { dropRate, rareFind, dropQuantity, deaths: {} };
        group.deaths[monsterHrid] = (group.deaths[monsterHrid] ?? 0) + 1;
    }

    // Time alive per name: a monster kind, summed over its monsters however many live at once and whenever each came, or a dungeon wave ("#1").
    // count: its monsters killed, or the times the wave was cleared; spawnedAt: the last spawn.
    updateTimeSpentAlive(name, alive, time) {
        let entry = this.timeSpentAlive.find(e => e.name === name);
        if (!entry) {
            entry = { name: name, timeSpentAlive: 0, countedTo: time, spawnedAt: time, aliveNow: 0, count: 0 };
            this.timeSpentAlive.push(entry);
        }
        this.countTimeAlive(entry, time);
        if (alive) {
            entry.aliveNow += 1;
            entry.spawnedAt = time;
        } else {
            entry.aliveNow -= 1;
            entry.count += 1;
        }
    }

    countTimeAlive(entry, time) {
        entry.timeSpentAlive += entry.aliveNow * (time - entry.countedTo);
        entry.countedTo = time;
    }

    // The enemies go with some still alive (a dungeon wipe, a Labyrinth attempt lost or out of time, the end of the run): their time so far counts,
    // as the damage on them does. A wave not cleared does not count: the page shows how long the cleared ones took.
    endTimeSpentAlive(time) {
        for (const entry of this.timeSpentAlive) {
            if (!entry.name.startsWith("#")) this.countTimeAlive(entry, time);
            entry.aliveNow = 0;
        }
    }

    updateDungenonFinish(beginFlag, finishTime) {
        const i = this.timeSpentAlive.findIndex(e => e.name === beginFlag); 
        if (i == -1) {
            return;
        }

        const currentDungenonTime = finishTime - this.timeSpentAlive[i].spawnedAt;

        if (this.minDungenonTime == 0 || this.minDungenonTime > currentDungenonTime) {
            this.minDungenonTime = currentDungenonTime;
        }

        if (this.maxDungenonTime < currentDungenonTime) {
            this.maxDungenonTime = currentDungenonTime;
        }
    }

    addExperienceGain(unit, experience) {
        if (!unit.isPlayer) {
            return;
        }

        if (!this.experienceGained[unit.hrid]) {
            this.experienceGained[unit.hrid] = {
                stamina: 0,
                intelligence: 0,
                attack: 0,
                melee: 0,
                defense: 0,
                ranged: 0,
                magic: 0,
            };
        }

        let experienceGainedRate = {
            "stamina": 0,
            "intelligence": 0,
            "attack": 0,
            "melee": 0,
            "defense": 0,
            "ranged": 0,
            "magic": 0,
        };

        const primaryTraining = unit.combatDetails.combatStats.primaryTraining;
        experienceGainedRate[primaryTraining.split("/")[2]] = .3;

        const skillExpMap = combatStyleDetailMap[unit.combatDetails.combatStats.combatStyleHrid].skillExpMap;
        const skillExpMapLength = Object.keys(skillExpMap).length;

        const focusTraining = unit.combatDetails.combatStats.focusTraining;
        if (focusTraining && skillExpMap[focusTraining]) {
            experienceGainedRate[focusTraining.split("/")[2]] += .7;
        } else {
            Object.keys(skillExpMap).forEach(skillHrid => {
                experienceGainedRate[skillHrid.split("/")[2]] += .7 / skillExpMapLength;
            });
        }

        for (const [type, rate] of Object.entries(experienceGainedRate)) {
            if (rate <= 0) continue;

            const skillExperience = rate * (1 + unit.combatDetails.combatStats[type + "Experience"]);

            this.experienceGained[unit.hrid][type] += (
                experience
                * (1 + unit.combatDetails.combatStats.combatExperience)
                * skillExperience
                * (1 + unit.debuffOnLevelGap)

            );
        }
    }

    addEncounterEnd() {
        this.encounters++;
    }

    // hit: the damage, or "miss". The talisman parts of it are kept apart too (talismanHits, there only once one happened): echo, the hit is Echo's repeat;
    // overkill, the part of the damage that Overkill carried over. `attacks` holds the whole hit either way.
    addAttack(source, target, ability, hit, { echo = false, overkill = 0 } = {}) {
        if (echo || overkill > 0) {
            const byTarget = (this.talismanHits ??= {})[source.hrid] ??= {};
            const part = (byTarget[target.hrid] ??= {})[ability] ??= { echo: {}, overkill: 0 };
            if (echo) part.echo[hit] = (part.echo[hit] ?? 0) + 1;
            part.overkill += overkill;
        }
        if (!this.attacks[source.hrid]) {
            this.attacks[source.hrid] = {};
        }
        if (!this.attacks[source.hrid][target.hrid]) {
            this.attacks[source.hrid][target.hrid] = {};
        }
        if (!this.attacks[source.hrid][target.hrid][ability]) {
            this.attacks[source.hrid][target.hrid][ability] = {};
        }

        if (!this.attacks[source.hrid][target.hrid][ability][hit]) {
            this.attacks[source.hrid][target.hrid][ability][hit] = 0;
        }

        this.attacks[source.hrid][target.hrid][ability][hit] += 1;
    }

    addConsumableUse(unit, consumable) {
        if (!this.consumablesUsed[unit.hrid]) {
            this.consumablesUsed[unit.hrid] = {};
        }
        if (!this.consumablesUsed[unit.hrid][consumable.hrid]) {
            this.consumablesUsed[unit.hrid][consumable.hrid] = 0;
        }

        this.consumablesUsed[unit.hrid][consumable.hrid] += 1;
    }

    addHitpointsGained(unit, source, amount) {
        if (!this.hitpointsGained[unit.hrid]) {
            this.hitpointsGained[unit.hrid] = {};
        }
        if (!this.hitpointsGained[unit.hrid][source]) {
            this.hitpointsGained[unit.hrid][source] = 0;
        }

        this.hitpointsGained[unit.hrid][source] += amount;
    }

    addManapointsGained(unit, source, amount) {
        if (!this.manapointsGained[unit.hrid]) {
            this.manapointsGained[unit.hrid] = {};
        }
        if (!this.manapointsGained[unit.hrid][source]) {
            this.manapointsGained[unit.hrid][source] = 0;
        }

        this.manapointsGained[unit.hrid][source] += amount;
    }

    // The player's drop rate, rare find and drop quantity multipliers as one figure each: their mean over the player's
    // monster kills (killMultipliers), or the player's current ones when there was no kill. Loot is not priced from these
    // (src/combatsimulator/lootPricing.js prices each group of kills); they are what the run's kills were made under, on average.
    setDropRateMultipliers(unit) {
        const groups = Object.values(this.killMultipliers[unit.hrid] ?? {});
        let kills = 0, dropRate = 0, rareFind = 0, dropQuantity = 0;
        for (const g of groups) {
            const n = Object.values(g.deaths).reduce((a, b) => a + b, 0);
            kills += n;
            dropRate += g.dropRate * n;
            rareFind += g.rareFind * n;
            dropQuantity += g.dropQuantity * n;
        }
        if (groups.length == 1) {
            this.dropRateMultiplier[unit.hrid] = groups[0].dropRate;
            this.rareFindMultiplier[unit.hrid] = groups[0].rareFind;
            this.combatDropQuantity[unit.hrid] = groups[0].dropQuantity;
        } else if (kills > 0) {
            this.dropRateMultiplier[unit.hrid] = dropRate / kills;
            this.rareFindMultiplier[unit.hrid] = rareFind / kills;
            this.combatDropQuantity[unit.hrid] = dropQuantity / kills;
        } else {
            this.dropRateMultiplier[unit.hrid] = 1 + unit.combatDetails.combatStats.combatDropRate;
            this.rareFindMultiplier[unit.hrid] = 1 + unit.combatDetails.combatStats.combatRareFind;
            this.combatDropQuantity[unit.hrid] = unit.combatDetails.combatStats.combatDropQuantity;
        }

        this.debuffOnLevelGap[unit.hrid] = unit.debuffOnLevelGap;
    }

    setManaUsed(unit) {
        this.manaUsed[unit.hrid] = {};
        for (let [key, value] of unit.abilityManaCosts.entries()) {
            this.manaUsed[unit.hrid][key] = value;
        }
        this.abilityUses[unit.hrid] = Object.fromEntries(unit.abilityUses ?? []);
    }

    addHitpointsSpent(unit, source, amount) {
        if (!this.hitpointsSpent[unit.hrid]) {
            this.hitpointsSpent[unit.hrid] = {};
        }
        if (!this.hitpointsSpent[unit.hrid][source]) {
            this.hitpointsSpent[unit.hrid][source] = 0;
        }

        this.hitpointsSpent[unit.hrid][source] += amount;
    }

    addRanOutOfManaCount(unit, isOutOfMana, time) {
        if (isOutOfMana) this.playerRanOutOfMana[unit.hrid] = true;

        if (!this.playerRanOutOfManaTime[unit.hrid]) {
            this.playerRanOutOfManaTime[unit.hrid] = {isOutOfMana: false, startTimeForOutOfMana:0, totalTimeForOutOfMana:0};
        }

        if (isOutOfMana) {
            if (!this.playerRanOutOfManaTime[unit.hrid].isOutOfMana) {
                this.playerRanOutOfManaTime[unit.hrid].isOutOfMana = true;
                this.playerRanOutOfManaTime[unit.hrid].startTimeForOutOfMana = time;
            }
        } else {
            if (this.playerRanOutOfManaTime[unit.hrid].isOutOfMana) {
                this.playerRanOutOfManaTime[unit.hrid].isOutOfMana = false;
                this.playerRanOutOfManaTime[unit.hrid].totalTimeForOutOfMana += time - this.playerRanOutOfManaTime[unit.hrid].startTimeForOutOfMana;
            }
        }
    }

    // One check of a ready-or-not ability: failed holds the indexes of the trigger conditions that failed while the
    // ability was otherwise ready. A condition's hold starts at the first check it fails and ends at the next check
    // it passes (the ability fired, or something else still holds it), or at death or the encounter's end.
    updateTriggerHolds(unit, ability, failed, time) {
        const triggers = ability.triggers;
        if (!triggers || triggers.length == 0) return;
        this.noteAbilityOrder(unit);
        let byAbility = this.triggerHolds[unit.hrid];
        if (!byAbility) byAbility = this.triggerHolds[unit.hrid] = {};
        let records = byAbility[ability.hrid];
        if (!records) {
            records = byAbility[ability.hrid] = triggers.map((t) => ({
                dependencyHrid: t.dependencyHrid, conditionHrid: t.conditionHrid, comparatorHrid: t.comparatorHrid, value: t.value,
                held: false, start: 0, total: 0, count: 0,
            }));
        }
        for (let i = 0; i < records.length; i++) {
            const r = records[i];
            const fails = failed.includes(i);
            if (fails && !r.held) {
                r.held = true; r.start = time; r.count++;
            } else if (!fails && r.held) {
                r.held = false; r.total += time - r.start;
            }
        }
    }

    // One check of an ability for "an earlier skill was out of mana": held is true when the action loop stopped before
    // the ability (an earlier ability's conditions passed but it lacked mana) while the ability was ready (cooldown
    // over, not stunned or silenced) and all its own trigger conditions passed. The hold starts at the first such
    // check and ends at the next check where it is not so (the ability is reached, or it is checked after the stop but
    // is not ready or a condition fails), or at death or the encounter's end. Separate from the condition holds.
    updateSkipHold(unit, ability, held, time) {
        let byAbility = this.skipHolds[unit.hrid];
        let r = byAbility?.[ability.hrid];
        if (!r) {
            if (!held) return;
            this.noteAbilityOrder(unit);
            if (!byAbility) byAbility = this.skipHolds[unit.hrid] = {};
            r = byAbility[ability.hrid] = { held: false, start: 0, total: 0, count: 0 };
        }
        if (held && !r.held) {
            r.held = true; r.start = time; r.count++;
        } else if (!held && r.held) {
            r.held = false; r.total += time - r.start;
        }
    }

    noteAbilityOrder(unit) {
        if (!this.abilityOrder[unit.hrid] && unit.abilities) this.abilityOrder[unit.hrid] = unit.abilities.filter((a) => a != null).map((a) => a.hrid);
    }

    // Ends every open hold of the player, by condition and by an earlier skill's mana (death, encounter end).
    closeTriggerHolds(unit, time) {
        for (const records of Object.values(this.triggerHolds[unit.hrid] ?? {})) {
            for (const r of records) {
                if (r.held) { r.held = false; r.total += time - r.start; }
            }
        }
        for (const r of Object.values(this.skipHolds[unit.hrid] ?? {})) {
            if (r.held) { r.held = false; r.total += time - r.start; }
        }
    }

    // 添加时间序列数据点
    addTimeSeriesSnapshot(time, players) {
        this.timeSeriesData.timestamps.push(time);
        
        players.forEach(player => {
            if (!this.timeSeriesData.players[player.hrid]) {
                this.timeSeriesData.players[player.hrid] = {
                    hp: [],
                    mp: [],
                    maxHp: [],
                    maxMp: []
                };
            }
            
            const playerData = this.timeSeriesData.players[player.hrid];
            playerData.hp.push(player.combatDetails.currentHitpoints);
            playerData.mp.push(player.combatDetails.currentManapoints);
            playerData.maxHp.push(player.combatDetails.maxHitpoints);
            playerData.maxMp.push(player.combatDetails.maxManapoints);
        });
    }
}

export default SimResult;
