// How sure a search must be (--sure, in %: the window's slider): one level for its three uses, the range shown with a figure, ruling a change out and the check before a change is
// advised, and the run limits that go with it. Pure. Code doc: docs/codebase/whatif-runner.md, "How sure".
//
// A multiplier of an error is a number (so many errors, whatever the runs: the searches before the level, and an explicit --z) or a function of the degrees of freedom
// (Student's t at the level); rounds.mjs errorsAt reads both, so every decision has one code path.
// Without --sure a search keeps the levels all searches had before it: ranges at 99 %, ruled out at 3 errors, advised at 2. So an old command line, a stored search that goes on
// and a page that does not know the level get what they always got. An explicit old flag (--z, --pause-mult, --coverage, --near-runs, --confirm-seeds) wins over the level's own value.
import { tMult, normCdf } from './rounds.mjs';
import { SURE_BLOCK, SURE_MAX } from './sure.mjs';

export const SURE_LOW = 90, SURE_HIGH = 99.999, SURE_USUAL = 99;
export const BEFORE = Object.freeze({ sure: null, z: 2, pauseMult: 3, coverage: 0.99, nearRuns: 8, checkMax: SURE_MAX, confirmSeeds: 16 });

// The two-sided multiplier of the normal distribution, the one of Student's t at very many runs.
export function normalMult(coverage) {
    let lo = 0, hi = 10;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (2 * normCdf(m) - 1 < coverage) lo = m; else hi = m; }
    return (lo + hi) / 2;
}

// ---- The run limits ----
// The half width of the range of a mean of `n` runs, in spreads of one run.
const halfWidth = (coverage, n) => tMult(coverage, n - 1) / Math.sqrt(n);
// The runs at which a range at `coverage` is as narrow as one at the usual level is after `usual` runs: a limit of so many runs at 99 % tells apart what it always did at every level.
export function runsFor(coverage, usual) {
    const aim = halfWidth(SURE_USUAL / 100, usual) * (1 + 1e-9);
    let n = 2;
    while (halfWidth(coverage, n) > aim) n++;
    return n;
}
// The most runs of a check, in its blocks: as narrow a range as the check had at 2 errors after SURE_MAX runs.
export function checkMaxFor(coverage) {
    const aim = BEFORE.z / Math.sqrt(SURE_MAX);
    let n = SURE_BLOCK;
    while (halfWidth(coverage, n) > aim) n += SURE_BLOCK;
    return n;
}

// Everything that follows from the level (`sure`, in %; null or none: BEFORE).
const memo = new Map();
export function levelOf(sure) {
    if (sure == null) return BEFORE;
    const pct = Number(sure);
    if (!(pct >= SURE_LOW && pct <= SURE_HIGH)) throw new Error(`--sure: how sure the search must be, in %, from ${SURE_LOW} to ${SURE_HIGH}`);
    if (!memo.has(pct)) {
        const coverage = Number((pct / 100).toFixed(8)), normal = normalMult(coverage);
        memo.set(pct, Object.freeze({
            sure: pct, coverage, pauseMult: normal, z: (df) => (Number.isFinite(df) && df > 0 ? tMult(coverage, df) : normal),
            nearRuns: runsFor(coverage, BEFORE.nearRuns), checkMax: checkMaxFor(coverage),
            confirmSeeds: Math.max(BEFORE.confirmSeeds, runsFor(coverage, BEFORE.confirmSeeds)), // (never fewer: the last measure of all the changes together is one reading, not a limit)
        }));
    }
    return memo.get(pct);
}
