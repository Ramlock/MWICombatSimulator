// A week of MooPass as a change of the what-if search, judged by the break-even rule as a charm is (payback.mjs; docs/codebase/payback.md). Pure: the charms stage
// (charms.mjs) measures what a level of each skill is worth, and the core hands over the price and the fight.
//
// The game's text: "+5% XP buff (limited to Standard character)". It gives no Coin on any day by itself. For a week every trained skill gets a little more XP; the XP
// stays afterwards, so each later level comes a little sooner, and that is all it earns.
// - The buff adds 0.05 to the same factor as every other wisdom bonus (simResult.js addExperienceGain: 1 + combatExperience), so with other bonuses the XP rises by less than 5 %.
// - Skills only: the engine gives ability XP by casts, with no wisdom in it, and the game's text does not say that the buff covers it.
// - The XP ahead is worth hours, not days, of training: far less than a level. So the clocks are read to the moment of each level (payback.mjs `extra`), not once a day.
import { XP, MAX_LEVEL } from './levers/houses.mjs';
import { leadDays, breakEven, levelAt, levelOn, skillClock } from '../../src/whatif/payback.mjs';

export const MOOPASS = { days: 7, bags: 25, bag: '/items/bag_of_10_cowbells', xp: 0.05 };

// What a week costs (the bags are bought at the market's ask, whatever a loose Cowbell counts for) and why it is not offered, if so: { cost, why }.
// mode: the character's game mode when the setup or the export says it ('standard', 'ironcow', 'legacy_ironcow'), else nothing: then it is offered, and the row says who the buff is for.
export function mooOffer({ mode, ask, affordable }) {
    const cost = ask > 0 && Number.isFinite(ask) ? MOOPASS.bags * ask : null;
    return { cost, why: mode && mode !== 'standard' ? 'notStandard' : cost === null ? 'noSeller' : !affordable(cost) ? 'overBudget' : null };
}

// The change as payback() takes it. rates: XP an hour by skill under the charm worn then; xp: the XP each skill has now; gains: { <skill>: { perLevel, knee } };
// wisdom: the sum of the XP bonuses the player fights with (engine-pure.mjs wisdomOf).
export const mooChange = ({ cost, rates, xp, gains, wisdom }) => ({
    cost, gain: 0,
    leads: Object.keys(gains).map((s) => { const without = skillClock(xp[s], rates[s] ?? 0); return { skill: s, gainPerLevel: gains[s].perLevel, knee: gains[s].knee, with: { ...without, extra: { perDay: without.perDay * MOOPASS.xp / (1 + wisdom), days: MOOPASS.days } }, without }; }),
});

// The row, and its check for confirmCharm (charms.mjs). `level`: the level of each skill today. payback null: it does not pay back inside `limit`.
export function mooRow({ player, cost, rates, xp, gains, wisdom, limit, level, levelStart, all }) {
    const change = mooChange({ cost, rates, xp, gains, wisdom }), skills = Object.keys(gains), opts = { table: XP, maxDays: limit }, ends = leadDays(change, opts);
    const sumAt = (days) => days.reduce((a, d, i) => a + change.leads[i].gainPerLevel * d, 0), sum = sumAt(ends.at(-1)?.levelDays ?? []);
    const row = {
        kind: 'moopass', player, slot: 'moopass', desc: `${player} MooPass ${MOOPASS.days} days`, cost, path: 'market', note: '', limit, sum, net: sum - cost, payback: breakEven(change, opts), levelStart, ops: [], gain: 0, gainSe: 0, seeds: Math.max(0, ...skills.map((s) => gains[s].seeds)),
        skills: change.leads.map(({ skill, with: w }) => {
            const at = w.xp + w.perDay * MOOPASS.days, lv = levelAt(at, XP), more = w.extra.perDay * MOOPASS.days; // the XP ahead after the week, as a part of the level it then is at
            return { skill, perLevel: gains[skill].perLevel, low: gains[skill].low, high: gains[skill].high, mark: gains[skill].mark, ahead: lv < MAX_LEVEL ? more / (XP[lv] - XP[lv - 1]) : 0, xp: more, perHour: rates[skill] ?? 0 };
        }).filter((s) => s.xp > 0),
    };
    // On fresh seeds: every level the player gains comes sooner by the same hours, so what the week has earned by a day is the gain of all the levels gained by then, times those
    // hours. That gain is one state (the levels of that day against today's), steps and all. `line`: what the gains per level say it has earned by a day; `scale`: from the state to it.
    const levelsOn = (day) => Object.fromEntries(all.map((s) => [s, Math.min(MAX_LEVEL, levelOn(skillClock(xp[s], rates[s] ?? 0), day, XP))]));
    const line = (day) => sumAt(leadDays(change, { table: XP, maxDays: day }).at(-1)?.levelDays ?? []);
    const grown = (day) => { const on = levelsOn(day); return skills.reduce((a, s) => a + gains[s].perLevel * (Math.min(on[s], gains[s].knee ?? Infinity) - Math.min(level[s], gains[s].knee ?? Infinity)), 0); };
    const check = {
        cost, payback: row.payback, summed: true, line,
        states: (day) => { const on = levelsOn(day); return [all.filter((s) => on[s] !== level[s]).map((s) => ({ op: 'level', player, skill: s, delta: on[s] - level[s] })), []]; },
        scale: (day) => { const g = grown(day); return g > 0 ? line(day) / g : 0; },
    };
    return { row, check };
}
