// Test: in a dungeon, damage over time left on the party kills its last player after the wave is cleared and before the next one spawns. The run
// failed: it must not crash (it read the cleared wave's monsters), and it must restart as any wipe does, 3 s later, at wave 1 with the party alive.
// The next wave queued by the clear must not spawn. An ordinary wipe (monsters alive) is the control, with the same expectations.
// Made-up data only. Its lines carry no timestamp of their own: the test loop (run-tests.mjs) stamps every line.
// Usage: node tools/test/run-tests.mjs dungeon-wipe-between-waves        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src/combatsimulator', p)).href;
const { default: CombatSimulator } = await import(src('combatSimulator.js'));
const { default: Player } = await import(src('player.js'));
const { default: Zone } = await import(src('zone.js'));
const { default: CombatStartEvent } = await import(src('events/combatStartEvent.js'));
const { default: DamageOverTimeEvent } = await import(src('events/damageOverTimeEvent.js'));

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const SECOND = 1e9, LETHAL = 1e9;
const dto = (hrid) => ({ hrid, staminaLevel: 100, intelligenceLevel: 30, attackLevel: 30, meleeLevel: 30, defenseLevel: 100, rangedLevel: 1, magicLevel: 1,
    equipment: [], food: [null, null, null], drinks: [null, null, null], abilities: [null, null, null, null, null], houseRooms: {}, achievements: {}, combatStyleHrid: '/combat_styles/smash', debuffOnLevelGap: 0 });

// Two players at the dungeon's second wave; one lethal damage-over-time tick for each unit `doses` names, at its own second after now.
// Runs until 10 s after the last dose and records every wave that spawns.
// `at` is the wave the doses land in: the second, or the dungeon's last.
async function run(doses, last) {
    const realRandom = Math.random, realLog = console.log;
    Math.random = lcg(7); console.log = () => {};   // the engine prints each wipe
    try {
        const zone = new Zone('/actions/combat/chimerical_den', 0);
        const players = ['player1', 'player2'].map((h) => { const p = Player.createFromDTO(dto(h)); p.zoneBuffs = zone.buffs || []; p.extraBuffs = []; return p; });
        const sim = new CombatSimulator(players, zone, null, {});
        sim.reset();
        sim.eventQueue.addEvent(new CombatStartEvent(0));
        const step = () => sim.processEvent(sim.eventQueue.getNextEvent());
        const hit = (unit, seconds) => sim.eventQueue.addEvent(new DamageOverTimeEvent(sim.simulationTime + seconds * SECOND, players[0], unit, LETHAL, 1, 1, '/combat_styles/smash'));
        await step();
        sim.enemies.forEach((e) => hit(e, 0));            // wave 1 is cleared at once
        const at = last ? zone.dungeonSpawnInfo.maxWaves : 2;
        while (sim.enemies) await step();
        if (last) zone.encountersKilled = at;             // wave 1 is cleared: the next wave to spawn is the last one
        while (!sim.enemies || zone.encountersKilled - 1 < at) await step();
        const t0 = sim.simulationTime, wiped = t0 + Math.max(doses.player1, doses.player2) * SECOND;
        if (doses.enemies != null) sim.enemies.forEach((e) => hit(e, doses.enemies));
        players.forEach((p) => hit(p, doses[p.hrid]));
        const waves = [];
        let wave = sim.enemies, clearedBeforeWipe = false, error = null;
        try {
            while (sim.simulationTime < wiped + 5 * SECOND) {
                if (!sim.enemies && sim.simulationTime < wiped) clearedBeforeWipe = true;
                await step();
                if (sim.enemies && sim.enemies !== wave) waves.push({ wave: zone.encountersKilled - 1, after: (sim.simulationTime - wiped) / SECOND, alive: players.filter((p) => p.combatDetails.currentHitpoints > 0).length });
                wave = sim.enemies;
            }
        } catch (e) { error = e; }
        return { at, error, waves, clearedBeforeWipe, failed: zone.dungeonsFailed, completed: zone.dungeonsCompleted, wipes: sim.simResult.wipeEvents.map((w) => w.wave) };
    } finally { Math.random = realRandom; console.log = realLog; }
}

for (const [name, doses, cleared, last = false, completed = 0] of [
    ['a wipe with the monsters alive (control)', { player1: 0.1, player2: 0.2 }, false],
    ['a wipe after the wave is cleared', { enemies: 0.1, player1: 0.2, player2: 1.1 }, true],
    ['a wipe just before the next wave spawns', { enemies: 0.1, player1: 0.2, player2: 3.05 }, true],
    ['a wipe in the last wave, its monsters alive', { player1: 0.1, player2: 0.2 }, false, true],
    ['a wipe after the last wave is cleared', { enemies: 0.1, player1: 0.2, player2: 1.1 }, true, true, 1],
]) {
    const r = await run(doses, last);
    check(!r.error, `${name}: the run goes on`, String(r.error?.stack ?? ''));
    check(r.clearedBeforeWipe === cleared, `${name}: the case is the one named`, String(r.clearedBeforeWipe));
    check(JSON.stringify(r.wipes) === `[${r.at}]`, `${name}: one wipe is recorded, at wave ${r.at}`, JSON.stringify(r.wipes));
    check(r.waves.length === 1 && r.waves[0].wave === 1 && Math.abs(r.waves[0].after - 3) < 1e-6 && r.waves[0].alive === 2, `${name}: the only wave that spawns after it is wave 1, 3 s later, with both players alive`, JSON.stringify(r.waves));
    check(r.failed === 1 - completed && r.completed === completed, `${name}: ${completed ? 'one completed run, none failed' : 'one failed run, none completed'}`, `failed ${r.failed}, completed ${r.completed}`);
}

console.log(fails ? `FAIL ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
