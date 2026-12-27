// Test: the combat engine around a death, a return to life, an interrupted charge and a crowd control (the engine review of 2026-12-26, its
// findings E1 to E7). Each section drives the engine's own event loop with made-up units, and its expectations come from the rule, not the code:
// E1 a dead unit attacks no more.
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

console.log(fails ? `FAIL ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
