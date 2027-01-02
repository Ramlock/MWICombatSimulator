// Test: the What-if window's logic (src/whatif/panel.mjs) and its strings. The window shows the result's own fields
// (per-user gain and error, cost with "≤" for an upper bound, payback, running spend), applies a row's ops to the page's
// slots (naming a player the page lacks instead of applying), lists where the page's setup differs from the search's,
// and every string it uses exists in English, Portuguese and Chinese.
// Usage: node tools/test/run-tests.mjs whatif-panel.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (p) => import(pathToFileURL(path.join(root, p)).href);
const panel = await imp('src/whatif/panel.mjs');
const { whyLeftOut } = await imp('src/whatif/leftOutWhy.mjs');
const { applyOps } = await imp('src/whatif/applyOps.mjs');
const variants = await imp('tools/whatif/variants.mjs');
const M = await imp('src/marketplace.mjs');
const { formatNumber } = await imp('src/numberFormat.js');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const locales = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(read(`locales/${l}/common.json`)).whatIf]));

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const lookup = (o, key) => key.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
const used = new Set();
const t = (key, params = {}) => { used.add(key); const s = lookup(locales.en, key); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k])) : '#' + key; };

// Table helpers: the steps and Each change alone tables are told from the best-foods tables and the confirmation table by class.
const tablesOf = (h) => [...h.matchAll(/<table([^>]*)>([^]*?)<\/table>/g)].filter((m) => !/whatif-best-table|whatif-confirm|whatif-list/.test(m[1])).map((m) => m[2]);
const confOf = (h) => [...h.matchAll(/<table([^>]*whatif-confirm[^>]*)>([^]*?)<\/table>/g)].map((m) => m[2])[0];
const bestOf = (h, kind) => [...h.matchAll(/<table([^>]*)data-best="(\w+)"([^>]*)>([^]*?)<\/table>/g)].filter((m) => m[2] === kind).map((m) => m[4])[0];
// A span as the page shows it: its exact number, or (a margin, data-scale) the number written in its unit rounded up.
const nums = (s) => s.replace(/<span data-num="([^"]+)"([^>]*)>[^<]*<\/span>/g, (_, n, rest) => { const sc = rest.match(/data-scale="([^"]+)"/); return sc ? formatNumber(n, { scale: Number(sc[1]), up: true, decimals: Number(rest.match(/data-dec="([^"]+)"/)?.[1] ?? 0), iso: false }) : n; });
// A change "from -> to" is drawn as three spans; read as text it is "from → to". A help mark's sentence is its data-tip (tipsIn puts it into the text).
const arrows = (s) => s.replace(/<span class="whatif-arrow">→<\/span>/g, ' → ');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const tipsIn = (s) => s.replace(/<span class="whatif-help"[^>]*data-tip="([^"]*)"[^>]*>\?<\/span>/g, (_, tip) => ' ' + unesc(tip));
const txt = (s) => arrows(nums(s)).replace(/<br>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<');
const txtTips = (s) => txt(tipsIn(s));
// The head cells' text without their help marks.
// The fold line (the one line of a detail list: heading, count chip, help mark, toggle) that holds the toggle of the list `id`.
const foldOf = (h, id) => [...h.matchAll(/<div class="whatif-fold-line">([^]*?)<\/div>/g)].map((m) => m[1]).find((x) => x.includes(`data-whatif-more="${id}"`));
// A stage table (renderParts) as rows: the row's state class and kind, and its cells as text (the state chip's text, key and title apart).
const partRows = (h) => [...h.matchAll(/<tr class="whatif-part whatif-part-(\w+)(?: whatif-part-race)?" data-kind="(\w+)" data-state="(\w+)">([^]*?)<\/tr>/g)].map((m) => {
    const cells = [...m[4].matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((c) => c[1]);
    const chip = cells[2].match(/<span class="whatif-chip whatif-st-(\w+)"(?: title="([^"]*)")?>([^<]*)<\/span>/);
    return { cls: m[1], kind: m[2], state: m[3], mark: cells[0], label: txt(cells[1].replace(/<span class="whatif-help"[^>]*>\?<\/span>/g, '')), tip: (cells[1].match(/data-tip="([^"]*)"/) || [])[1], stKey: chip[1], st: chip[3], stTip: unesc(chip[2] || ''),
        round: txt(cells[3]), runs: txt(cells[4]), hours: txt(cells[5]), cont: txt(cells[6]), paused: txt(cells[7]), dropped: txt(cells[8]), pct: cells[9], detail: cells[10], btns: cells[11], html: m[0] };
});
// The rows of a detail list's table (its id), each as its cells' text; its head cells.
const listTb = (h, id) => (h.match(new RegExp(`<table[^>]*id="${id}"[^>]*>([^]*?)</table>`)) || [])[1];
const listRows = (h, id) => { const m = listTb(h, id); return m ? [...m.slice(m.indexOf('<tbody')).matchAll(/<tr>([^]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((c) => txt(c[1]))) : []; };
const headsOf = (tb) => [...tb.slice(tb.indexOf('<thead>'), tb.indexOf('</thead>')).matchAll(/<th[^>]*>([^]*?)<\/th>/g)].map((m) => m[1].replace(/<span class="whatif-help"[^>]*>\?<\/span>/g, '').replace(/<[^>]+>/g, ''));
const bodyRows = (tb) => tb ? [...tb.slice(tb.indexOf('<tbody')).matchAll(/<tr([^>]*)>([^]*?)<\/tr>/g)].filter((m) => !/whatif-group/.test(m[1])).map((m) => [...m[2].matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((c) => txtTips(c[1]))) : [];

// A generic party of two, in the page's slot format (ability levels are strings on the page).
const setup = (ring) => ({
    player: { staminaLevel: 50, intelligenceLevel: 50, attackLevel: 50, meleeLevel: 1, defenseLevel: 50, rangedLevel: 1, magicLevel: 60,
        equipment: [{ itemLocationHrid: '/item_locations/ring', itemHrid: '/items/ring_of_rare_find', enhancementLevel: ring }] },
    food: { '/action_types/combat': [{ itemHrid: '/items/apple' }, { itemHrid: '' }] },
    drinks: { '/action_types/combat': [{ itemHrid: '/items/coffee' }] },
    abilities: [{ abilityHrid: '/abilities/heal', level: '20' }, { abilityHrid: '/abilities/fireball', level: '30' }],
    triggerMap: {}, houseRooms: { '/house_rooms/dojo': 3, '/house_rooms/gym': 0 }, zone: '/actions/combat/fly', simulationTime: '100',
});
const slots = [{ id: '1', name: 'Alpha', json: JSON.stringify(setup(5)) }, { id: '2', name: 'Beta', json: JSON.stringify(setup(2)) }];

check('variants.mjs re-exports the shared applyOps', variants.applyOps === applyOps);

// The guild's shrine levels the window fills its empty shrine fields from: the highest across the ticked slots that carry them; none -> null.
{
    const lv = (o) => JSON.stringify({ player: {}, guildShrineLevels: o });
    check('shrineLevelsFromSlots: no slot carries guildShrineLevels -> null', panel.shrineLevelsFromSlots([JSON.stringify({ player: {} }), '{}', 'not json']) === null);
    check('shrineLevelsFromSlots: one slot (Tempo 5, the others 0) -> its levels', JSON.stringify(panel.shrineLevelsFromSlots([lv({ force: 0, tempo: 5, spirit: 0, rarity: 0, scholar: 0 })])) === JSON.stringify({ force: 0, tempo: 5, spirit: 0, rarity: 0, scholar: 0 }));
    check('shrineLevelsFromSlots: two slots -> the highest per shrine; objects as well as strings; bad values skipped', JSON.stringify(panel.shrineLevelsFromSlots([lv({ force: 2, tempo: 5 }), { guildShrineLevels: { force: 4, tempo: 1, spirit: -1, rarity: 'x' } }])) === JSON.stringify({ force: 4, tempo: 5 }));
}
// Which players the window ticks when it opens: a slot that holds a character (slotHasData).
{
    const empty = { player: { attackLevel: 1, magicLevel: 1, meleeLevel: 1, rangedLevel: 1, defenseLevel: 1, staminaLevel: 1, intelligenceLevel: 1, equipment: [] }, food: { '/action_types/combat': [{ itemHrid: '' }, { itemHrid: '' }, { itemHrid: '' }] }, drinks: { '/action_types/combat': [{ itemHrid: '' }, { itemHrid: '' }, { itemHrid: '' }] }, abilities: [0, 1, 2, 3, 4].map(() => ({ abilityHrid: '', level: '1' })), triggerMap: {}, zone: '/actions/combat/fly', simulationTime: '100', houseRooms: { '/house_rooms/dojo': 0 } };
    const w = (f) => { const o = structuredClone(empty); f(o); return JSON.stringify(o); };
    check('slotHasData: the empty player (as the page keeps it) holds none', panel.slotHasData(JSON.stringify(empty)) === false);
    check('slotHasData: a zone, a simulation time, house rooms, a name or triggers alone hold none', panel.slotHasData(w((o) => { o.zone = '/actions/combat/smelly_planet'; o.simulationTime = '24'; o.houseRooms['/house_rooms/dojo'] = 3; o.name = 'Player 1'; o.triggerMap = { '/abilities/x': [] }; })) === false);
    check('slotHasData: a skill level above 1, a piece of equipment, a food, a drink or an ability each hold one', [
        w((o) => { o.player.staminaLevel = 2; }),
        w((o) => { o.player.equipment.push({ itemLocationHrid: '/item_locations/head', itemHrid: '/items/x', enhancementLevel: 0 }); }),
        w((o) => { o.food['/action_types/combat'][1].itemHrid = '/items/apple'; }),
        w((o) => { o.drinks['/action_types/combat'][0].itemHrid = '/items/x_coffee'; }),
        w((o) => { o.abilities[2].abilityHrid = '/abilities/x'; }),
    ].every(panel.slotHasData));
    check('slotHasData: bad JSON and nothing hold none', !panel.slotHasData('{') && !panel.slotHasData(undefined) && !panel.slotHasData('null'));
}

// The window's ticks across opens (openTicks): the first open ticks the slots holding a character; a later one keeps the window's ticks as left.
{
    const first = panel.openTicks([true, false, true, false, false], null);
    check('openTicks: the first open ticks only the slots that hold a character', first.ticked.join() === '1,3' && first.hadData.join() === '1,3');
    const none = panel.openTicks([false, false, false, false, false], null);
    check('openTicks: the first open with no slot holding a character ticks the first player', none.ticked.join() === '1' && none.hadData.join() === '');
    check('openTicks: with no tab at all nothing is ticked', panel.openTicks([], null).ticked.join() === '');
    check('openTicks: a reopen after the first player was unticked keeps it unticked', panel.openTicks([false, false, false, false, false], { ticked: [], hadData: [] }).ticked.join() === '');
    const left = { ticked: ['3', '5'], hadData: ['1', '3'] }; // the window was left with slot 1 unticked and the empty slot 5 ticked
    check('openTicks: a reopen keeps the ticks as the window was left, an untick and a tick of an empty slot alike', panel.openTicks([true, false, true, false, false], left).ticked.join() === '3,5');
    const imported = panel.openTicks([true, false, true, true, false], left);
    check('openTicks: a slot that came to hold a character since the last open (a new import) starts ticked; one that held one keeps its tick as left', imported.ticked.join() === '3,4,5' && imported.hadData.join() === '1,3,4');
    const cleared = panel.openTicks([true, false, false, false, false], { ticked: ['1', '3', '5'], hadData: ['1', '3'] });
    check('openTicks: a ticked slot that held a character and holds none now (cleared) is unticked; a hand tick of a slot that never held one stays', cleared.ticked.join() === '1,5' && cleared.hadData.join() === '1');
    check('openTicks: a cleared slot that comes to hold a character again is ticked again', panel.openTicks([true, false, true, false, false], cleared).ticked.join() === '1,3,5');
    check('openTicks: a three-tab page drops the ticks of tabs it no longer has', panel.openTicks([true, false, true], left).ticked.join() === '3');
}

// A budget box nobody typed in starts at the kept export's liquid Coin (budgetDefault); no export, or one with no coin (a party export), is empty (no limit).
{
    const kept = panel.parseExport(JSON.stringify({ coin: 1234.7, inventory: [], learnedAbilities: [] }));
    check('parseExport keeps the export\'s coin', kept.ok && kept.data.coin === 1234.7);
    check('budgetDefault: a kept export with coin gives that coin as a whole number', panel.budgetDefault(kept.data) === '1234');
    check('budgetDefault: no kept export gives an empty box', panel.budgetDefault(null) === '');
    check('budgetDefault: a kept coin of 0 gives an empty box (0 would read as no limit) and noCoinHeld says no Coin is held; a coin above 0 or none does not', panel.budgetDefault({ coin: 0, inventory: [] }) === '' && panel.noCoinHeld({ coin: 0, inventory: [] }) === true && panel.noCoinHeld(kept.data) === false && panel.noCoinHeld({ inventory: [] }) === false && panel.noCoinHeld(null) === false);
    check('budgetDefault: a kept export without coin gives an empty box', panel.budgetDefault({ inventory: [], learnedAbilities: [] }) === '' && panel.budgetDefault({ coin: 'x', inventory: [] }) === '');
}

{
    const body = panel.searchBody({ slots, goal: 'profit', budgets: { Alpha: 1e6, Beta: 0 }, levers: ['equip', 'houses'], zone: '/actions/combat/x', tier: '4' });
    check('search body: setups carry the tab names', body.setups.map((s) => s.name).join() === 'Alpha,Beta');
    check('search body: players, goal, budgets, levers as given', body.players.join() === 'Alpha,Beta' && body.goal === 'profit' && body.budgets.Alpha === 1e6 && body.budgets.Beta === 0 && body.levers.join() === 'equip,houses');
    check('search body: zone and tier as options, tier a number', body.options.zone === '/actions/combat/x' && body.options.tier === 4);
    check('search body: the slot JSON is sent as it is', body.setups[0].player.equipment[0].enhancementLevel === 5 && body.setups[0].zone === '/actions/combat/fly');
}

// The market snapshot: fetched when a search starts (the fetch injected, no network), sent as it came, none on failure.
const snapshot = { marketData: { '/items/apple': { 0: { a: 10, b: 9 } } }, timestamp: 1700000000 };
const answer = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });
{
    const params = { slots, goal: 'profit', budgets: { Alpha: 1, Beta: 0 }, levers: ['equip'], zone: '/actions/combat/x', tier: 2 };
    const r = await panel.searchRequest(params, async () => snapshot);
    check('search request: the snapshot rides in options.marketplace, as it came', JSON.stringify(r.body?.options.marketplace) === JSON.stringify(snapshot) && r.body.options.tier === 2 && r.body.setups.length === 2);
    const bad = await panel.searchRequest(params, async () => { throw new Error('offline'); });
    check('search request: a failed fetch gives an error and no body (no search)', bad.error === 'offline' && !bad.body);
    const empty = await panel.searchRequest(params, async () => ({ marketData: {} }));
    check('search request: an answer with no timestamp gives an error and no body', !!empty.error && !empty.body);
    check('search body: no marketplace, no options.marketplace', !('marketplace' in panel.searchBody(params).options));
    const urls = [];
    const got = await M.fetchMarketplace(async (u) => { urls.push(u); return answer(snapshot); });
    check('fetchMarketplace: the international server, the body parsed', got.timestamp === 1700000000 && urls.length === 1 && urls[0] === M.MARKETPLACE_URLS[0]);
    urls.length = 0;
    const cn = await M.fetchMarketplace(async (u) => { urls.push(u); if (urls.length === 1) throw new Error('down'); return answer(snapshot); });
    check('fetchMarketplace: the CN server when the first fetch throws', cn.timestamp === 1700000000 && urls[1] === M.MARKETPLACE_URLS[1]);
    const rejects = async (f) => { try { await f(); return false; } catch { return true; } };
    check('fetchMarketplace: an HTTP error or a body without a snapshot throws', await rejects(() => M.fetchMarketplace(async () => answer({}, false, 503))) && await rejects(() => M.fetchMarketplace(async () => answer({ marketData: {} }))));
    check('page: Get Prices and the window share fetchMarketplace', (read('src/main.js').match(/fetchMarketplace\(\)/g) || []).length === 2 && !read('src/main.js').includes('game_data/marketplace.json'));
}

{
    const ops = [{ op: 'enhance', player: 'Beta', slot: 'ring', delta: 1 }, { op: 'abilityLevel', player: 'Beta', index: 1, delta: 2 }, { op: 'house', player: 'Beta', room: '/house_rooms/gym', delta: 1 }];
    const out = panel.applyToSlots(slots, ops);
    const beta = JSON.parse(out.slots['2']);
    check('apply: only the slot an op names is written', Object.keys(out.slots).join() === '2');
    check('apply: enhance, ability level (from a string), house room', beta.player.equipment[0].enhancementLevel === 3 && beta.abilities[1].level === 32 && beta.houseRooms['/house_rooms/gym'] === 1);
    check('apply: the slot keeps its format (no name key, other keys kept)', !('name' in beta) && beta.zone === '/actions/combat/fly' && beta.simulationTime === '100');
    check('apply: the input slots are not changed', JSON.parse(slots[1].json).player.equipment[0].enhancementLevel === 2);
    const miss = panel.applyToSlots(slots, [...ops, { op: 'enhance', player: 'Gamma', slot: 'ring', delta: 1 }]);
    check('apply: a player the page lacks is named and nothing is applied', miss.missing?.join() === 'Gamma' && !miss.slots);
}

const result = {
    goal: 'profit', budgets: { Alpha: 5e7, Beta: 2e7 },
    setups: [{ ...setup(5), name: 'Alpha' }, { ...setup(2), name: 'Beta' }],
    steps: [
        { id: 'a', player: 'Alpha', desc: 'Ring +5 → +6', gain: 3000, se: 600, gainPerUser: 1500, sePerUser: 300, cost: 1e6, payback: 333.3, accepted: true, runningSpend: { Alpha: 1e6, Beta: 0 }, ops: [{ op: 'enhance', player: 'Alpha', slot: 'ring', delta: 1 }] },
        { id: 'b', player: 'Beta', desc: 'Fireball 30 → 31 <books>', gain: 2000, se: 500, gainPerUser: 1000, sePerUser: 250, cost: 4e5, costBound: 'upper', payback: 200, accepted: true, runningSpend: { Alpha: 1e6, Beta: 4e5 }, ops: [{ op: 'abilityLevel', player: 'Beta', index: 1, delta: 1 }] },
        { id: 'c', player: 'Beta', desc: 'Gym 0 → 1', gain: 1000, se: 400, gainPerUser: 500, sePerUser: 200, cost: 2e5, payback: 200, accepted: true, runningSpend: { Alpha: 1e6, Beta: 6e5 }, ops: [{ op: 'house', player: 'Beta', room: '/house_rooms/gym', delta: 1 }] },
    ],
    confirmation: { gain: 5800, se: 900, gainPerUser: 2900, sePerUser: 450, cost: 1.6e6, payback: 275.9 },
    singles: [
        { id: 'a', player: 'Alpha', desc: 'Ring +5 → +6', lastStage: '8x300', gain: 3000, se: 600, gainPerUser: 1500, sePerUser: 300, cost: 1e6, payback: 333.3, costPath: 'market', accepted: true, ops: [{ op: 'enhance', player: 'Alpha', slot: 'ring', delta: 1 }] },
        { id: 'd', player: 'Alpha', desc: 'Food 2 → cake', lastStage: '4x50', gain: -100, se: 900, gainPerUser: -50, sePerUser: 450, cost: 0, payback: null, costPath: 'loadout', accepted: false, ops: [{ op: 'food', player: 'Alpha', index: 1, item: '/items/cake' }] },
    ],
    apart: [{ id: 'e', player: 'Beta', desc: 'Beta Some token item', note: 'no seller' }],
    overBudget: [{ id: 'f', player: 'Beta', desc: 'Big staff +10', cost: 7e9, costPath: 'market' }, { id: 'g', player: 'Alpha', desc: 'Fireball 30 → 40 <books>', cost: 3e8, costBound: 'upper', costPath: 'books' }],
    options: { zone: '/actions/combat/x', pricesTimestamp: 1700000000, pricesSource: 'snapshot' },
};

{
    const html = panel.renderResult(result, t);
    check('result: the party gain per user and its error show in the first two gain columns (an older result: the buyer\'s two are dashes)', html.includes('data-num="1500"') && html.includes('data-num="300"') && !html.includes('data-num="3000"'));
    check('result: "≤" on an upper-bound cost and its payback', /≤ <span data-num="400000"/.test(html) && /≤ 7 months/.test(html));
    const far = panel.renderResult({ ...result, steps: result.steps.map((s) => (s.id === 'b' ? { ...s, payback: 4000 } : s)) }, t);
    check('result: an upper-bound payback past 5 years reads "over 5 years" with no "≤"', far.includes('over 5 years') && !far.includes('≤ over'), far.match(/.{30}over 5 years/)?.[0]);
    check('result: no running spend per player, no Spent columns', !html.includes('Spent') && !html.includes('data-num="600000"'));
    check('result: Apply on each step, "Apply 1 to n" from step 2', html.includes('data-whatif-apply="steps:1"') && html.includes('Apply 1 to 3') && html.includes('data-whatif-apply="steps:3"'));
    check('result: a single the rule does not accept is grey', /<tr class="whatif-weak"><td>Alpha<\/td><td class="chg"><span class="whatif-from">Food 2<\/span><span class="whatif-arrow">→<\/span><span class="whatif-to">cake<\/span>/.test(html));
    check('result: grey singles sit collapsed in a hidden body behind one toggle with their count', /<tbody class="whatif-more" id="whatIfMoreSingles" hidden><tr class="whatif-group" data-group="notAccepted">[^]*?<\/tr><tr class="whatif-weak"><td>Alpha<\/td><td class="chg"><span class="whatif-from">Food 2<\/span>/.test(html) &&
        !/<tbody><tr[^]*Food 2[^]*<\/tbody><tbody class="whatif-more"/.test(html) && (html.match(/data-whatif-more="whatIfMoreSingles"/g) || []).length === 1);
    check('result: "Each change alone" starts collapsed: its heading with the count chip N and its note behind a help mark, one Show toggle, the whole table (its grey rows and their toggle too) inside one hidden body', (() => { const i = html.indexOf('whatIfEachChange'), n = result.singles.length; const fold = html.slice(html.indexOf('Each change alone'), html.indexOf('data-whatif-more="whatIfEachChange"')); return html.indexOf('Each change alone') > 0 && html.indexOf('Each change alone') < html.indexOf('data-whatif-more="whatIfEachChange"') && fold.includes(`whatif-chip-n"><span data-num="${n}"`) && fold.includes('data-tip="' + locales.en.result.singlesNote) && html.includes('data-whatif-more="whatIfEachChange" data-show="Show" data-hide="Hide">Show</button>') && /<div class="whatif-more" id="whatIfEachChange" hidden><table/.test(html) && html.indexOf('whatIfMoreSingles') > html.indexOf('<div class="whatif-more" id="whatIfEachChange"') && html.indexOf('</div>', html.indexOf('data-whatif-more="whatIfMoreSingles"')) > 0 && html.indexOf('data-whatif-more="whatIfMoreSingles"') < html.indexOf('</div>', html.indexOf('data-whatif-more="whatIfMoreSingles"')) && i > 0; })());
    // What the rows are measured against: core.mjs gives singleRows the base with the chosen foods and drinks in it, so the help says that, in each language.
    check('result: the help of "Each change alone" says the rows are on top of the best foods and drinks', /result\.singles, notShown: result\.singlesNotShown \} = singleRows\(cands, baseOps,/.test(read('tools/whatif/core.mjs')) &&
        locales.en.result.singlesNote.includes('on top of the best foods and drinks') && locales.pt.result.singlesNote.includes('em cima das melhores comidas e bebidas') && locales.zh.result.singlesNote.includes('在最佳食物和饮料的基础上')
        && locales.en.result.singlesNote.includes('in a dungeon, the ability loadouts chosen') && locales.pt.result.singlesNote.includes('em uma masmorra, dos loadouts de técnicas escolhidos') && locales.zh.result.singlesNote.includes('在地下城中还包括已选的技能组合'),
        ['en', 'pt', 'zh'].map((l) => locales[l].result.singlesNote).join(' | '));
    check('result: the cost path cell wraps (its chip in a wrap cell, the price path in the shown language)', /<td class="wrap"><span class="whatif-chip[^"]*"[^>]*>buy<\/span><\/td>/.test(html));
    check('result: unknown costs listed apart', /<table[^>]*id="whatIfApart"[^>]*>[^]*<tr><td>Beta<\/td><td>Some token item<\/td><td><span class="whatif-chip">no seller<\/span><\/td><\/tr>/.test(html));
    check('result: an older confirmation shows the party gain, the saved cost and payback', html.includes('data-num="2900"') && html.includes('data-num="450"') && html.includes('≤ 10 months'));
    check('result: no spent-of-budget line', !html.includes('Spent of budget') && !html.includes('data-num="50000000"'));
    check('result: text is escaped', html.includes('&lt;books&gt;') && !html.includes('<books>'));
    check('result: no payback shows a dash, never NaN', !html.includes('NaN') && !html.includes('undefined'));
    check('result: the upper-bound note is shown', html.includes(locales.en.result.upperNote.slice(0, 20)));
    check('result: priced over-budget changes listed in their own group with player and cost, "≤" on an upper bound', html.includes(locales.en.result.overBudget) && html.includes('<tr><td>Beta</td><td>Big staff +10</td><td class="num"><span data-num="7000000000"') && /<tr><td>Alpha<\/td><td><span class="whatif-from">Fireball 30<\/span><span class="whatif-arrow">→<\/span><span class="whatif-to">40 &lt;books&gt;<\/span><\/td><td class="num">≤ <span data-num="300000000"/.test(html));
    check('result: the over-budget group is apart from the unknown-cost list and not in the ranked tables', html.indexOf(locales.en.result.overBudget) < html.indexOf(locales.en.result.apart) && !html.includes('data-whatif-apply="over'));
    const at = (1700000000 + 3 * 86400 + 5 * 3600) * 1000;
    check('result: a snapshot 3 days old shows its time and age, in the warning colour', /<span data-prices-stale><span class="whatif-chip whatif-chip-warn" title="Prices: market snapshot of 2023-11-14 22:13 UTC \(3 days old/.test(panel.renderResult(result, t, at)));
    const snapAt = (s) => (1700000000 + s) * 1000;
    check('prices row: a snapshot 1 hour old shows no row', !panel.renderResult(result, t, snapAt(3600)).includes('Prices:') && panel.pricesLine(result, t, snapAt(3600)) === '' && !panel.renderResult(result, t, snapAt(0)).includes('Prices:'));
    check('prices row: 23 h 59 min 59 s is still no row, exactly 24 hours shows it in amber (the same warning class the page colours)', !panel.renderResult(result, t, snapAt(86399)).includes('Prices:') && /<span data-prices-stale><span class="whatif-chip whatif-chip-warn" title="Prices: market snapshot of 2023-11-14 22:13 UTC \(1 day old when shown\)\./.test(panel.renderResult(result, t, snapAt(86400))));
    const committed = { ...result, options: { pricesTimestamp: 1700000000, pricesSource: 'committed' } };
    check('prices row: the simulator\'s own saved snapshot is always shown, in amber, even 1 hour old', /<span data-prices-stale><span class="whatif-chip whatif-chip-warn" title="Prices: the simulator's own saved snapshot of 2023-11-14 22:13 UTC \(1 hour old\), not the market of now\./.test(panel.renderResult(committed, t, snapAt(3600))) && panel.renderResult(committed, t, at).includes("simulator's own saved snapshot of 2023-11-14 22:13 UTC (3 days old)"));
    check('result: ages in hours and minutes', panel.age(7200, t) === '2 hours' && panel.age(59, t) === '0 minutes' && panel.age(-5, t) === '0 minutes');
    check('result: no price time, no price line', !panel.renderResult({ ...result, options: {} }, t).includes('Prices:'));
    {   // Row 174: the enhancement steps the best-in-slot rule left out (result.notBestInSlot) show in the same left-out chips and lists, with the reason "not best in slot".
        const nbRows = [{ id: 'nb1', player: 'Alpha', slot: 'main_hand', desc: 'Alpha Old staff +5 → +8', from: { item: '/items/old_staff', level: 5 }, to: { item: '/items/old_staff', level: 8 }, reason: 95 }, { id: 'nb2', player: 'Beta', slot: 'body', desc: 'Beta Old robe +3 → +5', from: { item: '/items/old_robe', level: 3 }, to: { item: '/items/old_robe', level: 5 }, reason: 95 }];
        const nb = panel.renderResult({ ...result, notBestInSlot: nbRows }, t), nbList = nb.slice(nb.indexOf('id="whatIfNotBestInSlot"'));
        check('not best in slot: a left-out chip "2 not best in slot" beside the over-budget one, opening its list under See details', /<button type="button" class="whatif-chip whatif-chip-warn" data-left-out="notBestInSlot" data-whatif-more="whatIfNotBestInSlot whatIfDetails"[^>]*>2 not best in slot<\/button>/.test(nb) && nb.includes('data-left-out="overBudget"'), (nb.match(/data-left-out="[^"]*"[^>]*>[^<]*/g) || []).join(' | '));
        check('not best in slot: its list (heading, count, Player and Change) holds each step, closed', nb.includes('>' + locales.en.result.notBestInSlot + '<') && /<table[^>]*id="whatIfNotBestInSlot" hidden>/.test(nb) && nbList.includes('<td>Alpha</td><td><span class="whatif-from">Old staff +5</span><span class="whatif-arrow">→</span><span class="whatif-to">+8</span></td>') && nbList.includes('<td>Beta</td>'), nbList.slice(0, 300));
        check('not best in slot: one step reads "1 not best in slot"; none, no chip and no list', panel.renderResult({ ...result, notBestInSlot: nbRows.slice(0, 1) }, t).includes('>1 not best in slot<') && !panel.renderResult(result, t).includes('whatIfNotBestInSlot') && !panel.renderResult({ ...result, notBestInSlot: [] }, t).includes('whatIfNotBestInSlot'));
        check('not best in slot: the other left-out lists are unchanged', panel.renderResult({ ...result, notBestInSlot: nbRows }, t).replace(/<button[^>]*data-left-out="notBestInSlot"[^]*?<\/button>/, '').replace(/<div class="whatif-fold-line"><span class="fw-bold">Not best in slot[^]*?<\/table>/, '') === panel.renderResult(result, t));
        check('not best in slot: its strings in en, pt and zh', ['leftOutNotBest', 'leftOutNotBestOne', 'notBestInSlot', 'notBestInSlotNote'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== '')));
    }
    check('result: no over-budget rows, no group',!panel.renderResult({ ...result, overBudget: [] }, t).includes(locales.en.result.overBudget));
    check('result: no steps reads as such', panel.renderResult({ ...result, steps: [], confirmation: undefined }, t).includes(locales.en.result.noSteps));
}

{
    // The two gains (the party's per user, the buyer's per day), each with its error; the buyer's payback; How it is bought; the confirmation lines.
    const full = JSON.parse(JSON.stringify(result));
    const books = { costPath: 'books', note: '25 x berserk; upper bound (XP inside the level unknown)' };
    Object.assign(full.steps[0], { buyerNet: 1234, buyerNetSe: 77, sharedGainPerUser: 1500, paybackOwn: 22.5, ...books });
    Object.assign(full.steps[1], { buyerNet: 555, buyerNetSe: 66, sharedGainPerUser: 1000, paybackOwn: 51.4, costPath: 'house upgrade', note: '' });
    Object.assign(full.steps[2], { buyerNet: -40, buyerNetSe: 20, sharedGainPerUser: 500, paybackOwn: null, costPath: 'market', note: 'a; b' }); // a net of 0 or below: no payback
    Object.assign(full.singles[0], { buyerNet: 1234, buyerNetSe: 77, sharedGainPerUser: 1500, paybackOwn: 22.5, ...books });
    Object.assign(full.confirmation, { buyerByPlayer: { Alpha: { gain: 1100, se: 80, payback: 12.5 }, Beta: { gain: 600, se: 90, payback: null } } });
    const html = panel.renderResult(full, t);
    // The steps table and the Each change alone table (the best-foods tables and the confirmation table are picked by their own class).
    const heads = headsOf;
    // A cell as text: a change reads "from → to"; a chip's title (the note of How it is bought) follows in parentheses; a help mark's sentence follows after a space.
    const plain = (s) => arrows(nums(tipsIn(s.replace(/<span class="whatif-chip"[^>]*? title="([^"]*)">([^<]*)<\/span>/g, (_, ti, tx) => tx + ' (' + unesc(ti) + ')')))).replace(/<[^>]+>/g, '');
    const rowsOf = (tb) => [...tb.slice(tb.indexOf('<tbody')).matchAll(/<tr([^>]*)>([^]*?)<\/tr>/g)].filter((m) => !/whatif-group/.test(m[1])).map((m) => [...m[2].matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((c) => plain(c[1])));
    const [stepsTb, eachTb] = tablesOf(html);
    const tail = ['Cost', 'Payback', 'How it is bought', ''], pair = ['Shared loot gain per user', "Buyer's gain"];
    check('columns: Chosen changes reads #, Player, Change, party gain and error, buyer gain and error, Cost, Payback, How it is bought, Apply', JSON.stringify(heads(stepsTb)) === JSON.stringify(['#', 'Player', 'Change', ...pair, ...tail]), heads(stepsTb).join('|'));
    check('columns: Each change alone reads Player, Change, party gain and error, buyer gain and error, Cost, Payback, How it is bought, Apply', JSON.stringify(heads(eachTb)) === JSON.stringify(['Player', 'Change', ...pair, ...tail]), heads(eachTb).join('|'));
    check('columns: the two gain headings carry their help text (a help mark each), exact English', html.includes("<span class=\"whatif-help\" tabindex=\"0\" data-tip=\"what the whole party's loot changes, per user; food and drink cost is not in it\">?</span>") &&
        html.includes("<span class=\"whatif-help\" tabindex=\"0\" data-tip=\"the buyer's loot share minus what the buyer spends on their own food and drink\">?</span>"));
    const sr = rowsOf(stepsTb);
    check('cells: both gain pairs show with their errors (party first, then the buyer\'s), the buyer payback and How it is bought', JSON.stringify(sr[0]) === JSON.stringify(['1', 'Alpha', 'Ring +5 → +6', '1500 ± 300', '1234 ± 77', '1000000', '23 days', 'ability books (25 x berserk)', 'Apply']), JSON.stringify(sr[0]));
    check('cells: a negative buyer gain shows as it is; a net of 0 or below shows a dash payback; a note keeps its other text', sr[2][4] === '-40 ± 20' && sr[2][6] === '—' && sr[2][7] === 'buy (a; b)', JSON.stringify(sr[2]));
    check('cells: an upper-bound cost marks its payback "≤"; a path with no note shows the path alone', sr[1][5] === '≤ 400000' && sr[1][6] === '≤ 52 days' && sr[1][7] === 'house upgrade', JSON.stringify(sr[1]));
    check('cells: the two gain cells ("value ± error" in one cell, no separate error column) have class num, and so do their headings', [stepsTb, eachTb].every((tb) => /<th class="num">Shared loot gain per user<span class="whatif-help"[^>]*>\?<\/span><\/th><th class="num">Buyer's gain<span class="whatif-help"[^>]*>\?<\/span><\/th>/.test(tb) && !tb.includes('± error')) && /<td class="chg"><span class="whatif-from">Ring[^<]*<\/span><span class="whatif-arrow">→<\/span><span class="whatif-to">[^<]*<\/span><\/td>(<td class="num[^"]*">[^]*?<\/td>){2}<td class="num">/.test(stepsTb));
    const er = rowsOf(eachTb);
    // The ± is the 99 % range of Student's t, from a printed table: 8 runs (7 degrees of freedom) 3.499, so 300 reads 1,100 (1,049.7 rounded up) and 77 reads 270 (269.4). The steps of this older result do not say their runs: one error.
    check('Each change alone: the same cells (Player first, no Stage), How it is bought without the caveat text', JSON.stringify(er[0]) === JSON.stringify(['Alpha', 'Ring +5 → +6', '1500 ± 1,100', '1230 ± 270', '1000000', '23 days', 'ability books (25 x berserk)', 'Apply']), JSON.stringify(er[0]));
    check('How it is bought: the caveat text is in no cell; the footnote under the table stays', !html.includes('XP inside the level unknown') && html.includes(locales.en.result.upperNote.slice(0, 20)));
    check('gone: no Spent, no Stage, no Shared gain, no Own supplies, no budgets line', !/Spent|Stage|Shared gain|Own supplies/.test(html) && !html.includes('data-num="50000000"') && !html.includes('data-num="20000000"'), html.match(/Spent|Stage|Shared gain|Own supplies/)?.[0]);
    check('gone: no helps table, also for an old result that still carries helpsParty (rows flagged or not)', !html.includes('Helps the party') && tablesOf(html).length === 2 && (() => { const o = panel.renderResult({ ...full, helpsParty: [{ ...full.singles[1], helpsParty: true }] }, t); return !o.includes('Helps the party') && !o.includes('Not bought') && tablesOf(o).length === 2; })());
    const old = panel.renderResult(result, t), oldRows = [rowsOf(tablesOf(old)[0])[0], rowsOf(tablesOf(old)[1])[0]];
    check('cells: a result with no buyerNet shows the party gain and a dash in both buyer cells (both tables), How it is bought in both', oldRows[0][3] === '1500 ± 300' && oldRows[0][4] === '—' && oldRows[1][2] === '1500 ± 1,100' && oldRows[1][3] === '—' && oldRows[1][5] === '11 months' && oldRows[1][6] === 'buy', JSON.stringify(oldRows));
    const exp = panel.renderResult({ ...full, goal: 'exp' }, t), expRow = rowsOf(tablesOf(exp)[0])[0];
    check('cells: on the EXP goal the buyer cells are dashes and the party pair shows', expRow[3] === '1500 ± 300' && expRow[4] === '—' && expRow[5] === '1000000' && expRow[6] === '11 months', JSON.stringify(expRow));
    const confTb = confOf(html), cr = rowsOf(confTb);
    check('confirmation: a table with Player, Gain per day, error, Pays back in', JSON.stringify(heads(confTb).slice(0, 3)) === JSON.stringify(['Player', 'Gain per day', 'Pays back in']), heads(confTb).join('|'));
    check('confirmation: the first row is the party gain ± error and the cost, with no party payback', JSON.stringify(cr[0]) === JSON.stringify(['Party (the shared loot, per user)', '2900 ± 450', '—', 'Cost ≤ 1600000']), JSON.stringify(cr[0]));
    check('confirmation: one row per player with gain, error and payback, a dash for none', JSON.stringify(cr[1].slice(0, 3)) === JSON.stringify(['Alpha', '1100 ± 80', '≤ 13 days']) && JSON.stringify(cr[2].slice(0, 3)) === JSON.stringify(['Beta', '600 ± 90', '—']), JSON.stringify(cr));
    const zero = JSON.parse(JSON.stringify(full));
    Object.assign(zero.confirmation, { cost: 0, buyerByPlayer: { Alpha: { gain: 5, se: 1, payback: 0 }, Beta: { gain: 6, se: 1, payback: 31.5 } } });
    const zr = rowsOf(confOf(panel.renderResult(zero, t)));
    check('confirmation: a saved payback of 0 shows a dash, above 0 shows the number', JSON.stringify(zr[1].slice(0, 3)) === JSON.stringify(['Alpha', '5 ± 1', '—']) && JSON.stringify(zr[2].slice(0, 3)) === JSON.stringify(['Beta', '6 ± 1', '≤ 32 days']), JSON.stringify(zr));
    const zeroOld = JSON.parse(JSON.stringify(result));
    zeroOld.confirmation = { ...zeroOld.confirmation, cost: 5, payback: 0 };
    check('confirmation: a party payback of 0 on a cost above 0 (older result) shows "Payback —", a payback above 0 shows the number', /Payback —<\/div>/.test(panel.renderResult(zeroOld, t)) && !/Payback <span data-num="0"/.test(panel.renderResult(zeroOld, t)));
    zeroOld.confirmation = { ...zeroOld.confirmation, cost: 0, payback: 0 };
    check('confirmation: the same on a cost of exactly 0 says N/A (older result)', panel.renderResult(zeroOld, t).includes('Payback N/A</div>'));
    check('a result changed in place is drawn as it is now (no stale copy)', (() => { const r = JSON.parse(JSON.stringify(result)); panel.renderResult(r, t); r.steps[0].gainPerUser = 7700; return panel.renderResult(r, t).includes('data-num="7700"'); })());
    // A payback that rests on a gain reading "no change" shows a dash, the real days in its hover title; a free change keeps N/A.
    const nc = JSON.parse(JSON.stringify(full));
    Object.assign(nc.steps[0], { buyerNet: 50, buyerNetSe: 77 });
    Object.assign(nc.singles[0], { buyerNet: 50, buyerNetSe: 77 });
    nc.confirmation.buyerByPlayer.Alpha = { gain: 50, se: 80, payback: 12.5 };
    const ncHtml = panel.renderResult(nc, t), payTd = (tb, i, col) => [...tb.slice(tb.indexOf('<tbody')).matchAll(/<tr([^>]*)>([^]*?)<\/tr>/g)].filter((m) => !/whatif-group/.test(m[1]))[i][2].match(/<td[^>]*>[^]*?<\/td>/g)[col];
    const [ncSteps, ncEach] = tablesOf(ncHtml);
    const isDash = (cell, days) => /<td[^>]*>\s*<span title="[^"]*">—<\/span>\s*<\/td>/.test(cell) && cell.includes(`title="${days}"`);
    check('no change: a Chosen changes payback is a dash with the payback on hover', isDash(payTd(ncSteps, 0, 6), '23 days'), payTd(ncSteps, 0, 6));
    check('no change: an Each change alone payback is a dash with the payback on hover', isDash(payTd(ncEach, 0, 5), '23 days'), payTd(ncEach, 0, 5));
    check('no change: a confirmation line payback is a dash with the payback on hover', isDash(payTd(confOf(ncHtml), 1, 2), '≤ 13 days'), payTd(confOf(ncHtml), 1, 2));
    const ncOld = JSON.parse(JSON.stringify(result));
    ncOld.confirmation = { ...ncOld.confirmation, gainPerUser: 100, sePerUser: 450 };
    check('no change: an older confirmation\'s party payback is a dash with the payback on hover', /Payback <span title="≤ 10 months">—<\/span><\/div>/.test(panel.renderResult(ncOld, t)), panel.renderResult(ncOld, t).match(/Payback [^]*?<\/div>/)?.[0]);
    const ncFree = JSON.parse(JSON.stringify(nc));
    Object.assign(ncFree.steps[0], { cost: 0, payback: null, paybackOwn: null });
    check('no change: a free change keeps N/A', payTd(tablesOf(panel.renderResult(ncFree, t))[0], 0, 6).includes('>N/A<'), payTd(tablesOf(panel.renderResult(ncFree, t))[0], 0, 6));
    check('no change: a payback on a gain that reads as a number shows it', !/<span title="[^"]*">—<\/span>/.test(payTd(stepsTb, 0, 6)));
    check('confirmation: an older result (no buyerByPlayer) keeps its party payback and shows the run-again line, small', old.includes('≤ 10 months') && old.includes(locales.en.result.oldSplit) && old.includes('<div class="mb-1 small whatif-dim">') && !old.includes('pays back in'));
    check('strings: the new keys exist in en, pt, zh; the removed ones are gone from all three', ['partyGain', 'partyGainTip', 'buyerGain', 'buyerGainTip'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].col[k] === 'string' && locales[l].col[k] !== '')) && ['en', 'pt', 'zh'].every((l) => typeof locales[l].result.playerLine === 'string' && ['{{player}}', '{{gain}}', '{{se}}', '{{payback}}'].every((p) => locales[l].result.playerLine.includes(p)) &&
        ['gain', 'ownSupplies', 'ownSuppliesTip', 'spent', 'stage'].every((k) => !(k in locales[l].col)) && ['ownLine', 'budgets', 'helpsParty', 'helpsPartyHint'].every((k) => !(k in locales[l].result))) && locales.pt.col.partyGain !== locales.en.col.partyGain && locales.pt.result.playerLine !== locales.en.result.playerLine);
    // The two gain figures are explained on screen: a legend under the steps, the confirmation named as the party gain, each player's
    // line split into his loot share and the food and drink he saved; a skill level (time only) has no Apply button.
    {
        const rs = JSON.parse(JSON.stringify(full));
        Object.assign(rs.confirmation, { sharedGainPerUser: 2900, ownSuppliesByPlayer: { Alpha: -1200, Beta: 300 } });
        rs.singles.push({ id: 'sk', player: 'Alpha', desc: 'Alpha ranged 153 -> 155', lastStage: '4x50', gain: 10, se: 1, gainPerUser: 5, sePerUser: 1, cost: 0, payback: null, costPath: 'time (levelled by combat; days in the skill-level table)', accepted: true, timeOnly: true, ops: [] });
        const h2 = panel.renderResult(rs, t), lines = rowsOf(confOf(h2)).map((r) => r.join(' | '));
        // His question (the untitled last table): the confirmation table stands directly under one heading, his title; no confirmation, no heading.
        const answerHead = `<div class="whatif-h">${locales.en.result.answer}</div>`;
        check('confirmation title: "All chosen changes together, checked on fresh runs" sits directly above the confirmation table, once; with no confirmation there is no title', locales.en.result.answer === 'All chosen changes together, checked on fresh runs' && h2.includes(answerHead + '<table class="table table-sm whatif-table whatif-confirm" data-confirm="players"') && h2.split(locales.en.result.answer).length === 2 && !panel.renderResult({ ...rs, confirmation: undefined }, t).includes(locales.en.result.answer), h2.slice(Math.max(0, h2.indexOf('data-confirm') - 200), h2.indexOf('data-confirm') + 40));
        check('legend: the steps table\'s two gain headings each carry a help mark saying what party gain and the buyer gain are, and the confirmed answer comes first', (() => { const hd = tablesOf(h2)[0].slice(0, tablesOf(h2)[0].indexOf('</thead>')); return hd.includes(`data-tip="${locales.en.col.partyGainTip}"`) && hd.includes(`data-tip="${locales.en.col.buyerGainTip}"`); })() && h2.indexOf('data-confirm="players"') < h2.indexOf('data-whatif-apply'));
        check('confirmation: a player row adds the loot share and the food and drink saved (or bought more)', lines.some((l) => l.includes('Alpha | 1100 ± 80 | ≤ 13 days') && l.includes('2,900 loot share + 1,200 food and drink saved')) && lines.some((l) => l.includes('Beta | 600 ± 90') && l.includes('2,900 loot share - 300 more food and drink bought')), lines.join('|'));
        check('confirmation: a loot share that reads no change (inside the party error) says so in the note, one that does not shows its number', (() => { const ns = JSON.parse(JSON.stringify(rs)); ns.confirmation.sharedGainPerUser = 100; const l2 = rowsOf(confOf(panel.renderResult(ns, t))).map((r) => r.join(' | ')); return l2.some((l) => l.includes('Alpha | 1100 ± 80') && l.includes(locales.en.result.noChange + ' (+100 ± 450) loot share + 1,200 food and drink saved')) && l2.some((l) => l.includes(locales.en.result.noChange + ' (+100 ± 450) loot share - 300 more food and drink bought')); })());
        check('confirmation: the note under no change keeps the real value (in its help mark)', panel.renderResult((() => { const ns = JSON.parse(JSON.stringify(rs)); ns.confirmation.sharedGainPerUser = 100; return ns; })(), t).includes(locales.en.result.noChange + ' (+100 ± 450) loot share'));
        check('confirmation: an older result without the split fields shows no split note (no help mark in the confirmation table)', !plain(confOf(panel.renderResult(full, t))).includes('loot share') && !confOf(panel.renderResult(full, t)).includes('whatif-help'));
        const skillIdx = rs.singles.length - 1;
        check('singles: a time-only row (a skill level) has no Apply button, the others keep theirs', !h2.includes(`data-whatif-apply="single:${skillIdx}"`) && h2.includes('data-whatif-apply="single:0"'));
        check('strings: the new keys exist in en, pt, zh', ['confirmedParty', 'gainLegend', 'playerSplitSaved', 'playerSplitMore'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== '')) && ['{{loot}}', '{{amount}}'].every((p) => ['en', 'pt', 'zh'].every((l) => locales[l].result.playerSplitSaved.includes(p) && locales[l].result.playerSplitMore.includes(p))));
    }
}
{
    check('opsFor: steps 1..n in order', JSON.stringify(panel.opsFor(result, 'steps:2')) === JSON.stringify([...result.steps[0].ops, ...result.steps[1].ops]));
    check('opsFor: one single', panel.opsFor(result, 'single:1')[0].op === 'food');
    const all = panel.applyToSlots(slots, panel.opsFor(result, 'steps:3'));
    const a = JSON.parse(all.slots['1']), b = JSON.parse(all.slots['2']);
    check('apply 1 to 3 writes every step', a.player.equipment[0].enhancementLevel === 6 && b.abilities[1].level === 31 && b.houseRooms['/house_rooms/gym'] === 1);
}
// ---- Apply puts the best foods and drinks (result.baselineOps) in first, then its own ops; an older result applies as before ----
{
    const base = [{ op: 'food', player: 'Alpha', index: 0, item: '/items/cake' }, { op: 'drink', player: 'Alpha', index: 0, item: '/items/swiftness_coffee' }];
    const withBase = { ...result, baselineOps: base };
    const json = JSON.stringify;
    check('apply: a step\'s ops are the baseline ops, then the steps before it and itself, in order', json(panel.opsFor(withBase, 'steps:2')) === json([...base, ...result.steps[0].ops, ...result.steps[1].ops]) && json(panel.opsFor(withBase, 'steps:1')) === json([...base, ...result.steps[0].ops]));
    check('apply: a single\'s ops are the baseline ops, then its own', json(panel.opsFor(withBase, 'single:0')) === json([...base, ...result.singles[0].ops]));
    check('apply: an older result (no baselineOps) applies exactly what it did before; an empty baselineOps too', json(panel.opsFor(result, 'steps:2')) === json([...result.steps[0].ops, ...result.steps[1].ops]) && json(panel.opsFor(result, 'single:0')) === json(result.singles[0].ops) && json(panel.opsFor({ ...result, baselineOps: [] }, 'steps:3')) === json(panel.opsFor(result, 'steps:3')));
    check('apply: a single that does not exist applies nothing, not the baseline alone', panel.opsFor(withBase, 'single:99').length === 0);
    const out = JSON.parse(panel.applyToSlots(slots, panel.opsFor(withBase, 'steps:1')).slots['1']);
    check('apply: one click writes the best food and drink and the step into the setup', out.food['/action_types/combat'][0].itemHrid === '/items/cake' && out.drinks['/action_types/combat'][0].itemHrid === '/items/swiftness_coffee' && out.player.equipment[0].enhancementLevel === 6, json(out.food));
}

{
    const page = panel.pageSetups(slots);
    check('diff: the same setup has no differences', panel.diffSetups(page, result.setups).length === 0);
    const page2 = panel.pageSetups([slots[0], { ...slots[1], json: JSON.stringify(setup(7)) }]);
    const d = panel.diffSetups(page2, result.setups);
    check('diff: one ring level differs', d.length === 1 && d[0].player === 'Beta' && d[0].field === 'ring' && d[0].page.endsWith('+7') && d[0].result.endsWith('+2'));
    const d2 = panel.diffSetups(panel.pageSetups([slots[0]]), result.setups);
    check('diff: a player the page lacks', d2.length === 1 && d2[0].field === 'player' && d2[0].page === 'absent');
    const lv = { ...setup(5) }; lv.abilities = [{ abilityHrid: '/abilities/heal', level: 20 }, { abilityHrid: '/abilities/fireball', level: 30 }];
    // Guild shrines: read in the page's form (guildBuffs) and the exporters' (guildCombatBuffLevels) alike; no level is level 0.
    const shrined = (extra) => [{ ...result.setups[0], guildBuffs: undefined, guildCombatBuffLevels: undefined, ...extra }];
    const ds = panel.diffSetups(shrined({ guildBuffs: { '/guild_buffs/force_combat': 3, '/guild_buffs/tempo_combat': 0 } }), shrined({ guildCombatBuffLevels: { force: 2 } }));
    check('diff: a guild shrine whose level changed since the search is listed, one at level 0 on both sides is not', JSON.stringify(ds) === JSON.stringify([{ player: 'Alpha', field: '/guild_shrines/force', page: 3, result: 2 }]), JSON.stringify(ds));
    check('diff: the same shrine levels in the two forms are no difference', panel.diffSetups(shrined({ guildBuffs: { '/guild_buffs/force_combat': 2 } }), shrined({ guildCombatBuffLevels: { force: 2 } })).length === 0);
    check('diff: a level as a string or a number is the same', panel.diffSetups([{ ...lv, name: 'Alpha' }], [result.setups[0]]).length === 0);
    const html = panel.renderDiff(d, t);
    check('diff: rendered with both values', html.includes('Beta, ring') && html.includes('+7') && html.includes('+2'));
    check('diff: none renders nothing', panel.renderDiff([], t) === '');
}

{
    const html = panel.renderProgress({ state: 'running', progress: { stage: 'screen', candidatesLeft: 120, runsDone: 30, runsPlanned: 120, secondsPerRun: 12.5, etaSeconds: 3725 } }, t);
    check('progress: the runner\'s fields as they come', html.includes('screen') && html.includes('data-num="120"') && html.includes('data-num="30"') && html.includes('data-num="12.5"') && html.includes('1:02:05'));
    check('progress: bar at runs done of planned, with its own class for the dark track', html.includes('width: 25%') && html.includes('progress whatif-progress'));
    check('page: dark mode gives the bar a dark track and a fill', /body\.dark-mode \.whatif-progress \{[^}]*background-color/.test(read('index.html')) && /body\.dark-mode \.whatif-progress \.progress-bar \{[^}]*background-color/.test(read('index.html')));
    check('progress: an error shows its text', panel.renderProgress({ state: 'error', progress: {}, error: 'bad <x>' }, t).includes('bad &lt;x&gt;'));
}

// The search rounds: output only, every figure a field of the record.
{
    const leader = (o) => ({ id: 'x', player: 'Player 1', desc: 'Magic 1 -> 2', cost: 1500000, seeds: 12, readingSeeds: 16, tooFew: false, status: 'contending', reading: 1234, low: 1100, high: 1368, buyerNet: 900, payback: 12.5, ...o });
    const rec = { round: 7, stage: 'main', simHours: 3450, coverage: 0.99, candidates: { total: 120, contending: 31, paused: 80, refuted: 2, locked: 0 },
        pools: [
            { key: 'free', size: 40, contending: 10, paused: 30, leaders: [leader({ desc: 'Alpha <books> 30 -> 40', cost: 0, payback: null }), leader({ id: 'y', desc: 'Few seeds', readingSeeds: 0, tooFew: true, reading: 999, low: null, high: null, status: 'waiting' })] },
            { key: 'Player 2:paid', size: 80, contending: 21, paused: 50, leaders: [] },
        ] };
    const html = panel.renderRounds(rec, t);
    // The chips over the chart: the counts of the approved picture (431 measured, 6 about at the limit, 125 ruled out, of 562) and the limit, 0.12 % of a profit whose share is 100,234 a day.
    {
        const chipsOf = (h) => Object.fromEntries([...h.matchAll(/<span data-round-chip="(\w+)">([^]*?<\/b><\/span>)<\/span>/g)].map((m) => [m[1], txt(m[2])]));
        const cr = { ...rec, goal: 'profit', nearRuns: 8, candidates: { total: 562, contending: 400, paused: 31, near: 6, refuted: 5, out: 120, locked: 0 }, limit: { pct: 0.12, by: { 'Player <1>': 100234 } } };
        const live = panel.renderRoundChips(cr, t, true), got = chipsOf(live);
        check('chips: the limit as its share and as Coin a day (3 digits), then measuring, about at the limit and ruled out, which add up to every change', JSON.stringify(Object.keys(got)) === '["limit","measuring","near","out"]' && /^Smallest gain worth showing 0\.12 % = \S+ a day$/.test(got.limit) && live.includes('data-num="100000"') && got.measuring === 'Measuring 431' && got.near === 'About at your limit 6' && got.out === 'Ruled out 125', JSON.stringify(got));
        const ct = chipsOf(panel.renderRoundChips({ ...cr, candidates: { ...cr.candidates, out: 116, tied: 4 } }, t, true)), c0 = chipsOf(panel.renderRoundChips({ ...cr, candidates: { ...cr.candidates, tied: 0 } }, t, true));
        check('chips: the changes tied with the best are counted apart from the ruled out ones, and only when there are some', ct.tied === 'About as good 4' && ct.out === 'Ruled out 121' && ct.measuring === 'Measuring 431' && !('tied' in c0), JSON.stringify([ct, c0]));
        check('chips: measuring says in its tooltip how many are in the running and set aside', live.includes('title="400 still in the running, 31 set aside for now"'));
        check('chips: a search that no longer runs measures nothing, so that chip goes', JSON.stringify(Object.keys(chipsOf(panel.renderRoundChips(cr, t)))) === '["limit","near","out"]');
        const two = panel.renderRoundChips({ ...cr, limit: { pct: 0.5, by: { 'Player <1>': 100234, Bob: 98765 } } }, t, true);
        check('chips: two players have a limit each, named and escaped', two.includes('Player &lt;1&gt; <span data-num="100000"') && two.includes('Bob <span data-num="98800"') && !two.includes('<1>'), two.slice(0, 400));
        const none = chipsOf(panel.renderRoundChips({ ...cr, limit: { pct: 0.12, by: {} } }, t, true)), old = chipsOf(panel.renderRoundChips(rec, t, true));
        check('chips: with no limit in Coin yet the share stands alone; a record from before the limit draws only what it holds', none.limit === 'Smallest gain worth showing 0.12 %' && JSON.stringify(old) === JSON.stringify({ measuring: 'Measuring 111', out: 'Ruled out 2' }), JSON.stringify([none, old]));
        check('chips: nothing without a record', panel.renderRoundChips(null, t, true) === '' && panel.renderRoundChips({}, t, true) === '');
    }
    check('rounds: nothing without a record', panel.renderRounds(null, t) === '' && panel.renderRounds({}, t) === '');
    check('rounds: the round counter, the contention counts and the coverage; what was ruled out is a chip over the chart', html.includes('data-rounds="round"><span data-num="7"') && html.includes('data-rounds="contending"><span data-num="31"') && html.includes('data-rounds="paused"><span data-num="80"') && !html.includes(t('rounds.refuted')) && html.includes(`<span class="whatif-fig-k">${t('rounds.coverageK')}</span> <span class="whatif-fig-v">99 %</span>`));
    check('rounds: a leader shows its figure ± half its range, cut to the precision of the ± (1234, 1100-1368 -> 1230 ± 140: the margin is written in the unit of the figure, rounded up to two digits)', html.includes('data-num="1230"') && /data-num="140"[^>]*data-scale="1"/.test(html) && html.includes(' ± ') && !html.includes('data-num="1234"') && !html.includes('data-num="1100"') && !html.includes(' – '));
    check('rounds: a change with no run yet says it is waiting, with no figure', html.includes('data-row-state="waiting"') && html.includes(t('rounds.state.waiting')) && !html.includes('data-num="999"'));
    check('rounds: a pool per key, the player named in a per-player pool, the empty pool is ONE grey "None." line with no title and no table', !html.includes('Player 2 · ') && html.includes('data-none>None.</div>') && (html.match(/<table class="whatif-table"/g) || []).length === 1 && (html.match(/data-none/g) || []).length === 1);
    const emptyPools = panel.renderRounds({ ...rec, pools: ['free', 'paid', 'Zed:free'].map((k) => ({ key: k, size: 1, contending: 1, paused: 0, leaders: [] })) }, t);
    check('rounds: a run of empty pools is ONE "None." line (no title, no table), not one per pool', (emptyPools.match(/data-none/g) || []).length === 1 && !emptyPools.includes('<table'), emptyPools.slice(0, 300));
    check('rounds: no payback is a dash, never NaN or undefined', !html.includes('NaN') && !html.includes('undefined') && !html.includes('null'));
    check('rounds: text is escaped', html.includes('&lt;books&gt;') && !html.includes('<books>'));
    check('rounds: no buttons or inputs (output only)', !/<(button|input|select|textarea)/.test(html));
}

// Step 3: range width on the pool heading, one reading seed, few seeds, best so far, singles, legend, export lever boxes.
{
    const leader = (o) => ({ id: 'x', player: 'Player 1', desc: 'Magic 1 -> 2', cost: 0, seeds: 4, readingSeeds: 8, tooFew: false, status: 'confirmed', reading: 100, low: 80, high: 120, buyerNet: 90, payback: null, ...o });
    const pool = (o) => ({ key: 'free', size: 4, contending: 2, paused: 2, leaders: [leader({})], ...o });
    const heading = (html) => txtTips(html.match(/<th class="whatif-pool-title"[^>]*>([^]*?)<\/th>/)[1]);
    const second = panel.renderRounds({ round: 2, simHours: 10, coverage: 1, candidates: {}, pools: [pool({ rangeWidth: 40, rangeWidthPrev: 90 })] }, t);
    const first = panel.renderRounds({ round: 1, simHours: 10, coverage: 1, candidates: {}, pools: [pool({ rangeWidth: 40 })] }, t);
    check('range width: two rounds print both widths on the pool heading (now and was)', heading(second).includes('range width 40 (was 90)'), heading(second));
    const tips = (h) => [...h.matchAll(/data-tip="([^"]*)"/g)].map((m) => unesc(m[1]));
    check('range width: the help mark holds plain text (its tip is written as text, so markup in it would show)', [second, first].every((h) => tips(h).some((x) => /range width 40/.test(x)) && !tips(h).some((x) => /<span/.test(x))), JSON.stringify(tips(second)));
    check('range width: a first round prints the width and no "was"', heading(first).includes('range width 40') && !heading(first).includes('was'), heading(first));
    check('range width: a pool with no width prints neither', !heading(panel.renderRounds({ round: 1, pools: [pool({})] }, t)).includes('range width'));
    const one = panel.renderRounds({ round: 1, pools: [pool({ leaders: [leader({ readingSeeds: 1, low: null, high: null, netLow: null, netHigh: null, status: 'few' })] })] }, t);
    const stateOf = (html) => [...html.matchAll(/<tr data-status="[^"]*" data-cand="[^"]*"([^>]*)>(?:(?!<\/tr>)[^])*?<td data-row-state="([^"]*)">(<span[^]*?<\/span>)<\/td>/g)].map((m) => ({ rough: m[1].includes('whatif-rough'), dim: m[1].includes('whatif-dim'), state: m[2], text: txt(m[3]), tip: (/title="([^"]*)"/.exec(m[3]) || [])[1] }));
    check('one run: both gains are shown with no ±, the row is greyed as rough, the state counts 1 of 4', one.includes('data-num="100"') && one.includes('data-num="90"') && !tablesOf(one)[0].includes(' ± ') && !one.includes('NaN') && JSON.stringify(stateOf(one)) === JSON.stringify([{ rough: true, dim: false, state: 'measuringOf', text: 'measuring (1 of 4)', tip: 'a rough figure: it firms up from 4 runs on' }]), JSON.stringify(stateOf(one)));
    const two = panel.renderRounds({ round: 1, pools: [pool({ leaders: [leader({ readingSeeds: 2, status: 'few' }), leader({ id: 'y', readingSeeds: 8, status: 'confirmed' })] })] }, t);
    check('2 runs: figure ± range, rough, "measuring (2 of 4)"; 8 runs with a clear gain: the leader, firm, the old wording in its tooltip', two.includes('data-num="20"') && stateOf(two).map((s) => [s.rough, s.text].join()).join(' ') === 'true,measuring (2 of 4) false,leader' && stateOf(two)[1].tip.startsWith('clear gain: '), JSON.stringify(stateOf(two)));
    // Fewer than 4 seeds: the figures are there, the row is greyed as rough; 4 and more draw as before (including the grey ≈ 0 and its row).
    const cellsOf = (html) => bodyRows(tablesOf(html)[0])[0];
    const seedsHtml = (n, o = {}) => panel.renderRounds({ round: 1, pools: [pool({ leaders: [leader({ readingSeeds: n, status: 'few', ...o })] })] }, t);
    const roughRow = (h) => stateOf(h)[0].rough;
    check('3 and 4 seeds both draw "value ± range" in the gain columns; only the 3-seed row is rough', cellsOf(seedsHtml(4))[3] === '100 ± 20' && cellsOf(seedsHtml(3))[3] === '100 ± 20' && cellsOf(seedsHtml(3))[4] !== '—' && roughRow(seedsHtml(3)) && !roughRow(seedsHtml(4)), JSON.stringify([cellsOf(seedsHtml(3)), cellsOf(seedsHtml(4))]));
    // Payback (rounds table): shown from the first run too, with no "needs more runs" text left in the table.
    const payN = (n) => seedsHtml(n, { payback: 123 }), needs = (h) => h.split(`title="${locales.en.rounds.needsMoreRuns}"`).length - 1;
    check('Payback: 3 runs and 4 runs draw it, no cell asks for more runs', cellsOf(payN(3))[5] === '4 months' && cellsOf(payN(4))[5] === '4 months' && needs(payN(3)) === 0 && needs(payN(4)) === 0, JSON.stringify([cellsOf(payN(3)), cellsOf(payN(4))]));
    const booksHtml = panel.renderRounds({ round: 2, readingMin: 8, pools: [pool({ leaders: [leader({ id: 'b', status: 'books', seeds: 40, readingSeeds: 40, reading: null, low: null, high: null, buyerNet: 9000, netLow: 8000, netHigh: 10000, payback: 30 }), leader({ id: 'c', status: 'confirmed', seeds: 40, readingSeeds: 40, reading: 5000, low: 4000, high: 6000, buyerNet: 5000, netLow: 4000, netHigh: 6000, payback: 123 })] })] }, t);
    check('an ability-books row says ability books, never measuring or leader; the leader is the first change of the race itself', /data-cand="b"[^]*?data-row-state="books"[^]*?data-cand="c"[^]*?data-row-state="leader"/.test(booksHtml) && booksHtml.includes(locales.en.rounds.status.books), booksHtml.slice(-1500));
    const zeroN = (n) => seedsHtml(n,{ status: 'zero', reading: 5, low: -30, high: 40, buyerNet: 4, netLow: -30, netHigh: 38 });
    check('4 seeds on a range that reaches 0 still draws the grey "≈ 0 ± X" and greys the row; under 4 it is the plain figure, never ≈ 0', zeroN(4).includes('<span class="whatif-dim">≈ 0 ± ') && /<tr data-status="zero" data-cand="[^"]*" class="whatif-dim">/.test(zeroN(4)) && !zeroN(3).includes('≈ 0') && cellsOf(zeroN(3))[3] === '5 ± 35' && roughRow(zeroN(3)));
    const firstRow = (n) => panel.renderRounds({ round: 1, provisional: true, firstLook: { have: 2, total: 2 }, pools: [pool({ leaders: [leader({ id: 'a', status: 'first', seeds: n, readingSeeds: 0 })] })] }, t);
    check('first look: the figure rests on the search seeds (status first): 3 are rough, 4 are not', cellsOf(firstRow(3))[3] === '100 ± 20' && cellsOf(firstRow(4))[3] === '100 ± 20' && stateOf(firstRow(3))[0].text === 'measuring (3 of 4)' && roughRow(firstRow(3)) && !roughRow(firstRow(4)) && txt(firstRow(3)).includes('first look: so far 2 of 2 candidates have a first figure'), JSON.stringify(stateOf(firstRow(3))));
    // The State word of every kind of row, the first match of the rule: stopped at the limit, no run, set aside, rough, the leader, measuring.
    const ahead = { readingSeeds: 8, netLow: 70, netHigh: 110 };
    const words = stateOf(panel.renderRounds({ round: 5, nearRuns: 8, pools: [pool({ leaders: [leader({ id: 'a', ...ahead }), leader({ id: 'b', ...ahead }), leader({ id: 'c', ...ahead, status: 'paused' }), leader({ id: 'd', own: true, seeds: 9, readingSeeds: 2, status: 'contending' }), leader({ id: 'e', status: 'near', seeds: 8, readingSeeds: 0 }), leader({ id: 'f', tooFew: true, readingSeeds: 0, seeds: 0, status: 'waiting', reading: null })] })] }, t));
    check('state words: leader, measuring, set aside, measuring (2 of 4), about at your limit, waiting', words.map((s) => s.text).join('|') === 'leader|measuring|set aside|measuring (2 of 4)|about at your limit|waiting' && words.map((s) => s.rough).join() === 'false,false,false,true,false,true', JSON.stringify(words));
    check('state words: a change tied with the best says about as good, never measuring nor ruled out, and its row is not greyed', (() => { const h = panel.renderRounds({ round: 5, pools: [pool({ leaders: [leader({ id: 'a', ...ahead }), leader({ id: 'b', ...ahead, status: 'tied' })] })] }, t), s = stateOf(h); return s.map((x) => x.text).join('|') === 'leader|about as good' && !/<tr[^>]*data-cand="b"[^>]*whatif-dim/.test(h); })());
    check('state words: a row on the race\'s own figure says so in its tooltip', words[3].tip === "a rough figure: from the search's own 9 runs, until 4 fresh runs are in (2 so far)" || words[3].tip.replace(/&#39;/g, "'") === "a rough figure: from the search's own 9 runs, until 4 fresh runs are in (2 so far)", words[3].tip);
    check('state words: no leader while the best firm row is no clear gain', stateOf(panel.renderRounds({ round: 5, pools: [pool({ leaders: [leader({ id: 'a', status: 'zero', buyerNet: 5, netLow: -30, netHigh: 40 }), leader({ id: 'b' })] })] }, t)).every((s) => s.state !== 'leader'));
    check('no leader with the old "no range" string: the string is gone in en, pt, zh and the new hover string is in all three', ['en', 'pt', 'zh'].every((l) => locales[l].rounds.noRange === undefined && typeof locales[l].rounds.needsMoreRuns === 'string' && locales[l].rounds.needsMoreRuns !== locales.en.rounds.noRange && typeof locales[l].rounds.sortedByLater === 'string' && locales[l].rounds.sortedByLater.includes('{{col}}')) && locales.en.rounds.needsMoreRuns === 'Needs more runs before a figure can be shown' && locales.en.rounds.sortedByLater === 'sorted by {{col}} once figures exist');
    const pend = panel.renderRounds({ round: 1, pools: [pool({ key: 'Player 1:free', sortedBy: null, sortPending: 'buyerNet', leaders: [leader({ readingSeeds: 2, status: 'few' })] }), pool({ key: 'Player 1:paid', sortedBy: null, sortPending: 'payback', leaders: [leader({ readingSeeds: 2, status: 'few' })] })] }, t);
    check('order: a pool with no run yet (sortedBy null) says "sorted by <column> once figures exist", never "best first"', txt(pend).includes("sorted by Buyer's gain once figures exist") && txt(pend).includes('sorted by Payback once figures exist') && !txt(pend).includes('best first'), txt(pend));
    // Best tables: the same helper, both columns, so far and final.
    const bs = (n) => bodyRows(bestOf(panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], soFar: true, readingSeeds: n, gainPerUser: 12, low: 9, high: 15, buyerNet: 40, netLow: 30, netHigh: 50 } }, drinks: {} } }, t, undefined, null, true), 'foods'))[0];
    check('best so far: 3 seeds draw the dash in both gain columns, 4 draw value ± range', bs(3)[2] === '—' && bs(3)[3] === '—' && bs(4)[2] === '12 ± 3' && bs(4)[3] === '40 ± 10', JSON.stringify([bs(3), bs(4)]));
    const bf = (n) => bodyRows(bestOf(panel.renderResult({ ...result, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], gainPerUser: 123456, sePerUser: 20000, buyerNet: 98765, buyerNetSe: 1234, fresh: { seeds: n, gainPerUser: 123456, sePerUser: 20000, buyerNet: 98765, buyerNetSe: 1234 } } }, drinks: {} } }, t), 'foods'))[0];
    check('best (final): the fresh reading seeds decide: 3 draw the dash in both columns, 4 draw the range (3 degrees of freedom, t 5.841: 20,000 reads 120k, 1,234 reads 8k)', bf(3)[2] === '—' && bf(3)[3] === '—' && bf(4)[2] === '120000 ± 120k' && bf(4)[3] === '98800 ± 8k', JSON.stringify([bf(3), bf(4)]));
    // Best foods so far: the pool leader with figure and range, marked so far; a few-seeds note below the minimum; one seed has no range.
    const so = (o) => ({ items: [{ item: '/items/donut', trigger: null }], soFar: true, readingSeeds: 8, gainPerUser: 12, low: 9, high: 15, buyerNet: 40, netLow: 30, netHigh: 50, ...o });
    const res = (e) => ({ ...result, rounds: { readingMin: 8 }, best: { foods: { Alpha: e }, drinks: {} } });
    const r8 = bodyRows(bestOf(panel.renderResult(res(so({})), t, undefined, null, true), 'foods'))[0];
    check('best so far: figure and range in place of the error, buyer figure and range, no few-seeds note at 8 seeds', r8[2] === '12 ± 3' && r8[3] === '40 ± 10' && !r8[0].includes('fresh runs'), JSON.stringify(r8));
    const unc = (o) => so({ unchanged: true, unclear: true, items: [{ item: '/items/cake', trigger: null, slot: 0, same: true }], candidate: [{ item: '/items/donut', trigger: null }], ...o });
    // No row for a leader without a clear gain: the group is its title line, "no clear change yet" and "so far", with no table; beside a player with a row, that row alone.
    const bestLine = (h, kind = 'foods') => (h.match(new RegExp(`<div[^>]*data-best="${kind}" data-best-none>([^]*?)</div>`)) || [])[1] || '';
    const waitsOnly = (h) => !bestOf(h, 'foods') && ['<span>Best foods</span>', '>no clear change yet</span>', '>so far</span>'].every((x) => bestLine(h).includes(x)) && !bestLine(h).includes('>no change<') && !h.includes('donut') && !h.includes('Alpha');
    const onlyBest = (e) => panel.renderResult({ goal: 'profit', rounds: { readingMin: 8 }, best: { foods: { Alpha: e }, drinks: {} } }, t, undefined, null, true);
    check('best so far: a leader without a clear gain has no row: the title line with "no clear change yet" and "so far", no table', waitsOnly(onlyBest(unc({ readingSeeds: 2 }))), onlyBest(unc({ readingSeeds: 2 })));
    const beside = bodyRows(bestOf(panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: { foods: { Alpha: unc({}), Beta: so({}) }, drinks: {} } }, t, undefined, null, true), 'foods'));
    check('best so far: beside a player with a row, the one without a clear change still has none', beside.length === 1 && beside[0][0] === 'Beta' && beside[0][2] === '12 ± 3', JSON.stringify(beside));
    const rc = bodyRows(bestOf(panel.renderResult(res(so({})), t, undefined, null, true), 'foods'))[0];
    check('best so far: a leader with a clear gain (not flagged) shows its items, its figures and no status', rc[1] === 'donut' && rc[2] === '12 ± 3' && !rc[0].includes('no clear change'), JSON.stringify(rc));
    check('best so far: one fresh run is no clear gain either (no row)', waitsOnly(onlyBest(unc({ readingSeeds: 1, low: null, high: null, netLow: null, netHigh: null }))));
    check('best so far: the group heading is marked so far', panel.renderResult(res(so({})), t, undefined, null, true).includes('· ' + locales.en.result.soFar));
    // Singles: shown rows are split free / paid; a count line for the ones left out; the legend of a running search.
    const free = { id: 'f', player: 'Alpha', desc: 'Ring free', gain: 20, se: 4, gainPerUser: 10, sePerUser: 2, buyerNet: 10, buyerNetSe: 2, cost: 0, payback: null, costPath: 'market', accepted: true, ops: [] };
    const paid = { ...free, id: 'p', desc: 'Ring paid', cost: 500, payback: 50, paybackOwn: 50 };
    const sing = panel.renderResult({ ...result, singles: [free, paid], singlesNotShown: 3 }, t);
    check('singles: the free rows come under a Free changes sub-heading and the paid under Paid changes', sing.indexOf('data-group="free"') > 0 && sing.indexOf('Ring free') > sing.indexOf('data-group="free"') && sing.indexOf('data-group="paid"') > sing.indexOf('Ring free') && sing.indexOf('Ring paid') > sing.indexOf('data-group="paid"'));
    // The rows not accepted come after the paid ones, under a heading of their own, inside the part their toggle opens; free or paid, they are in one group.
    const weakOnes = [{ ...free, id: 'wf', desc: 'Ring weak free', accepted: false }, { ...paid, id: 'wp', desc: 'Ring weak paid', accepted: false }];
    for (const l of ['en', 'pt', 'zh']) for (const [what, singles] of [['after the accepted ones', [free, paid, ...weakOnes]], ['alone', weakOnes]]) {
        const h = panel.renderResult({ ...result, singles }, (key, p = {}) => String(lookup(locales[l], key)).replace(/\{\{(\w+)\}\}/g, (_, k) => String(p[k]))), from = h.indexOf('id="whatIfMoreSingles"'), at = h.indexOf('data-group="notAccepted"');
        check(`singles (${l}): the rows not accepted, ${what}, have one heading of their own, hidden with them`, from > 0 && at > from && (h.match(/data-group="notAccepted"/g) || []).length === 1 && h.indexOf('Ring weak free') > at && h.indexOf('Ring weak paid') > at && h.slice(at, h.indexOf('</tr>', at)).replace(/<[^>]+>/g, '').endsWith({ en: 'Changes not accepted', pt: 'Mudanças não aceitas', zh: '未被接受的改动' }[l]), h.slice(at - 80, at + 160));
    }
    check('singles: with every row accepted there is no such heading', !sing.includes('data-group="notAccepted"'));
    // With a round table the empty Each change alone says how many were searched and that none has the reading minimum yet; without one, the old lines.
    const yetRes = (extra) => ({ ...result, singles: [], singlesNotShown: 473, round: { round: 1, readingMin: 8 }, ...extra });
    const yetEn = txt(panel.renderResult(yetRes(), t)), yetOne = txt(panel.renderResult(yetRes({ singlesNotShown: 1 }), t)), yetSome = txt(panel.renderResult(yetRes({ singles: [free] }), t));
    check('singles with a round table: 473 searched, none checked on 8 fresh runs yet; not "No changes were measured" nor "not confirmed"', yetEn.includes('473 searched; none has been checked on 8 fresh runs yet.') && !yetEn.includes('No changes were measured') && !yetEn.includes('not confirmed'), yetEn.slice(yetEn.indexOf('473') - 60, yetEn.indexOf('473') + 90));
    check('singles with a round table: singular, and the line after a shown table', yetOne.includes('1 searched; it has not been checked on 8 fresh runs yet.') && yetSome.includes('473 more searched; none has been checked on 8 fresh runs yet, not shown') && !yetSome.includes('not confirmed'));
    check('singles without a round table, or with nothing hidden: the old lines', txt(panel.renderResult({ ...yetRes(), round: undefined }, t)).includes('No changes were measured') && txt(panel.renderResult(yetRes({ singlesNotShown: 0 }), t)).includes('No changes were measured') && txt(panel.renderResult({ ...yetRes({ singles: [free] }), round: undefined }, t)).includes('473 more searched, not confirmed, not shown'));
    check('singles with a round table: pt and zh have the strings with {{n}} and {{need}}', ['noSinglesYet', 'noSinglesYetOne', 'singlesNotShownYet', 'singlesNotShownYetOne'].every((k) => ['en', 'pt', 'zh'].every((l) => locales[l].result[k].includes('{{n}}') && locales[l].result[k].includes('{{need}}'))) && locales.pt.result.noSinglesYet !== locales.en.result.noSinglesYet);
    check('singles: a line says how many more were searched, not confirmed, not shown; none when 0 or absent', txt(sing).includes('3 more searched, not confirmed, not shown') && !panel.renderResult({ ...result, singles: [free], singlesNotShown: 0 }, t).includes('data-singles="not-shown"') && !panel.renderResult({ ...result, singles: [free] }, t).includes('data-singles="not-shown"'), sing.match(/data-singles[^]*?<\/div>/)?.[0]);
    check('legend: a running search says the lists marked so far can still change and the other rows are final', locales.en.result.running.includes('so far') && locales.en.result.running.includes('can still change') && !/rows shown are final/i.test(locales.en.result.running));
    // The export lever boxes: off, unticked and with a tooltip while no ticked player has a kept export; on and ticked as soon as one has.
    const none = panel.exportLeverView({ hasExport: false, wasDisabled: false, wasChecked: true }, (k) => t(k));
    const some = panel.exportLeverView({ hasExport: true, wasDisabled: true, wasChecked: false }, (k) => t(k));
    const kept = panel.exportLeverView({ hasExport: true, wasDisabled: false, wasChecked: false }, (k) => t(k));
    check('export levers: no export -> disabled, unticked, tooltip says why; an export -> enabled and ticked; the user\'s untick is kept afterwards', none.disabled && !none.checked && none.title.length > 10 && !some.disabled && some.checked && some.title === '' && !kept.checked);
    check('levers: thirteen in the window (Ability loadout before the boxes it takes the place of, foods and drinks apart, the two ability-book boxes and the charms before shrines, shrines last), all ticked by default, no pairs and no skills box', panel.LEVERS.length === 13 && panel.LEVERS[4].id === 'loadout' && panel.LEVERS[5].id === 'abilities' && panel.LEVERS[9].id === 'abilitylevels' && panel.LEVERS[10].id === 'books' && panel.LEVERS[11].id === 'charms' && panel.LEVERS[12].id === 'shrines' && panel.LEVERS.every((l) => l.def === true) && !panel.LEVERS.some((l) => l.id === 'pairs' || l.id === 'skills'), panel.LEVERS.map((l) => l.id).join());
    check('levers: the two ability-book boxes take their default from one constant (BOOK_BOXES_TICKED); New abilities needs the export', panel.BOOK_BOXES_TICKED === true && panel.LEVERS.filter((l) => l.id === 'abilitylevels' || l.id === 'books').every((l) => l.def === panel.BOOK_BOXES_TICKED) && panel.EXPORT_LEVERS.includes('books') && !panel.EXPORT_LEVERS.includes('abilitylevels'));
}

// Payback in the unit that reads well (one formatter), and the ability-book rows: a step bought from them, their marks, the rows not bought.
{
    const p = (d) => panel.paybackText(d, t, true);
    check('payback text: under 60 days the payback day (the ceiling) in days, under a day "< 1 day", 1 day singular; whole months under two years; years after; past 5 years "over 5 years"; not a number a dash',
        p(0.2) === '< 1 day' && p(1) === '1 day' && p(100) === '3 months' && p(12) === '12 days' && p(12.01) === '13 days' && p(59.5) === '60 days' && p(60) === '2 months' && p(365) === '12 months' && p(729) === '24 months' && p(730) === '2 years' && p(1825) === '5 years' && p(1826) === 'over 5 years' && p(null) === '—' && p(Infinity) === '—',
        [0.2, 1, 100, 12, 12.01, 59.5, 60, 365, 729, 730, 1825, 1826].map(p).join('|'));
    check('payback text: past 5 years the html carries the note on hover', panel.paybackText(4000, t).includes('data-tip="Past 5 years, market prices alone'));
    const book = { mark: 'notEven', knee: { from: 30, to: 40 }, to: 30, upTo: 34 };
    const stepB = { player: 'Alpha', desc: 'Alpha fireball 20 -> 30', cost: 2e6, payback: 45, buyerNet: 5e4, buyerNetSe: 1e4, gainPerUser: null, sePerUser: null, costPath: 'books', accepted: true, ops: [], book, versus: 90 };
    const res = { ...result, steps: [stepB], books: [
        { kind: 'books', player: 'Alpha', ability: '/abilities/fireball', from: 20, to: 30, upTo: 34, cost: 2e6, payback: 45, mark: 'notEven', knee: { from: 30, to: 40 }, step: 1, desc: 'Alpha fireball 20 -> 30' },
        { kind: 'books', player: 'Alpha', ability: '/abilities/heal', from: 10, to: 10, upTo: 10, cost: 0, payback: null, mark: 'assumed', notTaken: 'noPayback', desc: 'Alpha heal 10' },
        { kind: 'switch', player: 'Alpha', ability: '/abilities/water_strike', to: 5, upTo: 5, cost: 3e6, payback: 2400, mark: 'even', notTaken: 'overBudget', desc: 'Alpha heal 10 -> water_strike 5' }],
    booksApart: [{ kind: 'books', player: 'Beta', ability: '/abilities/poke', desc: 'Beta poke', note: 'casts a day unknown' }] };
    const h = panel.renderResult(res, t);
    const stepsTb = tablesOf(h)[0] || '';
    check('books step: the change shows its marks (not even with the knee\'s levels, up to N) and how it was bought on hover (the race pick\'s payback it beat)', stepsTb.includes('gain stops between 30 and 40') && stepsTb.includes('up to 34') && stepsTb.includes('which paid back in 3 months'), stepsTb.slice(0, 600));
    const tight = tablesOf(panel.renderResult({ ...res, steps: [{ ...stepB, book: { mark: 'even', knee: null, to: 27, upTo: 34, byBudget: 30 } }] }, t))[0];
    check('books step: held by the budget, with the level its gain alone is worth on hover; the range is told from that level', tight.includes('held by the budget') && tight.includes('up to level 27') && tight.includes('up to level 30') && tight.includes('up to 34') && !stepsTb.includes('held by the budget'), tight.slice(0, 600));
    check('books step: its payback reads in the unit that reads well (45 days)', stepsTb.replace(/<[^>]+>/g, '').includes('45 days'));
    check('books not bought: a chip under the answer opens the list; the list has each row with its reason, the rows not judged included', h.includes('data-left-out="booksNotTaken"') && JSON.stringify(listRows(h, 'whatIfBooksNotTaken').map((r) => r[r.length - 1])) === JSON.stringify(['pays back too slowly', 'over budget', 'not measured']) && JSON.stringify(headsOf(listTb(h, 'whatIfBooksNotTaken'))) === JSON.stringify(['Player', 'Change', 'Cost', 'Payback', 'Why']), JSON.stringify(listRows(h, 'whatIfBooksNotTaken')));
    check('books not bought: a row past 5 years reads "over 5 years"; one with no payback a dash; the evenness-assumed mark shows', listRows(h, 'whatIfBooksNotTaken')[1][3].startsWith('over 5 years') && listRows(h, 'whatIfBooksNotTaken')[0][3] === '—' && listTb(h, 'whatIfBooksNotTaken').includes('evenness assumed'), JSON.stringify(listRows(h, 'whatIfBooksNotTaken')));
    check('books not bought: no list and no chip without books rows (an older result)', !panel.renderResult(result, t).includes('whatIfBooksNotTaken'));
    // A charm's step: its gain is the mean a day of its own check (36.5M over 365 days: 100k, ± 3.65M / 365 = 10k), its payback the check's, its levels as chips; the plan's totals say it is not in them.
    const skills = [{ skill: 'stamina', perLevel: 5000, low: 4000, high: 6000, ahead: -12 }, { skill: 'defense', perLevel: 9000, low: 8000, high: 10000, ahead: 40 }, { skill: 'attack', perLevel: 1, low: 0, high: 2, ahead: 0 }];
    const charm = { kind: 'charm', player: 'Alpha', cost: 1e6, sum: 36.5e6, sumErr: 3.65e6, limit: 365, payback: 20, paybackLow: 18, paybackHigh: 23, levelStart: true, skills };
    const left = (notTaken, payback = null) => ({ ...charm, desc: `Alpha charm basic_stamina_charm +0 -> basic_${notTaken}_charm +0`, payback, notTaken });
    const ch = panel.renderResult({ ...result, steps: [{ player: 'Alpha', kind: 'charm', desc: 'Alpha charm basic_stamina_charm +0 -> basic_defense_charm +0', cost: 1e6, payback: 20, gainPerUser: null, sePerUser: null, buyerNet: 0, buyerNetSe: 0, costPath: 'buy', accepted: true, ops: [], book: charm }], charms: [{ ...charm, step: 1 }], charmsApart: [left('better', 90), left('noGain'), left('noPayback')],
        confirmation: { gainPerUser: 0, sePerUser: 0, cost: 1e6, payback: null, runningSpend: { Alpha: 1e6 }, charmSpend: { Alpha: 1e6 }, buyerByPlayer: { Alpha: { gain: 0, se: 0, payback: null } } } }, t);
    const row = bodyRows(tablesOf(ch).find((x) => x.includes('data-charm-mean')) || '')[0] || '', plain = String(row).replace(/<span data-num="([^"]+)"[^>]*>[^<]*<\/span>/g, '$1').replace(/<[^>]+>/g, '');
    check('charm step: its mean gain with its error, its own payback and the levels it moves (none it does not)', plain.includes('100000 ± 10k on average') && plain.includes('20 days') && plain.includes('defense +40') && plain.includes('stamina −12') && !plain.includes('attack') && !plain.includes('no change'), plain);
    check('charm step: the totals say charms are not in them; a plan without one does not', ch.includes('data-charms-apart') && !h.includes('data-charms-apart'));
    // A week of MooPass: a charm's cells, its own tip, no Apply button (it changes no setup), parts of a level ahead; one whose character's kind nothing told says who it is for.
    const week = { kind: 'moopass', player: 'Alpha', desc: 'Alpha MooPass 7 days', cost: 1.5e6, sum: 7.3e6, sumErr: 0.73e6, limit: 365, payback: 80, paybackLow: 70, paybackHigh: 95, kindUnknown: true, skills: [{ skill: 'defense', perLevel: 9000, low: 8000, high: 10000, ahead: 0.0432 }] };
    const mo = panel.renderResult({ ...result, steps: [{ player: 'Alpha', kind: 'moopass', desc: week.desc, cost: week.cost, payback: 80, gainPerUser: null, sePerUser: null, buyerNet: 0, buyerNetSe: 0, costPath: 'market', accepted: true, ops: [], book: week }], charms: [{ ...week, step: 1 }], charmsApart: [{ ...week, player: 'Beta', desc: 'Beta MooPass 7 days', payback: null, notTaken: 'noPayback', kindUnknown: false }, { ...week, player: 'Gamma', desc: 'Gamma MooPass 7 days', cost: null, skills: [], payback: null, notTaken: 'noSeller', kindUnknown: false }],
        confirmation: { gainPerUser: 0, sePerUser: 0, cost: 1.5e6, payback: null, runningSpend: { Alpha: 1.5e6 }, charmSpend: { Alpha: 1.5e6 }, buyerByPlayer: { Alpha: { gain: 0, se: 0, payback: null } } } }, t, Date.now(), panel.namesFrom({}, {}, { mooWeek: 'MooPass: one week' }));
    const mrow = bodyRows(tablesOf(mo).find((x) => x.includes('data-charm-mean')) || '')[0] || '', mplain = String(mrow).replace(/<span data-num="([^"]+)"[^>]*>[^<]*<\/span>/g, '$1').replace(/<[^>]+>/g, '');
    check('MooPass step: one week, the mean gain of its check, its payback, how far ahead each skill is, who it is for, and no Apply button', mplain.includes('MooPass: one week') && mplain.includes('20000 ± 2k on average') && mplain.includes('3 months') && mplain.includes('defense +0.043') && mplain.includes('Standard characters only') && !String(mrow).includes('data-whatif-apply') && String(mrow).includes('25 Bags of 10 Cowbells') && mo.includes('data-charms-apart'), mplain);
    check('MooPass left out: each with its reason', JSON.stringify(listRows(mo, 'whatIfCharmsNotTaken').map((r) => r[r.length - 1])) === JSON.stringify(['pays back too slowly', 'nobody sells the bags']), JSON.stringify(listRows(mo, 'whatIfCharmsNotTaken')));
    check('charms left out: each with its reason', JSON.stringify(listRows(ch, 'whatIfCharmsNotTaken').map((r) => [r[3], r[r.length - 1]])) === JSON.stringify([['3 months', 'another earns more'], ['—', 'earns no more than now'], ['—', 'pays back too slowly']]), JSON.stringify(listRows(ch, 'whatIfCharmsNotTaken')));
}

// Step 3 (items 18 to 25): change columns, one order, zero range, ±, precision, plain words, hours, closed list, first look.
{
    const leader = (o) => ({ id: 'x', player: 'Player 1', desc: 'Player 1 Magic 1 -> 2', change: null, cost: 0, seeds: 4, readingSeeds: 8, searchHours: 200, readHours: 400, hours: 600, tooFew: false, few: false, status: 'confirmed', reading: 100, low: 80, high: 120, buyerNet: 90, netLow: 70, netHigh: 110, payback: null, ...o });
    const pool = (o) => ({ key: 'Player 1:paid', size: 4, contending: 2, paused: 2, sortedBy: 'payback', leaders: [leader({})], ...o });
    const rec = (pools, o = {}) => ({ round: 3, simHours: 900, coverage: 0.99, readingMin: 8, candidates: { contending: 2, paused: 2 }, pools, ...o });
    const food = (slots) => ({ kind: 'foods', slots: slots.map(([index, item, trigger = null]) => ({ index, item, trigger })) });
    // A ruled-out candidate is not a row of the table (the heading counts it).
    const refHtml = panel.renderRounds(rec([pool({ leaders: [leader({ id: 'a' }), leader({ id: 'r', status: 'refuted' })] })]), t);
    check('ruled out: a refuted candidate is not listed in its pool table', bodyRows(tablesOf(refHtml)[0]).length === 1 && !refHtml.includes('data-status="refuted"'), String(bodyRows(tablesOf(refHtml)[0]).length));
    // fit / precision: no digit finer than the ±; a range that reaches 0 reads ≈ 0.
    check('fit: -2118 with a ± of 337412 is 0; 90412 is 90000; 1234 with 134 is 1230; 0.123456 with 0.0456 is 0.123', panel.fit(-2118, 337412) === 0 && panel.fit(90412, 337412) === 90000 && panel.fit(1234, 134) === 1230 && panel.fit(0.123456, 0.0456) === 0.123);
    // The margin is written in the figure's unit and decimals, rounded up from the raw error (one assertion per row of the case table).
    for (const [v, h, want] of [[2293000, 7500, '2,293k ± 8k'], [2293000, 7001, '2,293k ± 8k'], [2293000, 7000, '2,293k ± 7k'], [303000, 8200, '303k ± 9k'], [1488000, 12000, '1,488k ± 12k'],
        [303000, 300, '303k ± 1k'], [1230000, 45000, '1,230k ± 45k'], [1250000, 3000, '1,250k ± 3k'], [5400, 120, '5,400 ± 120'], [-2118000, 337412, '-2,120k ± 340k'],
        [12300000, 450000, '12M ± 1M'], [4.7, 0.12, '4.7 ± 0.2'], [4.7, 0.1, '4.7 ± 0.1'], [25000000000, 450000000, '25B ± 1B'], [5400000000, 120000000, '5,400M ± 120M']]) {
        const got = formatNumber(panel.fit(v, h), { iso: false }) + ' ± ' + panel.marginText(panel.fit(v, h), h);
        check(`margin: ${v} ± ${h} reads ${want}`, got === want, got);
    }
    check('margin: an error of 0 reads as the plain number (no unit to round up in)', panel.marginText(303000, 0) === '0');
    const zeroHtml = panel.renderRounds(rec([pool({ leaders: [leader({ status: 'zero', buyerNet: -2118, netLow: -339530, netHigh: 335294 }), leader({ id: 'y', buyerNet: 90412, netLow: -247000, netHigh: 427000 })] })]), t);
    const zr = bodyRows(tablesOf(zeroHtml)[0]);
    check('precision: a buyer\'s gain whose range reaches 0 reads "≈ 0 ± 337" (never -2,118 ± 337k), greyed', zr[0][4].startsWith('≈ 0 ± ') && !zr[0][4].includes('-2118') && zeroHtml.includes('<span class="whatif-dim">≈ 0 ± '), JSON.stringify(zr[0]));
    check('precision: 90412 ± 337000 also reaches 0 and reads ≈ 0; the ± has two digits', zr[1][4].startsWith('≈ 0 ± 340'), JSON.stringify(zr[1]));
    check('chart: every leader row carries its candidate id (data-cand), the chart marks and scrolls to it', (zeroHtml.match(/<tr data-status="[^"]*" data-cand="(?:x|y)"/g) || []).length === 2 && zeroHtml.includes('data-cand="y"'));
    check('zero range: the state says measuring, "no clear change yet" and its long wording are the tooltip, row greyed, never "checked on fresh runs"', zr[0][6] === 'measuring' && zeroHtml.includes('title="no clear change yet: not yet different from no change"') && /<tr data-status="zero" data-cand="[^"]*" class="whatif-dim">/.test(zeroHtml) && !zr[0][6].includes('fresh'), JSON.stringify(zr[0]));
    // columns: Change, Cost, Hours simulated, Shared loot gain per user, Buyer's gain, Payback, Status; no Seeds, no Range.
    const heads = [...tablesOf(zeroHtml)[0].slice(0, tablesOf(zeroHtml)[0].indexOf('</thead>')).matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    check('columns: the pool title (in place of Change) is the first header cell and the rest follow; no Seeds, no Range', /<thead><tr><th class="whatif-pool-title"[^>]*><b>Paid changes<\/b> <span class="whatif-chip">Player 1<\/span>/.test(tablesOf(zeroHtml)[0].slice(tablesOf(zeroHtml)[0].indexOf('<thead>'))) && !/>Change</.test(tablesOf(zeroHtml)[0].slice(0, tablesOf(zeroHtml)[0].indexOf('</thead>'))) && JSON.stringify(headsOf(tablesOf(zeroHtml)[0]).slice(1)) === JSON.stringify(['Cost', 'Hours simulated', 'Shared loot gain per user', "Buyer's gain", 'Payback', 'Status']), headsOf(tablesOf(zeroHtml)[0]).join('|'));
    check('columns: the rounds table\'s two gain heads carry the same help marks as the other tables (one definition)', tablesOf(zeroHtml)[0].includes('<span class="whatif-help" tabindex="0" data-tip="what the whole party\'s loot changes, per user; food and drink cost is not in it">?</span>') && tablesOf(zeroHtml)[0].includes('<span class="whatif-help" tabindex="0" data-tip="the buyer\'s loot share minus what the buyer spends on their own food and drink">?</span>'));
    check('hours: one cell with search + fresh runs, the split in its title only', zr[0][2] === '600' && zeroHtml.includes('title="200 h of search runs + 400 h of fresh runs"'), JSON.stringify(zr[0]));
    // the player is in the heading: no "Player 1" and no "(trigger kept)" in a row
    check('change: a pool of one player drops the player from the row; the heading names him', zr[0][0] === 'Magic 1 → 2' && txt(zeroHtml).includes('Paid changes Player 1'), JSON.stringify(zr[0]));
    // foods: one cell per slot, only the new food in a slot that changes
    const fp = pool({ leaders: [leader({ id: 'a', desc: 'Player 1 food: a -> donut (trigger kept)', change: food([[1, '/items/donut']]) }), leader({ id: 'b', desc: 'Player 1 food: ...', change: food([[0, '/items/cake'], [2, '/items/gummy', 'HP < 50%']]) })] });
    const fh = panel.renderRounds(rec([fp]), t);
    const fr = bodyRows(tablesOf(fh)[0]);
    const fheads = [...tablesOf(fh)[0].slice(0, tablesOf(fh)[0].indexOf('</thead>')).matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    check('foods: Slot 1 to Slot 3 columns, the new food only in the slot that changes, blank where it stays', fheads.slice(-3).join('|') === 'Slot 1|Slot 2|Slot 3' && fr[0].slice(0, 3).join('|') === '|donut|' && fr[1][0] === 'cake' && fr[1][1] === '' && fr[1][2].startsWith('gummy'), JSON.stringify(fr));
    check('foods: no "Player 1 food:" and no "(trigger kept)" on any row; a changed trigger is shown with its food', !txt(fh).includes('food:') && !txt(fh).includes('trigger kept') && fr[1][2] === 'gummy (HP < 50%)', JSON.stringify(fr[1]));
    // order and heading
    const oh = panel.renderRounds(rec([pool({ key: 'Player 1:free', sortedBy: 'buyerNet' }), pool({ key: 'Player 1:paid', sortedBy: 'payback' })]), t);
    const ohHeads = [...oh.matchAll(/<th class="whatif-pool-title"[^>]*>([^]*?)<\/th>/g)].map((m) => txt(m[1]));
    check('order: each pool heading says what it is sorted by', ohHeads.length === 2 && ohHeads[0].startsWith('Free changes Player 1') && ohHeads[0].includes('Contenders 2') && ohHeads[0].includes('Set aside 2') && ohHeads[0].includes("sorted by Buyer's gain, best first") && ohHeads[1].startsWith('Paid changes Player 1') && ohHeads[1].includes('sorted by Payback, best first'), ohHeads.join(' || '));
    // ± everywhere: no "low – high"
    const allHtml = zeroHtml + oh + panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], soFar: true, readingSeeds: 8, gainPerUser: 12, low: 9, high: 15, buyerNet: 40, netLow: 30, netHigh: 50 } }, drinks: {} } }, t, undefined, null, true);
    check('range: written with ± everywhere (rounds, Best so far), never "low – high"', !allHtml.includes(' – ') && allHtml.includes(' ± '));
    // Best so far: a buyer's gain whose range reaches 0
    const uncE = (o) => ({ items: [{ item: '/items/cake', trigger: null, slot: 0, same: true }], soFar: true, unchanged: true, unclear: true, candidate: [{ item: '/items/donut', trigger: null }], readingSeeds: 8, gainPerUser: 12, low: 9, high: 15, buyerNet: 40, netLow: 30, netHigh: 50, ...o });
    const resU = (e) => ({ ...result, rounds: { readingMin: 8 }, best: { foods: { Alpha: e }, drinks: {} } });
    const bz = panel.renderResult(resU(uncE({ readingSeeds: 8, buyerNet: 4, netLow: -30, netHigh: 38 })), t, undefined, null, true);
    check('best so far: a buyer\'s gain whose range reaches 0 has no row, and the title line says no clear change yet', !bestOf(bz, 'foods') && /data-best="foods" data-best-none>[^]*?no clear change yet/.test(bz) && !bz.includes('donut'), bz);
    // Each change alone / Best (final): the digits follow the error
    const fin = bodyRows(bestOf(panel.renderResult({ ...result, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], gainPerUser: 123456, sePerUser: 20000, buyerNet: 98765, buyerNetSe: 1234 } }, drinks: {} } }, t), 'foods'))[0];
    check('best (final): the figure is cut to the precision of its error and the margin is written in the unit of the figure, rounded up (123456 ± 20000 -> 123k ± 20k; 98765 ± 1234 -> 99k ± 2k; the test shows the figure as its exact number)', fin[2] === '123000 ± 20k' && fin[3] === '98800 ± 2k', JSON.stringify(fin));
    // the closed "Unknown cost, not ranked" list
    const ap = panel.renderResult({ ...result, apart: [{ id: 'q', player: 'Alpha', desc: 'Ring unknown', note: 'no price' }] }, t);
    check('apart: "Unknown cost, not ranked" starts closed behind one toggle, like the other lists', ap.includes('data-whatif-more="whatIfApart"') && /<table[^>]*id="whatIfApart" hidden>/.test(ap) && foldOf(ap, 'whatIfApart').includes('whatif-chip-n"><span data-num="1"') && foldOf(ap, 'whatIfApart').includes('data-show="Show" data-hide="Hide">Show</button>'), foldOf(ap, 'whatIfApart'));
    // the first look: a provisional record
    const fl = panel.renderRounds(rec([pool({ key: 'free', sortedBy: 'buyerNet', size: 240, contending: 240, paused: 0 })], { provisional: true, firstLook: { have: 37, total: 240 } }), t);
    check('first look: the head says "so far 37 of 240 candidates have a first figure", no contention counts, the pool shows its size', txt(fl).includes('first look: so far 37 of 240 candidates have a first figure') && !fl.includes('data-rounds="paused"') && txt(fl).includes('240 candidates'), txt(fl).slice(0, 300));
    // slots that stay: the current food greyed, "empty" greyed for a slot empty now and staying empty (rounds table)
    const cur = ['/items/cake', null, '/items/gummy'];
    const sh = panel.renderRounds(rec([pool({ leaders: [leader({ id: 'a', change: { ...food([[1, '/items/donut']]), current: cur } })] })]), t);
    const shr = bodyRows(tablesOf(sh)[0])[0];
    check('slots: a slot the candidate leaves shows the current food greyed; the changed slot is plain; no blank cell', shr.slice(0, 3).join('|') === 'cake|donut|gummy' && sh.includes('<td class="chg"><span class="whatif-dim">cake</span></td>') && sh.includes('<td class="chg">donut</td>') && !sh.includes('<td class="chg"></td>'), JSON.stringify(shr));
    const shEmpty = panel.renderRounds(rec([pool({ leaders: [leader({ id: 'a', change: { ...food([[0, '/items/donut']]), current: ['/items/cake', null, null] } })] })]), t);
    check('slots: a slot empty now and staying empty shows a greyed "empty"', (shEmpty.match(/<span class="whatif-dim">empty<\/span>/g) || []).length === 2, shEmpty);
    // Best foods and drinks: the same
    const bestSlots = (kind, e) => bodyRows(bestOf(panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: { foods: kind === 'foods' ? { Alpha: e } : {}, drinks: kind === 'drinks' ? { Alpha: e } : {} } }, t, undefined, null, true), kind))[0];
    const bf = { soFar: true, slots: 3, empty: [2], items: [{ item: '/items/cake', slot: 0, trigger: null, same: true }, { item: '/items/donut', slot: 1, trigger: null }], readingSeeds: 8, gainPerUser: 12, low: 9, high: 15, buyerNet: 40, netLow: 30, netHigh: 50 };
    const bfHtml = panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: { foods: { Alpha: bf }, drinks: { Alpha: { ...bf, items: bf.items.map(({ trigger, ...x }) => x) } } } }, t, undefined, null, true);
    check('Best foods and drinks: the unchanged slot is the current item greyed, the new one plain, an empty slot a greyed "empty"', (bfHtml.match(/<td class="chg"><span class="whatif-dim">cake<\/span><\/td><td class="chg">donut<\/td><td class="chg"><span class="whatif-dim">empty<\/span><\/td>/g) || []).length === 2, bfHtml);
    // the pick note: only when a player's pick is not the first row of the table
    const noteOf = (e, kind = 'foods') => panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: { foods: kind === 'foods' ? { Alpha: e } : {}, drinks: kind === 'drinks' ? { Alpha: e } : {} } }, t, undefined, null, true);
    const noteText = "This one is the search's pick on its search runs; the table above is ordered by the fresh runs.";
    check('pick note: shown under the table when the pick is not the first row, in foods and in drinks', txt(noteOf({ ...bf, notFirst: true })).includes(noteText) && txt(noteOf({ ...bf, notFirst: true }, 'drinks')).includes(noteText) && noteOf({ ...bf, notFirst: true }).includes('data-best-note="foods"'));
    check('pick note: not shown when the pick is the first row, or when the entry is final', !txt(noteOf(bf)).includes(noteText) && !txt(noteOf({ ...bf, soFar: false, notFirst: true })).includes(noteText));
    // progress row and heading in words
    const lab = (en) => (k, p) => t(k, p);
    // The round's state is no longer a word in the heading (pick 3, facts are chips): the heading has the Round figure, and a Running chip only while it runs.
    check('round labels: a finished heading shows round 3 with no Running chip; the first look shows round 3 and a Running chip', txt(panel.renderRounds(rec([pool({})]), t)).startsWith('Search roundsRound 3') && !txt(panel.renderRounds(rec([pool({})]), t)).startsWith('Search roundsRound 3Running') && txt(fl).startsWith('Search roundsRound 3Running'), txt(panel.renderRounds(rec([pool({})]), t)).slice(0, 80) + ' | ' + txt(fl).slice(0, 80));
    const pr = panel.renderParts({ state: 'running', progress: { parts: [{ kind: 'foods', state: 'running', round: 9, phase: 'search', contending: 4, paused: 1, dropped: 2, runs: 10, simHours: 50, runsPlanned: 0, runsDone: 0 }, { kind: 'drinks', state: 'done', round: 8, contending: 4, paused: 1, dropped: 2, runs: 10, simHours: 50, runsPlanned: 0, runsDone: 0 }] } }, t);
    const prRows = partRows(pr);
    check('round labels: the progress row says its round and that it runs (round 9, a running chip), a finished stage its round and a done chip (round 8)', prRows[0].round === '9' && prRows[0].cls === 'running' && prRows[0].stKey === 'running' && prRows[1].round === '8' && prRows[1].cls === 'done' && prRows[1].st === t('progress.st.done'), JSON.stringify(prRows.map((r) => [r.round, r.cls, r.st])));
    // One cell "value ± error" in the Best tables too (final and so far), no separate error column.
    const bestFin = panel.renderResult({ ...result, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], gainPerUser: 123456, sePerUser: 20000, buyerNet: 98765, buyerNetSe: 1234 } }, drinks: {} } }, t);
    const bestHeads = (h) => headsOf(bestOf(h, 'foods'));
    check('best: two gain columns, "value ± error" in one cell, no "± error" column, final and so far', JSON.stringify(bestHeads(bestFin)) === JSON.stringify(['Player', 'Slot 1', 'Shared loot gain per user', "Buyer's gain", '']) && !bestFin.includes('± error') && bodyRows(bestOf(bestFin, 'foods'))[0].length === 5 && bestHeads(bfHtml).length === 7 && !bfHtml.includes('± error'), bestHeads(bestFin).join('|'));
    // Status "party loses loot": the shared gain's whole range is below 0, whatever the buyer's gain reads.
    const loHtml = panel.renderRounds(rec([pool({ leaders: [leader({ id: 'l', status: 'loses', reading: -640000, low: -930000, high: -350000, buyerNet: 5, netLow: -270000, netHigh: 270000 })] })]), t);
    const lor = bodyRows(tablesOf(loHtml)[0])[0];
    check('loses: the state says measuring, "party loses loot" and its long wording are the tooltip, the row keeps its figures and is not greyed', lor[6] === 'measuring' && lor[3].startsWith('-640000') && /<tr data-status="loses" data-cand="[^"]*">/.test(loHtml) && loHtml.includes('title="party loses loot: the shared loot per user falls, even though the buyer\'s own gain is not clearly different from 0"'), JSON.stringify(lor));
    // Stages the user ended: Best foods heading and one line per other stage; a party-ordered pool list is drawn in the order the core gave.
    const endHtml = panel.renderResult({ ...result, endedByUser: { foods: 3, screen: 2, 'greedy step 1': 4 }, rounds: { readingMin: 8 }, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null, slot: 0 }], slots: 1, gainPerUser: 5, sePerUser: 1, buyerNet: 4, buyerNetSe: 1 } }, drinks: {} } }, t);
    check('ended by you: the Best foods heading, and a line for the screen and for each greedy step, say after which round', /data-ended="foods"><span class="whatif-chip">Ended by you<\/span><span class="whatif-help"[^>]*data-tip="ended by you after round 3">\?<\/span>/.test(endHtml) && /data-ended="screen">Change 1 · ended by you after round 2</.test(endHtml) && /data-ended="greedy step 1">Change 2 · ended by you after round 4</.test(endHtml) && !panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: { foods: {}, drinks: {} } }, t).includes('ended by you'), endHtml);
    // Once the user has ended the stage the heading no longer says "so far": "ended by you after round N" alone (a stage still running keeps "so far").
    const soFarBest = { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null, slot: 0 }], slots: 1, soFar: true, gainPerUser: 5, buyerNet: 4, low: 1, high: 9, netLow: 1, netHigh: 7, readingSeeds: 9 } }, drinks: {} };
    const bestHead = (h) => { const i = h.indexOf('data-best="foods"'); return tipsIn(h.slice(h.lastIndexOf('<div class="whatif-h whatif-chips">', i), i)); };
    const runHtml = panel.renderResult({ ...result, rounds: { readingMin: 8 }, best: soFarBest }, t, Date.now(), null, true), endSoFarHtml = panel.renderResult({ ...result, endedByUser: { foods: 2 }, rounds: { readingMin: 8 }, best: soFarBest }, t, Date.now(), null, true);
    check('ended by you: a stage that is still running says "so far"; once ended by the user its heading says "ended by you after round 2" alone, no "so far"', bestHead(runHtml).includes('so far') && !bestHead(endSoFarHtml).includes('so far') && bestHead(endSoFarHtml).includes('ended by you after round 2'), bestHead(endSoFarHtml));
    const tFor = (l) => (key, params = {}) => { const s = lookup(locales[l], key); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k])) : '#' + key; };
    for (const l of ['pt', 'zh']) check(`ended by you: ${l} renders the mark without a missing key`, !panel.renderResult({ ...result, endedByUser: { foods: 3 }, rounds: { readingMin: 8 }, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null, slot: 0 }], slots: 1, gainPerUser: 5, sePerUser: 1, buyerNet: 4, buyerNetSe: 1 } }, drinks: {} } }, tFor(l)).includes('#result.endedByUser'));
    // "Accept current winner": the pick is taken as it is, marked "accepted as is" in the steps table and the Best table (en/pt/zh); a pick the search locked has no mark.
    const asIsRes = { ...result, steps: [{ ...result.steps[0], acceptedAsIs: true }, result.steps[1]], rounds: { readingMin: 8 }, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null, slot: 0 }], slots: 1, gainPerUser: 5, sePerUser: 1, buyerNet: 4, buyerNetSe: 1, acceptedAsIs: true }, Beta: { items: [{ item: '/items/donut', trigger: null, slot: 0 }], slots: 1, gainPerUser: 5, sePerUser: 1, buyerNet: 4, buyerNetSe: 1 } }, drinks: {} } };
    const asIsCount = (h) => (h.match(/data-accepted-as-is/g) || []).length;
    check('accepted as is: the mark shows once in the steps table (the accepted step only) and once in the Best table (the accepted player only), en', asIsCount(panel.renderResult(asIsRes, t)) === 2 && panel.renderResult(asIsRes, t).includes(locales.en.result.acceptedAsIs) && asIsCount(panel.renderResult(result, t)) === 0, String(asIsCount(panel.renderResult(asIsRes, t))));
    const closeRes = { ...result, steps: [{ ...result.steps[0], closeTo: ['Beta legs'] }, result.steps[1]] };
    for (const l of ['en', 'pt', 'zh']) { const h = panel.renderResult(closeRes, tFor(l)); check(`almost equal: ${l} marks the one step, with the other change's name`, (h.match(/data-close-to/g) || []).length === 1 && h.includes(locales[l].result.closeTo.replace('{{changes}}', 'Beta legs')) && !panel.renderResult(result, tFor(l)).includes('data-close-to')); }
    for (const l of ['pt', 'zh']) check(`accepted as is: ${l} writes the mark in its own words, without a missing key`, panel.renderResult(asIsRes, tFor(l)).includes(locales[l].result.acceptedAsIs) && !panel.renderResult(asIsRes, tFor(l)).includes('#result.acceptedAsIs') && locales[l].result.acceptedAsIs !== locales.en.result.acceptedAsIs);
    // A Skip says "ended by you during round N, its finished runs kept" (N = the rounds finished + 1, so 1 when pressed in round 1); an Accept keeps "after round N".
    const skipRes = { ...result, endedByUser: { foods: 0, screen: 0 }, endedBySkip: { foods: true, screen: true }, rounds: { readingMin: 8 }, best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null, slot: 0 }], slots: 1, gainPerUser: 5, sePerUser: 1, buyerNet: 4, buyerNetSe: 1 } }, drinks: {} } };
    const early = panel.renderResult(skipRes, t), later = panel.renderResult({ ...skipRes, endedByUser: { foods: 2, screen: 2 } }, t);
    check('ended by you: a Skip in round 1 reads "ended by you during round 1, its finished runs kept" on the Best heading and the screen line, en', /data-ended="foods"><span class="whatif-chip">Ended by you<\/span><span class="whatif-help"[^>]*data-tip="ended by you during round 1, its finished runs kept">\?<\/span>/.test(early) && /data-ended="screen">Change 1 · ended by you during round 1, its finished runs kept</.test(early) && !early.includes('after round 0') && !early.includes('before the first round'), early.slice(0, 200));
    check('ended by you: a Skip after 2 finished rounds reads "during round 3", an Accept after 2 reads "after round 2"', later.includes('ended by you during round 3, its finished runs kept') && panel.renderResult({ ...skipRes, endedBySkip: {}, endedByUser: { foods: 2, screen: 2 } }, t).includes('ended by you after round 2'));
    for (const l of ['pt', 'zh']) check(`ended by you: a Skip in ${l} uses its own line, without a missing key`, panel.renderResult(skipRes, tFor(l)).includes(locales[l].result.endedByUserDuring.replace('{{n}}', '1')) && !panel.renderResult(skipRes, tFor(l)).includes('#result.endedByUser') && locales[l].result.endedByUserDuring !== locales.en.result.endedByUserDuring && locales[l].result.endedByUserEarly === undefined);
    // Every empty list is ONE grey line "None." (one helper, listTable): no header row over nothing, no label of its own.
    const noneOf = (h) => (h.match(/<div class="whatif-dim" data-none>None\.<\/div>/g) || []).length;
    const allWeak = { ...result, singles: result.singles.filter((s) => !s.accepted) };
    const wh = panel.renderResult(allWeak, t, Date.now(), null, false);
    const eachOf = (h) => [...h.matchAll(/<table[^>]*whatif-each[^>]*>([^]*?)<\/table>/g)];
    check('empty list: Each change alone with nothing accepted is the line "None.", the grey rows still behind their toggle, no table in view', noneOf(wh) === 1 && eachOf(wh).length === 1 && /<table[^>]*id="whatIfMoreSingles" hidden>/.test(wh) && wh.includes('data-whatif-more="whatIfMoreSingles"') && !/Paid changes|Free changes/.test(wh));
    check('empty list: with something accepted the table stands and no "None." line is drawn', noneOf(panel.renderResult(result, t)) === 0 && eachOf(panel.renderResult(result, t)).length === 1);
    const noSingles = panel.renderResult({ ...result, singles: [] }, t);
    check('empty list: no singles at all is the existing "No changes were measured." line, no table', !noSingles.includes('whatif-each') && noSingles.includes(locales.en.result.noSingles));
    for (const l of ['en', 'pt', 'zh']) check(`empty list: ${l} has the word`, typeof locales[l].result.none === 'string' && locales[l].result.none.length > 0 && panel.renderResult(allWeak, tFor(l)).includes('data-none>' + locales[l].result.none));
    // The part's own line for a stage the user skipped: "round N · ended by you" in place of "round N finished" (en/pt/zh).
    const plainHtml = (h) => h.replace(/<[^>]+>/g, '');
    const skRow = { kind: 'foods', state: 'done', round: 1, phase: 'search', contending: 2, paused: 0, dropped: 0, runs: 5, simHours: 20, skipped: true };
    for (const l of ['en', 'pt', 'zh']) {
        const h = partRows(panel.renderParts({ state: 'running', progress: { parts: [skRow] } }, tFor(l))), h3 = partRows(panel.renderParts({ state: 'running', progress: { parts: [{ ...skRow, round: 3 }] } }, tFor(l)));
        const P = locales[l].progress;
        check(`part line: a skipped one-round stage is one row, "ended by you", its counts, no zero count, no In the running count (its race is over), no "round 1", no "done", ${l}`, h.length === 1 && JSON.stringify([h[0].mark, h[0].label, h[0].st, h[0].round, h[0].runs, h[0].hours, h[0].cont, h[0].paused, h[0].dropped]) === JSON.stringify(['✓', P.partFoods, P.st.ended, '', '5', '20', '', '', '']) && h[0].st !== P.st.done, JSON.stringify(h));
        check(`part line: a skipped stage of several rounds reads "round N · ended by you", ${l}`, h3[0].round === '3' && h3[0].st === P.st.ended && h3[0].st !== P.st.done, JSON.stringify(h3));
    }
    {
        // A finished race stage of several rounds says "round N finished"; a running one keeps its live counts, the phase and the buttons on the same line.
        const done = partRows(panel.renderParts({ state: 'done', progress: { parts: [{ kind: 'screen', state: 'done', round: 4, phase: 'search', contending: 0, paused: 3, dropped: 7, runs: 50, simHours: 900 }] } }, t));
        check('part line: a finished race of several rounds is one row with its counts, no zero count and no In the running nor Set aside count (its race is over)', done.length === 1 && JSON.stringify([done[0].mark, done[0].label, done[0].st, done[0].round, done[0].runs, done[0].hours, done[0].cont, done[0].paused, done[0].dropped]) === JSON.stringify(['✓', 'Change 1', 'Done', '4', '50', '900', '', '', '7']), JSON.stringify(done));
        const run = panel.renderParts({ state: 'running', progress: { parts: [{ kind: 'screen', state: 'running', round: 2, phase: 'search', contending: 9, paused: 1, dropped: 0, runs: 12, simHours: 80, acceptable: 0 }] } }, t);
        const rr = partRows(run);
        check('part line: a running race is one row with label, round, phase (its state chip), counts and its button, no text cell', rr.length === 1 && JSON.stringify([rr[0].mark, rr[0].label, rr[0].st, rr[0].round, rr[0].runs, rr[0].hours, rr[0].cont, rr[0].paused, rr[0].dropped]) === JSON.stringify(['▶︎', 'Change 1', 'Searching', '2', '12', '80', '9', '1', '']) && rr[0].btns.includes('data-whatif-done="skip"') && !run.includes('whatif-part-text'), JSON.stringify(rr));
    }
    check('picks part: gone (each row carries its own check): no partPicks or picksNoneConfirmed string in any language', ['en', 'pt', 'zh'].every((l) => !('partPicks' in locales[l].progress) && !('picksNoneConfirmed' in locales[l].progress)));
    const stKeys = ['contending', 'paused', 'confirmed', 'few', 'first', 'tooFew', 'zero', 'loses'];
    for (const l of ['en', 'pt', 'zh']) check(`status words: ${l} has every status word and its tooltip, one or two words for the six a user sees`, stKeys.every((k) => typeof locales[l].rounds.status[k] === 'string' && typeof locales[l].rounds.status[k + 'Tip'] === 'string') && (l !== 'en' || stKeys.every((k) => locales.en.rounds.status[k].split(' ').length <= 4)));
    check('status words: the five of the list, en', JSON.stringify(['confirmed', 'zero', 'loses', 'contending', 'paused'].map((k) => locales.en.rounds.status[k])) === JSON.stringify(['clear gain', 'no clear change yet', 'party loses loot', 'still measuring', 'set aside']));
    const ordHtml =panel.renderRounds(rec([pool({ key: 'Zed:free' }), pool({ key: 'Zed:paid' }), pool({ key: 'Amy:free' })]), t);
    const poolHeads = [...ordHtml.matchAll(/<th class="whatif-pool-title"[^>]*><b>([^<]*)<\/b> <span class="whatif-chip">([^<]*)<\/span>/g)].map((x) => x[2] + ' ' + x[1]);
    check('party order: the pool tables are drawn in the order the core gave them (Zed, Zed, Amy), not sorted by name', poolHeads.join("|") === "Zed Free changes|Zed Paid changes|Amy Free changes", poolHeads.join("|"));
    const loBest = panel.renderResult(resU(uncE({ readingSeeds: 8, loses: true, gainPerUser: -640000, low: -930000, high: -350000, buyerNet: 5, netLow: -270000, netHigh: 270000 })), t, undefined, null, true);
    check('loses: Best so far has no row for a leader that costs the party loot either', !bestOf(loBest, 'foods') && /data-best="foods" data-best-none>/.test(loBest) && !loBest.includes('party loses loot'));
    check('loses: pt and zh have the status and its tooltip', ['pt', 'zh'].every((l) => typeof locales[l].rounds.status.loses === 'string' && typeof locales[l].rounds.status.losesTip === 'string'));
    // Item 27: a search that is stopped, done or failed has no Running line, whatever its last progress record says.
    const raceRow = { kind: 'foods', state: 'running', round: 4, phase: 'search', contending: 3, paused: 1, dropped: 0, runs: 12, simHours: 60, runsPlanned: 0, runsDone: 0 };
    const stepRow = { kind: 'screen', state: 'running', runsPlanned: 100, runsDone: 40 };
    const prog = (state) => ({ state, error: state === 'error' ? 'boom' : undefined, progress: { stage: 'foods', parts: [raceRow, stepRow, { kind: 'drinks', state: 'waiting' }], secondsPerRun: 1.5, elapsedSeconds: 30 } });
    for (const state of ['stopped', 'error']) {
        const h = panel.renderProgress(prog(state), t);
        check(`stopped (${state}): no element of the progress area reads Running`, !/Running/.test(txt(h)) && !/round \d+ running/.test(txt(h)) && !h.includes('data-whatif-done') && !h.includes('whatif-part-running'), txt(h));
        // The search's state word is in the window's state chip (#whatIfState, whatif-window.mjs); here the rows keep their figures, each marked Stopped.
        const rows = partRows(h);
        check(`stopped (${state}): the two running rows read Stopped and keep their figures (round 4, 12 runs, 60 sim. hours; 40 / 100 runs)`, rows.length === 3 && rows[0].st === 'Stopped' && rows[1].st === 'Stopped' && bodyRows(h)[0].slice(3, 6).join('|') === '4|12|60' && bodyRows(h)[1][4] === '40 / 100' && (h.match(/data-state="halted"/g) || []).length === 2, JSON.stringify(bodyRows(h)));
    }
    const live = panel.renderProgress(prog('running'), t);
    // The state word Running is in the window's state chip (whatif-window.mjs); the part count is the head's Stage figure.
    check('running: the head says Stage 1 / 3, the race row reads Searching at round 4 and has its button', txt(live).startsWith('Search progressStage 1 / 3') && live.includes('data-whatif-done') && partRows(live)[0].st === 'Searching' && bodyRows(live)[0][3] === '4', txt(live));
    check('stopped, no parts yet: the plain line says Stopped', !/Running/.test(txt(panel.renderProgress({ state: 'stopped', progress: { stage: 'start', candidatesLeft: null, runsDone: 0, runsPlanned: 0 } }, t))));
    const mainJs = read('src/main.js');
    check('stopped: a resumed search with no report yet drops the old stopped mark, never on a report put on show from Earlier searches (main.js)', /status\.state === 'running' && view\.resultRunning === 'stopped' && \(away \|\| !whatIf\.resultLoaded\)\) show\(view\.result, true\)/.test(mainJs));
    for (const l of ['pt', 'zh']) check(`stopped: ${l} has the stopped round label`, typeof locales[l].rounds.roundStopped === 'string' && typeof locales.en.rounds.roundStopped === 'string');
    // Item 28: the pool's title is the header of its own table, in place of the Change column's header.
    const titled = panel.renderRounds(rec([pool({ key: 'Zed:free', size: 351, contending: 100, paused: 251 }), pool({ key: 'Zed:paid' })]), t);
    const headOf = (h) => h.slice(h.indexOf('<thead>'), h.indexOf('</thead>'));
    check('pool title: it is the first header cell of its own table, not a line above it; no Change header', tablesOf(titled).length === 2 && tablesOf(titled).every((tb) => /^<thead><tr><th class="whatif-pool-title"[^>]*><b>(Free|Paid) changes<\/b> <span class="whatif-chip">Zed<\/span>/.test(tb.slice(tb.indexOf('<thead>')))) && !titled.includes('<div class="small"><b>Zed') && !/>Change</.test(titled), titled.slice(0, 400));
    const foodTitled = panel.renderRounds(rec([pool({ key: 'Zed:free', leaders: [leader({ id: 'a', change: { ...food([[1, '/items/donut']]), current: cur } })] })]), t);
    check('pool title: a foods table puts it over the slot columns (colspan 3), the slot names on a second header row', /<th class="whatif-pool-title" colspan="3"/.test(foodTitled) && headOf(foodTitled).includes('<tr><th>Slot 1</th><th>Slot 2</th><th>Slot 3</th></tr>') && headOf(foodTitled).includes('rowspan="2"'), headOf(foodTitled));
    const sing = (n) => panel.renderRounds(rec([pool({ key: 'free', sortedBy: 'buyerNet', size: n, contending: n, paused: 0 })], { provisional: true, firstLook: { have: n, total: n } }), t);
    check('singular: "1 candidate" on the pool title and in the first look head, "2 candidates" for two', sing(1).includes('<span class="whatif-chip">1 candidate</span>') && !sing(1).includes('1 candidates') && txt(sing(1)).includes('of 1 candidate has') && sing(2).includes('<span class="whatif-chip">2 candidates</span>'), txt(sing(1)).slice(0, 300));
    check('singular: 1 swap skipped, 1 player skipped', txtTips(panel.renderResult({ ...result, dominated: [{ player: 'Alpha', desc: 'x' }] }, t)).includes('1 swap skipped') && txtTips(panel.renderResult({ ...result, skippedNoExport: [{ lever: 'owned', players: ['Alpha'] }] }, t)).includes('1 player skipped'), '');
    const oneKeys = ['progress.optionsLeft', 'progress.upTo', 'progress.runsOf', 'progress.runsCount', 'progress.hoursCount', 'rounds.firstLook', 'rounds.poolSize', 'result.dominated', 'result.otherStyle', 'result.noSinglesYet', 'result.singlesNotShownYet', 'result.skippedNoExport', 'age.days', 'age.hours', 'age.minutes'];
    for (const l of ['en', 'pt', 'zh']) check(`singular: ${l} has the One key of every counted noun (${oneKeys.length}), and the singular text drops the plural ending (not en/pt equal)`, oneKeys.every((k) => typeof lookup(locales[l], k + 'One') === 'string') && (l === 'zh' || oneKeys.every((k) => lookup(locales[l], k + 'One') !== lookup(locales[l], k))), oneKeys.filter((k) => typeof lookup(locales[l], k + 'One') !== 'string').join(','));
    check('singular: pt and zh read right for 1', lookup(locales.pt, 'rounds.poolSizeOne') === '{{n}} candidata' && lookup(locales.pt, 'progress.runsCountOne') === '{{n}} execução' && lookup(locales.zh, 'rounds.poolSizeOne') === '{{n}} 个候选');
    // plain words: none of the old terms in any of the three languages
    const words = (l) => Object.entries(flat({ rounds: locales[l].rounds, progress: locales[l].progress })).filter(([k]) => k !== 'progress.partHalving').map(([, v]) => String(v).replace(/\{\{[^}]*\}\}/g, ''));
    const old = { en: /seeds?\b|contention|reading|dropped|refuted/i, pt: /semente|leitura/i, zh: /种子|读数|淘汰/ };
    for (const l of ['en', 'pt', 'zh']) check(`plain words (${l}): the rounds and progress strings do not use seeds, reading, contention or dropped`, !words(l).some((s) => old[l].test(s)), words(l).filter((s) => old[l].test(s)).join(' | '));
}

// Strings: every key the window uses (rendered above, plus main.js and index.html) exists in en, pt and zh.
for (const m of read('src/main.js').matchAll(/whatIfT\('([\w.]+)'[,)]/g)) used.add(m[1]);
for (const m of read('index.html').matchAll(/data-i18n="common:whatIf\.([\w.]+)"/g)) used.add(m[1]);
for (const l of panel.LEVERS) { used.add('lever.' + l.id + '.name'); used.add('lever.' + l.id + '.desc'); }
for (const s of ['running', 'stopped', 'done', 'error']) used.add('state.' + s);
for (const k of ['age.days', 'result.pricesSnapshot', 'result.pricesCommitted']) used.add(k);
for (const lang of ['en', 'pt', 'zh']) {
    const missing = [...used].filter((k) => typeof lookup(locales[lang], k) !== 'string');
    check(`strings: ${lang} has every key the window uses (${used.size})`, missing.length === 0, missing.join(', '));
}
check('strings: en, pt and zh have the same keys', ['pt', 'zh'].every((l) => JSON.stringify(Object.keys(JSON.stringify(locales[l]) ? flat(locales[l]) : {}).sort()) === JSON.stringify(Object.keys(flat(locales.en)).sort())));
function flat(o, p = '') { return Object.entries(o).reduce((a, [k, v]) => (typeof v === 'object' ? { ...a, ...flat(v, p + k + '.') } : { ...a, [p + k]: v }), {}); }

// The page: the button is hidden until the runner answers, the window and its parts exist, and main.js starts it.
{
    const html = read('index.html');
    check('page: the What-if button is hidden by default', /id="buttonWhatIf"[^>]*style="display: none;"/.test(html));
    {
        const params = { slots: [{ id: '1', name: 'A', json: JSON.stringify({ player: {} }) }], goal: 'profit', budgets: { A: 100 }, levers: ['foods'], zone: 'z', tier: 1, exports: {}, maxPayback: '365' };
        check(`settingsKey: the prices are not a setting (a marketplace in the params changes nothing); a budget is`, panel.settingsKey(params) === panel.settingsKey({ ...params, marketplace: { marketData: {}, timestamp: 1 } }) && panel.settingsKey(params) !== panel.settingsKey({ ...params, budgets: { A: 101 } }) && !panel.settingsKey(params).includes(`marketplace`));
    }
    check('page: the window and its parts', ['whatIfModal', 'selectWhatIfGoal', 'whatIfBudgets', 'whatIfLevers', 'buttonWhatIfSearch', 'selectWhatIfResult', 'whatIfProgress', 'whatIfResult', 'whatIfDiff'].every((id) => html.includes(`id="${id}"`)));
    const main = read('src/main.js');
    check('page: main.js starts the window', /\ninitWhatIf\(\);/.test(main));
    check('page: Apply saves the current tab first', /function whatIfSlots[\s\S]*?savePreviousPlayer\(currentPlayerTabId\)/.test(main));
    check('levers: no seals or labyrinth', !panel.LEVERS.some((l) => /seal|labyrinth/i.test(l.id)));
}

// Game names in the descriptions (generic fixtures; the real game bundles of js/i18n.js, run as locale-coverage.mjs does).
{
    const context = { document: { addEventListener() {} } };
    vm.runInNewContext(read('js/i18n.js') + '\n;globalThis.__bundles = { en: Wa.en.translation, pt: Pa, zh: Wa.zh.translation };', context);
    const { en, pt, zh } = context.__bundles;
    const N = { en: panel.namesFrom(en, en), pt: panel.namesFrom(pt, en) };
    const players = ['Alpha', 'Beta'];
    const L = (lng, desc, p = players) => panel.localizeDesc(desc, N[lng], p);
    const boots = 'Alpha feet pathseeker_boots_refined +12 -> cotton_boots +0';
    check('names: an equipment swap shows the slot and the item names, the refined one with the page\'s own mark (en)',
        L('en', boots) === 'Alpha Feet Pathseeker Boots ★ +12 -> Cotton Boots +0', L('en', boots));
    check('names: the same in pt', L('pt', boots) === `Alpha ${pt.equipmentTypeNames['/equipment_types/feet']} ${pt.itemNames['/items/pathseeker_boots_refined']} +12 -> ${pt.itemNames['/items/cotton_boots']} +0` &&
        L('pt', boots) !== L('en', boots), L('pt', boots));
    check('names: an ability level and a learned book',
        L('en', 'Beta poke 5 -> 6') === 'Beta Poke 5 -> 6' && L('en', 'Beta ability 2 empty -> learn fireball 30') === 'Beta ability 2 empty -> learn Fireball 30', L('en', 'Beta ability 2 empty -> learn fireball 30'));
    check('names: an owned item, a skill and the ability order',
        L('en', 'Beta ring ring_of_rare_find +3 -> owned ring_of_rare_find +5') === `Beta ${en.itemNames['/items/ring_of_rare_find']} +3 -> owned ${en.itemNames['/items/ring_of_rare_find']} +5` &&
        L('en', 'Alpha magic 60 -> 61') === 'Alpha Magic 60 -> 61' && L('en', 'Alpha ability order poke, fireball') === 'Alpha ability order Poke, Fireball', L('en', 'Alpha ability order poke, fireball'));
    // The slot's word only where the item worn does not say it already.
    for (const [lng, desc, want] of [
        ['en', 'Alpha ring ring_of_rare_find +0 -> ring_of_critical_strike +0', 'Alpha Ring Of Rare Find +0 -> Ring Of Critical Strike +0'],
        ['en', 'Alpha earrings earrings_of_gathering +1 -> earrings_of_rare_find +2', 'Alpha Earrings Of Gathering +1 -> Earrings Of Rare Find +2'],
        ['en', 'Alpha neck necklace_of_wisdom +3 -> necklace_of_speed +3', 'Alpha Necklace Of Wisdom +3 -> Necklace Of Speed +3'],
        ['en', 'Alpha body crimson_plate_body +3 -> +5', 'Alpha Crimson Plate Body +3 -> +5'],
        ['en', 'Alpha head cotton_hat +2 -> +5', 'Alpha Head Cotton Hat +2 -> +5'],
        ['en', 'Alpha ring empty -> ring_of_rare_find +0', 'Alpha Ring empty -> Ring Of Rare Find +0'],
        ['en', 'Alpha neck necklace_of_wisdom +3 -> +4 + Alpha ring ring_of_rare_find +0 -> +1', 'Alpha Necklace Of Wisdom +3 -> +4 + Alpha Ring Of Rare Find +0 -> +1'],
        ['pt', 'Alpha ring ring_of_rare_find +0 -> +1', `Alpha ${pt.itemNames['/items/ring_of_rare_find']} +0 -> +1`],
        ['zh', 'Alpha ring ring_of_rare_find +0 -> +1', `Alpha ${zh.itemNames['/items/ring_of_rare_find']} +0 -> +1`],
    ]) check(`names (${lng}): the slot word shows once: ${desc}`, panel.localizeDesc(desc, lng === 'zh' ? panel.namesFrom(zh, en) : N[lng], players) === want, panel.localizeDesc(desc, lng === 'zh' ? panel.namesFrom(zh, en) : N[lng], players));
    check('rounds: a leader\'s change reads in the game names, the player kept in front', panel.renderRounds({ round: 1, pools: [{ key: 'free', size: 1, contending: 1, paused: 0, leaders: [{ player: 'Alpha', desc: 'Alpha drink 1 stamina_coffee -> empty', cost: 0, seeds: 4, readingSeeds: 8, status: 'contending', reading: 5, low: 1, high: 9 }] }] }, t, N.en).includes(`<span class="whatif-chip">Alpha</span> <span class="whatif-from">drink 1 ${en.itemNames['/items/stamina_coffee']}</span><span class="whatif-arrow">→</span><span class="whatif-to">empty</span>`));
    // A change of several parts (a shrine row's all five) gets an arrow per part, never a raw "->" after the first one.
    { const html = panel.renderRounds({ round: 1, pools: [{ key: 'free', size: 1, contending: 1, paused: 0, leaders: [{ player: 'Alpha', desc: 'Alpha force 1 -> 2, rarity 1 -> 2, tempo 1 -> 2', cost: 0, seeds: 4, readingSeeds: 8, status: 'contending', reading: 5, low: 1, high: 9 }] }] }, t, N.en);
    check('rounds: a change of several parts has an arrow per part and no raw ->', (html.match(/<span class="whatif-arrow">→<\/span>/g) || []).length === 3 && !html.includes('-&gt;') && (html.match(/<span class="whatif-to">2<\/span>/g) || []).length === 3, html.slice(html.indexOf('whatif-from') - 20, html.indexOf('whatif-from') + 400)); }
    check('names: a drink swap, "empty" stays', L('en', 'Alpha drink 1 stamina_coffee -> empty') === `Alpha drink 1 ${en.itemNames['/items/stamina_coffee']} -> empty`, L('en', 'Alpha drink 1 stamina_coffee -> empty'));
    check('names: a house room is written as its English name and shown in the page\'s language',
        L('en', 'Alpha Dairy Barn 3 -> 4') === 'Alpha Dairy Barn 3 -> 4' && L('pt', 'Alpha Dairy Barn 3 -> 4') === `Alpha ${pt.houseRoomNames['/house_rooms/dairy_barn']} 3 -> 4` && pt.houseRoomNames['/house_rooms/dairy_barn'] !== 'Dairy Barn');
    const trig = 'Alpha poke trigger: self puncture >= 1 AND targeted_enemy current_hp <= 50';
    check('names: a trigger desc reads its owner as an item or ability and its terms as dependency and condition (a condition id can also be an ability id)',
        L('en', trig) === `Alpha Poke trigger: ${en.combatTriggerDependencyNames['/combat_trigger_dependencies/self']} ${en.combatTriggerConditionNames['/combat_trigger_conditions/puncture']} >= 1 AND ${en.combatTriggerDependencyNames['/combat_trigger_dependencies/targeted_enemy']} ${en.combatTriggerConditionNames['/combat_trigger_conditions/current_hp']} <= 50` &&
        en.combatTriggerConditionNames['/combat_trigger_conditions/puncture'] !== en.abilityNames['/abilities/puncture'], L('en', trig));
    check('names: with no window strings a trigger change keeps the runner\'s English words (drop, game default, always)', L('en', 'Alpha poke trigger: drop self puncture >= 1').includes('trigger: drop ') && L('en', 'Alpha poke trigger: game default (always)') === 'Alpha Poke trigger: game default (always)');
    {   // A trigger change reads whole in the page's language: our words from the locale files (whatIf.trig), the game's from js/i18n.js.
        const words = (lng) => { const w = JSON.parse(read(`locales/${lng}/common.json`)).whatIf.trig; return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v.replace('{{x}}', '{x}')])); };
        const W = { pt: panel.namesFrom(pt, en, { trig: words('pt') }), zh: panel.namesFrom(zh, en, { trig: words('zh') }), en: panel.namesFrom(en, en, { trig: words('en') }) };
        const T = (lng, d) => panel.localizeDesc(d, W[lng], players, 'Alpha');
        const g = (b, table, id) => b[table][id];
        const self = (b) => g(b, 'combatTriggerDependencyNames', '/combat_trigger_dependencies/self'), hp = (b) => g(b, 'combatTriggerConditionNames', '/combat_trigger_conditions/current_hp');
        const poke = (b) => g(b, 'abilityNames', '/abilities/poke'), active = (b) => g(b, 'combatTriggerComparatorNames', '/combat_trigger_comparators/is_active');
        const cases = {
            'Alpha poke trigger: game default (always)': { pt: `${poke(pt)} gatilho: padrão do jogo (Sempre)`, zh: `${poke(zh)} 触发条件: 游戏默认（始终）` },
            'Alpha poke trigger: drop self current_hp <= 60': { pt: `${poke(pt)} gatilho: remover ${self(pt)} ${hp(pt)} <= 60`, zh: `${poke(zh)} 触发条件: 删除 ${self(zh)} ${hp(zh)} <= 60` },
            'Alpha poke trigger: add self current_hp >= 5': { pt: `${poke(pt)} gatilho: adicionar ${self(pt)} ${hp(pt)} >= 5`, zh: `${poke(zh)} 触发条件: 添加 ${self(zh)} ${hp(zh)} >= 5` },
            'Alpha poke trigger: self current_hp <= 60 -> >= 40': { pt: `${poke(pt)} gatilho: ${self(pt)} ${hp(pt)} <= 60 -> >= 40`, zh: `${poke(zh)} 触发条件: ${self(zh)} ${hp(zh)} <= 60 -> >= 40` },
            'Alpha poke trigger: self current_hp <= 60 AND self puncture is_active': { pt: `${poke(pt)} gatilho: ${self(pt)} ${hp(pt)} <= 60 E ${self(pt)} ${g(pt, 'combatTriggerConditionNames', '/combat_trigger_conditions/puncture')} ${active(pt)}`, zh: `${poke(zh)} 触发条件: ${self(zh)} ${hp(zh)} <= 60 且 ${self(zh)} ${g(zh, 'combatTriggerConditionNames', '/combat_trigger_conditions/puncture')} ${active(zh)}` },
            'Alpha poke trigger: self current_hp <= 60 -> 40; then Alpha poke trigger: drop self current_hp <= 40': { pt: `${poke(pt)} gatilho: ${self(pt)} ${hp(pt)} <= 60 -> 40; depois ${poke(pt)} gatilho: remover ${self(pt)} ${hp(pt)} <= 40`, zh: `${poke(zh)} 触发条件: ${self(zh)} ${hp(zh)} <= 60 -> 40; 然后 ${poke(zh)} 触发条件: 删除 ${self(zh)} ${hp(zh)} <= 40` },
        };
        for (const [d, want] of Object.entries(cases)) for (const lng of ['pt', 'zh']) check(`trigger change in ${lng}: "${d.slice(19)}" reads whole in ${lng}`, T(lng, d) === want[lng], T(lng, d));
        check('trigger change in en: the window\'s English words give the runner\'s own sentence, game words named', T('en', 'Alpha poke trigger: game default (always)') === `${poke(en)} trigger: game default (always)`, T('en', 'Alpha poke trigger: game default (always)'));
        check('trigger change: a text that is not a change (an older or hand-written one) shows as it is, ids named', T('zh', 'Alpha poke trigger: something else') === `${poke(zh)} 触发条件: something else`, T('zh', 'Alpha poke trigger: something else'));
    }
    check('names: an id with no name stays as it is', L('en', 'Alpha feet not_a_real_item_x +1 -> +2') === `Alpha ${en.equipmentTypeNames['/equipment_types/feet']} not_a_real_item_x +1 -> +2`);
    check('names: the player name is never touched, even when it is an id', L('en', 'poke poke 5 -> 6', ['poke']) === 'poke Poke 5 -> 6');
    check('names: without a name source the desc stays as it came', panel.localizeDesc(boots, null, players) === boots && panel.localizeDesc(undefined, N.en) === '');
    check('names: an id missing from the shown language falls back to English, as the page does', panel.localizeDesc('Alpha poke 1 -> 2', panel.namesFrom({ abilityNames: {} }, en), players) === 'Alpha Poke 1 -> 2');
    // The runner's own words must never resolve to a name (a future game id that equals one would be caught here).
    const words = 'ability order trigger learn owned empty always drop add game default and food drink drinks'.split(' ');
    const tables = ['itemNames', 'abilityNames', 'skillNames', 'equipmentTypeNames', 'combatTriggerDependencyNames', 'combatTriggerConditionNames'];
    const resolves = words.filter((w) => tables.some((tb) => N.en.get(tb, w) !== null));
    check('names: none of the runner\'s own words is a game id', resolves.length === 0, resolves.join(','));

    const h = (lng, r = result) => panel.renderResult(r, t, undefined, N[lng]);
    const withIds = { ...result,
        steps: result.steps.map((x, i) => (i === 0 ? { ...x, desc: boots } : x)),
        singles: result.singles.map((x, i) => (i === 0 ? { ...x, desc: boots } : x)),
        overBudget: [{ id: 'o', player: 'Alpha', desc: boots, cost: 7e9, costPath: 'market' }],
        apart: [{ id: 'u', player: 'Beta', desc: 'Beta ability 2 empty -> learn fireball 30', note: 'no seller' }] };
    const shownEn = h('en', withIds), shownPt = h('pt', withIds);
    check('names: steps, singles, the over-budget list and the unknown-cost list all show names', (shownEn.match(/Pathseeker Boots ★ \+12/g) || []).length === 3 && shownEn.includes('<span class="whatif-to">learn Fireball 30</span></td><td><span class="whatif-chip">no seller</span>') && !shownEn.includes('pathseeker_boots_refined'), shownEn.slice(0, 200));
    check('names: the same in pt', shownPt.split(pt.itemNames['/items/pathseeker_boots_refined'] + ' +12').length === 4 && !shownPt.includes('pathseeker_boots_refined'));
    check('names: the apply buttons and the ops do not depend on the shown text', shownEn.includes('data-whatif-apply="steps:1"') && JSON.stringify(panel.opsFor(withIds, 'steps:1')) === JSON.stringify(result.steps[0].ops));
    check('names: without names the descs show as they came (the existing output)', panel.renderResult(withIds, t).includes('pathseeker_boots_refined'));

    // The row's own player leads the desc and has its own column: the shown desc leaves the lead off.
    check('player lead: a desc that starts with the row\'s player shows without it, with and without names',
        panel.localizeDesc(boots, N.en, players, 'Alpha') === 'Feet Pathseeker Boots ★ +12 -> Cotton Boots +0' && panel.localizeDesc(boots, null, players, 'Alpha') === 'feet pathseeker_boots_refined +12 -> cotton_boots +0');
    check('player lead: a desc without the prefix is unchanged, and another player\'s lead stays',
        panel.localizeDesc('feet pathseeker_boots_refined +12 -> +13', N.en, players, 'Alpha') === 'Feet Pathseeker Boots ★ +12 -> +13' && panel.localizeDesc('Beta feet cotton_boots +0 -> +1', N.en, players, 'Alpha') === 'Beta Feet Cotton Boots +0 -> +1');
    const lead = { ...withIds, steps: [{ ...withIds.steps[0], player: 'Alpha' }], singles: [{ ...withIds.singles[0], player: 'Alpha' }], overBudget: [{ id: 'o', player: 'Alpha', desc: boots, cost: 7e9, costPath: 'market' }, { id: 'p', player: 'Beta', desc: 'poke 5 -> 6', cost: 8e9, costPath: 'market' }] };
    const leadHtml = h('en', lead);
    check('player lead: steps and singles show the player once (its column), the over-budget row once before the comma, a desc without a prefix as it is',
        leadHtml.includes('<td>Alpha</td><td class="chg"><span class="whatif-from">Feet Pathseeker Boots ★ +12') && !leadHtml.includes('Alpha Feet') && leadHtml.includes('<tr><td>Alpha</td><td><span class="whatif-from">Feet Pathseeker Boots ★ +12') && leadHtml.includes('<tr><td>Beta</td><td><span class="whatif-from">Poke 5</span><span class="whatif-arrow">→</span><span class="whatif-to">6</span>'), leadHtml.slice(0, 300));
    check('player lead: the unknown-cost list names the player in his column, so its lead goes too', leadHtml.includes('<td>Beta</td><td><span class="whatif-from">ability 2 empty</span><span class="whatif-arrow">→</span><span class="whatif-to">learn Fireball 30</span></td><td><span class="whatif-chip">no seller</span>'));
    check('player lead: without names the lead is dropped too, and the ops are untouched', panel.renderResult(lead, t).includes('<td>Alpha</td><td class="chg"><span class="whatif-from">feet pathseeker_boots_refined') && JSON.stringify(lead.steps[0].ops) === JSON.stringify(result.steps[0].ops));

    // The "where the page differs" warning shows names for every id a difference holds (generic fixtures; diffSetups stays raw).
    const trigTerm = (cond, v) => [{ dependencyHrid: '/combat_trigger_dependencies/self', conditionHrid: '/combat_trigger_conditions/' + cond, comparatorHrid: '/combat_trigger_comparators/greater_than_equal', value: v }];
    const sp = (extra) => ({ ...setup(5), triggerMap: {}, ...extra });
    const pageD = [{ ...sp({ triggerMap: { '/abilities/heal': trigTerm('current_mp', 10) }, houseRooms: { '/house_rooms/dojo': 4 } }), name: 'Alpha',
        player: { ...setup(5).player, magicLevel: 70, equipment: [{ itemLocationHrid: '/item_locations/ring', itemHrid: '/items/ring_of_rare_find', enhancementLevel: 7 }] },
        food: { '/action_types/combat': [{ itemHrid: '/items/donut' }, { itemHrid: '' }] }, drinks: { '/action_types/combat': [{ itemHrid: '/items/not_a_real_drink_x' }] },
        abilities: [{ abilityHrid: '/abilities/heal', level: '25' }, { abilityHrid: '/abilities/fireball', level: '30' }] }];
    const diffRaw = panel.diffSetups(pageD, [result.setups[0]]);
    const fields = diffRaw.map((d) => d.field);
    const tPt = (key, params = {}) => lookup(locales.pt, key).replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k]));
    const diffOf = (lng) => panel.renderDiff(diffRaw, lng === 'pt' ? tPt : t, N[lng]);
    const dEn = diffOf('en'), dPt = diffOf('pt');
    check('diff names: the fixture holds every kind of id (slot, skill level, food, drink, ability, room, trigger)', ['ring', 'magicLevel', 'food 1', 'drink 1', 'ability 1', '/house_rooms/dojo', 'triggers /abilities/heal'].every((f) => fields.includes(f)), fields.join());
    check('diff names: an item with its enhancement, a slot, a skill level, a food and an ability with its level show names (en)',
        dEn.includes(`Alpha, ${en.equipmentTypeNames['/equipment_types/ring']}: here ${en.itemNames['/items/ring_of_rare_find']} +7, in the search ${en.itemNames['/items/ring_of_rare_find']} +5`) &&
        dEn.includes(`${en.skillNames['/skills/magic']} level: here 70, in the search 60`) && dEn.includes(`${en.itemCategoryNames['/item_categories/food']} 1: here ${en.itemNames['/items/donut']}, in the search ${en.itemNames['/items/apple']}`) &&
        dEn.includes(`ability 1: here ${en.abilityNames['/abilities/heal']} 25, in the search ${en.abilityNames['/abilities/heal']} 20`), dEn);
    check('diff names: a room and a trigger field show names, the trigger terms\' dependency, condition and comparator too',
        dEn.includes(`${en.houseRoomNames['/house_rooms/dojo']}: here 4, in the search 3`) && dEn.includes(`${en.abilityNames['/abilities/heal']} trigger: here`) &&
        dEn.includes(en.combatTriggerDependencyNames['/combat_trigger_dependencies/self']) && dEn.includes(en.combatTriggerConditionNames['/combat_trigger_conditions/current_mp']) &&
        dEn.includes(en.combatTriggerComparatorNames['/combat_trigger_comparators/greater_than_equal'].replace('>', '&gt;')) && !dEn.includes('/combat_trigger_') && !dEn.includes('/abilities/') && !dEn.includes('/house_rooms/'), dEn);
    const shrineLine = panel.renderDiff([{ player: 'Alpha', field: '/guild_shrines/force', page: 3, result: 2 }], t, N.en);
    check('diff names: a guild shrine shows its name', shrineLine.includes(`Alpha, ${en.guildShrineNames['/guild_shrines/force']}: here 3, in the search 2`), shrineLine);
    check('diff names: the same in pt, with the page\'s language and the locale string for the level',
        dPt.includes(pt.itemNames['/items/ring_of_rare_find']) && dPt.includes(pt.equipmentTypeNames['/equipment_types/ring']) && dPt.includes(`nível de ${pt.skillNames['/skills/magic']}: `) && dPt.includes(pt.houseRoomNames['/house_rooms/dojo']) &&
        dPt.includes(pt.abilityNames['/abilities/heal']) && pt.itemNames['/items/ring_of_rare_find'] !== en.itemNames['/items/ring_of_rare_find']);
    check('diff names: an id with no name stays as it is (the hrid, the level suffix kept)', dEn.includes(`${en.itemCategoryNames['/item_categories/drink']} 1: here /items/not_a_real_drink_x, in the search /items/coffee`), dEn);
    check('diff names: the difference and its data stay raw; without names the warning shows them as they came',
        diffRaw.find((d) => d.field === 'ring').page === '/items/ring_of_rare_find +7' && panel.renderDiff(diffRaw, t).includes('magicLevel: here 70') && panel.renderDiff(diffRaw, t).includes('/items/ring_of_rare_find +7') && panel.diffLabel('feet', null, t) === 'feet');
    check('diff names: the player-missing difference and a dash stay', panel.renderDiff(panel.diffSetups([], result.setups), t, N.en).includes('player: here absent, in the search present') && panel.renderDiff([{ player: 'A', field: 'food 2', page: null, result: '/items/donut' }], t, N.en).includes(`here —, in the search ${en.itemNames['/items/donut']}`));
    const slotIds = 'head body legs feet hands main_hand two_hand off_hand pouch back neck earrings ring trinket charm'.split(' ');
    const unnamed = slotIds.filter((s) => N.en.get('equipmentTypeNames', s) === null);
    check('diff names: every equipment slot the page holds has a slot name (unnamed: ' + (unnamed.join(',') || 'none') + ')', unnamed.length === 0, unnamed.join());
    check('diff names: all seven skill levels have a skill name', 'stamina intelligence attack melee defense ranged magic'.split(' ').every((s) => N.en.get('skillNames', s) !== null && N.pt.get('skillNames', s) !== null));
    check('diff names: the level string exists in en, pt, zh', ['en', 'pt', 'zh'].every((l) => /\{\{skill\}\}/.test(locales[l].diff.level)));

    // The setup warning words a trigger as the result table does (trigger-words.mjs listWords through the window's trig words and the game's names),
    // never as raw data; it is one line with the count, its list closed behind the page's fold toggle (TODO row 115, points 9 and 10).
    const tZh = (key, params = {}) => lookup(locales.zh, key).replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k]));
    const W = { en: panel.namesFrom(en, en, { trig: locales.en.trig }), pt: panel.namesFrom(pt, en, { trig: locales.pt.trig }), zh: panel.namesFrom(zh, en, { trig: locales.zh.trig }) };
    const tOf = { en: t, pt: tPt, zh: tZh };
    const two = [...trigTerm('current_mp', 10), { dependencyHrid: '/combat_trigger_dependencies/self', conditionHrid: '/combat_trigger_conditions/current_hp', comparatorHrid: '/combat_trigger_comparators/less_than_equal', value: 60 }];
    const trigDiff = [{ player: 'Alpha', field: 'triggers /abilities/heal', page: two, result: [] }, { player: 'Alpha', field: 'triggers /items/donut', page: null, result: two.slice(1) }];
    const trigText = (lng, terms) => terms.map((x) => [lng === 'en' ? en : lng === 'pt' ? pt : zh].map((b) => [b.combatTriggerDependencyNames[x.dependencyHrid] ?? en.combatTriggerDependencyNames[x.dependencyHrid], b.combatTriggerConditionNames[x.conditionHrid] ?? en.combatTriggerConditionNames[x.conditionHrid], x.comparatorHrid.endsWith('greater_than_equal') ? '>=' : '<=', x.value].join(' '))[0]).join(` ${locales[lng].trig.and} `);
    for (const lng of ['en', 'pt', 'zh']) {
        const h = unesc(panel.renderDiff(trigDiff, tOf[lng], W[lng]));
        const owner = (lng === 'en' ? en : lng === 'pt' ? pt : zh).abilityNames['/abilities/heal'] ?? en.abilityNames['/abilities/heal'];
        check(`warning trigger (${lng}): a trigger list reads as the result table words it, the page's language and the game's names, "always" for an empty list, the owner as "<name> ${locales[lng].trig.trigger}"`,
            h.includes(`${owner} ${locales[lng].trig.trigger}: ${tOf[lng]('diff.page')} ${trigText(lng, two)}, ${tOf[lng]('diff.result')} ${locales[lng].trig.always}`) && h.includes(`${tOf[lng]('diff.result')} ${trigText(lng, two.slice(1))}`) && !h.includes('[{') && !h.includes('dependency') && !h.includes('Hrid') && !h.includes('/combat_trigger_'), h);
    }
    check('warning trigger: with no names the list still reads as words (the English words and the ids), never as JSON', (() => { const h = unesc(panel.renderDiff(trigDiff, t)); return h.includes('self current_mp >= 10 AND self current_hp <= 60') && h.includes('in the search always') && !h.includes('[{'); })());
    check('warning trigger: the value helper words a trigger and leaves any other value as before', panel.diffValue(trigDiff[0], 'result', W.en) === locales.en.trig.always && panel.diffValue({ field: 'ring', page: '/items/ring_of_rare_find +7' }, 'page', W.en) === `${en.itemNames['/items/ring_of_rare_find']} +7` && panel.diffValue({ field: 'food 2', page: null }, 'page', W.en) === '—');
    // A food or drinks filling (foodfill.mjs / drinkfill.mjs: "<player> food: ...", "<player> drinks: ...") reads in the page's language: the game's
    // words for food and drinks, the items' names, the empty slot and the trigger notes in the window's words.
    for (const lng of ['en', 'pt', 'zh']) {
        const b = lng === 'en' ? en : lng === 'pt' ? pt : zh, L = locales[lng], nm = (h) => b.itemNames[h] ?? en.itemNames[h];
        const F = panel.namesFrom(b, en, { empty: L.rounds.slotEmpty, trig: Object.fromEntries(Object.entries(L.trig).map(([k, v]) => [k, v.replace('{{x}}', '{x}')])) }); // as the page passes them (whatIfNames)
        const food = panel.localizeDesc('Alpha food: empty -> donut (trigger copied from blueberry_cake), blueberry_cake -> gummy (trigger kept)', F, players);
        const drinks = panel.localizeDesc('Alpha drinks: attack_coffee -> empty, empty -> attack_coffee', F, players, 'Alpha');
        const wantFood = `Alpha ${b.itemCategoryNames['/item_categories/food']}: ${L.rounds.slotEmpty} → ${nm('/items/donut')} (${L.trig.copied.replace('{{x}}', nm('/items/blueberry_cake'))}), ${nm('/items/blueberry_cake')} → ${nm('/items/gummy')} (${L.trig.kept})`;
        const wantDrinks = `${b.itemCategoryPluralNames['/item_categories/drink']}: ${nm('/items/attack_coffee')} → ${L.rounds.slotEmpty}, ${L.rounds.slotEmpty} → ${nm('/items/attack_coffee')}`;
        check(`fillings (${lng}): a food and a drinks change read in the page's language (the game's words for food and drinks, the item names, the empty slot, the trigger notes)`, food === wantFood && drinks === wantDrinks && (lng === 'en' || !/(food|drinks|empty|trigger|kept|copied)/.test(food + drinks)), JSON.stringify({ food, wantFood, drinks, wantDrinks }));
    }
    const many = Array.from({ length: 11 }, (_, i) => ({ player: 'Alpha', field: 'food ' + (i + 1), page: null, result: '/items/donut' }));
    for (const lng of ['en', 'pt', 'zh']) {
        const h11 = panel.renderDiff(many, tOf[lng], W[lng]), h1 = panel.renderDiff(many.slice(0, 1), tOf[lng], W[lng]);
        const line = (h) => h.slice(0, h.indexOf('<ul'));
        check(`warning count (${lng}): one line with the count (plural for 11, singular for 1), the list behind the page's fold toggle, closed, every difference in it`,
            line(h11).includes(tOf[lng]('diff.count', { n: 11 })) && line(h1).includes(tOf[lng]('diff.countOne', { n: 1 })) && /<ul class="mb-0 whatif-more" id="whatIfDiffList" hidden>/.test(h11) &&
            line(h11).includes(`class="btn btn-link btn-sm p-0 whatif-fold" data-whatif-more="whatIfDiffList" data-show="${tOf[lng]('result.dominatedShow')}" data-hide="${tOf[lng]('result.dominatedHide')}"`) && (h11.match(/<li>/g) || []).length === 11 && !line(h11).includes('<li>'), h11.slice(0, 600));
    }
    check('warning count: the strings exist in en, pt, zh with the count, each language its own', ['count', 'countOne'].every((k) => ['en', 'pt', 'zh'].every((l) => locales[l].diff[k].includes('{{n}}'))) && locales.pt.diff.count !== locales.en.diff.count && locales.zh.diff.count !== locales.en.diff.count && locales.pt.diff.count !== locales.pt.diff.countOne && locales.en.diff.title === undefined && locales.en.diff.more === undefined);

    // The zone line and the loss warning (generic fixtures; the zone name follows the language).
    const zoned = (extra) => ({ ...result, options: { ...result.options, zone: '/actions/combat/fly', tier: 0, ...(extra || {}) } });
    const loss = { ...zoned(), basePerUser: -29000000 / 3 };
    const lossEn = h('en', loss), lossPt = h('pt', loss);
    // The zone name and tier show in the summary bar (pick 9; whatif-window.mjs checks it there, in English and in Portuguese); the result keeps the base chip.
    const baseChip = (n) => `<span class="whatif-chip" title="${locales.en.result.baseProfitTip}"><span class="whatif-chip-k">${locales.en.result.baseProfit}</span> <span data-num="${n}"`;
    check('base chip: the base per user (the field as it is), titled with what it is (baseProfitTip); the result names no zone', lossEn.includes(baseChip('-9666666.666666666')) && !lossEn.includes('Zone') && !lossEn.includes('Fly'), lossEn.slice(0, 500));
    const lossPtT = panel.renderResult(loss, tPt, undefined, N.pt);
    check('base chip: its strings come from the locale (pt)', lossPtT.includes(`<span class="whatif-chip-k">${locales.pt.result.baseProfit}</span>`) && lossPtT.includes(`title="${locales.pt.result.baseProfitTip}"`) && locales.pt.result.baseProfit !== locales.en.result.baseProfit);
    check('base chip: it sits before the steps', lossEn.indexOf(locales.en.result.baseProfit) >= 0 && lossEn.indexOf(locales.en.result.baseProfit) < lossEn.indexOf(locales.en.result.steps));
    check('warning: a base below 0 shows the loss line, in every language, under the base chip', lossEn.includes(locales.en.result.baseLoses) && lossPtT.includes(locales.pt.result.baseLoses) && lossEn.indexOf(locales.en.result.baseProfit) < lossEn.indexOf(locales.en.result.baseLoses));
    const gain = h('en', { ...zoned(), basePerUser: 12345 });
    check('warning: a base of 0 or above shows the base chip and no warning', gain.includes(baseChip('12345')) && !gain.includes(locales.en.result.baseLoses) && !h('en', { ...zoned(), basePerUser: 0 }).includes(locales.en.result.baseLoses) && h('en', { ...zoned(), basePerUser: 0 }).includes(baseChip('0')));
    check('base chip: the loss compares the raw field, not a shown figure; an exp goal shows neither the base nor the warning', h('en', { ...zoned(), basePerUser: -0.4, steps: [], confirmation: undefined }).includes(locales.en.result.baseLoses) && !h('en', { ...zoned(), goal: 'exp', basePerUser: -5 }).includes(locales.en.result.baseLoses) && !h('en', { ...zoned(), goal: 'exp', basePerUser: -5 }).includes(locales.en.result.baseProfit));
    // The fixture's plan gains 2,900 a day per user (its confirmation), its three steps 3,000; two players.
    const says = (more) => h('en', { ...zoned(), ...more }).includes(locales.en.result.baseLoses), conf = result.confirmation;
    check('warning: only where the loss is told apart from 0 (its margin, basePm)', says({ basePerUser: -7000, basePm: 6999 }) && !says({ basePerUser: -7000, basePm: 7000 }) && !says({ basePerUser: -7000, basePm: 28000 }) && says({ basePerUser: -7000, basePm: null }));
    check('warning: not over a plan that turns the loss into a profit', says({ basePerUser: -2901 }) && !says({ basePerUser: -2899 }));
    check('warning: the food and drink the plan adds count against its gain (1,000 a day over two players)', says({ basePerUser: -2500, confirmation: { ...conf, ownSuppliesByPlayer: { Alpha: 1200, Beta: -200 } } }) && !says({ basePerUser: -2300, confirmation: { ...conf, ownSuppliesByPlayer: { Alpha: 1200, Beta: -200 } } }));
    check('warning: while the search runs, the steps so far', says({ basePerUser: -3001, confirmation: undefined }) && !says({ basePerUser: -2999, confirmation: undefined }));
    const old = h('en', { ...result, options: { pricesTimestamp: 1700000000, pricesSource: 'snapshot' } });
    check('base chip: a result with no zone shows neither chip nor warning and does not crash (also with no options, and with an unknown zone)', !old.includes(locales.en.result.baseProfit) && !old.includes(locales.en.result.baseLoses) && !h('en', { ...result, options: undefined }).includes(locales.en.result.baseProfit) && typeof panel.renderResult(zoned({ zone: '/actions/combat/not_a_zone' }), t) === 'string');
    check('base chip: a zone with no tier still shows its base; a result with a zone but no base figure shows no chip', h('en', { ...zoned(), options: { zone: '/actions/combat/fly' }, basePerUser: 7 }).includes(baseChip('7')) && !h('en', zoned()).includes(locales.en.result.baseProfit));
    check('base chip: the strings exist in en, pt and zh', ['baseProfit', 'baseProfitTip', 'baseLoses'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== '')));
    // The chips above the result share one line (the running mark, the base profit, and with no answer drawn the left-out chips); no chip for the
    // changes with no known cost (their list under See details stays).
    {
        const withApart = { ...zoned(), basePerUser: 6232000, apart: [{ id: 'u', desc: 'A token item', note: 'no seller' }], overBudget: [{ id: 'o', player: 'Player 1', desc: 'x', cost: 9e9, costPath: 'market' }] };
        const run = panel.renderResult({ ...withApart, confirmation: undefined }, t, Date.now(), null, true), done = h('en', withApart);
        const lines = (html) => [...html.matchAll(/<div class="mb-2 whatif-chips whatif-context">([^]*?)<\/div>/g)].map((m) => m[1]);
        const top = lines(run);
        check('chips: a running report draws "so far", the base profit and the over-budget chip in one row, the running mark first', top.length === 1 && top[0].indexOf(locales.en.result.soFar) >= 0 && top[0].indexOf(locales.en.result.soFar) < top[0].indexOf(locales.en.result.baseProfit) && top[0].includes('data-left-out="overBudget"'), JSON.stringify(top));
        check('chips: no unknown-cost chip, running or finished; the finished result still lists the changes with no known cost', ![run, done].some((x) => x.includes('data-left-out="apart"')) && done.includes('id="whatIfApart"'));
        check('chips: the unknown-cost chip\'s strings are gone in en, pt and zh', ['en', 'pt', 'zh'].every((l) => locales[l].result.leftOutApart === undefined && locales[l].result.leftOutApartOne === undefined));
        check('chips: the base profit label and its tooltip exist in en, pt and zh, each its own language', ['baseProfit', 'baseProfitTip'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k].length > 0) && locales.pt.result[k] !== locales.en.result[k] && locales.zh.result[k] !== locales.en.result[k]));
    }

    // The skipped swaps (result.dominated): one line with the count, the list closed behind a toggle, names like the other lists.
    const skipped = [{ id: 's1', player: 'Alpha', slot: 'feet', desc: boots, from: { item: '/items/pathseeker_boots_refined', level: 12 }, to: { item: '/items/cotton_boots', level: 0 } },
        { id: 's2', player: 'Beta', slot: 'ring', desc: 'Beta ring not_a_real_item_x +1 -> ring_of_rare_find +1', from: { item: '/items/not_a_real_item_x', level: 1 }, to: { item: '/items/ring_of_rare_find', level: 1 } }];
    const domEn = h('en', { ...result, dominated: skipped }), domPt = panel.renderResult({ ...result, dominated: skipped }, tPt, undefined, N.pt);
    check('skipped swaps: one line with the count, the list closed behind one toggle that opens it (Show / Hide)',
        domEn.includes('<span class="fw-bold">Swaps skipped</span><span class="whatif-chip whatif-chip-n"><span data-num="2"') && foldOf(domEn, 'whatIfDominated').includes('data-tip="2 swaps skipped (no better on any stat)"') && /<table[^>]*id="whatIfDominated" hidden>/.test(domEn) && (domEn.match(/data-whatif-more="whatIfDominated"/g) || []).length === 1 &&
        domEn.includes('data-show="Show" data-hide="Hide">Show</button>'), domEn.slice(domEn.indexOf('swaps skipped') - 80, domEn.indexOf('swaps skipped') + 400));
    check('skipped swaps: rows show the player and the game names, an id with no name stays, like the over-budget list',
        domEn.includes('<tr><td>Alpha</td><td><span class="whatif-from">Feet Pathseeker Boots ★ +12</span><span class="whatif-arrow">→</span><span class="whatif-to">Cotton Boots +0</span></td></tr>') && domEn.includes(`<tr><td>Beta</td><td><span class="whatif-from">${en.equipmentTypeNames['/equipment_types/ring']} not_a_real_item_x +1</span><span class="whatif-arrow">→</span><span class="whatif-to">${en.itemNames['/items/ring_of_rare_find']} +1</span></td></tr>`) && !domEn.includes('pathseeker_boots_refined'), domEn);
    check('skipped swaps: in pt the line and the names follow the language', domPt.includes(locales.pt.result.dominated.replace('{{n}}', '2')) && domPt.includes(pt.itemNames['/items/cotton_boots'] + ' +0') && locales.pt.result.dominated !== locales.en.result.dominated);
    check('skipped swaps: an absent or empty group shows nothing', !h('en', result).includes('swaps skipped') && !h('en', { ...result, dominated: [] }).includes('swaps skipped') && !h('en', { ...result, dominated: [] }).includes('whatIfDominated'));
    check('skipped swaps: the strings exist in en, pt, zh, the line takes the count', ['dominated', 'dominatedShow', 'dominatedHide'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== '')) && ['en', 'pt', 'zh'].every((l) => locales[l].result.dominated.includes('{{n}}')));
    // The swaps to another style's gear (result.otherStyle): the same fold, its own count line and toggle.
    const other = [{ ...skipped[0], bound: { styles: ['melee'], elements: [] }, wants: { style: 'ranged', element: null } }, { ...skipped[1], bound: { styles: ['magic'], elements: ['fire'] }, wants: { style: 'magic', element: 'water' } }];
    const osEn = h('en', { ...result, otherStyle: other }), osPt = panel.renderResult({ ...result, otherStyle: other }, tPt, undefined, N.pt);
    check('other style: one line with the count, the list closed behind its own toggle, names like the other lists', osEn.includes('<span class="fw-bold">Other style or element</span><span class="whatif-chip whatif-chip-n"><span data-num="2"') && foldOf(osEn, 'whatIfOtherStyle').includes("data-tip=\"2 changes left out (another combat style or element)\"") && /<table[^>]*id="whatIfOtherStyle" hidden>/.test(osEn) && (osEn.match(/data-whatif-more="whatIfOtherStyle"/g) || []).length === 1 && osEn.includes('<tr><td>Alpha</td><td><span class="whatif-from">Feet Pathseeker Boots ★ +12</span><span class="whatif-arrow">→</span><span class="whatif-to">Cotton Boots +0</span></td>') && !osEn.includes('id="whatIfDominated"'));
    check('other style: singular, pt, none when absent or empty', txtTips(panel.renderResult({ ...result, otherStyle: [other[0]] }, t)).includes("1 change left out (another combat style or element)") && osPt.includes(locales.pt.result.otherStyle.replace('{{n}}', '2')) && !h('en', result).includes("only another style's") && !h('en', { ...result, otherStyle: [] }).includes('whatIfOtherStyle'));
    check('other style: the strings exist in en, pt, zh and take the count', ['otherStyle', 'otherStyleOne'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k].includes('{{n}}'))) && locales.pt.result.otherStyle !== locales.en.result.otherStyle && locales.zh.result.otherStyle !== locales.en.result.otherStyle);
    // Each left-out change says why (leftOutWhy.mjs), from what the search saved with it (`bound` and `wants`), in the game's words; a result with neither has a dash.
    {
        const cx = context.__bundles, fire = { style: 'magic', element: 'fire', kind: 'magic' }, sword = { style: 'melee', element: null, kind: 'slash' }, bow = { style: 'ranged', element: null, kind: 'ranged' }, none = { styles: [], elements: [] };
        const cases = [
            [{ ...none, penalty: ['magicAccuracy'] }, fire, 'lowers magic accuracy', 'reduz precisão mágica', '降低魔法精准度'],
            [{ styles: ['magic'], elements: ['water'] }, fire, 'water only; Alice deals fire', 'só água; Alice causa dano de fogo', '仅限水系；Alice 造成火系伤害'],
            [{ styles: ['ranged'], elements: [] }, sword, "ranged only; Alice's style is slash", 'só à distância; o estilo de Alice é corte', '仅限远程；Alice 的战斗风格是斩击'],
            [{ styles: ['melee', 'ranged'], elements: [] }, fire, "melee, ranged only; Alice's style is magic", 'só corpo a corpo, à distância; o estilo de Alice é magia', '仅限近战、远程；Alice 的战斗风格是魔法'],
            [{ styles: ['stab'], elements: [] }, sword, "stab only; Alice's style is slash", 'só perfuração; o estilo de Alice é corte', '仅限刺击；Alice 的战斗风格是斩击'],
            [{ ...none, defenseOnly: true }, bow, 'made for Defense, no ranged stat', 'feito para Defesa, sem ajuda a ataques à distância', '为防御设计，没有远程属性'],
            [{ ...none, buffs: ['physical_amplify'] }, fire, 'raises only physical amplify, which Alice does not use', 'só aumenta amplificação física, que Alice não usa', '只提升物理增幅，Alice 用不上'],
            [{ ...none, heal: true }, bow, 'heals; only mages are offered heals', 'cura; só magos recebem técnicas de cura', '治疗技能；只向法师提供'],
            [{ ...none, tank: ['threat'] }, bow, 'a tank buff (threat); Alice uses none', 'bônus de tanque (ameaça); Alice não usa nenhum', '坦克增益（威胁）；Alice 没有使用这类技能'],
        ];
        const tl = (l) => (key, params = {}) => { const v = lookup(locales[l], key); return typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k])) : '#' + key; };
        const wrong = cases.flatMap(([bound, wants, ...said]) => ['en', 'pt', 'zh'].map((l, i) => [whyLeftOut({ player: 'Alice', bound, wants }, l === 'en' ? t : tl(l), panel.namesFrom(cx[l], cx.en)), said[i]]).filter(([a, b]) => a !== b));
        check('left out: each reason reads in the game words of en, pt and zh', wrong.length === 0, JSON.stringify(wrong));
        check('left out: an entry saved with no reason has a dash', whyLeftOut({ player: 'Alice' }, t) === '—' && whyLeftOut({ player: 'Alice', bound: none, wants: fire }, t) === '—');
        const rows = listRows(osEn, 'whatIfOtherStyle');
        check('left out: the list has the column "Why it was left out", one reason a row', headsOf(listTb(osEn, 'whatIfOtherStyle')).join() === 'Player,Change,Why it was left out' && rows.length === 2 && rows[0][2] === "melee only; Alpha's style is ranged" && rows[1][2] === 'fire only; Beta deals water', JSON.stringify(rows));
    }
    // A step that holds a set: a line per change under its player, each with how it is bought, each player with their own cost, the set's own figures once beside them.
    {
        const m = (player, desc, cost, costPath = 'buy, sell old') => ({ id: desc, player, desc: `${player} ${desc}`, kind: 'equip', cost, costPath, note: '', marginal: { gainPerUser: 1000, sePerUser: 100 } });
        const set = { id: 'set', player: null, kind: 'set', desc: 'x', gainPerUser: 128000, sePerUser: 8000, buyerNet: 128000, buyerNetSe: 8000, sharedGainPerUser: 128000, cost: 840000, payback: 6.6, paybackOwn: 6.6, costPath: 'buy, sell old + buy, sell old + market', note: '', accepted: true, ops: [],
            members: [m('Alpha', 'feet cotton_boots +0 -> +3', 300000), m('Beta', 'ring ring_of_rare_find +0 -> +1', 140000, 'market'), m('Alpha', 'body cotton_robe_top +0 -> +5', 400000)], buyers: { Alpha: { buyerNet: 9000, payback: 6.6 }, Beta: { buyerNet: 5000, payback: 2 } } };
        const draw = (step) => { const html = panel.renderResult({ ...result, steps: [step] }, t, undefined, N.en); return html.slice(html.indexOf(locales.en.result.steps)).match(/<tbody>([^]*?)<\/tbody>/)[1]; };
        const body = draw(set), trs = [...body.matchAll(/<tr[^>]*>([^]*?)<\/tr>/g)].map((x) => [...x[1].matchAll(/<td([^>]*)>([^]*?)<\/td>/g)].map((c) => ({ span: Number((c[1].match(/rowspan="(\d+)"/) || [])[1] ?? 1), tip: (c[1].match(/title="([^"]*)"/) || [])[1] ?? '', text: txt(c[2]) })));
        const said = trs.map((r) => r.map((c) => c.text));
        check('a set: one line per change, the changes of a player together under one name', trs.length === 3 && said[0][1] === 'Alpha' && trs[0][1].span === 2 && said[0][2] === 'Feet Cotton Boots +0 → +3' && said[1][0] === 'Body Cotton Robe Top +0 → +5' && said[2][0] === 'Beta' && trs[2][0].span === 1, JSON.stringify(said));
        check('a set: each player has their own cost, the cost of the whole step on hover', said[0][5] === '700000' && trs[0][5].span === 2 && said[2][2] === '140000' && trs[0][5].tip.includes('840') && trs[2][2].tip === trs[0][5].tip, JSON.stringify(trs));
        check('a set: each change says how it is bought', said[0][7] === 'buy, sell old' && said[1][1] === 'buy, sell old' && said[2][3] === 'buy', JSON.stringify(said));
        check('a set: its number, gains, payback and button stand once, over all its lines', [0, 3, 4, 6, 8].every((k) => trs[0][k].span === 3) && (body.match(/data-whatif-apply/g) || []).length === 1 && said[0][8] === 'Apply', JSON.stringify(said[0]));
        check('a set: on hover of a change, the own gain of each and the payback of each buyer', trs[1][0].tip.includes(locales.en.result.setMarginals) && trs[1][0].tip.includes('Beta: ') && trs[1][0].tip.includes('repaid in'), trs[1][0].tip);
        const one = draw({ ...set, members: [set.members[0], set.members[2]], player: 'Alpha', buyers: null, cost: 700000 });
        check('a set of one player: his name and cost once, a line per change, no second sum', (one.match(/>Alpha</g) || []).length === 1 && (one.match(/<tr/g) || []).length === 2 && !one.includes('Cost of the whole step'), one);
        const old = draw({ ...set, members: set.members.map(({ cost, costPath, ...x }) => x) });
        check('a set saved with no cost of its own per change: the cost and the price path of the step, once', (old.match(/<tr/g) || []).length === 3 && txt(old).includes('840000') && (old.match(/buy, sell old/g) || []).length === 2, txt(old));
        const merged = draw({ ...set, members: undefined, player: 'Alpha', desc: 'Alpha feet cotton_boots +0 -> +3', costPath: 'buy, sell old', mergedFrom: [1, 3], pending: true });
        check('a row bought once over several steps says which steps, and that its gain is still their sum', txtTips(merged).includes('in its steps 1, 3') && txtTips(merged).includes(locales.en.result.pendingTip), txtTips(merged));
        const other = draw({ ...set, members: undefined, player: 'Alpha', desc: 'Alpha feet cotton_boots +0 -> +3', costPath: 'buy, sell old' });
        check('a plain row has no such note', !txtTips(other).includes('Bought once') && !other.includes('rowspan'));
    }
    check('skipped swaps: the group sits after the over-budget list and before the unknown-cost list',domEn.indexOf(locales.en.result.overBudget) < domEn.indexOf('swaps skipped') && domEn.indexOf('swaps skipped') < domEn.indexOf(locales.en.result.apart));

    // The over-budget list folds.
    const ob = h('en');
    check('over budget: the heading keeps its count (a count chip), the list is closed behind one toggle', ob.includes(locales.en.result.overBudget) && foldOf(ob, 'whatIfOverBudget').includes('whatif-chip-n"><span data-num="2"') && foldOf(ob, 'whatIfOverBudget').includes('data-tip="(2, not ranked') &&
        /<button[^>]*data-whatif-more="whatIfOverBudget"[^>]*>Show<\/button>/.test(ob) && /<table[^>]*id="whatIfOverBudget" hidden>/.test(ob));
    check('over budget: the toggle carries its open and closed text and targets its own list, apart from the singles\' toggle',
        foldOf(ob, 'whatIfOverBudget').includes('data-show="Show" data-hide="Hide"') && ob.includes('data-whatif-more="whatIfMoreSingles"') && ob.includes('id="whatIfMoreSingles"'));
    check('over budget: the strings exist in en, pt and zh', ['overBudgetShow', 'overBudgetHide'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k].includes('{{n}}'))));
}

// Window polish: a heading sits over its numbers (th class num exactly where the first body row's td has it).
{
    const full = JSON.parse(JSON.stringify(result));
    Object.assign(full.steps[0], { buyerNet: 1234, buyerNetSe: 77, sharedGainPerUser: 1500, paybackOwn: 22.5, costPath: 'books' });
    Object.assign(full.confirmation, { buyerByPlayer: { Alpha: { gain: 1100, se: 80, payback: 12.5 }, Beta: { gain: 600, se: 90, payback: null } } });
    const fullHtml = panel.renderResult(full, t);
    const tables = [...fullHtml.matchAll(/<table([^>]*)>([^]*?)<\/table>/g)].filter((m) => !/whatif-list/.test(m[1])).map((m) => m[2]);
    check('headings: the steps, the confirmation and Each change alone tables are rendered', tables.length === 3 && tablesOf(fullHtml).length === 2 && !!confOf(fullHtml));
    const classesOf = (src, tag) => [...src.matchAll(new RegExp(`<${tag}( [^>]*)?>`, 'g'))].map((m) => /class="[^"]*\bnum\b/.test(m[1] || ''));
    const alignOk = (tb) => {
        const ths = classesOf(tb.slice(tb.indexOf('<thead>'), tb.indexOf('</thead>')), 'th');
        const body = tb.slice(tb.indexOf('<tbody')).replace(/<tr class="whatif-group"[^]*?<\/tr>/g, '');
        const row = body.slice(body.indexOf('<tr'), body.indexOf('</tr>'));
        const tds = classesOf(row, 'td');
        return ths.length > 0 && ths.length === tds.length && ths.every((v, i) => v === tds[i]) && ths.some(Boolean);
    };
    check('headings: in every table the th at each column has class num exactly when the first body row\'s td does', tables.filter((x) => !x.includes('Slot 1')).every(alignOk), tables.map((x) => alignOk(x)).join());
}

// One food row per player (hiddenFood): the other food rows stay in the file but are left out of Each change alone.
{
    const row = (extra) => ({ lastStage: '8x300', sharedSePerUser: 100, ownSuppliesPerDay: 0, costPath: 'loadout tweak', cost: 0, payback: null, paybackOwn: null, sePerUser: 50, sharedGainPerUser: 100, ops: [{ op: 'food', player: 'Alpha', index: 0, item: '/items/steak' }], ...extra });
    const shownFood = row({ id: 'ff1', player: 'Alpha', desc: 'Alpha food: shown-row', gain: 500, se: 100, gainPerUser: 250, accepted: true });
    const hiddenFood = row({ id: 'ff2', player: 'Alpha', desc: 'Alpha food: hidden-row', gain: 400, se: 100, gainPerUser: 200, accepted: true, hiddenFood: true });
    const hiddenWeak = row({ id: 'ff3', player: 'Beta', desc: 'Beta food: hidden-weak', gain: 10, se: 100, gainPerUser: 5, accepted: false, hiddenFood: true });


    const singles = [...result.singles, shownFood, hiddenFood, hiddenWeak];
    const html = panel.renderResult({ ...result, singles }, t);
    check('one food row: the best food row is in Each change alone', html.includes('shown-row'));
    check('one food row: the other food rows (accepted or not) are in neither Each change alone nor the grey body', !html.includes('hidden-row') && !html.includes('hidden-weak'));



    const none = panel.renderResult({ ...result, singles: [...result.singles, hiddenWeak, hiddenFood] }, t);
    check('one food row: a hidden row is not shown, the other kinds keep theirs', !none.includes('hidden-weak') && !none.includes('hidden-row') && none.includes('Food 2'));
    const older = panel.renderResult({ ...result, singles: [...result.singles, { ...hiddenFood }, { ...hiddenWeak }].map((s) => { const { hiddenFood: h, ...rest } = s; return rest; }) }, t);
    check('one food row: a result without the field shows every row as before', older.includes('hidden-row') && older.includes('hidden-weak'));
    check('one food row: the apply keys keep their indexes (a hidden row is skipped, not renumbered)', panel.opsFor({ ...result, singles }, 'single:' + (result.singles.length)).length === 1 && html.includes('data-whatif-apply="single:' + result.singles.length + '"'));
}
// One row per setting (hiddenAlt): two values of one trigger are two rows in the file and one in Each change alone; the hidden row is in no count.
{
    const trigRow = (extra) => ({ lastStage: '8x300', sharedSePerUser: 100, ownSuppliesPerDay: 0, costPath: 'loadout tweak', cost: 0, payback: null, paybackOwn: null, sePerUser: 50, sharedGainPerUser: 100, player: 'Alpha', ops: [{ op: 'trigger', player: 'Alpha', hrid: '/abilities/fly_trap', triggers: [] }], ...extra });
    const kept = trigRow({ id: 'tg1', desc: 'Alpha fly_trap trigger: kept-4550', gain: 640, se: 300, gainPerUser: 320, accepted: true });
    const alt = trigRow({ id: 'tg2', desc: 'Alpha fly_trap trigger: alt-6400', gain: 556, se: 100, gainPerUser: 278, accepted: true, hiddenAlt: true });
    const altWeak = trigRow({ id: 'tg3', desc: 'Alpha fly_trap trigger: alt-weak', gain: 10, se: 100, gainPerUser: 5, accepted: false, hiddenAlt: true });
    const singles = [...result.singles, kept, alt, altWeak];
    const html = panel.renderResult({ ...result, singles }, t);
    check('one row per setting: the kept row is in Each change alone, the alternatives (accepted or not) are in neither it nor the grey body', html.includes('kept-4550') && !html.includes('alt-6400') && !html.includes('alt-weak'));
    const applyKeys = (h) => (h.match(/data-whatif-apply="single:\d+"/g) || []).length;
    check('one row per setting: no Apply button for a hidden row, and the apply keys keep their indexes', applyKeys(html) === applyKeys(panel.renderResult({ ...result, singles: [...result.singles, kept] }, t)) && panel.opsFor({ ...result, singles }, 'single:' + (result.singles.length + 1)).length === 1 && html.includes('data-whatif-apply="single:' + result.singles.length + '"'));
    const grey = (h) => (h.match(/data-whatif-more="whatIfMoreSingles"[^>]*data-show="([^"]*)"/) || [])[1];
    check('one row per setting: a hidden row is in no count (the grey toggle counts the same as without the hidden rows)', grey(html) === grey(panel.renderResult({ ...result, singles: [...result.singles, kept] }, t)));
    const only = panel.renderResult({ ...result, singles: [kept, alt, altWeak] }, t);
    check('one row per setting: with only the kept row and its alternatives, one row is drawn and no grey toggle', only.includes('kept-4550') && !only.includes('alt-6400') && !only.includes('alt-weak') && !only.includes('data-whatif-more="whatIfMoreSingles"'));
    const older = panel.renderResult({ ...result, singles: [kept, alt].map((s) => { const { hiddenAlt: h, ...rest } = s; return rest; }) }, t);
    check('one row per setting: a result without the field shows every row as before', older.includes('kept-4550') && older.includes('alt-6400'));
}
// ---- A gain whose range reaches past zero reads "no change" (title: the real value); one at its ± or more shows the number. 8 runs: t 3.499, so an error of 242 is ± 846.8 and one of 100 is ± 349.9 ----
{
    const row = (id, gpu, spu, net, netSe) => ({ id, player: 'Alpha', desc: 'Ring ' + id, lastStage: '8x300', gain: gpu * 2, se: spu * 2, gainPerUser: gpu, sePerUser: spu, buyerNet: net, buyerNetSe: netSe, cost: 0, payback: null, costPath: 'market', accepted: true, ops: [] });
    const nc = locales.en.result.noChange;
    const res = { ...result, steps: [row('in', 100, 242, 1000, 100), row('edge', 848, 242, -340, 100), row('under', 845, 242, -362, 100)], singles: [row('neg', -800, 242, 1000, 100), row('big', 900, 242, 300, 100)], confirmation: { gainPerUser: 100, sePerUser: 242, cost: 0, buyerByPlayer: { Alpha: { gain: 30, se: 80, payback: null }, Beta: { gain: 600, se: 90, payback: null } } } };
    const html = panel.renderResult(res, t);
    const cellsOf = (id) => { const tr = html.split('<tr').find((x) => x.includes('Ring ' + id)); return [...tr.matchAll(/<td([^>]*)>([^]*?)<\/td>/g)].map((m) => ({ attrs: m[1], html: m[2] })); };
    const inRow = cellsOf('in');
    check('no change: a party gain inside its range shows the words, with the real value in the title', inRow[3].html === nc && /title="[^"]*± 847[^"]*"/.test(inRow[3].attrs) && inRow[3].attrs.includes('class="num whatif-dim"'));
    check('no change: the error is not in a cell of its own (one gain cell, then the buyer\'s)', !inRow.some((c) => c.html === '—') && inRow[4].html.includes('±'));
    check('no change: the buyer cells beside it still show numbers (1000 is beyond its range)', inRow[4].html.includes('data-num="1000"') && inRow[4].html.includes('data-num="350"'));
    const edgeRow = cellsOf('edge');
    check('no change: a gain just past its range shows the number, one just inside it the words (848 and 845 against 846.8; the buyer -340 and -362 against 349.9)', edgeRow[3].html.includes('data-num="850"') && edgeRow[4].html === nc && cellsOf('under')[3].html === nc && cellsOf('under')[4].html.includes('data-num="-360"'));
    const negRow = cellsOf('neg');
    check('no change: a negative inside its range shows the words too (Each change alone)', negRow[2].html === nc && /title="[^"]*-[^"]*"/.test(negRow[2].attrs));
    check('no change: 900 against 846.8 is beyond its range and shows the number', cellsOf('big')[2].html.includes('data-num="900"'));
    const cf = confOf(html);
    const cfRows = [...cf.slice(cf.indexOf('<tbody')).matchAll(/<tr[^>]*>([^]*?)<\/tr>/g)].map((m) => m[1]);
    check('no change: the confirmation table shows the words, titled, on the party row and on a small player row; a clear one keeps its numbers', /title="[^"]*">no change</.test(cfRows[0]) && /title="[^"]*">no change</.test(cfRows[1]) && cfRows[1].includes('Alpha') && cfRows[2].includes('Beta') && cfRows[2].includes('data-num="600"'), cfRows.join('\n'));
}
// ---- See details: one toggle over every detail list, each list one line with its toggle at the right end ----
{
    const full = { ...result, overBudget: [{ player: 'Alpha', desc: 'Alpha x', cost: 5 }], apart: [{ desc: 'y', note: 'no seller' }], dominated: [{ player: 'Alpha', desc: 'Alpha z' }], notConfirmed: [{ player: 'Alpha', desc: 'Alpha w', step: 1, fresh: {} }] };
    const html = panel.renderResult(full, t);
    const at = html.indexOf('id="whatIfDetails"'), toggle = html.indexOf('data-whatif-more="whatIfDetails whatIfRounds"');
    check('details: one See details toggle, closed, opening the details and the search rounds together', toggle > 0 && toggle < at && html.includes(`>${locales.en.result.detailsShow}</button>`) && /id="whatIfDetails" hidden/.test(html));
    check('details: Each change alone, the closed lists, the swaps line and the unknown-cost list sit inside it', ['whatIfEachChange', 'whatIfOverBudget', 'whatIfApart', 'whatIfDominated', 'whatIfNotConfirmed'].every((id) => html.indexOf(`data-whatif-more="${id}"`) > at));
    check('details: the chosen changes and the confirmation stay outside', html.indexOf(locales.en.result.steps) < toggle && html.indexOf('data-confirm') < toggle);
    const lines = [...html.matchAll(/<div class="whatif-fold-line">([^]*?)<\/div>/g)].map((m) => m[1]);
    check('details: every detail list is one line, heading, count chip, note (a help mark) and its toggle in it', ['whatIfEachChange', 'whatIfOverBudget', 'whatIfApart', 'whatIfDominated'].every((id) => lines.some((l) => l.includes(`data-whatif-more="${id}"`) && l.includes('fw-bold') && l.includes('whatif-chip-n') && l.includes('whatif-help'))));
    check('details: the toggle handler opens every listed body (main.js)', read('src/main.js').includes(".dataset.whatifMore.split(' ')") && read('src/main.js').includes(`[data-whatif-more~="whatIfRounds"]`));
    // While the search runs the rounds are always on show, so the toggle does not list them; stopped, it does again.
    const toggles = (r, running) => [...panel.renderResult(r, t, undefined, null, running).matchAll(/data-whatif-more="(whatIfDetails[^"]*)"/g)].map((m) => m[1]).join('|');
    check('details: while the search runs the toggle opens the details alone, and the rounds with them once it is stopped or done', toggles(full, true) === 'whatIfDetails' && toggles(full, 'stopped') === 'whatIfDetails whatIfRounds' && toggles(full, false) === 'whatIfDetails whatIfRounds');
    check('details: a running search with no details has no toggle, a stopped one has (for the rounds)', toggles({ goal: 'profit' }, true) === '' && toggles({ goal: 'profit' }, 'stopped') === 'whatIfDetails whatIfRounds');
}
// ---- Best foods and drinks block (result.best), the baseline line and the cost-0 wording ----
{
    const plain = (s) => arrows(nums(tipsIn(s))).replace(/<[^>]+>/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<');
    const nm = panel.namesFrom({ itemNames: { '/items/donut': 'Donut', '/items/cake': 'Cake', '/items/gummy': 'Gummy', '/items/coffee_x': 'Coffee X' }, combatTriggerDependencyNames: { '/combat_trigger_dependencies/self': 'Self' }, combatTriggerConditionNames: { '/combat_trigger_conditions/current_hp': 'Current HP' } });
    const best = { foods: { Alpha: { items: [{ item: '/items/donut', trigger: 'self current_hp <= 60' }, { item: '/items/cake', trigger: null }], gain: 10, se: 2 }, Beta: { items: [{ item: '/items/gummy', trigger: null }], unchanged: true } }, drinks: { Alpha: { items: [{ item: '/items/coffee_x' }], gain: 4, se: 1 } } };
    const withBest = { ...result, best };
    const html = panel.renderResult(withBest, t, undefined, nm), plainHtml = plain(html);
    const idx = (s) => html.indexOf(s);
    check('best: a Best foods and a Best drinks block sit above the chosen changes', idx(locales.en.result.bestFoods) > 0 && idx(locales.en.result.bestFoods) < idx(locales.en.result.bestDrinks) && idx(locales.en.result.bestDrinks) < idx(locales.en.result.steps));
    const fr = bodyRows(bestOf(html, 'foods')), dr = bodyRows(bestOf(html, 'drinks'));
    check('best: one row per player in slot order; a food shows its trigger in parentheses with the names, one without a trigger shows none', fr[0][0] === 'Alpha' && fr[0][1] === 'Donut (Self Current HP <= 60)' && fr[0][2] === 'Cake' && !fr[0][2].includes('('), JSON.stringify(fr));
    check('best: a drink never shows a trigger', dr[0][0] === 'Alpha' && dr[0][1] === 'Coffee X' && !dr[0][1].includes('('), JSON.stringify(dr));
    check('best: a player left unchanged has no row, even beside a changed one', fr.length === 1 && fr[0][0] === 'Alpha' && !fr.some((r) => r[0] === 'Beta'), JSON.stringify(fr));
    {
        // Every player unchanged: the table is one line, the heading, "no change" and the stage note; nothing of it is behind See details.
        const allSame = panel.renderResult({ ...result, best: { foods: { Beta: best.foods.Beta }, drinks: best.drinks }, endedByUser: { foods: 0 }, endedBySkip: { foods: true } }, t, undefined, nm);
        const line = (allSame.match(/<div[^>]*data-best="foods" data-best-none>([^]*?)<\/div>/) || [])[1] || '';
        check('best: all unchanged is one line with the heading, no change and the stage note (a help mark), no table', !bestOf(allSame, 'foods') && line.includes('<span>Best foods</span>') && line.includes('<span class="whatif-chip">no change</span>') && line.includes('<span class="whatif-chip">Ended by you</span>') && unesc(line).includes('data-tip="ended by you during round 1, its finished runs kept"') && allSame.indexOf('data-best-none') < allSame.indexOf('id="whatIfDetails"'), line);
        check('best: a changed kind beside it still draws its table', !!bestOf(allSame, 'drinks'));
    }
    check('best: one table per kind with Player, a column per slot, gain, error, buyer gain, error', bestOf(html, 'foods').includes('<th>Player</th><th>Slot 1</th><th>Slot 2</th>') && bestOf(html, 'drinks').includes('<th>Player</th><th>Slot 1</th><th class="num"'));
    const stepsHead = html.indexOf('<div class="whatif-h">' + locales.en.result.steps);
    check('best: the baseline sentence is a help mark on the steps heading, which follows the block', stepsHead > idx(locales.en.result.bestDrinks) && unesc(html.slice(stepsHead, html.indexOf('</div>', stepsHead))).includes(`data-tip="${locales.en.result.bestBaseline}"`), html.slice(stepsHead, stepsHead + 300));
    check('best: without names the ids show as they came (item slug, trigger text)', bodyRows(bestOf(panel.renderResult(withBest, t), 'foods'))[0].slice(0, 3).join('|') === 'Alpha|donut (self current_hp <= 60)|cake');
    check('best: an older result without best shows no block and does not fail', !panel.renderResult(result, t).includes(locales.en.result.bestFoods) && !panel.renderResult({ ...result, best: undefined }, t, undefined, nm).includes(locales.en.result.bestBaseline));
    check('best: an empty best (consumables off) shows no block', !panel.renderResult({ ...result, best: { foods: {}, drinks: {} } }, t).includes(locales.en.result.bestFoods));
    {
        const bestG = { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], gainPerUser: -13, sePerUser: 49, buyerNet: 2204, buyerNetSe: 44, ownSuppliesPerDay: -2217 }, Beta: { items: [{ item: '/items/gummy', trigger: null }], gainPerUser: 500, sePerUser: 50, buyerNet: 900, buyerNetSe: 40 }, Gamma: { items: [{ item: '/items/cake', trigger: null }], unchanged: true } }, drinks: {} };
        const g = bodyRows(bestOf(panel.renderResult({ ...result, best: bestG }, t, undefined, nm), 'foods'));
        const nc = locales.en.result.noChange;
        check('best: a changed row says the party gain (no change inside one error), the buyer gain and the saved split in the note', g[0][2] === '≈ 0 ± 49' && g[0][3] === '2204 ± 44' && g[0][4].includes(nc + ' (-13 ± 49) loot share + 2,217 food and drink saved'), JSON.stringify(g[0]));
        const g2 = bodyRows(bestOf(panel.renderResult({ ...result, best: { foods: { Beta: { ...bestG.foods.Beta, ownSuppliesPerDay: -300 } }, drinks: {} } }, t, undefined, nm), 'foods'));
        check('best: a loot share that is not inside its error shows its number in the note', g2[0][4].includes('500 loot share + 300 food and drink saved'), JSON.stringify(g2[0]));
        check('best: a loot share inside one error of the party gain reads no change in the note (the old bare -13 is gone)', !g[0][4].includes('-13 loot share'));
        check('best: a changed row without the saved figure has an empty note; an unchanged one has no row', g[1][2] === '500 ± 50' && g[1][3] === '900 ± 40' && g[1][4] === '' && g.length === 2, JSON.stringify(g));
        check('best: the pt and zh bestGain strings exist and differ from en', ['pt', 'zh'].every((l) => typeof locales[l].result.bestGain === 'string' && locales[l].result.bestGain !== locales.en.result.bestGain));
    }
    check('best: the pt and zh strings exist for every new key', ['bestFoods', 'bestDrinks', 'bestBaseline', 'noCost', 'playerLineFree', 'playerLineFreeNoChange'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== '')) && locales.pt.result.bestBaseline !== locales.en.result.bestBaseline);
    // Cost-0 wording: the Payback cell and the per-player lines; a cost above 0 with no gain keeps the dash.
    const free = { id: 'f', player: 'Alpha', desc: 'Ring free', lastStage: '8x300', gain: 20, se: 4, gainPerUser: 10, sePerUser: 2, sharedGainPerUser: 10, sharedSePerUser: 2, buyerNet: 10, buyerNetSe: 2, cost: 0, payback: null, paybackOwn: null, costPath: 'market', accepted: true, ops: [] };
    const paid = { ...free, id: 'p', desc: 'Ring paid', cost: 500, paybackOwn: null };
    const res = { ...result, steps: [free, paid], singles: [free, paid], confirmation: { gainPerUser: 10, sePerUser: 2, cost: 500, runningSpend: { Alpha: 0, Beta: 500 }, buyerByPlayer: { Alpha: { gain: 10, se: 2, payback: null }, Beta: { gain: 30, se: 5, payback: null } } } };
    const out = panel.renderResult(res, t);
    const payOf = (id) => { const tr = out.split('<tr').find((x) => x.includes('Ring ' + id)); return [...tr.matchAll(/<td([^>]*)>([^]*?)<\/td>/g)].map((m) => m[2]); };
    check('cost 0: the Payback cell of a free change says N/A (steps and each alone)', payOf('free')[6] === locales.en.result.noCost && out.split(locales.en.result.noCost).length - 1 >= 2, JSON.stringify(payOf('free')));
    check('cost 0: a cost above 0 with no positive gain keeps the dash', payOf('paid')[6] === '—');
    const cr = bodyRows(confOf(out));
    check('cost 0: the confirmation row of a player who bought nothing says N/A; one who bought keeps the dash', cr.some((r) => r[0] === 'Alpha' && r[2] === locales.en.result.noCost) && cr.some((r) => r[0] === 'Beta' && r[2] === '—'), JSON.stringify(cr));
    check('cost 0: an older confirmation with no running spend keeps the dash', bodyRows(confOf(panel.renderResult({ ...res, confirmation: { ...res.confirmation, runningSpend: undefined } }, t))).some((r) => r[0] === 'Alpha' && r[2] === '—'));
}
// The pick check (sure.mjs): a step's fresh reading is a small second line inside each gain cell; the picks left out sit closed.
{
    const plain = (s) => arrows(nums(tipsIn(s))).replace(/<[^>]+>/g, '');
    const step ={ id: 's', player: 'Alpha', desc: 'Ring one', lastStage: '8x300', gain: 20, se: 4, gainPerUser: 10, sePerUser: 2, sharedGainPerUser: 10, sharedSePerUser: 2, buyerNet: 30, buyerNetSe: 5, cost: 500, payback: 20, paybackOwn: 20, costPath: 'market', accepted: true, ops: [{ op: 'enhance', player: 'Alpha', slot: 'ring', delta: 1 }], fresh: { seeds: 32, seedFrom: 20001, seedTo: 20032, gain: 18, se: 5, gainPerUser: 9, sePerUser: 2.5, buyerNet: 25, buyerNetSe: 6, accepted: true } };
    const plainStep = { ...step, id: 'p', desc: 'Ring two', fresh: undefined };
    const out = panel.renderResult({ ...result, steps: [step, plainStep], notConfirmed: [] }, t);
    const cells = (name) => { const tr = out.split('<tr').find((x) => x.includes(name)); return [...tr.matchAll(/<td([^>]*)>([^]*?)<\/td>/g)].map((m) => plain(m[2])); };
    const c1 = cells('Ring one'), c2 = cells('Ring two');
    const cellsOf = (r, name) => { const tr = panel.renderResult(r, t).split('<tr').find((x) => x.includes(name)); return [...tr.matchAll(/<td([^>]*)>([^]*?)<\/td>/g)].map((m) => plain(m[2])); };
    // 32 runs: t 2.744, so 2.5 is 6.9 and 6 is 16.5. 8 runs: 3.499, so 2 is 7.0 and 5 is 17.5. 64 runs: 2.656, so 2 is 5.3 and 5 is 13.3. 16 runs: 2.947, so 2 is 5.9.
    check('fresh: a chosen change shows its fresh reading in place of the search reading (party 9 ± 6.9 shows 9 ± 7: the margin takes the decimals of the figure, rounded up; buyer 25 ± 17), and no second line', c1[3] === '9 ± 7' && c1[4] === '25 ± 17' && !out.includes('whatif-fresh') && !out.includes('seeds'), JSON.stringify(c1));
    check('fresh: a step without a reading shows its search reading (10 ± 7, 30 ± 18)', c2[3] === '10 ± 7' && c2[4] === '30 ± 18', JSON.stringify(c2));
    check('fresh: no legend line for a second line that is gone', !('freshLegend' in locales.en.result) && !out.includes('Second line'));
    check('fresh: a fresh gain within one error reads no change (the word replaces the value and its error)', cellsOf({ ...result, steps: [{ ...step, fresh: { ...step.fresh, gainPerUser: 1, sePerUser: 2 } }] }, 'Ring one')[3] === locales.en.result.noChange);
    check('size floor: a figure under basePerUser / 10000 reads no change, however small its error (25 ± 6 against a floor of 100)', cellsOf({ ...result, basePerUser: 1e6, steps: [step] }, 'Ring one')[4] === locales.en.result.noChange && cellsOf({ ...result, basePerUser: 1e6, steps: [step] }, 'Ring one')[3] === locales.en.result.noChange);
    check('size floor: no basePerUser or a negative one gives no floor; a figure over the floor shows its number', cellsOf({ ...result, basePerUser: undefined, steps: [step] }, 'Ring one')[4] === '25 ± 17' && cellsOf({ ...result, basePerUser: -1e6, steps: [step] }, 'Ring one')[4] === '25 ± 17' && cellsOf({ ...result, basePerUser: 100, steps: [step] }, 'Ring one')[4] === '25 ± 17');
    check('fresh: the payback of a chosen change is its cost over the fresh buyer gain (500 / 25 = 20; 500 / 50 = 10); without a positive fresh gain it shows what the row says, a dash when the buyer gain shown reads no change', cellsOf({ ...result, steps: [step] }, 'Ring one')[6] === '20 days' && cellsOf({ ...result, steps: [{ ...step, paybackOwn: 99, fresh: { ...step.fresh, buyerNet: 50 } }] }, 'Ring one')[6] === '10 days' && cellsOf({ ...result, steps: [{ ...step, paybackOwn: 99, fresh: { ...step.fresh, buyerNet: -5 } }] }, 'Ring one')[6] === '—' && cellsOf({ ...result, steps: [{ ...step, paybackOwn: 99, fresh: { ...step.fresh, buyerNet: -50 } }] }, 'Ring one')[6] === '3 months' && cellsOf({ ...result, steps: [{ ...step, cost: 0, paybackOwn: undefined }] }, 'Ring one')[6] === locales.en.result.noCost);
    const nc = { ...step, id: 'n', desc: 'Ring three', step: 2, fresh: { seeds: 64, gainPerUser: 30, sePerUser: 2, buyerNet: 80, buyerNetSe: 5, accepted: false } };
    const h2 = panel.renderResult({ ...result, steps: [step], notConfirmed: [nc, { ...nc, id: 'm', desc: 'Ring four', step: 3 }] }, t);
    const i = h2.indexOf('id="whatIfNotConfirmed"');
    check('not confirmed: a heading with its count (a chip) and a toggle, the list closed by default and apart from the steps', h2.includes(locales.en.result.notConfirmed) && h2.includes('data-whatif-more="whatIfNotConfirmed"') && /<table[^>]*id="whatIfNotConfirmed" hidden>/.test(h2) && foldOf(h2, 'whatIfNotConfirmed').includes('whatif-chip-n"><span data-num="2"') && foldOf(h2, 'whatIfNotConfirmed').includes('data-show="Show" data-hide="Hide">Show</button>') && !h2.slice(0, h2.indexOf(locales.en.result.notConfirmed)).includes('Ring three'));
    check('not confirmed: each row has the player, the change, its step (a chip, titled fresh runs), its fresh gain and error (no seed count)', JSON.stringify(listRows(h2, 'whatIfNotConfirmed')) === JSON.stringify([['Alpha', 'Ring three', 'at step 2', '—', '30 ± 6', '80 ± 14'], ['Alpha', 'Ring four', 'at step 3', '—', '30 ± 6', '80 ± 14']]) && JSON.stringify(headsOf(listTb(h2, 'whatIfNotConfirmed'))) === JSON.stringify(['Player', 'Change', 'Stage', 'Why', 'Shared loot gain per user', "Buyer's gain"]) && /<span class="whatif-chip" title="fresh runs">at step <span data-num="2"[^>]*>2<\/span><\/span>/.test(listTb(h2, 'whatIfNotConfirmed')) && !plain(h2.slice(i)).includes('seeds'), JSON.stringify(listRows(h2, 'whatIfNotConfirmed')));
    check('not confirmed: an EXP result shows the gain only', JSON.stringify(listRows(panel.renderResult({ ...result, goal: 'exp', steps: [], notConfirmed: [{ ...nc, fresh: { seeds: 16, gainPerUser: 30, sePerUser: 2, accepted: false } }] }, t), 'whatIfNotConfirmed')) === JSON.stringify([['Alpha', 'Ring three', 'at step 2', '—', '30 ± 6', '—']]));
    check('not confirmed: an older result (no field) or an empty list shows nothing', !panel.renderResult(result, t).includes(locales.en.result.notConfirmed) && !panel.renderResult({ ...result, notConfirmed: [] }, t).includes(locales.en.result.notConfirmed));
    // Two causes, two labels: a leader refused by the pick check inside the race (inRace) is "left out in the race", never "the fresh runs did not confirm them"; the confirmation's own entries keep the old wording.
    const mixed = panel.renderResult({ ...result, steps: [step], notConfirmed: [{ ...nc, id: 'r1', desc: 'Ring five', inRace: true }, { ...nc, id: 'r2', desc: 'Ring six', inRace: true }, nc] }, t);
    const mi = mixed.indexOf('id="whatIfLeftOut"'), mj = mixed.indexOf('id="whatIfNotConfirmed"');
    check('left out in the race: its own heading, count, note and closed list; the entries that were locked and not confirmed stay in "Not confirmed", counted apart', mi > 0 && mj > 0 && mixed.includes(locales.en.result.leftOut) && plain(foldOf(mixed, 'whatIfLeftOut')).includes('(2 led a race at some point; the pick check on their readings in the race did not confirm them, so they were left out)') && foldOf(mixed, 'whatIfLeftOut').includes('whatif-chip-n"><span data-num="2"') && foldOf(mixed, 'whatIfNotConfirmed').includes('whatif-chip-n"><span data-num="1"') && mixed.slice(mi, mj > mi ? mj : undefined).includes('Ring five') && !mixed.slice(mj).includes('Ring five') && mixed.slice(mj).includes('Ring three') && /<span class="whatif-chip" title="readings in the race">at step <span data-num="2"[^>]*>2<\/span><\/span>/.test(listTb(mixed, 'whatIfLeftOut')) && JSON.stringify(listRows(mixed, 'whatIfLeftOut')[0]) === JSON.stringify(['Alpha', 'Ring five', 'at step 2', '—', '30 ± 6', '80 ± 14']));
    check('left out in the race: the old "fresh runs did not confirm" note is only on the entries that were checked on fresh runs; a result with only race entries has no "Not confirmed" list; EXP shows the gain only', !plain(panel.renderResult({ ...result, steps: [step], notConfirmed: [{ ...nc, inRace: true }] }, t)).includes('fresh runs did not confirm') && !panel.renderResult({ ...result, steps: [step], notConfirmed: [{ ...nc, inRace: true }] }, t).includes('whatIfNotConfirmed') && JSON.stringify(listRows(panel.renderResult({ ...result, goal: 'exp', steps: [], notConfirmed: [{ ...nc, inRace: true, fresh: { seeds: 16, gainPerUser: 30, sePerUser: 2, accepted: false } }] }, t), 'whatIfLeftOut')) === JSON.stringify([['Alpha', 'Ring three', 'at step 2', '—', '30 ± 6', '—']]));
    // "Chosen changes" with no pick: the one line says why. "No change gains beyond its error" only when every candidate was decided.
    const none = (extra) => panel.renderResult({ ...result, steps: [], confirmation: undefined, endedByUser: undefined, ...extra }, t);
    check('no steps: a screen that ended on the round limit with changes still in the running says so (the rounds and the count, singular too), not "No change gains beyond its error"', plain(none({ endedByCap: { screen: { rounds: 8, left: 5 } } })).includes('The search reached its round limit (8 rounds) with 5 changes still in the running; none was picked.') && plain(none({ endedByCap: { screen: { rounds: 8, left: 1 } } })).includes('with 1 change still in the running') && !none({ endedByCap: { screen: { rounds: 8, left: 5 } } }).includes(locales.en.result.noSteps) && none({ endedByCap: { screen: { rounds: 8, left: 5 } } }).includes('data-no-steps="cap"'));
    check('no steps: ended by the user with no pick says that; a cap on the foods or drinks only, or a cap with nothing left, keeps "No change gains beyond its error"', plain(none({ endedByUser: { screen: 2 } })).includes('You ended the search for changes before it picked one') && !none({ endedByUser: { screen: 2 } }).includes(locales.en.result.noSteps) && none({ endedByCap: { foods: { rounds: 8, left: 4 }, drinks: { rounds: 8, left: 9 } } }).includes(locales.en.result.noSteps) && none({ endedByCap: { screen: { rounds: 8, left: 0 } } }).includes(locales.en.result.noSteps) && none({}).includes(locales.en.result.noSteps) && none({ endedByUser: { foods: 1 } }).includes(locales.en.result.noSteps));
    check('no steps and left out: pt and zh have every new key, with the same placeholders as English', ['noStepsCap', 'noStepsCapOne', 'noStepsUser', 'leftOut', 'leftOutNote', 'leftOutShow', 'leftOutHide', 'leftOutItem', 'leftOutItemExp'].every((k) => ['pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== locales.en.result[k] && (locales.en.result[k].match(/\{\{\w+\}\}/g) || []).every((ph) => locales[l].result[k].includes(ph)))));
    const keys = ['overPayback', 'overPaybackNote', 'overPaybackShow', 'overPaybackHide', 'overPaybackDays', 'overPaybackNever', 'bestGainExp', 'notConfirmed', 'notConfirmedNote', 'notConfirmedShow', 'notConfirmedHide', 'notConfirmedItem', 'notConfirmedItemExp'];
    check('fresh: the pt and zh strings exist for every new key, differ from en and keep the placeholders; no locale string says seeds or sementes', keys.every((k) => ['pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== locales.en.result[k] && (locales[l].result[k].match(/\{\{\w+\}\}/g) || []).sort().join() === (locales.en.result[k].match(/\{\{\w+\}\}/g) || []).sort().join())) && !['en', 'pt', 'zh'].some((l) => Object.entries(locales[l].result).some(([k, v]) => /\{\{seeds\}\}/.test(v) || (k !== 'notConfirmed' && k !== 'fewSeeds' && /\bseeds\b|sementes|种子/.test(v)))));
}
// The live report (the whole report unfolds as the search goes): the same renderer, with a running mark; a partial
// result with only the foods, then with steps, then the final one. The foods and drinks carry their own fresh line.
{
    const plain = (s) => arrows(nums(tipsIn(s))).replace(/<[^>]+>/g, '');
    const fresh = { seeds: 32, gainPerUser: 12, sePerUser: 3.5, buyerNet: 41, buyerNetSe: 6.5, accepted: true };
    const foods = { Alpha: { items: [{ item: '/items/donut', trigger: null }], gain: 22, se: 6, gainPerUser: 11, sePerUser: 3, buyerNet: 40, buyerNetSe: 6, ownSuppliesPerDay: -29, stage: '8x300', fresh }, Beta: { items: [{ item: '/items/cake', trigger: null }], unchanged: true } };
    const live0 = { goal: 'profit', budgets: { Alpha: 100 }, setups: [], options: { zone: '/actions/combat/fly', tier: 0 }, best: { foods, drinks: {} }, steps: [], singles: [{ id: 'hf', player: 'Alpha', desc: 'Alpha food', hiddenFood: true }], notConfirmed: [] };
    const h0 = panel.renderResult(live0, t, undefined, null, true);
    check('live: the running mark shows, with only the foods the foods group shows and nothing else of the table', h0.includes(locales.en.result.running) && h0.includes(locales.en.result.bestFoods) && !h0.includes(locales.en.result.bestDrinks) && tablesOf(h0).length === 0 && !h0.includes('data-best="drinks"'));
    check('live: no "no steps" and no "no singles" message and no steps heading while running; the baseline line waits for both groups', !h0.includes(locales.en.result.noSteps) && !h0.includes(locales.en.result.noSingles) && !h0.includes(locales.en.result.steps) && !h0.includes(locales.en.result.singles) && !h0.includes(locales.en.result.bestBaseline));
    check('live: no totals line while running (the confirmation is not in a snapshot)', !h0.includes('data-confirm="players"'));
    check('live: the foods line shows the filling\'s fresh reading in place of the search one (32 runs, t 2.744: party 12 ± 9.6 shows 12 ± 10, buyer 41 ± 17.8 shows 41 ± 18: rounded up), no second line and no seeds; an unchanged player has none', JSON.stringify(bodyRows(bestOf(h0, 'foods'))[0].slice(0, 4)) === JSON.stringify(['Alpha', 'donut', '12 ± 10', '41 ± 18']) && !h0.includes('whatif-fresh') && !plain(h0).includes('seeds'));
    const note = bodyRows(bestOf(panel.renderResult({ ...live0, best: { foods: { Alpha: { ...foods.Alpha, ownSuppliesPerDay: -35 } }, drinks: {} } }, t, undefined, null, true), 'foods'))[0][4];
    check('live: the split of the buyer gain is from the same fresh reading, so its two parts add up to it (12 + 29 = 41)', note.includes('12 loot share + 29 food and drink saved'), note);
    const old = JSON.parse(JSON.stringify(live0)); delete old.best.foods.Alpha.fresh;
    check('live: a filling with no fresh reading (an older result) shows its search reading (8 runs, t 3.499: 11 ± 11, 40 ± 21)', JSON.stringify(bodyRows(bestOf(panel.renderResult(old, t, undefined, null, true), 'foods'))[0].slice(0, 4)) === JSON.stringify(['Alpha', 'donut', '11 ± 11', '40 ± 21']));
    const step = { id: 's', player: 'Alpha', desc: 'Ring one', lastStage: '8x300', gain: 20, se: 4, gainPerUser: 10, sePerUser: 2, sharedGainPerUser: 10, sharedSePerUser: 2, buyerNet: 30, buyerNetSe: 5, ownSuppliesPerDay: -20, cost: 100, payback: 3, paybackOwn: 3, costPath: 'market', accepted: true, ops: [], fresh };
    const live1 = { ...live0, best: { foods, drinks: { Alpha: { items: [{ item: '/items/attack_coffee' }], unchanged: true } } }, steps: [step], singles: [...live0.singles, { ...step, id: 'x', fresh: undefined }] };
    const h1 = panel.renderResult(live1, t, undefined, null, true);
    check('live: with steps the heading reads so far, the steps table and the each-change table draw, still no totals and no no-steps message', new RegExp('<div class="whatif-h">' + locales.en.result.steps + '(<span class="whatif-help"[^>]*>\\?</span>)? <span class="text-secondary fw-normal small">· ' + locales.en.result.soFar + '</span>').test(h1) && plain(h1).includes('· ' + locales.en.result.soFar) && tablesOf(h1).length === 2 && !h1.includes('data-confirm="players"') && !h1.includes(locales.en.result.noSteps) && h1.includes(locales.en.result.bestBaseline));
    const done = panel.renderResult({ ...live1, confirmation: { gain: 20, se: 4, gainPerUser: 10, sePerUser: 2, cost: 100, payback: 3, buyerByPlayer: { Alpha: { gain: 30, se: 5, payback: 3 } } } }, t);
    check('live: the final report has no running mark and no so far, and the totals', !done.includes(locales.en.result.running) && !done.includes(locales.en.result.soFar) && !!confOf(done));
    check('live: a stopped search keeps what it got, marked as stopped', panel.renderResult(live1, t, undefined, null, 'stopped').includes(locales.en.result.stoppedMark) && !panel.renderResult(live1, t, undefined, null, 'stopped').includes(locales.en.result.running));
    check('live: a finished result with no steps still says so, and an EXP food line shows the party fresh gain only (no seeds)', panel.renderResult({ ...live0, best: undefined }, t).includes(locales.en.result.noSteps) && JSON.stringify(bodyRows(bestOf(panel.renderResult({ ...live0, goal: 'exp', best: { foods: { Alpha: { items: [{ item: '/items/donut' }], gain: 5, se: 1, gainPerUser: 5, sePerUser: 1, stage: '8x300', fresh: { seeds: 16, gainPerUser: 4, sePerUser: 1 } } }, drinks: {} } }, t, undefined, null, true), 'foods'))[0].slice(0, 4)) === JSON.stringify(['Alpha', 'donut', '4 ± 3', '—']));
    // Not confirmed: a filling left out says where.
    const nc = (kind, step) => ({ id: 'n' + kind, player: 'Alpha', desc: 'Alpha ' + kind + ' filling', kind, step, fresh: { seeds: 16, gainPerUser: 9, sePerUser: 2, buyerNet: 3, buyerNetSe: 4, accepted: false } });
    const h = plain(panel.renderResult({ ...live1, notConfirmed: [nc('food', null), nc('drink', null), { ...nc(undefined, 4), kind: undefined }] }, t));
    const ncRows = listRows(panel.renderResult({ ...live1, notConfirmed: [nc('food', null), nc('drink', null), { ...nc(undefined, 4), kind: undefined }] }, t), 'whatIfNotConfirmed');
    check('not confirmed: a filling is listed as left out in the foods or the drinks, a pick as at its step', JSON.stringify(ncRows.map((r) => r.slice(0, 5))) === JSON.stringify([['Alpha', 'food filling', 'in the foods', '—', '9 ± 6'], ['Alpha', 'drink filling', 'in the drinks', '—', '9 ± 6'], ['Alpha', 'undefined filling', 'at step 4', '—', '9 ± 6']]) && ncRows.length === 3 && panel.renderResult({ ...live1, notConfirmed: [nc('food', null)] }, t).includes('<span class="whatif-chip" title="fresh runs">in the foods</span>'), JSON.stringify(ncRows));
    check('live: the pt and zh strings exist for every new key and keep the placeholders', ['running', 'stoppedMark', 'soFar', 'notConfirmedAtStep', 'notConfirmedAtFood', 'notConfirmedAtDrink', 'notConfirmedItem'].every((k) => ['pt', 'zh'].every((l) => typeof locales[l].result[k] === 'string' && locales[l].result[k] !== locales.en.result[k] && (locales.en.result[k].match(/\{\{\w+\}\}/g) || []).every((ph) => locales[l].result[k].includes(ph)))));
    check('live: the status URL carries the version the window has, none at 0', panel.API.status('a b', 0) === '/api/search/a%20b' && panel.API.status('x', 7) === '/api/search/x?since=7');
    check('chart: the round records of a finished search are asked at /api/results/<id>/rounds (the id is escaped)', panel.API.rounds('a b') === '/api/results/a%20b/rounds' && panel.API.rounds('x') === '/api/results/x/rounds');
    check('chart: a stage of the record goes by the same words as the progress parts (foods, drinks, screen, greedy step N: the race for change N + 1)', panel.stageLabel('foods', t) === t('progress.partFoods') && panel.stageLabel('drinks', t) === t('progress.partDrinks') && panel.stageLabel('screen', t) === t('progress.partScreen') && panel.stageLabel('greedy step 3', t) === t('progress.partStep', { n: 4 }) && panel.stageLabel('other', t) === 'other');
    check('chart: a budget-group race goes by its stage words plus "budget groups" (greedy step N is change N + 1, as the progress parts)', panel.stageLabel('screen groups', t) === t('chart.groupsStage', { stage: t('progress.partScreen') }) && panel.stageLabel('greedy step 2 groups', t) === t('chart.groupsStage', { stage: t('progress.partStep', { n: 3 }) }));
    const part = { kind: 'foods', state: 'running', round: 3, phase: 'search', contending: 4, paused: 0, dropped: 0, runs: 10, simHours: 50, runsPlanned: 0, runsDone: 0 };
    const flyHtml = (inFlight) => plain(panel.renderParts({ state: 'running', progress: { parts: [part], ...(inFlight ? { inFlight } : {}) } }, t));
    check('chart: "N runs in flight" shows on the running stage when the core reports some, never for 0 or when it reports none', flyHtml({ runs: 3, ids: ['a'] }).includes('3 runs in flight') && flyHtml({ runs: 1, ids: ['a'] }).includes('1 run in flight') && !flyHtml({ runs: 0, ids: [] }).includes('in flight') && !flyHtml(null).includes('in flight'), flyHtml({ runs: 3, ids: ['a'] }));
    check('chart: pt and zh have the chart strings, with the same placeholders as English', Object.keys(locales.en.chart).every((k) => ['pt', 'zh'].every((l) => typeof locales[l].chart?.[k] === 'string' && (locales.en.chart[k].match(/\{\{\w+\}\}/g) || []).every((ph) => locales[l].chart[k].includes(ph)))));
}
{ // The poll wait: 1 s normally; 250 ms until fastUntil (after a press), and while a pressed stage button's part is still running.
    const { pollDelay, POLL_MS, FAST_POLL_MS } = panel;
    const st = (state) => ({ state: 'running', progress: { parts: [{ kind: 'drinks', index: 0, state }, { kind: 'steps', index: 0, state: 'waiting' }] } });
    const pressed = { key: 'drinks:0', mode: 'skip' };
    check('poll wait: 1 s with nothing pressed, 250 ms before fastUntil', POLL_MS === 1000 && FAST_POLL_MS === 250 && pollDelay(st('running'), null, 100, 0) === POLL_MS && pollDelay(st('running'), null, 100, 200) === FAST_POLL_MS && pollDelay(null, null, 100, 200) === FAST_POLL_MS);
    check('poll wait: fast while the pressed part runs, normal once it is done, or for a part not in the progress', pollDelay(st('running'), pressed, 100, 0) === FAST_POLL_MS && pollDelay(st('done'), pressed, 100, 0) === POLL_MS && pollDelay(st('running'), { key: 'foods:0', mode: 'skip' }, 100, 0) === POLL_MS && pollDelay({ state: 'running', progress: {} }, pressed, 100, 0) === POLL_MS);
}
// The payback limit: the list of changes left out for paying back too slowly, closed by default after the
// over-budget list, in the one list renderer; and the field in the request.
{
    const plain = (s) => arrows(nums(tipsIn(s))).replace(/<[^>]+>/g, '');
    const slow = { id: 'sl', player: 'Alpha', desc: 'Ring nine', cost: 90000, costPath: 'market', paybackDays: 612, accepted: true, ops: [] };
    const res = { ...result, options: { ...(result.options || {}), maxPaybackDays: 365 }, overBudget: [{ id: 'ob', player: 'Alpha', desc: 'Ring eight', cost: 5e9, costPath: 'market' }], overPayback: [slow, { ...slow, id: 'sl2', desc: 'Ring ten', paybackDays: null }] };
    const h = panel.renderResult(res, t), j = h.indexOf('id="whatIfOverPayback"');
    check('over payback: a heading with the note (count and days from the options), a Show link, the list closed by default', h.includes('Pays back too slowly') && plain(foldOf(h, 'whatIfOverPayback')).includes('(2, not chosen: each pays back in more than 365 days)') && foldOf(h, 'whatIfOverPayback').includes('whatif-chip-n"><span data-num="2"') && h.includes('data-whatif-more="whatIfOverPayback"') && foldOf(h, 'whatIfOverPayback').includes('data-show="Show" data-hide="Hide">Show</button>') && /<table[^>]*id="whatIfOverPayback" hidden>/.test(h));
    check('over payback: each item has the player, the change, its cost and its days (or that nothing pays it back)', JSON.stringify(listRows(h, 'whatIfOverPayback')) === JSON.stringify([['Alpha', 'Ring nine', '90000', '20 months'], ['Alpha', 'Ring ten', '90000', 'no gain to pay it back']]) && JSON.stringify(headsOf(listTb(h, 'whatIfOverPayback'))) === JSON.stringify(['Player', 'Change', 'Cost', 'Payback']), JSON.stringify(listRows(h, 'whatIfOverPayback')));
    check('over payback: the list sits after "Priced, over budget"; none without the field (an older result) or with an empty list', h.indexOf('id="whatIfOverBudget"') > 0 && h.indexOf('id="whatIfOverBudget"') < j && !panel.renderResult({ ...res, overPayback: undefined }, t).includes('whatIfOverPayback') && !panel.renderResult({ ...res, overPayback: [] }, t).includes('whatIfOverPayback'));
    const limitOf = (maxPaybackDays) => /more than ([^)]*)\)/.exec(plain(foldOf(panel.renderResult({ ...res, options: { ...res.options, maxPaybackDays } }, t), 'whatIfOverPayback')))?.[1];
    check('over payback: the limit is written in the days typed (76 is "76 days", never months); no limit reads the 5-year horizon', limitOf(76) === '76 days' && limitOf(1) === '1 day' && limitOf(1825) === '1,825 days' && limitOf(0) === '5 years', JSON.stringify([76, 1, 1825, 0].map(limitOf)));
    const body = (maxPayback) => panel.searchBody({ slots: [{ id: '1', name: 'Alpha', json: '{}' }], goal: 'profit', budgets: { Alpha: 1 }, levers: ['equip'], maxPayback });
    check('request: the payback limit goes in the body as a number (0 = no limit), and is left out when the window sends none', body('365').maxPayback === 365 && body(0).maxPayback === 0 && body('0').maxPayback === 0 && !('maxPayback' in body(undefined)) && !('maxPayback' in body('')));
}
// The price path (each row names how it was priced): one helper names how a row was priced in every list with a cost,
// from the core's fields (prices.mjs from / to / toListed, core.mjs priceFields); a plain market buy names nothing in a list line.
{
    const plain = (s) => nums(s).replace(/<[^>]+>/g, '');
    const { makePricer } = await imp('tools/whatif/prices.mjs');
    // A synthetic market: the body has asks at +0..+4 and +6 only; the robe has a +10 bid; a Philosopher's Mirror is listed and prices nothing (not priced for now).
    const market = { '/items/philosophers_mirror': { 0: { a: 100, b: -1 } }, '/items/b': { 0: { a: 1, b: -1 }, 2: { a: 2, b: -1 }, 3: { a: 3, b: -1 }, 4: { a: 4, b: 3 }, 6: { a: 1e9, b: -1 } }, '/items/r': { 10: { a: 50, b: 40 } } };
    const P = makePricer(market), sw = P.swap('/items/r', 10, '/items/b', 10), six = P.buy('/items/b', 6), up = P.upgrade('/items/b', 4, 5);
    check('prices: a level the market does not sell has no price, a Mirror listed or not; a level it sells costs its ask', !sw.known && sw.note === 'no seller' && !up.known && six.cost === 1e9 && six.path === 'market' && !('mirrors' in sw), JSON.stringify({ sw, six, up }));
    const sold = { costPath: 'buy, sell old', note: '' };
    const tOf = (l) => (key, params = {}) => { const s = lookup(locales[l], key); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k])) : '#' + key; };
    check('price path: buy, sell old in en, pt and zh', panel.pricePath(sold, t) === 'buy, sell old' && ['pt', 'zh'].every((l) => { const x = panel.pricePath(sold, tOf(l)); return x && !x.startsWith('#') && x !== 'buy, sell old'; }), panel.pricePath(sold, tOf('pt')) + ' | ' + panel.pricePath(sold, tOf('zh')));
    check('price path: the other paths and notes in the shown language, an unknown one as written, no upper-bound caveat', panel.pricePath({ costPath: 'buy, sell old', note: 'old item has no buyer, kept, not counted' }, t) === 'buy, sell old (the old item has no buyer: kept, not counted)' && panel.pricePath({ costPath: 'books', note: '25 x berserk; upper bound (XP inside the level unknown)' }, t) === 'ability books (25 x berserk)' && panel.pricePath({ costPath: 'something new' }, t) === 'something new');
    const res = { ...result, steps: [{ ...result.steps[0], ...sold, cost: 5e9 }], overBudget: [{ id: 'ob', player: 'Alpha', desc: 'Body b +10', cost: 12e9, ...sold }, { id: 'ob2', player: 'Alpha', desc: 'Ring eight', cost: 5e9, costPath: 'market', note: '' }], overPayback: [{ id: 'sl', player: 'Alpha', desc: 'Ring nine', cost: 90000, costPath: 'buy, sell old', note: '', paybackDays: 612, accepted: true, ops: [] }] };
    const h = panel.renderResult(res, t), ob = plain(h.slice(h.indexOf('id="whatIfOverBudget"'))), op = plain(h.slice(h.indexOf('id="whatIfOverPayback"')));
    check('lists: an over-budget row names its price path in its Cost cell; a plain market buy names none', ob.includes('AlphaBody b +1012000000000 (buy, sell old)') && /AlphaRing eight5000000000(?! \()/.test(ob), ob.slice(0, 400));
    check('lists: a pays-back-too-slowly row names its price path in its Cost cell, before the payback days', op.includes('AlphaRing nine90000 (buy, sell old)20 months'), op.slice(0, 300));
    check('tables: the chosen row\'s How it is bought cell is the same text', bodyRows(tablesOf(h)[0])[0].some((c) => c === 'buy, sell old'), JSON.stringify(bodyRows(tablesOf(h)[0])[0]));
}
// The "so far" rows (TODO item 6): while a Change is searched, every candidate of the latest round record whose gain so far is above 0 is a row of the
// chosen changes, marked "so far", below the confirmed rows, with no Apply button; it goes when it stops being positive, appears when it becomes positive,
// and is not repeated once its check passed (a confirmed row). One row code for both (stepRow).
{
    const lead = (id, player, desc, reading, extra = {}) => ({ id, player, desc, cost: 5e5, seeds: 8, readingSeeds: 8, status: 'contending', tooFew: false, reading, low: reading - 100, high: reading + 100, buyerNet: reading * 2, netLow: reading * 2 - 300, netHigh: reading * 2 + 300, payback: 50, ...extra });
    const round = (stage, leaders) => ({ round: 3, stage, pools: [{ key: 'Alpha:paid', leaders: leaders.filter((l) => l.player === 'Alpha') }, { key: 'Beta:paid', leaders: leaders.filter((l) => l.player === 'Beta') }] });
    const ls = [lead('x', 'Alpha', 'Alpha Necklace +2 → +3', 800), lead('y', 'Beta', 'Beta Cape +1 → +2', 1200), lead('z', 'Beta', 'Beta Belt +0 → +1', -40), lead('r', 'Alpha', 'Alpha Earrings +1 → +2', 900, { status: 'refuted' }), lead('f', 'Alpha', 'Alpha Pouch +1 → +2', 700, { tooFew: true, readingSeeds: 0 }), lead('s', 'Alpha', 'Alpha Gym 0 → 1', 1500, { readingSeeds: 1, low: null, high: null, netLow: null, netHigh: null })];
    const pr = { stage: 'greedy step 2' };
    const rows = panel.soFarSteps(round('greedy step 2', ls), pr, result.steps);
    check('so far: the candidates of the running Change with a gain so far above 0, largest first, one on a rough figure after the firm ones and marked (ruled out, no run yet and not positive are not)', JSON.stringify(rows.map((r) => r.desc)) === JSON.stringify(['Beta Cape +1 → +2', 'Alpha Necklace +2 → +3', 'Alpha Gym 0 → 1']) && rows.every((r) => r.soFar === true) && rows.map((r) => r.rough === true).join() === 'false,false,true', JSON.stringify(rows.map((r) => r.desc)));
    check('so far: the round record\'s figure is the row\'s (gain 1200, its range\'s half as its ±; the buyer\'s gain too)', rows[0].gainPerUser === 1200 && rows[0].pmPerUser === 100 && rows[0].buyerNet === 2400 && rows[0].buyerNetPm === 300 && rows[0].cost === 5e5, JSON.stringify(rows[0]));
    check('so far: also while that Change\'s winner is checked; none once another stage runs (the record is of an earlier Change), none for a foods or drinks race, none with no record', panel.soFarSteps(round('greedy step 2', ls), { stage: 'confirming picks', checkingStage: 'greedy step 2' }).length === 3 && panel.soFarSteps(round('greedy step 2', ls), { stage: 'greedy step 3' }).length === 0 && panel.soFarSteps(round('foods', ls), { stage: 'foods' }).length === 0 && panel.soFarSteps(null, pr).length === 0);
    check('so far: the screen (Change 1) shows them too', panel.soFarSteps(round('screen', ls), { stage: 'screen' }).length === 3);
    const passed = [...result.steps, { id: 'y', player: 'Beta', desc: 'Beta Cape +1 → +2', gainPerUser: 1100, sePerUser: 200, cost: 5e5, accepted: true }];
    check('so far: a row whose check passed is a confirmed row and no longer a "so far" one', JSON.stringify(panel.soFarSteps(round('greedy step 2', ls), { stage: 'confirming picks', checkingStage: 'greedy step 2' }, passed).map((r) => r.desc)) === JSON.stringify(['Alpha Necklace +2 → +3', 'Alpha Gym 0 → 1']));
    const next = panel.soFarSteps(round('greedy step 2', [lead('x', 'Alpha', 'Alpha Necklace +2 → +3', -5), lead('z', 'Beta', 'Beta Belt +0 → +1', 300), lead('y', 'Beta', 'Beta Cape +1 → +2', 1300)]), pr, result.steps);
    check('so far: a row that stops being positive goes away, one that becomes positive appears', JSON.stringify(next.map((r) => r.desc)) === JSON.stringify(['Beta Cape +1 → +2', 'Beta Belt +0 → +1']), JSON.stringify(next.map((r) => r.desc)));
    const h = panel.renderResult({ ...result, confirmation: undefined }, t, Date.now(), null, true, rows);
    const trs = [...h.matchAll(/<tr([^>]*)>([^]*?)<\/tr>/g)].filter((m) => /data-so-far|data-whatif-apply="steps:/.test(m[0]));
    const kinds = trs.map((m) => (/data-so-far/.test(m[1]) ? 'S' : 'C')).join('');
    check('so far: drawn under "Chosen changes, in order", below the 3 confirmed rows, one per candidate', kinds === 'CCCSSS' && h.indexOf(locales.en.result.steps) < h.indexOf('data-so-far'), kinds);
    const soRows = trs.filter((m) => /data-so-far/.test(m[1]));
    check('so far: a "so far" row has no Apply button and no number, its mark reads "so far" with a tooltip saying it cannot be applied, and shows its figure (1,200 ± 100)', soRows.every((m) => !/data-whatif-apply/.test(m[2]) && /<td><\/td>/.test(m[2].slice(0, 12)) && m[2].includes('>' + locales.en.result.soFar + '<') && m[2].includes(locales.en.result.soFarRowTip.slice(0, 20))) && soRows[0][2].includes('data-num="1200"') && soRows[0][2].includes('data-num="100"'), soRows[0]?.[2]);
    check('so far: a rough row is greyed and its figure from one run has no ± (1,500)', /whatif-rough/.test(soRows[2][1]) && !/whatif-rough/.test(soRows[0][1]) && soRows[2][2].includes('data-num="1500"') && !soRows[2][2].includes(' ± ') && !soRows[2][2].includes('NaN'), soRows[2]?.[0]);
    // Row 172: a "so far" row's payback is the buyer's (the round record's payback is cost over the buyer's gain), so its dash follows the buyer's
    // gain: shared loot reading "no change" beside a clear buyer's gain shows the days; both reading "no change" keeps the dash with the days on hover (row 170).
    const payOf = (leads) => { const x = panel.renderResult({ ...result, steps: [], confirmation: undefined }, t, Date.now(), null, true, panel.soFarSteps(round('greedy step 2', leads), pr, [])); const m = x.match(/<tr[^>]*data-so-far[^>]*>([^]*?)<\/tr>/); return m ? m[1].match(/<td[^>]*>[^]*?<\/td>/g)[6] : ''; };
    const clearBuyer = payOf([lead('p', 'Alpha', 'Alpha Earrings +7 → +8', 30, { low: -70, high: 130, buyerNet: 490000, netLow: 332000, netHigh: 648000, payback: 1377.6 })]);
    check('so far: shared loot "no change" beside a clear buyer\'s gain shows the payback days, not a dash', clearBuyer.includes('>4 years<') && !/<span title="[^"]*">—<\/span>/.test(clearBuyer), clearBuyer);
    const bothNone = payOf([lead('q', 'Alpha', 'Alpha Earrings +7 → +8', 30, { low: -70, high: 130, buyerNet: 40, netLow: -260, netHigh: 340, payback: 1377.6 })]);
    check('so far: "no change" in both gain columns keeps the dash with the days on hover', /<span title="4 years">—<\/span>/.test(bothNone), bothNone);
    check('so far: with no confirmed change yet, the heading and the "so far" rows show', (() => { const x = panel.renderResult({ ...result, steps: [], confirmation: undefined }, t, Date.now(), null, true, rows); return x.includes(locales.en.result.steps) && (x.match(/data-so-far/g) || []).length === 3 && !x.includes('data-no-steps'); })());
    check('so far: none drawn without the rows (a finished report, a stopped one)', !panel.renderResult(result, t).includes('data-so-far'));
    for (const [l, tl] of [['pt', (key, p = {}) => lookup(locales.pt, key).replace(/\{\{(\w+)\}\}/g, (_, k) => String(p[k]))], ['zh', (key, p = {}) => lookup(locales.zh, key).replace(/\{\{(\w+)\}\}/g, (_, k) => String(p[k]))]]) {
        const x = panel.renderResult({ ...result, confirmation: undefined }, tl, Date.now(), null, true, rows);
        check('so far: the mark and its tooltip in ' + l, x.includes('>' + locales[l].result.soFar + '<') && typeof locales[l].result.soFarRowTip === 'string' && x.includes(locales[l].result.soFarRowTip.slice(0, 8)));
    }
    const main = read('src/main.js');
    check('so far: main.js draws them from the latest round record and the progress, redraws the report when they change, and none for a report from Earlier searches', /whatIfSoFarSteps\(whatIf\.round, whatIf\.status\?\.progress, result\?\.searchSteps \?\? result\?\.steps\)/.test(main) && /running === true && !whatIf\.resultLoaded/.test(main) && /whatIfSoFarKey\(whatIfSoFarOf\(whatIf\.result, true\)\) !== whatIf\.soFarKey\) whatIfShowResult\(whatIf\.result, true\)/.test(main) && /whatIfRenderResult\(result, whatIfT, Date\.now\(\), whatIfNames\(\), running, soFar, whatIfHasRows\(\)\)/.test(main));
}
// The check's four endings in the result (result.notConfirmed[].ending and .range, core.mjs checkOf): a "Why" chip with the range on every left-out
// change; one the check could not tell is listed apart ("Too small to tell"), never with the loss and too-small ones; the strings in en, pt and zh.
{
    const plain = (s) => s.replace(/<[^>]+>/g, '');
    const base = { goal: 'profit', z: 2, players: ['Alpha'], partySize: 1, steps: [], pickCheck: { seedsPerBlock: 16, maxSeeds: 64, minGainPct: 0.12 } };
    const nc = (desc, ending, range, extra = {}) => ({ id: desc, player: 'Alpha', desc, step: 2, ops: [], cost: 0, fresh: { seeds: ending === 'unsure' ? 64 : 16, gainPerUser: 3, sePerUser: 2, buyerNet: 8, buyerNetSe: 5, accepted: false }, ending, range, ...extra });
    const r = { ...base, notConfirmed: [nc('Ring loss', 'loss', { low: -30, high: -2, floor: 40 }), nc('Ring small', 'small', { low: -10, high: 30, floor: 40 }), nc('Ring unsure', 'unsure', { low: -10, high: 60, floor: 40 }), nc('Ring race', 'small', { low: -5, high: 20, floor: 40 }, { inRace: true })] };
    const h = panel.renderResult(r, t);
    const rowOf = (id, name) => (listRows(h, id) || []).find((x) => x[1] === name);
    check('endings: each left-out change says why with its range ("a loss: -30 to -2"; "too small to matter: under 40 a day for sure (-10 to 30)")', plain(String(rowOf('whatIfNotConfirmed', 'Ring loss')?.[3])).includes('a loss: -30 to -2') && plain(String(rowOf('whatIfNotConfirmed', 'Ring small')?.[3])).includes('too small to matter: under 40 a day for sure (-10 to 30)') && plain(String(rowOf('whatIfLeftOut', 'Ring race')?.[3])).includes('too small to matter: under 40 a day for sure'), JSON.stringify(listRows(h, 'whatIfNotConfirmed')));
    check('endings: too small to tell is its own closed list, apart from the not-confirmed and left-out ones, with its heading and note, never called failed', /<table[^>]*id="whatIfUnsure" hidden>/.test(h) && h.includes(locales.en.result.unsure) && plain(String(rowOf('whatIfUnsure', 'Ring unsure')?.[3])).includes('too small to tell: -10 to 60') && !(listRows(h, 'whatIfNotConfirmed') || []).some((x) => x[1] === 'Ring unsure') && !(listRows(h, 'whatIfLeftOut') || []).some((x) => x[1] === 'Ring unsure') && !/fail/i.test(plain(foldOf(h, 'whatIfUnsure') || '')), foldOf(h, 'whatIfUnsure'));
    check('endings: each chip has its tooltip (the range\'s errors, the share in %, the seeds of a check that could not tell)', listTb(h, 'whatIfNotConfirmed').includes('title="The whole range is below 0: the figure plus and minus 2 errors."') && listTb(h, 'whatIfNotConfirmed').includes('title="The whole range is under the smallest gain worth showing (0.12 % of the buyer\u0027s own profit per day).') && listTb(h, 'whatIfUnsure').includes('After 64 runs per side'), listTb(h, 'whatIfNotConfirmed'));
    check('endings: an EXP result says "under X for sure" with no "a day"; a slow pick "pays back past the limit"; an older entry (no ending) a dash', plain(String((listRows(panel.renderResult({ ...base, goal: 'exp', notConfirmed: [nc('Ring x', 'small', { low: -1, high: 3, floor: 4 })] }, t), 'whatIfNotConfirmed') || [])[0]?.[3])).includes('too small to matter: under 4 for sure (-1 to 3)') && plain(String((listRows(panel.renderResult({ ...base, notConfirmed: [nc('Ring y', 'slow', null)] }, t), 'whatIfNotConfirmed') || [])[0]?.[3])).includes('pays back past the limit') && (listRows(panel.renderResult({ ...base, notConfirmed: [{ ...nc('Ring z', undefined, undefined) }] }, t), 'whatIfNotConfirmed') || [])[0]?.[3] === '—');
    const tL = (l) => (key, params = {}) => { const v = lookup(locales[l], key); return typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k])) : '#' + key; };
    check('endings: pt and zh draw every ending, its tooltip and the lists with no missing key', ['pt', 'zh'].every((l) => { const x = panel.renderResult(r, tL(l)); return !x.includes('#result.') && x.includes(lookup(locales[l], 'result.unsure')) && ['loss', 'small', 'smallExp', 'unsure', 'slow', 'lossTip', 'smallTip', 'unsureTip', 'slowTip'].every((k) => typeof lookup(locales[l], 'result.ending.' + k) === 'string'); }));
    check('endings: the strings in three languages keep their placeholders', ['loss', 'small', 'smallExp', 'unsure', 'lossTip', 'smallTip', 'unsureTip'].every((k) => { const ph = (l) => (lookup(locales[l], 'result.ending.' + k).match(/\{\{\w+\}\}/g) || []).sort().join(); return ph('en') === ph('pt') && ph('en') === ph('zh'); }) && ['progress.unsureGoesOn', 'progress.unsureEnded', 'progress.leftOutPlain', 'rounds.outLoss', 'rounds.outSmall', 'rounds.outUnsure', 'rounds.outTip', 'minGainPct', 'minGainPctTip', 'badMinGain', 'result.unsure', 'result.unsureNote', 'result.endingCol'].every((k) => ['en', 'pt', 'zh'].every((l) => typeof lookup(locales[l], k) === 'string' && lookup(locales[l], k).length > 0)));
    // The rounds table: the race's left-out leaders by ending (round.candidates.leftOut), each only when above 0.
    const rec = { round: 5, stage: 'screen', simHours: 10, coverage: 0.99, candidates: { total: 9, contending: 4, paused: 1, refuted: 3, locked: 0, leftOut: { loss: 2, small: 0, unsure: 1 } }, pools: [] };
    const rh = panel.renderRounds(rec, t);
    check('endings: the rounds table counts the leaders the check left out by ending (2 a loss, 1 too small to tell, no zero count)', rh.includes('data-rounds="out-loss"') && rh.includes('data-rounds="out-unsure"') && !rh.includes('data-rounds="out-small"') && plain(rh).includes(locales.en.rounds.outLoss) && plain(rh).includes(locales.en.rounds.outUnsure), rh.slice(0, 600));
    check('endings: a round record from before the endings draws no count', !panel.renderRounds({ ...rec, candidates: { ...rec.candidates, leftOut: undefined } }, t).includes('data-rounds="out-'));
    // The setting: one field, its unit and default in src/whatif/minGain.mjs; the request carries it only when it is not the default.
    const mg = await imp('src/whatif/minGain.mjs'), sure = await imp('tools/whatif/sure.mjs');
    check('setting: the default is a share in % (0.1), the one the search uses (sure.mjs re-exports it)', mg.MIN_GAIN_PCT === 0.1 && sure.MIN_GAIN_PCT === mg.MIN_GAIN_PCT);
    check('setting: the field reads a share (empty = the default, a decimal comma, 0), and refuses a negative or a word', mg.parseMinGain('') === 0.1 && mg.parseMinGain(' 0,5 ') === 0.5 && mg.parseMinGain('0') === 0 && mg.parseMinGain('-1') === null && mg.parseMinGain('abc') === null);
    const sb = (minGainPct) => panel.searchBody({ slots, goal: 'profit', budgets: {}, levers: ['equip'], zone: '/actions/combat/x', tier: '4', minGainPct });
    check('setting: the request carries minGainPct, the default too (an older runner has another default)', sb(0.5).minGainPct === 0.5 && sb(0).minGainPct === 0 && sb(mg.MIN_GAIN_PCT).minGainPct === 0.1);
    const html = read('index.html'), main = read('src/main.js'), server = read('tools/whatif/runner/server.mjs') + read('src/whatif/request.mjs'); // the runner reads the request with request.mjs (its PASS list)
    check('setting: the window has the field with its label and help mark, main.js fills the default from minGain.mjs and refuses a bad value, the runner passes --min-gain-pct', /<input id="inputWhatIfMinGain" type="text" inputmode="decimal" value=""/.test(html) && html.includes('data-i18n="common:whatIf.minGainPct"') && html.includes('data-whatif-tip="minGainPctTip"') && /g\.value = String\(WHATIF_MIN_GAIN_PCT\)/.test(main) && /parseMinGain\(document\.getElementById\('inputWhatIfMinGain'\)\.value\)/.test(main) && main.includes("whatIfSaid('badMinGain')") && /'max-payback', 'min-gain-pct',/.test(server));
}
// Window fixes of the twelfth release: a set's price chip in the page's language, no lone "so far" line, live stage buttons that look live.
{
    const tOf2 = (l) => (key, params = {}) => { const v = lookup(locales[l], key); return typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k])) : '#' + key; };
    const set = { costPath: 'buy, sell old + buy, sell old + market', note: '' };
    check('set price path: each member path in the shown language, joined by +', panel.pricePath(set, t) === 'buy, sell old + buy, sell old + buy' && ['pt', 'zh'].every((l) => { const x = panel.pricePath(set, tOf2(l)), one = panel.pricePath({ costPath: 'buy, sell old' }, tOf2(l)); return x === `${one} + ${one} + ${panel.pricePath({ costPath: 'market' }, tOf2(l))}`; }), panel.pricePath(set, tOf2('zh')));
    const lone = panel.renderResult({ goal: 'profit', best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], soFar: true, unclear: true, readingSeeds: 2 } }, drinks: {} }, rounds: { readingMin: 8 } }, t, undefined, null, true);
    check('running with nothing for the top line but its mark: no lone "so far" line', !lone.includes('whatif-context') && lone.includes(locales.en.result.soFar), lone.slice(0, 400));
    check('the heading "so far" carries the running sentence as its tooltip', lone.includes(`title="${locales.en.result.running}"`));
    const stoppedLone = panel.renderResult({ goal: 'profit', best: { foods: { Alpha: { items: [{ item: '/items/donut', trigger: null }], soFar: true, unclear: true, readingSeeds: 2 } }, drinks: {} }, rounds: { readingMin: 8 } }, t, undefined, null, 'stopped');
    {   // The setup warning's food, drink and ability slots in the game's own words (the real bundles of js/i18n.js).
        const cx = { document: { addEventListener() {} } };
        vm.runInNewContext(read('js/i18n.js') + '\n;globalThis.__b = { en: Wa.en.translation, pt: Pa, zh: Wa.zh.translation };', cx);
        const ok = ['en', 'pt', 'zh'].every((l) => { const b = cx.__b[l], n = panel.namesFrom(b, cx.__b.en, { ability: b.abilitySlot?.ability });
            return panel.diffLabel('food 1', n, t) === b.itemCategoryNames['/item_categories/food'] + ' 1' && panel.diffLabel('drink 2', n, t) === b.itemCategoryNames['/item_categories/drink'] + ' 2' && panel.diffLabel('ability 3', n, t) === b.abilitySlot.ability + ' 3'; });
        check('setup warning: food, drink and ability slots in the game words of en, pt and zh', ok && panel.diffLabel('food 1', panel.namesFrom(cx.__b.zh, cx.__b.en, { ability: cx.__b.zh.abilitySlot.ability }), t) !== 'food 1');
    }
    check('a stopped report keeps its stopped mark line', /whatif-context[^]*whatif-st-halted/.test(stoppedLone));
    const btns = panel.renderParts({ state: 'running', progress: { parts: [{ kind: 'screen', state: 'running', round: 2, phase: 'search', contending: 9, paused: 1, dropped: 0, runs: 12, simHours: 80, acceptable: 1 }] } }, t);
    check('stage buttons: live ones drawn as live (btn-outline-light, not the grey of a disabled look), disabled ones dim in the CSS', (btns.match(/btn-outline-light[^"]*whatif-stage-done/g) || []).length === 2 && !/btn-outline-secondary[^"]*whatif-stage-done/.test(btns) && /\.whatif-stage-done:disabled\s*\{\s*opacity:\s*\.35/.test(read('index.html')));
    check('language switch: the window redraws its badge, button, progress table and rounds on languageChanged', /const draw = \(\) => \{[^]*?whatIfDrawSearchButton\(\);[^]*?whatIfDrawProgress\(\);[^]*?whatIfDrawRounds\([^]*?i18next\.on\('languageChanged', draw\);/.test(read('src/main.js')));
}
// ---- Every change, its last figure and why it went out (result.changes) ----
{
    const ent = (id, player, kind, v, state, why = null, extra = {}) => ({ id, desc: id, player, kind, cost: 100, seeds: 16, party: { v, pm: 1 }, buyer: { v, pm: 1 }, payback: { v: 100 / v, lo: 100 / (v + 1), hi: null }, state, why, ...extra });
    const r = { goal: 'profit', players: ['P1', 'P2'], steps: [], singles: [], overBudget: [], overPayback: [], notConfirmed: [], apart: [{ id: 'ap', desc: 'ap', note: 'Item X' }],
        changes: [ent('h1', 'P2', 'house', 5, 'out', { out: 'bar', bar: 20, pct: 0.12, round: 4, stage: 'screen' }), ent('h2', 'P2', 'house', 9, 'out', { out: 'beaten', by: ['h3'], round: 2, stage: 'screen' }), ent('h3', 'P2', 'house', 30, 'leader'),
            ent('s1', 'P1', 'shrine', 3, 'out', { out: 'payback', payLimit: 365, round: 3, stage: 'greedy step 1' }), ent('e1', 'P1', 'equip', 4, 'out', { out: 'tied', by: ['e2'], round: 5, stage: 'screen' }), ent('e2', 'P1', 'equip', 6, 'contending'), ent('e3', 'P1', 'equip', 2, 'near', { out: 'near', bar: 20, pct: 0.12, runs: 8, round: 7, stage: 'screen' })] };
    const h = panel.renderResult(r, t);
    const list = /<table[^>]*id="whatIfChanges"[^>]*>([^]*?)<\/table>/.exec(h)?.[1] ?? '';
    const groups = [...list.matchAll(/<tr class="whatif-group"><th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    check('every change: grouped by player in the party order, then kind (houses, shrines, equipment...)', JSON.stringify(groups) === JSON.stringify(['P1 · Shrines', 'P1 · Equipment', 'P2 · Houses', 'Other']), JSON.stringify(groups));
    const ids = [...list.matchAll(/<tr data-change-state[^>]*>[^]*?<\/tr>/g)].map((m) => m[0]);
    const order = ids.map((x) => (/(h1|h2|h3|s1|e1|e2|e3|ap)/.exec(x) || [])[1]);
    check('every change: sorted by figure within a group, the apart one in its own group', JSON.stringify(order) === JSON.stringify(['s1', 'e2', 'e1', 'e3', 'h3', 'h2', 'h1', 'ap']), JSON.stringify(order));
    check('every change: each out reason in plain words with what it was measured against, the round and the stage', /best case under 0\.12 % of the buyer(?:'|&#39;|&apos;)s own profit per day \(.*20.*\), your Smallest gain worth showing/.test(list) && /cannot pay back within 365 days/.test(list) && /beaten by h3/.test(list) && /tied with e2/.test(list) && /round .*4.*, Change 1|round .*4.*, /.test(list) && /unknown cost: Item X/.test(list) && /leading/.test(list) && /in the running/.test(list), list.slice(0, 600));
    check('every change: one stopped at the run limit says so, with the limit and its runs, and is not "out"', /<tr data-change-state="near"[^]*?about at your Smallest gain worth showing \(.*20.*\): still too near to tell after .*8.* runs/.test(list), list.slice(-900));
    const noBetter = panel.renderResult({ ...r, changes: r.changes.map((c) => (c.why?.out === 'tied' ? { ...c, why: { ...c.why, noBetter: true } } : c)) }, t);
    check('every change: a nearby value that only cannot be better says so, never that it is tied or as good', /cannot be noticeably better than e2 ·/.test(noBetter) && !/tied with e2|as good/.test(/<table[^>]*id="whatIfChanges"[^>]*>([^]*?)<\/table>/.exec(noBetter)[1]));
    check('every change: on the EXP goal the bar is a share of the party EXP per hour', /best case under 0\.12 % of the party(?:'|&#39;|&apos;)s EXP per hour \(.*20.*\), your Smallest gain worth showing/.test(panel.renderResult({ ...r, goal: 'exp' }, t)));
    const older = panel.renderResult({ ...r, changes: r.changes.map((c) => (c.why?.out === 'bar' ? { ...c, why: { ...c.why, pct: undefined } } : c)) }, t);
    check('every change: a result from before the field was the limit (no share saved) says the 1 % it was measured against, and does not name the field', /best case under 1 % of the buyer(?:'|&#39;|&apos;)s own profit per day \([^)]*20[^)]*\) ·/.test(older) && !older.includes(', your Smallest gain'));
    check('every change: the figure is value ± margin', /data-change-state="leader"[^]*?±/.test(list));
    // Every row under its player and kind: a never-raced change keeps its own player and kind; only an entry with truly no player is ownerless,
    // and "Other" only for a kind outside CHANGE_KINDS. The unknown-cost reason does not repeat itself.
    const r2 = { ...r, apart: [{ id: 'ap', player: 'P1', kind: 'equip', desc: 'ap', note: 'no seller' }, { id: 'aq', player: 'P2', kind: 'book', desc: 'aq', note: '' }, { id: 'ar', desc: 'ar', note: 'unknown cost' }],
        overBudget: [{ id: 'ob', player: 'P2', kind: 'house', desc: 'ob', cost: 9e9 }], otherStyle: [{ id: 'os', player: 'P1', kind: 'owned', slot: 'ring', desc: 'os' }] };
    const list2 = /<table[^>]*id="whatIfChanges"[^>]*>([^]*?)<\/table>/.exec(panel.renderResult(r2, t))?.[1] ?? '';
    const groupOf = (id) => { let g = null; for (const m of list2.matchAll(/<tr class="whatif-group"><th[^>]*>([^<]*)<\/th>|<tr data-change-state[^>]*><td>([^<]*)<\/td>/g)) { if (m[1] !== undefined) g = m[1]; else if (m[2] === id) return g; } return null; };
    check('every change: each never-raced change sits under its player and kind', groupOf('ap') === 'P1 · Equipment' && groupOf('aq') === 'P2 · Abilities' && groupOf('ob') === 'P2 · Houses' && groupOf('os') === 'P1 · ' + locales.en.result.ch.kind.owned && groupOf('ar') === 'Other', JSON.stringify(['ap', 'aq', 'ob', 'os', 'ar'].map(groupOf)));
    const why = (id) => (/<td class="text-start whatif-why">([^]*?)<\/td>/.exec(list2.slice(list2.indexOf(`<td>${id}</td>`)))?.[1] ?? '').replace(/<[^>]+>/g, '');
    check('every change: the unknown-cost reason reads "unknown cost: <note>", or just "unknown cost" when the note is empty or says the same', why('ap') === 'unknown cost: no seller' && why('aq') === 'unknown cost' && why('ar') === 'unknown cost', JSON.stringify(['ap', 'aq', 'ar'].map(why)));
    const old = panel.renderResult({ ...r, changes: undefined }, t);
    const none = panel.renderResult({ ...r, changes: [], apart: [], overBudget: [], overPayback: [], notBestInSlot: [], dominated: [], otherStyle: [] }, t);
    check('a search that raced and listed no change (charms or books alone): no note of an old result, and no list', !/data-changes-old/.test(none) && !/id="whatIfChanges"/.test(none));
    check('an old result (no saved entries) opens with the note, and no list', /data-changes-old/.test(old) && !/id="whatIfChanges"/.test(old));
    for (const l of ['pt', 'zh']) check(`every change: the strings exist in ${l}`, ['list', 'listNote', 'old', 'figure', 'stateCol', 'current', 'at', 'why.bar', 'why.payback', 'why.beaten', 'why.tied', 'why.apart', 'why.apartBare', ...panel.CHANGE_KINDS.map((k) => 'kind.' + k), 'state.out', 'state.leader', 'state.contending', 'state.paused', 'state.refuted'].every((k) => typeof lookup(locales[l], 'result.ch.' + k) === 'string'));
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
