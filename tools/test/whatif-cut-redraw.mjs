// Test: the what-if window follows a round's cut at once (row 155, defects 4 and 5). When a round's runs are in, the elimination rule rules changes out
// (core.mjs race: eliminate), then the leaders are checked (the reading phase, which can take minutes). From the cut on: the progress record's "In the
// running" and "Set aside" (stageContending, stagePaused) are that round's counts, so they add up with "Ruled out" (stageDropped, counted live); and in
// round 1 the first look goes out again with only the changes still standing, so the table drops the ones ruled out before the leaders' check. Also
// (row 139, finding 17): a part drawn Done keeps its Round and Runs while it stays done.
// Runs one search on the synthetic scenario (tools/whatif/synthetic.mjs, scenario tools/test/synthetic/scenario.json), up to the first record of Change 1.
// Usage: node tools/test/run-tests.mjs whatif-cut-redraw.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { loadScenario, runSynthetic } = await import(pathToFileURL(path.join(root, 'tools/whatif/synthetic.mjs')).href);
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));

// Every progress message and round record, in the order the core sent them.
const events = [];
const quiet = console.log; // the core's own log lines are not this test's output
console.log = () => {};
try {
    await runSynthetic(scenario, { 'max-steps': 0 }, {
        onRound: (rec, stop) => { events.push({ rec }); if (!rec.provisional && rec.stage === 'screen') stop.requested = true; },
        onProgress: (p) => events.push({ p }),
    });
} finally { console.log = quiet; }

const records = events.map((e, i) => ({ ...e, i })).filter((e) => e.rec && !e.rec.provisional);
check('the search sent round records of more than one stage', new Set(records.map((e) => e.rec.stage)).size >= 2, JSON.stringify([...new Set(records.map((e) => e.rec.stage))]));

// (4) Between the cut and the round's record, the progress carries that round's counts: in every progress message of a round
// In the running + Set aside + Ruled out + About at the limit (stageNear) + About as good as the best (stageTied) (+ the changes of players whose pick is made, stageSettled) are the stage's candidates, and the record's too (it
// differs from the messages by what the leaders' check left out and brought back).
let compared = 0, moved = 0, bad = [];
for (const { rec, i } of records) {
    const same = (p) => p.stage === rec.stage && p.round === rec.round;
    const msgs = events.slice(0, i).filter((e) => e.p && same(e.p));
    const roundStart = msgs[0]?.p;
    for (const { p } of msgs) {
        compared++;
        if (roundStart && roundStart.stageContending !== p.stageContending) moved++;
        const all = rec.candidates.contending + rec.candidates.paused + rec.candidates.refuted + rec.candidates.out + rec.candidates.near + rec.candidates.tied + (rec.candidates.settled ?? 0);
        if (p.stageContending + p.stagePaused + p.stageDropped + p.stageNear + p.stageTied + (p.stageSettled ?? 0) !== p.stageCandidates || all !== rec.candidates.total) bad.push({ stage: rec.stage, round: rec.round, cont: p.stageContending, paused: p.stagePaused, dropped: p.stageDropped, total: p.stageCandidates, recCont: rec.candidates.contending, recPaused: rec.candidates.paused });
    }
}
check(`while the leaders are checked, In the running and Set aside are the round's own counts and add up with Ruled out (${compared} messages, ${moved} after a round whose cut changed the count)`, compared > 0 && moved > 0 && bad.length === 0, JSON.stringify(bad.slice(0, 5)));

// (5) Round 1 of a race whose cut ruled changes out: a first look goes out after the cut (after the first progress message that counts the ruled-out
// changes), and it holds only the changes still standing (its total is the stage's candidates less those ruled out).
let cutStages = 0; bad = [];
for (const { rec, i } of records.filter((e) => e.rec.round === 1 && e.rec.candidates.out > 0)) {
    cutStages++;
    const before = events.slice(0, i).map((e, j) => ({ ...e, j }));
    const cutMsg = before.find((e) => e.p && e.p.stage === rec.stage && e.p.round === 1 && e.p.stageDropped >= rec.candidates.out);
    const look = before.filter((e) => e.rec && e.rec.provisional && e.rec.stage === rec.stage && e.rec.round === 1).pop();
    const shown = look ? look.rec.pools.reduce((a, p) => a + p.leaders.length, 0) : -1;
    if (!cutMsg || !look || look.j < cutMsg.j || look.rec.firstLook.total !== cutMsg.p.stageCandidates - cutMsg.p.stageDropped || shown > look.rec.firstLook.total)
        bad.push({ stage: rec.stage, out: rec.candidates.out, cutAt: cutMsg?.j ?? null, lookAt: look?.j ?? null, lookTotal: look?.rec.firstLook.total ?? null, standing: cutMsg ? cutMsg.p.stageCandidates - cutMsg.p.stageDropped : null, shown });
}
check(`round 1: after the cut the first look goes out again with only the changes still standing (${cutStages} stages whose round 1 ruled changes out)`, cutStages > 0 && bad.length === 0, JSON.stringify(bad));

// (Row 139, finding 17) A part drawn Done keeps its Round and Runs while it stays done: no later message (a pick check, the next stage) raises them. A part
// that goes back to running (a pick check that failed reopens its race) may count on, and is held to it again once it is done again.
const doneAt = new Map(); bad = [];
let doneSeen = 0;
for (const { p } of events.filter((e) => e.p && Array.isArray(e.p.parts))) {
    for (const r of p.parts) {
        if (!['foods', 'drinks', 'screen', 'halving', 'step'].includes(r.kind)) continue;
        const id = r.kind + ':' + r.index;
        if (r.state !== 'done') { doneAt.delete(id); continue; }
        const was = doneAt.get(id);
        if (!was) { doneAt.set(id, { round: r.round, runs: r.runs }); doneSeen++; continue; }
        if (was.round !== r.round || was.runs !== r.runs) bad.push({ part: id, wasRound: was.round, round: r.round, wasRuns: was.runs, runs: r.runs, stage: p.stage });
    }
}
check(`a part drawn Done keeps its Round and Runs while it stays done (${doneSeen} times a part was done)`, doneSeen > 0 && bad.length === 0, JSON.stringify(bad.slice(0, 5)));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
