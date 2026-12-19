// Test: a stop asked for while the search's own process does long work ends the search there (core.mjs breathe, node-shell.mjs createBreather). The
// runner's 'stop' is an IPC message: the event loop reads it, and awaited promises alone never give the loop a turn, so a Stop pressed during the need
// runs or while a resumed search replayed its record waited for all of it. A timer stands for the message here.
// Usage: node tools/test/run-tests.mjs whatif-stop-latency.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${ok || !detail ? '' : ' -- ' + detail}`); if (!ok) failed++; };
const shell = await imp('tools/whatif/node-shell.mjs');
const breathe = shell.createBreather?.();
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
const E = await imp('tools/whatif/engine.mjs');

// 1. A resumed search's replay: a full short search, then the same one on its records, stopped as soon as the event loop turns.
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), short = { 'max-steps': 0, 'max-rounds': 10 };
const full = await runSynthetic(scenario, short);
check(full.outcome.stopped === false && full.records.length > 100, 'the first search ends by itself', `${full.records.length} runs`);
let asked = 0;
const again = await runSynthetic(scenario, short, { records: full.records, aux: full.aux, breathe, onStart: (stop) => setTimeout(() => { stop.requested = true; asked = performance.now(); }, 100) });
const waited = Math.round(performance.now() - asked);
check(again.outcome.stopped === true && again.result.stoppedBy === 'stop request', 'a stop during the replay ends the search during the replay', `stopped: ${again.outcome.stopped}`);
check(asked > 0 && waited < 1000, 'the search ends within 1 s of that stop', `${waited} ms`);
console.log(`replay: ended ${waited} ms after the stop`);

// 2. The need runs (the engine in the search's own process): the stop is seen inside a run, not after the last one.
const generic = (name) => ({
    name, guildCombatBuffLevels: {}, achievements: {}, houseRooms: {}, triggerMap: {},
    player: { staminaLevel: 40, intelligenceLevel: 40, attackLevel: 40, meleeLevel: 40, defenseLevel: 40, rangedLevel: 40, magicLevel: 40, equipment: [{ itemLocationHrid: '/item_locations/main_hand', itemHrid: '/items/cheese_sword', enhancementLevel: 0 }] },
    abilities: [null, null, null, null, null], food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] },
});
let hit = false, ended = null;
const opts = { setups: [generic('Alpha'), generic('Beta')], zone: '/actions/combat/fly', tier: 0, seeds: [1, 2, 3], hours: 20 };
setTimeout(() => { hit = true; }, 0);
try { await E.measureNeed({ ...opts, breathe: async () => { await breathe?.(); if (hit) throw new Error('stop seen'); } }); ended = 'ran to its end'; } catch (e) { ended = e.message; }
check(ended === 'stop seen', 'a stop during the need runs is seen inside them', ended);
const plain = await E.measureNeed(opts), breathed = await E.measureNeed({ ...opts, breathe: async () => { await breathe?.(); } });
check(JSON.stringify(plain) === JSON.stringify(breathed), 'the need runs give the same figures with and without the turns');

// 3. The report of a stop: a replay never overwrites the fuller report of the stop before; any other stop writes its own.
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-stop-'));
try {
    const sink = shell.createNodeSink(tmp), read = () => JSON.parse(readFileSync(path.join(tmp, 'partial.json'), 'utf8')).n;
    sink.stopped({ n: 1 }, { replay: true }); check(read() === 1, 'a replay with no report there writes its own');
    sink.stopped({ n: 2 }, { replay: false }); check(read() === 2, 'a stop after new runs writes its report');
    sink.stopped({ n: 3 }, { replay: true }); check(read() === 2, 'a stop during a replay keeps the report of the stop before');
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
