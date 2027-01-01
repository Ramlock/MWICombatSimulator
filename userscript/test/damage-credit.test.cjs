// Node test for the teammates' part of the live damage panel (userscript/mwics-exporter.user.js): which part of a hit came from whose buff (createBuffCredit),
// driven through the recorder and the panel's counting by game messages. Every expected value is worked out by hand from the game's damage formula.
// The ability data is the simulator's own copy of the game's. Recorded fights: damage-recorded.test.mjs.
// Run: node userscript/test/damage-credit.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..', '..');
const ABILITIES = JSON.parse(fs.readFileSync(path.join(root, 'src', 'combatsimulator', 'data', 'abilityDetailMap.json'), 'utf8'));
const mod = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'userscript', 'mwics-exporter.user.js'), 'utf8'), { module: mod, console });
const { createRecorder, createDamageModel, createBuffCredit, CREDIT, sortDamageRows, helpTable } = mod.exports;
const plain = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, what, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, (what || '') + ': ' + a + ' is not ' + b);
const ab = (name) => '/abilities/' + name;

const T0 = 1700000000000, BIG = 1e12, LAG = 2400; // LAG: how far the start times the game writes on a buff run behind the messages of the casts
const buff = (name, type, v, startMs, sec) => ({ ['/buff_uniques/' + name]: { uniqueHrid: '/buff_uniques/' + name, typeHrid: '/buff_types/' + type, ratioBoost: v.r || 0, flatBoost: v.f || 0, startTime: sec ? new Date(startMs).toISOString() : '0001-01-01T00:00:00Z', duration: (sec || 0) * 1e9 } });
const fierce = (f, start) => buff('fierce_aura', 'physical_amplify', { f }, start, 120);
const mystic = (f, start) => buff('mystic_aura_nature_amplify', 'nature_amplify', { f }, start, 120);
const unit = (o) => ({ currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
const DETAILS = { magicMaxDamage: 99, smashMaxDamage: 100, rangedMaxDamage: 99, slashMaxDamage: 100, stabMaxDamage: 100, magicAccuracyRating: 100, smashAccuracyRating: 100, rangedAccuracyRating: 100, slashAccuracyRating: 100, stabAccuracyRating: 100, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0, totalCastSpeed: 0 };
const FOE = { magicEvasionRating: 100, smashEvasionRating: 100, rangedEvasionRating: 100, slashEvasionRating: 100, stabEvasionRating: 100, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0 };
// A player: { id, style, type, cs (combat stats), d (combat details), ab: { ability: level }, buffs }.
const player = (p) => unit({ character: { id: p.id, name: 'P' + p.id }, combatDetails: { ...DETAILS, ...p.d, combatStats: { combatStyleHrids: ['/combat_styles/' + (p.style || 'smash')], damageType: '/damage_types/' + (p.type || 'physical'), ...p.cs } }, combatAbilities: Object.entries(p.ab || {}).map(([k, level]) => ({ abilityHrid: ab(k), level })), combatBuffMap: p.buffs || {} });

// A recorder with the panel's counting behind it. use(slot, ability or 'auto', [drop per enemy], { crit }) is one action of that player.
function rig(o = {}) {
    const store = o.store || {}, r = createRecorder({ clientData: () => ({ abilityDetailMap: o.abilities || ABILITIES }) });
    const m = createDamageModel({ place: () => 'zone', load: (id) => store[id], save: (id, s) => { store[id] = s === null ? null : plain(s); }, abilities: () => (o.abilities === null ? null : o.abilities || ABILITIES) });
    r.watch(m.watch);
    const s = { t: o.t || T0, id: 0, atk: {}, hp: [], dmg: [], crit: [] };
    const send = (pMap, drops, crit) => {
        const mMap = {};
        (drops || []).forEach((d, i) => { if (d === null) return; s.hp[i] -= d; s.dmg[i]++; if (crit) s.crit[i] = s.dmg[i]; mMap[i] = { cHP: s.hp[i], dmgCounter: s.dmg[i], critCounter: s.crit[i] }; });
        r.handle({ type: 'battle_updated', battleId: s.id, pMap, mMap }, s.t);
    };
    const act = (slot, a) => ({ [slot]: { atkCounter: ++s.atk[slot], isAutoAtk: true, prep: a } });
    const x = {
        r, m, s, store,
        wait: (ms) => { s.t += ms; },
        fight: (players, foes = [{}]) => {
            s.id++; s.t0 = s.t; s.atk = players.map(() => 0); s.hp = foes.map((f) => f.hp || BIG); s.dmg = foes.map(() => 0); s.crit = foes.map(() => 0);
            r.handle({ type: 'new_battle', battleId: s.id, combatStartTime: 'run', players: players.map(player), monsters: foes.map((f) => ({ ...unit({ currentHitpoints: f.hp || BIG, maxHitpoints: f.hp || BIG, combatDetails: { ...FOE, ...f.d, combatStats: { ...f.cs } }, combatAbilities: Object.entries(f.ab || {}).map(([k, level]) => ({ abilityHrid: ab(k), level })), combatBuffMap: f.buffs || {} }), hrid: '/monsters/m' })) }, s.t);
        },
        // the game names the ability a unit prepares before it acts: one update prepares it, the next one is the act
        use: (slot, a, drops, opt = {}) => {
            if (a !== 'auto') r.handle({ type: 'battle_updated', battleId: s.id, pMap: { [slot]: { abilityHrid: ab(a), isAutoAtk: false } }, mMap: {} }, s.t);
            const p = act(slot); p[slot].isAutoAtk = true; delete p[slot].prep;
            send(p, drops, opt.crit);
        },
        foeUse: (i, a) => { r.handle({ type: 'battle_updated', battleId: s.id, pMap: {}, mMap: { [i]: { abilityHrid: ab(a), isAutoAtk: false } } }, s.t); r.handle({ type: 'battle_updated', battleId: s.id, pMap: {}, mMap: { [i]: { atkCounter: (s.fa = (s.fa || 0) + 1), isAutoAtk: true } } }, s.t); },
        tick: (drops) => send({}, drops),
        view: (span, id, mode) => plain(m.view(span || 'fight', Math.max(s.t, s.t0 + 3000), id, mode)), // "this fight" shows the one before for its first 3 s
        row: (slot, span) => x.view(span).rows[slot],
    };
    r.handle({ type: 'init_character_data', character: { id: 1 } }, s.t);
    return x;
}
const from = (row, slot) => row.pieces.find((p) => p.slot === slot) || { exact: 0, avg: 0 };
const addsUp = (row) => near(row.own + row.pieces.reduce((s, p) => s + p.exact + p.avg, 0), row.dealt, 'the pieces add up to the damage dealt');
// one hit of slot 0 with an aura of slot 1 on it
const oneHit = (me, mate, how, drop, opt, foe) => { const x = rig(); x.fight([{ id: 1, ...me }, { id: 2, ...mate }], [foe || {}]); x.wait(1000); x.use(0, how, [drop], opt); const row = x.row(0); addsUp(row); return row; };

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok - ' + name); };

test('a teammate gets the damage with their buff minus the damage without it, all of the overlap with the own gear: 30 of 180, 150 own', () => {
    // 100 base, own gear x1.5 (auto attack damage 0.5), the aura x1.2
    const r = oneHit({ cs: { autoAttackDamage: 0.5, physicalAmplify: 0.2 }, buffs: fierce(0.2, T0 - 9000) }, { ab: { fierce_aura: 1 } }, 'auto', 180);
    near(from(r, 1).exact, 30); near(from(r, 1).avg, 0); near(r.own, 150);
});

test('two teammates split what they add together evenly', () => {
    // x1.25 and x1.2: alone 0.25 and 0.2, together 0.5: (0.25 + 0.3) / 2 and (0.2 + 0.25) / 2
    const x = rig(), me = { id: 1, cs: { physicalAmplify: 0.25 }, buffs: fierce(0.25, T0 - 9000) };
    x.fight([me, { id: 2, ab: { fierce_aura: 1 } }, { id: 3, ab: { fracturing_impact: 31 } }]); // level 31: 5 % + 30 x 0.05 % = 6.5 %
    x.wait(1000); x.use(2, 'fracturing_impact', [10]); x.use(0, 'auto', [1.25 * 1.065 * 8000]);
    const r = x.row(0); addsUp(r);
    near(from(r, 1).exact, 8000 * (0.25 + 1.25 * 1.065 - 1.065) / 2); near(from(r, 2).exact, 8000 * (0.065 + 1.25 * 0.065) / 2); near(r.own, 8000);
});

test("a player's own aura is their own damage", () => {
    const r = oneHit({ cs: { physicalAmplify: 0.2 }, ab: { fierce_aura: 1 }, buffs: fierce(0.2, T0 - 9000) }, {}, 'auto', 120);
    assert.deepEqual(r.pieces, []); near(r.own, 120);
});

test('crit damage is exact, crit chance an average; neither touches a hit that is no crit', () => {
    // the roll is 1 to 99 (mean 50), a crit is the top. Crit chance 0.2, 0.1 of it the aura's; crit damage 0.5, 0.25 of it the aura's.
    // all: 99 x 1.5 = 148.5; no chance buff: half of it stays a crit, 99.25; no crit damage buff: 123.75; neither: 86.875
    const me = { style: 'magic', type: 'nature', cs: { criticalRate: 0.2, criticalDamage: 0.5 }, buffs: { ...buff('critical_aura_rate', 'critical_rate', { f: 0.1 }, T0 - 9000, 120), ...buff('critical_aura_damage', 'critical_damage', { f: 0.25 }, T0 - 9000, 120) } };
    const r = oneHit(me, { ab: { critical_aura: 1 } }, 'auto', 1485, { crit: true });
    near(from(r, 1).avg, 430.625); near(from(r, 1).exact, 185.625); near(r.own, 868.75);
    assert.deepEqual(oneHit(me, { ab: { critical_aura: 1 } }, 'auto', 700).pieces, []);
});

test('a ranged crit has the 30 % of the hit chance in its crit chance', () => {
    // accuracy = evasion: hit chance 0.5, so 0.15 + 0.15 of which 0.05 the aura's: 1/6 of the crits become a plain hit (mean 50 instead of 99)
    const r = oneHit({ style: 'ranged', cs: { criticalRate: 0.15 }, buffs: buff('critical_aura_rate', 'critical_rate', { f: 0.05 }, T0 - 9000, 120) }, { ab: { critical_aura: 1 } }, 'auto', 990, { crit: true });
    near(from(r, 1).avg, 990 * (1 - (5 / 6 * 99 + 1 / 6 * 50) / 99));
});

test('attack speed counts on auto attacks only, as an average; own speed stays own', () => {
    const me = { ab: { frenzy: 1, entangle: 1 }, buffs: { ...buff('speed_aura_attack_speed', 'attack_speed', { r: 0.2 }, T0 - 9000, 120), ...buff('house_attack_speed', 'attack_speed', { r: 0.04 }), ...buff('frenzy', 'attack_speed', { r: 0.06 }, T0 - 1000, 20) } };
    const r = oneHit(me, { ab: { speed_aura: 1 } }, 'auto', 1300);
    near(from(r, 1).avg, 200); near(from(r, 1).exact, 0);
    assert.deepEqual(oneHit(me, { ab: { speed_aura: 1 } }, 'entangle', 1300).pieces, []);
});

test('cast speed: an ability with no cooldown like an auto attack, one with a cooldown only for the cast time saved', () => {
    const me = (haste) => ({ style: 'magic', type: 'nature', ab: { entangle: 1, toxic_pollen: 1 }, d: { totalCastSpeed: 0.5 }, cs: haste ? { abilityHaste: haste } : {}, buffs: buff('speed_aura_cast_speed', 'cast_speed', { f: 0.25 }, T0 - 9000, 120) }), mate = { ab: { speed_aura: 1 } };
    near(from(oneHit(me(), mate, 'entangle', 1500), 1).avg, 250, 'no cooldown: 1.5 against 1.25');
    near(from(oneHit(me(), mate, 'toxic_pollen', 16600), 1).avg, 16600 - 16600 * (15 + 2 / 1.5) / (15 + 2 / 1.25), '15 s cooldown, 2 s cast');
    near(from(oneHit(me(100), mate, 'toxic_pollen', 9100), 1).avg, 9100 - 9100 * (7.5 + 2 / 1.5) / (7.5 + 2 / 1.25), 'haste 100: 7.5 s cooldown');
});

test("a debuff on an enemy: not on the cast's own hits, only on the enemies it hit, until it ends", () => {
    const x = rig(), me = { id: 1, style: 'magic', type: 'nature' };
    x.fight([me, { id: 2, ab: { toxic_pollen: 1 } }], [{ d: { totalNatureResistance: 100 } }, { d: { totalNatureResistance: 100 } }]);
    x.wait(1000); x.use(1, 'toxic_pollen', [500, 0]);           // it misses the second enemy
    assert.deepEqual(x.row(1).pieces, []);
    x.wait(500); x.use(0, 'auto', [null, 1000]);
    assert.deepEqual(x.row(0).pieces, [], 'the enemy it missed');
    x.use(0, 'auto', [1000]);                                     // resistance 100 - 20: 100/180 with it, 100/200 without
    near(from(x.row(0), 1).exact, 100);
    x.wait(9499); x.use(0, 'auto', [1000]); near(from(x.row(0), 1).exact, 200, 'its last moment: 10 s');
    x.wait(2); x.use(0, 'auto', [1000]); near(from(x.row(0), 1).exact, 200, 'ended');
    addsUp(x.row(0)); near(x.row(1).gave, 200); near(x.row(1).gaveAvg, 0); near(x.row(0).gave, 0);
});

test('resistance: penetration works on what is left above zero, below zero the damage grows by the points', () => {
    const go = (res, pen, drop) => { const x = rig(); x.fight([{ id: 1, style: 'magic', type: 'nature', cs: { naturePenetration: pen } }, { id: 2, ab: { toxic_pollen: 1 } }], [{ d: { totalNatureResistance: res } }]); x.wait(1000); x.use(1, 'toxic_pollen', [5]); x.use(0, 'auto', [drop]); return from(x.row(0), 1).exact; };
    near(go(100, 0.25, 1800), 160, '80 / 1.25 = 64 against 100 / 1.25 = 80');
    near(go(10, 0.25, 1210), 1210 - 1210 * (100 / 108) / 1.1, '-10 against 8');
});

test('lower enemy evasion is an average: more hits land', () => {
    const x = rig(); x.fight([{ id: 1, style: 'magic', type: 'nature' }, { id: 2, ab: { frost_surge: 1 } }]);
    x.wait(1000); x.use(1, 'frost_surge', [5]); x.use(0, 'auto', [1000]);                     // evasion 90 instead of 100 against accuracy 100
    near(from(x.row(0), 1).avg, 1000 * (1 - 0.5 / (1 / (1 + Math.pow(0.9, 1.4))))); near(from(x.row(0), 1).exact, 0);
});

test('resistance that turns into damage (Shield Bash) earns Guardian Aura its part', () => {
    // all four 40, 20 of it the aura's: the roll is (51 + 80) / 2 = 65.5 against (31 + 60) / 2 = 45.5
    const g = (k) => buff('guardian_aura_' + k, k, { f: 20 }, T0 - 9000, 120);
    const r = oneHit({ d: { totalArmor: 40, totalWaterResistance: 40, totalNatureResistance: 40, totalFireResistance: 40 }, ab: { shield_bash: 1 }, buffs: { ...g('armor'), ...g('water_resistance'), ...g('nature_resistance'), ...g('fire_resistance') } }, { ab: { guardian_aura: 1 } }, 'shield_bash', 655);
    near(from(r, 1).exact, 200); near(from(r, 1).avg, 0);
});

test('the buff clock is measured from the casts: without it a buff would end early, and it does end', () => {
    const x = rig(), me = (b) => ({ id: 1, cs: { physicalAmplify: 0.25 }, buffs: b }), mate = { id: 2, ab: { fierce_aura: 1 } };
    x.fight([me(fierce(0.25, T0 - 60000)), mate]);
    x.wait(1000); x.use(1, 'fierce_aura'); const cast = x.s.t;                                  // the game writes a start LAG ms before this message
    x.wait(9000); const b = fierce(0.25, cast - LAG); x.fight([me(b), mate]);
    x.s.t = cast + 119000; x.fight([me(b), mate]);                                             // ends at cast + 120 s; by the written start 2.4 s sooner
    x.wait(900); x.use(0, 'auto', [1250]); near(from(x.row(0), 1).exact, 250, 'still on');
    x.wait(200); x.use(0, 'auto', [1000]); near(from(x.row(0), 1).exact, 250, 'over'); near(x.row(0).own, 2000);
});

test('a PC clock an hour off is no matter once a cast was seen', () => {
    const x = rig({ t: T0 + 3600000 }), me = (b) => ({ id: 1, cs: { physicalAmplify: 0.25 }, buffs: b }), mate = { id: 2, ab: { fierce_aura: 1 } };
    x.fight([me(fierce(0.25, T0 - 60000)), mate]); x.wait(1000); x.use(1, 'fierce_aura'); x.wait(5000);
    x.fight([me(fierce(0.25, T0 + 1000 - LAG)), mate]); x.wait(3000); x.use(0, 'auto', [1250]); near(from(x.row(0), 1).exact, 250);
    x.wait(125000); x.use(0, 'auto', [1000]); near(x.row(0).own, 2000, 'and it ends');
});

test("a recast in the middle of a fight uses the strength the game last sent", () => {
    const x = rig(), none = { id: 1 }, mate = { id: 2, ab: { fierce_aura: 50 } };
    x.fight([none, mate]); x.wait(1000); x.use(1, 'fierce_aura'); x.wait(1000); x.use(0, 'auto', [1250]);
    assert.deepEqual(x.row(0).pieces, [], 'nothing to work its strength out from: no credit yet');
    x.wait(3000); const b = fierce(0.25, T0 + 1000 - LAG); x.fight([{ id: 1, cs: { physicalAmplify: 0.25 }, buffs: b }, mate]); x.wait(1000); x.use(0, 'auto', [1250]); near(from(x.row(0), 1).exact, 250);
    x.wait(130000); x.fight([none, mate]); x.wait(1000); x.use(0, 'auto', [1000]); assert.deepEqual(x.row(0).pieces, [], 'ran out between fights');
    x.use(1, 'fierce_aura'); x.use(0, 'auto', [1250]); near(from(x.row(0), 1).exact, 250, 'back, with the remembered strength');
});

test("an aura's strength before the game has sent it: from its level and its caster's skill level, marked as not exact", () => {
    // Fierce Aura at level 50: 4 % + 49 x 0.08 % = 7.92 %, times 1 + 100 melee levels x 0.5 % = 11.88 %
    const x = rig(), none = { id: 1 }, mate = { id: 2, ab: { fierce_aura: 50 }, d: { meleeLevel: 100 } };
    x.fight([none, mate]); x.wait(1000); x.use(1, 'fierce_aura'); const cast = x.s.t; x.wait(1000); x.use(0, 'auto', [11188]);
    const p = from(x.row(0), 1); near(p.avg, 1188, 'worked out'); near(p.exact, 0, 'and never called exact'); addsUp(x.row(0));
    x.wait(3000); x.fight([{ ...none, cs: { physicalAmplify: 0.12 }, buffs: fierce(0.12, cast - LAG) }, mate]); x.wait(1000); x.use(0, 'auto', [1120]);
    const q = from(x.row(0), 1); near(q.exact, 120, 'what the game sent counts from then on'); near(q.avg, 0);
    x.wait(1000); x.use(1, 'fierce_aura'); x.use(0, 'auto', [1120]); near(from(x.row(0), 1).exact, 240, 'and so does a recast');
    // an ability that is no aura does not depend on a skill level: a debuff of a teammate stays exact (Fracturing Impact at level 31: 6.5 %)
    const y = rig(); y.fight([none, { id: 2, ab: { fracturing_impact: 31 }, d: { meleeLevel: 100 } }]); y.wait(1000); y.use(1, 'fracturing_impact', [10]); y.use(0, 'auto', [1065]); near(from(y.row(0), 1).exact, 65);
});

test('an own buff cast or ended in the middle of a fight changes what a teammate adds', () => {
    // Berserk at level 1: 18 % own amplify. The aura's 0.25 is 0.25 / 1.43 of the hit with it, 0.25 / 1.25 without.
    const x = rig(); x.fight([{ id: 1, cs: { physicalAmplify: 0.25 }, ab: { berserk: 1 }, buffs: fierce(0.25, T0 - 9000) }, { id: 2, ab: { fierce_aura: 1 } }]);
    x.wait(1000); x.use(0, 'berserk'); x.use(0, 'auto', [1430]); near(from(x.row(0), 1).exact, 250);
    x.wait(20001); x.use(0, 'auto', [1250]); near(from(x.row(0), 1).exact, 500); near(x.row(0).own, 1180 + 1000);
});

test("an enemy's own buff changes what a debuff adds", () => {
    // Toughness at level 1 on the enemy: armor 100 x 1.2 + 20 = 140; Puncture takes 20 of the base 100
    const x = rig(); x.fight([{ id: 1 }, { id: 2, ab: { puncture: 1 } }], [{ d: { totalArmor: 100 }, ab: { toughness: 1 } }]);
    x.wait(1000); x.foeUse(0, 'toughness'); x.use(1, 'puncture', [5]); x.use(0, 'auto', [2400]); near(from(x.row(0), 1).exact, 2400 - 2400 * 220 / 240);
});

test('a damage-over-time tick takes the pieces of the hit that started it, also once the buff is over', () => {
    const x = rig(); x.fight([{ id: 1, style: 'slash', cs: { physicalAmplify: 0.25 }, ab: { maim: 1 }, buffs: fierce(0.25, T0 - 117000) }, { id: 2, ab: { fierce_aura: 1 } }]);
    x.wait(1000); x.use(0, 'maim', [900]); near(from(x.row(0), 1).exact, 180);                // the aura ends at T0 + 3 s
    for (const s of [3, 6, 9]) { x.s.t = T0 + 1000 + s * 1000; x.tick([300]); }                // 900 over three ticks
    const r = x.row(0); assert.equal(x.view().other, 0); near(r.dealt, 1800); near(from(r, 1).exact, 360); addsUp(r);
});

test('a tick that fits two casts is "Not attributed", with no pieces', () => {
    const x = rig(); const me = (id) => ({ id, style: 'slash', ab: { maim: 1 } }); x.fight([me(1), me(2)]);
    x.wait(1000); x.use(0, 'maim', [900]); x.use(1, 'maim', [900]); x.wait(3000); x.tick([300]);
    const v = x.view(); assert.equal(v.other, 300); assert.deepEqual(v.rows.map((r) => r.dealt), [900, 900]);
});

test('a buff whose caster is not in the party shows as "not attributed" inside the bar', () => {
    const r = oneHit({ cs: { physicalAmplify: 0.25 }, buffs: fierce(0.25, T0 - 9000) }, {}, 'auto', 1250);
    near(from(r, -1).exact, 250); near(r.own, 1000);
});

test('up to ' + CREDIT.EXACT_MAX + ' effects are split exactly, more never reach the exact method: shown as an average, still adding up', () => {
    const made = (k) => Object.fromEntries(Array.from({ length: k }, (_, i) => [ab('d' + i), { hrid: ab('d' + i), cooldownDuration: 1e9, castDuration: 1e9, abilityEffects: [{ targetType: 'enemy', effectType: '/ability_effect_types/damage', combatStyleHrid: '/combat_styles/smash', damageType: '/damage_types/physical', baseDamageRatio: 1, buffs: [{ uniqueHrid: '/buff_uniques/d' + i, typeHrid: '/buff_types/damage_taken', flatBoost: 0.1, duration: 60e9 }] }] }]));
    for (const k of [10, 11, 20]) {
        const abilities = made(k), credit = createBuffCredit(abilities), msg = { players: [player({ id: 1 }), player({ id: 2, ab: Object.fromEntries(Object.keys(abilities).map((h) => [h.split('/').pop(), 1])) })], monsters: [{ ...unit({ combatDetails: { ...FOE, combatStats: {} } }), hrid: '/monsters/m' }] };
        credit.start(msg, T0);
        for (const h of Object.keys(abilities)) credit.split({ t: T0 + 1, slot: 1, source: h, monster: 0, amount: 5, hit: true });
        const s = credit.split({ t: T0 + 2, slot: 0, source: 'auto', monster: 0, amount: 1000 * (1 + k / 10), hit: true });
        assert.equal(s.effects, k); assert.equal(s.method, k <= 10 ? 'exact' : 'sampled', k + ' effects');
        near(s.parts.reduce((a, p) => a + p.v, 0), 100 * k, k + ' effects', 1e-6); assert.ok(s.parts.every((p) => p.avg === (k > 10)), 'a sampled split is marked as an average');
    }
});

test('the session keeps the pieces by player, over a reload, another party order and a new slot', () => {
    const store = {}, a = { id: 1, cs: { physicalAmplify: 0.25 }, buffs: fierce(0.25, T0 - 9000) }, b = { id: 2, ab: { fierce_aura: 1 } };
    const x = rig({ store }); x.fight([a, b]); x.wait(1000); x.use(0, 'auto', [1250]); x.wait(3000); x.fight([a, b]);
    const y = rig({ store, t: x.s.t + 1000 }); y.fight([b, a]); y.wait(1000); y.use(1, 'auto', [1250]);
    const r = y.row(1, 'session'); near(r.dealt, 2500); near(from(r, 0).exact, 500); near(y.row(0, 'session').gave, 500); addsUp(r);
});

test('two players with the same aura: it is the one who cast it last; while that is not known, nobody', () => {
    const x = rig(), me = { id: 1, cs: { physicalAmplify: 0.25 }, buffs: fierce(0.25, T0 - 9000) }, mates = [{ id: 2, ab: { fierce_aura: 1 } }, { id: 3, ab: { fierce_aura: 9 } }];
    x.fight([me, ...mates]); x.wait(1000); x.use(0, 'auto', [1250]); near(from(x.row(0), -1).exact, 250);
    x.use(2, 'fierce_aura'); x.wait(5000); x.fight([{ ...me, buffs: fierce(0.25, T0 + 1000 - LAG) }, ...mates]); x.wait(1000); x.use(0, 'auto', [1250]); near(from(x.row(0), 2).exact, 250);
});

test('accuracy from a teammate is an average: more hits land', () => {
    // no ability of the game does this today: a made-up one, accuracy 100 x 1.25 against evasion 100
    const abilities = { [ab('aim')]: { hrid: ab('aim'), abilityEffects: [{ targetType: 'allAllies', effectType: '/ability_effect_types/buff', buffs: [{ uniqueHrid: '/buff_uniques/aim', typeHrid: '/buff_types/accuracy', ratioBoost: 0.25, duration: 120e9 }] }] } };
    const x = rig({ abilities }); x.fight([{ id: 1, d: { smashAccuracyRating: 125 }, buffs: buff('aim', 'accuracy', { r: 0.25 }, T0 - 9000, 120) }, { id: 2, ab: { aim: 1 } }]); x.wait(1000); x.use(0, 'auto', [1000]);
    near(from(x.row(0), 1).avg, 1000 * (1 - 0.5 * (1 + Math.pow(0.8, 1.4))));
});

test('without the game data no pieces are claimed, and the bars still count', () => {
    const x = rig({ abilities: null }); x.fight([{ id: 1, cs: { physicalAmplify: 0.25 }, buffs: fierce(0.25, T0 - 9000) }, { id: 2, ab: { fierce_aura: 1 } }]); x.wait(1000); x.use(0, 'auto', [1250]);
    const v = x.view(); assert.equal(v.credit, false); assert.equal(v.rows[0].dealt, 1250); assert.deepEqual(v.rows[0].pieces, []);
    const y = rig(); y.fight([{ id: 1 }]); assert.equal(y.view().credit, false, 'alone there is nobody to credit');
});

test('messages with missing stats give no pieces and no error', () => {
    const x = rig(); let failed = null; x.r.watch({ ...x.m.watch, failed: (e) => { failed = e; } });
    const bare = (o) => { const p = player(o); delete p.combatDetails; return p; };
    x.r.handle({ type: 'new_battle', battleId: 1, combatStartTime: 'run', players: [{ ...bare({ id: 1 }), combatBuffMap: fierce(0.2, T0) }, bare({ id: 2, ab: { fierce_aura: 1 } })], monsters: [{ ...unit({ currentHitpoints: BIG }), hrid: '/monsters/m' }] }, T0);
    x.s.t0 = T0; x.s.id = 1; x.s.atk = [0, 0]; x.s.hp = [BIG]; x.s.dmg = [0]; x.s.crit = [0]; x.wait(1000); x.use(0, 'auto', [50]); x.use(1, 'fierce_aura');
    assert.equal(failed, null); const r = x.row(0); assert.equal(r.dealt, 50); assert.deepEqual(r.pieces, []);
});

test('curse: each hit of its wearer makes that enemy take more damage from everyone, five times at most, for 15 s', () => {
    const x = rig(), given = (drops) => { const had = from(x.row(0), 1).exact; x.use(0, 'auto', drops); return from(x.row(0), 1).exact - had; };
    x.fight([{ id: 1 }, { id: 2, cs: { curse: 0.02 }, ab: { penetrating_shot: 1 } }], [{}, {}]);
    x.wait(4000); near(given([1000, null]), 0, 'before the first hit');
    x.use(1, 'auto', [0, null]); near(given([1000, null]), 0, 'a miss puts none');
    for (let i = 1; i <= 7; i++) { x.wait(1000); x.use(1, i % 2 ? 'auto' : 'penetrating_shot', [10, null]); const k = Math.min(i, 5); near(given([1000 + 20 * k, null]), 20 * k, i + ' hits'); }
    near(given([null, 1000]), 0, 'the other enemy has none');
    x.wait(14999); near(given([1100, null]), 100, 'the last hit renewed all five'); x.wait(1); near(given([1000, null]), 0, 'gone after 15 s');
    x.use(1, 'auto', [10, null]); near(given([1020, null]), 20, 'and starts over');
    assert.deepEqual(x.row(1).pieces, [], "the wearer's own hits: own damage"); x.view().rows.forEach(addsUp);
});

test('a fight the game sends again half-way: what is on an enemy then counts for whoever put it there, and goes on', () => {
    const curse = (f) => buff('curse', 'damage_taken', { f }, T0 - 2000, 15), on = (mates, foe) => { const x = rig(); x.fight([{ id: 1 }, ...mates], [foe]); x.wait(1000); return x; };
    const x = on([{ id: 2, cs: { curse: 0.02 } }], { cs: { damageTaken: 0.04 }, buffs: curse(0.04) });
    x.use(0, 'auto', [1040]); near(from(x.row(0), 1).exact, 40); near(x.row(0).own, 1000);
    x.use(1, 'auto', [10]); x.use(0, 'auto', [1060]); near(from(x.row(0), 1).exact, 100, 'the third, not the first');
    const y = on([{ id: 2 }], { cs: { damageTaken: 0.04 }, buffs: curse(0.04) });
    y.use(0, 'auto', [1040]); near(from(y.row(0), -1).exact, 40, 'nobody here wears it: given to nobody');
    const hurt = { cs: { damageTaken: 0.05 }, buffs: buff('fracturing_impact', 'damage_taken', { f: 0.05 }, T0 - 2000, 10) };
    const z = on([{ id: 2, ab: { fracturing_impact: 1 } }], hurt); z.use(0, 'auto', [1050]); near(from(z.row(0), 1).exact, 50, 'a debuff: who has the ability');
    z.wait(9000); z.use(0, 'auto', [1000]); near(from(z.row(0), 1).exact, 50, 'and it ends');
    const own = on([{ id: 2, ab: { guardian_aura: 1 } }], { d: { totalArmor: 100 }, buffs: buff('guardian_aura_armor', 'armor', { f: 100 }, T0 - 2000, 120) }); own.use(0, 'auto', [500]); assert.deepEqual(own.row(0).pieces, [], "an enemy's own buff is nobody's");
});

test('messages that come later and later: a buff whose cast was seen ends by its own cast, not by the middle of the last gaps', () => {
    const x = rig(), me = { id: 1, cs: { physicalAmplify: 0.2 } }, mate = { id: 2, ab: { fierce_aura: 1 } }; let lag = 0, at = T0 - 1000;
    x.fight([{ ...me, buffs: fierce(0.2, at) }, mate]);
    for (let i = 0; i < 12; i++) { x.wait(100000); lag += i < 10 ? 0 : 40000; x.use(1, 'fierce_aura', []); at = x.s.t - lag; x.wait(4000); x.fight([{ ...me, buffs: fierce(0.2, at) }, mate]); }
    x.wait(115000); x.use(0, 'auto', [1200]); near(from(x.row(0), 1).exact, 200, '119 s after the cast');
    x.wait(1100); x.use(0, 'auto', [1000]); near(from(x.row(0), 1).exact, 200, '120.1 s after it: nothing more');
    x.wait(3000); x.fight([{ ...me, buffs: fierce(0.2, at) }, mate]); x.wait(1000); x.use(0, 'auto', [1200]); near(from(x.row(0), 1).exact, 200, 'the game still sends it: it is on'); x.wait(3200); x.use(0, 'auto', [1000]); near(from(x.row(0), 1).exact, 200, 'but not for the whole fight');
});

test('a buff whose cast was not seen ends by the start time the game wrote and the measured gap', () => {
    const x = rig(), me = { id: 1, cs: { physicalAmplify: 0.2 } }, mate = { id: 2, ab: { fierce_aura: 1 } }; let at = T0 - 1000 - LAG;
    x.fight([{ ...me, buffs: fierce(0.2, at) }, mate]);
    for (let i = 0; i < 5; i++) { x.wait(100000); x.use(1, 'fierce_aura', []); at = x.s.t - LAG; x.wait(4000); x.fight([{ ...me, buffs: fierce(0.2, at) }, mate]); }
    x.wait(90000); at = x.s.t - 100000 + 60000 - LAG; x.fight([{ ...me, buffs: fierce(0.2, at) }, mate]); // cast 40 s ago, in between
    x.wait(79000); x.use(0, 'auto', [1200]); near(from(x.row(0), 1).exact, 200, '119 s after it'); x.wait(1100); x.use(0, 'auto', [1000]); near(from(x.row(0), 1).exact, 200, '120.1 s after it: nothing more');
});

test("a gap that cannot be true is not used: what the game just sent is on, and stays the one's who has the ability, as an estimate", () => {
    const run = (ago) => { const x = rig(); x.fight([{ id: 1, cs: { physicalAmplify: 0.2 }, buffs: fierce(0.2, T0 - ago) }, { id: 2, ab: { fierce_aura: 1 } }]); x.wait(1000); x.use(0, 'auto', [1200]); const r = x.row(0); addsUp(r); return r; };
    near(from(run(60000), 1).exact, 200, 'started a minute ago');
    for (const ago of [-60000, 200000]) { const r = run(ago); near(from(r, 1).exact, 0); near(from(r, -1).exact + from(r, -1).avg, 0); near(from(r, 1).avg, 200, ago < 0 ? 'starts in the future' : 'ended long ago'); near(r.own, 1000); }
    const x = rig(); x.fight([{ id: 1, buffs: fierce(0.2, T0 + 60000), ab: { fierce_aura: 1 } }, { id: 2 }]); x.wait(1000); x.use(0, 'auto', [1200]); assert.deepEqual(x.row(0).pieces, [], "the player's own stays own");
});

test('"Origin not known" is only for an ability two members have and nobody was seen to cast, on players and on enemies', () => {
    const off = T0 + 60000, me = { id: 1, style: 'magic', type: 'nature' }, soft = { d: { totalNatureResistance: 80 }, buffs: buff('toxic_pollen_nature_resistance', 'nature_resistance', { f: -20 }, off, 10) };
    const on = (mates, mine = {}) => { const x = rig(); x.fight([{ ...me, ...mine }, ...mates], [soft]); x.wait(1000); x.use(0, 'auto', [1000]); const r = x.row(0); addsUp(r); return r; }, pollen = { toxic_pollen: 1 };
    near(from(on([{ id: 2, ab: pollen }]), 1).avg, 100, "on an enemy, the one teammate's"); assert.deepEqual(on([{ id: 2 }], { ab: pollen }).pieces, [], 'their own');
    near(from(on([{ id: 2, ab: pollen }, { id: 3, ab: pollen }]), -1).avg, 100, 'two have it');
    // who was seen to put it there last keeps it when the fight is sent again
    const x = rig(), all = [me, { id: 2, ab: pollen }, { id: 3, ab: pollen }]; x.fight(all, [{ d: { totalNatureResistance: 100 } }]); x.wait(1000); x.use(2, 'toxic_pollen', [5]); x.wait(1000);
    x.fight(all, [soft]); x.wait(1000); x.use(0, 'auto', [1000]); near(from(x.row(0), 2).avg, 100); near(from(x.row(0), -1).avg, 0);
    // an aura two have, its caster seen, the clock wrong
    const y = rig(), aura = { id: 1, cs: { physicalAmplify: 0.25 }, buffs: fierce(0.25, T0 - 9000) }, two = [{ id: 2, ab: { fierce_aura: 1 } }, { id: 3, ab: { fierce_aura: 1, critical_aura: 1 } }];
    y.fight([aura, ...two]); y.use(2, 'fierce_aura'); y.wait(4000); y.fight([{ ...aura, cs: { physicalAmplify: 0.25, criticalDamage: 0.5 }, buffs: { ...fierce(0.25, T0 - LAG), ...buff('critical_aura_damage', 'critical_damage', { f: 0.25 }, T0 + 9e5, 120) } }, ...two]); y.wait(1000); y.use(0, 'auto', [1250 * 1.5], { crit: true });
    assert.ok(from(y.row(0), 2).exact > 0 && from(y.row(0), 2).avg > 0, 'the one whose cast was seen stays exact, the other is an estimate'); assert.ok(!y.row(0).pieces.some((p) => p.slot < 0));
});

test('a debuff an enemy put on a player is not the help of the teammate who has the same ability', () => {
    for (const at of [T0 - 2000, T0 + 60000]) { const y = rig(); y.fight([{ id: 1, ab: { shield_bash: 1 }, d: { totalArmor: 20 }, buffs: buff('toxic_pollen_armor', 'armor', { f: -12 }, at, 10) }, { id: 2, ab: { toxic_pollen: 1 } }]); y.wait(1000); y.use(0, 'shield_bash', [500]); assert.deepEqual(y.row(0).pieces, []); }
});

test('a debuff on the enemies shows for each teammate it helped, and under "gave"', () => {
    const x = rig(), mate = { style: 'magic', type: 'nature' }; x.fight([{ id: 1, ab: { toxic_pollen: 1 } }, { id: 2, ...mate }, { id: 3, ...mate }], [{ d: { totalNatureResistance: 100 } }]);
    x.wait(1000); x.use(0, 'toxic_pollen', [5]); x.use(1, 'auto', [1000]); x.use(2, 'auto', [500]);
    near(from(x.row(1), 0).exact, 100); near(from(x.row(2), 0).exact, 50); near(x.row(0).gave, 150);
    assert.deepEqual(x.view('fight', '1', 'credited').detail.mates.map((m) => [m.slot, m.key, Math.round(m.dealt)]), [[1, ab('toxic_pollen'), 100], [2, ab('toxic_pollen'), 50]]);
});

test("the player's own damage is kept apart by which debuffs of their own were on the enemy, also alone and for the ticks", () => {
    for (const mates of [[], [{ id: 2, ab: { maim: 1 } }]]) {
        const x = rig(); x.fight([{ id: 1, style: 'magic', type: 'nature', ab: { toxic_pollen: 1, frost_surge: 1 } }, ...mates], [{}, {}]); x.wait(1000);
        if (mates.length) x.use(1, 'maim', [7]);
        x.use(0, 'auto', [100]); x.use(0, 'toxic_pollen', [30, 0]); x.use(0, 'auto', [200]); x.use(0, 'auto', [null, 40]); x.use(0, 'frost_surge', [50]); x.use(0, 'auto', [60]); x.wait(9500); x.use(0, 'auto', [70]); x.wait(1000); x.use(0, 'auto', [80]);
        assert.deepEqual(Object.fromEntries(x.view('fight', '1').detail.under), { 'auto|': 220, [ab('toxic_pollen') + '|']: 30, ['auto|' + ab('toxic_pollen')]: 270, [ab('frost_surge') + '|' + ab('toxic_pollen')]: 50, ['auto|' + ab('frost_surge') + '+' + ab('toxic_pollen')]: 60 });
        if (mates.length) assert.deepEqual(x.view('fight', '2').detail.under, [], "only the page's own player");
    }
});

test('a saved session with "Origin not known" rows: each goes to the one who can have cast it, the rest stays', () => {
    const a = { id: 1, style: 'magic', type: 'nature', ab: { toxic_pollen: 1 } }, b = { id: 2, ab: { critical_aura: 1, fierce_aura: 1 } }, c = { id: 3, ab: { fierce_aura: 1 } }, store = {}, x = rig({ store });
    x.fight([a, b, c]); x.wait(1000); x.use(0, 'auto', [1000]); x.wait(3000); x.fight([a, b, c]);
    const s = store[1]; delete s.named; delete s.under; s.got['1'] = { '': { [ab('critical_aura')]: [60, 40], [ab('toxic_pollen')]: [5, 0], [ab('fierce_aura')]: [30, 0] } };
    const y = rig({ store, t: x.s.t + 1000 }); y.fight([a, b, c]); y.wait(1000); y.use(0, 'auto', [1]);
    const v = y.view('session', '1'), r = v.rows[0]; near(r.dealt, 1001); addsUp(r); near(from(r, 1).avg, 100); near(from(r, 1).exact, 0); near(from(r, -1).exact, 30, 'two have it'); near(r.own, 871);
    assert.deepEqual(v.detail.mates.map((m) => [m.slot, m.key]), [[1, ab('critical_aura')], [-1, ab('fierce_aura')]]); credits(v, y.view('session', '1', 'credited'), 'session');
    near(y.view('session', '1', 'credited').detail.by.reduce((t, k) => t + k.dealt, 0), 901, 'by ability: the bar');
    y.wait(3000); y.fight([a, { ...b, ab: {} }, c]); near(from(y.row(0, 'session'), -1).exact, 30, 'later, with another setup, nothing is moved any more');
    // given by another member too in this session: not certain
    delete s.named; s.got['1'] = { '': { [ab('critical_aura')]: [60, 0] }, 3: { [ab('critical_aura')]: [9, 0] } }; const z = rig({ store: { 1: s }, t: x.s.t + 1000 }); z.fight([a, b, c]); near(from(z.row(0, 'session'), -1).exact, 60);
});

test('any mix of buffs, debuffs, crits, casts and ticks adds up to the damage the recorder counted', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)];
    const x = rig(), kit = [{ fierce_aura: 30, maim: 40, berserk: 9, puncture: 5 }, { critical_aura: 20, penetrating_shot: 30, frenzy: 9 }, { mystic_aura: 10, toxic_pollen: 50, entangle: 60, natures_veil: 9 }, { speed_aura: 40, firestorm: 50, smoke_burst: 20, frost_surge: 5 }, { guardian_aura: 40, shield_bash: 60, fracturing_impact: 50 }];
    const style = ['slash', 'ranged', 'magic', 'magic', 'smash'], type = ['physical', 'physical', 'nature', 'fire', 'physical'];
    for (let f = 0; f < 30; f++) {
        const st = x.s.t - 30000, auras = { ...fierce(0.1, st), ...mystic(0.2, st), ...buff('critical_aura_rate', 'critical_rate', { f: 0.07 }, st, 120), ...buff('critical_aura_damage', 'critical_damage', { f: 0.07 }, st, 120), ...buff('speed_aura_attack_speed', 'attack_speed', { r: 0.1 }, st, 120), ...buff('speed_aura_cast_speed', 'cast_speed', { f: 0.1 }, st, 120), ...buff('guardian_aura_armor', 'armor', { f: 12 }, st, 120) };
        x.fight(kit.map((k, i) => ({ id: i + 1, ab: k, style: style[i], type: type[i], buffs: auras, d: { totalCastSpeed: 0.3, totalArmor: 50 }, cs: { physicalAmplify: 0.3, natureAmplify: 0.4, criticalRate: 0.3, criticalDamage: 0.4, armorPenetration: 0.2 } })), [0, 1, 2].map((i) => ({ d: { totalArmor: 40 * i - 10, totalNatureResistance: 50, totalFireResistance: 60 } })));
        for (let i = 0; i < 60; i++) { x.wait(300); const s = Math.floor(rnd() * 5), a = pick(['auto', ...Object.keys(kit[s])]), area = ABILITIES[ab(a)]?.abilityEffects[0].targetType === 'allEnemies', hurts = a === 'auto' || ABILITIES[ab(a)].abilityEffects[0].effectType.endsWith('/damage'); x.use(s, a, hurts ? [0, 1, 2].map((m) => (m && !area ? null : rnd() < 0.2 ? 0 : 1 + Math.floor(rnd() * 900))) : [], { crit: rnd() < 0.4 }); }
        const enc = x.r.state.cur, v = x.view(); v.rows.forEach((r, i) => { assert.equal(r.dealt, enc.players[i].dealt.total); addsUp(r); });
        x.wait(3000);
    }
    const v = x.view('session'); v.rows.forEach(addsUp); near(v.rows.reduce((a, r) => a + r.gave, 0), v.rows.reduce((a, r) => a + r.pieces.reduce((b, p) => b + p.exact + p.avg, 0), 0), 'what was given is what was received', 1e-3);
    assert.ok(v.rows.every((r) => r.gave > 0 && r.gaveAvg <= r.gave), 'every one of these five gave something');
    assert.deepEqual(plain(sortDamageRows(v.rows, 'gave')).map((r) => r.gave), v.rows.map((r) => r.gave).sort((a, b) => b - a));
    for (const span of ['fight', 'session']) credits(x.view(span), x.view(span, undefined, 'credited'), span);
});
// The credited view of the same moment: the same total; each bar is its own damage plus what its buffs added to the others, which leave their bars;
// the line adds up to the bars, and a session's line ends at them.
function credits(v, c, span) {
    const sum = (rows) => rows.reduce((a, r) => a + r.dealt, 0);
    near(sum(c.rows), sum(v.rows), span + ': the bars add up to the same', 1e-6 * sum(v.rows)); near(c.total, v.total, 'the party total');
    c.rows.forEach((r, i) => {
        addsUp(r); near(r.own, v.rows[i].own, 'own damage');
        const given = v.rows.filter((t) => t.slot !== i).reduce((a, t) => a + from(t, i).exact + from(t, i).avg, 0);
        near(r.dealt, v.rows[i].own + given + from(v.rows[i], -1).exact + from(v.rows[i], -1).avg, 'own + given + unknown', 1e-6 * r.dealt);
        near(r.gave, v.rows[i].gave, 'gave stays'); near(r.hit, v.rows[i].dealt, 'the damage dealt is kept');
        near(c.line.points.reduce((a, p) => a + p.dealt[i], 0), r.dealt, span + ': the credited line adds up to its bar', 1e-6 * Math.max(1, r.dealt));
        if (span === 'session') near(c.line.points[c.line.points.length - 1].rates[i], r.rate, 'the session line ends at its bar', 1e-9 * Math.max(1, r.rate));
    });
    assert.deepEqual(plain(helpTable(c)), plain(helpTable(v)), 'who helped whom is the same in both');
}

test("credited: Toxic Pollen's debuff and an aura move from the receiver's bar to the giver's; the details say what the giver's abilities added", () => {
    const x = rig(), team = [{ id: 1, style: 'magic', type: 'nature', ab: { entangle: 1 }, buffs: fierce(0.2, T0 - 10000 - LAG) }, { id: 2, ab: { toxic_pollen: 1, fierce_aura: 1 } }];
    x.fight(team, [{ d: { totalNatureResistance: 100 } }]); x.wait(1000); x.use(1, 'toxic_pollen', [5]); x.use(0, 'auto', [1800]); x.use(1, 'auto', [700]);
    const v = x.view(), c = x.view('fight', '2', 'credited'), pollen = from(v.rows[0], 1).exact;
    assert.ok(pollen > 0, 'the debuff added to the first player'); credits(v, c, 'fight');
    assert.deepEqual(c.rows[0].pieces, [], 'nothing of the second player stays in the first bar');
    near(c.rows[0].dealt, v.rows[0].own); near(from(c.rows[1], 0).exact + from(c.rows[1], 0).avg, from(v.rows[0], 1).exact + from(v.rows[0], 1).avg, 'it is in the giver\'s bar, in the receiver\'s colour');
    const d = c.detail, by = Object.fromEntries(d.by.map((b) => [b.key, b.dealt]));
    assert.equal(d.credited, true); near(d.by.reduce((a, b) => a + b.dealt, 0), c.rows[1].dealt, 'by ability adds up to the credited bar');
    assert.ok(d.by.every((b) => !b.avg), 'nothing was added to this player: every figure stays exact');
    assert.ok(by[ab('toxic_pollen')] > 5, 'Toxic Pollen: its own 5 plus what its debuff added'); near(d.mates.reduce((a, m) => a + m.dealt, 0), c.rows[1].dealt - c.rows[1].own, 'the teammates list: what this player added to them');
    assert.ok(d.mates.every((m) => m.slot === 0)); near(x.view('fight', '2').detail.by.reduce((a, b) => a + b.dealt, 0), v.rows[1].dealt, 'the dealt view: as before');
    assert.deepEqual(x.view('fight', '2').detail.mates, [], 'in the dealt view nobody added to the second player');
});

test("a player's details: by ability, by enemy, hit rate, crit rate, and each teammate's buff; they add up to the bar, for the fight and the session", () => {
    const x = rig(), foes = [{}, {}], team = [{ id: 1, style: 'ranged', ab: { rain_of_arrows: 1 } }, { id: 2, ab: { fierce_aura: 1, critical_aura: 1 }, buffs: {} }];
    const on = { ...fierce(0.2, T0 - 10000 - LAG), ...buff('critical_aura_damage', 'critical_damage', { f: 0.25 }, T0 - 10000 - LAG, 120), ...buff('critical_aura_rate', 'critical_rate', { f: 0.1 }, T0 - 10000 - LAG, 120) };
    team[0].buffs = on; team[0].cs = { physicalAmplify: 0.2, criticalDamage: 0.25, criticalRate: 0.1 };
    x.fight(team, foes); x.wait(5000);
    x.use(0, 'auto', [600, null]); x.use(0, 'auto', [0, null]); x.use(0, 'rain_of_arrows', [300, 900], { crit: true }); x.use(0, 'rain_of_arrows', [0, 600]);
    const look = (v) => { const d = v.detail, r = v.rows[0]; return { d, r, by: Object.fromEntries(d.by.map((b) => [b.key, [b.dealt, b.blows, b.landed, b.crits]])) }; };
    let { d, r, by } = look(x.view('fight', '1'));
    assert.deepEqual(by, { [ab('rain_of_arrows')]: [1800, 4, 3, 2], auto: [600, 2, 1, 0] }); assert.deepEqual([d.blows, d.landed, d.crits], [6, 4, 2]);
    assert.equal(d.by[0].key, ab('rain_of_arrows'), 'the most first'); near(d.by[0].share, 0.75); near(d.by[0].rate, 360);
    assert.deepEqual(d.foes.map((f) => f.dealt), [2400], 'two enemies of one kind are one row');
    near(d.mates.reduce((a, m) => a + m.dealt, 0), r.dealt - r.own, 'the buffs add up to the pieces'); assert.equal(r.dealt, 2400);
    const aura = d.mates.find((m) => m.key === ab('critical_aura')), strong = d.mates.find((m) => m.key === ab('fierce_aura'));
    assert.equal(d.mates.length, 2); assert.ok(aura.exact > 0 && aura.avg > 0, 'crit damage exact, crit chance an average'); assert.equal(strong.avg, 0); assert.equal(strong.slot, 1);
    near(strong.exact, (600 + 600) / 6 + d.mates.reduce((a, m) => a + m.dealt, 0) - aura.dealt - 200, 'Fierce Aura', 1e-6); assert.ok(strong.exact > 200, 'a sixth of the plain hits, and its part of the crits');
    x.wait(5000); x.fight(team, foes); x.wait(5000); x.use(0, 'auto', [1000, null]);
    ({ d, r, by } = look(x.view('session', '1'))); assert.deepEqual(by.auto, [1600, 3, 2, 0]); assert.deepEqual([d.blows, d.landed, d.crits], [7, 5, 2]); assert.equal(r.dealt, 3400);
    near(d.mates.reduce((a, m) => a + m.dealt, 0), r.dealt - r.own, 'in the session too'); assert.equal(d.mates.length, 2);
    assert.equal(x.view('session', '2').detail.by.length, 0); assert.equal(x.view('session').detail, null); assert.equal(x.view('session', '9').detail, null, 'a player who left');
});

test('a player who dies and respawns has lost every buff; those they gave stay on the others; a Revive keeps them; an aura does not reach the dead', () => {
    // the simulator's rules: processPlayerRespawnEvent clears the respawning player's buffs only, processRevive clears none, an ability reaches only those with HP left
    const team = () => [{ id: 1, cs: { physicalAmplify: 0.2 }, buffs: fierce(0.2, T0 - 10000 - LAG) }, { id: 2, ab: { fierce_aura: 1 }, cs: { physicalAmplify: 0.2 }, buffs: fierce(0.2, T0 - 10000 - LAG) }, { id: 3, ab: { revive: 1 } }];
    const rise = (x, slot, hp, extra) => x.r.handle({ type: 'battle_updated', battleId: x.s.id, pMap: { [slot]: { cHP: hp }, ...extra }, mMap: {} }, x.s.t);
    const go = () => { const x = rig(); x.fight(team()); x.wait(4000); return x; }, gave = (x) => { const b = x.row(0); x.use(0, 'auto', [1200]); const a = x.row(0); return a.pieces.reduce((s, p) => s + p.exact + p.avg, 0) - b.pieces.reduce((s, p) => s + p.exact + p.avg, 0); };
    let x = go(); near(gave(x), 200, 'alive'); rise(x, 0, 0); x.wait(5000); rise(x, 0, 1000); near(gave(x), 0, 'respawned: nothing on them any more');
    x.use(1, 'fierce_aura'); near(gave(x), 200, 'a new cast counts again');
    x = go(); rise(x, 1, 0); near(gave(x), 200, 'the caster is dead: the aura stays on the others'); x.wait(5000); rise(x, 1, 1000); near(gave(x), 200, 'and after the caster respawned');
    const revive = (y) => { y.r.handle({ type: 'battle_updated', battleId: y.s.id, pMap: { 2: { abilityHrid: ab('revive'), isAutoAtk: false } }, mMap: {} }, y.s.t); rise(y, 0, 300, { 2: { atkCounter: ++y.s.atk[2], isAutoAtk: true } }); };
    x = go(); rise(x, 0, 0); x.wait(5000); revive(x); near(gave(x), 200, 'revived by a teammate: the buffs are still on');
    x = rig(); x.fight([{ id: 1 }, team()[1], team()[2]]); x.wait(4000); rise(x, 0, 0); x.use(1, 'fierce_aura'); revive(x); near(gave(x), 0, 'cast while they were dead'); x.use(1, 'fierce_aura'); near(gave(x), 200, 'cast again once they are up');
});

test('who helped whom: a row per giver, a column per player; each column adds up to the damage dealt, each row to "gave"', () => {
    const x = rig(), on = { ...fierce(0.2, T0 - 10000 - LAG), ...buff('speed_aura_attack_speed', 'attack_speed', { r: 0.05 }, T0 - 10000 - LAG, 120), ...mystic(0.2, T0 - 10000 - LAG) };
    const team = [{ id: 1, ab: { fierce_aura: 1 }, cs: { physicalAmplify: 0.2 }, buffs: on }, { id: 2, ab: { speed_aura: 1, mystic_aura: 1 }, cs: { physicalAmplify: 0.2 }, buffs: on }, { id: 3, type: 'nature', style: 'magic', ab: { mystic_aura: 1 }, cs: { natureAmplify: 0.2 }, buffs: on }];
    x.fight(team); x.wait(5000); x.use(0, 'auto', [1050]); x.use(1, 'auto', [1200]); x.use(2, 'auto', [600]);
    const v = x.view(), t = plain(helpTable(v)), part = (c) => (c ? c.exact + c.avg : 0);
    assert.deepEqual(t.map((r) => r.slot), [0, 1, 2, -1], 'the row of unknown origin comes last, and only because there is one');
    v.rows.forEach((r, i) => near(t.reduce((a, g) => a + part(g.cells[i]), 0), r.dealt, 'column ' + i));
    v.rows.forEach((r, i) => near(t[i].cells.reduce((a, c, k) => a + (k === i ? 0 : part(c)), 0), r.gave, 'row ' + i));
    near(t[1].cells[0].avg, 1050 * 0.05 / 1.05, 'Speed Aura on the first player'); near(t[0].cells[1].exact, 1200 * 0.2 / 1.2, 'Fierce Aura on the second'); assert.equal(part(t[0].cells[2]), 0, 'Fierce Aura does nothing for a nature hit');
    near(t[0].cells[0].exact, 1000, "the diagonal is the player's own damage"); assert.ok(part(t[3].cells[2]) > 90, 'Mystic Aura, which two of them have');
    assert.deepEqual(plain(helpTable({ rows: v.rows.slice(0, 1).map((r) => ({ ...r, pieces: [] })) })).map((r) => r.slot), [0]);
});

test('in the details a tick of damage over time is its own row and no blow; a buff of unknown origin stays apart', () => {
    const x = rig(), two = [{ id: 1, type: 'nature', style: 'magic', ab: { toxic_pollen: 1 }, cs: { natureAmplify: 0.2 }, buffs: { ...mystic(0.2, T0 - 10000 - LAG), ...buff('speed_aura_attack_speed', 'attack_speed', { r: 0.05 }, T0 - 10000 - LAG, 120) } }, { id: 2, ab: { mystic_aura: 1, speed_aura: 1 } }, { id: 3, ab: { mystic_aura: 1 } }];
    x.fight(two); x.wait(4000); x.use(0, 'auto', [600]);
    const d = x.view('fight', '1').detail;
    assert.deepEqual(d.mates.map((m) => [m.slot, m.key]), [[1, ab('speed_aura')], [-1, ab('mystic_aura')]], 'two players have Mystic Aura and no cast was seen: last, though it is more'); near(d.mates[1].exact, 600 * (0.2 * 1.05 + 0.2) / 2 / (1.2 * 1.05));
    const y = rig(); y.fight([{ id: 1, ab: { maim: 1 } }]); y.wait(1000); y.use(0, 'maim', [900]); for (let i = 0; i < 3; i++) { y.wait(3000); y.tick([300]); }
    const e = y.view('fight', '1');
    assert.equal(e.rows[0].dealt, 1800); assert.deepEqual(e.detail.by.map((b) => [b.key, b.dealt, b.blows, b.landed]), [[ab('maim'), 900, 1, 1], [ab('maim') + ':dot', 900, 0, 0]]); assert.equal(e.detail.blows, 1);
});

// ---- the talismans that change damage ----
// Player 1's hits: 100 base, player 2's Fierce Aura x1.2, no armor, crits x1: a crit is 120 (20 of it the aura's), any other hit 1.2 to 120.
const okFight = (cs, foes) => { const x = rig(); x.fight([{ id: 1, cs: { physicalAmplify: 0.2, ...cs }, buffs: fierce(0.2, T0 - 9000) }, { id: 2, ab: { fierce_aura: 1 } }], foes); x.wait(1000); return x; };
const mateGot = (x) => { const r = x.row(0); addsUp(r); return from(r, 1); };
const step = (x, drops, opt) => { const was = mateGot(x); x.wait(1000); x.use(0, 'auto', drops, opt); const now = mateGot(x); return { exact: now.exact - was.exact, avg: now.avg - was.avg }; };
const CRIT = { crit: true };

test("Overkill: a crit of 120 on an enemy with 20 HP stores half of the 100 beyond it; the next hit's 50 more are the wearer's own", () => {
    const x = okFight({ overkill: 0.5 }, [{ hp: 20 }, {}]);
    near(step(x, [20], CRIT).exact, 20 / 6, 'the killing hit');
    const next = step(x, [null, 170], CRIT); near(next.exact, 20, 'the aura adds 20 to the 120, nothing to the 50'); near(next.avg, 0);
    near(step(x, [null, 120], CRIT).exact, 20, 'the store is used once');
});

test('Overkill: a miss keeps the store, only the first target gets it, and it goes on into the next fight', () => {
    const x = okFight({ overkill: 0.5 }, [{ hp: 20 }, {}, {}]);
    step(x, [20], CRIT);
    near(step(x, [null, 0, 120], CRIT).exact, 20, 'the first target missed: the second one gets nothing of it');
    x.wait(3000); x.fight([{ id: 1, cs: { overkill: 0.5, physicalAmplify: 0.2 }, buffs: fierce(0.2, T0 - 9000) }, { id: 2, ab: { fierce_aura: 1 } }], [{}, {}]);
    x.wait(1000); x.use(0, 'auto', [170, 120], CRIT); x.wait(3000); near(mateGot(x).exact, 40, 'in the next fight: 20 of each target');
});

test('Overkill: after a crit kill the store is known, so a plain hit is split exactly too; after a plain kill it is an average, until a crit shows it', () => {
    const a = okFight({ overkill: 0.5 }, [{ hp: 20 }, {}]);
    step(a, [20], CRIT); const p = step(a, [null, 110]); near(p.exact, 10, '110 less 50 is 60, a sixth of it from the aura'); near(p.avg, 0);
    // a plain kill: the hit was 20 to 120, 70 in the middle, so 50 beyond and 25 stored
    const b = okFight({ overkill: 0.5 }, [{ hp: 20 }, {}]);
    step(b, [20]); const q = step(b, [null, 85]); near(q.avg, 10); near(q.exact, 0);
    const c = okFight({ overkill: 0.5 }, [{ hp: 20 }, {}]);
    step(c, [20]); const r = step(c, [null, 153], CRIT); near(r.exact, 20, 'the crit is 120, so 33 were stored'); near(r.avg, 0);
});

test("Overkill: a hit with no store in it stays as it was: another player's, one without the talisman, a crit with nothing on top", () => {
    const x = rig(), team = [{ id: 1, cs: { overkill: 0.5, physicalAmplify: 0.2 }, buffs: fierce(0.2, T0 - 9000) }, { id: 2, ab: { fierce_aura: 1 } }, { id: 3, cs: { physicalAmplify: 0.2 }, buffs: fierce(0.2, T0 - 9000) }];
    x.fight(team, [{ hp: 20 }, {}]); x.wait(1000); x.use(0, 'auto', [20], CRIT); x.wait(1000); x.use(2, 'auto', [null, 120], CRIT);
    near(from(x.row(2), 1).exact, 20, 'the third player has no store');
    const y = okFight({}, [{ hp: 20 }, {}]); step(y, [20], CRIT); near(step(y, [null, 120], CRIT).exact, 20);
    const z = okFight({ overkill: 0.5 }, [{ hp: 20 }, {}]); step(z, [20], CRIT); near(step(z, [null, 120], CRIT).exact, 20, 'nothing is taken out');
});

test("Shatter: a crit's armor penetration counts in that crit, and not in other hits", () => {
    // armor 100, player 2's Toxic Pollen -12; Shatter 0.5
    const go = (opt, drop) => { const x = rig(); x.fight([{ id: 1, cs: { shatter: 0.5 } }, { id: 2, ab: { toxic_pollen: 1 } }], [{ d: { totalArmor: 100 } }]); x.wait(1000); x.use(1, 'toxic_pollen', [5]); x.wait(100); x.use(0, 'auto', [drop], opt); return mateGot(x).exact; };
    near(go(CRIT, 1000), 1000 * (1 - (100 / (100 + 100 / 1.5)) / (100 / (100 + 88 / 1.5))), 'crit');
    near(go({}, 1000), 1000 * (1 - (100 / 200) / (100 / 188)), 'no crit');
});

test("Smite, Mayhem and Pierce against the last enemy are their owner's: a teammate's share of the hit stays as it is, and Overkill's part is right", () => {
    // Smite 0.5 on an enemy of 10,000 max HP: a crit is 180, 30 of it the aura's. The killed one has 20 max HP: 120.12, so 121, and 50.5 stored.
    const x = okFight({ overkill: 0.5, smite: 0.5 }, [{ hp: 20 }, { hp: 10000 }, { hp: 10000 }]);
    step(x, [20], CRIT); near(step(x, [null, 230], CRIT).exact, 30);
    // Finisher 0.5 on an enemy at half its HP or less: 180 again, and the killed one (20 of 100 HP left) took a crit of 180: 80 stored
    const f = okFight({ overkill: 0.5, finisher: 0.5 }, [{ hp: 100 }, {}, {}]);
    step(f, [80]); step(f, [20], CRIT); near(step(f, [null, 200], CRIT).exact, 20, '120 and the 80 stored');
    // Mayhem: the enemy left alone takes 126 from a crit, 21 of it the aura's
    const y = okFight({ overkill: 0.5, mayhem: 0.1 }, [{ hp: 20 }, {}]);
    step(y, [20], CRIT); near(step(y, [null, 176], CRIT).exact, 21);
    // Pierce: 0.1 more penetration on the last enemy only
    const go = (...foes) => { const z = rig(); z.fight([{ id: 1, cs: { pierce: 0.27 } }, { id: 2, ab: { toxic_pollen: 1 } }], foes.map(() => ({ d: { totalArmor: 100 } }))); z.wait(1000); z.use(1, 'toxic_pollen', foes.map(() => 5)); z.wait(100); z.use(0, 'auto', foes); return mateGot(z).exact; };
    const last = 1000 * (1 - (100 / (100 + 100 / 1.1)) / (100 / (100 + 88 / 1.1))), other = 1000 * (1 - 188 / 200);
    near(go(1000), last, 'the only enemy'); near(go(1000, null), other, 'the first of two'); near(go(1000, 1000), other + last, 'an attack that goes on to the last one');
});

console.log(n + ' tests passed');
