// Test: which abilities each class may use in the ability loadout search and the cast order of a set (tools/whatif/stylefit.mjs abilityPool, orderPlace;
// tools/whatif/levers/loadout.mjs abilitySets, allowedOrders, firstOrder; engine.mjs zoneMonsters). The expected pools, groups, counts and zones are
// written here from the approved rules, by name, never read back from the code. Real game data, invented setups. No engine run.
// Usage: node tools/test/run-tests.mjs whatif-loadout-pool.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { zoneMonsters } from '../whatif/engine.mjs';
const { default: Zone } = await import('../../src/combatsimulator/zone.js'); // after engine.mjs, which registers the loader hooks
import { playerFit, abilityPool, poolContext, poolMisfit, abilityKind, orderPlace, zoneWeakTo } from '../whatif/stylefit.mjs';
import { openAbilitySlots, abilitySets, allowedOrders, firstOrder, loadoutsOf } from '../whatif/levers/loadout.mjs';

const data = (n) => JSON.parse(readFileSync(new URL('../../src/combatsimulator/data/' + n + '.json', import.meta.url), 'utf8'));
const items = data('itemDetailMap'), abilities = data('abilityDetailMap');
let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.log('FAIL', what); } else console.log('ok  ', what); };
const A = (n) => '/abilities/' + n, names = (l) => l.map((h) => h.split('/').pop());
const same = (list, want, what) => { const a = names(list).sort().join(' '), b = want.trim().split(/\s+/).sort().join(' '); check(a === b, what + (a === b ? '' : `\n       got  ${a}\n       want ${b}`)); };
const list = (list, want, what) => { const a = names(list || []).join(' '); check(a === want, what + (a === want ? '' : ` (got ${a})`)); };

const weaponFor = (style, damage) => Object.values(items).find((i) => /main_hand|two_hand/.test(i.equipmentDetail?.type || '') && i.equipmentDetail.combatStats?.combatStyleHrids?.[0]?.endsWith('/' + style) && !(i.equipmentDetail.combatStats.defensiveDamage > 0) && (!damage || i.equipmentDetail.combatStats.damageType?.endsWith('/' + damage)));
const WEAPON = { stab: weaponFor('stab'), slash: weaponFor('slash'), smash: weaponFor('smash'), ranged: weaponFor('ranged'), fire: weaponFor('magic', 'fire'), water: weaponFor('magic', 'water'), nature: weaponFor('magic', 'nature'), tank: items['/items/cheese_bulwark'] };
let serial = 0;
const setup = (cls, held = [], intelligenceLevel = 120) => {
    const w = WEAPON[cls];
    return { name: `${cls}${++serial}`, player: { intelligenceLevel, equipment: [{ itemLocationHrid: '/item_locations/' + (w.equipmentDetail.type.endsWith('two_hand') ? 'two_hand' : 'main_hand'), itemHrid: w.hrid, enhancementLevel: 0 }] }, abilities: [0, 1, 2, 3, 4].map((i) => (held[i] ? { abilityHrid: A(held[i]), level: 20 } : null)) };
};
const poolOf = (me, others = [], opts = {}) => abilityPool(playerFit(me, items), poolContext([me, ...others], me.name, items, opts));

// ---- The class comes from the weapon ----
check(playerFit(setup('fire'), items).role === 'mage' && playerFit(setup('ranged'), items).role === 'ranged' && ['stab', 'slash', 'smash'].every((c) => playerFit(setup(c), items).role === 'melee'), 'class: mage, ranged and melee from the weapon');
const bulwarks = Object.values(items).filter((i) => /bulwark/.test(i.hrid) && i.equipmentDetail);
check(bulwarks.length >= 8 && bulwarks.every((i) => { WEAPON.any = i; return playerFit(setup('any'), items).role === 'tank'; }), `class: every Bulwark is a tank (${bulwarks.length})`);
const chest = setup('slash'); chest.player.equipment.push({ itemLocationHrid: '/item_locations/body', itemHrid: '/items/anchorbound_plate_body', enhancementLevel: 0 });
check(playerFit(chest, items).role === 'melee', 'class: defensive damage on armor does not make a tank, only the weapon does');

// ---- Pools, by name, in a party that lets every aura in (a mage and a melee beside the character) ----
const HEALS = 'rejuvenate heal minor_heal quick_aid', RAISE = 'precision berserk frenzy', FIVE = 'insanity speed_aura critical_aura fierce_aura mystic_aura';
const both = () => [setup('fire'), setup('slash')];
const NORMALS = {
    nature: `elemental_affinity precision toxic_pollen natures_veil life_drain ${HEALS}`,
    water: `elemental_affinity precision frost_surge mana_spring ice_spear ${HEALS}`,
    fire: `elemental_affinity precision firestorm flame_blast smoke_burst ${HEALS}`,
    ranged: `${RAISE} rain_of_arrows penetrating_shot pestilent_shot silencing_shot steady_shot`,
    stab: `${RAISE} penetrating_strike puncture impale`,
    slash: `${RAISE} crippling_slash cleave maim scratch`,
    smash: `${RAISE} fracturing_impact sweep stunning_blow smack shield_bash`,
    tank: `${RAISE} fracturing_impact sweep stunning_blow smack shield_bash spike_shell retribution toughness elusiveness vampirism taunt provoke`,
};
const LAST = { nature: 'entangle', water: 'water_strike', fire: 'fireball' }, FILL = { ranged: 'quick_shot aqua_arrow flame_arrow', stab: 'poke' };
for (const cls of Object.keys(NORMALS)) {
    const pool = poolOf(setup(cls), both());
    same(pool.normals, NORMALS[cls], `pool: ${cls}`);
    check(names([pool.last || '']).join() === (LAST[cls] ?? ''), `pool: ${cls}'s no-cooldown ability is ${LAST[cls] ?? 'none'}`);
    same(pool.fillers, FILL[cls] ?? '', `pool: ${cls}'s fillers`);
    same(pool.specials, LAST[cls] ? `${FIVE} guardian_aura revive invincible` : cls === 'tank' ? `${FIVE} guardian_aura` : FIVE, `pool: ${cls}'s specials`);
}
const noBook = poolOf(setup('ranged'), both()).dropped.filter((d) => d.why === 'noBook').map((d) => d.ability);
same(noBook, 'promote dragonbreath meteor_shower', 'pool: an ability with no book is in no pool');
const withBook = new Set(Object.values(items).filter((i) => i.abilityBookDetail).map((i) => i.abilityBookDetail.abilityHrid));
const unknown = [...withBook].filter((h) => !abilities[h].abilityEffects.some((e) => e.effectType.endsWith('/damage')) && abilityKind(h) === null);
check(withBook.size > 50 && unknown.length === 0, `pool: the kind of every ability with a book is known (${unknown.join(', ') || withBook.size})`);

// ---- The party's rules ----
same(poolOf(setup('slash')).normals, NORMALS.slash, 'party: alone, a melee keeps the same abilities');
const solo = names(poolOf(setup('tank')).normals), party = names(poolOf(setup('tank'), [setup('slash')]).normals);
check(!solo.includes('taunt') && solo.includes('provoke') && party.includes('taunt') && party.includes('provoke'), 'party: a tank alone may use Provoke, never Taunt; beside another member, either');
const sp = (me, others) => names(poolOf(me, others).specials);
check(!sp(setup('ranged'), [setup('slash')]).includes('mystic_aura') && sp(setup('ranged'), [setup('water')]).includes('mystic_aura'), 'party: Mystic Aura only with a mage in the party');
check(!sp(setup('fire'), [setup('water')]).includes('fierce_aura') && sp(setup('fire'), [setup('ranged')]).includes('fierce_aura'), 'party: Fierce Aura out where all are mages');
check(!sp(setup('ranged'), [setup('fire', ['speed_aura'])]).includes('speed_aura') && sp(setup('ranged', ['speed_aura']), [setup('fire', ['insanity'])]).includes('speed_aura') && sp(setup('ranged'), [setup('fire', ['insanity'])]).includes('insanity'), "party: an aura another member holds is out; the character's own, and a special that is no aura, stay");

// ---- What the character can read ----
const young = setup('fire', [], 45), learned = [{ abilityHrid: A('quick_aid'), level: 3 }, { abilityHrid: A('smoke_burst'), level: 1 }];
same(poolOf(young, both()).normals, 'elemental_affinity precision flame_blast heal minor_heal quick_aid', 'level: at 45 Intelligence the books that ask 50 or 60 are out');
check(names(poolOf(young, both(), { learned }).normals).includes('smoke_burst'), 'level: a learned ability needs no book');
check(poolMisfit(A('smoke_burst'), playerFit(young, items), poolContext([young], young.name, items)) === 'skill', 'level: the reason says so');

// ---- Zones: an elemental arrow is a regular ability where most monster types are weak to its element ----
const zone = (n, t = 0) => zoneMonsters('/actions/combat/' + n, t);
const jungle = zone('jungle_planet'), abyss = zone('infernal_abyss');
check(jungle.length === 5 && jungle.filter((m) => m.boss).map((m) => m.hrid).join() === '/monsters/luna_empress' && jungle.filter((m) => m.fire < m.armor).length === 4, 'zone: Jungle Planet has 5 types, one the boss, 4 of them weaker to fire than to physical damage');
const planets = Object.values(data('actionDetailMap')).filter((a) => a.combatZoneInfo && !a.combatZoneInfo.isDungeon && a.combatZoneInfo.fightInfo.randomSpawnInfo.spawns.length > 1).map((a) => a.hrid.split('/').pop());
same(planets.filter((p) => zoneWeakTo(zone(p), 'fire')).map(A), 'jungle_planet bear_with_it', 'zone: at tier 0 fire counts in Jungle Planet and Bear With It only');
same(planets.filter((p) => zoneWeakTo(zone(p), 'water')).map(A), '', 'zone: at tier 0 water counts in no zone');
check(zoneWeakTo([{ fire: 1, armor: 2 }, { fire: 2, armor: 2 }], 'fire') === false, 'zone: exactly half the types is not most; equal is not weak');
const archer = poolOf(setup('ranged'), both(), { monsters: jungle });
check(names(archer.normals).includes('flame_arrow') && names(archer.fillers).join(' ') === 'quick_shot aqua_arrow', 'zone: in Jungle Planet Flame Arrow is a regular ability, the other two stay fillers');
const t0 = abyss.find((m) => m.hrid.endsWith('abyssal_imp')), t4 = zone('infernal_abyss', 4).find((m) => m.hrid === t0.hrid);
check(t4.maxHp > t0.maxHp && abyss.every((m) => m.boss ? m.perFight === 0 : m.perFight > 0), 'zone: health grows with the tier; a boss is in no normal fight');
// A dungeon: against what the engine's own waves bring (400 runs through each, the waves with fixed monsters left out).
{
    let seed = 11; const random = Math.random; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [n, bosses] of [['chimerical_den', 'dodocamel griffin manticore'], ['constellation_temple', 'draco gemini leo orion pegasus taurus']]) {
        const z = new Zone('/actions/combat/' + n, 2), rows = zone(n, 2), seen = new Map(); let fights = 0;
        for (let i = 0; i < 400 * z.dungeonSpawnInfo.maxWaves; i++) { const w = z.getNextWave(); if (z.dungeonSpawnInfo.fixedSpawnsMap[z.encountersKilled - 1]) continue; fights++; for (const m of w) seen.set(m.hrid, (seen.get(m.hrid) ?? 0) + 1); }
        const off = rows.filter((m) => Math.abs(m.perFight - (seen.get(m.hrid) ?? 0) / fights) > 5 * Math.sqrt(Math.max(m.perFight, 0.001) / fights));
        check(fights === 400 * 40 && seen.size > 10 && [...seen.keys()].every((h) => rows.some((m) => m.hrid === h)) && !off.length, `zone: ${n}, each type as often as the engine's normal waves bring it (${off.map((m) => m.hrid).join(', ') || seen.size})`);
        same(rows.filter((m) => m.boss).map((m) => m.hrid), bosses, `zone: ${n}'s bosses are what only its waves with fixed monsters bring`);
    }
    Math.random = random;
    check(!zoneWeakTo(zone('constellation_temple', 2), 'fire') && !zoneWeakTo(zone('constellation_temple', 2), 'water'), 'zone: in the Temple the elemental arrows stay fillers');
}

// ---- A dungeon's pools: Toughness for every class, Invincible for a tank too; Guardian Aura and Revive as on a planet ----
for (const cls of Object.keys(NORMALS)) {
    const pool = poolOf(setup(cls), both(), { dungeon: true }), rest = names(pool.normals).filter((n) => n !== 'toughness');
    check(names(pool.normals).includes('toughness'), `dungeon: ${cls} may bring Toughness`);
    same(rest, NORMALS[cls].split(' ').filter((n) => n !== 'toughness').join(' '), `dungeon: ${cls}'s other abilities are its planet ones`);
    same(pool.specials, LAST[cls] ? `${FIVE} guardian_aura revive invincible` : cls === 'tank' ? `${FIVE} guardian_aura invincible` : FIVE, `dungeon: ${cls}'s specials`);
}

// ---- Sets: the counts of the design, worked out by hand from the pools ----
const sets = (cls, others, opts) => abilitySets(poolOf(setup(cls), others, opts), 4);
for (const [cls, n] of [['nature', 84], ['water', 84], ['fire', 84], ['ranged', 70], ['stab', 15], ['slash', 35], ['smash', 70], ['tank', 1287]]) { const s = sets(cls, both()); check(s.length === n && new Set(s.map((x) => x.join())).size === n && s.every((x) => new Set(x).size === 4), `sets: ${cls}, ${n} different full sets (${s.length})`); }
check(sets('tank', []).length === 1001, 'sets: a tank alone has 1,001');
const loner = setup('tank');
check(loadoutsOf(loner, { ...poolOf(loner), specials: poolOf(loner, both()).specials }).length === 6006, 'loadouts: with its six specials, a tank alone has 6,006');
const bothWeak = [{ fire: 1, water: 1, armor: 2 }];
check(sets('ranged', both(), { monsters: bothWeak }).length === 210, 'sets: a ranged with both elemental arrows in has 210');
check(sets('tank', both()).every((s) => !(s.includes(A('taunt')) && s.includes(A('provoke')))), 'sets: never Taunt and Provoke together');
check(['nature', 'water', 'fire'].every((c) => sets(c, both()).every((s) => s.includes(A(LAST[c])))), "sets: a mage's no-cooldown ability is in every set");
check(sets('ranged', both()).every((s) => !s.some((h) => /quick_shot|_arrow$/.test(h))) && sets('stab', both()).every((s) => !s.includes(A('poke'))), 'sets: no filler where the others fill the slots');
const begun = setup('ranged', [null, 'steady_shot', 'precision', 'berserk', 'frenzy']), stepped = { ...begun, abilities: begun.abilities.map((a, i) => (i === 1 ? { abilityHrid: A('rain_of_arrows'), level: 1 } : a)) };
const again = loadoutsOf(stepped, poolOf(stepped, both())), slotsOf = (h) => [...new Set(again.filter((l) => l.special === again[0].special && l.abilities.includes(A(h))).flatMap((l) => allowedOrders(l.abilities)).map((o) => o.indexOf(A(h)) + 1))].sort().join();
const fewer = { ...begun, abilities: begun.abilities.map((a, i) => (i === 2 ? null : a)) };
check(again.length === loadoutsOf(begun, poolOf(begun, both())).length && loadoutsOf(fewer, poolOf(fewer, both())).length === again.length, 'sets: an ability a step replaced is still in the pool, with as many loadouts as before');
check(slotsOf('precision') === '1,2,3' && slotsOf('steady_shot') === '4', `sets: it is tried in every slot the order rules allow, a raiser in 1 to 3, plain single-target damage last (${slotsOf('precision')}; ${slotsOf('steady_shot')})`);
const novice = setup('ranged', [], 40); // Rain of Arrows, Silencing Shot, Precision, Berserk are readable at 40 (4 for 2 slots)
same(poolOf(novice, both()).normals, 'precision berserk rain_of_arrows silencing_shot', 'sets: a ranged at 40 Intelligence can read four regular abilities');
const beginner = setup('ranged', [], 20), few = poolOf(beginner, both());
check(openAbilitySlots(beginner).normals === 2 && few.normals.length === 1, 'sets: at 20 Intelligence a ranged has 2 slots and one regular ability');
check(abilitySets(few, 2).map((s) => names(s).join('+')).sort().join(' ') === 'aqua_arrow+rain_of_arrows flame_arrow+rain_of_arrows quick_shot+rain_of_arrows', 'sets: each filler is tried in the slot left over, the regular one stays');
check(abilitySets({ normals: [], fillers: [A('poke')], specials: [], last: null }, 3).map((s) => names(s).join()).join() === 'poke', 'sets: a pool smaller than the slots gives the one set it can');
check(JSON.stringify([19, 20, 49, 50, 89, 90].map((l) => openAbilitySlots(setup('fire', [], l)).normals)) === '[1,2,2,3,3,4]' , 'slots: 1, 2, 3 and 4 normal slots from Intelligence 1, 20, 50, 90');
const mage = setup('nature');
check(loadoutsOf(mage, poolOf(mage, both())).length === 672, 'loadouts: a mage has 84 sets with 8 specials, 672');
const child = setup('fire', [], 1);
check(JSON.stringify(loadoutsOf(child, poolOf(child, both())).map((l) => [l.special, names(l.abilities).join()])) === '[[null,"fireball"]]', 'loadouts: one slot is the no-cooldown ability, no special can be read');

// ---- The order places, by name ----
const GROUP = {
    0: 'taunt provoke',
    1: `elemental_affinity precision berserk frenzy toxic_pollen frost_surge fracturing_impact spike_shell retribution`,
    2: 'natures_veil mana_spring firestorm flame_blast penetrating_strike crippling_slash cleave sweep rain_of_arrows penetrating_shot',
    3: 'smoke_burst puncture maim pestilent_shot',
    4: 'ice_spear stunning_blow silencing_shot',
    5: 'life_drain impale scratch smack shield_bash steady_shot',
    7: 'entangle water_strike fireball',
    free: `${HEALS} toughness elusiveness vampirism`,
};
for (const [g, l] of Object.entries(GROUP)) { const bad = l.split(' ').filter((n) => { const p = orderPlace(A(n)); return g === 'free' ? !p.free : p.group !== Number(g); }); check(!bad.length, `order: group ${g}${bad.length ? ', not in it: ' + bad.join(', ') : ''}`); }
const placed = new Set(Object.values(GROUP).flatMap((l) => l.split(' ')).concat(FILL.ranged.split(' '), FILL.stab));
check([...withBook].filter((h) => !abilities[h].isSpecialAbility).every((h) => placed.has(h.split('/').pop())), 'order: every normal ability with a book is in the table above');
check('quick_shot aqua_arrow flame_arrow poke'.split(' ').every((n) => orderPlace(A(n), { filler: true }).group === 6), 'order: a filler is in group 6');

// ---- The first order and the allowed ones ----
const S = (s) => s.split(' ').map(A), first = (s, held = '') => firstOrder(S(s), held ? S(held) : []);
list(first('water_strike mana_spring frost_surge elemental_affinity'), 'elemental_affinity frost_surge mana_spring water_strike', 'first order: the order top water mages use');
list(first('entangle life_drain toxic_pollen elemental_affinity'), 'elemental_affinity toxic_pollen life_drain entangle', 'first order: nature, Elemental Affinity before Toxic Pollen');
list(first('fireball flame_blast firestorm smoke_burst'), 'firestorm flame_blast smoke_burst fireball', 'first order: Firestorm (damage over time) before Flame Blast');
list(first('cleave crippling_slash maim scratch', 'scratch maim cleave crippling_slash'), 'crippling_slash cleave maim scratch', 'first order: the rules win over the order held now');
list(first('smack shield_bash stunning_blow sweep'), 'sweep stunning_blow shield_bash smack', 'first order: Shield Bash (a buff) before Smack');
list(first('steady_shot pestilent_shot penetrating_shot precision'), 'precision penetrating_shot pestilent_shot steady_shot', 'first order: Pestilent Shot after the abilities that hit several enemies');
list(first('entangle natures_veil heal rejuvenate'), 'rejuvenate heal natures_veil entangle', 'first order: heals before the other damage, Rejuvenate first');
list(first('entangle toxic_pollen quick_aid minor_heal'), 'toxic_pollen minor_heal quick_aid entangle', 'first order: heals right after the damage raisers');
list(first('smack toughness provoke retribution'), 'provoke retribution toughness smack', 'first order: tank, Provoke first, Toughness after the raisers');
list(first('precision berserk frenzy rain_of_arrows'), 'precision berserk frenzy rain_of_arrows', "first order: left open, the game's own order");
list(first('precision berserk frenzy rain_of_arrows', 'frenzy steady_shot precision berserk'), 'frenzy precision berserk rain_of_arrows', 'first order: left open, abilities held now keep their order');
const two = names(first('precision berserk frenzy rain_of_arrows', 'frenzy precision'));
check(two.indexOf('frenzy') < two.indexOf('precision') && two[3] === 'rain_of_arrows' && two[1] !== 'berserk', "first order: two held keep their order, the third stands where it breaks the game's order least");

const orders = (s) => allowedOrders(S(s)).map((o) => names(o).join(' ')).sort();
check(orders('elemental_affinity frost_surge mana_spring water_strike').length === 1, 'orders: a set the rules fix has one');
check(orders('precision berserk frenzy rain_of_arrows').length === 6, 'orders: three open raisers before an area ability give 6');
check(orders('elemental_affinity precision toxic_pollen entangle').length === 3, 'orders: Precision stands anywhere beside Elemental Affinity then Toxic Pollen, 3');
check(orders('elemental_affinity heal life_drain entangle').join('|') === 'elemental_affinity heal life_drain entangle|elemental_affinity life_drain heal entangle|heal elemental_affinity life_drain entangle', 'orders: a heal is tried in every place before the no-cooldown ability');
check(orders('rejuvenate heal toxic_pollen entangle').join('|') === 'rejuvenate heal toxic_pollen entangle|toxic_pollen rejuvenate heal entangle', 'orders: two heals stay next to each other, Rejuvenate first');
check(orders('taunt toughness sweep smack').join('|') === 'taunt sweep smack toughness|taunt sweep toughness smack|taunt toughness sweep smack', 'orders: Taunt stays first, Toughness moves');
let all = 0, wrong = 0;
for (const cls of Object.keys(NORMALS)) for (const s of sets(cls, both())) { all++; const f = firstOrder(s), o = allowedOrders(s); if (!f || !o.some((x) => x.join() === f.join())) wrong++; }
check(all === 3 * 84 + 70 + 15 + 35 + 70 + 1287 && wrong === 0, `orders: every set of every class has a first order, one of its allowed ones (${all} sets, ${wrong} without)`);

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
