// The whole belt with savings and Coin per day: joint.mjs's belt, with Coin on hand in the state (budget.mjs).
//
// What n more slots are worth, W(n, mask, t), becomes a list over Coin on hand (one value per level, with the expected profit per
// day the belt adds, the Coin it spends and, with income, the days it takes). A slot's stop value at level L is H x profit(s) plus
// W(n - 1, its end, L): the Coin a slot leaves goes to the next. Leaving the slot empty is worth W(n - 1, mask, t) at the same level.
//
// As in joint.mjs, W is solved only where the plan goes: an end nobody solved yet counts at an optimistic estimate (joint.mjs's bound,
// level by level), the slot is solved, the ends its plan reaches (at least reachTol of the runs) are solved, and the slot is solved
// again until every end it reaches that often is exact. What a slot reaches comes from runs of its kept decisions on the collapsed
// states (playSlot; 2,000 runs a pass), from the levels the slot is entered at (the top slot: every level, so the whole curve over
// savings is checked; a later slot: where the runs before it left off). Then one last pass, where an end left unsolved counts at the
// nearest solved slot with more uniques or tier members used (its plan can be played here: what it counts as used is worth nothing to
// it), or else at leaving the later slots empty (0): never at the optimistic estimate, so every value is backed by a plan that can
// really be played and the expected profit and Coin carried with the values hold (value = H x profit - Coin with no income).
//
// What the belt solve is, by default (picked 2026-12-10: "A (Recommended): exact for every end the test runs reach; rare ends borrow
// the nearest"): each talisman's own roll plan exact over Coin on hand; the later talismans exact at every end the plan's runs
// reach at least reachTol of the time (2 % of 2,000 runs); a rarer end plays the nearest solved plan with more used, or leaves the
// later slots empty. What it is not: the exact belt. On the test belt it is 0.70 % below the exact belt at the top level; at 4M of
// savings, 0.12 % below option (d) at the top. Its values are still exact for the plan it gives (a plan that can be played).
// Options, off by default: sweepAll (the exact belt, option (b): after the often-reached ends, every end any run reached is solved
// too, and the slot again, until no run reaches an unsolved end; sweepMin: only ends reached by at least that many runs), coarse (with
// sweepAll: the ends only the sweep reaches solved on a coarser Coin lattice, prices rounded up; such an end plays, at each level, the better of
// that and its fallback). Each slot draws its runs from its own random stream, so the options solve the same often-reached ends.
//
// Create first (option createFirst, on by default), only with Coin per day: the player creates a talisman for every empty slot before
// rolling any, so the ones that wait their turn earn profit while the first is rolled; then the plan is followed as it is, each slot
// going on from the talisman waiting on it. Creates are paid lowest slot first, out of the Coin on hand, each one it does not cover as
// soon as the Coin comes in, and no orb is bought before the last of them. A talisman is created ahead only when, as drawn, it is
// expected to pay for itself: H x its expected profit per day above the price of a create (at an H too low for that, the
// plan may leave a slot empty). The rollouts and the lookup do this, and the rollouts' curve counts the profit of the talismans that
// wait. The solved values (plan) do not: they count a later slot as empty, and its create unpaid, until the slots before it are done,
// and the first talisman's plan is not worked out again for the extra profit. So the plan is asked with the Coin it would have on hand
// had it not paid those creates yet (no create is counted twice), and what the belt ends on, costs and takes in days is the plan's own:
// only the order of the purchases changes (a run where the plan would have left a later slot empty differs: that slot holds a talisman
// by then, its create paid; the rollouts count such runs in extra). With no Coin per day no time passes, so creating first earns nothing, and nothing changes.
import { readFileSync, writeFileSync, existsSync, openSync, writeSync, closeSync, ftruncateSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { solveBudget, playSlot } from './budget.mjs';
import { decodeDecision } from './budget-kernel.mjs';
import { seeded, rollout, collapsedIndex, classIn, fullProfit, meanCi } from './rollout.mjs';
import { quantilesCi } from './joint.mjs';
import { MOVE, MOVE_NAME } from './solver.mjs';
import { applyMove } from './rules.mjs';

export function makeBudgetBelt(jp, { H, income = 0, levels, g = 1e4, slots = 3, pool = null, reachTol = 0.02, rareShare = 0.01, runs = 2000, seed = 1, maxRounds = 30, sweepAll = false, sweepMin = 1, coarse = 1, createFirst = true, checkpoint = null, log = null } = {}) {
    const { tierCls, cls, mp } = jp, T = tierCls.length, zeroT = tierCls.map(() => 0);
    const tKey = (t) => t.join(','), wKey = (n, mask, t, f = 1) => n + '|' + mask + '|' + tKey(t) + (f > 1 ? '|' + f : '');
    // the solved slot at (n, mask, t): the belt's own lattice, else a coarse one (option coarse)
    const got = (n, mask, t) => solved.get(wKey(n, mask, t)) ?? (coarse > 1 ? solved.get(wKey(n, mask, t, coarse)) : undefined);
    const solved = new Map(), rng = seeded(seed);
    const zero = () => ({ V: new Float64Array(levels), P: new Float64Array(levels), X: new Float64Array(levels), T: new Float64Array(levels) });
    const ZERO = zero();
    const stats = { passes: 0, passMs: 0, rounds: 0, maxRssMB: 0, runs: 0, neighbourEnds: 0, emptyEnds: 0, cutRounds: 0, coarsePasses: 0, coarseLifted: 0, replayed: 0 };
    // the nearest solved W(n, mask', t') with mask' holding mask and t' >= t (more used: never worth more), at most `cap` more in all
    const bits = (x) => { let c = 0; for (; x; x &= x - 1) c++; return c; };
    const neighbour = (n, mask, t, cap = 3, fineOnly = false) => {
        let best = null, bd = Infinity;
        for (const y of solved.values()) {
            if (y.n !== n || (fineOnly && y.f > 1) || (y.mask & mask) !== mask || !y.t.every((q, j) => q >= t[j])) continue;
            const d = y.t.reduce((a, q, j) => a + q - t[j], 0) + bits(y.mask & ~mask);
            if (d < bd) { bd = d; best = y; }
        }
        return bd <= cap ? best : null;
    };

    // f: the lattice of the solve, f x g Coin per level (1: the belt's own; coarse: an end only the sweep reaches, see solveSlot)
    async function W(n, mask, t, dist, f = 1) {
        if (n <= 0) return ZERO;
        const fine = solved.get(wKey(n, mask, t)), k = wKey(n, mask, t, f);
        if (fine) return fine;
        if (solved.has(k)) return solved.get(k);
        // a resumed run: the slot the cut-off run solved here. The cut-off run had, once it was solved, every slot solved before it
        // (the later slots it reached on the way among them): they are all taken now, in the order they were solved in
        const y = replay.get(k);
        if (y) {
            for (const z of [...replay.values()].filter((z) => z.seq <= y.seq).sort((a, b) => a.seq - b.seq)) {
                if (z.seq !== solved.size) throw new Error(`resume: ${k} was solved as number ${y.seq}, and ${solved.size} slots are solved here`);
                const kz = wKey(z.n, z.mask, z.t, z.f);
                replay.delete(kz); solved.set(kz, z); stats.replayed++;
            }
            return y;
        }
        await entry(n, mask, t, dist, f);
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
            if (y.n !== n || y.f > 1) continue; // a coarse value is below the exact one: no bound
            if (y.best.lines <= left.lines) { const f = Math.min(1, left.profit / Math.max(1e-9, y.best.profit)); for (let L = 0; L < levels; L++) gap[L] = Math.min(gap[L], 0.9 * (H * y.best.profit - y.V[L]) * f); }
            if ((y.mask & mask) === y.mask && y.t.every((q, j) => q <= t[j])) for (let L = 0; L < levels; L++) if (y.V[L] < b[L]) b[L] = y.V[L];
        }
        const out = new Float64Array(levels);
        for (let L = 0; L < levels; L++) out[L] = Math.max(0, Math.min(b[L], H * left.profit - (gap[L] < Infinity ? gap[L] : 0)));
        return out;
    }
    // a slot with n slots to go and (mask, t) already on the belt, entered at the levels in dist (a sample of levels; null: any)
    async function entry(n, mask, t, dist, f = 1) {
        const start = dist && dist.length ? dist : Int32Array.of(levels - 1);
        // each slot's runs drawn from its own stream (seeded by the slot, the same on any lattice and whatever was solved before), so
        // the options draw the same runs for the same plan and solve the same ends on the belt's own lattice
        const own = seeded((seed ^ parseInt(createHash('sha1').update(wKey(n, mask, t)).digest('hex').slice(0, 8), 16)) >>> 0);
        const { r, cont, skip } = await solveSlot(n, mask, t, Array.from(start, (L) => [-1, L]), dist, own, f);
        const y = { n, mask, t: t.slice(), best: jp.bestLeft(n, mask, t), V: r.fresh.V, P: r.fresh.P, X: r.fresh.X, T: r.fresh.T, created: r.fresh.created, cont, skip, f, seq: solved.size };
        solved.set(wKey(n, mask, t, f), y);
        if (journal !== null) writeSync(journal, record(y));
    }
    // a list over the belt's levels on a lattice f times coarser (level l = level l x f), and back (level L = coarse level floor(L / f):
    // the coarse plan for the Coin rounded down, which leaves the rest unspent, so it can be played at the true Coin)
    const down = (a, f, nE = 1) => { const lc = Math.floor((levels - 1) / f) + 1, o = new a.constructor(nE * lc); for (let e = 0; e < nE; e++) for (let l = 0; l < lc; l++) o[e * lc + l] = a[e * levels + l * f]; return o; };
    const up = (a, f) => { const o = new a.constructor(levels); for (let L = 0; L < levels; L++) o[L] = a[Math.floor(L / f)]; return o; };
    // the slot solved for runs from starts ([state, level]; state -1: no talisman yet), every end those runs reach solved; returns the
    // last pass and what it used for the later slots
    // With f > 1 the slot is solved on a lattice f times coarser, prices rounded up to whole steps (a plan that can be played, worth a
    // little less): the option coarse, for the ends only the sweep reaches. Its ends reached by at least reachTol of the runs are solved
    // on the same lattice as it.
    async function solveSlot(n, mask, t, starts, dist, rr = rng, f = 1) {
        const M = jp.getM(t), { model, endId, endsList } = M, prof = jp.profitFor(M, mask), nE = endsList.length;
        const ends = endsList.map((x) => ({ mask: mask | x.bit, t: x.tc.map((q, j) => t[j] + q) }));
        const possible = ends.map((x) => x.t.every((q, j) => q <= cls.classes[tierCls[j]].m));
        const skip = n > 1 ? await W(n - 1, mask, t, dist, f) : null, lv = f > 1 ? Math.floor((levels - 1) / f) + 1 : levels;
        const skipF = skip && f > 1 ? { V: down(skip.V, f), P: down(skip.P, f), X: down(skip.X, f), T: down(skip.T, f) } : skip;
        const nRuns = Math.max(runs, 4 * starts.length);
        let r = null, cont = null, last = false, sweep = false;
        for (let round = 0; ; round++) {
            cont = { endId, V: new Float64Array(nE * levels), P: new Float64Array(nE * levels), X: new Float64Array(nE * levels), T: new Float64Array(nE * levels) };
            if (n > 1) for (let e = 0; e < nE; e++) {
                if (!possible[e]) continue;
                const w = got(n - 1, ends[e].mask, ends[e].t);
                // the last pass: an end no run reached plays the nearest solved slot with more used, or leaves the later slots empty.
                // An end solved on a coarse lattice (option coarse) plays, at each level, the better of that and those fallbacks: the
                // Coin is known at the end, so the choice is made per level, and each is a plan that can be played.
                const fb = !w ? (last ? [neighbour(n - 1, ends[e].mask, ends[e].t, Infinity), neighbour(n - 1, ends[e].mask, ends[e].t, Infinity, true)] : []) : w.f > 1 ? [w, neighbour(n - 1, ends[e].mask, ends[e].t, Infinity), neighbour(n - 1, ends[e].mask, ends[e].t, Infinity, true)] : [w];
                const ys = fb.filter(Boolean);
                if (ys.length === 1) { const y = ys[0]; cont.V.set(y.V, e * levels); cont.P.set(y.P, e * levels); cont.X.set(y.X, e * levels); cont.T.set(y.T, e * levels); if (!w) stats.neighbourEnds++; }
                else if (ys.length > 1) {
                    let lifted = false;
                    for (let L = 0; L < levels; L++) {
                        let y = ys[0];
                        for (const z of ys) if (z.V[L] > y.V[L]) y = z;
                        const o = e * levels + L;
                        if (y.V[L] > 0) { cont.V[o] = y.V[L]; cont.P[o] = y.P[L]; cont.X[o] = y.X[L]; cont.T[o] = y.T[L]; }
                        if (w && y !== w) lifted = true;
                    }
                    if (!w) stats.neighbourEnds++; else if (lifted) stats.coarseLifted++;
                }
                else if (last) stats.emptyEnds++;
                else cont.V.set(await bound(n - 1, ends[e].mask, ends[e].t), e * levels);
            }
            const contF = f > 1 ? { endId, V: down(cont.V, f, nE), P: down(cont.P, f, nE), X: down(cont.X, f, nE), T: down(cont.T, f, nE) } : cont;
            r = await solveBudget(model, mp, H, { income, g: g * f, levels: lv, roundUp: f > 1, flow: prof, ends: contF, skip: skipF, keep: n > 1 && !last, pool });
            if (f > 1) stats.coarsePasses++;
            stats.passes++; stats.passMs += r.ms.total; stats.maxRssMB = Math.max(stats.maxRssMB, r.rssMB);
            if (log) log(`slot with ${n} to go, uniques ${mask}, tiers ${tKey(t)}, ${last ? 'last pass' : 'round ' + round}: ${lv} levels in ${(r.ms.total / 1000).toFixed(1)} s, ${r.rssMB} MB; value at the top ${(r.fresh.V[lv - 1] / 1e6).toFixed(3)}M`);
            if (n === 1 || last) break;
            stats.rounds++;
            // the ends this slot's plan reaches, and the levels it leaves them at
            const count = new Int32Array(nE), at = Array.from({ length: nE }, () => []);
            for (let i = 0; i < nRuns; i++) {
                const [s0, L0] = starts[Math.floor(rr() * starts.length)], res = playSlot(model, r, Math.floor(L0 / f), rr, 1e6, s0);
                if (res.s < 0) continue;
                const e = endId[res.s]; count[e]++; at[e].push(res.L * f);
            }
            stats.runs += nRuns;
            r.keep = null; globalThis.gc?.();
            // first the ends reached by at least reachTol of the runs; once none is left, every end any run reached
            // an end reached by at least reachTol of the runs is solved on this slot's lattice; one only the sweep reaches, on the coarse one
            const often = (e) => count[e] >= Math.max(1, reachTol * nRuns), latt = (e) => (often(e) ? f : Math.max(f, coarse));
            const has = (e) => (latt(e) === 1 ? solved.has(wKey(n - 1, ends[e].mask, ends[e].t)) : !!got(n - 1, ends[e].mask, ends[e].t));
            const needAt = (th) => { const q = []; for (let e = 0; e < nE; e++) if (possible[e] && count[e] >= th && !has(e)) q.push(e); return q; };
            // the sweep solves only ends reached by at least sweepMin runs (option sweepMin: 1 = every end any run reached)
            let need = needAt(sweep ? sweepMin : Math.max(1, reachTol * nRuns));
            if (!need.length && !sweep && sweepAll) { sweep = true; need = needAt(sweepMin); }
            if (round >= maxRounds && need.length) stats.cutRounds++;
            if (!need.length || round >= maxRounds) { last = true; continue; }
            for (const e of need) await W(n - 1, ends[e].mask, ends[e].t, Int32Array.from(at[e]), latt(e));
        }
        if (f > 1) r = { ...r, fresh: { V: up(r.fresh.V, f), P: up(r.fresh.P, f), X: up(r.fresh.X, f), T: up(r.fresh.T, f), created: up(r.fresh.created, f) } };
        return { r, cont, skip };
    }
    // the slot's plan solved again with what its last round used, keeping every level's decisions (for the rollouts and the lookup)
    async function policy(n, mask, t, capture = [], x = solved.get(wKey(n, mask, t))) {
        const M = jp.getM(t);
        return { M, r: await solveBudget(M.model, mp, H, { income, g, levels, flow: jp.profitFor(M, mask), ends: x.cont, skip: x.skip, keep: true, capture, pool }) };
    }

    // the belt from no talismans with savings at every level 0 .. levels - 1: value, profit per day, Coin, days
    async function plan() {
        const w = await W(slots, 0, zeroT, Int32Array.from({ length: levels }, (_, L) => L));
        return { ...w, stats: { ...stats, solved: solved.size } };
    }
    // create first (see the top): whether a talisman created on this belt is expected to pay for itself as drawn
    const createsAhead = (M, mask) => {
        if (!createFirst || !(income > 0)) return false;
        const { idx, p } = M.model.keyLists[M.model.createKey], prof = jp.profitFor(M, mask);
        let e = 0; for (let j = 0; j < idx.length; j++) e += p[j] * prof[idx[j]];
        return H * e > mp.create;
    };
    // ---- the plan rolled out on the full talismans (real per-modifier values, real draws), as joint.mjs's planB ----
    // From no talismans with savings at level L0 (default the top). Runs go slot by slot, grouped by what the earlier slots hold; a
    // group's slot is solved again with keep; a rare group (under rareShare of the runs) plays the nearest solved slot with a few more
    // tier members used, as in joint.mjs. Returns the Coin, the belt's real profit per day (each modifier once, at its best copy), the
    // days (with income), the objective H x real profit - Coin per run, and per run the curve: (days, belt profit, Coin) after each
    // talisman created first (ahead: true), then after each slot is done, the talismans that wait counted.
    async function rollouts(n = 2000, seedB = 1, L0 = levels - 1) {
        await plan();
        const rng2 = seeded(seedB), values = jp.values, used0 = () => new Set();
        const live = Array.from({ length: n }, () => ({ used: used0(), mask: 0, t: zeroT.slice(), L: L0, cost: 0, days: 0, ends: [], fresh: [], steps: [] }));
        let truncated = 0;
        // created first: each run is played on the plan's own account (a slot's create paid when its turn comes), as what a create gives
        // does not depend on when it is bought; the curve is then written with every create moved to the front. rngA: only for a slot the
        // plan would leave empty, which holds a talisman already
        const ahead = slots > 1 && createsAhead(jp.getM(zeroT), 0), rngA = seeded((seedB ^ 0x5bd1e995) >>> 0), c1 = mp.create;
        const front = (run, k) => Math.max(0, (slots - 1 - k) * c1 - run.L * g) / income; // days sooner the Coin runs out, the creates after slot k paid
        for (let k = 0; k < slots; k++) {
            const groups = new Map();
            for (const run of live) { const gk = run.mask + '|' + tKey(run.t); if (!groups.has(gk)) groups.set(gk, []); groups.get(gk).push(run); }
            for (const list of [...groups.values()].sort((a, b) => b.length - a.length)) {
                const { mask, t } = list[0], nn = slots - k;
                let key = wKey(nn, mask, t);
                if (!solved.has(key)) {
                    let best = null, bd = Infinity;
                    if (list.length / n < rareShare) for (const y of solved.values()) {
                        if (y.n !== nn || y.f > 1 || y.mask !== mask || !y.t.every((q, j) => q >= t[j])) continue;
                        const d = y.t.reduce((a, q, j) => a + q - t[j], 0);
                        if (d < bd) { bd = d; best = y; }
                    }
                    if (best && bd <= 3) key = wKey(nn, mask, best.t);
                    else await W(nn, mask, t, Int32Array.from(list, (x) => x.L));
                }
                const y = solved.get(key), { M, r } = await policy(nn, y.mask, y.t);
                for (const run of list) {
                    const used = run.used, focusIds = (f) => new Set(M.cls.focusOptions[f].flatMap((c) => M.cls.classes[c].members).filter((id) => !used.has(id)));
                    let fresh = null;
                    const trace = (from, to) => { if (!from) fresh = to; }, play = (start, rng) => rollout(M.model, null, { rules: jp.rules, cmap: jp.cmap, used, mp, focusIds, trace, budget: { r, L: run.L } }, start, rng);
                    let res = play(null, rng2);
                    if (ahead && !res.end && !res.truncated) {
                        const short = Math.max(0, c1 - run.L * g);
                        run.cost += c1; run.days += short / income; run.L = short ? 0 : run.L - Math.round(c1 / g);
                        fresh = applyMove(jp.rules, null, 'create', rngA); res = play(fresh, rngA); run.extra = true;
                    }
                    if (res.truncated) truncated++;
                    run.cost += res.cost; run.days += res.days; run.L = res.L; run.ends.push(res.end);
                    if (res.end) {
                        run.mask |= jp.maskOfTalisman(res.end);
                        for (const l of res.end.lines) { if (used.has(l.id)) continue; used.add(l.id); const j = tierCls.indexOf(cls.classOf.get(l.id)); if (j >= 0) run.t[j]++; }
                    }
                    run.fresh.push(fresh);
                    run.steps.push({ days: run.days + (ahead ? front(run, k) : 0), profit: 0, cost: run.cost + (ahead ? (slots - 1 - k) * c1 : 0) });
                }
            }
        }
        for (const run of live) {
            run.steps.forEach((x, k) => { x.profit = beltProfit(values, [...run.ends.slice(0, k + 1), ...(ahead ? run.fresh.slice(k + 1) : [])]); });
            if (ahead) run.steps.unshift(...run.fresh.map((_, k) => ({ days: Math.max(0, (k + 1) * c1 - L0 * g) / income, profit: beltProfit(values, run.fresh.slice(0, k + 1)), cost: (k + 1) * c1, ahead: true })));
        }
        const costs = live.map((x) => x.cost), realP = live.map((x) => beltProfit(values, x.ends)), days = live.map((x) => x.days), obj = live.map((x, i) => H * realP[i] - x.cost);
        return { n, L0, savings: L0 * g, income, cost: meanCi(costs), realProfit: meanCi(realP), days: meanCi(days), objective: meanCi(obj), costQuantiles: quantilesCi(costs.slice().sort((a, b) => a - b)), profitQuantiles: quantilesCi(realP.slice().sort((a, b) => a - b)), truncated, extra: live.filter((x) => x.extra).length, overspent: live.filter((x) => income === 0 && x.cost > L0 * g + 1e-6).length, steps: live.map((x) => x.steps) };
    }

    // ---- the lookup: what to do next with one talisman and the Coin on hand ----
    // talisman: { lines: [{ id, grade }], lock } or null; belt: the talismans finished on the other slots; waiting: the talismans created
    // first that wait for their turn; coin: the Coin on hand now
    // (at most (levels - 1) x g; rounded down to the lattice). Returns { action, focus, bindLine, value, wait (bought with the income),
    // keepAbove (a roll is kept when its value at the Coin left after paying beats this), expected: { profit, cost, days } }.
    // With Coin per day and a slot still empty besides the talisman in hand, the answer is to create one there first ({ action: 'create',
    // ahead: true, wait, coin, coinAfter }), with nothing solved. The plan counts the waiting slots as empty, so it is asked with the
    // Coin on hand plus their creates (Lp); expected.cost leaves those creates out, as they are paid.
    async function lookup(talisman, beltDone = [], coin, waiting = []) {
        const L = Math.min(levels - 1, Math.floor(coin / g + 1e-9)), used = new Set(), t = zeroT.slice(), k = beltDone.length;
        let mask = 0;
        for (const b of beltDone) { mask |= jp.maskOfTalisman(b); for (const l of b.lines) { if (used.has(l.id)) continue; used.add(l.id); const j = tierCls.indexOf(cls.classOf.get(l.id)); if (j >= 0) t[j]++; } }
        if (k >= slots) throw new Error('the belt is already full');
        const n = slots - k, nW = waiting.length, room = slots - k - nW - (talisman ? 1 : 0);
        if (room < 0) throw new Error('more talismans than slots');
        if (!talisman && nW && !room) throw new Error('every slot has a talisman: name the one to roll next, and the others as finished or waiting');
        if (nW && !(income > 0)) throw new Error('talismans are created first, and wait, only with Coin per day');
        if (room > 0 && (talisman || nW) && createsAhead(jp.getM(t), mask)) {
            const u = Math.round(mp.create / g), wait = L < u;
            return { action: 'create', ahead: true, wait, coin: L * g, coinAfter: wait ? 0 : (L - u) * g };
        }
        const paid = nW * Math.round(mp.create / g), Lp = Math.min(levels - 1, L + paid), costLeft = (x) => Math.max(0, x - nW * mp.create);
        await W(n, mask, t, Int32Array.of(Lp));
        const x = solved.get(wKey(n, mask, t));
        if (!talisman) return x.created[Lp] ? { action: 'create', value: x.V[Lp], expected: { profit: x.P[Lp], cost: costLeft(x.X[Lp]), days: x.T[Lp] } } : { action: 'leave empty', value: x.V[Lp] };
        // the slot solved again from this talisman, so every end its plan reaches from here is solved too (the belt's own plan, from no
        // talisman, may never pass through it); its runs are seeded by the talisman and the Coin, so the same question gets the same answer
        const M0 = jp.getM(t), s = collapsedIndex(M0.model, jp.cmap, talisman, used), local = await solveSlot(n, mask, t, [[s, Lp]], Int32Array.of(Lp), seeded(seed + 7919 * (Lp + 1) + s));
        const { M, r } = await policy(n, mask, t, [Lp], local), model = M.model, c = r.capture.get(Lp);
        const [m, a, waitP] = decodeDecision(model, r.keep.M[Lp * model.nS + s], s);
        const price = m === MOVE.STOP || m === MOVE.UNLOCK ? 0 : m === MOVE.BIND ? mp.bind : m === MOVE.UPGRADE ? mp.upgrade[talisman.lines.length + 1] : m === MOVE.CREATE ? mp.create : mp[MOVE_NAME[m]];
        const wait = nW ? L < Math.round(price / g) : waitP; // with creates already paid, the Coin on hand is less than the plan's
        const out = { action: m === MOVE.STOP ? 'stop' : MOVE_NAME[m], value: c.V[s], wait, coin: L * g, state: jp.label(M, s), expected: { profit: c.P[s], cost: costLeft(c.X[s]), days: c.T[s] } };
        if (m === MOVE.FOCUS) out.focus = M.cls.focusOptions[model.keyFocus[a]].flatMap((q) => M.cls.classes[q].members).filter((id) => !used.has(id));
        if (m === MOVE.BIND) { const lk = model.lock[a]; out.bindLine = talisman.lines.findIndex((l) => classIn(jp.cmap, l.id, used) * model.G + l.grade - 1 === lk); }
        if (m !== MOVE.STOP && m !== MOVE.UNLOCK && m !== MOVE.BIND && m !== MOVE.UPGRADE) {
            const L2 = wait ? 0 : L - Math.round(price / g);
            out.keepAbove = r.keep.V[Math.min(levels - 1, L2 + paid) * model.nS + s];
            out.coinAfter = L2 * g;
        }
        return out;
    }
    // ---- what is solved, saved to a file and loaded again, so the rollouts and the lookup run on a long solve without redoing it ----
    // The file: a block with the inputs (JSON: format, the inputs' fingerprint, H, income, levels, g, slots), then one block per solved
    // slot in the order it was solved: the slot (JSON: n, mask, t, f, best, ends, skip, seq) and its Float64 arrays: V, P, X, T,
    // created, and what its last pass used for the later slots (V, P, X, T per end). A block is 4 bytes of JSON length, the JSON, a pad
    // to 8 bytes, and for a slot its arrays.
    // The option checkpoint (a path) writes the same file as the solve goes, a slot as it is solved, and resumes from it: a run cut off
    // finds the slots solved before the cut and takes them where it reaches them again (W), in the same order, so it gives the values an
    // uncut run gives (the slots still being solved at the cut are solved again from their start; a slot cut while it was being written
    // is dropped from the file).
    const FORMAT = 2;
    const print = () => createHash('sha1').update(JSON.stringify([jp.values, mp, jp.rules.params, tierCls, cls.classes.map((c) => c.members), H, income, levels, g, slots])).digest('hex');
    const block = (json, arrays = []) => {
        const head = Buffer.from(JSON.stringify(json)), pad = (8 - ((4 + head.length) % 8)) % 8;
        return Buffer.concat([Buffer.from(Uint32Array.of(head.length).buffer), head, Buffer.alloc(pad), ...arrays.map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))]);
    };
    const fileHead = () => block({ format: FORMAT, print: print(), H, income, levels, g, slots });
    const record = (y) => block({ n: y.n, mask: y.mask, t: y.t, f: y.f, best: y.best, ends: y.cont.V.length / levels, skip: y.skip ? wKey(y.skip.n, y.skip.mask, y.skip.t, y.skip.f) : null, seq: y.seq },
        [y.V, y.P, y.X, y.T, Float64Array.from(y.created), y.cont.V, y.cont.P, y.cont.X, y.cont.T]);
    // the slots in a file, in order, and the length of its whole blocks (a block cut off at the end is left out)
    function readFile(path) {
        const buf = readFileSync(path), out = [];
        const json = (at) => { if (at + 4 > buf.length) return null; const hl = buf.readUInt32LE(at); if (at + 4 + hl > buf.length) return null; return [JSON.parse(buf.subarray(at + 4, at + 4 + hl).toString()), at + 4 + hl + ((8 - ((4 + hl) % 8)) % 8)]; };
        const h = json(0);
        if (!h || h[0].format !== FORMAT || h[0].print !== print()) throw new Error(`${path} was solved for other inputs (values, prices, rules, H, income, savings or slots) or by another version`);
        let good = h[1];
        for (let at = good; ;) {
            let e; try { e = json(at); } catch { break; }
            if (!e) break;
            const [x, start] = e, size = 8 * levels * (5 + 4 * x.ends);
            if (start + size > buf.length) break;
            let p = start;
            const take = (n) => { const a = new Float64Array(n); Buffer.from(a.buffer).set(buf.subarray(p, p + 8 * n)); p += 8 * n; return a; };
            const y = { n: x.n, mask: x.mask, t: x.t, f: x.f ?? 1, best: x.best, seq: x.seq, V: take(levels), P: take(levels), X: take(levels), T: take(levels), created: Uint8Array.from(take(levels)), skipKey: x.skip };
            y.cont = { endId: jp.getM(x.t).endId, V: take(x.ends * levels), P: take(x.ends * levels), X: take(x.ends * levels), T: take(x.ends * levels) };
            out.push(y); at = good = p;
        }
        const byKey = new Map(out.map((y) => [wKey(y.n, y.mask, y.t, y.f), y]));
        for (const y of out) { y.skip = y.skipKey ? byKey.get(y.skipKey) : null; delete y.skipKey; }
        return { list: out, good };
    }
    function save(path) {
        writeFileSync(path, Buffer.concat([fileHead(), ...[...solved.values()].map(record)]));
    }
    function load(path) {
        const { list } = readFile(path);
        for (const y of list) solved.set(wKey(y.n, y.mask, y.t, y.f), y);
        return list.length;
    }
    // the checkpoint: the slots it holds wait in replay until the solve reaches them; new ones are appended as they are solved
    const replay = new Map();
    let journal = null;
    if (checkpoint) {
        if (existsSync(checkpoint)) {
            const { list, good } = readFile(checkpoint);
            for (const y of list) replay.set(wKey(y.n, y.mask, y.t, y.f), y);
            journal = openSync(checkpoint, 'r+'); ftruncateSync(journal, good); closeSync(journal);
            journal = openSync(checkpoint, 'a');
            if (log) log(`checkpoint ${checkpoint}: ${list.length} slots solved before, resuming`);
        } else { journal = openSync(checkpoint, 'w'); writeSync(journal, fileHead()); }
    }
    const close = () => { if (journal !== null) { closeSync(journal); journal = null; } };
    return { W, plan, rollouts, lookup, save, load, close, stats: () => ({ ...stats, solved: solved.size }) };
}

// the belt's profit per day from its talismans: each modifier once, at its best copy
const beltProfit = (values, ends) => {
    const best = new Map();
    for (const t of ends) if (t) for (const l of t.lines) best.set(l.id, Math.max(best.get(l.id) ?? 0, Math.max(0, values[l.id]?.[l.grade - 1] ?? 0)));
    let p = 0; for (const v of best.values()) p += v;
    return p;
};
