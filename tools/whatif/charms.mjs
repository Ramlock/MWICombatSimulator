// The charms stage of the what-if search: another charm, or a higher level of the worn one, judged by the break-even rule (payback.mjs; the private design's
// sections 1 to 3 and 9.1; docs/codebase/payback.md). A sister of the books stage (books.mjs). Pure decisions: the core gives it the runs (`measure`).
//
// A charm changes only where the experience goes, so its gain on the day bought is 0 and everything it earns is a lead: for each skill the player trains, the whole
// levels ahead or behind on each later day, from the XP per hour under the new charm against the XP per hour under the worn one.
// - XP per hour: measured once, under the worn charm; under any other charm it follows from the engine's own rule (engine-pure.mjs xpPerBase), exactly.
// - Gain per level: measured once per skill, not once per charm, by the measuring loop of the books (ladder.mjs), which runs more only where the choice between
//   two charms, or between a charm and none, hangs on it.
// - The pick is measured for real before it enters the plan, at the levels it gives against the worn charm's, on fresh seeds (confirmCharm): its payback day comes from there.
import { XP, MAX_LEVEL, xpAt } from './levers/houses.mjs';
import { leadDays, breakEven, levelOn, skillClock } from '../../src/whatif/payback.mjs';
import { measureLadder, precisions } from './ladder.mjs';
import { errorsAt } from './rounds.mjs';
import { mooChange, mooRow } from './moopass.mjs';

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
// Every charm the player can wear for a skill of the combat style (`skills`), at each level the market sells (a Trainee charm: +0, from the shop) and as owned, but the worn one and its lower levels:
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

// The XP each combat skill has now, from the player's own export (its skillXp, the Combat Tracker 0.17.4), for the skills whose figure is inside the level the
// setup has (an older export, or a level changed by hand: that skill starts at the beginning of its level). null: none (a teammate, an older export).
export function skillXpNow(setup, skillXp) {
    const out = {};
    for (const [s, x] of Object.entries(skillXp && typeof skillXp === 'object' ? skillXp : {})) { const L = Number(setup.player[s + 'Level']); if (Number.isFinite(x) && L >= 1 && x >= xpAt(L) && (L >= MAX_LEVEL || x < xpAt(L + 1))) out[s] = x; }
    return Object.keys(out).length ? out : null;
}

// opts: player, setup (at the start), cands (charmCands), per (above), xpNow { <skill>: XP } or null (the start of each level), limit (days), firstHours, fullHours,
// margin, max (as booksForPlayer), affordable(cost),
// moo: a week of MooPass is on offer to this player ({ cost, wisdom }, moopass.mjs), or null: the skills' gains are then measured as far as its payback hangs on them too,
// measure(ops, k, h): a Promise of { samples: { seed: gain a day against the start }, xp: { <skill>: XP an hour } (means) }, null on a stop.
// Resolves to null on a stop, else { row, others, gains, again }:
// - row: the charm to buy (null: none), with `check` for confirmCharm kept apart from it
// - again(affordable): { row, check } chosen once more among those that fit, from the gains already measured (no runs), when the budget left no longer pays for `row`; null: none fits
// - moo(charm): the week of MooPass as { row, check } from the gains measured, with the XP this charm ({ item, level }; null: the worn one) brings; null when none is on offer or no skill trains
// - others: one row per skill, its best charm that is not taken, with `notTaken` (better, noGain, noPayback, overBudget)
// - gains: by skill { perLevel, low, high, mark, knee, stop ('real' or 'false': a gain that seemed to stop, by the look past it; none: no stop, or no choice hangs on it), seeds, hours, states, xp, perHour }: what a level of it is worth a day (any other change that brings XP reads it)
export async function charmsForPlayer({ player, setup, cands, per, xpNow = null, limit, measure, firstHours, fullHours, margin = 2, max = undefined, affordable = () => true, moo = null }) {
    const none = { row: null, check: null, again: () => null, moo: () => null, others: [], gains: {} };
    if (!cands.length && !moo) return none;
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
    // The same of a week of MooPass, under the worn charm (null) or another.
    const mooDays = (c, s, knee) => {
        const key = `moo|${c ? cands.indexOf(c) : ''}|${s}|${knee ?? ''}`;
        if (!memo.has(key)) memo.set(key, leadDays(mooChange({ cost: moo.cost, rates: c ? then.get(c) : now, xp, gains: { [s]: { perLevel: 1, knee } }, wisdom: moo.wisdom }), { table: XP, maxDays: limit }).at(-1)?.levelDays[0] ?? 0);
        return memo.get(key);
    };
    const mooPays = (g, c) => !!moo && skills.reduce((a, s) => a + g[s].perLevel * mooDays(c, s, g[s].knee), 0) > moo.cost;
    const skills = all.filter((s) => level(s) < MAX_LEVEL && (cands.some((c) => daysOf(c, s) !== 0) || (moo && mooDays(null, s) > 0))); // (a skill no charm moves by a whole level is not measured)
    if (!skills.length) return none;
    const gains = {};
    const judged = (g) => cands.map((c) => ({ c, cost: c.cost, sum: skills.reduce((a, s) => a + g[s].perLevel * daysOf(c, s, g[s].knee), 0) }));
    const choose = (g) => chooseCharm(judged(g).filter((x) => affordable(x.cost)));
    const reach = (c, s) => levelOn(skillClock(xp[s], (c ? then.get(c) : now)[s] ?? 0), limit, XP) - level(s);

    const measureSkill = async (s, others, was) => {
        const from = level(s), dayOf = (c) => (c ? daysOf(c, s) : 0), order = [...new Set([null, ...cands].map(dayOf))].sort((a, b) => a - b);
        // How far the recommendation carries this skill, at this gain per level: the level it reaches by the limit, and the charm's place by the levels it brings
        // (a part of a level, so another charm that reaches the same level is another answer). The more a level is worth, the further the best charm takes it.
        const stopAt = (p, knee) => {
            if (!others) return 0;
            const g = { ...others, [s]: { perLevel: p, knee: knee == null ? undefined : from + knee } }, best = choose(g), held = was && judged(g).find((x) => x.c === was);
            const same = best && held && paysBack(held) && (held.sum - held.cost) >= (1 - SAME_CHOICE) * (best.sum - best.cost), c = same ? was : best?.c ?? null;
            return Math.max(0, reach(c, s)) + order.indexOf(dayOf(c)) / 1000 + (mooPays(g, c) ? 0.0005 : 0);
        };
        const r = await measureLadder({
            room: MAX_LEVEL - from, schedule: others ? schedule : schedule.slice(0, 1), margin, even: EVEN, stopAt,
            // (the first pass knows nothing of the other skills yet, so it looks past every stop)
            reach: () => Math.max(...[null, ...cands].map((c) => reach(c, s))), lookAlways: !others,
            measure: async (levels, k, h) => {
                const got = await measure([{ op: 'level', player, skill: s, delta: levels }], k, h);
                if (got === null) return null;
                const v = Object.values(got.samples);
                return { levels, gain: mean(v), se: errorOf(v), samples: got.samples };
            },
        });
        if (r === null) return null;
        return { perLevel: r.perLevel, low: r.perLevelLow, high: r.perLevelHigh, mark: r.mark, knee: r.knee ? from + r.knee.from : undefined, kneeTo: r.knee ? from + r.knee.to : undefined, last: r.steps.at(-1).levels, seeds: r.seeds, hours: r.hours, states: r.runs.length, ...(r.stop ? { stop: r.stop } : {}), ...(r.stop === 'false' ? { stopAt: from + r.stoppedAt } : {}) };
    };
    const passOf = async (others, was) => {
        const got = await Promise.all(skills.map((s) => measureSkill(s, others, was)));
        if (got.some((x) => x === null)) return false;
        skills.forEach((s, i) => { gains[s] = got[i]; });
        return true;
    };
    if (!await passOf(null, null)) return null;
    for (let i = 0, was = choose(gains)?.c ?? null, pays = mooPays(gains, was); i < PASSES; i++) {
        if (!await passOf({ ...gains }, was)) return null;
        const next = choose(gains)?.c ?? null, pay = mooPays(gains, next);
        if (next === was && pay === pays) break;
        was = next; pays = pay;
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
        // For the check on fresh seeds: the changes of level that make the player's state on a day, with this charm and with the worn one, and what the gains per level say of the two.
        const levelsOn = (day, rates) => Object.fromEntries(all.map((s) => [s, Math.min(MAX_LEVEL, levelOn(skillClock(xp[s], rates[s] ?? 0), day, XP))]));
        const opsOf = (lv) => all.filter((s) => lv[s] !== level(s)).map((s) => ({ op: 'level', player, skill: s, delta: lv[s] - level(s) }));
        const check = {
            cost: x.c.cost, payback: row.payback,
            states: (day) => [then.get(x.c), now].map((rates) => opsOf(levelsOn(day, rates))),
            line: (day) => { const a = levelsOn(day, then.get(x.c)), b = levelsOn(day, now); return skills.reduce((t, s) => t + gains[s].perLevel * (a[s] - b[s]), 0); },
        };
        return { row, check };
    };
    const { row, check } = best ? pickOf(best) : { row: null, check: null };
    const again = (fits) => { const x = chooseCharm(list.filter((y) => fits(y.cost))); return x ? pickOf(x) : null; };
    const others = [];
    for (const skill of new Set(cands.map((c) => c.skill))) {
        const mine = list.filter((x) => x.c.skill === skill && x !== best && !(best && best.c.skill === skill && affordable(x.cost))), top = mine.length ? mine.reduce((a, x) => (x.sum - x.cost > a.sum - a.cost ? x : a)) : null;
        if (top) others.push({ ...rowOf(top), notTaken: top.sum <= 0 ? 'noGain' : !paysBack(top) ? 'noPayback' : !affordable(top.cost) ? 'overBudget' : 'better' });
    }
    others.sort((a, b) => b.net - a.net);
    const mooOf = (charm) => {
        const c = charm && cands.find((x) => x.item === charm.item && x.level === charm.level);
        return moo && mooRow({ player, cost: moo.cost, wisdom: moo.wisdom, rates: c ? then.get(c) : now, xp, gains: Object.fromEntries(skills.map((s) => [s, gains[s]])), limit, all, level: Object.fromEntries(all.map((s) => [s, level(s)])), levelStart: !xpNow });
    };
    return { row, check, again, moo: mooOf, others, gains: Object.fromEntries(skills.map((s) => [s, { ...gains[s], xp: xp[s], perHour: now[s] ?? 0 }])) };
}

// The days a charm is checked on: three up to its payback, where the day it pays back is settled, and three more, evenly spaced in ratio, up to the limit.
export function checkDays(payback, limit) {
    const p = Math.min(limit, Math.max(3, payback || 0)), r = Math.cbrt(limit / p);
    return [...new Set([p / 3, p * 2 / 3, p, p * r, p * r * r, limit].map((d) => Math.max(1, Math.round(d))))].sort((a, b) => a - b);
}
// The pick measured for real, on runs it was not chosen on: on each of those days the player at the levels of that day with the charm, against the same player at the
// levels of that day with the worn one, the same seeds. Gains come in steps and do not stop where two measured steps suggest, so the sum and the payback day come from
// here; the gains per level only give the shape between two measured days. A block of seeds at a time, until what the charm earns up to the limit is above its price at
// the low end of its range, or not even at the high end.
// A check with `summed` (a week of MooPass) reads on each day what was earned by then, not that day's gain: its state's gain times `scale(day)`, and `line(day)` is that sum.
// The check gets `status` ('in', 'out', or 'unsettled' when `max` seeds cannot tell), `sum`, `sumErr`, `payback`, `paybackLow`, `paybackHigh` (null: not by the limit),
// `measured` ([{ day, gain, err }]), `seeds`, `hours`. Resolves to whether it is confirmed, or null on a stop.
export async function confirmCharm(check, { measure, limit, block, max, hours, margin = 2 }) {
    const bar = Math.max(0, check.cost), days = checkDays(check.payback, limit), whole = Math.round(limit), line = Array.from({ length: whole }, (_, i) => check.line(check.summed ? i + 1 : i + 0.5));
    const read = async (k) => {
        const got = await Promise.all(days.flatMap((d) => check.states(d).map((ops) => measure(ops, k, hours))));
        if (got.some((x) => x === null)) return null;
        const seeds = Object.keys(got[0].samples), e = errorsAt(margin, seeds.length - 1), at = days.map((day, i) => { const scale = check.scale?.(day) ?? 1; return seeds.map((s) => scale * (got[2 * i].samples[s] - got[2 * i + 1].samples[s])); });
        // (the shape between two measured days: the line of the gains per level, at the size that fits what was measured)
        const on = days.map(check.line), fit = on.reduce((a, y, i) => a + y * mean(at[i]), 0) / (on.reduce((a, y) => a + y * y, 0) || 1), offs = at.map((v, i) => v.map((x) => x - fit * on[i]));
        // Per seed, the running sum at the end of each day.
        const sums = seeds.map((_, n) => {
            let sum = 0, j = 0;
            return line.map((x, i) => {
                const d = i + (check.summed ? 1 : 0.5);
                while (j < days.length - 1 && days[j] < d) j++;
                const from = j ? days[j - 1] : 0, was = j ? offs[j - 1][n] : 0, f = Math.min(1, (d - from) / (days[j] - from));
                const v = fit * x + was * (1 - f) + offs[j][n] * f;
                return check.summed ? v : (sum += v);
            });
        });
        const mid = line.map((_, i) => mean(sums.map((s) => s[i]))), err = line.map((_, i) => e * errorOf(sums.map((s) => s[i])));
        // The day from which the running sum stays at the cost or above it (0: it never stands below it).
        const dayOf = (f) => {
            if (!(f(whole - 1) >= check.cost)) return null;
            let i = whole - 1;
            while (i >= 0 && f(i) >= check.cost) i--;
            if (i < 0) return check.cost > 0 ? check.cost / f(0) : 0;
            return i + 1 + (check.cost - f(i)) / (f(i + 1) - f(i));
        };
        const sum = mid.at(-1), sumErr = err.at(-1), status = sum - sumErr > bar ? 'in' : sum + sumErr <= bar ? 'out' : 'unsettled';
        Object.assign(check, { status, seeds: seeds.length, hours, sum, sumErr, gain: 0, gainSe: 0, payback: status === 'out' ? null : dayOf((i) => mid[i]), paybackLow: dayOf((i) => mid[i] + err[i]), paybackHigh: dayOf((i) => mid[i] - err[i]), measured: days.map((day, i) => ({ day, gain: mean(at[i]), err: e * errorOf(at[i]) })) });
        return true;
    };
    for (let k = block, moved = 0; ;) {
        if (!await read(k)) return null;
        // It pays back on another day than the gains per level said: that day is measured too (twice at most).
        const p = check.payback === null ? 0 : Math.max(1, Math.round(check.payback));
        if (check.status === 'in' && p && moved < 2 && !days.some((d) => Math.abs(d - p) <= Math.max(1, 0.15 * p))) { days.push(p); days.sort((a, b) => a - b); moved++; continue; }
        if (check.status !== 'unsettled' || k + block > max) break;
        k += block;
    }
    return check.confirmed = check.status === 'in';
}
