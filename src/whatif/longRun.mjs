// The window's side of a run made of several searches, driven by the runner (a run of places, a run in level 95 gear): its Start / Stop / Resume button,
// the poll of its record and the list of earlier runs. One flow for both; what differs (the request, the drawing, the words) comes in as functions, so
// this file touches no DOM and is tested in Node (tools/test/whatif-long-run.mjs). The runner's side is tools/whatif/runner/chain-job.mjs, one driver too.
// Code doc: docs/codebase/whatif-window.md, "Runs of several searches".
import { POLL_MS, FAST_POLL_MS } from './panel.mjs';

export const longRunApi = (kind) => ({
    start: '/api/' + kind,
    list: '/api/' + kind,
    status: (id) => `/api/${kind}/${encodeURIComponent(id)}`,
    stop: (id) => `/api/${kind}/${encodeURIComponent(id)}/stop`,
});

// A search's or a run's state as the window's state chips name it (stateChip.*).
export const RUN_STATE_CHIP = { running: 'searching', stopped: 'stopped', done: 'done', error: 'error' };

// What decides Resume against Start on a stopped run: the body without its market snapshot (as settingsKey does for a search).
export const longRunKey = (body) => JSON.stringify({ ...body, request: { ...body.request, options: { ...(body.request?.options ?? {}), marketplace: null } } });

// The one button of a run: what a click does now ('start' / 'stop' / 'resume'; null while a click is pending). On a stopped run it reads Resume
// while the window's body is the one that run was started with (sentKey), or the run was reopened (no sentKey: it goes on from its own saved
// request); Start once a setting differs.
export function longRunAction(state, pending, sentKey, keyNow) {
    if (pending) return null;
    if (state === 'running') return 'stop';
    if (state === 'stopped' && (!sentKey || sentKey === keyNow)) return 'resume';
    return 'start';
}

// o: {
//   kind          'places' | 'gear': the runner's path, and the field of its 409 that names this run
//   request(path, init)   the request to the runner: { ok, body }; it throws when the runner does not answer
//   body()        a Start's body, or null when it must not start (the caller said why); may be async (the prices)
//   keyNow()      longRunKey of the body a Start would send now, without prices; null when a Start would refuse the window's settings
//   pageRuns()    a search runs in the page itself: nothing starts, and no inner search takes the window's report
//   refused(answer)   a Start or a Stop the runner refused: says so, and follows what holds the runner
//   say(key)      a message of the window by its key ('' clears it); said(text)   the runner's own text
//   timedOut(err) an answer that only came too late: the poll goes on
//   onFollow()    this run is what the title bar follows now
//   onStep(searchId)  the run's inner search now
//   draw(), drawButton(), drawList()
//   listed        the fields of a list entry that follow the record on show
// }
export function createLongRun(o) {
    const api = longRunApi(o.kind);
    // id and status: the run on show and its last record. watch: its poll loop, one request at a time. pending: 'starting' / 'stopping', the click not yet
    // shown. sentKey: the key of the run this window started, for Resume against Start. list: the earlier runs.
    const run = { kind: o.kind, id: null, status: null, watch: null, pending: null, sentKey: null, list: [] };

    run.action = () => longRunAction(run.status?.state ?? null, run.pending, run.sentKey, run.status?.state === 'stopped' && run.sentKey ? o.keyNow() : null);
    run.press = () => {
        const action = run.action();
        return action === 'start' ? run.start() : action ? run.stopOrResume() : undefined;
    };

    run.start = async () => {
        if (o.pageRuns()) { o.say(o.kind + '.searchRunning'); return; }
        run.pending = 'starting'; o.drawButton();
        try {
            o.say('');
            const body = await o.body();
            if (!body) return;
            const { ok, body: answer } = await o.request(api.start, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            if (ok) { run.sentKey = longRunKey(body); run.status = null; run.follow(answer.id); } // the same id again (a resumed or finished run): its old record is not drawn as the new one
            else o.refused(answer);
        } catch (err) { o.say('runnerGone'); }
        finally { if (run.pending === 'starting' && !run.watch) { run.pending = null; o.drawButton(); } }
    };

    run.stopOrResume = async () => {
        if (!run.id || run.pending) return;
        run.pending = run.status?.state === 'stopped' ? 'starting' : 'stopping'; o.drawButton(); o.draw();
        const back = () => { run.pending = null; o.drawButton(); o.draw(); };
        try {
            const { ok, body } = await o.request(api.stop(run.id), { method: 'POST' });
            if (!ok) { back(); o.refused(body); return; }
            run.follow(run.id);
        } catch (err) { back(); o.say('runnerGone'); }
    };

    run.stopWatching = () => { if (run.watch) clearTimeout(run.watch.timer); run.watch = null; };
    // Follows a run: polls its record now and again (POLL_MS, FAST_POLL_MS while a press is still to show) while it runs.
    run.follow = (id) => {
        run.stopWatching();
        if (id !== run.id) run.status = null;
        run.id = id;
        o.onFollow(run);
        run.watch = { timer: null };
        return poll(run.watch);
    };
    async function poll(w) {
        try {
            const { ok, body } = await o.request(api.status(run.id));
            if (w !== run.watch) return;
            if (!ok || !body || typeof body !== 'object') { if (body?.error) o.said(body.error); else o.say('runnerError'); run.stopWatching(); return; }
            show(body);
        } catch (err) { if (w === run.watch && !o.timedOut(err)) { o.say('runnerGone'); run.stopWatching(); } }
        if (w !== run.watch) return;
        if (run.status && run.status.state !== 'running') { run.stopWatching(); run.loadList(run.id); return; }
        w.timer = setTimeout(() => poll(w), run.pending ? FAST_POLL_MS : POLL_MS);
    }
    function show(status) {
        run.status = status;
        if (run.pending === 'starting' || status.state !== 'running') run.pending = null;
        const sid = status.live?.searchId;
        if (status.state === 'running' && sid) o.onStep(sid);
        // Its entry in the list of earlier runs follows the record, so the list never shows an older state of the run on show.
        const entry = run.list.find((r) => r.id === run.id);
        if (entry && o.listed.some((f) => entry[f] !== status[f])) { for (const f of o.listed) entry[f] = status[f]; o.drawList(); }
        o.draw();
        o.drawButton();
    }

    // The runner's list, newest first; a run still running when the window opens is followed. ended: the run whose poll just ended, which a list that still
    // calls it running does not start again (the two would ask each other without a wait).
    run.loadList = async (ended = null) => {
        try {
            const { ok, body } = await o.request(api.list);
            if (!ok || !Array.isArray(body)) return; // a runner from before this kind of run has no list
            run.list = body;
            o.drawList();
            const running = body.find((r) => r.state === 'running');
            if (running && running.id !== ended && !run.watch && !o.pageRuns()) run.follow(running.id);
        } catch (err) { /* the runner is gone; the buttons report it */ }
    };
    // One of the earlier runs, picked from the list.
    run.open = (id) => { if (!id) return; run.sentKey = null; run.follow(id); };
    return run;
}
