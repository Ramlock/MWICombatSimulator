// Test: the What-if window's Apply writes the measured result (src/whatif/applyOps.mjs applyMeasured, src/whatif/panel.mjs applyToSlots). The ops of a search are
// steps from the setup it started from ("one level up", "slots 2 and 3 exchanged"), so they run on that setup and what comes out is written over the page's:
// pressing twice, or step 1 and then steps 1 to 2, gives the setup one press gives, and what the player changed elsewhere since the search stays.
// Usage: node tools/test/run-tests.mjs whatif-apply.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs'; // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const panel = await imp('src/whatif/panel.mjs');
const places = await imp('src/whatif/placesPanel.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

const COMBAT = '/action_types/combat', GYM = '/house_rooms/gym', FORCE = '/guild_buffs/force_combat', J = JSON.stringify;
const ability = (n, level) => ({ abilityHrid: '/abilities/' + n, level }), item = (slot, n, level) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + n, enhancementLevel: level });
const alpha = {
    player: { magicLevel: 50, equipment: [item('ring', 'ring_a', 5), item('two_hand', 'big', 1)] }, food: { [COMBAT]: [{ itemHrid: '/items/donut' }, { itemHrid: '/items/gummy' }] }, drinks: { [COMBAT]: [] },
    abilities: [null, ability('a', 10), ability('b', 20), ability('c', 30), null], houseRooms: { [GYM]: 3 }, guildBuffs: { [FORCE]: 2 }, triggerMap: {}, zone: '/actions/combat/fly',
};
const slots = [{ id: '1', name: 'Alpha', json: J(alpha) }, { id: '2', name: 'Beta', json: J({ ...alpha, houseRooms: {} }) }];
const base = panel.pageSetups(slots); // the setups the search started from: result.setups
const press = (from, ops) => { const out = panel.applyToSlots(from, ops, base).slots; return from.map((s) => ({ ...s, json: out[s.id] ?? s.json })); };
const withPage = (change) => { const a = structuredClone(alpha); change(a); return [{ ...slots[0], json: J(a) }, slots[1]]; };
const page = (s) => JSON.parse(s[0].json);
const look = (s) => { const a = page(s); return `ring ${a.player.equipment.find((e) => e.itemLocationHrid.endsWith('ring')).enhancementLevel}, gym ${a.houseRooms[GYM]}, force ${a.guildBuffs[FORCE]}, ${a.abilities.map((x) => (x ? x.abilityHrid.slice(11) + x.level : '-')).join(' ')}, ${a.food[COMBAT].map((x) => x.itemHrid.slice(7)).join(' ')}`; };

const P = { player: 'Alpha' };
const step1 = [{ op: 'enhance', ...P, slot: 'ring', delta: 1 }, { op: 'house', ...P, room: GYM, delta: 1 }, { op: 'abilityLevel', ...P, index: 1, delta: 5 }];
const step2 = [{ op: 'abilityOrder', ...P, order: [0, 2, 1, 3, 4] }, { op: 'shrine', ...P, buff: FORCE, delta: 1 }, { op: 'food', ...P, index: 0, item: '/items/cake' }];
const both = [...step1, ...step2], once = press(slots, both);
check('steps 1 to 2 in one press', look(once) === 'ring 6, gym 4, force 3, - b20 a15 c30 -, cake gummy', look(once));
check('step 1, then steps 1 to 2: the same setup', J(page(press(press(slots, step1), both))) === J(page(once)), look(press(press(slots, step1), both)));
check('the same button twice: nothing more', J(page(press(once, both))) === J(page(once)), look(press(once, both)));
check('only the player the ops name is written', once[1].json === slots[1].json);

const moved = withPage((a) => { a.player.equipment.push(item('neck', 'x', 3)); a.houseRooms['/house_rooms/dojo'] = 2; a.abilities[3] = ability('d', 40); a.food[COMBAT][1] = { itemHrid: '/items/yogurt' }; });
const kept = page(press(moved, both));
check('what the player changed elsewhere since the search stays', kept.player.equipment.some((e) => e.itemHrid === '/items/x') && kept.houseRooms['/house_rooms/dojo'] === 2 && kept.houseRooms[GYM] === 4 && kept.abilities[3].abilityHrid === '/abilities/d' && kept.abilities[1].abilityHrid === '/abilities/b' && kept.food[COMBAT][1].itemHrid === '/items/yogurt', look(press(moved, both)));
const warned = panel.diffSetups(panel.pageSetups(press(moved, both)), base).map((d) => d.field);
check('and the warning names it', ['neck', '/house_rooms/dojo', 'ability 4', 'food 2'].every((f) => warned.includes(f)), warned.join());

const twice = page(press(withPage((a) => { a.abilities[3] = ability('b', 20); a.abilities[2] = null; }), [step2[0]]));
check('no ability stands twice: the list is then the measured one', J(twice.abilities) === J([null, ability('b', 20), ability('a', 10), ability('c', 30), null]), J(twice.abilities));
const swap = [{ op: 'unequip', ...P, slot: 'two_hand' }, { op: 'equip', ...P, slot: 'main_hand', item: '/items/small', level: 2 }];
const hands = page(press(withPage((a) => { a.player.equipment = [item('ring', 'ring_a', 5), item('main_hand', 'other', 1), item('off_hand', 'shield', 1)]; }), swap)).player.equipment.filter((e) => e.itemLocationHrid.endsWith('hand'));
check('the hands are one place: the measured weapon alone', J(hands) === J([item('main_hand', 'small', 2)]), J(hands));
check('the page\'s own slots are not changed', slots[0].json === J(alpha));
check('a report with no starting setups applies to the page as it stands, as before', look([{ json: panel.applyToSlots(once, step1, null).slots['1'] }]).startsWith('ring 7, gym 5'));

const a = places.placeApply({ setups: base, rows: { k: { status: 'searched', ops: step1, zone: 'z', tier: 1 } } }, 'k');
check('a place\'s Apply carries the setups its changes start from', a.setups === base && a.ops === step1);
const main = read('src/main.js');
check('page: both Apply buttons hand those setups over', main.includes('whatIfApplyOps(whatIfOpsFor(whatIf.result, key), whatIf.result.setups)') && main.includes('whatIfApplyOps(a.ops, a.setups)'));
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
