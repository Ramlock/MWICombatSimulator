// Test: the tree page of the What-if runner (tools/whatif/branches/) in our own headless Chrome, on a real runner that makes a whole search on the synthetic simulation:
// it follows the search by itself, opens a step's ruled out list, and at every width scrolls one way only, its rows of columns joined to the one before.
// Usage: node tools/test/run-tests.mjs whatif-branches-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves a picture while it runs, one finished and one with the list open.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { createRunner } from '../whatif/runner/server.mjs';
import { loadScenario } from '../whatif/synthetic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), file = path.join(root, 'tools/test/synthetic/scenario.json');
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-branches-page-')), scenario = loadScenario(file);
const runner = createRunner({ resultsDir: path.join(tmp, 'results'), synthetic: file, branches: true, lowPriority: false }), url = await runner.listen(0);
const chrome = await launchChrome({ userDataDir: path.join(tmp, 'profile'), width: 1660, height: 1000 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    const size = (width, height = 1000) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const shot = async (name) => {
        if (!shots) return;
        fs.mkdirSync(shots, { recursive: true });
        const s = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
        fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(s.data, 'base64'));
    };
    // What a reader sees: no sideways scroll; every row's cards inside the window; the joined cards of one row level with each other.
    const layout = () => js(`(() => { const e = document.scrollingElement, rows = [...document.querySelectorAll('.row')];
        return { wide: e.scrollWidth - e.clientWidth, rows: rows.length, columns: document.querySelectorAll('.col').length, out: [...document.querySelectorAll('.card')].filter((c) => { const r = c.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5; }).length,
            level: rows.every((r) => new Set([...r.querySelectorAll('header + .node .card')].map((c) => Math.round(c.getBoundingClientRect().top))).size <= 1), from: document.querySelectorAll('.from').length }; })()`);
    await size(1660);
    await page.send('Page.navigate', { url: url + 'branches?lng=en' });
    check('no search yet: the page says so', await until(`document.getElementById('sub')?.textContent === 'No search here yet.'`));

    const r = await fetch(url + 'api/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...scenario.request, setups: scenario.players, players: scenario.players.map((p) => p.name), options: {} }) }), started = await r.json();
    check('the runner starts the made-up search', r.status === 200, JSON.stringify(started));
    await js(`window.__same = true`);
    check('the page finds it by itself and draws the setup', await until(`document.querySelectorAll('.card.root').length === 1 && /running|first/.test(document.getElementById('sub').textContent)`));
    check('running: the first change is being decided, its leader on top', await until(`document.querySelector('.col[data-step="0"][data-status="deciding"] .card.weighed') !== null`, 180000));
    check('running: a change that joined turns green, and the next column starts beside it', await until(`document.querySelector('.col[data-step="0"][data-status="taken"] .card.taken') !== null && document.querySelector('.col[data-step="1"][data-status="deciding"] .card.weighed .gain .whatif-gain') !== null`, 240000), await js(`document.getElementById('tree').innerText`));
    await shot('running');
    check('running: its ruled out list says it comes at the end', await js(`(async () => { document.querySelector('.col[data-status="deciding"] [data-list], .col[data-status="checking"] [data-list]')?.click(); for (let i = 0; i < 50 && !document.querySelector('.list'); i++) await new Promise((f) => setTimeout(f, 50)); return /saved when this step ends/.test(document.querySelector('.list')?.textContent ?? ''); })()`));
    check('the search ends, and the page says so with no reload', await until(`/^finished/.test(document.getElementById('sub').textContent) && window.__same === true`, 400000), await js(`document.getElementById('sub').textContent`));
    check('finished: the list of searches says so too', await until(`/finished/.test(document.getElementById('pick').selectedOptions[0]?.textContent ?? '')`, 10000), await js(`document.getElementById('pick').selectedOptions[0]?.textContent`));
    if (await js(`document.querySelector('.list') !== null`)) check('the list that was open now holds its rows', await until(`document.querySelectorAll('.list tbody tr').length > 0`, 10000));
    const steps = (await (await fetch(url + 'api/results/' + started.id)).json()).steps;
    check('finished: one green card for each change that joined', steps.length > 0 && await js(`document.querySelectorAll('.card.taken').length`) === steps.length, String(steps.length));
    await js(`document.querySelector('.list .ruled')?.click(), true`);
    await until(`!document.querySelector('.list')`, 5000);
    for (const width of [1920, 1660, 1366, 1000, 420]) {
        await size(width);
        await sleep(200);
        const l = await layout();
        check(`${width} px: no sideways scroll, every card inside, the top cards level, each further row says where it goes on from`, l.wide <= 0 && l.out === 0 && l.level && l.from === l.rows - 1, JSON.stringify(l));
    }
    await size(1660);
    await sleep(200);
    await shot('finished');
    check('a click on a count opens its list under the row, one row for each change it counts', await js(`(async () => { const b = document.querySelector('[data-list="0"]'), n = Number(/\\d+/.exec(b.textContent)[0]); b.click(); for (let i = 0; i < 50 && !document.querySelector('.list tbody'); i++) await new Promise((f) => setTimeout(f, 50)); return document.querySelectorAll('.list tbody tr').length === n && document.querySelector('[data-list="0"]').getAttribute('aria-expanded') === 'true'; })()`));
    check('the open list makes no sideways scroll', (await layout()).wide <= 0);
    await shot('ruled-out');
    for (const [lng, title] of [['pt', 'Ramos do What-if'], ['zh', 'What-if 分支']]) {
        await js(`(() => { const s = document.getElementById('lng'); s.value = '${lng}'; s.dispatchEvent(new Event('change')); return true; })()`);
        check(`${lng}: the page and its tree change language`, await until(`document.documentElement.lang === '${lng}' && document.querySelector('h1').textContent === '${title}' && document.querySelectorAll('.card.taken').length === ${steps.length}`));
        await shot('finished-' + lng);
    }
} finally {
    await chrome.close();
    await runner.close();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a file Chrome still holds: the temp folder keeps it */ }
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
