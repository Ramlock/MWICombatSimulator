// Test: the pick check of the greedy chain (tools/whatif/sure.mjs, wired in tools/whatif/optimize.mjs): the verdict, the extra
// seeds up to 64, a failed pick replaced by the next best, and how the optimizer wires it (seeds, tags, result fields). Generic
// fixtures only: a scripted `measure` stands in for the fresh runs, so the five cases are exact.
// Usage: node tools/test/run-tests.mjs whatif-sure.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { verdict, rangeOf, checkPick, checkSet, firstConfirmed, confirmFillings, SURE_BLOCK, SURE_MAX, MIN_GAIN_PCT, LEFT_OUT_ENDINGS } = await import(pathToFileURL(path.join(root, 'tools/whatif/sure.mjs')).href);
const { refineTrigger } = await import(pathToFileURL(path.join(root, 'tools/whatif/refine.mjs')).href);
const { joinTriggerDesc } = await import(pathToFileURL(path.join(root, 'tools/whatif/triggers.mjs')).href);
const { acceptBoth } = await import(pathToFileURL(path.join(root, 'tools/whatif/buyer.mjs')).href);
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const z = 2, goal = 'profit';
// A reading with the buyer's net at `n` errors (error 100) and the party gain at `g` errors, accepted by the search's own rule.
const reading = (n, g = 0, k = 16) => ({ seeds: k, gain: g * 100, se: 100, buyerNet: n * 100, buyerNetSe: 100, accepted: acceptBoth(g * 100, 100, n * 100, 100, z) });

check('block and ceiling are 16 and 64', SURE_BLOCK === 16 && SURE_MAX === 64);
check('verdict: the buyer at 2 errors passes', verdict(reading(2.5), 16, { z, goal }) === 'pass' && verdict(reading(2), 16, { z, goal }) === 'pass');
check('verdict: the party alone at 2 errors passes when the buyer is not a clear loss (the search\'s own rule)', verdict(reading(0, 2.2), 16, { z, goal }) === 'pass' && verdict(reading(-1.5, 2.2), 16, { z, goal }) === 'more');
// The four endings (floor 0 unless given): a loss = the whole range below 0; too small to matter = the whole range under the floor; too small to tell = none at 64.
const fl = (r, floor) => ({ ...r, floor });
check('verdict: a loss is the whole range below 0, at its edge', verdict(reading(-2.01), 16, { z, goal }) === 'loss' && verdict(reading(-2), 16, { z, goal }) === 'more' && verdict(reading(-3), 64, { z, goal }) === 'loss');
check('verdict: too small to matter is the whole range under the floor, at its edge', verdict(fl(reading(0.9), 300), 16, { z, goal }) === 'small' && verdict(fl(reading(1), 300), 16, { z, goal }) === 'more' && verdict(fl(reading(-1), 150), 16, { z, goal }) === 'small');
check('verdict: below 0 by the whole range is a loss even under the floor', verdict(fl(reading(-2.5), 300), 16, { z, goal }) === 'loss');
check('verdict: a range that still reaches the floor takes more seeds below 64 and is too small to tell at 64', verdict(fl(reading(1.5), 300), 48, { z, goal }) === 'more' && verdict(fl(reading(1.5), 300), 64, { z, goal }) === 'unsure' && verdict(reading(0), 64, { z, goal }) === 'unsure');
check('verdict: a good change at 1.5 and at 2 errors under the floor is no longer dropped at 16 seeds (it takes more)', verdict({ ...reading(1.5), accepted: false }, 16, { z, goal }) === 'more' && verdict({ ...reading(1.99), accepted: false }, 16, { z, goal }) === 'more' && verdict(fl({ ...reading(1.5), accepted: false }, 100), 16, { z, goal }) === 'more');
check('verdict: no error and no gain is too small to tell at 64, too small to matter under a floor (nothing to confirm)', verdict({ accepted: false, gain: 0, se: 0, buyerNet: 0, buyerNetSe: 0 }, 64, { z, goal }) === 'unsure' && verdict({ accepted: false, gain: 0, se: 0, buyerNet: 0, buyerNetSe: 0, floor: 1 }, 16, { z, goal }) === 'small');
check('verdict: no floor and a floor of 0 or below read alike', verdict(fl(reading(-1), -50), 16, { z, goal }) === 'more' && verdict(fl(reading(-1), 0), 16, { z, goal }) === 'more');
check('verdict: another goal decides on the party gain', verdict({ accepted: false, gain: 150, se: 100, buyerNet: 9999, buyerNetSe: 1 }, 16, { z, goal: 'exp' }) === 'more' && verdict({ accepted: true, gain: 250, se: 100 }, 16, { z, goal: 'exp' }) === 'pass' && verdict({ accepted: false, gain: 150, se: 100, floor: 400, buyerNet: -1e9, buyerNetSe: 1 }, 16, { z, goal: 'exp' }) === 'small');
check('verdict: z moves the range (z 4)', verdict({ ...reading(-3), accepted: false }, 16, { z: 4, goal }) === 'more' && verdict({ ...reading(-4.1), accepted: false }, 16, { z: 4, goal }) === 'loss' && verdict(fl({ ...reading(1), accepted: false }, 550), 16, { z: 4, goal }) === 'small' && verdict(fl({ ...reading(1), accepted: false }, 450), 16, { z: 4, goal }) === 'more');
check('rangeOf: the buyer\'s range and floor per day on the profit goal, per user on another', (() => { const a = rangeOf(fl(reading(1), 300), { z, goal, n: 3 }), b = rangeOf({ gain: 300, se: 30, floor: 90 }, { z, goal: 'exp', n: 3 }); return a.low === -100 && a.high === 300 && a.floor === 300 && b.low === 80 && b.high === 120 && b.floor === 30; })());
check('the default smallest gain is a share in %, and the left-out endings are three', MIN_GAIN_PCT === 0.1 && LEFT_OUT_ENDINGS.join() === 'loss,small,unsure');

// Scripted measures: the reading by seeds per arm. calls records the seeds asked.
const script = (byK) => { const calls = []; return { calls, measure: async (k) => { calls.push(k); return byK[k] ?? byK.default; } }; };
{
    const s = script({ 16: reading(3) });
    const r = await checkPick(s.measure, { z, goal });
    check('case 1, passes: 16 seeds, joins, one measurement', r.passed && r.fresh.seeds === 16 && s.calls.join() === '16', JSON.stringify(s.calls));
}
{
    const s = script({ 16: fl(reading(0.4), 300) });
    const r = await checkPick(s.measure, { z, goal });
    check('case 2, too small to matter at once: the whole range under the floor, 16 seeds only', !r.passed && r.ending === 'small' && s.calls.join() === '16');
}
{
    const s = script({ 16: reading(-2.5) });
    const r = await checkPick(s.measure, { z, goal });
    check('case 2b, a loss at once: the whole range below 0, 16 seeds only', !r.passed && r.ending === 'loss' && s.calls.join() === '16');
}
{
    const s = script({ 16: reading(1.4, 0, 16), 32: reading(1.7, 0, 32), 48: reading(2.3, 0, 48) });
    const r = await checkPick(s.measure, { z, goal });
    check('case 3, more seeds then passes: 16, 32 and 48 seeds per arm', r.passed && r.ending === 'pass' && r.fresh.seeds === 48 && s.calls.join() === '16,32,48', JSON.stringify(s.calls));
}
{
    const s = script({ default: reading(1.5) });
    const r = await checkPick(s.measure, { z, goal });
    check('case 4, still reaching the floor at 64 seeds is too small to tell: 16, 32, 48, 64', !r.passed && r.ending === 'unsure' && s.calls.join() === '16,32,48,64', JSON.stringify(s.calls));
}
{
    const s = script({ 16: reading(2), 32: reading(1.5), default: reading(1.5) });
    const r = await checkPick(s.measure, { z, goal });
    check('a good change at 2 errors (accepted) passes at 16; at 1.5 errors it is no longer dropped at 16', r.passed && s.calls.join() === '16');
    const s2 = script({ 16: { ...reading(1.5), floor: 100 }, 32: reading(2.2, 0, 32) });
    const r2 = await checkPick(s2.measure, { z, goal });
    check('a good change at 1.5 errors takes 32 seeds and passes there', r2.passed && s2.calls.join() === '16,32', JSON.stringify(s2.calls));
}
{
    const s = script({ 16: fl(reading(1.5), 300), 32: fl(reading(0.5), 300) });
    const r = await checkPick(s.measure, { z, goal });
    check('a pick whose range falls under the floor at 32 seeds is too small to matter there', !r.passed && r.ending === 'small' && s.calls.join() === '16,32');
}
check('a stop ends the check: null', await checkPick(async () => null, { z, goal }) === null);

// Case 5: the best pick fails, the next best is tried, the failed one is listed.
{
    const by = { A: [reading(0.2)], B: [reading(1.5), reading(2.4)], C: [reading(3)] };
    const asked = [];
    const one = async (c) => { asked.push(c.id); const seq = by[c.id]; let i = 0; return checkPick(async () => seq[Math.min(i++, seq.length - 1)], { z, goal }); };
    const r = await firstConfirmed([{ id: 'A' }, { id: 'B' }, { id: 'C' }], one);
    check('case 5, replaced: A fails, B (after more seeds) joins, C is not tried', r.best.id === 'B' && r.failed.map((f) => f.cand.id).join() === 'A' && asked.join() === 'A,B', asked.join());
    check('case 5: the failed pick keeps its fresh reading', r.failed[0].fresh.buyerNet === 20 && r.fresh.buyerNet === 240);
    const none = await firstConfirmed([{ id: 'A' }, { id: 'A2' }], async () => ({ passed: false, fresh: reading(0) }));
    check('every pick fails: none joins, all listed, the chain ends', none.best === null && none.failed.length === 2);
    check('a stop in a check ends the choice: null', await firstConfirmed([{ id: 'A' }], async () => null) === null);
    check('nothing accepted: an empty choice', (await firstConfirmed([], async () => { throw new Error('no'); })).best === null);
}


// firstConfirmed: onFail is called at once for each failed pick; a check may hand back the refined candidate that is shown and joins.
{
    const seen = [];
    const r = await firstConfirmed([{ id: 'A' }, { id: 'B' }], async (c) => ({ passed: c.id === 'B', fresh: { id: c.id }, cand: { id: c.id + '*' } }), (f) => seen.push(f.cand.id + '/' + f.orig.id));
    check('firstConfirmed: onFail gets the failed pick (the refined candidate and the original) as it fails; the refined one joins', seen.join() === 'A*/A' && r.best.id === 'B*' && r.orig.id === 'B' && r.failed.length === 1);
}

// Foods and drinks: each player's chosen filling is confirmed in party order, each alone against the original baseline (never the earlier players').
{
    const mk = (id, player, ok = true) => ({ id, player, ops: [{ op: 'food', player, id }], est: { accepted: ok } });
    // Pool in rank order. P1: f1 passes. P2: f2a fails, f2b (next best) passes. P3: both fail: unchanged. P4: nothing accepted.
    const pool = [mk('f1', 'P1'), mk('f2a', 'P2'), mk('f3a', 'P3'), mk('f2b', 'P2'), mk('f3b', 'P3'), mk('f4', 'P4', false), mk('f2c', 'P2')];
    const passes = new Set(['f1', 'f2b']), asked = [], failed = [];
    const r = await confirmFillings(['P1', 'P2', 'P3', 'P4'], pool, [{ op: 'base' }], async (ops, c) => { asked.push(c.id + ':' + ops.map((o) => o.id ?? o.op).join('+')); return { passed: passes.has(c.id), fresh: { who: c.id } }; }, (f) => failed.push(f.cand.id));
    check('fillings: a filling that passes joins the result; the next player is still checked alone against the original baseline', r.chosen.P1.id === 'f1' && asked[0] === 'f1:base' && asked[1] === 'f2a:base');
    check('fillings: one that fails is replaced by the player\'s next best (f2b after f2a); the rest of his list is not tried', r.chosen.P2.id === 'f2b' && !asked.some((a) => a.startsWith('f2c')) && asked.includes('f2b:base') && asked.every((a) => a.endsWith(':base')));
    check('fillings: a player none of whose fillings pass is unchanged (no entry); one with nothing accepted is never checked', !('P3' in r.chosen) && !('P4' in r.chosen) && !asked.some((a) => a.startsWith('f4')) && asked.filter((a) => a.startsWith('f3')).length === 2);
    check('fillings: the failed ones are reported as they fail, in order; the returned baseOps is the original extended with the confirmed ones in party order', failed.join() === 'f2a,f3a,f3b' && JSON.stringify(r.baseOps.map((o) => o.id ?? o.op)) === JSON.stringify(['base', 'f1', 'f2b']) && r.fresh.P2.who === 'f2b');
    check('fillings: a stop ends the stage: null', await confirmFillings(['P1'], [mk('x', 'P1')], [], async () => null) === null);
}

// A trigger moved twice: refined before it joins, one row (200 -> 3000), confirmed as one change.
{
    // Candidates are { id, desc, ops, est:{accepted} }. The pick is 200 -> 4600. Round 1 offers 4600 -> 3000 (accepted) and 4600 -> 5200 (not);
    // round 2 (from 3000) offers 3000 -> 3400 (not accepted): the refinement ends.
    const cand = (id, desc, accepted, score = 1) => ({ id, kind: 'trigger', player: 'P', desc, ops: [{ op: 'trigger', id }], est: { accepted, score } });
    const first = cand('t0', 'P rain trigger: all_enemies current_hp >= 200 -> 4600', true);
    const rounds = [[cand('t1', 'P rain trigger: all_enemies current_hp >= 4600 -> 3000', true), cand('t1b', 'P rain trigger: all_enemies current_hp >= 4600 -> 5200', false)], [cand('t2', 'P rain trigger: all_enemies current_hp >= 3000 -> 3400', false)]];
    const log = []; let round = 0;
    const out = await refineTrigger(first, {
        locals: (cur) => { log.push('locals ' + cur.id); return rounds[round++] || []; },
        judge: async (cur, list) => { log.push('judge ' + cur.id + ' x' + list.length); return list; },
        rank: (a, b) => b.est.score - a.est.score,
        join: (cur, next) => ({ ...next, desc: joinTriggerDesc(cur.desc, next.desc), est: undefined }),
    });
    check('trigger refined: one candidate, the owner\'s trigger from its value in the chain to its final value', out.desc === 'P rain trigger: all_enemies current_hp >= 200 -> 3000' && out.id === 't1' && out.ops[0].id === 't1', out.desc);
    check('trigger refined: rounds run until none is accepted (the pick, then 4600, then 3000)', log.join(' | ') === 'locals t0 | judge t0 x2 | locals t1 | judge t1 x1', log.join(' | '));
    const same = await refineTrigger(first, { locals: () => [], judge: async () => { throw new Error('no runs'); }, rank: () => 0, join: () => { throw new Error('no join'); } });
    check('trigger refined: nothing to try, or none accepted: the pick as it was', same === first && await refineTrigger(first, { locals: () => [cand('x', 'x', false)], judge: async (c, l) => l, rank: () => 0, join: () => { throw new Error('no join'); } }) === first);
    check('trigger refined: a stop in the runs ends it: null', await refineTrigger(first, { locals: () => [cand('x', 'x', true)], judge: async () => null, rank: () => 0, join: () => null }) === null);
}

// How the optimizer wires it.
const opt = fs.readFileSync(path.join(root, 'tools/whatif/core.mjs'), 'utf8');
check('optimizer: fresh seeds start above the final confirmation\'s block (10001..20000)', /const sureOffset = confirmOffset \+ 10000;/.test(opt) && /sureSeeds = \(k\) => Array\.from\(\{ length: k \}, \(_, i\) => sureOffset \+ i \+ 1\)/.test(opt) && /hi = fresh \? sureOffset : confirmOffset/.test(opt));
check('optimizer: both arms on the same fresh seeds, tagged sure', /\{ ops: baseOps, seed, h, tag: 'sure' \}, \{ ops: \[\.\.\.baseOps, \.\.\.c\.ops\], seed, h, tag: 'sure' \}/.test(opt));
check('optimizer: the greedy step takes the first confirmed pick; failures go to notConfirmed with their step as they fail, and leave the race', /firstConfirmed\(ok, checkPickAt, /.test(opt) && /confirmPick\(baseOps, cand, fin, label, null, at\)/.test(opt) && /result\.notConfirmed\.push\(\{ \.\.\.row\(c\), step: step \+ 1, fresh, \.\.\.checkOf\(fresh, ending\), \.\.\.mark \}\)/.test(opt) && /refusePick\(cand, orig, \{ fresh, ending \}\)/.test(opt) && /cur = cur\.filter\(\(f\) => f !== orig\)/.test(opt));
check('optimizer: a trigger pick is refined before it is confirmed (refineTrigger), measured as one change against the chain, and nothing merges at the end', /cand = await refineAt\(baseOps, c, fin, visitedFor\(c\)\)/.test(opt) && /cand\.est = estimate\(baseOps, cand, fin/.test(opt) && !/mergeTriggerSteps/.test(opt) && !/if \(best\.kind === 'trigger'\) finalists\.push/.test(opt));
check('optimizer: foods and drinks are confirmed per player on fresh seeds (confirmFillings); failures go to notConfirmed with kind food or drink, and best carries the fresh reading', /confirmFillings\(players, fpool, start, /.test(opt) && /result\.notConfirmed\.push\(\{ \.\.\.row\(cand\), step: null, kind: flag, fresh, \.\.\.checkOf\(fresh, ending\) \}\)/.test(opt) && /bestEntry\(kind, after\.find\(\(s\) => s\.name === p\), chosen\[p\], freshOf\[p\][,)]/.test(opt) && !/bestPerPlayer/.test(opt));
check('optimizer: a step carries its fresh reading; result.steps is pushed to in one place (takeStep: a single change or a set accepted together)', /result\.steps\.push\(\{ \.\.\.row\(best\), \.\.\.\(asIs \? \{ acceptedAsIs: true \} : fresh \? \{ fresh, accepted: fresh\.accepted \} : \{ fresh \}\),/.test(opt) && /accepted: true, fresh, kind: 'set'/.test(opt) && (opt.match(/result\.steps\.push\(/g) || []).length === 2 && (opt.slice(opt.indexOf('const takeStep = '), opt.indexOf('publish(result); // snapshot 5')).match(/result\.steps\.push\(/g) || []).length === 2);
check('optimizer: sixteen snapshot points (a measured dungeon, foods and drinks, the loadouts of a player, the loadouts of a party, its final check and the step it takes, the books rows of a player, the charm of each player, a race round, candidates priced, last halving, a new over-payback change, a step, a failed pick, the rows with their final figures), all through publish, one snapshot function', (opt.match(/publish\(result\);/g) || []).length === 16 && /outSink\.partial\(snapshot\(result\)\)/.test(opt) && (opt.match(/function snapshot\(/g) || []).length === 1);
check('optimizer: the progress counts distinct runs once, a cached run done at once, picksPlanned and picksDone in the progress', /sure\.counted\.has\(id\)/.test(opt) && /if \(cache\.get\(id\)\?\.byHours\[r\.h\]\) sureDone\(id\)/.test(opt) && /id = t\.variant \+ '#' \+ t\.seed;/.test(opt) && /\{ batch\.hoursLeft -= t\.h; sureDone\(id\); report\(\{ runsDone: progress\.runsDone \+ 1 \}\); \}/.test(opt) && /if \(sure\.counted\.has\(id\) && !sure\.doneIds\.has\(id\)\) \{ sure\.doneIds\.add\(id\); sure\.done\+\+; \}/.test(opt) && /progress\.picksPlanned = sure\.planned/.test(opt));
check('optimizer: the final confirmation block is unchanged (original base, seeds 10001.., tag confirm)', /pick\(\[\], fin\.h, fin\.k \* baseMult, true\), vs = pick\(baseOps, fin\.h, fin\.k, true\)/.test(opt));

// The payback limit (365 days by default, 0 = none): a fresh reading over it fails the pick like any other failure.
{
    const { paybackDays, overPaybackLimit } = await import(pathToFileURL(path.join(root, 'src/whatif/payback.mjs')).href);
    check('payback: cost over the buyer\'s gain per day; none for a free change or a gain that is not above 0', paybackDays(3000, 10) === 300 && paybackDays(0, 10) === null && paybackDays(3000, 0) === null && paybackDays(3000, -4) === null && paybackDays(3000, undefined) === null);
    check('limit: over it is out (500 days > 365), at it passes (365), 0 or none disables it', overPaybackLimit(5000, 10, 365) === true && overPaybackLimit(3650, 10, 365) === false && overPaybackLimit(5000, 10, 0) === false && overPaybackLimit(5000, 10, undefined) === false);
    check('limit: a free change always passes; a change with a cost and no positive buyer gain is over the limit', overPaybackLimit(0, 10, 365) === false && overPaybackLimit(0, -10, 365) === false && overPaybackLimit(5000, 0, 365) === true && overPaybackLimit(5000, -3, 365) === true && overPaybackLimit(5000, undefined, 365) === true);
    const read = (buyerNet) => async () => ({ accepted: true, gain: 100, se: 5, buyerNet, buyerNetSe: 2 });
    check('pick check: a fresh reading over the limit fails the pick, with its reading kept', (await checkPick(read(10), { z, goal, cost: 5000, maxPayback: 365 })).passed === false && (await checkPick(read(10), { z, goal, cost: 5000, maxPayback: 365 })).fresh.buyerNet === 10);
    check('pick check: under the limit, a free change, no limit (0) and no cost given all pass; a cost with no positive fresh buyer gain fails', (await checkPick(read(10), { z, goal, cost: 3000, maxPayback: 365 })).passed && (await checkPick(read(10), { z, goal, cost: 0, maxPayback: 365 })).passed && (await checkPick(read(10), { z, goal, cost: 5000, maxPayback: 0 })).passed && (await checkPick(read(10), { z, goal })).passed && !(await checkPick(read(0), { z, goal, cost: 5000, maxPayback: 365 })).passed);
    const r = await firstConfirmed(['slow', 'fast'], async (c) => checkPick(read(10), { z, goal, cost: c === 'slow' ? 5000 : 1000, maxPayback: 365 }).then((x) => ({ ...x, cand: c })));
    check('pick check: the slow pick goes to the failures and the next best is tried (firstConfirmed)', r.best === 'fast' && r.failed.length === 1 && r.failed[0].cand === 'slow');
    check('optimizer: --max-payback (default 0 = no limit) is read once; the profit goal only; saved in options as maxPaybackDays', /const maxPayback = Number\(arg\('max-payback', 0\)\);/.test(opt) && /const askedLimit = ownGoal === 'profit' \? \(maxPayback > 0 \? maxPayback : HORIZON_DAYS\) : 0;/.test(opt) && /payLimit = g === ownGoal \? askedLimit : 0;/.test(opt) && /maxPaybackDays: maxPayback/.test(opt));
    check('optimizer: the chain picks only candidates within the limit by the search reading; each over it, refused in the race or after it, is listed once by id in result.overPayback with its days, in one place (refusePick)', /overPaybackLimit\(c\.cost\.cost, fresh\.buyerNet, payLimit\)/.test(opt) && /!result\.overPayback\.some\(\(x\) => x\.id === c\.id\)\) result\.overPayback\.push\(\{ \.\.\.row\(c\), paybackDays: paybackDays\(c\.cost\.cost, fresh\.buyerNet\) \}\)/.test(opt) && (opt.match(/result\.overPayback\.push\(/g) || []).length === 1 && /refusePick\(c, c, p, \{ inRace: true \}\)/.test(opt) && /overPayback: \[\.\.\.result\.overPayback\]/.test(opt));
    check('optimizer: the pick check (steps and foods, one confirmPick) carries the cost and the limit', /\}, \{ z, goal, max: checkMax, cost: c\.cost\.cost, maxPayback: payLimit \}\);/.test(opt));
}

// The check of a set accepted together (sure.mjs checkSet, design section 3), with a stub measure: readings by (variant, against); `arms` records every arm
// (a member list's key and seeds) a reading needs, so "no new run" is an arm not asked before.
{
    const m = (id) => ({ id }), A = m('a'), B = m('b'), C = m('c');
    const key = (l) => l.map((x) => x.id).sort().join('+') || 'base';
    const stub = (table) => { const arms = new Set(), calls = []; return { arms, calls, measure: async (v, ag, k) => { const fresh = [key(v), key(ag)].filter((x) => !arms.has(x + '#' + k)); calls.push({ v: key(v), a: key(ag), k, fresh }); for (const x of [key(v), key(ag)]) arms.add(x + '#' + k); const r = table[key(v) + '|' + key(ag)]; return r ? { ...r, seeds: k } : reading(0); } }; };
    const pass = reading(3, 3), zero = reading(0, 0);
    let s1 = stub({ 'a+b+c|base': pass, 'a+b+c|b+c': pass, 'a+b+c|a+c': zero, 'a+b+c|a+b': pass, 'a+c|base': pass });
    let r = await checkSet([A, B, C], s1.measure, { z, goal });
    const last = s1.calls[s1.calls.length - 1];
    check('set: a member with zero marginal leaves; the reduced set is checked from the leave-out\'s runs (no new run)', r.passed && key(r.set) === 'a+c' && r.left.map((x) => x.id).join() === 'b' && last.v === 'a+c' && last.fresh.length === 0, JSON.stringify(s1.calls));
    let s2 = stub({ 'a+b+c|base': pass, 'a+b+c|b+c': pass, 'a+b+c|a+c': zero, 'a+b+c|a+b': zero, 'a|base': pass });
    r = await checkSet([A, B, C], s2.measure, { z, goal });
    check('set: two leave and the reduced set gets one more check (new runs)', r.passed && key(r.set) === 'a' && r.left.length === 2 && s2.calls[s2.calls.length - 1].v === 'a' && s2.calls[s2.calls.length - 1].fresh.includes('a'), JSON.stringify(s2.calls) + key(r.set));
    let s3 = stub({ 'a+b|base': reading(-3, -3) });
    r = await checkSet([A, B], s3.measure, { z, goal });
    check('set: a failed set refutes no one (no member is marked, nothing left out) and no leave-out runs follow', !r.passed && r.left.length === 0 && s3.calls.length === 1 && !A.refuted && !B.refuted);
    let s4 = stub({ 'a+b|base': { ...reading(1.5, 0), accepted: false } });
    r = await checkSet([A, B], s4.measure, { z, goal });
    check('set: the set\'s check takes more seeds while between z/2 and z errors, as any pick check', !r.passed && s4.calls.map((c) => c.k).join() === '16,32,48,64');
    let s5 = stub({ 'a+b|base': pass, 'a+b|b': pass, 'a+b|a': pass });
    r = await checkSet([A, B], s5.measure, { z, goal });
    check('set: every marginal passing keeps the whole set, each member\'s marginal reading kept', r.passed && key(r.set) === 'a+b' && r.marginals.size === 2 && r.marginals.get(A).buyerNet === 300);
    // A member's own gain not decided at the set's seeds is measured on more of them, as a change checked alone is; before, it counted as failed there.
    const unsure = { ...reading(1.5, 0), accepted: false }, asked = [];
    r = await checkSet([A, B], async (v, ag, k) => { asked.push(key(v) + '|' + key(ag) + '#' + k); return { ...(ag.length && k < 48 ? unsure : pass), seeds: k }; }, { z, goal });
    check('set: a member not decided at the set\'s seeds gets more seeds (16, 32, 48), and the whole set is kept once it passes', r.passed && key(r.set) === 'a+b' && asked.join() === 'a+b|base#16,a+b|b#16,a+b|b#32,a+b|b#48,a+b|a#16,a+b|a#32,a+b|a#48', asked.join());
    asked.length = 0;
    r = await checkSet([A, B], async (v, ag, k) => { asked.push(k); return { ...(ag.length ? unsure : pass), seeds: k }; }, { z, goal });
    check('set: members never decided stop at the check\'s limit (64), and the set fails as unsure', !r.passed && r.ending === 'unsure' && r.left.length === 2 && Math.max(...asked) === 64, asked.join());
}

process.exit(failed ? 1 : 0);
