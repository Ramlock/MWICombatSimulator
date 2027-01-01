// The books stage of the what-if search: ability books on the abilities held now, and switches to a not-learned ability, each judged
// alone against one start (the baseline after foods and drinks) by the measuring loop (ladder.mjs) and the break-even rule (payback.mjs);
// no "too small to matter" rule. The one the plan is about to buy is read again on fresh seeds first (`checks`; loadoutfinal.mjs confirmRow): the best of many
// rows reads better on the runs that judged them than it is. Design: docs/proposals/break-even-payback.md
// in the project's records, sections 2, 3 and 9.1; docs/codebase/payback.md.
//
// One player at a time; the held abilities first (a switch gives up the held ability of its slot, whose gain per level it needs), then
// the switches. Every state runs on the pick check's seeds (one block at a time up to the ceiling), so the loop's differences are paired.
// The rows carry no figure of their own: the payback is payback() of the change at the recommended level, at the centre gain per level.
import { payback, abilityClock, levelOn, HORIZON_DAYS } from '../../src/whatif/payback.mjs';
import { measureLadder, booksChangeAt, switchChangeAt, stopOf, precisions, levelsWithin } from './ladder.mjs';
import { BOOK_OF, XP, MAX_LEVEL, xpAt, xpOfLearned, booksNeeded, slotOpen } from './levers/houses.mjs';
import { errorsAt } from './rounds.mjs';
import { gameMap } from './gameData.mjs'; // the game maps of the set the rules setting picks
import { playerFit, abilityMisfit } from './stylefit.mjs';
const abilityDetailMap = gameMap('abilityDetailMap'), itemDetailMap = gameMap('itemDetailMap');

// The first block's hours per seed (--books-first-hours), a quarter of the pick check's: on the measured noise by run length it cut the stage's core-hours by more than half against 300 h, with the same recommendations; shorter blocks saved little more for more states per row.
export const BOOKS_FIRST_HOURS = 75;

const short = (h) => String(h).split('/').pop();
const meetsReq = (setup, req = []) => req.every((r) => (setup.player[short(r.skillHrid) + 'Level'] ?? 0) >= r.level);

// The XP a day of an ability from the player's casts a day ({ <ability>: casts }), or null when the casts are not known (uses null: a run recorded before the
// count existed): an unknown count is never read as zero (casting would then never raise the ability, and every lead would look longer than it is). An ability
// the list does not name was never cast: 0.
export const perDayOf = (uses, hrid) => (uses ? abilityClock(0, uses[hrid] ?? 0).perDay : null);

// The level an ability has after `limit` days with this XP and this much more a day: how far a look past a seeming stop goes (ladder.mjs `reach`).
const levelBy = (xp, perDay, limit) => levelOn({ xp, perDay: perDay || 0 }, limit, XP);

// A state's reading as the ladder takes it, from its samples by seed.
function stateOf(levels, s) {
    const v = Object.values(s.samples), m = v.reduce((a, x) => a + x, 0) / v.length, sd = Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1));
    return { levels, gain: m, se: sd / Math.sqrt(v.length), samples: s.samples, uses: s.uses };
}

// opts:
// - player, setup (the player's setup at the start), learned (the exporter's learnedAbilities, or null: switches need it; a held ability
//   without it takes the start of its level as its XP, and its cost is an upper bound)
// - buy(itemHrid): the unit price, or a non-finite number when nothing sells it
// - limit: the Payback limit in days (0 or none: the horizon, HORIZON_DAYS)
// - measure(ops, k, h): a Promise of { samples: { seed: gain per day }, uses } for the state "start + ops" on the first k pick-check seeds
//   of h hours
//   (samples: the buyer's net of the state against the start, per seed; uses: the player's casts a day per ability hrid in that state,
//   null when a run lacks them), or null when a stop ended the runs. ops: [] reads the start itself (samples all 0).
// - firstHours, fullHours: the hours of the first block and of the pick check (ladder.mjs precisions)
// - switches: build the switch rows too (false: the books on held abilities only)
// Returns null on a stop, else { rows, apart, held, checks, within }: checks: Map(row with levels to buy -> the same change as confirmRow takes it: the gain on the day bought with the
// levels in it, what casting adds after them, and the growth given up); within: Map(row with levels to buy -> (canPay(cost)) => { row, check } at the highest level the budget pays for that
// pays back, from the gains already measured (no run): the row itself when it pays for all of it, null when nothing fits; row.byBudget: the level the gain alone would take it to); rows (each judged by the loop), apart (not judged, with the reason) and held, what each held ability gives and
// how fast it grows, by slot (the switches and the loadouts' final check give these up): { slot, ability, xp, perDay, perLevel, knee, samples, last, bookXp }.
// - margin: the errors at each end of a range (level.mjs errorsAt); max: the most seeds of a check (none: ladder.mjs precisions' own)
// - gainsOfAll: measure a held ability nothing sells a book for too (its level still grows by casting); it is listed apart all the same
// Where a row's change goes in the plan's setup as it is now (`abilities`: the player's list): the place of the ability the row was measured on (a held
// ability's levels: that ability; a switch: the one it replaces), which a reorder may have moved. A switch into an empty slot: that slot while it is
// empty. null: a step of the plan took that ability out, or filled that slot, so the row no longer applies.
export function bookSlotNow(row, abilities) {
    const on = row.kind === 'switch' ? row.was?.ability : row.ability;
    if (!on) return abilities?.[row.slot]?.abilityHrid ? null : row.slot;
    const i = (abilities || []).findIndex((a) => a?.abilityHrid === on);
    return i < 0 ? null : i;
}

// The ladder of one ability's levels (ladder.mjs), from the level it has (`from`, with `xp`; a first book leaves level 1, XP 0) up to the last level whose books pay
// back by themselves. unit: one book's price, not a finite number when nothing sells it (the gain per level is measured all the same, no level is bought).
// measure(levels, k, h): a Promise of { samples, uses } for that many levels above `from`, against `from` itself, or null on a stop.
// Returns null on a stop, else { r (measureLadder's), books(level), bookXp, xpAfter(level), changeAt(level): the books' change at the centre gain per level,
// samples: the gain per level by seed at the last even step, last: that step's levels, knee: the level the gain stops at, or undefined, high: the most a level may
// be worth (the high end of its range; after a knee, of every state measured), stopAt(perLevel): the level the books would stop at at that gain per level, no knee }.
export async function abilityLadder({ ability, from, xp, unit, perDay, limit, schedule, measure, margin = 2 }) {
    const bookXp = BOOK_OF[ability]?.abilityBookDetail.experienceGain ?? 1, books = (L) => (L > from ? booksNeeded(xp, L, bookXp) : 0), at = new Map();
    const seen = [], shape = { xpNow: xp, perDay, costAt: (L) => (books(L) ? unit * books(L) : 0), xpAfter: (L) => xp + books(L) * bookXp };
    const changeAt = (p, knee) => booksChangeAt({ ...shape, perLevel: p, knee: knee == null ? undefined : from + knee });
    const r = await measureLadder({
        room: MAX_LEVEL - from, schedule, margin, stopAt: (p, knee) => stopOf({ from, changeAt: changeAt(p, knee), limit, table: XP }).level - from,
        reach: (levels) => levelBy(shape.xpAfter(from + levels), perDay, limit) - from,
        measure: async (levels, k, h) => {
            const s = await measure(levels, k, h);
            if (s === null) return null;
            at.set(levels, s.samples);
            seen.push(stateOf(levels, s));
            return seen.at(-1);
        },
    });
    if (r === null) return null;
    const last = r.steps.at(-1)?.levels ?? 0;
    const high = Math.max(r.perLevelHigh ?? 0, ...(r.mark === 'notEven' ? seen.map((s) => (s.gain + errorsAt(margin, Object.keys(s.samples).length - 1) * s.se) / s.levels) : []));
    return { high, stopAt: (p) => stopOf({ from, changeAt: changeAt(p, null), limit, table: XP }).level, r, books, bookXp, xpAfter: shape.xpAfter, changeAt: changeAt(r.perLevel, r.knee?.from), last, knee: r.knee ? from + r.knee.from : undefined, samples: last ? Object.fromEntries(Object.entries(at.get(last)).map(([s, g]) => [s, g / last])) : {} };
}

export async function booksForPlayer({ player, setup, learned, buy, limit, measure, firstHours, fullHours, switches = true, gainsOfAll = false, margin = 2, max = undefined }) {
    const schedule = precisions({ firstHours, fullHours, max });
    const lim = limit > 0 ? limit : HORIZON_DAYS, rows = [], apart = [], held = {}, checks = new Map(), within = new Map();
    const start = await measure([], schedule[0].k, schedule[0].h);
    if (start === null) return null;
    const result = () => ({ rows, apart, held: Object.values(held), checks, within });
    // A row at the levels the gain is worth, and at fewer when the budget asks for it. rowAt(level): the row that buys up to there; slopeAt(level): what casting adds after that.
    const offer = (rowAt, costAt, slopeAt, { from, to }, gone) => {
        const full = rowAt(to), checkOf = (row, level) => ({ ops: row.ops, price: { cost: row.cost }, slopes: [slopeAt(level)], held: gone ? [gone] : [] });
        rows.push(full);
        if (!full.ops) return;
        checks.set(full, checkOf(full, to));
        within.set(full, (canPay) => {
            const at = levelsWithin([{ from, to, perLevel: full.perLevel, costAt }], ([level]) => level <= from || canPay(costAt(level)))?.[0];
            if (!(at > from)) return null;
            const row = at === to ? rowAt(to) : { ...rowAt(at), byBudget: to };
            return row.payback !== null && row.payback <= lim ? { row, check: checkOf(row, at) } : null;
        });
    };
    const usesNow = start.uses;
    const toLadder = (samplesOf) => async (levels, k, h) => {
        const s = await samplesOf(levels, k, h);
        return s === null ? null : stateOf(levels, s);
    };
    const rowOf = (base, r, from, changeAtCentre, levels = r.levels) => {
        const to = from + levels, at = levels > 0 || base.kind === 'switch' && levels >= 0 ? changeAtCentre(to) : null;
        return {
            ...base, from, to, upTo: from + r.upTo, measuredTo: from + r.measuredTo,
            cost: at ? at.cost : 0, payback: at ? payback(at, { table: XP }) : null,
            perLevel: r.perLevel, perLevelSe: r.perLevelSe, perLevelLow: r.perLevelLow, perLevelHigh: r.perLevelHigh, mark: r.mark,
            knee: r.knee ? { from: from + r.knee.from, to: from + r.knee.to } : null, seeds: r.seeds, hours: r.hours, states: r.runs.length, ...(r.stop ? { stop: r.stop } : {}),
        };
    };

    // ---- The abilities held now ----
    for (const [i, a] of (setup.abilities || []).entries()) {
        if (!a?.abilityHrid) continue;
        const ability = a.abilityHrid, L0 = Number(a.level), book = BOOK_OF[ability], base = { kind: 'abilityLevel', player, slot: i, ability };
        if (!(L0 < MAX_LEVEL)) { held[i] = { slot: i, ability, xp: xpAt(MAX_LEVEL), perDay: 0, perLevel: 0, samples: {}, last: 0, bookXp: 1 }; continue; }
        const unit = book ? buy(book.hrid) : Infinity, sold = Number.isFinite(unit);
        if (!sold) apart.push({ ...base, from: L0, note: book ? `no seller: ${short(book.hrid)}` : 'no ability book' });
        if (!sold && !gainsOfAll) continue;
        const perDay = perDayOf(usesNow, ability);
        if (perDay === null) { if (sold) apart.push({ ...base, from: L0, note: 'casts a day unknown (runs recorded before the count existed): start a new search' }); continue; }
        const ex = learned?.find((l) => l.abilityHrid === ability && Number(l.level) === L0 && xpOfLearned(l) !== null), xpNow = ex ? xpOfLearned(ex) : xpAt(L0);
        const ops = (levels) => [{ op: 'abilityLevel', player, index: i, delta: levels }];
        const ladder = await abilityLadder({ ability, from: L0, xp: xpNow, unit, perDay, limit: lim, schedule, margin, measure: (levels, k, h) => measure(ops(levels), k, h) });
        if (ladder === null) return null;
        const { r, books: nBooks, changeAt } = ladder;
        held[i] = { slot: i, ability, xp: xpNow, perDay, perLevel: r.perLevel, knee: ladder.knee, samples: ladder.samples, hours: r.hours, last: ladder.last, bookXp: ladder.bookXp };
        if (!sold) continue;
        // ops, gain: the change at the recommended level (what the plan buys when the row is taken) and its gain a day on the day bought.
        const rowAt = (level) => { const n = level - L0; return { ...rowOf(base, r, L0, changeAt, n), books: nBooks(level), ...(ex ? {} : { costBound: 'upper' }), ops: n > 0 ? ops(n) : null, gain: r.perLevel * n, gainSe: r.perLevelSe * n }; };
        offer(rowAt, (level) => changeAt(level).cost, (level) => ({ perLevel: r.perLevel, knee: ladder.knee, xp: ladder.xpAfter(level), perDay, samples: ladder.samples }), { from: L0, to: L0 + r.levels }, held[i]);
    }
    if (!switches || !learned) return result();

    // ---- Switches: one row per open slot and not-learned ability that fits it ----
    const known = new Set(learned.filter((l) => Number(l.level) > 0).map((l) => l.abilityHrid));
    const fit = playerFit(setup, itemDetailMap); // the style's own abilities only (houses.mjs bookCands: a misfit is never a candidate)
    const holding = new Set((setup.abilities || []).map((a) => a?.abilityHrid).filter(Boolean));
    for (const [ability, book] of Object.entries(BOOK_OF)) {
        const det = abilityDetailMap[ability];
        if (!det || known.has(ability) || holding.has(ability) || !meetsReq(setup, book.abilityBookDetail.levelRequirements) || abilityMisfit(ability, fit)) continue;
        for (let i = 0; i < 5; i++) {
            if (!slotOpen(setup, i) || !!det.isSpecialAbility !== (i === 0)) continue;
            const was = setup.abilities?.[i]?.abilityHrid ? { ability: setup.abilities[i].abilityHrid, level: Number(setup.abilities[i].level) } : null;
            const base = { kind: 'switch', player, slot: i, ability, was };
            const unit = buy(book.hrid);
            if (!Number.isFinite(unit)) { apart.push({ ...base, note: `no seller: ${short(book.hrid)}` }); continue; }
            const old = was && held[i]?.last ? held[i] : null;
            if (was && !old) { apart.push({ ...base, note: `the replaced ability's gain per level is not known (${apart.find((x) => x.kind === 'abilityLevel' && x.slot === i)?.note ?? 'not measured'})` }); continue; }
            // The day-one state (the new ability at level 1 in the slot) is the ladder's start: each state's gain against it is its gain
            // against the search's start minus the day-one state's, seed by seed. The day-one gain and the new ability's casts a day are read
            // from the day-one state at the loop's current seeds.
            const bookXp = book.abilityBookDetail.experienceGain, nBooks = (L) => booksNeeded(0, L, bookXp, true);
            const ops = (L) => [{ op: 'ability', player, index: i, ability, level: L }];
            let dayOne = null;
            const perLevelAt = new Map(); // levels -> the gain per level by seed, as the last run of that step read it
            const samplesOf = async (levels, k, h) => {
                const one = await measure(ops(1), k, h), at = one && await measure(ops(1 + levels), k, h);
                if (!at) return null;
                const v = Object.values(one.samples), m = v.reduce((a, x) => a + x, 0) / v.length;
                dayOne = { gain: m, se: Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1) / v.length), seeds: v.length, uses: one.uses };
                const samples = Object.fromEntries(Object.entries(at.samples).map(([s, g]) => [s, g - one.samples[s]]));
                perLevelAt.set(levels, Object.fromEntries(Object.entries(samples).map(([s, g]) => [s, g / levels])));
                return { samples, uses: at.uses };
            };
            const changeAt = (p, knee, gain = dayOne.gain) => switchChangeAt({
                dayOne: gain, costAt: (L) => unit * nBooks(L), xpAfter: (L) => (nBooks(L) - 1) * bookXp,
                newPerDay: perDayOf(dayOne.uses, ability) ?? 0, newPerLevel: p, newKnee: knee == null ? undefined : 1 + knee,
                oldXp: old?.xp ?? 0, oldPerDay: old?.perDay ?? 0, oldPerLevel: old?.perLevel ?? 0, oldKnee: old?.knee,
            });
            // The ends of the range carry the day-one gain's range too (its own ± margin errors, the same side): a switch whose favourable
            // end does not pay back is settled out after the first block and gets no more runs (9.1 points 1 and 2).
            const stopAt = (p, knee, end = 'centre') => {
                const gain = dayOne.gain + { low: -1, centre: 0, high: 1 }[end] * errorsAt(margin, dayOne.seeds - 1) * dayOne.se;
                return stopOf({ from: 0, changeAt: changeAt(p, knee, gain), limit: lim, table: XP }).level - 1;
            };
            const r = await measureLadder({ room: MAX_LEVEL - 1, measure: toLadder(samplesOf), stopAt, schedule, margin,
                reach: (levels) => levelBy((nBooks(1 + Math.max(0, levels)) - 1) * bookXp, perDayOf(dayOne.uses, ability), lim) - 1 });
            if (r === null) return null;
            if (perDayOf(dayOne.uses, ability) === null) { apart.push({ ...base, note: 'casts a day unknown (runs recorded before the count existed): start a new search' }); continue; }
            // (level 0: no switch, not even the first book pays back; the row keeps its figures, with no level bought.)
            const one = dayOne, rowAt = (level) => {
                const row = { ...rowOf(base, r, 1, (to) => changeAt(r.perLevel, r.knee?.from, one.gain)(to), level - 1) }, day = { dayOne: one.gain, dayOneSe: one.se, dayOneDf: one.seeds - 1 };
                return level < 1 ? { ...row, to: 0, cost: 0, payback: null, books: 0, ...day, ops: null }
                    : { ...row, books: nBooks(level), ...day, ops: ops(level), gain: one.gain + r.perLevel * (level - 1), gainSe: Math.hypot(one.se, r.perLevelSe * (level - 1)) };
            };
            offer(rowAt, (level) => unit * nBooks(level), (level) => ({ perLevel: r.perLevel, knee: r.knee ? 1 + r.knee.from : undefined, xp: (nBooks(level) - 1) * bookXp, perDay: perDayOf(one.uses, ability), samples: perLevelAt.get(r.steps.at(-1)?.levels) ?? {} }), { from: 0, to: 1 + r.levels }, old);
        }
    }
    return result();
}
