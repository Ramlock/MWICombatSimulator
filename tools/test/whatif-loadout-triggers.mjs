// Test: the trigger values of the ability loadout search (tools/whatif/triggers.mjs loadoutTriggers, meanEnemyHp; stylefit.mjs triggerBasis;
// levers/loadout.mjs firstLookLevel, measureRuns; engine.mjs zoneMonsters perFight, landedHits, measureAbility). The rules and figures expected are written
// here from the approved rules and from counts made in earlier engine runs, never read back from the code. Real game data, an invented party, short runs.
// Usage: node tools/test/run-tests.mjs whatif-loadout-triggers.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { zoneMonsters, landedHits, measureAbility, installHealCounter, runParty, buildDtos } from '../whatif/engine.mjs';
import { playerFit, abilityPool, poolContext, triggerBasis } from '../whatif/stylefit.mjs';
import { loadoutTriggers, meanEnemyHp } from '../whatif/triggers.mjs';
import { firstLookLevel, measureRuns } from '../whatif/levers/loadout.mjs';
import { applyOps } from '../../src/whatif/applyOps.mjs';

const data = (n) => JSON.parse(readFileSync(new URL('../../src/combatsimulator/data/' + n + '.json', import.meta.url), 'utf8'));
const items = data('itemDetailMap'), abilities = data('abilityDetailMap');
let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.log('FAIL', what); } else console.log('ok  ', what); };
const A = (n) => '/abilities/' + n, P = '/combat_trigger_';
const term = (dep, cond, cmp, value) => ({ dependencyHrid: P + 'dependencies/' + dep, conditionHrid: P + 'conditions/' + cond, comparatorHrid: P + 'comparators/' + cmp, value });
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- One enemy of a zone: against the means an observer counted in engine runs of 200 h (781 in Jungle Planet, 1,586 in Golem Cave, 93 in Smelly Planet) ----
const zone = (n, t = 0) => zoneMonsters('/actions/combat/' + n, t);
for (const [n, hp] of [['jungle_planet', 781], ['golem_cave', 1586], ['smelly_planet', 93]]) { const got = meanEnemyHp(zone(n)); check(Math.abs(got - hp) / hp < 0.005, `one enemy: ${n} ${got.toFixed(1)}, counted ${hp}`); }
check(meanEnemyHp([{ perFight: 1, maxHp: 100 }, { perFight: 3, maxHp: 200 }, { perFight: 0, maxHp: 9000 }]) === 175, 'one enemy: each type by how many a fight brings, the boss left out');
check(zone('fly')[0].perFight === 1, 'one enemy: a zone of one monster brings one a fight');

// ---- Which rule each ability takes, by name ----
const BASIS = {
    enemies: 'toxic_pollen natures_veil frost_surge mana_spring firestorm flame_blast penetrating_strike crippling_slash cleave sweep fracturing_impact rain_of_arrows penetrating_shot',
    hit: 'life_drain ice_spear smoke_burst puncture impale poke maim scratch stunning_blow smack shield_bash pestilent_shot silencing_shot steady_shot quick_shot aqua_arrow flame_arrow',
    heal: 'rejuvenate heal minor_heal',
    null: 'entangle water_strike fireball quick_aid precision berserk frenzy elemental_affinity toughness elusiveness vampirism spike_shell retribution taunt provoke insanity invincible revive speed_aura guardian_aura fierce_aura critical_aura mystic_aura',
};
for (const [b, l] of Object.entries(BASIS)) { const bad = l.split(' ').filter((n) => String(triggerBasis(A(n))) !== b); check(!bad.length, `rule: ${b}${bad.length ? ', not: ' + bad.join(', ') : ''}`); }
const withBook = Object.values(items).filter((i) => i.abilityBookDetail).map((i) => i.abilityBookDetail.abilityHrid.split('/').pop()), listed = new Set(Object.values(BASIS).join(' ').split(' '));
check(withBook.every((n) => listed.has(n)), 'rule: every ability with a book is in the table above');

// ---- The values ----
const measured = { [A('life_drain')]: { hit: { mean: 926, n: 10 }, heal: { mean: 0, n: 0 } }, [A('rejuvenate')]: { hit: { mean: 0, n: 0 }, heal: { mean: 212, n: 9 } }, [A('heal')]: { hit: { mean: 0, n: 0 }, heal: { mean: 425.6, n: 9 } }, [A('puncture')]: { hit: { mean: 0, n: 0 }, heal: { mean: 0, n: 0 } }, [A('poke')]: { hit: { mean: 0.6, n: 3 }, heal: { mean: 0, n: 0 } } };
const inputs = { enemyHp: 1586, measured, partySize: 3 }, T = (n) => loadoutTriggers(A(n), inputs);
for (const n of ['toxic_pollen', 'penetrating_shot', 'crippling_slash']) check(equal(T(n), [{ id: 'enemies', triggers: [term('all_enemies', 'current_hp', 'greater_than_equal', 1057)] }]), `value: ${n}, the enemies' health together at 2/3 of one enemy (1,586 -> 1,057), that term alone`);
check(equal(T('life_drain'), [{ id: 'hit', triggers: [term('targeted_enemy', 'current_hp', 'greater_than_equal', 463)] }]), 'value: single target, half the mean hit (926 -> 463)');
check(equal(T('rejuvenate'), [{ id: 'low', triggers: [term('all_allies', 'lowest_hp_percentage', 'less_than_equal', 50)] }, { id: 'missing', triggers: [term('all_allies', 'missing_hp', 'greater_than_equal', 636)] }]), 'value: Rejuvenate, lowest ally at 50 %, or missing party size x the mean heal of one ally (3 x 212 = 636)');
check(equal(T('heal'), [{ id: 'low', triggers: [term('all_allies', 'lowest_hp_percentage', 'less_than_equal', 50)] }, { id: 'missing', triggers: [term('self', 'missing_hp', 'greater_than_equal', 426)] }]), 'value: Heal, lowest ally at 50 %, or the holder missing one mean heal (426)');
const D = (n) => loadoutTriggers(A(n), { ...inputs, dungeon: true });
check(equal(D('rejuvenate'), [T('rejuvenate')[0], { id: 'early', triggers: [term('all_allies', 'lowest_hp_percentage', 'less_than_equal', 75)] }, T('rejuvenate')[1]]), 'value: in a dungeon Rejuvenate is also tried with the lowest ally at 75 %');
check(Object.values(BASIS).join(' ').split(' ').filter((n) => n !== 'rejuvenate').every((n) => equal(D(n), T(n))), 'value: in a dungeon every other ability has the triggers it has on a planet');
for (const n of ['entangle', 'quick_aid', 'berserk', 'mystic_aura', 'revive', 'taunt', 'provoke', 'retribution']) check(equal(T(n), [{ id: 'game', triggers: abilities[A(n)].defaultCombatTriggers || [] }]), `value: ${n} keeps the game's trigger`);
check(T('puncture')[0].id === 'game' && T('maim')[0].id === 'game' && T('minor_heal').length === 1 && T('minor_heal')[0].id === 'game', "value: an ability with nothing measured keeps the game's trigger");
check(T('poke')[0].triggers[0].value === 1, 'value: never below 1');
T('berserk')[0].triggers[0].value = 77;
check(T('berserk')[0].triggers[0].value !== 77, "value: the game's data is copied, not handed out");

// ---- The level of the first look ----
const holding = (...levels) => ({ abilities: levels.map((level) => (level ? { abilityHrid: A('poke'), level } : null)) });
check(firstLookLevel(holding(40, 90, 10, 30, 20)) === 30, 'level: the median of five');
check(firstLookLevel(holding(null, 90, 11, 30, 20)) === 25 && firstLookLevel(holding(null, 10, 13, null, null)) === 11, 'level: an even count, the mean of the middle two rounded down; empty slots do not count');
check(firstLookLevel(holding(null, null, null, null, null)) === 1 && firstLookLevel({}) === 1, 'level: no ability held, level 1');

// ---- The runs that measure ----
const equip = (l) => l.map(([slot, item]) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + item, enhancementLevel: 3 }));
const setupOf = (name, equipment, held, triggerMap = {}) => ({ name, player: { staminaLevel: 90, intelligenceLevel: 95, attackLevel: 90, meleeLevel: 70, defenseLevel: 85, rangedLevel: 70, magicLevel: 95, equipment: equip(equipment) }, abilities: held.map((h) => (h ? { abilityHrid: A(h[0]), level: h[1] } : null)), food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] }, houseRooms: {}, triggerMap });
const mage = setupOf('Mage', [['two_hand', 'jackalope_staff'], ['body', 'royal_nature_robe_top']].filter(([, i]) => items['/items/' + i]), [['mystic_aura', 5], ['elemental_affinity', 20], ['toxic_pollen', 40], ['life_drain', 30], ['entangle', 50]]);
if (!playerFit(mage, items).element) mage.player.equipment = equip([['main_hand', 'blooming_trident']]);
const fighter = setupOf('Fighter', [['main_hand', 'cheese_sword']], [null, ['berserk', 20], ['cleave', 20], ['scratch', 20], null]);
const party = [mage, fighter], ctxOf = (s) => poolContext(party, s.name, items), poolOf = (s) => abilityPool(playerFit(s, items), ctxOf(s));
check(playerFit(mage, items).element === 'nature', 'runs: the invented mage is a nature mage');
const runs = measureRuns(mage, poolOf(mage), firstLookLevel(mage)), by = Object.fromEntries(runs.map((r) => [r.ability.split('/').pop(), r]));
check(Object.keys(by).sort().join(' ') === 'heal life_drain minor_heal rejuvenate', `runs: a nature mage has four, one per ability whose value rests on its own hit or heal (${Object.keys(by).join(', ')})`);
const after = (r, who) => applyOps(party, r.ops).find((s) => s.name === who.name), slots = (s) => s.abilities.map((a) => (a ? a.abilityHrid.split('/').pop() + ' ' + a.level : '-')).join(', ');
check(slots(after(by.life_drain, mage)) === 'mystic_aura 30, elemental_affinity 30, toxic_pollen 30, life_drain 30, entangle 30', 'runs: a held ability is measured in its place, every ability at the median level');
check(slots(after(by.heal, mage)) === 'mystic_aura 30, elemental_affinity 30, toxic_pollen 30, life_drain 30, heal 30', 'runs: one not held takes the last slot when none is empty');
const swordRuns = measureRuns(fighter, poolOf(fighter), 20), maim = swordRuns.find((r) => r.ability === A('maim'));
check(swordRuns.map((r) => r.ability.split('/').pop()).sort().join() === 'maim,scratch' && slots(after(maim, fighter)) === '-, berserk 20, cleave 20, scratch 20, maim 20', 'runs: one not held takes an empty slot first');
fighter.triggerMap[A('maim')] = [term('targeted_enemy', 'current_hp', 'greater_than_equal', 99999)];
check(equal(after(maim, fighter).triggerMap[A('maim')], abilities[A('maim')].defaultCombatTriggers), "runs: the measured ability casts by the game's own trigger, whatever the character set");

// ---- The counters ----
check(equal(landedHits({ rat: { x: { miss: 5, 10: 2, 20: 1 }, y: { 900: 1 } }, fly: { x: { 40: 1 } } }, 'x'), { mean: 20, n: 4 }), 'hit: the mean over every target, misses and other abilities left out');
check(equal(landedHits(undefined, 'x'), { mean: 0, n: 0 }), 'hit: none landed');
const opts = { zone: '/actions/combat/golem_cave', tier: 0 }, healed = applyOps(party, by.rejuvenate.ops);
let rolls = null;
const plain = await runParty({ ...opts, setups: healed, seed: 5, checkpoints: [2] });
const seen = await runParty({ ...opts, setups: healed, seed: 5, checkpoints: [2], onPlayers: (pls, names, sim) => { rolls = installHealCounter(sim, 'player1', A('rejuvenate')); } });
check(equal(plain.checkpoints, seen.checkpoints), 'heal: the counter only observes, the run is the same with and without it');
check(rolls.n > 50, `heal: it counted rolls (${rolls.n})`);
const { default: Player } = await import(new URL('../../src/combatsimulator/player.js', import.meta.url).href);
const solo = Player.createFromDTO(structuredClone(buildDtos(healed)[0]));
solo.updateCombatDetails();
const e = abilities[A('rejuvenate')].abilityEffects[0], flat = e.baseDamageFlat + 29 * e.baseDamageFlatLevelBonus, ratio = e.baseDamageRatio + 29 * e.baseDamageRatioLevelBonus;
const expected = (1 + solo.combatDetails.combatStats.healingAmplify) * ((1 + flat) + (ratio * solo.combatDetails.magicMaxDamage + flat)) / 2;
const m = await measureAbility({ ...opts, setups: healed, name: 'Mage', ability: A('rejuvenate'), seeds: [1, 2], hours: 5 });
check(m.heal.n > 200 && Math.abs(m.heal.mean - expected) / expected < 0.03 && m.hit.n === 0, `heal: the mean roll per ally, before the cut at full health, is the middle of the game's range (${m.heal.mean.toFixed(1)} of ${m.heal.n}, by hand ${expected.toFixed(1)})`);
const d = await measureAbility({ ...opts, setups: applyOps(party, by.life_drain.ops), name: 'Mage', ability: A('life_drain'), seeds: [1], hours: 5 });
check(d.hit.n > 50 && d.hit.mean > 0 && d.heal.n === 0 && loadoutTriggers(A('life_drain'), { enemyHp: 1, measured: { [A('life_drain')]: d } })[0].id === 'hit', `hit: Life Drain's mean landed hit is read from a run (${d.hit.mean.toFixed(0)} of ${d.hit.n})`);

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
