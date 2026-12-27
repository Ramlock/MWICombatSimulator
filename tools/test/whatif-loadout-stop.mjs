// Test: a stop and a resume of the ability loadout search, and the two buttons of a stage (tools/whatif/loadoutsearch.mjs, core.mjs race() with `several`), on the
// synthetic pool (synthetic/loadout-scenario.mjs) with enough noise that a stage takes three rounds.
// Usage: node tools/test/run-tests.mjs whatif-loadout-stop.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { scenarioOf, search, tried, PARTY, TEN, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck(), sc = scenarioOf(PARTY, TEN, { sd: 1e6 });
const roundsOf = (r, stage) => r.rounds.filter((x) => x.stage === stage).length;
{
    const whole = await search(sc), want = JSON.stringify(whole.result.loadout);
    check(roundsOf(whole, 'loadout sets 1') === 3 && whole.result.loadout.Sword.best.length === 10, 'the whole search: three rounds of the sets, ten go on', JSON.stringify(whole.result.loadout.Sword.stages));
    for (const [stage, round] of [['loadout sets 1', 1], ['loadout sets 1', 2], ['loadout orders 1', 1]]) {
        const half = await search(sc, {}, { onRound: (rec, stop) => { if (!rec.provisional && rec.stage === stage && rec.round === round) stop.requested = true; } });
        const again = await search(sc, {}, { records: half.records, aux: half.aux });
        check(half.outcome.stopped && !half.result.loadout?.Sword && JSON.stringify(again.result.loadout) === want && again.runs < whole.runs, `stop after round ${round} of "${stage}", then resume: the same loadouts, the runs made before not made again`, JSON.stringify([half.outcome, again.runs, whole.runs]));
    }
}
{
    const press = (stage, mode) => search(sc, {}, { onRound: (rec, stop) => { if (!rec.provisional && rec.stage === stage && rec.round === 1) stop.press(mode); } });
    for (const mode of ['accept', 'skip']) {
        const r = await press('loadout sets 1', mode), again = await search(sc, {}, { records: r.records, aux: r.aux }), { best, stages } = r.result.loadout.Sword;
        check(mode === 'accept' ? best.length === 10 && stages[0].runs === 350 && !stages[0].skipped : best.length === 0 && stages[0].skipped === true && stages.length === 1, `${mode} after the first round of the sets: ${mode === 'accept' ? 'the ten best so far go on' : 'no loadout goes on'}`, JSON.stringify(stages));
        check(JSON.stringify(again.result.loadout) === JSON.stringify(r.result.loadout), `${mode}: the same search run again ends the stage at the same point`);
    }
    const late = await press('loadout orders 1', 'skip'), kept = late.result.loadout.Sword;
    check(kept.best.length === 10 && kept.stages[1].skipped === true && kept.best.every((l) => tried(late, 'loadout sets 1').some((x) => x.id === l.id)), 'skip in the orders: the survivors go on in their first order');
}
end();
