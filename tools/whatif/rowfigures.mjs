// The figures the window's rows of Search progress open on that no race record carries (docs/codebase/whatif-window.md, "A row's chart and list"). Display only: nothing the search
// chooses reads them, and no run is made for them.
//
// - A race of whole loadouts (`several`, rounds.mjs severalEnd) measures every loadout at one common level, so a gain against the setup would mislead: each of its rows gets how far it
//   stands behind the best one (standBehind).
// - A part that is no race (the real levels, the setup as it is, the final check of the set) has a round record of its own (partRecord), through the same sink as a race's, so it is
//   stored, sent, resumed and read back as those are. It has one round: a later record of the part takes the earlier one's place.
import { halfWidth } from './margin.mjs'; // the one ±
import { hasFigure } from '../../src/whatif/figure.mjs';

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
// The mean of a list with its two-sided range at `coverage`; one value has no range.
function rangeOf(list, coverage) {
    const v = mean(list), n = list.length;
    if (n < 2) return [v, null, null];
    const m = halfWidth(Math.sqrt(list.reduce((a, x) => a + (x - v) ** 2, 0) / (n - 1) / n), n - 1, coverage);
    return [v, v - m, v + m];
}

// rows: a pool's rows in the table's order (the best first); valuesOf(id): that row's measure by seed, { seed: value }. Sets behind, behindLow and behindHigh on every row with a figure:
// its measure minus the best one's, paired by seed (0 for the best one itself).
export function standBehind(rows, valuesOf, coverage) {
    const top = rows.find(hasFigure), best = top && valuesOf(top.id);
    if (!best) return;
    for (const row of rows) {
        if (!hasFigure(row)) continue;
        if (row === top) { Object.assign(row, { behind: 0, behindLow: null, behindHigh: null }); continue; }
        const own = valuesOf(row.id) ?? {}, both = Object.keys(own).filter((s) => s in best).map((s) => own[s] - best[s]);
        if (both.length) [row.behind, row.behindLow, row.behindHigh] = rangeOf(both, coverage);
    }
}

// The record of a part that is no race. pools: [{ key, col ('gain', or 'figure' for a value that is no gain), rows: [{ id, desc?, player?, value, error (of the mean; df: its degrees of freedom, seeds - 1 without) or pm (its margin), seeds, status?, missing? }] }].
export function partRecord(stage, goal, coverage, pools) {
    return { part: true, round: 1, stage, goal, pools: pools.filter((p) => p.rows.length).map((p) => ({ key: p.key, size: p.rows.length, sortedBy: p.col ?? 'gain', leaders: p.rows.map(({ value, error, df, pm, seeds, ...r }) => {
        const has = Number.isFinite(value), m = pm ?? halfWidth(error, df ?? seeds - 1, coverage);
        return { ...r, seeds: has ? seeds : 0, readingSeeds: has ? seeds : 0, tooFew: !has, value: has ? value : null, low: has && m !== null ? value - m : null, high: has && m !== null ? value + m : null };
    }) })) };
}

// The rows of a player's loadouts at the real levels (loadoutfinal.mjs, loadoutparty.mjs), as a part record has them; `descOf`: its text.
export const loadoutFigures = (list, descOf) => list.map((r) => ({ id: r.id, player: r.player, ...(r.levels ? { desc: descOf(r) } : { abilities: [r.special, ...r.abilities].filter(Boolean) }), value: r.gain, error: r.gainSe, df: r.gainDf, seeds: r.seeds, status: r.status, ...(r.missing ? { missing: r.missing } : {}) }));
