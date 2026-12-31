// Test: the short look before a dungeon's gear race (tools/whatif/gearlook.mjs, core.mjs gearLooked): who goes on, on rows worked out by hand, and whole searches on the synthetic
// pool with known gains: the same pick for fewer hours, the best per Coin kept, what a row left out says in the result, stop and resume, a planet without it. Generic players and prices.
// Usage: node tools/test/run-tests.mjs whatif-gear-look.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { fileURLToPath } from 'node:url';
import { loadScenario } from '../whatif/synthetic.mjs';
import { GEAR_LOOK, needsGearLook, gearGoOn } from '../whatif/gearlook.mjs';
import { search, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck();
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));

// ---- Who goes on ----
{
    const row = (id, cost, gain) => ({ id, cost, gain }), on = (rows, keep) => [...gearGoOn(rows, keep)].sort().join();
    // Gain: a 90, b 80, c 50, d 10. Per Coin: d 10, c 5, b 0.8, a 0.09. Free: f 3, g 2, h -1.
    const rows = [row('h', 0, -1), row('d', 1, 10), row('g', 0, 2), row('a', 1000, 90), row('c', 10, 50), row('f', 0, 3), row('b', 100, 80)];
    check(on(rows, 1) === 'a,d,f', 'one of each order: the largest gain, the most per Coin, the best free one', on(rows, 1));
    check(on(rows, 2) === 'a,b,c,d,f,g', 'two of each order', on(rows, 2));
    check(on([row('y', 1, 5), row('x', 1, 5), row('z', 1, 5)], 1) === 'x', 'equal rows: by their id, so a resumed search takes the same');
    check(needsGearLook(rows, 3) && !needsGearLook(rows, 4) && !needsGearLook(rows, 0), 'a look is needed only when a row would be left out, and never with 0');
    check(needsGearLook([row('p', 1), row('q', 0), row('r', 0)], 1) && !needsGearLook([row('p', 1), row('q', 0)], 1), 'the paid and the free rows are counted apart');
}

// ---- Whole searches ----
const source = loadScenario(fileURLToPath(new URL('./synthetic/scenario.json', import.meta.url)));
const DEN = { zone: '/actions/combat/chimerical_den', tier: 0 };
// Alice's body +3 gives the most, her legs +1 the most per Coin (which a paid pick goes by); every other upgrade gives nothing.
const BODY = 'Alice:body=crimson_plate_body+7', LEGS = 'Alice:legs=crimson_plate_legs+5', up = (slot, delta, loot) => ({ match: { op: 'enhance', player: 'Alice', slot, delta }, loot });
function scenario(dungeon) {
    const s = structuredClone(source);
    s.effects = [up('body', 3, 2_400_000), up('legs', 1, 1_800_000)];
    if (dungeon) s.model.dungeon = { completedPerHour: 6, failedShare: 0 };
    return s;
}
const run = (extra = {}, more = {}, dungeon = true) => search(scenario(dungeon), { ...(dungeon ? DEN : {}), levers: 'equip', 'max-steps': 1, 'max-up': 3, players: 'Alice', 'max-payback': 0, budgets: 'Alice=1000000000', ...extra }, more);
const picks = (r) => r.result.steps.map((s) => s.id).join(), lookedOut = (r) => r.result.changes.filter((c) => c.why?.out === 'look'), looks = (r) => r.records.filter((x) => x.tag === 'look');
// The simulated hours of the changes, their look included (not the setup as it is, the readings and the checks); the changes a race measured.
const hours = (r) => r.records.filter((x) => x.tag === 'variant' || x.tag === 'look').reduce((a, x) => a + x.hours, 0), raced = (r) => new Set(r.records.filter((x) => x.tag === 'variant').map((x) => x.key)).size;
{
    const all = await run({ 'gear-keep': 0 }), cut = await run({ 'gear-keep': 1 }), out = lookedOut(cut), costOf = (id) => all.result.changes.find((c) => c.id === id)?.cost;
    check(picks(all) === LEGS && !looks(all).length && !lookedOut(all).length, 'with --gear-keep 0 every row races and none is looked at', JSON.stringify([picks(all), looks(all).length]));
    check(costOf(BODY) > 2 * costOf(LEGS), 'the scenario holds: the largest gain costs more than twice the pick', JSON.stringify([costOf(BODY), costOf(LEGS)]));
    check(picks(cut) === LEGS && close(cut.result.steps[0].gainPerUser, all.result.steps[0].gainPerUser), 'the best of each order: the same pick with the same figure, though another row gains more', JSON.stringify([picks(cut), cut.result.steps[0]?.gainPerUser, all.result.steps[0]?.gainPerUser]));
    check(!out.some((c) => c.id === BODY || c.id === LEGS) && out.length === all.result.changes.length - 2 && out.length >= 5, 'the largest gain and the best per Coin race, every other row is left out', JSON.stringify(out.map((c) => c.id)));
    check(raced(cut) < raced(all) && hours(cut) < hours(all), 'fewer rows race, for fewer hours', JSON.stringify([raced(cut), raced(all), hours(cut), hours(all)]));
    check(looks(cut).every((x) => x.hours === GEAR_LOOK.hours && x.seed > 30000), 'the look runs 12 hours, on seeds no other run has');
    check(out.every((c) => c.state === 'out' && c.seeds === 1 && c.runHours === 12 && c.why.keep === 1 && c.why.hours === 12 && Number.isFinite(c.party.v) && c.party.pm === null && c.buyer.pm === null), 'a row left out says so: one run of 12 hours, its figure, no range', JSON.stringify(out[0]));
    check(!/NaN|undefined/.test(cut.markdown), 'result.md holds no broken figure');

    // Stopped inside the look and resumed: the same end, and no run twice.
    let ask = null;
    const part = await run({ 'gear-keep': 1 }, { onStart: (stop) => { ask = stop; }, onProgress: (p) => { if (p.look && p.runsDone > 2) ask.requested = true; } }), again = await run({ 'gear-keep': 1 }, { records: part.records });
    const ending = (r) => JSON.stringify([r.result.steps, r.result.baselineOps, r.result.changes]);
    check(part.outcome.stopped && looks(part).length > 0 && looks(part).length < looks(cut).length && ending(again) === ending(cut) && part.runs + again.runs === cut.runs, 'stopped inside the look and resumed, the search ends the same with no run twice', JSON.stringify([part.outcome, looks(part).length, looks(cut).length, part.runs, again.runs, cut.runs]));
}
{
    const planet = await run({ 'gear-keep': 1 }, {}, false);
    check(picks(planet) === LEGS && !looks(planet).length && !lookedOut(planet).length, 'on a planet there is no such look, whatever --gear-keep says', JSON.stringify([picks(planet), looks(planet).length]));
    const few = await run();
    check(!looks(few).length && picks(few) === LEGS, 'rows that all fit in the 100 of the default are not looked at');
}
end();
