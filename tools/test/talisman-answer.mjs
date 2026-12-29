// Test: the Talisman planner's answer (tools/talisman/plan/): one slot planned with the others as they are, against the whole-belt planner and against rolls
// made one by one; wait and the prices to watch, the next step, after the roll, keep or refuse, done; the 99 % margin of a plan; the early stop of a player who
// wears a belt. Invented players and prices only. Usage: node tools/test/talisman-answer.mjs [part]   (no part: all, side by side)   Exit code 0 on pass, 1 on fail.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRules, readData } from '../talisman/rollplan/game-data.mjs';
import { marketPrices, planItems } from '../talisman/rollplan/prices.mjs';
import { makeJointPlanner } from '../talisman/rollplan/joint.mjs';
import { applyMove } from '../talisman/rollplan/rules.mjs';
import { seeded } from '../talisman/rollplan/rollout.mjs';
import { ROUNDS, cellsFor, lineValues, marginOf, measureTime, statOf, tQuantile } from '../talisman/values/lines.mjs';
import { settledDone } from '../talisman/values/done.mjs';
import { addedValues, makeSlotPlanner } from '../talisman/plan/slot.mjs';
import { beltNow, createAnswerer, othersFor } from '../talisman/plan/answer.mjs';

const self = fileURLToPath(import.meta.url), root = path.resolve(path.dirname(self), '..', '..');
let fails = 0;
const check = (ok, name, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  ' + extra)); if (!ok) fails++; };
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const rules = loadRules(), actions = readData('actionDetailMap.json'), items = readData('itemDetailMap.json');
const table = JSON.parse(readFileSync(path.join(root, 'tools/whatif/levelExperienceTable.json'), 'utf8')).table, ctx = { rules, items, actions, table };
const T = (text, lock = -1) => ({ lines: text.split(' ').map((x) => { const [id, g] = x.split(':'); return { id, grade: Number(g) }; }), lock });

// Invented line values at Talisman Power 0, Coin per day at G6; a lower grade is worth its share of the game's grade values.
const G6 = { magic_damage: 6.2e5, elemental_amplify: 5.6e5, cast_speed: 4.8e5, combat_drop_rate: 4.5e5, ability_damage: 4.3e5, critical_damage: 2.6e5, critical_rate: 2.4e5, elemental_penetration: 2.1e5, ability_haste: 1.5e5, magic_accuracy: 9e4 };
const worth = (more = {}) => Object.fromEntries(rules.mods.map((m) => [m.id, m.gradeValues.map((g) => ((({ ...G6, ...more })[m.id] ?? 0) * g) / m.gradeValues[5])]));
const lineWorth = (more) => { const v = worth(more); return (power) => Object.fromEntries(Object.entries(v).map(([id, a]) => [id, a.map((x) => x * (1 + power))])); };
// Invented prices; k scales them all, `more` names others.
const PRICE = { basic_talisman_core: 2.2e6, advanced_talisman_core: 5.8e6, expert_talisman_core: 21e6, reshaping_orb: 1.6e6, reforging_orb: 6.8e6, focus_orb: 7.6e6, mutation_orb: 18e6, exchange_orb: 17e6, attunement_orb: 21e6, binding_orb: 52e6, talisman_belt: 8e6, dragon_belt: 30e6, orions_belt: 96e6 };
const market = (k = 1, more = {}) => ({ timestamp: 1798322760, marketData: Object.fromEntries(Object.entries({ ...PRICE, ...more }).map(([i, a]) => ['/items/' + i, { 0: { a: Math.round(i in more ? a : a * k), b: 1 } }])) });
const pricesAt = (k, more) => marketPrices(market(k, more), planItems(rules), actions);

const parts = {
    // The one-slot planner is the whole-belt planner's own first slot, when the belt has one slot and one unique line is worth something.
    planner() {
        const values = worth({ echo: 1.5e6 }), slot = makeSlotPlanner(rules).slot({ values, prices: pricesAt(1), limit: 180 });
        const joint = makeJointPlanner({ rules, values, prices: pricesAt(1), opts: { tiers: 2, top: 0 } }), fresh = joint.lookup(180, null, [], 1), e = slot.expected(null);
        check(near(slot.createValue, fresh.value, 1e-5) && near(e.cost, fresh.expected.cost, 1e-3) && near(e.profit, fresh.expected.profit, 1e-3), 'an empty slot: the whole-belt planner\'s value, Coin and profit', JSON.stringify([slot.createValue, e.cost, e.profit, fresh]));
        check(near(180 * e.profit - e.cost, slot.createValue, 1e-5), 'its value is limit x profit less Coin');
        const same = [], seen = [];
        for (const t of [T('threat:3 armor:2'), T('threat:1'), T('armor:6 threat:5 hp_regen:5'), T('echo:4 threat:2 armor:1'), T('echo:4 threat:2 armor:1', 0), T('threat:2 armor:2 hp_regen:1 mp_regen:1')]) {
            if (t.lines.some((l) => !rules.byId[l.id])) throw new Error('no such line: ' + JSON.stringify(t));
            const a = slot.next(t), b = joint.lookup(180, t, [], 1); // lines worth nothing, or the unique one alone in its group: the groups' mean is their own worth
            same.push(a.action === b.action && near(a.value, b.value, 1e-5)); seen.push([a.action, b.action, a.value / b.value]);
        }
        check(same.every(Boolean), 'six talismans whose lines are all worth their group\'s mean: the same move and the same value', JSON.stringify(seen));
        const good = T('magic_damage:4 cast_speed:4 ability_damage:3');
        check(near(slot.next(good).stop, 180 * (values.magic_damage[3] + values.cast_speed[3] + values.ability_damage[2])), 'a talisman in hand counts its lines at their own worth, not at their group\'s mean');
        for (const t of [good, T('magic_damage:3 armor:2 threat:1')]) { const x = slot.expected(t); check(180 * x.profit - x.cost >= slot.next(t).stop * 0.97 - 1, 'the plan from a talisman in hand is worth no less than keeping it', JSON.stringify([x.cost, x.profit, slot.next(t)])); }
    },
    // After the roll: exact chances, against the same move rolled 3,000 times on the whole talisman.
    after() {
        const values = worth({ echo: 1.5e6, smite: 7e5 }), slot = makeSlotPlanner(rules).slot({ values, prices: pricesAt(1), limit: 180, others: [T('threat:3 armor:2')] });
        const t = T('magic_damage:3 armor:2 threat:1'), n = slot.next(t), rows = slot.after(t), rng = seeded(7), N = 3000;
        check(n.action === 'reshaping' && n.price === 1.6e6, 'Magic Damage G3 with two weak lines: a Reshaping Orb', JSON.stringify(n.action));
        check(near(rows.reduce((a, r) => a + r.chance, 0), 1, 1e-9) && rows[0].what.kind === 'nothing better' && !rows[0].keep && rows[0].then[0] === 'reshaping', 'the chances add up to 1; most rolls bring nothing better, and the orb is used again', JSON.stringify(rows));
        check(rows.every((r) => r.chance >= 0.01 || r.rare) && rows.filter((r) => r.rare).length <= 1 && rows.some((r) => r.what.uniques?.includes('echo')), 'results under 1 % share one row; the unique lines are named', JSON.stringify(rows));
        let kept = 0;
        for (let i = 0; i < N; i++) if (slot.keep(t, applyMove(rules, t, 'reshaping', rng).lines).keep) kept++;
        const p = rows.filter((r) => r.keep).reduce((a, r) => a + r.chance, 0), se = Math.sqrt((p * (1 - p)) / N);
        check(Math.abs(kept / N - p) < 4 * se + 0.01, 'keep or refuse, asked of 3,000 real rolls, keeps as many as the rows say', JSON.stringify([kept / N, p]));
        check(slot.keep(t, T('magic_damage:5 cast_speed:4 threat:1').lines).keep && !slot.keep(t, T('threat:2 armor:1 hp_regen:1').lines).keep, 'a better roll is kept, a worse one refused');
        const two = T('threat:3 armor:2'), up = slot.after(two);
        check(slot.next(two).action === 'upgrade' && up.every((r) => r.keep) && near(up.reduce((a, r) => a + r.chance, 0), 1, 1e-9) && up[0].what.kind === 'new line' && up[0].what.grades.join() === '1,2', 'an added line: nothing to refuse, and the first row is G1 or G2', JSON.stringify(up));
    },
    // The other slots, half rolled.
    others() {
        const values = worth(), a = addedValues(values, [T('magic_damage:2'), T('magic_damage:3 armor:1')]);
        check(near(a.magic_damage[5], values.magic_damage[5] - values.magic_damage[2]) && a.magic_damage[1] === 0 && a.cast_speed === values.cast_speed, 'a line on another talisman counts for what it adds over the best copy there');
        const have = [T('magic_damage:4 armor:1'), T('magic_damage:2 cast_speed:3'), null], ids = (i) => othersFor(have, i).map((t) => t.lines.map((l) => l.id + l.grade).join('+')).join();
        check(ids(0) === 'cast_speed3' && ids(1) === 'magic_damage4+armor1' && ids(2) === 'magic_damage4+armor1,magic_damage2+cast_speed3', 'a line held twice belongs to the better copy', [ids(0), ids(1), ids(2)].join(' / '));
        const now = beltNow(values, have);
        check(near(now.profit, values.magic_damage[3] + values.cast_speed[2]), 'what the belt earns counts it once');
        // Half rolled is neither empty nor finished: a weak copy elsewhere leaves this slot nearly all of the line's worth, a full one none.
        const plan = makeSlotPlanner(rules), v = (t) => plan.slot({ values, prices: pricesAt(1), limit: 180, others: t ? [t] : [] }).createValue, none = v(null), weak = v(T('magic_damage:1 cast_speed:1')), full = v(T('magic_damage:6 cast_speed:6'));
        check(none > weak && weak > full && full > 0, 'an empty slot is worth less the more the others already hold', JSON.stringify([none, weak, full]));
    },
    // No belt: wait, the prices to watch, and buy.
    wait() {
        const A = createAnswerer(ctx), at = (k, more, limit = 180) => A.open({ market: market(k, more), limit, gain: 'own', belt: null, lineWorth: lineWorth({ echo: 1.5e6 }), savings: 5e6, coinPerDay: 1e6 });
        const dear = at(12), back = dear.paybacks(), w = dear.watch([180, 365], back);
        check(dear.answer().kind === 'wait' && back.length === 3 && back.every((b) => b.days > 180), 'prices twelve times up: wait, no belt pays back in 180 days', JSON.stringify(back.map((b) => b.days)));
        const p = dear.planFor(dear.belts[0], back[0].days);
        check(near(p.cost / p.profit, back[0].days, 1e-3) && Math.abs(p.value) < 1e-3 * p.cost, 'the shortest payback: at that many days the best plan just pays, belt included');
        check(w.belt === '/items/talisman_belt' && w.rows.map((r) => r.item).join() === '/items/talisman_belt,/items/basic_talisman_core,/items/reshaping_orb' && w.rows.every((r) => r.start[0] < r.start[1] && r.start[1] < r.today) && w.free < back[0].days, 'the prices to watch: the belt, the Basic core and the Reshaping Orb, lower for 180 days than for 365', JSON.stringify(w));
        const trio = (x, limit) => at(12, Object.fromEntries(w.rows.map((r) => [r.item.split('/').pop(), r.today * x])), limit).answer().kind;
        check([[0, 180], [1, 365]].every(([i, d]) => trio(w.share[i] * 0.98, d) === 'step' && trio(w.share[i] * 1.02, d) === 'wait'), 'with the three 2 % under their start prices the answer is to buy, 2 % over it is to wait');
        const cheap = at(1).answer();
        check(cheap.kind === 'step' && cheap.step.action === 'belt' && cheap.step.item in items && cheap.step.inDays === Math.ceil((cheap.step.price - 5e6) / 1e6), 'cheap prices: buy a belt, and in how many days Coin per day pays for it', JSON.stringify(cheap));
        check(at(1, { talisman_belt: 5e9, dragon_belt: 5e9, orions_belt: 5e9 }).answer().kind === 'wait', 'the same with dear belts: wait. The belt\'s own price counts');
    },
    // A belt: the next step, the waiting roll, done.
    rolling() {
        const A = createAnswerer(ctx), open = (talismans, k = 1, more = {}, belt = 'dragon_belt') => A.open({ market: market(k, more), limit: 180, gain: 'own', belt: '/items/' + belt, talismans, lineWorth: lineWorth({ echo: 1.5e6, smite: 7e5 }), savings: 4e7, coinPerDay: 1.2e6 }).answer();
        const t1 = T('magic_damage:3 armor:2 threat:1'), t2 = T('threat:3 armor:2');
        const a = open([t1, t2]);
        check(a.kind === 'step' && a.step.action === 'reshaping' && a.step.item === '/items/reshaping_orb' && a.step.slot === 0 && a.step.inDays === 0 && a.slots[1].action === 'upgrade' && a.slots[1].item.item === '/items/advanced_talisman_core', 'two half rolled talismans: a Reshaping Orb on the first, an added line on the second', JSON.stringify(a.step));
        check(a.slots.every((c) => c.cost > 0 && c.profit > c.now.profit && c.after.length), 'each card: the Coin from here, where it ends, and what the roll may bring');
        const gap = open([t1, null]);
        check(gap.kind === 'step' && gap.step.action === 'create' && gap.step.slot === 1, 'an empty slot is filled before a talisman is rolled', JSON.stringify(gap.step));
        const good = open([{ ...t1, pending: T('magic_damage:5 cast_speed:4 threat:1').lines }, t2]), bad = open([{ ...t1, pending: T('threat:2 armor:1 hp_regen:1').lines }, t2]);
        check(good.kind === 'keep' && good.keep && good.slot === 0 && good.slots[0].talisman.lines[0].grade === 5 && bad.kind === 'keep' && !bad.keep && bad.slots[0].talisman.lines[0].grade === 3 && bad.slots[0].action === 'reshaping' && good.slots[0].roll.by > 0 && bad.slots[0].roll.by <= 0, 'a roll that waits: keep a better one, refuse a worse one, and what comes after either', JSON.stringify([good.slots[0], bad.slots[0]]));
        const rich = [T('magic_damage:5 cast_speed:4 ability_damage:4'), T('elemental_amplify:4 combat_drop_rate:4 critical_damage:3')], done = open(rich, 3);
        check(done.kind === 'done' && done.slots.every((c) => c.action === 'stop') && near(done.earns.profit, done.slots.reduce((s, c) => s + c.now.profit, 0)), 'good talismans at dear prices: done, and what they earn', JSON.stringify([done.kind, done.step]));
        check(done.again.every((r) => r.start < r.today && r.start > 0) && done.again.some((r) => r.why.kind === 'line') && done.again.some((r) => r.why.kind === 'belt') && new Set(done.again.map((r) => r.item)).size === done.again.length, 'done: the next things worth buying, each item once, under today\'s price', JSON.stringify(done.again));
        const line = done.again.find((r) => r.why.kind === 'line'), belt = done.again.find((r) => r.why.kind === 'belt'), orb = done.again.find((r) => r.why.kind === 'orb');
        const withPrice = (r, x) => open(rich, 3, { [r.item.split('/').pop()]: (r.start / r.count) * x });
        const l = withPrice(line, 0.98), l2 = withPrice(line, 1.05), b = withPrice(belt, 0.98), b2 = withPrice(belt, 1.02), o = withPrice(orb, 0.98);
        check(l.kind === 'step' && l.step.item === line.item && l2.kind === 'done' && b.kind === 'step' && b.step.item === belt.item && b2.kind === 'done' && o.kind === 'step' && o.step.item === orb.item, 'each at its start price less 2 %: that is the next step; a core or a belt above it: still done', JSON.stringify([l.step, l2.kind, b.step, b2.kind, o.step]));
        const empty = open([null, null], 60);
        check(empty.kind === 'wait' && empty.again.some((r) => r.why.kind === 'talisman'), 'a belt with no talisman, at prices no talisman pays back: wait', JSON.stringify(empty.kind));
    },
    // The margins, the early stop with a belt, the time of a measurement.
    measured() {
        const cells = cellsFor(rules), seeds = Array.from({ length: 12 }, (_, i) => i + 1), rng = seeded(3), noise = seeds.map(() => (rng() - 0.5) * 4e5);
        const list = (g, own = 1e5) => { const a = noise.map((n) => Math.round(g + n + (rng() - 0.5) * own)); return { own: a, party: a.map((x) => 3 * x) }; };
        const lists = { base: list(1e7), 'magic_damage|G6': list(8e5), 'cast_speed|G6': list(6e5), 'critical_rate|G6': list(5e5), 'echo|G3': list(5e5), 'echo|G6': list(1.2e6), level_magic: list(9e5) };
        const values = { wearer: 'Aster', seeds, cells: lists, none: cells.map((c) => c.cell).filter((c) => !(c in lists)), levels: { magic: 100 }, xpSkills: ['magic'] }, o = { power: 0.15, gain: 'own', table };
        const half = (a) => tQuantile(seeds.length - 1) * statOf(a).se, m = (mix) => marginOf(values, rules, o, mix), one = [0, 0, 0, 0, 0, 1];
        check(near(m({ magic_damage: one }), 1.15 * half(lists['magic_damage|G6'].own)) && near(m({ magic_damage: one, cast_speed: one }), 1.15 * half(lists['magic_damage|G6'].own.map((x, i) => x + lists['cast_speed|G6'].own[i]))), 'the margin of a mix of lines comes from its gain on each seed, so what the lines share counts in full');
        const { v } = lineValues(values, rules, o), per = (mix) => Object.entries(mix).reduce((a, [id, c]) => a + c.reduce((b, n, g) => b + n * v[id][g], 0), 0);
        check(m({ threat: one }) === 0 && m({ magic_experience: one }) > 0 && m({ echo: [0, 0, 1, 0, 0, 0] }) > 0 && per({ echo: one }) > 0, 'a line that counts for nothing adds no margin; unique and experience lines do');
        const least = lineValues(values, rules, { ...o, count: 'least' }).v, most = lineValues(values, rules, { ...o, count: 'most' }).v;
        check(least.magic_damage[5] < v.magic_damage[5] && v.magic_damage[5] < most.magic_damage[5], 'the bottom and the top of a line\'s 99 % range lie around it');
        const A = createAnswerer(ctx), talismans = [T('magic_damage:4 cast_speed:3 threat:1'), T('armor:2 threat:3')], ask = (k) => ({ limit: 180, gain: 'own', market: market(k), belt: '/items/dragon_belt', talismans });
        const plan = (k) => A.open({ values, ...ask(k) }), dear = settledDone(values, ctx, ask(60)), cheap = settledDone(values, ctx, ask(1)), real = plan(60).answer();
        check(dear.settled && dear.slots.length === 2 && dear.belts.every((b) => b.most < b.cost) && real.kind === 'done', 'a player with a belt, dear prices: "done" is settled, and it is the answer', JSON.stringify([dear, real.kind]));
        check(!cheap.settled && plan(1).answer().kind === 'step', 'cheap prices: not settled, and there is a next step', JSON.stringify(cheap));
        check(real.earns.margin > 0 && real.slots[0].now.margin > 0, 'what the talismans earn has its margin');
        const time = measureTime(rules, 8), slow = measureTime(rules, 8, 17.4);
        check(time.runs === cells.length * ROUNDS.at(-1) && time.seconds > 4113 && near(slow.seconds, 2 * time.seconds, 1e-3), 'how long a full measurement may take, before it starts', JSON.stringify(time));
    },
    // A solved slot is kept: asked again after other questions, everything it says is what a new answerer says, and a roll that waits costs next to nothing.
    again() {
        const now = [T('magic_damage:3 armor:2 threat:1'), T('threat:3 armor:2')], rolled = [{ ...now[0], pending: T('magic_damage:5 cast_speed:4 threat:1').lines }, now[1]], used = [T('magic_damage:5 cast_speed:4 threat:1'), now[1]];
        const ask = (A, talismans) => { const p = A.open({ market: market(1), limit: 180, gain: 'own', belt: '/items/dragon_belt', talismans, lineWorth: lineWorth({ echo: 1.5e6 }) }); return JSON.stringify([p.answer(), p.biggerNow()]); };
        const A = createAnswerer(ctx), first = ask(A, now), t0 = performance.now(), waits = ask(A, rolled), quick = performance.now() - t0, after = ask(A, used), back = ask(A, now), waitsAgain = ask(A, rolled);
        check(back === first && waitsAgain === waits, 'the same talismans asked about again after others: the same answer, to the last figure');
        check(ask(createAnswerer(ctx), used) === after && ask(createAnswerer(ctx), rolled) === waits, 'and the one a new answerer gives');
        check(JSON.parse(waits)[0].kind === 'keep' && quick < 1000, 'a roll that waits is answered from the slots already solved', String(Math.round(quick)) + ' ms');
    },
};

const only = process.argv[2];
if (only) { parts[only](); process.exit(fails ? 1 : 0); }
const codes = await Promise.all(Object.keys(parts).map((p) => new Promise((done) => { const c = spawn(process.execPath, [self, p]); let said = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { said += d; }); c.on('close', (code) => { console.log(`-- ${p}\n${said.trimEnd()}`); done(code); }); })));
const bad = codes.filter((c) => c !== 0).length;
console.log(bad ? `${bad} parts failed` : 'all passed');
process.exit(bad ? 1 : 0);
