// Node test for the live damage panel of userscript/mwics-exporter.user.js: what it counts (createDamageModel, fed by the recorder's watcher) and how the
// browser side wires it (switch, several tabs, an error inside it). How it looks and behaves on a page: damage-panel-page.test.mjs.
// Run: node userscript/test/damage-panel.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'mwics-exporter.user.js'), 'utf8');
const mod = { exports: {} };
vm.runInNewContext(SRC, { module: mod, console });
const { createRecorder, manyStarts, createDamageModel, sortDamageRows, panelLabels, PANEL_LABELS, PANEL, REC, createHitLog, compactNumber, niceStep, timeStep, plainName, helpTable } = mod.exports;
const plain = (x) => JSON.parse(JSON.stringify(x));

const BIG = 1e12;
const unit = (o) => ({ currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatDetails: { combatStats: {} }, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
const battle = (id, ids, hp, extra) => ({ type: 'new_battle', battleId: id, combatStartTime: 'run', players: ids.map((c) => unit({ character: { id: c, name: 'P' + c } })), monsters: [{ ...unit({ currentHitpoints: hp || BIG, maxHitpoints: hp || BIG }), hrid: '/monsters/m' }], ...extra });

// A recorder with a model watching it, driven by game messages. hit(slot, dmg) is one action of that player that takes dmg from the monster (0 = a miss).
const CLIENT = { actionDetailMap: { 'zone-a': { category: '/action_categories/combat/zones' }, 'dungeon-a': { category: '/action_categories/combat/dungeons' } } };
function rig(o) {
    o = o || {};
    const store = o.store || {}, r = createRecorder({});
    const place = { v: o.place === undefined ? 'zone-a' : o.place };
    const m = createDamageModel({ place: () => place.v, load: (id) => store[id], save: (id, s) => { store[id] = s === null ? null : plain(s); },
        self: () => r.state.selfId, auto: () => x.auto, manyStarts: (p) => manyStarts(p, CLIENT), loadLast: (id) => store['last' + id], saveLast: (id, s) => { store['last' + id] = s === null ? null : plain(s); } });
    if (o.watch !== false) r.watch(m.watch);
    const s = { t: o.t || 1700000000000, id: 0, hp: 0, atk: [], dmg: 0 };
    const x = {
        r, m, store, place, s, auto: !!o.auto,
        init: (id) => r.handle({ type: 'init_character_data', character: { id } }, s.t),
        wait: (ms) => { s.t += ms; },
        fight: (ids, hp, extra) => { s.id++; s.hp = hp || BIG; s.atk = ids.map(() => 0); s.dmg = 0; r.handle(battle(s.id, ids, s.hp, extra), s.t); },
        again: (ids, extra) => { s.atk = ids.map(() => 0); s.dmg = 0; r.handle(battle(s.id, ids, s.hp, extra), s.t); }, // the same battle sent again, as after a reconnect
        hit: (slot, dmg, also) => { s.atk[slot] = (s.atk[slot] || 0) + 1; x.raw({ [slot]: { atkCounter: s.atk[slot], isAutoAtk: true } }, dmg, also); },
        raw: (pMap, dmg, also) => { s.hp -= dmg; r.handle({ type: 'battle_updated', battleId: s.id, pMap, mMap: { 0: { cHP: s.hp, dmgCounter: ++s.dmg, ...also } } }, s.t); },
        idle: () => r.handle({ type: 'battle_updated', battleId: s.id, pMap: {}, mMap: {} }, s.t),
        view: (span, id) => { const v = m.view(span, s.t, id); return v && addsUp(plain(v), span); },
    };
    if (o.self !== null) x.init(o.self || 1);
    return x;
}
// Whatever is shown, the line's points and the details add up to the bars, and the points to the time.
const sum = (l, of) => l.reduce((a, x) => a + of(x), 0);
function addsUp(v, span) {
    const p = v.line.points, same = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, b), what + ': ' + a + ' is not ' + b);
    v.rows.forEach((r, i) => same(sum(p, (x) => x.dealt[i]), r.dealt, 'the line of ' + r.name));
    same(sum(p, (x) => x.ms), v.ms, 'the time of the line'); same(p[p.length - 1].at, v.ms, 'its end');
    assert.ok(p.length === 1 || p.every((x) => x.ms >= v.line.step), 'no point shorter than the step');
    if (span === 'session') v.rows.forEach((r, i) => assert.ok(Math.abs(p[p.length - 1].rates[i] - r.rate) < 1e-9 * Math.max(1, r.rate), 'a session line ends at its bar: ' + r.name));
    if (v.detail) { const d = v.detail, r = v.rows[d.slot]; same(sum(d.by, (x) => x.dealt), r.dealt, 'by ability'); same(sum(d.foes, (x) => x.dealt), r.dealt, 'by enemy'); same(sum(d.mates, (x) => x.dealt), r.dealt - r.own, "teammates' buffs"); }
    return v;
}
const dealt = (v) => Object.fromEntries(v.rows.map((r) => [r.name, r.dealt]));

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, a + ' is not ' + b);
let n = 0;
async function test(name, fn) { await fn(); n++; console.log('ok - ' + name); }

(async () => {
await test('the rows and "Not attributed" add up to all the damage dealt, and match the recorder', () => {
    const x = rig();
    x.fight([1, 2, 3]);
    let sum = 0;
    for (let i = 0; i < 300; i++) { const d = (i * 37) % 11 === 0 ? 0 : 50 + (i * 7919) % 900; sum += d; x.wait(200); x.hit(i % 3, d); }
    x.raw({}, 777); sum += 777;                                                                         // nobody acted in that update
    x.raw({ 0: { atkCounter: 999, isAutoAtk: true }, 1: { atkCounter: 999, isAutoAtk: true } }, 333); sum += 333; // two did
    const v = x.view('fight'), enc = x.r.state.cur;
    assert.equal(v.other, 1110);
    assert.equal(v.rows.reduce((a, r) => a + r.dealt, 0) + v.other, sum);
    assert.equal(v.total, sum);
    assert.deepEqual(v.rows.map((r) => r.dealt), enc.players.map((p) => p.dealt.total));
    assert.ok(Math.abs(v.rows.reduce((a, r) => a + r.share, 0) + v.otherShare - 1) < 1e-12, 'the shares add up to 1');
});

await test('damage a second is over the fight for "this fight" and over the fights one after the other for the session', () => {
    const x = rig();
    x.fight([1, 2]);
    x.wait(10000); x.hit(0, 5000); x.hit(1, 2000);
    let v = x.view('fight');
    assert.equal(v.ms, 10000); assert.deepEqual(v.rows.map((r) => r.rate), [500, 200]); assert.equal(v.rate, 700);
    x.wait(3000); x.fight([1, 2]); // 13 s from one start to the next
    x.wait(7000); x.hit(0, 1000);
    v = x.view('session');
    assert.equal(v.ms, 20000); assert.equal(v.fights, 2);
    assert.deepEqual(dealt(v), { P1: 6000, P2: 2000 }); assert.deepEqual(v.rows.map((r) => r.rate), [300, 100]);
});

await test('a miss is no damage and makes no row go missing', () => {
    const x = rig();
    x.fight([1, 2]); x.wait(1000); x.hit(1, 0);
    assert.deepEqual(dealt(x.view('fight')), { P1: 0, P2: 0 });
    assert.equal(x.view('fight').other, 0);
});

await test('damage taken by the players is not counted', () => {
    const x = rig();
    x.fight([1]); x.wait(1000);
    x.r.handle({ type: 'battle_updated', battleId: 1, pMap: { 0: { cHP: 400, dmgCounter: 1 } }, mMap: { 0: { atkCounter: 1, isAutoAtk: true } } }, x.s.t);
    assert.equal(x.view('fight').total, 0);
});

await test('hits past the ' + REC.MAX_HITS + ' a fight stores are counted in full', () => {
    const x = rig();
    x.fight([1, 2]);
    const N = REC.MAX_HITS + 500;
    for (let i = 0; i < N; i++) { if (i % 10 === 0) x.wait(1); x.hit(i % 2, 3); }
    assert.equal(x.view('fight').total, 3 * N);
    x.wait(3000); x.fight([1, 2]);
    assert.equal(x.r.state.encounters[0].hits.n, REC.MAX_HITS, 'the stored list did stop');
    assert.equal(x.view('session').total, 3 * N);
});

await test('a page reload mid-fight: waiting, the broken fight is not counted, the session goes on', () => {
    const a = rig();
    a.fight([1, 2]); a.wait(8000); a.hit(0, 800); a.wait(2000);
    a.fight([1, 2]); a.wait(5000); a.hit(1, 5555);               // cut off by the reload
    const b = rig({ store: a.store, t: a.s.t + 4000 });          // a new page: same storage
    b.r.handle({ type: 'battle_updated', battleId: 2, pMap: { 1: { atkCounter: 9, isAutoAtk: true } }, mMap: { 0: { cHP: 5, dmgCounter: 9 } } }, b.s.t);
    assert.equal(b.view('fight'), null); assert.equal(b.view('session'), null);
    b.s.id = 2; b.wait(3000); b.fight([1, 2]); b.wait(4000); b.hit(1, 400); // the game counts on: battle 3
    assert.deepEqual(dealt(b.view('fight')), { P1: 0, P2: 400 });
    const v = b.view('session');
    assert.deepEqual(dealt(v), { P1: 800, P2: 400 }); assert.equal(v.ms, 14000); assert.equal(v.fights, 2);
});

await test('a player joining mid-fight: no row and no credit until the next fight, then over their own time only', () => {
    const x = rig();
    x.fight([1]); x.wait(10000); x.hit(0, 1000);
    x.raw({ 1: { atkCounter: 1, isAutoAtk: true } }, 250);       // slot 1 is not in the fight the game announced
    let v = x.view('fight');
    assert.deepEqual(dealt(v), { P1: 1000 }); assert.equal(v.other, 250);
    x.wait(2000); x.fight([1, 2]); x.wait(5000); x.hit(1, 500);
    v = x.view('session');
    assert.deepEqual(dealt(v), { P1: 0, P2: 500 }); assert.equal(v.rows[1].rate, 100, '500 over the 5 s they were there'); assert.equal(v.fights, 1);
});

await test('"this fight" keeps the finished fight until the next one has run 3 s', () => {
    const x = rig();
    x.fight([1]); x.wait(9000); x.hit(0, 900); x.wait(3000);
    x.fight([1]); x.wait(1000); x.hit(0, 10); x.wait(1999);
    assert.equal(x.view('fight').total, 900); assert.equal(x.view('fight').ms, 12000);
    x.wait(1);
    assert.equal(x.view('fight').total, 10); assert.equal(x.view('fight').ms, 3000);
});

await test('the wait for the next fight counts, a pause does not', () => {
    const x = rig();
    x.fight([1]); x.wait(10000); x.hit(0, 100); x.wait(4500);
    assert.equal(x.view('fight').ms, 14500, 'the clock runs on while the next fight is due');
    x.wait(3600000);
    assert.equal(x.view('fight').ms, 10000 + PANEL.IDLE_MS); assert.equal(x.m.ticking(x.s.t), false);
    x.fight([1]);
    assert.equal(x.view('session').ms, 10000 + PANEL.IDLE_MS);
    assert.equal(x.m.ticking(x.s.t), true);
});

await test('a battle the game sends again after a reconnect is one fight: damage and time of both parts, the time away only up to the limit', () => {
    const x = rig();
    x.fight([1, 2]); x.wait(10000); x.hit(0, 1000); x.hit(1, 300);
    x.wait(5000); x.again([1, 2]);                                     // 5 s away, under the limit: it counts
    x.wait(4000); x.hit(0, 500);
    let v = x.view('session');
    assert.equal(v.fights, 1); assert.equal(v.ms, 19000); assert.deepEqual(dealt(v), { P1: 1500, P2: 300 });
    v = x.view('fight');
    assert.equal(v.ms, 19000); assert.deepEqual(dealt(v), { P1: 1500, P2: 300 });
    x.wait(60000); x.again([1, 2]);                                    // a minute away: IDLE_MS of it counts, as for any pause
    x.wait(2000); x.hit(1, 700);
    v = x.view('session');
    assert.equal(v.fights, 1); assert.equal(v.ms, 19000 + PANEL.IDLE_MS + 2000); assert.deepEqual(dealt(v), { P1: 1500, P2: 1000 });
    x.wait(3000); x.fight([1, 2]); x.wait(1000); x.hit(0, 10);
    v = x.view('session');
    assert.equal(v.fights, 2, 'the next battle is the second'); assert.equal(v.ms, 19000 + PANEL.IDLE_MS + 2000 + 3000 + 1000);
    assert.deepEqual(dealt(v), { P1: 1510, P2: 1000 });
    assert.equal(x.store[1].fights, 1); assert.deepEqual(x.store[1].dealt, { 1: 1500, 2: 1000 });
});

await test('only the same battle of the same run is joined: the same number in a new run, or no run time, is a new fight; "New session" keeps the part before it out', () => {
    const two = (extra) => { const x = rig(); x.fight([1, 2], 0, extra && 'combatStartTime' in extra && extra.combatStartTime === undefined ? extra : undefined); x.wait(4000); x.hit(0, 100); x.wait(1000); x.again([1, 2], extra); x.wait(1000); return x.view('session').fights; };
    assert.equal(two(), 1);
    assert.equal(two({ combatStartTime: 'another run' }), 2);
    assert.equal(two({ combatStartTime: undefined }), 2);
    const x = rig();
    x.fight([1]); x.wait(4000); x.hit(0, 100); x.m.newSession(); x.wait(1000); x.again([1]); x.wait(1000); x.hit(0, 7);
    assert.deepEqual(dealt(x.view('session')), { P1: 7 });
});

await test('the session starts over at a zone or party change and at the button, not at a level-up or a new run of the same zone', () => {
    const x = rig(), go = (ids, extra) => { x.wait(3000); x.fight(ids, 0, extra); x.wait(1000); x.hit(0, 100); return x.view('session'); };
    assert.equal(go([1, 2]).total, 100);
    assert.equal(go([1, 2]).total, 200);
    const up = battle(0, [1, 2]).players.map((p) => ({ ...p, combatDetails: { attackLevel: 90, combatStats: {} } }));
    assert.equal(go([1, 2], { players: up }).total, 300, 'a level-up goes on');
    assert.equal(go([1, 2], { combatStartTime: 'run 2' }).total, 400, 'stopping and starting the same zone goes on');
    assert.equal(go([2, 1]).total, 500, 'the same party in another order goes on');
    x.place.v = 'zone-b';
    assert.equal(go([2, 1]).total, 100, 'another zone');
    x.place.v = null;
    assert.equal(go([2, 1]).total, 200, 'the zone is not known: no reason to start over');
    x.place.v = 'zone-b';
    assert.equal(go([2, 1]).total, 300);
    assert.equal(go([2, 1, 3]).total, 100, 'another party');
    x.m.newSession();
    assert.equal(x.view('session'), null, 'the fight under way is not part of the new session');
    assert.equal(x.view('fight').total, 100, 'and still shows as this fight');
    const v = go([2, 1, 3]);
    assert.equal(v.total, 100); assert.equal(v.fights, 1);
});

await test('combat stopped and started again: a new session by itself, and the one before stays readable, after a reload too, until the next one ends; off: it goes on', () => {
    const go = (x, run, dmg, ids = [1, 2]) => { x.wait(3000); x.fight(ids, 0, { combatStartTime: run }); x.wait(1000); x.hit(0, dmg); };
    const x = rig({ auto: true }); assert.equal(x.m.hasLast(), false); assert.equal(x.view('last'), null);
    go(x, 'run', 100); go(x, 'run', 40); x.wait(2000); x.again([1, 2], { combatStartTime: 'run' }); x.wait(1000); x.hit(1, 7); assert.equal(x.view('session').total, 147, 'a reconnect is no restart'); assert.equal(x.m.hasLast(), false);
    const was = plain(x.view('session', '1')); go(x, 'run 2', 5);
    assert.deepEqual([x.view('session').total, x.view('session').fights], [5, 1], 'a new session'); let v = x.view('last', '1');
    assert.deepEqual([v.total, v.fights, dealt(v)], [147, 2, { P1: 140, P2: 7 }], 'nothing of the one before is lost'); assert.equal(v.end, x.s.t - 4000, 'its last message'); assert.deepEqual(v.detail.by, was.detail.by.map((b) => ({ ...b, rate: b.dealt / (v.ms / 1000) })));
    // loaded again with the same combat under way: no restart, and the last session is still there, before any fight too
    const y = rig({ auto: true, store: plain(x.store), t: x.s.t + 9000 }); assert.equal(y.view('last').total, 147, 'before any fight'); assert.equal(y.view('fight'), null); y.s.id = 50; go(y, 'run 2', 1); assert.equal(y.view('last').total, 147); assert.equal(y.view('session').fights, 1, 'the fight a reload broke off is not in it');
    go(y, 'run 2', 1); go(y, 'run 3', 9); assert.equal(y.view('last').total, 2, 'the next one that ends takes its place');
    // stopped and started while the page was closed: the saved session ends
    const z = rig({ auto: true, store: plain(y.store), t: y.s.t + 9000 }); go(z, 'run 3', 2); go(z, 'run 3', 3); const saved = plain(z.store), w = rig({ auto: true, store: saved, t: z.s.t }); go(w, 'run 4', 1); assert.deepEqual([w.view('last').total, w.view('last').rows.map((r) => r.name)], [2, ['P1', 'P2']]);
    const off = rig({}); go(off, 'run', 100); go(off, 'run 2', 50); assert.equal(off.view('session').total, 150, 'off'); off.auto = true; go(off, 'run 2', 1); assert.equal(off.view('session').total, 151, 'switched on: the combat under way goes on'); go(off, 'run 3', 1); assert.equal(off.view('session').total, 1);
    go(x, 'run 2', 1); const held = plain(x.store[1]); delete held.run; const o = rig({ auto: true, store: { 1: held }, t: x.s.t }); go(o, 'run 9', 1); assert.equal(o.view('session').total, held.dealt[1] + 1, 'saved by an older version: it goes on'); go(o, 'run 10', 1); assert.equal(o.view('session').total, 1);
});

await test('the Labyrinth and dungeons: each room has its own start of combat, a run may have, and they stay one session; going there and back to the same zone ends one each time', () => {
    const go = (x, run, dmg) => { x.wait(3000); x.fight([1, 2], 0, { combatStartTime: run }); x.wait(1000); x.hit(0, dmg); }, now = (x) => [x.view('session').total, x.view('session').fights];
    const x = rig({ auto: true }); x.place.v = 'labyrinth';
    go(x, 'room 1', 1); go(x, 'room 2', 10); go(x, 'room 3', 100); assert.deepEqual(now(x), [111, 3]); assert.equal(x.m.hasLast(), false);
    x.place.v = null; go(x, 'room 4', 1000); assert.deepEqual(now(x), [1111, 4], 'the place is not known for a moment');
    const d = rig({ auto: true }); d.place.v = 'dungeon-a T1'; go(d, 'run 1', 1); go(d, 'run 2', 10); assert.deepEqual(now(d), [11, 2], 'the runs of a dungeon too'); assert.equal(d.m.hasLast(), false);
    d.place.v = 'dungeon-a T2'; go(d, 'run 3', 5); assert.deepEqual([now(d), d.view('last').total], [[5, 1], 11], 'another tier ends it');
    const y = rig({ auto: true }); y.place.v = 'zone-a'; go(y, 'run', 5); go(y, 'run', 6);
    y.place.v = 'labyrinth'; go(y, 'room 1', 20); assert.equal(y.view('last').total, 11, 'the zone ends at the place change'); go(y, 'room 2', 30); assert.deepEqual(now(y), [50, 2]); assert.equal(y.view('last').total, 11);
    y.place.v = 'zone-a'; go(y, 'run 2', 7); assert.deepEqual(now(y), [7, 1]); assert.deepEqual([y.view('last').total, y.view('last').fights], [50, 2], 'the whole Labyrinth, not its last room');
    go(y, 'run 3', 8); assert.deepEqual([now(y), y.view('last').total], [[8, 1], 7], 'in a zone a stop and start still ends it');
});

await test('"New session": the fight under way is in the session that ended, as far as it came; another zone or party ends one too; one with no damage does not take its place', () => {
    const x = rig({ auto: true }); x.fight([1, 2]); x.wait(1000); x.hit(0, 100); x.wait(3000); x.fight([1, 2]); x.wait(3000); x.hit(1, 30); x.m.newSession(x.s.t, null);
    assert.deepEqual([x.view('last').total, x.view('last').fights, x.view('last').ms], [130, 2, 7000]); assert.equal(x.view('session'), null); assert.equal(x.view('fight').total, 30, 'this fight goes on'); x.wait(1000); x.hit(0, 9); assert.equal(x.view('last').total, 130); assert.equal(x.view('fight').total, 39);
    x.wait(3000); x.fight([1, 2]); x.wait(1000); x.m.newSession(x.s.t); assert.equal(x.view('last').total, 130, 'no damage yet: the one before stays');
    x.wait(3000); x.fight([1, 2]); x.wait(1000); x.hit(0, 4); x.wait(1000); x.fight([2, 1, 3]); assert.deepEqual(dealt(x.view('last')), { P1: 4, P2: 0 }, 'another party'); x.hit(2, 8); x.place.v = 'zone-b'; x.wait(1000); x.fight([2, 1, 3]); assert.deepEqual(dealt(x.view('last')), { P2: 0, P1: 0, P3: 8 }, 'another zone, in party order');
    x.m.clear(); assert.equal(x.view('last'), null); assert.equal(x.store.last1, null, 'cleared with the recording');
    for (const bad of [5, {}, { v: 1 }]) assert.equal(rig({ store: { last1: bad } }).m.hasLast(), false, 'a damaged one is not shown');
});

await test('what was eaten: counted for each player, a day over the time since it is known; saved with the session', () => {
    const x = rig({ auto: true }), cake = (n, k) => ({ players: battle(0, [1, 2]).players.map((p, i) => (i ? p : { ...p, combatConsumables: [{ itemHrid: '/items/cake', count: n, availableTime: new Date(1.7e12 + k * 6e4).toISOString() }] })) });
    x.fight([1, 2], 0, cake(50, 0)); x.wait(1000); x.hit(0, 1); x.wait(9000); x.fight([1, 2], 0, cake(49, 1)); x.wait(1000); x.hit(0, 1); x.wait(9000); x.fight([1, 2], 0, cake(48, 2)); x.wait(1000);
    const d = x.view('session', '1').detail; assert.deepEqual(d.food, ['/items/cake']); assert.equal(d.ate.length, 1); assert.equal(d.ate[0].n, 2); near(d.ate[0].day, 2 * 86400 / (x.view('session').ms / 1000)); assert.deepEqual(x.view('session', '2').detail.ate, []);
    const held = plain(x.store[1]); delete held.ate; delete held.ateFrom; const before = held.ms, y = rig({ store: { 1: held }, t: x.s.t }); y.s.id = 9; y.fight([1, 2], 0, cake(48, 2)); y.wait(10000); y.hit(0, 1); y.fight([1, 2], 0, cake(47, 3)); y.wait(0);
    near(y.view('session', '1').detail.ate[0].day, 86400 / ((y.view('session').ms - before) / 1000));
});

await test('a player who changes place in the party keeps their own damage', () => {
    const x = rig();
    x.fight([1, 2]); x.wait(1000); x.hit(1, 70); x.wait(3000);
    x.fight([2, 1]); x.wait(1000); x.hit(1, 5);
    const v = x.view('session');
    assert.deepEqual(dealt(v), { P2: 70, P1: 5 }); assert.deepEqual(v.rows.map((r) => r.slot), [0, 1]);
});

await test('a damaged or foreign saved session is dropped, not shown', () => {
    const good = { v: 1, party: '1', place: 'zone-a', ms: 1000, fights: 1, other: 0, dealt: { 1: 5 }, by: { 1: { auto: [5, 1, 1, 0] } }, foe: { 1: { '/monsters/m': [5] } }, got: {}, line: { step: 15000, pts: [[1000, 5]] } };
    const play = (saved) => { const x = rig({ store: { 1: saved } }); x.fight([1]); x.wait(2000); x.hit(0, 40); return x.view('session'); };
    assert.equal(play(good).total, 45, 'the same one undamaged goes on'); assert.equal(play(good).ms, 3000);
    { const x = rig({ store: { 1: good } }); x.fight([1]); x.wait(2000); x.hit(0, 40); const c = x.m.view('session', x.s.t, null, 'credited'), p = c.line.points;
      assert.equal(c.total, 45, 'a session saved by 0.15.x loads in the credited view'); assert.deepEqual(p.map((q) => q.dealt), [[45]], 'its points: credited = dealt'); assert.equal(p[0].rates[0], c.rows[0].rate); }
    const { got, ...noPieces } = good;
    for (const bad of [undefined, null, 5, 'x', {}, { v: 1 }, { ...good, v: 9 }, { ...good, ms: 'a' }, { ...good, dealt: { 1: 'b' } }, noPieces, { ...good, got: 5 }, { ...good, got: { 1: null } }, { ...good, got: { 1: { 2: 7 } } }, { ...good, got: { 1: { 2: [7, 7] } } }, { ...good, got: { 1: { 2: { a: [7] } } } }, { ...good, got: { 1: { 2: { a: [7, 'x'] } } } },
        { ...good, by: undefined }, { ...good, by: { 1: { auto: [5, 1] } } }, { ...good, foe: undefined }, { ...good, foe: { 1: [5] } }, { ...good, foe: { 1: { m: [-5] } } }, { ...good, line: undefined }, { ...good, line: { step: 0, pts: [] } }, { ...good, line: { step: PANEL.STEP / 2, pts: [[1500, 5]] } }, { ...good, line: { step: 15000, pts: [[1000, 5, 6, 7]] } }, { ...good, line: { step: 15000, pts: [[1000, null]] } }, { ...good, line: { step: 15000, pts: Array(61).fill([15000, 0]) } }]) {
        const v = play(bad);
        assert.equal(v.total, 40, JSON.stringify(bad)); assert.equal(v.ms, 2000, JSON.stringify(bad));
    }
});

await test('a session saved by 0.15.x with buff credit: its credited lines follow the switch and end at the credited bars', () => {
    const old = { v: 1, party: '1,2', place: 'zone-a', ms: 30000, fights: 2, other: 0, dealt: { 1: 100, 2: 20 }, by: { 1: { auto: [100, 2, 2, 0] }, 2: { auto: [20, 1, 1, 0] } }, foe: { 1: { '/monsters/m': [100] }, 2: { '/monsters/m': [20] } },
        got: { 1: { 2: { '/abilities/x': [30, 0] } } }, line: { step: 15000, pts: [[15000, 60, 0], [15000, 40, 20]] } };
    const x = rig({ store: { 1: old } }); x.fight([1, 2]); x.wait(2000); x.hit(0, 10); x.hit(1, 10);
    const d = x.m.view('session', x.s.t, '2', 'dealt'), c = x.m.view('session', x.s.t, '2', 'credited');
    addsUp(plain(x.m.view('session', x.s.t, null, 'credited')), 'session');
    assert.deepEqual(c.rows.map((r) => r.dealt), [80, 60], 'the bars: 30 moved to the giver');
    assert.notDeepEqual(c.line.points.map((p) => p.rates), d.line.points.map((p) => p.rates), 'the lines are not those of Dealt');
    const b = c.detail.by.find((q) => q.key === 'auto'), a = c.detail.by.find((q) => q.key === '/abilities/x');
    assert.ok(Math.abs(b.exact - 30) < 1e-9 && b.avg === 0, 'nothing was taken out of the giver: own hits exact'); assert.equal(a.exact, 30);
});

await test('the lines of a fight: a point each 3 s, a short last one joined to the one before', () => {
    const x = rig();
    x.fight([1, 2]); x.wait(1000); x.hit(0, 300);
    assert.deepEqual(x.view('fight').line, { step: 3000, points: [{ at: 1000, ms: 1000, dealt: [300, 0], rates: [300, 0] }] });
    x.wait(3000); x.hit(1, 900); x.wait(2000); x.hit(0, 600);
    assert.deepEqual(x.view('fight').line.points, [{ at: 3000, ms: 3000, dealt: [300, 0], rates: [100, 0] }, { at: 6000, ms: 3000, dealt: [600, 900], rates: [200, 300] }]);
    x.wait(4000);
    assert.deepEqual(x.view('fight').line.points[2], { at: 10000, ms: 4000, dealt: [600, 0], rates: [150, 0] }, 'the hit at 6 s is in the point that starts there; the wait for the next fight counts, as in "a second"');
});

await test('a long fight keeps at most 60 points: they are joined two by two', () => {
    const x = rig();
    x.fight([1, 2]);
    for (let s = 1; s <= 179; s++) { x.wait(1000); x.hit(0, 10); }
    let v = x.view('fight'); assert.equal(v.line.step, 3000); assert.equal(v.line.points.length, 59, '60 with the last, 2 s short one, joined');
    for (let s = 180; s <= 200; s++) { x.wait(1000); x.hit(0, 10); }
    v = x.view('fight'); assert.equal(v.line.step, 6000); assert.equal(v.line.points.length, 33);
    assert.deepEqual(v.line.points[4], { at: 30000, ms: 6000, dealt: [60, 0], rates: [10, 0] });
    for (let s = 201; s <= 4000; s++) { x.wait(1000); x.hit(0, 10); }
    v = x.view('fight'); assert.equal(v.line.step, 96000); assert.ok(v.line.points.length <= PANEL.POINTS);
});

await test('the lines of the session: the points of its fights one after the other, at most 60, the same after a reload and for players who change places', () => {
    const x = rig(), go = (ids, d) => { x.fight(ids); x.wait(5000); x.hit(0, d); x.wait(1000); x.hit(1, 2 * d); x.wait(4000); };
    go([1, 2], 100); go([2, 1], 100); x.fight([1, 2]);           // 10 s each: the last second of a fight goes on in the next one
    let v = x.view('session'); assert.deepEqual(v.line, { step: 3000, points: [
        { at: 3000, ms: 3000, dealt: [0, 0], rates: [0, 0] }, { at: 6000, ms: 3000, dealt: [100, 0], rates: [100 / 6, 0] }, { at: 9000, ms: 3000, dealt: [0, 200], rates: [100 / 9, 200 / 9] },
        { at: 13000, ms: 4000, dealt: [0, 0], rates: [100 / 13, 200 / 13] }, { at: 16000, ms: 3000, dealt: [0, 100], rates: [100 / 16, 300 / 16] }, { at: 20000, ms: 4000, dealt: [200, 0], rates: [15, 15] }] });
    x.wait(3000);
    for (let i = 0; i < 300; i++) go([1, 2], 10 + i);
    x.fight([1, 2]); v = x.view('session'); assert.ok([48000, 96000].includes(v.line.step), v.line.step + ' ms a point'); assert.ok(v.line.points.length >= 30 && v.line.points.length <= PANEL.POINTS, v.line.points.length + ' points');
    const y = rig({ store: x.store, t: x.s.t }); y.fight([1, 2]);
    assert.deepEqual(y.view('session', '2'), x.view('session', '2'), 'a reload changes nothing');
});

await test('the session has a point each 3 s from its first fight on; joining them changes no sum; one long fight joins them more than once', () => {
    const x = rig(), run = (s) => { for (let i = 1; i < s; i++) { x.wait(1000); x.hit(i % 2, 100 + i); } x.wait(1000); }, points = () => x.view('session').line.points.length;
    x.fight([1, 2]); run(10);
    const f = x.view('fight').line, v = x.view('session').line;
    assert.deepEqual([v.step, v.points.length], [3000, 3], '10 s: 3, 3 and 4 s'); assert.deepEqual(v.points.map((p) => [p.at, p.dealt]), f.points.map((p) => [p.at, p.dealt]), "the first fight's own points");
    run(35); x.fight([1, 2]); assert.equal(points(), 15, 'after one fight of 45 s');
    for (let i = 0; i < 2; i++) { run(45); x.fight([1, 2]); } assert.equal(points(), 45, 'after three');
    const saved = plain(x.store[1].line), a = x.view('session'); assert.deepEqual(x.view('session'), a); assert.deepEqual(x.store[1].line, saved);
    { const y = rig({ store: plain(x.store), t: x.s.t }); y.fight([1, 2]); assert.deepEqual(y.view('session'), a, 'read again after a reload'); }
    run(700); let w = x.view('session'); assert.equal(w.line.step, 12000, 'joined twice by one fight of 700 s, while it runs'); assert.ok(w.line.points.length <= PANEL.POINTS);
    x.fight([1, 2]); assert.deepEqual(x.view('session').line, w.line, 'and the same once it is over');
    let most = 0; for (let i = 0; i < 400; i++) { run(45); x.fight([1, 2]); w = x.view('session'); most = Math.max(most, w.line.points.length); }
    assert.ok(most <= PANEL.POINTS && w.line.points.length >= 30, most + ' and ' + w.line.points.length + ' points'); assert.equal(w.ms, (3 * 45 + 700 + 400 * 45) * 1000);
});

await test('a session saved before 0.17.2 goes on with its points of 15 s or more', () => {
    const old = { v: 1, party: '1,2', place: 'zone-a', ms: 40000, fights: 2, other: 0, dealt: { 1: 100, 2: 20 }, by: { 1: { auto: [100, 2, 2, 0] }, 2: { auto: [20, 1, 1, 0] } }, foe: { 1: { '/monsters/m': [100] }, 2: { '/monsters/m': [20] } }, got: {}, mine: {},
        line: { step: 15000, pts: [[20000, 60, 0, 60, 0], [20000, 40, 20, 40, 20]] } };
    const x = rig({ store: { 1: old } }); x.fight([1, 2]); for (let i = 1; i < 45; i++) { x.wait(1000); x.hit(0, 10); } x.wait(1000); x.fight([1, 2]);
    const v = x.view('session'); assert.equal(v.fights, 4); assert.equal(v.line.step, 15000);
    assert.deepEqual(v.line.points.map((p) => [p.at, p.dealt]), [[20000, [60, 0]], [40000, [40, 20]], [55000, [140, 0]], [70000, [150, 0]], [85000, [150, 0]]]);
    assert.deepEqual(x.store[1].line.pts, [[20000, 60, 0, 60, 0], [20000, 40, 20, 40, 20], [15000, 140, 0, 140, 0], [15000, 150, 0, 150, 0], [15000, 150, 0, 150, 0]]);
});

await test('a full session: each list stops at ' + PANEL.NAMES + ' names, the rest goes to "Others"; the saved text stays under 128 KB', () => {
    const ids = [1000001, 1000002, 1000003, 1000004, 1000005], names = (kind) => [...Array.from({ length: PANEL.NAMES }, (_, i) => '/' + kind + '/a_rather_long_name_of_it_' + (10 + i)), ''], v = 1234567.1234567;
    const all = (of) => Object.fromEntries(ids.map((id) => [id, of(id)])), list = (kind, x) => Object.fromEntries(names(kind).map((k) => [k, x]));
    const full = { v: 1, party: ids.join(), place: 'zone-a', ms: 9e8, fights: 50000, other: v, dealt: all(() => 25 * v), by: all(() => list('abilities', [v, 1234567, 1234567, 1234567])), foe: all(() => list('monsters', [v])),
        got: all((id) => Object.fromEntries([...ids.filter((x) => x !== id), ''].map((g) => [g, list('abilities', [v / 1000, v / 1000])]))), gain: all(() => list('abilities', [v, v])), gainFrom: 0, ate: all(() => list('items', [1234567])), ateFrom: 0, food: names('items').slice(0, 6), players: ids.map((id) => [id + '', 'A_long_player_name']), run: '2026-01-01T00:00:00.000000Z', end: 1.7e12,
        split: { total: v, own: 0.7654321, base: v, parts: Array.from({ length: 60 }, (_, i) => ({ buff: { id: '/buff_uniques/a_rather_long_name_' + i, type: '/buff_types/a_rather_long_name', r: 0.1234567, f: 1.234567, drink: true, item: '/items/a_rather_long_name_of_it' }, steps: [v, v] })), regen: { base: [0.1234567, 0.1234567], parts: Array.from({ length: 20 }, (_, i) => ({ item: { slot: 'two_hand', hrid: '/items/a_rather_long_name_of_it', level: i }, of: [0.1234567, 0.1234567] })) } }, line: { step: 15000, pts: Array.from({ length: PANEL.POINTS }, () => [15e6, ...ids.map(() => 25 * v / PANEL.POINTS), ...ids.map(() => 25 * v / PANEL.POINTS)]) } }; // dealt and credited per point
    const size = (s) => JSON.stringify(s).length, x = rig({ store: { 1: plain(full) } });
    x.fight(ids); x.wait(20000); x.hit(0, 700);
    const d = x.view('session', '1000001').detail;
    assert.equal(x.view('session').total, 125 * v + v + 700, 'the full one is read'); assert.equal(d.by.length, PANEL.NAMES + 1); assert.equal(d.foes.length, PANEL.NAMES + 1);
    near(d.by.find((b) => b.key === '').dealt, v + 700); near(d.foes.find((b) => b.key === '').dealt, v + 700);
    const t0 = performance.now(); x.wait(3000); x.fight(ids); const took = performance.now() - t0;
    const s = x.store[1]; assert.equal(s.fights, 50001); assert.equal(s.line.pts.length, 31, '61 points joined'); assert.equal(s.line.step, 30000);
    for (const k of ['by', 'foe']) assert.equal(Object.keys(s[k][1000001]).length, PANEL.NAMES + 1);
    assert.ok(size(full) < 128 * 1024 && size(s) < 128 * 1024, size(full) + ' characters');
    console.log('     a full session: ' + size(full) + ' characters; the end of a fight with it took ' + took.toFixed(1) + ' ms');
});

await test('the marks of a scale, and names the game data does not give', () => {
    assert.deepEqual([niceStep(12400, 3), niceStep(9, 3), niceStep(1, 3), niceStep(60000, 3), niceStep(60001, 3)], [5000, 5, 1, 20000, 50000]);
    assert.deepEqual([timeStep(18, 5), timeStep(42 * 60, 5), timeStep(9 * 3600, 5), timeStep(30 * 86400, 5)], [5, 600, 7200, 6 * 86400]);
    assert.equal(plainName('/abilities/rain_of_arrows'), 'Rain Of Arrows'); assert.equal(plainName('?'), '?');
});

await test('rows sort by damage first, and by each column title', () => {
    const rows = [{ slot: 0, name: 'b', dealt: 10, rate: 5, share: .1 }, { slot: 1, name: 'C', dealt: 60, rate: 30, share: .6 }, { slot: 2, name: 'a', dealt: 10, rate: 5, share: .1 }];
    assert.deepEqual(plain(sortDamageRows(rows, 'dealt').map((r) => r.slot)), [1, 0, 2], 'equal damage: party order');
    assert.deepEqual(plain(sortDamageRows(rows, 'name').map((r) => r.slot)), [2, 0, 1]);
    assert.deepEqual(plain(sortDamageRows(rows, 'rate').map((r) => r.slot)), [1, 0, 2]);
    assert.deepEqual(rows.map((r) => r.slot), [0, 1, 2], 'the list given is not changed');
});

await test('stop, before the page is reloaded: the fight under way is in the saved session as far as it came, once', () => {
    const x = rig(); x.fight([1, 2]); x.wait(3000); x.hit(0, 500); x.wait(2000); x.hit(1, 200); x.wait(600000);
    x.m.watch.stop(); x.m.watch.stop();
    assert.deepEqual([x.store[1].dealt, x.store[1].fights, x.store[1].ms], [{ 1: 500, 2: 200 }, 1, 5000], 'up to its last message: the silence after it does not count');
    const y = rig({ store: x.store }); y.fight([1, 2]); y.wait(1000); y.hit(0, 100);
    assert.deepEqual(y.view('session').rows.map((r) => r.dealt), [600, 200], 'the loaded page goes on from it');
    rig().m.watch.stop(); // nothing under way
});

await test("a fight cut by the script's own reload is one fight when the game sends it again: damage and time of both parts; any other battle is a new one", () => {
    const x = rig(); x.fight([1, 2]); x.wait(4000); x.hit(0, 100); x.wait(3000); x.fight([1, 2]); x.wait(3000); x.hit(0, 500); x.wait(2000); x.hit(1, 200); x.wait(600000); x.m.watch.stop();
    assert.deepEqual([x.store[1].fights, x.store[1].ms], [2, 12000]);
    const load = (id) => { const y = rig({ store: plain(x.store), t: x.s.t + 20000 }); y.s.id = id - 1; return y; }; // the next battle of the loaded page has this number
    const y = load(2); y.fight([1, 2]); y.wait(1000); y.hit(0, 50); let v = y.view('session');
    assert.deepEqual([v.fights, v.ms, dealt(v)], [2, 13000, { P1: 650, P2: 200 }], 'the same battle');
    y.wait(1000); y.again([1, 2]); assert.equal(y.view('session').fights, 2, 'and once more, after a reconnect');
    y.wait(3000); y.fight([1, 2]); y.wait(1000); v = y.view('session'); assert.deepEqual([v.fights, v.ms], [3, 18000], 'the next battle is the third'); assert.deepEqual([y.store[1].fights, y.store[1].ms], [2, 17000], 'as saved');
    const z = load(3); z.fight([1, 2]); z.wait(1000); assert.equal(z.view('session').fights, 3, 'another battle');
    const w = load(2); w.fight([1, 2], 0, { combatStartTime: 'another run' }); w.wait(1000); assert.equal(w.view('session').fights, 3, 'the same number in another run');
    const u = load(2); u.fight([1, 2]); u.wait(1000); u.hit(0, 50); u.m.newSession(); u.again([1, 2]); u.wait(1000); u.hit(0, 7); v = u.view('session'); assert.deepEqual([v.fights, dealt(v)], [1, { P1: 7, P2: 0 }], '"New session" in it starts at one');
});

await test('an error in the watcher drops the watcher and leaves the recording exactly as without it', () => {
    const play = (x) => { x.fight([1, 2]); for (let i = 0; i < 40; i++) { x.wait(300); x.hit(i % 2, 10 + i); } x.raw({}, 9); x.wait(3000); x.fight([1, 2]); return JSON.stringify([x.r.state.encounters, x.r.state.windows, x.r.state.stats, x.r.state.cur.players]); };
    const alone = play(rig({ watch: false }));
    assert.equal(play(rig()), alone, 'a working watcher changes nothing');
    for (const kind of ['start', 'hit', 'update']) {
        const x = rig({ watch: false }), seen = [];
        x.r.watch({ start() {}, hit() {}, update() {}, [kind]() { throw new Error('boom ' + kind); }, failed: (e) => { seen.push(e.message); throw new Error('again'); } });
        assert.equal(play(x), alone, kind);
        assert.deepEqual(seen, ['boom ' + kind], 'told once, then dropped');
    }
});

await test('numbers', () => {
    assert.equal(compactNumber(0), '0'); assert.equal(compactNumber(999.4), '999'); assert.equal(compactNumber(999.6), '1.0 k');
    assert.equal(compactNumber(12345), '12.3 k'); assert.equal(compactNumber(999960), '1.00 M'); assert.equal(compactNumber(2.12e9), '2.12 G');
});

await test('the panel speaks the language of the game page: en, pt and zh, each complete, anything else English', () => {
    const keys = Object.keys(PANEL_LABELS.en).sort();
    for (const l of ['pt', 'zh']) { assert.deepEqual(plain(Object.keys(PANEL_LABELS[l]).sort()), plain(keys)); for (const k of keys) assert.ok(PANEL_LABELS[l][k], l + ' ' + k); }
    assert.equal(panelLabels('pt-BR'), PANEL_LABELS.pt); assert.equal(panelLabels('zh'), PANEL_LABELS.zh); assert.equal(panelLabels('fr'), PANEL_LABELS.en); assert.equal(panelLabels(null), PANEL_LABELS.en); assert.equal(panelLabels('constructor'), PANEL_LABELS.en);
});

// ---- the browser side, on stand-in page objects ----
const clock = { t: 1700000000000 };
class FakeDate extends Date { static now() { return clock.t; } }
// dom: 'none' (no shadow DOM: the panel stays off), 'broken' (every draw throws). One store shared by the tabs given it.
function boot(store, dom) {
    class ME { constructor(d, url) { this._d = d; this.currentTarget = { url }; } get data() { return this._d; } }
    const commands = {}, clip = [], timers = [], errors = [], boxes = [];
    const el = (tag) => { const e = { tag, style: {}, kids: [], remove() {}, appendChild(c) { this.kids.push(c); if (c.text) this.label = c.text; }, addEventListener(ev, fn) { this.on = fn; }, click() {} }; if (dom === 'broken') e.attachShadow = () => { throw new Error('no panel today'); }; if (tag === 'input' || tag === 'label') boxes.push(e); return e; };
    const sandbox = {
        console: { ...console, error: (...a) => errors.push(a.map(String).join(' ')) }, setInterval: () => 0, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, JSON, Date: FakeDate, WeakSet, Object, Promise, Math, Set, Map, Array, String, Number, Error, RegExp, Blob: class {},
        unsafeWindow: { MessageEvent: ME, addEventListener() {}, removeEventListener() {}, prompt: () => null },
        document: { documentElement: { lang: 'en' }, body: { appendChild() {} }, createElement: el, createTextNode: (text) => ({ text }), addEventListener() {}, removeEventListener() {}, getElementById: () => null, visibilityState: 'visible' },
        GM_registerMenuCommand: (k, f) => { commands[k] = f; }, GM_setClipboard: (t) => clip.push(t),
        GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; },
        GM_xmlhttpRequest: (o) => Promise.resolve().then(() => o.onload({ status: 403, responseText: '' })),
        ...(dom === 'none' ? {} : { Element: class { attachShadow() {} } }),
    };
    vm.runInNewContext(SRC, sandbox);
    const tab = { commands, timers, errors, send: (msg) => new ME(JSON.stringify(msg), 'wss://api.milkywayidle.com/ws').data };
    tab.recorded = () => { clip.length = 0; commands['Copy combat recording (clipboard)'](); return JSON.parse(clip[0]); };
    tab.runTimers = () => { for (const t of timers.splice(0)) t.fn(); };
    tab.set = (text, on) => { boxes.length = 0; commands['Settings'](); const row = boxes.find((b) => b.tag === 'label' && String(b.label).includes(text)); assert.ok(row, 'no switch: ' + text); const was = row.kids[0].checked; if (on !== undefined) { row.kids[0].checked = on; row.kids[0].on(); } return was; };
    return tab;
}
const fightIn = (tab, id, chars, dmg) => {
    clock.t += 3000; tab.send(battle(id, chars));
    clock.t += 5000; tab.send({ type: 'battle_updated', battleId: id, pMap: { 0: { atkCounter: 1, isAutoAtk: true } }, mMap: { 0: { cHP: BIG - dmg, dmgCounter: 1 } } });
};
const sessions = (store) => Object.fromEntries(Object.entries(store).filter(([k, v]) => k.startsWith('mwicsDamageSession') && v).map(([k, v]) => [k, JSON.parse(v)]));
const firstTwo = (tab) => JSON.stringify(tab.recorded().encounters.map((e) => ({ ...e, startedAt: 0, endedAt: 0 })));

await test('on at first; an error inside the panel turns it off, and the recording is the same with the panel on, broken, off or impossible', () => {
    const play = (dom, off) => {
        const store = {}, tab = boot(store, dom); clock.t = 1700000000000;
        assert.equal(tab.set('Damage panel'), true, 'on at first');
        if (off) tab.set('Damage panel', false);
        tab.send({ type: 'init_character_data', character: { id: 1 } });
        for (let i = 1; i <= 4; i++) { fightIn(tab, i, [1, 2], 100 * i); tab.runTimers(); }
        return { file: firstTwo(tab), errors: tab.errors, store, tab };
    };
    const none = play('none'), broken = play('broken'), off = play('broken', true);
    assert.equal(JSON.parse(none.file).length, 3);
    assert.equal(broken.file, none.file); assert.equal(off.file, none.file);
    assert.deepEqual(none.errors, []); assert.deepEqual(off.errors, []); assert.equal(none.tab.set('Start a new session'), true, 'a restart of combat starts a session: on at first');
    assert.equal(broken.errors.length, 1, 'one line in the console, then silence: ' + broken.errors); assert.match(broken.errors[0], /damage panel/i);
    assert.deepEqual(sessions(off.store), {}, 'switched off: the panel keeps nothing');
});

await test('several tabs: each works on its own character, and neither touches the session of the other', () => {
    const store = {}, a = boot(store), b = boot(store);
    a.send({ type: 'init_character_data', character: { id: 1 } }); b.send({ type: 'init_character_data', character: { id: 2 } });
    for (let i = 1; i <= 3; i++) { fightIn(a, i, [1], 10); fightIn(b, 100 + i, [2], 7); }
    const s = sessions(store);
    assert.deepEqual(Object.keys(s).sort(), ['mwicsDamageSession.1', 'mwicsDamageSession.2']);
    assert.deepEqual(s['mwicsDamageSession.1'].dealt, { 1: 20 }); assert.deepEqual(s['mwicsDamageSession.1'].foe, { 1: { '/monsters/m': [20] } }); assert.deepEqual(s['mwicsDamageSession.2'].dealt, { 2: 14 });
    a.commands['Clear recorded combat data']();
    assert.deepEqual(Object.keys(sessions(store)), ['mwicsDamageSession.2'], 'Clear empties the session of its own character');
});

console.log(n + ' tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
