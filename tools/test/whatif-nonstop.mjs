// Test: the what-if search runs non-stop (tools/whatif/queue.mjs, core.mjs ensure() and race(); docs/codebase/whatif-runner.md, "Run queue"). Threads the
// pending round leaves free run the rounds ahead, and nothing the search decides changes: every decision reads the seeds the search asked for, never what the cache holds.
//   1 same decisions with --ahead 0 and --ahead 4, with runs that land out of order
//   2 explicit counts: a record holding extra search and reading seeds gives the decisions of an empty one
//   3 a change that leaves: its runs in flight ahead are ended, its queued ones never start
//   4 Skip, Accept and Stop with runs ahead: the stage ends as without them, and nothing is in flight afterwards
//   5 progress: one phase per round; roundsAhead, runsAhead and runsEnded on every race message, never falling inside a race
//   6 order: a run ahead starts only when no run of the pending round waits
// Usage: node tools/test/run-tests.mjs whatif-nonstop.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { loadScenario, runSynthetic, checkpointFor } = await imp('tools/whatif/synthetic.mjs');
const { createRunQueue } = await imp('tools/whatif/queue.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const log = console.log;
const quiet = async (f) => { console.log = () => {}; try { return await f(); } finally { console.log = log; } };
const msOf = (t) => 1 + ((t.seed * 7919 + t.variant.charCodeAt(0)) % 17); // run times that vary by run: later seeds land before earlier ones
const search = (flags, hooks = {}) => quiet(() => runSynthetic(scenario, { levers: 'equip', 'max-steps': 2, ...flags }, { msOf, ...hooks }));
// What the search decided: every round's leaders with their figures and seeds, and the report; the simulated hours and the timing are what was run, not what was decided.
const decisions = (run) => {
    const rounds = run.rounds.map(({ simHours, simHoursAll, ...r }) => r), { timing, args, round, ...result } = run.result;
    return JSON.stringify({ rounds, result });
};
// The first round where two runs differ, for a failing check's message.
const firstDiff = (a, b) => { const i = a.rounds.findIndex((r, j) => { const f = ({ simHours, simHoursAll, ...x }) => JSON.stringify(x); return !b.rounds[j] || f(r) !== f(b.rounds[j]); }); return i < 0 ? `rounds equal (${a.rounds.length} and ${b.rounds.length}), the report differs` : `first at record ${i}: ${a.rounds[i].stage} round ${a.rounds[i].round}`; };

// ---- 1 and 5 ----
const tasks = new Map(), messages = [];
const alone = await search({ ahead: 0 });
const ahead = await search({ ahead: 4 }, { onProgress: (p) => { if (p.round !== undefined) messages.push(p); }, poolWrap: (p) => ({ ...p, run: (t) => { tasks.set(t.variant, t); return p.run(t); } }) });
check(`same decisions, run for run, with and without rounds ahead (${alone.rounds.length} rounds, ${alone.result.steps.length} steps; ${alone.runs} runs alone, ${ahead.runs} with rounds ahead)`, decisions(alone) === decisions(ahead) && alone.rounds.length > 20 && alone.result.steps.length > 0, firstDiff(alone, ahead));
check('rounds were run ahead (more runs than the search reads)', ahead.runs > alone.runs);
check('progress: a round is one phase, search', messages.length > 0 && messages.every((p) => p.phase === 'search'), [...new Set(messages.map((p) => p.phase))].join());
{
    const fields = ['roundsAhead', 'runsAhead', 'runsEnded'], bad = [];
    let last = null, most = {};
    for (const p of messages) {
        if (fields.some((f) => !Number.isInteger(p[f]))) { bad.push(`${p.stage} round ${p.round}: ${fields.map((f) => p[f]).join()}`); continue; }
        if (last && last.stage === p.stage && p.round >= last.round && !last.stageEnded) for (const f of fields) if (p[f] < last[f]) bad.push(`${p.stage} round ${p.round}: ${f} ${last[f]} -> ${p[f]}`);
        for (const f of fields) most[f] = Math.max(most[f] ?? 0, p[f]);
        last = p;
    }
    check(`progress: roundsAhead, runsAhead and runsEnded are on every race message and never fall inside a race (most: ${JSON.stringify(most)})`, bad.length === 0 && most.runsAhead > 0 && most.roundsAhead > 1 && most.runsEnded > 0, bad.slice(0, 3).join(' | ') + JSON.stringify(most));
    check('progress: no more runs done than planned in a round', messages.every((p) => p.runsDone <= p.runsPlanned), JSON.stringify(messages.filter((p) => p.runsDone > p.runsPlanned).slice(0, 2).map((p) => [p.stage, p.round, p.runsDone, p.runsPlanned])));
}

// ---- 2 ----
{
    // One setup has one figure: +1 and +1 on a slot is the +2 it amounts to (one run key), so a stored run answers whichever way the search went there.
    const by = (...deltas) => JSON.stringify(checkpointFor(scenario, { variant: 'v', seed: 1, ops: deltas.map((delta) => ({ op: 'enhance', player: 'Bob', slot: 'head', delta })) }, 50));
    check('the synthetic model gives one setup one figure: a slot raised by 1 twice reads as raised by 2, and not as raised by 1', by(1, 1) === by(2) && by(1, 2) === by(3) && by(1, 2) !== by(1));
    // Extra runs of every variant the search ran: search seeds with gaps far past the ones read, and every reading seed of the check.
    const extra = [];
    for (const t of tasks.values()) for (const seed of [3, 60, 63, ...Array.from({ length: 64 }, (_, i) => 20001 + i)]) extra.push({ key: t.variant, seed, hours: 50, tag: 'extra', wallSeconds: 1, checkpoints: [checkpointFor(scenario, { ...t, seed }, 50)] });
    for (const n of [0, 4]) {
        const seeded = await search({ ahead: n }, { records: extra });
        check(`explicit counts: a record with ${extra.length} extra search and reading runs gives the decisions of an empty one (--ahead ${n})`, decisions(seeded) === decisions(alone) && seeded.runs < alone.runs, firstDiff(alone, seeded));
    }
    const resumed = await search({ ahead: 4 }, { records: ahead.records });
    check(`resume: the record of a search that ran ahead replays to the same decisions (${resumed.runs} new runs)`, decisions(resumed) === decisions(alone), firstDiff(alone, resumed));
}

// ---- 3 and 6: the queue alone, on a pool whose runs end when the test says ----
const bench = (jobs) => {
    const open = new Map(), started = [], ended = [];
    const q = createRunQueue({
        jobs, run: (t) => new Promise((res) => { open.set(t, res); }),
        drop: (test = () => true) => { for (const [t, res] of [...open]) if (test(t)) { open.delete(t); ended.push(t.variant + t.seed); res(null); } },
        onStart: (t) => started.push(t.variant + t.seed),
    });
    return { q, started, ended, finish: async (name) => { for (const [t, res] of [...open]) if (t.variant + t.seed === name) { open.delete(t); res({}); } await new Promise((r) => setTimeout(r, 0)); }, names: () => [...open.keys()].map((t) => t.variant + t.seed) };
};
const T = (variant, seed, round) => ({ variant, seed, h: 50, ...(round ? { round } : {}) });
const deep = (...rounds) => ({ depths: rounds.length, tasks: (n) => rounds[n - 1] });
{
    const b = bench(2);
    b.q.setAhead(deep([T('a', 4, 2), T('b', 4, 2)], [T('a', 5, 3), T('b', 5, 3)]));
    const got = b.q.until([T('a', 1), T('a', 2), T('b', 3)], () => false);
    check('order: with fewer threads than the pending runs, no run ahead starts', b.started.join() === 'a1,a2', b.started.join());
    await b.finish('a1');
    check('order: a free thread takes the pending run that waits, not a run ahead', b.started.join() === 'a1,a2,b3', b.started.join());
    await b.finish('a2');
    check('order: with no pending run left to start, the next round\'s run starts', b.started.join() === 'a1,a2,b3,a4', b.started.join());
    await b.finish('b3');
    const r = await got;
    check('a decision waits for its own runs only (a run ahead is still going)', r.left === 0 && r.ended === 0 && b.names().join() === 'a4,b4', b.names().join());
    // b leaves: b4 in flight is ended, b5 never starts; a4 in flight becomes the pending round's run, never run twice.
    const n = b.q.setAhead(deep([T('a', 5, 3)]), (t) => t.variant !== 'b');
    const next = b.q.until([T('a', 4)], () => false);
    check('a change that leaves: its run in flight ahead is ended and counted', b.ended.join() === 'b4' && n === 1, b.ended.join() + ' ' + n);
    await b.finish('a4'); await next; await b.finish('a5');
    check('a change that leaves: its queued runs never start; a run in flight ahead that the next decision needs is taken over, not run twice', b.started.join() === 'a1,a2,b3,a4,b4,a5', b.started.join());
}
{
    const b = bench(3);
    b.q.setAhead(deep([T('a', 2, 2), T('b', 2, 2), T('b', 3, 2), T('a', 3, 2)]));
    const got = b.q.until([T('a', 1)], () => false);
    await b.finish('a1'); await got;
    const n = b.q.setAhead(null, (t) => t.variant !== 'b');
    check('a change that leaves: both its run in flight and its queued ones count as ended', n === 2 && b.ended.every((x) => x.startsWith('b')), `${n} ${b.started} ${b.ended}`);
    b.q.clear();
    check('clear(): nothing is left in flight', b.names().length === 0);
}

// ---- 4 ----
// The press comes while round 3 of the first race waits for its runs.
for (const mode of ['skip', 'accept', 'stop']) {
    const at = async (n) => {
        let flying = 0, pressed = false, after = null, st = null;
        const run = await search({ ahead: n, 'max-steps': 1 }, {
            onStart: (s) => { st = s; },
            poolWrap: (p) => ({ run: async (t) => { flying++; try { return await p.run(t); } finally { flying--; } }, drop: p.drop, kill: p.kill }),
            onProgress: (p) => {
                if (!pressed && p.stage === 'screen' && p.round === 3 && p.inFlight.runs >= 3) { pressed = true; if (mode === 'stop') st.requested = true; else setTimeout(() => st.press(mode), 0); }
                if (pressed && after === null && p.stageEnded) after = true;
            },
        });
        await new Promise((r) => setTimeout(r, 30));
        return { run, flying, pressed, ended: after };
    };
    const a = await at(0), b = await at(4), first = (x) => x.run.rounds.filter((r) => r.stage === 'screen').length;
    if (mode === 'stop') check('Stop with runs ahead: the search stops, as without them, after the same round, and nothing is in flight afterwards', a.run.outcome.stopped && b.run.outcome.stopped && first(a) === first(b) && a.flying === 0 && b.flying === 0, JSON.stringify([a.run.outcome, b.run.outcome, first(a), first(b), a.flying, b.flying]));
    else check(`${mode} with runs ahead: the stage ends from the same round's figures as without them, and nothing is in flight afterwards`, a.pressed && b.pressed && a.ended && b.ended && first(a) === first(b) && JSON.stringify([a.run.result.endedByUser, a.run.result.endedBySkip]) === JSON.stringify([b.run.result.endedByUser, b.run.result.endedBySkip]) && a.run.result.steps[0]?.id === b.run.result.steps[0]?.id && b.flying === 0, JSON.stringify([first(a), first(b), a.run.result.endedByUser, b.run.result.endedByUser, a.run.result.steps[0]?.id, b.run.result.steps[0]?.id, b.flying]));
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
