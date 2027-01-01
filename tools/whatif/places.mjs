// The what-if search over places (one place = one planet zone at one tier), pure: no fs, no process, nothing run here. The design is the private
// repo's docs/proposals/whatif-zones-and-tiers.md; the runner drives it (tools/whatif/runner/places-job.mjs), and a page search could drive the same
// module. Code doc: docs/codebase/whatif-places.md.
//
// The order of a run of places:
//   1. first look   every place, on the party as it stands: the base party only, FIGURE_MIN_SEEDS seeds x 50 h each. It only picks the home place.
//   2. home         the place with the best first-look figure for the goal (XP or Profit): the normal search there, with the window's ticks; its
//                   result is applied (its confirmation's changes, `homeOps`), then a closing look measures it (its total).
//   3. second look  every other place, with the home result applied, the same size as the first look. The cut and the survival rule read it.
//                   Only the SEARCHED_PLACES (5) best of them by this look are searched: the rest are dropped here, with their own reason. The
//                   set is fixed: a place dropped later inside it is not replaced. A place where a monster charges is looked at a few times more, each time
//                   with an ability that stops the charge (chargelook.mjs), and stands by the best of its looks: its loadout is the search's to find.
//   4. per place    in descending order of the second-look figure:
//                   - a place with measurable deaths (the look's 99 % range of deaths per player-hour excludes 0) gets a survival search
//                     first (abilities, order, triggers and foods, on the home result) and a closing look of it; with a deaths limit set in the
//                     window, any place whose latest look (this closing look, else its second look) is at or over it is dropped ("dies"); with none (the default), deaths drop no place:
//                     its figure decides (src/whatif/placeKey.mjs, the deaths rule);
//                   - the cut, applied again before each place: a place whose look's upper end plus the allowance (2x the gain the home search
//                     confirmed) is below the best confirmed lower end so far (the closing looks' totals, home included) is dropped;
//                   - otherwise the search with the window's ticks, on the home result (and the survival result), then a closing look: its total.
//   A dropped place can be searched anyway (forced), on top of the 5: it skips the survival rule and the cut.
// The closing look measures a place's final changes on the confirmation's own seeds and hours (16 x 300 h by default), so it reuses the
// confirmation's runs (one run key, runkey.mjs); comparison is on that total, and its deaths decide the survival rule after a survival search.
import { isPlanetZone } from '../../src/zones.mjs';
import { FIGURE_MIN_SEEDS } from '../../src/whatif/figure.mjs';
import { tMult } from './rounds.mjs';

// The place key, the run's fixed values and the deaths rule live in src/whatif/placeKey.mjs, shared with the window.
import { TIERS, SURVIVAL_LEVERS, RECORD_VERSION, SEARCHED_PLACES, hasDeathsRule, hasBestRule, hasChargeRule, standingLook, placeKey, placeOf, deathsMeasurable, deathsLimitOf, runDeathsLimit, survivalDue, overDeathsLimit } from '../../src/whatif/placeKey.mjs';
export { TIERS, SURVIVAL_LEVERS, RECORD_VERSION, SEARCHED_PLACES, hasDeathsRule, hasBestRule, hasChargeRule, standingLook, placeKey, placeOf, deathsMeasurable, deathsLimitOf, runDeathsLimit, survivalDue, overDeathsLimit };
// The first and second looks: the figure minimum of seeds (src/whatif/figure.mjs) at the search's unit hours.
export const LOOK = Object.freeze({ seeds: FIGURE_MIN_SEEDS, hours: 50, from: 1 });
export const COVERAGE = 0.99; // a run of places with no level of its own (--sure, level.mjs)


// Every place of the game map the Rules switch picks (the caller passes it): each planet (isPlanetZone, the one test) in the game's own order, at
// every tier. 72 places (since the 2026-12-23 patch, the Dragon Planet with it).
export function placeList(actionDetailMap, tiers = TIERS) {
    return Object.values(actionDetailMap).filter(isPlanetZone).sort((a, b) => a.sortIndex - b.sortIndex)
        .flatMap((a) => tiers.map((tier) => ({ zone: a.hrid, tier })));
}

// `n` seeds from `from` on.
export const seedsFrom = (from, n) => Array.from({ length: n }, (_, i) => from + i);

// The goal's figure of one run's checkpoint: the party's profit after tax per day, or its EXP per hour (the search's own metric).
export const goalValue = (cp, goal) => (goal === 'exp' ? cp.party.expPerHour : cp.party.profitAfterTaxPerDay);

// A look's figure from its runs' checkpoints (one per seed, at the look's hours): the goal's mean, its standard error, the range at `coverage`
// (a t range, n - 1 degrees of freedom), and deaths per player-hour (the party's deaths per hour over the players) with its range at `coverage`
// (deathsLo, deathsHi: the same t range over the runs' own deaths per player-hour).
export function figureOf(cps, goal, players, coverage = COVERAGE) {
    const n = cps.length;
    if (!n) return null;
    const range = (vs) => {
        const mean = vs.reduce((a, b) => a + b, 0) / n;
        const sd = n > 1 ? Math.sqrt(vs.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : 0;
        const se = sd / Math.sqrt(n), half = n > 1 ? tMult(coverage, n - 1) * se : Infinity;
        return { mean, se, lo: mean - half, hi: mean + half };
    };
    const v = range(cps.map((cp) => goalValue(cp, goal))), d = range(cps.map((cp) => cp.party.deathsPerHour / players));
    return { value: v.mean, se: v.se, lo: v.lo, hi: v.hi, n, hours: cps[0].simHours ?? null, deathsPerPlayerHour: d.mean, deathsLo: d.lo, deathsHi: d.hi };
}

// No place is assumed to gain more than twice what the home search confirmed (a loss or no change counts as 0).
export const allowanceOf = (gain) => 2 * Math.max(0, Number(gain) || 0);
// The cut: null when the place can still win, else why it is dropped.
export const cutOf = (fig, bestLo, allowance) => (bestLo != null && fig.hi + allowance < bestLo ? { hi: fig.hi, allowance, bestLo } : null);

// The home place: the best first-look figure (the first in list order on a tie). With a deaths limit set (a record of this rule, version 2 or later), the
// best first look under it; when no place is under it, the best as without one. An old record picks as it did.
export function pickHome(record) {
    const best = (keep) => {
        let b = null;
        for (const k of record.places) { const f = record.rows[k].first; if (f && keep(f) && (b === null || f.value > record.rows[b].first.value)) b = k; }
        return b;
    };
    const limited = hasDeathsRule(record) && record.deathsLimit != null;
    return (limited && best((f) => !overDeathsLimit(record, f))) || best(() => true);
}

// The best confirmed lower end so far: the closing looks' totals (home included).
export function bestLo(record) {
    let lo = null;
    for (const k of record.places) { const t = record.rows[k].total; if (t && (lo === null || t.lo > lo)) lo = t.lo; }
    return lo;
}

// A new record. places: [{ zone, tier }]; levers: the window's ticks; deathsLimit: the window's deaths limit (null: none); confirm: { seeds, hours,
// from } of the searches' confirmation (the closing look).
export function newRecord({ id, goal, players, places, levers, survivalLevers = SURVIVAL_LEVERS, deathsLimit = null, confirm = { seeds: 16, hours: 300, from: 10001 }, sure = null }) {
    const keys = places.map(placeKey);
    return {
        version: RECORD_VERSION, id, goal, players, levers: [...levers], survivalLevers: [...survivalLevers], deathsLimit, confirm, ...(sure != null ? { sure } : {}),
        look: { ...LOOK }, places: keys, phase: 'first', home: null, homeOps: [], allowance: null, order: [],
        rows: Object.fromEntries(keys.map((k) => [k, { ...placeOf(k), status: 'waiting' }])),
    };
}

// What the run's searches can change about a charge, so what the extra looks may show: 'loadout' (whole loadouts, each ability that stops a charge with that
// trigger too: a planet's search buys one for profit only), 'triggers' (the trigger of an ability already held; the search puts in an ability by itself and changes
// its trigger later, so it does not reach the two together), null (nothing: no extra look).
export const chargeReach = ({ levers, goal }) => (levers.includes('loadout') && goal === 'profit' ? 'loadout' : levers.includes('triggers') ? 'triggers' : null);

// The looks the cut and the deaths limit judge a place by: its latest one, and beside a survival search's closing look (on the loadout as it is) the one with the
// charge stopped that it stands by.
const judgedLooks = (row) => (row.survival?.close ? [row.survival.close, ...(row.charge?.best >= 0 ? [standingLook(row)] : [])] : [standingLook(row)]);

// The changes on top of which a place's next search starts: the home result, then its survival result.
const baseOps = (record, row) => [...record.homeOps, ...(row.survival?.ops ?? [])];

// The next step of a run of places, from its record alone; the driver runs it and folds its outcome back (foldStep).
//   { kind: 'look', name: 'first' | 'second', places, ops }                       a look of these places with `ops` applied
//   { kind: 'search', role: 'home' | 'survival' | 'search', place, levers, ops }  an ordinary search at the place, on the party with `ops` applied
//   { kind: 'close', role: 'home' | 'survival' | 'search', place, searchId }      the closing look of that search's result
//   { kind: 'mark', place, status, reason }                                       a verdict, nothing run
//   { kind: 'done' }
export function nextStep(record) {
    const R = record.rows;
    if (record.phase === 'first') return { kind: 'look', name: 'first', places: record.places, ops: [] };
    if (record.phase === 'home') {
        const row = R[record.home];
        if (!row.search) return { kind: 'search', role: 'home', place: record.home, levers: record.levers, ops: [] };
        return { kind: 'close', role: 'home', place: record.home, searchId: row.search.id };
    }
    if (record.phase === 'second') return { kind: 'look', name: 'second', places: record.places.filter((k) => k !== record.home), ops: record.homeOps, ...(hasChargeRule(record) && chargeReach(record) ? { charging: chargeReach(record) } : {}) };
    if (record.phase === 'places') {
        for (const k of record.order) {
            const row = R[k];
            if (row.status !== 'waiting') continue;
            if (row.search) return { kind: 'close', role: 'search', place: k, searchId: row.search.id };
            if (!row.forced) {
                if (row.survival && !row.survival.close) return { kind: 'close', role: 'survival', place: k, searchId: row.survival.id };
                if (!row.survival && survivalDue(record, standingLook(row))) return { kind: 'search', role: 'survival', place: k, levers: record.survivalLevers, ops: record.homeOps };
                const looks = judgedLooks(row), alive = looks.filter((l) => !overDeathsLimit(record, l)), look = (alive.length ? alive : looks).reduce((a, b) => (b.hi > a.hi ? b : a));
                if (!alive.length) return { kind: 'mark', place: k, status: 'dies', reason: { deathsPerPlayerHour: look.deathsPerPlayerHour, limit: runDeathsLimit(record) } };
                const cut = cutOf(look, bestLo(record), record.allowance);
                if (cut) return { kind: 'mark', place: k, status: 'dropped', reason: cut };
            }
            return { kind: 'search', role: 'search', place: k, levers: record.levers, ops: baseOps(record, row) };
        }
        return { kind: 'done' };
    }
    return { kind: 'done' };
}

// A search's own result as the record keeps it: its confirmation's changes (none when it took no step), the gain it confirmed, and their cost
// (the confirmation's `cost`; 0 when it took no step). `changes`: how many changes that is, as the search's own window lists them: each step (each member of
// a set taken together), each player's new foods and new drinks. One change may be several ops (a two-hand swap is three).
const changesOf = (result) => (result?.steps ?? []).reduce((n, s) => n + (s.members?.length || 1), 0)
    + ['foods', 'drinks'].reduce((n, k) => n + Object.values(result?.best?.[k] ?? {}).filter((e) => !e.unchanged).length, 0);
export const searchOutcome = (id, result) => ({ id, changes: result?.confirmation ? changesOf(result) : 0, ops: result?.confirmation?.ops ?? [], gain: result?.confirmation?.gain ?? 0, se: result?.confirmation?.se ?? null, accepted: !!result?.confirmation?.accepted, cost: Number.isFinite(result?.confirmation?.cost) ? result.confirmation.cost : 0 });
// A figure of a place's whole change from the party as it stood (the window's Changes and Cost columns): the home search's, its survival search's and its
// own, added. null when a search of it is from a record made before searches kept that figure.
const sumOf = (key, outcomes) => (outcomes.some((o) => o && !Number.isFinite(o[key])) ? null : outcomes.reduce((s, o) => s + (o?.[key] ?? 0), 0));

// Folds a step's outcome into a copy of the record. A look's outcome: { <place key>: figure }; a search's: searchOutcome(); a close's: a figure.
// charge (the second look's): { <place key>: [{ player, ability, from, level, figure }] }, the looks with a charge stopped (look.mjs).
export function foldStep(record0, step, outcome, { charge = {} } = {}) {
    const record = structuredClone(record0), R = record.rows;
    if (step.kind === 'look' && step.name === 'first') {
        for (const k of step.places) R[k].first = outcome[k] ?? null;
        record.home = pickHome(record);
        record.phase = record.home ? 'home' : 'done';
    } else if (step.kind === 'look' && step.name === 'second') {
        for (const k of step.places) R[k].second = outcome[k] ?? null;
        const orderBy = (lookOf) => step.places.filter((k) => R[k].second).sort((a, b) => lookOf(R[b]).value - lookOf(R[a]).value);
        for (const [k, looks] of Object.entries(charge)) {
            const best = looks.reduce((b, l, i) => (l.figure.value > (b < 0 ? R[k].second : looks[b].figure).value ? i : b), -1);
            R[k].charge = { best, looks };
        }
        record.order = orderBy(standingLook);
        // lifted: among the best by that look only
        const plain = new Set(orderBy((row) => row.second).slice(0, SEARCHED_PLACES));
        for (const k of record.order.slice(0, SEARCHED_PLACES)) if (R[k].charge?.best >= 0 && !plain.has(k)) R[k].charge.lifted = true;
        if (hasBestRule(record)) for (const k of record.order.slice(SEARCHED_PLACES)) { R[k].status = 'dropped'; R[k].reason = { notBest: SEARCHED_PLACES }; }
        record.phase = 'places';
    } else if (step.kind === 'search') {
        const row = R[step.place];
        if (step.role === 'survival') row.survival = { ...outcome };
        else row.search = { ...outcome };
        if (step.role === 'home') { record.homeOps = outcome.ops; record.allowance = allowanceOf(outcome.gain); }
    } else if (step.kind === 'close') {
        const row = R[step.place];
        if (step.role === 'survival') row.survival.close = outcome;
        else {
            row.total = outcome; row.status = 'searched';
            row.ops = step.role === 'home' ? record.homeOps : [...baseOps(record, row), ...row.search.ops];
            const outcomes = step.role === 'home' ? [row.search] : [R[record.home]?.search, row.survival, row.search];
            for (const key of ['changes', 'cost']) row[key] = sumOf(key, outcomes);
            if (step.role === 'home') { row.home = true; record.phase = 'second'; }
        }
    } else if (step.kind === 'mark') {
        R[step.place].status = step.status; R[step.place].reason = step.reason;
    } else if (step.kind === 'done') record.phase = 'done';
    return record;
}

// "Search anyway" on a dropped place (the cut, not among the best by the second look, or dies at the deaths limit): it goes back to waiting, forced, and gets the full search.
export function forcePlace(record0, key) {
    const record = structuredClone(record0), row = record.rows[key];
    if (!row) throw new Error('no such place ' + key);
    if (row.status !== 'dropped' && row.status !== 'dies') return record;
    row.status = 'waiting'; row.forced = true; delete row.reason;
    if (record.phase === 'done' && record.order.includes(key)) record.phase = 'places';
    return record;
}
