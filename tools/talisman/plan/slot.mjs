// One talisman slot planned with the other slots as they are now: what to do next with the talisman on it, what a roll may bring and what to do then, keep or
// refuse, and what the plan costs and earns from here. Pure: no file, no process. Code doc: docs/codebase/talisman-planner.md, "The answer".
//
// It solves the roll planner's own model (rollplan/solver.mjs): two groups of plain lines, the best unique line, the other unique lines at their mean. The value
// of a state is limit x profit per day - Coin spent, so a plan above 0 pays back within `limit` days. Two things the groups leave out are put back for the
// talisman in hand: a line another slot holds counts only for what it adds over that copy (the best copy on the belt counts), and a line the next move keeps
// counts at its own worth and not at its group's mean.
import { makeClasses, FIRST_KEPT } from '../rollplan/collapse.mjs';
import { buildModel, solveValues, propagate, movePrices, MOVE, MOVE_NAME } from '../rollplan/solver.mjs';
import { collapsedIndex, classIn } from '../rollplan/rollout.mjs';

// What each line adds on this slot, given the talismans on the others: { <line>: [Coin per day at G1..G6] }.
export function addedValues(values, others = []) {
    const held = new Map();
    for (const t of others) for (const l of t?.lines ?? []) held.set(l.id, Math.max(held.get(l.id) ?? 0, l.grade));
    return Object.fromEntries(Object.entries(values).map(([id, v]) => [id, held.has(id) ? v.map((x) => Math.max(0, x - v[held.get(id) - 1])) : v]));
}

// The state space is most of a first answer's time. It depends only on how many lines of each group a talisman can hold, so the last few are kept, and only the
// draw odds are worked out again when the groups' sizes move.
// A solved slot is kept too (it answers for any talisman, and nothing asked of it changes it): a roll that waits, or is refused, moves no other slot, so its answer comes at once.
const SHAPES = 3, ODDS = 4, SOLVED = 8;
export function makeSlotPlanner(rules) {
    const shapes = new Map(); // shape -> { base, odds: Map(odds -> model) }, the last used at the end
    const solved = new Map(); // what a slot is solved from -> the slot, the last used at the end
    const latest = (map, key, make, most) => { const x = map.get(key) ?? make(); map.delete(key); map.set(key, x); if (map.size > most) map.delete(map.keys().next().value); return x; };
    const modelFor = (cls) => {
        const shape = JSON.stringify([cls.classes.map((c) => [c.unique, Math.min(rules.maxLines, c.m)]), cls.focusOptions]);
        const odds = JSON.stringify(cls.classes.map((c) => [c.m, c.wPerType]));
        const kept = latest(shapes, shape, () => { const base = buildModel(rules, cls); return { base, odds: new Map([[odds, base]]) }; }, SHAPES);
        return latest(kept.odds, odds, () => kept.base.reweigh(cls.classes), ODDS);
    };

    // values: what each line is worth on this belt (values/lines.mjs lineValues().v). prices: { itemHrid: Coin }. limit: days. others: the other slots' talismans.
    // gone: lines another slot is about to take (the empty slots before this one), worth nothing here.
    // tol: how exact the solve is, as a share of the largest value.
    function slot({ values, prices, limit, others = [], gone = new Set(), tol = 1e-7 }) {
        const own = addedValues(values, others);
        for (const id of gone) own[id] = own[id].map(() => 0);
        const mp = movePrices(rules, prices);
        return latest(solved, JSON.stringify([own, mp, limit, tol]), () => solve(own, mp, limit, tol), SOLVED);
    }
    function solve(own, mp, limit, tol) {
        const cls = makeClasses(rules, own, null, { tiers: 2, uniques: 1 }), model = modelFor(cls);
        const G = rules.maxGrade, worthOf = (id, g) => own[id]?.[g - 1] ?? 0;
        const worth = cls.classes.map((c, k) => Array.from({ length: G }, (_, g) => (k < 1 || !c.m ? 0 : c.members.reduce((a, id) => a + own[id][g], 0) / c.m)));
        const profit = Float64Array.from({ length: model.nS }, (_, s) => model.kinds[s].reduce((a, kd) => a + worth[model.classOfKind(kd)][model.gradeOfKind(kd) - 1], 0));
        const sol = solveValues(model, mp, limit, { stop: profit.map((x) => limit * x), tol }), { V } = sol;
        const createValue = Math.max(0, sol.keyV[model.createKey]);
        const stateOf = (t) => collapsedIndex(model, cls, t), real = (t) => t.lines.reduce((a, l) => a + worthOf(l.id, l.grade), 0);
        const excess = (l) => worthOf(l.id, l.grade) - worth[classIn(cls, l.id)][l.grade - 1]; // what a line is worth beyond its group's mean

        // v = -c + E[max(v, value of what comes)]: what using a reroll until something better comes is worth.
        const fixed = (outs, c, val) => {
            let v = -Infinity;
            for (let i = 0; i < 200; i++) {
                let e = 0, stay = 0;
                for (const o of outs) { const x = val(o.s); if (x > v) e += o.p * x; else { e += o.p * v; stay += o.p; } }
                if (v === -Infinity) { v = e - c; continue; }
                const g = e - c - v;
                if (g <= 1e-9 * Math.max(1, Math.abs(v))) break;
                v += g / Math.max(1e-12, 1 - stay);
            }
            return v;
        };
        const listOf = (k) => Array.from(model.keyLists[k].idx, (s, i) => ({ s, p: model.keyLists[k].p[i] }));
        const rowOf = (t, s) => { const out = []; for (let j = t.off[s]; j < t.off[s + 1]; j++) out.push({ s: t.a[j], p: t.b[j] }); return out; };

        // Every move talisman t can take: { move, price, value (of going on with it until something better comes), grouped (the same with every line at its group's
        // mean), outs: [{ s, p }], val (what a result is worth), arg }. What the lines it keeps are worth beyond their group's mean counts where they stay: on a locked
        // line always, on the others when the plan stops at the result. Being able to refuse a roll is not in `value`: next() compares it with keeping t as it is.
        function movesOf(t) {
            const s = stateOf(t), n = t.lines.length, u = n - (t.lock >= 0 ? 1 : 0), out = [];
            const add = (m, price, outs, keep, { lock = t.lock, once = false, arg = -1 } = {}) => {
                if (!outs.length) return;
                const firm = lock >= 0 ? limit * excess(t.lines[lock]) : 0, loose = limit * t.lines.reduce((a, l, i) => a + (i === lock ? 0 : keep * excess(l)), 0);
                const val = (o) => firm + (sol.move[o] === MOVE.STOP ? V[o] + loose : Math.max(V[o], limit * profit[o] + loose)), plain = (o) => V[o];
                const worthIt = (f) => (once ? outs.reduce((a, o) => a + o.p * f(o.s), 0) - price : fixed(outs, price, f));
                out.push({ move: MOVE_NAME[m], price, value: worthIt(val), grouped: worthIt(plain), outs, val, once, arg });
            };
            if (n < rules.maxLines) add(MOVE.UPGRADE, mp.upgrade[n + 1], rowOf(model.upg, s), 1, { once: true });
            if (t.lock >= 0) add(MOVE.UNLOCK, 0, [{ s: model.unlockT[s], p: 1 }], 1, { lock: -1, once: true, arg: model.unlockT[s] });
            for (let i = 0; i < n; i++) if (i !== t.lock) add(MOVE.BIND, mp.bind, [{ s: stateOf({ lines: t.lines, lock: i }), p: 1 }], 1, { lock: i, once: true, arg: i });
            const key = (k, m, price) => { if (k >= 0) add(m, price, listOf(k), 0, { arg: k }); };
            key(model.reshK[s], MOVE.RESHAPING, mp.reshaping);
            key(model.refK[s], MOVE.REFORGING, mp.reforging);
            for (let f = 0; f < model.nF; f++) key(model.focK[s * model.nF + f], MOVE.FOCUS, mp.focus);
            add(MOVE.MUTATION, mp.mutation, rowOf(model.mut, s).flatMap(({ s: k, p }) => listOf(k).map((o) => ({ s: o.s, p: o.p * p }))), (u - rules.orbs.mutation.lineCount) / u);
            add(MOVE.ATTUNEMENT, mp.attunement, rowOf(model.att, s), 1);
            add(MOVE.EXCHANGE, mp.exchange, rowOf(model.exc, s), 1);
            add(MOVE.CREATE, mp.create, listOf(model.createKey), 0, { lock: -1, arg: model.createKey });
            return out;
        }
        const memo = new Map();
        // The best thing to do with t (null: the slot is empty): { action, value, stop (what t is worth as it is), price, bind?, focus?, best (the best move there is) }.
        // Its action is 'stop' when no move is worth its Coin, 'leave empty' for an empty slot that no talisman pays back.
        function next(t) {
            if (!t) return createValue > 0 ? { action: 'create', value: createValue, stop: 0, price: mp.create } : { action: 'leave empty', value: 0, stop: 0, price: 0 };
            const k = JSON.stringify([t.lines.map((l) => [l.id, l.grade]), t.lock]);
            if (memo.has(k)) return memo.get(k);
            const stop = limit * real(t), best = movesOf(t).reduce((a, b) => (b.value > a.value ? b : a)), go = best.value > stop + 1e-6 * Math.max(1, stop);
            const r = { action: go ? best.move : 'stop', value: go ? best.value : stop, stop, price: go ? best.price : 0, best };
            if (go && best.move === 'bind') r.bind = best.arg;
            if (go && best.move === 'focus') r.focus = cls.focusOptions[model.keyFocus[best.arg]].flatMap((c) => cls.classes[c].members);
            if (memo.size >= 16) memo.delete(memo.keys().next().value); // each holds every result of its moves
            memo.set(k, r);
            return r;
        }

        // The Coin and the profit per day the plan expects from t on, and what it ends on as { <line>: [expected copies at G1..G6] } (for the margin, values/lines.mjs
        // marginOf). at: other prices to count the same plan's Coin at.
        function expected(t, at = null) {
            const n = next(t), lines = {}, put = (id, g, w) => { (lines[id] ??= new Array(G).fill(0))[g - 1] += w; };
            if (n.action === 'leave empty') return { cost: 0, profit: 0, lines, uses: {} };
            if (n.action === 'stop') { for (const l of t.lines) if (worthOf(l.id, l.grade) > 0) put(l.id, l.grade, 1); return { cost: 0, profit: real(t), lines, uses: {} }; }
            let r;
            const priced = at ? { ...sol, mp: movePrices(rules, at) } : sol;
            if (!t) r = propagate(model, priced, { fresh: true }, { profit });
            else {
                // The move in hand first (it can differ from the group's own, whose lines count at their mean), then the solved policy from what it brings.
                const s = stateOf(t), was = [V[s], sol.move[s], sol.arg[s]];
                const m = MOVE_NAME.indexOf(n.action), arg = n.best.move === 'bind' ? n.best.outs[0].s : n.best.arg;
                sol.order = null; V[s] = n.best.grouped; sol.move[s] = m; sol.arg[s] = arg;
                try { r = propagate(model, { ...priced, order: null }, { state: s }, { profit }); } finally { [V[s], sol.move[s], sol.arg[s]] = was; sol.order = null; }
            }
            for (let s = 0; s < model.nS; s++) if (r.final[s] > 0) for (const kd of model.kinds[s]) {
                const c = cls.classes[model.classOfKind(kd)], g = model.gradeOfKind(kd);
                if (c.m) for (const id of c.members) if (worthOf(id, g) > 0) put(id, g, r.final[s] / c.m);
            }
            return { cost: r.cost, profit: r.profit, lines, uses: Object.fromEntries(MOVE_NAME.map((name, i) => [name, r.uses[i]]).filter((x) => x[1] > 0)) };
        }

        // Keep or refuse a roll that waits: t the talisman as it is, rolled its lines after the roll (same lock). { keep, kept, refused }: next() of each.
        function keep(t, rolled) {
            const kept = next({ lines: rolled, lock: t.lock >= 0 ? rolled.findIndex((l) => l.id === t.lines[t.lock].id) : -1 }), refused = next(t);
            return { keep: kept.value > refused.value, kept, refused };
        }

        // What the next move may bring and what to do then: [{ chance, keep, then: [actions], what }], the likeliest first, results that lead to the same step in
        // one row, rows under `rare` joined into one at the end (rare: true). The chances are exact. what: { kind, grades?, uniques? }, kind one of
        //   nothing better      the roll is refused
        //   unique              a unique line of worth: `uniques`, which it can be
        //   new line            an added line, at one of `grades`; wanted: true when it is always one of worth, false when never, else null
        //   wanted lines        good enough to stop there, or a line of the best group at G4 or better on average
        //   high grade, unwanted   mostly a G4 or better on a line outside the best group
        //   other
        function after(t, rare = 0.01) {
            const n = next(t);
            if (!t || ['stop', 'unlock', 'bind', 'leave empty', 'create'].includes(n.action)) return [];
            const up = n.action === 'upgrade', rows = new Map(), here = model.kinds[stateOf(t)];
            const floor = n.value;
            for (const { s, p } of n.best.outs) {
                if (!(p > 0)) continue;
                const kinds = model.kinds[s].map((kd) => ({ c: model.classOfKind(kd), g: model.gradeOfKind(kd), w: worth[model.classOfKind(kd)][model.gradeOfKind(kd) - 1] }));
                const better = up || n.best.val(s) > floor + sol.eps(floor), u = kinds.find((k) => cls.classes[k.c].unique && k.w > 0);
                const uNew = better && u && (!up || !here.some((kd) => cls.classes[model.classOfKind(kd)].unique));
                let m = sol.move[s], at = s;
                if (m === MOVE.UNLOCK) { at = sol.arg[s]; m = sol.move[at]; } // unlocking is free: name what comes after it
                const then = better ? MOVE_NAME[m] : n.action, key = `${better}|${then}|${!!uNew}`;
                const r = rows.get(key) ?? rows.set(key, { chance: 0, keep: better, then: [then], unlock: false, u: new Set(), g: new Map(), best: 0, high: 0, worthy: 0 }).get(key);
                r.chance += p; if (better && at !== s) r.unlock = true;
                if (uNew) for (const id of cls.classes[u.c].members) if (own[id].some((x) => x > 0)) r.u.add(id);
                r.best += p * kinds.filter((k) => k.c === FIRST_KEPT && k.g >= 4).length; r.high += p * kinds.filter((k) => k.c !== FIRST_KEPT && k.g >= 4).length;
                if (up) { const rest = here.slice(), added = model.kinds[s].find((kd) => { const i = rest.indexOf(kd); if (i < 0) return true; rest.splice(i, 1); return false; }), g = model.gradeOfKind(added); r.g.set(g, (r.g.get(g) ?? 0) + p); if (worth[model.classOfKind(added)][g - 1] > 0) r.worthy += p; }
            }
            const what = (r) => {
                if (!r.keep) return { kind: 'nothing better' };
                if (r.u.size) return { kind: 'unique', uniques: [...r.u] };
                if (up) return { kind: 'new line', grades: [...r.g.keys()].sort((a, b) => a - b), wanted: r.worthy > r.chance * 0.999 ? true : r.worthy < r.chance * 0.001 ? false : null };
                return { kind: r.then[0] === 'stop' || r.best >= r.chance ? 'wanted lines' : r.high >= r.chance * 0.75 ? 'high grade, unwanted' : 'other' };
            };
            const out = [...rows.values()].map((r) => ({ chance: r.chance, keep: r.keep, then: r.then, ...(r.unlock ? { unlock: true } : {}), what: what(r) })).sort((a, b) => b.chance - a.chance);
            const few = out.filter((r) => r.chance < rare && r.keep);
            if (few.length < 2) return out;
            const uniques = [...new Set(few.flatMap((r) => r.what.uniques ?? []))];
            return [...out.filter((r) => !few.includes(r)), { chance: few.reduce((a, r) => a + r.chance, 0), keep: true, then: [...new Set(few.flatMap((r) => r.then))], rare: true, what: few.every((r) => r.what.kind === 'unique') ? { kind: 'unique', uniques } : { kind: 'other', ...(uniques.length ? { uniques } : {}) } }];
        }

        // The highest price at which each move would be worth making on t, everything else at the prices given: [{ move, price, start, line? }]. A roll that can be
        // refused is worth making while it costs less than what it adds on average. Later rolls of the same orb stay at today's price, so an orb's `start` is on the
        // low side; a core is bought once.
        function startPrices(t) {
            if (!t) return [{ move: 'create', price: mp.create, start: listOf(model.createKey).reduce((a, o) => a + o.p * V[o.s], 0) }];
            const stop = limit * real(t);
            const out = new Map();
            for (const m of movesOf(t)) {
                if (m.move === 'unlock' || m.move === 'create') continue;
                const start = m.outs.reduce((a, o) => a + o.p * (m.once ? m.val(o.s) - stop : Math.max(0, m.val(o.s) - stop)), 0);
                if (start > (out.get(m.move)?.start ?? 0)) out.set(m.move, { move: m.move, price: m.price, start, ...(m.move === 'upgrade' ? { line: t.lines.length + 1 } : {}) });
            }
            return [...out.values()];
        }
        return { values: own, createValue, real, next, expected, keep, after, startPrices, cls };
    }
    return { slot };
}
