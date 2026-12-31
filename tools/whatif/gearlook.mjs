// A dungeon's gear race has thousands of rows (every item, level, trigger and book a player can buy), far more than runs of 50 hours can be spent on: one run of 12 hours of every row comes
// first, and the best of them race (docs/codebase/whatif-dungeons.md, "Run lengths"). Pure: the core gives each row's figure from its run.
// What a race can pick is decided in three ways, so each has its own best rows: the paid ones by what they gain, the paid ones by what they gain per Coin (the order of the payback) and
// the free ones by what they gain. A row left out has one run and no range: it is behind so many others on that run, not measured as worse than any of them.
export const GEAR_LOOK = { hours: 12, keep: 100, baseRuns: 16 }; // baseRuns: runs of the setup as it is, what the gain per Coin is counted from

const paid = (r) => r.cost > 0;
export const LOOK_ORDERS = [
    { of: paid, by: (r) => r.gain },
    { of: paid, by: (r) => r.gain / r.cost },
    { of: (r) => !paid(r), by: (r) => r.gain },
];
// Whether a look would leave any row out: not when every paid row and every free one fits.
export const needsGearLook = (rows, keep) => keep > 0 && [rows.filter(paid).length, rows.filter((r) => !paid(r)).length].some((n) => n > keep);
// rows: [{ id, cost, gain }]; the ids that go on, the `keep` best of each order.
export function gearGoOn(rows, keep) {
    const go = new Set();
    for (const { of, by } of LOOK_ORDERS) for (const r of rows.filter(of).sort((a, b) => by(b) - by(a) || (a.id < b.id ? -1 : 1)).slice(0, keep)) go.add(r.id);
    return go;
}
