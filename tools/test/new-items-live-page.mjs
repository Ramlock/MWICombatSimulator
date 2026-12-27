// Test: a tab that is not on screen holds items the page's game data lacks (invented ones: what the next test patch's items are to a page on
// Live server). The built page (dist/), in our own headless Chrome against a fake runner: the what-if search gets that tab with those slots
// empty, as it gets the tab on screen; the search's
// setup loader (tools/calibration/setupDto.mjs) takes every setup sent; the kept slot still holds the items. Invented setups.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/new-items-live-page.mjs   Exit code 0 on pass, 1 on fail.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const at = (p) => pathToFileURL(path.join(root, p)).href;
await import(at('src/combatsimulator/dataSet.js'));   // first: Live server's maps, the default set, are swapped in
const { buildDto } = await import(at('tools/calibration/setupDto.mjs'));
const { default: items } = await import(at('src/combatsimulator/data/itemDetailMap.json'));
const { default: abilities } = await import(at('src/combatsimulator/data/abilityDetailMap.json'));
const dist = path.join(root, 'dist');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const COMBAT = '/action_types/combat';
const loc = (type, hrid) => ({ itemLocationHrid: '/item_locations/' + type, itemHrid: hrid, enhancementLevel: 3 });
const SWORD = '/items/cheese_sword', BOOTS = '/items/cotton_boots';
const NEW = ['/items/invented_shield', '/items/invented_gloves', '/items/invented_belt', '/items/invented_coffee', '/abilities/invented_shower'];
const slot = (name, gear = [], drinks = [], abil = []) => ({
    name, player: { staminaLevel: 80, intelligenceLevel: 80, attackLevel: 80, meleeLevel: 80, defenseLevel: 80, rangedLevel: 80, magicLevel: 80, equipment: [loc('main_hand', SWORD), ...gear] },
    food: { [COMBAT]: [{ itemHrid: '/items/donut' }] }, drinks: { [COMBAT]: drinks.map((itemHrid) => ({ itemHrid })) },
    abilities: abil.map((abilityHrid) => ({ abilityHrid, level: 20 })), triggerMap: {}, houseRooms: {},
});
const group = {
    1: slot('Aaa'),
    2: slot('Bbb', [loc('off_hand', NEW[0]), loc('hands', NEW[1]), loc('belt', NEW[2]), loc('feet', BOOTS)], [NEW[3], '/items/wisdom_coffee'],
        ['/abilities/mystic_aura', NEW[4], '/abilities/poke', '/abilities/arcane_reflection', '/abilities/cleave']),
    selected: [1, 2],
};
check('the game data lacks the invented items and ability of this test, and has its others', NEW.every((h) => !items[h] && !abilities[h]) && !!items[BOOTS] && !!items['/items/wisdom_coffee']);

let received = null;
const send = (res, body) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.map': 'application/json' };
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/version') return send(res, { runner: 'test-runner', engine: 'test-engine' });
    if (url.pathname === '/api/search' && req.method === 'POST') { let data = ''; req.on('data', (c) => (data += c)); req.on('end', () => { received = JSON.parse(data); send(res, { id: 'search-1' }); }); return; }
    if (url.pathname === '/api/search/search-1') return send(res, { state: 'stopped', progress: {} });
    if (url.pathname === '/api/results' || url.pathname === '/api/places') return send(res, []);
    const file = path.join(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (url.pathname.startsWith('/api/') || !file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'new-items-live-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1920, height: 1080 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const wait = async (test, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await test()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
    const until = (expression, ms) => wait(() => js(expression), ms);
    await page.send('Page.navigate', { url: base });
    check('the page loads on Live server rules with the What-if button', await until(`typeof i18next !== 'undefined' && i18next.isInitialized && document.getElementById('buttonWhatIf')?.style.display === '' && document.getElementById('rulesSetSelect').value === 'live'`, 60000));
    // The market prices are answered here: no network for them.
    await js(`(() => { const f = window.fetch; window.fetch = (u, o) => (String(u).includes('marketplace.json') ? Promise.resolve(new Response(JSON.stringify({ timestamp: 1700000000, marketData: { '/items/donut': { 0: { a: 10, b: 9 } } } }), { status: 200 })) : f(u, o)); return true; })()`);
    await js(`(() => { document.getElementById('buttonImportExport').click(); document.getElementById('group-combat-tab').click(); document.getElementById('inputSetGroupCombatAll').value = ${JSON.stringify(JSON.stringify(group))}; document.getElementById('buttonImportSet').click(); return true; })()`);
    await until(`document.getElementById('inputLevel_attack').value === '80'`);
    await js(`document.getElementById('buttonWhatIf').click(), true`);
    await until(`document.querySelectorAll('#whatIfPlayers .whatif-simulate:checked').length === 2`);
    const search = async () => {
        received = null;
        await until(`!document.getElementById('buttonWhatIfSearch').disabled`);
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        await wait(() => received);
        return received;
    };
    // What a setup holds, empty slots left out.
    const holds = (s) => ({
        gear: s.player.equipment.map((e) => e.itemHrid).sort(), food: (s.food[COMBAT] ?? []).map((e) => e?.itemHrid).filter(Boolean),
        drinks: (s.drinks[COMBAT] ?? []).map((e) => e?.itemHrid).filter(Boolean), abilities: s.abilities.map((e) => e?.abilityHrid).filter(Boolean),
    });
    const loads = (s) => { try { buildDto(s, 1); return ''; } catch (e) { return e.message; } };

    const off = await search();
    const two = off?.setups?.find((s) => s.name === 'Bbb');
    check('the search is sent with both players', off?.setups?.length === 2 && !!two, JSON.stringify(off)?.slice(0, 200));
    const sent = two && holds(two);
    check('the tab off screen is sent without the gear the data lacks, its other gear kept', same(sent?.gear, [SWORD, BOOTS]), JSON.stringify(sent?.gear));
    check('its new drink and ability are empty slots, the others kept', same([sent?.drinks, sent?.abilities], [['/items/wisdom_coffee'], ['/abilities/mystic_aura', '/abilities/poke', '/abilities/retribution', '/abilities/cleave']]), JSON.stringify([sent?.drinks, sent?.abilities]));
    check("the search's setup loader takes every setup sent", !!off && off.setups.every((s) => loads(s) === ''), off?.setups.map(loads).join(' | '));
    const kept = await js(`localStorage.getItem('importedGroup') ?? ''`);
    check('the kept group still holds the new items and the new ability', NEW.every((h) => kept.includes(h)), NEW.filter((h) => !kept.includes(h)).join(' '));

    // The same tab on screen: the search gets the same setup.
    await js(`(document.querySelectorAll('#playerTab .nav-link')[1].click(), true)`);
    await until(`document.getElementById('selectEquipment_feet').value === '${BOOTS}'`);
    const onScreen = (await search())?.setups?.find((s) => s.name === 'Bbb');
    check('the tab on screen is sent with the same gear, food, drinks and abilities', !!onScreen && same(holds(onScreen), sent), JSON.stringify(onScreen && holds(onScreen)));
} finally {
    await chrome.close(); server.close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome still holds its profile: the temp folder stays */ }
}
console.log(failed ? `${failed} FAILED` : 'PASS');
process.exit(failed ? 1 : 0);
