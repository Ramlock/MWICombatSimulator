// Node test: the own setup in "Import party from game" and in the recorded windows follows the game's own messages (userscript/mwics-exporter.user.js).
// Run: node userscript/test/live-setup.test.cjs
// All messages, names and figures are invented; the fields are those the game's public client reads.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'mwics-exporter.user.js'), 'utf8');
const C = '/action_types/combat';

// A game tab on a clock of its own: send(message), pass(ms) runs the page's timers that fall due, group() is the snapshot the simulator page reads.
function boot(store = {}) {
    const clock = { t: Date.UTC(2026, 0, 1) };
    class Clock extends Date { constructor(...a) { super(...(a.length ? a : [clock.t])); } static now() { return clock.t; } }
    class ME { constructor(d) { this._d = d; this.currentTarget = { url: 'wss://api.milkywayidle.com/ws' }; } get data() { return this._d; } }
    let timers = [];
    const listeners = {}, listen = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); }, reqs = [], errors = [], commands = {}, clip = [], writes = [];
    const el = () => ({ style: {}, remove() {}, appendChild() {}, addEventListener() {}, click() {} });
    vm.runInNewContext(SRC, {
        console: { ...console, error: (...a) => errors.push(a), debug() {}, warn() {} }, setTimeout: (fn, ms) => { timers.push({ fn, at: clock.t + (ms || 0) }); return timers.length; }, setInterval: () => 1, clearInterval() {}, Date: Clock, URL,
        unsafeWindow: { MessageEvent: ME, addEventListener: listen },
        document: { documentElement: { lang: 'en' }, body: { appendChild() {} }, createElement: el, createTextNode: (text) => ({ text }), addEventListener: listen, getElementById: () => null, querySelector: () => null, visibilityState: 'visible' },
        GM_registerMenuCommand: (n, f) => { commands[n] = f; }, GM_setClipboard: (t) => clip.push(t), GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; if (k === 'mwicsGroupSnapshot') writes.push(JSON.parse(v).group); },
        GM_xmlhttpRequest: (o) => { if (o.method !== 'POST') return; const sent = JSON.parse(o.data).records; reqs.push(...sent); Promise.resolve().then(() => o.onload({ status: 200, responseText: JSON.stringify({ accepted: sent.length, duplicate: 0, rejected: 0 }) })); },
    });
    const send = (msg) => { const text = JSON.stringify(msg); assert.equal(new ME(text).data, text, 'the page gets its message unchanged'); };
    const pass = (ms) => { const end = clock.t + ms; for (;;) { const due = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; timers = timers.filter((x) => x !== due); clock.t = Math.max(clock.t, due.at); due.fn(); } clock.t = end; };
    const group = () => (store.mwicsGroupSnapshot ? JSON.parse(store.mwicsGroupSnapshot).group : null);
    return { store, send, pass, group, me: () => group()[1], reqs, errors, commands, clip, writes, fire: (ev) => { for (const fn of listeners[ev] || []) fn({}); } };
}

const trigger = (value) => [{ dependencyHrid: '/combat_trigger_dependencies/self', conditionHrid: '/combat_trigger_conditions/current_mp', comparatorHrid: '/combat_trigger_comparators/greater_than_equal', value }];
const ability = (name, level, slotNumber, experience = 0) => ({ abilityHrid: '/abilities/' + name, level, slotNumber, experience });
const slots = (...names) => ({ [C]: names.map((x) => x && { itemHrid: '/items/' + x }) });
const item = (loc, name, count = 1) => ({ itemLocationHrid: '/item_locations/' + loc, itemHrid: '/items/' + name, enhancementLevel: 0, count });
const tal = (id, slotIndex, grade) => ({ id, talismanTypeHrid: '/talisman_types/combat', slotIndex, modifiers: [{ hrid: '/talisman_modifiers/armor', grade }] });
const ZONE = { id: 9, partyID: 0, ordinal: 1, actionHrid: '/actions/combat/zone_a', difficultyTier: 0, isDone: false };
const INIT = () => ({
    type: 'init_character_data', character: { id: 1, name: 'Zed' }, characterActions: [ZONE], partyInfo: null,
    characterSkills: [{ skillHrid: '/skills/magic', level: 50 }], characterItems: [item('main_hand', 'old_wand')], characterTalismans: [tal(1, 1, 2)],
    combatUnit: { combatAbilities: [{ abilityHrid: '/abilities/alpha', level: 10 }, { abilityHrid: '/abilities/beta', level: 20 }], combatDetails: { combatStats: { talismanPower: 0.1 } } },
    characterAbilities: [ability('alpha', 10, 2), ability('beta', 20, 3), ability('gamma', 30, 0)],
    abilityCombatTriggersMap: { '/abilities/alpha': trigger(300) }, consumableCombatTriggersMap: { '/items/bun': trigger(100) },
    actionTypeFoodSlotsMap: slots('bun', null, null), actionTypeDrinkSlotsMap: slots('tea', null, null),
    characterHouseRoomMap: { '/house_rooms/library': { houseRoomHrid: '/house_rooms/library', level: 2 } },
    characterAchievements: [{ achievementHrid: '/achievements/one', isCompleted: true, progress: 1 }, { achievementHrid: '/achievements/two', isCompleted: false, progress: 1 }],
    characterGuildBuffMap: { '/guild_buffs/force_combat': { level: 5 } }, guildBuildingLevelMap: { '/guild_shrines/force': 3 },
});
const unit = (o) => ({ currentHitpoints: 100, maxHitpoints: 100, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatDetails: { combatStats: {} }, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
const NB = (id, start = 'run1') => ({ type: 'new_battle', battleId: id, combatStartTime: start, players: [unit({ character: { id: 1, name: 'Zed' } })], monsters: [{ ...unit({}), hrid: '/monsters/m' }] });
const KILL = (id) => ({ type: 'battle_updated', battleId: id, pMap: {}, mMap: { 0: { cHP: 0, mHP: 100, cMP: 0, mMP: 0, atkCounter: 0, dmgCounter: 1, critCounter: 0 } } });
const names = (list) => list.map((a) => a.abilityHrid.split('/').pop()).filter(Boolean);

let n = 0;
async function test(name, fn) { await fn(); n++; console.log('ok - ' + name); }

// [what changes, the message, what the slot of the snapshot then shows, expected before, expected after]
const CHANGES = [
    ['an ability\'s trigger', { type: 'combat_triggers_updated', combatTriggerTypeHrid: '/combat_trigger_types/ability', itemHrid: '', abilityHrid: '/abilities/alpha', combatTriggers: trigger(400) }, (p) => p.triggerMap['/abilities/alpha'][0].value, 300, 400],
    ['a food\'s trigger', { type: 'combat_triggers_updated', combatTriggerTypeHrid: '/combat_trigger_types/consumable', itemHrid: '/items/bun', abilityHrid: '', combatTriggers: trigger(150) }, (p) => p.triggerMap['/items/bun'][0].value, 100, 150],
    ['a trigger taken off (the game may send null for an empty list)', { type: 'combat_triggers_updated', combatTriggerTypeHrid: '/combat_trigger_types/ability', abilityHrid: '/abilities/alpha', combatTriggers: null }, (p) => p.triggerMap['/abilities/alpha'].length, 1, 0],
    ['all triggers', { type: 'all_combat_triggers_updated', abilityCombatTriggersMap: { '/abilities/beta': trigger(7) }, consumableCombatTriggersMap: { '/items/pie': trigger(8) } }, (p) => Object.entries(p.triggerMap).map(([k, v]) => k + v[0].value), ['/abilities/alpha300', '/items/bun100'], ['/abilities/beta7', '/items/pie8']],
    ['food and drinks', { type: 'action_type_consumable_slots_updated', actionTypeFoodSlotsMap: slots('pie', 'bun', null), actionTypeDrinkSlotsMap: slots(null, 'milk', null) }, (p) => [...p.food[C], ...p.drinks[C]].map((x) => x.itemHrid.replace('/items/', '')), ['bun', '', '', 'tea', '', ''], ['pie', 'bun', '', '', 'milk', '']],
    ['an ability put in another\'s slot', { type: 'abilities_updated', endCharacterAbilities: [ability('alpha', 10, 0), ability('gamma', 30, 2)] }, (p) => names(p.abilities), ['alpha', 'beta'], ['gamma', 'beta']],
    ['a new level of an equipped ability, after a fight', { type: 'action_completed', endCharacterAction: ZONE, endCharacterAbilities: [ability('beta', 21, 3, 5)] }, (p) => p.abilities[2].level, 20, 21],
    ['a new ability learned', { type: 'abilities_updated', endCharacterAbilities: [ability('delta', 1, 0)] }, (p) => p.learnedAbilities.length, 3, 4],
    ['the abilities of the combat stats', { type: 'character_stats_updated', combatUnit: { combatAbilities: [{ abilityHrid: '/abilities/gamma', level: 31 }], combatDetails: { combatStats: {} } } }, (p) => names(p.abilities), ['alpha', 'beta'], ['gamma']],
    ['the talisman power', { type: 'character_stats_updated', combatUnit: { combatAbilities: [], combatDetails: { combatStats: { talismanPower: 0.4 } } } }, (p) => p.talismans.power, 0.1, 0.4],
    ['a talisman', { type: 'talismans_updated', endCharacterTalismans: [tal(1, 0, 2), tal(2, 1, 5)] }, (p) => p.talismans.lines.map((l) => l.grade), [2], [5]],
    ['a house room', { type: 'house_rooms_updated', characterHouseRoomMap: { '/house_rooms/library': { houseRoomHrid: '/house_rooms/library', level: 3 } } }, (p) => p.houseRooms['/house_rooms/library'], 2, 3],
    ['an achievement', { type: 'achievements_updated', achievements: [{ achievementHrid: '/achievements/two', isCompleted: true, progress: 5 }] }, (p) => p.achievements, { '/achievements/one': true, '/achievements/two': false }, { '/achievements/one': true, '/achievements/two': true }],
    ['the guild\'s shrine', { type: 'guild_updated', guild: { id: 4 }, guildBuildingLevelMap: { '/guild_shrines/force': 4 } }, (p) => [p.guildCombatBuffLevels.force, p.guildShrineLevels.force], [3, 3], [4, 4]],
    ['the own guild buff', { type: 'guild_buffs_updated', characterGuildBuffMap: { '/guild_buffs/force_combat': { level: 1 } } }, (p) => p.guildCombatBuffLevels.force, 3, 1],
    ['the worn gear', { type: 'items_updated', endCharacterItems: [item('main_hand', 'new_wand')] }, (p) => p.player.equipment.map((i) => i.itemHrid), ['/items/old_wand'], ['/items/new_wand']],
    ['the name', { type: 'character_updated', character: { id: 1, name: 'Zod' } }, (p) => p.name, 'Zed', 'Zod'],
];
(async () => {
for (const recorder of [true, false]) await test('each change in the game reaches the import with no reload' + (recorder ? '' : ', with the recorder off too'), () => {
    for (const [what, msg, read, before, after] of CHANGES) {
        const b = boot({ mwicsRecorderToggles: JSON.stringify({ recorder }) });
        b.send(INIT());
        assert.deepEqual(read(b.me()), before, what + ', before');
        b.pass(60000); b.send(msg); b.pass(300);
        assert.deepEqual(read(b.me()), after, what);
        assert.deepEqual(b.errors, [], what);
        assert.equal(b.reqs.length, 0);
    }
});

await test('what changes nothing in the export writes no snapshot', () => {
    const b = boot(); b.send(INIT()); const were = b.writes.length;
    for (const msg of [
        { type: 'action_completed', endCharacterAction: ZONE, endCharacterAbilities: [ability('beta', 20, 3, 900)] },
        { type: 'achievements_updated', achievements: [{ achievementHrid: '/achievements/two', isCompleted: false, progress: 4 }] },
        { type: 'guild_updated', guild: { id: 4, level: 8 }, guildBuildingLevelMap: { '/guild_shrines/force': 3 } },
        { type: 'character_updated', character: { id: 1, name: 'Zed' } },
        { type: 'house_rooms_updated' }, { type: 'combat_triggers_updated' }, { type: 'character_stats_updated' }, { type: 'abilities_updated' },
    ]) { b.send(msg); b.pass(5000); }
    assert.equal(b.writes.length, were); assert.deepEqual(b.errors, []);
});

await test('a page whose script started late: no crash, and no export half filled', () => {
    const b = boot();
    for (const [, msg] of CHANGES) { b.send(msg); b.pass(500); }
    b.send(NB(1)); b.send(CHANGES[0][1]); b.send(NB(2)); b.pass(5000);
    assert.equal(b.group(), null); assert.deepEqual(b.errors, []);
    b.send(INIT()); // the socket connects again
    assert.equal(b.me().triggerMap['/abilities/alpha'][0].value, 300, 'whole, from the game\'s own data');
});

await test('a loadout sent in several messages is never read half old and half new', () => {
    const b = boot(); b.send(INIT()); b.pass(60000); b.writes.length = 0;
    const parts = [CHANGES.find((c) => c[0] === 'the worn gear')[1], CHANGES.find((c) => c[0] === 'food and drinks')[1], CHANGES.find((c) => c[0] === 'an ability put in another\'s slot')[1], CHANGES.find((c) => c[0] === 'all triggers')[1]];
    for (const p of parts) { b.send(p); b.send({ type: 'actions_updated', endCharacterActions: [ZONE] }); b.pass(100); }
    assert.equal(b.writes.length, 0, 'nothing in between, whatever else publishes');
    b.pass(600);
    assert.equal(b.writes.length, 1);
    const p = b.me();
    assert.deepEqual([p.player.equipment[0].itemHrid, p.food[C][0].itemHrid, names(p.abilities), Object.keys(p.triggerMap)], ['/items/new_wand', '/items/pie', ['gamma', 'beta'], ['/abilities/beta', '/items/pie']]);
    // changes that never stop coming do not hold it for ever
    b.writes.length = 0;
    for (let i = 0; i < 25; i++) { b.send({ ...CHANGES[0][1], combatTriggers: trigger(i) }); b.pass(100); }
    assert.ok(b.writes.length >= 1);
});

// The windows and fights the helper gets, the last copy of each: window -> [the trigger in its setup, its fights].
async function recorded(b) {
    for (let i = 0; i < 5; i++) { b.fire('pagehide'); await new Promise((r) => setImmediate(r)); }
    const last = new Map(b.reqs.map((r) => [r.type + ':' + r.data.startedAt, r]));
    const of = (type) => [...last.values()].filter((r) => r.type === type).map((r) => r.data).sort((x, y) => x.startedAt - y.startedAt);
    return { windows: of('window'), fights: of('encounter') };
}
const HELPER = () => ({ mwicsHelperToken: 'invented', mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: true }) });
const fight = (b, id, start) => { b.send(NB(id, start)); b.pass(5000); b.send(KILL(id)); b.pass(1000); };

await test('the Coin held is in the import as it is now, never in the copied party text nor in a recorded window', async () => {
    const b = boot(HELPER()), coin = (count) => item('inventory', 'coin', count), init = INIT(); init.characterItems.push(coin(1000));
    b.send(init); assert.equal(b.me().coin, 1000);
    b.pass(60000); b.send({ type: 'items_updated', endCharacterItems: [coin(2500)] }); b.pass(600);
    assert.equal(b.me().coin, 2500, 'a change of Coin alone');
    b.writes.length = 0; b.send({ type: 'items_updated', endCharacterItems: [coin(2500), item('inventory', 'milk', 3)] }); b.pass(600);
    assert.equal(b.writes.length, 0, 'other items with the same Coin write nothing');
    b.send({ type: 'action_completed', endCharacterAction: ZONE, endCharacterItems: [coin(0)] }); b.pass(600);
    assert.equal(b.me().coin, 0);
    b.send({ type: 'items_updated', endCharacterItems: [coin(4321)] }); b.pass(600); fight(b, 1); b.send(NB(2)); b.pass(600);
    b.commands['Copy group export (party, for Group Combat import)']();
    assert.ok(!/"coin"|4321/.test(b.clip[0]), 'the copied text');
    const { windows } = await recorded(b);
    assert.ok(windows.length > 0 && windows.every((w) => w.group && !/"coin"|4321/.test(JSON.stringify(w.group))), 'the recorded window');
    b.store.mwicsExporterToggles = JSON.stringify({ coin: false }); b.send(INIT());
    assert.ok(!('coin' in b.me()), 'Liquid Coin switched off');
});

await test('a trigger changed between two runs: each window keeps the setup it was fought with, a profile opened in between too', async () => {
    const b = boot(HELPER()); b.send(INIT());
    fight(b, 1); b.send(NB(2)); b.pass(3000);
    b.send({ type: 'actions_updated', endCharacterActions: [{ ...ZONE, isDone: true }] }); b.pass(1000); // stopped in fight 2
    b.send(CHANGES[0][1]); b.pass(1000);
    b.send({ type: 'profile_shared', profile: { sharableCharacter: { id: 77, name: 'Other' }, characterSkills: [] } }); b.pass(1000);
    b.send({ type: 'actions_updated', endCharacterActions: [{ ...ZONE, id: 10 }] });
    fight(b, 3, 'run2'); b.send(NB(4, 'run2')); b.pass(1000);
    const { windows, fights } = await recorded(b);
    assert.deepEqual(windows.map((w) => w.group.export[1].triggerMap['/abilities/alpha'][0].value), [300, 400]);
    assert.ok(fights.length >= 3 && fights.every((f) => !f.mixed), 'a change after combat was stopped is in no fight');
    assert.deepEqual(b.errors, []);
});

await test('a house room built during a fight: that fight is marked mixed, and the next one opens a window with the new setup', async () => {
    const b = boot(HELPER()); b.send(INIT());
    fight(b, 1); b.send(NB(2)); b.pass(2000);
    b.send(CHANGES.find((c) => c[0] === 'a house room')[1]); b.pass(1000); b.send(KILL(2)); b.pass(1000);
    fight(b, 3); fight(b, 4); b.send(NB(5)); b.pass(1000);
    const { windows, fights } = await recorded(b), start = (id) => fights.find((f) => f.battleId === id).startedAt;
    assert.deepEqual(windows.map((w) => w.group.export[1].houseRooms['/house_rooms/library']), [2, 3]);
    assert.equal(windows[1].startedAt, start(3));
    assert.deepEqual(fights.filter((f) => f.mixed).map((f) => f.battleId), [2]);
    assert.deepEqual(b.errors, []);
});

await test('a change between two fights of one run marks no fight; the same setup sent again opens no window', async () => {
    const b = boot(HELPER()); b.send(INIT());
    fight(b, 1); b.send(CHANGES.find((c) => c[0] === 'an achievement')[1]); b.pass(500);
    fight(b, 2); b.send(INIT_AGAIN()); b.send({ type: 'house_rooms_updated', characterHouseRoomMap: INIT().characterHouseRoomMap }); b.pass(500);
    fight(b, 3); b.send(NB(4)); b.pass(1000);
    const { windows, fights } = await recorded(b);
    assert.equal(windows.length, 2); assert.ok(fights.every((f) => !f.mixed));
});
// The character data sent again after a reconnect: the same setup, its lists in another order.
function INIT_AGAIN() { const o = INIT(); o.characterAchievements[1].isCompleted = true; o.characterAchievements.reverse(); return o; }

console.log(n + ' tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
