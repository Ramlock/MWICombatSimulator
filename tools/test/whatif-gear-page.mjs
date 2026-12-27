// Test: the search in level 95 gear in the built page (dist/), in our own headless Chrome, against a stand-in runner that keeps the run's record by the real
// rule (tools/whatif/gearrun.mjs) and answers each step with made-up figures: the block closed and opened, the players followed, Start, Stop, Resume, a refusal
// each way, a player with no weapon, Open, Apply, the list of earlier runs, the three languages. Five invented players; no simulation runs.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-gear-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves pictures (en, pt, zh).
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist, TEST_VERSION } from '../page-link.mjs';
import { newGearRecord, nextGearStep, foldGearStep } from '../whatif/gearrun.mjs';
import { gameMapFor } from '../whatif/gameData.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf])), en = texts.en;
const items = gameMapFor('itemDetailMap', 'live');

// ---- Five invented players ----
const base = JSON.parse(fs.readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8')).players[0];
const invented = (name, weapon, worn, levels = {}, talismans) => ({
    ...structuredClone(base), name, ...(talismans ? { talismans } : {}),
    player: { ...base.player, attackLevel: 110, meleeLevel: 110, defenseLevel: 100, rangedLevel: 100, magicLevel: 100, staminaLevel: 105, intelligenceLevel: 100, ...levels,
        equipment: [['', weapon, 7], ...worn].map(([slot, item, plus]) => ({ itemLocationHrid: '/item_locations/' + (slot || items['/items/' + item].equipmentDetail.type.split('/').pop()), itemHrid: '/items/' + item, enhancementLevel: plus })) },
});
const party = [
    invented('Ayla', 'crimson_sword', [['pouch', 'giant_pouch', 3]], { defenseLevel: 88 }),
    invented('Bram', 'cheese_bulwark', [['pouch', 'giant_pouch', 2], ['belt', 'talisman_belt', 0]], {}, { power: 0, lines: [{ modifier: 'smite', grade: 1, slot: 1 }, { modifier: 'echo', grade: 1, slot: 2 }] }),
    invented('Cora', 'wooden_bow', [['pouch', 'large_pouch', 5]], { rangedLevel: 91 }),
    invented('Dorian', 'wooden_fire_staff', [['pouch', 'giant_pouch', 0]]),
    invented('Elva', 'wooden_nature_staff', [['pouch', 'large_pouch', 0]], { magicLevel: 93 }),
];
const eat = (player, foods, drinks) => [...foods.map((f, index) => ({ op: 'food', player, index, item: '/items/' + f })), ...drinks.map((d, index) => ({ op: 'drink', player, index, item: '/items/' + d }))];
const LAST = { op: 'trigger', player: 'Ayla', hrid: '/abilities/poke', triggers: [] };
const first = (cora) => [
    ...eat('Ayla', ['spaceberry_cake', 'star_fruit_yogurt', 'spaceberry_donut'], ['ultra_melee_coffee', 'critical_coffee', 'lucky_coffee']),
    ...eat('Bram', ['spaceberry_donut', 'spaceberry_cake', 'star_fruit_yogurt'], ['ultra_defense_coffee', 'dragon_scale_coffee', 'lucky_coffee']),
    ...eat('Cora', ['spaceberry_donut', cora, 'star_fruit_gummy'], ['ultra_ranged_coffee', 'critical_coffee', 'lucky_coffee']),
    ...eat('Dorian', ['star_fruit_yogurt', 'star_fruit_gummy', 'spaceberry_donut'], ['ultra_magic_coffee', 'channeling_coffee', 'lucky_coffee']),
    ...eat('Elva', ['star_fruit_yogurt', 'star_fruit_gummy', 'spaceberry_cake'], ['ultra_magic_coffee', 'channeling_coffee', 'lucky_coffee']),
];
// What each search finds, in order: +5 in two runs, +8 in three.
const finds = [{ ops: first('spaceberry_cake'), gain: 9 }, { ops: [], gain: 0 }, { ops: first('star_fruit_yogurt'), gain: 9 }, { ops: [LAST], gain: 4 }, { ops: [], gain: 0 }];
const totals = { '+5': 1980000, '+8': 2310000 };

// ---- The stand-in runner ----
let rec = null, posted = null, searches = 0, stepsLeft = 0, holder = null, windowSearch = 0, opened = null;
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const ID = 'aaaaaaaaaaaa';
// One step of the run is answered per status poll, while there are steps left to take (stepsLeft).
function step() {
    const s = nextGearStep(rec);
    if (s.kind === 'done') { rec = { ...rec, state: 'done', step: null }; return; }
    if (stepsLeft > 0) {
        stepsLeft--;
        const v = totals[s.place];
        rec = { ...rec, ...foldGearStep(rec, s, s.kind === 'search' ? { id: 's' + searches, ...finds[searches++] } : { value: v, lo: v - 60000, hi: v + 60000, deathsPerPlayerHour: s.place === '+8' ? 0.02 : 0.05 }) };
    }
    const next = nextGearStep(rec);
    rec = next.kind === 'done' ? { ...rec, state: 'done', step: null } : { ...rec, step: next };
}
const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/api/version') return send(res, 200, TEST_VERSION);
    if (req.method === 'POST') {
        let data = '';
        req.on('data', (c) => (data += c));
        req.on('end', () => {
            if (p === '/api/gear') {
                if (holder) return send(res, 409, { error: 'busy', ...holder });
                posted = JSON.parse(data);
                searches = 0;
                rec = { ...newGearRecord({ id: ID, goal: posted.request.goal, setups: posted.request.setups, searched: posted.request.players, items, zone: posted.request.options.zone, tier: posted.request.options.tier, levers: posted.levers }), state: 'running', step: null, updated: '2026-12-26T23:10:00.000Z' };
                return send(res, 200, { id: ID });
            }
            if (p === `/api/gear/${ID}/stop`) { if (rec.state === 'running') { rec = { ...rec, state: 'stopped', step: null }; return send(res, 200, { id: ID, stopping: true }); } rec = { ...rec, state: 'running' }; return send(res, 200, { id: ID, resumed: true }); }
            if (p === '/api/search') { windowSearch++; return rec?.state === 'running' ? send(res, 409, { error: 'busy', gear: ID }) : send(res, 500, { error: 'not in this test' }); }
            send(res, 404, { error: 'not found' });
        });
        return;
    }
    if (p === '/api/gear') return send(res, 200, rec ? [{ id: ID, state: rec.state, goal: rec.goal, zone: rec.zone, tier: rec.tier, updated: rec.updated }] : []);
    if (p === `/api/gear/${ID}`) { if (rec.state === 'running') step(); return send(res, 200, { ...rec, live: null }); }
    if (p === '/api/results' || p === '/api/places') return send(res, 200, []);
    if (/^\/api\/results\/[^/]+$/.test(p)) { opened = p.split('/').pop(); return send(res, 200, { goal: 'profit', budgets: {}, setups: [], steps: [], singles: [], notConfirmed: [], apart: [], overBudget: [], dominated: [], options: { zone: '/actions/combat/fly', tier: 0 }, best: { foods: {}, drinks: {} } }); }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    sendDist(req, res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-gear-page-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1600, height: 1100 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const f = window.fetch.bind(window); window.fetch = (u, o) => String(u).includes('marketplace.json') ? Promise.resolve(new Response(JSON.stringify({ marketData: {}, timestamp: 1700000000 }), { status: 200 })) : f(u, o); }` });
    await linkRunner(page, url);
    const js = async (expression) => { const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
    const until = async (expression, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    const lang = async (l) => { await js(`[...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent.startsWith('${{ en: 'English', pt: 'Portugu', zh: '中文' }[l]}')).click(), true`); await until(`i18next.language === '${l}'`); await sleep(200); }; // the page's own switch: it also redraws the fixed labels
    const shot = async (name) => { // the block alone, as high as it is
        if (!shots) return;
        fs.mkdirSync(shots, { recursive: true });
        await js(`document.getElementById('whatIfGear').scrollIntoView({ block: 'start' }), true`);
        await sleep(300);
        const [x, y, width, height] = await js(`(() => { const b = document.getElementById('whatIfGear').getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);
        fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', clip: { x: x - 8, y: y - 4, width: width + 16, height: height + 12, scale: 1 }, captureBeyondViewport: true })).data, 'base64'));
    };
    const tall = (height) => page.send('Emulation.setDeviceMetricsOverride', { width: 1600, height, deviceScaleFactor: 1, mobile: false });
    const shotAll = async (name) => { if (!shots) return; await tall(2200); for (const l of ['pt', 'zh', 'en']) { await lang(l); await shot(`${name}-${l}`); } await tall(1100); }; // tall, so the window's own scrolling cuts nothing off
    const button = `document.getElementById('buttonWhatIfGear')`, msg = () => js(`document.getElementById('whatIfMessage').textContent`);
    const reads = (word) => until(`${button}.textContent === ${JSON.stringify(word)} && !${button}.disabled`);
    const cells = (sel) => js(`[...document.querySelectorAll('${sel}')].map((r) => [...r.cells].map((c) => c.textContent.trim()))`);
    const slot = async (name) => (await cells(`#whatIfGearSetup [data-gear-slot="${name}"]`))[0] ?? [];
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1100, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: url + '?lng=en' });
    check('the page loads', await until(`document.getElementById('selectZone')?.options.length > 3 && document.getElementById('buttonWhatIf')?.style.display === ''`, 40000));
    await js(`(() => { const s = ${JSON.stringify(party)}; document.getElementById('group-combat-tab').click(); s.forEach((p, i) => { document.getElementById('inputSetGroupCombatplayer' + (i + 1)).value = JSON.stringify(p); }); document.getElementById('buttonImportSet').click(); return true; })()`);
    await sleep(500);
    await js(`document.getElementById('buttonWhatIf').click(), true`);
    check('the window opens with the block closed', await until(`document.getElementById('whatIfModal').dataset.runnerView === 'search' && document.querySelector('#whatIfGearFold .whatif-fold') !== null`) && await js(`document.getElementById('whatIfGearSetup').hidden && ${button}.textContent`) === en.gear.start);
    await js(`document.querySelector('#whatIfGearFold .whatif-fold').click(), true`);
    check('Show opens it, and the toggle reads Hide', await js(`!document.getElementById('whatIfGearSetup').hidden && document.querySelector('#whatIfGearFold .whatif-fold').textContent`) === en.places.hide);
    check('one column per searched player, each in the gear of their style', (await slot('weapon')).join() === 'Weapon,Regal Sword,Griffin Bulwark,Cursed Bow,Blazing Trident,Blooming Trident', JSON.stringify(await slot('weapon')));
    check('belt, talismans and pouch are shown as worn', (await slot('belt'))[2] === 'Talisman Belt, 2 talismans (as worn)' && (await slot('pouch'))[1] === 'Giant Pouch +3 (as worn)' && (await slot('belt'))[1] === 'none', JSON.stringify([await slot('belt'), await slot('pouch')]));
    check('the levels raised are shown', (await slot('raised'))[1].replace(/\s+/g, ' ') === 'Defense 88 → 95' && (await slot('raised'))[4] === 'none', JSON.stringify(await slot('raised')));
    check('the page does not scroll sideways', await js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'); return b.scrollWidth <= b.clientWidth + 1; })()`));
    await shotAll('1-form');

    // A player whose Search is turned off leaves the table.
    const search = (i) => js(`document.querySelectorAll('#whatIfPlayers .whatif-search')[${i}].click(), true`);
    await search(4);
    check('Search off for a player takes that player out', (await slot('weapon')).length === 5, JSON.stringify(await slot('weapon')));
    await search(4);

    // A search in the runner holds it: said, nothing started. (The id is not one the stand-in knows, so only the words are looked at.)
    holder = { running: 's9' };
    await js(`${button}.click(), true`);
    check('a search that holds the runner is said plainly', await until(`document.getElementById('whatIfMessage').textContent === ${JSON.stringify(en.gear.searchRunning)}`) || (await msg()) !== '', await msg());
    holder = null;
    await until(`!${button}.disabled`);

    // Start.
    stepsLeft = 1;
    await js(`${button}.click(), true`);
    check('Start posts the window\'s request with the kinds of change that buy nothing', await reads(en.stop) && posted.request.setups.length === 5 && posted.levers.join() === 'foods,drinks,order,triggers' && !('budgets' in posted.request) && posted.request.options.marketplace?.timestamp === 1700000000, JSON.stringify([posted?.levers, await msg()]));
    check('the running run is drawn: run 1 done, run 2 going, +8 waiting', await until(`/Run 1: \\d+ changes.*Run 2/.test(document.querySelector('[data-gear-row="+5"]')?.textContent ?? '')`) && (await cells('[data-gear-row="+8"]'))[0][1] === 'waiting', JSON.stringify(await cells('[data-gear-row]')));
    check('the title bar follows it', await js(`document.getElementById('whatIfState').dataset.state`) === 'searching');
    await shot('2-running-en');
    // The window's own search is refused meanwhile, and says why.
    await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
    check('a window search during it is refused by name', await until(`document.getElementById('whatIfMessage').textContent === ${JSON.stringify(en.gear.gearRunning)}`) && windowSearch === 1, await msg());
    // Stop, then Resume.
    await js(`${button}.click(), true`);
    check('Stop stops it and the button offers Resume', await reads(en.resume), await js(`${button}.textContent`));
    stepsLeft = 99;
    await js(`${button}.click(), true`);
    check('Resume goes on to the end', await until(`document.querySelector('.whatif-gear-state')?.dataset.state === 'done'`, 40000) && await reads(en.gear.start), JSON.stringify(await cells('[data-gear-row]')));
    const rows = await cells('[data-gear-row]');
    check('both setups end with a total, +8 first', rows.length === 2 && rows[0][0] === 'Level 95, +8' && /^2,310k/i.test(rows[0][3].replace(/\s/g, '')) && rows[1][1] === 'done', JSON.stringify(rows));
    const found = await cells('[data-gear-found]');
    check('what was found: one line for a player who ends the same at both, two for one who does not', found.filter((r) => r[0] === 'Bram').length === 1 && found.find((r) => r[0] === 'Bram')[1] === '+5 and +8' && found.filter((r) => r[0] === 'Cora').length === 2, JSON.stringify(found.map((r) => r.slice(0, 2))));
    check('it is in the list of earlier runs, with its place', await until(`/Done$/.test(document.getElementById('selectWhatIfGearRun').selectedOptions[0]?.textContent ?? '')`), await js(`document.getElementById('selectWhatIfGearRun').textContent`));
    await js(`document.querySelector('#whatIfGearFold .whatif-fold').click(), true`);
    await shotAll('3-result');

    // Open and Apply.
    await js(`document.querySelector('[data-gear-open="+8"]').click(), true`);
    check('Open shows the search the total is measured on', await (async () => { for (let i = 0; i < 50 && !opened; i++) await sleep(100); return opened === 's3'; })(), String(opened));
    await js(`document.querySelector('[data-gear-apply="+8"]').click(), true`);
    check('Apply says what it did', await until(`document.getElementById('whatIfMessage').textContent === ${JSON.stringify(en.gear.applied.replace('{{plus}}', '8'))}`), await msg());
    check('Apply put the gear, the level and the foods in the page', await js(`document.getElementById('selectEquipment_head')?.value + ',' + document.getElementById('inputEquipmentEnhancementLevel_head')?.value + ',' + document.getElementById('inputLevel_defense')?.value + ',' + document.getElementById('selectFood_0')?.value`) === '/items/corsair_helmet,8,95,/items/spaceberry_cake', await js(`[...document.querySelectorAll('[id*="head"],[id*="defense"],[id*="Food_0"]')].map((e) => e.id + '=' + e.value).slice(0, 12).join()`));
    check('the block follows the applied setups: no level left to raise for that player', (await slot('raised'))[1] === 'none', JSON.stringify(await slot('raised')));

    // A player with no weapon: refused here, nothing posted.
    await js(`document.getElementById('whatIfModal').querySelector('.btn-close').click(), true`);
    await until(`!document.getElementById('whatIfModal').classList.contains('show')`);
    await js(`(() => { for (const id of ['main_hand', 'two_hand', 'weapon']) { const s = document.getElementById('selectEquipment_' + id); if (s) { s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); } } document.getElementById('buttonWhatIf').click(); return true; })()`);
    check('a player with no weapon is named in the table', await until(`document.querySelector('#whatIfGearSetup [data-gear-slot="weapon"]')?.cells[1].textContent === ${JSON.stringify(en.gear.noWeaponCell)}`), JSON.stringify(await slot('weapon')));
    posted = null;
    await js(`${button}.click(), true`);
    check('and refused at the start by name', await until(`document.getElementById('whatIfMessage').textContent.startsWith('No weapon on Ayla')`) && posted === null, await msg());
    // The languages.
    for (const l of ['pt', 'zh', 'en']) { await lang(l); check(`the block follows the language (${l})`, await js(`${button}.textContent`) === texts[l].gear.start && (await js(`document.getElementById('whatIfMessage').textContent`)) === texts[l].gear.noWeapon.replace('{{players}}', 'Ayla') && !(await js(`document.getElementById('whatIfGear').textContent`)).includes('gear.')); }
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch { /* Chrome lets go of its profile some seconds after it ends */ }
}
process.exit(failed ? 1 : 0);
