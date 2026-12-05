// The combat rules the game's Dragon Planet patch changed (test server, December 2026), one flag each.
// false = the live server's rule (the fork's code before the merge of upstream's patch work); true = the test server's rule,
// as upstream (shykai/MWICombatSimulatorTest, branch fix-belt) built it. Every engine path that differs between the two reads its
// flag here and nothing else. The one setting "Rules: live / test server" sets them all (dataSet.js useRules, with the game data
// set); a rule the live server takes over later is fixed to true where it is read, and the switch stays for the next test patch.
// Rules that only come with new game data (Dragonbreath, the coffee, Charging Status, Provoke's Expose, Shield Bash on Overall
// Resistance and its per-damage buffs) need no flag: the data set decides whether they exist.
export const PATCH_RULES = {
    // Monster stamina level per difficulty tier: x(1 + 0.5 t) on the test server, x(1 + 0.25 t) live (monster.js).
    TIER_STAMINA: false,
    // Monster experience per difficulty tier: x(1 + 0.375 t + 0.125 t^2) on the test server, x(1 + 0.5 t) live (monster.js).
    TIER_EXPERIENCE: false,
    // Drop rate per difficulty tier: x(1 + 0.2 t) on the test server (test client getScaledDropRate), x(1 + 0.1 t) live (lootPricing.js).
    TIER_DROP_RATE: false,
    // An ability's first cast in a fight: special abilities start 10-40 % into their cooldown and the others 30-70 % on the
    // test server; every ability 50-100 % live (combatUnit.js reset).
    FIRST_CAST_WINDOW: false,
    // Smite: any target, x(1 + smite x min(1, max HP / 10,000)) on the test server; bosses only, x(1 + smite) live (talismans.js).
    SMITE_BY_MAX_HP: false,
    // Thorns and retaliation on the test server: they can crit with their owner's critical rate and damage (a crit rolls the
    // maximum), take their owner's Amplify (the hit's element for thorns, physical for retaliation) and Shatter on a crit.
    // Live: none of the three (combatUtilities.js processAttack).
    REFLECT_CRIT_AMPLIFY_SHATTER: false,
    // The talisman Attack Speed line: applied on the test server (patch note "the Attack Speed line now works"); live does not
    // apply it (talismans.js talismanEffects).
    TALISMAN_ATTACK_SPEED: false,
};

// Every flag at once: true = the test server's rules, false = the live server's. Called by dataSet.js useRules (with the data set).
export function setPatchRules(testServer) {
    for (const key of Object.keys(PATCH_RULES)) PATCH_RULES[key] = !!testServer;
}

// Test-server rules no source settles, as settings marked unverified on the page: each value is upstream's reading (its code at
// fix-belt 8f50d73), except INTERRUPTED_CHARGE_SPENDS_COOLDOWN, whose value is the reading of the patch notes. They act only under the test rules (a charge, the new first-cast window exist only there).
export const UNVERIFIED_RULES = {
    // Cast speed shortens a charge (Dragonbreath's 5 s) like any cast: upstream has no special case (combatSimulator.js cast start).
    CHARGE_USES_CAST_SPEED: true,
    // On (the default, the patch notes' reading, "very likely"): a stun or silence during a charge spends the ability's cooldown, counted
    // from the charge's start. Off: upstream's reading: its cooldown starts when the cast ends (tryUseAbility), and an interrupted charge
    // never gets there, so it is ready again.
    INTERRUPTED_CHARGE_SPENDS_COOLDOWN: true,
    // Labyrinth monsters take the new first-cast window too (upstream: one window for every monster); off: they keep 50-100 %.
    LABYRINTH_NEW_FIRST_CAST_WINDOW: true,
};

// The unverified rules the page lists with no toggle: only upstream's reading is modeled (no second reading in any source).
// Keys of locales/<lng>/common.json rulesSwitch.notes.
export const UNVERIFIED_NOTES = ['dragonbreathHit', 'provokePerLevel', 'thornsCritSource', 'smiteCurve', 'smiteGrades'];
