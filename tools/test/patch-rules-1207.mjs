// Test: the rules of upstream's test build fix-belt febf252, each behind its "Rules: live / test server" flag (src/combatsimulator/patchRules.js),
// checked on both sides: the flag off keeps the live engine as it was (origin/main eaacebf), the flag on gives the test server's reading.
// The other three rules of that build that moved existing flags (tier experience, the special abilities' first-cast window, Smite) are in
// rules-switch.mjs. Also the Buff fix (a buff given per damage dealt keeps that mark), and upstream's Echo repeat on the test side (ECHO_HALVES_RATIOS). Direct calls on a generic setup, Math.random fixed where a
// roll matters; no private data. Each check catches its own error, so a missing function fails only its own line.
// Usage: node tools/test/patch-rules-1207.mjs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src', p)).href;

// This process runs under the live set (dataSet.js default); each check sets its flag itself.
const { PATCH_RULES } = await import(src('combatsimulator/patchRules.js'));
const T = await import(src('combatsimulator/talismans.js'));
const { default: CombatSimulator } = await import(src('combatsimulator/combatSimulator.js'));
const { default: CombatUtilities } = await import(src('combatsimulator/combatUtilities.js'));
const { default: Monster } = await import(src('combatsimulator/monster.js'));
const { default: Ability } = await import(src('combatsimulator/ability.js'));
const { default: Buff } = await import(src('combatsimulator/buff.js'));
const { default: Zone } = await import(src('combatsimulator/zone.js'));
const { default: Equipment } = await import(src('combatsimulator/equipment.js'));
const { default: AbilityCastEndEvent } = await import(src('combatsimulator/events/abilityCastEndEvent.js'));
const { buildExtraBuffs, createZoneAndLabyrinth, createSimPlayer, startPlayerAtTimeZero } = await import(src('simSetup.js'));

let failed = 0;
const check = (name, fn) => {
    let ok = false, info = '';
    try { const r = fn(); ok = Array.isArray(r) ? r[0] === true : r === true; if (Array.isArray(r)) info = r[1] ?? ''; } catch (e) { info = 'threw ' + (e?.message ?? e); }
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + info));
    if (!ok) failed++;
};
const withFlag = (key, value, fn) => { const was = PATCH_RULES[key]; PATCH_RULES[key] = value; try { return fn(); } finally { PATCH_RULES[key] = was; } };
const live = (key, fn) => withFlag(key, false, fn), test = (key, fn) => withFlag(key, true, fn);
const withRandom = (r, fn) => { const real = Math.random; let n = 0; Math.random = () => { n++; return typeof r === 'function' ? r(n) : r; }; try { return fn(); } finally { Math.random = real; } };
// Calls of obj[name] while fn runs (arguments of each), the real method still run.
const spy = (obj, name, fn) => { const real = obj[name]; const log = []; obj[name] = function (...a) { log.push(a); return real?.apply(this, a); }; try { fn(); return log; } finally { if (Object.prototype.hasOwnProperty.call(obj, name) && real === undefined) delete obj[name]; else obj[name] = real; } };
const near = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));

// ---- A generic player and monster ----
const ZONE = { zoneHrid: '/actions/combat/fly', difficultyTier: 0 };
const { zone, labyrinth } = createZoneAndLabyrinth(ZONE, null);
const extra = buildExtraBuffs({ mooPass: true, comExp: 0, comDrop: 0, personalBuffs: [] });
const player = (lines = [], hrid = 'player1') => startPlayerAtTimeZero(createSimPlayer({
    hrid, staminaLevel: 80, intelligenceLevel: 80, attackLevel: 100, meleeLevel: 60, defenseLevel: 90, rangedLevel: 60, magicLevel: 100,
    equipment: { '/equipment_types/main_hand': new Equipment('/items/blooming_trident', 5), '/equipment_types/body': new Equipment('/items/royal_nature_robe_top', 5) },
    food: [null, null, null], drinks: [null, null, null],
    abilities: [new Ability('/abilities/entangle', 30), null, null, null, null],
    houseRooms: {}, labyrinthUpgrades: {}, guildBuffs: {}, achievements: {}, debuffOnLevelGap: 0,
    talismans: { power: 0, lines },
}, zone, labyrinth, extra));
const MONSTER = new Zone(ZONE.zoneHrid, 0).getRandomEncounter()[0].hrid;
const monster = (hp = 1e7, hrid = MONSTER, tier = 0, roomLevel = 0) => { const m = new Monster(hrid, tier, roomLevel); m.reset(0); m.combatDetails.currentHitpoints = hp; return m; };
const sim = (players, enemies) => {
    const s = new CombatSimulator(players, new Zone(ZONE.zoneHrid, 0), null, {});
    s.simulationTime = 0; s.players = players; s.enemies = enemies;
    for (const m of enemies) s.simResult.updateTimeSpentAlive(m.hrid, true, 0);
    return s;
};
const buff = (uniqueHrid, typeHrid, ratioBoost, flatBoost, more = {}) => ({ uniqueHrid, typeHrid, ratioBoost, ratioBoostLevelBonus: 0, flatBoost, flatBoostLevelBonus: 0, duration: 6e10, ...more });
const FORTIFY = [{ modifier: 'fortify', grade: 6 }];
const hasFortify = (u) => Object.keys(u.combatBuffs).some((k) => k.includes('fortify'));

// 1. PARRY_TRIES_IN_ORDER: three units that may parry (50 % each), every roll 0.4.
{
    const units = [0, 1, 2].map(() => ({ combatDetails: { currentHitpoints: 1, combatStats: { parry: 0.5 } } }));
    const parry = (r) => withRandom(r, () => CombatSimulator.prototype.checkParry.call({}, units));
    check('parry: live, one unit drawn at random rolls (roll 0.4 picks the second of three)', () => live('PARRY_TRIES_IN_ORDER', () => parry(0.4) === units[1]));
    check('parry: test, the units roll in order and the first that parries counters', () => test('PARRY_TRIES_IN_ORDER', () => parry(0.4) === units[0]));
    check('parry: test, the third unit parries after the first two fail', () => test('PARRY_TRIES_IN_ORDER', () => parry((n) => (n < 3 ? 0.9 : 0.1)) === units[2]));
}

// 2. PARRY_COUNTER_NO_ON_HIT: a monster's auto attack is parried by a player with Fortify and Fury; the counter's on-hit effects.
{
    const counter = () => {
        const p = player(FORTIFY), m = monster(); p.combatDetails.combatStats.fury = 0.1;
        const s = sim([p], [m]); s.checkParry = () => p;
        const calls = withRandom(0.01, () => spy(s, 'applyFortify', () => s.processAutoAttackEvent({ source: m })));
        return { fortify: calls.length, fury: !!p.combatBuffs['/buff_uniques/fury_accuracy'] };
    };
    check('parry counter: live, the counter sets off Fortify and Fury', () => live('PARRY_COUNTER_NO_ON_HIT', () => { const c = counter(); return [c.fortify === 1 && c.fury, JSON.stringify(c)]; }));
    check('parry counter: test, the counter sets off neither', () => test('PARRY_COUNTER_NO_ON_HIT', () => { const c = counter(); return [c.fortify === 0 && !c.fury, JSON.stringify(c)]; }));
}

// 3. FURY_PLAIN_BUFF_TYPES: a player with Fury hits with an auto attack.
{
    const furyType = () => {
        const p = player(), m = monster(); p.combatDetails.combatStats.fury = 0.1;
        const s = sim([p], [m]); s.checkParry = () => undefined;
        withRandom(0.01, () => s.processAutoAttackEvent({ source: p }));
        return [p.combatBuffs['/buff_uniques/fury_accuracy']?.typeHrid, p.combatBuffs['/buff_uniques/fury_damage']?.typeHrid];
    };
    check('fury: live, its own buff types', () => live('FURY_PLAIN_BUFF_TYPES', () => { const t = furyType(); return [t.join() === '/buff_types/fury_accuracy,/buff_types/fury_damage', t.join()]; }));
    check('fury: test, plain accuracy and damage', () => test('FURY_PLAIN_BUFF_TYPES', () => { const t = furyType(); return [t.join() === '/buff_types/accuracy,/buff_types/damage', t.join()]; }));
}

// 4. FORTIFY_THREE_STACKS_ANY_ATTACK: stacks after six hits; a miss.
{
    const stacks = () => { const p = player(FORTIFY), s = sim([p], [monster()]); for (let i = 0; i < 6; i++) s.applyFortify(p, { didHit: true }); return T.fortifyStacks(p, 0); };
    const onMiss = () => { const p = player(FORTIFY), s = sim([p], [monster()]); s.applyFortify(p, { didHit: false }); return hasFortify(p); };
    check('fortify: live, up to 4 stacks, a miss gives none', () => live('FORTIFY_THREE_STACKS_ANY_ATTACK', () => [stacks() === 4 && !onMiss(), String(stacks())]));
    check('fortify: test, up to 3 stacks, a miss gives one', () => test('FORTIFY_THREE_STACKS_ANY_ATTACK', () => [stacks() === 3 && onMiss(), String(stacks())]));
}

// 5. EXPOSE_ANY_ATTACK_PERCENT: a target carrying Expose (ratio 5) and 4 % overall resistance; an ability hit and an auto attack on it.
{
    const exposed = () => { const m = monster(); m.addBuff(buff('/buff_uniques/provoke_expose', '/buff_types/expose', 5, 0), 0); m.combatDetails.totalOverallResistance = 0.04; return m; };
    const viaAbility = () => {
        const p = player(), m = exposed(), s = sim([p], [m]);
        const ability = new Ability('/abilities/entangle', 30);
        return withRandom(0.01, () => spy(s, 'processProvokeExposeEffect', () => s.processAbilityHit(p, ability, ability.abilityEffects[0], m, {}))).map((a) => a[1]);
    };
    const viaAuto = () => { const p = player(), m = exposed(), s = sim([p], [m]); s.checkParry = () => undefined; return withRandom(0.01, () => spy(s, 'processProvokeExposeEffect', () => s.processAutoAttackEvent({ source: p }))).length; };
    check('expose: live, an ability hit takes the ratio as given (0.04 x 5 = 0.2), an auto attack none', () => live('EXPOSE_ANY_ATTACK_PERCENT', () => { const a = viaAbility(); return [a.length === 1 && near(a[0], 0.2) && viaAuto() === 0, JSON.stringify(a)]; }));
    check('expose: test, the ratio is a percent (0.04 x 5 / 100 = 0.002) and an auto attack sets it off too', () => test('EXPOSE_ANY_ATTACK_PERCENT', () => { const a = viaAbility(); return [a.length === 1 && near(a[0], 0.002) && viaAuto() === 1, JSON.stringify(a)]; }));
    check('expose: test, a miss sets it off too', () => test('EXPOSE_ANY_ATTACK_PERCENT', () => { const p = player(), m = exposed(), s = sim([p], [m]); return spy(s, 'processProvokeExposeEffect', () => s.applyProvokeExpose(p, m, { didHit: false })).length === 1; }));
}

// The player's next cast: two abilities that may both cast now, the first with no cooldown.
const ready = (hrid, cooldownDuration) => { const a = new Ability(hrid, 30); a.cooldownDuration = cooldownDuration; a.lastUsed = -1e15; a.triggers = []; a.manaCost = 0; return a; };
const nextCast = (p, s) => s.eventQueue.getMatching((e) => e.type == AbilityCastEndEvent.type && e.source == p)?.ability;

// 6. PLAYER_ZERO_COOLDOWN_LAST
{
    const first = () => { const p = player(), s = sim([p], [monster()]); const zero = ready('/abilities/berserk', 0), other = ready('/abilities/entangle', 15e9); p.abilities = [zero, other, null, null, null]; s.addNextAttackEvent(p); return nextCast(p, s) === zero ? 'zero' : nextCast(p, s) === other ? 'other' : 'none'; };
    check('ability order: live, a player casts its abilities in slot order (the 0-cooldown one first)', () => live('PLAYER_ZERO_COOLDOWN_LAST', () => { const f = first(); return [f === 'zero', f]; }));
    check('ability order: test, a player tries its 0-cooldown abilities last', () => test('PLAYER_ZERO_COOLDOWN_LAST', () => { const f = first(); return [f === 'other', f]; }));
}

// 7. CHARGE_COOLDOWN_AT_START: a charged ability starts its charge at 5 s and casts at 9 s.
{
    const lastUsed = () => {
        const p = player(), s = sim([p], [monster()]); const a = ready('/abilities/berserk', 20e9); a.isCharged = true; p.abilities = [a, null, null, null, null];
        s.simulationTime = 5e9; s.addNextAttackEvent(p); const atStart = a.lastUsed;
        s.simulationTime = 9e9; withRandom(0.5, () => s.tryUseAbility(p, a));
        return [atStart, a.lastUsed];
    };
    check('charge: live, the cooldown starts at the cast (9 s)', () => live('CHARGE_COOLDOWN_AT_START', () => { const l = lastUsed(); return [l[0] === -1e15 && l[1] === 9e9, l.join()]; }));
    check('charge: test, the cooldown starts with the charge (5 s)', () => test('CHARGE_COOLDOWN_AT_START', () => { const l = lastUsed(); return [l[0] === 5e9 && l[1] === 5e9, l.join()]; }));
    check('charge: test, a plain ability still starts its cooldown at the cast', () => test('CHARGE_COOLDOWN_AT_START', () => { const p = player(), s = sim([p], [monster()]); const a = ready('/abilities/berserk', 20e9); s.simulationTime = 9e9; withRandom(0.5, () => s.tryUseAbility(p, a)); return a.lastUsed === 9e9; }));
}

// 8. ECHO_REPEAT_BARE_HIT: Echo's repeat of an ability hit, on a target with Fortify; and the attacker's Overkill store.
{
    const repeat = () => {
        const p = player(), m = player(FORTIFY, 'player2'); m.isPlayer = false; const s = sim([p], [m]);
        const ability = new Ability('/abilities/entangle', 30);
        return withRandom(0.01, () => spy(s, 'applyFortify', () => s.processAbilityHit(p, ability, ability.abilityEffects[0], m, {}, { strength: 0.5 })).length);
    };
    const spent = () => { const p = player(), m = monster(); p.overkillStore = { amount: 500, attack: null }; const ae = new Ability('/abilities/entangle', 30).abilityEffects[0]; withRandom(0.01, () => CombatUtilities.processAttack(p, m, ae, {}, false, { strength: 0.5 })); return p.overkillStore === null; };
    check('echo: live, the repeat sets off on-hit effects and spends the Overkill store', () => live('ECHO_REPEAT_BARE_HIT', () => [repeat() === 1 && spent(), String(repeat())]));
    check('echo: test, the repeat sets off neither', () => test('ECHO_REPEAT_BARE_HIT', () => [repeat() === 0 && !spent(), String(repeat())]));
}

// 9. BLAZE_PLAIN_HIT: a player with Blaze 100 % casts; the effect Blaze attacks with; and how a hit with that effect counts Ability Damage.
{
    const blazeEffect = () => {
        const p = player(), s = sim([p], [monster()]); p.combatDetails.combatStats.blaze = 1;
        const a = ready('/abilities/entangle', 15e9);
        const calls = withRandom(0.01, () => spy(s, 'processAbilityDamageEffect', () => s.tryUseAbility(p, a)));
        return calls.find((c) => c[1] !== a)?.[2];
    };
    check('blaze: live, Blaze attacks with its own effect (Ability Damage counts, it can be parried)', () => live('BLAZE_PLAIN_HIT', () => { const e = blazeEffect(); return [!!e && !e.ignoreAbilityDamage && !e.ignoreParry, JSON.stringify(e)]; }));
    check('blaze: test, Blaze ignores Ability Damage and cannot be parried', () => test('BLAZE_PLAIN_HIT', () => { const e = blazeEffect(); return [!!e && e.ignoreAbilityDamage === true && e.ignoreParry === true, JSON.stringify(e)]; }));
    check('blaze: a hit with that effect is not raised by Ability Damage', () => {
        const ae = new Ability('/abilities/entangle', 30).abilityEffects[0];
        const dmg = (abilityDamage, effect) => { const p = player(); p.combatDetails.combatStats.abilityDamage = abilityDamage; return withRandom(0.5, () => CombatUtilities.processAttack(p, monster(), effect, {})).damageDone; };
        const plain = { ...ae, ignoreAbilityDamage: true };
        return [dmg(1, plain) === dmg(0, plain) && dmg(1, ae) > dmg(0, ae), `${dmg(1, plain)} ${dmg(0, plain)} ${dmg(1, ae)} ${dmg(0, ae)}`];
    });
}

// 10. BUFFS_PER_CASTER: one kind of buff from two casters (armor +20 first, then +10).
{
    const two = () => { const m = monster(); m.addBuff(buff('/buff_uniques/x', '/buff_types/armor', 0, 20, { casterHrid: 'a' }), 0); m.addBuff(buff('/buff_uniques/x', '/buff_types/armor', 0, 10, { casterHrid: 'b' }), 0); return { kept: Object.keys(m.combatBuffs).filter((k) => k.startsWith('/buff_uniques/x')).length, flat: m.getBuffBoost('/buff_types/armor').flatBoost }; };
    check('buffs: live, the second caster\'s buff replaces the first (+10)', () => live('BUFFS_PER_CASTER', () => { const r = two(); return [r.kept === 1 && r.flat === 10, JSON.stringify(r)]; }));
    check('buffs: test, both stay and only the strongest applies (+20)', () => test('BUFFS_PER_CASTER', () => { const r = two(); return [r.kept === 2 && r.flat === 20, JSON.stringify(r)]; }));
    const casterOf = () => { const p = player(), s = sim([p], [monster()]); const a = new Ability('/abilities/berserk', 30); s.processAbilityBuffEffect(p, a, a.abilityEffects[0]); return Object.values(p.combatBuffs).find((b) => b.uniqueHrid === '/buff_uniques/berserk')?.casterHrid; };
    check('buffs: live, an ability\'s buff carries no caster', () => live('BUFFS_PER_CASTER', () => casterOf() === undefined));
    check('buffs: test, an ability\'s buff carries its caster', () => test('BUFFS_PER_CASTER', () => casterOf() === 'player1'));
}

// 11. TRIGGER_UPGRADES_WEAKER_BUFF: Berserk (trigger "Berserk is inactive" on self) while a weaker Berserk is on.
{
    const triggers = (flat) => { const p = player(); p.addBuff(buff('/buff_uniques/berserk', '/buff_types/physical_amplify', 0, flat), 0); const a = new Ability('/abilities/berserk', 30); a.lastUsed = -1e15; return a.shouldTrigger(1e9, p, null, [p], []); };
    check('trigger: live, a weaker Berserk on holds the cast', () => live('TRIGGER_UPGRADES_WEAKER_BUFF', () => triggers(0.01) === false));
    check('trigger: test, a weaker Berserk on lets the cast upgrade it', () => test('TRIGGER_UPGRADES_WEAKER_BUFF', () => triggers(0.01) === true));
    check('trigger: test, an equal or stronger Berserk on still holds it', () => test('TRIGGER_UPGRADES_WEAKER_BUFF', () => triggers(5) === false));
}

// 12. RESPAWN_KEEPS_BUFFS
{
    const kept = () => { const p = player(), p2 = player([], 'player2'); const s = sim([p, p2], [monster()]); p.addBuff(buff('/buff_uniques/x', '/buff_types/armor', 0, 10), 0); p.combatDetails.currentHitpoints = 0; s.processPlayerRespawnEvent({ hrid: 'player1' }); return !!p.combatBuffs['/buff_uniques/x']; };
    check('respawn: live, a respawned player has lost its buffs', () => live('RESPAWN_KEEPS_BUFFS', () => kept() === false));
    check('respawn: test, it keeps them', () => test('RESPAWN_KEEPS_BUFFS', () => kept() === true));
}

// 13. PROMOTE_KEEPS_STATE: a piece at 40 % HP promotes.
{
    const promote = () => {
        const old = monster(1, MONSTER, 1); old.combatDetails.currentHitpoints = Math.floor(old.combatDetails.maxHitpoints * 0.4);
        const s = sim([player()], [old]); const n = withRandom(0, () => s.processAbilityPromoteEffect(old, null, null)); if (!(n.combatDetails.currentHitpoints >= 0)) n.reset(0);
        return { share: n.combatDetails.currentHitpoints / n.combatDetails.maxHitpoints, replaced: s.enemies[0] === n, tier: n.difficultyTier };
    };
    check('promote: live, the new piece starts at full HP and the old one stays in the list', () => live('PROMOTE_KEEPS_STATE', () => { const r = promote(); return [r.share === 1 && !r.replaced && r.tier === 1, JSON.stringify(r)]; }));
    check('promote: test, the new piece keeps the HP share (40 %) and takes the old one\'s place', () => test('PROMOTE_KEEPS_STATE', () => { const r = promote(); return [Math.abs(r.share - 0.4) < 0.01 && r.replaced && r.tier === 1, JSON.stringify(r)]; }));
}

// 14. THREAT_FORMULA: a threat buff of +50 %.
{
    const threat = () => { const m = monster(); m.updateCombatDetails(); const base = m.combatDetails.totalThreat; m.addBuff(buff('/buff_uniques/x', '/buff_types/threat', 0.5, 0), 0); return { base, threat: m.combatDetails.combatStats.threat, total: m.combatDetails.totalThreat }; };
    check('threat: live, stat + base x ratio (the 100 base left out), the total the base', () => live('THREAT_FORMULA', () => { const r = threat(); return [near(r.threat, r.base - 100 + 0.5 * r.base) && near(r.total, r.base), JSON.stringify(r)]; }));
    check('threat: test, base x (1 + ratio), the total the same', () => test('THREAT_FORMULA', () => { const r = threat(); return [near(r.threat, 1.5 * r.base) && near(r.total, 1.5 * r.base), JSON.stringify(r)]; }));
}

// 15. ATTACK_INTERVAL_FLOOR: +10,000 % attack speed.
{
    const interval = () => { const m = monster(); m.addBuff(buff('/buff_uniques/x', '/buff_types/attack_speed', 100, 0), 0); return m.combatDetails.combatStats.attackInterval; };
    check('attack interval: live, no floor', () => live('ATTACK_INTERVAL_FLOOR', () => [interval() < 5e8, String(interval())]));
    check('attack interval: test, never below 0.5 s', () => test('ATTACK_INTERVAL_FLOOR', () => [interval() === 5e8, String(interval())]));
}

// 17. CONSISTENCY_SHARE_OF_MAX: Consistency G6 (12 %).
{
    const p = player([{ modifier: 'consistency', grade: 6 }]);
    check('consistency: live, the minimum raised by value x ratio x max auto damage; the minimum itself left', () => live('CONSISTENCY_SHARE_OF_MAX', () => [T.consistencyMinRaise(p, 1, 100, false) > 0 && T.consistencyMinDamage(p, 10, 1000, false) === 10, String(T.consistencyMinRaise(p, 1, 100, false))]));
    check('consistency: test, an auto attack\'s minimum is at least 12 % of its maximum, an ability\'s unchanged, no raise', () => test('CONSISTENCY_SHARE_OF_MAX', () => [near(T.consistencyMinDamage(p, 10, 1000, false), 120) && T.consistencyMinDamage(p, 200, 1000, false) === 200 && T.consistencyMinDamage(p, 10, 1000, true) === 10 && T.consistencyMinRaise(p, 1, 100, false) === 0, String(T.consistencyMinDamage(p, 10, 1000, false))]));
}

// 18. TASK_DAMAGE_TASK_MONSTER_ONLY: +100 % Task Damage, on a plain monster and on a task monster.
{
    const dmg = (taskDamage, taskMonster) => { const p = player(); p.combatDetails.combatStats.taskDamage = taskDamage; const m = monster(); m.isTaskMonster = taskMonster; return withRandom(0.5, () => CombatUtilities.processAttack(p, m)).damageDone; };
    check('task damage: live, it applies on any monster', () => live('TASK_DAMAGE_TASK_MONSTER_ONLY', () => [dmg(1, false) > dmg(0, false), `${dmg(1, false)} ${dmg(0, false)}`]));
    check('task damage: test, only on a task monster', () => test('TASK_DAMAGE_TASK_MONSTER_ONLY', () => [dmg(1, false) === dmg(0, false) && dmg(1, true) > dmg(0, true), `${dmg(1, false)} ${dmg(0, false)} ${dmg(1, true)}`]));
}

// 19. OVERKILL_FIRST_TARGET_COUNTS: a stored Overkill and an area ability's second target; life steal with true damage; the mark.
{
    const ae = () => new Ability('/abilities/entangle', 30).abilityEffects[0];
    const AREA = '/abilities/firestorm'; // hits every enemy
    const spentOnSecond = () => { const p = player(); p.overkillStore = { amount: 500, attack: null }; withRandom(0.01, () => CombatUtilities.processAttack(p, monster(), ae(), { firstTargetDone: true })); return p.overkillStore === null; };
    const mark = () => { const p = player(), s = sim([p], [monster(), monster()]); const a = new Ability(AREA, 30); const att = []; withRandom(0.01, () => spy(s, 'processAbilityHit', () => s.processAbilityDamageEffect(p, a, a.abilityEffects[0]))).forEach((c) => att.push(c[4])); return att[0]?.firstTargetDone === true; };
    const steal = () => { const p = player(); p.combatDetails.combatStats.lifeSteal = 1; p.combatDetails.currentHitpoints = 1; p.overkillStore = { amount: 500, attack: null }; const r = withRandom(0.01, () => CombatUtilities.processAttack(p, monster(), null, {})); return { heal: r.lifeStealHeal, hit: r.hitDamageDone, done: r.damageDone }; };
    check('overkill: live, a later target of the same ability may still spend the store; life steal on the hit alone', () => live('OVERKILL_FIRST_TARGET_COUNTS', () => { const st = steal(); return [spentOnSecond() && !mark() && st.heal === Math.floor(st.hit), JSON.stringify(st)]; }));
    check('overkill: test, only the first target may spend it (the ability marks its first); life steal counts the true damage', () => test('OVERKILL_FIRST_TARGET_COUNTS', () => { const st = steal(); return [!spentOnSecond() && mark() && st.done > st.hit && st.heal === Math.floor(st.done), JSON.stringify(st)]; }));
}

// 21. REVIVE_HEALS_MAX: a revive, its heal under the target's max HP.
{
    const caster = () => { const p = player(); p.combatDetails.magicMaxDamage = 250; return p; };
    const revived = (r) => { const p = caster(), dead = player([], 'player2'); dead.combatDetails.currentHitpoints = 0; const ae = new Ability('/abilities/revive', 30).abilityEffects[0]; return withRandom(r, () => CombatUtilities.processRevive(p, ae, dead)); };
    const maxOf = () => { const p = caster(); const ae = new Ability('/abilities/revive', 30).abilityEffects[0]; return (1 + p.combatDetails.combatStats.healingAmplify) * (ae.damageRatio * p.combatDetails.magicMaxDamage + ae.damageFlat); };
    check('revive: live, it rolls its heal (rolls 0.01 and 0.99 heal differently)', () => live('REVIVE_HEALS_MAX', () => [revived(0.01) !== revived(0.99) && revived(0.01) < maxOf(), `${revived(0.01)} ${revived(0.99)} of ${maxOf()}`]));
    check('revive: test, it restores its maximum whatever the roll', () => test('REVIVE_HEALS_MAX', () => [Math.abs(revived(0.01) - maxOf()) <= 1 && revived(0.01) === revived(0.99), `${revived(0.01)} ${revived(0.99)} of ${maxOf()}`]));
}

// ECHO_HALVES_RATIOS (asked for after the merge: the test side reads as upstream's Echo): a repeat at half strength, its roll range
// (no crit) and what it deals or heals at either end of that range. Upstream halves the ratios and keeps the "+1" of the minimum whole.
{
    const ECHO = { strength: 0.5 };
    const atEnd = (end, fn) => { const real = CombatUtilities.randomInt; CombatUtilities.randomInt = (a, b) => Math.floor(end === 'min' ? Math.min(a, b) : Math.max(a, b)); try { return fn(); } finally { CombatUtilities.randomInt = real; } };
    const hitEffect = () => new Ability('/abilities/entangle', 30).abilityEffects[0];
    const healEffect = () => new Ability('/abilities/heal', 30).abilityEffects[0];
    const hitRange = (strength) => { const p = player(), m = monster(); return withRandom(0.99, () => spy(CombatUtilities, 'randomInt', () => CombatUtilities.processAttack(p, m, hitEffect(), {}, false, strength === 1 ? null : { strength })))[0]; };
    const dealt = (end) => { const p = player(), m = monster(); return atEnd(end, () => withRandom(0.01, () => CombatUtilities.processAttack(p, m, hitEffect(), {}, false, ECHO).damageDone)); };
    const caster = () => { const p = player(); p.combatDetails.magicMaxDamage = 250; return p; };
    const healRange = (strength) => { const p = caster(), t = player([], 'player2'); t.combatDetails.currentHitpoints = 1; return spy(CombatUtilities, 'randomInt', () => CombatUtilities.processHeal(p, healEffect(), t, strength))[0]; };
    const healed = (end) => { const p = caster(), t = player([], 'player2'); t.combatDetails.currentHitpoints = 1; return atEnd(end, () => CombatUtilities.processHeal(p, healEffect(), t, 0.5)); };
    check('echo ratios: live, the repeat rolls the full range', () => live('ECHO_HALVES_RATIOS', () => { const f = hitRange(1), e = hitRange(0.5); return [near(e[0], f[0]) && near(e[1], f[1]), JSON.stringify({ f, e })]; }));
    check('echo ratios: test, the range has half the maximum and a minimum above half (the +1 whole)', () => test('ECHO_HALVES_RATIOS', () => { const f = hitRange(1), e = hitRange(0.5); return [near(e[1], f[1] / 2) && e[0] > f[0] / 2 + 0.25 && e[0] < f[0], JSON.stringify({ f, e })]; }));
    check('echo ratios: at the top of the range the repeat deals the same on both sides (test halves the ratios once, not the roll again)', () => {
        const l = live('ECHO_HALVES_RATIOS', () => dealt('max')), t = test('ECHO_HALVES_RATIOS', () => dealt('max'));
        return [l > 0 && Math.abs(t - l) <= 1 + 0.01 * l, JSON.stringify({ l, t })];
    });
    check('echo ratios: live, a healing repeat rolls the full range and heals half the roll', () => live('ECHO_HALVES_RATIOS', () => { const f = healRange(1), e = healRange(0.5); return [near(e[0], f[0]) && near(e[1], f[1]) && healed('max') === Math.floor(Math.floor(f[1]) * 0.5), JSON.stringify({ f, e, max: healed('max') })]; }));
    check('echo ratios: test, a healing repeat has half the maximum, a minimum above half, and heals its roll', () => test('ECHO_HALVES_RATIOS', () => { const f = healRange(1), e = healRange(0.5); return [near(e[1], f[1] / 2) && e[0] > f[0] / 2 + 0.25 && healed('max') === Math.floor(e[1]) && healed('min') === Math.floor(e[0]), JSON.stringify({ f, e, max: healed('max'), min: healed('min') })]; }));
}

// Buff fix: a buff given per damage dealt (Shield Bash in the test data) keeps that mark, so the engine scales it.
check('buff: a buff given per damage dealt keeps the mark; others have none', () => new Buff(buff('/buff_uniques/x', '/buff_types/armor', 0, 1, { isPerDamageDealt: true })).isPerDamageDealt === true && new Buff(buff('/buff_uniques/x', '/buff_types/armor', 0, 1)).isPerDamageDealt === false);

console.log(failed ? `FAIL ${failed}` : 'PASS: patch rules of febf252.');
process.exit(failed ? 1 : 0);
