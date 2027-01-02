// What is wrong with a text pasted in the Import / Export window, told before anything on the page changes. Docs: docs/codebase/inputs.md.
// A text that passes goes on to doSoloImport / doGroupImport (src/main.js), which read it as before.

// The fields a character export may carry (each kind can be switched off in the Combat Tracker, so no single one is always there); one of them makes it an export.
const EXPORT_FIELDS = ['player', 'food', 'drinks', 'abilities', 'triggerMap', 'houseRooms', 'labyrinth', 'guildBuffs', 'guildCombatBuffLevels', 'guildShrineLevels', 'achievements', 'talismans', 'learnedAbilities', 'inventory'];
const SLOTS = ['1', '2', '3', '4', '5'];
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const parsed = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return undefined; } };

// 'one' (a character export), 'group' (a party: slots 1 to 5, each an export or the text of one), 'empty' or 'other' (no JSON, or JSON that is something else).
export function kindOfText(text) {
    if (!String(text ?? '').trim()) return 'empty';
    const v = parsed(text);
    if (!isObject(v)) return 'other';
    const isExport = (o) => isObject(o) && EXPORT_FIELDS.some((k) => o[k] && typeof o[k] === 'object');
    if (isExport(v)) return 'one';
    const slots = Object.keys(v).filter((k) => k !== 'selected' && k !== 'fight'); // who to tick and the fight (groupSelection.mjs) are no players
    return slots.some((k) => SLOTS.includes(k)) && slots.every((k) => isExport(parsed(v[k]))) ? 'group' : 'other';
}

// null when the boxes can be imported, else { text: the key of the line to show (common:controls.*), box: the id of the box it is about }.
export function wrongInSolo(text) {
    const kind = kindOfText(text);
    return kind === 'one' ? null : { text: { empty: 'importEmpty', group: 'importIsGroup', other: 'importNoExport' }[kind], box: 'inputSetSolo' };
}
// `all`: the all-players box, used alone when it holds anything; `boxes`: the five player boxes in order.
export function wrongInGroup(all, boxes) {
    const kind = kindOfText(all);
    if (kind !== 'empty') return kind === 'group' ? null : { text: kind === 'one' ? 'importIsOne' : 'importNoExport', box: 'inputSetGroupCombatAll' };
    const kinds = boxes.map(kindOfText), at = kinds.findIndex((k) => k === 'group' || k === 'other');
    if (at >= 0) return { text: kinds[at] === 'group' ? 'importIsGroup' : 'importNoExport', box: 'inputSetGroupCombatplayer' + (at + 1) };
    return kinds.includes('one') ? null : { text: 'importEmpty', box: 'inputSetGroupCombatAll' };
}
