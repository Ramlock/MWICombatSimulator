// Test: the last stage of the ability loadout search (tools/whatif/loadoutfinal.mjs) and the plan's purchase of a loadout (core.mjs), on the synthetic pool.
// What each ability is worth at each level is written here, so what a loadout earns each day is known: its payback is checked against a day-by-day simulation
// written in this file, its books against the game's experience table. Then: books bought only when they pay back, a free loadout, the budget, the payback
// limit, a character with no list of learned abilities, books bought before the loadout, stop and resume. Made-up players only.
// Usage: node tools/test/run-tests.mjs whatif-loadout-final.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { scenarioOf, search, PARTY, SLASH, SPECIALS, A, name, createCheck, say } from './synthetic/loadout-scenario.mjs';
import { breakEven, worthIt, leadDays, payback } from '../../src/whatif/payback.mjs';
import { bestOf, batched, finalCheck } from '../whatif/loadoutfinal.mjs';
import { optionsOf, stepsOf } from '../whatif/loadoutparty.mjs';
import { precisions } from '../whatif/ladder.mjs';
import { BOOK_OF, XP, ownedAbilities, booksChange } from '../whatif/levers/houses.mjs';
import { renderResult } from '../../src/whatif/panel.mjs';

const { check, end } = createCheck();
const near = (a, b, tol) => a !== null && b !== null && Math.abs(a - b) <= tol;
const levelOf = (xp) => { let l = 1; while (l < 200 && XP[l] <= xp) l++; return l; }; // the whole level of a total XP, counted up the game's table

// ---- The payback of a change that costs nothing, and the level-days ----
{
    const opts = { table: XP, maxDays: 400 }, lead = (perLevel, xpWith, xpWithout) => ({ gainPerLevel: perLevel, with: { xp: xpWith, perDay: 100 }, without: { xp: xpWithout, perDay: 0 } });
    check(breakEven({ cost: 0, gain: 5, leads: [] }, opts) === 0 && breakEven({ cost: 0, gain: -5, leads: [] }, opts) === null, 'free: better from the first day reads 0; worse every day does not pay back');
    // Loses 1,000 a day at first; a level (100 XP a day from 0) is worth 100 a day: the sum, day by day, says when it is back at 0.
    let sum = 0, back = null; for (let d = 0; d < 400; d++) { const next = sum - 1000 + 100 * (levelOf(100 * (d + 0.5)) - 1); if (sum < 0 && next >= 0) back = d + sum / (sum - next); sum = next; }
    const got = breakEven({ cost: 0, gain: -1000, leads: [lead(100, 0, 0)] }, opts);
    check(back !== null && near(got, back, 1e-6), 'free: one that loses at first pays back on the day its losses are earned back', JSON.stringify([got, back]));
    check(worthIt({ cost: -50, gain: -0.1, leads: [] }, opts) && !worthIt({ cost: -50, gain: -1, leads: [] }, opts), 'a change that frees Coin is worth making while what it loses stays under that');
    const days = leadDays({ cost: 1, gain: 0, leads: [lead(1, 0, 0)] }, opts).at(-1); let want = 0; for (let d = 0; d < 400; d++) want += levelOf(100 * (d + 0.5)) - 1;
    check(days.day === 400 && near(days.levelDays[0], want, 1e-6), 'level-days: the levels ahead, added up day by day', JSON.stringify([days, want]));
    const x = (cost, gain) => ({ change: { cost, gain, leads: [] } }), free = x(0, 1), dear = x(100, 2), dearer = x(1000, 2.5);
    check(bestOf([dearer, dear, free], 200) === dear && bestOf([dearer, dear, free], 50) === free && bestOf([x(0, -1)], 200) === null, 'the one to recommend: a dearer loadout only when what it costs more pays back by itself inside the limit');
}

// ---- Reads asked for together go out together ----
{
    const seen = [], run = batched(async (list) => { seen.push(list.length); return true; });
    await Promise.all([1, 2, 3].map(async (i) => { await run(i); await run(i); }));
    let failed = 0; const bad = batched(async () => { throw new Error('stop'); });
    await Promise.all([bad(1).catch(() => failed++), bad(2).catch(() => failed++)]);
    check(seen.join() === '3,3' && failed === 2, 'batches: three ladders side by side ask in two batches; an end reaches everyone who waits', seen.join());
}

// ---- A party whose every ability is worth `day1` a day at level 1 and `per` more for each level (the party's loot; the character gets a third) ----
// The setup as it is: Speed Aura, Berserk and Cleave at level 30, two slots empty. Every loadout's figure is against it.
const HELD = ['speed_aura', 'berserk', 'cleave'], N = 3, CASTS = 2000, PRICE = 20000;
const WORTH = (extra = {}) => ({ ...Object.fromEntries([...SLASH, ...SPECIALS].map((a) => [a, { day1: -300000, per: 1500 }])), speed_aura: { day1: 0, per: 3000 }, berserk: { day1: 0, per: 3000 }, cleave: { day1: 0, per: 3000 }, ...extra });
const at = (w, l) => w.day1 + w.per * (l - 1);
function partyOf(worth, { learned = {}, listed = true, sd = 100, price = PRICE, casts = CASTS } = {}) {
    const sc = scenarioOf(PARTY, {}, { sd }), now = HELD.reduce((t, a) => t + at(worth[a], 30), 0);
    sc.effects = [
        ...Object.entries(worth).map(([a, w]) => ({ match: { op: 'ability', ability: A(a) }, loot: w.day1 - (SPECIALS.includes(a) ? now : 0), lootPerLevel: w.per })),
        ...HELD.map((a, index) => ({ match: { op: 'abilityLevel', player: 'Sword', index }, lootPerLevel: worth[a].per })),
    ];
    for (const a of Object.keys(worth)) if (BOOK_OF[A(a)]) sc.market.marketData[BOOK_OF[A(a)].hrid] = { 0: { a: price, b: price } };
    sc.model.abilityUses = { Sword: Object.fromEntries(Object.keys(worth).map((a) => [A(a), casts])) };
    const list = { ...Object.fromEntries(HELD.map((a) => [a, 30])), ...learned };
    if (listed) sc.exports = { Sword: { name: 'Sword', learnedAbilities: Object.entries(list).map(([a, level]) => ({ abilityHrid: A(a), level, experience: XP[level - 1] })) } };
    return { sc, known: listed ? list : Object.fromEntries(HELD.map((a) => [a, 30])) };
}
// What a row must read: its books and price from the experience table, its gain on the day bought, and the day its sum covers the price, day by day.
function truth(worth, known, row, { price = PRICE, casts = CASTS, days = 1825 } = {}) {
    let books = 0; const own = [];
    for (const l of row.levels) {
        const a = name(l.ability), k = known[a] ?? 0, bx = BOOK_OF[l.ability].abilityBookDetail.experienceGain;
        let xp = k ? XP[k - 1] : 0, n = k ? 0 : 1;
        while (levelOf(xp) < l.to) { xp += bx; n++; }
        books += n; own.push({ w: worth[a], xp, to: l.to });
    }
    const gain = (own.reduce((t, o) => t + at(o.w, o.to), 0) - HELD.reduce((t, a) => t + at(worth[a], 30), 0)) / N;
    let sum = 0, back = books ? null : 0;
    for (let d = 0; d < days && (back === null || !books); d++) {
        const grown = (d + 0.5) * casts * 0.1;
        const day = (own.reduce((t, o) => t + at(o.w, levelOf(o.xp + grown)), 0) - HELD.reduce((t, a) => t + at(worth[a], levelOf(XP[29] + grown)), 0)) / N, next = sum + day;
        if (books ? next >= books * price : sum < 0 && next >= 0) back = books ? d + (books * price - sum) / day : d - sum / day;
        sum = next;
    }
    return { books, cost: books * price, gain, back };
}
const plain = (r) => JSON.stringify({ l: r.levels?.map((l) => `${name(l.ability)} ${l.known}>${l.to}`), books: r.books, cost: r.cost, gain: r.gain, payback: r.payback, status: r.status, why: r.notTaken, step: r.step });
const TINY = { loadoutRuns: 2, loadoutKeep: 4 }, rich = { budgets: 'Sword=1000000000000' };

// ---- Unlearned abilities worth learning: books, price, gain and payback of every row against the simulation; the best is bought as one step ----
const GOOD = WORTH({ precision: { day1: 20000, per: 6000 }, maim: { day1: 10000, per: 5000 }, frenzy: { day1: 30000, per: 2500 } });
{
    const { sc, known } = partyOf(GOOD), r = await search(sc, { ...TINY, ...rich, maxSteps: 2 }), rows = r.result.loadout.Sword.final;
    check(rows?.length > 1 && rows.every((x) => x.levels && x.status), 'final: every loadout of the first stages has a row', JSON.stringify(rows?.map((x) => x.status)));
    let off = [];
    // The synthetic pool draws one noise a run whatever its length, so it can confirm a change of slope that is not there: such a row is checked below instead.
    const straight = rows.filter((y) => y.levels && !y.levels.some((l) => l.knee));
    for (const x of straight) { const t = truth(GOOD, known, x); if (x.books !== t.books || x.cost !== t.cost || !near(x.gain, t.gain, 200) || !(t.back === null ? x.payback === null : near(x.payback, t.back, 0.02 * t.back + 0.1))) off.push([plain(x), t]); }
    check(!off.length && straight.some((x) => x.step), 'final: books, price, gain on the day bought and payback are what the day-by-day simulation reads', JSON.stringify(off.slice(0, 2)));
    say('  ', rows.map(plain).join('\n   '));
    const got = rows.find((x) => x.step), s = r.result.steps.find((x) => x.kind === 'loadout');
    check(got && s && s.cost === got.cost && s.payback === got.payback && s.loadout === got && r.result.steps.filter((x) => x.kind === 'loadout').length === 1, 'plan: one loadout is bought, as one step with its own price and payback', JSON.stringify(r.result.steps.map((x) => [x.desc, x.cost])));
    check(got?.levels.some((l) => !l.known && l.to > 1) && rows.filter((x) => !x.step).every((x) => x.notTaken), 'plan: it learns an ability and levels it; every other row says why it was not bought', JSON.stringify(rows.map((x) => x.notTaken)));
    // No other row is worth more by the end of the horizon, price paid.
    const worthOf = (x) => { const t = truth(GOOD, known, x, { days: 0 }); let sum = -t.cost; for (let d = 0; d < 1825; d++) { const g = (d + 0.5) * CASTS * 0.1; sum += (x.levels.reduce((a, l) => { const n = name(l.ability), k = known[n] ?? 0, bx = BOOK_OF[l.ability].abilityBookDetail.experienceGain; let xp = k ? XP[k - 1] : 0; while (levelOf(xp) < l.to) xp += bx; return a + at(GOOD[n], levelOf(xp + g)); }, 0) - HELD.reduce((a, n) => a + at(GOOD[n], levelOf(XP[29] + g)), 0)) / N; } return sum; };
    const best = Math.max(...rows.map(worthOf));
    check(worthOf(got) >= best - Math.abs(best) * 0.01, 'plan: the loadout bought is the one worth most over the horizon', JSON.stringify([worthOf(got), best]));
    check(/## Ability loadouts of Sword: the best \d+ of \d+, at the character's own levels/.test(r.markdown) && /step 1/.test(r.markdown), 'result.md: the loadouts at the real levels, with the step');
    const html = renderResult(r.result, (key) => key), drawn = [...html.matchAll(/<tr data-loadout=[^]*?<\/tr>/g)].map((m) => m[0]);
        check(drawn.length === rows.length && drawn.filter((x) => x.includes('loadout.inPlan')).length === 1 && drawn[rows.indexOf(got)].includes('loadout.inPlan') && html.includes('loadout.stepTip'), 'the window draws the search\'s own result: every row, the bought one marked, its step');
        const parts = r.lastProgress.parts.filter((p) => /^loadout/.test(p.kind)).map((p) => `${p.kind}:${p.state}`).join();
    check(parts === 'loadout-sets:done,loadout-orders:done,loadout-final:done', 'progress: the final check has a row', parts);
        const bar = r.lastProgress.parts.filter((p) => /^loadout-(sets|orders)/.test(p.kind));
        check(bar.every((p) => p.player === 'Sword' && p.goOn > 0 && p.goOn <= 4 && p.of >= p.goOn), 'progress: whose row it is, and how many loadouts went on', JSON.stringify(bar.map((p) => [p.player, p.goOn, p.of])));

    // Stop in the final check, and resume: the same rows and the same steps.
    let stop = null; const wrap = { onStart: (x) => { stop = x; }, onProgress: (p) => { if (/^loadout final/.test(p.stage) && p.runsDone > 40) stop.requested = true; } };
    const cut = await search(sc, { ...TINY, ...rich, maxSteps: 2 }, wrap), on = await search(sc, { ...TINY, ...rich, maxSteps: 2 }, { records: cut.records, aux: cut.aux });
    const picks = (x) => JSON.stringify([x.result.loadout, x.result.steps.map((y) => [y.id, y.cost, y.payback])]);
    check(cut.outcome.stopped && cut.runs < r.runs && picks(on) === picks(r) && on.runs < r.runs, `stop and resume in the final check: the same rows and steps (${cut.runs} runs, then ${on.runs}; ${r.runs} with no stop)`);

    // A budget under one book (0 is no limit): no book can be bought, and a loadout that needs one says so. A payback limit shorter than the best one's: it is not bought.
    const poor = (await search(sc, { ...TINY, budgets: 'Sword=1000', maxSteps: 2 })).result, px = poor.loadout.Sword.final;
    check(!poor.steps.some((x) => x.cost > 0) && px.some((x) => x.notTaken === 'overBudget') && px.every((x) => x.cost === 0 || !x.step), 'a budget under one book: a loadout that takes books is over the budget', px.map(plain).join(' '));
    // A budget of a part of the best one's books: a loadout is bought at the levels it pays for, and every figure is that of those levels.
    const some = Math.round(got.cost * 0.4), part = (await search(sc, { ...TINY, budgets: 'Sword=' + some, maxSteps: 2 })).result, pf = part.loadout.Sword.final, pb = pf.find((x) => x.step);
    const wrongs = pf.filter((x) => x.levels && !x.levels.some((l) => l.knee)).map((x) => [x, truth(GOOD, known, x)]).filter(([x, t]) => x.books !== t.books || x.cost !== t.cost || !near(x.gain, t.gain, 200));
    check(pb && pb.cost > 0 && pb.cost <= some && pb.levels.some((l) => l.byBudget > l.to) && !wrongs.length, 'a budget under the best one\'s books: it is bought at the levels the budget pays for, with their figures', pf.map(plain).join(' '));
    check(renderResult(part, (key) => key).includes('books.byBudget') && !html.includes('books.byBudget'), 'the window says the budget held the levels, and only then');
    check(['en', 'pt', 'zh'].every((l) => ['{{what}}', '{{to}}', '{{n}}'].every((x) => JSON.parse(readFileSync(new URL(`../../locales/${l}/common.json`, import.meta.url), 'utf8')).whatIf.loadout.byBudgetTip?.includes(x))), 'its tip is there in en, pt and zh');
    const short = (await search(sc, { ...TINY, ...rich, maxSteps: 2, maxPayback: Math.max(1, Math.floor(got.payback / 3)) })).result;
    check(short.loadout.Sword.final.every((x) => !x.step || x.payback <= got.payback / 3), 'a payback limit: no loadout that takes longer is bought', short.loadout.Sword.final.map(plain).join(' '));
    // No list of learned abilities: the same search, every unknown ability counted from no level, its price an upper figure.
    const { sc: un } = partyOf(GOOD, { listed: false }), u = (await search(un, { ...TINY, ...rich, maxSteps: 1 })).result.loadout.Sword;
    check(u.noLearnedList && u.final.filter((x) => x.cost > 0).length && u.final.filter((x) => x.cost > 0).every((x) => x.costBound === 'upper'), 'no list of learned abilities: every price reads as an upper figure', u.final.map((x) => x.costBound).join());
}

// ---- An ability learned but not held: from its own level, free, and better today ----
{
    const worth = WORTH({ precision: { day1: 0, per: 6000 }, maim: { day1: 0, per: 5000 } }), { sc, known } = partyOf(worth, { learned: { precision: 40, maim: 35 }, price: 1e9 });
    const r = (await search(sc, { ...TINY, maxSteps: 2 })).result, rows = r.loadout.Sword.final, got = rows.find((x) => x.step), t = got && truth(worth, known, got, { price: 1e9 });
    check(got && got.cost === 0 && got.books === 0 && got.payback === 0 && near(got.gain, t.gain, 200) && got.levels.some((l) => l.ability === A('precision') && l.known === 40 && l.to === 40), 'learned, not held: it starts at its own level, costs nothing and is better today', rows.map(plain).join(' '));
}

// ---- The setup as it is the best: nothing is bought ----
{
    const r = (await search(partyOf(WORTH({ cleave: { day1: 500000, per: 3000 }, berserk: { day1: 500000, per: 3000 } })).sc, { ...TINY, ...rich, maxSteps: 2 })).result, rows = r.loadout.Sword.final;
    check(!r.steps.length && rows.every((x) => x.notTaken && !x.step), 'the setup as it is is the best: no loadout is bought', rows.map(plain).join(' '));
}

// ---- A loadout that only looks better on the runs it is chosen by is not bought; one that is better is, with the gain other runs give it ----
{
    const planted = (loot) => { const x = partyOf(WORTH({ cleave: { day1: 500000, per: 3000 }, berserk: { day1: 500000, per: 3000 } })); for (const e of x.sc.effects) if (e.match.op === 'ability' && e.match.ability === A('maim')) { e.lucky = { from: 20001, to: 30000, loot: 9e6 }; e.loot += loot; } return x.sc; };
    const lucky = (await search(planted(0), { ...TINY, ...rich, maxSteps: 2 })).result, tried = lucky.loadout.Sword.final.filter((x) => x.abilities.includes(A('maim')));
    check(tried.length && !lucky.steps.length && tried.some((x) => x.gain < 0 && x.status !== 'in') && tried.every((x) => x.notTaken), 'a loadout that is better only on the runs it was chosen by is not bought, and its row says what other runs gave', tried.map(plain).join(' '));
    // Another ability is worth a little more by itself, so every loadout still pays back after the check, the lucky one later than it looked.
    const mixed = partyOf(WORTH({ cleave: { day1: 500000, per: 3000 }, berserk: { day1: 500000, per: 3000 }, scratch: { day1: 600000, per: 6000 } }));
    for (const e of mixed.sc.effects) if (e.match.op === 'ability' && e.match.ability === A('maim')) e.lucky = { from: 20001, to: 30000, loot: 9e6 };
    const listed = (await search(mixed.sc, { ...TINY, ...rich, maxSteps: 2 })).result.loadout.Sword.final;
    check(listed.some((x) => x.abilities.includes(A('maim'))) && listed.every((x, i) => x.payback !== null && (!i || listed[i - 1].payback <= x.payback)), 'the loadouts are listed the soonest to pay back first, by the figures of the check on other runs', listed.map(plain).join(' '));
    const real = (await search(planted(9e6), { ...TINY, ...rich, maxSteps: 2 })).result, got = real.loadout.Sword.final.find((x) => x.step);
    // 9 M a day more of the party's loot, a third of it the character's; the lucky 9 M on top are not in it.
    check(got?.abilities.includes(A('maim')) && got.gain > 2e6 && got.gain < 3.6e6 && real.steps[0].loadout === got && real.steps[0].payback === got.payback, 'one that is better is bought, and shown with the gain of the runs that confirmed it', got ? plain(got) : 'none');
}

// ---- Books on a held ability bought before the loadout: the loadout pays only the rest ----
{
    const { sc } = partyOf(GOOD), run = (levers) => search(sc, { ...TINY, ...rich, levers, maxSteps: 3 });
    const both = (await run('loadout,abilitylevels')).result, alone = (await run('loadout')).result, l = both.steps.find((x) => x.kind === 'loadout'), first = alone.steps.find((x) => x.kind === 'loadout');
    const spent = both.steps.reduce((a, x) => a + x.cost, 0), i = both.steps.indexOf(l);
    check(l && first && both.steps.slice(i + 1).every((x) => !x.book), 'books and a loadout: after the loadout no more books on its abilities', JSON.stringify(both.steps.map((x) => [x.desc, x.cost])));
    check(JSON.stringify(l?.ops) !== JSON.stringify(first?.ops) || Math.abs(spent - first.cost) < 1, 'books and a loadout: the books bought first are taken off the loadout\'s price', JSON.stringify([spent, first?.cost]));
}

const brief = (r) => (r ? `${r.id} ${r.status} depth ${r.depth}: ` + r.levels.map((l) => `${name(l.ability)} ${l.to}${l.knee ? ' knee ' + l.knee.from : ''}`).join(', ') : 'none');
const noise = (text) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (((h ^ (h >>> 16)) >>> 0) / 2 ** 32 - 0.5) * Math.sqrt(12); };
// ---- One precision at a time: every loadout at the first only, then the one to recommend and those that could still take its place at one more, and again ----
{
    const { sc, known } = partyOf(GOOD), setup = sc.players[0], now = HELD.reduce((t, a) => t + at(GOOD[a], 30), 0), uses = Object.fromEntries(Object.keys(GOOD).map((a) => [A(a), CASTS]));
    const SETS = [['berserk', 'cleave', 'precision', 'maim'], ['berserk', 'precision', 'maim', 'frenzy'], ['berserk', 'crippling_slash', 'scratch', 'cleave']], LAST = 2; // the last one loses 200,000 a day and more
    const best = SETS.map((s, i) => ({ id: String(i), special: A('speed_aura'), abilities: s.map(A), triggers: {}, ops: ['speed_aura', ...s].map((a, index) => ({ op: 'ability', player: 'Sword', index, ability: A(a), level: 30 })) }));
    // One pair of readings in twenty looks uneven by noise alone, at any length, and one such at 150 hours would confirm the planted one: this salt has none there.
    const SALT = 1;
    // planted: at 75 hours a run with Precision at level 21 or above reads as one at level 11, so its gain seems to stop there, in the look past the stop too; the longer runs read it right.
    const check2 = async ({ planted = false, amount = 100, salt = SALT, schedule = precisions({ firstHours: 75, fullHours: 300 }) }) => {
        const runs = [];
        const measure = async (ops, k, h) => {
            runs.push({ last: ops.some((o) => o.ability === A('scratch')), set: String(SETS.findIndex((s) => s.every((a) => ops.some((o) => o.ability === A(a))))), k, h, id: JSON.stringify([ops, k, h]) });
            const level = (o) => (planted && h === 75 && o.ability === A('precision') && o.level >= 21 ? 11 : o.level);
            const day = ops[0].op === 'abilityLevel' ? GOOD[HELD[ops[0].index]].per * ops[0].delta : ops.reduce((t, o) => t + at(GOOD[name(o.ability)], level(o)), 0) - now;
            return { uses, samples: Object.fromEntries(Array.from({ length: k }, (_, s) => [s + 1, day / N + amount * Math.sqrt(75 / h) * noise(JSON.stringify([salt, ops, h, s]))])) };
        };
        const rows = await finalCheck({
            player: 'Sword', setup, best, owned: ownedAbilities(setup, Object.entries(known).map(([a, level]) => ({ abilityHrid: A(a), level, experience: XP[level - 1] }))), listed: true,
            held: HELD.map((a, slot) => ({ slot, ability: A(a), xp: XP[29], perDay: CASTS * 0.1, perLevel: GOOD[a].per / N, samples: {}, last: 0, bookXp: 0 })),
            buy: () => PRICE, affordable: () => true, limit: 1825, floor: 0, schedule, measure,
        });
        return { rows, runs, to: (id, a) => rows.find((r) => r.id === id).levels.find((l) => l.ability === A(a)).to };
    };
    const right = await check2({}), wrong = await check2({ planted: true }), short = await check2({ planted: true, schedule: precisions({ firstHours: 75, fullHours: 300 }).slice(0, 1) });
    const pick = (x) => bestOf(x.rows.filter((r) => r.status === 'in'), 1825), id = pick(right)?.id;
    check(id && short.to(id, 'precision') < right.to(id, 'precision') / 2, 'two passes: the planted reading does give too few books at the first precision', JSON.stringify([short.to(id, 'precision'), right.to(id, 'precision')]));
    check(pick(wrong)?.id === id && !pick(wrong).quick && JSON.stringify(pick(wrong).levels.map((l) => [l.ability, l.to])) === JSON.stringify(pick(right).levels.map((l) => [l.ability, l.to])), 'two passes: the second pass puts the number of books right', [pick(wrong), pick(right)].map(brief).join(' | '));
    // Noisy readings: the books of every ability stay unsettled at the first precision, and only a loadout that can win is read past it.
    const noisy = await check2({ amount: 6000 }), last = noisy.rows.find((r) => r.id === String(LAST)), past = (x) => x.k > 16 || x.h > 75, count = (list) => new Set(list.map((x) => x.id)).size;
    check(last.quick && last.levels && last.status === 'out' && !noisy.runs.some((x) => x.last && past(x)) && noisy.runs.some((x) => !x.last && past(x)), 'two passes: a loadout that cannot win has no run past the first precision; the others have', JSON.stringify([last.quick, last.status, count(noisy.runs.filter((x) => x.last && past(x)))]));
    check(!pick(noisy)?.quick, 'two passes: the one to recommend is never a quick reading');
    // One precision at a time: with these noises the second loadout is read past the first precision and left before the last, with no run beyond the one it was left at.
    const steps = precisions({ firstHours: 75, fullHours: 300 }), between = [];
    for (const [amount, salt] of [[3500, 1], [3500, 3], [4500, 3]]) {
        const x = await check2({ amount, salt }), r = x.rows.find((y) => y.id === '1'), end = steps[r.depth - 1], its = x.runs.filter((y) => y.set === r.id);
        between.push({ depth: r.depth, ok: r.quick && r.depth > 1 && r.depth < steps.length && its.some(past) && !its.some((y) => y.k > end.k || y.h > end.h) && !pick(x).quick });
    }
    check(between.every((x) => x.ok), 'one precision at a time: a loadout that falls behind on the way is read no further', JSON.stringify(between));
    say('  ', `left on the way after ${between.map((x) => x.depth).join(', ')} of ${steps.length} precisions`);
    say('  ', 'states read, the loadout that cannot win: ' + count(noisy.runs.filter((x) => x.last)) + ' (' + count(noisy.runs.filter((x) => x.last && past(x))) + ' past the first precision); the others: ' + count(noisy.runs.filter((x) => !x.last)) + ' (' + count(noisy.runs.filter((x) => !x.last && past(x))) + ')', noisy.rows.map((r) => r.id + ' ' + r.status + (r.quick ? ' quick' : '')).join(', '));
}

// ---- finalCheck alone, every run with a noise of its own: each row against the simulation ----
{
    const SETS = [['berserk', 'cleave', 'precision', 'maim'], ['berserk', 'cleave', 'precision', 'frenzy'], ['berserk', 'cleave', 'maim', 'frenzy'], ['berserk', 'precision', 'maim', 'frenzy'], ['cleave', 'precision', 'maim', 'frenzy'], ['precision', 'maim', 'berserk', 'cleave']];
    for (const [title, learned, price] of [['cheap books', {}, 5000], ['dear books, one ability known', { precision: 25 }, 200000], ['two known', { precision: 40, maim: 35 }, 20000]]) {
        const { sc, known } = partyOf(GOOD, { learned, price }), setup = sc.players[0], now = HELD.reduce((t, a) => t + at(GOOD[a], 30), 0), uses = Object.fromEntries(Object.keys(GOOD).map((a) => [A(a), CASTS]));
        const best = SETS.map((s, i) => ({ id: String(i), special: A('speed_aura'), abilities: s.map(A), triggers: {}, ops: ['speed_aura', ...s].map((a, index) => ({ op: 'ability', player: 'Sword', index, ability: A(a), level: 30 })) }));
        const measure = async (ops, k, h) => {
            const day = ops[0].op === 'abilityLevel' ? GOOD[HELD[ops[0].index]].per * ops[0].delta : ops.reduce((t, o) => t + at(GOOD[name(o.ability)], o.level), 0) - now;
            return { uses, samples: Object.fromEntries(Array.from({ length: k }, (_, s) => [s + 1, day / N + 100 * Math.sqrt(75 / h) * noise(JSON.stringify([ops, h, s]))])) };
        };
        const rows = await finalCheck({
            player: 'Sword', setup, best, owned: ownedAbilities(setup, Object.entries(known).map(([a, level]) => ({ abilityHrid: A(a), level, experience: XP[level - 1] }))), listed: true,
            held: HELD.map((a, slot) => ({ slot, ability: A(a), xp: XP[29], perDay: CASTS * 0.1, perLevel: GOOD[a].per / N, samples: {}, last: 0, bookXp: 0 })),
            buy: () => price, affordable: () => true, limit: 1825, floor: 0, schedule: precisions({ firstHours: 75, fullHours: 300 }), measure,
        });
        const off = rows.map((x) => [x, truth(GOOD, known, x, { price })]).filter(([x, t]) => x.books !== t.books || x.price.cost !== t.cost || !near(x.gain, t.gain, 200) || !(t.back === null ? x.payback === null : near(x.payback, t.back, 0.03 * t.back + 0.1)));
        check(rows.length === SETS.length && !off.length, `rows against the simulation, ${title}`, off.slice(0, 2).map(([x, t]) => brief(x) + ' ' + JSON.stringify([x.books, x.price.cost, x.gain, x.payback, t])).join(' | '));
        // Fewer levels later, for what a step of the plan has left: no run, the same figures as the simulation's, and the row as measured when the budget reaches it.
        const own = ownedAbilities(setup, Object.entries(known).map(([a, level]) => ({ abilityHrid: A(a), level, experience: XP[level - 1] }))), costOf = (loadout) => booksChange(setup.abilities, loadout, own, () => price).cost, fewer = rows.filter((x) => x.status === 'in' && x.price.cost > 0).map((x) => [x, x.within((l) => costOf(l) <= x.price.cost / 2)]).filter(([, y]) => y);
        const bad = fewer.filter(([x, y]) => { const t = truth(GOOD, known, y, { price }); return y === x || y.price.cost > x.price.cost / 2 || y.books !== t.books || y.price.cost !== t.cost || !near(y.gain, t.gain, 300) || !y.levels.some((l) => l.byBudget) || x.within(() => true) !== x; });
        check((fewer.length || price > 1e5) && !bad.length && rows.filter((x) => x.within).every((x) => x.within((l) => costOf(l) < 0) === null), `fewer levels for a smaller budget, against the simulation, ${title} (${fewer.length})`, bad.slice(0, 2).map(([, y]) => brief(y)).join(' | '));
        say('  ', rows.map((x) => [x.id, x.status, x.levels.map((l) => l.to).join('/'), x.price.cost, Math.round(x.gain), x.payback?.toFixed(1)].join(' ')).join('; '));
    }
}

// ---- A dungeon's new abilities (loadoutparty.mjs stepsOf): their levels stop where the budget does ----
{
    const { sc } = partyOf(GOOD), setup = sc.players[0], own = ownedAbilities(setup, HELD.map((a) => ({ abilityHrid: A(a), level: 30, experience: XP[29] })));
    const best = [{ id: '0', special: A('speed_aura'), abilities: ['berserk', 'cleave', 'precision', 'maim'].map(A), triggers: {}, ops: ['speed_aura', 'berserk', 'cleave', 'precision', 'maim'].map((a, index) => ({ op: 'ability', player: 'Sword', index, ability: A(a), level: 30 })) }];
    const go = async (budget) => {
        const rules = { owned: own, listed: true, buy: () => PRICE, affordable: (c) => c.cost <= budget }, options = { Sword: optionsOf(setup, best, { level: 30, ...rules }) }, choice = { Sword: options.Sword.find((o) => o.kind === 'own') };
        const value = (ops, p, k, h) => Object.fromEntries(Array.from({ length: k }, (_, i) => [i + 1, ops.reduce((t, o) => t + at(GOOD[name(o.ability)], o.level), 0) / N + 10 * noise(JSON.stringify([ops, h, i]))]));
        return (await stepsOf({ players: ['Sword'], setups: [setup], options, choice, level: { Sword: 30 }, rules: { Sword: rules }, run: async () => true, value, uses: () => Object.fromEntries(Object.keys(GOOD).map((a) => [A(a), CASTS])), limit: () => 1825 })).Sword;
    };
    const all = await go(Infinity), part = await go(all.price.cost * 0.4);
    check(all.usable && !all.levels.some((l) => l.byBudget) && part.usable && part.price.cost <= all.price.cost * 0.4 && part.price.cost > all.price.cost * 0.3 && part.levels.filter((l) => l.byBudget).every((l) => l.to < l.byBudget && l.byBudget === all.levels.find((x) => x.ability === l.ability).to) && part.levels.some((l) => l.byBudget), 'a dungeon: the new abilities get the levels the budget pays for', JSON.stringify([all, part].map((x) => [x.price.cost, x.levels.map((l) => [name(l.ability), l.to, l.byBudget])])));
}

// ---- finalCheck alone: runs with no casts a day, and an ability nothing sells ----
{
    const { sc, known } = partyOf(GOOD), setup = sc.players[0], put = (list) => list.map((a, index) => ({ op: 'ability', player: 'Sword', index, ability: A(a), level: 30 }));
    const best = [{ id: 'x', special: A('speed_aura'), abilities: ['berserk', 'cleave', 'precision', 'maim'].map(A), triggers: {}, ops: put(['speed_aura', 'berserk', 'cleave', 'precision', 'maim']) }];
    const learned = Object.entries(known).map(([a, level]) => ({ abilityHrid: A(a), level, experience: XP[level - 1] })), held = HELD.map((a, slot) => ({ slot, ability: A(a), xp: XP[29], perDay: 10, perLevel: 1000, samples: {}, last: 0, bookXp: 500 }));
    const opts = { player: 'Sword', setup, best, owned: ownedAbilities(setup, learned), listed: true, held, buy: () => PRICE, affordable: () => true, limit: 1825, floor: 0, schedule: precisions({ firstHours: 75, fullHours: 300 }) };
    const measure = (uses) => async (ops, k) => ({ samples: Object.fromEntries(Array.from({ length: k }, (_, s) => [s + 1, 1000 + s])), uses });
    const [a] = await finalCheck({ ...opts, measure: measure(null) }), [b] = await finalCheck({ ...opts, buy: (h) => (h.endsWith('/maim') ? Infinity : PRICE), measure: measure({}) }), [c] = await finalCheck({ ...opts, held: [], measure: measure({}) });
    check(a.status === 'castsUnknown' && b.status === 'noSeller' && b.missing === A('maim') && c.status === 'castsUnknown', 'not checked, with the reason: runs with no casts a day, an unknown ability nothing sells', [a.status, b.status, c.status].join());
    check(await finalCheck({ ...opts, measure: async () => null }) === null, 'a stop ends the check with no rows');
}
end();
