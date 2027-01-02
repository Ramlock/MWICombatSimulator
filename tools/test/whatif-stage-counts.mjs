// Test: a race stage's five counts add up to its candidates at every message and every record: About at the limit (stageNear, candidates.near), About as good as
// the best (stageTied, candidates.tied), In the running (stageContending, the record's
// candidates.contending), Set aside (stagePaused, candidates.paused) and Ruled out (stageDropped, the record's refuted + out), through the cut, a leader
// left out by its check, a change that comes back, a player whose pool has its pick, and the stage's end.
// Runs the search on the synthetic scenario (tools/whatif/synthetic.mjs, scenario tools/test/synthetic/scenario.json) with the noise salts below, up to
// the first record of Change 1. The committed scenario's salt stays as it is: the others are set on a copy.
// Two more searches carry what the salts do not: foods whose search-seed winner fails its check (whatif-fallback.mjs's scenario: what it had put out comes
// back in the race), and whole Change steps. A race that starts with changes already ruled out (reopened by a pick that failed after its lock) is covered by
// the counts' own checks at the end: they read each change's state, whatever set it.
// Usage: node tools/test/run-tests.mjs whatif-stage-counts.mjs [-- --out <folder>]   (--out: every message and record of each salt, one JSON line each)
// Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { loadScenario, runSynthetic } = await import(pathToFileURL(path.join(root, 'tools/whatif/synthetic.mjs')).href);
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const outDir = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));

// One search: every progress message of a race stage and every full round record, in order, as { kind, stage, round, phase, total, contending, paused, dropped, ... }.
// `extra` and `stopAt` as runSynthetic takes them; `name` names the output file.
async function search(name, sc, extra = { 'max-steps': 0 }, stopAt = (rec) => rec.stage === 'screen') {
    const rows = [], quiet = console.log; // the core's own log lines are not this test's output
    console.log = () => {};
    let seq = 0;
    try {
        await runSynthetic(sc, extra, {
            onRound: (rec, stop) => {
                seq++;
                if (rec.provisional || rec.part) return; // a part that is no race (the setup as it is, the final check) has no candidates to count
                const c = rec.candidates;
                rows.push({ kind: 'record', seq, stage: rec.stage, round: rec.round, total: c.total, contending: c.contending, paused: c.paused, dropped: c.refuted + c.out, near: c.near, tied: c.tied, refuted: c.refuted, out: c.out, locked: c.locked, pools: rec.pools.map((q) => ({ key: q.key, contending: q.contending, paused: q.paused, tied: q.tied, listed: q.leaders.filter((l) => l.status === 'tied').length })) });
                if (stopAt(rec)) stop.requested = true;
            },
            onProgress: (p) => {
                seq++;
                if (p.stageContending === undefined) return;
                rows.push({ kind: 'message', seq, stage: p.stage, round: p.round ?? null, phase: p.phase ?? null, ended: p.stageEnded ?? null, total: p.stageCandidates, contending: p.stageContending, paused: p.stagePaused, dropped: p.stageDropped, near: p.stageNear, tied: p.stageTied, back: p.stageBack });
            },
        });
    } finally { console.log = quiet; }
    if (outDir) fs.writeFileSync(path.join(outDir, `counts-${name}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    return rows;
}

const sumOf = (r) => r.contending + r.paused + r.dropped + r.near + r.tied;
let leftOut = 0, returned = 0, locked = 0, tiedAt = 0;
async function verify(name, ...args) {
    const rows = await search(name, ...args), msgs = rows.filter((r) => r.kind === 'message'), recs = rows.filter((r) => r.kind === 'record');
    for (const kind of ['message', 'record']) {
        const list = kind === 'message' ? msgs : recs, over = list.filter((r) => sumOf(r) > r.total), under = list.filter((r) => sumOf(r) < r.total);
        check(`${name}: at every ${kind} of a race the five counts add up to the stage's candidates (${list.length} ${kind}s)`, list.length > 0 && !over.length && !under.length, `${over.length} over, ${under.length} under, e.g. ${JSON.stringify([...over.slice(0, 1), ...under.slice(0, 1)])}`);
    }
    // A record and the progress message sent just before it (the same moment) carry the same counts.
    const before = (rec) => msgs.filter((m) => m.seq < rec.seq && m.stage === rec.stage && m.round === rec.round).pop();
    const differ = recs.filter((rec) => { const m = before(rec); return !m || ['total', 'contending', 'paused', 'dropped', 'near', 'tied'].some((k) => m[k] !== rec[k]); });
    check(`${name}: a round's record carries the counts of the progress message sent with it (${recs.length} records)`, recs.length > 0 && !differ.length, JSON.stringify(differ.slice(0, 1).map((rec) => ({ rec, message: before(rec) }))));
    // The pool chips of a record are the same counts, pool by pool: they add up to the record's own while no player has his pick (his pools have no chips then).
    const add = (rec, k) => rec.pools.reduce((a, q) => a + q[k], 0);
    const chips = recs.filter((rec) => { const n = add(rec, 'contending') + add(rec, 'paused'), all = rec.contending + rec.paused; return rec.locked ? n > all : n !== all; });
    check(`${name}: a record's pools add up to the record's own counts (no more than them once a player has his pick)`, !chips.length, JSON.stringify(chips.slice(0, 1)));
    // A pool that counts tied changes lists them (at most as many as its leaders), and one that counts none lists none.
    const hidden = recs.filter((rec) => rec.pools.some((q) => (q.tied > 0) !== (q.listed > 0) || q.listed > q.tied)); tiedAt += recs.filter((rec) => rec.tied > 0).length;
    check(`${name}: a change that counts as tied with the best is still listed in its pool`, !hidden.length, JSON.stringify(hidden.slice(0, 1)));
    // What the searches went through, so that the checks above cover it.
    for (let i = 1; i < msgs.length; i++) if (msgs[i].stage === msgs[i - 1].stage && msgs[i].back > msgs[i - 1].back) returned += msgs[i].back - msgs[i - 1].back;
    leftOut += recs.filter((r) => r.refuted > 0).length; locked += recs.filter((r) => r.locked > 0).length;
}
const salted = (salt) => ({ ...scenario, model: { ...scenario.model, noiseSalt: salt } });
for (const salt of ['e', 'g', 'h']) await verify(`salt ${salt}`, salted(salt));
// Alice's strawberry cake reads far better on the search seeds than it is, so every filling with it wins her race and fails its check.
const foods = structuredClone(scenario);
foods.request.levers = ['foods'];
foods.effects = foods.effects.map((e) => (e.match.op === 'food' && e.match.player === 'Alice' && e.match.item === '/items/strawberry_cake' ? { ...e, loot: -90000, supplies: 0, searchBonus: 300000 }
    : e.match.op === 'food' && e.match.player === 'Alice' && e.match.item === '/items/orange_gummy' ? { ...e, loot: 40000 } : e));
await verify('foods, failed winner', foods);
await verify('Change steps', scenario, {}, () => false);
check(`the searches left leaders out by their check (${leftOut} records), brought changes back (${returned}) and went on with a player's pick taken (${locked} records), and had tied changes (${tiedAt} records)`, leftOut > 0 && returned > 0 && locked > 0 && tiedAt > 0);

// The counts themselves (rounds.mjs countsOf), through a cut, a refuted leader and each way back, on hand-made pools. They read a change's own state and write none.
{
    const R = await import(pathToFileURL(path.join(root, 'tools/whatif/rounds.mjs')).href);
    const cand = (id, net, se, extra = {}) => ({ id, desc: id, player: 'A', cost: { cost: 0 }, monotone: false, est: { net, netSe: se, gain: net, se }, ...extra });
    const O = { goal: 'profit', mult: 3, bars: new Map(), payLimit: 0 }, rank = (a, b) => b.est.net - a.est.net;
    const counts = (list) => { const was = JSON.stringify(list.map((c) => [c.status, c.out, c.refuted])), n = R.countsOf?.(list); return { ...n, wrote: was !== JSON.stringify(list.map((c) => [c.status, c.out, c.refuted])) }; };
    const is = (list, contending, paused, dropped, tied = 0) => { const n = counts(list); return n.tied === tied && n.contending === contending && n.paused === paused && n.dropped === dropped && !n.wrote; };
    const w = cand('w', 100, 1), r = cand('r', 80, 1), q = cand('q', 98, 30), list = [w, r, q];
    check('counts: before the first round every change is in the running', is(list, 3, 0, 0), JSON.stringify(counts(list)));
    R.eliminate(list, O); R.contention(list.filter((c) => !c.out), { K: 1, mult: 1, goal: 'profit', rank });
    check('counts: after the cut the change that was beaten is ruled out', is(list, 2, 0, 1), JSON.stringify(counts(list)));
    w.refuted = true;
    check('counts: a leader left out by its check is ruled out at once, and no longer in the running', is(list, 1, 0, 2), JSON.stringify(counts(list)));
    R.releaseOut(list);
    check('counts: the change it had knocked out comes back at once into the running (row 161)', !r.out && is(list, 2, 0, 1), JSON.stringify(counts(list)));
    // A failed winner's pool (reopen): the same counts.
    const w2 = cand('w', 100, 1), r2 = cand('r', 80, 1), l2 = cand('l', -50, 1), list2 = [w2, r2, l2];
    R.eliminate(list2, O); w2.refuted = true; R.reopen(list2, w2, O);
    check('counts: a failed winner brings its runner-up back into the running; what the current setup beats stays ruled out', is(list2, 1, 0, 2), JSON.stringify(counts(list2)));
    // A beater that leaves in a later round's cut (here under the bar): what it had knocked out comes back in that cut.
    const b = cand('b', 100, 1), k = cand('k', 80, 1), list3 = [b, k];
    R.eliminate(list3, O); const before3 = is(list3, 1, 0, 1);
    b.est = { net: 5, netSe: 1, gain: 5, se: 1 }; R.eliminate(list3, { ...O, bars: new Map([['A', 10]]) });
    check('counts: a change that comes back in a cut takes the place of the one that left', before3 && b.out === 'bar' && !k.out && is(list3, 1, 0, 1), JSON.stringify(counts(list3)));
    // Set aside, and a set-aside change that returns from a tie keeps it (the race asks it for no run until it is in contention again).
    const a = cand('a', 100, 1), s = cand('s', 90, 5), list4 = [a, s];
    R.contention(list4, { K: 1, mult: 1, goal: 'profit', rank });
    check('counts: a paused change is set aside', is(list4, 1, 1, 0), JSON.stringify(counts(list4)));
    s.out = 'tied'; s.tiedTo = a;
    const tied = is(list4, 1, 0, 0, 1);
    a.refuted = true; R.releaseOut(list4);
    check('counts: a set-aside change that went out as tied is counted as tied, not as ruled out, and comes back set aside', tied && is(list4, 0, 1, 1), JSON.stringify(counts(list4)));
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
