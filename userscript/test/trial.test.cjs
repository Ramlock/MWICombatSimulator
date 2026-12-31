// Node test for the guild's combat Trial in userscript/mwics-exporter.user.js: what is counted of it (createTrial), and that nothing of it reaches the normal
// fights' recording, sending, damage session or notices. How it looks: the "Trial" tests of damage-panel-page.test.mjs. The messages are made up after the game's client code; no real
// Trial was recorded yet.
// Run: node userscript/test/trial.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'mwics-exporter.user.js'), 'utf8');
const mod = { exports: {} };
vm.runInNewContext(SRC, { module: mod, console });
const { createTrial, leadColors, TRIAL_TYPES, PANEL, PANEL_LABELS } = mod.exports;
const plain = (x) => JSON.parse(JSON.stringify(x));

const BIG = 1e12, T0 = 1700000000000;
const unit = (o) => ({ currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatDetails: { combatStats: {} }, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
const start = (tier, ids, o) => ({ type: 'new_guild_battle', battleId: 7, wave: 1, combatStartTime: 'trial', tier, players: ids.map((c) => unit({ character: { id: c, name: 'M' + c } })), monsters: [{ ...unit({ currentHitpoints: BIG, maxHitpoints: BIG }), hrid: '/monsters/badger' }], ...o });

function rig(self = 1) {
    const trial = createTrial({ clientData: () => null }), s = { t: T0, tier: 0, hp: BIG, dmg: 0, atk: {} };
    trial.setSelf(self);
    return {
        trial, s,
        start: (tier, ids, o) => { Object.assign(s, { tier, hp: BIG, dmg: 0, atk: {} }); trial.handle(start(tier, ids, o), s.t); },
        hit: (slot, d, o) => { s.t += 1000; s.hp -= d; s.atk[slot] = (s.atk[slot] || 0) + 1; trial.handle({ type: 'guild_battle_updated', tier: s.tier, pMap: { [slot]: { atkCounter: s.atk[slot], isAutoAtk: true } }, mMap: { 0: { cHP: s.hp, dmgCounter: ++s.dmg } }, ...o }, s.t); },
        end: () => trial.handle({ type: 'end_guild_battle' }, s.t),
        view: (span, id) => { const v = trial.view(span, trial.now(s.t), id); return v && plain(v); },
        dealt: (span) => { const v = trial.view(span, trial.now(s.t)); return v && plain(v.rows.map((r) => r.dealt)); },
    };
}

let n = 0;
async function test(name, fn) { await fn(); n++; console.log('ok - ' + name); }

(async () => {
await test('damage per player and per ability, for the tier and for the whole Trial', () => {
    const x = rig();
    assert.equal(x.trial.seen(), false); assert.equal(x.view('fight'), null);
    x.start(1, [1, 2, 3]); assert.equal(x.trial.seen(), true);
    x.hit(0, 100); x.hit(1, 40); x.trial.handle({ type: 'guild_battle_updated', tier: 1, pMap: { 2: { abilityHrid: '/abilities/smack', isAutoAtk: false } }, mMap: {} }, x.s.t); x.hit(2, 60); x.hit(2, 5);
    assert.deepEqual(x.dealt('fight'), [100, 40, 65]);
    const v = x.view('fight', '3');
    assert.deepEqual(v.rows.map((r) => r.name), ['M1', 'M2', 'M3']); assert.equal(v.ms, 4000); assert.equal(v.rows[0].rate, 25);
    assert.deepEqual(v.detail.by.map((b) => [b.key, b.dealt]), [['/abilities/smack', 60], ['auto', 5]]);
    assert.deepEqual(v.detail.foes.map((f) => f.key), ['/monsters/badger']);
    assert.equal(v.credit, false); assert.ok(v.rows.every((r) => !r.pieces.length && r.gave === 0), 'what buffs gave is left out');
    x.s.t += 2000; x.start(2, [1, 2, 3]); x.hit(0, 7); x.s.t += 3000;
    assert.deepEqual(x.dealt('fight'), [7, 0, 0]); assert.deepEqual(x.dealt('session'), [107, 40, 65]); assert.equal(x.view('session').fights, 2);
});

await test('several waves of one tier, and a tier sent again after a reconnect, are one tier', () => {
    const x = rig();
    x.start(4, [1, 2]); x.hit(0, 10); x.start(4, [1, 2], { battleId: 8, wave: 2, monsters: [{ ...unit({ currentHitpoints: BIG, maxHitpoints: BIG }), hrid: '/monsters/hedgehog' }] }); x.hit(0, 20);
    assert.deepEqual(x.dealt('fight'), [30, 0]); assert.deepEqual(Object.fromEntries(x.view('fight', '1').detail.foes.map((f) => [f.key, f.dealt])), { '/monsters/hedgehog': 20, '/monsters/badger': 10 });
    x.trial.handle({ type: 'init_character_data', character: { id: 1 } }, x.s.t); x.hit(0, 500);
    assert.deepEqual(x.dealt('fight'), [30, 0], 'after a reconnect nothing counts until the battle is sent again');
    x.start(4, [1, 2], { battleId: 8, wave: 2 }); x.hit(1, 3);
    assert.deepEqual(x.dealt('fight'), [30, 3]); assert.equal(x.view('session').fights, 1);
});

await test('an update of another tier, or one with no battle start before it, is dropped', () => {
    const x = rig();
    x.s.tier = 2; x.hit(0, 50); assert.equal(x.view('fight'), null); assert.equal(x.trial.seen(), false);
    x.start(3, [1, 2]); x.hit(0, 50, { tier: 2 }); assert.deepEqual(x.dealt('fight'), [0, 0]);
    x.start(3, [1, 2]); x.hit(0, 9, { tier: undefined }); assert.deepEqual(x.dealt('fight'), [9, 0], 'one that names no tier counts, as in the client');
});

await test('the end stops the clock and keeps the figures; a lower tier, or a long silence, is a new Trial; another character starts empty', () => {
    const x = rig();
    x.start(1, [1, 2]); x.hit(0, 100); x.end(); x.s.t += 3600000;
    assert.equal(x.view('fight').ms, 1000); assert.equal(x.trial.ticking(x.s.t), false); assert.deepEqual(x.dealt('session'), [100, 0]);
    x.start(2, [1, 2]); x.hit(0, 5); x.s.t += 3000; assert.deepEqual(x.dealt('session'), [105, 0], 'the next tier goes on after an end');
    x.start(1, [1, 2]); x.hit(1, 8); x.s.t += 3000; assert.deepEqual(x.dealt('session'), [0, 8], 'a lower tier');
    x.s.t += 13 * 3600000; x.start(1, [1, 2]); x.hit(1, 2); x.s.t += 3000; assert.deepEqual(x.dealt('session'), [0, 2], 'a week later, the same tier');
    x.trial.setSelf(1); assert.equal(x.trial.seen(), true); x.trial.setSelf(2); assert.equal(x.trial.seen(), false); assert.equal(x.view('fight'), null);
});

await test('several players acting in one message: the damage is "Not attributed", never guessed', () => {
    const x = rig(); x.start(1, [1, 2, 3]);
    x.trial.handle({ type: 'guild_battle_updated', tier: 1, pMap: { 0: { atkCounter: 1, isAutoAtk: true }, 1: { atkCounter: 1, isAutoAtk: true } }, mMap: { 0: { cHP: BIG - 70, dmgCounter: 2 } } }, x.s.t + 1000);
    const v = x.view('fight'); assert.equal(v.other, 70); assert.deepEqual(v.rows.map((r) => r.dealt), [0, 0, 0]);
});

await test('an error costs the rest of its battle, not the next one', () => {
    const x = rig(); x.start(1, [1, 2]); x.hit(0, 10);
    assert.throws(() => x.trial.handle({ type: 'guild_battle_updated', tier: 1, pMap: { 0: null }, mMap: {} }, x.s.t));
    x.hit(0, 10); assert.deepEqual(x.dealt('session'), [10, 0]);
    x.start(2, [1, 2]); x.hit(0, 4); x.s.t += 3000; assert.deepEqual(x.dealt('session'), [14, 0]);
});

await test('nothing is kept of the fights that were read, however many', () => {
    const x = rig(); for (let i = 1; i <= 30; i++) { x.start(i, [1, 2]); x.hit(0, 1); }
    assert.deepEqual(x.dealt('session'), [30, 0]); assert.ok(x.view('session').line.points.length <= PANEL.POINTS);
});

await test('colours in a crowd: your own is the first, the rest go to those with the most damage, who keep theirs while they stay', () => {
    const rows = (d) => d.map((dealt, slot) => ({ slot, dealt, name: 'M' + slot }));
    assert.equal(leadColors(rows([1, 2, 3, 4, 5]), 0, null), null);
    const a = leadColors(rows([1, 90, 80, 70, 60, 50, 40]), 0, null); assert.deepEqual(plain([...a]), [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]]);
    const b = leadColors(rows([1, 90, 80, 10, 60, 95, 40]), 0, a); assert.deepEqual(plain([...b].sort((p, q) => p[0] - q[0])), [[0, 0], [1, 1], [2, 2], [4, 4], [5, 3]], 'the newcomer gets the freed colour');
    assert.equal(leadColors(rows([1, 90, 80, 70, 60, 50, 40]), -1, null).size, 5);
});

await test('every word of the panel is there in each language', () => {
    for (const [lang, L] of Object.entries(PANEL_LABELS)) assert.deepEqual(Object.keys(L).sort(), Object.keys(PANEL_LABELS.en).sort(), lang);
});

// ---- the whole script ----
const clock = { t: T0 };
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
function boot(src = SRC) {
    class ME { constructor(d, url) { this._d = d; this.currentTarget = { url }; } get data() { return this._d; } }
    const store = { mwicsHelperToken: 'x' }, sent = [], toasts = [], errors = [], intervals = [], commands = {}, clip = [], timers = [];
    const el = () => ({ style: {}, remove() {}, appendChild() {}, addEventListener() {}, set textContent(v) { toasts.push(v); } });
    vm.runInNewContext(src, {
        console: { ...console, error: (...a) => errors.push(a.map(String).join(' ')) }, setInterval: (fn) => { intervals.push(fn); return 1; }, clearInterval() {}, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, JSON, Date: FakeDate, WeakSet, Object, Promise, Math, Set, Map, Array, String, Number, Error, RegExp, Blob: class {}, Element: class { attachShadow() {} },
        unsafeWindow: { MessageEvent: ME, addEventListener() {}, removeEventListener() {}, prompt: () => null },
        document: { documentElement: { lang: 'en' }, body: { appendChild() {} }, createElement: el, createTextNode: (text) => ({ text }), addEventListener() {}, removeEventListener() {}, getElementById: () => null, querySelector: () => null, visibilityState: 'visible' },
        GM_registerMenuCommand: (k, f) => { commands[k] = f; }, GM_setClipboard: (t) => clip.push(t), GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; },
        GM_xmlhttpRequest: (o) => { if (o.method === 'POST') sent.push(o.data); const n = o.data ? JSON.parse(o.data).records.length : 0; Promise.resolve().then(() => o.onload(o.method === 'POST' ? { status: 200, responseText: JSON.stringify({ accepted: n, duplicate: 0, rejected: 0 }) } : { status: 403, responseText: '' })); },
    });
    return { store, sent, toasts, errors, look: () => intervals[0](), commands, clip, timers, send: (m) => { const raw = JSON.stringify(m); assert.equal(new ME(raw, 'wss://api.milkywayidle.com/ws?characterId=1').data, raw, 'the page gets the message unchanged'); } };
}
// The same normal messages at the same times, with a Trial's messages between them or without. A silence of 11 minutes at the end, in which only the Trial goes on.
async function play(withTrial, src) {
    clock.t = T0; const b = boot(src), guild = Array.from({ length: 20 }, (_, i) => i + 1); let hp = BIG, dmg = 0, atk = 0, tier = 0;
    const trialStep = (m) => { if (withTrial) b.send(m); };
    const trialHit = () => { trialStep({ type: 'guild_battle_updated', tier, pMap: { 0: { atkCounter: ++atk, isAutoAtk: true, cHP: 500 } }, mMap: { 0: { cHP: (hp -= 777), dmgCounter: ++dmg } } }); trialStep({ type: 'battle_consumable_ability_updated', isGuildBattle: true, consumable: null }); };
    b.send({ type: 'init_character_data', character: { id: 1, name: 'M1' }, characterActions: [{ id: 5, actionHrid: '/actions/combat/zone', ordinal: 1, isDone: false }], characterItems: [] });
    for (let f = 1; f <= 30; f++) {
        clock.t += 3000;
        if (f % 7 === 2) { tier++; hp = BIG; dmg = atk = 0; trialStep(start(tier, guild)); }
        b.send({ type: 'new_battle', battleId: f, combatStartTime: 'run', players: [1, 2, 3].map((c) => unit({ character: { id: c, name: 'M' + c }, totalLootMap: { a: { itemHrid: '/items/coin', count: f * 10 * c } } })), monsters: [{ ...unit({ currentHitpoints: 5000, maxHitpoints: 5000 }), hrid: '/monsters/m' }] });
        for (let s = 1; s <= 10; s++) { clock.t += 400; trialHit(); b.send({ type: 'battle_updated', battleId: f, pMap: { [s % 3]: { atkCounter: Math.ceil(s / 3) + (s % 3 ? 0 : 0), isAutoAtk: true } }, mMap: { 0: { cHP: 5000 - s * 100, dmgCounter: s } } }); trialHit(); }
        if (f === 20) trialStep({ type: 'guild_battle_updated', tier, pMap: { 0: null }, mMap: {} }); // one that cannot be read
        if (f === 29) trialStep({ type: 'end_guild_battle' });
    }
    if (withTrial) { hp = BIG; dmg = atk = 0; b.send(start(++tier, guild)); }
    for (let i = 0; i < 23; i++) { clock.t += 30000; trialHit(); b.look(); }
    b.commands['Copy combat recording (clipboard)']();
    for (let i = 0; i < 6; i++) { for (const t of b.timers.splice(0)) if (t.ms !== PANEL.REDRAW_MS && t.ms > 600) t.fn(); await new Promise((r) => setImmediate(r)); }
    return b;
}

await test('a Trial between the messages of normal fights changes nothing of them: recording, session, what is sent, notices', async () => {
    const without = await play(false), with_ = await play(true);
    assert.ok(JSON.parse(without.clip[0]).encounters.length === 29 && Object.keys(without.store).some((k) => k.startsWith('mwicsDamageSession')) && without.sent.length > 0, 'the comparison has a recording, a session and rows sent');
    assert.ok(without.toasts.some((t) => /has sent nothing/.test(t)), 'and the notice of a silent connection');
    assert.equal(with_.clip[0], without.clip[0]); assert.deepEqual(with_.store, without.store); assert.deepEqual(with_.sent, without.sent);
    assert.ok(with_.toasts.some((t) => /has sent nothing/.test(t)), 'the Trial does not hide it');
    assert.equal(with_.errors.filter((e) => /could not read the Trial/.test(e)).length, 1); assert.deepEqual(with_.errors.filter((e) => !/could not read the Trial/.test(e)), without.errors);
    // the check itself: with the Trial's messages read into the page's own recorder, it fails
    const bad = SRC.replace("if (trial) readTrial(JSON.parse(message), socket.url);", "{ const o = JSON.parse(message); recorder.handle({ ...o, type: o.type === 'new_guild_battle' ? 'new_battle' : 'battle_updated', battleId: recorder.state.cur ? recorder.state.cur.battleId : 0 }, Date.now()); }");
    assert.notEqual(bad, SRC); assert.notEqual((await play(true, bad)).clip[0], without.clip[0]);
});

assert.deepEqual(plain(TRIAL_TYPES), ['new_guild_battle', 'guild_battle_updated', 'end_guild_battle']);
console.log(n + ' tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
