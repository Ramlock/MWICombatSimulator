// "Rules: live / test server": the game data set and the patch rules, one setting. data/*.json hold the test server's maps
// (upstream fix-belt 8f50d73); data/live/*.json the live server's copy of the maps the patch changed (the fork's main at 18e92f2).
// Every module keeps importing data/*.json; useRules swaps those map objects' contents in place, and sets PATCH_RULES with them.
// A module that builds anything from a map when it loads must import this module, so the swap comes first. A module importing a map
// natively with { type: 'json' } (the what-if tools, outside the loader) gets its own instance, which this swap does not reach.
// The setting is read once, when this module loads: in Node from MWI_RULES (test or live; tools also take --rules test), on the
// page from localStorage (the page reloads when the switch changes); a web worker has neither and gets it in its start message
// (worker.js, extra.rules). Default live. Once a simulation is set up (CombatSimulator) the set is locked: a swap to the other set
// throws, so one process never mixes the two.
import { setPatchRules } from './patchRules.js';
import abilityDetailMap from './data/abilityDetailMap.json';
import actionDetailMap from './data/actionDetailMap.json';
import combatMonsterDetailMap from './data/combatMonsterDetailMap.json';
import combatStyleDetailMap from './data/combatStyleDetailMap.json';
import combatTriggerConditionDetailMap from './data/combatTriggerConditionDetailMap.json';
import damageTypeDetailMap from './data/damageTypeDetailMap.json';
import itemDetailMap from './data/itemDetailMap.json';
import personalBuffTypeDetailMap from './data/personalBuffTypeDetailMap.json';
import liveAbilityDetailMap from './data/live/abilityDetailMap.json';
import liveActionDetailMap from './data/live/actionDetailMap.json';
import liveCombatMonsterDetailMap from './data/live/combatMonsterDetailMap.json';
import liveCombatStyleDetailMap from './data/live/combatStyleDetailMap.json';
import liveCombatTriggerConditionDetailMap from './data/live/combatTriggerConditionDetailMap.json';
import liveDamageTypeDetailMap from './data/live/damageTypeDetailMap.json';
import liveItemDetailMap from './data/live/itemDetailMap.json';
import livePersonalBuffTypeDetailMap from './data/live/personalBuffTypeDetailMap.json';

export const RULES_STORAGE_KEY = 'rulesSet';
const PAIRS = [
    [abilityDetailMap, liveAbilityDetailMap],
    [actionDetailMap, liveActionDetailMap],
    [combatMonsterDetailMap, liveCombatMonsterDetailMap],
    [combatStyleDetailMap, liveCombatStyleDetailMap],
    [combatTriggerConditionDetailMap, liveCombatTriggerConditionDetailMap],
    [damageTypeDetailMap, liveDamageTypeDetailMap],
    [itemDetailMap, liveItemDetailMap],
    [personalBuffTypeDetailMap, livePersonalBuffTypeDetailMap],
];
const TEST_MAPS = PAIRS.map(([map]) => ({ ...map })); // the test set, kept before any swap
let current = 'test'; // what the map objects hold right now
let locked = false;

const normalize = (rules) => (rules === 'test' ? 'test' : 'live');

// Switches the data set and the patch rules: 'test' or 'live' (anything else = live).
export function useRules(rules) {
    const next = normalize(rules);
    if (next === current) { setPatchRules(next === 'test'); return; }
    if (locked) throw new Error(`rules set is locked at ${current} after a simulation was set up; cannot switch to ${next}`);
    PAIRS.forEach(([map, live], i) => {
        const from = next === 'test' ? TEST_MAPS[i] : live;
        for (const key of Object.keys(map)) delete map[key];
        Object.assign(map, from);
    });
    current = next;
    setPatchRules(next === 'test');
}

export const currentRules = () => current;

// Called when a simulation is set up: no swap to the other set after this.
export function lockRules() { locked = true; }

// The setting where this module loads.
function initialRules() {
    if (typeof process !== 'undefined' && process.env?.MWI_RULES) return process.env.MWI_RULES;
    if (typeof process !== 'undefined' && Array.isArray(process.argv)) {
        const i = process.argv.indexOf('--rules');
        if (i >= 0) return process.argv[i + 1];
    }
    try { if (typeof localStorage !== 'undefined') return localStorage.getItem(RULES_STORAGE_KEY); } catch (e) { /* no storage */ }
    return 'live';
}
useRules(initialRules());
