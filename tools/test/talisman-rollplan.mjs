// Test: the talisman roll planner (tools/talisman/rollplan/): the grade odds, the draw odds, the outcome tables of Method A's model, one case with a closed
// form, and Method A's expected cost and profit against Method B's rollouts on the full talisman. Synthetic values only (no player data).
// Usage: node tools/test/talisman-rollplan.mjs        Exit code 0 on pass, 1 on fail.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeRules, drawWeights, drawProb, applyMove } from '../talisman/rollplan/rules.mjs';
import { makeClasses } from '../talisman/rollplan/collapse.mjs';
import { buildModel, solveValues, propagate, movePrices } from '../talisman/rollplan/solver.mjs';
import { collapsedIndex, seeded } from '../talisman/rollplan/rollout.mjs';
import { makeBeltPlanner } from '../talisman/rollplan/belt.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const D = fileURLToPath(new URL('../../src/combatsimulator/data/', import.meta.url));
const rules = makeRules(JSON.parse(readFileSync(D + 'talismanModifierDetailMap.json', 'utf8')), JSON.parse(readFileSync(D + 'talismanInfo.json', 'utf8')));
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const rng = seeded(12345);

// ---- grade odds ----
{
    let ok = true, why = '';
    for (const ratio of [1.5, 2, 3]) {
        const r = makeRules(JSON.parse(readFileSync(D + 'talismanModifierDetailMap.json', 'utf8')), JSON.parse(readFileSync(D + 'talismanInfo.json', 'utf8')), { gradeRatio: ratio });
        for (let cap = 1; cap <= r.maxGrade; cap++) {
            const o = r.gradeOdds(cap);
            if (!near(o.reduce((a, b) => a + b, 0), 1)) { ok = false; why = `sum ratio ${ratio} cap ${cap}`; }
            for (let g = cap; g < r.maxGrade; g++) if (o[g] !== 0) { ok = false; why = `above cap ratio ${ratio} cap ${cap}`; }
            for (let g = 1; g < cap; g++) if (!near(o[g - 1] / o[g], ratio)) { ok = false; why = `ratio ${ratio} cap ${cap} grade ${g}`; }
        }
    }
    check('grade odds: sum to 1, nothing above the cap, each grade 1/ratio as likely as the one below (ratios 1.5, 2, 3; caps 1 to 6)', ok, why);
    check('grade odds: the default is 32:16:8:4:2:1 at cap 6, and Create rolls up to G3 only', near(rules.gradeOdds(6)[0], 32 / 63) && near(rules.gradeOdds(6)[5], 1 / 63) && rules.createOdds[3] === 0 && near(rules.createOdds[0], 4 / 7));
}

// ---- draw odds ----
{
    const ids = rules.mods.map((m) => m.id), uniques = rules.mods.filter((m) => m.unique).map((m) => m.id), plain = rules.mods.filter((m) => !m.unique).map((m) => m.id);
    let sumOk = true, exclOk = true, uniqOk = true, focusOk = true;
    for (let trial = 0; trial < 300; trial++) {
        const present = new Set(); const n = Math.floor(rng() * 4);
        while (present.size < n) present.add(ids[Math.floor(rng() * ids.length)]);
        const focus = rng() < 0.5 ? null : new Set(plain.filter(() => rng() < 0.2).slice(0, rules.focusPickLimit));
        const s = ids.reduce((a, id) => a + drawProb(rules, present, id, focus), 0);
        if (!near(s, 1)) sumOk = false;
        for (const id of present) if (drawProb(rules, present, id, focus) !== 0) exclOk = false;
        if ([...present].some((id) => rules.byId[id].unique)) for (const u of uniques) if (drawProb(rules, present, u, focus) !== 0) uniqOk = false;
        if (focus && focus.size) {
            const ws = drawWeights(rules, present, focus);
            for (const x of ws) { const m = rules.byId[x.id]; const expect = m.weight * (!m.unique && focus.has(x.id) ? rules.focusWeight : 1); if (!near(x.w, expect)) focusOk = false; }
        }
    }
    check('draw odds: the chances of every modifier sum to 1 (300 random talismans, half of them under Focus)', sumOk);
    check('draw odds: a modifier already on the talisman is never drawn again', exclOk);
    check('draw odds: a talisman holding a unique never draws a second one', uniqOk);
    check('draw odds: a focused plain modifier weighs focusWeight times its own weight; the rest keep theirs', focusOk);
    let noDup = true;
    for (let k = 0; k < 500; k++) {
        let t = applyMove(rules, null, 'create', rng);
        while (t.lines.length < 4) t = applyMove(rules, t, 'upgrade', rng);
        for (const mv of ['reforging', 'mutation', 'focus', 'exchange', 'attunement']) {
            t = applyMove(rules, t, mv, rng, mv === 'focus' ? new Set(plain.slice(0, 5)) : null);
            if (new Set(t.lines.map((l) => l.id)).size !== t.lines.length || t.lines.filter((l) => rules.byId[l.id].unique).length > 1) noDup = false;
        }
    }
    check('moves on a full talisman: no repeated modifier and at most one unique after any move (500 talismans x 5 moves)', noDup);
}

// ---- Method A's model: every outcome list is a probability distribution ----
const values = {}; const mult = [1, 1.5, 2, 2.5, 3, 4];
rules.mods.filter((m) => !m.unique).slice(0, 10).forEach((m, i) => { values[m.id] = mult.map((x) => (x / 4) * (1.3e6 - i * 0.1e6)); });
const uq = rules.mods.find((m) => m.unique).id;
values[uq] = mult.map((x) => (x / 4) * 3e6);
const prices = Object.fromEntries(['basic_talisman_core', 'advanced_talisman_core', 'expert_talisman_core', 'reshaping_orb', 'reforging_orb', 'mutation_orb', 'exchange_orb', 'binding_orb', 'attunement_orb', 'focus_orb'].map((x, i) => ['/items/' + x, [20e3, 300e3, 600e3, 10e3, 300e3, 400e3, 300e3, 500e3, 500e3, 250e3][i]]));
{
    const cls = makeClasses(rules, values, null, { tiers: 2, uniques: 1 });
    const model = buildModel(rules, cls);
    let worst = 0, rows = 0;
    for (const name of ['upg', 'mut', 'att', 'exc']) {
        const t = model[name];
        for (let s = 0; s < model.nS; s++) {
            const a = t.off[s], b = t.off[s + 1]; if (a === b) continue;
            let sum = 0; for (let i = a; i < b; i++) sum += t.b[i];
            worst = Math.max(worst, Math.abs(sum - 1)); rows++;
        }
    }
    for (const L of model.keyLists) { worst = Math.max(worst, Math.abs(L.p.reduce((a, b) => a + b, 0) - 1)); rows++; }
    check(`model: every outcome list (upgrade, mutation, attunement, exchange, and each shared reroll list) sums to 1 (${rows} lists, worst ${worst.toExponential(1)})`, worst < 1e-9);
}

// ---- a closed form: one valued modifier at G6 only, every move but Reforging priced out: expected cost = price / P(that modifier at G6) ----
{
    const target = rules.mods.find((m) => !m.unique && m.weight === 1).id;
    const v1 = { [target]: [0, 0, 0, 0, 0, 1e6] };
    const big = Object.fromEntries(Object.keys(prices).map((k) => [k, 1e15]));
    big['/items/reforging_orb'] = 300e3;
    const cls = makeClasses(rules, v1, null, { tiers: 1, uniques: 0 });
    const model = buildModel(rules, cls);
    const sol = solveValues(model, movePrices(rules, big), 1e6);
    const other = rules.mods.find((m) => !m.unique && m.id !== target).id;
    const start = collapsedIndex(model, cls, { lines: [{ id: other, grade: 1 }], lock: -1 });
    const r = propagate(model, sol, { state: start });
    const p = drawProb(rules, new Set(), target) * rules.gradeOdds(6)[5];
    check(`closed form: one line, Reforging only, one modifier valued at G6: expected cost ${(r.cost / 1e6).toFixed(4)}M = price / p ${((300e3 / p) / 1e6).toFixed(4)}M`, near(r.cost, 300e3 / p, 1e-6), JSON.stringify({ cost: r.cost, expect: 300e3 / p }));
    check('closed form: the value of the start equals H x profit - cost', near(sol.V[start], 1e6 * r.profit - r.cost, 1e-6), JSON.stringify({ V: sol.V[start], profit: r.profit, cost: r.cost }));
}

// ---- Method A inside Method B's 99 % margin (a fresh slot, then a 2-slot belt) ----
{
    const bp = makeBeltPlanner({ rules, values, prices, opts: { tiers: 2, uniques: 1 } });
    for (const slots of [1, 2]) {
        const a = bp.planA(20, [], slots), b = bp.planB(20, [], slots, 4000, 8);
        check(`A vs B, ${slots} slot(s): expected cost A ${(a.cost / 1e6).toFixed(3)}M inside B ${(b.cost.mean / 1e6).toFixed(3)}M ± ${(b.cost.half99 / 1e6).toFixed(3)}M (99 %, n 4000)`, Math.abs(a.cost - b.cost.mean) <= b.cost.half99);
        check(`A vs B, ${slots} slot(s): profit per day A ${(a.profit / 1e6).toFixed(4)}M inside B ${(b.tierProfit.mean / 1e6).toFixed(4)}M ± ${(b.tierProfit.half99 / 1e6).toFixed(4)}M`, Math.abs(a.profit - b.tierProfit.mean) <= b.tierProfit.half99);
        check(`A vs B, ${slots} slot(s): no rollout hit the step limit`, b.truncated === 0, String(b.truncated));
    }
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
