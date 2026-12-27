// Test: the talisman roll planner (tools/talisman/rollplan/): the grade odds, the draw odds, the outcome tables of Method A's model, one case with a closed
// form, and Method A's expected cost and profit against Method B's rollouts on the full talisman. Synthetic values only (no player data).
// Usage: node tools/test/talisman-rollplan.mjs        Exit code 0 on pass, 1 on fail.
import { fileURLToPath } from 'node:url';
import { drawWeights, drawProb, applyMove } from '../talisman/rollplan/rules.mjs';
import { loadRules, dataPath, DATA } from '../talisman/rollplan/game-data.mjs';
import { makeClasses } from '../talisman/rollplan/collapse.mjs';
import { buildModel, solveValues, propagate, movePrices } from '../talisman/rollplan/solver.mjs';
import { collapsedIndex, seeded } from '../talisman/rollplan/rollout.mjs';
import { makeJointPlanner } from '../talisman/rollplan/joint.mjs';
import { toDot } from '../talisman/rollplan/paths.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const rules = loadRules();
// ---- the records: the live server's rules by default (data/live/ where the tree has it; data/ holds the test server's there) ----
{
    const split = existsSync(DATA + 'live/talismanModifierDetailMap.json'), p = dataPath('talismanModifierDetailMap.json');
    check(`records: the planner reads the live server's talisman map by default (${split ? 'data/live/' : 'data/, a tree from before main moved it to live/'}; Armor and Smite at the live grades of the 2026-12-23 patch)`,
        (!split || p === DATA + 'live/talismanModifierDetailMap.json') && rules.byId.armor.gradeValues.join() === '3,4.5,6,7.5,9,12' && rules.byId.smite.gradeValues.join() === '0.02,0.03,0.04,0.05,0.06,0.08',
        p + ' ' + rules.byId.armor.gradeValues + ' ' + rules.byId.smite.gradeValues);
}
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const rng = seeded(12345);

// ---- grade odds ----
{
    let ok = true, why = '';
    for (const ratio of [1.5, 2, 3]) {
        const r = loadRules({ gradeRatio: ratio });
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
    const bp = makeJointPlanner({ rules, values, prices, opts: { tiers: 2, uniques: 1 } });
    for (const slots of [1, 2]) {
        const a = bp.planA(20, slots, false), b = bp.planB(20, slots, 4000, 8, false);
        check(`A vs B, ${slots} slot(s): expected cost A ${(a.cost / 1e6).toFixed(3)}M inside B ${(b.cost.mean / 1e6).toFixed(3)}M ± ${(b.cost.half99 / 1e6).toFixed(3)}M (99 %, n 4000)`, Math.abs(a.cost - b.cost.mean) <= b.cost.half99);
        check(`A vs B, ${slots} slot(s): profit per day A ${(a.profit / 1e6).toFixed(4)}M inside B ${(b.tierProfit.mean / 1e6).toFixed(4)}M ± ${(b.tierProfit.half99 / 1e6).toFixed(4)}M`, Math.abs(a.profit - b.tierProfit.mean) <= b.tierProfit.half99);
        check(`A vs B, ${slots} slot(s): no rollout hit the step limit`, b.truncated === 0, String(b.truncated));
    }
}

// ---- the belt planned together ----
{
    // three uniques of near-equal value and a small tier: whichever unique comes first is worth keeping, and the best lines run out
    const mult = [1, 1.5, 2, 2.5, 3, 4].map((x) => x / 4), v = {};
    rules.mods.filter((m) => m.unique).slice(0, 3).forEach((m, i) => { v[m.id] = mult.map((x) => x * [3e6, 2.6e6, 2.2e6][i]); });
    rules.mods.filter((m) => !m.unique).slice(0, 3).forEach((m) => { v[m.id] = mult.map((x) => x * 2.8e6); });
    const uniq = Object.keys(v).slice(0, 3), H = 60;
    const jp = makeJointPlanner({ rules, values: v, prices, opts: { tiers: 1 } });
    const j = jp.planA(H, 3, true), s = jp.planA(H, 3, false), bj = jp.planB(H, 3, 4000, 5, true, { trace: true }), bs = jp.planB(H, 3, 4000, 5, false);
    const f = (x) => (x / 1e6).toFixed(2) + 'M', ci = (x) => f(x.mean) + ' ± ' + f(x.half99);
    check('whole belt: every unique with a value is its own class', uniq.every((id) => jp.cls.classes.some((c) => c.name === id)));
    check(`whole belt: expected cost A ${f(j.cost)} inside B ${ci(bj.cost)} (99 %, n 4000)`, Math.abs(j.cost - bj.cost.mean) <= bj.cost.half99);
    check(`whole belt: profit per day A ${f(j.profit)} inside B ${ci(bj.tierProfit)}`, Math.abs(j.profit - bj.tierProfit.mean) <= Math.max(bj.tierProfit.half99, 1e-4 * j.profit)); // a rare group plays a neighbour's policy, so A can be off by that little
    const ref = makeJointPlanner({ rules, values: v, prices, opts: { tiers: 1, pureBound: true, reachTol: 1e-6 } }).planA(H, 3, true);
    check(`whole belt: the estimates for unsolved ends lose nothing: value ${f(j.value)} against ${f(ref.value)} with true upper bounds only`, near(j.value, ref.value, 1e-3));
    check(`whole belt beats slot by slot: H x profit - cost, exact ${f(j.value)} against ${f(s.value)}`, j.value > s.value);
    check(`whole belt beats slot by slot in the rollouts: ${ci(bj.objective)} against ${ci(bs.objective)}`, bj.objective.mean > bs.objective.mean);
    check(`whole belt: no run rolls a valued unique away and rolls it again on a later slot (${bj.waste.uniqueRuns} of 4000)`, bj.waste.uniqueRuns === 0);
    check('whole belt: no rollout hit the step limit', bj.truncated === 0 && bs.truncated === 0);
    check('drawing: the odds out of a box never pass 1, and the kept paths cover a share between 0 and 1', bj.paths.every((g) => g.coverage.share >= 0 && g.coverage.share <= 1 && g.boxes.every((b) => g.edges.filter((e) => e.from === b.label).reduce((a, e) => a + e.odds, 0) <= 1 + 1e-9)));
    check('drawing: Graphviz text with a dark background', toDot(bj.paths[0], 'x').startsWith('digraph') && toDot(bj.paths[0], 'x').includes('bgcolor="#14161a"'));

    // ---- the lookup ----
    const others = rules.mods.filter((m) => !m.unique && !v[m.id]).map((m) => m.id), plain = Object.keys(v).slice(3);
    const full = { lines: [{ id: uniq[0], grade: 6 }, ...plain.map((id) => ({ id, grade: 6 }))], lock: -1 };
    check('lookup: no talisman -> create, at the value the plan gives the belt', (() => { const r = jp.lookup(H, null); return r.action === 'create' && near(r.value, j.value, 1e-3); })());
    check('lookup: the best talisman there is -> stop', jp.lookup(H, full).action === 'stop');
    check('lookup: a fresh worthless line -> go on', jp.lookup(H, { lines: [{ id: others[0], grade: 1 }], lock: -1 }).action !== 'stop');
    check('lookup: a slot still worth rolling is created, and one that cannot pay back at this H is left empty', jp.lookup(H, null, [full, { lines: [{ id: uniq[1], grade: 6 }], lock: -1 }], 3).action === 'create' && jp.lookup(1e-6, null, [full], 3).action === 'leave empty');
    const r1 = jp.lookup(H, { lines: [{ id: uniq[2], grade: 6 }], lock: -1 }, [], 1);
    check('lookup: the value of going on is never below stopping', r1.value >= r1.stopValue - 1e-6 * Math.abs(r1.stopValue));
    const dir = mkdtempSync(join(tmpdir(), 'rollplan-'));
    try {
        writeFileSync(join(dir, 'values.json'), JSON.stringify(v)); writeFileSync(join(dir, 'prices.json'), JSON.stringify(prices));
        const cli = (...a) => JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('../talisman/rollplan/lookup.mjs', import.meta.url)), '--values', join(dir, 'values.json'), '--prices', join(dir, 'prices.json'), '--H', String(H), '--tiers', '1', '--cache', dir, '--json', ...a], { encoding: 'utf8' }));
        const spec = full.lines.map((l) => l.id + ':' + l.grade).join(',');
        check('lookup command: a full top talisman -> stop, none -> create', cli('--talisman', spec).action === 'stop' && cli('--talisman', 'none').action === 'create');
        const a = { lines: [{ id: uniq[0], grade: 6 }, { id: others[0], grade: 1 }, { id: others[1], grade: 1 }], lock: 0 }, want = jp.lookup(H, a), got = cli('--talisman', `${uniq[0]}:6*,${others[0]}:1,${others[1]}:1`);
        check(`lookup command: same answer as the planner for a locked talisman (${want.action}${want.focus ? ' ' + want.focus.join(', ') : ''})`, got.action === want.action && JSON.stringify(got.focus) === JSON.stringify(want.focus));
    } finally { rmSync(dir, { recursive: true, force: true }); }
}
{
    // ---- the choosier Focus (option top): the first group is exactly the 3 x 3 best plain lines ----
    // seven top lines, two good ones, six fair ones: the near-equal split puts the two good lines with the fair ones
    const mult = [1, 1.5, 2, 2.5, 3, 4].map((x) => x / 4), v = {}, H = 1000;
    rules.mods.filter((m) => m.unique).slice(0, 3).forEach((m, i) => { v[m.id] = mult.map((x) => x * [3e6, 2.6e6, 2.2e6][i]); });
    const plain = rules.mods.filter((m) => !m.unique).slice(0, 15).map((m) => m.id), uniq = Object.keys(v);
    plain.forEach((id, i) => { v[id] = mult.map((x) => x * ((i < 7 ? 1e6 : i < 9 ? 0.65e6 : 0.5e6) - i * 1e3)); });
    const groups = makeJointPlanner({ rules, values: v, prices, opts: { tiers: 2, top: 0 } }), choosy = makeJointPlanner({ rules, values: v, prices, opts: { tiers: 2, top: 9 } });
    const tier = (jp, n) => jp.cls.classes.find((c) => c.name === n).members.slice().sort().join();
    check('choosier Focus: the first group is exactly the 9 best plain lines and the second the rest (the near-equal split: the 7 top ones)', tier(choosy, 'tier1') === plain.slice(0, 9).sort().join() && tier(choosy, 'tier2') === plain.slice(9).sort().join() && tier(groups, 'tier1') === plain.slice(0, 7).sort().join());
    // the last talisman: six top lines on the belt, this one has the seventh and two fair lines at G6 under its unique
    const done = [0, 1].map((k) => ({ lines: [{ id: uniq[k], grade: 6 }, ...plain.slice(3 * k, 3 * k + 3).map((id) => ({ id, grade: 6 }))], lock: 0 }));
    const last = { lines: [{ id: uniq[2], grade: 6 }, { id: plain[6], grade: 6 }, { id: plain[9], grade: 6 }, { id: plain[10], grade: 6 }], lock: 0 };
    const g = groups.lookup(H, last, done, 3), c = choosy.lookup(H, last, done, 3);
    check(`choosier Focus: the last talisman, with the seventh top line and two fair ones -> two groups: ${g.action}; choosier: ${c.action} on ${(c.focus ?? []).join(', ')} (exactly the last three of the 9 best)`, g.action === 'stop' && c.action === 'focus' && (c.focus ?? []).slice().sort().join() === plain.slice(6, 9).sort().join());
    const dir = mkdtempSync(join(tmpdir(), 'rollplan-'));
    try {
        writeFileSync(join(dir, 'values.json'), JSON.stringify(v)); writeFileSync(join(dir, 'prices.json'), JSON.stringify(prices));
        const spec = (t) => t.lines.map((l, i) => l.id + ':' + l.grade + (i === t.lock ? '*' : '')).join(',');
        const got = JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL('../talisman/rollplan/lookup.mjs', import.meta.url)), '--values', join(dir, 'values.json'), '--prices', join(dir, 'prices.json'), '--H', String(H), '--top', '9', '--talisman', spec(last), '--belt', done.map(spec).join(';'), '--json'], { encoding: 'utf8' }));
        check('choosier Focus: the lookup command with --top 9 gives the same answer', got.action === c.action && JSON.stringify(got.focus) === JSON.stringify(c.focus));
    } finally { rmSync(dir, { recursive: true, force: true }); }
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
