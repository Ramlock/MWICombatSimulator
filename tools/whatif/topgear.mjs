// The invented setup of the search in level 95 gear: what a player would wear with every slot at one gear level, at one enhancement. Pure: the item map
// comes as an argument, nothing is read or run here. The runs over such setups are gearrun.mjs. Code doc: docs/codebase/whatif-gear.md.
//
// The rule, per slot (level 95 = the highest level a piece asks for; the ★ pieces ask for more, so they are out):
//   weapon                                    the same slot (one hand or two), attack kind and damage type as the weapon worn
//   off-hand                                  only beside a one-hand weapon
//   head, body, legs, feet, hands, back       the pieces that fit the player's style and element (stylefit.mjs misfit)
//     Of the pieces that fit, the one asking the highest level up to 95: a slot with no level 95 piece gets the best one below it. Two at the same
//     level (the two level 95 plates): the one with the most armor for a player whose weapon deals defensive damage (a bulwark), else the most
//     damage of the player's attack kind.
//   neck, earrings, ring                      Philosopher's, +0
//   everything else                           as worn (pouch, charm, trinket, belt, talismans): nothing is added
// Pieces that ask for a skill that is not a combat skill (a crafter's cape) are never picked. A combat level below what the new gear asks for is raised to it.
import { misfit, playerFit } from './stylefit.mjs';

export const GEAR_LEVEL = 95;
const PICKED = ['head', 'body', 'legs', 'feet', 'hands', 'back'];
const JEWELLERY = { neck: '/items/philosophers_necklace', earrings: '/items/philosophers_earrings', ring: '/items/philosophers_ring' };
const COMBAT = new Set(['attack', 'melee', 'defense', 'ranged', 'magic', 'stamina', 'intelligence']);
const short = (h) => String(h ?? '').split('/').pop();
const statsOf = (item) => item?.equipmentDetail?.combatStats ?? {};
const requirementsOf = (item) => (item?.equipmentDetail?.levelRequirements ?? []).map((r) => ({ skill: short(r.skillHrid), level: Number(r.level) }));
export const levelOf = (item) => Math.max(0, ...requirementsOf(item).map((r) => r.level));
const wornIn = (setup, slot) => (setup.player?.equipment ?? []).find((e) => e.itemHrid && e.itemLocationHrid === '/item_locations/' + slot) ?? null;

// The best of `pieces` up to `level`: the highest level asked for, then `score`, then the name (so the pick never depends on the map's order).
const best = (pieces, level, score) => pieces.filter((i) => levelOf(i) <= level && requirementsOf(i).every((r) => COMBAT.has(r.skill)))
    .sort((a, b) => levelOf(b) - levelOf(a) || score(b) - score(a) || (a.hrid < b.hrid ? -1 : 1))[0] ?? null;

// setup: one player's setup (with its name). plus: the enhancement of every piece but the jewellery. Returns { error: 'noWeapon' } for a player with no
// weapon (his style is unknown), else
//   { wears:  [{ slot, item, plus, level, below?, worn? }]   below: under `level`; worn: kept from the player
//     raised: [{ skill, from, to }]
//     ops }   the changes (src/whatif/applyOps.mjs) that turn the setup into the invented one
export function topGear(setup, items, plus, level = GEAR_LEVEL) {
    const weaponSlot = ['main_hand', 'two_hand'].find((s) => wornIn(setup, s));
    if (!weaponSlot) return { error: 'noWeapon' };
    const worn = items[wornIn(setup, weaponSlot).itemHrid], fit = playerFit(setup, items);
    const all = Object.values(items).filter((i) => i.equipmentDetail);
    const inSlot = (slot) => all.filter((i) => short(i.equipmentDetail.type) === slot);
    const ownDamage = (i) => Number(statsOf(i)[fit.kind + 'Damage'] ?? 0), armor = (i) => Number(statsOf(i).armor ?? 0);
    const score = statsOf(worn).defensiveDamage > 0 ? armor : ownDamage;
    const same = (i, stat) => short(stat(statsOf(i))) === short(stat(statsOf(worn)));
    const picks = { [weaponSlot]: best(inSlot(weaponSlot).filter((i) => same(i, (s) => s.combatStyleHrids?.[0]) && same(i, (s) => s.damageType)), level, ownDamage) };
    for (const slot of [...(weaponSlot === 'main_hand' ? ['off_hand'] : []), ...PICKED]) picks[slot] = best(inSlot(slot).filter((i) => misfit(i, fit) === null), level, score);

    const wears = [], ops = [], needs = new Map(), player = setup.name;
    const put = (slot, item, at) => {
        wears.push({ slot, item: item.hrid, plus: at, level: levelOf(item), ...(slot in picks && levelOf(item) < level ? { below: true } : {}) });
        ops.push({ op: 'equip', player, slot, item: item.hrid, level: at });
        for (const r of requirementsOf(item)) needs.set(r.skill, Math.max(needs.get(r.skill) ?? 0, r.level));
    };
    for (const [slot, item] of Object.entries(picks)) if (item) put(slot, item, plus);
    for (const [slot, hrid] of Object.entries(JEWELLERY)) if (items[hrid]) put(slot, items[hrid], 0);
    const placed = new Set(wears.map((w) => w.slot));
    for (const e of setup.player.equipment) {
        const slot = short(e.itemLocationHrid);
        if (e.itemHrid && !placed.has(slot)) wears.push({ slot, item: e.itemHrid, plus: Number(e.enhancementLevel ?? 0), level: levelOf(items[e.itemHrid]), worn: true });
    }
    const raised = [];
    for (const [skill, to] of needs) {
        const from = Number(setup.player[skill + 'Level'] ?? 1);
        if (from >= to) continue;
        raised.push({ skill, from, to });
        ops.push({ op: 'level', player, skill, delta: to - from });
    }
    return { wears, raised, ops };
}
