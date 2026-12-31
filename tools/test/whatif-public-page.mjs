// Test, end to end: the built page at its real public address (https://ramlock.github.io/MWICombatSimulator/dist/) in our own headless Chrome, a real
// What-if runner (tools/whatif/runner/server.mjs, answering its runs from the synthetic scenario) and Chrome's own loopback permission, not a stand-in.
// Allowed: Connect, a search started and followed to its result, an earlier result loaded after a reload. Blocked: the undo pane, and the runner is sent nothing.
// How the address is made ours: Chrome maps the host to this test's own HTTPS server (--host-resolver-rules; the certificate is made here, in a folder
// removed at the end). That server is on this computer, and a page from this computer may reach it with no permission at all, so
// --ip-address-space-overrides marks the server as a public one; the checks "before any permission" and "blocked" fail without it.
// The runner listens on a free port, never 8787: tools/page-link.mjs swaps the address, and nothing else, from outside the page.
// Needs a built dist/ (npx webpack), network for the page's CDN scripts and the market prices, and openssl (Git for Windows brings one).
// Usage: node tools/test/run-tests.mjs whatif-public-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. Docs: docs/codebase/whatif-window.md, "Reaching the runner".
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist } from '../page-link.mjs';
import { createRunner } from '../whatif/runner/server.mjs';
import { PAGE_ORIGIN, PAGE_URL } from '../../src/whatif/runnerLink.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'public-page-'));

// ---- The public site, on this computer ----
const key = path.join(tmp, 'key.pem'), cert = path.join(tmp, 'cert.pem'), host = new URL(PAGE_URL).hostname, sitePath = new URL(PAGE_URL).pathname;
const gitSsl = 'C:/Program Files/Git/usr/bin/openssl.exe';
execFileSync(fs.existsSync(gitSsl) ? gitSsl : 'openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', `/CN=${host}`, '-addext', `subjectAltName=DNS:${host}`], { stdio: 'ignore' });
const site = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    if (!req.url.startsWith(sitePath)) { res.writeHead(404); return res.end(); }
    req.url = '/' + req.url.slice(sitePath.length);
    sendDist(req, res);
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const sitePort = site.address().port;

// ---- The real runner ----
// The scenario without its pause per run (300 ms, there for a person to watch): with it the search outlasts this test.
const scenario = JSON.parse(fs.readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8')), scenarioFile = path.join(tmp, 'scenario.json');
scenario.model.msPerRun = 0;
fs.writeFileSync(scenarioFile, JSON.stringify(scenario));
const runner = createRunner({ resultsDir: path.join(tmp, 'results'), synthetic: scenarioFile });
const asked = []; // every request that reached it: method, path, origin
runner.server.on('request', (req) => asked.push(`${req.method} ${req.url} ${req.headers.origin}`));
const runnerBase = await runner.listen(0);

const launch = (name) => launchChrome({ userDataDir: path.join(tmp, name), width: 1920, height: 1080, extraArgs: [
    `--host-resolver-rules=MAP ${host}:443 127.0.0.1:${sitePort}`, '--ignore-certificate-errors', `--ip-address-space-overrides=127.0.0.1:${sitePort}=public`] });
async function open(chrome) {
    const page = await chrome.newPage();
    await linkRunner(page, runnerBase, null); // null: Chrome's own permission
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    const load = async () => { await page.send('Page.navigate', { url: PAGE_URL + '?lng=en' }); return until(`document.getElementById('selectZone')?.options.length > 3 && document.getElementById('buttonWhatIf')?.style.display === ''`, 40000); };
    const openWindow = async () => { await js(`document.getElementById('buttonWhatIf').click(), true`); return until(`document.getElementById('whatIfModal').classList.contains('show')`); };
    const view = (v, ms) => until(`document.getElementById('whatIfModal').dataset.runnerView === '${v}'`, ms);
    const viewNow = () => js(`document.getElementById('whatIfModal').dataset.runnerView`);
    const permission = () => js(`navigator.permissions.query({ name: 'loopback-network' }).then((s) => s.state)`);
    const allow = (setting) => page.send('Browser.setPermission', { origin: PAGE_ORIGIN, permission: { name: 'loopback-network' }, setting });
    const text = (id) => js(`document.getElementById('${id}').textContent.trim()`);
    const shot = async (name) => {
        if (!shots) return;
        fs.mkdirSync(shots, { recursive: true });
        await sleep(700);
        fs.writeFileSync(path.join(shots, name), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    };
    return { page, js, until, load, openWindow, view, viewNow, permission, allow, text, shot };
}

let chrome = null;
try {
    // ---- Blocked ----
    chrome = await launch('blocked');
    {
        const t = await open(chrome);
        check('the page loads at its public address, in a secure context', await t.load() && (await t.js('location.href')).startsWith(PAGE_URL) && await t.js('isSecureContext'), await t.js('location.href'));
        check('before any permission: Chrome says it would ask', await t.permission() === 'prompt', await t.permission());
        check('before any permission: the window opens on the Connect pane, the runner was sent nothing', await t.openWindow() && await t.view('connect') && asked.length === 0, JSON.stringify(asked));
        check('before any permission: Connect is on the strip and Search places can be clicked, with the set-up closed', await t.js(`document.getElementById('buttonWhatIfStripConnect').getClientRects().length > 0 && !document.getElementById('buttonWhatIfPlaces').disabled && document.getElementById('whatIfRunnerPanes').hidden`));
        const direct = await t.js(`fetch(${JSON.stringify(runnerBase.replace(/\/$/, '') + '/api/version')}, { targetAddressSpace: 'loopback' }).then(() => 'answered', (e) => e.name)`);
        check('before any permission: Chrome itself holds the page back from the runner', direct === 'TypeError' && asked.length === 0, direct + ' ' + JSON.stringify(asked));
        await t.allow('denied');
        check('blocked: the open window turns to the undo pane by itself', await t.view('blocked'), await t.viewNow());
        await t.shot('12-public-blocked.png');
        await t.load(); await t.openWindow();
        check('blocked: the undo pane again after a reload', await t.view('blocked'), await t.viewNow());
        await sleep(4000);
        check('blocked: the runner was never reached', asked.length === 0, JSON.stringify(asked));
    }
    await chrome.close();

    // ---- Allowed ----
    chrome = await launch('allowed');
    {
        const t = await open(chrome);
        await t.load(); await t.openWindow();
        check('a new browser: the Connect pane', await t.view('connect'), await t.viewNow());
        await t.allow('granted');
        check('allowed: the window connects', await t.view('search'), await t.viewNow());
        check('allowed: every request came from the public origin, the version first', asked.length > 0 && asked[0] === `GET /api/version ${PAGE_ORIGIN}` && asked.every((a) => a.endsWith(' ' + PAGE_ORIGIN)), JSON.stringify(asked));
        check('allowed: page and runner of one checkout, no warning line', await t.js(`document.getElementById('whatIfEngineNote').getClientRects().length === 0`), await t.text('whatIfVersion'));
        await t.js(`(() => { for (const i of document.querySelectorAll('#whatIfBudgets input')) i.value = '1000000'; document.getElementById('buttonWhatIfSearch').click(); return true; })()`);
        check('a search starts from the page', await t.until(`document.getElementById('buttonWhatIfSearch').textContent === 'Stop'`, 60000), await t.text('whatIfMessage'));
        check('the start was a POST with its OPTIONS before it', asked.some((a) => a === `OPTIONS /api/search ${PAGE_ORIGIN}`) && asked.some((a) => a === `POST /api/search ${PAGE_ORIGIN}`), JSON.stringify(asked.slice(0, 12)));
        check('its progress is drawn while it runs', await t.until(`document.getElementById('whatIfProgress').textContent.trim().length > 0`, 60000));
        await t.shot('13-public-search-running.png');
        const t0 = Date.now();
        const done = await t.until(`document.getElementById('whatIfState').textContent.trim() !== '' && document.getElementById('buttonWhatIfSearch').textContent === 'Start' && document.getElementById('whatIfResult').textContent.trim().length > 0`, 10 * 60000);
        console.log(`     (the search took ${Math.round((Date.now() - t0) / 1000)} s from its first progress; state: ${await t.text('whatIfState')})`);
        check('the search ends and its result is drawn', done, await t.text('whatIfMessage'));
        await t.shot('14-public-result.png');
        const drawn = await t.text('whatIfResult');
        await t.load(); await t.openWindow();
        check('after a reload the window connects with no click', await t.view('search'), await t.viewNow());
        check('the finished search is in the list', await t.until(`document.getElementById('selectWhatIfResult').options.length >= 1`));
        if (!(await t.text('whatIfResult'))) await t.js(`document.getElementById('buttonWhatIfLoad').click(), true`);
        check('loading it draws the same result', await t.until(`document.getElementById('whatIfResult').textContent.trim() === ${JSON.stringify(drawn)}`), (await t.text('whatIfResult')).slice(0, 200));
    }
} catch (e) { check('the test ran to its end', false, e.stack); }
finally {
    await chrome?.close().catch(() => {});
    site.closeAllConnections(); site.close(); await runner.close();
    await sleep(1000);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome still holds a file of its profile */ }
}
console.log(failed ? `FAILED ${failed}` : 'PASS');
process.exit(failed ? 1 : 0);
