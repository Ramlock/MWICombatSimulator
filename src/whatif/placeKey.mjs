// A place of a run of places (one planet zone at one tier) and the run's fixed values, shared by the search side (tools/whatif/places.mjs, which
// re-exports them) and the What-if window (src/whatif/placesPanel.mjs), so the key the window sends and reads is the runner's own. Code doc:
// docs/codebase/whatif-places.md.
export const TIERS = [0, 1, 2, 3, 4, 5];
// Deaths per player-hour at or above which the party "dies in" a place. A placeholder value (design section 3), not decided.
export const DEATHS_PLACEHOLDER = 0.5;
// The levers of a survival search (his answer, turn 8bc73166: "Those, plus food").
export const SURVIVAL_LEVERS = ['abilities', 'order', 'triggers', 'foods'];
export const placeKey = (p) => `${p.zone}#${p.tier}`;
export const placeOf = (key) => { const i = key.lastIndexOf('#'); return { zone: key.slice(0, i), tier: Number(key.slice(i + 1)) }; };
