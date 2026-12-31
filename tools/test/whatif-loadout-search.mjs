// Test: the ability loadout search (tools/whatif/loadoutsearch.mjs, core.mjs race() with `several`, rounds.mjs severalEnd / severalBest, levers/loadout.mjs
// loadoutCands). The cut and the candidates alone, then whole searches of a melee on the synthetic pool (synthetic/loadout-scenario.mjs): the ten best go on, how
// a stage ends, the cast orders, two characters, what is refused. The mage and the tanks: whatif-loadout-classes.mjs; stop, resume and the buttons:
// whatif-loadout-stop.mjs.
// Usage: node tools/test/run-tests.mjs whatif-loadout-search.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { eliminate, severalEnd, severalBest, bounds } from '../whatif/rounds.mjs';
import { createParts } from '../whatif/progress.mjs';
import { loadoutCands, allowedOrders } from '../whatif/levers/loadout.mjs';
import { applyOps } from '../../src/whatif/applyOps.mjs';
import { A, name, scenarioOf, search, key, mostRuns, tried, bestOfRows, PARTY, TEN, TEN_KEYS, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck();

// ---- The cut: a loadout leaves only when its best case is under another's worst case ----
{
    const c = (id, net, netSe, k = 2) => ({ id, player: 'P', cost: { cost: 0 }, monotone: false, k, est: { net, netSe } });
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let same = true, some = 0;
    for (let t = 0; t < 40; t++) {
        const list = Array.from({ length: 60 }, (_, i) => c('c' + i, (rnd() - 0.8) * 1000, 5 + rnd() * 60)), ends = list.map((x) => ({ lo: x.est.net - 3 * x.est.netSe, hi: x.est.net + 3 * x.est.netSe }));
        const top = Math.max(...ends.map((e) => e.lo)), [pool] = eliminate(list, { goal: 'profit', mult: 3, current: false, oneBeater: true });
        list.forEach((x, i) => { if ((x.out === 'beaten') !== (ends[i].hi < top)) same = false; if (x.out) { some++; if (x.beatenBy.length !== 1) same = false; } });
        if (pool.noChange || pool.changes.length !== list.filter((x) => !x.out).length) same = false;
    }
    check(same && some > 500, `cut: out exactly when the upper end is under the highest lower end, the setup as it is beating no one (40 pools, ${some} out)`);
    const plain = (opts) => { let s2 = 11; const r2 = () => (s2 = (s2 * 16807) % 2147483647) / 2147483647; const list = Array.from({ length: 80 }, (_, i) => c('c' + i, (r2() - 0.3) * 1000, 5 + r2() * 60)); eliminate(list, { goal: 'profit', mult: 3, ...opts }); return list.map((x) => x.out ?? '-').join(); };
    check(plain({}) === plain({ oneBeater: true }), 'cut: judged against the best lower end alone, the same ones go out as against all of them');
    // The baseline here is another loadout, not the current setup: a set whose party gain is clearly below 0 is worse than that baseline, no loss for the party (rounds.mjs partyLoses), so it stays and can beat others.
    const below = (opts) => { const list = [[-10, 'a'], [-500, 'b']].map(([net, id]) => { const x = c(id, net, 1); Object.assign(x.est, { gain: net, se: 1 }); return x; }); eliminate(list, { goal: 'profit', mult: 3, ...opts }); return list.map((x) => (x.out ? x.beatenBy[0].id ?? 'current' : 'in')).join(); };
    check(below({ current: false, oneBeater: true }) === 'in,a' && below({}) === 'current,current', 'cut: sets all below the baseline are judged against each other alone; against the current setup the party would lose on both', `${below({ current: false, oneBeater: true })} | ${below({})}`);
    check(bounds(c('x', 10, 1), 'profit', 3).lo === 7, 'cut: the ends are the mean and 3 errors');
    const st = (n, k) => Array.from({ length: n }, (_, i) => ({ k, u: i, l: i % 3, est: { v: i } })), rule = { keep: 10, maxRuns: 4, unitOf: (x) => x.u, pickOf: (x) => x.l };
    check(severalEnd(st(10, 2), rule) && !severalEnd(st(11, 3), rule) && severalEnd(st(11, 4), rule) && !severalEnd([...st(11, 4), { k: 3, u: 99 }], rule), 'end: 10 or fewer standing, or every one standing with 4 runs');
    check(severalBest(st(11, 4), rule, (a, b) => b.est.v - a.est.v).map((x) => x.u).join() === '10,9,8', 'end: the best of each kind go on, best first');
}

// ---- The candidates: the ops put the whole loadout on ----
{
    const me = { name: 'P', player: { intelligenceLevel: 120 }, abilities: ['revive', 'poke', 'maim', null, 'smack'].map((n) => (n ? { abilityHrid: A(n), level: 40 } : null)), triggerMap: {} };
    const inputs = { enemyHp: 900, partySize: 2, measured: { [A('rejuvenate')]: { hit: { mean: 0, n: 0 }, heal: { mean: 100, n: 9 } }, [A('heal')]: { hit: { mean: 0, n: 0 }, heal: { mean: 300, n: 9 } } } };
    const list = loadoutCands(me, [{ special: A('insanity'), abilities: [A('firestorm'), A('rejuvenate'), A('heal')] }], { level: 25, inputs });
    check(list.length === 4 && new Set(list.map((c) => c.id)).size === 4 && new Set(list.map((c) => JSON.stringify(c.triggers))).size === 4, 'candidates: two heals, one row per pair of their triggers');
    const [after] = applyOps([me], list[0].ops);
    check(JSON.stringify(after.abilities) === JSON.stringify([{ abilityHrid: A('insanity'), level: 25 }, { abilityHrid: A('firestorm'), level: 25 }, { abilityHrid: A('rejuvenate'), level: 25 }, { abilityHrid: A('heal'), level: 25 }, null]), 'candidates: every slot takes the loadout at the one level, and a slot it does not fill is emptied', JSON.stringify(after.abilities));
    check(after.triggerMap[A('firestorm')][0].value === 600 && Object.keys(after.triggerMap).length === 4, 'candidates: every ability of the loadout gets its trigger');
    const one = loadoutCands(me, [{ special: null, abilities: [A('rejuvenate')], triggers: { [A('rejuvenate')]: 'missing' } }], { level: 25, inputs });
    check(one.length === 1 && one[0].triggers[A('rejuvenate')] === 'missing' && one[0].ops[0].ability === null, 'candidates: a survivor keeps the trigger it won with; no special empties the first slot');
}

// ---- A melee whose best ten are known (equal, 200,000 a day above the next), each loadout far below the setup as it is ----
{
    const r = await search(scenarioOf(PARTY, TEN, { sd: 5000 })), l = r.result.loadout.Sword, sets = tried(r, 'loadout sets 1');
    check(r.outcome.stopped === false && l.role === 'melee' && l.loadouts === 175 && l.level === 30, 'melee: 35 sets with 5 specials, at the level held', JSON.stringify([l.loadouts, l.level]));
    check(l.stages[0].stage === 'sets' && l.stages[0].rows === 175 && l.stages[0].kept === 10 && l.stages[1].stage === 'orders' && l.stages.length === 2, 'melee: the sets, then the orders', JSON.stringify(l.stages));
    check(l.best.map(key).sort().join('|') === TEN_KEYS.join('|'), 'melee: the ten best loadouts by their written gains go on, though the setup as it is beats them all', `\n  got  ${l.best.map(key).join(' | ')}\n  want ${TEN_KEYS.join(' | ')}`);
    check(l.best.map(key).join('|') === bestOfRows(tried(r, 'loadout orders 1'), 10).join('|'), 'melee: best first, by what the last stage measured', `\n  got  ${l.best.map(key).join(' | ')}\n  want ${bestOfRows(tried(r, 'loadout orders 1'), 10).join(' | ')}`);
    check(r.partials.some((p) => p.loadout?.Sword?.best.length === 10), 'melee: the live report has them before the search ends');
    check(r.result.steps.length === 0 && r.result.singles.length === 0 && !JSON.stringify(r.result.changes ?? []).includes('loadout='), 'melee: nothing is bought and no loadout is listed as a single change', JSON.stringify([r.result.steps.length, r.result.singles.length, r.result.changes?.length]));
    check(/## Ability loadouts of Sword: the best 10 of 175/.test(r.markdown) && /every ability at level 30/.test(r.markdown), 'melee: the report lists them, with the level');
    const beaten = sets.filter((x) => 'beatenBy' in x);
    check(sets.length === 175 && beaten.length === 165 && beaten.every((x) => x.beatenBy), `melee: every loadout tried is kept, with the one that beat it (${beaten.length} out)`);
    const left = r.rounds.filter((x) => x.stage === 'loadout sets 1').map((x) => x.candidates.contending + x.candidates.paused);
    check(left.length < 3 && left.pop() === 10 && left.every((n) => n > 10), 'melee: the stage ends as soon as ten stand, before the 4 runs', JSON.stringify([left, l.stages[0]]));
    check(mostRuns(r) <= 4 && r.rounds.filter((x) => !x.part).every((x) => x.pools.every((p) => p.leaders.every((w) => w.readingSeeds === 0))), 'melee: at most 4 runs each, none on fresh seeds', String(mostRuns(r)));
    const parts = r.lastProgress.parts.map((p) => `${p.kind}:${p.index}:${p.state}`);
    check(parts[0] === 'loadout-sets:1:done' && parts[1] === 'loadout-orders:1:done' && !parts.some((p) => p.startsWith('loadout-specials')), 'melee: a progress row for each stage', parts.join());
}

// ---- Noise that hides every difference: each one standing gets its 4 runs, then the stage ends ----
{
    const sc = scenarioOf(PARTY, TEN, { sd: 5e7 }), [r, more] = [await search(sc), await search(sc, { ahead: 0 })], l = r.result.loadout.Sword, st = l.stages[0];
    check(st.out === 0 && st.runs === 175 * 4 && mostRuns(r) === 4 && l.best.length === 10, 'noise: nothing is cut, every loadout has 4 runs and no fifth, ten go on', JSON.stringify([st, mostRuns(r)]));
    check(l.best.map(key).sort().join('|') === bestOfRows(tried(r, 'loadout sets 1'), 10).sort().join('|'), 'noise: the ten that measured best go on');
    check(JSON.stringify(more.result.loadout) === JSON.stringify(r.result.loadout), 'noise: the runs made ahead change no pick');
}

// ---- The orders: an ability worth more in the first slot ends up there, and each loadout goes on in one order ----
{
    const gains = { ...TEN, crippling_slash: -900000, frenzy: -700000 };
    const r = await search(scenarioOf(PARTY, gains, { sd: 5000, firsts: { frenzy: 60000 } })), best = r.result.loadout.Sword.best, shown = best.map((l) => l.abilities.map(name).join()).join(' | ');
    const before = tried(r, 'loadout sets 1').filter((x) => !('beatenBy' in x));
    check(before.length === 10 && before.every((x) => !/\|frenzy,/.test(x.id)), 'orders: in the first stage none has it first (the order held now)', before.map((x) => x.id).join(' '));
    check(best.length === 10 && best.every((l) => allowedOrders(l.abilities).some((o) => o[0] === A('frenzy')) && l.abilities[0] === A('frenzy')), 'orders: the ability worth more in the first slot stands there', shown);
    check(new Set(best.map(key)).size === best.length, 'orders: a loadout goes on once, in its best order');
}

// ---- Two characters, one after the other ----
{
    const r = await search(scenarioOf(PARTY, TEN), { players: 'Sword,Archer', loadoutRuns: 2 });
    check(Object.keys(r.result.loadout).join() === 'Sword,Archer' && r.result.loadout.Archer.role === 'ranged' && r.lastProgress.parts.filter((p) => /^loadout/.test(p.kind)).map((p) => p.index).join() === '1,1,2,2,1,2', 'two characters: each has its own stages, the two final checks last');
}

// ---- A dungeon: the same search, with the abilities and triggers only a dungeon has ----
{
    const sc = scenarioOf(PARTY, { ...TEN, toughness: -1100000 }), den = { zone: '/actions/combat/chimerical_den', tier: 0 };
    sc.model.dungeon = { completedPerHour: 6, failedShare: 0 };
    const r = await search(sc, den), l = r.result.loadout.Sword, ids = tried(r, 'loadout sets 1').map((x) => x.id);
    check(r.outcome.stopped === false && l.loadouts === 350 && ids.some((x) => x.includes('toughness')), 'dungeon: searched, a melee has Toughness too: 70 sets with 5 specials', String(l.loadouts));
    check(l.best.length === 5 && l.best.every((b) => TEN_KEYS.includes(key(b))), 'dungeon: five go on, all of the ten best by their written gains, none with Toughness, which is worth nothing here', l.best.map(key).join(' | '));
}

// ---- What the search refuses, and what `all` means ----
{
    const refused = async (extra) => { try { await search(scenarioOf(PARTY, TEN), extra); return ''; } catch (e) { return e.message; } };
    check(/--loadout-runs/.test(await refused({ loadoutRuns: 1 })), 'fewer runs than a first round has is refused');
    const partsOf = async (levers) => { let stop = null, parts = null; await search(scenarioOf({ Sword: ['slash'] }, {}), { levers }, { onStart: (s) => { stop = s; }, onProgress: (p) => { if (p.parts?.length) { parts = p.parts; stop.requested = true; } } }).catch(() => {}); return (parts ?? []).map((p) => p.kind); };
    const all = await partsOf('all'), alone = await partsOf('loadout');
    check(all.length > 0 && !all.some((k) => /^loadout/.test(k)) && alone.some((k) => /^loadout/.test(k)), '`all` does not start the loadout search yet', all.join());
    const t = createParts({ stages: [{ k: 2, h: 50 }], maxSteps: 3, loadouts: 1 }), rows = (stage) => t.sync({ stage, round: 1, runsPlanned: 4, runsDone: 1 }).filter((p) => /^loadout/.test(p.kind)).map((p) => `${p.kind}:${p.state}`).join();
    check(rows('start') === 'loadout-sets:waiting,loadout-orders:waiting' && rows('loadout specials 1') === 'loadout-sets:skipped,loadout-specials:running,loadout-orders:waiting', 'progress: the rows wait from the start; the specials have one only when they run', rows('start'));
}
end();
