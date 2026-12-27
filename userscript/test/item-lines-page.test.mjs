// Headless Chrome test for the item lines of userscript/mwics-exporter.user.js: the script as it ships, on a stand-in for the game page with the game's
// tooltip classes and a second script that writes its own line on the same tooltip. No network: every request is answered here. Made-up items and numbers.
// What the figures are worked out from: item-lines.test.cjs. Run: node userscript/test/item-lines-page.test.mjs [--shots <folder>]
// Skipped, with a line saying so, where there is no Chrome.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../../tools/chrome-launcher.mjs';

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'mwics-exporter.user.js'), 'utf8');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (process.platform === 'win32' && !fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')) { console.log('SKIPPED item-lines-page: no Chrome here'); process.exit(0); }

const staff = (name, magicDamage) => ({ name, equipmentDetail: { type: '/equipment_types/two_hand', combatStats: { combatStyleHrids: ['/combat_styles/magic'], damageType: '/damage_types/water', primaryTraining: '/skills/magic', attackInterval: 4e9, magicDamage }, combatEnhancementBonuses: { magicDamage: 0.02 } } });
const CLIENT = {
    enhancementLevelTotalBonusMultiplierTable: [0, 1, 2, 3, 4, 5], abilityDetailMap: {}, combatMonsterDetailMap: {},
    actionDetailMap: { '/actions/combat/reed_marsh': { hrid: '/actions/combat/reed_marsh', name: 'Reed Marsh', type: '/action_types/combat', combatZoneInfo: { isDungeon: false } } },
    itemDetailMap: { '/items/reed_staff': staff('Reed Staff', 1), '/items/river_staff': staff('River Staff', 1.2), '/items/twig': staff('Twig', 0.5), '/items/milk': { name: 'Milk' }, '/items/plain_ring': { name: 'Plain Ring', equipmentDetail: { type: '/equipment_types/ring', combatStats: { armor: 5 } } } },
};
const PAGE = '<!doctype html><html lang="en"><meta charset="utf-8"><title>stand-in</title><style>body{margin:0;height:100vh;background:#131419;color:#e7e7e7;font:14px/1.4 Roboto,"Segoe UI",sans-serif}.MuiTooltip-popper{position:absolute;z-index:1500;left:24px;top:24px}.MuiTooltip-tooltip{background:#2b2f3c;border:1px solid #98a7e9;border-radius:4px;padding:8px 10px;width:290px}.ItemTooltipText_name__2JAHA{font-weight:600}</style><div id="game">Game screen (stand-in)</div></html>';

// Runs in the page before the script: the manager's functions over one plain store, a clock that is moved by hand, a game socket, and the game's tooltip.
const HARNESS = `(() => {
  const T = window.T = { store: STORE, errors: [], off: 0 }, born = Date.now(), CLIENT = CLIENTDATA;
  Date.now = () => born + T.off;
  const err = console.error.bind(console); console.error = (...a) => { T.errors.push(a.map(String).join(' ')); err(...a); };
  const G = { GM_getValue: (k, d) => (k in T.store ? T.store[k] : d), GM_setValue: (k, v) => { T.store[k] = v; }, GM_registerMenuCommand() {}, GM_setClipboard() {}, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 403, responseText: '' })), unsafeWindow: window };
  T.boot = (src) => { const m = { exports: {} }; new Function('module', src)(m); T.model = m.exports; new Function(...Object.keys(G), src)(...Object.values(G)); };
  const socket = new EventTarget(); socket.url = 'wss://api.milkywayidle.com/ws'; socket.addEventListener('message', (e) => e.data);
  T.send = (m) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m) }));
  window.localStorageUtil = { getInitClientData: () => CLIENT };
  T.item = (loc, hrid, count = 1, level = 0) => ({ id: 1, itemLocationHrid: '/item_locations/' + loc, itemHrid: '/items/' + hrid, enhancementLevel: level, count, hash: '7::/item_locations/' + loc + '::/items/' + hrid + '::' + level });
  T.init = () => T.send({ type: 'init_character_data', character: { id: 7, name: 'Kestrel' }, characterItems: [T.item('two_hand', 'reed_staff'), T.item('inventory', 'river_staff')], characterActions: [{ id: 3, actionHrid: '/actions/combat/reed_marsh', difficultyTier: 1, isDone: false }], characterSkills: [] });
  // 20 s of auto attacks that deal 100 500 damage: 5 025 a second
  const unit = (o) => ({ attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, currentManapoints: 10, maxManapoints: 10, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
  let id = 0;
  T.fight = (worn = 'reed_staff', deal = true) => {
    const m = T.model.createStatModel(CLIENT), L = Object.fromEntries(['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'].map((k) => [k, 90])), t = m.totals(L, [], m.gear({ items: [{ slot: 'two_hand', hrid: '/items/' + worn, level: 0 }], talismans: [] }));
    T.send({ type: 'new_battle', battleId: ++id, combatStartTime: 'run', players: [unit({ character: { id: 7, name: 'Kestrel' }, currentHitpoints: 1000, maxHitpoints: 1000, ...t })],
      monsters: [unit({ hrid: '/monsters/reed_crab', currentHitpoints: 1e9, maxHitpoints: 1e9, combatDetails: { magicEvasionRating: 100, smashEvasionRating: 100, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0, combatStats: {} } })] });
    if (deal) for (let i = 1; i <= 10; i++) { T.off += 2000; T.send({ type: 'battle_updated', battleId: id, pMap: { 0: { atkCounter: i, isAutoAtk: true } }, mMap: { 0: { cHP: 1e9 - 10050 * i, dmgCounter: i, critCounter: 0 } } }); }
  };
  // The game's tooltip: a popper at the end of the page; its component's props are on the element, unless fiber is false. T.other: another script's line, written once the tooltip is there.
  const fill = (text, hrid, level, fiber) => { const d = CLIENT.itemDetailMap['/items/' + hrid];
    text.innerHTML = '<div class="ItemTooltipText_name__2JAHA"><span>' + d.name + (level ? ' +' + level : '') + '</span></div><div>Amount: 1</div><div>Two Hand</div>';
    if (fiber !== false) text.__reactFiber$t = { memoizedProps: { children: 1 }, return: { memoizedProps: { itemHrid: '/items/' + hrid, enhancementLevel: level }, return: null } }; };
  const other = (text) => { const e = document.createElement('div'); e.className = 'other-script'; e.style.cssText = 'color:#8fd3a5;margin-top:4px'; e.textContent = 'Price: 1.2M / 1.1M'; text.appendChild(e); };
  T.hover = async (hrid, level = 0, fiber) => { T.leave(); const p = document.createElement('div'); p.className = 'MuiPopper-root MuiTooltip-popper css-1'; p.innerHTML = '<div class="MuiTooltip-tooltip"><div class="ItemTooltipText_itemTooltipText__zFq3A"></div></div>'; const text = p.querySelector('[class^=Item]'); fill(text, hrid, level, fiber); T.was = text.innerHTML; document.body.appendChild(p); await T.wait(5); other(text); await T.wait(5); return T.line(); };
  T.change = async (hrid, level = 0) => { const text = document.querySelector('[class*=itemTooltipText]'), mine = text.querySelector('.mwics-item-line'); fill(text, hrid, level); if (mine) text.appendChild(mine); await T.wait(5); return T.line(); }; // React changes the text and leaves the added line where it is
  T.leave = () => document.querySelectorAll('.MuiTooltip-popper').forEach((e) => e.remove());
  T.line = () => { const l = [...document.querySelectorAll('.mwics-item-line')]; return l.length === 1 ? { text: [...l[0].children].map((e) => e.textContent), color: l[0].querySelector('span').style.color, kids: [...l[0].parentNode.children].map((e) => e.className) } : l.length; };
  T.settled = async () => { for (let i = 0; i < 400 && document.querySelector('.mwics-item-line[data-waits]'); i++) await T.wait(25); return T.line(); };
  T.panel = () => !!document.getElementById('mwics-damage-panel');
  T.wait = (ms) => new Promise((r) => window.setTimeout(r, ms));
})()`;

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'item-lines-'));
const chrome = await launchChrome({ userDataDir: path.join(userDataDir, 'p'), extraArgs: ['--host-resolver-rules=MAP * 127.0.0.1:9'] });
let code = 0, n = 0;
try {
    const page = await chrome.newPage();
    page.on('Fetch.requestPaused', (p) => page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from(PAGE).toString('base64') }).catch(() => {}));
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }); await page.send('Runtime.enable'); await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 420, deviceScaleFactor: 2, mobile: false });
    const run = async (expression) => { const r = await page.send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true }, 60000); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    let loads = 0;
    const open = async (store = {}, lang = 'en', init = 'T.init();') => {
        await page.send('Page.navigate', { url: 'https://www.milkywayidle.com/game?' + ++loads });
        for (let i = 0; ; i++) { if (await run(`return document.readyState === 'complete' && location.search === '?${loads}'`)) break; if (i > 100) throw new Error('the stand-in page did not load'); await new Promise((r) => setTimeout(r, 50)); }
        await run(`localStorage.clear(); localStorage.setItem('i18nextLng', '${lang}'); ${HARNESS.replace('STORE', () => JSON.stringify(store)).replace('CLIENTDATA', () => JSON.stringify(CLIENT))}; T.boot(${JSON.stringify(SRC)}); ${init}`);
    };
    const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const s = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); };
    const test = async (name, fn) => { await fn(); n++; console.log('ok - ' + name); };
    const GOOD = '+10.0\u202f% (+500/s)', GREEN = 'rgb(95, 211, 141)'; // a hit of 1 to 220 for one of 1 to 200: 110.5 / 100.5, of 5 025 a second
    let store = null;

    await test("nothing before any fight; then one line in place of the worn item, beside another script's line, the game's own text as it was", async () => {
        await open(); assert.equal(await run(`return T.hover('river_staff')`), 0);
        const r = await run(`T.fight(); const line = await T.hover('river_staff'), text = document.querySelector('[class*=itemTooltipText]').cloneNode(true); text.querySelectorAll('.mwics-item-line,.other-script').forEach((e) => e.remove()); return { line, same: text.innerHTML === T.was, errors: T.errors }`);
        assert.deepEqual(r.errors, []); assert.equal(r.same, true); assert.deepEqual(r.line.text, ['In place of Reed Staff: ' + GOOD, 'vs Reed Marsh T1, this fight']); assert.equal(r.line.color, GREEN);
        assert.deepEqual(r.line.kids.slice(-2), ['other-script', 'mwics-item-line'], 'the last one, also after a line written later');
        await shot('item-line-better.png');
    });
    await test('a worse item in red, an enhanced one with its enhancement; an empty slot; no line on what is no combat gear', async () => {
        const r = await run(`return { worse: await T.hover('twig'), up: await T.hover('reed_staff', 5), ring: await T.hover('plain_ring'), milk: await T.hover('milk') }`);
        assert.deepEqual([r.worse.text[0], r.worse.color], ['In place of Reed Staff: -24.9\u202f% (-1\u202f250/s)', 'rgb(239, 127, 127)']); // 75.5 / 100.5
        assert.equal(r.up.text[0], 'In place of Reed Staff: +5.0\u202f% (+250/s)'); // 105.5 / 100.5
        assert.equal(r.ring.text[0], 'In the empty slot: 0.0\u202f% (0/s)'); assert.equal(r.milk, 0);
        await run(`await T.hover('twig')`); await shot('item-line-worse.png');
    });
    await test('the worn item: worked out while the page is idle, then its share of the damage, on the open tooltip too; the next time at once', async () => {
        await open(); const r = await run(`T.fight(); const first = await T.hover('reed_staff'), then = await T.settled(); return { first, then, again: await T.hover('reed_staff'), errors: T.errors }`);
        // with no staff: a hit of 1 to 100 every 3 s for one of 1 to 200 every 4 s, 67.0 % of the damage
        const want = ['Share of my damage: 33.0\u202f% (1\u202f658/s)', 'vs Reed Marsh T1, this fight'];
        if (r.first.text[0] !== want[0]) assert.equal(r.first.text[0], 'Share of my damage: working it out');
        assert.deepEqual(r.then.text, want); assert.equal(r.then.kids.at(-1), 'mwics-item-line'); assert.deepEqual(r.again.text, want); assert.notEqual(r.then.color, GREEN); assert.deepEqual(r.errors, []);
        await shot('item-line-worn.png');
    });
    await test('the tooltip changes item in place: the line follows, and goes; without the component the name on it is read', async () => {
        const r = await run(`await T.hover('river_staff'); return { twig: await T.change('twig'), milk: await T.change('milk'), back: await T.change('river_staff'), name: await T.hover('river_staff', 5, false) }`);
        assert.match(r.twig.text[0], /-24\.9/); assert.equal(r.milk, 0); assert.match(r.back.text[0], /\+10\.0/); assert.match(r.name.text[0], /\+14\.9/, '+5: a hit of 1 to 230'); // 115.5 / 100.5
    });
    await test('another script that also wants the last place: no endless exchange', async () => {
        const r = await run(`await T.hover('river_staff'); const text = document.querySelector('[class*=itemTooltipText]'), e = text.querySelector('.other-script'); let n = 0;
            const o = new MutationObserver(() => { if (text.lastElementChild !== e && n < 1000) { n++; text.appendChild(e); } }); o.observe(text, { childList: true }); text.insertBefore(e, text.firstChild); await T.wait(200); o.disconnect(); return { n, line: T.line(), errors: T.errors }`);
        assert.ok(r.n > 0 && r.n <= 6, r.n + ' moves'); assert.match(r.line.text[0], /\+10\.0/); assert.deepEqual(r.errors, []);
    });
    await test('the worn gear follows the game, for the line and for the exported gear', async () => {
        const r = await run(`T.send({ type: 'items_updated', endCharacterItems: [T.item('two_hand', 'reed_staff', 0), T.item('inventory', 'reed_staff'), T.item('inventory', 'river_staff', 0), T.item('two_hand', 'river_staff')] });
            await T.hover('river_staff'); const now = { river: await T.settled(), reed: await T.hover('reed_staff') }; T.fight('river_staff'); return { ...now, next: await T.hover('reed_staff'), snap: T.store.mwicsGroupSnapshot, errors: T.errors, store: T.store }`);
        assert.equal(r.river.text[0], 'Share of my damage: 39.1\u202f% (2\u202f158/s)', 'of the damage the new staff will do'); assert.match(r.reed.text[0], /^In place of River Staff: -9\.0/); assert.match(r.next.text[0], /^In place of River Staff: -9\.0/); // 100.5 / 110.5
        assert.deepEqual(JSON.parse(r.snap).group[1].player.equipment.map((i) => i.itemHrid), ['/items/river_staff'], 'the exported gear'); assert.deepEqual(r.errors, []); store = r.store;
    });
    await test('the exported skill levels follow the game: a new level is published, more experience alone is not', async () => {
        const r = await run(`T.send({ type: 'skills_updated', endCharacterSkills: [{ skillHrid: '/skills/magic', level: 91, experience: 5 }] }); const one = T.store.mwicsGroupSnapshot; T.off += 1000;
            T.send({ type: 'action_completed', endCharacterSkills: [{ skillHrid: '/skills/magic', level: 91, experience: 9 }] }); const same = T.store.mwicsGroupSnapshot === one;
            T.send({ type: 'action_completed', endCharacterSkills: [{ skillHrid: '/skills/magic', level: 92, experience: 10 }] }); return { one, same, two: T.store.mwicsGroupSnapshot, errors: T.errors }`);
        const level = (t) => JSON.parse(t).group[1].player.magicLevel; assert.deepEqual([level(r.one), r.same, level(r.two)], [91, true, 92]); assert.deepEqual(r.errors, []);
    });
    await test('after a reload and before any fight: the last fight, said so; in Portuguese and Chinese too', async () => {
        await open(store); const en = await run(`return T.hover('twig')`); assert.deepEqual(en.text[1], 'vs Reed Marsh T1 (last fight)');
        await open(store, 'pt-BR'); assert.match((await run(`return T.hover('twig')`)).text.join('|'), /^No lugar de Reed Staff: -24\.9.*\|contra Reed Marsh T1 \(última luta\)$/);
        await open(store, 'zh'); assert.match((await run(`return T.hover('twig')`)).text.join('|'), /^替换Reed Staff：-24\.9.*\|对比 Reed Marsh T1（上一场战斗）$/);
    });
    await test('the panel and the lines each have their own switch', async () => {
        const with_ = (o) => ({ mwicsRecorderToggles: JSON.stringify(o) }), look = `T.fight(); await T.wait(650); return [await T.hover('river_staff').then((l) => l !== 0), T.panel(), T.errors.length]`;
        await open(with_({ itemLines: false })); assert.deepEqual(await run(look), [false, true, 0]); await open(with_({ damagePanel: false })); assert.deepEqual(await run(look), [true, false, 0]);
        await open(with_({ recorder: false })); assert.deepEqual(await run(look), [false, false, 0]); await open(); assert.deepEqual(await run(look), [true, true, 0]);
    });
    await test('an error in the lines turns only them off: the panel and the recording go on', async () => {
        await open(); const r = await run(`T.fight(); const d = window.localStorageUtil.getInitClientData(); await T.hover('river_staff'); const had = T.line() !== 0; const names = d.actionDetailMap; Object.defineProperty(d, 'actionDetailMap', { get() { if (new Error().stack.includes('draw')) throw new Error('made up'); return names; }, configurable: true });
            await T.hover('twig'); const after = document.querySelectorAll('.mwics-item-line').length; T.fight(); await T.wait(650); return { had, after, panel: T.panel(), off: T.errors.filter((e) => /item lines turned off by an error; the recording goes on/.test(e)).length, all: T.errors.length }`);
        assert.deepEqual(r, { had: true, after: 0, panel: true, off: 1, all: 1 });
    });
    console.log(n + ' tests passed');
} catch (e) { console.error(e); code = 1; } finally { await chrome.close(); await new Promise((r) => setTimeout(r, 500)); try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* Chrome may hold it a moment longer */ } }
process.exit(code);
