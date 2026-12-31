// Test: how the What-if window follows a search of the local runner (src/main.js), with no browser: the window's own functions are taken out of the file's text and run
// with stand-ins for the page and the runner. (1) A runner that goes away during its search and comes back is asked again: the button never stays on Stop with nothing
// followed. (2) An earlier search opened while one runs stays on show, with a button back to the running one, which loses nothing meanwhile. (3) Stop pressed on a search the
// runner no longer runs never starts it. (4) A run over places asks for the kinds of change of a planet, whatever place the window shows. In the built page: whatif-window.mjs, whatif-page-window.mjs.
// Usage: node tools/test/run-tests.mjs whatif-window-watch.mjs   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { afterProbe, onOpen } from '../../src/whatif/runnerLink.mjs';
import { API } from '../../src/whatif/panel.mjs';
import { leverShown } from '../../src/whatif/loadoutPanel.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const text = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (name) => { const m = new RegExp(`^(async )?function ${name}\\([^]*?^}`, 'm').exec(text); if (!m) throw new Error('src/main.js has no function ' + name); return m[0]; };
const NAMES = ['whatIfPoll', 'whatIfWatch', 'whatIfStopWatching', 'whatIfShowStatus', 'whatIfCheckRunner', 'whatIfLoadResult', 'whatIfClearResult', 'whatIfAway', 'whatIfDrawBack', 'whatIfBackToSearch', 'whatIfStopOrResume', 'whatIfLoadRounds'];
const source = NAMES.map(cut).join('\n');

// The window with `runner(url)` answering for the runner (it throws when it is gone). Timers wait in `timers` until the test runs them.
function makeWindow(runner) {
    const timers = [], win = {};
    win.top = win;
    const whatIf = { searchId: null, host: 'runner', state: null, watch: null, result: null, resultRunning: false, resultLoaded: false, earlier: [], partialVersion: 0, pending: null, rounds: [], roundsFor: null, away: null, loadedId: null, roundsLoaded: null, pl: {}, chartsOpen: new Set(), chartsOpenable: [], view: 'search', open: true, turn: 0, retry: null, round: null };
    const element = { innerHTML: '', hidden: false, querySelectorAll: () => [] }, back = { hidden: true };
    const env = {
        whatIf, window: win, document: { getElementById: (id) => (id === 'whatIfBack' ? back : element), querySelectorAll: () => [] },
        setTimeout: (f, ms) => { const t = { f, ms }; timers.push(t); return t; }, clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
        whatIfRequest: async (host, url) => runner(url),
        WHATIF_API: { status: (id, since) => `status ${id} ${since}`, result: (id) => `result ${id}`, rounds: (id) => `rounds ${id}`, stop: (...a) => 'stop ' + API.stop(...a) },
        whatIfAskVersion: async () => { try { return (await runner('version')).body; } catch { return null; } },
        whatIfPermission: async () => 'granted', runnerOnOpen: onOpen, runnerAfterProbe: afterProbe, RUNNER_RETRY_MS: 3000, WHATIF_SEARCH_VIEWS: ['search'],
        whatIfConnected: () => whatIf.view === 'search',
        whatIfSetView: (view) => { whatIf.view = view; if (whatIf.host === 'runner' && whatIf.state === 'running' && !whatIf.watch && view !== 'search') whatIf.state = null; }, // (the one line of it this is about)
        whatIfMessage: (m) => { whatIf.message = m; }, whatIfGone: () => ({ key: 'runnerGone' }), whatIfTimedOut: (e) => e?.name === 'TimeoutError', whatIfHalted: (s) => s === 'stopped' || s === 'error',
        whatIfShowResult: (result, running = false, loaded = false) => { Object.assign(whatIf, { result, resultRunning: running, resultLoaded: loaded }); fns.whatIfDrawBack(); },
        whatIfPollDelay: () => 1000,
    };
    const known = new Set([...NAMES, 'Array', 'Object', 'Math', 'Date', 'Error', 'undefined']);
    const scope = new Proxy(env, { has: (o, k) => typeof k === 'string' && !known.has(k), get: (o, k) => (k in o ? o[k] : k === Symbol.unscopables ? undefined : () => {}) });
    const fns = new Function('env', `with (env) { ${source}\nreturn { ${NAMES.join(', ')} }; }`)(scope);
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
    // Runs the timers set so far, `n` times over.
    const later = async (n = 1) => { for (let i = 0; i < n; i++) { for (const t of timers.splice(0)) t.f(); await settle(); } };
    return { whatIf, fns, later, settle, timers, back };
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
    let next = [round(1), round(2)], v = 2, state = 'running';
    const report = (n) => ({ steps: [], of: n }), result = report('finished');
    const w = makeWindow((url) => {
        if (url.startsWith('status')) { const rounds = next; next = []; return { ok: true, body: { state, progress: {}, ...(state === 'done' ? { result } : {}), ...(rounds.length ? { rounds, round: rounds.at(-1), roundVersion: v, partial: report(v), partialVersion: v } : {}) } }; }
        if (url === 'result bbbbbbbbbbbb') return { ok: true, body: { steps: [], of: 'earlier', round: round(9) } };
        return { ok: true, body: [round(8), round(9)] };
    });
    const shows = () => JSON.stringify([w.whatIf.result?.of, w.whatIf.round?.round, w.whatIf.rounds.map((r) => r.round).join(), w.back.hidden]);
    w.fns.whatIfWatch('aaaaaaaaaaaa', 'runner'); await w.settle();
    check('a running search: no way back is offered', shows() === '[2,2,"1,2",true]', shows());
    await w.fns.whatIfLoadResult({ id: 'bbbbbbbbbbbb', host: 'runner' }); await w.settle();
    check('an earlier search opened while one runs is on show, with the button back', shows() === '["earlier",9,"8,9",false]', shows());
    next = [round(3)]; v = 3; await w.later();
    check('it stays on show when the running one sends a new report and round', shows() === '["earlier",9,"8,9",false]', shows());
    w.fns.whatIfBackToSearch(); await w.settle();
    check('the button brings the running search back with everything it sent meanwhile', shows() === '[3,3,"1,2,3",true]' && w.whatIf.resultRunning === true, shows());
    await w.fns.whatIfLoadResult({ id: 'bbbbbbbbbbbb', host: 'runner' });
    state = 'done'; await w.later();
    check('it stays on show when the running one ends', shows() === '["earlier",9,"8,9",false]' && w.whatIf.state === 'done', shows());
    w.fns.whatIfBackToSearch(); await w.settle();
    check('and the button then shows the finished report', shows() === '["finished",3,"1,2,3",true]' && w.whatIf.resultRunning === false, shows());
    await w.fns.whatIfLoadResult({ id: 'bbbbbbbbbbbb', host: 'runner' });
    check('with no search running an earlier one has no such button', w.back.hidden === true && w.whatIf.result.of === 'earlier');
}

// ---- (3) Stop pressed before the window saw that the runner was started again ----
{
    let state = 'running'; // the runner's route, as server.mjs answers it
    const posts = [];
    const w = makeWindow((url) => {
        if (url.startsWith('stop ')) { posts.push(url.slice(5)); const want = new URL(url.slice(5), 'http://x').searchParams.get('want'); if (want === 'stop' && state !== 'running') return { ok: true, body: { id: 'aaaaaaaaaaaa', state, progress: {} } }; state = 'running'; return { ok: true, body: { id: 'aaaaaaaaaaaa', resumed: true } }; }
        return { ok: true, body: url === 'version' ? VERSION : url.startsWith('status') ? { state, progress: {} } : [] };
    });
    w.fns.whatIfWatch('aaaaaaaaaaaa', 'runner'); await w.settle();
    state = 'stopped'; // the runner was closed and started again; the next poll has not come yet
    await w.fns.whatIfStopOrResume(); await w.later();
    check('Stop pressed just after the runner was started again leaves the search stopped, and the window shows it', posts.length === 1 && state === 'stopped' && w.whatIf.state === 'stopped' && w.whatIf.pending === null && !w.whatIf.watch, JSON.stringify([posts, state, w.whatIf.state, w.whatIf.pending]));
    await w.fns.whatIfStopOrResume(); await w.settle();
    check('Resume still goes on with it', posts.length === 2 && /want=run$/.test(posts[1]) && w.whatIf.state === 'running', JSON.stringify([posts, w.whatIf.state]));
}

// ---- (4) The kinds of change of a run over places ----
{
    const ids = ['equip', 'loadout', 'abilities', 'order', 'books'];
    const leversAt = (goal, at) => {
        const line = /^function whatIfTicked[^]*?}$/m.exec(text)[0];
        const boxes = ids.map((value) => ({ value, hidden: !leverShown(value, at) })); // every box ticked, the ones of another place hidden
        const env = { whatIfAt: () => at, whatIfLeverShown: leverShown, document: { querySelectorAll: (q) => boxes.filter((b) => !q.includes(':not([hidden])') || !b.hidden) }, isDungeonGoal: () => false, whatIfSaid: (k) => k };
        // whatIfReadSettings with every check passed: the part this is about is which levers it reads.
        return new Function(...Object.keys(env), `${line}\nfunction whatIfReadSettings(mark, at) { return { params: { goal: '${goal}', levers: whatIfTicked(at) } }; }\n${cut('whatIfPlacesSettings')}\nreturn whatIfPlacesSettings(false).params.levers.join();`)(...Object.values(env));
    };
    const PROFIT = 'equip,loadout', EXP = 'equip,abilities,order,books';
    for (const [goal, wanted] of [['profit', PROFIT], ['exp', EXP]]) for (const [name, place] of [['a planet', { planet: true, dungeon: false }], ['a dungeon', { planet: false, dungeon: true }], ['a single monster', { planet: false, dungeon: false }]]) {
        const got = leversAt(goal, { goal, ...place });
        check(`places, ${goal}, with ${name} on show: ${wanted}`, got === wanted, got);
    }
    check('whatIfReadSettings takes the place it is given to whatIfTicked', /function whatIfReadSettings\(mark, at = whatIfAt\(\)\)/.test(text) && cut('whatIfReadSettings').includes('whatIfTicked(at)'));
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
