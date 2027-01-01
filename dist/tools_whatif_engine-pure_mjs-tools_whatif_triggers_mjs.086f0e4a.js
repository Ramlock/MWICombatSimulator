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

/***/ "./tools/whatif/consumables.mjs":
/*!**************************************!*\
  !*** ./tools/whatif/consumables.mjs ***!
  \**************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   consumableType: () => (/* binding */ consumableType),
/* harmony export */   legalIn: () => (/* binding */ legalIn),
/* harmony export */   swapCands: () => (/* binding */ swapCands),
/* harmony export */   tierPairCands: () => (/* binding */ tierPairCands)
/* harmony export */ });
// Consumable candidates for the what-if optimizer (docs/proposals/what-if.md 1.3), with the game's one-per-type
// rule: a player cannot slot two foods of one type, nor two drinks of one type.
//
// The type is not a field of the game data; it is derived from it:
// - Food: what it restores (HP or MP) and how (at once, or over time: recoveryDuration > 0). The four types are the
//   game's donut (HP at once), cake (HP over time), gummy (MP at once) and yogurt (MP over time); in
//   src/combatsimulator/data/itemDetailMap.json every combat food falls in exactly one, and the item names agree.
// - Drink: the set of buff uniques it applies (e.g. attack_coffee, super_attack_coffee and ultra_attack_coffee all
//   apply /buff_uniques/attack_coffee). Two drinks of one type would overwrite each other's buff in the engine
//   (combatBuffs is keyed by uniqueHrid, src/combatsimulator/combatUnit.js:379-408), so a pair never helps.
// The food rule is the game's (stated by the player, "Can't have two of the same food type"); the drink rule is
// inferred from the data and the engine above.

const short = (h) => h.split('/').pop();

function consumableType(item) {
    const c = item?.consumableDetail;
    if (!c) return null;
    if (item.categoryHrid === '/item_categories/food') {
        const what = (c.hitpointRestore > 0 ? 'hp' : '') + (c.manapointRestore > 0 ? 'mp' : '') || 'none';
        return `food:${what}:${c.recoveryDuration > 0 ? 'over_time' : 'instant'}`;
    }
    if (item.categoryHrid === '/item_categories/drink') return 'drink:' + (c.buffs || []).map((b) => b.uniqueHrid).sort().join('+');
    return null;
}

// True when slot i of `list` (hrids or null) may hold `hrid`: no other slot holds an item of the same type.
function legalIn(list, i, hrid, typeOf) {
    const t = typeOf(hrid);
    return list.every((h, j) => j === i || !h || typeOf(h) !== t);
}

const FREE = (path) => ({ cost: 0, known: true, path, note: '' });

// Single-slot swaps: every item of `pool` legal in slot i, and emptying a filled slot. `kind` is 'food' or 'drink'.
function swapCands(p, kind, list, nSlots, pool, typeOf) {
    const out = [];
    for (let i = 0; i < nSlots; i++) {
        const cur = list[i] || null, g = [`${p}:${kind}${i}`], from = cur ? short(cur) : 'empty';
        for (const h of pool) {
            if (h === cur || !legalIn(list, i, h, typeOf)) continue;
            out.push({ id: `${p}:${kind}${i}=${short(h)}`, kind, groups: g, player: p, monotone: false, desc: `${p} ${kind} ${i + 1} ${from} -> ${short(h)}`, ops: [{ op: kind, player: p, index: i, item: h }], cost: FREE('loadout tweak, used x buy price in expenses') });
        }
        if (cur) out.push({ id: `${p}:${kind}${i}=none`, kind, groups: g, player: p, monotone: false, desc: `${p} ${kind} ${i + 1} ${from} -> empty`, ops: [{ op: kind, player: p, index: i, item: null }], cost: FREE('loadout tweak') });
    }
    return out;
}

// Two slots changed together, each to another tier of its own type (so the pair stays legal): every combination
// of the two slots' other tiers. The case a single swap misses: lowering both MP foods at once.
function tierPairCands(p, kind, list, nSlots, pool, typeOf) {
    const out = [];
    const tiers = (i) => (list[i] ? pool.filter((h) => h !== list[i] && typeOf(h) === typeOf(list[i])) : []);
    for (let i = 0; i < nSlots; i++) for (let j = i + 1; j < nSlots; j++) {
        for (const a of tiers(i)) for (const b of tiers(j)) {
            out.push({ id: `${p}:${kind}${i}+${kind}${j}=${short(a)}+${short(b)}`, kind: kind + '-pair', groups: [`${p}:${kind}${i}`, `${p}:${kind}${j}`], player: p, monotone: false, desc: `${p} ${kind} ${i + 1} ${short(list[i])} -> ${short(a)} and ${kind} ${j + 1} ${short(list[j])} -> ${short(b)}`, ops: [{ op: kind, player: p, index: i, item: a }, { op: kind, player: p, index: j, item: b }], cost: FREE('loadout tweak, used x buy price in expenses') });
        }
    }
    return out;
}


/***/ }),

/***/ "./tools/whatif/drinkfill.mjs":
/*!************************************!*\
  !*** ./tools/whatif/drinkfill.mjs ***!
  \************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   combatStyleOf: () => (/* binding */ combatStyleOf),
/* harmony export */   drinkBeats: () => (/* binding */ drinkBeats),
/* harmony export */   drinkFillCands: () => (/* binding */ drinkFillCands),
/* harmony export */   drinkTable: () => (/* binding */ drinkTable),
/* harmony export */   placeDrinks: () => (/* binding */ placeDrinks),
/* harmony export */   pruneDrinks: () => (/* binding */ pruneDrinks),
/* harmony export */   weaponStyleOf: () => (/* binding */ weaponStyleOf)
/* harmony export */ });
/* harmony import */ var _consumables_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./consumables.mjs */ "./tools/whatif/consumables.mjs");
// Drink filling for the what-if search (Stage D): the drinks are decided as whole fillings, like the foods (foodfill.mjs),
// before the rest of the search runs. A filling is one drink of each of as many different drink types as there are open
// drink slots (the game allows one drink per type). Before fillings are made, each player's drink pool is pruned by his
// rules, in this order, each one counted:
//   a. main stat: only the coffee of the player's own combat style stays (melee, ranged or magic; 3 tiers each);
//   b. basic attack: melee and ranged keep Swiftness (attack speed) and drop Channeling (cast speed); magic the opposite;
//   c. Wisdom or Lucky by the goal: profit keeps Lucky, exp keeps Wisdom;
//   d. exact dominance inside a type: another drink of the same type with every buff value at least as large and an ask
//      not above, one strictly (the player's current drinks are never dropped by d).
// Nothing else is cut by hand: clearly worse fillings drop out at the first cut of Stage D's halving. Pure functions: no
// page, no optimizer globals, no side effects.


const short = (h) => h.split('/').pop();
const FREE = (path) => ({ cost: 0, known: true, path, note: '' });
const askOf = (market, h) => market?.[h]?.['0']?.a;
const MELEE_STYLES = new Set(['stab', 'slash', 'smash']);

// The weapon's own combat style, 'stab' | 'slash' | 'smash' | 'ranged' | 'magic', the way the engine reads it (player.js:
// the main hand's, else the two hand's `combatStyleHrids[0]`; no weapon is smash).
function weaponStyleOf(setup, items) {
    for (const slot of ['main_hand', 'two_hand']) {
        const e = setup.player?.equipment?.find((x) => x.itemLocationHrid === '/item_locations/' + slot);
        const style = e && items[e.itemHrid]?.equipmentDetail?.combatStats?.combatStyleHrids?.[0];
        if (style) return short(style);
    }
    return 'smash';
}
// The player's combat style, 'melee' | 'ranged' | 'magic' (stab, slash and smash are melee).
function combatStyleOf(setup, items) {
    const s = weaponStyleOf(setup, items);
    return MELEE_STYLES.has(s) ? 'melee' : s;
}

// Every combat drink with an ask: { hrid, type, ask, buffs: { '<unique>|<buff type>': [flat, ratio] } }.
function drinkTable(items, market) {
    const rows = [];
    for (const it of Object.values(items)) {
        if (it.categoryHrid !== '/item_categories/drink' || !it.consumableDetail?.usableInActionTypeMap?.['/action_types/combat']) continue;
        const ask = askOf(market, it.hrid);
        if (!(ask > 0)) continue;
        const buffs = {};
        for (const b of it.consumableDetail.buffs || []) buffs[short(b.uniqueHrid) + '|' + short(b.typeHrid)] = [b.flatBoost || 0, b.ratioBoost || 0];
        rows.push({ hrid: it.hrid, type: (0,_consumables_mjs__WEBPACK_IMPORTED_MODULE_0__.consumableType)(it), ask, buffs });
    }
    return rows;
}

// Drink types by the buff unique they apply (consumableType gives 'drink:<unique>[+<unique>]').
const typeOfUnique = (u) => 'drink:/buff_uniques/' + u;
const STYLE_COFFEE = { melee: typeOfUnique('melee_coffee'), ranged: typeOfUnique('ranged_coffee'), magic: typeOfUnique('magic_coffee') };
const SWIFT = typeOfUnique('swiftness_coffee'), CHANNEL = typeOfUnique('channeling_coffee');
const LUCKY = typeOfUnique('lucky_coffee'), WISDOM = typeOfUnique('wisdom_coffee');

// `g` beats `f`: same type, every buff value of f is matched or exceeded by g, g's ask is not above f's, one of these
// strictly (a buff g has and f lacks counts as strictly larger; a buff f has and g lacks makes g not a match).
function drinkBeats(g, f) {
    if (g === f || g.type !== f.type || g.ask > f.ask) return false;
    let strict = g.ask < f.ask;
    for (const [k, [fl, ra]] of Object.entries(f.buffs)) {
        const o = g.buffs[k];
        if (!o || o[0] < fl || o[1] < ra) return false;
        if (o[0] > fl || o[1] > ra) strict = true;
    }
    for (const k of Object.keys(g.buffs)) if (!f.buffs[k]) strict = true;
    return strict;
}

// The pruning. Rule b: a mage holds an ability with no cooldown, so it always casts and never auto attacks: a bonus to auto attacks does nothing for it. Any other player gains nothing from cast speed: it casts only now and then, its casts are short, its bottleneck is the cooldowns, and it fills them with auto attacks.
// `goal`: 'profit' | 'exp'. `current`: the player's drink hrids (never dropped by d). Returns the kept drinks and, per
// rule, the hrids it dropped (a drink is counted by the first rule that drops it).
function pruneDrinks({ table, style, goal, current = [] }) {
    const dropped = { a: [], b: [], c: [], d: [] };
    let pool = table;
    const cut = (rule, test) => { const keep = []; for (const d of pool) { if (test(d)) dropped[rule].push(d.hrid); else keep.push(d); } pool = keep; };
    const otherStyles = Object.entries(STYLE_COFFEE).filter(([s]) => s !== style).map(([, t]) => t);
    cut('a', (d) => otherStyles.includes(d.type));
    cut('b', (d) => d.type === (style === 'magic' ? SWIFT : CHANNEL));
    cut('c', (d) => d.type === (goal === 'exp' ? LUCKY : WISDOM));
    const cur = new Set(current);
    cut('d', (d) => !cur.has(d.hrid) && pool.some((g) => drinkBeats(g, d)));
    return { kept: pool, dropped };
}

function product(lists) { return lists.reduce((acc, l) => acc.flatMap((r) => l.map((x) => [...r, x])), [[]]); }
function choose(a, k) {
    if (k === 0) return [[]];
    if (a.length < k) return [];
    return [...choose(a.slice(1), k - 1).map((r) => [a[0], ...r]), ...choose(a.slice(1), k)];
}

// Where each drink of a filling goes: a drink of the type of a baseline drink takes that drink's slot; the rest take the free
// slots in slot order. `typeOf(hrid)` gives the drink's type.
function placeDrinks(filling, baseline, typeOf) {
    const slots = Array(baseline.length).fill(null), rest = [];
    for (const f of [...filling].sort((a, b) => (typeOf(a) < typeOf(b) ? -1 : 1))) {
        const i = baseline.findIndex((b, j) => b && slots[j] === null && typeOf(b) === typeOf(f));
        if (i >= 0) slots[i] = f; else rest.push(f);
    }
    for (const f of rest) slots[slots.findIndex((s) => s === null)] = f;
    return slots;
}

// The drink-fill candidates of one player, shaped like foodFillCands makes them. baseline: the player's drink hrids per open
// slot (null = empty). `nSlots` is baseline.length. The baseline filling itself is not a candidate. Cheapest filling by ask
// first (only the order of the list). Returns { cands, stats } with stats.{ table, byRule: {a,b,c,d}, kept, fillings }.
function drinkFillCands(p, { items, market, baseline, setup, goal }) {
    const table = drinkTable(items, market), typeOf = (h) => (0,_consumables_mjs__WEBPACK_IMPORTED_MODULE_0__.consumableType)(items[h]), current = baseline.filter(Boolean);
    const style = combatStyleOf(setup, items);
    const { kept, dropped } = pruneDrinks({ table, style, goal, current });
    const types = [...new Set(kept.map((d) => d.type))].sort();
    const n = baseline.length;
    const isBase = (fill) => fill.length === current.length && fill.every((h) => current.includes(h)) && n === current.length;
    const cands = [];
    for (const combo of choose(types, Math.min(n, types.length))) {
        for (const fill of product(combo.map((t) => kept.filter((d) => d.type === t).map((d) => d.hrid)))) {
            if (isBase(fill)) continue;
            const slots = placeDrinks(fill, baseline, typeOf), changed = slots.map((s, i) => (s !== baseline[i] ? i : -1)).filter((i) => i >= 0);
            if (!changed.length) continue;
            const ask = fill.reduce((a, h) => a + askOf(market, h), 0);
            cands.push({
                id: `${p}:drinkfill=${slots.map((s) => (s ? short(s) : 'none')).join('+')}`, kind: 'drink-fill', groups: changed.map((i) => `${p}:drink${i}`), player: p, monotone: false,
                desc: `${p} drinks: ${changed.map((i) => `${baseline[i] ? short(baseline[i]) : 'empty'} -> ${short(slots[i])}`).join(', ')}`,
                ops: changed.map((i) => ({ op: 'drink', player: p, index: i, item: slots[i] })),
                cost: FREE('loadout tweak, used x buy price in expenses'), sortAsk: ask,
            });
        }
    }
    cands.sort((a, b) => (a.sortAsk - b.sortAsk) || (a.id < b.id ? -1 : 1));
    for (const c of cands) delete c.sortAsk;
    const stats = { style, table: table.length, byRule: Object.fromEntries(Object.entries(dropped).map(([k, v]) => [k, v.length])), dropped, kept: kept.map((d) => d.hrid), types: types.length, fillings: cands.length };
    return { cands, stats };
}


/***/ }),

/***/ "./tools/whatif/engine-pure.mjs":
/*!**************************************!*\
  !*** ./tools/whatif/engine-pure.mjs ***!
  \**************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MARKET_TAX: () => (/* reexport safe */ _prices_mjs__WEBPACK_IMPORTED_MODULE_19__.MARKET_TAX),
/* harmony export */   ONE_HOUR: () => (/* binding */ ONE_HOUR),
/* harmony export */   buildDtos: () => (/* binding */ buildDtos),
/* harmony export */   buildPrices: () => (/* binding */ buildPrices),
/* harmony export */   consumableCost: () => (/* binding */ consumableCost),
/* harmony export */   dropValue: () => (/* binding */ dropValue),
/* harmony export */   dungeonRun: () => (/* binding */ dungeonRun),
/* harmony export */   installHealCounter: () => (/* binding */ installHealCounter),
/* harmony export */   installStreams: () => (/* binding */ installStreams),
/* harmony export */   landedHits: () => (/* binding */ landedHits),
/* harmony export */   measureAbility: () => (/* binding */ measureAbility),
/* harmony export */   measureNeed: () => (/* binding */ measureNeed),
/* harmony export */   metrics: () => (/* binding */ metrics),
/* harmony export */   priceCheckpoint: () => (/* binding */ priceCheckpoint),
/* harmony export */   rareTableItems: () => (/* binding */ rareTableItems),
/* harmony export */   runParty: () => (/* binding */ runParty),
/* harmony export */   seedRandom: () => (/* binding */ seedRandom),
/* harmony export */   wisdomOf: () => (/* binding */ wisdomOf),
/* harmony export */   xpPerBase: () => (/* binding */ xpPerBase),
/* harmony export */   zoneMonsters: () => (/* binding */ zoneMonsters)
/* harmony export */ });
/* harmony import */ var _calibration_setupDto_pure_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../calibration/setupDto-pure.mjs */ "./tools/calibration/setupDto-pure.mjs");
/* harmony import */ var _src_combatsimulator_combatSimulator_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/combatsimulator/combatSimulator.js */ "./src/combatsimulator/combatSimulator.js");
/* harmony import */ var _src_combatsimulator_events_combatStartEvent_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../../src/combatsimulator/events/combatStartEvent.js */ "./src/combatsimulator/events/combatStartEvent.js");
/* harmony import */ var _src_combatsimulator_player_js__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../../src/combatsimulator/player.js */ "./src/combatsimulator/player.js");
/* harmony import */ var _src_combatsimulator_simResult_js__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../../src/combatsimulator/simResult.js */ "./src/combatsimulator/simResult.js");
/* harmony import */ var _src_combatsimulator_zone_js__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ../../src/combatsimulator/zone.js */ "./src/combatsimulator/zone.js");
/* harmony import */ var _src_combatsimulator_monster_js__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ../../src/combatsimulator/monster.js */ "./src/combatsimulator/monster.js");
/* harmony import */ var _src_simSetup_js__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ../../src/simSetup.js */ "./src/simSetup.js");
/* harmony import */ var _src_whatif_seals_mjs__WEBPACK_IMPORTED_MODULE_8__ = __webpack_require__(/*! ../../src/whatif/seals.mjs */ "./src/whatif/seals.mjs");
/* harmony import */ var _src_combatsimulator_talismans_js__WEBPACK_IMPORTED_MODULE_9__ = __webpack_require__(/*! ../../src/combatsimulator/talismans.js */ "./src/combatsimulator/talismans.js");
/* harmony import */ var _src_combatsimulator_lootPricing_js__WEBPACK_IMPORTED_MODULE_10__ = __webpack_require__(/*! ../../src/combatsimulator/lootPricing.js */ "./src/combatsimulator/lootPricing.js");
/* harmony import */ var _src_unitPrice_mjs__WEBPACK_IMPORTED_MODULE_11__ = __webpack_require__(/*! ../../src/unitPrice.mjs */ "./src/unitPrice.mjs");
/* harmony import */ var _src_typedDropPrices_mjs__WEBPACK_IMPORTED_MODULE_12__ = __webpack_require__(/*! ../../src/typedDropPrices.mjs */ "./src/typedDropPrices.mjs");
/* harmony import */ var _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__ = __webpack_require__(/*! ../../src/combatsimulator/data/itemDetailMap.json */ "./src/combatsimulator/data/itemDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_combatMonsterDetailMap_json__WEBPACK_IMPORTED_MODULE_14__ = __webpack_require__(/*! ../../src/combatsimulator/data/combatMonsterDetailMap.json */ "./src/combatsimulator/data/combatMonsterDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_15__ = __webpack_require__(/*! ../../src/combatsimulator/data/openableLootDropMap.json */ "./src/combatsimulator/data/openableLootDropMap.json");
/* harmony import */ var _src_combatsimulator_data_actionDetailMap_json__WEBPACK_IMPORTED_MODULE_16__ = __webpack_require__(/*! ../../src/combatsimulator/data/actionDetailMap.json */ "./src/combatsimulator/data/actionDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_dungeonShopItemDetailMap_json__WEBPACK_IMPORTED_MODULE_17__ = __webpack_require__(/*! ../../src/combatsimulator/data/dungeonShopItemDetailMap.json */ "./src/combatsimulator/data/dungeonShopItemDetailMap.json");
/* harmony import */ var _src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__ = __webpack_require__(/*! ../../src/whatif/dungeon.mjs */ "./src/whatif/dungeon.mjs");
/* harmony import */ var _prices_mjs__WEBPACK_IMPORTED_MODULE_19__ = __webpack_require__(/*! ./prices.mjs */ "./tools/whatif/prices.mjs");
// One seeded engine run of the party, with metrics read at several sim-hour checkpoints of the same run.
// The run is the one tools/calibration/run.mjs makes (same DTOs, buffs, seeding and prices); a checkpoint at
// h hours holds exactly the state a run of --hours h ends in, since simulate() stops at the first event at or
// past its limit and so does the checkpoint.
// The pure part: static imports only, no node: module, no file read, no import.meta, no computed import(), so a bundler (webpack, for a
// Web Worker) and Node load it alike. The prices come in as data (opts.priceTable, built by buildPrices from the market table). In Node
// the loader hooks (tools/calibration/hooks.mjs) must be registered before this file is imported; engine.mjs is the Node side (hooks,
// root, the prices file) and wraps runParty, measureNeed and measureAbility.










 // expected ("No RNG") drops, as the page

 // typed prices for drops with no market price, as the page





 // what a dungeon run is worth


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
    for (const item of Object.values(_src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__)) {
        if (item.hrid in market) {
            prices[item.hrid] = { ask: -1, bid: -1, vendor: item.sellPrice };
            if (market[item.hrid]['0']) { prices[item.hrid].ask = market[item.hrid]['0'].a; prices[item.hrid].bid = market[item.hrid]['0'].b; }
        }
    }
    (0,_src_unitPrice_mjs__WEBPACK_IMPORTED_MODULE_11__.addDerivedPrices)(prices, _src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_15__, { cowbells }); // Coin, Cowbells and the treasure chests, as the page
    return prices;
}

// Value of one dropped unit, { pre, post } market tax (prices.mjs dropValueOf). Exported for the recorded side of tools/calibration/profit.mjs, so a
// recorded drop is priced by this same code.
function dropValue(prices, hrid) {
    return (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_19__.dropValueOf)(prices, hrid, _src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_15__);
}

// Cost of one used food or drink: its ask, 500 when it has none, as the panel.
function consumableCost(prices, hrid) {
    return prices[hrid]?.ask > 0 ? prices[hrid].ask : 500;
}

// The items on the rare drop tables of these monsters (the drops whose luck dominates a short stretch's loot).
function rareTableItems(monsterHrids) {
    const out = new Set();
    for (const m of monsterHrids) for (const d of _src_combatsimulator_data_combatMonsterDetailMap_json__WEBPACK_IMPORTED_MODULE_14__[m]?.rareDropTable || []) out.add(d.itemHrid);
    return out;
}

// One completed run of a dungeon for one player, at these prices (the rules: src/whatif/dungeon.mjs). typed: as metrics(). Returns { drops, keys: Map
// itemHrid -> count, keysCost, typed (the typed prices with each token's shop trade in them; a typed token price wins), isToken, perRun (what the
// result shows of it, after tax) }.
const runCache = new WeakMap(); // prices -> { <dungeon#tier>: the valued run } (typed prices make their own: not kept)
function dungeonRun(hrid, tier, prices, typed = {}) {
    const keep = !Object.keys(typed).length, kept = runCache.get(prices) ?? {}, id = hrid + '#' + tier;
    if (keep && kept[id]) return kept[id];
    const dungeon = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__.dungeonOf)(_src_combatsimulator_data_actionDetailMap_json__WEBPACK_IMPORTED_MODULE_16__[hrid]), pre = (h) => dropValue(prices, h).pre, sold = (v) => v * (1 - _prices_mjs__WEBPACK_IMPORTED_MODULE_19__.MARKET_TAX);
    const trades = {}, withTokens = { ...typed };
    for (const h of new Set((dungeon.info.rewardDropTable ?? []).flatMap((r) => (_src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_15__[r.itemHrid] ?? []).map((c) => c.itemHrid)))) {
        if (!(0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__.isToken)(_src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__, h)) continue;
        trades[h] = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__.tokenTrade)(h, _src_combatsimulator_data_dungeonShopItemDetailMap_json__WEBPACK_IMPORTED_MODULE_17__, pre);
        if (trades[h] && !(h in typed)) withTokens[h] = trades[h].price;
    }
    const valueOf = (h) => (h in withTokens && !(h in prices) ? sold(withTokens[h]) : dropValue(prices, h).post || null);
    const keyCost = (h) => (prices[h]?.ask > 0 ? prices[h].ask : null);
    const { drops, keys, shut } = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__.runRewards)(dungeon, tier, { items: _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__, openables: _src_combatsimulator_data_openableLootDropMap_json__WEBPACK_IMPORTED_MODULE_15__, valueOf, keyCost });
    const tokens = [...drops].filter(([h]) => (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__.isToken)(_src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__, h)), worth = (list) => list.reduce((a, [h, n]) => a + n * (valueOf(h) ?? 0), 0);
    const keysCost = [...keys].reduce((a, [h, n]) => a + n * (keyCost(h) ?? 0), 0), reward = worth([...drops]), tokenValue = worth(tokens);
    const run = {
        drops, keys, keysCost, typed: withTokens, isToken: (h) => (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__.isToken)(_src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__, h),
        perRun: {
            net: reward - keysCost, reward, tokenValue, keysCost, keys: Object.fromEntries(keys), shut,
            tokens: Object.fromEntries(tokens.map(([h, n]) => [h, { count: n, trade: trades[h] ?? null }])),
            tokensUnpriced: tokens.filter(([h]) => valueOf(h) === null).map(([h]) => h),
            unknown: [...drops.keys()].filter((h) => valueOf(h) === null && (_src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__[h].isTradable || (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_18__.isToken)(_src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__, h))), // could be worth Coin, and nobody knows how much; an item the game does not let anyone sell (a cape) is worth 0 for sure
            unpriced: [...[...drops.keys()].filter((h) => valueOf(h) === null), ...[...keys.keys()].filter((h) => keyCost(h) === null)], // counted as 0: no price known
        },
    };
    if (keep) runCache.set(prices, { ...kept, [id]: run });
    return run;
}

// Per-player and party metrics from one snapshot: what the run did (countSnapshot), then its money (priceCheckpoint).
// typed: { itemHrid: price } for drops the price list does not know (src/typedDropPrices.mjs); such a drop is worth its
// typed price (taxed after tax like any sale), or 0 with none. profitWithoutUnpricedPerDay leaves those drops out.
// rareAfterTaxPerDay: the after-tax value of the rare-table drops alone (already inside profitAfterTaxPerDay).
// A dungeon (snap.dungeon): the drops are the completed runs' rewards, never the monsters' (dungeonRun), and the keys are a cost. Runs an hour are the
// completed runs over the time the ended runs took (the last run's start), so the run still going neither counts nor thins the rate. Its checkpoint
// also has keysPerDay and tokenValuePerDay (after tax) per player and party, and `dungeon` (runs, failed share, mean wave reached, one run's value).
function metrics(snap, names, prices, typed = {}) {
    return priceCheckpoint(countSnapshot(snap, names), prices, typed);
}

// What one snapshot did, with no money in it: the rates that need no price, and `loot`, all that a price is put on: per player the expected drops
// ({ itemHrid: amount }, in the order they are summed; none in a dungeon, whose drops and keys are its completed runs', worked out at the prices asked: which chests are worth
// their key is a matter of price) and the food and drinks used, and the items of the rare drop tables among the drops.
function countSnapshot(snap, names) {
    const simHours = snap.simulatedTime / ONE_HOUR;
    const hoursForRates = (snap.lastEncounterFinishTime > 0 ? snap.lastEncounterFinishTime : snap.simulatedTime) / ONE_HOUR;
    const d = snap.dungeon, ended = d ? d.completed + d.failed : 0;
    const players = {}, loot = { ...(d ? { dungeon: { hrid: d.hrid, tier: snap.difficultyTier } } : {}), rare: [], players: {} }, seen = new Set();
    const rare = d ? new Set() : rareTableItems(Object.keys(snap.deaths).filter((h) => !/^player\d+$/.test(h)));
    names.forEach((name, i) => {
        const ph = 'player' + (i + 1), drops = d ? new Map() : (0,_src_combatsimulator_lootPricing_js__WEBPACK_IMPORTED_MODULE_10__.expectedDrops)(snap, ph);
        for (const hrid of drops.keys()) if (rare.has(hrid)) seen.add(hrid);
        loot.players[name] = { drops: Object.fromEntries(drops), used: { ...snap.consumablesUsed[ph] } };
        const xp = Object.values(snap.experienceGained[ph] || {}).reduce((a, b) => a + b, 0);
        players[name] = {
            expPerHour: xp / simHours,
            expPerHourBySkill: Object.fromEntries(Object.entries(snap.experienceGained[ph] || {}).map(([k, v]) => [k, v / simHours])),
            deathsPerHour: (snap.deaths[ph] || 0) / simHours,
            // Casts per day of each ability (hrid -> casts / day), the level clock's uses per day (src/whatif/payback.mjs).
            abilityUsesPerDay: Object.fromEntries(Object.entries(snap.abilityUses?.[ph] || {}).map(([k, v]) => [k, v / simHours * 24])),
        };
    });
    loot.rare = [...seen];
    return {
        simHours, encounters: snap.encounters, encountersPerHour: snap.encounters / hoursForRates, players, loot,
        ...(d ? { dungeon: { completed: d.completed, failed: d.failed, failedShare: ended ? d.failed / ended : null, wave: ended ? d.waves / ended : null, lastWave: d.lastWave, completedPerHour: d.runTime > 0 ? d.completed / (d.runTime / ONE_HOUR) : 0 } } : {}),
    };
}

// A checkpoint at these prices: the one function that puts money on a run, a new one or a stored one (fights read no price, so a stored run is worth
// at any day's prices what a new run would be, to the last digit). The money it came with, if any, is not read. Consumables at ask (500 when no ask), as the panel.
function priceCheckpoint(cp, prices, typed = {}) {
    if (!cp.loot) throw new Error('a run without its drops cannot be priced (stored before runs kept them)');
    const { simHours, loot } = cp, perDay = (v) => v / simHours * 24, rare = new Set(loot.rare);
    const run = loot.dungeon ? dungeonRun(loot.dungeon.hrid, loot.dungeon.tier, prices, typed) : null, runs = run ? cp.dungeon.completedPerHour * simHours : 0; // the runs the whole time is worth
    const keys = run ? run.keysCost * runs : 0, runDrops = run ? [...run.drops].map(([h, n]) => [h, n * runs]) : null;
    const players = {};
    const party = { incomePerDay: 0, consumablesPerDay: 0, profitPerDay: 0, profitAfterTaxPerDay: 0, profitWithoutUnpricedPerDay: 0, rareAfterTaxPerDay: 0, expPerHour: 0, deathsPerHour: 0, ...(run ? { keysPerDay: 0, tokenValuePerDay: 0 } : {}) };
    for (const [name, { drops, used }] of Object.entries(loot.players)) {
        let pre = 0, post = 0, cons = 0, typedPre = 0, rarePost = 0, tokenPost = 0;
        const priced = (0,_src_typedDropPrices_mjs__WEBPACK_IMPORTED_MODULE_12__.priceDrops)(runDrops ?? Object.entries(drops), prices, run ? run.typed : typed, (hrid) => dropValue(prices, hrid).pre);
        for (const r of priced.rows) {
            if (run?.isToken(r.itemHrid)) tokenPost += r.price * (1 - _prices_mjs__WEBPACK_IMPORTED_MODULE_19__.MARKET_TAX) * r.amount;
            if (r.unpriced) { typedPre += r.price * r.amount; pre += r.price * r.amount; post += r.price * (1 - _prices_mjs__WEBPACK_IMPORTED_MODULE_19__.MARKET_TAX) * r.amount; continue; }
            const v = dropValue(prices, r.itemHrid); pre += v.pre * r.amount; post += v.post * r.amount;
            if (rare.has(r.itemHrid)) rarePost += v.post * r.amount;
        }
        const unpricedDropsPerHour = Object.fromEntries(priced.unpriced.map((r) => [r.itemHrid, r.amount / simHours]));
        for (const [hrid, n] of Object.entries(used)) cons += consumableCost(prices, hrid) * n;
        const p = {
            ...cp.players[name],
            incomePerDay: perDay(pre),
            consumablesPerDay: perDay(cons),
            profitPerDay: perDay(pre - keys - cons),
            profitAfterTaxPerDay: perDay(post - keys - cons),
            profitWithoutUnpricedPerDay: perDay(pre - typedPre - keys - cons),
            rareAfterTaxPerDay: perDay(rarePost),
            unpricedDropsPerHour,
            ...(run ? { keysPerDay: perDay(keys), tokenValuePerDay: perDay(tokenPost) } : {}),
        };
        players[name] = p;
        for (const k of Object.keys(party)) party[k] += p[k]; // expPerHourBySkill and unpricedDropsPerHour stay per player
    }
    return { ...cp, players, party, ...(run ? { dungeon: { ...cp.dungeon, perRun: run.perRun } } : {}) };
}

// The DTOs the UI builds from the setups, with the level-gap debuff (tools/calibration/run.mjs:62-68).
function buildDtos(setups, { legacyImport = false } = {}) {
    const dtos = setups.map((s, i) => (0,_calibration_setupDto_pure_mjs__WEBPACK_IMPORTED_MODULE_0__.buildDto)(s, i + 1, { legacyImport }));
    // The setup's talismans, in this fork's shape or upstream's (src/combatsimulator/talismans.js importedTalismans); absent when it has none.
    dtos.forEach((d, i) => { const t = (0,_src_combatsimulator_talismans_js__WEBPACK_IMPORTED_MODULE_9__.importedTalismans)(setups[i]); if (t) d.talismans = structuredClone(t); });
    let maxCL = 1;
    for (const d of dtos) { d.combatLevel = (0,_calibration_setupDto_pure_mjs__WEBPACK_IMPORTED_MODULE_0__.calcCombatLevel)(d.staminaLevel, d.intelligenceLevel, d.defenseLevel, d.attackLevel, d.meleeLevel, d.rangedLevel, d.magicLevel); maxCL = Math.max(maxCL, d.combatLevel); }
    for (const d of dtos) d.debuffOnLevelGap = maxCL / d.combatLevel > 1.2 ? -Math.min(0.9, 3 * (maxCL / d.combatLevel - 1.2)) : 0;
    return dtos;
}

// The XP by skill one base XP gives a player of this setup, by the engine's own rule (simResult.js addExperienceGain): where the weapon and the charm send it, with the
// gear's bonus per skill. What every skill shares (the XP buffs, the party's level gap) is left out: only the proportions count. The fight is the same whichever charm is worn,
// so the XP per hour under one charm gives the XP per hour under any other.
function xpPerBase(setup) {
    const dto = buildDtos([setup])[0], player = (0,_src_simSetup_js__WEBPACK_IMPORTED_MODULE_7__.applyTalismans)(_src_combatsimulator_player_js__WEBPACK_IMPORTED_MODULE_3__["default"].createFromDTO(structuredClone(dto)), dto.talismans), seen = { experienceGained: {} };
    player.updateCombatDetails();
    _src_combatsimulator_simResult_js__WEBPACK_IMPORTED_MODULE_4__["default"].prototype.addExperienceGain.call(seen, player, 1);
    return Object.fromEntries(Object.entries(seen.experienceGained[player.hrid]).filter(([, x]) => x > 0));
}

// The sum of the XP bonuses (wisdom) a player fights with: the gear's, the house's, the guild's, the achievements', the community's, the seals' and the drinks', by the
// engine's own rule (simResult.js addExperienceGain: 1 + combatExperience). The drinks count as always on, as they are in a fight that never runs out of them.
// opts: runParty's (comdrop, comexp, moopass, seals, tier, zone).
function wisdomOf(setup, opts = {}) {
    const dto = buildDtos([setup])[0], zone = opts.zone ? new _src_combatsimulator_zone_js__WEBPACK_IMPORTED_MODULE_5__["default"](opts.zone, opts.tier ?? 0) : null, player = fighterOf(dto, setup.name, zone, extraBuffsFor(opts), opts);
    player.generatePermanentBuffs();
    for (const d of player.drinks) for (const b of d?.buffs ?? []) player.addPermanentBuff(b);
    player.clearBuffs(); // the start of a fight: the permanent buffs come into force
    return player.combatDetails.combatStats.combatExperience;
}

// A player as a run starts with them: the zone's buffs, the party's, and their own seals, built as the page's own simulation builds them.
function fighterOf(dto, name, zone, extraBuffs, opts) {
    const pl = _src_combatsimulator_player_js__WEBPACK_IMPORTED_MODULE_3__["default"].createFromDTO(structuredClone(dto));
    pl.zoneBuffs = zone?.buffs || [];
    pl.extraBuffs = [...extraBuffs, ...(0,_src_simSetup_js__WEBPACK_IMPORTED_MODULE_7__.buildExtraBuffs)({ personalBuffs: (0,_src_whatif_seals_mjs__WEBPACK_IMPORTED_MODULE_8__.sealHrids)(opts.seals, name) })];
    (0,_src_simSetup_js__WEBPACK_IMPORTED_MODULE_7__.applyTalismans)(pl, dto.talismans); // the same step as src/simSetup.js createSimPlayer; absent = no change
    return pl;
}

function extraBuffsFor({ comdrop = 0, comexp = 0, moopass = false }) {
    const buffBase = { ratioBoost: 0, ratioBoostLevelBonus: 0, flatBoostLevelBonus: 0, startTime: '0001-01-01T00:00:00Z', duration: 0 };
    const out = [];
    if (moopass) out.push({ ...buffBase, uniqueHrid: '/buff_uniques/experience_moo_pass_buff', typeHrid: '/buff_types/wisdom', flatBoost: 0.05 });
    if (comexp > 0) out.push({ ...buffBase, uniqueHrid: '/buff_uniques/experience_community_buff', typeHrid: '/buff_types/wisdom', flatBoost: 0.005 * (comexp - 1) + 0.2 });
    if (comdrop > 0) out.push({ ...buffBase, uniqueHrid: '/buff_uniques/combat_community_buff', typeHrid: '/buff_types/combat_drop_quantity', flatBoost: 0.005 * (comdrop - 1) + 0.2 });
    return out;
}

// The ended runs of a dungeon, read at each start of a run (its first wave): { hrid, completed, failed, runTime (sim time the ended runs took), waves (the
// waves they reached, summed: a failed run its last wave, a completed one a wave more than the dungeon has), lastWave (how many it has) }.
// It only observes: the engine's own counts and clock. null in any other place.
function watchRuns(sim, zone) {
    if (!zone.isDungeon) return null;
    const lastWave = zone.dungeonSpawnInfo.maxWaves, seen = { hrid: zone.hrid, completed: 0, failed: 0, runTime: 0, waves: 0, lastWave }, next = zone.getNextWave;
    let reached = 0; // the wave spawned last
    zone.getNextWave = function (...args) {
        const wave = next.apply(this, args);
        if (this.encountersKilled === 2) { // the first wave has just spawned
            const waves = seen.waves + (this.dungeonsCompleted > seen.completed ? lastWave + 1 : reached);
            Object.assign(seen, { completed: this.dungeonsCompleted, failed: this.dungeonsFailed, runTime: sim.simulationTime, waves });
        }
        reached = this.encountersKilled - 1;
        return wave;
    };
    return seen;
}

function snapshot(sim, dungeon = null) {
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
        ...(dungeon ? { dungeon } : {}),
    });
}

// opts: { setups: [setup JSON], names, seed, streams (bool, the RNG-stream prototype above), checkpoints: [hours ascending], tier, zone, comdrop, comexp, moopass, seals ({ <player>: seals }, src/whatif/seals.mjs), priceTable (buildPrices' result, made with the `cowbells` of the run's options), dropPrices ({ itemHrid: price } for drops with no market price), legacyImport, onPlayers(players, names, sim) }
// Returns { wallSeconds, checkpoints: [metrics at each checkpoint] }.
async function runParty(opts) {
    const { setups, seed, checkpoints, tier = 4, zone: zoneHrid = '/actions/combat/infernal_abyss' } = opts;
    const names = opts.names || setups.map((s) => s.name);
    const prices = opts.priceTable;
    if (!prices) throw new Error('runParty: opts.priceTable is required (buildPrices of the market table)');
    const typed = opts.dropPrices || {};
    seedRandom(seed);
    const dtos = buildDtos(setups, opts);
    const zone = new _src_combatsimulator_zone_js__WEBPACK_IMPORTED_MODULE_5__["default"](zoneHrid, tier);
    const extraBuffs = extraBuffsFor(opts);
    const players = dtos.map((d, i) => fighterOf(d, setups[i].name, zone, extraBuffs, opts));
    const sim = new _src_combatsimulator_combatSimulator_js__WEBPACK_IMPORTED_MODULE_1__["default"](players, zone, null, {});
    if (opts.streams) installStreams(sim, zone, seed);
    const dungeonRuns = watchRuns(sim, zone);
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
        out.push(metrics(snapshot(sim, dungeonRuns), names, prices, typed));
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
    const isFood = (k) => _src_combatsimulator_data_itemDetailMap_json__WEBPACK_IMPORTED_MODULE_13__[k]?.categoryHrid === '/item_categories/food';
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

// How many of each spawn entry a normal fight brings on average, exact: the engine (zone.js getRandomEncounter) draws up to maxSpawnCount times by rate and
// stops at the first draw that would pass maxTotalStrength, so a strong monster comes less often than its rate says.
function spawnsPerFight({ spawns, maxSpawnCount, maxTotalStrength }) {
    const total = spawns.reduce((a, s) => a + s.rate, 0), mean = spawns.map(() => 0);
    const draw = (left, strength, chance) => {
        if (left <= 0) return;
        spawns.forEach((s, i) => {
            if (strength + s.strength > maxTotalStrength) return;
            const c = chance * s.rate / total;
            mean[i] += c;
            draw(left - 1, strength + s.strength, c);
        });
    };
    draw(maxSpawnCount, 0, 1);
    return mean;
}

// The normal fights of a zone, [{ spawns: a random spawn list, share: of the normal fights, those that draw from it }], and the monsters of its boss fights.
// A dungeon's boss fights are its waves with fixed monsters; every other wave is a normal fight.
function fightsOf(zone) {
    if (!zone.isDungeon) return { normal: [{ spawns: zone.monsterSpawnInfo.randomSpawnInfo, share: 1 }], bosses: zone.monsterSpawnInfo.bossSpawns || [] };
    const { maxWaves, fixedSpawnsMap } = zone.dungeonSpawnInfo, bosses = [], waves = new Map();
    for (let wave = 1; wave <= maxWaves; wave++) {
        if (fixedSpawnsMap[wave]) { bosses.push(...fixedSpawnsMap[wave]); continue; }
        const spawns = zone.randomSpawnsOf(wave);
        waves.set(spawns, (waves.get(spawns) ?? 0) + 1);
    }
    const count = [...waves.values()].reduce((a, n) => a + n, 0);
    return { normal: [...waves].map(([spawns, n]) => ({ spawns, share: n / count })), bosses };
}

// The monster types of a zone at a tier, as the engine builds them: [{ hrid, boss, perFight, maxHp, armor, water, nature, fire, charges }], one row a type.
// perFight: how many a normal fight brings on average (0 for one that only comes in a boss fight); boss: it comes in boss fights only (fightsOf: in a dungeon,
// the waves with fixed monsters). maxHp, armor and the resistances are the totals a hit meets, before any buff; charges: it has an ability that charges up at this tier.
function zoneMonsters(zoneHrid, tier = 0) {
    const { normal, bosses } = fightsOf(new _src_combatsimulator_zone_js__WEBPACK_IMPORTED_MODULE_5__["default"](zoneHrid, tier)), rows = new Map();
    const add = (spawn, boss, perFight) => {
        const old = rows.get(spawn.combatMonsterHrid);
        if (old) { old.perFight += perFight; return; }
        const m = new _src_combatsimulator_monster_js__WEBPACK_IMPORTED_MODULE_6__["default"](spawn.combatMonsterHrid, (spawn.difficultyTier ?? 0) + tier);
        m.updateCombatDetails();
        const d = m.combatDetails;
        rows.set(m.hrid, { hrid: m.hrid, boss, perFight, maxHp: d.maxHitpoints, armor: d.totalArmor, water: d.totalWaterResistance, nature: d.totalNatureResistance, fire: d.totalFireResistance, charges: m.abilities.some((a) => a?.isCharged) });
    };
    for (const { spawns, share } of normal) { const mean = spawnsPerFight(spawns); spawns.spawns.forEach((s, i) => add(s, false, mean[i] * share)); }
    for (const s of bosses) add(s, true, 0);
    return [...rows.values()];
}

// The mean damage of an ability's landed hits in one run's record of attacks ({ target: { ability: { damage or 'miss': count } } }): { mean, n }.
// A hit's damage is what it took from the target, so one that kills counts for the health that was left. n 0: no hit landed.
function landedHits(attacks, ability) {
    let n = 0, sum = 0;
    for (const by of Object.values(attacks || {})) for (const [damage, count] of Object.entries(by[ability] || {})) if (damage !== 'miss') { n += count; sum += Number(damage) * count; }
    return { mean: n ? sum / n : 0, n };
}

// Counts the heal rolls of one player's ability in a run, each before the cut at the target's maximum health, one per unit healed. It only observes: it
// changes no decision and draws no random number. Returns { n, sum }, filled as the run goes.
function installHealCounter(sim, playerHrid, ability) {
    const rec = { n: 0, sum: 0 }, heal = sim.processAbilityHealEffect;
    sim.processAbilityHealEffect = function (source, cast, ...rest) {
        if (source.hrid !== playerHrid || cast.hrid !== ability) return heal.call(this, source, cast, ...rest);
        const add = (unit) => { unit.addHitpoints = function (hp) { rec.n++; rec.sum += hp; return Object.getPrototypeOf(this).addHitpoints.call(this, hp); }; };
        this.players.forEach(add);
        try { return heal.call(this, source, cast, ...rest); } finally { for (const unit of this.players) delete unit.addHitpoints; }
    };
    return rec;
}

// One ability's inputs for its trigger value (triggers.mjs loadoutTriggers): the mean landed hit and the mean heal roll per unit healed, over runs of the
// party with that ability in the player's loadout. opts: runParty's options (setups, tier, zone, ...) plus { name, ability, seeds, hours }.
// Returns { ability, hit: { mean, n }, heal: { mean, n } }.
async function measureAbility(opts) {
    const { name, ability, seeds, hours } = opts, names = opts.names || opts.setups.map((s) => s.name), hrid = 'player' + (names.indexOf(name) + 1);
    const hit = { n: 0, sum: 0 }, heal = { n: 0, sum: 0 };
    for (const seed of seeds) {
        let sim, rolls;
        await runParty({ ...opts, seed, checkpoints: [hours], onPlayers: (pls, nm, s) => { sim = s; rolls = installHealCounter(s, hrid, ability); } });
        const h = landedHits(sim.simResult.attacks[hrid], ability);
        hit.n += h.n; hit.sum += h.mean * h.n;
        heal.n += rolls.n; heal.sum += rolls.sum;
    }
    const out = (r) => ({ mean: r.n ? r.sum / r.n : 0, n: r.n });
    return { ability, hit: out(hit), heal: out(heal) };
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
/* harmony export */   TRAINEE_CHARM_COIN: () => (/* binding */ TRAINEE_CHARM_COIN),
/* harmony export */   bookPurchases: () => (/* binding */ bookPurchases),
/* harmony export */   dropValueOf: () => (/* binding */ dropValueOf),
/* harmony export */   highestFree: () => (/* binding */ highestFree),
/* harmony export */   makePricer: () => (/* binding */ makePricer),
/* harmony export */   ownedInstead: () => (/* binding */ ownedInstead),
/* harmony export */   shopPrice: () => (/* binding */ shopPrice),
/* harmony export */   slotPrice: () => (/* binding */ slotPrice),
/* harmony export */   swapLevelsOf: () => (/* binding */ swapLevelsOf),
/* harmony export */   upgradeLevels: () => (/* binding */ upgradeLevels)
/* harmony export */ });
/* harmony import */ var _src_unitPrice_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/unitPrice.mjs */ "./src/unitPrice.mjs");
// Gold cost of equipment changes, from the per-level market entries, with 4% market tax on every sale (design
// docs/proposals/what-if.md 1.1, 2.3).
// - Buy +N: the +N ask. A +N with no ask is "no seller", never priced from the bid.
// - Buy +0 of an item the game's own shop sells (shopPrice): the shop's fixed price, or the +0 ask when that is lower.
// - Sell +M: the +M bid less 4% tax. No bid means "no buyer": the old item is kept and its value is not counted.
// - Upgrade own +M to +N: buy +N and sell +M.
// - The Philosopher's Mirror is not priced, for now: it comes back if self-enhancing is
//   ever included. A level nobody sells has no price, so it is never offered.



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

// The Coin price of an item in the game's General Shop, always in stock and always +0; null: not sold there for Coin. Only the Trainee charms: they cannot be
// traded, so the market never lists one. The shop's other equipment (the 5,000 Coin starting weapons) is on the market at about that price.
const TRAINEE_CHARM_COIN = 250000;
const shopPrice = (hrid) => (/^\/items\/trainee_[a-z]+_charm$/.test(hrid) ? TRAINEE_CHARM_COIN : null);

function makePricer(market) {
    const entry = (hrid, lvl) => market[hrid]?.[String(lvl)];

    // { cost, path: 'market' | 'shop' }; cost Infinity = no seller.
    function buy(hrid, lvl) {
        const ask = entry(hrid, lvl)?.a, shop = Number(lvl) === 0 ? shopPrice(hrid) : null;
        if (shop !== null && !(ask > 0 && ask < shop)) return { cost: shop, path: 'shop' };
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
        return finish({ cost: b.cost - s.value, path: (b.path === 'shop' ? 'shop' : 'buy') + (fromHrid ? ', sell old' : ''), noBuyer: !!s.noBuyer }, to);
    }

    function finish(r, to) {
        const out = { ...r, to, known: Number.isFinite(r.cost) };
        if (!out.known) out.note = 'no seller';
        if (r.noBuyer) out.note = (out.note ? out.note + '; ' : '') + 'old item has no buyer, kept, not counted';
        return out;
    }

    // The levels 0 to MAX_ENHANCEMENT of an item that have a price, lowest first: those the market lists with a seller (an ask), and +0 of what the shop sells.
    function listedLevels(hrid) {
        const out = [];
        for (let l = 0; l <= MAX_ENHANCEMENT; l++) if (Number.isFinite(buy(hrid, l).cost)) out.push(l);
        return out;
    }

    return { buy, sell, upgrade, swap, listedLevels };
}

// ---- One purchase per slot ----
// The changes of one search are bought together, so a later change to a slot already changed replaces the earlier one: the earlier item is never
// bought, never resold, and the slot is one purchase from the item the player owns to the last item picked.
// A purchase: { from: { item, level } | null (the item owned; null = an empty slot), to: { item, level }, cost (buy `to`, sell `from`), path, note (the price path) }.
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
    const purchase = { from, to, cost: whole.cost, path: whole.path, note: whole.note ?? '' };
    if (!bought) return { ...whole, purchase };
    return { ...whole, cost: whole.cost - bought.cost, spend: Math.max(whole.cost, 0) - Math.max(bought.cost, 0), purchase, insteadOf: [{ ...bought.to, cost: bought.cost }] };
}

// The levels of one other item offered for one slot, as changes with their price: every one that costs Coin, and of those that cost nothing or free Coin the
// highest alone. A lower level of the same item never gains more, and the search ranks free changes by their gain, never by the Coin they free.
function highestFree(swaps) {
    const level = (c) => c.ops[0].level, top = Math.max(...swaps.filter((c) => c.cost.cost <= 0).map(level));
    return swaps.filter((c) => c.cost.cost > 0 || level(c) === top);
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

// Every level is tried: most leave fast on their cost. With no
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

/***/ "./tools/whatif/stylefit.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/stylefit.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   FILLERS: () => (/* binding */ FILLERS),
/* harmony export */   abilityKind: () => (/* binding */ abilityKind),
/* harmony export */   abilityMisfit: () => (/* binding */ abilityMisfit),
/* harmony export */   abilityPool: () => (/* binding */ abilityPool),
/* harmony export */   boundsOf: () => (/* binding */ boundsOf),
/* harmony export */   dealsOf: () => (/* binding */ dealsOf),
/* harmony export */   endsCharge: () => (/* binding */ endsCharge),
/* harmony export */   isAura: () => (/* binding */ isAura),
/* harmony export */   isTankBuff: () => (/* binding */ isTankBuff),
/* harmony export */   misfit: () => (/* binding */ misfit),
/* harmony export */   orderPlace: () => (/* binding */ orderPlace),
/* harmony export */   playerFit: () => (/* binding */ playerFit),
/* harmony export */   poolContext: () => (/* binding */ poolContext),
/* harmony export */   poolMisfit: () => (/* binding */ poolMisfit),
/* harmony export */   triggerBasis: () => (/* binding */ triggerBasis),
/* harmony export */   zoneWeakTo: () => (/* binding */ zoneWeakTo)
/* harmony export */ });
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _drinkfill_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./drinkfill.mjs */ "./tools/whatif/drinkfill.mjs");
// Style fit of the what-if search: one place decides whether a piece of gear fits the player (`misfit`) and one whether an
// ability does (`abilityMisfit`); every candidate builder asks them, and what they drop is listed as left out. Gear or
// abilities of another style are never candidates, however good their other stats (Owner: "The other stats are too
// important"; "the what-if shouldn't even be TRYING to equip gear, abilities, coffees, etc., that don't match the player's
// combat style and element"). Everything is read from the game's own data; no item or ability is named here.
//
// Gear. What binds a piece (anything else is neutral and stays a candidate, unless a penalty rule below drops it):
//   - a POSITIVE base value of an offensive style stat: stab|slash|smash|melee, ranged or magic + Accuracy|Damage|Experience
//     (stab, slash, smash and melee all count as melee). Negative values (every melee and ranged piece carries a negative
//     magicAccuracy) and Evasion, Resistance, armor and the like say nothing about style.
//   - a POSITIVE base value of fire|water|nature + Amplify|Penetration binds it to that element.
//   - a weapon also binds to its own style (combatStats.combatStyleHrids[0]) and its element (combatStats.damageType).
// A piece fails the player when it is bound to styles that do not include his, or to elements that do not include his
// (only a mage has an element; a player with no element is never failed by an element binding, so a ranged piece with
// water amplify stays for a ranged player, and a style-free piece with an element amplify stays for melee and ranged),
// or by one of the two penalty rules:
//   P. a NEGATIVE value of his own style's Accuracy or Damage (melee: stab, slash, smash or melee), or, for a mage, of his
//      element's Amplify or Penetration (plate and bucklers for a mage: their magicAccuracy penalty);
//   F. for a ranged player, a piece whose level requirements name only Defense, with a negative magicAccuracy and no
//      positive stat of his style (the melee plate family, which carries no ranged penalty).
//
// Abilities. An ability fails the player by one of:
//   D. a damage effect whose combat style is not his (stab, slash, smash are melee); for a mage also one whose damage type is
//      not his element; for a melee player also one of another melee kind than his weapon's (a sword user is never offered
//      a stab or smash ability). An ability with no damage effect (heals, auras, buffs) is never failed by D.
//   B. a self buff with no damage effect, every boost of which helps only damage the player never deals. What a boost type
//      helps: `physical_amplify` physical damage, `<element>_amplify` that element's damage, `attack_speed` auto attacks
//      (a mage never auto attacks: drinkfill.mjs rule b); any other boost
//      helps everyone. What the player deals: his weapon's damage type, the damage type of every ability D keeps for him,
//      and auto attacks unless he is a mage. So a mage drops a physical amplify or attack speed buff, a melee player an
//      elemental amplify buff, and a ranged player keeps it (his style's abilities deal elemental damage).
//   H. a heal (a heal effect and no damage effect), for a player who is not a mage.
//   T. a tank buff (a self buff with no damage effect, every boost of which is threat, thorns, retaliation, evasion or
//      expose: Provoke's, on the enemies that attack the caster, as strong as his own resistances), for a
//      player who holds none now (`fit.tank`: a damage dealer is read as holding no tank buff; inferred). A buff with another boost (armor, resistances) is no tank buff here.
//
// The loadout search's own pool (abilityPool) and cast-order places (orderPlace) are at the end of this file.
//
// The player's style is the one the engine reads from his weapon (drinkfill.mjs combatStyleOf), `kind` its raw style
// (stab|slash|smash|ranged|magic); his element is his weapon's damageType when he is a mage, else null. Pure functions.
 // the ability map of the set the rules setting picks

const abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_0__.gameMap)('abilityDetailMap');

const STYLE_STAT = /^(stab|slash|smash|melee|ranged|magic)(Accuracy|Damage|Experience)$/;
const ELEMENT_STAT = /^(fire|water|nature)(Amplify|Penetration)$/;
const MELEE = new Set(['stab', 'slash', 'smash', 'melee']);
const short = (h) => String(h).split('/').pop();
const group = (s) => (MELEE.has(s) ? 'melee' : s);

// { styles: ['melee'|'ranged'|'magic'], elements: ['fire'|'water'|'nature'] } the piece is bound to; empty = neutral.
function boundsOf(item) {
    const cs = item?.equipmentDetail?.combatStats || {}, styles = new Set(), elements = new Set();
    for (const [k, v] of Object.entries(cs)) {
        if (!(v > 0)) continue;
        let m = STYLE_STAT.exec(k);
        if (m) { styles.add(group(m[1])); continue; }
        m = ELEMENT_STAT.exec(k);
        if (m) elements.add(m[1]);
    }
    const style = cs.combatStyleHrids?.[0];
    if (style) styles.add(group(short(style)));
    const dmg = cs.damageType && short(cs.damageType);
    if (dmg && dmg !== 'physical') elements.add(dmg);
    return { styles: [...styles].sort(), elements: [...elements].sort() };
}

// The player's { style, element, kind, tank, role } from the setup. role: 'mage' | 'ranged' | 'melee' | 'tank', the class the loadout
// search's pool goes by; a tank is a melee player whose weapon carries a positive defensiveDamage (every Bulwark does).
// tank: the character holds a tank buff now (rule T), whatever its role.
function playerFit(setup, items) {
    const tank = (setup?.abilities || []).some((a) => a?.abilityHrid && isTankBuff(abilityDetailMap[a.abilityHrid]));
    const kind = (0,_drinkfill_mjs__WEBPACK_IMPORTED_MODULE_1__.weaponStyleOf)(setup, items), style = group(kind);
    let element = null;
    if (style === 'magic') {
        for (const slot of ['main_hand', 'two_hand']) {
            const e = setup.player?.equipment?.find((x) => x.itemLocationHrid === '/item_locations/' + slot);
            const d = e && items[e.itemHrid]?.equipmentDetail?.combatStats?.damageType;
            if (d && short(d) !== 'physical') { element = short(d); break; }
        }
    }
    const role = style === 'magic' ? 'mage' : style === 'ranged' ? 'ranged' : weaponStat(setup, items, 'defensiveDamage') > 0 ? 'tank' : 'melee';
    return { style, element, kind, tank, role };
}

// One stat of the held weapon (the main hand's, else the two hand's), 0 with none.
function weaponStat(setup, items, stat) {
    for (const slot of ['main_hand', 'two_hand']) {
        const e = setup.player?.equipment?.find((x) => x.itemLocationHrid === '/item_locations/' + slot);
        if (e) return items[e.itemHrid]?.equipmentDetail?.combatStats?.[stat] ?? 0;
    }
    return 0;
}

// Rule P: the negative stats of the player's own style (and, for a mage, of his element) the piece carries.
function penaltiesOf(cs, fit) {
    const own = (k) => { const m = /^(stab|slash|smash|melee|ranged|magic)(Accuracy|Damage)$/.exec(k); return m && group(m[1]) === fit.style; };
    const elem = (k) => { const m = ELEMENT_STAT.exec(k); return m && fit.style === 'magic' && m[1] === fit.element; };
    return Object.entries(cs).filter(([k, v]) => v < 0 && (own(k) || elem(k))).map(([k]) => k).sort();
}
// Rule F: a Defense-only piece with a magic penalty and nothing for a ranged player.
function defenseOnlyFor(item, fit) {
    if (fit.style !== 'ranged') return false;
    const req = item?.equipmentDetail?.levelRequirements || [], cs = item?.equipmentDetail?.combatStats || {};
    return req.length > 0 && req.every((r) => short(r.skillHrid) === 'defense') && cs.magicAccuracy < 0 && !Object.entries(cs).some(([k, v]) => v > 0 && /^ranged(Accuracy|Damage|Experience)$/.test(k));
}

// null when the piece fits (or is neutral); else why it is kept out: its bounds { styles, elements }, plus `penalty` (rule P:
// the stats) or `defenseOnly: true` (rule F) when that is what drops it.
function misfit(item, fit) {
    const b = boundsOf(item);
    const styleOK = !b.styles.length || b.styles.includes(fit.style);
    const elemOK = !b.elements.length || fit.element == null || b.elements.includes(fit.element);
    if (!styleOK || !elemOK) return b;
    const penalty = penaltiesOf(item?.equipmentDetail?.combatStats || {}, fit);
    if (penalty.length) return { ...b, penalty };
    if (defenseOnlyFor(item, fit)) return { ...b, defenseOnly: true };
    return null;
}

// ---- Abilities ----
const damageEffects = (det) => (det?.abilityEffects || []).filter((e) => short(e.effectType) === 'damage');
// Rule D on one ability: null, or { styles, elements } of the damage effects that do not fit.
function damageMisfit(det, fit) {
    const bad = damageEffects(det).filter((e) => {
        const kind = short(e.combatStyleHrid), dmg = short(e.damageType);
        if (group(kind) !== fit.style) return true;
        if (fit.style === 'magic' && fit.element != null && dmg !== fit.element) return true;
        return fit.style === 'melee' && MELEE.has(fit.kind) && fit.kind !== 'melee' && kind !== fit.kind;
    });
    if (!bad.length) return null;
    return { styles: [...new Set(bad.map((e) => short(e.combatStyleHrid)))].sort(), elements: [...new Set(bad.map((e) => short(e.damageType)).filter((d) => d && d !== 'physical'))].sort() };
}
// What a boost type helps: a damage kind ('physical', an element, 'auto' for auto attacks), or null for everyone.
function helps(typeHrid) {
    const t = short(typeHrid);
    if (t === 'physical_amplify') return 'physical';
    if (t === 'attack_speed') return 'auto';
    const m = /^(fire|water|nature)_amplify$/.exec(t);
    return m ? m[1] : null;
}
// The damage kinds the player deals (see the header, rule B). Cached per fit.
const dealsCache = new Map();
function dealsOf(fit) {
    const key = `${fit.style}|${fit.element}|${fit.kind}`;
    let d = dealsCache.get(key);
    if (!d) {
        d = new Set(fit.style === 'magic' ? [] : ['auto', 'physical']);
        if (fit.style === 'magic' && fit.element) d.add(fit.element);
        for (const det of Object.values(abilityDetailMap)) if (!damageMisfit(det, fit)) for (const e of damageEffects(det)) d.add(short(e.damageType));
        dealsCache.set(key, d);
    }
    return d;
}
// Rule B on one ability: null, or { buffs: [boost types] } when it is a self buff that helps nothing the player deals.
function buffMisfit(det, fit) {
    const effects = det?.abilityEffects || [];
    if (!effects.length || damageEffects(det).length || !effects.every((e) => e.targetType === 'self' && short(e.effectType) === 'buff')) return null;
    const boosts = effects.flatMap((e) => e.buffs || []);
    if (!boosts.length) return null;
    const deals = dealsOf(fit);
    if (!boosts.every((b) => { const h = helps(b.typeHrid); return h != null && !deals.has(h); })) return null;
    return { styles: [], elements: [], buffs: [...new Set(boosts.map((b) => short(b.typeHrid)))].sort() };
}

// Rule H on one ability: null, or { heal: true } when it heals, deals no damage and the player is not a mage.
function healMisfit(det, fit) {
    if (fit.style === 'magic' || damageEffects(det).length || !(det?.abilityEffects || []).some((e) => short(e.effectType) === 'heal')) return null;
    return { styles: [], elements: [], heal: true };
}
// Whether an ability is a tank buff (rule T): a self buff with no damage effect, every boost of which is threat, thorns, retaliation, evasion or expose.
const TANK_BOOST = /^(threat|retaliation|evasion|expose|[a-z]+_thorns)$/;
function tankBoosts(det) {
    const effects = det?.abilityEffects || [];
    if (!effects.length || damageEffects(det).length || !effects.every((e) => e.targetType === 'self' && short(e.effectType) === 'buff')) return null;
    const boosts = effects.flatMap((e) => e.buffs || []).map((b) => short(b.typeHrid));
    return boosts.length && boosts.every((b) => TANK_BOOST.test(b)) ? [...new Set(boosts)].sort() : null;
}
const isTankBuff = (det) => tankBoosts(det) != null;
// Rule T on one ability: null, or { tank: [boost types] } when it is a tank buff and the player holds none now.
function tankMisfit(det, fit) {
    const boosts = !fit.tank && tankBoosts(det);
    return boosts ? { styles: [], elements: [], tank: boosts } : null;
}

// null when the ability fits the player; else why it is kept out: { styles, elements } of its damage (rule D), or
// { styles: [], elements: [] } with `buffs` (rule B), `heal: true` (rule H) or `tank` (rule T). `ability` is an ability hrid or its detail.
function abilityMisfit(ability, fit) {
    const det = typeof ability === 'string' ? abilityDetailMap[ability] : ability;
    if (!det) return null;
    return damageMisfit(det, fit) || buffMisfit(det, fit) || healMisfit(det, fit) || tankMisfit(det, fit);
}

// ---- The ability loadout search: which abilities a class may use, and where each stands in the cast order ----
// One pool per character: every ability with a book that the class rules leave, learned or not. The rules read what an ability does from the
// game's data; only the fillers are a named list, since nothing in the data tells Poke from Scratch or Smack.
//
// What a non-damage ability or boost is for:
//   accuracy | physical | element | auto   raises the holder's own damage (accuracy, physical amplify, element amplify, attack speed)
//   return    thorns, retaliation: damage dealt back to an attacker
//   defence   armor, resistances, evasion, life steal, tenacity, healing received
//   threat    draws the enemies' attacks
//   heal | revive
//   any       every other boost (damage, critical, cast speed): helps every class
const BOOST_KIND = [
    [/^threat$/, 'threat'], [/^(retaliation|[a-z]+_thorns)$/, 'return'], [/^(armor|(water|nature|fire)_resistance|evasion|life_steal|tenacity|healing_amplify)$/, 'defence'],
    [/^accuracy$/, 'accuracy'], [/^physical_amplify$/, 'physical'], [/^(water|nature|fire)_amplify$/, 'element'], [/^attack_speed$/, 'auto'], [/^(damage|critical_rate|critical_damage|cast_speed)$/, 'any'],
];
const boostKind = (typeHrid) => BOOST_KIND.find(([re]) => re.test(short(typeHrid)))?.[1] ?? null;
const effectsOf = (det) => det?.abilityEffects || [];
const has = (det, type) => effectsOf(det).some((e) => short(e.effectType) === type);
// The kind of an ability with no damage effect; null for a damage ability and for one the list above does not know.
function abilityKind(ability) {
    const det = typeof ability === 'string' ? abilityDetailMap[ability] : ability;
    if (!det || has(det, 'damage')) return null;
    if (has(det, 'heal')) return 'heal';
    if (has(det, 'revive')) return 'revive';
    const kinds = new Set(effectsOf(det).flatMap((e) => e.buffs || []).map((b) => boostKind(b.typeHrid)));
    if (kinds.has('threat')) return 'threat'; // Provoke's second boost (it lowers its attackers' armor) does not make it another kind
    if (!kinds.size || kinds.has(null)) return null;
    return kinds.size === 1 ? [...kinds][0] : 'any'; // Speed Aura and Insanity mix attack speed with cast speed: they help every class
}
// A special that buffs the whole party.
const isAura = (det) => !!det?.isSpecialAbility && effectsOf(det).length > 0 && effectsOf(det).every((e) => e.targetType === 'allAllies' && short(e.effectType) === 'buff');

const DEALER = ['accuracy', 'physical', 'auto'];
const CLASS_KINDS = { mage: ['accuracy', 'element', 'heal'], ranged: DEALER, melee: DEALER, tank: [...DEALER, 'return', 'defence', 'threat'] };
// The specials a class leaves out: Revive and Invincible for all but a mage, Guardian Aura for the two damage dealers. In a dungeon a tank may bring Invincible.
const SPECIAL_OUT = {
    mage: () => false,
    ranged: (det) => ['revive', 'defence'].includes(abilityKind(det)),
    melee: (det) => ['revive', 'defence'].includes(abilityKind(det)),
    tank: (det, dungeon) => abilityKind(det) === 'revive' || (!dungeon && abilityKind(det) === 'defence' && !isAura(det)),
};
// A defence that raises armor and resistances and nothing else (Toughness): in a dungeon every class may bring it.
const isArmorBuff = (det) => { const boosts = effectsOf(det).flatMap((e) => e.buffs || []); return abilityKind(det) === 'defence' && boosts.every((b) => /^(armor|(water|nature|fire)_resistance)$/.test(short(b.typeHrid))); };
// In a loadout only when the slots cannot be filled otherwise.
const FILLERS = new Set(['/abilities/quick_shot', '/abilities/aqua_arrow', '/abilities/flame_arrow', '/abilities/poke']);

const itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_0__.gameMap)('itemDetailMap');
const bookOf = new Map(Object.values(itemDetailMap).filter((i) => i.abilityBookDetail).map((i) => [i.abilityBookDetail.abilityHrid, i.abilityBookDetail]));

// Whether most of a zone's monster types (the boss is one of them) take the element better than physical damage: that resistance below their armor.
const zoneWeakTo = (monsters, element) => !!monsters?.length && monsters.filter((m) => m[element] < m.armor).length * 2 > monsters.length;

// Why one ability is not in the character's pool, or null: 'noBook' | 'style' | 'class' | 'party' (alone, a buff that only draws attacks: Taunt; Provoke does more) |
// 'aura' (another member holds it) | 'auraNoUse' (it amplifies damage nobody in the party deals) | 'skill' (its book asks more than the character's level).
// fit: playerFit(setup). ctx: { dungeon: whether the place is one (its deaths last to the run's end, so its classes defend more); roles: every party member's role, this one included; auras: the abilities the others hold; levels: { intelligence, ... };
// known: the abilities the character has learned or holds (no book to read) }.
function poolMisfit(ability, fit, ctx = {}) {
    const det = typeof ability === 'string' ? abilityDetailMap[ability] : ability, roles = ctx.roles || [fit.role];
    const book = det && bookOf.get(det.hrid);
    if (!book) return 'noBook';
    if (damageMisfit(det, fit)) return 'style';
    const kind = abilityKind(det);
    if (det.isSpecialAbility) {
        if (SPECIAL_OUT[fit.role](det, !!ctx.dungeon)) return 'class';
        if (isAura(det)) {
            if (ctx.auras && [...ctx.auras].includes(det.hrid)) return 'aura';
            if (kind === 'element' && !roles.includes('mage')) return 'auraNoUse';
            if (kind === 'physical' && roles.every((r) => r === 'mage')) return 'auraNoUse';
        }
    } else if (!has(det, 'damage')) {
        if (!CLASS_KINDS[fit.role].includes(kind) && !(ctx.dungeon && isArmorBuff(det))) return 'class';
        if (kind === 'threat' && roles.length < 2 && effectsOf(det).flatMap((e) => e.buffs || []).every((b) => boostKind(b.typeHrid) === 'threat')) return 'party';
    }
    const known = ctx.known && [...ctx.known].includes(det.hrid);
    if (!known && ctx.levels && (book.levelRequirements || []).some((r) => (ctx.levels[short(r.skillHrid)] ?? 0) < r.level)) return 'skill';
    return null;
}

// The character's pool: { normals, fillers, specials, last, dropped: [{ ability, why }] }, each list in the game's order. ctx as poolMisfit's, plus
// `monsters` (engine.mjs zoneMonsters): an elemental arrow is one of the normals where most of the zone's types are weak to its element, else a filler.
// last: a mage's no-cooldown ability, in every loadout and always the last cast (it is not in `normals`); null for the others.
function abilityPool(fit, ctx = {}) {
    const out = { normals: [], fillers: [], specials: [], last: null, dropped: [] };
    for (const det of Object.values(abilityDetailMap).sort((a, b) => a.sortIndex - b.sortIndex)) {
        const why = poolMisfit(det, fit, ctx);
        if (why) { out.dropped.push({ ability: det.hrid, why }); continue; }
        if (det.isSpecialAbility) { out.specials.push(det.hrid); continue; }
        if (isNoCooldown(det)) { out.last = det.hrid; continue; }
        const element = damageEffects(det).map((e) => short(e.damageType)).find((d) => d !== 'physical');
        const filler = FILLERS.has(det.hrid) && !(element && zoneWeakTo(ctx.monsters, element));
        out[filler ? 'fillers' : 'normals'].push(det.hrid);
    }
    return out;
}
const isNoCooldown = (det) => has(det, 'damage') && !(det.cooldownDuration > 0);
const hitsSeveral = (det) => damageEffects(det).some((e) => e.targetType === 'allEnemies' || e.pierceChance > 0); // piercing goes on to the next enemy

// What an ability's trigger value is worked out from in the loadout search (triggers.mjs loadoutTriggers): 'enemies' (damage to several enemies: the zone's
// enemy health), 'hit' (single-target damage with a cooldown: its own mean hit), 'heal' (a heal of the holder or of the whole party: its own mean roll), or
// null (the game's own trigger: buffs, auras, threat, revive, a heal of the ally lowest in health, a no-cooldown ability).
function triggerBasis(hrid) {
    const det = abilityDetailMap[hrid];
    if (damageEffects(det).length) return isNoCooldown(det) ? null : hitsSeveral(det) ? 'enemies' : 'hit';
    return effectsOf(det).some((e) => short(e.effectType) === 'heal' && e.targetType !== 'lowestHpAlly') ? 'heal' : null;
}

// Whether an ability can be kept for an enemy's charge: it stuns or silences the enemy it is cast at, which ends the charge (combatSimulator.js
// interruptCharge), and it has a cooldown. One without a cooldown is ready at any moment, so there is nothing to keep.
const endsCharge = (hrid) => abilityDetailMap[hrid]?.cooldownDuration > 0 && effectsOf(abilityDetailMap[hrid]).some((e) => ['enemy', 'allEnemies'].includes(e.targetType) && (e.stunChance > 0 || e.silenceChance > 0));

// ctx of one party member from the party's setups. monsters: the zone's (engine.mjs zoneMonsters); dungeon: whether it is one; learned: the export's learned abilities, when there is one.
function poolContext(setups, name, items, { monsters = null, dungeon = false, learned = [] } = {}) {
    const me = setups.find((s) => s.name === name), held = (s) => (s.abilities || []).map((a) => a?.abilityHrid).filter(Boolean);
    const p = me.player || {};
    return {
        roles: setups.map((s) => playerFit(s, items).role),
        auras: new Set(setups.filter((s) => s !== me).flatMap(held).filter((h) => isAura(abilityDetailMap[h]))),
        levels: Object.fromEntries(Object.entries(p).filter(([k]) => k.endsWith('Level')).map(([k, v]) => [k.slice(0, -5), v])),
        known: new Set([...held(me), ...(learned || []).map((l) => l.abilityHrid)]),
        monsters, dungeon,
    };
}

// Where an ability stands in the cast order: { group, free, extra, heal, all, amplify }.
// group: 0 threat buffs (first of all); 1 damage raisers that buff the holder or the party, or that hit every enemy; 2 other abilities that hit every
//   enemy, or pierce to the next one; 3 single-target damage raisers; 4 other single-target debuffs; 5 plain single-target damage; 6 fillers;
//   7 the no-cooldown ability (last of all).
// free: a heal or a defence, tried right after group 1 first and in the other places by the orders stage (group is null).
// extra: it buffs, debuffs or damages over time, so inside its group it goes before plain damage. heal, all: a heal, and whether it heals the whole party.
// amplify: it amplifies an element, so in group 1 it goes before the damage ability of the element.
const ENEMY_RAISER = (b) => { const t = short(b.typeHrid), v = (b.flatBoost || 0) + (b.ratioBoost || 0); return t === 'damage_taken' ? v > 0 : /^(armor|(water|nature|fire)_resistance|evasion)$/.test(t) && v < 0; };
function orderPlace(hrid, { filler = false } = {}) {
    const det = abilityDetailMap[hrid], hits = damageEffects(det), kind = abilityKind(det);
    const place = (group, more) => ({ group, free: group == null, extra: false, heal: false, all: false, amplify: false, ...more });
    if (!hits.length) {
        if (kind === 'threat') return place(0);
        if (kind === 'heal') return place(null, { heal: true, all: effectsOf(det).some((e) => e.targetType === 'allAllies') });
        if (kind === 'defence') return place(null);
        return place(1, { extra: true, amplify: kind === 'element' });
    }
    if (isNoCooldown(det)) return place(7);
    if (filler) return place(6);
    const onEnemy = hits.flatMap((e) => e.buffs || []), raises = onEnemy.some(ENEMY_RAISER);
    const debuffs = onEnemy.length > 0 || hits.some((e) => e.stunChance > 0 || e.blindChance > 0 || e.silenceChance > 0);
    const extra = debuffs || hits.some((e) => e.damageOverTimeRatio > 0) || effectsOf(det).some((e) => short(e.effectType) === 'buff');
    const every = hits.some((e) => e.targetType === 'allEnemies');
    return place(every && raises ? 1 : hitsSeveral(det) ? 2 : raises ? 3 : debuffs ? 4 : 5, { extra });
}


/***/ }),

/***/ "./tools/whatif/triggers.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/triggers.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   AOE_SHARE: () => (/* binding */ AOE_SHARE),
/* harmony export */   EARLY_HEAL_PERCENT: () => (/* binding */ EARLY_HEAL_PERCENT),
/* harmony export */   GE: () => (/* binding */ GE),
/* harmony export */   HEAL_PERCENT: () => (/* binding */ HEAL_PERCENT),
/* harmony export */   HIT_SHARE: () => (/* binding */ HIT_SHARE),
/* harmony export */   LE: () => (/* binding */ LE),
/* harmony export */   QUANTITIES: () => (/* binding */ QUANTITIES),
/* harmony export */   chargingTriggers: () => (/* binding */ chargingTriggers),
/* harmony export */   conditionMap: () => (/* binding */ conditionMap),
/* harmony export */   effectiveTriggers: () => (/* binding */ effectiveTriggers),
/* harmony export */   grid: () => (/* binding */ grid),
/* harmony export */   installProbe: () => (/* binding */ installProbe),
/* harmony export */   isNumeric: () => (/* binding */ isNumeric),
/* harmony export */   joinTriggerDesc: () => (/* binding */ joinTriggerDesc),
/* harmony export */   loadoutTriggers: () => (/* binding */ loadoutTriggers),
/* harmony export */   localCands: () => (/* binding */ localCands),
/* harmony export */   meanEnemyHp: () => (/* binding */ meanEnemyHp),
/* harmony export */   mergeProbes: () => (/* binding */ mergeProbes),
/* harmony export */   ownersOf: () => (/* binding */ ownersOf),
/* harmony export */   qKey: () => (/* binding */ qKey),
/* harmony export */   summarize: () => (/* binding */ summarize),
/* harmony export */   termText: () => (/* binding */ termText),
/* harmony export */   triggerCands: () => (/* binding */ triggerCands),
/* harmony export */   triggerText: () => (/* binding */ triggerText),
/* harmony export */   zoneCharges: () => (/* binding */ zoneCharges)
/* harmony export */ });
/* harmony import */ var _src_combatsimulator_data_combatTriggerDependencyDetailMap_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/combatsimulator/data/combatTriggerDependencyDetailMap.json */ "./src/combatsimulator/data/combatTriggerDependencyDetailMap.json");
/* harmony import */ var _src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/whatif/trigger-words.mjs */ "./src/whatif/trigger-words.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./stylefit.mjs */ "./tools/whatif/stylefit.mjs");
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

// ---- The charge ----
// An enemy that charges up a strong attack can be stopped by a stun or a silence, so an ability that has one can be kept for that moment. Whether that beats
// casting it as before depends on the zone and tier: the searches measure it. zoneCharges: whether any monster of a zone (engine.mjs zoneMonsters)
// charges; with none, neither search has one candidate more.
const CHARGING_TERM = { dependencyHrid: P + 'dependencies/targeted_enemy', conditionHrid: P + 'conditions/charging_status', comparatorHrid: P + 'comparators/is_active', value: 0 };
const chargingTriggers = () => [{ ...CHARGING_TERM }]; // "the enemy is charging", alone
const zoneCharges = (monsters) => !!monsters?.some((m) => m.charges);
// The Triggers search's candidates for it: beside the ability's present trigger, and alone. A present trigger that always passes (the target has health) adds
// nothing to it, so that one is tried alone only.
function chargingCands(o, cur) {
    if (o.kind !== 'ability' || !(0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_3__.endsCharge)(o.hrid)) return [];
    const other = cur.filter((t) => t.conditionHrid !== CHARGING_TERM.conditionHrid), says = other.some((t) => !(t.dependencyHrid === CHARGING_TERM.dependencyHrid && t.conditionHrid === P + 'conditions/current_hp' && t.comparatorHrid === GE && t.value <= 1));
    return [
        ...(says && !cur.some((t) => t.conditionHrid === CHARGING_TERM.conditionHrid && t.comparatorHrid === CHARGING_TERM.comparatorHrid) ? [{ id: 'addcharging', change: { kind: 'add', term: (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf)(CHARGING_TERM) }, triggers: [...other, { ...CHARGING_TERM }] }] : []),
        { id: 'charging', change: { kind: 'list', terms: [(0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.termOf)(CHARGING_TERM)] }, triggers: chargingTriggers() },
    ];
}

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
// replace the generated candidates for that owner (3.5 item 5); opts.charging: whether the zone has a monster that charges (zoneCharges).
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
        if (opts.charging) for (const c of chargingCands(o, cur)) push(c.id, (0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.changeWords)(c.change), c.triggers);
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

// ---- The ability loadout search: one trigger value per ability type, worked out, not searched ----
// The game's triggers compare with a fixed number, so each value is worked out for the zone and tier the search runs.
const AOE_SHARE = 2 / 3;  // damage to several enemies: cast when the enemies' health adds up to this share of one enemy's
const HIT_SHARE = 1 / 2;  // single-target damage with a cooldown: cast when the target has this share of the ability's mean hit left
const HEAL_PERCENT = 50;  // a heal's first candidate: an ally at or below this % of health
const EARLY_HEAL_PERCENT = 75; // in a dungeon, one more for a heal of the whole party: sooner, since a death there lasts to the run's end
const TERM = (dep, cond, cmp, value) => ({ dependencyHrid: P + 'dependencies/' + dep, conditionHrid: P + 'conditions/' + cond, comparatorHrid: cmp, value: Math.max(1, Math.round(value)) });

// "One enemy" of a zone: the mean maximum health of a monster of its normal fights, each type by how many of it a fight brings (engine.mjs zoneMonsters).
function meanEnemyHp(monsters) {
    const n = monsters.reduce((a, m) => a + m.perFight, 0);
    return n > 0 ? monsters.reduce((a, m) => a + m.perFight * m.maxHp, 0) / n : 0;
}

// The triggers a loadout casts an ability with: [{ id, triggers }], two for a heal (three for a heal of the whole party in a dungeon) and, where a monster charges, for an ability that ends a charge (the search
// keeps the better one of each loadout), else one.
// inputs: { enemyHp: meanEnemyHp(...), measured: { <ability>: measureAbility's answer }, partySize, charging: zoneCharges(...), dungeon: whether the place is one }. An ability whose value cannot be worked out (it never
// landed a hit, or never healed, in its run) takes the game's own trigger, id 'game'.
function loadoutTriggers(hrid, inputs) {
    return [...usualTriggers(hrid, inputs), ...(inputs.charging && (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_3__.endsCharge)(hrid) ? [{ id: _src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_1__.CHARGING, triggers: chargingTriggers() }] : [])];
}
function usualTriggers(hrid, { enemyHp, measured = {}, partySize = 1, dungeon = false }) {
    const game = [{ id: 'game', triggers: structuredClone(abilityDetailMap[hrid].defaultCombatTriggers || []) }];
    const basis = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_3__.triggerBasis)(hrid), m = measured[hrid];
    if (basis === 'enemies') return enemyHp > 0 ? [{ id: 'enemies', triggers: [TERM('all_enemies', 'current_hp', GE, AOE_SHARE * enemyHp)] }] : game;
    if (basis === 'hit') return m?.hit.n > 0 ? [{ id: 'hit', triggers: [TERM('targeted_enemy', 'current_hp', GE, HIT_SHARE * m.hit.mean)] }] : game;
    if (basis === 'heal') {
        if (!(m?.heal.n > 0)) return game;
        const party = abilityDetailMap[hrid].abilityEffects.some((e) => e.targetType === 'allAllies');
        return [
            { id: 'low', triggers: [TERM('all_allies', 'lowest_hp_percentage', LE, HEAL_PERCENT)] },
            ...(dungeon && party ? [{ id: 'early', triggers: [TERM('all_allies', 'lowest_hp_percentage', LE, EARLY_HEAL_PERCENT)] }] : []),
            { id: 'missing', triggers: [party ? TERM('all_allies', 'missing_hp', GE, partySize * m.heal.mean) : TERM('self', 'missing_hp', GE, m.heal.mean)] },
        ];
    }
    return game;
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


/***/ }),

/***/ "./src/combatsimulator/data/dungeonShopItemDetailMap.json":
/*!****************************************************************!*\
  !*** ./src/combatsimulator/data/dungeonShopItemDetailMap.json ***!
  \****************************************************************/
/***/ ((module) => {

module.exports = /*#__PURE__*/JSON.parse('{"/shop_items/acrobats_ribbon":{"hrid":"/shop_items/acrobats_ribbon","category":"/shop_categories/dungeon","itemHrid":"/items/acrobats_ribbon","costs":[{"itemHrid":"/items/sinister_token","count":2000}],"sortIndex":44},"/shop_items/balance_rune":{"hrid":"/shop_items/balance_rune","category":"/shop_categories/dungeon","itemHrid":"/items/balance_rune","costs":[{"itemHrid":"/items/constellation_token","count":1000}],"sortIndex":64},"/shop_items/bishops_scroll":{"hrid":"/shop_items/bishops_scroll","category":"/shop_categories/dungeon","itemHrid":"/items/bishops_scroll","costs":[{"itemHrid":"/items/enchanted_token","count":2000}],"sortIndex":52},"/shop_items/chaotic_chain":{"hrid":"/shop_items/chaotic_chain","category":"/shop_categories/dungeon","itemHrid":"/items/chaotic_chain","costs":[{"itemHrid":"/items/sinister_token","count":3000}],"sortIndex":46},"/shop_items/chimerical_essence":{"hrid":"/shop_items/chimerical_essence","category":"/shop_categories/dungeon","itemHrid":"/items/chimerical_essence","costs":[{"itemHrid":"/items/chimerical_token","count":1}],"sortIndex":36},"/shop_items/chimerical_quiver":{"hrid":"/shop_items/chimerical_quiver","category":"/shop_categories/dungeon","itemHrid":"/items/chimerical_quiver","costs":[{"itemHrid":"/items/chimerical_token","count":35000}],"sortIndex":42},"/shop_items/constellation_essence":{"hrid":"/shop_items/constellation_essence","category":"/shop_categories/dungeon","itemHrid":"/items/constellation_essence","costs":[{"itemHrid":"/items/constellation_token","count":1}],"sortIndex":63},"/shop_items/corsair_crest":{"hrid":"/shop_items/corsair_crest","category":"/shop_categories/dungeon","itemHrid":"/items/corsair_crest","costs":[{"itemHrid":"/items/pirate_token","count":2000}],"sortIndex":58},"/shop_items/cursed_ball":{"hrid":"/shop_items/cursed_ball","category":"/shop_categories/dungeon","itemHrid":"/items/cursed_ball","costs":[{"itemHrid":"/items/sinister_token","count":3000}],"sortIndex":47},"/shop_items/damaged_anchor":{"hrid":"/shop_items/damaged_anchor","category":"/shop_categories/dungeon","itemHrid":"/items/damaged_anchor","costs":[{"itemHrid":"/items/pirate_token","count":2000}],"sortIndex":59},"/shop_items/dodocamel_plume":{"hrid":"/shop_items/dodocamel_plume","category":"/shop_categories/dungeon","itemHrid":"/items/dodocamel_plume","costs":[{"itemHrid":"/items/chimerical_token","count":3000}],"sortIndex":40},"/shop_items/dracos_eye":{"hrid":"/shop_items/dracos_eye","category":"/shop_categories/dungeon","itemHrid":"/items/dracos_eye","costs":[{"itemHrid":"/items/constellation_token","count":3000}],"sortIndex":69},"/shop_items/enchanted_cloak":{"hrid":"/shop_items/enchanted_cloak","category":"/shop_categories/dungeon","itemHrid":"/items/enchanted_cloak","costs":[{"itemHrid":"/items/enchanted_token","count":27000}],"sortIndex":55},"/shop_items/enchanted_essence":{"hrid":"/shop_items/enchanted_essence","category":"/shop_categories/dungeon","itemHrid":"/items/enchanted_essence","costs":[{"itemHrid":"/items/enchanted_token","count":1}],"sortIndex":49},"/shop_items/gemini_sigil":{"hrid":"/shop_items/gemini_sigil","category":"/shop_categories/dungeon","itemHrid":"/items/gemini_sigil","costs":[{"itemHrid":"/items/constellation_token","count":2000}],"sortIndex":66},"/shop_items/griffin_leather":{"hrid":"/shop_items/griffin_leather","category":"/shop_categories/dungeon","itemHrid":"/items/griffin_leather","costs":[{"itemHrid":"/items/chimerical_token","count":600}],"sortIndex":37},"/shop_items/griffin_talon":{"hrid":"/shop_items/griffin_talon","category":"/shop_categories/dungeon","itemHrid":"/items/griffin_talon","costs":[{"itemHrid":"/items/chimerical_token","count":3000}],"sortIndex":41},"/shop_items/infinity_rune":{"hrid":"/shop_items/infinity_rune","category":"/shop_categories/dungeon","itemHrid":"/items/infinity_rune","costs":[{"itemHrid":"/items/constellation_token","count":2000}],"sortIndex":65},"/shop_items/jackalope_antler":{"hrid":"/shop_items/jackalope_antler","category":"/shop_categories/dungeon","itemHrid":"/items/jackalope_antler","costs":[{"itemHrid":"/items/chimerical_token","count":1200}],"sortIndex":39},"/shop_items/knights_ingot":{"hrid":"/shop_items/knights_ingot","category":"/shop_categories/dungeon","itemHrid":"/items/knights_ingot","costs":[{"itemHrid":"/items/enchanted_token","count":2000}],"sortIndex":51},"/shop_items/kraken_fang":{"hrid":"/shop_items/kraken_fang","category":"/shop_categories/dungeon","itemHrid":"/items/kraken_fang","costs":[{"itemHrid":"/items/pirate_token","count":3000}],"sortIndex":62},"/shop_items/kraken_leather":{"hrid":"/shop_items/kraken_leather","category":"/shop_categories/dungeon","itemHrid":"/items/kraken_leather","costs":[{"itemHrid":"/items/pirate_token","count":2000}],"sortIndex":61},"/shop_items/maelstrom_plating":{"hrid":"/shop_items/maelstrom_plating","category":"/shop_categories/dungeon","itemHrid":"/items/maelstrom_plating","costs":[{"itemHrid":"/items/pirate_token","count":2000}],"sortIndex":60},"/shop_items/magicians_cloth":{"hrid":"/shop_items/magicians_cloth","category":"/shop_categories/dungeon","itemHrid":"/items/magicians_cloth","costs":[{"itemHrid":"/items/sinister_token","count":2000}],"sortIndex":45},"/shop_items/manticore_sting":{"hrid":"/shop_items/manticore_sting","category":"/shop_categories/dungeon","itemHrid":"/items/manticore_sting","costs":[{"itemHrid":"/items/chimerical_token","count":1000}],"sortIndex":38},"/shop_items/marksman_brooch":{"hrid":"/shop_items/marksman_brooch","category":"/shop_categories/dungeon","itemHrid":"/items/marksman_brooch","costs":[{"itemHrid":"/items/pirate_token","count":2000}],"sortIndex":57},"/shop_items/orions_light":{"hrid":"/shop_items/orions_light","category":"/shop_categories/dungeon","itemHrid":"/items/orions_light","costs":[{"itemHrid":"/items/constellation_token","count":2000}],"sortIndex":67},"/shop_items/orions_star":{"hrid":"/shop_items/orions_star","category":"/shop_categories/dungeon","itemHrid":"/items/orions_star","costs":[{"itemHrid":"/items/constellation_token","count":2000}],"sortIndex":68},"/shop_items/pirate_essence":{"hrid":"/shop_items/pirate_essence","category":"/shop_categories/dungeon","itemHrid":"/items/pirate_essence","costs":[{"itemHrid":"/items/pirate_token","count":1}],"sortIndex":56},"/shop_items/regal_jewel":{"hrid":"/shop_items/regal_jewel","category":"/shop_categories/dungeon","itemHrid":"/items/regal_jewel","costs":[{"itemHrid":"/items/enchanted_token","count":3000}],"sortIndex":53},"/shop_items/royal_cloth":{"hrid":"/shop_items/royal_cloth","category":"/shop_categories/dungeon","itemHrid":"/items/royal_cloth","costs":[{"itemHrid":"/items/enchanted_token","count":2000}],"sortIndex":50},"/shop_items/sinister_cape":{"hrid":"/shop_items/sinister_cape","category":"/shop_categories/dungeon","itemHrid":"/items/sinister_cape","costs":[{"itemHrid":"/items/sinister_token","count":27000}],"sortIndex":48},"/shop_items/sinister_essence":{"hrid":"/shop_items/sinister_essence","category":"/shop_categories/dungeon","itemHrid":"/items/sinister_essence","costs":[{"itemHrid":"/items/sinister_token","count":1}],"sortIndex":43},"/shop_items/sundering_jewel":{"hrid":"/shop_items/sundering_jewel","category":"/shop_categories/dungeon","itemHrid":"/items/sundering_jewel","costs":[{"itemHrid":"/items/enchanted_token","count":3000}],"sortIndex":54},"/shop_items/taurus_horn":{"hrid":"/shop_items/taurus_horn","category":"/shop_categories/dungeon","itemHrid":"/items/taurus_horn","costs":[{"itemHrid":"/items/constellation_token","count":3000}],"sortIndex":70}}');

/***/ })

}]);
//# sourceMappingURL=tools_whatif_engine-pure_mjs-tools_whatif_triggers_mjs.086f0e4a.js.map