// Test: a change of each Price Setting on the built page (dist/) moves the figures shown at once: Consumable Prices, Drop Prices and the Cowbell
// setting, in the single result and in the multi-zone table; the result stays (the same drops, no simulation started), and the Cowbell setting starts
// off and is kept in the browser. In our own headless Chrome; the page's Worker is a stub answering a start with a made-up result, and the market
// answer is made up, so no simulation runs and no game server is asked. Expected figures are worked out here from the drops shown and the prices.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/price-settings-page.mjs [--shots <dir>]        Exit code 0 on pass, 1 on fail.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = path.join(root, 'dist');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const loot = JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data/openableLootDropMap.json'), 'utf8'));
const monsters = JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data/combatMonsterDetailMap.json'), 'utf8'));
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

const IMP = '/monsters/abyssal_imp', CHEST = '/items/large_treasure_chest', COWBELL = '/items/cowbell', BAG = '/items/bag_of_10_cowbells', COFFEE = '/items/stamina_coffee', COIN = '/items/coin';
const H = 3600e9, p1 = (v) => ({ player1: v });
const simResult = {
    zoneName: '/actions/combat/infernal_abyss', difficultyTier: 0, simulatedTime: 10 * H, lastEncounterFinishTime: 10 * H, encounters: 1000, numberOfPlayers: 1,
    isDungeon: false, isLabyrinth: false, deaths: { [IMP]: 1000, player1: 0 }, experienceGained: p1({ attack: 1000 }), attacks: p1({}),
    consumablesUsed: p1({ [COFFEE]: 10 }), hitpointsGained: p1({}), manapointsGained: p1({}), manaUsed: p1({}), hitpointsSpent: p1({}),
    dropRateMultiplier: p1(1), rareFindMultiplier: p1(1), combatDropQuantity: p1(0), debuffOnLevelGap: p1(0), killMultipliers: {},
    playerRanOutOfMana: p1(false), playerRanOutOfManaTime: {}, triggerHolds: {}, skipHolds: {}, abilityOrder: {}, timeSpentAlive: [], bossSpawns: [], wipeEvents: [],
    timeSeriesData: { timestamps: [], players: {}, enemies: {} }, maxEnrageStack: 0,
};
// The made-up market: every drop of the monster and content of the chest at ask 2000 and bid 1000, the drink at ask 200000 and bid 100000, the bag at ask 20 M
// and bid 10 M (so a Cowbell counts 1640000 at the ask, 820000 at the bid): each setting moves the profit enough to show in its short text. Coin, Cowbells and chests have no row, as in the game's own list.
const dropped = [...(monsters[IMP].dropTable ?? []), ...(monsters[IMP].rareDropTable ?? [])].map((d) => d.itemHrid);
const noRow = (h) => h === COIN || h === COWBELL || h in loot;
const marketData = Object.fromEntries([...dropped, ...loot[CHEST].map((d) => d.itemHrid)].filter((h) => !noRow(h)).map((h) => [h, { 0: { a: 2000, b: 1000 } }]));
marketData[COFFEE] = { 0: { a: 200000, b: 100000 } };
marketData[BAG] = { 0: { a: 20e6, b: 10e6 } };
// The price of one unit, by hand: the side chosen; a chest is its contents at that side.
const priceOf = (h, side, cowbells) => h === COIN ? 1 : h === COWBELL ? (cowbells ? { ask: 1640000, bid: 820000 }[side] : 0)
    : h in loot ? loot[h].reduce((s, d) => s + (d.minCount + d.maxCount) / 2 * d.dropRate * priceOf(d.itemHrid, side, cowbells), 0) : { ask: 2000, bid: 1000 }[side];

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'price-settings-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1600, height: 1000 });
try {
    check('the monster drops the chest that holds Cowbells', dropped.includes(CHEST) && loot[CHEST].some((d) => d.itemHrid === COWBELL));
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__sr = ${JSON.stringify(simResult)}; window.__starts = 0; window.__results = 0; window.alert = () => {};
        const realFetch = window.fetch.bind(window);
        window.fetch = (u, ...a) => String(u?.url ?? u).includes('marketplace.json') ? Promise.resolve(new Response(JSON.stringify({ timestamp: 1700000000, marketData: ${JSON.stringify(marketData)} }), { status: 200 })) : realFetch(u, ...a);
        window.Worker = class { constructor() { this.onmessage = null; } terminate() {} addEventListener() {}
            postMessage(m) { if (!/^start_simulation/.test(m?.type ?? '')) return; window.__starts++;
                const data = m.type === 'start_simulation_all_zones' ? { type: 'simulation_result_allZones', simResults: [structuredClone(window.__sr)] } : { type: 'simulation_result', simResult: structuredClone(window.__sr) };
                setTimeout(() => { window.__results++; this.onmessage?.({ data }); }, 50); } };` });
    const open = async () => {
        await page.send('Page.navigate', { url: base });
        const ok = await until(`document.getElementById('selectZone')?.options.length > 3 && !!document.getElementById('countCowbellsToggle')`, 30000);
        await js(`const c = document.getElementById('player1'); if (c && !c.checked) c.click(); true`);
        return ok;
    };
    const start = async () => { const n = await js('window.__results'); await js(`document.getElementById('buttonStartSimulation').click(); true`); return until(`window.__results > ${n}`, 15000); };
    // What the page shows: the exact values its cells carry (data-num, data-amount), and the texts.
    const shown = () => js(`(() => { const num = (id) => Number(document.getElementById(id).dataset.num);
        const table = (id) => Object.fromEntries([...document.querySelectorAll('#' + id + ' tr')].filter((r) => r.querySelector('td[data-amount]')).map((r) => [r.className, Number(r.querySelector('td[data-amount]').dataset.amount)]));
        const zone = document.querySelector('#allZonesData tbody tr');
        return { profit: num('profitSpan'), noRngProfit: num('noRngProfitSpan'), preview: num('noRngProfitPreview'), expenses: num('expensesSpan'), text: document.getElementById('noRngProfitSpan').textContent, previewText: document.getElementById('noRngProfitPreview').textContent,
            rolled: table('revenueTable'), expected: table('noRngRevenueTable'), zoneProfit: zone ? Number(zone.lastElementChild.dataset.sortValue) : null, zoneExpenses: zone ? Number(zone.children[zone.children.length - 2].dataset.sortValue) : null, starts: window.__starts }; })()`);
    // A setting changed as a person does: the control's value, then its change event.
    const set = (id, value) => js(`(() => { const e = document.getElementById('${id}'); ${typeof value === 'boolean' ? `if (e.checked !== ${value}) e.click();` : `e.value = '${value}'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));`} return true; })()`);
    const revenue = (amounts, side, cowbells) => Object.entries(amounts).reduce((s, [h, n]) => s + n * priceOf(h, side, cowbells), 0);
    const fits = (label, s, { drops, consumables, cowbells }) => {
        const cost = 10 * { ask: 200000, bid: 100000 }[consumables], want = revenue(s.expected, drops, cowbells) - cost;
        check(`${label}: the expected profit is the drops at those prices less the drinks`, close(s.noRngProfit, want) && close(s.preview, want), JSON.stringify({ got: s.noRngProfit, preview: s.preview, want }));
        check(`${label}: the rolled drops' profit too`, close(s.profit, revenue(s.rolled, drops, cowbells) - cost), JSON.stringify({ got: s.profit, want: revenue(s.rolled, drops, cowbells) - cost }));
        check(`${label}: the multi-zone table too`, close(s.zoneProfit, want) && close(s.zoneExpenses, cost), JSON.stringify({ got: s.zoneProfit, expenses: s.zoneExpenses, want }));
    };

    check('the page loads, with the Cowbell switch', await open());
    await js(`localStorage.removeItem('countCowbells'); true`);
    check('the page loads again with nothing kept', await open());
    check('the Cowbell setting starts off', await js(`document.getElementById('countCowbellsToggle').checked === false`));
    await js(`document.getElementById('buttonGetPrices').click(); true`);
    check('the made-up prices arrive', await until(`!!window.prices?.['${CHEST}']`, 10000));
    check('a single result arrives', await start());
    await js(`(() => { const z = document.getElementById('simAllZoneToggle'); if (!z.checked) z.click(); return true; })()`);
    check('a multi-zone result arrives', await start());
    const s0 = await shown();
    check('the result shows the chest among its drops', s0.expected[CHEST] > 0);
    const at = { drops: 'bid', consumables: 'ask', cowbells: false };
    fits('at the start (drops at the bid, drinks at the ask, Cowbells off)', s0, at);

    let last = s0;
    const step = async (label, id, value, change, moves) => {
        await set(id, value);
        Object.assign(at, change);
        const s = await shown();
        check(`${label}: the figure shown moves`, s.noRngProfit !== last.noRngProfit && moves(s, last) && s.zoneProfit !== last.zoneProfit && s.text !== last.text && s.previewText !== last.previewText, JSON.stringify({ was: last.text, is: s.text }));
        fits(label, s, at);
        check(`${label}: the same drops, rolled and expected`, JSON.stringify([s.rolled, s.expected]) === JSON.stringify([s0.rolled, s0.expected]));
        check(`${label}: no simulation started`, s.starts === s0.starts, `${s0.starts} ${s.starts}`);
        last = s;
    };
    const up = (s, l) => s.noRngProfit > l.noRngProfit, down = (s, l) => s.noRngProfit < l.noRngProfit;
    await step('Consumable Prices to Bid', 'selectPrices_consumables', 'bid', { consumables: 'bid' }, up);
    await step('Cowbells on, at the bid', 'countCowbellsToggle', true, { cowbells: true }, up);
    if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        // The clip counts from the top of the page, a rect from the top of the scrolled window; only what the window shows is painted.
        const picture = async (name, target, rect) => {
            await js(`${target}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
            await new Promise((r) => setTimeout(r, 300));
            const clip = await js(`(() => { const { left, top, right, bottom } = ${rect}; const x = Math.max(0, left), y = Math.max(0, top); return { x: x + scrollX, y: y + scrollY, width: Math.min(innerWidth, right) - x, height: Math.min(innerHeight, bottom) - y, scale: 2 }; })()`);
            const p = await page.send('Page.captureScreenshot', { format: 'png', clip });
            fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(p.data, 'base64'));
        };
        // The three Price Settings, then the drops window with the chest's price while Cowbells count.
        await picture('price-settings', `document.getElementById('countCowbellsToggle')`, `(() => { const b = document.getElementById('countCowbellsToggle').closest('.col-md-4').getBoundingClientRect(), t = document.getElementById('selectPrices_consumables').closest('.row').getBoundingClientRect(), e = document.getElementById('countCowbellsHint').getBoundingClientRect(); return { left: b.left, right: b.right, top: t.top - 40, bottom: e.bottom + 16 }; })()`);
        await js(`document.querySelector('[data-bs-target="#editPricesModal"]').click(); true`);
        check('the drops window opens for the picture', await until(`document.getElementById('editPricesModal').classList.contains('show')`, 5000));
        await picture('chest-price', `[...document.querySelectorAll('#noRngRevenueTable tr')].find((r) => r.className === '${CHEST}')`, `document.getElementById('noRngRevenueTable').parentElement.getBoundingClientRect()`);
        await js(`document.querySelector('#editPricesModal [data-bs-dismiss="modal"]').click(); true`);
        check('the drops window closes again', await until(`!document.getElementById('editPricesModal').classList.contains('show')`, 5000));
    }
    await step('Drop Prices to Ask', 'selectPrices_drops', 'ask', { drops: 'ask' }, up);
    await step('Cowbells off again', 'countCowbellsToggle', false, { cowbells: false }, down);
    await step('Cowbells on, at the ask', 'countCowbellsToggle', true, { cowbells: true }, up);

    const longPrices = await js(`[...document.querySelectorAll('.profit-table td[contenteditable]')].map((c) => c.textContent).filter((x) => /[.][0-9]{3,}|e/.test(x))`);
    check('no price cell shows more than two decimals', Array.isArray(longPrices) && longPrices.length === 0, JSON.stringify(longPrices));
    check('a hint is light enough to read in dark mode', await js(`(() => { document.body.classList.add('dark-mode'); const c = getComputedStyle(document.getElementById('countCowbellsHint')).color.match(/[0-9.]+/g).map(Number); return c[0] === 180 && c[1] === 180 && c[2] === 180; })()`));

    check('a reload', await open());
    check('the Cowbell setting is kept in the browser', await js(`document.getElementById('countCowbellsToggle').checked === true`));
    await js(`document.getElementById('buttonGetPrices').click(); true`);
    check('prices fetched with the setting on count Cowbells', await until(`Math.abs((window.prices?.['${COWBELL}']?.bid ?? 0) - 820000) < 1e-3`, 10000));
} catch (e) {
    check('the page test ran', false, e.message);
} finally {
    await chrome.close?.();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
