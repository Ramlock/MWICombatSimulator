// Test: the combat rules of the 2026-12-23 patch as upstream's test build fix-belt febf252 reads them (they were flags of "Rules: live / test
// server" until the live server took them over; the rules before: the tag rules-before-2026-12-23). The other rules of that build (tier
// experience, the special abilities' first-cast window, Smite) are in rules-switch.mjs. Also the Buff fix (a buff given per damage dealt keeps
// that mark) and upstream's Echo repeat. Direct calls on a generic setup, Math.random fixed where a roll matters; no private data. Each check
// catches its own error, so a missing function fails only its own line.
// Usage: node tools/test/patch-rules-1207.mjs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src', p)).href;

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

// 1. Parry in order: three units that may parry (50 % each), every roll 0.4.
{
    const units = [0, 1, 2].map(() => ({ combatDetails: { currentHitpoints: 1, combatStats: { parry: 0.5 } } }));
    const parry = (r) => withRandom(r, () => CombatSimulator.prototype.checkParry.call({}, units));
    check('parry: the units roll in order and the first that parries counters', () => parry(0.4) === units[0]);
    check('parry: the third unit parries after the first two fail', () => parry((n) => (n < 3 ? 0.9 : 0.1)) === units[2]);
}

// 2. Parry's counter: a monster's auto attack is parried by a player with Fortify and Fury; the counter's on-hit effects.
{
    const counter = () => {
        const p = player(FORTIFY), m = monster(); p.combatDetails.combatStats.fury = 0.1;
        const s = sim([p], [m]); s.checkParry = () => p;
        const calls = withRandom(0.01, () => spy(s, 'applyFortify', () => s.processAutoAttackEvent({ source: m })));
        return { fortify: calls.length, fury: !!p.combatBuffs['/buff_uniques/fury_accuracy'] };
    };
    check('parry counter: the counter sets off neither', () => { const c = counter(); return [c.fortify === 0 && !c.fury, JSON.stringify(c)]; });
}

// 3. Fury's buff types: a player with Fury hits with an auto attack.
{
    const furyType = () => {
        const p = player(), m = monster(); p.combatDetails.combatStats.fury = 0.1;
        const s = sim([p], [m]); s.checkParry = () => undefined;
        withRandom(0.01, () => s.processAutoAttackEvent({ source: p }));
        return [p.combatBuffs['/buff_uniques/fury_accuracy']?.typeHrid, p.combatBuffs['/buff_uniques/fury_damage']?.typeHrid];
    };
    check('fury: plain accuracy and damage', () => { const t = furyType(); return [t.join() === '/buff_types/accuracy,/buff_types/damage', t.join()]; });
}

// 4. Fortify: stacks after six hits; a miss.
{
    const stacks = () => { const p = player(FORTIFY), s = sim([p], [monster()]); for (let i = 0; i < 6; i++) s.applyFortify(p, { didHit: true }); return T.fortifyStacks(p, 0); };
    const onMiss = () => { const p = player(FORTIFY), s = sim([p], [monster()]); s.applyFortify(p, { didHit: false }); return hasFortify(p); };
    check('fortify: up to 3 stacks, a miss gives one', () => [stacks() === 3 && onMiss(), String(stacks())]);
}

// 5. Expose: a target carrying Expose (ratio 5) and 4 % overall resistance; an ability hit and an auto attack on it.
{
    const exposed = () => { const m = monster(); m.addBuff(buff('/buff_uniques/provoke_expose', '/buff_types/expose', 5, 0), 0); m.combatDetails.totalOverallResistance = 0.04; return m; };
    const viaAbility = () => {
        const p = player(), m = exposed(), s = sim([p], [m]);
        const ability = new Ability('/abilities/entangle', 30);
        return withRandom(0.01, () => spy(s, 'processProvokeExposeEffect', () => s.processAbilityHit(p, ability, ability.abilityEffects[0], m, {}))).map((a) => a[1]);
    };
    const viaAuto = () => { const p = player(), m = exposed(), s = sim([p], [m]); s.checkParry = () => undefined; return withRandom(0.01, () => spy(s, 'processProvokeExposeEffect', () => s.processAutoAttackEvent({ source: p }))).length; };
    check('expose: the ratio is a percent (0.04 x 5 / 100 = 0.002) and an auto attack sets it off too', () => { const a = viaAbility(); return [a.length === 1 && near(a[0], 0.002) && viaAuto() === 1, JSON.stringify(a)]; });
    check('expose: a miss sets it off too', () => { const p = player(), m = exposed(), s = sim([p], [m]); return spy(s, 'processProvokeExposeEffect', () => s.applyProvokeExpose(p, m, { didHit: false })).length === 1; });
}

// The player's next cast: two abilities that may both cast now, the first with no cooldown.
const ready = (hrid, cooldownDuration) => { const a = new Ability(hrid, 30); a.cooldownDuration = cooldownDuration; a.lastUsed = -1e15; a.triggers = []; a.manaCost = 0; return a; };
const nextCast = (p, s) => s.eventQueue.getMatching((e) => e.type == AbilityCastEndEvent.type && e.source == p)?.ability;

// 6. A player's 0-cooldown abilities go last
{
    const first = () => { const p = player(), s = sim([p], [monster()]); const zero = ready('/abilities/berserk', 0), other = ready('/abilities/entangle', 15e9); p.abilities = [zero, other, null, null, null]; s.addNextAttackEvent(p); return nextCast(p, s) === zero ? 'zero' : nextCast(p, s) === other ? 'other' : 'none'; };
    check('ability order: a player tries its 0-cooldown abilities last', () => { const f = first(); return [f === 'other', f]; });
}

// 7. The charge and its cooldown: a charged ability starts its charge at 5 s and casts at 9 s.
{
    const lastUsed = () => {
        const p = player(), s = sim([p], [monster()]); const a = ready('/abilities/berserk', 20e9); a.isCharged = true; p.abilities = [a, null, null, null, null];
        s.simulationTime = 5e9; s.addNextAttackEvent(p); const atStart = a.lastUsed;
        s.simulationTime = 9e9; withRandom(0.5, () => s.tryUseAbility(p, a));
        return [atStart, a.lastUsed];
    };
    check('charge: the cooldown starts with the charge (5 s)', () => { const l = lastUsed(); return [l[0] === 5e9 && l[1] === 5e9, l.join()]; });
    check('charge: a plain ability still starts its cooldown at the cast', () => { const p = player(), s = sim([p], [monster()]); const a = ready('/abilities/berserk', 20e9); s.simulationTime = 9e9; withRandom(0.5, () => s.tryUseAbility(p, a)); return a.lastUsed === 9e9; });
}

// 8. Echo's bare repeat: Echo's repeat of an ability hit, on a target with Fortify; and the attacker's Overkill store.
{
    const repeat = () => {
        const p = player(), m = player(FORTIFY, 'player2'); m.isPlayer = false; const s = sim([p], [m]);
        const ability = new Ability('/abilities/entangle', 30);
        return withRandom(0.01, () => spy(s, 'applyFortify', () => s.processAbilityHit(p, ability, ability.abilityEffects[0], m, {}, { strength: 0.5 })).length);
    };
    const spent = () => { const p = player(), m = monster(); p.overkillStore = { amount: 500, attack: null }; const ae = new Ability('/abilities/entangle', 30).abilityEffects[0]; withRandom(0.01, () => CombatUtilities.processAttack(p, m, ae, {}, false, { strength: 0.5 })); return p.overkillStore === null; };
    check('echo: the repeat sets off neither', () => [repeat() === 0 && !spent(), String(repeat())]);
}

// 9. Blaze: a player with Blaze 100 % casts; the effect Blaze attacks with; and how a hit with that effect counts Ability Damage.
{
    const blazeEffect = () => {
        const p = player(), s = sim([p], [monster()]); p.combatDetails.combatStats.blaze = 1;
        const a = ready('/abilities/entangle', 15e9);
        const calls = withRandom(0.01, () => spy(s, 'processAbilityDamageEffect', () => s.tryUseAbility(p, a)));
        return calls.find((c) => c[1] !== a)?.[2];
    };
    check('blaze: Blaze ignores Ability Damage and cannot be parried', () => { const e = blazeEffect(); return [!!e && e.ignoreAbilityDamage === true && e.ignoreParry === true, JSON.stringify(e)]; });
    check('blaze: a hit with that effect is not raised by Ability Damage', () => {
        const ae = new Ability('/abilities/entangle', 30).abilityEffects[0];
        const dmg = (abilityDamage, effect) => { const p = player(); p.combatDetails.combatStats.abilityDamage = abilityDamage; return withRandom(0.5, () => CombatUtilities.processAttack(p, monster(), effect, {})).damageDone; };
        const plain = { ...ae, ignoreAbilityDamage: true };
        return [dmg(1, plain) === dmg(0, plain) && dmg(1, ae) > dmg(0, ae), `${dmg(1, plain)} ${dmg(0, plain)} ${dmg(1, ae)} ${dmg(0, ae)}`];
    });
}

// 10. Buffs per caster: one kind of buff from two casters (armor +20 first, then +10).
{
    const two = () => { const m = monster(); m.addBuff(buff('/buff_uniques/x', '/buff_types/armor', 0, 20, { casterHrid: 'a' }), 0); m.addBuff(buff('/buff_uniques/x', '/buff_types/armor', 0, 10, { casterHrid: 'b' }), 0); return { kept: Object.keys(m.combatBuffs).filter((k) => k.startsWith('/buff_uniques/x')).length, flat: m.getBuffBoost('/buff_types/armor').flatBoost }; };
    check('buffs: both stay and only the strongest applies (+20)', () => { const r = two(); return [r.kept === 2 && r.flat === 20, JSON.stringify(r)]; });
    const casterOf = () => { const p = player(), s = sim([p], [monster()]); const a = new Ability('/abilities/berserk', 30); s.processAbilityBuffEffect(p, a, a.abilityEffects[0]); return Object.values(p.combatBuffs).find((b) => b.uniqueHrid === '/buff_uniques/berserk')?.casterHrid; };
    check('buffs: an ability\'s buff carries its caster', () => casterOf() === 'player1');
}

// 11. A trigger upgrades a weaker buff: Berserk (trigger "Berserk is inactive" on self) while a weaker Berserk is on.
{
    const triggers = (flat) => { const p = player(); p.addBuff(buff('/buff_uniques/berserk', '/buff_types/physical_amplify', 0, flat), 0); const a = new Ability('/abilities/berserk', 30); a.lastUsed = -1e15; return a.shouldTrigger(1e9, p, null, [p], []); };
    check('trigger: a weaker Berserk on lets the cast upgrade it', () => triggers(0.01) === true);
    check('trigger: an equal or stronger Berserk on still holds it', () => triggers(5) === false);
}

// 12. A respawn keeps the buffs
{
    const kept = () => { const p = player(), p2 = player([], 'player2'); const s = sim([p, p2], [monster()]); p.addBuff(buff('/buff_uniques/x', '/buff_types/armor', 0, 10), 0); p.combatDetails.currentHitpoints = 0; s.processPlayerRespawnEvent({ hrid: 'player1' }); return !!p.combatBuffs['/buff_uniques/x']; };
    check('respawn: it keeps them', () => kept() === true);
    // Death takes the player's events off the queue, but not the check that ends a buff still on.
    const ends = () => {
        const p = player(), s = sim([p], [monster()]); const a = new Ability('/abilities/berserk', 30); s.processAbilityBuffEffect(p, a, a.abilityEffects[0]); s.addNextAttackEvent(p);
        s.eventQueue.clearEventsForUnit(p);
        const left = s.eventQueue.minHeap.heapArray.filter((e) => e.source === p).map((e) => e.type);
        const on = Object.values(p.combatBuffs).some((b) => b.uniqueHrid === '/buff_uniques/berserk'); const e = s.eventQueue.getNextEvent();
        if (e) { s.simulationTime = e.time; s.processCheckBuffExpirationEvent(e); }
        return { left, on, off: !Object.values(p.combatBuffs).some((b) => b.uniqueHrid === '/buff_uniques/berserk') };
    };
    check('death: a buff still on ends on time, and nothing else of the player is left', () => { const r = ends(); return [r.on && r.off && r.left.length > 0 && r.left.every((t) => t === 'checkBuffExpiration'), JSON.stringify(r)]; });
}

// 13. Promote keeps the state: a piece at 40 % HP promotes.
{
    const promote = () => {
        const old = monster(1, MONSTER, 1); old.combatDetails.currentHitpoints = Math.floor(old.combatDetails.maxHitpoints * 0.4);
        const s = sim([player()], [old]); const n = withRandom(0, () => s.processAbilityPromoteEffect(old, null, null)); if (!(n.combatDetails.currentHitpoints >= 0)) n.reset(0);
        return { share: n.combatDetails.currentHitpoints / n.combatDetails.maxHitpoints, replaced: s.enemies[0] === n, tier: n.difficultyTier };
    };
    check('promote: the new piece keeps the HP share (40 %) and takes the old one\'s place', () => { const r = promote(); return [Math.abs(r.share - 0.4) < 0.01 && r.replaced && r.tier === 1, JSON.stringify(r)]; });
}

// 14. Threat: a threat buff of +50 %.
{
    const threat = () => { const m = monster(); m.updateCombatDetails(); const base = m.combatDetails.totalThreat; m.addBuff(buff('/buff_uniques/x', '/buff_types/threat', 0.5, 0), 0); return { base, threat: m.combatDetails.combatStats.threat, total: m.combatDetails.totalThreat }; };
    check('threat: base x (1 + ratio), the total the same', () => { const r = threat(); return [near(r.threat, 1.5 * r.base) && near(r.total, 1.5 * r.base), JSON.stringify(r)]; });
}

// 15. The attack interval's floor: +10,000 % attack speed.
{
    const interval = () => { const m = monster(); m.addBuff(buff('/buff_uniques/x', '/buff_types/attack_speed', 100, 0), 0); return m.combatDetails.combatStats.attackInterval; };
    check('attack interval: never below 0.5 s', () => [interval() === 5e8, String(interval())]);
}

// 17. Consistency as a share of the maximum: Consistency G6 (12 %).
{
    const p = player([{ modifier: 'consistency', grade: 6 }]);
    check('consistency: an auto attack\'s minimum is at least 12 % of its maximum, an ability\'s unchanged', () => [near(T.consistencyMinDamage(p, 10, 1000, false), 120) && T.consistencyMinDamage(p, 200, 1000, false) === 200 && T.consistencyMinDamage(p, 10, 1000, true) === 10, String(T.consistencyMinDamage(p, 10, 1000, false))]);
}

// 18. Task Damage: +100 % Task Damage, on a plain monster and on a task monster.
{
    const dmg = (taskDamage, taskMonster) => { const p = player(); p.combatDetails.combatStats.taskDamage = taskDamage; const m = monster(); m.isTaskMonster = taskMonster; return withRandom(0.5, () => CombatUtilities.processAttack(p, m)).damageDone; };
    check('task damage: only on a task monster', () => [dmg(1, false) === dmg(0, false) && dmg(1, true) > dmg(0, true), `${dmg(1, false)} ${dmg(0, false)} ${dmg(1, true)}`]);
}

// 19. Overkill's first target: a stored Overkill and an area ability's second target; life steal with true damage; the mark.
{
    const ae = () => new Ability('/abilities/entangle', 30).abilityEffects[0];
    const AREA = '/abilities/firestorm'; // hits every enemy
    const spentOnSecond = () => { const p = player(); p.overkillStore = { amount: 500, attack: null }; withRandom(0.01, () => CombatUtilities.processAttack(p, monster(), ae(), { firstTargetDone: true })); return p.overkillStore === null; };
    const mark = () => { const p = player(), s = sim([p], [monster(), monster()]); const a = new Ability(AREA, 30); const att = []; withRandom(0.01, () => spy(s, 'processAbilityHit', () => s.processAbilityDamageEffect(p, a, a.abilityEffects[0]))).forEach((c) => att.push(c[4])); return att[0]?.firstTargetDone === true; };
    const steal = () => { const p = player(); p.combatDetails.combatStats.lifeSteal = 1; p.combatDetails.currentHitpoints = 1; p.overkillStore = { amount: 500, attack: null }; const r = withRandom(0.01, () => CombatUtilities.processAttack(p, monster(), null, {})); return { heal: r.lifeStealHeal, hit: r.hitDamageDone, done: r.damageDone }; };
    check('overkill: only the first target may spend it (the ability marks its first); life steal counts the true damage', () => { const st = steal(); return [!spentOnSecond() && mark() && st.done > st.hit && st.heal === Math.floor(st.done), JSON.stringify(st)]; });
}

// 21. Revive: a revive, its heal under the target's max HP.
{
    const caster = () => { const p = player(); p.combatDetails.magicMaxDamage = 250; return p; };
    const revived = (r) => { const p = caster(), dead = player([], 'player2'); dead.combatDetails.currentHitpoints = 0; const ae = new Ability('/abilities/revive', 30).abilityEffects[0]; return withRandom(r, () => CombatUtilities.processRevive(p, ae, dead)); };
    const maxOf = () => { const p = caster(); const ae = new Ability('/abilities/revive', 30).abilityEffects[0]; return (1 + p.combatDetails.combatStats.healingAmplify) * (ae.damageRatio * p.combatDetails.magicMaxDamage + ae.damageFlat); };
    check('revive: it restores its maximum whatever the roll', () => [Math.abs(revived(0.01) - maxOf()) <= 1 && revived(0.01) === revived(0.99), `${revived(0.01)} ${revived(0.99)} of ${maxOf()}`]);
}

// Echo halves the ratios (upstream's Echo): a repeat at half strength, its roll range
// (no crit) and what it deals or heals at either end of that range. Upstream halves the ratios and keeps the "+1" of the minimum whole.
{
    const ECHO = { strength: 0.5 };
    const atEnd = (end, fn) => { const real = CombatUtilities.randomInt; CombatUtilities.randomInt = (a, b) => Math.floor(end === 'min' ? Math.min(a, b) : Math.max(a, b)); try { return fn(); } finally { CombatUtilities.randomInt = real; } };
    const hitEffect = () => new Ability('/abilities/entangle', 30).abilityEffects[0];
    const healEffect = () => new Ability('/abilities/heal', 30).abilityEffects[0];
    const hitRange = (strength) => { const p = player(), m = monster(); return withRandom(0.99, () => spy(CombatUtilities, 'randomInt', () => CombatUtilities.processAttack(p, m, hitEffect(), {}, false, strength === 1 ? null : { strength })))[0]; };
    const dealt = (end, echo = ECHO) => { const p = player(), m = monster(); return atEnd(end, () => withRandom(0.01, () => CombatUtilities.processAttack(p, m, hitEffect(), {}, false, echo).damageDone)); };
    const caster = () => { const p = player(); p.combatDetails.magicMaxDamage = 250; return p; };
    const healRange = (strength) => { const p = caster(), t = player([], 'player2'); t.combatDetails.currentHitpoints = 1; return spy(CombatUtilities, 'randomInt', () => CombatUtilities.processHeal(p, healEffect(), t, strength))[0]; };
    const healed = (end) => { const p = caster(), t = player([], 'player2'); t.combatDetails.currentHitpoints = 1; return atEnd(end, () => CombatUtilities.processHeal(p, healEffect(), t, 0.5)); };
    check('echo ratios: the range has half the maximum and a minimum above half (the +1 whole)', () => { const f = hitRange(1), e = hitRange(0.5); return [near(e[1], f[1] / 2) && e[0] > f[0] / 2 + 0.25 && e[0] < f[0], JSON.stringify({ f, e })]; });
    check('echo ratios: at the top of the range the repeat deals half of a full hit (the ratios are halved once, not the roll again)', () => {
        const full = dealt('max', null), t = dealt('max');
        return [full > 0 && Math.abs(t - full / 2) <= 1 + 0.01 * full, JSON.stringify({ full, t })];
    });
    check('echo ratios: a healing repeat has half the maximum, a minimum above half, and heals its roll', () => { const f = healRange(1), e = healRange(0.5); return [near(e[1], f[1] / 2) && e[0] > f[0] / 2 + 0.25 && healed('max') === Math.floor(e[1]) && healed('min') === Math.floor(e[0]), JSON.stringify({ f, e, max: healed('max'), min: healed('min') })]; });
}

// Buff fix: a buff given per damage dealt (Shield Bash in the test data) keeps that mark, so the engine scales it.
check('buff: a buff given per damage dealt keeps the mark; others have none', () => new Buff(buff('/buff_uniques/x', '/buff_types/armor', 0, 1, { isPerDamageDealt: true })).isPerDamageDealt === true && new Buff(buff('/buff_uniques/x', '/buff_types/armor', 0, 1)).isPerDamageDealt === false);

console.log(failed ? `FAIL ${failed}` : 'PASS: the patch rules of febf252.');
process.exit(failed ? 1 : 0);
