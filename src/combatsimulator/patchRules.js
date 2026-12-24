// The combat rules a test-server patch changes, one flag each, while the live server does not have them yet. Empty now: the live server took
// over the last patch's rules (Talismans, Dragon Planet and Constellation Temple, 2026-12-23), so both sets of "Rules: live / test server"
// are the same (dataSet.js rulesDiffer) and the engine holds each of those rules with no flag. The rules before that patch: the tag
// rules-before-2026-12-23.
//
// For the next test patch: add one flag per rule here, false (the live server's rule, the code as it is), read it at the one place the rule
// is applied, `PATCH_RULES.<FLAG> ? <test> : <live>`, and nowhere else; the setting sets them all (dataSet.js useRules, with the data set).
// A rule that comes only with new game data needs no flag: the data set decides whether it exists. The changed game maps: dataSet.js
// MAP_PAIRS. When the live server takes the patch over: fix each flag to its test value where it is read, drop the old branch and the flag,
// drop the live copies of the maps, and give RULES_VERSION (rulesSetting.mjs) the patch's date.
export const PATCH_RULES = {};

// Every flag at once: true = the test server's rules, false = the live server's. Called by dataSet.js useRules (with the data set).
export function setPatchRules(testServer) {
    for (const key of Object.keys(PATCH_RULES)) PATCH_RULES[key] = !!testServer;
}

// Rules no source settles, as settings marked unverified on the page, under both sets: each value is upstream's reading (its code at
// fix-belt 8f50d73), except INTERRUPTED_CHARGE_SPENDS_COOLDOWN, whose value is the reading of the patch notes.
export const UNVERIFIED_RULES = {
    // Cast speed shortens a charge (Dragonbreath's 5 s) like any cast: upstream has no special case (combatSimulator.js cast start).
    CHARGE_USES_CAST_SPEED: true,
    // On (the default, the patch notes' reading, "very likely"): a stun or silence during a charge spends the ability's cooldown, counted
    // from the charge's start. Off: upstream's reading: its cooldown starts when the cast ends (tryUseAbility), and an interrupted charge
    // never gets there, so it is ready again.
    INTERRUPTED_CHARGE_SPENDS_COOLDOWN: true,
    // Labyrinth monsters take the 2026-12-23 first-cast window too (upstream: one window for every monster; the final patch notes agree:
    // before the patch the Labyrinth had a fixed 50 %); off: they keep the older 50-100 %.
    LABYRINTH_NEW_FIRST_CAST_WINDOW: true,
};

// The unverified rules the page lists with no toggle: only upstream's reading is modeled (no second reading in any source).
// Keys of locales/<lng>/common.json rulesSwitch.notes.
export const UNVERIFIED_NOTES = ['dragonbreathHit', 'thornsCritSource', 'smiteCurve', 'smiteGrades'];
