// The run key: the name a run is stored under (runs.jsonl, `key` + `#` + seed), one function for every reader. The search (core.mjs) and the
// places look (look.mjs) both key their runs here, so a look of a place's result finds the runs of that search's confirmation in its run store.
// Pure: no fs, no process (core.mjs imports it). Code doc: docs/codebase/whatif-runner.md, section "Places".
import { applyOps } from '../../src/whatif/applyOps.mjs';
import { RULES_VERSION } from '../../src/combatsimulator/rulesSetting.mjs';

// The options a run is made with, in the key's own order (comdrop, comexp, tier, zone, prices): a run process reads them as they are. MooPass is
// among them only when it is on, so every run stored without it keeps its key. So are the seals (src/whatif/seals.mjs) and cowbells (the page's setting: a loose Cowbell counts as Coin).
export const runOptions = ({ comdrop, comexp, moopass, seals, tier, zone, cowbells }, prices) => ({ comdrop, comexp, tier, zone, prices, ...(moopass ? { moopass: true } : {}), ...(seals ? { seals } : {}), ...(cowbells === true ? { cowbells: true } : {}) });

// The options inside the key: all but the prices and the cowbells, which change what a run is worth and not its fights. A stored run keeps its drops and what
// was used (engine-pure.mjs `loot`), and every reader puts today's money on it (priceCheckpoint), so one run serves every price list. Then the version
// of the combat rules and game data (a run from before a patch never matches one after it), the version of the simulation's own code (simversion.cjs: a run
// never matches one of another version; null, a synthetic run, whose figures come from its scenario, has none), and the rules set when it is test (a test-rules
// run never matches a live one, also while both sets are the same: the next test patch makes them differ).
export function keyOptionsOf({ prices, cowbells, ...fight }, rules, simVersion) {
    if (simVersion === undefined) throw new Error('run key: the version of the simulation is missing (simversion.cjs; null for a synthetic run)');
    return { ...fight, rulesVersion: RULES_VERSION, ...(simVersion === null ? {} : { simVersion }), ...(rules === 'test' ? { rules: 'test' } : {}) };
}

// The key of the party `setups` with `ops` applied, under `keyOptions`; `hash` is the sha1 hex of a text.
export const runKey = (hash, setups, ops, keyOptions) => hash(JSON.stringify({ s: applyOps(setups, ops), o: keyOptions })).slice(0, 16);
