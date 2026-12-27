// Test: the combat engine around a death, a return to life, an interrupted charge and a crowd control (the engine review of 2026-12-26, its
// findings E1 to E7). Each section drives the engine's own event loop with made-up units, and its expectations come from the rule, not the code:
// E1 a dead unit attacks no more; E2 a death is counted once per unit and life.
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
const { default: Zone } = await import(src('zone.js'));
const { default: Ability } = await import(src('ability.js'));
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

console.log(fails ? `FAIL ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
