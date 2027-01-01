// Test: the "How sure" slider of the What-if window (src/whatif/howSure.mjs): its stops, their places by search time, the keys, the words beside it in three languages, the level in the
// request, and that an older runner is never asked for a level it does not know.
// Usage: node tools/test/run-tests.mjs whatif-sure-slider.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href), read = (f) => readFileSync(path.join(root, f), 'utf8');
const S = await imp('src/whatif/howSure.mjs'), { searchBody, renderResult } = await imp('src/whatif/panel.mjs'), { requestShown } = await imp('src/whatif/request.mjs'), { afterProbe, RUNNER_API } = await imp('src/whatif/runnerLink.mjs');
const { levelOf } = await imp('tools/whatif/level.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const same = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

check('the stops go from 95 to 99.999 %, each surer than the one before, with 99 among them', S.SURE_STOPS[0] === 95 && S.SURE_STOPS.at(-1) === 99.999 && S.SURE_STOPS.includes(99) && S.SURE_STOPS.every((l, i, a) => i === 0 || l > a[i - 1]));
same('the written marks', S.SURE_MARKS, [95, 99, 99.9, 99.99, 99.999]);
check('every mark is a stop', S.SURE_MARKS.every((l) => S.SURE_STOPS.includes(l)));
check('99 % is the usual level, and takes the time every other is told against', S.SURE_USUAL === 99 && S.timeOf(99) === 1);
check('the search knows every stop', S.SURE_STOPS.every((l) => { try { return Math.abs(levelOf(l).coverage * 100 - l) < 1e-9; } catch { return false; } }));
check('a surer stop takes longer', S.SURE_STOPS.every((l, i, a) => i === 0 || S.timeOf(l) > S.timeOf(a[i - 1])));
check('a measured level has its own time; one between two has one between theirs, by its nines (99.968 % is half way from 99.9 to 99.99 in them)', S.SURE_TIMES.every(([l, x]) => S.timeOf(l) === x) && Math.abs(S.timeOf(100 - 10 ** -1.5) - (S.timeOf(99.99) + S.timeOf(99.9)) / 2) < 1e-9 && S.timeOf(90) === null);
check('the ends are the ends', S.placeOf(95) === 0 && S.placeOf(99.999) === 100);
check('equal steps are equal time: the way between two stops over the difference of their times is the same everywhere', (() => {
    const per = S.SURE_STOPS.slice(1).map((l, i) => (S.placeOf(l) - S.placeOf(S.SURE_STOPS[i])) / (S.timeOf(l) - S.timeOf(S.SURE_STOPS[i])));
    return per.every((p) => Math.abs(p - per[0]) < 1e-9);
})());
check('the way between two stops is never over an eighth of the slider, and never too small to hit (2 %)', S.SURE_STOPS.slice(1).every((l, i) => { const d = S.placeOf(l) - S.placeOf(S.SURE_STOPS[i]); return d > 2 && d < 12.5; }));
check('every stop is found at its own place, and near it', S.SURE_STOPS.every((l, i) => S.stopAt(S.placeOf(l)) === l && (i === 0 || S.stopAt(S.placeOf(l) - 0.2 * (S.placeOf(l) - S.placeOf(S.SURE_STOPS[i - 1]))) === l)));
same('arrows and Page keys go one stop, Home and End to the ends, the ends hold', [[99, 'ArrowRight'], [99, 'ArrowUp'], [99, 'PageUp'], [99, 'ArrowLeft'], [99, 'ArrowDown'], [99, 'PageDown'], [99, 'Home'], [99, 'End'], [95, 'ArrowLeft'], [99.999, 'ArrowRight'], [99, 'Tab']].map(([l, k]) => S.stopByKey(l, k)), [99.5, 99.5, 99.5, 98.5, 98.5, 98.5, 95, 99.999, 95, 99.999, null]);

const locales = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(read(`locales/${l}/common.json`)).whatIf]));
const tOf = (l) => (key, p = {}) => { const s = key.split('.').reduce((o, k) => o?.[k], locales[l]); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(p[k])) : '#' + key; };
for (const l of ['en', 'pt', 'zh']) {
    const words = S.SURE_STOPS.map((s) => S.sureTimeText(s, tOf(l)));
    check(`${l}: every stop has its words, 99 % as the usual one`, words.every((w) => w && !/[#{]/.test(w)) && words[S.SURE_STOPS.indexOf(99)] === locales[l].sure.usual && new Set(words).size >= 6, words.join(' | '));
    check(`${l}: every text of the setting, with the fields of the English one`, Object.keys(locales.en.sure).every((k) => typeof locales[l].sure[k] === 'string' && (l === 'en' || locales[l].sure[k] !== locales.en.sure[k]) && String((locales[l].sure[k].match(/\{\{\w+\}\}/g) ?? []).sort()) === String((locales.en.sure[k].match(/\{\{\w+\}\}/g) ?? []).sort())));
}
check('a shorter search is told in steps of 5 %, one within a twentieth as about as long', S.sureTimeText(95, tOf('en')) === 'about 10 % shorter than at 99 %' && S.sureTimeText(98.5, tOf('en')) === 'about 5 % shorter than at 99 %' && S.sureTimeText(99.5, tOf('en')) === 'about as long as at 99 %');
check('the time is told with one decimal', S.sureTimeText(99.999, tOf('en')) === `about ${Number(S.timeOf(99.999).toFixed(1))} times as long as at 99 %`);

// ---- The request ----
const params = (sure) => ({ slots: [{ id: '1', name: 'A', json: '{"player":{"equipment":[]}}' }], goal: 'profit', budgets: { A: 1 }, levers: ['equip'], zone: '/actions/combat/fly', tier: 0, sure });
check('the request carries the level, and the search\'s own line shows it', searchBody(params(99.9)).sure === 99.9 && requestShown(searchBody(params(99.9))).sure === 99.9);
check('none named, none sent (an older page)', !('sure' in searchBody(params(undefined))) && !('sure' in requestShown(searchBody(params(undefined)))));
check('the page sends the slider\'s level, moved or not', /minGainPct, sure: whatIf\.sure\.get\(\)/.test(read('src/main.js')));
check('a runner from before the level is too old for a search: the page does not send it one', afterProbe({ permission: 'granted', answer: { runner: '1.0.0', engine: 'x', api: 3 } }) === 'old' && RUNNER_API >= 4);

// ---- The result says its level ----
const base = { goal: 'profit', budgets: {}, setups: [], options: {}, steps: [], singles: [] }, chipOf = (r) => (/<span data-sure>([^]*?<\/span>)<\/span>/.exec(renderResult(r, tOf('en'))) ?? [])[1] ?? '';
check('a result names its level in full', chipOf({ ...base, sure: 99.999, z: 4.4172, rounds: { coverage: 0.99999 } }).includes('99.999 %') && chipOf({ ...base, sure: 99.5, rounds: { coverage: 0.995 } }).includes('99.5 %'));
check('one from before the setting says at what its changes were recommended', /99 %/.test(chipOf({ ...base, z: 2, rounds: { coverage: 0.99 } })) && chipOf({ ...base, z: 2, rounds: { coverage: 0.99 } }).includes('from 2 errors above 0'));
const step = { id: 'a', player: 'A', desc: 'Ring one', gainPerUser: 1000, sePerUser: 10, cost: 1, payback: 1, accepted: true, ops: [] };
check('a result with a figure whose runs are not known says its ± is one error; one that holds its runs does not', renderResult({ ...base, steps: [step] }, tOf('en')).includes('data-one-error') && !renderResult({ ...base, steps: [{ ...step, df: 7 }] }, tOf('en')).includes('data-one-error'));

// ---- The page ----
const html = read('index.html');
check('the slider is in the window, labelled, with its help mark', /<div id="whatIfSure"[^]*?<label for="inputWhatIfSure">[^]*?data-whatif-tip="sure\.tip"[^]*?<input id="inputWhatIfSure" type="range"/.test(html));

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
