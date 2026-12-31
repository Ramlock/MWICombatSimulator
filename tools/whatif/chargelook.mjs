// The loadouts a place where a monster charges is also looked at with in the second look of a run of places (docs/codebase/whatif-places.md, "Where a monster
// charges"): one character's ability gives way to one that ends a charge, cast only while the enemy is charging. Pure: look.mjs runs them, places.mjs ranks by them.
//
// The rules are the loadout search's own (stylefit.mjs abilityPool: style, class, book and skill level; loadoutsearch.mjs's level and cast orders), so what a look
// finds here is something the place's search can reach. The special ability (the auras are among them) stays as it is.
import { playerFit, poolContext, abilityPool, endsCharge, orderPlace } from './stylefit.mjs';
import { openAbilitySlots, firstLookLevel, allowedOrders } from './levers/loadout.mjs';
import { chargingTriggers, effectiveTriggers } from './triggers.mjs';

// Looks per place: this many, or one for each character that can end a charge when they are more. Three at the six tiers of one planet are 72 runs, a quarter of
// what a second look of every place takes.
export const CHARGE_LOOKS = 3;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The order in which a character's abilities give way: an open slot with nothing in it, then by the loadout search's own groups from the last cast up (a filler,
// plain damage, a debuff, damage on several, a damage raiser), then the heals and defences, then a no-cooldown ability. Of equals the later slot first.
const givesWay = (h) => { if (!h) return 9; const p = orderPlace(h); return p.group === 7 ? -2 : p.free ? -1 : p.group; };

// `ability` in place of the one in `slot`: as early in the cast order as the loadout search may put it, the others keeping theirs; where the setup's own order is
// one that search does not use, in the slot itself. The ops of the slots that change.
function swapOps(setup, slot, ability, level, open, pool) {
    const slots = Array.from({ length: open }, (_, i) => i + 1), at = (i) => setup.abilities?.[i]?.abilityHrid ?? null;
    const others = slots.filter((i) => i !== slot && at(i)), hrids = others.map(at);
    const order = allowedOrders([...hrids, ability], pool).filter((o) => same(o.filter((h) => h !== ability), hrids)).sort((a, b) => a.indexOf(ability) - b.indexOf(ability))[0];
    const put = order ? order.map((h) => (h === ability ? { ability, level } : { ability: h, level: Number(setup.abilities[others[hrids.indexOf(h)]].level) })) : slots.map((i) => (i === slot ? { ability, level } : at(i) ? { ability: at(i), level: Number(setup.abilities[i].level) } : null));
    return slots.filter((i) => (put[i - 1]?.ability ?? null) !== at(i)).map((index) => ({ op: 'ability', player: setup.name, index, ability: put[index - 1]?.ability ?? null, ...(put[index - 1] ? { level: put[index - 1].level } : {}) }));
}

// The variants of one character, the first choice first: [{ player, ability, from, level, ops }]. from: the ability that gives way (null: an empty slot), or the
// ability itself when the character holds it and only its trigger changes. swaps: whether an ability may be put in.
function variantsOf(setups, name, { items, monsters, learned, swaps }) {
    const setup = setups.find((s) => s.name === name), open = openAbilitySlots(setup).normals, at = (i) => setup.abilities?.[i]?.abilityHrid ?? null;
    const triggers = (ability) => ({ op: 'trigger', player: name, hrid: ability, triggers: chargingTriggers() });
    const slots = Array.from({ length: open }, (_, i) => i + 1), held = slots.filter((i) => at(i) && endsCharge(at(i)));
    if (held.length) return held.filter((i) => !same(effectiveTriggers(setup, at(i)), chargingTriggers())).map((i) => ({ player: name, ability: at(i), from: at(i), level: Number(setup.abilities[i].level), ops: [triggers(at(i))] }));
    if (!swaps) return [];
    const pool = abilityPool(playerFit(setup, items), poolContext(setups, name, items, { monsters, learned })), can = [...pool.normals, ...pool.fillers].filter(endsCharge);
    const ranked = [...slots].sort((a, b) => givesWay(at(b)) - givesWay(at(a)) || b - a);
    return ranked.flatMap((slot) => can.map((ability) => {
        const level = Math.max(firstLookLevel(setup), Number(learned.find((l) => l.abilityHrid === ability)?.level) || 0);
        return { player: name, ability, from: at(slot), level, ops: [...swapOps(setup, slot, ability, level, open, pool), triggers(ability)] };
    }));
}

// The variants of a party at a place where a monster charges: each character's first, then each one's second, and so on, up to CHARGE_LOOKS.
// setups: the party as the look has it (the home result on). players: the searched ones. learnedOf(name): their learned abilities ([] when not known). reach: what
// the run's ticks can find there (places.mjs chargeReach): 'loadout' any of it, 'triggers' only the trigger of an ability already held.
export function chargeVariants({ setups, players, items, monsters, learnedOf, reach }) {
    const lists = players.map((name) => variantsOf(setups, name, { items, monsters, learned: learnedOf(name) ?? [], swaps: reach === 'loadout' })).filter((l) => l.length), out = [];
    const most = Math.max(CHARGE_LOOKS, lists.length);
    for (let i = 0; out.length < most && lists.some((l) => l[i]); i++) for (const l of lists) if (l[i] && out.length < most) out.push(l[i]);
    return out;
}
