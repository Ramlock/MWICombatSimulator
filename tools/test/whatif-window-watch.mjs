// Test: how the What-if window follows a search of the local runner (src/main.js), with no browser: the window's own functions are taken out of the file's text and run
// with stand-ins for the page and the runner. (1) A runner that goes away during its search and comes back is asked again: the button never stays on Stop with nothing
// followed. (2) An earlier search opened while one runs does not cost the running one the rounds its chart had. In the built page: whatif-window.mjs, whatif-page-window.mjs.
// Usage: node tools/test/run-tests.mjs whatif-window-watch.mjs   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { afterProbe, onOpen } from '../../src/whatif/runnerLink.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const text = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (name) => { const m = new RegExp(`^(async )?function ${name}\\([^]*?^}`, 'm').exec(text); if (!m) throw new Error('src/main.js has no function ' + name); return m[0]; };
const NAMES = ['whatIfPoll', 'whatIfWatch', 'whatIfStopWatching', 'whatIfShowStatus', 'whatIfCheckRunner', 'whatIfLoadResult', 'whatIfClearResult'];
const source = NAMES.map(cut).join('\n');

// The window with `runner(url)` answering for the runner (it throws when it is gone). Timers wait in `timers` until the test runs them.
function makeWindow(runner) {
    const timers = [], win = {};
    win.top = win;
    const whatIf = { searchId: null, host: 'runner', state: null, watch: null, result: null, resultRunning: false, resultLoaded: false, earlier: [], partialVersion: 0, pending: null, rounds: [], roundsFor: null, roundsLoaded: null, chartsOpen: new Set(), chartsOpenable: [], view: 'search', open: true, turn: 0, retry: null, round: null };
    const element = { innerHTML: '', hidden: false, querySelectorAll: () => [] };
    const env = {
        whatIf, window: win, document: { getElementById: () => element, querySelectorAll: () => [] },
        setTimeout: (f, ms) => { const t = { f, ms }; timers.push(t); return t; }, clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
        whatIfRequest: async (host, url) => runner(url),
        WHATIF_API: { status: (id, since) => `status ${id} ${since}`, result: (id) => `result ${id}`, rounds: (id) => `rounds ${id}` },
        whatIfAskVersion: async () => { try { return (await runner('version')).body; } catch { return null; } },
        whatIfPermission: async () => 'granted', runnerOnOpen: onOpen, runnerAfterProbe: afterProbe, RUNNER_RETRY_MS: 3000, WHATIF_SEARCH_VIEWS: ['search'],
        whatIfConnected: () => whatIf.view === 'search',
        whatIfSetView: (view) => { whatIf.view = view; if (whatIf.host === 'runner' && whatIf.state === 'running' && !whatIf.watch && view !== 'search') whatIf.state = null; }, // (the one line of it this is about)
        whatIfMessage: (m) => { whatIf.message = m; }, whatIfGone: () => ({ key: 'runnerGone' }), whatIfTimedOut: (e) => e?.name === 'TimeoutError', whatIfHalted: (s) => s === 'stopped' || s === 'error',
        whatIfShowResult: (result, running = false, loaded = false) => Object.assign(whatIf, { result, resultRunning: running, resultLoaded: loaded }),
        whatIfPollDelay: () => 1000,
    };
    const known = new Set([...NAMES, 'Array', 'Math', 'Date', 'Error', 'undefined']);
    const scope = new Proxy(env, { has: (o, k) => typeof k === 'string' && !known.has(k), get: (o, k) => (k in o ? o[k] : k === Symbol.unscopables ? undefined : () => {}) });
    const fns = new Function('env', `with (env) { ${source}\nreturn { ${NAMES.join(', ')} }; }`)(scope);
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
    // Runs the timers set so far, `n` times over.
    const later = async (n = 1) => { for (let i = 0; i < n; i++) { for (const t of timers.splice(0)) t.f(); await settle(); } };
    return { whatIf, fns, later, settle, timers };
}
const round = (n) => ({ round: n, stage: 'screen' }), gone = () => { throw new TypeError('Failed to fetch'); };
const VERSION = { runner: '0.1.0', engine: 'abc', api: (await import('../../src/whatif/runnerLink.mjs')).RUNNER_API };

// ---- (1) The runner goes away during its search ----
for (const [name, after, wanted] of [['the runner was closed and started again: its search reads stopped', 'stopped', 'stopped'], ['one request was lost, the runner still searches: the window follows it again', 'running', 'running']]) {
    let up = true, state = 'running';
    const w = makeWindow((url) => { if (!up) gone(); return { ok: true, body: url === 'version' ? VERSION : url.startsWith('status') ? { state, progress: {} } : [] }; });
    w.fns.whatIfWatch('aaaaaaaaaaaa', 'runner'); await w.settle();
    up = false; await w.later();
    check(`${name.split(':')[0]}: the window says the runner is gone`, w.whatIf.message?.key === 'runnerGone' && !w.whatIf.watch);
    up = true; state = after; await w.later(2);
    check(name, w.whatIf.state === wanted && !!w.whatIf.watch === (wanted === 'running') && w.whatIf.message !== undefined && w.whatIf.message?.key !== 'runnerGone', JSON.stringify([w.whatIf.state, !!w.whatIf.watch, w.whatIf.message]));
}
{
    let up = true;
    const w = makeWindow((url) => { if (!up) gone(); return { ok: true, body: url === 'version' ? VERSION : { state: 'running', progress: {} } }; });
    w.fns.whatIfWatch('aaaaaaaaaaaa', 'runner'); await w.settle();
    up = false; await w.later(3);
    check('the runner stays away: no search is on, the button offers Start, and the window asks for the runner again', w.whatIf.state === null && w.whatIf.view === 'waiting' && w.timers.length === 1 && w.timers[0].ms === 3000, JSON.stringify([w.whatIf.state, w.whatIf.view, w.timers.length]));
}

// ---- (2) An earlier search opened while one runs ----
{
    let next = [round(1), round(2)], v = 2;
    const w = makeWindow((url) => {
        if (url.startsWith('status')) { const rounds = next; next = []; return { ok: true, body: { state: 'running', progress: {}, ...(rounds.length ? { rounds, round: rounds.at(-1), roundVersion: v } : {}) } }; }
        if (url === 'result bbbbbbbbbbbb') return { ok: true, body: { steps: [], round: round(9) } };
        return { ok: true, body: [round(8), round(9)] };
    });
    w.fns.whatIfWatch('aaaaaaaaaaaa', 'runner'); await w.settle();
    await w.fns.whatIfLoadResult({ id: 'bbbbbbbbbbbb', host: 'runner' });
    next = [round(3)]; v = 3; await w.later();
    check('an earlier search opened while one runs: the running one\'s chart still has its first rounds', w.whatIf.rounds.map((r) => r.round).join() === '1,2,3', w.whatIf.rounds.map((r) => r.round).join());
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
