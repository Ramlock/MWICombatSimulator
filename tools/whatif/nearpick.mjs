// The one more check at the limit (docs/codebase/whatif-runner.md, the run limit): a race that ends with nothing standing, only changes stopped at the run limit
// (rounds.mjs stopNear, `out` 'near'), gives the best of them, by the search's own order `rank`, to the check on fresh runs every pick passes. null when a change still
// stands (in the running or set aside), or when none stopped that way.
export function nearPickOf(cands, rank) {
    const left = cands.filter((c) => !c.refuted && !c.timeOnly);
    if (left.some((c) => !c.out)) return null;
    return left.filter((c) => c.out === 'near' && c.est).sort(rank)[0] ?? null;
}
