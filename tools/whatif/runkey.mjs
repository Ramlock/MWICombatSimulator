// The run key: the name a run is stored under (runs.jsonl, `key` + `#` + seed), one function for every reader. The search (core.mjs) and the
// places look (look.mjs) both key their runs here, so a look of a place's result finds the runs of that search's confirmation in its run store.
// Pure: no fs, no process (core.mjs imports it). Code doc: docs/codebase/whatif-runner.md, section "Places".
import { applyOps } from '../../src/whatif/applyOps.mjs';
import { RULES_VERSION } from '../../src/combatsimulator/rulesSetting.mjs';

// The options a run is made with, in the key's own order (comdrop, comexp, tier, zone, prices): a run process reads them as they are.
// cowbells (the page's setting: a loose Cowbell counts as Coin) is in them only when it is on: a stored run keeps its profit and not its drops, so a run
// with it on must never match one with it off, and a run with it off keeps the key it had before the setting.
export const runOptions = ({ comdrop, comexp, tier, zone, cowbells }, prices) => ({ comdrop, comexp, tier, zone, prices, ...(cowbells === true ? { cowbells: true } : {}) });

// The options inside the key: the prices file relative to the checkout (so runs cached in one worktree match in another), the version
// of the combat rules and game data (a run from before a patch never matches one after it), and the rules set when it is test (a test-rules run
// never matches a live one, also while both sets are the same: the next test patch makes them differ).
export const keyOptionsOf = (options, pricesKey, rules) => ({ ...options, prices: pricesKey, rulesVersion: RULES_VERSION, ...(rules === 'test' ? { rules: 'test' } : {}) });

// The key of the party `setups` with `ops` applied, under `keyOptions`; `hash` is the sha1 hex of a text.
export const runKey = (hash, setups, ops, keyOptions) => hash(JSON.stringify({ s: applyOps(setups, ops), o: keyOptions })).slice(0, 16);
