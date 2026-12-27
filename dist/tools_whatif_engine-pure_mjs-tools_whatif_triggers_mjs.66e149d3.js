"use strict";
(self["webpackChunkmwicombatsimulator"] = self["webpackChunkmwicombatsimulator"] || []).push([["tools_whatif_engine-pure_mjs-tools_whatif_triggers_mjs"],{

/***/ "./tools/calibration/setupDto-pure.mjs":
/*!*********************************************!*\
  !*** ./tools/calibration/setupDto-pure.mjs ***!
  \*********************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   buildDto: () => (/* binding */ buildDto),
/* harmony export */   calcCombatLevel: () => (/* binding */ calcCombatLevel),
/* harmony export */   fixTriggerMap: () => (/* binding */ fixTriggerMap)
/* harmony export */ });
/* harmony import */ var _src_combatsimulator_player_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/combatsimulator/player.js */ "./src/combatsimulator/player.js");
/* harmony import */ var _src_combatsimulator_equipment_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/combatsimulator/equipment.js */ "./src/combatsimulator/equipment.js");
/* harmony import */ var _src_combatsimulator_consumable_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../../src/combatsimulator/consumable.js */ "./src/combatsimulator/consumable.js");
/* harmony import */ var _src_combatsimulator_ability_js__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../../src/combatsimulator/ability.js */ "./src/combatsimulator/ability.js");
/* harmony import */ var _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../../src/combatsimulator/data/itemDetailMap.json */ "./src/combatsimulator/data/itemDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json */ "./src/combatsimulator/data/abilitySlotsLevelRequirementList.json");
/* harmony import */ var _src_combatsimulator_data_combatTriggerConditionDetailMap_json__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ../../src/combatsimulator/data/combatTriggerConditionDetailMap.json */ "./src/combatsimulator/data/combatTriggerConditionDetailMap.json");
/* harmony import */ var _src_importGuildBuffs_js__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ../../src/importGuildBuffs.js */ "./src/importGuildBuffs.js");
// The player DTO the UI builds from a ground-truth setup file (docs/ground-truth/setups/<name>.json):
// doSoloImport (src/main.js) then buildSimPlayerDTO / startSimulation.
// The pure part: static imports only, no node: module, no file read, no import.meta, no computed import(), so a bundler (webpack, for a
// Web Worker) and Node load it alike. In Node the loader hooks (tools/calibration/hooks.mjs) must be registered before this file is
// imported; setupDto.mjs is the Node side (the setups folder, root, src paths) and re-exports this.









// src/main.js fixTriggerMap
function fixTriggerMap(triggerMap) {
    for (const key of Object.keys(triggerMap)) {
        if (triggerMap[key] == null) triggerMap[key] = [];
        if (triggerMap[key].some((t) => !_src_combatsimulator_data_combatTriggerConditionDetailMap_json__WEBPACK_IMPORTED_MODULE_6__[t.conditionHrid])) delete triggerMap[key];
    }
}

// src/main.js calcCombatLevel
function calcCombatLevel(sta, int, def, att, mel, ran, mag) {
    return 0.1 * (sta + int + att + def + Math.max(mel, ran, mag)) + 0.5 * Math.max(att, def, mel, ran, mag);
}

// legacyImport: read guildBuffs only, as the import did before calibration batch 2.
function buildDto(setup, j, { legacyImport = false } = {}) {
    const triggerMap = structuredClone(setup.triggerMap || {});
    fixTriggerMap(triggerMap);
    const p = setup.player;
    const dto = {
        hrid: 'player' + j,
        staminaLevel: p.staminaLevel, intelligenceLevel: p.intelligenceLevel, attackLevel: p.attackLevel,
        meleeLevel: p.meleeLevel ?? p.powerLevel, defenseLevel: p.defenseLevel, rangedLevel: p.rangedLevel, magicLevel: p.magicLevel,
        equipment: {}, food: [], drinks: [], abilities: [],
        houseRooms: setup.houseRooms || {},
        labyrinthUpgrades: {}, // buildSimPlayerDTO: labyrinth upgrades only in labyrinth simulations
        guildBuffs: legacyImport ? { ...(setup.guildBuffs || {}) } : (0,_src_importGuildBuffs_js__WEBPACK_IMPORTED_MODULE_7__["default"])(setup),
        achievements: setup.achievements || {},
    };
    // Equipment selects exist for these locations only (doSoloImport); trinket has no UI slot.
    for (const loc of ['head', 'body', 'legs', 'feet', 'hands', 'off_hand', 'pouch', 'neck', 'earrings', 'ring', 'back', 'belt', 'charm', 'main_hand', 'two_hand']) {
        const it = p.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + loc);
        if (!it) continue;
        const type = _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_4__[it.itemHrid].equipmentDetail.type;
        dto.equipment[type] = new _src_combatsimulator_equipment_js__WEBPACK_IMPORTED_MODULE_1__["default"](it.itemHrid, it.enhancementLevel);
    }
    // Slot counts come from the pouch (buildSimPlayerDTO via player.combatDetails).
    const probe = _src_combatsimulator_player_js__WEBPACK_IMPORTED_MODULE_0__["default"].createFromDTO(structuredClone({ ...dto, food: [], drinks: [], abilities: [] }));
    probe.updateCombatDetails();
    const food = (setup.food['/action_types/combat'] || []).map((f) => f?.itemHrid || '');
    const drinks = (setup.drinks['/action_types/combat'] || []).map((d) => (d?.itemHrid || '').replace('power', 'melee'));
    for (let i = 0; i < 3; i++) {
        dto.food[i] = food[i] && i < probe.combatDetails.combatStats.foodSlots ? new _src_combatsimulator_consumable_js__WEBPACK_IMPORTED_MODULE_2__["default"](food[i], triggerMap[food[i]]) : null;
        dto.drinks[i] = drinks[i] && i < probe.combatDetails.combatStats.drinkSlots ? new _src_combatsimulator_consumable_js__WEBPACK_IMPORTED_MODULE_2__["default"](drinks[i], triggerMap[drinks[i]]) : null;
    }
    // Abilities: 5 entries → slots 0..4 (doSoloImport); slot gate in buildSimPlayerDTO.
    const abil = setup.abilities || [];
    const hasSpecial = abil.length == 5;
    for (let i = 0; i < 5; i++) {
        const a = hasSpecial ? abil[i] : abil[i - 1];
        dto.abilities[i] = a && a.abilityHrid && Number(a.level) > 0 && dto.intelligenceLevel >= _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_5__[i + 1]
            ? new _src_combatsimulator_ability_js__WEBPACK_IMPORTED_MODULE_3__["default"](a.abilityHrid, Number(a.level), triggerMap[a.abilityHrid]) : null;
    }
    return structuredClone(dto);
}


/***/ }),

/***/ "./tools/whatif/engine-pure.mjs":
/*!**************************************!*\
  !*** ./tools/whatif/engine-pure.mjs ***!
  \**************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MARKET_TAX: () => (/* reexport safe */ _prices_mjs__WEBPACK_IMPORTED_MODULE_13__.MARKET_TAX),
/* harmony export */   ONE_HOUR: () => (/* binding */ ONE_HOUR),
/* harmony export */   buildDtos: () => (/* binding */ buildDtos),
/* harmony export */   buildPrices: () => (/* binding */ buildPrices),
/* harmony export */   consumableCost: () => (/* binding */ consumableCost),
/* harmony export */   dropValue: () => (/* binding */ dropValue),
/* harmony export */   installStreams: () => (/* binding */ installStreams),
/* harmony export */   measureNeed: () => (/* binding */ measureNeed),
/* harmony export */   metrics: () => (/* binding */ metrics),
/* harmony export */   rareTableItems: () => (/* binding */ rareTableItems),
/* harmony export */   runParty: () => (/* binding */ runParty),
/* harmony export */   seedRandom: () => (/* binding */ seedRandom)
/* harmony export */ });
/* harmony import */ var _calibration_setupDto_pure_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../calibration/setupDto-pure.mjs */ "./tools/calibration/setupDto-pure.mjs");
/* harmony import */ var _src_combatsimulator_combatSimulator_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/combatsimulator/combatSimulator.js */ "./src/combatsimulator/combatSimulator.js");
/* harmony import */ var _src_combatsimulator_events_combatStartEvent_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../../src/combatsimulator/events/combatStartEvent.js */ "./src/combatsimulator/events/combatStartEvent.js");
/* harmony import */ var _src_combatsimulator_player_js__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../../src/combatsimulator/player.js */ "./src/combatsimulator/player.js");
/* harmony import */ var _src_combatsimulator_zone_js__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../../src/combatsimulator/zone.js */ "./src/combatsimulator/zone.js");
/* harmony import */ var _src_simSetup_js__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ../../src/simSetup.js */ "./src/simSetup.js");
/* harmony import */ var _src_combatsimulator_talismans_js__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ../../src/combatsimulator/talismans.js */ "./src/combatsimulator/talismans.js");
/* harmony import */ var _src_combatsimulator_lootPricing_js__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ../../src/combatsimulator/lootPricing.js */ "./src/combatsimulator/lootPricing.js");
/* harmony import */ var _src_unitPrice_mjs__WEBPACK_IMPORTED_MODULE_8__ = __webpack_require__(/*! ../../src/unitPrice.mjs */ "./src/unitPrice.mjs");
/* harmony import */ var _src_typedDropPrices_mjs__WEBPACK_IMPORTED_MODULE_9__ = __webpack_require__(/*! ../../src/typedDropPrices.mjs */ "./src/typedDropPrices.mjs");
/* harmony import */ var _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_10__ = __webpack_require__(/*! ../../src/combatsimulator/data/itemDetailMap.json */ "./src/combatsimulator/data/itemDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_combatMonsterDetailMap_json__WEBPACK_IMPORTED_MODULE_11__ = __webpack_require__(/*! ../../src/combatsimulator/data/combatMonsterDetailMap.json */ "./src/combatsimulator/data/combatMonsterDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_12__ = __webpack_require__(/*! ../../src/combatsimulator/data/openableLootDropMap.json */ "./src/combatsimulator/data/openableLootDropMap.json");
/* harmony import */ var _prices_mjs__WEBPACK_IMPORTED_MODULE_13__ = __webpack_require__(/*! ./prices.mjs */ "./tools/whatif/prices.mjs");
// One seeded engine run of the party, with metrics read at several sim-hour checkpoints of the same run.
// The run is the one tools/calibration/run.mjs makes (same DTOs, buffs, seeding and prices); a checkpoint at
// h hours holds exactly the state a run of --hours h ends in, since simulate() stops at the first event at or
// past its limit and so does the checkpoint.
// The pure part: static imports only, no node: module, no file read, no import.meta, no computed import(), so a bundler (webpack, for a
// Web Worker) and Node load it alike. The prices come in as data (opts.priceTable, built by buildPrices from the market table). In Node
// the loader hooks (tools/calibration/hooks.mjs) must be registered before this file is imported; engine.mjs is the Node side (hooks,
// root, the prices file) and wraps runParty and measureNeed.







 // expected ("No RNG") drops, as the page

 // typed prices for drops with no market price, as the page





const ONE_HOUR = 3600 * 1e9;


// Seeded Math.random, as tools/calibration/run.mjs:37-51.
function seedRandom(seed) {
    let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = seed >>> 0;
    Math.random = function () {
        a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
        let t = (a + b) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        d = (d + 1) | 0;
        t = (t + d) | 0;
        c = (c + t) | 0;
        return (t >>> 0) / 4294967296;
    };
    for (let i = 0; i < 20; i++) Math.random();
}

// Separate RNG streams (design 2.1, 4.2 item 3), a harness-only prototype: src/ is not changed.
// Every encounter gets fresh streams, seeded from (seed, encounter number, key): one for the spawn, one per acting
// unit (players by hrid, monsters by their slot in the encounter) and one "world" stream for events with no source.
// Inside an event, Math.random is the acting unit's stream. So base and variant draw the same monsters for encounter n,
// and each unit's rolls in encounter n start from the same state, however the earlier encounters went.
function sfc32(a, b, c, d) {
    return function () {
        a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
        let t = (a + b) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        d = (d + 1) | 0;
        t = (t + d) | 0;
        c = (c + t) | 0;
        return (t >>> 0) / 4294967296;
    };
}
function cyrb128(str) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0, k; i < str.length; i++) {
        k = str.charCodeAt(i);
        h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
        h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067); h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213); h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}
function installStreams(sim, zone, seed) {
    let encounter = 0;
    let streams = new Map();
    const stream = (key) => {
        let g = streams.get(key);
        if (!g) { g = sfc32(...cyrb128(`${seed}|${encounter}|${key}`)); for (let i = 0; i < 12; i++) g(); streams.set(key, g); }
        return g;
    };
    for (const name of ['getRandomEncounter', 'getNextWave']) {
        const orig = zone[name];
        if (typeof orig !== 'function') continue;
        zone[name] = function (...args) {
            encounter++;
            streams = new Map();
            // The rest of the spawning event (encounter setup) draws from the new encounter's world stream.
            Math.random = stream('spawn');
            try { return orig.apply(this, args); } finally { Math.random = stream('world'); }
        };
    }
    const keyOf = (u) => {
        if (!u) return 'world';
        if (/^player\d$/.test(u.hrid)) return u.hrid;
        const i = sim.enemies ? sim.enemies.indexOf(u) : -1;
        return i >= 0 ? 'enemy' + i : 'world';
    };
    const orig = sim.processEvent.bind(sim);
    sim.processEvent = function (event) {
        Math.random = stream(keyOf(event.source ?? event.sourceRef));
        return orig(event);
    };
}

// Prices as the page's window.prices (src/main.js fetchPrices), from the market table (the marketplace file's marketData, item hrid -> { '0': { a, b } }).
// cowbells: whether a loose Cowbell counts (src/unitPrice.mjs addDerivedPrices).
function buildPrices(market, { cowbells = false } = {}) {
    const prices = {};
    for (const item of Object.values(_src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_10__)) {
        if (item.hrid in market) {
            prices[item.hrid] = { ask: -1, bid: -1, vendor: item.sellPrice };
            if (market[item.hrid]['0']) { prices[item.hrid].ask = market[item.hrid]['0'].a; prices[item.hrid].bid = market[item.hrid]['0'].b; }
        }
    }
    (0,_src_unitPrice_mjs__WEBPACK_IMPORTED_MODULE_8__.addDerivedPrices)(prices, _src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_12__, { cowbells }); // Coin, Cowbells and the treasure chests, as the page
    return prices;
}

// Value of one dropped unit, { pre, post } market tax (prices.mjs dropValueOf). Exported for the recorded side of tools/calibration/profit.mjs, so a
// recorded drop is priced by this same code.
function dropValue(prices, hrid) {
    return (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_13__.dropValueOf)(prices, hrid, _src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_12__);
}

// Cost of one used food or drink: its ask, 500 when it has none, as the panel.
function consumableCost(prices, hrid) {
    return prices[hrid]?.ask > 0 ? prices[hrid].ask : 500;
}

// The items on the rare drop tables of these monsters (the drops whose luck dominates a short stretch's loot).
function rareTableItems(monsterHrids) {
    const out = new Set();
    for (const m of monsterHrids) for (const d of _src_combatsimulator_data_combatMonsterDetailMap_json__WEBPACK_IMPORTED_MODULE_11__[m]?.rareDropTable || []) out.add(d.itemHrid);
    return out;
}

// Per-player and party metrics from one snapshot. Consumables at ask (500 when no ask), as the panel.
// typed: { itemHrid: price } for drops the price list does not know (src/typedDropPrices.mjs); such a drop is worth its
// typed price (taxed after tax like any sale), or 0 with none. profitWithoutUnpricedPerDay leaves those drops out.
// rareAfterTaxPerDay: the after-tax value of the rare-table drops alone (already inside profitAfterTaxPerDay).
function metrics(snap, names, prices, typed = {}) {
    const simHours = snap.simulatedTime / ONE_HOUR;
    const hoursForRates = (snap.lastEncounterFinishTime > 0 ? snap.lastEncounterFinishTime : snap.simulatedTime) / ONE_HOUR;
    const perDay = (v) => v / simHours * 24;
    const players = {};
    const party = { incomePerDay: 0, consumablesPerDay: 0, profitPerDay: 0, profitAfterTaxPerDay: 0, profitWithoutUnpricedPerDay: 0, rareAfterTaxPerDay: 0, expPerHour: 0, deathsPerHour: 0 };
    const rare = rareTableItems(Object.keys(snap.deaths).filter((h) => !/^player\d+$/.test(h)));
    names.forEach((name, i) => {
        const ph = 'player' + (i + 1);
        let pre = 0, post = 0, cons = 0, typedPre = 0, rarePost = 0;
        const priced = (0,_src_typedDropPrices_mjs__WEBPACK_IMPORTED_MODULE_9__.priceDrops)((0,_src_combatsimulator_lootPricing_js__WEBPACK_IMPORTED_MODULE_7__.expectedDrops)(snap, ph), prices, typed, (hrid) => dropValue(prices, hrid).pre);
        for (const r of priced.rows) {
            if (r.unpriced) { typedPre += r.price * r.amount; pre += r.price * r.amount; post += r.price * (1 - _prices_mjs__WEBPACK_IMPORTED_MODULE_13__.MARKET_TAX) * r.amount; continue; }
            const v = dropValue(prices, r.itemHrid); pre += v.pre * r.amount; post += v.post * r.amount;
            if (rare.has(r.itemHrid)) rarePost += v.post * r.amount;
        }
        const unpricedDropsPerHour = Object.fromEntries(priced.unpriced.map((r) => [r.itemHrid, r.amount / simHours]));
        for (const [hrid, n] of Object.entries(snap.consumablesUsed[ph] || {})) cons += consumableCost(prices, hrid) * n;
        const xp = Object.values(snap.experienceGained[ph] || {}).reduce((a, b) => a + b, 0);
        const p = {
            incomePerDay: perDay(pre),
            consumablesPerDay: perDay(cons),
            profitPerDay: perDay(pre - cons),
            profitAfterTaxPerDay: perDay(post - cons),
            profitWithoutUnpricedPerDay: perDay(pre - typedPre - cons),
            rareAfterTaxPerDay: perDay(rarePost),
            unpricedDropsPerHour,
            expPerHour: xp / simHours,
            expPerHourBySkill: Object.fromEntries(Object.entries(snap.experienceGained[ph] || {}).map(([k, v]) => [k, v / simHours])),
            deathsPerHour: (snap.deaths[ph] || 0) / simHours,
            // Casts per day of each ability (hrid -> casts / day), the level clock's uses per day (src/whatif/payback.mjs).
            abilityUsesPerDay: Object.fromEntries(Object.entries(snap.abilityUses?.[ph] || {}).map(([k, v]) => [k, perDay(v)])),
        };
        players[name] = p;
        for (const k of Object.keys(party)) party[k] += p[k]; // expPerHourBySkill and unpricedDropsPerHour stay per player
    });
    return { simHours, encounters: snap.encounters, encountersPerHour: snap.encounters / hoursForRates, players, party };
}

// The DTOs the UI builds from the setups, with the level-gap debuff (tools/calibration/run.mjs:62-68).
function buildDtos(setups, { legacyImport = false } = {}) {
    const dtos = setups.map((s, i) => (0,_calibration_setupDto_pure_mjs__WEBPACK_IMPORTED_MODULE_0__.buildDto)(s, i + 1, { legacyImport }));
    // The setup's talismans, in this fork's shape or upstream's (src/combatsimulator/talismans.js importedTalismans); absent when it has none.
    dtos.forEach((d, i) => { const t = (0,_src_combatsimulator_talismans_js__WEBPACK_IMPORTED_MODULE_6__.importedTalismans)(setups[i]); if (t) d.talismans = structuredClone(t); });
    let maxCL = 1;
    for (const d of dtos) { d.combatLevel = (0,_calibration_setupDto_pure_mjs__WEBPACK_IMPORTED_MODULE_0__.calcCombatLevel)(d.staminaLevel, d.intelligenceLevel, d.defenseLevel, d.attackLevel, d.meleeLevel, d.rangedLevel, d.magicLevel); maxCL = Math.max(maxCL, d.combatLevel); }
    for (const d of dtos) d.debuffOnLevelGap = maxCL / d.combatLevel > 1.2 ? -Math.min(0.9, 3 * (maxCL / d.combatLevel - 1.2)) : 0;
    return dtos;
}

function extraBuffsFor({ comdrop = 0, comexp = 0, moopass = false }) {
    const buffBase = { ratioBoost: 0, ratioBoostLevelBonus: 0, flatBoostLevelBonus: 0, startTime: '0001-01-01T00:00:00Z', duration: 0 };
    const out = [];
    if (moopass) out.push({ ...buffBase, uniqueHrid: '/buff_uniques/experience_moo_pass_buff', typeHrid: '/buff_types/wisdom', flatBoost: 0.05 });
    if (comexp > 0) out.push({ ...buffBase, uniqueHrid: '/buff_uniques/experience_community_buff', typeHrid: '/buff_types/wisdom', flatBoost: 0.005 * (comexp - 1) + 0.2 });
    if (comdrop > 0) out.push({ ...buffBase, uniqueHrid: '/buff_uniques/combat_community_buff', typeHrid: '/buff_types/combat_drop_quantity', flatBoost: 0.005 * (comdrop - 1) + 0.2 });
    return out;
}

function snapshot(sim) {
    const r = sim.simResult;
    for (const p of sim.players) { r.setDropRateMultipliers(p); r.setManaUsed(p); }
    return structuredClone({
        abilityUses: r.abilityUses,
        simulatedTime: sim.simulationTime,
        lastEncounterFinishTime: r.lastEncounterFinishTime,
        encounters: r.encounters,
        deaths: r.deaths,
        experienceGained: r.experienceGained,
        consumablesUsed: r.consumablesUsed,
        dropRateMultiplier: r.dropRateMultiplier,
        rareFindMultiplier: r.rareFindMultiplier,
        combatDropQuantity: r.combatDropQuantity,
        killMultipliers: r.killMultipliers,
        debuffOnLevelGap: r.debuffOnLevelGap,
        numberOfPlayers: r.numberOfPlayers,
        difficultyTier: r.difficultyTier,
    });
}

// opts: { setups: [setup JSON], names, seed, streams (bool, the RNG-stream prototype above), checkpoints: [hours ascending], tier, zone, comdrop, comexp, moopass, priceTable (buildPrices' result, made with the `cowbells` of the run's options), dropPrices ({ itemHrid: price } for drops with no market price), legacyImport, onPlayers(players, names, sim) }
// Returns { wallSeconds, checkpoints: [metrics at each checkpoint] }.
async function runParty(opts) {
    const { setups, seed, checkpoints, tier = 4, zone: zoneHrid = '/actions/combat/infernal_abyss' } = opts;
    const names = opts.names || setups.map((s) => s.name);
    const prices = opts.priceTable;
    if (!prices) throw new Error('runParty: opts.priceTable is required (buildPrices of the market table)');
    const typed = opts.dropPrices || {};
    seedRandom(seed);
    const dtos = buildDtos(setups, opts);
    const zone = new _src_combatsimulator_zone_js__WEBPACK_IMPORTED_MODULE_4__["default"](zoneHrid, tier);
    const extraBuffs = extraBuffsFor(opts);
    const players = dtos.map((d) => {
        const pl = _src_combatsimulator_player_js__WEBPACK_IMPORTED_MODULE_3__["default"].createFromDTO(structuredClone(d));
        pl.zoneBuffs = zone.buffs || [];
        pl.extraBuffs = extraBuffs;
        (0,_src_simSetup_js__WEBPACK_IMPORTED_MODULE_5__.applyTalismans)(pl, d.talismans); // the same step as src/simSetup.js createSimPlayer; absent = no change
        return pl;
    });
    const sim = new _src_combatsimulator_combatSimulator_js__WEBPACK_IMPORTED_MODULE_1__["default"](players, zone, null, {});
    if (opts.streams) installStreams(sim, zone, seed);
    if (opts.onPlayers) opts.onPlayers(players, names, sim); // an observer (the trigger counter, triggers.mjs); it must not change the run
    const t0 = Date.now();
    // simulate()'s loop (src/combatsimulator/combatSimulator.js:173-203) without the progress events.
    sim.reset();
    sim.eventQueue.addEvent(new _src_combatsimulator_events_combatStartEvent_js__WEBPACK_IMPORTED_MODULE_2__["default"](0));
    const out = [];
    for (const h of checkpoints) {
        const limit = h * ONE_HOUR;
        for (let i = 1; sim.simulationTime < limit; i++) {
            await sim.processEvent(sim.eventQueue.getNextEvent());
            if (opts.breathe && i % 500 === 0) await opts.breathe(); // a run inside the search's own process lets its messages in (core.mjs breathe)
        }
        out.push(metrics(snapshot(sim), names, prices, typed));
    }
    return { wallSeconds: (Date.now() - t0) / 1000, checkpoints: out };
}

// The HP and MP per sim hour each player really gets from combat foods in the base party: the mean over `seeds` of runs of
// `hours` sim hours, read from the run's own hitpointsGained / manapointsGained (source -> amount) after the run through the
// onPlayers hook, counting only the sources that are foods. It changes no cached run and no checkpoint.
// opts: runParty's options (setups, names, tier, zone, comdrop, comexp, moopass, priceTable ...) plus { seeds, hours }.
// Returns { hours, seeds, perSeed: [{ <name>: { hp, mp } }], mean: { <name>: { hp, mp } }, sources: { hp: [...], mp: [...] } }
// (sources: every source key seen, foods or not, so a log can show what was left out).
async function measureNeed(opts) {
    const { seeds, hours = 20 } = opts;
    const names = opts.names || opts.setups.map((s) => s.name);
    const isFood = (k) => _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_10__[k]?.categoryHrid === '/item_categories/food';
    const perSeed = [], seen = { hp: new Set(), mp: new Set() };
    for (const seed of seeds) {
        let sim;
        await runParty({ ...opts, seed, checkpoints: [hours], onPlayers: (pls, nm, s) => { sim = s; } });
        const r = sim.simResult, hrs = sim.simulationTime / ONE_HOUR, row = {};
        names.forEach((name, i) => {
            const ph = 'player' + (i + 1), one = (gained, set) => Object.entries(gained[ph] || {}).reduce((a, [k, v]) => { set.add(k); return a + (isFood(k) ? v : 0); }, 0) / hrs;
            row[name] = { hp: one(r.hitpointsGained, seen.hp), mp: one(r.manapointsGained, seen.mp) };
        });
        perSeed.push(row);
    }
    const mean = Object.fromEntries(names.map((n) => [n, { hp: perSeed.reduce((a, r) => a + r[n].hp, 0) / perSeed.length, mp: perSeed.reduce((a, r) => a + r[n].mp, 0) / perSeed.length }]));
    return { hours, seeds, perSeed, mean, sources: { hp: [...seen.hp], mp: [...seen.mp] } };
}


/***/ }),

/***/ "./tools/whatif/gameData-page.mjs":
/*!****************************************!*\
  !*** ./tools/whatif/gameData-page.mjs ***!
  \****************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   RULES: () => (/* binding */ RULES),
/* harmony export */   gameMap: () => (/* binding */ gameMap)
/* harmony export */ });
/* harmony import */ var _src_combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/combatsimulator/dataSet.js */ "./src/combatsimulator/dataSet.js");
/* harmony import */ var _src_combatsimulator_data_abilityDetailMap_json__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/combatsimulator/data/abilityDetailMap.json */ "./src/combatsimulator/data/abilityDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_actionDetailMap_json__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../../src/combatsimulator/data/actionDetailMap.json */ "./src/combatsimulator/data/actionDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_combatStyleDetailMap_json__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../../src/combatsimulator/data/combatStyleDetailMap.json */ "./src/combatsimulator/data/combatStyleDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_combatTriggerConditionDetailMap_json__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../../src/combatsimulator/data/combatTriggerConditionDetailMap.json */ "./src/combatsimulator/data/combatTriggerConditionDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ../../src/combatsimulator/data/itemDetailMap.json */ "./src/combatsimulator/data/itemDetailMap.json");
// gameData.mjs in a page bundle: the same exports with nothing read from disk. package.json's "browser" field puts this file in place of gameData.mjs in
// every webpack bundle (the page, its workers, the page tests); Node never loads it. The maps are the very objects the engine imports, and dataSet.js, loaded
// first, puts the contents of the page's Rules setting in them. A worker gets its rules in its init message (src/whatif/searchWorker.mjs calls useRules,
// which swaps the same objects), so read RULES on the page only.







const MAPS = { abilityDetailMap: _src_combatsimulator_data_abilityDetailMap_json__WEBPACK_IMPORTED_MODULE_1__, actionDetailMap: _src_combatsimulator_data_actionDetailMap_json__WEBPACK_IMPORTED_MODULE_2__, combatStyleDetailMap: _src_combatsimulator_data_combatStyleDetailMap_json__WEBPACK_IMPORTED_MODULE_3__, combatTriggerConditionDetailMap: _src_combatsimulator_data_combatTriggerConditionDetailMap_json__WEBPACK_IMPORTED_MODULE_4__, itemDetailMap: _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_5__ };
const RULES = (0,_src_combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_0__.currentRules)();

function gameMap(name) {
    if (!MAPS[name]) throw new Error(`gameData-page.mjs: ${name} is not imported (add it to MAPS)`);
    return MAPS[name];
}


/***/ }),

/***/ "./tools/whatif/prices.mjs":
/*!*********************************!*\
  !*** ./tools/whatif/prices.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MARKET_TAX: () => (/* binding */ MARKET_TAX),
/* harmony export */   MAX_ENHANCEMENT: () => (/* binding */ MAX_ENHANCEMENT),
/* harmony export */   TAX_LABEL: () => (/* binding */ TAX_LABEL),
/* harmony export */   bookPurchases: () => (/* binding */ bookPurchases),
/* harmony export */   dropValueOf: () => (/* binding */ dropValueOf),
/* harmony export */   makePricer: () => (/* binding */ makePricer),
/* harmony export */   ownedInstead: () => (/* binding */ ownedInstead),
/* harmony export */   slotPrice: () => (/* binding */ slotPrice),
/* harmony export */   swapLevelsOf: () => (/* binding */ swapLevelsOf),
/* harmony export */   upgradeLevels: () => (/* binding */ upgradeLevels)
/* harmony export */ });
/* harmony import */ var _src_unitPrice_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/unitPrice.mjs */ "./src/unitPrice.mjs");
// Gold cost of equipment changes, from the per-level market entries, with 4% market tax on every sale (design
// docs/proposals/what-if.md 1.1, 2.3).
// - Buy +N: the +N ask. A +N with no ask is "no seller", never priced from the bid.
// - Sell +M: the +M bid less 4% tax. No bid means "no buyer": the old item is kept and its value is not counted.
// - Upgrade own +M to +N: buy +N and sell +M.
// - The Philosopher's Mirror is not priced, for now: his words, 2026-11-14, "drop philo mirrors entirely _for now_" and "we include
//   philo-mirrors if/when we include self-enhancing". A level nobody sells has no price, so it is never offered.



const MARKET_TAX = 0.04; // the engine's number too: engine.mjs re-exports it
const TAX_LABEL = 'after 4% market tax';
// The game's highest enhancement level: src/combatsimulator/data/enhancementLevelTotalBonusMultiplierTable.json has +0 to +20.
const MAX_ENHANCEMENT = 20;

// Value of one dropped unit. Pre-tax: Toolasha's panel "hybrid" valuation, asks, and a container the expected value of its contents, which already
// carry their market tax. After tax: the same, with 4% off every other market sale; Coin is not taxed, and a Cowbell's price, when the player
// counts one, has its bag's tax off it already (src/unitPrice.mjs). Every Node tool that values a drop goes through here. lootMap: openableLootDropMap.json.
function dropValueOf(prices, hrid, lootMap) {
    const ask = (h) => (h === '/items/coin' ? 1 : prices[h]?.ask > 0 ? prices[h].ask : 0), net = (h) => ask(h) * ((0,_src_unitPrice_mjs__WEBPACK_IMPORTED_MODULE_0__.isUntaxed)(h) ? 1 : 1 - MARKET_TAX);
    if (lootMap[hrid]) {
        let ev = 0;
        for (const d of lootMap[hrid]) if (d.dropRate > 0) ev += (d.minCount + d.maxCount) / 2 * d.dropRate * net(d.itemHrid);
        return { pre: ev, post: ev };
    }
    return { pre: ask(hrid), post: net(hrid) };
}

// loadMarket (the file read) is in node-shell.mjs: this file has no file access, so the search core can use it in any shell.

function makePricer(market) {
    const entry = (hrid, lvl) => market[hrid]?.[String(lvl)];

    // { cost, path: 'market' }; cost Infinity = no seller.
    function buy(hrid, lvl) {
        const ask = entry(hrid, lvl)?.a;
        return { cost: ask > 0 ? ask : Infinity, path: 'market' };
    }

    function sell(hrid, lvl) {
        const bid = entry(hrid, lvl)?.b;
        return bid > 0 ? { value: bid * (1 - MARKET_TAX), bid } : { value: 0, bid: -1, noBuyer: true };
    }

    // Own +from -> +to, to > from.
    function upgrade(hrid, from, to) {
        const b = buy(hrid, to), s = sell(hrid, from);
        return finish({ cost: b.cost - s.value, path: 'buy, sell old', noBuyer: !!s.noBuyer }, to);
    }

    // Own `fromHrid` +from -> buy `toHrid` +to, sell the old. fromHrid null: an empty slot, nothing to sell (cost = the buy price).
    function swap(fromHrid, from, toHrid, to) {
        const b = buy(toHrid, to), s = fromHrid ? sell(fromHrid, from) : { value: 0 };
        return finish({ cost: b.cost - s.value, path: fromHrid ? 'buy, sell old' : 'buy', noBuyer: !!s.noBuyer }, to);
    }

    function finish(r, to) {
        const out = { ...r, to, known: Number.isFinite(r.cost) };
        if (!out.known) out.note = 'no seller';
        if (r.noBuyer) out.note = (out.note ? out.note + '; ' : '') + 'old item has no buyer, kept, not counted';
        return out;
    }

    // The levels 0 to MAX_ENHANCEMENT of an item that the market lists with a seller (an ask), lowest first: the levels that have a price.
    function listedLevels(hrid) {
        const out = [];
        for (let l = 0; l <= MAX_ENHANCEMENT; l++) if (entry(hrid, l)?.a > 0) out.push(l);
        return out;
    }

    return { buy, sell, upgrade, swap, listedLevels };
}

// ---- One purchase per slot ----
// The changes of one search are bought together, so a later change to a slot already changed replaces the earlier one: the earlier item is never
// bought, never resold, and the slot is one purchase from the item the player owns to the last item picked.
// A purchase: { from: { item, level } | null (the item owned; null = an empty slot), to: { item, level }, cost (buy `to`, sell `from`) }.
// The search keeps one per changed slot, by '<player>:<slot>' (bookPurchases).

// The price of putting `to` in a slot that now shows `worn` (null = empty). `bought`: the slot's purchase so far, none when the worn item is one the
// player owns. With one, the price is the difference between the two whole purchases:
//   cost       what the change adds to the slot's purchase (below 0 when the new item is the cheaper one);
//   spend      what it adds to the player's spending, where a purchase that frees Coin counts 0 (budgets.mjs spendOf);
//   purchase   the slot's whole purchase with this change in it;
//   insteadOf  the purchases it replaces, [{ item, level, cost }].
function slotPrice(pricer, bought, worn, to) {
    const from = bought ? bought.from : worn, back = from && from.item === to.item && from.level === to.level;
    const whole = back ? { cost: 0, path: 'owned', to: to.level, known: true } : pricer.swap(from?.item ?? null, from?.level ?? 0, to.item, to.level);
    const purchase = { from, to, cost: whole.cost };
    if (!bought) return { ...whole, purchase };
    return { ...whole, cost: whole.cost - bought.cost, spend: Math.max(whole.cost, 0) - Math.max(bought.cost, 0), purchase, insteadOf: [{ ...bought.to, cost: bought.cost }] };
}

// The price of wearing an item the player already owns in the slots `keys`: nothing to buy, and what the search bought for those slots is not bought
// after all. {} when it bought nothing there.
function ownedInstead(purchases, keys) {
    const dropped = keys.map((k) => purchases[k]).filter(Boolean);
    if (!dropped.length) return {};
    const cost = dropped.reduce((a, d) => a - Math.max(d.cost, 0), 0);
    return { cost, spend: cost, insteadOf: dropped.map((d) => ({ ...d.to, cost: d.cost })) };
}

// The purchases once the change `m` is taken: a bought item's slot holds its purchase, an owned item's slots hold none.
function bookPurchases(purchases, m) {
    const out = { ...purchases };
    if (m.kind === 'owned') for (const g of m.groups) delete out[g];
    else if (m.cost.purchase) out[`${m.player}:${m.slot}`] = m.cost.purchase;
    return out;
}

// His words, 2026-11-14: "I think this limitation needs to go away, try every level. Most will fail fast on cost anyway." With no
// --max-up and no --swap-levels, the levels offered are the levels the market sells.

// The levels an owned +from is offered at as an upgrade: +from+1 to +from+maxUp (one with no ask has no price and is listed apart as
// "no seller", as before), then, when allListed (no --max-up given), every higher level the market sells.
function upgradeLevels(pricer, hrid, from, maxUp, allListed) {
    const out = [];
    for (let d = 1; d <= maxUp && from + d <= MAX_ENHANCEMENT; d++) out.push(from + d);
    if (allListed) for (const l of pricer.listedLevels(hrid)) if (l > from + maxUp) out.push(l);
    return out;
}

// The levels a swapped-in item is offered at. allListed false (--swap-levels given): the given ones ('same' = the worn item's
// level; an empty slot has none, so 0), as before. allListed true: every level of the new item the market sells.
function swapLevelsOf(pricer, hrid, worn, levels, allListed) {
    if (allListed) return pricer.listedLevels(hrid);
    return [...new Set(worn == null ? [0] : levels.map((x) => (x === 'same' ? worn : Number(x))))];
}


/***/ }),

/***/ "./tools/whatif/triggers.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/triggers.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   GE: () => (/* binding */ GE),
/* harmony export */   LE: () => (/* binding */ LE),
/* harmony export */   QUANTITIES: () => (/* binding */ QUANTITIES),
/* harmony export */   conditionMap: () => (/* binding */ conditionMap),
/* harmony export */   effectiveTriggers: () => (/* binding */ effectiveTriggers),
/* harmony export */   grid: () => (/* binding */ grid),
/* harmony export */   installProbe: () => (/* binding */ installProbe),
/* harmony export */   isNumeric: () => (/* binding */ isNumeric),
/* harmony export */   joinTriggerDesc: () => (/* binding */ joinTriggerDesc),
/* harmony export */   localCands: () => (/* binding */ localCands),
/* harmony export */   mergeProbes: () => (/* binding */ mergeProbes),
/* harmony export */   ownersOf: () => (/* binding */ ownersOf),
/* harmony export */   qKey: () => (/* binding */ qKey),
/* harmony export */   summarize: () => (/* binding */ summarize),
/* harmony export */   termText: () => (/* binding */ termText),
/* harmony export */   triggerCands: () => (/* binding */ triggerCands),
/* harmony export */   triggerText: () => (/* binding */ triggerText)
/* harmony export */ });
/* harmony import */ var _src_combatsimulator_data_combatTriggerDependencyDetailMap_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/combatsimulator/data/combatTriggerDependencyDetailMap.json */ "./src/combatsimulator/data/combatTriggerDependencyDetailMap.json");
/* harmony import */ var _src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/whatif/trigger-words.mjs */ "./src/whatif/trigger-words.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
// Trigger sweet-spot search for the what-if optimizer (docs/proposals/what-if.md 3.5): the base-run counter of each
// numeric quantity a trigger could test, its deciles as the value grid, value candidates per numeric term,
// structure candidates from a short generated list, local candidates for the coordinate-wise rounds, and the
// user's own candidates. Every candidate is a `trigger` op (variants.mjs) that replaces one owner's whole list.
//
// How a trigger works (src/combatsimulator/trigger.js, ability.js:196-213, consumable.js:66-83): an owner (an
// ability, food or drink) is checked only when off cooldown; its terms are ANDed; an empty list always fires.
// The owner's triggers are the player's triggerMap entry, else the game's defaultCombatTriggers.


 // the maps of the set the rules setting picks
const conditionMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_2__.gameMap)('combatTriggerConditionDetailMap'), abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_2__.gameMap)('abilityDetailMap'), itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_2__.gameMap)('itemDetailMap');


const P = '/combat_trigger_';
const GE = P + 'comparators/greater_than_equal', LE = P + 'comparators/less_than_equal';
const isNumeric = (t) => t.comparatorHrid === GE || t.comparatorHrid === LE;
const short = (h) => h.split('/').pop();

// Every (dependency, condition) pair the game allows with a number: the quantities the counter records.
const QUANTITIES = Object.values(_src_combatsimulator_data_combatTriggerDependencyDetailMap_json__WEBPACK_IMPORTED_MODULE_0__).flatMap((d) => Object.values(conditionMap)
    .filter((c) => c.allowedComparatorHrids.includes(GE) && ((d.isSingleTarget && c.isSingleTarget) || (d.isMultiTarget && c.isMultiTarget)))
    .map((c) => ({ key: short(d.hrid) + '/' + short(c.hrid), dependencyHrid: d.hrid, conditionHrid: c.hrid })));
const qKey = (t) => short(t.dependencyHrid) + '/' + short(t.conditionHrid);

// The owner's effective triggers, as setupDto.mjs and the engine build them.
function effectiveTriggers(setup, hrid) {
    const own = setup.triggerMap?.[hrid];
    if (own !== undefined && own !== null && own.every((t) => conditionMap[t.conditionHrid])) return structuredClone(own);
    if (own === null) return [];
    const d = hrid.startsWith('/abilities/') ? abilityDetailMap[hrid]?.defaultCombatTriggers : itemDetailMap[hrid]?.consumableDetail?.defaultCombatTriggers;
    return structuredClone(d || []);
}

// The player's slotted owners (abilities, food, drinks), in slot order.
function ownersOf(setup) {
    const out = [];
    (setup.abilities || []).forEach((a, i) => a?.abilityHrid && out.push({ hrid: a.abilityHrid, kind: 'ability', slot: i }));
    for (const [kind, key] of [['food', 'food'], ['drink', 'drinks']]) (setup[key]?.['/action_types/combat'] || []).forEach((x, i) => x?.itemHrid && out.push({ hrid: x.itemHrid, kind, slot: i }));
    return out;
}

// ---- The counter (a base-run probe; src/ is not changed) ----
// Puts one probe trigger in front of each owner's list of the named players. The engine evaluates an owner's terms
// only when it is off cooldown, so the probe sees exactly the moments the owner could fire. It records every
// QUANTITY there, computed by the engine's own Trigger code, and always passes (an empty list still always fires,
// so the probe changes no decision). It draws no Math.random: its reservoir has its own generator.
function installProbe(players, names, only, TriggerClass, cap = 4000) {
    const store = {}; // player -> owner hrid -> qkey -> { n, s: [] }
    let x = 0x2545f491;
    const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
    players.forEach((pl, i) => {
        const name = names[i];
        if (!only.includes(name)) return;
        for (const owner of [...pl.abilities, ...pl.food, ...pl.drinks]) {
            if (!owner) continue;
            const rec = ((store[name] ||= {})[owner.hrid] ||= {});
            const subs = QUANTITIES.map((q) => {
                const t = new TriggerClass(q.dependencyHrid, q.conditionHrid, GE, 0);
                const r = (rec[q.key] = { n: 0, s: [] });
                t.compareValue = (v) => { r.n++; if (r.s.length < cap) r.s.push(v); else { const j = Math.floor(rnd() * r.n); if (j < cap) r.s[j] = v; } return true; };
                return t;
            });
            const probe = { isActive: (source, target, friendlies, enemies, now) => { for (const t of subs) t.isActive(source, target, friendlies, enemies, now); return true; } };
            owner.triggers = [probe, ...owner.triggers];
        }
    });
    return store;
}

// A store cut down to percentiles 0..100 per quantity (what grid() needs), small enough to keep with the results.
function summarize(store) {
    const out = {};
    for (const [p, owners] of Object.entries(store)) for (const [h, qs] of Object.entries(owners)) for (const [k, r] of Object.entries(qs)) {
        if (!r.n) continue;
        const s = r.s.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
        ((out[p] ||= {})[h] ||= {})[k] = { n: r.n, s: Array.from({ length: 101 }, (_, q) => s[Math.min(s.length - 1, Math.floor(q / 100 * s.length))]) };
    }
    return out;
}

// Deciles (10%..90%) of the recorded values, rounded to the quantity's step and de-duplicated: the coarse grid.
function grid(samples, conditionHrid) {
    const s = samples.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (!s.length) return [];
    const step = /number_of|percentage/.test(conditionHrid) ? 1 : roundStep(s[Math.floor(s.length / 2)]);
    const out = new Set();
    for (let q = 1; q <= 9; q++) out.add(Math.round(s[Math.min(s.length - 1, Math.floor(q / 10 * s.length))] / step) * step);
    return [...out].sort((a, b) => a - b);
}
const roundStep = (m) => (m >= 10000 ? 500 : m >= 1000 ? 50 : m >= 100 ? 10 : 1);

// ---- Candidates ----
const TRIG = (p, hrid, kind, id, desc, triggers, extra = {}) => ({ id: `${p}:trig:${short(hrid)}:${id}`, kind: 'trigger', owner: hrid, groups: [`${p}:trigger:${hrid}`], player: p, monotone: false, desc: `${p} ${short(hrid)} ${_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.EN.trigger}: ${desc}`, ops: [{ op: 'trigger', player: p, hrid, triggers }], cost: { cost: 0, known: true, path: 'loadout tweak', note: '' }, ...extra });
// The words come from src/whatif/trigger-words.mjs (the one wording, which the window reads back and words in the page's language).
const termText = (t) => (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termWords)((0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf)(t));
const listText = (ts) => (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.listWords)(ts.map(_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf));
const setText = (t, value, cmp) => (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.changeWords)({ kind: 'set', term: (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf)(t), to: { ...(cmp ? { cmp: short(cmp) } : {}), value } });
// A trigger list as the report words it ("self current_hp <= 60 AND ..."); null when the list is empty (it always fires).
const triggerText = (ts) => (ts.length ? listText(ts) : null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// probe: store[player][owner] from installProbe (merged over seeds). opts.owners limits the owners searched;
// opts.fixed skips owners (his option: a fixed trigger); opts.user maps owner -> [trigger lists] he gave, which
// replace the generated candidates for that owner (3.5 item 5).
function triggerCands(setup, p, probe, opts = {}) {
    const out = [];
    for (const o of ownersOf(setup)) {
        if (o.kind === 'drink') continue; // Owner: drinks have 100% uptime, editing their triggers makes no sense
        const named = (xs) => xs?.some((x) => x === o.hrid || x === short(o.hrid)); // a full hrid or its last part
        if (opts.owners && !named(opts.owners)) continue;
        if (named(opts.fixed)) continue;
        const cur = effectiveTriggers(setup, o.hrid);
        if (opts.user?.[o.hrid]) { opts.user[o.hrid].forEach((ts, k) => !same(ts, cur) && out.push(TRIG(p, o.hrid, o.kind, 'user' + k, (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.changeWords)({ kind: 'list', terms: ts.map(_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf) }), ts))); continue; }
        const rec = probe?.[p]?.[o.hrid] || {};
        const g = (t) => grid(rec[qKey(t)]?.s || [], t.conditionHrid);
        const push = (id, desc, ts) => { if (!same(ts, cur) && !out.some((c) => c.owner === o.hrid && same(c.ops[0].triggers, ts))) out.push(TRIG(p, o.hrid, o.kind, id, desc, ts)); };
        // Sweet spot of each numeric term: its value over the grid (3.5 item 2).
        cur.forEach((t, i) => {
            if (!isNumeric(t)) return;
            for (const v of g(t)) push(`${i}=${v}`, setText(t, v), cur.map((x, j) => (j === i ? { ...x, value: v } : x)));
        });
        // Structure (3.5 item 4): drop a term, flip a comparator (at the grid's median), the game's default, and
        // added terms from a short list by what the owner does.
        cur.forEach((t, i) => {
            push(`drop${i}`, (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.changeWords)({ kind: 'drop', term: (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf)(t) }), cur.filter((_, j) => j !== i));
            if (isNumeric(t)) { const gv = g(t); const v = gv.length ? gv[Math.floor(gv.length / 2)] : t.value; push(`flip${i}`, setText(t, v, t.comparatorHrid === GE ? LE : GE), cur.map((x, j) => (j === i ? { ...x, comparatorHrid: x.comparatorHrid === GE ? LE : GE, value: v } : x))); }
        });
        const def = o.kind === 'ability' ? abilityDetailMap[o.hrid]?.defaultCombatTriggers : itemDetailMap[o.hrid]?.consumableDetail?.defaultCombatTriggers;
        if (def) push('default', (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.changeWords)({ kind: 'default', terms: def.map(_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf) }), structuredClone(def));
        for (const add of addedTerms(o, rec)) push(add.id, (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.changeWords)({ kind: 'add', term: (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf)(add.t) }), [...cur.filter((x) => !(x.dependencyHrid === add.t.dependencyHrid && x.conditionHrid === add.t.conditionHrid)), add.t]);
    }
    return out;
}

// Short generated list of added terms (3.5 item 4).
function addedTerms(o, rec) {
    const out = [];
    const q = (k) => rec[k]?.s || [];
    if (o.kind === 'ability') {
        const a = abilityDetailMap[o.hrid];
        // A costly ability: my current MP >= cost + x, at the quartiles of my MP seen when it could fire.
        if (a?.manaCost > 0) {
            const g = grid(q('self/current_mp'), P + 'conditions/current_mp');
            for (const v of [g[1], g[4], g[7]].filter((v) => v !== undefined && v > a.manaCost)) out.push({ id: `addmp=${v}`, t: { dependencyHrid: P + 'dependencies/self', conditionHrid: P + 'conditions/current_mp', comparatorHrid: GE, value: v } });
        }
        // An area ability: number of active enemies >= n, for each n seen above 1.
        if (a?.abilityEffects?.some((e) => e.targetType === 'allEnemies')) {
            for (const n of grid(q('all_enemies/number_of_active_units'), P + 'conditions/number_of_active_units').filter((n) => n >= 2)) out.push({ id: `addn=${n}`, t: { dependencyHrid: P + 'dependencies/all_enemies', conditionHrid: P + 'conditions/number_of_active_units', comparatorHrid: GE, value: n } });
        }
        // A debuff ability: its own debuff is inactive on the targeted enemy (a condition named for the debuff).
        const debuffs = (a?.abilityEffects || []).filter((e) => /nem/i.test(e.targetType)).flatMap((e) => (e.buffs || []).map((b) => short(b.uniqueHrid)));
        const cond = Object.values(conditionMap).find((c) => c.isSingleTarget && c.allowedComparatorHrids.includes(P + 'comparators/is_inactive') && debuffs.some((d) => d.startsWith(short(c.hrid))));
        if (cond) out.push({ id: 'adddebuff', t: { dependencyHrid: P + 'dependencies/targeted_enemy', conditionHrid: cond.hrid, comparatorHrid: P + 'comparators/is_inactive', value: 0 } });
    }
    return out;
}

// Local candidates for the coordinate-wise rounds (3.5 items 2-3): after a step changes an owner, each numeric term
// of its new list is tried one grid point down and up and halfway to each (a refinement around the accepted point).
function localCands(setup, p, probe, hrid) {
    const cur = effectiveTriggers(setup, hrid), out = [], rec = probe?.[p]?.[hrid] || {};
    const o = ownersOf(setup).find((x) => x.hrid === hrid);
    if (!o) return out;
    cur.forEach((t, i) => {
        if (!isNumeric(t)) return;
        const g = grid(rec[qKey(t)]?.s || [], t.conditionHrid);
        const lo = [...g].reverse().find((v) => v < t.value), hi = g.find((v) => v > t.value);
        const step = /number_of|percentage/.test(t.conditionHrid) ? 1 : roundStep(Math.abs(t.value) || 1);
        const mid = (a) => Math.round((a + t.value) / 2 / step) * step;
        for (const v of new Set([lo, hi, lo !== undefined ? mid(lo) : undefined, hi !== undefined ? mid(hi) : undefined])) {
            if (v === undefined || v === t.value) continue;
            const ts = cur.map((x, j) => (j === i ? { ...x, value: v } : x));
            out.push(TRIG(p, hrid, o.kind, `${i}=${v}`, setText(t, v), ts));
        }
    });
    return out;
}

// Merges probe stores of several seeds (reservoirs concatenated, counts summed).
function mergeProbes(stores) {
    const out = {};
    for (const s of stores) for (const [p, owners] of Object.entries(s)) for (const [h, qs] of Object.entries(owners)) for (const [k, r] of Object.entries(qs)) {
        const t = (((out[p] ||= {})[h] ||= {})[k] ||= { n: 0, s: [] });
        t.n += r.n; t.s.push(...r.s);
    }
    return out;
}

// The text of a merged trigger step: "A trigger: term 200 -> 4600" then "A trigger: term 4600 -> 3000" read "A trigger: term 200 -> 3000".
const joinTriggerDesc = (a, b) => {
    const split = (d) => { const m = /^(.*? trigger: )(.*) -> (.+)$/.exec(d); return m && { head: m[1], from: m[2], to: m[3] }; };
    const A = split(a), B = split(b);
    if (A && B && A.head === B.head) {
        const fa = /^(.*) (\S+)$/.exec(A.from), fb = /^(.*) (\S+)$/.exec(B.from);
        if ((fa && fb && fa[1] === fb[1] && fb[2] === A.to) || B.from === A.to) return `${A.head}${A.from} -> ${B.to}`;
    }
    return `${a}; ${_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.EN.then} ${b}`;
};


/***/ })

}]);
//# sourceMappingURL=tools_whatif_engine-pure_mjs-tools_whatif_triggers_mjs.66e149d3.js.map