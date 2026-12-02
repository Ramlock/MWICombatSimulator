// Test: a race stage's counts add up to its candidates at every message and every record: In the running (stageContending, the record's
// candidates.contending), Set aside (stagePaused, candidates.paused) and Ruled out (stageDropped, the record's refuted + out), and the changes still
// standing of the players who had their pick before the round's cut (stageSettled, candidates.settled: in none of the three, shown nowhere), through the cut,
// a leader left out by its check, a change that comes back, a player's pick and the stage's end.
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
                if (rec.provisional) return;
                const c = rec.candidates;
                rows.push({ kind: 'record', seq, stage: rec.stage, round: rec.round, total: c.total, contending: c.contending, paused: c.paused, dropped: c.refuted + c.out, refuted: c.refuted, out: c.out, settled: c.settled ?? 0, locked: c.locked, pools: rec.pools.map((q) => ({ key: q.key, contending: q.contending, paused: q.paused })) });
                if (stopAt(rec)) stop.requested = true;
            },
            onProgress: (p) => {
                seq++;
                if (p.stageContending === undefined) return;
                rows.push({ kind: 'message', seq, stage: p.stage, round: p.round ?? null, phase: p.phase ?? null, ended: p.stageEnded ?? null, total: p.stageCandidates, contending: p.stageContending, paused: p.stagePaused, dropped: p.stageDropped, settled: p.stageSettled ?? 0, back: p.stageBack });
            },
        });
    } finally { console.log = quiet; }
    if (outDir) fs.writeFileSync(path.join(outDir, `counts-${name}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    return rows;
}

const sumOf = (r) => r.contending + r.paused + r.dropped + r.settled;
let leftOut = 0, returned = 0, locked = 0;
async function verify(name, ...args) {
    const rows = await search(name, ...args), msgs = rows.filter((r) => r.kind === 'message'), recs = rows.filter((r) => r.kind === 'record');
    for (const kind of ['message', 'record']) {
        const list = kind === 'message' ? msgs : recs, over = list.filter((r) => sumOf(r) > r.total), under = list.filter((r) => sumOf(r) < r.total);
        check(`${name}: at no ${kind} of a race the counts are over the stage's candidates (${list.length} ${kind}s)`, list.length > 0 && !over.length, `${over.length} over, e.g. ${JSON.stringify(over.slice(0, 1))}`);
        check(`${name}: at no ${kind} of a race the counts are under the stage's candidates`, !under.length, `${under.length} under, e.g. ${JSON.stringify(under.slice(0, 1))}`);
    }
    // A record and the progress message sent just before it (the same moment) carry the same counts.
    const before = (rec) => msgs.filter((m) => m.seq < rec.seq && m.stage === rec.stage && m.round === rec.round).pop();
    const differ = recs.filter((rec) => { const m = before(rec); return !m || ['total', 'contending', 'paused', 'dropped', 'settled'].some((k) => m[k] !== rec[k]); });
    check(`${name}: a round's record carries the counts of the progress message sent with it (${recs.length} records)`, recs.length > 0 && !differ.length, JSON.stringify(differ.slice(0, 1).map((rec) => ({ rec, message: before(rec) }))));
    // The settled term against what the records say without it: every player who has his pick counts at least that pick, at most what his pools' chips counted
    // in the last record that had them (the cut and the return leave a settled player's changes alone), and no one counts before a pick.
    const bad = []; let last = new Map(), was = null;
    for (const rec of recs) {
        if (!was || was.stage !== rec.stage || rec.round < was.round) last = new Map();
        for (const q of rec.pools) last.set(q.key, q.contending + q.paused);
        const gone = [...last].filter(([k]) => !rec.pools.some((q) => q.key === k)).reduce((a, [, n]) => a + n, 0);
        if (rec.locked ? rec.settled < rec.locked || rec.settled > gone : rec.settled !== 0) bad.push({ ...rec, gone });
        was = rec;
    }
    check(`${name}: the changes of the players who have their pick are the ones their pools last counted, and none before a pick`, !bad.length, `${bad.length}, e.g. ${JSON.stringify(bad.slice(0, 1))}`);
    // A pick leaves In the running at the next round's cut, not before: no message of the round it was made in counts it out, nor the next round's first one.
    const early = msgs.filter((m, i) => { const p = msgs[i - 1]; return p && p.stage === m.stage && p.round !== m.round && m.settled !== p.settled && m.round > p.round; });
    check(`${name}: a player's pick leaves the counts at the next round's cut, not at its first message`, !early.length, JSON.stringify(early.slice(0, 1)));
    // The pool chips of a record are the same counts, pool by pool: they add up to the record's own.
    const add = (rec, k) => rec.pools.reduce((a, q) => a + q[k], 0);
    const chips = recs.filter((rec) => ['contending', 'paused'].some((k) => add(rec, k) !== rec[k]));
    check(`${name}: a record's pools add up to the record's own counts`, !chips.length, JSON.stringify(chips.slice(0, 1)));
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
check(`the searches left leaders out by their check (${leftOut} records), brought changes back (${returned}) and went on with a player's pick taken (${locked} records)`, leftOut > 0 && returned > 0 && locked > 0);

// The counts themselves (rounds.mjs countsOf), through a cut, a refuted leader and each way back, on hand-made pools. They read a change's own state and write none.
{
    const R = await import(pathToFileURL(path.join(root, 'tools/whatif/rounds.mjs')).href);
    const cand = (id, net, se, extra = {}) => ({ id, desc: id, player: 'A', cost: { cost: 0 }, monotone: false, est: { net, netSe: se, gain: net, se }, ...extra });
    const O = { goal: 'profit', mult: 3, bars: new Map(), payLimit: 0 }, rank = (a, b) => b.est.net - a.est.net;
    const counts = (list, settled) => { const was = JSON.stringify(list.map((c) => [c.status, c.out, c.refuted])), n = R.countsOf?.(list, settled); return { ...n, wrote: was !== JSON.stringify(list.map((c) => [c.status, c.out, c.refuted])) }; };
    const is = (list, contending, paused, dropped) => { const n = counts(list); return n.contending === contending && n.paused === paused && n.dropped === dropped && !n.wrote; };
    const player = (c, p) => Object.assign(c, { player: p });
    {
        // A player who has his pick: his standing changes are in none of the three (a fourth count holds them), his ruled out ones stay ruled out.
        const l5 = [cand('a', 1, 1), cand('b', 1, 1, { out: 'beaten' }), cand('c', 1, 1, { status: 'paused' }), ...['d', 'e'].map((id) => player(cand(id, 1, 1), 'B')), player(cand('f', 1, 1, { refuted: true }), 'B')];
        const all = counts(l5, new Set()), one = counts(l5, new Set(['A'])), both = counts(l5, new Set(['A', 'B']));
        const eq = (n, c, p, d, s) => n.contending === c && n.paused === p && n.dropped === d && n.settled === s && !n.wrote;
        check('counts: no player settled', eq(all, 3, 1, 2, 0), JSON.stringify(all));
        check('counts: a settled player\'s standing changes, set aside or not, are in none of the three; his ruled out ones stay ruled out', eq(one, 2, 0, 2, 2), JSON.stringify(one));
        check('counts: every player settled', eq(both, 0, 0, 2, 4), JSON.stringify(both));
    }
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
    const tied = is(list4, 1, 0, 1);
    a.refuted = true; R.releaseOut(list4);
    check('counts: a set-aside change that went out as tied is ruled out, and comes back set aside', tied && is(list4, 0, 1, 1), JSON.stringify(counts(list4)));
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
