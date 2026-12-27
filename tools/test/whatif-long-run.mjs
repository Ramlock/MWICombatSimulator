// Test: the window's side of a run of several searches (src/whatif/longRun.mjs), with a made-up runner and no DOM: Start, the poll, Stop, Resume, a refusal, a
// runner that goes, the list of earlier runs. One flow serves the run of places and the run in level 95 gear; what each draws is whatif-places.mjs and
// whatif-gear-panel.mjs. Seconds, no simulation.
// Usage: node tools/test/run-tests.mjs whatif-long-run.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { createLongRun, longRunKey, longRunAction } from '../../src/whatif/longRun.mjs';

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' ' + extra)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (f()) return true; await sleep(20); } return false; };

// A run with a made-up runner: `on(method, path, body)` answers { ok, body } or throws.
function made({ kind = 'gear', on, body = { request: { options: { zone: 'z', marketplace: { timestamp: 1 } } } }, keyNow = () => null, pageRuns = false }) {
    const seen = { asked: [], said: [], refused: [], steps: [], followed: 0, drawn: 0, button: [], lists: 0 };
    const run = createLongRun({
        kind, keyNow, body: async () => body, pageRuns: () => pageRuns, listed: ['state'],
        request: async (path, init = {}) => { const m = init.method ?? 'GET'; seen.asked.push(m + ' ' + path); return on(m, path, init.body ? JSON.parse(init.body) : undefined); },
        refused: (a) => seen.refused.push(a), say: (k) => seen.said.push(k), said: (x) => seen.said.push('text:' + x),
        timedOut: (e) => e.name === 'TimeoutError', onFollow: () => seen.followed++, onStep: (id) => seen.steps.push(id),
        draw: () => seen.drawn++, drawButton: () => seen.button.push(run?.pending ?? run?.action() ?? null), drawList: () => seen.lists++,
    });
    return { run, seen };
}
const yes = (body) => ({ ok: true, body }), no = (body) => ({ ok: false, body });

check(longRunAction(null, null, null, null) === 'start' && longRunAction('running', null) === 'stop' && longRunAction('running', 'stopping') === null, 'button: Start, Stop, nothing while a press is pending');
check(longRunAction('stopped', null, 'k', 'k') === 'resume' && longRunAction('stopped', null, 'k', 'other') === 'start' && longRunAction('stopped', null, null, 'x') === 'resume', 'button: Resume while the settings are the run\'s own, or for a reopened run; else Start');
check(longRunKey({ request: { goal: 'profit', options: { zone: 'z', marketplace: { a: 1 } } } }) === longRunKey({ request: { goal: 'profit', options: { zone: 'z', marketplace: { a: 2 } } } }), 'key: new prices are no new settings');

{
    let state = 'running', n = 0;
    const { run, seen } = made({ on: (m, p) => {
        if (m === 'POST' && p === '/api/gear') return yes({ id: 'a1' });
        if (p === '/api/gear/a1/stop') { if (state === 'running') { state = 'stopped'; return yes({ stopping: true }); } state = 'running'; return yes({ resumed: true }); }
        if (p === '/api/gear/a1') { if (++n === 1 && state === 'running') return yes({ id: 'a1', state, live: { searchId: 's1' } }); return yes({ id: 'a1', state, live: null }); }
        if (p === '/api/gear') return yes([{ id: 'a1', state, goal: 'profit' }]);
        throw new Error('unasked ' + p);
    } });
    await run.press();
    check(await until(() => run.status?.state === 'running') && run.id === 'a1' && run.pending === null && run.sentKey !== null, 'start: posted, then followed by its id', JSON.stringify(seen.asked));
    check(seen.steps.join() === 's1' && seen.followed === 1, 'start: the run\'s inner search is handed over, and the title bar follows the run');
    const p = run.press();
    check(run.pending === 'stopping' && run.action() === null, 'stop: a second press does nothing while Stop is pending');
    await p;
    check(await until(() => run.status?.state === 'stopped' && run.watch === null) && run.pending === null, 'stop: the run reads stopped and is no longer polled');
    check(await until(() => run.list.length === 1) && seen.lists >= 1, 'stop: the list of earlier runs is read again');
    run.sentKey = null;
    await run.press();
    check(await until(() => run.status?.state === 'running') && seen.asked.filter((x) => x.endsWith('/stop')).length === 2, 'resume: the same call as Stop, and the run is followed again');
    state = 'done';
    check(await until(() => run.status?.state === 'done') && run.action() === 'start' && await until(() => run.list[0].state === 'done'), 'done: the button offers a new run; its list entry follows');
    run.stopWatching();
}
{
    const { run, seen } = made({ on: () => no({ error: 'busy', places: 'p1' }) });
    await run.press();
    check(seen.refused[0]?.places === 'p1' && run.pending === null && run.watch === null && run.action() === 'start', 'refused: handed to the window with its fields, and the button is back');
}
{
    const { run, seen } = made({ on: () => { throw new TypeError('Failed to fetch'); } });
    await run.press();
    check(seen.said.at(-1) === 'runnerGone' && run.pending === null, 'the runner is gone: said, and the button is back');
}
{
    const { run, seen } = made({ body: null, on: () => { throw new Error('asked'); } });
    await run.press();
    check(!seen.asked.length && run.pending === null, 'a start the window refuses asks nothing of the runner');
    const page = made({ pageRuns: true, on: () => { throw new Error('asked'); } });
    await page.run.press();
    check(!page.seen.asked.length && page.seen.said.at(-1) === 'gear.searchRunning', 'a search in the page itself: said, nothing asked');
}
{
    let n = 0;
    const { run, seen } = made({ on: (m, p) => {
        if (p === '/api/gear') return yes([{ id: 'b', state: 'running' }]);
        if (++n === 1) throw Object.assign(new Error('late'), { name: 'TimeoutError' });
        return yes({ id: 'b', state: 'done' });
    } });
    await run.loadList();
    check(await until(() => run.status?.state === 'done') && !seen.said.includes('runnerGone'), 'list: a run still going when the window opens is followed; an answer that came too late is asked again');
}
{
    const { run, seen } = made({ on: () => no({ error: 'not found' }) });
    await run.loadList();
    check(run.list.length === 0 && !seen.said.length, 'list: a runner without this kind of run is no error');
    run.sentKey = 'k';
    run.open('');
    check(run.id === null, 'open: nothing picked, nothing done');
    await run.open('c');
    check(run.id === 'c' && run.sentKey === null && await until(() => seen.said.includes('text:not found')) && run.watch === null, 'open: a record the runner does not have is said in its words, and the poll ends');
}
process.exit(fails ? 1 : 0);
