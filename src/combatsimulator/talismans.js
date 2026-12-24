import { onRulesSwap } from "./dataSet.js"; // first: the rules' data set is in the map before the tables below are built
import talismanModifierDetailMap from "./data/talismanModifierDetailMap.json";
import { PATCH_RULES } from "./patchRules";

// Talismans for the combat engine: the modifier table (the game's own talismanModifierDetailMap, as upstream keeps it in
// data/) and the one function that turns a player's talisman lines into engine effects. This is the only file with talisman logic; the setup reads it in one place
// (src/simSetup.js, createSimPlayer). A later swap for another implementation replaces this file and that call.
//
// The table is built from that data: per modifier the six grade values (G1..G6) and the engine stats it maps to (the
// names player.js sums from equipment: the data's keys with a lower-case first letter). A talisman line is a plain gear stat: the
// player adds it to that sum (Player.talismanStats, set by simSetup applyTalismans).
// Damage Taken is a gear stat like the others: combatUnit.js adds it to the buffs' damage_taken.
// The five unique modifiers: their line value lands in Player.talismanStats under the modifier's id (no gear stat of that name
// exists, so Player.updateCombatDetails leaves it alone) and the engine reads it through the helpers at the bottom of this file
// (combatUtilities.js processAttack, combatSimulator.js). Smite, Shatter, Fortify and Overkill are built from their in-game
// text, NOT checked against fights; Echo is built from a test-server recording (combatSimulator.js tryUseAbility / processEcho).

// ---- Unique modifiers: the open questions the in-game text leaves, one named setting each ----
// Each default is the plainest reading of the text; flip it here once a recording answers it. docs/codebase/talismans.md lists them.
export const UNIQUE_SETTINGS = {
    // Smite ("Deals X% more damage to bosses."). A boss is a monster the zone spawned as its boss (the boss encounter every
    // battlesPerBoss); with this on, also every monster of a dungeon's fixed waves (the waves the engine reports as boss waves).
    SMITE_DUNGEON_FIXED_WAVES_ARE_BOSSES: true,
    // Smite on the thorns and retaliation the player deals to a boss (damage over time needs no setting: it is a share of the
    // hit's damage, which already carries Smite).
    SMITE_ON_REFLECT: true,
    // Shatter ("Critical hits gain X% armor and resistance penetration."): true = added to the hit's penetration;
    // false = multiplied in, (1 + penetration) x (1 + X) - 1.
    SHATTER_ADDS_TO_PENETRATION: true,
    // Shatter on an ability's crit as well as an auto attack's.
    SHATTER_ON_ABILITIES: true,
    // Fortify ("When hit, gain X% armor and resistances for 5s, stacking up to 4 times."): true = a new stack restarts the
    // timer of all stacks (as the engine's Fury does); false = each stack runs its own 5 s (a fifth hit renews the oldest).
    FORTIFY_NEW_STACK_RESTARTS_ALL: true,
    // Fortify on an attack that missed the player (dodged): false = only a landed attack is "hit".
    FORTIFY_ON_MISS: false,
    // Overkill ("On a killing blow, stores X% of the excess damage and adds it as true damage to the first target of your next
    // successful direct attack."): the store carries across encounters, waves and deaths (the text names no expiry);
    // false = it empties at each encounter's end.
    OVERKILL_CARRIES_ACROSS_FIGHTS: true,
    // Two kills before the next landed attack: true = their stores add up; false = the later one overwrites.
    OVERKILL_KILLS_ADD_UP: true,
    // A kill by an area ability (every target) counts as a killing blow.
    OVERKILL_AREA_KILLS: true,
    // A kill by a damage-over-time tick counts as a killing blow.
    OVERKILL_DOT_KILLS: false,
    // A kill by the player's thorns or retaliation counts as a killing blow.
    OVERKILL_REFLECT_KILLS: false,
    // Excess damage is the hit's damage after armor or resistance, beyond the target's HP; false = the raw roll before it.
    OVERKILL_EXCESS_AFTER_MITIGATION: true,
    // A parry's counterattack is a direct attack (it may spend the store and its kill may fill it).
    OVERKILL_PARRY_IS_DIRECT: true,
    // Echo ("On ability cast, X% chance to repeat the ability's damage or healing at half strength."). Checked against a
    // test-server recording; the status of each default is in docs/codebase/talismans.md.
    // The repeat's strength, a factor on its damage roll (before armor) and on its heal roll. Verified: half.
    ECHO_STRENGTH: 0.5,
    // true = the repeat rolls its own damage (then halved); false = it takes the original's roll on that target (crit included) at half.
    ECHO_OWN_DAMAGE_ROLL: true,
    // The repeat strikes a target the original missed (true) or only those the original landed on (false). Verified: true.
    ECHO_ON_MISSED_TARGETS: true,
    // The repeat applies the ability's own non-damage parts again on a hit: its debuffs, stun, blind and silence.
    ECHO_REPEATS_ABILITY_EFFECTS: false,
    // The repeat's hit starts a damage over time of its own (an ability with one).
    ECHO_REPEAT_STARTS_DOT: false,
    // The repeat sets off what any of the source's attacks sets off, beyond thorns and retaliation (always, in processAttack):
    // Curse, Fury, the target's Weaken, the target's Fortify.
    ECHO_TRIGGERS_ON_HIT_EFFECTS: true,
    // A repeat rolls Echo again (a chain); false = one roll per cast.
    ECHO_CAN_REPEAT_ITSELF: false,
    // The repeat also repeats a Blaze that came with the cast (Bloom is never repeated: verified).
    ECHO_REPEATS_BLAZE: false,
    // A heal ability's repeat heals the targets the cast healed (true) or picks its target again (false; same for self and all allies).
    ECHO_HEAL_SAME_TARGETS: true,
    // For Overkill the repeat is part of the cast's attack (it does not spend a store the cast's own kills filled); false = an attack of its own.
    ECHO_SAME_ATTACK_FOR_OVERKILL: true,
    // Consistency (in-game text "Auto attacks roll at least X of their maximum damage."): false = auto attacks only (melee and ranged
    // alike), as the text says; true = ability hits too, as upstream's Test/src_worker_js.bundle.js at ec74a66 (its sourceMinDamage line).
    CONSISTENCY_ON_ABILITIES: false,
    // UNVERIFIED (upstream's reading, src/combatsimulator/talisman.js on its fix-belt branch; no recording checks it): each special
    // modifier (Smite, Shatter, Fortify, Overkill, Echo, Consistency) counts once across all talismans, at its best grade, and a
    // talisman that carries one modifier twice counts it once (only lines that name their talisman's slot). false = every line counts.
    SPECIAL_ONCE_AT_BEST_GRADE: true,
};
// Fixed by the text itself (live); the test server caps it at 3 (PATCH_RULES.FORTIFY_THREE_STACKS_ANY_ATTACK, fortifyMaxStacks).
export const FORTIFY_MAX_STACKS = 4;
export const fortifyMaxStacks = () => (PATCH_RULES.FORTIFY_THREE_STACKS_ANY_ATTACK ? 3 : FORTIFY_MAX_STACKS);
export const FORTIFY_DURATION = 5e9; // 5 s in the engine's nanoseconds

// The combat modifiers (talisman type combat, target combat_stat): id -> { name, unique, grades: [G1..G6], effects: [{ stat }] }.
// A `unique: true` entry (the game's special group) is read by the engine through the helpers below, by its id.
const COMBAT_TALISMAN = "/talisman_types/combat";
const COMBAT_STAT_TARGET = "/talisman_modifier_targets/combat_stat";
const SPECIAL_GROUP = "/talisman_modifier_groups/special";
const modifierId = (hrid) => hrid.replace("/talisman_modifiers/", "");
// Built from the map of the current rules' data set, and rebuilt in place on a swap (dataSet.js onRulesSwap), so every importer
// keeps the same objects.
export const TALISMAN_MODIFIERS = {};

// Every other modifier in the data (the skilling talismans' lines). They change nothing in combat, so a line of one gives no
// effect; they are known so that such a line does not stop a run, while an id in neither list still throws.
export const SKILLING_MODIFIER_IDS = [];
const SKILLING = new Set();

function buildTables() {
    for (const key of Object.keys(TALISMAN_MODIFIERS)) delete TALISMAN_MODIFIERS[key];
    Object.values(talismanModifierDetailMap)
        .filter((d) => d.talismanTypeHrid === COMBAT_TALISMAN && d.targetHrid === COMBAT_STAT_TARGET)
        .sort((x, y) => x.sortIndex - y.sortIndex)
        .forEach((d) => { TALISMAN_MODIFIERS[modifierId(d.hrid)] = Object.freeze({
            name: d.name,
            unique: d.groupHrid === SPECIAL_GROUP,
            grades: d.gradeValues,
            effects: d.keys.map((key) => ({ stat: key.charAt(0).toLowerCase() + key.slice(1) })),
        }); });
    SKILLING_MODIFIER_IDS.length = 0;
    SKILLING_MODIFIER_IDS.push(...Object.values(talismanModifierDetailMap).map((d) => modifierId(d.hrid)).filter((id) => !TALISMAN_MODIFIERS[id]));
    SKILLING.clear();
    for (const id of SKILLING_MODIFIER_IDS) SKILLING.add(id);
}
buildTables();
onRulesSwap(buildTables);

// How talisman power scales a grade value. ONE line, the only place the formula lives.
const scaleByPower = (value, power) => value * (1 + power); // checked against the game's own combat stats at two talisman powers (power 0 = the raw grade value)

// The lines that count: with a belt, a line whose talisman sits in a slot the belt lacks is out (a line without `slot`
// always counts: the Tracker sends only the talismans the game has slotted); then SPECIAL_ONCE_AT_BEST_GRADE.
function countedLines(lines, belt) {
    // Live does not apply the Attack Speed line (patchRules.js TALISMAN_ATTACK_SPEED).
    const inSlot = lines.filter((line) => (!belt || line.slot == null || line.slot <= belt.slots)
        && (line.modifier !== 'attack_speed' || PATCH_RULES.TALISMAN_ATTACK_SPEED));
    if (!UNIQUE_SETTINGS.SPECIAL_ONCE_AT_BEST_GRADE) return inSlot;
    const seenInSlot = new Set();
    const best = new Map(); // special modifier id -> its first line at the best grade
    const kept = inSlot.filter((line) => {
        if (line.slot != null) {
            const key = line.slot + ":" + line.modifier;
            if (seenInSlot.has(key)) return false;
            seenInSlot.add(key);
        }
        if (!TALISMAN_MODIFIERS[line.modifier]?.unique) return true;
        const cur = best.get(line.modifier);
        if (!cur || line.grade > cur.grade) best.set(line.modifier, line);
        return false;
    });
    const specials = new Set(best.values());
    return inSlot.filter((line) => kept.includes(line) || specials.has(line));
}

// A player's talismans -> the engine effects of every line that counts, in line order.
// talismans: { power, lines: [{ modifier, grade, slot }] }   power: the Talisman Power as a fraction (0.2 = +20 %): the game's
// own figure (the Tracker sends it), else the belt's, else 0; modifier: a TALISMAN_MODIFIERS id; grade: 1..6; slot (optional):
// the slot (1..3) of the line's talisman. belt: { slots, power } of the equipped belt (simSetup reads it), null = none known.
// Returns [{ modifier, stat, value }]. Talisman power scales every line the same way, the unique ones included.
// An unknown modifier or a grade outside 1..6 throws.
export function talismanEffects(talismans, belt = null) {
    const power = talismans?.power ?? belt?.power ?? 0;
    const lines = talismans?.lines ?? [];
    for (const line of lines) {
        if (!TALISMAN_MODIFIERS[line.modifier] && !SKILLING.has(line.modifier)) throw new Error(`unknown talisman modifier "${line.modifier}"`);
        if (!Number.isInteger(line.grade) || line.grade < 1 || line.grade > 6) throw new Error(`talisman grade ${line.grade} for "${line.modifier}" is not 1..6`);
    }
    const out = [];
    for (const line of countedLines(lines, belt)) {
        const mod = TALISMAN_MODIFIERS[line.modifier];
        if (!mod) continue; // a skilling line: nothing in combat
        const value = scaleByPower(mod.grades[line.grade - 1], power);
        for (const e of mod.effects) out.push({ modifier: line.modifier, stat: e.stat, value });
    }
    return out;
}

// The effects summed per engine stat name: { stat: value }, what Player.talismanStats takes.
export function talismanStats(talismans, belt = null) {
    const stats = {};
    for (const e of talismanEffects(talismans, belt)) stats[e.stat] = (stats[e.stat] ?? 0) + e.value;
    return stats;
}

// The talismans of an imported or saved setup: this fork's `talismans` when the set has the field, else upstream's slottedTalismans, which
// its exports carry at the top level (since its 43ef8bb) or under `player` (before it), converted. null = none; undefined = the set does not say.
export function importedTalismans(importSet) {
    if ("talismans" in importSet) return importSet.talismans;
    const { slottedTalismans: top } = importSet, inPlayer = importSet.player?.slottedTalismans;
    if (!top && !inPlayer) return undefined;
    return talismansFromSlotted(top?.length ? top : inPlayer);
}

// Upstream's import shape (slottedTalismans: [{ talismanTypeHrid, modifiers: [{ hrid, grade }], slotIndex }]) in this
// file's shape: { lines: [{ modifier, grade, slot }] }, no power (the belt gives it). Empty or absent: null.
export function talismansFromSlotted(slottedTalismans) {
    const lines = (slottedTalismans ?? []).flatMap((talisman) => (talisman?.modifiers ?? [])
        .filter((m) => m?.hrid)
        .map((m) => ({ modifier: modifierId(m.hrid), grade: m.grade ?? 1, slot: talisman.slotIndex })));
    return lines.length ? { lines } : null;
}

// ---- The unique modifiers in the engine (Echo from a recording; the other four from the in-game text, not checked against fights) ----
// A unit's value of a unique modifier: its summed line value (Player.talismanStats), 0 for a monster or a player without it.
export const uniqueValue = (unit, id) => unit?.talismanStats?.[id] ?? 0;

// Smite: is this unit a boss. Zone sets spawnedAsBoss / spawnedInFixedWave (zone.js) when it spawns a monster.
export const isBoss = (unit) => !!unit && !unit.isPlayer && (unit.spawnedAsBoss === true || (UNIQUE_SETTINGS.SMITE_DUNGEON_FIXED_WAVES_ARE_BOSSES && unit.spawnedInFixedWave === true));

// Smite: the live damage multiplier of source on target (1 when it does not apply): bosses only, x(1 + v). The test server's
// Smite (PATCH_RULES.SMITE_BY_MAX_HP) is upstream's formula, in combatUtilities.js processAttack.
export function smiteMultiplier(source, target) {
    const v = uniqueValue(source, 'smite');
    if (!v) return 1;
    return isBoss(target) ? 1 + v : 1;
}

// Shatter: a critical hit's penetration (one damage type's, armor or that element's), for that hit only.
export function shatterPenetration(source, penetration, isCrit, isAbility) {
    const v = uniqueValue(source, 'shatter');
    if (!v || !isCrit || (isAbility && !UNIQUE_SETTINGS.SHATTER_ON_ABILITIES)) return penetration;
    return UNIQUE_SETTINGS.SHATTER_ADDS_TO_PENETRATION ? penetration + v : (1 + penetration) * (1 + v) - 1;
}

// Fortify: the buffs the unit gains when hit at time `now` (to pass to addBuffs at `now`), [] when it has no Fortify. One buff per
// armor and resistance type (a ratio boost: a share of the base value, as every % armor buff in the engine); `stacks` on the buff.
const FORTIFY_TYPES = ['armor', 'water_resistance', 'nature_resistance', 'fire_resistance'];
const fortifyHrid = (type, slot) => `/buff_uniques/talisman_fortify_${type}` + (slot === undefined ? '' : `_${slot}`);
const live = (buff, now) => !!buff && buff.startTime + buff.duration > now;
export function fortifyBuffs(unit, now) {
    const v = uniqueValue(unit, 'fortify');
    if (!v) return [];
    const buffs = unit.combatBuffs ?? {};
    const make = (type, slot, stacks) => ({ uniqueHrid: fortifyHrid(type, slot), typeHrid: `/buff_types/${type}`, ratioBoost: stacks * v, flatBoost: 0, duration: FORTIFY_DURATION, stacks });
    if (UNIQUE_SETTINGS.FORTIFY_NEW_STACK_RESTARTS_ALL) {
        const cur = buffs[fortifyHrid('armor')];
        const stacks = live(cur, now) ? Math.min((cur.stacks ?? 1) + 1, fortifyMaxStacks()) : 1;
        return FORTIFY_TYPES.map((t) => make(t, undefined, stacks));
    }
    // Each stack its own buff and timer: a free (absent or run-out) slot, else the oldest.
    let slot = -1, oldest = Infinity;
    for (let i = 0; i < fortifyMaxStacks(); i++) {
        const b = buffs[fortifyHrid('armor', i)];
        if (!live(b, now)) { slot = i; break; }
        if (b.startTime < oldest) { oldest = b.startTime; slot = i; }
    }
    return FORTIFY_TYPES.map((t) => make(t, slot, 1));
}
// Fortify: the unit's live stacks at `now` (for tests and display).
export function fortifyStacks(unit, now) {
    const buffs = unit?.combatBuffs ?? {};
    if (UNIQUE_SETTINGS.FORTIFY_NEW_STACK_RESTARTS_ALL) { const b = buffs[fortifyHrid('armor')]; return live(b, now) ? b.stacks : 0; }
    let n = 0;
    for (let i = 0; i < fortifyMaxStacks(); i++) if (live(buffs[fortifyHrid('armor', i)], now)) n++;
    return n;
}

// Overkill: the store lives on the unit ({ amount, attack }: `attack` is the attack that filled it, so the same attack's later
// targets do not spend it). An attack is any object shared by the targets of one attack; null = a call of its own.
// The true damage the unit's landed hit of `attack` adds (its whole store, floored to whole HP), and the store empties; 0 when none.
export function overkillSpend(unit, attack) {
    const s = unit?.overkillStore;
    if (!s || !(s.amount > 0) || (attack && s.attack === attack)) return 0;
    unit.overkillStore = null;
    return Math.floor(s.amount);
}
// Overkill: a killing blow of `unit` in `attack` with `excess` damage beyond the target's HP fills the store.
export function overkillStore(unit, excess, attack) {
    const v = uniqueValue(unit, 'overkill');
    if (!v || !(excess > 0)) return;
    const prev = unit.overkillStore;
    const amount = v * excess + (UNIQUE_SETTINGS.OVERKILL_KILLS_ADD_UP && prev ? prev.amount : 0);
    unit.overkillStore = { amount, attack: attack ?? null };
}

// Consistency: the raise of a hit's minimum damage, in the units of the damage roll before the multiplier (upstream's formula):
// value x the hit's damage ratio x the maximum auto-attack damage; 0 when the unit has none or the hit is out of scope.
export function consistencyMinRaise(source, damageRatio, autoAttackMaxDamage, isAbility) {
    if (PATCH_RULES.CONSISTENCY_SHARE_OF_MAX) return 0; // the test server's reading is consistencyMinDamage
    const v = uniqueValue(source, 'consistency');
    if (!v || (isAbility && !UNIQUE_SETTINGS.CONSISTENCY_ON_ABILITIES)) return 0;
    return damageRatio * autoAttackMaxDamage * v;
}

// Consistency on the test server (PATCH_RULES.CONSISTENCY_SHARE_OF_MAX, upstream fix-belt febf252): an auto attack's minimum roll is at
// least value x its maximum roll (before a crit). Live: the minimum unchanged here (consistencyMinRaise has already raised it).
export function consistencyMinDamage(source, minDamage, maxDamage, isAbility) {
    if (!PATCH_RULES.CONSISTENCY_SHARE_OF_MAX || isAbility) return minDamage;
    const v = uniqueValue(source, 'consistency');
    return v > 0 ? Math.max(minDamage, maxDamage * v) : minDamage;
}

// Echo: the one roll of an ability cast at the unit's line value; no random call for a unit without the line.
export function echoProcs(unit) {
    const v = uniqueValue(unit, 'echo');
    return v > 0 && Math.random() < v;
}
