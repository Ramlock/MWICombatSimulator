// Method B of the design (section 6): Method A's policy rolled out on the full talisman (every modifier with its own weight and its own
// value, the real no-repeat and one-unique draws), for the distribution of the Coin spent and as a check of Method A's mean: A's
// expected cost must sit inside B's error bar when the collapse is faithful.
import { applyMove } from './rules.mjs';
import { MOVE, MOVE_NAME } from './solver.mjs';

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
// ctx: { rules, classOf, used, mp (movePrices), focusIds(f) -> Set of real modifier ids of focus option f }.
export function rollout(model, sol, ctx, start, rng, maxSteps = 1e6) {
    const { rules, cmap, used, mp, focusIds } = ctx;
    const { V, move, arg, keyV } = sol;
    const uses = new Float64Array(MOVE_NAME.length);
    let cost = 0, t = start, steps = 0;
    const vOf = (x) => V[collapsedIndex(model, cmap, x, used)];
    const ck = keyV[model.createKey];
    // no talisman yet: create until one beats the create threshold (the fresh value), or stop at once when creating does not pay
    if (!t) {
        if (ck <= 0) return { cost: 0, uses, end: null, steps: 0 };
        for (;;) {
            const n = applyMove(rules, null, 'create', rng); uses[MOVE.CREATE]++; cost += mp.create; steps++;
            if (vOf(n) > ck + sol.eps(ck)) { t = n; break; }
            if (steps > maxSteps) return { cost, uses, end: null, steps, truncated: true };
        }
    }
    for (; steps < maxSteps; steps++) {
        const s = collapsedIndex(model, cmap, t, used), m = move[s], v = V[s] + sol.eps(V[s]);
        if (m === MOVE.STOP) return { cost, uses, end: t, steps };
        if (m === MOVE.UNLOCK) { t = { lines: t.lines, lock: -1 }; continue; }
        uses[m]++;
        if (m === MOVE.BIND) {
            const lk = model.lock[arg[s]], i = t.lines.findIndex((l) => classIn(cmap, l.id, used) * model.G + l.grade - 1 === lk);
            cost += mp.bind; t = { lines: t.lines, lock: i }; continue;
        }
        if (m === MOVE.UPGRADE) { cost += mp.upgrade[t.lines.length + 1]; t = applyMove(rules, t, 'upgrade', rng); continue; }
        let n;
        if (m === MOVE.CREATE) { cost += mp.create; n = applyMove(rules, null, 'create', rng); }
        else if (m === MOVE.FOCUS) { cost += mp.focus; n = applyMove(rules, t, 'focus', rng, focusIds(model.keyFocus[arg[s]])); }
        else { const name = MOVE_NAME[m]; cost += mp[name]; n = applyMove(rules, t, name, rng); }
        if (vOf(n) > v) t = n;
    }
    return { cost, uses, end: t, steps, truncated: true };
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
