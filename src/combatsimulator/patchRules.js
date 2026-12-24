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
    // Monster experience per difficulty tier: x(1 + 0.45 t + 0.15 t^2) on the test server (fix-belt febf252; 8f50d73 had
    // x(1 + 0.375 t + 0.125 t^2)), x(1 + 0.5 t) live (monster.js).
    TIER_EXPERIENCE: false,
    // Drop rate per difficulty tier: x(1 + 0.2 t) on the test server (test client getScaledDropRate), x(1 + 0.1 t) live (lootPricing.js).
    TIER_DROP_RATE: false,
    // An ability's first cast in a fight: on the test server special abilities have 10-40 % of their cooldown left (fix-belt
    // febf252; 8f50d73 had them start 10-40 % into it) and the others start 30-70 % into it; every ability 50-100 % live (combatUnit.js reset).
    FIRST_CAST_WINDOW: false,
    // Smite: any target, x(1 + smite x min(1, max HP / 10,000)) on the test server, and on thorns and retaliation always, as upstream
    // applies it (combatUtilities.js processAttack); bosses only, x(1 + smite) live (talismans.js smiteMultiplier).
    SMITE_BY_MAX_HP: false,
    // Thorns and retaliation on the test server: they can crit with their owner's critical rate and damage (a crit rolls the
    // maximum), take their owner's Amplify (the hit's element for thorns, physical for retaliation) and Shatter on a crit.
    // Live: none of the three (combatUtilities.js processAttack).
    REFLECT_CRIT_AMPLIFY_SHATTER: false,
    // The talisman Attack Speed line: applied on the test server (patch note "the Attack Speed line now works"); live does not
    // apply it (talismans.js talismanEffects).
    TALISMAN_ATTACK_SPEED: false,

    // ---- Upstream's later patch work (fix-belt febf252, merged 2026-12-08): one flag per rule, the live side being the fork's code before it ----
    // Parry: the test server tries each parry-capable ally in order (at most 5), each with its own parry roll; live picks one at
    // random and rolls once (combatSimulator.js checkParry).
    PARRY_TRIES_IN_ORDER: false,
    // A parry's counterattack sets off no Curse, Fury, Weaken, Fortify or Expose on the test server; live it sets them off as
    // an auto attack does (combatSimulator.js processAutoAttackEvent, processAbilityDamageEffect).
    PARRY_COUNTER_NO_ON_HIT: false,
    // Fury's two buffs are plain accuracy and damage buffs on the test server (added to the other accuracy and damage buffs);
    // live they are their own types, a separate multiplier (combatSimulator.js, combatUnit.js).
    FURY_PLAIN_BUFF_TYPES: false,
    // Fortify (talisman) on the test server: up to 3 stacks, gained on every attack taken, hit or miss; live up to 4, as the
    // talisman settings say (FORTIFY_ON_MISS) (talismans.js fortifyMaxStacks, combatSimulator.js applyFortify).
    FORTIFY_THREE_STACKS_ANY_ATTACK: false,
    // Provoke's Expose on the test server: auto attacks set it off as abilities do, whether or not they hit, and its ratio is
    // a percent (/ 100); live only an ability's landed hit, the ratio as is (combatSimulator.js).
    EXPOSE_ANY_ATTACK_PERCENT: false,
    // A player tries its 0-cooldown abilities after the others on the test server; live in slot order (combatSimulator.js addNextAttackEvent).
    PLAYER_ZERO_COOLDOWN_LAST: false,
    // A charged ability's cooldown starts when its charge begins on the test server; live when the cast ends (combatSimulator.js).
    CHARGE_COOLDOWN_AT_START: false,
    // Echo's repeat (talisman) on the test server: it sets off no on-hit effect (Curse, Fury, Weaken, Fortify, Expose) and never spends
    // the Overkill store; live as the talisman settings say (combatSimulator.js processAbilityHit, combatUtilities.js processAttack).
    ECHO_REPEAT_BARE_HIT: false,
    // Blaze on the test server: not raised by Ability Damage and cannot be parried; live like any ability hit (combatSimulator.js).
    BLAZE_PLAIN_HIT: false,
    // Buffs on the test server are kept per caster: two casters' buffs of one kind both stay, the strongest applies, and the other
    // takes over when it runs out; a trigger reads the strongest. Live: one per kind, the newest replaces it (combatUnit.js, trigger.js).
    BUFFS_PER_CASTER: false,
    // An "is inactive" buff trigger on the test server also passes when the buff is on but weaker than the one this cast would give,
    // so the caster upgrades it; live only when it is off (ability.js updateExpectedBuffStrength, trigger.js).
    TRIGGER_UPGRADES_WEAKER_BUFF: false,
    // A player who respawns keeps its buffs on the test server; live they are cleared (combatSimulator.js processPlayerRespawnEvent).
    RESPAWN_KEEPS_BUFFS: false,
    // Promote on the test server: the new piece keeps the old one's HP and MP shares, room level and place in the enemy list; live a
    // fresh piece at full HP, not put in the list (combatSimulator.js processAbilityPromoteEffect).
    PROMOTE_KEEPS_STATE: false,
    // Threat on the test server: (100 + gear threat) x (1 + ratio buffs) + flat buffs, the shown total the same number; live the old
    // sum (combatUnit.js updateCombatDetails).
    THREAT_FORMULA: false,
    // The attack interval never drops below 0.5 s on the test server; live no floor (combatUnit.js updateCombatDetails).
    ATTACK_INTERVAL_FLOOR: false,
    // Consistency (talisman) on the test server: auto attacks only, minimum roll = max(normal minimum, value x maximum roll); live
    // the talisman setting's reading, a raise of the minimum (combatUtilities.js processAttack, talismans.js consistencyMinRaise).
    CONSISTENCY_SHARE_OF_MAX: false,
    // Task Damage on the test server: only against a task monster (a monster whose data says isTaskMonster; nothing sets it yet, so
    // it never applies), on hits and on thorns and retaliation; live on every hit (combatUtilities.js processAttack).
    TASK_DAMAGE_TASK_MONSTER_ONLY: false,
    // Overkill (talisman) on the test server: only an ability's first target may spend the store, and the true damage it adds counts
    // toward life steal and damage over time; live as the talisman settings say, neither counted (combatUtilities.js, combatSimulator.js).
    OVERKILL_FIRST_TARGET_COUNTS: false,
    // A revive always restores its maximum HP on the test server; live a roll between minimum and maximum (combatUtilities.js
    // processRevive). Heals keep their roll on both.
    REVIVE_HEALS_MAX: false,
    // Echo's repeat (talisman) on the test server: the ability's damage and armor / Overall Resistance ratios at half, then its own
    // roll, so the "+1" of the minimum stays whole; a healing repeat halves its heal ratios the same way. Live: the whole roll at half
    // (combatUtilities.js processAttack, processHeal). A repeat that reuses the cast's roll (ECHO_OWN_DAMAGE_ROLL off) halves that roll.
    ECHO_HALVES_RATIOS: false,

    // ---- The final patch notes (2026-12-23), not in upstream's build (fix-belt 00be8b7) ----
    // Mayhem and Pierce on the test server: an auto attack against the last enemy (one enemy is the last) deals 5 % more damage (a weapon
    // with Mayhem) or gains 10 % armor penetration (one with Pierce); live neither (combatSimulator.js processAutoAttackEvent,
    // combatUtilities.js processAttack). The 5 % is read as its own multiplier, after Auto Attack Damage: the notes do not say.
    LAST_ENEMY_AUTO_ATTACK: false,
    // A parry on the test server also heals the parrying unit's ally with the lowest HP share (itself included) for 100 HP, before its
    // counterattack; live it heals nobody. The heal is flat, not raised by Healing Amplify: the notes do not say (combatSimulator.js healOnParry).
    PARRY_HEALS_LOWEST_ALLY: false,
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
    // Labyrinth monsters take the new first-cast window too (upstream: one window for every monster; the final patch notes agree: before the
    // patch the Labyrinth had a fixed 50 %); off: they keep 50-100 %.
    LABYRINTH_NEW_FIRST_CAST_WINDOW: true,
};

// The unverified rules the page lists with no toggle: only upstream's reading is modeled (no second reading in any source).
// Keys of locales/<lng>/common.json rulesSwitch.notes.
export const UNVERIFIED_NOTES = ['dragonbreathHit', 'thornsCritSource', 'smiteCurve', 'smiteGrades'];
