// The measuring loop of an ability's (or later a skill's) gain per level (design docs/proposals/break-even-payback.md in the project's
// records, section 2 steps 1 to 4 and section 9.1; docs/codebase/payback.md). One loop for books, switches and skills: it knows
// nothing of what a level is worth or costs; the caller gives it `measure` (runs a state) and `stopAt` (the stopping level at a gain
// per level, through payback()).
//
// - First states: +10 and +20 above the start (fewer when the top is nearer), every state on the same seeds as the start, so the
//   evenness check (payback.mjs evenness) takes their difference paired.
// - The gain per level carries its range (± margin errors over the step's levels). stopAt runs at the centre and both ends: levels up to
//   the low end's stop are settled in, past the high end's stop settled out, between them unsettled.
// - A failed pair is a knee only once confirmed: both its states measured again at the next precision, and the pair failing there too
//   (a pair fails on noise alone in about one row in five over a row's few pairs); with no precision left a failure counts at once. A
//   failure that could not change the recommendation (the same stops at both ends of the range with the knee, at the last even step's
//   gain per level, and without it, at the failed step's) is not measured again (a row with no unsettled level gets no more runs) and is no knee: the walk stops below it, the
//   recommendation is the same either way, the row is not marked "not even" and has no knee; its pair is kept with confirmed: false.
// - A knee (9.1 point 8): halve between the last even step and the failed one (a state at the middle, checked by the
//   same evenness walk) until the gap is narrower than the noise can tell apart (margin errors of the last even step over its gain per
//   level, and never under 2 levels); the recommendation reaches at most the last even step; stopAt counts a level's gain only below it.
// - Not flagged, and the centre's stop past the largest step, or unsettled levels: the next state at double the largest step, up to the
//   top (it may lie past the stopping level, only to learn the gain per level; never recommended past a measured level).
// - Unsettled at the top, or after a knee: more seeds on the last even step, a block at a time up to the ceiling (the pick check's flow,
//   sure.mjs SURE_BLOCK up to SURE_MAX). At the ceiling the row recommends the settled-in levels and shows the rest as a range.
// - No unsettled level: no more runs, however noisy the gain.
// - A knee is believed only after one look past it (pastStop below), for a caller that gives `reach`, and only where the recommendation differs with the
//   stop and without it: gains come in steps, and two steps apart read as a stop.
import { evenness, stoppingLevel } from '../../src/whatif/payback.mjs';
import { SURE_BLOCK, SURE_MAX } from './sure.mjs';
import { errorsAt } from './rounds.mjs';

// ---- The changes, as payback() takes them (design section 3) ----
// Books on an ability held now, at level `from` with XP `xpNow` and `perDay` XP a day from casting: changeAt(level) is the change of
// having `level` instead of today: the books' cost, no day-one gain of its own, one lead (the levels bought, shrinking as casting
// brings today's ability up). costAt(level) and xpAfter(level): the books to reach it and the XP they leave. knee: a level or undefined.
export const booksChangeAt = ({ xpNow, perDay, costAt, xpAfter, perLevel, knee }) => (level) => ({
    cost: costAt(level), gain: 0,
    leads: [{ gainPerLevel: perLevel, knee, with: { xp: xpAfter(level), perDay }, without: { xp: xpNow, perDay } }],
});
// A switch to a new ability (one book teaches it at level 1, XP 0; more books raise it): changeAt(level >= 1). dayOne: the gain per
// day of the new ability at level 1 against today (measured; it holds the old ability's loss at its level today, likely negative).
// Two leads: the new ability's levels as they come (from the bought level, `newPerDay` XP a day) against level 1, and the old ability's
// levels given up (frozen where it is today, against where casting would have taken it: a lead below 0). The losing days are counted.
export const switchChangeAt = ({ dayOne, costAt, xpAfter, newPerDay, newPerLevel, newKnee, oldXp, oldPerDay, oldPerLevel, oldKnee }) => (level) => ({
    cost: costAt(level), gain: dayOne,
    leads: [
        { gainPerLevel: newPerLevel, knee: newKnee, with: { xp: xpAfter(level), perDay: newPerDay }, without: { xp: 0, perDay: 0 } },
        { gainPerLevel: oldPerLevel, knee: oldKnee, with: { xp: oldXp, perDay: 0 }, without: { xp: oldXp, perDay: oldPerDay } },
    ],
});
// The stopping level of a change (payback.mjs stoppingLevel, levels one at a time while the next one alone pays back within `limit`):
// `from` today's level (0 for a switch: not held), changeAt(level), the experience table. The whole level and its stoppingLevel record.
export const stopOf = ({ from, changeAt, limit, table }) => stoppingLevel({ from, changeAt, limit, measuredTo: Infinity, table });

// The levels to buy when the budget does not reach the ones worth buying, by the gains already measured: one rule for a books row, a switch and a loadout's abilities.
// parts: [{ from, to, perLevel, costAt(level) }], one per ability (to: the level worth buying); fits(levels): whether the budget pays for them together. Returns the
// levels, `to` itself when the budget reaches it, or null when nothing fits. One level at a time leaves, the one that gives least for its Coin; then whatever still
// fits comes back, the one that gives most for its Coin first. One ability alone: the highest level that fits.
export function levelsWithin(parts, fits) {
    const at = parts.map((p) => p.to), worth = (i, level) => parts[i].perLevel / (parts[i].costAt(level) - parts[i].costAt(level - 1));
    while (!fits(at)) {
        const open = at.map((_, i) => i).filter((i) => at[i] > parts[i].from);
        if (!open.length) return null;
        at[open.reduce((a, i) => (worth(i, at[i]) < worth(a, at[a]) ? i : a))]--;
    }
    for (;;) {
        const open = at.map((_, i) => i).filter((i) => at[i] < parts[i].to && fits(at.map((l, j) => (j === i ? l + 1 : l))));
        if (!open.length) return at;
        at[open.reduce((a, i) => (worth(i, at[i] + 1) > worth(a, at[a] + 1) ? i : a))]++;
    }
}

export const FIRST_STEPS = [10, 20];
export const MAX_STATES = 24; // a guard only: doublings to 200, a knee's halvings and the precisions stay under it

// The first states for `room` levels above the start: +10 and +20, or the top and half of it when the top is nearer.
export function firstSteps(room) {
    const second = Math.min(FIRST_STEPS[1], room), first = Math.min(FIRST_STEPS[0], Math.floor(second / 2));
    return [...new Set([first, second])].filter((x) => x > 0);
}

// The precisions a row's states are measured at, cheapest first (the Manager's reply 2 on the first block): `block` seeds at
// `firstHours`, the hours doubled up to `fullHours` (the pick check's), then `block` seeds more at a time up to `max` (sure.mjs). A row
// moves to the next precision only while it has unsettled levels and no bigger step is left (9.1 points 2 and 3).
export function precisions({ firstHours, fullHours, block = SURE_BLOCK, max = SURE_MAX }) {
    const out = [];
    for (let h = Math.min(firstHours, fullHours); ; h = Math.min(fullHours, 2 * h)) { out.push({ k: block, h }); if (h >= fullHours) break; }
    for (let k = 2 * block; k <= max; k += block) out.push({ k, h: fullHours });
    return out;
}

// room: the levels above the start that exist (top - start). measure(levels, k, h): a Promise of the state `levels` above the start on k
// seeds of h hours (h undefined: the caller's own): { levels, gain, se, samples } (gain per day against the start, samples { seed: gain }), or null when a stop ended the runs.
// stopAt(perLevel, knee, end): the levels the recommendation reaches above the start at that gain per level (knee: the levels above the
// start past which the gain is zero, or null; end: 'low' | 'centre' | 'high', the end of the range asked, for a caller whose change has
// another measured figure with its own range, a switch's day-one gain; perLevel may be 0 or below: the caller's change then pays nothing
// per level). Returns null on a stop, else:
// { steps, seeds, perLevel, perLevelLow, perLevelHigh, mark, knee, stops: { low, centre, high }, levels, upTo, measuredTo, runs }:
// levels = the settled-in levels (the recommendation), upTo = the high end's stop (levels > levels: a range); both never past measuredTo,
// the largest measured step (the last even one after a knee); mark 'even' | 'notEven' | 'assumed' (payback.mjs evenness); knee
// { from, to } in levels above the start, or null; runs = the states measured, in order ({ levels, seeds, hours }).
// margin: the errors at each end of a range (level.mjs errorsAt, at the seeds read); even: the errors inside which two steps count as even (a test of the shape, not of a gain: the same at every level).
// schedule: the precisions in order (precisions() above); default: `block` seeds up to `max`, at the caller's hours.
// reach(levels): the most levels above the start the change can carry it to by the limit when it buys `levels`; given, a knee is looked past before it is believed.
// lookAlways: look past every knee, for a caller that cannot say yet what hangs on it. The result's `stop`: 'real' | 'false' (no knee then: `stoppedAt` is where the
// gain seemed to stop) | null (no knee, or not looked past).
export async function measureLadder({ room, measure, stopAt, reach = null, lookAlways = false, margin = 2, even = 2, block = SURE_BLOCK, max = SURE_MAX, schedule = null }) {
    const plan = schedule ?? Array.from({ length: Math.floor(max / block) }, (_, i) => ({ k: (i + 1) * block, h: undefined }));
    const empty = { steps: [], seeds: 0, hours: null, perLevel: null, perLevelLow: null, perLevelHigh: null, mark: null, knee: null, stops: { low: 0, centre: 0, high: 0 }, levels: 0, upTo: 0, measuredTo: 0, runs: [] };
    if (!(room >= 1)) return empty;
    const at = new Map(), runs = [];
    let prec = 0, fence = Infinity, failed = null, confirmed = false; // fence: the lowest step a failed pair stops the walk at; a knee once found is kept (below)
    const errorsOf = (s) => errorsAt(margin, (s.samples ? Object.keys(s.samples).length : plan[prec].k) - 1);
    const shown = (s) => ({ levels: s.levels, gain: s.gain, se: s.se, seeds: s.samples ? Object.keys(s.samples).length : null });
    const failedAt = new Map(); // a failed step's levels -> the precisions its pair failed at
    const run = async (levels) => { const { k, h } = plan[prec], s = await measure(levels, k, h); if (s === null) return false; at.set(levels, s); runs.push({ levels, seeds: k, hours: h ?? null }); return true; };
    // The walk over the steps below the fence. A failed pair is a suspect (returned, to be measured again at the next precision) until it
    // has failed at two precisions, or at the last one; then it lowers the fence to its failed step. The fence never rises: a halving
    // state or more seeds on the last even step re-judge only the steps below it, so a later noisy pass between the halves cannot carry
    // the walk past a knee once found.
    const judge = () => {
        for (;;) {
            const steps = [...at.values()].filter((s) => s.levels < fence).sort((a, b) => a.levels - b.levels), ev = evenness(steps, { margin: even });
            if (!ev.flagged) return { steps, ev, suspect: null };
            const seen = failedAt.get(ev.knee.to) ?? new Set();
            seen.add(prec); failedAt.set(ev.knee.to, seen);
            if (seen.size < 2 && prec < plan.length - 1) return { steps, ev, suspect: ev.knee };
            fence = ev.knee.to; failed = ev.pairs.at(-1); confirmed = true;
        }
    };
    const stopsOf = (s, m, knee) => Object.fromEntries([['low', -1], ['centre', 0], ['high', 1]].map(([end, sg]) => [end, stopAt((s.gain + sg * m * s.se) / s.levels, knee, end)]));
    // The one look past a confirmed knee: at the furthest the change can carry the levels with no stop, and at least twice the step that failed. A real stop gives no
    // more there than at the failed step, which lies at the stop or past it (a failed step that gave more a level than the last even one is no stop at all: then no
    // more than at the last even step). More, by more than the error of the two on the same seeds, may still be a real stop a little further than it was read (a pair that
    // failed on noise below it): so once more halfway, and only when the gain still grows from there to the end is the stop false, and a level worth that gain over all
    // those levels. Returns 'real', 'false', null (nothing hangs on it: not looked), or undefined on a stop of the runs.
    const pastStop = async (last, to) => {
        const f = at.get(to), m = errorsOf(last), free = [stopsOf(last, m, null), stopsOf(f, errorsOf(f), null)], held = [stopsOf(last, m, last.levels), stopsOf(f, errorsOf(f), last.levels)];
        if (!lookAlways && !['low', 'high'].some((end) => free.some((x) => x[end] !== held[0][end]))) return null;
        const far = Math.min(room, Math.max(2 * to, reach(Math.max(...free.map((x) => x.high)))));
        if (far > to && !await run(far)) return undefined;
        const top = at.get(far), moreThan = (low) => {
            const more = Object.keys(top.samples).filter((s) => s in low.samples).map((s) => top.samples[s] - low.samples[s]), mean = more.reduce((a, x) => a + x, 0) / more.length;
            return mean > errorsAt(margin, more.length - 1) * Math.sqrt(more.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, more.length - 1) / more.length);
        };
        if (!moreThan(f.gain / f.levels > last.gain / last.levels ? last : f)) return 'real';
        const mid = Math.round((to + far) / 2);
        if (mid > to && mid < far) { if (!await run(mid)) return undefined; if (!moreThan(at.get(mid))) return 'real'; }
        return 'false';
    };
    for (const l of firstSteps(room)) if (!await run(l)) return null;
    for (let guard = 0; ; guard++) {
        const { steps, ev, suspect } = judge();
        if (suspect) {
            // It matters when the two readings stop elsewhere at either end of the range: the knee's (the last even step's gain per level,
            // the gain stopping there) and no knee's (the failed step's gain per level, going on: the earlier step may be the one that read
            // low). A knee changes a stop below it too: it caps the levels casting brings later.
            const f = at.get(suspect.to), m = errorsOf(ev.lastEven ?? f), mf = errorsOf(f);
            const matters = [-1, 1].some((sg) => { const end = sg < 0 ? 'low' : 'high';
                return stopAt(ev.perLevel + sg * m * ev.perLevelSe, suspect.from, end) !== stopAt((f.gain + sg * mf * f.se) / f.levels, null, end); });
            if (matters && guard < MAX_STATES) { // confirm the failed pair: both its states again, at the next precision
                prec++;
                if (!await run(suspect.from) || !await run(suspect.to)) return null;
                continue;
            }
            fence = suspect.to; confirmed = matters; failed = { ...ev.pairs.at(-1), confirmed }; // the guard spent (it matters): it counts as it is
            continue;
        }
        const flagged = fence < Infinity;
        const last = ev.lastEven, m = errorsOf(last), largest = steps.at(-1).levels, knee = flagged ? { from: last.levels, to: fence } : null;
        const tell = Math.max(2, ev.perLevel > 0 ? m * last.se / ev.perLevel : Infinity);
        // The knee's place matters only when the stops differ with the knee at either end of its bracket, at either end of the range (a knee
        // changes a stop below it too: it caps the levels casting brings later). Otherwise no halving (no unsettled level, no more runs).
        const kneeMatters = flagged && confirmed && [-1, 1].some((sg) => { const end = sg < 0 ? 'low' : 'high', p = ev.perLevel + sg * m * ev.perLevelSe;
            return stopAt(p, knee.to, end) !== stopAt(p, knee.from, end); });
        if (guard < MAX_STATES && kneeMatters && knee.to - knee.from > tell) {
            if (!await run(Math.round((knee.from + knee.to) / 2))) return null;
            continue;
        }
        const measuredTo = largest; // the last even step after a knee
        const ends = { low: ev.perLevel - m * ev.perLevelSe, centre: ev.perLevel, high: ev.perLevel + m * ev.perLevelSe };
        const stops = Object.fromEntries(Object.entries(ends).map(([key, p]) => [key, stopAt(p, flagged ? knee.from : null, key)]));
        const unsettled = stops.low < stops.high;
        if (guard < MAX_STATES && !flagged && largest < room && (stops.centre > largest || unsettled)) {
            if (!await run(Math.min(2 * largest, room))) return null;
            continue;
        }
        if (guard < MAX_STATES && unsettled && prec < plan.length - 1) {
            prec++;
            if (!await run(last.levels)) return null;
            continue;
        }
        const look = flagged && confirmed && reach ? await pastStop(last, fence) : null;
        if (look === undefined) return null;
        if (look === 'false') { // no stop: the gain per level is the furthest state's, settled as above (a bigger step, then more seeds)
            for (;;) {
                const top = at.get(Math.max(...at.keys())), m2 = errorsOf(top), s2 = stopsOf(top, m2, null), se = top.se / top.levels, p = top.gain / top.levels;
                let next = null;
                if (Math.floor(s2.centre) > top.levels && top.levels < room) next = Math.min(2 * top.levels, room);
                else if (s2.low < s2.high && prec < plan.length - 1) { prec++; next = top.levels; }
                if (next !== null) { if (!await run(next)) return null; continue; }
                const levels = Math.min(s2.low, top.levels);
                return { steps: [...steps, top].map(shown), seeds: plan[prec].k, hours: plan[prec].h ?? null, perLevel: p, perLevelSe: se, perLevelLow: p - m2 * se, perLevelHigh: p + m2 * se, mark: 'even', knee: null, stop: 'false', stoppedAt: last.levels, pairs: [...ev.pairs, failed], stops: s2, levels, upTo: Math.max(levels, Math.min(s2.high, top.levels)), measuredTo: top.levels, runs };
            }
        }
        const levels = Math.min(stops.low, measuredTo), upTo = Math.max(levels, Math.min(stops.high, measuredTo));
        const mark = flagged && confirmed ? 'notEven' : ev.mark, pairs = flagged ? [...ev.pairs, failed] : ev.pairs;
        return { steps: steps.map(shown), seeds: plan[prec].k, hours: plan[prec].h ?? null, perLevel: ev.perLevel, perLevelSe: ev.perLevelSe, perLevelLow: ends.low, perLevelHigh: ends.high, mark, knee: confirmed ? knee : null, stop: look, pairs, stops, levels, upTo, measuredTo, runs };
    }
}
