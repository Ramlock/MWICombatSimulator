// Node test for the item lines of userscript/mwics-exporter.user.js: what an item would do to the damage recorded and how much of it a
// worn one brings (createItemModel), and the worn gear kept up to date (applyItemUpdates). Made-up items and enemies with round numbers; every expected value is worked out by hand from the game's damage formula.
// The stat model alone, against totals the game sent: item-stats-recorded.test.mjs. The line on the page: item-lines-page.test.mjs.
// Run: node userscript/test/item-lines.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createStatModel, createDamageModel, createItemModel, createOrderSplit, attributeBonuses, ITEMS, wornOf, furyStacks, curseStacks, applyItemUpdates, sourceLines, keptSplit, foodPrices, gainLines } = require('../mwics-exporter.user.js');
const near = (a, b, what, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, (what || '') + ': ' + a + ' is not ' + b);

const gear = (slot, combatStats, combatEnhancementBonuses = {}) => ({ equipmentDetail: { type: '/equipment_types/' + slot, combatStats, combatEnhancementBonuses } });
const staff = (o) => gear('two_hand', { combatStyleHrids: ['/combat_styles/magic'], damageType: '/damage_types/water', primaryTraining: '/skills/magic', attackInterval: 4e9, ...o });
const CLIENT = {
    enhancementLevelTotalBonusMultiplierTable: [0, 1, 2, 3, 4, 5],
    itemDetailMap: {
        '/items/staff': staff({ magicDamage: 1 }), '/items/good_staff': staff({ magicDamage: 1.2 }), '/items/wand': { equipmentDetail: { ...staff({ magicDamage: 1.2 }).equipmentDetail, type: '/equipment_types/main_hand' } },
        '/items/power_ring': gear('ring', { magicDamage: 0.1 }, { magicDamage: 0.01 }), '/items/haste_ring': gear('ring', { abilityHaste: 25 }), '/items/sharp_ring': gear('ring', { magicAccuracy: 1 }), '/items/heavy_ring': gear('ring', { armor: 50 }),
        '/items/fury_ring': gear('ring', { fury: 0.1 }), '/items/curse_ring': gear('ring', { curse: 0.1 }), '/items/quick_ring': gear('ring', { attackSpeed: 0.1 }),
        '/items/belt': gear('belt', { talismanSlots: 1 }), '/items/bloom_ring': gear('ring', { bloom: 0.3 }), '/items/care_ring': gear('ring', { healingAmplify: 0.1 }, { healingAmplify: 0.002 }), '/items/leech_ring': gear('ring', { lifeSteal: 0.02 }), '/items/life_ring': gear('ring', { maxHitpoints: 200 }), '/items/moss_boots': gear('feet', { hpRegenPer10: 0.01, mpRegenPer10: 0.005 }),
        '/items/orb': gear('off_hand', { magicDamage: 0.1 }), '/items/brush': { equipmentDetail: { type: '/equipment_types/milking_tool' } }, '/items/milk': {},
    },
    talismanModifierDetailMap: { '/talisman_modifiers/might': { groupHrid: '/talisman_modifier_groups/common', targetHrid: '/talisman_modifier_targets/combat_stat', keys: ['MagicDamage'], gradeValues: [0.2] } },
    abilityDetailMap: { '/abilities/roar': { cooldownDuration: 30e9, castDuration: 1e9, abilityEffects: [{ targetType: 'self', effectType: '/ability_effect_types/buff', buffs: [{ uniqueHrid: '/buff_uniques/roar', typeHrid: '/buff_types/damage', ratioBoost: 0.2, duration: 20e9 }] }] },
        '/abilities/bolt': { cooldownDuration: 10e9, castDuration: 1e9, abilityEffects: [{ targetType: 'enemy', effectType: '/ability_effect_types/damage', combatStyleHrid: '/combat_styles/magic', damageType: '/damage_types/water', baseDamageRatio: 1 }] } },
};
const ROT = { cooldownDuration: 10e9, castDuration: 1e9, abilityEffects: [{ targetType: 'allEnemies', effectType: '/ability_effect_types/damage', combatStyleHrid: '/combat_styles/magic', damageType: '/damage_types/water', baseDamageRatio: 1, buffs: [{ uniqueHrid: '/buff_uniques/rot', typeHrid: '/buff_types/water_resistance', ratioBoost: 0, flatBoost: -50, duration: 10e9 }] }] };
const T0 = 1700000000000, LEVELS = Object.fromEntries(['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'].map((k) => [k, 90]));
const at = (slot, hrid, level = 0) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: '/items/' + hrid, enhancementLevel: level, count: 1 });
const foe = (hrid, evasion) => ({ hrid: '/monsters/' + hrid, currentHitpoints: 1e9, maxHitpoints: 1e9, combatBuffMap: {}, combatDetails: { magicEvasionRating: evasion, smashEvasionRating: evasion, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0, combatStats: {} } });

// One player in a zone. o.mates: the part of the damage that teammates' buffs added.
// The damage sums and the item model hear the same messages, the item model first, as on the page.
function rig(o = {}) {
    const client = o.client || CLIENT, store = o.store || {}, sums = o.sums || {}, tals = o.talismans || [], todo = [], x = { t: o.t || T0, worn: o.worn || [at('two_hand', 'staff')], place: 'zone T1', store, sums };
    const damage = createDamageModel({ place: () => x.place, abilities: () => client.abilityDetailMap, load: (id) => sums[id], save: (id, s) => { sums[id] = JSON.parse(JSON.stringify(s)); } });
    const items = createItemModel({ client: () => client, worn: () => (x.worn ? wornOf(x.worn, tals) : null), self: () => 7, ticking: damage.ticking,
        view: (now, id) => { const v = damage.view('session', now, id); if (v && o.mates) for (const r of v.rows) r.own = r.dealt * (1 - o.mates); return v; }, place: () => x.place, load: (id) => store[id] || null, save: (id, s) => { store[id] = JSON.parse(JSON.stringify(s)); }, rand: o.rand, ahead: o.ahead, ready: () => { x.told = (x.told || 0) + 1; },
        idle: (fn) => { todo.push(fn); } });
    // idle: the page has nothing to do for n evaluations, or for as many as are asked for
    x.idle = (n = Infinity) => { while (todo.length && n > 0) todo.shift()({ timeRemaining: () => (--n > 0 ? 50 : 0) }); };
    x.share = (hrid, level = 0) => { let r = items.share('/items/' + hrid, level, x.t); if (r && r.waits) { x.idle(); r = items.share('/items/' + hrid, level, x.t); } return r; };
    // sent: the gear in the stats the game sends, when it is not the worn one
    x.fight = (foes = [foe('a', 100)], { sent = x.worn, buffs = [] } = {}) => {
        const m = createStatModel(client), T = m.totals(LEVELS, buffs, m.gear(wornOf(sent, tals)));
        const msg = { battleId: x.t, combatStartTime: 'run', players: [{ character: { id: 7, name: 'P' }, combatAbilities: (o.abilities || ['bolt']).map((a) => ({ abilityHrid: '/abilities/' + a, level: 1 })), ...T }], monsters: foes };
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
    const back = simple({ worn: [at('main_hand', 'wand'), at('off_hand', 'orb')] }).swap('staff');
    near(back.change, 100.5 / 115.5 - 1, 'and the other way round it takes the place of both hands'); assert.deepEqual(back.instead.map((i) => i.hrid), ['/items/wand', '/items/orb']);
});
test('armor adds no damage: 0, not nothing', () => { const r = simple().swap('heavy_ring'); assert.equal(r.change, 0); assert.equal(r.rate, 0); });
test('a swap says when it changes Bloom, healing amplify or life steal, also by the enhancement alone; a worn item never does', () => {
    const heals = (worn, hrid, level) => simple({ worn: [at('two_hand', 'staff'), ...worn] }).swap(hrid, level).heals;
    for (const r of ['bloom_ring', 'care_ring', 'leech_ring']) { assert.equal(heals([], r), true, r + ' put on'); assert.equal(heals([at('ring', r)], 'power_ring'), true, r + ' taken off'); assert.equal(heals([at('ring', r)], 'good_staff'), false, r + ' stays on'); }
    assert.equal(heals([at('ring', 'care_ring', 5)], 'care_ring', 0), true, 'enhanced less'); assert.equal(heals([at('ring', 'leech_ring', 5)], 'leech_ring', 0), false, 'its enhancement adds no healing');
    assert.equal(heals([], 'heavy_ring'), false, 'armor is no healing');
    assert.equal('heals' in simple({ worn: [at('two_hand', 'staff'), at('ring', 'care_ring')] }).share('care_ring'), false);
});
test("the mark on the game's own items: a staff without Bloom for the trident with it, a less enhanced trident; not on a ring of critical strike or a less enhanced hat", () => {
    const data = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'combatsimulator', 'data', f + '.json'), 'utf8'));
    const client = { ...CLIENT, itemDetailMap: data('itemDetailMap'), enhancementLevelTotalBonusMultiplierTable: data('enhancementLevelTotalBonusMultiplierTable') };
    const x = simple({ client, abilities: [], worn: [at('main_hand', 'blooming_trident_refined', 10), at('ring', 'ring_of_regeneration', 10), at('head', 'magicians_hat_refined', 10)] });
    assert.deepEqual([x.swap('jackalope_staff', 10), x.swap('blooming_trident_refined', 5), x.swap('ring_of_critical_strike', 10), x.swap('magicians_hat_refined', 5)].map((r) => r.heals), [true, true, false, false]);
});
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
// With nothing on: a fist of 1 to 100, 50.5 in the mean, every 3 s where the staff hits every 4 s. In the staff's time: 50.5 x 4 / 3.
const FIST = 50.5 * 4 / 3, ring5 = [at('two_hand', 'staff'), at('ring', 'power_ring', 5)];
test('a worn weapon: what it adds to the bare fists; an item that is not worn has no share', () => {
    const x = simple(), r = x.share('staff');
    near(r.share, 1 - FIST / 100.5, 'share'); near(r.rate, 502.5 * (1 - FIST / 100.5), 'rate', 1e-6); assert.equal(r.live, true); assert.equal(r.place, 'zone T1');
    assert.equal(x.share('good_staff'), null); assert.equal(x.share('staff', 3), null, 'another enhancement'); assert.equal(x.share('milk'), null);
});
test('what two items make together is split evenly, an enhancement counts with its item, and all parts add up to the damage', () => {
    // the ring does nothing for a fist: with the staff on first it adds 5, and its +5 another 2.5; the other way round the staff adds those too
    const x = simple({ worn: ring5 }), ring = x.share('power_ring', 5), bow = x.share('staff');
    near(ring.share, 3.75 / 108, 'ring'); near(bow.share, (104.25 - FIST) / 108, 'staff');
    const all = x.items.breakdown(x.t);
    near(all.total, 502.5, 'total', 1e-6); near(all.base, 502.5 * FIST / 108, 'levels', 1e-6); near(all.parts[1].steps[0], 502.5 * 2.5 / 108, 'the ring', 1e-6); near(all.parts[1].steps[1], 502.5 * 1.25 / 108, 'its +5', 1e-6);
    near(all.base + all.parts.reduce((a, p) => a + p.steps.reduce((b, v) => b + v, 0), 0), all.total, 'sum', 1e-6);
});
test('the share follows the damage with nothing worked out again: haste counts for the ability alone', () => {
    const x = rig({ worn: [at('two_hand', 'staff'), at('ring', 'haste_ring')] }), cast = 1 / 1.045, haste = (1 - (8 + cast) / (10 + cast)) * (1 + 50.5 / 100.5) / 2;
    x.fight(); x.hit(3000); x.hit(7000, '/abilities/bolt'); x.pass(20000); near(x.share('haste_ring').share, 0.7 * haste, 'share'); assert.equal(x.told, 1);
    x.hit(10000); near(x.share('haste_ring').share, 0.35 * haste, 'after more auto attacks'); assert.equal(x.told, 1);
});
test('the share weighs the enemy types by the damage dealt to them: accuracy is worth nothing on one that is always hit', () => {
    const x = rig({ worn: [at('two_hand', 'staff'), at('ring', 'sharp_ring')] }), land = 1 / (1 + Math.pow(2, -1.4));
    for (let i = 0; i < 20; i++) { x.fight([foe('a', 100), foe('b', 0)]); x.hit(900, 'auto', 0); x.hit(100, 'auto', 1); x.pass(5000); }
    x.share('sharp_ring'); x.idle(); near(x.share('sharp_ring').share, 0.9 * (1 - 0.5 / land) / 2);
});
test('a share of fight starts that moves by less than a step asks for no new split', () => {
    const x = rig({ abilities: ['bolt', 'roar'] }), roar = [{ id: '/buff_uniques/roar', type: 'damage', r: 0.2, f: 0 }];
    for (let i = 0; i < 40; i++) { x.fight(undefined, { buffs: i % 2 ? [] : roar }); x.hit(5000); x.pass(5000); x.idle(); if (i === 25) x.was = x.told; }
    assert.equal(x.told, x.was); near(x.share('staff').share, 0.3152, 'near the one at 1 start in 2', 0.002);
});
test("an own buff that runs out counts as often as it was on; a teammate's is not in the split", () => {
    const roar = [{ id: '/buff_uniques/roar', type: 'damage', r: 0.2, f: 0 }], play = (abilities) => { const x = rig({ abilities }); x.fight(undefined, { buffs: roar }); x.hit(5000); x.pass(10000); x.fight(); x.hit(5000); x.pass(10000); return x.share('staff').share; };
    near(play(['bolt', 'roar']), ((100.5 - FIST) + (110.5 - 55.5 * 4 / 3)) / 2 / 110.5, 'on at 1 start of 2: +10 %'); near(play(['bolt']), 1 - FIST / 100.5, "a teammate's");
});
test("what the teammates' buffs added is not shared out: a quarter theirs, three quarters of the share left", () => {
    const x = simple({ mates: 0.25 }), r = x.share('staff'), all = x.items.breakdown(x.t);
    near(r.share, 0.75 * (1 - FIST / 100.5), 'share'); near(all.total, 502.5, 'total', 1e-6); near(all.base + all.parts[0].steps[0], 0.75 * 502.5, 'own', 1e-6);
});
test('belt and talisman need each other and the staff: a third each of what they add', () => {
    const orders = ITEMS.ORDERS; ITEMS.ORDERS = 6000; let seed = 7;
    try {
        const x = simple({ worn: [at('two_hand', 'staff'), at('belt', 'belt')], talismans: [{ id: 1, slotIndex: 1, modifiers: [{ hrid: '/talisman_modifiers/might', grade: 1 }] }], rand: () => (seed = (seed * 48271) % 2147483647) / 2147483647 });
        near(x.share('belt').share, 10 / 3 / 110.5, 'belt', 0.002); near(x.share('staff').share, (100.5 - FIST + 10 / 3) / 110.5, 'staff', 0.002);
    } finally { ITEMS.ORDERS = orders; }
});
test('the split is worked out bit by bit when the page has nothing to do; the last one stands while the next is made; other gear waits', () => {
    const x = simple({ worn: ring5 }), ask = () => x.items.share('/items/staff', 0, x.t);
    assert.deepEqual(ask(), { waits: true, place: 'zone T1', live: true }); x.idle(10); assert.equal(ask().waits, true); assert.equal(x.told, undefined); x.idle(); const first = ask(); assert.ok(first.share > 0); assert.equal(x.told, 1);
    x.fight([foe('a', 100), foe('b', 0)]); x.hit(5000); x.pass(5000); assert.ok(ask().share > 0, 'a new enemy: still the old one'); assert.equal(x.told, 1); x.idle(); ask(); x.idle(); assert.ok(x.told > 1);
    x.worn = [at('two_hand', 'staff')]; assert.equal(ask().waits, true, 'the ring is off'); x.idle(); near(ask().share, 1 - FIST / 100.5, 'without it', 1e-6);
    x.items.clear(); assert.equal(ask(), null);
});
// Rot: the enemy's water resistance falls by 50, from 100 to 50: 100 / 150 of a hit for 100 / 200.
test('a debuff of the own on the enemies is a part of the damage dealt under it, and of no other', () => {
    const hard = () => { const f = foe('a', 100); f.combatDetails.totalWaterResistance = 100; return [f]; }, play = (abilities, o = {}) => {
        const x = rig({ client: { ...CLIENT, abilityDetailMap: { ...CLIENT.abilityDetailMap, '/abilities/rot': ROT } }, abilities, ...o }); x.fight(hard()); x.hit(3000); x.hit(50, '/abilities/rot'); x.hit(7000); x.pass(20000); return x; };
    const x = play(['bolt', 'rot']); x.items.breakdown(x.t); x.idle(); const b = x.items.breakdown(x.t), rot = b.parts.find((p) => p.debuff);
    // the fist is physical and the enemy has no armor, so Rot is worth something with the staff only. Under it the staff's hit is S x 2/3, without it S / 2 (S = 100.5), the fist's F.
    const S = 100.5, v = S * (2 / 3 - 1 / 2) / 2 / (S * 2 / 3); assert.equal(rot.debuff, '/abilities/rot');
    near(rot.steps[0], 7000 / 20 * v, 'an eighth of the 7000 dealt under it', 1e-6); near(b.total, 502.5, 'total', 1e-6); near(b.base + b.parts.reduce((a, p) => a + p.steps.reduce((c, y) => c + y, 0), 0), b.total, 'sum', 1e-6);
    assert.equal(x.told, 1); x.hit(50, '/abilities/rot'); x.hit(7000); near(x.items.breakdown(x.t).parts.find((p) => p.debuff).steps[0], 14000 / 20 * v, 'after more damage', 1e-6); assert.equal(x.told, 1, 'nothing is worked out again');
    // a swap is weighed with it on as well: penetration is not in this data, so accuracy, which it does not touch
    near(x.swap('sharp_ring').change, 2 / (1 + Math.pow(2, -1.4)) - 1);
    const y = play(['bolt']); y.items.breakdown(y.t); y.idle(); assert.ok(y.items.breakdown(y.t).parts.every((p) => !p.debuff), 'no longer equipped');
    // a fight sent again with Rot on the enemy: the enemy is taken without it where the hits were not under it
    const z = rig({ client: { ...CLIENT, abilityDetailMap: { ...CLIENT.abilityDetailMap, '/abilities/rot': ROT } }, abilities: ['bolt', 'rot'] }), f = hard()[0]; f.combatDetails.totalWaterResistance = 50; f.combatBuffMap = { r: { uniqueHrid: '/buff_uniques/rot', typeHrid: '/buff_types/water_resistance', ratioBoost: 0, flatBoost: -50, startTime: new Date(T0 - 1000).toISOString(), duration: 10e9 } };
    z.fight([f]); z.hit(700); z.pass(12000); z.hit(300); z.pass(8000); z.items.breakdown(z.t); z.idle(); near(z.items.breakdown(z.t).parts.find((p) => p.debuff).steps[0], 700 / 20 * v, 'sent again', 1e-6);
});
test('a coffee is named after the one drunk: plain, Super and Ultra share the id of their buff', () => {
    const drink = (r, f) => ({ consumableDetail: { buffs: [{ uniqueHrid: '/buff_uniques/magic_coffee', typeHrid: '/buff_types/magic_level', ratioBoost: r, flatBoost: f }] } }), client = { ...CLIENT, itemDetailMap: { ...CLIENT.itemDetailMap, '/items/magic_coffee': drink(0.08, 1), '/items/super_magic_coffee': drink(0.16, 2), '/items/ultra_magic_coffee': drink(0.22, 3) } };
    const named = (r, f, had, more = 0) => { const m = createStatModel(client), b = m.read({ combatConsumables: had && had.map((h) => ({ itemHrid: '/items/' + h, count: 3 })), combatDetails: { combatStats: { drinkConcentration: more } }, combatBuffMap: { k: { uniqueHrid: '/buff_uniques/magic_coffee', typeHrid: '/buff_types/magic_level', ratioBoost: r * (1 + more), flatBoost: f * (1 + more) } } }).buffs[0]; return b.item; };
    assert.equal(named(0.22, 3, ['ultra_magic_coffee']), '/items/ultra_magic_coffee'); assert.equal(named(0.16, 2, ['ultra_magic_coffee', 'super_magic_coffee'], 0.15), '/items/super_magic_coffee', 'of two, the one as strong'); assert.equal(named(0.22, 3, null), '/items/ultra_magic_coffee', 'none is known: by its strength'); assert.equal(named(0.5, 9, ['magic_coffee']), '/items/magic_coffee');
    const x = rig({ client }); x.fight(undefined, { buffs: [{ id: '/buff_uniques/magic_coffee', type: 'magic_level', r: 0.22, f: 3, drink: true }] }); x.hit(5000); x.pass(10000); x.items.breakdown(x.t); x.idle();
    assert.deepEqual(sourceLines(x.items.breakdown(x.t), [], {}).find((l) => l.kind === 'drink').list.map((l) => l.name), ['/items/ultra_magic_coffee']);
});
test('the sampled split gives the exact one: a product of five, each of the two numbers for itself', () => {
    let seed = 3; const by = [1.5, 1.2, 1.1, 2, 0.9], one = (on) => by.reduce((a, b, i) => a * (on[i] ? b : 1), 1), rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const s = createOrderSplit((on) => [one(on), 10 * one(on)], 5, { rand, even: true }), exact = attributeBonuses(one, by.map(String)); while (s.next() < 4000);
    exact.shapley.forEach((v, i) => { near(s.sums[i][0][0] / 4000, v, 'part ' + i, 0.01); near(s.sums[i][0][1], 10 * s.sums[i][0][0], 'the second number', 1e-6); });
    near(s.sums.reduce((a, x) => a + x[0][0], 0) / 4000, one([1, 1, 1, 1, 1]) - 1, 'they add up');
});
test('the worn gear follows the game: a swap by hash, gone at count 0, one item in a slot; nothing else is changed', () => {
    const it = (loc, hrid, count, level = 0) => ({ ...at(loc, hrid, level), count, hash: '7::/item_locations/' + loc + '::/items/' + hrid + '::' + level });
    const before = [it('two_hand', 'staff', 1), it('inventory', 'good_staff', 1), it('inventory', 'milk', 40)], copy = JSON.stringify(before);
    const after = applyItemUpdates(before, [it('two_hand', 'staff', 0), it('inventory', 'staff', 1), it('inventory', 'good_staff', 0), it('two_hand', 'good_staff', 1), it('inventory', 'milk', 41)]);
    assert.deepEqual(after.map((i) => [i.itemLocationHrid.split('/').pop(), i.itemHrid.split('/').pop(), i.count]).sort(), [['inventory', 'milk', 41], ['inventory', 'staff', 1], ['two_hand', 'good_staff', 1]]);
    assert.equal(JSON.stringify(before), copy);
    assert.deepEqual(applyItemUpdates([it('ring', 'haste_ring', 1)], [it('ring', 'fury_ring', 1)]).map((i) => i.itemHrid), ['/items/fury_ring'], 'the old one is not named');
    assert.deepEqual(applyItemUpdates([it('inventory', 'power_ring', 2, 1)], [it('inventory', 'power_ring', 1, 2)]).length, 2, 'two enhancements are two entries'); assert.deepEqual(applyItemUpdates(null, null), []);
});
test('the regeneration: a tick of 1200 x 2 % for one of 1000 x 1 %, split evenly over the ring and the boots; what adds nothing to it is no part', () => {
    const x = simple({ worn: [at('two_hand', 'staff'), at('ring', 'life_ring'), at('feet', 'moss_boots')] }); x.items.breakdown(x.t); x.idle(); const { regen } = x.items.breakdown(x.t);
    // HP: 10 with neither, 12 with the ring, 20 with the boots, 24 with both: (2 + 4) / 2 and (10 + 12) / 2. MP: 1000 x 1 % and 1000 x 1.5 %.
    near(regen.base[0], 10 / 24, 'base HP'); near(regen.base[1], 10 / 15, 'base MP'); assert.deepEqual(regen.parts.map((p) => p.item.slot), ['ring', 'feet']);
    near(regen.parts[0].of[0], 3 / 24, 'ring HP'); near(regen.parts[1].of[0], 11 / 24, 'boots HP'); near(regen.parts[0].of[1], 0, 'ring MP'); near(regen.parts[1].of[1], 5 / 15, 'boots MP');
});
test('a buff of the regeneration is a part of it and not of the damage', () => {
    const x = simple({}, undefined, { buffs: [{ id: '/buff_uniques/house_hp_regen', type: 'hp_regen', r: 1, f: 0 }] }); x.items.breakdown(x.t); x.idle(); const b = x.items.breakdown(x.t);
    assert.deepEqual(b.regen.parts.map((p) => p.buff.id), ['/buff_uniques/house_hp_regen']); near(b.regen.parts[0].of[0], 0.5, 'twice the share of it'); assert.ok(b.parts.every((p) => !p.buff));
});
test('with the lines off nothing is worked out until it is asked for', () => {
    const x = rig({ ahead: () => false }); x.fight(); x.hit(10050); x.pass(20000); x.fight(); x.idle(); assert.equal(x.told, undefined); assert.equal(x.items.breakdown(x.t).waits, true); x.idle(); assert.equal(x.told, 1); assert.ok(x.items.breakdown(x.t).total > 0);
    const y = rig(); y.fight(); y.hit(10050); y.pass(20000); y.fight(); y.idle(); assert.equal(y.told, 1, 'with them on, at the fight start');
});

test('the split a session keeps when it ends: that of the gear it was fought with, whatever is worn by then; brought to the damage it ended with', () => {
    const x = simple({ worn: [at('two_hand', 'staff'), at('ring', 'power_ring')] }); assert.equal(x.items.outgoing(x.t), null, 'not worked out yet'); x.items.breakdown(x.t); x.idle(); const b = x.items.breakdown(x.t);
    const out = x.items.outgoing(x.t); near(out.total, 502.5); near(out.base, b.base); assert.deepEqual(out.parts, b.parts);
    x.worn = [at('two_hand', 'good_staff')]; assert.equal(x.items.breakdown(x.t).waits, true); x.idle(); assert.deepEqual(x.items.breakdown(x.t).parts.map((p) => p.item.hrid), ['/items/good_staff']); assert.deepEqual(x.items.outgoing(x.t).parts, b.parts, 'after the split for the new gear');
    const kept = keptSplit(JSON.parse(JSON.stringify(out)), { rate: 1005, dealt: 100, own: 80 }); assert.equal(kept.total, 1005); near(kept.base + kept.parts.reduce((a, p) => a + p.steps.reduce((c, y) => c + y, 0), 0), 804, 'the own part of it'); assert.equal(keptSplit(null, {}), null);
});
test('what health and mana cost and save: the food eaten at the ask, the rest at the cheapest worn food of each kind; nothing without such a food or a price', () => {
    const food = (hp, mp) => ({ consumableDetail: { hitpointRestore: hp, manapointRestore: mp } }), items = { '/items/cake': food(100, 0), '/items/pie': food(300, 0), '/items/gum': food(0, 50), '/items/brew': food(0, 0), '/items/rare': food(900, 0) };
    const asks = { '/items/cake': 200, '/items/pie': 450, '/items/gum': 50, '/items/brew': 999 }, ask = (i) => asks[i] || null, feeds = (i) => items[i].consumableDetail.hitpointRestore + items[i].consumableDetail.manapointRestore > 0;
    const foods = foodPrices(['/items/cake', '/items/pie', '/items/gum', '/items/brew', '/items/rare', '/items/unknown'], items, ask); assert.deepEqual([foods.hp.item, foods.hp.each, foods.mp.item, foods.mp.each], ['/items/pie', 1.5, '/items/gum', 1]);
    const gain = [{ key: 'regen', hp: 2, mp: 1 }, { key: 'food:/items/cake', hp: 3, mp: 0 }, { key: 'lifeSteal', hp: 1, mp: 0 }, { key: '?', hp: 1, mp: 1 }], ate = [{ item: '/items/cake', n: 1, day: 10 }, { item: '/items/gum', n: 1, day: 4 }, { item: '/items/brew', n: 1, day: 3 }];
    const of = (f, a = ask) => Object.fromEntries(gainLines(gain, null, {}, { ate, foods: f, ask: a, feeds }).map((g) => [g.kind, g])), all = of(foods);
    near(all.regen.coin, (2 * 1.5 + 1) * 86400); near(all.heals.coin, 1.5 * 86400); assert.equal(all.lost.coin, undefined, 'of unknown origin'); near(all.food.coin, -(10 * 200 + 4 * 50)); assert.deepEqual(all.food.list.map((x) => [x.key, x.coin]), [['food:/items/cake', -2000], ['food:/items/gum', -200]], 'eaten with nothing gained: a line too; a drink with no HP or MP: none');
    const none = of(foodPrices([], items, ask)); assert.deepEqual([none.regen.coin, none.heals.coin], [undefined, undefined]); near(none.food.coin, -2200, 'what was eaten was still paid'); assert.equal(of(foodPrices(['/items/cake'], items, () => null), () => null).food.coin, undefined, 'no prices');
    near(of(foodPrices(['/items/gum'], items, ask)).regen.coin, 86400, 'the mana alone'); assert.ok(gainLines(gain, null, {}).every((g) => !('coin' in g)));
});

console.log(n + ' tests passed');
