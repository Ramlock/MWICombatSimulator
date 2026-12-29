// Test: the names the line after an import shows (src/importNote.mjs). Page side: import-popup-page.mjs.
// Usage: node tools/test/import-note.mjs   Exit code 0 on pass, 1 on fail.
import { importedNames, isBlankSlot } from '../../src/importNote.mjs';
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const slot = (over = {}, player = {}) => JSON.stringify({ player: { attackLevel: 1, magicLevel: '1', equipment: [], ...player }, abilities: [{ abilityHrid: '', level: '1' }], ...over });
const tabs = ['Player 1', 'Player 2', 'Player 3', 'Player 4', 'Player 5'];
check('blank: no name, no equipment, no ability, every level 1', isBlankSlot(slot()) && isBlankSlot(null) && isBlankSlot('{'));
check('not blank: a name, a level, an item or an ability', !isBlankSlot(slot({ name: 'Alice' })) && !isBlankSlot(slot({}, { attackLevel: '40' })) && !isBlankSlot(slot({}, { equipment: [{}] })) && !isBlankSlot(slot({ abilities: [{ abilityHrid: '/abilities/poke' }] })));
const slots = [slot({ name: 'Alice' }), slot({ name: 'Bob' }), slot({}, { attackLevel: 30 }), slot(), slot()];
check('a whole group: in slot order, one with no name by its tab, the blank ones left out', importedNames(['2', '1', '3', '4', '5'], slots, tabs).join() === 'Alice,Bob,Player 3', importedNames(['1', '2', '3', '4', '5'], slots, tabs).join());
check('one slot: that player alone', importedNames([2], slots, tabs).join() === 'Bob' && importedNames(['4'], slots, tabs).length === 0);
console.log(failed ? `FAIL ${failed}` : 'PASS');
process.exit(failed ? 1 : 0);
