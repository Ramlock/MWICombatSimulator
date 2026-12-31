// Test: how the What-if window finds its runner and what it shows on the way, in the built page (dist/) in our own headless Chrome: one part for each
// row of the tables in docs/codebase/whatif-window.md, "Reaching the runner". The runner is a stand-in this test answers for, and so is the browser's
// permission (tools/page-link.mjs says what it copies); the same window on its real address, with a real runner and Chrome's own permission, is whatif-public-page.mjs.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-get-runner-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves a dark picture of each view.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist, TEST_VERSION } from '../page-link.mjs';
import { PAGE_URL, RUNNER_API, RUNNER_RETRY_MS, RUNNER_TIMEOUT_MS } from '../../src/whatif/runnerLink.mjs';
import { RUNNER_DOWNLOAD_URL, RUNNER_ZIP_URL } from '../../src/whatif/runnerDownload.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const locales = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));
const en = locales.en;

let version = null;      // what /api/version answers: an object, a text (not JSON), or null: no runner (the connection is cut, as a closed port fails)
let asked = [];          // every request to the runner, in order
let posted = [];         // the bodies of POST /api/places (answered with an error of its own: only the start is of interest here)
let holdLocales = null;  // a promise: while set, the page's locales/*/common.json wait for it (row 105)
const SAVED = 'aaaaaaaaaaaa';
const server = http.createServer(async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/frame') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><body style="margin:0;background:#222"><iframe id="f" src="/?lng=en" style="border:0;width:1900px;height:1000px"></iframe>'); }
    if (p.startsWith('/api/')) {
        asked.push(p);
        if (version === null) return req.socket.destroy();
        if (typeof version === 'string') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(version); }
        if (p === '/api/places' && req.method === 'POST') {
            let text = ''; for await (const part of req) text += part;
            posted.push(JSON.parse(text));
            res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end('{"error":"the stand-in runs no places"}');
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(p === '/api/version' ? version : p === '/api/results' ? [{ id: SAVED, finished: '2026-01-02T03:04:05.000Z', goal: 'profit', players: ['Player 1'] }] : p === '/api/places' ? [] : {}));
    }
    if (holdLocales && p.startsWith('/locales/')) await holdLocales;
    sendDist(req, res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'get-runner-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1920, height: 1080 });
const READY = `document.getElementById('selectZone')?.options.length > 3 && document.getElementById('buttonWhatIf')?.style.display === ''`;
// One tab per part, so each starts from a page that knows nothing (the language is named: the browser remembers the last one).
async function tab(permission, { before = '', at = '?lng=en' } = {}) {
    const page = await chrome.newPage();
    if (before) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: before });
    await linkRunner(page, base, permission);
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    const load = async (query = at) => { asked = []; await page.send('Page.navigate', { url: base + query }); return until(READY, 40000); };
    // Opens the window and, with it, the panes on the runner ("Set up the runner"), which stay open for the page load.
    const open = async (panes = true) => { await js(`document.getElementById('buttonWhatIf').click(), true`); const shown = await until(`document.getElementById('whatIfModal').classList.contains('show')`); if (panes) await js(`(() => { const b = document.getElementById('buttonWhatIfRunnerSetup'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()`); return shown; };
    const closeWindow = async () => { await js(`document.querySelector('#whatIfModal .btn-close').click(), true`); return until(`!document.getElementById('whatIfModal').classList.contains('show')`); };
    const view = (v, ms) => until(`document.getElementById('whatIfModal').dataset.runnerView === '${v}'`, ms);
    const viewNow = () => js(`document.getElementById('whatIfModal').dataset.runnerView`);
    const set = (state) => js(`window.__runnerPermission.set('${state}'), true`);
    const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
    const visible = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`);
    // The panes and notes on the runner as the user reads them: the texts of their visible leaves.
    const texts = () => js(`[...document.querySelectorAll('#whatIfRunnerPanes [data-i18n], .whatif-runner-note [data-i18n]')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim())`);
    const shot = async (name) => {
        if (!shots) return;
        fs.mkdirSync(shots, { recursive: true });
        await sleep(700);
        const [x, y, width, height] = await js(`(() => { const b = document.querySelector('#whatIfModal .modal-content').getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);
        fs.writeFileSync(path.join(shots, name), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 } })).data, 'base64'));
    };
    return { page, js, until, load, open, closeWindow, view, viewNow, set, click, visible, texts, shot, close: () => page.send('Page.close').catch(() => {}) };
}
const list = (o) => JSON.stringify(o);
// What each view's pane shows, as the keys of its texts in order, and with every pane the search itself, under its strip.
const CONNECT = ['get.why', 'get.startHeading', 'get.download', 'get.step1', 'get.step2', 'get.step3', 'get.connectHeading', 'link.connect', 'link.connectNote', 'get.linuxHeading', 'get.linuxDownload', 'get.linuxStep1', 'get.linuxStep2', 'get.linuxStep3', 'get.linuxStep4', 'get.linuxReport'];
const at = (w, key) => key.split('.').reduce((o, k) => o[k], w);
const shows = async (t, name, keys, w = en) => { const got = await t.texts(), want = keys.map((k) => at(w, k)); check(`${name}: the window shows that pane's texts and no other pane's`, list(got) === list(want), list(got)); check(`${name}: the search is there too, under the strip, and may start`, await t.visible('#whatIfPageStrip') && await t.visible('#buttonWhatIfSearch') && !(await t.js(`document.getElementById('buttonWhatIfSearch').disabled`))); };

try {
    // ---- Never connected (prompt): Connect, and nothing asked before the click ----
    {
        version = TEST_VERSION;
        const t = await tab('prompt');
        check('prompt: the page loads and the What-if button shows', await t.load());
        check('prompt: the window opens on the Connect pane', await t.open() && await t.view('connect'), await t.viewNow());
        await shows(t, 'prompt', CONNECT);
        await sleep(RUNNER_RETRY_MS + 1000);
        check('prompt: the page has asked the runner nothing, at load or at the open', asked.length === 0, list(asked));
        check('prompt: the two links are the two constants, in a new tab that cannot reach back', list(await t.js(`['linkWhatIfRunner', 'linkWhatIfRunnerLinux'].map((id) => { const a = document.getElementById(id); return [a.href, a.target, a.rel]; })`)) === list([[RUNNER_DOWNLOAD_URL, '_blank', 'noopener'], [RUNNER_ZIP_URL, '_blank', 'noopener']]));
        check('prompt: no version in the title bar', await t.js(`document.getElementById('whatIfVersion').textContent`) === '');
        await t.click('#buttonWhatIfRunnerSetup');
        check('prompt: the button closes the pane, and opens it again', !(await t.visible('#whatIfGetRunner')) && (await t.click('#buttonWhatIfRunnerSetup'), await t.visible('#whatIfGetRunner')));
        check('prompt: the Connect button is in view without scrolling, and nothing scrolls sideways', await t.js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'), c = document.getElementById('buttonWhatIfConnect').getBoundingClientRect(); return c.bottom <= innerHeight && b.scrollWidth <= b.clientWidth; })()`));
        check('prompt: the page is dark', await t.js(`document.body.classList.contains('dark-mode')`));
        await t.shot('01-connect.png');
        // The browser's own prompt stays open longer than a request may take: the request waits behind it.
        await t.click('#buttonWhatIfConnect');
        await sleep(RUNNER_TIMEOUT_MS + 1500);
        check('Connect: while the browser asks, the pane stays, its button off, and no request left the browser', await t.viewNow() === 'connect' && await t.js(`document.getElementById('buttonWhatIfConnect').disabled`) && asked.length === 0, list(asked));
        await t.set('granted');
        check('Connect, then Allow: the same click ends on the search', await t.view('search') && await t.visible('#buttonWhatIfSearch') && asked[0] === '/api/version' && asked.filter((a) => a === '/api/version').length === 1, list(asked));
        check('connected: the version in the title bar, no pane, no warning', (await t.js(`document.getElementById('whatIfVersion').textContent`)).includes('test-runner') && !(await t.js(`[...document.querySelectorAll('.whatif-runner-pane, .whatif-runner-note')].some((e) => e.getClientRects().length)`)));
        check('connected: the earlier searches are listed', await t.until(`document.getElementById('selectWhatIfResult').options.length === 1`));
        await t.shot('02-search-connected.png');
        await t.close();
    }
    {
        const t = await tab('prompt');
        await t.load(); await t.open(); await t.view('connect');
        await t.click('#buttonWhatIfConnect'); await sleep(300); await t.set('denied');
        check('Connect, then Block: the undo pane', await t.view('blocked') && asked.length === 0, list(asked));
        await t.close();
    }
    // ---- The strip in the view 'connect': the runner may be there, so Connect stands there and Places can be ticked, with the set-up closed ----
    const tick = (t) => t.js(`(() => { const b = document.getElementById('whatIfLever_places'); if (!b.checked) b.click(); return b.checked; })()`);
    const off = (t) => t.js(`(() => { const b = document.getElementById('whatIfLever_places'); return b.disabled && !b.checked && b.closest('.form-check').dataset.off === ${JSON.stringify(en.places.needsRunnerBadge)}; })()`);
    const text = (t, sel) => t.js(`document.querySelector(${JSON.stringify(sel)}).textContent.trim()`);
    const strip = async () => { asked = []; posted = []; const t = await tab('prompt'); await t.load(); await t.open(false); await t.view('connect'); return t; };
    {
        version = TEST_VERSION;
        const t = await strip();
        check('strip: Connect and what the browser will ask, with the set-up closed', await t.visible('#buttonWhatIfStripConnect') && await t.visible('#whatIfPageStrip [data-i18n$="link.connectNote"]') && !(await t.visible('#whatIfPageStrip [data-i18n$="link.brave"]')) && !(await t.visible('#whatIfGetRunner')));
        check('strip: Places can be ticked, and nothing says it needs the runner', !(await t.js(`document.getElementById('whatIfLever_places').disabled`)) && await tick(t) && await t.visible('#whatIfPlacesSetup'));
        await sleep(RUNNER_RETRY_MS + 500);
        check('strip: nothing is asked before a click', asked.length === 0, list(asked));
        await t.shot('00-strip.png');
        await t.click('#buttonWhatIfStripConnect'); await sleep(300); await t.set('granted');
        check('strip: Connect, then Allow: connected, the strip is gone', await t.view('search') && !(await t.visible('#whatIfPageStrip')) && posted.length === 0, list(asked));
        await t.close();
    }
    {
        const t = await strip();
        await tick(t); await t.click('#buttonWhatIfSearch'); await sleep(300);
        check('Start with Places: while the browser asks, nothing is sent and the button is off', asked.length === 0 && posted.length === 0 && await t.js(`document.getElementById('buttonWhatIfSearch').disabled`), list(asked));
        await t.set('granted');
        const t0 = Date.now(); while (!posted.length && Date.now() - t0 < 30000) await sleep(100);
        check('Start with Places, then Allow: the same click connects and starts the run', await t.viewNow() === 'search' && asked[0] === '/api/version' && posted.length === 1 && posted[0].places.length > 1 && !!posted[0].request, await text(t, '#whatIfMessage'));
        await t.close();
    }
    for (const [what, answer, permission, view, sel, no] of [['Allow, no runner', null, 'granted', 'waiting', '#buttonWhatIfSearch', true], ['Block', TEST_VERSION, 'denied', 'blocked', '#buttonWhatIfSearch', true], ['Allow, no runner', null, 'granted', 'waiting', '#buttonWhatIfStripConnect', false]]) {
        version = answer;
        const t = await strip();
        if (no) await tick(t);
        await t.click(sel); await sleep(300); await t.set(permission);
        const name = `${no ? 'Start with Places' : 'strip, Connect'}, then ${what}`;
        check(`${name}: the pane that says so opens by itself, and no run starts`, await t.view(view) && await t.visible(`.whatif-runner-pane[data-on-view="${view}"]`) && posted.length === 0);
        if (no) check(`${name}: the message line says it too, and the tick is off and greyed out until there is a runner`, await t.until(`document.getElementById('whatIfMessage').textContent.trim() === ${JSON.stringify(en.link[view])}`, 5000) && await off(t) && await t.js(`(() => { const b = document.getElementById('buttonWhatIfSearch'); return !b.disabled && b.textContent === ${JSON.stringify(en.start)}; })()`), await text(t, '#whatIfMessage'));
        if (no && view === 'waiting') { version = TEST_VERSION; check(`${name}: once the runner answers, the line is gone and the tick is back`, await t.view('search', RUNNER_RETRY_MS + 3000) && await text(t, '#whatIfMessage') === '' && await t.js(`!document.getElementById('whatIfLever_places').disabled && document.getElementById('whatIfLever_places').checked`)); }
        await t.close();
    }

    // ---- The same pane in the other languages (the page's own ?lng=) ----
    for (const l of ['pt', 'zh']) {
        const t = await tab('prompt', { at: '?lng=' + l });
        check(`${l}: the window opens on the Connect pane`, await t.load() && await t.open() && await t.view('connect'));
        await t.until(`document.querySelector('#whatIfGetRunner [data-i18n$="get.why"]').textContent.trim() === ${JSON.stringify(locales[l].get.why)}`);
        await shows(t, l, CONNECT, locales[l]);
        await t.shot(`01-connect-${l}.png`);
        await t.close();
    }

    // ---- Allowed before ----
    {
        version = TEST_VERSION;
        const t = await tab('granted');
        await t.load();
        await sleep(1000);
        check('granted: nothing is asked at page load', asked.length === 0, list(asked));
        check('granted: the window opens on the search with no click', await t.open() && await t.view('search', 3000));
        await t.closeWindow();
        // The runner is closed, then started again.
        version = null; asked = [];
        check('granted, no runner: the window says it is not running', await t.open() && await t.view('waiting'));
        await shows(t, 'not running', ['link.waiting', 'link.waitingOld', 'link.getNew']);
        check('not running: Places is off and greyed out, needing the runner', await off(t));
        check('not running: the link is the download', await t.js(`document.querySelector('[data-on-view="waiting"] [data-runner-get]').href`) === RUNNER_DOWNLOAD_URL);
        await t.shot('03-not-running.png');
        asked = []; await sleep(3 * RUNNER_RETRY_MS + 500);
        check('not running: it asks again every 3 s while the window is open', asked.length >= 2 && asked.length <= 4 && asked.every((a) => a === '/api/version'), list(asked));
        await t.closeWindow(); await sleep(200); asked = []; await sleep(RUNNER_RETRY_MS + 1500);
        check('not running: a closed window asks nothing', asked.length === 0, list(asked));
        await t.open(); await t.view('waiting');
        version = TEST_VERSION;
        check('the runner starts: the window switches to the search by itself', await t.view('search', RUNNER_RETRY_MS + 3000));
        asked = []; await sleep(RUNNER_RETRY_MS + 1000);
        check('connected: the window stops asking for the version', !asked.includes('/api/version'), list(asked));
        await t.close();
    }

    // ---- The answer's version ----
    {
        version = { ...TEST_VERSION, engine: '0123abcd' };
        const t = await tab('granted');
        await t.load(); await t.open();
        check('another engine: the search, with one warning line and its link', await t.view('search') && await t.visible('#whatIfEngineNote') && (await t.texts()).includes(en.link.engine) && await t.js(`document.querySelector('#whatIfEngineNote a').href`) === RUNNER_DOWNLOAD_URL && !(await t.visible('[data-on-view="old"]')));
        check('another engine: a search may start', !(await t.js(`document.getElementById('buttonWhatIfSearch').disabled`)) && !(await t.js(`document.getElementById('whatIfLever_places').disabled`)));
        await t.shot('04-engine-warning.png');
        await t.closeWindow();

        version = { ...TEST_VERSION, engine: await t.js(`[...document.scripts].map((s) => /bundle\\.([0-9a-f]+)\\.js/.exec(s.src)?.[1]).find(Boolean)`) };
        await t.open(); await t.until(`document.getElementById('whatIfEngineNote').hidden`);
        check('the page\'s own engine: no warning', await t.viewNow() === 'search' && !(await t.visible('#whatIfEngineNote')));
        await t.closeWindow();

        for (const [what, v] of [['a lower format', { ...TEST_VERSION, api: RUNNER_API - 1 }], ['no format named', { runner: '0.1.0', engine: '0123abcd' }]]) {
            version = v;
            await t.open();
            check(`${what}: the window says the runner is too old, with the link`, await t.view('old') && (await t.texts()).includes(en.link.old) && await t.visible('.whatif-runner-note[data-on-view="old"] a') && !(await t.visible('#whatIfEngineNote')));
            check(`${what}: a search can start (in the page), a run of places cannot, with its reason`, await t.js(`!document.getElementById('buttonWhatIfSearch').disabled`) && await off(t));
            await t.until(`document.getElementById('selectWhatIfResult').options.length === 1`);
            asked = []; await t.click('#buttonWhatIfLoad'); await sleep(500);
            check(`${what}: a finished search is still listed and loaded`, asked.includes('/api/results/' + SAVED), list(asked));
            if (v.api !== undefined) { await t.page.send('Page.reload'); await t.until(READY, 40000); await t.open(); await t.view('old'); await t.shot('05-runner-too-old.png'); }
            await t.closeWindow();
        }

        version = { ...TEST_VERSION, api: RUNNER_API + 1 };
        await t.open();
        check('a higher format: the window says the page is older', await t.view('newer'));
        await shows(t, 'page older', ['link.newer', 'link.reload']);
        await t.shot('06-page-older.png');
        await t.js(`window.__here = 1, true`);
        await t.click('#buttonWhatIfReload');
        check('page older: the button reloads the page', await t.until(`window.__here === undefined && ${READY}`, 40000));

        version = '<!doctype html><p>another program</p>';
        await t.open();
        check('an answer that is not a runner\'s: another program holds the port', await t.view('other'));
        await shows(t, 'another program', ['link.other', 'link.connect']);
        await t.shot('07-port-in-use.png');
        version = TEST_VERSION;
        await t.click('[data-on-view="other"] [data-runner-connect]');
        check('another program: Connect asks again and reaches the runner', await t.view('search'));
        await t.close();
    }

    // ---- Blocked ----
    {
        version = TEST_VERSION;
        const t = await tab('denied');
        await t.load(); await t.open();
        check('denied: the undo pane', await t.view('blocked'));
        await shows(t, 'denied', ['link.blocked', 'link.blockedUndo', 'link.blockedAddress']);
        check('denied: the address to copy is this browser\'s settings page for the site', await t.js(`document.getElementById('whatIfSiteSettings').textContent`) === 'chrome://settings/content/siteDetails?site=https%3A%2F%2Framlock.github.io');
        await sleep(RUNNER_RETRY_MS + 500);
        check('denied: nothing is asked', asked.length === 0, list(asked));
        await t.shot('08-blocked.png');
        await t.set('granted');
        check('denied, then allowed in the settings: the open window connects', await t.view('search'));
        await t.close();
    }

    // ---- A browser without the permission ----
    {
        version = TEST_VERSION;
        const t = await tab('unknown');
        await t.load(); await sleep(500);
        check('no such permission: nothing is asked at page load', asked.length === 0, list(asked));
        check('no such permission, a runner that answers: the search', await t.open() && await t.view('search'));
        await t.closeWindow();
        version = null;
        check('no such permission, no answer: this browser cannot reach it', await t.open() && await t.view('unsupported'));
        await shows(t, 'browser cannot', ['link.unsupported', ...CONNECT.filter((k) => k !== 'link.connectNote')]);
        await t.shot('09-browser-cannot.png');
        await t.close();
        const b = await tab('prompt', { before: 'navigator.brave = { isBrave: async () => true };' });
        await b.load(); await b.open(); await b.view('connect');
        await shows(b, 'Brave', CONNECT.map((k) => (k === 'link.connectNote' ? 'link.brave' : k)));
        check('Brave: the strip has its own note beside Connect', await b.visible('#buttonWhatIfStripConnect') && await b.visible('#whatIfPageStrip [data-i18n$="link.brave"]') && !(await b.visible('#whatIfPageStrip [data-i18n$="link.connectNote"]')));
        await b.shot('10-brave.png');
        await b.close();
    }

    // ---- Inside another page ----
    {
        version = TEST_VERSION;
        const t = await tab('granted');
        asked = [];
        await t.page.send('Page.navigate', { url: base + 'frame' });
        const inner = (x) => `(() => { const w = document.getElementById('f')?.contentWindow, document_ = w?.document; if (!document_) return false; return ((document, window) => (${x}))(document_, w); })()`;
        check('framed: the page loads', await t.until(inner(READY), 40000));
        await t.js(inner(`(document.getElementById('buttonWhatIf').click(), document.getElementById('buttonWhatIfRunnerSetup').click(), true)`));
        check('framed: the window says to open the page directly, with its address', await t.until(inner(`document.getElementById('whatIfModal').dataset.runnerView === 'framed' && document.getElementById('linkWhatIfPage').href === '${PAGE_URL}' && document.getElementById('linkWhatIfPage').getClientRects().length > 0`)));
        await sleep(RUNNER_RETRY_MS + 500);
        check('framed: nothing is asked, though the permission is granted', asked.length === 0, list(asked));
        if (shots) { await sleep(500); fs.writeFileSync(path.join(shots, '11-framed.png'), Buffer.from((await t.page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1900, height: 260, scale: 1 } })).data, 'base64')); }
        await t.close();
    }

    // ---- The button waits for the window's strings (TODO row 105) ----
    {
        version = TEST_VERSION;
        const t = await tab('granted');
        let release;
        holdLocales = new Promise((r) => { release = r; });
        await t.page.send('Network.enable');
        await t.page.send('Network.setCacheDisabled', { cacheDisabled: true }); // the held fetch must reach the server
        await t.page.send('Page.navigate', { url: base });
        await t.until(`document.getElementById('selectZone')?.options.length > 3`, 40000);
        await sleep(1500);
        check('strings held: the What-if button stays hidden while the strings are not loaded', await t.js(`document.getElementById('buttonWhatIf').style.display !== ''`));
        release(); holdLocales = null;
        check('strings loaded: the button shows', await t.until(READY, 30000));
        check('strings loaded: an open at once shows no raw key', await t.open() && await t.view('search') && !(await t.js(`document.getElementById('whatIfModal').innerText.includes('whatIf.')`)));
        await t.close();
    }
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
