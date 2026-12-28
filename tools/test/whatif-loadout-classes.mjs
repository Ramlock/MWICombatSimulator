// Test: the ability loadout search of a mage and of a tank (tools/whatif/loadoutsearch.mjs), on the synthetic pool (synthetic/loadout-scenario.mjs): a heal's two
// triggers, the two passes of a tank, in a party and alone. At most 2 runs a loadout here: what is checked is which loadouts each stage has.
// Usage: node tools/test/run-tests.mjs whatif-loadout-classes.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { A, scenarioOf, search, key, mostRuns, tried, bestOfRows, createCheck, say } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck(), few = { loadoutRuns: 2 };
const timed = async (what, sc, extra) => { const t0 = Date.now(), r = await search(sc, { ...few, ...extra }); say(`     (${what}: ${r.runs} synthetic runs, ${((Date.now() - t0) / 1000).toFixed(1)} s)`); return r; };

// ---- A mage: every heal row twice ----
{
    const r = await timed('mage', scenarioOf({ Mage: ['mage', ['insanity', 'precision', 'toxic_pollen', 'life_drain', 'entangle']], Sword: ['slash'] }, { rejuvenate: 500000, heal: 300000, insanity: 200000 }, { sd: 5000 })), l = r.result.loadout.Mage;
    check(l.loadouts === 672 && l.stages[0].rows === 1520 && l.stages[0].loadouts === 672, 'mage: 84 sets with 8 specials, 1,520 rows with both triggers of each heal', JSON.stringify(l.stages[0]));
    check(l.best.length > 1 && new Set(l.best.map(key)).size === l.best.length, 'mage: of one loadout only its better trigger goes on', String(l.best.length));
    check(l.best.every((b) => b.abilities[3] === A('entangle') && Object.keys(b.triggers).length === 5), 'mage: the no-cooldown ability stands last, and each ability has its trigger', JSON.stringify(l.best[0]?.abilities));
    const top = l.best.map((b) => b.special === A('insanity') && b.abilities.includes(A('rejuvenate')) && b.abilities.includes(A('heal')));
    check(top.length === 10 && top.slice(0, 7).every(Boolean) && !top.slice(7).some(Boolean), 'mage: the seven best by the written gains (Insanity, both heals, any of the seven others) stand first of the ten', l.best.map(key).join(' | '));
}

// ---- A tank in a party: two passes ----
{
    const g = { fracturing_impact: 200000, taunt: 200000, guardian_aura: 200000 }, party = (held) => ({ Tank: ['tank', [held]], Mage: ['mage'], Sword: ['slash'] }), best = (l) => l.best.every((b) => ['guardian_aura', 'fracturing_impact', 'taunt'].every((a) => key(b).split(' ').includes(a)));
    const r = await timed('tank in a party', scenarioOf(party('speed_aura'), g, { sd: 5000 })), l = r.result.loadout.Tank, sets = tried(r, 'loadout sets 1');
    check(l.role === 'tank' && l.loadouts === 1287 * 6 && l.stages.map((s) => s.stage).join() === 'sets,specials,orders' && l.stages[0].rows === 1287 && l.stages[0].kept === 20 && l.stages[1].rows === 120, 'tank in a party: 1,287 sets with one special, then its 20 best with all six', JSON.stringify(l.stages));
    check(sets.every((x) => x.id.includes('=speed_aura|')), 'tank in a party: the first pass has the special it holds');
    const went = new Set(tried(r, 'loadout specials 1').map((x) => x.id.split('|')[1].split(',').sort().join(' ')));
    check(went.size === 20 && bestOfRows(sets, 20).every((k) => went.has(k.slice(k.indexOf(' ') + 1))), 'tank in a party: the 20 that measured best go to the second pass');
    check(l.best.length === 10 && best(l) && mostRuns(r) <= 2, 'tank in a party: ten go on, each with the best special, found in the second pass', l.best.map(key).join(' | '));
    const other = await timed('the same, holding Revive', scenarioOf(party('revive'), g, { sd: 5000 }), { loadoutKeep: 3, loadoutTankSets: 5 }), o = other.result.loadout.Tank, first = new Set(tried(other, 'loadout sets 1').map((x) => /=(\w+)\|/.exec(x.id)[1]));
    check(first.size === 1 && !first.has('revive') && o.stages[1].rows === 30 && o.best.length === 3, 'tank in a party: a held special it may not use gives way to one of the pool; the two counts are options', JSON.stringify([[...first], o.stages]));
}

// ---- A tank alone: the same two passes ----
{
    const r = await timed('tank alone', scenarioOf({ Tank: ['tank', ['speed_aura']] }, { fracturing_impact: 200000, retribution: 200000, guardian_aura: 200000 }, { sd: 5000 })), l = r.result.loadout.Tank;
    check(l.stages.map((s) => s.stage).join() === 'sets,specials,orders' && l.stages[0].rows === 1001 && l.stages[0].kept === 20 && l.stages[1].rows === 100 && l.loadouts === 5005, 'tank alone: 1,001 sets with one special, then its 20 best with all five (Mystic Aura needs a mage)', JSON.stringify(l.stages));
    check(tried(r, 'loadout sets 1').every((x) => x.id.includes('=speed_aura|')), 'tank alone: the first pass has the special it holds');
    check(l.best.length === 10 && !tried(r, 'loadout sets 1').some((x) => /\btaunt\b/.test(x.id)) && l.best.every((b) => b.special === A('guardian_aura')), 'tank alone: ten go on, each with the best special, found in the second pass, never Taunt', l.best.map(key).join(' | '));
}
end();
