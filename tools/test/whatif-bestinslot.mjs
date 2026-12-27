// Test: an enhancement step on a worn item that is not best in slot is never offered (tools/whatif/bestinslot.mjs). (1) The pure function on the game's
// own items. (2) The candidates the search builds (core.mjs main on the synthetic pool, every budget 1 so each priced change is listed over budget and
// nothing is simulated beyond the base). Generic players and prices.
// Usage: node tools/test/run-tests.mjs whatif-bestinslot.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
await imp('tools/whatif/engine.mjs'); // registers the loader hooks
const { runSynthetic, loadScenario } = await imp('tools/whatif/synthetic.mjs');
const { default: items } = await imp('src/combatsimulator/data/itemDetailMap.json');
const { bestInSlot, enhanceBar, RULE_FREE_SLOTS } = await imp('tools/whatif/bestinslot.mjs').catch(() => ({ bestInSlot: () => ({}), enhanceBar: () => undefined, RULE_FREE_SLOTS: new Set() }));
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

// ---- (1) The pure function ----
const I = (n) => items['/items/' + n];
const best = (n) => bestInSlot(I(n), items).best;
for (const [n, why] of [['gemini_gloves_refined', 'Magic 110; Dodocamel Gauntlets (Defense) do not compare'], ['blazing_trident_refined', 'Magic 110, tied'], ['blooming_trident_refined', 'Magic 110, tied'], ['rippling_trident_refined', 'Magic 110, tied'],
    ['royal_fire_robe_top_refined', 'tied'], ['royal_nature_robe_top_refined', 'tied'], ['royal_water_robe_top_refined', 'tied'],
    ['magnetic_gloves', 'Combat Drop Rate'], ['dodocamel_gauntlets_refined', 'Defense 110'], ['gluttonous_pouch', 'Total Level 1250, tied'], ['guzzling_pouch', 'Total Level 1250, tied']])
    check(`best in slot: ${n} (${why})`, best(n) === true);
for (const n of ['chrono_gloves', 'gemini_gloves', 'holy_gauntlets', 'blazing_trident', 'infernal_battlestaff', 'dodocamel_gauntlets', 'giant_pouch', 'radiant_gloves', 'royal_fire_robe_top'])
    check(`not best in slot: ${n}`, best(n) === false);
// One weapon slot: main hand and two hand compare as one slot (off hand stays its own).
for (const n of ['gobo_boomstick', 'gobo_stabber', 'werewolf_slasher'])
    check(`not best in slot, one weapon slot: ${n}`, best(n) === false);
// Items that need two or three skills: not best when each of their skills is needed by some item of the slot with a higher required level.
for (const n of ['gobo_defender', 'vampire_fang_dirk']) check(`best in slot, each skill: ${n}`, best(n) === true);
for (const n of ['gobo_slasher', 'snake_fang_dirk', 'griffin_tunic', 'griffin_chaps']) check(`not best in slot, each skill: ${n}`, best(n) === false);
{
    const mk = (hrid, level, skills) => ({ hrid, name: hrid, equipmentDetail: { type: '/equipment_types/body', levelRequirements: skills.map((s) => ({ skillHrid: '/skills/' + s, level })), combatStats: {} } });
    const map = (...l) => Object.fromEntries(l.map((x) => [x.hrid, x]));
    const two = mk('two', 80, ['defense', 'ranged']);
    check('each skill: one skill covered by a higher item is not enough', bestInSlot(two, map(two, mk('d', 90, ['defense']))).best === true);
    check('each skill: both skills covered by higher items, apart', bestInSlot(two, map(two, mk('d', 90, ['defense']), mk('r', 85, ['ranged']))).best === false);
    const dr = (hrid, level, v) => ({ ...mk(hrid, level, ['ranged']), equipmentDetail: { ...mk(hrid, level, ['ranged']).equipmentDetail, combatStats: { combatDropRate: v } } });
    const worn = dr('w', 80, 0.01);
    check('drop stat: compared with the top-level items only (a middle item with more does not count)', bestInSlot(worn, map(worn, dr('mid', 90, 0.05), dr('top', 100, 0))).best === true);
    const one = mk('one', 80, ['ranged']);
    check('each skill: a single-skill item is passed by a higher item that needs that skill and another', bestInSlot(one, map(one, two, mk('h', 90, ['ranged', 'defense']))).best === false);
}
check('one weapon slot: an off-hand item does not compare with weapons', Object.values(items).filter((x) => x.equipmentDetail?.type === '/equipment_types/off_hand').every((x) => bestInSlot(x, items).by === undefined || items[bestInSlot(x, items).by].equipmentDetail.type === '/equipment_types/off_hand'));
{
    const mk = (hrid, level, combatStats = {}, skill = 'magic', type = 'hands') => ({ hrid, name: hrid, itemLevel: 999 - level, equipmentDetail: { type: '/equipment_types/' + type, levelRequirements: [{ skillHrid: '/skills/' + skill, level }], combatStats } });
    const map = (...l) => Object.fromEntries(l.map((x) => [x.hrid, x]));
    const top = mk('top', 100), lo = mk('lo', 90), drop = (k) => mk('d', 90, { [k]: 0.01 });
    check('the required level decides, not itemLevel', bestInSlot(lo, map(top, lo)).best === false && bestInSlot(top, map(top, lo)).best === true);
    check('each of the three drop stats above the top item\'s makes it best', ['combatDropRate', 'combatDropQuantity', 'combatRareFind'].every((k) => bestInSlot(drop(k), map(top, drop(k))).best));
    check('any other stat does not', !bestInSlot(drop('magicDamage'), map(top, drop('magicDamage'))).best);
    const same = mk('top', 100, { combatDropRate: 0.01 });
    check('an equal drop stat does not', !bestInSlot(drop('combatDropRate'), map(same, drop('combatDropRate'))).best);
    check('another slot or another skill does not compare', bestInSlot(lo, map(lo, mk('a', 100, {}, 'ranged'), mk('b', 100, {}, 'magic', 'head'))).best);
    check('the reason names the better item', /Trident/.test(enhanceBar(I('infernal_battlestaff'), items) || '') && enhanceBar(I('gemini_gloves_refined'), items) === null && /Gemini/.test(enhanceBar(I('chrono_gloves'), items) || ''));
    check('the left-out slots are the six', [...RULE_FREE_SLOTS].sort().join() === 'back,charm,earrings,neck,ring,trinket');
}

// ---- (2) The candidates ----
const base = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const market = {};
const price = (n, from = 5) => { market['/items/' + n] = Object.fromEntries(Array.from({ length: 4 }, (_, d) => [String(from + d), { a: 100_000_000 * (d + 1), b: 1000 }])); };
async function offered(gear, extra = {}) {
    for (const k of Object.keys(market)) delete market[k];
    for (const n of Object.values(gear)) price(n);
    for (const n of extra.sells || []) price(n);
    if (extra.noAsk) market['/items/' + extra.noAsk[0]][String(extra.noAsk[1])].a = -1; // no seller at that level: an unknown cost
    const s = structuredClone(base);
    s.players = [s.players[0]];
    s.players[0].player = { ...s.players[0].player, attackLevel: 1, meleeLevel: 1, defenseLevel: 130, magicLevel: 130,
        equipment: Object.entries(gear).map(([slot, n]) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + n, enhancementLevel: 5 })) };
    s.market.marketData = market;
    s.budgets = { Alice: 1 };
    s.effects = [];
    delete s.enhanceAny; // the rule itself
    s.request = { ...s.request, levers: ['equip'], slots: Object.keys(gear).join(','), swaps: !!extra.swaps };
    if (extra.allLevels) delete s.request['max-up'];
    const { result } = await runSynthetic(s, { charms: true });
    return { out: [...result.overBudget, ...result.apart], not: result.notBestInSlot ?? [], result };
}
const steps = (o, slot) => o.out.filter((c) => c.id.startsWith(`Alice:${slot}=`) && /-> \+\d+$/.test(c.desc)).length; // the enhancement steps on the worn item (a swap's text names the new item after the arrow)
{
    const worn = { main_hand: 'infernal_battlestaff', hands: 'gemini_gloves_refined', pouch: 'giant_pouch' };
    for (const allLevels of [false, true]) {
        const o = await offered(worn, { allLevels });
        const how = allLevels ? 'every level sold' : 'max-up 3';
        check(`filter (${how}): a worn item that is not best gets no enhance step, whatever the price`, steps(o, 'main_hand') === 0 && steps(o, 'pouch') === 0);
        check(`filter (${how}): a worn best in slot keeps its enhance steps`, steps(o, 'hands') === 3, JSON.stringify(o.out.map((c) => c.id)));
        const r = o.not.filter((x) => x.slot === 'main_hand');
        // See details groups each change under its player and kind (panel.mjs changeRows): every list of changes the search never raced carries both.
        const lists = ['apart', 'overBudget', 'notBestInSlot', 'dominated', 'otherStyle', 'overPayback'].flatMap((k) => (o.result[k] || []).map((e) => ({ k, e })));
        check(`left-out lists (${how}): every entry carries its player and kind`, o.result.notBestInSlot.length > 0 && lists.every(({ e }) => e.player === 'Alice' && typeof e.kind === 'string' && e.kind !== ''), JSON.stringify(lists.filter(({ e }) => !(e.player && e.kind)).slice(0, 3)));
        check(`filter (${how}): each removed step is in notBestInSlot once, with a one-line reason`, r.length === 3 && o.not.length === 6 && r[0].from.level === 5 && r[0].to.item === '/items/infernal_battlestaff' && r.map((x) => x.to.level).join() === '6,7,8' && r.every((x) => /^not best in slot: .* requires a higher level$/.test(x.reason)), JSON.stringify(o.not[0]));
    }
    const b = await offered({ main_hand: 'blazing_trident', body: 'royal_fire_robe_top', hands: 'magnetic_gloves' });
    check('filter: a base item whose refined version is best is not enhanced; Magnetic Gloves are', steps(b, 'main_hand') === 0 && steps(b, 'body') === 0 && steps(b, 'hands') === 3);
    const free = { main_hand: 'blazing_trident_refined', neck: 'necklace_of_wisdom', ring: 'ring_of_rare_find', earrings: 'earrings_of_rare_find', charm: 'basic_magic_charm', trinket: 'basic_task_badge', back: 'enchanted_cloak' };
    const f = await offered(free);
    for (const slot of Object.keys(free)) check(`filter: a worn ${slot} keeps its enhance steps`, steps(f, slot) === 3 && !f.not.some((x) => x.slot === slot), String(steps(f, slot)));
    const sw = await offered({ main_hand: 'infernal_battlestaff' }, { swaps: true, sells: ['blazing_trident', 'blazing_trident_refined'], allLevels: true });
    const na = await offered({ main_hand: 'infernal_battlestaff', hands: 'gemini_gloves_refined', pouch: 'giant_pouch' }, { noAsk: ['gemini_gloves_refined', 7] });
    check('left-out lists: an unknown-cost change (no seller) carries its player and kind', na.result.apart.length > 0 && na.result.apart.every((e) => e.player === 'Alice' && typeof e.kind === 'string' && e.kind !== ''), JSON.stringify([na.result.apart.slice(0, 2), na.out.map((c) => c.id)]));
    const swap = sw.out.filter((c) => /=blazing_trident/.test(c.id)).map((c) => c.id);
    check('filter: a swap to another item is offered at every level sold, as before (base and refined)', swap.length === 8, JSON.stringify(swap));
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
