// The ability loadout search of a party in a dungeon (docs/codebase/whatif-loadout.md, "In a dungeon"): loadoutsearch.mjs looks at one character with the others
// held, and in a dungeon what one of them brings (a heal, an aura) decides what the others should. So here:
//   auras    first who holds which special ability, every way the party can split them, no aura twice
//   pass 1   each character's loadout, on top of the ones found before it
//   pass 2   each character's AGAIN_ROWS best rows once more, with the others' new loadouts in place
//   check    (partyCheck, stepsOf) the loadouts at the characters' real levels, as one change of the whole party: an aura that moves from one to another is only worth something as one
// Pure decisions: the core gives it the races and the runs, and buys what the check chose as one step.
import { playerFit, poolContext, abilityPool, isAura } from './stylefit.mjs';
import { openAbilitySlots, firstLookLevel } from './levers/loadout.mjs';
import { loadoutTriggers, meanEnemyHp } from './triggers.mjs';
import { booksChange, BOOK_OF } from './levers/houses.mjs';
import { abilityLadder, perDayOf } from './books.mjs';
import { firstSteps, levelsWithin } from './ladder.mjs';
import { searchLoadout } from './loadoutsearch.mjs';
import { errorsAt } from './rounds.mjs';
import { gameMap } from './gameData.mjs';
const abilityDetailMap = gameMap('abilityDetailMap');

// A dungeon's own run lengths: a run through one is steady, so far shorter runs than a planet's 50 h tell loadouts apart.
export const LOOK = { hours: 3, keep: 100 }; // the short look before a race: one run each, the best rows go on
export const FILL_KEEP = 100; // the foods or the coffee sets of a character that go on from the same look
export const RACE_HOURS = 12;
export const AURA_KEEP = 30; // the splits of the auras that go on from their short look
export const AGAIN_ROWS = 300;
export const PARTY_KEEP = 5; // the loadouts of a character that get the final check
export const PARTY_SCHEDULE = [{ k: 16, h: 12 }, { k: 16, h: 25 }, { k: 16, h: 50 }]; // the final check's precisions
export const MARGIN = 2; // errors at each end of a range, as loadoutfinal.mjs (a search's own: `margin`)
const ROUNDS = 3; // how often the final check asks every character again after another one's choice changed

const slug = (h) => h.split('/').pop();
const withoutSpecial = (s) => ({ ...s, abilities: (s.abilities || []).map((a, i) => (i === 0 ? null : a)) });

// Every way the searched characters can split their special abilities, as the race's candidates: each character's own rules (stylefit.mjs), no aura twice, none
// that a character who is not searched holds. [] when no one has a choice.
export function auraCands(setups, players, { items, monsters, learnedOf }) {
    const cleared = setups.map((s) => (players.includes(s.name) ? withoutSpecial(s) : s)), inputs = { enemyHp: meanEnemyHp(monsters), measured: {}, partySize: setups.length, dungeon: true };
    const lists = players.map((p) => {
        const setup = setups.find((s) => s.name === p);
        if (!openAbilitySlots(setup).special) return [null];
        const specials = abilityPool(playerFit(setup, items), poolContext(cleared, p, items, { monsters, dungeon: true, learned: learnedOf(p) ?? [] })).specials;
        return specials.length ? specials : [null];
    });
    if (lists.every((l) => l.length === 1)) return [];
    let ways = [[]];
    for (const list of lists) ways = ways.flatMap((w) => list.filter((h) => !(h && isAura(abilityDetailMap[h]) && w.includes(h))).map((h) => [...w, h]));
    return ways.map((way) => {
        const put = players.map((player, i) => ({ player, ability: way[i] })).filter((x) => x.ability);
        return {
            id: `party:auras=${put.map((x) => `${x.player}:${slug(x.ability)}`).join(',')}`, kind: 'auras', groups: put.map((x) => `${x.player}:ability0`), player: players[0], buyers: players, monotone: false,
            desc: put.map((x) => `${x.player} ${slug(x.ability)}`).join(', '), auras: Object.fromEntries(put.map((x) => [x.player, x.ability])), cost: { cost: 0, known: true, path: 'loadout', note: '' },
            ops: put.flatMap((x) => [{ op: 'ability', player: x.player, index: 0, ability: x.ability, level: firstLookLevel(setups.find((s) => s.name === x.player)) }, { op: 'trigger', player: x.player, hrid: x.ability, triggers: loadoutTriggers(x.ability, inputs)[0].triggers }]),
        };
    });
}

// The search: { auras (null, or { ways, best: { <player>: ability }, skipped }), loadout: { <player>: searchLoadout's answer, `again` with the second pass's } },
// or null on a stop. setups: the party on the search's baseline. apply(setups, ops). raceOn(ops): the core's race with `ops` on top of the baseline, as
// searchLoadout takes it; measureOn(player, ops) and saveOf(player) alike.
export async function searchParty({ setups, players, items, monsters, learnedOf, rule, apply, raceOn, measureOn, saveOf, log = () => {}, onPlayer = () => {} }) {
    const out = { auras: null, loadout: {} }, ways = players.length > 1 ? auraCands(setups, players, { items, monsters, learnedOf }) : [];
    let auraOps = [];
    if (ways.length > 1) {
        const res = await raceOn([])(ways, 'loadout auras 1', { keep: 1, maxRuns: rule.maxRuns, unitOf: (c) => c.id, pickOf: (c) => c.id, lookKeep: AURA_KEEP });
        if (!res) return null;
        const best = res.skipped ? null : res.best[0];
        auraOps = best?.ops ?? [];
        out.auras = { ways: ways.length, best: best?.auras ?? null, ...(res.skipped ? { skipped: true } : {}) };
        log(`auras: ${ways.length} ways, ${best ? best.desc : 'none chosen'}`);
    }
    const found = {}, seen = {}, first = {};
    const besides = (p) => [...auraOps, ...players.filter((q) => q !== p).flatMap((q) => found[q] ?? [])];
    for (const pass of [1, 2]) for (const [i, p] of players.entries()) {
        const ops = besides(p), key = JSON.stringify(ops);
        if (pass === 2 && (seen[p] === key || !first[p].rows?.length)) continue; // nothing beside this character changed since its first pass
        seen[p] = key;
        const got = await searchLoadout({ setups: apply(setups, ops), player: p, index: i + 1, items, monsters, dungeon: true, learned: learnedOf(p), rule, race: raceOn(ops), measure: measureOn(p, ops), save: saveOf(p), log,
            ...(pass === 2 ? { again: first[p].rows.slice(0, AGAIN_ROWS), inputs: first[p].inputs } : {}) });
        if (!got) return null;
        const { rows, ...shown } = got;
        if (pass === 1) { first[p] = got; out.loadout[p] = shown; } else if (got.best.length) out.loadout[p] = { ...out.loadout[p], best: got.best, stages: [...out.loadout[p].stages, ...got.stages], again: true };
        found[p] = out.loadout[p].best[0]?.ops ?? [];
        onPlayer(p, out);
    }
    return out;
}

// ---- The final check ----
const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;
const errorOf = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1) / v.length) : 0; };

// One loadout of a character with each of its abilities at the level `to` names: what it costs and whether the player can pay it. kind: how the levels were chosen (optionsOf, stepsOf).
function optionAt(setup, b, kind, to, { owned, listed, buy, affordable }) {
    const put = b.ops.filter((o) => o.op === 'ability' && o.ability), known = (h) => owned[h]?.level ?? 0;
    const ops = b.ops.map((o) => (o.op === 'ability' && o.ability ? { ...o, level: to[o.ability] } : o));
    const loadout = [0, 1, 2, 3, 4].map((i) => { const o = ops.find((x) => x.op === 'ability' && x.index === i); return o ? (o.ability ? { abilityHrid: o.ability, level: o.level } : null) : setup.abilities?.[i] ?? null; });
    const price = booksChange(setup.abilities, loadout, owned, buy);
    if (!listed && price.known && price.cost > 0 && put.some((o) => !known(o.ability))) price.costBound = 'upper';
    return { id: `${b.id}@${kind}`, loadout: b, kind, ops, price, levels: put.map((o) => ({ index: o.index, ability: o.ability, known: known(o.ability), to: to[o.ability], upTo: to[o.ability], mark: null, knee: null })), usable: price.known && affordable(price) };
}
// What a character can take: its setup as it stands ({ keep }), and each of its best loadouts at the levels it has (an ability it does not know at 1, with its
// first book) and, where one of them is under `level` (the level the search cast every ability at), with the books up to there.
export function optionsOf(setup, best, { level, ...rules }) {
    const player = setup.name, out = [{ id: `${player}:keep`, keep: true, ops: [], price: { cost: 0, known: true }, usable: true }];
    for (const b of best) {
        const put = b.ops.filter((o) => o.op === 'ability' && o.ability).map((o) => o.ability);
        const own = Object.fromEntries(put.map((h) => [h, rules.owned[h]?.level || 1])), up = Object.fromEntries(put.map((h) => [h, Math.max(own[h], level)]));
        out.push(optionAt(setup, b, 'own', own, rules));
        if (put.some((h) => up[h] !== own[h])) out.push(optionAt(setup, b, 'books', up, rules));
    }
    return out;
}

// The loadouts to take, as one change of the party. options: { <player>: optionsOf }. run(states [ops], k, h): null on a stop. value(ops, player, k, h): the
// figures by seed of the player's own gain (the goal's rule). settle(ops, k, h): called once the first choice has its runs, before any figure is read (the core
// picks the measure there). start: the choice to begin from. limit(): the payback limit in days, 0 for a goal that has none.
// { choice: { <player>: option }, rows: { <player>: [{ option, gain, se, seeds, hours, status, tied }] } }, or null. gain: against the character's own setup, the others
// at their choice. status: 'in', 'out' (its high end is under 0), 'unsettled', 'noSeller', 'overBudget'. tied: this check cannot tell it from the one chosen.
export async function partyCheck({ players, options, run, value, settle = () => {}, limit = () => 0, schedule = PARTY_SCHEDULE, start = null, margin = MARGIN }) {
    const sure = (d) => errorsAt(margin, d.seeds - 1) * d.se; // the half width of a difference's range
    const choice = start ? { ...start } : Object.fromEntries(players.map((p) => { const list = options[p].filter((o) => o.usable && !o.keep); return [p, list.find((o) => o.loadout === list[0].loadout && o.kind === 'books') ?? list[0] ?? options[p][0]]; }));
    const stateOf = (p, o) => players.flatMap((q) => (q === p ? o.ops : choice[q].ops));
    let rows = {}, settled = false;
    for (let round = 0; round < ROUNDS; round++) {
        const usable = Object.fromEntries(players.map((p) => [p, options[p].filter((o) => o.usable)])), was = { ...choice };
        rows = {};
        // One character after the other, each beside the choices made so far: two loadouts that spoil each other never both go, nor both stay.
        for (const p of players) {
            const at = new Map(), go = async (list, i) => { const { k, h } = schedule[i]; if (!await run(list.map(({ p, o }) => stateOf(p, o)), k, h)) return false; for (const { o } of list) at.set(o, i); return true; };
            if (!await go(usable[p].map((o) => ({ p, o })), 0)) return null;
            if (!settled) { settle(players.flatMap((q) => choice[q].ops), schedule[0].k, schedule[0].h); settled = true; }
            // `a` less `b`, on the seeds of the best precision both have.
            const less = (a, b) => { const { k, h } = schedule[Math.min(at.get(a), at.get(b))], x = value(stateOf(p, a), p, k, h), y = value(stateOf(p, b), p, k, h), d = Object.keys(x).map((s) => x[s] - y[s]); return { gain: mean(d), se: errorOf(d), seeds: d.length, hours: h }; };
            const keep = usable[p][0];
            // From the cheapest up, a loadout takes the place of the one before when it is clearly better and, on a goal with a payback, what it costs more is worth paying.
            const pickOf = () => {
                let best = keep;
                for (const { o } of usable[p].slice(1).map((o) => ({ o, gain: less(o, keep).gain })).sort((a, b) => a.o.price.cost - b.o.price.cost || b.gain - a.gain)) {
                    const d = less(o, best), more = o.price.cost - best.price.cost;
                    if (d.gain > sure(d) && d.gain > 0 && (!limit() || more <= d.gain * limit())) best = o;
                }
                return best;
            };
            let pick = pickOf();
            for (let i = 1; i < schedule.length; i++) {
                const near = usable[p].filter((o) => o !== pick && Math.abs(less(o, pick).gain) <= sure(less(o, pick)) && less(o, pick).se > 0);
                if (!near.length) break;
                if (!await go([...new Set([pick, keep, ...near])].filter((o) => at.get(o) < i).map((o) => ({ p, o })), i)) return null;
                pick = pickOf();
            }
            rows[p] = options[p].filter((o) => !o.keep).map((option) => {
                if (!option.usable) return { option, status: option.price.known ? 'overBudget' : 'noSeller' };
                const d = less(option, keep), v = option === pick ? null : less(option, pick);
                return { option, ...d, status: d.gain > sure(d) && d.gain > 0 ? 'in' : d.gain + sure(d) < 0 ? 'out' : 'unsettled', ...(option === pick ? { chosen: true } : Math.abs(v.gain) <= sure(v) ? { tied: true } : {}) };
            });
            choice[p] = pick;
        }
        if (players.every((p) => was[p] === choice[p])) break;
    }
    return { choice, rows };
}

// The levels in between for the abilities that are new in the chosen loadouts: optionsOf has them at level 1 and at the search's common level only, and the best buy is often neither.
//   with a payback    each new ability's ladder from level 1, as the planet search walks it (books.mjs abilityLadder): a level is bought while it pays back by itself
//   without one       the lowest level of levelSteps that cannot be told from the best of them, one ability after the other, up to the common level
// The party stays at `choice` but for the ability read. uses(ops, player, k, h): that player's casts a day by ability, null when not known. Returns { <player>: option } (kind 'steps') for
// those whose levels are other than the options they have, or null on a stop; the caller lets partyCheck choose between them and those.
export async function stepsOf({ players, setups, options, choice, level, rules, run, value, uses, limit, schedule = PARTY_SCHEDULE, margin = MARGIN }) {
    const out = {}, first = schedule[0], last = schedule.at(-1);
    for (const p of players) {
        const now = choice[p], fresh = now.keep ? [] : now.levels.filter((l) => !l.known && level[p] > 1).map((l) => l.ability);
        if (!fresh.length) continue;
        const held = {}; // ability -> the level its gain alone would take it to, where the budget stops it lower
        const setup = setups.find((s) => s.name === p), at = Object.fromEntries(now.levels.map((l) => [l.ability, l.to]));
        const stateOf = (to) => players.flatMap((q) => (q === p ? now.ops.map((o) => (o.op === 'ability' && o.ability ? { ...o, level: to[o.ability] } : o)) : choice[q].ops));
        const less = (a, b, k, h) => { const x = value(a, p, k, h), y = value(b, p, k, h); return Object.fromEntries(Object.keys(x).map((s) => [s, x[s] - y[s]])); };
        if (limit()) {
            for (const h of fresh) at[h] = 1;
            const base = stateOf(at);
            if (!await run([base], first.k, first.h)) return null;
            const casts = uses(base, p, first.k, first.h);
            if (!casts) continue; // (the runs carry no casts a day: no level can be judged by its payback)
            const to = { ...at }, parts = [];
            for (const ability of fresh) {
                const got = await abilityLadder({ ability, from: 1, xp: 0, unit: BOOK_OF[ability] ? rules[p].buy(BOOK_OF[ability].hrid) : Infinity, perDay: perDayOf(casts, ability), limit: limit(), schedule, margin, measure: async (levels, k, h) => {
                    const up = stateOf({ ...at, [ability]: 1 + levels });
                    return await run([base, up], k, h) ? { samples: less(up, base, k, h), uses: uses(up, p, k, h) } : null;
                } });
                if (!got) return null;
                to[ability] = 1 + got.r.levels;
                parts.push({ from: 1, to: to[ability], perLevel: got.r.perLevel, costAt: (l) => got.changeAt(l).cost });
            }
            // (over the budget together: the levels it pays for, as in the planet search's check)
            const levels = levelsWithin(parts, (ls) => { const o = optionAt(setup, now.loadout, 'steps', { ...to, ...Object.fromEntries(fresh.map((h, i) => [h, ls[i]])) }, rules[p]); return o.usable || !o.price.known; });
            if (levels) fresh.forEach((h, i) => { if (levels[i] < to[h]) { held[h] = to[h]; to[h] = levels[i]; } });
            Object.assign(at, to);
        } else for (const ability of fresh) {
            const steps = levelSteps(level[p]), stateAt = (l) => stateOf({ ...at, [ability]: l });
            if (!await run(steps.map(stateAt), first.k, first.h)) return null;
            const of = (l) => mean(Object.values(value(stateAt(l), p, first.k, first.h))), best = steps.reduce((a, l) => (of(l) > of(a) ? l : a));
            const told = (l, { k, h }) => { const d = Object.values(less(stateAt(best), stateAt(l), k, h)); return mean(d) > errorsAt(margin, d.length - 1) * errorOf(d); };
            let take = best;
            for (const l of steps.filter((x) => x < best && !told(x, first))) {
                if (!await run([stateAt(l), stateAt(best)], last.k, last.h)) return null; // (a first look may miss a difference: asked again on the longest runs)
                if (!told(l, last)) { take = l; break; }
            }
            at[ability] = take;
        }
        if (!options[p].some((o) => o.loadout === now.loadout && o.levels.every((l) => l.to === at[l.ability]))) {
            out[p] = optionAt(setup, now.loadout, 'steps', at, rules[p]);
            for (const l of out[p].levels) if (held[l.ability]) l.byBudget = held[l.ability];
        }
    }
    return out;
}
// The levels asked about, as the ladder steps: 1, 10 and 20 above it, twice as far each time, and the top.
export function levelSteps(top) {
    const up = firstSteps(top - 1);
    while (up.length && up.at(-1) * 2 < top - 1) up.push(up.at(-1) * 2);
    return [...new Set([1, ...up.map((x) => 1 + x), top])];
}

// The rows as the result carries them (result.loadout[<player>].final): one per loadout, the chosen kind of levels, else the better one; the best first.
export function partyRows(player, rows, { limit = 0 } = {}) {
    const by = new Map();
    for (const r of rows) {
        const id = r.option.loadout.id, was = by.get(id), rank = (x) => (x.chosen ? 2 : x.gain === undefined ? 0 : 1);
        if (!was || rank(r) > rank(was) || (rank(r) === rank(was) && (r.gain ?? 0) > (was.gain ?? 0))) by.set(id, r);
    }
    return [...by.values()].map((r) => {
        const { option: o } = r, b = o.loadout, books = [...(o.price.note ?? '').matchAll(/(\d+) x /g)].reduce((a, m) => a + Number(m[1]), 0);
        return { player, id: b.id, special: b.special, abilities: b.abilities, triggers: b.triggers, status: r.status, party: true, ...(r.chosen ? { chosen: true } : {}), ...(r.tied ? { tied: true } : {}), levels: o.levels, ops: o.ops,
            ...(o.price.known ? { books, cost: o.price.cost, note: o.price.note, ...(o.price.costBound ? { costBound: o.price.costBound } : {}) } : {}),
            ...(r.gain === undefined ? {} : { gain: r.gain, gainSe: r.se, seeds: r.seeds, hours: r.hours, payback: limit && r.gain > 0 ? Math.max(o.price.cost, 0) / r.gain : null }) };
    }).sort((a, b) => Number(!!b.chosen) - Number(!!a.chosen) || (b.gain ?? -Infinity) - (a.gain ?? -Infinity));
}
