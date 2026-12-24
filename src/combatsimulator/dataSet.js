// "Rules: live / test server": the game data set and the patch rules, one setting. data/*.json hold the test server's maps
// (upstream fix-belt 00be8b7, merged 2026-12-23); data/live/*.json the live server's copy of the maps the patch changed (the fork's main at
// 18e92f2; talismanModifierDetailMap at eaacebf; openableLootDropMap at 6d54549).
// Every module keeps importing data/*.json; useRules swaps those map objects' contents in place, and sets PATCH_RULES with them.
// A module that builds anything from a map when it loads must import this module, so the swap comes first, and rebuild it on a later
// swap through onRulesSwap (a web worker swaps when its start message comes, after its modules loaded). A module importing a map
// natively with { type: 'json' } gets its own instance, which this swap does not reach.
// The setting is read once, when this module loads (rulesSetting.mjs: MWI_RULES or --rules in Node, localStorage on the page; a web
// worker gets it in its start message, worker.js extra.rules). Default live. The what-if tools read their own maps through
// tools/whatif/gameData.mjs, from the same setting and the same files. Once a simulation is set up (CombatSimulator) the set is locked: a swap to the other set
// throws, so one process never mixes the two.
import { setPatchRules } from './patchRules.js';
import { RULES_STORAGE_KEY, normalizeRules, startRules } from './rulesSetting.mjs';
import abilityDetailMap from './data/abilityDetailMap.json';
import actionDetailMap from './data/actionDetailMap.json';
import combatMonsterDetailMap from './data/combatMonsterDetailMap.json';
import combatStyleDetailMap from './data/combatStyleDetailMap.json';
import combatTriggerConditionDetailMap from './data/combatTriggerConditionDetailMap.json';
import damageTypeDetailMap from './data/damageTypeDetailMap.json';
import itemDetailMap from './data/itemDetailMap.json';
import openableLootDropMap from './data/openableLootDropMap.json';
import personalBuffTypeDetailMap from './data/personalBuffTypeDetailMap.json';
import talismanModifierDetailMap from './data/talismanModifierDetailMap.json';
import liveAbilityDetailMap from './data/live/abilityDetailMap.json';
import liveActionDetailMap from './data/live/actionDetailMap.json';
import liveCombatMonsterDetailMap from './data/live/combatMonsterDetailMap.json';
import liveCombatStyleDetailMap from './data/live/combatStyleDetailMap.json';
import liveCombatTriggerConditionDetailMap from './data/live/combatTriggerConditionDetailMap.json';
import liveDamageTypeDetailMap from './data/live/damageTypeDetailMap.json';
import liveItemDetailMap from './data/live/itemDetailMap.json';
import liveOpenableLootDropMap from './data/live/openableLootDropMap.json';
import livePersonalBuffTypeDetailMap from './data/live/personalBuffTypeDetailMap.json';
import liveTalismanModifierDetailMap from './data/live/talismanModifierDetailMap.json';

export { RULES_STORAGE_KEY };
const PAIRS = [
    [abilityDetailMap, liveAbilityDetailMap],
    [actionDetailMap, liveActionDetailMap],
    [combatMonsterDetailMap, liveCombatMonsterDetailMap],
    [combatStyleDetailMap, liveCombatStyleDetailMap],
    [combatTriggerConditionDetailMap, liveCombatTriggerConditionDetailMap],
    [damageTypeDetailMap, liveDamageTypeDetailMap],
    [itemDetailMap, liveItemDetailMap],
    [openableLootDropMap, liveOpenableLootDropMap],
    [personalBuffTypeDetailMap, livePersonalBuffTypeDetailMap],
    [talismanModifierDetailMap, liveTalismanModifierDetailMap],
];
const TEST_MAPS = PAIRS.map(([map]) => ({ ...map })); // the test set, kept before any swap
let current = 'test'; // what the map objects hold right now
let locked = false;
const swapHooks = [];

// fn runs after every swap of the map contents (a module's tables built from a map are rebuilt there).
export function onRulesSwap(fn) { swapHooks.push(fn); }

// Switches the data set and the patch rules: 'test' or 'live' (anything else = live).
export function useRules(rules) {
    const next = normalizeRules(rules);
    if (next === current) { setPatchRules(next === 'test'); return; }
    if (locked) throw new Error(`rules set is locked at ${current} after a simulation was set up; cannot switch to ${next}`);
    PAIRS.forEach(([map, live], i) => {
        const from = next === 'test' ? TEST_MAPS[i] : live;
        for (const key of Object.keys(map)) delete map[key];
        Object.assign(map, from);
    });
    current = next;
    setPatchRules(next === 'test');
    for (const fn of swapHooks) fn();
}

export const currentRules = () => current;

// Called when a simulation is set up: no swap to the other set after this.
export function lockRules() { locked = true; }

useRules(startRules());
