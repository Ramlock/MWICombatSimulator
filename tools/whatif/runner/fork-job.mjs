// The runner's one way to start a tool of its own (the search, tools/whatif/optimize.mjs; a look, tools/whatif/look.mjs) and to talk to it. Whatever goes wrong with
// the child, its pipes or its log ends that child's handle, never the runner. Code doc: docs/codebase/whatif-runner.md, "The processes".
import { fork } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Forks `script` at the lowest priority: set right after the fork (the runner's own server is one step above, below normal); the search sets its own too
// (--low-priority). Every line it prints goes, timestamped, into <outDir>/log.txt.
// Returns the handle { pid, stop(), done(mode), onProgress(progress), onPartial(result), onRound(round), onExit(code, tail) }: the caller sets the on... ones.
// done(mode): the race stage running now ends after its round, 'accept' or 'skip'. onExit is called once: with the exit code and the last lines of stderr, or
// with null and the reason when the process could not be started.
export function forkJob(script, args, outDir) {
    const now = () => new Date().toISOString();
    const log = createWriteStream(path.join(outDir, 'log.txt'), { flags: 'a' });
    log.on('error', (e) => console.error(`${now()} the log of ${outDir} cannot be written: ${e.message}`)); // the search goes on without it
    const stamp = (src) => (buf) => { for (const l of String(buf).split(/\r?\n/).filter(Boolean)) log.write(`${now()} ${src} ${l}\n`); };
    let c = null, tail = '', over = false;
    const send = (m) => { if (c?.connected) c.send(m, () => {}); }; // to a process that just ended: its exit says so
    const handle = { pid: undefined, onProgress: null, onPartial: null, onRound: null, onExit: null, stop: () => send('stop'), done: (mode) => send({ done: mode }) };
    const end = (code) => { if (!over) { over = true; handle.onExit?.(code, tail); } };
    const notStarted = (e) => { tail = e.message; stamp('err')('not started: ' + e.message); log.end(); end(null); };
    try { c = fork(script, args, { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }); } catch (e) { setImmediate(notStarted, e); return handle; }
    handle.pid = c.pid;
    try { os.setPriority(c.pid, os.constants.priority.PRIORITY_LOW); } catch { /* it exited already */ }
    c.on('error', (e) => { if (c.pid === undefined) notStarted(e); else stamp('err')('process: ' + e.message); });
    c.stdout?.on('data', stamp('out'));
    c.stderr?.on('data', (b) => { tail = (tail + b).slice(-4000); stamp('err')(b); });
    c.on('message', (m) => { if (m?.type === 'progress') handle.onProgress?.(m.progress); else if (m?.type === 'partial') handle.onPartial?.(m.result); else if (m?.type === 'round') handle.onRound?.(m.round); });
    c.on('exit', (code) => end(code));
    c.on('close', () => log.end()); // not at 'exit': what it printed last can still arrive after it
    return handle;
}
