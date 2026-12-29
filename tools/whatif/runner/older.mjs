// A start that finds an older What-if runner on its port offers to stop it (docs/codebase/runner-zip.md, "Starting it"), and the line that asks the
// player to keep the runner's window open. server.mjs calls both; everything here can be given stand-ins (tools/test/whatif-runner-older.mjs).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
const yellow = (text) => (process.stdout.isTTY ? `\x1b[93m${text}\x1b[0m` : text);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const KEEP_OPEN = 'Keep this window open: closing it stops the search. What is finished is kept, and the search can go on later.';
export const sayKeepOpen = () => console.log('\n' + yellow(KEEP_OPEN));

// When this runner's commit was made, in seconds: the build's stamp (VERSION.txt, build-zip.ps1), or the checkout's own commit. null when neither says.
export function builtAt(root) {
    try { return Number(/built (\d+)/.exec(readFileSync(path.join(root, 'VERSION.txt'), 'utf8'))?.[1]) || null; } catch { /* no stamp: a checkout */ }
    if (!existsSync(path.join(root, '.git'))) return null;
    try { return Number(run('git', ['-C', root, 'show', '-s', '--format=%ct', 'HEAD']).trim()) || null; } catch { return null; }
}

// Runners before `built` name no time: every one of them is older than one that does. Two of the same time, or a runner that does not know its own, are not told apart.
export const isOlder = (held, mine) => Number.isFinite(mine.built) && (held.built ?? 0) < mine.built;

// Is a search, a run of places or a run in level 95 gear going on in that runner? A runner before `busy` in /api/version is asked with a request that
// can start nothing: it answers 409 while something runs, and 400 for a body that is no request. Anything else counts as busy: it is never stopped on a guess.
export async function isBusy(port, wait = 10000) {
    // One connection per request, closed with it: a connection fetch() keeps open crashes Node on Windows when the process exits right after.
    const ask = (p, method, body) => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, timeout: wait, headers: body ? { 'Content-Type': 'application/json' } : {} }, (res) => {
            let text = '';
            res.on('data', (d) => { text += d; }).on('end', () => resolve({ status: res.statusCode, text })).on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error('no answer'))).on('error', reject).end(body);
    });
    try {
        const { busy } = JSON.parse((await ask('/api/version', 'GET')).text);
        if (typeof busy === 'boolean') return busy;
        return (await ask('/api/search', 'POST', 'null')).status !== 400;
    } catch { return true; }
}

// The process that listens on this loopback port, or null. netstat's words follow the language of Windows, so a listening line is told by its far end, 0.0.0.0:0.
export function listenerPid(port) {
    try {
        if (process.platform !== 'win32') return Number(run('lsof', ['-nP', '-t', `-iTCP@127.0.0.1:${port}`, '-sTCP:LISTEN']).trim().split('\n')[0]) || null;
        const line = run('netstat', ['-ano', '-p', 'TCP']).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).find((c) => c[1] === `127.0.0.1:${port}` && c[2] === '0.0.0.0:0');
        return Number(line?.at(-1)) || null;
    } catch { return null; }
}

// Ends the runner on this port and waits until nothing listens there. false: it could not be found or ended.
async function stopListener(port) {
    const pid = listenerPid(port);
    if (!pid || pid === process.pid) return false;
    try { process.kill(pid); } catch { return false; }
    for (let i = 0; i < 50; i++) { if (!listenerPid(port)) return true; await sleep(100); }
    return false;
}

// A yes or no typed in the runner's own window; null where nobody can type (a hidden or piped start).
async function askInWindow(question) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try { return await new Promise((r) => { rl.on('close', () => r('')); rl.question(yellow(question) + ' ', r); }); } finally { rl.close(); }
}

// The runner `held` (its /api/version) holds the port `port` that the runner `mine` wants. Returns 'free' when it was stopped, 'busy' or 'kept' when it was not
// (the reason is on the log), and 'other' when there is nothing to offer: it is not older, or nobody can answer.
export async function offerToStop({ held, mine, port, log, ask = askInWindow, busy = isBusy, stop = stopListener }) {
    if (!isOlder(held, mine)) return 'other';
    const searching = () => { log('An older What-if runner is open and a search is running in it. Stop the search or wait for it, then start this again.'); return 'busy'; };
    if (await busy(port)) return searching();
    const canAnswer = ask !== askInWindow || (process.stdin.isTTY && process.stdout.isTTY);
    if (!canAnswer) return 'other';
    log(`An older What-if runner is open (runner ${held.runner}; this one is runner ${mine.runner}). No search is running in it.`);
    if (!/^\s*y/i.test(await ask('Stop the older one and start this one? [Y/N]') ?? '')) return 'kept';
    if (await busy(port)) return searching(); // one may have started while the question stood
    if (!await stop(port)) { log('The older runner could not be stopped. Close its window, then start this again.'); return 'kept'; }
    log('The older runner was stopped.');
    return 'free';
}
