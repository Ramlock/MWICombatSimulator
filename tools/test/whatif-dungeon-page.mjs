// Test: a dungeon in the built page's What-if window (dist/), in our own headless Chrome, in en, pt and zh: the Zone list with its two groups, the tiers, goals
// and token setting that follow the picked place, the page and the window on one place, what a start sends, the measured figures, the columns of the chosen
// changes, a search refused before any run, a tier the party fails (its ability loadouts, in waves or in Coin), no sideways scroll at 1366 and 1920 px. A stand-in runner answers; its results come from the search itself over
// made-up runs (tools/whatif/synthetic.mjs) of an invented party of five in the Chimerical Den. The rules without a browser: whatif-dungeon-panel.mjs.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-dungeon-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves the dark pictures: the open
// Zone list, the setup, the result, the refusal and the failed tiers, in each language.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist, TEST_VERSION } from '../page-link.mjs';
import { dungeonRun, loadPrices, DEFAULT_PRICES } from '../whatif/engine.mjs';
import { loadScenario, runSynthetic } from '../whatif/synthetic.mjs';
import { A, scenarioOf } from './synthetic/loadout-scenario.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LANGS = ['en', 'pt', 'zh'];
const texts = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));

// ---- The results: 6.29 completed runs an hour, one run worth what the simulator's own price snapshot says, three changes that are worth something ----
const DEN = '/actions/combat/chimerical_den', PARTY = [1, 2, 3, 4, 5].map((n) => 'Player ' + n), SEARCHED = ['Player 1', 'Player 3'], RUNS = 6.29;
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), perRun = dungeonRun(DEN, 0, loadPrices(DEFAULT_PRICES)).perRun, runsPerDay = RUNS * 24 * PARTY.length;
const dearer = (v, k) => (typeof v === 'number' ? (v > 0 ? v * k : v) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, dearer(b, k)])) : v);
const each = (v) => Object.fromEntries(PARTY.map((n) => [n, v])), up = (player, slot, delta, loot, runs) => ({ match: { op: 'enhance', player, slot, delta }, loot, runs });
const invented = {
    ...scenario, players: PARTY.map((name, i) => ({ ...structuredClone(scenario.players[i % 3]), name })), budgets: Object.fromEntries(SEARCHED.map((n) => [n, 1e9])), market: { ...scenario.market, marketData: dearer(scenario.market.marketData, 120) },
    effects: [up('Player 3', 'head', 2, 21e6, 0.37), up('Player 1', 'body', 2, 11e6, 0.18), up('Player 1', 'legs', 1, 4e6, 0.05)],
    model: { ...scenario.model, lootPerDay: runsPerDay * perRun.net, supplies: each(200000), need: each({ hp: 8000, mp: 4000 }), dungeon: { completedPerHour: RUNS, runsSd50: 0.04, failedShare: 0.004, tokenValuePerDay: runsPerDay * perRun.tokenValue, perRun } },
};
const made = {}, log = console.log;
console.log = () => {}; // the search prints its rounds
try { for (const tokens of ['shop', 'zero']) made[tokens] = (await runSynthetic(invented, { zone: DEN, tier: 0, levers: ['equip'], 'max-up': 2, 'max-payback': 0, players: SEARCHED, tokens })).result; } finally { console.log = log; }
check('the stand-in\'s results: three chosen changes with the tokens valued, refused for its keys with the tokens at 0', made.shop.steps.length === 3 && made.shop.steps.every((s) => s.dungeon) && made.zero.refused?.reason === 'keys-over-chests' && made.zero.steps.length === 0, JSON.stringify([made.shop.steps.map((s) => s.desc), made.zero.refused]));

// ---- Two tiers the party fails, its abilities searched: at T2 Rejuvenate gets it through and Frenzy pays, at T1 Frenzy only takes it 5 waves further ----
const MEMBERS = { 'Player 1': ['slash', ['critical_aura', 'berserk', 'cleave']], 'Player 2': ['tank'], 'Player 3': ['mage', [null, 'toxic_pollen']], 'Player 4': ['ranged', [null, 'steady_shot']], 'Player 5': ['mage', [null, 'entangle']] };
const BOOKS = Object.values(JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data/itemDetailMap.json'), 'utf8'))).filter((i) => i.abilityBookDetail);
async function failedTier(tier, effects) {
    const sc = scenarioOf(MEMBERS, {}, { sd: 20000 }), perRun = dungeonRun(DEN, tier, loadPrices(DEFAULT_PRICES)).perRun;
    sc.effects = effects.map(({ ability, ...e }) => ({ match: { op: 'ability', ability: A(ability) }, ...e }));
    sc.market = structuredClone(sc.market);
    for (const b of BOOKS) sc.market.marketData[b.hrid] = { 0: { a: 400000, b: 380000 } };
    sc.model = { ...sc.model, lootPerDay: 0, dungeon: { completedPerHour: 6, failedShare: 1, failedWave: 20, waveSd50: 0.03, tokenValuePerDay: 0, perRun } };
    let running = null;
    const r = await runSynthetic(sc, { zone: DEN, tier, players: SEARCHED, budgets: SEARCHED.map((n) => n + '=1000000000').join(), loadoutRuns: 3 }, { onProgress: (p) => { if (p.stage === 'loadout party 1') running = p; } });
    // What the window has while the final check runs: the figures as the party stands and the loadouts found, none of them checked yet.
    const p = r.partials.filter((x) => !x.steps.length).at(-1), loadout = Object.fromEntries(Object.entries(p.loadout).map(([n, { final, ...l }]) => [n, l]));
    return { result: r.result, running, done: r.lastProgress, partial: { ...p, loadout, dungeon: { ...p.dungeon, after: undefined } } };
}
console.log = () => {};
const fails = {};
try { fails[2] = await failedTier(2, [{ ability: 'rejuvenate', share: -1, loot: 40e6 }, { ability: 'frenzy', waves: 3, loot: 6e6 }]); fails[1] = await failedTier(1, [{ ability: 'frenzy', waves: 5, loot: -1e6 }, { ability: 'precision', loot: 9e6, waves: -1 }]); } finally { console.log = log; }
check('the stand-in\'s failed tiers: at T2 the changes get the party through, at T1 they do not', fails[2].result.dungeon.failing && fails[2].result.dungeon.after?.failing === false && fails[1].result.dungeon.after?.failing === true && fails[1].result.steps[0]?.rankedBy === 'wave' && !!fails[2].running?.parts && !!fails[2].partial, JSON.stringify([fails[2].result.dungeon.after, fails[1].result.dungeon.after, !!fails[2].running?.parts, !!fails[2].partial]));

let over = false, received = null, searches = 0;
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname === '/api/version') return send(200, TEST_VERSION);
    if (url.pathname === '/api/search' && req.method === 'POST') {
        let data = '';
        req.on('data', (c) => (data += c));
        req.on('end', () => { received = JSON.parse(data); send(200, { id: 'search-' + ++searches }); });
        return;
    }
    if (url.pathname === '/api/search/search-' + searches && received) {
        const { zone, tier, tokens } = received.options, request = { goal: received.goal, zone, tier, budgets: received.budgets, players: received.players, levers: received.levers, maxPayback: received.maxPayback, ...(tokens ? { tokens } : {}) };
        const failed = fails[tier];
        if (failed) return send(200, over ? { state: 'done', request, progress: failed.done, result: { ...failed.result, setups: received.setups } } : { state: 'running', request, progress: failed.running, partial: { ...failed.partial, setups: received.setups }, partialVersion: searches });
        const result = { ...made[tokens ?? 'shop'], setups: received.setups, options: { ...made[tokens ?? 'shop'].options, pricesTimestamp: Date.now() / 1000 } };
        return send(200, over ? { state: 'done', request, progress: { stage: 'done', elapsedSeconds: 5400 }, result } : { state: 'running', request, progress: { stage: 'dungeon', runsPlanned: 16, runsDone: 7, etaSeconds: 40, elapsedSeconds: 31 } });
    }
    if (url.pathname.startsWith('/api/')) return send(200, []);
    sendDist(req, res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-dungeon-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1920, height: 1080 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    await linkRunner(page, base);
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`);
    const width = async (w) => { await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1080, deviceScaleFactor: 1, mobile: false }); await sleep(150); };
    // The whole window's content in one picture, however tall.
    const shot = async (name) => {
        if (!shots) return;
        await width(1500);
        const h = await js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'); b.scrollTop = 0; return Math.ceil(b.scrollHeight + document.querySelector('#whatIfModal .modal-content').offsetHeight - b.clientHeight + 40); })()`);
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: Math.max(600, h), deviceScaleFactor: 1, mobile: false });
        await sleep(300);
        const s = await page.send('Page.captureScreenshot', { format: 'png' });
        fs.mkdirSync(shots, { recursive: true });
        fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(s.data, 'base64'));
        await width(1920);
    };
    const language = async (lng) => {
        await js(`[...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent.trim() === '${{ en: 'English', pt: 'Português', zh: '中文' }[lng]}').click(), true`);
        return until(`i18next.language === '${lng}' && document.querySelector('#whatIfModal [data-i18n="common:whatIf.goalLabel"]').textContent === ${JSON.stringify(texts[lng].goalLabel)}`, 5000);
    };
    const set = (id, value) => js(`(() => { const s = document.getElementById('${id}'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
    const click = (id) => js(`document.getElementById('${id}').click(), true`);
    // Everything the place decides, in the window and on the page.
    const place = () => js(`(() => { const v = (id) => document.getElementById(id).value, offered = (id) => [...document.getElementById(id).options].filter((o) => !o.hidden && !o.disabled).map((o) => o.value).join();
        return { zone: v('selectWhatIfZone'), tier: v('selectWhatIfTier'), goal: v('selectWhatIfGoal'), tiers: offered('selectWhatIfTier'), goals: offered('selectWhatIfGoal'), tokens: document.getElementById('whatIfTokensRow').offsetParent !== null,
            page: { dungeon: document.getElementById('simDungeonToggle').checked, zone: v('selectZone'), dungeonZone: v('selectDungeon'), tier: v('selectDifficulty'), ticks: [1, 2, 3, 4, 5].map((n) => Number(document.getElementById('player' + n).checked)).join('') } }; })()`);
    const groups = () => js(`[...document.querySelectorAll('#selectWhatIfZone optgroup')].map((g) => ({ label: g.label, shown: [...g.children].filter((o) => !o.hidden).map((o) => o.value), names: [...g.children].filter((o) => !o.hidden).map((o) => o.textContent), hidden: [...g.children].filter((o) => o.hidden).length }))`);

    await page.send('Page.navigate', { url: base });
    await sleep(300);
    await until(`document.getElementById('selectZone')?.options.length > 3 && document.querySelectorAll('.language-switcher button').length === 3`);
    // The page as a player left it: the players 1 and 3 ticked, tier 5.
    await js(`(() => { for (const n of [1, 2, 3, 4, 5]) { const c = document.getElementById('player' + n); if (c.checked !== [1, 3].includes(n)) c.click(); } return true; })()`);
    await set('selectDifficulty', '5');
    await js(`bootstrap.Modal.getOrCreateInstance(document.getElementById('whatIfModal')).show(), true`);
    check('the window opens with a runner, dark', await until(`document.getElementById('whatIfModal').classList.contains('show') && document.querySelectorAll('#whatIfLevers .form-check').length > 0 && document.getElementById('whatIfModal').dataset.runnerView === 'search'`) && await js(`document.body.classList.contains('dark-mode')`));
    await js(`(() => { for (const c of document.querySelectorAll('#whatIfPlayers .whatif-simulate')) if (!c.checked) c.click(); for (const c of document.querySelectorAll('#whatIfPlayers .whatif-search')) if (c.checked !== ['Player 1', 'Player 3'].includes(c.dataset.player)) c.click(); return true; })()`);

    // ---- The place ----
    // The name in the closed Zone field, whole: its text measured in the field's own font against the room the field has before its arrow.
    const nameFits = () => js(`(() => { const s = document.getElementById('selectWhatIfZone'), c = getComputedStyle(s), x = document.createElement('canvas').getContext('2d'); x.font = c.font; const room = s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight); return [...s.options].filter((o) => o.dataset.maxTier !== undefined && x.measureText(o.textContent).width > room).map((o) => o.textContent + ' ' + Math.round(x.measureText(o.textContent).width) + ' of ' + Math.round(room)); })()`);
    const before = await place(), [zones, dungeons] = await groups();
    check('on a planet: every tier, no goal of a dungeon, no token setting', before.tiers === '0,1,2,3,4,5' && before.tier === '5' && before.goals === 'profit,exp' && !before.tokens && !before.page.dungeon && before.page.ticks === '10100', JSON.stringify(before));
    check('the Zone list: the planets, then the five dungeons, listed though "Hide single monsters" is on', zones.label === 'Planets' && zones.hidden > 0 && dungeons.label === 'Dungeons (party of up to 5)' && dungeons.shown.map((h) => h.split('/').pop()).join() === 'chimerical_den,sinister_circus,enchanted_fortress,pirate_cove,constellation_temple', JSON.stringify([zones, dungeons]));
    await click('whatIfPlanetsOnlyToggle');
    const [all] = await groups();
    check('with "Hide single monsters" off the first group is every zone', all.label === 'Zones' && all.hidden === 0 && all.shown.length > zones.shown.length, JSON.stringify([all.label, all.shown.length]));
    await click('whatIfPlanetsOnlyToggle');
    await set('selectWhatIfZone', DEN);
    const inside = await place();
    check('a dungeon picked at T5: T0, of T0 to T2; the dungeon\'s goals; the token setting', inside.tier === '0' && inside.tiers === '0,1,2' && inside.goals === 'profit,exp,runs,tokens' && inside.goal === 'profit' && inside.tokens, JSON.stringify(inside));
    check('the page goes to the same dungeon and tier, with its five players', inside.page.dungeon && inside.page.dungeonZone === DEN && inside.page.tier === '0' && inside.page.ticks === '11111', JSON.stringify(inside.page));
    await set('selectWhatIfTier', '2');
    check('a tier picked in the window is the page\'s', (await place()).page.tier === '2');
    await set('selectWhatIfTokens', 'zero');
    await set('selectWhatIfGoal', 'runs');
    const runsGoal = await place();
    check('goal completed runs: no token setting', runsGoal.goal === 'runs' && !runsGoal.tokens, JSON.stringify(runsGoal));
    await js(`bootstrap.Modal.getInstance(document.getElementById('whatIfModal')).hide(), true`);
    await until(`!document.getElementById('whatIfModal').classList.contains('show')`); await sleep(400);
    await js(`bootstrap.Modal.getInstance(document.getElementById('whatIfModal')).show(), true`);
    await until(`document.getElementById('whatIfModal').classList.contains('show')`); await sleep(400);
    const again = await place();
    check('closed and opened again: the same dungeon, tier and goal', again.zone === DEN && again.tier === '2' && again.goal === 'runs' && again.tiers === '0,1,2', JSON.stringify(again));
    await set('selectWhatIfZone', before.zone);
    const back = await place();
    check('back on the planet: profit, every tier, and the page as it was, its players\' ticks too', back.goal === 'profit' && back.goals === 'profit,exp' && back.tiers === '0,1,2,3,4,5' && !back.tokens && !back.page.dungeon && back.page.zone === before.page.zone && back.page.ticks === '10100', JSON.stringify(back));
    await set('selectWhatIfZone', DEN); await set('selectWhatIfTier', '0'); await set('selectWhatIfTokens', 'shop');
    for (const lng of LANGS) {
        check(`${lng}: the page changes language`, await language(lng));
        const [a, b] = await groups(), tl = texts[lng].dungeon;
        check(`${lng}: the groups, the dungeons and the token setting in that language`, a.label === tl.planets && b.label === tl.dungeons.replace('{{n}}', '5') && b.names[0] === await js(`i18next.t('actionNames.${DEN}')`) && (lng === 'en' || b.names[0] !== dungeons.names[0]) && (await text('#whatIfTokensRow')).includes(tl.tokensShop), JSON.stringify([a.label, b]));
        const label = (id) => js(`document.querySelector('label[for="${id}"]').textContent`), named = { en: 'Hide single monsters', pt: 'Ocultar monstros individuais', zh: '隐藏单一怪物' }[lng];
        check(`${lng}: the box is named for what it hides, and the page's own keeps its name`, await label('whatIfPlanetsOnlyToggle') === named && await label('planetsOnlyToggle') === await js(`i18next.t('party.planetsOnly')`), await label('whatIfPlanetsOnlyToggle'));
        for (const w of [1366, 1920]) { await width(w); const tier = await js(`(() => { const t = document.getElementById('selectWhatIfTier'); return t.clientWidth; })()`); check(`${lng}, ${w} px: the Tier field still has room for its value and arrow`, tier >= 55, tier + ' px'); const cut = await nameFits(); check(`${lng}, ${w} px: every dungeon's name fits the closed Zone field`, cut.length === 0, cut.join('; ')); }
        await shot(`setup-${lng}`);
        // The list as it is when open: drawn in the page, since a picture cannot hold the browser's own drop-down.
        await js(`(() => { const s = document.getElementById('selectWhatIfZone'), body = document.querySelector('#whatIfModal .modal-body'), open = s.cloneNode(true), at = s.getBoundingClientRect(), to = body.getBoundingClientRect(); open.value = s.value; open.id = 'openList'; open.size = [...s.options].filter((o) => !o.hidden).length + 2; body.style.position = 'relative';
            open.style.cssText = 'position:absolute;z-index:9;height:auto;width:max-content;min-width:' + at.width + 'px;background:#212529;color-scheme:dark;left:' + (at.left - to.left) + 'px;top:' + (at.bottom - to.top + body.scrollTop + 2) + 'px'; body.append(open); body.style.minHeight = Math.ceil(at.bottom - to.top + body.scrollTop + open.offsetHeight + 24) + 'px'; return true; })()`);
        await shot(`zones-${lng}`);
        await js(`(() => { document.getElementById('openList').remove(); document.querySelector('#whatIfModal .modal-body').style.minHeight = ''; return true; })()`);
    }
    await language('en');
    await set('selectWhatIfGoal', 'runs');
    await click('whatIfLever_places');
    check('with Places ticked a dungeon\'s goal is refused before Start is pressed', await js(`(() => { const e = document.getElementById('whatIfPlacesGoal'); return e.getClientRects().length > 0 && e.textContent === ${JSON.stringify(texts.en.places.dungeonGoal)}; })()`));
    await click('buttonWhatIfSearch');
    check('a run of places refuses a dungeon\'s goal and says which goal to pick', await until(`document.getElementById('whatIfMessage').textContent === ${JSON.stringify(texts.en.places.dungeonGoal)}`, 5000), await text('#whatIfMessage'));
    await click('whatIfLever_places');
    await set('selectWhatIfGoal', 'profit');

    // ---- The search ----
    const look = async (lng, when) => {
        for (const w of [1366, 1920]) {
            await width(w);
            const m = await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'); return { over: body.scrollWidth - body.clientWidth, cut: [...document.querySelectorAll('#whatIfResult .whatif-table td, #whatIfResult .whatif-table th, #whatIfResult .whatif-chip')].filter((c) => c.offsetParent && c.scrollWidth > c.clientWidth + 1).map((c) => c.innerText.slice(0, 40)) }; })()`);
            check(`${lng}, ${when}, ${w} px: no sideways scroll, nothing cut`, m.over <= 0 && !m.cut.length, JSON.stringify(m));
        }
        await width(1920);
    };
    await click('buttonWhatIfSearch');
    check('the search starts: the progress says the dungeon is measured', await until(`document.getElementById('whatIfProgress').innerText.includes(${JSON.stringify(texts.en.dungeon.stage)})`), await text('#whatIfProgress'));
    check('the start sends the dungeon, its tier and the five players, and nothing of tokens at their shop trade', received.options.zone === DEN && Number(received.options.tier) === 0 && received.goal === 'profit' && received.setups.length === 5 && received.players.join() === SEARCHED.join() && !('tokens' in received.options), JSON.stringify({ ...received, setups: received.setups.length, options: { ...received.options, marketplace: 0 } }));
    over = true;
    check('the search ends: the measured figures, three changes, their runs an hour and failed share', await until(`document.querySelectorAll('#whatIfResult [data-dungeon]').length === 5 && document.querySelectorAll('#whatIfResult [data-step-runs]').length === 3 && document.querySelectorAll('#whatIfResult [data-step-failed]').length === 3`), (await text('#whatIfResult')).slice(0, 600));
    const figure = (key) => js(`document.querySelector('#whatIfResult [data-dungeon="${key}"]').innerText.replace(/\\s+/g, ' ')`), rowRuns = () => js(`[...document.querySelectorAll('#whatIfResult [data-step-runs]')].map((c) => parseFloat(c.innerText))`);
    // By hand: 943.2 M Coin of tokens a day for the party, 188.6 M for one of five; 129.1 M of profit, 25.8 M each; without the tokens a loss of 162.8 M each.
    check('the figures are one player\'s, a fifth of the party\'s; the loss without tokens in the warning colour', / 26M/.test(await figure('profit')) && / 189M/.test(await figure('tokens')) && / -163M/.test(await figure('other')) && await js(`!!document.querySelector('#whatIfResult [data-dungeon="other"] .whatif-chip-warn')`), [await figure('profit'), await figure('tokens'), await figure('other')].join(' | '));
    const perRow = await rowRuns();
    check('each change raises the runs an hour over the start and the row above', perRow.length === 3 && perRow.every((v, i) => v > (i ? perRow[i - 1] : RUNS - 0.03)) && Math.abs(perRow[2] - (RUNS + 0.6)) < 0.05, perRow.join());
    for (const lng of LANGS) {
        await language(lng); await sleep(300);
        const tl = texts[lng].dungeon, shown = await text('#whatIfResult');
        check(`${lng}: the figures' names, the columns and the line on one run`, [tl.runs, tl.failed, tl.tokens, tl.profitZero, tl.col.runs, tl.runRules].every((x) => shown.includes(x)), shown.slice(0, 600));
        await look(lng, 'done');
        await shot(`result-${lng}`);
    }
    await language('en');

    // ---- Tokens counted as 0: refused before any run ----
    await set('selectWhatIfTokens', 'zero');
    await click('buttonWhatIfSearch');
    check('tokens at 0 go with the start, and the search is refused in the window, with no table and no made-up figure', await until(`document.querySelectorAll('#whatIfResult [data-refused="keys-over-chests"]').length === 1 && !document.querySelector('#whatIfResult [data-dungeon]') && !document.querySelector('#whatIfResult [data-step-runs]')`) && received.options.tokens === 'zero', JSON.stringify(received.options.tokens) + ' ' + (await text('#whatIfResult')).slice(0, 400));
    check('the summary bar says the tokens count as 0', (await js(`document.getElementById('whatIfSummaryChips').textContent`)).includes(texts.en.dungeon.tokensZero));
    for (const lng of LANGS) {
        await language(lng); await sleep(300);
        check(`${lng}: the refusal in that language`, (await text('#whatIfResult')).includes(texts[lng].dungeon.refused.title));
        await look(lng, 'refused');
        await shot(`refused-${lng}`);
    }

    // ---- A tier the party fails: the ability loadout of the party, ranked by the waves until the party passes ----
    await language('en');
    await set('selectWhatIfTokens', 'shop');
    const boxes = () => js(`[...document.querySelectorAll('#whatIfLevers .form-check')].filter((r) => !r.hidden).map((r) => r.querySelector('input').value).filter((v) => v !== 'places')`);
    for (const goal of ['profit', 'exp', 'runs', 'tokens']) {
        await set('selectWhatIfGoal', goal);
        const b = await boxes();
        check(`goal ${goal} in a dungeon: the Ability loadout box, in place of the three over the same slots`, b.includes('loadout') && !['abilities', 'order', 'books'].some((x) => b.includes(x)), b.join());
    }
    await set('selectWhatIfGoal', 'profit');
    const failing = () => js(`(() => { const f = document.querySelector('#whatIfResult [data-failing]'); return f ? { state: f.dataset.failing, text: f.innerText } : null; })()`);
    const lookParty = async (lng, when) => {
        await look(lng, when);
        for (const w of [1366, 1920]) {
            await width(w);
            const cut = await js(`[...document.querySelectorAll('.whatif-part-label, table.whatif-loadouts td, table.whatif-loadouts th, #whatIfResult [data-failing]')].filter((c) => c.offsetParent && c.scrollWidth > c.clientWidth + 1).map((c) => c.innerText.slice(0, 40))`);
            check(`${lng}, ${when}, ${w} px: no stage, no loadout and no word of the failed tier cut`, !cut.length, cut.join(' | '));
        }
        await width(1920);
    };
    for (const tier of [2, 1]) {
        await set('selectWhatIfTier', String(tier));
        over = false;
        await click('buttonWhatIfSearch');
        if (tier === 2) {
            check('failed tier, running: the auras first, a row a player and stage, one check of the party; the result says the party fails', await until(`['auras', 'sets', 'orders', 'party'].every((k) => document.querySelector('#whatIfProgress tr[data-kind="loadout-' + k + '"]')) && document.querySelector('#whatIfResult [data-failing]')?.dataset.failing === 'now'`), (await text('#whatIfProgress')).slice(0, 800) + ' | ' + JSON.stringify(await failing()));
            check('the start sends the party\'s ability search, and no hidden box', received.levers.includes('loadout') && !['abilities', 'order', 'books'].some((x) => received.levers.includes(x)) && Number(received.options.tier) === 2, received.levers.join());
            for (const lng of LANGS) {
                await language(lng); await sleep(300);
                check(`${lng}: the stages of the party in that language`, ['auras', 'party'].every((k) => !!texts[lng].loadout.part[k]) && (await text('#whatIfProgress')).includes(texts[lng].loadout.part.auras.replace('{{player}}', '').trim()), (await text('#whatIfProgress')).slice(0, 500));
                await lookParty(lng, 'failed tier running');
                await shot(`failed-running-${lng}`);
            }
            await language('en');
        }
        over = true;
        const state = tier === 2 ? 'passes' : 'still', waves = tier === 1;
        check(`T${tier}: the search ends: the party ${state}, a wave column, a table a searched player`, await until(`document.querySelector('#whatIfResult [data-failing]')?.dataset.failing === '${state}' && document.querySelectorAll('#whatIfResult [data-step-wave]').length > 0 && document.querySelectorAll('table.whatif-loadouts').length === 2`), JSON.stringify(await failing()) + (await text('#whatIfResult')).slice(0, 600));
        for (const lng of LANGS) {
            await language(lng); await sleep(300);
            const tl = texts[lng], f = await failing(), head = await js(`[...document.querySelectorAll('table.whatif-loadouts thead')].map((h) => h.innerText).join(' ')`), table = await js(`[...document.querySelectorAll('table.whatif-loadouts tbody')].map((h) => h.innerText).join(' ')`), whole = await text('#whatIfResult');
            check(`${lng}, T${tier}: the party fails as it stands, all its runs, at wave 20; what ranks the changes`, f.text.includes(tl.dungeon.fails.title) && /100\s?%/.test(f.text) && /\b20(?!\d)/.test(f.text) && f.text.includes(tl.dungeon.fails.rule.split('}}').at(-1).trim().slice(-20)) && !/\{\{|NaN|undefined/.test(whole), f.text);
            // Written above: at T1 two of five take Frenzy, 5 waves further each; at T2 the gains are Coin.
            check(`${lng}, T${tier}: the tables are in ${waves ? 'waves' : 'Coin'}, each loadout not taken says why`, head.includes(tl.col.partyGainWaves) === waves && head.includes(tl.loadout.col.gain) === !waves && Object.values(tl.loadout.why).some((w) => table.includes(w)) && table.includes(tl.loadout.inPlan) && (!waves || /\b[45]\.\d+ ± 0\.\d+/.test(table)), head + ' | ' + table.slice(0, 400));
            const cells = await js(`[...document.querySelectorAll('#whatIfResult [data-step-wave]')].map((c) => c.innerText.trim())`), last = cells.at(-1);
            check(`${lng}, T${tier}: no wave past the last, ${tier === 2 ? 'a word once every run is completed' : 'a figure while runs fail'}; no line on losing money at base`, cells.every((c) => c === tl.dungeon.finished || parseFloat(c.replace(',', '.')) <= 50) && (last === tl.dungeon.finished) === (tier === 2) && !whole.includes(tl.result.baseLoses), cells.join(' | '));
            await lookParty(lng, `T${tier} done`);
            await shot(`failed-${state}-${lng}`);
        }
        await language('en');
    }
    page.close();
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
