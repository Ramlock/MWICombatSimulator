// The one ± of the What-if search: every figure with an error is shown with its range at the search's own level (--sure, level.mjs; 99 % for a search from before it), by
// Student's t at the runs that figure has. The report (core.mjs, levers/skills.mjs, charm.mjs), the records of the rounds and the window all ask this file, so one gain never reads
// with two different ±. Pure. Code doc: docs/codebase/whatif-runner.md, "One ±".
import { halfWidth } from './rounds.mjs';

export { halfWidth };

export const USUAL_COVERAGE = 0.99;

// The level a stored result was searched at.
export const coverageOf = (result) => (Number.isFinite(result?.rounds?.coverage) ? result.rounds.coverage : USUAL_COVERAGE);

// Each error field of a result and the field that holds its degrees of freedom.
export const DF_OF = { se: 'df', sePerUser: 'df', sharedSePerUser: 'df', buyerNetSe: 'buyerNetDf', netSe: 'netDf', gainSe: 'gainDf', dayOneSe: 'dayOneDf' };

// The runs an older record says it rests on (it holds no degrees of freedom): its own count, its list of seeds, or the stage it was last measured at ("8x300": 8 runs of 300 h).
export function runsOf(o) {
    for (const s of [o?.readingSeeds, o?.seeds]) if (Number.isFinite(s)) return s;
    const list = o?.seeds?.result ?? o?.seeds;
    if (Array.isArray(list)) return list.length;
    const at = /^(\d+)x\d/.exec(o?.lastStage ?? o?.stage ?? '');
    return at ? Number(at[1]) : null;
}

// The ± of the error field `key` of a record: { half, oneError }. `within`: the record it belongs to, asked for the runs when it has none itself (a buyer of a set, a player of the
// confirmation). oneError: nothing says how many runs it has, so the ± is the plain standard error and whoever shows it says so.
export function marginOf(o, key, { coverage = USUAL_COVERAGE, within = null } = {}) {
    const se = o?.[key];
    if (!Number.isFinite(se)) return { half: null, oneError: false };
    const df = o[DF_OF[key]], runs = Number.isFinite(df) ? df + 1 : runsOf(o) ?? runsOf(within);
    return runs === null ? { half: se, oneError: true } : { half: halfWidth(se, runs - 1, coverage), oneError: false };
}
