// Best in slot, for the enhancement levers: an enhancement step on a worn item that is not best in slot is never offered, whatever the price or the
// character's level (the item would be replaced anyway). The rule bars only enhancing the worn item, never buying a different one.
// An item is best in slot when, among the items of the same slot (`equipmentDetail.type`, main hand and two hand counting as one weapon slot) with the same requirement (the same skills in
// `levelRequirements`), no item has a strictly higher required level (a tie counts), or when it has more of one of the drop stats below than
// every item at that top level. `levelRequirements`, not `itemLevel`: a refined item requires more than its base item.

export const DROP_STATS = ['combatDropRate', 'combatDropQuantity', 'combatRareFind'];
// The slots the rule leaves out: their enhancement steps are offered whatever the item.
export const RULE_FREE_SLOTS = new Set(['neck', 'ring', 'earrings', 'charm', 'trinket', 'back']);

// What "the same requirement" means: the exact same set of skills (an item that requires two compares only with items that require both).
export const sameRequirement = (a, b) => skillsOf(a) === skillsOf(b);
const skillsOf = (d) => (d.levelRequirements || []).map((r) => r.skillHrid).sort().join('+');
// Main hand and two hand are one weapon slot: either replaces the other.
const slotOf = (d) => (d.type === '/equipment_types/two_hand' ? '/equipment_types/main_hand' : d.type);
const levelOf = (d) => Math.max(0, ...(d.levelRequirements || []).map((r) => r.level));

// { best: true } or { best: false, by: <hrid of an item at the top level> }. items: the item map (hrid -> item detail). Pure.
export function bestInSlot(item, items) {
    const d = item.equipmentDetail, mine = levelOf(d);
    const peers = Object.values(items).filter((x) => x.equipmentDetail && slotOf(x.equipmentDetail) === slotOf(d) && sameRequirement(x.equipmentDetail, d));
    const top = Math.max(...peers.map((x) => levelOf(x.equipmentDetail)));
    if (mine >= top) return { best: true };
    const tops = peers.filter((x) => levelOf(x.equipmentDetail) === top);
    const stat = (x, k) => x.equipmentDetail.combatStats?.[k] ?? 0;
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
