"use strict";
(self["webpackChunkmwicombatsimulator"] = self["webpackChunkmwicombatsimulator"] || []).push([["src_combatsimulator_combatSimulator_js"],{

/***/ "./src/combatsimulator/combatSimulator.js":
/*!************************************************!*\
  !*** ./src/combatsimulator/combatSimulator.js ***!
  \************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   castDurationOf: () => (/* binding */ castDurationOf),
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatUtilities__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatUtilities */ "./src/combatsimulator/combatUtilities.js");
/* harmony import */ var _events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./events/autoAttackEvent */ "./src/combatsimulator/events/autoAttackEvent.js");
/* harmony import */ var _events_damageOverTimeEvent__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./events/damageOverTimeEvent */ "./src/combatsimulator/events/damageOverTimeEvent.js");
/* harmony import */ var _events_checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./events/checkBuffExpirationEvent */ "./src/combatsimulator/events/checkBuffExpirationEvent.js");
/* harmony import */ var _events_combatStartEvent__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./events/combatStartEvent */ "./src/combatsimulator/events/combatStartEvent.js");
/* harmony import */ var _events_consumableTickEvent__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ./events/consumableTickEvent */ "./src/combatsimulator/events/consumableTickEvent.js");
/* harmony import */ var _events_cooldownReadyEvent__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ./events/cooldownReadyEvent */ "./src/combatsimulator/events/cooldownReadyEvent.js");
/* harmony import */ var _events_enemyRespawnEvent__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ./events/enemyRespawnEvent */ "./src/combatsimulator/events/enemyRespawnEvent.js");
/* harmony import */ var _events_eventQueue__WEBPACK_IMPORTED_MODULE_8__ = __webpack_require__(/*! ./events/eventQueue */ "./src/combatsimulator/events/eventQueue.js");
/* harmony import */ var _events_playerRespawnEvent__WEBPACK_IMPORTED_MODULE_9__ = __webpack_require__(/*! ./events/playerRespawnEvent */ "./src/combatsimulator/events/playerRespawnEvent.js");
/* harmony import */ var _events_regenTickEvent__WEBPACK_IMPORTED_MODULE_10__ = __webpack_require__(/*! ./events/regenTickEvent */ "./src/combatsimulator/events/regenTickEvent.js");
/* harmony import */ var _events_stunExpirationEvent__WEBPACK_IMPORTED_MODULE_11__ = __webpack_require__(/*! ./events/stunExpirationEvent */ "./src/combatsimulator/events/stunExpirationEvent.js");
/* harmony import */ var _events_blindExpirationEvent__WEBPACK_IMPORTED_MODULE_12__ = __webpack_require__(/*! ./events/blindExpirationEvent */ "./src/combatsimulator/events/blindExpirationEvent.js");
/* harmony import */ var _events_silenceExpirationEvent__WEBPACK_IMPORTED_MODULE_13__ = __webpack_require__(/*! ./events/silenceExpirationEvent */ "./src/combatsimulator/events/silenceExpirationEvent.js");
/* harmony import */ var _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__ = __webpack_require__(/*! ./events/curseExpirationEvent */ "./src/combatsimulator/events/curseExpirationEvent.js");
/* harmony import */ var _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__ = __webpack_require__(/*! ./events/weakenExpirationEvent */ "./src/combatsimulator/events/weakenExpirationEvent.js");
/* harmony import */ var _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__ = __webpack_require__(/*! ./events/furyExpirationEvent */ "./src/combatsimulator/events/furyExpirationEvent.js");
/* harmony import */ var _events_provokeExposeExpirationEvent__WEBPACK_IMPORTED_MODULE_17__ = __webpack_require__(/*! ./events/provokeExposeExpirationEvent */ "./src/combatsimulator/events/provokeExposeExpirationEvent.js");
/* harmony import */ var _events_enrageTickEvent__WEBPACK_IMPORTED_MODULE_18__ = __webpack_require__(/*! ./events/enrageTickEvent */ "./src/combatsimulator/events/enrageTickEvent.js");
/* harmony import */ var _simResult__WEBPACK_IMPORTED_MODULE_19__ = __webpack_require__(/*! ./simResult */ "./src/combatsimulator/simResult.js");
/* harmony import */ var _events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__ = __webpack_require__(/*! ./events/abilityCastEndEvent */ "./src/combatsimulator/events/abilityCastEndEvent.js");
/* harmony import */ var _events_awaitCooldownEvent__WEBPACK_IMPORTED_MODULE_21__ = __webpack_require__(/*! ./events/awaitCooldownEvent */ "./src/combatsimulator/events/awaitCooldownEvent.js");
/* harmony import */ var _monster__WEBPACK_IMPORTED_MODULE_22__ = __webpack_require__(/*! ./monster */ "./src/combatsimulator/monster.js");
/* harmony import */ var _ability__WEBPACK_IMPORTED_MODULE_23__ = __webpack_require__(/*! ./ability */ "./src/combatsimulator/ability.js");
/* harmony import */ var _buffScaling__WEBPACK_IMPORTED_MODULE_24__ = __webpack_require__(/*! ./buffScaling */ "./src/combatsimulator/buffScaling.js");
/* harmony import */ var _talismans__WEBPACK_IMPORTED_MODULE_25__ = __webpack_require__(/*! ./talismans */ "./src/combatsimulator/talismans.js");
/* harmony import */ var _dataSet__WEBPACK_IMPORTED_MODULE_26__ = __webpack_require__(/*! ./dataSet */ "./src/combatsimulator/dataSet.js");
/* harmony import */ var _patchRules__WEBPACK_IMPORTED_MODULE_27__ = __webpack_require__(/*! ./patchRules */ "./src/combatsimulator/patchRules.js");





























const PARRY_HEAL = 100; // HP, the game client's figure, not raised by Healing Amplify (the patch notes do not say) (healOnParry)

// A buff as `caster` gives it: it carries its caster, so two casters' buffs of one kind both stay (combatUnit.js buffKey).
const byCaster = (buff, caster) => ({ ...buff, casterHrid: caster.hrid });

const ONE_SECOND = 1e9;
const HOT_TICK_INTERVAL = 5 * ONE_SECOND;
const DOT_TICK_INTERVAL = 3 * ONE_SECOND;
const REGEN_TICK_INTERVAL = 10 * ONE_SECOND;
const ENEMY_RESPAWN_INTERVAL = 3 * ONE_SECOND;
const PLAYER_RESPAWN_INTERVAL = 150 * ONE_SECOND;
const RESTART_INTERVAL = 3 * ONE_SECOND;
const ENRAGE_TICK_INTERVAL = 60 * ONE_SECOND;

class CombatSimulator extends EventTarget {
    constructor(players, zone, labyrinth, options = {}) {
        super();
        (0,_dataSet__WEBPACK_IMPORTED_MODULE_26__.lockRules)(); // the data set and rules stay as they are from here (dataSet.js)
        this.players = players;
        this.zone = zone;
        this.labyrinth = labyrinth;
        this.eventQueue = new _events_eventQueue__WEBPACK_IMPORTED_MODULE_8__["default"]();
        this.simResult = new _simResult__WEBPACK_IMPORTED_MODULE_19__["default"](zone, labyrinth, players.length);
        this.allPlayersDead = false;
        this.wipeAfterLastWave = false;
        this.enableHpMpVisualization = options.enableHpMpVisualization || false;

        this.wipeLogs = {
            buffer: new Array(200),
            index: 0,
            count: 0,
            maxSize: 200
        };
    }

        addToWipeLogs(logEntry) {
        const { buffer, maxSize } = this.wipeLogs;

        buffer[this.wipeLogs.index] = logEntry;
        this.wipeLogs.index = (this.wipeLogs.index + 1) % maxSize;
        this.wipeLogs.count = Math.min(this.wipeLogs.count + 1, maxSize);
    }

    logAndResetWipeLogs() {
        const logs = this.getOrderedWipeLogs();
        
        // console.log("===== 团灭日志 =====");
        // console.log(`最后 ${logs.length} 条战斗日志：`);
        
        logs.forEach(log => {
            if (log.error) {
                console.log(log.error);
                return;
            }
            
            const time = (log.time / 1e9).toFixed(2);
            // console.log(
            //     `[${time}s] [${log.source}] 用 [${log.ability}] ` +
            //     `对 ${log.target} 造成 ${log.damage} 伤害，` +
            //     `HP ${log.beforeHp} → ${log.afterHp}。` +
            //     `队伍生命值：${log.playersHp.map(p => `${p.hrid}: ${p.current}/${p.max}`).join(" | ")}`
            // );
        });

        this.wipeLogs.index = 0;
        this.wipeLogs.count = 0;
        // console.log("===== 团灭日志结束 =====");
    }
    
    buildCombatLog(source, ability, target, damageDone) {
        try {
            const sourceHrid = source?.hrid || "UNKNOWN_SOURCE";
            const targetHrid = target?.hrid || "UNKNOWN_TARGET";
            
            const afterHp = target?.combatDetails?.currentHitpoints || 0;
            const beforeHp = Math.max(0, afterHp + damageDone);

            const playersHp = this.players.map(p => ({
                hrid: p.hrid || "UNKNOWN_PLAYER",
                current: p.combatDetails?.currentHitpoints ?? 0,
                max: p.combatDetails?.maxHitpoints ?? 0
            }));
            
            return {
                time: this.simulationTime,
                wave: (this.zone.encountersKilled - 1),
                source: sourceHrid,
                ability: ability,
                target: targetHrid,
                damage: damageDone,
                beforeHp: beforeHp,
                afterHp: afterHp,
                playersHp: playersHp,
                // enemiesHp: enemiesHp,
                isCrit: false,
            };
        } catch (e) {
            return {
                error: `[日志生成错误] ${e.message}`
            };
        }
    }

    generateCombatLog(source, ability, target, attackResult) {
        try {
            const sourceHrid = source?.hrid || "UNKNOWN_SOURCE";
            const targetHrid = target?.hrid || "UNKNOWN_TARGET";
            const damage = attackResult?.damageDone || 0;
            
            const afterHp = target?.combatDetails?.currentHitpoints || 0;
            const beforeHp = Math.max(0, afterHp + damage);

            const playersHp = this.players.map(p => ({
                hrid: p.hrid || "UNKNOWN_PLAYER",
                current: p.combatDetails?.currentHitpoints ?? 0,
                max: p.combatDetails?.maxHitpoints ?? 0
            }));
            
            return {
                time: this.simulationTime,
                wave: (this.zone.encountersKilled - 1),
                source: sourceHrid,
                ability: ability,
                target: targetHrid,
                damage: damage,
                beforeHp: beforeHp,
                afterHp: afterHp,
                playersHp: playersHp,
                // enemiesHp: enemiesHp,
                isCrit: attackResult?.isCrit || false,
            };
        } catch (e) {
            return {
                error: `[日志生成错误] ${e.message}`
            };
        }
    }
    
    getOrderedWipeLogs() {
        const { buffer, maxSize, count } = this.wipeLogs;
        const logs = [];
        
        for (let i = 0; i < count; i++) {
            const idx = (this.wipeLogs.index - count + maxSize + i) % maxSize;
            logs.push(buffer[idx]);
        }
        
        return logs;
    }

    saveWipeLogsToSimResult(wave) {
        const logs = this.getOrderedWipeLogs();
        this.simResult.addWipeEvent(logs, this.simulationTime, wave);
    }

    async simulate(simulationTimeLimit) {
        this.reset();

        let ticks = 0;

        let combatStartEvent = new _events_combatStartEvent__WEBPACK_IMPORTED_MODULE_4__["default"](0);
        this.eventQueue.addEvent(combatStartEvent);

        while (this.simulationTime < simulationTimeLimit) {
            let nextEvent = this.eventQueue.getNextEvent();
            await this.processEvent(nextEvent);

            ticks++;
            if (ticks == 1000) {
                ticks = 0;
                // 收集HP/MP时序数据
                if (this.enableHpMpVisualization) {
                    this.simResult.addTimeSeriesSnapshot(this.simulationTime, this.players);
                }
                let progressEvent = new CustomEvent("progress", {
                    detail: {
                        zone: this.zone?.hrid,
                        difficultyTier: this.zone?.difficultyTier,
                        labyrinth: this.labyrinth?.hrid,
                        roomLevel: this.labyrinth?.roomLevel,
                        progress: Math.min(this.simulationTime / simulationTimeLimit, 1),
                        timeSeriesData: this.enableHpMpVisualization ? this.simResult.timeSeriesData : null
                    },
                });
                this.dispatchEvent(progressEvent);
            }
        }

        this.simResult.endTimeSpentAlive(this.simulationTime);

        this.simResult.isDungeon = this.zone?.isDungeon ?? false;
        if (this.zone && this.simResult.isDungeon) {
            console.log("Timeout now at wave #" + (this.zone.encountersKilled - 1));

            this.simResult.dungeonsCompleted = this.zone.dungeonsCompleted;
            this.simResult.dungeonsFailed = this.zone.dungeonsFailed;
            if (this.simResult.dungeonsCompleted < 1) {
                this.simResult.maxWaveReached = 0;
                for (let i = 1; i <= this.zone.dungeonSpawnInfo.maxWaves; i++) {
                    let waveName = "#" + i.toString();
                    const idx = this.simResult.timeSpentAlive.findIndex(e => e.name === waveName);
                    if (idx == -1 || this.simResult.timeSpentAlive[idx].count == 0) {
                        break;
                    }
                    this.simResult.maxWaveReached = i;
                }
            } else {
                this.simResult.maxWaveReached = this.zone.dungeonSpawnInfo.maxWaves;
            }
        }
        this.simResult.simulatedTime = this.simulationTime;
        
        for (let i = 0; i < this.players.length; i++) {
            this.simResult.setDropRateMultipliers(this.players[i]);
            this.simResult.setManaUsed(this.players[i]);
        }

        if (this.zone?.isDungeon) {
            Object.entries(this.zone.dungeonSpawnInfo.fixedSpawnsMap).forEach(([wave, monsters]) => {
                let waveName = "#" + wave.toString();
                monsters.forEach(monster => {
                    waveName += ',' + monster.combatMonsterHrid;
                });
                this.simResult.bossSpawns.push(waveName);
            });

        }
        if (this.zone?.isDungeon && this.zone.monsterSpawnInfo.bossSpawns) {
            for (const boss of this.zone.monsterSpawnInfo.bossSpawns) {
                this.simResult.bossSpawns.push(boss.combatMonsterHrid);
            }
        }
        if (this.labyrinth) {
            this.simResult.labyAttemptCount = this.labyrinth.attemptCount;
        }

        return this.simResult;
    }

    reset() {
        this.tempDungeonCount = 0;
        this.simulationTime = 0;
        this.eventQueue.clear();
        this.simResult = new _simResult__WEBPACK_IMPORTED_MODULE_19__["default"](this.zone, this.labyrinth, this.players.length);
    }

    async processEvent(event) {
        this.simulationTime = event.time;

        // console.log(this.simulationTime / 1e9, event.type, event);

        switch (event.type) {
            case _events_combatStartEvent__WEBPACK_IMPORTED_MODULE_4__["default"].type:
                this.processCombatStartEvent(event);
                break;
            case _events_playerRespawnEvent__WEBPACK_IMPORTED_MODULE_9__["default"].type:
                this.processPlayerRespawnEvent(event);
                break;
            case _events_enemyRespawnEvent__WEBPACK_IMPORTED_MODULE_7__["default"].type:
                this.processEnemyRespawnEvent(event);
                break;
            case _events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type:
                this.processAutoAttackEvent(event);
                break;
            case _events_consumableTickEvent__WEBPACK_IMPORTED_MODULE_5__["default"].type:
                this.processConsumableTickEvent(event);
                break;
            case _events_damageOverTimeEvent__WEBPACK_IMPORTED_MODULE_2__["default"].type:
                this.processDamageOverTimeTickEvent(event);
                break;
            case _events_checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_3__["default"].type:
                this.processCheckBuffExpirationEvent(event);
                break;
            case _events_regenTickEvent__WEBPACK_IMPORTED_MODULE_10__["default"].type:
                this.processRegenTickEvent(event);
                break;
            case _events_stunExpirationEvent__WEBPACK_IMPORTED_MODULE_11__["default"].type:
                this.processStunExpirationEvent(event);
                break;
            case _events_blindExpirationEvent__WEBPACK_IMPORTED_MODULE_12__["default"].type:
                this.processBlindExpirationEvent(event);
                break;
            case _events_silenceExpirationEvent__WEBPACK_IMPORTED_MODULE_13__["default"].type:
                this.processSilenceExpirationEvent(event);
                break;
            case _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__["default"].type:
                this.processCurseExpirationEvent(event);
                break;
            case _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__["default"].type:
                this.processWeakenExpirationEvent(event);
                break;
            case _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__["default"].type:
                this.processFuryExpirationEvent(event);
                break;
            case _events_provokeExposeExpirationEvent__WEBPACK_IMPORTED_MODULE_17__["default"].type:
                this.processProvokeExposeExpirationEvent(event);
                break;
            case _events_enrageTickEvent__WEBPACK_IMPORTED_MODULE_18__["default"].type:
                this.processEnrageTickEvent(event);
                break;
            case _events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__["default"].type:
                this.tryUseAbility(event.source, event.ability);
                break;
            case _events_awaitCooldownEvent__WEBPACK_IMPORTED_MODULE_21__["default"].type:
                // console.log("Await CD " + (this.simulationTime / 1000000000));
                this.addNextAttackEvent(event.source);
                break;
            case _events_cooldownReadyEvent__WEBPACK_IMPORTED_MODULE_6__["default"].type:
                // Only used to check triggers
                break;
        }

        this.checkTriggers();
    }

    processCombatStartEvent(event) {
        // console.log("Combat Start " + (this.simulationTime / 1000000000));
        for (let i = 0; i < this.players.length; i++) {
            if (event.time == 0) { // First combat start event
                this.players[i].generatePermanentBuffs();
            }
            if (this.labyrinth) {
                this.players[i].reset();
            } else {
                this.players[i].reset(this.simulationTime);
            }
        }
        let regenTickEvent = new _events_regenTickEvent__WEBPACK_IMPORTED_MODULE_10__["default"](this.simulationTime + REGEN_TICK_INTERVAL);
        this.eventQueue.addEvent(regenTickEvent);

        this.startNewEncounter();
    }

    processPlayerRespawnEvent(event) {
        // console.log("Player " + event.hrid + " respawn at " + + (this.simulationTime / 1000000000));
        let respawningPlayer = this.players.find(player => player.hrid === event.hrid);
        this.bringBack(respawningPlayer);
        respawningPlayer.combatDetails.currentHitpoints = respawningPlayer.combatDetails.maxHitpoints;
        if (this.allPlayersDead) {
            this.allPlayersDead = false;
            this.startAttacks();
        } else {
            this.addNextAttackEvent(respawningPlayer);
        }
    }

    // The one way a dead unit comes back (respawn, revive, the refill after a completed dungeon); the caller gives it its HP. Its stun, silence,
    // blind and charge are gone, since the events that would end them went at its death. Its mana is full and its buffs stay until their own end.
    bringBack(unit) {
        unit.deathCounted = false;
        unit.clearCCs();
        unit.removeExpiredBuffs(this.simulationTime);
        unit.combatDetails.currentManapoints = unit.combatDetails.maxManapoints;
    }

    processEnemyRespawnEvent(event) {
        this.startNewEncounter();
    }

    startNewEncounter() {
        if (this.allPlayersDead) {
            this.allPlayersDead = false;
            // A run whose last wave was cleared before the wipe is completed, not failed: getNextWave counts it.
            if (this.zone?.isDungeon && !this.wipeAfterLastWave) {
                this.zone.failWave();
            }
            this.wipeAfterLastWave = false;
        }

        if (this.zone) {
            if (!this.zone.isDungeon) {
                this.enemies = this.zone.getRandomEncounter();
            } else {
                this.enemies = this.zone.getNextWave();
                this.simResult.updateTimeSpentAlive("#" + (this.zone.encountersKilled - 1).toString(), true, this.simulationTime);
                let currentDungeonCount = this.zone.dungeonsCompleted;
                // console.log('wave at #' + (this.zone.encountersKilled - 1) +' completed:' + this.zone.dungeonsCompleted + ' failed:'+ this.zone.dungeonsFailed + ' temp:'+ this.tempDungeonCount);
                if (currentDungeonCount > this.tempDungeonCount) {
                    this.tempDungeonCount = currentDungeonCount;
                    for (let i = 0; i < this.players.length; i++) {
                        if (this.players[i].combatDetails.currentHitpoints <= 0) this.bringBack(this.players[i]);
                        this.players[i].combatDetails.currentHitpoints = this.players[i].combatDetails.maxHitpoints;
                        this.players[i].combatDetails.currentManapoints = this.players[i].combatDetails.maxManapoints;
                        // this.simResult.playerRanOutOfMana[this.players[i].hrid] = false;
                    }
                }
            }
        }

        if (this.labyrinth) {
            this.enemies = this.labyrinth.getMonster();
            this.labyrinth.updateEnconterStartTime(this.simulationTime);
        }

        this.enemies.forEach((enemy) => {
            enemy.reset(this.simulationTime);
            this.simResult.updateTimeSpentAlive(enemy.hrid, true, this.simulationTime);
            //console.log(enemy.hrid, "spawned");
        });

        this.eventQueue.clearEventsOfType(_events_enrageTickEvent__WEBPACK_IMPORTED_MODULE_18__["default"].type);
        let enrageTickEvent = new _events_enrageTickEvent__WEBPACK_IMPORTED_MODULE_18__["default"](this.simulationTime + ENRAGE_TICK_INTERVAL, ENRAGE_TICK_INTERVAL);
        this.eventQueue.addEvent(enrageTickEvent);
        this.enrageBeginTime = this.simulationTime;

        this.clearCasts();

        // 提前检查trigger让吃喝先跑
        this.checkTriggers();

        this.startAttacks();
    }

    startAttacks() {
        let units = [...this.players];
        if (this.enemies) {
            units.push(...this.enemies);
        }

        for (const unit of units) {
            if (unit.combatDetails.currentHitpoints <= 0) {
                continue;
            }

            /*-if (unit.isPlayer) {
                // console.log("Start Attacks " + (this.simulationTime / 1000000000));
            }*/
            this.addNextAttackEvent(unit);
        }
    }

    // The living unit with the lowest share of its maximum HP (the first one on a tie), or undefined.
    lowestHpUnit(units) {
        const share = (unit) => unit.combatDetails.currentHitpoints / unit.combatDetails.maxHitpoints;
        return units.filter((unit) => unit && unit.combatDetails.currentHitpoints > 0).reduce((lowest, unit) => (!lowest || share(unit) < share(lowest) ? unit : lowest), undefined);
    }

    // A parry heals the lowest HP% unit of the parrying side.
    healOnParry(side) {
        const ally = this.lowestHpUnit(side);
        if (ally) this.simResult.addHitpointsGained(ally, "parry", ally.addHitpoints(PARRY_HEAL));
    }

    checkParry(targets) {
        let parryUnits = targets.filter((unit) => unit && unit.combatDetails.currentHitpoints > 0 && unit.combatDetails.combatStats.parry > 0);
        if (parryUnits.length <= 0) {
            return undefined;
        }
        // Each parry-capable unit in order, at most 5, its own roll each.
        for (let i = 0; i < Math.min(parryUnits.length, 5); i++) {
            if (parryUnits[i].combatDetails.combatStats.parry > Math.random()) {
                return parryUnits[i];
            }
        }
        return undefined;
    }

    processAutoAttackEvent(event) {
        // console.log("source:", event.source.hrid);
        // console.log("aa " + (this.simulationTime / 1000000000));

        let targets = event.source.isPlayer ? this.enemies : this.players;

        if (!targets) {
            return;
        }

        const aliveTargets = targets.filter((unit) => unit && unit.combatDetails.currentHitpoints > 0);
        const attack = {}; // one attack for every target it reaches (Overkill)

        for (let i = 0; i < aliveTargets.length; i++) {
            let target = aliveTargets[i];
            if (!event.source.isPlayer && aliveTargets.length > 1) {
                let cumulativeThreat = 0;
                let cumulativeRanges = [];
                aliveTargets.forEach(player => {
                    let playerThreat = player.combatDetails.combatStats.threat;
                    cumulativeThreat += playerThreat;
                    cumulativeRanges.push({
                        player: player,
                        rangeStart: cumulativeThreat - playerThreat,
                        rangeEnd: cumulativeThreat
                    });
                });
                let randomValueHit = Math.random() * cumulativeThreat;
                target = cumulativeRanges.find(range => randomValueHit >= range.rangeStart && randomValueHit < range.rangeEnd).player;
            }
            let source = event.source;

            let parryTarget = this.checkParry(targets);
            if (parryTarget) {
                target = source;
                source = parryTarget;
                this.healOnParry(targets);
            }
            attack.lastEnemy = i == aliveTargets.length - 1; // Mayhem and Pierce (combatUtilities.js processAttack)

            // A parry's counterattack sets off no Fortify, Curse, Fury, Weaken or Expose.
            const bareCounter = !!parryTarget;
            let attackResult = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].processAttack(source, target, null, parryTarget ? null : attack, !!parryTarget);
            if (!bareCounter) this.applyFortify(target);
            if (this.zone?.isDungeon && target.isPlayer && attackResult.didHit && attackResult.damageDone > 0) {
                const log = this.generateCombatLog(source, "autoAttack", target, attackResult);
                this.addToWipeLogs(log);
            }

            let mayhem = source.combatDetails.combatStats.mayhem > Math.random();

            if (!bareCounter && attackResult.didHit && source.combatDetails.combatStats.curse > 0) {
                const curseExpireTime = 15000000000;
                let currentCurseEvent = this.eventQueue.getMatching((event) => event.type == _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__["default"].type && event.source == target);
                let currentCurseAmount = 0;
                if (currentCurseEvent) currentCurseAmount = currentCurseEvent.curseAmount;
                this.eventQueue.clearMatching((event) => event.type == _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__["default"].type && event.source == target);

                let curseExpirationEvent = new _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__["default"](this.simulationTime + curseExpireTime, currentCurseAmount, target);
                const curseBuff = {
                    "uniqueHrid": "/buff_uniques/curse",
                    "typeHrid": "/buff_types/damage_taken",
                    "ratioBoost": 0,
                    "ratioBoostLevelBonus": 0,
                    "flatBoost": source.combatDetails.combatStats.curse * curseExpirationEvent.curseAmount,
                    "flatBoostLevelBonus": 0,
                    "startTime": "0001-01-01T00:00:00Z",
                    "duration": curseExpireTime
                };
                target.addBuff(byCaster(curseBuff, source), this.simulationTime);
                this.eventQueue.addEvent(curseExpirationEvent);
            }

            if (!bareCounter && source.combatDetails.combatStats.fury > 0) {
                let currentFuryEvent = this.eventQueue.getMatching((event) => event.type == _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__["default"].type && event.source == source);
                this.eventQueue.clearMatching((event) => event.type == _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__["default"].type && event.source == source);

                const furyExpireTime = 15000000000;
                const maxFuryStack = 5;

                let furyAmount = 0;
                if (currentFuryEvent) furyAmount = currentFuryEvent.furyAmount;

                if (attackResult.didHit) {
                    furyAmount = Math.min(furyAmount + 1, maxFuryStack);
                } else {
                    furyAmount = furyAmount / 2;
                }

                const furyAccuracyBuf = {
                    "uniqueHrid": "/buff_uniques/fury_accuracy",
                    "typeHrid": "/buff_types/accuracy",
                    "ratioBoost": furyAmount * source.combatDetails.combatStats.fury,
                    "ratioBoostLevelBonus": 0,
                    "flatBoost": 0,
                    "flatBoostLevelBonus": 0,
                    "startTime": "0001-01-01T00:00:00Z",
                    "duration": furyExpireTime
                };
                const furyDamageBuf = {
                    "uniqueHrid": "/buff_uniques/fury_damage",
                    "typeHrid": "/buff_types/damage",
                    "ratioBoost": furyAmount * source.combatDetails.combatStats.fury,
                    "ratioBoostLevelBonus": 0,
                    "flatBoost": 0,
                    "flatBoostLevelBonus": 0,
                    "startTime": "0001-01-01T00:00:00Z",
                    "duration": furyExpireTime
                };

                if (furyAmount > 0) {
                    let furyExpirationEvent = new _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__["default"](this.simulationTime + furyExpireTime, furyAmount, source);
                    this.eventQueue.addEvent(furyExpirationEvent);

                    source.addBuffs([furyAccuracyBuf , furyDamageBuf], this.simulationTime);
                    // source.addBuff(furyAccuracyBuf, this.simulationTime);
                    // source.addBuff(furyDamageBuf, this.simulationTime);
                }
                else {
                    source.removeBuffs([furyAccuracyBuf, furyDamageBuf]);
                    // source.removeBuff(furyAccuracyBuf);
                    // source.removeBuff(furyDamageBuf);
                }
            }

            if (!bareCounter && target.combatDetails.combatStats.weaken > 0) {
                const weakenExpireTime = 15000000000;
                let currentWeakenEvent = this.eventQueue.getMatching((event) => event.type == _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__["default"].type && event.source == source);
                let weakenAmount = 0;
                if (currentWeakenEvent)
                    weakenAmount = currentWeakenEvent.weakenAmount;
                this.eventQueue.clearMatching((event) => event.type == _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__["default"].type && event.source == source);
                let weakenExpirationEvent = new _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__["default"](this.simulationTime + 15000000000, weakenAmount, source);
                const weakenBuff = {
                    "uniqueHrid": "/buff_uniques/weaken",
                    "typeHrid": "/buff_types/damage",
                    "ratioBoost": -1 * target.combatDetails.combatStats.weaken * weakenExpirationEvent.weakenAmount,
                    "ratioBoostLevelBonus": 0,
                    "flatBoost": 0,
                    "flatBoostLevelBonus": 0,
                    "startTime": "0001-01-01T00:00:00Z",
                    "duration": weakenExpireTime
                };
                source.addBuff(byCaster(weakenBuff, target), this.simulationTime);
                this.eventQueue.addEvent(weakenExpirationEvent);
            }

            if (!bareCounter) this.applyProvokeExpose(source, target);

            if (!mayhem || (mayhem && attackResult.didHit) || (mayhem && i == (aliveTargets.length - 1))) {
                let attackType = "autoAttack";
                if (parryTarget) attackType = "parry";
                this.simResult.addAttack(
                    source,
                    target,
                    attackType,
                    attackResult.didHit ? attackResult.damageDone : "miss",
                    { overkill: attackResult.damageDone - attackResult.hitDamageDone }
                );
            }

            if (attackResult.lifeStealHeal > 0) {
                this.simResult.addHitpointsGained(source, "lifesteal", attackResult.lifeStealHeal);
            }

            if (attackResult.manaLeechMana > 0) {
                this.simResult.addManapointsGained(source, "manaLeech", attackResult.manaLeechMana);
            }

            if (attackResult.thornDamageDone > 0) {
                this.simResult.addAttack(target, source, attackResult.thornType, attackResult.thornDamageDone);
            }
            if (this.zone?.isDungeon && attackResult.thornDamageDone > 0 && source.isPlayer) {
                const log = this.buildCombatLog(target, attackResult.thornType, source, attackResult.thornDamageDone);
                this.addToWipeLogs(log);
            }

            if (target.combatDetails.combatStats.retaliation > 0) {
                this.simResult.addAttack(target, source, "retaliation", attackResult.retaliationDamageDone > 0?attackResult.retaliationDamageDone:"miss");
            }
            if (this.zone?.isDungeon && attackResult.retaliationDamageDone > 0 && source.isPlayer) {
                const log = this.buildCombatLog(target, "retaliation", source, attackResult.retaliationDamageDone);
                this.addToWipeLogs(log);
            }

            if (target.combatDetails.currentHitpoints == 0) {
                this.processDeath(target);
                // console.log(target.hrid, "died");
            }

            // Could die from reflect damage
            if (source.combatDetails.currentHitpoints == 0 && 
                (attackResult.thornDamageDone != 0 || attackResult.retaliationDamageDone != 0)
            ) {
                this.processDeath(source);
                break;
            }

            if (mayhem && !attackResult.didHit) {
                continue;
            }

            if (!attackResult.didHit || parryTarget || source.combatDetails.combatStats.pierce <= Math.random()) {
                break;
            }
        }

        if (!this.checkEncounterEnd()) {
            // console.log("!EncounterEnd " + (this.simulationTime / 1000000000));
            this.addNextAttackEvent(event.source);
        }
    }

    // The one place a unit's death is counted, once per life: a caster killed by a parry's counter comes here from the counter and again at its
    // cast's end. bringBack and CombatUnit.reset start a new life.
    processDeath(unit) {
        this.interruptCharge(unit);
        this.eventQueue.clearEventsForUnit(unit);
        if (unit.deathCounted) return;
        unit.deathCounted = true;
        this.simResult.addDeath(unit, this.players);
        if (!unit.isPlayer) {
            this.simResult.updateTimeSpentAlive(unit.hrid, false, this.simulationTime);
        }
    }

    checkEncounterEnd() {
        if (this.enemies) {
            let deadEnemies = this.enemies.filter((enemy) => enemy.combatDetails.currentHitpoints <= 0 && enemy.experienceRate == 0);
            if (deadEnemies.length > 0) {
                deadEnemies.forEach(enemy => {
                    let aliveDuration = this.simulationTime - this.enrageBeginTime;
                    if (aliveDuration > enemy.enrageTime) {
                        aliveDuration = enemy.enrageTime;
                    }
                    enemy.experienceRate = 1.0 + aliveDuration / enemy.enrageTime;
                    // console.log(enemy.hrid, "alive duration", aliveDuration, "exp rate", enemy.experienceRate);
                })
            }
        }

        let encounterEnded = false;

        if (this.enemies && !this.enemies.some((enemy) => enemy.combatDetails.currentHitpoints > 0)) {
            this.eventQueue.clearEventsOfType(_events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type);
            // this.eventQueue.clearEventsOfType(AbilityCastEndEvent.type);
            let enemyRespawnEvent = new _events_enemyRespawnEvent__WEBPACK_IMPORTED_MODULE_7__["default"](this.simulationTime + ENEMY_RESPAWN_INTERVAL);
            this.eventQueue.addEvent(enemyRespawnEvent);

            //calc exp before clear
            if (this.enemies.some(enemy => enemy.experienceRate <= 0)) {
                console.log("WARN: Some enemies have no experience rate");
            }

            let totalExp = this.enemies.map(enemy => enemy.experience * enemy.experienceRate).reduce((a, b) => a + b, 0);
            this.players.forEach(player => {
                this.simResult.addExperienceGain(player, totalExp / this.players.length);
            });

            this.enemies = null;

            if (this.zone?.isDungeon) {
                this.simResult.updateTimeSpentAlive("#" + (this.zone.encountersKilled - 1).toString(), false, this.simulationTime);
                if (this.zone.encountersKilled > this.zone.dungeonSpawnInfo.maxWaves) {
                    this.simResult.updateDungenonFinish("#1", this.simulationTime);
                    this.simResult.lastDungeonFinishTime = this.simulationTime;
                }
            }
            this.simResult.addEncounterEnd();
            this.simResult.lastEncounterFinishTime = this.simulationTime;
            this.players.forEach((player) => this.simResult.closeTriggerHolds(player, this.simulationTime));
            if (!_talismans__WEBPACK_IMPORTED_MODULE_25__.UNIQUE_SETTINGS.OVERKILL_CARRIES_ACROSS_FIGHTS) this.players.forEach((player) => { player.overkillStore = null; });
            // console.log("All enemies died");

            encounterEnded = true;
            // console.log("encounter end " + (this.simulationTime / 1000000000))
        }

        this.players.forEach(player => {
            if ((player.combatDetails.currentHitpoints <= 0) && !this.eventQueue.containsEventOfTypeAndHrid(_events_playerRespawnEvent__WEBPACK_IMPORTED_MODULE_9__["default"].type, player.hrid)) {
                if (this.zone && !this.zone.isDungeon) {
                    let playerRespawnEvent = new _events_playerRespawnEvent__WEBPACK_IMPORTED_MODULE_9__["default"](this.simulationTime + PLAYER_RESPAWN_INTERVAL, player.hrid);
                    this.eventQueue.addEvent(playerRespawnEvent);
                }
                this.simResult.addRanOutOfManaCount(player, false, this.simulationTime);
                this.simResult.closeTriggerHolds(player, this.simulationTime);
                // console.log(player.hrid + " died at " + (this.simulationTime / 1000000000) + 'in wave #' + (this.zone.encountersKilled - 1) + ' with ememies: ' + this.enemies?.map(enemy => (enemy.hrid+"("+(enemy.combatDetails.currentHitpoints*100/enemy.combatDetails.maxHitpoints).toFixed(2)+"%)")).join(", "));
            }
        });

        if (
            !this.players.some((player) => player.combatDetails.currentHitpoints > 0)
        ) {
            if (this.zone) {
                if (this.zone.isDungeon) {
                    console.log("All Players died at wave #" + (this.zone.encountersKilled - 1) + " with ememies: " + (this.enemies ?? []).map(enemy => (enemy.hrid+"("+(enemy.combatDetails.currentHitpoints*100/enemy.combatDetails.maxHitpoints).toFixed(2)+"%)")).join(", "));

                    this.saveWipeLogsToSimResult(this.zone.encountersKilled - 1);
                    // console.log(this.simResult)
                    this.wipeLogs.index = 0;
                    this.wipeLogs.count = 0;

                    // 地下城团灭：只清除战斗相关事件，保留buff过期检查和CD事件
                    this.eventQueue.clearEventsOfType(_events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type);
                    this.clearCasts();
                    this.eventQueue.clearEventsOfType(_events_damageOverTimeEvent__WEBPACK_IMPORTED_MODULE_2__["default"].type);
                    this.eventQueue.clearEventsOfType(_events_consumableTickEvent__WEBPACK_IMPORTED_MODULE_5__["default"].type);
                    this.eventQueue.clearEventsOfType(_events_regenTickEvent__WEBPACK_IMPORTED_MODULE_10__["default"].type);
                    this.eventQueue.clearEventsOfType(_events_enrageTickEvent__WEBPACK_IMPORTED_MODULE_18__["default"].type);
                    this.eventQueue.clearEventsOfType(_events_stunExpirationEvent__WEBPACK_IMPORTED_MODULE_11__["default"].type);
                    this.eventQueue.clearEventsOfType(_events_blindExpirationEvent__WEBPACK_IMPORTED_MODULE_12__["default"].type);
                    this.eventQueue.clearEventsOfType(_events_silenceExpirationEvent__WEBPACK_IMPORTED_MODULE_13__["default"].type);
                    this.eventQueue.clearEventsOfType(_events_awaitCooldownEvent__WEBPACK_IMPORTED_MODULE_21__["default"].type);
                    // The last player can die after the wave is cleared (damage over time): enemies is null then, and the next wave is already queued.
                    this.eventQueue.clearEventsOfType(_events_enemyRespawnEvent__WEBPACK_IMPORTED_MODULE_7__["default"].type);
                    this.wipeAfterLastWave = !this.enemies && this.zone.encountersKilled > this.zone.dungeonSpawnInfo.maxWaves;
                    this.enemies = null;
                    this.simResult.endTimeSpentAlive(this.simulationTime);

                    let combatStartEvent = new _events_combatStartEvent__WEBPACK_IMPORTED_MODULE_4__["default"](this.simulationTime + RESTART_INTERVAL);
                    this.eventQueue.addEvent(combatStartEvent);
                } else {
                    this.eventQueue.clearEventsOfType(_events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type);
                    this.clearCasts();
                }
            }

            // console.log("All Players died");
            encounterEnded = true;
            this.allPlayersDead = true;
        }

        if (this.labyrinth && (this.labyrinth.checkTimeout(this.simulationTime) || encounterEnded)) {
            this.enemies = null;
            this.simResult.endTimeSpentAlive(this.simulationTime);
            encounterEnded = true;
            this.eventQueue.clear();
            let combatStartEvent = new _events_combatStartEvent__WEBPACK_IMPORTED_MODULE_4__["default"](this.simulationTime);
            this.eventQueue.addEvent(combatStartEvent);
        }

        return encounterEnded;
    }

    // "A previous skill was out of mana" stat: an ability the action loop did not reach because an earlier ability's
    // conditions passed but it lacked mana. Evaluates the ability's own readiness and conditions only to observe;
    // feeds neither the condition holds nor anything combat reads.
    observeSkippedAbility(source, ability, target, friendlies, enemies) {
        const ready = ability.shouldTrigger(this.simulationTime, source, target, friendlies, enemies);
        this.simResult.updateSkipHold(source, ability, ready, this.simulationTime);
    }

    addNextAttackEvent(source) {
        // Every attack and cast is queued here: a dead unit gets none (it can die by its own attack: thorns, retaliation, a parry's counter).
        if (source.combatDetails.currentHitpoints <= 0) return;
        if (source.isStunned) return; // its stun's end comes back here

        if (this.eventQueue.getMatching((event) => (event.type == _events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__["default"].type || event.type == _events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type)&& event.source == source)) {
            return;
        }

        let target;
        let friendlies;
        let enemies;
        if (source.isPlayer) {
            target = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].getTarget(this.enemies);
            friendlies = this.players;
            enemies = this.enemies;
        } else {
            target = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].getTarget(this.players);
            friendlies = this.enemies;
            enemies = this.players;
        }

        let usedAbility = false;
        let skipNextAbility = false; 
        const failedTriggers = source.isPlayer ? [] : null; // "held by trigger" stat: observes only

        let abilitiesToTry = source.abilities.filter((ability) => ability != null);
        // A player tries its 0-cooldown abilities last; monsters keep their order.
        if (source.isPlayer) {
            abilitiesToTry = [
                ...abilitiesToTry.filter((ability) => ability.cooldownDuration > 0),
                ...abilitiesToTry.filter((ability) => ability.cooldownDuration <= 0),
            ];
        }

        abilitiesToTry
            .forEach((ability) => {
                if (usedAbility) {
                    return;
                }
                if (skipNextAbility) {
                    if (failedTriggers) this.observeSkippedAbility(source, ability, target, friendlies, enemies);
                    return;
                }
                if (failedTriggers) failedTriggers.length = 0;
                const triggered = ability.shouldTrigger(this.simulationTime, source, target, friendlies, enemies, failedTriggers);
                if (failedTriggers) {
                    this.simResult.updateTriggerHolds(source, ability, failedTriggers, this.simulationTime);
                    this.simResult.updateSkipHold(source, ability, false, this.simulationTime);
                }
                if (triggered) {
                    if (!this.canUseAbility(source, ability, true)) {
                        skipNextAbility = true;
                    }

                    if (!skipNextAbility) {
                        const castDuration = castDurationOf(ability, source);
                        let abilityCastEndEvent = new _events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__["default"](this.simulationTime + castDuration, source, ability);
                        this.eventQueue.addEvent(abilityCastEndEvent);
                        // A charged ability's cooldown starts with its charge; interruptCharge may give it back.
                        if (ability.isCharged) {
                            abilityCastEndEvent.lastUsedBefore = ability.lastUsed;
                            ability.lastUsed = this.simulationTime;
                        }
                        /*-if (source.isPlayer) {
                            let haste = source.combatDetails.combatStats.abilityHaste;
                            let cooldownDuration = ability.cooldownDuration;
                            if (haste > 0) {
                                cooldownDuration = cooldownDuration * 100 / (100 + haste);
                            }
                            // console.log((this.simulationTime / 1000000000) + " Casting " + ability.hrid + " Cast time " + (castDuration / 1e9) + " Off CD at " + ((this.simulationTime + cooldownDuration + castDuration) / 1e9) + " CD " + ((cooldownDuration) / 1e9));
                        }*/
                        usedAbility = true;
                    }
                }
            });

        if (usedAbility) {
            source.isOutOfMana = false;
            return;
        }

        if (!enemies) {
            return;
        }

        if (!source.isBlinded) {
            let autoAttackEvent = new _events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"](
                this.simulationTime + source.combatDetails.combatStats.attackInterval,
                source
            );
            /*-if (source.isPlayer) {
                // console.log("next attack " + ((this.simulationTime + source.combatDetails.combatStats.attackInterval) / 1e9))
            }*/
            this.eventQueue.addEvent(autoAttackEvent);
        } else {
            source.isOutOfMana = true;
        }
    }

    processConsumableTickEvent(event) {
        if (event.consumable.hitpointRestore > 0) {
            let tickValue = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].calculateTickValue(
                event.consumable.hitpointRestore,
                event.totalTicks,
                event.currentTick
            );
            let hitpointsAdded = event.source.addHitpoints(tickValue);
            this.simResult.addHitpointsGained(event.source, event.consumable.hrid, hitpointsAdded);
            // console.log("Added hitpoints:", hitpointsAdded);
        }

        if (event.consumable.manapointRestore > 0) {
            let tickValue = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].calculateTickValue(
                event.consumable.manapointRestore,
                event.totalTicks,
                event.currentTick
            );
            let manapointsAdded = event.source.addManapoints(tickValue);
            this.simResult.addManapointsGained(event.source, event.consumable.hrid, manapointsAdded);
            // console.log("Added manapoints:", manapointsAdded);

            // when oom check ability trigger
            if (event.source.isOutOfMana) {
                let awaitCooldownEvent = new _events_awaitCooldownEvent__WEBPACK_IMPORTED_MODULE_21__["default"](
                    this.simulationTime,
                    event.source
                );
                this.eventQueue.addEvent(awaitCooldownEvent);
            }
        }

        if (event.currentTick < event.totalTicks) {
            let consumableTickEvent = new _events_consumableTickEvent__WEBPACK_IMPORTED_MODULE_5__["default"](
                this.simulationTime + HOT_TICK_INTERVAL,
                event.source,
                event.consumable,
                event.totalTicks,
                event.currentTick + 1
            );
            this.eventQueue.addEvent(consumableTickEvent);
        }
    }

    processDamageOverTimeTickEvent(event) {
        let tickDamage = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].calculateTickValue(event.damage, event.totalTicks, event.currentTick);
        const hpBefore = event.target.combatDetails.currentHitpoints;
        let damage = Math.min(tickDamage, hpBefore);

        event.target.combatDetails.currentHitpoints -= damage;
        // Overkill (talisman, from the in-game text): a tick's kill fills the store only with OVERKILL_DOT_KILLS.
        if (_talismans__WEBPACK_IMPORTED_MODULE_25__.UNIQUE_SETTINGS.OVERKILL_DOT_KILLS && hpBefore > 0 && event.target.combatDetails.currentHitpoints <= 0 && (0,_talismans__WEBPACK_IMPORTED_MODULE_25__.uniqueValue)(event.sourceRef, 'overkill')) {
            (0,_talismans__WEBPACK_IMPORTED_MODULE_25__.overkillStore)(event.sourceRef, tickDamage - hpBefore, null);
        }
        this.simResult.addAttack(event.sourceRef, event.target, "damageOverTime", damage);

        if (this.zone?.isDungeon && event.target.isPlayer) {
            const log = this.buildCombatLog("", "damageOverTime", event.target, damage);
            this.addToWipeLogs(log);
        }
        

        // console.log(event.target.hrid, "bleed for", damage);

        if (event.currentTick < event.totalTicks) {
            let damageOverTimeTickEvent = new _events_damageOverTimeEvent__WEBPACK_IMPORTED_MODULE_2__["default"](
                this.simulationTime + DOT_TICK_INTERVAL,
                event.sourceRef,
                event.target,
                event.damage,
                event.totalTicks,
                event.currentTick + 1,
                event.combatStyleHrid
            );
            this.eventQueue.addEvent(damageOverTimeTickEvent);
        }

        if (event.target.combatDetails.currentHitpoints == 0) {
            this.processDeath(event.target);
        }

        this.checkEncounterEnd();
    }

    processRegenTickEvent(event) {
        let units = [...this.players];

        // regen of emeny always set to 0, ingore the proc time
        // if (this.enemies) {
        //     units.push(...this.enemies);
        // }

        for (const unit of units) {
            if (unit.combatDetails.currentHitpoints <= 0) {
                continue;
            }

            let hitpointRegen = Math.floor(unit.combatDetails.maxHitpoints * unit.combatDetails.combatStats.hpRegenPer10);
            let hitpointsAdded = unit.addHitpoints(hitpointRegen);
            this.simResult.addHitpointsGained(unit, "regen", hitpointsAdded);
            // console.log("Added hitpoints:", hitpointsAdded);

            let manapointRegen = Math.floor(unit.combatDetails.maxManapoints * unit.combatDetails.combatStats.mpRegenPer10);
            let manapointsAdded = unit.addManapoints(manapointRegen);
            this.simResult.addManapointsGained(unit, "regen", manapointsAdded);
            // console.log("Added manapoints:", manapointsAdded);

            // when oom check ability trigger
            if (unit.isOutOfMana) {
                let awaitCooldownEvent = new _events_awaitCooldownEvent__WEBPACK_IMPORTED_MODULE_21__["default"](
                    this.simulationTime,
                    unit
                );
                this.eventQueue.addEvent(awaitCooldownEvent);
            }
        }

        let regenTickEvent = new _events_regenTickEvent__WEBPACK_IMPORTED_MODULE_10__["default"](this.simulationTime + REGEN_TICK_INTERVAL);
        this.eventQueue.addEvent(regenTickEvent);
    }

    // Fortify (talisman, from the in-game text): a unit attacked, hit or miss, gains a stack; its run-out is checked by its own event.
    applyFortify(target) {
        if (!(0,_talismans__WEBPACK_IMPORTED_MODULE_25__.uniqueValue)(target, 'fortify') || target.combatDetails.currentHitpoints <= 0) return;
        const buffs = (0,_talismans__WEBPACK_IMPORTED_MODULE_25__.fortifyBuffs)(target, this.simulationTime);
        if (!buffs.length) return;
        target.addBuffs(buffs, this.simulationTime);
        this.eventQueue.addEvent(new _events_checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_3__["default"](this.simulationTime + _talismans__WEBPACK_IMPORTED_MODULE_25__.FORTIFY_DURATION, target));
    }

    processCheckBuffExpirationEvent(event) {
        event.source.removeExpiredBuffs(this.simulationTime);
    }

    processStunExpirationEvent(event) {
        event.source.isStunned = false;
        // console.log("Stun " + (this.simulationTime / 1000000000));
        this.addNextAttackEvent(event.source);
    }

    processBlindExpirationEvent(event) {
        event.source.isBlinded = false;
        this.addNextAttackEvent(event.source);
    }

    processSilenceExpirationEvent(event) {
        event.source.isSilenced = false;
    }

    processCurseExpirationEvent(event) {
        event.source.removeExpiredBuffs(this.simulationTime);
    }

    processWeakenExpirationEvent(event) {
        event.source.removeExpiredBuffs(this.simulationTime);
    }

    processFuryExpirationEvent(event) {
        event.source.removeExpiredBuffs(this.simulationTime);
        // console.log("Fury Timeout");
    }

    processProvokeExposeExpirationEvent(event) {
        event.source.removeExpiredBuffs(this.simulationTime);
    }

    processEnrageTickEvent(event) {
        if (!this.enemies) return;
        const maxEnrageStack = 10;
        this.enemies.filter((enemy) => enemy.combatDetails.currentHitpoints > 0).forEach((enemy) => {
            let nowStack = Math.min(maxEnrageStack, Math.floor(event.encounterTime / enemy.enrageTime));

            if (nowStack <= 0) {
                return;
            }

            // console.log(enemy.hrid, nowStack, " stack Enrage at ", (event.encounterTime / ONE_SECOND)); // one line per stack per enemy: it filled every search log.txt (tens of MB); off like the other debug prints

            const enrageDamageBuff = {
                    "uniqueHrid": "/buff_uniques/enrage_damage",
                    "typeHrid": "/buff_types/damage",
                    "ratioBoost": nowStack * 0.1,
                    "ratioBoostLevelBonus": 0,
                    "flatBoost": 0,
                    "flatBoostLevelBonus": 0,
                    "startTime": "0001-01-01T00:00:00Z",
                    "duration": ENRAGE_TICK_INTERVAL
            };
            const enrageAccuracyBuff = {
                    "uniqueHrid": "/buff_uniques/enrage_accuracy",
                    "typeHrid": "/buff_types/accuracy",
                    "ratioBoost": nowStack * 0.1,
                    "ratioBoostLevelBonus": 0,
                    "flatBoost": 0,
                    "flatBoostLevelBonus": 0,
                    "startTime": "0001-01-01T00:00:00Z",
                    "duration": ENRAGE_TICK_INTERVAL
            };
            enemy.addBuffs([enrageDamageBuff, enrageAccuracyBuff]);
            // enemy.addBuff(enrageDamageBuff);
            // enemy.addBuff(enrageAccuracyBuff);
            
            this.simResult.maxEnrageStack = Math.max(this.simResult.maxEnrageStack, nowStack);
        });

        let enrageTickEvent = new _events_enrageTickEvent__WEBPACK_IMPORTED_MODULE_18__["default"](this.simulationTime + ENRAGE_TICK_INTERVAL, event.encounterTime + ENRAGE_TICK_INTERVAL);
        this.eventQueue.addEvent(enrageTickEvent);
    }

    checkTriggers() {
        let triggeredSomething;

        do {
            triggeredSomething = false;

            this.players
                .filter((player) => player.combatDetails.currentHitpoints > 0)
                .forEach((player) => {
                    if (this.checkTriggersForUnit(player, this.players, this.enemies)) {
                        triggeredSomething = true;
                    }
                });

            if (this.enemies) {
                this.enemies
                    .filter((enemy) => enemy.combatDetails.currentHitpoints > 0)
                    .forEach((enemy) => {
                        if (this.checkTriggersForUnit(enemy, this.enemies, this.players)) {
                            triggeredSomething = true;
                        }
                    });
            }
        } while (triggeredSomething);
    }

    checkTriggersForUnit(unit, friendlies, enemies) {
        if (unit.combatDetails.currentHitpoints <= 0) {
            throw new Error("Checking triggers for a dead unit");
        }

        let triggeredSomething = false;
        let target = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].getTarget(enemies);

        for (const food of unit.food) {
            if (food && food.shouldTrigger(this.simulationTime, unit, target, friendlies, enemies)) {
                let result = this.tryUseConsumable(unit, food);
                if (result) {
                    triggeredSomething = true;
                }
            }
        }

        for (const drink of unit.drinks) {
            if (drink && drink.shouldTrigger(this.simulationTime, unit, target, friendlies, enemies)) {
                let result = this.tryUseConsumable(unit, drink);
                if (result) {
                    triggeredSomething = true;
                }
            }
        }

        return triggeredSomething;
    }

    tryUseConsumable(source, consumable) {
        // console.log("Consuming:", consumable);

        if (source.combatDetails.currentHitpoints <= 0) {
            return false;
        }

        consumable.lastUsed = this.simulationTime;
        let consumeCooldown = consumable.cooldownDuration;
        if (source.combatDetails.combatStats.drinkConcentration > 0 && consumable.catagoryHrid.includes("drink")) {
            consumeCooldown = consumeCooldown / (1 + source.combatDetails.combatStats.drinkConcentration);
        } else if (source.combatDetails.combatStats.foodHaste > 0 && consumable.catagoryHrid.includes("food")) {
            consumeCooldown = consumeCooldown / (1 + source.combatDetails.combatStats.foodHaste);
        }
        let cooldownReadyEvent = new _events_cooldownReadyEvent__WEBPACK_IMPORTED_MODULE_6__["default"](this.simulationTime + consumeCooldown);
        this.eventQueue.addEvent(cooldownReadyEvent);

        this.simResult.addConsumableUse(source, consumable);

        if (consumable.recoveryDuration == 0) {
            if (consumable.hitpointRestore > 0) {
                let hitpointsAdded = source.addHitpoints(consumable.hitpointRestore);
                this.simResult.addHitpointsGained(source, consumable.hrid, hitpointsAdded);
                // console.log("Added hitpoints:", hitpointsAdded);
            }

            if (consumable.manapointRestore > 0) {
                let manapointsAdded = source.addManapoints(consumable.manapointRestore);
                this.simResult.addManapointsGained(source, consumable.hrid, manapointsAdded);
                // console.log("Added manapoints:", manapointsAdded);

                // when oom check ability trigger
                if (source.isOutOfMana) {
                    let awaitCooldownEvent = new _events_awaitCooldownEvent__WEBPACK_IMPORTED_MODULE_21__["default"](
                        this.simulationTime,
                        source
                    );
                    this.eventQueue.addEvent(awaitCooldownEvent);
                }
            }
        } else {
            let consumableTickEvent = new _events_consumableTickEvent__WEBPACK_IMPORTED_MODULE_5__["default"](
                this.simulationTime + HOT_TICK_INTERVAL,
                source,
                consumable,
                consumable.recoveryDuration / HOT_TICK_INTERVAL,
                1
            );
            this.eventQueue.addEvent(consumableTickEvent);
        }

        for (const buff of consumable.buffs) {
            let currentBuff = (0,_buffScaling__WEBPACK_IMPORTED_MODULE_24__.scaleConsumableBuff)(buff, consumable, source.combatDetails.combatStats.drinkConcentration);
            source.addBuff(currentBuff, this.simulationTime);
            // console.log("Added buff:", currentBuff);
            let checkBuffExpirationEvent = new _events_checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_3__["default"](this.simulationTime + currentBuff.duration, source);
            this.eventQueue.addEvent(checkBuffExpirationEvent);
        }

        return true;
    }

    canUseAbility(source, ability, oomCheck) {
        if (source.combatDetails.currentHitpoints <= 0) {
            return false;
        }

        if (source.combatDetails.currentManapoints < ability.manaCost) {
            if (source.isPlayer && oomCheck) {
                // if (this.simResult.playerRanOutOfMana[source.hrid] == false) {
                //     console.log(source.hrid + " ran out of mana" + ' at wave #' + (this.zone.encountersKilled - 1) + ' at time ' + this.simulationTime / 1000000000 + 's');
                // }
                this.simResult.addRanOutOfManaCount(source, true, this.simulationTime);
            }
            return false;
        }
        if (source.isPlayer && oomCheck) {
            this.simResult.addRanOutOfManaCount(source, false, this.simulationTime);
        }
        return true;
    }

    // Ends a unit's pending charge: a stun, a silence, its death or clearCasts (the caller clears its cast event). The charged ability's cooldown counts
    // from the charge's start (addNextAttackEvent); with the unverified setting INTERRUPTED_CHARGE_SPENDS_COOLDOWN off it is ready again.
    interruptCharge(unit) {
        if (!unit.isCharged) return;
        unit.isCharged = false;
        if (_patchRules__WEBPACK_IMPORTED_MODULE_27__.UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN) return;
        const cast = this.eventQueue.getMatching((event) => event.type == _events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__["default"].type && event.source == unit);
        if (cast) cast.ability.lastUsed = cast.lastUsedBefore;
    }

    // Drops every cast under way: a new fight starts, or the whole party is dead.
    clearCasts() {
        [...this.players, ...(this.enemies ?? [])].forEach((unit) => this.interruptCharge(unit));
        this.eventQueue.clearEventsOfType(_events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__["default"].type);
    }

    tryUseAbility(source, ability) {
        if (ability.isCharged) {
            source.isCharged = false;
        }

        if (!this.canUseAbility(source, ability, true)) {
            // console.log("Falseeeeeee");
            return false;
        }

        // console.log("Casting:", ability);

        source.lastDamageDone = 0; // a buff given per damage dealt counts this cast's hit only: a parried one gives none

        if (source.isPlayer) {
            if (source.abilityManaCosts.has(ability.hrid)) {
                source.abilityManaCosts.set(ability.hrid, source.abilityManaCosts.get(ability.hrid) + ability.manaCost);
            } else {
                source.abilityManaCosts.set(ability.hrid, ability.manaCost);
            }
            source.abilityUses.set(ability.hrid, (source.abilityUses.get(ability.hrid) ?? 0) + 1); // one per cast, beside its mana (the what-if's level clock)
        }

        source.combatDetails.currentManapoints -= ability.manaCost;

        // A charged ability's cooldown already started with its charge (addNextAttackEvent).
        if (!ability.isCharged) ability.lastUsed = this.simulationTime;

        let haste = source.combatDetails.combatStats.abilityHaste;
        let cooldownDuration = ability.cooldownDuration;
        if (haste > 0) {
            cooldownDuration = cooldownDuration * 100 / (100 + haste);
        }

        /*-if (source.isPlayer) {
            let castDuration = ability.castDuration;
            castDuration /= (1 + source.combatDetails.combatStats.castSpeed)
            // console.log((this.simulationTime / 1000000000) + " Used ability " + ability.hrid + " Cast time " + (castDuration / 1e9));
        }*/

        let todoAbilities = [ability];

        let blazeAbility = null;
        if (source.combatDetails.combatStats.blaze > 0 && Math.random() < source.combatDetails.combatStats.blaze) {
            blazeAbility = new _ability__WEBPACK_IMPORTED_MODULE_23__["default"]("blaze");
            todoAbilities.push(blazeAbility);
        }

        if (source.combatDetails.combatStats.bloom > 0 && Math.random() < source.combatDetails.combatStats.bloom) {
            todoAbilities.push(new _ability__WEBPACK_IMPORTED_MODULE_23__["default"]("bloom"));
        }

        const echoPlan = []; // the cast's damage and heal effects, for Echo (processEcho); Bloom never, Blaze by ECHO_REPEATS_BLAZE
        for (const todoAbility of todoAbilities) {
            const echoable = todoAbility === ability || (todoAbility === blazeAbility && _talismans__WEBPACK_IMPORTED_MODULE_25__.UNIQUE_SETTINGS.ECHO_REPEATS_BLAZE);
            for (const abilityEffect of todoAbility.abilityEffects) {
                switch (abilityEffect.effectType) {
                    case "/ability_effect_types/buff":
                        this.processAbilityBuffEffect(source, todoAbility, abilityEffect);
                        break;
                    case "/ability_effect_types/damage": {
                        // Blaze is not raised by Ability Damage and cannot be parried.
                        const effect = todoAbility === blazeAbility
                            ? { ...abilityEffect, ignoreAbilityDamage: true, ignoreParry: true } : abilityEffect;
                        const done = this.processAbilityDamageEffect(source, todoAbility, effect);
                        if (echoable && done) echoPlan.push({ ability: todoAbility, abilityEffect: effect, attack: done.attack, struck: done.struck });
                        break;
                    }
                    case "/ability_effect_types/heal": {
                        const healed = this.processAbilityHealEffect(source, todoAbility, abilityEffect);
                        if (echoable) echoPlan.push({ ability: todoAbility, abilityEffect, healed });
                        break;
                    }
                    case "/ability_effect_types/spend_hp":
                        this.processAbilitySpendHpEffect(source, todoAbility, abilityEffect);
                        break;
                    case "/ability_effect_types/revive":
                        this.processAbilityReviveEffect(source, todoAbility, abilityEffect);
                        break;
                    case "/ability_effect_types/promote":
                        this.eventQueue.clearEventsForUnit(source);
                        source = this.processAbilityPromoteEffect(source, todoAbility, abilityEffect);
                        this.addNextAttackEvent(source);
                        break;
                    default:
                        throw new Error("Unsupported effect type for ability: " + todoAbility.hrid + " effectType: " + abilityEffect.effectType);
                }
            }
        }

        this.processEcho(source, echoPlan);

        if (source.combatDetails.combatStats.ripple > 0 && Math.random() < source.combatDetails.combatStats.ripple) {
            let manapointsAdded = source.addManapoints(10);
            this.simResult.addManapointsGained(source, "ripple", manapointsAdded);
            for (const ability of source.abilities) {
                if (ability && ability.lastUsed) {
                    const remainingCooldown = ability.lastUsed + ability.cooldownDuration - this.simulationTime;
                    if (remainingCooldown > 0) {
                        ability.lastUsed = Math.max(ability.lastUsed - ONE_SECOND * 2, this.simulationTime - ability.cooldownDuration);
                    }
                }
            }
        }

        this.addNextAttackEvent(source);

        // Could die from reflect damage
        if (source.combatDetails.currentHitpoints == 0) {
            this.processDeath(source);
        }

        this.checkEncounterEnd();

        return true;
    }

    processAbilityBuffEffect(source, ability, abilityEffect) {
        if (abilityEffect.targetType == "allAllies") {
            let targets = source.isPlayer ? this.players : this.enemies;
            for (const target of targets.filter((unit) => unit && unit.combatDetails.currentHitpoints > 0)) {
                for (const buff of abilityEffect.buffs) {
                    target.addBuff(byCaster((0,_buffScaling__WEBPACK_IMPORTED_MODULE_24__.scaleAbilityBuff)(buff, ability, source), source), this.simulationTime);
                    let checkBuffExpirationEvent = new _events_checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_3__["default"](this.simulationTime + buff.duration, target);
                    this.eventQueue.addEvent(checkBuffExpirationEvent);
                }
            }
            return;
        }

        if (abilityEffect.targetType != "self") {
            throw new Error("Unsupported target type for buff ability effect: " + ability.hrid);
        }

        for (const buff of abilityEffect.buffs) {
            if (buff.isPerDamageDealt) {
                if (source.lastDamageDone == 0) {
                    continue;
                }
                const currentBuff = structuredClone(buff);
                currentBuff.flatBoost = source.lastDamageDone * currentBuff.flatBoost;
                source.addBuff(byCaster(currentBuff, source), this.simulationTime);
            } else {
                source.addBuff(byCaster(buff, source), this.simulationTime);
            }
            // console.log("Added buff:", abilityEffect.buff);
            let checkBuffExpirationEvent = new _events_checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_3__["default"](this.simulationTime + buff.duration, source);
            this.eventQueue.addEvent(checkBuffExpirationEvent);
        }
    }

    processAbilityDamageEffect(source, ability, abilityEffect) {
        let targets;
        switch (abilityEffect.targetType) {
            case "enemy":
            case "allEnemies":
                targets = source.isPlayer ? this.enemies : this.players;
                break;
            default:
                throw new Error("Unsupported target type for damage ability effect: " + ability.hrid);
        }

        if (!targets) {
            return;
        }

        let avoidTarget = [];
        const attack = {}; // one attack for every target it reaches (Overkill)
        const struck = []; // { target, attackResult } of every target the effect attacked, hit or miss (Echo repeats on them)

        let isSkipParry = !!abilityEffect.ignoreParry; // Blaze (tryUseAbility)

        for (let target of targets.filter((unit) => unit && unit.combatDetails.currentHitpoints > 0)) {
            let parryTarget = undefined;
            if (!isSkipParry) {
                parryTarget = this.checkParry(targets);
                isSkipParry = true; //  parry check only once on first target
            }
            
            if (parryTarget) {
                let tempTarget = source;
                let tempSource = parryTarget;
                this.healOnParry(targets);

                let attackResult = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].processAttack(tempSource, tempTarget, null, null, true);

                this.simResult.addAttack(
                    tempSource,
                    tempTarget,
                    "parry",
                    attackResult.didHit ? attackResult.damageDone : "miss",
                    { overkill: attackResult.damageDone - attackResult.hitDamageDone }
                );

                if (attackResult.lifeStealHeal > 0) {
                    this.simResult.addHitpointsGained(tempSource, "lifesteal", attackResult.lifeStealHeal);
                }

                if (attackResult.manaLeechMana > 0) {
                    this.simResult.addManapointsGained(tempSource, "manaLeech", attackResult.manaLeechMana);
                }

                if (attackResult.thornDamageDone > 0) {
                    this.simResult.addAttack(tempTarget, tempSource, attackResult.thornType, attackResult.thornDamageDone);
                }
                if (tempTarget.combatDetails.combatStats.retaliation > 0) {
                    this.simResult.addAttack(tempTarget, tempSource, "retaliation", attackResult.retaliationDamageDone > 0 ? attackResult.retaliationDamageDone : "miss");
                }

                if (tempTarget.combatDetails.currentHitpoints == 0) {
                    this.processDeath(tempTarget);
                    // console.log(tempTarget.hrid, "died");
                }

                // Could die from reflect damage
                if (tempSource.combatDetails.currentHitpoints == 0 && 
                    (attackResult.thornDamageDone != 0 || attackResult.retaliationDamageDone != 0)
                ) {
                    this.processDeath(tempSource);
                }
            } else {
                targets = targets.filter((unit) => unit && !avoidTarget.includes(unit.hrid) && unit.combatDetails.currentHitpoints > 0);
                if (!source.isPlayer && targets.length > 0 && abilityEffect.targetType == "enemy") {
                    let cumulativeThreat = 0;
                    let cumulativeRanges = [];
                    targets.forEach(player => {
                        let playerThreat = player.combatDetails.combatStats.threat;
                        cumulativeThreat += playerThreat;
                        cumulativeRanges.push({
                            player: player,
                            rangeStart: cumulativeThreat - playerThreat,
                            rangeEnd: cumulativeThreat
                        });
                    });
                    let randomValueHit = Math.random() * cumulativeThreat;
                    target = cumulativeRanges.find(range => randomValueHit >= range.rangeStart && randomValueHit < range.rangeEnd).player;
                    avoidTarget.push(target.hrid);
                }
                if (targets.length <= 0) {
                    break;
                }

                let attackResult = this.processAbilityHit(source, ability, abilityEffect, target, attack);
                struck.push({ target, attackResult });
                // Only the first target may spend Overkill's store (combatUtilities.js).
                attack.firstTargetDone = true;

                if (attackResult.didHit && abilityEffect.pierceChance > Math.random()) {
                    continue;
                }
            }
            
            if (parryTarget)
            {
                break;
            }

            if (abilityEffect.targetType == "enemy") {
                break;
            }
        }
        return { attack, struck };
    }

    // One target of an ability's damage effect: the attack and everything it sets off. The cast's own hit (echo null) and Echo's
    // repeat (echo = { strength, roll }, processEcho) both come here, so the repeat sets off the engine's own per-hit code.
    processAbilityHit(source, ability, abilityEffect, target, attack, echo = null) {
        // The repeat applies the ability's non-damage parts, and its damage over time only as the settings say.
        const parts = !echo || _talismans__WEBPACK_IMPORTED_MODULE_25__.UNIQUE_SETTINGS.ECHO_REPEATS_ABILITY_EFFECTS;
        const dot = !echo || _talismans__WEBPACK_IMPORTED_MODULE_25__.UNIQUE_SETTINGS.ECHO_REPEAT_STARTS_DOT;
        const onHit = !echo; // the repeat sets off no on-hit effect (Curse, Fury, Weaken, Fortify, Expose)
        let attackResult = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].processAttack(source, target, abilityEffect, attack, false, echo);
        if (onHit) this.applyFortify(target);

        if (this.zone?.isDungeon && target.isPlayer && attackResult.didHit && attackResult.damageDone > 0) {
            const log = this.generateCombatLog(source, ability.hrid, target, attackResult);
            this.addToWipeLogs(log);
        }

        // A buff given per damage dealt (isPerDamageDealt, Shield Bash) scales by this hit's damage.
        source.lastDamageDone = attackResult.hitDamageDone;

        if (attackResult.hpDrain > 0) {
            this.simResult.addHitpointsGained(source, ability.hrid, attackResult.hpDrain);
        }

        if (parts && attackResult.didHit && abilityEffect.buffs) {
            for (const buff of abilityEffect.buffs) {
                target.addBuff(byCaster(buff, source), this.simulationTime);
                let checkBuffExpirationEvent = new _events_checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_3__["default"](
                    this.simulationTime + buff.duration,
                    target
                );
                this.eventQueue.addEvent(checkBuffExpirationEvent);
            }
        }

        if (dot && abilityEffect.damageOverTimeRatio > 0 && attackResult.damageDone > 0) {
            let damageOverTimeEvent = new _events_damageOverTimeEvent__WEBPACK_IMPORTED_MODULE_2__["default"](
                this.simulationTime + DOT_TICK_INTERVAL,
                source,
                target,
                attackResult.damageDone * // Overkill's true damage counts
                    abilityEffect.damageOverTimeRatio,
                abilityEffect.damageOverTimeDuration / DOT_TICK_INTERVAL,
                1, abilityEffect.combatStyleHrid
            );
            this.eventQueue.addEvent(damageOverTimeEvent);
        }

        if (parts && attackResult.didHit && abilityEffect.stunChance > 0 && Math.random() < (abilityEffect.stunChance * 100 / (100 + target.combatDetails.combatStats.tenacity))) {
            target.isStunned = true;
            this.interruptCharge(target);
            target.stunExpireTime = this.simulationTime + abilityEffect.stunDuration;
            this.eventQueue.clearMatching((event) => (event.type == _events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type || event.type == _events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__["default"].type || event.type == _events_stunExpirationEvent__WEBPACK_IMPORTED_MODULE_11__["default"].type) && event.source == target);
            let stunExpirationEvent = new _events_stunExpirationEvent__WEBPACK_IMPORTED_MODULE_11__["default"](target.stunExpireTime, target);
            this.eventQueue.addEvent(stunExpirationEvent);
        }

        if (parts && attackResult.didHit && abilityEffect.blindChance > 0 && Math.random() < (abilityEffect.blindChance * 100 / (100 + target.combatDetails.combatStats.tenacity))) {
            target.isBlinded = true;
            target.blindExpireTime = this.simulationTime + abilityEffect.blindDuration;
            this.eventQueue.clearMatching((event) => event.type == _events_blindExpirationEvent__WEBPACK_IMPORTED_MODULE_12__["default"].type && event.source == target)
            if (this.eventQueue.clearMatching((event) => event.type == _events_autoAttackEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type && event.source == target)) {
                // console.log("Blind " + (this.simulationTime / 1000000000));
                this.addNextAttackEvent(target);
            }
            let blindExpirationEvent = new _events_blindExpirationEvent__WEBPACK_IMPORTED_MODULE_12__["default"](target.blindExpireTime, target);
            this.eventQueue.addEvent(blindExpirationEvent);
        }

        if (parts && attackResult.didHit && abilityEffect.silenceChance > 0 && Math.random() < (abilityEffect.silenceChance * 100 / (100 + target.combatDetails.combatStats.tenacity))) {
            target.isSilenced = true;
            this.interruptCharge(target);
            target.silenceExpireTime = this.simulationTime + abilityEffect.silenceDuration;
            this.eventQueue.clearMatching((event) => event.type == _events_silenceExpirationEvent__WEBPACK_IMPORTED_MODULE_13__["default"].type && event.source == target)
            if (this.eventQueue.clearMatching((event) => event.type == _events_abilityCastEndEvent__WEBPACK_IMPORTED_MODULE_20__["default"].type && event.source == target)) {
                // console.log("Silence " + (this.simulationTime / 1000000000));
                this.addNextAttackEvent(target);
            }
            let silenceExpirationEvent = new _events_silenceExpirationEvent__WEBPACK_IMPORTED_MODULE_13__["default"](target.silenceExpireTime, target);
            this.eventQueue.addEvent(silenceExpirationEvent);
        }

        if (onHit && attackResult.didHit && source.combatDetails.combatStats.curse > 0) {
            const curseExpireTime = 15000000000;
            let currentCurseEvent = this.eventQueue.getMatching((event) => event.type == _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__["default"].type && event.source == target);
            let currentCurseAmount = 0;
            if (currentCurseEvent) currentCurseAmount = currentCurseEvent.curseAmount;
            this.eventQueue.clearMatching((event) => event.type == _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__["default"].type && event.source == target);

            let curseExpirationEvent = new _events_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_14__["default"](this.simulationTime + curseExpireTime, currentCurseAmount, target);
            const curseBuff = {
                "uniqueHrid": "/buff_uniques/curse",
                "typeHrid": "/buff_types/damage_taken",
                "ratioBoost": 0,
                "ratioBoostLevelBonus": 0,
                "flatBoost": source.combatDetails.combatStats.curse * curseExpirationEvent.curseAmount,
                "flatBoostLevelBonus": 0,
                "startTime": "0001-01-01T00:00:00Z",
                "duration": curseExpireTime
            };
            target.addBuff(byCaster(curseBuff, source), this.simulationTime);
            this.eventQueue.addEvent(curseExpirationEvent);
        }

        if (onHit && source.combatDetails.combatStats.fury > 0) {
            let currentFuryEvent = this.eventQueue.getMatching((event) => event.type == _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__["default"].type && event.source == source);
            this.eventQueue.clearMatching((event) => event.type == _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__["default"].type && event.source == source);

            const furyExpireTime = 15000000000;
            const maxFuryStack = 5;

            let furyAmount = 0;
            if (currentFuryEvent) furyAmount = currentFuryEvent.furyAmount;

            if (attackResult.didHit) {
                furyAmount = Math.min(furyAmount + 1, maxFuryStack);
            } else {
                furyAmount = furyAmount / 2;
            }

            const furyAccuracyBuf = {
                "uniqueHrid": "/buff_uniques/fury_accuracy",
                "typeHrid": "/buff_types/accuracy",
                "ratioBoost": furyAmount * source.combatDetails.combatStats.fury,
                "ratioBoostLevelBonus": 0,
                "flatBoost": 0,
                "flatBoostLevelBonus": 0,
                "startTime": "0001-01-01T00:00:00Z",
                "duration": furyExpireTime
            };
            const furyDamageBuf = {
                "uniqueHrid": "/buff_uniques/fury_damage",
                "typeHrid": "/buff_types/damage",
                "ratioBoost": furyAmount * source.combatDetails.combatStats.fury,
                "ratioBoostLevelBonus": 0,
                "flatBoost": 0,
                "flatBoostLevelBonus": 0,
                "startTime": "0001-01-01T00:00:00Z",
                "duration": furyExpireTime
            };

            if (furyAmount > 0) {
                let furyExpirationEvent = new _events_furyExpirationEvent__WEBPACK_IMPORTED_MODULE_16__["default"](this.simulationTime + furyExpireTime, furyAmount, source);
                this.eventQueue.addEvent(furyExpirationEvent);

                source.addBuffs([furyAccuracyBuf, furyDamageBuf], this.simulationTime);
                // source.addBuff(furyAccuracyBuf, this.simulationTime);
                // source.addBuff(furyDamageBuf, this.simulationTime);
            }
            else {
                source.removeBuffs([furyAccuracyBuf, furyDamageBuf]);
                // source.removeBuff(furyAccuracyBuf);
                // source.removeBuff(furyDamageBuf);
            }
        }

        if (onHit && target.combatDetails.combatStats.weaken > 0) {
            const weakenExpireTime = 15000000000;
            source.weakenExpireTime = this.simulationTime + weakenExpireTime;
            let currentWeakenEvent = this.eventQueue.getMatching((event) => event.type == _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__["default"].type && event.source == source);
            let weakenAmount = 0;
            if (currentWeakenEvent)
                weakenAmount = currentWeakenEvent.weakenAmount;
            this.eventQueue.clearMatching((event) => event.type == _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__["default"].type && event.source == source);
            let weakenExpirationEvent = new _events_weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_15__["default"](this.simulationTime + weakenExpireTime, weakenAmount, source);
            const weakenBuff = {
                "uniqueHrid": "/buff_uniques/weaken",
                "typeHrid": "/buff_types/damage",
                "ratioBoost": -1 * target.combatDetails.combatStats.weaken * weakenExpirationEvent.weakenAmount,
                "ratioBoostLevelBonus": 0,
                "flatBoost": 0,
                "flatBoostLevelBonus": 0,
                "startTime": "0001-01-01T00:00:00Z",
                "duration": weakenExpireTime
            };
            source.addBuff(byCaster(weakenBuff, target), this.simulationTime);
            this.eventQueue.addEvent(weakenExpirationEvent);
        }

        if (onHit) this.applyProvokeExpose(source, target);

        this.simResult.addAttack(
            source,
            target,
            ability.hrid,
            attackResult.didHit ? attackResult.damageDone : "miss",
            { echo: !!echo, overkill: attackResult.damageDone - attackResult.hitDamageDone }
        );

        if (attackResult.thornDamageDone > 0) {
            this.simResult.addAttack(target, source, attackResult.thornType, attackResult.thornDamageDone);
        }
        if (this.zone?.isDungeon && attackResult.thornDamageDone > 0 && source.isPlayer) {
            const log = this.buildCombatLog(target, attackResult.thornType, source, attackResult.thornDamageDone);
            this.addToWipeLogs(log);
        }

        if (target.combatDetails.combatStats.retaliation > 0) {
            this.simResult.addAttack(target, source, "retaliation", attackResult.retaliationDamageDone > 0 ? attackResult.retaliationDamageDone : "miss");
        }
        if (this.zone?.isDungeon && attackResult.retaliationDamageDone > 0 && source.isPlayer) {
            const log = this.buildCombatLog(target, "retaliation", source, attackResult.retaliationDamageDone);
            this.addToWipeLogs(log);
        }

        if (target.combatDetails.currentHitpoints == 0) {
            this.processDeath(target);
            // console.log(target.hrid, "died");
        }
        return attackResult;
    }

    // Provoke's Expose: an attack on a target that carries it, auto attack or ability, hit or miss, costs the attacker a share of its armor
    // and resistances (the data's ratio is a percent).
    applyProvokeExpose(source, target) {
        const provokeExposeBuffBoost = target.getBuffBoost("/buff_types/expose");
        if (!(provokeExposeBuffBoost.ratioBoost > 0)) return;
        const share = provokeExposeBuffBoost.ratioBoost / 100;
        const provokeExposeRatio = Math.min(.5, target.combatDetails.totalOverallResistance * share);
        if (!(provokeExposeRatio > 0)) return;
        this.processProvokeExposeEffect(source, provokeExposeRatio);
    }

    // Provoke's Expose: the attacker loses provokeExposeRatioBoost of its armor and three resistances for 6 s, renewed by each hit.
    processProvokeExposeEffect(source, provokeExposeRatioBoost) {
        const provokeExposeExpireTime = 6 * ONE_SECOND;

        this.eventQueue.clearMatching((event) => event.type == _events_provokeExposeExpirationEvent__WEBPACK_IMPORTED_MODULE_17__["default"].type && event.source == source);
        let provokeExposeExpirationEvent = new _events_provokeExposeExpirationEvent__WEBPACK_IMPORTED_MODULE_17__["default"](this.simulationTime + provokeExposeExpireTime, source);

        const provokeExposeBuffTypes = [
            "/buff_types/armor",
            "/buff_types/fire_resistance",
            "/buff_types/nature_resistance",
            "/buff_types/water_resistance",
        ];

        source.addBuffs(
            provokeExposeBuffTypes.map((typeHrid) => ({
                "uniqueHrid": "/buff_uniques/provoke_expose" + typeHrid.replace("/buff_types/", "_"),
                "typeHrid": typeHrid,
                "ratioBoost": -1 * provokeExposeRatioBoost,
                "ratioBoostLevelBonus": 0,
                "flatBoost": 0,
                "flatBoostLevelBonus": 0,
                "startTime": "0001-01-01T00:00:00Z",
                "duration": provokeExposeExpireTime
            })),
            this.simulationTime
        );

        this.eventQueue.addEvent(provokeExposeExpirationEvent);
    }

    // Returns the units it healed (Echo repeats on them). strength: a factor on the heal roll (Echo's repeat); onlyTargets: heal
    // these, still alive, instead of choosing (Echo's repeat with ECHO_HEAL_SAME_TARGETS).
    processAbilityHealEffect(source, ability, abilityEffect, strength = 1, onlyTargets = null) {
        const healOne = (target) => {
            let amountHealed = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].processHeal(source, abilityEffect, target, strength);

            this.simResult.addHitpointsGained(target, ability.hrid, amountHealed);
            return target;
        };

        if (onlyTargets) {
            return onlyTargets.filter((unit) => unit && unit.combatDetails.currentHitpoints > 0).map(healOne);
        }

        if (abilityEffect.targetType == "allAllies") {
            let targets = source.isPlayer ? this.players : this.enemies;
            return targets.filter((unit) => unit && unit.combatDetails.currentHitpoints > 0).map(healOne);
        }

        if (abilityEffect.targetType == "lowestHpAlly") {
            let targets = source.isPlayer ? this.players : this.enemies;
            const healTarget = this.lowestHpUnit(targets);
            return healTarget ? [healOne(healTarget)] : [];
        }

        if (abilityEffect.targetType != "self") {
            throw new Error("Unsupported target type for heal ability effect: " + ability.hrid);
        }

        return [healOne(source)];
    }

    // Echo (talisman, from a test-server recording): one roll per ability cast, made only when the cast struck or healed a target
    // that is still alive (no random call for a unit without the line). On a success the cast's damage and heal effects come once
    // more at ECHO_STRENGTH, on the targets the cast struck (each with its own hit, crit and damage roll, through processAbilityHit)
    // or healed. Not a cast: no mana, no cooldown, not through tryUseAbility, no Blaze, Bloom or Ripple roll.
    // plan: [{ ability, abilityEffect, attack, struck }] for a damage effect, [{ ability, abilityEffect, healed }] for a heal effect.
    processEcho(source, plan) {
        if (!plan.length || !(0,_talismans__WEBPACK_IMPORTED_MODULE_25__.uniqueValue)(source, 'echo')) return;
        const S = _talismans__WEBPACK_IMPORTED_MODULE_25__.UNIQUE_SETTINGS;
        const live = (unit) => !!unit && unit.combatDetails.currentHitpoints > 0;
        for (let round = 0; round < 100 && (round === 0 || S.ECHO_CAN_REPEAT_ITSELF); round++) {
            if (!live(source)) return;
            const steps = plan.map((p) => p.healed
                ? { ...p, targets: S.ECHO_HEAL_SAME_TARGETS ? p.healed.filter(live) : null }
                : { ...p, struck: p.struck.filter((s) => live(s.target) && (S.ECHO_ON_MISSED_TARGETS || s.attackResult.didHit)) })
                .filter((p) => (p.healed ? p.targets === null || p.targets.length > 0 : p.struck.length > 0));
            if (!steps.length || !(0,_talismans__WEBPACK_IMPORTED_MODULE_25__.echoProcs)(source)) return;
            plan = steps.map((p) => {
                if (p.healed) return { ...p, healed: this.processAbilityHealEffect(source, p.ability, p.abilityEffect, S.ECHO_STRENGTH, p.targets) };
                const struck = [];
                for (const { target, attackResult } of p.struck) {
                    if (!live(target)) continue;
                    const echo = { strength: S.ECHO_STRENGTH, roll: S.ECHO_OWN_DAMAGE_ROLL ? null : attackResult };
                    struck.push({ target, attackResult: this.processAbilityHit(source, p.ability, p.abilityEffect, target, p.attack, echo) });
                }
                return { ...p, struck };
            });
        }
    }

    processAbilityReviveEffect(source, ability, abilityEffect) {
        if (abilityEffect.targetType != "deadAlly") {
            throw new Error("Unsupported target type for revive ability effect: " + ability.hrid);
        }

        let targets = source.isPlayer ? this.players : this.enemies;
        let reviveTarget = targets.find((unit) => unit && unit.combatDetails.currentHitpoints <= 0);

        if (reviveTarget) {
            this.eventQueue.clearMatching((event) => event.type == _events_playerRespawnEvent__WEBPACK_IMPORTED_MODULE_9__["default"].type && event.hrid == reviveTarget.hrid);

            this.bringBack(reviveTarget);
            let amountHealed = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].processRevive(source, abilityEffect, reviveTarget);

            this.simResult.addHitpointsGained(reviveTarget, ability.hrid, amountHealed);

            this.addNextAttackEvent(reviveTarget);

            if (!source.isPlayer) {
                this.simResult.updateTimeSpentAlive(reviveTarget.hrid, true, this.simulationTime);
            }

            // console.log(source.hrid + " revived " + reviveTarget.hrid + " with " + amountHealed + " HP." + ' at wave #' + (this.zone.encountersKilled - 1) + ' at time ' + this.simulationTime / 1000000000 + 's');
        }
        return;
    }

    processAbilityPromoteEffect(source, ability, abilityEffect) {
        const promotionHrids = ["/monsters/enchanted_rook", "/monsters/enchanted_knight", "/monsters/enchanted_bishop"];
        let randomPromotionIndex = Math.floor(Math.random() * promotionHrids.length);
        // The new piece keeps the old one's room level, HP and MP shares and place in the enemy list.
        const promoted = new _monster__WEBPACK_IMPORTED_MODULE_22__["default"](promotionHrids[randomPromotionIndex], source.difficultyTier, source.roomLevel);
        const hitpointsShare = source.combatDetails.currentHitpoints / source.combatDetails.maxHitpoints;
        const manapointsShare = source.combatDetails.maxManapoints > 0 ? source.combatDetails.currentManapoints / source.combatDetails.maxManapoints : 0;
        promoted.reset(this.simulationTime);
        promoted.combatDetails.currentHitpoints = Math.max(1, Math.floor(promoted.combatDetails.maxHitpoints * hitpointsShare));
        promoted.combatDetails.currentManapoints = Math.floor(promoted.combatDetails.maxManapoints * manapointsShare);
        const index = this.enemies ? this.enemies.indexOf(source) : -1;
        if (index >= 0) this.enemies[index] = promoted;
        this.simResult.updateTimeSpentAlive(source.hrid, false, this.simulationTime);
        this.simResult.updateTimeSpentAlive(promoted.hrid, true, this.simulationTime);
        return promoted;
    }

    processAbilitySpendHpEffect(source, ability, abilityEffect) {
        if (abilityEffect.targetType != "self") {
            throw new Error("Unsupported target type for spend hp ability effect: " + ability.hrid);
        }

        let hpSpent = _combatUtilities__WEBPACK_IMPORTED_MODULE_0__["default"].processSpendHp(source, abilityEffect);

        this.simResult.addHitpointsSpent(source, ability.hrid, hpSpent);
    }
}

// A cast's duration: cast speed shortens it, a charge (Dragonbreath) too, as recorded live fights show (docs/codebase/engine.md).
function castDurationOf(ability, source) {
    return ability.castDuration / (1 + source.combatDetails.combatStats.castSpeed);
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (CombatSimulator);


/***/ }),

/***/ "./src/combatsimulator/combatUtilities.js":
/*!************************************************!*\
  !*** ./src/combatsimulator/combatUtilities.js ***!
  \************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _talismans__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./talismans */ "./src/combatsimulator/talismans.js");


// Mayhem and Pierce against the last enemy (one enemy is the last), the game client's figures: a weapon with Mayhem
// deals 5 % more damage, its own multiplier after Auto Attack Damage (the patch notes do not say), one with Pierce gains 10 % armor penetration.
const MAYHEM_LAST_ENEMY_DAMAGE = 0.05;
const PIERCE_LAST_ENEMY_ARMOR_PENETRATION = 0.1;

// Smite (talisman, upstream's formula): owner's damage on foe x(1 + smite x min(1, foe's max HP / 10,000)),
// any foe, on hits, thorns and retaliation alike.
const smiteByMaxHp = (owner, foe) => 1 + (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.uniqueValue)(owner, 'smite') * Math.min(1, foe.combatDetails.maxHitpoints / 10000);
// Task Damage applies only against a task monster (its data's isTaskMonster; nothing sets it yet, so it never applies).
const taskDamageApplies = (foe) => !!foe.isTaskMonster;

class CombatUtilities {
    static getTarget(enemies) {
        if (!enemies) {
            return null;
        }
        let target = enemies.find((enemy) => enemy.combatDetails.currentHitpoints > 0);

        return target ?? null;
    }

    static randomInt(min, max) {
        if (max < min) {
            let temp = min;
            min = max;
            max = temp;
        }

        let minCeil = Math.ceil(min);
        let maxFloor = Math.floor(max);

        if (Math.floor(min) == maxFloor) {
            return Math.floor((min + max) / 2 + Math.random());
        }

        let minTail = -1 * (min - minCeil);
        let maxTail = max - maxFloor;

        let balancedWeight = 2 * minTail + (maxFloor - minCeil);
        let balancedAverage = (maxFloor + minCeil) / 2;
        let average = (max + min) / 2;
        let extraTailWeight = (balancedWeight * (average - balancedAverage)) / (maxFloor + 1 - average);
        let extraTailChance = Math.abs(extraTailWeight / (extraTailWeight + balancedWeight));

        if (Math.random() < extraTailChance) {
            if (maxTail > minTail) {
                return Math.floor(maxFloor + 1);
            } else {
                return Math.floor(minCeil - 1);
            }
        }

        if (maxTail > minTail) {
            return Math.floor(min + Math.random() * (maxFloor + minTail - min + 1));
        } else {
            return Math.floor(minCeil - maxTail + Math.random() * (max - (minCeil - maxTail) + 1));
        }
    }

    // attack: an object shared by every target of one attack (Overkill: the same attack's later targets do not spend its own store);
    // null = this call is an attack of its own. isParry: the call is a parry's counterattack.
    // echo: Echo's repeat of an ability hit (talisman), { strength, roll }: the damage roll times strength; roll = an earlier
    // attackResult whose damage roll and crit it takes instead of rolling its own (ECHO_OWN_DAMAGE_ROLL off), null = its own.
    static processAttack(source, target, abilityEffect = null, attack = null, isParry = false, echo = null) {
        let combatStyle = abilityEffect
            ? abilityEffect.combatStyleHrid
            : source.combatDetails.combatStats.combatStyleHrid;
        let damageType = abilityEffect ? abilityEffect.damageType : source.combatDetails.combatStats.damageType;

        let sourceAccuracyRating = 1;
        let sourceAutoAttackMaxDamage = 1;
        let targetEvasionRating = 1;

        switch (combatStyle) {
            case "/combat_styles/stab":
                sourceAccuracyRating = source.combatDetails.stabAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.stabMaxDamage;
                targetEvasionRating = target.combatDetails.stabEvasionRating;
                break;
            case "/combat_styles/slash":
                sourceAccuracyRating = source.combatDetails.slashAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.slashMaxDamage;
                targetEvasionRating = target.combatDetails.slashEvasionRating;
                break;
            case "/combat_styles/smash":
                sourceAccuracyRating = source.combatDetails.smashAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.smashMaxDamage;
                targetEvasionRating = target.combatDetails.smashEvasionRating;
                break;
            case "/combat_styles/ranged":
                sourceAccuracyRating = source.combatDetails.rangedAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.rangedMaxDamage;
                targetEvasionRating = target.combatDetails.rangedEvasionRating;
                break;
            case "/combat_styles/magic":
                sourceAccuracyRating = source.combatDetails.magicAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.magicMaxDamage;
                targetEvasionRating = target.combatDetails.magicEvasionRating;
                break;
            case "/combat_styles/dragonbreath":
                sourceAccuracyRating = 10 + source.combatDetails.attackLevel;
                sourceAutoAttackMaxDamage = 10 + source.combatDetails.attackLevel;
                targetEvasionRating = 10 + target.combatDetails.defenseLevel;
                break;
            default:
                throw new Error("Unknown combat style: " + combatStyle);
        }

        let sourceDamageMultiplier = 1;
        let targetDamageMultiplier = 1;
        let sourceResistance = 0;
        let sourcePenetration = 0;
        let targetResistance = 0;
        let targetThornPower = 0;
        let targetPenetration = 0;
        let thornType;

        switch (damageType) {
            case "/damage_types/physical":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.physicalAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.physicalAmplify;
                sourceResistance = source.combatDetails.totalArmor;
                sourcePenetration = source.combatDetails.combatStats.armorPenetration;
                targetResistance = target.combatDetails.totalArmor;
                targetThornPower = target.combatDetails.combatStats.physicalThorns;
                targetPenetration = target.combatDetails.combatStats.armorPenetration;
                thornType = "physicalThorns";
                break;
            case "/damage_types/water":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.waterAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.waterAmplify;
                sourceResistance = source.combatDetails.totalWaterResistance;
                sourcePenetration = source.combatDetails.combatStats.waterPenetration;
                targetResistance = target.combatDetails.totalWaterResistance;
                targetThornPower = target.combatDetails.combatStats.elementalThorns;
                targetPenetration = target.combatDetails.combatStats.waterPenetration;
                thornType = "elementalThorns";
                break;
            case "/damage_types/nature":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.natureAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.natureAmplify;
                sourceResistance = source.combatDetails.totalNatureResistance;
                sourcePenetration = source.combatDetails.combatStats.naturePenetration;
                targetResistance = target.combatDetails.totalNatureResistance;
                targetThornPower = target.combatDetails.combatStats.elementalThorns;
                targetPenetration = target.combatDetails.combatStats.naturePenetration;
                thornType = "elementalThorns";
                break;
            case "/damage_types/fire":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.fireAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.fireAmplify;
                sourceResistance = source.combatDetails.totalFireResistance;
                sourcePenetration = source.combatDetails.combatStats.firePenetration;
                targetResistance = target.combatDetails.totalFireResistance;
                targetThornPower = target.combatDetails.combatStats.elementalThorns;
                targetPenetration = target.combatDetails.combatStats.firePenetration;
                thornType = "elementalThorns";
                break;
            case "/damage_types/dragonbreath":
                sourceDamageMultiplier = 1;
                sourceResistance = source.combatDetails.totalOverallResistance;
                sourcePenetration = 0;
                targetResistance = target.combatDetails.totalOverallResistance;
                let overallResistanceBuffBoost = target.getBuffBoost("/buff_types/dragonbreath_resistance");
                targetResistance += overallResistanceBuffBoost.flatBoost;
                targetThornPower = 0; 
                targetPenetration = 0;
                thornType = "";
                break;
            default:
                throw new Error("Unknown damage type: " + damageType);
        }

        let hitChance = 1;
        let critChance = 0;
        let isCrit = false;
        let bonusCritChance = source.combatDetails.combatStats.criticalRate;
        let bonusCritDamage = source.combatDetails.combatStats.criticalDamage;

        if (abilityEffect) {
            sourceAccuracyRating *= (1 + abilityEffect.bonusAccuracyRatio);
        }

        if (combatStyle != "/combat_styles/dragonbreath" && source.isWeakened) {
            sourceAccuracyRating = sourceAccuracyRating - (source.weakenPercentage * sourceAccuracyRating);
        }

        hitChance =
            Math.pow(sourceAccuracyRating, 1.4) /
            (Math.pow(sourceAccuracyRating, 1.4) + Math.pow(targetEvasionRating, 1.4));

        if (combatStyle == "/combat_styles/ranged") {
            critChance = 0.3 * hitChance;
        }

        critChance = critChance + bonusCritChance;

        // Echo's repeat: its strength on the ratios, before its own roll, so the "+1" of the minimum stays whole; a repeat that reuses the
        // cast's roll (ECHO_OWN_DAMAGE_ROLL off) takes it on that roll, below.
        const echoOnRatios = !!echo && !echo.roll;
        const ratioShare = echoOnRatios ? echo.strength : 1;
        let baseDamageFlat = (abilityEffect ? abilityEffect.damageFlat : 0) * ratioShare;
        let baseDamageRatio = (abilityEffect ? abilityEffect.damageRatio : 1) * ratioShare;

        let armorDamageRatioFlat = abilityEffect ? abilityEffect.armorDamageRatio * ratioShare * source.combatDetails.totalArmor : 0;
        // A share of the source's Overall Resistance as damage (Shield Bash in the patch data; 0 for an ability without it).
        let overallResistanceDamageRatioFlat = abilityEffect?.overallResistanceDamageRatio ? abilityEffect.overallResistanceDamageRatio * ratioShare * source.combatDetails.totalOverallResistance : 0;

        let sourceMinDamage = sourceDamageMultiplier * (1 + baseDamageFlat + armorDamageRatioFlat + overallResistanceDamageRatioFlat);
        let sourceMaxDamage = sourceDamageMultiplier * (baseDamageRatio * sourceAutoAttackMaxDamage + baseDamageFlat + armorDamageRatioFlat + overallResistanceDamageRatioFlat);
        // Consistency (talisman): an auto attack's minimum is at least a share of its maximum (talismans.js consistencyMinDamage).
        sourceMinDamage = (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.consistencyMinDamage)(source, sourceMinDamage, sourceMaxDamage, !!abilityEffect);

        // Dragonbreath (patch data): the minimum roll is half the maximum.
        if (combatStyle == "/combat_styles/dragonbreath") {
            sourceMinDamage = sourceMaxDamage * 0.5;
        }

        if (echo?.roll) {
            isCrit = echo.roll.isCrit;
        } else if (Math.random() < critChance) {
            sourceMaxDamage = sourceMaxDamage * (1 + bonusCritDamage);
            sourceMinDamage = sourceMaxDamage;
            isCrit = true;
        }
        // Shatter (talisman, from the in-game text): a crit's penetration for this hit only.
        sourcePenetration = (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.shatterPenetration)(source, sourcePenetration, isCrit, !!abilityEffect);
        // An auto attack against the last enemy (combatSimulator.js processAutoAttackEvent marks attack.lastEnemy).
        const onLastEnemy = !abilityEffect && !!attack?.lastEnemy;
        if (onLastEnemy && damageType == "/damage_types/physical" && source.combatDetails.combatStats.pierce > 0) sourcePenetration += PIERCE_LAST_ENEMY_ARMOR_PENETRATION;

        let damageRoll = echo?.roll ? echo.roll.damageRollRaw : CombatUtilities.randomInt(sourceMinDamage, sourceMaxDamage);
        const damageRollRaw = damageRoll;
        if (taskDamageApplies(target)) damageRoll *= (1 + source.combatDetails.combatStats.taskDamage);
        damageRoll *= (1 + target.combatDetails.combatStats.damageTaken);
        if ((0,_talismans__WEBPACK_IMPORTED_MODULE_0__.uniqueValue)(source, 'smite') > 0) damageRoll *= smiteByMaxHp(source, target);
        if (!abilityEffect) {
            damageRoll += damageRoll * source.combatDetails.combatStats.autoAttackDamage;
            if (onLastEnemy && source.combatDetails.combatStats.mayhem > 0) damageRoll *= (1 + MAYHEM_LAST_ENEMY_DAMAGE);
        } else if (!abilityEffect.ignoreAbilityDamage) { // Blaze (combatSimulator.js tryUseAbility)
            damageRoll *= (1 + source.combatDetails.combatStats.abilityDamage);
        }
        // Echo (talisman): a reused roll at the repeat's strength (half), before armor; its own roll has it on the ratios (above).
        if (echo && !echoOnRatios) damageRoll *= echo.strength;

        // Finisher: more damage to a target at or below half its maximum HP, as upstream reads it.
        if (source.combatDetails.combatStats.finisher > 0 && target.combatDetails.currentHitpoints <= target.combatDetails.maxHitpoints * 0.5) {
            damageRoll *= (1 + source.combatDetails.combatStats.finisher);
        }

        let damageDone = 0;
        let hitDamageDone = 0; // damageDone without Overkill's true damage: what HP drain and mana leech take (life steal and damage over time take damageDone)
        let thornDamageDone = 0;

        let didHit = false;
        if (Math.random() < hitChance) {
            didHit = true;
            let penetratedTargetResistance = targetResistance;

            if (sourcePenetration > 0 && targetResistance > 0) {
                penetratedTargetResistance = targetResistance / (1 + sourcePenetration);
            }

            let targetDamageTakenRatio = 100 / (100 + penetratedTargetResistance);
            if (penetratedTargetResistance < 0) {
                targetDamageTakenRatio = (100 - penetratedTargetResistance) / 100;
            }

            let mitigatedDamage = Math.ceil(targetDamageTakenRatio * damageRoll);
            const hpBefore = target.combatDetails.currentHitpoints;
            hitDamageDone = Math.min(mitigatedDamage, hpBefore);
            damageDone = hitDamageDone;
            // Overkill (talisman, from the in-game text): a direct attack's first landed hit adds the stored true damage; a kill fills the store.
            const direct = !isParry || _talismans__WEBPACK_IMPORTED_MODULE_0__.UNIQUE_SETTINGS.OVERKILL_PARRY_IS_DIRECT;
            // Echo's repeat never spends the store, nor an ability's targets after its first (combatSimulator.js marks attack.firstTargetDone).
            const spends = direct && !echo && !attack?.firstTargetDone;
            const trueDamage = spends ? (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.overkillSpend)(source, attack) : 0;
            if (trueDamage > 0) damageDone += Math.min(trueDamage, hpBefore - hitDamageDone);
            target.combatDetails.currentHitpoints -= damageDone;
            if (direct && hpBefore > 0 && target.combatDetails.currentHitpoints <= 0 && (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.uniqueValue)(source, 'overkill')
                && (abilityEffect?.targetType !== 'allEnemies' || _talismans__WEBPACK_IMPORTED_MODULE_0__.UNIQUE_SETTINGS.OVERKILL_AREA_KILLS)) {
                const dealt = _talismans__WEBPACK_IMPORTED_MODULE_0__.UNIQUE_SETTINGS.OVERKILL_EXCESS_AFTER_MITIGATION ? mitigatedDamage : damageRoll;
                (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.overkillStore)(source, dealt + trueDamage - hpBefore, attack);
            }
        }

        // Thorns and retaliation crit with their owner's critical rate and damage (a crit rolls the maximum) and take the owner's Amplify
        // (the hit's element for thorns, physical for retaliation) and Shatter on a crit.
        let targetCritChance = target.combatDetails.combatStats.criticalRate; // upstream: "TODO ranged or not?"
        let targetCritDamage = target.combatDetails.combatStats.criticalDamage;

        if (targetThornPower > 0.0 && targetResistance > -99.0) {
            const thornsIsCrit = targetCritChance > Math.random();

            let penetratedSourceResistance = sourceResistance;
            if (sourceResistance > 0) {
                penetratedSourceResistance = sourceResistance / (1 + (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.shatterPenetration)(target, targetPenetration, thornsIsCrit, false));
            }

            let sourceDamageTakenRatio = 100.0 / (100 + penetratedSourceResistance);
            if (penetratedSourceResistance < 0) {
                sourceDamageTakenRatio = (100 - penetratedSourceResistance) / 100;
            }

            let targetTaskDamageMultiplier = taskDamageApplies(source) ? 1.0 + target.combatDetails.combatStats.taskDamage : 1.0;
            let sourceDamageTakenMultiplier = 1.0 + source.combatDetails.combatStats.damageTaken;
            let targetDamageDoneMultiplier = targetTaskDamageMultiplier * sourceDamageTakenMultiplier * targetDamageMultiplier
                * smiteByMaxHp(target, source);

            let thornsMinDamage = 1;
            let thornsMaxDamage = targetDamageDoneMultiplier
                * target.combatDetails.defensiveMaxDamage
                * (1.0 + targetResistance / 100.0)
                * targetThornPower;

            if (thornsIsCrit) {
                thornsMaxDamage *= (1 + targetCritDamage);
                thornsMinDamage = thornsMaxDamage;
            }

            let thornsDamageRoll = CombatUtilities.randomInt(thornsMinDamage, thornsMaxDamage);

            let mitigatedThornsDamage = Math.ceil(sourceDamageTakenRatio * thornsDamageRoll);

            const thornsHpBefore = source.combatDetails.currentHitpoints;
            thornDamageDone = Math.min(mitigatedThornsDamage, source.combatDetails.currentHitpoints);
            source.combatDetails.currentHitpoints -= thornDamageDone;
            if (_talismans__WEBPACK_IMPORTED_MODULE_0__.UNIQUE_SETTINGS.OVERKILL_REFLECT_KILLS && thornsHpBefore > 0 && source.combatDetails.currentHitpoints <= 0) {
                (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.overkillStore)(target, (_talismans__WEBPACK_IMPORTED_MODULE_0__.UNIQUE_SETTINGS.OVERKILL_EXCESS_AFTER_MITIGATION ? mitigatedThornsDamage : thornsDamageRoll) - thornsHpBefore, null);
            }
        }

        let retaliationDamageDone = 0;
        if (target.combatDetails.combatStats.retaliation > 0) {
            let retaliationHitChance =
                Math.pow(target.combatDetails.smashAccuracyRating, 1.4) /
                (Math.pow(target.combatDetails.smashAccuracyRating, 1.4) + Math.pow(source.combatDetails.smashEvasionRating, 1.4));

            if (retaliationHitChance > Math.random()) {
                const retaliationIsCrit = targetCritChance > Math.random();

                let sourceEffectiveArmor = source.combatDetails.totalArmor;
                if (sourceEffectiveArmor > 0) {
                    sourceEffectiveArmor = sourceEffectiveArmor / (1.0 + (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.shatterPenetration)(target, target.combatDetails.combatStats.armorPenetration, retaliationIsCrit, false));
                }

                let sourceDamageTakenRatio = 100.0 / (100.0 + sourceEffectiveArmor);
                if (sourceEffectiveArmor < 0) {
                    sourceDamageTakenRatio = (100.0 - sourceEffectiveArmor) / 100.0;
                }

                let targetTaskDamageMultiplier = taskDamageApplies(source) ? 1.0 + target.combatDetails.combatStats.taskDamage : 1.0;
                let sourceDamageTakenMultiplier = 1.0 + source.combatDetails.combatStats.damageTaken;
                let targetPhysicalAmplify = 1.0 + target.combatDetails.combatStats.physicalAmplify;
                let retaliationDamageMultiplier = targetTaskDamageMultiplier * sourceDamageTakenMultiplier * targetPhysicalAmplify
                    * smiteByMaxHp(target, source);

                let premitigatedDamage = damageRoll;
                premitigatedDamage = Math.min(premitigatedDamage, target.combatDetails.defensiveMaxDamage * 5);

                let retaliationMinDamage = retaliationDamageMultiplier * target.combatDetails.combatStats.retaliation * premitigatedDamage;
                let retaliationMaxDamage = retaliationDamageMultiplier * target.combatDetails.combatStats.retaliation * (target.combatDetails.defensiveMaxDamage + premitigatedDamage);

                if (retaliationIsCrit) {
                    retaliationMaxDamage *= (1 + targetCritDamage);
                    retaliationMinDamage = retaliationMaxDamage;
                }

                let retaliationDamageRoll = CombatUtilities.randomInt(retaliationMinDamage, retaliationMaxDamage);
                let mitigatedRetaliationDamage = Math.ceil(sourceDamageTakenRatio * retaliationDamageRoll);
                const retaliationHpBefore = source.combatDetails.currentHitpoints;
                retaliationDamageDone = Math.min(mitigatedRetaliationDamage, source.combatDetails.currentHitpoints);
                source.combatDetails.currentHitpoints -= retaliationDamageDone;
                if (_talismans__WEBPACK_IMPORTED_MODULE_0__.UNIQUE_SETTINGS.OVERKILL_REFLECT_KILLS && retaliationHpBefore > 0 && source.combatDetails.currentHitpoints <= 0) {
                    (0,_talismans__WEBPACK_IMPORTED_MODULE_0__.overkillStore)(target, (_talismans__WEBPACK_IMPORTED_MODULE_0__.UNIQUE_SETTINGS.OVERKILL_EXCESS_AFTER_MITIGATION ? mitigatedRetaliationDamage : retaliationDamageRoll) - retaliationHpBefore, null);
                }
            }
        }

        let lifeStealHeal = 0;
        if (!abilityEffect && didHit && source.combatDetails.combatStats.lifeSteal > 0) {
            // Overkill's true damage counts too.
            lifeStealHeal = source.addHitpoints(Math.floor(source.combatDetails.combatStats.lifeSteal * damageDone));
        }

        let hpDrain = 0;
        if (abilityEffect && didHit && abilityEffect.hpDrainRatio > 0) {
            let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
            hpDrain = source.addHitpoints(Math.floor(abilityEffect.hpDrainRatio * hitDamageDone * healingAmplify));
        }

        let manaLeechMana = 0;
        if (!abilityEffect && didHit && source.combatDetails.combatStats.manaLeech > 0) {
            manaLeechMana = source.addManapoints(Math.floor(source.combatDetails.combatStats.manaLeech * hitDamageDone));
        }

        return { damageDone, hitDamageDone, didHit, thornDamageDone, thornType, retaliationDamageDone, lifeStealHeal, hpDrain, manaLeechMana, isCrit, damageRollRaw };
    }

    // strength: a factor on the heal ratios before the roll (Echo's repeat, talisman), so the "+1" of the minimum stays whole.
    static processHeal(source, abilityEffect, target, strength = 1) {
        if (abilityEffect.combatStyleHrid != "/combat_styles/magic") {
            throw new Error("Heal ability effect not supported for combat style: " + abilityEffect.combatStyleHrid);
        }

        let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
        let magicMaxDamage = source.combatDetails.magicMaxDamage;

        let baseHealFlat = abilityEffect.damageFlat * strength;
        let baseHealRatio = abilityEffect.damageRatio * strength;

        let minHeal = healingAmplify * (1 + baseHealFlat);
        let maxHeal = healingAmplify * (baseHealRatio * magicMaxDamage + baseHealFlat);

        let heal = this.randomInt(minHeal, maxHeal);
        let amountHealed = target.addHitpoints(heal);

        return amountHealed;
    }

    static processRevive(source, abilityEffect, target) {
        if (abilityEffect.combatStyleHrid != "/combat_styles/magic") {
            throw new Error("Heal ability effect not supported for combat style: " + abilityEffect.combatStyleHrid);
        }

        let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
        let magicMaxDamage = source.combatDetails.magicMaxDamage;

        let baseHealFlat = abilityEffect.damageFlat;
        let baseHealRatio = abilityEffect.damageRatio;

        // A revive restores its maximum, no roll.
        let heal = healingAmplify * (baseHealRatio * magicMaxDamage + baseHealFlat);
        let amountHealed = target.addHitpoints(heal);
        return amountHealed;
    }

    static processSpendHp(source, abilityEffect) {
        let currentHp = source.combatDetails.currentHitpoints;
        let spendHpRatio = abilityEffect.spendHpRatio;

        let spentHp = Math.floor(currentHp * spendHpRatio);

        source.combatDetails.currentHitpoints -= spentHp;

        return spentHp;
    }

    static calculateTickValue(totalValue, totalTicks, currentTick) {
        let currentSum = Math.floor((currentTick * totalValue) / totalTicks);
        let previousSum = Math.floor(((currentTick - 1) * totalValue) / totalTicks);

        return currentSum - previousSum;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (CombatUtilities);


/***/ }),

/***/ "./src/combatsimulator/events/abilityCastEndEvent.js":
/*!***********************************************************!*\
  !*** ./src/combatsimulator/events/abilityCastEndEvent.js ***!
  \***********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class AbilityCastEndEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "abilityCastEndEvent";

    constructor(time, source, ability) {
        super(AbilityCastEndEvent.type, time);

        this.source = source;
        this.ability = ability;

        if (this.ability.isCharged) {
            this.source.isCharged = true;
        }
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (AbilityCastEndEvent);

/***/ }),

/***/ "./src/combatsimulator/events/autoAttackEvent.js":
/*!*******************************************************!*\
  !*** ./src/combatsimulator/events/autoAttackEvent.js ***!
  \*******************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class AutoAttackEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "autoAttack";

    constructor(time, source) {
        super(AutoAttackEvent.type, time);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (AutoAttackEvent);


/***/ }),

/***/ "./src/combatsimulator/events/awaitCooldownEvent.js":
/*!**********************************************************!*\
  !*** ./src/combatsimulator/events/awaitCooldownEvent.js ***!
  \**********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class AwaitCooldownEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "awaitCooldownEvent";

    constructor(time, source) {
        super(AwaitCooldownEvent.type, time);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (AwaitCooldownEvent);

/***/ }),

/***/ "./src/combatsimulator/events/blindExpirationEvent.js":
/*!************************************************************!*\
  !*** ./src/combatsimulator/events/blindExpirationEvent.js ***!
  \************************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class BlindExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "blindExpiration";

    constructor(time, source) {
        super(BlindExpirationEvent.type, time);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (BlindExpirationEvent);

/***/ }),

/***/ "./src/combatsimulator/events/checkBuffExpirationEvent.js":
/*!****************************************************************!*\
  !*** ./src/combatsimulator/events/checkBuffExpirationEvent.js ***!
  \****************************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class CheckBuffExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "checkBuffExpiration";

    constructor(time, source) {
        super(CheckBuffExpirationEvent.type, time);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (CheckBuffExpirationEvent);


/***/ }),

/***/ "./src/combatsimulator/events/combatEvent.js":
/*!***************************************************!*\
  !*** ./src/combatsimulator/events/combatEvent.js ***!
  \***************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
class CombatEvent {
    constructor(type, time) {
        this.type = type;
        this.time = time;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (CombatEvent);


/***/ }),

/***/ "./src/combatsimulator/events/combatStartEvent.js":
/*!********************************************************!*\
  !*** ./src/combatsimulator/events/combatStartEvent.js ***!
  \********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class CombatStartEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "combatStart";

    constructor(time) {
        super(CombatStartEvent.type, time);
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (CombatStartEvent);


/***/ }),

/***/ "./src/combatsimulator/events/consumableTickEvent.js":
/*!***********************************************************!*\
  !*** ./src/combatsimulator/events/consumableTickEvent.js ***!
  \***********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class ConsumableTickEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "consumableTick";

    constructor(time, source, consumable, totalTicks, currentTick) {
        super(ConsumableTickEvent.type, time);

        this.source = source;
        this.consumable = consumable;
        this.totalTicks = totalTicks;
        this.currentTick = currentTick;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (ConsumableTickEvent);


/***/ }),

/***/ "./src/combatsimulator/events/cooldownReadyEvent.js":
/*!**********************************************************!*\
  !*** ./src/combatsimulator/events/cooldownReadyEvent.js ***!
  \**********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class CooldownReadyEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "cooldownReady";

    constructor(time) {
        super(CooldownReadyEvent.type, time);
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (CooldownReadyEvent);


/***/ }),

/***/ "./src/combatsimulator/events/curseExpirationEvent.js":
/*!************************************************************!*\
  !*** ./src/combatsimulator/events/curseExpirationEvent.js ***!
  \************************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class CurseExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "curseExpiration";
    static maxCurseStacks = 5;

    constructor(time, curseAmount, source) {
        super(CurseExpirationEvent.type, time);

        this.curseAmount = Math.min(curseAmount + 1, CurseExpirationEvent.maxCurseStacks);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (CurseExpirationEvent);

/***/ }),

/***/ "./src/combatsimulator/events/damageOverTimeEvent.js":
/*!***********************************************************!*\
  !*** ./src/combatsimulator/events/damageOverTimeEvent.js ***!
  \***********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class DamageOverTimeEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "damageOverTime";

    constructor(time, sourceRef, target, damage, totalTicks, currentTick, combatStyleHrid) {
        super(DamageOverTimeEvent.type, time);

        // Calling it 'source' would wrongly clear Damage Over Time when the source dies
        this.sourceRef = sourceRef;
        this.target = target;
        this.damage = damage;
        this.totalTicks = totalTicks;
        this.currentTick = currentTick;
        this.combatStyleHrid = combatStyleHrid;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (DamageOverTimeEvent);


/***/ }),

/***/ "./src/combatsimulator/events/enemyRespawnEvent.js":
/*!*********************************************************!*\
  !*** ./src/combatsimulator/events/enemyRespawnEvent.js ***!
  \*********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class EnemyRespawnEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "enemyRespawn";

    constructor(time) {
        super(EnemyRespawnEvent.type, time);
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (EnemyRespawnEvent);


/***/ }),

/***/ "./src/combatsimulator/events/enrageTickEvent.js":
/*!*******************************************************!*\
  !*** ./src/combatsimulator/events/enrageTickEvent.js ***!
  \*******************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class EnrageTickEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "enrageTick";

    constructor(time, encounterTime) {

        super(EnrageTickEvent.type, time);

        this.encounterTime = encounterTime;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (EnrageTickEvent);


/***/ }),

/***/ "./src/combatsimulator/events/eventQueue.js":
/*!**************************************************!*\
  !*** ./src/combatsimulator/events/eventQueue.js ***!
  \**************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var heap_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! heap-js */ "../../../node_modules/heap-js/dist/heap-js.es5.js");
/* harmony import */ var _checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./checkBuffExpirationEvent */ "./src/combatsimulator/events/checkBuffExpirationEvent.js");
/* harmony import */ var _curseExpirationEvent__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./curseExpirationEvent */ "./src/combatsimulator/events/curseExpirationEvent.js");
/* harmony import */ var _furyExpirationEvent__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./furyExpirationEvent */ "./src/combatsimulator/events/furyExpirationEvent.js");
/* harmony import */ var _weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./weakenExpirationEvent */ "./src/combatsimulator/events/weakenExpirationEvent.js");
/* harmony import */ var _provokeExposeExpirationEvent__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ./provokeExposeExpirationEvent */ "./src/combatsimulator/events/provokeExposeExpirationEvent.js");







// The buffs whose end has an event of its own, which also carries their stack count.
const OWN_END_EVENTS = [_curseExpirationEvent__WEBPACK_IMPORTED_MODULE_2__["default"].type, _furyExpirationEvent__WEBPACK_IMPORTED_MODULE_3__["default"].type, _weakenExpirationEvent__WEBPACK_IMPORTED_MODULE_4__["default"].type, _provokeExposeExpirationEvent__WEBPACK_IMPORTED_MODULE_5__["default"].type];

class EventQueue {
    constructor() {
        this.minHeap = new heap_js__WEBPACK_IMPORTED_MODULE_0__["default"]((a, b) => a.time - b.time);
    }

    addEvent(event) {
        this.minHeap.push(event);
    }

    getNextEvent() {
        return this.minHeap.pop();
    }

    containsEventOfType(type) {
        let heapEvents = this.minHeap.heapArray;

        return heapEvents.some((event) => event.type == type);
    }

    containsEventOfTypeAndHrid(type, hrid) {
        let heapEvents = this.minHeap.heapArray;
        return heapEvents.some((event) => event.type == type && event.hrid == hrid);
    }

    clear() {
        this.minHeap = new heap_js__WEBPACK_IMPORTED_MODULE_0__["default"]((a, b) => a.time - b.time);
    }

    clearEventsForUnit(unit) {
        // The check that ends a buff stays: a unit that dies keeps its buffs through a revive. A buff whose end has an event of its own gets a
        // plain check in its place, so the stacks end here and the buff still runs out in time.
        const buffEnds = this.minHeap.heapArray.filter((event) => event.source == unit && OWN_END_EVENTS.includes(event.type));
        this.clearMatching((event) => (event.source == unit || event.target == unit) && event.type != _checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_1__["default"].type);
        buffEnds.forEach((event) => this.addEvent(new _checkBuffExpirationEvent__WEBPACK_IMPORTED_MODULE_1__["default"](event.time, unit)));
    }

    clearEventsOfType(type) {
        this.clearMatching((event) => event.type == type);
    }

    clearMatching(fn) {
        let cleared = false;
        let heapEvents = this.minHeap.heapArray.slice(); // a snapshot: removal reorders the heap

        for (const event of heapEvents) {
            if (fn(event)) {
                this.minHeap.remove(event);
                cleared = true;
            }
        }
        return cleared;
    }

    getMatching(fn) {
        let heapEvents = this.minHeap.heapArray;
    
        for (const event of heapEvents) {
            if (fn(event)) {
                return event; 
            }
        }
    
        return null; 
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (EventQueue);


/***/ }),

/***/ "./src/combatsimulator/events/furyExpirationEvent.js":
/*!***********************************************************!*\
  !*** ./src/combatsimulator/events/furyExpirationEvent.js ***!
  \***********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class FuryExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "furyExpiration";

    constructor(time, furyAmount, source) {
        super(FuryExpirationEvent.type, time);
        
        this.furyAmount = furyAmount;
        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (FuryExpirationEvent);

/***/ }),

/***/ "./src/combatsimulator/events/playerRespawnEvent.js":
/*!**********************************************************!*\
  !*** ./src/combatsimulator/events/playerRespawnEvent.js ***!
  \**********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class PlayerRespawnEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "playerRespawn";

    constructor(time, hrid) {
        super(PlayerRespawnEvent.type, time);
        this.hrid = hrid;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (PlayerRespawnEvent);


/***/ }),

/***/ "./src/combatsimulator/events/provokeExposeExpirationEvent.js":
/*!********************************************************************!*\
  !*** ./src/combatsimulator/events/provokeExposeExpirationEvent.js ***!
  \********************************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class ProvokeExposeExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "provokeExposeExpiration";

    constructor(time, source) {
        super(ProvokeExposeExpirationEvent.type, time);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (ProvokeExposeExpirationEvent);


/***/ }),

/***/ "./src/combatsimulator/events/regenTickEvent.js":
/*!******************************************************!*\
  !*** ./src/combatsimulator/events/regenTickEvent.js ***!
  \******************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class RegenTickEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "regenTick";

    constructor(time) {
        super(RegenTickEvent.type, time);
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (RegenTickEvent);


/***/ }),

/***/ "./src/combatsimulator/events/silenceExpirationEvent.js":
/*!**************************************************************!*\
  !*** ./src/combatsimulator/events/silenceExpirationEvent.js ***!
  \**************************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class SilenceExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "silenceExpiration";

    constructor(time, source) {
        super(SilenceExpirationEvent.type, time);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (SilenceExpirationEvent);

/***/ }),

/***/ "./src/combatsimulator/events/stunExpirationEvent.js":
/*!***********************************************************!*\
  !*** ./src/combatsimulator/events/stunExpirationEvent.js ***!
  \***********************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class StunExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "stunExpiration";

    constructor(time, source) {
        super(StunExpirationEvent.type, time);

        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (StunExpirationEvent);

/***/ }),

/***/ "./src/combatsimulator/events/weakenExpirationEvent.js":
/*!*************************************************************!*\
  !*** ./src/combatsimulator/events/weakenExpirationEvent.js ***!
  \*************************************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _combatEvent__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatEvent */ "./src/combatsimulator/events/combatEvent.js");


class WeakenExpirationEvent extends _combatEvent__WEBPACK_IMPORTED_MODULE_0__["default"] {
    static type = "weakenExpiration";
    static maxWeakenStacks = 5;

    constructor(time, weakenAmount, source) {
        super(WeakenExpirationEvent.type, time);
        this.weakenAmount = Math.min(
            weakenAmount + 1,
            WeakenExpirationEvent.maxWeakenStacks
        );
        this.source = source;
    }
}

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (WeakenExpirationEvent);

/***/ }),

/***/ "./src/combatsimulator/simResult.js":
/*!******************************************!*\
  !*** ./src/combatsimulator/simResult.js ***!
  \******************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var _data_combatStyleDetailMap_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./data/combatStyleDetailMap.json */ "./src/combatsimulator/data/combatStyleDetailMap.json");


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

        const skillExpMap = _data_combatStyleDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[unit.combatDetails.combatStats.combatStyleHrid].skillExpMap;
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

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (SimResult);


/***/ })

}]);
//# sourceMappingURL=src_combatsimulator_combatSimulator_js.e9b80d57.js.map