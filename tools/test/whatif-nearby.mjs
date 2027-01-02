// Test: the values around a trigger winner join the race that is about to pick it (tools/whatif/nearby.mjs, core.mjs race()): the pure part, then whole trigger searches on
// the synthetic pool (the scenario of measure-nearby.mjs, where the best value is known): they join that race, nothing but the one pick check is measured afresh, and a search
// stopped while they race and resumed takes the same step. No engine run.
// Usage: node tools/test/run-tests.mjs whatif-nearby.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), load = (f) => import(pathToFileURL(path.join(root, f)).href);
const { besideOf, triesNearby, waitsForNearby } = await load('tools/whatif/nearby.mjs');
const { runSynthetic } = await load('tools/whatif/synthetic.mjs');
const { scenarioOf } = await load('tools/whatif/measure-nearby.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

{
    const c = { id: 'P:trig:rain:0=4600', kind: 'trigger', player: 'P', owner: '/abilities/rain', desc: 'P rain trigger: all_enemies current_hp >= 200 -> 4600', ops: [{ op: 'trigger', v: 4600 }] };
    const l = { id: 'P:trig:rain:0=3000', kind: 'trigger', player: 'P', owner: '/abilities/rain', desc: 'P rain trigger: all_enemies current_hp >= 4600 -> 3000', ops: [{ op: 'trigger', v: 3000 }] };
    const n = besideOf(c, l);
    check('beside: a value next to the pick is one change from the value the character has, with its own list', n.desc === 'P rain trigger: all_enemies current_hp >= 200 -> 3000' && n.ops === l.ops && n.beside === c, n.desc);
    check('beside: the same term keeps one place in the id, another term adds its own', n.id === 'P:trig:rain:0=3000' && besideOf(c, { ...l, id: 'P:trig:rain:1=7' }).id === 'P:trig:rain:0=4600~1=7', besideOf(c, { ...l, id: 'P:trig:rain:1=7' }).id);
    check('tried around: a trigger change of the search, not another kind', triesNearby(c) && !triesNearby({ kind: 'food' }) && !triesNearby(null));
    check('tried around: a value that joined only once it beat the one it joined beside, or that one failed its check', !triesNearby(n) && !triesNearby({ ...n, beside: { ...c, out: 'tied' } }) && triesNearby({ ...n, beside: { ...c, out: 'beaten' } }) && triesNearby({ ...n, beside: { ...c, refuted: true } }));
    const waits = waitsForNearby([{ k: 9 }, { k: 2, beside: c }, { k: 4, beside: c }]);
    check('runs: the others wait until the values that joined have as many; with none joined nobody waits', waits({ k: 9 }) && waits({ k: 4 }) && !waits({ k: 2 }) && !waitsForNearby([{ k: 9 }, { k: 2 }])({ k: 9 }));
}

const quiet = async (fn) => { const log = console.log, lines = []; console.log = (...a) => lines.push(a.join(' ')); try { return { got: await fn(), lines }; } finally { console.log = log; } };
const joins = (lines) => lines.filter((l) => l.includes('the values around it join the race'));
const idsOf = (r) => (r.leaders ?? r.candidates?.leaders ?? []).map((x) => x.id);
const stepOf = (r) => { const s = r.result?.steps?.[0]; return s ? JSON.stringify([s.id, s.desc, s.ops, s.est?.net ?? null, s.fresh?.buyerNet ?? null, s.fresh?.seeds ?? null]) : 'none'; };
for (const seed of [1, 3, 5]) {
    const s = scenarioOf(seed), afresh = new Map();
    const first = (r, stop) => { if (r.stage === 'greedy step 1') stop.requested = true; };
    const whole = await quiet(() => runSynthetic(s, {}, { onRound: first, poolWrap: (p) => ({ ...p, run: (t) => { if (t.tag === 'sure') afresh.set(JSON.stringify(t.ops), (afresh.get(JSON.stringify(t.ops)) ?? 0) + 1); return p.run(t); } }) }));
    const step = whole.got.result.steps[0];
    check(`search ${seed}: values join the race before it picks, and a step is taken`, joins(whole.lines).length >= 1 && !!step, joins(whole.lines).join(' | '));
    check(`search ${seed}: only the base and the winner are measured on fresh runs, no value around it`, afresh.size === 2 && afresh.has('[]') && afresh.has(JSON.stringify(step.ops)), JSON.stringify([...afresh]).slice(0, 900));
    // Stopped in the round after the values joined, at the first and at a later one, then resumed on what was stored.
    for (const later of [1, 4]) {
        let since = 0, trying = false;
        const cut = await quiet(() => runSynthetic(s, {}, { onProgress: (p) => { trying ||= p.stageNearby > 0; }, onRound: (r, stop) => { if (trying && ++since >= later) stop.requested = true; } }));
        const resumed = await quiet(() => runSynthetic(s, {}, { records: cut.got.records, aux: cut.got.aux, onRound: first }));
        check(`search ${seed}: stopped ${later} round(s) after values joined and resumed, the step is the same one`, cut.got.outcome !== 'done' && !cut.got.result?.steps?.length && stepOf(resumed.got) === stepOf(whole.got), `${stepOf(cut.got)} / ${stepOf(resumed.got)} / ${stepOf(whole.got)}`);
    }
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
