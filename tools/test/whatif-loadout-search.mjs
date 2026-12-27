// Test: the ability loadout search (tools/whatif/loadoutsearch.mjs, core.mjs race() with `several`, rounds.mjs severalEnd / severalBest, levers/loadout.mjs
// loadoutCands). Whole searches on the synthetic pool, where every ability has a gain written here, so the best loadouts are known beforehand: the ten best go
// on, how a stage ends, the cast orders, a heal's two triggers, the two passes of a tank in a party, a stop and a resume, the two stage buttons, a dungeon.
// Usage: node tools/test/run-tests.mjs whatif-loadout-search.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadScenario, runSynthetic } from '../whatif/synthetic.mjs';
import { eliminate, severalEnd, severalBest, bounds } from '../whatif/rounds.mjs';
import { createParts } from '../whatif/progress.mjs';
import { loadoutCands, allowedOrders } from '../whatif/levers/loadout.mjs';
import { applyOps } from '../../src/whatif/applyOps.mjs';

const items = JSON.parse(readFileSync(new URL('../../src/combatsimulator/data/itemDetailMap.json', import.meta.url), 'utf8'));
let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const A = (n) => '/abilities/' + n, name = (h) => h.split('/').pop();
const source = loadScenario(fileURLToPath(new URL('./synthetic/scenario.json', import.meta.url)));
const weapon = (style, damage) => Object.values(items).find((i) => /main_hand|two_hand/.test(i.equipmentDetail?.type || '') && i.equipmentDetail.combatStats?.combatStyleHrids?.[0]?.endsWith('/' + style) && !(i.equipmentDetail.combatStats.defensiveDamage > 0) && (!damage || i.equipmentDetail.combatStats.damageType?.endsWith('/' + damage)));
const WEAPON = { mage: weapon('magic', 'nature'), ranged: weapon('ranged'), stab: weapon('stab'), slash: weapon('slash'), tank: items['/items/cheese_bulwark'] };

// A party of `members` ({ <name>: [class, held abilities] }), 120 Intelligence (every slot open). `gains`: { <ability>: loot per day it adds }; `firsts`: extra
// loot when that ability stands in the first normal slot. The setup as it is reads 0, so with gains below 0 it is above every loadout.
function scenarioOf(members, gains = {}, { sd = 100, firsts = {} } = {}) {
    const names = Object.keys(members), each = (v) => Object.fromEntries(names.map((n) => [n, v]));
    const players = names.map((n) => {
        const [cls, held = []] = members[n], w = WEAPON[cls], s = structuredClone(source.players[0]);
        s.name = n; s.player.intelligenceLevel = 120;
        for (const k of ['attackLevel', 'meleeLevel', 'rangedLevel', 'magicLevel', 'defenseLevel', 'staminaLevel']) s.player[k] = 120;
        s.player.equipment = [{ itemLocationHrid: '/item_locations/' + (w.equipmentDetail.type.endsWith('two_hand') ? 'two_hand' : 'main_hand'), itemHrid: w.hrid, enhancementLevel: 0 }];
        s.abilities = [0, 1, 2, 3, 4].map((i) => (held[i] ? { abilityHrid: A(held[i]), level: 30 } : null));
        return s;
    });
    const effects = [...Object.entries(firsts).map(([a, loot]) => ({ match: { op: 'ability', ability: A(a), index: 1 }, loot: loot + (gains[a] ?? 0) })), ...Object.entries(gains).map(([a, loot]) => ({ match: { op: 'ability', ability: A(a) }, loot }))];
    return { ...source, name: 'loadouts', players, effects, exports: undefined, budgets: each(0), model: { ...source.model, lootPerDay: 3e6, lootSd50: sd, supplies: each(1000), suppliesSd50: 0, need: each({ hp: 1, mp: 1 }), noiseSalt: 'l' },
        request: { goal: 'profit', levers: ['loadout'], 'max-steps': 0, players: names.slice(0, 1).join() } };
}
const quiet = console.log;
const search = async (sc, extra = {}, opts = {}) => { console.log = () => {}; try { return await runSynthetic(sc, extra, opts); } finally { console.log = quiet; } };
const key = (l) => [name(l.special ?? 'none'), ...l.abilities.map(name).sort()].join(' ');
const runsOf = (r) => { const m = new Map(); for (const x of r.records) if (x.tag === 'variant') m.set(x.key, (m.get(x.key) || 0) + 1); return [...m.values()]; };
const tried = (r, stage) => r.aux.get('loadouts.json')[stage].rows;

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
    check(bounds(c('x', 10, 1), 'profit', 3).lo === 7, 'cut: the ends are the mean and 3 errors');
    const st = (n, k) => Array.from({ length: n }, (_, i) => ({ k, u: i, l: i % 3, est: { v: i } })), rule = { keep: 10, maxRuns: 4, unitOf: (x) => x.u, pickOf: (x) => x.l };
    check(severalEnd(st(10, 2), rule) && !severalEnd(st(11, 3), rule) && severalEnd(st(11, 4), rule) && !severalEnd([...st(11, 4), { k: 3, u: 99 }], rule), 'end: 10 or fewer standing, or every one standing with 4 runs');
    check(severalBest(st(11, 4), rule, (a, b) => b.est.v - a.est.v).map((x) => x.u).join() === '10,9,8', 'end: the best of each kind go on, best first');
}

// ---- The candidates: the ops put the whole loadout on ----
{
    const me = { name: 'P', player: { intelligenceLevel: 120 }, abilities: [A('revive'), A('poke'), A('maim'), null, A('smack')].map((h) => (h?.length ? { abilityHrid: h, level: 40 } : null)), triggerMap: {} };
    const inputs = { enemyHp: 900, partySize: 2, measured: { [A('rejuvenate')]: { hit: { mean: 0, n: 0 }, heal: { mean: 100, n: 9 } }, [A('heal')]: { hit: { mean: 0, n: 0 }, heal: { mean: 300, n: 9 } } } };
    const list = loadoutCands(me, [{ special: A('insanity'), abilities: [A('firestorm'), A('rejuvenate'), A('heal')] }], { level: 25, inputs });
    check(list.length === 4 && new Set(list.map((c) => c.id)).size === 4 && new Set(list.map((c) => JSON.stringify(c.triggers))).size === 4, 'candidates: two heals, one row per pair of their triggers');
    const [after] = applyOps([me], list[0].ops);
    check(JSON.stringify(after.abilities) === JSON.stringify([{ abilityHrid: A('insanity'), level: 25 }, { abilityHrid: A('firestorm'), level: 25 }, { abilityHrid: A('rejuvenate'), level: 25 }, { abilityHrid: A('heal'), level: 25 }, null]), 'candidates: every slot takes the loadout at the one level, and a slot it does not fill is emptied', JSON.stringify(after.abilities));
    check(after.triggerMap[A('firestorm')][0].value === 600 && Object.keys(after.triggerMap).length === 4, 'candidates: every ability of the loadout gets its trigger');
    const one = loadoutCands(me, [{ special: null, abilities: [A('rejuvenate')], triggers: { [A('rejuvenate')]: 'missing' } }], { level: 25, inputs });
    check(one.length === 1 && one[0].triggers[A('rejuvenate')] === 'missing' && one[0].ops[0].ability === null, 'candidates: a survivor keeps the trigger it won with; no special empties the first slot');
}

// ---- A melee whose best ten are known, each loadout far below the setup as it is ----
const party = { Sword: ['slash', ['speed_aura', 'berserk', 'cleave']], Mage: ['mage'], Archer: ['ranged'] };
const SLASH = ['precision', 'berserk', 'frenzy', 'crippling_slash', 'cleave', 'maim', 'scratch'], SPECIALS = ['insanity', 'speed_aura', 'critical_aura', 'fierce_aura', 'mystic_aura'];
const gains = Object.fromEntries([...SLASH, ...SPECIALS].map((a, i) => [a, -900000 + [0, 40000, 7000, 90000, 21000, 52000, 13000, 3000, 160000, 1500, 800, 5000][i]]));
const pick4 = (l) => l.flatMap((a, i) => l.slice(i + 1).flatMap((b, j) => l.slice(i + j + 2).flatMap((c, k) => l.slice(i + j + k + 3).map((d) => [a, b, c, d]))));
const ranked = pick4(SLASH).flatMap((s) => SPECIALS.map((sp) => ({ id: [sp, ...[...s].sort()].join(' '), v: [sp, ...s].reduce((a, x) => a + gains[x], 0) }))).sort((a, b) => b.v - a.v);
{
    const r = await search(scenarioOf(party, gains)), l = r.result.loadout.Sword;
    check(r.outcome.stopped === false && l.role === 'melee' && l.loadouts === 175 && l.level === 30, 'melee: 35 sets with 5 specials, at the level held', JSON.stringify([l.loadouts, l.level]));
    check(l.stages[0].stage === 'sets' && l.stages[0].rows === 175 && l.stages[0].kept === 10 && l.stages[1].stage === 'orders', 'melee: the sets, then the orders', JSON.stringify(l.stages));
    const first = r.partials.find((p) => p.loadout?.Sword)?.loadout.Sword;
    check(l.best.length === 10 && l.best.map(key).sort().join('|') === ranked.slice(0, 10).map((x) => x.id).sort().join('|'), 'melee: the ten best sets by their written gains go on, though the setup as it is beats them all', `\n  got  ${l.best.map(key).join(' | ')}\n  want ${ranked.slice(0, 10).map((x) => x.id).join(' | ')}`);
    check(key(l.best[0]) === ranked[0].id && !!first, 'melee: the best one stands first');
    check(r.result.steps.length === 0 && r.result.changes === undefined && r.result.singles.length === 0, 'melee: nothing is bought and no loadout is listed as a single change');
    check(/## Ability loadouts of Sword: the best 10 of 175/.test(r.markdown) && /every ability at level 30/.test(r.markdown), 'melee: the report lists them, with the level');
    const beaten = tried(r, 'loadout sets 1').filter((x) => 'beatenBy' in x);
    check(beaten.every((x) => x.beatenBy) && tried(r, 'loadout sets 1').length === 175, `melee: every loadout tried is kept, with the one that beat it (${beaten.length} out)`);
    check(Math.max(...runsOf(r)) <= 4 && r.rounds.filter((x) => x.stage === 'loadout sets 1').length <= 3 && r.rounds.every((x) => x.pools.every((p) => p.leaders.every((w) => w.readingSeeds === 0))), 'melee: at most 4 runs each, none on fresh seeds', String(Math.max(...runsOf(r))));
    const parts = r.lastProgress.parts.map((p) => `${p.kind}:${p.index}:${p.state}`);
    check(parts[0] === 'loadout-sets:1:done' && parts[1] === 'loadout-orders:1:done' && !parts.some((p) => p.startsWith('loadout-specials')), 'melee: a progress row for each stage', parts.join());
}

// ---- Noise that hides every difference: each one standing gets its 4 runs, then the stage ends ----
{
    const r = await search(scenarioOf(party, gains, { sd: 5e7 })), runs = runsOf(r), st = r.result.loadout.Sword.stages[0];
    check(st.out === 0 && st.runs === 175 * 4 && Math.max(...runs) === 4 && r.result.loadout.Sword.best.length === 10, 'noise: nothing is cut, every loadout has 4 runs and no fifth, ten go on', JSON.stringify([st, Math.max(...runs)]));
    const more = await search(scenarioOf(party, gains, { sd: 5e7 }), { ahead: 0 });
    check(JSON.stringify(more.result.loadout) === JSON.stringify(r.result.loadout), 'noise: the runs made ahead change no pick');
}

// ---- The orders: an ability worth more in the first slot ends up there, and each loadout goes on in one order ----
{
    const r = await search(scenarioOf(party, { ...gains, frenzy: -840000 }, { firsts: { frenzy: 60000 } })), best = r.result.loadout.Sword.best, withIt = best.filter((l) => l.abilities.includes(A('frenzy')));
    const may = (l) => allowedOrders(l.abilities).some((o) => o[0] === A('frenzy'));
    check(withIt.some(may) && withIt.filter(may).every((l) => l.abilities[0] === A('frenzy')), 'orders: the ability worth more in the first slot stands there wherever the rules allow it', best.map((l) => l.abilities.map(name).join()).join(' | '));
    check(new Set(best.map(key)).size === best.length, 'orders: a loadout goes on once, in its best order');
}

// ---- A mage: every heal row twice ----
{
    const t0 = Date.now(), r = await search(scenarioOf({ Mage: ['mage', ['insanity', 'precision', 'toxic_pollen', 'life_drain', 'entangle']], Sword: ['slash'] }, { rejuvenate: 50000, heal: 30000, insanity: 9000 })), l = r.result.loadout.Mage;
    check(l.loadouts === 672 && l.stages[0].rows === 1520 && l.stages[0].loadouts === 672, 'mage: 84 sets with 8 specials, 1,520 rows with both triggers of each heal', JSON.stringify(l.stages[0]));
    check(new Set(l.best.map(key)).size === l.best.length && l.best.every((b) => b.abilities[3] === A('entangle') && Object.keys(b.triggers).length === 5), 'mage: of one loadout only its better trigger goes on; the no-cooldown ability stands last');
    check(l.best[0].special === A('insanity') && l.best[0].abilities.includes(A('rejuvenate')), 'mage: the best one is the best by the written gains');
    quiet(`     (mage: ${r.runs} synthetic runs, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

// ---- A tank: two passes in a party, the full count alone ----
{
    const g = { fracturing_impact: 50000, taunt: 40000, retribution: 30000, precision: 20000, guardian_aura: 70000, speed_aura: 1000 };
    const t0 = Date.now(), r = await search(scenarioOf({ Tank: ['tank', ['speed_aura']], Mage: ['mage'], Sword: ['slash'] }, g)), l = r.result.loadout.Tank;
    check(l.role === 'tank' && l.loadouts === 1287 * 6 && l.stages.map((s) => s.stage).join() === 'sets,specials,orders' && l.stages[0].rows === 1287 && l.stages[0].kept === 20 && l.stages[1].rows === 120, 'tank in a party: 1,287 sets with one special, then its 20 best with all six', JSON.stringify(l.stages));
    check(tried(r, 'loadout sets 1').every((x) => x.id.includes('=speed_aura|')), 'tank in a party: the first pass has the special it holds');
    check(key(l.best[0]) === 'guardian_aura fracturing_impact precision retribution taunt', 'tank in a party: the best set, with the best special found in the second pass', key(l.best[0]));
    check(l.best.length === 10 && Math.max(...runsOf(r)) <= 4, 'tank in a party: ten go on, at most 4 runs each');
    const other = await search(scenarioOf({ Tank: ['tank', ['revive']], Mage: ['mage'], Sword: ['slash'] }, g), { 'loadout-keep': 3, 'loadout-tank-sets': 5 });
    check(new Set(tried(other, 'loadout sets 1').map((x) => /=(\w+)\|/.exec(x.id)[1])).size === 1 && other.result.loadout.Tank.stages[1].rows === 30 && other.result.loadout.Tank.best.length === 3, 'tank in a party: a held special it may not use gives way to one of the pool');
    quiet(`     (tank in a party: ${r.runs} synthetic runs, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    const t1 = Date.now(), solo = await search(scenarioOf({ Tank: ['tank', ['speed_aura']] }, g)), s = solo.result.loadout.Tank;
    const sets = s.stages[0].rows;
    check(s.stages[0].stage === 'sets' && s.stages[1].stage === 'orders' && sets === s.loadouts && sets % 1001 === 0, `tank alone: every set with every special in one pass (${sets} rows)`, JSON.stringify(s.stages));
    check(!s.best.some((b) => b.abilities.includes(A('taunt'))), 'tank alone: never Taunt');
    quiet(`     (tank alone: ${solo.runs} synthetic runs, ${((Date.now() - t1) / 1000).toFixed(1)} s)`);
}

// ---- Two characters, one after the other ----
{
    const sc = scenarioOf(party, gains), r = await search(sc, { players: 'Sword,Archer' });
    check(Object.keys(r.result.loadout).join() === 'Sword,Archer' && r.result.loadout.Archer.role === 'ranged' && r.lastProgress.parts.filter((p) => /^loadout/.test(p.kind)).map((p) => p.index).join() === '1,1,2,2', 'two characters: each has its own stages');
}

// ---- Stop, resume and the two buttons ----
{
    const sc = scenarioOf(party, gains, { sd: 3e4 }), whole = await search(sc), want = JSON.stringify(whole.result.loadout);
    for (const at of [['loadout sets 1', 1], ['loadout sets 1', 2], ['loadout orders 1', 1]]) {
        const half = await search(sc, {}, { onRound: (rec, stop) => { if (!rec.provisional && rec.stage === at[0] && rec.round === at[1]) stop.requested = true; } });
        const again = await search(sc, {}, { records: half.records, aux: half.aux });
        check(half.outcome.stopped && !half.result.loadout?.Sword && JSON.stringify(again.result.loadout) === want && again.runs < whole.runs, `stop after round ${at[1]} of "${at[0]}", then resume: the same loadouts, with no run made twice`, JSON.stringify([half.outcome, again.runs, whole.runs]));
    }
    const press = (stage, mode, prior) => search(sc, {}, { ...prior, onRound: (rec, stop) => { if (!prior && !rec.provisional && rec.stage === stage && rec.round === 1) stop.press(mode); } });
    for (const mode of ['accept', 'skip']) {
        const r = await press('loadout sets 1', mode), again = await press('', '', { records: r.records, aux: r.aux });
        const n = r.result.loadout.Sword.best.length;
        check(mode === 'accept' ? n === 10 && r.result.loadout.Sword.stages[0].runs === 350 : n === 0 && r.result.loadout.Sword.stages[0].skipped, `${mode} after the first round of the sets: ${mode === 'accept' ? 'the ten best so far go on' : 'no loadout goes on'}`, String(n));
        check(JSON.stringify(again.result.loadout) === JSON.stringify(r.result.loadout), `${mode}: the same search run again ends the stage at the same point`);
    }
    const late = await press('loadout orders 1', 'skip'), kept = late.result.loadout.Sword;
    check(kept.best.length === 10 && kept.stages[1].skipped && kept.best.every((l) => tried(late, 'loadout sets 1').some((x) => x.id === l.id)), 'skip in the orders: the survivors go on in their first order');
}

// ---- What the search refuses, and what `all` means ----
{
    const refused = async (extra) => { try { await search(scenarioOf(party, gains), extra); return ''; } catch (e) { return e.message; } };
    check(/planets only/.test(await refused({ zone: '/actions/combat/chimerical_den' })), 'a dungeon is refused before anything runs');
    check(/--loadout-runs/.test(await refused({ 'loadout-runs': 1 })), 'fewer runs than a first round has is refused');
    const all = await search(scenarioOf({ Sword: ['slash'] }, {}), { levers: 'all', 'no-triggers': true }).catch((e) => e);
    check(all instanceof Error ? /runParty/.test(all.message) : !all.result.loadout, '`all` does not start the loadout search yet');
}
{
    const t = createParts({ stages: [{ k: 2, h: 50 }], maxSteps: 3, loadouts: 1 }), rows = (stage) => t.sync({ stage, round: 1, runsPlanned: 4, runsDone: 1 }).filter((p) => /^loadout/.test(p.kind)).map((p) => `${p.kind}:${p.state}`).join();
    check(rows('screen') === 'loadout-sets:waiting,loadout-orders:waiting' && rows('loadout specials 1') === 'loadout-sets:waiting,loadout-specials:running,loadout-orders:waiting', 'progress: the rows wait from the start; the specials have one only when they run');
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
