// Test: the separate random streams of tools/whatif/engine.mjs (installStreams, a harness-only prototype behind `opts.streams`): in an encounter each player
// and each enemy draws from a stream of its own, so what one unit rolls does not depend on how often another one rolled before it. On a hand-made fight.
// Usage: node tools/test/run-tests.mjs whatif-streams.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs'; // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { installStreams } = await import(pathToFileURL(path.join(root, 'tools/whatif/engine.mjs')).href);
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

// Plays the units' events in the order given, one roll each, and gives every unit's rolls.
const units = { p1: { hrid: 'player1' }, p2: { hrid: 'player2' }, e1: { hrid: '/monsters/fly' }, e2: { hrid: '/monsters/fly' } };
function play(order) {
    const rolls = {}, random = Math.random;
    const sim = { enemies: [units.e1, units.e2], processEvent: (event) => { (rolls[event.who] ??= []).push(Math.random()); } }, zone = { getRandomEncounter: () => [] };
    try {
        installStreams(sim, zone, 7);
        zone.getRandomEncounter();
        for (const who of order) sim.processEvent({ who, source: units[who] });
    } finally { Math.random = random; }
    return rolls;
}
const plain = play(['p1', 'p2', 'e1', 'e2', 'p1', 'p2']), busy = play(['p1', 'p1', 'p1', 'e1', 'p2', 'e2', 'e2', 'p2']);
const same = (who, n) => JSON.stringify(plain[who].slice(0, n)) === JSON.stringify(busy[who].slice(0, n));
check('a player\'s rolls do not depend on another player\'s', same('p2', 2) && same('p1', 2), JSON.stringify([plain, busy]));
check('an enemy\'s rolls do not depend on the other units\'', same('e1', 1) && same('e2', 1), JSON.stringify([plain, busy]));
check('every unit has a stream of its own', new Set(['p1', 'p2', 'e1', 'e2'].map((w) => plain[w][0])).size === 4, JSON.stringify(plain));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
