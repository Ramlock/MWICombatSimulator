// The page's search Web Worker: runs the what-if search's tasks (tools/whatif/runTask.mjs, the same function the Node run process calls) with the
// pure engine (tools/whatif/engine-pure.mjs). Nothing is read in the worker: the party's setups and the market table arrive in one 'init' message;
// a task message carries only the task (its ops, seed, checkpoints, options).
// A call message runs one of the sim seam's engine calls (the core's sim.probeRun, sim.measureNeed, sim.measureAbility) with its own options, which carry their setups.
//   in   { type: 'init', setups, market, rules }    { type: 'task', id, task }    { type: 'call', id, fn: 'probeRun' | 'measureNeed' | 'measureAbility', opts }
//   out  { id, result }  or  { id, error }   (one per task or call)
import { runTask } from '../../tools/whatif/runTask.mjs';
import { runParty, measureNeed, measureAbility, buildPrices } from '../../tools/whatif/engine-pure.mjs';
import { probeRun } from '../../tools/whatif/probe.mjs';
import { useRules } from '../combatsimulator/dataSet.js';

let setups = null, market = null;
const tables = {}; // the price table with and without cowbells (a run's option, as engine.mjs loadPrices), made when first asked for
const tableOf = (opts) => tables[opts?.cowbells === true] ??= buildPrices(market, { cowbells: opts?.cowbells === true });

self.onmessage = async (e) => {
    const m = e.data;
    if (m.type === 'init') { useRules(m.rules); setups = m.setups; market = m.market; return; }
    if (m.type !== 'task' && m.type !== 'call') return;
    try {
        if (!market) throw new Error(m.type + ' before init');
        // options.prices is a file name in Node; here the table is already data.
        const run = (opts) => runParty({ ...opts, priceTable: tableOf(opts) });
        const result = m.type === 'task' ? await runTask(m.task, { runParty: run, setups })
            : m.fn === 'probeRun' ? await probeRun(run, m.opts)
            : m.fn === 'measureNeed' ? await measureNeed({ ...m.opts, priceTable: tableOf(m.opts) })
            : m.fn === 'measureAbility' ? await measureAbility({ ...m.opts, priceTable: tableOf(m.opts) })
            : (() => { throw new Error('unknown call ' + m.fn); })();
        self.postMessage({ id: m.id, result });
    } catch (err) {
        self.postMessage({ id: m.id, error: String(err && err.stack || err) });
    }
};
