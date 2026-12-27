// Launches a headless Chrome that this process owns and connects to it over the DevTools protocol, and to nothing else.
// Why: a fixed --remote-debugging-port can already be held by another app (Electron apps such as chat clients listen on
// one), and a script that connects to "whatever answers on the port" then drives that app instead of its own browser.
// So: --remote-debugging-port=0 (Chrome picks a free port), a fresh --user-data-dir, the port read from that directory's
// DevToolsActivePort file, and before any command a check that the listener on that port is the process we spawned.
//
// Usage:
//   import { launchChrome } from './chrome-launcher.mjs';
//   const chrome = await launchChrome({ userDataDir: '<a new folder>' });
//   const page = await chrome.newPage();            // CDP session on a new tab of our own browser
//   await page.send('Page.navigate', { url });  ...  await chrome.close();
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { RUNNER_PORT } from '../src/whatif/runnerLink.mjs';

const DEFAULT_CHROME = process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : '/usr/bin/google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ports this process launched a browser on. connect() refuses any other.
const ownedPorts = new Map(); // port -> pid

export function assertOwnedPort(port) {
    if (!ownedPorts.has(Number(port))) throw new Error(`refused: port ${port} was not opened by a browser this process launched`);
    return ownedPorts.get(Number(port));
}

// Requests a page made to a port it may not reach (launchChrome's refusePorts): each was refused before it left Chrome. The page asks the real What-if
// runner's port unless the test swaps the address (linkRunner in page-link.mjs), and a test that forgets to would talk to the runner the user has
// open. So any such request makes this process exit with 1, whatever code it asks for.
export const refusedRequests = [];
process.on('exit', () => { if (refusedRequests.length) process.exitCode = 1; });

const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];
export const isRefused = (url, ports) => { try { const u = new URL(url); return LOCAL_HOSTS.includes(u.hostname) && ports.includes(Number(u.port)); } catch { return false; } };

// Refuses the page's requests to `ports`, and only those. A test may use the Fetch domain itself: its own requestPaused handler gets every other
// request and never a refused one, and its Fetch.enable (which replaces the patterns set before) and Fetch.disable keep the refused ports watched.
export async function guardPorts(page, ports) {
    if (!ports.length) return;
    const { send, on } = page, own = ports.flatMap((p) => LOCAL_HOSTS.map((h) => ({ urlPattern: `http://${h}:${p}/*` })));
    on('Fetch.requestPaused', (p) => {
        if (!isRefused(p.request.url, ports)) return;
        refusedRequests.push(p.request.url);
        console.log('FAIL [chrome-launcher] the page asked a port no test may reach, refused: ' + p.request.url);
        send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionRefused' }).catch(() => {});
    });
    page.on = (method, handler) => on(method, method === 'Fetch.requestPaused' ? (p) => { if (!isRefused(p.request.url, ports)) handler(p); } : handler);
    page.send = (method, params, timeoutMs) => {
        if (method === 'Fetch.enable' && params?.patterns) return send(method, { ...params, patterns: [...own, ...params.patterns] }, timeoutMs); // no patterns: every request pauses
        if (method === 'Fetch.disable') return send('Fetch.enable', { patterns: own }, timeoutMs);
        return send(method, params, timeoutMs);
    };
    await send('Fetch.enable', { patterns: own });
}

// DevToolsActivePort: line 1 the port, line 2 the browser target path (/devtools/browser/<id>).
export function parseDevToolsActivePort(text) {
    const [portLine, pathLine] = String(text).split(/\r?\n/);
    const port = Number(portLine);
    if (!Number.isInteger(port) || port <= 0 || port > 65535 || !/^\/devtools\/browser\//.test(pathLine ?? '')) throw new Error('bad DevToolsActivePort: ' + JSON.stringify(text));
    return { port, browserPath: pathLine.trim() };
}

// The pids listening on 127.0.0.1:<port> (or [::1]:<port>), from `netstat -ano` (Windows) or `ss -ltnp` (Linux) output.
export function listeningPids(netstatText, port) {
    const pids = new Set();
    for (const line of String(netstatText).split(/\r?\n/)) {
        const win = line.match(/^\s*TCP\s+(\S+):(\d+)\s+\S+\s+LISTENING\s+(\d+)/i);
        if (win && Number(win[2]) === port) pids.add(Number(win[3]));
        const lin = line.match(/LISTEN\s+\d+\s+\d+\s+(\S+):(\d+)\s.*pid=(\d+)/);
        if (lin && Number(lin[2]) === port) pids.add(Number(lin[3]));
    }
    return pids;
}

// Throws unless every listener on the port is the browser we spawned.
export function assertListenerIsOurs(netstatText, port, pid) {
    const pids = listeningPids(netstatText, port);
    if (pids.size === 0) throw new Error(`refused: nothing listens on port ${port}`);
    for (const p of pids) if (p !== pid) throw new Error(`refused: port ${port} is held by pid ${p}, not by the launched browser ${pid}`);
}

const netstat = () => process.platform === 'win32'
    ? execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' }) + execFileSync('netstat', ['-ano', '-p', 'TCPv6'], { encoding: 'utf8' })
    : execFileSync('ss', ['-ltnp'], { encoding: 'utf8' });

// A minimal CDP client over one WebSocket. Every command times out (a page dialog or a hung page never blocks the
// caller forever); events go to on(method, handler).
function cdpSocket(url, commandTimeoutMs) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url);
        let id = 0;
        const pending = new Map();
        const handlers = new Map();
        ws.addEventListener('message', (m) => {
            const d = JSON.parse(m.data);
            if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); clearTimeout(p.timer); d.error ? p.reject(new Error(d.error.message)) : p.resolve(d.result); }
            else if (d.method) for (const h of handlers.get(d.method) ?? []) h(d.params);
        });
        ws.addEventListener('error', reject);
        ws.addEventListener('open', () => resolve({
            send: (method, params = {}, timeoutMs = commandTimeoutMs) => new Promise((res, rej) => {
                const i = ++id;
                const timer = setTimeout(() => { pending.delete(i); rej(new Error(`${method} timed out after ${timeoutMs} ms`)); }, timeoutMs);
                pending.set(i, { resolve: res, reject: rej, timer });
                ws.send(JSON.stringify({ id: i, method, params }));
            }),
            on: (method, handler) => { if (!handlers.has(method)) handlers.set(method, []); handlers.get(method).push(handler); },
            close: () => ws.close(),
        }));
    });
}

// How long launchChrome waits for Chrome's port file: on a full PC (2026-12-26) Chrome took 60 to 150 s and more to write it. A quick start costs nothing, and a Chrome that exits fails at once.
export const LAUNCH_TIMEOUT_MS = 5 * 60 * 1000;

export async function launchChrome({ userDataDir, chromePath = DEFAULT_CHROME, width = 1600, height = 1100, extraArgs = [], timeoutMs = LAUNCH_TIMEOUT_MS, commandTimeoutMs = 30000,
    refusePorts = [RUNNER_PORT],
    onDialog = (p) => console.log(`[chrome-launcher] page dialog accepted (${p.type}): ${p.message}`) } = {}) {
    if (!userDataDir) throw new Error('userDataDir is required (a new folder of your own)');
    if (fs.existsSync(userDataDir) && fs.readdirSync(userDataDir).length) throw new Error(`userDataDir ${userDataDir} is not empty: use a fresh one`);
    fs.mkdirSync(userDataDir, { recursive: true });
    // A fresh profile makes Chrome try a Windows logon with an empty password, once per profile (Chromium's password_manager_util_win.cc). Ten failed logons in 10 minutes lock the Windows account. This says the check is already done.
    const checkedUntil = (BigInt(Date.now()) + 11644473600000n + 86400000n) * 1000n;   // microseconds since 1601, a day ahead
    fs.writeFileSync(path.join(userDataDir, 'Local State'), JSON.stringify({ password_manager: { os_password_blank: false, os_password_last_changed: String(checkedUntil) } }));
    const portFile = path.join(userDataDir, 'DevToolsActivePort');
    const child = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, `--window-size=${width},${height}`,
        ...extraArgs, 'about:blank'], { stdio: 'ignore' });
    const kill = () => { try { process.platform === 'win32' ? execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) : child.kill('SIGKILL'); } catch {} };
    try {
        const t0 = Date.now();
        while (!fs.existsSync(portFile)) { if (Date.now() - t0 > timeoutMs) throw new Error(`Chrome wrote no DevToolsActivePort in ${timeoutMs / 1000} s`); if (child.exitCode !== null) throw new Error('Chrome exited, code ' + child.exitCode); await sleep(100); }
        await sleep(100);
        const { port, browserPath } = parseDevToolsActivePort(fs.readFileSync(portFile, 'utf8'));
        assertListenerIsOurs(netstat(), port, child.pid);
        const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
        if (version.webSocketDebuggerUrl !== `ws://127.0.0.1:${port}${browserPath}`) throw new Error(`refused: /json/version on port ${port} names ${version.webSocketDebuggerUrl}, not this launch's ${browserPath}`);
        ownedPorts.set(port, child.pid);
        return {
            port, pid: child.pid,
            async newPage() {
                assertOwnedPort(port);
                const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
                if (!String(target.webSocketDebuggerUrl).startsWith(`ws://127.0.0.1:${port}/`)) throw new Error('refused: new target is not on our port');
                const page = await cdpSocket(target.webSocketDebuggerUrl, commandTimeoutMs);
                // A page dialog (alert, confirm, prompt) blocks every later command: accept it and log its text.
                page.dialogs = [];
                page.on('Page.javascriptDialogOpening', (p) => {
                    page.dialogs.push(`${p.type}: ${p.message}`);
                    onDialog(p);
                    page.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
                });
                await page.send('Page.enable');
                await guardPorts(page, refusePorts);
                await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
                return page;
            },
            async close() { ownedPorts.delete(port); kill(); },
        };
    } catch (e) { kill(); throw e; }
}
