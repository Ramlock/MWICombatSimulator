// Test: the Talisman planner window in the built page (dist/), in our own headless Chrome, with a real runner on a synthetic scenario (never port 8787): from the
// click on Start to the early "wait"; stop and go on; a player who wears a belt from the measurement to the next step; keep and refuse; done; typed lines; the
// settings; the runner missing, too old or not connected yet, in one line; dark, one scroll axis, at 1920 and in a narrow window, in the three languages.
// Invented players, prices and line values only (synthetic/talisman-window.mjs). Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/talisman-window-page.mjs [--shots <dir>] [--measure [--limit <days>] [--results <dir>] [--stop-after <minutes>]]   Exit code 0 on pass, 1 on fail.
// --shots saves the window in each state. --measure: only one run with the real engine and the market of now, timed from the click on Start to the answer (some minutes on
// every core); a far --limit is one the early stop cannot settle, so it runs in full. --stop-after clicks Stop then, and the same call with the same --results goes on.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, serveDist } from '../page-link.mjs';
import { createRunner } from '../whatif/runner/server.mjs';
import { exportKey } from '../../src/whatif/panel.mjs';
import { encodeGroup, KEPT_GROUP_KEY } from '../../src/savedGroup.mjs';
import { MARKETPLACE_URLS } from '../../src/marketplace.mjs';
import { playerKey } from '../../src/talisman/model.mjs';
import { HELD, WITH, WITHOUT, exported, market, measured, scenario } from './synthetic/talisman-window.mjs';

const measure = process.argv.includes('--measure'), option = (name) => { const at = process.argv.indexOf('--' + name); return at > 0 ? process.argv[at + 1] : null; };
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), list = JSON.stringify;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'talisman-window-'));
// The runner answers the public page and its own address only, and this page stands at another one: a relay in between passes each request on without its
// Origin and lets the page read the answer. The runner's own rule on who may ask is whatif-public-page.mjs's to test.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
const relay = (to) => new Promise((done) => {
    const s = http.createServer((q, r) => {
        if (q.method === 'OPTIONS') { r.writeHead(204, CORS); return r.end(); }
        const { origin, host, ...headers } = q.headers;
        q.pipe(http.request(new URL(q.url, to), { method: q.method, headers }, (a) => { r.writeHead(a.statusCode, { ...a.headers, ...CORS }); a.pipe(r); }).on('error', () => r.destroy()));
    });
    s.listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${s.address().port}/`, close: () => { s.closeAllConnections(); s.close(); } }));
});
const runner = async (name, sc) => { const file = path.join(tmp, name + '.json'); fs.writeFileSync(file, list(sc)); const r = createRunner({ resultsDir: measure && option('results') ? path.resolve(option('results'), name) : path.join(tmp, name), lowPriority: false, ...(measure ? {} : { synthetic: file }) }); const pass = await relay(await r.listen(0)); return { url: pass.url, close: () => { pass.close(); return r.close(); } }; };
const fast = await runner('fast', scenario()), slow = await runner('slow', scenario({ msPerRun: 40 }));
// A runner of an older page: it answers its version, and nothing else.
const old = await new Promise((done) => { const s = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'application/json', ...CORS }); r.end(list(q.url === '/api/version' ? { runner: 'old', engine: 'old', api: 1 } : {})); }); s.listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })); });
const site = await serveDist();
const chrome = await launchChrome({ userDataDir: path.join(tmp, 'profile'), width: 1920, height: 1080 });

// One tab: the party in the page's own storage (names: a player's name -> another one), the prices from `prices`, its runner at `url`. kept: name -> character export; store: what the planner kept.
async function tab({ url = fast.url, permission = 'granted', prices = market(10), kept = {}, store = {}, lng = 'en', names = {} } = {}) {
    const page = await chrome.newPage(), sc = scenario();
    const seed = { [KEPT_GROUP_KEY]: encodeGroup(Object.fromEntries(sc.players.map((p, i) => [i + 1, list({ food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] }, abilities: [], ...p, name: names[p.name] ?? p.name })]))), ...Object.fromEntries(Object.entries(kept).map(([n, v]) => [exportKey(n), list(v)])), ...Object.fromEntries(Object.entries(store).map(([n, v]) => [n, list(v)])) };
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.protocol === 'http:') { localStorage.clear(); for (const [k, v] of Object.entries(${list(seed)})) localStorage.setItem(k, v); window.__market = ${list(prices)}; const real = window.fetch; if (window.__market !== 'live') window.fetch = (u, o) => (${list(MARKETPLACE_URLS)}.includes(u) ? window.__market ? Promise.resolve(new Response(JSON.stringify(window.__market))) : Promise.reject(new TypeError('no market')) : real(u, o)); }` });
    await linkRunner(page, url, permission);
    const js = async (expression) => { const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expression.slice(0, 120) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
    const until = async (expression, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(50); } return false; };
    const text = () => js(`document.getElementById('tpAnswer').innerText.replace(/\\s+/g, ' ').trim()`);
    const band = (tone, words = '', ms) => until(`[...document.querySelectorAll('#tpAnswer [data-tp-band="${tone}"]')].some((b) => b.innerText.includes(${list(words)}))`, ms);
    const click = (sel) => js(`(() => { const e = document.querySelector(${list(sel)}); if (!e) return false; e.click(); return true; })()`);
    const set = (sel, value) => js(`(() => { const e = document.querySelector(${list(sel)}); e.value = ${list(value)}; e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
    const open = async () => (await click('#buttonTalismanPlanner')) && until(`document.getElementById('talismanModal').classList.contains('show')`);
    const close = async () => (await click('#talismanModal .btn-close')) && until(`!document.getElementById('talismanModal').classList.contains('show')`);
    const store_ = (name) => js(`JSON.parse(localStorage.getItem(${list(playerKey(name))}))`);
    const put = (key, value) => js(`localStorage.setItem(${list(key)}, ${list(list(value))}), true`);
    // The window's layout: dark, no second scroll axis, nothing cut off.
    const layout = async (name) => { const l = await js(`(() => { const body = document.querySelector('#talismanModal .modal-body'), box = body.getBoundingClientRect(), bg = getComputedStyle(document.querySelector('#talismanModal .modal-content')).backgroundColor.match(/\\d+/g).map(Number);
        const out = [...body.querySelectorAll('*')].filter((e) => e.getClientRects().length && (e.getBoundingClientRect().right > box.right + 1 || e.getBoundingClientRect().left < box.left - 1)).map((e) => e.className || e.tagName);
        const own = [...body.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.clientHeight).length;
        const light = [...body.querySelectorAll('input, select, .tp-band, .tp-card, th')].filter((e) => e.getClientRects().length && Math.max(...getComputedStyle(e).backgroundColor.match(/\\d+/g).slice(0, 3).map(Number)) > 110 ).map((e) => e.id || e.className);
        return { dark: Math.max(...bg.slice(0, 3)) < 80, wide: body.scrollWidth - body.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth, out: [...new Set(out)], own, light }; })()`); check(`${name}: dark, one scroll axis, nothing cut off`, l.dark && l.wide <= 0 && l.page <= 0 && !l.out.length && !l.own && !l.light.length, list(l)); };
    const size = async (width, height = 1080) => { await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await sleep(300); };
    const shot = async (name, width = 1400) => {
        if (!shots) return;
        await size(width, 2400);
        const [x, y, w, h] = await js(`(() => { const b = document.querySelector('#talismanModal .modal-content').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
        fs.mkdirSync(shots, { recursive: true });
        fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width: w, height: h, scale: 1 } })).data, 'base64'));
        await size(1920);
    };
    await page.send('Page.navigate', { url: site.base + '?lng=' + lng });
    if (!(await until(`document.getElementById('buttonTalismanPlanner')?.style.display === '' && document.getElementById('selectZone')?.options.length > 3`))) throw new Error('the page did not load');
    return { js, until, text, band, click, set, open, shut: close, store: store_, put, layout, size, shot, done: () => page.send('Page.close').catch(() => {}) };
}
const settled = `document.querySelectorAll('#tpAnswer .tp-table').length && !document.getElementById('tpAnswer').innerText.includes('Working out')`;

try {
    if (measure) {
        const t = await tab({ prices: 'live' });
        await t.open(); await t.until(`!!document.querySelector('#tpAnswer [data-tp="start"]')`);
        if (option('limit')) { await t.set('#tpLimit', option('limit')); await sleep(1000); }
        console.log('     before the start: ' + await t.text());
        const from = Date.now(), said = setInterval(async () => console.log(`     ${Math.round((Date.now() - from) / 1000)} s: ${(await t.text().catch(() => '')).slice(0, 120)}`), 60000);
        await t.click('#tpAnswer [data-tp="start"]');
        const stopAfter = Number(option('stop-after')) || 0, answered = `!!document.querySelector('#tpAnswer [data-tp-band="wait"], #tpAnswer [data-tp-band="step"]')`;
        const note = (line, file) => { console.log('     ' + line); if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, file), line); } };
        if (stopAfter && !(await t.until(answered, stopAfter * 60000))) {
            const before = await t.text(), seconds = (Date.now() - from) / 1000; clearInterval(said);
            await t.click('#tpAnswer [data-tp="stop"]');
            check('a measured run: Stop keeps its runs', await t.band('busy', 'are kept', 120000), await t.text());
            note(`stopped after ${seconds.toFixed(0)} s: ${before}`, 'measured-part.txt'); await t.done();
        } else {
        check('a measured run: from Start to an answer', await t.until(answered, 38 * 60000), await t.text());
        const seconds = (Date.now() - from) / 1000; clearInterval(said);
        await t.until(`!!document.querySelector('#tpAnswer [data-tp-band="step"]') || (${settled})`, 180000); await sleep(5000); // "buy this belt" has no tables under it
        const { values } = await t.store(WITHOUT);
        note(`from the click to the answer: ${seconds.toFixed(0)} s; seeds ${values.seeds.length}, runs ${values.runsMade}, stopped early: ${list(values.early?.round ?? null)}, seconds a run on one thread: ${values.threadSeconds}, threads ${os.availableParallelism()}, in full: ${values.full}, runs read again: ${values.runsReused}\n${await t.text()}`, option('limit') ? 'measured-full.txt' : 'measured.txt');
        await t.shot(option('limit') ? 'measured-full' : 'measured');
        await t.done();
        }
    } else {
    // ---- the runner, in one line ----
    for (const [name, opts, tone] of [['too old', { url: old.url }, 'old'], ['missing', { url: 'http://127.0.0.1:1/' }, 'waiting'], ['not connected yet', { permission: 'prompt' }, 'connect']]) {
        const t = await tab(opts);
        await t.open();
        const there = await t.until(`document.querySelectorAll('#tpAnswer [data-tp-runner="${tone}"]').length === 1`), row = await t.js(`(() => { const e = document.querySelector('#tpAnswer [data-tp-runner]'); return e ? [e.getClientRects().length, e.innerText, !!document.querySelector('#tpAnswer [data-tp="start"]')] : null; })()`);
        check(`runner ${name}: the window says what to do in one line, with no Start button`, there && row[0] === 1 && !row[2], list(row));
        if (tone === 'connect') check('not connected yet: a Connect button', await t.click('#tpAnswer [data-tp="connect"]'));
        await t.shot('start-runner-' + tone);
        await t.done();
    }

    // ---- which party and which place ----
    {
        const t = await tab(), same = (a, b) => list(a) === list(b);
        const place = () => t.js(`document.getElementById('selectZone').selectedOptions[0].text.trim() + ' T' + document.getElementById('selectDifficulty').value`);
        await t.js(`(document.getElementById('selectDifficulty').value = '2', true)`); await t.open();
        const at = await place(), hint = await t.js(`document.getElementById('tpPlayerHint').innerText`);
        check('under the player: the party, the zone and the tier', / T2$/.test(at) && hint === `party of 3 at ${at}, from the page`, hint);
        check('one zone simulated: no line about the place', !(await t.js(`!!document.querySelector('#tpAnswer [data-tp-place]')`)));
        await t.shut();
        for (const id of ['simAllZoneToggle', 'simAllSoloToggle', 'simLabyrinthToggle', 'simAllLabyrinthsToggle', 'simDungeonToggle']) {
            await t.js(`(document.getElementById('${id}').click(), true)`); await t.open();
            const now = await place(), line = await t.js(`document.querySelector('#tpAnswer [data-tp-place]')?.innerText ?? ''`);
            check(`${id}: a line says it measures one zone, and which one`, line.includes('measures one zone') && line.includes(now) && await t.until(`!!document.querySelector('#tpAnswer [data-tp="start"]')`), line);
            if (id === 'simDungeonToggle') await t.shot('start-dungeon');
            await t.shut(); await t.js(`(document.getElementById('${id}').click(), true)`);
        }
        // Every player unticked in the What-if window, which keeps its ticks.
        await t.click('#buttonWhatIf'); await t.until(`document.querySelectorAll('#whatIfPlayers .whatif-simulate:checked').length === 3 && document.getElementById('whatIfModal').classList.contains('show')`); await sleep(500);
        await t.js(`([...document.querySelectorAll('#whatIfPlayers .whatif-simulate:checked')].forEach((c) => c.click()), true)`);
        const left = await t.js(`document.querySelectorAll('#whatIfPlayers .whatif-simulate:checked').length`);
        await t.click('#whatIfModal .btn-close'); await t.until(`!document.getElementById('whatIfModal').classList.contains('show')`); await sleep(500);
        await t.open();
        const all = await t.js(`[...document.getElementById('tpPlayer').options].map((o) => o.value)`);
        check('no player ticked in the What-if window: the players with a character are taken', left === 0 && same(all, scenario().players.map((p) => p.name)) && await t.until(`!!document.querySelector('#tpAnswer [data-tp="start"]')`), list([left, all, await t.text()]));
        await t.done();
        // Two imports of one name are told apart by the page itself (src/slotNames.mjs: both keep "Player N"), so the case needs a third character who is called that.
        const third = scenario().players[2].name;
        const pair = await tab({ names: { [WITH]: WITHOUT } });
        await pair.open();
        check('two imports of one name: the page tells them apart, and the window goes by its names', same(await pair.js(`[...document.getElementById('tpPlayer').options].map((o) => o.text)`), ['Player 1', 'Player 2', third]) && await pair.until(`!!document.querySelector('#tpAnswer [data-tp="start"]')`), await pair.text());
        await pair.done();
        const twin = await tab({ names: { [WITH]: WITHOUT, [third]: 'Player 1' } });
        await twin.open(); await sleep(3000);
        check('two players of one name: only the line that says so, and no Start', await twin.js(`document.querySelectorAll('#tpAnswer [data-tp-same]').length === 1 && !document.querySelector('#tpAnswer button')`) && (await twin.text()).startsWith('Two players have the same name'), await twin.text());
        await twin.layout('two of one name'); await twin.shot('same-names');
        await twin.done();
    }

    // ---- no belt: from Start to the early "wait" ----
    let key, sim;
    {
        const t = await tab();
        await t.open();
        check('no measurement yet: the window says how long it can take before it starts', await t.band('busy', 'It can take up to') && await t.until(`!!document.querySelector('#tpAnswer [data-tp="start"]')`), await t.text());
        check('the player, the belt read from the page, the limit 180 and "My share" stand there; no savings are asked', list(await t.js(`['tpPlayer', 'tpBelt', 'tpLimit', 'tpGain'].map((id) => { const e = document.getElementById(id); return e.tagName === 'SELECT' ? e.selectedOptions[0].text : e.value; }).concat(document.getElementById('tpSavings').getClientRects().length)`)) === list([WITHOUT, 'No talisman belt', '180', 'My share', 0]));
        await t.layout('start'); await t.shot('start');
        const from = Date.now();
        await t.click('#tpAnswer [data-tp="start"]');
        check('Start: the early "wait" comes', await t.band('wait', 'Wait', 180000), await t.text());
        console.log(`     from the click to the answer: ${((Date.now() - from) / 1000).toFixed(1)} s (synthetic runs, which take no time)`);
        check('its tables: the prices to watch and every belt, the fourth one too', await t.until(`${settled} && document.querySelectorAll('#tpAnswer .tp-table').length === 2 && document.querySelectorAll('#tpAnswer .tp-table')[1].rows.length === 5`, 120000), await t.text());
        const kept = await t.store(WITHOUT); ({ key, sim } = kept);
        check('the line values are kept in the browser, with no job left open', kept.values.early?.round === 1 && !kept.job && kept.key && kept.at, list({ ...kept, values: Object.keys(kept.values ?? {}) }));
        // Prices at a twentieth: an early "wait" does not settle that, and the window says so instead of answering.
        await t.shut(); await t.js(`window.__market = ${list(market(0.05))}, true`); await t.open();
        check('other prices, which the short measurement does not settle: "Measure on", no answer', await t.band('busy', 'Measure on') && !(await t.text()).includes('Wait'), await t.text());
        await t.shot('more');
        await t.click('#tpAnswer [data-tp="start"]');
        check('Go on: the same measurement goes to its end, and the answer is a belt to buy', await t.band('step', 'Belt', 240000), await t.text());
        check('and now savings and Coin per day are there, the wearer\'s own profit filled in', await t.js(`document.getElementById('tpSavings').getClientRects().length === 1 && /^-?[\\d,]+$/.test(document.getElementById('tpCoin').value)`));
        check('a belt to buy: no table of quickest paybacks beside it', await t.js(`!document.querySelector('#tpAnswer .tp-table')`)); await t.shot('buy-belt');
        await t.done();
    }

    // ---- stop and go on ----
    {
        const t = await tab({ url: slow.url });
        await t.open(); await t.until(`!!document.querySelector('#tpAnswer [data-tp="start"]')`); await t.click('#tpAnswer [data-tp="start"]');
        check('running: the round, the runs and the time left, with a Stop button', await t.until(`/Round 1 of \\d[^]*runs[^]*left/.test(document.getElementById('tpAnswer').innerText) && !!document.querySelector('#tpAnswer [data-tp="stop"]')`), await t.text());
        await t.shot('measuring');
        await t.shut(); await t.open();
        check('closed and opened again: it is still followed', await t.until(`!!document.querySelector('#tpAnswer [data-tp="stop"]')`), await t.text());
        await t.click('#tpAnswer [data-tp="stop"]');
        check('Stop: it says the runs are kept', await t.band('busy', 'are kept'), await t.text());
        await t.click('#tpAnswer [data-tp="start"]');
        check('Go on: it ends on the answer', await t.band('wait', 'Wait', 240000), await t.text());
        await t.done();
    }

    // ---- a player with a belt: the real measurement, then invented line values under the same key ----
    {
        const t = await tab({ kept: { [WITH]: exported(HELD.rolling) }, prices: market(1) });
        await t.open(); await t.set('#tpPlayer', WITH);
        check('a belt: its talismans show before any measurement, and the time is said for a player who wears one', await t.band('busy', 'You wear a belt') && (await t.text()).includes('Magic Damage G3'), await t.text());
        await t.until(`!!document.querySelector('#tpAnswer [data-tp="start"]')`); await t.shot('start-belt');
        await t.click('#tpAnswer [data-tp="start"]');
        check('a belt: from Start to an answer', await t.until(`!!document.querySelector('#tpAnswer [data-tp-band="step"], #tpAnswer [data-tp-band="done"], #tpAnswer [data-tp-band="wait"]')`, 300000), await t.text());
        const kept = await t.store(WITH);
        const show = async (talismans, k = 1, spread) => { await t.shut(); await t.put(playerKey(WITH), { ...kept, hand: undefined, values: measured(WITH, spread) }); await t.put(exportKey(WITH), exported(talismans)); await t.js(`window.__market = ${list(market(k))}, true`); await t.open(); await t.set('#tpPlayer', WITH); };
        await show(HELD.rolling);
        check('rolling: the orb to use, and on which talisman', await t.band('step', 'Reshaping Orb', 120000) && (await t.text()).includes('Use it on talisman 1'), await t.text());
        check('rolling: savings from the export, a table under each card, the first card marked', await t.js(`document.getElementById('tpSavings').value === '40,000,000' && document.querySelectorAll('#tpAnswer .tp-after').length === 2 && document.querySelector('#tpAnswer .tp-now').dataset.tpCard === '0'`) && !(await t.text()).includes('measured on'), await t.text());
        await t.layout('rolling at 1920'); await t.shot('rolling'); await t.shot('rolling-1920', 1920);
        await t.size(420, 900); await t.layout('rolling at 420'); await t.size(1920); await t.shot('rolling-narrow', 420);
        for (const [lng, name, words] of [['pt', 'Português', ['Faça este primeiro', 'Orbe']], ['zh', '中文', ['先做这个']], ['en', 'English', ['Do this first']]]) {
            await t.js(`([...document.querySelectorAll('button')].find((b) => b.textContent === ${list(name)}).click(), true)`);
            check(`${lng}: the open window follows the page's language`, await t.until(`i18next.language === '${lng}' && ${list(words)}.every((w) => document.getElementById('tpAnswer').innerText.includes(w)) && !/talismanPlanner|talismans\\.names|itemNames/.test(document.getElementById('talismanModal').innerText)`), await t.text());
            if (lng !== 'en') { await t.layout(lng + ' at 1920'); await t.shot('rolling-' + lng); await t.size(420, 900); await t.layout(lng + ' at 420'); await t.size(1920); }
        }
        await t.set('#tpSavings', '100'); await t.set('#tpCoin', '0');
        check('typed savings and Coin per day count at once', await t.until(`document.getElementById('tpAnswer').innerText.includes('your savings do not cover it')`) || (await t.set('#tpCoin', '0'), await t.until(`document.getElementById('tpAnswer').innerText.includes('your savings do not cover it')`)), await t.text());
        await t.set('#tpSavings', 'abc');
        check('a text that is no figure is marked and changes nothing', await t.until(`document.getElementById('tpSavings').classList.contains('is-invalid')`) && (await t.text()).includes('do not cover it'));
        await t.set('#tpSavings', ''); await t.set('#tpCoin', '');

        await show(HELD.keep);
        check('a better roll waits: Use New Roll', await t.band('done', 'Use New Roll', 120000) && (await t.text()).includes('Waiting roll'), await t.text());
        await t.shot('keep');
        await t.click('#tpAnswer [data-tp="used"]');
        check('"I used the new roll": the talisman has the new lines, and the answer moves on', await t.band('step', '', 120000) && (await t.text()).includes('Cast Speed G4') && !(await t.text()).includes('Waiting roll') && await t.js(`document.querySelectorAll('#tpAnswer .tp-card')[0].innerText.includes('Magic Damage G5')`), await t.text());
        await show(HELD.refuse);
        check('a worse roll waits: Keep Current', await t.band('wait', 'Keep Current', 120000), await t.text());
        await t.shot('refuse');
        await t.click('#tpAnswer [data-tp="kept"]');
        check('"I kept the current lines": back to the talisman as it was', await t.band('step', 'Reshaping Orb', 120000) && (await t.text()).includes('Magic Damage G3'), await t.text());

        await show(HELD.done);
        check('done: what the talismans earn, and when to look again', await t.band('done', 'Done', 120000) && await t.until(`document.getElementById('tpAnswer').innerText.includes('Look again when')`), await t.text());
        await t.layout('done'); await t.shot('done');
        await t.set('#tpGain', 'party');
        check('the whole party\'s gain: the same measurement, asked again', await t.band('step', 'Attunement Orb', 120000), await t.text());
        await t.set('#tpGain', 'own'); await t.set('#tpLimit', '900');
        check('a longer limit: asked again', await t.until(`/900 days/.test(document.querySelector('#tpAnswer [data-tp-band]').innerText) || !!document.querySelector('#tpAnswer [data-tp-band="step"]')`, 180000) && await t.js(`JSON.parse(localStorage.getItem('talismanPlanner')).limit`) === 900, await t.text());
        await t.set('#tpLimit', '180');

        // ---- typed lines ----
        await show(HELD.done);
        await t.band('done', 'Done', 120000); await t.click('#tpAnswer [data-tp-card="0"] [data-tp="edit"]');
        check('Edit lines: the lines stand there as they are', await t.until(`document.querySelectorAll('#tpAnswer .tp-editing select').length === 16`) && await t.js(`document.querySelector('#tpAnswer [data-tp-field="rows"][data-row="0"][data-of="id"]').value`) === 'magic_damage');
        await t.layout('editor'); await t.shot('edit');
        const field = (f, row, of) => `#tpAnswer [data-tp-field="${f}"][data-row="${row}"][data-of="${of}"]`;
        await t.set(field('rows', 1, 'id'), 'magic_damage'); await t.click('#tpAnswer [data-tp="save"]');
        check('a line typed twice is refused, in words', await t.until(`document.querySelector('#tpAnswer .tp-editing')?.innerText.includes('there twice')`), await t.text());
        await t.set(field('rows', 0, 'grade'), '1'); await t.set(field('rows', 1, 'id'), ''); await t.set(field('rows', 2, 'id'), ''); await t.click('#tpAnswer [data-tp="save"]');
        check('typed lines count: talisman 1 has something to do again', await t.band('step', '', 120000) && (await t.text()).includes('Magic Damage G1') && (await t.store(WITH)).hand.talismans[0].lines.length === 1, await t.text());
        await t.set('#tpBelt', '/items/orions_belt');
        check('a belt chosen by hand: three slots, the third one empty', await t.until(`document.querySelectorAll('#tpAnswer .tp-card').length === 3 && document.getElementById('tpBeltHint').innerText === 'typed by you'`), await t.text());
        await t.shut(); await t.put(exportKey(WITH), exported(HELD.rolling)); await t.open(); await t.set('#tpPlayer', WITH);
        check('a new import drops what was typed', await t.until(`document.querySelectorAll('#tpAnswer .tp-card').length === 2 && document.getElementById('tpAnswer').innerText.includes('Threat G3')`), await t.text());
        await t.done();
    }

    // ---- "wait" as the approved picture has it, "over ten years", old values, no market ----
    {
        const values = measured(WITHOUT, { spread: 0.7 }), at = '2026-12-26T12:00:00.000Z', keep = (more) => ({ [playerKey(WITHOUT)]: { values, key, sim, at, ...more } });
        // One after the other: the tabs share the browser's storage, and each reads its own when its window opens.
        const opened = async (options) => { const t = await tab(options); await t.open(); return t; };
        const a = await opened({ store: keep() }), b = await opened({ store: keep({ key: 'other' }), prices: market(12) }), c = await opened({ store: keep(), prices: null });
        const all = `${settled} && document.querySelectorAll('#tpAnswer .tp-table')[1]?.rows.length === 5`;
        check('wait: the best plan\'s days with their margin', await a.until(all, 240000) && /pays back in [\d,]+ ± \d+ days\. Your limit is 180\./.test(await a.text()), await a.text());
        check('wait: the fourth belt has its row, with figures', /★ 3 [\d,]+M [\d,]+k ± [\d,]+k [\d,]+ ± \d+ days/.test((await a.text()).split('If you bought today anyway')[1]), await a.text());
        check('values of this party and version are not called old', !(await a.js(`!!document.querySelector('#tpAnswer [data-tp-stale]')`)));
        await a.layout('wait'); await a.shot('wait'); await a.size(420, 900); await a.layout('wait at 420'); await a.size(1920); await a.shot('wait-narrow', 420);
        check('dearer: "over ten years" with no figure', await b.until(all, 240000) && (await b.text()).includes('— — over ten years'), await b.text());
        check('values of another party or version: a note says so, with the date and a button', await b.js(`(() => { const e = document.querySelector('#tpAnswer [data-tp-stale]'); return !!e && e.innerText.includes('2026-12-26') && !!e.querySelector('[data-tp="start"]'); })()`), await b.text());
        await b.shot('wait-over-ten-years');
        check('no market: the window says so, with a button to try again', await c.until(`document.getElementById('tpAnswer').innerText.includes('could not be read') && !!document.querySelector('#tpAnswer [data-tp="market"]')`), await c.text());
        await c.js(`window.__market = ${list(market(10))}, true`); await c.click('#tpAnswer [data-tp="market"]');
        check('and it goes on once the prices come', await c.band('wait', 'Wait', 120000), await c.text());
        await Promise.all([a.done(), b.done(), c.done()]);
        const d = await tab({ store: keep() });
        for (const n of [2, 1]) { await d.js(`document.getElementById('player${n}-tab').click(), true`); await sleep(500); }
        await d.open(); await d.set('#tpPlayer', WITHOUT); await d.until(all, 240000);
        check('a look at every player\'s tab on the page does not make the values old', !(await d.js(`!!document.querySelector('#tpAnswer [data-tp-stale]')`)), await d.text());
        await d.done();
    }
    }
} catch (err) { check('the test runs to its end', false, err.stack); }
finally {
    await chrome.close(); site.close(); old.close(); await fast.close(); await slow.close();
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
