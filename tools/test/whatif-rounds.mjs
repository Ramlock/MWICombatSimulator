// Test: the pure part of the search that keeps refining (tools/whatif/rounds.mjs): the t range, the bounds, the pause test and its
// resume, the lock helpers. No page, no runs, no private data. Usage: node tools/test/run-tests.mjs whatif-rounds.mjs   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const R = await import(pathToFileURL(path.join(root, 'tools/whatif/rounds.mjs')).href);
let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const near = (a, b, e) => Math.abs(a - b) <= e;

// The t range: the multipliers the design quotes (99%: 2.95 at 16 seeds, 2.66 at 64, 2.60 at 256), and textbook values.
check(near(R.tMult(0.99, 15), 2.9467, 5e-4) && near(R.tMult(0.99, 63), 2.6561, 5e-4) && near(R.tMult(0.99, 255), 2.5946, 1e-3), 't multiplier at 99%: 15, 63 and 255 degrees of freedom', [R.tMult(0.99, 15), R.tMult(0.99, 63), R.tMult(0.99, 255)].join(' '));
check(near(R.tMult(0.95, 10), 2.2281, 5e-4) && near(R.tMult(0.95, 1e6), 1.96, 2e-3), 't multiplier at 95%: 10 degrees of freedom, and the normal limit');
check(R.tMult(0.99, 3) > R.tMult(0.99, 15) && R.tMult(0.99, 15) > R.tMult(0.99, 63), 'the multiplier falls as the seeds grow');
check(R.dfOf([1, 2, 3, 4], [1, 2, 3, 4], 'paired') === 3 && near(R.dfOf([1, 2, 3, 4], [1, 2, 3, 4], 'unpaired'), 6, 1e-9), 'degrees of freedom: paired n - 1, unpaired Welch (equal spreads, equal counts: 2n - 2)');
check(R.dfOf([1, 2, 3, 4, 5], [10, 20, 30, 40, 50], 'unpaired') < 8, 'Welch: unequal spreads give fewer degrees of freedom than 2n - 2');

// Candidates for the pool tests: a free one (cost 0) and paid ones; the ranked figure is the buyer's net (profit goal), per coin for a paid one.
const cand = (id, q, se, cost = 0, extra = {}) => ({ id, player: 'A', cost: { cost }, monotone: false, est: se === null ? null : { net: q, netSe: se, gain: q, se, accepted: q > 2 * se, score: cost > 0 ? q / cost : q }, ...extra });
const rank = (a, b) => (b.est.score - a.est.score) || (b.est.net - a.est.net);
const goal = 'profit';

// Bounds.
{
    const b = R.bounds(cand('x', 10, 2), goal, 3);
    check(b.v === 10 && b.lo === 4 && b.hi === 16, 'bounds: the figure +- the multiplier x the error');
    const p = R.bounds(cand('p', 10, 2, 100), goal, 3);
    check(near(p.v, 0.1, 1e-12) && near(p.lo, 0.04, 1e-12) && near(p.hi, 0.16, 1e-12), 'bounds: a paid candidate is ranked per coin (payback order), the bounds scale the same way');
    const m = R.bounds(cand('m', -5, 1, 0, { monotone: true }), goal, 3);
    check(m.v === 0 && m.lo === 0 && m.hi === 0, 'bounds: a monotone lever is floored at 0');
    const u = R.bounds(cand('u', 0, null), goal, 3);
    check(u.lo === -Infinity && u.hi === Infinity, 'bounds: a candidate with no estimate is unbounded');
    check(R.bounds({ ...cand('g', 1, 1), est: { gain: 8, se: 1, net: 3, netSe: 1 } }, 'exp', 2).hi === 10, 'bounds: another goal ranks on the gain');
}

// The pause test: a candidate is paused when its upper bound is below the lowest lower bound among the K leaders of its pool.
{
    const free = [cand('f1', 100, 5), cand('f2', 90, 5), cand('f3', 80, 5), cand('f4', 20, 5), cand('f5', 60, 40), cand('f6', 50, 30)];
    const paid = [cand('p1', 50, 5, 100), cand('p2', 48, 5, 100), cand('p3', 47, 5, 100), cand('p4', 5, 1, 100)];
    const all = [...free, ...paid];
    const c = R.contention(all, { K: 3, mult: 3, goal, rank });
    const st = Object.fromEntries(all.map((x) => [x.id, x.status]));
    check(st.f1 === 'contending' && st.f2 === 'contending' && st.f3 === 'contending', 'pause: the K leaders are in contention');
    check(c.pools.find((p) => p.key === 'free').line === 65, 'pause: the line is the lowest lower bound among the leaders (80 - 3 x 5)');
    check(st.f4 === 'paused', 'pause: upper bound 35 is below the line 65');
    check(st.f5 === 'contending', 'pause: a wide candidate (60 +- 120) stays in contention');
    check(st.f6 === 'contending' && st.p1 === 'contending' && st.p2 === 'contending' && st.p3 === 'contending' && st.p4 === 'paused', 'pause: free and paid are two pools (the paid line, 0.32 per coin, does not come from the free ones); a wide candidate stays');
    check(c.contending + c.paused === all.length && c.paused === all.filter((x) => x.status === 'paused').length, 'pause: counts add up');
    check(c.pools.length === 2 && c.pools.map((p) => p.key).join() === 'free,paid', 'two pools, free and paid');
}

// Resume: the test runs on every candidate every round; when the leaders are measured more their figures fall and a paused one comes back.
{
    const mk = () => [cand('a', 100, 5), cand('b', 98, 5), cand('c', 96, 5), cand('d', 70, 3)];
    const set = mk();
    R.contention(set, { K: 3, mult: 3, goal, rank });
    check(set[3].status === 'paused', 'resume: before, the candidate is paused (upper 79 < line 81)');
    // The leaders get more seeds: their means fall back (to 85) and their errors stay; the paused one is tested again, untouched.
    for (const x of set.slice(0, 3)) { x.est = { ...x.est, net: 85, score: 85, gain: 85 }; }
    set[3].est = set[3].est; // no new data for it
    R.contention(set, { K: 3, mult: 3, goal, rank });
    check(set[3].status === 'contending', 'resume: after the leaders fall back it is in contention again, with no special case');
    // And a refuted candidate is out of every pool.
    set[0].refuted = true;
    const c2 = R.contention(set, { K: 3, mult: 3, goal, rank });
    check(c2.contending + c2.paused === 3 && set[0].bounds && true, 'a refuted candidate is counted in no pool');
}

// Time-only rows (skill levels, never bought) stand in the free pool by their cost of 0: they lead no pool and set no line for the changes that can be picked.
{
    const skill = (n) => cand('s' + n, 1000 + n, 1, 0, { timeOnly: true }), skills = [skill(1), skill(2), skill(3), cand('s4', 10, 1, 0, { timeOnly: true })], real = cand('order', 100, 30), poor = cand('poor', 1, 1);
    const all = [...skills, real, poor], c = R.contention(all, { K: 2, mult: 3, goal, rank });
    check(real.status === 'contending' && c.pools[0].leaders.map((x) => x.id).join() === 'order,poor', 'skill levels: a free change below every one of them stays in contention, and leads', JSON.stringify(all.map((x) => [x.id, x.status])));
    check(skills.map((x) => x.status).join() === 'contending,contending,contending,paused' && c.contending + c.paused === all.length, 'skill levels: they are paused by the leaders of their own kind, and counted');
    const only = R.contention([skill(1)], { K: 2, mult: 3, goal, rank });
    check(only.pools.length === 1 && only.pools[0].leaders.length === 0 && only.contending === 1, 'skill levels alone: a pool with nothing to pick');
}

// byPlayer (Stage F / D): one pool pair per player.
{
    const set = [cand('x1', 100, 5, 0, { player: 'A' }), cand('x2', 10, 1, 0, { player: 'A' }), cand('y1', 10, 1, 0, { player: 'B' })];
    const c = R.contention(set, { K: 1, mult: 3, goal, byPlayer: true, rank });
    check(c.pools.length === 2 && set[2].status === 'contending' && set[1].status === 'paused', 'byPlayer: B\'s only candidate leads B\'s pool and is not paused by A\'s leader');
}

// The elimination rule (eliminate): the changes plus the current setup (a point at 0) per pool; out by another's lower end, out by the player's bar.
{
    const E = (cands, bars = new Map(), extra = {}) => R.eliminate(cands, { goal, mult: 3, bars, ...extra });
    const ids = (p) => p.changes.map((c) => c.id).join();
    // Out by another's lower end: l is 100 +- 15 (85..115), m 60 +- 15 (45..75): m is out; n 85 +- 9 (76..94) has an upper end (94) above 85: stays.
    let set = [cand('l', 100, 5), cand('m', 60, 5), cand('n', 85, 3)], r = E(set);
    check(set[1].out === 'beaten' && !set[0].out && !set[2].out && ids(r[0]) === 'l,n' && r[0].noChange === false, 'eliminate: a change whose upper end is below another\'s lower end is out; one whose upper end reaches it stays; the current setup is out too', JSON.stringify(r));
    // The last candidate standing: n is now beaten by l when its range falls (the upper end 85 + 3 * 1 = 88 stays above l's lower end 85; at 80 it is out).
    set = [cand('l', 100, 5), cand('n', 77, 1)]; r = E(set);
    check(set[1].out === 'beaten' && ids(r[0]) === 'l' && r[0].noChange === false, 'eliminate: one change left and the current setup out is the last candidate standing');
    // A refuted candidate and a time-only lever take no part.
    set = [cand('l', 100, 5), cand('m', 60, 5, 0, { refuted: true }), cand('t', 500, 1, 0, { timeOnly: true })]; r = E(set);
    check(!set[0].out && ids(r[0]) === 'l' && set[2].out === undefined, 'eliminate: a refuted or time-only candidate neither beats nor is counted');
    // The current setup stays in against a change at -5%..+10% (a range that reaches 0 or below); the change stays in too.
    set = [cand('w', 2.5, 2.5)]; r = E(set);
    check(r[0].noChange === true && ids(r[0]) === 'w', 'eliminate: a change whose range straddles 0 (-5..+10) and the current setup both stay', JSON.stringify(r));
    // Every change out: the current setup alone ends the pool as no change.
    set = [cand('a1', -50, 5), cand('a2', -30, 5)]; r = E(set);
    check(ids(r[0]) === '' && r[0].noChange === true, 'eliminate: a change whose upper end is below 0 is out (the current setup beats it): all out gives no change');
    // The bar: 1% of the player's profit per day; a change whose upper end is below it is out, the current setup is exempt, the edge stays.
    const bars = new Map([['A', 10]]);
    set = [cand('b1', 5, 1), cand('b2', 6.5, 1), cand('b3', 7, 1)]; r = E(set, bars);
    check(set[0].out === 'bar' && set[1].out === 'bar' && !set[2].out, 'eliminate: out by the bar when the upper end (b1 8, b2 9.5) is below 10; b3 (upper end 10, exactly the bar) stays', set.map((c) => c.out).join());
    set = [cand('b1', 5, 1), cand('b2', 6.5, 1)]; r = E(set, bars);
    check(r[0].noChange === true && ids(r[0]) === '', 'eliminate: changes cut by the bar do not beat the current setup (they cannot win, so they cannot beat anyone): no change');
    // A player without a bar above 0 has no such cut.
    set = [cand('c1', 1, 0.1)]; E(set, new Map([['A', 0]]));
    check(!set[0].out, 'eliminate: a bar of 0 or less cuts nothing');
    // byPlayer: a pool per player, each with its own current setup and bar.
    set = [cand('p1', 50, 1, 0, { player: 'A' }), cand('q1', 4, 1, 0, { player: 'B' })]; r = R.eliminate(set, { goal, mult: 3, byPlayer: true, bars: new Map([['A', 10], ['B', 10]]), order: ['A', 'B'] });
    check(r.length === 2 && r[0].player === 'A' && ids(r[0]) === 'p1' && r[0].noChange === false && ids(r[1]) === '' && r[1].noChange === true && set[1].out === 'bar', 'eliminate: byPlayer gives each player his own pool, bar and current setup', JSON.stringify(r.map((p) => [p.key, ids(p), p.noChange])));
    // The payback cut: a paid candidate whose cost over the upper end of the buyer's gain is above the limit (365 days) is out; one just inside stays.
    const P = { payLimit: 365 };
    set = [cand('pa', 96, 1, 36500), cand('pb', 97, 1, 36500)]; r = E(set, new Map(), P);
    check(set[0].out === 'payback' && !set[1].out, 'eliminate: a paid candidate with cost / upper end over 365 days (36500 / 99 = 368.7) is out; one at exactly 365 days (36500 / 100) stays', set.map((c) => c.out).join());
    set = [cand('pc', -5, 1, 100)]; r = E(set, new Map(), P);
    check(set[0].out === 'payback' && r[0].noChange === true && ids(r[0]) === '', 'eliminate: a paid candidate whose upper end is 0 or below counts as over the limit');
    // A free candidate is never cut by the limit, whatever its figures; without a limit (other goals) nothing is cut.
    set = [cand('fa', 0.5, 0.1, 0)]; E(set, new Map(), P);
    check(!set[0].out, 'eliminate: a free candidate is never cut by the payback limit');
    set = [cand('pd', 1, 1, 36500)]; R.eliminate(set, { goal: 'exp', mult: 3, bars: new Map() });
    check(!set[0].out, 'eliminate: no limit (payLimit 0, as on a goal other than profit) cuts nothing');
    // out is kept: a candidate out stays out in a later call.
    set = [cand('l', 100, 5), cand('m', 60, 5)]; E(set); set[0].est = { ...set[0].est, net: 0, gain: 0 }; E(set);
    check(set[1].out === 'beaten', 'eliminate: a candidate that is out never returns inside the race');
    // The party's own gain: a change whose party range lies wholly below 0 can never be accepted (acceptBoth), however much its buyer saves. It is out against
    // the current setup, beats no other change, never returns, and does not put the current setup out.
    const lossy = (id, net, gain, se = 1, extra = {}) => { const c = cand(id, net, 1, 0, extra); c.est.gain = gain; c.est.se = se; return c; };
    set = [lossy('x', 100, -20), cand('y', 30, 1)]; r = E(set);
    check(set[0].out === 'beaten' && set[0].beatenBy[0] === R.CURRENT && !set[1].out && ids(r[0]) === 'y' && r[0].noChange === false, 'eliminate: a change the party clearly loses on is out and beats no other change, whatever its buyer saves', JSON.stringify(r.map((p) => [ids(p), p.noChange])));
    set = [lossy('x', 100, -20), lossy('x2', 90, -10)]; r = E(set);
    check(ids(r[0]) === '' && r[0].noChange === true, 'eliminate: only changes the party loses on: the pool ends as no change');
    set = [lossy('x', 100, -20), lossy('z', 60, -2), cand('y', 30, 1)]; r = E(set); set[1].refuted = true; R.reopen(set, set[1], { goal, mult: 3, byPlayer: false, bars: new Map() });
    check(set[0].out === 'beaten' && !set[2].out, 'eliminate: a change the party loses on does not come back when a failed pick reopens its pool; the one only that pick had put out does');
    set = [lossy('u', 100, -2)]; E(set);
    check(!set[0].out, 'eliminate: a party range that reaches 0 (-5..+1) is not cut');
    set = [lossy('v', 100, -20, 1, { monotone: true })]; E(set);
    check(!set[0].out, 'eliminate: a monotone lever is not cut by the party range');
    set = [lossy('w', 100, -4, 1)]; set[0].est.df = 1; E(set);
    check(!set[0].out, 'eliminate: the party range uses the multiplier of its own degrees of freedom (two seeds: too wide to cut)');
}

// The tie rule (eliminate, tieOf): the higher change A and each other standing change B are tied when A's upper end minus B's lower end (raw units, 3 errors)
// is below the tie width of A's player; the pool ends when every other one is tied (they go out as 'tied').
{
    // The limit that rules a change out (`bars`, the smallest gain worth showing) and the tie width (`ties`, 1%) are two values: each rule reads its own.
    const two = (cands, bar, tie) => { R.eliminate(cands, { goal, mult: 3, bars: new Map([['A', bar]]), ties: new Map([['A', tie]]) }); return cands.map((c) => c.out); };
    check(two([cand('small', 2, 1)], 1.2, 10)[0] === undefined && two([cand('small', 2, 1)], 10, 1.2)[0] === 'bar', 'two values: a change with its best case at 5 stays at a limit of 1.2 (tie width 10) and leaves at a limit of 10');
    check(two([cand('b', 98, 1), cand('l', 100, 1)], 1.2, 10)[0] === 'tied' && two([cand('b', 98, 1), cand('l', 100, 1)], 10, 1.2)[0] === undefined, 'two values: a best-case gap of 8 is a tie at a tie width of 10, whatever the limit, and none at a width of 1.2');
    const E = (cands, bars = new Map([['A', 10]]), extra = {}) => R.eliminate(cands, { goal, mult: 3, bars, ties: bars, ...extra });
    const ids = (p) => p.changes.map((c) => c.id).join();
    // l 100 +- 3 (97..103), b 98 +- 3 (95..101): the best-case gap 103 - 95 = 8 is under the bar 10: tied, the pool ends on the higher mean.
    let set = [cand('b', 98, 1), cand('l', 100, 1)], r = E(set);
    check(set[0].out === 'tied' && !set[1].out && ids(r[0]) === 'l' && r[0].noChange === false, 'tie: two changes whose best-case gap is under the bar end the pool on the higher mean', JSON.stringify(r));
    // Exactly the bar: 103 - 93 = 10 is not under it.
    set = [cand('b', 96, 1), cand('l', 100, 1)]; r = E(set);
    check(!set[0].out && !set[1].out && ids(r[0]) === 'b,l', 'tie: a best-case gap exactly at the bar does not tie', JSON.stringify(r));
    // Wide ranges (+- 30): the gap 130 - 68 = 62 is far over the bar.
    set = [cand('b', 98, 10), cand('l', 100, 10)]; r = E(set);
    check(!set[0].out && !set[1].out && ids(r[0]) === 'b,l', 'tie: wide error margins do not tie');
    // Three standing: one far (c 94 +- 6: 88..100, gap 15) keeps the pool going, and b (tied alone) is not put out either.
    set = [cand('b', 98, 1), cand('c', 94, 2), cand('l', 100, 1)]; r = E(set);
    check(set.every((c) => !c.out) && ids(r[0]) === 'b,c,l', 'tie: three standing with one not tied keeps going, nobody put out', JSON.stringify(r));
    set = [cand('b', 98, 1), cand('c', 99, 1), cand('l', 100, 1)]; r = E(set);
    check(set[0].out === 'tied' && set[1].out === 'tied' && ids(r[0]) === 'l', 'tie: three standing all tied with the higher one end the pool', JSON.stringify(r));
    // No bar above 0 for the player: no tie. A change of another player never ties (a mixed pool).
    set = [cand('b', 98, 1), cand('l', 100, 1)]; r = E(set, new Map());
    check(!set[0].out && !set[1].out, 'tie: a player without a bar never ties');
    set = [cand('b', 98, 1, 0, { player: 'B' }), cand('l', 100, 1)]; r = E(set, new Map([['A', 10], ['B', 10]]));
    check(!set[0].out && !set[1].out && ids(r[0]) === 'b,l', 'tie: a change of another player never ties with A in a pool that mixes players');
    // A paid pool: A is the higher one by the pool's own order (per coin), the gap and the bar are in raw units, whatever the cost.
    set = [cand('p1', 100, 1, 100), cand('p2', 98, 1, 98)]; r = E(set);
    check(set[1].out === 'tied' && !set[0].out && ids(r[0]) === 'p1', 'tie: a paid pool (equal per coin) takes the first of the higher ones, the best-case gap 103 - 95 in raw units against the bar', JSON.stringify(r));
    // The tie is sticky like every other out, and one standing change alone is not a tie.
    set = [cand('l', 100, 1)]; r = E(set);
    check(!set[0].out && ids(r[0]) === 'l', 'tie: one change alone is not a tie');
    // Accept never takes a tied change.
    set = [cand('b', 98, 1), cand('l', 100, 1)]; E(set);
    const takes = R.acceptTakes(set, (c) => c.est.net, { byPlayer: false, players: ['A'], locked: new Map(), cmp: (a, b) => b.est.net - a.est.net });
    check(takes.get('*')?.id === 'l', 'tie: Accept current winner skips the tied change and takes the one still in');
}
// The tie rule in both directions: A and B are tied only when A's upper end minus B's lower end AND B's upper end minus A's lower
// end are both below the bar; a tied change keeps its A (tiedTo) and comes back when that A goes out for any reason or is refuted (releaseOut).
{
    const E = (cands, bars = new Map([['A', 10]]), extra = {}) => R.eliminate(cands, { goal, mult: 3, bars, ties: bars, ...extra });
    const ids = (p) => p.changes.map((c) => c.id).join();
    const est = (q, se) => ({ net: q, netSe: se, gain: q, se, accepted: q > 2 * se });
    // a leads per coin (30 +- 8 for 10: 3.0 per coin, 0.6..5.4) over b (200 +- 1 for 100: 2.0 per coin, 1.97..2.03); neither is beaten per coin. In raw
    // units b gains far more: b's upper end minus a's lower end, 203 - 6, is far over the bar, so they are not tied (a's 54 - 197 alone was the old test).
    const a = cand('a', 30, 8, 10), b = cand('b', 200, 1, 100);
    let set = [a, b], r = E(set);
    check(!a.out && !b.out && ids(r[0]) === 'a,b', 'tie both ways: a change far above A in raw gain, A leading per coin, is not tied', JSON.stringify(set.map((c) => c.out)));
    // a then falls under the bar (2 +- 2: upper end 8 < 10): b stands alone and is the pool's last candidate.
    a.est = est(2, 2); r = E(set);
    check(a.out === 'bar' && !b.out && ids(r[0]) === 'b' && r[0].noChange === false, 'tie both ways: when A falls under the bar, the far stronger change stands and is the pick', JSON.stringify(set.map((c) => c.out)));
    // Close in both directions (l 100 +- 1, t 98 +- 1: 103 - 95 = 8 and 101 - 97 = 4, both under 10): tied, as before, with its A kept.
    const pair = (cost = 0) => { const l = cand('l', 100, 1, cost), t = cand('t', 98, 1, cost); return [l, t]; };
    let [l, t] = pair(); set = [t, l]; r = E(set);
    check(t.out === 'tied' && t.tiedTo === l && ids(r[0]) === 'l', 'tie both ways: two changes close in both directions are tied, the tied one keeps its A', JSON.stringify(set.map((c) => c.out)));
    // A goes out by the bar: the tied change comes back in the same round and stands.
    l.est = est(5, 1); r = E(set);
    check(l.out === 'bar' && !t.out && !t.tiedTo && ids(r[0]) === 't', 'tie returns: the tied change comes back when its A goes out by the bar', JSON.stringify(set.map((c) => c.out)));
    // A goes out as beaten (by the tied change itself: 90 +- 1, upper end 91, under t's lower end 95).
    [l, t] = pair(); set = [t, l]; E(set); l.est = est(90, 1); r = E(set);
    check(l.out === 'beaten' && !t.out && ids(r[0]) === 't', 'tie returns: the tied change comes back when its A is beaten', JSON.stringify(set.map((c) => c.out)));
    // A goes out by the payback limit (cost 1000, limit 15 days: A at 50 +- 1 pays back in 1000 / 53 > 15 days at best, t in 1000 / 101).
    [l, t] = pair(1000); set = [t, l]; E(set, undefined, { payLimit: 15 });
    const tiedFirst = t.out === 'tied';
    l.est = est(50, 1); r = E(set, undefined, { payLimit: 15 });
    check(tiedFirst && l.out === 'payback' && !t.out && ids(r[0]) === 't', 'tie returns: the tied change comes back when its A goes out by the payback limit', JSON.stringify(set.map((c) => c.out)));
    // A refuted by the pick check (left out of every pool): the race's releaseOut brings the tied change back, and so does the next elimination.
    [l, t] = pair(); set = [t, l]; E(set); l.refuted = true;
    const back = typeof R.releaseOut === 'function' ? R.releaseOut(set) : [];
    check(back.length === 1 && back[0] === t && !t.out, 'tie returns: releaseOut brings the tied change back when its A is refuted');
    [l, t] = pair(); set = [t, l]; E(set); l.refuted = true; r = E(set);
    check(!t.out && ids(r[0]) === 't', 'tie returns: the elimination after a refuted A has the tied change standing', JSON.stringify(set.map((c) => c.out)));
}
// The tie is judged on the difference of the two changes on the seeds both have (diffOf: buyer.mjs pairedDiff), not on their two ranges. The runs are written out, so the
// differences and their errors are plain to work out by hand.
{
    const { pairedDiff } = await import(pathToFileURL(path.join(root, 'tools/whatif/buyer.mjs')).href);
    const runs = (list, from = 1) => Object.fromEntries(list.map((v, i) => [from + i, v]));
    // A change with its runs: its own range is wide (+- 90 at 3 errors), as its gain holds the current setup's error.
    const of = (id, values, extra = {}) => { const v = Object.values(values), q = v.reduce((a, b) => a + b, 0) / v.length; return { ...cand(id, q, 30, 0, extra), values }; };
    const diffOf = (a, b) => pairedDiff(a.values, b.values);
    const E = (cands, width = 10, extra = {}) => R.eliminate(cands, { goal, mult: 3, ties: new Map([['A', width]]), diffOf, ...extra });
    const outs = (list) => list.map((c) => `${c.id}:${c.out ?? '-'}`).join(' ');
    const noise = [60, -60, 40, -40, 50, -50, 30, -30], wobble = [1, -1, 1, -1, 1, -1, 1, -1];
    const high = (extra) => of('l', runs(noise.map((x) => 300 + x)), extra);
    // The figure itself: differences 1, 3, 5 have the mean 3, the spread 2 and so the error 2 / sqrt(3), at 2 degrees of freedom; seeds only one has are left out.
    const d = pairedDiff({ 1: 11, 2: 13, 3: 15, 9: 1000 }, { 1: 10, 2: 10, 3: 10, 8: -1000 });
    check(d.q === 3 && near(d.se, 2 / Math.sqrt(3), 1e-12) && d.df === 2, 'difference: the mean, the error and the degrees of freedom on the common seeds alone', JSON.stringify(d));
    check(pairedDiff({ 1: 5, 2: 6 }, { 2: 6, 3: 7 }) === null, 'difference: one common seed gives none');
    // Shared error: both move by +-60 from seed to seed, their difference is 2 +- 1 a run.
    let l = high(), b = of('b', runs(noise.map((x, i) => 298 + x + wobble[i]))), set = [b, l], r = E(set);
    check(b.out === 'tied' && b.tiedTo === l && !l.out && r[0].changes.length === 1, 'tie by the difference: an error both share does not keep them apart', outs(set));
    // A value near the winner (`beside`: nearby.mjs) leaves once it cannot be better by more than the width, however far below it may be; any other change is judged as before.
    {
        const below = (extra) => of('n', runs(noise.map((x, i) => 285 + x + 5 * wobble[i])), extra), one = (extra, width) => { const top = high(), v = below(extra), both = [v, top]; return { top, v, both, pools: E(both, width) }; };
        const near1 = one({ beside: {} }, 10), plain = one({}, 10), wide = one({ beside: {} }, 40);
        check(near1.v.out === 'tied' && near1.v.tiedBy === 'noBetter' && near1.v.tiedTo === near1.top && near1.pools[0].changes.map((c) => c.id).join() === 'l', 'nearby value: 15 below, a width of 10: it cannot be better, so it leaves, by a reason of its own', outs(near1.both));
        check(!plain.v.out, 'nearby value: the same change, no nearby value, is judged as before: it stands', outs(plain.both));
        check(wide.v.out === 'tied' && wide.v.tiedBy === 'width', 'nearby value: one within the width on both sides is about as good, as any tied change', wide.v.tiedBy);
        const n1 = R.countsOf(near1.both), n2 = R.countsOf(wide.both);
        check(n1.tied === 0 && n1.dropped === 1 && n2.tied === 1 && n2.dropped === 0, 'nearby value: one that only cannot be better is counted as ruled out, never as about as good', JSON.stringify([n1, n2]));
        R.stampOut(near1.both, { round: 7, stage: 'screen' });
        const w1 = R.changeEntry(near1.v, { goal, n: 1 }).why;
        check(w1.noBetter === true && w1.by.join() === 'l' && w1.round === 7, 'nearby value: its saved reason says so, with the change it was held against', JSON.stringify(w1));
        near1.top.refuted = true;
        const back = R.releaseOut(near1.both);
        check(back.length === 1 && back[0] === near1.v && !near1.v.out, 'nearby value: it comes back when the change it was held against fails its check', outs(near1.both));
        const gone = one({ beside: {} }, 10); gone.top.out = 'beaten'; gone.top.beatenBy = [{}];
        check(R.releaseOut(gone.both).includes(gone.v) && !gone.v.out, 'nearby value: and when that one leaves the race', outs(gone.both));
        const up = (() => { const a = of('a', runs(noise.map((x) => 300 + x))), v = of('v', runs(noise.map((x, i) => 299 + x + 20 * wobble[i])), { beside: {} }), both = [v, a]; E(both, 10); return v; })();
        check(!up.out, 'nearby value: one that could still be better by more than the width stands');
        const other = of('o', runs(noise.map((x, i) => 285 + x + 5 * wobble[i])), { beside: {}, player: 'B' }), mixed = [other, high()];
        E(mixed, 10);
        check(!other.out, 'nearby value: one of another player is never held against the leader', outs(mixed));
    }
    // Their own error: the same two figures, the noise of one turned round: the difference moves by +-120.
    l = high(); b = of('b', runs(noise.map((x) => 298 - x))); set = [b, l]; E(set);
    check(!b.out && !l.out, 'tie by the difference: an error of their own does', outs(set));
    // The difference decides even where the two ranges alone would tie (l 300 +- 3, b 298 +- 3, width 10).
    l = high(); b = of('b', runs(noise.map((x) => 298 - x))); for (const c of [l, b]) c.est.netSe = 1; set = [b, l];
    const alone = [cand('b', 298, 1), cand('l', 300, 1)]; E(alone, 10, { diffOf: null }); E(set);
    check(alone[0].out === 'tied' && !b.out, 'tie by the difference: it replaces the two ranges, it is no second way in', outs(set));
    // The margin is Student's t at the common seeds: the difference 2 +- 1 a run ties within 10 on 8 seeds (t at 7 degrees: 4.5 errors) and not on 2 (236 errors).
    l = of('l', runs([300, 360])); b = of('b', runs([299, 357])); set = [b, l]; E(set);
    check(!b.out, 'tie by the difference: two common seeds need a far smaller spread', outs(set));
    // Too few common seeds (none here): the two ranges are compared as before.
    l = { ...cand('l', 100, 1), values: runs([100, 100]) }; b = { ...cand('b', 98, 1), values: runs([98, 98], 11) }; set = [b, l]; E(set);
    check(b.out === 'tied', 'too few common seeds: the ranges decide, close ones tie', outs(set));
    l = { ...cand('l', 100, 10), values: runs([100, 100]) }; b = { ...cand('b', 98, 10), values: runs([98, 98], 11) }; set = [b, l]; E(set);
    check(!b.out, 'too few common seeds: the ranges decide, wide ones do not tie', outs(set));
    // Both directions: A leads per coin and gains 198 less than B: the difference is far below 0, no tie; 4 less is one.
    const coin = (c, cost) => ({ ...c, cost: { cost } });
    l = coin(high(), 10); b = coin(of('b', runs(noise.map((x, i) => 498 + x + wobble[i]))), 18); set = [b, l]; E(set);
    check(!b.out && !l.out, 'tie by the difference: a change far above A in raw gain is no tie', outs(set));
    l = coin(high(), 10); b = coin(of('b', runs(noise.map((x, i) => 304 + x + wobble[i]))), 11); set = [b, l]; E(set);
    check(b.out === 'tied' && !l.out, 'tie by the difference: one a little above A in raw gain is', outs(set));
    // Exactly the width: no spread, a difference of 10.
    l = high(); b = of('b', runs(noise.map((x) => 290 + x))); set = [b, l]; E(set);
    check(!b.out, 'tie by the difference: exactly the tie width does not tie', outs(set));
    // One of three not tied keeps the pool going, and A leaving brings a tied one back.
    l = high(); b = of('b', runs(noise.map((x, i) => 298 + x + wobble[i]))); const far = of('far', runs(noise.map((x, i) => 280 + x + wobble[i]))); set = [b, far, l]; r = E(set);
    check(set.every((c) => !c.out) && r[0].changes.length === 3, 'tie by the difference: one of three not tied keeps the pool going', outs(set));
    l = high(); set = [b, l]; E(set); const was = b.out; l.refuted = true; r = E(set);
    check(was === 'tied' && !b.out && r[0].changes[0] === b, 'tie by the difference: a tied change comes back when A is refuted', outs(set));
    b = of('b', runs(noise.map((x, i) => 298 + x + wobble[i])), { player: 'B' }); l = high(); set = [b, l]; R.eliminate(set, { goal, mult: 3, ties: new Map([['A', 10], ['B', 10]]), diffOf });
    check(!b.out, 'tie by the difference: never between two players', outs(set));
    // The rounds to go. By hand: a margin of 30 after 10 rounds fits into the room 15 - 5 = 10 after 10 * (9 - 1) = 80 more.
    check(R.roundsToTie({ gap: 5, half: 30 }, 15, 10) === 80 && R.roundsToTie({ gap: 5, half: 5 }, 15, 10) === 1 && R.roundsToTie({ gap: 15, half: 1 }, 15, 10) === null && R.roundsToTie({ gap: 5, half: 1000 }, 15, 10) === null, 'projection: the rounds until a tie; a gap as wide as the width, or more than 999 rounds, gives none');
    const P = (...changes) => [{ changes }], sep = (pools, opts = {}) => R.nearestSeparation(pools, { goal, mult: 3, rounds: 8, ties: new Map([['A', 10]]), diffOf, ...opts });
    // l and b: the difference 2 +- 4 on alternating seeds, 4.5 errors of 4 * sqrt(8 / 7) / sqrt(8): a margin of about 6.9, room 8 at a width of 10 (tied, 1 round), room 4 at 6.
    l = high(); b = of('b', runs(noise.map((x, i) => 298 + x + 4 * wobble[i])));
    const half = R.cutMult(3, 7) * 4 * Math.sqrt(8 / 7) / Math.sqrt(8), n = Math.ceil(8 * ((half / 4) ** 2 - 1)), got = sep(P(l, b), { ties: new Map([['A', 6]]) });
    check(got.tie === true && got.rounds === n && n > 1, 'projection: two close changes end as a tie, in the rounds their difference needs', JSON.stringify([got, n]));
    check(!sep(P(l, b), { ties: new Map() }).tie, 'projection: with no tie width only the rounds to separate them are told');
    check(!sep(P(l, b, of('far', runs(noise.map((x) => 250 + x)))), { ties: new Map([['A', 6]]) }).tie, 'projection: three standing, one too far for a tie: no tie is promised');
    // (ends that separate first: 100 +- 10 and 80 +- 10 at 3 errors need 8 * 8 = 64 rounds or fewer; the difference, 20, is over the width)
    check(sep([{ changes: [cand('c1', 100, 10), cand('c2', 80, 10)] }], { diffOf: null }).rounds === 64, 'projection: two changes further apart than the width are told apart as before');
}
// A knocked-out change comes back when the change that knocked it out leaves the race: by the
// bar, by the payback limit or beaten by a third one; only when no other change that had put it out still stands; along the chain; never what the current setup beats.
{
    const E = (cands, bars = new Map([['A', 10]]), extra = {}) => R.eliminate(cands, { goal, mult: 3, bars, ties: bars, ...extra });
    const ids = (p) => p.changes.map((c) => c.id).join();
    const est = (q, se) => ({ net: q, netSe: se, gain: q, se, accepted: q > 2 * se });
    const outs = (list) => list.map((c) => `${c.id}:${c.out ?? '-'}`).join(' ');
    // The paid pool compares per coin: cheap (40 +- 6 for 10: 3.4..4.6 per coin) beats big (500 +- 30 for 1000: 0.47..0.53 per coin), which gains far more.
    const pair = (big = {}) => { const cheap = cand('cheap', 40, 2, 10), b = cand('big', 500, 10, 1000, big); return [cheap, b]; };
    let [cheap, big] = pair(), set = [cheap, big], r = E(set);
    check(big.out === 'beaten' && !cheap.out && ids(r[0]) === 'cheap', 'comes back (setup): a cheap change leading per coin puts out the one with the far bigger gain', outs(set));
    big.status = 'paused'; cheap.est = est(2, 1); r = E(set);
    check(cheap.out === 'bar' && !big.out && ids(r[0]) === 'big' && r[0].noChange === false, 'comes back: the cheap leader falls under the bar, the change only it had put out stands again and is the last candidate (today the pool ended empty)', outs(set));
    check(big.status === undefined && !big.beatenBy, 'comes back: a returning change is in contention again, its record of who put it out cleared', String(big.status));
    // The payback limit: cheap's gain falls to 0.5 +- 0.1 (10 / 0.8 = 12.5 days at best, limit 12); big pays back in 1000 / 530 days.
    [cheap, big] = pair(); set = [cheap, big]; E(set, new Map(), { payLimit: 12 });
    const first = big.out;
    cheap.est = est(0.5, 0.1); r = E(set, new Map(), { payLimit: 12 });
    check(first === 'beaten' && cheap.out === 'payback' && !big.out && ids(r[0]) === 'big', 'comes back: the leader goes over the payback limit', outs(set));
    // Beaten by a third change: a (100 +- 3) puts out x (90 +- 3: 93 < 97) ; m (100 +- 30: 70..130) stands. a falls to 60 +- 3 and m closes to 91 +- 3 (88..94): a is
    // beaten by m, x (87..93) reaches m's lower end 88 and stands again.
    const bars0 = new Map();
    let a = cand('a', 100, 1), x = cand('x', 90, 1), m = cand('m', 100, 10);
    set = [a, x, m]; E(set, bars0);
    const second = [x.out, m.out].join();
    a.est = est(60, 1); m.est = est(91, 1); r = E(set, bars0);
    check(second === 'beaten,' && a.out === 'beaten' && !x.out && !m.out && ids(r[0]) === 'x,m', 'comes back: the leader is beaten by a third change that does not beat the returning one', outs(set));
    // The same, the third change beats both: x is judged again and goes back out, put out by the third one now.
    a = cand('a', 100, 1); x = cand('x', 90, 1); m = cand('m', 100, 10); set = [a, x, m]; E(set, bars0);
    a.est = est(60, 1); m.est = est(120, 1); r = E(set, bars0);
    check(a.out === 'beaten' && x.out === 'beaten' && x.beatenBy?.length === 1 && x.beatenBy[0] === m && ids(r[0]) === 'm', 'judged again: a change the third one beats too stays out', outs(set));
    m.est = est(5, 1); r = E(set, new Map([['A', 10]]));
    check(m.out === 'bar' && a.out === 'beaten' && !x.out && ids(r[0]) === 'x', 'chain: the third one falls under the bar, both are judged again without it', outs(set));
    // Two had put it out: one leaves, the other still stands (its range has moved): it stays out until that one leaves too.
    let b1 = cand('b1', 100, 1), b2 = cand('b2', 100, 1);
    x = cand('x', 90, 1); set = [b1, b2, x]; E(set, bars0);
    b1.est = est(2, 1); b2.est = est(92, 1); r = E(set);
    check(b1.out === 'bar' && !b2.out && x.out === 'beaten' && ids(r[0]) === 'b2', 'stays out: another change that had put it out still stands', outs(set));
    b2.est = est(2, 1); r = E(set);
    check(b2.out === 'bar' && !x.out && ids(r[0]) === 'x', 'comes back: the last change that had put it out leaves', outs(set));
    // The chain: top puts out mid in one round, mid (not top, whose range is wide) had put out low before; top leaves: mid comes back, low stays out (mid stands
    // and beats it); then mid falls under a raised bar: low comes back with it.
    let top = cand('top', 100, 20), mid = cand('mid', 80, 1), low = cand('low', 60, 1);
    set = [low, mid, top]; E(set, bars0);
    const third = outs(set);
    top.est = est(100, 1); E(set, bars0);
    const fourth = outs(set);
    top.est = est(2, 1); r = E(set);
    check(third === 'low:beaten mid:- top:-' && fourth === 'low:beaten mid:beaten top:-' && ids(r[0]) === 'mid' && low.out === 'beaten', 'chain: the leader leaves, the one it had put out returns and still holds out the one it had put out itself', `${third} | ${fourth} | ${outs(set)}`);
    mid.est = est(2, 1); r = E(set);
    check(mid.out === 'bar' && !low.out && ids(r[0]) === 'low', 'chain: the returned one leaves, the one it had put out returns', outs(set));
    // The chain in one round: the leader and the returning one both go under the bar (the bar has risen since), the one below both stands again at once.
    top = cand('top', 100, 1, 10); mid = cand('mid', 12, 0.5, 2); low = cand('low', 200, 1, 100);
    set = [low, mid, top]; E(set);
    const fifth = outs(set);
    top.est = est(2, 1); r = E(set, new Map([['A', 20]]));
    check(fifth === 'low:beaten mid:beaten top:-' && top.out === 'bar' && mid.out === 'bar' && !low.out && ids(r[0]) === 'low', 'chain in one round: the leader and the returning one go out, the one only they had put out stands', `${fifth} | ${outs(set)}`);
    // What the current setup beats never comes back.
    const neg = cand('neg', -50, 1);
    a = cand('a', 100, 1); set = [a, neg]; E(set, bars0); a.est = est(2, 1); r = E(set);
    check(a.out === 'bar' && neg.out === 'beaten' && ids(r[0]) === '' && r[0].noChange === true, 'stays out: a change the current setup beats', outs(set));
}
// The projection: the rounds needed for the sum of the top two margins to fall under the gap between the means, margins shrinking as 1/sqrt(rounds).
{
    const m = (mean, margin) => ({ mean, margin });
    check(R.roundsToSeparate(m(100, 30), m(80, 30), 10) === 80, 'projection: margins 30 + 30 over a gap 20 after 10 rounds need 80 more (10 * (9 - 1))');
    check(R.roundsToSeparate(m(100, 10), m(80, 8), 10) === 1, 'projection: already apart (sum 18 under the gap 20) is 1 round (the elimination takes it)');
    check(R.roundsToSeparate(m(100, 10.2), m(80, 10), 10) === 1, 'projection: just over (sum 20.2, gap 20) is at least 1 round');
    check(R.roundsToSeparate(m(100, 30), m(100, 30), 10) === null && R.roundsToSeparate(m(100, 30), m(100.0000001, 30), 10) === null, 'projection: no gap between the means cannot be told (shown as more than 999)');
    check(R.roundsToSeparate(m(100, 30), m(99, 30), 10) === null, 'projection: above 999 rounds (10 * (3600 - 1)) cannot be shown as a number');
    check(R.roundsToSeparate(m(100, 30), m(80, 30), 0) === null && R.roundsToSeparate(m(100, 0), m(80, 0), 10) === null, 'projection: no rounds so far or no margins cannot be told');
    // The pool nearest to ending: pools with two or three changes; the smallest number wins; a pool that cannot be told counts as far.
    const P = (...cs) => ({ changes: cs });
    const near = (pools, rounds = 10) => R.nearestSeparation(pools, { goal, mult: 3, rounds });
    const far = P(cand('f1', 100, 10), cand('f2', 99, 10)), close = P(cand('c1', 100, 10), cand('c2', 80, 10)), same = P(cand('s1', 100, 10), cand('s2', 100, 10)), four = P(cand('q1', 100, 10), cand('q2', 80, 10), cand('q3', 70, 10), cand('q4', 60, 10)), one = P(cand('o1', 100, 10));
    check(near([far, close])?.rounds === 80, 'nearest: the pool needing the fewest rounds wins (margins 30 + 30 over a gap 20 at 10 rounds: 80)', JSON.stringify(near([far, close])));
    check(near([same, close])?.rounds === 80 && near([same])?.rounds === null && near([far])?.rounds === null, 'nearest: a pool that cannot be told counts as far; alone it shows as more than 999');
    check(near([four, one]) === null && near([]) === null, 'nearest: a pool of four or more, or one change alone, takes no part; none gives null');
    check(near([P(cand('a', 100, 10), cand('b', 80, 10), cand('c', 85, 10))])?.rounds === 150, 'nearest: three standing use the top two by mean (100 and 85: margins 60 over a gap 15 at 10 rounds: 150)');
}

// The run limit (eliminate, stopNear): a change still standing after `nearRuns` runs with its range on both sides of its player's bar stops being measured ('near').
{
    const runs = (k) => Array.from({ length: k }, (_, i) => i + 1), at = (id, q, se, k, extra = {}) => { const c = cand(id, q, se, 0, extra); c.est.seeds = runs(k); return c; };
    const E = (list, extra = {}) => R.eliminate(list, { goal, mult: 3, bars: new Map([['A', 10]]), ties: new Map(), nearRuns: 8, ...extra });
    // 12 +- 3 is 9 to 15: on both sides of a bar of 10.
    let c = at('c', 12, 1, 8), r = E([c]);
    check(c.out === 'near' && r[0].changes.length === 0 && r[0].noChange === true, 'run limit: after 8 runs with the range on both sides of the bar it stops, and the pool ends with no change', JSON.stringify([c.out, r[0].noChange]));
    c = at('c', 12, 1, 7); E([c]); check(!c.out, 'run limit: 7 runs, still measured');
    c = at('c', 12, 1, 8); E([c], { nearRuns: 0 }); check(!c.out, 'run limit: 0 is no limit');
    c = at('c', 13, 1, 8); E([c]); check(!c.out, 'run limit: a range from exactly the bar up (10 to 16) is a clear gain and goes on');
    c = at('c', 7, 1, 8); E([c]); check(c.out === 'near', 'run limit: a range up to exactly the bar (4 to 10) is still undecided');
    c = at('c', 6.9, 1, 8); E([c]); check(c.out === 'bar', 'run limit: a range wholly under the bar is ruled out, not undecided');
    c = at('c', 12, 1, 8, { player: 'Z' }); E([c]); check(!c.out, 'run limit: a player with no bar has none');
    // Another change's worst case above its best case comes first: it is ruled out, not undecided.
    let s = [at('w', 100, 1, 8), at('c', 12, 1, 8)]; E(s);
    check(s[1].out === 'beaten' && !s[0].out, 'run limit: a change another one beats is ruled out, whatever its runs', s.map((x) => x.out).join());
    // A paid pool ranks per coin: cheap (12 +- 3 for 1 coin, 9 to 15 a coin) beats dear (200 +- 3 for 100 coins, 2 a coin); cheap stops at the run limit, so dear comes back and stands.
    s = [at('cheap', 12, 1, 8), at('dear', 200, 1, 3)]; s[0].cost = { cost: 1 }; s[1].cost = { cost: 100 };
    E(s, { nearRuns: 0 }); const beaten = s[1].out === 'beaten';
    r = E(s);
    check(beaten && s[0].out === 'near' && !s[1].out && r[0].changes.map((x) => x.id).join() === 'dear' && r[0].noChange === false, 'run limit: a change that stops has left the race, so what only it had beaten comes back in the same round', s.map((x) => x.out).join());
    // It never comes back by itself, nor when a winner's check fails; and it is counted apart.
    s = [at('w', 100, 1, 8), at('c', 12, 1, 8), at('b', 80, 1, 8)]; s[1].out = 'near'; E(s); s[0].refuted = true;
    const back = R.reopen(s, s[0], { goal, mult: 3, bars: new Map([['A', 10]]), ties: new Map(), nearRuns: 8 }), n = R.countsOf(s);
    check(back.map((x) => x.id).join() === 'b' && s[1].out === 'near', 'run limit: a failed winner brings back what it had beaten, not a change that had stopped', back.map((x) => x.id).join());
    check(n.near === 1 && n.dropped === 1 && n.contending === 1 && n.paused === 0, 'run limit: counted apart, neither ruled out nor in the running', JSON.stringify(n));
    R.stampOut(s, { round: 7, stage: 'screen', bars: new Map([['A', 10]]), barPct: 0.12 });
    const e = R.changeEntry({ desc: 'c', kind: 'house', ...s[1], est: { ...s[1].est, gain: 12, se: 1 } }, { goal, n: 1 });
    check(e.state === 'near' && e.why.out === 'near' && e.why.runs === 8 && e.why.bar === 10 && e.why.pct === 0.12 && e.why.round === 7, 'run limit: the saved entry says so, with the bar, its share and the runs', JSON.stringify([e.state, e.why]));
}

// The bar of each player (buyer.mjs barsFrom, the function core.mjs and a script on saved runs both use): 1% of his own loot-per-user-minus-supplies mean.
{
    const B = await import(pathToFileURL(path.join(root, 'tools/whatif/buyer.mjs')).href);
    const cp = (profit, cons, a, b) => ({ party: { profitAfterTaxPerDay: profit, consumablesPerDay: cons }, players: { A: { consumablesPerDay: a }, B: { consumablesPerDay: b } } });
    const cps = [cp(900, 100, 10, 30), cp(1100, 100, 30, 10)], bars = B.barsFrom(cps, { players: ['A', 'B'], n: 2, goal: 'profit', metric: null, fraction: 0.01 });
    // loot 1000 and 1200, mean 1100, per user 550; A's supplies mean 20: 530; B's 20: 530; 1% = 5.3
    check(near(bars.get('A'), 5.3, 1e-9) && near(bars.get('B'), 5.3, 1e-9), 'barsFrom: 1% of the loot per user minus his own supplies, the mean over the checkpoints', [...bars].join(' '));
    const bx = B.barsFrom([{ party: { expPerHour: 200 } }, { party: { expPerHour: 400 } }], { players: ['A'], n: 2, goal: 'exp', metric: (c) => c.party.expPerHour, fraction: 0.01 });
    check(near(bx.get('A'), 3, 1e-9), 'barsFrom: on another goal the party figure');
    check(B.barsFrom([], { players: ['A'], n: 2, goal: 'profit', fraction: 0.01 }).size === 0, 'barsFrom: no checkpoints, no bars');
}

// Accept together (design: accept together, sections 1, 2 and 4): togetherOf on eliminate()'s pools, the slot rule, the "cannot decide" pair test, the budget groups.
{
    const T = { goal: 'profit', mult: 3, rounds: 10 };
    const pc = (id, q, se, cost, groups, extra = {}) => cand(id, q, se, cost, { groups, ...extra });
    const pools = (...lists) => lists.map((changes, i) => ({ key: 'k' + i, changes, noChange: false }));
    const all = () => true, ids = (r) => r && r.set.map((c) => c.id).join(',');
    const a = pc('a', 100, 30, 10, ['A:legs']), b = pc('b', 95, 30, 10, ['A:feet']);
    check(ids(R.togetherOf(pools([a, b]), { ...T, clear: all })) === 'a,b', 'together: two clear changes the race cannot separate soon are one set');
    check(R.togetherOf(pools([a, b]), { ...T, clear: (c) => c !== b }) === null, 'together: one standing change not clear gives no set');
    check(R.togetherOf(pools([a]), { ...T, clear: all }) === null && R.togetherOf(pools([a], []), { ...T, clear: all }) === null, 'together: a lone standing change is the lock\'s, not a set (a pool with none standing is settled)');
    const soon = pc('s', 55, 10, 10, ['A:head']), a2 = pc('a2', 100, 10, 10, ['A:legs']), c2 = pc('c2', 98, 10, 10, ['A:hands']);
    check(R.togetherOf(pools([a2, c2, soon]), { ...T, clear: all }) === null, 'together: a pair about to separate (n <= rounds run) gives no set');
    check(ids(R.togetherOf(pools([a2, c2]), { ...T, clear: all })) === 'a2,c2', 'together: once that change drops, the rest are the set');
    const big = pc('big', 100, 10, 10, ['A:legs']), small = pc('small', 30, 10, 10, ['A:feet']);
    check(R.togetherOf(pools([big, small]), { ...T, clear: all }) === null, 'together: a large and a small gain that separate soon give no set (raced as today)');
    const lv = (lvl) => () => null;
    const l7 = pc('l7', 120, 30, 10, ['A:legs'], { lvl: 7 }), l10 = pc('l10', 90, 30, 30, ['A:legs'], { lvl: 10 }), f8 = pc('f8', 95, 30, 10, ['A:feet'], { lvl: 8 });
    const levelOf = (c) => (c.lvl ? { item: c.groups[0], level: c.lvl } : null);
    const r1 = R.togetherOf(pools([l7, l10, f8]), { ...T, clear: all, levelOf });
    check(ids(r1) === 'f8,l10' && r1.slotLosers.map((c) => c.id).join() === 'l7', 'together: two levels of one item in one slot take the higher level at once', ids(r1));
    const i1 = pc('i1', 100, 30, 10, ['A:legs']), i2 = pc('i2', 150, 30, 30, ['A:legs']), o = pc('o', 95, 30, 10, ['A:feet']);
    const r2 = R.togetherOf(pools([i1, i2, o]), { ...T, clear: all, levelOf });
    check(ids(r2) === 'i2,o', 'together: two items for one slot take the larger estimate (not the better per coin) at once', ids(r2));
    check(ids(R.togetherOf(pools([i1, i2]), { ...T, clear: all })) === 'i2', 'together: the slot rule leaving one change gives a set of one (its pick)');
    const e1 = pc('e1', 100, 1, 10, ['A:legs']), e2 = pc('e2', 100, 1, 10, ['A:feet']);
    check(ids(R.togetherOf(pools([e1, e2]), { ...T, clear: all })) === 'e1,e2', 'together: equal means count as cannot decide');
    const fr = pc('fr', 100, 1, 0, ['A:food0']), pd = pc('pd', 10, 1, 10, ['A:legs']);
    check(ids(R.togetherOf(pools([fr], [pd]), { ...T, clear: all })) === 'fr,pd', 'together: a free and a paid change (two pools) never separate, so they count as cannot decide');
    const trig = { ...b, kind: 'trigger' }, two = R.togetherOf(pools([a, { ...trig, player: 'other' }]), { ...T, clear: all });
    check(R.togetherOf(pools([a, trig]), { ...T, clear: all }) === null, 'together: a standing trigger change is never in a set; of one player, the race goes on (the tie rule ends it)');
    check(two?.barred === true && R.togetherOf(pools([a, { ...trig, player: 'other' }]), { ...T, clear: (c) => c.kind !== 'trigger' }) === null && R.togetherOf(pools([big, { ...small, kind: 'trigger', player: 'other' }]), { ...T, clear: all }) === null, 'together: a trigger change and another player\'s change that cannot be separated come back barred (the better goes first), not while one is unclear or they still separate');
    const bar = (x, y, extra = {}) => R.togetherOf(pools([x, y]), { ...T, clear: all, failed: new Set([R.setKey([x, y])]), ...extra });
    check(bar(a, b)?.barred === true && !R.togetherOf(pools([a, b]), { ...T, clear: all }).barred, 'together: a set whose check failed in this race comes back barred (the race takes its best change alone), a new one does not');
    check(bar(e1, e2)?.barred === true && bar(e2, e1)?.barred === true, 'together: two equal changes whose set failed are barred in either order (they never separate, so the race must end)');
    check(bar(a, b, { clear: (c) => c !== b }) === null && R.togetherOf(pools([big, small]), { ...T, clear: all, failed: new Set([R.setKey([big, small])]) }) === null, 'together: a barred set ends nothing while a change is not clear, or while the race can still separate them');

    const gc = (id, player, cost, g) => ({ id, player, cost: { cost }, g });
    const gainOf = (c) => c.g, names = (gs) => gs.map((x) => x.map((c) => c.id).join('+')).join(' | ');
    const A1 = gc('a1', 'A', 60, 10), A2 = gc('a2', 'A', 50, 8), A3 = gc('a3', 'A', 30, 3), B1 = gc('b1', 'B', 40, 5), B2 = gc('b2', 'B', 35, 4);
    check(R.budgetGroups([A1, A2, B1], { left: () => 1000, gainOf }).length === 0, 'groups: none when every member fits');
    check(names(R.budgetGroups([A1, A2, A3, B1], { left: (p) => (p === 'A' ? 100 : 1000), gainOf })) === 'a1+a3+b1 | a2+a3+b1', 'groups: a short player\'s maximal fitting subsets, the others\' members in every group, by total gain');
    check(names(R.budgetGroups([A1, A2, A3, B1, B2], { left: (p) => (p === 'A' ? 100 : 50), gainOf })) === 'a1+a3+b1 | a1+a3+b2 | a2+a3+b1 | a2+a3+b2', 'groups: two players short give the products of their subsets');
    const P = [40, 41, 42, 43, 44].map((x) => gc('p' + x, 'A', x, x)); // gain = cost: no pair dominates another; 10 maximal pairs
    check(R.budgetGroups(P, { left: () => 100, gainOf }).length === 4, 'groups: cut at 4');
    const D1 = gc('d1', 'A', 60, 10), D2 = gc('d2', 'A', 70, 5);
    {
        // More changes standing than leaders: the next ones are read only once the leaders are clear, at most K of them, the best first, those without a verdict.
        const five = ['v', 'w', 'x', 'y', 'z'].map((id) => ({ id })), rank = (p, q) => (p.id < q.id ? -1 : 1), pool = [{ changes: [five[4], five[1], five[0]] }, { changes: [five[3], five[2]] }], lead = [five[0]];
        const next = (o) => R.readNext(pool, lead, { K: 2, clear: () => true, open: () => true, rank, ...o }).map((c) => c.id).join();
        check(next({}) === 'w,x' && next({ open: (c) => c.id !== 'w' }) === 'x,y' && next({ K: 9 }) === 'w,x,y,z', 'read next: once the leaders are clear, the next K by rank over every pool, without those that have a verdict');
        check(next({ clear: () => false }) === '' && R.readNext(pool, five, { K: 2, clear: () => true, open: () => true, rank }).length === 0 && R.readNext(pool, [...lead, { id: 'gone' }], { K: 1, clear: (c) => c.id !== 'gone', open: () => true, rank }).length === 1, 'read next: none while a standing leader is not clear or nothing stands outside the leaders; a leader that no longer stands holds nothing up');
        const many = Array.from({ length: 40 }, (_, j) => gc('m' + String(j).padStart(2, '0'), 'A', j < 2 ? 0 : 50, j < 2 ? 1 : 100 - j)), g = R.budgetGroups(many, { left: () => 100, gainOf });
        check(names(g.slice(0, 1)) === 'm00+m01+m02+m03' && g.every((x) => x.length === 4), 'groups: 40 members of a short player: the free ones in every group, and the best pair that fits first');
    }
    check(names(R.budgetGroups([D1, D2], { left: () => 100, gainOf })) === 'd1', 'groups: a dominated group (less gain, more cost) falls out, the other wins without a race');
}

console.log(fails ? `${fails} FAILED` : 'all passed');
// The pools follow the party's own order, not A to Z: party Zed, Amy, Bob; within a player the free pool before the paid one.
{
    const party = ['Zed', 'Amy', 'Bob'];
    const mine = ['Bob', 'Amy', 'Zed', 'Amy'].flatMap((p, i) => [cand(p + 'f' + i, 5, 1, 0, { player: p }), cand(p + 'p' + i, 5, 1, 100, { player: p })]);
    const c = R.contention(mine, { K: 2, mult: 3, goal, byPlayer: true, rank, order: party });
    check(JSON.stringify(c.pools.map((p) => p.key)) === JSON.stringify(['Zed:free', 'Zed:paid', 'Amy:free', 'Amy:paid', 'Bob:free', 'Bob:paid']), 'party order: pools come out Zed, Amy, Bob (free before paid), not A to Z', c.pools.map((p) => p.key).join());
    const none = R.contention(mine, { K: 2, mult: 3, goal, byPlayer: true, rank });
    check(none.pools.map((p) => p.key)[0] === 'Amy:free', 'party order: with no order given the keys fall back to A to Z (a caller always passes the party)', none.pools.map((p) => p.key).join());
    const sorted = [['Bob:free'], ['Zed:paid'], ['Amy:free'], ['Zed:free']].sort(R.poolSorter(party)).map((x) => x[0]);
    check(sorted.join() === 'Zed:free,Zed:paid,Amy:free,Bob:free', 'party order: poolSorter is the one comparator (the first look uses it too)', sorted.join());
}

// "Accept current winner": which leader each pool without a lock would take (acceptTakes), then the pick check decides (firstConfirmed, sure.mjs).
{
    const S = await import(pathToFileURL(path.join(root, 'tools/whatif/sure.mjs')).href);
    const L = (id, player, gain, extra = {}) => ({ id, player, gain, ...extra });
    const gainOf = (c) => c.gain, cmp = (a, b) => b.gain - a.gain;
    const live = [L('a1', 'A', 3), L('a2', 'A', 9), L('b1', 'B', -2), L('b2', 'B', 0), L('c1', 'C', 5, { timeOnly: true })];
    const t1 = R.acceptTakes(live, gainOf, { byPlayer: true, players: ['A', 'B', 'C'], locked: new Map(), cmp });
    check(t1.size === 1 && t1.get('A').id === 'a2', 'accept: a player with a positive leader takes his best; one whose leaders are all at or below 0, or time-only, takes none', [...t1.keys()].join());
    const t2 = R.acceptTakes(live, gainOf, { byPlayer: true, players: ['A', 'B', 'C'], locked: new Map([['A', live[0]]]), cmp });
    check(t2.size === 0, 'accept: a pool that already locked keeps its pick (it is not in the takes)');
    const t3 = R.acceptTakes(live, gainOf, { byPlayer: false, players: [], locked: new Map(), cmp });
    check(t3.size === 1 && t3.get('*').id === 'a2', 'accept: a stage with one pool takes the best positive leader under the key *');
    check(R.acceptTakes(live, gainOf, { byPlayer: false, players: [], locked: new Map([['*', live[0]]]), cmp }).size === 0, 'accept: a stage whose single pool locked takes nothing');
    check(R.acceptTakes([L('x', 'A', -1), L('y', 'A', 0)], gainOf, { byPlayer: false, players: [], locked: new Map(), cmp }).size === 0, 'accept: no leader with a gain above 0 (no change leads): nothing is taken, so the window shows only Skip');
    check(R.acceptTakes([L('x', 'A', null), L('y', 'A', NaN)], gainOf, { byPlayer: true, players: ['A'], locked: new Map(), cmp }).size === 0, 'accept: a leader with no reading yet (no gain figure) is never taken');
    // Accept with the elimination rule: a candidate that is out is never taken, even with the better mean; the one still in is.
    const withOut = [L('o1', 'A', 9, { out: 'bar' }), L('o2', 'A', 4)];
    const t4 = R.acceptTakes(withOut, gainOf, { byPlayer: true, players: ['A'], locked: new Map(), cmp });
    check(t4.size === 1 && t4.get('A').id === 'o2', 'accept: of two positive leaders the one that is out (higher mean) is skipped and the one still in is taken');
    check(R.acceptTakes([L('o3', 'A', 9, { out: 'payback' }), L('o4', 'A', 5, { out: 'beaten' })], gainOf, { byPlayer: true, players: ['A'], locked: new Map(), cmp }).size === 0, 'accept: every positive leader out (bar, payback, beaten): nothing is taken');
    // The taken leader goes through the same pick check as any lock: one that fails it is not chosen.
    const z = 2.5;
    const fresh = (accepted, v, se) => ({ accepted, buyerNet: v, buyerNetSe: se, gain: v, se });
    const pass = await S.checkPick(async () => fresh(true, 10, 2), { z, goal: 'profit', cost: 0 });
    const loss = await S.checkPick(async () => fresh(false, -3, 2), { z, goal: 'profit', cost: 0 });
    const out = await S.firstConfirmed([live[1]], async () => loss);
    check(pass.passed === true && loss.passed === false && out.best === null && out.failed.length === 1, 'accept: a taken leader that fails the fresh-run check is not chosen (best null, listed as failed): that pool ends as no change');
    const ok = await S.firstConfirmed([live[1]], async () => pass);
    check(ok.best === live[1], 'accept: a taken leader that passes the fresh-run check is chosen');
}

// The window's figure rule, shared with the core (src/whatif/figure.mjs): Accept is offered only for a leader whose figure is shown as a figure.
{
    const F = await import(pathToFileURL(path.join(root, 'src/whatif/figure.mjs')).href);
    check(F.showsFigure({ status: 'ok', readingSeeds: 4 }) === true && F.showsFigure({ status: 'ok', readingSeeds: 20 }) === true, 'showsFigure: four or more seeds and a clear range is shown');
    check(F.showsFigure({ status: 'ok', readingSeeds: 3 }) === false && F.showsFigure({ status: 'ok', readingSeeds: 2 }) === false, 'showsFigure: under four seeds is not offered');
    check(F.showsFigure({ status: 'zero', readingSeeds: 20 }) === false, 'showsFigure: a range that reaches 0 (written as ≈ 0) is not shown');
    check(F.showsFigure({ status: 'ok', readingSeeds: 20, tooFew: true }) === false, 'showsFigure: a row flagged too few is not shown');
    check(F.showsFigure({ status: 'first', seeds: 6 }) === true && F.showsFigure({ status: 'first', seeds: 3 }) === false, 'showsFigure: a first-look row counts its own seeds');
    check(F.showsFigure({ status: 'contending', own: true, seeds: 30, readingSeeds: 2 }) === false, 'showsFigure: the race\'s own figure, standing in for fresh runs, is never offered to Accept, however many runs it has');
    check(F.hasFigure({ status: 'first', seeds: 1 }) && F.isRough({ status: 'first', seeds: 1 }) && !F.isRough({ status: 'first', seeds: 4 }) && !F.hasFigure({ status: 'waiting', seeds: 0, readingSeeds: 0, tooFew: true }), 'hasFigure, isRough: a figure from its first run, rough under four, none with no run');
    check(!F.isRough({ status: 'near', seeds: 8, readingSeeds: 0 }) && F.hasFigure({ status: 'near', seeds: 8, readingSeeds: 0 }) && F.hasFigure({ status: 'ok' }), 'hasFigure: a change stopped at the run limit counts its search runs; an older row with no count is drawn');
}

// Why each change went out (result.changes): stampOut keeps the round, the stage and what it was measured against when a change goes out, and drops it when
// the change comes back; changeEntry is the one saved entry of a change (its latest figure with the 99 % half-width, its state and its reason).
{
    const seeds16 = Array.from({ length: 16 }, (_, i) => i + 1);
    const mk = (id, player, q, se, cost = 0) => ({ id, desc: id, kind: 'house', player, cost: { cost }, monotone: false, est: { net: q, netSe: se, gain: q * 2, se: se * 2, seeds: seeds16, score: cost > 0 ? q / cost : q }, k: 16 });
    const bar = mk('bar', 'A', 2, 1), pay = mk('pay', 'B', 2, 1, 1000), x = mk('x', 'C', 100, 1), y = mk('y', 'C', 10, 1), ta = mk('ta', 'D', 100, 5), tb = mk('tb', 'D', 95, 5);
    const all = [bar, pay, x, y, ta, tb], bars = new Map([['A', 10], ['D', 50]]), opts = { goal, mult: 3, byPlayer: true, bars, ties: bars, payLimit: 100 };
    R.eliminate(all, opts);
    R.stampOut(all, { round: 4, stage: 'screen', bars, barPct: 0.12, payLimit: 100 });
    const e = (c) => R.changeEntry(c, { goal, n: 2, coverage: 0.99 });
    check(e(bar).state === 'out' && e(bar).why?.out === 'bar' && e(bar).why.bar === 10 && e(bar).why.pct === 0.12 && e(bar).why.round === 4 && e(bar).why.stage === 'screen', 'out reason: under the bar, with the bar, the share it is, the round and the stage', JSON.stringify(e(bar).why));
    check(e(pay).why?.out === 'payback' && e(pay).why.payLimit === 100, 'out reason: over the payback limit, with the limit', JSON.stringify(e(pay).why));
    check(e(y).why?.out === 'beaten' && JSON.stringify(e(y).why.by) === '["x"]', 'out reason: beaten, with the change that beat it', JSON.stringify(e(y).why));
    check(e(tb).why?.out === 'tied' && JSON.stringify(e(tb).why.by) === '["ta"]', 'out reason: tied, with the change it is tied to', JSON.stringify(e(tb).why));
    check(e(x).state === 'contending' && e(x).why === null, 'a change still standing has no reason');
    const m = R.tMult(0.99, 15);
    check(near(e(y).buyer.v, 10, 1e-12) && near(e(y).buyer.pm, m * 1, 1e-9) && near(e(y).party.v, 10, 1e-12) && near(e(y).party.pm, m * 1, 1e-9) && e(y).seeds === 16, 'entry: the buyer\'s net and the party gain per user, each with its 99 % half-width (t at seeds - 1)', JSON.stringify(e(y)));
    check(near(e(pay).payback.v, 500, 1e-9) && near(e(pay).payback.lo, 1000 / (2 + m), 1e-9) && e(pay).payback.hi === null, 'entry: payback = cost / net, its best case from the high end, never when the low end is at or under 0', JSON.stringify(e(pay).payback));
    // The half-width is t at the estimate's own df (diffStat: Welch on the same-seed error, TODO row 169; netDf for the buyer's net), not at seeds - 1.
    const yd = e({ ...y, est: { ...y.est, df: 6, netDf: 4 } });
    check(near(yd.party.pm, R.tMult(0.99, 6) * 1, 1e-9) && near(yd.buyer.pm, R.tMult(0.99, 4) * 1, 1e-9), 'entry: the 99 % half-width is t at the estimate\'s df (party) and netDf (buyer)', JSON.stringify(yd));
    check(R.changeEntry({ ...x, refuted: true }, { goal, n: 2 }).state === 'refuted' && R.changeEntry(x, { goal, n: 2, leaders: new Set([x]) }).state === 'leader', 'entry: refuted and leader states');
    // y comes back once x has left (refuted): its reason goes.
    x.refuted = true; R.eliminate(all, opts); R.stampOut(all, { round: 5, stage: 'screen', bars, payLimit: 100 });
    check(!y.out && e(y).why === null && !('outAt' in y), 'a change that comes back loses its reason', JSON.stringify(e(y).why));
    check(e(bar).why.round === 4, 'a change still out keeps the round it went out in');
}

process.exit(fails ? 1 : 0);
