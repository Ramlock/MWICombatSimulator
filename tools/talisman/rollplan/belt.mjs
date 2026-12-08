// The whole belt planned together (design section 10 item 10): up to `slots` talismans, never the same modifier twice on the
// belt (a unique counts once, P13). The slots are worked one after another; each slot is solved by Method A over the modifiers the
// earlier slots left free (their classes shrink and the used modifiers count as "other"), and the belt's expected Coin and profit per
// day are summed exactly over the distribution of what each earlier slot ends on (branches under `pruneTol` are dropped and reported).
// Every slot shares one exchange rate H, so the belt maximises H x profit - cost as a whole.
import { makeClasses, FIRST_KEPT } from './collapse.mjs';
import { buildModel, solveValues, propagate, movePrices, MOVE_NAME } from './solver.mjs';
import { collapsedIndex, classIn, fullProfit, rollout, seeded, meanCi } from './rollout.mjs';

export function makeBeltPlanner({ rules, values, prices, opts = {} }) {
    const cls0 = makeClasses(rules, values, null, opts);
    const C = cls0.classes.length;
    const mp = movePrices(rules, prices);
    const models = new Map(), sols = new Map();
    const qKey = (q) => q.join(',');
    // the classes of a slot after the earlier slots used q[c] modifiers of class c: those modifiers join "other" (worth nothing here)
    const clsFor = (q) => {
        const add = [{ m: 0, w: 0 }, { m: 0, w: 0 }];
        const classes = cls0.classes.map((c, i) => {
            if (i < FIRST_KEPT) return c;
            const to = add[c.unique ? 1 : 0]; to.m += q[i]; to.w += q[i] * c.wPerType;
            return { ...c, m: c.m - q[i] };
        });
        for (const j of [0, 1]) { const o = classes[j]; if (add[j].m) classes[j] = { ...o, m: o.m + add[j].m, wPerType: (o.m * o.wPerType + add[j].w) / (o.m + add[j].m) }; }
        const tierIdx = classes.map((c, i) => i).filter((i) => i >= FIRST_KEPT && !classes[i].unique && classes[i].m > 0);
        const focusOptions = [];
        for (let mask = 1; mask < (1 << tierIdx.length); mask++) {
            const set = tierIdx.filter((_, b) => mask & (1 << b));
            if (set.reduce((s, i) => s + classes[i].m, 0) <= rules.focusPickLimit) focusOptions.push(set);
        }
        return { classes, classOf: cls0.classOf, usedClass: cls0.usedClass, focusOptions };
    };
    // opts.maxModels bounds the memory: the least recently used slot model (and its solved values) is dropped beyond it
    const maxModels = opts.maxModels ?? Infinity;
    const getModel = (q) => {
        const k = qKey(q);
        let e = models.get(k);
        if (e) { models.delete(k); models.set(k, e); return e; }
        const cls = clsFor(q);
        e = { cls, model: buildModel(rules, cls) };
        models.set(k, e);
        while (models.size > maxModels) {
            const old = models.keys().next().value; models.delete(old);
            for (const sk of [...sols.keys()]) if (sk.startsWith(old + '|')) sols.delete(sk);
        }
        return e;
    };
    const getSol = (q, H) => { const k = qKey(q) + '|' + H; const m = getModel(q).model; if (!sols.has(k)) sols.set(k, solveValues(m, mp, H)); return sols.get(k); };
    // a full talisman in a slot's model, for Method A (which does not know which members of a class are used: a class holding more
    // lines than it has free members keeps its best lines and the rest count as other)
    const indexA = (model, cls, t) => {
        const G = model.G, room = cls.classes.map((c) => c.m);
        const lines = t.lines.map((l, i) => ({ i, id: l.id, c: classIn(cls0, l.id, null), g: l.grade })).sort((a, b) => b.g - a.g);
        for (const l of lines) { if (l.c >= FIRST_KEPT) { if (room[l.c] > 0) room[l.c]--; else l.c = cls0.usedClass(l.id); } }
        lines.sort((a, b) => a.i - b.i);
        const kinds = lines.map((l) => l.c * G + l.g - 1);
        return model.idxOf(kinds.slice().sort((a, b) => a - b), t.lock >= 0 ? kinds[t.lock] : -1);
    };
    // the best start of a slot: a fresh talisman or one of the free inventory talismans, by its value V
    const bestStart = (model, cls, sol, inventory, usedInv) => {
        let best = { fresh: true, v: Math.max(0, sol.keyV[model.createKey]), inv: -1 };
        inventory.forEach((t, i) => { if (usedInv.has(i)) return; const s = indexA(model, cls, t), v = sol.V[s]; if (v > best.v) best = { state: s, v, inv: i }; });
        return best;
    };

    // Method A for the belt at exchange rate H.
    function planA(H, inventory = [], slots = 3, pruneTol = 0.002) {
        const out = { H, cost: 0, profit: 0, pruned: 0, slots: Array.from({ length: slots }, () => ({ prob: 0, cost: 0, profit: 0, uses: new Float64Array(MOVE_NAME.length), starts: {}, ends: new Map() })) };
        const rec = (k, q, usedInv, prob) => {
            if (k === slots) return;
            const { model, cls } = getModel(q), sol = getSol(q, H);
            const st = bestStart(model, cls, sol, inventory, usedInv);
            const r = propagate(model, sol, st.fresh ? { fresh: true } : { state: st.state });
            const S = out.slots[k];
            S.prob += prob; S.cost += prob * r.cost; S.profit += prob * r.profit;
            for (let m = 0; m < r.uses.length; m++) S.uses[m] += prob * r.uses[m];
            const sk = st.fresh ? 'fresh' : 'inventory ' + st.inv; S.starts[sk] = (S.starts[sk] || 0) + prob;
            out.cost += prob * r.cost; out.profit += prob * r.profit;
            // group the end states by the kept classes they use
            const groups = new Map();
            let noTalisman = 1;
            for (let s = 0; s < model.nS; s++) {
                const p = r.final[s]; if (p <= 0) continue;
                noTalisman -= p;
                const q2 = q.slice();
                for (const kd of model.kinds[s]) { const c = model.classOfKind(kd); if (c >= FIRST_KEPT) q2[c]++; }
                const key = qKey(q2), g = groups.get(key) || { q: q2, p: 0 };
                g.p += p; groups.set(key, g);
                const label = model.kinds[s].map((kd) => cls.classes[model.classOfKind(kd)].name + ' G' + model.gradeOfKind(kd)).join(', ');
                S.ends.set(label, (S.ends.get(label) || 0) + prob * p);
            }
            if (noTalisman > 1e-9) { const key = qKey(q), g = groups.get(key) || { q, p: 0 }; g.p += noTalisman; groups.set(key, g); }
            const inv2 = new Set(usedInv); if (!st.fresh) inv2.add(st.inv);
            let kept = 0; for (const g of groups.values()) if (g.p >= pruneTol) kept += g.p;
            for (const g of groups.values()) {
                if (g.p < pruneTol) { out.pruned += prob * g.p; continue; }
                rec(k + 1, g.q, inv2, (prob * g.p) / kept);
            }
        };
        rec(0, new Array(C).fill(0), new Set(), 1);
        return out;
    }

    // Method B for the belt at exchange rate H: n rollouts on the full talismans under A's policies. The rollouts go slot by slot, grouped by
    // what the earlier slots used, so each slot model is needed once per group (it matters when maxModels bounds the cache).
    function planB(H, inventory = [], slots = 3, n = 2000, seed = 1) {
        const rng = seeded(seed);
        const usesSum = new Float64Array(MOVE_NAME.length);
        let truncated = 0;
        const runs = Array.from({ length: n }, () => ({ used: new Set(), usedInv: new Set(), q: new Array(C).fill(0), cost: 0, tierP: 0, realP: 0 }));
        for (let k = 0; k < slots; k++) {
            const groups = new Map();
            for (const r of runs) { const key = qKey(r.q); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
            for (const list of groups.values()) {
                const q0 = list[0].q.slice();
                const { model, cls } = getModel(q0), sol = getSol(q0, H);
                for (const r of list) {
                    const { used, usedInv, q } = r;
                    let best = { t: null, v: Math.max(0, sol.keyV[model.createKey]), inv: -1 };
                    inventory.forEach((t, i) => { if (usedInv.has(i)) return; const v = sol.V[collapsedIndex(model, cls0, t, used)]; if (v > best.v) best = { t, v, inv: i }; });
                    if (best.inv >= 0) usedInv.add(best.inv);
                    const focusIds = (f) => new Set(cls.focusOptions[f].flatMap((c) => cls.classes[c].members).filter((id) => !used.has(id)));
                    const res = rollout(model, sol, { rules, cmap: cls0, used, mp, focusIds }, best.t, rng);
                    if (res.truncated) truncated++;
                    r.cost += res.cost;
                    for (let m = 0; m < res.uses.length; m++) usesSum[m] += res.uses[m];
                    if (res.end) {
                        r.tierP += model.profit[collapsedIndex(model, cls0, res.end, used)];
                        r.realP += fullProfit(values, res.end, used);
                        for (const l of res.end.lines) { const c = classIn(cls0, l.id, used); if (c >= FIRST_KEPT) q[c]++; used.add(l.id); }
                    }
                }
            }
        }
        const costs = runs.map((r) => r.cost), tierProfits = runs.map((r) => r.tierP), realProfits = runs.map((r) => r.realP);
        const sorted = costs.slice().sort((a, b) => a - b), qt = (p) => sorted[Math.min(n - 1, Math.floor(p * n))];
        return { H, n, cost: meanCi(costs), tierProfit: meanCi(tierProfits), realProfit: meanCi(realProfits), costQuantiles: { p10: qt(0.1), p50: qt(0.5), p90: qt(0.9), p99: qt(0.99) }, uses: [...usesSum].map((u) => u / n), truncated };
    }

    // drop the solved values (one set per slot model and H); the models stay, so a run over many H keeps its memory to the models
    const clearSolutions = () => sols.clear();

    return { cls0, mp, planA, planB, getModel, getSol, models, clearSolutions };
}
