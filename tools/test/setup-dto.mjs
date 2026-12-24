// Test: the DTOs a what-if search and the calibration harness build from a setup (tools/calibration/setupDto.mjs buildDto,
// tools/whatif/engine.mjs buildDtos) hold what the page's own build holds: the worn belt, and the talismans of a setup kept in either shape
// (this fork's `talismans`, or upstream's slottedTalismans at the top level or under player, talismans.js importedTalismans). Run under the
// test rules, whose data always has the belts. Generic setups, no private data.
// Usage: node tools/test/setup-dto.mjs        Exit code 0 on pass, 1 on fail.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.MWI_RULES = 'test';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const at = (p) => pathToFileURL(path.join(root, p)).href;
const E = await import(at('tools/whatif/engine.mjs'));
const { applyTalismans } = await import(at('src/simSetup.js'));
const { default: Player } = await import(at('src/combatsimulator/player.js'));

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const worn = (slot, item, level) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + item, enhancementLevel: level });
const setup = (extra = {}, gear = [], inPlayer = {}) => ({
    name: 'A',
    player: {
        staminaLevel: 90, intelligenceLevel: 90, attackLevel: 90, meleeLevel: 90, defenseLevel: 90, rangedLevel: 90, magicLevel: 90,
        equipment: [worn('main_hand', 'cheese_sword', 5), ...gear], ...inPlayer,
    },
    food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] }, abilities: [], triggerMap: {}, ...extra,
});
// What the engine reads off the DTO: the summed talisman stats, belt slots and power applied (simSetup.js applyTalismans).
const statsOf = (dto) => applyTalismans(Player.createFromDTO(structuredClone(dto)), dto.talismans).talismanStats;

// ---- The belt ----
const belt = [worn('belt', 'dragon_belt', 10)]; // 2 slots, power 0.15 + 10 levels of its enhancement bonus
const lines = [{ modifier: 'armor', grade: 1, slot: 1 }, { modifier: 'armor', grade: 1, slot: 2 }, { modifier: 'armor', grade: 1, slot: 3 }];
const [beltDto] = E.buildDtos([setup({ talismans: { lines } }, belt)]);
check(beltDto.equipment['/equipment_types/belt']?.hrid === '/items/dragon_belt' && beltDto.equipment['/equipment_types/belt'].enhancementLevel === 10, 'belt: the worn belt is in the DTO at its level', Object.keys(beltDto.equipment).join());
const armor = statsOf(beltDto)?.armor;
const one = statsOf(E.buildDtos([setup({ talismans: { lines: [lines[0]] } })])[0]).armor; // one line at no power
check(armor > 2 * one * 1.15 && armor < 3 * one, 'belt: its power raises the lines and the talisman in a slot it lacks is out', String(armor));
check(!('/equipment_types/belt' in E.buildDtos([setup()])[0].equipment), 'belt: none worn, none in the DTO');

// ---- The talismans, in each shape ----
const TAL = { lines: [{ modifier: 'armor', grade: 2, slot: 1 }, { modifier: 'smite', grade: 4, slot: 1 }] };
const slotted = [{ talismanTypeHrid: '/talisman_types/combat', slotIndex: 1, modifiers: [{ hrid: '/talisman_modifiers/armor', grade: 2 }, { hrid: '/talisman_modifiers/smite', grade: 4 }] }];
const read = (s) => E.buildDtos([s])[0].talismans;
check(same(read(setup({ talismans: TAL })), TAL), "talismans: this fork's shape is taken as it is");
check(same(read(setup({ slottedTalismans: slotted })), TAL), "talismans: upstream's slottedTalismans at the top level are read", JSON.stringify(read(setup({ slottedTalismans: slotted }))));
check(same(read(setup({}, [], { slottedTalismans: slotted })), TAL), "talismans: upstream's slottedTalismans under player are read", JSON.stringify(read(setup({}, [], { slottedTalismans: slotted }))));
check(read(setup({ talismans: null, slottedTalismans: slotted })) === undefined, "talismans: this fork's field wins, an empty one included");
check(read(setup()) === undefined && read(setup({ slottedTalismans: [] })) === undefined, 'talismans: none in the setup, none in the DTO');
const kept = setup({ talismans: TAL });
read(kept).lines[0].grade = 6;
check(kept.talismans.lines[0].grade === 2, 'talismans: the DTO holds a copy, the setup is untouched');

console.log(fails ? `FAILED: ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
