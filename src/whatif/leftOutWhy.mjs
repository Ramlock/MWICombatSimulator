// Why a change on the "Other style or element" list was left out, in the shown language (the window's words, with the game's own names for a
// combat style, a damage type, a stat, a buff and a skill). It reads what the search saved with the entry: `bound`, what the item or ability is
// made for, and `wants`, what the player fights with (tools/whatif/stylefit.mjs misfit and abilityMisfit). Plain text; '—' for an entry without them.
const lower = (s) => s.toLocaleLowerCase();

export function whyLeftOut(entry, t, names = null) {
    const b = entry?.bound, w = entry?.wants;
    if (!b || !w) return '—';
    const name = (tables, slug) => { for (const table of tables) { const n = names?.get(table, slug); if (n) return n; } return slug; };
    const style = (s) => lower(name(['combatStyleNames', 'skillNames'], s)); // "melee" is a skill's name, never a combat style's
    const list = (tables, slugs) => slugs.map((s) => lower(name(tables, s))).join(t('result.leftOutWhy.sep'));
    const say = (key, words) => t('result.leftOutWhy.' + key, { who: entry.player ?? '', ...words });
    // An item is bound to "melee" as a whole, an ability to one kind of it: a sword user is never offered a stab ability.
    if (b.styles?.length && !b.styles.some((s) => s === w.style || s === w.kind)) return say('style', { only: b.styles.map(style).join(t('result.leftOutWhy.sep')), own: style(w.kind ?? w.style) });
    if (b.elements?.length && w.element && !b.elements.includes(w.element)) return say('element', { only: list(['damageTypeNames'], b.elements), own: list(['damageTypeNames'], [w.element]) });
    if (b.penalty?.length) return say('penalty', { stats: list(['combatStats'], b.penalty) });
    if (b.defenseOnly) return say('defense', { skill: name(['skillNames'], 'defense'), own: style(w.style) });
    if (b.buffs?.length) return say('buffs', { stats: list(['buffTypeNames'], b.buffs) });
    if (b.heal) return say('heal', {});
    if (b.tank?.length) return say('tank', { stats: list(['buffTypeNames'], b.tank) });
    return '—';
}
