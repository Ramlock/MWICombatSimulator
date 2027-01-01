// How often the tie rule (rounds.mjs tieOf) ties two changes whose true gains differ by more than the tie width, and after how many runs a pair ends, looked at after every round as a race does.
// Made-up runs, the race's own functions (buyer.mjs buyerNet and pairedDiff, rounds.mjs eliminate). Test tooling, no engine run. Code doc: docs/codebase/whatif-runner.md, "The tie rule".
// Usage: node tools/whatif/measure-tie.mjs [--sure 99|before] [--apart 0.1,0.33,1.05,1.25,1.5] [--count 2000] [--max-runs 84] [--spread 0.9] [--shared 0.02] [--rule pair|ranges]
//   apart: the true difference, in tie widths; spread: of one run, in tie widths; shared: the share of a run's noise the setups have alike on one seed; rule ranges: the two ranges compared (no common seeds)
import { parseFlags, makeArg, list } from './options.mjs';
import { eliminate } from './rounds.mjs';
import { buyerNet, pairedDiff } from './buyer.mjs';
import { levelOf, normalMult } from './level.mjs';

const arg = makeArg(parseFlags(process.argv.slice(2)));
const sure = arg('sure', '99'), count = Number(arg('count', 2000)), maxRuns = Number(arg('max-runs', 84)), spread = Number(arg('spread', 0.9)), shared = Number(arg('shared', 0.02)), rule = arg('rule', 'pair');
const mult = levelOf(sure === 'before' ? null : sure).pauseMult, z99 = normalMult(0.99);
let state = Number(arg('from', 1));
const random = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const run = (loot) => ({ party: { profitAfterTaxPerDay: loot, consumablesPerDay: 0 }, players: {} }), pct = (n) => { const p = n / count; return `${(100 * p).toFixed(2)} ± ${(100 * z99 * Math.sqrt(p * (1 - p) / count)).toFixed(2)} %`; };
for (const apart of list(arg('apart', '0.1,0.33,1.05,1.25,1.5')).map(Number)) {
    const ends = { tied: 0, beaten: 0, open: 0 }, at = [];
    let worse = 0;
    for (let i = 0; i < count; i++) {
        const alike = [], draw = (gain, s) => run(5 + gain + spread * (Math.sqrt(1 - shared) * gauss() + Math.sqrt(shared) * (alike[s] ??= gauss()))), base = [], good = [], bad = [];
        const cand = (id) => ({ id, player: 'A', cost: { cost: 0 } }), g = cand('good'), b = cand('bad'), byRun = (runs) => Object.fromEntries(runs.map((cp, s) => [s, cp.party.profitAfterTaxPerDay]));
        let k = 0;
        while (!g.out && !b.out && k < maxRuns) {
            for (const n = k ? k + 1 : 2; k < n; k++) { good.push(draw(3 + apart, k)); bad.push(draw(3, k)); while (base.length < 2 * (k + 1)) base.push(draw(0, base.length)); }
            for (const [c, runs] of [[g, good], [b, bad]]) { const { net, se, df } = buyerNet(runs, base, 'A', 1, 'unpaired', mult, base.slice(0, k)); c.est = { net, netSe: se, netDf: df, gain: net, se, df }; }
            eliminate([g, b], { goal: 'profit', mult, ties: new Map([['A', 1]]), diffOf: rule === 'pair' ? (x, y) => pairedDiff(byRun(x === g ? good : bad), byRun(y === g ? good : bad)) : null });
        }
        ends[g.out ?? b.out ?? 'open']++;
        if (g.out) worse++;
        at.push(g.out || b.out ? k : Infinity);
    }
    at.sort((x, y) => x - y);
    console.log(`${rule} ${sure}, ${apart} widths apart: tied ${pct(ends.tied)}, one beaten ${pct(ends.beaten)}, open at ${maxRuns} runs ${pct(ends.open)}, the worse one kept ${pct(worse)}; runs at the end: middle ${at[count >> 1]}, 9 of 10 by ${at[Math.floor(count * 0.9)]}`);
}
