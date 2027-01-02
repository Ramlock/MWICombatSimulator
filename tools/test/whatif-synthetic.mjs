// Test: the what-if rules on a synthetic simulation (tools/whatif/synthetic.mjs, scenario tools/test/synthetic/scenario.json). Every change the core builds
// from the scenario's party and prices has a known true gain, cost and noise, so the rule has a known answer in each case: a clear winner, a loser, a tied
// pair, a change under the smallest gain worth showing, a paid change that fails the payback limit, one that passes, a pick that fails the fresh-run check, a player whose profit
// is zero or below. Two parts: the elimination rule (rounds.mjs eliminate, pure) on the scenario's true numbers, and the whole search (core.mjs main) on the
// synthetic pool, with no page. The same scenario drives a real-page run (runner `--synthetic`).
// Usage: node tools/test/run-tests.mjs whatif-synthetic.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { loadScenario, runSynthetic, applyScenarioToRequest, checkpointFor, createSyntheticPool } = await imp('tools/whatif/synthetic.mjs');
const { eliminate, tMult } = await imp('tools/whatif/rounds.mjs');
const { makePricer } = await imp('tools/whatif/prices.mjs');
const { MIN_GAIN_PCT } = await imp('src/whatif/minGain.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const n = scenario.players.length, M = scenario.model, PAY = 365;

// ---- The scenario itself ----
check('scenario: generic names, no coin in any setup, a price snapshot with a timestamp', scenario.players.map((p) => p.name).join() === 'Alice,Bob,Cara' && scenario.players.every((p) => !('coin' in p) && !('coin' in p.player)) && Number.isFinite(scenario.market.timestamp));
{
    const a = checkpointFor(scenario, { variant: 'v', seed: 7, ops: [] }, 50), b = checkpointFor(scenario, { variant: 'v', seed: 7, ops: [] }, 50), c = checkpointFor(scenario, { variant: 'v', seed: 8, ops: [] }, 50);
    check('checkpoint: seeded (same task, same numbers; another seed, another)', JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) !== JSON.stringify(c));
    const up = checkpointFor(scenario, { variant: 'w', seed: 7, ops: [{ op: 'enhance', player: 'Alice', slot: 'body', delta: 2 }] }, 50);
    const loot = (cp) => cp.party.profitAfterTaxPerDay + cp.party.consumablesPerDay;
    check('checkpoint: the party loot is the profit after tax plus its consumables, and an op adds its true gain (up to the noise)', Math.abs(loot(up) - M.lootPerDay - 150_000) < 6 * M.lootSd50 && Math.abs(loot(a) - M.lootPerDay) < 6 * M.lootSd50);
    const fresh = (seed) => loot(checkpointFor(scenario, { variant: 'z', seed, ops: [{ op: 'enhance', player: 'Bob', slot: 'body', delta: 2 }] }, 50));
    const mean = (f, from) => Array.from({ length: 60 }, (_, i) => f(from + i)).reduce((x, y) => x + y, 0) / 60;
    check('checkpoint: a search-seed bonus is on the search seeds (<= 10000) only: Bob body +2 reads +145K there, ~0 on seeds above', mean(fresh, 1) - M.lootPerDay > 100_000 && Math.abs(mean(fresh, 20001) - M.lootPerDay) < 20_000);
    const pool = createSyntheticPool(scenario), r = await pool.run({ variant: 'v', seed: 1, ops: [], checkpoints: [50, 300] });
    check('pool: answers { variant, seed, wallSeconds, checkpoints } with one checkpoint per hour asked; kill() makes it answer null', r.variant === 'v' && r.seed === 1 && r.checkpoints.map((c) => c.simHours).join() === '50,300' && (pool.kill(), await pool.run({ variant: 'v', seed: 2, ops: [], checkpoints: [50] })) === null);
    const body = applyScenarioToRequest({ goal: 'exp', options: { prices: 'x', zone: 'z' }, levers: ['all'] }, scenario);
    check('request: the scenario\'s party, prices, budgets and levers replace the window\'s; the id follows the scenario', body.setups === scenario.players && body.options.marketplace === scenario.market && !('prices' in body.options) && body.options.zone === 'z' && body.goal === 'profit' && body.levers.join() === 'equip,foods,drinks' && body.budgets === scenario.budgets && typeof body.synthetic === 'string');
}

// ---- Part 1: the elimination rule on the scenario's true numbers ----
const pricer = makePricer(scenario.market.marketData);
const eff = (player, slot, delta) => scenario.effects.find((e) => e.match.op === 'enhance' && e.match.player === player && e.match.slot === slot && e.match.delta === delta);
const cand = (player, slot, delta, se = 200) => {
    const item = scenario.players.find((p) => p.name === player).player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + slot);
    const cost = pricer.upgrade(item.itemHrid, item.enhancementLevel, item.enhancementLevel + delta).cost, e = eff(player, slot, delta);
    return { id: `${player}:${slot}+${delta}`, player, cost: { cost }, monotone: true, est: { net: e.loot / n, netSe: se } }; // the true buyer's gain per user (no supplies change on a plain enhance)
};
const shareOf = (fraction) => new Map(scenario.players.map((p) => [p.name, fraction * (M.lootPerDay / n - M.supplies[p.name])]));
const bars = shareOf(MIN_GAIN_PCT / 100), ties = shareOf(0.01); // the default limit that rules a change out, and the tie width
const outOf = (list, { mult = 3, limits = bars } = {}) => { eliminate(list, { goal: 'profit', mult, bars: limits, ties, payLimit: PAY }); return Object.fromEntries(list.map((c) => [c.id, c.out])); };
{
    check('zero-or-below player: Cara spends more than her share of the loot, so her bar is not above 0 (no bar)', M.supplies.Cara > M.lootPerDay / n && !(bars.get('Cara') > 0) && bars.get('Alice') > 0 && bars.get('Bob') > 0);
    const out = outOf([cand('Alice', 'body', 2), cand('Alice', 'head', 1), cand('Alice', 'head', 3), cand('Alice', 'legs', 1), cand('Cara', 'head', 1)]);
    check('rule: a clear winner is not out', out['Alice:body+2'] === undefined);
    check('rule: a loser is out: an enhancement cannot lose (monotone), so it reads 0, below the bar and below the winner lower end', out['Alice:legs+1'] === 'bar');
    check('rule: a small gain above the limit (3K a user, limit about 1K at the default share) is not cut by it: alone it stands, and beside a much better one it is beaten', out['Alice:head+1'] === 'beaten' && outOf([cand('Alice', 'head', 1)])['Alice:head+1'] === undefined);
    check('rule: the same change is cut when the field is set to 1 % (8.5K)', outOf([cand('Alice', 'head', 1)], { limits: shareOf(0.01) })['Alice:head+1'] === 'bar');
    check('rule: a paid change that cannot pay back in 365 days even at its upper end is cut by the payback limit', out['Alice:head+3'] === 'payback');
    const tie = outOf([cand('Bob', 'head', 1, 1200), cand('Bob', 'head', 2, 1200)]);
    check('rule: a tied pair (same true gain, ranges 3.6K wide each way, best-case gap under Bob\'s tie width, 1 % of his profit) ends on the higher one (shorter payback) and the other is tied', tie['Bob:head+1'] === undefined && tie['Bob:head+2'] === 'tied');
    const wide = outOf([cand('Bob', 'head', 1, 8000), cand('Bob', 'head', 2, 8000)]);
    check('rule: the same pair with wide ranges is not a tie (the error margins are inside the ends)', wide['Bob:head+1'] === undefined && wide['Bob:head+2'] === undefined);
    const after = (k1, k2, tieRuns) => { const l = [cand('Bob', 'head', 1, 8000), cand('Bob', 'head', 2, 8000)]; l[0].est.seeds = Array(k1).fill(1); l[1].est.seeds = Array(k2).fill(1); eliminate(l, { goal: 'profit', mult: 3, bars, ties: new Map(), payLimit: PAY, tieRuns }); return l.map((c) => c.out ?? '-').join(); };
    check('rule: with a run limit for ties (a dungeon) that pair is tied once both have those runs, whatever the tie width; with fewer, or with no limit, it is not', after(16, 16, 16) === '-,tied' && after(16, 15, 16) === '-,-' && after(15, 16, 16) === '-,-' && after(99, 99, 0) === '-,-', [after(16, 16, 16), after(16, 15, 16), after(99, 99, 0)].join(' '));
    const cara = outOf([cand('Cara', 'head', 1)]);
    check('rule: a player with no bar is never cut by it (Cara\'s 1K a user change stays standing)', cara['Cara:head+1'] === undefined);
    const pass = outOf([cand('Alice', 'body', 2)]);
    check('rule: a paid change that pays back inside the limit (1M for 50K a user a day = 20 days) stays', pass['Alice:body+2'] === undefined);
}

// ---- Part 2: the whole search on the synthetic pool ----
const t0 = Date.now();
// The progress sequence: the stage fields (round, phase, the stage counters) belong to the race that reports them and leave the progress object with it, so a later
// stage (the confirmation, the pick check after a race, the end) never shows the counters of the stage before it (the Confirmation row once showed "Greedy step 4"'s).
const STAGE_FIELDS = ['round', 'phase', 'stageContending', 'stagePaused', 'stageAcceptable', 'stageSeparate', 'stageDropped', 'stageBack', 'stageRuns', 'stageSimHours', 'stageEnded', 'stageSkipped'];
const carried = [], seenStages = new Set();
// A race stage that has ended stays a done row (no stage buttons) through the pick checks that follow under its name (TODO row 93: a Skip pressed
// just before the pick check showed its stage running, buttons and all, until the search ended, 25 s on a real search).
let endedStage = null, afterEnd = 0;
const reran = [], doneRowRuns = [];
const run = await runSynthetic(scenario, {}, { onProgress: (p) => {
    if (p.stageEnded) endedStage = p.stageEnded;
    else if (endedStage && p.stage === endedStage) reran.push(`${p.stage}: the end mark went`);
    // A batch started under an ended stage's own name (ensure's first message: none done, some planned) is work drawn on a Done row; a Change's work after its
    // race is its check instead (core.mjs checkOn: stage 'confirming picks'), so no such message exists.
    if (endedStage && p.stage === endedStage && p.runsDone === 0 && p.runsPlanned > 0) doneRowRuns.push(`${p.stage}: ${p.runsPlanned} runs started on a done row`);
    if (endedStage && p.stage === endedStage) { afterEnd++; const live = (p.parts || []).filter((r) => r.state === 'running' && r.kind !== 'picks'); if (live.length) reran.push(`${p.stage}: ${live.map((r) => r.kind + ':' + r.index).join(',')} running`); }
    if (endedStage && p.stage !== endedStage) endedStage = null;
    seenStages.add(/^greedy step/.test(p.stage) ? 'greedy step' : p.stage);
    const conf = (p.parts || []).find((x) => x.kind === 'confirmation');
    if ((p.stage === 'confirmation' || p.stage === 'done') && (STAGE_FIELDS.some((k) => p[k] !== undefined) || (conf && (conf.round !== undefined || conf.runs !== undefined || conf.simHours !== undefined)))) carried.push(`${p.stage}: ${STAGE_FIELDS.filter((k) => p[k] !== undefined).join(',')} ${JSON.stringify(conf)}`);
} });
const res = run.result, steps = res.steps, step = (i) => steps[i];
check("progress: no batch of runs starts under an ended race stage's name (a Change's work after its race is its check, on its row)", doneRowRuns.length === 0, doneRowRuns.slice(0, 3).join(' | '));
check(`progress: an ended race stage stays done (no running row, its end mark kept) on every message under its name after its end (${afterEnd} such messages)`, afterEnd > 0 && reran.length === 0, reran.slice(0, 3).join(' | '));
check('progress: a greedy step with rounds, then the confirmation: the confirmation (and the end) carry no round and no stage counters, on the record or on its row', seenStages.has('greedy step') && seenStages.has('confirmation') && carried.length === 0, carried.slice(0, 2).join(' | '));
const opsOf = (s) => (s.ops ?? s.est?.ops ?? []);
const hasOp = (s, player, slot, delta) => JSON.stringify(s).includes(`"player":"${player}","slot":"${slot}","delta":${delta}`);
// Accept together (design: accept together): the screen race's two clear changes of two players, Alice body +2 and Bob head +2, cannot be separated (equal
// gain per coin), so it ends with one step holding both, checked with each left out once; the report and the window list the members.
{
    const s0 = step(0), ids = (s0?.members || []).map((m) => m.id).sort().join(' + ');
    check('together: the screen race ends with one step whose members are Alice body +2 and Bob head +2', s0?.kind === 'set' && s0.members.length === 2 && hasOp(s0, 'Alice', 'body', 2) && hasOp(s0, 'Bob', 'head', 2) && s0.desc.includes(' + '), JSON.stringify(s0?.members?.map((m) => m.desc)));
    check('together: the step holds the set\'s fresh reading, the summed cost, and each member\'s own gain (set against set without it)', s0?.fresh?.accepted === true && s0.cost === s0.members.reduce((a, m) => a + m.cost, 0) && s0.members.every((m) => m.marginal && Number.isFinite(m.marginal.gainPerUser)), ids);
    check('together: the report shows the step marked and one line per member with its own gain', /\(accepted together\)/.test(run.markdown) && s0.members.every((m) => run.markdown.includes(`↳ ${m.desc} (own gain`)));
    const { renderResult } = await imp('src/whatif/panel.mjs');
    const html = renderResult(res, (k) => k);
    const bs = Object.entries(s0?.buyers || {}), longest = bs.reduce((a, e) => (!a || (e[1].payback ?? -1) > (a[1].payback ?? -1) ? e : a), null);
    check('together: a set of two buyers shows the payback and net of a real buyer and net, the longest payback (each on his own cost), and one tooltip line per buyer on each of its lines (of every set step with two or more buyers)', bs.length === 2 && bs.every(([, b]) => b.cost > 0 && Number.isFinite(b.payback)) && s0.payer === longest[0] && s0.payback === longest[1].payback && s0.buyerNet === longest[1].buyerNet && (html.match(/result\.setBuyer/g) || []).length === res.steps.reduce((a, s) => a + (s.buyers && Object.keys(s.buyers).length > 1 ? Object.keys(s.buyers).length * s.members.length : 0), 0), JSON.stringify({ payer: s0?.payer, payback: s0?.payback, buyers: s0?.buyers }));
    check('together: the window draws one line per player, each with their own name, and the members\' own gains in the tooltip', /data-set="2"/.test(html) && /title="result\.setMarginals/.test(html) && /<td data-set-player>Alice<\/td>/.test(html) && /<td data-set-player>Bob<\/td>/.test(html) && !/title="[^"]*&lt;/.test(html), (/title="result\.setMarginals[^"]*"/.exec(html) || [''])[0].slice(0, 300));
}
const raceRounds = run.rounds.filter((x) => !x.part); // a part that is no race has a record too (rowfigures.mjs, checked by whatif-row-figures.mjs)
console.log(`     (full search: ${run.runs} synthetic runs, ${run.rounds.length} rounds, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
// No leader check that can change nothing (core.mjs needsReading): a leader whose pick check has its verdict (shown 'confirmed') takes no more reading runs in
// that race, so its reading seeds stay where the verdict fell, never past SURE_MAX; a round in which no leader needs one makes no reading run (read on a search with no rounds ahead).
{
    const { SURE_MAX } = await imp('tools/whatif/sure.mjs');
    const real = raceRounds.filter((r) => !r.provisional), at = new Map(), grew = [];
    for (const r of real) for (const l of r.pools.flatMap((p) => p.leaders)) {
        const key = `${r.stage}|${l.id}`;
        if (at.has(key) && l.readingSeeds !== at.get(key)) grew.push(`${r.stage} round ${r.round} ${l.id}: ${at.get(key)} -> ${l.readingSeeds}`);
        if (!at.has(key) && l.status === 'confirmed') at.set(key, l.readingSeeds);
    }
    const maxRead = Math.max(...real.flatMap((r) => r.pools.flatMap((p) => p.leaders.map((l) => l.readingSeeds))));
    check(`reading: a leader with its verdict takes no more reading seeds in its race (${at.size} such leaders), and none passes ${SURE_MAX}`, at.size > 0 && grew.length === 0 && maxRead <= SURE_MAX, grew.slice(0, 3).join(' | ') + ` max ${maxRead}`);
    const readRounds = new Set(); let at0 = null; // stage#round of every round that made a reading run
    const solo = await runSynthetic(scenario, { ahead: 0, levers: 'equip', 'max-steps': 2 }, { onProgress: (p) => { if (p.round !== undefined) at0 = `${p.stage}#${p.round}`; }, poolWrap: (p) => ({ ...p, run: (t) => { if (t.tag === 'read') readRounds.add(at0); return p.run(t); } }) });
    const led = (p) => p.leaders.filter((l) => !['near', 'tied'].includes(l.status)); // a change stopped at the run limit is listed under the leaders, and is none
    const quiet = solo.rounds.filter((r) => r.pools.some((p) => led(p).length) && !readRounds.has(`${r.stage}#${r.round}`));
    check(`reading: a race whose leaders all have their verdict runs rounds of search runs only, with no reading run (${quiet.length} such rounds)`, quiet.length > 0 && quiet.every((r) => r.pools.every((p) => led(p).every((l) => l.status !== 'few' && l.readingSeeds >= 16))));
}
// The rows' order in every round record of the whole search: the firm figures sorted by the pool's column, best first, then the rough ones (src/whatif/figure.mjs isRough), then the changes with no
// run in build order; a pool with no run at all has sortedBy null and its column in sortPending. Display order only.
{
    const { hasFigure, isRough } = await imp('src/whatif/figure.mjs');
    const builtUp = (rows) => rows.every((l, i) => i === 0 || rows[i - 1].built <= l.built);
    const part = (l) => (!hasFigure(l) ? 2 : isRough(l) ? 1 : 0), cols = ['buyerNet', 'payback', 'reading'], inParts = (rows) => rows.every((l, i) => i === 0 || part(rows[i - 1]) <= part(l));
    const good = (p) => (p.leaders.some(hasFigure) ? cols.includes(p.sortedBy) && inParts(p.leaders) && builtUp(p.leaders.filter((l) => !hasFigure(l))) && p.sortPending === undefined : p.sortedBy === null && cols.includes(p.sortPending) && builtUp(p.leaders));
    // The changes stopped at the run limit ('near') follow the leaders in a list of their own; the rule below is the leaders'.
    const pools = raceRounds.flatMap((r) => r.pools).map((p) => ({ ...p, leaders: p.leaders.filter((l) => !['near', 'tied'].includes(l.status)) })).filter((p) => p.leaders.length);
    check('order: in every round record each pool follows the rule (firm figures first, then rough ones, then changes with no run; build order and sortedBy null while none has a run)', pools.length > 0 && pools.every(good) && pools.every((p) => p.leaders.every((l) => Number.isInteger(l.built))), String(pools.filter((p) => !good(p)).length));
    check('order: a pool\'s range width is a firm top row\'s, never a rough one\'s', pools.filter((p) => Number.isFinite(p.rangeWidth)).every((p) => part(p.leaders[0]) === 0) && pools.some((p) => Number.isFinite(p.rangeWidth)));
    check('order: from round 1 on every listed change has a figure, some rough and some firm in one table', pools.every((p) => p.leaders.every(hasFigure)) && pools.some((p) => p.leaders.some(isRough) && !p.leaders.every(isRough)), String(pools.filter((p) => !p.leaders.every(hasFigure)).length));
    check('own: a row shows the race\'s own figure exactly while it has under 4 fresh runs, and is then judged neither zero nor loses', pools.every((p) => p.leaders.every((l) => (l.own === true) === (l.readingSeeds < 4) && !(l.own && ['zero', 'loses'].includes(l.status)))) && pools.some((p) => p.leaders.some((l) => l.own)));
}
// The first look (round 1, while it runs): every change still standing has a row from the start; a figure from one run has no range; and the figures are the race's own, so when the round's
// runs are in, the last first look shows what the round's record then shows.
{
    const looks = [], ends = [], fields = ['reading', 'low', 'high', 'buyerNet', 'netLow', 'netHigh', 'payback', 'screen', 'seeds'];
    await runSynthetic(scenario, { levers: 'equip,foods', 'max-steps': 1 }, { onRound: (r) => { const all = r.pools.flatMap((p) => p.leaders.map((l) => ({ ...l }))); if (r.provisional) looks.push({ r, all }); else if (r.round === 1) ends.push({ all, look: looks.filter((x) => x.r.stage === r.stage).pop() }); } });
    const start = looks[0], one = looks.flatMap((x) => x.all).filter((l) => l.status === 'first' && l.seeds === 1), more = looks.flatMap((x) => x.all).filter((l) => l.status === 'first' && l.seeds > 1);
    check('first look: before any run every change is listed as waiting, with no figure, in build order', start.r.firstLook.have === 0 && start.all.length > 0 && start.all.every((l) => l.status === 'waiting' && l.tooFew && l.reading === null && l.buyerNet === null) && start.r.pools.every((p) => p.sortedBy === null && p.sortPending), JSON.stringify(start.r.firstLook));
    check(`first look: a figure from one run has its value and no range, one from two has both (${one.length} and ${more.length} rows)`, one.length > 0 && one.every((l) => Number.isFinite(l.reading) && l.low === null && l.high === null) && more.length > 0 && more.every((l) => Number.isFinite(l.low) && Number.isFinite(l.high)));
    const pairs = ends.flatMap((e) => e.all.filter((l) => l.own).map((l) => [l, e.look?.all.find((x) => x.id === l.id)])).filter(([, x]) => x);
    const off = pairs.filter(([l, x]) => fields.some((f) => l[f] !== x[f]));
    check(`first look: when round 1 ends, its last figures are the record's own (${pairs.length} rows on their race figure)`, pairs.length > 0 && off.length === 0, JSON.stringify(off[0]?.map((l) => fields.map((f) => l[f]))));
}
// One row per setting (tools/whatif/alternatives.mjs): in Each change alone every setting (free or paid) has exactly one row that is not hidden, the one first in the search's own order, and the file keeps the hidden rows.
{
    const { settingKey } = await imp('tools/whatif/alternatives.mjs');
    const { rankAcceptedFirst } = await imp('tools/whatif/buyer.mjs');
    const rows = res.singles.filter((s) => !s.hiddenFood), byKey = new Map();
    for (const s of rows) byKey.set(settingKey(s.ops), [...(byKey.get(settingKey(s.ops)) ?? []), s]);
    const shown = (g) => g.filter((s) => !s.hiddenAlt), est = (s) => ({ score: s.cost > 0 ? s.buyerNet / s.cost : s.buyerNet > 0 ? Infinity : s.buyerNet, net: s.buyerNet, gain: s.gain, accepted: s.accepted });
    const oneEach = (rs) => { const m = new Map(); for (const s of rs) m.set(settingKey(s.ops), [...(m.get(settingKey(s.ops)) ?? []), s]); return [...m.values()].every((g) => shown(g).length === 1 && g.every((s) => s === shown(g)[0] || rankAcceptedFirst(est(shown(g)[0]), est(s)) <= 0)); };
    check('one row per setting: each setting (free or paid) has exactly one shown row, it is the first in rankAcceptedFirst order of its group, and a hidden row carries hiddenAlt: true', rows.length > 0 && oneEach(rows) && rows.every((s) => s.hiddenAlt === undefined || s.hiddenAlt === true), JSON.stringify([...byKey].map(([k, g]) => [k, g.length, g.filter((s) => s.hiddenAlt).length])));
    // With --reading-min 2 the screen's early drops have rows too: Bob's head has +5 and +6 (two paid rows of one setting). The one first in the search's own order shows, the other is hidden and kept in the file; the steps are the same as without.
    const low = await runSynthetic(scenario, { 'reading-min': 2 }), lowRows = low.result.singles.filter((s) => !s.hiddenFood), head = lowRows.filter((s) => s.player === 'Bob' && /Helmet|helmet/.test(s.desc));
    check('one row per setting (paid): two or more rows of Bob\'s head (+5, +6 and, as the margins of the race allow, +7): one shown (the first in the search\'s order), the others hiddenAlt and still in the file; one shown row per setting overall', head.length >= 2 && head.filter((s) => !s.hiddenAlt).length === 1 && oneEach(lowRows), head.map((s) => `${s.desc}${s.hiddenAlt ? ' [hidden]' : ''}`).join(' | '));
    check('one row per setting: the chosen changes (steps) are the same with the hidden rows as without (they are not in singles)', JSON.stringify(low.result.steps.map((s) => s.ops)) === JSON.stringify(res.steps.map((s) => s.ops)) && low.result.steps.length > 0);
}
// The round limit (--max-rounds): a stage that ends on it with candidates still in the running is in result.endedByCap (the window's "Chosen changes" line says why nothing was picked);
// a stage that settled by itself is not; a leader refused by the pick check inside the race is marked inRace in result.notConfirmed (the window words the two causes apart).
// No run limit here: it stops such a leader after 8 runs, before its check is over.
{
    const lastRec = {}, endMsg = {};
    const capped = await runSynthetic(scenario, { 'max-rounds': 8, 'near-runs': 0 }, { onRound: (rec) => { if (!rec.provisional) lastRec[rec.stage] = rec; }, onProgress: (p) => { if (p.stageEnded && !endMsg[p.stageEnded]) endMsg[p.stageEnded] = p; } }), cres = capped.result;
    const leftOf = (st) => endMsg[st] && endMsg[st].stageContending + endMsg[st].stagePaused;
    check('round limit: the changes left in the running are the stage\'s own counts at its end (countsOf: a leader its check left out in the last round is not left)', ['screen', 'foods'].every((st) => cres.endedByCap[st]?.left === leftOf(st) && cres.endedByCap[st].left === lastRec[st].candidates.contending + lastRec[st].candidates.paused), JSON.stringify(['screen', 'foods'].map((st) => [cres.endedByCap[st]?.left, leftOf(st), lastRec[st]?.candidates])));
    check('round limit: the stages that ended on it are in endedByCap with their rounds and the changes left in the running; a search that settled by itself has none', Object.keys(res.endedByCap || {}).length === 0 && cres.endedByCap.screen?.rounds === 8 && cres.endedByCap.screen.left > 0 && cres.endedByCap.foods?.rounds === 8 && cres.endedByCap.foods.left > 0 && cres.steps.length === 0 && !cres.endedByUser?.screen, JSON.stringify(cres.endedByCap));
    check('round limit: every change the pick check left out inside a race is marked inRace and carries its ending (loss, small, unsure) and its range (foods and drinks stage, a step\'s race); the window words those apart from a pick that was locked and then failed its own fresh runs (which this scenario does not produce: the panel test covers that wording)', cres.notConfirmed.length > 0 && cres.notConfirmed.every((x) => x.inRace === true && ['loss', 'small', 'unsure'].includes(x.ending) && x.range && Number.isFinite(x.range.high)) && cres.notConfirmed.some((x) => x.kind === 'drink'), cres.notConfirmed.map((x) => `${x.kind ?? x.step}:${x.ending}`).join());
    // (Under the four endings a step's leader whose range still reaches the smallest gain takes more reading seeds than 8 rounds give, so the capped run leaves out only the drinks
    // whose whole range is below 0; the uncapped search leaves a step's leader out in its race: 'search: the pick that ... fails on fresh ones' below.)
}
// The fields the window's chart reads (round records): the payback's own range on every leader row, `prev` (its place in the pool's table the round before), and progress.inFlight.
{
    const rows = raceRounds.flatMap((r) => r.pools.flatMap((p) => p.leaders));
    check('chart fields: every leader row has paybackLow and paybackHigh (a number or null)', rows.length > 0 && rows.every((l) => 'paybackLow' in l && 'paybackHigh' in l && [l.paybackLow, l.paybackHigh].every((v) => v === null || Number.isFinite(v))));
    const priced = rows.filter((l) => l.cost > 0 && Number.isFinite(l.netHigh) && l.netHigh > 0);
    check('chart fields: the short end of the payback is the cost over the high end of the buyer\'s gain, the long end the cost over its low end (open, null, when that is not above 0); a free row has none', priced.length > 0 && priced.every((l) => Math.abs(l.paybackLow - l.cost / l.netHigh) < 1e-6 && (l.netLow > 0 ? Math.abs(l.paybackHigh - l.cost / l.netLow) < 1e-6 && l.paybackLow <= l.paybackHigh : l.paybackHigh === null)) && rows.filter((l) => !(l.cost > 0)).every((l) => l.paybackLow === null && l.paybackHigh === null) && rows.some((l) => l.cost > 0 && l.netLow > 0), `${priced.length} priced rows`);
    check('chart fields: no payback range where there is no reading (a row with no buyer\'s gain yet)', rows.filter((l) => l.buyerNet === null).every((l) => l.paybackLow === null && l.paybackHigh === null));
    const races = []; // one list per race: a step whose set or pick failed its check races again under the same stage name, from round 1
    for (const r of raceRounds) { if (r.round === 1) races.push([]); races.at(-1).push(r); }
    let firstOk = true, laterOk = true, anyPrev = false, anyNew = false;
    for (const list of races) list.forEach((r, i) => { for (const p of r.pools) { const was = i > 0 ? list[i - 1].pools.find((q) => q.key === p.key) : null; for (const l of p.leaders) {
        const place = was ? was.leaders.findIndex((x) => x.id === l.id) + 1 : 0;
        if (i === 0) firstOk &&= l.prev === null; else { laterOk &&= l.prev === (place > 0 ? place : null); if (place > 0) anyPrev = true; else anyNew = true; }
    } } });
    check('chart fields: prev is the leader\'s place (1 = first) in the same pool the round before, null on a race\'s first round and when it was not among the leaders then', races.every((l) => l.every((r, i) => r.round === i + 1 && r.stage === l[0].stage)) && firstOk && laterOk && anyPrev, `${firstOk} ${laterOk} ${anyPrev} ${anyNew}`);
    const ids = new Set(rows.map((l) => l.id));
    check('chart fields: progress.inFlight is { runs, ids } on every progress record, runs went above 0 and back to 0, and its ids are candidates the rounds show', [...run.seen.flightShapes].join() === 'ok' && Math.max(...run.seen.flightRuns) >= 1 && run.seen.flightRuns.has(0) && run.seen.flightIds.size > 0 && [...run.seen.flightIds].some((id) => ids.has(id)), JSON.stringify({ runs: [...run.seen.flightRuns], ids: run.seen.flightIds.size }));}
check('search: finished by itself, not stopped; no real engine run was asked for (the trigger lever is off)', run.outcome.stopped === false && res.options.levers.join() === 'equip,foods,drinks');
check('search: a clear winner is the first step (Alice body +2)', hasOp(step(0), 'Alice', 'body', 2), JSON.stringify(step(0).desc ?? step(0).id));
check('search: every step pays back inside 365 days and was confirmed on fresh seeds', steps.length >= 2 && steps.every((s) => s.fresh && s.fresh.accepted && (s.payback === undefined || s.payback === null || s.payback <= PAY + 1) && Object.values(s.fresh.buyers || {}).every((b) => !(b.cost > 0) || (b.buyerNet > 0 && b.cost / b.buyerNet <= PAY + 1))), JSON.stringify(steps.map((s) => [s.payback, !!s.fresh, s.fresh?.accepted, s.acceptedAsIs ?? false, s.desc.slice(0, 40)])));
check('search: the losers (Alice legs) are never taken', !steps.some((s) => hasOp(s, 'Alice', 'legs', 1) || hasOp(s, 'Alice', 'legs', 2) || hasOp(s, 'Alice', 'legs', 3)));
check('search: the change past the payback limit (Alice head +3) is never taken', !steps.some((s) => hasOp(s, 'Alice', 'head', 3)));
{
    // 3K a day against a limit of about 1K: eight runs cannot tell the two apart, so the run limit stops it ('near'), and the limit itself never rules it out; with no run limit it is measured on and taken.
    const e0 = res.changes.find((c) => c.id === 'Alice:head=crimson_helmet+5');
    check('search: a small gain above the smallest gain worth showing (Alice head +1, 3K a day, limit about 1K) is not ruled out by that limit', !!e0 && e0.why?.out !== 'bar', JSON.stringify(e0));
    const long = await runSynthetic(scenario, { levers: 'equip', 'near-runs': 0 });
    check('search: with no run limit (--near-runs 0) the same change is taken', long.result.steps.some((s) => hasOp(s, 'Alice', 'head', 1)), JSON.stringify(long.result.steps.map((s) => s.desc)));
}
{
    const at1 = await runSynthetic(scenario, { levers: 'equip', 'min-gain-pct': 1 }), e = at1.result.changes.find((c) => c.id === 'Alice:head=crimson_helmet+5');
    check('search: with the field set to 1 % (8.5K) the same change is never taken, and the winner still is', !at1.result.steps.some((s) => hasOp(s, 'Alice', 'head', 1)) && at1.result.steps.some((s) => hasOp(s, 'Alice', 'body', 2)) && e?.state !== 'chosen', JSON.stringify([at1.result.steps.map((s) => s.desc), e?.state]));
}
// (Accept together: Bob's head now joins the screen's set with Alice's body, one level of it: the tied pair still gives one step from Bob's worn +4, not both; a later step from the new level is a new change.)
check('search: the tied pair gives one step on Bob head, not both at once', steps.filter((s) => /Bob head \S+ \+4 -> /.test(s.desc ?? '')).length === 1 && steps.every((s) => !(hasOp(s, 'Bob', 'head', 1) && hasOp(s, 'Bob', 'head', 2))), JSON.stringify(steps.map((s) => s.desc)));
const failed1 = res.notConfirmed.find((x) => hasOp(x, 'Bob', 'body', 2));
check('search: the pick that looks good on the search seeds and fails on fresh ones (Bob body +2) is refuted and listed with its fresh reading', !!failed1 && failed1.fresh && failed1.fresh.accepted === false && !steps.some((s) => hasOp(s, 'Bob', 'body', 2)));
check('search: the paying change of the player with a profit at zero or below (Cara body +2) can still be taken', steps.some((s) => hasOp(s, 'Cara', 'body', 2)));
const foods = res.best.foods, drinks = res.best.drinks;
check('search: foods and drinks decided first, per player: Alice and Bob have a winner, Cara (every filling loses for her) is unchanged', !foods.Alice.unchanged && !foods.Bob.unchanged && foods.Cara.unchanged && !drinks.Alice.unchanged && !drinks.Bob.unchanged && drinks.Cara.unchanged);
check('search: both stages ended by their own lock, nobody pressed a button', !res.endedByUser.foods && !res.endedByUser.drinks);
// Alice and Bob have a pick; Cara has none, and the best of her fillings about at the limit is checked in its place (and refused): three players.
check('search: the pick check names the player among those checked (player 1 of 3 to player 3 of 3) on the foods and drinks rows', [...run.seen.checkingWho].sort().join('|') === ['foods', 'drinks'].flatMap((k) => [1, 2, 3].map((i) => `${k} ${i} of 3`)).sort().join('|'), JSON.stringify([...run.seen.checkingWho]));
check('search: the projection ("about N more rounds to separate") had a number while two or three changes stood', [...run.seen.separate].some((x) => Number.isFinite(x) && x >= 1), JSON.stringify([...run.seen.separate]));
const { createCountingPool } = await imp('tools/whatif/node-shell.mjs');
let coldCounter = null;
{   // basePerUser and basePm: the mean and the 99 % margin of the setup as it is, per user, on the last measurement's base seeds.
    const r = run.result, h = r.rounds.confirmHours, k = r.rounds.confirmSeeds * r.baseMult, meanOf = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length, byKey = new Map();
    for (const x of [...run.records].sort((a, b) => a.seed - b.seed)) { const c = x.tag === 'base' && x.checkpoints.find((c) => c.simHours === h); if (c) byKey.set(x.key, [...(byKey.get(x.key) ?? []), c.party.profitAfterTaxPerDay / n]); }
    const xs = [...byKey.values()].map((all) => all.slice(0, k)).find((all) => Math.abs(meanOf(all) - r.basePerUser) < 1e-6 * Math.abs(r.basePerUser)) ?? [], m = meanOf(xs);
    const pm = tMult(0.99, k - 1) * Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (k - 1) / k);
    check('result: basePerUser and its margin basePm, from the base seeds', xs.length === k && r.basePm > 0 && Math.abs(r.basePm - pm) < 1e-6 * pm, `${r.basePerUser} ± ${r.basePm} against ${m} ± ${pm}, ${xs.length} of ${k} seeds, ${[...byKey.values()].map((all) => all.length)}`);
}
const run2 = await runSynthetic(scenario, {}, { poolWrap: (p) => (coldCounter = createCountingPool(p, () => {}, 50)) }); // the second full search: the determinism check and the replay counter's cold search in one
check('search: seeded and deterministic (a second run takes the same steps, picks and number of runs)', JSON.stringify(run2.result.steps.map((s) => s.id ?? s.desc)) === JSON.stringify(steps.map((s) => s.id ?? s.desc)) && run2.runs === run.runs && JSON.stringify(run2.result.best) === JSON.stringify(res.best));

// ---- Replay counter (node-shell.mjs createCountingPool): the runs that reach the pool are the store's misses ----
{

    const { walk, gauss } = await imp('tools/whatif/synthetic.mjs');
    check('replay counter: a run readings at different hours agree (one draw per run, shrunk by sqrt(50/h)), so a run recorded at one length answers a reading of another length', Math.abs(walk('t', 200) * 2 - walk('t', 50)) < 1e-9 && walk('t', 50) === gauss('t'));
    let counter = null;
    const cold = run2; counter = coldCounter;
    check('replay counter: on an empty store every run is a real simulation, and the counter equals the runs that reached the pool', counter.count() === cold.runs && cold.runs > 0 && Object.values(counter.byTag()).reduce((a, b) => a + b, 0) === cold.runs, `${counter.count()} vs ${cold.runs}`);
    const warm = await runSynthetic(scenario, { 'max-steps': 0 }, { records: cold.records, onRound: (rec, stop) => { if (rec.stage === 'foods' && rec.round === 3) stop.press('skip'); }, poolWrap: (p) => (counter = createCountingPool(p, () => {}, 50)) }); // a short search (the foods stage ended by Skip after round 3) on the primed store
    check('replay counter: a search on a store holding the first search runs counts exactly the runs that reached the pool (the core first look reads every cached seed, so it takes its own path and is not a 0-run replay)', counter.count() === warm.runs && warm.records.length >= cold.records.length, `${counter.count()} ${warm.runs}`);
    const lines = []; const c3 = createCountingPool({ run: async () => ({}), kill() {} }, (l) => lines.push(l), 2);
    for (let i = 0; i < 5; i++) await c3.run({ tag: 'x' });
    check('replay counter: logs "N real simulations so far" every 50 (here 2) with a timestamp, and the summary names the total', lines.length === 2 && /^\d{4}-\d\d-\d\dT.* 2 real simulations so far/.test(lines[0]) && /5 real simulations in this search \(x 5\)/.test(c3.summary()), JSON.stringify(lines));
}

// ---- The payback list: scenario-payback.json (make-scenario.mjs --slow): every paid change loses except Cara legs +3, which pays back in 400 days ----
{
    const payScenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario-payback.json')), LATE = 'Cara:legs=burble_plate_legs+7', LATE_NOTE = 'Cara:legs+3'; // the search's id and the scenario's own name of the same change
    // Runs a search and follows one pick: `log` has, in order, each round it leads with its stage and status, and each time a check refuses it as late (afterRace: its race had ended, so it was locked first).
    // A pick that leads a race again after it was refused in it (the same stage, so the same base) ends the search: the test fails instead of hanging on a loop.
    const follow = async (sc, id, extra = {}) => {
        const log = [], desc = new Map(); let refused = null;
        const r = await runSynthetic(sc, extra, {
            onRound: (rec, stop) => { for (const l of rec.pools.flatMap((p) => p.leaders)) { desc.set(l.id, l.desc); if (l.id === id && !rec.provisional) { if (log.some((x) => x.late && x.afterRace && x.stage === rec.stage)) stop.requested = true; log.push({ stage: rec.stage, status: l.status }); } } },
            onProgress: (p) => { const f = p.checkFailed, key = f && f.ending === 'slow' && f.desc === desc.get(id) ? `${f.stage}|${f.buyerNet}` : null; if (key && key !== refused) { log.push({ stage: f.stage, late: true, afterRace: p.stageEnded === f.stage }); } if (f) refused = key; },
        });
        return { ...r, log, late: log.filter((x) => x.late), afterRace: log.find((x) => x.late)?.afterRace };
    };
    const lists = (r) => JSON.stringify({ over: r.result.overPayback.map((x) => [x.id, x.paybackDays]), nc: r.result.notConfirmed.filter((x) => x.ending === 'slow').map((x) => [x.id, x.step]), steps: r.result.steps.map((s) => s.id), log: r.log.slice(-6) });
    const noSlowNc = (r) => !r.result.notConfirmed.some((x) => x.ending === 'slow');
    // No run limit: the small effects of this scenario need far more than 8 runs to be told from the limit (Cara has no profit, so hers is 0), and what is tested here is the payback list.
    const slow = await follow(payScenario, LATE, { 'near-runs': 0 });
    check('payback list: the scenario refuses Cara legs +3 after the race that locked it', slow.afterRace === true, lists(slow));
    check('payback list: the one paid change left standing that pays back in 400 days (Cara legs +3) is refused for the 365-day limit and listed once, in overPayback with its days and never in notConfirmed, and no step is taken', slow.result.steps.length === 0 && slow.result.overPayback.length === 1 && slow.result.overPayback[0].id === LATE && slow.result.overPayback[0].paybackDays > 365 && noSlowNc(slow), lists(slow));
    check('payback list: what came back in the race when it was refused is on its entry (back)', Array.isArray(slow.result.overPayback[0]?.back), lists(slow));
    check('payback list: refused after the race with no step after it, it is not raced again on the same base: one refusal, then no round it leads, and the search ends by itself', slow.late.length === 1 && slow.log.at(-1).late === true && slow.outcome.stopped === false, lists(slow));
    // The same scenario with a good change behind the late one: Cara legs +3 looks best on the search seeds (searchBonus), is refused as late at step 1, Bob head +1 is
    // taken, and the race of step 2 has Cara legs +3 again on the new base. Its true payback is near the limit, so the noise (`salt`) says how each check reads it.
    const near = (salt, loot) => { const sc = structuredClone(payScenario); sc.model.noiseSalt = salt; for (const e of sc.effects) { if (e.note === LATE_NOTE) Object.assign(e, { loot, noiseSd: 60000, searchBonus: 300000 }); if (e.note === 'Bob:head+1') e.loot = 40000; } return sc; };
    const ONLY = { levers: 'equip', 'max-steps': 2, 'near-runs': 0 };
    const again = await follow(near('t99', 22500), LATE, ONLY), firstStep = (r) => r.result.steps[0]?.id === 'Bob:head=rainbow_helmet+5';
    check('payback list: refused as late after the race at step 1, it is tried again after the step taken, and refused twice it is still listed once', again.afterRace === true && again.late[0].stage === 'screen' && firstStep(again) && again.late.length === 2 && again.late[1].stage === 'greedy step 1' && again.result.overPayback.filter((x) => x.id === LATE).length === 1 && noSlowNc(again), lists(again));
    const gone = await follow(near('t9', 16000), LATE, ONLY), goneNc = gone.result.notConfirmed.filter((x) => x.id === LATE);
    check('payback list: refused as late at step 1 and for another reason at step 2, it is in notConfirmed only, with what came back', gone.late.length === 1 && gone.late[0].stage === 'screen' && firstStep(gone) && goneNc.length === 1 && goneNc[0].step === 2 && goneNc[0].ending !== 'slow' && Array.isArray(goneNc[0].back) && !gone.result.overPayback.some((x) => x.id === LATE), lists(gone) + JSON.stringify(goneNc.map((x) => [x.step, x.ending])));
    for (const [salt, loot, after] of [['t76', 22500, true], ['t106', 23500, false]]) {
        const r = await follow(near(salt, loot), LATE, ONLY);
        check(`payback list: refused as late at step 1 (${after ? 'after the race' : 'in the race'}) and taken at step 2, it is a step and in no left-out list`, r.late.length === 1 && r.late[0].stage === 'screen' && r.afterRace === after && firstStep(r) && r.result.steps[1]?.id === LATE && !r.result.overPayback.some((x) => x.id === LATE) && !r.result.notConfirmed.some((x) => x.id === LATE), lists(r));
    }
    { const ch = slow.result.changes || [], ids = new Set(ch.map((e) => e.id)), outs = ch.filter((e) => e.state === 'out'), legs = ch.find((e) => e.id === LATE);
      check('result.changes: one saved entry per change the search built, each out one with its reason, round and stage, and the paid one with its figure and payback', ch.length > 0 && (slow.result.candidateList || []).every((c) => ids.has(c.id)) && ids.size === ch.length && outs.every((e) => ['bar', 'payback', 'beaten', 'tied'].includes(e.why?.out) && e.why.round >= 1 && e.why.stage) && !!legs?.buyer && Number.isFinite(legs.buyer.v) && legs.buyer.pm > 0 && legs.payback?.v > 0, JSON.stringify({ n: ch.length, outs: outs.length, legs })); }
}

// ---- The two buttons ----
{
    // The press comes on the published record of that round, not on round 1's first look (provisional): a press during a round ends the stage at once.
    const press = (stage, round, mode) => { let pressed = false; return (rec, stop) => { if (!rec.provisional && rec.stage === stage && rec.round === round) { stop.press(mode); pressed = true; } else if (pressed && rec.stage === 'screen') stop.requested = true; }; }; // after the button, the search is stopped when the Screen starts (the Screen of a no-step search has no lock to end it by)
    const skip = await runSynthetic(scenario, { 'max-steps': 0 }, { onRound: press('foods', 3, 'skip') });
    check('button: Skip on the foods stage ends it after that round with nothing taken (endedByUser 3, a Skip: "ended by you during round 4, its finished runs kept"; the report text is checked on the searches that finish, below)', skip.result.endedByUser.foods === 3 && skip.result.endedBySkip.foods === true && Object.values(skip.result.best.foods).every((e) => e.unchanged) && skip.rounds.filter((r) => r.stage === 'foods').length === 3);
    const accept = await runSynthetic(scenario, { 'max-steps': 0 }, { onRound: press('drinks', 8, 'accept') });
    check('button: Accept current winner on the drinks stage ends it after that round, taking the best leader of each pool that has a clear positive reading (not a Skip: "ended by you after round 8")', accept.result.endedByUser.drinks === 8 && !accept.result.endedBySkip.drinks && accept.rounds.filter((r) => r.stage === 'drinks').length === 8 && !accept.result.best.drinks.Alice.unchanged);
    // The accepted pick joins as it is: no pick check, no fresh reading, marked acceptedAsIs; a pick the search locked itself is still checked (it has `fresh`).
    const dEntries = Object.entries(accept.result.best.drinks).filter(([, e]) => !e.unchanged), asIsD = dEntries.filter(([, e]) => e.acceptedAsIs), checkedD = dEntries.filter(([, e]) => !e.acceptedAsIs);
    check('button: an accepted drinks pick is marked acceptedAsIs and has no fresh reading; one the search locked has a fresh reading and no mark', asIsD.length > 0 && asIsD.every(([, e]) => !('fresh' in e)) && checkedD.every(([, e]) => e.fresh && !('acceptedAsIs' in e)), JSON.stringify(dEntries.map(([p, e]) => [p, e.acceptedAsIs, !!e.fresh])));
    const checkingD = [...accept.seen.checkingWho].filter((s) => s.startsWith('drinks'));
    // Cara has no pick to accept: the best of her fillings about at the limit is checked, as on a stage nobody ended.
    const notAccepted = n - asIsD.length;
    check('button: no pick check runs for an accepted pick (the drinks check names only the players with none)', notAccepted > 0 ? checkingD.length === notAccepted && checkingD.every((s) => s.endsWith(`of ${notAccepted}`)) : checkingD.length === 0 && !accept.seen.checking.has('drinks'), [...accept.seen.checkingWho].join('|'));
    check('button: an accepted pick is never in the not-confirmed list', asIsD.every(([p]) => !accept.result.notConfirmed.some((x) => x.player === p && x.kind === 'drink')));
    // Accept is offered only for a leader whose figure is shown: after round 1 every leader has 2 reading seeds (under 4), so nothing is taken.
    const early = await runSynthetic(scenario, { 'max-steps': 0 }, { onRound: press('foods', 1, 'accept') });
    check('button: Accept pressed while no leader has a shown figure (2 reading seeds) ends the stage and takes nothing', early.result.endedByUser.foods === 1 && Object.values(early.result.best.foods).every((e) => e.unchanged && !e.acceptedAsIs));

    // Skip ends the stage at once: the lanes take no new run, a run that finished is stored, and the search goes on (it is not a stop request).
    const short = { 'max-steps': 0, 'max-rounds': 3 }, finished = (r) => !r.result.incomplete && r.result.stoppedBy === undefined && r.rounds.some((x) => x.stage === 'drinks') && r.records.length === r.runs;
    let st1 = null, done1 = false;
    const skip1 = await runSynthetic(scenario, short, { onRound: (rec, stop) => { st1 = stop; if (rec.provisional && rec.stage === 'foods' && rec.firstLook?.have > 0 && !done1) { done1 = true; stop.press('skip'); } } });
    check('button: Skip pressed before the first round finishes ends the foods stage at once with nothing taken (endedByUser 0, a Skip: "ended by you during round 1, its finished runs kept"), no foods round record', done1 && skip1.result.endedByUser.foods === 0 && !skip1.rounds.some((r) => r.stage === 'foods') && Object.values(skip1.result.best.foods).every((e) => e.unchanged), JSON.stringify(skip1.result.endedByUser));
    check('button: after that Skip the search goes on (the drinks stage runs, result.incomplete and stoppedBy unset) and every run that finished is in the store', finished(skip1), `${skip1.result.incomplete} ${skip1.result.stoppedBy} ${skip1.records.length} ${skip1.runs}`);
    check('button: that Skip is not a stop request (nothing was killed: the pool was never asked to kill)', skip1.stop.requested === false && skip1.result.endedBySkip.foods === true && /ended by you during round 1, its finished runs kept/.test(skip1.markdown) && !/before its first round/.test(skip1.markdown));
    let st2 = null, foodsRounds = 0, nRuns = 0;
    const skip2 = await runSynthetic(scenario, short, { onRound: (rec, stop) => { st2 = stop; if (!rec.provisional && rec.stage === 'foods') foodsRounds++; }, poolWrap: (p) => ({ run: async (t) => { const r = await p.run(t); if (st2 && foodsRounds === 1 && ++nRuns === 3) st2.press('skip'); return r; }, drop: p.drop, kill: p.kill }) });
    check('button: Skip pressed in round 2 ends the foods stage at once: round 1 stays, round 2 never publishes, ended after round 1', nRuns >= 3 && skip2.result.endedByUser.foods === 1 && /ended by you during round 2, its finished runs kept/.test(skip2.markdown) && skip2.rounds.filter((r) => r.stage === 'foods').length === 1, `${nRuns} ${JSON.stringify(skip2.result.endedByUser)} ${skip2.rounds.filter((r) => r.stage === 'foods').length}`);
    check('button: after the round 2 Skip the search goes on, incomplete is unset and every run that finished is in the store', finished(skip2), `${skip2.result.incomplete} ${skip2.result.stoppedBy} ${skip2.records.length} ${skip2.runs}`);

    // Both buttons end the stage without waiting for its runs in flight: once round `after` of `stage` is published, every later run hangs (it would
    // never finish by itself) and the button is pressed while they are in flight. The stage must end through the pool's drop() (the hung runs resolve
    // null), the search must go on, and no hung run may reach the store.
    const hangAfter = (stage, after, mode) => {
        let st = null, armed = false, pressed = false, hung = 0, dropped = 0;
        const out = { get hung() { return hung; }, get dropped() { return dropped; } };
        const hangs = [];
        out.opts = {
            onRound: (rec, stop) => { st = stop; if (!rec.provisional && rec.stage === stage && rec.round === after) armed = true; },
            poolWrap: (p) => ({
                run: (t) => {
                    if (!armed) return p.run(t);
                    hung++;
                    const r = new Promise((res) => hangs.push(res));
                    if (!pressed) { pressed = true; setTimeout(() => st.press(mode), 0); }
                    return r;
                },
                drop: () => { dropped++; armed = false; for (const res of hangs.splice(0)) res(null); p.drop(); },
                kill: p.kill,
            }),
        };
        return out;
    };
    const hs = hangAfter('foods', 1, 'skip');
    const skip3 = await runSynthetic(scenario, short, hs.opts);
    check('button: Skip ends the stage without waiting for the runs in flight (they are dropped, not finished): ended after round 1, a Skip, the search goes on', hs.hung > 0 && hs.dropped === 1 && skip3.result.endedByUser.foods === 1 && skip3.result.endedBySkip.foods === true && skip3.rounds.filter((r) => r.stage === 'foods').length === 1 && skip3.rounds.some((x) => x.stage === 'drinks') && !skip3.result.incomplete, `${hs.hung} ${hs.dropped} ${JSON.stringify(skip3.result.endedByUser)}`);
    // `runs` counts the runs that reached the synthetic pool; a hung run never did (the wrap holds it), so the store holds exactly `runs` records.
    check('button: a run that Skip dropped is not stored (the store holds every run but the dropped ones)', hs.hung > 0 && skip3.records.length === skip3.runs, `${skip3.records.length} ${skip3.runs} ${hs.hung}`);
    const ha = hangAfter('drinks', 8, 'accept'); // no rounds ahead: theirs would finish rounds 9 and later before a run hangs (a press with rounds ahead: whatif-nonstop.mjs)
    const accept2 = await runSynthetic(scenario, { 'max-steps': 0, ahead: 0 }, ha.opts);
    check('button: Accept ends the stage without waiting for the runs in flight: ended after round 8, not a Skip, and it takes what round 8 offered (the same picks as an Accept at the end of round 8), marked accepted as is', ha.hung > 0 && ha.dropped === 1 && accept2.result.endedByUser.drinks === 8 && !accept2.result.endedBySkip.drinks && accept2.rounds.filter((r) => r.stage === 'drinks').length === 8 && JSON.stringify(accept2.result.best.drinks) === JSON.stringify(accept.result.best.drinks) && Object.values(accept2.result.best.drinks).some((e) => e.acceptedAsIs), `${ha.hung} ${ha.dropped} ${JSON.stringify(accept2.result.endedByUser)}`);
    check('button: a run that Accept dropped is not stored', ha.hung > 0 && accept2.records.length === accept2.runs, `${accept2.records.length} ${accept2.runs} ${ha.hung}`);
}

// ---- A search whose every pick is left out by its check: each row that ran names what its check left out (checkFailed), never "Not run" ----
{
    const noEffect = structuredClone(scenario); noEffect.effects = []; noEffect.request = { ...noEffect.request, levers: ['equip'] };
    let last = null;
    const ne = await runSynthetic(noEffect, { 'near-runs': 0 }, { // with the run limit no change here gets as far as its check
        onProgress: (p) => { last = p; } });
    const ran = (last?.parts || []).filter((x) => x.state === 'done'), named = ran.flatMap((x) => x.failed || []), descs = new Set(ne.result.notConfirmed.map((c) => c.desc));
    check('no-effect search: it ends done with every change left out (notConfirmed non-empty, no step)', last?.stage === 'done' && ne.result.notConfirmed.length > 0 && ne.result.steps.length === 0, `${last?.stage} ${ne.result.notConfirmed.length} ${ne.result.steps.length}`);
    check('no-effect search: no picks part; the rows that ran are done and name what their check left out, each one a change of notConfirmed', !(last?.parts || []).some((x) => x.kind === 'picks') && ran.length > 0 && named.length > 0 && named.every((x) => descs.has(x.desc)), JSON.stringify(ran.map((x) => [x.kind, x.index, (x.failed || []).length])));
}

// Stop then Resume (the same call on the same store) reaches the same set: a set's runs are ordinary store runs and togetherOf reads only estimates and
// cached readings, so the replay takes the same decision.
{
    const halt = (rec, stop) => { if (rec.stage === 'greedy step 1') stop.requested = true; };
    const r1 = await runSynthetic(scenario, {}, { onRound: halt });
    const r2 = await runSynthetic(scenario, {}, { records: r1.records, onRound: halt });
    const k = (r) => (r.result?.steps?.[0]?.members || []).map((m) => m.id).sort().join(' + ');
    check('together: Stop then Resume on the same store reaches the same set', k(r1) !== '' && k(r1) === k(r2) && r2.result.steps[0].kind === 'set', `${k(r1)} | ${k(r2)}`);
}

// Two equally good changes worth no more together than one alone: their set fails its check and is barred. The race between them used to go on for ever (two players: never tied;
// one player: only once the noise had shrunk under the tie width). Each search is cut at 40 rounds a race, and no race may get there.
for (const [who, first] of [['two players', 0], ['two players', 1], ['one player', 0], ['one player', 1]]) {
    const sc = structuredClone(scenario), [p, q] = [sc.players[0].name, sc.players[who === 'one player' ? 0 : 1].name], places = [{ player: p, slot: 'head' }, { player: q, slot: 'legs' }];
    const [x, y] = first ? [places[1], places[0]] : places, match = (o) => ({ op: 'enhance', ...o, delta: 1 }), itemAt = (o) => sc.players.find((s) => s.name === o.player).player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + o.slot).itemHrid;
    const loot = 60000 * sc.players.length;
    sc.effects = [{ match: match(x), when: match(y), loot: 0 }, { match: match(x), loot }, { match: match(y), loot }];
    sc.market.marketData[itemAt(x)] = structuredClone(sc.market.marketData[itemAt(y)]); // the same price, so the same gain per coin
    sc.model = { ...sc.model, noiseSalt: 'equal', lootSd50: 100000, suppliesSd50: 0, sharedNoise: 1 }; // the same figures run by run
    sc.request = { ...sc.request, levers: ['equip'], 'max-up': 1, 'max-payback': 0 };
    const r = await runSynthetic(sc, { 'max-steps': 3, 'max-rounds': 40 }), steps = r.result.steps, capped = Object.keys(r.result.endedByCap ?? {});
    check(`endless race: two equal changes of ${who} whose set fails end the race, one of them taken (order ${first})`, capped.length === 0 && steps.length === 1 && [x, y].some((o) => steps[0].id.startsWith(`${o.player}:${o.slot}=`)), JSON.stringify({ capped, steps: steps.map((s) => s.id) }));
    if (who === 'two players') check(`endless race: the step says it was almost equal, not tied, in the result and the report (order ${first})`, steps[0]?.closeTo?.length === 1 && /almost equal to/.test(r.markdown), JSON.stringify(steps[0]?.closeTo));
}

// More near-equal changes than the 10 leaders a pool reads: 15 of three players. Those past the leaders were never read, so the race could not end. Worth their gain on top of each other they are
// taken as one set (or as the group that fits the budgets); worth no more together than one alone, the first goes in and the step names the 14 others.
for (const [how, budget] of [['together', 0], ['one alone', 0], ['together', 700000]]) {
    const sc = structuredClone(scenario), slots = ['head', 'body', 'legs', 'hands', 'feet'], loot = 60000 * sc.players.length;
    const price = structuredClone(sc.market.marketData[sc.players[0].player.equipment.find((e) => e.itemLocationHrid === '/item_locations/legs').itemHrid]);
    for (const p of sc.players) {
        for (const [slot, item] of [['hands', 'crimson_gauntlets'], ['feet', 'crimson_boots']]) p.player.equipment.push({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + item, enhancementLevel: 4 });
        for (const e of p.player.equipment) if (slots.some((s) => e.itemLocationHrid === '/item_locations/' + s)) sc.market.marketData[e.itemHrid] = structuredClone(price); // one price: one gain per coin
        if (budget) sc.budgets[p.name] = budget; // two of a player's five fit
    }
    const all = sc.players.flatMap((p) => slots.map((slot) => ({ op: 'enhance', player: p.name, slot, delta: 1 })));
    sc.effects = all.flatMap((match, i) => [...(how === 'one alone' ? all.slice(0, i).map((when) => ({ match, when, loot: 0 })) : []), { match, loot }]);
    sc.model = { ...sc.model, noiseSalt: 'equal', lootSd50: 100000, suppliesSd50: 0, sharedNoise: 1 };
    sc.request = { ...sc.request, levers: ['equip'], slots: slots.join(), 'max-up': 1, 'max-payback': 0 };
    const r = await runSynthetic(sc, { 'max-steps': 3, 'max-rounds': 40 }), steps = r.result.steps, one = steps[0], spent = (p) => steps.flatMap((s) => s.members ?? [s]).filter((m) => m.player === p).reduce((a, m) => a + m.cost, 0);
    const want = budget ? one?.members?.length >= 4 && sc.players.every((p) => spent(p.name) <= budget) : how === 'together' ? one?.members?.length === 15 : one?.closeTo?.length === 14 && !one.members;
    check(`endless race: 15 near-equal changes, more than the leaders read, end the race (${how}${budget ? ', a budget for two each' : ''})`, !Object.keys(r.result.endedByCap ?? {}).length && want, JSON.stringify({ capped: r.result.endedByCap, steps: steps.map((s) => [s.id, s.members?.length, s.closeTo?.length]) }).slice(0, 500));
}

// The same between two players' trigger changes, which are never in a set: two free changes, equal run by run.
for (const first of [0, 1]) {
    const sc = structuredClone(scenario), two = (first ? [1, 0] : [0, 1]).map((i) => sc.players[i].name), loot = 60000 * sc.players.length, seen = [];
    sc.effects = two.map((player) => ({ match: { op: 'trigger', player, hrid: '/abilities/poke' }, loot }));
    sc.model = { ...sc.model, noiseSalt: 'equal', lootSd50: 100000, suppliesSd50: 0, sharedNoise: 1 };
    sc.plainProbe = true;
    sc.request = { ...sc.request, levers: ['triggers'], 'max-payback': 0 };
    const r = await runSynthetic(sc, { 'max-steps': 1, 'max-rounds': 40 }, { onRound: (rec) => { if (rec.stage === 'screen' && !rec.provisional) seen.push(new Set(rec.pools.flatMap((p) => p.leaders.filter((l) => l.status === 'confirmed').map((l) => l.player))).size); } });
    check(`endless race: equal trigger changes of two players end the race, one of them taken (order ${first})`, !r.result.endedByCap?.screen && seen.includes(2) && r.result.steps.length === 1 && r.result.steps[0].kind === 'trigger' && r.result.steps[0].closeTo?.length > 0, JSON.stringify({ capped: r.result.endedByCap, seen, steps: r.result.steps.map((s) => [s.id, s.closeTo]) }).slice(0, 400));
}

// Stop and Resume on the same folder (records and progress.json): elapsed goes on from the time spent before the stop (core.mjs elapsedBefore), and the round that
// was cut says how many of its runs the record kept (progress.runsKept, drawn on its row). A clock that moves 1 s per run stands in for the time a run takes.
{
    const realNow = Date.now, start = realNow(); let fake = 0;
    Date.now = () => start + fake;
    const ticking = (p) => ({ ...p, run: async (t) => { fake += 1000; return p.run(t); } });
    let seenRound = 0;
    const halt = (rec, stop) => { if (rec.stage === 'screen' && ++seenRound === 1) stop.requested = true; };
    try {
        const r1 = await runSynthetic(scenario, { 'max-steps': 0 }, { onRound: halt, poolWrap: ticking });
        const before = r1.lastProgress?.elapsedSeconds ?? 0, kept = [], replayed = [];
        const r2 = await runSynthetic(scenario, { 'max-steps': 0 }, { records: r1.records, aux: r1.aux, poolWrap: ticking, onProgress: (p) => { if (p.runsKept) kept.push(p.runsKept); if (p.runsKept && p.round !== undefined && p.runsKept.stage === p.stage) replayed.push({ runs: p.stageRuns, hours: p.stageSimHours, stage: p.stage, round: p.round }); } });
        const first2 = r2.aux.get('progress.json');
        check('resume: the first run stopped with elapsed time on its progress', r1.outcome !== 'done' && before > 0, `${r1.outcome} ${before}`);
        check('resume: elapsed goes on from the stop (the resumed search ends above what the stopped one had, by its own time)', r2.lastProgress.elapsedSeconds > before && first2.elapsedSeconds === r2.lastProgress.elapsedSeconds, `${before} -> ${r2.lastProgress.elapsedSeconds}`);
        check('resume: a round of the resumed search says how many of its runs the record kept (some, not more than it asks for), with its stage and round', kept.length > 0 && kept.every((k) => k.kept > 0 && k.kept <= k.total && typeof k.stage === 'string'), JSON.stringify(kept.slice(0, 3)));
        check('resume: a replayed round counts the runs it took from the record in its stage Runs and Sim. hours (never a blank row)', replayed.length > 0 && replayed.every((x) => x.runs > 0 && x.hours > 0), JSON.stringify(replayed.slice(0, 3)));
        const fresh = []; await runSynthetic(scenario, { 'max-steps': 0 }, { onProgress: (p) => { if (p.runsKept) fresh.push(p); } });
        check('resume: a fresh search keeps none (no runsKept)', fresh.length === 0, String(fresh.length));
    } finally { Date.now = realNow; }
}
process.exit(failed ? 1 : 0);
