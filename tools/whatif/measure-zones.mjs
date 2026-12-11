// Throughput of the what-if engine (runParty) over every place the page's "Sim All Zones" runs (non-dungeon combat zones with
// maxSpawnCount > 1, every tier 0..maxDifficulty), one run per place, on a pool of os.availableParallelism() worker threads.
// Usage: node tools/whatif/measure-zones.mjs <group-export.json> <hours> [--solo] [--limit n]
// Prints wall seconds, sim hours, summed thread busy seconds, cores busy and sim h per wall hour. No player data is printed.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (isMainThread) {
    const [file, hoursArg, ...rest] = process.argv.slice(2);
    const hours = Number(hoursArg);
    const solo = rest.includes('--solo');
    const li = rest.indexOf('--limit');
    const exp = JSON.parse(readFileSync(file, 'utf8'));
    // A group export (1-based player slots in `selected`) or a runner request.json (`setups` array).
    const sel = exp.selected || Object.keys(exp).filter((k) => /^\d+$/.test(k)).map(Number);
    let setups = (Array.isArray(exp.setups) ? exp.setups : sel.map((i) => exp[String(i)])).filter(Boolean).map((s, i) => ({ ...s, name: 'P' + (i + 1) }));
    if (solo) setups = setups.slice(0, 1);
    const { gameMap } = await import('./gameData.mjs');
    const actions = Object.values(gameMap('actionDetailMap')).filter((a) => a.type === '/action_types/combat' && a.category !== '/action_categories/combat/dungeons' && a.combatZoneInfo.fightInfo.randomSpawnInfo.maxSpawnCount > 1).sort((a, b) => a.sortIndex - b.sortIndex);
    let tasks = actions.flatMap((a) => Array.from({ length: (a.maxDifficulty || 0) + 1 }, (_, t) => ({ zone: a.hrid, tier: t })));
    if (li >= 0) tasks = tasks.slice(0, Number(rest[li + 1]));
    const n = Math.min(os.availableParallelism(), tasks.length);
    const queue = [...tasks];
    const per = [];
    const t0 = Date.now();
    await Promise.all(Array.from({ length: n }, () => new Promise((resolve, reject) => {
        const w = new Worker(fileURLToPath(import.meta.url), { workerData: { setups, hours } });
        const next = () => { const t = queue.shift(); if (!t) { w.terminate(); resolve(); } else w.postMessage(t); };
        w.on('message', (m) => { per.push(m); next(); });
        w.on('error', reject);
        next();
    })));
    const wall = (Date.now() - t0) / 1000;
    const busy = per.reduce((s, m) => s + m.wallSeconds, 0);
    const simH = per.length * hours;
    per.sort((a, b) => b.wallSeconds - a.wallSeconds);
    console.log(JSON.stringify({ players: setups.length, places: per.length, hours, threads: n, wallSeconds: wall, simHours: simH, busySeconds: +busy.toFixed(1), coresBusy: +(busy / wall).toFixed(2), simHoursPerWallHour: Math.round(simH / wall * 3600), coreSecondsPerSimHour: +(busy / simH).toFixed(4), slowest: per.slice(0, 5).map((m) => `${m.zone.split('/').pop()} T${m.tier} ${m.wallSeconds}s ${Math.round(m.eph)} enc/h`), fastest: per.slice(-3).map((m) => `${m.zone.split('/').pop()} T${m.tier} ${m.wallSeconds}s ${Math.round(m.eph)} enc/h`) }, null, 1));
} else {
    const { runParty } = await import('./engine.mjs');
    parentPort.on('message', async (t) => {
        const r = await runParty({ setups: workerData.setups, seed: 1, checkpoints: [workerData.hours], tier: t.tier, zone: t.zone });
        parentPort.postMessage({ ...t, wallSeconds: r.wallSeconds, eph: r.checkpoints[0].encountersPerHour });
    });
}
