// Test: a newer What-if runner offers to stop an idle older one (tools/whatif/runner/older.mjs), and the runner's last start line. (1) The rules, with stand-ins.
// (2) Real processes: server.mjs on a port an older runner holds, answered Y, N, and with a search running in it. Free ports only, no browser.
// Usage: node tools/test/run-tests.mjs whatif-runner-older.mjs [-- --shots <dir>]   --shots draws the windows' text as pictures (needs Chrome). Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { builtAt, isBusy, isOlder, KEEP_OPEN, listenerPid, offerToStop } from '../whatif/runner/older.mjs';
import { createRunner, holderVersion } from '../whatif/runner/server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-older-'));
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plain = (text) => text.replace(/\x1b\[[\d;]*[A-Za-z]/g, '').replace(/\r/g, '');

// ---- (1) The rules ----
check('older: a runner that names no time is older than one that does; the same time, a later one, or an own time not known is not', isOlder({}, { built: 5 }) && isOlder({ built: 4 }, { built: 5 }) && !isOlder({ built: 5 }, { built: 5 }) && !isOlder({ built: 6 }, { built: 5 }) && !isOlder({}, { built: null }));
{
    const none = path.join(tmp, 'none'), stamped = path.join(tmp, 'stamped');
    for (const d of [none, stamped]) fs.mkdirSync(d);
    fs.writeFileSync(path.join(stamped, 'VERSION.txt'), 'node v24.0.0; engine abc123; commit 1234567; built 1700000000');
    check('built: read from the stamp; a folder with none says null', builtAt(stamped) === 1700000000 && builtAt(none) === null);
}
const offer = async (over = {}) => {
    const said = [], asked = [], stopped = [];
    const end = await offerToStop({ held: { runner: '0.1.0+old', engine: 'a' }, mine: { runner: '0.1.0+new', engine: 'b', built: 9 }, port: 1, log: (m) => said.push(m), busy: async () => false, stop: async (p) => { stopped.push(p); return true; }, ...over, ask: async (q) => { asked.push(q); return over.answer ?? 'Y'; } });
    return { end, said: said.join('\n'), asked, stopped };
};
{
    const yes = await offer(), no = await offer({ answer: 'n' }), blank = await offer({ answer: '' }), busy = await offer({ busy: async () => true }), newer = await offer({ held: { runner: 'x', built: 10 } });
    let n = 0;
    const late = await offer({ busy: async () => n++ > 0 }), stuck = await offer({ stop: async () => false });
    check('idle and older: it says so, asks, stops it and goes on', yes.end === 'free' && yes.stopped.length === 1 && yes.asked[0] === 'Stop the older one and start this one? [Y/N]' && yes.said === 'An older What-if runner is open (runner 0.1.0+old; this one is runner 0.1.0+new). No search is running in it.\nThe older runner was stopped.', JSON.stringify(yes));
    check('N, or nothing typed: nothing is stopped', no.end === 'kept' && blank.end === 'kept' && !no.stopped.length && !blank.stopped.length);
    check('a search runs in it: no question, never stopped', busy.end === 'busy' && !busy.asked.length && !busy.stopped.length && busy.said === 'An older What-if runner is open and a search is running in it. Stop the search or wait for it, then start this again.', busy.said);
    check('a search that starts while the question stands: never stopped', late.end === 'busy' && late.asked.length === 1 && !late.stopped.length);
    check('a newer runner on the port: no offer', newer.end === 'other' && !newer.asked.length && !newer.said);
    check('it could not be stopped: said, and this one does not start', stuck.end === 'kept' && /could not be stopped\. Close its window/.test(stuck.said));
}
// Whether anything runs in the holder: a runner of before `busy` (no such field), asked with a body that starts nothing, and one that answers anything else.
for (const [what, status, want] of [['idle', 400, false], ['searching', 409, true], ['answering anything else', 500, true]]) {
    const posts = [], old = http.createServer((q, s) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { if (q.method === 'POST') posts.push(q.url + ' ' + b); s.writeHead(q.method === 'POST' ? status : 200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify({ runner: '0.1.0+old', engine: 'a' })); }); });
    await new Promise((r) => old.listen(0, '127.0.0.1', r));
    check(`an older runner ${what}: ${want ? 'busy' : 'idle'}`, await isBusy(old.address().port) === want && posts.join() === '/api/search null', posts.join());
    old.closeAllConnections();
    await new Promise((r) => old.close(r));
}

// ---- (2) Real processes ----
const freePort = () => new Promise((res) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const server = path.join(root, 'tools', 'whatif', 'runner', 'server.mjs');
// Loaded before a runner: it reads the build's stamp given in STAMP (a test folder may have neither a stamp nor a .git), and with WINDOW its stdin and stdout, which
// are pipes, say they are a terminal, a window to type in.
const pre = path.join(tmp, 'pre.mjs');
fs.writeFileSync(pre, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const read = fs.readFileSync;
fs.readFileSync = (f, ...a) => (String(f).endsWith('VERSION.txt') ? process.env.STAMP : read(f, ...a));
syncBuiltinESMExports();
if (process.env.WINDOW) { process.stdin.isTTY = true; process.stdout.isTTY = true; process.stdout.columns = 200; }`);
const envOf = (commit, built, more = {}) => ({ ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(pre).href}`, STAMP: `node v24.0.0; engine ${commit}; commit ${commit}; built ${built}`, ...more });
const start = (port, asWindow) => {
    const child = spawn(process.execPath, [server, '--port', String(port), '--results', path.join(tmp, 'results')], { env: envOf('bbbbbbb', 1800000000, asWindow ? { WINDOW: '1' } : {}), windowsHide: true });
    const r = { child, out: '', done: new Promise((d) => child.on('exit', d)) };
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { r.out += d; });
    r.until = async (re, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(r.out)) return true; await sleep(50); } return false; };
    return r;
};
// The older runner: the same server in a process of its own, of another engine and an earlier commit.
const holder = path.join(tmp, 'holder.mjs');
fs.writeFileSync(holder, `import { createRunner } from ${JSON.stringify(pathToFileURL(server).href)};
const r = createRunner({ resultsDir: ${JSON.stringify(path.join(tmp, 'old-results'))}, engine: 'deadbeef', lowPriority: false });
await r.listen(Number(process.argv[2]), '127.0.0.1'); console.log('listening');`);
const hold = async (port) => {
    const child = spawn(process.execPath, [holder, String(port)], { env: envOf('aaaaaaa', 1700000000), windowsHide: true }), h = { child, gone: false };
    h.done = new Promise((d) => child.on('exit', () => { h.gone = true; d(); }));
    await Promise.race([h.done, new Promise((r) => child.stdout.once('data', r))]);
    return h;
};
const texts = {};
{
    const port = await freePort(), old = await hold(port);
    check('the listener of a port is found by its process', listenerPid(port) === old.child.pid && listenerPid(await freePort()) === null, `${listenerPid(port)} ${old.child.pid}`);
    const v = await holderVersion(port), live = await (await fetch(`http://127.0.0.1:${port}/api/version`)).json();
    check('/api/version names the build time and that nothing runs', v?.built === 1700000000 && live.busy === false && await isBusy(port) === false, JSON.stringify(live));
    const blind = start(port, false);
    check('a start nobody can answer: as before, exit 4, the older one left alone', await blind.done === 4 && /another version is already running/.test(blind.out) && !old.gone, blind.out);
    {
        const no = start(port, true);
        await no.until(/\[Y\/N\]/);
        no.child.stdin.write('n\r');
        check('N: exit 4, the older one left running', await no.done === 4 && !old.gone && !/stopped/.test(no.out), no.out);
        const yes = start(port, true);
        await yes.until(/\[Y\/N\]/);
        yes.child.stdin.write('Y\r');
        const up = await yes.until(/Keep this window open.*later\./);
        check('Y: the older one ends and this one listens on its port, its last line the one to keep the window open', up && old.gone && /The older runner was stopped\.\n.*What-if runner http:/.test(plain(yes.out)) && listenerPid(port) === yes.child.pid && plain(yes.out).trimEnd().endsWith('\n\n' + KEEP_OPEN), yes.out);
        texts['runner-older-idle'] = yes.out;
        yes.child.kill();
        await yes.done;
    }
    old.child.kill();
    await old.done;
}
{
    // A search running in the older one: in this process, its optimizer a stand-in that never ends.
    const handle = { stop() { this.onExit?.(3, ''); }, done() {} };
    const r = createRunner({ resultsDir: path.join(tmp, 'busy-results'), engine: 'deadbeef', built: 1, simVersion: 'x', lowPriority: false, launch: () => handle });
    const port = Number(new URL(await r.listen(0)).port);
    const post = await fetch(`http://127.0.0.1:${port}/api/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setups: [{ name: 'Alice', player: {} }] }) });
    check('a search runs: /api/version says busy', post.status === 200 && await isBusy(port) === true, await post.text());
    {
        const s = start(port, true);
        check('a search runs in the older one: exit 4, no question, the search goes on', await s.done === 4 && /a search is running in it\. Stop the search or wait for it, then start this again\./.test(s.out) && !/\[Y\/N\]/.test(s.out) && r.running !== null, s.out);
        texts['runner-older-searching'] = s.out;
    }
    await r.close();
}
{
    const s = start(await freePort(), true);
    check('a start on a free port ends on the line to keep the window open, after a blank line', await s.until(/Keep this window open.*later\./) && plain(s.out).trimEnd().endsWith('\n\n' + KEEP_OPEN), s.out);
    texts['runner-start'] = s.out;
    s.child.kill();
    await s.done;
}
if (shots) {
    const { launchChrome } = await import('../chrome-launcher.mjs');
    fs.mkdirSync(shots, { recursive: true });
    const chrome = await launchChrome({ userDataDir: path.join(tmp, 'profile'), width: 1200, height: 260 });
    const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    try {
        for (const [name, out] of Object.entries(texts)) {
            const page = await chrome.newPage(), shown = plain(esc(out.replaceAll(tmp, String.raw`C:\MWI-WhatIf`)).replace(/\x1b\[93m/g, '<b>').replace(/\x1b\[0m/g, '</b>'));
            await page.send('Page.enable');
            await page.send('Runtime.evaluate', { expression: `document.body.style.cssText = 'margin:0;background:#0c0c0c;color:#ccc;font:14px Consolas,monospace'; document.body.innerHTML = ${JSON.stringify(`<style>b{color:#f9f1a5;font-weight:400}</style><div style="background:#1f1f1f;color:#fff;padding:6px 12px;font-family:Segoe UI">What-if runner</div><pre style="margin:12px;white-space:pre-wrap;font:inherit">${shown}</pre>`)}` });
            fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
        }
    } finally { await chrome.close?.(); }
}
await sleep(200);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a file still held: the temp folder is cleaned later */ }
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
