// Test: the measuring loop of a gain per level (tools/whatif/ladder.mjs) and what it rests on in src/whatif/payback.mjs: the paired
// evenness check and its marks, the knee in payback(), the books and switch changes. Synthetic gains on made-up abilities only; no run.
// Usage: node tools/test/run-tests.mjs whatif-ladder.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import levelTable from '../whatif/levelExperienceTable.json' with { type: 'json' };
import { payback, evenness, levelAt, HORIZON_DAYS } from '../../src/whatif/payback.mjs';
import { measureLadder, firstSteps, booksChangeAt, switchChangeAt, stopOf, precisions, levelsWithin } from '../whatif/ladder.mjs';

const XP = levelTable.table, TOP = XP.length;
let fails = 0;
const check = (ok, what, detail = '') => { if (!ok) { fails++; console.log('FAIL', what, detail); } else console.log('ok  ', what); };
const lcg = (seed) => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
const mix = (x) => { x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return (x ^ (x >>> 16)) >>> 0; };
const gauss = (a, b) => { const r = lcg(mix(mix(a) ^ Math.imul(b + 1, 0x9e3779b1))); r(); const u = Math.max(r(), 1e-12), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

// A synthetic ability: the true gain of +L levels is perLevel x min(L, knee); a seed's run of a state has its own noise u(L, s) of sd
// sigma, so a seed's gain against the start is g(L) + u(L, s) - u(0, s): two states share the start's noise on the same seed (paired).
function synth({ perLevel, knee = Infinity, sigma, salt = 1 }) {
    const g = (L) => perLevel * Math.min(L, knee);
    const measure = async (levels, k) => {
        const samples = {};
        for (let s = 1; s <= k; s++) samples[s] = g(levels) + sigma * gauss(salt * 1000 + levels, s) - sigma * gauss(salt * 1000, s);
        const v = Object.values(samples), m = v.reduce((a, x) => a + x, 0) / k, sd = Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (k - 1));
        return { levels, gain: m, se: sd / Math.sqrt(k), samples };
    };
    return { g, measure };
}
const runsOf = (r) => r.runs.map((x) => `${x.levels}@${x.seeds}`).join(' ');

// ---- payback.mjs: the paired check and its marks ----
{
    // The design's two figures (9.1's table, 24 seeds, ± is twice the error): independent errors, as the books report took them.
    const qa = evenness([{ levels: 10, gain: 10e3, se: 81e3 }, { levels: 20, gain: 155e3, se: 59e3 }]);
    const en = evenness([{ levels: 10, gain: 272e3, se: 49.5e3 }, { levels: 20, gain: 576e3, se: 66e3 }]);
    check(qa.mark === 'assumed' && qa.pairs[0].even && qa.pairs[0].assumed && !qa.flagged, 'evenness: a Quick Aid-like pair passes but could not have failed: marked "evenness assumed", not even');
    check(en.mark === 'even' && !en.pairs[0].assumed, 'evenness: an Entangle-like pair passes and could have failed: even');
    check(evenness([{ levels: 20, gain: 300, se: 50 }]).mark === 'assumed' && evenness([]).mark === null, 'evenness: one step alone is no check: assumed');
    const failed = evenness([{ levels: 10, gain: 300e3, se: 10e3 }, { levels: 20, gain: 310e3, se: 10e3 }]);
    check(failed.mark === 'notEven' && failed.knee.from === 10 && failed.knee.to === 20, 'evenness: a failed pair is "not even", with the knee between the last even step and the failed one');
    // Paired: two states on the same seeds share the start's run, so the true error of their difference is smaller than the independent one.
    const { measure } = synth({ perLevel: 10e3, sigma: 200e3, salt: 3 });
    const a = await measure(10, 64), b = await measure(20, 64);
    const p = evenness([a, b]), ind = evenness([{ ...a, samples: undefined }, { ...b, samples: undefined }]);
    check(p.pairs[0].paired && !ind.pairs[0].paired && p.pairs[0].seDiff < ind.pairs[0].seDiff * 0.9, 'evenness: steps on the same seeds are checked paired, with the smaller true error of their difference', `${p.pairs[0].seDiff} vs ${ind.pairs[0].seDiff}`);
    const m = (x) => x.reduce((s, v) => s + v, 0) / x.length, d = Object.keys(a.samples).map((s) => a.samples[s] - 0.5 * b.samples[s]);
    check(Math.abs(p.pairs[0].diff - m(d)) < 1e-6 && Math.abs(p.pairs[0].seDiff - Math.sqrt(d.reduce((s, v) => s + (v - m(d)) ** 2, 0) / 63 / 64)) < 1e-6, 'evenness: the paired difference is the mean of a - k b per seed, its error sd / sqrt(n)');
    check(evenness([a, { ...b, samples: { 99: 1, 98: 2 } }]).pairs[0].paired === false, 'evenness: steps with no common seeds fall back to independent errors');
}

// ---- payback.mjs: the knee ----
{
    const from = 50, x0 = XP[from - 1], g = 4000, cost = 2e6;
    const lead = (knee) => ({ cost, gain: 0, leads: [{ gainPerLevel: g, knee, with: { xp: XP[from + 10 - 1], perDay: 0 }, without: { xp: x0, perDay: 0 } }] });
    check(payback(lead(undefined), { table: XP }) === cost / (10 * g) && payback(lead(55), { table: XP }) === cost / (5 * g) && payback(lead(200), { table: XP }) === cost / (10 * g), 'payback: levels bought past the knee are worth nothing (10 bought, knee 5 above: paid as 5)');
    // Levels that come by themselves past the knee are worth nothing too: once today's ability reaches the knee, the lead is gone.
    const r = 2000, k = { cost: 1e12, gain: 0, leads: [{ gainPerLevel: g, knee: 55, with: { xp: XP[59], perDay: r }, without: { xp: x0, perDay: r } }] };
    const reach = (XP[54] - x0) / r; // the day today's ability reaches level 55
    let sum = 0; for (let d = 0; d < reach + 400; d++) sum += g * (Math.min(levelAt(XP[59] + r * (d + 0.5), XP), 55) - Math.min(levelAt(x0 + r * (d + 0.5), XP), 55));
    check(payback({ ...k, cost: sum * 0.999 }, { table: XP }) !== null && payback({ ...k, cost: sum * 1.001 }, { table: XP }) === null, 'payback: a lead that casting carries past the knee stops paying there (the sum up to the knee is all it ever pays)');
    check(HORIZON_DAYS === 1825, 'the horizon of "no limit" is 5 years (1825 days)');
}

// ---- The switch change: losing days counted, and a switch that never pays back ----
{
    const bookXp = 500, unit = 1e6, costAt = (L) => unit * (1 + Math.ceil(XP[L - 1] / bookXp - 1e-9)), xpAfter = (L) => Math.ceil(XP[L - 1] / bookXp - 1e-9) * bookXp;
    const base = { dayOne: -20e3, costAt, xpAfter, newPerDay: 200, newPerLevel: 15e3, oldXp: XP[29], oldPerDay: 100, oldPerLevel: 5e3 };
    const at = switchChangeAt(base);
    const day = (ch) => { let cum = 0; for (let t = 0; t < 20000; t++) { const m = t + 0.5; cum += ch.gain + ch.leads.reduce((a, l) => a + l.gainPerLevel * (Math.min(levelAt(l.with.xp + l.with.perDay * m, XP), l.knee ?? Infinity) - Math.min(levelAt(l.without.xp + l.without.perDay * m, XP), l.knee ?? Infinity)), 0); if (cum >= ch.cost) return t + 1; } return null; };
    const p1 = payback(at(1), { table: XP });
    const firstWin = (() => { const ch = at(1); for (let t = 0; t < 20000; t++) { const m = t + 0.5; if (ch.gain + ch.leads.reduce((a, l) => a + l.gainPerLevel * (levelAt(l.with.xp + l.with.perDay * m, XP) - levelAt(l.without.xp + l.without.perDay * m, XP)), 0) > 0) return t; } return null; })();
    check(p1 !== null && Math.ceil(p1) === day(at(1)) && p1 > firstWin, 'switch: the losing days come first and are counted (the same day as a day-by-day sum, after the first winning day)', `${p1} ${day(at(1))} ${firstWin}`);
    const never = switchChangeAt({ ...base, newPerDay: 0 });
    check(payback(never(1), { table: XP }) === null && stopOf({ from: 0, changeAt: never, limit: HORIZON_DAYS, table: XP }).level === 0, 'switch: a new ability that loses on day one and is never cast never pays back; the recommendation is no switch (level 0)');
    const s = stopOf({ from: 0, changeAt: at, limit: HORIZON_DAYS, table: XP });
    check(s.level >= 1 && s.payback === payback(at(s.level), { table: XP }), 'switch: the stopping level counts the first book as the switch itself; its payback is payback() of the whole change', JSON.stringify(s));
}

// ---- The loop ----
const stopLinear = (factor, room) => (p, knee) => Math.max(0, Math.min(room, knee ?? Infinity, Math.floor(p * factor)));
{
    check(firstSteps(180).join() === '10,20' && firstSteps(15).join() === '7,15' && firstSteps(1).join() === '1' && firstSteps(0).length === 0, 'loop: first states +10 and +20, fewer near the top');
    const clear = synth({ perLevel: 30e3, sigma: 20e3, salt: 11 });
    const r1 = await measureLadder({ room: 150, measure: clear.measure, stopAt: stopLinear(7.5 / 30e3, 150) });
    check(runsOf(r1) === '10@16 20@16' && r1.mark === 'even' && r1.levels === 7 && r1.upTo === 7, 'loop: an even gain whose stop lies inside +20 takes today, +10 and +20 only', `${runsOf(r1)} ${JSON.stringify(r1.stops)}`);
    const r2 = await measureLadder({ room: 150, measure: clear.measure, stopAt: stopLinear(70 / 30e3, 150) });
    check(runsOf(r2).startsWith('10@16 20@16 40@16 80@16') && r2.measuredTo >= 80 && r2.levels >= 60 && r2.levels <= r2.measuredTo, 'loop: a stop past +20 brings +40, then +80; nothing recommended past a measured level', `${runsOf(r2)} ${r2.levels}`);
    const r3 = await measureLadder({ room: 30, measure: clear.measure, stopAt: stopLinear(100 / 30e3, 30) });
    check(runsOf(r3).startsWith('10@16 20@16 30@16') && !r3.runs.some((x) => x.levels > 30) && r3.levels === 30, 'loop: the top (level 200, here 30 levels above) ends the doubling (+30, not +40)', runsOf(r3));
    const r4 = await measureLadder({ room: 150, measure: synth({ perLevel: 30e3, knee: 33, sigma: 5e3, salt: 12 }).measure, stopAt: stopLinear(100 / 30e3, 150) });
    check(r4.mark === 'notEven' && r4.knee && r4.knee.from <= 33 && 33 <= r4.knee.to && r4.knee.to - r4.knee.from <= 2 && r4.levels <= r4.knee.from && r4.levels === r4.measuredTo, 'loop: a failed step halves toward the knee; the knee lies inside its bracket and the recommendation stops at the last even step', `${runsOf(r4)} ${JSON.stringify(r4.knee)} ${r4.levels}`);
    const noisy = synth({ perLevel: 7.7e3, sigma: 204e3, salt: 21 });
    const r5 = await measureLadder({ room: 150, measure: noisy.measure, stopAt: () => 0 });
    check(runsOf(r5) === '10@16 20@16' && r5.levels === 0 && r5.upTo === 0, 'loop: no unsettled level, no more runs, however noisy (no end of the range pays back)', runsOf(r5));
    const r6 = await measureLadder({ room: 40, measure: noisy.measure, stopAt: stopLinear(30 / 7.7e3, 40) });
    check(runsOf(r6) === '10@16 20@16 40@16 40@32 40@48 40@64' && r6.levels < r6.upTo && r6.seeds === 64, 'loop: unsettled levels are narrowed by a bigger step first, then by seeds on the largest step up to the ceiling, then shown as a range', `${runsOf(r6)} ${r6.levels}..${r6.upTo}`);

    // A failed pair is a knee only when it fails again at the next precision (both its states measured again there).
    const hrs = (r) => r.runs.map((x) => `${x.levels}@${x.seeds}x${x.hours}`).join(' ');
    const schedule = precisions({ firstHours: 75, fullHours: 300 }), even = synth({ perLevel: 30e3, sigma: 5e3, salt: 31 });
    const once = async (levels, k, h) => { const m = await even.measure(levels, k); if (levels !== 20 || h !== 75) return m; const samples = Object.fromEntries(Object.entries(m.samples).map(([s, g]) => [s, g + 200e3])); return { ...m, gain: m.gain + 200e3, samples }; };
    const r7 = await measureLadder({ room: 150, measure: once, stopAt: stopLinear(15 / 30e3, 150), schedule });
    check(r7.mark !== 'notEven' && !r7.knee && hrs(r7).startsWith('10@16x75 20@16x75 10@16x150 20@16x150'), 'loop: an even gain whose pair fails once (a noisy first block) is measured again at the next precision, passes there, and is not "not even"', `${hrs(r7)} ${r7.mark}`);
    const r8 = await measureLadder({ room: 150, measure: synth({ perLevel: 30e3, knee: 15, sigma: 5e3, salt: 32 }).measure, stopAt: stopLinear(100 / 30e3, 150), schedule });
    check(r8.mark === 'notEven' && r8.knee && r8.knee.from <= 15 && 15 <= r8.knee.to && hrs(r8).startsWith('10@16x75 20@16x75 10@16x150 20@16x150') && r8.levels <= r8.knee.from, 'loop: a real knee fails again at the next precision, is confirmed, and is halved toward; the knee lies inside its bracket', `${hrs(r8)} ${JSON.stringify(r8.knee)}`);
    const r9 = await measureLadder({ room: 150, measure: once, stopAt: stopLinear(15 / 30e3, 150), schedule: [{ k: 16, h: 75 }] });
    check(r9.mark === 'notEven' && r9.knee?.to <= 20 && hrs(r9).startsWith('10@16x75 20@16x75') && !/x150/.test(hrs(r9)), 'loop: with no precision left, a failed pair counts as a knee at once', hrs(r9));
}

// ---- A gain that seems to stop is looked past before it is believed ----
{
    const stairs = (L) => (L <= 12 ? L : Math.max(12, L - 20)); // nothing between +12 and +32, then on
    const shaped = (shape, sigma, salt) => { const s = synth({ perLevel: 0, sigma, salt }); return async (levels, k) => { const m = await s.measure(levels, k), add = 30e3 * shape(levels); return { ...m, gain: m.gain + add, samples: Object.fromEntries(Object.entries(m.samples).map(([i, x]) => [i, x + add])) }; }; };
    const opts = { room: 150, stopAt: stopLinear(60 / 30e3, 150), reach: (levels) => levels + 20 };
    const steps = { ...opts, measure: shaped(stairs, 5e3, 41) }, before = await measureLadder({ ...steps, reach: null }), after = await measureLadder(steps);
    check(before.mark === 'notEven' && before.levels <= 13 && before.stop === null, 'look: without it a gain in steps reads as one that stops (the case this is for)', JSON.stringify([before.knee, before.levels]));
    check(after.stop === 'false' && !after.knee && after.mark === 'even' && after.stoppedAt === before.knee.from && after.levels > 20 && after.measuredTo >= 2 * before.knee.to && after.levels <= after.measuredTo, 'look: more gain far past the stop: no stop, and the levels go on, never past a measured one', JSON.stringify([after.levels, after.upTo, after.measuredTo, runsOf(after)]));
    const far = after.steps.at(-1);
    check(after.perLevel === far.gain / far.levels && far.levels === after.measuredTo, 'look: a level is then worth the gain of the furthest state over all its levels');
    const flat = { ...opts, measure: shaped((L) => Math.min(L, 25), 5e3, 47) }, f0 = await measureLadder({ ...flat, reach: null }), f1 = await measureLadder(flat);
    check(f1.stop === 'real' && f1.levels === f0.levels && JSON.stringify(f1.knee) === JSON.stringify(f0.knee) && f1.runs.length === f0.runs.length + 1 && f1.measuredTo === f0.measuredTo, 'look: a real stop at +25 stays one, at the same place, for one state more', JSON.stringify([f1.knee, f1.levels, runsOf(f1)]));
    const calm = { ...opts, measure: shaped((L) => Math.min(L, 8), 5e3, 45), stopAt: () => 3 }, c = await measureLadder({ ...calm, schedule: [{ k: 16, h: 75 }] }), all = await measureLadder({ ...calm, schedule: [{ k: 16, h: 75 }], lookAlways: true });
    check(c.knee && c.stop === null && all.stop === 'real' && all.runs.length > c.runs.length && runsOf(all).startsWith(runsOf(c)), 'look: none where the recommendation is the same with the stop and without it, unless asked for', JSON.stringify([runsOf(c), c.knee, runsOf(all)]));
    const late = { ...opts, measure: shaped((L) => Math.max(0, L - 10), 5e3, 43) }, l = await measureLadder(late);
    check(l.stop === 'false' && l.levels > 20, 'look: a first step on a flat part, with the gain coming after it, is no stop either', JSON.stringify([l.perLevel, l.levels, runsOf(l)]));
    let n = 0;
    check(await measureLadder({ ...flat, measure: async (...a) => (++n > f0.runs.length ? null : flat.measure(...a)) }) === null, 'look: runs stopped during it end the loop');
}

// ---- Section 9.1 point 7: a noisy even gain, a clear even one, one that flattens; with books priced and payback() deciding ----
// "If it works", over 300 noise draws each (one draw is one search): the settled-in levels pass the stop the true gain gives in almost
// no draw (an even gain) and never by more than the noise can tell apart (a flattening one: the knee is located only to within margin
// errors over the gain per level); every flattening one is marked not even. The share of even gains marked not even (a pair failing on
// noise alone; a failed pair counts only once it fails again at the next precision) is printed, and only guarded against getting worse.
// The guards are the rates over 2000 draws (salts 1000 to 2999) with some headroom: past the true stop about 1%, the range reaching it
// about 97%, not even about 7.5% without the look past a stop (about 2% with it); a flattening gain passes its knee in about 31% of draws, by at most 3 levels (the knee is placed only
// as closely as the noise allows; docs/codebase/payback.md).
{
    const from = 50, xpNow = XP[from - 1] + 1000, perDay = 50, bookXp = 500, DRAWS = 300;
    const nBooks = (L) => Math.max(0, Math.ceil((XP[L - 1] - xpNow) / bookXp - 1e-9));
    const shape = (unitCost) => ({ costAt: (L) => unitCost * nBooks(L), xpAfter: (L) => xpNow + nBooks(L) * bookXp });
    const stopFn = (sh, limit) => (p, knee) => stopOf({ from, changeAt: booksChangeAt({ xpNow, perDay, ...sh, perLevel: p, knee: knee == null ? undefined : from + knee }), limit, table: XP }).level - from;
    const cases = [
        ['noisy even (Quick Aid-like)', { perLevel: 7.7e3, sigma: 204e3 }, 4e4],
        ['clear even (Entangle-like)', { perLevel: 28.8e3, sigma: 229e3 }, 8e4],
        ['flattening (knee at +25)', { perLevel: 28.8e3, knee: 25, sigma: 229e3 }, 4e4],
    ];
    for (const [name, spec, unitCost] of cases) {
        const sh = shape(unitCost), reach = (levels) => levelAt(sh.xpAfter(from + levels) + perDay * 365, XP) - from;
        const stopAt = stopFn(sh, 365), truth = stopAt(spec.perLevel, spec.knee ?? null);
        const t = { notEven: 0, unconfirmed: 0, over: 0, overBy: 0, reach: 0, bigger: 0, states: 0, falseStop: 0 };
        for (let salt = 100; salt < 100 + DRAWS; salt++) {
            const r = await measureLadder({ room: TOP - from, measure: synth({ ...spec, salt }).measure, stopAt, reach });
            if (salt === 100) console.log(`  ${name}, one draw: ${JSON.stringify({ runs: runsOf(r), mark: r.mark, knee: r.knee, levels: r.levels, upTo: r.upTo, truth })}`);
            t.notEven += r.mark === 'notEven'; t.unconfirmed += r.mark !== 'notEven' && r.pairs.some((q) => q.confirmed === false); t.over += r.levels > truth; t.overBy = Math.max(t.overBy, r.levels - truth);
            t.reach += r.upTo >= truth || r.upTo === r.measuredTo; t.bigger += r.runs.some((x) => x.levels > 20) || (r.knee && r.knee.to <= 20) || r.pairs.some((q) => q.confirmed === false && q.to <= 20) || (r.stops.low === r.stops.high && r.stops.centre <= 20); t.states += r.runs.length; t.falseStop += r.stop === 'false';
        }
        console.log(`  ${name}: ${JSON.stringify({ ...t, states: +(t.states / DRAWS).toFixed(1), truth })} of ${DRAWS}`);
        if (!spec.knee) {
            check(t.over <= DRAWS * 0.02 && t.reach >= DRAWS * 0.95, `9.1: ${name}: the settled-in levels pass the true gain's stop (${truth}) in at most 2% of draws (${t.over}), the range reaches it in 95% (${t.reach})`);
            check(t.notEven <= DRAWS * 0.12, `9.1: ${name}: marked not even on noise alone in ${t.notEven} of ${DRAWS} (guard: at most 12%)`);
        }
        if (name.startsWith('noisy')) check(t.bigger === DRAWS, `9.1: ${name}: a bigger step is measured to narrow the range in every draw whose +10 and +20 pass and leave levels unsettled`);
        if (spec.knee) check(t.notEven + t.unconfirmed + t.falseStop === DRAWS && t.falseStop <= DRAWS * 0.03 && t.over <= DRAWS * 0.36 && t.overBy <= 3, `9.1: ${name}: not even in every draw (${t.notEven}) but those whose failed pair could not change the recommendation (${t.unconfirmed}, not measured again, no knee) and at most 3% that the look past the stop took for no stop (${t.falseStop}); the settled-in levels pass the knee in at most 36% of draws (${t.over}), by at most 3 levels (${t.overBy})`);
    }
}

// ---- A next level the books already bought reach costs nothing more: it does not end the walk ----
// The gain per level is far above what any level's books cost and stops at a knee, so every level up to the knee is worth its books and none past it is:
// the walk must end exactly there. Below about level 20 the levels are less than 500 XP apart, so one 500 XP book covers several of them.
{
    const bookXp = 500, price = 5e4, limit = HORIZON_DAYS, rich = 1e6;
    const booksFor = (L) => 1 + Math.ceil(XP[L - 1] / bookXp); // the first book teaches level 1 with no XP
    const sw = (perLevel, knee, dayOne) => switchChangeAt({ dayOne, costAt: (L) => price * booksFor(L), xpAfter: (L) => (booksFor(L) - 1) * bookXp, newPerDay: 0, newPerLevel: perLevel, newKnee: knee, oldXp: 0, oldPerDay: 0, oldPerLevel: 0 });
    check(booksFor(2) === booksFor(3), 'setup: with a 500 XP book, level 3 of a new ability needs no further book after level 2');
    const s30 = stopOf({ from: 0, changeAt: sw(rich, 30, 1000), limit, table: XP });
    check(s30.level === 30 && s30.cost === price * booksFor(30), 'free level: a switch whose gain pays for 30 levels is recommended at 30, not where one book covers two levels', JSON.stringify(s30));
    const held = (from, knee, perLevel) => { const x0 = XP[from - 1], n = (L) => Math.ceil((XP[L - 1] - x0) / bookXp); return { n, stop: stopOf({ from, limit, table: XP, changeAt: booksChangeAt({ xpNow: x0, perDay: 0, costAt: (L) => price * n(L), xpAfter: (L) => x0 + n(L) * bookXp, perLevel, knee }) }) }; };
    const h = held(5, 18, rich);
    check(h.n(6) === h.n(7) && h.stop.level === 18 && h.stop.cost === price * h.n(18), 'free level: a held ability under level 20 is raised past the levels one book covers', JSON.stringify(h.stop));
    const one = stopOf({ from: 0, changeAt: sw(0, undefined, 1e6), limit, table: XP });
    check(one.level === 1 && one.cost === price, 'free level: levels that earn nothing are still not bought (a switch worth its first book alone stops at level 1)', JSON.stringify(one));
    const change = (gains) => (L) => ({ cost: 100, gain: gains[L], leads: [] }), end = (gains) => stopOf({ from: 0, changeAt: change(gains), limit, table: XP.slice(0, 3) }).level;
    check(end([0, 50, 50, 60]) === 3 && end([0, 50, 49, 60]) === 1, 'free level: taken when it loses no Coin, not taken when it does');
}

// ---- Fewer levels for a budget (levelsWithin) ----
{
    const part = (from, to, perLevel, unit) => ({ from, to, perLevel, costAt: (l) => unit * (l - from) ** 2 }), pays = (parts, coin) => (at) => parts.reduce((t, p, i) => t + p.costAt(at[i]), 0) <= coin;
    const one = [part(10, 56, 9, 1)], two = [part(1, 20, 10, 1), part(1, 20, 5, 1)], go = (parts, coin) => levelsWithin(parts, pays(parts, coin));
    check(go(one, 1e9).join() === '56' && go(one, 100).join() === '20' && go(one, 0).join() === '10' && levelsWithin(one, () => false) === null, 'budget: one ability goes to the highest level that fits; all of it when the budget reaches, null when nothing does');
    // Two abilities against every pair of levels: what the rule gives is within one level's worth of the best pair.
    const off = []; for (let coin = 0; coin <= 800; coin += 25) { const at = go(two, coin), worth = (l) => 10 * (l[0] - 1) + 5 * (l[1] - 1); let best = 0; for (let a = 1; a <= 20; a++) for (let b = 1; b <= 20; b++) if (pays(two, coin)([a, b])) best = Math.max(best, worth([a, b])); if (!pays(two, coin)(at) || worth(at) < best - 10) off.push([coin, at, best]); }
    check(!off.length, 'budget: two abilities: the levels kept are worth, within one level, the most any pair that fits is', JSON.stringify(off.slice(0, 3)));
}

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
