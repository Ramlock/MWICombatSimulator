// Node test for what the view "Where it comes from" of userscript/mwics-exporter.user.js shows: the HP and MP gained by what gave them (the recorder's
// gain events and the damage model's sums), and the lines made of them and of the split (sourceLines, gainLines). Made-up names and numbers.
// The split itself: item-lines.test.cjs. The view on the page: item-lines-page.test.mjs. Run: node userscript/test/sources.test.cjs
const assert = require('node:assert/strict');
const { createRecorder, createDamageModel, sourceLines, gainLines } = require('../mwics-exporter.user.js');
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), (what || '') + ': ' + a + ' is not ' + b);

const food = (hp, mp, s) => ({ consumableDetail: { hitpointRestore: hp, manapointRestore: mp, recoveryDuration: s * 1e9, cooldownDuration: 60e9, buffs: null } });
const GAME = {
    abilityDetailMap: { '/abilities/spark': { manaCost: 25, abilityEffects: [{ effectType: '/ability_effect_types/damage' }] }, '/abilities/quick_aid': { manaCost: 30, abilityEffects: [{ effectType: '/ability_effect_types/heal' }] }, '/abilities/revive': { manaCost: 0, abilityEffects: [{ effectType: '/ability_effect_types/heal' }] } },
    itemDetailMap: { '/items/gummy': food(0, 40, 0), '/items/yogurt': food(0, 60, 30), '/items/cake': food(120, 0, 30) },
};
const T0 = 1700000000000;
// Players of 1000 HP and 1000 MP, hurt and half empty, whose regeneration is 10 HP and 20 MP a tick.
function rig(stats = {}, o = {}) {
    const got = [], r = createRecorder({ clientData: () => GAME }), x = { r, got, t: T0, id: 0, cons: {}, unit: null };
    if (o.watch !== false) r.watch(o.watch || { start() {}, cast() {}, life() {}, hit() {}, update() {}, gain: (g) => got.push([g.slot, g.source, g.hp, g.mp]), failed: (e) => { throw e; } });
    const unit = (u) => ({ currentHitpoints: 500, maxHitpoints: 1000, currentManapoints: 500, maxManapoints: 1000, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, combatDetails: { combatStats: {} }, ...u });
    x.fight = (players = 1) => {
        x.id++; x.s = Array.from({ length: players }, () => ({ hp: 500, mp: 500, atk: 0 })); x.foe = { hp: 1e9, n: 0 };
        r.handle({ type: 'new_battle', battleId: x.id, combatStartTime: 'run', monsters: [unit({ hrid: '/monsters/m', currentHitpoints: 1e9, maxHitpoints: 1e9 })],
            players: x.s.map((_, i) => unit({ character: { id: i + 1, name: 'P' + i }, combatDetails: { combatStats: { hpRegenPer10: 0.01, mpRegenPer10: 0.02, ...stats } }, combatConsumables: Object.entries(x.cons).map(([k, n]) => ({ itemHrid: '/items/' + k, count: 100 - n, availableTime: new Date(T0 + n * 60000).toISOString() })) })) }, x.t);
    };
    x.eat = (k) => { x.cons[k] = (x.cons[k] || 0) + 1; };
    // One message: this player's HP and MP change by that much; use: they act (an ability or 'auto'), and the enemy loses that much.
    x.move = (hp, mp, { slot = 0, use = null, took = 0 } = {}) => {
        const s = x.s[slot];
        if (use && use !== 'auto') r.handle({ type: 'battle_updated', battleId: x.id, pMap: { [slot]: { abilityHrid: '/abilities/' + use, isAutoAtk: false } }, mMap: {} }, x.t);
        s.hp += hp; s.mp += mp; if (use) s.atk++; if (took) { x.foe.hp -= took; x.foe.n++; }
        r.handle({ type: 'battle_updated', battleId: x.id, pMap: { [slot]: { cHP: s.hp, mHP: 1000, cMP: s.mp, mMP: 1000, atkCounter: s.atk, isAutoAtk: true } }, mMap: took ? { 0: { cHP: x.foe.hp, dmgCounter: x.foe.n } } : {} }, x.t);
    };
    return x;
}
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok - ' + name); };

test('a tick of the regeneration, HP and MP; one cut short because the bar is full', () => {
    const x = rig(); x.fight(); x.move(10, 20); assert.deepEqual(x.got, [[0, 'regen', 10, 0], [0, 'regen', 0, 20]]);
    x.move(486, 475); x.got.length = 0; x.move(4, 5); assert.deepEqual(x.got, [[0, 'regen', 4, 0], [0, 'regen', 0, 5]]);
});
test('food is told once the next battle start says what was eaten; the ticks still to come then at once', () => {
    const x = rig(); x.eat('gummy'); x.eat('yogurt'); x.eat('cake'); x.fight(); x.got.length = 0;
    x.move(0, 40); x.move(0, 10); x.move(20, 0); assert.deepEqual(x.got, [], 'not known yet');
    x.eat('gummy'); x.eat('yogurt'); x.eat('cake'); x.fight();
    assert.deepEqual(x.got.slice().sort(), [[0, 'food:/items/cake', 20, 0], [0, 'food:/items/gummy', 0, 40], [0, 'food:/items/yogurt', 0, 10]].sort());
    x.got.length = 0; x.move(20, 10); assert.deepEqual(x.got, [[0, 'food:/items/cake', 20, 0], [0, 'food:/items/yogurt', 0, 10]]);
});
test('a rise nothing explains is told as not known, once, at the third battle start after it', () => {
    const x = rig(); x.fight(); x.move(7, 0); x.move(0, 7); x.fight(); x.fight(); assert.deepEqual(x.got, []); x.fight(); assert.deepEqual(x.got, [[0, '?', 7, 0], [0, '?', 0, 7]]); x.fight(); assert.equal(x.got.length, 2);
});
test('life steal and mana leech: on an auto attack, at most that share of what it took', () => {
    const x = rig({ lifeSteal: 0.05, manaLeech: 0.02 }); x.fight(); x.move(50, 19, { use: 'auto', took: 1000 }); assert.deepEqual(x.got, [[0, 'lifeSteal', 50, 0], [0, 'manaLeech', 0, 19]]);
    x.got.length = 0; x.move(51, 21, { use: 'auto', took: 1000 }); x.move(30, 0); assert.deepEqual(x.got, [], 'too much, and with no attack');
    x.fight(); x.fight(); x.fight(); assert.deepEqual(x.got.map((g) => g[1]), ['?', '?', '?'], 'the life steal told once is not told again');
    const y = rig(); y.fight(); y.move(50, 15, { use: 'auto', took: 1000 }); assert.deepEqual(y.got, [], 'without the stats');
});
test('Ripple: what a cast cost too little; without the stat, or at the full cost, nothing', () => {
    const x = rig({ ripple: 0.3 }); x.fight(); x.move(0, -25, { use: 'spark', took: 5 }); assert.deepEqual(x.got, []); x.move(0, -15, { use: 'spark', took: 5 }); assert.deepEqual(x.got, [[0, 'ripple', 0, 10]]);
    const y = rig(); y.fight(); y.move(0, -15, { use: 'spark', took: 5 }); assert.deepEqual(y.got, []);
});
test('a heal goes to the one healed; coming back from a death is no gain, a Revive is', () => {
    const x = rig(); x.fight(2); x.move(0, -30, { slot: 1, use: 'quick_aid' }); x.got.length = 0;
    x.r.handle({ type: 'battle_updated', battleId: x.id, pMap: { 1: { abilityHrid: '/abilities/quick_aid', isAutoAtk: false } }, mMap: {} }, x.t);
    x.r.handle({ type: 'battle_updated', battleId: x.id, pMap: { 0: { cHP: 640, mHP: 1000 }, 1: { atkCounter: 2, isAutoAtk: true } }, mMap: {} }, x.t);
    assert.deepEqual(x.got, [[0, '/abilities/quick_aid', 140, 0]]);
    x.s[0].hp = 640; x.move(-640, 0); x.got.length = 0; x.move(1000, 500); x.fight(2); x.fight(2); x.fight(2); assert.deepEqual(x.got, []);
    // back in the same message as a teammate's Quick Aid: still no heal
    x.move(-500, 0); x.r.handle({ type: 'battle_updated', battleId: x.id, pMap: { 1: { abilityHrid: '/abilities/quick_aid', isAutoAtk: false } }, mMap: {} }, x.t);
    x.r.handle({ type: 'battle_updated', battleId: x.id, pMap: { 0: { cHP: 1000, mHP: 1000 }, 1: { atkCounter: 1, isAutoAtk: true } }, mMap: {} }, x.t); assert.deepEqual(x.got, []);
    x.fight(2); x.move(-500, 0); x.r.handle({ type: 'battle_updated', battleId: x.id, pMap: { 1: { abilityHrid: '/abilities/revive', isAutoAtk: false } }, mMap: {} }, x.t);
    x.r.handle({ type: 'battle_updated', battleId: x.id, pMap: { 0: { cHP: 300, mHP: 1000 }, 1: { atkCounter: 1, isAutoAtk: true } }, mMap: {} }, x.t); assert.deepEqual(x.got, [[0, '/abilities/revive', 300, 0]]);
});
test('the recording is the same with and without the watcher', () => {
    const out = [true, false].map((on) => { const x = rig({ lifeSteal: 0.05, manaLeech: 0.02, ripple: 0.3 }, on ? {} : { watch: false }); for (let k = 0; k < 5; k++) { x.fight(); x.move(10, 20); x.move(50, 20, { use: 'auto', took: 1000 }); x.move(20, 10); x.move(0, -15, { use: 'spark', took: 9 }); x.move(3, 3); x.eat('cake'); x.eat('yogurt'); x.t += 15000; } return x.r.exportData(false, T0); });
    assert.deepEqual(out[0], out[1]); assert.ok(out[0].encounters.some((e) => e.players[0].healed.unresolved > 0));
});

// ---- the sums ----
function modelRig(store = {}) {
    const m = createDamageModel({ place: () => 'zone', load: (id) => store[id], save: (id, s) => { store[id] = JSON.parse(JSON.stringify(s)); } }), x = { m, store, t: T0, id: 0 };
    x.fight = () => m.watch.start({ battleId: ++x.id, combatStartTime: 'run', players: [{ character: { id: 7, name: 'P' } }], monsters: [{ hrid: '/monsters/m' }] }, x.t, 7);
    x.pass = (s) => { for (let k = 0; k < s; k++) { x.t += 1000; m.watch.update(x.t); } };
    x.gain = (span) => Object.fromEntries(m.view(span, x.t, '7').detail.gain.map((g) => [g.key, [g.hp, g.mp]]));
    return x;
}
test('a second: over the fight, and over all the fights of the session', () => {
    const x = modelRig(); x.fight(); x.m.watch.gain({ slot: 0, source: 'regen', hp: 100, mp: 40 }); x.pass(20); x.fight(); x.m.watch.gain({ slot: 0, source: 'regen', hp: 20, mp: 0 }); x.m.watch.gain({ slot: 3, source: 'regen', hp: 9, mp: 9 }); x.pass(10);
    assert.deepEqual(x.gain('fight'), { regen: [2, 0] }); assert.deepEqual(x.gain('session'), { regen: [4, 40 / 30] });
});
test('a session saved by an older version: its time does not count for the gains, and it is kept', () => {
    const x = modelRig(); x.fight(); x.pass(20); x.fight(); x.pass(20); const old = x.store[7]; delete old.gain; delete old.gainFrom; delete old.closed;
    const y = modelRig({ 7: old }); y.fight(); y.m.watch.gain({ slot: 0, source: 'regen', hp: 50, mp: 0 }); y.pass(10); const v = y.m.view('session', y.t, '7');
    assert.equal(v.fights, 2); assert.equal(v.ms, 30000); assert.deepEqual(y.gain('session'), { regen: [5, 0] });
    y.fight(); assert.equal(y.store[7].gainFrom, 20000); const z = modelRig(y.store); z.t = y.t; z.fight(); z.pass(10); assert.deepEqual(z.gain('session'), { regen: [2.5, 0] });
});

// ---- the lines ----
const ROOMS = { d: { name: 'Dojo', actionBuffs: [{ uniqueHrid: '/buff_uniques/house_attack_level' }, { uniqueHrid: '/buff_uniques/house_attack_speed' }] }, a: { name: 'Armory', globalBuffs: [{ uniqueHrid: '/buff_uniques/house_x' }] }, b: { name: 'Gym', globalBuffs: [{ uniqueHrid: '/buff_uniques/house_x' }] } };
const buff = (id, rate, o) => ({ buff: { id: '/buff_uniques/' + id, ...o }, steps: [rate] });
const SPLIT = { total: 1000, base: 200, parts: [{ item: { slot: 'ring', hrid: '/items/ring', level: 3 }, steps: [30, 10] }, { item: { slot: 'two_hand', hrid: '/items/bow', level: 10 }, steps: [300, 80] }, { talisman: { slot: 2 }, steps: [15] },
    buff('house_attack_level', 40), buff('house_attack_speed', 20), buff('house_x', 5), buff('attack_coffee', 50, { drink: true }), buff('labyrinth_crate_magic_level', 6), buff('damage_guild_buff', 25), buff('achievement_elite_damage', 19), buff('frenzy', 60, { ability: '/abilities/frenzy' }), buff('house_melee_level', 0)] };
const MATES = [{ slot: 1, key: '/abilities/fierce_aura', dealt: 900, exact: 900, avg: 0, rate: 90 }, { slot: 2, key: '/abilities/speed_aura', dealt: 400, exact: 100, avg: 300, rate: 40 }];
test('the lines of the damage, in the order of the picture, add up to the damage recorded', () => {
    const l = sourceLines(SPLIT, MATES, ROOMS), of = (k) => l.find((x) => x.kind === k);
    assert.deepEqual(l.map((x) => x.kind), ['base', 'item', 'plus', 'gear', 'house', 'drink', 'world', 'own', 'mate', 'mate', 'rest']);
    near(l.reduce((a, x) => a + x.rate, 0), 1000, 'sum'); near(of('rest').rate, 10, 'rest');
    assert.equal(of('item').item.hrid, '/items/bow'); assert.equal(of('item').rate, 300); assert.equal(of('plus').rate, 80); assert.equal(of('gear').rate, 55);
    assert.deepEqual(of('gear').list.map((x) => [x.kind, x.rate]), [['item', 40], ['talisman', 15]]);
    assert.deepEqual(of('house').list.map((x) => [x.name, x.rate]), [['Dojo', 60], ['X', 5]], 'two buffs of one room are one line; a buff of two rooms has its own name; one that adds nothing is left out');
    assert.deepEqual(of('drink').list.map((x) => [x.name, x.rate]), [['Attack Coffee', 50], [null, 6]]); assert.deepEqual(of('world').list.map((x) => x.name), ['Damage Guild', 'Achievement Elite Damage']);
    assert.deepEqual(of('own').list.map((x) => x.name), ['/abilities/frenzy']); assert.deepEqual(l.filter((x) => x.kind === 'mate').map((x) => [x.slot, x.rate, x.avg]), [[1, 90, 0], [2, 40, 30]]);
    assert.deepEqual(sourceLines({ total: 200, base: 200, parts: [] }, [], {}).map((x) => x.kind), ['base']);
});
test('the lines of HP and MP: the regeneration opens into the split, food and heals into theirs', () => {
    const gain = [{ key: 'regen', hp: 20, mp: 10 }, { key: 'food:/items/cake', hp: 12, mp: 0 }, { key: 'food:/items/gummy', hp: 0, mp: 30 }, { key: 'lifeSteal', hp: 5, mp: 0 }, { key: '/abilities/quick_aid', hp: 7, mp: 0 }, { key: '?', hp: 1, mp: 0 }];
    const regen = { base: [0.5, 1], parts: [{ item: { slot: 'ring', hrid: '/items/ring', level: 0 }, of: [0.3, 0] }, { ...buff('house_attack_level', 0), of: [0.2, 0] }] }, l = gainLines(gain, regen, ROOMS);
    assert.deepEqual(l.map((x) => [x.kind, x.hp, x.mp]), [['regen', 20, 10], ['food', 12, 30], ['heals', 12, 0], ['lost', 1, 0]]);
    assert.deepEqual(l[0].list.map((x) => [x.kind, x.name, x.hp, x.mp]), [['base', undefined, 10, 10], ['item', 'ring', 6, 0], ['house', 'Dojo', 4, 0]]);
    assert.deepEqual(l[1].list.map((x) => x.key), ['food:/items/gummy', 'food:/items/cake']); assert.deepEqual(l[2].list.map((x) => x.key), ['/abilities/quick_aid', 'lifeSteal']);
    assert.deepEqual(gainLines(gain, null, ROOMS)[0].list, [], 'the split is not there yet'); assert.deepEqual(gainLines([], regen, ROOMS), []); assert.equal(gain[1].hp, 12, 'what it is given stays as it is');
});
console.log(n + ' tests passed');
