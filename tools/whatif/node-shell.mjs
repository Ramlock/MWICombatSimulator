// The Node shell of the what-if search (docs/codebase/whatif-runner.md): everything the search core (core.mjs) needs from the machine.
// The core imports no fs, process, os or child_process; this file gives it, as objects:
//   data   the party's setups, the price snapshot, the exporter JSON, the user's trigger candidates (loadNodeData)
//   store  runs.jsonl and --cache-from files, and the small cache files <out>/need.json and <out>/probe.json (createNodeStore)
//   pool   forked run processes (batch.mjs --child), one engine run per task, at this process's priority (createNodePool)
//   sink   progress.json, partial.json, rounds.jsonl, changes.jsonl, result.json, result.md, and the IPC messages to the runner (createNodeSink)
//   stop   { requested, breathe }, requested set by the runner's 'stop' message (read during long work because the core awaits breathe, createBreather); its { done } message goes to stop.press, the core's (optimize.mjs)
//   hash   sha1 of a text (run keys)
//   sim    the engine's own functions (engine.mjs)
import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { list } from './options.mjs';
import { lineAppender, readJsonOr, readLines, writeWhole } from './files.mjs';

// The price snapshot's market table (what prices.mjs makePricer reads).
export function loadMarket(file) {
    return JSON.parse(readFileSync(file, 'utf8')).marketData;
}

// The data seam. `readParty` is variants.mjs's, `arg` the flags' reader (options.mjs).
export function loadNodeData(arg, { setupsDir, pricesFile, readParty }) {
    const snapshot = JSON.parse(readFileSync(pricesFile, 'utf8'));
    return {
        exportData: arg('export', null) ? JSON.parse(readFileSync(arg('export'), 'utf8')) : null,
        userTrig: arg('trigger-cands', null) ? JSON.parse(readFileSync(arg('trigger-cands'), 'utf8')) : {},
        setups: readParty(setupsDir),
        market: snapshot.marketData,
        pricesTimestamp: snapshot.timestamp,
    };
}

// stop.breathe: gives the event loop a turn, at most every `everyMs`, so an IPC message that waits (the runner's 'stop') is handled while the core does long
// work of its own. Awaiting promises alone never does that: they run before the loop goes on.
export function createBreather(everyMs = 50) {
    let last = performance.now();
    return async () => {
        if (performance.now() - last < everyMs) return;
        await new Promise((r) => setImmediate(r));
        last = performance.now();
    };
}

// The runner's side of a tool it forked (optimize.mjs, look.mjs; fork-job.mjs is the other end). listenToRunner: `end` is called on its 'stop', and as well when the
// runner is gone (it was closed or it crashed: the channel closes): the tool then ends as on a Stop, so it never goes on with nobody watching it, beside the one
// a restarted runner starts in the same folder. (Windows ends the tool with the runner by itself; the other systems do not.) Any other message goes to `onMessage`. The tool's own disconnect at its normal end calls `end` too, with nothing
// left to stop. tellRunner: a message to it, dropped when it is gone; nothing without a runner (a command line).
export function listenToRunner(end, onMessage = () => {}) {
    process.on('message', (m) => { if (m === 'stop') end(); else onMessage(m); });
    process.on('disconnect', end);
    if (process.connected) for (const s of [process.stdout, process.stderr]) s.on('error', () => {}); // the runner reads them: they end with it
}
export const tellRunner = (m) => { if (process.connected) process.send(m, () => {}); };

export const sha1 = (text) => createHash('sha1').update(text).digest('hex');

// The store seam. load() yields every saved run record: --cache-from files first (read only, each record marked `shared`), then <out>/runs.jsonl. put(record)
// appends to <out>/runs.jsonl; a line that is not whole (cut when the process was ended) is skipped, its run is made again. readAux / writeAux keep the small
// cache files next to it (need.json, probe.json, presses.json); one that is not whole reads as absent.
export function createNodeStore(out, cacheFrom) {
    const file = path.join(out, 'runs.jsonl'), append = lineAppender(file);
    return {
        *load() {
            for (const f of [...(list(cacheFrom) || []), file]) for (const r of readLines(f)) yield f === file ? r : { ...r, shared: true };
        },
        put(record) { append(record); },
        readAux(name) { return readJsonOr(path.join(out, name)); },
        writeAux(name, value) { writeWhole(path.join(out, name), JSON.stringify(value)); },
    };
}

// The pool seam. run(task) sends the task to an idle run process (forked on demand, at this process's priority) and resolves with its
// result message { variant, seed, wallSeconds, checkpoints }; resolves null when its process was ended by drop() or kill(). A run process that
// exits by itself rejects; one that waited idle and ended meanwhile does not count: its run goes to a new process. drop(test) ends the runs in flight whose task passes `test` (all of them with none; their processes are killed, the pool forks new ones for later runs); kill() ends the
// pool: every process, and every later run() resolves null. Both go through end(), the one way a run is ended. A run ended this way resolves
// null at once, not when its process has exited: on a full CPU at the lowest priority a killed process takes seconds to be reaped, and a stage
// button or a stop must not wait for that (the window's Skip, Accept and Stop act in about a second).
// `script`: the run process's module (batch.mjs; a test passes its own).
export function createNodePool(script = fileURLToPath(new URL('./batch.mjs', import.meta.url))) {
    const self = script;
    const idle = [], all = new Set(), ended = new WeakSet(), pending = new Map(); // pending: child -> { task, end: its run's settle(null) }
    let killed = false;
    const end = (children) => { for (const c of children) { ended.add(c); all.delete(c); c.kill(); pending.get(c)?.end(); } };
    function spawn() {
        const c = fork(self, ['--child'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
        try { os.setPriority(c.pid, os.getPriority()); } catch { /* the child exited already */ }
        all.add(c);
        c.on('error', () => {}); // a process that ended or could not start: its run is told (below), an idle one is not used again
        c.on('exit', () => { all.delete(c); const i = idle.indexOf(c); if (i >= 0) idle.splice(i, 1); });
        return c;
    }
    function run(task, fresh = false) {
        if (killed) return Promise.resolve(null);
        let c = fresh ? null : idle.pop();
        while (c && !c.connected) c = idle.pop();
        const reused = !!c;
        c ??= spawn();
        return new Promise((resolve, reject) => {
            let settled = false;
            const settle = (f) => { if (settled) return; settled = true; pending.delete(c); c.off('message', onMessage); c.off('exit', onExit); c.off('error', onError); f(); };
            const onMessage = (res) => settle(() => { idle.push(c); resolve(res); });
            const lost = (why) => settle(() => (ended.has(c) ? resolve(null) : reused ? resolve(run(task, true)) : reject(new Error(why))));
            const onExit = (code) => lost('child exited ' + code);
            const onError = (e) => lost('child: ' + e.message);
            pending.set(c, { task, end: () => settle(() => resolve(null)) });
            c.once('message', onMessage);
            c.once('exit', onExit);
            c.once('error', onError);
            c.send(task, (e) => { if (e) onError(e); });
        });
    }
    return {
        run: (task) => run(task),
        drop(test = () => true) { end([...pending].filter(([, p]) => test(p.task)).map(([c]) => c)); },
        kill() { killed = true; end(all); },
    };
}

// Replay counter: wraps any pool seam and counts the runs that reach it. The core asks the pool only for a run the store does not hold
// (core.mjs ensure(): a run in the cache is never asked), so every run counted here is a real simulation and every other run of the search was replayed from
// recorded runs. count() is the total so far, byTag() the total per task tag; the wrapper logs 'N real simulations so far' every `every` runs.
// It changes neither the pool nor the store: it only forwards run(), drop() and kill().
export function createCountingPool(pool, log = (line) => console.log(line), every = 50) {
    let total = 0;
    const tags = new Map();
    const stamp = () => new Date().toISOString();
    return {
        run(task) {
            total++;
            tags.set(task.tag ?? '', (tags.get(task.tag ?? '') ?? 0) + 1);
            if (total % every === 0) log(`${stamp()} replay counter: ${total} real simulations so far (the rest of the runs came from recorded runs)`);
            return pool.run(task);
        },
        drop(test) { return pool.drop(test); },
        kill() { return pool.kill(); },
        count() { return total; },
        byTag() { return Object.fromEntries(tags); },
        summary() { return `${stamp()} replay counter: ${total} real simulations in this search${total ? ' (' + [...tags].map(([t, n]) => `${t || 'untagged'} ${n}`).join(', ') + ')' : ' (every run came from recorded runs)'}`; },
    };
}

// The sink seam: files in <out> and the runner's IPC messages (only with an IPC channel).
export function createNodeSink(out) {
    const appendRound = lineAppender(path.join(out, 'rounds.jsonl')), appendChanges = lineAppender(path.join(out, 'changes.jsonl'));
    return {
        progress(p) {
            writeWhole(path.join(out, 'progress.json'), JSON.stringify(p), { passing: true });
            tellRunner({ type: 'progress', progress: p });
        },
        partial(snapshot) { tellRunner({ type: 'partial', result: snapshot }); },
        // One search round (rounds.jsonl, one line each, and the IPC message `round`). A provisional record (`provisional: true`, the first look at
        // round 1: figures read from the cache while the round's runs are still going) goes to the window only: rounds.jsonl holds only the
        // finished rounds, so its lines stay one per round, in round order.
        round(r) {
            if (!r.provisional) appendRound(r);
            tellRunner({ type: 'round', round: r });
        },
        // The full list of changes of a step that ended (step-lists.mjs), one line of changes.jsonl.
        changes(r) { appendChanges(r); },
        // A resumed search stopped while it only replayed its record (`replay`) keeps the fuller report of the stop before.
        stopped(snapshot, { replay = false } = {}) {
            const file = path.join(out, 'partial.json');
            if (!replay || !readJsonOr(file)) writeWhole(file, JSON.stringify(snapshot, null, 1));
        },
        // result.md, then result.json (the search counts as finished by it); returns the markdown file's path (the log line names it).
        final(snapshot, markdown) {
            const md = path.join(out, 'result.md');
            writeWhole(md, markdown);
            writeWhole(path.join(out, 'result.json'), JSON.stringify(snapshot, null, 1));
            return md;
        },
    };
}
