// The short first look of a race with very many candidates (the coffee stage: every whole set of three coffees per player). Code doc:
// docs/codebase/whatif-runner.md, "The short first look".
//
// Round 1 of a race gives every candidate two runs of --unit-hours (50), before any can leave. Most coffee sets are behind by far more than that
// precision tells apart, so each set is first measured with a few short runs (--look-runs of --look-hours), and only a set that is clearly behind
// leaves on them: the race's own cut (rounds.mjs eliminate), at the race's own certainty, with the error of the set's own short runs. What stays goes
// through the race as before, from round 1, on long runs. A set never leaves without runs of its own, and one that left as 'beaten' comes back by the
// race's own rules (releaseOut, reopen) when what beat it leaves; it then gets its long runs like any other.
//
// The look ends nothing: no tie, no run limit, no lock and no reading seeds. Its runs have a block of seeds of their own, so every later run of the race
// is the run it would have been without a look, and a short run is never averaged with a long one. An estimate made of them carries `look`: the hours of
// a run. Pure but for `ask`, which makes the runs: no page, no clock, no globals.
import { eliminate, stampOut } from './rounds.mjs';

export const LOOK_HOURS = 2, LOOK_RUNS = 5;
// The fights a short run must hold (the mean over the current setup's short runs). A zone's bosses come every tenth fight, so a run of only a few fights
// says how many bosses fell inside it more than how good a setup is, and all its seeds may agree on that: a race in such a zone has no look. Neither has
// one in a dungeon, whose loot comes only at the end of a whole run through it.
export const LOOK_FIGHTS = 100;

// The options --look-runs and --look-hours, checked. `runs` 0: no look. A search whose own runs are no longer than a short one has none, unless
// --look-hours names a length, which is then checked.
export function lookOptions(arg, { unitH }) {
    const runs = Number(arg('look-runs', LOOK_RUNS)), hours = Number(arg('look-hours', LOOK_HOURS));
    if (!(Number.isInteger(runs) && (runs === 0 || runs >= 3))) throw new Error('--look-runs: 0 (no short first look), or a whole number of 3 or more');
    if (arg('look-hours', null) == null && hours >= unitH) return { runs: 0, hours };
    if (runs && !(hours > 0 && hours < unitH)) throw new Error('--look-hours: above 0 and under --unit-hours');
    return { runs, hours };
}

export const fightsPerRun = (cps, hours) => (cps.length ? cps.reduce((a, cp) => a + (cp.encountersPerHour ?? 0), 0) / cps.length * hours : 0);

// The look itself. `cands`: the race's candidates (those with a `k`, already out or refuted have been measured on this base and take no part). `at`:
//   runs, hours, baseMult    a set's short runs, their hours, and the current setup's runs per run of a set (the race's own --base-mult)
//   dungeon, baseKey         whether the zone is a dungeon; the run key of the current setup (a set is looked at once on one base)
//   seeds(k)                 the first k seeds of the look's own block
//   has(c, seed, h)          whether the store holds that run of c
//   longSeeds                the seeds of round 1's long runs: a set the store holds all of them for, and no short run, was measured by a search from before
//                            the look, and goes to round 1 with them
//   ask(list, more)          makes the runs [{ c, seed }] (c null: the current setup): true, or anything else when the search or the stage ended meanwhile
//   baseRuns(seeds)          the checkpoints of the current setup's short runs
//   estimate(c, vs, bs)      the race's estimate on the runs named
//   breathe                  lets the shell's messages in
//   limits(cps)              { goal, mult, byPlayer, order, payLimit, bars } for eliminate(), the bars from the current setup's short runs
//   stamp                    { round, stage, barPct } for stampOut()
// Returns { ended } with what ask() answered when it was not true, else { tried, left, runs, hours } (tried 0: no look was made).
export async function shortLook(cands, at) {
    const { runs, hours } = at, none = { tried: 0, left: 0, runs: 0, hours };
    const fresh = runs && !at.dungeon ? cands.filter((c) => !c.k && !c.out && !c.refuted && c.lookBase !== at.baseKey && !(at.longSeeds.every((s) => at.has(c, s, at.longHours)) && !at.has(c, at.seeds(1)[0], hours))) : [];
    if (!fresh.length) return none;
    const vs = at.seeds(runs), bs = at.seeds(runs * at.baseMult);
    const base = await at.ask(bs.map((seed) => ({ c: null, seed })), false);
    if (base !== true) return { ended: base };
    const cps = at.baseRuns(bs);
    if (fightsPerRun(cps, hours) < LOOK_FIGHTS) return none;
    // Seed by seed over every set, as round 1 asks for its runs.
    const got = await at.ask(vs.flatMap((seed) => fresh.map((c) => ({ c, seed }))), true);
    if (got !== true) return { ended: got };
    for (const c of fresh) { await at.breathe(); c.est = { ...at.estimate(c, vs, bs), look: hours }; c.lookBase = at.baseKey; }
    const limits = at.limits(cps);
    eliminate(fresh, { ...limits, ties: new Map(), nearRuns: 0, oneBeater: true });
    stampOut(fresh, { ...at.stamp, bars: limits.bars, payLimit: limits.payLimit });
    return { tried: fresh.length, left: fresh.filter((c) => !c.out).length, runs: fresh.length * runs + bs.length, hours };
}
