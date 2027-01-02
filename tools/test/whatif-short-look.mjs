// Test: the short first look of the coffee stage (tools/whatif/shortlook.mjs): a set that is best by a small margin survives it, a clearly bad one leaves at it;
// no look in a dungeon, in a zone with few fights a run, or on a set an older search measured with long runs; the whole search picks what it picks without a
// look, for fewer simulated hours, and a stop, a resume and a pressed Skip during the look end the same. On planted figures and the synthetic pool, no page.
// Usage: node tools/test/run-tests.mjs whatif-short-look.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { loadScenario, runSynthetic, gauss } = await imp('tools/whatif/synthetic.mjs');
const { shortLook, lookOptions, LOOK_FIGHTS } = await imp('tools/whatif/shortlook.mjs');
const { diffStat } = await imp('tools/whatif/buyer.mjs');
const { changeEntry, nearestSeparation } = await imp('tools/whatif/rounds.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const quiet = async (f) => { const orig = console.log; console.log = () => {}; try { return await f(); } finally { console.log = orig; } };

// ---- The look alone, on planted sets of one player: the best is 0.1M over its rival; a short run's error is 0.8M ----
const PLAN = { best: 3.0e6, rival: 2.9e6, middle: 1.5e6, bad: -8e6, worse: -20e6 }, SD = 0.8e6;
async function lookOn(salt, over = {}) {
    const asked = [], cands = Object.entries(PLAN).map(([id, gain]) => ({ id, player: 'P', cost: { cost: 0 }, gain, ...(over.fields?.[id] ?? {}) }));
    const run = (c, seed) => 80e6 + (c ? c.gain : 0) + SD * gauss(`${salt}|${c ? c.id : 'now'}|${seed}`);
    const got = await shortLook(cands, {
        runs: 5, hours: 2, baseMult: 4, baseKey: 'now', dungeon: false, longSeeds: [1, 2], longHours: 50, seeds: (k) => Array.from({ length: k }, (_, i) => 30001 + i), has: () => false,
        ask: async (list) => { asked.push(...list); return true; }, baseRuns: (seeds) => seeds.map(() => ({ encountersPerHour: 60 })), breathe: async () => {},
        estimate: (c, vs, bs) => { const e = diffStat(vs.map((s) => run(c, s)), bs.map((s) => run(null, s)), 'unpaired', vs.map((s) => run(null, s))); return { seeds: vs, net: e.gain, netSe: e.se, netDf: e.df, gain: e.gain, se: e.se, df: e.df }; },
        limits: () => ({ goal: 'profit', mult: 3, byPlayer: true, order: ['P'], payLimit: 0, bars: new Map([['P', 0.1e6]]) }), stamp: { round: 1, stage: 'drinks', barPct: 0.12 }, ...over.at });
    return { got, asked, cands, out: Object.fromEntries(cands.map((c) => [c.id, c.out])) };
}
const TIMES = 300, tally = { best: 0, rival: 0, middle: 0, bad: 0, worse: 0 };
let one = null;
for (let i = 0; i < TIMES; i++) { one = await lookOn('s' + i); for (const id in tally) if (one.out[id]) tally[id]++; }
check(`the best set and the one just behind it stay (${TIMES} draws: the best left ${tally.best} times, its rival ${tally.rival})`, tally.best <= 3 && tally.rival <= 3, JSON.stringify(tally));
check('the clearly bad sets leave at it', tally.bad >= 0.97 * TIMES && tally.worse === TIMES, JSON.stringify(tally));
check('every set has runs of its own before any leaves, and the setup as it is four times as many', one.got.tried === 5 && one.cands.every((c) => one.asked.filter((r) => r.c === c).length === 5) && one.asked.filter((r) => r.c === null).length === 20 && one.got.runs === 45, JSON.stringify(one.got));
const bad = changeEntry(one.cands.find((c) => c.id === 'worse'), { goal: 'profit', n: 5 }), good = one.cands.find((c) => c.id === 'best');
check('a set that left has its reason, its round, its own margin and the hours of its runs', bad.state === 'out' && bad.why.round === 1 && bad.why.stage === 'drinks' && bad.buyer.pm > 0 && bad.seeds === 5 && bad.runHours === 2, JSON.stringify(bad));
check('a set known from short runs only tells no rounds to go', good.est.look === 2 && nearestSeparation([{ changes: [good, one.cands.find((c) => c.id === 'rival')] }], { goal: 'profit', mult: 3, rounds: 1 }) === null);
const none = async (name, over, wantRuns = 0) => { const r = await lookOn('n', over); check(name, r.got.tried === 0 && r.asked.length === wantRuns && Object.values(r.out).every((o) => o === undefined) && r.cands.every((c) => !c.est), JSON.stringify([r.got, r.asked.length, r.out])); };
await none('no look in a dungeon', { at: { dungeon: true } });
await none('no look with 0 runs', { at: { runs: 0 } });
await none(`no look where a short run holds under ${LOOK_FIGHTS} fights: only the setup as it is ran`, { at: { baseRuns: (s) => s.map(() => ({ encountersPerHour: LOOK_FIGHTS / 2 - 1 })) } }, 20);
await none('no look on sets an older search holds the long runs of', { at: { has: (c, s, h) => h === 50 } });
const twice = await lookOn('t', { fields: { best: { k: 2 }, rival: { lookBase: 'now' }, bad: { out: 'beaten' } } });
check('a set already measured on this base takes no part', twice.got.tried === 2 && !twice.asked.some((r) => ['best', 'rival', 'bad'].includes(r.c?.id)), JSON.stringify(twice.got));
const cut = await lookOn('c', { at: { ask: async (list) => (list[0].c ? false : true) } });
check('a look that is stopped cuts nothing', cut.got.ended === false && Object.values(cut.out).every((o) => o === undefined));
const opt = (f, unitH = 50) => { try { return JSON.stringify(lookOptions((n, d) => f[n] ?? d, { unitH })); } catch (e) { return 'refused'; } };
check('the options: 5 runs of 2 h; 0 runs is no look; 2 runs, or runs as long as the race\'s, are refused', opt({}) === '{"runs":5,"hours":2}' && opt({ 'look-runs': 0 }) === '{"runs":0,"hours":2}' && opt({ 'look-runs': 2 }) === 'refused' && opt({ 'look-hours': 50 }) === 'refused');
check('a search whose own runs are 1 h or 2 h starts, with no look; a length named by hand is still checked', opt({}, 1) === '{"runs":0,"hours":2}' && opt({}, 2) === '{"runs":0,"hours":2}' && opt({}, 3) === '{"runs":5,"hours":2}' && opt({ 'look-hours': 2 }, 2) === 'refused');

// ---- Whole searches, drinks only ----
const scenario = structuredClone(loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')));
scenario.request = { ...scenario.request, levers: ['drinks'] };
// Beside the scenario's good coffees (a few tens of thousands of Coin a day apart), any other new coffee costs the party 400,000 a day.
scenario.effects = [...scenario.effects.filter((e) => !(e.match.op === 'drink' && !e.match.item)), ...scenario.players.map((p) => ({ match: { op: 'drink', player: p.name }, loot: -400_000, supplies: 2000 }))];
const search = (extra = {}, opts = {}) => quiet(() => runSynthetic(scenario, extra, opts));
const hours = (r) => r.records.reduce((a, x) => a + x.hours, 0), isLook = (x) => x.tag === 'look', chosen = (r) => JSON.stringify(r.result.baselineOps);
const sig = (r) => JSON.stringify([r.result.baselineOps, r.result.changes.map((c) => [c.id, c.state, c.seeds, c.buyer?.v, c.why?.out, c.why?.round])]);
const [on, off] = await Promise.all([search(), search({ 'look-runs': 0 })]);
const sets = new Set(on.rounds.length ? on.result.changes.map((c) => c.id) : []).size, long1 = (r) => new Set(r.records.filter((x) => x.hours === 50 && x.seed <= 10000).map((x) => x.key)).size - 1;
check(`the same coffees are picked with the look and without it (${sets} sets)`, on.result.baselineOps.length > 0 && chosen(on) === chosen(off), chosen(on) + ' ' + chosen(off));
check(`fewer sets get long runs (${long1(on)} against ${long1(off)}), for fewer simulated hours (${hours(on)} against ${hours(off)})`, long1(off) === sets && long1(on) < sets / 4 && hours(on) < hours(off));
check('the look\'s runs are 2 h on seeds of their own, and no long run is on one of these', on.records.filter(isLook).length === 5 * sets + 20 && on.records.every((x) => isLook(x) === (x.seed > 30000) && isLook(x) === (x.hours === 2)) && !off.records.some(isLook), String(on.records.filter(isLook).length));
check('every set has runs of its own', on.result.changes.every((c) => c.seeds >= 2) && on.result.changes.filter((c) => c.runHours).every((c) => c.runHours === 2 && c.seeds === 5 && c.state !== 'contending' && c.state !== 'leader'), JSON.stringify(on.result.changes.find((c) => c.seeds < 2)));
check('round 1 counts every set, and no row of any round rests on a short run', on.rounds[0].candidates.total === sets && on.rounds[0].candidates.out > 0 && on.rounds.filter((r) => !r.part).every((r) => { const c = r.candidates; return c.contending + c.paused + c.near + c.tied + c.refuted + c.out === c.total && r.pools.every((p) => p.leaders.every((l) => l.hours === (l.seeds + l.readingSeeds) * 50 && l.seeds >= 2)); }), JSON.stringify(on.rounds[0].candidates));

// A stop inside the look and one after it: the resumed search ends the same and makes no run twice.
const stopAt = (n) => { let stop = null, made = 0; return { onStart: (s) => { stop = s; }, poolWrap: (p) => ({ ...p, run: async (t) => { const r = await p.run(t); if (++made === n) stop.requested = true; return r; } }) }; };
for (const [where, n] of [['inside the look', 60], ['in round 1', 5 * sets + 20 + 6]]) {
    const part = await search({}, stopAt(n)), again = await search({}, { records: part.records, aux: part.aux }), ids = again.records.map((x) => x.key + '#' + x.seed + '#' + x.hours);
    check(`stopped ${where} and resumed: the same end, no run made twice`, part.outcome.stopped && part.records.length < on.records.length && sig(again) === sig(on) && new Set(ids).size === ids.length && again.runs === again.records.length - part.records.length, `${part.records.length} ${again.records.length} ${on.records.length}`);
}
// A search from before the look, stopped after round 1: it goes on with its long runs and no look, to the end it would have had.
const old = await search({ 'look-runs': 0 }, { onRound: (r, stop) => { if (!r.provisional && r.round === 1) stop.requested = true; } }), resumed = await search({}, { records: old.records, aux: old.aux });
check('an older search resumes on its long runs, with no look', old.outcome.stopped && !resumed.records.some(isLook) && sig(resumed) === sig(off));
// Skip pressed during the look: the stage ends with nothing changed, and a resume ends it at the same point with no new run of it.
let pressed = false, skipStop = null;
const skip = await search({}, { onProgress: (p) => { if (!pressed && p.stage === 'drinks' && p.runsDone === 40) { pressed = true; skipStop.press('skip'); } }, onStart: (s) => { skipStop = s; } });

const after = await search({}, { records: skip.records, aux: skip.aux });
check('Skip during the look ends the stage with the coffees as they are, and a resume ends it there too', pressed && skip.result.baselineOps.length === 0 && skip.result.endedBySkip.drinks === true && skip.result.endedByUser.drinks === 0 && after.result.baselineOps.length === 0 && after.records.filter(isLook).length === skip.records.filter(isLook).length, JSON.stringify([skip.result.endedByUser, skip.result.baselineOps, after.records.length, skip.records.length]));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
