// Test: the far jumps of house rooms and guild shrines and the one last look at them (`aside`, `lookAgain` in tools/whatif/core.mjs; `far` in tools/whatif/levers/houses.mjs and
// shrines.mjs). Whole searches on the synthetic pool, where a far jump pays only once another change is bought, so its first race rules it out. Generic player and prices.
// Usage: node tools/test/run-tests.mjs whatif-last-look.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
await imp('tools/whatif/engine.mjs'); // registers the loader hooks
const { runSynthetic, loadScenario } = await imp('tools/whatif/synthetic.mjs');
const { roomUpgradeCost, houseCands } = await imp('tools/whatif/levers/houses.mjs'), { shrineCands } = await imp('tools/whatif/levers/shrines.mjs');
const { inReach, LAST_LOOK_REACH } = await imp('tools/whatif/lastlook.mjs');
const panel = await imp('src/whatif/panel.mjs');
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), alice = scenario.players.find((p) => p.name === 'Alice');
const DOJO = '/house_rooms/dojo', GYM = '/house_rooms/gym', FORCE = '/guild_buffs/force_combat', read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data', f), 'utf8'));
const rooms = read('houseRoomDetailMap.json'), need = [DOJO, GYM].flatMap((r) => Object.values(rooms[r].upgradeCostsMap).flat().map((x) => x.itemHrid)).filter((h) => h !== '/items/coin');
const credits = Object.values(read('itemDetailMap.json')).filter((it) => it.guildCreditConversions && it.hrid !== '/items/guild_token').map((it) => it.hrid);
const market = { ...scenario.market, marketData: { ...scenario.market.marketData, ...Object.fromEntries([...need, ...credits].map((h) => [h, { 0: { a: 1000, b: 900 } }])) } };
const buy = () => 1000, FAR = roomUpgradeCost(DOJO, 2, 6, buy).cost, ONE = roomUpgradeCost(GYM, 2, 3, buy).cost, LIMIT = 30;
const room = (r, more = {}) => ({ op: 'house', player: 'Alice', room: r, ...more });

// ---- Which jumps are far ----
{
    const setup = { ...alice, houseRooms: { [DOJO]: 2 }, guildBuffs: { [FORCE]: 1 } }, far = (l) => l.filter((c) => c.far).map((c) => c.id.split('=').pop()).join();
    const house = (o = {}) => houseCands(setup, 'Alice', { rooms: [DOJO], buy, ...o }), pricer = { buy: () => ({ cost: 1000 }) }, shrine = (o = {}) => shrineCands(setup, 'Alice', { pricer, cap: 8, ...o });
    check('a room: the levels more than 2 above the one owned are far; none with --house-up', far(house()) === '5,6,7,8' && far(house({ maxUp: 6 })) === '', far(house()));
    check('a shrine: the levels more than 3 above the one owned are far, never the jump to the cap nor the five together; none with --shrine-steps', far(shrine().filter((c) => c.id.includes(':force='))) === '5,6,7' && !shrine().some((c) => c.far && c.ops.length > 1) && far(shrine({ steps: [1, 'cap'] })) === '', far(shrine()));
}
// ---- Which of them get the last look ----
{
    // No error, so the best case is the gain itself: 3 times the limit of 30 days is 90 days.
    const c = (days, netSe = 0) => ({ monotone: true, cost: { cost: 9000 }, est: { gain: 1, se: 0, df: 9, net: 9000 / days, netSe, netDf: 9 } }), reach = (x) => inReach(x, { goal: 'profit', mult: 3, payLimit: 30 });
    check('the last look takes a jump whose best case pays back within 3 times the limit, the edge included, and none above it', LAST_LOOK_REACH === 3 && reach(c(31)) && reach(c(90)) && !reach(c(90.1)) && !reach(c(1000)));
    check('it is the best case that counts, not the middle; a jump with no gain even then is never in reach', reach(c(100, 10)) && !reach(c(-100)), '');
}
// ---- The searches ----
// The gym one level up pays back in 5 days. The Dojo from 2 to 6 pays back in 80 days alone and in 10 once the gym is raised; every other level gains nothing.
const alone = FAR / 80, withGym = FAR / 10;
const world = (dojoEffects, more = {}) => ({ ...scenario, players: [{ ...alice, houseRooms: { [DOJO]: 2, [GYM]: 2 }, ...more }], budgets: { Alice: 1e12 }, market, effects: [{ match: room(GYM, { delta: 1 }), loot: ONE / 5 }, ...dojoEffects],
    model: { ...scenario.model, lootPerDay: 1_000_000, lootSd50: 3000, supplies: { Alice: 100_000 }, suppliesSd50: 500, need: { Alice: scenario.model.need.Alice } } });
const rising = world([{ match: room(DOJO, { delta: 4 }), when: room(GYM), loot: withGym }, { match: room(DOJO, { delta: 4 }), loot: alone }]), flat = world([{ match: room(DOJO, { delta: 4 }), loot: alone }]);
const opts = { levers: 'houses', 'house-rooms': 'dojo,gym', 'max-payback': LIMIT, 'max-steps': 6 };
async function search(s, extra = {}, hooks = {}) {
    const looks = [], rows = [], log = console.log;
    console.log = (...a) => { if (/last look at/.test(a[0])) looks.push(a[0]); };
    try {
        const run = await runSynthetic(s, { ...opts, ...extra }, { ...hooks, onProgress: (p) => { rows.push(structuredClone(p.parts ?? [])); hooks.onProgress?.(p); } });
        return { ...run, looks, rows, steps: run.result.searchSteps ?? run.result.steps };
    } finally { console.log = log; }
}
const descs = (r) => r.steps.map((x) => x.desc).join(' | '), change = (r, id) => r.result.changes.find((c) => c.id === id), raced = (r, id, stage) => r.rounds.filter((x) => x.stage === stage && x.pools.some((p) => p.leaders.some((l) => l.id === id)));
const alike = (a, b) => JSON.stringify([a.result.steps, a.result.searchSteps, a.result.changes.map((c) => [c.id, c.state])]) === JSON.stringify([b.result.steps, b.result.searchSteps, b.result.changes.map((c) => [c.id, c.state])]);
const FAR_ID = 'Alice:house:dojo=6', found = await search(rising);
{
    const without = await search(rising, { 'last-look': 'off' }), seen = (r) => JSON.stringify([descs(r), r.looks, change(r, FAR_ID)]);
    check('without the last look the search misses it: ruled out by the payback limit in the first race, it is not measured again', descs(without) === 'Alice Gym 2 -> 3' && change(without, FAR_ID)?.state === 'out' && change(without, FAR_ID).why?.out === 'payback' && without.looks.length === 0, seen(without));
    check('the last look finds it: a far jump that pays once another change is bought is a step like any other', descs(found).startsWith('Alice Gym 2 -> 3 | Alice Dojo 2 -> 6') && found.steps.length === 2 && found.steps[1].fresh?.accepted && found.steps[1].payback < 11 && change(found, FAR_ID)?.state !== 'out', seen(found));
    check('the last look is in the stage of the step it belongs to, after that stage\'s own race', raced(found, FAR_ID, 'greedy step 1').length > 0 && raced(without, FAR_ID, 'greedy step 1').length === 0);
}
{
    const r = await search(flat);
    check('none pays: one look, and the search ends', descs(r) === 'Alice Gym 2 -> 3' && r.looks.length === 1 && !r.outcome.stopped, JSON.stringify([descs(r), r.looks]));
    const beyond = await search(world([{ match: room(DOJO, { delta: 4 }), when: room(GYM), loot: withGym }, { match: room(DOJO, { delta: 4 }), loot: FAR / 100 }]));
    check('a jump whose best case took more than 3 times the limit is not looked at again', descs(beyond) === 'Alice Gym 2 -> 3' && beyond.looks.length === 0, JSON.stringify([descs(beyond), beyond.looks]));
    const plainEnd = await search(world([]), { 'house-rooms': 'gym', 'max-payback': 0 });
    check('nothing was set aside: no look', plainEnd.looks.length === 0, JSON.stringify(plainEnd.looks));
    check('at the step limit: no look', (await search(flat, { 'max-steps': 1 })).looks.length === 0);
    const all = await search(rising, { 'house-up': 6 });
    check('with --house-up every level named stays in the race, with no look', descs(all) === descs(found) && all.looks.length === 0, descs(all));
}
{
    // The Dojo one level up pays at once; raising it offers its far levels again at the next step, with no look needed.
    const near2 = world([{ match: room(DOJO, { delta: 4 }), loot: alone }, { match: room(DOJO, { delta: 1 }), loot: roomUpgradeCost(DOJO, 2, 3, buy).cost / 5 }, { match: room(DOJO, { delta: 5 }), loot: roomUpgradeCost(DOJO, 2, 7, buy).cost / 8 }]), r = await search({ ...near2, effects: near2.effects.slice(1) }, { 'house-rooms': 'dojo', 'last-look': 'off' });
    check('a room a step raised offers all its levels again, the far ones too', /^Alice Dojo 2 -> 3 \| Alice Dojo 3 -> 7/.test(descs(r)), descs(r));
}
{
    // A shrine: nothing but its jump from 0 to 5 (or, in the other search, to the cap, 6) gains enough, and only with the gym.
    const pricer = { buy: () => ({ cost: 1000 }) }, cost = shrineCands({ ...alice, guildBuffs: {} }, 'Alice', { pricer, cap: 6 }), costOf = (to) => cost.find((c) => c.id === `Alice:shrine:force=${to}`).cost.cost, op = (delta) => ({ op: 'shrine', player: 'Alice', buff: FORCE, delta });
    const at = (to) => world([{ match: op(to), when: room(GYM), loot: costOf(to) / 10 }, { match: op(to), loot: costOf(to) / 80 }], { guildBuffs: {}, guildCombatBuffLevels: {} }), flags = { levers: 'houses,shrines', 'house-rooms': 'gym', 'shrine-cap': 'force=6,tempo=0,spirit=0,rarity=0,scholar=0' };
    const r = await search(at(5), flags), off = await search(at(5), { ...flags, 'last-look': 'off' });
    check('a shrine alike: the last look finds its far jump, the search without it does not', descs(r) === 'Alice Gym 2 -> 3 | Alice force 0 -> 5' && descs(off) === 'Alice Gym 2 -> 3', JSON.stringify([descs(r), descs(off)]));
    const top = await search(at(6), { ...flags, 'last-look': 'off' });
    check('a shrine\'s jump to the cap is measured after every step: found without the last look', descs(top) === 'Alice Gym 2 -> 3 | Alice force 0 -> 6', descs(top));
}
{
    // The player ends the stage: no look. Skip in the first race of step 1, before it is settled, and Skip inside the last look.
    const first = await search(flat, {}, { onRound: (r, stop) => { if (r.stage === 'greedy step 1') stop.press('skip'); } });
    check('a stage the player skips gets no last look', 'greedy step 1' in first.result.endedByUser && first.looks.length === 0 && !first.outcome.stopped, JSON.stringify([first.result.endedByUser, first.looks]));
    let inLook = false;
    const skip = { onProgress: (p) => { inLook = p.stageLastLook > 0; }, onRound: (r, stop) => { if (inLook) stop.press('skip'); } }, second = await search(flat, {}, skip);
    check('skipped inside the last look: the search ends there, with no second look', second.looks.length === 1 && 'greedy step 1' in second.result.endedByUser && descs(second) === 'Alice Gym 2 -> 3', JSON.stringify([second.result.endedByUser, second.looks]));
    let ask = null;
    const part = await search(rising, {}, { onStart: (stop) => { ask = stop; }, onProgress: (p) => { if (p.stageLastLook > 0 && p.stageRuns > 2) ask.requested = true; } });
    check('stopped inside the last look and resumed: the same end', part.outcome.stopped && part.looks.length === 1 && alike(await search(rising, {}, { records: part.records }), found));
}
{
    // The row of the step: it says how many were measured again, while it runs and after; its rounds, runs, ruled out and bar never fall, and no row is empty.
    const of = (rows) => rows.map((ps) => ps.find((r) => r.kind === 'step' && r.index === 1)).filter((r) => r?.round !== undefined), seq = of(found.rows), at = seq.findIndex((r) => r.lastLook > 0), n = seq.at(-1).lastLook;
    check('the step\'s row carries the look from its start to its end', at > 0 && n > 0 && seq.slice(at).every((r) => r.lastLook === n) && seq.slice(at).some((r) => r.state === 'running') && seq.at(-1).state === 'done', JSON.stringify([at, n]));
    const falls = ['round', 'runs', 'simHours', 'dropped', 'ruledPct', 'candidates'].filter((k) => seq.some((r, i) => i && r[k] < seq[i - 1][k]));
    const same = of((await search(flat)).rows), fallsFlat = ['round', 'runs', 'simHours', 'dropped', 'ruledPct', 'candidates'].filter((k) => same.some((r, i) => i && r[k] < same[i - 1][k]));
    check('no count of that row falls when the look starts', falls.length === 0 && fallsFlat.length === 0, JSON.stringify([falls, fallsFlat]));
    const textOf = (l, k) => { const o = JSON.parse(fs.readFileSync(path.join(root, `locales/${l}/common.json`), 'utf8')); const at = (x, p) => p.split('.').reduce((a, q) => a?.[q], x); for (const b of [o, ...Object.values(o)]) { for (const c of [b, ...Object.values(b ?? {})]) { const v = at(c, k); if (typeof v === 'string') return v; } } return null; };
    for (const l of ['en', 'pt', 'zh']) {
        const t = (k, p = {}) => (textOf(l, k) ?? k).replace(/\{\{(\w+)\}\}/g, (_, q) => p[q] ?? ''), html = (k) => panel.renderParts({ state: 'running', progress: { parts: [{ ...seq[at], lastLook: k }] } }, t), cell = (k) => /whatif-part-last">([^<]*(?:<[^>]*>[^<]*)*?)<\/span>/.exec(html(k))?.[1]?.replace(/<[^>]+>/g, '');
        check(`${l}: the row says so in words, one and several, and nothing without a look`, cell(12)?.includes('12') && cell(1)?.includes('1') && !/progress\./.test(cell(12) + cell(1)) && !/whatif-part-last/.test(html(0)), JSON.stringify([cell(12), cell(1)]));
    }
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
