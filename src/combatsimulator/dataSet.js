// "Rules: live / test server": the game data set and the patch rules, one setting. Both sets are the same now (rulesDiffer() is false): the live
// server took over the last test patch on 2026-12-23, so MAP_PAIRS and PATCH_RULES are empty. data/*.json hold the one set of maps (upstream
// fix-belt 00be8b7). The rules and maps before that patch: the tag rules-before-2026-12-23.
// For the next test patch: data/*.json take the test server's maps; the live server's copy of each map the patch changes goes to
// data/live/<same name>.json and the two are listed in MAP_PAIRS; the rules get their flags in patchRules.js.
// Every module keeps importing data/*.json; useRules swaps those map objects' contents in place, and sets PATCH_RULES with them.
// A module that builds anything from a map when it loads must import this module, so the swap comes first, and rebuild it on a later
// swap through onRulesSwap (a web worker swaps when its start message comes, after its modules loaded). A module importing a map
// natively with { type: 'json' } gets its own instance, which this swap does not reach.
// The setting is read once, when this module loads (rulesSetting.mjs: MWI_RULES or --rules in Node, localStorage on the page; a web
// worker gets it in its start message, worker.js extra.rules). Default live. The what-if tools read their own maps through
// tools/whatif/gameData.mjs, from the same setting and the same files. Once a simulation is set up (CombatSimulator) the set is locked: a swap to the other set
// throws, so one process never mixes the two.
import { PATCH_RULES, setPatchRules } from './patchRules.js';
import { RULES_STORAGE_KEY, normalizeRules, startRules } from './rulesSetting.mjs';

export { RULES_STORAGE_KEY };
// [the map every module imports (data/<name>.json, the test server's), the live server's copy (data/live/<name>.json)] per map that differs.
export const MAP_PAIRS = [];
const testMaps = new Map(); // a pair's map object -> its test contents, kept when the live contents go in
let current = 'test'; // what the map objects hold right now
let locked = false;
const swapHooks = [];

// Whether the two sets differ at all; when not, both choices of the setting give the same results (the page says so).
export const rulesDiffer = () => MAP_PAIRS.length > 0 || Object.keys(PATCH_RULES).length > 0;

// fn runs after every swap of the map contents (a module's tables built from a map are rebuilt there).
export function onRulesSwap(fn) { swapHooks.push(fn); }

// Switches the data set and the patch rules: 'test' or 'live' (anything else = live).
export function useRules(rules) {
    const next = normalizeRules(rules);
    if (next === current) { setPatchRules(next === 'test'); return; }
    if (locked) throw new Error(`rules set is locked at ${current} after a simulation was set up; cannot switch to ${next}`);
    for (const [map, live] of MAP_PAIRS) {
        if (next === 'live') testMaps.set(map, { ...map });
        const from = next === 'test' ? testMaps.get(map) : live;
        for (const key of Object.keys(map)) delete map[key];
        Object.assign(map, from);
    }
    current = next;
    setPatchRules(next === 'test');
    for (const fn of swapHooks) fn();
}

export const currentRules = () => current;

// Called when a simulation is set up: no swap to the other set after this.
export function lockRules() { locked = true; }

useRules(startRules());
