// The pure part of the what-if search that keeps refining (design: the round driver in core.mjs). No I/O, no clock, no globals.
//
// A candidate here is { cost: { cost }, monotone, player, est } where est is estimate()'s result: { net, netSe } on the profit goal,
// { gain, se } on another. The ranked figure of a pool is the buyer's net (profit) or the gain, divided by the cost for a paid
// candidate (the payback order: the larger net per coin first) and as it is for a free one (the buyer's gain order); a monotone
// lever is floored at 0, as in scoreOf.

import { overPaybackLimit } from '../../src/whatif/payback.mjs';
import { spendOf } from './budgets.mjs';

// ---- Student's t (the displayed range is an ordinary t range) ----
function lgamma(x) {
    const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    x -= 1;
    let a = 0.99999999999980993;
    const t = x + 7.5;
    for (let i = 0; i < 8; i++) a += g[i] / (x + i + 1);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function betacf(a, b, x) {
    const TINY = 1e-300;
    let c = 1, d = 1 - (a + b) * x / (a + 1);
    if (Math.abs(d) < TINY) d = TINY;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 300; m++) {
        const m2 = 2 * m;
        let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
        d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
        c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d; h *= d * c;
        aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
        d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
        c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d;
        const del = d * c;
        h *= del;
        if (Math.abs(del - 1) < 1e-14) break;
    }
    return h;
}
function ibeta(x, a, b) { // regularized incomplete beta I_x(a, b)
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
export function tCdf(t, df) {
    const p = 0.5 * ibeta(df / (df + t * t), df / 2, 0.5); // P(T > |t|)
    return t > 0 ? 1 - p : p;
}
// The p-quantile of Student's t with df degrees of freedom (0.5 < p < 1), by bisection on the CDF.
export function tQuantile(p, df) {
    let lo = 0, hi = 1;
    while (tCdf(hi, df) < p && hi < 1e7) hi *= 2;
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (tCdf(mid, df) < p) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
}
// The two-sided multiplier of the standard error for a coverage (0.99 -> 99%) at df degrees of freedom.
const tMemo = new Map(); // memoized: the first look of a race asks for the same few, once per candidate
export function tMult(coverage, df) {
    const key = coverage + '|' + df;
    let m = tMemo.get(key);
    if (m === undefined) {
        if (tMemo.size > 50000) tMemo.clear();
        tMemo.set(key, m = tQuantile(1 - (1 - coverage) / 2, Math.max(1, df)));
    }
    return m;
}

// Half the width of the two-sided range of a figure with the standard error `se` at `df` degrees of freedom, null without an error or with a single run: every ± shown comes from here
// (margin.mjs reads it for a stored record).
export const halfWidth = (se, df, coverage) => (Number.isFinite(se) && Number.isFinite(df) && df > 0 ? tMult(coverage, df) * se : null);

// The errors a multiplier stands for at `df` degrees of freedom: a number is itself, a function (level.mjs: Student's t at the search's level) is asked (no df: the limit of many runs).
export const errorsAt = (mult, df) => (typeof mult === 'function' ? mult(df) : mult);

// The degrees of freedom of a difference of two means: n - 1 for the paired rule, Welch-Satterthwaite for the unpaired one.
export function dfOf(vs, bs, rule) {
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const v2 = (a) => { const m = mean(a); return a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); };
    if (rule === 'paired') return vs.length - 1;
    const a = v2(vs) / vs.length, b = v2(bs) / bs.length;
    const den = a * a / (vs.length - 1) + b * b / (bs.length - 1);
    return den > 0 ? (a + b) ** 2 / den : vs.length + bs.length - 2;
}

// ---- The cut's multiplier ----
// The standard normal CDF (erfc by its Chebyshev fit, fractional error under 1.2e-7: Numerical Recipes, erfcc).
export function normCdf(x) {
    const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.5 * z);
    const erfc = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? 1 - erfc / 2 : erfc / 2;
}
// The race's ranges at `mult` errors (--pause-mult, 3) mean the coverage of `mult` normal errors (3 -> 99.73 %, two-sided). An estimate's error comes
// from few seeds (2 in round 1), so the multiplier that keeps that coverage is Student's t at the estimate's own degrees of freedom `df`: tQuantile(Phi(mult), df)
// (TODO row 124: a flat 3 errors on 2 runs missed the figure of 16 or more runs about 7 % of the time on the stored searches). It falls to `mult` as df grows;
// an estimate with no df (an older one, a test's) keeps the flat `mult`. Memoized: the cuts ask for it many times per candidate and round.
const cutMemo = new Map();
export function cutMult(mult, df) {
    if (!Number.isFinite(df) || df <= 0) return mult;
    const key = mult + '|' + df;
    let m = cutMemo.get(key);
    if (m === undefined) {
        if (cutMemo.size > 50000) cutMemo.clear();
        m = tQuantile(normCdf(mult), Math.max(1, df));
        cutMemo.set(key, m);
    }
    return m;
}

// ---- Bounds and contention ----
// The figure a pool ranks on, its error and the error's degrees of freedom (undefined on an estimate that has none), from the estimate (null when it has
// none: fewer than 2 seeds).
export function rankedOf(est, goal) {
    if (!est) return null;
    const q = goal === 'profit' ? est.net : est.gain, se = goal === 'profit' ? est.netSe : est.se, df = goal === 'profit' ? est.netDf : est.df;
    return Number.isFinite(q) && Number.isFinite(se) ? { q, se, df } : null;
}
// The half width of a ranked figure's range at `mult` errors (the one place the race turns errors into a range: cutMult above).
export const halfOf = (r, mult) => cutMult(mult, r.df) * r.se;
const scale = (c, x) => (c.monotone ? Math.max(x, 0) : x) / (c.cost.cost > 0 ? c.cost.cost : 1);
// The ranked value and its bounds at `mult` errors (halfOf). A candidate with no usable estimate is unbounded (always in contention).
export function bounds(c, goal, mult) {
    const r = rankedOf(c.est, goal);
    if (!r) return { v: -Infinity, lo: -Infinity, hi: Infinity };
    const h = halfOf(r, mult);
    return { v: scale(c, r.q), lo: scale(c, r.q - h), hi: scale(c, r.q + h) };
}
export const poolKey = (c, byPlayer) => `${byPlayer ? c.player + ':' : ''}${c.cost.cost > 0 ? 'paid' : 'free'}`;

// The contention test, on every candidate, every round. Two pools (free, paid; per player when `byPlayer`), K leaders each by
// `rank(a, b)` over the candidates (best first). A candidate is paused when its upper bound at `mult` errors is below the lowest
// lower bound among its pool's leaders; a leader is never paused; a candidate with no estimate yet is in contention. Sets
// `c.status` ('contending' | 'paused') and `c.bounds`; a candidate with `c.refuted` is left out of every pool and counted in none.
// A time-only candidate (a skill level: measured and shown, never bought) costs nothing and often gains the most of the free pool, so it is judged
// against its own kind alone: it is no leader and sets no line for the changes that can be picked, which the race would else pause for ever.
// Returns { pools: [{ key, leaders, line, contending, paused, size }], contending, paused }.
// The one order of the pool groups (rounds table, first look): the players in the party's own order (`order`, the names), a key without a
// player after them, and within a player the free pool before the paid one.
export const poolSorter = (order = []) => {
    const at = (key) => { const s = String(key), i = order.indexOf(s.includes(':') ? s.slice(0, s.lastIndexOf(':')) : ''); return i < 0 ? order.length : i; };
    return (a, b) => (at(a[0]) - at(b[0])) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
};
export function contention(cands, { K, mult, goal, byPlayer = false, rank, order = [] }) {
    const groups = new Map();
    for (const c of cands) {
        if (c.refuted) continue;
        c.bounds = bounds(c, goal, mult);
        const key = poolKey(c, byPlayer);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const pools = [];
    let contending = 0, paused = 0;
    for (const [key, list] of [...groups].sort(poolSorter(order))) {
        let nc = 0, np = 0;
        const judge = (part) => {
            const leaders = part.filter((c) => c.est).sort((a, b) => rank(a, b)).slice(0, K);
            const line = leaders.length ? Math.min(...leaders.map((c) => c.bounds.lo)) : -Infinity;
            for (const c of part) {
                c.status = !leaders.includes(c) && c.est && c.bounds.hi < line ? 'paused' : 'contending';
                if (c.status === 'paused') np++; else nc++;
            }
            return { leaders, line };
        };
        const { leaders, line } = judge(list.filter((c) => !c.timeOnly));
        judge(list.filter((c) => c.timeOnly));
        contending += nc; paused += np;
        pools.push({ key, leaders, line, contending: nc, paused: np, size: list.length });
    }
    return { pools, contending, paused };
}

// The counts of a list of changes, from each one's own state: ruled out (`dropped`: refuted by the pick check, or out), about at the limit (`near`: stopped at
// the run limit, stopNear below; neither ruled out nor in the running), about as good as the best (`tied`: isTied below; likewise neither; a nearby value that only cannot be noticeably better is ruled out), set aside (`paused`: not ruled out, its contention status 'paused') and in the running (`contending`: every other one). They always add up to the list. Reads the changes and
// writes nothing (contention() sets the status the race reads, so it is never run again just to count): the window's counts are taken at each message and
// record, so they follow the cut, a leader left out by its check and a change that comes back at once.
export const isTied = (c) => c.out === 'tied' && c.tiedBy !== 'noBetter';
export function countsOf(cands) {
    let near = 0, tied = 0, dropped = 0, paused = 0; // one pass: every progress message counts them, over thousands of loadouts
    for (const c of cands) if (!c.refuted && c.out === 'near') near++; else if (!c.refuted && isTied(c)) tied++; else if (c.refuted || c.out) dropped++; else if (c.status === 'paused') paused++;
    return { contending: cands.length - dropped - near - tied - paused, paused, dropped, near, tied };
}

// The order a round's runs are asked for: the changes among `leaders` (the best of each pool at the last decision, in that order) first, the others after
// them in the order given. Only the order: the same changes come back, so which runs are made, and what they decide, do not change.
export function leadersFirst(list, leaders) {
    const asked = new Set(list), first = new Set(leaders.filter((c) => asked.has(c)));
    return [...first, ...list.filter((c) => !first.has(c))];
}

// What the window's "Accept current winner" would take: in each pool that has no lock yet (a player's, or the stage's single one '*'), its best live
// leader (by `cmp`, the order the lock uses) whose mean net gain (`gainOf`) is above 0, never a time-only lever and never a candidate the elimination
// rule put out (`out`: beaten, under the bar or over the payback limit). A Map pool key -> candidate. The mean alone decides here; the pick check
// that follows every stage pick is what stops a clear loss (the caller does not lock without it).
export function acceptTakes(live, gainOf, { byPlayer, players, locked, cmp }) {
    const best = (list) => list.filter((c) => !c.timeOnly && !c.out && gainOf(c) > 0).sort(cmp)[0] ?? null;
    const takes = new Map();
    if (byPlayer) { for (const p of players) if (!locked.has(p)) { const c = best(live.filter((x) => x.player === p)); if (c) takes.set(p, c); } }
    else if (!locked.has('*')) { const c = best(live); if (c) takes.set('*', c); }
    return takes;
}

// ---- Elimination ----
// "A candidate stops being a valid candidate when its high end is below another candidate's low end. A leader is locked by being the last
// candidate standing." Per pool, the candidates are the changes plus the CURRENT setup, one candidate like the others: a point at gain 0 (the
// race's gains are paired against the unchanged setup, so its range is [0, 0]). A change is out when
//  - its upper end (bounds(), the pool's own unit and `mult` errors) is below another candidate's lower end (paused ones and the current setup
//    included; a candidate that has left the race, by the bar below, the payback limit or beaten, beats no other one), or
//  - its upper end is below the bar of its player: the smallest gain worth showing (--min-gain-pct), a share of his own profit per day under the unchanged
//    setup (`bars`: player -> bar, in the unit of rankedOf(); a player without a bar above 0 has no such cut). The current setup is exempt: a change must still beat it.
//  - (profit goal, a paid candidate) its cost over the upper end of the buyer's gain goes over the payback limit (`payLimit`, days; 0 = none):
//    even its best case cannot pay back in time. A free candidate is never cut this way, or
//  - (profit goal) the upper end of the party's own gain is below 0: the current setup beats it, whatever its buyer saves (partyLoses below).
// A change that none of these put out stops being measured at the run limit when it is still about at the bar (stopNear below): `out` 'near'.
// `out` is kept on the candidate ('beaten' | 'bar' | 'payback' | 'tied' | 'near'), who returns inside the race (the caller clears it when a new race starts) only
// as a 'tied' one whose A goes out or a 'beaten' one whose beaters have all left (releaseOut below), or as a 'beaten' or 'tied' one of a pool whose winner fails
// its pick check (reopen below); a 'bar', 'payback' or 'near' one never does. The current setup is worked out again every round. A refuted candidate (it failed the pick check) and a time-only lever (never picked) take no
// part. Returns one entry per pool, in the pool order: { key, player, changes: the changes still standing, noChange: the current setup is
// standing, size }. A pool with one change and no current setup has its last candidate standing; one with the current setup alone ends as
// "no change".
export const CURRENT = Object.freeze({ current: true });
const spanOf = (c, goal, mult) => (c === CURRENT ? { lo: 0, hi: 0 } : bounds(c, goal, mult));
// The upper end in the unit of rankedOf() (not per coin); a monotone lever is floored at 0 as in bounds().
const rawHi = (c, goal, mult) => { const r = rankedOf(c.est, goal); if (!r) return Infinity; const hi = r.q + halfOf(r, mult); return c.monotone ? Math.max(hi, 0) : hi; };
// The lower end in the same unit (a monotone lever floored at 0 as in bounds()); -Infinity with no usable estimate.
const lowEnd = (c, goal, mult) => { const r = rankedOf(c.est, goal); return r ? r.q - halfOf(r, mult) : -Infinity; }; // not floored
const rawLo = (c, goal, mult) => { const lo = lowEnd(c, goal, mult); return c.monotone && Number.isFinite(lo) ? Math.max(lo, 0) : lo; };
// The tie rule (it has no time limit). In a pool with two or more changes still standing, the higher one A (the pool's own order, bounds().v) and each other standing
// change B are tied when the whole range of their difference lies within the tie width of A's player (`ties`: 1% of his own profit per day, whatever the bar of the cut
// above is) on both sides of 0. The difference is read on the seeds both have (`diffOf(a, b)`, buyer.mjs pairedDiff: { q, se, df }, df the common seeds - 1), at the race's own
// `mult` errors: each change's own range holds the error of the current setup too, which the difference does not. With no such difference (too few common seeds,
// a figure from the short look, no `diffOf`) the two ranges are compared: A's upper end minus B's lower end, and B's upper end minus A's lower end (tieReach).
// A change far above A in raw gain (A leads per coin, B gains much more) is no tie. The pool ends when every other standing change is tied with A: they go out as 'tied', each
// keeping the A it was tied with (`tiedTo`), and A is its pick (the pick check follows as for any pick). A tied change comes back into the race when its A goes
// out for any reason (the bar, the payback limit, beaten, tied with another) or is refuted by the pick check: releaseOut() below, the one place that does it.
// The difference and the tie width are in the unit of rankedOf() (the buyer's net, not per coin), like the bar cut; the error margin is inside the range, so a wide range is
// no tie. A change of another player than A's never ties (a pool that mixes players, as the screen stage's, keeps going on it); no tie width above 0 (or an end with no
// estimate) means no tie. The current setup takes no part. The look is repeated every round: how often that ties two changes further apart than the width is in
// docs/codebase/whatif-runner.md, "The tie rule".
// `tieRuns` (a dungeon; 0 = none): the pool also ends once A and every other standing change have that many runs, however wide their ranges: a party that fails its
// tier earns about nothing, so 1 % of its profit is no width to wait for, and the runs of one that often fails differ too much ever to come within it.
// A nearby value (`beside`: nearby.mjs) does not wait for the whole pool: it goes out as soon as it cannot be better than A by more than the tie width, its difference's upper end
// under the width, however far below A it may be. One is tried to find a better value than the winner, so one that cannot be is worth no more runs. Every other change is judged as above.
// `tiedBy`: 'width' (within the tie width on both sides), 'runs' (only by tieRuns) or 'noBetter' (a nearby value, by its upper end alone: never said to be about as good), for what the window says of it.
// How far apart A and B may still be: { gap: between the figures, half: the margin on it, lead: A minus B }; gap + half is the far end of the range, half - lead how far B may be above A.
function tieReach(a, b, { goal, mult, diffOf }) {
    const d = diffOf?.(a, b);
    if (d) return { gap: Math.abs(d.q), half: halfOf(d, mult), lead: d.q };
    const ra = rankedOf(a.est, goal), rb = rankedOf(b.est, goal);
    if (!ra || !rb) return { gap: 0, half: Infinity, lead: 0 };
    const gap = Math.abs(ra.q - rb.q);
    return { gap, half: Math.max(rawHi(a, goal, mult) - rawLo(b, goal, mult), rawHi(b, goal, mult) - rawLo(a, goal, mult)) - gap, lead: ra.q - rb.q };
}
function tieOf(list, { goal, mult, ties, tieRuns = 0, diffOf }) {
    const live = list.filter((c) => !c.out);
    if (live.length < 2) return;
    const A = live.reduce((a, c) => (bounds(c, goal, mult).v > bounds(a, goal, mult).v ? c : a));
    const width = ties.get(A.player), close = (b) => { const { gap, half } = tieReach(A, b, { goal, mult, diffOf }); return gap + half < width; };
    const ran = (c) => !c.est?.look && (c.est?.seeds?.length ?? 0) >= tieRuns, long = tieRuns > 0 && live.every(ran);
    if (!rankedOf(A.est, goal) || !(width > 0 || long)) return;
    for (const b of live) if (b !== A && b.beside && b.player === A.player) {
        const { half, lead } = tieReach(A, b, { goal, mult, diffOf });
        if (half - lead < width) { b.out = 'tied'; b.tiedTo = A; b.tiedBy = close(b) ? 'width' : 'noBetter'; }
    }
    const others = live.filter((c) => c !== A && !c.out);
    if (others.every((b) => b.player === A.player && (long || close(b)))) for (const b of others) { b.out = 'tied'; b.tiedTo = A; b.tiedBy = close(b) ? 'width' : 'runs'; }
}
// The one place that brings a change back into the race without a failed pick check: its `out` is cleared. Used by eliminate() after every cut and by the race
// after the pick check refutes a leader. Returns the changes that came back.
//  - 'tied': it comes back when its A has gone out (any `out`) or been refuted.
//  - 'beaten' (when a change leaves the race, under the bar, over the payback limit or beaten, the
//    changes only it had knocked out come back and are judged again on the current figures: the rule of the
//    failed pick check below, applied to every exit): it keeps the changes that put it out (`beatenBy`, every one that beat it when it went out)
//    and comes back when all of them have left the race. While one of them still stands (or is set aside as tied: it has not left) it stays out, and the
//    current setup, which never leaves, keeps out what it beats. A change that comes back is judged again by eliminate() on the estimates as they stand, so
//    another change that beats it now puts it back out; its contention status is cleared, as in reopen().
// The chain is followed: a change that comes back stands again, so what it had put out itself stays out while it stands and comes back if it leaves in its turn, in
// the same round or a later one. The changes to bring back are picked before any is, so the order of the list decides nothing.
const hasLeft = (e) => e.refuted || (!!e.out && e.out !== 'tied');
export function releaseOut(cands) {
    const back = cands.filter((c) => (c.out === 'tied' && c.tiedTo && (c.tiedTo.out || c.tiedTo.refuted)) || (c.out === 'beaten' && c.beatenBy?.every(hasLeft)));
    for (const c of back) { if (c.out === 'beaten') c.status = undefined; c.out = undefined; c.tiedTo = undefined; c.beatenBy = undefined; }
    return back;
}
// The rounds still needed to separate the top two standing changes (A, B: { mean, margin } in the unit above, `margin` the half width at `mult` errors) after
// `rounds` rounds of the race: both margins shrink as 1/sqrt(rounds), so the sum of the margins S falls under the gap D between the means after
// n more rounds when S * sqrt(rounds / (rounds + n)) < D, n > rounds * (S^2 / D^2 - 1). Returns the whole number of rounds (at least 1), or null when
// it cannot be told (no gap, no margins, or no rounds) or is above `cap` (the display says "more than 999").
export function roundsToSeparate(a, b, rounds, cap = 999) {
    const S = a.margin + b.margin, D = Math.abs(a.mean - b.mean);
    if (!(S > 0) || !(D > 0) || !(rounds >= 1) || !Number.isFinite(S) || !Number.isFinite(D)) return null;
    if (S < D) return 1; // already apart: the elimination takes the lower one this round
    const n = Math.ceil(rounds * (S * S / (D * D) - 1));
    return n > cap ? null : Math.max(1, n);
}
// The rounds still needed until two changes count as tied (tieOf): the margin `half` of their difference shrinks as 1/sqrt(rounds), so it fits into the room the gap
// leaves under the tie width after n more rounds when half * sqrt(rounds / (rounds + n)) < width - gap. Null and `cap` as in roundsToSeparate; a gap as wide as the width never ties.
export function roundsToTie({ gap, half }, width, rounds, cap = 999) {
    const room = width - gap;
    if (!(room > 0) || !(rounds >= 1) || !Number.isFinite(half)) return null;
    const n = Math.max(1, Math.ceil(rounds * (half * half / (room * room) - 1)));
    return n > cap ? null : n;
}
// The pool nearest to ending, for the stage row: over the pools eliminate() returned, those with two or three changes standing (a lone one is its pick,
// four or more are far from it) each give the rounds to separate their top two (by the pool's own order) or, when that comes first, the rounds until every other one is tied
// with the best (`ties`, `diffOf`: eliminate's); the smallest wins, a pool that cannot be told or is above the cap counts as infinitely far. Returns null when no pool
// qualifies, else { rounds: the whole number, or null for "more than 999", tie: true when it ends as a tie }.
export function nearestSeparation(pools, { goal, mult, rounds, cap = 999, ties = new Map(), diffOf }) {
    let best = null;
    for (const p of pools) {
        if (p.changes.length < 2 || p.changes.length > 3 || p.changes.some((c) => c.est?.look)) continue; // (short runs say nothing about how many rounds of long ones are needed)
        const [a, b, c] = [...p.changes].sort((x, y) => bounds(y, goal, mult).v - bounds(x, goal, mult).v), ra = rankedOf(a.est, goal), rb = rankedOf(b.est, goal);
        const n = ra && rb ? roundsToSeparate({ mean: ra.q, margin: halfOf(ra, mult) }, { mean: rb.q, margin: halfOf(rb, mult) }, rounds, cap) : null;
        const toTie = [b, c].filter(Boolean).map((x) => (x.player === a.player ? roundsToTie(tieReach(a, x, { goal, mult, diffOf }), ties.get(a.player), rounds, cap) : null)), m = toTie.includes(null) ? null : Math.max(...toTie);
        const end = m !== null && (n === null || m < n) ? { rounds: m, tie: true } : { rounds: n };
        if (best === null || (end.rounds !== null && (best.rounds === null || end.rounds < best.rounds))) best = end;
    }
    return best;
}
// The run limit ("about at the bar"): a change still standing after `nearRuns` runs (0 = no limit) whose range is on both
// sides of its player's bar stops being measured ('near'): more runs of this length would not tell it from the bar. It is not picked and not ruled out, and it
// has left the race: it beats no other change, and what only it had beaten comes back (releaseOut). Judged on the same ends as the bar cut. A player
// whose own profit is not above 0 has a bar of 0 or less, which counts as 0 here: else nothing would end the measuring of a change of his whose gain is about 0 (a monotone lever's lower end is read before its floor at 0, which would never be under that bar). This is the one place that can leave a pool with no change standing for being undecided.
const nearBar = (bars, player) => { const bar = bars.get(player); return Number.isFinite(bar) ? Math.max(bar, 0) : null; }; // null: no bar is known (a budget group's change)
function stopNear(list, { goal, mult, bars, nearRuns }) {
    if (!(nearRuns > 0)) return;
    for (const c of list) {
        if (c.out || c.est?.look || !((c.est?.seeds?.length ?? 0) >= nearRuns)) continue; // (a short run is no run of the race: shortlook.mjs)
        const bar = nearBar(bars, c.player);
        if (bar !== null && lowEnd(c, goal, mult) < bar && rawHi(c, goal, mult) >= bar) c.out = 'near';
    }
}
const LEFT_RACE = ['bar', 'payback', 'near']; // the exits that end a change's part in the race for good
function cutOf(c, { goal, mult, bars, payLimit }) {
    const hi = rawHi(c, goal, mult);
    if (!Number.isFinite(hi)) return null; // no usable estimate yet: unbounded, never cut
    const bar = bars.get(c.player);
    if (bar > 0 && hi < bar) return 'bar';
    // Even its best case cannot pay back in time (the pick check's own definition, payback.mjs: an upper end of 0 or less is over the limit);
    // a free candidate is never cut here, and a goal without a limit (payLimit 0) cuts nothing.
    if (goal === 'profit' && c.cost.cost > 0 && overPaybackLimit(c.cost.cost, hi, payLimit)) return 'payback';
    return null;
}
// The party loses on this change (profit goal): even the best case of the party's shared gain is below 0. The accept rule (buyer.mjs acceptBoth) asks for a party
// gain that is no clear loss, so it can never be a pick, however much its buyer saves: the current setup beats it, and it beats no one. Without this cut such a
// change could lead its pool on the buyer's gain alone, be read to the pick check's last seed, fail there, and leave its place to the next one like it.
// A monotone lever (it can only help) is never cut here, as bounds() floors it at 0.
export function partyLoses(c, { goal, mult }) {
    const e = c.est;
    return goal === 'profit' && !c.monotone && Number.isFinite(e?.gain) && Number.isFinite(e?.se) && e.gain + cutMult(mult, e.df) * e.se < 0;
}
// `current` false: the current setup is no candidate (severalEnd below: whole loadouts at one level, which only another loadout can beat).
// `oneBeater`: a change is judged against the highest lower end alone and keeps that one in `beatenBy`: who goes out is the same, and thousands of changes do
// not each hold a list of thousands.
export function eliminate(cands, { goal, mult, byPlayer = false, bars = new Map(), ties = new Map(), payLimit = 0, nearRuns = 0, tieRuns = 0, diffOf = null, order = [], current = true, oneBeater = false }) {
    const groups = new Map();
    for (const c of cands) {
        if (c.refuted || c.timeOnly) continue;
        const key = poolKey(c, byPlayer);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const pools = [];
    for (const [key, list] of [...groups].sort(poolSorter(order))) {
        // A tied change whose A went out, and a beaten one whose beaters all left (or were refuted), come back before the cuts, and again after them while any falls,
        // so they are judged this round. The loop ends: a change put back out by the highest lower end returns only if that one leaves, and it leaves only to a
        // higher one. A beaten change beats no other change, but the current setup is judged against every one not cut by the bar, the payback limit or the run limit, and that the party does not lose on (noChange).
        const loses = (c) => current && partyLoses(c, { goal, mult }); // only against the current setup: a race with several left has another baseline, so a gain below 0 there says nothing about the party
        const inRace = () => [...(current ? [CURRENT] : []), ...list.filter((c) => !LEFT_RACE.includes(c.out) && !loses(c))];
        releaseOut(list);
        do {
            for (const c of list) if (!c.out) c.out = cutOf(c, { goal, mult, bars, payLimit }) ?? undefined;
            for (const c of list) if (!c.out && loses(c)) { c.out = 'beaten'; c.beatenBy = [CURRENT]; }
            const st = inRace(), span = new Map(st.map((c) => [c, spanOf(c, goal, mult)]));
            const racing = st.filter((e) => e.out !== 'beaten'), top = racing.reduce((a, e) => (!a || span.get(e).lo > span.get(a).lo ? e : a), null);
            const beaters = (c) => { const hi = span.get(c).hi; return (oneBeater ? [top] : racing).filter((e) => e !== c && span.get(e).lo > hi); };
            for (const c of list) if (!c.out) { const by = beaters(c); if (by.length) { c.out = 'beaten'; c.beatenBy = by; } }
            stopNear(list, { goal, mult, bars, nearRuns });
        } while (releaseOut(list).length);
        tieOf(list, { goal, mult, ties, tieRuns, diffOf });
        pools.push({ key, player: byPlayer ? list[0].player : null, changes: list.filter((c) => !c.out), noChange: current && !inRace().some((e) => e !== CURRENT && spanOf(e, goal, mult).lo > 0), size: list.length });
    }
    return pools;
}

// ---- A race that ends with several left (the ability loadout search) ----
// Whole loadouts at one common level are raced to find the best few, never one winner: no bar, no payback limit, no tie, no run limit and no current setup
// (eliminate() with `current` false). A loadout leaves only when its best case is under another's worst case. The race ends when `keep` or fewer stand, or when
// each one standing has `maxRuns` runs; the `keep` best standing go on. `unitOf(c)`: what is counted as one (two trigger candidates of one loadout are one);
// `pickOf(c)`: of the changes with the same answer only the best goes on.
export const severalEnd = (standing, { keep, maxRuns, unitOf }) => new Set(standing.map(unitOf)).size <= keep || standing.every((c) => c.k >= maxRuns);
export function severalBest(standing, { keep, pickOf }, cmp) {
    const seen = new Set();
    return standing.filter((c) => c.est).sort(cmp).filter((c) => { const id = pickOf(c); if (seen.has(id)) return false; seen.add(id); return true; }).slice(0, keep);
}

// ---- A failed pick check (the same rule for every stage) ----
// `failed` has just failed its pick check (in the race, or after its lock) and is refuted by the caller. Every change of its pool (poolKey) cut as 'beaten'
// or 'tied' has its cut lifted and the pool is judged again by eliminate() on the estimates as they stand, without `failed`: what only `failed` had put
// out stands again; what another change, or the current setup, still beats goes back out ('beaten'); a cut by the bar or the payback limit, and a stop at the run limit, is never
// lifted. Recursive by itself: the next winner that fails brings back what only it had put out. A change that comes back has its contention status cleared
// (it is in contention until the next contention test says otherwise). `opts` are eliminate()'s, with the caller's own bars and tie widths. Pure: estimates only, so a
// replay of the stored runs takes the same decision. Returns the changes that came back, in the pool's order.
export function reopen(cands, failed, opts) {
    const key = poolKey(failed, opts.byPlayer);
    const pool = cands.filter((c) => c !== failed && !c.refuted && !c.timeOnly && poolKey(c, opts.byPlayer) === key);
    const lifted = pool.filter((c) => c.out === 'beaten' || c.out === 'tied');
    if (!lifted.length) return [];
    for (const c of lifted) { c.out = undefined; c.tiedTo = undefined; c.beatenBy = undefined; }
    eliminate(pool, opts);
    const back = lifted.filter((c) => !c.out);
    for (const c of back) c.status = undefined;
    return back;
}

// ---- Accept together (design: the private repo's docs/proposals/what-if-accept-together.md) ----
// All the leading changes are tested together and accepted together when the search cannot decide between them. A race that picks one change per step ends with a set when, this round, (1) two or more changes stand (eliminate()'s pools, every pool together)
// and every one of them is a clear gain (`clear(c)`: a leader whose reading seeds pass the pick check, as the lock's own sure()); (2) changes of one slot
// (overlapping `groups`) are resolved at once: two levels of one item take the higher level, two items the larger estimate (rankedOf()'s mean, not per
// coin); (3) the search cannot decide: for every pair of one pool (the race compares changes only inside a pool: a free and a paid change never separate,
// so such a pair counts as undecided) the rounds the race still needs to separate them, in its own unit (per coin, bounds() at `mult` errors) and
// uncapped, are more than the `rounds` it has run; equal means never separate. A set whose member ids are in `failed` (its check failed in this race) is
// not offered again: it comes back marked `barred`, and the race takes its best change alone (the others stay candidates of the next step). Going on would never end: the changes
// cannot be separated, those of two players are never tied, and the set is not to be had. `levelOf(c)` -> { item, level } or null: the item a change puts in its slot and its level.
// A trigger change is never in a set: the values around it race it before it is picked (nearby.mjs), which a set does not do. Where one stands among changes of two players that the race cannot separate, they
// come back `barred` at once.
// Pure: estimates and the caller's cached readings only, so a replay of the stored runs takes the same decision.
// Returns null (the race goes on as today) or { set: the changes in id order, slotLosers: the changes dropped by the slot rule, barred: true for a set that failed or cannot be one }. A set of one is the slot
// rule leaving one change: it is that pool's pick, as a lone lock is.
export const setKey = (list) => list.map((c) => c.id).sort().join(' + ');
const overlaps = (a, b) => a.groups?.some((g) => b.groups?.includes(g));
export function slotWinner(a, b, { goal, levelOf = () => null }) {
    const la = levelOf(a), lb = levelOf(b);
    if (la && lb && la.item === lb.item && la.level !== lb.level) return la.level > lb.level ? a : b;
    const qa = rankedOf(a.est, goal)?.q ?? -Infinity, qb = rankedOf(b.est, goal)?.q ?? -Infinity;
    return qa !== qb ? (qa > qb ? a : b) : (a.id < b.id ? a : b);
}
export function undecided(a, b, { goal, mult, rounds }) {
    if (poolKey(a, false) !== poolKey(b, false)) return true;
    const ba = bounds(a, goal, mult), bb = bounds(b, goal, mult);
    const A = { mean: ba.v, margin: (ba.hi - ba.lo) / 2 }, B = { mean: bb.v, margin: (bb.hi - bb.lo) / 2 };
    if (A.mean === B.mean) return true;
    const n = roundsToSeparate(A, B, rounds, Infinity);
    return n !== null && n > rounds;
}
export function togetherOf(pools, { goal, mult, rounds, clear, levelOf, failed = new Set() }) {
    const standing = pools.flatMap((p) => p.changes);
    if (standing.length < 2 || !standing.every(clear)) return null;
    let set = [...standing].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const cannotDecide = (list) => list.every((a, i) => list.slice(i + 1).every((b) => undecided(a, b, { goal, mult, rounds })));
    // A trigger change is never in a set. Of one player the race goes on until the tie rule ends it; changes of two players are never tied, so there the best goes first, as for a barred set.
    if (standing.some((c) => c.kind === 'trigger')) return new Set(standing.map((c) => c.player)).size > 1 && cannotDecide(set) ? { set, slotLosers: [], barred: true } : null;
    const slotLosers = [];
    for (let again = true; again;) {
        again = false;
        for (let i = 0; i < set.length && !again; i++) for (let j = i + 1; j < set.length && !again; j++) {
            if (!overlaps(set[i], set[j])) continue;
            const loser = slotWinner(set[i], set[j], { goal, levelOf }) === set[i] ? set[j] : set[i];
            slotLosers.push(loser); set = set.filter((c) => c !== loser); again = true;
        }
    }
    if (set.length >= 2) {
        if (!cannotDecide(set)) return null;
        if (failed.has(setKey(set))) return { set, slotLosers, barred: true };
    }
    return { set, slotLosers };
}

// The standing changes to read beside the pools' leaders this round. togetherOf ends a race only when every standing change is clear, and only the `K` leaders of a pool are read, so with more than
// `K` near-equal changes standing the race would never end. Once every standing leader is clear (`clear`), more runs on them decide nothing, so the next `K` by `rank` are read, those with no verdict yet
// (`open(c)`). Each check ends at its limit of runs, so the race ends. Returns [] while a leader is not clear, and when nothing stands outside the leaders.
export function readNext(pools, leaders, { K, clear, open, rank }) {
    const standing = pools.flatMap((p) => p.changes), lead = new Set(leaders);
    if (!standing.every((c) => !lead.has(c) || clear(c))) return [];
    return standing.filter((c) => !lead.has(c) && open(c)).sort(rank).slice(0, K);
}

// The groups when a set does not fit the budgets (design section 4). Budgets are per player: for each player whose members do not all fit what he has
// left (`left(player)`), his maximal fitting subsets; with two or more players short, the products of each one's; the other players' members join every
// group. A group dominated by another (summed gain no higher and cost no lower, `gainOf(c)` the estimate's mean) falls out; the rest are ranked by summed
// gain (the same-slot rule carried over: the larger total gain) and cut at `max` (4). Returns [] when every member fits (no groups needed), else the
// groups, each a list of members; one group left wins without a race. A free member joins every group. The subsets double with every paid member of a short player, so only the `most` (10)
// with the most gain per coin are combined; the others stay candidates of the next step.
export function budgetGroups(set, { left, gainOf, max = 4, most = 10 }) {
    const cost = spendOf, sum = (g, f) => g.reduce((a, c) => a + f(c), 0);
    const byPlayer = new Map();
    for (const c of set) { if (!byPlayer.has(c.player)) byPlayer.set(c.player, []); byPlayer.get(c.player).push(c); }
    const isShort = new Set([...byPlayer].filter(([p, mine]) => sum(mine, cost) > left(p)).map(([p]) => p)), short = isShort.size > 0;
    const combined = new Set(set.filter((c) => isShort.has(c.player) && cost(c) > 0 && cost(c) <= left(c.player)).sort((a, b) => gainOf(b) / cost(b) - gainOf(a) / cost(a)).slice(0, most));
    const options = [];
    for (const [p, all] of byPlayer) {
        if (!isShort.has(p)) { options.push([all]); continue; }
        const free = all.filter((c) => !(cost(c) > 0)), mine = all.filter((c) => combined.has(c));
        const fits = [];
        for (let mask = 1; mask < 1 << mine.length; mask++) { const s = mine.filter((_, i) => mask & (1 << i)); if (sum(s, cost) <= left(p)) fits.push(s); }
        const maximal = fits.filter((s) => !fits.some((t) => t.length > s.length && s.every((c) => t.includes(c))));
        options.push(maximal.length ? maximal.map((s) => all.filter((c) => free.includes(c) || s.includes(c))) : [free]);
    }
    if (!short) return [];
    let groups = [[]];
    for (const opts of options) groups = groups.flatMap((g) => opts.map((o) => [...g, ...o]));
    groups = groups.filter((g) => g.length);
    const g = (x) => sum(x, gainOf), k = (x) => sum(x, cost);
    const kept = groups.filter((x) => !groups.some((y) => y !== x && g(y) >= g(x) && k(y) <= k(x) && (g(y) > g(x) || k(y) < k(x))));
    return kept.sort((a, b) => g(b) - g(a) || k(a) - k(b)).slice(0, max);
}

// ---- Why a change went out (result.changes: each change's last figure and its reason) ----
// stampOut keeps, on each change that is out, the round and stage it went out in and what it was measured against (`outAt`: the player's bar for 'bar' and the
// share it is, `pct` in %, absent in a result from before the field was the limit, when it was 1; the payback limit for 'payback', the bar and the runs it had for 'near'; who beat it or what it is tied to is read live from beatenBy / tiedTo), the first time it is seen out; a change no longer out
// loses it, so one that comes back carries no reason. Run after every eliminate() of a round.
export function stampOut(cands, { round, stage, bars = new Map(), barPct, payLimit = 0 }) {
    for (const c of cands) {
        if (!c.out) { delete c.outAt; continue; }
        if (c.outAt && c.outAt.out === c.out) continue;
        c.outAt = { out: c.out, round, stage, ...(c.out === 'bar' || c.out === 'near' ? { bar: c.out === 'near' ? nearBar(bars, c.player) : bars.get(c.player) ?? null, pct: barPct } : {}), ...(c.out === 'near' ? { runs: c.est?.seeds?.length ?? null } : {}), ...(c.out === 'payback' ? { payLimit } : {}) };
    }
}
// The one saved entry of a change: its latest figure (the party gain per user `party` and, on the profit goal, the buyer's net `buyer`, each { v, pm } with pm
// the 99 % half-width: Student's t at the estimate's own df times its error, df and netDf from diffStat (buyer.mjs; seeds - 1 when an estimate has none); null under 2 seeds), the payback (cost / buyer's net, { v, lo: the best case from the high end,
// hi: from the low end, null when it never pays back }), its seeds (with `runHours`, the hours of one, when they are the short first look's: shortlook.mjs), its state (refuted, near (about at the bar), out, leader (`leaders`), paused, contending) and, when out, `why`.
const idOf = (e) => (e === CURRENT ? 'current' : e.id);
export function changeEntry(c, { goal, n, coverage = 0.99, leaders = null }) {
    const e = c.est, k = e?.seeds?.length ?? c.k ?? 0;
    const fig = (v, se, df) => (Number.isFinite(v) ? { v, pm: k >= 2 ? halfWidth(se, Number.isFinite(df) ? df : k - 1, coverage) : null } : null);
    const party = e ? fig(e.gain / n, e.se / n, e.df) : null, buyer = goal === 'profit' && e ? fig(e.net, e.netSe, e.netDf) : null;
    const cost = c.cost.cost, q = buyer ?? party;
    const payback = cost > 0 && q && q.v > 0 ? { v: cost / q.v, lo: q.pm !== null ? cost / (q.v + q.pm) : null, hi: q.pm !== null && q.v - q.pm > 0 ? cost / (q.v - q.pm) : null } : null;
    const state = c.refuted ? 'refuted' : c.out === 'near' ? 'near' : c.out ? 'out' : leaders?.has(c) ? 'leader' : c.status === 'paused' ? 'paused' : 'contending';
    const by = c.out === 'beaten' ? c.beatenBy?.map(idOf) : c.out === 'tied' && c.tiedTo ? [idOf(c.tiedTo)] : null;
    const why = c.out ? { ...(c.outAt ?? { out: c.out }), ...(c.out === 'tied' && !isTied(c) ? { noBetter: true } : {}), ...(by ? { by } : {}) } : null;
    return { id: c.id, desc: c.desc, player: c.player ?? null, kind: c.kind ?? null, cost, seeds: k, ...(e?.look ? { runHours: e.look } : {}), party, buyer, payback, state, why };
}
