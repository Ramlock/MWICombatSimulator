// The whole belt planned together: up to `slots` talismans, rolled one after another, never the same modifier twice on the belt (the
// best copy counts) and at most one unique per talisman. What the belt maximises is H x (belt profit per day) - (Coin spent), over the
// slots jointly: when a slot decides whether to stop, the value of stopping is its own profit plus what the slots still to roll can
// still earn (W below). So a slot keeps a valued unique another slot would otherwise have to roll, and rolls on only when that pays
// for the whole belt.
//
//   W(0, U, t) = 0
//   slot with n slots to go, uniques U and t members of each tier already on the belt:
//     stop value of state s = H x profit_U(s) + W(n - 1, U + unique(s), t + tiers(s))
//   W(n, U, t) = max( W(n - 1, U, t)  (leave this slot empty),  value of a fresh talisman under that slot's solved policy )
//
// profit_U counts the uniques in U as 0 (a second copy adds nothing). Every valued unique is its own class, so a unique already on
// the belt changes only its value (to 0), never the draw odds. Plain modifiers stay in tiers (collapse.mjs); the members of a tier the
// earlier slots hold count as "other" in a later slot's model, so its draw odds are exact: one set of odds per tier-usage vector t.
//
// W is solved only where the plan goes. A (U, t) nobody solved yet counts at an optimistic estimate (see bound); the slot is solved, the
// ends its plan reaches (at least reachTol of the runs) are solved exactly, and the slot is solved again until every end it reaches is
// exact. An end left unsolved was too poor even at its optimistic estimate.
// "Slot by slot" (joint: false) is the same machinery with W = 0: each slot plans as if it were the last, over what the earlier left.
import { makeClasses, FIRST_KEPT } from './collapse.mjs';
import { buildModel, solveValues, propagate, movePrices, MOVE, MOVE_NAME } from './solver.mjs';
import { collapsedIndex, classIn, fullProfit, rollout, seeded, meanCi } from './rollout.mjs';
import { foldPaths } from './paths.mjs';

export function makeJointPlanner({ rules, values, prices, opts = {} }) {
    // opts.top, the choosier Focus (collapse.mjs): by default the 9 best plain lines (3 slots of 3 lines) are the first group, with two
    // groups or more; 0 turns it off (the near-equal split)
    const nTiers = opts.tiers ?? 2;
    const cls0 = makeClasses(rules, values, null, { tiers: nTiers, uniques: opts.uniques ?? Infinity, top: opts.top ?? (nTiers >= 2 ? 9 : 0) });
    const mp = movePrices(rules, prices);
    const G = rules.maxGrade, C = cls0.classes.length;
    const uniqueCls = cls0.classes.map((_, i) => i).filter((i) => i >= FIRST_KEPT && cls0.classes[i].unique);
    const tierCls = cls0.classes.map((_, i) => i).filter((i) => i >= FIRST_KEPT && !cls0.classes[i].unique);
    const bitOf = new Map(uniqueCls.map((c, b) => [c, b]));
    // a modifier already on another talisman of the belt: a unique keeps its own class (its value is 0 for this slot), a plain one is other
    const cmap = { classOf: cls0.classOf, usedClass: (id) => (rules.byId[id]?.unique ? cls0.classOf.get(id) ?? 1 : 0) };
    const maskOfTalisman = (t) => (t ? t.lines.reduce((m, l) => (bitOf.has(cls0.classOf.get(l.id)) ? m | (1 << bitOf.get(cls0.classOf.get(l.id))) : m), 0) : 0);

    // ---- one set of draw odds per tier-usage vector t (t[i] = members of tierCls[i] the earlier slots hold), on one state space ----
    const zeroT = tierCls.map(() => 0), tKey = (t) => t.join(',');
    const focusOptions = []; // every set of whole tiers; which of them fit the focus limit depends on t
    for (let mask = 1; mask < (1 << tierCls.length); mask++) focusOptions.push(tierCls.filter((_, b) => mask & (1 << b)));
    const clsFor = (t) => {
        let moved = 0;
        const classes = cls0.classes.map((c, i) => { const j = tierCls.indexOf(i); if (j < 0 || !t[j]) return c; moved += t[j]; return { ...c, m: c.m - t[j] }; });
        if (moved) { const o = classes[0]; classes[0] = { ...o, m: o.m + moved, wPerType: (o.m * o.wPerType + moved) / (o.m + moved) }; }
        const focusOk = focusOptions.map((set) => { const m = set.reduce((a, i) => a + classes[i].m, 0); return m > 0 && m <= rules.focusPickLimit && set.every((i) => classes[i].m > 0); });
        return { ...cls0, classes, focusOptions, focusOk };
    };
    let base = null; // the state space, with what each state holds
    const getBase = () => {
        if (base) return base;
        const cls = clsFor(zeroT), model = buildModel(rules, cls), T = tierCls.length;
        model.focusOk = cls.focusOk;
        const stateBit = new Int32Array(model.nS), tierCount = new Int8Array(model.nS * T), endId = new Int32Array(model.nS), endsList = [], ids = new Map();
        for (let s = 0; s < model.nS; s++) {
            for (const kd of model.kinds[s]) {
                const c = model.classOfKind(kd);
                if (bitOf.has(c)) stateBit[s] = 1 << bitOf.get(c);
                const j = tierCls.indexOf(c); if (j >= 0) tierCount[s * T + j]++;
            }
            const tc = Array.from(tierCount.subarray(s * T, s * T + T)), k = stateBit[s] + '|' + tKey(tc);
            if (!ids.has(k)) { ids.set(k, endsList.length); endsList.push({ bit: stateBit[s], tc }); }
            endId[s] = ids.get(k);
        }
        base = { model, endId, endsList, profits: new Map() };
        models.set(tKey(zeroT), { t: zeroT.slice(), cls, model, ...base });
        return base;
    };
    const models = new Map(), scratch = {};
    const getM = (t) => {
        const b = getBase(), k = tKey(t);
        let M = models.get(k);
        if (M && k !== tKey(zeroT)) { models.delete(k); models.set(k, M); }
        if (!M) {
            // only the last few sets of odds are kept; the base stays, and a set needed again is worked out again
            if (models.size > (opts.maxModels ?? 5)) models.delete([...models.keys()].find((x) => x !== tKey(zeroT)));
            const cls = clsFor(t);
            M = { t: t.slice(), cls, model: b.model.reweigh(cls.classes, cls.focusOk), ...{ endId: b.endId, endsList: b.endsList, profits: b.profits } };
            models.set(k, M);
        }
        return M;
    };
    const profitFor = (M, mask) => {
        let p = M.profits.get(mask);
        if (p) return p;
        const pg = M.cls.classes.map((c, i) => (bitOf.has(i) && (mask >> bitOf.get(i)) & 1 ? null : c.valueG));
        const { model } = M;
        p = new Float64Array(model.nS);
        for (let s = 0; s < model.nS; s++) { let v = 0; for (const kd of model.kinds[s]) { const g = pg[model.classOfKind(kd)]; if (g) v += g[model.gradeOfKind(kd) - 1]; } p[s] = v; }
        M.profits.set(mask, p);
        return p;
    };
    const label = (M, s) => M.model.kinds[s].map((kd) => M.cls.classes[M.model.classOfKind(kd)].name + ' G' + M.model.gradeOfKind(kd) + (M.model.lock[s] === kd ? ' (locked)' : '')).join(', ');

    // ---- the solutions for one H ----
    const perH = new Map();
    const atH = (H) => { let h = perH.get(H); if (!h) { h = { entries: new Map(), W: new Map(), recent: new Map() }; perH.set(H, h); } return h; };
    const wKey = (n, mask, t) => n + '|' + mask + '|' + tKey(t);
    // what n more slots are worth with (mask, t) already on the belt; may be preloaded (importW) so a lookup solves only its own slot
    function W(H, n, mask, t) {
        if (n <= 0) return 0;
        const h = atH(H), k = wKey(n, mask, t);
        if (!h.W.has(k)) { const e = entry(H, n, mask, t, true); h.W.set(k, { n, mask, t: t.slice(), best: bestLeft(n, mask, t), v: Math.max(W(H, n - 1, mask, t), e.createV) }); }
        return h.W.get(k).v;
    }
    // the most profit per day n more slots could add, every line at the top grade (one unique or none per slot, the rest the best tiers
    // left), and how many valued lines that takes
    const topG = (c) => cls0.classes[c].valueG[G - 1];
    function bestLeft(n, mask, t) {
        const plain = tierCls.flatMap((c, j) => Array.from({ length: Math.max(0, cls0.classes[c].m - t[j]) }, () => topG(c))).sort((a, b) => b - a);
        const uniq = uniqueCls.filter((c) => !((mask >> bitOf.get(c)) & 1)).map(topG).sort((a, b) => b - a);
        const sum = (l, k) => l.slice(0, k).reduce((a, x) => a + x, 0);
        let best = { profit: 0, lines: 0 };
        for (let u = 0; u <= Math.min(n, uniq.length); u++) {
            const profit = sum(uniq, u) + sum(plain, n * rules.maxLines - u);
            if (profit > best.profit) best = { profit, lines: u + Math.min(plain.length, n * rules.maxLines - u) };
        }
        return best;
    }
    // an optimistic estimate of it from what is solved, the lower of two: fewer modifiers used is never worse, and n slots are worth at
    // most one slot plus n - 1; or the best belt still possible less what solved belts of n slots fell short of their own best by. That
    // shortfall is taken only from belts that needed no more valued lines, and shrinks with the profit at stake, so it stays on the low
    // side (opts.pureBound leaves it out: a true upper bound, many more solves; the test compares the two)
    function bound(H, n, mask, t) {
        if (n <= 0) return 0;
        const h = atH(H), x = h.W.get(wKey(n, mask, t));
        if (x) return x.v;
        if (n === 1) W(H, 1, 0, zeroT);
        let b = n > 1 ? bound(H, n - 1, mask, t) + bound(H, 1, mask, t) : Infinity, gap = Infinity;
        const left = bestLeft(n, mask, t);
        for (const y of h.W.values()) {
            if (y.n !== n) continue;
            if (y.best.lines <= left.lines) gap = Math.min(gap, 0.9 * (H * y.best.profit - y.v) * Math.min(1, left.profit / Math.max(1e-9, y.best.profit)));
            if (y.v < b && (y.mask & mask) === y.mask && y.t.every((q, j) => q <= t[j])) b = y.v;
        }
        return Math.max(0, Math.min(b, H * left.profit - (gap < Infinity && !opts.pureBound ? gap : 0)));
    }
    let solves = 0, solveSeconds = 0;
    const reachTol = opts.reachTol ?? 0.02, rareShare = opts.rareShare ?? 0.01;
    // entry: the policy of a slot with n slots to go (joint) or of any slot of the slot-by-slot plan (joint false: no continuation),
    // uniques `mask` and tier members t already on the belt; with its exact expected result from no talisman (Method A), or from state
    // `from` when given (then what that start reaches is solved too, and the result is e.from).
    function entry(H, n, mask, t, joint, from = -1) {
        if (!joint) n = 1;
        const h = atH(H), k = wKey(n, mask, t);
        let e = h.entries.get(k);
        if (e && from < 0) return e;
        const M = getM(t), { model, endId, endsList } = M, nS = model.nS, T = tierCls.length;
        const prof = profitFor(M, mask);
        const skip = W(H, n - 1, mask, t);
        // a later slot's tiers cannot hold more members than there are, so an end beyond that is never reached
        const ends = endsList.map((x) => ({ mask: mask | x.bit, t: x.tc.map((q, j) => t[j] + q) }));
        const possible = ends.map((x) => x.t.every((q, j) => q <= cls0.classes[tierCls[j]].m));
        let sol, A, F = null;
        for (let round = 0; ; round++) {
            const cont = ends.map((x, i) => (n > 1 && possible[i] ? bound(H, n - 1, x.mask, x.t) : 0));
            const stop = new Float64Array(nS);
            for (let s = 0; s < nS; s++) stop[s] = H * prof[s] + cont[endId[s]];
            // start from below: a solved slot with the same odds, lowered by the most any stop value fell, can never be above this one
            let init = null, drop = Infinity, near = null;
            const recent = h.recent.get(tKey(t)) ?? [];
            for (const x of recent) { let d = -Infinity; for (let s = 0; s < nS; s++) { const q = x.stop[s] - stop[s]; if (q > d) d = q; } if (d < drop) { drop = d; near = x; } }
            if (near) { init = stop.slice(); for (let s = 0; s < nS; s++) { const q = near.V[s] - drop; if (q > init[s]) init[s] = q; } }
            const t0 = Date.now();
            sol = solveValues(model, mp, H, { stop, init, scratch });
            solves++; solveSeconds += (Date.now() - t0) / 1000;
            h.recent.delete(tKey(t)); h.recent.set(tKey(t), [{ stop, V: sol.V }, ...recent].slice(0, 2));
            if (h.recent.size > 8) h.recent.delete(h.recent.keys().next().value);
            const createV = sol.keyV[model.createKey];
            A = { creates: createV > skip, cost: 0, profit: 0, uses: new Float64Array(MOVE_NAME.length), ends: new Map(), endLabels: [] };
            const need = new Map();
            const run = (start) => {
                const r = propagate(model, sol, start, { profit: prof }), mass = new Float64Array(ends.length);
                for (let s = 0; s < nS; s++) if (r.final[s] > 0) mass[endId[s]] += r.final[s];
                if (n > 1) mass.forEach((p, i) => { if (p >= reachTol && !h.W.has(wKey(n - 1, ends[i].mask, ends[i].t))) need.set(i, ends[i]); });
                return { r, mass };
            };
            if (A.creates) {
                const { r, mass } = run({ fresh: true }), lab = new Map();
                mass.forEach((p, i) => { if (p > 0) { const gk = ends[i].mask + '|' + tKey(ends[i].t), g = A.ends.get(gk) || { ...ends[i], p: 0 }; g.p += p; A.ends.set(gk, g); } });
                for (let s = 0; s < nS; s++) if (r.final[s] > 1e-4) { const L = label(M, s); lab.set(L, (lab.get(L) || 0) + r.final[s]); }
                Object.assign(A, { cost: r.cost, profit: r.profit, uses: r.uses, endLabels: [...lab].sort((a, b) => b[1] - a[1]).slice(0, 6), left: r.left });
            }
            if (from >= 0) { const { r } = run({ state: from }); F = { cost: r.cost, profit: r.profit }; }
            if (!need.size || round >= 30) break;
            for (const x of need.values()) W(H, n - 1, x.mask, x.t);
        }
        // a policy is played on the shared state space: it keeps its classes, not its odds
        e = { n, mask, t: t.slice(), M: { ...M, model: getBase().model }, createV: sol.keyV[model.createKey], skip, A, from: F, sol: { V: sol.V, move: sol.move, arg: sol.arg, keyV: sol.keyV, eps: sol.eps } };
        h.entries.set(k, e);
        return e;
    }

    // the policy a group of runs plays: its own, or for a rare group (share of the runs under rareShare) the nearest policy already solved
    // for the same uniques with a few more tier members used, which never counts on a member that is gone
    function policyFor(H, n, mask, t, joint, share) {
        if (!joint) n = 1;
        const h = atH(H);
        if (share >= rareShare || h.entries.has(wKey(n, mask, t))) return entry(H, n, mask, t, joint);
        const ok = clsFor(t).focusOk.join();
        let best = null, bd = Infinity;
        for (const e of h.entries.values()) {
            if (e.n !== n || e.mask !== mask || !e.t.every((q, j) => q >= t[j]) || e.M.cls.focusOk.join() !== ok) continue;
            const d = e.t.reduce((a, q, j) => a + q - t[j], 0);
            if (d < bd) { bd = d; best = e; }
        }
        return best && bd <= 3 ? best : entry(H, n, mask, t, joint);
    }
    const bySize = (a, b) => b.p - a.p; // the common groups first, so the rare ones find a solved neighbour

    // ---- Method A for the belt: exact over what each slot ends with (uniques and tier members used), groups under pruneTol dropped ----
    function planA(H, slots = 3, joint = true, pruneTol = 0.002) {
        const out = { H, joint, cost: 0, profit: 0, pruned: 0, slots: Array.from({ length: slots }, () => ({ prob: 0, created: 0, cost: 0, profit: 0, uses: new Float64Array(MOVE_NAME.length), ends: new Map() })) };
        let level = new Map([['0|' + tKey(zeroT), { mask: 0, t: zeroT, p: 1 }]]);
        for (let k = 0; k < slots; k++) {
            const next = new Map(), S = out.slots[k];
            for (const g of [...level.values()].sort(bySize)) {
                const e = policyFor(H, slots - k, g.mask, g.t, joint, g.p);
                S.prob += g.p;
                const add = (gk, x) => { const y = next.get(gk) || { mask: x.mask, t: x.t, p: 0 }; y.p += x.p; next.set(gk, y); };
                if (!e.A.creates) { add(g.mask + '|' + tKey(g.t), g); continue; }
                S.created += g.p; S.cost += g.p * e.A.cost; S.profit += g.p * e.A.profit;
                for (let m = 0; m < MOVE_NAME.length; m++) S.uses[m] += g.p * e.A.uses[m];
                for (const [l, p] of e.A.endLabels) S.ends.set(l, (S.ends.get(l) || 0) + g.p * p);
                out.cost += g.p * e.A.cost; out.profit += g.p * e.A.profit;
                for (const x of e.A.ends.values()) { const t2 = x.t.map((q, j) => q - e.t[j] + g.t[j]); add(x.mask + '|' + tKey(t2), { mask: x.mask, t: t2, p: g.p * x.p }); }
            }
            if (k === slots - 1) break;
            let kept = 0; for (const g of next.values()) if (g.p >= pruneTol) kept += g.p;
            level = new Map();
            for (const [gk, g] of next) { if (g.p < pruneTol) { out.pruned += g.p; continue; } level.set(gk, { ...g, p: g.p / kept }); }
        }
        out.value = H * out.profit - out.cost;
        return out;
    }

    // ---- Method B: rollouts of the plan on the full talismans (real per-modifier values, real draws) ----
    // Returns Coin (mean ± 99 %, quantiles with their 99 % intervals), the belt's real profit per day (each modifier once, at its best
    // copy), the tier-valued profit (what Method A computes), the objective H x real profit - Coin per run, the waste count (a valued line
    // rolled away on one slot while no earlier slot held it, and a later slot ends holding the same modifier at the same or a lower grade),
    // and with o.trace the paths each slot took, for the drawings. The runs go slot by slot, grouped by what the earlier slots hold, so
    // each slot policy is solved once.
    function planB(H, slots = 3, n = 2000, seed = 1, joint = true, o = {}) {
        const rng = seeded(seed);
        const usesSum = new Float64Array(MOVE_NAME.length);
        let truncated = 0;
        const groupCounts = [];
        const paths = o.trace ? Array.from({ length: slots }, () => []) : null;
        const runs = Array.from({ length: n }, () => ({ used: new Set(), mask: 0, t: zeroT.slice(), cost: 0, tierP: 0, ends: [], lost: [] }));
        for (let k = 0; k < slots; k++) {
            const groups = new Map();
            for (const r of runs) { const gk = r.mask + '|' + tKey(r.t); if (!groups.has(gk)) groups.set(gk, []); groups.get(gk).push(r); }
            groupCounts.push(groups.size);
            for (const list of [...groups.values()].sort((a, b) => b.length - a.length)) {
                const e = policyFor(H, slots - k, list[0].mask, list[0].t, joint, list.length / n), M = e.M;
                const skip = joint ? e.skip : 0;
                for (const r of list) {
                    const { used } = r;
                    const focusIds = (f) => new Set(M.cls.focusOptions[f].flatMap((c) => M.cls.classes[c].members).filter((id) => !used.has(id)));
                    const steps = [];
                    const trace = (a, b, m, tries) => {
                        if (b === 'stop') return;
                        // a line given up: a step down when the talisman is worth less after the roll (otherwise a better or equal line took its place)
                        if (a) for (const l of a.lines) if (!b.lines.some((x) => x.id === l.id) && !used.has(l.id) && (values[l.id]?.[l.grade - 1] ?? 0) > 0) r.lost.push({ k, id: l.id, g: l.grade, down: fullProfit(values, b, used) < fullProfit(values, a, used), ...(o.drops ? { move: MOVE_NAME[m], from: a, to: b, planned: [a, b].map((x) => profitFor(M, r.mask)[collapsedIndex(M.model, cmap, x, used)]), own: [a, b].map((x) => fullProfit(values, x, used)) } : {}) });
                        if (paths) steps.push({ move: m, tries, s: collapsedIndex(M.model, cmap, b, used) });
                    };
                    const res = rollout(M.model, e.sol, { rules, cmap, used, mp, focusIds, skipBelow: skip, trace }, null, rng);
                    if (paths) paths[k].push({ mask: r.mask, steps });
                    if (res.truncated) truncated++;
                    r.cost += res.cost;
                    for (let m = 0; m < MOVE_NAME.length; m++) usesSum[m] += res.uses[m];
                    r.ends.push(res.end);
                    if (res.end) {
                        r.tierP += profitFor(M, r.mask)[collapsedIndex(M.model, cmap, res.end, used)];
                        r.mask |= maskOfTalisman(res.end);
                        for (const l of res.end.lines) { if (used.has(l.id)) continue; used.add(l.id); const j = tierCls.indexOf(cls0.classOf.get(l.id)); if (j >= 0) r.t[j]++; }
                    }
                }
            }
        }
        let wasteU = 0, wasteP = 0, wasteTop = 0;
        const drops = []; // with o.drops: every plain line given up for a worse talisman and rolled again later, with the roll that gave it up
        const costs = [], realP = [], tierP = [], obj = [];
        for (const r of runs) {
            const best = new Map();
            for (const t of r.ends) if (t) for (const l of t.lines) best.set(l.id, Math.max(best.get(l.id) ?? 0, Math.max(0, values[l.id]?.[l.grade - 1] ?? 0)));
            let rp = 0; for (const v of best.values()) rp += v;
            let wu = false, wp = false, wt = false;
            for (const x of r.lost) for (let k2 = x.k + 1; k2 < slots; k2++) {
                const l = r.ends[k2]?.lines.find((y) => y.id === x.id);
                if (l && l.grade <= x.g) { if (rules.byId[x.id].unique) wu = true; else { wp = true; if (x.down) { wt = true; if (o.drops) drops.push({ run: runs.indexOf(r), again: k2, ...x }); } } }
            }
            wasteU += wu; wasteP += wp; wasteTop += wt;
            costs.push(r.cost); realP.push(rp); tierP.push(r.tierP); obj.push(H * rp - r.cost);
        }
        const out = {
            H, joint, n, cost: meanCi(costs), realProfit: meanCi(realP), tierProfit: meanCi(tierP), objective: meanCi(obj),
            costQuantiles: quantilesCi(costs.slice().sort((a, b) => a - b)), uses: [...usesSum].map((u) => u / n), truncated, groupCounts,
            waste: { uniqueRuns: wasteU, plainRuns: wasteP, plainDownRuns: wasteTop, n },
        };
        if (o.drops) out.drops = drops;
        if (paths) out.paths = paths.map((runs) => foldPaths({ model: getBase().model, classes: cls0.classes, bitOf, runs, cut: o.drawCut ?? 0.01 }));
        return out;
    }

    // ---- the lookup: what to do next with one talisman ----
    // talisman: { lines: [{ id, grade }], lock } or null; belt: the talismans already finished on the other slots.
    // Returns { action: 'stop' | 'leave empty' | 'create' | a move name, focus: [ids], bindLine, value, stopValue, state, expected }.
    function lookup(H, talisman, belt = [], slots = 3) {
        const used = new Set(), t = zeroT.slice(), k = belt.length;
        let mask = 0;
        for (const b of belt) { mask |= maskOfTalisman(b); for (const l of b.lines) { if (used.has(l.id)) continue; used.add(l.id); const j = tierCls.indexOf(cls0.classOf.get(l.id)); if (j >= 0) t[j]++; } }
        if (k >= slots) throw new Error('the belt is already full');
        const n = slots - k, M = getM(t);
        if (!talisman) {
            const e = entry(H, n, mask, t, true);
            if (e.createV <= e.skip) return { action: 'leave empty', value: e.skip };
            return { action: 'create', value: e.createV, expected: { cost: e.A.cost, profit: e.A.profit } };
        }
        const s = collapsedIndex(M.model, cmap, talisman, used), e = entry(H, n, mask, t, true, s), m = e.sol.move[s], arg = e.sol.arg[s];
        const end = M.endsList[M.endId[s]];
        const out = { action: m === MOVE.STOP ? 'stop' : MOVE_NAME[m], value: e.sol.V[s], stopValue: H * profitFor(M, mask)[s] + bound(H, n - 1, mask | end.bit, t.map((q, j) => q + end.tc[j])), state: label(M, s), expected: e.from };
        if (m === MOVE.FOCUS) out.focus = M.cls.focusOptions[M.model.keyFocus[arg]].flatMap((c) => M.cls.classes[c].members).filter((id) => !used.has(id));
        if (m === MOVE.BIND) { const lk = M.model.lock[arg]; out.bindLine = talisman.lines.findIndex((l) => classIn(cmap, l.id, used) * G + l.grade - 1 === lk); }
        return out;
    }

    const exportW = (H) => [...atH(H).W.values()];
    const importW = (H, list) => { for (const x of list) atH(H).W.set(wKey(x.n, x.mask, x.t), x); };
    const dropH = (H) => perH.delete(H);
    const stats = () => ({ solves, solveSeconds, models: models.size });
    return { rules, values, cls: cls0, C, cmap, uniqueCls, tierCls, mp, getM, profitFor, bestLeft, maskOfTalisman, label, entry, W, planA, planB, lookup, exportW, importW, dropH, stats };
}

// The 99 % confidence interval of the p10, p50, p90 and p99 of a sorted sample (order statistics, normal approximation of the binomial).
export function quantilesCi(sorted) {
    const n = sorted.length, at = (i) => sorted[Math.min(n - 1, Math.max(0, i))];
    const q = (p) => { const h = 2.5758 * Math.sqrt(n * p * (1 - p)); return { value: at(Math.floor(p * n)), lo: at(Math.floor(p * n - h)), hi: at(Math.ceil(p * n + h)) }; };
    return { p10: q(0.1), p50: q(0.5), p90: q(0.9), p99: q(0.99) };
}
