// Test: the owned items of the hands (core.mjs ownedCands). The hands are one place: a main-hand weapon put on over a two-hand one takes the two-hand one off, an
// off-hand item is not offered while a two-hand weapon is worn, and it is offered once an owned main-hand weapon has taken its place. The whole search runs on the
// synthetic pool (tools/whatif/synthetic.mjs), so each change has a known gain.
// Usage: node tools/test/run-tests.mjs whatif-owned-hands.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs'; // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
const { applyOps } = await imp('src/whatif/applyOps.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), alice = scenario.players.find((p) => p.name === 'Alice');
const loc = (slot) => '/item_locations/' + slot, HANDS = ['main_hand', 'off_hand', 'two_hand'];
const wear = (hands) => ({ ...alice, player: { ...alice.player, equipment: [...alice.player.equipment.filter((e) => !HANDS.some((h) => e.itemLocationHrid === loc(h))), ...hands.map(([slot, item, level]) => ({ itemLocationHrid: loc(slot), itemHrid: '/items/' + item, enhancementLevel: level }))] } });
const inventory = [['crimson_sword', 5], ['crimson_buckler', 3], ['gobo_slasher', 7]].map(([n, l]) => ({ itemHrid: '/items/' + n, enhancementLevel: l, count: 1 }));
const party = (hands, effects) => ({ ...scenario, players: [wear(hands)], budgets: { Alice: 0 }, effects, exports: { Alice: { inventory, learnedAbilities: [] } },
    model: { ...scenario.model, lootPerDay: 1_000_000, lootSd50: 3000, supplies: { Alice: 100_000 }, suppliesSd50: 500, need: { Alice: scenario.model.need.Alice } } });
const equip = (slot, item, loot) => ({ match: { op: 'equip', player: 'Alice', slot, item: '/items/' + item }, loot });
const flags = { levers: 'owned', slots: 'main_hand,two_hand,off_hand', 'max-steps': 3 };
const handsOf = (setup) => HANDS.map((h) => { const e = setup.player.equipment.find((x) => x.itemLocationHrid === loc(h)); return e ? `${h} ${e.itemHrid.slice(7)} +${e.enhancementLevel}` : null; }).filter(Boolean).join(', ');

{
    // A slasher (two-hand) worn, a sword and a buckler in the bag: both gain.
    const s = party([['two_hand', 'gobo_slasher', 2]], [equip('main_hand', 'crimson_sword', 60_000), equip('off_hand', 'crimson_buckler', 40_000), equip('two_hand', 'gobo_slasher', -20_000)]);
    const { result } = await runSynthetic(s, flags), ids = result.candidateList.map((c) => c.id), at = (i) => handsOf(applyOps(s.players, result.steps.slice(0, i).flatMap((x) => x.ops))[0]);
    const say = result.steps.map((x) => x.desc).join(' | ');
    check('a two-hand weapon worn: the owned sword is offered, the buckler not (yet)', ids.includes('Alice:main_hand=own:crimson_sword+5') && !ids.some((id) => id.includes('crimson_buckler')), ids.join());
    check('the row names the two-hand weapon it takes off', /^Alice main_hand gobo_slasher \+2 -> owned crimson_sword \+5$/.test(result.steps[0]?.desc ?? ''), say);
    check('the sword takes the two-hand weapon off: never two weapons worn', at(1) === 'main_hand crimson_sword +5', at(1));
    check('then the owned buckler is offered and taken', result.steps.length === 2 && at(2) === 'main_hand crimson_sword +5, off_hand crimson_buckler +3', `${say}: ${at(2)}`);
}
{
    // A sword and a buckler worn, a better slasher in the bag: it empties both hands, as before.
    const s = party([['main_hand', 'crimson_sword', 5], ['off_hand', 'crimson_buckler', 3]], [equip('two_hand', 'gobo_slasher', 60_000)]);
    const { result } = await runSynthetic(s, flags);
    check('an owned two-hand weapon empties both hands', result.steps.length === 1 && handsOf(applyOps(s.players, result.steps[0].ops)[0]) === 'two_hand gobo_slasher +7', result.steps.map((x) => x.desc).join(' | '));
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
