// Test: one row per equipment slot, house room and guild shrine in the what-if result (tools/whatif/oneperslot.mjs), a cheaper item that gains, and the one more check at the limit
// (tools/whatif/nearpick.mjs). (1) The pure functions. (2) Whole searches (core.mjs main) on the synthetic pool with known gains. Generic players and prices.
// Usage: node tools/test/run-tests.mjs whatif-one-row-per-slot.mjs [--pure]        --pure: part (1) alone, a second. Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { rowsOf, rowOps, resultRows, addUp } = await imp('tools/whatif/oneperslot.mjs');
const { nearPickOf, reachesLimit } = await imp('tools/whatif/nearpick.mjs');
const { highestFree } = await imp('tools/whatif/prices.mjs');
const { applyOps } = await imp('src/whatif/applyOps.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// ---- (1) The pure functions ----
{
    const eq = (slot, item, level) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + item, enhancementLevel: level });
    const party = ['A', 'B'].map((name) => ({ name, houseRooms: {}, player: { equipment: [eq('feet', 'plain', 0), eq('main_hand', 'stick', 0), eq('off_hand', 'book', 1), eq('legs', 'trousers', 2)] } }));
    const gear = (o) => o.map((s) => s.player.equipment.map((e) => `${e.itemLocationHrid.split('/').pop()} ${e.itemHrid.split('/').pop()} ${e.enhancementLevel}`).sort());
    const equip = (player, slot, item, level) => [{ op: 'equip', player, slot, item: '/items/' + item, level }], up = (player, slot, delta) => [{ op: 'enhance', player, slot, delta }];
    const R = (g) => ({ gain: g, se: 3, buyerNet: g, buyerNetSe: 4 });
    const m = (player, ops, cost, gain, kind = 'equip', desc = 'raw') => ({ id: desc, desc, player, kind, ops, cost, spend: Math.max(cost, 0), costPath: 'buy, sell old', note: '', reading: R(gain) });
    const log = [], add = (members, purchases) => log.push({ ops: members.flatMap((x) => x.ops), purchases, members });
    const buy = (cost) => ({ cost, path: 'buy, sell old', note: '' });
    const view = (stale = (i, rows) => rows[i].merged) => { const rows = rowsOf(log, party, applyOps), steps = log.map((e, i) => ({ id: 'step' + i, desc: e.members[0].desc, cost: e.members[0].cost })); return { rows, out: resultRows(rows, steps, { n: 2, zero: { A: 0, B: 0 }, paybackDays: (c, g) => (c > 0 && g > 0 ? c / g : null), readingOf: () => null, stale: (i) => stale(i, rows) }) }; };
    const state = () => gear(applyOps(party, log.flatMap((e) => e.ops))), merged = (rows) => gear(applyOps(party, rows.flatMap(rowOps)));
    const agree = (rows) => JSON.stringify(state()) === JSON.stringify(merged(rows));

    add([m('A', equip('A', 'feet', 'mage', 0), 210, 60)], { 'A:feet': buy(210) });
    add([m('A', equip('A', 'main_hand', 'staff', 3), 940, 110)], { 'A:feet': buy(210), 'A:main_hand': buy(940) });
    check('no slot twice: every step is its own row', view().rows.length === 2 && view().rows.every((r) => !r.merged));
    add([m('A', up('A', 'feet', 3), 30, 45)], { 'A:feet': buy(240), 'A:main_hand': buy(940) });
    let v = view();
    check('a level over a level bought: one row, in the first one\'s place, from the owned item to the last', v.rows.length === 2 && v.out[0].desc === 'A feet plain +0 -> mage +3' && v.out[0].mergedFrom.join() === '1,3', JSON.stringify(v.out));
    check('priced once, its ops one swap, the setup the same', v.out[0].cost === 240 && v.out[0].ops.length === 1 && v.out[0].ops[0].level === 3 && agree(v.rows));
    check('until it is measured, the gains of its steps added up', v.out[0].pending && v.out[0].gainPerUser === 105 / 2 && v.out[0].buyerNet === 105 && near(v.out[0].buyerNetSe, Math.sqrt(32)) && near(v.out[0].payback, 240 / 105));
    check('a merged row keeps the buyer\'s split: the loot per player and what the change does to their own supplies', v.out[0].sharedGainPerUser === 105 / 2 && v.out[0].ownSuppliesPerDay === 105 / 2 - 105 && v.out[0].paybackOwn === v.out[0].payback, JSON.stringify(v.out[0]));
    check('the running cost is the rows\'', v.out[0].runningCost === 240 && v.out[1].runningCost === 1180 && v.out[1].runningSpend.A === 1180);
    add([m('B', equip('B', 'feet', 'mage', 3), 240, 45)], { ...log.at(-1).purchases, 'B:feet': buy(240) });
    check('the same slot of another player is another row', view().rows.length === 3);
    // A set accepted together: one member on a slot already changed joins that row, the other stays a row of its own.
    add([m('A', equip('A', 'feet', 'gold', 1), -40, 9), m('A', up('A', 'legs', 1), 70, 12, 'equip', 'legs up')], { ...log.at(-1).purchases, 'A:feet': buy(200), 'A:legs': buy(70) });
    v = view((i, rows) => rows[i].merged || i === 3);
    check('three times on one slot, the last inside a set: the slot is one row, the set\'s other member its own', v.rows.length === 4 && v.out[0].desc === 'A feet plain +0 -> gold +1' && v.out[0].cost === 200 && v.out[0].mergedFrom.join() === '1,3,5' && v.out[3].desc === 'legs up' && v.out[3].cost === 70 && agree(v.rows), JSON.stringify(v.out.map((x) => x.desc)));
    // An owned two-hand weapon over a bought main hand: both hands' rows are one, nothing is bought.
    add([m('A', [{ op: 'unequip', player: 'A', slot: 'main_hand' }, { op: 'unequip', player: 'A', slot: 'off_hand' }, ...equip('A', 'two_hand', 'great', 2)], -940, 50, 'owned')], { 'A:feet': buy(200), 'A:legs': buy(70), 'B:feet': buy(240) });
    v = view();
    check('an owned two-hand weapon over a bought main hand: one free row in its place', v.rows.length === 4 && v.out[1].desc === 'A two_hand empty -> owned great +2' && v.out[1].cost === 0 && v.out[1].payback === null && agree(v.rows), JSON.stringify(v.out[1]));
    // Back to the item owned: the row goes.
    add([m('A', equip('A', 'feet', 'plain', 0), -200, 5)], { 'A:legs': buy(70), 'B:feet': buy(240) });
    v = view();
    check('back to the item owned: nothing is left to buy, the row goes', v.rows.length === 3 && !v.out.some((x) => /A feet/.test(x.desc)) && agree(v.rows));
    check('other changes are never joined', rowsOf([1, 2].map(() => ({ ops: [{ op: 'level', player: 'A', skill: 'magic', delta: 1 }], purchases: {}, members: [m('A', [{ op: 'level', player: 'A', skill: 'magic', delta: 1 }], 5, 1, 'level')] })), party.map((s) => ({ ...s, player: { ...s.player, magicLevel: 1 } })), applyOps).length === 2);
    check('readings added up: the errors as the root of the squares', near(addUp([R(1), R(2)]).se, Math.sqrt(18)) && addUp([{ gain: 1, se: 1 }]).buyerNet === undefined);
}
{
    // House rooms and guild shrines: a later pick on one already raised joins its row. Player A owns dojo 4 and tempo 2.
    const DOJO = '/house_rooms/dojo', GYM = '/house_rooms/gym', buff = (s) => `/guild_buffs/${s}_combat`, FIVE = ['force', 'tempo', 'spirit', 'rarity', 'scholar'];
    const party = ['A', 'B'].map((name) => ({ name, houseRooms: { [DOJO]: 4 }, guildCombatBuffLevels: { tempo: 2 }, player: { equipment: [] } }));
    const R = (g) => ({ gain: g, se: 3, buyerNet: g, buyerNetSe: 4 }), split = (n) => ({ tokens: n, tokenCoin: 2 * n, tokenValue: 2, creditsCoin: 10 * n, creditsTokens: 3 * n });
    const pick = (player, kind, desc, ops, cost, gain, more = {}) => ({ id: desc, desc, player, kind, ops, cost, spend: cost, costPath: kind === 'house' ? 'house upgrade' : 'guild shrine', note: '', reading: R(gain), ...more });
    const room = (p, r, delta, cost, gain) => pick(p, 'house', `${r} +${delta}`, [{ op: 'house', player: p, room: r, delta }], cost, gain);
    const shrine = (p, slugs, delta, cost, gain) => pick(p, 'shrine', `${slugs} +${delta}`, slugs.map((s) => ({ op: 'shrine', player: p, buff: buff(s), delta })), cost, gain, { shrineSplit: split(cost / 10) });
    const view = (...sets) => {
        const log = sets.map((x) => [x].flat()).map((members) => ({ ops: members.flatMap((x) => x.ops), purchases: {}, members })), rows = rowsOf(log, party, applyOps), steps = log.map((e, i) => ({ id: 'step' + i, desc: e.members.map((x) => x.desc).join(' + '), cost: e.members.reduce((a, x) => a + x.cost, 0) }));
        const out = resultRows(rows, steps, { n: 2, zero: { A: 0, B: 0 }, paybackDays: (c, g) => (c > 0 && g > 0 ? c / g : null), readingOf: () => null, stale: (i) => rows[i].merged });
        const levels = (ops) => JSON.stringify(applyOps(party, ops).map((s) => [s.houseRooms, FIVE.map((x) => s.guildBuffs?.[buff(x)] ?? s.guildCombatBuffLevels[x] ?? 0)]));
        return { out, descs: out.map((x) => x.desc).join(' | '), same: levels(rows.flatMap(rowOps)) === levels(log.flatMap((e) => e.ops)), total: log.flatMap((e) => e.members).reduce((a, x) => a + x.cost, 0) };
    };
    let v = view(room('A', DOJO, 1, 100, 20), room('A', GYM, 1, 50, 9), room('A', DOJO, 1, 300, 30)), [a, b] = v.out;
    check('a room twice: one row in the first one\'s place, from the level owned to the last, its op one step', v.out.length === 2 && a.desc === 'A Dojo 4 -> 6' && a.id === 'A:house:dojo=6' && a.kind === 'house' && a.mergedFrom.join() === '1,3' && a.ops.length === 1 && a.ops[0].delta === 2 && b.desc === GYM + ' +1' && v.same, JSON.stringify(v.out));
    check('a room twice: every level paid once, the running cost ends at the total, the payback is the whole cost over the whole gain', a.cost === 400 && a.runningCost === 400 && b.runningCost === 450 && b.runningSpend.A === v.total && a.pending && near(a.payback, 400 / 50), JSON.stringify(v.out));
    check('the same room of two players is two rows', view(room('A', DOJO, 1, 100, 20), room('B', DOJO, 1, 100, 20)).out.length === 2);
    v = view(shrine('A', ['tempo'], 1, 200, 20), shrine('A', ['tempo'], 3, 900, 30)); [a] = v.out;
    check('a shrine twice: one row from the level owned to the last, its cost and its split added up', v.out.length === 1 && a.desc === 'A tempo 2 -> 6' && a.id === 'A:shrine:tempo=6' && a.cost === 1100 && JSON.stringify(a.shrineSplit) === JSON.stringify(split(110)) && v.same, JSON.stringify(v.out));
    v = view(shrine('A', FIVE, 1, 500, 20), room('A', DOJO, 1, 100, 5), shrine('A', ['force'], 2, 300, 30)); [a, b] = v.out;
    check('all five shrines and then one: one row in the first one\'s place, no level shown or paid twice', v.out.length === 2 && a.cost === 800 && a.ops.length === 5 && a.shrineSplit.tokens === 80 && !a.members && a.desc.split(', ').length === 5 && a.desc.includes('force 0 -> 3') && a.desc.includes('tempo 2 -> 3') && a.desc.includes('scholar 0 -> 1') && b.runningCost === v.total && v.same, v.descs);
    v = view(shrine('A', ['force'], 1, 100, 20), shrine('A', ['tempo'], 1, 200, 20), shrine('A', FIVE, 1, 500, 30)); [a] = v.out;
    check('two shrines and then all five: one row for them all', v.out.length === 1 && a.mergedFrom.join() === '1,2,3' && a.cost === 800 && a.desc.includes('force 0 -> 2') && a.desc.includes('tempo 2 -> 4') && v.same, v.descs);
    v = view([room('A', DOJO, 1, 100, 20), shrine('B', ['force'], 1, 200, 9)], room('A', DOJO, 2, 500, 30)); [a] = v.out;
    check('a later pick on a room of a set joins it there, the set\'s shrine stays as it was', v.out.length === 1 && a.members.map((x) => x.desc).join(' | ') === `A Dojo 4 -> 7 | force +1` && a.members[0].cost === 600 && a.cost === 800 && v.same, JSON.stringify(v.out));
}
{
    const c = (id, out, v, more = {}) => ({ id, out, est: { v }, ...more }), rank = (a, b) => b.est.v - a.est.v;
    check('at the limit: the best of the changes that stopped there', nearPickOf([c('a', 'near', 1), c('b', 'near', 3), c('d', 'bar', 9)], rank)?.id === 'b');
    check('at the limit: none while a change still stands, set aside or not', nearPickOf([c('a', 'near', 1), c('b', undefined, 3)], rank) === null && nearPickOf([c('a', 'near', 1), c('b', undefined, 0, { status: 'paused' })], rank) === null);
    check('at the limit: a refuted or time-only change does not count as standing, and none stopped there is none', nearPickOf([c('a', 'near', 1), c('b', undefined, 3, { refuted: true }), c('e', undefined, 3, { timeOnly: true })], rank)?.id === 'a' && nearPickOf([c('a', 'beaten', 1)], rank) === null);
}
{
    const reaches = (goal, r) => reachesLimit(r, { z: 2, goal });
    check('at the limit: a fresh reading whose whole range is under the smallest gain worth showing does not count', reaches('profit', { buyerNet: 3, buyerNetSe: 1, floor: 5 }) && !reaches('profit', { buyerNet: 2.9, buyerNetSe: 1, floor: 5 }) && reaches('exp', { gain: 1, se: 0 }) && !reaches('exp', { gain: 4, se: 0, floor: 5 }));
    const at = (level, cost) => ({ ops: [{ level }], cost: { cost } }), left = (...l) => highestFree(l).map((c) => c.ops[0].level).join();
    check('another item: every level that costs Coin, and the highest alone of those that do not, however much more a lower one frees', left(at(0, -900), at(3, -400), at(5, 0), at(6, 300), at(8, 900)) === '5,6,8' && left(at(1, 10), at(2, 20)) === '1,2' && left(at(1, -10)) === '1' && left() === '');
}
if (process.argv.includes('--pure')) { console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0); }
// ---- (2) The searches ----
await imp('tools/whatif/engine.mjs'); // registers the loader hooks
const { runSynthetic, loadScenario } = await imp('tools/whatif/synthetic.mjs');
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const alice = scenario.players.find((p) => p.name === 'Alice'), LEGS = '/items/crimson_plate_legs';
const M = (over) => ({ ...scenario.market, marketData: { ...scenario.market.marketData, ...over } });
const one = (effects, market = M({})) => ({ ...scenario, players: [alice], budgets: { Alice: 1e9 }, market, effects, model: { ...scenario.model, lootPerDay: 1_000_000, lootSd50: 3000, supplies: { Alice: 100_000 }, suppliesSd50: 500, need: { Alice: scenario.model.need.Alice } } });
const up = (slot, delta) => ({ op: 'enhance', player: 'Alice', slot, delta }), swap = (item) => ({ op: 'equip', player: 'Alice', slot: 'legs', item: '/items/' + item });
const sold = 1_000_000 * 0.96, flags = { levers: 'equip', 'max-up': 1 }, say = (r) => JSON.stringify(r.result.steps.map((x) => [x.desc, x.cost, Math.round(x.gain)]));
const alike = (a, b) => JSON.stringify([a.result.steps, a.result.searchSteps, a.result.changes.map((c) => [c.id, c.state])]) === JSON.stringify([b.result.steps, b.result.searchSteps, b.result.changes.map((c) => [c.id, c.state])]);
{
    // The body one level up (700k, 60k a day), then the legs (300k, 24k, nothing without the body), then the body one level more (300k more, 15k more, nothing without the legs).
    const market = M({ [LEGS]: { 4: { a: 0, b: 1_000_000 }, 5: { a: 1_260_000, b: 0 } } }), on = (slot) => ({ op: 'enhance', player: 'Alice', slot });
    const s = one([{ match: up('body', 1), loot: 60_000 }, { match: up('body', 2), when: on('legs'), loot: 75_000 }, { match: up('body', 2), loot: 60_000 }, { match: up('legs', 1), when: on('body'), loot: 24_000 }, { match: up('legs', 1), loot: 0 }], market);
    const opts = { ...flags, slots: 'body,legs', 'max-steps': 3 }, run = await runSynthetic(s, opts), { steps, searchSteps, confirmation } = run.result, [a, b] = steps;
    check('merged row: the search takes body, legs, body; the result shows two rows', searchSteps?.length === 3 && [/body .*\+4 -> \+5$/, /legs .*\+4 -> \+5$/, /body .*\+5 -> \+6$/].every((re, i) => re.test(searchSteps[i].desc)) && steps.length === 2, say(run) + JSON.stringify(searchSteps?.map((x) => x.desc)));
    check('merged row: from the item owned to the last one, in the first row\'s place, priced once', /body .*\+4 -> \+6$/.test(a.desc) && near(a.cost, 1_960_000 - sold) && a.mergedFrom?.join() === '1,3' && near(b.cost, 300_000), say(run));
    check('merged row: it and the row under it are measured again, each on the rows above it', !a.pending && !b.pending && a.fresh?.seeds >= 16 && b.fresh?.seeds >= 16 && near(a.gain, 60_000, 2500) && near(b.gain, 39_000, 2500), say(run)); // the body's second level gains only with the legs, now under them: its 15k is in their row
    check('merged row: the payback is its cost over its new gain, the running cost ends at the total', near(a.payback, a.cost / a.buyerNet) && near(b.runningCost, confirmation.cost) && near(confirmation.cost, 1_960_000 - sold + 300_000));
    check('merged row: until it is measured, a report so far shows it with its steps\' gains added up', run.partials.some((p) => p.steps.some((x) => x.pending && x.mergedFrom?.length === 2 && near(x.gain, 75_000, 4000))));
    check('merged row: the report file names it', /one purchase: steps 1, 3 of the search/.test(run.markdown));
    // Stopped while the rows are measured again, then resumed from the stored runs.
    let ask = null;
    const part = await runSynthetic(s, opts, { onStart: (stop) => { ask = stop; }, onProgress: (p) => { if (p.stage === 'confirmation' && p.runsDone > 5) ask.requested = true; } });
    check('merged row: stopped before it is measured, the report says so', part.outcome.stopped && part.result.steps.length === 2 && part.result.steps[0].pending === true, say(part));
    check('merged row: resumed, the search ends the same', alike(await runSynthetic(s, opts, { records: part.records }), run));
    // The body and the legs accepted together, then the body one level more: one row, a set, the body in it bought once.
    const both = await runSynthetic(one([{ match: up('body', 1), loot: 60_000 }, { match: up('body', 2), loot: 75_000 }, { match: up('legs', 1), loot: 24_000 }], market), opts), [set] = both.result.steps;
    check('merged row: a later pick on a slot of a set joins the set, priced once, each of its changes measured again', both.result.steps.length === 1 && set.mergedFrom?.join() === '1,2' && set.members.length === 2 && near(set.cost, 1_960_000 - sold + 300_000) && near(set.gain, 99_000, 3000) && near(set.members[0].marginal.gainPerUser * both.result.partySize, 75_000, 3000) && near(set.members[1].marginal.gainPerUser * both.result.partySize, 24_000, 3000), say(both) + JSON.stringify(set.members));
}
{
    // One search that picks a room twice and a shrine twice: what is shown, applied, paid, budgeted and paid back is the joined rows'.
    const DOJO = '/house_rooms/dojo', FORCE = '/guild_buffs/force_combat', read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data', f), 'utf8'));
    const prices = Object.fromEntries([...Object.values(read('houseRoomDetailMap.json')[DOJO].upgradeCostsMap).flat().map((x) => x.itemHrid).filter((h) => h !== '/items/coin'), ...Object.values(read('itemDetailMap.json')).filter((it) => it.guildCreditConversions && it.hrid !== '/items/guild_token').map((it) => it.hrid)].map((h) => [h, { 0: { a: 1000, b: 900 } }]));
    const ups = (op, field, per) => [1, 2].map((delta) => ({ match: { op, player: 'Alice', ...field, delta }, loot: per * delta }));
    const base = one([...ups('house', { room: DOJO }, 400_000), ...ups('shrine', { buff: FORCE }, 300_000)], M(prices)), s = { ...base, players: [{ ...alice, houseRooms: { [DOJO]: 3 } }] };
    const opts = { levers: 'houses,shrines', 'house-rooms': 'dojo', 'shrine-cap': 'force=2,tempo=0,spirit=0,rarity=0,scholar=0', 'max-steps': 4, 'max-payback': 0 }, run = await runSynthetic(s, opts), { steps, searchSteps, confirmation } = run.result;
    const total = searchSteps?.reduce((a, x) => a + x.cost, 0), dojo = steps.find((x) => x.kind === 'house'), force = steps.find((x) => x.kind === 'shrine');
    check('rooms and shrines: the search picks each twice, the result shows two rows from the level owned to the last', searchSteps?.length === 4 && steps.length === 2 && dojo?.desc === 'Alice Dojo 3 -> 5' && force?.desc === 'Alice force 0 -> 2', say(run));
    check('rooms and shrines: both are measured again and show the gain of both levels', steps.every((x) => !x.pending && x.fresh?.seeds >= 16) && near(dojo.gain, 800_000, 5000) && near(force.gain, 600_000, 5000), say(run));
    check('rooms and shrines: the total cost, the running cost and the payback are the rows\'', near(confirmation.cost, total) && near(steps.at(-1).runningCost, total) && near(steps.at(-1).runningSpend.Alice, total) && near(steps.reduce((a, x) => a + x.cost, 0), total) && steps.every((x) => near(x.payback, x.cost / x.buyerNet)), say(run));
    const panel = await imp('src/whatif/panel.mjs'), { applyMeasured } = await imp('src/whatif/applyOps.mjs'), at = (n) => applyMeasured(s.players, s.players, panel.opsFor(run.result, 'steps:' + n))[0], was = applyOps(s.players, searchSteps.flatMap((x) => x.ops))[0];
    check('rooms and shrines: Apply and the numbered setups give the rows\' levels, all of them the setup the search ended at', at(2).houseRooms[DOJO] === 5 && at(2).guildBuffs[FORCE] === 2 && was.houseRooms[DOJO] === 5 && was.guildBuffs[FORCE] === 2 && (steps[0] === dojo ? at(1).houseRooms[DOJO] === 5 && !at(1).guildBuffs?.[FORCE] : at(1).guildBuffs[FORCE] === 2 && at(1).houseRooms[DOJO] === 3), JSON.stringify([at(1).houseRooms, at(2).houseRooms, at(2).guildBuffs]));
    const exact = await runSynthetic({ ...s, budgets: { Alice: total } }, opts), tight = await runSynthetic({ ...s, budgets: { Alice: total - 1 } }, opts);
    check('rooms and shrines: a budget of exactly the rows\' cost takes them all, one Coin less does not', near(exact.result.confirmation.cost, total) && exact.result.steps.length === 2 && tight.result.confirmation.cost <= total - 1, say(tight));
}
{
    // Another item for the legs, cheaper than the owned ones sell for: one gains, one loses. The owned item one level down is never offered.
    const market = M({ [LEGS]: { 3: { a: 500_000, b: 0 }, 4: { a: 0, b: 1_000_000 } }, '/items/rainbow_plate_legs': { 2: { a: 200_000, b: 0 }, 5: { a: 900_000, b: 0 }, 6: { a: 9_000_000, b: 0 } }, '/items/burble_plate_legs': { 5: { a: 100_000, b: 0 } } });
    const run = await runSynthetic(one([{ match: { ...swap('rainbow_plate_legs'), level: 2 }, loot: 50_000 }, { match: swap('rainbow_plate_legs'), loot: 80_000 }, { match: swap('burble_plate_legs'), loot: -40_000 }], market), { ...flags, swaps: true, slots: 'legs', 'max-steps': 3 }), [a] = run.result.steps;
    check('a cheaper item that gains is taken, one that loses is not', run.result.steps.length === 1 && /rainbow_plate_legs \+5$/.test(a.desc) && near(a.gain, 80_000, 3000), say(run));
    check('of its levels that free Coin only the highest is tried, beside those that cost', run.result.candidateList.map((c) => c.id).filter((id) => /rainbow_plate_legs/.test(id)).join() === 'Alice:legs=rainbow_plate_legs+5,Alice:legs=rainbow_plate_legs+6', run.result.candidateList.map((c) => c.id).join());
    check('it frees Coin: its cost is below 0, it has no payback, and nothing is spent', near(a?.cost, 900_000 - sold) && a?.payback === null && a?.runningCost === 0 && run.result.confirmation?.cost === 0, JSON.stringify([a?.cost, a?.payback, a?.runningCost]));
    const ids = new Set(run.rounds.flatMap((r) => r.pools.flatMap((p) => p.leaders.map((l) => l.id))));
    check('the owned item sold down a level is never tried, before or after the swap', !run.result.candidateList.some((c) => /crimson_plate_legs\+3/.test(c.id)) && ![...ids].some((id) => /crimson_plate_legs\+3/.test(id)), [...ids].join(' '));
}
{
    // The body one level up gains about the smallest gain worth showing (0.1 % of 900k = 900 a day): it stops at the run limit, alone. It costs 10k, so it pays back in time.
    const ID = 'Alice:body=crimson_plate_body+5', near10k = M({ '/items/crimson_plate_body': { 4: { a: 0, b: 1_000_000 }, 5: { a: 970_000, b: 0 } } }), at = (loot, searchBonus = 0) => one([{ match: up('body', 1), loot, searchBonus }], near10k), opts = { ...flags, slots: 'body', 'max-steps': 2 };
    const state = (r) => r.result.changes.find((c) => c.id === ID)?.state, wasNear = (r) => r.rounds.some((x) => x.stage === 'screen' && x.pools.some((p) => p.leaders.some((l) => l.id === ID && l.status === 'near')));
    const yes = await runSynthetic(at(1300), opts), step = yes.result.steps[0];
    check('at the limit: the best one gets the check on fresh runs, passes and is recommended', wasNear(yes) && step?.id === ID && step.fresh?.accepted && step.fresh.seeds >= 16 && state(yes) !== 'near' && yes.seen.checking.has('step 1'), say(yes) + state(yes) + JSON.stringify(yes.result.notConfirmed));
    const no = await runSynthetic(at(-5000, 6300), opts), last = no.rounds.filter((r) => r.stage === 'screen').at(-1);
    check('at the limit: the fresh runs say no: nothing is recommended and the search ends', wasNear(no) && !no.outcome.stopped && no.result.steps.length === 0 && no.seen.checking.has('step 1'), say(no));
    check('at the limit: it stays listed as before, in no left-out list', state(no) === 'near' && last.pools.some((p) => p.leaders.some((l) => l.id === ID && l.status === 'near')) && ![...no.result.notConfirmed, ...no.result.overPayback].some((c) => c.id === ID), state(no));
    const off = await runSynthetic(at(-60_000), opts);
    check('no change stopped at the limit: no such check', off.result.steps.length === 0 && !off.seen.checking.has('step 1'));
    let ask = null;
    const part = await runSynthetic(at(1300), opts, { onStart: (stop) => { ask = stop; }, onProgress: (p) => { if (p.stage === 'confirming picks' && p.runsDone > 3) ask.requested = true; } });
    check('at the limit: stopped inside that check and resumed, the search ends the same', part.outcome.stopped && alike(await runSynthetic(at(1300), opts, { records: part.records }), yes));
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
