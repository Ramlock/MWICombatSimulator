// Test: a store that answers promises (the page's IndexedDB store, src/whatif/idbStore.mjs) under the search core (tools/whatif/core.mjs save() and saved()).
//   1 a store whose writes land late, and out of order, gives the decisions of the synchronous one, and every run is stored once main() has resolved
//   2 a write that fails ends the search with its error, as a failed write of the Node store does
//   3 a Stop: main() resolves only once the runs it counted are stored
// The scenario is the synthetic one (tools/whatif/synthetic.mjs), so no engine run is made.
// Usage: node tools/test/run-tests.mjs whatif-async-store.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { loadScenario, runSynthetic } = await import(pathToFileURL(path.join(root, 'tools/whatif/synthetic.mjs')).href);
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const log = console.log;
const search = async (hooks = {}) => { console.log = () => {}; try { return await runSynthetic(scenario, { levers: 'equip', 'max-steps': 1, ahead: 0 }, hooks); } finally { console.log = log; } };
const decisions = (run) => { const { timing, args, ...result } = run.result; return JSON.stringify({ rounds: run.rounds, result }); };
const ids = (records) => records.map((r) => r.key + '#' + r.seed + '@' + r.hours).sort().join();

// The writes of an async store: each lands after its own delay; `pending` counts those not in yet.
function late({ fail = null } = {}) {
    const s = { pending: 0, asked: 0, stored: [] };
    s.wrap = (store) => ({
        async *load() { yield* store.load(); },
        async put(r) {
            const n = ++s.asked;
            s.pending++;
            try {
                await new Promise((res) => setTimeout(res, (n * 7) % 5));
                if (n === fail) throw new Error('disk full');
                store.put(r); s.stored.push(r);
            } finally { s.pending--; }
        },
        readAux: async (n) => store.readAux(n),
        writeAux: async (n, v) => store.writeAux(n, v),
    });
    return s;
}

const plain = await search();
const a = late(), slow = await search({ storeWrap: a.wrap });
check(`late writes: the same decisions (${plain.rounds.length} rounds, ${plain.runs} runs)`, plain.rounds.length > 1 && decisions(plain) === decisions(slow));
check('late writes: every run is stored when the search ends, the same runs as the synchronous store', a.pending === 0 && a.stored.length === a.asked && ids(a.stored) === ids(plain.records), `${a.pending} pending, ${a.stored.length} of ${a.asked}`);

const b = late({ fail: 5 });
const failure = await search({ storeWrap: b.wrap }).then(() => 'resolved', (e) => e.message);
check('a failed write ends the search with its error', failure === 'disk full', failure);
check('after a failed write no later batch is run', b.asked < plain.runs, `${b.asked} of ${plain.runs}`);

const c = late(), stopped = await search({ storeWrap: c.wrap, onRound: (r, stop) => { if (c.asked >= 100) stop.requested = true; } }); // the first rounds are drawn before any run
check('a Stop: the search resolves stopped with nothing left to store', stopped.outcome.stopped === true && c.pending === 0 && c.stored.length === c.asked && c.asked >= 100 && c.asked < plain.runs, `${c.pending} pending, ${c.stored.length} of ${c.asked}`);
console.log(failed ? `FAIL ${failed}` : 'PASS');
process.exit(failed ? 1 : 0);
