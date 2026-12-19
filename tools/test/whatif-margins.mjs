// Test: the what-if search's margins hold their coverage (TODO rows 124 and 169 of the private repo). Pure: diffStat and buyerNet (tools/whatif/buyer.mjs),
// bounds and the cut multiplier (tools/whatif/rounds.mjs), on seeded normal draws whose true gain is known (0). No runs, no page, no private data.
// (1) The unpaired error with the gain on the same seeds: the base's mean is over the variant's kv seeds, so its variance is sb^2 / kv (sb from all the
//     base's seeds), not sb^2 / kb; a 99 % t range on that error covers the true gain about 99 % of the time. (2) The cut's range: `mult` errors mean the
//     coverage of `mult` normal errors (3 -> 99.73 %), taken as a t multiplier at the estimate's own degrees of freedom, so the first cut on 2 runs keeps
//     that coverage. (3) The core hands the degrees of freedom to the race.
// Usage: node tools/test/run-tests.mjs whatif-margins.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const Bm = await imp('tools/whatif/buyer.mjs'), R = await imp('tools/whatif/rounds.mjs');
let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const near = (a, b, e) => Math.abs(a - b) <= e;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a) => Math.sqrt(a.reduce((x, y) => x + (y - mean(a)) ** 2, 0) / (a.length - 1));
// A seeded normal generator (an LCG and Box-Muller), so every run draws the same numbers.
let s = 20261211;
const u = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s + 1) / 4294967297; };
const normal = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
const draw = (n, sigma = 1) => Array.from({ length: n }, () => sigma * normal());

// ---- (1) The error of the gain on the same seeds ----
{
    // By hand: vs over 4 seeds, the base over 16, the gain against the base's 4 values on those seeds. Variance of mean(bsSame) = sb^2 / 4.
    const vs = [10, 12, 14, 16], bsAll = [1, 5, 9, 13, 17, 21, 25, 29, 3, 7, 11, 15, 19, 23, 27, 31], bsSame = [9, 11, 13, 15];
    const d = Bm.diffStat(vs, bsAll, 'unpaired', bsSame);
    check(near(d.se, Math.sqrt(sd(vs) ** 2 / 4 + sd(bsAll) ** 2 / 4), 1e-12), 'same seeds: the error is sqrt(sv^2/kv + sb^2/kv), sb over all the base\'s seeds (the base\'s mean is over the kv same seeds)', String(d.se));
    const a = sd(vs) ** 2 / 4, b = sd(bsAll) ** 2 / 4;
    check(near(d.df, (a + b) ** 2 / (a * a / 3 + b * b / 15), 1e-9), 'same seeds: Welch degrees of freedom with the base\'s term on kb - 1', String(d.df));
    const old = Bm.diffStat(vs, bsAll, 'unpaired');
    check(near(old.se, Math.sqrt(sd(vs) ** 2 / 4 + sd(bsAll) ** 2 / 16), 1e-12), 'no same-seed list: the gain is against the mean of all the base\'s seeds, its error sb^2/kb as before');
    const p = Bm.diffStat([1, 2, 4, 7], [0, 1, 1, 2], 'paired');
    check(p.df === 3, 'paired: n - 1 degrees of freedom');
    // Coverage: independent arms (the stored runs show almost no per-seed correlation), true gain 0, kv = 16, kb = 64 (the search's baseMult 4).
    let miss = 0, missOld = 0; const N = 4000;
    for (let i = 0; i < N; i++) {
        const v = draw(16), bAll = draw(64), bSame = bAll.slice(0, 16);
        const r = Bm.diffStat(v, bAll, 'unpaired', bSame), m = R.tMult(0.99, r.df);
        if (Math.abs(r.gain) > m * r.se) miss++;
        const seOld = Math.sqrt(sd(v) ** 2 / 16 + sd(bAll) ** 2 / 64); if (Math.abs(r.gain) > R.tMult(0.99, 60) * seOld) missOld++;
    }
    check(miss / N <= 0.0152 && miss / N >= 0.004, `same seeds: a 99 % t range on the error misses the true gain about 1 % of the time (${miss} of ${N}; 1.52 % is the 99.9 % binomial bound)`);
    check(missOld / N > 0.025, `the old error (sb^2/kb) would miss far more (${missOld} of ${N})`);
    // The buyer's net carries the same error and degrees of freedom.
    const cpx = (x, sup) => ({ party: { profitAfterTaxPerDay: x - 10, consumablesPerDay: 10 }, players: { B: { consumablesPerDay: sup } } });
    const V = [5, 9, 6, 8].map((x, i) => cpx(x, i)), Ball = [1, 4, 2, 6, 3, 8, 2, 5].map((x, i) => cpx(x, i % 3)), Bsame = Ball.slice(0, 4);
    const bn = Bm.buyerNet(V, Ball, 'B', 2, 'unpaired', 2, Bsame), q = (c) => Bm.lootOf(c) / 2 - Bm.suppliesOf(c, 'B'), dq = Bm.diffStat(V.map(q), Ball.map(q), 'unpaired', Bsame.map(q));
    check(near(bn.se, dq.se, 1e-12) && near(bn.df, dq.df, 1e-12), 'buyer net: the error and degrees of freedom of diffStat on q');
}

// ---- (2) The cut's multiplier and the first cut on 2 runs ----
{
    // Closed forms of Student's t (outside the code): df 1 is Cauchy, t = tan(pi (p - 1/2)); df 2: t = (2p - 1) / sqrt(2 p (1 - p)). p = Phi(3) = 0.998650102.
    const p = 0.9986501019683699;
    check(near(R.cutMult(3, 1), Math.tan(Math.PI * (p - 0.5)), 0.05), 'cut multiplier: 3 errors at 1 degree of freedom = the Cauchy quantile of Phi(3) (235.8)', String(R.cutMult(3, 1)));
    check(near(R.cutMult(3, 2), (2 * p - 1) / Math.sqrt(2 * p * (1 - p)), 0.01), 'cut multiplier: 3 errors at 2 degrees of freedom (19.21)', String(R.cutMult(3, 2)));
    check(near(R.cutMult(3, 1e7), 3, 1e-3) && R.cutMult(3, Infinity) === 3 && R.cutMult(3, undefined) === 3, 'cut multiplier: the normal limit is the flat multiplier; an estimate with no degrees of freedom keeps it');
    check(near(R.cutMult(2, 1e7), 2, 1e-3) && R.cutMult(3, 4) > R.cutMult(3, 10) && R.cutMult(3, 10) > R.cutMult(3, 100), 'cut multiplier: falls toward the flat one as the degrees of freedom grow');
    // Coverage of the cut's range at the race's first round: kv = 2 seeds of the variant, kb = 8 of the base (baseMult 4), true gain 0, independent arms.
    const runCut = (kv, sb = 1) => {
        let missNew = 0, missFlat = 0; const N = 20000;
        for (let i = 0; i < N; i++) {
            const v = draw(kv), bAll = draw(4 * kv, sb), r = Bm.diffStat(v, bAll, 'unpaired', bAll.slice(0, kv));
            const b = R.bounds({ cost: { cost: 0 }, monotone: false, est: { net: r.gain, netSe: r.se, netDf: r.df } }, 'profit', 3);
            if (b.lo > 0 || b.hi < 0) missNew++;
            if (Math.abs(r.gain) > 3 * r.se) missFlat++;
        }
        return { missNew: missNew / N, missFlat: missFlat / N };
    };
    for (const kv of [2, 4]) {
        const r = runCut(kv);
        check(r.missNew <= 0.0045, `first cut on ${kv} runs: the range at 3 errors misses the true gain at most 0.45 % of the time (aim 0.27 %): ${(100 * r.missNew).toFixed(2)} %`);
        check(r.missFlat > 0.006, `a flat 3 errors (the error above, no t)  on ${kv} runs would miss ${(100 * r.missFlat).toFixed(2)} %`);
    }
    const w = runCut(2, 2);
    check(w.missNew <= 0.0045, `first cut on 2 runs with a base twice as noisy: still at most 0.45 % (${(100 * w.missNew).toFixed(2)} %)`);
    // The raw ends (bar cut) and the separation use the same multiplier: a change whose flat range is under the bar but whose t range is not stays in.
    const c = { id: 'c', player: 'A', cost: { cost: 0 }, monotone: false, est: { net: 10, netSe: 3, netDf: 2 } };
    R.eliminate([c], { goal: 'profit', mult: 3, bars: new Map([['A', 25]]) });
    check(c.out === undefined, 'bar cut: upper end 10 + 3 x 3 = 19 is under a bar of 25, but at 2 degrees of freedom the upper end is 10 + 19.2 x 3, so it stays', String(c.out));
    const flat = { ...c, out: undefined, est: { net: 10, netSe: 3 } };
    R.eliminate([flat], { goal: 'profit', mult: 3, bars: new Map([['A', 25]]) });
    check(flat.out === 'bar', 'bar cut: with no degrees of freedom (an older estimate) the flat 3 errors still cut it');
    const sep = R.nearestSeparation([{ changes: [{ ...c, out: undefined, est: { net: 100, netSe: 3, netDf: 2 } }, { ...c, id: 'd', out: undefined, est: { net: 90, netSe: 3, netDf: 2 } }] }], { goal: 'profit', mult: 3, rounds: 1 });
    check(sep && (sep.rounds === null || sep.rounds > 1), 'separation: margins at the t multiplier (a gap of 10 against margins of 2 x 57.6 is not 1 round away)', JSON.stringify(sep));
}

// ---- (3) The core hands the degrees of freedom to the race ----
{
    const cs = readFileSync(path.join(root, 'tools/whatif/core.mjs'), 'utf8');
    check(/\(\{ gain, se, df \} = diffStat\(vs, bs, bsSame\)\)/.test(cs) && /netDf/.test(cs) && /\.\.\.\(goal === 'profit' \? \{ net, netSe, netSeSame, netDf \} : \{\}\)/.test(cs) && /gain, se, df, shared/.test(cs), 'core: estimate() takes the gain, error and degrees of freedom from diffStat (one code flow) and returns df and netDf');
    check(!/se = Math\.sqrt\(sd\(vs\) \*\* 2 \/ vs\.length \+ sd\(bs\) \*\* 2 \/ bs\.length\)/.test(cs) && !/se = Math\.sqrt\(sd\(v\) \*\* 2 \/ v\.length \+ sd\(b\) \*\* 2 \/ b\.length\)/.test(cs), 'core: no second copy of the error formula (estimate and the confirmation call diffStat)');
}

console.log(fails ? `FAIL ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
