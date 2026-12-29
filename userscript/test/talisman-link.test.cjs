// Node test: the live link between the game page and the Talisman planner window (userscript/mwics-exporter.user.js createTalismanLink, talismanLinkState, the relay on
// the simulator page), with a made clock and a made script storage. Invented characters only. The planner's own end in the built page: tools/test/talisman-window-page.mjs.
// Run: node userscript/test/talisman-link.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const file = path.join(__dirname, '..', 'mwics-exporter.user.js'), SRC = fs.readFileSync(file, 'utf8');
const { LINK, createTalismanLink, talismanLinkState } = require(file);

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok - ' + name); };
const plain = (v) => JSON.parse(JSON.stringify(v));
const line = (text) => { const [id, g] = text.split(':'); return { hrid: '/talisman_modifiers/' + id, grade: Number(g) }; };
const held = (id, slot, lines, pending) => ({ id, talismanTypeHrid: '/talisman_types/combat', slotIndex: slot, lockedModifierHrid: '', modifiers: lines.split(' ').map(line), pendingModifiers: pending ? pending.split(' ').map(line) : [] });

// ---- the state told ----
const BELT = '/items/dragon_belt', who = { id: 7, name: 'Aster' };
const state = (list, coin, belt = BELT) => talismanLinkState({ list, belt, from: 'game' }, who, coin, null);
test('a state: the equipped talismans, the waiting roll with them, the belt and the Coin', () => {
    const s = state([held(1, 1, 'echo:2 armor:1', 'smite:3 armor:1'), held(9, 0, 'threat:6')], 500);
    assert.deepEqual([s.id, s.name, s.belt, s.coin, s.talismans.length], ['7', 'Aster', BELT, 500, 1]);
    assert.equal(s.talismans[0].pending[0].hrid, '/talisman_modifiers/smite');
});
test('its sig changes with a line, a waiting roll, a lock, a slot or the belt, and not with the Coin or a talisman in the bag', () => {
    const sig = (list, coin, belt) => state(list, coin, belt).sig, base = sig([held(1, 1, 'echo:2')], 1);
    assert.equal(sig([held(1, 1, 'echo:2'), held(9, 0, 'threat:6')], 2), base);
    const others = [sig([held(1, 1, 'echo:3')]), sig([held(1, 1, 'echo:2', 'smite:1')]), sig([{ ...held(1, 1, 'echo:2'), lockedModifierHrid: '/talisman_modifiers/echo' }]), sig([held(1, 2, 'echo:2')]), sig([held(1, 1, 'echo:2')], 1, null), sig([held(2, 1, 'echo:2')])];
    assert.equal(new Set([base, ...others]).size, 7);
});
test('no state while the talismans or the character are not known', () => {
    assert.equal(talismanLinkState({ list: [], belt: null, from: null }, who, 1, null), null);
    assert.equal(talismanLinkState({ list: [], belt: null, from: 'game' }, null, 1, null), null);
});

// ---- the game page's end ----
function link(kept = {}) {
    const timers = [], sent = [], l = { t: 1000, sent, changes: 0 };
    l.link = createTalismanLink({ now: () => l.t, send: (m) => sent.push(plain(m)), load: (id) => kept[id] || null, save: (id, a) => { kept[id] = plain(a); }, changed: () => { l.changes++; },
        later: (fn, ms) => { const x = { at: l.t + ms, fn }; timers.push(x); return () => { x.fn = null; }; } });
    l.pass = (ms) => { const end = l.t + ms; for (;;) { const next = timers.filter((x) => x.fn && x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!next) break; l.t = Math.max(l.t, next.at); const { fn } = next; next.fn = null; fn(); } l.t = end; };
    l.say = (more) => l.link.take({ v: LINK.V, id: '7', sig: sent.at(-1).sig, state: 'answer', kind: 'done', ...more });
    l.shows = () => { const v = l.link.view(); return [v.state, v.answer ? v.answer.kind : null]; };
    return l;
}
const A = [held(1, 1, 'echo:2')], ROLLED = [held(1, 1, 'echo:2', 'smite:3')];
test('nothing is shown before the talismans are known', () => assert.deepEqual(link().shows(), ['none', null]));
test('a change is told at once and shows "working"; the answer to it shows; the next change drops that answer', () => {
    const l = link();
    l.link.update(state(A, 5));
    assert.deepEqual([l.sent.length, l.shows()], [1, ['working', null]]);
    l.say();
    assert.deepEqual(l.shows(), ['answer', 'done']);
    l.link.update(state(A, 5));
    assert.equal(l.sent.length, 1);
    l.link.update(state(ROLLED, 5));
    assert.deepEqual([l.sent.length, l.shows()], [2, ['working', null]]);
});
test('an answer to an older state is dropped, also when it comes late; so is one for another character', () => {
    const l = link();
    l.link.update(state(A)); const old = l.sent[0].sig;
    l.link.update(state(ROLLED));
    l.say({ sig: old }); l.say({ id: '8' }); l.say({ v: 99 });
    assert.deepEqual(l.shows(), ['working', null]);
    l.say({ kind: 'keep' });
    assert.deepEqual(l.shows(), ['answer', 'keep']);
});
test('no planner page: asked twice, then "closed"; one that opens is told the state', () => {
    const l = link();
    l.link.update(state(A));
    l.pass(2 * LINK.REPLY_MS + 1);
    assert.deepEqual([l.sent.length, l.shows()], [LINK.TRIES, ['closed', null]]);
    l.pass(3600000);
    assert.equal(l.sent.length, LINK.TRIES);
    l.link.take({ v: LINK.V, ask: true });
    assert.equal(l.sent.length, LINK.TRIES + 1);
    l.say();
    assert.deepEqual(l.shows(), ['answer', 'done']);
});
test('the planner closes: "closed", and the last answer stays with its time as long as the talismans are the same', () => {
    const kept = {}, l = link(kept);
    l.link.update(state(A)); l.t = 5000; l.say();
    l.link.take({ v: LINK.V, gone: true });
    l.pass(2 * LINK.REPLY_MS + 1);
    assert.deepEqual([l.shows(), l.link.view().answer.at], [['closed', 'done'], 5000]);
    const next = link(kept); // the game page loaded again
    next.link.update(state(A));
    assert.deepEqual(next.shows(), ['working', 'done']);
    next.link.update(state(ROLLED));
    assert.equal(next.link.view().answer, null);
});
test('working or measuring: asked again after a while, so a page that ended without a word is found out', () => {
    const l = link();
    l.link.update(state(A)); l.say({ state: 'measure', running: true, left: 60 });
    assert.equal(l.link.view().state, 'measure');
    l.pass(LINK.WORKING_MS - 1); assert.equal(l.sent.length, 1);
    l.pass(2 * LINK.REPLY_MS + 2);
    assert.equal(l.link.view().state, 'closed');
});
test('a planner page that shows another player says so, but does not hide the answer of a second one', () => {
    const l = link();
    l.link.update(state(A)); l.say({ state: 'other', shown: 'Briar' });
    assert.deepEqual([l.link.view().state, l.link.view().message.shown], ['other', 'Briar']);
    l.say(); l.say({ state: 'other', shown: 'Briar' });
    assert.deepEqual(l.shows(), ['answer', 'done']);
});
test('Coin alone is told at most every 30 s, and to no closed planner', () => {
    const l = link();
    l.link.update(state(A, 1)); l.say();
    for (let c = 2; c < 12; c++) { l.pass(1000); l.link.update(state(A, c)); }
    assert.equal(l.sent.length, 1);
    l.pass(LINK.COIN_MS - 10000 + 1);
    assert.deepEqual([l.sent.length, l.sent[1].coin, l.shows()], [2, 11, ['answer', 'done']]);
    l.pass(2 * LINK.REPLY_MS + 1);
    for (let c = 20; c < 30; c++) { l.pass(LINK.COIN_MS); l.link.update(state(A, c)); }
    assert.deepEqual([l.sent.length, l.link.view().state], [3, 'closed']);
});

// ---- the script itself, one instance a tab over one storage whose changes every tab hears ----
function browser({ listeners = true } = {}) {
    const store = {}, heard = [];
    const tab = (hostname, { planner = true } = {}) => {
        class ME { constructor(d, url) { this._d = d; this.currentTarget = { url }; } get data() { return this._d; } }
        class CE { constructor(type, { detail }) { this.type = type; this.detail = detail; } }
        const events = {}, leaving = [], el = () => ({ style: {}, remove() {}, appendChild() {}, addEventListener() {}, set textContent(v) {} });
        const document = { body: { appendChild() {} }, documentElement: {}, createElement: el, createTextNode: () => ({}), visibilityState: 'visible', getElementById: (id) => (id === 'talismanModal' && planner ? {} : null),
            addEventListener: (type, fn) => { (events[type] ||= []).push(fn); }, dispatchEvent: (e) => { for (const fn of events[e.type] || []) fn(e); } };
        const sandbox = { console, setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, document, CustomEvent: CE, location: { hostname }, Blob: class {}, URL: {},
            unsafeWindow: { MessageEvent: ME, addEventListener: (type, fn) => { if (type === 'pagehide') leaving.push(fn); } }, GM_registerMenuCommand() {}, GM_setClipboard() {}, GM_xmlhttpRequest() {},
            GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { const was = store[k]; if (was === v) return; store[k] = v; for (const h of heard) if (h.key === k) h.fn(k, was, v, h.sandbox !== sandbox); },
            ...(listeners ? { GM_addValueChangeListener: (key, fn) => heard.push({ key, fn, sandbox }) } : {}) };
        vm.runInNewContext(SRC, sandbox);
        return { document, CE, game: (id, msg) => new ME(JSON.stringify(msg), 'wss://api.milkywayidle.com/ws?characterId=' + id).data, leave: () => leaving.forEach((f) => f()) };
    };
    return { store, tab };
}
const init = (id, name, list, coin) => ({ type: 'init_character_data', character: { id, name }, characterTalismans: list, characterItems: [{ id: 1, itemHrid: BELT, itemLocationHrid: '/item_locations/belt', count: 1 }, { id: 2, itemHrid: '/items/coin', itemLocationHrid: '/item_locations/inventory', count: coin }] });
test('a roll in the game reaches the planner page, and its answer the storage of that character alone', () => {
    const b = browser(), one = b.tab('www.milkywayidle.com'), two = b.tab('www.milkywayidle.com'), page = b.tab('ramlock.github.io'), got = [];
    page.document.addEventListener(LINK.FROM_GAME, (e) => got.push(JSON.parse(e.detail)));
    const say = (body) => page.document.dispatchEvent(new page.CE(LINK.TO_GAME, { detail: JSON.stringify({ v: LINK.V, ...body }) }));
    one.game(7, init(7, 'Aster', A, 900)); two.game(8, init(8, 'Briar', A, 100));
    assert.deepEqual(got.map((m) => [m.id, m.name, m.coin, m.belt]), [['7', 'Aster', 900, BELT], ['8', 'Briar', 100, BELT]]);
    one.game(7, { type: 'talismans_updated', endCharacterTalismans: ROLLED, deletedTalismanIds: [] });
    assert.deepEqual([got.length, got[2].id, got[2].talismans[0].pending.length], [3, '7', 1]);
    say({ id: '7', sig: got[2].sig, state: 'answer', kind: 'keep', useNew: true });
    assert.equal(JSON.parse(b.store['mwicsTalismanAnswer.7']).useNew, true);
    assert.equal(b.store['mwicsTalismanAnswer.8'], undefined);
    say({ ask: true });
    assert.deepEqual(got.slice(3).map((m) => m.id), ['7', '8']);
    one.leave();
    assert.deepEqual([got.at(-1).id, got.at(-1).bye], ['7', true]);
});
test('the test server\'s character is another one, and a page without the planner window is told nothing', () => {
    const b = browser(), game = b.tab('test.milkywayidle.com'), page = b.tab('ramlock.github.io'), other = b.tab('localhost', { planner: false }), got = [], none = [];
    page.document.addEventListener(LINK.FROM_GAME, (e) => got.push(JSON.parse(e.detail))); other.document.addEventListener(LINK.FROM_GAME, (e) => none.push(e));
    game.game(7, init(7, 'Aster', A, 1));
    assert.deepEqual([got[0].id, none.length], ['test:7', 0]);
});
test('a script manager without GM_addValueChangeListener: no link, and the recorder still follows the talismans', () => {
    const b = browser({ listeners: false }), game = b.tab('www.milkywayidle.com'); b.tab('ramlock.github.io');
    game.game(7, init(7, 'Aster', A, 1));
    assert.equal(b.store[LINK.GAME_KEY], undefined);
    assert.equal(JSON.parse(b.store['mwicsTalismans.7']).list.length, 1);
});
console.log(n + ' tests passed');
