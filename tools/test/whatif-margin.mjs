// Test: the one ± of the What-if search (tools/whatif/margin.mjs): every ± of a result and its report is the figure's range at the search's level, by Student's t at the runs that figure
// has, never one standard error. The expected multipliers are a printed table of Student's t. A source check fails when a ± is written from an error field without it.
// Usage: node tools/test/run-tests.mjs whatif-margin        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { halfWidth, marginOf, runsOf, coverageOf, DF_OF } = await imp('tools/whatif/margin.mjs');
const { partRecord } = await imp('tools/whatif/rowfigures.mjs');
const { addUp } = await imp('tools/whatif/oneperslot.mjs');
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const near = (a, b, e) => Math.abs(a - b) <= e;
const quiet = async (f) => { const log = console.log; console.log = () => {}; try { return await f(); } finally { console.log = log; } };

// ---- The range, against a printed table ----
for (const [pct, df, want] of [[99, 7, 3.499], [99, 15, 2.947], [99.9, 15, 4.073], [95, 15, 2.131], [90, 3, 2.353]]) check(`${pct} % at ${df + 1} runs: an error of 100 is shown as ± ${100 * want}`, near(halfWidth(100, df, pct / 100), 100 * want, 0.1));
check('no range without an error or with one run', halfWidth(NaN, 5, 0.99) === null && halfWidth(undefined, 5, 0.99) === null && halfWidth(100, 0, 0.99) === null && marginOf({ se: 5, seeds: 1 }, 'se').half === null && marginOf({}, 'se').half === null);
check('a record\'s own degrees of freedom come first, each error its own', near(marginOf({ se: 1, df: 15, seeds: 8 }, 'se').half, 2.947, 1e-3) && near(marginOf({ buyerNetSe: 1, buyerNetDf: 7, df: 15 }, 'buyerNetSe').half, 3.499, 1e-3) && near(marginOf({ sePerUser: 1, df: 15 }, 'sePerUser', { coverage: 0.999 }).half, 4.073, 1e-3));

// ---- An older result ----
check('an older record: the range is worked out from the runs it names, a count, a list of seeds or its stage', runsOf({ seeds: 16 }) === 16 && runsOf({ readingSeeds: 8, seeds: 400 }) === 8 && runsOf({ seeds: { base: [1, 2], result: [1, 2, 3, 4] } }) === 4 && runsOf({ lastStage: '16x24' }) === 16 && runsOf({ stage: '8x300' }) === 8 && [{}, null, { stage: 'books' }, { lastStage: 'x8' }].every((o) => runsOf(o) === null) && near(marginOf({ sePerUser: 1, lastStage: '16x24' }, 'sePerUser').half, 2.947, 1e-3));
check('a part with no runs of its own takes those of the record it belongs to', near(marginOf({ buyerNetSe: 1 }, 'buyerNetSe', { within: { seeds: 16 } }).half, 2.947, 1e-3));
const bare = marginOf({ sePerUser: 7 }, 'sePerUser');
check('nothing says how many runs: the ± is one error and says so, never silently', bare.half === 7 && bare.oneError === true && !marginOf({ se: 1, seeds: 4 }, 'se').oneError);
check('the level of a stored result: its own, 99 % where it names none', coverageOf({ rounds: { coverage: 0.999 } }) === 0.999 && coverageOf({}) === 0.99 && coverageOf(null) === 0.99);

// ---- Parts of the result ----
const rec = partRecord('confirmation', 'profit', 0.99, [{ key: 'k', rows: [{ id: 'a', value: 0, error: 1, df: 7, seeds: 64 }, { id: 'b', value: 0, error: 1, seeds: 16 }] }]).pools[0].leaders;
check('a part\'s record has the range its table has: at the figure\'s own degrees of freedom', near(rec[0].high, 3.499, 1e-3) && near(rec[1].high, 2.947, 1e-3));
const sum = addUp([{ gain: 1, se: 3, df: 15, buyerNet: 1, buyerNetSe: 1, buyerNetDf: 9 }, { gain: 2, se: 4, df: 7, buyerNet: 1, buyerNetSe: 1, buyerNetDf: 20 }]);
check('figures added up are read at the fewest runs among them; unknown stays unknown', sum.se === 5 && sum.df === 7 && sum.buyerNetDf === 9 && addUp([{ gain: 1, se: 1 }, { gain: 1, se: 1, df: 3 }]).df === undefined);

// ---- A whole search: every error in the result has its runs, every ± in the report is a range ----
const scenario = structuredClone(loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')));
scenario.request = { ...scenario.request, 'max-steps': 2 };
for (const sure of [99, 90]) {
    const { result, markdown } = await quiet(() => runSynthetic(scenario, { sure }));
    const bare = [], errors = [];
    const walk = (o, at) => {
        if (!o || typeof o !== 'object') return;
        if (!Array.isArray(o)) for (const key of Object.keys(DF_OF)) if (Number.isFinite(o[key])) { errors.push([o, key]); if (!Number.isFinite(o[DF_OF[key]]) && runsOf(o) === null) bare.push(`${at}.${key}`); }
        for (const [k, v] of Object.entries(o)) walk(v, Array.isArray(o) ? at + '[]' : `${at}.${k}`);
    };
    for (const k of ['steps', 'singles', 'best', 'confirmation', 'loadout', 'books', 'notConfirmed', 'skills']) walk(result[k], k);
    check(`${sure} %: every error a result carries says how many runs it has (${errors.length})`, errors.length > 20 && !bare.length, [...new Set(bare)].slice(0, 12).join(', '));
    // The confirmation's line, worked out here from the printed rule: the error times t at its degrees of freedom, which is wider than one error.
    const c = result.confirmation, line = markdown.split('\n').find((l) => l.startsWith('Confirmation on fresh seeds')) ?? '';
    const unitOf = (x) => ({ M: 1e6, K: 1e3 }[x] ?? 1), pm = /(-?[\d.]+)([MK]?) ± ([\d.]+)([MK]?)/.exec(line), shown = pm && Number(pm[3]) * unitOf(pm[4]);
    check(`${sure} %: the confirmation is written with its range, not its error`, !!pm && near(shown / halfWidth(c.sePerUser, c.df, sure / 100), 1, 0.06) && shown > 1.4 * c.sePerUser, line.slice(0, 300));
    check(`${sure} %: the report says what its ± is`, markdown.includes(`every ± is the ${sure} % range`));
    const row = result.singles.find((s) => !s.hiddenFood && !s.hiddenAlt), tr = markdown.slice(markdown.indexOf('## Ranked single changes')).split('\n').find((l) => l.startsWith(`| ${row.desc} |`)) ?? '';
    const got = /(-?[\d.]+)([MK]?) ± ([\d.]+)([MK]?)/.exec(tr), want = halfWidth(row.sePerUser, row.df, sure / 100);
    check(`${sure} %: so is a single change`, !!got && near(Number(got[3]) * unitOf(got[4]) / want, 1, 0.06), tr.slice(0, 300));
}

// ---- No ± around it ----
// A template that writes "± ${...}" takes what follows from the range (half, pm, m), never from an error field.
const raw = [];
const files = ['tools/whatif', 'tools/whatif/levers'].flatMap((d) => readdirSync(path.join(root, d)).filter((f) => f.endsWith('.mjs')).map((f) => `${d}/${f}`));
const RAW = /± ?(?:\$\{|' ?\+ ?)[^}]*?\b(?:se|[A-Za-z]+Se|sePerUser|[A-Za-z]+SePerUser)\b/;
for (const f of files) readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => { if (RAW.test(l)) raw.push(`${f}:${i + 1}`); });
check('no ± in the report or the log is written from an error itself', raw.length === 0, raw.join(', '));
check('the check itself sees one', RAW.test('`${fmt(v)} ± ${fmt(r.gainSe)}`') && RAW.test('`± ${M(p.se)}`') && RAW.test("M(a) + ' ± ' + M(l.after.se)") && !RAW.test('`${fmt(v)} ± ${fmt(half)}`'));

// The window: an error field (se, sePerUser, buyerNetSe, gainSe) is never read there, only the ± withRanges or marginOf gives for it. (payback.mjs reckons with errors and draws nothing.)
const READS = /\.(?:se|[A-Za-z]+Se|sePerUser|[A-Za-z]+SePerUser)\b(?!\.)/, win = [];
for (const f of [...readdirSync(path.join(root, 'src/whatif')).filter((x) => x.endsWith('.mjs') && x !== 'payback.mjs').map((x) => 'src/whatif/' + x), 'src/main.js']) {
    readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => { if (READS.test(l.replace(/\/\/ .*$/, ''))) win.push(`${f}:${i + 1}`); });
}
check('no file of the window reads an error itself', win.length === 0, win.join(', '));
check('that check sees one', READS.test('pmCell(e.gain, e.sePerUser, t)') && READS.test('num(r.gainSe)') && !READS.test('num(r.gainPm)') && !READS.test('r.seeds'));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
