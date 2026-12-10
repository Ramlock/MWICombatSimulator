// Test: savings and Coin per day in the talisman roll planner (tools/talisman/rollplan/budget.mjs, and the income in solver.mjs).
// Closed forms, the anchors (savings large = unlimited Coin; no savings with income = the income-only plan), the Lagrangian bound,
// the worker threads against one thread, and the whole belt with savings (its plan rolled out on the full talismans, the lookup with
// Coin on hand and its command line). Synthetic values only (no player data).
// Usage: node tools/test/talisman-budget.mjs        Exit code 0 on pass, 1 on fail. Uses every core for several minutes.
import { drawProb } from '../talisman/rollplan/rules.mjs';
import { loadRules } from '../talisman/rollplan/game-data.mjs';
import { makeClasses } from '../talisman/rollplan/collapse.mjs';
import { buildModel, solveValues, propagate, evaluate, movePrices } from '../talisman/rollplan/solver.mjs';
import { collapsedIndex } from '../talisman/rollplan/rollout.mjs';
import { solveBudget, makePool } from '../talisman/rollplan/budget.mjs';
import { makeJointPlanner } from '../talisman/rollplan/joint.mjs';
import { makeBudgetBelt } from '../talisman/rollplan/joint-budget.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const rules = loadRules();
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const M = (x) => (x / 1e6).toFixed(4) + 'M';
const prices = Object.fromEntries(['basic_talisman_core', 'advanced_talisman_core', 'expert_talisman_core', 'reshaping_orb', 'reforging_orb', 'mutation_orb', 'exchange_orb', 'binding_orb', 'attunement_orb', 'focus_orb'].map((x, i) => ['/items/' + x, [20e3, 300e3, 600e3, 10e3, 300e3, 400e3, 300e3, 500e3, 500e3, 250e3][i]]));
const pool = makePool();

// ---- closed forms: one valued modifier, Reforging the only move that can be paid ----
{
    const target = rules.mods.find((m) => !m.unique && m.weight === 1).id, other = rules.mods.find((m) => !m.unique && m.id !== target).id;
    const big = Object.fromEntries(Object.keys(prices).map((k) => [k, 1e15]));
    big['/items/reforging_orb'] = 300e3;
    const mp = movePrices(rules, big), c = 300e3, H = 1000;
    // valued at G6 only: from "other G1" every roll is a fresh draw of the line, kept only on the target at G6
    {
        const cls = makeClasses(rules, { [target]: [0, 0, 0, 0, 0, 1e6] }, null, { tiers: 1, uniques: 0 }), model = buildModel(rules, cls);
        const start = collapsedIndex(model, cls, { lines: [{ id: other, grade: 1 }], lock: -1 }), p = drawProb(rules, new Set(), target) * rules.gradeOdds(6)[5], q = 1 - p;
        // savings b and no income: n = floor(b / c) orbs at most; V = (H x 1e6 - c / p) x (1 - q^n), Coin c (1 - q^n) / p
        const levels = 601, r = await solveBudget(model, mp, H, { income: 0, levels, capture: [0, 30, 299, 300, 600], pool });
        let ok = true, why = '';
        for (const L of [0, 30, 299, 300, 600]) {
            const n = Math.floor((L * 1e4) / c), hit = 1 - q ** n, want = (H * 1e6 - c / p) * hit, got = r.capture.get(L);
            if (!near(got.V[start], want, 1e-9) || !near(got.X[start], (c * hit) / p, 1e-9) || !near(got.P[start], 1e6 * hit, 1e-9)) { ok = false; why = JSON.stringify({ L, V: got.V[start], want, X: got.X[start], P: got.P[start] }); }
        }
        check('closed form, savings only: value (H x profit - cost) x (1 - (1 - p)^n), Coin and profit too, for 0 to 20 orbs paid for', ok, why);
        // income I, no savings: each orb waits c / I days; V = d (p H 1e6 - c) / (1 - d + d p), d = e^(-c / (I H)); Coin c / p; days c / (p I)
        const I = 2e6, d = Math.exp(-c / (I * H)), sol = solveValues(model, mp, H, { income: I }), pr = propagate(model, sol, { state: start }), ev = evaluate(model, sol);
        const want = (d * (p * H * 1e6 - c)) / (1 - d + d * p);
        check(`closed form, income only: value ${M(sol.V[start])} = ${M(want)}, Coin ${M(pr.cost)} = c / p, days ${pr.days.toFixed(1)} = c / (p I)`, near(sol.V[start], want, 1e-9) && near(pr.cost, c / p, 1e-9) && near(pr.days, c / (p * I), 1e-9) && near(ev.X[start], c / p, 1e-9) && near(ev.T[start], c / (p * I), 1e-9), JSON.stringify({ V: sol.V[start], want }));
    }
    // valued at G5 (f) and G6: from the target at G5 the talisman earns f per day while the orbs are bought, and only G6 is kept
    {
        const f = 0.1e6, cls = makeClasses(rules, { [target]: [0, 0, 0, 0, f, 1e6] }, null, { tiers: 1, uniques: 0 }), model = buildModel(rules, cls);
        const start = collapsedIndex(model, cls, { lines: [{ id: target, grade: 5 }], lock: -1 }), p = drawProb(rules, new Set(), target) * rules.gradeOdds(6)[5];
        const I = 1e6, d = Math.exp(-c / (I * H)), want = (H * f * (1 - d) - c * d + d * p * H * 1e6) / (1 - d + d * p);
        const sol = solveValues(model, mp, H, { income: I });
        check(`closed form, profit while waiting: value ${M(sol.V[start])} = ${M(want)} (stopping is worth ${M(H * f)})`, near(sol.V[start], want, 1e-9) && want > H * f, JSON.stringify({ V: sol.V[start], want }));
        // and the budget pass at b = 0 (every move waits on the income) gives the same
        const r = await solveBudget(model, mp, H, { income: I, levels: 1, capture: [0], pool });
        check('closed form, profit while waiting: the budget pass with no savings gives the same value', near(r.capture.get(0).V[start], want, 1e-9));
    }
}

// ---- the anchors and the bound on a small model (four valued modifiers in one tier) ----
const values = {};
rules.mods.filter((m) => !m.unique).slice(0, 4).forEach((m, i) => { values[m.id] = [1, 1.5, 2, 2.5, 3, 4].map((x) => (x / 4) * (1.3e6 - i * 0.1e6)); });
const cls = makeClasses(rules, values, null, { tiers: 1, uniques: 0 }), model = buildModel(rules, cls), mp = movePrices(rules, prices), H = 20;
const unl = solveValues(model, mp, H), unlR = propagate(model, unl, { fresh: true }), unlV = Math.max(0, unl.keyV[model.createKey]);
const levels = Math.ceil((2.5 * unlR.cost) / 1e4) + 1, top = levels - 1;
console.log(`small model: ${model.nS} states, unlimited Coin at H ${H}: value ${M(unlV)}, Coin ${M(unlR.cost)}; ${levels} levels (to ${M(top * 1e4)} of savings)`);
{
    const r = await solveBudget(model, mp, H, { income: 0, levels, pool });
    check(`savings only, large savings: value ${M(r.fresh.V[top])} within 0.1 % of unlimited Coin ${M(unlV)}`, r.fresh.V[top] <= unlV * (1 + 1e-9) && r.fresh.V[top] >= unlV * 0.999);
    let mono = true, within = true;
    for (let L = 1; L < levels; L++) { if (r.fresh.V[L] < r.fresh.V[L - 1] - 1e-6) mono = false; if (r.fresh.X[L] > L * 1e4 * (1 + 1e-9) + 1e-6) within = false; }
    check('savings only: more savings is never worth less', mono);
    check('savings only: the plan never spends more than the savings (expected Coin <= savings at every level)', within);
    // Lagrangian bound: with the Coin priced at 1 + lambda, V_b <= (H / H') V_H' + (H / H' - 1) b for every H' <= H
    const bounds = [1, 2, 3, 5, 7, 10, 15, 20].map((h) => Math.max(0, solveValues(model, mp, h).keyV[model.createKey]) * (H / h));
    let under = true, why = '', gapMin = Infinity, gapMax = 0;
    for (let L = 0; L < levels; L++) {
        const b = L * 1e4, hs = [1, 2, 3, 5, 7, 10, 15, 20], bound = Math.min(...bounds.map((x, i) => x + (H / hs[i] - 1) * b));
        if (r.fresh.V[L] > bound * (1 + 1e-9) + 1e-6) { under = false; why = JSON.stringify({ L, V: r.fresh.V[L], bound }); }
        if (L > 0 && r.fresh.V[L] > 0) { const gp = bound / r.fresh.V[L] - 1; gapMin = Math.min(gapMin, gp); gapMax = Math.max(gapMax, gp); }
    }
    check(`savings only: the exact value under the Lagrangian bound at every level (bound above it by ${(100 * gapMin).toFixed(2)} % to ${(100 * gapMax).toFixed(1)} %)`, under, why);
}
{
    const I = 2e5, r = await solveBudget(model, mp, H, { income: I, levels, capture: [0], pool }), s0 = r.base.sol, c0 = r.capture.get(0), r0 = propagate(model, s0, { fresh: true });
    let worst = 0;
    for (let s = 0; s < model.nS; s++) worst = Math.max(worst, Math.abs(c0.V[s] - s0.V[s]) / Math.max(1, Math.abs(s0.V[s])));
    check(`savings and income, no savings: every state's value is the income-only plan's (worst ${worst.toExponential(1)} relative)`, worst < 1e-9);
    check(`savings and income, no savings: value ${M(r.fresh.V[0])}, Coin ${M(r.fresh.X[0])}, days ${r.fresh.T[0].toFixed(2)} = the income-only plan's ${M(Math.max(0, s0.keyV[model.createKey]))}, ${M(r0.cost)}, ${r0.days.toFixed(2)}`, near(r.fresh.V[0], Math.max(0, s0.keyV[model.createKey]), 1e-9) && near(r.fresh.X[0], r0.cost, 1e-6) && near(r.fresh.T[0], r0.days, 1e-6));
    check(`savings and income, large savings: value ${M(r.fresh.V[top])} within 0.1 % of unlimited Coin ${M(unlV)}`, r.fresh.V[top] <= unlV * (1 + 1e-9) && r.fresh.V[top] >= unlV * 0.999);
    let mono = true; for (let L = 1; L < levels; L++) if (r.fresh.V[L] < r.fresh.V[L - 1] - 1e-6) mono = false;
    check('savings and income: more savings is never worth less', mono);
    const savingsOnly = await solveBudget(model, mp, H, { income: 0, levels: Math.min(levels, 400), pool });
    let above = true; for (let L = 0; L < savingsOnly.levels; L++) if (r.fresh.V[L] < savingsOnly.fresh.V[L] - 1e-6) above = false;
    check('savings and income: income on top of the same savings is never worth less', above);
    // the income-only plan tends to the unlimited plan as the income grows
    const fast = solveValues(model, mp, H, { income: 1e13 });
    check(`income-only plan, income without bound: value ${M(Math.max(0, fast.keyV[model.createKey]))} tends to unlimited Coin ${M(unlV)}`, near(Math.max(0, fast.keyV[model.createKey]), unlV, 1e-6));
}
// ---- the worker threads give exactly what one thread gives ----
{
    let same = true;
    for (const I of [0, 2e5]) {
        const a = await solveBudget(model, mp, H, { income: I, levels: 300 }), b = await solveBudget(model, mp, H, { income: I, levels: 300, pool, base: a.base });
        for (let L = 0; L < 300; L++) if (a.fresh.V[L] !== b.fresh.V[L] || a.fresh.P[L] !== b.fresh.P[L] || a.fresh.X[L] !== b.fresh.X[L] || a.fresh.T[L] !== b.fresh.T[L]) same = false;
    }
    check(`worker threads (${pool.size + 1}) and one thread: the same values at every level, bit for bit (savings only, and with income)`, same);
}
// ---- the whole belt with savings: three uniques of near-equal value and a small tier (joint.mjs's belt test, at a small scale) ----
{
    const mult = [1, 1.5, 2, 2.5, 3, 4].map((x) => x / 4), v = {};
    rules.mods.filter((m) => m.unique).slice(0, 3).forEach((m, i) => { v[m.id] = mult.map((x) => 0.02 * x * [3e6, 2.6e6, 2.2e6][i]); });
    rules.mods.filter((m) => !m.unique).slice(0, 3).forEach((m) => { v[m.id] = mult.map((x) => 0.02 * x * 2.8e6); });
    const jp = makeJointPlanner({ rules, values: v, prices, opts: { tiers: 1 } }), Hb = 20, today = jp.planA(Hb, 3, true);
    const lv = Math.ceil((2.5 * today.cost) / 1e4) + 1, topb = lv - 1;
    // the exact belt (option sweepAll, (b)); the default (no sweep, (A)) is checked against it below
    const bb = makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool, sweepAll: true }), r = await bb.plan();
    check(`belt, savings only, large savings (${M(topb * 1e4)}): value ${M(r.V[topb])} within 0.1 % of today's belt ${M(today.value)} (${r.stats.passes} slot passes)`, r.V[topb] >= today.value * 0.999 && r.V[topb] <= today.value * 1.001);
    let mono = true, within = true;
    for (let L = 1; L < lv; L++) { if (r.V[L] < r.V[L - 1] - 1e-6) mono = false; if (r.X[L] > L * 1e4 * (1 + 1e-9) + 1e-6) within = false; }
    check('belt, savings only: more savings is never worth less, and the belt never spends more than the savings', mono && within);
    let dev = 0; r.V.forEach((x, L) => { if (x > 0) dev = Math.max(dev, Math.abs(x - (Hb * r.P[L] - r.X[L])) / x); });
    check(`belt, savings only: value = H x profit - Coin at every level, the expectations carried with the values (worst ${(100 * dev).toExponential(1)} %; ends no run reached: ${r.stats.neighbourEnds} at a solved neighbour, ${r.stats.emptyEnds} left empty)`, dev < 1e-9, String(dev));
    check('belt, savings only: every end any run reached is solved (no slot stopped at the round limit)', r.stats.cutRounds === 0, String(r.stats.cutRounds));
    const bn = makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool }); // the default: no sweep
    // option coarse: the ends only the sweep reaches solved on a 10x coarser Coin lattice, prices rounded up
    {
        const rc = await makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool, sweepAll: true, coarse: 10 }).plan();
        let devc = 0, lost = 0, under = true, wc = true;
        rc.V.forEach((x, L) => {
            if (x > 0) devc = Math.max(devc, Math.abs(x - (Hb * rc.P[L] - rc.X[L])) / x);
            if (x > r.V[L] * (1 + 1e-9) + 1e-6) under = false;
            if (r.V[L] > 0) lost = Math.max(lost, (r.V[L] - x) / r.V[L]);
            if (rc.X[L] > L * 1e4 * (1 + 1e-9) + 1e-6) wc = false;
        });
        check(`belt, option coarse 10 (${rc.stats.passes} slot passes, ${rc.stats.coarsePasses} coarse): value = H x profit - Coin at every level (worst ${(100 * devc).toExponential(1)} %), never above the full belt and within 1 % of it (worst ${(100 * lost).toFixed(3)} %), never spends more than the savings`, devc < 1e-9 && under && lost < 0.01 && wc, JSON.stringify({ devc, under, lost, wc }));
        // a coarse end plays the better of its coarse value and the fallback (a solved neighbour, or the later slots empty), so the
        // options coarse and sweepMin are never below the belt with no sweep
        const rd = await makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool, sweepAll: true, coarse: 10, sweepMin: 2 }).plan();
        const rn = await bn.plan();
        // the default, no sweep: a plan that can be played (value = H x profit - Coin), never above the exact belt, within 1 % of it
        let devn = 0, lostn = 0, undern = true, wn = true;
        rn.V.forEach((x, L) => {
            if (x > 0) devn = Math.max(devn, Math.abs(x - (Hb * rn.P[L] - rn.X[L])) / x);
            if (x > r.V[L] * (1 + 1e-9) + 1e-6) undern = false;
            if (r.V[L] > 0) lostn = Math.max(lostn, (r.V[L] - x) / r.V[L]);
            if (rn.X[L] > L * 1e4 * (1 + 1e-9) + 1e-6) wn = false;
        });
        check(`belt, the default (no sweep; ${rn.stats.passes} slot passes, against ${r.stats.passes} exact): value = H x profit - Coin at every level (worst ${(100 * devn).toExponential(1)} %), never above the exact belt and within 1 % of it (worst ${(100 * lostn).toFixed(3)} %, at the top ${(100 * (r.V[topb] - rn.V[topb]) / r.V[topb]).toFixed(3)} %), never spends more than the savings`, devn < 1e-9 && undern && lostn < 0.01 && wn, JSON.stringify({ devn, undern, lostn, wn }));
        let devd = 0, worst = Infinity;
        rd.V.forEach((x, L) => {
            if (x > 0) devd = Math.max(devd, Math.abs(x - (Hb * rd.P[L] - rd.X[L])) / x);
            if (rn.V[L] > 0) worst = Math.min(worst, (rc.V[L] - rn.V[L]) / rn.V[L], (x - rn.V[L]) / rn.V[L]);
        });
        check(`belt, options coarse 10 (${rc.stats.coarseLifted} coarse ends lifted) and coarse 10 with sweepMin 2 (${rd.stats.passes} slot passes, ${rd.stats.coarseLifted} lifted): never below the default, no sweep, at any level (closest ${(100 * worst).toFixed(3)} % above); value = H x profit - Coin (worst ${(100 * devd).toExponential(1)} %)`, worst >= -1e-9 && devd < 1e-9, JSON.stringify({ worst, devd }));
    }

    // the plan rolled out on the full talismans: the plan's exact expectations inside the rollouts' 99 % margins
    const inCi = (a, c) => Math.abs(a - c.mean) <= c.half99 + 1e-9 * Math.abs(a), ci = (c) => `${M(c.mean)} ± ${M(c.half99)}`;
    for (const L of [topb, Math.round(0.1 * topb)]) {
        const b = await bb.rollouts(2000, 7, L);
        check(`belt rollouts from ${M(L * 1e4)} of savings: the plan's value ${M(r.V[L])}, profit per day ${M(r.P[L])} and Coin ${M(r.X[L])} inside the rollouts' margins (${ci(b.objective)}, ${ci(b.realProfit)}, ${ci(b.cost)}); no run spends above the savings`,
            inCi(r.V[L], b.objective) && inCi(r.P[L], b.realProfit) && inCi(r.X[L], b.cost) && b.overspent === 0 && b.truncated === 0);
    }
    // the lookup with Coin on hand
    const ids = Object.keys(v), tal = { lines: [{ id: ids[0], grade: 3 }, { id: ids[3], grade: 2 }], lock: -1 };
    const none = await bb.lookup(null, [], topb * 1e4), broke = await bb.lookup(null, [], 0);
    check('lookup with Coin on hand: no talisman -> create, at the value the belt plan gives that Coin; no Coin and no income -> leave empty', none.action === 'create' && none.value === r.V[topb] && broke.action === 'leave empty' && broke.value === 0);
    let prev = -Infinity, rising = true, paid = true;
    for (const f of [0, 0.02, 0.05, 0.1, 0.3, 1]) {
        const coin = Math.round(f * topb) * 1e4, a = await bb.lookup(tal, [], coin);
        if (a.value < prev - 1e-6) rising = false; prev = a.value;
        if (a.wait || (a.coinAfter !== undefined && a.coinAfter < 0)) paid = false;
    }
    check('lookup with Coin on hand: a talisman is worth more with more Coin, and with no income every step it names is paid from the Coin on hand', rising && paid);
    const dir = mkdtempSync(join(tmpdir(), 'rollplan-budget-'));
    try {
        writeFileSync(join(dir, 'values.json'), JSON.stringify(v)); writeFileSync(join(dir, 'prices.json'), JSON.stringify(prices));
        const coin = Math.round(0.3 * topb) * 1e4, spec = tal.lines.map((l) => l.id + ':' + l.grade).join(',');
        const cli = (...a) => JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('../talisman/rollplan/lookup.mjs', import.meta.url)), '--values', join(dir, 'values.json'), '--prices', join(dir, 'prices.json'), '--H', String(Hb), '--tiers', '1', '--json', ...a], { encoding: 'utf8' }));
        const got = cli('--talisman', spec, '--coin', String(coin)), want = await bn.lookup(tal, [], coin); // the command runs the default belt
        check(`lookup command with --coin: the planner's answer (${want.action}, value ${M(want.value)}; the command's ${got.action}, ${M(got.value)})`, got.action === want.action && near(got.value, want.value, 1e-3));
        // what is solved, saved and loaded again: the same plan and the same lookup with no slot solved again
        bb.save(join(dir, 'belt.bin'));
        const wantB = await bb.lookup(tal, [], coin), bl = makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool, sweepAll: true }), nLoaded = bl.load(join(dir, 'belt.bin')), rl = await bl.plan(), again = await bl.lookup(tal, [], coin);
        check(`saved and loaded (${nLoaded} slots): the same values at every level and the same lookup, nothing solved again`, rl.V.every((x, L) => x === r.V[L] && rl.P[L] === r.P[L] && rl.X[L] === r.X[L]) && again.action === wantB.action && again.value === wantB.value && rl.stats.passes === 0);
        let refused = false; try { makeBudgetBelt(jp, { H: Hb + 1, income: 0, levels: lv, pool }).load(join(dir, 'belt.bin')); } catch { refused = true; }
        check('a saved belt is refused for other inputs (here another H)', refused);
        // the checkpoint: a run that writes its slots as it solves them, cut off part way (its file cut in the middle of a slot), and
        // resumed from what it wrote: the same values at every level as the run never cut off
        const ck = join(dir, 'belt.ckpt'), bc = makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool, sweepAll: true, checkpoint: ck }), rcp = await bc.plan(); bc.close();
        const same = (a) => a.V.every((x, L) => x === r.V[L] && a.P[L] === r.P[L] && a.X[L] === r.X[L] && a.T[L] === r.T[L]);
        const full = readFileSync(ck); writeFileSync(ck, full.subarray(0, Math.floor(0.6 * full.length)));
        const bk = makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool, sweepAll: true, checkpoint: ck }), rk = await bk.plan(); bk.close();
        const nBack = makeBudgetBelt(jp, { H: Hb, income: 0, levels: lv, pool }).load(ck);
        check(`checkpoint: a run cut off part way (${rk.stats.replayed} of ${rk.stats.solved} slots solved before the cut, the next cut while it was written) and resumed gives the values of a run never cut off at every level, bit for bit (resumed: ${rk.stats.passes} slot passes, uncut: ${rcp.stats.passes}); its file then holds every slot (${nBack})`,
            same(rcp) && same(rk) && rk.stats.replayed > 0 && rk.stats.replayed < rk.stats.solved && rk.stats.passes > 0 && rk.stats.passes < rcp.stats.passes && nBack === rk.stats.solved,
            JSON.stringify({ uncut: same(rcp), resumed: same(rk), replayed: rk.stats.replayed, solved: rk.stats.solved, passes: rk.stats.passes, nBack }));
    } finally { rmSync(dir, { recursive: true, force: true }); }

    // with income: the rollouts' days, profit and Coin against the plan's (the value is discounted, the rollouts' objective is not)
    const ib = makeBudgetBelt(jp, { H: Hb, income: 5e4, levels: lv, pool }), ri = await ib.plan(), Li = Math.round(0.1 * topb), bi = await ib.rollouts(2000, 7, Li);
    check(`belt with income 0.05M per day, from ${M(Li * 1e4)} of savings: the plan's profit per day ${M(ri.P[Li])}, Coin ${M(ri.X[Li])} and days ${ri.T[Li].toFixed(2)} inside the rollouts' margins (${ci(bi.realProfit)}, ${ci(bi.cost)}, ${bi.days.mean.toFixed(2)} ± ${bi.days.half99.toFixed(2)})`,
        inCi(ri.P[Li], bi.realProfit) && inCi(ri.X[Li], bi.cost) && inCi(ri.T[Li], bi.days) && bi.truncated === 0);
    const w = await ib.lookup(null, [], 0);
    check('lookup with income and no Coin: create, paid with the income (a wait)', w.action === 'create' && w.expected.days > 0);
}
await pool.close();
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
