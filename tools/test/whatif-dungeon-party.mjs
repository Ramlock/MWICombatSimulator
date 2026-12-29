// Test: the ability search of a whole party in a dungeon (tools/whatif/loadoutparty.mjs, core.mjs checkParty). The splits of the auras and the final check alone, then
// whole searches on the synthetic pool whose answer is written beforehand: a healer without whom the party never finishes, an aura that must move to another character, a
// change that only takes the party further, a dungeon where nothing helps, and a stop and its resume.
// Usage: node tools/test/run-tests.mjs whatif-dungeon-party.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { auraCands, partyCheck, levelSteps } from '../whatif/loadoutparty.mjs';
import { isAura } from '../whatif/stylefit.mjs';
import { A, name, scenarioOf, search, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck();
const json = (f) => JSON.parse(readFileSync(new URL('../../src/combatsimulator/data/' + f, import.meta.url), 'utf8'));
const items = json('itemDetailMap.json'), abilities = json('abilityDetailMap.json');
const MEMBERS = { Sword: ['slash', ['critical_aura', 'berserk', 'cleave']], Mage: ['mage', [null, 'toxic_pollen']], Archer: ['ranged', [null, 'steady_shot']] };

// ---- The splits of the auras ----
{
    const setups = scenarioOf(MEMBERS).players, names = Object.keys(MEMBERS), of = (players) => auraCands(setups, players, { items, monsters: [], learnedOf: () => null });
    const ways = of(names), held = (w) => Object.values(w.auras).filter((h) => isAura(abilities[h]));
    check(ways.length > 100 && new Set(ways.map((w) => w.id)).size === ways.length && ways.every((w) => new Set(held(w)).size === held(w).length), `auras: no aura twice in any of the ${ways.length} splits`);
    check(ways.some((w) => w.auras.Archer === A('critical_aura')) && ways.some((w) => w.auras.Sword === A('critical_aura')), 'auras: the one a character holds today can go to another');
    check(ways.every((w) => ['Sword', 'Archer'].every((p) => !['revive', 'invincible', 'guardian_aura'].includes(name(w.auras[p])))) && ways.some((w) => w.auras.Mage === A('revive')), 'auras: Revive, Invincible and Guardian Aura for the mage, never for the sword or the bow');
    check(ways.every((w) => Object.entries(w.auras).every(([p, h]) => w.ops.some((o) => o.op === 'ability' && o.player === p && o.index === 0 && o.ability === h) && w.ops.some((o) => o.op === 'trigger' && o.player === p && o.hrid === h && o.triggers.length))), 'auras: each is put on with its trigger');
    check(of(['Mage', 'Archer']).every((w) => !Object.values(w.auras).includes(A('critical_aura'))), 'auras: one held by a character who is not searched stays there');
}

// ---- The final check, on figures written here: { <option>: gain a day }, `with` what a pair adds ----
const opt = (id, cost, more = {}) => ({ id, loadout: { id }, kind: 'own', ops: [id], price: { cost, known: true }, levels: [], usable: true, ...more }), keep = (p) => ({ id: p + ':keep', keep: true, ops: [], price: { cost: 0, known: true }, usable: true });
async function decide(options, gains, { pairs = {}, noise = () => 0, limit = 0 } = {}) {
    const asked = [], got = await partyCheck({ players: Object.keys(options), options, limit: () => limit, run: async (states, k, h) => { asked.push({ n: states.length, k, h }); return true; },
        value: (ops, p, k, h) => Object.fromEntries(Array.from({ length: k }, (_, s) => [s, ops.reduce((a, o) => a + (gains[o] ?? 0), 0) + (ops.length > 1 ? pairs[[...ops].sort().join()] ?? 0 : 0) + noise(ops.join(), s, h)])) });
    return { got, asked, ids: Object.values(got.choice).map((o) => o.id).join() };
}
{
    const one = (limit) => decide({ P: [keep('P'), opt('a', 100), opt('b', 1000), opt('c', 0)] }, { a: 10, b: 12, c: -5 }, { limit });
    check((await one(0)).ids === 'b' && (await one(100)).ids === 'a' && (await one(1000)).ids === 'b' && (await one(5)).ids === 'P:keep', 'check: the best gain wins; with a payback limit a dearer one only when what it costs more pays back inside it', JSON.stringify([(await one(0)).ids, (await one(100)).ids, (await one(5)).ids]));
    const { got } = await one(0), st = Object.fromEntries(got.rows.P.map((r) => [r.option.id, r.status]));
    check(st.c === 'out' && st.b === 'in' && got.rows.P.find((r) => r.option.id === 'a').gain === 10, 'check: every loadout has its gain against the setup as it is', JSON.stringify(st));
    const swap = await decide({ P: [keep('P'), opt('p1', 0)], Q: [keep('Q'), opt('q1', 0)] }, { p1: -4, q1: -4 }, { pairs: { 'p1,q1': 20 } });
    check(swap.ids === 'p1,q1' && swap.got.rows.P[0].gain === 16, 'check: two changes each worth nothing alone are found together', swap.ids);
    const lone = await decide({ P: [keep('P'), opt('p1', 0)], Q: [keep('Q'), opt('q1', 0)] }, { p1: 10, q1: 10 }, { pairs: { 'p1,q1': -15 } });
    check(lone.ids.split(',').filter((x) => x.endsWith('keep')).length === 1, 'check: two changes that spoil each other: one of them is taken, the other stays as it is', lone.ids);
    const wave = (t, s) => (s % 2 ? 1 : -1) * (t === 'a' ? 6 : t === 'b' ? 3 : 0), near = await decide({ P: [keep('P'), opt('a', 0), opt('b', 0)] }, { a: 100, b: 101 }, { noise: wave });
    check([...new Set(near.asked.map((x) => x.h))].join() === '12,25,50' && near.got.rows.P.filter((r) => r.chosen || r.tied).length === 2, 'check: two it cannot tell apart are measured up to 50 h a run, then shown as such', JSON.stringify(near.asked));
    check((await one(0)).asked.length === 2 && (await one(0)).asked.every((x) => x.h === 12), 'check: clear ones stop at the first length', JSON.stringify((await one(0)).asked));
    const no = await decide({ P: [keep('P'), opt('a', 5, { usable: false }), opt('b', Infinity, { usable: false, price: { cost: Infinity, known: false } })] }, {});
    check(no.ids === 'P:keep' && no.got.rows.P.map((r) => r.status).join() === 'overBudget,noSeller', 'check: one over the budget or with no seller is not run and says why', JSON.stringify(no.got.rows.P));
}

// ---- Whole searches: what each ability moves is written here; every book has a price ----
const BOOKS = Object.values(items).filter((i) => i.abilityBookDetail), DEN = { zone: '/actions/combat/chimerical_den', tier: 0, players: 'Sword,Mage,Archer', budgets: 'Sword=1000000000,Mage=1000000000,Archer=1000000000', loadoutRuns: 3 };
function dungeonOf(effects, dungeon, model = {}) {
    const sc = scenarioOf(MEMBERS, {}, { sd: 20000 });
    sc.effects = effects.map(({ who, ability, ...e }) => ({ match: { op: 'ability', ...(who ? { player: who } : {}), ability: A(ability) }, ...e }));
    sc.market = structuredClone(sc.market);
    for (const b of BOOKS) sc.market.marketData[b.hrid] = { 0: { a: 1000, b: 900 } };
    sc.model = { ...sc.model, lootPerDay: 0, dungeon: { completedPerHour: 6, failedShare: 0, waveSd50: 0.03, ...dungeon }, ...model };
    return sc;
}
// The loadouts the plan holds, one row a character; what each puts on; whether each ability of them has its trigger, in the change and in the row.
const taken = (r) => Object.entries(r.result.loadout).flatMap(([player, l]) => (l.final ?? []).filter((x) => x.step).map((x) => ({ player, ...x })));
const takes = (r) => Object.fromEntries(taken(r).map((m) => [m.player, m.ops.filter((o) => o.op === 'ability' && o.ability).map((o) => name(o.ability))]));
const triggersNamed = (r) => taken(r).length > 0 && taken(r).every((m) => { const put = m.ops.filter((o) => o.op === 'ability' && o.ability); return put.length && put.every((o) => m.ops.some((t) => t.op === 'trigger' && t.hrid === o.ability && t.triggers.length) && m.triggers[o.ability]); });
const rows = (r) => Object.entries(r.result.loadout).flatMap(([p, l]) => (l.final ?? []).map((x) => ({ p, ...x })));
const brief = (r) => JSON.stringify({ steps: r.result.steps.map((s) => [s.desc, s.gainPerUser, s.cost]), failing: r.result.dungeon.failing, after: r.result.dungeon.after && [r.result.dungeon.after.failing, r.result.dungeon.after.wave], rankedBy: r.result.rankedBy, final: rows(r).map((x) => [x.id, x.status, x.gain, x.notTaken]) });

// A party that never finishes; only Rejuvenate, which nobody holds, gets it through, and a finished run is what pays. Frenzy takes it 3 waves further.
const HEALER = [{ ability: 'rejuvenate', share: -1, loot: 9e6 }, { ability: 'frenzy', waves: 3, loot: 3e5 }];
{
    const r = await search(dungeonOf(HEALER, { failedShare: 1, failedWave: 20 }), DEN), got = takes(r), by = r.result.rankedBy;
    check(r.outcome.stopped === false && r.result.dungeon.failing === true && got.Mage?.includes('rejuvenate'), 'healer: on a tier the party never finishes, the mage is given Rejuvenate', brief(r));
    check(r.result.dungeon.after?.failing === false && r.result.dungeon.after.failedShare.v === 0 && /With the changes below it passes/.test(r.markdown), 'healer: with it the party passes, and the result says so', brief(r));
    check(by['loadout auras 1'] === 'wave' && by['loadout sets 1'] === 'wave' && by['loadout party 1'] === 'profit' && by.result === 'profit', 'healer: the waves rank while it fails, the profit once it finishes, each stage by one of them', JSON.stringify(by));
    check(triggersNamed(r) && rows(r).every((x) => x.gain === undefined || x.gainSe !== undefined), 'healer: each ability taken names its trigger, each gain its error', brief(r));
    check(got.Sword?.includes('frenzy') && got.Archer?.includes('frenzy'), 'healer: once it passes, what only pays Coin is found too', JSON.stringify(got));
    check(r.result.auras?.ways > 100 && Object.values(r.result.loadout).every((l) => l.stages.length && l.best.length <= 5 && !l.rows), 'healer: the auras and each character\'s stages are in the result, without the thousands of rows', JSON.stringify(Object.values(r.result.loadout).map((l) => l.stages.map((s) => s.stage))));
    check(!/NaN|undefined/.test(r.markdown), 'healer: result.md has no hole', r.markdown.split('\n').find((l) => /NaN|undefined/.test(l)));
    const planned = taken(r), cost = planned.reduce((a, m) => a + m.cost, 0);
    check(cost > 0 && cost % 1000 === 0 && cost === r.result.steps[0].cost, 'healer: the books are priced, one each to learn an ability', String(cost));
}

// Critical Aura is worth far more in the bow's hands, and the sword then does better with Insanity; neither alone: the bow cannot take what the sword holds.
{
    const r = await search(dungeonOf([{ who: 'Archer', ability: 'critical_aura', loot: 6e6 }, { who: 'Sword', ability: 'insanity', loot: 3e6 }, { who: 'Sword', ability: 'critical_aura', loot: 1e6 }], {}), DEN), got = takes(r);
    check(got.Archer?.[0] === 'critical_aura' && got.Sword?.[0] === 'insanity', 'aura: Critical Aura moves from the sword to the bow, and the sword takes Insanity, in one step', brief(r));
    check(r.result.auras.best.Archer === A('critical_aura') && r.result.auras.best.Sword === A('insanity') && triggersNamed(r), 'aura: the split was found first, and each change names its trigger', JSON.stringify(r.result.auras));
    check(r.result.dungeon.failing === false && Object.values(r.result.rankedBy).every((g) => g === 'profit'), 'aura: a tier the party passes is ranked by the goal throughout', JSON.stringify(r.result.rankedBy));
    // 6 M and 3 M a day of the party's loot, a third each, less nothing.
    const s = r.result.steps[0];
    check(Math.abs(s.gainPerUser - 3e6) < 5e4, 'aura: the step\'s gain is the written one', String(s.gainPerUser));
}

// Frenzy takes the party 5 waves further and costs Coin, Precision only gives Coin: still no run is finished, so the waves rank.
{
    const r = await search(dungeonOf([{ ability: 'frenzy', waves: 5, loot: -1e6 }, { ability: 'precision', loot: 9e6, waves: -1 }], { failedShare: 1, failedWave: 20 }), DEN), got = takes(r), s = r.result.steps[0];
    check(got.Sword?.includes('frenzy') && got.Archer?.includes('frenzy') && !Object.values(got).flat().includes('precision'), 'further: what takes a failing party further is taken, not what gives Coin', brief(r));
    check(!got.Mage && rows(r).filter((x) => x.p === 'Mage').every((x) => !x.step && x.notTaken === 'noGain') && (s.members ?? []).every((m) => m.marginal.gainPerUser > 4), 'further: the mage, whom nothing takes further, buys nothing: a choice is confirmed on runs it was not chosen on', brief(r));
    check(r.result.dungeon.after.failing === true && Math.abs(r.result.dungeon.after.wave.v - 30) < 0.5 && s.rankedBy === 'wave' && Math.abs(s.gainPerUser - 10) < 0.5 && s.payback == null && /still fails/.test(r.markdown), 'further: the result says it still fails, and that the change took it 10 waves further', brief(r));
}

// ---- The levels in between: an ability new to the character is bought at the level where it stops being worth more, not at 1 and not at the common 30 ----
const levelOf = (r, p, a) => taken(r).find((x) => x.player === p)?.levels.find((l) => l.ability === A(a))?.to;
{
    check(levelSteps(30).join() === '1,11,21,30' && levelSteps(185).join() === '1,11,21,41,81,161,185' && levelSteps(1).join() === '1' && levelSteps(8).join() === '1,4,8', 'levels: 10 and 20 up, then twice as far, to the top', [30, 185, 1, 8].map((x) => levelSteps(x).join()).join(' | '));
    // Rejuvenate gets the party through at level 1 and adds 300,000 a day a level up to 19; a book is cheap.
    const uses = Object.fromEntries(Object.keys(MEMBERS).map((p) => [p, Object.fromEntries(Object.keys(abilities).map((h) => [h, 100]))]));
    const r = await search(dungeonOf([{ ability: 'rejuvenate', share: -1, loot: 9e6, lootPerLevel: 3e5, kneeDelta: 18 }], { failedShare: 1, failedWave: 20 }, { abilityUses: uses }), DEN), l = levelOf(r, 'Mage', 'rejuvenate'), row = taken(r).find((x) => x.player === 'Mage');
    check(l > 11 && l <= 19, 'levels: with a payback, the books stop where a level no longer pays for itself', `${l} ${brief(r)}`);
    const cost = row && row.levels.reduce((a, x) => a + (x.known ? 0 : 1), 0) * 1000;
    check(row && row.books > row.levels.filter((x) => !x.known).length && row.cost === row.books * 1000 && row.cost > cost && row.gain > 0 && Math.abs(row.payback - row.cost / row.gain) < 1e-9, 'levels: the player has the books, their price, the own gain and the payback', JSON.stringify(row));
    // On a tier it still fails: 1 wave more a level up to 16.
    const w = await search(dungeonOf([{ ability: 'rejuvenate', waves: 1, wavesPerLevel: 0.5, kneeDelta: 15 }], { failedShare: 1, failedWave: 20 }), DEN);
    check(levelOf(w, 'Mage', 'rejuvenate') === 21 && w.result.dungeon.after.failing === true && Math.abs(w.result.dungeon.after.wave.v - 28.5) < 0.5, 'levels: with none, the lowest step that gives as much as the best', `${levelOf(w, 'Mage', 'rejuvenate')} ${brief(w)}`);
}

// Nothing helps: every ability takes a wave off.
{
    const all = Object.keys(abilities).map((h) => ({ ability: name(h), waves: -1 })), r = await search(dungeonOf(all, { failedShare: 1, failedWave: 20 }), DEN);
    check(r.outcome.stopped === false && r.result.steps.length === 0 && r.result.dungeon.failing === true && !r.result.refused, 'nothing: no change is taken', brief(r));
    check(rows(r).length > 0 && rows(r).every((x) => x.rankedBy === 'wave' && (x.gain === undefined || x.gain < 0) && x.notTaken && !x.chosen), 'nothing: every loadout tried says how far it took the party', brief(r));
    check(/The party fails this tier as it stands/.test(r.markdown) && /No change was found that takes it further/.test(r.markdown) && !/NaN|undefined/.test(r.markdown), 'nothing: result.md says so', r.markdown.slice(0, 1500));
}

// ---- A stop in the final check and in the second pass, and the resume: the same answer, no run made twice ----
{
    const sc = dungeonOf(HEALER, { failedShare: 1, failedWave: 20 }), whole = await search(sc, DEN), same = (r) => JSON.stringify([r.result.loadout, r.result.auras, r.result.rankedBy, r.result.steps.map((s) => [s.id, s.cost, s.gainPerUser])]);
    for (const at of ['loadout auras 1', 'loadout again 1', 'loadout party 1']) { // (the first one in its short look)
        let stop = null, seen = false;
        const cut = await search(sc, DEN, { onStart: (x) => { stop = x; }, onProgress: (p) => { if (p.stage === at && (at !== 'loadout auras 1' || p.look) && p.runsDone > 20) { seen = true; stop.requested = true; } } });
        const on = await search(sc, DEN, { records: cut.records, aux: cut.aux });
        check(seen && cut.outcome.stopped === true && on.outcome.stopped === false && same(on) === same(whole), `stop in "${at}": the resumed search gives the same answer`, `${seen} ${cut.outcome.stopped} ${on.runs} ${cut.runs} ${whole.runs}\n${same(on).slice(0, 700)}\n${same(whole).slice(0, 700)}`);
        check(cut.runs + on.runs <= whole.runs * 1.02 + 50, `stop in "${at}": the runs made before it are not made again`, `${cut.runs} + ${on.runs} against ${whole.runs}`);
    }
}
end();
