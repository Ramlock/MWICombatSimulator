// Test: the Runs count of a row of Search progress never falls: not when a race goes on after its winner failed its check, not after a stop and a resume, for
// races and for the parts that are none (the real levels, the final check). Whole searches on the synthetic pool, read message by message as the window draws them
// (panel.mjs renderParts), stopped at several points and resumed on the same record. With them: a search that fails at any moment leaves no row "Done" under 100 %, a
// row's runs and its "runs kept" are of one count, and a character with no loadout to check has no real-levels row.
// Usage: node tools/test/run-tests.mjs whatif-stage-runs.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { fileURLToPath } from 'node:url';
import { loadScenario, runSynthetic } from '../whatif/synthetic.mjs';
import { renderParts } from '../../src/whatif/panel.mjs';
import { scenarioOf, PARTY, SLASH, SPECIALS, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck(), t = (key, p) => (key === 'progress.keptRuns' || key === 'progress.keptRunsOne' ? `kept ${p.kept} of ${p.total}` : key);
// The rows as the window draws them: [{ key, state, round, runs, planned (a part that is no race), pct, kept }].
function rowsOf(progress, state = 'running') {
    if (!progress.parts?.length) return [];
    const html = renderParts({ state, progress }, t), parts = progress.parts, n = (s) => Number(String(s ?? '').replace(/[^\d]/g, '')) || 0;
    return [...html.matchAll(/<tr class="whatif-part [^]*?<\/tr>/g)].map(([tr], i) => {
        const cells = [...tr.matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')), [runs, planned] = cells[4].split('/'), kept = /kept ([\d,.]+) of ([\d,.]+)/.exec(cells[10]);
        return { key: `${parts[i].kind}:${parts[i].index}`, state: /data-state="(\w+)"/.exec(tr)[1], round: n(cells[3]), runs: n(runs), planned: planned === undefined ? null : n(planned), pct: /%/.test(cells[9]) ? n(cells[9]) : null, kept: kept && [n(kept[1]), n(kept[2])] };
    });
}

// The first winner a search checks loses on the check's own longer runs: its check fails after its race has ended, and the race goes on. `loser` names it, the same one over a resume.
function failing(task, got, loser) {
    if (!got || !loser || task.tag !== 'sure' || !task.ops.length) return got;
    loser.ops ??= JSON.stringify(task.ops);
    return JSON.stringify(task.ops) !== loser.ops ? got : { ...got, checkpoints: got.checkpoints.map((cp) => ({ ...cp, party: { ...cp.party, profitAfterTaxPerDay: cp.party.profitAfterTaxPerDay / 2 } })) };
}

// One search watched: what fell, what a failure at that moment would leave wrong, what is kept of another count. `most`: the highest count each row has shown, carried over a resume.
async function watched(sc, extra, { records, aux, most = new Map(), stopAt = Infinity, press, loser = null } = {}) {
    const faults = { fell: [], failed: [], kept: [] }, log = console.log;
    let stop = null, landed = 0, last = [], again = 0, drawn = '', since = 0;
    console.log = () => {};
    try {
        const r = await runSynthetic(sc, extra, { records, aux, onStart: (s) => { stop = s; }, poolWrap: (p) => ({ ...p, run: async (x) => { const got = failing(x, await p.run(x), loser); if (++landed >= stopAt) stop.requested = true; return got; } }),
            onProgress: (p) => {
                press?.(p, stop);
                if (p.roundsBefore > 0) again++;
                // Drawn when a row changes its state, its round or its runs downwards, and at every 40th message (a search sends thousands).
                const shape = (p.parts ?? []).map((x) => `${x.kind}${x.index}${x.state}${x.checking}${x.toCheck}${x.round}`).join(), fewer = (p.parts ?? []).some((x) => (x.round != null || x.state === 'waiting' ? x.runs ?? 0 : x.runsDone) < (most.get(`${x.kind}:${x.index}`) ?? 0));
                if (shape === drawn && !fewer && ++since < 40 && p.stage !== 'done') return;
                drawn = shape; since = 0;
                for (const x of last = rowsOf(p)) {
                    const was = most.get(x.key) ?? 0;
                    if (x.runs < was) faults.fell.push(`${x.key} ${was} -> ${x.runs} (${x.state}, at ${p.stage})`);
                    most.set(x.key, Math.max(was, x.runs));
                    if (x.kept && x.planned !== null && (x.kept[1] !== x.planned || x.kept[0] > x.runs)) faults.kept.push(`${x.key} ${x.runs} / ${x.planned} beside ${x.kept.join(' of ')}`);
                }
                for (const x of rowsOf(p, 'error')) if (x.state === 'done' && x.pct !== null && x.pct < 100) faults.failed.push(`${x.key} done at ${x.pct} % (at ${p.stage})`);
            } });
        return { ...r, faults, most, rows: last, again };
    } finally { console.log = log; }
}
const few = (list) => `${list.length}: ${[...new Set(list)].slice(0, 4).join('; ')}`;

// The searches: foods and a Change whose first winner fails its check, and loadouts with their real levels.
const base = loadScenario(fileURLToPath(new URL('./synthetic/scenario.json', import.meta.url))), of = (lever) => ({ ...base, request: { ...base.request, levers: [lever] } }), foods = of('foods'), change = of('equip');
const QUICK = { lockRule: 'reading', readingStep: 8, z: 0, maxRounds: 8, leaders: 4, confirmHours: 100 };
const gains = Object.fromEntries([...SLASH, ...SPECIALS].map((a, i) => [a, 20000 + 9000 * i])), loadouts = scenarioOf(PARTY, gains, { sd: 20000 });
const two = { players: 'Sword,Mage', budgets: 'Sword=0,Mage=0', loadoutRuns: 2, loadoutKeep: 3 };
for (const [name, sc, extra] of [['foods', foods, { ...QUICK, maxSteps: 0 }], ['a Change', change, { ...QUICK, maxSteps: 1 }], ['loadouts', loadouts, two]]) {
    const loser = sc === loadouts ? null : {}, whole = await watched(sc, extra, { loser }), plan = (r) => JSON.stringify([r.result.best, r.result.loadout, r.result.steps?.map((s) => [s.id, s.payback])]);
    check(whole.outcome === 'done' || !whole.outcome?.stopped, `${name}: the search ends (${whole.runs} runs)`, JSON.stringify(whole.outcome));
    check(!whole.faults.fell.length, `${name}: no row's Runs fall`, few(whole.faults.fell));
    if (sc !== loadouts) check(whole.again > 0, `${name}: a race went on after its winner failed its check, its rounds counted on`);
    check(!whole.faults.failed.length, `${name}: a failure at any moment leaves no row Done under 100 %`, few(whole.faults.failed));
    for (const part of [0.1, 0.35, 0.6, 0.8, 0.95]) {
        const cut = await watched(sc, extra, { stopAt: Math.floor(whole.runs * part), loser }), on = await watched(sc, extra, { records: cut.records, aux: cut.aux, most: cut.most, loser });
        const fell = [...cut.faults.fell, ...on.faults.fell];
        check(cut.outcome?.stopped && !fell.length, `${name}: stopped at ${100 * part} % and resumed, no row's Runs fall`, few(fell));
        check(!on.faults.kept.length, `${name}: stopped at ${100 * part} %, a row's runs and its runs kept are of one count`, few(on.faults.kept));
        check(!on.faults.failed.length, `${name}: stopped at ${100 * part} %, then a failure at any moment leaves no row Done under 100 %`, few(on.faults.failed));
        check(plan(on) === plan(whole), `${name}: stopped at ${100 * part} %, the resumed search finds the same`);
    }
}
{
    const r = await watched(loadouts, two, { press: (p, stop) => { if (p.stage === 'loadout sets 2' && p.round === 1 && !p.stageEnded && !stop.done) stop.press('skip'); } });
    const finals = r.rows.filter((x) => x.key.startsWith('loadout-final')).map((x) => x.key);
    check(!r.result.loadout.Mage.best.length && !r.result.loadout.Mage.final && finals.join() === 'loadout-final:1', 'loadouts skipped before a round: that character has no real-levels row, the other keeps its own', finals.join());
    check(!r.faults.failed.length && !r.faults.fell.length, 'a stage skipped before its first round is done at 100 % whatever comes next', few([...r.faults.failed, ...r.faults.fell]));
}
end();
