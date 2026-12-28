// The Talisman planner's answer: wait (and at which prices to look again), the next step, keep or refuse a roll that waits, or done. It reads what each line is
// worth to the player (values/lines.mjs), the market, the payback limit and the talismans the player has; it runs no simulation. Pure: no file, no process.
// Code doc: docs/codebase/talisman-planner.md, "The answer".
//
// A plan is worth limit x profit per day - Coin spent, the belt's own price included when it has to be bought: above 0, it pays back within the limit.
// Each talisman is planned with the others as they are now. An empty slot after another empty one plans without the lines the first is likely to take: the three
// best plain ones and the best unique one. All Coin is taken as on hand; savings only say when the next step can be paid.
import { marketPrices, planItems } from '../rollplan/market.mjs';
import { beltsOf } from '../values/wait.mjs';
import { lineValues, marginOf } from '../values/lines.mjs';
import { makeSlotPlanner } from './slot.mjs';

const ROUGH = 1e-5; // the solve's tolerance for paybacks and start prices, which come from the plan's own Coin and profit
export const LONGEST = 3650; // days: a payback past this is given as null, "more than ten years"
const WATCHED = ['/items/basic_talisman_core', '/items/reshaping_orb']; // beside the belt: what most of a first plan's Coin goes to

// The lines the other slots hold, as slot i sees them: a line slot i has at a better grade (or the same one, on the first of two) is its own, not the other's.
export function othersFor(talismans, i) {
    const mine = new Map((talismans[i]?.lines ?? []).map((l) => [l.id, l.grade]));
    return talismans.map((t, j) => (j === i || !t ? null : { lines: t.lines.filter((l) => !(mine.get(l.id) > l.grade || (mine.get(l.id) === l.grade && i < j))) })).filter(Boolean);
}
// When savings and Coin per day pay a price: 0 now, null never, undefined when the savings are not known.
export const daysToPay = (price, savings, coinPerDay) => (savings === undefined || savings === null ? undefined : savings >= price ? 0 : coinPerDay > 0 ? Math.ceil((price - savings) / coinPerDay) : null);
// What a belt's talismans earn, a line held twice counted once at its best grade: { profit, mix } (mix as marginOf reads it).
export function beltNow(values, talismans) {
    const best = new Map();
    for (const t of talismans) for (const l of t?.lines ?? []) best.set(l.id, Math.max(best.get(l.id) ?? 0, l.grade));
    const mix = {};
    let profit = 0;
    for (const [id, g] of best) if (values[id]?.[g - 1] > 0) { profit += values[id][g - 1]; mix[id] = [0, 0, 0, 0, 0, 0]; mix[id][g - 1] = 1; }
    return { profit, mix };
}

// ctx: { rules, items (itemDetailMap), actions (actionDetailMap), table (levelExperienceTable) }. One answerer keeps the state space between questions.
export function createAnswerer({ rules, items, actions, table }) {
    const planner = makeSlotPlanner(rules), belts = beltsOf(items);

    // ask: { values (a measurement, lines.mjs), market (marketplace.json), limit (days), gain: 'own' | 'party', belt (item worn, or null),
    //        talismans: [{ lines: [{ id, grade }], lock, pending?: [{ id, grade }] } | null] (by slot), savings?, coinPerDay?,
    //        lineWorth? (instead of a measurement: Talisman Power -> what each line is worth; the margins are then 0) }
    function open(ask) {
        const { values, market, limit, gain } = ask;
        if (!(limit > 0)) throw new Error('limit: the payback limit, in days');
        const prices = marketPrices(market, planItems(rules), actions);
        const priceOf = (item) => { try { return marketPrices(market, [item], actions)[item]; } catch { return null; } };
        const known = new Map();
        const at = (power) => { if (!known.has(power)) known.set(power, ask.lineWorth ? ask.lineWorth(power) : lineValues(values, rules, { power, gain, table }).v); return known.get(power); };
        const margin = (power, mix) => (ask.lineWorth ? 0 : marginOf(values, rules, { power, gain, table }, mix));
        const worn = ask.belt ? belts.find((b) => b.item === ask.belt) ?? null : null;
        if (ask.belt && !worn) throw new Error('not a talisman belt: ' + ask.belt);

        // The lines the first k empty slots are likely to take, of those still worth something.
        const taken = (own, k) => {
            const top = (unique, n) => rules.mods.filter((m) => m.unique === unique && own[m.id].at(-1) > 0).sort((a, b) => own[b.id].at(-1) - own[a.id].at(-1)).slice(0, n).map((m) => m.id);
            return new Set([...top(false, (rules.maxLines - 1) * k), ...top(true, k)]);
        };
        // `count` empty slots of a belt of this power beside `others`, one after another; the first that no talisman pays back ends it.
        function emptySlots(power, count, { others = [], days = limit, at: pr = prices, tol } = {}) {
            const out = [], first = planner.slot({ values: at(power), prices: pr, limit: days, others, tol });
            for (let k = 0; k < count; k++) {
                const s = k ? planner.slot({ values: at(power), prices: pr, limit: days, others, tol, gone: taken(first.values, k) }) : first;
                out.push(s);
                if (!(s.createValue > 0)) break;
            }
            return out;
        }

        // ---- a player with no belt ----
        // The best plan on belt b at `days` a Coin of profit: { cost, profit, mix, value, cheap? (its Coin with the watched prices at 0) }.
        function planFor(b, days, { at: pr = prices, belt = b.cost, free = null } = {}) {
            const o = { cost: belt, rest: 0, profit: 0, mix: {}, uses: {} };
            for (const s of emptySlots(b.power, b.slots, { days, at: pr, tol: days === limit ? undefined : ROUGH })) {
                const e = s.expected(null);
                o.cost += e.cost; o.profit += e.profit;
                if (free && e.cost) o.rest += s.expected(null, free).cost;
                for (const [m, n] of Object.entries(e.uses)) o.uses[m] = (o.uses[m] ?? 0) + n;
                for (const [id, c] of Object.entries(e.lines)) c.forEach((x, g) => { (o.mix[id] ??= [0, 0, 0, 0, 0, 0])[g] += x; });
            }
            o.value = days * o.profit - o.cost;
            return o;
        }
        const priced = belts.map((b) => ({ ...b, cost: priceOf(b.item) })).filter((b) => b.cost !== null);
        // The shortest payback of a belt, its price included: { item, slots, days (null: more than ten years), margin (99 %), cost, profit, profitMargin, uses }.
        // Any plan's Coin / profit per day is at least the shortest payback, and the plan that is best at that many days comes closer: a few steps get there, each
        // error about the square of the one before. from: a guess to start at.
        function payback(b, { belt = b.cost, from = LONGEST } = {}) {
            let days = Math.min(from, LONGEST), p = null;
            for (let i = 0; i < 12; i++) {
                const x = planFor(b, days, { belt });
                if (!(x.profit > 0)) { if (p) break; if (days >= LONGEST) return { item: b.item, slots: b.slots, days: null }; days = Math.min(LONGEST, days * 4); continue; } // at the payback of a free belt the plan is worth exactly nothing
                p = x;
                const next = p.cost / p.profit, near = Math.abs(next / days - 1) < 0.02;
                days = next;
                if (near) break;
            }
            if (days >= LONGEST) return { item: b.item, slots: b.slots, days: null };
            const half = margin(b.power, p.mix);
            return { item: b.item, slots: b.slots, days, margin: (days * half) / p.profit, cost: p.cost, profit: p.profit, profitMargin: half, uses: p.uses };
        }
        // The share of today's price at which belt b pays back in `days`, the watched items (the belt, the Basic core and the Reshaping Orb) all falling together and
        // every other price as today: { share (1: it already does), relative (its 99 % margin as a share of it, first order: the plan held fixed) }. What the best plan
        // is worth falls with the prices along a convex line, so its own slope leads there.
        const watched = (b) => [b.item, ...WATCHED];
        function startShare(b, days, from) {
            const scaled = (x) => ({ ...prices, ...Object.fromEntries(WATCHED.map((i) => [i, prices[i] * x])) }), free = scaled(0);
            let x = Math.min(1, from), last = null; // null: no line is worth anything
            for (let i = 0; i < 20; i++) {
                const p = planFor(b, days, { at: scaled(x), belt: b.cost * x, free });
                if (!(p.profit > 0)) { x /= 2; continue; }
                const moving = p.cost - p.rest, next = Math.min(1, x + (p.value * x) / moving); // moving: the Coin that goes with x
                last = { share: next, relative: (days * margin(b.power, p.mix)) / moving };
                if (x >= 1 && p.value >= 0) return last;
                if (Math.abs(next / x - 1) < 0.002) return last;
                x = next;
            }
            return last;
        }

        // ---- a player with a belt ----
        const have = Array.from({ length: worn?.slots ?? 0 }, (_, i) => ask.talismans?.[i] ?? null);
        const slots = [];
        function slotAt(i) {
            if (slots[i]) return slots[i];
            const others = othersFor(have, i), before = have.slice(0, i).filter((t) => !t).length, values = at(worn.power);
            const plain = planner.slot({ values, prices, limit, others, gone: have[i] ? undefined : before ? taken(planner.slot({ values, prices, limit, others }).values, before) : undefined });
            return (slots[i] = plain);
        }
        const itemOf = (action, t) => (action === 'create' ? rules.create : action === 'upgrade' ? rules.upgrade[t.lines.length + 1] : action === 'bind' ? rules.bind : rules.orbs[action] ? { item: rules.orbs[action].item, count: 1 } : null);
        const inDays = (price) => { const d = daysToPay(price, ask.savings, ask.coinPerDay); return d === undefined ? {} : { inDays: d }; };
        const step = (action, price, item, more = {}) => ({ action, ...(item ?? {}), price, ...inDays(price), ...more });
        // One slot's card. t: the talisman to plan from (after a kept roll, the kept one).
        function card(i) {
            const s = slotAt(i), held = have[i], roll = held?.pending ? s.keep(held, held.pending) : null;
            const t = roll?.keep ? { lines: held.pending, lock: held.lock >= 0 ? held.pending.findIndex((l) => l.id === held.lines[held.lock].id) : -1 } : held;
            const n = s.next(t), e = s.expected(t), now = t ? { profit: s.real(t) } : { profit: 0 };
            const lines = {}; for (const l of t?.lines ?? []) if (s.values[l.id]?.[l.grade - 1] > 0) (lines[l.id] = [0, 0, 0, 0, 0, 0])[l.grade - 1] = 1;
            now.margin = margin(worn.power, lines);
            return {
                slot: i, talisman: t, now, action: n.action, ...(n.bind !== undefined ? { bind: n.bind } : {}), ...(n.focus ? { focus: n.focus } : {}), price: n.price, item: itemOf(n.action, t),
                cost: e.cost, profit: e.profit, profitMargin: margin(worn.power, e.lines), after: s.after(t),
                wanted: Object.keys(s.values).filter((id) => s.values[id].some((v) => v > 0)), // the lines worth something on this slot
                ...(roll ? { roll: { keep: roll.keep, lines: held.pending, by: roll.kept.value - roll.refused.value } } : {}),
            };
        }
        // What a bigger belt adds within the limit, before its price: the lines held scale with its Talisman Power, and its extra slots can be filled.
        let bigger = null;
        const biggerBelts = () => (bigger ??= workOutBigger());
        function workOutBigger() {
            const now = beltNow(at(worn.power), have).profit;
            return priced.filter((b) => b.item !== worn.item && b.slots >= worn.slots && b.power > worn.power).map((b) => {
                const extra = b.slots - worn.slots, more = extra ? emptySlots(b.power, extra, { others: have.filter(Boolean) }).reduce((a, s) => a + s.createValue, 0) : 0;
                return { item: b.item, slots: b.slots, price: b.cost, start: Math.max(0, limit * (beltNow(at(b.power), have).profit - now) + more) };
            });
        }
        // The next things worth buying, nearest first: { item, count, today, start, why: { kind: 'line' | 'orb' | 'belt' | 'talisman', slot?, line?, slots? } }, one price at a
        // time with every other as today; one row an item (the nearest).
        function lookAgain(bigger) {
            const rows = bigger.map((b) => ({ item: b.item, count: 1, today: b.price, start: b.start, why: { kind: 'belt', slots: b.slots } }));
            have.forEach((t, i) => { for (const m of slotAt(i).startPrices(t)) { const it = itemOf(m.move, t); rows.push({ item: it.item, count: it.count, today: m.price, start: m.start, why: { kind: m.move === 'upgrade' ? 'line' : m.move === 'create' ? 'talisman' : 'orb', slot: i, ...(m.line ? { line: m.line } : {}) } }); } });
            const seen = new Set();
            return rows.filter((r) => r.start > 0).sort((a, b) => b.start / b.today - a.start / a.today).filter((r) => !seen.has(r.item) && seen.add(r.item));
        }

        // ---- the answer ----
        // The answer band alone: { kind: 'wait' | 'step' | 'keep' | 'done', step?, slots?, earns? }. The rest (paybacks, watch) takes longer and is asked for apart.
        function answer() {
            if (!worn) {
                if (!priced.length) throw new Error('no price for any talisman belt in the market snapshot');
                const plans = priced.map((b) => ({ b, p: planFor(b, limit) })), best = plans.reduce((a, x) => (x.p.value > a.p.value ? x : a));
                if (!(best.p.value > 0)) return { kind: 'wait' };
                return { kind: 'step', step: step('belt', best.b.cost, { item: best.b.item, count: 1 }, { slots: best.b.slots }), plan: { cost: best.p.cost, profit: best.p.profit, profitMargin: margin(best.b.power, best.p.mix) } };
            }
            const cards = have.map((_, i) => card(i)), active = (c) => !['stop', 'leave empty'].includes(c.action);
            const now = beltNow(at(worn.power), have), earns = { profit: now.profit, margin: margin(worn.power, now.mix) };
            const rolled = cards.find((c) => c.roll);
            if (rolled) return { kind: 'keep', keep: rolled.roll.keep, slot: rolled.slot, slots: cards, earns };
            const first = cards.find((c) => c.action === 'create') ?? cards.find(active); // every empty slot first, then one by one
            if (first) return { kind: 'step', step: step(first.action, first.price, first.item, { slot: first.slot }), slots: cards, earns };
            const buy = biggerNow();
            if (buy) return { kind: 'step', step: step('belt', buy.price, { item: buy.item, count: 1 }, { slots: buy.slots }), slots: cards, earns };
            return { kind: have.some(Boolean) ? 'done' : 'wait', slots: cards, earns, again: lookAgain(biggerBelts()) };
        }
        // The bigger belt that already pays back within the limit though a slot still has a step, or null: { item, slots, price, start }. `answer` names a bigger belt only
        // once the talismans on this one are done.
        const biggerNow = () => (worn ? biggerBelts().filter((b) => b.start > b.price).sort((a, b) => b.start - b.price - (a.start - a.price))[0] ?? null : null);
        // For "wait" with no belt: every belt's shortest payback, smallest belt first.
        const paybacks = () => priced.reduce((out, b) => [...out, payback(b, { from: out.at(-1)?.days ? out.at(-1).days * 1.3 : undefined })], []);
        // For "wait" with no belt: the prices to watch, for the belt that pays back soonest (the smallest when none does in ten years). days: the limits to give
        // start prices for. { belt, free (days with the belt for nothing, or null), rows: [{ item, today, start: [one for each of days] }], share: [..],
        // relative: [the start prices' 99 % margin, as a share of them] }, or null when no line is worth anything.
        function watch(days, back = paybacks()) {
            const soonest = back.filter((x) => x.days !== null).sort((a, b) => a.days - b.days)[0];
            const b = soonest ? priced.find((x) => x.item === soonest.item) : priced[0], start = days.map((d) => startShare(b, d, (0.85 * d) / (soonest?.days ?? LONGEST))), share = start.map((x) => x?.share);
            if (start.some((x) => !x)) return null;
            return { belt: b.item, days, share, relative: start.map((x) => x.relative), free: payback(b, { belt: 0, from: soonest?.days }).days, rows: watched(b).map((item) => ({ item, today: item === b.item ? b.cost : prices[item], start: share.map((x) => x * (item === b.item ? b.cost : prices[item])) })) };
        }
        return { answer, biggerNow, paybacks, payback, watch, planFor, belts: priced, prices };
    }
    return { open };
}
