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
// slot: where the runs before it left off). Once no end above reachTol is left unsolved, every end any run reached is solved too, and
// the slot again, until no run reaches an unsolved end. Then one last pass, where an end no run reached counts at the nearest solved
// slot with more uniques or tier members used (its plan can be played here: what it counts as used is worth nothing to it), or else
// at leaving the later slots empty (0): never at the optimistic estimate, so every value is backed by a plan that can really be played
// and the expected profit and Coin carried with the values hold (value = H x profit - Coin with no income).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { solveBudget, playSlot } from './budget.mjs';
import { decodeDecision } from './budget-kernel.mjs';
import { seeded, rollout, collapsedIndex, classIn, fullProfit, meanCi } from './rollout.mjs';
import { quantilesCi } from './joint.mjs';
import { MOVE, MOVE_NAME } from './solver.mjs';

export function makeBudgetBelt(jp, { H, income = 0, levels, g = 1e4, slots = 3, pool = null, reachTol = 0.02, rareShare = 0.01, runs = 2000, seed = 1, maxRounds = 30, sweepAll = true, sweepMin = 1, coarse = 1, log = null } = {}) {
    const { tierCls, cls, mp } = jp, T = tierCls.length, zeroT = tierCls.map(() => 0);
    const tKey = (t) => t.join(','), wKey = (n, mask, t, f = 1) => n + '|' + mask + '|' + tKey(t) + (f > 1 ? '|' + f : '');
    // the solved slot at (n, mask, t): the belt's own lattice, else a coarse one (option coarse)
    const got = (n, mask, t) => solved.get(wKey(n, mask, t)) ?? (coarse > 1 ? solved.get(wKey(n, mask, t, coarse)) : undefined);
    const solved = new Map(), rng = seeded(seed);
    const zero = () => ({ V: new Float64Array(levels), P: new Float64Array(levels), X: new Float64Array(levels), T: new Float64Array(levels) });
    const ZERO = zero();
    const stats = { passes: 0, passMs: 0, rounds: 0, maxRssMB: 0, runs: 0, neighbourEnds: 0, emptyEnds: 0, cutRounds: 0, coarsePasses: 0, coarseLifted: 0 };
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
        if (!solved.has(k)) await entry(n, mask, t, dist, f);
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
        solved.set(wKey(n, mask, t, f), { n, mask, t: t.slice(), best: jp.bestLeft(n, mask, t), V: r.fresh.V, P: r.fresh.P, X: r.fresh.X, T: r.fresh.T, created: r.fresh.created, cont, skip, f });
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
        // the slot solved again from this talisman, so every end its plan reaches from here is solved too (the belt's own plan, from no
        // talisman, may never pass through it); its runs are seeded by the talisman and the Coin, so the same question gets the same answer
        const M0 = jp.getM(t), s = collapsedIndex(M0.model, jp.cmap, talisman, used), local = await solveSlot(n, mask, t, [[s, L]], Int32Array.of(L), seeded(seed + 7919 * (L + 1) + s));
        const { M, r } = await policy(n, mask, t, [L], local), model = M.model, c = r.capture.get(L);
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
    // ---- what is solved, saved to a file and loaded again, so the rollouts and the lookup run on a long solve without redoing it ----
    // The file: 4 bytes of header length, the header (JSON: the inputs' fingerprint, H, income, levels, g, slots, one entry per solved
    // slot), then each entry's Float64 arrays: V, P, X, T, created, and what its last pass used for the later slots (V, P, X, T per end).
    const print = () => createHash('sha1').update(JSON.stringify([jp.values, mp, jp.rules.params, tierCls, cls.classes.map((c) => c.members), H, income, levels, g, slots])).digest('hex');
    function save(path) {
        const list = [...solved.values()], skipKey = (y) => (y.skip ? wKey(y.skip.n, y.skip.mask, y.skip.t, y.skip.f) : null);
        const head = Buffer.from(JSON.stringify({ print: print(), H, income, levels, g, slots, entries: list.map((y) => ({ n: y.n, mask: y.mask, t: y.t, f: y.f, best: y.best, ends: y.cont.V.length / levels, skip: skipKey(y) })) }));
        const parts = [Buffer.from(Uint32Array.of(head.length).buffer), head, Buffer.alloc((8 - ((4 + head.length) % 8)) % 8)];
        for (const y of list) for (const a of [y.V, y.P, y.X, y.T, Float64Array.from(y.created), y.cont.V, y.cont.P, y.cont.X, y.cont.T]) parts.push(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
        writeFileSync(path, Buffer.concat(parts));
    }
    function load(path) {
        const buf = readFileSync(path), hl = buf.readUInt32LE(0), head = JSON.parse(buf.subarray(4, 4 + hl).toString());
        if (head.print !== print()) throw new Error(`${path} was solved for other inputs (values, prices, rules, H, income, savings or slots)`);
        let at = 4 + hl + ((8 - ((4 + hl) % 8)) % 8);
        const take = (n) => { const a = new Float64Array(n); Buffer.from(a.buffer).set(buf.subarray(at, at + 8 * n)); at += 8 * n; return a; };
        const pending = [];
        for (const e of head.entries) {
            const y = { n: e.n, mask: e.mask, t: e.t, f: e.f ?? 1, best: e.best, V: take(levels), P: take(levels), X: take(levels), T: take(levels), created: Uint8Array.from(take(levels)) };
            y.cont = { endId: jp.getM(e.t).endId, V: take(e.ends * levels), P: take(e.ends * levels), X: take(e.ends * levels), T: take(e.ends * levels) };
            solved.set(wKey(e.n, e.mask, e.t, y.f), y); pending.push([y, e.skip]);
        }
        for (const [y, k] of pending) y.skip = k ? solved.get(k) : null;
        return head.entries.length;
    }
    return { W, plan, rollouts, lookup, save, load, stats: () => ({ ...stats, solved: solved.size }) };
}

// the belt's profit per day from its talismans: each modifier once, at its best copy
const beltProfit = (values, ends) => {
    const best = new Map();
    for (const t of ends) if (t) for (const l of t.lines) best.set(l.id, Math.max(best.get(l.id) ?? 0, Math.max(0, values[l.id]?.[l.grade - 1] ?? 0)));
    let p = 0; for (const v of best.values()) p += v;
    return p;
};
