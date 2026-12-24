// "Rules: live / test server": which set a process starts on. One reading for the engine (dataSet.js) and the what-if tools
// (tools/whatif/gameData.mjs), so both always agree. No game data here: the what-if tools load it without the loader hooks.
// Node: MWI_RULES (test or live), else --rules <set> on the command line; a --rules value is written to MWI_RULES, so the process's own
// child processes (the search's workers) start on the same set. The page: localStorage (the page reloads when the switch changes).
// A web worker has neither and gets it in its start message (worker.js, extra.rules). Default live.
export const RULES_STORAGE_KEY = 'rulesSet';

// The version of the combat rules and game data, part of every what-if run's key (tools/whatif/runkey.mjs), so a run made before a change is
// never reused after it. Give it the date of the change in the same commit as any change of a combat rule or of the game maps.
export const RULES_VERSION = '2026-12-23';

// 'test' or 'live' (anything else = live).
export const normalizeRules = (rules) => (rules === 'test' ? 'test' : 'live');

export function startRules() {
    const node = typeof process !== 'undefined' && process.env;
    if (node && process.env.MWI_RULES) return normalizeRules(process.env.MWI_RULES);
    if (node && Array.isArray(process.argv)) {
        const i = process.argv.indexOf('--rules');
        if (i >= 0) return (process.env.MWI_RULES = normalizeRules(process.argv[i + 1]));
    }
    try { if (typeof localStorage !== 'undefined') return normalizeRules(localStorage.getItem(RULES_STORAGE_KEY)); } catch (e) { /* no storage */ }
    return 'live';
}
