// Fights the page reads late (createGameClock in userscript/mwics-exporter.user.js): a made-up game plays on by its own clock, and a page reads its messages on
// time, after a standstill, or with a PC clock that is wrong or jumps. What is recorded and shown is held against the game that was played.
// Run: node userscript/test/late-fights.test.cjs [--script <file>]   (--script: another copy of the userscript, to see the test fail on it)
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const at = process.argv.indexOf('--script');
const { createRecorder, createDamageModel, unpackHits, PANEL_LABELS, PANEL } = require(at < 0 ? '../mwics-exporter.user.js' : path.resolve(process.argv[at + 1]));
const ABILITIES = require('../../src/combatsimulator/data/abilityDetailMap.json');

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok - ' + name); };
const T0 = Date.UTC(2027, 0, 5, 12), MIN = 60000, AURA = '/abilities/fierce_aura', BUFF = ABILITIES[AURA].abilityEffects[0].buffs[0];
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b + ' ± ' + by);

// ---- the game: two players. The first one hits every 2.4 s, for 100, or 120 under the other one's aura (20 % amplify, 120 s); the other one hits for 50 every
// 3.1 s, and casts the aura as the first act of every fourth fight. A fight ends when the enemy has lost its HP; the next one begins 3 s later.
const HP = 2400, EVERY = [2400, 3100], CAST = ABILITIES[AURA].castDuration / 1e6;
const unit = (o) => ({ currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
const DETAILS = { smashMaxDamage: 200, smashAccuracyRating: 100, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0, totalCastSpeed: 0 };
function play(fights, o = {}) {
    const out = [], truth = [], msg = (t, m) => out.push({ t, m });
    let t = T0, aura = T0 - 1000;
    const lit = (x) => x > aura && x <= aura + 120000;
    for (let id = 1; id <= fights; id++) {
        const buffs = () => (lit(t) ? { [BUFF.uniqueHrid]: { uniqueHrid: BUFF.uniqueHrid, typeHrid: BUFF.typeHrid, ratioBoost: 0, flatBoost: 0.2, startTime: new Date(aura).toISOString(), duration: 120e9 } } : {});
        const player = (i) => unit({ character: { id: i + 1, name: 'Player ' + (i + 1) }, combatDetails: { ...DETAILS, attackInterval: o.noTimes ? undefined : EVERY[i] * 1e6, combatStats: { combatStyleHrids: ['/combat_styles/smash'], damageType: '/damage_types/physical', physicalAmplify: lit(t) ? 0.2 : 0 } }, combatAbilities: i ? [{ abilityHrid: AURA, level: 1 }] : [], combatBuffMap: buffs() });
        const f = { id, start: t, hits: [], given: 0 };
        msg(t, { type: 'new_battle', battleId: id, combatStartTime: 'run', players: [player(0), player(1)], monsters: [unit({ hrid: '/monsters/x', currentHitpoints: HP, maxHitpoints: HP, combatDetails: { smashEvasionRating: 100, totalArmor: 0, combatStats: {} } })] });
        const cast = !o.noAura && id % 4 === 0, atk = [0, 0], next = [t + EVERY[0], t + (cast ? CAST : EVERY[1])];
        if (cast) msg(t, { type: 'battle_updated', battleId: id, pMap: { 1: { abilityHrid: AURA, isAutoAtk: false } }, mMap: {} });
        for (let hp = HP, dmg = 0, casting = cast; hp > 0;) {
            const i = next[0] <= next[1] ? 0 : 1; t = next[i]; next[i] += EVERY[i];
            const u = { type: 'battle_updated', battleId: id, pMap: { [i]: { atkCounter: ++atk[i], isAutoAtk: true } }, mMap: {} };
            if (i && casting) { casting = false; aura = t; } else {
                const v = i ? 50 : lit(t) ? 120 : 100, d = Math.min(hp, v); hp -= d; f.hits.push(t); if (!i && lit(t)) f.given += d / 6;
                u.mMap = { 0: { cHP: hp, dmgCounter: ++dmg, critCounter: 0 } };
            }
            msg(t, u);
        }
        f.last = t; t += 3000; f.end = t; truth.push(f);
    }
    return { out, truth };
}
// The page: read(t) is when it reads what the game sent at t, on the PC's clock.
function page(game, read) {
    const r = createRecorder({ clientData: () => ({ abilityDetailMap: ABILITIES }) }), store = {}, views = {};
    const m = createDamageModel({ place: () => 'zone', load: (id) => store[id], save: (id, s) => { store[id] = JSON.parse(JSON.stringify(s)); }, abilities: () => ABILITIES });
    let last = 0, id = 0;
    r.watch({ ...m.watch, start(msg, t, self, late) { m.watch.start(msg, t, self, late); if (id) views[id] = m.view('fight', t); id = msg.battleId; } });
    r.handle({ type: 'init_character_data', character: { id: 1 } }, read(game.out[0].t));
    for (const x of game.out) { last = read(x.t); r.handle(JSON.parse(JSON.stringify(x.m)), last); }
    return { r, m, views, last, store, encs: r.state.encounters, session: () => m.view('session', r.now ? r.now(last) : last) };
}
// Stands still from a to b, then reads what it missed, 100 times as fast as it was played.
const standstill = (a, b) => (t) => (t < a ? t : Math.max(t, b + (t - a) / 100));
const given = (v) => v.rows[1].gave;

test('read on time, up to 0.9 s after it was sent: the times are those of the reading, and nothing is marked', () => {
    const g = play(12), read = (t) => t + (Math.floor(t / 7919) % 10) * 100;
    let up = 0; const mono = (t) => (up = Math.max(up, read(t)));
    const p = page(g, mono); up = 0;
    const want = g.out.map((x) => [x.m, mono(x.t)]).filter(([m]) => m.type === 'new_battle').map((x) => x[1]);
    assert.equal(p.encs.length, 11);
    p.encs.forEach((e, i) => { assert.equal(e.startedAt, want[i]); assert.equal(e.endedAt, want[i + 1]); assert.equal(e.late, undefined); });
    assert.equal(p.session().late, 0);
    assert.equal(JSON.stringify(p.store[1]).includes('late'), false, 'and the saved session is as before');
});

const LONG = play(24), from = LONG.truth[6].start + 20000, stood = standstill(from, from + 10 * MIN);
test('a page that stood still for 10 minutes: every fight gets its own times in the recording, and a mark', () => {
    const p = page(LONG, stood);
    assert.ok(LONG.truth.filter((f) => f.start > from && f.end < from + 10 * MIN).length >= 10, 'the test holds ten such fights');
    p.encs.forEach((e, i) => {
        const f = LONG.truth[i], hits = unpackHits(e.hits, e.startedAt);
        near(e.startedAt, f.start, 50, 'start of fight ' + f.id); near(e.endedAt, f.end, 50, 'end of fight ' + f.id);
        near(e.monsters[0].killMs, f.last - f.start, 50, 'the kill in fight ' + f.id);
        assert.equal(hits.length, f.hits.length); hits.forEach((h, k) => near(h.t, f.hits[k], 50, 'hit ' + k + ' of fight ' + f.id));
        assert.equal(e.late > 0, f.end > from && f.start < from + 10 * MIN, 'the mark on fight ' + f.id + ': ' + e.late);
    });
    const w = p.r.state.windows; assert.equal(w.length, 1); assert.equal(w[0].fragments.length, 1, 'the standstill is no break in the connection');
});

test('"This fight", the chart and what buffs gave are those of a page that read on time', () => {
    const p = page(LONG, stood), q = page(LONG, (t) => t);
    for (const f of LONG.truth.slice(0, -1)) {
        near(p.views[f.id].ms, f.end - f.start, 100, 'length of fight ' + f.id); near(given(p.views[f.id]), f.given, 1e-6, 'given in fight ' + f.id);
        assert.deepEqual(p.views[f.id].line.points.map((x) => x.dealt), q.views[f.id].line.points.map((x) => x.dealt), 'the chart of fight ' + f.id);
    }
    assert.ok(LONG.truth.some((f) => f.given === 0) && LONG.truth.some((f) => f.given > 100), 'the test holds fights with the aura and without');
    const a = p.session(), b = q.session(), rates = (v) => v.line.points.map((x) => x.dealt.map((d) => d / x.ms * 1000));
    near(a.ms, b.ms, 200, 'the time of the session'); near(given(a), given(b), 1e-6, 'given in the session'); assert.equal(a.total, b.total);
    rates(a).forEach((r, i) => r.forEach((x, k) => near(x, rates(b)[i][k], 12, 'point ' + i + ' of the session chart')));
    assert.equal(b.late, 0); assert.equal(a.late, p.encs.filter((e) => e.late).length); assert.ok(a.late >= 10);
    assert.equal(p.views[1].late, 0); assert.equal(p.views[10].late, 1);
});

test('a page that falls behind little by little is found out too', () => {
    const g = play(16), a = g.truth[4].start, slow = (t) => (t < a ? t : Math.max(t, Math.min(a + (t - a) * 1.5, a + 90000 + (t - a) / 50))), p = page(g, slow);
    assert.ok(Math.max(...g.out.map((x) => slow(x.t) - x.t)) > 25000);
    p.encs.forEach((e, i) => near(e.startedAt, g.truth[i].start, 3100, 'start of fight ' + (i + 1)));
    assert.ok(p.encs.some((e) => e.late > 25000)); assert.equal(p.encs[2].late, undefined);
});

test('a PC clock that is wrong by a minute, or by an hour: no fight is late for it, and a standstill is still found', () => {
    for (const off of [-60 * MIN, -MIN, MIN, 60 * MIN]) {
        const p = page(LONG, (t) => t + off);
        p.encs.forEach((e, i) => { assert.equal(e.late, undefined, 'fight ' + (i + 1) + ', clock off by ' + off); assert.equal(e.startedAt, LONG.truth[i].start + off); });
        const q = page(LONG, (t) => stood(t) + off);
        q.encs.forEach((e, i) => near(e.startedAt, LONG.truth[i].start + off, 50, 'after a standstill, fight ' + (i + 1)));
        assert.ok(q.encs[9].late > 5 * MIN); assert.equal(q.encs[22].late, undefined);
    }
});

test('a PC clock that is set forward or back in the middle of a fight: no time below 0, and every fight keeps the length it had', () => {
    for (const by of [60 * MIN, MIN, -MIN, -60 * MIN]) {
        const cut = LONG.truth[5].start + 21000, p = page(LONG, (t) => (t < cut ? t : t + by));
        assert.equal(p.encs.length, 23);
        p.encs.forEach((e, i) => {
            const f = LONG.truth[i], hits = unpackHits(e.hits, e.startedAt);
            near(e.endedAt - e.startedAt, f.end - f.start, 1000, 'length of fight ' + f.id + ', clock set by ' + by);
            near(p.views[f.id].ms, f.end - f.start, 1000, '"This fight" ' + f.id); near(given(p.views[f.id]), f.given, 1e-6, 'given in fight ' + f.id);
            assert.ok(e.monsters[0].killMs > 0 && hits.every((h) => h.t >= e.startedAt && h.t <= e.endedAt)); if (i) assert.ok(e.startedAt >= p.encs[i - 1].endedAt);
        });
        assert.ok(p.encs.slice(9).every((e) => !e.late), 'and it is no lag: later fights carry no mark');
    }
});

test('the page falls behind after its clock was set: found out as before', () => {
    const cut = LONG.truth[1].start + 21000, p = page(LONG, (t) => (t < cut ? t : stood(t) + 60 * MIN));
    p.encs.forEach((e, i) => near(e.endedAt - e.startedAt, LONG.truth[i].end - LONG.truth[i].start, 1000, 'length of fight ' + (i + 1)));
    assert.ok(p.encs[9].late > 5 * MIN);
});

test('with no buff to go by, the acts alone give the times', () => {
    const g = play(24, { noAura: true }), a = g.truth[6].start + 20000, p = page(g, standstill(a, a + 10 * MIN));
    p.encs.forEach((e, i) => { near(e.startedAt, g.truth[i].start, 100, 'start of fight ' + (i + 1)); near(e.endedAt, g.truth[i].end, 100, 'end of fight ' + (i + 1)); });
});

test('a fight the game sends again after a break of the connection is on time, and so is combat begun anew after a pause', () => {
    const g = play(6, { noAura: true }), again = JSON.parse(JSON.stringify(g.out)), k = again.findIndex((x) => x.m.battleId === 4 && x.t > g.truth[3].start + 15000);
    // the battle as it stands then: the attacks made and the HP left
    const start = JSON.parse(JSON.stringify(again.find((x) => x.m.battleId === 4).m));
    for (const { m } of again.slice(0, k)) if (m.battleId === 4 && m.type === 'battle_updated') {
        for (const [i, u] of Object.entries(m.pMap)) if (u.atkCounter) start.players[i].attackAttemptCounter = u.atkCounter;
        for (const u of Object.values(m.mMap)) Object.assign(start.monsters[0], { currentHitpoints: u.cHP, damageSplatCounter: u.dmgCounter });
    }
    again.splice(k, 0, { t: again[k].t + 5 * MIN - 1, m: start });
    for (let i = k + 1; i < again.length; i++) again[i].t += 5 * MIN;
    const p = page({ out: again }, (t) => t);
    assert.ok(p.encs.every((e) => !e.late)); assert.equal(p.r.state.lastRead, undefined);
    const pause = JSON.parse(JSON.stringify(g.out)); pause.forEach((x) => { if (x.m.battleId > 3) { x.t += 20 * MIN; if (x.m.type === 'new_battle') x.m.combatStartTime = 'run 2'; } });
    const q = page({ out: pause }, (t) => t);
    assert.ok(q.encs.every((e) => !e.late)); near(q.encs[3].startedAt, g.truth[3].start + 20 * MIN, 0, 'the first fight after the pause');
});

test('stats with no attack interval: nothing can be worked out, and the times stay those of the reading', () => {
    const g = play(8, { noTimes: true }), a = g.truth[3].start + 9000, read = standstill(a, a + 3 * MIN), p = page(g, read);
    p.encs.forEach((e, i) => { assert.equal(e.startedAt, read(g.truth[i].start)); assert.equal(e.late, undefined); });
});

test('the line that says so exists in each language', () => {
    for (const [k, L] of Object.entries(PANEL_LABELS)) { assert.ok(L.lateFight && L.lateTip, k); assert.ok(L.lateFights.includes('{n}'), k); }
    assert.equal(Object.keys(PANEL_LABELS).length, 3); assert.ok(PANEL.POINTS > 0);
});

console.log(n + ' tests passed');
