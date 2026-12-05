// The combat rules the game's Dragon Planet patch changed (test server, December 2026), one flag each.
// false = the live server's rule (the fork's code before the merge of upstream's patch work); true = the test server's rule,
// as upstream (shykai/MWICombatSimulatorTest, branch fix-belt) built it. Every engine path that differs between the two reads its
// flag here and nothing else, so one setting can later switch them all (setPatchRules) and a rule the live server takes over
// can be fixed to true where it is read. Rules that only come with new game data (Dragonbreath, the coffee, Charging Status,
// Overall Resistance damage on an ability) need no flag: the data set decides whether they exist.
export const PATCH_RULES = {
    // Monster stamina level per difficulty tier: x(1 + 0.5 t) on the test server, x(1 + 0.25 t) live (monster.js).
    TIER_STAMINA: false,
    // Monster experience per difficulty tier: x(1 + 0.375 t + 0.125 t^2) on the test server, x(1 + 0.5 t) live (monster.js).
    TIER_EXPERIENCE: false,
    // An ability's first cast in a fight: special abilities start 10-40 % into their cooldown and the others 30-70 % on the
    // test server; every ability 50-100 % live (combatUnit.js reset).
    FIRST_CAST_WINDOW: false,
    // Smite: any target, x(1 + smite x min(1, max HP / 10,000)) on the test server; bosses only, x(1 + smite) live (talismans.js).
    SMITE_BY_MAX_HP: false,
    // Thorns and retaliation on the test server: they can crit with their owner's critical rate and damage (a crit rolls the
    // maximum), take their owner's Amplify (the hit's element for thorns, physical for retaliation) and Shatter on a crit.
    // Live: none of the three (combatUtilities.js processAttack).
    REFLECT_CRIT_AMPLIFY_SHATTER: false,
};

// Every flag at once: true = the test server's rules, false = the live server's.
export function setPatchRules(testServer) {
    for (const key of Object.keys(PATCH_RULES)) PATCH_RULES[key] = !!testServer;
}
