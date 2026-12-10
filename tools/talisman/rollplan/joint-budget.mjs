// The whole belt with savings and Coin per day: joint.mjs's belt, with Coin on hand in the state (budget.mjs).
//
// What n more slots are worth, W(n, mask, t), becomes a list over Coin on hand (one value per level, with the expected profit per
// day the belt adds, the Coin it spends and, with income, the days it takes). A slot's stop value at level L is H x profit(s) plus
// W(n - 1, its end, L): the Coin a slot leaves goes to the next. Leaving the slot empty is worth W(n - 1, mask, t) at the same level.
//
// As in joint.mjs, W is solved only where the plan goes: an end nobody solved yet counts at an optimistic estimate (joint.mjs's bound,
// level by level), the slot is solved, the ends its plan reaches (at least reachTol of the runs) are solved, and the slot is solved
// again until every end it reaches is exact. What a slot reaches comes from runs of its kept decisions on the collapsed states
// (playSlot), from the levels the slot is entered at (the top slot: every level, so the whole curve over savings is checked; a later
// slot: where the runs before it left off). Then one last pass, where an end still unsolved (reached by under reachTol of the runs)
// counts at the nearest solved slot with a few more uniques or tier members used (as joint.mjs's rare groups do, uniques aside): a plan
// that can really be played, so the expected profit and Coin carried with the values hold (value = H x profit - Coin with no income).
import { solveBudget, playSlot } from './budget.mjs';
import { decodeDecision } from './budget-kernel.mjs';
import { seeded, rollout, collapsedIndex, classIn, fullProfit, meanCi } from './rollout.mjs';
import { quantilesCi } from './joint.mjs';
import { MOVE, MOVE_NAME } from './solver.mjs';

export function makeBudgetBelt(jp, { H, income = 0, levels, g = 1e4, slots = 3, pool = null, reachTol = 0.02, rareShare = 0.01, runs = 2000, seed = 1, maxRounds = 30, log = null } = {}) {
    const { tierCls, cls, mp } = jp, T = tierCls.length, zeroT = tierCls.map(() => 0);
    const tKey = (t) => t.join(','), wKey = (n, mask, t) => n + '|' + mask + '|' + tKey(t);
    const solved = new Map(), rng = seeded(seed);
    const zero = () => ({ V: new Float64Array(levels), P: new Float64Array(levels), X: new Float64Array(levels), T: new Float64Array(levels) });
    const ZERO = zero();
    const stats = { passes: 0, passMs: 0, rounds: 0, maxRssMB: 0, runs: 0, estimatedEnds: 0 };
    // the nearest solved W(n, mask', t') with mask' holding mask and t' >= t (more used: never worth more), at most 3 more in all
    const bits = (x) => { let c = 0; for (; x; x &= x - 1) c++; return c; };
    const neighbour = (n, mask, t) => {
        let best = null, bd = Infinity;
        for (const y of solved.values()) {
            if (y.n !== n || (y.mask & mask) !== mask || !y.t.every((q, j) => q >= t[j])) continue;
            const d = y.t.reduce((a, q, j) => a + q - t[j], 0) + bits(y.mask & ~mask);
            if (d < bd) { bd = d; best = y; }
        }
        return bd <= 3 ? best : null;
    };

    async function W(n, mask, t, dist) {
        if (n <= 0) return ZERO;
        const k = wKey(n, mask, t);
        if (!solved.has(k)) await entry(n, mask, t, dist);
        return solved.get(k);
    }
    // joint.mjs's optimistic estimate, level by level
    async function bound(n, mask, t) {
        if (n <= 0) return ZERO.V;
        const x = solved.get(wKey(n, mask, t));
        if (x) return x.V;
        if (n === 1) await W(1, 0, zeroT, null);
        const b = new Float64Array(levels).fill(Infinity), gap = new Float64Array(levels).fill(Infinity);
        if (n > 1) { const a = await bound(n - 1, mask, t), c = await bound(1, mask, t); for (let L = 0; L < levels; L++) b[L] = a[L] + c[L]; }
        const left = jp.bestLeft(n, mask, t);
        for (const y of solved.values()) {
            if (y.n !== n) continue;
            if (y.best.lines <= left.lines) { const f = Math.min(1, left.profit / Math.max(1e-9, y.best.profit)); for (let L = 0; L < levels; L++) gap[L] = Math.min(gap[L], 0.9 * (H * y.best.profit - y.V[L]) * f); }
            if ((y.mask & mask) === y.mask && y.t.every((q, j) => q <= t[j])) for (let L = 0; L < levels; L++) if (y.V[L] < b[L]) b[L] = y.V[L];
        }
        const out = new Float64Array(levels);
        for (let L = 0; L < levels; L++) out[L] = Math.max(0, Math.min(b[L], H * left.profit - (gap[L] < Infinity ? gap[L] : 0)));
        return out;
    }
    // a slot with n slots to go and (mask, t) already on the belt, entered at the levels in dist (a sample of levels; null: any)
    async function entry(n, mask, t, dist) {
        const M = jp.getM(t), { model, endId, endsList } = M, prof = jp.profitFor(M, mask), nE = endsList.length;
        const ends = endsList.map((x) => ({ mask: mask | x.bit, t: x.tc.map((q, j) => t[j] + q) }));
        const possible = ends.map((x) => x.t.every((q, j) => q <= cls.classes[tierCls[j]].m));
        const skip = n > 1 ? await W(n - 1, mask, t, dist) : null;
        const start = dist && dist.length ? dist : Int32Array.of(levels - 1);
        let r = null, cont = null, last = false;
        for (let round = 0; ; round++) {
            cont = { endId, V: new Float64Array(nE * levels), P: new Float64Array(nE * levels), X: new Float64Array(nE * levels), T: new Float64Array(nE * levels) };
            if (n > 1) for (let e = 0; e < nE; e++) {
                if (!possible[e]) continue;
                const w = solved.get(wKey(n - 1, ends[e].mask, ends[e].t));
                const y = w ?? (last ? neighbour(n - 1, ends[e].mask, ends[e].t) : null);
                if (y) { cont.V.set(y.V, e * levels); cont.P.set(y.P, e * levels); cont.X.set(y.X, e * levels); cont.T.set(y.T, e * levels); }
                else { cont.V.set(await bound(n - 1, ends[e].mask, ends[e].t), e * levels); if (last) stats.estimatedEnds++; }
            }
            r = await solveBudget(model, mp, H, { income, g, levels, flow: prof, ends: cont, skip, keep: n > 1 && !last, pool });
            stats.passes++; stats.passMs += r.ms.total; stats.maxRssMB = Math.max(stats.maxRssMB, r.rssMB);
            if (log) log(`slot with ${n} to go, uniques ${mask}, tiers ${tKey(t)}, ${last ? 'last pass' : 'round ' + round}: ${levels} levels in ${(r.ms.total / 1000).toFixed(1)} s, ${r.rssMB} MB; value at the top ${(r.fresh.V[levels - 1] / 1e6).toFixed(3)}M`);
            if (n === 1 || last) break;
            stats.rounds++;
            // the ends this slot's plan reaches, and the levels it leaves them at
            const count = new Int32Array(nE), at = Array.from({ length: nE }, () => []);
            for (let i = 0; i < runs; i++) {
                const res = playSlot(model, r, start[Math.floor(rng() * start.length)], rng);
                if (res.s < 0) continue;
                const e = endId[res.s]; count[e]++; at[e].push(res.L);
            }
            stats.runs += runs;
            r.keep = null; globalThis.gc?.();
            const need = [];
            for (let e = 0; e < nE; e++) if (possible[e] && count[e] >= reachTol * runs && !solved.has(wKey(n - 1, ends[e].mask, ends[e].t))) need.push(e);
            if (!need.length || round >= maxRounds) { last = true; continue; }
            for (const e of need) await W(n - 1, ends[e].mask, ends[e].t, Int32Array.from(at[e]));
        }
        solved.set(wKey(n, mask, t), { n, mask, t: t.slice(), best: jp.bestLeft(n, mask, t), V: r.fresh.V, P: r.fresh.P, X: r.fresh.X, T: r.fresh.T, created: r.fresh.created, cont, skip });
    }
    // the slot's plan solved again with what its last round used, keeping every level's decisions (for the rollouts and the lookup)
    async function policy(n, mask, t, capture = []) {
        const x = solved.get(wKey(n, mask, t)), M = jp.getM(t);
        return { M, r: await solveBudget(M.model, mp, H, { income, g, levels, flow: jp.profitFor(M, mask), ends: x.cont, skip: x.skip, keep: true, capture, pool }) };
    }

    // the belt from no talismans with savings at every level 0 .. levels - 1: value, profit per day, Coin, days
    async function plan() {
        const w = await W(slots, 0, zeroT, Int32Array.from({ length: levels }, (_, L) => L));
        return { ...w, stats: { ...stats, solved: solved.size } };
    }
    // ---- the plan rolled out on the full talismans (real per-modifier values, real draws), as joint.mjs's planB ----
    // From no talismans with savings at level L0 (default the top). Runs go slot by slot, grouped by what the earlier slots hold; a
    // group's slot is solved again with keep; a rare group (under rareShare of the runs) plays the nearest solved slot with a few more
    // tier members used, as in joint.mjs. Returns the Coin, the belt's real profit per day (each modifier once, at its best copy), the
    // days (with income), the objective H x real profit - Coin per run, and per run the (days, belt profit) after each slot.
    async function rollouts(n = 2000, seedB = 1, L0 = levels - 1) {
        await plan();
        const rng2 = seeded(seedB), values = jp.values, used0 = () => new Set();
        const live = Array.from({ length: n }, () => ({ used: used0(), mask: 0, t: zeroT.slice(), L: L0, cost: 0, days: 0, ends: [], steps: [] }));
        let truncated = 0;
        for (let k = 0; k < slots; k++) {
            const groups = new Map();
            for (const run of live) { const gk = run.mask + '|' + tKey(run.t); if (!groups.has(gk)) groups.set(gk, []); groups.get(gk).push(run); }
            for (const list of [...groups.values()].sort((a, b) => b.length - a.length)) {
                const { mask, t } = list[0], nn = slots - k;
                let key = wKey(nn, mask, t);
                if (!solved.has(key)) {
                    let best = null, bd = Infinity;
                    if (list.length / n < rareShare) for (const y of solved.values()) {
                        if (y.n !== nn || y.mask !== mask || !y.t.every((q, j) => q >= t[j])) continue;
                        const d = y.t.reduce((a, q, j) => a + q - t[j], 0);
                        if (d < bd) { bd = d; best = y; }
                    }
                    if (best && bd <= 3) key = wKey(nn, mask, best.t);
                    else await W(nn, mask, t, Int32Array.from(list, (x) => x.L));
                }
                const y = solved.get(key), { M, r } = await policy(nn, y.mask, y.t);
                for (const run of list) {
                    const used = run.used, focusIds = (f) => new Set(M.cls.focusOptions[f].flatMap((c) => M.cls.classes[c].members).filter((id) => !used.has(id)));
                    const res = rollout(M.model, null, { rules: jp.rules, cmap: jp.cmap, used, mp, focusIds, budget: { r, L: run.L } }, null, rng2);
                    if (res.truncated) truncated++;
                    run.cost += res.cost; run.days += res.days; run.L = res.L; run.ends.push(res.end);
                    if (res.end) {
                        run.mask |= jp.maskOfTalisman(res.end);
                        for (const l of res.end.lines) { if (used.has(l.id)) continue; used.add(l.id); const j = tierCls.indexOf(cls.classOf.get(l.id)); if (j >= 0) run.t[j]++; }
                    }
                    run.steps.push({ days: run.days, profit: beltProfit(values, run.ends), cost: run.cost });
                }
            }
        }
        const costs = live.map((x) => x.cost), realP = live.map((x) => beltProfit(values, x.ends)), days = live.map((x) => x.days), obj = live.map((x, i) => H * realP[i] - x.cost);
        return { n, L0, savings: L0 * g, income, cost: meanCi(costs), realProfit: meanCi(realP), days: meanCi(days), objective: meanCi(obj), costQuantiles: quantilesCi(costs.slice().sort((a, b) => a - b)), profitQuantiles: quantilesCi(realP.slice().sort((a, b) => a - b)), truncated, overspent: live.filter((x) => income === 0 && x.cost > L0 * g + 1e-6).length, steps: live.map((x) => x.steps) };
    }

    // ---- the lookup: what to do next with one talisman and the Coin on hand ----
    // talisman: { lines: [{ id, grade }], lock } or null; belt: the talismans finished on the other slots; coin: the Coin on hand now
    // (at most (levels - 1) x g; rounded down to the lattice). Returns { action, focus, bindLine, value, wait (bought with the income),
    // keepAbove (a roll is kept when its value at the Coin left after paying beats this), expected: { profit, cost, days } }.
    async function lookup(talisman, beltDone = [], coin) {
        const L = Math.min(levels - 1, Math.floor(coin / g + 1e-9)), used = new Set(), t = zeroT.slice(), k = beltDone.length;
        let mask = 0;
        for (const b of beltDone) { mask |= jp.maskOfTalisman(b); for (const l of b.lines) { if (used.has(l.id)) continue; used.add(l.id); const j = tierCls.indexOf(cls.classOf.get(l.id)); if (j >= 0) t[j]++; } }
        if (k >= slots) throw new Error('the belt is already full');
        const n = slots - k;
        await W(n, mask, t, Int32Array.of(L));
        const x = solved.get(wKey(n, mask, t));
        if (!talisman) return x.created[L] ? { action: 'create', value: x.V[L], expected: { profit: x.P[L], cost: x.X[L], days: x.T[L] } } : { action: 'leave empty', value: x.V[L] };
        const { M, r } = await policy(n, mask, t, [L]), model = M.model, s = collapsedIndex(model, jp.cmap, talisman, used), c = r.capture.get(L);
        const [m, a, wait] = decodeDecision(model, r.keep.M[L * model.nS + s], s);
        const out = { action: m === MOVE.STOP ? 'stop' : MOVE_NAME[m], value: c.V[s], wait, coin: L * g, state: jp.label(M, s), expected: { profit: c.P[s], cost: c.X[s], days: c.T[s] } };
        if (m === MOVE.FOCUS) out.focus = M.cls.focusOptions[model.keyFocus[a]].flatMap((q) => M.cls.classes[q].members).filter((id) => !used.has(id));
        if (m === MOVE.BIND) { const lk = model.lock[a]; out.bindLine = talisman.lines.findIndex((l) => classIn(jp.cmap, l.id, used) * model.G + l.grade - 1 === lk); }
        if (m !== MOVE.STOP && m !== MOVE.UNLOCK && m !== MOVE.BIND && m !== MOVE.UPGRADE) {
            const price = m === MOVE.CREATE ? mp.create : mp[MOVE_NAME[m]], L2 = wait ? 0 : L - Math.round(price / g);
            out.keepAbove = r.keep.V[L2 * model.nS + s];
            out.coinAfter = L2 * g;
        }
        return out;
    }
    return { W, plan, rollouts, lookup, stats: () => ({ ...stats, solved: solved.size }) };
}

// the belt's profit per day from its talismans: each modifier once, at its best copy
const beltProfit = (values, ends) => {
    const best = new Map();
    for (const t of ends) if (t) for (const l of t.lines) best.set(l.id, Math.max(best.get(l.id) ?? 0, Math.max(0, values[l.id]?.[l.grade - 1] ?? 0)));
    let p = 0; for (const v of best.values()) p += v;
    return p;
};
