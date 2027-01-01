// Test: one place raised step after step. A change's id names what it ends at (core.mjs, levers/houses.mjs, levers/shrines.mjs), and a step builds the changes of the
// place it changed again, so after a room went from 3 to 4 the change 4 to 5 is offered, and a change refused at its check bars that change alone, not the one that is
// "one level up" (or "slots 2 and 3 exchanged") once the place has changed. The whole search on the synthetic pool (tools/whatif/synthetic.mjs), each gain known.
// Usage: node tools/test/run-tests.mjs whatif-repeat-levels.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs'; // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
const data = (f) => JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data', f), 'utf8'));
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), alice = scenario.players.find((p) => p.name === 'Alice');
const one = (setup, effects, market = {}, more = {}) => ({ ...scenario, players: [{ ...alice, ...setup }], budgets: { Alice: 1e9 }, effects, market: { ...scenario.market, marketData: { ...scenario.market.marketData, ...market } }, ...more,
    model: { ...scenario.model, lootPerDay: 5_000_000, lootSd50: 3000, supplies: { Alice: 100_000 }, suppliesSd50: 500, need: { Alice: scenario.model.need.Alice } } });
const descs = (r) => r.result.steps.map((s) => s.desc).join(' | ');
const taken = (r) => (r.result.searchSteps ?? r.result.steps).map((s) => /(\d+) -> (\d+)$/.exec(s.desc)?.slice(1).join('>')).join(); // the steps as the search took them: the result shows one row per room and shrine
const levels = (op, field, to, per) => Array.from({ length: to }, (_, i) => ({ match: { op, player: 'Alice', ...field, delta: i + 1 }, loot: per * (i + 1) }));

{
    // Dojo at 3, every level worth 400K a day and dearer than the one before: one level at a time pays back soonest, each time.
    const DOJO = '/house_rooms/dojo', costs = data('houseRoomDetailMap.json')[DOJO].upgradeCostsMap;
    const market = Object.fromEntries(Object.values(costs).flat().filter((x) => x.itemHrid !== '/items/coin').map((x) => [x.itemHrid, { 0: { a: 1000, b: 900 } }]));
    const r = await runSynthetic(one({ houseRooms: { [DOJO]: 3 } }, levels('house', { room: DOJO }, 3, 400_000), market), { levers: 'houses', 'house-rooms': 'dojo', 'max-steps': 3 });
    check('house: 3 to 4, then 4 to 5, then 5 to 6, a level a step', taken(r) === '3>4,4>5,5>6', taken(r));
    check('house: the three steps have three ids', new Set(r.result.searchSteps.map((s) => s.id)).size === 3, r.result.searchSteps.map((s) => s.id).join());
    check('house: the three are one row in the result', r.result.steps.length === 1 && / 3 -> 6$/.test(r.result.steps[0].desc), descs(r));
}
{
    // Force at 0, the guild's shrine at 3: the levels 1, 2 and 3.
    const FORCE = '/guild_buffs/force_combat', items = data('itemDetailMap.json');
    const market = Object.fromEntries(Object.values(items).filter((it) => it.guildCreditConversions && it.hrid !== '/items/guild_token').map((it) => [it.hrid, { 0: { a: 1000, b: 900 } }]));
    const r = await runSynthetic(one({}, levels('shrine', { buff: FORCE }, 3, 400_000), { ...market, ...scenario.market.marketData }), { levers: 'shrines', 'shrine-cap': 'force=3,tempo=0,spirit=0,rarity=0,scholar=0', 'max-steps': 3 });
    check('shrine: 0 to 1, then 1 to 2, then 2 to 3, a level a step', taken(r) === '0>1,1>2,2>3', taken(r));
    check('shrine: the three are one row in the result', r.result.steps.length === 1 && / force 0 -> 3$/.test(r.result.steps[0].desc), descs(r));
}
{
    // The worn helmet's next level looks good on the search seeds and fails its check. Then another helmet is bought at +4, and ITS next level is worth buying.
    const H = '/items/rainbow_helmet', put = { op: 'equip', player: 'Alice', slot: 'head', item: H }, up = { op: 'enhance', player: 'Alice', slot: 'head', delta: 1 };
    const market = { '/items/crimson_helmet': { 4: { a: 0, b: 1_000_000 }, 5: { a: 1_100_000, b: 0 } }, [H]: { 4: { a: 2_000_000, b: 0 }, 5: { a: 4_000_000, b: 0 } }, '/items/burble_helmet': {} };
    const effects = [{ match: { ...put, level: 4 }, loot: 100_000 }, { match: { ...put, level: 5 }, loot: 150_000 }, { match: up, when: put, loot: 50_000 }, { match: up, loot: -10_000, searchBonus: 140_000 }];
    const r = await runSynthetic(one({}, effects, market), { levers: 'equip', slots: 'head', swaps: true, 'max-up': 1, 'max-steps': 3 });
    check('equipment: the worn helmet\'s next level is refused at its check', r.result.notConfirmed.some((x) => /crimson_helmet \+4 -> \+5$/.test(x.desc)), JSON.stringify(r.result.notConfirmed.map((x) => x.desc)));
    const took = r.result.searchSteps ?? []; // the steps as taken: the result shows one purchase per slot (oneperslot.mjs)
    check('equipment: the new helmet\'s next level is offered all the same, and taken', took.length === 2 && /-> rainbow_helmet \+4$/.test(took[0].desc) && /rainbow_helmet \+4 -> \+5$/.test(took[1].desc), took.map((s) => s.desc).join(' | '));
    check('equipment: the two are one purchase in the result', r.result.steps.length === 1 && /crimson_helmet \+4 -> rainbow_helmet \+5$/.test(r.result.steps[0].desc), descs(r));
}
{
    // Slots 2 and 3 exchanged fails its check; then a learned ability goes into slot 2, and the exchange, another order now, is worth it.
    const A = (n) => ({ abilityHrid: '/abilities/' + n, level: 10 }), swap = { op: 'ability', player: 'Alice', index: 1, ability: '/abilities/crippling_slash' }, turn = { op: 'abilityOrder', player: 'Alice', order: [0, 2, 1, 3, 4] };
    const learned = ['scratch', 'cleave', 'maim', 'crippling_slash'].map((n) => ({ ...A(n), experience: 800 }));
    const effects = [{ match: swap, loot: 100_000 }, { match: turn, when: swap, loot: 60_000 }, { match: turn, loot: -10_000, searchBonus: 240_000 }, { match: { op: 'ability', player: 'Alice' }, loot: -50_000 }, { match: { op: 'abilityOrder', player: 'Alice' }, loot: -50_000 }];
    const r = await runSynthetic(one({ abilities: [null, A('scratch'), A('cleave'), A('maim'), null] }, effects, {}, { exports: { Alice: { inventory: [], learnedAbilities: learned } } }), { levers: 'abilities,order', 'max-steps': 2 });
    check('order: the exchange of slots 2 and 3 is refused at its check', r.result.notConfirmed.some((x) => /ability order cleave, scratch/.test(x.desc)), JSON.stringify(r.result.notConfirmed.map((x) => x.desc)));
    check('order: with another ability in slot 2 the exchange is another change, offered and taken', r.result.steps.length === 2 && /-> crippling_slash 10$/.test(r.result.steps[0].desc) && /ability order cleave, crippling_slash/.test(r.result.steps[1].desc), descs(r));
}
{
    // The model itself: an exchange of two abilities and the same exchange again is the loadout as it was, so it has the figure of no change; one exchange has the effect's.
    const { joinSteps } = await imp('tools/whatif/synthetic.mjs'), turn = { op: 'abilityOrder', player: 'Alice', order: [0, 2, 1, 3, 4] }, turn2 = { ...turn, order: [0, 1, 3, 2, 4] }, book = { op: 'abilityLevel', player: 'Alice', index: 2, delta: 1 };
    const orders = (ops) => JSON.stringify(joinSteps(ops).map((o) => o.order ?? o.op));
    check('model: an order and the same exchange back are no order, whatever stands between; two orders are the one they amount to', orders([turn, turn]) === '[]' && orders([turn, book, turn]) === '["abilityLevel"]' && orders([turn, turn2]) === '[[0,2,3,1,4]]' && orders([turn, { ...turn, player: 'Bob' }]) === '[[0,2,1,3,4],[0,2,1,3,4]]', [[turn, turn], [turn, book, turn], [turn, turn2]].map(orders).join(' '));
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
