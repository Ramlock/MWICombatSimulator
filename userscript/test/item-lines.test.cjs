// Node test for the item lines of userscript/mwics-exporter.user.js: what an item would do to the damage recorded (createItemModel), and the worn gear
// kept up to date (applyItemUpdates). Made-up items and enemies with round numbers; every expected value is worked out by hand from the game's damage formula.
// The stat model alone, against totals the game sent: item-stats-recorded.test.mjs. The line on the page: item-lines-page.test.mjs.
// Run: node userscript/test/item-lines.test.cjs
const assert = require('node:assert/strict');
const { createStatModel, createDamageModel, createItemModel, wornOf, furyStacks, curseStacks, applyItemUpdates } = require('../mwics-exporter.user.js');
const near = (a, b, what, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, (what || '') + ': ' + a + ' is not ' + b);

const gear = (slot, combatStats, combatEnhancementBonuses = {}) => ({ equipmentDetail: { type: '/equipment_types/' + slot, combatStats, combatEnhancementBonuses } });
const staff = (o) => gear('two_hand', { combatStyleHrids: ['/combat_styles/magic'], damageType: '/damage_types/water', primaryTraining: '/skills/magic', attackInterval: 4e9, ...o });
const CLIENT = {
    enhancementLevelTotalBonusMultiplierTable: [0, 1, 2, 3, 4, 5],
    itemDetailMap: {
        '/items/staff': staff({ magicDamage: 1 }), '/items/good_staff': staff({ magicDamage: 1.2 }), '/items/wand': { equipmentDetail: { ...staff({ magicDamage: 1.2 }).equipmentDetail, type: '/equipment_types/main_hand' } },
        '/items/power_ring': gear('ring', { magicDamage: 0.1 }, { magicDamage: 0.01 }), '/items/haste_ring': gear('ring', { abilityHaste: 25 }), '/items/sharp_ring': gear('ring', { magicAccuracy: 1 }), '/items/heavy_ring': gear('ring', { armor: 50 }),
        '/items/fury_ring': gear('ring', { fury: 0.1 }), '/items/curse_ring': gear('ring', { curse: 0.1 }), '/items/quick_ring': gear('ring', { attackSpeed: 0.1 }),
        '/items/brush': { equipmentDetail: { type: '/equipment_types/milking_tool' } }, '/items/milk': {},
    },
    abilityDetailMap: { '/abilities/bolt': { cooldownDuration: 10e9, castDuration: 1e9, abilityEffects: [{ targetType: 'enemy', effectType: '/ability_effect_types/damage', combatStyleHrid: '/combat_styles/magic', damageType: '/damage_types/water', baseDamageRatio: 1 }] } },
};
const T0 = 1700000000000, LEVELS = Object.fromEntries(['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'].map((k) => [k, 90]));
const at = (slot, hrid, level = 0) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + hrid, enhancementLevel: level, count: 1 });
const foe = (hrid, evasion) => ({ hrid: '/monsters/' + hrid, currentHitpoints: 1e9, maxHitpoints: 1e9, combatBuffMap: {}, combatDetails: { magicEvasionRating: evasion, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0, combatStats: {} } });

// One player in a zone. The damage sums and the item model hear the same messages, the item model first, as on the page.
function rig(o = {}) {
    const store = o.store || {}, sums = o.sums || {}, x = { t: o.t || T0, worn: o.worn || [at('two_hand', 'staff')], place: 'zone T1', store, sums };
    const damage = createDamageModel({ place: () => x.place, load: (id) => sums[id], save: (id, s) => { sums[id] = JSON.parse(JSON.stringify(s)); } });
    const items = createItemModel({ client: () => CLIENT, worn: () => (x.worn ? wornOf(x.worn, []) : null), self: () => 7, view: (now, id) => damage.view('session', now, id), ticking: damage.ticking, place: () => x.place, load: (id) => store[id] || null, save: (id, s) => { store[id] = JSON.parse(JSON.stringify(s)); } });
    // sent: the gear in the stats the game sends, when it is not the worn one
    x.fight = (foes = [foe('a', 100)], { sent = x.worn, buffs = [] } = {}) => {
        const m = createStatModel(CLIENT), T = m.totals(LEVELS, buffs, m.gear(wornOf(sent, [])));
        const msg = { battleId: x.t, combatStartTime: 'run', players: [{ character: { id: 7, name: 'P' }, combatAbilities: [{ abilityHrid: '/abilities/bolt', level: 1 }], ...T }], monsters: foes };
        x.foes = foes; items.watch.start(msg, x.t, 7); damage.watch.start(msg, x.t, 7);
    };
    x.hit = (amount, source = 'auto', monster = 0) => damage.watch.hit({ slot: 0, source, amount, t: x.t, monster, left: 1e9, hit: true, crit: false });
    x.pass = (ms) => { for (let k = 0; k < ms; k += 1000) { x.t += 1000; items.watch.update(x.t); damage.watch.update(x.t); } };
    x.swap = (hrid, level = 0) => items.swap('/items/' + hrid, level, x.t);
    x.items = items;
    return x;
}
// 10 050 damage by auto attacks in 20 s: 502.5 a second. A plain hit is 1 to 200 (100 x (1 + 1)), 100.5 in the mean.
const simple = (o, foes, opt) => { const x = rig(o); x.fight(foes, opt); x.hit(10050); x.pass(20000); return x; };

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok - ' + name); };

test('a better weapon: a hit of 1 to 220 for one of 1 to 200, 110.5 / 100.5 of the damage, so 50 a second more', () => {
    const r = simple().swap('good_staff');
    near(r.change, 110.5 / 100.5 - 1, 'change'); near(r.rate, 50, 'rate', 1e-6); assert.equal(r.live, true); assert.equal(r.place, 'zone T1');
    assert.deepEqual(r.instead, [{ slot: 'two_hand', hrid: '/items/staff', level: 0 }]);
});
test('an empty slot, with the enhancement: +5 of a ring gives 0.1 + 5 x 0.01, a hit of 1 to 215', () => {
    const x = simple(), r = x.swap('power_ring', 5);
    near(r.change, 108 / 100.5 - 1); assert.deepEqual(r.instead, []);
    near(x.swap('power_ring', 0).change, 105.5 / 100.5 - 1, 'not enhanced');
});
test('the same item at another enhancement is a swap; the very one worn, a tool and a material say nothing', () => {
    const x = simple({ worn: [at('two_hand', 'staff'), at('ring', 'power_ring', 5)] });
    near(x.swap('power_ring', 0).change, 105.5 / 108 - 1, 'a worse one is a loss'); assert.equal(x.swap('power_ring', 5), null);
    assert.equal(x.swap('brush'), null); assert.equal(x.swap('milk'), null); assert.equal(x.swap('not_there'), null);
});
test('a one-handed weapon takes the place of the two-handed one', () => {
    const r = simple().swap('wand');
    near(r.change, 110.5 / 100.5 - 1); assert.deepEqual(r.instead.map((i) => i.hrid), ['/items/staff']);
});
test('armor adds no damage: 0, not nothing', () => { const r = simple().swap('heavy_ring'); assert.equal(r.change, 0); assert.equal(r.rate, 0); });
test('each source is moved by what the item does to it: haste for the ability alone, attack speed for auto attacks alone', () => {
    const x = rig(); x.fight(); x.hit(3000); x.hit(7000, '/abilities/bolt'); x.pass(20000);
    // 10 s of cooldown and a cast of 1 s / 1.045 (90 attack levels / 2000): 25 haste makes the cooldown 8 s
    const cast = 1 / 1.045;
    near(x.swap('haste_ring').change, 0.7 * ((10 + cast) / (8 + cast) - 1), 'haste'); near(x.swap('quick_ring').change, 0.3 * 0.1, 'attack speed');
});
test('twice the accuracy: from 1 hit in 2 to 1 in 1 + 2^-1.4', () => near(simple().swap('sharp_ring').change, 2 / (1 + Math.pow(2, -1.4)) - 1));
test('enemy types weigh by the damage dealt to them, and all alike under 20 fights', () => {
    const foes = [foe('a', 100), foe('b', 0)], more = 2 / (1 + Math.pow(2, -1.4)) - 1; // b is always hit: more accuracy does nothing
    const play = (fights) => { const x = rig(); for (let i = 0; i < fights; i++) { x.fight(foes); x.hit(900, 'auto', 0); x.hit(100, 'auto', 1); x.pass(5000); } return x.swap('sharp_ring').change; };
    near(play(19), more / 2, '19 fights'); near(play(20), more * 0.9, '20 fights');
});
test('Fury: always hitting, 5 stacks of 10 %, a hit of 1 to 300', () => near(simple({}, [foe('a', 0)]).swap('fury_ring').change, 150.5 / 100.5 - 1, '', 1e-6));
test('Fury stacks left from the fight before are not counted twice', () => {
    const left = ['damage', 'accuracy'].map((type) => ({ id: '/buff_uniques/fury_' + type, type, r: 0.3, f: 0 }));
    near(simple({ worn: [at('two_hand', 'staff'), at('ring', 'fury_ring')] }, [foe('a', 0)], { buffs: left }).swap('heavy_ring').change, 100.5 / 150.5 - 1, '', 1e-6);
});
test('Curse: 3 hits on an enemy find 0, 1 and 2 stacks of 10 %, also after the page is loaded again', () => {
    const x = rig(), fight = (y) => { y.fight([foe('a', 0)]); for (let i = 0; i < 3; i++) y.hit(100); y.pass(5000); };
    fight(x); near(x.swap('curse_ring').change, 0.1, 'first page'); fight(x); fight(x); fight(x);
    const y = rig({ store: x.store, sums: x.sums, t: x.t }); fight(y); near(y.swap('curse_ring').change, 0.1, 'after a reload');
});
test('the mean of Fury stacks at 1 hit in 2 is that of a long run of tosses; never and always hitting; Curse stacks stop at 5', () => {
    let seed = 1, stacks = 0, sum = 0, sq = 0; const N = 400000, per = 400, means = [];
    for (let b = 0; b < N / per; b++) { let s = 0; for (let i = 0; i < per; i++) { seed = (seed * 48271) % 2147483647; stacks = seed / 2147483647 < 0.5 ? Math.min(5, stacks + 1) : stacks / 2; s += stacks; } means.push(s / per); }
    for (const m of means) { sum += m; sq += m * m; }
    const mean = sum / means.length, off = 3.3 * Math.sqrt((sq / means.length - mean * mean) / means.length);
    assert.ok(Math.abs(furyStacks(0.5) - mean) < off + 0.01, furyStacks(0.5) + ' is not ' + mean + ' +- ' + off); assert.equal(furyStacks(0), 0); near(furyStacks(1), 5);
    assert.equal(curseStacks(1), 0); near(curseStacks(3), 1); near(curseStacks(8), 25 / 8);
});
test('gear that does not give the stats the game sent: no line, until a battle start fits again', () => {
    const x = simple({}, undefined, { sent: [at('two_hand', 'good_staff')] });
    assert.equal(x.swap('power_ring'), null); x.fight(); assert.ok(x.swap('power_ring'));
});
test('before any fight: the last zone saved, said to be the last one; nothing with none saved; another zone starts anew', () => {
    const x = simple(); x.fight(); // the second start saves the first fight
    const y = rig({ store: x.store }), r = y.swap('good_staff'); near(r.change, 110.5 / 100.5 - 1); near(r.rate, 50, 'rate', 1e-6); assert.equal(r.live, false); assert.equal(r.place, 'zone T1');
    assert.equal(rig().swap('good_staff'), null);
    y.place = 'other T0'; y.fight(); assert.equal(y.swap('good_staff').place, 'zone T1', 'no damage there yet'); y.hit(500); y.pass(2000); const z = y.swap('good_staff'); assert.equal(z.place, 'other T0'); assert.equal(z.live, true);
    y.items.clear(); assert.equal(y.swap('good_staff'), null, 'cleared'); assert.equal(rig({ store: y.store }).swap('good_staff'), null, 'and not saved');
    assert.equal(rig({ store: { 7: { v: 1, worn: 3 } } }).swap('good_staff'), null, 'a broken saved state is no state');
});
test('once a fight is over and no new one starts, the line is about the last fight', () => { const x = simple(); x.t += 60000; assert.equal(x.swap('good_staff').live, false); });
test('the worn gear follows the game: a swap by hash, gone at count 0, one item in a slot; nothing else is changed', () => {
    const it = (loc, hrid, count, level = 0) => ({ ...at(loc, hrid, level), count, hash: '7::/item_locations/' + loc + '::/items/' + hrid + '::' + level });
    const before = [it('two_hand', 'staff', 1), it('inventory', 'good_staff', 1), it('inventory', 'milk', 40)], copy = JSON.stringify(before);
    const after = applyItemUpdates(before, [it('two_hand', 'staff', 0), it('inventory', 'staff', 1), it('inventory', 'good_staff', 0), it('two_hand', 'good_staff', 1), it('inventory', 'milk', 41)]);
    assert.deepEqual(after.map((i) => [i.itemLocationHrid.split('/').pop(), i.itemHrid.split('/').pop(), i.count]).sort(), [['inventory', 'milk', 41], ['inventory', 'staff', 1], ['two_hand', 'good_staff', 1]]);
    assert.equal(JSON.stringify(before), copy);
    assert.deepEqual(applyItemUpdates([it('ring', 'haste_ring', 1)], [it('ring', 'fury_ring', 1)]).map((i) => i.itemHrid), ['/items/fury_ring'], 'the old one is not named');
    assert.deepEqual(applyItemUpdates([it('inventory', 'power_ring', 2, 1)], [it('inventory', 'power_ring', 1, 2)]).length, 2, 'two enhancements are two entries'); assert.deepEqual(applyItemUpdates(null, null), []);
});
console.log(n + ' tests passed');
