// Test, end to end: the What-if window walked through its states with the runner (docs/codebase/whatif-window-states.md): a real runner on a free port
// (tools/whatif/runner/server.mjs) that answers its runs from an invented scenario (tools/whatif/synthetic.mjs), under the rules of window-walk/rules.mjs.
// The runner not allowed yet; a search of three players with equipment, stopped, resumed, the page reloaded while it runs, a second tab beside it, the runner
// gone in the middle and back; a dungeon; a run of places stopped, resumed and finished.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-walk-runner-page.mjs -- [--shots <dir>] [--root <dir>]   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve, browser, setUp, choose, drive, report, check, say, finish, en, sleep, scenario } from './window-walk/drive.mjs';
import { createRunner } from '../whatif/runner/server.mjs';
import { dungeonRun, loadPrices, DEFAULT_PRICES } from '../whatif/engine.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'walk-runner-')), DEN = '/actions/combat/chimerical_den', RUNS = 6.29;
const file = path.join(tmp, 'scenario.json'), { goal, levers, ...request } = scenario.request, perRun = dungeonRun(DEN, 0, loadPrices(DEFAULT_PRICES)).perRun, perDay = RUNS * 24 * scenario.players.length;
// The levers and the goal are the window's own. A pause per run, so that every stage lasts long enough to be looked at.
fs.writeFileSync(file, JSON.stringify({ ...scenario, request, places: { [`${DEN}#0`]: { lootPerDay: perDay * perRun.net } }, model: { ...scenario.model, msPerRun: 200, dungeon: { completedPerHour: RUNS, runsSd50: 0.04, failedShare: 0.004, tokenValuePerDay: perDay * perRun.tokenValue, perRun } } }));
let runner = null, address = null;
const up = async () => { runner = createRunner({ resultsDir: path.join(tmp, 'results'), synthetic: file }); address = new URL(await runner.listen(0)); };
const down = async () => { const r = runner; runner = null; await r.close(); };
// The page's server passes the runner's requests on; with no runner the connection is cut, as a closed port does.
const site = await serve((req, res) => {
    if (!runner) return req.socket.destroy();
    const { origin, host, ...headers } = req.headers, on = http.request({ host: address.hostname, port: address.port, path: req.url, method: req.method, headers: { ...headers, host: address.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    on.on('error', () => res.destroy());
    req.pipe(on);
});
const b = await browser({ base: site.base, short: {} });
const START = '#buttonWhatIfSearch', reads = (t, word, ms = 60000) => t.until(`document.querySelector('${START}').textContent === ${JSON.stringify(word)} && !document.querySelector('${START}').disabled`, ms);
const view = (t) => t.js(`document.getElementById('whatIfModal').dataset.runnerView`);
async function connect(t) {
    await t.click('#buttonWhatIfStripConnect');
    await t.js(`window.__runnerPermission.set('granted'), window.__runnerRecords = true`);
    return t.until(`!['connect', 'checking', 'waiting'].includes(document.getElementById('whatIfModal').dataset.runnerView)`);
}
try {
    await up();
    const t = await b.tab();
    check('the page loads', await t.load());
    await setUp(t, { searched: 3, levers: ['equip', 'foods', 'drinks'] });
    await t.visit('the runner not allowed yet');
    check('Connect: the runner answers', await connect(t), await view(t));
    await t.visit('connected');

    // ---- A search in the runner ----
    await choose(t, { searched: 3, levers: ['equip', 'foods', 'drinks'] });
    const plan = (row, n) => ({ foods: 'skip0', drinks: 'accept', screen: 'natural', step: n ? 'skip' : 'accept' })[row.kind] ?? 'natural';
    await t.click(START);
    check('Start: the search runs in the runner', await reads(t, en.stop) && !!runner.running, await t.js(`document.getElementById('whatIfMessage').textContent`));
    await drive(t, plan, { stopAt: (row) => row.kind === 'drinks' && row.phase !== 'no-round' });
    await t.click(START);
    check('Stop: it stops', await reads(t, en.resume));
    await sleep(500);
    say(`${await t.visitAtRest('runner: stopped')} figures compared with the record`);
    await t.click(START);
    check('Resume: it goes on', await reads(t, en.stop));
    await t.visit('runner: just resumed');
    await drive(t, plan, { stopAt: () => true }); // whatever runs now: on a busy PC the stage of the stop can be over by here

    // ---- The runner gone in the middle, and back ----
    await down();
    check('the runner gone: the window says so', await t.until(`document.getElementById('whatIfMessage').textContent.trim() !== '' || document.getElementById('whatIfModal').dataset.runnerView !== 'search'`), await view(t));
    await sleep(1500);
    await t.visit('runner: gone while it searched');
    await up();
    check('the runner back: its search can go on', await reads(t, en.resume, 30000), `${await view(t)}, ${await t.js(`document.querySelector('${START}').textContent`)}`);
    await t.visit('runner: back');
    await t.click(START);
    check('Resume after it: the search goes on', await reads(t, en.stop), `${await view(t)}, ${await t.js(`(() => { const b = document.querySelector('${START}'); return b.textContent + (b.disabled ? ' (disabled)' : '') + ', ' + document.getElementById('whatIfMessage').textContent; })()`)}`);
    await drive(t, plan);
    check('it ends', await t.until(`__walk.state() === 'done'`), await t.state());
    await sleep(500);
    say(`${await t.visitAtRest('runner: finished')} figures compared with the record`);
    await report(t, 'with the runner');

    // ---- The page reloaded while a search runs, and a second tab: each follows it by itself ----
    await choose(t, { searched: 3, levers: ['foods', 'drinks'] });
    await t.js(`__walk.again(), true`);
    await t.click(START);
    check('another search runs in the runner', await reads(t, en.stop) && !!runner.running);
    const id = runner.running, follows = async (tab) => await tab.load() && await tab.open() && await connect(tab) && await reads(tab, en.stop) && runner.running === id;
    check('after a reload the window follows the search that runs', await follows(t), `${await view(t)}, ${await t.js(`document.getElementById('whatIfMessage').textContent`)}`);
    await t.visit('runner: reloaded while it runs');
    const second = await b.tab();
    check('in a second tab too', await follows(second), await second.js(`document.getElementById('whatIfMessage').textContent`));
    await second.visit('runner: a second tab');
    await report(second, 'the second tab');
    await second.page.send('Page.close').catch(() => {});
    await drive(t, () => 'natural');
    check('the followed search ends', await t.until(`__walk.state() === 'done'`), await t.state());
    await sleep(500);
    say(`${await t.visitAtRest('runner: the followed search finished')} figures compared with the record`);
    await report(t, 'a followed search');

    // ---- A dungeon ----
    await choose(t, { searched: 3, levers: ['equip', 'foods'], place: `(o) => o.value === ${JSON.stringify(DEN)}` });
    await t.visit('dungeon: the setup');
    await t.js(`__walk.again(), true`);
    await t.click(START);
    check('a dungeon search starts', await reads(t, en.stop), await t.js(`document.getElementById('whatIfMessage').textContent`));
    await t.js(`__walk.again(), true`);
    const named = (row) => ({ ...row, kind: 'dungeon ' + row.kind });
    await drive(t, (row) => ({ 'dungeon foods': 'accept', 'dungeon step': 'skip' })[row.kind] ?? 'natural', { named });
    check('the dungeon search ends', await t.until(`__walk.state() === 'done'`), await t.state());
    await sleep(500);
    say(`${await t.visitAtRest('dungeon: finished')} figures compared with the record`);
    await report(t, 'a dungeon');

    // ---- A run of places ----
    await choose(t, { searched: 3, levers: ['equip'] });
    await t.js(`(() => {
        document.getElementById('whatIfLever_places').click();
        const each = (sel) => [...document.querySelectorAll('#whatIfPlacesPicker input' + sel)]; // the picker is drawn again after every press
        for (let c; (c = each('[data-place]:checked')[0]);) c.click();
        for (const i of [0, 3, 6]) each('[data-place$="#0"]')[i].click();
        document.getElementById('whatIfSurvival_triggers').click(); // the stand-in runs have no triggers
        return true; })()`);
    check('three places are ticked', await t.js(`document.querySelectorAll('#whatIfPlacesPicker input[data-place]:checked').length`) === 3);
    await t.visit('places: the setup');
    await t.js(`__walk.again(), true`);
    await t.click(START);
    check('a run of places starts', await reads(t, en.stop), await t.js(`document.getElementById('whatIfMessage').textContent`));
    await t.until(`document.querySelectorAll('#whatIfPlacesRun [data-place-row]').length > 0`);
    await t.visit('places: runs');
    await t.until(`/search/i.test(document.getElementById('whatIfPlacesRun').textContent)`);
    await t.visit('places: a place is searched');
    await t.click(START);
    check('Stop: the run of places stops', await reads(t, en.resume, 120000));
    await t.visit('places: stopped');
    await t.click(START);
    check('Resume: it goes on', await reads(t, en.stop));
    check('the run of places ends', await reads(t, en.start, 900000) && await t.state() === 'done', await t.js(`document.querySelector('${START}').textContent`));
    await sleep(500);
    await t.visit('places: finished');
    check('a place\'s own search opens', await t.click('#whatIfPlacesRun [data-place-open]:not([disabled])'));
    await sleep(800);
    await t.visit('places: a place\'s search on show');
    await report(t, 'a run of places');
    const rowPresses = await t.js(`__walk.rowsPressed()`);
    check(`rows of Search progress were opened and closed by the button and by the row (${rowPresses} presses)`, rowPresses > 20);
    say('states seen: ' + Object.keys(await t.js(`__walk.seen`)).sort().join(', '));
} catch (err) { check('the walk goes on to its end', false, err.stack); } finally { await b.close(); site.close(); if (runner) await runner.close(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a file is still held */ } }
finish();
