// The last look (core.mjs lookAgain; docs/codebase/whatif-runner.md, "Far jumps and the last look"): which of the far jumps the payback limit ruled out are measured
// once more before the search ends.
import { bounds } from './rounds.mjs';
import { overPaybackLimit } from '../../src/whatif/payback.mjs';

// A far jump whose best case pays back in more than this many times the payback limit gets no last look: it could pay only if its gain grew to more than three times
// its best case through the other changes bought. Chosen, not derived: with every level tried and no cap on the shrines, a look at all of them cost 5 % more simulated hours, and this one under 1 %.
export const LAST_LOOK_REACH = 3;

// `c`: a candidate the payback limit ruled out, its estimate as it was then. The best case is the upper end the cut itself read (rounds.mjs; for a paid change bounds() is per Coin).
export const inReach = (c, { goal, mult, payLimit }) => !overPaybackLimit(c.cost.cost, bounds(c, goal, mult).hi * c.cost.cost, LAST_LOOK_REACH * payLimit);
