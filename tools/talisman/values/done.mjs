// When a measurement may stop early for a player who already wears a talisman belt: once no more runs could change the answer "done" (or "wait", with every slot
// empty). Pure. Code doc: docs/codebase/talisman-planner.md, "The rounds and the early stop".
//
// The check leans against "done", as settledWait (wait.mjs) leans against "wait": for each slot, the lines on its own talisman count at the bottom of their 99 %
// range and every other line at the top of its own, all at once. When even so no step on any talisman, and no bigger belt, pays back within the limit, the answer
// is settled. Close to the plan's own value and not a proven bound, since the lines past the best unique one count at their group's mean.
import { marketPrices, planItems } from '../rollplan/market.mjs';
import { beltNow, othersFor } from '../plan/answer.mjs';
import { makeSlotPlanner } from '../plan/slot.mjs';
import { beltsOf } from './wait.mjs';
import { lineValues } from './lines.mjs';

let planner = null; // its state space is kept between rounds

// { settled, slots: [{ slot, most }], belts: [{ item, slots, cost, most }] }: `most` is what a step on that slot, or that bigger belt, could be worth beyond the
// talisman as it is; settled when no slot's is above 0 and no belt's reaches its cost. The first that may pay ends the check.
export function settledDone(values, { rules, items, table, actions }, { limit, gain, market, belt, talismans }) {
    if (planner?.rules !== rules) planner = { rules, plan: makeSlotPlanner(rules) };
    const { plan } = planner, prices = marketPrices(market, planItems(rules), actions), belts = beltsOf(items), worn = belts.find((b) => b.item === belt);
    const read = (power, count) => lineValues(values, rules, { power, gain, count, table }).v, most = read(worn.power, 'most'), least = read(worn.power, 'least');
    const have = Array.from({ length: worn.slots }, (_, i) => talismans[i] ?? null), out = { settled: false, slots: [], belts: [] };
    for (const [i, t] of have.entries()) {
        const at = t ? { ...most, ...Object.fromEntries(t.lines.map((l) => [l.id, least[l.id]])) } : most;
        const n = plan.slot({ values: at, prices, limit, others: othersFor(have, i) }).next(t), gain = Math.round(n.value - n.stop);
        out.slots.push({ slot: i, most: gain });
        if (gain > 0) return out;
    }
    const held = have.filter(Boolean), now = beltNow(most, have).profit;
    for (const b of belts) {
        if (b.item === belt || b.slots < worn.slots || b.power <= worn.power) continue;
        let cost; try { cost = marketPrices(market, [b.item], actions)[b.item]; } catch { continue; } // nobody can buy it now
        const top = read(b.power, 'most'), extra = b.slots - worn.slots;
        const add = limit * (beltNow(top, have).profit - now) + (extra ? extra * plan.slot({ values: top, prices, limit, others: held }).createValue : 0);
        out.belts.push({ item: b.item, slots: b.slots, cost, most: Math.round(add) });
        if (add >= cost) return out;
    }
    return { ...out, settled: true };
}
