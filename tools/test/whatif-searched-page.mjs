// Test: the What-if window's Simulate and Search toggles and the notice of a missing learned-ability list, in the built page (dist/), in our own headless Chrome against a
// fake runner. An invented party of five (one with both export lists, one with items only, three with no export).
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-searched-page.mjs [-- --shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves dark pictures in en, pt and zh, at 1600 and 1100 px.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist, TEST_VERSION } from '../page-link.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

let posts = [], state = 'running';
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
// What the runner's requestShown gives for the request (tools/test/whatif-searched.mjs tests that function): written by hand here.
const shown = { goal: 'profit', zone: '/actions/combat/fly', tier: 0, budgets: { Ayla: 0 }, players: ['Ayla'], levers: ['equip'], maxPayback: 0, simulatedOnly: ['Bram', 'Cora', 'Dorian', 'Elva'] };
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/version') return send(res, 200, TEST_VERSION);
    if (url.pathname === '/api/search' && req.method === 'POST') {
        let data = '';
        req.on('data', (c) => (data += c));
        req.on('end', () => { posts.push(JSON.parse(data)); send(res, 200, { id: 'search-1' }); });
        return;
    }
    if (url.pathname.startsWith('/api/search/')) return send(res, 200, { state, request: shown, progress: { stage: 'screen', candidatesLeft: 40, runsDone: 12, runsPlanned: 48, secondsPerRun: 2.5, etaSeconds: 90 } });
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    sendDist(req, res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const slot = (name, n) => ({ name, player: { attackLevel: 40 + n, staminaLevel: 40 } });
const party = { 1: slot('Ayla', 1), 2: slot('Bram', 2), 3: slot('Cora', 3), 4: slot('Dorian', 4), 5: slot('Elva', 5), selected: [1, 2, 3, 4, 5] };
const items = [{ itemHrid: '/items/cheese_sword', enhancementLevel: 1, count: 1 }], learned = [{ abilityHrid: '/abilities/poke', level: 4, experience: 12 }];
party[1].inventory = items; party[1].learnedAbilities = learned;   // both lists
const itemsOnly = { name: 'Bram', coin: 5, inventory: items };      // an export with items and no ability list

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-searched-'));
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
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (expression, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await wait(100); } return false; };
    const size = (width, height) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const lang = (l) => js(`(async () => { [...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent.trim() === '${{ en: 'English', pt: 'Português', zh: '中文' }[l]}').click(); while (i18next.language !== '${l}') await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 50)); return true; })()`);
    const shot = async (state) => {
        if (!shots) return;
        for (const w of [1600, 1100]) for (const l of ['en', 'pt', 'zh']) { await size(w, 900); await lang(l); await picture(`${state}-${l}-${w}.png`); }
        await size(1920, 1080);
        await lang('en');
    };
    const picture = async (name) => {
        await wait(400);
        const [x, y, width, height] = await js(`(() => { const b = document.querySelector('#whatIfModal .modal-content').getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);
        const s = await page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 }, captureBeyondViewport: true });
        fs.mkdirSync(shots, { recursive: true });
        fs.writeFileSync(path.join(shots, name), Buffer.from(s.data, 'base64'));
    };
    const ticks = () => js(`[...document.querySelectorAll('#whatIfPlayers .whatif-search')].map((c) => (c.disabled ? '-' : c.checked ? 'x' : 'o')).join('')`);
    const budgets = () => js(`[...document.querySelectorAll('#whatIfBudgets input[data-player]')].map((i) => i.dataset.player).join()`);
    const notice = () => js(`(() => { const b = document.getElementById('whatIfNoAbilities'); return b.hidden || !b.getBoundingClientRect().height ? null : b.querySelector('b').textContent; })()`);
    const message = () => js(`document.getElementById('whatIfMessage').textContent`);
    const click = (...ids) => js(`(() => { for (const id of ${JSON.stringify(ids)}) document.getElementById(id).click(); return true; })()`);
    const openWindow = async () => {
        await page.send('Page.navigate', { url: base });
        await until(`document.getElementById('buttonWhatIf')?.style.display === ''`);
        await js(`document.getElementById('buttonWhatIf').click(), true`);
        return until(`document.querySelectorAll('#whatIfPlayers .whatif-search').length === 5 && document.getElementById('whatIfModal').classList.contains('show') && document.getElementById('whatIfModal').dataset.runnerView === 'search'`); // what stands above Start is hidden until the window has its runner
    };

    await page.send('Page.navigate', { url: base });
    check('the What-if button shows when the runner answers', await until(`document.getElementById('buttonWhatIf')?.style.display === ''`));
    await js(`(() => { localStorage.setItem('whatIfExport:Bram', ${JSON.stringify(JSON.stringify(itemsOnly))}); document.getElementById('group-combat-tab').click(); document.getElementById('inputSetGroupCombatAll').value = ${JSON.stringify(JSON.stringify(party))}; document.getElementById('buttonImportSet').click(); return true; })()`);
    check('the party of five is imported', await until(`(localStorage.getItem('importedGroup') || '').includes('Elva')`));

    // The default: everyone searched, as before the ticks.
    check('the window opens', await openWindow());
    check('every player starts searched, with a budget each', (await ticks()) === 'xxxxx' && (await budgets()) === 'Ayla,Bram,Cora,Dorian,Elva', await ticks());
    check('each player has one line: the name, then Simulate, then Search', await js("(() => { const rows = [...document.querySelectorAll('#whatIfPlayers .whatif-player')].map((r) => [...r.children].map((e) => e.getBoundingClientRect())); const mid = (b) => (b.top + b.bottom) / 2; return rows.length === 5 && rows.every(([n, a, b], i) => Math.abs(mid(n) - mid(a)) < 2 && Math.abs(mid(a) - mid(b)) < 2 && n.right <= a.left && a.right <= b.left && Math.abs(a.left - rows[0][1].left) < 1 && Math.abs(b.left - rows[0][2].left) < 1 && (!i || a.top >= rows[i - 1][1].bottom)) && [...document.querySelectorAll('#whatIfPlayers .whatif-player-name')].every((e) => e.scrollWidth <= e.clientWidth); })()"));
    check('the two toggles are switches', await js(`[...document.querySelectorAll('#whatIfPlayers input')].length === 10 && [...document.querySelectorAll('#whatIfPlayers input')].every((i) => i.getAttribute('role') === 'switch' && i.parentElement.classList.contains('form-switch'))`));
    check('each toggle says whose it is (aria-label)', await js(`document.getElementById('whatIfPlayer_2').getAttribute('aria-label') === 'Simulate Bram' && document.getElementById('whatIfSearch_2').getAttribute('aria-label') === 'Search changes for Bram'`));
    check('the notice names everyone with no learned-ability list: no export (Cora, Dorian, Elva), and an export with items only (Bram)', (await notice()) === 'Bram, Cora, Dorian, Elva', await notice());
    check('the notice is right above the Start row, in a warning colour', await js(`(() => { const n = document.getElementById('whatIfNoAbilities'), s = document.getElementById('whatIfStartRow'); let next = n.nextElementSibling; while (next?.hidden) next = next.nextElementSibling; return next === s && n.getBoundingClientRect().bottom <= s.getBoundingClientRect().top + 0.5 && getComputedStyle(n).color === 'rgb(240, 192, 96)'; })()`));
    check('the mark of an export with items only says so', (await js(`document.querySelector('#whatIfBudgets [data-export-status="Bram"]').textContent`)) === 'items: Tracker import; abilities: none');
    for (const l of ['en', 'pt', 'zh']) {
        await lang(l);
        const text = JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf;
        check(`${l}: the toggles and the notice are in the language`, await js(`document.querySelector('label[for="whatIfPlayer_1"]').textContent === ${JSON.stringify(text.simulateTick)} && document.querySelector('label[for="whatIfSearch_1"]').textContent === ${JSON.stringify(text.searchTick)} && document.getElementById('whatIfNoAbilities').textContent === ${JSON.stringify(text.loadout.noList.replace('{{players}}', 'Bram, Cora, Dorian, Elva'))}`));
        for (const [w, h] of [[1920, 1080], [1500, 900], [1100, 900]]) {
            await size(w, h); await wait(150);
            const m = JSON.parse(await js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'), s = document.getElementById('buttonWhatIfSearch').getBoundingClientRect(); return JSON.stringify({ cut: [...document.querySelectorAll('#whatIfPlayers label, #whatIfPlayers .whatif-player-name')].filter((x) => x.scrollWidth > x.clientWidth).length, sideways: b.scrollWidth - b.clientWidth, ours: [...b.querySelectorAll('#whatIfPlayers *, #whatIfNoAbilities')].filter((x) => x.getBoundingClientRect().right > b.getBoundingClientRect().right + 0.5).length, past: [...b.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > b.getBoundingClientRect().right + 0.5 && !(x.parentElement.getBoundingClientRect().right > b.getBoundingClientRect().right + 0.5)).slice(0, 4).map((x) => x.parentElement.closest('[id]').id + ' > ' + x.tagName + '.' + x.className + ' "' + x.textContent.trim() + '" ' + Math.round(x.getBoundingClientRect().width) + 'px'), startBottom: Math.round(s.bottom), screen: innerHeight }); })()`));
            // Only the parts this change adds are held to the width: in pt at 1100 px the What to search grid (#whatIfLevers) is already wider than the window.
            check(`${l} at ${w}x${h}: no name or label is cut, neither the players nor the notice stick out sideways, and Start is inside the screen`, !m.cut && !m.ours && m.startBottom <= m.screen, JSON.stringify(m));
        }
        await size(1920, 1080);
    }
    await shot('all-on');

    // One player not simulated.
    await click('whatIfPlayer_2');
    check('Simulate off: Search is off and disabled, and the player has no budget', (await ticks()) === 'x-xxx' && (await budgets()) === 'Ayla,Cora,Dorian,Elva', await ticks());
    await shot('one-not-simulated');
    await click('whatIfPlayer_2');
    check('Simulate on again: Search is on as it was', (await ticks()) === 'xxxxx', await ticks());
    await lang('en');

    // One player searched: the case of a user who can only change their own loadout.
    await js(`(() => { document.getElementById('whatIfSearch_2').focus(); return true; })()`);
    await click('whatIfSearch_2');
    check('the box just clicked keeps the focus', await js(`document.activeElement.id === 'whatIfSearch_2'`));
    check('a player not searched leaves the budgets and the notice, and stays in the party', (await budgets()) === 'Ayla,Cora,Dorian,Elva' && (await notice()) === 'Cora, Dorian, Elva' && await js(`document.getElementById('whatIfPlayer_2').checked`));
    await click('whatIfSearch_3', 'whatIfSearch_4', 'whatIfSearch_5');
    check('one player searched: their budget alone, and no notice, since they have the list', (await ticks()) === 'xoooo' && (await budgets()) === 'Ayla' && (await notice()) === null, await ticks());
    check('the names taken off are kept in the browser', (await js(`localStorage.getItem('whatIfNotSearched')`)) === '["Bram","Cora","Dorian","Elva"]');
    await shot('one-searched');

    // Nobody searched, and a player out of the party.
    await click('whatIfSearch_1');
    check('nobody searched: a message, and no budget', (await message()) === 'Turn on Search for at least one player.' && (await budgets()) === '', await message());
    await click('buttonWhatIfSearch');
    await wait(300);
    check('nobody searched: Start sends nothing', posts.length === 0 && (await message()) === 'Turn on Search for at least one player.');
    await click('whatIfSearch_1');
    check('searching someone again clears the message', (await message()) === '' && (await budgets()) === 'Ayla');
    await click('whatIfPlayer_2', 'whatIfPlayer_1');
    check('a player not simulated has Search off and disabled', (await ticks()) === '--ooo', await ticks());
    await click('whatIfPlayer_2', 'whatIfPlayer_1');
    check('back in the party, each has the choice they had', (await ticks()) === 'xoooo', await ticks());

    // The Ability loadout box and the notice.
    await click('whatIfSearch_3');
    check('a searched player with no list brings the notice back', (await notice()) === 'Cora');
    await click('whatIfLever_loadout');
    check('Ability loadout unticked by the user: no notice', (await notice()) === null);
    await click('whatIfLever_loadout', 'whatIfSearch_1', 'whatIfSearch_3', 'whatIfSearch_2');
    check('only Bram searched (items, no ability list): Items you own is on, Abilities is off, and the notice still names him', await js(`(() => { const o = document.getElementById('whatIfLever_owned'), a = document.getElementById('whatIfLever_abilities'); return !o.disabled && a.disabled && !a.checked; })()`) && (await notice()) === 'Bram', await notice());
    await click('whatIfSearch_1', 'whatIfSearch_2');

    // A reload keeps the choice by name; the request and the running search.
    check('after a reload the window opens', await openWindow());
    check('after a reload each character has the choice they had', (await ticks()) === 'xoooo' && (await budgets()) === 'Ayla', await ticks());
    await js(`(() => { const f = window.fetch; window.fetch = (u, o) => String(u).includes('marketplace.json') ? Promise.resolve(new Response(JSON.stringify({ marketData: { '/items/apple': { 0: { a: 10, b: 9 } } }, timestamp: 1700000000 }), { status: 200 })) : f(u, o); return true; })()`);
    await click('buttonWhatIfSearch');
    { const t0 = Date.now(); while (!posts.length && Date.now() - t0 < 15000) await wait(100); }
    const body = posts[0] ?? {};
    check('the request sends the whole party, and searches the one ticked', body.setups?.map((s) => s.name).join() === 'Ayla,Bram,Cora,Dorian,Elva' && body.players?.join() === 'Ayla' && Object.keys(body.budgets ?? {}).join() === 'Ayla' && Object.keys(body.export ?? {}).join() === 'Ayla', JSON.stringify([body.players, body.budgets, Object.keys(body.export ?? {})]));
    const chips = `[...document.querySelectorAll('#whatIfSummaryChips .whatif-chip')].map((c) => c.textContent)`;
    check('the running search\'s bar names those who are simulated only', await until(`${chips}.filter((x) => / simulated only$/.test(x)).join() === 'Bram simulated only,Cora simulated only,Dorian simulated only,Elva simulated only' && ${chips}.includes('Ayla no limit')`), JSON.stringify(await js(chips)));
    await shot('running');
    await click('buttonWhatIfEditSetup');
    await shot('running-setup-open');
    await click('whatIfSearch_3');
    check('while a search runs the notice is not shown', await js(`document.getElementById('buttonWhatIfSearch').textContent === 'Stop'`) && (await notice()) === null);
    state = 'stopped';
    check('once it stopped, the notice for the next one shows', await until(`!document.getElementById('whatIfNoAbilities').hidden`) && (await notice()) === 'Cora');

    // A tab with no character name is not remembered past a reload.
    await js(`(() => { localStorage.removeItem('importedGroup'); localStorage.removeItem('whatIfNotSearched'); return true; })()`);
    await openWindow();
    await click('whatIfSearch_1');
    check('a tab with no name: its untick holds in the page', (await ticks())[0] === 'o' && (await js(`localStorage.getItem('whatIfNotSearched')`)) === '[]');
    await openWindow();
    check('a tab with no name: searched again after a reload', (await ticks())[0] === 'x', await ticks());
} catch (e) {
    check('the page test ran to its end', false, e.stack);
} finally {
    await chrome.close?.();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome still holds a file */ }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
