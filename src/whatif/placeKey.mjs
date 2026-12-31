// A place of a run of places (one planet zone at one tier) and the run's fixed values and deaths rule, shared by the search side
// (tools/whatif/places.mjs, which re-exports them) and the What-if window (src/whatif/placesPanel.mjs), so the key the window sends and reads is
// the runner's own. Code doc: docs/codebase/whatif-places.md.
export const TIERS = [0, 1, 2, 3, 4, 5];
// The levers of a survival search.
export const SURVIVAL_LEVERS = ['abilities', 'order', 'triggers', 'foods'];
export const placeKey = (p) => `${p.zone}#${p.tier}`;
export const placeOf = (key) => { const i = key.lastIndexOf('#'); return { zone: key.slice(0, i), tier: Number(key.slice(i + 1)) }; };

// The deaths rule. Deaths alone never drop a place: its goal figure decides. A place whose deaths are measurable (the
// look's 99 % range of deaths per player-hour excludes 0) gets a survival search first; one with none measurable gets none. The window's deaths
// limit (deaths per player-hour that count as dying) is empty by default, no limit; set, any place whose latest look (its survival search's closing look, else its
// second look) is at or over it is dropped (status dies). A record made before this rule (version 1: `threshold`, no `deathsLimit`) goes on by its own rule: a survival
// search at or over its threshold, dies when still at or over it after.
// Only the SEARCHED_PLACES best other places by the second look are searched, besides the home place; a record made before
// that rule (version 1 or 2) goes on by its own: every place that can still win.
// A place where a monster charges is also looked at with the charge stopped (tools/whatif/chargelook.mjs), and stands by its best look; a record made before
// that rule (version 1 to 3) goes on by its own: one look a place.
export const RECORD_VERSION = 4;
export const SEARCHED_PLACES = 5;
const DEATHS_RULE_VERSION = 2, BEST_RULE_VERSION = 3, CHARGE_RULE_VERSION = 4; // the first record version of each rule
export const hasDeathsRule = (rec) => rec.version >= DEATHS_RULE_VERSION;
export const hasBestRule = (rec) => rec.version >= BEST_RULE_VERSION;
export const hasChargeRule = (rec) => rec.version >= CHARGE_RULE_VERSION;
// The look a place stands by: its second look, or the best of its looks with a charge stopped when that is better (row.charge.best, its index in row.charge.looks).
export const standingLook = (row) => row.charge?.looks[row.charge.best]?.figure ?? row.second;
const isOldRule = (rec) => !hasDeathsRule(rec);
export const deathsMeasurable = (fig) => Number.isFinite(fig?.deathsLo) && fig.deathsLo > 0;
// A request's deaths limit: null (none) when empty, the number when positive, NaN (refused) otherwise.
export function deathsLimitOf(body) {
    const v = body?.deathsLimit;
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : NaN;
}
// The limit a run is judged by: its own deaths limit (null: none), or an old record's threshold.
export const runDeathsLimit = (rec) => (isOldRule(rec) ? rec.threshold : rec.deathsLimit ?? null);
// Whether a place gets a survival search, from its second look.
export const survivalDue = (rec, look) => (isOldRule(rec) ? look.deathsPerPlayerHour >= rec.threshold : deathsMeasurable(look));
// Whether a look's deaths are at or over the run's limit (never, with no limit).
export function overDeathsLimit(rec, look) {
    const limit = runDeathsLimit(rec);
    return limit !== null && Number.isFinite(look?.deathsPerPlayerHour) && look.deathsPerPlayerHour >= limit;
}
