// Test: the run limit of the what-if race in whole searches (rounds.mjs stopNear, --near-runs): a change whose true gain sits at the smallest gain worth showing
// stops being measured after 8 runs, is listed as about at the limit and never picked; with no limit it is measured on. That search picks nothing, so it also
// shows its last step, the runs of the setup as it is, as a row of its own (progress.mjs 'base'). On the synthetic pool, no page.
// Usage: node tools/test/run-tests.mjs whatif-run-limit.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const quiet = async (f) => { const orig = console.log; console.log = () => {}; try { return await f(); } finally { console.log = orig; } };

// Every paid change loses, but Alice's head +1: on the search's runs its gain is her limit itself (0.1 % of her profit), so no number of them tells it from the limit. On the fresh runs of
// the one more check it loses like the others, so it stays listed (whatif-one-row-per-slot.mjs has the check that passes).
const scenario = structuredClone(loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')));
const M = scenario.model, n = scenario.players.length, limit = 0.001 * (M.lootPerDay / n - M.supplies.Alice);
for (const e of scenario.effects) if (e.match.op === 'enhance') { delete e.searchBonus; e.loot = -60_000; if (e.match.player === 'Alice' && e.match.slot === 'head' && e.match.delta === 1) e.searchBonus = limit * n + 60_000; }
scenario.request = { ...scenario.request, levers: ['equip'] };
const headUp = (p) => { const h = scenario.players.find((x) => x.name === p).player.equipment.find((e) => e.itemLocationHrid.endsWith('/head')); return `${p}:head=${h.itemHrid.split('/').pop()}+${h.enhancementLevel + 1}`; }; // the search's id of a player's head one level up
const ID = headUp('Alice'), runsOf = (run) => Math.max(0, ...run.rounds.flatMap((r) => r.pools.flatMap((p) => p.leaders)).filter((l) => l.id === ID).map((l) => l.seeds));

const baseRows = [], looks = [];
const run = await quiet(() => runSynthetic(scenario, {}, { onRound: (r) => { if (r.provisional && r.stage === 'screen' && r.firstLook.have > 0) looks.push(r); } }));
// The last step of a search that picks nothing and has nothing at the limit to check: every change loses.
const nothing = structuredClone(scenario); for (const x of nothing.effects) delete x.searchBonus;
const bare = await quiet(() => runSynthetic(nothing, {}, { onProgress: (p) => { const r = p.stage === 'base' && p.parts?.find((x) => x.kind === 'base'); if (r) baseRows.push(r); } }));
const e = run.result.changes.find((c) => c.id === ID), last = run.rounds.filter((r) => r.stage === 'screen').at(-1), row = last.pools.flatMap((p) => p.leaders).find((l) => l.id === ID);
check('it stops after 8 runs and is saved as about at the limit, with the limit it was measured against', e?.state === 'near' && e.why.runs === 8 && Math.abs(e.why.bar / limit - 1) < 0.05 && runsOf(run) === 8, JSON.stringify([e, runsOf(run)]));
check('it is not picked, not in a left-out list, and the search ends by itself', run.outcome.stopped === false && run.result.steps.length === 0 && !run.result.notConfirmed.some((c) => c.id === ID) && !run.result.overPayback.some((c) => c.id === ID), JSON.stringify([run.result.steps.map((s) => s.id), run.result.notConfirmed.map((c) => c.id)]));
check('the last round still lists it, with the figure and range of its own 8 runs', row?.status === 'near' && Number.isFinite(row.buyerNet) && row.netLow < limit && row.netHigh >= limit && Math.abs(row.buyerNet - e.buyer.v) < 1e-6, JSON.stringify(row));
// The limit in the record, for the window's chip and line: 0.1 % and what that is a day for Alice, from the first look on; each other player's is there too, from his own supplies.
const screens = run.rounds.filter((r) => r.stage === 'screen'), own = (p) => 0.001 * (M.lootPerDay / n - M.supplies[p]);
check('every round record carries the limit: its share, and its Coin a day per player with changes of their own', screens.every((r) => r.limit.pct === 0.1 && Object.keys(r.limit.by).length >= 1 && Object.entries(r.limit.by).every(([p, v]) => Math.abs(v / own(p) - 1) < 0.05)) && last.limit.by.Alice > 0, JSON.stringify(last.limit));
check('the first look carries it too, once the setup as it is has a run', looks.length > 0 && looks.at(-1).limit.pct === 0.1 && Math.abs(looks.at(-1).limit.by.Alice / limit - 1) < 0.1, JSON.stringify(looks.at(-1)?.limit));
check('every record counts it apart, and the counts add up to the stage\'s changes', run.rounds.filter((r) => r.stage === 'screen').every((r) => { const c = r.candidates; return c.contending + c.paused + c.near + c.tied + c.refuted + c.out === c.total; }) && last.candidates.near >= 1, JSON.stringify(last.candidates));

check('a search that picks nothing shows its last runs (64 or more) as a running row, up to the last one', baseRows.length > 1 && baseRows.every((r) => r.state === 'running') && baseRows.at(-1).runsPlanned >= 64 && baseRows.at(-1).runsDone === baseRows.at(-1).runsPlanned && bare.lastProgress.parts.some((r) => r.kind === 'base' && r.state === 'done'), JSON.stringify([baseRows.length, baseRows.at(-1)]));

// Stop in the round after it stopped being measured, then resume from the stored runs: the same end.
let stopped = false;
const part = await quiet(() => runSynthetic(scenario, {}, { onRound: (rec, stop) => { if (!rec.provisional && rec.stage === 'screen' && rec.round === 5) { stopped = true; stop.requested = true; } } }));
const again = await quiet(() => runSynthetic(scenario, {}, { records: part.records }));
const sig = (r) => JSON.stringify(r.result.changes.map((c) => [c.id, c.state, c.seeds, c.why?.out, c.why?.round]));
check('stop and resume: the resumed search ends the same, change by change', stopped && sig(again) === sig(run));

// With no run limit the same change is measured past 8 runs (the round cap ends this search).
const free = await quiet(() => runSynthetic(scenario, { 'near-runs': 0, 'max-rounds': 12 }));
check('with --near-runs 0 it is measured past 8 runs', runsOf(free) > 8, String(runsOf(free)));

// A player with no profit of his own has a limit of 0: a change of his whose gain is 0 stops after 8 runs too, and the search ends by itself (it went on for ever). First with only Cara's
// profit below 0 (her supplies cost more than her share of the loot), then with every player's, as in a dungeon that loses Coin; there a clear gain is still picked.
const noGain = (loot, clear = 0) => { const s = structuredClone(scenario); if (loot) s.model.lootPerDay = loot; for (const x of s.effects) if (x.match.op === 'enhance' && x.match.slot === 'head' && x.match.delta === 1) { delete x.searchBonus; x.loot = x.match.player === 'Cara' || (loot && x.match.player === 'Alice') ? 0 : clear && x.match.player === 'Bob' ? clear : -60_000; } return s; };
const CAP = 60, stagesOf = (r) => Math.max(...r.rounds.map((x) => x.round)), entry = (r, id) => r.result.changes.find((c) => c.id === id), short = (r) => JSON.stringify([stagesOf(r), r.result.steps.map((s) => s.id), ...['Alice', 'Cara'].map((p) => entry(r, headUp(p)))]);
const atZero = (r, p) => { const x = entry(r, headUp(p)); return x?.state === 'near' && x.why.runs === 8 && x.why.bar === 0; };
const cara = await quiet(() => runSynthetic(noGain(0), { 'max-rounds': CAP }));
check('a player with no profit: his change with no gain stops after 8 runs against a limit of 0, and the search ends by itself', M.supplies.Cara > M.lootPerDay / n && atZero(cara, 'Cara') && stagesOf(cara) < CAP && cara.result.steps.length === 0, short(cara));
const LOW = 0.5 * n * Math.min(...Object.values(M.supplies)), all = await quiet(() => runSynthetic(noGain(LOW), { 'max-rounds': CAP }));
check('no player with a profit: the same for every one of them, and nothing is picked', scenario.players.every((p) => LOW / n < M.supplies[p.name]) && atZero(all, 'Alice') && atZero(all, 'Cara') && stagesOf(all) < CAP && all.result.steps.length === 0, short(all));
const won = await quiet(() => runSynthetic(noGain(LOW, 300_000), { 'max-rounds': CAP }));
check('no player with a profit: a clear gain is still picked, and the search ends by itself', won.result.steps[0]?.id === headUp('Bob') && stagesOf(won) < CAP, short(won));
const never = await quiet(() => runSynthetic(noGain(LOW), { 'near-runs': 0, 'max-rounds': CAP }));
check('with --near-runs 0 the same changes are measured past 8 runs, so the run limit is what stops them', ['Alice', 'Cara'].every((p) => entry(never, headUp(p)).seeds > 8), short(never));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
