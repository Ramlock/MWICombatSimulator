// Test: the built page (dist/) lists drops with no market price under the results, with a box for a typed price, and shows
// the profit without them and with the typed prices; a typed price is kept in the browser and marked as typed; with every
// drop priced the block stays hidden and the profit is unchanged. In our own headless Chrome; the page's Worker is a stub
// answering a start with a made-up result (1000 kills of one monster in 10 h), so no simulation runs.
// Made-up prices only. Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/typed-drop-prices-page.mjs        Exit code 0 on pass, 1 on fail.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = path.join(root, 'dist');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const close = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.map': 'application/json' };
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const file = path.join(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const H = 3600e9;
const p1 = (v) => ({ player1: v });
const simResult = {
    zoneName: '/actions/combat/infernal_abyss', difficultyTier: 0, simulatedTime: 10 * H, lastEncounterFinishTime: 10 * H, encounters: 1000, numberOfPlayers: 1,
    isDungeon: false, isLabyrinth: false, deaths: { '/monsters/abyssal_imp': 1000, player1: 0 }, experienceGained: p1({ attack: 1000 }), attacks: p1({}),
    consumablesUsed: p1({ '/items/stamina_coffee': 10 }), hitpointsGained: p1({}), manapointsGained: p1({}), manaUsed: p1({}), hitpointsSpent: p1({}),
    dropRateMultiplier: p1(1), rareFindMultiplier: p1(1), combatDropQuantity: p1(0), debuffOnLevelGap: p1(0), killMultipliers: {},
    playerRanOutOfMana: p1(false), playerRanOutOfManaTime: {}, triggerHolds: {}, skipHolds: {}, abilityOrder: {}, timeSpentAlive: [], bossSpawns: [], wipeEvents: [],
    timeSeriesData: { timestamps: [], players: {}, enemies: {} }, maxEnrageStack: 0,
};
// Every drop of the monster, priced, except abyssal essence (the stand-in for a new drop).
const dropItems = ['/items/coin', '/items/red_tea_leaf', '/items/emp_tea_leaf', '/items/quick_aid', '/items/firestorm', '/items/fireball', '/items/large_treasure_chest'];
const pricesWith = (extra) => `(() => { const p = { '/items/stamina_coffee': { bid: 100, ask: 100, vendor: 1 } }; for (const h of ${JSON.stringify(dropItems)}) p[h] = { bid: 10, ask: 10, vendor: 1 }; p['/items/coin'] = { bid: 1, ask: 1, vendor: 1 }; ${extra} return p; })()`;

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'typed-drop-prices-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1600, height: 1000 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__sr = ${JSON.stringify(simResult)}; window.__results = 0; window.__errors = []; window.addEventListener('error', (e) => window.__errors.push(String(e.error?.stack || e.message).slice(0, 400)));
        window.Worker = class { constructor() { this.onmessage = null; } terminate() {} addEventListener() {}
            postMessage(m) { if (m && m.type === 'start_simulation') setTimeout(() => { window.__results++; this.onmessage && this.onmessage({ data: { type: 'simulation_result', simResult: structuredClone(window.__sr) } }); }, 50); } };` });
    const run = async (pricesExpr) => {
        const n = await js('window.__results');
        await js(`window.alert = () => {}; window.prices = ${pricesExpr}; document.getElementById('buttonStartSimulation').click(); true`);
        const ok = await until(`window.__results > ${n} && document.getElementById('noRngProfitSpan').textContent !== ''`, 15000);
        if (!ok) console.log('debug', await js(`JSON.stringify({ results: window.__results, errors: window.__errors })`));
        return ok;
    };
    const num = (id) => js(`Number(document.getElementById('${id}').textContent.replace(/[^0-9.\\-]/g, ''))`);
    await page.send('Page.navigate', { url: base });
    check('the page loads', await until(`document.getElementById('selectZone')?.options.length > 3`, 30000));
    await js(`localStorage.removeItem('typedDropPrices'); const c = document.getElementById('player1'); if (c && !c.checked) c.click(); true`);

    // Every drop priced: no block, profit as before.
    check('a result arrives with every drop priced', await run(pricesWith('p["/items/abyssal_essence"] = { bid: 10, ask: 10, vendor: 1 };')));
    check('every drop priced: the block stays hidden', await js(`document.getElementById('unpricedDropsBox').classList.contains('d-none')`));
    const fullProfit = await js('window.noRngProfit');

    // One drop missing from the list, nothing typed.
    check('a result arrives with abyssal essence unpriced', await run(pricesWith('')));
    check('the block shows', await js(`!document.getElementById('unpricedDropsBox').classList.contains('d-none')`));
    check('it lists exactly the unpriced drop', await js(`[...document.querySelectorAll('.unpriced-drop-price')].map((e) => e.dataset.itemHrid).join() === '/items/abyssal_essence'`));
    const essPerHour = await js(`window.unpricedDrops[0].amount / window.unpricedDropsHours`);
    check('its count per hour is shown', essPerHour > 0 && (await js(`document.querySelector('#unpricedDrops .row .col-md-3').textContent.trim() !== ''`)));
    check('nothing typed: no typed mark, empty box', await js(`!document.querySelector('.unpriced-drop-typed') && document.querySelector('.unpriced-drop-price').value === ''`));
    const noTyped = await js('window.noRngProfit');
    check('nothing typed: the unpriced drop is worth 0 (profit = full profit minus its market value)', close(fullProfit - noTyped, 10 * essPerHour * 10), `${fullProfit} ${noTyped}`);
    check('nothing typed: both profit lines agree', close(await js(`window.noRngProfit - window.noRngTypedRevenue`), noTyped));

    // Type a price.
    await js(`(() => { const i = document.querySelector('.unpriced-drop-price'); i.value = '500'; i.dispatchEvent(new Event('change')); return true; })()`);
    check('the typed price is kept in the browser', await until(`JSON.parse(localStorage.getItem('typedDropPrices') || '{}')['/items/abyssal_essence'] === 500`, 5000));
    check('the typed price is marked as typed', await until(`!!document.querySelector('.unpriced-drop-typed') && document.querySelector('.unpriced-drop-price').classList.contains('border-warning')`, 5000));
    const typed = await js('window.noRngProfit');
    check('with the typed price: profit gains its value', close(typed - noTyped, 500 * essPerHour * 10), `${typed} ${noTyped}`);
    check('with the typed price: the profit lines per hour', close(await js(`(window.noRngProfit - window.noRngTypedRevenue) / window.unpricedDropsHours`), noTyped / 10) && close(await js(`window.noRngProfit / window.unpricedDropsHours`), typed / 10));

    // A reload keeps the typed price; a priced drop never takes it.
    await page.send('Page.navigate', { url: base });
    check('the page reloads', await until(`document.getElementById('selectZone')?.options.length > 3`, 30000));
    await js(`const c = document.getElementById('player1'); if (c && !c.checked) c.click(); true`);
    check('a result arrives after the reload', await run(pricesWith('')));
    check('after the reload the typed price is still used', close(await js('window.noRngProfit'), typed) && (await js(`document.querySelector('.unpriced-drop-price').value === '500'`)));
    check('a result arrives with every drop priced and a typed price stored', await run(pricesWith('p["/items/abyssal_essence"] = { bid: 10, ask: 10, vendor: 1 };')));
    check('a drop with a market price ignores the typed one; output as before', close(await js('window.noRngProfit'), fullProfit) && (await js(`document.getElementById('unpricedDropsBox').classList.contains('d-none')`)));
    void num;
} catch (e) {
    check('the page test ran', false, e.message);
} finally {
    await chrome.close?.();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
