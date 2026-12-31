// Test, end to end: the What-if window with no runner, in the built page (dist/) in our own headless Chrome: Start searches in the page itself, with real
// simulations of the invented party (tools/test/synthetic/scenario.json), in Web Workers on every core. Stop and Resume, a reload during the search and its
// Resume, a second tab, a runner that connects during the search, the finished search in "Earlier searches", and search over places left to the runner.
// The search itself (its result against Node's) is whatif-page-search.mjs; how the window finds a runner is whatif-get-runner-page.mjs.
// The search is made short from outside the page: the request's own options (slots, unitHours, ...) are added as the window writes it, and its workers'
// answers reach the page one every PACE ms, so on any PC it still runs when the test stops or reloads it (inPage below).
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-page-window.mjs -- [--shots <dir>] [--layout]   Exit code 0 on pass, 1 on fail.
// --shots saves pictures (en, pt, zh). --layout ends before the first Start: nothing is simulated.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist, TEST_VERSION } from '../page-link.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null, layoutOnly = process.argv.includes('--layout');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf])), en = texts.en;
const scenario = JSON.parse(fs.readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8'));

let version = null;  // what the stand-in runner's /api/version answers; null: no runner (the connection is cut)
let asked = [];      // every request that reached the runner
const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p.startsWith('/api/')) {
        asked.push(`${req.method} ${p}`);
        if (version === null) return req.socket.destroy();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(p === '/api/version' ? version : []));
    }
    if (p === '/market.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(scenario.market)); }
    sendDist(req, res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// Runs in the page before its own scripts: the market prices are the scenario's, a search's request gets the options that make it short, and the workers'
// answers are paced (window.__pace, ms between two). The search makes about 700 runs, near a fifth of them before the reload: over a minute at PACE, while
// unpaced it takes 30 s on 8 threads and a few seconds on a PC with many. After the reload it goes on at PACE_END.
const SHORT = { slots: 'head,body', maxUp: 2, swaps: false, unitHours: 2, confirmHours: 2, maxRounds: 12, lockRule: 'reading', readingStep: 8, leaders: 4, z: 0 };
const PACE = 100, PACE_END = 20;
function inPage(short, pace) {
    let at = 0; // when the last answer is let through
    window.__pace = pace;
    window.Worker = class extends window.Worker {
        get onmessage() { return this.heard ?? null; }
        set onmessage(f) {
            this.heard = f;
            super.onmessage = f && ((e) => {
                at = Math.max(performance.now(), at + window.__pace);
                setTimeout(() => { if (this.heard === f) f.call(this, e); }, at - performance.now()); // a run ended meanwhile is heard no more
            });
        }
    };
    const real = window.fetch.bind(window), stringify = JSON.stringify;
    window.fetch = (u, o) => real(String(u).includes('marketplace.json') ? '/market.json' : u, o);
    JSON.stringify = (v, ...rest) => stringify(v && Array.isArray(v.setups) && Array.isArray(v.levers) && v.options?.marketplace ? { ...v, ...short } : v, ...rest);
}

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'page-window-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1920, height: 1080, commandTimeoutMs: 600000 });
const button = `document.getElementById('buttonWhatIfSearch')`;
async function tab(lng = 'en') {
    const page = await chrome.newPage();
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${inPage})(${JSON.stringify(SHORT)}, ${PACE});` });
    await linkRunner(page, base, 'prompt');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    const load = async (l = lng) => { await page.send('Page.navigate', { url: base + '?lng=' + l }); return until(`document.getElementById('selectZone')?.options.length > 3 && document.getElementById('buttonWhatIf')?.style.display === ''`, 40000); };
    const open = async () => { await js(`document.getElementById('buttonWhatIf').click(), true`); return until(`document.getElementById('whatIfModal').classList.contains('show') && !['', undefined, 'checking'].includes(document.getElementById('whatIfModal').dataset.runnerView)`); };
    const visible = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`);
    const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
    const label = () => js(`${button}.textContent + (${button}.disabled ? ' off' : '')`);
    const reads = (text, ms) => until(`${button}.textContent === ${JSON.stringify(text)} && !${button}.disabled`, ms);
    const chip = () => js(`document.getElementById('whatIfState').dataset.state`);
    const badge = () => js(`document.getElementById('whatIfState').textContent.trim()`);
    const message = () => js(`document.getElementById('whatIfMessage').textContent`);
    const earlier = () => js(`[...document.getElementById('selectWhatIfResult').options].map((o) => o.textContent)`);
    const shot = async (name) => {
        if (!shots) return;
        fs.mkdirSync(shots, { recursive: true });
        await sleep(700);
        fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    };
    // The same window in the other two languages, then back, by the page's own language buttons.
    const shotAll = async (name) => { if (!shots) return; for (const l of ['pt', 'zh', 'en']) { await js(`[...document.querySelectorAll('button')].find((b) => b.textContent === '${{ en: 'English', pt: 'Português', zh: '中文' }[l]}').click(), true`); await shot(`${name}-${l}`); } };
    return { page, js, until, load, open, visible, click, label, reads, chip, badge, message, earlier, shot, shotAll };
}
// The runs a search has stored in the page's database: { <search id>: count }.
const storedRuns = (t) => t.js(`new Promise((resolve, reject) => { const o = indexedDB.open('mwi-whatif'); o.onerror = () => reject(o.error); o.onsuccess = () => { const db = o.result, q = db.transaction('runs').objectStore('runs').getAllKeys(); q.onsuccess = () => { db.close(); const n = {}; for (const [id] of q.result) n[id] = (n[id] || 0) + 1; resolve(n); }; }; })`);
const total = (n) => Object.values(n).reduce((a, b) => a + b, 0);

try {
    const t = await tab();
    check('the page loads', await t.load());
    // The invented party, imported as a person does: one box each. The page keeps it over a reload.
    await t.js(`(() => { const s = ${JSON.stringify(scenario.players)}; document.getElementById('group-combat-tab').click(); s.forEach((p, i) => { document.getElementById('inputSetGroupCombatplayer' + (i + 1)).value = JSON.stringify(p); }); document.getElementById('buttonImportSet').click(); return true; })()`);
    await sleep(500);

    // ---- Before Start ----
    check('no runner: the window opens on the search, under a strip', await t.open() && await t.visible('#buttonWhatIfSearch') && await t.visible('#whatIfPageStrip'), await t.js(`document.getElementById('whatIfModal').dataset.runnerView`));
    check('the strip says where the search runs, with the runner\'s download; its panes are closed', (await t.js(`document.getElementById('whatIfPageStrip').textContent`)).includes(en.link.page) && await t.visible('#whatIfPageStrip a[data-runner-get]') && !(await t.visible('#whatIfGetRunner')));
    check('Start is on, and Places can be ticked: the runner may be there, and Start connects first', await t.label() === en.start && !(await t.js(`document.getElementById('whatIfLever_places').disabled`)) && await t.visible('#buttonWhatIfStripConnect'));
    check('nothing scrolls sideways', await t.js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'); return b.scrollWidth <= b.clientWidth; })()`));
    // The party's players simulated, the first one searched, on equipment, foods and drinks (the best in slot rule leaves this party's low gear no upgrade, so equipment alone has nothing to try).
    await t.js(`(() => { document.querySelectorAll('#whatIfPlayers .whatif-simulate').forEach((c, i) => { if (c.checked !== (i < ${scenario.players.length})) c.click(); }); return true; })()`);
    await t.js(`(() => { [...document.querySelectorAll('#whatIfPlayers .whatif-search')].forEach((c, i) => { if (c.checked !== (i === 0)) c.click(); }); return true; })()`);
    await t.js(`(() => { for (const c of document.querySelectorAll('#whatIfLevers input')) if (c.checked !== ['equip', 'foods', 'drinks'].includes(c.value)) c.click(); return true; })()`);
    await t.shotAll('1-before-start');
    await t.click('#buttonWhatIfRunnerSetup');
    check('Set up the runner opens the pane with Connect', await t.visible('#whatIfGetRunner') && await t.visible('#buttonWhatIfConnect'));
    await t.shotAll('5-set-up-the-runner');
    await t.click('#buttonWhatIfRunnerSetup');
    check('and closes it again', !(await t.visible('#whatIfGetRunner')));
    check('the runner was asked nothing', asked.length === 0, JSON.stringify(asked));

    if (!layoutOnly) {
        // ---- Start, Stop, Resume ----
        await t.click('#buttonWhatIfSearch');
        check('Start: the search runs in the page', await t.reads(en.stop, 60000) && await t.chip() === 'searching', `${await t.label()} ${await t.message()}`);
        check('its progress is drawn', await t.until(`document.getElementById('whatIfProgress').textContent.trim() !== ''`));
        const runsMade = async (n) => { for (let i = 0; i < 3000; i++) { if (total(await storedRuns(t)) >= n || await t.chip() !== 'searching') break; await sleep(100); } return total(await storedRuns(t)); };
        await runsMade(20);
        await t.click('#buttonWhatIfSearch');
        check('Stop: it ends as stopped, and the button reads Resume', await t.reads(en.resume, 60000) && await t.chip() === 'stopped', await t.label());
        check('the badge says who stopped it', await t.badge() === en.stateChip.stopped, await t.badge());
        const atStop = await storedRuns(t);
        check('one search is stored, with its runs', Object.keys(atStop).length === 1 && total(atStop) >= 20, JSON.stringify(atStop));
        await t.click('#buttonWhatIfSearch');
        check('Resume: the same search goes on', await t.reads(en.stop, 60000) && await t.chip() === 'searching');

        // ---- A second tab, and a runner that connects, while it runs ----
        const second = await tab();
        await second.load(); await second.open();
        check('a second tab does not take the running search for a cut one', await second.label() === en.start && !(await second.message()).includes(en.cut));
        await second.click('#buttonWhatIfSearch');
        check('a second tab starts no search beside it, and says so', await second.until(`document.getElementById('whatIfMessage').textContent === ${JSON.stringify(en.otherTab)}`) && await second.reads(en.start), await second.message());
        await second.page.send('Page.close').catch(() => {});
        await t.page.send('Page.bringToFront');
        const midway = await runsMade(total(atStop) + 20);
        check('its rounds table has changes in it', await t.until(`document.querySelectorAll('#whatIfRounds tr[data-cand]').length > 1`));
        await t.shotAll('2-searching');
        version = TEST_VERSION;
        await t.js(`window.__runnerPermission.state = 'granted', window.__runnerPermission.dispatchEvent(new Event('change')), true`);
        check('a runner connects during the search: the strip goes, Places can be ticked', await t.until(`document.getElementById('whatIfModal').dataset.runnerView === 'search' && !document.getElementById('whatIfLever_places').disabled`) && !(await t.visible('#whatIfPageStrip')));
        await sleep(1500);
        check('and the search stays in the page', await t.chip() !== 'error' && !asked.some((a) => a.includes('/api/search')), `${await t.chip()} ${JSON.stringify(asked)}`);
        if (await t.chip() === 'searching') { await t.js(`document.getElementById('whatIfLever_places').click(), true`); check('with Places ticked the button is still the Stop of the search that runs, and no run of places starts', await t.label() === en.stop && !asked.some((a) => a.startsWith('POST'))); await t.js(`document.getElementById('whatIfLever_places').click(), true`); }

        // ---- A reload during the search ----
        version = null; asked = [];
        await sleep(6000); // its report so far is stored every 5 s
        const beforeReload = await storedRuns(t);
        check('the search still runs right before the reload (else raise PACE)', await t.chip() === 'searching' && await t.label() === en.stop, `${await t.chip()} ${await t.label()}`);
        console.log(`     runs stored: ${total(atStop)} at Stop, ${midway} after Resume, ${total(beforeReload)} before the reload`);
        check('after the reload the window shows the cut search, with Resume', await t.load() && await t.open() && await t.reads(en.resume) && await t.chip() === 'stopped' && await t.message() === en.cut, `${await t.label()} ${await t.message()}`);
        check('its badge reads Stopped, not Stopped by you', await t.badge() === en.state.stopped && en.state.stopped !== en.stateChip.stopped, await t.badge());
        const afterReload = await storedRuns(t);
        check('no run was lost', total(afterReload) >= total(beforeReload) && total(beforeReload) >= midway, `${total(beforeReload)} ${total(afterReload)}`);
        await t.shotAll('4-after-a-reload');
        const settingOf = `document.getElementById('inputWhatIfMaxPayback')`;
        const setPayback = (v) => t.js(`(${settingOf}.value = '${v}', ${settingOf}.dispatchEvent(new Event('input', { bubbles: true })), true)`);
        await t.js(`window.__pace = ${PACE_END}`);
        await setPayback(90);
        check('a changed setting turns Resume into Start, and back', await t.label() === en.start && (await setPayback(0), await t.label() === en.resume), await t.label());
        await t.click('#buttonWhatIfSearch');
        check('Resume after the reload: it searches on, and the message goes', await t.reads(en.stop, 60000) && await t.message() === '', await t.message());

        // ---- The end ----
        check('the search ends', await t.until(`['done', 'error'].includes(document.getElementById('whatIfState').dataset.state)`, 1500000) && await t.chip() === 'done', `${await t.chip()} ${await t.message()}`);
        const atEnd = await storedRuns(t);
        check('it was one search all along', Object.keys(atEnd).length === 1, JSON.stringify(atEnd));
        check('it went on after the reload, with runs of its own', total(atEnd) > total(afterReload), `${total(afterReload)} ${total(atEnd)}`);
        console.log(`     runs stored at the end: ${total(atEnd)}`);
        check('its result is on show', await t.js(`document.getElementById('whatIfResult').textContent.trim().length > 100`));
        check('it is in Earlier searches, finished', await t.until(`document.getElementById('selectWhatIfResult').options.length === 1`) && !(await t.earlier())[0].includes(en.state.stopped), JSON.stringify(await t.earlier()));
        await t.shotAll('3-finished');
        const shown = `document.getElementById('whatIfResult').textContent`, whole = await t.js(shown);
        await t.load(); await t.open();
        check('after another reload nothing is put on show, and Start is back', await t.label() === en.start && (await t.js(shown)).trim() === '');
        await t.until(`document.getElementById('selectWhatIfResult').options.length === 1`);
        await t.click('#buttonWhatIfLoad');
        check('Show brings the finished search back', await t.until(`${shown}.trim().length > 100`), String(whole.length));
        check('and its chart, from its stored rounds', await t.until(`document.querySelectorAll('#whatIfCharts canvas').length > 0`));

        // ---- A search cut off before the page's simulation changed: stored under another id, its request the finished search's ----
        const OLD = 'aaaaaaaaaaaa', id = Object.keys(atEnd)[0];
        await t.js(`new Promise((resolve, reject) => { const o = indexedDB.open('mwi-whatif'); o.onerror = () => reject(o.error); o.onsuccess = () => { const db = o.result, tx = db.transaction('aux', 'readwrite'), aux = tx.objectStore('aux'), put = (name, value) => aux.put(value, ['${OLD}', name]); for (const [from, to] of [['request.json', 'request.json'], ['result.json', 'partial.json']]) { const g = aux.get(['${id}', from]); g.onsuccess = () => put(to, g.result); } put('running.json', true); put('saved.json', new Date().toISOString()); tx.oncomplete = () => { db.close(); resolve(true); }; tx.onerror = () => reject(tx.error); }; })`);
        await t.load(); await t.open();
        check('a search cut off under an older version is offered with Resume', await t.reads(en.resume) && await t.badge() === en.state.stopped, `${await t.label()} ${await t.badge()}`);
        await t.click('#buttonWhatIfSearch');
        check('Resume goes to its request under this version, here the finished search', await t.until(`document.getElementById('whatIfState').dataset.state === 'done'`) && Object.keys(await storedRuns(t)).join() === id, `${await t.chip()} ${await t.message()}`);
        await t.load(); await t.open();
        await t.until(`document.getElementById('selectWhatIfResult').options.length === 2`);
        check('and the old one is not offered again; its report stays in Earlier searches', await t.label() === en.start && (await t.earlier()).filter((x) => x.includes(en.state.stopped)).length === 1, `${await t.label()} ${JSON.stringify(await t.earlier())}`);
        check('the runner was never asked for a search', !asked.some((a) => a.includes('/api/search')), JSON.stringify(asked));
    }
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* the profile is still held */ }
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
