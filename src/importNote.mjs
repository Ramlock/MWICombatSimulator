// The short line beside the Import/Export button after an import: who was imported, gone after a few seconds. Docs: docs/codebase/inputs.md.
import { shownNames } from './slotNames.mjs';

export const IMPORT_NOTE_MS = 6000;

// A slot that holds no character: no name, no equipment, no ability, every level at 1 (the blank player of a fresh page, as an export of the whole group carries it).
export function isBlankSlot(json) {
    let s = null;
    try { s = JSON.parse(json || 'null'); } catch { return true; }
    if (!s?.player) return true;
    return !String(s.name ?? '').trim() && !(s.player.equipment || []).length && !(s.abilities || []).some((a) => a?.abilityHrid)
        && Object.entries(s.player).every(([k, v]) => !/Level$/.test(k) || Number(v) <= 1);
}

// The names of the slots an import wrote, in slot order, as the tabs show them; a blank one is left out. slotJsons and tabTexts in tab order.
export function importedNames(ids, slotJsons, tabTexts) {
    const names = shownNames(slotJsons, tabTexts);
    return names.filter((_, i) => ids.map(Number).includes(i + 1) && !isBlankSlot(slotJsons[i]));
}

let timer = null;
// Shows the line in `el` for a few seconds; a second import starts it again. No name: no line.
export function showImportNote(el, text) {
    clearTimeout(timer);
    el.textContent = text;
    el.hidden = !text;
    if (text) timer = setTimeout(() => { el.hidden = true; el.textContent = ''; }, IMPORT_NOTE_MS);
}
