// Test: the ability loadout search in the built page's What-if window (dist/), in our own headless Chrome, in en, pt and zh: the boxes follow the goal and the
// zone, the notice before the start, what a start sends, the progress rows, the results table, no sideways scroll at 1366 and 1920 px. A stand-in runner
// answers with made-up players and figures; the progress rows come from the search's own tracker (tools/whatif/progress.mjs).
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-loadout-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves the dark pictures: the setup,
// the search running and the search done, in each language.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist, TEST_VERSION } from '../page-link.mjs';
import { createParts } from '../whatif/progress.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));

// ---- The stand-in runner: a search that runs until `over`, then is done ----
const A = (s) => '/abilities/' + s, SETS = 672;
const parts = createParts({ stages: [{ k: 2 }], candidates: null, maxSteps: 3, kinds: ['foods', 'drinks'], loadouts: 2, loadoutPlayers: ['Player 1', 'Player 3'], loadoutFinal: true });
const race = (stage, more = {}) => ({ stage, runsPlanned: 380, runsDone: 212, candidatesLeft: 0, etaSeconds: null, round: 2, phase: 'search', stageCandidates: 60, stageContending: 31, stagePaused: 0, stageDropped: 29, stageRuns: 212, stageSimHours: 10600, stageAcceptable: 1, secondsPerRun: 1.52, elapsedSeconds: 1741, ...more });
parts.sync(race('foods', { round: 3, stageCandidates: 90, stageRuns: 1210, stageSimHours: 60500 }));
parts.sync(race('drinks', { round: 2, stageCandidates: 60, stageRuns: 640, stageSimHours: 32000 }));
parts.sync(race('loadout sets 1', { round: 3, stageCandidates: SETS, stageRuns: 4310, stageSimHours: 215500 }));
const kept = { 'loadout sets 1': { kept: 10, of: SETS } };
// Its Details hold the most a running row can: runs kept from before a stop, changes near the limit, runs in flight.
const now = race('loadout orders 1', { loadoutKept: kept, stageNear: 12, runsKept: { stage: 'loadout orders 1', round: 2, kept: 121, total: 380 } }), running = { ...now, inFlight: { runs: 24, ids: [] }, parts: parts.sync(now) };
const done = { stage: 'done', loadoutKept: { ...kept, 'loadout orders 1': { kept: 10, of: 60 }, 'loadout sets 2': { kept: 10, of: 318 }, 'loadout orders 2': { kept: 10, of: 54 } }, elapsedSeconds: 9120 };
for (const stage of ['loadout final 1', 'loadout sets 2', 'loadout orders 2', 'loadout final 2', 'screen', 'greedy step 1', 'confirmation']) parts.sync(stage.includes('final') || stage === 'confirmation' ? { stage, runsPlanned: 640, runsDone: 640, candidatesLeft: 0, etaSeconds: 0, loadoutKept: done.loadoutKept } : race(stage, { loadoutKept: done.loadoutKept }));
const finished = { ...done, parts: parts.sync(done) };
const level = (a, known, to) => ({ ability: A(a), known, to });
const row = (player, id, special, abilities, levels, more) => ({ player, id, special: A(special), abilities: abilities.map(A), triggers: {}, status: 'in', levels, seeds: 16, hours: 75, notTaken: 'better', ...more });
const final1 = [
    row('Player 1', 'a', 'critical_aura', ['elemental_affinity', 'toxic_pollen', 'natures_veil', 'entangle'], [level('toxic_pollen', 52, 52)], { books: 0, cost: 0, gain: 1900000, gainSe: 150000, payback: 0, notTaken: undefined, step: 1 }),
    row('Player 1', 'b', 'speed_aura', ['toxic_pollen', 'rejuvenate', 'natures_veil', 'entangle'], [level('rejuvenate', 0, 34)], { books: 212, cost: 64000000, gain: -800000, gainSe: 150000, payback: 41.3 }),
    row('Player 1', 'c', 'critical_aura', ['precision', 'toxic_pollen', 'natures_veil', 'entangle'], [level('precision', 12, 30)], { books: 148, cost: 38000000, gain: 400000, gainSe: 150000, payback: 57.6 }),
];
const final3 = [
    row('Player 3', 'd', 'speed_aura', ['berserk', 'precision', 'maim', 'cleave'], [level('berserk', 0, 28), level('maim', 0, 22)], { books: 176, cost: 41000000, costBound: 'upper', gain: 700000, gainSe: 140000, payback: 47.2, notTaken: undefined, step: 2 }),
    row('Player 3', 'e', 'fierce_aura', ['berserk', 'precision', 'maim', 'cleave'], [level('fierce_aura', 0, 31), level('berserk', 0, 28), level('maim', 0, 22)], { books: 402, cost: 118000000, costBound: 'upper', gain: 900000, gainSe: 140000, payback: 96.4 }),
    { player: 'Player 3', id: 'f', special: A('speed_aura'), abilities: ['berserk', 'frenzy', 'maim', 'cleave'].map(A), triggers: {}, status: 'noSeller', missing: A('frenzy'), notTaken: 'noSeller' },
];
const stepOf = (r, gain) => ({ id: r.id, kind: 'loadout', player: r.player, desc: `${r.player} loadout ${[r.special, ...r.abilities].map((x) => x.split('/').pop() + ' ' + (r.levels.find((l) => l.ability === x)?.to ?? 50)).join(', ')}`, loadout: r, versus: 88, cost: r.cost, costBound: r.costBound, costPath: 'market', note: '',
    gainPerUser: null, sePerUser: null, buyerNet: gain, buyerNetSe: 150000, payback: r.payback, runningCost: r.cost, accepted: true, ops: [r.special, ...r.abilities].map((ability, index) => ({ op: 'ability', player: r.player, index, ability, level: 50 })) });
let over = false, received = null;
const resultOf = (all) => ({
    goal: 'profit', players: ['Player 1', 'Player 3'], setups: received.setups, zone: received.options.zone, tier: received.options.tier, basePerUser: 30000000, pricesAt: Date.now() / 1000, overBudget: [], singles: [], budgets: {}, options: {},
    loadout: { 'Player 1': { role: 'mage', level: 52, loadouts: SETS, stages: [{ stage: 'sets' }, { stage: 'orders' }], best: [], final: final1 }, ...(all ? { 'Player 3': { role: 'melee', level: 30, loadouts: 318, stages: [{ stage: 'sets' }, { stage: 'orders' }], best: [], final: final3, noLearnedList: true } } : {}) },
    steps: all ? [stepOf(final1[0], 1900000), stepOf(final3[0], 700000)] : [],
});
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname === '/api/version') return send(200, TEST_VERSION);
    if (url.pathname === '/api/search' && req.method === 'POST') {
        let data = '';
        req.on('data', (c) => (data += c));
        req.on('end', () => { received = JSON.parse(data); send(200, { id: 'search-1' }); });
        return;
    }
    if (url.pathname === '/api/search/search-1') {
        const request = { goal: received.goal, zone: received.options.zone, tier: received.options.tier, budgets: received.budgets, players: received.players, levers: received.levers, maxPayback: received.maxPayback };
        return send(200, over ? { state: 'done', request, progress: finished, result: resultOf(true) } : { state: 'running', request, progress: running, partial: resultOf(false), partialVersion: 1 });
    }
    if (url.pathname.startsWith('/api/')) return send(200, []);
    sendDist(req, res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-loadout-'));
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
    const boxes = () => js(`[...document.querySelectorAll('#whatIfLevers .form-check')].filter((r) => r.offsetParent !== null).map((r) => r.querySelector('input').value).filter((v) => v !== 'places').join()`);

    await page.send('Page.navigate', { url: base });
    await sleep(300);
    await until(`document.getElementById('selectZone')?.options.length > 3 && document.querySelectorAll('.language-switcher button').length === 3`);
    await js(`localStorage.setItem('whatIfExport:Player 1', ${JSON.stringify(JSON.stringify({ name: 'Player 1', inventory: [], learnedAbilities: [{ abilityHrid: A('toxic_pollen'), level: 52, experience: 0 }] }))}), true`);
    await js(`bootstrap.Modal.getOrCreateInstance(document.getElementById('whatIfModal')).show(), true`);
    check('the window opens with a runner, dark', await until(`document.getElementById('whatIfModal').classList.contains('show') && document.querySelectorAll('#whatIfLevers .form-check').length > 0 && document.getElementById('whatIfModal').dataset.runnerView === 'search'`) && await js(`document.body.classList.contains('dark-mode')`));
    // Players 1 (with a list of learned abilities) and 3 (none) in the simulation, no other.
    await js(`(() => { for (const c of document.querySelectorAll('#whatIfPlayers .whatif-simulate')) if (c.checked !== ['1', '3'].includes(c.value)) c.click(); return true; })()`);

    // ---- The boxes and the notice ----
    const planet = await js(`[...document.getElementById('selectWhatIfZone').options].find((o) => o.dataset.planet === '1').value`), dungeon = await js(`[...document.getElementById('selectWhatIfZone').options].find((o) => o.dataset.planet !== '1')?.value ?? null`);
    await set('selectWhatIfGoal', 'profit'); await set('selectWhatIfZone', planet);
    const NEW = await boxes();
    check('profit on a planet: the one box, in place of the three', NEW.includes('loadout') && !/abilities|order|books/.test(NEW), NEW);
    const notice = await text('#whatIfNoAbilities');
    check('the notice names the player with no list, before the start', /Player 3/.test(notice) && !/Player 1/.test(notice) && /≤/.test(notice), notice);
    await js(`document.getElementById('whatIfLever_loadout').click(), true`);
    check('the box unticked: no notice', await js(`document.getElementById('whatIfNoAbilities').hidden`));
    await js(`document.getElementById('whatIfLever_loadout').click(), true`);
    await set('selectWhatIfGoal', 'exp');
    const EXP = await boxes();
    check('the EXP goal: the three boxes and not the new one', !/loadout/.test(EXP) && ['abilities', 'order', 'books'].every((x) => EXP.split(',').includes(x)), EXP);
    await set('selectWhatIfGoal', 'profit');
    if (dungeon) { await set('selectWhatIfZone', dungeon); const D = await boxes(); check('a dungeon: the three boxes and not the new one; of the boxes, only Charms is there for profit and not for EXP', D.split(',').includes('charms') && D.split(',').filter((x) => x !== 'charms').join() === EXP, `${D} / ${EXP}`); await set('selectWhatIfZone', planet); }
    check('back to profit on a planet: the new box again, still ticked', await boxes() === NEW && await js(`document.getElementById('whatIfLever_loadout').checked`));
    for (const lng of ['en', 'pt', 'zh']) {
        check(`${lng}: the page changes language`, await language(lng));
        check(`${lng}: the box and the notice in that language`, (await text('#whatIfLevers')).includes(texts[lng].lever.loadout.name) && await boxes() === NEW && (await text('#whatIfNoAbilities')).includes(texts[lng].loadout.noList.split('}}')[1].trim().slice(0, 12)));
        await shot(`loadout-setup-${lng}`);
    }
    await language('en');

    // ---- The search ----
    await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
    check('the search starts and its rows show', await until(`document.querySelectorAll('#whatIfProgress tr[data-kind^="loadout-"]').length === 6 && !!document.querySelector('table.whatif-loadouts')`));
    check('the start sends the ticked boxes that show, and no hidden one', received.levers.includes('loadout') && !['abilities', 'order', 'books'].some((x) => received.levers.includes(x)), received.levers.join());
    // Details of the running row: each count whole inside the cell, and the cell before the buttons.
    const details = async (lng) => {
        for (const w of [1366, 1920]) {
            await width(w);
            const d = await js(`(() => { const td = document.querySelector('#whatIfProgress tr.whatif-part-running td.whatif-part-detail'), c = td.getBoundingClientRect(), b = td.nextElementSibling.getBoundingClientRect(), bits = [...td.querySelectorAll('.whatif-part-kept, .whatif-part-runs')];
                return { n: bits.length, cell: [Math.round(c.left), Math.round(c.right), Math.round(b.left)], cut: bits.filter((x) => { const r = x.getBoundingClientRect(); return !r.width || r.left < c.left - 1 || r.right > c.right + 1 || r.bottom > c.bottom + 1 || x.scrollWidth > x.clientWidth + 1; }).map((x) => x.textContent), inner: td.firstElementChild.scrollWidth - td.firstElementChild.clientWidth }; })()`);
            check(`${lng}, ${w} px: the three counts in Details are whole, before the buttons`, d.n === 3 && !d.cut.length && d.inner <= 1 && d.cell[1] <= d.cell[2] + 1, JSON.stringify(d));
        }
        await width(1920);
    };
    const look = async (lng, when) => {
        for (const w of [1366, 1920]) {
            await width(w);
            const m = await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'), cut = [...document.querySelectorAll('.whatif-part-label, table.whatif-loadouts td, table.whatif-loadouts th')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.innerText.slice(0, 40));
                return { over: body.scrollWidth - body.clientWidth, cut, lines: Math.max(...[...document.querySelectorAll('tr[data-kind^="loadout-"] .whatif-part-label b')].map((b) => b.getClientRects().length)) }; })()`);
            check(`${lng}, ${when}, ${w} px: no sideways scroll, no name cut${w > 1700 ? ', each stage on one line' : ''}`, m.over <= 0 && !m.cut.length && (w < 1700 || m.lines <= 1), JSON.stringify(m));
        }
        await width(1920);
    };
    for (const lng of ['en', 'pt', 'zh']) {
        await language(lng); await sleep(300);
        const tl = texts[lng].loadout, progress = await text('#whatIfProgress'), table = await text('table.whatif-loadouts');
        check(`${lng}: the progress rows by player, and how many went on`, ['sets', 'orders', 'final'].every((k) => progress.includes(tl.part[k].replace('{{player}}', 'Player 1'))) && progress.includes(tl.goOn.replace('{{n}}', '10').replace('{{of}}', String(SETS))), progress.slice(0, 500));
        check(`${lng}: the results of the player already checked`, table.includes(tl.betterToday) && table.includes(tl.nothingNew) && table.includes(tl.inPlan), table.slice(0, 400));
        await look(lng, 'running');
        await details(lng);
        await shot(`loadout-running-${lng}`);
    }
    over = true;
    await language('en');
    check('the search ends: both players\' tables, the loadouts among the chosen changes', await until(`document.querySelectorAll('table.whatif-loadouts').length === 2 && document.querySelectorAll('[data-whatif-apply^="steps:"]').length === 2`));
    for (const lng of ['en', 'pt', 'zh']) { await language(lng); await sleep(300); await look(lng, 'done'); await shot(`loadout-done-${lng}`); }
    page.close();
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
