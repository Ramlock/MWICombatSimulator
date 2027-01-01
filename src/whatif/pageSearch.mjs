// The what-if search run in the page: the runner's interface (docs/codebase/whatif-window.md, "The runner's interface") as functions, with the
// same answers, so the window's code (renderProgress, renderResult, its polling) reads them as it reads the runner's. pageApi.mjs gives them the runner's routes.
// The search is the same core (tools/whatif/core.mjs main) on the page's seams:
//   data   the request itself (setups, options.marketplace, export, triggerCands), as the runner's optimizer reads them from the files it writes
//   store  IndexedDB under the search's id (idbStore.mjs): its runs, and the runner folder's small files (request.json, progress.json, partial.json,
//          result.json, result.md, need.json, probe.json, presses.json), its finished rounds (rounds.json) and its mark while it runs (running.json)
//   pool   Web Workers (pagePool.mjs), one per core; Stop terminates them
//   sim    probeRun, measureNeed and measureAbility in a worker (pool.call), buildDtos, zoneMonsters and runValue on the main thread (they run no simulation)
//   hash   the page's sha1 (sha1.mjs)
//   sink   kept in memory for status(), and the reports written to the store as the runner writes them to the search's folder
// The search's id is the runner's (request.mjs searchIdWith with the same sha1 hex and the simulation's version), so the same request starts the same search: Start on a stopped
// one resumes it from its stored runs, as does stop() on it (the window's Resume). One search runs at a time, over every tab of the page (a Web Lock,
// which the browser frees when a tab closes). A tab that closes or reloads runs no code of ours, so the report and the rounds are stored while the search
// goes, every SAVE_MS, and running.json stays true: cut() finds that search again.
//   start(body)            { id } | { error, id, running } (one running already) | { error, otherTab } (in another tab) | { error }
//   status(id, since)      { state, progress, request, error?, storeFull? (the error is the browser's store having no room), notStored? (its report could not be stored: this page alone has it), result?, partial?, partialVersion?, round?, roundVersion?, rounds? } | null
//   stop(id, want)         want: 'stop' or 'run', the press (request.mjs pressActs; its state is the answer when there is nothing to do). { id, stopping: true } | { id, resumed: true } | { error, state }; on a stopped search, or one that failed, it resumes it: another id
//                          when the page's simulation changed since (the request starts afresh, the old search keeps its report)
//   done(id, mode)         { id, done: mode } | { error, ... }: the stage buttons, 'accept' or 'skip'
//   results()              [{ id, finished, goal, players, stopped? }] newest first;  result(id): its result, or a stopped one's partial | null
//   rounds(id)             its finished round records, in order (a resumed search's hold the replayed ones after the first run's, as the runner's file)
//   cut()                  the id of the newest search a closed or reloaded page cut off, not resumed since | null
//   exportRuns(id) / importRuns(id, text)   the search's runs as runs.jsonl text, and back (runsJsonl.mjs)
// opts: { indexedDB, dbName, size (workers, default navigator.hardwareConcurrency), makeWorker } (a test passes its own).
import { main } from '../../tools/whatif/core.mjs';
import { parseFlags } from '../../tools/whatif/options.mjs';
import { buildDtos, xpPerBase, wisdomOf, buildPrices, priceCheckpoint, dungeonRun, zoneMonsters } from '../../tools/whatif/engine-pure.mjs';
import { isMarketplace } from '../marketplace.mjs';
import { currentRules } from '../combatsimulator/dataSet.js';
import { normalizeRules } from '../combatsimulator/rulesSetting.mjs';
import { sha1 } from './sha1.mjs';
import { checkRequest, budgetArgs, flagArgs, searchIdWith, requestShown, pressActs } from './request.mjs';
import { createPagePool } from './pagePool.mjs';
import { createIdbStore, listSearches } from './idbStore.mjs';
import { exportRuns, importRuns } from './runsJsonl.mjs';

// The price snapshot's name in the result: the page has no file, so its content names it (the run keys hold no price).
const pricesKeyOf = (marketplace) => 'snapshot:' + sha1(JSON.stringify(marketplace)).slice(0, 12);

// A failure as the window reads it: its text, and storeFull when the browser had no room to store more (the window has its own words for that).
export const errorOf = (e) => ({ error: String(e?.message || e), ...(e?.name === 'QuotaExceededError' ? { storeFull: true } : {}) });

const SAVE_MS = 5000;
const LOCK = 'mwi-whatif-search';
// The one-search lock: a function that frees it, or null when another tab holds it. A browser without Web Locks holds nothing back.
function takeLock(name) {
    if (!globalThis.navigator?.locks) return Promise.resolve(() => {});
    return new Promise((resolve, reject) => {
        navigator.locks.request(name, { ifAvailable: true }, (lock) => (lock ? new Promise((free) => resolve(free)) : resolve(null))).catch(reject);
    });
}
const lockHeld = async (name) => !!(await globalThis.navigator?.locks?.query())?.held.some((l) => l.name === name);

// The core's stop.breathe on the page's main thread, which also draws the window: at most every `everyMs` it lets the page's own work in (a click on Stop, a
// repaint). A message channel, not a timer: a hidden tab holds timers back to one a second.
function createPageBreather(everyMs = 12) {
    const { port1, port2 } = new MessageChannel();
    let last = performance.now(), go = null;
    port1.onmessage = () => go();
    return {
        async breathe() {
            if (performance.now() - last < everyMs) return;
            await new Promise((r) => { go = r; port2.postMessage(0); });
            last = performance.now();
        },
        close: () => port1.close(),
    };
}

// The core's settings and data for a request (the runner's buildArgs and the optimizer's loadNodeData, without the files).
// simVersion: the version of the simulation this page was built with (webpack.config.js), in the run keys as the runner's.
export function pageSettings(body, jobs, simVersion = __SIM_VERSION__) {
    checkRequest(body);
    const market = body.options?.marketplace;
    if (body.options?.prices != null) throw new Error('options.prices: the page search takes options.marketplace');
    if (!isMarketplace(market)) throw new Error('options.marketplace: the marketplace.json body, { marketData, timestamp }');
    // The maps on the page hold one rules set: a search stored under the other one needs the page's Rules switch first.
    if (normalizeRules(body.options?.rules ?? body.rules) !== currentRules()) throw new Error(`rules: this search is for the ${normalizeRules(body.options?.rules ?? body.rules)} server, the page is on ${currentRules()}`);
    const argv = [...budgetArgs(body), ...flagArgs(body)];
    return {
        settings: { flags: parseFlags(argv), argsText: argv.join(' '), jobs, setupsDir: undefined, pricesFile: 'marketplace.json', pricesKey: pricesKeyOf(market), simVersion },
        data: { setups: body.setups, market: market.marketData, pricesTimestamp: market.timestamp, exportData: body.export ?? null, userTrig: body.triggerCands ?? body['trigger-cands'] ?? {} },
    };
}

export function createPageSearch(opts = {}) {
    const size = opts.size || (globalThis.navigator && navigator.hardwareConcurrency) || 4;
    const idb = { indexedDB: opts.indexedDB, dbName: opts.dbName };
    const searches = new Map(); // id -> { state, progress, error, partial, partialVersion, round, roundVersion, result, stop, pool, ended }
    const stores = new Map(); // id -> Promise of its store
    const lockName = LOCK + ':' + (opts.dbName ?? '');
    let running = null, starting = false, seq = 0; // seq: one counter for the partial and round versions, as the runner's
    const storeOf = (id) => { if (!stores.has(id)) stores.set(id, createIdbStore(id, idb)); return stores.get(id); };
    const idOf = (body) => searchIdWith(sha1, body, __SIM_VERSION__);

    async function launch(id, body, free) {
        const store = await storeOf(id), hasPartial = (await store.readAux('partial.json')) !== null;
        const rounds = (await store.readAux('rounds.json')) ?? []; // what the runs before this one stored
        const { settings, data } = pageSettings(body, size);
        const pool = createPagePool({ setups: data.setups, market: data.market, rules: currentRules() }, { size, ...(opts.makeWorker ? { makeWorker: opts.makeWorker } : {}) });
        const table = buildPrices(data.market, { cowbells: settings.flags.cowbells === true }); // the money of every run, stored or new
        const breather = createPageBreather(), stop = { requested: false, done: false, breathe: breather.breathe }, writes = [], unstored = new Set(); // unstored: the files whose latest write failed
        const write = (name, value) => { writes.push(store.writeAux(name, value).then(() => { unstored.delete(name); }, () => { unstored.add(name); })); };
        const s = { state: 'running', progress: { stage: 'start', candidatesLeft: null, runsDone: 0, runsPlanned: 0, secondsPerRun: null, etaSeconds: null }, error: null, request: requestShown(body), rounds: [], stop, pool };
        searches.set(id, s);
        running = id;
        // The report and the rounds while the search goes: the latest of each, at most every SAVE_MS. Until this call has made a run of its own (put), a resumed search
        // only replays its record, and the fuller report stored before stays.
        let made = false, timer = null;
        const unsaved = new Map();
        const flush = () => { clearTimeout(timer); timer = null; if (unsaved.has('partial.json')) write('saved.json', new Date().toISOString()); for (const [name, value] of unsaved) write(name, value); unsaved.clear(); };
        const later = (name, value) => { unsaved.set(name, value); timer ??= setTimeout(flush, SAVE_MS); };
        const watched = { ...store, put: (r) => { made = true; return store.put(r); } };
        const sink = {
            progress(p) { s.progress = p; write('progress.json', p); },
            partial(snapshot) { s.partial = snapshot; s.partialVersion = ++seq; if (made || !hasPartial) later('partial.json', snapshot); },
            round(r) {
                s.round = r; s.roundVersion = ++seq;
                if (r.provisional) return;
                s.rounds.push({ v: s.roundVersion, r }); rounds.push(r); later('rounds.json', rounds);
            },
            // A resumed search stopped while it only replayed its record (`replay`) keeps the fuller report of the stop before.
            stopped(snapshot, { replay = false } = {}) { unsaved.delete('partial.json'); if (replay && hasPartial) return; write('partial.json', snapshot); write('saved.json', new Date().toISOString()); },
            final(snapshot, markdown) { unsaved.delete('partial.json'); s.result = snapshot; write('result.json', snapshot); write('result.md', markdown); write('saved.json', new Date().toISOString()); return 'result.md'; },
        };
        // A call runs in a worker, so the core's breathe stays here (a function does not cross to a worker, and the main thread is free meanwhile); a call the
        // Stop ended goes through it, which ends the search there as a stop.
        const call = (fn) => async ({ breathe, ...o }) => { try { return await pool.call(fn, o); } catch (e) { if (e.name === 'stopped') await breathe?.(); throw e; } };
        const sim = { probeRun: call('probeRun'), measureNeed: call('measureNeed'), measureAbility: call('measureAbility'), zoneMonsters, buildDtos: (setups, o) => buildDtos(setups, o), priceRun: (cp) => priceCheckpoint(cp, table), xpPerBase, wisdomOf, runValue: (zone, tier, { cowbells }) => dungeonRun(zone, tier, buildPrices(data.market, { cowbells })).perRun };
        const seams = { data, store: watched, pool, sink, stop, hash: sha1, sim };
        write('running.json', true);
        write('saved.json', new Date().toISOString());
        // The runner's exit codes, here: done (result written), stopped (Stop, or --max-minutes), error (the core threw; a call the Stop ended counts as stopped).
        s.ended = main(settings, seams).then(
            (outcome) => ({ state: outcome.stopped ? 'stopped' : 'done' }),
            (err) => (stop.requested ? { state: 'stopped' } : { state: 'error', ...errorOf(err) }),
        ).then(async (end) => {
            pool.kill();
            breather.close();
            flush();
            write('running.json', false);
            await Promise.all(writes);
            free();
            Object.assign(s, end, unstored.has(end.state === 'done' ? 'result.json' : 'partial.json') ? { notStored: true } : {});
            if (running === id) running = null;
        });
    }

    async function status(id, since = 0) {
        const s = searches.get(id), store = await storeOf(id), body = s?.request ? null : await store.readAux('request.json');
        const request = s?.request ?? (body && requestShown(body)), st = await statusOf(s, store, since);
        return st && request ? { ...st, request } : st;
    }
    async function statusOf(s, store, since) {
        const progress = s?.progress ?? (await store.readAux('progress.json'));
        const newer = (s?.rounds ?? []).filter((x) => x.v > since).map((x) => x.r);
        if (s?.state === 'running') return { state: 'running', progress, ...(s.partial && s.partialVersion > since ? { partial: s.partial, partialVersion: s.partialVersion } : {}), ...(s.round && s.roundVersion > since ? { round: s.round, roundVersion: s.roundVersion } : {}), ...(newer.length ? { rounds: newer } : {}) };
        const result = s?.result ?? (await store.readAux('result.json')), notStored = s?.notStored ? { notStored: true } : {};
        // The rounds finished since the caller's last poll, the final check's among them; a caller that has none yet reads them all from rounds().
        const last = since > 0 && newer.length ? { rounds: newer } : {};
        if (result) return { state: 'done', progress, result, ...last, ...notStored };
        if (s?.state === 'error') return { state: 'error', progress, error: s.error, ...last, ...(s.storeFull ? { storeFull: true } : {}) };
        if (await store.readAux('request.json')) return { state: 'stopped', progress, ...last, ...notStored };
        return null;
    }

    async function start(body) {
        if (running) return { error: 'a search is running', id: running, running };
        if (starting) return { error: 'a search is starting' };
        starting = true;
        let free = null;
        try {
            pageSettings(body, size); // the request's checks, before anything is stored
            const id = idOf(body), store = await storeOf(id);
            if (await store.readAux('result.json')) return { id }; // finished already
            free = await takeLock(lockName);
            if (!free) return { error: 'a search is running in another tab', otherTab: true };
            await store.writeAux('request.json', body);
            await launch(id, body, free);
            return { id };
        } catch (e) { if (!running) free?.(); return errorOf(e); } finally { starting = false; }
    }

    async function stop(id, want = null) {
        const now = await status(id), s = searches.get(id);
        if (now && !pressActs(want, now.state)) return { id, ...now };
        if ((!s || s.state !== 'running') && ['stopped', 'error'].includes(now?.state)) {
            const store = await storeOf(id), r = await start(await store.readAux('request.json'));
            if (r.error) return r;
            if (r.id !== id) await store.writeAux('running.json', false); // the old one is not cut any more (cut() below)
            return { id: r.id, resumed: true };
        }
        if (!s || s.state !== 'running') return { error: 'not running', state: now?.state ?? null };
        s.stop.requested = true;
        s.pool.kill();
        return { id, stopping: true };
    }

    async function done(id, mode) {
        const s = searches.get(id);
        if (!s || s.state !== 'running') return { error: 'not running', state: (await status(id))?.state ?? null };
        if (mode !== 'accept' && mode !== 'skip') return { error: 'mode must be accept or skip' };
        s.stop.press?.(mode);
        return { id, done: mode };
    }

    async function results() {
        const all = await listSearches(idb), out = [], elsewhere = !running && await lockHeld(lockName); // a search another tab runs is left out, as this tab's own
        for (const [id, names] of Object.entries(all)) {
            if (id === running) continue;
            const stopped = !names.includes('result.json');
            if (stopped && !names.includes('partial.json')) continue;
            const store = await storeOf(id);
            if (stopped && elsewhere && await store.readAux('running.json')) continue;
            const r = await store.readAux(stopped ? 'partial.json' : 'result.json');
            out.push({ id, finished: await store.readAux('saved.json'), goal: r.goal, players: r.players, ...(stopped ? { stopped: true } : {}) });
        }
        return out.sort((a, b) => (a.finished < b.finished ? 1 : -1));
    }

    async function result(id) {
        const store = await storeOf(id), r = (await store.readAux('result.json')) ?? (await store.readAux('partial.json')), body = r && await store.readAux('request.json');
        const progress = r && await store.readAux('progress.json'); // its rows of Search progress, for the window
        return r && { ...r, ...(body ? { request: requestShown(body) } : {}), ...(progress?.parts ? { progress } : {}) };
    }

    const rounds = async (id) => (await (await storeOf(id)).readAux('rounds.json')) ?? [];

    async function cut() {
        if (running || starting || await lockHeld(lockName)) return null;
        let newest = null;
        for (const [id, names] of Object.entries(await listSearches(idb))) {
            if (names.includes('result.json') || !names.includes('running.json')) continue;
            const store = await storeOf(id);
            if (!(await store.readAux('running.json'))) continue;
            const at = await store.readAux('saved.json');
            if (!newest || newest.at < at) newest = { id, at };
        }
        return newest?.id ?? null;
    }

    return {
        start, status, stop, done, results, result, rounds, cut,
        exportRuns: async (id) => exportRuns(await storeOf(id)),
        importRuns: async (id, text) => importRuns(await storeOf(id), text),
        // Resolves once the running search (if any) has ended and its reports are stored (a test waits on it).
        settled: async () => { for (const s of searches.values()) await s.ended; },
        idOf,
    };
}
