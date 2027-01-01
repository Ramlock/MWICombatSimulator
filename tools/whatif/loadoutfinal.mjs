// The last stage of the ability loadout search (docs/codebase/whatif-loadout.md, "The final check"): the loadouts that came out of loadoutsearch.mjs, each at
// the character's own levels, with the books worth buying and the levels casting brings, as one change that pays back in so many days. Pure decisions: the
// core gives it the runs (`measure`), and buys the one it recommends as a step of the plan (loadoutNow, core.mjs takeStep).
//
// One loadout is one change against the setup as it stands (payback.mjs):
//   cost    the books it takes over what the character has (levers/houses.mjs booksChange): the first book of an ability it does not know, and the levels
//           whose books each pay back by themselves (books.mjs abilityLadder, one ability at a time, the rest of the loadout held)
//   gain    a day, on the day bought: the loadout with those levels against the setup as it is, measured as one state, so abilities that work together or
//           against each other are in it
//   leads   each of its abilities growing by casting from the level bought; and the held abilities, whose growth the character gives up
// It is "in" when it pays back inside the limit even at the low end of its range (2 errors), as a level of the books stage is. All on the pick check's seeds.
// Every loadout at the first precision, then one precision at a time only the one to recommend and those that could still take its place (finalCheck).
import { XP, BOOK_OF, booksChange } from './levers/houses.mjs';
import { abilityLadder, perDayOf } from './books.mjs';
import { levelsWithin } from './ladder.mjs';
import { errorsAt } from './rounds.mjs';
import { worthIt, breakEven, leadDays } from '../../src/whatif/payback.mjs';

export const MARGIN = 2; // errors at each end of the range, the ladder's own margin; a search with a level of its own gives its `margin` (level.mjs errorsAt)

const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;
const errorOf = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1) / v.length) : 0; };
const minus = (a, b) => Object.fromEntries(Object.keys(a).filter((s) => s in b).map((s) => [s, a[s] - b[s]]));

// Reads asked for at the same time go out as one batch, so several ladders side by side keep every core busy. `ensure(list)`: runs the states [{ ops, k, h }],
// null on a stop. Returns run(state), a Promise of what ensure answered for the batch the state was in.
export function batched(ensure) {
    let waiting = [], going = false;
    const tick = () => new Promise((r) => setTimeout(r, 0));
    async function flush() {
        await tick();
        while (waiting.length) {
            const now = waiting; waiting = [];
            try { const ok = await ensure(now.map((x) => x.state)); for (const x of now) x.done(ok); } catch (e) { for (const x of now) x.fail(e); }
            await tick(); // the ladders that got theirs ask for their next one
        }
        going = false;
    }
    return (state) => new Promise((done, fail) => { waiting.push({ state, done, fail }); if (!going) { going = true; flush(); } });
}

// ---- The change of one loadout, as payback() takes it ----
// row: { gain (on the day bought), slopes: [{ perLevel, knee, xp (after its books), perDay }], held: what the abilities held at the search's start give up
// (books.mjs booksForPlayer `held`) }; xpNow: { <ability>: the XP it has in the plan so far, when an earlier step bought its books }; undone: the buyer's gain of the
// plan's steps this loadout takes back.
export function changeOf(row, { cost, xpNow = {}, undone = 0 }) {
    return {
        cost, gain: row.gain - undone,
        leads: [
            ...row.slopes.map((s) => ({ gainPerLevel: s.perLevel, knee: s.knee, with: { xp: s.xp, perDay: s.perDay }, without: { xp: s.xp, perDay: 0 } })),
            ...row.held.map((h) => ({ gainPerLevel: h.perLevel, knee: h.knee, with: { xp: h.xp, perDay: 0 }, without: { xp: xpNow[h.ability] ?? h.xp, perDay: h.perDay } })),
        ],
    };
}
// `a` in place of `b`: what it costs more, and earns more.
const instead = (a, b) => ({ cost: a.cost - b.cost, gain: a.gain - b.gain, leads: [...a.leads, ...b.leads.map((l) => ({ ...l, gainPerLevel: -l.gainPerLevel }))] });

// The one loadout to recommend of [{ change }]: from the cheapest up, a dearer one takes the place of the best so far when what it costs more is worth paying by
// itself (worthIt: the rule a next level of an ability is bought by). null when none is worth making.
export function bestOf(list, limit) {
    const opts = { table: XP, maxDays: limit };
    let best = null;
    for (const x of [...list].sort((a, b) => a.change.cost - b.change.cost)) if (worthIt(best ? instead(x.change, best.change) : x.change, opts) && worthIt(x.change, opts)) best = x;
    return best;
}

// One loadout's readings less another's, as spreadOf takes them (its leads in the order of instead()).
const flip = (s) => ({ perLevel: -s.perLevel, samples: Object.fromEntries(Object.entries(s.samples).map(([seed, x]) => [seed, -x])) });
const lessRow = (a, b) => ({ samples: minus(a.samples, b.samples), slopes: [...a.slopes, ...a.held, ...[...b.slopes, ...b.held].map(flip)], held: [] });

// The summed difference of a change by the limit, with its range: { end: { sum, e (`margin` errors), slope and day1 (its two parts, one error each) }, covers }.
// The error of the summed difference on a day: the day bought's gain over all its days, and every lead's gain per level over its level-days, added up seed by
// seed (they share the runs they are measured against).
function spreadOf(row, change, limit, margin) {
    const all = [...row.slopes, ...row.held], knots = leadDays(change, { table: XP, maxDays: limit }), cost = Math.max(change.cost, 0);
    const known = all.map((s, i) => ({ s, i })).filter(({ s }) => Object.keys(s.samples).length), seeds = known.length ? Object.keys(known[0].s.samples).filter((x) => known.every(({ s }) => x in s.samples)) : [];
    const gainSe = errorOf(Object.values(row.samples)), errors = errorsAt(margin, Math.min(Object.keys(row.samples).length, seeds.length || Infinity) - 1); // (two errors added: the fewer runs of the two)
    const at = knots.map(({ day, levelDays }) => {
        const sum = change.gain * day + levelDays.reduce((a, d, i) => a + d * all[i].perLevel, 0);
        const slope = seeds.length ? errorOf(seeds.map((x) => known.reduce((a, { s, i }) => a + s.samples[x] * levelDays[i], 0))) : 0, day1 = gainSe * day;
        return { sum, slope, day1, e: errors * Math.hypot(slope, day1) };
    }), end = at.at(-1);
    // Whether the end `sg` of the range (-1 low, 1 high), with `more` Coin on top, covers the cost.
    return { end, covers: (sg, more = 0) => !!end && (change.cost > 0 ? at.some((x) => x.sum + more + sg * x.e >= cost) : end.sum + more + sg * end.e >= 0) };
}
// How sure the reading is: { status, bySlopes (whether the gains per level make its range wider than the day bought's gain does) }.
//   in        even the low end (`margin` errors) pays back inside the limit
//   small     even the high end earns less a day than `floor`, the smallest gain worth showing (the pick check's rule)
//   out       even the high end does not pay back
//   unsettled none of them yet
function sureOf(row, change, { limit, floor, margin }) {
    const { end, covers } = spreadOf(row, change, limit, margin);
    if (!end) return { status: 'out' };
    const top = end.sum + end.e;
    const status = covers(-1) && worthIt(change, { table: XP, maxDays: limit }) ? 'in' : !covers(1) ? 'out' : top / limit < floor ? 'small' : 'unsettled';
    return { status, bySlopes: end.slope > end.day1 };
}

// What more an ability's books may turn out to be worth by the limit, over what the ladder (books.mjs abilityLadder) settled at its precisions: bought up to where they
// would stop at the most a level may be worth, with no knee, less the levels bought at the same worth a level (up to the knee, if it has one), each with the price of its
// books taken off. A ladder read at the first precisions only may stop too early by its noise alone.
function roomOf({ xp, perDay }, ladder, from, limit) {
    const value = (level, perLevel, knee) => perLevel * (leadDays({ cost: 0, gain: 0, leads: [{ gainPerLevel: perLevel, knee, with: { xp: ladder.xpAfter(level), perDay }, without: { xp, perDay: 0 } }] }, { table: XP, maxDays: limit }).at(-1)?.levelDays[0] ?? 0) - ladder.changeAt(level).cost;
    const to = from + ladder.r.levels, top = Math.max(to, ladder.stopAt(ladder.high)), now = value(to, ladder.high, ladder.r.mark === 'notEven' ? ladder.knee : undefined);
    return Math.max(0, value(top, ladder.high) - now);
}

// The order the loadouts are listed in: the soonest to pay back first, then the larger gain.
export const soonestFirst = (a, b) => (a.payback ?? Infinity) - (b.payback ?? Infinity) || (b.gain ?? -Infinity) - (a.gain ?? -Infinity);

// opts:
// - player, setup (as it stands), best (result.loadout[player].best), owned (levers/houses.mjs ownedAbilities), listed (whether the character's list of learned
//   abilities is known: without it a book count is an upper figure), held (books.mjs booksForPlayer `held`, measured for every held ability)
// - buy(item): the unit price; affordable(cost): whether the player can pay it; limit: days; floor: the smallest gain a day worth showing
// - measure(ops, k, h): { samples (the buyer's gain a day by seed against the setup as it stands), uses (casts a day by ability, null when not known) }, or null
// - schedule: the precisions (ladder.mjs precisions)
// Every ability of every loadout has a ladder of its own, so they are read one precision at a time: first each loadout at the first precision only; then the one to recommend, and
// each whose high end could still take its place (couldBeat), at one precision more, asked again after each. The one to recommend ends with its ladders at every precision, so the
// number of its books is settled as a row of the books stage is.
// Returns the rows, one per loadout, the ones that pay back soonest first, or null on a stop. row.status: sureOf's, or 'noSeller' | 'castsUnknown'. row.depth: the precisions its
// ladders had; row.quick: not all of them.
export async function finalCheck({ player, setup, best, owned, listed, held, buy, affordable, limit, floor, measure, schedule, margin = MARGIN, onRows = () => {} }) {
    const heldNow = (setup.abilities || []).filter((a) => a?.abilityHrid), first = schedule[0];
    const rows = best.map((b) => {
        const put = b.ops.filter((o) => o.op === 'ability' && o.ability);
        const abilities = put.map((o) => { const own = owned[o.ability]; return { index: o.index, ability: o.ability, known: own?.level ?? 0, from: own?.level ?? 1, xp: own?.xp ?? 0 }; });
        const opsAt = (level) => b.ops.map((o) => (o.op === 'ability' && o.ability ? { ...o, level: level[o.ability] } : o));
        return { id: b.id, special: b.special, abilities: b.abilities, triggers: b.triggers, put: abilities, opsAt, base: Object.fromEntries(abilities.map((a) => [a.ability, a.from])) };
    });
    const unknown = heldNow.some((a) => !held.some((h) => h.ability === a.abilityHrid));
    let stopped = false;

    const emptied = (row, i) => row.opsAt(row.base).some((o) => o.op === 'ability' && o.index === i); // the loadout leaves this slot empty

    // One loadout, its ladders at the precisions of `plan`: each ability's levels about the loadout at the levels known now, then the loadout with the levels bought, as one state.
    async function measureRow(row, plan) {
        if (unknown) { row.status = 'castsUnknown'; return; }
        const missing = row.put.find((a) => !a.known && !Number.isFinite(buy(BOOK_OF[a.ability]?.hrid)));
        if (missing) { row.status = 'noSeller'; row.missing = missing.ability; return; }
        const start = await measure(row.opsAt(row.base), first.k, first.h);
        if (!start) { stopped = true; return; }
        if (!start.uses) { row.status = 'castsUnknown'; return; }
        const raised = (a, levels) => row.opsAt({ ...row.base, [a.ability]: a.from + levels });
        // The gain per level by seed of one ability, `levels` above its known level, against the loadout at the known levels.
        const stepOf = (a) => async (levels, k, h) => {
            const [one, at] = await Promise.all([measure(row.opsAt(row.base), k, h), measure(raised(a, levels), k, h)]);
            return one && at ? { samples: minus(at.samples, one.samples), uses: at.uses } : null;
        };
        const ladders = await Promise.all(row.put.map((a) => (a.from >= XP.length ? { top: true } : abilityLadder({ ability: a.ability, from: a.from, xp: a.xp, unit: BOOK_OF[a.ability] ? buy(BOOK_OF[a.ability].hrid) : Infinity, perDay: perDayOf(start.uses, a.ability), limit, schedule: plan, measure: stepOf(a) }))));
        if (ladders.some((l) => l === null)) { stopped = true; return; }
        // The levels worth buying, or those the budget pays for: the loadout is measured as it would be bought.
        const worth = row.put.map((a, i) => ({ from: a.from, to: ladders[i].top ? a.from : a.from + ladders[i].r.levels, perLevel: ladders[i].r?.perLevel ?? 0, costAt: (level) => (ladders[i].top ? 0 : ladders[i].changeAt(level).cost) }));
        const loadoutAt = (to) => [0, 1, 2, 3, 4].map((i) => { const j = row.put.findIndex((a) => a.index === i); return j >= 0 ? { abilityHrid: row.put[j].ability, level: to[j] } : emptied(row, i) ? null : setup.abilities?.[i] ?? null; });
        const bought = levelsWithin(worth, (to) => { const price = booksChange(setup.abilities, loadoutAt(to), owned, buy); return !price.known || affordable(price); }) ?? worth.map((w) => w.to);
        const levelsAt = (at) => row.put.map((a, i) => {
            const l = ladders[i], to = at[i];
            return { index: a.index, ability: a.ability, known: a.known, to, ...(to < worth[i].to ? { byBudget: worth[i].to } : {}), upTo: l.top ? to : a.from + l.r.upTo, mark: l.top ? null : l.r.mark, knee: l.r?.knee ? { from: a.from + l.r.knee.from, to: a.from + l.r.knee.to } : null, perLevel: l.r?.perLevel ?? 0, perLevelSe: l.r?.perLevelSe ?? 0 };
        });
        // What the row buys, at these levels: its changes, its loadout, its price and its books.
        const buyAt = (at) => {
            const levels = levelsAt(at), loadout = loadoutAt(at), price = booksChange(setup.abilities, loadout, owned, buy);
            if (!listed && price.cost > 0 && row.put.some((a) => !a.known)) price.costBound = 'upper';
            return { levels, ops: row.opsAt(Object.fromEntries(levels.map((l) => [l.ability, l.to]))), loadout, price, books: levels.reduce((n, l, i) => n + (row.put[i].known ? 0 : 1) + (ladders[i].top ? 0 : ladders[i].books(l.to)), 0) };
        };
        Object.assign(row, buyAt(bought));
        const day = await measure(row.ops, first.k, first.h);
        if (!day) { stopped = true; return; }
        row.slopes = row.put.map((a, i) => { const l = ladders[i], read = stepOf(a); return l.top ? { perLevel: 0, samples: {}, xp: a.xp, perDay: 0, last: 0 } : { perLevel: l.r.perLevel, knee: l.knee, samples: l.samples, xp: l.xpAfter(bought[i]), perDay: perDayOf(day.uses, a.ability), last: l.last, hours: l.r.hours, read: async (k, h) => (await read(l.last, k, h))?.samples }; });
        row.held = held.map((h) => ({ ...h, read: async (k, hours) => (await measure([{ op: 'abilityLevel', player, index: h.slot, delta: h.last }], k, hours))?.samples }));
        row.at = 0; row.slopesAt = 0;
        row.depth = plan.length; row.quick = row.depth < schedule.length;
        row.room = row.quick ? row.put.reduce((t, a, i) => t + (ladders[i].top ? 0 : roomOf({ xp: a.xp, perDay: perDayOf(start.uses, a.ability) }, ladders[i], a.from, limit)), 0) : 0;
        // The same loadout with fewer levels, for a budget an earlier step of the plan spent a part of (canPay(loadout)): no run, the gain on the day bought less the levels left
        // out at what the ladders say one is worth. The plan reads it again on fresh seeds before it buys it (confirmRow), as every row. null: nothing fits.
        const made = new Map();
        row.within = (canPay) => {
            const at = levelsWithin(worth.map((w, i) => ({ ...w, to: bought[i] })), (to) => canPay(loadoutAt(to)));
            if (!at) return null;
            if (at.every((l, i) => l === bought[i])) return row;
            if (!made.has(at.join())) {
                const less = row.slopes.map((s, i) => ({ s, n: bought[i] - at[i] })).filter((x) => x.n > 0);
                const fewer = { ...row, ...buyAt(at), full: row, confirmed: false, slopes: row.slopes.map((s, i) => (ladders[i].top ? s : { ...s, xp: ladders[i].xpAfter(at[i]) })) };
                fewer.samples = Object.fromEntries(Object.entries(row.samples).map(([seed, g]) => [seed, g - less.reduce((t, { s, n }) => t + n * (s.samples[seed] ?? s.perLevel), 0)]));
                fewer.gain = mean(Object.values(fewer.samples)); fewer.gainSe = errorOf(Object.values(fewer.samples));
                settle(fewer);
                fewer.payback = breakEven(fewer.change, { table: XP, maxDays: limit });
                made.set(at.join(), fewer);
            }
            return made.get(at.join());
        };
        read(row, day.samples);
    }
    function read(row, samples) {
        row.samples = samples; row.gain = mean(Object.values(samples)); row.gainSe = errorOf(Object.values(samples)); row.seeds = Object.keys(samples).length; row.hours = schedule[row.at].h;
        settle(row);
    }
    function settle(row) { row.change = changeOf(row, { cost: row.price.cost }); row.sure = sureOf(row, row.change, { limit, floor, margin }); row.status = row.sure.status; }
    // One more reading of an unsettled loadout, of what makes its range wide: the day bought's gain (up to the pick check's ceiling), or every gain per level (up
    // to the pick check's hours on the first block's seeds: ten states a loadout). false when neither can be read better, null on a stop.
    async function refine(row) {
        const canDay = row.at < schedule.length - 1, canSlopes = schedule[row.slopesAt + 1]?.k === first.k && [...row.slopes, ...row.held].some((s) => s.last);
        if (canSlopes && (row.sure.bySlopes || !canDay)) {
            // (a gain per level its ladder already read at that precision or a better one stays as it is)
            const { k, h } = schedule[++row.slopesAt], sharper = (s) => { const n = Object.keys(s.samples).length; return n < k || (n === k && (s.hours ?? 0) < h); };
            const list = [...row.slopes, ...row.held].filter((s) => s.last && sharper(s)), got = await Promise.all(list.map((s) => s.read(k, h)));
            if (got.some((g) => !g)) return null;
            list.forEach((s, i) => { s.samples = Object.fromEntries(Object.entries(got[i]).map(([seed, g]) => [seed, g / s.last])); s.hours = h; s.perLevel = mean(Object.values(s.samples)); });
            settle(row);
            return true;
        }
        if (!canDay) return false;
        const { k, h } = schedule[++row.at], day = await measure(row.ops, k, h);
        if (!day) return null;
        read(row, day.samples);
        return true;
    }

    // Of a loadout not read at every precision: whether its high end pays back at all, and whether it could take the place of `b` as bestOf chooses (what the dearer of the
    // two costs more is worth paying by itself).
    const couldPay = (r) => { const s = spreadOf(r, r.change, limit, margin); return s.covers(1, r.room) && (s.end.sum + s.end.e + r.room) / limit >= floor; };
    const couldBeat = (r, b) => (r.change.cost > b.change.cost ? spreadOf(lessRow(r, b), instead(r.change, b.change), limit, margin).covers(1, r.room) : !spreadOf(lessRow(b, r), instead(b.change, r.change), limit, margin).covers(-1, -r.room));

    // (onRows: the loadouts read so far, after each new reading; for the window alone)
    const seen = () => { if (!stopped) onRows(rows.filter((r) => r.status)); };
    await Promise.all(rows.map(async (r) => { await measureRow(r, schedule.slice(0, 1)); seen(); }));
    if (stopped) return null;
    // Only what could be recommended is read again: the best of those standing until it is settled in, then, with none that pays back at its centre, the
    // unsettled one with the highest high end.
    const spent = new Set(), topOf = (r) => r.gain + errorsAt(margin, r.seeds - 1) * r.gainSe;
    for (;;) {
        const payable = rows.filter((r) => !spent.has(r) && r.price?.known && affordable(r.price)); // (one precision more can change the price)
        const pick = bestOf(payable.filter((r) => ['in', 'unsettled'].includes(r.status)), limit);
        const next = pick ?? payable.filter((r) => r.status === 'unsettled' || (r.quick && couldPay(r))).sort((a, b) => topOf(b) - topOf(a))[0];
        if (!next) break;
        const again = payable.filter((r) => r.quick && (r === next || (pick && couldPay(r) && couldBeat(r, pick))));
        if (again.length) {
            await Promise.all(again.map((r) => measureRow(r, schedule.slice(0, r.depth + 1))));
            if (stopped) return null;
            seen();
            continue;
        }
        if (next.status === 'in') break;
        const more = await refine(next);
        if (more === null) return null;
        if (!more) spent.add(next);
        else seen();
    }
    for (const r of rows) if (r.change) r.payback = breakEven(r.change, { table: XP, maxDays: limit });
    return rows.sort(soonestFirst);
}

// The check of a loadout before it is bought, on runs it was not chosen on: finalCheck picks the best of several on one set of runs, and the best of several reads better there
// than it is. Its gain on the day bought is read again by `measure` (other seeds than finalCheck's), a block at a time until its range says yes or no, and takes the place of the
// one it was chosen by. The gains per level stay as its ladders read them. The row is then `confirmed` when it still pays back at the low end of its range, else its status says why
// not ('unsettled' when `max` seeds cannot tell). Resolves to whether it is confirmed, or null on a stop.
export async function confirmRow(row, { measure, limit, floor, block, max, hours, margin = MARGIN }) {
    for (let k = block; ; k += block) {
        const got = await measure(row.ops, k, hours);
        if (!got) return null;
        row.samples = got.samples; row.gain = mean(Object.values(got.samples)); row.gainSe = errorOf(Object.values(got.samples)); row.seeds = k; row.hours = hours;
        row.change = changeOf(row, { cost: row.price.cost });
        row.status = sureOf(row, row.change, { limit, floor, margin }).status;
        if (row.status !== 'unsettled' || k + block > max) break;
    }
    row.payback = breakEven(row.change, { table: XP, maxDays: limit });
    return row.confirmed = row.status === 'in';
}

// What to buy now of a character's checked loadouts, on the plan as it stands: { row, cost (booksChange's), change, payback }, or null. now: { abilities (the
// plan's), xpNow, undone (changeOf), taken (the auras the other members hold), affordable(cost) }. The books the plan bought for an ability the loadout leaves out
// are not bought after all, as for every change to a slot already changed.
export function loadoutNow(rows, { owned, buy, limit, abilities, xpNow, undone, taken, affordable }) {
    const list = rows.filter((r) => r.status === 'in' && !taken.has(r.special)).map((row) => {
        const cost = { ...booksChange(abilities, row.loadout, owned, buy), ...(row.price.costBound ? { costBound: 'upper' } : {}) };
        return { row, cost, change: changeOf(row, { cost: cost.cost, xpNow, undone }) };
    }).filter((x) => x.cost.known && affordable(x.cost));
    const best = bestOf(list, limit);
    return best ? { ...best, payback: breakEven(best.change, { table: XP, maxDays: limit }) } : null;
}

// The rows as the budget left can pay for them: each that pays back and is now too dear at the levels it still reaches, each that fits again as it was measured. fits(loadout).
export function rowsWithin(rows, fits) {
    return rows.map((r) => {
        const full = r.full ?? r;
        if (full.status !== 'in' || !full.within) return full;
        const now = full.within(fits);
        return now?.status === 'in' ? now : full;
    });
}

// A row as the result carries it.
export const rowOf = (player, r) => ({
    player, id: r.id, special: r.special, abilities: r.abilities, triggers: r.triggers, status: r.status, ...(r.missing ? { missing: r.missing } : {}), ...(r.quick ? { quick: true } : {}),
    ...(r.change ? { levels: r.levels, books: r.books, cost: r.price.cost, note: r.price.note, ...(r.price.costBound ? { costBound: r.price.costBound } : {}), gain: r.gain, gainSe: r.gainSe, payback: r.payback, seeds: r.seeds, hours: r.hours, ops: r.ops } : {}),
});
