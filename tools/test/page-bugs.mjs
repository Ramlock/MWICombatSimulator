// Test: the simulator page and its workers, one section per finding of the page review of 2026-12-26 (M1 to M13). The page's functions are cut
// out of src/main.js and run against a stub page (tools/page-code.mjs); the workers run as they are, with stub messages. No browser, made-up data only.
// Its lines carry no timestamp of their own: the test loop (run-tests.mjs) stamps every line.
// Usage: node tools/test/run-tests.mjs page-bugs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { page, element, between, data, root } from '../page-code.mjs';

register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src', p)).href;
let fails = 0;
// Each check catches its own error, so one that throws fails only its own line. fn returns true, or [ok, what was seen].
const check = async (what, fn) => {
    let ok = false, info = '';
    try { const r = await fn(); ok = (Array.isArray(r) ? r[0] : r) === true; if (Array.isArray(r)) info = JSON.stringify(r[1]); } catch (e) { info = 'threw ' + (e?.stack ?? e); }
    console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' ' + info));
    if (!ok) fails++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const log = console.log;

// ---- M2: Moo Pass after a reload ----
const storage = (init = {}) => { const m = { ...init }; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, m }; };
const mooPassBox = (localStorage) => {
    const p = page(['initExtraBuffSection'], { localStorage, i18next: { exists: () => false }, setTimeout: () => {} });
    p.el('input[name="personalBuffsMode"]:checked').value = 'global';
    p.run('initExtraBuffSection()');
    return p.el('mooPassToggle');
};
for (const on of [false, true]) {
    await check(`M2 Moo Pass switched ${on ? 'on stays on' : 'off stays off'} after a reload`, () => {
        const kept = storage(), box = mooPassBox(kept);
        box.checked = on; box.onchange();
        return [mooPassBox(kept).checked === on, kept.m];
    });
}

// ---- M1: an error in the setup of a run ----
// A worker script run here: its onmessage handler with a stub postMessage. ask() gives every message it posts, or adds 'hung' when it posts no end in 20 s, or 'rejected' when its handler throws.
const loadWorker = async (file) => { globalThis.onmessage = null; await import(src(file)); return globalThis.onmessage; };
const ask = async (handler, message) => {
    const posted = [], ended = () => posted.some((m) => /result|error/.test(m.type));
    globalThis.postMessage = (m) => posted.push(structuredClone(m));
    console.log = () => {};
    try { handler.call(globalThis, { data: message }).catch(() => posted.push({ type: 'rejected' })); for (let i = 0; i < 2000 && !ended() && !posted.some((m) => m.type === 'rejected'); i++) await new Promise((r) => setTimeout(r, 10)); }
    finally { console.log = log; }
    if (!ended()) posted.push({ type: 'hung' });
    return posted;
};
const dto = (more = {}) => ({ hrid: 'player1', staminaLevel: 100, intelligenceLevel: 50, attackLevel: 100, meleeLevel: 100, defenseLevel: 100, rangedLevel: 1, magicLevel: 1, equipment: {}, food: [null, null, null], drinks: [null, null, null],
    abilities: [null, null, null, null, null], houseRooms: {}, labyrinthUpgrades: {}, guildBuffs: {}, achievements: {}, debuffOnLevelGap: 0, ...more });
const start = (more = {}) => ({ type: 'start_simulation', players: [dto()], zone: { zoneHrid: '/actions/combat/fly', difficultyTier: 0 }, labyrinth: null, simulationTimeLimit: 60 * 1e9, extra: { mooPass: false, comExp: 0, comDrop: 0, personalBuffs: [] }, ...more });
const worker = await loadWorker('worker.js');
await check('M1 control: a good setup posts its result', async () => { const r = await ask(worker, start()); return [r.at(-1).type === 'simulation_result', r.map((m) => [m.type, String(m.error ?? '')])]; });
for (const [name, more, text] of [
    ['a talisman line the data does not know', { players: [dto({ talismans: { power: 100, lines: [{ modifier: 'no_such_line', grade: 1, slot: 0 }] } })] }, /no_such_line/],
    ['a zone the data does not know', { zone: { zoneHrid: '/actions/combat/no_such_zone', difficultyTier: 0 } }, /./],
]) await check(`M1 ${name}: the worker posts one error, and its handler does not throw`, async () => { const r = await ask(worker, start(more)); return [r.length === 1 && r[0].type === 'simulation_error' && text.test(String(r[0].error)), r.map((m) => [m.type, String(m.error ?? '')])]; });
// The all-zones worker, with stub workers: act(worker, message) says what each does once it is sent its message.
const multi = await loadWorker('multiWorker.js');
const withWorkers = async (act, message) => {
    const made = [];
    globalThis.Worker = class { constructor() { this.sent = []; this.ended = false; made.push(this); } postMessage(m) { this.sent.push(m); setTimeout(() => { if (!this.ended) act(this, m); }, 0); } terminate() { this.ended = true; } };
    return { posted: await ask(multi, message), made };
};
const ZONES = Array.from({ length: 40 }, (_, i) => ({ zoneHrid: '/actions/combat/z' + i, difficultyTier: 0 }));
const LABYRINTHS = Array.from({ length: 40 }, (_, i) => ({ labyrinthHrid: '/monsters/m' + i, roomLevel: 40, crates: [] }));
const ALL = { 'all zones': { type: 'start_simulation_all_zones', zones: ZONES }, 'all labyrinths': { type: 'start_simulation_all_labyrinths', labyrinths: LABYRINTHS } };
const taskOf = (m) => m.zone?.zoneHrid ?? m.labyrinth.labyrinthHrid;
for (const [name, message] of Object.entries(ALL)) {
    await check(`M1 ${name}: a worker that does not start gives an error, not an endless wait`, async () => { const { posted } = await withWorkers((w) => w.onerror?.({ message: 'no script' }), { ...message, players: [], extra: {} }); return [posted.at(-1).type === 'simulation_error' && /no script/.test(String(posted.at(-1).error)), posted.map((m) => m.type)]; });
    await check(`M1 control, ${name}: every result comes back, in the order asked`, async () => {
        const { posted } = await withWorkers((w, m) => w.onmessage({ data: { type: 'simulation_result', simResult: taskOf(m) } }), { ...message, players: [], extra: {} });
        return [same(posted.at(-1).simResults, (message.zones ?? message.labyrinths).map((t) => t.zoneHrid ?? t.labyrinthHrid)), posted.at(-1)];
    });
}

// ---- M5: the trigger window closed without Save ----
const TRIGGER = (value) => ({ dependencyHrid: '/combat_trigger_dependencies/self', conditionHrid: '/combat_trigger_conditions/current_hp', comparatorHrid: '/combat_trigger_comparators/less_than_equal', value });
const triggerPage = () => page(['triggerModalShownHandler', 'triggerModalSaveHandler', 'triggerConditionSelectHandler', 'triggerValueInputHandler', 'triggerRemoveButtonHandler', 'triggerAddButtonHandler'],
    { food: ['/items/a'], drinks: [], abilities: [], triggerMap: { '/items/a': [TRIGGER(10), TRIGGER(20)] }, modalTriggers: [], updateTriggerModal: () => {} });
const BUTTON = { relatedTarget: { getAttribute: (k) => (k === 'data-bs-triggertype' ? 'food' : '0') } };
const EDITS = { 'a value changed': (p) => p.ctx.triggerValueInputHandler({ target: { value: '99' } }, 0), 'a condition left half filled': (p) => p.ctx.triggerConditionSelectHandler({ target: { value: '' } }, 0), 'a condition removed': (p) => p.ctx.triggerRemoveButtonHandler({}, 1), 'a condition added': (p) => p.ctx.triggerAddButtonHandler({}) };
for (const [name, edit] of Object.entries(EDITS)) {
    await check(`M5 ${name}, then closed without Save: the setup and the window opened again show the old triggers`, () => {
        const p = triggerPage(), before = JSON.stringify(p.ctx.triggerMap);
        p.ctx.triggerModalShownHandler(BUTTON); edit(p);
        const after = JSON.stringify(p.ctx.triggerMap); p.ctx.triggerModalShownHandler(BUTTON);
        return [after === before && JSON.stringify({ '/items/a': p.ctx.modalTriggers }) === before, after];
    });
    await check(`M5 ${name}, then saved: the setup has it, and a later edit without Save changes nothing more`, () => {
        const p = triggerPage(), before = JSON.stringify(p.ctx.triggerMap);
        p.ctx.triggerModalShownHandler(BUTTON); edit(p); p.ctx.triggerModalSaveHandler();
        const saved = JSON.stringify(p.ctx.triggerMap); p.ctx.triggerModalShownHandler(BUTTON); p.ctx.triggerRemoveButtonHandler({}, 0);
        return [saved !== before && JSON.stringify(p.ctx.triggerMap) === saved, [saved, p.ctx.triggerMap]];
    });
}

// ---- M3: food and drinks in a Labyrinth ----
const dtoPage = () => page(['buildSimPlayerDTO'], {
    food: ['/items/f0', '/items/f1', ''], drinks: ['/items/d0', '', ''], abilities: ['', '', '', '', ''], triggerMap: {}, abilitySlotsLevelRequirementList: [0, 1, 1, 1, 1, 1],
    Consumable: class { constructor(hrid) { this.hrid = hrid; } }, player: { food: [null, null, null], drinks: [null, null, null], abilities: [], intelligenceLevel: 1, labyrinthUpgrades: { u: 2 }, combatDetails: { combatStats: { foodSlots: 3, drinkSlots: 3 } } },
});
const eaten = (d) => [...d.food, ...d.drinks].filter(Boolean).map((c) => c.hrid);
for (const toggle of ['simLabyrinthToggle', 'simAllLabyrinthsToggle']) {
    await check(`M3 ${toggle}: after a zone run no player eats or drinks in the Labyrinth, and a zone run after it does again`, () => {
        const p = dtoPage(), zone = eaten(p.ctx.buildSimPlayerDTO());
        p.el(toggle).checked = true; const labyrinth = eaten(p.ctx.buildSimPlayerDTO());
        p.el(toggle).checked = false; const again = eaten(p.ctx.buildSimPlayerDTO());
        return [same(zone, ['/items/f0', '/items/f1', '/items/d0']) && same(labyrinth, []) && same(again, zone), { zone, labyrinth, again }];
    });
}

// ---- M6: the talismans of an equipment set ----
const nothing = () => {};
const setPage = (globals = {}, missing) => page(['getEquipmentSetFromUI', 'loadEquipmentSetIntoUI', 'setPlayerTalismans', 'applyHouseRoomsToState'], {
    player: { houseRooms: {}, achievements: {}, guildBuffs: {}, labyrinthUpgrades: {} }, triggerMap: {}, houseRoomDetailMap: {}, achievementDetailMap: {}, talismanViewHtml: (t) => (t ? 'lines' : ''), i18next: { t: (k) => k },
    convertLabyrinthUpgradesToExport: () => ({}), fixTriggerMap: nothing, applyLabyrinthUpgradesToState: nothing, applyGuildBuffsToState: nothing, getImportedGuildBuffs: nothing, refreshAchievementStatics: nothing, updateState: nothing, updateUI: nothing, updateContent: nothing, ...globals,
}, missing);
const OWN = { power: 300, lines: [{ modifier: 'smite', grade: 3, slot: 0 }] }, OTHER = { power: 100, lines: [{ modifier: 'echo', grade: 1, slot: 0 }] };
// A set saved with `saved` on screen, kept as the browser keeps it, then loaded with `now` on screen: the player's talismans after it. old: a set from before the field.
const reloaded = (saved, now, old = false) => {
    const p = setPage(); if (saved) p.ctx.player.talismans = saved;
    const set = JSON.parse(JSON.stringify(p.ctx.getEquipmentSetFromUI())); if (old) delete set.talismans;
    if (now) p.ctx.player.talismans = now; else delete p.ctx.player.talismans;
    p.ctx.loadEquipmentSetIntoUI(set);
    return p.ctx.player.talismans ?? null;
};
await check('M6 a set brings back its own talismans over the ones on screen', () => { const t = reloaded(OWN, OTHER); return [same(t, OWN), t]; });
await check('M6 a set brings back its own talismans when the screen has none', () => { const t = reloaded(OWN, null); return [same(t, OWN), t]; });
await check('M6 a set saved with no talismans takes the ones on screen off', () => { const t = reloaded(null, OTHER); return [t === null, t]; });
await check('M6 a set from before the change leaves the talismans on screen', () => { const t = reloaded(OWN, OTHER, true); return [same(t, OTHER), t]; });

// ---- M8: a Solo import and the Labyrinth upgrades ----
const soloPage = (globals = {}, missing) => page(['doSoloImport', 'keptTriggers', 'applyHouseRoomsToState', 'labyrinthUpgradeExportKeyMap', 'convertLabyrinthExportToUpgrades', 'applyLabyrinthUpgradesToState'], {
    player: { houseRooms: {}, achievements: {}, guildBuffs: {}, labyrinthUpgrades: {} }, triggerMap: {}, playerDataMap: { 1: '{}' }, currentPlayerTabId: '1', itemDetailMap: data('itemDetailMap'), houseRoomDetailMap: data('houseRoomDetailMap'), labyrinthUpgradeDetailMap: data('labyrinthUpgradeDetailMap'),
    renameOldItems: (t) => t, withSlotCharacter: (t) => t, fixTriggerMap: nothing, applyAbilitySlots: nothing, applyGuildBuffsToState: nothing, getImportedGuildBuffs: nothing, setPlayerShrineLevels: nothing, importedTalismans: () => undefined, setPlayerTalismans: nothing, refreshAchievementStatics: nothing, ...globals,
}, missing);
const solo = (p, set) => { p.el('inputSetSolo').value = JSON.stringify(set); p.ctx.doSoloImport(); };
const CAST = '/buff_uniques/labyrinth_upgrade_cast_speed', CAST_FIELD = `[data-labyrinth-upgrade-hrid="${CAST}"]`;
const upgrades = (set) => { const p = soloPage(); p.ctx.player.labyrinthUpgrades = { [CAST]: 4 }; p.el(CAST_FIELD).value = 4; solo(p, set); return [p.ctx.player.labyrinthUpgrades[CAST], p.el(CAST_FIELD).value]; };
await check('M8 a Solo import with no Labyrinth upgrades leaves the ones typed by hand', () => { const u = upgrades({ player: {} }); return [same(u, [4, 4]), u]; });
await check('M8 a Solo import that carries them sets them, a level it leaves out to 0', () => { const some = upgrades({ player: {}, labyrinth: { labyrinthCastSpeedLevel: 2 } }), none = upgrades({ player: {}, labyrinth: {} }); return [same(some, [2, 2]) && same(none, [0, '']), { some, none }]; });

// ---- M9: a price typed in a result table ----
const { cleanTypedPrices } = await import(src('typedDropPrices.mjs'));
const A = '/items/a', B = '/items/b';
// The three tables with their rows ({ item: [price, amount] }), the page's listeners on them, and type(table, item, text), which types into a price cell as the browser does.
const pricePage = (rows, globals = {}) => {
    const tables = {}, listeners = {};
    for (const [id, items] of Object.entries(rows)) {
        const table = element(id); table.classList.value = 'table profit-table'; tables[id] = {};
        for (const [item, [price, amount]] of Object.entries(items)) {
            const cells = [0, 1, 2, 3].map(() => Object.assign(element(), { tagName: 'TD' })), row = { parentNode: { parentNode: table }, querySelectorAll: () => cells };
            cells.forEach((c) => { c.parentNode = row; }); cells[0].setAttribute('data-i18n', 'itemNames.' + item);
            cells[1].innerText = String(price); cells[2].dataset.amount = String(amount); cells[3].dataset.total = String(price * amount); tables[id][item] = row;
        }
    }
    const sum = (id) => Object.values(rows[id]).reduce((s, [price, amount]) => s + price * amount, 0);
    const p = page(['updateTable', 'tableTotal', 'setMoneyText'], { CSS: { escape: (t) => t }, cleanTypedPrices, itemDetailMap: { [A]: { sellPrice: 1 }, [B]: { sellPrice: 1 } }, prices: { [A]: { ask: 10, bid: 9, vendor: 1 }, [B]: { ask: 5, bid: 4, vendor: 1 } },
        expenses: sum('expensesTable'), revenue: sum('revenueTable'), noRngRevenue: sum('noRngRevenueTable'), numberHtml: String, setNumberText: (e, v) => { e.textContent = String(v); }, alignNumbers: nothing, ...globals,
        document: {
            querySelector: (q) => { const [, id, item] = q.match(/^#(\w+) \.(.*)$/); return tables[id][item] ?? null; },
            querySelectorAll: (q) => Object.values(tables[q.match(/^#(\w+) /)[1]]).map((row) => row.querySelectorAll()[3]),
            addEventListener: (type, f) => (listeners[type] ??= []).push(f),
        } });
    p.el('selectPrices_drops').value = 'bid'; p.el('selectPrices_consumables').value = 'ask';
    p.run(between('const isPriceCell =', '\n\n') + between('document.addEventListener("focusin"', '\n});\n') + between('document.addEventListener("focusout"', '\n});\n') + between('document.addEventListener("input"', '\n});\n'));
    const cell = (id, item) => tables[id][item].querySelectorAll()[1], fire = (type, target) => (listeners[type] ?? []).forEach((f) => f({ target }));
    return { ...p, cell, type: (id, item, ...texts) => { const c = cell(id, item); fire('focusin', c); for (const text of texts) { c.innerText = text; fire('input', c); } return { leave: () => fire('focusout', c) }; },
        figures: () => [p.ctx.expenses, p.ctx.revenue, p.ctx.noRngRevenue, p.ctx.profit, p.ctx.noRngProfit] };
};
const ROWS = { expensesTable: { [A]: [10, 3], [B]: [5, 2] }, revenueTable: { [B]: [4, 100] }, noRngRevenueTable: { [B]: [4, 90] } };
await check('M9 a price typed over: the totals are the sums of the rows', () => { const p = pricePage(ROWS); p.type('expensesTable', A, '20'); return [same(p.figures(), [70, 400, 360, 330, 290]) && p.ctx.prices[A].ask == 20, [p.figures(), p.ctx.prices]]; });
for (const text of ['1,200', '12k', '', 'abc', '-']) await check(`M9 "${text}" typed as a price: the totals and the price list stay, and the last price is back when the cell is left`, () => {
    const p = pricePage(ROWS), cell = p.type('expensesTable', A, '20', text), typed = p.cell('expensesTable', A).innerText, figures = p.figures(); cell.leave();
    return [same(figures, [70, 400, 360, 330, 290]) && p.ctx.prices[A].ask === 20 && typed === text && String(p.cell('expensesTable', A).innerText) === '20', [figures, p.ctx.prices[A], typed, p.cell('expensesTable', A).innerText]];
});
await check('M9 a mistyped price corrected gives the right totals', () => { const p = pricePage(ROWS); p.type('revenueTable', B, '', '6x', '6'); return [same(p.figures(), [40, 600, 540, 560, 500]) && p.ctx.prices[B].bid === 6, [p.figures(), p.ctx.prices[B]]]; });
await check('M9 "12." on the way to "12.5" is not rewritten under the cursor', () => { const p = pricePage(ROWS); p.type('expensesTable', A, '12.'); const kept = p.cell('expensesTable', A).innerText; p.type('expensesTable', A, '12.5'); return [kept === '12.' && p.ctx.expenses === 47.5, [kept, p.ctx.expenses]]; });

// ---- M7: one failed task of an all-zones run ----
for (const [name, message] of Object.entries(ALL)) {
    const FAILS = taskOf(name === 'all zones' ? { zone: ZONES[1] } : { labyrinth: LABYRINTHS[1] });
    await check(`M7 ${name}: at the first error every worker is ended, no task is started after it, and one error is posted`, async () => {
        const act = (w, m) => (taskOf(m) === FAILS ? w.onmessage({ data: { type: 'simulation_error', error: new Error('refused') } }) : setTimeout(() => { if (!w.ended) w.onmessage({ data: { type: 'simulation_result', simResult: 1 } }); }, 20));
        const { posted, made } = await withWorkers(act, { ...message, players: [], extra: {} });
        const started = made.length, running = made.filter((w) => !w.ended).length; await new Promise((r) => setTimeout(r, 300));
        return [posted.filter((m) => m.type === 'simulation_error').length === 1 && !posted.some((m) => /result/.test(m.type)) && made.length === started && running === 0, { posted: posted.map((m) => m.type), started, later: made.length, running }];
    });
    await check(`M7 ${name}: the bar is the mean of the tasks, a finished one counting whole`, async () => {
        const act = (w, m) => { if (taskOf(m) === FAILS) return w.onmessage({ data: { type: 'simulation_result', simResult: 1 } }); setTimeout(() => { w.onmessage({ data: { type: 'simulation_progress', progress: 0.5, zone: m.zone?.zoneHrid, difficultyTier: 0 } }); w.onmessage({ data: { type: 'simulation_result', simResult: 1 } }); }, 30); };
        const { posted } = await withWorkers(act, { ...message, players: [], extra: {} }), first = posted.find((m) => m.type === 'simulation_progress').progress;
        return [Math.abs(first - 1.5 / 40) < 1e-9 && posted.at(-1).type.startsWith('simulation_result'), { first, expected: 1.5 / 40 }];
    });
}

const PRICE_TEXT = between('const priceText = ', '\n').replace('const', 'var'); // the page's text of a price cell

// ---- M11: the expenses of a run with no consumables ----
await check('M11 a run with no food or drink used shows expenses of 0, not those of the run before', () => {
    const row = () => ({ firstElementChild: element() });
    const p = page(['showConsumablesUsed', 'marketPrice', 'setMoneyText'], { ONE_HOUR: 3600 * 1e9, prices: { [A]: { ask: 10, bid: 9, vendor: 1 } }, unitPrice: (prices, item) => prices[item].ask, itemDetailMap: { [A]: { name: 'a' } }, createRow: row, numberHtml: String, setNumberText: (e, v) => { e.textContent = String(v); } });
    p.run(PRICE_TEXT);
    const show = (used) => { p.ctx.showConsumablesUsed({ simulatedTime: 3600 * 1e9, consumablesUsed: used }, 'player1'); return [p.el('expensesSpan').textContent, p.ctx.expenses, p.el('simulationResultConsumablesUsed').children.length]; };
    const some = show({ player1: { [A]: 3 } }), none = show({});
    return [same(some, ['30', 30, 1]) && same(none, ['0', 0, 0]), { some, none }];
});

// ---- M12: the triggers of a kind an import does not carry ----
const FOOD = '/items/donut', DRINK = '/items/attack_coffee', ABILITY = '/abilities/poke', NEW = [TRIGGER(1)], OLD = [TRIGGER(2)];
const KINDS = { food: [FOOD, { food: { '/action_types/combat': [{ itemHrid: FOOD }] } }], drinks: [DRINK, { drinks: { '/action_types/combat': [{ itemHrid: DRINK }] } }], abilities: [ABILITY, { abilities: [{ abilityHrid: ABILITY, level: 1 }] }] };
// carried: the kinds an import carries, each with its new trigger. The kinds it leaves out keep the old ones; a carried kind's old triggers of other items go.
for (const carried of [['food'], ['drinks'], ['abilities'], ['food', 'drinks'], ['food', 'drinks', 'abilities']]) {
    const importSet = { player: {}, triggerMap: {} }, had = { '/items/apple': OLD, '/items/swiftness_coffee': OLD, '/abilities/scratch': OLD };
    for (const kind of carried) { Object.assign(importSet, KINDS[kind][1]); importSet.triggerMap[KINDS[kind][0]] = NEW; }
    const expected = Object.fromEntries([...Object.keys(had).filter((h, i) => !carried.includes(['food', 'drinks', 'abilities'][i])).map((h) => [h, OLD]), ...carried.map((k) => [KINDS[k][0], NEW])].sort());
    const sorted = (m) => Object.fromEntries(Object.entries(m).sort());
    await check(`M12 an import of ${carried.join(' and ')}: a Solo import and a party import keep the triggers of the kinds it leaves out, and only those`, () => {
        const p = soloPage({ triggerMap: structuredClone(had) }); solo(p, structuredClone(importSet));
        const g = page(['keptTriggers', 'mergePlayerImport'], { itemDetailMap: data('itemDetailMap'), importedTalismans: () => undefined, modeAfterImport: nothing, EMPTY_PLAYER_DATA: '{"player":{},"triggerMap":{}}' });
        const party = JSON.parse(g.ctx.mergePlayerImport(JSON.stringify({ player: {}, triggerMap: had }), JSON.stringify(importSet))).triggerMap;
        return [same(sorted(p.ctx.triggerMap), expected) && same(sorted(party), expected), { solo: Object.keys(p.ctx.triggerMap), party: Object.keys(party), expected: Object.keys(expected) }];
    });
}

// ---- M10: a house room the page does not know ----
const DOJO = '/house_rooms/dojo', GYM = '/house_rooms/gym', NEW_ROOM = '/house_rooms/no_such_room', roomField = (hrid) => `[data-house-hrid="${hrid}"]`;
const noField = (q) => q.includes('data-house-hrid') && q.includes(NEW_ROOM), rooms = { houseRoomDetailMap: data('houseRoomDetailMap') };
// The three ways in, each on a page that had the dojo at 3 and the gym at 5, with a set that names the dojo and an unknown room. load(p, houseRooms) then gives the page.
const nextPage = () => page(['updateNextPlayer', 'applyHouseRoomsToState'], {
    ...rooms, player: { houseRooms: {}, achievements: {} }, triggerMap: {}, playerDataMap: {}, achievementDetailMap: {}, setPlayerTalismans: nothing, importedTalismans: nothing, setPlayerShrineLevels: nothing, applyAbilitySlots: nothing,
    fixTriggerMap: nothing, applyLabyrinthUpgradesToState: nothing, applyGuildBuffsToState: (g) => { nextPage.after = g; }, getImportedGuildBuffs: () => 'reached', refreshAchievementStatics: nothing }, noField);
const WAYS = {
    'a Solo import': (set) => { let after; const p = soloPage({ applyGuildBuffsToState: () => { after = 'reached'; } }, noField); return [p, () => { solo(p, { player: {}, guildBuffs: {}, houseRooms: set }); return after; }]; },
    'a change of player': (set) => { const p = nextPage(); nextPage.after = null; p.ctx.playerDataMap[2] = JSON.stringify({ player: { equipment: [] }, food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] }, houseRooms: set }); return [p, () => { p.ctx.updateNextPlayer(2); return nextPage.after; }]; },
    'an equipment set': (set) => { let after; const p = setPage({ ...rooms, applyGuildBuffsToState: () => { after = 'reached'; } }, noField), saved = JSON.parse(JSON.stringify(p.ctx.getEquipmentSetFromUI())); return [p, () => { p.ctx.loadEquipmentSetIntoUI({ ...saved, houseRooms: set }); return after; }]; },
};
for (const [way, make] of Object.entries(WAYS)) {
    await check(`M10 ${way} with a room the page does not know sets the others and goes on; a room it leaves out is 0, in the field too`, () => {
        const [p, load] = make({ [NEW_ROOM]: 4, [DOJO]: 7 });
        p.ctx.player.houseRooms = { [DOJO]: 3, [GYM]: 5 }; p.el(roomField(DOJO)).value = 3; p.el(roomField(GYM)).value = 5;
        const after = load(), r = p.ctx.player.houseRooms, seen = [r[DOJO], r[GYM], NEW_ROOM in r, p.el(roomField(DOJO)).value, p.el(roomField(GYM)).value, after];
        return [same(seen, [7, 0, false, 7, '', 'reached']), seen];
    });
}

// ---- M13: the lower findings ----
const ZONE = (hrid, sortIndex, more = {}) => ({ hrid, sortIndex, maxDifficulty: 1, type: '/action_types/combat', category: '/action_categories/combat/x', combatZoneInfo: { fightInfo: { randomSpawnInfo: { maxSpawnCount: 1 } } }, ...more });
// Start pressed with these toggles and zones ticked: how often a run started, the messages shown and the state of the Stop button.
const pressStart = (...ticked) => {
    let started = 0; const alerts = [], start = element(), stop = element(); stop.style.display = 'none';
    const p = page(['zonesToSim'], { actionDetailMap: { a: ZONE('/a', 2), b: ZONE('/b', 1) }, isPlanetZone: () => true, buttonStartSimulation: start, buttonStopSimulation: stop, savePreviousPlayer: nothing, currentPlayerTabId: '1', selectedPlayers: [], i18next: { t: (k) => k },
        alert: (t) => alerts.push(t), startSimulation: () => { started++; }, document: { querySelectorAll: (q) => (q === '.player-checkbox' ? [{ checked: true, id: 'player1' }] : []) } });
    for (const id of ticked) p.el(id).checked = true;
    p.run(between('    buttonStartSimulation.addEventListener("click"', '\n    });\n')); start.on.click[0]({});
    return { started, alerts, stop: stop.style.display, zones: p.ctx.zonesToSim?.() };
};
for (const mode of ['simAllZoneToggle', 'simAllSoloToggle']) {
    await check(`M13 ${mode} with no zone ticked: no run starts, a message says why, no Stop button`, () => { const r = pressStart(mode); return [r.started === 0 && same(r.alerts, ['common:noZoneTicked']) && r.stop === 'none', r]; });
    await check(`M13 ${mode} with two zones ticked starts, with every tier in the zones' order`, () => { const r = pressStart(mode, '/a', '/b'); return [r.started === 1 && r.alerts.length === 0 && same(r.zones, ['/b', '/b', '/a', '/a'].map((zoneHrid, i) => ({ zoneHrid, difficultyTier: i % 2 }))), r]; });
}
await check('M13 control: one zone, and all labyrinths, start with no zone ticked', () => { const one = pressStart(), all = pressStart('simAllZoneToggle', 'simAllLabyrinthsToggle'); return [one.started === 1 && all.started === 1, { one, all }]; });

const { priceDrops } = await import(src('typedDropPrices.mjs')), { unitPrice } = await import(src('unitPrice.mjs')), { setNumberText, numberHtml } = await import(src('numberFormat.js'));
// The money figures of one result (3 of A dropped, 2 of B used) with this price list: the spans, the table rows and the all-zones cells.
const money = (prices) => {
    const row = () => ({ firstElementChild: element() }), drops = new Map([[A, 3]]);
    const p = page(['showKills', 'showConsumablesUsed', 'getDropProfit', 'updateAllSimsModal', 'marketPrice', 'setMoneyText'], { prices, priceDrops, unitPrice, setNumberText, numberHtml, ONE_HOUR: 3600 * 1e9, ONE_SECOND: 1e9, createRow: row, showElement: nothing, alignNumbers: nothing, renderUnpricedDrops: nothing,
        itemDetailMap: { [A]: { name: 'a' }, [B]: { name: 'b' } }, calcDropMaps: () => ({ totalDropMap: drops, noRngTotalDropMap: drops }), loadTypedDropPrices: () => ({}), CHART_ONLY_KEYS: new Set(['ProfitPerDay']), mapKey: String });
    p.run(between("const NO_FIGURE = ", '\n').replace('const', 'var')); p.run(PRICE_TEXT);
    const result = { simulatedTime: 3600 * 1e9, encounters: 1, deaths: {}, debuffOnLevelGap: { player1: 0 }, consumablesUsed: { player1: { [B]: 2 } } };
    p.ctx.showKills(result, 'player1'); p.ctx.showConsumablesUsed(result, 'player1');
    p.run(between('    window.profit = window.revenue - window.expenses;', "'noRngProfitPreview'), window.noRngProfit);\n"));
    p.ctx.getDropProfit(result, 'player1');
    const body = element(); p.el('allZonesData').getElementsByTagName = () => [body];
    p.ctx.updateAllSimsModal([{ ZoneName: 'z', DifficultyTier: 0, Player: 'player1', noRngRevenue: result.noRngRevenue, expenses: result.expenses, noRngProfit: result.noRngProfit }]);
    const cells = (id) => [...p.el(`#${id} > tbody`).innerHTML.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]*>/g, '')).slice(1);
    return { spans: ['revenueSpan', 'noRngRevenueSpan', 'expensesSpan', 'profitSpan', 'profitPreview', 'noRngProfitSpan', 'noRngProfitPreview'].map((id) => p.el(id).textContent), rows: ['revenueTable', 'noRngRevenueTable', 'expensesTable'].map(cells), all: body.children[0].children.slice(3).map((c) => c.textContent) };
};
await check('M13 no price list: every money figure is a dash, never minus the item counts, and the amounts stay', () => { const m = money(undefined); return [m.spans.every((t) => t === '—') && same(m.rows, [['', '3', '—'], ['', '3', '—'], ['', '2', '—']]) && same(m.all, ['—', '—', '—']), m]; });
await check('M13 control: with a price list the figures are the sums', () => { const m = money({ [A]: { ask: 10, bid: 10, vendor: 10 }, [B]: { ask: 5, bid: 5, vendor: 5 } }); return [same(m.spans, ['30', '30', '10', '20', '20', '20', '20']) && same(m.rows, [['10', '3', '30'], ['10', '3', '30'], ['5', '2', '10']]) && same(m.all, ['30', '10', '20']), m]; });
await check('M13 the chart has no dot for a map with no profit figure, and keeps the others', async () => {
    const { pointsFor } = await import(src('xpChart.mjs')), rowOf = (ZoneName, ProfitPerDay) => ({ ZoneName, DifficultyTier: 0, Player: 'player1', TotalExperience: 5, Deaths: 0, ProfitPerDay });
    const dots = pointsFor([rowOf('/a', NaN), rowOf('/b', -4)]).map((d) => d.zone); return [same(dots, ['/b']), dots];
});

await check('M13 the wipe list holds the shown result only: a change redraws once, from the last one', () => {
    const drawn = [], p = page(['renderWipeEvents'], { renderSelectedWipeEvent: (i, r) => drawn.push(r.name) });
    for (const name of ['first', 'second']) p.ctx.renderWipeEvents({ name, wipeEvents: [{ wave: 1 }] });
    drawn.length = 0; const list = p.el('wipeEventSelector'); for (const f of [...(list.on.change ?? []), list.onchange].filter(Boolean)) f();
    return [same(drawn, ['second']), drawn];
});

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const input of ['#selectDrink_0', '#selectDrink_2', '#selectAbility_0', '#selectAbility_4', '#inputAbilityLevel_0', '#inputAbilityLevel_4', '#personalBuffsByPlayerBox', 'input[name="personalBuffsMode"]', '#houseRoomsList']) {
    await check(`M13 Combat Stats is redrawn when ${input} changes${input === '#houseRoomsList' ? ' (control)' : ''}`, () => {
        let redrawn = 0; const on = {}, p = page(['initCombatStatsRefresh'], { LabyrinthSupplyItems: {}, updateCombatStatsUI: () => { redrawn++; }, document: { addEventListener: (type, f) => { on[type] = f; } } });
        p.run(between('const combatStatsBuffInputs = [', '].join(", ");')); p.ctx.initCombatStatsRefresh();
        on.change({ target: { closest: (q) => (q.split(', ').includes(input) ? {} : null) } });
        const there = html.includes(input[0] === '#' ? `id="${input.slice(1)}"` : 'name="personalBuffsMode"');
        return [redrawn === 1 && there, { redrawn, there }];
    });
}

// ---- Whose results are shown: the open tab's player when they were in the run, else the first one who was ----
const shownFor = (tab, ran) => {
    const drawn = [], show = Object.fromEntries(['showKills', 'showDeaths', 'showExperienceGained', 'showConsumablesUsed', 'showHpSpent', 'showManaUsed', 'showHitpointsGained', 'showManapointsGained', 'showDamageDone', 'showDamageTaken'].map((f) => [f, (r, who) => drawn.push(who)]));
    const p = page(['showSimulationResult'], { ...show, currentSimResults: {}, selectedPlayers: ran, currentPlayerTabId: String(tab), renderWipeEvents: nothing, setMoneyText: nothing, renderUnpricedDrops: nothing, alignNumbers: nothing, renderCombatCharts: nothing });
    for (let i = 1; i <= 5; i++) p.el(`player${i}-tab`).textContent = ` Name ${i} `;
    p.ctx.showSimulationResult({ dropRateMultiplier: Object.fromEntries(ran.map((i) => ['player' + i, 1])) });
    return { drawn: [...new Set(drawn)], parts: drawn.length, named: p.el('simulationResultPlayer').textContent };
};
for (const [what, tab, ran, who] of [['the open tab is player 1, not ticked, and 2 and 3 ran', 1, [2, 3], 2], ['the open tab is player 4, not ticked, and 3 and 5 ran', 4, [3, 5], 3], ['control: the open tab ran', 3, [2, 3], 3], ['control: the open tab is not ticked and player 1 ran', 2, [1, 3], 1]]) {
    await check(`shown player, ${what}: every part shows player ${who}, and the title names them`, () => { const r = shownFor(tab, ran); return [same(r.drawn, ['player' + who]) && r.parts === 10 && r.named === `: Name ${who}`, r]; });
}
await check('shown player: the title has the place for the name', () => html.includes('id="simulationResultPlayer"'));

// ---- Guild shrine levels of the setup loaded: every field of the list, the skilling ones too ----
const shrineMap = data('guildBuffDetailMap'), shrines = Object.keys(shrineMap);
const loadShrines = (...setups) => {
    const p = page(['applyGuildBuffsToState'], { guildBuffDetailMap: shrineMap, player: { guildBuffs: {} } });
    for (const s of setups) p.ctx.applyGuildBuffsToState(s);
    return { state: { ...p.ctx.player.guildBuffs }, fields: Object.fromEntries(shrines.map((h) => [h, p.el(`[data-guild-buff-hrid="${h}"]`).value])) };
};
const everyShrine = Object.fromEntries(shrines.map((h, i) => [h, i + 1]));
await check('shrines: the data has combat and skilling ones', () => [true, false].every((c) => shrines.some((h) => shrineMap[h].isCombat === c)));
await check('shrines: a setup with a level of every shrine fills every field and the state', () => { const r = loadShrines(everyShrine); return [shrines.every((h) => r.state[h] === everyShrine[h] && r.fields[h] === everyShrine[h]), r]; });
await check('shrines: a setup with no level, loaded after it, leaves none in the fields or the state', () => { const r = loadShrines(everyShrine, {}); return [shrines.every((h) => r.state[h] === 0 && r.fields[h] === ''), r]; });

console.log(fails ? `FAIL ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
