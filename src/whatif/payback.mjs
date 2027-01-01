// The buyer's payback, in one place: the report window (src/whatif/panel.mjs) and the search (tools/whatif/core.mjs, optimize.mjs,
// sure.mjs, rounds.mjs) read it from here, so the figure shown and the figure the limit is checked on are the same.
// The rule (docs/proposals/break-even-payback.md in the project's records, sections 1 and 2; docs/codebase/payback.md):
// - Today is the base: levels, uses per day and XP per hour are today's; nothing else is bought; prices stay today's.
// - The level clock: an ability's level moves by its uses per day (0.1 XP per use), a combat skill's by its XP per hour, against
//   the game's experience table; whole levels only, up to the game's top level (200).
// - A change is a cost, a gain on day one (per day, may be negative) and, for each ability or skill it touches, a lead: whole levels
//   ahead (or behind) on each later day against not making the change, worth a gain per whole level per day.
// - The payback is the first point at which the summed difference (day-one gain plus gain per level times the lead, day by day,
//   losing days counted) covers the cost. One function, payback(); paybackDays and overPaybackLimit are its no-lead case.

// XP one cast of an ability gives that ability.
export const ABILITY_XP_PER_USE = 0.1;
// The XP a number of casts gives (a run's, an hour's, a day's): the one place the rule is applied; the results' ability list reads it too (src/abilityExp.mjs).
export const abilityXp = (casts) => casts * ABILITY_XP_PER_USE;

// The horizon (design section 5): "no limit" on the Payback limit is a cap of 5 years; past it market prices alone will have moved
// too far for a payback to mean anything.
export const HORIZON_DAYS = 5 * 365;

// ---- The level clock ----
// table: the game's experience table (tools/whatif/levelExperienceTable.json `table`): table[i - 1] is the total XP to reach level i,
// so its length is the top level. Passed in, not imported, so this file stays plain for the page's bundle.

// The whole level for a total XP: the highest level whose total the XP reaches (1 at XP 0), never past the table's top.
export function levelAt(xp, table) {
    let lo = 0, hi = table.length - 1; // the last index whose total is reached
    if (!(xp >= table[0])) return 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (table[mid] <= xp) lo = mid; else hi = mid - 1; }
    return lo + 1;
}

// A clock: XP now and XP gained per day. The two ways the game gives XP to what the payback follows.
export const abilityClock = (xp, usesPerDay) => ({ xp, perDay: abilityXp(usesPerDay) });
export const skillClock = (xp, xpPerHour) => ({ xp, perDay: xpPerHour * 24 });

// A clock may have an `extra`: { perDay, days }, more XP a day for its first days only, which stays afterwards (a week of MooPass: tools/whatif/moopass.mjs).
export const xpOn = (clock, day) => clock.xp + clock.perDay * day + (clock.extra ? clock.extra.perDay * Math.min(day, clock.extra.days) : 0);

// The whole level of a clock `day` days from now (a day may be fractional).
export const levelOn = (clock, day, table) => levelAt(xpOn(clock, day), table);
export const abilityLevelOn = (xp, usesPerDay, day, table) => levelOn(abilityClock(xp, usesPerDay), day, table);
export const skillLevelOn = (xp, xpPerHour, day, table) => levelOn(skillClock(xp, xpPerHour), day, table);

// The days until a clock reaches its next whole level, from now; null when it never does (no XP coming in, or the top level reached).
export function daysToNextLevel(clock, table) {
    const lv = levelAt(clock.xp, table);
    return clock.perDay > 0 && lv < table.length ? (table[lv] - clock.xp) / clock.perDay : null;
}

// The first whole day index after `day` on which the clock's level, read at the middle of that day, differs from its level at the
// middle of `day`; Infinity when it never moves again (no XP coming in, or the top level reached).
function nextMove(clock, day, table) {
    if (!Number.isFinite(clock.xp)) throw new Error('payback: a clock without its XP'); // (the search below would never end)
    const lv = levelOn(clock, day + 0.5, table);
    if (!(clock.perDay > 0) || lv >= table.length) return Infinity;
    let d = Math.max(day + 1, Math.ceil((table[lv] - clock.xp) / clock.perDay - 0.5));
    while (d - 1 > day && levelOn(clock, d - 0.5, table) > lv) d--; // floating safety: the analytic day, checked against the clock itself
    while (levelOn(clock, d + 0.5, table) === lv) d++;
    return d;
}

// The moment after `day` at which the clock reaches its next whole level, a part of a day; Infinity when it never does. For a change with an `extra` clock: its lead
// is hours long, and a reading once a day would see most of it or none by chance.
const MOMENT = 1e-6; // days
function nextMoment(clock, day, table) {
    if (!Number.isFinite(clock.xp)) throw new Error('payback: a clock without its XP');
    const lv = levelOn(clock, day + MOMENT, table), { perDay: more = 0, days = 0 } = clock.extra ?? {};
    if (!(clock.perDay > 0) || lv >= table.length) return Infinity;
    const need = table[lv] - clock.xp, soon = need / (clock.perDay + more);
    return Math.max(day + MOMENT, soon <= days ? soon : (need - more * days) / clock.perDay);
}

// ---- The one function ----
// change: { cost, gain, leads: [{ gainPerLevel, with: clock, without: clock }] }
//   cost: what the change costs, once. gain: the gain per day on day one, before any lead (may be negative; 0 for books alone).
//   leads: one per ability or skill the change touches; its lead on a day is levelOn(with) - levelOn(without), read at the middle
//   of the day (whole levels), worth gainPerLevel per whole level per day. A lead's `knee` (optional, a level): the gain stops there
//   (design 9.1 point 8), so a level past it counts as the knee itself, for the levels bought and the levels that come by themselves alike.
// opts: { table (needed when there are leads), maxDays (the most days looked at; default no end) }.
// Returns the payback in days, or null: null for no cost, a gain that is not a number, or a summed difference that never covers
// the cost within maxDays. Each day's difference accrues evenly through that day, so the figure is the exact crossing point:
// for a change with no lead it is cost / gain (today's figure), and with a lead its ceiling is the first whole day whose summed
// difference covers the cost (the books report's break-even day). The design's "payback day" is the ceiling of what this returns;
// the limit is checked on the figure itself.
export function payback(change, { table, maxDays = Infinity } = {}) {
    const { cost, gain } = change;
    if (!(Number.isFinite(cost) && cost > 0) || !Number.isFinite(gain)) return null;
    let sum = 0;
    for (const { from, to, perDay } of spans(change, { table, maxDays })) {
        if (perDay > 0 && sum + perDay * (to - from) >= cost) return from + (cost - sum) / perDay;
        if (to === Infinity) return null;
        sum += perDay * (to - from);
    }
    return null;
}

// The days of a change from its first on, in stretches of one gain per day: { from, to, perDay, levels } (levels: each lead's own, in order), up to maxDays (the last one ends at Infinity with no
// maxDays and no clock that moves again). None when a lead's gain per level is not a number.
function* spans({ gain, leads = [] }, { table, maxDays = Infinity }) {
    if (leads.length && !table) throw new Error('payback: a change with a lead needs the experience table');
    if (leads.some((l) => !Number.isFinite(l.gainPerLevel))) return;
    const clocks = leads.flatMap((l) => [l.with, l.without]);
    const lv = (l, clock, mid) => Math.min(levelOn(clock, mid, table), l.knee ?? Infinity);
    const exact = clocks.some((c) => c.extra), next = exact ? nextMoment : nextMove; // whole days read at their middle, or every level at its moment
    let day = 0;
    while (day < maxDays) {
        const mid = day + (exact ? MOMENT : 0.5);
        const levels = leads.map((l) => lv(l, l.with, mid) - lv(l, l.without, mid));
        const perDay = leads.reduce((a, l, i) => a + l.gainPerLevel * levels[i], gain);
        const end = Math.min(maxDays, ...clocks.map((c) => next(c, day, table))); // the difference holds from `day` up to `end`
        yield { from: day, to: end, perDay, levels };
        day = end;
    }
}

// The payback in days for a change with no lead: the cost over the buyer's gain per day. null unless both are above 0 (a free change
// has nothing to pay back, a change with no positive buyer's gain never does).
export const paybackDays = (cost, buyerNet) => payback({ cost, gain: buyerNet });

// Whether a change pays back too slowly for the limit (days; 0, null or undefined = no limit). A free change (cost 0) always passes;
// a change with a cost and no positive buyer's gain has no payback and is over the limit.
export function overPaybackLimit(cost, buyerNet, limit) {
    if (!(limit > 0) || !(cost > 0)) return false;
    const days = paybackDays(cost, buyerNet);
    return days === null || days > limit;
}

// ---- A payback as it is shown ----
// Every payback a player reads, in the window and in the report file, is in the unit that reads well and has no decimals: "under" a day; under 60 days whole
// days, the payback day (the ceiling, the first whole day the change has paid for itself); under two years whole months (30.44 days); then whole years; past
// the horizon "over" 5 years. up: the figure is an upper bound (shown after "≤"), so months and years round up too, never below the bound itself. Display only: every comparison, sort and limit reads the days themselves. Not a number: null.
const MONTH_DAYS = 365.25 / 12;
export function paybackUnit(days, up = false) {
    const round = up ? Math.ceil : Math.round;
    if (typeof days !== 'number' || !Number.isFinite(days)) return null;
    if (days > HORIZON_DAYS) return { unit: 'over', n: Math.round(HORIZON_DAYS / 365) };
    if (days < 1) return { unit: 'under', n: 1 };
    if (days < 60) return { unit: 'days', n: Math.ceil(days) };
    if (days < 730) return { unit: 'months', n: round(days / MONTH_DAYS) };
    return { unit: 'years', n: round(days / 365.25) };
}

// ---- The evenness check (section 2) ----
// steps: the measured steps of one ability or skill, by level step ascending: [{ levels, gain, se, samples? }] (e.g. +10, +20, +40 ...;
// gain per day against the start, se its standard error; samples, optional: { <seed>: that seed's gain }, the per-seed differences
// against the start on the seed's own start run). Each step is checked against the one before it: the earlier gain against the later
// gain scaled to the earlier step's levels (the +10 gain against half the +20 gain), within `margin` (2) times the standard error of
// their difference. When both steps carry samples on two or more common seeds (the search runs every state of one ability on the same
// seeds, tools/whatif/ladder.mjs), the difference and its true error are taken on those seeds, paired: per seed a - k b, its mean and
// sd / sqrt(n). Otherwise the two errors are taken as independent: sqrt(se_a^2 + (k se_b)^2). The first step that fails ends the
// check: nothing past it is used.
// A check that could not have failed is not called even (design 9.1 point 5): a pair passes "assumed" when both flat shapes would also
// have passed, all of the later step's gain inside the earlier one (a = b) and none of it (a = 0), so it tested nothing.
// Returns { perLevel, perLevelSe, lastEven, flagged, pairs, mark, knee }: perLevel = the last even step's gain over its levels, perLevelSe
// its error over its levels; lastEven = that step; flagged = a step failed (the gain is not even: "for us to rethink our strategy");
// pairs = each check made ({ from, to, diff, seDiff, paired, even, assumed }); mark = 'notEven' (flagged), 'even' (some pair passed
// that could have failed) or 'assumed' (no pair could have failed, one step alone included); knee = flagged: { from, to }, the levels of
// the last even step and of the failed one (the gain stops between them), else null. With no steps: perLevel null, mark null.
export function evenness(steps, { margin = 2 } = {}) {
    for (let i = 1; i < steps.length; i++) if (!(steps[i].levels > steps[i - 1].levels)) throw new Error('evenness: steps must rise in levels');
    if (steps.some((s) => !(s.levels > 0) || !Number.isFinite(s.gain) || !(s.se >= 0))) throw new Error('evenness: each step needs levels > 0, a gain and an error');
    if (!steps.length) return { perLevel: null, perLevelSe: null, lastEven: null, flagged: false, pairs: [], mark: null, knee: null };
    const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
    const pairs = [];
    let last = steps[0], flagged = false;
    for (let i = 1; i < steps.length; i++) {
        const a = steps[i - 1], b = steps[i], k = a.levels / b.levels;
        const common = a.samples && b.samples ? Object.keys(a.samples).filter((s) => s in b.samples) : [];
        let diff, seDiff, later;
        const paired = common.length >= 2;
        if (paired) {
            const d = common.map((s) => a.samples[s] - k * b.samples[s]);
            diff = mean(d); seDiff = Math.sqrt(d.reduce((s, v) => s + (v - diff) ** 2, 0) / (d.length - 1) / d.length);
            later = mean(common.map((s) => b.samples[s]));
        } else { diff = a.gain - b.gain * k; seDiff = Math.sqrt(a.se * a.se + (b.se * k) ** 2); later = b.gain; }
        const even = Math.abs(diff) <= margin * seDiff;
        const assumed = even && Math.max(k, 1 - k) * Math.abs(later) <= margin * seDiff;
        pairs.push({ from: a.levels, to: b.levels, diff, seDiff, paired, even, assumed });
        if (!even) { flagged = true; break; }
        last = b;
    }
    const mark = flagged ? 'notEven' : pairs.some((p) => p.even && !p.assumed) ? 'even' : 'assumed';
    return { perLevel: last.gain / last.levels, perLevelSe: last.se / last.levels, lastEven: last, flagged, pairs, mark, knee: flagged ? { from: last.levels, to: pairs.at(-1).to } : null };
}

// Whether a change that costs nothing (or frees Coin: a cost below 0) loses no Coin over maxDays: with the Coin it frees, its days' differences add up to 0 or
// more. False when its gain is not a number.
function losesNothing(change, opts) {
    let sum = Math.max(0, -change.cost), any = false;
    for (const { from, to, perDay } of spans(change, opts)) { any = true; if (perDay !== 0) sum += perDay * (to - from); }
    return any && sum >= 0;
}

// Whether a change is worth making: it pays back within maxDays, or, when it costs nothing, it loses no Coin over them.
export const worthIt = (change, opts) => (change.cost > 0 ? payback(change, opts) !== null : losesNothing(change, opts));

// The days until a change that is worth making has earned what it cost, or null when it is not: payback() for one with a cost; for one with none, 0 when it never
// stands below today's setup, else the day from which it no longer does (it loses at first, while its levels come).
export function breakEven(change, opts) {
    if (!worthIt(change, opts)) return null;
    if (change.cost > 0) return payback(change, opts);
    let sum = Math.max(0, -change.cost), day = 0;
    for (const { from, to, perDay } of spans(change, opts)) {
        const next = perDay === 0 ? sum : sum + perDay * (to - from);
        if (sum < 0 && next >= 0) day = from - sum / perDay;
        sum = next;
    }
    return day;
}

// How much each lead of a change weighs in its summed difference: at the end of every stretch (the last one at maxDays), the whole levels ahead added up day by
// day since the start, one figure per lead: [{ day, levelDays: [...] }]. The sum up to `day` is gain x day plus each lead's gain per level x its levelDays.
export function leadDays(change, opts) {
    const sum = (change.leads || []).map(() => 0), out = [];
    for (const { from, to, levels } of spans(change, opts)) { levels.forEach((n, i) => { sum[i] += n * (to - from); }); out.push({ day: to, levelDays: [...sum] }); }
    return out;
}

// ---- The stopping level (section 2, "What is recommended") ----
// Levels one at a time while the next level alone still pays back within the limit; the top level is the only other end.
// opts: { from (the level today), changeAt(level) -> the change of having `level` instead of today (a change as payback() takes,
//   its leads in the same order and with the same `without` clocks at every level), limit (days: the Payback limit, or the horizon
//   when there is none), measuredTo (the highest level measured: today's level plus the largest step), table, top (default the
//   table's top level) }.
// The next level alone is the change from level n to n + 1: the cost and day-one gain between them, each lead's `with` at n + 1
// against its `with` at n. Returns { level, levels, cost, payback, pastMeasured }: level = where the recommendation stops (from when
// not even one level pays back); levels = level - from; cost and payback = the whole change to that level (payback null with no
// level); pastMeasured = the level lies past measuredTo (the search measures further, part 2).
// A next level that costs nothing more (the books already bought reach it) has no payback to judge: it is taken as long as it loses no Coin over the
// limit, and the walk goes on to the next level that does cost something.
export function stoppingLevel({ from, changeAt, limit, measuredTo, table, top = table.length }) {
    const alone = (a, b) => ({ cost: b.cost - a.cost, gain: b.gain - a.gain, leads: (b.leads || []).map((l, i) => ({ ...l, without: a.leads[i].with })) }); // the lead keeps its knee
    const today = { cost: 0, gain: 0, leads: (changeAt(from + 1).leads || []).map((l) => ({ ...l, with: l.without })) };
    let level = from, at = today;
    while (level < top) {
        const next = changeAt(level + 1);
        if (!worthIt(alone(at, next), { table, maxDays: limit })) break;
        level++; at = next;
    }
    return { level, levels: level - from, cost: at.cost, payback: level > from ? payback(at, { table }) : null, pastMeasured: level > measuredTo };
}
