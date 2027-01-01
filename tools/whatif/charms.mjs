// The charms stage of the what-if search: another charm, or a higher level of the worn one, judged by the break-even rule (payback.mjs; the private design's
// sections 1 to 3 and 9.1; docs/codebase/payback.md). A sister of the books stage (books.mjs). Pure decisions: the core gives it the runs (`measure`).
//
// A charm changes only where the experience goes, so its gain on the day bought is 0 and everything it earns is a lead: for each skill the player trains, the whole
// levels ahead or behind on each later day, from the XP per hour under the new charm against the XP per hour under the worn one.
// - XP per hour: measured once, under the worn charm; under any other charm it follows from the engine's own rule (engine-pure.mjs xpPerBase), exactly.
// - Gain per level: measured once per skill, not once per charm, by the measuring loop of the books (ladder.mjs), which runs more only where the choice between
//   two charms, or between a charm and none, hangs on it.
// - The pick is read once more on fresh seeds before it enters the plan (confirmCharm).
import { XP, MAX_LEVEL, xpAt } from './levers/houses.mjs';
import { leadDays, breakEven, levelOn, skillClock } from '../../src/whatif/payback.mjs';
import { measureLadder, precisions } from './ladder.mjs';
import { errorsAt } from './rounds.mjs';

// Two charms whose summed results differ by less than this share of the better one's count as the same choice: no runs are spent on telling them apart.
export const SAME_CHOICE = 0.05;
// The errors inside which two steps of a skill count as even. Three, not the ladder's two: a charm carries a skill tens of levels, so a gain wrongly read as stopping after
// ten would turn the choice around, and a search reads five skills of every player.
const EVEN = 3;
const PASSES = 3; // the skills are measured side by side, each with the others' gains as last read; again while the choice moved

const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;
const errorOf = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1) / v.length) : 0; };

// ---- Which charm is recommended ----
// The one place of the rule. list: [{ sum (what the charm earns or loses up to the limit, its price not counted), cost }]. The one with the highest sum less cost,
// among those that pay back inside the limit: with a cost, the sum covers it by the limit; with none, the sum itself is above 0 (Coin freed by a cheaper charm
// does not make a losing one good). null: none, the worn charm stays.
export const paysBack = (x) => (x.cost > 0 ? x.sum > x.cost : x.sum > 0);
export function chooseCharm(list) {
    let best = null;
    for (const x of list) if (paysBack(x) && (!best || x.sum - x.cost > best.sum - best.cost)) best = x;
    return best;
}

// ---- The candidates ----
// Every charm the player can wear for a skill of the combat style (`skills`), at each level the market sells and as owned, but the worn one and its lower levels:
// [{ item, level, skill, cost, path, note, owned }], price(item, level): { cost, known, path, note }, per as below. Of charms that train one skill, only those that no
// other at the same price or less gives more XP than.
export function charmCands({ setup, skills, items, levelsOf, price, per, owned = [] }) {
    const worn = setup.player.equipment.find((e) => e.itemLocationHrid === '/item_locations/charm') ?? null;
    const out = [];
    for (const it of Object.values(items)) {
        const d = it.equipmentDetail, skill = d?.type === '/equipment_types/charm' ? d.combatStats?.focusTraining?.split('/')[2] : null;
        if (!skill || !skills.includes(skill) || !(d.levelRequirements || []).every((r) => (setup.player[r.skillHrid.split('/')[2] + 'Level'] ?? 0) >= r.level)) continue;
        const own = owned.filter((o) => o.itemHrid === it.hrid).map((o) => Number(o.enhancementLevel) || 0);
        for (const level of new Set([...own, ...levelsOf(it.hrid)])) {
            if (worn?.itemHrid === it.hrid && level <= worn.enhancementLevel) continue;
            const c = own.includes(level) ? { cost: 0, known: true, path: 'owned', note: '' } : price(it.hrid, level);
            if (c.known) out.push({ item: it.hrid, level, skill, cost: c.cost, path: c.path, note: c.note ?? '', price: c, owned: own.includes(level), xp: per({ item: it.hrid, level })[skill] });
        }
    }
    return out.filter((a) => !out.some((b) => b !== a && b.skill === a.skill && b.cost <= a.cost && b.xp >= a.xp && (b.cost < a.cost || b.xp > a.xp || out.indexOf(b) < out.indexOf(a))));
}

// ---- The leads ----
// rates: XP per hour by skill under the worn charm; per(charm | null): the XP by skill one base XP gives under that charm (null: as worn). The base XP an hour is the
// same whichever charm is worn.
export function ratesUnder(rates, worn, other) {
    const all = (o) => Object.values(o).reduce((a, x) => a + x, 0), base = all(worn) > 0 ? all(rates) / all(worn) : 0;
    return Object.fromEntries(Object.entries(other).map(([s, x]) => [s, x * base]));
}
// The change of a charm as payback() takes it. gains: { <skill>: { perLevel, knee (a level, or undefined) } }; xp: { <skill>: the XP it has now }.
export const charmChange = ({ cost, now, then, xp, gains }) => ({
    cost, gain: 0,
    leads: Object.keys(gains).map((s) => ({ skill: s, gainPerLevel: gains[s].perLevel, knee: gains[s].knee, with: skillClock(xp[s], then[s] ?? 0), without: skillClock(xp[s], now[s] ?? 0) })),
});

// opts: player, setup (at the start), cands (charmCands), per (above), xpNow { <skill>: XP } or null (the start of each level), limit (days), firstHours, fullHours,
// margin, max (as booksForPlayer), affordable(cost),
// measure(ops, k, h): a Promise of { samples: { seed: gain a day against the start }, xp: { <skill>: XP an hour } (means) }, null on a stop.
// Resolves to null on a stop, else { row, others, gains, again }:
// - row: the charm to buy (null: none), with `check` for confirmCharm kept apart from it
// - again(affordable): { row, check } chosen once more among those that fit, from the gains already measured (no runs), when the budget left no longer pays for `row`; null: none fits
// - others: one row per skill, its best charm that is not taken, with `notTaken` (better, noPayback, overBudget)
// - gains: by skill { perLevel, low, high, mark, knee, seeds, hours, states, xp, perHour }: what a level of it is worth a day (any other change that brings XP reads it)
export async function charmsForPlayer({ player, setup, cands, per, xpNow = null, limit, measure, firstHours, fullHours, margin = 2, max = undefined, affordable = () => true }) {
    const none = { row: null, check: null, again: () => null, others: [], gains: {} };
    if (!cands.length) return none;
    const schedule = precisions({ firstHours, fullHours, max }), start = await measure([], schedule[0].k, schedule[0].h);
    if (start === null) return null;
    const nowPer = per(null), now = start.xp, level = (s) => Number(setup.player[s + 'Level']), xp = {}, then = new Map(cands.map((c) => [c, ratesUnder(now, nowPer, per(c))]));
    const all = [...new Set([...Object.keys(nowPer), ...cands.flatMap((c) => Object.keys(then.get(c)))])];
    for (const s of all) xp[s] = xpNow?.[s] ?? xpAt(level(s));
    // The level-days of a charm's lead in one skill up to the limit, by the level its gain stops at.
    const memo = new Map();
    const daysOf = (c, s, knee) => {
        const key = `${cands.indexOf(c)}|${s}|${knee ?? ''}`;
        if (!memo.has(key)) memo.set(key, leadDays(charmChange({ cost: c.cost, now, then: then.get(c), xp, gains: { [s]: { perLevel: 1, knee } } }), { table: XP, maxDays: limit }).at(-1)?.levelDays[0] ?? 0);
        return memo.get(key);
    };
    const skills = all.filter((s) => level(s) < MAX_LEVEL && cands.some((c) => daysOf(c, s) !== 0)); // (a skill no charm moves by a whole level is not measured)
    if (!skills.length) return none;
    const gains = {};
    const judged = (g) => cands.map((c) => ({ c, cost: c.cost, sum: skills.reduce((a, s) => a + g[s].perLevel * daysOf(c, s, g[s].knee), 0) }));
    const choose = (g) => chooseCharm(judged(g).filter((x) => affordable(x.cost)));
    const reach = (c, s) => levelOn(skillClock(xp[s], (c ? then.get(c) : now)[s] ?? 0), limit, XP) - level(s);

    const measureSkill = async (s, others, was) => {
        const at = new Map(), from = level(s), dayOf = (c) => (c ? daysOf(c, s) : 0), order = [...new Set([null, ...cands].map(dayOf))].sort((a, b) => a - b);
        // How far the recommendation carries this skill, at this gain per level: the level it reaches by the limit, and the charm's place by the levels it brings
        // (a part of a level, so another charm that reaches the same level is another answer). The more a level is worth, the further the best charm takes it.
        const stopAt = (p, knee) => {
            if (!others) return 0;
            const g = { ...others, [s]: { perLevel: p, knee: knee == null ? undefined : from + knee } }, best = choose(g), held = was && judged(g).find((x) => x.c === was);
            const same = best && held && paysBack(held) && (held.sum - held.cost) >= (1 - SAME_CHOICE) * (best.sum - best.cost), c = same ? was : best?.c ?? null;
            return Math.max(0, reach(c, s)) + order.indexOf(dayOf(c)) / 1000;
        };
        const r = await measureLadder({
            room: MAX_LEVEL - from, schedule: others ? schedule : schedule.slice(0, 1), margin, even: EVEN, stopAt,
            measure: async (levels, k, h) => {
                const got = await measure([{ op: 'level', player, skill: s, delta: levels }], k, h);
                if (got === null) return null;
                const v = Object.values(got.samples);
                at.set(levels, got.samples);
                return { levels, gain: mean(v), se: errorOf(v), samples: got.samples };
            },
        });
        if (r === null) return null;
        const last = r.steps.at(-1).levels;
        return { perLevel: r.perLevel, low: r.perLevelLow, high: r.perLevelHigh, mark: r.mark, knee: r.knee ? from + r.knee.from : undefined, kneeTo: r.knee ? from + r.knee.to : undefined, last, seeds: r.seeds, hours: r.hours, states: r.runs.length };
    };
    const passOf = async (others, was) => {
        const got = await Promise.all(skills.map((s) => measureSkill(s, others, was)));
        if (got.some((x) => x === null)) return false;
        skills.forEach((s, i) => { gains[s] = got[i]; });
        return true;
    };
    if (!await passOf(null, null)) return null;
    for (let i = 0, was = choose(gains)?.c ?? null; i < PASSES; i++) {
        if (!await passOf({ ...gains }, was)) return null;
        const next = choose(gains)?.c ?? null;
        if (next === was) break;
        was = next;
    }

    const list = judged(gains), best = choose(gains);
    const rowOf = ({ c, sum }) => {
        const change = charmChange({ cost: c.cost, now, then: then.get(c), xp, gains: Object.fromEntries(skills.map((s) => [s, gains[s]])) });
        const moved = skills.filter((s) => daysOf(c, s, gains[s].knee) !== 0);
        return {
            kind: 'charm', player, slot: 'charm', item: c.item, level: c.level, skill: c.skill, owned: c.owned, cost: c.cost, path: c.path, note: c.note, limit, sum, net: sum - c.cost,
            payback: paysBack({ sum, cost: c.cost }) ? breakEven(change, { table: XP, maxDays: limit }) : null, levelStart: !xpNow,
            skills: moved.map((s) => ({ skill: s, perLevel: gains[s].perLevel, low: gains[s].low, high: gains[s].high, mark: gains[s].mark, ahead: reach(c, s) - reach(null, s), perHour: then.get(c)[s] ?? 0, perHourNow: now[s] ?? 0 })),
        };
    };
    const pickOf = (x) => {
        const row = { ...rowOf(x), ops: [{ op: 'equip', player, slot: 'charm', item: x.c.item, level: x.c.level }], gain: 0, gainSe: 0, seeds: Math.max(...skills.map((s) => gains[s].seeds)) };
        return { row, check: { change: (g) => charmChange({ cost: x.c.cost, now, then: then.get(x.c), xp, gains: g }), cost: x.c.cost, skills: row.skills.map(({ skill: s }) => ({ skill: s, levels: gains[s].last, knee: gains[s].knee, days: daysOf(x.c, s, gains[s].knee) })) } };
    };
    const { row, check } = best ? pickOf(best) : { row: null, check: null };
    const again = (fits) => { const x = chooseCharm(list.filter((y) => fits(y.cost))); return x ? pickOf(x) : null; };
    const others = [];
    for (const skill of new Set(cands.map((c) => c.skill))) {
        const mine = list.filter((x) => x.c.skill === skill && x !== best && !(best && best.c.skill === skill && affordable(x.cost))), top = mine.length ? mine.reduce((a, x) => (x.sum - x.cost > a.sum - a.cost ? x : a)) : null;
        if (top) others.push({ ...rowOf(top), notTaken: !paysBack(top) ? 'noPayback' : !affordable(top.cost) ? 'overBudget' : 'better' });
    }
    others.sort((a, b) => b.net - a.net);
    return { row, check, again, others, gains: Object.fromEntries(skills.map((s) => [s, { ...gains[s], xp: xp[s], perHour: now[s] ?? 0 }])) };
}

// The pick read once more, on runs it was not chosen on: each skill's gain per level at the step it rests on, a block of seeds at a time, until what the charm earns up
// to the limit is above its price at the low end of its range, or not even at the high end. The new gains per level take the place of the ones it was chosen by.
// The check gets `status` ('in', 'out', or 'unsettled' when `max` seeds cannot tell), `payback`, `seeds`. Resolves to whether it is confirmed, or null on a stop.
export async function confirmCharm(check, { player, measure, limit, block, max, hours, margin = 2 }) {
    const bar = Math.max(0, check.cost);
    for (let k = block; ; k += block) {
        const got = await Promise.all(check.skills.map(({ skill, levels }) => measure([{ op: 'level', player, skill, delta: levels }], k, hours)));
        if (got.some((x) => x === null)) return null;
        const sums = Object.keys(got[0].samples).map((seed) => check.skills.reduce((a, s, i) => a + got[i].samples[seed] / s.levels * s.days, 0));
        const sum = mean(sums), e = errorsAt(margin, sums.length - 1) * errorOf(sums);
        check.status = sum - e > bar ? 'in' : sum + e <= bar ? 'out' : 'unsettled';
        Object.assign(check, { seeds: k, hours, sum, sumErr: e, gain: 0, gainSe: 0, perLevel: Object.fromEntries(check.skills.map((s, i) => [s.skill, mean(Object.values(got[i].samples)) / s.levels])) });
        if (check.status !== 'unsettled' || k + block > max) break;
    }
    check.payback = breakEven(check.change(Object.fromEntries(check.skills.map((s) => [s.skill, { perLevel: check.perLevel[s.skill], knee: s.knee }]))), { table: XP, maxDays: limit });
    return check.confirmed = check.status === 'in';
}
