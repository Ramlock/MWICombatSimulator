// Method B of the design (section 6): Method A's policy rolled out on the full talisman (every modifier with its own weight and its own
// value, the real no-repeat and one-unique draws), for the distribution of the Coin spent and as a check of Method A's mean: A's
// expected cost must sit inside B's error bar when the collapse is faithful.
import { applyMove } from './rules.mjs';
import { MOVE, MOVE_NAME } from './solver.mjs';
import { decodeDecision } from './budget-kernel.mjs';

// A full talisman -> its collapsed state index in this model. used: ids already on another talisman of the belt (they count as
// "other" here, as the never-twice rule makes them worthless on this slot).
// cmap: the slot's classes ({ classOf, usedClass } of makeClasses).
export const classIn = (cmap, id, used) => (used && used.has(id) ? cmap.usedClass(id) : cmap.classOf.get(id) ?? cmap.usedClass(id));
export function collapsedIndex(model, cmap, t, used = null) {
    const G = model.G;
    const cOf = (id) => classIn(cmap, id, used);
    const kinds = t.lines.map((l) => cOf(l.id) * G + l.grade - 1);
    const lockKind = t.lock >= 0 ? kinds[t.lock] : -1;
    return model.idxOf(kinds.slice().sort((a, b) => a - b), lockKind);
}

// The profit per day a full talisman adds, from the real per-modifier values (used ids add nothing).
export const fullProfit = (values, t, used = null) => (t ? t.lines.reduce((s, l) => s + (used && used.has(l.id) ? 0 : Math.max(0, values[l.id]?.[l.grade - 1] ?? 0)), 0) : 0);

// One rollout from `start` (a full talisman, or null for no talisman) under the solved policy. Returns { cost, uses, end, steps }.
// ctx: { rules, cmap, used, mp (movePrices), focusIds(f) -> Set of real modifier ids of focus option f,
//        skipBelow (optional: with no talisman, create only when the create value beats this; default 0),
//        trace (optional: trace(from, to, move, tries) on every change of talisman, from = null before the first; trace(t, 'stop') at the end),
//        budget (optional: { r: a solveBudget result with keep, L: the level of Coin on hand at the start }: the plan with Coin on hand;
//                sol is then unused, and the result also has L, the level left, and days, the days waited for the income) }.
export function rollout(model, sol, ctx, start, rng, maxSteps = 1e6) {
    const { rules, cmap, used, mp, focusIds, trace } = ctx;
    const pol = ctx.budget ? budgetPolicy(model, ctx.budget) : solvedPolicy(model, sol);
    const uses = new Float64Array(MOVE_NAME.length);
    let cost = 0, t = start, steps = 0, tries = 0;
    const idx = (x) => collapsedIndex(model, cmap, x, used);
    const done = (end, more) => ({ cost, uses, end, steps, ...pol.left(), ...more });
    // no talisman yet: create until one beats the create threshold (the fresh value), or stop at once when creating does not pay
    if (!t) {
        if (!pol.creates(ctx.skipBelow ?? 0)) return done(null);
        for (;;) {
            pol.pay(MOVE.CREATE, mp.create);
            const n = applyMove(rules, null, 'create', rng); uses[MOVE.CREATE]++; cost += mp.create; steps++; tries++;
            if (pol.keepsFresh(idx(n))) { if (trace) trace(null, n, MOVE.CREATE, tries); t = n; tries = 0; break; }
            if (steps > maxSteps) return done(null, { truncated: true });
        }
    }
    const to = (n, m) => { if (trace) trace(t, n, m, tries); t = n; tries = 0; };
    for (; steps < maxSteps; steps++) {
        const s = idx(t), [m, a] = pol.decide(s);
        if (m === MOVE.STOP) { if (trace) trace(t, 'stop'); return done(t); }
        if (m === MOVE.UNLOCK) { tries = 1; to({ lines: t.lines, lock: -1 }, m); continue; }
        uses[m]++; tries++;
        if (m === MOVE.BIND) {
            const lk = model.lock[a], i = t.lines.findIndex((l) => classIn(cmap, l.id, used) * model.G + l.grade - 1 === lk);
            cost += mp.bind; pol.pay(m, mp.bind); to({ lines: t.lines, lock: i }, m); continue;
        }
        if (m === MOVE.UPGRADE) { const c = mp.upgrade[t.lines.length + 1]; cost += c; pol.pay(m, c); to(applyMove(rules, t, 'upgrade', rng), m); continue; }
        let n, c;
        if (m === MOVE.CREATE) { c = mp.create; n = applyMove(rules, null, 'create', rng); }
        else if (m === MOVE.FOCUS) { c = mp.focus; n = applyMove(rules, t, 'focus', rng, focusIds(model.keyFocus[a])); }
        else { const name = MOVE_NAME[m]; c = mp[name]; n = applyMove(rules, t, name, rng); }
        cost += c; pol.pay(m, c);
        if (pol.better(idx(n), s)) to(n, m);
    }
    return done(t, { truncated: true });
}

// The policy of a solve with unlimited Coin, or with income only (solveValues): one move per state; a roll is kept when it beats the
// state's value.
function solvedPolicy(model, sol) {
    const { V, move, arg, keyV } = sol, ck = keyV[model.createKey];
    return {
        creates: (skipBelow) => ck > skipBelow,
        keepsFresh: (x) => V[x] > ck + sol.eps(ck),
        decide: (s) => [move[s], arg[s]],
        pay: () => {},
        better: (x, s) => V[x] > V[s] + sol.eps(V[s]),
        left: () => ({}),
    };
}
// The policy of a solve with Coin on hand (solveBudget with keep): the decision of the state at the current level; a purchase lowers
// the level, or waits for the income and lands at level 0; a roll is kept when it beats the state at the level it lands on.
function budgetPolicy(model, { r, L: L0 }) {
    const { nS } = model, kv = r.keep.V, km = r.keep.M, g = r.g, I = r.income;
    let L = L0, wait = 0, days = 0;
    let last = -1;
    return {
        creates: () => r.fresh.created[L] === 1,
        keepsFresh: () => true, // the first talisman is always kept: every state can create again
        decide: (s) => {
            const [m, a, w] = decodeDecision(model, km[L * nS + s], s);
            wait = w; last = s;
            return [m, a];
        },
        // the price in steps comes from the move's own price (the same lattice the solve used)
        pay: (m, c) => {
            const u = Math.min(r.levels, Math.max(1, Math.round(c / g)));
            if (last < 0) { if (u <= L) L -= u; else { days += (c - L * g) / I; L = 0; } return; } // the first create, from no talisman
            if (wait) { days += (c - L * g) / I; L = 0; } else L -= u;
        },
        better: (x, s) => kv[L * nS + x] > kv[L * nS + s],
        left: () => ({ L, days }),
    };
}

// A seeded random source (mulberry32), so a rollout batch can be repeated.
export function seeded(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Mean, standard error and the 99 % half-width (normal; n is large) of a list.
export function meanCi(xs) {
    const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1));
    return { n, mean: m, se: sd / Math.sqrt(n), half99: (2.5758 * sd) / Math.sqrt(n), sd };
}
