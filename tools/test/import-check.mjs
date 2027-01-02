// Test: what is wrong with a text pasted in the Import / Export window (src/importCheck.mjs). Page side: import-popup-page.mjs.
// Usage: node tools/test/import-check.mjs   Exit code 0 on pass, 1 on fail.
import { kindOfText, wrongInSolo, wrongInGroup } from '../../src/importCheck.mjs';
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const one = JSON.stringify({ name: 'Alice', player: { attackLevel: 10, equipment: [] } }), slots = { 1: one, 2: JSON.stringify({ player: {} }) }, group = JSON.stringify(slots);
const recording = JSON.stringify({ format: 'mwics-loot', version: 1, windows: [], encounters: [{ t: 1 }], tasks: [], notes: {} });
const kinds = (list, kind) => { const off = list.filter((t) => kindOfText(t) !== kind); return [off.length === 0, JSON.stringify(off)]; };
check('a character export, whatever kinds the Combat Tracker left out of it', ...kinds([one, '{"abilities":[]}', '{"inventory":[]}', '{"food":{}}', '{"houseRooms":{}}', ' ' + one + '\n'], 'one'));
check('a party: slots as text or as objects, with or without who to tick and the fight', ...kinds([group, JSON.stringify({ 3: { player: {} } }), JSON.stringify({ ...slots, selected: [1], fight: { zone: 'x' } })], 'group'));
check('nothing pasted', ...kinds(['', '  \n', null, undefined], 'empty'));
check('no JSON, or JSON that is something else: a combat recording, a list, a number, a text, null, an empty object, a party with a slot that is no export', ...kinds(['hello', '{nope', recording, '[1,2]', '[' + one + ']', '5', '"x"', 'null', '{}', '{"selected":[1]}', '{"1":"nope"}', '{"1":null}', JSON.stringify({ ...slots, 3: 'nope' }), '{"player":5}'], 'other'));
const solo = (t) => wrongInSolo(t)?.text ?? 'fine', all = (t) => wrongInGroup(t, ['', '', '', '', ''])?.text ?? 'fine';
check('Solo: one player is fine; a party, nothing and another text each have their line', [one, group, '', recording].map(solo).join() === 'fine,importIsGroup,importEmpty,importNoExport', [one, group, '', recording].map(solo).join());
check('Group, first box: a party is fine; one player, nothing and another text each have their line', [group, one, '', '[1]'].map(all).join() === 'fine,importIsOne,importEmpty,importNoExport', [group, one, '', '[1]'].map(all).join());
const boxes = (...b) => { const w = wrongInGroup('', [...b, '', '', '', '', ''].slice(0, 5)); return w ? w.text + ' ' + w.box : 'fine'; };
check('Group, player boxes: each takes one player; the first wrong one is named', [boxes('', one), boxes(one, one), boxes(one, 'x', group), boxes(one, group)].join() === 'fine,fine,importNoExport inputSetGroupCombatplayer2,importIsGroup inputSetGroupCombatplayer2', [boxes('', one), boxes(one, 'x', group), boxes(one, group)].join());
check('the first box alone counts when it holds anything', wrongInGroup(group, ['x', '', '', '', '']) === null);
console.log(failed ? `FAIL ${failed}` : 'PASS');
process.exit(failed ? 1 : 0);
