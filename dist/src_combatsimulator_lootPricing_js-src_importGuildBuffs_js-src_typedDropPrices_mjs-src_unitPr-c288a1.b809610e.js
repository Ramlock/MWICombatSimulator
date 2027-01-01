/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/combatsimulator/lootPricing.js":
/*!********************************************!*\
  !*** ./src/combatsimulator/lootPricing.js ***!
  \********************************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   expectedDrops: () => (/* binding */ expectedDrops),
/* harmony export */   killGroups: () => (/* binding */ killGroups),
/* harmony export */   killedMonsters: () => (/* binding */ killedMonsters),
/* harmony export */   monsterDrops: () => (/* binding */ monsterDrops),
/* harmony export */   rolledDrops: () => (/* binding */ rolledDrops)
/* harmony export */ });
/* harmony import */ var _data_combatMonsterDetailMap_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./data/combatMonsterDetailMap.json */ "./src/combatsimulator/data/combatMonsterDetailMap.json");


// How a player's loot is priced: every monster kill with the drop rate, rare find and drop quantity the player has at that
// kill (SimResult.addDeath records them in killMultipliers). The one place of the drop arithmetic for the page (src/main.js
// calcDropMaps: rolledDrops and expectedDrops), tools/calibration/run.mjs and the what-if engine (tools/whatif/engine.mjs).

const isPlayerHrid = (hrid) => /^player\d+$/.test(hrid);

// The groups of a player's kills, one per set of multipliers they were made under:
// [{ dropRate, rareFind, dropQuantity, deaths: { monsterHrid: kills } }]. A result without the record (an older one)
// gives one group: its end-of-run multipliers over all its kills.
function killGroups(simResult, playerHrid) {
    const rec = simResult.killMultipliers?.[playerHrid];
    if (rec) return Object.values(rec);
    const deaths = {};
    for (const [hrid, n] of Object.entries(simResult.deaths)) if (!isPlayerHrid(hrid)) deaths[hrid] = n;
    return [{
        dropRate: simResult.dropRateMultiplier[playerHrid],
        rareFind: simResult.rareFindMultiplier[playerHrid],
        dropQuantity: simResult.combatDropQuantity[playerHrid],
        deaths,
    }];
}

// The monsters killed in the run, sorted (the page's order).
function killedMonsters(simResult) {
    return Object.keys(simResult.deaths).filter((hrid) => !isPlayerHrid(hrid)).sort();
}

// What one kill of a monster can drop for one group of multipliers: [{ itemHrid, dropRate, dropMin, dropMax }], the drop
// table then the rare drop table. dropRate is the party's chance per kill: a normal drop's is capped at 1 after the drop
// rate multiplier, a rare drop's is not capped (as before).
function monsterDrops(monsterHrid, difficultyTier, group) {
    const md = _data_combatMonsterDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[monsterHrid];
    const out = [];
    if (!md?.dropTable) return out;
    for (const drop of md.dropTable) {
        if (drop.minDifficultyTier > difficultyTier) continue;
        const multiplier = 1.0 + 0.2 * difficultyTier; // the game client's getScaledDropRate
        const dropRate = Math.min(1.0, multiplier * (drop.dropRate + (drop.dropRatePerDifficultyTier ?? 0) * difficultyTier));
        if (dropRate <= 0) continue;
        out.push({ itemHrid: drop.itemHrid, dropRate: Math.min(1.0, dropRate * group.dropRate), dropMin: drop.minCount, dropMax: drop.maxCount });
    }
    for (const drop of md.rareDropTable || []) {
        if (drop.minDifficultyTier > difficultyTier) continue;
        out.push({ itemHrid: drop.itemHrid, dropRate: drop.dropRate * group.rareFind, dropMin: drop.minCount, dropMax: drop.maxCount });
    }
    return out;
}

// A player's expected ("No RNG") drops of the run: Map itemHrid -> amount.
function expectedDrops(simResult, playerHrid) {
    const gap = simResult.debuffOnLevelGap[playerHrid];
    const n = simResult.numberOfPlayers;
    const groups = killGroups(simResult, playerHrid);
    const out = new Map();
    for (const monster of killedMonsters(simResult)) {
        for (const g of groups) {
            const kills = g.deaths[monster];
            if (!kills) continue;
            for (const d of monsterDrops(monster, simResult.difficultyTier, g)) {
                const amount = kills * d.dropRate * ((d.dropMax + d.dropMin) / 2) * (1 + gap) * (1 + g.dropQuantity) / n;
                out.set(d.itemHrid, (out.get(d.itemHrid) ?? 0) + amount);
            }
        }
    }
    return out;
}

// A fractional amount rounds up with the chance of its fraction.
function fidDropAmount(dropAmount, random) {
    if (Number.isInteger(dropAmount)) return dropAmount;
    const intPart = Math.floor(dropAmount);
    const fracPart = dropAmount - intPart;
    return random() < fracPart ? intPart + 1 : intPart;
}

// A player's drops of the run rolled kill by kill (the page's random drops): Map itemHrid -> amount. random: Math.random.
function rolledDrops(simResult, playerHrid, random = Math.random) {
    const gap = simResult.debuffOnLevelGap[playerHrid];
    const n = simResult.numberOfPlayers;
    const groups = killGroups(simResult, playerHrid);
    const out = new Map();
    for (const monster of killedMonsters(simResult)) {
        for (const g of groups) {
            const kills = g.deaths[monster];
            if (!kills) continue;
            const drops = monsterDrops(monster, simResult.difficultyTier, g);
            for (const d of drops) if (!out.has(d.itemHrid)) out.set(d.itemHrid, 0);
            for (let i = 0; i < kills; i++) {
                for (const d of drops) {
                    if (random() <= d.dropRate / n) {
                        const amount = Math.floor(random() * (d.dropMax - d.dropMin + 1) + d.dropMin) * (1 + gap) * (1 + g.dropQuantity);
                        out.set(d.itemHrid, out.get(d.itemHrid) + fidDropAmount(amount, random));
                    }
                }
            }
        }
    }
    return out;
}


/***/ }),

/***/ "./src/importGuildBuffs.js":
/*!*********************************!*\
  !*** ./src/importGuildBuffs.js ***!
  \*********************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (/* binding */ getImportedGuildBuffs)
/* harmony export */ });
/* harmony import */ var _combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatsimulator/data/guildBuffDetailMap.json */ "./src/combatsimulator/data/guildBuffDetailMap.json");
/* harmony import */ var _guildLevels_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./guildLevels.mjs */ "./src/guildLevels.mjs");
// Imported sets carry guild buffs in one of two shapes: the simulator's own
// `guildBuffs` keyed by hrid, or the game-side exporters'
// `guildCombatBuffLevels: {force, tempo, spirit, rarity, scholar}`.
// Returns one hrid-keyed map; `guildBuffs` wins where both name a buff.
// Exporter names with no matching combat guild buff are skipped. The reading is guildLevels (src/guildLevels.mjs).



function getImportedGuildBuffs(importSet) {
    return (0,_guildLevels_mjs__WEBPACK_IMPORTED_MODULE_1__.guildLevels)(importSet, (hrid) => !!_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[hrid]);
}


/***/ }),

/***/ "./src/guildLevels.mjs":
/*!*****************************!*\
  !*** ./src/guildLevels.mjs ***!
  \*****************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   exporterBuffHrid: () => (/* binding */ exporterBuffHrid),
/* harmony export */   guildLevels: () => (/* binding */ guildLevels)
/* harmony export */ });
// A setup's guild buff levels, in one place: the simulator's own `guildBuffs` keyed by hrid, or the game-side exporters'
// `guildCombatBuffLevels: {force, tempo, spirit, rarity, scholar}`. Returns one hrid-keyed map; `guildBuffs` wins where both name a
// buff. `known(hrid)`: whether the exporter name maps to a combat guild buff (names that do not are skipped). Pure (no data import), so
// the page, the what-if ops (src/whatif/applyOps.mjs) and the Node tools share it; src/importGuildBuffs.js passes the game's data.
const exporterBuffHrid = (name) => '/guild_buffs/' + name + '_combat';

function guildLevels(importSet, known = () => true) {
    const result = {};
    const levels = importSet?.guildCombatBuffLevels;
    if (levels && typeof levels === 'object') {
        for (const [name, level] of Object.entries(levels)) {
            const hrid = exporterBuffHrid(name);
            if (known(hrid)) result[hrid] = parseInt(level) || 0;
        }
    }
    const buffs = importSet?.guildBuffs;
    if (buffs && typeof buffs === 'object') Object.assign(result, buffs);
    return result;
}


/***/ }),

/***/ "./src/typedDropPrices.mjs":
/*!*********************************!*\
  !*** ./src/typedDropPrices.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   cleanTypedPrices: () => (/* binding */ cleanTypedPrices),
/* harmony export */   hasNoMarketPrice: () => (/* binding */ hasNoMarketPrice),
/* harmony export */   priceDrops: () => (/* binding */ priceDrops)
/* harmony export */ });
// Typed prices for drops with no market price (the new planet's drops before the live market lists them). A drop has no
// market price when a price list is loaded and does not know the item at all; an item the market lists (even with no
// orders, which falls back to its vendor price) is priced as before. One flow for the page (src/main.js) and the Node tools
// (tools/calibration/run.mjs, tools/whatif/engine.mjs).

// True when a price list is loaded and has no entry for the item. Coin always has a price.
function hasNoMarketPrice(prices, itemHrid) {
    if (itemHrid === '/items/coin') return false;
    return prices != null && !(itemHrid in prices);
}

// A typed price list from untrusted input (a prices file, the browser's storage): { itemHrid: price } keeping only
// finite prices >= 0. Anything else (not an object, a bad value) is dropped.
function cleanTypedPrices(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [hrid, v] of Object.entries(raw)) {
        const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
        if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[hrid] = n;
    }
    return out;
}

// Splits a drop map (Map itemHrid -> amount) into priced rows.
// marketPrice(itemHrid): the unit price of a drop that has a market price (the caller's own rule, unchanged).
// Returns { rows: [{ itemHrid, amount, price, unpriced, typed }], marketRevenue, typedRevenue, unpriced: rows with no
// market price }. An unpriced drop is worth its typed price, or 0 with no typed price (not counted in either revenue).
function priceDrops(drops, prices, typed, marketPrice) {
    const rows = [];
    let marketRevenue = 0, typedRevenue = 0;
    for (const [itemHrid, amount] of drops) {
        if (hasNoMarketPrice(prices, itemHrid)) {
            const t = typed?.[itemHrid];
            const isTyped = typeof t === 'number' && Number.isFinite(t) && t >= 0;
            const price = isTyped ? t : 0;
            typedRevenue += price * amount;
            rows.push({ itemHrid, amount, price, unpriced: true, typed: isTyped });
        } else {
            const price = marketPrice(itemHrid);
            marketRevenue += price * amount;
            rows.push({ itemHrid, amount, price, unpriced: false, typed: false });
        }
    }
    return { rows, marketRevenue, typedRevenue, unpriced: rows.filter((r) => r.unpriced) };
}


/***/ }),

/***/ "./src/unitPrice.mjs":
/*!***************************!*\
  !*** ./src/unitPrice.mjs ***!
  \***************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   COWBELL_BAG_TAX: () => (/* binding */ COWBELL_BAG_TAX),
/* harmony export */   addDerivedPrices: () => (/* binding */ addDerivedPrices),
/* harmony export */   isUntaxed: () => (/* binding */ isUntaxed),
/* harmony export */   unitPrice: () => (/* binding */ unitPrice)
/* harmony export */ });
// The unit price of an item for a price setting ('bid' or 'ask'): that side if it has orders, else the other side, else the vendor price.
// -1 when the price list is missing or does not know the item. Every price lookup (drops, consumables, chest contents) goes through here.
function unitPrice(prices, name, setting) {
    const item = prices?.[name];
    if (!item) return -1;
    const first = setting == 'bid' ? 'bid' : setting == 'ask' ? 'ask' : null;
    const second = first == 'bid' ? 'ask' : first == 'ask' ? 'bid' : null;
    if (first && item[first] !== -1) return item[first];
    if (second && item[second] !== -1) return item[second];
    return item['vendor'];
}

// The market tax on selling a Bag of 10 Cowbells; every other sale pays 4 %. Source: the game client's market object (TAX_RATE .04,
// COWBELL_TAX_RATE .18) and its market guide text ("18% for Bag of 10 Cowbells"), read on 2026-12-26.
const COWBELL_BAG_TAX = 0.18;
const COWBELL = '/items/cowbell', COWBELL_BAG = '/items/bag_of_10_cowbells';
const CHESTS = ['/items/small_treasure_chest', '/items/medium_treasure_chest', '/items/large_treasure_chest'];

// Adds the prices no market row gives to a price list ({ itemHrid: { ask, bid, vendor } }, -1 = no order), for the page's window.prices and
// the Node tools' lists alike: Coin (1); a Cowbell; the treasure chests, the expected value of their contents by unitPrice (a content with no
// price is worth nothing). It may run again on the same list with the other `cowbells`: it sets every one of these prices anew.
// cowbells (the player's setting, Price Settings; off by default and in every calibration tool): off, a Cowbell is 0, because a loose one can be
// neither sold nor bagged; on, a tenth of a Bag of 10 Cowbells after the bag's tax (so no tax comes off it again), each side from the same side of
// the bag, and 0 with no bag on the market.
// lootMap: openableLootDropMap.json.
function addDerivedPrices(prices, lootMap, { cowbells = false } = {}) {
    prices['/items/coin'] = { ask: 1, bid: 1, vendor: 1 };
    const bag = prices[COWBELL_BAG], cowbell = (side) => (!cowbells ? 0 : bag?.[side] > 0 ? bag[side] * (1 - COWBELL_BAG_TAX) / 10 : -1);
    prices[COWBELL] = { ask: cowbell('ask'), bid: cowbell('bid'), vendor: 0 };
    for (const chest of CHESTS) {
        const value = (side) => lootMap[chest].map((d) => Math.max(0, unitPrice(prices, d.itemHrid, side)) * d.dropRate * (d.maxCount + d.minCount) / 2).reduce((a, b) => a + b, 0);
        prices[chest] = { ask: value('ask'), bid: value('bid'), vendor: lootMap[chest].map((d) => prices[d.itemHrid]?.vendor ?? 0).reduce((a, b) => a + b, 0) };
    }
    return prices;
}

// True for an item whose price is already what its owner gets: Coin, and a Cowbell (its bag's tax is off it).
const isUntaxed = (itemHrid) => itemHrid === '/items/coin' || itemHrid === COWBELL;


/***/ }),

/***/ "./src/whatif/applyOps.mjs":
/*!*********************************!*\
  !*** ./src/whatif/applyOps.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   applyMeasured: () => (/* binding */ applyMeasured),
/* harmony export */   applyOps: () => (/* binding */ applyOps)
/* harmony export */ });
/* harmony import */ var _guildLevels_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../guildLevels.mjs */ "./src/guildLevels.mjs");
// The what-if ops: a list of edits applied to clones of the party's setup JSON (the simulator's solo export format plus
// a "name"), shared by the Node tools (tools/whatif/variants.mjs re-exports it) and the What-if window in the page.
// Browser-safe: no Node imports. Each op names its player. Ops:
//   { "op": "enhance", "player": "<player>", "slot": "ring", "delta": 1 }        slot = item location without prefix
//   { "op": "equip", "player": "<player>", "slot": "ring", "item": "/items/x", "level": 5 }
//   { "op": "food", "player": "<player>", "index": 0, "item": "/items/spaceberry_cake" }   item null empties the slot;
//       "replace": "/items/x" instead of "index" picks the slot holding that item
//   { "op": "drink", "player": "<player>", "index": 0, "item": "/items/x" }
//   { "op": "ability", "player": "<player>", "index": 3, "ability": "/abilities/life_drain", "level": 51 }
//       "replace": "/abilities/x" instead of "index" picks the slot holding it; no "level" keeps the slot's level; ability null empties the slot
//   { "op": "abilityLevel", "player": "<player>", "index": 3, "delta": 1 }
//   { "op": "abilityOrder", "player": "<player>", "order": [0, 2, 1, 3, 4] }   new slot i holds old slot order[i]
//   { "op": "unequip", "player": "<player>", "slot": "off_hand" }                empties the slot (a two-hand swap)
//   { "op": "level", "player": "<player>", "skill": "magic", "delta": 1 }        a combat skill level (player.<skill>Level)
//   { "op": "house", "player": "<player>", "room": "/house_rooms/dojo", "delta": 1 }
//   { "op": "trigger", "player": "<player>", "hrid": "/abilities/x", "triggers": [ ... ] }
//   { "op": "shrine", "player": "<player>", "buff": "/guild_buffs/force_combat", "delta": 1 }   a combat guild shrine buff level


function slotOf(setup, slot) {
    const it = setup.player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + slot);
    if (!it) throw new Error(`${setup.name} has nothing in slot ${slot}`);
    return it;
}

function applyOps(setups, ops = []) {
    const out = structuredClone(setups);
    for (const o of ops) {
        const s = out.find((x) => x.name === o.player);
        if (!s) throw new Error('No player ' + o.player);
        switch (o.op) {
            case 'enhance': slotOf(s, o.slot).enhancementLevel += o.delta; break;
            case 'equip': {
                const it = s.player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + o.slot);
                if (it) { it.itemHrid = o.item; it.enhancementLevel = o.level ?? 0; }
                else s.player.equipment.push({ itemLocationHrid: '/item_locations/' + o.slot, itemHrid: o.item, enhancementLevel: o.level ?? 0 });
                break;
            }
            case 'food':
            case 'drink': {
                const key = o.op === 'food' ? 'food' : 'drinks';
                const list = s[key]['/action_types/combat'];
                const i = o.replace ? list.findIndex((x) => x?.itemHrid === o.replace) : o.index;
                if (i < 0) throw new Error(`${s.name} has no ${o.replace}`);
                list[i] = o.item ? { itemHrid: o.item } : null;
                break;
            }
            case 'ability': {
                const i = o.replace ? s.abilities.findIndex((x) => x?.abilityHrid === o.replace) : o.index;
                if (i < 0) throw new Error(`${s.name} has no ${o.replace}`);
                s.abilities[i] = o.ability ? { abilityHrid: o.ability, level: o.level ?? s.abilities[i].level } : null;
                break;
            }
            case 'abilityLevel': s.abilities[o.index].level = Number(s.abilities[o.index].level) + o.delta; break;
            case 'abilityOrder': { const old = s.abilities; s.abilities = o.order.map((j) => old[j]); break; }
            case 'unequip': s.player.equipment = s.player.equipment.filter((e) => e.itemLocationHrid !== '/item_locations/' + o.slot); break;
            case 'level': { const k = o.skill + 'Level'; if (!(k in s.player)) throw new Error(`${s.name} has no ${k}`); s.player[k] = Number(s.player[k]) + o.delta; break; }
            case 'house': s.houseRooms[o.room] = (s.houseRooms[o.room] || 0) + o.delta; break;
            // The level now is read as the import reads it (guildLevels: guildBuffs wins over guildCombatBuffLevels); the new level goes into guildBuffs.
            case 'shrine': s.guildBuffs = { ...(s.guildBuffs || {}), [o.buff]: ((0,_guildLevels_mjs__WEBPACK_IMPORTED_MODULE_0__.guildLevels)(s)[o.buff] || 0) + o.delta }; break;
            case 'trigger': s.triggerMap = { ...(s.triggerMap || {}), [o.hrid]: o.triggers }; break;
            default: throw new Error('Unknown op ' + o.op);
        }
    }
    return out;
}

// Puts a search's changes on the page's party as the search measured them: the ops run on the party the search started from (`base`), and what they change is
// written over the page's own value, never added to it. So one press, two presses, or step 1 and then steps 1 to 2 all give the same setup, and what the player
// changed on the page elsewhere since the search stays. The hands are one place (a two-hand weapon and a main or off hand never stand together), and so is a
// food, drink or ability list that would hold one thing twice. `page` and `base` are setups with names; every player of the ops is in both.
const HANDS = ['main_hand', 'off_hand', 'two_hand'];
const COMBAT = '/action_types/combat';
function applyMeasured(page, base, ops = []) {
    const target = applyOps(base, ops), out = structuredClone(page);
    const loc = (slot) => '/item_locations/' + slot;
    const places = new Map(); // player and list ('food', 'drinks', 'abilities') -> the places the ops change; written once, at the end, from the final list
    const touch = (o, list, at) => { const k = o.player + '|' + list; places.set(k, { player: o.player, list, at: [...(places.get(k)?.at ?? []), ...at] }); };
    const listOf = (s, list) => (list === 'abilities' ? s.abilities : s[list]?.[COMBAT]) ?? [], idOf = (x) => x?.itemHrid ?? x?.abilityHrid;
    const placeOf = (o, list) => o.index ?? listOf(base.find((x) => x.name === o.player), list).findIndex((x) => idOf(x) === o.replace);
    for (const o of ops) {
        const s = out.find((x) => x.name === o.player), t = target.find((x) => x.name === o.player);
        if (!s || !t) throw new Error('No player ' + o.player);
        switch (o.op) {
            case 'enhance': case 'equip': case 'unequip': {
                const slots = (HANDS.includes(o.slot) ? HANDS : [o.slot]).map(loc), worn = t.player.equipment.filter((e) => slots.includes(e.itemLocationHrid));
                s.player.equipment = [...s.player.equipment.filter((e) => !slots.includes(e.itemLocationHrid)), ...structuredClone(worn)];
                break;
            }
            case 'food': touch(o, 'food', [placeOf(o, 'food')]); break;
            case 'drink': touch(o, 'drinks', [placeOf(o, 'drinks')]); break;
            case 'ability': case 'abilityLevel': touch(o, 'abilities', [placeOf(o, 'abilities')]); break;
            case 'abilityOrder': touch(o, 'abilities', o.order.flatMap((j, i) => (j !== i ? [i] : []))); break;
            case 'level': s.player[o.skill + 'Level'] = t.player[o.skill + 'Level']; break;
            case 'house': s.houseRooms = { ...(s.houseRooms || {}), [o.room]: t.houseRooms[o.room] }; break;
            case 'shrine': s.guildBuffs = { ...(s.guildBuffs || {}), [o.buff]: t.guildBuffs[o.buff] }; break;
            case 'trigger': s.triggerMap = { ...(s.triggerMap || {}), [o.hrid]: structuredClone(o.triggers) }; break;
            default: throw new Error('Unknown op ' + o.op);
        }
    }
    for (const { player, list, at } of places.values()) {
        const s = out.find((x) => x.name === player), mine = listOf(s, list), theirs = listOf(target.find((x) => x.name === player), list);
        const put = Array.from({ length: Math.max(mine.length, theirs.length) }, (_, i) => (at.includes(i) ? theirs : mine)[i] ?? null), held = put.map(idOf).filter(Boolean);
        const now = structuredClone(new Set(held).size < held.length ? theirs : put); // the whole measured list when one thing would stand twice
        if (list === 'abilities') s.abilities = now; else s[list] = { ...s[list], [COMBAT]: now };
    }
    return out;
}


/***/ }),

/***/ "./src/whatif/dungeon.mjs":
/*!********************************!*\
  !*** ./src/whatif/dungeon.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   DUNGEON_GOALS: () => (/* binding */ DUNGEON_GOALS),
/* harmony export */   FAILED_RUNS_LIMIT: () => (/* binding */ FAILED_RUNS_LIMIT),
/* harmony export */   TOKEN_VALUES: () => (/* binding */ TOKEN_VALUES),
/* harmony export */   WAVE_SHARE: () => (/* binding */ WAVE_SHARE),
/* harmony export */   dungeonFigures: () => (/* binding */ dungeonFigures),
/* harmony export */   dungeonOf: () => (/* binding */ dungeonOf),
/* harmony export */   goalFigure: () => (/* binding */ goalFigure),
/* harmony export */   isToken: () => (/* binding */ isToken),
/* harmony export */   keysAgainstChests: () => (/* binding */ keysAgainstChests),
/* harmony export */   keysRefusal: () => (/* binding */ keysRefusal),
/* harmony export */   measureOf: () => (/* binding */ measureOf),
/* harmony export */   refusalOf: () => (/* binding */ refusalOf),
/* harmony export */   runFigures: () => (/* binding */ runFigures),
/* harmony export */   runRewards: () => (/* binding */ runRewards),
/* harmony export */   runsOf: () => (/* binding */ runsOf),
/* harmony export */   tokenTrade: () => (/* binding */ tokenTrade),
/* harmony export */   tokensAtZero: () => (/* binding */ tokensAtZero),
/* harmony export */   waveShown: () => (/* binding */ waveShown)
/* harmony export */ });
// What a dungeon run is worth, and what a what-if search reads from a dungeon (docs/codebase/whatif-dungeons.md). Pure: the game maps and the prices
// are handed in, so the engine tools (tools/whatif/engine.mjs), the search core (tools/whatif/core.mjs) and the page read one set of rules.
//
// The rules, per player and completed run (a failed run costs no key and gives nothing; no monster loot is counted):
//   - the dungeon's own rewardDropTable (actionDetailMap.json), each entry at dropRate + dropRatePerDifficultyTier x tier, held in 0..1;
//   - an entry that needs a key to open (itemDetailMap openKeyItemHrid: the chest, and the refinement chest, which takes a chest key of its own) is
//     opened: its contents (openableLootDropMap.json) are the drops, and it costs one of its keys. It is left shut, for 0, when its key costs more
//     than what is in it, and only when everything in it has a price: an unknown price never makes a chest worthless;
//   - one entry key (dungeonInfo.keyItemHrid);
//   - a token is worth its best trade in the game's Dungeon Shop (dungeonShopItemDetailMap.json): the item's price over the tokens it takes.

const TOKEN_VALUES = ['shop', 'zero']; // how the search counts tokens: at the best shop trade (the default), or as 0
const DUNGEON_GOALS = ['runs', 'tokens']; // the goals only a dungeon has, beside 'profit' and 'exp'
// A party passes a tier when at most this share of its runs fails; one with more is searched for what gets it there first.
const FAILED_RUNS_LIMIT = 0.05;
// Up to this share of finished runs a party is ranked by the mean wave it reaches: with hardly a run finished, its profit says nothing about which change helps.
const WAVE_SHARE = 0.05;

// The dungeon an action is ({ hrid, maxTier, maxPartySize, info }), or null for any other place.
function dungeonOf(action) {
    const z = action?.combatZoneInfo;
    if (!z?.isDungeon) return null;
    return { hrid: action.hrid, maxTier: action.maxDifficulty, maxPartySize: action.maxPartySize, info: z.dungeonInfo };
}

const meanCount = (d) => (d.minCount + d.maxCount) / 2;
const rateAt = (d, tier) => Math.min(1, Math.max(0, d.dropRate + (d.dropRatePerDifficultyTier ?? 0) * tier));

// What one completed run gives one player on average, and the keys it takes: { drops, keys, shut }, drops and keys each a Map itemHrid -> count, shut
// the chests not worth their key. valueOf(itemHrid): one item sold, after tax, or null with no price known; keyCost(itemHrid): one key bought, or null.
function runRewards(dungeon, tier, { items, openables, valueOf, keyCost }) {
    const drops = new Map(), keys = new Map(), shut = [];
    const add = (map, hrid, n) => { if (n > 0) map.set(hrid, (map.get(hrid) ?? 0) + n); };
    add(keys, dungeon.info.keyItemHrid, 1);
    for (const r of dungeon.info.rewardDropTable ?? []) {
        const n = rateAt(r, tier) * meanCount(r), key = items[r.itemHrid]?.openKeyItemHrid;
        if (!key || !openables[r.itemHrid]) { add(drops, r.itemHrid, n); continue; }
        const inside = openables[r.itemHrid].map((c) => ({ hrid: c.itemHrid, n: rateAt(c, 0) * meanCount(c), value: valueOf(c.itemHrid) }));
        if (keyCost(key) !== null && inside.every((c) => c.value !== null) && inside.reduce((a, c) => a + c.n * c.value, 0) < keyCost(key)) { if (n > 0) shut.push(r.itemHrid); continue; }
        add(keys, key, n);
        for (const c of inside) add(drops, c.hrid, n * c.n);
    }
    return { drops, keys, shut };
}

// A dungeon token: a currency other than coin.
const isToken = (items, hrid) => hrid !== '/items/coin' && items[hrid]?.categoryHrid === '/item_categories/currency';

// The best trade of one token in the shop: { price (before tax, per token), itemHrid, count }, or null when the shop data has no priced trade for it.
// unitPrice(itemHrid): the item's market price before tax, 0 when it has none (a cape is never priced, so it is never the trade).
function tokenTrade(token, shop, unitPrice) {
    let best = null;
    for (const s of Object.values(shop)) {
        if (s.costs?.length !== 1 || s.costs[0].itemHrid !== token) continue;
        const price = unitPrice(s.itemHrid) / s.costs[0].count;
        if (price > 0 && (!best || price > best.price)) best = { price, itemHrid: s.itemHrid, count: s.costs[0].count };
    }
    return best;
}

// ---- Reading a dungeon's checkpoints (engine.mjs metrics: `dungeon` on the checkpoint, tokenValuePerDay and keysPerDay per player and party) ----

// The same checkpoint with its tokens worth 0. The stored runs always hold the tokens at their shop trade, so the setting needs no new run.
function tokensAtZero(cp, tax) {
    if (!cp.dungeon || cp.dungeon.tokensAtZero) return cp;
    const less = (p) => { const post = p.tokenValuePerDay, pre = post / (1 - tax); return { ...p, incomePerDay: p.incomePerDay - pre, profitPerDay: p.profitPerDay - pre, profitAfterTaxPerDay: p.profitAfterTaxPerDay - post }; };
    return { ...cp, party: less(cp.party), players: Object.fromEntries(Object.entries(cp.players).map(([n, p]) => [n, less(p)])), dungeon: { ...cp.dungeon, tokensAtZero: true } };
}

// The party figure of a goal at one checkpoint. Everyone in the party gets a run's chest and tokens, so both dungeon goals are party totals:
// divided by the party's size they read as completed runs an hour, and one player's token value a day.
function goalFigure(cp, goal) {
    if (goal === 'exp') return cp.party.expPerHour;
    if (goal === 'runs') return cp.dungeon.completedPerHour * Object.keys(cp.players).length;
    if (goal === 'tokens') return cp.party.tokenValuePerDay;
    if (goal === 'wave') return (cp.dungeon.wave ?? 0) * Object.keys(cp.players).length; // no goal to ask for: what a failing party is ranked by (measureOf)
    return cp.party.profitAfterTaxPerDay;
}

// How a setup's runs went, over its checkpoints: { share (of finished runs, 0 when none ended), wave (the mean one) }.
function runsOf(cps) {
    const ended = cps.reduce((a, cp) => a + cp.dungeon.completed + cp.dungeon.failed, 0);
    if (!ended) return { share: 0, wave: 0 };
    return { share: cps.reduce((a, cp) => a + cp.dungeon.completed, 0) / ended, wave: cps.reduce((a, cp) => a + (cp.dungeon.wave ?? 0) * (cp.dungeon.completed + cp.dungeon.failed), 0) / ended };
}
// What a stage ranks its rows by: 'wave' while the last row that would go on finishes WAVE_SHARE of its runs or fewer, else the search's own goal. EXP is paid for
// every wave, in a failed run too, so it always ranks by itself. pools: [{ rows: [{ share, wave }], keep }], one per place in the result that is decided on its own.
function measureOf(goal, pools) {
    if (goal === 'exp') return goal;
    const last = ({ rows, keep }) => [...rows].sort((a, b) => b.wave - a.wave)[Math.min(keep, rows.length) - 1];
    return pools.some((p) => p.rows.length && last(p).share <= WAVE_SHARE) ? 'wave' : goal;
}

// One figure from a list with one value per seed: { v, pm }, the mean and its margin at the caller's coverage (tOf(df): the t multiplier; none with one seed).
function figOf(xs, tOf) {
    const k = xs.length, v = xs.reduce((a, x) => a + x, 0) / k;
    return { v, pm: k > 1 ? tOf(k - 1) * Math.sqrt(xs.reduce((a, x) => a + (x - v) ** 2, 0) / (k - 1) / k) : null };
}
// How a party's runs go: the completed runs an hour, the failed share and the mean wave reached (a completed run counts as one wave more than the dungeon has:
// lastWave + 1), one checkpoint per seed. The last two are of all the runs (not the mean of the seeds' figures), their margins from the seeds' own; null when no run ended.
function runFigures(cps, tOf) {
    const runsOf = (cp) => cp.dungeon.completed + cp.dungeon.failed, ended = cps.filter((cp) => cp.dungeon.failedShare !== null), runs = ended.reduce((a, cp) => a + runsOf(cp), 0);
    const ofRuns = (f) => (ended.length ? { v: ended.reduce((a, cp) => a + f(cp) * runsOf(cp), 0) / runs, pm: ended.length === cps.length ? figOf(cps.map(f), tOf).pm : null } : null);
    return { completedPerHour: figOf(cps.map((cp) => cp.dungeon.completedPerHour), tOf), failedShare: ofRuns((cp) => cp.dungeon.failedShare), wave: ofRuns((cp) => cp.dungeon.wave), lastWave: cps[0].dungeon.lastWave };
}

// The mean wave of runFigures as a player reads it: a completed run reached the last wave, not the one past it that the ranking counts, so the figure never
// names a wave the dungeon does not have. { v, pm, finished (every run completed) }, null when no run ended. The margin is the ranking's, a little wide here.
function waveShown(f) {
    if (!f?.wave) return null;
    const done = 1 - (f.failedShare?.v ?? 1);
    return { v: Math.min(f.lastWave ?? Infinity, f.wave.v - done), pm: f.wave.pm, finished: done === 1 };
}

// The figures of a dungeon from its base runs, one checkpoint per seed: each { v, pm } (figOf).
function dungeonFigures(cps, tOf) {
    const fig = (xs) => figOf(xs, tOf);
    const withTokens = (cp) => cp.party.profitAfterTaxPerDay + (cp.dungeon.tokensAtZero ? cp.party.tokenValuePerDay : 0);
    const sum = (f) => cps.reduce((a, cp) => a + f(cp), 0);
    return {
        seeds: cps.length, simHours: sum((cp) => cp.simHours), completed: sum((cp) => cp.dungeon.completed), failed: sum((cp) => cp.dungeon.failed), ...runFigures(cps, tOf),
        profitPerDay: fig(cps.map(withTokens)), profitTokensZeroPerDay: fig(cps.map((cp) => withTokens(cp) - cp.party.tokenValuePerDay)),
        tokenValuePerDay: fig(cps.map((cp) => cp.party.tokenValuePerDay)), expPerHour: fig(cps.map((cp) => cp.party.expPerHour)), deathsPerHour: fig(cps.map((cp) => cp.party.deathsPerHour)),
        perRun: cps[0].dungeon.perRun,
    };
}

// Why a search for profit is not started at all, before any run, or null. One finished run's keys against its chests, per player, at the search's own
// prices and token setting (perRun: engine.mjs dungeonRun). A faster party spends less food and drink a run, but the keys' price does not move: with
// keys that cost more than the chests are worth, no change can make the dungeon pay. Food and drink are left out on purpose: a party that loses Coin
// to them today is searched. A reward that could be sold and has no known price (perRun.unknown) may be worth anything, so it is never refused then.
// { reason: 'keys-over-chests', chests, keys, tokens }.
function keysRefusal(perRun, goal, tokens = 'shop') {
    if (goal !== 'profit') return null;
    const { chests, keys, unknown } = keysAgainstChests(perRun, tokens);
    return keys > chests && !unknown.length ? { reason: 'keys-over-chests', chests, keys, tokens } : null;
}

// One finished run's chests and keys, in Coin per player, and the rewards with no known price that could still change the answer: with the tokens
// counted as 0, a token's price is no longer one of them.
function keysAgainstChests(perRun, tokens = 'shop') {
    const zero = tokens === 'zero';
    return { chests: perRun.reward - (zero ? perRun.tokenValue : 0), keys: perRun.keysCost, unknown: (perRun.unknown ?? []).filter((h) => !(zero && h in perRun.tokens)) };
}

// Why a measured dungeon is not searched, or null: { reason: 'no-run' } (no run ended in the measured hours) or { reason: 'no-token-price', tokens } (the token
// goal with no shop trade known for the dungeon's token). A tier the party often fails is searched (measureOf); a result from before that has the reason 'failed-runs'.
function refusalOf(figures, goal) {
    if (!figures.failedShare) return { reason: 'no-run' };
    if (goal === 'tokens' && figures.perRun.tokensUnpriced.length) return { reason: 'no-token-price', tokens: figures.perRun.tokensUnpriced };
    return null;
}


/***/ }),

/***/ "./src/whatif/seals.mjs":
/*!******************************!*\
  !*** ./src/whatif/seals.mjs ***!
  \******************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   parseSeals: () => (/* binding */ parseSeals),
/* harmony export */   sealHrids: () => (/* binding */ sealHrids),
/* harmony export */   sealsOf: () => (/* binding */ sealsOf)
/* harmony export */ });
// The seals ticked on the simulator page (Personal Buffs), as a What-if search carries them: { "<player name>": "seal_of_damage+seal_of_wisdom" }, only the players that
// have one, null when nobody has. One text per player, so the request, the runner's argument (--seals "<player>=<seals>,...") and the run key hold the same value.
// Seals are part of the party a search starts from, as MooPass is; they are no change it tries.

const SEAL = /^seal_of_[a-z_]+$/;
// slots: [{ id: "1", name }], the players in the simulation; hridsOf("player1"): the seal items ticked for that player (simSetup.js personalBuffHrids).
function sealsOf(slots, hridsOf) {
    const out = Object.fromEntries(slots.map((s) => [s.name, hridsOf('player' + s.id).map((h) => h.split('/').pop()).join('+')]).filter(([, seals]) => seals));
    return Object.keys(out).length ? out : null;
}
// The runner's argument read back; null when there is none. An unknown player or something that is no seal is refused, so a search never runs without a seal it was asked for.
function parseSeals(text, names) {
    if (typeof text !== 'string' || !text) return null;
    return Object.fromEntries(text.split(',').map((entry) => {
        const at = entry.lastIndexOf('='), name = entry.slice(0, at), seals = entry.slice(at + 1);
        if (at < 1 || !names.includes(name) || !seals.split('+').every((s) => SEAL.test(s))) throw new Error('--seals: ' + entry + ' is not "<player>=<seal>+<seal>"');
        return [name, seals];
    }));
}
const sealHrids = (seals, name) => (seals?.[name] ? seals[name].split('+').map((s) => '/items/' + s) : []);


/***/ }),

/***/ "./src/whatif/searchWorker.mjs":
/*!*************************************!*\
  !*** ./src/whatif/searchWorker.mjs ***!
  \*************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _tools_whatif_runTask_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../tools/whatif/runTask.mjs */ "./tools/whatif/runTask.mjs");
/* harmony import */ var _tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../tools/whatif/engine-pure.mjs */ "./tools/whatif/engine-pure.mjs");
/* harmony import */ var _tools_whatif_probe_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../../tools/whatif/probe.mjs */ "./tools/whatif/probe.mjs");
/* harmony import */ var _combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../combatsimulator/dataSet.js */ "./src/combatsimulator/dataSet.js");
// The page's search Web Worker: runs the what-if search's tasks (tools/whatif/runTask.mjs, the same function the Node run process calls) with the
// pure engine (tools/whatif/engine-pure.mjs). Nothing is read in the worker: the party's setups and the market table arrive in one 'init' message;
// a task message carries only the task (its ops, seed, checkpoints, options).
// A call message runs one of the sim seam's engine calls (the core's sim.probeRun, sim.measureNeed, sim.measureAbility) with its own options, which carry their setups.
//   in   { type: 'init', setups, market, rules }    { type: 'task', id, task }    { type: 'call', id, fn: 'probeRun' | 'measureNeed' | 'measureAbility', opts }
//   out  { id, result }  or  { id, error }   (one per task or call)





let setups = null, market = null;
const tables = {}; // the price table with and without cowbells (a run's option, as engine.mjs loadPrices), made when first asked for
const tableOf = (opts) => tables[opts?.cowbells === true] ??= (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_1__.buildPrices)(market, { cowbells: opts?.cowbells === true });

self.onmessage = async (e) => {
    const m = e.data;
    if (m.type === 'init') { (0,_combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_3__.useRules)(m.rules); setups = m.setups; market = m.market; return; }
    if (m.type !== 'task' && m.type !== 'call') return;
    try {
        if (!market) throw new Error(m.type + ' before init');
        // options.prices is a file name in Node; here the table is already data.
        const run = (opts) => (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_1__.runParty)({ ...opts, priceTable: tableOf(opts) });
        const result = m.type === 'task' ? await (0,_tools_whatif_runTask_mjs__WEBPACK_IMPORTED_MODULE_0__.runTask)(m.task, { runParty: run, setups })
            : m.fn === 'probeRun' ? await (0,_tools_whatif_probe_mjs__WEBPACK_IMPORTED_MODULE_2__.probeRun)(run, m.opts)
            : m.fn === 'measureNeed' ? await (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_1__.measureNeed)({ ...m.opts, priceTable: tableOf(m.opts) })
            : m.fn === 'measureAbility' ? await (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_1__.measureAbility)({ ...m.opts, priceTable: tableOf(m.opts) })
            : (() => { throw new Error('unknown call ' + m.fn); })();
        self.postMessage({ id: m.id, result });
    } catch (err) {
        self.postMessage({ id: m.id, error: String(err && err.stack || err) });
    }
};


/***/ }),

/***/ "./src/whatif/trigger-words.mjs":
/*!**************************************!*\
  !*** ./src/whatif/trigger-words.mjs ***!
  \**************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   CHARGING: () => (/* binding */ CHARGING),
/* harmony export */   EN: () => (/* binding */ EN),
/* harmony export */   changeWords: () => (/* binding */ changeWords),
/* harmony export */   chargeNote: () => (/* binding */ chargeNote),
/* harmony export */   chargeTexts: () => (/* binding */ chargeTexts),
/* harmony export */   listWords: () => (/* binding */ listWords),
/* harmony export */   readChange: () => (/* binding */ readChange),
/* harmony export */   readList: () => (/* binding */ readList),
/* harmony export */   termOf: () => (/* binding */ termOf),
/* harmony export */   termWords: () => (/* binding */ termWords)
/* harmony export */ });
// The one wording of a trigger change, for the runner and the window. The runner words a change with EN and no game names: that is the
// change's text in a result (its desc, "<owner> trigger: <change>"), and the form the window reads back (readChange). The window words the
// same change with its own strings (the page's language) and the game's official names (js/i18n.js, through namesFrom).
// A term: { dep, cond, cmp, value? } (the last part of each game id: dependency, condition, comparator; value only for >= and <=).
// A change: { kind: 'list', terms } (that list; empty: always) | { kind: 'default', terms } (the game's default list) | { kind: 'drop', term }
// | { kind: 'add', term } | { kind: 'set', term, to: { cmp?, value } } (one term's value, and its comparator when it flips).
// words: { trigger, always, and, then, gameDefault, drop, add }; the last three hold {x}, where the list or the term goes.
const EN = { trigger: 'trigger', always: 'always', and: 'AND', then: 'then', gameDefault: 'game default ({x})', drop: 'drop {x}', add: 'add {x}' };
const SIGN = { greater_than_equal: '>=', less_than_equal: '<=' };
const SIGNED = { '>=': 'greater_than_equal', '<=': 'less_than_equal' };
const noNames = () => null;
const fill = (template, x) => String(template).replace('{x}', x);
// names(kind, slug): the game's word for a dependency ('dep'), condition ('cond') or comparator ('cmp'), or null (the id is shown).
const termWords = (t, names = noNames) => [names('dep', t.dep) ?? t.dep, names('cond', t.cond) ?? t.cond, SIGN[t.cmp] ?? names('cmp', t.cmp) ?? t.cmp, ...(t.value !== undefined ? [t.value] : [])].join(' ');
const listWords = (ts, w = EN, names = noNames) => (ts.length ? ts.map((t) => termWords(t, names)).join(` ${w.and} `) : w.always);
function changeWords(c, w = EN, names = noNames) {
    if (c.kind === 'default') return fill(w.gameDefault, listWords(c.terms, w, names));
    if (c.kind === 'drop') return fill(w.drop, termWords(c.term, names));
    if (c.kind === 'add') return fill(w.add, termWords(c.term, names));
    if (c.kind === 'set') return `${termWords(c.term, names)} -> ${c.to.cmp ? SIGN[c.to.cmp] + ' ' : ''}${c.to.value}`;
    return listWords(c.terms, w, names);
}
// A game trigger term ({ dependencyHrid, conditionHrid, comparatorHrid, value }) as a term; `numeric`: its value counts (>= and <=).
const slug = (hrid) => String(hrid).split('/').pop();
const termOf = (t) => ({ dep: slug(t.dependencyHrid), cond: slug(t.conditionHrid), cmp: slug(t.comparatorHrid), ...(SIGN[slug(t.comparatorHrid)] ? { value: t.value } : {}) });

// A loadout's abilities kept for an enemy's charge (their trigger candidate's id is CHARGING, tools/whatif/triggers.mjs loadoutTriggers), each as the text of a
// trigger change: "<ability> trigger: <list>". row: { triggers: { <ability>: the candidate's id }, ops }. chargeNote: the same after a loadout's text.
const CHARGING = 'charging';
const chargeTexts = (row) => (row.ops || []).filter((o) => o.op === 'trigger' && row.triggers?.[o.hrid] === CHARGING).map((o) => `${slug(o.hrid)} ${EN.trigger}: ${listWords(o.triggers.map(termOf))}`);
const chargeNote = (row) => chargeTexts(row).map((x) => '; ' + x).join('');

// Reading the runner's text back (changeWords with EN): a change, or null when the text is not one (it is then shown as it is).
const ID = /^[a-z][a-z0-9_]*$/;
function readTerm(s) {
    const p = String(s).trim().split(' ');
    if (p.length < 3 || p.length > 4 || !ID.test(p[0]) || !ID.test(p[1])) return null;
    const signed = SIGNED[p[2]];
    if (signed) return p.length === 4 && p[3] !== '' && Number.isFinite(Number(p[3])) ? { dep: p[0], cond: p[1], cmp: signed, value: Number(p[3]) } : null;
    return p.length === 3 && ID.test(p[2]) ? { dep: p[0], cond: p[1], cmp: p[2] } : null;
}
function readList(s) {
    if (s === EN.always) return [];
    const ts = String(s).split(` ${EN.and} `).map(readTerm);
    return ts.every(Boolean) ? ts : null;
}
function readChange(s) {
    let m;
    if ((m = /^game default \((.*)\)$/.exec(s))) { const terms = readList(m[1]); return terms && { kind: 'default', terms }; }
    if ((m = /^(drop|add) (.*)$/.exec(s))) { const term = readTerm(m[2]); return term && { kind: m[1], term }; }
    if ((m = /^(.*) -> (?:(>=|<=) )?(-?[0-9.]+)$/.exec(s))) { const term = readTerm(m[1]); return term && { kind: 'set', term, to: { ...(m[2] ? { cmp: SIGNED[m[2]] } : {}), value: Number(m[3]) } }; }
    const terms = readList(s);
    return terms && { kind: 'list', terms };
}


/***/ }),

/***/ "./tools/whatif/probe.mjs":
/*!********************************!*\
  !*** ./tools/whatif/probe.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   probeRun: () => (/* binding */ probeRun)
/* harmony export */ });
/* harmony import */ var _src_combatsimulator_trigger_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/combatsimulator/trigger.js */ "./src/combatsimulator/trigger.js");
/* harmony import */ var _triggers_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./triggers.mjs */ "./tools/whatif/triggers.mjs");
// The trigger counter's run (docs/proposals/what-if.md 3.5; triggers.mjs installProbe): one seeded run of the base party with the probe installed, cut to
// percentiles. Pure (static imports only), so a Node run process and a page worker call the same function: the probe lives inside the run, and only the
// summary (plain numbers) comes out. `runParty` is the shell's own run function (opts as engine-pure.mjs runParty takes them, prices in place).
// opts: the run's own options plus `players`, the names whose owners are probed. Resolves { checkpoints, probe } (probe = triggers.mjs summarize).



async function probeRun(runParty, { players, ...opts }) {
    let store;
    const res = await runParty({ ...opts, onPlayers: (pls, names) => { store = (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_1__.installProbe)(pls, names, players, _src_combatsimulator_trigger_js__WEBPACK_IMPORTED_MODULE_0__["default"]); } });
    return { checkpoints: res.checkpoints, probe: (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_1__.summarize)(store) };
}


/***/ }),

/***/ "./tools/whatif/runTask.mjs":
/*!**********************************!*\
  !*** ./tools/whatif/runTask.mjs ***!
  \**********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   runTask: () => (/* binding */ runTask)
/* harmony export */ });
/* harmony import */ var _src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/applyOps.mjs */ "./src/whatif/applyOps.mjs");
// The one function that runs a search task (a variant on a seed): apply the task's ops to the party's setups, run the engine, answer with the
// run's result. Called by the Node run process (batch.mjs --child) and by the page's Web Worker (src/whatif/searchWorker.mjs).
// Pure: no node: module, no file read, no import.meta, no computed import(); a bundler loads it as it is.
// task    { variant, ops, seed, checkpoints, options, ... } as the core's ensure() builds it (core.mjs); extra fields (setupsDir, tag, h) are not read here.
// ctx     { runParty, setups }: runParty(opts) is the engine's run (engine.mjs in Node, engine-pure.mjs with the price table in the page);
//         setups is the party's base setup JSON, which the ops are applied to a clone of (the base is never changed).
// Resolves with { variant, seed, wallSeconds, checkpoints }.


async function runTask(task, { runParty, setups }) {
    const res = await runParty({ ...task.options, setups: (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups, task.ops), seed: task.seed, checkpoints: task.checkpoints });
    return { variant: task.variant, seed: task.seed, ...res };
}


/***/ }),

/***/ "./src/combatsimulator/data/abilitySlotsLevelRequirementList.json":
/*!************************************************************************!*\
  !*** ./src/combatsimulator/data/abilitySlotsLevelRequirementList.json ***!
  \************************************************************************/
/***/ ((module) => {

module.exports = [0,1,1,20,50,90];

/***/ }),

/***/ "./src/combatsimulator/data/combatTriggerConditionDetailMap.json":
/*!***********************************************************************!*\
  !*** ./src/combatsimulator/data/combatTriggerConditionDetailMap.json ***!
  \***********************************************************************/
/***/ ((module) => {

module.exports = /*#__PURE__*/JSON.parse('{"/combat_trigger_conditions/attack_coffee":{"hrid":"/combat_trigger_conditions/attack_coffee","name":"Attack Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":11},"/combat_trigger_conditions/berserk":{"hrid":"/combat_trigger_conditions/berserk","name":"Berserk","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":27},"/combat_trigger_conditions/blind_status":{"hrid":"/combat_trigger_conditions/blind_status","name":"Blind Status","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":53},"/combat_trigger_conditions/boss_status":{"hrid":"/combat_trigger_conditions/boss_status","name":"Boss Status","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":56},"/combat_trigger_conditions/channeling_coffee":{"hrid":"/combat_trigger_conditions/channeling_coffee","name":"Channeling Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":18},"/combat_trigger_conditions/charging_status":{"hrid":"/combat_trigger_conditions/charging_status","name":"Charging Status","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":57},"/combat_trigger_conditions/crippling_slash":{"hrid":"/combat_trigger_conditions/crippling_slash","name":"Crippling Slash Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":42},"/combat_trigger_conditions/critical_aura":{"hrid":"/combat_trigger_conditions/critical_aura","name":"Critical Aura","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":38},"/combat_trigger_conditions/critical_coffee":{"hrid":"/combat_trigger_conditions/critical_coffee","name":"Critical Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":19},"/combat_trigger_conditions/current_hp":{"hrid":"/combat_trigger_conditions/current_hp","name":"Current Hp","isSingleTarget":true,"isMultiTarget":true,"allowedComparatorHrids":["/combat_trigger_comparators/greater_than_equal","/combat_trigger_comparators/less_than_equal"],"sortIndex":5},"/combat_trigger_conditions/current_mp":{"hrid":"/combat_trigger_conditions/current_mp","name":"Current Mp","isSingleTarget":true,"isMultiTarget":true,"allowedComparatorHrids":["/combat_trigger_comparators/greater_than_equal","/combat_trigger_comparators/less_than_equal"],"sortIndex":7},"/combat_trigger_conditions/curse":{"hrid":"/combat_trigger_conditions/curse","name":"Curse","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":51},"/combat_trigger_conditions/defense_coffee":{"hrid":"/combat_trigger_conditions/defense_coffee","name":"Defense Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":10},"/combat_trigger_conditions/dragon_scale_coffee":{"hrid":"/combat_trigger_conditions/dragon_scale_coffee","name":"Dragon Scale Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":20},"/combat_trigger_conditions/elemental_affinity":{"hrid":"/combat_trigger_conditions/elemental_affinity","name":"Elemental Affinity","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":29},"/combat_trigger_conditions/elusiveness":{"hrid":"/combat_trigger_conditions/elusiveness","name":"Elusiveness","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":25},"/combat_trigger_conditions/enrage":{"hrid":"/combat_trigger_conditions/enrage","name":"Enrage","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":52},"/combat_trigger_conditions/fierce_aura":{"hrid":"/combat_trigger_conditions/fierce_aura","name":"Fierce Aura","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":37},"/combat_trigger_conditions/fracturing_impact":{"hrid":"/combat_trigger_conditions/fracturing_impact","name":"Fracturing Impact Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":43},"/combat_trigger_conditions/frenzy":{"hrid":"/combat_trigger_conditions/frenzy","name":"Frenzy","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":28},"/combat_trigger_conditions/frost_surge":{"hrid":"/combat_trigger_conditions/frost_surge","name":"Frost Surge Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":46},"/combat_trigger_conditions/fury":{"hrid":"/combat_trigger_conditions/fury","name":"Fury","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":50},"/combat_trigger_conditions/guardian_aura":{"hrid":"/combat_trigger_conditions/guardian_aura","name":"Guardian Aura","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":36},"/combat_trigger_conditions/ice_spear":{"hrid":"/combat_trigger_conditions/ice_spear","name":"Ice Spear Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":45},"/combat_trigger_conditions/insanity":{"hrid":"/combat_trigger_conditions/insanity","name":"Insanity","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":33},"/combat_trigger_conditions/intelligence_coffee":{"hrid":"/combat_trigger_conditions/intelligence_coffee","name":"Intelligence Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":9},"/combat_trigger_conditions/invincible":{"hrid":"/combat_trigger_conditions/invincible","name":"Invincible","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":34},"/combat_trigger_conditions/lowest_hp_percentage":{"hrid":"/combat_trigger_conditions/lowest_hp_percentage","name":"Lowest HP %","isSingleTarget":false,"isMultiTarget":true,"allowedComparatorHrids":["/combat_trigger_comparators/greater_than_equal","/combat_trigger_comparators/less_than_equal"],"sortIndex":3},"/combat_trigger_conditions/lucky_coffee":{"hrid":"/combat_trigger_conditions/lucky_coffee","name":"Lucky Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":16},"/combat_trigger_conditions/magic_coffee":{"hrid":"/combat_trigger_conditions/magic_coffee","name":"Magic Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":14},"/combat_trigger_conditions/maim":{"hrid":"/combat_trigger_conditions/maim","name":"Maim Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":41},"/combat_trigger_conditions/mana_spring":{"hrid":"/combat_trigger_conditions/mana_spring","name":"Mana Spring","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":21},"/combat_trigger_conditions/melee_coffee":{"hrid":"/combat_trigger_conditions/melee_coffee","name":"Melee Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":12},"/combat_trigger_conditions/missing_hp":{"hrid":"/combat_trigger_conditions/missing_hp","name":"Missing Hp","isSingleTarget":true,"isMultiTarget":true,"allowedComparatorHrids":["/combat_trigger_comparators/greater_than_equal","/combat_trigger_comparators/less_than_equal"],"sortIndex":4},"/combat_trigger_conditions/missing_mp":{"hrid":"/combat_trigger_conditions/missing_mp","name":"Missing Mp","isSingleTarget":true,"isMultiTarget":true,"allowedComparatorHrids":["/combat_trigger_comparators/greater_than_equal","/combat_trigger_comparators/less_than_equal"],"sortIndex":6},"/combat_trigger_conditions/mystic_aura":{"hrid":"/combat_trigger_conditions/mystic_aura","name":"Mystic Aura","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":39},"/combat_trigger_conditions/number_of_active_units":{"hrid":"/combat_trigger_conditions/number_of_active_units","name":"# of Active Units","isSingleTarget":false,"isMultiTarget":true,"allowedComparatorHrids":["/combat_trigger_comparators/greater_than_equal","/combat_trigger_comparators/less_than_equal"],"sortIndex":1},"/combat_trigger_conditions/number_of_dead_units":{"hrid":"/combat_trigger_conditions/number_of_dead_units","name":"# of Dead Units","isSingleTarget":false,"isMultiTarget":true,"allowedComparatorHrids":["/combat_trigger_comparators/greater_than_equal","/combat_trigger_comparators/less_than_equal"],"sortIndex":2},"/combat_trigger_conditions/pestilent_shot":{"hrid":"/combat_trigger_conditions/pestilent_shot","name":"Pestilent Shot Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":44},"/combat_trigger_conditions/precision":{"hrid":"/combat_trigger_conditions/precision","name":"Precision","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":26},"/combat_trigger_conditions/provoke":{"hrid":"/combat_trigger_conditions/provoke","name":"Provoke","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":23},"/combat_trigger_conditions/puncture":{"hrid":"/combat_trigger_conditions/puncture","name":"Puncture Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":40},"/combat_trigger_conditions/ranged_coffee":{"hrid":"/combat_trigger_conditions/ranged_coffee","name":"Ranged Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":13},"/combat_trigger_conditions/retribution":{"hrid":"/combat_trigger_conditions/retribution","name":"Retribution","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":31},"/combat_trigger_conditions/silence_status":{"hrid":"/combat_trigger_conditions/silence_status","name":"Silence Status","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":54},"/combat_trigger_conditions/smoke_burst":{"hrid":"/combat_trigger_conditions/smoke_burst","name":"Smoke Burst Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":48},"/combat_trigger_conditions/speed_aura":{"hrid":"/combat_trigger_conditions/speed_aura","name":"Speed Aura","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":35},"/combat_trigger_conditions/spike_shell":{"hrid":"/combat_trigger_conditions/spike_shell","name":"Spike Shell","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":30},"/combat_trigger_conditions/stamina_coffee":{"hrid":"/combat_trigger_conditions/stamina_coffee","name":"Stamina Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":8},"/combat_trigger_conditions/stun_status":{"hrid":"/combat_trigger_conditions/stun_status","name":"Stun Status","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":55},"/combat_trigger_conditions/swiftness_coffee":{"hrid":"/combat_trigger_conditions/swiftness_coffee","name":"Swiftness Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":17},"/combat_trigger_conditions/taunt":{"hrid":"/combat_trigger_conditions/taunt","name":"Taunt","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":22},"/combat_trigger_conditions/toughness":{"hrid":"/combat_trigger_conditions/toughness","name":"Toughness","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":24},"/combat_trigger_conditions/toxic_pollen":{"hrid":"/combat_trigger_conditions/toxic_pollen","name":"Toxic Pollen Debuff","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":47},"/combat_trigger_conditions/vampirism":{"hrid":"/combat_trigger_conditions/vampirism","name":"Vampirism","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":32},"/combat_trigger_conditions/weaken":{"hrid":"/combat_trigger_conditions/weaken","name":"Weaken","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":49},"/combat_trigger_conditions/wisdom_coffee":{"hrid":"/combat_trigger_conditions/wisdom_coffee","name":"Wisdom Coffee","isSingleTarget":true,"isMultiTarget":false,"allowedComparatorHrids":["/combat_trigger_comparators/is_active","/combat_trigger_comparators/is_inactive"],"sortIndex":15}}');

/***/ }),

/***/ "./src/combatsimulator/data/openableLootDropMap.json":
/*!***********************************************************!*\
  !*** ./src/combatsimulator/data/openableLootDropMap.json ***!
  \***********************************************************/
/***/ ((module) => {

module.exports = /*#__PURE__*/JSON.parse('{"/items/bag_of_10_cowbells":[{"itemHrid":"/items/cowbell","dropRate":1,"minCount":10,"maxCount":10}],"/items/chimerical_chest":[{"itemHrid":"/items/chimerical_essence","dropRate":1,"minCount":400,"maxCount":800},{"itemHrid":"/items/chimerical_essence","dropRate":0.05,"minCount":2000,"maxCount":4000},{"itemHrid":"/items/chimerical_token","dropRate":1,"minCount":250,"maxCount":500},{"itemHrid":"/items/chimerical_token","dropRate":0.05,"minCount":1500,"maxCount":3000},{"itemHrid":"/items/large_treasure_chest","dropRate":0.3,"minCount":1,"maxCount":5},{"itemHrid":"/items/jade","dropRate":0.6,"minCount":5,"maxCount":20},{"itemHrid":"/items/sunstone","dropRate":0.5,"minCount":1,"maxCount":1},{"itemHrid":"/items/shield_bash","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/crippling_slash","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/pestilent_shot","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/griffin_leather","dropRate":0.1,"minCount":1,"maxCount":1},{"itemHrid":"/items/manticore_sting","dropRate":0.06,"minCount":1,"maxCount":1},{"itemHrid":"/items/jackalope_antler","dropRate":0.05,"minCount":1,"maxCount":1},{"itemHrid":"/items/dodocamel_plume","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/griffin_talon","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/chimerical_chest_key","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/chimerical_quiver","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/griffin_tunic","dropRate":0.003,"minCount":1,"maxCount":1},{"itemHrid":"/items/griffin_chaps","dropRate":0.003,"minCount":1,"maxCount":1},{"itemHrid":"/items/manticore_shield","dropRate":0.003,"minCount":1,"maxCount":1},{"itemHrid":"/items/jackalope_staff","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/dodocamel_gauntlets","dropRate":0.0015,"minCount":1,"maxCount":1},{"itemHrid":"/items/griffin_bulwark","dropRate":0.0005,"minCount":1,"maxCount":1}],"/items/chimerical_refinement_chest":[{"itemHrid":"/items/chimerical_refinement_shard","dropRate":1,"minCount":1,"maxCount":2},{"itemHrid":"/items/chimerical_refinement_shard","dropRate":0.05,"minCount":5,"maxCount":10}],"/items/constellation_chest":[{"itemHrid":"/items/constellation_essence","dropRate":1,"minCount":400,"maxCount":800},{"itemHrid":"/items/constellation_essence","dropRate":0.05,"minCount":2000,"maxCount":4000},{"itemHrid":"/items/constellation_token","dropRate":1,"minCount":250,"maxCount":500},{"itemHrid":"/items/constellation_token","dropRate":0.05,"minCount":1500,"maxCount":3000},{"itemHrid":"/items/large_treasure_chest","dropRate":0.3,"minCount":1,"maxCount":9},{"itemHrid":"/items/moonstone","dropRate":0.5,"minCount":5,"maxCount":20},{"itemHrid":"/items/sunstone","dropRate":0.5,"minCount":1,"maxCount":7},{"itemHrid":"/items/fracturing_impact","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/penetrating_shot","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/smoke_burst","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/mana_spring","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/chaos_rune","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/balance_rune","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/infinity_rune","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/gemini_sigil","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/orions_light","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/orions_star","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/dracos_eye","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/taurus_horn","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/constellation_chest_key","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/gemini_gloves","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/orions_shield","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/taurus_slasher","dropRate":0.0003,"minCount":1,"maxCount":1}],"/items/constellation_refinement_chest":[{"itemHrid":"/items/constellation_refinement_shard","dropRate":1,"minCount":1,"maxCount":2},{"itemHrid":"/items/constellation_refinement_shard","dropRate":0.05,"minCount":5,"maxCount":10}],"/items/enchanted_chest":[{"itemHrid":"/items/enchanted_essence","dropRate":1,"minCount":400,"maxCount":800},{"itemHrid":"/items/enchanted_essence","dropRate":0.05,"minCount":2000,"maxCount":4000},{"itemHrid":"/items/enchanted_token","dropRate":1,"minCount":250,"maxCount":500},{"itemHrid":"/items/enchanted_token","dropRate":0.05,"minCount":1500,"maxCount":3000},{"itemHrid":"/items/large_treasure_chest","dropRate":0.3,"minCount":1,"maxCount":7},{"itemHrid":"/items/amethyst","dropRate":0.6,"minCount":5,"maxCount":20},{"itemHrid":"/items/sunstone","dropRate":0.5,"minCount":1,"maxCount":5},{"itemHrid":"/items/crippling_slash","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/penetrating_shot","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/retribution","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/mana_spring","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/knights_ingot","dropRate":0.04,"minCount":1,"maxCount":1},{"itemHrid":"/items/bishops_scroll","dropRate":0.04,"minCount":1,"maxCount":1},{"itemHrid":"/items/royal_cloth","dropRate":0.04,"minCount":1,"maxCount":1},{"itemHrid":"/items/regal_jewel","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/sundering_jewel","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/enchanted_chest_key","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/enchanted_cloak","dropRate":0.04,"minCount":1,"maxCount":1},{"itemHrid":"/items/knights_aegis","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/bishops_codex","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/royal_water_robe_top","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/royal_water_robe_bottoms","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/royal_nature_robe_top","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/royal_nature_robe_bottoms","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/royal_fire_robe_top","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/royal_fire_robe_bottoms","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/furious_spear","dropRate":0.0003,"minCount":1,"maxCount":1},{"itemHrid":"/items/regal_sword","dropRate":0.0003,"minCount":1,"maxCount":1},{"itemHrid":"/items/sundering_crossbow","dropRate":0.0003,"minCount":1,"maxCount":1}],"/items/enchanted_refinement_chest":[{"itemHrid":"/items/enchanted_refinement_shard","dropRate":1,"minCount":1,"maxCount":2},{"itemHrid":"/items/enchanted_refinement_shard","dropRate":0.05,"minCount":5,"maxCount":10}],"/items/labyrinth_refinement_chest":[{"itemHrid":"/items/labyrinth_refinement_shard","dropRate":1,"minCount":1,"maxCount":2},{"itemHrid":"/items/labyrinth_refinement_shard","dropRate":0.05,"minCount":5,"maxCount":10}],"/items/large_artisans_crate":[{"itemHrid":"/items/coin","dropRate":1,"minCount":30000,"maxCount":60000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":150000,"maxCount":300000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":5,"maxCount":10},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":40,"maxCount":80},{"itemHrid":"/items/shard_of_protection","dropRate":1,"minCount":5,"maxCount":10},{"itemHrid":"/items/mirror_of_protection","dropRate":0.01,"minCount":1,"maxCount":1},{"itemHrid":"/items/pearl","dropRate":0.2,"minCount":1,"maxCount":3},{"itemHrid":"/items/amber","dropRate":0.1333,"minCount":1,"maxCount":3},{"itemHrid":"/items/garnet","dropRate":0.1333,"minCount":1,"maxCount":3},{"itemHrid":"/items/jade","dropRate":0.1333,"minCount":1,"maxCount":3},{"itemHrid":"/items/amethyst","dropRate":0.1333,"minCount":1,"maxCount":3},{"itemHrid":"/items/moonstone","dropRate":0.1333,"minCount":1,"maxCount":2}],"/items/large_meteorite_cache":[{"itemHrid":"/items/coin","dropRate":1,"minCount":30000,"maxCount":60000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":150000,"maxCount":300000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":5,"maxCount":10},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":40,"maxCount":80},{"itemHrid":"/items/star_fragment","dropRate":1,"minCount":30,"maxCount":60},{"itemHrid":"/items/star_fragment","dropRate":0.1,"minCount":150,"maxCount":300}],"/items/large_treasure_chest":[{"itemHrid":"/items/coin","dropRate":1,"minCount":30000,"maxCount":60000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":150000,"maxCount":300000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":5,"maxCount":10},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":40,"maxCount":80},{"itemHrid":"/items/pearl","dropRate":0.6,"minCount":1,"maxCount":3},{"itemHrid":"/items/amber","dropRate":0.4,"minCount":1,"maxCount":3},{"itemHrid":"/items/garnet","dropRate":0.4,"minCount":1,"maxCount":3},{"itemHrid":"/items/jade","dropRate":0.4,"minCount":1,"maxCount":3},{"itemHrid":"/items/amethyst","dropRate":0.4,"minCount":1,"maxCount":3},{"itemHrid":"/items/moonstone","dropRate":0.4,"minCount":1,"maxCount":2}],"/items/medium_artisans_crate":[{"itemHrid":"/items/coin","dropRate":1,"minCount":12000,"maxCount":24000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":60000,"maxCount":120000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":3,"maxCount":5},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":20,"maxCount":40},{"itemHrid":"/items/shard_of_protection","dropRate":1,"minCount":2,"maxCount":5},{"itemHrid":"/items/shard_of_protection","dropRate":0.05,"minCount":10,"maxCount":25},{"itemHrid":"/items/pearl","dropRate":0.2,"minCount":1,"maxCount":2},{"itemHrid":"/items/amber","dropRate":0.1333,"minCount":1,"maxCount":2},{"itemHrid":"/items/garnet","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/jade","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/amethyst","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/moonstone","dropRate":0.05,"minCount":1,"maxCount":1}],"/items/medium_meteorite_cache":[{"itemHrid":"/items/coin","dropRate":1,"minCount":12000,"maxCount":24000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":60000,"maxCount":120000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":3,"maxCount":5},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":20,"maxCount":40},{"itemHrid":"/items/star_fragment","dropRate":1,"minCount":12,"maxCount":24},{"itemHrid":"/items/star_fragment","dropRate":0.1,"minCount":60,"maxCount":120}],"/items/medium_treasure_chest":[{"itemHrid":"/items/coin","dropRate":1,"minCount":12000,"maxCount":24000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":60000,"maxCount":120000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":3,"maxCount":5},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":20,"maxCount":40},{"itemHrid":"/items/pearl","dropRate":0.6,"minCount":1,"maxCount":2},{"itemHrid":"/items/amber","dropRate":0.4,"minCount":1,"maxCount":2},{"itemHrid":"/items/garnet","dropRate":0.3,"minCount":1,"maxCount":2},{"itemHrid":"/items/jade","dropRate":0.3,"minCount":1,"maxCount":2},{"itemHrid":"/items/amethyst","dropRate":0.3,"minCount":1,"maxCount":2},{"itemHrid":"/items/moonstone","dropRate":0.15,"minCount":1,"maxCount":1}],"/items/pirate_chest":[{"itemHrid":"/items/pirate_essence","dropRate":1,"minCount":400,"maxCount":800},{"itemHrid":"/items/pirate_essence","dropRate":0.05,"minCount":2000,"maxCount":4000},{"itemHrid":"/items/pirate_token","dropRate":1,"minCount":250,"maxCount":500},{"itemHrid":"/items/pirate_token","dropRate":0.05,"minCount":1500,"maxCount":3000},{"itemHrid":"/items/large_treasure_chest","dropRate":0.3,"minCount":1,"maxCount":8},{"itemHrid":"/items/moonstone","dropRate":0.5,"minCount":5,"maxCount":20},{"itemHrid":"/items/sunstone","dropRate":0.5,"minCount":1,"maxCount":6},{"itemHrid":"/items/shield_bash","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/fracturing_impact","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/life_drain","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/marksman_brooch","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/corsair_crest","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/damaged_anchor","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/maelstrom_plating","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/kraken_leather","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/kraken_fang","dropRate":0.03,"minCount":1,"maxCount":1},{"itemHrid":"/items/pirate_chest_key","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/marksman_bracers","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/corsair_helmet","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/anchorbound_plate_body","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/anchorbound_plate_legs","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/maelstrom_plate_body","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/maelstrom_plate_legs","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/kraken_tunic","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/kraken_chaps","dropRate":0.0004,"minCount":1,"maxCount":1},{"itemHrid":"/items/rippling_trident","dropRate":0.0003,"minCount":1,"maxCount":1},{"itemHrid":"/items/blooming_trident","dropRate":0.0003,"minCount":1,"maxCount":1},{"itemHrid":"/items/blazing_trident","dropRate":0.0003,"minCount":1,"maxCount":1}],"/items/pirate_refinement_chest":[{"itemHrid":"/items/pirate_refinement_shard","dropRate":1,"minCount":1,"maxCount":2},{"itemHrid":"/items/pirate_refinement_shard","dropRate":0.05,"minCount":5,"maxCount":10}],"/items/purdoras_box_combat":[{"itemHrid":"/items/labyrinth_essence","dropRate":1,"minCount":40,"maxCount":80},{"itemHrid":"/items/labyrinth_essence","dropRate":0.05,"minCount":200,"maxCount":400},{"itemHrid":"/items/labyrinth_token","dropRate":0.1,"minCount":10,"maxCount":25},{"itemHrid":"/items/seal_of_combat_drop","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_attack_speed","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_cast_speed","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_damage","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_critical_rate","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_wisdom","dropRate":0.05,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_rare_find","dropRate":0.05,"minCount":1,"maxCount":2},{"itemHrid":"/items/pathbreaker_lodestone","dropRate":0.01,"minCount":1,"maxCount":1},{"itemHrid":"/items/pathfinder_lodestone","dropRate":0.01,"minCount":1,"maxCount":1},{"itemHrid":"/items/pathseeker_lodestone","dropRate":0.01,"minCount":1,"maxCount":1}],"/items/purdoras_box_skilling":[{"itemHrid":"/items/labyrinth_essence","dropRate":1,"minCount":40,"maxCount":80},{"itemHrid":"/items/labyrinth_essence","dropRate":0.05,"minCount":200,"maxCount":400},{"itemHrid":"/items/labyrinth_token","dropRate":0.1,"minCount":10,"maxCount":25},{"itemHrid":"/items/seal_of_gathering","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_gourmet","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_processing","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_efficiency","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_action_speed","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_wisdom","dropRate":0.05,"minCount":1,"maxCount":2},{"itemHrid":"/items/seal_of_rare_find","dropRate":0.05,"minCount":1,"maxCount":2},{"itemHrid":"/items/explorers_compass","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/gatherer_cape","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/artificer_cape","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/culinary_cape","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/chance_cape","dropRate":0.002,"minCount":1,"maxCount":1}],"/items/purples_gift":[{"itemHrid":"/items/coin","dropRate":1,"minCount":30000,"maxCount":60000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":150000,"maxCount":300000},{"itemHrid":"/items/task_token","dropRate":1,"minCount":5,"maxCount":10},{"itemHrid":"/items/task_token","dropRate":0.1,"minCount":25,"maxCount":50},{"itemHrid":"/items/task_crystal","dropRate":0.1,"minCount":1,"maxCount":1},{"itemHrid":"/items/small_meteorite_cache","dropRate":1,"minCount":1,"maxCount":1},{"itemHrid":"/items/small_artisans_crate","dropRate":1,"minCount":1,"maxCount":1},{"itemHrid":"/items/small_treasure_chest","dropRate":1,"minCount":1,"maxCount":1},{"itemHrid":"/items/medium_meteorite_cache","dropRate":0.3,"minCount":1,"maxCount":1},{"itemHrid":"/items/medium_artisans_crate","dropRate":0.3,"minCount":1,"maxCount":1},{"itemHrid":"/items/medium_treasure_chest","dropRate":0.3,"minCount":1,"maxCount":1},{"itemHrid":"/items/large_meteorite_cache","dropRate":0.1,"minCount":1,"maxCount":1},{"itemHrid":"/items/large_artisans_crate","dropRate":0.1,"minCount":1,"maxCount":1},{"itemHrid":"/items/large_treasure_chest","dropRate":0.1,"minCount":1,"maxCount":1},{"itemHrid":"/items/purples_gift","dropRate":0.02,"minCount":1,"maxCount":1}],"/items/sinister_chest":[{"itemHrid":"/items/sinister_essence","dropRate":1,"minCount":400,"maxCount":800},{"itemHrid":"/items/sinister_essence","dropRate":0.05,"minCount":2000,"maxCount":4000},{"itemHrid":"/items/sinister_token","dropRate":1,"minCount":250,"maxCount":500},{"itemHrid":"/items/sinister_token","dropRate":0.05,"minCount":1500,"maxCount":3000},{"itemHrid":"/items/large_treasure_chest","dropRate":0.3,"minCount":1,"maxCount":6},{"itemHrid":"/items/garnet","dropRate":0.6,"minCount":5,"maxCount":20},{"itemHrid":"/items/sunstone","dropRate":0.5,"minCount":1,"maxCount":3},{"itemHrid":"/items/penetrating_strike","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/pestilent_shot","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/smoke_burst","dropRate":0.5,"minCount":1,"maxCount":2},{"itemHrid":"/items/acrobats_ribbon","dropRate":0.04,"minCount":1,"maxCount":1},{"itemHrid":"/items/magicians_cloth","dropRate":0.04,"minCount":1,"maxCount":1},{"itemHrid":"/items/chaotic_chain","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/cursed_ball","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/sinister_chest_key","dropRate":0.02,"minCount":1,"maxCount":1},{"itemHrid":"/items/sinister_cape","dropRate":0.04,"minCount":1,"maxCount":1},{"itemHrid":"/items/acrobatic_hood","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/magicians_hat","dropRate":0.002,"minCount":1,"maxCount":1},{"itemHrid":"/items/chaotic_flail","dropRate":0.0005,"minCount":1,"maxCount":1},{"itemHrid":"/items/cursed_bow","dropRate":0.0005,"minCount":1,"maxCount":1}],"/items/sinister_refinement_chest":[{"itemHrid":"/items/sinister_refinement_shard","dropRate":1,"minCount":1,"maxCount":2},{"itemHrid":"/items/sinister_refinement_shard","dropRate":0.05,"minCount":5,"maxCount":10}],"/items/small_artisans_crate":[{"itemHrid":"/items/coin","dropRate":1,"minCount":5000,"maxCount":10000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":25000,"maxCount":50000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":8,"maxCount":15},{"itemHrid":"/items/shard_of_protection","dropRate":1,"minCount":1,"maxCount":2},{"itemHrid":"/items/shard_of_protection","dropRate":0.05,"minCount":5,"maxCount":10},{"itemHrid":"/items/pearl","dropRate":0.2,"minCount":1,"maxCount":1},{"itemHrid":"/items/amber","dropRate":0.1333,"minCount":1,"maxCount":1},{"itemHrid":"/items/garnet","dropRate":0.05,"minCount":1,"maxCount":1},{"itemHrid":"/items/jade","dropRate":0.05,"minCount":1,"maxCount":1},{"itemHrid":"/items/amethyst","dropRate":0.05,"minCount":1,"maxCount":1}],"/items/small_meteorite_cache":[{"itemHrid":"/items/coin","dropRate":1,"minCount":5000,"maxCount":10000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":25000,"maxCount":50000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":8,"maxCount":15},{"itemHrid":"/items/star_fragment","dropRate":1,"minCount":5,"maxCount":10},{"itemHrid":"/items/star_fragment","dropRate":0.1,"minCount":25,"maxCount":50}],"/items/small_treasure_chest":[{"itemHrid":"/items/coin","dropRate":1,"minCount":5000,"maxCount":10000},{"itemHrid":"/items/coin","dropRate":0.1,"minCount":25000,"maxCount":50000},{"itemHrid":"/items/cowbell","dropRate":0.1,"minCount":1,"maxCount":2},{"itemHrid":"/items/cowbell","dropRate":0.01,"minCount":8,"maxCount":15},{"itemHrid":"/items/pearl","dropRate":0.6,"minCount":1,"maxCount":1},{"itemHrid":"/items/amber","dropRate":0.4,"minCount":1,"maxCount":1},{"itemHrid":"/items/garnet","dropRate":0.15,"minCount":1,"maxCount":1},{"itemHrid":"/items/jade","dropRate":0.15,"minCount":1,"maxCount":1},{"itemHrid":"/items/amethyst","dropRate":0.15,"minCount":1,"maxCount":1}]}');

/***/ })

/******/ 	});
/************************************************************************/
/******/ 	// The module cache
/******/ 	var __webpack_module_cache__ = {};
/******/ 	
/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {
/******/ 		// Check if module is in cache
/******/ 		var cachedModule = __webpack_module_cache__[moduleId];
/******/ 		if (cachedModule !== undefined) {
/******/ 			return cachedModule.exports;
/******/ 		}
/******/ 		// Create a new module (and put it into the cache)
/******/ 		var module = __webpack_module_cache__[moduleId] = {
/******/ 			// no module.id needed
/******/ 			// no module.loaded needed
/******/ 			exports: {}
/******/ 		};
/******/ 	
/******/ 		// Execute the module function
/******/ 		__webpack_modules__[moduleId](module, module.exports, __webpack_require__);
/******/ 	
/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}
/******/ 	
/******/ 	// expose the modules object (__webpack_modules__)
/******/ 	__webpack_require__.m = __webpack_modules__;
/******/ 	
/******/ 	// the startup function
/******/ 	__webpack_require__.x = () => {
/******/ 		// Load entry module and return exports
/******/ 		// This entry module depends on other loaded chunks and execution need to be delayed
/******/ 		var __webpack_exports__ = __webpack_require__.O(undefined, ["vendors-node_modules_heap-js_dist_heap-js_es5_js","src_combatsimulator_combatSimulator_js","src_simSetup_js-src_combatsimulator_data_combatStyleDetailMap_json","tools_whatif_engine-pure_mjs-tools_whatif_triggers_mjs"], () => (__webpack_require__("./src/whatif/searchWorker.mjs")))
/******/ 		__webpack_exports__ = __webpack_require__.O(__webpack_exports__);
/******/ 		return __webpack_exports__;
/******/ 	};
/******/ 	
/************************************************************************/
/******/ 	/* webpack/runtime/chunk loaded */
/******/ 	(() => {
/******/ 		var deferred = [];
/******/ 		__webpack_require__.O = (result, chunkIds, fn, priority) => {
/******/ 			if(chunkIds) {
/******/ 				priority = priority || 0;
/******/ 				for(var i = deferred.length; i > 0 && deferred[i - 1][2] > priority; i--) deferred[i] = deferred[i - 1];
/******/ 				deferred[i] = [chunkIds, fn, priority];
/******/ 				return;
/******/ 			}
/******/ 			var notFulfilled = Infinity;
/******/ 			for (var i = 0; i < deferred.length; i++) {
/******/ 				var [chunkIds, fn, priority] = deferred[i];
/******/ 				var fulfilled = true;
/******/ 				for (var j = 0; j < chunkIds.length; j++) {
/******/ 					if ((priority & 1 === 0 || notFulfilled >= priority) && Object.keys(__webpack_require__.O).every((key) => (__webpack_require__.O[key](chunkIds[j])))) {
/******/ 						chunkIds.splice(j--, 1);
/******/ 					} else {
/******/ 						fulfilled = false;
/******/ 						if(priority < notFulfilled) notFulfilled = priority;
/******/ 					}
/******/ 				}
/******/ 				if(fulfilled) {
/******/ 					deferred.splice(i--, 1)
/******/ 					var r = fn();
/******/ 					if (r !== undefined) result = r;
/******/ 				}
/******/ 			}
/******/ 			return result;
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/define property getters */
/******/ 	(() => {
/******/ 		// define getter functions for harmony exports
/******/ 		__webpack_require__.d = (exports, definition) => {
/******/ 			for(var key in definition) {
/******/ 				if(__webpack_require__.o(definition, key) && !__webpack_require__.o(exports, key)) {
/******/ 					Object.defineProperty(exports, key, { enumerable: true, get: definition[key] });
/******/ 				}
/******/ 			}
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/ensure chunk */
/******/ 	(() => {
/******/ 		__webpack_require__.f = {};
/******/ 		// This file contains only the entry chunk.
/******/ 		// The chunk loading function for additional chunks
/******/ 		__webpack_require__.e = (chunkId) => {
/******/ 			return Promise.all(Object.keys(__webpack_require__.f).reduce((promises, key) => {
/******/ 				__webpack_require__.f[key](chunkId, promises);
/******/ 				return promises;
/******/ 			}, []));
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/get javascript chunk filename */
/******/ 	(() => {
/******/ 		// This function allow to reference async chunks and sibling chunks for the entrypoint
/******/ 		__webpack_require__.u = (chunkId) => {
/******/ 			// return url for filenames based on template
/******/ 			return "" + chunkId + "." + {"vendors-node_modules_heap-js_dist_heap-js_es5_js":"b61fc627","src_combatsimulator_combatSimulator_js":"aa78c838","src_simSetup_js-src_combatsimulator_data_combatStyleDetailMap_json":"58fd9d81","tools_whatif_engine-pure_mjs-tools_whatif_triggers_mjs":"cb00981d"}[chunkId] + ".js";
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/global */
/******/ 	(() => {
/******/ 		__webpack_require__.g = (function() {
/******/ 			if (typeof globalThis === 'object') return globalThis;
/******/ 			try {
/******/ 				return this || new Function('return this')();
/******/ 			} catch (e) {
/******/ 				if (typeof window === 'object') return window;
/******/ 			}
/******/ 		})();
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/hasOwnProperty shorthand */
/******/ 	(() => {
/******/ 		__webpack_require__.o = (obj, prop) => (Object.prototype.hasOwnProperty.call(obj, prop))
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/make namespace object */
/******/ 	(() => {
/******/ 		// define __esModule on exports
/******/ 		__webpack_require__.r = (exports) => {
/******/ 			if(typeof Symbol !== 'undefined' && Symbol.toStringTag) {
/******/ 				Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
/******/ 			}
/******/ 			Object.defineProperty(exports, '__esModule', { value: true });
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/publicPath */
/******/ 	(() => {
/******/ 		var scriptUrl;
/******/ 		if (__webpack_require__.g.importScripts) scriptUrl = __webpack_require__.g.location + "";
/******/ 		var document = __webpack_require__.g.document;
/******/ 		if (!scriptUrl && document) {
/******/ 			if (document.currentScript)
/******/ 				scriptUrl = document.currentScript.src;
/******/ 			if (!scriptUrl) {
/******/ 				var scripts = document.getElementsByTagName("script");
/******/ 				if(scripts.length) {
/******/ 					var i = scripts.length - 1;
/******/ 					while (i > -1 && (!scriptUrl || !/^http(s?):/.test(scriptUrl))) scriptUrl = scripts[i--].src;
/******/ 				}
/******/ 			}
/******/ 		}
/******/ 		// When supporting browsers where an automatic publicPath is not supported you must specify an output.publicPath manually via configuration
/******/ 		// or pass an empty string ("") and set the __webpack_public_path__ variable from your code to use your own logic.
/******/ 		if (!scriptUrl) throw new Error("Automatic publicPath is not supported in this browser");
/******/ 		scriptUrl = scriptUrl.replace(/#.*$/, "").replace(/\?.*$/, "").replace(/\/[^\/]+$/, "/");
/******/ 		__webpack_require__.p = scriptUrl;
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/importScripts chunk loading */
/******/ 	(() => {
/******/ 		// no baseURI
/******/ 		
/******/ 		// object to store loaded chunks
/******/ 		// "1" means "already loaded"
/******/ 		var installedChunks = {
/******/ 			"src_combatsimulator_lootPricing_js-src_importGuildBuffs_js-src_typedDropPrices_mjs-src_unitPr-c288a1": 1
/******/ 		};
/******/ 		
/******/ 		// importScripts chunk loading
/******/ 		var installChunk = (data) => {
/******/ 			var [chunkIds, moreModules, runtime] = data;
/******/ 			for(var moduleId in moreModules) {
/******/ 				if(__webpack_require__.o(moreModules, moduleId)) {
/******/ 					__webpack_require__.m[moduleId] = moreModules[moduleId];
/******/ 				}
/******/ 			}
/******/ 			if(runtime) runtime(__webpack_require__);
/******/ 			while(chunkIds.length)
/******/ 				installedChunks[chunkIds.pop()] = 1;
/******/ 			parentChunkLoadingFunction(data);
/******/ 		};
/******/ 		__webpack_require__.f.i = (chunkId, promises) => {
/******/ 			// "1" is the signal for "already loaded"
/******/ 			if(!installedChunks[chunkId]) {
/******/ 				if(true) { // all chunks have JS
/******/ 					importScripts(__webpack_require__.p + __webpack_require__.u(chunkId));
/******/ 				}
/******/ 			}
/******/ 		};
/******/ 		
/******/ 		var chunkLoadingGlobal = self["webpackChunkmwicombatsimulator"] = self["webpackChunkmwicombatsimulator"] || [];
/******/ 		var parentChunkLoadingFunction = chunkLoadingGlobal.push.bind(chunkLoadingGlobal);
/******/ 		chunkLoadingGlobal.push = installChunk;
/******/ 		
/******/ 		// no HMR
/******/ 		
/******/ 		// no HMR manifest
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/startup chunk dependencies */
/******/ 	(() => {
/******/ 		var next = __webpack_require__.x;
/******/ 		__webpack_require__.x = () => {
/******/ 			return Promise.all(["vendors-node_modules_heap-js_dist_heap-js_es5_js","src_combatsimulator_combatSimulator_js","src_simSetup_js-src_combatsimulator_data_combatStyleDetailMap_json","tools_whatif_engine-pure_mjs-tools_whatif_triggers_mjs"].map(__webpack_require__.e, __webpack_require__)).then(next);
/******/ 		};
/******/ 	})();
/******/ 	
/************************************************************************/
/******/ 	
/******/ 	// run startup
/******/ 	var __webpack_exports__ = __webpack_require__.x();
/******/ 	
/******/ })()
;
//# sourceMappingURL=src_combatsimulator_lootPricing_js-src_importGuildBuffs_js-src_typedDropPrices_mjs-src_unitPr-c288a1.b809610e.js.map