// The buyer's side of a change (profit goal), as pure functions of the saved checkpoints so a test can run them.
import { errorsAt } from './rounds.mjs';

// The party's loot income after tax (profit after tax plus its consumables, there is no post-tax income field) and one
// player's own consumables spend per day.
export const lootOf = (cp) => cp.party.profitAfterTaxPerDay + cp.party.consumablesPerDay;
export const suppliesOf = (cp, name) => cp.players?.[name]?.consumablesPerDay ?? 0;

// The elimination bar of each player (rounds.mjs eliminate): `fraction` of his own figure under the unchanged setup, the mean over the base's checkpoints `cps`
// (one per seed), in the unit the buyer's gain is measured in: on the profit goal the party's loot per user minus his own supplies, per day; on another goal
// the party figure `metric` reads. `n` = the party's size. Pure, so core.mjs and a script reading saved runs use the same function.
export function barsFrom(cps, { players, n, goal, metric, fraction }) {
    const bars = new Map();
    if (!cps.length) return bars;
    const mean = (f) => cps.reduce((a, cp) => a + f(cp), 0) / cps.length;
    for (const p of players) bars.set(p, fraction * (goal === 'profit' ? mean((cp) => lootOf(cp) / n - suppliesOf(cp, p)) : mean(metric)));
    return bars;
}

// The change (variant minus base), its error and the error's degrees of freedom `df`, by the search's error rule on one series:
// paired = the mean of the per-seed differences, sd(differences) / sqrt(n), n - 1. Unpaired: the gain is mean(variant) -
// mean(base on the variant's own seeds): `bsSame`, the base's values on exactly the seeds the variant ran;
// with no `bsSame` it is mean(bs). The error is that of this gain: the base's mean is over the variant's kv seeds,
// so its variance is sb^2 / kv, with sb taken over all the base's seeds `bs` (more seeds, a steadier sb): sqrt(sv^2/kv + sb^2/kv);
// with no `bsSame` it is sqrt(sv^2/kv + sb^2/kb). (Until 2026-12 the same-seed gain kept sb^2/kb, which made the error too narrow:
// the stored runs show almost no per-seed correlation between a variant and its base, TODO row 169.) `df` is Welch-Satterthwaite
// with the base's term on kb - 1 (its sd is over kb seeds). `seSame` is the error with the base's sd over the same seeds only
// (reported next to `se`, never used).
export function diffStat(vs, bs, rule, bsSame) {
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
    if (rule === 'paired') { const d = vs.map((v, i) => v - bs[i]); return { gain: mean(d), se: sd(d) / Math.sqrt(d.length), df: d.length - 1 }; }
    const same = bsSame || bs, kv = vs.length, a = sd(vs) ** 2 / kv, b = sd(bs) ** 2 / (bsSame ? kv : bs.length);
    const den = a * a / (kv - 1) + b * b / (bs.length - 1);
    return { gain: mean(vs) - mean(same), se: Math.sqrt(a + b), df: den > 0 ? (a + b) ** 2 / den : kv + bs.length - 2, seSame: Math.sqrt(a + sd(same) ** 2 / same.length) };
}

// How far one change stands above another, on the seeds both have: `a` and `b` are what the race ranks them by, run by run ({ seed: value }, core.mjs rankedValues). The mean
// of the per-seed differences with its error and degrees of freedom, in the shape of rounds.mjs rankedOf; null under two common seeds.
// The base's runs are in neither value, so the base's error, which both gains carry, is not in the difference; what two runs of one seed share drops out too (little: on
// the stored runs of a real search two changes shared about 2 % of their noise).
export function pairedDiff(a, b) {
    const seeds = Object.keys(a).filter((s) => s in b);
    if (seeds.length < 2) return null;
    const { gain: q, se, df } = diffStat(seeds.map((s) => a[s]), seeds.map((s) => b[s]), 'paired');
    return { q, se, df };
}

// The buyer's net for a change bought by `player`: per run q = (the party's loot per user, over `n` players) minus the
// buyer's own supplies per day; the net and its error are diffStat of that one series (never the loot error plus the
// supplies error: the two move together). Accepted when the net is above 0 by `z` errors. `vcp` / `bcp`: the variant's and
// the base's checkpoints, in seed order; `bcpSame` (optional): the base's checkpoints on the variant's own seeds (see diffStat).
// `player` may be a list (a budget group of the accept-together rule, bought by several): q is then the sum of each buyer's own q.
export function buyerNet(vcp, bcp, player, n, rule, z, bcpSame) {
    const ps = Array.isArray(player) ? player : [player], q = (cp) => ps.reduce((a, p) => a + lootOf(cp) / n - suppliesOf(cp, p), 0);
    const { gain: net, se, df, seSame } = diffStat(vcp.map(q), bcp.map(q), rule, bcpSame && bcpSame.map(q));
    return { net, se, df, seSame, accepted: net > 0 && net >= errorsAt(z, df) * se };
}

// The score: the net over the price, which is 1 / the buyer's payback (a free change with a net above 0 is Infinity). A
// monotone lever can only help (3.2 item 1), so its net is floored at 0.
export const scoreOf = (net, cost, monotone) => { const used = monotone ? Math.max(net, 0) : net; return cost <= 0 ? (used > 0 ? Infinity : used) : used / cost; };

// The order: the larger score first (the smaller buyer payback), a tie by the larger buyer net, then the larger party gain.
// `est` carries score, net (none on a goal that is not profit: read as 0) and gain.
// A total order, with no NaN hole: a free change with a gain (score Infinity) comes first and the free ones are ranked by the buyer's gain
// (net, then the party gain); the rest (they cost something, or gain nothing) by score, then net, then gain. A missing or NaN figure sorts last.
const down = (x, y) => { const p = Number.isNaN(x) || x == null ? -Infinity : x, q = Number.isNaN(y) || y == null ? -Infinity : y; return p === q ? 0 : p > q ? -1 : 1; };
export const rankEst = (a, b) => {
    const fa = a.score === Infinity, fb = b.score === Infinity;
    if (fa !== fb) return fa ? -1 : 1;
    return (fa ? 0 : down(a.score, b.score)) || down(a.net ?? 0, b.net ?? 0) || down(a.gain, b.gain);
};
// The same order with the rows that pass the accept rule first (used to cut each stage's pool).
export const rankAcceptedFirst = (a, b) => (Number(b.accepted) - Number(a.accepted)) || rankEst(a, b);

// The profit goal's acceptance: one of the two figures (the party's shared loot gain and the buyer's net) is above 0 by at least
// z errors, and the other is not a clear loss: at least -(z / 2) errors (so a pure cost cut, or a change that does not touch the
// group at all, passes when the buyer's side is clear). gain/se are the party's (totals; only the ratio matters),
// net/netSe the buyer's, df/netDf the degrees of freedom of the two errors (level.mjs errorsAt). At z = 0 neither may be below 0 and one must be above 0.
export const acceptBoth = (gain, se, net, netSe, z, df, netDf) => {
    const party = errorsAt(z, df) * se, buyer = errorsAt(z, netDf) * netSe, clear = (v, e) => v > 0 && v >= e, notLoss = (v, e) => v >= -e / 2;
    return (clear(gain, party) && notLoss(net, buyer)) || (clear(net, buyer) && notLoss(gain, party));
};
