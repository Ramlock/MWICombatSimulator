// Test: how sure a search must be (tools/whatif/level.mjs, --sure): one level gives the range shown, the cut and the check before a change is advised, by Student's t at the runs read,
// and the run limits that go with it; without it a search is what it was. The expected multipliers are printed tables of Student's t and of the normal distribution, not the code's own.
// Usage: node tools/test/run-tests.mjs whatif-how-sure.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { levelOf, runsFor, BEFORE } = await imp('tools/whatif/level.mjs');
const { errorsAt, cutMult, tMult } = await imp('tools/whatif/rounds.mjs');
const { verdict, rangeOf } = await imp('tools/whatif/sure.mjs');
const { acceptBoth } = await imp('tools/whatif/buyer.mjs');
const { confirmRow } = await imp('tools/whatif/loadoutfinal.mjs');
const { newRecord, figureOf } = await imp('tools/whatif/places.mjs');
const { flagArgs } = await imp('src/whatif/request.mjs');
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const near = (a, b, e) => Math.abs(a - b) <= e;
const quiet = async (f) => { const log = console.log; console.log = () => {}; try { return await f(); } finally { console.log = log; } };

// ---- The multipliers, against printed tables ----
const NORMAL = { 90: 1.645, 95: 1.960, 98: 2.326, 99: 2.576, 99.5: 2.807, 99.9: 3.291, 99.99: 3.891, 99.999: 4.417 };
for (const [pct, want] of Object.entries(NORMAL)) check(`${pct} %: many runs, ${want} errors, the same for the cut`, near(errorsAt(levelOf(pct).z), want, 6e-4) && near(levelOf(pct).pauseMult, want, 6e-4), String(levelOf(pct).pauseMult));
const T = [[90, 15, 1.753], [95, 15, 2.131], [99, 15, 2.947], [99.9, 15, 4.073], [99, 7, 3.499], [99.9, 7, 5.408], [99, 63, 2.656]];
for (const [pct, df, want] of T) { const l = levelOf(pct); check(`${pct} % at ${df + 1} runs: ${want} errors in the check, the cut and the range`, [errorsAt(l.z, df), cutMult(l.pauseMult, df), tMult(l.coverage, df)].every((m) => near(m, want, 1.5e-3)), JSON.stringify([errorsAt(l.z, df), cutMult(l.pauseMult, df)])); }
let refused = 0;
for (const bad of [89, 100, 0, -1, 'x', 99.9999]) { try { levelOf(bad); } catch { refused++; } }
check('a level outside 90 to 99.999, or no number, is refused', refused === 6);

// ---- The run limits ----
const pcts = Object.keys(NORMAL).map(Number).sort((a, b) => a - b), rising = (f) => pcts.every((p, i) => !i || f(levelOf(p)) >= f(levelOf(pcts[i - 1])));
check('the run limits rise with the level: 8 runs a change at 99 %, as before it', levelOf(99).nearRuns === 8 && rising((l) => l.nearRuns) && levelOf(99.999).nearRuns > levelOf(99).nearRuns && levelOf(90).nearRuns < 8);
check('the check: 64 runs at 95 % (its 2 errors), more above it, whole blocks of 16', levelOf(95).checkMax === 64 && rising((l) => l.checkMax) && levelOf(99).checkMax > 64 && pcts.every((p) => levelOf(p).checkMax % 16 === 0));
check('at its limit every level tells apart what 99 % does: the range after runsFor(level, n) is no wider than at 99 % after n, one run fewer is', [8, 16].every((n) => pcts.every((p) => { const c = p / 100, k = runsFor(c, n), w = (x, m) => tMult(x, m - 1) / Math.sqrt(m); return w(c, k) <= w(0.99, n) * (1 + 1e-6) && (k <= 2 || w(c, k - 1) > w(0.99, n)); })));
check('the last measure of all changes together never has fewer than 16 runs', pcts.every((p) => levelOf(p).confirmSeeds >= 16) && levelOf(99).confirmSeeds === 16 && levelOf(99.99).confirmSeeds > 16);

// ---- The decisions read it ----
const at = (v, se, df) => ({ accepted: false, buyerNet: v, buyerNetSe: se, buyerNetDf: df, floor: 0 }), z99 = levelOf(99).z;
check('the verdict: -2.8 errors at 16 runs is a loss at 95 % (2.13) and not yet one at 99 % (2.95)', verdict(at(-2.8, 1, 15), 16, { z: levelOf(95).z, goal: 'profit' }) === 'loss' && verdict(at(-2.8, 1, 15), 16, { z: z99, goal: 'profit' }) === 'more');
check('the range of an ending is the one shown: 2.947 errors each way at 16 runs', near(rangeOf(at(10, 1, 15), { z: z99, goal: 'profit' }).high, 12.947, 1e-3));
check('accepted: 2.8 errors over 0 at 16 runs passes at 95 % and not at 99 %; each side at its own runs', acceptBoth(2.8, 1, 1, 1, levelOf(95).z, 15, 15) && !acceptBoth(2.8, 1, 1, 1, z99, 15, 15) && acceptBoth(2.8, 1, 1, 1, z99, 200, 15));
check('a number of errors stays that number, whatever the runs (--z, the searches before the level)', errorsAt(2, 3) === 2 && acceptBoth(2, 1, 0, 1, 2, 3, 3) && !acceptBoth(1.99, 1, 0, 1, 2, 3, 3));
{
    // A row whose gain is 2.5 errors over what it costs to stay even, at 16 runs: enough at 2 errors, not at 99 %.
    const samples = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [i + 1, 2.5 + (i % 2 ? 1 : -1) * 4 * Math.sqrt(15 / 16)])); // mean 2.5, error 1
    const row = () => ({ ops: [], price: { cost: 0 }, slopes: [], held: [] }), ask = (margin) => confirmRow(row(), { measure: async () => ({ samples }), limit: 365, floor: 0, block: 16, max: 16, hours: 1, margin });
    check('a loadout\'s and a book\'s own check follow the level too', (await ask(2)) === true && (await ask(z99)) === false);
}

// ---- Places ----
const cp = (v) => ({ party: { profitAfterTaxPerDay: v, deathsPerHour: 0, expPerHour: 0 } }), look = [10, 12, 14, 16].map(cp);
check('a place\'s range is at the level (t at 3 degrees of freedom: 5.841 at 99 %, 2.353 at 90 %)', near((figureOf(look, 'profit', 1, 0.99).hi - 13) / figureOf(look, 'profit', 1).se, 5.841, 2e-3) && near((figureOf(look, 'profit', 1, levelOf(90).coverage).hi - 13) / figureOf(look, 'profit', 1).se, 2.353, 2e-3));
check('the record of a run of places says its level, an older one has none', newRecord({ id: 'a', goal: 'profit', players: 1, places: [], levers: [], sure: 99.9 }).sure === 99.9 && !('sure' in newRecord({ id: 'a', goal: 'profit', players: 1, places: [], levers: [] })));
check('the window\'s request passes it on', flagArgs({ setups: [{ name: 'A' }], players: ['A'], sure: 99.9 }).join(' ').includes('--sure 99.9'));

// ---- Whole searches ----
const scenario = structuredClone(loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')));
scenario.request = { ...scenario.request, levers: ['equip'], 'max-steps': 1 };
const run = (flags) => quiet(() => runSynthetic(scenario, flags));
const before = await run({}), named = await run({ z: 2, 'pause-mult': 3, coverage: 0.99, 'near-runs': 8 }), usual = await run({ sure: 99 }), high = await run({ sure: 99.99 }), low = await run({ sure: 90 }), mixed = await run({ sure: 99.9, z: 2, coverage: 0.95 });
const chosen = (r) => JSON.stringify([r.result.steps, r.result.changes, r.result.rounds]);
check('with no level a search is the one the old flags name, run for run, and its result names no level', chosen(before) === chosen(named) && before.runs === named.runs && !('sure' in before.result) && before.result.z === 2 && before.result.pickCheck.maxSeeds === 64);
check('a search at 99 % says so, with the limits it used', usual.result.sure === 99 && near(usual.result.z, 2.5758, 1e-3) && near(usual.result.rounds.pauseMult, 2.5758, 1e-3) && usual.result.rounds.coverage === 0.99 && usual.result.pickCheck.maxSeeds === levelOf(99).checkMax && usual.result.rounds.nearRuns === 8);
check('its rounds carry the level\'s range', [[high, 0.9999], [low, 0.9]].every(([s, c]) => { const races = s.rounds.filter((r) => !r.part); return races.length > 0 && races.every((r) => r.coverage === c); }));
check(`a surer search takes more runs (${low.runs} at 90 %, ${usual.runs} at 99 %, ${high.runs} at 99.99 %)`, low.runs < usual.runs && usual.runs < high.runs);
check('a flag of its own wins over the level, the rest follows it', mixed.result.z === 2 && mixed.result.rounds.coverage === 0.95 && near(mixed.result.rounds.pauseMult, 3.2905, 1e-3));
check('the reading that confirmed a step carries the runs its error is read at', usual.result.steps.every((s) => Number.isFinite(s.fresh.df) && Number.isFinite(s.fresh.buyerNetDf)));
check('the report says how sure', usual.markdown.includes('99 % sure') && !before.markdown.includes('% sure') && before.markdown.includes('accept at 2 se'));
check('BEFORE is what every search had: 2, 3, 99 %, 8, 64, 16', BEFORE.z === 2 && BEFORE.pauseMult === 3 && BEFORE.coverage === 0.99 && BEFORE.nearRuns === 8 && BEFORE.checkMax === 64 && BEFORE.confirmSeeds === 16);

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
