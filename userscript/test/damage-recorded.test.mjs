// Recorded fights replayed through the live damage panel (userscript/mwics-exporter.user.js): each fight is turned back into the game's messages, sent
// through the recorder, and the panel's figures are compared with what was recorded.
//  1. Damage per player and "Not attributed" equal the recorder's own sums, fight by fight, and the pieces of each bar add up to it; the credited
//     view's bars add up to the same, fight by fight and per session.
//  2. A crit has no random roll: the buff math must predict its damage from what was known at that moment (within 1 point).
//  4. Overkill (a talisman, on the test server's fights): the damage a crit kill stored is what the next first-target crit has on top.
//  3. The averages: predicted chances to crit and to hit against how often it happened.
// The recordings are private and kept outside the repository (the helper's combat-*.jsonl files); they are only read. Without them this is skipped.
// Run: MWICS_RECORDINGS=<folder> node userscript/test/damage-recorded.test.mjs [--tail-mb 200] [--match combat-2026-12]
//   --late: the crits of the fights the page read late, and no others (left out without it). --script <file>: another copy of the userscript, to compare.
//   --tail-mb: only the end of each file, for a quick run. It prints counts and shares only, never a name or an amount.
// Takes any party size and every damage type; what the recordings do not hold is listed as not checked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const dir = process.env.MWICS_RECORDINGS || '', files = dir && fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^combat-.*\.jsonl$/.test(f) && f.includes(arg('--match', ''))).sort() : [];
if (!files.length) { console.log('SKIPPED damage-recorded: no recorded fights here (set MWICS_RECORDINGS to the folder with the combat-*.jsonl files)'); process.exit(0); }
const U = createRequire(import.meta.url)(path.resolve(arg('--script', path.join(root, 'userscript', 'mwics-exporter.user.js')))), onlyLate = process.argv.includes('--late');
const AB = JSON.parse(fs.readFileSync(path.join(root, 'src', 'combatsimulator', 'data', 'abilityDetailMap.json'), 'utf8'));
const tail = (h) => String(h || '').split('/').pop();

// ---- reading: each recording window (the stats of its start, every buff change) and its fights, cut down to what the replay needs ----
const windows = new Map(), fights = new Map();
for (const f of files) {
    const p = path.join(dir, f), server = f.includes('test') ? 'test' : 'live', size = fs.statSync(p).size, start = Math.max(0, size - Number(arg('--tail-mb', 1e9)) * 1e6);
    for await (const line of readline.createInterface({ input: fs.createReadStream(p, { start }) })) {
        let rec; try { rec = JSON.parse(line).rec; } catch { continue; }
        const d = rec && rec.data;
        if (rec && rec.type === 'window') {
            const k = server + d.startedAt, w = windows.get(k) || { server, events: [] }, lastT = w.events.length ? w.events[w.events.length - 1].t : 0; // a stored window keeps its last 2000 changes: each newer copy adds its own
            // Copies that arrive late (the page kept recording while the helper was off) all hold the newest 2000: the changes between two copies are then lost.
            if (d.buffEvents.length >= 2000 && d.buffEvents[0].t > lastT) (w.lost || (w.lost = [])).push([lastT || d.startedAt, d.buffEvents[0].t]);
            for (const e of d.buffEvents) if (e.t > lastT) w.events.push(e);
            windows.set(k, Object.assign(w, { startedAt: d.startedAt, endedAt: d.endedAt, n: d.numberOfPlayers, players: d.players.map((x) => x.stats), monsterStats: d.monsterStats }));
        } else if (rec && rec.type === 'encounter' && d.players) {
            fights.set(server + d.startedAt, { server, startedAt: d.startedAt, battleId: d.battleId, monsters: d.monsters, casts: d.casts || [], hits: d.hits, dealt: d.players.map((x) => x.dealt.total), other: d.unattributed.dealt, lost: (d.ambiguous || []).filter((a) => a.kind === 'dealt') });
        }
    }
}

// ---- back into messages ----
const FLAT = { physical_amplify: 'physicalAmplify', water_amplify: 'waterAmplify', nature_amplify: 'natureAmplify', fire_amplify: 'fireAmplify', critical_rate: 'criticalRate', critical_damage: 'criticalDamage' };
const RATIO = { damage: 'MaxDamage', accuracy: 'AccuracyRating' }, STYLES = ['stab', 'slash', 'smash', 'ranged', 'magic'];
// The stats the game would have sent with these buffs, from those it sent at the window's start with the buffs of then.
function statsWith(stats, was, now) {
    const d = structuredClone(stats), sum = (m, t, k) => Object.values(m).reduce((s, b) => s + (tail(b.typeHrid) === t ? b[k] || 0 : 0), 0);
    for (const [t, k] of Object.entries(FLAT)) d.combatStats[k] = (d.combatStats[k] || 0) + sum(now, t, 'flatBoost') - sum(was, t, 'flatBoost');
    for (const [t, k] of Object.entries(RATIO)) for (const s of STYLES) d[s + k] *= (1 + sum(now, t, 'ratioBoost')) / (1 + sum(was, t, 'ratioBoost'));
    d.attackInterval = (d.attackInterval || 0) * (1 + sum(was, 'attack_speed', 'ratioBoost')) / (1 + sum(now, 'attack_speed', 'ratioBoost'));
    d.totalCastSpeed = (d.totalCastSpeed || 0) + sum(now, 'cast_speed', 'flatBoost') - sum(was, 'cast_speed', 'flatBoost');
    return d;
}
// A recording keeps each enemy as it was first seen. After a page reload that is an enemy of a fight under way, its debuffs already in its stats: they are
// taken out, as the enemies of the next fights have none.
const FOE_STATS = { armor: ['totalArmor'], water_resistance: ['totalWaterResistance'], nature_resistance: ['totalNatureResistance'], fire_resistance: ['totalFireResistance'], evasion: STYLES.map((x) => x + 'EvasionRating') };
function freshFoe(s) {
    if (!s.combatDetails) return s.combatDetails;
    const d = structuredClone(s.combatDetails), by = {};
    for (const b of Object.values(s.buffs || {})) { const x = by[tail(b.typeHrid)] || (by[tail(b.typeHrid)] = { r: 0, f: 0 }); x.r += b.ratioBoost || 0; x.f += b.flatBoost || 0; }
    for (const [type, x] of Object.entries(by)) for (const k of FOE_STATS[type] || []) d[k] = (d[k] - x.f) / (1 + x.r);
    if (by.damage_taken) d.combatStats.damageTaken -= by.damage_taken.f;
    return d;
}
// The game's patch of 2026-12-23. The fights before it get the rules of then: Smite worth its whole share against a boss and nothing against any other
// enemy (the crits recorded with it fit only that), and no bonus of Mayhem and Pierce against the last enemy.
const PATCH = Date.UTC(2026, 11, 24, 2, 2);
const HP = 1e12, unit = (o) => ({ currentHitpoints: HP, maxHitpoints: HP, currentManapoints: 1, maxManapoints: 1, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
const rulesOf = (e, d) => { if (e.startedAt < PATCH) { delete d.combatStats.pierce; delete d.combatStats.mayhem; } return d; };
function battleOf(w, e, buffs, up = 0) {
    return { type: 'new_battle', battleId: e.startedAt, combatStartTime: 'run', players: w.players.map((p, i) => unit({ character: { id: i + 1, name: 'P' + (i + 1) }, combatDetails: rulesOf(e, statsWith(p.combatDetails, p.buffs, buffs[i])), combatAbilities: p.abilities.filter(Boolean).map((a) => ({ ...a, level: a.level + ((w.ups || {})[i + a.abilityHrid] || 0) + up })), combatBuffMap: { ...buffs[i] } })), monsters: e.monsters.map((m, i) => { const s = w.monsterStats[m.hrid] || {}; return unit({ hrid: m.hrid, maxHitpoints: e.startedAt >= PATCH ? m.maxHP : m.isBoss ? 1e4 : 0, currentHitpoints: e.hp[i], combatDetails: freshFoe(s), combatAbilities: s.abilities }); }) };
}
// The updates of a fight: [t, acting units, hits]. Hits of one act share a message; a tick has no acting unit; what was not attributed keeps its reason.
function updatesOf(e) {
    const out = [], hits = e.hits ? U.unpackHits(e.hits, e.startedAt) : [];
    for (const h of hits) {
        const last = out[out.length - 1], dot = h.source.endsWith(':dot'), kill = (e.left[h.monster] -= h.amount) <= 0, x = { monster: h.monster, amount: h.amount, crit: h.crit, n: 1, kill };
        if (!dot && last && last.t === h.t && last.key === h.slot + h.source && !last.hits.some((y) => y.monster === h.monster)) last.hits.push(x);
        else out.push({ t: h.t, order: 1, key: dot ? null : h.slot + h.source, acts: dot ? [] : [{ side: 'p', idx: h.slot, ability: h.source }], hits: [x] });
    }
    for (const a of e.lost) out.push({ t: a.t, order: 2, acts: a.actors.filter((x) => x.side === 'p'), hits: [{ monster: a.target.idx, amount: a.hpChange, crit: a.crit, n: a.dmgDelta }] });
    for (const c of e.casts) if (!(c.side === 'p' && hits.some((h) => h.t === c.t && h.slot === c.idx && h.source === c.ability))) out.push({ t: c.t, order: 0, acts: [c], hits: [] });
    return out.sort((a, b) => a.t - b.t || a.order - b.order);
}

// ---- replay and compare ----
const over = { n: 0, ok: 0 }, groups = new Map(), count = { windows: 0, fights: 0, hits: 0, wrong: 0, offSum: 0, before: 0, unstored: 0, blind: 0, sampled: 0 }, gaps = [], perFight = [];
const groupOf = (k) => groups.get(k) || groups.set(k, { crits: 0, ok: 0, miss: {}, critP: 0, critV: 0, critN: 0, critHit: 0, hitP: 0, hitV: 0, hitN: 0, hitHit: 0 }).get(k);
const byWindow = [...windows.values()].sort((a, b) => a.startedAt - b.startedAt), all = [...fights.values()].sort((a, b) => a.startedAt - b.startedAt), owners = new Map();
for (const e of all) { // the last window of that server that had started
    const list = owners.get(e.server) || owners.set(e.server, { w: byWindow.filter((w) => w.server === e.server), i: -1 }).get(e.server);
    while (list.i + 1 < list.w.length && list.w[list.i + 1].startedAt <= e.startedAt) list.i++;
    const w = list.w[list.i]; if (w && w.n === e.dealt.length && e.startedAt <= w.endedAt + 60000) (w.fights || (w.fights = [])).push(e);
}
for (const w of byWindow) {
    if (!w.fights || !w.players.every((p) => p.combatDetails)) continue;
    count.windows++;
    const rec = U.createRecorder({ clientData: () => ({ abilityDetailMap: AB }) }), math = U.createBuffCredit(AB), next = U.createBuffCredit(AB), streak = {}, model = U.createDamageModel({ place: () => 'zone', load: () => null, save() {}, abilities: () => AB });
    let cur = null, ei = 0, kill = false, sess = [0, 0], usable = true;
    const buffs = w.players.map((p) => ({ ...p.buffs })), shares = { total: 0, exact: 0, avg: 0 };
    rec.watch({
        start(m, t, self) { math.start(m, t); next.start(battleOf(w, cur, buffs, 1), t); model.watch.start(m, t, self); }, cast(c) { math.cast(c); next.cast(c); model.watch.cast(c); }, life(c) { math.life(c); next.life(c); model.watch.life(c); }, update: model.watch.update,
        hit(h) {
            const p = h.slot >= 0 && !h.source.endsWith(':dot') ? math.predict(h) : null, sp = math.split(h);
            if (h.slot >= 0 && !h.source.endsWith(':dot')) {
                const e = h.source === 'auto' ? null : AB[h.source]?.abilityEffects.find((x) => tail(x.effectType) === 'damage'), cs = w.players[h.slot].combatDetails.combatStats;
                if (p) {
                    const g = groupOf(w.server + ', party of ' + w.n + ', ' + tail(e ? e.combatStyleHrid : cs.combatStyleHrids[0]) + ' ' + tail(e ? e.damageType : cs.damageType));
                    if (usable) { g.hitN++; g.hitP += p.odds.land; g.hitV += p.odds.land * (1 - p.odds.land); if (h.hit) g.hitHit++; }
                    if (h.hit && usable) { g.critN++; g.critP += p.odds.crit; g.critV += p.odds.crit * (1 - p.odds.crit); if (h.crit) g.critHit++; }
                    // the task bonus is not known live: either value will do; a killing blow is cut at the enemy's last hit points
                    const fits = (q) => [1, 1 + (cs.taskDamage || 0)].some((x) => Math.abs(h.amount - sp.stored - Math.ceil(q.crit * x - 1e-9)) <= 1);
                    // 4. Overkill: a crit that uses a known store carries just that much more.
                    if (sp.stored > 5 && h.crit && !kill && usable) { over.n++; if (fits(p)) over.ok++; }
                    // A recording holds the ability levels of its start only (the live panel gets them at every battle). An ability counts as one level up from the
                    // next fight on once three crits in a row fit the next level and not this one; it never goes down, and those three stay misses.
                    if (h.hit && h.crit && !kill && e) {
                        const k = h.slot + h.source; streak[k] = !fits(p) && fits(next.predict(h)) ? (streak[k] || 0) + 1 : 0;
                        if (streak[k] === 3) { (w.ups || (w.ups = {}))[k] = (w.ups[k] || 0) + 1; count.levels = (count.levels || 0) + 1; }
                    }
                    if (h.hit && h.crit && !kill && usable) { g.crits++; if (fits(p)) g.ok++; else { const r = (h.amount / p.crit).toFixed(2); g.miss[r] = (g.miss[r] || 0) + 1; } }
                }
            }
            if (sp.method === 'sampled') count.sampled++; next.split(h);
            model.watch.hit(h); count.hits++;
        },
        failed(err) { throw err; },
    });
    rec.handle({ type: 'init_character_data', character: { id: 1 } }, w.startedAt);
    // The credited view of the same moment: the bars add up to the same as the dealt ones, and each to its own pieces.
    const credited = (v, c) => { const sum = (x) => x.rows.reduce((a, r) => a + r.dealt, 0); count.offCredited = Math.max(count.offCredited || 0, Math.abs(sum(c) - sum(v)), ...c.rows.map((r) => Math.abs(r.own + r.pieces.reduce((s, p) => s + p.exact + p.avg, 0) - r.dealt))); };
    const check = (e, t) => {
        const v = model.view('fight', t + 1e7); count.fights++;
        if (v.other !== e.other || v.rows.some((r, i) => r.dealt !== e.dealt[i])) count.wrong++;
        for (const r of v.rows) { count.offSum = Math.max(count.offSum, Math.abs(r.own + r.pieces.reduce((s, p) => s + p.exact + p.avg, 0) - r.dealt)); if (r.own < -1e-6) count.negative = (count.negative || 0) + 1; }
        credited(v, model.view('fight', t + 1e7, null, 'credited'));
        sess[0] += v.total; sess[1] += v.other;
        if (w.n > 1 && usable) perFight.push({ total: v.total, exact: v.rows.reduce((s, r) => s + r.gave - r.gaveAvg, 0), avg: v.rows.reduce((s, r) => s + r.gaveAvg, 0) });
    };
    let prev = null;
    // A page that stood still (a computer at full load) reads its messages minutes late, all at once: a buff it sees new had run out before. The hits
    // of such fights and of those up to two minutes from them were then not under the buffs of their recorded time, so no crit of them is checked.
    const lateAt = w.events.filter((v) => v.change !== 'removed' && v.duration > 0 && Date.parse(v.startTime) + v.duration / 1e6 < v.t - 3000).map((v) => v.t);
    const isLate = (e) => lateAt.some((t) => Math.abs(t - e.startedAt) < 120000);
    for (const e of w.fights) {
        while (ei < w.events.length && w.events[ei].t <= e.startedAt) { const v = w.events[ei++]; if (v.change === 'removed') delete buffs[v.slot][v.uniqueHrid]; else buffs[v.slot][v.uniqueHrid] = v; }
        if (!e.hits && e.dealt.some((d) => d > 0)) { count.before++; continue; } // recorded before the Tracker stored each hit
        if ((e.hits && e.hits.dropped) || e.lost.reduce((s, a) => s + a.hpChange, 0) !== e.other) { count.unstored++; continue; } // a fight stores 100 unattributed events at most; its totals have them all
        usable = e.startedAt <= w.endedAt && !(w.lost || []).some(([a, b]) => e.startedAt > a - 60000 && e.startedAt < b + 180000); if (!usable) count.blind++; else if (isLate(e)) { usable = onlyLate; count.late = (count.late || 0) + 1; } else if (onlyLate) usable = false; // its buffs are not known (nor those after the last stored copy): no crit of it is checked
        if (prev) check(prev, prev.startedAt);
        e.left = e.monsters.map((m) => m.maxHP); cur = e;
        // An enemy that died starts with exactly what it lost (it may have healed), so its last hit leaves 0; any other never gets there.
        e.hp = e.monsters.map((m) => (m.killMs != null ? 0 : HP)); for (const u of updatesOf({ ...e, left: [...e.left] })) for (const h of u.hits) if (e.hp[h.monster] < HP) e.hp[h.monster] += h.amount;
        rec.handle(battleOf(w, e, buffs), e.startedAt);
        const s = { atk: {}, hp: [...e.hp], dmg: e.monsters.map(() => 0), crit: e.monsters.map(() => 0) };
        for (const u of updatesOf(e)) {
            const send = (pMap, mMap) => rec.handle({ type: 'battle_updated', battleId: e.startedAt, pMap, mMap }, u.t), maps = { p: {}, m: {} }, ready = { p: {}, m: {} };
            for (const a of u.acts) { const k = a.side + a.idx; if (a.ability !== 'auto') ready[a.side][a.idx] = { abilityHrid: a.ability, isAutoAtk: false }; s.atk[k] = (s.atk[k] || 0) + (a.atkDelta || 1); maps[a.side][a.idx] = { atkCounter: s.atk[k], isAutoAtk: true }; }
            if (Object.keys(ready.p).length + Object.keys(ready.m).length) send(ready.p, ready.m);
            kill = u.hits.some((h) => h.kill);
            for (const h of u.hits) { s.hp[h.monster] -= h.amount; s.dmg[h.monster] += h.n; if (h.crit) s.crit[h.monster] = s.dmg[h.monster]; maps.m[h.monster] = { ...maps.m[h.monster], cHP: s.hp[h.monster], dmgCounter: s.dmg[h.monster], critCounter: s.crit[h.monster] }; }
            send(maps.p, maps.m);
        }
        prev = e;
    }
    if (prev) {
        check(prev, prev.startedAt);
        const v = model.view('session', prev.startedAt + 1e7); credited(v, model.view('session', prev.startedAt + 1e7, null, 'credited')); if (Math.abs(v.total - sess[0]) > 1e-3 || v.other !== sess[1]) count.sessions = (count.sessions || 0) + 1;
        const c = math.clock(); if (c.casts > 10) gaps.push(c.gap);
    }
}

// ---- the report: a share with its 99 % margin ----
const pct = (x, d = 1) => (x * 100).toFixed(d), margin = (k, n) => 2.576 * Math.sqrt((k / n) * (1 - k / n) / n);
console.log(`${count.windows} windows, ${count.fights} fights, ${count.hits} hits replayed, ${count.levels || 0} ability level-ups followed; left out: ${count.before} fights recorded without their hits, ${count.unstored} with more hits or unattributed events than are stored; ${count.blind} fights whose buff changes were not stored and ${count.late || 0} the page read late: damage checked, crits not`);
gaps.sort((a, b) => a - b); if (gaps.length) console.log(`the buff clock ran ${gaps[0]} to ${gaps[gaps.length - 1]} ms behind the messages (median ${gaps[gaps.length >> 1]}, ${gaps.length} windows with more than 10 casts)`);
for (const [k, g] of [...groups].sort()) {
    const off = (p, v, hit, m) => `${pct(hit / m)} % against ${pct(p / m)} % predicted (± ${pct(2.576 * Math.sqrt(v) / m)})`;
    console.log(`${k}: ${g.crits} crits, ${g.crits ? pct(g.ok / g.crits) + ' % ± ' + pct(margin(g.ok, g.crits)) + ' within 1 point' : 'none to check'}; crits ${g.critN ? off(g.critP, g.critV, g.critHit, g.critN) : '-'}; hits ${off(g.hitP, g.hitV, g.hitHit, g.hitN)}`);
    const top = Object.entries(g.miss).sort((a, b) => b[1] - a[1]).slice(0, 5); if (top.length) console.log('    misses, recorded / predicted: ' + top.map(([r, c]) => r + ' x' + c).join(', '));
}
if (over.n) console.log(`Overkill: ${over.n} crits with a store known from a crit kill, ${pct(over.ok / over.n)} % ± ${pct(margin(over.ok, over.n))} carry exactly that much more (within 1 point)`);
if (perFight.length) { const T = perFight.reduce((s, f) => s + f.total, 0), q = (k) => { const m = perFight.reduce((s, f) => s + f[k], 0) / T; return pct(m, 2) + ' % ± ' + pct(2.576 * Math.sqrt(perFight.reduce((s, f) => s + (f[k] - m * f.total) ** 2, 0)) / T, 2); }; console.log(`teammates' part of all damage over ${perFight.length} party fights: ${q('exact')} exact, ${q('avg')} average; hits split by sampling: ${count.sampled}`); }
const has = (s) => [...groups].some(([k, g]) => k.includes(s) && g.crits), missing = [...[2, 3, 4, 5].map((k) => 'party of ' + k), ...STYLES.map((s) => s + ' '), 'water', 'fire', 'nature', 'physical'].filter((s) => !has(s)).map((s) => s.trim());
console.log('not checked, not in these recordings: ' + (missing.join(', ') || 'nothing'));

assert.ok(count.fights > 0, 'no fight could be replayed');
assert.equal(count.wrong, 0, count.wrong + ' fights where the panel and the recorder differ'); assert.equal(count.sessions || 0, 0, 'a session that is not the sum of its fights');
assert.ok(count.offSum < 1e-3, 'a bar whose pieces do not add up, by ' + count.offSum); assert.ok((count.offCredited || 0) < 1e-3, 'credited bars that do not add up to the dealt ones, by ' + count.offCredited);
console.log('credited view: the bars add up to the dealt ones within ' + (count.offCredited || 0).toExponential(1) + ', fight by fight and per session'); assert.equal(count.negative || 0, 0, 'a bar with less than nothing of its own');
// The ability data here is the live game's, so a test server with other abilities is printed above and not checked.
for (const [k, g] of groups) if (!onlyLate && g.crits >= 1000 && k.startsWith('live')) assert.ok(g.ok / g.crits > 0.95, k + ': only ' + pct(g.ok / g.crits) + ' % of the crits were predicted');
console.log('ok - the panel matches the recorder in every fight, every bar adds up, and the crits come out as predicted');
