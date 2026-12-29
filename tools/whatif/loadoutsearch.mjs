// The ability loadout search of one character, the rest of the party held (docs/codebase/whatif-loadout.md, "The search"): which whole loadouts are raced, in
// which stages, and what goes from one stage to the next. The race itself is core.mjs race() with `several` (rounds.mjs severalEnd): this file runs nothing
// itself, it gets race() and the measuring run from the core.
//
// Stages, each a race that ends when `keep` loadouts or fewer stand or each one standing has `maxRuns` runs, its `keep` best going on:
//   sets      every set with every special, in one order, every ability at one common level
//   specials  a tank only: its first stage has every set with one special, and its `tankSets` best sets race here with every special
//   orders    the survivors in every order the rules allow
// Skip leaves a stage out: what stood before it goes on (nothing, for the first). Accept takes the best as they stand.
import { playerFit, poolContext, abilityPool } from './stylefit.mjs';
import { loadoutsOf, allowedOrders, firstLookLevel, measureRuns, loadoutCands } from './levers/loadout.mjs';
import { meanEnemyHp, zoneCharges } from './triggers.mjs';

export const KEEP = 10, MAX_RUNS = 4, TANK_SETS = 20;
export const TANK_ALONE_TWO_PASSES = true; // a tank playing alone gets the two passes of a tank in a party (sets, then specials); false: the full count in one stage
export const MEASURE = { seeds: [1], hours: 20 }; // the runs that measure an ability's mean hit or heal: the value they feed is a trigger's threshold, so a few % is enough

const setOf = (c) => [...c.abilities].sort().join(), loadoutOf = (c) => `${c.special}|${setOf(c)}`;

// Resolves with result.loadout[player], or null when a stop ended a race. `race(cands, stage, several)`: core.mjs race(); `measure({ ability, ops })`: the
// ability's mean hit and heal; `save(stage, rows, { kept, of })`: every loadout a stage tried, and how many go on; it may answer a promise (the page's store).
export async function searchLoadout({ setups, player, index, items, monsters, dungeon = false, learned, rule, race, measure, save = () => {}, log = () => {}, again = null, inputs: known = null }) {
    const setup = setups.find((s) => s.name === player), fit = playerFit(setup, items);
    const pool = abilityPool(fit, poolContext(setups, player, items, { monsters, dungeon, learned: learned ?? [] })), all = loadoutsOf(setup, pool), level = firstLookLevel(setup);
    const out = { role: fit.role, level, loadouts: all.length, noLearnedList: !learned, stages: [], best: [] };
    if (!all.length) return out;
    const measured = {};
    if (!known) for (const run of measureRuns(setup, pool, level)) measured[run.ability] = await measure(run);
    const inputs = known ?? { enemyHp: meanEnemyHp(monsters), measured, partySize: setups.length, ...(zoneCharges(monsters) ? { charging: true } : {}), ...(dungeon ? { dungeon: true } : {}) };
    out.inputs = inputs;
    const candsOf = (list) => loadoutCands(setup, list, { level, inputs });

    const tried = []; // (a dungeon) every row, the last stage's first, the best of a stage first: what the second pass of loadoutparty.mjs takes up
    // One stage: the best of `cands`, or `before` when it was skipped; null on a stop.
    async function stage(name, cands, before, { keep, unitOf, pickOf }) {
        const label = `loadout ${name} ${index}`, res = await race(cands, label, { keep, maxRuns: rule.maxRuns, unitOf, pickOf });
        if (!res) return null;
        const best = res.skipped ? before : res.best;
        if (dungeon && !again) tried.unshift(...[...cands].sort((a, b) => (b.lookFigure ?? -Infinity) - (a.lookFigure ?? -Infinity)));
        out.stages.push({ stage: name, rows: cands.length, loadouts: new Set(cands.map(unitOf)).size, out: cands.filter((c) => c.out).length, runs: cands.reduce((a, c) => a + (c.k || 0), 0), kept: best.length, ...(res.skipped ? { skipped: true } : {}) });
        await save(label, cands.map((c) => ({ id: c.id, runs: c.k || 0, net: c.est?.net ?? c.est?.gain ?? null, se: c.est?.netSe ?? c.est?.se ?? null, ...(c.out ? { beatenBy: c.beatenBy?.[0]?.id ?? null } : {}) })), { kept: best.length, of: out.stages.at(-1).loadouts });
        log(`${player} loadout ${name}: ${cands.length} rows, ${best.length} go on`);
        return best;
    }

    const special = setup.abilities?.[0]?.abilityHrid, first = pool.specials.includes(special) ? special : pool.specials[0];
    // In a dungeon every character takes the two passes: which special it brings was chosen with the party's auras, and its best sets try the others.
    const twoPasses = (dungeon || (fit.role === 'tank' && (setups.length > 1 || TANK_ALONE_TWO_PASSES))) && new Set(all.map((l) => l.special)).size > 1;
    let best;
    if (again) {
        best = await stage('again', candsOf(again), [], { keep: rule.keep, unitOf: loadoutOf, pickOf: loadoutOf });
        if (!best) return null;
        out.best = best.map((c) => ({ id: c.id, special: c.special, abilities: c.abilities, triggers: c.triggers, ops: c.ops }));
        return out;
    }
    if (twoPasses) {
        const sets = await stage('sets', candsOf(all.filter((l) => l.special === first)), [], { keep: rule.tankSets, unitOf: setOf, pickOf: setOf });
        if (!sets) return null;
        const go = new Set(sets.map(setOf));
        best = sets.slice(0, rule.keep);
        if (go.size) best = await stage('specials', candsOf(all.filter((l) => go.has(setOf(l)))), best, { keep: rule.keep, unitOf: loadoutOf, pickOf: loadoutOf });
    } else best = await stage('sets', candsOf(all), [], { keep: rule.keep, unitOf: loadoutOf, pickOf: loadoutOf });
    if (!best) return null;
    // Every order of each survivor, its first one among them (its runs are in the store), with the triggers it won with. Each row counts as one for the
    // stage's end; of one loadout only its best order goes on.
    const orders = best.flatMap((c) => candsOf(allowedOrders(c.abilities, pool).map((abilities) => ({ special: c.special, abilities, triggers: c.triggers }))));
    if (orders.length > best.length) best = await stage('orders', orders, best, { keep: rule.keep, unitOf: (c) => c.id, pickOf: loadoutOf });
    if (!best) return null;
    out.best = best.map((c) => ({ id: c.id, special: c.special, abilities: c.abilities, triggers: c.triggers, ops: c.ops }));
    if (dungeon) out.rows = [...new Map([...best, ...tried].map((c) => [c.id, { special: c.special, abilities: c.abilities, triggers: c.triggers }])).values()];
    return out;
}
