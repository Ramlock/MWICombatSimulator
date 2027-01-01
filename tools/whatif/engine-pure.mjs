// One seeded engine run of the party, with metrics read at several sim-hour checkpoints of the same run.
// The run is the one tools/calibration/run.mjs makes (same DTOs, buffs, seeding and prices); a checkpoint at
// h hours holds exactly the state a run of --hours h ends in, since simulate() stops at the first event at or
// past its limit and so does the checkpoint.
// The pure part: static imports only, no node: module, no file read, no import.meta, no computed import(), so a bundler (webpack, for a
// Web Worker) and Node load it alike. The prices come in as data (opts.priceTable, built by buildPrices from the market table). In Node
// the loader hooks (tools/calibration/hooks.mjs) must be registered before this file is imported; engine.mjs is the Node side (hooks,
// root, the prices file) and wraps runParty, measureNeed and measureAbility.
import { buildDto, calcCombatLevel } from '../calibration/setupDto-pure.mjs';
import CombatSimulator from '../../src/combatsimulator/combatSimulator.js';
import CombatStartEvent from '../../src/combatsimulator/events/combatStartEvent.js';
import Player from '../../src/combatsimulator/player.js';
import SimResult from '../../src/combatsimulator/simResult.js';
import Zone from '../../src/combatsimulator/zone.js';
import Monster from '../../src/combatsimulator/monster.js';
import { applyTalismans, buildExtraBuffs } from '../../src/simSetup.js';
import { sealHrids } from '../../src/whatif/seals.mjs';
import { importedTalismans } from '../../src/combatsimulator/talismans.js';
import { expectedDrops } from '../../src/combatsimulator/lootPricing.js'; // expected ("No RNG") drops, as the page
import { addDerivedPrices } from '../../src/unitPrice.mjs';
import { priceDrops } from '../../src/typedDropPrices.mjs'; // typed prices for drops with no market price, as the page
import itemDetailMap from '../../src/combatsimulator/data/itemDetailMap.json';
import combatMonsterDetailMap from '../../src/combatsimulator/data/combatMonsterDetailMap.json';
import openableLootDropMap from '../../src/combatsimulator/data/openableLootDropMap.json';
import actionDetailMap from '../../src/combatsimulator/data/actionDetailMap.json';
import dungeonShop from '../../src/combatsimulator/data/dungeonShopItemDetailMap.json';
import { dungeonOf, runRewards, tokenTrade, isToken } from '../../src/whatif/dungeon.mjs'; // what a dungeon run is worth
import { MARKET_TAX, dropValueOf } from './prices.mjs';

export const ONE_HOUR = 3600 * 1e9;
export { MARKET_TAX };

// Seeded Math.random, as tools/calibration/run.mjs:37-51.
export function seedRandom(seed) {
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
export function installStreams(sim, zone, seed) {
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
export function buildPrices(market, { cowbells = false } = {}) {
    const prices = {};
    for (const item of Object.values(itemDetailMap)) {
        if (item.hrid in market) {
            prices[item.hrid] = { ask: -1, bid: -1, vendor: item.sellPrice };
            if (market[item.hrid]['0']) { prices[item.hrid].ask = market[item.hrid]['0'].a; prices[item.hrid].bid = market[item.hrid]['0'].b; }
        }
    }
    addDerivedPrices(prices, openableLootDropMap, { cowbells }); // Coin, Cowbells and the treasure chests, as the page
    return prices;
}

// Value of one dropped unit, { pre, post } market tax (prices.mjs dropValueOf). Exported for the recorded side of tools/calibration/profit.mjs, so a
// recorded drop is priced by this same code.
export function dropValue(prices, hrid) {
    return dropValueOf(prices, hrid, openableLootDropMap);
}

// Cost of one used food or drink: its ask, 500 when it has none, as the panel.
export function consumableCost(prices, hrid) {
    return prices[hrid]?.ask > 0 ? prices[hrid].ask : 500;
}

// The items on the rare drop tables of these monsters (the drops whose luck dominates a short stretch's loot).
export function rareTableItems(monsterHrids) {
    const out = new Set();
    for (const m of monsterHrids) for (const d of combatMonsterDetailMap[m]?.rareDropTable || []) out.add(d.itemHrid);
    return out;
}

// One completed run of a dungeon for one player, at these prices (the rules: src/whatif/dungeon.mjs). typed: as metrics(). Returns { drops, keys: Map
// itemHrid -> count, keysCost, typed (the typed prices with each token's shop trade in them; a typed token price wins), isToken, perRun (what the
// result shows of it, after tax) }.
const runCache = new WeakMap(); // prices -> { <dungeon#tier>: the valued run } (typed prices make their own: not kept)
export function dungeonRun(hrid, tier, prices, typed = {}) {
    const keep = !Object.keys(typed).length, kept = runCache.get(prices) ?? {}, id = hrid + '#' + tier;
    if (keep && kept[id]) return kept[id];
    const dungeon = dungeonOf(actionDetailMap[hrid]), pre = (h) => dropValue(prices, h).pre, sold = (v) => v * (1 - MARKET_TAX);
    const trades = {}, withTokens = { ...typed };
    for (const h of new Set((dungeon.info.rewardDropTable ?? []).flatMap((r) => (openableLootDropMap[r.itemHrid] ?? []).map((c) => c.itemHrid)))) {
        if (!isToken(itemDetailMap, h)) continue;
        trades[h] = tokenTrade(h, dungeonShop, pre);
        if (trades[h] && !(h in typed)) withTokens[h] = trades[h].price;
    }
    const valueOf = (h) => (h in withTokens && !(h in prices) ? sold(withTokens[h]) : dropValue(prices, h).post || null);
    const keyCost = (h) => (prices[h]?.ask > 0 ? prices[h].ask : null);
    const { drops, keys, shut } = runRewards(dungeon, tier, { items: itemDetailMap, openables: openableLootDropMap, valueOf, keyCost });
    const tokens = [...drops].filter(([h]) => isToken(itemDetailMap, h)), worth = (list) => list.reduce((a, [h, n]) => a + n * (valueOf(h) ?? 0), 0);
    const keysCost = [...keys].reduce((a, [h, n]) => a + n * (keyCost(h) ?? 0), 0), reward = worth([...drops]), tokenValue = worth(tokens);
    const run = {
        drops, keys, keysCost, typed: withTokens, isToken: (h) => isToken(itemDetailMap, h),
        perRun: {
            net: reward - keysCost, reward, tokenValue, keysCost, keys: Object.fromEntries(keys), shut,
            tokens: Object.fromEntries(tokens.map(([h, n]) => [h, { count: n, trade: trades[h] ?? null }])),
            tokensUnpriced: tokens.filter(([h]) => valueOf(h) === null).map(([h]) => h),
            unknown: [...drops.keys()].filter((h) => valueOf(h) === null && (itemDetailMap[h].isTradable || isToken(itemDetailMap, h))), // could be worth Coin, and nobody knows how much; an item the game does not let anyone sell (a cape) is worth 0 for sure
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
export function metrics(snap, names, prices, typed = {}) {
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
        const ph = 'player' + (i + 1), drops = d ? new Map() : expectedDrops(snap, ph);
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
export function priceCheckpoint(cp, prices, typed = {}) {
    if (!cp.loot) throw new Error('a run without its drops cannot be priced (stored before runs kept them)');
    const { simHours, loot } = cp, perDay = (v) => v / simHours * 24, rare = new Set(loot.rare);
    const run = loot.dungeon ? dungeonRun(loot.dungeon.hrid, loot.dungeon.tier, prices, typed) : null, runs = run ? cp.dungeon.completedPerHour * simHours : 0; // the runs the whole time is worth
    const keys = run ? run.keysCost * runs : 0, runDrops = run ? [...run.drops].map(([h, n]) => [h, n * runs]) : null;
    const players = {};
    const party = { incomePerDay: 0, consumablesPerDay: 0, profitPerDay: 0, profitAfterTaxPerDay: 0, profitWithoutUnpricedPerDay: 0, rareAfterTaxPerDay: 0, expPerHour: 0, deathsPerHour: 0, ...(run ? { keysPerDay: 0, tokenValuePerDay: 0 } : {}) };
    for (const [name, { drops, used }] of Object.entries(loot.players)) {
        let pre = 0, post = 0, cons = 0, typedPre = 0, rarePost = 0, tokenPost = 0;
        const priced = priceDrops(runDrops ?? Object.entries(drops), prices, run ? run.typed : typed, (hrid) => dropValue(prices, hrid).pre);
        for (const r of priced.rows) {
            if (run?.isToken(r.itemHrid)) tokenPost += r.price * (1 - MARKET_TAX) * r.amount;
            if (r.unpriced) { typedPre += r.price * r.amount; pre += r.price * r.amount; post += r.price * (1 - MARKET_TAX) * r.amount; continue; }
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
export function buildDtos(setups, { legacyImport = false } = {}) {
    const dtos = setups.map((s, i) => buildDto(s, i + 1, { legacyImport }));
    // The setup's talismans, in this fork's shape or upstream's (src/combatsimulator/talismans.js importedTalismans); absent when it has none.
    dtos.forEach((d, i) => { const t = importedTalismans(setups[i]); if (t) d.talismans = structuredClone(t); });
    let maxCL = 1;
    for (const d of dtos) { d.combatLevel = calcCombatLevel(d.staminaLevel, d.intelligenceLevel, d.defenseLevel, d.attackLevel, d.meleeLevel, d.rangedLevel, d.magicLevel); maxCL = Math.max(maxCL, d.combatLevel); }
    for (const d of dtos) d.debuffOnLevelGap = maxCL / d.combatLevel > 1.2 ? -Math.min(0.9, 3 * (maxCL / d.combatLevel - 1.2)) : 0;
    return dtos;
}

// The XP by skill one base XP gives a player of this setup, by the engine's own rule (simResult.js addExperienceGain): where the weapon and the charm send it, with the
// gear's bonus per skill. What every skill shares (the XP buffs, the party's level gap) is left out: only the proportions count. The fight is the same whichever charm is worn,
// so the XP per hour under one charm gives the XP per hour under any other.
export function xpPerBase(setup) {
    const dto = buildDtos([setup])[0], player = applyTalismans(Player.createFromDTO(structuredClone(dto)), dto.talismans), seen = { experienceGained: {} };
    player.updateCombatDetails();
    SimResult.prototype.addExperienceGain.call(seen, player, 1);
    return Object.fromEntries(Object.entries(seen.experienceGained[player.hrid]).filter(([, x]) => x > 0));
}

// The sum of the XP bonuses (wisdom) a player fights with: the gear's, the house's, the guild's, the achievements', the community's, the seals' and the drinks', by the
// engine's own rule (simResult.js addExperienceGain: 1 + combatExperience). The drinks count as always on, as they are in a fight that never runs out of them.
// opts: runParty's (comdrop, comexp, moopass, seals, tier, zone).
export function wisdomOf(setup, opts = {}) {
    const dto = buildDtos([setup])[0], zone = opts.zone ? new Zone(opts.zone, opts.tier ?? 0) : null, player = fighterOf(dto, setup.name, zone, extraBuffsFor(opts), opts);
    player.generatePermanentBuffs();
    for (const d of player.drinks) for (const b of d?.buffs ?? []) player.addPermanentBuff(b);
    player.clearBuffs(); // the start of a fight: the permanent buffs come into force
    return player.combatDetails.combatStats.combatExperience;
}

// A player as a run starts with them: the zone's buffs, the party's, and their own seals, built as the page's own simulation builds them.
function fighterOf(dto, name, zone, extraBuffs, opts) {
    const pl = Player.createFromDTO(structuredClone(dto));
    pl.zoneBuffs = zone?.buffs || [];
    pl.extraBuffs = [...extraBuffs, ...buildExtraBuffs({ personalBuffs: sealHrids(opts.seals, name) })];
    applyTalismans(pl, dto.talismans); // the same step as src/simSetup.js createSimPlayer; absent = no change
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
export async function runParty(opts) {
    const { setups, seed, checkpoints, tier = 4, zone: zoneHrid = '/actions/combat/infernal_abyss' } = opts;
    const names = opts.names || setups.map((s) => s.name);
    const prices = opts.priceTable;
    if (!prices) throw new Error('runParty: opts.priceTable is required (buildPrices of the market table)');
    const typed = opts.dropPrices || {};
    seedRandom(seed);
    const dtos = buildDtos(setups, opts);
    const zone = new Zone(zoneHrid, tier);
    const extraBuffs = extraBuffsFor(opts);
    const players = dtos.map((d, i) => fighterOf(d, setups[i].name, zone, extraBuffs, opts));
    const sim = new CombatSimulator(players, zone, null, {});
    if (opts.streams) installStreams(sim, zone, seed);
    const dungeonRuns = watchRuns(sim, zone);
    if (opts.onPlayers) opts.onPlayers(players, names, sim); // an observer (the trigger counter, triggers.mjs); it must not change the run
    const t0 = Date.now();
    // simulate()'s loop (src/combatsimulator/combatSimulator.js:173-203) without the progress events.
    sim.reset();
    sim.eventQueue.addEvent(new CombatStartEvent(0));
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
export async function measureNeed(opts) {
    const { seeds, hours = 20 } = opts;
    const names = opts.names || opts.setups.map((s) => s.name);
    const isFood = (k) => itemDetailMap[k]?.categoryHrid === '/item_categories/food';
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
export function zoneMonsters(zoneHrid, tier = 0) {
    const { normal, bosses } = fightsOf(new Zone(zoneHrid, tier)), rows = new Map();
    const add = (spawn, boss, perFight) => {
        const old = rows.get(spawn.combatMonsterHrid);
        if (old) { old.perFight += perFight; return; }
        const m = new Monster(spawn.combatMonsterHrid, (spawn.difficultyTier ?? 0) + tier);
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
export function landedHits(attacks, ability) {
    let n = 0, sum = 0;
    for (const by of Object.values(attacks || {})) for (const [damage, count] of Object.entries(by[ability] || {})) if (damage !== 'miss') { n += count; sum += Number(damage) * count; }
    return { mean: n ? sum / n : 0, n };
}

// Counts the heal rolls of one player's ability in a run, each before the cut at the target's maximum health, one per unit healed. It only observes: it
// changes no decision and draws no random number. Returns { n, sum }, filled as the run goes.
export function installHealCounter(sim, playerHrid, ability) {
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
export async function measureAbility(opts) {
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
