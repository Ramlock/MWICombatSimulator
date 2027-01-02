// Test: the leaders of the last decision get their next run first (rounds.mjs leadersFirst, core.mjs roundReqs, --leaders-first), and only the order changes:
// the same runs are made and the search decides the same, round for round, with and without rounds ahead. On the synthetic pool, no page.
// Usage: node tools/test/run-tests.mjs whatif-leaders-first.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { leadersFirst } = await imp('tools/whatif/rounds.mjs');
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const quiet = async (f) => { const orig = console.log; console.log = () => {}; try { return await f(); } finally { console.log = orig; } };

const [a, b, c, d, gone] = 'abcde'.split('').map((id) => ({ id }));
const ids = (list) => list.map((x) => x.id).join('');
check('leaders first, best first, then the others as they were; a leader that is not in the round is not added', ids(leadersFirst([a, b, c, d], [d, gone, b])) === 'dbac', ids(leadersFirst([a, b, c, d], [d, gone, b])));
check('no leader yet: the order given', ids(leadersFirst([a, b, c, d], [])) === 'abcd');

const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
// One thread and no rounds ahead: the runs start in exactly the order they are asked for. Three leaders a pool, so that most changes are not leaders.
const search = async (flags) => {
    const started = [];
    const run = await quiet(() => runSynthetic(scenario, { levers: 'equip', 'max-steps': 2, leaders: 3, ...flags }, { poolWrap: (p) => ({ ...p, run: (t) => { started.push(t); return p.run(t); } }) }));
    return { ...run, started };
};
const decisions = (run) => { const { timing, args, round, ...result } = run.result; return JSON.stringify({ rounds: run.rounds.map(({ simHours, simHoursAll, ...r }) => r), result }); };
const idOf = (t) => t.variant + '#' + t.seed + '@' + t.h;
const built = await search({ jobs: 1, ahead: 0, 'leaders-first': 0 }), first = await search({ jobs: 1, ahead: 0 }), ahead = await search({ ahead: 4 });
check(`the search decides the same, round for round (${first.rounds.length} rounds, ${first.result.steps.length} steps)`, decisions(first) === decisions(built) && first.result.steps.length > 0 && first.rounds.length > 5);
check('the same runs are made, in another order', first.started.map(idOf).sort().join() === built.started.map(idOf).sort().join() && first.started.map(idOf).join() !== built.started.map(idOf).join(), `${first.started.length} against ${built.started.length}`);
check('with rounds run ahead it decides the same too', decisions(ahead) === decisions(built));

// The first stage: a run of a single change is named by the id its one operation has in the search (the level it ends at). Seed s of the changes is asked for in round s - 1 (2 runs in round 1, then 1 a round).
const idFor = (o) => { const worn = scenario.players.find((p) => p.name === o.player).player.equipment.find((e) => e.itemLocationHrid.endsWith('/' + o.slot)); return `${o.player}:${o.slot}=${worn.itemHrid.split('/').pop()}+${worn.enhancementLevel + o.delta}`; };
const nameOf = (t) => (t.ops.length === 1 && t.ops[0].op === 'enhance' ? idFor(t.ops[0]) : null);
const orderOf = (run, round) => {
    const rec = run.rounds.find((r) => r.stage === 'screen' && r.round === round - 1), lead = new Set(rec?.pools.flatMap((p) => p.leaders).filter((l) => !['near', 'tied'].includes(l.status)).map((l) => l.id));
    const names = run.started.filter((t) => t.tag === 'variant' && t.h === 50 && t.seed === round + 1).map(nameOf).filter(Boolean);
    const isLead = names.map((x) => lead.has(x)), lastLead = isLead.lastIndexOf(true), firstOther = isLead.indexOf(false);
    return { names, leaders: isLead.filter(Boolean).length, others: isLead.filter((x) => !x).length, ok: lastLead < firstOther };
};
const now = orderOf(first, 2), was = orderOf(built, 2);
check('round 2: every leader of round 1 gets its 3rd run before any other change', now.leaders > 0 && now.others > 0 && now.ok, JSON.stringify(now));
check('and without the option they are mixed (the check above can fail)', was.leaders > 0 && was.others > 0 && !was.ok, JSON.stringify(was));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
