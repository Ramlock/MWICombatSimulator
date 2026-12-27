// Test: the combat engine around a death, a return to life, an interrupted charge and a crowd control (the engine review of 2026-12-26, its
// findings E1 to E7). Each section drives the engine's own event loop with made-up units, and its expectations come from the rule, not the code:
// E1 a dead unit attacks no more; E2 a death is counted once per unit and life; E3 and E7 (its first two points)
// a unit that comes back, by a respawn, a revive or the refill after a completed dungeon, is free of crowd control, keeps its Damage Taken, and its buffs end in time;
// E4 a promoted pawn's new piece has a time alive of its own;
// E5 an interrupted charge spends its cooldown, or not, as the unverified setting says;
// E6 a stunned unit starts no attack before its stun ends; E7 (its other points) no unit stays marked as charging after its cast is dropped;
// a planet keeps its count of fights to the boss when its last enemy dies with the whole party dead;
// a parried Shield Bash gives no armor; M4 of the page review: a monster kind's time alive is that of all its monsters, to the end of each. At the end the same rules are checked after every event of whole runs, planets and a dungeon.
// Made-up data only. Its lines carry no timestamp of their own: the test loop (run-tests.mjs) stamps every line.
// Usage: node tools/test/run-tests.mjs engine-deaths        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src/combatsimulator', p)).href;
const { default: CombatSimulator } = await import(src('combatSimulator.js'));
const { default: Player } = await import(src('player.js'));
const { default: Monster } = await import(src('monster.js'));
const { default: Equipment } = await import(src('equipment.js'));
const { default: Zone } = await import(src('zone.js'));
const { default: Ability } = await import(src('ability.js'));
const { default: StunExpirationEvent } = await import(src('events/stunExpirationEvent.js'));
const { default: SilenceExpirationEvent } = await import(src('events/silenceExpirationEvent.js'));
const { default: BlindExpirationEvent } = await import(src('events/blindExpirationEvent.js'));
const { default: CurseExpirationEvent } = await import(src('events/curseExpirationEvent.js'));
const { default: AwaitCooldownEvent } = await import(src('events/awaitCooldownEvent.js'));
const { UNVERIFIED_RULES } = await import(src('patchRules.js'));
const { killGroups } = await import(src('lootPricing.js'));
const { default: DamageOverTimeEvent } = await import(src('events/damageOverTimeEvent.js'));

let fails = 0;
// Each check catches its own error, so one that throws fails only its own line. fn returns true, or [ok, what was seen].
const check = async (what, fn) => {
    let ok = false, info = '';
    try { const r = await fn(); ok = (Array.isArray(r) ? r[0] : r) === true; if (Array.isArray(r)) info = JSON.stringify(r[1]); } catch (e) { info = 'threw ' + (e?.stack ?? e); }
    console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' ' + info));
    if (!ok) fails++;
};
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
Math.random = lcg(7);
const log = console.log;
const SECOND = 1e9;

// ---- Made-up units, and a fight set up at time 0 as the engine leaves it after a spawn ----
const player = (hrid = 'player1', more = {}) => {
    const p = Player.createFromDTO({ hrid, staminaLevel: 100, intelligenceLevel: 100, attackLevel: 30, meleeLevel: 30, defenseLevel: 100, rangedLevel: 1, magicLevel: 30,
        equipment: [], food: [null, null, null], drinks: [null, null, null], abilities: [null, null, null, null, null], houseRooms: {}, achievements: {}, combatStyleHrid: '/combat_styles/smash', debuffOnLevelGap: 0 });
    p.zoneBuffs = []; p.extraBuffs = more.extraBuffs ?? [];
    p.generatePermanentBuffs(); p.reset();
    return p;
};
const monster = (hrid = '/monsters/fly', hp = 1e7) => { const m = new Monster(hrid, 0, 0); m.reset(0); m.abilities = [null, null, null, null]; m.combatDetails.currentHitpoints = hp; return m; };
const fight = (players, enemies, zone = '/actions/combat/fly') => {
    const s = new CombatSimulator(players, new Zone(zone, 0), null, {});
    s.reset(); s.players = players; s.enemies = enemies; s.enrageBeginTime = 0;
    for (const m of enemies) s.simResult.updateTimeSpentAlive(m.hrid, true, 0);
    return s;
};
const alive = (u) => u.combatDetails.currentHitpoints > 0;
const step = async (s) => { console.log = () => {}; try { const e = s.eventQueue.getNextEvent(); await s.processEvent(e); return e; } finally { console.log = log; } }; // the engine prints each wipe
const runTo = async (s, seconds) => { while (s.eventQueue.minHeap.heapArray.length && s.eventQueue.minHeap.peek().time <= seconds * SECOND) await step(s); s.simulationTime = seconds * SECOND; };
const pending = (s, unit, ...types) => s.eventQueue.minHeap.heapArray.filter((e) => e.source === unit && types.includes(e.type));
const attacks = (s, unit) => pending(s, unit, 'autoAttack', 'abilityCastEndEvent');
const attacksMade = (s, unit) => Object.values(s.simResult.attacks[unit.hrid] ?? {}).flatMap((byAbility) => Object.entries(byAbility)).filter(([kind]) => !/thorn|retaliation/i.test(kind)).flatMap(([, hits]) => Object.values(hits)).reduce((a, b) => a + b, 0);
// A lethal damage-over-time tick on `unit`, `seconds` from now.
const doom = (s, by, unit, seconds) => s.eventQueue.addEvent(new DamageOverTimeEvent(s.simulationTime + seconds * SECOND, by, unit, 1e12, 1, 1, '/combat_styles/smash'));
const sharpen = (u) => { for (const k of Object.keys(u.combatDetails)) if (/AccuracyRating$/.test(k)) u.combatDetails[k] = 1e12; for (const k of Object.keys(u.combatDetails)) if (/MaxDamage$/.test(k)) u.combatDetails[k] = 1e4; }; // its hits land and are large
const thorny = (u) => { Object.assign(u.combatDetails.combatStats, { physicalThorns: 1, elementalThorns: 1 }); u.combatDetails.defensiveMaxDamage = 1e4; };

// ---- E1: a unit killed on its own auto attack ----
for (const [name, build] of [
    ['a monster killed by thorns', () => { const p = player(), dying = monster('/monsters/rat', 1), other = monster(); thorny(p); return { s: fight([p], [dying, other]), dying }; }],
    ['a monster killed by a parry\'s counter', () => { const p = player(), dying = monster('/monsters/rat', 1), other = monster(); sharpen(p); const s = fight([p], [dying, other]); s.checkParry = (targets) => (targets.includes(p) ? p : undefined); return { s, dying }; }],
    ['a player killed by a monster\'s thorns, another player alive', () => { const dying = player(), p2 = player('player2'), m = monster(); dying.combatDetails.currentHitpoints = 1; p2.combatDetails.combatStats.threat = 1e9; thorny(m); return { s: fight([dying, p2], [m]), dying }; }],
]) {
    let s, dying;
    await check(`E1 ${name}: it dies on its own first attack`, async () => { ({ s, dying } = build()); s.addNextAttackEvent(dying); await step(s); return [!alive(dying), dying.combatDetails.currentHitpoints]; });
    await check(`E1 ${name}: no attack or cast is queued for it`, () => [attacks(s, dying).length === 0, attacks(s, dying).map((e) => e.type)]);
    await check(`E1 ${name}: it makes no attack in the next 60 s and stays dead, its one death counted`, async () => {
        const before = attacksMade(s, dying);
        await runTo(s, s.simulationTime / SECOND + 60);
        return [attacksMade(s, dying) === before && !alive(dying) && s.simResult.deaths[dying.hrid] === 1, { before, after: attacksMade(s, dying), deaths: s.simResult.deaths[dying.hrid] }];
    });
}
await check('E1 control: the living monster beside it goes on attacking', async () => {
    const p = player(), dying = monster('/monsters/rat', 1), other = monster(); p.combatDetails.currentHitpoints = p.combatDetails.maxHitpoints = 1e7; thorny(p);
    const s = fight([p], [dying, other]); other.combatDetails.combatStats.physicalThorns = 0;
    s.addNextAttackEvent(dying); s.addNextAttackEvent(other); await runTo(s, 60);
    return [alive(other) && attacksMade(s, other) >= 5, { made: attacksMade(s, other), hp: other.combatDetails.currentHitpoints }];
});

// ---- E2: one death per unit and life ----
const kills = (s, m) => killGroups(s.simResult, 'player1').reduce((sum, g) => sum + (g.deaths[m.hrid] ?? 0), 0);
await check('E2 a monster killed by a parry\'s counter during its ability: one death, one kill to price, one time alive', () => {
    const p = player(), dying = monster('/monsters/rat', 1), other = monster(); sharpen(p);
    const s = fight([p], [dying, other]); s.checkParry = (targets) => (targets.includes(p) ? p : undefined); s.simulationTime = 7 * SECOND;
    s.tryUseAbility(dying, new Ability('/abilities/entangle', 1));
    const time = s.simResult.timeSpentAlive.find((e) => e.name === dying.hrid);
    return [!alive(dying) && s.simResult.deaths[dying.hrid] === 1 && kills(s, dying) === 1 && time.count === 1 && time.timeSpentAlive === 7 * SECOND, { deaths: s.simResult.deaths, kills: kills(s, dying), time }];
});
await check('E2 control: two monsters of one kind that die are two deaths', async () => {
    const p = player(), a = monster('/monsters/rat'), b = monster('/monsters/rat'), other = monster(), s = fight([p], [a, b, other]);
    doom(s, p, a, 1); doom(s, p, b, 2); await runTo(s, 3);
    return [s.simResult.deaths[a.hrid] === 2 && kills(s, a) === 2, s.simResult.deaths];
});
const revive = new Ability('/abilities/revive', 1);
await check('E2 a player that dies again after a respawn is counted again', async () => {
    const p = player(), p2 = player('player2'), m = monster(), s = fight([p, p2], [m]);
    doom(s, m, p, 1); await runTo(s, 2); const back = []; await runTo(s, 152); back.push(alive(p)); doom(s, m, p, 1); await runTo(s, 154);
    return [back[0] && !alive(p) && s.simResult.deaths.player1 === 2, { back, deaths: s.simResult.deaths }];
});
await check('E2 a player that dies again after a revive is counted again', async () => {
    const p = player(), healer = player('player2'), m = monster(), s = fight([p, healer], [m]);
    doom(s, m, p, 1); await runTo(s, 2); s.tryUseAbility(healer, revive); const back = alive(p); doom(s, m, p, 1); await runTo(s, 4);
    return [back && !alive(p) && s.simResult.deaths.player1 === 2, { back, deaths: s.simResult.deaths }];
});
// A dungeon whose last wave falls at 10 s, `before` run on its players first; the next run's first wave spawns 3 s later.
const DUNGEON = '/actions/combat/chimerical_den';
const completeDungeon = async (before) => {
    const p = player(), p2 = player('player2'), m = monster('/monsters/fly', 1e7), s = fight([p, p2], [m], DUNGEON);
    s.zone.encountersKilled = s.zone.dungeonSpawnInfo.maxWaves + 1; s.simResult.updateTimeSpentAlive('#' + s.zone.dungeonSpawnInfo.maxWaves, true, 0);
    before(s, p, p2, m); doom(s, m, p2, 5); doom(s, p, m, 10);
    await runTo(s, 13);
    return { s, p, p2 };
};
await check('E2 a player that dies again in the run after a completed one is counted again', async () => {
    const { s, p, p2 } = await completeDungeon(() => {}); const back = alive(p2) && s.zone.dungeonsCompleted === 1;
    doom(s, p, p2, 0); await runTo(s, 13);
    return [back && !alive(p2) && s.simResult.deaths.player2 === 2, { back, deaths: s.simResult.deaths }];
});

// ---- E3 and E7, points 1 and 2: every way back to life ----
// A stun, silence and blind as the engine gives them: the flag, and the event that ends it `seconds` from now.
const control = (s, u, seconds) => { const t = s.simulationTime + seconds * SECOND; u.isStunned = u.isSilenced = u.isBlinded = true; for (const E of [StunExpirationEvent, SilenceExpirationEvent, BlindExpirationEvent]) s.eventQueue.addEvent(new E(t, u)); };
const controlled = (u) => u.isStunned || u.isSilenced || u.isBlinded || u.isCharged;
const DAMAGE_TAKEN = [{ uniqueHrid: '/buff_uniques/t_dt', typeHrid: '/buff_types/damage_taken', flatBoost: 0.05, ratioBoost: 0, flatBoostLevelBonus: 0, ratioBoostLevelBonus: 0, duration: 0 }];
// Curse (15 s) as the engine gives it at `now`: the buff, and its own end event with the stack count.
const curse = (s, u) => { u.addBuff({ uniqueHrid: '/buff_uniques/curse', typeHrid: '/buff_types/damage_taken', ratioBoost: 0, flatBoost: 0.1, duration: 15 * SECOND }, s.simulationTime); s.eventQueue.addEvent(new CurseExpirationEvent(s.simulationTime + 15 * SECOND, 0, u)); };
const taken = (u) => Math.round(u.combatDetails.combatStats.damageTaken * 1e6) / 1e6;
// Each way: p2, with +0.05 Damage Taken from a line of its own, is controlled at 0 s for 60 s, dies at 5 s and is back at `at` s.
const WAYS = {
    'a respawn': async (before) => { const p = player(), p2 = player('player2', { extraBuffs: DAMAGE_TAKEN }), m = monster(), s = fight([p, p2], [m]); before(s, p2); doom(s, m, p2, 5); await runTo(s, 155); return { s, p2 }; },
    'a revive': async (before) => { const p = player(), p2 = player('player2', { extraBuffs: DAMAGE_TAKEN }), m = monster(), s = fight([p, p2], [m]); before(s, p2); doom(s, m, p2, 5); await runTo(s, 6); s.tryUseAbility(p, revive); return { s, p2 }; },
    'the refill after a completed dungeon': async (before) => {
        const p = player(), p2 = player('player2', { extraBuffs: DAMAGE_TAKEN }), m = monster(), s = fight([p, p2], [m], DUNGEON);
        s.zone.encountersKilled = s.zone.dungeonSpawnInfo.maxWaves + 1; s.simResult.updateTimeSpentAlive('#' + s.zone.dungeonSpawnInfo.maxWaves, true, 0);
        before(s, p2); doom(s, m, p2, 5); doom(s, p, m, 7); await runTo(s, 10); return { s, p2 };
    },
};
for (const [way, back] of Object.entries(WAYS)) {
    await check(`E3 ${way}: a player that died stunned, silenced and blinded is free of all three, at full mana, and attacks`, async () => {
        const { s, p2 } = await back((s, p2) => { control(s, p2, 60); p2.combatDetails.currentManapoints = 0; });
        const seen = { alive: alive(p2), controlled: controlled(p2), mana: p2.combatDetails.currentManapoints, max: p2.combatDetails.maxManapoints, queued: attacks(s, p2).length };
        return [seen.alive && !seen.controlled && seen.mana === seen.max && seen.queued === 1, seen];
    });
    await check(`E7 ${way}: Damage Taken from the player's own gear or buffs still counts`, async () => { const { p2 } = await back(() => {}); return [alive(p2) && taken(p2) === 0.05, taken(p2)]; });
}
await check('E3 control: a living player keeps its stun through the refill, and it ends in time', async () => {
    const { s, p } = await completeDungeon((s, p) => { control(s, p, 15); });
    const during = p.isStunned && p.isSilenced && p.isBlinded; await runTo(s, 15);
    return [during && !controlled(p), { during, after: controlled(p) }];
});
await check('E7 a Curse that ran out while the player was dead is gone at the respawn', async () => { const { p2 } = await WAYS['a respawn'](curse); return [alive(p2) && taken(p2) === 0.05, taken(p2)]; });
await check('E7 a Curse still running at a revive counts, and ends 15 s after it was given', async () => {
    const { s, p2 } = await WAYS['a revive'](curse); const during = taken(p2); await runTo(s, 14.9); const late = taken(p2); await runTo(s, 15);
    return [alive(p2) && during === 0.15 && late === 0.15 && taken(p2) === 0.05, { during, late, after: taken(p2) }];
});

// ---- E4: a promoted pawn ----
const promote = (s, pawn) => { s.tryUseAbility(pawn, new Ability('/abilities/promote', 1)); return s.enemies[0]; };
await check('E4 a pawn promoted at 40 s whose new piece, of a kind not seen before, dies at 50 s: the run goes on, 40 s and 10 s alive', async () => {
    const p = player(), pawn = monster('/monsters/enchanted_pawn'), other = monster(), s = fight([p], [pawn, other]);
    s.simulationTime = 40 * SECOND; const piece = promote(s, pawn); doom(s, p, piece, 10); await runTo(s, 51);
    const time = (m) => (s.simResult.timeSpentAlive.find((e) => e.name === m.hrid)?.timeSpentAlive ?? NaN) / SECOND;
    return [piece !== pawn && !alive(piece) && time(pawn) === 40 && time(piece) === 10 && s.simResult.deaths[piece.hrid] === 1 && !s.simResult.deaths[pawn.hrid], { piece: piece.hrid, pawn: time(pawn), alive: time(piece), deaths: s.simResult.deaths }];
});
await check('E4 the same when the kind was there earlier in the run: only its new life counts from the promotion', async () => {
    const p = player(), pawn = monster('/monsters/enchanted_pawn'), other = monster(), s = fight([p], [pawn, other]);
    for (const kind of ['rook', 'knight', 'bishop']) { s.simResult.updateTimeSpentAlive('/monsters/enchanted_' + kind, true, 0); s.simResult.updateTimeSpentAlive('/monsters/enchanted_' + kind, false, 5 * SECOND); }
    s.simulationTime = 40 * SECOND; const piece = promote(s, pawn); doom(s, p, piece, 10); await runTo(s, 51);
    const time = s.simResult.timeSpentAlive.find((e) => e.name === piece.hrid).timeSpentAlive / SECOND;
    return [time === 15, time];
});

// ---- M4 (the page review of 2026-12-26): time alive, per monster and to its end ----
const timeAlive = (s, hrid) => (s.simResult.timeSpentAlive.find((e) => e.name === hrid)?.timeSpentAlive ?? 0) / SECOND;
await check('M4 a pawn promoted at 40 s beside a rook alive since 0 s, both dead at 50 s: the rooks lived 60 s together', async () => {
    const p = player(), pawn = monster('/monsters/enchanted_pawn'), rook = monster('/monsters/enchanted_rook'), other = monster(), s = fight([p], [pawn, rook, other]);
    s.simulationTime = 40 * SECOND; const random = Math.random; Math.random = () => 0; const piece = promote(s, pawn); Math.random = random;
    doom(s, p, piece, 10); doom(s, p, rook, 10); await runTo(s, 51);
    return [piece.hrid === rook.hrid && timeAlive(s, rook.hrid) === 60, { piece: piece.hrid, alive: timeAlive(s, rook.hrid) }];
});

// ---- E5: an interrupted charge, with the setting on and off ----
const withSetting = async (value, fn) => { const was = UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN; UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN = value; try { return await fn(); } finally { UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN = was; } };
// A player starts Dragonbreath (cooldown 20 s) at 0 s; `interrupt` happens at 2 s; when the next charge starts, in seconds.
const nextCharge = async (interrupt) => {
    const p = player(), healer = player('player2'), m = monster(), breath = new Ability('/abilities/dragonbreath', 1);
    p.abilities = [breath, null, null, null, null];
    const s = fight([p, healer], [m]); m.combatDetails.combatStats.abilityHaste = 0;
    p.combatDetails.currentHitpoints = p.combatDetails.maxHitpoints = 1e7;
    s.addNextAttackEvent(p); const charging = p.isCharged && pending(s, p, 'abilityCastEndEvent').length === 1;
    await runTo(s, 2); await interrupt(s, p, m, healer);
    const stopped = !p.isCharged && pending(s, p, 'abilityCastEndEvent').length === 0;
    while (s.simulationTime < 60 * SECOND && !pending(s, p, 'abilityCastEndEvent').length) await step(s);
    return { charging, stopped, at: s.simulationTime / SECOND, interval: p.combatDetails.combatStats.attackInterval / SECOND };
};
// A hit of the monster that lands with this crowd control for 3 s.
const hitWith = (kind) => (s, p, m) => {
    const ability = new Ability('/abilities/entangle', 1), effect = { ...ability.abilityEffects[0], stunChance: 0, silenceChance: 0, blindChance: 0, damageOverTimeRatio: 0, [kind + 'Chance']: 1e9, [kind + 'Duration']: 3 * SECOND };
    for (const k of Object.keys(m.combatDetails)) if (/AccuracyRating$/.test(k)) m.combatDetails[k] = 1e12;
    s.processAbilityHit(m, ability, effect, p, {});
};
for (const [name, interrupt, freeAt] of [
    ['a stun', hitWith('stun'), 5],
    ['a silence', hitWith('silence'), 5],
]) {
    await check(`E5 ${name}, setting off: the charge is ready again as soon as the player may act`, () => withSetting(false, async () => { const r = await nextCharge(interrupt); return [r.charging && r.stopped && r.at >= freeAt && r.at < freeAt + r.interval + 0.001, r]; }));
    await check(`E5 ${name}, setting on: the cooldown counts from the charge's start`, () => withSetting(true, async () => { const r = await nextCharge(interrupt); return [r.charging && r.stopped && r.at >= 20 && r.at < 20 + r.interval + 0.001, r]; }));
}
const dieAndRevive = async (s, p, m, healer) => { doom(s, m, p, 0); await runTo(s, 2); s.simulationTime = 3 * SECOND; const back = s.addNextAttackEvent; s.addNextAttackEvent = () => {}; s.processAbilityReviveEffect(healer, revive, revive.abilityEffects[0]); s.addNextAttackEvent = back; s.eventQueue.addEvent(new AwaitCooldownEvent(4 * SECOND, p)); };
await check('E5 its caster\'s death and a revive, setting off: the charge is ready again', () => withSetting(false, async () => { const r = await nextCharge(dieAndRevive); return [r.charging && r.stopped && r.at === 4, r]; }));
await check('E5 its caster\'s death and a revive, setting on: the cooldown counts from the charge\'s start', () => withSetting(true, async () => { const r = await nextCharge(dieAndRevive); return [r.charging && r.stopped && r.at >= 20 && r.at < 20 + r.interval + 0.001, r]; }));
await check('E5 control: a charge that ends spends its cooldown with the setting off too', () => withSetting(false, async () => { const r = await nextCharge(async (s) => { await runTo(s, 5.001); }); return [r.charging && r.stopped && r.at >= 20 && r.at < 20 + r.interval + 0.001, r]; }));

// ---- E6: a stunned unit ----
await check('E6 a monster whose blind ends during its stun starts its attack when the stun ends, not before', async () => {
    const p = player(), m = monster(), s = fight([p], [m]);
    m.isBlinded = true; s.eventQueue.addEvent(new BlindExpirationEvent(5 * SECOND, m)); m.isStunned = true; s.eventQueue.addEvent(new StunExpirationEvent(7 * SECOND, m));
    await runTo(s, 5); const during = attacks(s, m).length; await runTo(s, 7); const after = attacks(s, m).map((e) => e.time / SECOND), interval = m.combatDetails.combatStats.attackInterval / SECOND;
    return [during === 0 && after.length === 1 && Math.abs(after[0] - 7 - interval) < 1e-9, { during, after, interval }];
});
await check('E6 a stunned player marked out of mana starts no attack when it gains mana', async () => {
    const p = player(), m = monster(), s = fight([p], [m]);
    p.isOutOfMana = true; p.isStunned = true; s.eventQueue.addEvent(new StunExpirationEvent(3 * SECOND, p)); s.eventQueue.addEvent(new AwaitCooldownEvent(1 * SECOND, p));
    await runTo(s, 1); const during = attacks(s, p).length; await runTo(s, 3);
    return [during === 0 && attacks(s, p).length === 1, { during, after: attacks(s, p).length }];
});

// ---- E7, point 3: a charge dropped with every cast ----
await check('E7 a monster that was charging when the whole party died (planet) is no longer marked as charging', async () => {
    const p = player(), m = monster(), s = fight([p], [m]); m.abilities = [new Ability('/abilities/dragonbreath', 1), null, null, null]; m.combatDetails.currentManapoints = 1e6;
    s.addNextAttackEvent(m); const before = m.isCharged; doom(s, m, p, 1); await runTo(s, 2);
    return [before && !m.isCharged && attacks(s, m).length === 0, { before, after: m.isCharged }];
});
await check('E7 a player whose charge is dropped by a new fight is no longer marked as charging', async () => {
    const p = player(), m = monster(), s = fight([p], [m]); p.abilities = [new Ability('/abilities/dragonbreath', 1), null, null, null, null];
    s.addNextAttackEvent(p); const before = p.isCharged; doom(s, p, m, 1); await runTo(s, 4);
    return [before && !!s.enemies && !p.isCharged && pending(s, p, 'abilityCastEndEvent').length === 0, { before, after: p.isCharged }];
});

// ---- E7, point 4: the fights to the boss ----
await check('E7 the last enemy of a planet fight dies while the party is dead: the count to the boss goes on', async () => {
    const p = player(), m = monster(), s = fight([p], [m]); s.zone.encountersKilled = 5;
    doom(s, m, p, 1); doom(s, p, m, 2); await runTo(s, 5);
    return [!!s.enemies && s.zone.encountersKilled === 6 && s.zone.dungeonsFailed === 0, { next: s.zone.encountersKilled, failed: s.zone.dungeonsFailed }];
});

// ---- E7, point 5: Shield Bash ----
await check('E7 a monster\'s Shield Bash that is parried gives it no armor from its hit before', () => {
    const p = player(), m = monster(), s = fight([p], [m]), bash = new Ability('/abilities/shield_bash', 1);
    p.combatDetails.currentHitpoints = p.combatDetails.maxHitpoints = 1e7; sharpen(m); m.combatDetails.currentManapoints = 1e6;
    const gained = (seconds, parry) => { s.simulationTime = seconds * SECOND; m.removeExpiredBuffs(s.simulationTime); s.checkParry = (targets) => (parry && targets.includes(p) ? p : undefined); const armor = m.combatDetails.totalArmor; s.tryUseAbility(m, bash); return m.combatDetails.totalArmor - armor; };
    const hit = gained(1, false), parried = gained(30, true);
    return [hit > 0 && parried === 0, { hit, parried }];
});

// ---- The rules over whole runs: a made-up party with thorns, retaliation, parry, life steal, stuns, a charge and a revive ----
const boost = (type, flatBoost) => ({ uniqueHrid: '/buff_uniques/t_' + type, typeHrid: '/buff_types/' + type, flatBoost, ratioBoost: 0, flatBoostLevelBonus: 0, ratioBoostLevelBonus: 0, duration: 0 });
const sweepPlayer = (hrid, level, weapon, abilities, buffs) => {
    const p = Player.createFromDTO({ hrid, staminaLevel: level, intelligenceLevel: 400, attackLevel: level, meleeLevel: level, defenseLevel: level, rangedLevel: level, magicLevel: level,
        equipment: [], food: [null, null, null], drinks: [null, null, null], abilities: [null, null, null, null, null], houseRooms: {}, achievements: {}, debuffOnLevelGap: 0 });
    p.equipment['/equipment_types/main_hand'] = new Equipment('/items/' + weapon, 0);
    p.abilities = [...abilities.map((a) => new Ability('/abilities/' + a, 50)), null, null, null, null, null].slice(0, 5);
    p.extraBuffs = buffs; return p;
};
const RULES = {
    'a dead unit has no attack or cast queued': (s, u) => alive(u) || attacks(s, u).length === 0,
    'a stunned unit has no attack or cast queued': (s, u) => !alive(u) || !u.isStunned || attacks(s, u).length === 0,
    'a stun, silence or blind always has an end queued': (s, u) => !alive(u) || [['isStunned', 'stunExpiration'], ['isSilenced', 'silenceExpiration'], ['isBlinded', 'blindExpiration']].every(([flag, type]) => !u[flag] || s.eventQueue.minHeap.heapArray.some((e) => e.source === u && e.type.toLowerCase().includes(type.toLowerCase()))),
    'a unit is marked as charging only while its charge is queued': (s, u) => !alive(u) || !u.isCharged || pending(s, u, 'abilityCastEndEvent').some((e) => e.ability.isCharged),
};
for (const [zoneName, tier, level, seconds] of [['enchanted_fortress', 0, 180, 7200], ['dragon_planet', 0, 150, 7200], ['chimerical_den', 1, 130, 7200], ['twilight_zone', 2, 150, 7200]]) {
    Math.random = lcg(11);
    const zone = new Zone('/actions/combat/' + zoneName, tier), buffs = [boost('physical_thorns', 0.6), boost('elemental_thorns', 0.6), boost('retaliation', 0.3), boost('life_steal', 0.01)];
    const party = [sweepPlayer('player1', level, 'regal_sword', ['dragonbreath', 'shield_bash'], buffs), sweepPlayer('player2', level, 'blooming_trident', ['revive', 'entangle'], buffs), sweepPlayer('player3', level, 'regal_sword', ['shield_bash'], buffs)];
    for (const p of party) p.zoneBuffs = zone.buffs || [];
    const s = new CombatSimulator(party, zone, null, {}), broken = {}, seen = { stun: 0, silence: 0, blind: 0, charge: 0 };
    let deaths = 0, revives = 0, error = null, events = 0, last = 0, living = []; const lived = {}, survivors = { wipe: 0, end: 0 };
    const wasDead = new Map();
    const watch = () => {
        events++;
        for (const u of [...party, ...(s.enemies ?? [])]) {
            for (const [rule, holds] of Object.entries(RULES)) if (!holds(s, u)) broken[rule] = (broken[rule] ?? 0) + 1;
            seen.stun += u.isStunned; seen.silence += u.isSilenced; seen.blind += u.isBlinded; seen.charge += u.isCharged;
        }
        for (const p of party) { const dead = !alive(p); if (dead && !wasDead.get(p)) deaths++; if (!dead && wasDead.get(p)) revives++; wasDead.set(p, dead); }
    };
    // The enemies alive between two events lived that long; one that goes without dying went with a wipe or at the end of the run.
    const watchTime = () => {
        for (const m of living) lived[m.hrid] = (lived[m.hrid] ?? 0) + s.simulationTime - last;
        if (!s.enemies && living.some(alive)) survivors.wipe++;
        living = (s.enemies ?? []).filter(alive); last = s.simulationTime;
    };
    const process = s.processEvent; s.processEvent = async function (e) { await process.call(this, e); watch(); watchTime(); };
    console.log = () => {}; try { await s.simulate(seconds * SECOND); } catch (e) { error = String(e?.stack ?? e); } finally { console.log = log; }
    const r = s.simResult, info = { events, playerDeaths: deaths, back: revives, seen, reflected: Object.values(r.attacks).some((t) => Object.values(t).some((a) => Object.keys(a).some((k) => /thorn/i.test(k)))), parried: Object.values(r.attacks).some((t) => Object.values(t).some((a) => a.parry)) };
    await check(`sweep ${zoneName} T${tier}: the run ends without an error, and has deaths, returns, crowd control, thorns and parries to test`, () => [!error && deaths > 0 && revives > 0 && seen.stun + seen.silence + seen.blind > 0 && info.reflected && info.parried, { error, ...info }]);
    for (const rule of Object.keys(RULES)) await check(`sweep ${zoneName} T${tier}: ${rule}, after every event`, () => [!broken[rule], `${broken[rule]} times in ${events} events`]);
    survivors.end = living.length;
    await check(`M4 sweep ${zoneName} T${tier}: each monster kind's time alive is that of all its monsters, the ones alive at a wipe or the end included`, () => {
        const counted = Object.fromEntries(r.timeSpentAlive.filter((e) => !e.name.startsWith('#')).map((e) => [e.name, e.timeSpentAlive]));
        const off = Object.keys({ ...lived, ...counted }).filter((k) => Math.abs((lived[k] ?? 0) - (counted[k] ?? 0)) > 1e-6 * SECOND);
        return [off.length === 0 && survivors.wipe + survivors.end > 0, { off: off.map((k) => [k, lived[k] / SECOND, counted[k] / SECOND]), survivors }];
    });
    await check(`sweep ${zoneName} T${tier}: each player death is counted once`, () => { const counted = party.reduce((n, p) => n + (r.deaths[p.hrid] ?? 0), 0); return [counted === deaths, { counted, deaths }]; });
    if (globalThis.process.argv.includes('--verbose')) console.log('     ' + zoneName, JSON.stringify(info));
}

// ---- M4: a Labyrinth ----
const { default: Labyrinth } = await import(src('labyrinth.js')), LABYRINTH_MONSTER = 'cyclops';
for (const [name, level, room, kind] of [['a monster that outlives each attempt', 100, 400, 'lost'], ['a monster the player always kills', 200, 20, 'won']]) {
    await check(`M4 ${name} in the Labyrinth: its time alive is the time of the attempts`, async () => {
        Math.random = lcg(5);
        const p = sweepPlayer('player1', level, 'regal_sword', [], []); p.zoneBuffs = [];
        const s = new CombatSimulator([p], null, new Labyrinth('/monsters/' + LABYRINTH_MONSTER, room, []), {});
        let last = 0, up = false, lived = 0; const process = s.processEvent;
        s.processEvent = async function (e) { await process.call(this, e); if (up) lived += s.simulationTime - last; up = (s.enemies ?? []).some(alive); last = s.simulationTime; };
        console.log = () => {}; let r; try { r = await s.simulate(1800 * SECOND); } finally { console.log = log; }
        const won = r.encounters, counted = r.timeSpentAlive.find((e) => e.name === '/monsters/' + LABYRINTH_MONSTER)?.timeSpentAlive;
        return [r.labyAttemptCount > 1 && (kind === 'won' ? won > 1 : won === 0) && Math.abs(counted - lived) < 1e-6 * SECOND && counted > 0, { attempts: r.labyAttemptCount, won, counted: counted / SECOND, lived: lived / SECOND }];
    });
}

console.log(fails ? `FAIL ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
