// When the runs of a line-value measurement may stop early: once no more of them could change the answer "wait". Pure apart from the game's records, which
// the caller passes in. Code doc: docs/codebase/talisman-planner.md, "The early stop".
//
// The check leans against "wait": every line counts at the top of its 99 % range at once (lineValues, count 'most'), the unproven lines too; and a belt of n
// slots counts as n times its best slot, though a later slot has fewer lines left. When even so no belt pays back within the limit, the answer is taken as
// "wait". It is close to the plan's own value and not a proven bound, since a line counts at its group's mean. A plan pays back within L days when L x its profit per day is more than the Coin it takes.
import { makeClasses } from '../rollplan/collapse.mjs';
import { buildModel, solveValues, movePrices } from '../rollplan/solver.mjs';
import { marketPrices, planItems } from '../rollplan/market.mjs';
import { lineValues } from './lines.mjs';

// The talisman belts of the game: [{ item, slots, power }], smallest first, unenhanced. items: itemDetailMap.
export const beltsOf = (items) => Object.values(items)
    .filter((i) => i.equipmentDetail?.combatStats?.talismanSlots > 0)
    .map((i) => ({ item: i.hrid, slots: i.equipmentDetail.combatStats.talismanSlots, power: i.equipmentDetail.combatStats.talismanPower ?? 0 }))
    .sort((a, b) => a.slots - b.slots);

// The belt a setup wears, or null.
export const beltWorn = (setup, items) => beltsOf(items).find((b) => setup.player.equipment?.some((e) => e.itemHrid === b.item)) ?? null;

// Why this measurement can never stop early (it then runs in full), or null. decision: { limit (days), gain, market (marketplace.json), talismans? }.
// A player who has a belt may own talismans that one more orb improves: settledDone (done.mjs) checks that, and needs to be told them.
export function noEarlyStop(decision, setup, items) {
    if (!decision) return 'no limit';
    if (beltWorn(setup, items) && !decision.talismans) return 'belt';
    return null;
}

// The state space is most of a check's time and does not depend on what a group is worth, only on the groups' sizes and draw weights: the last one is kept.
let kept = null;
function modelFor(rules, cls) {
    const key = JSON.stringify([cls.classes.map((c) => [c.m, c.wPerType, c.unique]), cls.focusOptions]);
    if (kept?.rules !== rules || kept.key !== key) kept = { rules, key, model: buildModel(rules, cls) };
    return kept.model;
}

// { settled, belts: [{ item, slots, cost, most }] }: `most` is the most a belt's talismans could earn within the limit beyond what they cost, `cost` the belt's
// own price (a belt with none is left out); settled when no `most` reaches its `cost`. The belts go smallest first, and the first one that may pay ends the
// check (it is the last of the list): the others cannot change the answer, and a solve takes seconds.
export function settledWait(values, { rules, items, table, actions }, { limit, gain, market }) {
    const mp = movePrices(rules, marketPrices(market, planItems(rules), actions));
    // A belt nobody sells and nobody can craft at this market cannot be bought now, so it cannot end the wait.
    const costOf = (item) => { try { return marketPrices(market, [item], actions)[item]; } catch { return null; } };
    const belts = beltsOf(items).map((b) => ({ ...b, cost: costOf(b.item) })).filter((b) => b.cost !== null);
    if (!belts.length) throw new Error('no price for any talisman belt in the market snapshot');
    const at = belts.map((b) => lineValues(values, rules, { power: b.power, gain, count: 'most', table }).v);
    // One state space for every belt: the lines keep their groups, only what a group is worth moves with the belt's power.
    const cls = makeClasses(rules, at[at.length - 1], null, { tiers: 2, uniques: 1 }), model = modelFor(rules, cls);
    const out = [];
    for (const [i, b] of belts.entries()) {
        // Every line at its group's mean, the unique ones past the best too (the second group), which the plan itself would tell apart.
        const worth = cls.classes.map((c, k) => (k < 1 || !c.m ? null : rules.mods[0].gradeValues.map((_, g) => c.members.reduce((a, id) => a + at[i][id][g], 0) / c.m)));
        const stop = Float64Array.from({ length: model.nS }, (_, s) => limit * model.kinds[s].reduce((a, kd) => a + (worth[model.classOfKind(kd)]?.[model.gradeOfKind(kd) - 1] ?? 0), 0));
        const best = Math.max(0, solveValues(model, mp, limit, { stop }).keyV[model.createKey]);
        out.push({ item: b.item, slots: b.slots, cost: b.cost, most: Math.round(b.slots * best) });
        if (out.at(-1).most >= b.cost) return { settled: false, belts: out };
    }
    return { settled: true, belts: out };
}
