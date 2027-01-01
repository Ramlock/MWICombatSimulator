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
const healing = (i) => { i.equipmentDetail.combatStats.healingAmplify = 0.3; return i; };
const ALL = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'combatsimulator', 'data', 'abilityDetailMap.json'), 'utf8'));
const CLIENT = {
    enhancementLevelTotalBonusMultiplierTable: [0, 1, 2, 3, 4, 5], abilityDetailMap: { '/abilities/mystic_aura': ALL['/abilities/mystic_aura'] }, combatMonsterDetailMap: {},
    houseRoomDetailMap: { a: { name: 'Mystical Study', actionBuffs: [{ uniqueHrid: '/buff_uniques/house_magic_level' }] }, b: { name: 'Dining Room', actionBuffs: [{ uniqueHrid: '/buff_uniques/house_hp_regen' }] }, c: { name: 'Dojo', actionBuffs: [{ uniqueHrid: '/buff_uniques/house_attack_speed' }] } },
    actionDetailMap: { '/actions/combat/reed_marsh': { hrid: '/actions/combat/reed_marsh', name: 'Reed Marsh', type: '/action_types/combat', combatZoneInfo: { isDungeon: false } }, '/actions/combat/reed_halls': { hrid: '/actions/combat/reed_halls', name: 'Reed Halls', type: '/action_types/combat', category: '/action_categories/combat/dungeons', combatZoneInfo: { isDungeon: true } } },
    itemDetailMap: { '/items/reed_staff': staff('Reed Staff', 1), '/items/river_staff': staff('River Staff', 1.2), '/items/heron_staff': healing(staff('Heron Staff', 1.2)), '/items/twig': staff('Twig', 0.5), '/items/milk': { name: 'Milk' }, '/items/magic_coffee': { name: 'Magic Coffee', consumableDetail: { buffs: [{ uniqueHrid: '/buff_uniques/magic_coffee' }] } }, '/items/reed_cake': { name: 'Reed Cake', consumableDetail: { hitpointRestore: 120, manapointRestore: 0, recoveryDuration: 30e9, cooldownDuration: 60e9, buffs: null } }, '/items/reed_gummy': { name: 'Reed Gummy', consumableDetail: { hitpointRestore: 0, manapointRestore: 50, recoveryDuration: 0, cooldownDuration: 60e9, buffs: null } },
        '/items/marsh_ring': { name: 'Marsh Ring', equipmentDetail: { type: '/equipment_types/ring', combatStats: { magicDamage: 0.1, hpRegenPer10: 0.01 }, combatEnhancementBonuses: { magicDamage: 0.01 } } }, '/items/marsh_hat': { name: 'Marsh Hat', equipmentDetail: { type: '/equipment_types/head', combatStats: { magicAccuracy: 0.2 }, combatEnhancementBonuses: { magicAccuracy: 0.02 } } }, '/items/plain_ring': { name: 'Plain Ring', equipmentDetail: { type: '/equipment_types/ring', combatStats: { armor: 5 } } } },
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
  // Two players, the first with more gear, two rooms, a coffee and a guild buff, the second with Mystic Aura on both; n fights of 20 s, with HP and MP that move.
  // o.run: another combatStartTime; o.bare: no food worn.
  T.rich = (n, o = {}) => {
    const worn = [['two_hand', 'reed_staff', 5], ['ring', 'marsh_ring', 3], ['head', 'marsh_hat', 2]], b = (k, type, r, f, o) => ({ id: '/buff_uniques/' + k, type, r, f, drink: false, ...o });
    T.send({ type: 'items_updated', endCharacterItems: [T.item('two_hand', 'reed_staff', 0), ...worn.map(([s, k, l]) => T.item(s, k, 1, l))] });
    const m = T.model.createStatModel(CLIENT), L = Object.fromEntries(['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'].map((k) => [k, 90])), g = m.gear({ items: worn.map(([slot, k, level]) => ({ slot, hrid: '/items/' + k, level })), talismans: [] });
    const t = m.totals(L, [b('house_magic_level', 'magic_level', 0, 6), b('house_attack_speed', 'attack_speed', 0.03, 0), b('house_hp_regen', 'hp_regen', 0.4, 0), b('magic_coffee', 'magic_level', 0.02, 3, { drink: true }), b('damage_guild_buff', 'damage', 0.05, 0), b('mystic_aura_water_amplify', 'water_amplify', 0, 0.12, { sent: { startTime: new Date(Date.now()).toISOString(), duration: 120e9 } })], g);
    for (let f = 0; f < n; f++) {
      T.send({ type: 'new_battle', battleId: ++id, combatStartTime: o.run || 'run', players: [unit({ character: { id: 7, name: 'Kestrel' }, currentHitpoints: 400, maxHitpoints: t.combatDetails.maxHitpoints, currentManapoints: 400, maxManapoints: 1000, combatConsumables: o.bare ? [] : [{ itemHrid: '/items/reed_cake', count: 90 - f, availableTime: new Date(1.7e12 + f * 6e4).toISOString() }, { itemHrid: '/items/reed_gummy', count: 50, availableTime: null }], ...t }), unit({ character: { id: 8, name: 'Tomo' }, currentHitpoints: 900, maxHitpoints: 1000, combatAbilities: [{ abilityHrid: '/abilities/mystic_aura', level: 40 }], combatDetails: { combatStats: { combatStyleHrids: ['/combat_styles/magic'], damageType: '/damage_types/water' }, magicMaxDamage: 100, magicAccuracyRating: 100 } })],
        monsters: [unit({ hrid: '/monsters/reed_crab', currentHitpoints: 1e9, maxHitpoints: 1e9, combatDetails: { magicEvasionRating: 100, smashEvasionRating: 100, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0, combatStats: {} } })] });
      let hp = 400, mp = 400, foe = 1e9; const back = Math.floor(t.combatDetails.maxHitpoints * t.combatDetails.combatStats.hpRegenPer10);
      for (let i = 1; i <= 10; i++) { T.off += 2000; foe -= 10050; const p = { atkCounter: i, isAutoAtk: true };
        T.send({ type: 'battle_updated', battleId: id, pMap: { 0: p }, mMap: { 0: { cHP: foe, dmgCounter: i, critCounter: 0 } } });
        if (i % 5 === 0) { hp += back; mp += 10; T.send({ type: 'battle_updated', battleId: id, pMap: { 0: { cHP: hp, cMP: mp } }, mMap: {} }); }
        if (i % 3 === 0 && f && !o.bare) { hp += 20; T.send({ type: 'battle_updated', battleId: id, pMap: { 0: { cHP: hp } }, mMap: {} }); } }
    }
  };
  T.root = () => document.getElementById('mwics-damage-panel').shadowRoot; T.seen = (s) => [...T.root().querySelectorAll(s)].filter((e) => e.getClientRects().length);
  T.lines = (cls) => T.seen(cls + ' .dr').map((r) => [...r.children].filter((e) => !e.classList.contains('bar')).map((e) => e.textContent).concat(r.classList.contains('in') ? ['in'] : []));
  T.open = (name) => T.seen('.dr.op').find((r) => r.textContent.startsWith(name)).click();
  T.cut = () => T.seen('.src *,.view *').filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.className + ':' + e.textContent);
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
    const MARKET = JSON.stringify({ marketData: { '/items/reed_cake': { 0: { a: 960, b: 900 } }, '/items/reed_gummy': { 0: { a: 500, b: 450 } } } }), asked = []; let market = MARKET;
    const page = await chrome.newPage();
    page.on('Fetch.requestPaused', (p) => page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from(p.request.url.endsWith('/game_data/marketplace.json') ? (asked.push([p.request.method, p.request.postData || null, p.request.headers.Cookie || null]), market) : PAGE).toString('base64') }).catch(() => {}));
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }); await page.send('Runtime.enable'); await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 420, deviceScaleFactor: 2, mobile: false });
    const run = async (expression) => { const r = await page.send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true }, 60000); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    let loads = 0;
    const open = async (store = {}, lang = 'en', init = 'T.init();', src = SRC) => {
        await page.send('Page.navigate', { url: 'https://www.milkywayidle.com/game?' + ++loads });
        for (let i = 0; ; i++) { if (await run(`return document.readyState === 'complete' && location.search === '?${loads}'`)) break; if (i > 100) throw new Error('the stand-in page did not load'); await new Promise((r) => setTimeout(r, 50)); }
        await run(`localStorage.clear(); localStorage.setItem('i18nextLng', '${lang}'); ${HARNESS.replace('STORE', () => JSON.stringify(store)).replace('CLIENTDATA', () => JSON.stringify(CLIENT))}; T.boot(${JSON.stringify(src)}); ${init}`);
    };
    const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const clip = /^(sources|health|last)/.test(name) ? await run(`const b = T.seen('.panel')[0].getBoundingClientRect(); return { x: Math.max(0, b.x - 12), y: Math.max(0, b.y - 12), width: b.width + 24, height: b.height + 24, scale: 1 }`) : undefined; const s = await page.send('Page.captureScreenshot', { format: 'png', clip }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); };
    const test = async (name, fn) => { await fn(); n++; console.log('ok - ' + name); };
    const GOOD = '+10.0\u202f% (+500/s)', GREEN = 'rgb(95, 211, 141)'; // a hit of 1 to 220 for one of 1 to 200: 110.5 / 100.5, of 5 025 a second
    let store = null;

    await test("nothing before any fight; then one line in place of the worn item, beside another script's line, the game's own text as it was", async () => {
        await open(); assert.equal(await run(`return T.hover('river_staff')`), 0);
        const r = await run(`T.fight(); const line = await T.hover('river_staff'), text = document.querySelector('[class*=itemTooltipText]').cloneNode(true); text.querySelectorAll('.mwics-item-line,.other-script').forEach((e) => e.remove()); return { line, same: text.innerHTML === T.was, errors: T.errors }`);
        assert.deepEqual(r.errors, []); assert.equal(r.same, true); assert.deepEqual(r.line.text, ['In place of Reed Staff: ' + GOOD, 'vs Reed Marsh T1, this fight, while alive']); assert.equal(r.line.color, GREEN);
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
            await T.hover('river_staff'); const now = { river: await T.settled(), reed: await T.hover('reed_staff') }; T.fight('river_staff'); return { ...now, next: await T.hover('reed_staff'), snap: (await T.wait(700), T.store.mwicsGroupSnapshot), errors: T.errors, store: T.store }`);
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
        await open(store); const en = await run(`return T.hover('twig')`); assert.deepEqual(en.text[1], 'vs Reed Marsh T1 (last fight), while alive');
        await open(store, 'pt-BR'); assert.match((await run(`return T.hover('twig')`)).text.join('|'), /^No lugar de Reed Staff: -24\.9.*\|contra Reed Marsh T1 \(última luta\), sem contar mortes$/);
        await open(store, 'zh'); assert.match((await run(`return T.hover('twig')`)).text.join('|'), /^替换Reed Staff：-24\.9.*\|对比 Reed Marsh T1（上一场战斗），存活期间$/);
    });
    await test('a swap that changes the healing says so in one more line, amber, in each language; no other swap does, nor the worn item', async () => {
        const look = `T.fight(); const other = await T.hover('river_staff'); T.send({ type: 'items_updated', endCharacterItems: [T.item('two_hand', 'reed_staff', 0), T.item('inventory', 'reed_staff'), T.item('two_hand', 'heron_staff')] }); T.fight('heron_staff'); await T.hover('heron_staff'); const worn = await T.settled(); return { other: other.text, worn: worn.text, off: await T.hover('reed_staff'), errors: T.errors }`;
        const want = { en: ['this fight, while alive', 'Changes your healing: extra deaths are not counted'], 'pt-BR': ['esta luta, sem contar mortes', 'Muda sua cura: mortes a mais não entram na conta'], zh: ['本场战斗，存活期间', '会改变你的治疗：未计入额外死亡'] };
        for (const [lang, [now, mark]] of Object.entries(want)) {
            await open({}, lang); const on = await run(`T.fight(); const l = await T.hover('heron_staff'), e = document.querySelector('.mwics-item-line').lastElementChild, t = document.querySelector('.MuiTooltip-tooltip'); return { text: l.text, color: e.style.color, cut: t.scrollWidth > t.clientWidth }`);
            assert.equal(on.text.length, 3, lang); assert.ok(on.text[1].endsWith(now), lang + ': ' + on.text[1]); assert.equal(on.text[2], mark); assert.equal(on.color, 'rgb(224, 166, 58)'); assert.equal(on.cut, false); await shot('item-line-healing-' + lang + '.png');
        }
        await open(); const r = await run(look);
        assert.equal(r.other.length, 2, 'the same damage with no healing'); assert.deepEqual(r.worn.slice(1), ['vs Reed Marsh T1, this fight']); assert.match(r.worn[0], /^Share of my damage: \d/); assert.equal(r.off.text[2], want.en[1], 'taken off'); assert.deepEqual(r.errors, []);
        // the check itself: a script that marks every line is found on both
        const bad = SRC.replace("if (r.heals) part('div'", "part('div'"); assert.notEqual(bad, SRC); await open({}, 'en', 'T.init();', bad); const b = await run(look); assert.deepEqual([b.other.length, b.worn.length], [3, 3]);
    });
    // "3 456" as a number
    const num = (t) => Number(t.replace(/[^0-9.-]/g, ''));
    const toView = `T.root().querySelector('.row.pick').click(); await T.wait(20); T.seen('.view button')[1].click(); await T.wait(20); for (let i = 0; i < 400 && T.seen('.src .wait').length; i++) await T.wait(25);`;
    const toBody = `T.seen('.view button')[2].click(); await T.wait(20); for (let i = 0; i < 40 && !T.seen('.ch').length; i++) await T.wait(25);`;
    await test('"Where it comes from" and "Health and mana" in the own details: each line opens into what is in it; health and mana a second, with what they cost and save a day', async () => {
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 2, mobile: false });
        await open(); const r = await run(`T.rich(3); await T.wait(700); const early = T.seen('.view').length; T.root().querySelectorAll('.row.pick')[1].click(); await T.wait(20); const mate = T.seen('.view').length; ${toView}
            const heads = T.seen('.src .sh b').map((e) => e.textContent), shut = T.lines('.sd'), lists = T.seen('.info > div > .sh').length, none = T.lines('.sg').length, tall = T.seen('.panel')[0].offsetHeight; T.open('Other gear'); T.open('House rooms'); const open = T.lines('.sd'), cut = T.cut(), note = T.seen('.src .note')[0].textContent;
            ${toBody} const body = T.lines('.sg'), head = [T.seen('.src .sh b').map((e) => e.textContent), T.seen('.ch')[0].textContent], off = T.lines('.sd').length, low = T.seen('.panel')[0].offsetHeight; T.open('Regeneration'); return { early, mate, heads, shut, body, lists, open, none, off, head, tall, low, views: T.seen('.view button').map((e) => e.textContent), regen: T.lines('.sg'), cut: cut.concat(T.cut()), note, notes: T.seen('.src .note').map((e) => e.textContent), errors: T.errors }`);
        assert.deepEqual(r.errors, []); assert.deepEqual([r.early, r.mate], [0, 0], 'only in the own details');
        assert.deepEqual(r.shut.map((l) => l[0]), ['Base (levels)', 'Reed Staff', 'its +5', 'Other gear (2 items)', 'House rooms', 'Magic Coffee', 'Damage Guild', "Tomo's Mystic Aura"]);
        const total = num(r.heads[0]); assert.equal(total, 5025); assert.ok(Math.abs(r.shut.reduce((a, l) => a + num(l[1]), 0) - total) <= 5, 'the lines add up: ' + JSON.stringify(r.shut)); assert.ok(Math.abs(r.shut.reduce((a, l) => a + num(l[2]), 0) - 100) < 0.5);
        assert.deepEqual(r.open.filter((l) => l.at(-1) === 'in').map((l) => l[0]).sort(), ['Dojo', 'Marsh Hat +2', 'Marsh Ring +3', 'Mystical Study']);
        const inside = r.open.filter((l) => l.at(-1) === 'in' && l[0].startsWith('Marsh')).reduce((a, l) => a + num(l[1]), 0); assert.ok(Math.abs(inside - num(r.shut[3][1])) <= 1.5);
        // floor(1000 x (0.01 + 0.01) x 1.4) = 27 HP (27.999... in floating point, floored as the simulator does) and 10 MP twice in 20 s; three ticks of 20 HP in each of the last two of the three fights
        assert.deepEqual(r.body.map((l) => [l[0], l[1], l[2]]).slice(0, 1), [['Regeneration (every 10 s)', '2.7\u202fHP/s', '1.0\u202fMP/s']]); assert.deepEqual(r.body[1].slice(0, 3), ['Reed Cake', '2.0\u202fHP/s', '']);
        // a cake of 960 gives 120 HP: 8 Coin each; a gummy of 500 gives 50 MP: 10 each. (2.7 x 8 + 1 x 10) x 86 400 = 2.73 M saved; two cakes of 960 in 60 s cost 2.76 M
        assert.equal(r.body[0][3], '≈\u202f+2.73\u202fM'); assert.equal(r.body[1][3], '-2.76\u202fM'); assert.deepEqual(r.head, [['Health: 4.7\u202fHP/s\u2003Mana: 1.0\u202fMP/s'], 'Coin a day']); assert.deepEqual([r.none, r.off], [0, 0], 'each in its own view'); assert.deepEqual(r.views, ['By ability', 'Where it comes from', 'Health and mana']);
        assert.match(r.notes[1], /market.*food eaten.*Reed Cake, Reed Gummy/); assert.deepEqual(asked, [['GET', null, null]], 'the price file is read once, with nothing sent'); assert.ok(r.low < r.tall);
        assert.deepEqual(r.regen.filter((l) => l.at(-1) === 'in').map((l) => l[0]).sort(), ['Base (levels)', 'Dining Room', 'Marsh Ring +3']); assert.match(r.note, /^Average of the session: 1\u202fmin 0\u202fs, 3 fights$/); assert.deepEqual(r.cut, []);
        await shot('health-open.png'); await run(`T.seen('.view button')[1].click()`); await shot('sources-open.png'); await run(`T.open('Other gear'); T.open('House rooms')`); await shot('sources.png'); await run(`T.seen('.view button')[2].click(); await T.wait(20); T.open('Regeneration')`); await shot('health.png');
    });
    await test('no food worn that gives HP or MP: no Coin at all; the prices cannot be read: said so, and read again later', async () => {
        await open(); const r = await run(`T.rich(3, { bare: true }); await T.wait(700); ${toView} ${toBody} return { lines: T.lines('.sg'), head: T.seen('.ch').length, notes: T.seen('.src .note').map((e) => e.textContent), cut: T.cut(), errors: T.errors }`);
        assert.deepEqual(r.lines.map((l) => [l[0], l[1], l[2], l[3]]), [['Regeneration (every 10 s)', '2.7\u202fHP/s', '1.0\u202fMP/s', '']]); assert.equal(r.head, 0); assert.equal(r.notes.length, 1); assert.deepEqual([r.cut, r.errors], [[], []]); await shot('health-no-food.png');
        market = 'not today'; await open(); const s = await run(`T.rich(3); await T.wait(700); ${toView} ${toBody} await T.wait(200); return [T.lines('.sg').map((l) => l[3]), T.seen('.ch').length, T.seen('.src .note').map((e) => e.textContent).at(-1), T.errors]`); assert.deepEqual(s, [['', ''], 0, "The market's prices could not be read", []]);
        market = MARKET; assert.equal(await run(`T.off += 301000; T.rich(1); await T.wait(900); return T.seen('.ch').length`), 1);
    });
    await test('combat stopped and started again: "Last session" beside the other two, whole in each language, with where it came from, also after a reload; the switch is in Settings', async () => {
        for (const [lang, name, ended] of [['en', 'Last session', /^1\u202fmin 0\u202fs, 3 fights, ended .*\d/], ['pt-BR', 'Sessão anterior', /terminou .*\d/], ['zh', '上次统计', /结束于 .*\d/]]) {
            await open({}, lang); const r = await run(`T.rich(3); await T.wait(700); const two = T.seen('.hd .seg')[0].children[2].hidden; ${toView} T.rich(2, { run: 'again' }); await T.wait(700); const b = T.seen('.hd .seg button')[2]; const name = b.textContent; b.click(); await T.wait(50); const rows = T.seen('.row.pick').map((r) => r.children[0].textContent);
                const y = (e) => { const q = e.getBoundingClientRect(); return [q.left, q.right]; }, hd = y(T.seen('.hd')[0]); const src = T.lines('.sd'), total = T.seen('.src .sh b')[0].textContent, foot = T.seen('.ft')[0].textContent; return { two, name, rows, src, total, foot, out: T.seen('.hd > *').filter((e) => y(e)[0] < hd[0] || y(e)[1] > hd[1]).length, cut: T.cut(), errors: T.errors, store: T.store }`);
            assert.equal(r.two, true, 'hidden while there is none'); assert.equal(r.name, name); assert.deepEqual(r.rows, ['Kestrel', 'Tomo']); assert.match(r.foot, ended); assert.deepEqual([r.out, r.cut, r.errors], [0, [], []]);
            const total = num(r.total); assert.equal(total, 5025); assert.ok(r.src.length >= 7); assert.ok(Math.abs(r.src.reduce((a, l) => a + num(l[1]), 0) - total) <= 5, JSON.stringify(r.src)); await shot('last-session-' + lang + '.png');
            if (lang !== 'en') continue;
            await run(`${toBody}`); await shot('last-session-health.png');
            await open(await run('return T.store')); const again = await run(`T.rich(1, { run: 'again' }); await T.wait(700); T.root().querySelector('.row.pick').click(); await T.wait(50); return [T.seen('.hd .seg .on')[0].textContent, T.seen('.ft')[0].textContent, T.seen('.src .sh b')[0].textContent]`); assert.equal(again[0], 'Last session'); assert.match(again[1], ended); assert.match(again[2], /^Health: 4\.7/);
        }
        await open({ mwicsRecorderToggles: JSON.stringify({ autoSession: false }) }); assert.equal(await run(`T.rich(2); T.rich(2, { run: 'again' }); await T.wait(700); return T.seen('.hd .seg')[0].children[2].hidden`), true, 'switched off: the session goes on');
        // the Labyrinth and a dungeon as the game names them: their rooms and runs end nothing, leaving the zone did
        for (const to of ['/actions/labyrinth/explore', '/actions/combat/reed_halls']) { await open(); assert.deepEqual(await run(`T.rich(2); T.send({ type: 'actions_updated', endCharacterActions: [{ id: 3, actionHrid: '/actions/combat/reed_marsh', difficultyTier: 1, isDone: true }, { id: 4, partyID: 0, ordinal: 1, actionHrid: '${to}', difficultyTier: 0, isDone: false }] });
            for (const r of ['room 1', 'room 2', 'room 3']) T.rich(1, { run: r }); await T.wait(700); const foot = () => T.seen('.ft')[0].textContent, b = T.seen('.hd .seg button'); b[1].click(); await T.wait(50); const now = foot(); b[2].click(); await T.wait(50); return [/3 fights/.test(now), /2 fights/.test(foot()), T.errors]`), [true, true, []], to); }
    });
    await test('the view is remembered over a reload, goes back to the lists, and fits in Portuguese, Chinese and a narrow window', async () => {
        await open(); await run(`T.rich(3); await T.wait(700); ${toView}`); const kept = await run('return T.store'); await open(kept); assert.equal(await run(`T.rich(1); await T.wait(700); T.root().querySelector('.row.pick').click(); await T.wait(20); return T.seen('.src').length`), 1);
        assert.deepEqual(await run(`T.seen('.view button')[0].click(); await T.wait(20); return [T.seen('.src').length, T.seen('.info .sh b')[0].textContent]`), [0, 'Kestrel: by ability, damage a second']);
        for (const lang of ['pt-BR', 'zh']) { await open({}, lang); assert.deepEqual(await run(`T.rich(3); await T.wait(700); ${toView} T.seen('.dr.op').forEach((e) => e.click()); return [T.cut(), T.errors]`), [[], []], lang); await shot('sources-' + lang + '.png'); assert.deepEqual(await run(`${toBody} await T.wait(200); T.seen('.dr.op').forEach((e) => e.click()); return [T.cut(), T.errors, T.seen('.ch').length]`), [[], [], 1], lang); await shot('health-' + lang + '.png'); }
        // the check itself: a name one pixel too long is drawn with "…" and must be found
        assert.equal(await run(`const n = T.seen('.src .nm')[0]; n.style.width = 'max-content'; const w = Math.ceil(n.getBoundingClientRect().width); n.style.boxSizing = 'border-box'; n.style.width = w + 'px'; const fits = T.cut().length; n.style.width = (w - 2) + 'px'; return [fits, T.cut().length].join()`), '0,1');
        await page.send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 2, mobile: false }); await open(); assert.deepEqual(await run(`T.rich(3); await T.wait(700); ${toView} return [T.cut(), T.errors]`), [[], []], 'narrow'); await shot('sources-narrow.png'); assert.deepEqual(await run(`${toBody} await T.wait(200); return [T.cut(), T.errors]`), [[], []], 'narrow'); await shot('health-narrow.png');
        // the switch of 0.17, with two views, is still read
        await open({ mwicsDamagePanel: JSON.stringify({ sources: true }) }); assert.equal(await run(`T.rich(1); await T.wait(700); T.root().querySelector('.row.pick').click(); await T.wait(20); return T.seen('.view .on')[0].textContent`), 'Where it comes from');
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 420, deviceScaleFactor: 2, mobile: false });
    });
    await test('with the item lines switched off the view is still there; with gear that does not fit it says so, and health and mana stay', async () => {
        await open({ mwicsRecorderToggles: JSON.stringify({ itemLines: false }) }); const r = await run(`T.rich(2); await T.wait(700); ${toView} return { lines: T.lines('.sd').length, errors: T.errors }`); assert.ok(r.lines > 5); assert.deepEqual(r.errors, []);
        const s = await run(`T.send({ type: 'items_updated', endCharacterItems: [T.item('two_hand', 'reed_staff', 0, 5), T.item('two_hand', 'twig')] }); T.fight(); await T.wait(700); return { wait: T.seen('.src .wait').map((e) => e.textContent), lines: T.lines('.sd').length, errors: T.errors }`);
        assert.equal(s.lines, 0); assert.match(s.wait[0], /^Not known: the gear/); assert.deepEqual(s.errors, []);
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
