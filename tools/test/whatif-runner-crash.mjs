// Test: nothing that goes wrong with a process the What-if runner started ends the runner, and nothing the runner started goes on without it.
// (1) forkJob (tools/whatif/runner/fork-job.mjs) with real child processes: output that arrives after the exit, a process that cannot start, a log that cannot be
// written, a Stop sent to a process that just ended. (2) The run-process pool: a process that ended while it waited idle is replaced. (3) A real runner killed
// while its search, and a look of its run of places, are running (synthetic runs): both end by themselves and keep what they got to.
// Usage: node tools/test/run-tests.mjs whatif-runner-crash.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const url = (p) => pathToFileURL(path.join(root, p)).href;
const { forkJob } = await import(url('tools/whatif/runner/fork-job.mjs')), { createNodePool } = await import(url('tools/whatif/node-shell.mjs'));

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uncaught = []; // an error nobody listens for: it would have ended the runner
process.on('uncaughtException', (e) => uncaught.push(e.code ?? e.message));
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-crash-test-'));
const script = (name, text) => { const f = path.join(tmp, name); writeFileSync(f, text); return f; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const orphans = [];
try {
    // ---- (1) forkJob ----
    const outOf = (name) => { const d = path.join(tmp, name); mkdirSync(d); return d; };
    const run = (file, dir, then = () => {}) => new Promise((resolve) => { const h = forkJob(file, [], dir), exits = []; h.onExit = (code, tail) => { exits.push([code, tail]); resolve({ h, exits }); }; then(h); });
    const quiet = async (what, extra = '') => { await sleep(100); check(!uncaught.length, what, uncaught.splice(0).join() + ' ' + extra); };

    // The child ends at once; a process of its own still holds its output and prints half a second later (detached: Windows ends the others with their parent).
    const late = script('late.mjs', `import { spawn } from 'node:child_process';
console.log('first'); spawn(process.execPath, ['-e', "setTimeout(() => { console.log('late'); console.error('late too'); }, 500)"], { stdio: ['ignore', 'inherit', 'inherit'], detached: true, windowsHide: true }).unref();
if (process.connected) process.disconnect();`);
    const d1 = outOf('late'), a = await run(late, d1);
    const atExit = readFileSync(path.join(d1, 'log.txt'), 'utf8');
    for (let i = 0; i < 50 && !/late too/.test(readFileSync(path.join(d1, 'log.txt'), 'utf8')); i++) await sleep(100);
    const log = readFileSync(path.join(d1, 'log.txt'), 'utf8');
    check(a.exits[0][0] === 0 && !/late/.test(atExit) && /out first/.test(log) && /out late/.test(log) && /err late too/.test(log), 'child: what it prints after its exit still reaches the log', JSON.stringify({ exits: a.exits, log }));
    await quiet('child: and raises no error nobody listens for');

    const node = process.execPath;
    process.execPath = path.join(tmp, 'no-such-program.exe');
    const b = await Promise.race([run(late, outOf('none')), sleep(5000)]);
    process.execPath = node;
    check(b && b.exits[0][0] === null && /ENOENT/.test(b.exits[0][1]), 'child: one that cannot be started ends with the reason', JSON.stringify(b?.exits));
    await quiet('child: and raises no error nobody listens for (not started)');

    const c = await run(script('ok.mjs', "console.log('x'); process.disconnect();"), path.join(tmp, 'no-such-folder'));
    check(c.exits[0][0] === 0, 'child: it runs to its end when its log cannot be written', JSON.stringify(c.exits));
    await quiet('child: and raises no error nobody listens for (no log)');

    const hang = script('hang.mjs', "process.on('message', () => {}); console.log('up');");
    const d = await run(hang, outOf('stop'), async (h) => { await sleep(500); process.kill(h.pid); const t0 = performance.now(); while (performance.now() - t0 < 300); h.stop(); h.done('skip'); }); // busy until the process is gone: its exit is not known yet
    check(d.exits.length === 1, 'child: Stop to a process that just ended');
    d.h.stop();
    await quiet('child: and raises no error nobody listens for (Stop)');

    // ---- (2) The pool ----
    const pool = createNodePool(script('run.mjs', "process.on('message', (t) => { process.send({ variant: t.v, pid: process.pid }, () => { if (t.last) process.exit(9); }); });"));
    const first = await pool.run({ v: 'a', last: true }), second = await pool.run({ v: 'b', last: true }).catch((e) => e);
    check(first.variant === 'a' && second.variant === 'b' && second.pid !== first.pid, 'pool: a process that ends right after its run: the next run goes to a new one', String(second?.message ?? JSON.stringify(second)));
    await sleep(500);
    const third = await pool.run({ v: 'c' }).catch((e) => e);
    check(third.variant === 'c', 'pool: and so once its end is known', String(third?.message));
    pool.kill();
    await quiet('pool: no error nobody listens for');

    // ---- (3) The runner killed ----
    // Windows ends a process's children with it, the other systems do not: the host starts them detached, so the tools' own end is tested on every system.
    const sc = JSON.parse(readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8'));
    sc.model.msPerRun = 400;
    const host = script('host.mjs', `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const fork = cp.fork;
cp.fork = (s, a, o) => fork(s, a, { ...o, detached: true, windowsHide: true });
syncBuiltinESMExports();
const R = await import(${JSON.stringify(url('tools/whatif/runner/server.mjs'))}), J = await import(${JSON.stringify(url('tools/whatif/runner/chain-job.mjs'))});
const [, , dir, at, body] = process.argv, tell = (f) => (a, d) => { const h = f(a, d); console.log('PID ' + h.pid + ' ' + d + ' .'); return h; };
const r = R.createRunner({ resultsDir: dir, synthetic: ${JSON.stringify(script('scenario.json', JSON.stringify(sc)))}, lowPriority: false, launch: tell(R.forkOptimizer), launchLook: tell(J.forkLook) });
const url = await r.listen(0);
const a = await fetch(url + at, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
if (a.status !== 200) { console.log('REFUSED ' + await a.text()); process.exit(1); }`);
    const zone = '/actions/combat/fly', request = { goal: 'profit', options: { zone, tier: 0 } };
    await Promise.all([['search', 'api/search', request], ['look', 'api/places', { request, places: [0, 1, 2, 3, 4, 5].map((tier) => ({ zone, tier })) }]].map(async ([what, at, body]) => {
        const p = spawn(process.execPath, [host, path.join(tmp, 'results-' + what), at, JSON.stringify(body)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let said = '';
        p.stdout.on('data', (x) => { said += x; });
        const told = () => /PID (\d+) (.*) \.\r?\n/.exec(said);
        for (let i = 0; i < 300 && !told(); i++) await sleep(100);
        const pid = Number(told()?.[1]), dir = told()?.[2];
        orphans.push(pid);
        for (let i = 0; i < 300 && !existsSync(path.join(dir ?? '', 'runs.jsonl')); i++) await sleep(100);
        const was = !!pid && alive(pid);
        p.kill();
        const t0 = Date.now();
        while (alive(pid) && Date.now() - t0 < 15000) await sleep(100);
        check(was && !alive(pid), `runner killed: its ${what} ends by itself (${((Date.now() - t0) / 1000).toFixed(1)} s)`, said);
        const partial = path.join(dir ?? '', 'partial.json');
        if (what === 'search') check(existsSync(partial) && JSON.parse(readFileSync(partial, 'utf8')).stoppedBy === 'stop request', 'runner killed: the search ends as on a Stop, with its report so far');
    }));
} finally {
    for (const pid of orphans) try { if (pid) process.kill(pid); } catch { /* it ended */ }
    await sleep(300);
    try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a process still holds it */ }
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
