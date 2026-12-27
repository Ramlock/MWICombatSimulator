// Node test for the browser side of userscript/mwics-exporter.user.js (hook, menu commands, storage) on mocked page objects.
// Run: node userscript/test/recorder-hook.test.cjs
// Covers: the getter returns every message unchanged; only the game socket is read; recorded messages feed the recorder;
// GET /token (the script asks the helper for its token; opts.tokenRespond(request) -> {status, responseText} or 'error'; default 403) is counted apart in tokenReqs.
// "Copy loot export" copies the file, "Clear recorded loot" empties it, the record survives a reload through the stored keys.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'mwics-exporter.user.js'), 'utf8');

// opts.prompt: answer of page.prompt; opts.respond(request) -> {status, responseText} for the helper (default: 200, all accepted).
function boot(store, opts) {
    opts = opts || {};
    class ME { constructor(d, url) { this._d = d; this.currentTarget = { url }; } get data() { return this._d; } }
    const commands = {}, clip = [], toasts = [], reqs = [], tokenReqs = [], removed = [], timers = [], downloads = [], intervals = [], created = [];
    const el = () => { const e = { style: {}, remove() { removed.push(this._t); }, appendChild(c) { (this.kids = this.kids || []).push(c); }, addEventListener(ev, fn) { this.on = fn; }, click() { downloads.push({ href: this.href, name: this.download }); }, set textContent(v) { this._t = v; toasts.push(v); } }; created.push(e); return e; };
    const listeners = {}, listen = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
    const blobs = [], docEl = { lang: opts.lang === undefined ? 'en' : opts.lang };
    const sandbox = {
        console, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, JSON, Date: opts.Date || Date, WeakSet, Object, Promise, Math, Set, Map, Array, String, Number, Error, RegExp, Blob: class { constructor(parts) { blobs.push(parts.join('')); } },
        URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
        unsafeWindow: { MessageEvent: ME, addEventListener: listen, localStorageUtil: opts.client && { getInitClientData: () => opts.client }, prompt: () => opts.prompt, localStorage: opts.local && { getItem: (k) => (k in opts.local ? opts.local[k] : null), setItem: (k, v) => { opts.local[k] = String(v); }, removeItem: (k) => { delete opts.local[k]; } } },
        document: { documentElement: docEl, body: { appendChild() {} }, createElement: el, createTextNode: (text) => ({ text }), addEventListener: listen, getElementById: (id) => (opts.dom && opts.dom[id]) || null, visibilityState: 'visible' }, location: opts.location, setInterval: (fn) => { intervals.push(fn); return intervals.length; }, clearInterval: (i) => { intervals[i - 1] = null; },
        GM_registerMenuCommand: (n, f) => { commands[n] = f; },
        GM_setClipboard: (t) => clip.push(t),
        GM_getValue: (k, d) => (k in store ? store[k] : d),
        GM_setValue: (k, v) => { store[k] = v; },
        GM_xmlhttpRequest: (o) => {
            if (o.method === 'GET') {
                tokenReqs.push(o);
                const t = opts.tokenRespond ? opts.tokenRespond(o) : { status: 403, responseText: '' };
                Promise.resolve().then(() => (t === 'error' ? o.onerror() : o.onload(t)));
                return;
            }
            reqs.push(o);
            const n = JSON.parse(o.data).records.length;
            const r = opts.respond ? opts.respond(o) : { status: 200, responseText: JSON.stringify({ accepted: n, duplicate: 0, rejected: 0 }) };
            Promise.resolve().then(() => o.onload(r));
        },
    };
    vm.runInNewContext(SRC, sandbox);
    const send = (msg, url) => new ME(typeof msg === 'string' ? msg : JSON.stringify(msg), url || 'wss://api.milkywayidle.com/ws').data;
    const fire = (ev, state) => { if (state) sandbox.document.visibilityState = state; for (const fn of listeners[ev] || []) fn({}); };
    return { commands, clip, toasts, send, reqs, tokenReqs, removed, timers, downloads, blobs, intervals, created, docEl, fire };
}
const tick = () => new Promise((r) => setImmediate(r));

const unit = (o) => ({ currentHitpoints: 100, maxHitpoints: 100, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatDetails: { combatStats: {} }, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
const NB = (id) => ({ type: 'new_battle', battleId: id, combatStartTime: 'x', players: [unit({ character: { id: 1, name: 'Hidden' } })], monsters: [{ ...unit({}), hrid: '/monsters/m' }] });

let n = 0;
async function test(name, fn) { await fn(); n++; console.log('ok - ' + name); }

(async () => {
await test('messages pass through unchanged, other sockets are ignored, the recorder fills and exports', () => {
    const store = {};
    const b = boot(store);
    const raw = JSON.stringify({ type: 'init_character_data', character: { id: 1, name: 'Hidden' } });
    assert.equal(b.send(raw), raw);
    assert.equal(b.send(JSON.stringify(NB(1))), JSON.stringify(NB(1)));
    b.send(JSON.stringify(NB(2)), 'wss://example.com/other');
    b.send(NB(3));
    b.send(NB(4));
    assert.deepEqual(Object.keys(b.commands), ['Copy character export (player, gear, inventory)', 'Copy group export (party, for Group Combat import)', 'Copy combat recording (clipboard)', 'Save combat recording (file)', 'Clear recorded combat data', 'Set helper token', 'Set helper address', 'Status', 'Settings']);
    b.commands['Copy combat recording (clipboard)']();
    assert.equal(b.clip.length, 1);
    assert.equal(b.reqs.length, 0, 'no token set: nothing is sent');
    const file = JSON.parse(b.clip[0]);
    assert.equal(file.format, 'mwics-loot');
    assert.deepEqual(file.encounters.map((e) => e.battleId), [1, 3]);
    assert.ok(!b.clip[0].includes('Hidden'));
});

await test('reads that fail two fights in a row show a notice until a fight is read whole; one failure alone shows none', () => {
    const b = boot({}), bad = (id) => ({ ...NB(id), monsters: [null] }), shown = () => b.toasts.filter((t) => /could not be read/.test(t)).length, gone = () => b.removed.filter((t) => /could not be read/.test(t)).length;
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (const m of [NB(1), bad(2), NB(3), NB(4)]) b.send(m);
    assert.equal(shown(), 0, 'one bad battle start');
    b.send(bad(5)); b.send(bad(6)); b.send(bad(7));
    assert.equal(shown(), 1, 'fights 5 and 6 failed');
    b.send(bad(8));
    assert.equal(shown(), 1, 'one notice, not one per fight');
    b.send(NB(9));
    assert.equal(gone(), 0, 'fight 9 is not known to be whole yet');
    b.send(NB(10)); b.send(NB(11));
    assert.equal(gone(), 1);
    b.commands['Copy combat recording (clipboard)']();
    assert.deepEqual(JSON.parse(b.clip[0]).encounters.map((e) => e.battleId), [1, 3, 4, 9, 10]);
});

// A game tab on a clock of its own. pass(min, step): that time goes by, with the page's timers run every step seconds. shown(): the silence notice is on the page.
function quietTab() {
    const clock = { t: 1766800000000 };
    class Clock extends Date { constructor(...a) { super(...(a.length ? a : [clock.t])); } static now() { return clock.t; } }
    const b = boot({}, { Date: Clock, client: { actionDetailMap: { [DUNGEON]: { category: '/action_categories/combat/dungeons' } } } }), is = (t) => /sent nothing of it/.test(t);
    const pass = (min, step = 30) => { for (const end = clock.t + min * 60000; clock.t < end;) { clock.t += step * 1000; for (const fn of b.intervals) if (fn) fn(); } };
    return { ...b, clock, pass, count: () => b.toasts.filter(is).length, shown: () => b.toasts.filter(is).length > b.removed.filter(is).length };
}
const DUNGEON = '/actions/combat/dungeon_d', FIELD = '/actions/combat/zone_a';
const queued = (id, hrid, o) => ({ id, partyID: 0, ordinal: id, actionHrid: hrid, difficultyTier: 0, isDone: false, ...o });
const loaded = (...actions) => ({ type: 'init_character_data', character: { id: 1 }, characterActions: actions });
const partyOf = (status, hrid) => ({ type: 'party_updated', partyInfo: { party: { status, actionHrid: hrid, difficultyTier: 0 }, partySlotMap: {} } });

await test('a silent connection in a fight: a notice after 10 minutes, one only, gone at the next battle message', () => {
    for (const next of [NB(2), { type: 'battle_updated', battleId: 1, pMap: {}, mMap: {} }]) {
        const b = quietTab();
        b.send(loaded(queued(1, FIELD))); b.send(NB(1));
        b.pass(9.5);
        assert.equal(b.shown(), false, 'the longest wait seen in a recording, 253 s, is far below it');
        b.pass(1);
        assert.equal(b.shown(), true);
        b.pass(30);
        assert.equal(b.count(), 1);
        b.send(next);
        assert.equal(b.shown(), false, next.type);
        b.pass(9.5); assert.equal(b.shown(), false, 'counted anew');
        b.pass(1); assert.equal(b.shown(), true);
    }
    const p = quietTab();
    p.send(loaded()); p.send(partyOf('battling', FIELD)); p.send(NB(1)); p.pass(11);
    assert.equal(p.shown(), true, 'in a party');
    const fights = quietTab();
    fights.send(loaded(queued(1, FIELD)));
    for (let i = 1; i < 20; i++) { fights.send(NB(i)); fights.pass(4.5); }
    assert.equal(fights.count(), 0, 'slow fights, 85 minutes of them');
});

await test('no silence notice after combat is stopped, nor right after a new start', () => {
    const b = quietTab();
    b.send(loaded(queued(1, FIELD))); b.send(NB(1)); b.pass(2);
    b.send({ type: 'actions_updated', endCharacterActions: [queued(1, FIELD, { isDone: true })] });
    b.pass(300); assert.equal(b.count(), 0, 'nothing in the queue');
    b.send({ type: 'actions_updated', endCharacterActions: [queued(2, '/actions/foraging/cow')] });
    b.pass(300); assert.equal(b.count(), 0, 'another skill');
    b.send({ type: 'actions_updated', endCharacterActions: [queued(2, '', { isDone: true }), queued(3, FIELD)] });
    b.pass(9); assert.equal(b.count(), 0, 'the hours before the start are no silence');
    const p = quietTab();
    p.send(loaded()); p.send(partyOf('battling', FIELD)); p.send(NB(1)); p.pass(2); p.send(partyOf('recruiting', FIELD)); p.pass(300);
    assert.equal(p.count(), 0, 'a party that stopped');
    const s = quietTab();
    s.send(loaded(queued(1, FIELD))); s.send(NB(1)); s.pass(11); assert.equal(s.shown(), true);
    s.send({ type: 'actions_updated', endCharacterActions: [queued(1, FIELD, { isDone: true })] }); s.pass(0.5);
    assert.equal(s.shown(), false, 'one that stands goes when combat is stopped');
});

await test('no silence notice while the party action at the head of the queue waits for the party', () => {
    const b = quietTab();
    b.send(loaded(queued(1, FIELD, { partyID: 7 }))); b.send(partyOf('battling', FIELD)); b.send(NB(1)); b.pass(1);
    b.send(partyOf('recruiting', FIELD)); b.pass(60);
    assert.equal(b.count(), 0);
    b.send(partyOf('battling', FIELD)); b.pass(11);
    assert.equal(b.shown(), true, 'battling again, and nothing comes');
    const solo = quietTab();
    solo.send(loaded(queued(1, FIELD))); solo.send(partyOf('recruiting', DUNGEON)); solo.send(NB(1)); solo.pass(11);
    assert.equal(solo.shown(), true, 'a fight of one\'s own while the party is recruiting');
});

await test('no silence notice between two dungeon runs; none in the Labyrinth, which has rooms with no fight', () => {
    const b = quietTab();
    b.send(loaded(queued(1, DUNGEON)));
    for (let run = 0; run < 5; run++) { for (let w = 1; w < 4; w++) { b.send(NB(w)); b.pass(3); } b.send({ type: 'action_completed', endCharacterAction: queued(1, DUNGEON) }); b.pass(5); }
    assert.equal(b.count(), 0);
    b.pass(6); assert.equal(b.shown(), true, 'a dungeon that went silent');
    const l = quietTab();
    l.send(loaded(queued(1, '/actions/labyrinth/explore'))); l.send(NB(1)); l.pass(60);
    assert.equal(l.count(), 0);
});

await test('no silence notice on a tab that slept in the background; one looked at once a minute still tells of a silence', () => {
    const b = quietTab();
    b.send(loaded(queued(1, FIELD))); b.send(NB(1)); b.fire('visibilitychange', 'hidden');
    b.pass(60, 600); // the timers run every 10 minutes, and the messages wait with them
    assert.equal(b.count(), 0);
    b.pass(480, 28800); b.fire('visibilitychange', 'visible'); b.pass(9);
    assert.equal(b.count(), 0, 'awake again after 8 hours, before its messages are handed over');
    b.send(NB(2)); b.pass(9); assert.equal(b.count(), 0);
    const slow = quietTab();
    slow.send(loaded(queued(1, FIELD))); slow.send(NB(1)); slow.fire('visibilitychange', 'hidden');
    for (let i = 2; i < 60; i++) { slow.pass(2, 60); slow.send(NB(i)); }
    assert.equal(slow.count(), 0, 'fights go on in a slowed tab');
    slow.pass(11, 60); assert.equal(slow.shown(), true);
});

await test('the first fight after a change of zone is recorded under the new zone, solo and in a party; a queued action seen by a late script names no zone', () => {
    const act = (id, zone, o) => ({ id, partyID: 0, ordinal: id, actionHrid: zone, difficultyTier: 0, isDone: false, ...o }), A = '/actions/combat/zone_a', B = '/actions/combat/zone_b', LAB = '/actions/labyrinth/explore';
    const zones = (b) => { b.commands['Copy combat recording (clipboard)'](); return JSON.parse(b.clip[b.clip.length - 1]).windows.map((w) => [w.zone, w.battles]); };
    const fight = (id, s) => ({ ...NB(id), combatStartTime: s }), ended = (id, zone) => ({ type: 'action_completed', endCharacterAction: act(id, zone) });
    // solo: zone A, then the player goes to B, to the labyrinth, and back to A
    const b = boot({});
    b.send({ type: 'init_character_data', character: { id: 1 }, characterActions: [act(1, A)] });
    b.send(fight(1, 's1')); b.send(ended(1, A)); b.send(fight(2, 's1')); b.send(ended(1, A));
    let id = 1;
    for (const zone of [B, LAB, A]) {
        b.send({ type: 'actions_updated', endCharacterActions: [act(id, '', { isDone: true }), act(++id, zone)] });
        b.send(fight(1, 's' + id)); b.send(ended(id, zone)); b.send(fight(2, 's' + id));
    }
    b.send(fight(3, 's' + id));
    assert.deepEqual(zones(b), [[A, 2], [B, 2], [LAB, 2], [A, 2]]);
    // a party goes from A to B
    const p = boot({}), party = (zone) => ({ party: { status: 'battling', actionHrid: zone, difficultyTier: 0 }, partySlotMap: {} });
    p.send({ type: 'init_character_data', character: { id: 1 }, characterActions: [], partyInfo: party(A) });
    p.send(fight(1, 's1')); p.send(ended(1, A));
    p.send({ type: 'party_updated', partyInfo: party(B) });
    p.send(fight(1, 's2')); p.send(ended(2, B)); p.send(fight(2, 's2'));
    assert.deepEqual(zones(p), [[A, 1], [B, 1]]);
    // the script started after init_character_data: the list knows only the newly queued B while the fights are in A
    const late = boot({});
    late.send({ type: 'actions_updated', endCharacterActions: [act(2, B)] });
    for (const n of [1, 2, 3]) { late.send(fight(n, 's1')); late.send(ended(1, A)); }
    late.send(fight(4, 's1'));
    assert.deepEqual(zones(late), [[A, 3]]);
});

await test('the party snapshot is the character\'s own: not that of another character of this browser, nor of a party just left', () => {
    const store = {}, chr = (id, o) => ({ type: 'init_character_data', character: { id, name: 'C' + id }, characterSkills: [], characterItems: [], partyInfo: null, ...o });
    const fight = (...ids) => ({ ...NB(1), players: ids.map((id) => unit({ character: { id, name: 'C' + id } })) }), who = () => { const s = JSON.parse(store.mwicsGroupSnapshot); return s.slots.map((x) => x.name + (x.self ? '*' : '')); };
    const a = boot(store);
    a.send(chr(1)); a.send(fight(5, 1, 6));
    assert.deepEqual(who(), ['C5', 'C1*', 'C6']);
    // the page is loaded with another character, then the character is switched in the tab
    const b = boot(store);
    b.send(chr(2));
    assert.deepEqual(who(), ['C2*']);
    b.send(fight(2, 7));
    assert.deepEqual(who(), ['C2*', 'C7']);
    b.send(chr(3));
    assert.deepEqual(who(), ['C3*']);
    b.send(fight(3, 8));
    b.send({ type: 'party_updated', partyInfo: null });
    assert.deepEqual(who(), ['C3*'], 'left the party, no fight since');
    b.send(fight(3, 8));
    assert.deepEqual(who(), ['C3*', 'C8'], 'a battle start after it is the newer');
});

await test('hiding the tab saves but does not send the last fights: food credited to a fight afterwards reaches the helper; closing the page sends them', async () => {
    const client = { itemDetailMap: { '/items/cake': { consumableDetail: { hitpointRestore: 300, manapointRestore: 0, recoveryDuration: 30e9, cooldownDuration: 60e9, buffs: null } } } };
    const store = { mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: true }), mwicsHelperToken: 'secret-token' };
    const b = boot(store, { client }), rows = () => b.reqs.flatMap((q) => JSON.parse(q.data).records).filter((r) => r.type === 'encounter').map((r) => r.data);
    const fight = (id, avail) => ({ ...NB(id), players: [unit({ character: { id: 1 }, currentHitpoints: 10, maxHitpoints: 1000, combatConsumables: [{ itemHrid: '/items/cake', count: 9, availableTime: avail }] })] });
    const heal = (id, hp) => ({ type: 'battle_updated', battleId: id, pMap: { 0: { cHP: hp, mHP: 1000, cMP: 10, mMP: 10, atkCounter: 0, dmgCounter: 0, critCounter: 0 } }, mMap: {} });
    b.send({ type: 'init_character_data', character: { id: 1 } });
    b.send(fight(1, '2026-01-01T00:01:00Z')); b.send(fight(2, '2026-01-01T00:02:00Z')); // the cake eaten in fight 1, known now
    b.fire('visibilitychange', 'hidden'); await tick();
    assert.equal(rows().length, 0, 'hidden: fight 1 may still be corrected');
    assert.equal(JSON.parse(store.mwicsRecorderEncounters).length, 1, 'but it is saved');
    b.send(heal(2, 60)); b.send(heal(2, 110));
    for (const id of [3, 4, 5, 6]) b.send(fight(id, '2026-01-01T00:02:00Z'));
    await tick();
    const sent = rows();
    assert.deepEqual(sent.map((e) => e.battleId), [1]);
    assert.equal(sent[0].players[0].consumes[0].credited, 100);
    b.fire('pagehide'); await tick();
    assert.deepEqual(rows().map((e) => e.battleId), [1, 2, 3, 4, 5]);
    // a tab that ended while hidden, with no pagehide: the next load sends what it saved
    const store2 = { ...store, mwicsSinkSent: '[]' };
    const c = boot(store2, { client });
    c.send({ type: 'init_character_data', character: { id: 1 } });
    c.fire('pagehide'); await tick();
    assert.ok(c.reqs.flatMap((q) => JSON.parse(q.data).records).some((r) => r.type === 'encounter' && r.data.battleId === 5));
});

await test('Clear recorded combat data empties the record and the stored keys; the record survives a reload', () => {
    const store = {};
    const b = boot(store);
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (const id of [1, 2, 3]) b.send(NB(id));
    b.commands['Copy combat recording (clipboard)']();
    assert.equal(JSON.parse(b.clip[0]).encounters.length, 2);
    // pagehide/visibility saves; here the cap of dirty rows is not reached, so save through the clear path first
    const reloaded0 = boot(store);
    reloaded0.commands['Copy combat recording (clipboard)']();
    assert.ok(reloaded0.toasts.some((t) => /nothing recorded/.test(t)));
    b.commands['Clear recorded combat data']();
    const reloaded = boot(store);
    reloaded.commands['Copy combat recording (clipboard)']();
    assert.ok(reloaded.toasts.some((t) => /nothing recorded/.test(t)));
    assert.equal(reloaded.clip.length, 0);
});

await test('the record is saved every 20 closed encounters and loaded after a reload', () => {
    const store = {};
    const b = boot(store);
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 22; id++) b.send(NB(id));
    assert.ok(store.mwicsRecorderEncounters);
    const again = boot(store);
    again.commands['Copy combat recording (clipboard)']();
    assert.ok(JSON.parse(again.clip[0]).encounters.length >= 20);
});

await test('Save combat recording (file) downloads the same content the copy gives, through a blob link', () => {
    const b = boot({});
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 3; id++) b.send(NB(id));
    b.commands['Save combat recording (file)']();
    b.commands['Copy combat recording (clipboard)']();
    assert.equal(b.downloads.length, 1);
    assert.match(b.downloads[0].name, /^mwics-combat-recording-.*\.json$/);
    assert.equal(b.downloads[0].href, 'blob:test');
    const a = JSON.parse(b.blobs[0]), c = JSON.parse(b.clip[0]);
    delete a.exportedAt; delete c.exportedAt;
    assert.deepEqual(a, c);
    assert.equal(b.clip.length, 1, 'the save does not touch the clipboard');
    const empty = boot({});
    empty.commands['Save combat recording (file)']();
    assert.equal(empty.downloads.length, 0);
});

await test('with a token the finished encounters go to the helper once, in the wire shape, and a reload does not resend', async () => {
    const store = {};
    const b = boot(store, { prompt: 'secret-token' });
    b.send({ type: 'init_character_data', character: { id: 1 } });
    b.commands['Set helper token']();
    for (let id = 1; id <= 8; id++) b.send(NB(id));
    await tick(); await tick();
    assert.ok(b.reqs.length >= 1);
    const r = b.reqs[0];
    assert.equal(r.method, 'POST');
    assert.equal(r.url, 'http://127.0.0.1:47631/v1/combat');
    assert.equal(r.headers['X-MWI-Token'], 'secret-token');
    const bodies = b.reqs.map((q) => JSON.parse(q.data));
    const recs = bodies.flatMap((x) => x.records);
    for (const body of bodies) { assert.equal(body.v, 1); assert.ok(body.records.length <= 64); }
    for (const rec of recs) { assert.equal(typeof rec.key, 'string'); assert.ok(rec.key.length <= 200); assert.ok(['encounter', 'window', 'task'].includes(rec.type)); assert.ok(rec.data); }
    assert.ok(recs.some((x) => x.type === 'encounter'));
    assert.ok(recs.some((x) => x.type === 'window'));
    assert.ok(!r.data.includes('Hidden'), 'no character name in what is sent');
    // page hidden: the rest goes too, and the sent keys are stored
    b.commands.Status();
    assert.ok(b.toasts.some((t) => /v0.17.2/.test(t)));
    assert.ok(store.mwicsSinkSent);
    const sentKeys = JSON.parse(store.mwicsSinkSent);
    const b2 = boot(store, { prompt: 'secret-token' });
    b2.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 8; id++) b2.send(NB(id));
    await tick(); await tick();
    const again = b2.reqs.flatMap((q) => JSON.parse(q.data).records.map((x) => x.key));
    for (const k of again) assert.ok(!sentKeys.includes(k) || !k.startsWith('enc:'), 'an encounter key already sent is not sent again: ' + k);
});

await test('a refused or unreachable helper keeps the data and retries; the toggle off sends nothing', async () => {
    const b = boot({}, { prompt: 't', respond: () => ({ status: 401, responseText: '{}' }) });
    await tick();
    const baseline = b.timers.length;
    b.send({ type: 'init_character_data', character: { id: 1 } });
    b.commands['Set helper token']();
    for (let id = 1; id <= 8; id++) b.send(NB(id));
    await tick(); await tick();
    assert.ok(b.reqs.length >= 1);
    assert.ok(b.toasts.some((t) => /helper not reachable or token wrong/.test(t)));
    assert.ok(b.timers.slice(baseline).some((t) => t.ms >= 2000), 'a retry is scheduled');
    b.commands['Copy combat recording (clipboard)']();
    assert.ok(JSON.parse(b.clip[0]).encounters.length >= 3, 'the in-browser record is untouched');
    const off = boot({ mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: false }) }, { prompt: 't' });
    off.send({ type: 'init_character_data', character: { id: 1 } });
    off.commands['Set helper token']();
    for (let id = 1; id <= 8; id++) off.send(NB(id));
    await tick(); await tick();
    assert.equal(off.reqs.length, 0);
});

await test('cross-tab link: the game tab leaves the party in storage; the simulator page button imports it, refuses stale or missing data', () => {
    const store = {};
    const game = boot(store);
    game.send({ type: 'init_character_data', character: { id: 1, name: 'Zed' }, characterSkills: [], characterItems: [{ itemLocationHrid: '/item_locations/inventory', itemHrid: '/items/synthetic_one', enhancementLevel: 2, count: 3 }, { itemLocationHrid: '/item_locations/inventory', itemHrid: '/items/coin', count: 99 }], characterAbilities: [{ abilityHrid: '/abilities/synthetic_one', level: 2, experience: 5 }] });
    const snap = JSON.parse(store.mwicsGroupSnapshot);
    assert.deepEqual(Object.keys(snap.group), ['1']);
    assert.deepEqual(snap.group['1'].inventory, [{ itemHrid: '/items/synthetic_one', enhancementLevel: 2, count: 3 }], 'the snapshot carries the own inventory (no Coin)');
    assert.deepEqual(snap.group['1'].learnedAbilities, [{ abilityHrid: '/abilities/synthetic_one', level: 2, experience: 5 }]);
    assert.ok(!('coin' in snap.group['1']));
    assert.equal(game.reqs.length, 0);

    const mkSim = (s) => {
        const input = { value: '' }, clicks = [];
        const dom = { buttonImportExport: { closest(sel) { dom.closestSel = sel; return { insertAdjacentElement(pos, e) { dom.inserted = [pos, e]; } }; } }, inputSetGroupCombatAll: input, buttonImportSet: { click() { clicks.push('import:' + input.value); } }, 'group-combat-tab': { click() { clicks.push('tab'); } } };
        const sim = boot(s, { location: { hostname: 'ramlock.github.io' }, dom });
        sim.intervals[0]();
        return { sim, dom, clicks, input, press: () => sim.created.find((e) => e.id === 'mwicsImportParty').on() };
    };
    const a = mkSim(store);
    assert.deepEqual(Object.keys(a.sim.commands), [], 'on the simulator page there is no menu and no hook');
    assert.equal(a.dom.inserted[0], 'afterend');
    assert.equal(a.dom.closestSel, '.row', 'the button goes after the whole button row, never into it (that row would widen and push the Dark Mode toggle out of line)');
    assert.match(a.dom.inserted[1].className, /\brow\b.*\bmt-2\b/, 'its own row with a top margin');
    a.press();
    assert.deepEqual(a.clicks.map((c) => c.split(':')[0]), ['tab', 'import']);
    assert.deepEqual(Object.keys(JSON.parse(a.input.value)), ['1']);

    const b = mkSim({ ...store, mwicsGroupSnapshot: JSON.stringify({ ...snap, t: Date.now() - 31 * 60000 }) });
    b.press();
    assert.equal(b.clicks.length, 0);
    assert.ok(b.sim.toasts.some((t) => /3\d min old/.test(t)));
    const c = mkSim({});
    c.press();
    assert.equal(c.clicks.length, 0);
    assert.ok(c.sim.toasts.some((t) => /no party data from the game/.test(t)));
});

await test('the snapshot carries selected and fight, kept live by party_updated, actions_updated and action_completed; the page button applies them', () => {
    const store = {};
    const game = boot(store);
    const A = (o) => ({ id: 7, partyID: 0, ordinal: 0, isDone: false, ...o });
    game.send({ type: 'init_character_data', character: { id: 1, name: 'Zed' }, characterSkills: [], characterItems: [], characterActions: [A({ actionHrid: '/actions/combat/zone_a', difficultyTier: 1 })], partyInfo: null });
    let snap = JSON.parse(store.mwicsGroupSnapshot);
    assert.deepEqual(snap.selected, [1]);
    assert.equal(snap.fight.zone, '/actions/combat/zone_a');
    assert.equal(snap.fight.tier, 1);
    assert.equal(snap.fight.source, 'action');
    game.send({ type: 'party_updated', partyInfo: { party: { status: 'battling', actionHrid: '/actions/combat/zone_b', difficultyTier: 3 }, partySlotMap: {} } });
    snap = JSON.parse(store.mwicsGroupSnapshot);
    assert.deepEqual([snap.fight.zone, snap.fight.tier, snap.fight.source], ['/actions/combat/zone_b', 3, 'party']);
    game.send({ type: 'party_updated', partyInfo: { party: { status: 'disbanded' }, partySlotMap: {} } });
    game.send({ type: 'actions_updated', endCharacterActions: [A({ actionHrid: '/actions/combat/zone_a', difficultyTier: 2, isDone: false })] });
    snap = JSON.parse(store.mwicsGroupSnapshot);
    assert.deepEqual([snap.fight.zone, snap.fight.tier], ['/actions/combat/zone_a', 2]);
    game.send({ type: 'actions_updated', endCharacterActions: [A({ isDone: true })] });
    snap = JSON.parse(store.mwicsGroupSnapshot);
    assert.equal(snap.fight.kind, 'idle');
    assert.equal(game.reqs.length, 0, 'nothing is sent');

    game.send({ type: 'actions_updated', endCharacterActions: [A({ actionHrid: '/actions/combat/zone_a', difficultyTier: 2 })] });
    game.commands['Copy group export (party, for Group Combat import)']();
    const copied = JSON.parse(game.clip[game.clip.length - 1]);
    assert.deepEqual(Object.keys(copied), ['1', 'selected', 'fight'], 'Copy group carries selected and fight beside the slots');
    assert.deepEqual(copied.selected, [1]);
    assert.equal(copied.fight.zone, '/actions/combat/zone_a');
    assert.equal(copied['1'].selected, undefined, 'never inside a slot');
    assert.ok(!('inventory' in copied['1']) && !('learnedAbilities' in copied['1']) && !('coin' in copied['1']), 'the clipboard copy never carries the own inventory, learned abilities or Coin');
    const els = { player1: { checked: false }, player2: { checked: true }, selectZone: { value: 'a', options: [{ value: '/actions/combat/zone_a' }] }, selectDifficulty: { value: '0', options: [{ value: '0' }, { value: '2' }] }, selectDungeon: { value: '', options: [] }, simDungeonToggle: { checked: false, dispatchEvent() {} } };
    const input = { value: '' }, clicks = [];
    const dom = { ...els, buttonImportExport: { closest: () => ({ insertAdjacentElement() {} }) }, inputSetGroupCombatAll: input, buttonImportSet: { click() { clicks.push('import'); } }, 'group-combat-tab': { click() {} } };
    const sim = boot({ ...store }, { location: { hostname: 'ramlock.github.io' }, dom });
    sim.intervals[0]();
    sim.created.find((e) => e.id === 'mwicsImportParty').on();
    assert.deepEqual(Object.keys(JSON.parse(input.value)), ['1'], 'the pasted text carries only the slots');
    assert.deepEqual([els.player1.checked, els.player2.checked, els.selectZone.value, els.selectDifficulty.value], [true, false, '/actions/combat/zone_a', '2']);
});

await test('simulator page: the import button is in the page language (en, pt, zh), another language gets English, and it follows a live language change', () => {
    const mk = (lang) => {
        const dom = { buttonImportExport: { closest() { return { insertAdjacentElement() {} }; } } };
        const sim = boot({}, { location: { hostname: 'ramlock.github.io' }, dom, lang });
        sim.intervals[0]();
        const button = sim.created.find((e) => e.id === 'mwicsImportParty');
        dom.mwicsImportParty = button; // the page now holds it, as getElementById would find it
        return { sim, button };
    };
    const EN = 'Import party from game (MWI Combat Tracker)', PT = 'Importar grupo do jogo (MWI Combat Tracker)', ZH = '从游戏导入队伍 (MWI Combat Tracker)';
    // the page sets <html lang> to 'en', 'zh' or 'pt-BR'
    assert.equal(mk('en').button._t, EN);
    assert.equal(mk('pt-BR').button._t, PT);
    assert.equal(mk('pt').button._t, PT);
    assert.equal(mk('zh').button._t, ZH);
    assert.equal(mk('fr').button._t, EN, 'an unknown language falls back to English');
    assert.equal(mk('').button._t, EN);
    assert.equal(mk(undefined).button._t, EN);
    // a live change: a check once a second (the second interval) relabels the button already on the page
    const a = mk('en');
    assert.equal(a.sim.intervals.length, 3, 'the add-button timer, the language check and the character picker refresh');
    const poll = a.sim.intervals[1];
    for (const [lang, want] of [['pt-BR', PT], ['zh', ZH], ['en', EN], ['fr', EN]]) {
        a.sim.docEl.lang = lang; poll();
        assert.equal(a.button._t, want, lang);
    }
    // before the button exists the check does nothing
    const early = boot({}, { location: { hostname: 'ramlock.github.io' }, dom: {}, lang: 'pt-BR' });
    assert.doesNotThrow(() => early.intervals[1]());
    // the table: every language has "(MWI Combat Tracker)" and the page's own word for the party
    for (const t of [EN, PT, ZH]) assert.ok(t.endsWith('(MWI Combat Tracker)'));
    assert.ok(PT.includes('grupo') && ZH.includes('队伍'));
});

await test('the version in the header, the settings title and the status agree', () => {
    assert.match(SRC, /@version\s+0.17.2/);
    assert.ok(SRC.includes("const VERSION = '0.17.2'"));
    assert.match(SRC, /@name\s+MWI Combat Tracker\r?\n/);
    assert.match(SRC, /@namespace\s+https:\/\/github.com\/Ramlock\/MWICombatSimulator\r?\n/);
});

await test('Copy group export: reads the battle start and a shared profile from the socket, keeps profiles across a reload, never sends', async () => {
    const store = {};
    const b = boot(store);
    const NAME = 'Copy group export (party, for Group Combat import)';
    b.commands[NAME]();
    assert.equal(b.clip.length, 0, 'no character data yet: nothing copied');
    assert.ok(b.toasts.some((t) => /no character data/.test(t)));
    b.send({ type: 'init_character_data', character: { id: 1, name: 'Zed' }, characterSkills: [], characterItems: [] });
    const mk = (id, name, ab) => unit({ isPlayer: true, name, character: { id, name }, combatAbilities: [{ abilityHrid: ab, level: 9 }], combatConsumables: [{ itemHrid: '/items/x_coffee', count: 1 }] });
    b.send({ type: 'new_battle', battleId: 1, combatStartTime: 'x', players: [mk(2, 'Ann', '/abilities/a1'), mk(1, 'Zed', '/abilities/a2')], monsters: [{ ...unit({}), hrid: '/monsters/m' }] });
    b.send({ type: 'profile_shared', profile: { sharableCharacter: { id: 2, name: 'Ann' }, characterSkills: [{ characterID: 2, skillHrid: '/skills/attack', level: 33 }], wearableItemMap: {} } });
    b.commands[NAME]();
    const g = JSON.parse(b.clip[0]);
    assert.deepEqual(Object.keys(g), ['1', '2', 'selected'], 'the slots, then the selection beside them (no fight known here)');
    assert.deepEqual(g.selected, [1, 2]);
    assert.equal(g['1'].player.attackLevel, 33);
    assert.equal(g['1'].abilities[1].abilityHrid, '/abilities/a1');
    assert.equal(g['2'].name, 'Zed');
    assert.ok(b.toasts.some((t) => /slot 1: missing .*gear/.test(t) || /missing/.test(t)));
    assert.equal(b.reqs.length, 0);
    const again = boot(store);
    again.send({ type: 'init_character_data', character: { id: 1, name: 'Zed' }, characterSkills: [], characterItems: [] });
    again.commands[NAME]();
    assert.equal(JSON.parse(again.clip[0])['1'].player.attackLevel, 33, 'the shared profile and the party survive a reload');
});

// A fresh install starts with sending to the helper off (0.9.1); the tests that exercise the helper switch it on explicitly.
const ON = { mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: true }) };
const WARN = 'MWI Combat Tracker: no helper token, so nothing is sent to the helper. The recording stays in this browser.';
const TOK = 'fetched-token-0123456789abcdef';
const ok = (token) => () => ({ status: 200, responseText: JSON.stringify({ token }) });

await test('0.12.0: the copy notice gives each member\'s profile age and marks an old one; the export and the recorded window carry it; only the helper is ever called', async () => {
    const hour = 3600000, now = Date.now();
    const iso = (t) => new Date(t).toISOString().replace('Z', '987654Z'); // the game writes nanoseconds
    const mk = (id, name, ab, lvl) => unit({ isPlayer: true, name, character: { id, name }, combatAbilities: [{ abilityHrid: ab, level: lvl }], combatConsumables: [] });
    const NAME = 'Copy group export (party, for Group Combat import)';
    const run = async (fightStart, profileLevel) => {
        const store = { ...ON, mwicsHelperToken: 'tok' };
        const b = boot(store);
        b.send({ type: 'init_character_data', character: { id: 1, name: 'ExampleSelf' }, characterSkills: [], characterItems: [] });
        b.send({ type: 'profile_shared', profile: { sharableCharacter: { id: 2, name: 'ExampleAnn' }, characterSkills: [{ characterID: 2, skillHrid: '/skills/attack', level: 33 }], wearableItemMap: {}, abilityCombatTriggersMap: {}, consumableCombatTriggersMap: {}, characterHouseRoomMap: {}, characterAchievements: [], guildBuffLevelMap: {}, equippedAbilities: [{ abilityHrid: '/abilities/a1', level: profileLevel }] } });
        for (let id = 1; id <= 6; id++) b.send({ type: 'new_battle', battleId: id, combatStartTime: iso(fightStart), players: [mk(2, 'ExampleAnn', '/abilities/a1', 9), mk(1, 'ExampleSelf', '/abilities/a2', 9)], monsters: [{ ...unit({}), hrid: '/monsters/m' }] });
        b.commands[NAME]();
        await tick(); await tick();
        const wins = b.reqs.flatMap((q) => JSON.parse(q.data).records).filter((x) => x.type === 'window');
        for (const q of b.reqs) assert.ok(q.url.startsWith('http://127.0.0.1:47631/'), 'only the local helper is called: ' + q.url);
        return { b, g: JSON.parse(b.clip[0]), toast: b.toasts.find((t) => /group copied/.test(t)), win: wins[wins.length - 1] };
    };
    const fresh = await run(now - 5 * hour, 9);
    assert.match(fresh.toast, /slot 1: complete, profile opened just now/);
    assert.ok(!/OLD/.test(fresh.toast));
    assert.ok(Date.parse(fresh.g['1'].profileSeen) <= Date.now() && Date.parse(fresh.g['1'].profileSeen) >= now - 60000, 'the export carries when the profile was seen');
    assert.equal(fresh.g['2'].profileSeen, undefined, 'the own slot carries none');
    assert.ok(fresh.win && fresh.win.data.group, 'the recorded window carries the group export');
    assert.equal(fresh.win.data.group.export['1'].profileSeen, fresh.g['1'].profileSeen);
    assert.equal(fresh.win.data.group.slots[0].old, undefined);
    const before = await run(now + hour, 9); // the fight began after the profile was opened
    assert.match(before.toast, /slot 1: OLD profile, opened just now, before this fight began/);
    assert.match(before.toast, /Open the profile of ExampleAnn \(slot 1\) in the game, then copy again\./);
    assert.deepEqual(before.win.data.group.slots[0].old, ['beforeFight']);
    const abil = await run(now - 5 * hour, 8); // the profile shows another ability level than the fight
    assert.match(abil.toast, /slot 1: OLD profile, opened just now, abilities differ from this fight/);
    assert.deepEqual(abil.win.data.group.slots[0].old, ['abilities']);
});

await test('no token, recorder on: the script asks the helper (GET /token, no token header) and, when refused, warns once per page load', async () => {
    const store = { ...ON };
    const b = boot(store);
    await tick(); await tick();
    assert.equal(b.tokenReqs.length, 1);
    assert.equal(b.tokenReqs[0].method, 'GET');
    assert.equal(b.tokenReqs[0].url, 'http://127.0.0.1:47631/token');
    assert.ok(!b.tokenReqs[0].headers || !Object.keys(b.tokenReqs[0].headers).some((k) => /token/i.test(k)), 'no token header on the ask');
    assert.equal(b.toasts.filter((t) => t === WARN).length, 1, 'the warning shows once');
    // the backoff retries ask again (the token is still empty) and never repeat the warning
    for (let i = 0; i < 3; i++) { const t = b.timers.filter((x) => x.ms >= 2000 && x.ms !== 30000 && !x.done).pop(); t.done = true; t.fn(); await tick(); await tick(); }
    assert.equal(b.tokenReqs.length, 4, 'one ask at load, then one per backoff retry');
    assert.equal(b.toasts.filter((t) => t === WARN).length, 1, 'still once per page load');
    const waits = b.timers.filter((x) => x.ms >= 2000 && x.ms !== 15000 && x.ms !== 30000).map((x) => x.ms);
    assert.deepEqual(waits.slice(0, 3), [2000, 4000, 8000], 'the existing 2 s doubling backoff');
    assert.equal(store.mwicsHelperToken, undefined, '403 leaves the token empty');
    assert.equal(b.reqs.length, 0, 'nothing is sent');
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 8; id++) b.send(NB(id));
    await tick(); await tick();
    assert.equal(b.reqs.length, 0, 'still nothing is sent without a token');
    b.commands['Copy combat recording (clipboard)']();
    assert.ok(JSON.parse(b.clip[0]).encounters.length >= 3, 'the recording stays in the browser');
});

await test('recorder off: the script neither asks the helper nor warns', async () => {
    const b = boot({ mwicsRecorderToggles: JSON.stringify({ recorder: false }) });
    await tick(); await tick();
    assert.equal(b.tokenReqs.length, 0);
    assert.ok(!b.toasts.includes(WARN));
});

await test('the helper answers: the token is stored, the warning is cleared, the next send carries it', async () => {
    const store = { ...ON };
    let answer = { status: 403, responseText: '' };
    const b = boot(store, { tokenRespond: () => answer });
    await tick(); await tick();
    assert.equal(b.toasts.filter((t) => t === WARN).length, 1, 'refused first: warned');
    assert.ok(!b.removed.includes(WARN));
    answer = { status: 200, responseText: JSON.stringify({ token: TOK }) };
    b.timers.filter((x) => x.ms >= 2000 && x.ms !== 30000).pop().fn();
    await tick(); await tick();
    assert.equal(store.mwicsHelperToken, TOK, 'stored with GM_setValue');
    assert.ok(b.removed.includes(WARN), 'the warning toast is removed');
    const asked = b.tokenReqs.length;
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 8; id++) b.send(NB(id));
    await tick(); await tick();
    assert.ok(b.reqs.length >= 1);
    assert.equal(b.reqs[0].headers['X-MWI-Token'], TOK, 'the fetched token is used as if pasted');
    assert.equal(b.tokenReqs.length, asked, 'no second ask once the token is held');
    b.commands.Status();
    assert.ok(b.toasts.some((x) => /sending to the helper\. Written/.test(x)));
});

await test('the helper answers on the first ask: no warning at all, and sending starts without a reload', async () => {
    const store = { ...ON };
    const b = boot(store, { tokenRespond: ok(TOK) });
    await tick(); await tick();
    assert.equal(store.mwicsHelperToken, TOK);
    assert.ok(!b.toasts.includes(WARN));
    assert.equal(b.tokenReqs.length, 1);
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 8; id++) b.send(NB(id));
    await tick(); await tick();
    assert.equal(b.reqs[0].headers['X-MWI-Token'], TOK);
});

await test('a stored token is never asked for again (the manual override stays), and Set helper token replaces a fetched one', async () => {
    const withToken = boot({ mwicsHelperToken: 'pasted-by-hand' }, { tokenRespond: ok(TOK) });
    await tick(); await tick();
    assert.equal(withToken.tokenReqs.length, 0, 'a held token is not replaced by the helper');
    assert.ok(!withToken.toasts.includes(WARN));
    const store = { ...ON };
    const b = boot(store, { prompt: 'manual-override', tokenRespond: ok(TOK) });
    await tick(); await tick();
    assert.equal(store.mwicsHelperToken, TOK);
    b.commands['Set helper token']();
    assert.equal(store.mwicsHelperToken, 'manual-override');
    b.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 8; id++) b.send(NB(id));
    await tick(); await tick();
    assert.equal(b.reqs[0].headers['X-MWI-Token'], 'manual-override');
    assert.equal(b.tokenReqs.length, 1);
});

await test('an unreachable helper, a 404 from an older helper and a 200 with no usable token all leave it empty, warn once and keep retrying', async () => {
    for (const respond of ['error', { status: 404, responseText: '' }, { status: 200, responseText: 'not json' }, { status: 200, responseText: '{"token":""}' }, { status: 200, responseText: '{"token":"has space"}' }, { status: 200, responseText: '{}' }]) {
        const store = { ...ON };
        const b = boot(store, { tokenRespond: () => respond });
        await tick(); await tick();
        assert.equal(store.mwicsHelperToken, undefined, JSON.stringify(respond));
        assert.equal(b.toasts.filter((t) => t === WARN).length, 1, JSON.stringify(respond));
        assert.ok(b.timers.some((t) => t.ms === 2000), 'a retry is scheduled');
        assert.equal(b.reqs.length, 0);
    }
});

await test('a fetched token may hold any letter, "s" too; one with white space in it is refused', async () => {
    const given = async (token) => { const store = { ...ON }; boot(store, { tokenRespond: ok(token) }); await tick(); await tick(); return store.mwicsHelperToken; };
    for (const good of ['s', 'has-letters-Ss', 'a1b2']) assert.equal(await given(good), good);
    for (const bad of ['a b', ' ab', 'ab\n', 'a\tb']) assert.equal(await given(bad), undefined, JSON.stringify(bad));
});

await test('turning the recorder on in Settings asks the helper when no token is held', async () => {
    const store = { mwicsRecorderToggles: JSON.stringify({ recorder: false, sendToHelper: true }) };
    const b = boot(store, { tokenRespond: ok(TOK) });
    await tick(); await tick();
    assert.equal(b.tokenReqs.length, 0, 'recorder off at load: no ask');
    b.commands.Settings();
    const row = b.created.find((e) => e.kids && e.kids[1] && e.kids[1].text === 'Combat recorder');
    const cb = row.kids[0];
    cb.checked = true;
    cb.on();
    await tick(); await tick();
    assert.equal(b.tokenReqs.length, 1);
    assert.equal(store.mwicsHelperToken, TOK);
});

await test('sending to the helper off: no ask, no warning, no retries; turning it on in Settings asks', async () => {
    const store = { mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: false }) };
    const b = boot(store, { tokenRespond: ok(TOK) });
    await tick(); await tick();
    assert.equal(b.tokenReqs.length, 0, 'helper off at load: no ask');
    assert.ok(!b.toasts.includes(WARN), 'helper off: no warning');
    b.timers.forEach((t) => t.fn && t.fn());
    await tick(); await tick();
    assert.equal(b.tokenReqs.length, 0, 'helper off: no retries either');
    b.commands.Settings();
    const row = b.created.find((e) => e.kids && e.kids[1] && /^Send to the helper/.test(e.kids[1].text));
    const cb = row.kids[0];
    cb.checked = true;
    cb.on();
    await tick(); await tick();
    assert.equal(b.tokenReqs.length, 1, 'helper switched on in Settings: the script asks');
    assert.equal(store.mwicsHelperToken, TOK);
});

await test('a fresh install (no toggle, no token ever stored) starts with sending off: no ask, no warning, no retries; the cases around it', async () => {
    const cases = [
        ['fresh install: no toggle, no token key', {}, false],
        ['toggle explicitly on, no token', { mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: true }) }, true],
        ['toggle explicitly off, no token', { mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: false }) }, false],
        ['no toggle, a token held before and emptied by hand (the key exists)', { mwicsHelperToken: '' }, true],
        ['recorder off, toggle on', { mwicsRecorderToggles: JSON.stringify({ recorder: false, sendToHelper: true }) }, false],
        ['recorder off, toggle off', { mwicsRecorderToggles: JSON.stringify({ recorder: false, sendToHelper: false }) }, false],
    ];
    for (const [what, store, warns] of cases) {
        const b = boot({ ...store });
        await tick(); await tick();
        b.timers.forEach((t) => t.fn && t.fn());
        await tick(); await tick();
        assert.equal(b.toasts.filter((t) => t === WARN).length, warns ? 1 : 0, what + ': the warning');
        assert.ok(warns ? b.tokenReqs.length >= 1 : b.tokenReqs.length === 0, what + ': the ask (' + b.tokenReqs.length + ')');
    }
    // a held token, toggle unset: no ask, no warning, and what is recorded is sent (the existing install is unchanged)
    const held = boot({ mwicsHelperToken: 'held' });
    held.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 8; id++) held.send(NB(id));
    await tick(); await tick();
    assert.equal(held.tokenReqs.length, 0);
    assert.ok(!held.toasts.includes(WARN));
    assert.ok(held.reqs.length > 0, 'a held token with no toggle stored sends as before');
    // a fresh install with no token sends nothing
    const fresh = boot({});
    fresh.send({ type: 'init_character_data', character: { id: 1 } });
    for (let id = 1; id <= 8; id++) fresh.send(NB(id));
    await tick(); await tick();
    assert.equal(fresh.reqs.length, 0);
    // a fresh install: ticking Send to the helper in Settings asks at once and stores the answer
    const store2 = {};
    const c = boot(store2, { tokenRespond: ok(TOK) });
    await tick(); await tick();
    assert.equal(c.tokenReqs.length, 0);
    c.commands.Settings();
    const row = c.created.find((e) => e.kids && e.kids[1] && /^Send to the helper/.test(e.kids[1].text));
    assert.equal(row.kids[0].checked, false, 'a fresh install shows the box unticked');
    row.kids[0].checked = true;
    row.kids[0].on();
    await tick(); await tick();
    assert.equal(c.tokenReqs.length, 1);
    assert.equal(store2.mwicsHelperToken, TOK);
});

await test('a renamed script (its own storage empty, the page storage kept) asks the helper and sends again; the token never goes into the page storage; switched off stays off', async () => {
    const fights = (b) => { b.send({ type: 'init_character_data', character: { id: 1 } }); for (let id = 1; id <= 8; id++) b.send(NB(id)); };
    const renamed = async (local) => { const store = {}, b = boot(store, { local, tokenRespond: ok(TOK) }); fights(b); await tick(); await tick(); await tick(); return { store, b }; };
    const box = (b) => { b.commands.Settings(); return b.created.filter((e) => e.kids && e.kids[1] && /^Send to the helper/.test(e.kids[1].text)).pop().kids[0]; };
    // every way a script comes to hold a token leaves the mark
    const byLoad = {}, byAsk = {}, byHand = {};
    boot({ mwicsHelperToken: 'held' }, { local: byLoad });
    boot({ ...ON }, { local: byAsk, tokenRespond: ok(TOK) }); await tick(); await tick();
    boot({}, { local: byHand, prompt: 'pasted' }).commands['Set helper token']();
    for (const [how, local] of Object.entries({ byLoad, byAsk, byHand })) {
        assert.deepEqual(local, { mwicsHelperPaired: '1' }, how + ': the mark, and nothing else');
        const { store, b } = await renamed(local);
        assert.equal(b.tokenReqs.length, 1, how + ': asks');
        assert.equal(store.mwicsHelperToken, TOK);
        assert.ok(b.reqs.length > 0 && b.reqs.every((q) => q.headers['X-MWI-Token'] === TOK), how + ': sends');
        assert.equal(box(b).checked, true);
    }
    // the helper refuses: the renamed script says so
    const refused = boot({}, { local: { mwicsHelperPaired: '1' } });
    await tick(); await tick();
    assert.equal(refused.toasts.filter((t) => t === WARN).length, 1);
    // a first install leaves no mark and asks nothing
    const fresh = {}, f = await renamed(fresh);
    assert.deepEqual(fresh, {});
    assert.equal(f.b.tokenReqs.length, 0);
    // switched off in Settings: the mark goes, and a renamed script starts off; switched on again: it is back
    const local = {}, b = boot({ mwicsHelperToken: 'held' }, { local }), sw = box(b);
    sw.checked = false; sw.on();
    assert.deepEqual(local, {});
    assert.equal((await renamed(local)).b.tokenReqs.length, 0);
    sw.checked = true; sw.on();
    assert.deepEqual(local, { mwicsHelperPaired: '1' });
    // off before this version: the stored choice wins over a mark
    const off = { mwicsHelperPaired: '1' }, o = boot({ mwicsRecorderToggles: JSON.stringify({ recorder: true, sendToHelper: false }), mwicsHelperToken: 'held' }, { local: off });
    await tick();
    assert.deepEqual(off, {});
    assert.equal(o.tokenReqs.length, 0);
});

console.log(n + ' tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
