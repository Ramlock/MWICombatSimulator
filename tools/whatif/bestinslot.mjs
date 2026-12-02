// Best in slot, for the enhancement levers: an enhancement step on a worn item that is not best in slot is never offered, whatever the price or the
// character's level (the item would be replaced anyway). The rule bars only enhancing the worn item, never buying a different one.
// An item is not best in slot when each of its skills (`levelRequirements`) is needed by some item of the same slot (`equipmentDetail.type`, main
// hand and two hand counting as one weapon slot) with a strictly higher required level (a tie counts as best), unless it has more of one of the
// drop stats below than every one of those higher items at the top level (the best in slot). `levelRequirements`, not `itemLevel`: a refined item requires more than its base item.

export const DROP_STATS = ['combatDropRate', 'combatDropQuantity', 'combatRareFind'];
// The slots the rule leaves out: their enhancement steps are offered whatever the item.
export const RULE_FREE_SLOTS = new Set(['neck', 'ring', 'earrings', 'charm', 'trinket', 'back']);

const skillsOf = (d) => (d.levelRequirements || []).map((r) => r.skillHrid);
// Main hand and two hand are one weapon slot: either replaces the other.
const slotOf = (d) => (d.type === '/equipment_types/two_hand' ? '/equipment_types/main_hand' : d.type);
const levelOf = (d) => Math.max(0, ...(d.levelRequirements || []).map((r) => r.level));

// { best: true } or { best: false, by: <hrid of an item at the top level> }. items: the item map (hrid -> item detail). Pure.
export function bestInSlot(item, items) {
    const d = item.equipmentDetail, mine = levelOf(d);
    // The higher items: same slot, a strictly higher required level, and needing at least one of this item's skills.
    const higher = Object.values(items).filter((x) => x.equipmentDetail && slotOf(x.equipmentDetail) === slotOf(d) && levelOf(x.equipmentDetail) > mine
        && skillsOf(x.equipmentDetail).some((s) => skillsOf(d).includes(s)));
    if (!skillsOf(d).every((s) => higher.some((x) => skillsOf(x.equipmentDetail).includes(s)))) return { best: true };
    const stat = (x, k) => x.equipmentDetail.combatStats?.[k] ?? 0;
    const top = Math.max(...higher.map((x) => levelOf(x.equipmentDetail))), tops = higher.filter((x) => levelOf(x.equipmentDetail) === top);
    if (DROP_STATS.some((k) => tops.every((t) => stat(item, k) > stat(t, k)))) return { best: true };
    return { best: false, by: tops[0].hrid };
}

// The reason an enhancement step on this worn item is not offered, or null when it is.
export function enhanceBar(item, items) {
    if (!item?.equipmentDetail) return null;
    if (RULE_FREE_SLOTS.has(item.equipmentDetail.type.split('/').pop())) return null;
    const r = bestInSlot(item, items);
    return r.best ? null : `not best in slot: ${items[r.by].name} requires a higher level`;
}
