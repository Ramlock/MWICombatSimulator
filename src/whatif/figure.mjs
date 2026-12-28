// How sure a what-if figure is. A figure (the party gain or the buyer's gain of a candidate) rests on a number of runs (seeds). It is shown from its first run
// (hasFigure); under FIGURE_MIN_SEEDS runs its range is very wide, so it is marked as rough (isRough: greyed in the tables, a hollow mark on the chart), sorted after the
// firm ones, and never offered to "Accept current winner" (showsFigure). Shared by the window (panel.mjs, history.mjs) and the search core
// (tools/whatif/core.mjs), so all read the same rule from one place. Display only: no choice of the search reads it but the user's own Accept.
export const FIGURE_MIN_SEEDS = 4;

// The runs a rounds-table row's figure rests on: the first look's rows (status 'first'), the changes stopped at the run limit ('near') and a row that still shows the race's own
// figure (`own`: it has not enough fresh runs yet) rest on the search's own seeds, any other row on its fresh reading seeds; a row with no run (`tooFew`) has none.
export const figureSeeds = (row) => (row.tooFew ? 0 : row.own || row.status === 'first' || row.status === 'near' ? row.seeds : row.readingSeeds);

// True when the row has a figure to draw: at least one run (a row with an unknown count, from an older result, counts as drawn).
export const hasFigure = (row) => { const n = figureSeeds(row); return !(Number.isFinite(n) && n < 1); };

// True when that figure is a rough one: under FIGURE_MIN_SEEDS runs, or the race's own figure standing in for fresh runs that are not there yet.
export const isRough = (row) => { const n = figureSeeds(row); return row.own === true || (Number.isFinite(n) && n < FIGURE_MIN_SEEDS); };

// True when the leader's figure is shown as a firm figure: it has the runs for one (not rough) and its range does not reach 0 (the window writes a figure
// whose range reaches 0 as "≈ 0", and the core's row status says 'zero' then). The window's "Accept current winner" is offered only for such a
// leader, so the pick the user takes is the figure the user saw. Read by the search core (acceptTakes) so the button and the pick share one rule.
export const showsFigure = (row) => hasFigure(row) && !isRough(row) && row.status !== 'zero';
