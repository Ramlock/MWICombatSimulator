"use strict";
(self["webpackChunkmwicombatsimulator"] = self["webpackChunkmwicombatsimulator"] || []).push([["src_whatif_pageApi_mjs"],{

/***/ "./src/whatif/idbStore.mjs":
/*!*********************************!*\
  !*** ./src/whatif/idbStore.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createIdbStore: () => (/* binding */ createIdbStore),
/* harmony export */   listSearches: () => (/* binding */ listSearches),
/* harmony export */   openWhatIfDb: () => (/* binding */ openWhatIfDb)
/* harmony export */ });
// The core's store seam in the page: IndexedDB (database `mwi-whatif`), one search's records under its search id.
//   runs  the run records, the same record the Node store appends to runs.jsonl, keyed [search, record.key + '#' + record.seed] (the core's own run id);
//         a record with fewer hours than the one stored under its id is not written (the core keeps the longer run too)
//   aux   the small cache files of the Node store (need.json, probe.json, presses.json, progress.json), keyed [search, name]
// put / putAll / writeAux resolve once their transaction has committed. load() streams the search's runs in batches (each batch its own transaction,
// so the reader may await between records). `indexedDB` is passed in so a test can give its own.
const DB_NAME = 'mwi-whatif', DB_VERSION = 1, BATCH = 500;

const done = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const committed = (tx) => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error); });

function openWhatIfDb(idb = globalThis.indexedDB, name = DB_NAME) {
    const req = idb.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('runs')) db.createObjectStore('runs');
        if (!db.objectStoreNames.contains('aux')) db.createObjectStore('aux');
    };
    return done(req);
}

// Every key of one search: [search, x] for any string x (an array sorts after every string, so [search, []] bounds them).
const searchRange = (search, after) => after === undefined ? IDBKeyRange.bound([search], [search, []]) : IDBKeyRange.bound(after, [search, []], true);
const runId = (r) => r.key + '#' + r.seed;

// Every search with cache files: { <search id>: [its aux names] }.
async function listSearches({ indexedDB, dbName } = {}) {
    const db = await openWhatIfDb(indexedDB, dbName);
    try {
        const keys = await done(db.transaction('aux').objectStore('aux').getAllKeys());
        const out = {};
        for (const [search, name] of keys) (out[search] ||= []).push(name);
        return out;
    } finally { db.close(); }
}

async function createIdbStore(search, { indexedDB, dbName } = {}) {
    const db = await openWhatIfDb(indexedDB, dbName);
    // Writes the records in one transaction, each only when it has more hours than the stored one.
    async function write(records) {
        const longest = new Map(); // one record per id, the longest (a runs.jsonl may hold an id twice)
        for (const r of records) { const p = longest.get(runId(r)); if (!p || p.hours < r.hours) longest.set(runId(r), r); }
        const tx = db.transaction('runs', 'readwrite'), os = tx.objectStore('runs'), end = committed(tx);
        for (const r of longest.values()) {
            const k = [search, runId(r)], get = os.get(k);
            get.onsuccess = () => { if (!get.result || get.result.hours < r.hours) os.put(r, k); };
        }
        await end;
    }
    return {
        async *load() {
            let after;
            for (;;) {
                const tx = db.transaction('runs'), os = tx.objectStore('runs'), range = searchRange(search, after);
                const [keys, values] = await Promise.all([done(os.getAllKeys(range, BATCH)), done(os.getAll(range, BATCH))]);
                for (const v of values) yield v;
                if (keys.length < BATCH) return;
                after = keys[keys.length - 1];
            }
        },
        put: (record) => write([record]),
        putAll: (records) => write(records),
        async readAux(name) {
            const v = await done(db.transaction('aux').objectStore('aux').get([search, name]));
            return v === undefined ? null : v;
        },
        async writeAux(name, value) {
            const tx = db.transaction('aux', 'readwrite'), end = committed(tx);
            tx.objectStore('aux').put(structuredClone(value), [search, name]);
            await end;
        },
        // The number of runs stored for this search.
        count: () => done(db.transaction('runs').objectStore('runs').count(searchRange(search))),
        // Removes this search's runs and cache files.
        async clear() {
            const tx = db.transaction(['runs', 'aux'], 'readwrite'), end = committed(tx);
            tx.objectStore('runs').delete(searchRange(search));
            tx.objectStore('aux').delete(searchRange(search));
            await end;
        },
        close: () => db.close(),
    };
}


/***/ }),

/***/ "./src/whatif/pageApi.mjs":
/*!********************************!*\
  !*** ./src/whatif/pageApi.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createPageApi: () => (/* binding */ createPageApi)
/* harmony export */ });
/* harmony import */ var _pageSearch_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./pageSearch.mjs */ "./src/whatif/pageSearch.mjs");
// The runner's routes (API in panel.mjs; docs/codebase/whatif-window.md, "The runner's interface") answered by the search in this page (pageSearch.mjs), so
// the window asks both the same way: (url, options) -> { ok, body }, as whatIfRequest in src/main.js reads a runner's answer. A refusal is { ok: false,
// body: { error, ... } } with the fields the runner sends; body.otherTab: another tab of this page runs a search.
// The places routes are the runner's alone. src/main.js loads this module, and with it the search's code, when the What-if window first opens.


const ok = (body) => ({ ok: true, body });
const refused = (body) => ({ ok: false, body });
const answer = (body) => (body.error ? refused(body) : ok(body));

function createPageApi(search = (0,_pageSearch_mjs__WEBPACK_IMPORTED_MODULE_0__.createPageSearch)()) {
    async function route(url, options) {
        const { pathname, searchParams } = new URL(url, 'http://page');
        const [, , kind, id, act] = pathname.split('/'), post = options.method === 'POST', body = () => JSON.parse(options.body ?? 'null');
        if (kind === 'search') {
            if (post && !id) return answer(await search.start(body()));
            if (post && act === 'stop') return answer(await search.stop(id));
            if (post && act === 'done') return answer(await search.done(id, body()?.mode));
            if (!post && id && !act) { const s = await search.status(id, Number(searchParams.get('since')) || 0); return s ? ok(s) : refused({ error: 'no such search' }); }
        }
        if (kind === 'results' && !post) {
            if (!id) return ok(await search.results());
            const r = act ? act === 'rounds' && await search.rounds(id) : await search.result(id);
            return r ? ok(r) : refused({ error: 'no such result' });
        }
        return refused({ error: 'no such endpoint' });
    }
    return {
        request: async (url, options = {}) => { try { return await route(url, options); } catch (e) { return refused({ error: e.message }); } },
        cut: search.cut,
    };
}


/***/ }),

/***/ "./src/whatif/pagePool.mjs":
/*!*********************************!*\
  !*** ./src/whatif/pagePool.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createPagePool: () => (/* binding */ createPagePool)
/* harmony export */ });
// The page's run pool: the search core's `pool` seam (tools/whatif/core.mjs: run(task) resolves with the run's result, or null once drop() or kill()
// ended it; drop(); kill()) on Web Workers (searchWorker.mjs), as tools/whatif/node-shell.mjs createNodePool is on forked processes.
// drop(test) ends the runs asked so far whose task passes `test`, every run with none (a worker running one is terminated, a run still waiting is not
// started), at once; later runs start new workers.
// kill() ends the pool: every worker, and every later run() resolves null. Both go through end(), the one way a run is ended.
// One worker per core (navigator.hardwareConcurrency), no core limit, started on demand. The party's setups and the market table go to each worker once,
// in an init message; a task carries only its ops, seed, checkpoints and options. A run asked while every worker is busy waits for one.
// A worker that errors rejects the run it was doing (the Node pool does the same when a run process exits by itself).
// call(fn, opts) runs one of the sim seam's engine calls in a worker the same way ('probeRun' or 'measureNeed', searchWorker.mjs), so the page's sim
// seam does no simulation on the main thread. drop() leaves calls alone (a stage button ends race runs only); kill() rejects a call in flight with an
// Error whose name is 'stopped' (the core has no null answer for a call).
//   init  { setups, market, rules (the page's Rules setting, 'live' or 'test': a worker reads no localStorage) }
//   opts  { size (default hardwareConcurrency), makeWorker (default: the real worker; a test passes a fake) }
function createPagePool(init, { size = (globalThis.navigator && navigator.hardwareConcurrency) || 4, makeWorker = () => new Worker(new URL(/* worker import */ __webpack_require__.p + __webpack_require__.u("src_combatsimulator_lootPricing_js-src_importGuildBuffs_js-src_typedDropPrices_mjs-src_unitPr-594685"), __webpack_require__.b)) } = {}) {
    const idle = [], all = new Set(), waiting = [];
    let killed = false, nextId = 1;
    function start() {
        const w = makeWorker();
        w.postMessage({ type: 'init', setups: init.setups, market: init.market, rules: init.rules });
        all.add(w);
        return w;
    }
    function dispatch(w, job) {
        const id = nextId++;
        w.onmessage = (e) => {
            if (e.data.id !== id) return;
            w.onmessage = w.onerror = null;
            if (e.data.error !== undefined) { all.delete(w); w.terminate(); job.reject(new Error(e.data.error)); } else { idle.push(w); job.resolve(e.data.result); }
            next();
        };
        w.onerror = (e) => { w.onmessage = w.onerror = null; all.delete(w); w.terminate(); if (killed) job.resolve(null); else job.reject(new Error('worker error: ' + (e && e.message))); next(); };
        job.worker = w;
        w.postMessage({ ...job.msg, id });
    }
    function next() {
        while (!killed && waiting.length) {
            const w = idle.pop() || (all.size < size ? start() : null);
            if (!w) return;
            dispatch(w, waiting.shift());
        }
    }
    const running = new Set();
    // Ends these runs at once: each resolves null; a worker running one is terminated (a new one is started for a later run), a waiting one is dropped.
    function end(jobs) {
        for (const job of jobs) {
            const w = job.worker;
            if (w) { w.onmessage = w.onerror = null; all.delete(w); w.terminate(); }
            const i = waiting.indexOf(job);
            if (i >= 0) waiting.splice(i, 1);
            if (job.call) job.reject(Object.assign(new Error('the search was stopped'), { name: 'stopped' })); else job.resolve(null);
        }
    }
    function ask(msg, call) {
        if (killed) return call ? Promise.reject(Object.assign(new Error('the search was stopped'), { name: 'stopped' })) : Promise.resolve(null);
        return new Promise((resolve, reject) => {
            const job = { msg, call, resolve: (r) => { running.delete(job); resolve(r); }, reject: (e) => { running.delete(job); reject(e); } };
            running.add(job);
            waiting.push(job);
            next();
        });
    }
    return {
        run: (task) => ask({ type: 'task', task }, false),
        call: (fn, opts) => ask({ type: 'call', fn, opts }, true),
        drop(test = () => true) { end([...running].filter((j) => !j.call && test(j.msg.task))); },
        kill() {
            killed = true;
            end([...running]);
            for (const w of all) { w.onmessage = w.onerror = null; w.terminate(); }
            all.clear(); idle.length = 0;
        },
        size: () => all.size,
    };
}


/***/ }),

/***/ "./src/whatif/pageSearch.mjs":
/*!***********************************!*\
  !*** ./src/whatif/pageSearch.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createPageSearch: () => (/* binding */ createPageSearch),
/* harmony export */   pageSettings: () => (/* binding */ pageSettings)
/* harmony export */ });
/* harmony import */ var _tools_whatif_core_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../tools/whatif/core.mjs */ "./tools/whatif/core.mjs");
/* harmony import */ var _tools_whatif_options_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../tools/whatif/options.mjs */ "./tools/whatif/options.mjs");
/* harmony import */ var _tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../../tools/whatif/engine-pure.mjs */ "./tools/whatif/engine-pure.mjs");
/* harmony import */ var _marketplace_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../marketplace.mjs */ "./src/marketplace.mjs");
/* harmony import */ var _combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../combatsimulator/dataSet.js */ "./src/combatsimulator/dataSet.js");
/* harmony import */ var _combatsimulator_rulesSetting_mjs__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ../combatsimulator/rulesSetting.mjs */ "./src/combatsimulator/rulesSetting.mjs");
/* harmony import */ var _sha1_mjs__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ./sha1.mjs */ "./src/whatif/sha1.mjs");
/* harmony import */ var _request_mjs__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ./request.mjs */ "./src/whatif/request.mjs");
/* harmony import */ var _pagePool_mjs__WEBPACK_IMPORTED_MODULE_8__ = __webpack_require__(/*! ./pagePool.mjs */ "./src/whatif/pagePool.mjs");
/* harmony import */ var _idbStore_mjs__WEBPACK_IMPORTED_MODULE_9__ = __webpack_require__(/*! ./idbStore.mjs */ "./src/whatif/idbStore.mjs");
/* harmony import */ var _runsJsonl_mjs__WEBPACK_IMPORTED_MODULE_10__ = __webpack_require__(/*! ./runsJsonl.mjs */ "./src/whatif/runsJsonl.mjs");
// The what-if search run in the page: the runner's interface (docs/codebase/whatif-window.md, "The runner's interface") as functions, with the
// same answers, so the window's code (renderProgress, renderResult, its polling) reads them as it reads the runner's. pageApi.mjs gives them the runner's routes.
// The search is the same core (tools/whatif/core.mjs main) on the page's seams:
//   data   the request itself (setups, options.marketplace, export, triggerCands), as the runner's optimizer reads them from the files it writes
//   store  IndexedDB under the search's id (idbStore.mjs): its runs, and the runner folder's small files (request.json, progress.json, partial.json,
//          result.json, result.md, need.json, probe.json, presses.json), its finished rounds (rounds.json) and its mark while it runs (running.json)
//   pool   Web Workers (pagePool.mjs), one per core; Stop terminates them
//   sim    probeRun and measureNeed in a worker (pool.call), buildDtos on the main thread (it runs no simulation)
//   hash   the page's sha1 (sha1.mjs)
//   sink   kept in memory for status(), and the reports written to the store as the runner writes them to the search's folder
// The search's id is the runner's (request.mjs searchIdWith with the same sha1 hex and the simulation's version), so the same request starts the same search: Start on a stopped
// one resumes it from its stored runs, as does stop() on it (the window's Resume). One search runs at a time, over every tab of the page (a Web Lock,
// which the browser frees when a tab closes). A tab that closes or reloads runs no code of ours, so the report and the rounds are stored while the search
// goes, every SAVE_MS, and running.json stays true: cut() finds that search again.
//   start(body)            { id } | { error, id, running } (one running already) | { error, otherTab } (in another tab) | { error }
//   status(id, since)      { state, progress, request, error?, result?, partial?, partialVersion?, round?, roundVersion?, rounds? } | null
//   stop(id)               { id, stopping: true } | { id, resumed: true } | { error, state }; on a stopped search, or one that failed, it resumes it: another id
//                          when the page's simulation changed since (the request starts afresh, the old search keeps its report)
//   done(id, mode)         { id, done: mode } | { error, ... }: the stage buttons, 'accept' or 'skip'
//   results()              [{ id, finished, goal, players, stopped? }] newest first;  result(id): its result, or a stopped one's partial | null
//   rounds(id)             its finished round records, in order (a resumed search's hold the replayed ones after the first run's, as the runner's file)
//   cut()                  the id of the newest search a closed or reloaded page cut off, not resumed since | null
//   exportRuns(id) / importRuns(id, text)   the search's runs as runs.jsonl text, and back (runsJsonl.mjs)
// opts: { indexedDB, dbName, size (workers, default navigator.hardwareConcurrency), makeWorker } (a test passes its own).












// The price snapshot's name in the run keys and in the tasks' options: the page has no file, so the key names the snapshot by its content.
const pricesKeyOf = (marketplace) => 'snapshot:' + (0,_sha1_mjs__WEBPACK_IMPORTED_MODULE_6__.sha1)(JSON.stringify(marketplace)).slice(0, 12);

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
function pageSettings(body, jobs, simVersion = "4ded83f4fa9a") {
    (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.checkRequest)(body);
    const market = body.options?.marketplace;
    if (body.options?.prices != null) throw new Error('options.prices: the page search takes options.marketplace');
    if (!(0,_marketplace_mjs__WEBPACK_IMPORTED_MODULE_3__.isMarketplace)(market)) throw new Error('options.marketplace: the marketplace.json body, { marketData, timestamp }');
    // The maps on the page hold one rules set: a search stored under the other one needs the page's Rules switch first.
    if ((0,_combatsimulator_rulesSetting_mjs__WEBPACK_IMPORTED_MODULE_5__.normalizeRules)(body.options?.rules ?? body.rules) !== (0,_combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_4__.currentRules)()) throw new Error(`rules: this search is for the ${(0,_combatsimulator_rulesSetting_mjs__WEBPACK_IMPORTED_MODULE_5__.normalizeRules)(body.options?.rules ?? body.rules)} server, the page is on ${(0,_combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_4__.currentRules)()}`);
    const argv = [...(0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.budgetArgs)(body), ...(0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.flagArgs)(body)];
    return {
        settings: { flags: (0,_tools_whatif_options_mjs__WEBPACK_IMPORTED_MODULE_1__.parseFlags)(argv), argsText: argv.join(' '), jobs, setupsDir: undefined, pricesFile: 'marketplace.json', pricesKey: pricesKeyOf(market), simVersion },
        data: { setups: body.setups, market: market.marketData, pricesTimestamp: market.timestamp, exportData: body.export ?? null, userTrig: body.triggerCands ?? body['trigger-cands'] ?? {} },
    };
}

function createPageSearch(opts = {}) {
    const size = opts.size || (globalThis.navigator && navigator.hardwareConcurrency) || 4;
    const idb = { indexedDB: opts.indexedDB, dbName: opts.dbName };
    const searches = new Map(); // id -> { state, progress, error, partial, partialVersion, round, roundVersion, result, stop, pool, ended }
    const stores = new Map(); // id -> Promise of its store
    const lockName = LOCK + ':' + (opts.dbName ?? '');
    let running = null, starting = false, seq = 0; // seq: one counter for the partial and round versions, as the runner's
    const storeOf = (id) => { if (!stores.has(id)) stores.set(id, (0,_idbStore_mjs__WEBPACK_IMPORTED_MODULE_9__.createIdbStore)(id, idb)); return stores.get(id); };
    const idOf = (body) => (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.searchIdWith)(_sha1_mjs__WEBPACK_IMPORTED_MODULE_6__.sha1, body, "4ded83f4fa9a");

    async function launch(id, body, free) {
        const store = await storeOf(id), hasPartial = (await store.readAux('partial.json')) !== null;
        const rounds = (await store.readAux('rounds.json')) ?? []; // what the runs before this one stored
        const { settings, data } = pageSettings(body, size);
        const pool = (0,_pagePool_mjs__WEBPACK_IMPORTED_MODULE_8__.createPagePool)({ setups: data.setups, market: data.market, rules: (0,_combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_4__.currentRules)() }, { size, ...(opts.makeWorker ? { makeWorker: opts.makeWorker } : {}) });
        const breather = createPageBreather(), stop = { requested: false, done: false, breathe: breather.breathe }, writes = [];
        const write = (name, value) => { writes.push(store.writeAux(name, value)); };
        const s = { state: 'running', progress: { stage: 'start', candidatesLeft: null, runsDone: 0, runsPlanned: 0, secondsPerRun: null, etaSeconds: null }, error: null, request: (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.requestShown)(body), rounds: [], stop, pool };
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
        const sim = { probeRun: call('probeRun'), measureNeed: call('measureNeed'), buildDtos: (setups, o) => (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.buildDtos)(setups, o) };
        const seams = { data, store: watched, pool, sink, stop, hash: _sha1_mjs__WEBPACK_IMPORTED_MODULE_6__.sha1, sim };
        write('running.json', true);
        write('saved.json', new Date().toISOString());
        // The runner's exit codes, here: done (result written), stopped (Stop, or --max-minutes), error (the core threw; a call the Stop ended counts as stopped).
        s.ended = (0,_tools_whatif_core_mjs__WEBPACK_IMPORTED_MODULE_0__.main)(settings, seams).then(
            (outcome) => ({ state: outcome.stopped ? 'stopped' : 'done' }),
            (err) => (stop.requested ? { state: 'stopped' } : { state: 'error', error: String(err && err.message || err) }),
        ).then(async (end) => {
            pool.kill();
            breather.close();
            flush();
            write('running.json', false);
            await Promise.allSettled(writes);
            free();
            Object.assign(s, end);
            if (running === id) running = null;
        });
    }

    async function status(id, since = 0) {
        const s = searches.get(id), store = await storeOf(id), body = s?.request ? null : await store.readAux('request.json');
        const request = s?.request ?? (body && (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.requestShown)(body)), st = await statusOf(s, store, since);
        return st && request ? { ...st, request } : st;
    }
    async function statusOf(s, store, since) {
        const progress = s?.progress ?? (await store.readAux('progress.json'));
        const newer = (s?.rounds ?? []).filter((x) => x.v > since).map((x) => x.r);
        if (s?.state === 'running') return { state: 'running', progress, ...(s.partial && s.partialVersion > since ? { partial: s.partial, partialVersion: s.partialVersion } : {}), ...(s.round && s.roundVersion > since ? { round: s.round, roundVersion: s.roundVersion } : {}), ...(newer.length ? { rounds: newer } : {}) };
        const result = s?.result ?? (await store.readAux('result.json'));
        if (result) return { state: 'done', progress, result };
        if (s?.state === 'error') return { state: 'error', progress, error: s.error };
        if (await store.readAux('request.json')) return { state: 'stopped', progress };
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
        } catch (e) { if (!running) free?.(); return { error: e.message }; } finally { starting = false; }
    }

    async function stop(id) {
        const s = searches.get(id);
        if ((!s || s.state !== 'running') && ['stopped', 'error'].includes((await status(id))?.state)) {
            const store = await storeOf(id), r = await start(await store.readAux('request.json'));
            if (r.error) return r;
            if (r.id !== id) await store.writeAux('running.json', false); // the old one is not cut any more (cut() below)
            return { id: r.id, resumed: true };
        }
        if (!s || s.state !== 'running') return { error: 'not running', state: (await status(id))?.state ?? null };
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
        const all = await (0,_idbStore_mjs__WEBPACK_IMPORTED_MODULE_9__.listSearches)(idb), out = [], elsewhere = !running && await lockHeld(lockName); // a search another tab runs is left out, as this tab's own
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
        return body ? { ...r, request: (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.requestShown)(body) } : r;
    }

    const rounds = async (id) => (await (await storeOf(id)).readAux('rounds.json')) ?? [];

    async function cut() {
        if (running || starting || await lockHeld(lockName)) return null;
        let newest = null;
        for (const [id, names] of Object.entries(await (0,_idbStore_mjs__WEBPACK_IMPORTED_MODULE_9__.listSearches)(idb))) {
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
        exportRuns: async (id) => (0,_runsJsonl_mjs__WEBPACK_IMPORTED_MODULE_10__.exportRuns)(await storeOf(id)),
        importRuns: async (id, text) => (0,_runsJsonl_mjs__WEBPACK_IMPORTED_MODULE_10__.importRuns)(await storeOf(id), text),
        // Resolves once the running search (if any) has ended and its reports are stored (a test waits on it).
        settled: async () => { for (const s of searches.values()) await s.ended; },
        idOf,
    };
}


/***/ }),

/***/ "./src/whatif/request.mjs":
/*!********************************!*\
  !*** ./src/whatif/request.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   PASS: () => (/* binding */ PASS),
/* harmony export */   SAFE_NAME: () => (/* binding */ SAFE_NAME),
/* harmony export */   budgetArgs: () => (/* binding */ budgetArgs),
/* harmony export */   checkRequest: () => (/* binding */ checkRequest),
/* harmony export */   checkSetups: () => (/* binding */ checkSetups),
/* harmony export */   flagArgs: () => (/* binding */ flagArgs),
/* harmony export */   requestShown: () => (/* binding */ requestShown),
/* harmony export */   searchIdWith: () => (/* binding */ searchIdWith),
/* harmony export */   searchText: () => (/* binding */ searchText)
/* harmony export */ });
// The what-if window's search request (docs/codebase/whatif-window.md, POST /api/search) read as the optimizer's flags: the one reading, used by the
// runner (tools/whatif/runner/server.mjs buildArgs, which adds the files it writes) and by the page's own search (src/whatif/pageSearch.mjs).
// Pure: no I/O, no node: module. Throws on a malformed request.

// The optimizer's flags a request may set (camelCase or dashed). --out, --setups, --export and --prices are set by the shell itself;
// --cache-from is not offered (it reads arbitrary files).
// The rounds options (unit-hours ... confirm-seeds, confirm-hours) are the search's named options; `stages` and `keep` are still accepted and ignored by the search.
const PASS = ['unit-hours', 'first-seeds', 'round-seeds', 'leaders', 'pause-mult', 'coverage', 'reading-step', 'reading-min', 'lock-rule', 'max-rounds', 'confirm-seeds', 'confirm-hours', 'players', 'levers', 'goal', 'stages', 'keep', 'error', 'base-mult', 'z', 'max-up', 'swaps', 'swap-levels', 'sell-down', 'slots', 'only-candidates', 'max-steps', 'max-payback', 'min-gain-pct', 'jobs', 'max-minutes', 'confirm-seed-offset', 'skill-up', 'skill-left', 'charms', 'house-rooms', 'house-up', 'ability-steps', 'book-levels', 'shrine-cap', 'shrine-steps', 'probe', 'trigger-owners', 'trigger-fixed', 'budget', 'comdrop', 'comexp', 'moopass', 'cowbells', 'tier', 'zone', 'rules'];
const dashed = (k) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
const RESERVED = new Set(['synthetic', 'setups', 'options', 'budgets', 'export', 'prices', 'marketplace', 'triggerCands', 'trigger-cands']);
const SAFE_NAME = /^[^\\/:*?"<>|\r\n]+$/;

const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
// The text a search's id is the sha1 of (its first 12 hex digits). The foods and drinks levers used to be one lever, `consumables`: a request that
// ticks both hashes in that old form, so a rerun with both ticked finds the old search's folder, runs and result. Foods alone or drinks alone is its own search.
const oldLevers = (levers) => { const i = levers.indexOf('foods'); return i < 0 || !levers.includes('drinks') ? levers : levers.flatMap((l, j) => (j === i ? ['consumables'] : l === 'drinks' ? [] : [l])); };
const searchText = (body) => JSON.stringify(canonical(Array.isArray(body?.levers) ? { ...body, levers: oldLevers(body.levers) } : body));
// `version`: the simulation's (tools/whatif/simversion.cjs), so a search made with another version is never resumed or answered as this one's; null (a synthetic scenario) adds nothing.
const searchIdWith = (sha1, body, version = null) => sha1(searchText(body) + (version ?? '')).slice(0, 12);

// The settings of a request the window's summary bar shows (goal, zone and tier, budgets, payback limit, levers): its own fields, never the setups,
// prices or exports. The status of a search and a saved report served by /api/results/<id> carry it as `request` (from the search's stored request, on the runner and in the page alike).
// simulatedOnly: the party's players the search was told not to search, only when there are any.
const simulatedOnlyOf = (body) => (Array.isArray(body?.players) && Array.isArray(body?.setups) ? body.setups.map((s) => s?.name).filter((n) => !body.players.includes(n)) : []);
const requestShown = (body) => ({ goal: body?.goal ?? null, zone: body?.options?.zone ?? null, tier: body?.options?.tier ?? null, budgets: body?.budgets ?? {}, players: body?.players ?? Object.keys(body?.budgets ?? {}), levers: body?.levers ?? [], maxPayback: body?.maxPayback ?? null, ...(simulatedOnlyOf(body).length ? { simulatedOnly: simulatedOnlyOf(body) } : {}) });

// The check on a party's setups (a search's, and a run of places').
function checkSetups(setups) {
    if (!Array.isArray(setups) || !setups.length || setups.some((s) => !s || typeof s.name !== 'string' || !SAFE_NAME.test(s.name) || !s.player)) throw new Error('setups: a list of setups, each with a name and a player');
}

// The checks on the request's own parts: the body, its setups, its export.
function checkRequest(body) {
    if (!body || typeof body !== 'object') throw new Error('body must be a JSON object');
    checkSetups(body.setups);
    // export: the old single character export (an object with its `name`) or a map { "<player name>": that player's export }.
    if (body.export != null && (typeof body.export !== 'object' || Array.isArray(body.export))) throw new Error('export: a character export object, or { "<player name>": <export> }');
}

// --budgets from the request's budgets map ([] for none).
function budgetArgs(body) {
    if (body.budgets == null) return [];
    if (typeof body.budgets !== 'object') throw new Error('budgets: { "<player>": <coin> }');
    const list = Object.entries(body.budgets).map(([p, v]) => { if (!SAFE_NAME.test(p) || p.includes(',') || p.includes('=') || !(Number(v) >= 0)) throw new Error(`budgets: bad entry ${p}`); return `${p}=${Number(v)}`; });
    return list.length ? ['--budgets', list.join(',')] : [];
}

// --players (every setup's name, when the request names none) and every other flag of the request (and of its options) by its PASS name.
function flagArgs(body) {
    const args = [];
    if (body.players == null) args.push('--players', body.setups.map((s) => s.name).join(','));
    for (const [k, v] of Object.entries({ ...(body.options || {}), ...body })) {
        if (RESERVED.has(k) || v == null) continue;
        const name = dashed(k);
        if (!PASS.includes(name)) throw new Error(`unknown option ${k}`);
        if (v === false) { args.push('--no-' + name); continue; }
        if (v === true) { args.push('--' + name); continue; }
        // An object (shrineCap's per-shrine levels, { tempo: 5 }) goes as key=value pairs.
        const text = Array.isArray(v) ? v.join(',') : typeof v === 'object' ? Object.entries(v).map(([a, b]) => `${a}=${b}`).join(',') : String(v);
        if (text.startsWith('--') || /[\r\n]/.test(text)) throw new Error(`option ${k}: bad value`);
        args.push('--' + name, text);
    }
    return args;
}


/***/ }),

/***/ "./src/whatif/runsJsonl.mjs":
/*!**********************************!*\
  !*** ./src/whatif/runsJsonl.mjs ***!
  \**********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   exportRuns: () => (/* binding */ exportRuns),
/* harmony export */   importRuns: () => (/* binding */ importRuns),
/* harmony export */   jsonlLine: () => (/* binding */ jsonlLine),
/* harmony export */   readJsonl: () => (/* binding */ readJsonl)
/* harmony export */ });
// The runs.jsonl line format: one run record per line, JSON. The page exports and imports its IndexedDB store's
// runs with it, so a page search's runs open in the runner and back; the runner's own files are read and written by tools/whatif/files.mjs (a cut line costs that line only).
// Pure: no I/O of its own.

// One record as its line.
const jsonlLine = (record) => JSON.stringify(record) + '\n';

// Every record of a runs.jsonl text, in its order (blank lines skipped).
function* readJsonl(text) {
    for (const l of text.split('\n')) if (l.trim()) yield JSON.parse(l);
}

// A store seam's runs as runs.jsonl text (load() as the core reads it: a plain or an async iterable).
async function exportRuns(store) {
    let text = '';
    for await (const r of store.load()) text += jsonlLine(r);
    return text;
}

// A runs.jsonl text into a store seam; resolves with the number of records read once all are written (putAll when the store has it: one write).
async function importRuns(store, text) {
    const records = [...readJsonl(text)];
    if (store.putAll) await store.putAll(records);
    else for (const r of records) await store.put(r);
    return records.length;
}


/***/ }),

/***/ "./src/whatif/sha1.mjs":
/*!*****************************!*\
  !*** ./src/whatif/sha1.mjs ***!
  \*****************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   sha1: () => (/* binding */ sha1)
/* harmony export */ });
// SHA-1 of a text as lowercase hex, synchronous, for the page (crypto.subtle is async and the search core's `hash` seam is synchronous: the
// run keys, core.mjs keyOf). Same result as node:crypto createHash('sha1').update(text).digest('hex'): the text is read as UTF-8 (a lone
// surrogate becomes U+FFFD in both). No node: module; tools/test/whatif-sha1.mjs checks it against node:crypto.
function sha1(text) {
    const bytes = new TextEncoder().encode(String(text));
    const n = bytes.length;
    const total = Math.ceil((n + 9) / 64) * 64;
    const buf = new Uint8Array(total);
    buf.set(bytes);
    buf[n] = 0x80;
    const view = new DataView(buf.buffer);
    view.setUint32(total - 8, Math.floor((n * 8) / 4294967296));
    view.setUint32(total - 4, (n * 8) >>> 0);
    let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
    const w = new Int32Array(80);
    for (let off = 0; off < total; off += 64) {
        for (let i = 0; i < 16; i++) w[i] = view.getInt32(off + i * 4);
        for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
        let a = h0, b = h1, c = h2, d = h3, e = h4;
        for (let i = 0; i < 80; i++) {
            let f, k;
            if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
            else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
            else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
            else { f = b ^ c ^ d; k = 0xca62c1d6; }
            const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) | 0;
            e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
        }
        h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
    }
    return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}


/***/ }),

/***/ "./tools/calibration/default-player.mjs":
/*!**********************************************!*\
  !*** ./tools/calibration/default-player.mjs ***!
  \**********************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   defaultPlayer: () => (/* binding */ defaultPlayer)
/* harmony export */ });
// The default player of every tool: the party's first name (party.txt's first line, else the first setup by name). Pure (no file reads), so the page
// search bundles it; party.mjs gives it the names from the setups folder.
function defaultPlayer(names) {
    if (!names.length) throw new Error('no party: copy the setups into docs/ground-truth/setups (party.txt lists the names), or name the player');
    return names[0];
}


/***/ }),

/***/ "./tools/whatif/alternatives.mjs":
/*!***************************************!*\
  !*** ./tools/whatif/alternatives.mjs ***!
  \***************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   GROUP_PAID: () => (/* binding */ GROUP_PAID),
/* harmony export */   hideAlternatives: () => (/* binding */ hideAlternatives),
/* harmony export */   hideSettingAlternatives: () => (/* binding */ hideSettingAlternatives),
/* harmony export */   opTarget: () => (/* binding */ opTarget),
/* harmony export */   settingKey: () => (/* binding */ settingKey)
/* harmony export */ });
/* harmony import */ var _buyer_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./buyer.mjs */ "./tools/whatif/buyer.mjs");
// One row per setting. Two rows of a search's result that change the same setting (a trigger's value 4550 and its value 6400; two
// ability orders of one player) are alternatives: only one can be taken, so the report shows one and the others get a hidden flag
// (they stay in the result file). The row kept is the first in the search's own order (rankAcceptedFirst: accepted rows first, then
// rankEst). One function does it for every kind of row; the foods (foodfill.mjs hideFoodRows) are one case of it, keyed by player.


// The one switch for the paid changes. true (the owner's ruling): paid alternatives of one setting (equipment +5 and +6 of one slot, a house
// room +1 and +2) are grouped like the free ones, the best-ranked row (gain per price, rankEst) shows. false: a paid row (cost above 0) is
// never grouped.
const GROUP_PAID = true;

// What one op changes (the setting it names, with its player). The slot ops (enhance, equip, unequip) share one kind: they all set what
// sits in that slot. The others keep their own kind.
function opTarget(op) {
    const p = op.player;
    switch (op.op) {
        case 'enhance': case 'equip': case 'unequip': return `${p}|slot|${op.slot}`;
        case 'trigger': return `${p}|trigger|${op.hrid}`;
        case 'house': return `${p}|house|${op.room}`;
        case 'ability': return `${p}|ability|${op.replace ?? op.index}`;
        case 'abilityLevel': return `${p}|abilityLevel|${op.replace ?? op.index}`;
        case 'abilityOrder': return `${p}|abilityOrder`;
        case 'level': return `${p}|level|${op.skill}`;
        case 'food': return `${p}|food|${op.replace ?? op.index}`;
        case 'drink': return `${p}|drink|${op.replace ?? op.index}`;
        default: return `${p}|${op.op}|${JSON.stringify(Object.fromEntries(Object.entries(op).filter(([k]) => !['op', 'player', 'delta', 'level', 'item', 'ability', 'order', 'triggers'].includes(k))))}`;
    }
}

// The setting of a candidate: all its ops' targets together (sorted, joined); null for a candidate with no ops.
const settingKey = (ops) => (ops?.length ? [...new Set(ops.map(opTarget))].sort().join(' + ') : null);

const rowEst = (r) => ({ score: r.score, net: r.buyerNet, gain: r.gain });

// Marks the rows that lose to another row with the same key: `keyOf(row)` is the group (null = not grouped), `estOf(row)` the row's
// { score, net, gain } for the order (default: the row's own figures), `flag` the field set to true on a hidden row. Mutates the rows.
function hideAlternatives(rows, { keyOf, estOf = rowEst, flag = 'hiddenAlt' }) {
    const groups = new Map();
    for (const r of rows) {
        const k = keyOf(r);
        if (k == null) continue;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(r);
    }
    for (const mine of groups.values()) {
        if (mine.length < 2) continue;
        const best = [...mine].sort((a, b) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_0__.rankAcceptedFirst)({ ...estOf(a), accepted: a.accepted }, { ...estOf(b), accepted: b.accepted }))[0];
        for (const r of mine) if (r !== best) r[flag] = true;
    }
}

// The rows of Each change alone: one per setting (paid rows too while GROUP_PAID).
const hideSettingAlternatives = (rows, estOf) => hideAlternatives(rows, { keyOf: (r) => (r.hiddenFood || (r.cost > 0 && !GROUP_PAID) ? null : settingKey(r.ops)), estOf });


/***/ }),

/***/ "./tools/whatif/bestinslot.mjs":
/*!*************************************!*\
  !*** ./tools/whatif/bestinslot.mjs ***!
  \*************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   DROP_STATS: () => (/* binding */ DROP_STATS),
/* harmony export */   RULE_FREE_SLOTS: () => (/* binding */ RULE_FREE_SLOTS),
/* harmony export */   bestInSlot: () => (/* binding */ bestInSlot),
/* harmony export */   enhanceBar: () => (/* binding */ enhanceBar)
/* harmony export */ });
// Best in slot, for the enhancement levers: an enhancement step on a worn item that is not best in slot is never offered, whatever the price or the
// character's level (the item would be replaced anyway). The rule bars only enhancing the worn item, never buying a different one.
// An item is not best in slot when each of its skills (`levelRequirements`) is needed by some item of the same slot (`equipmentDetail.type`, main
// hand and two hand counting as one weapon slot) with a strictly higher required level (a tie counts as best), unless it has more of one of the
// drop stats below than every one of those higher items at the top level (the best in slot). `levelRequirements`, not `itemLevel`: a refined item requires more than its base item.

const DROP_STATS = ['combatDropRate', 'combatDropQuantity', 'combatRareFind'];
// The slots the rule leaves out: their enhancement steps are offered whatever the item.
const RULE_FREE_SLOTS = new Set(['neck', 'ring', 'earrings', 'charm', 'trinket', 'back']);

const skillsOf = (d) => (d.levelRequirements || []).map((r) => r.skillHrid);
// Main hand and two hand are one weapon slot: either replaces the other.
const slotOf = (d) => (d.type === '/equipment_types/two_hand' ? '/equipment_types/main_hand' : d.type);
const levelOf = (d) => Math.max(0, ...(d.levelRequirements || []).map((r) => r.level));

// { best: true } or { best: false, by: <hrid of an item at the top level> }. items: the item map (hrid -> item detail). Pure.
function bestInSlot(item, items) {
    const d = item.equipmentDetail, mine = levelOf(d);
    // The higher items: same slot, a strictly higher required level, and needing at least one of this item's skills.
    const higher = Object.values(items).filter((x) => x.equipmentDetail && slotOf(x.equipmentDetail) === slotOf(d) && levelOf(x.equipmentDetail) > mine
        && skillsOf(x.equipmentDetail).some((s) => skillsOf(d).includes(s)));
    if (!skillsOf(d).every((s) => higher.some((x) => skillsOf(x.equipmentDetail).includes(s)))) return { best: true };
    const stat = (x, k) => x.equipmentDetail.combatStats?.[k] ?? 0;
    const top = Math.max(...higher.map((x) => levelOf(x.equipmentDetail))), tops = higher.filter((x) => levelOf(x.equipmentDetail) === top);
    if (DROP_STATS.some((k) => tops.every((t) => stat(item, k) > stat(t, k)))) return { best: true };
    return { best: false, by: tops[0].hrid };
}

// The reason an enhancement step on this worn item is not offered, or null when it is.
function enhanceBar(item, items) {
    if (!item?.equipmentDetail) return null;
    if (RULE_FREE_SLOTS.has(item.equipmentDetail.type.split('/').pop())) return null;
    const r = bestInSlot(item, items);
    return r.best ? null : `not best in slot: ${items[r.by].name} requires a higher level`;
}


/***/ }),

/***/ "./tools/whatif/books.mjs":
/*!********************************!*\
  !*** ./tools/whatif/books.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   BOOKS_FIRST_HOURS: () => (/* binding */ BOOKS_FIRST_HOURS),
/* harmony export */   bookSlotNow: () => (/* binding */ bookSlotNow),
/* harmony export */   booksForPlayer: () => (/* binding */ booksForPlayer)
/* harmony export */ });
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _ladder_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./ladder.mjs */ "./tools/whatif/ladder.mjs");
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./stylefit.mjs */ "./tools/whatif/stylefit.mjs");
// The books stage of the what-if search: ability books on the abilities held now, and switches to a not-learned ability, each judged
// alone against one start (the baseline after foods and drinks) by the measuring loop (ladder.mjs) and the break-even rule (payback.mjs);
// no pick check, no "too small to matter" rule (the loop is the one judge of these rows). Design: docs/proposals/break-even-payback.md
// in the project's records, sections 2, 3 and 9.1; docs/codebase/payback.md.
//
// One player at a time; the held abilities first (a switch gives up the held ability of its slot, whose gain per level it needs), then
// the switches. Every state runs on the pick check's seeds (one block at a time up to the ceiling), so the loop's differences are paired.
// The rows carry no figure of their own: the payback is payback() of the change at the recommended level, at the centre gain per level.



 // the game maps of the set the rules setting picks

const abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_3__.gameMap)('abilityDetailMap'), itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_3__.gameMap)('itemDetailMap');

// The first block's hours per seed (--books-first-hours), a quarter of the pick check's: on the measured noise by run length it cut the stage's core-hours by more than half against 300 h, with the same recommendations; shorter blocks saved little more for more states per row.
const BOOKS_FIRST_HOURS = 75;

const short = (h) => String(h).split('/').pop();
const meetsReq = (setup, req = []) => req.every((r) => (setup.player[short(r.skillHrid) + 'Level'] ?? 0) >= r.level);

// The XP a day of an ability from its casts a day, or null when the casts are not known (a run recorded before the count existed): an
// unknown count is never read as zero (casting would then never raise the ability, and every lead would look longer than it is).
const perDayOf = (uses, hrid) => (uses && Number.isFinite(uses[hrid]) ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.abilityClock)(0, uses[hrid]).perDay : null);

// opts:
// - player, setup (the player's setup at the start), learned (the exporter's learnedAbilities, or null: switches need it; a held ability
//   without it takes the start of its level as its XP, and its cost is an upper bound)
// - buy(itemHrid): the unit price, or a non-finite number when nothing sells it
// - limit: the Payback limit in days (0 or none: the horizon, HORIZON_DAYS)
// - measure(ops, k, h): a Promise of { samples: { seed: gain per day }, uses } for the state "start + ops" on the first k pick-check seeds
//   of h hours
//   (samples: the buyer's net of the state against the start, per seed; uses: the player's casts a day per ability hrid in that state,
//   null when a run lacks them), or null when a stop ended the runs. ops: [] reads the start itself (samples all 0).
// - firstHours, fullHours: the hours of the first block and of the pick check (ladder.mjs precisions)
// - switches: build the switch rows too (false: the books on held abilities only)
// Returns null on a stop, else { rows, apart }: rows (each judged by the loop) and apart (not judged, with the reason).
// Where a row's change goes in the plan's setup as it is now (`abilities`: the player's list): the place of the ability the row was measured on (a held
// ability's levels: that ability; a switch: the one it replaces), which a reorder may have moved. A switch into an empty slot: that slot while it is
// empty. null: a step of the plan took that ability out, or filled that slot, so the row no longer applies.
function bookSlotNow(row, abilities) {
    const on = row.kind === 'switch' ? row.was?.ability : row.ability;
    if (!on) return abilities?.[row.slot]?.abilityHrid ? null : row.slot;
    const i = (abilities || []).findIndex((a) => a?.abilityHrid === on);
    return i < 0 ? null : i;
}

async function booksForPlayer({ player, setup, learned, buy, limit, measure, firstHours, fullHours, switches = true }) {
    const schedule = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.precisions)({ firstHours, fullHours });
    const lim = limit > 0 ? limit : _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.HORIZON_DAYS, rows = [], apart = [], held = {};
    const start = await measure([], schedule[0].k, schedule[0].h);
    if (start === null) return null;
    const usesNow = start.uses;
    const toLadder = (samplesOf) => async (levels, k, h) => {
        const s = await samplesOf(levels, k, h);
        if (s === null) return null;
        const v = Object.values(s.samples), m = v.reduce((a, x) => a + x, 0) / v.length, sd = Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1));
        return { levels, gain: m, se: sd / Math.sqrt(v.length), samples: s.samples, uses: s.uses };
    };
    const rowOf = (base, r, from, changeAtCentre) => {
        const to = from + r.levels, at = r.levels > 0 || base.kind === 'switch' && r.levels >= 0 ? changeAtCentre(to) : null;
        return {
            ...base, from, to, upTo: from + r.upTo, measuredTo: from + r.measuredTo,
            cost: at ? at.cost : 0, payback: at ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.payback)(at, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP }) : null,
            perLevel: r.perLevel, perLevelSe: r.perLevelSe, perLevelLow: r.perLevelLow, perLevelHigh: r.perLevelHigh, mark: r.mark,
            knee: r.knee ? { from: from + r.knee.from, to: from + r.knee.to } : null, seeds: r.seeds, states: r.runs.length,
        };
    };

    // ---- The abilities held now ----
    for (const [i, a] of (setup.abilities || []).entries()) {
        if (!a?.abilityHrid) continue;
        const ability = a.abilityHrid, L0 = Number(a.level), book = _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.BOOK_OF[ability], base = { kind: 'abilityLevel', player, slot: i, ability };
        if (!(L0 < _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.MAX_LEVEL)) continue;
        if (!book) { apart.push({ ...base, from: L0, note: 'no ability book' }); continue; }
        const unit = buy(book.hrid);
        if (!Number.isFinite(unit)) { apart.push({ ...base, from: L0, note: `no seller: ${short(book.hrid)}` }); continue; }
        const perDay = perDayOf(usesNow, ability);
        if (perDay === null) { apart.push({ ...base, from: L0, note: 'casts a day unknown (runs recorded before the count existed): start a new search' }); continue; }
        const ex = learned?.find((l) => l.abilityHrid === ability && Number(l.level) === L0), xpNow = ex ? Number(ex.experience) : (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.xpAt)(L0);
        const bookXp = book.abilityBookDetail.experienceGain, nBooks = (L) => (L > L0 ? (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.booksNeeded)(xpNow, L, bookXp) : 0);
        const shape = { xpNow, perDay, costAt: (L) => unit * nBooks(L), xpAfter: (L) => xpNow + nBooks(L) * bookXp };
        const changeAt = (p, knee) => (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.booksChangeAt)({ ...shape, perLevel: p, knee: knee == null ? undefined : L0 + knee });
        const stopAt = (p, knee) => (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.stopOf)({ from: L0, changeAt: changeAt(p, knee), limit: lim, table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP }).level - L0;
        const ops = (levels) => [{ op: 'abilityLevel', player, index: i, delta: levels }];
        const r = await (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.measureLadder)({ room: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.MAX_LEVEL - L0, measure: toLadder((levels, k, h) => measure(ops(levels), k, h)), stopAt, schedule });
        if (r === null) return null;
        held[i] = { ability, xp: xpNow, perDay, perLevel: r.perLevel, knee: r.knee ? L0 + r.knee.from : undefined };
        // ops, gain: the change at the recommended level (what the plan buys when the row is taken) and its gain a day on the day bought.
        rows.push({ ...rowOf(base, r, L0, (to) => changeAt(r.perLevel, r.knee?.from)(to)), books: nBooks(L0 + r.levels), ...(ex ? {} : { costBound: 'upper' }),
            ops: r.levels > 0 ? ops(r.levels) : null, gain: r.perLevel * r.levels, gainSe: r.perLevelSe * r.levels });
    }
    if (!switches || !learned) return { rows, apart };

    // ---- Switches: one row per open slot and not-learned ability that fits it ----
    const known = new Set(learned.filter((l) => Number(l.level) > 0).map((l) => l.abilityHrid));
    const fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_4__.playerFit)(setup, itemDetailMap); // the style's own abilities only (houses.mjs bookCands: a misfit is never a candidate)
    const holding = new Set((setup.abilities || []).map((a) => a?.abilityHrid).filter(Boolean));
    for (const [ability, book] of Object.entries(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.BOOK_OF)) {
        const det = abilityDetailMap[ability];
        if (!det || known.has(ability) || holding.has(ability) || !meetsReq(setup, book.abilityBookDetail.levelRequirements) || (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_4__.abilityMisfit)(ability, fit)) continue;
        for (let i = 0; i < 5; i++) {
            if (!(0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.slotOpen)(setup, i) || !!det.isSpecialAbility !== (i === 0)) continue;
            const was = setup.abilities?.[i]?.abilityHrid ? { ability: setup.abilities[i].abilityHrid, level: Number(setup.abilities[i].level) } : null;
            const base = { kind: 'switch', player, slot: i, ability, was };
            const unit = buy(book.hrid);
            if (!Number.isFinite(unit)) { apart.push({ ...base, note: `no seller: ${short(book.hrid)}` }); continue; }
            const old = was ? held[i] : null;
            if (was && !old) { apart.push({ ...base, note: `the replaced ability's gain per level is not known (${apart.find((x) => x.kind === 'abilityLevel' && x.slot === i)?.note ?? 'not measured'})` }); continue; }
            // The day-one state (the new ability at level 1 in the slot) is the ladder's start: each state's gain against it is its gain
            // against the search's start minus the day-one state's, seed by seed. The day-one gain and the new ability's casts a day are read
            // from the day-one state at the loop's current seeds.
            const bookXp = book.abilityBookDetail.experienceGain, nBooks = (L) => (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.booksNeeded)(0, L, bookXp, true);
            const ops = (L) => [{ op: 'ability', player, index: i, ability, level: L }];
            let dayOne = null;
            const samplesOf = async (levels, k, h) => {
                const one = await measure(ops(1), k, h), at = one && await measure(ops(1 + levels), k, h);
                if (!at) return null;
                const v = Object.values(one.samples), m = v.reduce((a, x) => a + x, 0) / v.length;
                dayOne = { gain: m, se: Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1) / v.length), uses: one.uses };
                return { samples: Object.fromEntries(Object.entries(at.samples).map(([s, g]) => [s, g - one.samples[s]])), uses: at.uses };
            };
            const changeAt = (p, knee, gain = dayOne.gain) => (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.switchChangeAt)({
                dayOne: gain, costAt: (L) => unit * nBooks(L), xpAfter: (L) => (nBooks(L) - 1) * bookXp,
                newPerDay: perDayOf(dayOne.uses, ability) ?? 0, newPerLevel: p, newKnee: knee == null ? undefined : 1 + knee,
                oldXp: old?.xp ?? 0, oldPerDay: old?.perDay ?? 0, oldPerLevel: old?.perLevel ?? 0, oldKnee: old?.knee,
            });
            // The ends of the range carry the day-one gain's range too (its own ± margin errors, the same side): a switch whose favourable
            // end does not pay back is settled out after the first block and gets no more runs (9.1 points 1 and 2).
            const stopAt = (p, knee, end = 'centre') => {
                const gain = dayOne.gain + { low: -2, centre: 0, high: 2 }[end] * dayOne.se;
                return (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.stopOf)({ from: 0, changeAt: changeAt(p, knee, gain), limit: lim, table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP }).level - 1;
            };
            const r = await (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.measureLadder)({ room: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.MAX_LEVEL - 1, measure: toLadder(samplesOf), stopAt, schedule });
            if (r === null) return null;
            if (perDayOf(dayOne.uses, ability) === null) { apart.push({ ...base, note: 'casts a day unknown (runs recorded before the count existed): start a new search' }); continue; }
            const row = rowOf(base, r, 1, (to) => changeAt(r.perLevel, r.knee?.from)(to));
            // levels -1: no switch (not even the first book pays back); the row keeps its figures, with no level bought.
            rows.push(r.levels < 0 ? { ...row, to: 0, cost: 0, payback: null, books: 0, dayOne: dayOne.gain, dayOneSe: dayOne.se, ops: null }
                : { ...row, books: nBooks(row.to), dayOne: dayOne.gain, dayOneSe: dayOne.se, ops: ops(row.to), gain: dayOne.gain + r.perLevel * (row.to - 1), gainSe: Math.hypot(dayOne.se, r.perLevelSe * (row.to - 1)) });
        }
    }
    return { rows, apart };
}


/***/ }),

/***/ "./tools/whatif/budgets.mjs":
/*!**********************************!*\
  !*** ./tools/whatif/budgets.mjs ***!
  \**********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   NO_LIMIT_TEXT: () => (/* binding */ NO_LIMIT_TEXT),
/* harmony export */   affordable: () => (/* binding */ affordable),
/* harmony export */   parseBudgetList: () => (/* binding */ parseBudgetList),
/* harmony export */   parseCoin: () => (/* binding */ parseCoin),
/* harmony export */   pay: () => (/* binding */ pay),
/* harmony export */   resolveBudgets: () => (/* binding */ resolveBudgets),
/* harmony export */   spendOf: () => (/* binding */ spendOf),
/* harmony export */   zeroSpend: () => (/* binding */ zeroSpend)
/* harmony export */ });
// Per-player budgets for the what-if optimizer (delivery design section 6 item 1): each change is paid from its own
// player's coin, and each greedy step records every player's running spend. Pure functions; tools/test/whatif-runner.mjs
// covers them.

// "--budgets A=1.5M,B=200000" -> { A: 1500000, B: 200000 }. Suffixes K, M, B (thousand, million, billion).
function parseBudgetList(text) {
    const out = {};
    if (!text) return out;
    for (const part of String(text).split(',').map((s) => s.trim()).filter(Boolean)) {
        const eq = part.lastIndexOf('=');
        if (eq <= 0) throw new Error(`--budgets: "${part}" is not Name=coin`);
        const name = part.slice(0, eq).trim(), v = parseCoin(part.slice(eq + 1));
        if (!(v >= 0)) throw new Error(`--budgets: "${part}" has no coin amount`);
        out[name] = v;
    }
    return out;
}
function parseCoin(text) {
    const m = /^\s*([0-9]*\.?[0-9]+)\s*([kmb]?)\s*$/i.exec(String(text));
    if (!m) return NaN;
    return Number(m[1]) * ({ '': 1, k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()]);
}

// Every open player's budget: --budgets per name; --budget (or the exporter's coin) for anyone --budgets leaves out.
// A player with neither is an error, never a silent zero. A budget of 0 (the window's empty field arrives as 0) means NO LIMIT
// and becomes Infinity here, the one place that decides it, as 0 is no limit for --max-payback.
function resolveBudgets(players, list, fallback) {
    const out = {};
    for (const p of players) {
        const v = p in list ? list[p] : fallback;
        if (!(v >= 0)) throw new Error(`no budget for ${p}: give --budgets ${p}=<coin> or --budget <coin>`);
        out[p] = v === 0 ? Infinity : v;
    }
    for (const p of Object.keys(list)) if (!players.includes(p)) throw new Error(`--budgets names ${p}, who is not in --players`);
    return out;
}

// How a budget reads in a report: Infinity (no limit) or the coin.
const NO_LIMIT_TEXT = 'no limit';
const zeroSpend = (budgets) => Object.fromEntries(Object.keys(budgets).map((p) => [p, 0]));

// What a change adds to its player's spending. A sale's negative cost never refunds a budget. A change that replaces one the search picked earlier for
// the same slot carries its own figure (prices.mjs slotPrice), below 0 when the item it replaces, never bought now, cost more.
const spendOf = (c) => c.cost.spend ?? Math.max(c.cost.cost, 0);

// A candidate is affordable when its cost fits what its own player has left. A change that frees gold or costs
// nothing is always affordable; a candidate with no player is refused (no payer).
function affordable(c, budgets, spent) {
    const p = c.player, spend = spendOf(c);
    if (!(p in budgets)) return false;
    return spend <= 0 || spend <= budgets[p] - (spent?.[p] ?? 0);
}

// The spend after paying for c.
function pay(spent, c) {
    return { ...spent, [c.player]: (spent[c.player] ?? 0) + spendOf(c) };
}


/***/ }),

/***/ "./tools/whatif/buyer.mjs":
/*!********************************!*\
  !*** ./tools/whatif/buyer.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   acceptBoth: () => (/* binding */ acceptBoth),
/* harmony export */   barsFrom: () => (/* binding */ barsFrom),
/* harmony export */   buyerNet: () => (/* binding */ buyerNet),
/* harmony export */   diffStat: () => (/* binding */ diffStat),
/* harmony export */   lootOf: () => (/* binding */ lootOf),
/* harmony export */   rankAcceptedFirst: () => (/* binding */ rankAcceptedFirst),
/* harmony export */   rankEst: () => (/* binding */ rankEst),
/* harmony export */   scoreOf: () => (/* binding */ scoreOf),
/* harmony export */   suppliesOf: () => (/* binding */ suppliesOf)
/* harmony export */ });
// The buyer's side of a change (profit goal), as pure functions of the saved checkpoints so a test can run them.
// The party's loot income after tax (profit after tax plus its consumables, there is no post-tax income field) and one
// player's own consumables spend per day.
const lootOf = (cp) => cp.party.profitAfterTaxPerDay + cp.party.consumablesPerDay;
const suppliesOf = (cp, name) => cp.players?.[name]?.consumablesPerDay ?? 0;

// The elimination bar of each player (rounds.mjs eliminate): `fraction` of his own figure under the unchanged setup, the mean over the base's checkpoints `cps`
// (one per seed), in the unit the buyer's gain is measured in: on the profit goal the party's loot per user minus his own supplies, per day; on another goal
// the party figure `metric` reads. `n` = the party's size. Pure, so core.mjs and a script reading saved runs use the same function.
function barsFrom(cps, { players, n, goal, metric, fraction }) {
    const bars = new Map();
    if (!cps.length) return bars;
    const mean = (f) => cps.reduce((a, cp) => a + f(cp), 0) / cps.length;
    for (const p of players) bars.set(p, fraction * (goal === 'profit' ? mean((cp) => lootOf(cp) / n - suppliesOf(cp, p)) : mean(metric)));
    return bars;
}

// The change (variant minus base), its error and the error's degrees of freedom `df`, by the search's error rule on one series:
// paired = the mean of the per-seed differences, sd(differences) / sqrt(n), n - 1. Unpaired: the gain is mean(variant) -
// mean(base on the variant's own seeds): `bsSame`, the base's values on exactly the seeds the variant ran (the owner's pick "Compare
// on the same seeds"); with no `bsSame` it is mean(bs). The error is that of this gain: the base's mean is over the variant's kv seeds,
// so its variance is sb^2 / kv, with sb taken over all the base's seeds `bs` (more seeds, a steadier sb): sqrt(sv^2/kv + sb^2/kv);
// with no `bsSame` it is sqrt(sv^2/kv + sb^2/kb). (Until 2026-12 the same-seed gain kept sb^2/kb, which made the error too narrow:
// the stored runs show almost no per-seed correlation between a variant and its base, TODO row 169.) `df` is Welch-Satterthwaite
// with the base's term on kb - 1 (its sd is over kb seeds). `seSame` is the error with the base's sd over the same seeds only
// (reported next to `se`, never used).
function diffStat(vs, bs, rule, bsSame) {
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
    if (rule === 'paired') { const d = vs.map((v, i) => v - bs[i]); return { gain: mean(d), se: sd(d) / Math.sqrt(d.length), df: d.length - 1 }; }
    const same = bsSame || bs, kv = vs.length, a = sd(vs) ** 2 / kv, b = sd(bs) ** 2 / (bsSame ? kv : bs.length);
    const den = a * a / (kv - 1) + b * b / (bs.length - 1);
    return { gain: mean(vs) - mean(same), se: Math.sqrt(a + b), df: den > 0 ? (a + b) ** 2 / den : kv + bs.length - 2, seSame: Math.sqrt(a + sd(same) ** 2 / same.length) };
}

// The buyer's net for a change bought by `player`: per run q = (the party's loot per user, over `n` players) minus the
// buyer's own supplies per day; the net and its error are diffStat of that one series (never the loot error plus the
// supplies error: the two move together). Accepted when the net is above 0 by `z` errors. `vcp` / `bcp`: the variant's and
// the base's checkpoints, in seed order; `bcpSame` (optional): the base's checkpoints on the variant's own seeds (see diffStat).
// `player` may be a list (a budget group of the accept-together rule, bought by several): q is then the sum of each buyer's own q.
function buyerNet(vcp, bcp, player, n, rule, z, bcpSame) {
    const ps = Array.isArray(player) ? player : [player], q = (cp) => ps.reduce((a, p) => a + lootOf(cp) / n - suppliesOf(cp, p), 0);
    const { gain: net, se, df, seSame } = diffStat(vcp.map(q), bcp.map(q), rule, bcpSame && bcpSame.map(q));
    return { net, se, df, seSame, accepted: net > 0 && net >= z * se };
}

// The score: the net over the price, which is 1 / the buyer's payback (a free change with a net above 0 is Infinity). A
// monotone lever can only help (3.2 item 1), so its net is floored at 0.
const scoreOf = (net, cost, monotone) => { const used = monotone ? Math.max(net, 0) : net; return cost <= 0 ? (used > 0 ? Infinity : used) : used / cost; };

// The order: the larger score first (the smaller buyer payback), a tie by the larger buyer net, then the larger party gain.
// `est` carries score, net (none on a goal that is not profit: read as 0) and gain.
// A total order, with no NaN hole: a free change with a gain (score Infinity) comes first and the free ones are ranked by the buyer's gain
// (net, then the party gain); the rest (they cost something, or gain nothing) by score, then net, then gain. A missing or NaN figure sorts last.
const down = (x, y) => { const p = Number.isNaN(x) || x == null ? -Infinity : x, q = Number.isNaN(y) || y == null ? -Infinity : y; return p === q ? 0 : p > q ? -1 : 1; };
const rankEst = (a, b) => {
    const fa = a.score === Infinity, fb = b.score === Infinity;
    if (fa !== fb) return fa ? -1 : 1;
    return (fa ? 0 : down(a.score, b.score)) || down(a.net ?? 0, b.net ?? 0) || down(a.gain, b.gain);
};
// The same order with the rows that pass the accept rule first (used to cut each stage's pool).
const rankAcceptedFirst = (a, b) => (Number(b.accepted) - Number(a.accepted)) || rankEst(a, b);

// The profit goal's acceptance: one of the two figures (the party's shared loot gain and the buyer's net) is above 0 by at least
// z errors, and the other is not a clear loss: at least -(z / 2) errors (so a pure cost cut, or a change that does not touch the
// group at all, passes when the buyer's side is clear). gain/se are the party's (totals; only the ratio matters),
// net/netSe the buyer's. At z = 0 neither may be below 0 and one must be above 0.
const acceptBoth = (gain, se, net, netSe, z) => {
    const clear = (v, e) => v > 0 && v >= z * e, notLoss = (v, e) => v >= -(z / 2) * e;
    return (clear(gain, se) && notLoss(net, netSe)) || (clear(net, netSe) && notLoss(gain, se));
};


/***/ }),

/***/ "./tools/whatif/charm-lib.mjs":
/*!************************************!*\
  !*** ./tools/whatif/charm-lib.mjs ***!
  \************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MAX_LEVEL: () => (/* binding */ MAX_LEVEL),
/* harmony export */   XP: () => (/* binding */ XP),
/* harmony export */   advance: () => (/* binding */ advance),
/* harmony export */   branches: () => (/* binding */ branches),
/* harmony export */   candidates: () => (/* binding */ candidates),
/* harmony export */   nextLevelUp: () => (/* binding */ nextLevelUp),
/* harmony export */   pairedDiff: () => (/* binding */ pairedDiff),
/* harmony export */   parseKey: () => (/* binding */ parseKey),
/* harmony export */   payback: () => (/* binding */ payback),
/* harmony export */   peakOf: () => (/* binding */ peakOf),
/* harmony export */   segAt: () => (/* binding */ segAt),
/* harmony export */   toNext: () => (/* binding */ toNext),
/* harmony export */   trajectory: () => (/* binding */ trajectory),
/* harmony export */   vecKey: () => (/* binding */ vecKey),
/* harmony export */   wearSum: () => (/* binding */ wearSum)
/* harmony export */ });
/* harmony import */ var _levelExperienceTable_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./levelExperienceTable.json */ "./tools/whatif/levelExperienceTable.json");
// The pure part of the charm what-if (charm.mjs): the experience table, level timing, branches and candidate charms. No file access,
// so the what-if search core (core.mjs, through levers/skills.mjs) can use it in any shell. charm.mjs re-exports all of it.


const XP = _levelExperienceTable_json__WEBPACK_IMPORTED_MODULE_0__.table;
const MAX_LEVEL = XP.length;
const toNext = (lv) => XP[lv] - XP[lv - 1]; // experience from the start of level lv to lv + 1

const vecKey = (lv, skills) => skills.map((s) => s + '=' + lv[s]).join(',');
const parseKey = (key) => Object.fromEntries(key.split(',').map((p) => { const [s, v] = p.split('='); return [s, Number(v)]; }));

// The next level-up under these rates: { s, h } or null.
function nextLevelUp(state, rates) {
    let best = null;
    for (const s of Object.keys(state.lv)) {
        const r = rates[s] || 0;
        if (!(r > 0) || state.lv[s] >= MAX_LEVEL) continue;
        const h = Math.max(0, toNext(state.lv[s]) - state.xp[s]) / r;
        if (!best || h < best.h) best = { s, h };
    }
    return best;
}

// The state after h hours at these rates; several level-ups in a row are applied, the rest carries.
function advance(state, rates, h) {
    const out = { lv: { ...state.lv }, xp: { ...state.xp } };
    for (const s of Object.keys(out.lv)) {
        out.xp[s] += (rates[s] || 0) * h;
        while (out.lv[s] < MAX_LEVEL && out.xp[s] >= toNext(out.lv[s]) * (1 - 1e-12)) { out.xp[s] = Math.max(0, out.xp[s] - toNext(out.lv[s])); out.lv[s]++; }
    }
    return out;
}

// Piecewise-constant level vectors under one charm. rateOf(key) gives the rates of that vector, or null when it has
// not been run; up to maxUnknown unrun vectors are walked on the last known rates (marked provisional) so that one
// batch can run several of them. Segments: { t0, t1, key, lv, state, up (skill levelled at t1) | null, provisional }.
function trajectory(start, skills, rateOf, maxHours, maxUnknown = 0) {
    let st = { lv: { ...start.lv }, xp: { ...start.xp } }, t = 0, last = null;
    const segs = [], need = [];
    while (t < maxHours - 1e-9) {
        const key = vecKey(st.lv, skills);
        let r = rateOf(key);
        const provisional = !r;
        if (!r) { need.push(key); if (need.length > maxUnknown || !last) break; r = last; }
        last = r;
        const nx = nextLevelUp(st, r);
        const h = nx && nx.h < maxHours - t ? nx.h : maxHours - t;
        segs.push({ t0: t, t1: t + h, key, lv: { ...st.lv }, state: st, up: nx && nx.h < maxHours - t ? nx.s : null, provisional });
        st = advance(st, r, h); t += h;
    }
    return { segs, need, end: { t, state: st } };
}

const segAt = (segs, t) => segs.find((s) => t >= s.t0 - 1e-9 && t < s.t1 - 1e-9) ?? (t >= segs.at(-1)?.t1 - 1e-9 ? segs.at(-1) : null);

// Paired difference of two level vectors' per-user profit per day: { mean, se, n } or null.
function pairedDiff(f, keyA, keyB) {
    const a = f(keyA), b = f(keyB);
    if (!a || !b) return null;
    const d = [...a.seeds.keys()].filter((s) => b.seeds.has(s)).map((s) => a.seeds.get(s) - b.seeds.get(s));
    if (d.length < 2) return null;
    const m = d.reduce((x, y) => x + y, 0) / d.length;
    const sd = Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / (d.length - 1));
    return { mean: m, se: sd / Math.sqrt(d.length), n: d.length };
}

// Profit difference charm-run minus baseline summed over [0, T] hours, in per-user coin; null when a vector is unrun.
function wearSum(f, segs, baseSegs, T) {
    const cuts = [...new Set([0, T, ...segs.map((s) => s.t1), ...baseSegs.map((s) => s.t1)].filter((x) => x >= 0 && x <= T))].sort((a, b) => a - b);
    let sum = 0;
    for (let i = 0; i + 1 < cuts.length; i++) {
        const mid = (cuts[i] + cuts[i + 1]) / 2, a = segAt(segs, mid), b = segAt(baseSegs, mid);
        if (!a || !b) return null;
        if (a.key === b.key) continue;
        const d = pairedDiff(f, a.key, b.key);
        if (!d) return null;
        sum += d.mean * (cuts[i + 1] - cuts[i]) / 24;
    }
    return sum;
}

// Every branch of one charm: a level-up of its skill at t sells it. costRound in coin; nUsers the party size.
function branches({ skill, segs, baseSegs, f, costRound, nUsers }) {
    const out = [];
    for (let i = 0; i + 1 < segs.length; i++) {
        if (segs[i].up !== skill) continue;
        const b = segs[i + 1], t = segs[i].t1, base = segAt(baseSegs, t);
        const g = base ? pairedDiff(f, b.key, base.key) : null;
        const wear = wearSum(f, segs, baseSegs, t);
        const row = { level: b.lv[skill], hours: t, days: t / 24, key: b.key, baseKey: base?.key ?? null, state: b.state, provisional: !!(b.provisional || segs.slice(0, i + 1).some((s) => s.provisional)) };
        if (g && wear !== null) {
            const costUser = costRound - wear, costParty = costRound - wear * nUsers;
            Object.assign(row, {
                gainUser: g.mean, se: g.se, n: g.n, gainParty: g.mean * nUsers, wearUser: wear, costRound, costUser, costParty,
                paybackUserDays: payback(costUser, g.mean), paybackPartyDays: payback(costParty, g.mean * nUsers),
            });
        }
        out.push(row);
    }
    return out;
}
const payback = (cost, gainPerDay) => (cost <= 0 ? 0 : gainPerDay > 0 ? cost / gainPerDay : Infinity);

// The peak branch and whether the run is past it: fallen `fall` level-ups in a row below the peak.
function peakOf(rows, fall) {
    let peak = null, below = 0;
    for (const r of rows) {
        if (r.gainUser === undefined) break;
        if (!peak || r.gainUser > peak.gainUser) { peak = r; below = 0; } else below++;
        if (below >= fall) return { peak, past: true, stopHours: r.hours };
    }
    return { peak, past: false };
}

// Candidate charms: the skills the player's combat style trains (its skill map), the given tier, the player meets
// its level requirement. items = itemDetailMap, styles = combatStyleDetailMap.
function candidates(setup, items, styles, tierName) {
    const eq = setup.player.equipment;
    const weapon = eq.find((e) => /\/(main_hand|two_hand)$/.test(e.itemLocationHrid));
    const style = items[weapon?.itemHrid]?.equipmentDetail?.combatStats?.combatStyleHrids?.[0];
    if (!style || !styles[style]?.skillExpMap) throw new Error('no combat style with a skill map for ' + setup.name);
    const skills = Object.keys(styles[style].skillExpMap).map((h) => h.split('/')[2]);
    const charmEq = eq.find((e) => e.itemLocationHrid === '/item_locations/charm');
    const baseSkill = charmEq ? items[charmEq.itemHrid]?.equipmentDetail?.combatStats?.focusTraining?.split('/')[2] : null;
    const charms = skills.map((s) => {
        const hrid = `/items/${tierName}_${s}_charm`, it = items[hrid];
        const ok = it && (it.equipmentDetail.levelRequirements || []).every((r) => (setup.player[r.skillHrid.split('/')[2] + 'Level'] ?? 0) >= r.level);
        return ok ? { skill: s, hrid } : null;
    }).filter(Boolean);
    return { style, skills, charms, base: charmEq ? { skill: baseSkill, hrid: charmEq.itemHrid, level: charmEq.enhancementLevel } : null };
}


/***/ }),

/***/ "./tools/whatif/consumables.mjs":
/*!**************************************!*\
  !*** ./tools/whatif/consumables.mjs ***!
  \**************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   consumableType: () => (/* binding */ consumableType),
/* harmony export */   legalIn: () => (/* binding */ legalIn),
/* harmony export */   swapCands: () => (/* binding */ swapCands),
/* harmony export */   tierPairCands: () => (/* binding */ tierPairCands)
/* harmony export */ });
// Consumable candidates for the what-if optimizer (docs/proposals/what-if.md 1.3), with the game's one-per-type
// rule: a player cannot slot two foods of one type, nor two drinks of one type.
//
// The type is not a field of the game data; it is derived from it:
// - Food: what it restores (HP or MP) and how (at once, or over time: recoveryDuration > 0). The four types are the
//   game's donut (HP at once), cake (HP over time), gummy (MP at once) and yogurt (MP over time); in
//   src/combatsimulator/data/itemDetailMap.json every combat food falls in exactly one, and the item names agree.
// - Drink: the set of buff uniques it applies (e.g. attack_coffee, super_attack_coffee and ultra_attack_coffee all
//   apply /buff_uniques/attack_coffee). Two drinks of one type would overwrite each other's buff in the engine
//   (combatBuffs is keyed by uniqueHrid, src/combatsimulator/combatUnit.js:379-408), so a pair never helps.
// The food rule is the game's (stated by the player, "Can't have two of the same food type"); the drink rule is
// inferred from the data and the engine above.

const short = (h) => h.split('/').pop();

function consumableType(item) {
    const c = item?.consumableDetail;
    if (!c) return null;
    if (item.categoryHrid === '/item_categories/food') {
        const what = (c.hitpointRestore > 0 ? 'hp' : '') + (c.manapointRestore > 0 ? 'mp' : '') || 'none';
        return `food:${what}:${c.recoveryDuration > 0 ? 'over_time' : 'instant'}`;
    }
    if (item.categoryHrid === '/item_categories/drink') return 'drink:' + (c.buffs || []).map((b) => b.uniqueHrid).sort().join('+');
    return null;
}

// True when slot i of `list` (hrids or null) may hold `hrid`: no other slot holds an item of the same type.
function legalIn(list, i, hrid, typeOf) {
    const t = typeOf(hrid);
    return list.every((h, j) => j === i || !h || typeOf(h) !== t);
}

const FREE = (path) => ({ cost: 0, known: true, path, note: '' });

// Single-slot swaps: every item of `pool` legal in slot i, and emptying a filled slot. `kind` is 'food' or 'drink'.
function swapCands(p, kind, list, nSlots, pool, typeOf) {
    const out = [];
    for (let i = 0; i < nSlots; i++) {
        const cur = list[i] || null, g = [`${p}:${kind}${i}`], from = cur ? short(cur) : 'empty';
        for (const h of pool) {
            if (h === cur || !legalIn(list, i, h, typeOf)) continue;
            out.push({ id: `${p}:${kind}${i}=${short(h)}`, kind, groups: g, player: p, monotone: false, desc: `${p} ${kind} ${i + 1} ${from} -> ${short(h)}`, ops: [{ op: kind, player: p, index: i, item: h }], cost: FREE('loadout tweak, used x buy price in expenses') });
        }
        if (cur) out.push({ id: `${p}:${kind}${i}=none`, kind, groups: g, player: p, monotone: false, desc: `${p} ${kind} ${i + 1} ${from} -> empty`, ops: [{ op: kind, player: p, index: i, item: null }], cost: FREE('loadout tweak') });
    }
    return out;
}

// Two slots changed together, each to another tier of its own type (so the pair stays legal): every combination
// of the two slots' other tiers. The case a single swap misses: lowering both MP foods at once.
function tierPairCands(p, kind, list, nSlots, pool, typeOf) {
    const out = [];
    const tiers = (i) => (list[i] ? pool.filter((h) => h !== list[i] && typeOf(h) === typeOf(list[i])) : []);
    for (let i = 0; i < nSlots; i++) for (let j = i + 1; j < nSlots; j++) {
        for (const a of tiers(i)) for (const b of tiers(j)) {
            out.push({ id: `${p}:${kind}${i}+${kind}${j}=${short(a)}+${short(b)}`, kind: kind + '-pair', groups: [`${p}:${kind}${i}`, `${p}:${kind}${j}`], player: p, monotone: false, desc: `${p} ${kind} ${i + 1} ${short(list[i])} -> ${short(a)} and ${kind} ${j + 1} ${short(list[j])} -> ${short(b)}`, ops: [{ op: kind, player: p, index: i, item: a }, { op: kind, player: p, index: j, item: b }], cost: FREE('loadout tweak, used x buy price in expenses') });
        }
    }
    return out;
}


/***/ }),

/***/ "./tools/whatif/core.mjs":
/*!*******************************!*\
  !*** ./tools/whatif/core.mjs ***!
  \*******************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   main: () => (/* binding */ main)
/* harmony export */ });
/* harmony import */ var _src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/applyOps.mjs */ "./src/whatif/applyOps.mjs");
/* harmony import */ var _prices_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./prices.mjs */ "./tools/whatif/prices.mjs");
/* harmony import */ var _consumables_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./consumables.mjs */ "./tools/whatif/consumables.mjs");
/* harmony import */ var _foodfill_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./foodfill.mjs */ "./tools/whatif/foodfill.mjs");
/* harmony import */ var _alternatives_mjs__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./alternatives.mjs */ "./tools/whatif/alternatives.mjs");
/* harmony import */ var _drinkfill_mjs__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ./drinkfill.mjs */ "./tools/whatif/drinkfill.mjs");
/* harmony import */ var _pools_mjs__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ./pools.mjs */ "./tools/whatif/pools.mjs");
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
/* harmony import */ var _triggers_mjs__WEBPACK_IMPORTED_MODULE_8__ = __webpack_require__(/*! ./triggers.mjs */ "./tools/whatif/triggers.mjs");
/* harmony import */ var _levers_skills_mjs__WEBPACK_IMPORTED_MODULE_9__ = __webpack_require__(/*! ./levers/skills.mjs */ "./tools/whatif/levers/skills.mjs");
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_10__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _books_mjs__WEBPACK_IMPORTED_MODULE_11__ = __webpack_require__(/*! ./books.mjs */ "./tools/whatif/books.mjs");
/* harmony import */ var _ladder_mjs__WEBPACK_IMPORTED_MODULE_12__ = __webpack_require__(/*! ./ladder.mjs */ "./tools/whatif/ladder.mjs");
/* harmony import */ var _levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_13__ = __webpack_require__(/*! ./levers/shrines.mjs */ "./tools/whatif/levers/shrines.mjs");
/* harmony import */ var _budgets_mjs__WEBPACK_IMPORTED_MODULE_14__ = __webpack_require__(/*! ./budgets.mjs */ "./tools/whatif/budgets.mjs");
/* harmony import */ var _dominated_mjs__WEBPACK_IMPORTED_MODULE_15__ = __webpack_require__(/*! ./dominated.mjs */ "./tools/whatif/dominated.mjs");
/* harmony import */ var _bestinslot_mjs__WEBPACK_IMPORTED_MODULE_16__ = __webpack_require__(/*! ./bestinslot.mjs */ "./tools/whatif/bestinslot.mjs");
/* harmony import */ var _calibration_default_player_mjs__WEBPACK_IMPORTED_MODULE_17__ = __webpack_require__(/*! ../calibration/default-player.mjs */ "./tools/calibration/default-player.mjs");
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_18__ = __webpack_require__(/*! ./stylefit.mjs */ "./tools/whatif/stylefit.mjs");
/* harmony import */ var _progress_mjs__WEBPACK_IMPORTED_MODULE_19__ = __webpack_require__(/*! ./progress.mjs */ "./tools/whatif/progress.mjs");
/* harmony import */ var _src_whatif_minGain_mjs__WEBPACK_IMPORTED_MODULE_20__ = __webpack_require__(/*! ../../src/whatif/minGain.mjs */ "./src/whatif/minGain.mjs");
/* harmony import */ var _sure_mjs__WEBPACK_IMPORTED_MODULE_21__ = __webpack_require__(/*! ./sure.mjs */ "./tools/whatif/sure.mjs");
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_23__ = __webpack_require__(/*! ../../src/whatif/figure.mjs */ "./src/whatif/figure.mjs");
/* harmony import */ var _refine_mjs__WEBPACK_IMPORTED_MODULE_24__ = __webpack_require__(/*! ./refine.mjs */ "./tools/whatif/refine.mjs");
/* harmony import */ var _queue_mjs__WEBPACK_IMPORTED_MODULE_25__ = __webpack_require__(/*! ./queue.mjs */ "./tools/whatif/queue.mjs");
/* harmony import */ var _buyer_mjs__WEBPACK_IMPORTED_MODULE_26__ = __webpack_require__(/*! ./buyer.mjs */ "./tools/whatif/buyer.mjs");
/* harmony import */ var _options_mjs__WEBPACK_IMPORTED_MODULE_27__ = __webpack_require__(/*! ./options.mjs */ "./tools/whatif/options.mjs");
/* harmony import */ var _runkey_mjs__WEBPACK_IMPORTED_MODULE_28__ = __webpack_require__(/*! ./runkey.mjs */ "./tools/whatif/runkey.mjs");
/* harmony import */ var _zone_arg_mjs__WEBPACK_IMPORTED_MODULE_29__ = __webpack_require__(/*! ./zone-arg.mjs */ "./tools/whatif/zone-arg.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_30__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_31__ = __webpack_require__(/*! ../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json */ "./src/combatsimulator/data/abilitySlotsLevelRequirementList.json");
// The what-if search, as a function (docs/codebase/whatif-runner.md): rounds that keep refining every single change still in contention (two pools,
// K leaders each, readings on fresh seeds for the leaders), greedy stacking with a pick check on fresh seeds, one confirmation. It was tools/whatif/optimize.mjs; that file is now the Node shell (command line, files, forked run processes).
// This file imports no fs, process, os or child_process, so any shell can drive it. A shell hands it:
//   settings  { flags, argsText, jobs, pricesFile, pricesKey, setupsDir, simVersion }: the flags as data (options.mjs; the flags are listed in optimize.mjs),
//             the command line for the report, the run processes to use, the price snapshot's name (opaque; the run processes read it) and
//             its name inside the run keys, the setups folder name (opaque, passed to the run processes), the version of the simulation the runs are made with
//             (simversion.cjs, in the run keys and in the result; null when a scenario answers the runs)
//   seams     { data, store, pool, sink, stop, hash, sim }:
//     data   { setups, market, pricesTimestamp, exportData, userTrig }: the party, the price snapshot, the exporter JSON, the user's trigger candidates
//     store  load() yields every saved run record (a sync or an async iterable); put(record) saves one; readAux(name) / writeAux(name, value) keep need.json, probe.json and presses.json;
//            each may answer a value or a promise of it: the core awaits every call (the Node store is synchronous, the page's IndexedDB store is not)
//     pool   run(task) resolves with the run's result { variant, seed, wallSeconds, checkpoints }, or null once drop() (the runs in flight) or kill() (the pool) ended it
//     sink   progress(p), partial(snapshot), round(r), stopped(snapshot, { replay }) (replay: this call made no run of its own, so a report already there says more and stays), final(snapshot, markdown) -> where the markdown went
//     stop   { requested, done }: requested is true once the user asked to stop; done is 'accept' or 'skip' once he pressed one of the two stage buttons (the race stage running now ends at once, its runs in flight ended: Accept with its pick taken as it is; Skip with a pool that has no lock left unchanged); press(mode) is the core's (set by main()): the shell calls it on a press, never sets done itself; breathe(), optional, lets the shell's messages in (a 'stop' is only read between two pieces of work): the core awaits it inside its long work
//     hash   sha1 hex of a text (the run keys)
//     sim    { probeRun, measureNeed, buildDtos }: the engine's own functions (probeRun: the trigger counter's run, tools/whatif/probe.mjs; it answers only
//            plain numbers, so a page worker can run it); the core awaits every call; enhanceBar, optional, replaces bestinslot.mjs's (a synthetic scenario with enhanceAny)
// Resolves with { stopped } (stopped: the search ended early, every finished run is in the store, the same call resumes).










 // houses, abilitylevels, books (phase 3)
 // the books stage: ability books and switches, judged by the measuring loop

 // guild shrines










// A count with its noun, singular for 1 ("1 run", "2 runs").
const nOf = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;




 // the run key, shared with the places look (look.mjs)
 // --zone checked against the game's combat zones (Git Bash path conversion undone)
 // the game maps of the set the rules setting picks

const itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_30__.gameMap)('itemDetailMap'), abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_30__.gameMap)('abilityDetailMap'), combatStyleDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_30__.gameMap)('combatStyleDetailMap');

async function main(settings, seams) {
    const { data, store: runStore, pool: runPool, sink: outSink, stop: stopSignal, hash, sim } = seams;
    const { probeRun, measureNeed, buildDtos, enhanceBar: barOf = _bestinslot_mjs__WEBPACK_IMPORTED_MODULE_16__.enhanceBar } = sim;
    const arg = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_27__.makeArg)(settings.flags);
    // A press of a stage button (the shell calls stop.press(mode) on the runner's { done } message): stop.done takes the mode, and a race batch that
    // runs now has its runs in flight ended at once (dropRuns, set by ensure() while such a batch runs: the pool's drop()).
    let dropRuns = null;
    // Long work outside the run processes (the need and probe runs, building the candidates, a round's estimates, a resumed search's replay) lets the shell's
    // messages in as it goes, so a stop asked for meanwhile ends the search there: breathe() throws STOPPED, which main() turns into the stop.
    const STOPPED = Symbol('stopped');
    const breathe = async () => { await stopSignal.breathe?.(); if (stopSignal.requested) throw STOPPED; };
    stopSignal.press = (mode) => { stopSignal.done = mode; dropRuns?.(); };
    // The stage-button presses this search took (presses.json in its own folder, beside its runs): one entry per press at the point it took effect,
    // { mode: 'accept' | 'skip', stage, race (the race's number in the search, from 1: a stage that races again after a failed pick check is a new race),
    // round (the stage's round), phase: 'search' | 'reading' (it ended that phase's runs in flight) | 'end' (read once the round was in) }. A resume (the same
    // search's folder) replays each one at the same point through stop.press, the live press's own path; a new search has its own folder and reads none.
    const presses = (await runStore.readAux?.('presses.json')) ?? [];

    const goal = arg('goal', 'profit');
    const errorRule = arg('error', 'unpaired'); // design revision 6 (main c2ed824), his pick 23:27 BRT
    const baseMult = Number(arg('base-mult', errorRule === 'unpaired' ? 4 : 1));
    const z = Number(arg('z', 2));
    // The smallest gain worth showing (sure.mjs): a check stops on 'too small to matter' once its whole range is under this % of the buyer's own profit
    // per day (of the party figure on another goal), measured on the check's own base arm (freshRead). 0 = only a loss ends a check early.
    const minGainPct = Number(arg('min-gain-pct', _src_whatif_minGain_mjs__WEBPACK_IMPORTED_MODULE_20__.MIN_GAIN_PCT));
    if (!(minGainPct >= 0)) throw new Error('--min-gain-pct: a share of the buyer\'s own profit per day, in %, 0 or more');
    // The search that keeps refining (anytime-search-design.md). Every number below is a named option with the design's proposed value;
    // none is decided (the report lists them as open). Unit of work: one seed of `unit-hours` (50). Round 1 gives every candidate
    // `first-seeds` (2) seeds; each later round gives every candidate still in contention `round-seeds` more.
    const unitH = Number(arg('unit-hours', 50));
    const firstK = Number(arg('first-seeds', 2));
    const roundSeeds = Number(arg('round-seeds', 1));
    const leadersK = Number(arg('leaders', 10)); // K leaders per pool
    const pauseMult = Number(arg('pause-mult', 3)); // errors: a candidate is paused when its upper bound at this many errors is below the leaders' line
    const coverage = Number(arg('coverage', 0.99)); // the displayed range is a t range at this coverage
    const readStep = Number(arg('reading-step', 2)); // reading seeds added per leader per round (0 = none)
    const readMin = Number(arg('reading-min', 8)); // a leader with fewer reading seeds is shown as too few
    const lockRule = String(arg('lock-rule', 'both')); // 'both': the elimination rule's last candidate standing whose reading seeds pass the pick check; 'reading': the pick check only
    const aheadRounds = Number(arg('ahead', 4)); // rounds run ahead of the pending decision, only by threads its own runs leave free (queue.mjs; 0 = none)
    const maxRounds = Number(arg('max-rounds', 0)); // rounds per race (0 = no limit: the search ends by stop, --max-minutes, or when nothing can still help)
    const finK = Number(arg('confirm-seeds', 16)); // seeds of the pick check, the foods and drinks confirmation, the final confirmation (and a trigger refinement's judgement)
    const finH = Number(arg('confirm-hours', 300)); // their hours per seed: the old last stage's, so a pick is measured as it was before the rounds search (the race itself runs at unit-hours)
    if (!(firstK >= 2 && roundSeeds >= 1 && leadersK >= 1 && pauseMult > 0 && coverage > 0 && coverage < 1 && readStep >= 0 && aheadRounds >= 0 && ['both', 'reading'].includes(lockRule))) throw new Error('rounds options: --first-seeds >= 2, --round-seeds >= 1, --leaders >= 1, --pause-mult > 0, 0 < --coverage < 1, --reading-step >= 0, --ahead >= 0, --lock-rule both|reading');
    if (errorRule === 'unpaired' && firstK < 2) throw new Error('unpaired rule: at least 2 runs per variant (his pick, relaxed from 4)');
    const stages = [{ k: firstK, h: unitH }]; // the one fixed stage left: round 1, today's screen
    const fin = { k: finK, h: finH }; // the measurement of the pick checks, the confirmation and the trigger refinement
    const booksFirstH = Number(arg('books-first-hours', _books_mjs__WEBPACK_IMPORTED_MODULE_11__.BOOKS_FIRST_HOURS)); // the books stage's first block: hours per seed (books.mjs; more only where a row is unsettled, up to --confirm-hours)
    if (!(booksFirstH > 0)) throw new Error('--books-first-hours must be above 0');
    const keep = [];
    const players = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_27__.list)(arg('players', null) ?? (0,_calibration_default_player_mjs__WEBPACK_IMPORTED_MODULE_17__.defaultPlayer)(data.setups.map((s) => s.name)));
    // With no --max-up, the upgrades are every level the market sells above the worn one (+1 to +3 with no ask listed apart as no
    // seller); with no --swap-levels, the swaps are every level of the new item the market sells (prices.mjs upgradeLevels,
    // swapLevelsOf). Either option given keeps its old meaning: +1 to +max-up (3); the given levels (0 and the worn level).
    const maxUp = Number(arg('max-up', 3));
    const upAllListed = arg('max-up', null) == null;
    const swapsOn = arg('swaps', true) !== false;
    const swapLevels = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_27__.list)(arg('swap-levels', '0,same'));
    const swapAllListed = arg('swap-levels', null) == null;
    const onlySlots = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_27__.list)(arg('slots', null));
    const sellDown = arg('sell-down', false) === true;
    const onlyCands = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_27__.list)(arg('only-candidates', null));
    const maxSteps = Number(arg('max-steps', 20));
    const jobs = settings.jobs;
    const maxMinutes = Number(arg('max-minutes', Infinity));
    const confirmOffset = Number(arg('confirm-seed-offset', 10000));
    // The pick check (confirmPick): seeds above the final confirmation's block (10001..20000), blocks of SURE_BLOCK per arm, at most SURE_MAX.
    const sureOffset = confirmOffset + 10000;
    const setupsDir = settings.setupsDir, pricesFile = settings.pricesFile;
    const options = (0,_runkey_mjs__WEBPACK_IMPORTED_MODULE_28__.runOptions)({ comdrop: Number(arg('comdrop', 20)), comexp: Number(arg('comexp', 20)), moopass: arg('moopass', false) === true, tier: Number(arg('tier', 4)), zone: (0,_zone_arg_mjs__WEBPACK_IMPORTED_MODULE_29__.zoneOf)(arg('zone', '/actions/combat/infernal_abyss')), cowbells: arg('cowbells', false) === true }, pricesFile);
    const LEVERS = ['equip', 'foods', 'drinks', 'owned', 'abilities', 'order', 'triggers', 'skills', ..._levers_houses_mjs__WEBPACK_IMPORTED_MODULE_10__.LEVER_NAMES, 'shrines'];
    const shrineOpts = { cap: (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_13__.parseCap)(arg('shrine-cap', null)), steps: (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_13__.parseSteps)(arg('shrine-steps', null)) }; // the guild's shrine levels (null = the game's maximum; a number = every shrine; else { <slug>: level }) and the jumps
    const skillOpts = { maxUp: Number(arg('skill-up', 2)), left: (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_9__.parseSkillLeft)(arg('skill-left', null)), items: itemDetailMap, styles: combatStyleDetailMap };
    // `pairs` is no longer a lever (the foods and drinks race tries whole combinations): an old command line or request that names it still runs, the name is ignored.
    // `consumables`, the one lever the foods and the drinks were before they were split, is read as both (an old command line, request or saved search).
    const levers = new Set(String(arg('levers', 'equip')).split(',').flatMap((x) => (x === 'all' ? LEVERS : x.trim() === 'consumables' ? ['foods', 'drinks'] : [x.trim()])).filter((x) => x !== 'pairs'));
    for (const l of levers) if (!LEVERS.includes(l)) throw new Error('unknown lever ' + l + '; levers: ' + LEVERS.join(','));
    // --export: the old single character export (an object with its `name`), or a map { "<player name>": <that player's export> }.
    // Levers that need a player's export never block a search: that player is skipped by the lever (result.skippedNoExport).
    const exportData = data.exportData ?? null;
    const exportMap = exportData && typeof exportData.name !== 'string' ? exportData : null;
    let budget = null, budgetSource;
    const budgetList = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.parseBudgetList)(arg('budgets', null) === true ? null : arg('budgets', null));
    if (arg('budget', null) !== null) { budget = Number(arg('budget')); budgetSource = 'typed'; }
    else if (exportData && !exportMap) { budget = exportData.coin; budgetSource = 'exporter coin'; if (!(budget >= 0)) throw new Error('exporter JSON has no coin'); }
    else if (Object.keys(budgetList).length) budgetSource = 'per player';
    else throw new Error('--budget, --budgets or --export required');
    if (Object.keys(budgetList).length && budget != null) budgetSource = `per player, else ${budgetSource}`;
    const budgets = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.resolveBudgets)(players, budgetList, budget ?? NaN);
    const maxPayback = Number(arg('max-payback', 0));
    if (!(maxPayback >= 0)) throw new Error('--max-payback: a number of days, 0 for no limit');

    const [probeK, probeH] = String(arg('probe', '1x50')).split('x').map(Number);
    const trigOpts = { owners: (0,_options_mjs__WEBPACK_IMPORTED_MODULE_27__.list)(arg('trigger-owners', null)), fixed: (0,_options_mjs__WEBPACK_IMPORTED_MODULE_27__.list)(arg('trigger-fixed', null)) };
    const userTrig = data.userTrig ?? {};
    let probeStore = null; // set by probeBase() before candidates are built
    let needStore = null; // set by needBase() before candidates are built: the party's food need per player (foodfill.mjs)
    const metric = (cp) => (goal === 'exp' ? cp.party.expPerHour : cp.party.profitAfterTaxPerDay);
    const setups0 = data.setups;
    const market = data.market; // the price snapshot's market table
    const pricer = (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.makePricer)(market);
    const t0 = Date.now();

    // ---- Run cache and pool ----
    // key -> Set of the seeds run for that setup that this search has asked for (`asked`): what pick() and the first look count. A run made ahead, or held by this
    // search's own record from before a stop, is in the cache only: it counts once the search asks for it, so every decision reads the seeds it would read if each round
    // ran alone, and a resumed search follows the uninterrupted one. The runs of another search's record (--cache-from, `shared`) count from the start.
    const seedIndex = new Map(), asked = new Set();
    const cache = new Map(); // key#seed -> { wallSeconds, hours, byHours: {h: metricsCheckpoint} }
    // --cache-from a.jsonl,b.jsonl: earlier runs.jsonl files read as well (never written), so a new search reuses
    // another search's runs of the same setups without copying them.
    for await (const r of runStore.load()) { put(r); if (r.shared) show(r.key, r.seed); }
    // The runs the record held when this process started (a resume's runs kept from before the stop): ensure() counts the ones a batch asks for (progress.runsKept).
    const fromRecord = new Set(cache.keys());
    // A resumed search's elapsed time goes on from where it stopped: the time the search's folder recorded (its last progress.json) plus this process's own.
    const elapsedBefore = Number((await runStore.readAux?.('progress.json'))?.elapsedSeconds) || 0;
    function put(r) {
        const id = r.key + '#' + r.seed;
        const prev = cache.get(id);
        if (prev && prev.hours >= r.hours) return;
        const byHours = {};
        for (const cp of r.checkpoints) byHours[Math.round(cp.simHours)] = cp;
        cache.set(id, { wallSeconds: r.wallSeconds, hours: r.hours, byHours });
    }
    function show(key, seed) {
        if (!seedIndex.has(key)) seedIndex.set(key, new Set());
        seedIndex.get(key).add(seed);
    }
    // The search asks for these runs: the ones in the cache count from here, the others once they land (ensure).
    function askFor(reqs) {
        for (const r of reqs) { const key = keyOf(r.ops), id = key + '#' + r.seed; asked.add(id); if (cache.has(id)) show(key, r.seed); }
    }
    // The key holds the prices file relative to the checkout, so runs cached in one worktree match in another.
    const keyOptions = (0,_runkey_mjs__WEBPACK_IMPORTED_MODULE_28__.keyOptionsOf)(options, settings.pricesKey, _gameData_mjs__WEBPACK_IMPORTED_MODULE_30__.RULES, settings.simVersion); // a test-rules run never matches a live one (runkey.mjs)
    // The snapshot's own time (marketplace.json timestamp, seconds) and where it came from, for result.json (not in the key).
    // "committed": a file of tools/calibration (the repo's saved snapshot); "snapshot": any other file, such as the one the
    // runner saves from the window's request.
    const pricesStamp = data.pricesTimestamp;
    const pricesMeta = { pricesTimestamp: Number.isFinite(pricesStamp) ? pricesStamp : null, pricesSource: keyOptions.prices.startsWith('tools/calibration/') ? 'committed' : 'snapshot' };
    const keys = new Map(); // the ops as text -> their run key: a round asks for the key of every seed it reads, and the rounds ahead ask again
    // The one run key (runkey.mjs): the places look keys its runs the same way.
    const keyOf = (ops) => { const s = JSON.stringify(ops); let k = keys.get(s); if (k === undefined) keys.set(s, k = (0,_runkey_mjs__WEBPACK_IMPORTED_MODULE_28__.runKey)(hash, setups0, ops, keyOptions)); return k; };
    const BOOK_LEVERS = ['abilitylevels', 'books'], booksOn = BOOK_LEVERS.some((l) => levers.has(l)) && goal === 'profit'; // the books stage (profit goal only: its rule is the payback)
    const allHours = [...new Set([...stages.map((s) => s.h), fin.h, ...(booksOn ? (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_12__.precisions)({ firstHours: booksFirstH, fullHours: fin.h }).map((x) => x.h) : [])])].sort((a, b) => a - b);
    let stoppedByTime = false;
    const wallLog = []; // per run actually made in this invocation
    // Per run the record held at the start (fromRecord) that a batch took instead of making it, counted the first time it is asked for (and again for more hours):
    // a resumed stage's Runs and Sim. hours count these with the runs it makes, so a replayed row shows what the search had at that point (stageCtx).
    const takenLog = [], takenHours = new Map();

    // ---- Progress (delivery design section 3): the stage, candidates left, runs of the current batch, seconds per run
    // measured, and the batch's time left from the measured core-seconds per sim hour. The batch is one stage (the
    // screen, a halving, a greedy step, the confirmation); later stages are not in etaSeconds (etaScope: 'stage').
    const progress = { stage: 'start', candidatesLeft: null, runsDone: 0, runsPlanned: 0, secondsPerRun: null, etaSeconds: null, etaScope: 'stage', elapsedSeconds: 0 };
    let batch = { hoursLeft: 0, wall: 0, done: 0 };
    // The runs of the pick checks, counted as distinct runs (a run is one arm on one seed; a run counted once is never counted again, a
    // cached run is done when it is counted): planned never drops and done never exceeds it. Shown as the part "Confirming the picks".
    // The same counts take every run of a Change's work between its race's end and its pick being taken or left out (checkOn, below): the trigger refinement,
    // the refined change's measurement, the original base the first step's single rows need, a budget-group race; a run is done once (doneIds).
    const sure = { planned: 0, done: 0, counted: new Set(), doneIds: new Set() };
    let partsTracker = null; // stacked parts (progress.mjs), created once the candidates are known
    const STAGE_FIELDS = ['round', 'phase', 'stageCandidates', 'stageContending', 'stagePaused', 'stageAcceptable', 'stageSeparate', 'stageDropped', 'stageBack', 'stageRuns', 'stageSimHours', 'roundsAhead', 'runsAhead', 'runsEnded', 'stageEnded', 'stageSkipped']; // the progress fields of a race stage
    // The end mark of a race stage outlives the race: the pick checks that follow report under the same stage name, and the row must stay done (no
    // stage buttons) through them. It goes when the next race starts, and at the confirmation and the end (they carry no stage field).
    const STAGE_END = ['stageEnded', 'stageSkipped'];
    let notConfirmedList = null; // result.notConfirmed once the report exists (read by report())
    let stageCtx = null; // the race stage's own counters (race() sets it, clears it at the stage's end): added to every progress message of the stage
    // The check of a Change (checkOn): while it is set, every progress message is that Change's check (stage 'confirming picks', checkingStage its race stage),
    // whatever runs, so its row reads "Checking the winner" with these runs counted, never "Done", until the pick is taken or left out (checkOff).
    let checkCtx = null;
    const checkOff = () => { checkCtx = null; };
    function report(patch = {}) {
        if (patch.stage === 'confirmation' || patch.stage === 'done') for (const k of STAGE_END) delete progress[k];
        if (patch.stage === 'confirmation' || patch.stage === 'done' || patch.stage === 'stopped') checkOff();
        Object.assign(progress, patch, stageCtx ? stageCtx() : {}, checkCtx ?? {});
        const wall = wallLog.reduce((a, r) => a + r.wallSeconds, 0), hours = wallLog.reduce((a, r) => a + r.h, 0);
        const left = progress.runsPlanned - progress.runsDone;
        progress.secondsPerRun = batch.done ? batch.wall / batch.done : wallLog.length ? wall / wallLog.length : null;
        progress.etaSeconds = left <= 0 ? 0 : hours ? Math.round((wall / hours) * batch.hoursLeft / Math.min(jobs, left)) : null;
        progress.elapsedSeconds = elapsedBefore + Math.round((Date.now() - t0) / 1000);
        if (sure.planned) { progress.picksPlanned = sure.planned; progress.picksDone = sure.done; }
        // The runs going at this moment (the run queue's): their count, and the candidates they belong to (ids, from the race's `owners`; a run no candidate owns, the base's, counts but has no id).
        progress.inFlight = { runs: flightRuns, ids: [...new Set([...flightKeys.keys()].map((k) => flightOwners?.get(k)).filter((id) => id !== undefined))] };
        if (partsTracker) progress.parts = partsTracker.sync(progress);
        outSink.progress(progress);
    }
    let flightRuns = 0, flightOwners = null; // runs in flight now; variant key -> candidate id of the batch that runs (ensure's `owners`)
    const flightKeys = new Map(); // variant key -> the runs of it in flight
    const madeAhead = new Set(); // the runs made ahead and not asked for yet
    const aheadLog = { done: 0, ended: 0, furthest: 0 }; // the race's runs made ahead of the pending round, those ended or dropped because their change left, the furthest round run
    let onLanded = null; // ensure's `onRun`, while it waits
    const taskOf = (key, r) => ({ variant: key, ops: r.ops, seed: r.seed, options, setupsDir, tag: r.tag, h: r.h, checkpoints: allHours.filter((x) => x <= r.h) });
    // A store that answers a promise (the page's) is written while the threads go on; ensure() and the search's end wait until every run so far is stored, and a
    // failed write ends the search with its error, as a failed write of the Node store does.
    const saving = new Set();
    let saveError = null;
    function save(rec) {
        const w = runStore.put(rec);
        if (typeof w?.then !== 'function') return;
        const p = w.then(() => {}, (e) => { saveError ??= e; }).then(() => saving.delete(p));
        saving.add(p);
    }
    async function saved() { while (saving.size) await Promise.all(saving); if (saveError) throw saveError; }
    // The one queue every run goes through (queue.mjs): the runs a decision waits for first, then the rounds ahead.
    const queue = (0,_queue_mjs__WEBPACK_IMPORTED_MODULE_25__.createRunQueue)({
        run: (t) => runPool.run(t), drop: (test) => runPool.drop(test), jobs,
        onStart(t) {
            flightRuns++; flightKeys.set(t.variant, (flightKeys.get(t.variant) || 0) + 1);
            if (t.round) aheadLog.furthest = Math.max(aheadLog.furthest, t.round);
            report();
        },
        onEnd(t, res, { ahead }) {
            flightRuns--; if ((flightKeys.get(t.variant) || 0) <= 1) flightKeys.delete(t.variant); else flightKeys.set(t.variant, flightKeys.get(t.variant) - 1);
            if (res === null) return; // the run was ended (a stop request killed the pool, a stage button dropped the runs in flight, or its change left): not stored
            const rec = { key: res.variant, seed: res.seed, hours: t.h, tag: t.tag, wallSeconds: res.wallSeconds, checkpoints: res.checkpoints }, id = t.variant + '#' + t.seed;
            save(rec);
            put(rec);
            if (asked.has(id)) show(t.variant, t.seed); else madeAhead.add(id);
            wallLog.push({ tag: t.tag, h: t.h, wallSeconds: res.wallSeconds });
            batch.wall += res.wallSeconds; batch.done++;
            if (ahead) { aheadLog.done++; report(); } else { batch.hoursLeft -= t.h; sureDone(id); report({ runsDone: progress.runsDone + 1 }); }
            onLanded?.();
        },
    });

    // reqs: [{ops, seed, h, tag}], run in the order given (tasks of equal length keep it). `onRun`: called after each finished run (the first
    // look of round 1 listens: it only reads the cache and the sink, it never feeds a choice).
    // `skippable` (the race's own batches): a press of one of the window's two stage buttons (stopSignal.done, 'accept' or 'skip') ends the batch at
    // once: the queue starts no new run, and every run in flight is ended (dropRuns, set here while the batch runs: stopSignal.press calls it); an ended
    // run is not stored (its compute is lost). The call then returns BY_USER (not false, which ends the whole search) when runs were left or ended.
    // `owners` (the race's batches): variant key -> the candidate id the runs of that variant belong to, for progress.inFlight.ids.
    // `ahead` (the race's batches): the rounds run ahead while this one is waited for, { plan: { depths, tasks(n) }, keeps(task) } (queue.mjs setAhead).
    // `more`: the same round's second batch, whose runs add to the round's counts (runsDone, runsPlanned).
    async function ensure(reqs, { onRun, skippable = false, owners = null, ahead = null, more = false } = {}) {
        const tasks = [], need = new Map(); // id -> task, at the longest length asked for that run
        let early = 0; // runs of this batch made ahead: done already
        for (const r of reqs) {
            await breathe();
            const key = keyOf(r.ops), id = key + '#' + r.seed;
            if (cache.get(id)?.byHours[r.h]) { if (fromRecord.has(id) && r.h > (takenHours.get(id) || 0)) { takenLog.push({ h: r.h - (takenHours.get(id) || 0) }); takenHours.set(id, r.h); } continue; }
            const t = need.get(id);
            if (t) { t.h = Math.max(t.h, r.h); continue; }
            need.set(id, { key, ops: r.ops, seed: r.seed, tag: r.tag, h: r.h });
        }
        for (const r of reqs) if (madeAhead.delete(keyOf(r.ops) + '#' + r.seed)) early++;
        askFor(reqs);
        for (const [id, r] of need) if (!cache.get(id)?.byHours[r.h]) tasks.push(taskOf(r.key, r)); // (one in flight ahead may have landed while this list was made)
        tasks.sort((a, b) => b.h - a.h); // longest first, so the last wave is short
        batch = { hoursLeft: tasks.reduce((a, t) => a + t.h, 0), wall: 0, done: 0 };
        if (checkCtx) planSure(reqs); // a Change's check: every run of its work counts on its row (planned once, a cached one done at once)
        // The runs of this batch the record already held when the search was resumed (kept from before the stop), of all the batch asks for. Only a batch that
        // kept some sets it; it names the stage and round it belongs to, so the window shows it on that row while that round runs (progress.mjs).
        const ids = new Set(reqs.map((r) => keyOf(r.ops) + '#' + r.seed)), kept = [...ids].filter((id) => fromRecord.has(id) && !need.has(id)).length;
        if (kept > 0) progress.runsKept = { kept, total: ids.size, stage: progress.stage, round: progress.round ?? null };
        if (ahead) aheadLog.ended += queue.setAhead(ahead.plan, ahead.keeps);
        report({ runsDone: (more ? progress.runsDone : 0) + early, runsPlanned: (more ? progress.runsPlanned : 0) + early + tasks.length });
        if (!tasks.length) return true;
        if (stopSignal.requested) { stoppedByTime = true; return false; }
        console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${nOf(tasks.length, 'run')}, ${tasks.reduce((a, t) => a + t.h, 0)} sim h`);
        const byUser = () => skippable && !!stopSignal.done, late = () => (Date.now() - t0) / 60000 >= maxMinutes;
        flightOwners = owners; onLanded = onRun;
        if (skippable) dropRuns = () => queue.clear();
        let got;
        try { got = await queue.until(tasks, () => byUser() || stopSignal.requested || late()); }
        finally { onLanded = null; if (skippable) dropRuns = null; }
        await saved();
        // A stop kills the runs in flight, and the time limit leaves runs not started: this batch is incomplete, the search ends (as it does for a stop asked during it).
        if (stopSignal.requested || (got.left && !byUser())) stoppedByTime = true;
        if (stoppedByTime) return false;
        return byUser() && (got.left || got.ended) ? BY_USER : true;
    }
    const BY_USER = Symbol('byUser'); // ensure(): a stage button ended the batch with runs left or ended (the stage ends, the search goes on)
    const val = (ops, seed, h) => metric(cache.get(keyOf(ops) + '#' + seed).byHours[h]);
    // The parts of a checkpoint (no new run, same cache); the readers and the buyer's net are in buyer.mjs.
    const cpOf = (ops, seed, h) => cache.get(keyOf(ops) + '#' + seed).byHours[h];
    // The change (variant minus base) and its error, by the same rule as the search's gain. `same`: the base's values on the
    // variant's own seeds, the gain's base (the error keeps `bs`, all the base's seeds).
    const diffStat = (vs, bs, same) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.diffStat)(vs, bs, errorRule, same);
    // The buyer's own payback in days: the price over (his share of the loot gain per user minus the change in his own supplies
    // spend); null unless that net and the price are above 0.
    const paybackOwnOf = (cost, sharedPerUser, supplies) => (goal === 'profit' ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(cost, sharedPerUser - supplies) : null);
    // The payback limit the picks are held to: the profit goal only (the other goals have no buyer's gain: 0 there, no limit).
    // The Payback limit the search applies (days): the user's, or with none (0) the horizon, HORIZON_DAYS (5 years: "no limit" is a cap of 5 years,
    // past which market prices alone have moved too far for a payback to mean anything). result.options.maxPaybackDays keeps the user's own value.
    const payLimit = goal === 'profit' ? (maxPayback > 0 ? maxPayback : _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.HORIZON_DAYS) : 0;
    const seedsFor = (k, off = 0) => Array.from({ length: k }, (_, i) => off + i + 1);
    // Seeds of k samples of a setup at h hours. Paired: the fixed list 1..k (approved 3.3). Unpaired (delta 4, his point
    // 23:14 BRT): any k runs of that setup that reach h, the lowest seeds first, and for the rest the next seeds that
    // setup never ran (a counter), so no run is duplicated. Search seeds stay below --confirm-seed-offset; the final
    // confirmation's "fresh" seeds are above it. Every run's seed is recorded in runs.jsonl.
    // `view` (the rounds ahead only): key -> Set of seeds taken as run at h, the ones the rounds before it will have asked for.
    function pick(ops, h, k, fresh = false, view = null) {
        const lo = fresh ? confirmOffset : 0;
        if (errorRule === 'paired') return seedsFor(k, lo);
        const key = keyOf(ops), hi = fresh ? sureOffset : confirmOffset, will = view?.get(key); // the pick checks' seeds (above sureOffset) are in neither block
        const ran = [...new Set([...(seedIndex.get(key) || []), ...(will || [])])].filter((x) => x > lo && x <= hi).sort((a, b) => a - b);
        const out = ran.filter((x) => will?.has(x) || cache.get(key + '#' + x).byHours[h]).slice(0, k);
        let next = Math.max(lo, ...ran) + 1;
        while (out.length < k) out.push(next++);
        return out;
    }
    const req = (ops, h, k, tag, fresh = false, view = null) => pick(ops, h, k, fresh, view).map((seed) => ({ ops, seed, h, tag }));
    // A variant's runs and, on exactly those seeds, the base's: the gain is the variant against the base on the same seeds ("Compare
    // on the same seeds"), so a base run the variant's seeds need that is not saved yet is run here. The base's own k x baseMult
    // seeds (the error) are requested separately.
    const reqPair = (baseOps, vOps, h, k, tag, fresh = false, view = null) => { const v = req(vOps, h, k, tag, fresh, view); return [...v, ...v.map((r) => ({ ops: baseOps, seed: r.seed, h, tag: 'base' }))]; };

    // ---- The pick check (his go 2026-11-11: confirm each pick before it joins the chain) ----
    // A pick is re-measured on fresh seeds (sureOffset + 1..) against the chain's state at that moment: the arm "chain so far" (baseOps)
    // and the arm "chain + this pick", the same seeds on both. The same seeds block serves every step, so one step's "chain + pick" arm
    // is the next step's "chain so far" arm and the run cache gives it for free.
    const sureSeeds = (k) => Array.from({ length: k }, (_, i) => sureOffset + i + 1);
    // The reading of k seeds per arm, by the search's own rules (the error rule, acceptBoth): the party's shared gain and the buyer's net.
    function freshRead(baseOps, c, k, h) {
        const vOps = [...baseOps, ...c.ops], seeds = sureSeeds(k), n = setups0.length;
        const vcp = seeds.map((s) => cpOf(vOps, s, h)), bcp = seeds.map((s) => cpOf(baseOps, s, h));
        let gain, se, net, netSe, accepted;
        if (goal === 'profit') {
            ({ gain, se } = diffStat(vcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf), bcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf)));
            ({ net, se: netSe } = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.buyerNet)(vcp, bcp, c.player, n, errorRule, z));
            accepted = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.acceptBoth)(gain, se, net, netSe, z);
        } else {
            ({ gain, se } = diffStat(vcp.map(metric), bcp.map(metric)));
            accepted = gain > 0 && gain >= z * se;
        }
        // The smallest gain worth showing, in the deciding figure's unit (sure.mjs `floor`): the elimination bar's own function (barsFrom) at
        // minGainPct on this reading's base arm, summed over the buyers (a budget group's buyer is a list).
        const buyers = Array.isArray(c.player) ? c.player : [c.player ?? players[0]], bars = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.barsFrom)(bcp, { players: buyers, n, goal, metric, fraction: minGainPct / 100 });
        const floor = goal === 'profit' ? buyers.reduce((a, p) => a + (bars.get(p) ?? 0), 0) : bars.get(buyers[0]) ?? 0;
        return { seeds: k, seedFrom: seeds[0], seedTo: seeds[k - 1], hours: h, gain, se, gainPerUser: gain / n, sePerUser: se / n, ...(goal === 'profit' ? { buyerNet: net, buyerNetSe: netSe } : {}), accepted, floor };
    }
    // Runs the check (sure.mjs: 16 seeds per arm, more while it is neither confirmed, a loss nor too small to matter, up to 64). Returns { passed, fresh, ending },
    // or null when the time limit or a stop ended the runs.
    // `who` ({ index, of }, foods and drinks only): which player's pick this is of how many are checked in the stage; the row of the stage shows "player N of M".
    // The runs of a check at k seeds per arm: the start's arm and the pick's arm, same seeds.
    const sureReqs = (baseOps, c, k, h) => sureSeeds(k).flatMap((seed) => [{ ops: baseOps, seed, h, tag: 'sure' }, { ops: [...baseOps, ...c.ops], seed, h, tag: 'sure' }]);
    // A run is planned once; a cached one is done at once. A planned run is done once (sureDone), whichever batch runs it.
    function planSure(reqs) {
        for (const r of reqs) {
            const id = keyOf(r.ops) + '#' + r.seed;
            if (sure.counted.has(id)) continue;
            sure.counted.add(id); sure.planned++;
            if (cache.get(id)?.byHours[r.h]) sureDone(id);
        }
    }
    function sureDone(id) { if (sure.counted.has(id) && !sure.doneIds.has(id)) { sure.doneIds.add(id); sure.done++; } }
    // The check of a Change, shown on its race stage's row (`at`, progress.checkingStage) with the change it checks (`what`) and, for foods and drinks, which
    // player's (`who`): the one path for a pick check and for every other run of that Change's work after its race ended (checkCtx, report()).
    function checkOn(label, at, what, who = null) {
        checkCtx = { stage: 'confirming picks', candidatesLeft: 0, checking: label, checkingWho: who, checkingStage: at, checkingWhat: what };
        report();
    }
    // One measurement of a check (confirmPick and measureSet, one code flow): the runs of k seeds per arm, `against` and `against` + c's ops, planned
    // and run, with the check shown on the progress row; false when a stop or the time limit ended them. Its log line: checkLine.
    async function measureArms(against, c, k, h, label, who = null, at = label, what = null) {
        checkOn(label, at, what, who);
        return !!await ensure(sureReqs(against, c, k, h));
    }
    const checkLine = (label, what, k, fresh, withBuyer) => console.log(`  ${label} check of ${what}: ${k} seeds per arm, gain ${fmt(fresh.gain)} ± ${fmt(fresh.se)}${withBuyer && goal === 'profit' ? `, buyer ${fmt(fresh.buyerNet)} ± ${fmt(fresh.buyerNetSe)}` : ''}, ${ENDING_LOG[(0,_sure_mjs__WEBPACK_IMPORTED_MODULE_21__.verdict)(fresh, k, { z, goal })] ?? 'not decided yet'}`);
    const ENDING_LOG = { pass: 'passes', loss: 'a loss', small: `too small to matter (under ${minGainPct} % of the buyer's profit)`, unsure: 'too small to tell' };
    // A change a check left out, as the result and the progress record carry it: its ending (sure.mjs LEFT_OUT_ENDINGS, or 'slow') and the range it
    // is shown with (sure.mjs rangeOf: the buyer's gain per day on the profit goal, per user on another; floor = the smallest gain worth showing).
    const checkOf = (fresh, ending) => (fresh ? { ending, range: (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_21__.rangeOf)(fresh, { z, goal, n: setups0.length }) } : { ending });
    // The change under check, as the window names it on its row (progress.checkingWhat): the candidate's player and desc, the result's own wording.
    const whatOf = (list) => { const ps = [...new Set(list.map((c) => c.player).filter(Boolean))]; return { player: ps.length === 1 ? ps[0] : null, desc: list.map((c) => c.desc).join(' + ') }; };
    // A row's winner that its check left out (the one path, a lone pick's or a set's): the progress record names the row's stage (checkFailed.stage), the
    // change and the check's two figures, so the row says which winner was left out while its search goes on (progress.mjs keeps every one per row).
    function leftOutByCheck(at, list, fresh, ending) {
        report({ checkFailed: { stage: at, ...whatOf(list), ...checkOf(fresh, ending), goal, seeds: fresh?.seeds ?? null, gainPerUser: fresh?.gainPerUser ?? null, sePerUser: fresh?.sePerUser ?? null, ...(Number.isFinite(fresh?.buyerNet) ? { buyerNet: fresh.buyerNet, buyerNetSe: fresh.buyerNetSe } : {}) } });
    }
    // `at`: the race stage whose row the check is drawn on (progress.checkingStage): 'foods', 'drinks', 'screen' or 'greedy step n'.
    async function confirmPick(baseOps, c, fin, label, who, at = label) {
        const got = await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_21__.checkPick)(async (k) => {
            if (!await measureArms(baseOps, c, k, fin.h, label, who ?? null, at, whatOf([c]))) return null;
            const fresh = freshRead(baseOps, c, k, fin.h);
            checkLine(label, c.desc, k, fresh, true);
            return fresh;
        }, { z, goal, cost: c.cost.cost, maxPayback: payLimit });
        if (got && !got.passed) leftOutByCheck(at, [c], got.fresh, got.ending);
        return got;
    }

    // The reading of a set accepted together (sure.mjs checkSet): base + every `variant` member's ops against base + every `against` member's ops, on
    // k confirm seeds per arm, the same runs and freshRead as a pick check (the store key is the applied setup, so members of different slots in any
    // order are one arm). Its accept rule is per buyer (each player who buys a member of variant not in against): freshRead's own acceptBoth for him,
    // and the payback limit on his own cost; its buyer's figure is the weakest buyer's (net over error), so sure.mjs verdict reads it unchanged.
    const setOps = (list) => list.flatMap((m) => m.ops);
    function measureSet(baseOps, fin, label, at = label) {
        return async (variant, against, k) => {
            const aOps = [...baseOps, ...setOps(against)], added = variant.filter((m) => !against.includes(m)), one = { ops: setOps(added), cost: { cost: 0 } };
            if (!await measureArms(aOps, one, k, fin.h, label, null, at, whatOf(variant))) return null;
            const buyers = [...new Set(added.map((m) => m.player))];
            const reads = buyers.map((p) => ({ p, cost: added.filter((m) => m.player === p).reduce((a, m) => a + Math.max(m.cost.cost, 0), 0), r: freshRead(aOps, { ...one, player: p }, k, fin.h) }));
            const weakest = reads.reduce((a, x) => (goal !== 'profit' || !a || x.r.buyerNet / (x.r.buyerNetSe || 1) < a.r.buyerNet / (a.r.buyerNetSe || 1) ? x : a), null);
            const fresh = { ...weakest.r, accepted: reads.every((x) => x.r.accepted && (goal !== 'profit' || !(0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.overPaybackLimit)(x.cost, x.r.buyerNet, payLimit))), ...(goal === 'profit' ? { buyers: Object.fromEntries(reads.map((x) => [x.p, { buyerNet: x.r.buyerNet, buyerNetSe: x.r.buyerNetSe, cost: x.cost }])) } : {}) };
            checkLine(label, `${added.map((m) => m.desc).join(' + ')}${against.length ? ` over ${against.map((m) => m.desc).join(' + ')}` : ''}`, k, fresh, false);
            return fresh;
        };
    }

    // ---- Candidates ----
    const COMBAT_SLOTS = ['head', 'body', 'legs', 'feet', 'hands', 'main_hand', 'two_hand', 'off_hand', 'pouch', 'back', 'neck', 'earrings', 'ring', 'trinket', 'charm'];
    const slotItem = (setups, p, slot) => setups.find((s) => s.name === p).player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + slot);
    const meetsReq = (setup, item) => (item.equipmentDetail.levelRequirements || []).every((r) => (setup.player[r.skillHrid.split('/').pop() + 'Level'] ?? 0) >= r.level);
    // Market swaps no better on any combat stat (dominated.mjs): never offered, listed in result.json `dominated`.
    const dominated = [], dominatedKeys = new Set();
    // Enhancement steps on a worn item that is not best in slot (bestinslot.mjs): never offered, listed in result.json `notBestInSlot`.
    const notBest = [], notBestKeys = new Set();
    // Changes that do not fit the player's combat style or element (stylefit.mjs): never offered, listed in result.json
    // `otherStyle` (each with why: `bound`, and what the player wants: `wants`). Gear: market swaps, owned items and enhance
    // steps on a held piece (styleDrop); abilities: swaps, books and level steps on a held ability (abilityDrop here,
    // levers/houses.mjs through leaveOut).
    const otherStyle = [], otherStyleKeys = new Set();
    function leaveOut(entry) {
        if (!otherStyleKeys.has(entry.desc)) { otherStyleKeys.add(entry.desc); otherStyle.push(entry); }
    }
    function styleDrop(fit, item, rec) {
        const bound = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_18__.misfit)(item, fit);
        if (!bound) return false;
        leaveOut({ ...rec, bound, wants: fit });
        return true;
    }
    function abilityDrop(fit, ability, rec) {
        const bound = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_18__.abilityMisfit)(ability, fit);
        if (!bound) return false;
        leaveOut({ ...rec, bound, wants: fit });
        return true;
    }

    // Charms change only EXP, so a profit goal leaves them out (phase 1 measured exactly zero for every charm, docs
    // what-if/phase-1.md in the private repo); --charms keeps them. An EXP goal keeps them.
    const charmsOn = goal === 'exp' || arg('charms', false) === true;
    // Each candidate names the groups it changes (`<player>:<slot>`, `:food<i>`, `:drink<i>`, `:ability<i>`); after a
    // greedy step, candidates touching the accepted change's groups are rebuilt from the new setup.
    // An id names what the change ends at (`head=crimson_helmet+6`, `house:dojo=5`, `order=2:fireball/3:entangle`), never the way from the
    // setup of the moment ("one level up"): the search keeps ids over its steps (a refused change, the changes still in the race, the
    // lists of the report), and after a step the same way would name another change.
    // An empty slot offers the market items of the slot's own type at +0 (cost = the buy price, nothing sold), through the same swap
    // loop below (pricer.swap with no old item). The weapon slots are left alone while any of them holds a weapon (a two-hand weapon
    // empties the main and off hand; a main-hand weapon leaves the two-hand slot empty), and the two-hand slot is never filled here.
    function emptySlotOpen(setups, p, slot) {
        if (slot === 'two_hand') return false;
        if (slot === 'main_hand' || slot === 'off_hand') return !slotItem(setups, p, 'two_hand');
        return true;
    }
    // The purchases the chosen steps have made so far, one per changed equipment slot (prices.mjs bookPurchases): a change to a slot already changed is
    // priced as bought instead of the earlier item.
    let purchases = {};
    function candidatesFor(setups, p, slots) {
        const s = setups.find((x) => x.name === p), out = [], fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_18__.playerFit)(s, itemDetailMap);
        for (const slot of slots) {
            if (slot === 'charm' && !charmsOn) continue;
            const it = slotItem(setups, p, slot);
            if (!it && !(swapsOn && emptySlotOpen(setups, p, slot))) continue;
            const name = it ? it.itemHrid.split('/').pop() : 'empty';
            const worn = it ? { item: it.itemHrid, level: it.enhancementLevel } : null, priceOf = (item, level) => (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.slotPrice)(pricer, purchases[`${p}:${slot}`], worn, { item, level });
            const bar = it ? barOf(itemDetailMap[it.itemHrid], itemDetailMap) : null;
            for (const to of it ? (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.upgradeLevels)(pricer, it.itemHrid, it.enhancementLevel, maxUp, upAllListed) : []) {
                const d = to - it.enhancementLevel, id = `${p}:${slot}=${name}+${to}`, desc = `${p} ${slot} ${name} +${it.enhancementLevel} -> +${it.enhancementLevel + d}`;
                if (styleDrop(fit, itemDetailMap[it.itemHrid], { id, player: p, kind: 'equip', slot, desc, from: { item: it.itemHrid, level: it.enhancementLevel }, to: { item: it.itemHrid, level: it.enhancementLevel + d } })) continue;
                if (bar) {
                    if (!notBestKeys.has(desc)) { notBestKeys.add(desc); notBest.push({ id, player: p, kind: 'equip', slot, desc, from: { item: it.itemHrid, level: it.enhancementLevel }, to: { item: it.itemHrid, level: to }, reason: bar }); }
                    continue;
                }
                const c = priceOf(it.itemHrid, to);
                out.push({ id, kind: 'equip', groups: [`${p}:${slot}`], player: p, slot, monotone: true, desc, ops: [{ op: 'enhance', player: p, slot, delta: d }], cost: c });
            }
            if (!swapsOn) continue;
            const type = it ? itemDetailMap[it.itemHrid]?.equipmentDetail?.type : '/equipment_types/' + slot;
            const was = it ? `${name} +${it.enhancementLevel}` : 'empty';
            for (const item of Object.values(itemDetailMap)) {
                if (item.hrid === it?.itemHrid || item.equipmentDetail?.type !== type || !meetsReq(s, item)) continue;
                for (const L of (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.swapLevelsOf)(pricer, item.hrid, it ? it.enhancementLevel : null, swapLevels, swapAllListed)) {
                    const alone = pricer.swap(it?.itemHrid ?? null, it?.enhancementLevel ?? 0, item.hrid, L); // against the item the slot shows, also one picked earlier: which swaps are offered does not depend on the slot's purchases
                    if (!alone.known) continue; // no seller at this level: not a market swap
                    if (alone.cost <= 0 && !sellDown) continue; // frees gold: a sell-down, dropped (design 4.3 item 2)
                    const c = priceOf(item.hrid, L);
                    const id = `${p}:${slot}=${item.hrid.split('/').pop()}+${L}`, desc = `${p} ${slot} ${was} -> ${item.hrid.split('/').pop()} +${L}`;
                    if (styleDrop(fit, item, { id, player: p, kind: 'equip', slot, desc, from: it ? { item: it.itemHrid, level: it.enhancementLevel } : null, to: { item: item.hrid, level: L } })) continue;
                    if (it && (0,_dominated_mjs__WEBPACK_IMPORTED_MODULE_15__.isDominatedSwap)(itemDetailMap[it.itemHrid], it.enhancementLevel, item, L)) {
                        if (!dominatedKeys.has(desc)) { dominatedKeys.add(desc); dominated.push({ id, player: p, kind: 'equip', slot, desc, from: { item: it.itemHrid, level: it.enhancementLevel }, to: { item: item.hrid, level: L } }); }
                        continue;
                    }
                    out.push({ id, kind: 'equip', groups: [`${p}:${slot}`], player: p, slot, monotone: false, desc, ops: [{ op: 'equip', player: p, slot, item: item.hrid, level: L }], cost: c });
                }
            }
        }
        return out;
    }

    // ---- Phase 2 levers (design 1.1-1.3, 3.6 item 2): loadout tweaks, no gold cost ----
    const short = (h) => h.split('/').pop();
    const FREE = (path, note = '') => ({ cost: 0, known: true, path, note });
    const exportFor = (p) => (exportMap ? (exportMap[p] && typeof exportMap[p] === 'object' ? exportMap[p] : null) : exportData && exportData.name === p ? exportData : null);
    // The players a lever skipped for want of their export: lever -> Set(player). The levers that need it: owned, abilities
    // (swaps) and books. Ability levels have a labelled upper-bound cost without it and never skip.
    const skippedNoExport = new Map();
    const skipNoExport = (lever, p) => { if (!skippedNoExport.has(lever)) skippedNoExport.set(lever, new Set()); skippedNoExport.get(lever).add(p); };
    const skippedGroup = () => [...skippedNoExport].map(([lever, ps]) => ({ lever, players: [...ps] }));
    const hasAsk = (h) => market[h]?.['0']?.a > 0; // a consumable with no ask has no expense price (engine.mjs metrics uses 500)
    const combatUse = (it) => it.consumableDetail?.usableInActionTypeMap?.['/action_types/combat'];
    const FOODS = Object.values(itemDetailMap).filter((it) => it.categoryHrid === '/item_categories/food' && combatUse(it) && hasAsk(it.hrid)).map((it) => it.hrid);
    const DRINKS = Object.values(itemDetailMap).filter((it) => it.categoryHrid === '/item_categories/drink' && combatUse(it) && hasAsk(it.hrid)).map((it) => it.hrid);
    // Open food and drink slots, as setupDto.mjs gates them (the pouch): fill every slot and count what the DTO keeps.
    async function consumableSlots(setups, p) {
        const t = structuredClone(setups), i = t.findIndex((x) => x.name === p);
        t[i].food = { '/action_types/combat': FOODS.slice(0, 3).map((h) => ({ itemHrid: h })) };
        t[i].drinks = { '/action_types/combat': DRINKS.slice(0, 3).map((h) => ({ itemHrid: h })) };
        const d = (await buildDtos(t))[i];
        return { food: d.food.filter(Boolean).length, drink: d.drinks.filter(Boolean).length };
    }
    // Foods and drinks are decided before the rest of the search (Stage F, Stage D in main()), each as whole fillings of every open
    // slot of a player: foods from the party's measured need (foodfill.mjs), drinks from the pruned drink pool (drinkfill.mjs). The
    // rest of the search has no food or drink candidates. `setups` are the setups the filling is built on (the baseline so far).
    const typeOf = (h) => (0,_consumables_mjs__WEBPACK_IMPORTED_MODULE_2__.consumableType)(itemDetailMap[h]);
    const slotList = async (setups, p, kind) => {
        const s = setups.find((x) => x.name === p), n = (await consumableSlots(setups, p))[kind === 'food' ? 'food' : 'drink'];
        return { s, list: Array.from({ length: n }, (_, i) => s[kind === 'food' ? 'food' : 'drinks']['/action_types/combat']?.[i]?.itemHrid || null) };
    };
    async function foodStageCands(setups, p) {
        const { s, list } = await slotList(setups, p, 'food');
        return foodCands(s, p, list);
    }
    const drinkStats = {}; // player -> pruning counts of Stage D (result.drinkPruning)
    async function drinkStageCands(setups, p) {
        const { s, list } = await slotList(setups, p, 'drink');
        const { cands, stats } = (0,_drinkfill_mjs__WEBPACK_IMPORTED_MODULE_5__.drinkFillCands)(p, { items: itemDetailMap, market, baseline: list, setup: s, goal });
        const r = stats.byRule;
        console.log(`${p} drinks: ${stats.style} style, ${stats.table} drinks with an ask; dropped by main stat ${r.a}, basic attack ${r.b}, profit/exp ${r.c}, dominance ${r.d}; ${stats.kept.length} kept of ${stats.types} types; ${stats.fillings} fillings`);
        drinkStats[p] = { style: stats.style, table: stats.table, dropped: stats.byRule, kept: stats.kept.length, types: stats.types, fillings: stats.fillings };
        return cands;
    }
    function foodCands(s, p, baseline) {
        const need = needStore?.mean[p];
        if (!need) return [];
        const { cands, stats: st } = (0,_foodfill_mjs__WEBPACK_IMPORTED_MODULE_3__.foodFillCands)(p, { items: itemDetailMap, market, baseline, triggerMap: s.triggerMap, need });
        const f = (x) => Math.round(x);
        console.log(st.qualify ? `${p} food: need ${f(need.hp)} HP and ${f(need.mp)} MP per hour; ${st.dominated} of ${st.foods} foods dominated; ${st.qualify} fillings qualify; ${st.left} left after the cheapest 3 per type (current foods kept, the current filling left out)`
            : `${p} food: need ${f(need.hp)} HP and ${f(need.mp)} MP per hour; no filling qualifies, no food-fill candidates`);
        return cands;
    }
    // The need: HP and MP per hour the base party gets from its foods (engine.mjs measureNeed), kept in <out>/need.json for
    // this base and these seeds, like probe.json.
    const NEED_SEEDS = seedsFor(3), NEED_HOURS = 20;
    async function needBase() {
        const key = keyOf([]), n0 = await runStore.readAux('need.json');
        if (n0) { const n = n0; if (n.key === key && n.hours === NEED_HOURS && JSON.stringify(n.seeds) === JSON.stringify(NEED_SEEDS)) return n; }
        const t1 = Date.now(), m = await measureNeed({ ...options, setups: setups0, seeds: NEED_SEEDS, hours: NEED_HOURS, breathe });
        console.log(`need: ${NEED_SEEDS.length} seeds x ${NEED_HOURS} h, ${((Date.now() - t1) / 1000).toFixed(0)} s`);
        const n = { key, ...m };
        await runStore.writeAux('need.json', n);
        return n;
    }
    // Swaps to an item in the exporter's inventory: no gold cost; selling it instead is its only price (after tax).
    // The hands are one place: a two-hand weapon empties the main and the off hand, a main-hand weapon empties the two-hand slot (its row
    // changes all three groups, so the off hand is offered its items once the step is taken), and an off-hand item waits while a two-hand
    // weapon is worn (emptySlotOpen, the market swaps' rule): alone it would leave the player with no weapon.
    function ownedCands(setups, p, slots) {
        const ex = exportFor(p);
        if (!ex) return [];
        const s = setups.find((x) => x.name === p), out = [], seen = new Set(), fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_18__.playerFit)(s, itemDetailMap);
        for (const inv of ex.inventory || []) {
            const item = itemDetailMap[inv.itemHrid], type = item?.equipmentDetail?.type?.split('/').pop();
            if (!type || !meetsReq(s, item)) continue;
            const L = inv.enhancementLevel || 0, key = inv.itemHrid + '+' + L;
            if (seen.has(key)) continue;
            seen.add(key);
            const twoHand = type === 'two_hand', wornTwo = slotItem(setups, p, 'two_hand'), overTwo = type === 'main_hand' && !!wornTwo;
            if (type === 'off_hand' && !emptySlotOpen(setups, p, type)) continue;
            const slot = twoHand ? 'main_hand' : type; // a two-hand weapon replaces the main hand and empties the off hand
            if (!slots.includes(slot) || (slot === 'charm' && !charmsOn)) continue;
            const it = slotItem(setups, p, slot) || (twoHand || overTwo ? wornTwo : null);
            if (it && it.itemHrid === inv.itemHrid && it.enhancementLevel === L) continue;
            const desc = `${p} ${slot} ${it ? short(it.itemHrid) + ' +' + it.enhancementLevel : 'empty'} -> owned ${short(inv.itemHrid)} +${L}`;
            if (styleDrop(fit, item, { id: `${p}:${slot}=own:${short(inv.itemHrid)}+${L}`, player: p, kind: 'owned', slot, desc, from: it ? { item: it.itemHrid, level: it.enhancementLevel } : null, to: { item: inv.itemHrid, level: L } })) continue;
            const sale = pricer.sell(inv.itemHrid, L);
            const note = sale.noBuyer ? 'owned; no buyer' : `owned; selling it instead: ${fmt(sale.value)} ${_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL}`;
            const ops = twoHand ? [{ op: 'unequip', player: p, slot: 'main_hand' }, { op: 'unequip', player: p, slot: 'off_hand' }, { op: 'equip', player: p, slot: 'two_hand', item: inv.itemHrid, level: L }]
                : [...(overTwo ? [{ op: 'unequip', player: p, slot: 'two_hand' }] : []), { op: 'equip', player: p, slot, item: inv.itemHrid, level: L }];
            const groups = twoHand || overTwo ? [`${p}:main_hand`, `${p}:off_hand`, `${p}:two_hand`] : [`${p}:${slot}`];
            out.push({ id: `${p}:${slot}=own:${short(inv.itemHrid)}+${L}`, kind: 'owned', groups, player: p, slot, monotone: false, desc, ops, cost: { ...FREE('owned', note), ...(0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.ownedInstead)(purchases, groups) } });
        }
        return out;
    }
    // Swaps to a learned ability at its learned level (slot 0 takes special abilities only, src/main.js:807-812), and
    // every order of the other slots.
    function abilityCands(setups, p, withSwaps, withOrder) {
        const s = setups.find((x) => x.name === p), out = [], ex = exportFor(p), fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_18__.playerFit)(s, itemDetailMap);
        const ab = s.abilities || [], open = (i) => (s.player.intelligenceLevel ?? 0) >= _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_31__[i + 1];
        const name = (a) => (a?.abilityHrid ? short(a.abilityHrid) + ' ' + a.level : 'empty');
        if (withSwaps && ex) {
            const held = new Set(ab.map((a) => a?.abilityHrid).filter(Boolean));
            // Nothing to buy; the books the search bought for the ability this one takes out are not bought after all (levers/houses.mjs booksChange).
            const owned = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_10__.ownedAbilities)(setups0.find((x) => x.name === p), ex.learnedAbilities), bookPrice = (h) => pricer.buy(h, 0).cost;
            const swapCost = (after) => { const c = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_10__.booksChange)(ab, after, owned, bookPrice); return { ...FREE('learned'), ...(c.insteadOf ? { cost: c.cost, spend: c.spend, insteadOf: c.insteadOf } : {}) }; };
            for (let i = 0; i < 5; i++) {
                if (!open(i)) continue;
                for (const l of ex.learnedAbilities || []) {
                    if (held.has(l.abilityHrid) || !abilityDetailMap[l.abilityHrid] || !!abilityDetailMap[l.abilityHrid].isSpecialAbility !== (i === 0)) continue;
                    const id = `${p}:ability${i}=${short(l.abilityHrid)}`, desc = `${p} ability ${i + 1} ${name(ab[i])} -> ${short(l.abilityHrid)} ${l.level}`;
                    if (abilityDrop(fit, l.abilityHrid, { id, player: p, kind: 'ability', slot: `ability${i}`, desc, from: ab[i]?.abilityHrid ? { ability: ab[i].abilityHrid, level: ab[i].level } : null, to: { ability: l.abilityHrid, level: l.level } })) continue;
                    out.push({ id, kind: 'ability', groups: [`${p}:ability${i}`], player: p, monotone: false, desc, ops: [{ op: 'ability', player: p, index: i, ability: l.abilityHrid, level: l.level }], cost: swapCost(ab.map((a, j) => (j === i ? { abilityHrid: l.abilityHrid, level: l.level } : a))) });
                }
            }
        }
        if (withOrder) {
            const slots = [1, 2, 3, 4].filter((i) => open(i) && ab[i]?.abilityHrid);
            const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, k) => perms([...a.slice(0, k), ...a.slice(k + 1)]).map((r) => [x, ...r])));
            for (const pm of perms(slots)) {
                const order = [0, 1, 2, 3, 4];
                slots.forEach((slot, k) => { order[slot] = pm[k]; });
                const moved = order.map((j, i) => (j !== i ? i : -1)).filter((i) => i >= 0);
                if (!moved.length) continue;
                out.push({ id: `${p}:order=${moved.map((i) => `${i + 1}:${short(ab[order[i]].abilityHrid)}`).join('/')}`, kind: 'order', groups: moved.map((i) => `${p}:ability${i}`), player: p, monotone: false, desc: `${p} ability order ${order.slice(1).map((j) => name(ab[j]).split(' ')[0]).join(', ')}`, ops: [{ op: 'abilityOrder', player: p, order }], cost: FREE('loadout tweak') });
            }
        }
        return out;
    }
    const raceLevers = new Set([...levers].filter((l) => !BOOK_LEVERS.includes(l)));
    function allCandidates(setups, p) {
        // An export may carry only the items or only the learned abilities: each lever skips a player whose export lacks the list it reads.
        for (const [l, list] of [['owned', 'inventory'], ['abilities', 'learnedAbilities'], ['books', 'learnedAbilities']]) if (levers.has(l) && !Array.isArray(exportFor(p)?.[list])) skipNoExport(l, p);
        return [
            ...(levers.has('equip') ? candidatesFor(setups, p, openSlots) : []),
            ...(levers.has('owned') ? ownedCands(setups, p, openSlots) : []),
            ...abilityCands(setups, p, levers.has('abilities'), levers.has('order')),
            ...(0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_10__.upgradeCands)(setups.find((x) => x.name === p), p, raceLevers, { arg, pricer, ex: exportFor(p), base: setups0.find((x) => x.name === p), onDrop: leaveOut }), // ability books and switches: the books stage alone judges them (search())
            ...(levers.has('triggers') ? (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.triggerCands)(setups.find((x) => x.name === p), p, probeStore, { ...trigOpts, user: userTrig[p] }) : []),
            ...(levers.has('skills') ? (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_9__.skillCands)(setups, p, skillOpts) : []),
            ...(levers.has('shrines') ? (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_13__.shrineCands)(setups.find((x) => x.name === p), p, { pricer, ...shrineOpts }) : []),
        ];
    }

    // Every player's candidates, in party order (`of`: one player's).
    async function candsOfAll(of) {
        const out = [];
        for (const p of players) { out.push(...await of(p)); await breathe(); }
        return out;
    }

    // The trigger counter (design 3.5 item 2): runs of the baseline (the original base with the chosen foods and drinks, so the
    // counter and the food-trigger candidates see the new foods) with the probe, cut to percentiles, kept in <out>/probe.json
    // for this baseline. Each probe run must equal the plain run of the same seed (the probe only observes): it is checked
    // against the cached plain run when there is one (tools/test/whatif-triggers.mjs checks it on a generic party).
    async function probeBase(baseOps) {
        const key = keyOf(baseOps), setupsB = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps), p0 = await runStore.readAux('probe.json');
        if (p0) { const p = p0; if (p.key === key && p.k === probeK && p.h === probeH) return p.store; }
        const stores = [];
        for (const seed of seedsFor(probeK)) {
            const t1 = Date.now();
            const res = await probeRun({ ...options, setups: setupsB, seed, checkpoints: [probeH], breathe, players });
            const cached = cache.get(key + '#' + seed)?.byHours[probeH];
            if (cached && JSON.stringify(cached) !== JSON.stringify(res.checkpoints[0])) throw new Error(`probe changed the run of seed ${seed}: the counter must only observe`);
            console.log(`probe seed ${seed} ${probeH} h: ${((Date.now() - t1) / 1000).toFixed(0)} s, ${cached ? 'equal to the cached plain run' : 'no cached plain run to compare'}`);
            stores.push(res.probe);
        }
        const store = (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.mergeProbes)(stores);
        await runStore.writeAux('probe.json', { key, k: probeK, h: probeH, store });
        return store;
    }
    const openSlots = onlySlots || COMBAT_SLOTS;

    // ---- Estimates ----
    function estimate(baseOps, c, st, baseSeeds) {
        const vOps = [...baseOps, ...c.ops], vSeeds = pick(vOps, st.h, st.k), bSeeds = pick(baseOps, st.h, baseSeeds);
        const vs = vSeeds.map((i) => val(vOps, i, st.h));
        const bs = bSeeds.map((i) => val(baseOps, i, st.h));
        // The gain's base: the base on exactly the variant's seeds (its error keeps all of `bs`).
        const bsSame = vSeeds.map((i) => val(baseOps, i, st.h));
        const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        let gain, se, df;
        ({ gain, se, df } = diffStat(vs, bs, bsSame)); // the search's one rule (buyer.mjs diffStat): its error and degrees of freedom feed the race's cuts
        const vcp = vSeeds.map((i) => cpOf(vOps, i, st.h)), bcp = bSeeds.map((i) => cpOf(baseOps, i, st.h)), bcpSame = vSeeds.map((i) => cpOf(baseOps, i, st.h));
        const shared = diffStat(vcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf), bcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf), bcpSame.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf)), own = diffStat(vcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, c.player)), bcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, c.player)), bcpSame.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, c.player)));
        // The party figure on the profit goal is the shared loot gain only, with no one's food or drink in it (Owner: "Gain is per
        // party, cost is per person"). Another goal keeps its own metric and the party test.
        if (goal === 'profit') ({ gain, se, df } = shared);
        const cost = c.cost.cost;
        const g = c.monotone ? Math.max(gain, 0) : gain; // a monotone lever can only help (3.2 item 1): rank by its size
        const payback = goal === 'profit' && gain > 0 && cost > 0 ? cost / gain : null;
        const acceptedParty = gain > 0 && gain >= z * se; // a zero gain (an EXP-only charm on a profit goal) is never accepted
        // The buyer's net (profit goal): per run q = the party's loot per user minus the buyer's own supplies; the net and its
        // error are the search's own rule on that one series (never the loot error plus the supplies error: they are correlated).
        // Accepted by acceptBoth: one of the party's shared gain and the buyer's net is at least z errors above 0 and the other is not
        // below -(z/2) errors. Another goal keeps the party test and the party score as they were.
        let net, netSe, netSeSame, netDf, accepted = acceptedParty, score;
        if (goal === 'profit') {
            ({ net, se: netSe, seSame: netSeSame, df: netDf } = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.buyerNet)(vcp, bcp, c.buyers ?? c.player, setups0.length, errorRule, z, bcpSame)); // a budget group: its buyers' summed net
            accepted = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.acceptBoth)(gain, se, net, netSe, z);
            score = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.scoreOf)(net, cost, c.monotone); // 1 / the buyer's payback
        } else score = cost <= 0 ? (g > 0 ? Infinity : g) : g / cost;
        const judged = judgeFood(c, vcp, bcp, bcpSame);
        return { judged, stage: `${st.k}x${st.h}`, seeds: vSeeds, baseSeeds: bSeeds, gain, se, df, shared, own, ...(goal === 'profit' ? { net, netSe, netSeSame, netDf } : {}), base: mean(bs), score, payback, accepted: accepted && !judged };
    }
    // A mark on a food filling: 'deaths' when, on the same series and error rule as the gain, the party's deaths per hour are higher than the base's by
    // more than z x the error, 'kills' when its encounters per hour are lower by that much, else null (and for every other kind of candidate). It refuses
    // nothing: deaths cost what they take from the party's profit or experience per hour, which the gain already measures, so a marked filling stays in the
    // race and can win it. The mark only puts it after the accepted ones where the race sorts them (`accepted` false, rankAcceptedFirst).
    function judgeFood(c, vcp, bcp, bcpSame) {
        if (c.kind !== 'food-fill') return null;
        const d = diffStat(vcp.map((cp) => cp.party.deathsPerHour), bcp.map((cp) => cp.party.deathsPerHour), bcpSame.map((cp) => cp.party.deathsPerHour)), k = diffStat(vcp.map((cp) => cp.encountersPerHour), bcp.map((cp) => cp.encountersPerHour), bcpSame.map((cp) => cp.encountersPerHour));
        return d.gain > z * d.se ? 'deaths' : -k.gain > z * k.se ? 'kills' : null;
    }
    // Order: the buyer's score (1 / his payback), a tie by the larger buyer net, then the larger party gain.
    const rank = (a, b) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.rankEst)(a.est, b.est);
    const rankFirst = (a, b) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.rankAcceptedFirst)(a.est, b.est);
    const logCandidates = (n, list) => { for (const c of list) console.log(`  step ${n} candidate: ${c.desc}, gain ${fmt(c.est.gain)} ± ${fmt(c.est.se)}, buyer ${fmt(c.est.net)} ± ${fmt(c.est.netSe)}, ${c.est.accepted ? 'accepted' : c.est.judged ? 'marked (' + c.est.judged + ')' : 'not accepted'}`); };

    // ---- Rounds (anytime-search-design.md) ----
    // One race of a set of candidates against `base` (ops of the baseline so far). Round 1 gives every candidate `firstK` seeds of
    // `unitH` hours (today's screen); each later round gives every candidate that is not paused `roundSeeds` more, plus the base's
    // `baseMult` times as many. After the new seeds: every candidate's figure is estimate() at its own seed count (no second formula),
    // the contention test runs on every candidate (rounds.mjs: two pools, K leaders each, pause below the leaders' lowest lower bound at
    // `pauseMult` errors, a paused one resumes by itself), and the current leaders whose pick check has no verdict yet (needsReading) get `readStep` more READING seeds (sureSeeds: from
    // sureOffset + 1, the pick check's block, never used to choose): the figure shown as a result and its t range come only from those.
    // A round record goes out through outSink.round. The race ends with a lock (the leader's reading seeds pass the pick check's accept
    // rule, and with lockRule 'both' it is its pool's last candidate standing: eliminate() in rounds.mjs), with no change left standing (no upper
    // bound above 0), or at --max-rounds; a stop or the time limit returns null. `byPlayer`: Stage F / D, one race per player inside
    // the same rounds, each player ends when his own leader locks. Returns { locked, leaders }: locked is a Map player -> candidate
    // (byPlayer) or the candidate / null. A leader that fails the pick check on its reading seeds leaves the race (onRefute).
    let roundNo = 0, raceNo = 0, liveCands = null, lastRound = null, lastBase = [];
    const changeLog = new Map(); // change id -> its latest saved entry (rounds.mjs changeEntry): result.changes, the latest only, never a history
    const endedByUser = {}; // stage -> the rounds the stage finished when the user ended it (result.endedByUser)
    const endedByCap = {}; // stage -> { rounds, left }: the stage ended on --max-rounds with `left` candidates still in the running (no lock, not ended by the user): result.endedByCap
    const endedBySkip = {}; // stage -> true when the end was a Skip (during round endedByUser + 1, its finished runs kept), absent for an Accept (result.endedBySkip)
    // The reading seeds this search has asked for, per base, variant and hours (set by the race's reading phase). A run already in the store from an earlier
    // call (a resume) counts only once the search has asked for it again, round by round, so a resumed race reads, peeks and refutes in the same round
    // as the uninterrupted one (a verdict read from every stored reading seed at round 1 moved refutations, and with them the cuts, earlier).
    const readTaken = new Map(), readKey = (base, c, h) => keyOf(base) + '|' + keyOf([...base, ...c.ops]) + '|' + h;
    // The reading seeds a candidate has (consecutive from sureOffset + 1, both arms cached), up to those this search has asked for (readTaken).
    const readCountAsked = (base, c, h) => readTaken.get(readKey(base, c, h)) ?? 0;
    function readCount(base, c, h) {
        const vOps = [...base, ...c.ops], bk = keyOf(base), vk = keyOf(vOps), max = readCountAsked(base, c, h);
        let k = 0;
        while (k < max && cache.get(bk + '#' + (sureOffset + k + 1))?.byHours[h] && cache.get(vk + '#' + (sureOffset + k + 1))?.byHours[h]) k++;
        return k;
    }
    // The figure and range of a leader from its k reading seeds: the search's own error rule (freshRead) and an ordinary t range at `coverage`.
    function readingOf(base, c, k, h) {
        const f = freshRead(base, c, k, h), n = setups0.length;
        const vOps = [...base, ...c.ops], seeds = sureSeeds(k);
        const vcp = seeds.map((s) => cpOf(vOps, s, h)), bcp = seeds.map((s) => cpOf(base, s, h));
        const party = goal === 'profit' ? _buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf : metric;
        const m1 = k < 2 ? 0 : (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.tMult)(coverage, (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.dfOf)(vcp.map(party), bcp.map(party), errorRule));
        // One reading seed gives the figure and no range (a range needs two seeds): low and high are null then.
        const out = k < 2 ? { k, figure: f.gainPerUser, low: null, high: null, accepted: f.accepted, gain: f.gain, se: f.se, sePerUser: f.sePerUser } : { k, figure: f.gainPerUser, low: f.gainPerUser - m1 * f.sePerUser, high: f.gainPerUser + m1 * f.sePerUser, accepted: f.accepted, gain: f.gain, se: f.se, sePerUser: f.sePerUser };
        if (goal === 'profit') {
            const q = (cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf)(cp) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, c.player);
            const m2 = k < 2 ? 0 : (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.tMult)(coverage, (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.dfOf)(vcp.map(q), bcp.map(q), errorRule));
            Object.assign(out, { net: f.buyerNet, netSe: f.buyerNetSe, netLow: k < 2 ? null : f.buyerNet - m2 * f.buyerNetSe, netHigh: k < 2 ? null : f.buyerNet + m2 * f.buyerNetSe, payback: f.buyerNet > 0 && c.cost.cost > 0 ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(c.cost.cost, f.buyerNet) : null });
        }
        return out;
    }
    // today's pick check (sure.mjs verdict) on the reading seeds already in the cache, block by block: 'wait' (the seeds are not all
    // there), 'pass', or 'fail' (left out: `ending` says which of sure.mjs LEFT_OUT_ENDINGS, or 'slow': it would have passed but pays back
    // past the limit, so refusePick lists it in result.overPayback). Runs nothing, so the same rule is applied again by confirmPick later from the same cache.
    function peekCheck(base, c, h) {
        for (let k = _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_BLOCK; k <= _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_MAX; k += _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_BLOCK) {
            if (readCount(base, c, h) < k) return { verdict: 'wait' };
            const fresh = freshRead(base, c, k, h), v = (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_21__.verdict)(fresh, k, { z, goal, max: _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_MAX });
            if (v === 'more') continue;
            const slow = v === 'pass' && (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.overPaybackLimit)(c.cost.cost, fresh.buyerNet, payLimit);
            return { verdict: v === 'pass' && !slow ? 'pass' : 'fail', ending: slow ? 'slow' : v, fresh };
        }
        return { verdict: 'wait' };
    }
    // Whether a leader still needs reading runs this round: the one place that decides which leaders the reading phase runs (a later rule adds its case here).
    // A leader needs them only while its pick check has no verdict ('wait'). A verdict, once given, is read from the same seeds every later round of the race
    // (peekCheck reads its blocks from the first reading seed up, on a base that does not change), so a run past it changes no decision: not the lock, not the
    // refutation, not accept together (its `clear` is this same verdict, read every round for every standing change). The check is never bounded higher than
    // SURE_MAX, where the verdict always falls. What still reads every reading seed: the figure and range shown (readingOf), which stop narrowing at the verdict.
    const needsReading = (base, c, h) => peekCheck(base, c, h).verdict === 'wait';
    // ---- The rows of a round record (the real round's and the first look's: one shape, one order) ----
    // What a foods or drinks candidate changes, slot by slot: the new item of each slot it changes (the panel leaves the other slots blank), with the
    // readable text of its trigger when the candidate sets one (an unchanged trigger is the default and is not said). Others have none: the panel
    // shows their desc. Worked out once per candidate and base.
    // The trigger text the player has in a food slot: that of the item in the slot (its own or the default); the item's own when the slot is empty.
    const slotTrigger = (setup, i, item) => (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.triggerText)((0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.effectiveTriggers)(setup, setup?.food?.['/action_types/combat']?.[i]?.itemHrid || item));
    function changeOf(base, c) {
        const bk = keyOf(base);
        if (c.changeBase === bk) return c.change;
        const ops = c.ops.filter((o) => o.op === 'food' || o.op === 'drink'), trig = c.ops.filter((o) => o.op === 'trigger');
        c.changeBase = bk;
        if (!ops.length) return (c.change = null);
        const kind = ops[0].op === 'food' ? 'foods' : 'drinks', setup = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, [...base, ...c.ops]).find((s) => s.name === c.player), now = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, base).find((s) => s.name === c.player);
        // A slot shows its trigger only when the candidate changes it from the player's current one in that slot (the setup the stage measures on top of).
        // `current`: the item the player has in each slot now (null for an empty one): the panel greys it in a slot the candidate leaves alone.
        const cur = (now?.[kind === 'foods' ? 'food' : 'drinks']?.['/action_types/combat'] || []).map((x) => x?.itemHrid || null);
        return (c.change = { kind, current: cur, slots: ops.map((o) => { const t = kind === 'foods' && trig.some((x) => x.hrid === o.item) ? (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.triggerText)((0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.effectiveTriggers)(setup, o.item)) : null; return { index: o.index, item: o.item, trigger: t !== null && t !== slotTrigger(now, o.index, o.item) ? t : null }; }) });
    }
    // A range that reaches 0 (the buyer's gain's on the profit goal, the figure's otherwise) is not a result yet: status 'zero', never 'confirmed'.
    const zeroed = (r) => { const lo = goal === 'profit' ? r.netLow : r.low, hi = goal === 'profit' ? r.netHigh : r.high; return r.k >= 2 && Number.isFinite(lo) && Number.isFinite(hi) && lo <= 0 && hi >= 0; };
    // A shared loot gain whose whole range is below 0 (profit goal): the party loses on this row, whatever the buyer's gain reads. Status 'loses' only (the search's choice is unchanged).
    const loses = (r) => goal === 'profit' && r.k >= 2 && Number.isFinite(r.high) && r.high < 0;
    // `r`: the reading { k, figure, low, high, net, netLow, netHigh, payback } or null (none yet).
    // `built`: the candidate's place in the list the race was built from, the order of a pool's table while no row has the runs for a figure (display only).
    function rowShape(base, c, r, { seeds, readingSeeds, few, status, screen, built }) {
        const has = !!r && r.net !== undefined, searchHours = seeds * unitH, readHours = readingSeeds * unitH;
        return { id: c.id, built, player: c.player, desc: c.desc, change: changeOf(base, c), cost: c.cost.cost, seeds, readingSeeds, searchHours, readHours, hours: searchHours + readHours, tooFew: !r, few, status: status !== 'refuted' && r && loses(r) ? 'loses' : status !== 'refuted' && r && zeroed(r) ? 'zero' : status, screen,
            reading: r ? r.figure : null, low: r ? r.low : null, high: r ? r.high : null,
            buyerNet: has ? r.net : null, netLow: has ? r.netLow : null, netHigh: has ? r.netHigh : null, payback: r ? r.payback ?? null : null,
            // The payback's own range (days), for the window's chart: the cost over the buyer's gain at each end of its range. The short end is the cost over the high end of the gain
            // (null when that is not above 0: no payback at all), the long end the cost over its low end (null when that is not above 0: the range has no upper end, it is open).
            paybackLow: has ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(c.cost.cost, r.netHigh) : null, paybackHigh: has ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(c.cost.cost, r.netLow) : null };
    }
    // The order of a pool's table, by one column: a free pool by the buyer's gain (largest first), a paid pool by its payback (shortest first, none
    // last), a goal without a buyer's gain by the figure; a tie by the larger buyer's gain, then the id.
    // While no row of the pool has the runs for a figure (FIGURE_MIN_SEEDS, src/whatif/figure.mjs) the rows stay in the order the candidates were built
    // (`built`) and `sortedBy` is null, the column it will sort by going in `sortPending`; once some row has, the rows with a figure sort as above and the
    // rows without follow in build order. Display order only: no choice of the search reads the order of these rows. Returns the pool's order fields.
    function sortRows(rows, key) {
        const col = goal !== 'profit' ? 'reading' : String(key).endsWith('free') ? 'buyerNet' : 'payback', down = col !== 'payback';
        const byBuilt = (a, b) => a.built - b.built;
        if (!rows.some(_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_23__.hasFigure)) { rows.sort(byBuilt); return { sortedBy: null, sortPending: col }; }
        // The order is the order of what the column shows: a figure whose range reaches 0 is written "≈ 0" (|figure| <= half the range), so it ranks as 0.
        const of = (r) => {
            if (col === 'payback') return r.payback;
            const v = col === 'buyerNet' ? r.buyerNet : r.reading, lo = col === 'buyerNet' ? r.netLow : r.low, hi = col === 'buyerNet' ? r.netHigh : r.high;
            return Number.isFinite(v) && Number.isFinite(lo) && Number.isFinite(hi) && Math.abs(v) <= (hi - lo) / 2 ? 0 : v;
        };
        const tie = (a, b) => ((b.buyerNet ?? b.reading ?? -Infinity) - (a.buyerNet ?? a.reading ?? -Infinity)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const cmp = (a, b) => { const x = of(a), y = of(b), fx = Number.isFinite(x), fy = Number.isFinite(y); if (fx !== fy) return fx ? -1 : 1; if (fx && x !== y) return down ? y - x : x - y; return tie(a, b); };
        rows.sort((a, b) => { const fa = (0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_23__.hasFigure)(a), fb = (0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_23__.hasFigure)(b); return fa !== fb ? (fa ? -1 : 1) : fa ? cmp(a, b) : byBuilt(a, b); });
        return { sortedBy: col };
    }
    // The first look at a race (round 1): a provisional round record from the cache alone, with the candidates that have a first figure (a seed
    // with both arms cached; the figure is the mean of the paired differences, its range from two seeds on). Same rows, same order, same pools as a
    // round record, with `provisional: true` and the count of candidates that have a figure. Read-only: no field of a candidate is set that a
    // choice reads, and nothing here is used to pause, lock or choose.
    function firstLook(cands, base, byPlayer, stage, round) {
        const bk = keyOf(base), n = setups0.length, party = goal === 'profit' ? _buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf : metric, mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
        const pools = new Map(); let have = 0, total = 0;
        for (const [built, c] of cands.entries()) {
            if (c.refuted || c.out) continue; // the rows still standing: a change the cut ruled out (eliminate: c.out) leaves the table at the cut
            total++;
            const key = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.poolKey)(c, byPlayer), pool = pools.get(key) || pools.set(key, { size: 0, rows: [] }).get(key);
            pool.size++;
            if (c.vkeyBase !== bk) { c.vkeyBase = bk; c.vkey = keyOf([...base, ...c.ops]); }
            const d = [], q = [];
            for (const s of seedIndex.get(c.vkey) || []) {
                if (s > confirmOffset) continue;
                const v = cache.get(c.vkey + '#' + s)?.byHours[unitH], b = cache.get(bk + '#' + s)?.byHours[unitH];
                if (!v || !b) continue;
                d.push((party(v) - party(b)) / n);
                if (goal === 'profit') q.push((0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf)(v) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(v, c.player) - ((0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf)(b) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(b, c.player)));
            }
            const k = d.length;
            if (!k) continue;
            have++;
            const range = (a) => { const m = mean(a); if (k < 2) return { m, low: null, high: null }; const h = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.tMult)(coverage, k - 1) * sd(a) / Math.sqrt(k); return { m, low: m - h, high: m + h }; };
            const g = range(d), r = { k, figure: g.m, low: g.low, high: g.high };
            if (goal === 'profit') { const e = range(q); Object.assign(r, { net: e.m, netLow: e.low, netHigh: e.high, payback: e.m > 0 && c.cost.cost > 0 ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(c.cost.cost, e.m) : null }); }
            pool.rows.push(rowShape(base, c, r, { seeds: k, readingSeeds: 0, few: false, status: 'first', screen: g.m, built }));
        }
        return { provisional: true, round, stage, simHours: wallLog.reduce((a, r) => a + r.h, 0), unitHours: unitH, coverage, pauseMult, leadersK, goal, readingMin: readMin, firstLook: { have, total },
            candidates: { total, contending: total, paused: 0, refuted: 0, locked: 0 },
            pools: [...pools].sort((0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.poolSorter)(players)).map(([key, p]) => { const order = sortRows(p.rows, key); return { key, size: p.size, contending: p.size, paused: 0, line: null, rangeWidth: null, ...order, leaders: p.rows.slice(0, leadersK) }; }) };
    }
    // The bar of each player: BAR_FRACTION of his own profit per day under the unchanged setup (Owner: "1 % of the player's profit per day as the
    // bar for any change"), the mean over the base's seeds the round already has (cached runs, none of its own). His own profit is what the buyer's
    // gain is measured in: the party's loot per user minus his own supplies; on another goal the party figure, as rankedOf() reads it. A player
    // whose figure is zero or negative has no bar above 0 (eliminate() applies no cut to him).
    const BAR_FRACTION = 0.01;
    function barsOf(base, count) {
        return (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.barsFrom)(pick(base, unitH, count).map((s) => cpOf(base, s, unitH)), { players, n: setups0.length, goal, metric, fraction: BAR_FRACTION });
    }
    // The item a change puts in its slot and its level (rounds.mjs togetherOf's same-slot rule: two levels of one item take the higher): an enhance step
    // names the held item at its new level, a swap its own item and level; anything else has none.
    const levelAt = (base) => (c) => {
        if (c.ops.length !== 1) return null;
        const o = c.ops[0];
        if (o.op === 'equip') return { item: o.item, level: o.level };
        if (o.op !== 'enhance') return null;
        const it = slotItem((0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, base), o.player, o.slot);
        return it ? { item: it.itemHrid, level: it.enhancementLevel + o.delta } : null;
    };
    async function race(cands, base, { stage, byPlayer, onRefute, onRound, onEnd, onBack, reopenFor = [], failedSets = new Set(), left = null, extraRows = null, asCheck = false }) {
        const H = unitH, bk = keyOf(base), n = setups0.length, raceAt = ++raceNo;
        liveCands = cands; lastBase = base;
        // presses.json (main): the press this search took at this point of this race before a stop, if any; replay() presses it again (stop.press, so
        // the same code ends the stage); took() stores a press the moment it takes effect (once: a replayed press is already stored).
        const pressAt = (stageRound, phase) => presses.find((p) => p.race === raceAt && p.stage === stage && p.round === stageRound && p.phase === phase);
        const replay = (stageRound, phase) => { const p = pressAt(stageRound, phase); if (p) stopSignal.press(p.mode); return !!p; };
        const took = async (stageRound, phase, mode) => { if (!pressAt(stageRound, phase)) { presses.push({ mode, stage, race: raceAt, round: stageRound, phase }); await runStore.writeAux?.('presses.json', presses); } };
        for (const c of cands) if (c.raceBase !== bk) { c.raceBase = bk; c.k = 0; c.status = undefined; c.refuted = false; c.out = undefined; }
        const lockedBy = new Map(); // player (or '*') -> candidate
        stopSignal.done = false; // a press before this stage's first round belongs to no stage that ran: dropped
        for (const k of STAGE_END) delete progress[k]; // the stage before this one has its row done already (its key is not this one)
        if (!asCheck) checkOff(); // a race stage of its own: no Change is under check now (a budget-group race is part of its Change's check: asCheck)
        // The stage's runs and sim. hours: those it made and those it took from the record (takenLog), so a resumed stage's row is never blank.
        const stageLogs = () => [...wallLog, ...takenLog];
        Object.assign(aheadLog, { done: 0, ended: 0, furthest: 0 });
        const sinceStart = roundNo, hours0 = stageLogs().reduce((a, r) => a + r.h, 0), runs0 = wallLog.length + takenLog.length;
        // A race stage has no total known in advance, so its progress part shows no bar: only counters that never go down (the round being run,
        // the runs finished in the stage and the simulated hours spent in it, both cumulative over every batch of every round) and the candidates
        // in contention, paused and dropped (rounds.mjs countsOf, taken live at every message and record: plain numbers, they may fall and rise,
        // and they add up to the stage's candidates). report() adds them to every progress message of the stage (stageCtx), whichever batch is running.
        const widthPrev = new Map(); // pool key -> the top leader's range width of the last round (item: range width and the one before)
        const placePrev = new Map(); // pool key -> { candidate id -> its place (1 = first) in the pool's table last round }: the leader rows' `prev`, for the window's chart
        let stageCont = { acceptable: 0 };
        let stageBack = 0; // the changes that came back into this race after a failed pick check (reopen), counted once per return
        stageCtx = () => { const counts = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.countsOf)(cands); return { stageCandidates: cands.length, stageContending: counts.contending, stagePaused: counts.paused, stageAcceptable: stageCont.acceptable, stageSeparate: stageCont.separate ?? null, stageDropped: counts.dropped, stageBack, stageRuns: wallLog.length + takenLog.length - runs0, stageSimHours: stageLogs().reduce((a, r) => a + r.h, 0) - hours0, roundsAhead: aheadLog.furthest, runsAhead: aheadLog.done, runsEnded: aheadLog.ended }; };
        // The stage's end (the one path): its last figures and its end go to the progress record at once (stageEnded names the stage), so the row stops
        // reading "running" and drops the buttons however long the pick checks take. A stage that stops (return null) is not ended: it stays the part that was running, drawn halted.
        let prevLive = [], prevTakes = new Map(); // the leaders of the last finished round and what its Accept would take (what a press before the next round finishes returns)
        let together = null, groupsOut = null, togetherKey = null; // a set accepted together this round (togetherOf), or its budget groups: the race's end
        const endStage = (leaders, accepted, bySkip = false) => {
            onEnd?.(); // the report takes the end mark (result.endedByUser) at once, not after the pick checks that follow
            Object.assign(progress, stageCtx(), { stageEnded: stage }, bySkip ? { stageSkipped: true } : {});
            report();
            return { locked: byPlayer ? lockedBy : lockedBy.get('*') ?? null, leaders, accepted, set: together, groups: groupsOut, togetherKey };
        };
        // A failed pick check (rounds.mjs reopen): the changes of the failed one's pool that only it had put out come back into the race, judged on the
        // estimates as they stand (`bars`: the players' bars of the round, as eliminate() takes them); the log names them and the failed check, and onBack
        // gives them to the caller (the failed one's entry's `back`: markBack). One path for a leader refuted in the race and for a pick that failed after its lock.
        // The leaders this race's pick check left out, by ending (the round record's candidates.leftOut, the Search rounds table).
        const leftOutBy = { loss: 0, small: 0, unsure: 0 };
        const fallBack = (failed, bars) => {
            const back = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.reopen)(cands, failed, { goal, mult: pauseMult, byPlayer, bars, payLimit, order: players });
            stageBack += back.length;
            console.log(`  ${stage}: ${failed.desc} left out by its pick check; ${back.length ? `back in the race: ${back.map((c) => c.desc).join(', ')}` : 'nothing it had put out comes back'}`);
            onBack?.(failed, back);
            return back;
        };
        // Picks that failed their check after the race that locked them ended (`reopenFor`, the same base): refuted, and their pools reopened before round 1.
        if (reopenFor.length) {
            for (const f of reopenFor) f.refuted = true;
            const bars0 = barsOf(base, Math.max(...cands.filter((c) => !c.refuted && !c.out).map((c) => c.k || 0), 0) * baseMult);
            for (const f of reopenFor) fallBack(f, bars0);
        }
        // A stage button pressed while a round's runs were still being asked for: ensure() ended the runs in flight, and the stage ends at once with the
        // locks it already has, the leaders of the last finished round, read from stored runs (none in round 1), and the number of rounds it finished (0:
        // ended before the first round finished). Skip leaves a pool with no lock as it is; Accept also locks what that round offered to accept
        // (prevTakes: the window offers Accept from the last finished round's figures).
        // A replayed press of this kind (phase 'search' or 'reading') skips the batch: the runs it had ended were never stored, and the ones it asked for
        // may since be in the store from a later stage, which would let the batch finish and move the end.
        const userEnd = async (stageRound, phase) => {
            const mode = stopSignal.done;
            stopSignal.done = false;
            await took(stageRound, phase, mode);
            endedByUser[stage] = stageRound - 1;
            if (mode === 'skip') endedBySkip[stage] = true;
            const accepted = mode === 'accept' ? prevTakes : new Map();
            for (const [k, c] of accepted) lockedBy.set(k, c);
            return endStage(prevLive, [...accepted.values()], mode === 'skip');
        };
        // The runs a round asks for, at k(c) seeds per change: { baseReqs, pairs, reqs } (`reqs` in the order they are asked for, below). The one function for the
        // round being decided and for the rounds ahead (`view`: pick's).
        const roundReqs = (active, todo, k, view = null) => {
            const maxK = Math.max(...active.map(k), 0), baseReqs = req(base, H, maxK * baseMult, 'base', false, view);
            const pairs = todo.map((c) => ({ k: k(c), pr: reqPair(base, [...base, ...c.ops], H, k(c), 'variant', false, view) }));
            // The order: the base's first seed, then seed 1 of every candidate (and the base on it), then seed 2 of every candidate, and so on, then the base's
            // other seeds: the first look has a figure of every candidate after the first sweep, long before the last seed of the first candidate would have been done.
            const sweeps = Array.from({ length: maxK }, (_, s) => pairs.filter((x) => s < x.k).flatMap((x) => [x.pr[s], x.pr[x.k + s]]));
            return { maxK, sweeps, reqs: [baseReqs[0], ...sweeps.flat(), ...baseReqs.slice(1)].filter(Boolean) };
        };
        const readReqs = (c, n, from = 0) => sureSeeds(n).slice(from).flatMap((seed) => [{ ops: base, seed, h: H, tag: 'read' }, { ops: [...base, ...c.ops], seed, h: H, tag: 'read' }]);
        // The rounds run ahead of the decision `pending` (its requests) waits for: what each round would ask for if every change still in contention stayed in it, and
        // the reading seeds of the leaders whose check has no verdict (`readers`: [{ c, n }], n the seeds asked for so far), up to the end of the block of
        // SURE_BLOCK they are in (the verdict falls there). `guess`: the pending round's own reading runs are not known yet, so the readers' next step is its guess.
        // Depth by depth, a depth made only when a thread is free for it; `view` holds what the rounds before it will have asked for.
        const aheadOf = (stageRound, active, todo, pending, readers, guess) => {
            const gone = (c) => c.refuted || c.out || (byPlayer && lockedBy.has(c.player)), view = new Map();
            const stays = new Set([bk, ...active.filter((c) => !gone(c)).map((c) => keyOf([...base, ...c.ops]))]);
            const note = (reqs) => { for (const r of reqs) { const key = keyOf(r.ops); (view.get(key) || view.set(key, new Set()).get(key)).add(r.seed); } };
            let noted = false;
            const shift = guess ? 1 : 0, last = maxRounds > 0 ? Math.min(aheadRounds, maxRounds - stageRound) : aheadRounds;
            return {
                keeps: (t) => stays.has(t.variant),
                plan: {
                    depths: aheadRounds > 0 ? last + shift : 0,
                    tasks(depth) {
                        if (!noted) { note(pending); noted = true; }
                        const n = depth - shift, left = active.filter((c) => !gone(c)), run = new Set(todo.filter((c) => !gone(c))), out = [];
                        if (n > 0 && run.size) { const { reqs } = roundReqs(left, [...run], (c) => (run.has(c) ? c.k + n * roundSeeds : c.k), view); note(reqs); out.push(...reqs); }
                        for (const r of readers) if (!gone(r.c)) out.push(...readReqs(r.c, Math.min(Math.ceil((r.n + (guess ? readStep : 0)) / _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_BLOCK) * _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_BLOCK, r.n + depth * readStep), r.n));
                        const ids = new Set();
                        return out.map((r) => ({ ...taskOf(keyOf(r.ops), r), round: stageRound + n })).filter((t) => { const id = t.variant + '#' + t.seed; if (ids.has(id) || asked.has(id) || cache.get(id)?.byHours[H]) return false; ids.add(id); return true; });
                    },
                },
            };
        };
        let readers = []; // the leaders whose check had no verdict at the last decision, with the reading seeds each has
        try {
        for (;;) {
            roundNo++;
            const stageRound = roundNo - sinceStart; // the round's number inside its own stage: a stage's first round is round 1 (roundNo runs across the stages)
            const active = cands.filter((c) => !c.refuted && !c.out && !(byPlayer && lockedBy.has(c.player)));
            const todo = active.filter((c) => c.status !== 'paused');
            for (const c of todo) c.k = c.k ? c.k + roundSeeds : firstK;
            // A round is one phase, 'search', whatever its runs are for: its leaders' reading runs share the queue with its search runs and the rounds ahead.
            report({ stage, round: stageRound, phase: 'search', candidatesLeft: todo.length });
            const { maxK, sweeps, reqs: searchReqs } = roundReqs(active, todo, (c) => c.k);
            const sweepIds = sweeps.map((sw) => sw.map((r) => keyOf(r.ops) + '#' + r.seed));
            let doneSweeps = 0, lastLook = 0;
            const first = stageRound === 1;
            // The first look (round 1 of a race): a provisional round record per finished sweep and, while a sweep runs, every few seconds. It is
            // read from the cache only, goes to the sink and nowhere else; nothing chooses, pauses or locks from it.
            const look = (force) => {
                const now = Date.now();
                if (!force && now - lastLook < 3000) return;
                lastLook = now;
                outSink.round(firstLook(cands, base, byPlayer, stage, stageRound));
            };
            const onRun = first ? () => {
                const was = doneSweeps;
                while (doneSweeps < sweepIds.length && sweepIds[doneSweeps].every((id) => cache.get(id)?.byHours[H])) doneSweeps++;
                look(doneSweeps > was);
            } : undefined;
            askFor(searchReqs); // the runs the record holds count from here: the first look of a resumed race shows them
            if (first) look(true);
            const owners = new Map(cands.map((c) => [keyOf([...base, ...c.ops]), c.id])); // the variant each candidate's runs are of: progress.inFlight.ids
            const searched = replay(stageRound, 'search') ? BY_USER : await ensure(searchReqs, { onRun, skippable: true, owners, ahead: aheadOf(stageRound, active, todo, searchReqs, readers, true) });
            if (searched === BY_USER) return await userEnd(stageRound, 'search'); // awaited inside the try: its finally clears stageCtx, which endStage reads after userEnd's first await
            if (!searched) return null;
            for (const c of todo) { await breathe(); c.est = estimate(base, c, { k: c.k, h: H }, c.k * baseMult); c.history = [c.est]; }
            // The elimination rule (rounds.mjs eliminate): per pool, the changes and the current setup; who is out leaves the race (c.out), until what put it out has left (releaseOut).
            // The bar of each player is worked out from the base runs this round already has (no run of its own).
            const barsNow = barsOf(base, maxK * baseMult);
            const standing = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.eliminate)(cands.filter((c) => !c.refuted && !(byPlayer && lockedBy.has(c.player))), { goal, mult: pauseMult, byPlayer, bars: barsNow, payLimit, order: players });
            (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.stampOut)(cands, { round: stageRound, stage, bars: barsNow, payLimit }); // why each change that is out went out (result.changes)
            const cont = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.contention)(active.filter((c) => !c.out), { K: leadersK, mult: pauseMult, goal, byPlayer, rank: rankFirst, order: players });
            // The progress row and the table follow the cut at once, not after the leaders' check below (which may take minutes): "In the running" and
            // "Set aside" follow it from here, as "Ruled out" (countsOf, live, so the three add up), with the pool nearest to ending (rounds.mjs
            // nearestSeparation: the rounds it still needs to separate its top two); round 1's first look goes out again with only the changes still standing.
            stageCont = { separate: (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.nearestSeparation)(standing, { goal, mult: pauseMult, rounds: stageRound }) };
            report();
            if (first) outSink.round(firstLook(cands, base, byPlayer, stage, stageRound));
            // A pool's last candidate standing is read even when it is not among the K best by rank (it is the one that can be locked).
            const leaders = [...new Set([...cont.pools.flatMap((p) => p.leaders), ...standing.filter((p) => !p.noChange && p.changes.length === 1).map((p) => p.changes[0])])];
            // The reading phase runs only for the leaders that need it (needsReading); a round where none does has no reading phase (no wait, no phase shown).
            const reading = readStep > 0 ? leaders.filter((c) => needsReading(base, c, H)) : [];
            if (reading.length) {
                // Each one asks for readStep more reading seeds than it has (readTaken: from here on they count, whether run now or already stored).
                const reqs = reading.flatMap((c) => { const n = readCount(base, c, H) + readStep; readTaken.set(readKey(base, c, H), n); return readReqs(c, n); });
                askFor(reqs);
                const read1 = replay(stageRound, 'reading') ? BY_USER : await ensure(reqs, { skippable: true, owners, more: true, ahead: aheadOf(stageRound, active.filter((c) => !c.out), todo.filter((c) => c.status !== 'paused'), searchReqs, reading.map((c) => ({ c, n: readCountAsked(base, c, H) })), false) });
                if (read1 === BY_USER) return await userEnd(stageRound, 'reading'); // awaited inside the try: its finally clears stageCtx, which endStage reads after userEnd's first await
                if (!read1) return null;
            }
            // Readings, the pick check on them, the refuted, the locks.
            const read = new Map(), peek = new Map();
            for (const c of leaders) {
                const k = readCount(base, c, H);
                read.set(c, k >= 1 ? readingOf(base, c, k, H) : null);
                peek.set(c, peekCheck(base, c, H));
            }
            const failedNow = leaders.filter((c) => peek.get(c).verdict === 'fail');
            for (const c of failedNow) c.refuted = true;
            for (const c of failedNow) { const e = peek.get(c).ending; if (e in leftOutBy) leftOutBy[e]++; leftOutByCheck(stage, [c], peek.get(c).fresh, e); onRefute?.(c, peek.get(c)); }
            // What only a leader refuted just now had put out comes back (fallBack: rounds.mjs reopen), and so does a change set aside as tied with it
            // (releaseOut): its pool is not settled this round.
            const released = [...failedNow.flatMap((c) => fallBack(c, barsNow)), ...(0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.releaseOut)(cands)];
            const live = leaders.filter((c) => !c.refuted);
            const builtAt = new Map(cands.map((c, i) => [c, i]));
            // The figure shows from the first reading seed and its range from the second (low / high are null with one seed): `few` while the
            // leader has fewer than --reading-min (its status says so), `tooFew` only with no reading seed at all. 'confirmed' (the fresh seeds
            // word) needs --reading-min seeds. 'zero': the range reaches 0 (rowShape).
            const rowFor = (c) => {
                const r = read.get(c), few = !!r && r.k < readMin;
                return rowShape(base, c, r, { seeds: c.k, readingSeeds: r ? r.k : 0, few, status: c.refuted ? 'refuted' : few ? 'few' : peek.get(c).verdict === 'pass' ? 'confirmed' : c.status, screen: goal === 'profit' ? c.est.net / n : c.est.gain / n, built: builtAt.get(c) });
            };
            const rows = (p) => p.leaders.map(rowFor);
            const counts = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.countsOf)(cands);
            const wallH = wallLog.reduce((a, r) => a + r.h, 0);
            // race: which race of the search this is, counted from 1 (a stage races again after a failed check, from round 1); a resumed search counts them alike.
            const rec = { round: stageRound, stage, race: raceAt, simHours: wallH, simHoursAll: [...cache.values()].reduce((a, r) => a + r.hours, 0), unitHours: H, coverage, pauseMult, leadersK, goal, readingMin: readMin,
                candidates: { total: cands.length, contending: counts.contending, paused: counts.paused, refuted: cands.filter((c) => c.refuted).length, out: cands.filter((c) => c.out).length, locked: lockedBy.size, leftOut: { ...leftOutBy } },
                // rangeWidth: the width (high minus low, per user per day) of the pool's top leader's range; rangeWidthPrev: the same pool's width one round
                // earlier of this race (absent on the stage's first round, or when that round had no range). Computed here once; the panel only prints them.
                pools: cont.pools.map((p) => {
                    const now = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.countsOf)(cands.filter((c) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.poolKey)(c, byPlayer) === p.key)); // the pool's counts after the leaders' check, as the record's
                    // extraRows: rows shown in the pool that do not race (the merge's books rows), sorted with the leaders; the range width stays the race's.
                    const lr = [...rows(p), ...(extraRows?.(p.key) ?? [])], order = sortRows(lr, p.key), t = lr.find((l) => l.status !== 'books'), w = order.sortedBy !== null && t && t.low !== null && t.high !== null ? t.high - t.low : null, was = widthPrev.get(p.key) ?? null;
                    widthPrev.set(p.key, w);
                    // `prev` on each leader row: its place in this pool's table the round before (null when it was not among the leaders then, or on the stage's first round).
                    const placed = placePrev.get(p.key);
                    for (const l of lr) l.prev = placed?.get(l.id) ?? null;
                    placePrev.set(p.key, new Map(lr.map((l, i) => [l.id, i + 1])));
                    return { key: p.key, size: p.size, contending: now.contending, paused: now.paused, line: Number.isFinite(p.line) ? p.line : null, rangeWidth: w, ...(was !== null ? { rangeWidthPrev: was } : {}), ...order, leaders: lr };
                }) };
            lastRound = rec;
            { const lead = new Set(live); for (const c of cands) changeLog.set(c.id, (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.changeEntry)(c, { goal, n, coverage, leaders: lead })); }
            report(); // the progress row takes the leaders' check's outcome (a leader its check left out is ruled out from here)
            outSink.round(rec);
            onRound?.(rec, live);
            const top = rec.pools.map((p) => { const l = p.leaders[0]; return l ? `${p.key} ${l.desc.slice(0, 48)} ${l.tooFew ? `(${l.readingSeeds} reading seeds, too few)` : `${fmt(l.reading)} [${fmt(l.low)}, ${fmt(l.high)}] n=${l.readingSeeds}`}` : `${p.key} none`; }).join('; ');
            console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] round ${stageRound} ${stage}: ${counts.contending} in contention, ${counts.paused} paused, ${rec.candidates.refuted} refuted, ${rec.simHours} sim h; ${top}`);
            // Locks: a pool's last candidate standing (a change, with the current setup out) whose reading seeds pass the pick check (peek) is the pool's
            // pick. lockRule 'reading': the best leader whose reading seeds pass the pick check, standing or not.
            const sure = (c) => !c.timeOnly && peek.get(c)?.verdict === 'pass';
            const lastStanding = (pools) => pools.filter((p) => !p.noChange && p.changes.length === 1).map((p) => p.changes[0]).filter(sure);
            // Accept together (rounds.mjs togetherOf), checked before the lone-standing lock, in a race that picks one change per step: every standing change
            // a clear gain and the race unable to separate them soon. The slot rule leaving one change makes it the pick. A set that does not fit the
            // budgets (`left`: what each player has left) goes on as its fitting groups (budgetGroups); one group left wins at once.
            if (!byPlayer && lockRule !== 'reading' && !lockedBy.has('*')) {
                const tg = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.togetherOf)(standing, { goal, mult: pauseMult, rounds: stageRound, clear: sure, levelOf: levelAt(base), failed: failedSets });
                const groups = tg && tg.set.length > 1 && left ? (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.budgetGroups)(tg.set, { left, gainOf: (c) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.rankedOf)(c.est, goal)?.q ?? 0 }) : [];
                const set = !tg ? null : !groups.length ? tg.set : groups.length === 1 ? groups[0] : null;
                if (tg) console.log(`  ${stage}: ${set ? `accepted together: ${set.map((c) => c.desc).join(' + ')}` : `the set does not fit the budgets: ${groups.length} groups race`}${tg.slotLosers.length ? ` (same slot, left: ${tg.slotLosers.map((c) => c.desc).join(', ')})` : ''}`);
                if (tg) togetherKey = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.setKey)(tg.set);
                if (set && set.length === 1) lockedBy.set('*', set[0]);
                else if (set) together = set;
                else if (tg) groupsOut = groups;
            }
            if (together || groupsOut) { /* the set (or its groups) ends the race; no lone lock */ } else if (byPlayer) {
                for (const p of players) if (!lockedBy.has(p)) { const c = (lockRule === 'reading' ? live.filter((x) => x.player === p && sure(x)) : lastStanding(standing.filter((q) => q.player === p))).sort(rankFirst)[0]; if (c) lockedBy.set(p, c); }
            } else {
                const c = (lockRule === 'reading' ? live.filter(sure) : lastStanding(standing)).sort(rank)[0];
                if (c) lockedBy.set('*', c);
            }
            // What "Accept current winner" would take: in each pool that has no lock (a player's, or the stage's single one), its best live leader (the
            // lock's own order) whose reading has a mean net gain above 0 (the buyer's gain; the figure on another goal) AND whose figure the window
            // shows as a figure (showsFigure: the runs for one, not "≈ 0"). It becomes that pool's lock only if the button was pressed, and the
            // pick is then taken as it is: no pick check follows it (the user accepted the figure he saw).
            const gainOf = (c) => { const r = read.get(c); return r && (0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_23__.showsFigure)(rowFor(c)) ? (goal === 'profit' ? r.net : r.figure) : null; };
            const takes = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.acceptTakes)(live, gainOf, { byPlayer, players, locked: lockedBy, cmp: byPlayer ? rankFirst : rank });
            stageCont.acceptable = takes.size;
            // Nothing but the current setup can still stand in the pool(s): the pool(s) end as "no change" (a refuted last candidate leaves none).
            const resolved = (pools) => pools.every((q) => q.changes.every((c) => c.refuted));
            const settled = byPlayer ? players.every((p) => lockedBy.has(p) || (resolved(standing.filter((q) => q.player === p)) && !released.some((c) => c.player === p))) : !!together || !!groupsOut || lockedBy.size > 0 || (resolved(standing) && !released.length);
            // The window's two buttons (stop.done is 'accept' or 'skip') pressed once the round's runs were all in (a press during them ends the stage at
            // once, userEnd above): the race ends here, after the round just published, with the leaders as --max-rounds returns them. 'skip' leaves a pool that has no lock unchanged; 'accept' first locks the best positive leader of every pool
            // that has no lock (takes, above). A stage that ends this way without the search's own lock is marked in the report (result.endedByUser).
            replay(stageRound, 'end');
            const mode = stopSignal.done, byUser = !!mode;
            if (byUser) { stopSignal.done = false; await took(stageRound, 'end', mode); }
            if (byUser && !settled) endedByUser[stage] = roundNo - sinceStart; // a Skip that lands at the end of a round is still a Skip (the round in flight is the next one)
            if (byUser && !settled && mode === 'skip') endedBySkip[stage] = true;
            const accepted = mode === 'accept' && !together && !groupsOut ? takes : new Map();
            if (!settled && !byUser && maxRounds > 0 && roundNo - sinceStart >= maxRounds) endedByCap[stage] = { rounds: roundNo - sinceStart, left: ((n) => n.contending + n.paused)((0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.countsOf)(cands)) }; // the round limit ended the stage with no pick
            if (settled || byUser || (maxRounds > 0 && roundNo - sinceStart >= maxRounds)) {
                for (const [k, c] of accepted) lockedBy.set(k, c);
                return endStage(live, [...accepted.values()], byUser && !settled && mode === 'skip'); // the race has ended (by its lock, the round limit or a button)
            }
            prevLive = live; prevTakes = takes;
            readers = readStep > 0 ? live.filter((c) => peek.get(c).verdict === 'wait').map((c) => ({ c, n: readCount(base, c, H) })) : [];
        }
        } finally {
            queue.clear(); // the race has ended: its runs ahead are never read again
            // The stage's own fields leave the shared progress object with the stage: the next, non-race stage (the confirmation) or message (a pick check) must not
            // carry the round, phase and counters of the race before it (progress.mjs copies them onto any row whose message has a round). The ended stage's row
            // already holds its last figures (endStage's report); its end mark (STAGE_END) stays, so the pick checks after it do not draw it running again.
            stageCtx = null;
            for (const k of STAGE_FIELDS) if (!STAGE_END.includes(k)) delete progress[k];
        }
    }
    // An object keyed by player name, rebuilt in the party's own order (the order of `players`; a key that is no player after them).
    const inParty = (obj) => Object.fromEntries(partyEntries(obj));
    const partyEntries = (obj) => { const at = (k) => { const i = players.indexOf(k); return i < 0 ? players.length : i; }; return Object.entries(obj || {}).sort((a, b) => at(a[0]) - at(b[0])); };
    // One player's entry of result.best: his items in slot order after the stage (a food with the readable text of its trigger, null
    // when it always fires), with the chosen filling's figures at its last stage; no figures and unchanged: true without one.
    // The trigger text of a food only when it differs from the player's own on the setup he came with (the default or his kept one is not repeated).
    const shownTrigger = (setup, i, item) => { const t = (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.triggerText)((0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.effectiveTriggers)(setup, item)), orig = setups0.find((x) => x.name === setup.name); return t !== null && (!orig || t !== slotTrigger(orig, i, item)) ? t : null; };
    // Each item carries its slot and `same: true` when it is the item (and, for a food, the trigger) the player has in that slot now: the panel
    // greys it, since the slot does not change. `emptySlots`: the slots that hold nothing now and after (the panel says "empty" there).
    const setupSlots = (kind, setup) => setup[kind === 'foods' ? 'food' : 'drinks']?.['/action_types/combat'] || [];
    const bestItems = (kind, setup) => {
        const orig = setups0.find((x) => x.name === setup.name);
        return setupSlots(kind, setup).map((x, i) => (x?.itemHrid ? { item: x.itemHrid, i } : null)).filter(Boolean)
            .map(({ item, i }) => { const trigger = kind === 'foods' ? shownTrigger(setup, i, item) : null; return { item, ...(kind === 'foods' ? { trigger } : {}), slot: i, ...(orig && setupSlots(kind, orig)[i]?.itemHrid === item && trigger === null ? { same: true } : {}) }; });
    };
    const emptySlots = (kind, setup) => setupSlots(kind, setup).map((x, i) => (x?.itemHrid ? -1 : i)).filter((i) => i >= 0);
    // The same entry while the stage still runs (soFar: true): each player's leader as the lock would take it (the best ranked of his live
    // leaders), with the figure and the range of its row in the round record, the data the rounds table shows (no second computation);
    // a leader with too few reading seeds has its items and tooFew: true. The stage's end replaces it with bestEntry's.
    function liveBest(kind, base, rec, live) {
        const rowOf = new Map(rec.pools.flatMap((p) => p.leaders.map((r) => [r.id, r]))), out = {};
        for (const p of players) {
            const c = live.filter((x) => x.player === p).sort(rankFirst)[0], r = c && rowOf.get(c.id);
            if (!r) continue;
            const sp = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, [...base, ...c.ops]).find((s) => s.name === p), items = bestItems(kind, sp);
            const figures = { readingSeeds: r.readingSeeds, ...(r.tooFew ? { tooFew: true } : { gainPerUser: r.reading, low: r.low, high: r.high, ...(r.buyerNet === null ? {} : { buyerNet: r.buyerNet, netLow: r.netLow, netHigh: r.netHigh }) }) };
            // A leader without a clear gain (the buyer's gain range, the figure's otherwise, does not lie entirely above 0, or it has fewer than
            // --reading-min fresh runs, or the shared loot falls) is not a recommendation: the entry is the final's unchanged form (the player's current
            // items), flagged `unclear`, with the leader's items and figures kept as `candidate` for the panel's tooltip.
            const lo = r.buyerNet === null ? r.low : r.netLow;
            if (r.tooFew || r.readingSeeds < readMin || r.status === 'loses' || !(Number.isFinite(lo) && lo > 0)) {
                const now = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, base).find((s) => s.name === p);
                out[p] = { ...bestEntry(kind, now, null), soFar: true, unclear: true, ...(r.status === 'loses' ? { loses: true } : {}), candidate: items, ...figures };
                continue;
            }
            // `notFirst`: the pick (by the search's own runs) is not the first row of its pool's table (ordered by the fresh runs); the panel says so.
            const pool = rec.pools.find((q) => q.leaders.some((x) => x.id === r.id)), first = pool?.leaders.find((x) => x.status !== 'refuted');
            out[p] = { soFar: true, ...(first && first.id !== r.id ? { notFirst: true } : {}), items, empty: emptySlots(kind, sp), slots: setupSlots(kind, sp).length, ...figures };
        }
        return out;
    }
    function bestEntry(kind, setup, chosen, fresh, asIs = false) {
        const items = bestItems(kind, setup), empty = emptySlots(kind, setup), slots = setupSlots(kind, setup).length;
        if (!chosen) return { items, empty, slots, unchanged: true };
        const e = chosen.est, n = setups0.length;
        return { ...(asIs ? { acceptedAsIs: true } : {}), items, empty, slots, gain: e.gain, se: e.se, gainPerUser: e.gain / n, sePerUser: e.se / n, ...(e.net !== undefined ? { buyerNet: e.net, buyerNetSe: e.netSe } : {}), ...(e.own ? { ownSuppliesPerDay: e.own.gain } : {}), stage: e.stage, ...(fresh ? { fresh } : {}) };
    }

    // ---- Search ----
    let searchResult = null; // the report search() builds, for a stop that comes inside its long work (breathe)
    async function search() {
        const result = { args: settings.argsText, goal, errorRule, baseMult, z, stages: stages.map((s) => `${s.k}x${s.h}`), keep, budget, budgets, budgetSource, taxLabel: _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL, players, partySize: setups0.length, options: { ...keyOptions, ...pricesMeta, levers: [...levers], maxPaybackDays: maxPayback, ...(levers.has('shrines') ? { shrineCap: shrineOpts.cap } : {}) }, setups: setups0, steps: [], singles: [], apart: [], overBudget: [], overPayback: [], dominated, otherStyle, skippedNoExport: [], notConfirmed: [], notBestInSlot: notBest, pickCheck: { seedsPerBlock: _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_BLOCK, maxSeeds: _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_MAX, firstSeed: sureOffset + 1, minGainPct } };
        notConfirmedList = result.notConfirmed;
        searchResult = result;
        result.rounds = { firstSeeds: firstK, roundSeeds, unitHours: unitH, leaders: leadersK, pauseMult, coverage, readingStep: readStep, readingMin: readMin, lockRule, confirmSeeds: finK, confirmHours: finH, maxRounds };
        let baseOps = [], spent = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.zeroSpend)(budgets);
        const kinds = ['foods', 'drinks'].filter((k) => levers.has(k)); // the ticked ones, foods first
        partsTracker = (0,_progress_mjs__WEBPACK_IMPORTED_MODULE_19__.createParts)({ stages, keep, candidates: null, maxSteps, kinds });
        result.best = { foods: {}, drinks: {} };
        result.endedByUser = endedByUser;
        result.endedBySkip = endedBySkip;
        result.endedByCap = endedByCap;
        result.baselineOps = [];
        // A failed pick check brings back what only the failed pick had put out (race fallBack): its entry in result.notConfirmed (the latest one with its
        // id, pushed when it failed), or in result.overPayback for one that pays back too late, lists them as `back` ([] when none came back).
        const markBack = (failed, back) => { const e = [...result.overPayback, ...result.notConfirmed].findLast((x) => x.id === failed.id); if (e) e.back = back.map((c) => ({ id: c.id, desc: c.desc })); }; // the next publish carries it
        if (kinds.length) {
            // STAGE F, then STAGE D: the foods and the drinks are decided first, whole fillings of every open slot, each against the
            // baseline so far; all players' choices together are the baseline the rest of the search is measured on. Only the ticked kinds
            // run; an unticked one stays as the setup has it.
            for (const kind of kinds) {
                if (kind === 'foods') { report({ stage: 'need' }); needStore = await needBase(); } // the foods are built from the party's measured need
                const setupsNow = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps);
                const fc = await candsOfAll((p) => (kind === 'foods' ? foodStageCands(setupsNow, p) : drinkStageCands(setupsNow, p)));
                const flag = kind === 'foods' ? 'food' : 'drink';
                const refute = (c, p) => { // a leader that failed the pick check on its reading seeds leaves the race (as a failed pick does today)
                    result.notConfirmed.push({ ...row(c), step: null, kind: flag, fresh: p.fresh, ...checkOf(p.fresh, p.ending), inRace: true }); // inRace: left out by the pick check on the race's reading seeds (no run of its own), not by a confirmation
                    console.log(`${kind}: ${c.desc} not confirmed on fresh seeds (${p.fresh.seeds} per arm), left out`);
                };
                // Each round the report shows the current best of the stage (soFar), the same data as the rounds table.
                const onRound = (rec, live) => { result.best[kind] = inParty({ ...result.best[kind], ...liveBest(kind, baseOps, rec, live) }); publish(result); };
                // Each player's locked filling (his leader whose reading seeds passed the pick check) is confirmed on fresh seeds, in party order,
                // each alone against the stage's start (not the earlier players' confirmed fillings); the runs are the reading seeds, already
                // in the cache. None locked leaves him unchanged (confirmFillings in sure.mjs). A filling that fails its check reopens its player's race
                // (race reopenFor: what only it had put out comes back) on the same start, with only the players whose filling failed, until each one's
                // pick passes or none is left; a player with a confirmed filling is not reopened. baseOps then holds every confirmed filling, in party order.
                const start = baseOps, chosen = {}, freshOf = {}, asIs = new Set(), reopenFor = [];
                let open = fc;
                for (;;) {
                    const res = await race(open, start, { stage: kind, byPlayer: true, onRefute: refute, onRound, onEnd: () => publish(result), onBack: markBack, reopenFor: reopenFor.splice(0) });
                    if (!res) return stop(result);
                    const fpool = [...res.locked.values()];
                    // A pick the user accepted with "Accept current winner" is taken as it is: no check, not counted among the checks.
                    for (const c of res.accepted) asIs.add(c);
                    const checkers = players.filter((p) => fpool.some((c) => c.player === p && !asIs.has(c))); // the players with a pick to check, in party order (confirmFillings checks them in this order)
                    // The first block of every player's check is planned before the first one starts, so the row's total is the whole first-block total from the start (the stage's
                    // start arm is shared); only an extension (a pick between z/2 and z errors) adds runs, and that is not known before the readings.
                    for (const p of checkers) planSure(sureReqs(start, fpool.find((c) => c.player === p), _sure_mjs__WEBPACK_IMPORTED_MODULE_21__.SURE_BLOCK, fin.h));
                    const got = await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_21__.confirmFillings)(players, fpool, start, (ops, c) => confirmPick(ops, c, fin, kind, { index: checkers.indexOf(c.player) + 1, of: checkers.length }), ({ cand, fresh, ending }) => {
                        result.notConfirmed.push({ ...row(cand), step: null, kind: flag, fresh, ...checkOf(fresh, ending) });
                        console.log(`${kind}: ${cand.desc} not confirmed on fresh seeds (${fresh.seeds} per arm), left out`);
                        reopenFor.push(cand);
                    }, () => true, (c) => asIs.has(c));
                    if (!got) return stop(result);
                    Object.assign(chosen, got.chosen); Object.assign(freshOf, got.fresh);
                    if (!reopenFor.length) break;
                    const again = new Set(reopenFor.map((c) => c.player));
                    open = fc.filter((c) => again.has(c.player));
                }
                checkOff(); // every pick of the stage is taken or left out
                baseOps = [...start, ...players.flatMap((p) => chosen[p]?.ops ?? [])];
                const after = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps);
                for (const p of players) result.best[kind][p] = bestEntry(kind, after.find((s) => s.name === p), chosen[p], freshOf[p], !!chosen[p] && asIs.has(chosen[p]));
                result.singles.push(...fc.filter((c) => c.est).map((c) => ({ ...row(c), stage: flag, hiddenFood: true }))); // a candidate with no estimate (a Skip pressed before the first round finished) has no row
                console.log(`${kind}: ${players.map((p) => `${p} ${chosen[p] ? chosen[p].desc.slice(p.length + 1) : 'unchanged'}`).join('; ')}`);
                result.baselineOps = baseOps;
                result.drinkPruning = drinkStats;
                publish(result); // snapshot 1 (foods) and 2 (drinks)
            }
        }
        // STAGE B, the books stage (the private design's section 10): every held ability's books and every switch to a not-learned ability,
        // each measured once against this start (the baseline after foods and drinks) by the measuring loop and the break-even rule
        // (books.mjs); no pick check. The rows go to result.books; the greedy steps below merge them into the plan by payback (placement B:
        // bookPool). Its states run on the pick check's seeds (sureSeeds), first block at --books-first-hours.
        result.books = []; result.booksApart = [];
        if (booksOn) {
            const startOps = baseOps, setupsB = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, startOps), n = setups0.length;
            const q = (cp, p) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf)(cp) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, p); // the buyer's net of one run (buyer.mjs)
            for (const p of players) {
                const measure = async (ops, k, h) => {
                    const vOps = [...startOps, ...ops], seeds = sureSeeds(k);
                    report({ stage: 'books', candidatesLeft: 0, checking: p });
                    if (await ensure(seeds.flatMap((seed) => [{ ops: startOps, seed, h, tag: 'books' }, { ops: vOps, seed, h, tag: 'books' }])) !== true) return null;
                    const samples = {}, usesAll = [];
                    for (const s of seeds) { const v = cpOf(vOps, s, h); samples[s] = q(v, p) - q(cpOf(startOps, s, h), p); usesAll.push(v.players?.[p]?.abilityUsesPerDay); }
                    // A run recorded before the casts were counted has no abilityUsesPerDay: the casts are then unknown (null), never 0.
                    const uses = usesAll.every((u) => u && typeof u === 'object') ? Object.fromEntries([...new Set(usesAll.flatMap(Object.keys))].map((a) => [a, usesAll.reduce((x, u) => x + (u[a] ?? 0), 0) / usesAll.length])) : null;
                    return { samples, uses };
                };
                // A switch needs the player's learned abilities (the export): without them no switch row is made, and the player is listed as skipped.
                const learned = Array.isArray(exportFor(p)?.learnedAbilities) ? exportFor(p).learnedAbilities : null;
                if (levers.has('books') && !learned) skipNoExport('books', p);
                const got = await (0,_books_mjs__WEBPACK_IMPORTED_MODULE_11__.booksForPlayer)({ player: p, setup: setupsB.find((x) => x.name === p), learned, buy: (h) => pricer.buy(h, 0).cost, limit: payLimit, measure, firstHours: booksFirstH, fullHours: fin.h, switches: levers.has('books') });
                if (!got) return stop(result);
                const rows = levers.has('abilitylevels') ? got.rows : got.rows.filter((r) => r.kind === 'switch');
                const apart = got.apart.filter((r) => levers.has(r.kind === 'switch' ? 'books' : 'abilitylevels'));
                for (const r of [...rows, ...apart]) r.desc = bookDesc(r);
                result.books.push(...rows); result.booksApart.push(...apart);
                for (const r of rows) console.log(`books: ${bookRowText(r)}`);
                publish(result);
            }
        }
        if (levers.has('triggers')) { report({ stage: 'probe' }); probeStore = await probeBase(baseOps); }
        const setupsBase = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps);
        let cands = await candsOfAll((p) => allCandidates(setupsBase, p));
        if (onlyCands) cands = cands.filter((c) => onlyCands.includes(c.id));
        result.apart = cands.filter((c) => !c.cost.known).map((c) => ({ id: c.id, player: c.player, kind: c.kind, desc: c.desc, note: c.cost.note }));
        // Priced but over its own player's budget: listed in their own group, never ranked (so a result with no steps says why).
        result.overBudget = cands.filter((c) => c.cost.known && !(0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.affordable)(c, budgets, null)).map((c) => ({ id: c.id, player: c.player, kind: c.kind, desc: c.desc, cost: c.cost.cost, ...(c.cost.costBound ? { costBound: c.cost.costBound } : {}), ...priceFields(c.cost) }));
        cands = cands.filter((c) => c.cost.known && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.affordable)(c, budgets, null)); // each within its own player's budget
        // Monotone levers first (3.2 item 1), then the rest; screen then halving.
        cands.sort((a, b) => (b.monotone - a.monotone));
        result.candidates = cands.length;
        result.candidateList = cands.map((c) => ({ id: c.id, desc: c.desc, cost: c.cost.cost, path: c.cost.path, note: c.cost.note || "", ...(c.cost.split ? { shrineSplit: c.cost.split } : {}) }));
        publish(result); // snapshot 3: the candidates are priced (over-budget list, unknown costs, skipped swaps, the count)
        console.log(`${nOf(cands.length, 'candidate')} within budget, ${result.overBudget.length} priced over budget and ${result.apart.length} with unknown cost listed apart; ${nOf(dominated.length, 'swap')} skipped (no better on any stat), ${nOf(otherStyle.length, 'swap')} skipped (only another style's bonuses)`);

        // The rest of the search runs on the baseline (baseOps: the chosen foods and drinks): a race of every candidate (rounds, two
        // pools, K leaders each) until a pick locks, then the pick joins the baseline and the race goes on from the new baseline.
        partsTracker.setCandidates(cands.length);
        result.timeOnly = cands.filter((c) => c.timeOnly); // time-only levers (skill levels) are shown, never bought
        let cur = cands, singlesDone = false;
        const dead = new Set(); // ids of picks that failed their check (not those that only pay back too late): never tried again
        const reopenFor = []; // a pick that failed its check after its lock: the next race on the same base reopens its pool (race fallBack)
        // A step's pick its check left out, in the race or after its lock (the one path). One that only pays back past the limit ('slow') is listed once by id
        // in result.overPayback with its days and may be tried again after a later step, which can change what it earns; any other is not confirmed
        // (result.notConfirmed) and never tried again. `orig`: the race's candidate a refined pick came from.
        const refusePick = (c, orig, { fresh, ending }, mark = {}) => {
            if (ending === 'slow') {
                if (!result.overPayback.some((x) => x.id === c.id)) result.overPayback.push({ ...row(c), paybackDays: (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(c.cost.cost, fresh.buyerNet) });
            } else {
                dead.add(orig.id);
                result.overPayback = result.overPayback.filter((x) => x.id !== c.id); // refused as too late at an earlier step: listed once, by its last refusal
                result.notConfirmed.push({ ...row(c), step: step + 1, fresh, ...checkOf(fresh, ending), ...mark });
            }
            console.log(`step ${step + 1}: ${c.desc} ${ending === 'slow' ? 'pays back past the limit' : 'not confirmed'} on fresh seeds (${fresh.seeds} per arm), left out`);
        };
        // Sets accepted together whose check failed, by member ids, per base (keyOf): not offered again in that race (it restarts on the same base and
        // replays its stored rounds); no member is refuted.
        const failedSets = new Map(), failedAt = (ops) => { const k = keyOf(ops); if (!failedSets.has(k)) failedSets.set(k, new Set()); return failedSets.get(k); };
        // Greedy stacking on the race's winners.
        // The chain guard (pools.mjs dropChainStates): no candidate may lead back to a state the search has already been in.
        const chain = new Set([keyOf([]), keyOf(baseOps)]);
        const guard = (list) => { const { kept, dropped } = (0,_pools_mjs__WEBPACK_IMPORTED_MODULE_6__.dropChainStates)(list, baseOps, keyOf, chain); if (dropped.length) console.log(`  ${dropped.length} candidate(s) lead back to a state already in the chain, dropped: ${dropped.map((c) => c.id).join(', ')}`); return kept; };
        // The trigger refinement (refine.mjs): the owner's local candidates against the chain with the trigger as it stands, never to a state
        // the search has been in (the chain) or the refinement has been in.
        const visitedFor = (c) => new Set([...chain, keyOf([...baseOps, ...c.ops])]);
        const refineAt = (chainOps, c, fin, visited) => (0,_refine_mjs__WEBPACK_IMPORTED_MODULE_24__.refineTrigger)(c, {
            locals: (cur) => {
                const at = [...chainOps, ...cur.ops];
                const all = (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.localCands)((0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, at).find((x) => x.name === c.player), c.player, probeStore, c.owner);
                const { kept, dropped } = (0,_pools_mjs__WEBPACK_IMPORTED_MODULE_6__.dropChainStates)(all, at, keyOf, visited);
                if (dropped.length) console.log(`  ${dropped.length} refinement(s) of ${c.owner.split('/').pop()} lead back to a state already visited, dropped`);
                return kept;
            },
            judge: async (cur, list) => {
                const at = [...chainOps, ...cur.ops];
                if (!await ensure([...req(at, fin.h, fin.k * baseMult, 'base'), ...list.flatMap((l) => reqPair(at, [...at, ...l.ops], fin.h, fin.k, 'variant'))])) return null;
                for (const l of list) l.est = estimate(at, l, fin, fin.k * baseMult);
                return list;
            },
            rank,
            join: (cur, next) => { visited.add(keyOf([...chainOps, ...next.ops])); return { ...next, desc: (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_8__.joinTriggerDesc)(cur.desc, next.desc), est: undefined, history: undefined }; },
        });
        // A step joins the chain (one path for a lone pick and a set accepted together): every member is paid and joins the base; a set is one step whose
        // row is the members joined (" + "), their summed cost and the set's fresh reading, with `members` (each one's marginal: the set against the set
        // without it, on the same seeds). The race restarts on the new base with the survivors, rebuilt from the new setup (a survivor whose change no
        // longer applies drops out): a place the step changed (an equipment slot, a room, a shrine, the ability order) gets every change of its REBUILT kinds from
        // the new setup, the next level included; the other changes keep only their survivors, so a loadout step does not re-add dozens. `orig`: the race's candidate a refined pick came from.
        // THE MERGE (the private design's section 10, placement B): each round, the books or switch row not yet taken with the shortest payback
        // is compared with the race's pick, and the shorter payback is taken; a taken row is bought through takeStep (its levels join the base,
        // its cost leaves its player's budget) and the race runs again on top of it. Both paybacks come from payback() (books.mjs for a row,
        // paybackDays, its no-lead case, for a race pick). Known weak point (result.md and docs/codebase/payback.md say it): a race pick's
        // payback is measured on top of the plan so far, a row's against the baseline, and only a row's settled-in levels are bought. A row
        // whose levels do not pay back inside the Payback limit (or the 5-year horizon) is never taken.
        const horizon = payLimit; // the user's limit, or the 5-year horizon
        const bookPool = result.books.filter((r) => r.ops && r.payback != null && r.payback <= horizon).map((r) => ({
            id: `${r.kind}:${r.player}:${r.slot}:${short(r.ability)}:${r.to}`, kind: r.kind === 'switch' ? 'switch' : 'books', player: r.player, ops: r.ops, groups: [`${r.player}:ability${r.slot}`], monotone: false,
            desc: bookDesc(r), cost: { cost: r.cost, known: true, path: '', ...(r.costBound ? { costBound: r.costBound } : {}) },
            est: { gain: r.gain, se: r.gainSe, net: r.gain, netSe: r.gainSe, payback: r.payback, accepted: true, stage: 'books' }, book: r }));
        const nextRow = () => bookPool.filter((b) => !b.book.step && !b.book.notTaken && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.affordable)(b, budgets, spent)).sort((a, b) => a.est.payback - b.est.payback)[0] ?? null;
        // The rows not yet taken that their player's budget can pay, as rows of the race's paid pool (status 'books'): the rounds table and its chart
        // list them by payback beside the race's own changes, the order the merge buys in. Display only: the race reads none of them. Their figure is
        // the buyer's gain on the day bought (measured once, not run again), its range 2 errors; no party figure (the books stage measures the buyer's).
        const bookRows = (key) => (key !== 'paid' ? [] : bookPool.filter((b) => !b.book.step && !b.book.notTaken && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.affordable)(b, budgets, spent)).map((b, i) => ({
            id: b.id, built: -1 - i, player: b.player, desc: b.desc, change: null, cost: b.cost.cost, seeds: b.book.seeds, readingSeeds: b.book.seeds, searchHours: null, readHours: null, hours: null,
            tooFew: false, few: false, status: 'books', screen: b.est.net, reading: null, low: null, high: null, buyerNet: b.est.net, netLow: b.est.net - 2 * b.est.netSe, netHigh: b.est.net + 2 * b.est.netSe,
            payback: b.est.payback, paybackLow: null, paybackHigh: null, book: { mark: b.book.mark, knee: b.book.knee, to: b.book.to, upTo: b.book.upTo } })));
        const pickPayback = (list) => { const cost = list.reduce((a, m) => a + m.cost.cost, 0); return cost <= 0 ? 0 : (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(cost, list.reduce((a, m) => a + (m.est?.net ?? 0), 0)) ?? Infinity; };
        let step = 0;
        const REBUILT = new Set(['equip', 'owned', 'house', 'shrine', 'order']);
        const takeStep = async (members, fresh, asIs, marginals, orig = members[0]) => {
            checkOff(); // the pick is taken: its row is done
            for (const m of members) { spent = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.pay)(spent, m); purchases = (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.bookPurchases)(purchases, m); }
            baseOps = [...baseOps, ...setOps(members)];
            chain.add(keyOf(baseOps));
            const taken = new Set([orig.id, ...members.map((m) => m.id)]);
            result.overPayback = result.overPayback.filter((x) => !taken.has(x.id)); // refused as too late at an earlier step, taken now: no longer left out
            const running = { runningCost: Object.values(spent).reduce((a, x) => a + x, 0), runningSpend: { ...spent } };
            if (members.length === 1) {
                const best = members[0];
                // `accepted` is the pick check's reading, the one that decided: the search's own few seeds may have read the same change as not accepted.
                // A books or switch row: its gain is the buyer's (the stage measures no party gain), its payback the row's own; versus: the race pick's payback it beat.
                const book = best.book ? { gainPerUser: null, sePerUser: null, book: best.book, versus: Number.isFinite(best.versus) ? best.versus : null } : {};
                result.steps.push({ ...row(best), ...(asIs ? { acceptedAsIs: true } : fresh ? { fresh, accepted: fresh.accepted } : { fresh }), kind: best.kind, owner: best.owner, ...book, ...running });
                console.log(`step ${step + 1}: ${best.desc}, gain ${fmt(best.est.gain)} ± ${fmt(best.est.se)}, cost ${fmt(best.cost.cost)}`);
            } else {
                const cost = members.reduce((a, m) => a + m.cost.cost, 0), n = setups0.length, ps = [...new Set(members.map((m) => m.player))];
                // Payback per buyer (design: his members' cost over his own net, the limit on him): the row shows the buyer the limit binds, the longest payback,
                // with that buyer's net; every buyer's figures stay on the step (buyers), so a window draws them and never recomputes them.
                const buyers = goal === 'profit' && fresh.buyers ? Object.fromEntries(Object.entries(fresh.buyers).map(([p, b]) => [p, { ...b, payback: b.cost > 0 && b.buyerNet > 0 ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackDays)(b.cost, b.buyerNet) : null }])) : null;
                const binding = buyers && Object.entries(buyers).reduce((a, e) => (!a || (e[1].payback ?? -1) > (a[1].payback ?? -1) ? e : a), null);
                const mark = (r) => r && { gainPerUser: r.gain / n, sePerUser: r.se / n, ...(r.buyerNet !== undefined ? { buyerNet: r.buyerNet, buyerNetSe: r.buyerNetSe } : {}), seeds: r.seeds };
                result.steps.push({ id: (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.setKey)(members), player: ps.length === 1 ? ps[0] : null, players: ps, ops: setOps(members), desc: members.map((m) => m.desc).join(' + '), ...perUser(fresh.gain, fresh.se), gain: fresh.gain, se: fresh.se, cost,
                    ...(binding ? { buyerNet: binding[1].buyerNet, buyerNetSe: binding[1].buyerNetSe, payer: binding[0], buyers } : {}), payback: binding ? binding[1].payback : null, accepted: true, fresh, kind: 'set',
                    costPath: members.map((m) => m.cost.path).filter(Boolean).join(' + '), note: '', members: members.map((m) => ({ id: m.id, desc: m.desc, player: m.player, cost: m.cost.cost, kind: m.kind, costPath: m.cost.path, ...(m.cost.insteadOf ? { insteadOf: m.cost.insteadOf, ...(m.cost.purchase ? { purchase: m.cost.purchase } : {}) } : {}), marginal: mark(marginals?.get(m)) })), ...running });
                console.log(`step ${step + 1}: together ${members.map((m) => m.desc).join(' + ')}, gain ${fmt(fresh.gain)} ± ${fmt(fresh.se)}, cost ${fmt(cost)}`);
            }
            publish(result); // snapshot 5: a confirmed step; the row is final
            step++;
            const setupsNow = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps);
            // The books rows not yet taken follow the plan: their op goes to the slot their ability is in now (a reorder moves it); a row whose ability a step took out is closed.
            for (const b of bookPool) {
                if (b.book.step || b.book.notTaken) continue;
                const at = (0,_books_mjs__WEBPACK_IMPORTED_MODULE_11__.bookSlotNow)(b.book, setupsNow.find((x) => x.name === b.player).abilities);
                if (at === null) b.book.notTaken = 'slotTaken';
                else { b.ops = b.book.ops.map((o) => ({ ...o, index: at })); b.groups = [`${b.player}:ability${at}`]; }
            }
            const touched = new Set(members.flatMap((m) => m.groups));
            const ids = new Set(members.flatMap((m) => [m.id, m === members[0] ? orig.id : m.id]));
            const survivors = new Set(cur.filter((c) => !ids.has(c.id) && c !== orig && !c.timeOnly).map((c) => c.id));
            cur = (await candsOfAll((p) => allCandidates(setupsNow, p))).filter((c) => !dead.has(c.id) && c.cost.known && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.affordable)(c, budgets, spent) && (
                c.groups.some((g) => touched.has(g)) && REBUILT.has(c.kind)
                    ? (c.monotone || !onlyCands || onlyCands.includes(c.id))
                    : c.groups.some((g) => touched.has(g)) && (c.kind === 'trigger' || c.kind === 'food-fill') ? false // stale: built on the owner's old list / old foods
                        : survivors.has(c.id)));
            // (The owner's coordinate-wise rounds ran before the pick was confirmed: refineTrigger.)
            cur = guard(cur).filter((c) => !c.timeOnly);
        };
        for (; step <= maxSteps;) { // (the race runs once more after the last step, so the leaders are the ones for the final base; no pick joins past maxSteps)
            const label = `step ${step + 1}`, at = step === 0 ? 'screen' : `greedy step ${step}`; // `at`: this step's race stage, the row its checks are drawn on
            // A leader that fails the pick check on its reading seeds leaves the race (refusePick; inRace: it had no run of its own).
            const refuteStep = (c, p) => {
                refusePick(c, c, p, { inRace: true });
                publish(result);
            };
            const res = await race(cur, baseOps, { stage: at, byPlayer: false, onRefute: refuteStep, onEnd: () => publish(result), onBack: markBack, reopenFor: reopenFor.splice(0), failedSets: failedAt(baseOps), left: (p) => (p in budgets ? budgets[p] - (spent[p] ?? 0) : 0), extraRows: step < maxSteps ? bookRows : null });
            if (!res) return stop(result);
            // From here until its pick is taken (takeStep) or left out (the next race), the Change's work is its check on its row (checkOn): the original base the
            // first step's single rows need, a trigger pick's refinement and its measurement, a budget-group race, the pick check itself. A race that picked
            // nothing, the race after the last step and a pick taken as it is ("Accept current winner") have no check: the row is done.
            const toCheck = step >= maxSteps ? null : res.groups ? [...new Set(res.groups.flat())] : res.set ? res.set : res.locked && !res.accepted.includes(res.locked) ? [res.locked] : null;
            if (toCheck) checkOn(label, at, whatOf(toCheck));
            if (!singlesDone) {
                singlesDone = true;
                // The original base (no food or drink change), per user, in the goal's unit: the mean over the base seeds of the confirmation's block.
                // The rows below are measured against the baseline, this figure stays the original base.
                if (!await ensure(req([], fin.h, fin.k * baseMult, 'base'))) return stop(result);
                { const bs = pick([], fin.h, fin.k * baseMult); result.basePerUser = bs.reduce((a, i) => a + val([], i, fin.h), 0) / bs.length / setups0.length; }
                ({ rows: result.singles, notShown: result.singlesNotShown } = singleRows(cands, baseOps, result.singles));
                publish(result); // snapshot 4: the first race has a pick (each change alone, the base)
            }
            logCandidates(step + 1, res.leaders.filter((c) => !c.timeOnly).slice(0, 5));
            // The merge: the best row not yet taken against the race's pick (a lone pick, a set, or the first budget group); a pick the user
            // accepted as it is always joins. The row with the shorter payback is bought; the race runs again on top of it.
            const rowNext = step < maxSteps && !res.accepted?.length ? nextRow() : null;
            if (rowNext) {
                const racing = res.locked ? [res.locked] : res.set ?? res.groups?.[0] ?? [], versus = racing.length ? pickPayback(racing) : Infinity;
                if (rowNext.est.payback < versus) {
                    rowNext.versus = versus;
                    for (const b of bookPool) if (b !== rowNext && b.player === rowNext.player && (b.book.slot === rowNext.book.slot || b.book.ability === rowNext.book.ability)) b.book.notTaken ??= 'slotTaken';
                    console.log(`${label}: ${rowNext.desc}, payback ${paybackWords(rowNext.est.payback)}, before the race's pick (${Number.isFinite(versus) ? paybackWords(versus) : 'none'})`);
                    await takeStep([rowNext], null, false, null);
                    rowNext.book.step = result.steps.length;
                    continue;
                }
            }
            // The locked pick joins only once it is confirmed on fresh seeds against the chain as it is now (the same cache as its reading
            // seeds); one that is not is left out (refusePick). No lock ends the chain. A trigger pick is refined
            // first, so the row that is confirmed and shown is the owner's trigger from its value in the chain to its final one.
            const ok = res.locked && step < maxSteps ? [res.locked] : [];
            const checkPickAt = async (c) => {
                let cand = c;
                if (c.kind === 'trigger') {
                    cand = await refineAt(baseOps, c, fin, visitedFor(c));
                    if (cand === null) return null;
                    if (cand !== c) { // the refined change is measured against the chain as one change (the figures the row shows)
                        checkOn(label, at, whatOf([cand]));
                        if (!await ensure([...req(baseOps, fin.h, fin.k * baseMult, 'base'), ...reqPair(baseOps, [...baseOps, ...cand.ops], fin.h, fin.k, 'variant')])) return null;
                        cand.est = estimate(baseOps, cand, fin, fin.k * baseMult);
                        console.log(`  ${label}: ${c.desc} refined to ${cand.desc}, gain ${fmt(cand.est.gain)} ± ${fmt(cand.est.se)}`);
                    }
                }
                const r = await confirmPick(baseOps, cand, fin, label, null, at);
                return r && { ...r, cand };
            };
            // A set accepted together (the race's `set`): checked as one change against the chain, each member left out once (sure.mjs checkSet). One
            // that fails refutes no one: the race restarts on the same base without offering it again. What passes is one step holding its members.
            // A set that does not fit the budgets: its groups race as candidates (one pool ranked by raw gain: a group is raced at cost 0, so the race's
            // own order and elimination, the bar tie included, read its buyers' summed net; its members' costs are in `members`), and the winner is the
            // set checked below. No winner, or a check that fails, puts the set by: the race restarts without offering it again.
            if (res.groups && step < maxSteps) {
                const gc = res.groups.map((g) => ({ id: (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.setKey)(g), kind: 'group', members: g, player: g[0].player, buyers: [...new Set(g.map((m) => m.player))], desc: g.map((m) => m.desc).join(' + '), ops: setOps(g), groups: [...new Set(g.flatMap((m) => m.groups))], monotone: false, cost: { cost: 0, known: true, path: '' } }));
                const gr = await race(gc, baseOps, { stage: `${step === 0 ? 'screen' : `greedy step ${step}`} groups`, byPlayer: false, onRefute: (c) => console.log(`${label}: the group ${c.desc} not confirmed on its reading seeds`), onEnd: () => publish(result), asCheck: true });
                if (!gr) return stop(result);
                const win = gr.locked ?? (gr.set?.length === 1 ? gr.set[0] : null);
                if (!win) { failedAt(baseOps).add(res.togetherKey); console.log(`${label}: no budget group won, the set is put by`); continue; }
                res.set = win.members;
            }
            if (res.set && step < maxSteps) {
                const got = await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_21__.checkSet)(res.set, measureSet(baseOps, fin, label, at), { z, goal });
                if (got === null) return stop(result);
                if (!got.passed) leftOutByCheck(at, got.set, got.fresh, got.ending);
                if (!got.passed) { failedAt(baseOps).add((0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.setKey)(res.set)); failedAt(baseOps).add(res.togetherKey); console.log(`${label}: the set ${res.set.map((c) => c.desc).join(' + ')} not confirmed on fresh seeds, no member refuted`); continue; }
                if (got.left.length) console.log(`${label}: left out of the set (marginal not confirmed): ${got.left.map((c) => c.desc).join(', ')}`);
                await takeStep(got.set, got.fresh, false, got.marginals);
                continue;
            }
            if (!ok.length) break;
            // A pick the user accepted with "Accept current winner" joins as it is: no refinement, no pick check, no fresh reading (result.steps[].acceptedAsIs).
            const asIs = ok.length > 0 && res.accepted.includes(res.locked);
            const picked = asIs ? { best: res.locked, orig: res.locked, fresh: null, failed: [] } : await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_21__.firstConfirmed)(ok, checkPickAt, ({ cand, orig, fresh, ending }) => {
                refusePick(cand, orig, { fresh, ending });
                // reopenFor refutes it in every later race on this base. One that pays back too late stays in `cur`, as one refused in the race does, so
                // the next step's rebuild can offer it again.
                if (ending !== 'slow') cur = cur.filter((f) => f !== orig);
                reopenFor.push(orig);
                publish(result); // snapshot 5: a failed pick
            });
            if (picked === null) return stop(result);
            if (!picked.best) continue; // not confirmed: it left the race, the race goes on without it
            await takeStep([picked.best], picked.fresh, asIs, null, picked.orig);
        }
        // Every books or switch row the plan did not take says why (result.books[].notTaken; a taken one has its step): unsettled (no level
        // settled in, some may pay back: the range), noPayback (no level pays back inside the limit), slotTaken (another change to the same
        // ability slot or ability was bought), overBudget (its player's budget left was too small), stepLimit (the plan ended at --max-steps).
        for (const r of result.books) if (!r.step) r.notTaken ??= !r.ops ? (r.upTo > r.to ? 'unsettled' : 'noPayback') : !(r.payback <= horizon) ? 'noPayback' : !(0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.affordable)({ player: r.player, cost: { cost: r.cost } }, budgets, spent) ? 'overBudget' : 'stepLimit';
        // One confirmation on fresh seeds (3.3): the original base against the final result (the chosen foods and drinks and every
        // accepted step), so the combined gain is shown.
        if (baseOps.length) {
            report({ stage: 'confirmation', candidatesLeft: 0 });
            const fs = pick([], fin.h, fin.k * baseMult, true), vs = pick(baseOps, fin.h, fin.k, true);
            // The gain's base is the original base on the result's own seeds (vs); the other base seeds of fs feed the error.
            if (!await ensure([...fs.map((i) => ({ ops: [], seed: i, h: fin.h, tag: 'confirm' })), ...vs.map((i) => ({ ops: [], seed: i, h: fin.h, tag: 'confirm' })), ...vs.map((i) => ({ ops: baseOps, seed: i, h: fin.h, tag: 'confirm' }))])) return stop(result);
            const v = vs.map((i) => val(baseOps, i, fin.h)), b = fs.map((i) => val([], i, fin.h)), bSame = vs.map((i) => val([], i, fin.h));
            let { gain, se } = diffStat(v, b, bSame); // the search's one rule (buyer.mjs diffStat)
            const total = Object.values(spent).reduce((a, x) => a + x, 0);
            const vcp = vs.map((i) => cpOf(baseOps, i, fin.h)), bcp = fs.map((i) => cpOf([], i, fin.h)), bcpSame = vs.map((i) => cpOf([], i, fin.h));
            const shared = diffStat(vcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf), bcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf), bcpSame.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.lootOf)), n = setups0.length;
            if (goal === 'profit') ({ gain, se } = shared); // the party line is the shared loot gain on the fresh runs, like the rows' party figure
            const ownBy = Object.fromEntries(players.map((p) => [p, diffStat(vcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, p)), bcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, p)), bcpSame.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.suppliesOf)(cp, p))).gain]));
            const own = goal === 'profit' ? { sharedGainPerUser: shared.gain / n, sharedSePerUser: shared.se / n, sharedSeSamePerUser: shared.seSame / n, ownSuppliesByPlayer: ownBy, paybackOwnByPlayer: Object.fromEntries(players.map((p) => [p, paybackOwnOf(spent[p] || 0, shared.gain / n, ownBy[p])])) } : {};
            const buyerByPlayer = goal === 'profit' ? Object.fromEntries(players.map((p) => { const b = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.buyerNet)(vcp, bcp, p, n, errorRule, z, bcpSame); return [p, { gain: b.net, se: b.se, seSame: b.seSame, payback: spent[p] > 0 && b.net > 0 ? spent[p] / b.net : null }]; })) : undefined;
            result.confirmation = { seeds: { base: fs, result: vs }, gain, se, ...perUser(gain, se), accepted: gain > 0 && gain >= z * se, cost: total, runningSpend: { ...spent }, payback: goal === 'profit' && gain > 0 ? total / gain : null, ...own, ...(buyerByPlayer ? { buyerByPlayer } : {}), ops: baseOps };
        }
        return done(result);
    }

    // How a row was priced, for the window's price path (src/whatif/panel.mjs pricePath): the cost path and note. A change to a slot already changed also
    // carries what it replaces (insteadOf) and the slot's whole purchase (purchase): its cost is only the difference. One helper for every list.
    function priceFields(cost) {
        return { costPath: cost.path, note: cost.note || '', ...(cost.split ? { shrineSplit: cost.split } : {}), ...(cost.insteadOf ? { insteadOf: cost.insteadOf, ...(cost.purchase ? { purchase: cost.purchase } : {}) } : {}) };
    }
    // Per user: the party figure split equally over the party (the contract's gainPerUser / sePerUser).
    const perUser = (gain, se) => ({ gainPerUser: gain / setups0.length, sePerUser: se / setups0.length });
    function row(c) {
        const est = c.est, n = setups0.length;
        const split = goal === 'profit' && est.shared ? { sharedGainPerUser: est.shared.gain / n, sharedSePerUser: est.shared.se / n, sharedSeSamePerUser: est.shared.seSame / n, ownSuppliesPerDay: est.own.gain, ownSuppliesSe: est.own.se, paybackOwn: paybackOwnOf(c.cost.cost, est.shared.gain / n, est.own.gain) } : {};
        return { ...split, ...(c.timeOnly ? { timeOnly: true } : {}), id: c.id, player: c.player, kind: c.kind, ops: c.ops, desc: c.desc, ...perUser(c.est.gain, c.est.se), cost: c.cost.cost, ...(c.cost.costBound ? { costBound: c.cost.costBound } : {}), ...priceFields(c.cost), gain: c.est.gain, se: c.est.se, payback: c.est.payback, score: c.est.score, accepted: c.est.accepted, judged: c.est.judged ?? null, ...(c.est.net !== undefined ? { buyerNet: c.est.net, buyerNetSe: c.est.netSe, buyerNetSeSame: c.est.netSeSame } : {}), lastStage: c.est.stage, stageIndex: c.history?.length ?? 0, history: c.history?.map((h) => ({ stage: h.stage, gain: h.gain, se: h.se, seeds: h.seeds, baseSeeds: h.baseSeeds })) };
    }
    // "Each change alone": only a change with a reading from reading seeds (at least --reading-min of them, on the baseline the race ran from) is a
    // row, and its figures are the reading's (figure, error, buyer's gain, error, payback, accepted by the search's own rule); the others are counted
    // (notShown), never listed. Ordered by the one comparator (rankEst on the reading's own score, net and gain: a free change with a gain first).
    function singleRows(list, base, rest) {
        const picked = [];
        let notShown = 0;
        for (const c of list.filter((x) => x.est)) {
            const k = readCount(base, c, unitH);
            if (k < readMin || k < 2) { notShown++; continue; }
            const r = readingOf(base, c, k, unitH), plain = row(c);
            const cost = c.cost.cost, net = goal === 'profit' ? r.net : undefined;
            const score = goal === 'profit' ? (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.scoreOf)(net, cost, c.monotone) : cost <= 0 ? (r.gain > 0 ? Infinity : r.gain) : r.gain / cost;
            const split = net !== undefined && plain.sharedGainPerUser !== undefined ? { sharedGainPerUser: r.figure, sharedSePerUser: r.sePerUser, ownSuppliesPerDay: r.figure - r.net, paybackOwn: paybackOwnOf(cost, r.figure, r.figure - r.net) } : {};
            picked.push({ est: { score, net, gain: r.gain }, row: { ...plain, ...split, gain: r.gain, se: r.se, gainPerUser: r.figure, sePerUser: r.sePerUser, payback: r.payback ?? null, accepted: r.accepted && !c.est.judged, readingSeeds: k, ...(net !== undefined ? { buyerNet: r.net, buyerNetSe: r.netSe } : {}) } });
        }
        // One row per setting (alternatives.mjs): the other rows of a setting get hiddenAlt and stay in the result; the order is the same one comparator.
        const estOf = new Map(picked.map((x) => [x.row, x.est])), mine = picked.sort((a, b) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_26__.rankEst)(a.est, b.est)).map((x) => x.row);
        (0,_alternatives_mjs__WEBPACK_IMPORTED_MODULE_4__.hideSettingAlternatives)(mine, (r) => estOf.get(r));
        return { rows: [...mine, ...rest], notShown };
    }
    // The report as it stands (his go 2026-11-11: the whole report unfolds live): one function builds it, the live snapshots and the final
    // result both come from it (the final result is the last snapshot plus the parts only the end has: the confirmation, the skills
    // report, the timing). A copy of the arrays the search still appends to; `timeOnly` is the search's own working list, never reported.
    function snapshot(result) {
        const { timeOnly, ...rest } = result;
        return { ...rest, ...(changeLog.size ? { changes: [...changeLog.values()] } : {}), steps: [...result.steps], notConfirmed: [...result.notConfirmed], overPayback: [...result.overPayback], skippedNoExport: skippedGroup() };
    }
    // Hands the snapshot to the sink (the Node shell sends it to the runner when there is an IPC channel).
    function publish(result) {
        outSink.partial(snapshot(result));
    }
    const endedMd = (n, skip) => (skip ? `ended by you during round ${n + 1}, its finished runs kept` : `ended by you after round ${n}`); // result.endedByUser: the rounds the stage finished; a Skip ends the round in flight
    const abilityName = (h) => short(h).replaceAll('_', ' ');
    const bookChangeText = (r) => (r.kind === 'switch' ? `ability ${r.slot + 1}: ${r.was ? `${abilityName(r.was.ability)} ${r.was.level}` : 'empty'} -> learn ${abilityName(r.ability)}${r.dayOne != null ? ` (day one ${fmt(r.dayOne)} ± ${fmt(r.dayOneSe)})` : ''}` : `${abilityName(r.ability)} ${r.from}`);
    const bookLevelsText = (r) => (r.kind === 'switch' && !(r.to >= 1) ? 'no switch' : r.to === r.from && r.kind !== 'switch' ? 'none' : `${r.kind === 'switch' ? `learn to ${r.to}` : `to ${r.to}`}${r.upTo > r.to ? `, up to ${r.upTo}` : ''}`);
    const bookMarkText = (r) => (r.mark === 'notEven' ? `not even: the gain stops between ${r.knee.from} and ${r.knee.to}` : r.mark === 'assumed' ? 'evenness assumed' : r.mark === 'even' ? 'even' : '-');
    // A books row's desc (every row of result.books and result.booksApart carries it; the merge's steps too): the abilities by their slugs, so the
    // window words them in the page's language (panel.mjs localizeDesc). A held ability "<p> <ability> <from> -> <to>" ("<p> <ability> <from>" when
    // no level is recommended), a switch "<p> <old ability> <its level> -> <new ability> <to>" ("—" for an empty slot; no level when none).
    const bookDesc = (r) => (r.kind === 'switch'
        ? `${r.player} ${r.was ? `${short(r.was.ability)} ${r.was.level}` : '—'} -> ${short(r.ability)}${r.to >= 1 ? ` ${r.to}` : ''}`
        : `${r.player} ${short(r.ability)}${r.from != null ? ` ${r.from}` : ''}${r.to > r.from ? ` -> ${r.to}` : ''}`);
    const NOT_TAKEN_MD = { unsettled: 'not taken: no level settled in', noPayback: 'not taken: no level pays back in time', slotTaken: 'not taken: another change to this ability was bought', overBudget: 'not taken: over the budget left', stepLimit: 'not taken: the plan reached its step limit' };
    const bookRowText = (r) => `${r.player} ${bookChangeText(r)}: ${bookLevelsText(r)}, cost ${fmt(r.cost)}, payback ${paybackWords(r.payback)}, ${bookMarkText(r)}, ${r.states} states`;
    // A payback in the report and the log, in the window's own units (payback.mjs paybackUnit), in English: the report file has no language.
    const paybackWords = (days) => { const u = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_22__.paybackUnit)(days); return !u ? '-' : u.unit === 'under' ? '< 1 day' : u.unit === 'over' ? `over ${u.n} years` : `${u.n} ${u.unit === 'days' && u.n === 1 ? 'day' : u.unit}`; };
    const fmt = (x) => (x == null ? '-' : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(1));
    const unit = () => (goal === 'exp' ? 'EXP/h' : 'coin/day ' + _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL);

    function timing(result) {
        const runs = [...cache.values()];
        result.timing = { wallMinutes: (Date.now() - t0) / 60000, runsThisCall: wallLog.length, coreHoursThisCall: wallLog.reduce((a, r) => a + r.wallSeconds, 0) / 3600, simHoursThisCall: wallLog.reduce((a, r) => a + r.h, 0), coreHoursAllRuns: runs.reduce((a, r) => a + r.wallSeconds, 0) / 3600, simHoursAllRuns: runs.reduce((a, r) => a + r.hours, 0) };
        result.timing.secondsPerSimHour = result.timing.simHoursAllRuns ? result.timing.coreHoursAllRuns * 3600 / result.timing.simHoursAllRuns : null;
    }
    // The report at a stop is the leaders as they stand: the last round (result.round) and, when the first race has not ended, every
    // candidate's figure so far as the single changes.
    function stop(result) {
        if (lastRound) result.round = lastRound;
        if (liveCands && !result.singles.some((s) => !s.hiddenFood)) ({ rows: result.singles, notShown: result.singlesNotShown } = singleRows(liveCands, lastBase, result.singles));
        timing(result); result.incomplete = true; result.stoppedBy = stopSignal.requested ? 'stop request' : '--max-minutes';
        outSink.stopped(snapshot(result), { replay: !wallLog.length });
        report({ stage: 'stopped' });
        console.log(`stopped by ${result.stoppedBy}; rerun the same command to resume`);
        return { stopped: true }; // the shell exits with code 3
    }
    function done(result) {
        if (lastRound) result.round = lastRound;
        timing(result);
        let skillLines = [];
        if (levers.has('skills')) {
            const bk = keyOf([]);
            const baseCps = pick([], fin.h, fin.k * baseMult).map((s) => cache.get(bk + '#' + s)?.byHours[fin.h]).filter(Boolean);
            const sk = (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_9__.skillReport)({ singles: result.singles, cands: result.timeOnly, setups: setups0, players, baseCps, names: setups0.map((s) => s.name), left: skillOpts.left, reqList: _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_31__, items: itemDetailMap, styles: combatStyleDetailMap, goal, fmt });
            result.skills = sk.json;
            skillLines = sk.lines;
        }
        const L = [`# What-if result`, '', `Run: \`node tools/whatif/optimize.mjs ${result.args}\``, '', `Goal: ${goal === 'exp' ? 'party EXP per hour' : 'party profit per day, ' + _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL}. Budget per player: ${partyEntries(budgets).map(([p, b]) => `${p} ${b === Infinity ? _budgets_mjs__WEBPACK_IMPORTED_MODULE_14__.NO_LIMIT_TEXT : fmt(b)}`).join(', ')} (${budgetSource}). Error rule: ${errorRule}, gain on the same seeds, accept at ${z} se. Rounds: ${firstK} seeds of ${unitH} h for every candidate, then ${roundSeeds} more per round for those not paused; ${leadersK} leaders per pool, paused below the leaders' lower bound at ${pauseMult} errors, ranges at ${(coverage * 100).toFixed(0)}% coverage. Costs ${_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL} on every sale.`, ''];
        // The cost path as the report shows it: the note without the upper-bound caveat (the "≤" on the cost carries that).
        const pathMd = (s) => { const note = (s.note || '').replace('; upper bound (XP inside the level unknown)', ''); return s.costPath + (note ? ' (' + note + ')' : '') + (s.insteadOf ? `; instead of ${s.insteadOf.map((x) => (x.books ? `${x.books} x ${short(x.item)}` : `${short(x.item)} +${x.level}`)).join(' and ')}, no longer bought` : ''); };
        // A gain within one error of zero reads "no change" with the real value in brackets (a file has no hover); the error is in the same cell ("value ± se").
        const signed = (v) => (v > 0 ? '+' : '') + fmt(v);
        const gainMd = (v, se) => (Number.isFinite(v) && Number.isFinite(se) && Math.abs(v) < se ? `no change (${signed(v)} ± ${fmt(se)})` : `${fmt(v)} ± ${fmt(se)}`);
        const buyerMd = (s) => (Number.isFinite(s.buyerNet) ? gainMd(s.buyerNet, s.buyerNetSe) : '-');
        const NO_COST = 'N/A'; // a cost of exactly 0 has nothing to pay back (a cost above 0 with no gain keeps "-")
        const paybackMd = (s) => { const v = s.paybackOwn !== undefined ? s.paybackOwn : s.payback; return v == null && s.cost === 0 ? NO_COST : paybackWords(v); };
        // Best foods and drinks: one line per player, items in slot order, a food's trigger in brackets; a player left unchanged says so.
        const bestKinds = [['foods', 'Best foods'], ['drinks', 'Best drinks']].filter(([k]) => Object.keys(result.best?.[k] || {}).length);
        if (bestKinds.length) {
            L.push('## Best foods and drinks', '');
            for (const [kind, label] of bestKinds) {
                L.push(`### ${label}${endedByUser[kind] !== undefined ? ` (${endedMd(endedByUser[kind], endedBySkip[kind])})` : ''}`, '');
                for (const [p, e] of partyEntries(result.best[kind])) L.push(`- ${p}: ${e.acceptedAsIs ? '[accepted as is] ' : ''}${e.items.map((x) => x.item.split('/').pop() + (x.trigger ? ` (${x.trigger})` : '')).join(', ') || 'none'}${e.unchanged ? ' (no change)' : Number.isFinite(e.buyerNet) ? ` (party gain ${fmt(e.gainPerUser)} ± ${fmt(e.sePerUser)}, buyer's gain ${fmt(e.buyerNet)} ± ${fmt(e.buyerNetSe)} per day${Number.isFinite(e.ownSuppliesPerDay) ? `; ${fmt(e.gainPerUser)} loot share ${e.ownSuppliesPerDay <= 0 ? `+ ${fmt(-e.ownSuppliesPerDay)} food and drink saved` : `- ${fmt(e.ownSuppliesPerDay)} more food and drink bought`}` : ''})` : ''}`);
                L.push('');
            }
            L.push('Everything below is measured on top of these foods and drinks.', '');
        }
        for (const [stage, n] of Object.entries(endedByUser)) if (stage !== 'foods' && stage !== 'drinks') L.push(`The ${stage} stage was ${endedMd(n, endedBySkip[stage])}.`, '');
        L.push('## Changes, in order', '','| # | Change | Party gain per user | Buyer\'s gain per day | Cost | Payback | Running cost | Cost path |', '|---|---|---|---|---|---|---|---|');
        result.steps.forEach((s, i) => {
            L.push(`| ${i + 1} | ${s.desc}${s.acceptedAsIs ? ' (accepted as is)' : ''}${s.members ? ' (accepted together)' : ''}${s.book ? ` (books: before the race's pick${s.versus != null ? `, ${paybackWords(s.versus)}` : ''})` : ''} | ${s.book ? '-' : gainMd(s.gainPerUser, s.sePerUser)} | ${buyerMd(s)} | ${s.costBound === 'upper' ? '≤ ' : ''}${fmt(s.cost)} | ${paybackMd(s)} | ${fmt(s.runningCost)} | ${pathMd(s)} |`);
            // A set accepted together: one indented line per member, with its own gain (the set against the set without it, same seeds).
            for (const m of s.members || []) L.push(`|  | ↳ ${m.desc} (own gain ${m.marginal ? gainMd(m.marginal.gainPerUser, m.marginal.sePerUser) : '—'}) |  |  | ${fmt(m.cost)} |  |  |  |`);
            // A set of two or more buyers: one line per buyer, his own net and payback on his own cost (the row shows the longest, s.payer's).
            if (s.buyers && Object.keys(s.buyers).length > 1) for (const [p, b] of Object.entries(s.buyers)) L.push(`|  | ↳ ${p} pays ${fmt(b.cost)} |  | ${gainMd(b.buyerNet, b.buyerNetSe)} | ${fmt(b.cost)} | ${paybackWords(b.payback)} |  |  |`);
        });
        if (result.steps.some((s) => s.book)) L.push('', "A books or switch step is measured once against the baseline after foods and drinks, not on top of the steps before it, and only its settled-in levels are bought; the race's picks are measured on top of the plan so far. Its gain is the buyer's on the day bought.");
        L.push('', "Party gain: the change in the group's shared loot per player per day, before anyone's food and drink. Buyer's gain: that player's share of it plus the change in what they spend on their own food and drink, so a free change can show no party gain and still pay the player by saving food and drink.");
        if (result.confirmation) {
            const c = result.confirmation;
            L.push('', `Confirmation on fresh seeds (base ${c.seeds.base[0]}..${c.seeds.base.at(-1)}, result ${c.seeds.result[0]}..${c.seeds.result.at(-1)}): party gain (the shared loot, before anyone's food and drink) ${Math.abs(c.gainPerUser) < c.sePerUser ? `no change (${signed(c.gainPerUser)} ± ${fmt(c.sePerUser)})` : `${fmt(c.gainPerUser)} ± ${fmt(c.sePerUser)}`} per user per day (${unit()}), cost ${fmt(c.cost)}${c.buyerByPlayer ? '' : c.payback == null && c.cost === 0 ? `, ${NO_COST}` : `, payback ${c.payback?.toFixed(1) ?? '-'} days`}.`);
            if (c.buyerByPlayer) { L.push(''); for (const [p, b] of partyEntries(c.buyerByPlayer)) L.push(`- ${p}: gain ${Math.abs(b.gain) < b.se ? `no change (${signed(b.gain)} ± ${fmt(b.se)})` : `${fmt(b.gain)} ± ${fmt(b.se)}`} per day (${Number.isFinite(c.sharedGainPerUser) && Number.isFinite(c.ownSuppliesByPlayer?.[p]) ? (c.ownSuppliesByPlayer[p] <= 0 ? `${fmt(c.sharedGainPerUser)} loot share + ${fmt(-c.ownSuppliesByPlayer[p])} food and drink saved` : `${fmt(c.sharedGainPerUser)} loot share - ${fmt(c.ownSuppliesByPlayer[p])} more food and drink bought`) : 'loot share and own food and drink'}), ${b.payback == null && c.runningSpend?.[p] === 0 ? NO_COST : `pays back in ${b.payback?.toFixed(1) ?? '-'} days`}`); }
        }
        L.push('', '## Ranked single changes (vs the original base, at the last stage each reached)', '', '| Change | Party gain per user | Buyer\'s gain per day | Cost | Payback | Cost path |', '|---|---|---|---|---|---|');
        const rowMd = (s) => `| ${s.desc} | ${gainMd(s.gainPerUser, s.sePerUser)} | ${buyerMd(s)} | ${s.costBound === 'upper' ? '≤ ' : ''}${fmt(s.cost)} | ${paybackMd(s)} | ${pathMd(s)} |`;
        for (const s of result.singles) if (!s.hiddenFood && !s.hiddenAlt) L.push(rowMd(s));
        L.push(...skillLines);
        if (result.overBudget.length) { L.push('', '## Priced, over budget, not ranked', ''); for (const a of result.overBudget) L.push(`- ${a.player}, ${a.desc}: ${a.costBound === 'upper' ? '≤ ' : ''}${fmt(a.cost)}`); }
        if (result.apart.length) { L.push('', '## Unknown cost, not ranked', ''); for (const a of result.apart) L.push(`- ${a.desc}: ${a.note}`); }
        if (result.books?.length || result.booksApart?.length) {
            L.push('', '## Ability books and switches (each alone against the baseline after foods and drinks)', '', '| Player | Change | Levels | Cost | Payback | Gain per level per day | Evenness | Seeds x hours, states | In the plan |', '|---|---|---|---|---|---|---|---|---|');
            for (const r of result.books) L.push(`| ${r.player} | ${bookChangeText(r)} | ${bookLevelsText(r)} | ${r.costBound === 'upper' ? '≤ ' : ''}${fmt(r.cost)} | ${paybackWords(r.payback)} | ${fmt(r.perLevel)} (${fmt(r.perLevelLow)} to ${fmt(r.perLevelHigh)}) | ${bookMarkText(r)} | ${r.seeds} x ${r.hours ?? fin.h} h, ${r.states} | ${r.step ? `step ${r.step}` : NOT_TAKEN_MD[r.notTaken] ?? '-'} |`);
            L.push('', 'Levels: the levels bought that pay back at the low end of the gain per level; "up to" the high end\'s, when the range leaves some unsettled. A switch\'s first book teaches the ability at level 1; its day-one gain (the new ability at level 1 against the one it replaces) is in the change. Evenness: "even" (the steps agree and could have disagreed), "evenness assumed" (the check could not have failed: the gain is about the size of its error), "not even" (the gain stops between the two levels named; nothing past the first is recommended).');
            for (const a of result.booksApart || []) L.push(`- ${a.player}, ${bookChangeText(a)}: not judged, ${a.note}`);
        }
        const t = result.timing;
        L.push('', `Timing: ${t.wallMinutes.toFixed(1)} min wall this call, ${t.coreHoursAllRuns.toFixed(2)} core-hours over all cached runs (${t.simHoursAllRuns} sim h, ${t.secondsPerSimHour?.toFixed(2)} s per sim hour).`);
        const where = outSink.final(snapshot(result), L.join('\n') + '\n'); // result.json and result.md
        report({ stage: 'done', candidatesLeft: 0 });
        console.log(`done: ${nOf(result.steps.length, 'step')}; ${where}`);
        return { stopped: false };
    }

    try { return await search(); } catch (e) { if (e !== STOPPED) throw e; return stop(searchResult); } finally { await saved(); }
}


/***/ }),

/***/ "./tools/whatif/dominated.mjs":
/*!************************************!*\
  !*** ./tools/whatif/dominated.mjs ***!
  \************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   NON_STAT_COMBAT_FIELDS: () => (/* binding */ NON_STAT_COMBAT_FIELDS),
/* harmony export */   combatStatsAt: () => (/* binding */ combatStatsAt),
/* harmony export */   isDominatedSwap: () => (/* binding */ isDominatedSwap)
/* harmony export */ });
/* harmony import */ var _src_combatsimulator_equipment_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/combatsimulator/equipment.js */ "./src/combatsimulator/equipment.js");
// Dominated market swaps: a swap from the worn item W (at its level) to X (at the level the swap gives it) that
// cannot help on any combat stat. The optimizer skips them and lists them in result.json `dominated`.
// A swap is dominated only when all hold (anything else is offered, the safe side):
//   1. neither item has any noncombat stat (the engine never reads them, so they are not judged at all);
//   2. no combat stat of either item is negative (each at its own level, through the engine's own
//      Equipment.getCombatStat, so the enhancement bonus is the engine's);
//   3. every combat stat key of X is a key of W, and X's value <= W's value for each;
//   4. every non-stat field is equal on both: in combatStats, the fields below (not stats), and every
//      equipmentDetail field other than the stat and bonus maps, `type` (equal by construction) and
//      `levelRequirements` (already filtered by the optimizer's requirement check).
// The engine's Equipment class is a static import of src/. In Node the loader hooks (engine.mjs) must be registered before this file is
// loaded: the Node shell and the tests import engine.mjs first. A bundler needs nothing.


const NON_STAT_COMBAT_FIELDS = ['combatStyleHrids', 'damageType', 'attackInterval', 'primaryTraining', 'focusTraining'];
const SKIPPED_DETAIL_FIELDS = new Set(['type', 'levelRequirements', 'combatStats', 'noncombatStats', 'combatEnhancementBonuses', 'noncombatEnhancementBonuses']);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const nonEmpty = (o) => !!o && Object.keys(o).length > 0;

// The item's combat stats at a level, as the engine reads them (non-stat fields left out).
function combatStatsAt(item, level) {
    const eq = new _src_combatsimulator_equipment_js__WEBPACK_IMPORTED_MODULE_0__["default"](item.hrid, level), out = {};
    for (const k of Object.keys(item.equipmentDetail.combatStats || {})) if (!NON_STAT_COMBAT_FIELDS.includes(k)) out[k] = eq.getCombatStat(k);
    return out;
}

// Returns true when the swap W(wLevel) -> X(xLevel) is dominated (see the rules above).
function isDominatedSwap(w, wLevel, x, xLevel) {
    const wd = w?.equipmentDetail, xd = x?.equipmentDetail;
    if (!wd || !xd) return false;
    if (nonEmpty(wd.noncombatStats) || nonEmpty(xd.noncombatStats)) return false;
    for (const k of NON_STAT_COMBAT_FIELDS) if (!same(wd.combatStats?.[k], xd.combatStats?.[k])) return false;
    for (const k of new Set([...Object.keys(wd), ...Object.keys(xd)])) if (!SKIPPED_DETAIL_FIELDS.has(k) && !same(wd[k], xd[k])) return false;
    const ws = combatStatsAt(w, wLevel), xs = combatStatsAt(x, xLevel);
    if ([...Object.values(ws), ...Object.values(xs)].some((v) => v < 0)) return false;
    return Object.entries(xs).every(([k, v]) => k in ws && v <= ws[k]);
}


/***/ }),

/***/ "./tools/whatif/drinkfill.mjs":
/*!************************************!*\
  !*** ./tools/whatif/drinkfill.mjs ***!
  \************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   combatStyleOf: () => (/* binding */ combatStyleOf),
/* harmony export */   drinkBeats: () => (/* binding */ drinkBeats),
/* harmony export */   drinkFillCands: () => (/* binding */ drinkFillCands),
/* harmony export */   drinkTable: () => (/* binding */ drinkTable),
/* harmony export */   placeDrinks: () => (/* binding */ placeDrinks),
/* harmony export */   pruneDrinks: () => (/* binding */ pruneDrinks),
/* harmony export */   weaponStyleOf: () => (/* binding */ weaponStyleOf)
/* harmony export */ });
/* harmony import */ var _consumables_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./consumables.mjs */ "./tools/whatif/consumables.mjs");
// Drink filling for the what-if search (Stage D): the drinks are decided as whole fillings, like the foods (foodfill.mjs),
// before the rest of the search runs. A filling is one drink of each of as many different drink types as there are open
// drink slots (the game allows one drink per type). Before fillings are made, each player's drink pool is pruned by his
// rules, in this order, each one counted:
//   a. main stat: only the coffee of the player's own combat style stays (melee, ranged or magic; 3 tiers each);
//   b. basic attack: melee and ranged keep Swiftness (attack speed) and drop Channeling (cast speed); magic the opposite;
//   c. Wisdom or Lucky by the goal: profit keeps Lucky, exp keeps Wisdom;
//   d. exact dominance inside a type: another drink of the same type with every buff value at least as large and an ask
//      not above, one strictly (the player's current drinks are never dropped by d).
// Nothing else is cut by hand: clearly worse fillings drop out at the first cut of Stage D's halving. Pure functions: no
// page, no optimizer globals, no side effects.


const short = (h) => h.split('/').pop();
const FREE = (path) => ({ cost: 0, known: true, path, note: '' });
const askOf = (market, h) => market?.[h]?.['0']?.a;
const MELEE_STYLES = new Set(['stab', 'slash', 'smash']);

// The weapon's own combat style, 'stab' | 'slash' | 'smash' | 'ranged' | 'magic', the way the engine reads it (player.js:
// the main hand's, else the two hand's `combatStyleHrids[0]`; no weapon is smash).
function weaponStyleOf(setup, items) {
    for (const slot of ['main_hand', 'two_hand']) {
        const e = setup.player?.equipment?.find((x) => x.itemLocationHrid === '/item_locations/' + slot);
        const style = e && items[e.itemHrid]?.equipmentDetail?.combatStats?.combatStyleHrids?.[0];
        if (style) return short(style);
    }
    return 'smash';
}
// The player's combat style, 'melee' | 'ranged' | 'magic' (stab, slash and smash are melee).
function combatStyleOf(setup, items) {
    const s = weaponStyleOf(setup, items);
    return MELEE_STYLES.has(s) ? 'melee' : s;
}

// Every combat drink with an ask: { hrid, type, ask, buffs: { '<unique>|<buff type>': [flat, ratio] } }.
function drinkTable(items, market) {
    const rows = [];
    for (const it of Object.values(items)) {
        if (it.categoryHrid !== '/item_categories/drink' || !it.consumableDetail?.usableInActionTypeMap?.['/action_types/combat']) continue;
        const ask = askOf(market, it.hrid);
        if (!(ask > 0)) continue;
        const buffs = {};
        for (const b of it.consumableDetail.buffs || []) buffs[short(b.uniqueHrid) + '|' + short(b.typeHrid)] = [b.flatBoost || 0, b.ratioBoost || 0];
        rows.push({ hrid: it.hrid, type: (0,_consumables_mjs__WEBPACK_IMPORTED_MODULE_0__.consumableType)(it), ask, buffs });
    }
    return rows;
}

// Drink types by the buff unique they apply (consumableType gives 'drink:<unique>[+<unique>]').
const typeOfUnique = (u) => 'drink:/buff_uniques/' + u;
const STYLE_COFFEE = { melee: typeOfUnique('melee_coffee'), ranged: typeOfUnique('ranged_coffee'), magic: typeOfUnique('magic_coffee') };
const SWIFT = typeOfUnique('swiftness_coffee'), CHANNEL = typeOfUnique('channeling_coffee');
const LUCKY = typeOfUnique('lucky_coffee'), WISDOM = typeOfUnique('wisdom_coffee');

// `g` beats `f`: same type, every buff value of f is matched or exceeded by g, g's ask is not above f's, one of these
// strictly (a buff g has and f lacks counts as strictly larger; a buff f has and g lacks makes g not a match).
function drinkBeats(g, f) {
    if (g === f || g.type !== f.type || g.ask > f.ask) return false;
    let strict = g.ask < f.ask;
    for (const [k, [fl, ra]] of Object.entries(f.buffs)) {
        const o = g.buffs[k];
        if (!o || o[0] < fl || o[1] < ra) return false;
        if (o[0] > fl || o[1] > ra) strict = true;
    }
    for (const k of Object.keys(g.buffs)) if (!f.buffs[k]) strict = true;
    return strict;
}

// The pruning. Rule b is the owner's, 2026-11-10: "all magic casters use a basic attack ability, which is one that has zero cooldown. so in practice, magic users never auto attack, they are always ability casting, so any bonuses to auto attack don't actually help them at all. non-magic users don't benefit from cast speed for the inverted reason. They only cast sometimes, and even when they do, their cast time is super short, so reducing it wouldn't help, cooldown is their bottleneck, and they fill it with auto attacks."
// `goal`: 'profit' | 'exp'. `current`: the player's drink hrids (never dropped by d). Returns the kept drinks and, per
// rule, the hrids it dropped (a drink is counted by the first rule that drops it).
function pruneDrinks({ table, style, goal, current = [] }) {
    const dropped = { a: [], b: [], c: [], d: [] };
    let pool = table;
    const cut = (rule, test) => { const keep = []; for (const d of pool) { if (test(d)) dropped[rule].push(d.hrid); else keep.push(d); } pool = keep; };
    const otherStyles = Object.entries(STYLE_COFFEE).filter(([s]) => s !== style).map(([, t]) => t);
    cut('a', (d) => otherStyles.includes(d.type));
    cut('b', (d) => d.type === (style === 'magic' ? SWIFT : CHANNEL));
    cut('c', (d) => d.type === (goal === 'exp' ? LUCKY : WISDOM));
    const cur = new Set(current);
    cut('d', (d) => !cur.has(d.hrid) && pool.some((g) => drinkBeats(g, d)));
    return { kept: pool, dropped };
}

function product(lists) { return lists.reduce((acc, l) => acc.flatMap((r) => l.map((x) => [...r, x])), [[]]); }
function choose(a, k) {
    if (k === 0) return [[]];
    if (a.length < k) return [];
    return [...choose(a.slice(1), k - 1).map((r) => [a[0], ...r]), ...choose(a.slice(1), k)];
}

// Where each drink of a filling goes: a drink of the type of a baseline drink takes that drink's slot; the rest take the free
// slots in slot order. `typeOf(hrid)` gives the drink's type.
function placeDrinks(filling, baseline, typeOf) {
    const slots = Array(baseline.length).fill(null), rest = [];
    for (const f of [...filling].sort((a, b) => (typeOf(a) < typeOf(b) ? -1 : 1))) {
        const i = baseline.findIndex((b, j) => b && slots[j] === null && typeOf(b) === typeOf(f));
        if (i >= 0) slots[i] = f; else rest.push(f);
    }
    for (const f of rest) slots[slots.findIndex((s) => s === null)] = f;
    return slots;
}

// The drink-fill candidates of one player, shaped like foodFillCands makes them. baseline: the player's drink hrids per open
// slot (null = empty). `nSlots` is baseline.length. The baseline filling itself is not a candidate. Cheapest filling by ask
// first (only the order of the list). Returns { cands, stats } with stats.{ table, byRule: {a,b,c,d}, kept, fillings }.
function drinkFillCands(p, { items, market, baseline, setup, goal }) {
    const table = drinkTable(items, market), typeOf = (h) => (0,_consumables_mjs__WEBPACK_IMPORTED_MODULE_0__.consumableType)(items[h]), current = baseline.filter(Boolean);
    const style = combatStyleOf(setup, items);
    const { kept, dropped } = pruneDrinks({ table, style, goal, current });
    const types = [...new Set(kept.map((d) => d.type))].sort();
    const n = baseline.length;
    const isBase = (fill) => fill.length === current.length && fill.every((h) => current.includes(h)) && n === current.length;
    const cands = [];
    for (const combo of choose(types, Math.min(n, types.length))) {
        for (const fill of product(combo.map((t) => kept.filter((d) => d.type === t).map((d) => d.hrid)))) {
            if (isBase(fill)) continue;
            const slots = placeDrinks(fill, baseline, typeOf), changed = slots.map((s, i) => (s !== baseline[i] ? i : -1)).filter((i) => i >= 0);
            if (!changed.length) continue;
            const ask = fill.reduce((a, h) => a + askOf(market, h), 0);
            cands.push({
                id: `${p}:drinkfill=${slots.map((s) => (s ? short(s) : 'none')).join('+')}`, kind: 'drink-fill', groups: changed.map((i) => `${p}:drink${i}`), player: p, monotone: false,
                desc: `${p} drinks: ${changed.map((i) => `${baseline[i] ? short(baseline[i]) : 'empty'} -> ${short(slots[i])}`).join(', ')}`,
                ops: changed.map((i) => ({ op: 'drink', player: p, index: i, item: slots[i] })),
                cost: FREE('loadout tweak, used x buy price in expenses'), sortAsk: ask,
            });
        }
    }
    cands.sort((a, b) => (a.sortAsk - b.sortAsk) || (a.id < b.id ? -1 : 1));
    for (const c of cands) delete c.sortAsk;
    const stats = { style, table: table.length, byRule: Object.fromEntries(Object.entries(dropped).map(([k, v]) => [k, v.length])), dropped, kept: kept.map((d) => d.hrid), types: types.length, fillings: cands.length };
    return { cands, stats };
}


/***/ }),

/***/ "./tools/whatif/foodfill.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/foodfill.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   KEEP_PER_TYPE: () => (/* binding */ KEEP_PER_TYPE),
/* harmony export */   MARGIN: () => (/* binding */ MARGIN),
/* harmony export */   dominatedFoods: () => (/* binding */ dominatedFoods),
/* harmony export */   fillingCostPerHour: () => (/* binding */ fillingCostPerHour),
/* harmony export */   foodFillCands: () => (/* binding */ foodFillCands),
/* harmony export */   foodInfo: () => (/* binding */ foodInfo),
/* harmony export */   foodTable: () => (/* binding */ foodTable),
/* harmony export */   hideFoodRows: () => (/* binding */ hideFoodRows),
/* harmony export */   inheritTriggers: () => (/* binding */ inheritTriggers),
/* harmony export */   placeFilling: () => (/* binding */ placeFilling),
/* harmony export */   planFillings: () => (/* binding */ planFillings)
/* harmony export */ });
/* harmony import */ var _consumables_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./consumables.mjs */ "./tools/whatif/consumables.mjs");
/* harmony import */ var _alternatives_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./alternatives.mjs */ "./tools/whatif/alternatives.mjs");
// Food filling for the what-if search: instead of swapping one food at a time, every food slot is refilled at once.
// A filling is one food of each of as many different food types as there are open food slots (the game allows one
// food per type), and it qualifies when the foods can regenerate the HP and MP the party actually uses per hour
// (the need, measured on the base party by engine.mjs measureNeed) with a margin. Foods that are worse than another
// food of the same type are dropped, and only the cheapest few of each type are kept, so the search tries a handful
// of fillings instead of every combination. Pure functions: no page, no optimizer globals, no side effects.



const MARGIN = 0.25; // a filling must regenerate need x (1 + MARGIN) per hour, both resources
const KEEP_PER_TYPE = 3; // the cheapest foods kept per type (the player's current foods stay in addition)
const USES_PER_HOUR = 60; // every food has a 60 second cooldown
const short = (h) => h.split('/').pop();
const FREE = (path) => ({ cost: 0, known: true, path, note: '' });
const askOf = (market, h) => market?.[h]?.['0']?.a;

// A food's type and resource from the item data, whether or not it has an ask. null when it is not a food that restores HP or MP.
function foodInfo(items, hrid) {
    const t = (0,_consumables_mjs__WEBPACK_IMPORTED_MODULE_0__.consumableType)(items[hrid]);
    const m = /^food:(hp|mp):/.exec(t || '');
    return m ? { type: t, resource: m[1] } : null;
}

// Every combat food with an ask: { hrid, type, resource, restore, capacity (points per hour), ask, ppp (price per point) }.
function foodTable(items, market) {
    const rows = [];
    for (const it of Object.values(items)) {
        if (it.categoryHrid !== '/item_categories/food' || !it.consumableDetail?.usableInActionTypeMap?.['/action_types/combat']) continue;
        const ask = askOf(market, it.hrid), info = foodInfo(items, it.hrid);
        const restore = info?.resource === 'hp' ? it.consumableDetail.hitpointRestore : it.consumableDetail.manapointRestore;
        if (!(ask > 0) || !info || !(restore > 0)) continue;
        rows.push({ hrid: it.hrid, type: info.type, resource: info.resource, restore, capacity: restore * USES_PER_HOUR, ask, ppp: ask / restore });
    }
    return rows;
}

// The foods another food of the same type beats: g has capacity >= f's and price per point <= f's, one of the two
// strictly. `exempt` foods (the player's current ones) are never dropped. Prices compare by cross-multiplication, exact.
function dominatedFoods(table, exempt = new Set()) {
    const out = new Set();
    for (const f of table) {
        if (exempt.has(f.hrid)) continue;
        for (const g of table) {
            if (g === f || g.type !== f.type || g.capacity < f.capacity || g.ask * f.restore > f.ask * g.restore) continue;
            if (g.capacity > f.capacity || g.ask * f.restore < f.ask * g.restore) { out.add(f.hrid); break; }
        }
    }
    return out;
}

function choose(a, k) {
    if (k === 0) return [[]];
    if (a.length < k) return [];
    return [...choose(a.slice(1), k - 1).map((r) => [a[0], ...r]), ...choose(a.slice(1), k)];
}
const product = (lists) => lists.reduce((acc, l) => acc.flatMap((r) => l.map((x) => [...r, x])), [[]]);
const byPrice = (a, b) => (a.ppp - b.ppp) || (a.ask - b.ask) || (a.hrid < b.hrid ? -1 : a.hrid > b.hrid ? 1 : 0);

// The fillings for `nSlots` open slots. `current` is the player's food hrids (no nulls). Returns the qualifying fillings
// before and after the best-per-type cut (each an array of hrids in type order), and the sets behind the counts.
// keepCurrent false is the same search with no exemption for the current foods (only to count what it would change).
function planFillings({ table, nSlots, current, need, keepCurrent = true, keep = KEEP_PER_TYPE }) {
    const byHrid = new Map(table.map((f) => [f.hrid, f]));
    const cur = new Set(current.filter((h) => byHrid.has(h)));
    const dom = dominatedFoods(table, keepCurrent ? cur : new Set());
    const pool = table.filter((f) => !dom.has(f.hrid));
    const types = [...new Set(pool.map((f) => f.type))].sort();
    const needHp = need.hp * (1 + MARGIN), needMp = need.mp * (1 + MARGIN);
    const qualifies = (fill) => {
        const cap = (r) => fill.reduce((a, h) => a + (byHrid.get(h).resource === r ? byHrid.get(h).capacity : 0), 0);
        return cap('hp') >= needHp && cap('mp') >= needMp;
    };
    const isBase = (fill) => fill.length === current.length && fill.every((h) => current.includes(h));
    const all = [];
    for (const combo of choose(types, nSlots)) for (const fill of product(combo.map((t) => pool.filter((f) => f.type === t).map((f) => f.hrid)))) if (qualifies(fill)) all.push(fill);
    const baseQualifies = all.some(isBase);
    const qualifying = all.filter((f) => !isBase(f));
    // Best per type among the foods that appear in a qualifying filling; the current foods do not take a place.
    const appears = new Set(all.flat());
    const top = new Set();
    for (const t of types) pool.filter((f) => f.type === t && appears.has(f.hrid) && !(keepCurrent && cur.has(f.hrid))).sort(byPrice).slice(0, keep).forEach((f) => top.add(f.hrid));
    const kept = new Set([...top, ...(keepCurrent ? [...cur].filter((h) => !dom.has(h)) : [])]);
    const left = qualifying.filter((fill) => fill.every((h) => kept.has(h)));
    return { table, dominated: dom, pool, qualifying, baseQualifies, appears, kept, left, current: [...cur] };
}

// Where each food of a filling goes: a food of the type of a baseline food takes that food's slot; the rest take a free
// slot whose baseline food restores the same resource (slot order), then any free slot (slot order). `info(hrid)` gives { type, resource }.
function placeFilling(filling, baseline, info) {
    const slots = Array(baseline.length).fill(null), rest = [];
    for (const f of [...filling].sort((a, b) => (info(a).type < info(b).type ? -1 : 1))) {
        const i = baseline.findIndex((b, j) => b && slots[j] === null && info(b).type === info(f).type);
        if (i >= 0) slots[i] = f; else rest.push(f);
    }
    const left = [];
    for (const f of rest) {
        const i = baseline.findIndex((b, j) => b && slots[j] === null && info(b).resource === info(f).resource);
        if (i >= 0) slots[i] = f; else left.push(f);
    }
    for (const f of left) slots[slots.findIndex((s) => s === null)] = f;
    return slots;
}

// The trigger op of each food that is new in its slot: the donor is the baseline food of the same type, else the unused
// baseline food (not the donor of another new food) that restores the same resource, in slot order. Returns
// [{ slot, donor, op }] for the donors that have an entry in the player's triggerMap (an explicit null becomes []).
function inheritTriggers(p, slots, baseline, info, triggerMap) {
    const fresh = slots.map((s, i) => (s && s !== baseline[i] ? i : -1)).filter((i) => i >= 0);
    const donor = new Map(), used = new Set();
    for (const i of fresh) {
        const d = baseline.find((b) => b && info(b).type === info(slots[i]).type);
        if (d) { donor.set(i, d); used.add(d); }
    }
    for (const i of fresh) {
        if (donor.has(i)) continue;
        const d = baseline.find((b) => b && !used.has(b) && info(b).resource === info(slots[i]).resource);
        if (d) { donor.set(i, d); used.add(d); }
    }
    const out = [];
    for (const i of fresh) {
        const d = donor.get(i);
        if (!d || !triggerMap || triggerMap[d] === undefined) continue;
        out.push({ slot: i, donor: d, op: { op: 'trigger', player: p, hrid: slots[i], triggers: triggerMap[d] === null ? [] : structuredClone(triggerMap[d]) } });
    }
    return out;
}

// What a filling costs per hour for a need: each resource's points from its foods, cheapest food per point first, up to each food's capacity.
function fillingCostPerHour(fill, table, need) {
    const byHrid = new Map(table.map((f) => [f.hrid, f]));
    let cost = 0;
    for (const r of ['hp', 'mp']) {
        let left = need[r];
        for (const f of fill.map((h) => byHrid.get(h)).filter((f) => f.resource === r).sort(byPrice)) { const use = Math.min(left, f.capacity); cost += use * f.ppp; left -= use; }
    }
    return cost;
}

// The food-fill candidates of one player, in the shape consumables.mjs swapCands makes, cheapest filling first (only for the log).
// baseline: the player's food hrids per open slot (null = empty); triggerMap: the player's own; need: { hp, mp } per hour.
function foodFillCands(p, { items, market, baseline, triggerMap, need, keepCurrent = true }) {
    const table = foodTable(items, market), info = (h) => foodInfo(items, h), current = baseline.filter(Boolean);
    const plan = planFillings({ table, nSlots: baseline.length, current, need, keepCurrent });
    const cands = plan.left.map((fill) => {
        const slots = placeFilling(fill, baseline, info), changed = slots.map((s, i) => (s !== baseline[i] ? i : -1)).filter((i) => i >= 0);
        const trig = inheritTriggers(p, slots, baseline, info, triggerMap);
        const part = (i) => { const t = trig.find((x) => x.slot === i); return `${baseline[i] ? short(baseline[i]) : 'empty'} -> ${short(slots[i])}${t ? (t.donor === baseline[i] ? ' (trigger kept)' : ` (trigger copied from ${short(t.donor)})`) : ''}`; };
        return {
            id: `${p}:foodfill=${slots.map((s) => (s ? short(s) : 'none')).join('+')}`, kind: 'food-fill', groups: changed.map((i) => `${p}:food${i}`), player: p, monotone: false,
            desc: `${p} food: ${changed.map(part).join(', ')}`,
            ops: [...changed.map((i) => ({ op: 'food', player: p, index: i, item: slots[i] })), ...trig.map((t) => t.op)],
            cost: FREE('loadout tweak, used x buy price in expenses'), perHour: fillingCostPerHour(fill, table, need),
        };
    }).sort((a, b) => (a.perHour - b.perHour) || (a.id < b.id ? -1 : 1));
    for (const c of cands) delete c.perHour;
    // Which of the player's own foods a rule would cut without the exemption, for the log.
    const bare = planFillings({ table, nSlots: baseline.length, current, need, keepCurrent: false });
    const currentCut = plan.current.filter((h) => !bare.kept.has(h)).map((h) => ({ hrid: h, rule: bare.dominated.has(h) ? 'dominated' : !bare.appears.has(h) ? 'in no qualifying filling' : 'outside the cheapest ' + KEEP_PER_TYPE }));
    const stats = { need, nSlots: baseline.length, foods: table.length, dominated: plan.dominated.size, qualify: plan.qualifying.length + (plan.baseQualifies ? 1 : 0), baseQualifies: plan.baseQualifies, left: plan.left.length, leftWithoutCurrent: bare.left.length, qualifyWithoutCurrent: bare.qualifying.length + (bare.baseQualifies ? 1 : 0), dominatedWithoutCurrent: bare.dominated.size, currentCut };
    return { cands, stats };
}

// One food row per player in the report. `rows` are the search's result rows (result.singles); `isFood(row)` says which are
// food fillings. One row per player stays, the others get hiddenFood: true (they stay in the file). With an accepted food row of
// the player, the best accepted one in rankEst order (the greedy's order) stays. With none, the player's food row that is first
// in rankEst order over all that player's food rows (rejected ones included) stays. Mutates the rows.
// The grouping is alternatives.mjs hideAlternatives (one function for every kind of row): the foods are its case keyed by player.
const hideFoodRows = (rows, isFood) => (0,_alternatives_mjs__WEBPACK_IMPORTED_MODULE_1__.hideAlternatives)(rows, { keyOf: (r) => (isFood(r) ? r.player : null), flag: 'hiddenFood' });


/***/ }),

/***/ "./tools/whatif/ladder.mjs":
/*!*********************************!*\
  !*** ./tools/whatif/ladder.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   FIRST_STEPS: () => (/* binding */ FIRST_STEPS),
/* harmony export */   MAX_STATES: () => (/* binding */ MAX_STATES),
/* harmony export */   booksChangeAt: () => (/* binding */ booksChangeAt),
/* harmony export */   firstSteps: () => (/* binding */ firstSteps),
/* harmony export */   measureLadder: () => (/* binding */ measureLadder),
/* harmony export */   precisions: () => (/* binding */ precisions),
/* harmony export */   stopOf: () => (/* binding */ stopOf),
/* harmony export */   switchChangeAt: () => (/* binding */ switchChangeAt)
/* harmony export */ });
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _sure_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./sure.mjs */ "./tools/whatif/sure.mjs");
// The measuring loop of an ability's (or later a skill's) gain per level (design docs/proposals/break-even-payback.md in the project's
// records, section 2 steps 1 to 4 and section 9.1; docs/codebase/payback.md). One loop for books, switches and skills: it knows
// nothing of what a level is worth or costs; the caller gives it `measure` (runs a state) and `stopAt` (the stopping level at a gain
// per level, through payback()).
//
// - First states: +10 and +20 above the start (fewer when the top is nearer), every state on the same seeds as the start, so the
//   evenness check (payback.mjs evenness) takes their difference paired.
// - The gain per level carries its range (± margin errors over the step's levels). stopAt runs at the centre and both ends: levels up to
//   the low end's stop are settled in, past the high end's stop settled out, between them unsettled.
// - A failed pair is a knee only once confirmed: both its states measured again at the next precision, and the pair failing there too
//   (a pair fails on noise alone in about one row in five over a row's few pairs); with no precision left a failure counts at once. A
//   failure that could not change the recommendation (the same stops at both ends of the range with the knee, at the last even step's
//   gain per level, and without it, at the failed step's) is not measured again (a row with no unsettled level gets no more runs) and is no knee: the walk stops below it, the
//   recommendation is the same either way, the row is not marked "not even" and has no knee; its pair is kept with confirmed: false.
// - A knee (9.1 point 8): halve between the last even step and the failed one (a state at the middle, checked by the
//   same evenness walk) until the gap is narrower than the noise can tell apart (margin errors of the last even step over its gain per
//   level, and never under 2 levels); the recommendation reaches at most the last even step; stopAt counts a level's gain only below it.
// - Not flagged, and the centre's stop past the largest step, or unsettled levels: the next state at double the largest step, up to the
//   top (it may lie past the stopping level, only to learn the gain per level; never recommended past a measured level).
// - Unsettled at the top, or after a knee: more seeds on the last even step, a block at a time up to the ceiling (the pick check's flow,
//   sure.mjs SURE_BLOCK up to SURE_MAX). At the ceiling the row recommends the settled-in levels and shows the rest as a range.
// - No unsettled level: no more runs, however noisy the gain.



// ---- The changes, as payback() takes them (design section 3) ----
// Books on an ability held now, at level `from` with XP `xpNow` and `perDay` XP a day from casting: changeAt(level) is the change of
// having `level` instead of today: the books' cost, no day-one gain of its own, one lead (the levels bought, shrinking as casting
// brings today's ability up). costAt(level) and xpAfter(level): the books to reach it and the XP they leave. knee: a level or undefined.
const booksChangeAt = ({ xpNow, perDay, costAt, xpAfter, perLevel, knee }) => (level) => ({
    cost: costAt(level), gain: 0,
    leads: [{ gainPerLevel: perLevel, knee, with: { xp: xpAfter(level), perDay }, without: { xp: xpNow, perDay } }],
});
// A switch to a new ability (one book teaches it at level 1, XP 0; more books raise it): changeAt(level >= 1). dayOne: the gain per
// day of the new ability at level 1 against today (measured; it holds the old ability's loss at its level today, likely negative).
// Two leads: the new ability's levels as they come (from the bought level, `newPerDay` XP a day) against level 1, and the old ability's
// levels given up (frozen where it is today, against where casting would have taken it: a lead below 0). The losing days are counted.
const switchChangeAt = ({ dayOne, costAt, xpAfter, newPerDay, newPerLevel, newKnee, oldXp, oldPerDay, oldPerLevel, oldKnee }) => (level) => ({
    cost: costAt(level), gain: dayOne,
    leads: [
        { gainPerLevel: newPerLevel, knee: newKnee, with: { xp: xpAfter(level), perDay: newPerDay }, without: { xp: 0, perDay: 0 } },
        { gainPerLevel: oldPerLevel, knee: oldKnee, with: { xp: oldXp, perDay: 0 }, without: { xp: oldXp, perDay: oldPerDay } },
    ],
});
// The stopping level of a change (payback.mjs stoppingLevel, levels one at a time while the next one alone pays back within `limit`):
// `from` today's level (0 for a switch: not held), changeAt(level), the experience table. The whole level and its stoppingLevel record.
const stopOf = ({ from, changeAt, limit, table }) => (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.stoppingLevel)({ from, changeAt, limit, measuredTo: Infinity, table });

const FIRST_STEPS = [10, 20];
const MAX_STATES = 24; // a guard only: doublings to 200, a knee's halvings and the precisions stay under it

// The first states for `room` levels above the start: +10 and +20, or the top and half of it when the top is nearer.
function firstSteps(room) {
    const second = Math.min(FIRST_STEPS[1], room), first = Math.min(FIRST_STEPS[0], Math.floor(second / 2));
    return [...new Set([first, second])].filter((x) => x > 0);
}

// The precisions a row's states are measured at, cheapest first (the Manager's reply 2 on the first block): `block` seeds at
// `firstHours`, the hours doubled up to `fullHours` (the pick check's), then `block` seeds more at a time up to `max` (sure.mjs). A row
// moves to the next precision only while it has unsettled levels and no bigger step is left (9.1 points 2 and 3).
function precisions({ firstHours, fullHours, block = _sure_mjs__WEBPACK_IMPORTED_MODULE_1__.SURE_BLOCK, max = _sure_mjs__WEBPACK_IMPORTED_MODULE_1__.SURE_MAX }) {
    const out = [];
    for (let h = Math.min(firstHours, fullHours); ; h = Math.min(fullHours, 2 * h)) { out.push({ k: block, h }); if (h >= fullHours) break; }
    for (let k = 2 * block; k <= max; k += block) out.push({ k, h: fullHours });
    return out;
}

// room: the levels above the start that exist (top - start). measure(levels, k, h): a Promise of the state `levels` above the start on k
// seeds of h hours (h undefined: the caller's own): { levels, gain, se, samples } (gain per day against the start, samples { seed: gain }), or null when a stop ended the runs.
// stopAt(perLevel, knee, end): the levels the recommendation reaches above the start at that gain per level (knee: the levels above the
// start past which the gain is zero, or null; end: 'low' | 'centre' | 'high', the end of the range asked, for a caller whose change has
// another measured figure with its own range, a switch's day-one gain; perLevel may be 0 or below: the caller's change then pays nothing
// per level). Returns null on a stop, else:
// { steps, seeds, perLevel, perLevelLow, perLevelHigh, mark, knee, stops: { low, centre, high }, levels, upTo, measuredTo, runs }:
// levels = the settled-in levels (the recommendation), upTo = the high end's stop (levels > levels: a range); both never past measuredTo,
// the largest measured step (the last even one after a knee); mark 'even' | 'notEven' | 'assumed' (payback.mjs evenness); knee
// { from, to } in levels above the start, or null; runs = the states measured, in order ({ levels, seeds, hours }).
// schedule: the precisions in order (precisions() above); default: `block` seeds up to `max`, at the caller's hours.
async function measureLadder({ room, measure, stopAt, margin = 2, block = _sure_mjs__WEBPACK_IMPORTED_MODULE_1__.SURE_BLOCK, max = _sure_mjs__WEBPACK_IMPORTED_MODULE_1__.SURE_MAX, schedule = null }) {
    const plan = schedule ?? Array.from({ length: Math.floor(max / block) }, (_, i) => ({ k: (i + 1) * block, h: undefined }));
    const empty = { steps: [], seeds: 0, hours: null, perLevel: null, perLevelLow: null, perLevelHigh: null, mark: null, knee: null, stops: { low: 0, centre: 0, high: 0 }, levels: 0, upTo: 0, measuredTo: 0, runs: [] };
    if (!(room >= 1)) return empty;
    const at = new Map(), runs = [];
    let prec = 0, fence = Infinity, failed = null, confirmed = false; // fence: the lowest step a failed pair stops the walk at; a knee once found is kept (below)
    const failedAt = new Map(); // a failed step's levels -> the precisions its pair failed at
    const run = async (levels) => { const { k, h } = plan[prec], s = await measure(levels, k, h); if (s === null) return false; at.set(levels, s); runs.push({ levels, seeds: k, hours: h ?? null }); return true; };
    // The walk over the steps below the fence. A failed pair is a suspect (returned, to be measured again at the next precision) until it
    // has failed at two precisions, or at the last one; then it lowers the fence to its failed step. The fence never rises: a halving
    // state or more seeds on the last even step re-judge only the steps below it, so a later noisy pass between the halves cannot carry
    // the walk past a knee once found.
    const judge = () => {
        for (;;) {
            const steps = [...at.values()].filter((s) => s.levels < fence).sort((a, b) => a.levels - b.levels), ev = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.evenness)(steps, { margin });
            if (!ev.flagged) return { steps, ev, suspect: null };
            const seen = failedAt.get(ev.knee.to) ?? new Set();
            seen.add(prec); failedAt.set(ev.knee.to, seen);
            if (seen.size < 2 && prec < plan.length - 1) return { steps, ev, suspect: ev.knee };
            fence = ev.knee.to; failed = ev.pairs.at(-1); confirmed = true;
        }
    };
    for (const l of firstSteps(room)) if (!await run(l)) return null;
    for (let guard = 0; ; guard++) {
        const { steps, ev, suspect } = judge();
        if (suspect) {
            // It matters when the two readings stop elsewhere at either end of the range: the knee's (the last even step's gain per level,
            // the gain stopping there) and no knee's (the failed step's gain per level, going on: the earlier step may be the one that read
            // low). A knee changes a stop below it too: it caps the levels casting brings later.
            const f = at.get(suspect.to);
            const matters = [-1, 1].some((sg) => { const end = sg < 0 ? 'low' : 'high';
                return stopAt(ev.perLevel + sg * margin * ev.perLevelSe, suspect.from, end) !== stopAt((f.gain + sg * margin * f.se) / f.levels, null, end); });
            if (matters && guard < MAX_STATES) { // confirm the failed pair: both its states again, at the next precision
                prec++;
                if (!await run(suspect.from) || !await run(suspect.to)) return null;
                continue;
            }
            fence = suspect.to; confirmed = matters; failed = { ...ev.pairs.at(-1), confirmed }; // the guard spent (it matters): it counts as it is
            continue;
        }
        const flagged = fence < Infinity;
        const last = ev.lastEven, largest = steps.at(-1).levels, knee = flagged ? { from: last.levels, to: fence } : null;
        const tell = Math.max(2, ev.perLevel > 0 ? margin * last.se / ev.perLevel : Infinity);
        // The knee's place matters only when the stops differ with the knee at either end of its bracket, at either end of the range (a knee
        // changes a stop below it too: it caps the levels casting brings later). Otherwise no halving (no unsettled level, no more runs).
        const kneeMatters = flagged && confirmed && [-1, 1].some((sg) => { const end = sg < 0 ? 'low' : 'high', p = ev.perLevel + sg * margin * ev.perLevelSe;
            return stopAt(p, knee.to, end) !== stopAt(p, knee.from, end); });
        if (guard < MAX_STATES && kneeMatters && knee.to - knee.from > tell) {
            if (!await run(Math.round((knee.from + knee.to) / 2))) return null;
            continue;
        }
        const measuredTo = largest; // the last even step after a knee
        const ends = { low: ev.perLevel - margin * ev.perLevelSe, centre: ev.perLevel, high: ev.perLevel + margin * ev.perLevelSe };
        const stops = Object.fromEntries(Object.entries(ends).map(([key, p]) => [key, stopAt(p, flagged ? knee.from : null, key)]));
        const unsettled = stops.low < stops.high;
        if (guard < MAX_STATES && !flagged && largest < room && (stops.centre > largest || unsettled)) {
            if (!await run(Math.min(2 * largest, room))) return null;
            continue;
        }
        if (guard < MAX_STATES && unsettled && prec < plan.length - 1) {
            prec++;
            if (!await run(last.levels)) return null;
            continue;
        }
        const levels = Math.min(stops.low, measuredTo), upTo = Math.max(levels, Math.min(stops.high, measuredTo));
        const mark = flagged && confirmed ? 'notEven' : ev.mark, pairs = flagged ? [...ev.pairs, failed] : ev.pairs;
        return { steps: steps.map((s) => ({ levels: s.levels, gain: s.gain, se: s.se, seeds: s.samples ? Object.keys(s.samples).length : null })), seeds: plan[prec].k, hours: plan[prec].h ?? null, perLevel: ev.perLevel, perLevelSe: ev.perLevelSe, perLevelLow: ends.low, perLevelHigh: ends.high, mark, knee: confirmed ? knee : null, pairs, stops, levels, upTo, measuredTo, runs };
    }
}


/***/ }),

/***/ "./tools/whatif/levers/houses.mjs":
/*!****************************************!*\
  !*** ./tools/whatif/levers/houses.mjs ***!
  \****************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   BOOK_OF: () => (/* binding */ BOOK_OF),
/* harmony export */   COMBAT_ROOMS: () => (/* binding */ COMBAT_ROOMS),
/* harmony export */   LEVER_NAMES: () => (/* binding */ LEVER_NAMES),
/* harmony export */   MAX_LEVEL: () => (/* binding */ MAX_LEVEL),
/* harmony export */   XP: () => (/* binding */ XP),
/* harmony export */   abilityLevelCands: () => (/* binding */ abilityLevelCands),
/* harmony export */   bookCands: () => (/* binding */ bookCands),
/* harmony export */   booksChange: () => (/* binding */ booksChange),
/* harmony export */   booksNeeded: () => (/* binding */ booksNeeded),
/* harmony export */   houseCands: () => (/* binding */ houseCands),
/* harmony export */   ownedAbilities: () => (/* binding */ ownedAbilities),
/* harmony export */   roomMaxLevel: () => (/* binding */ roomMaxLevel),
/* harmony export */   roomUpgradeCost: () => (/* binding */ roomUpgradeCost),
/* harmony export */   roomsFor: () => (/* binding */ roomsFor),
/* harmony export */   slotOpen: () => (/* binding */ slotOpen),
/* harmony export */   upgradeCands: () => (/* binding */ upgradeCands),
/* harmony export */   xpAt: () => (/* binding */ xpAt)
/* harmony export */ });
/* harmony import */ var _levelExperienceTable_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../levelExperienceTable.json */ "./tools/whatif/levelExperienceTable.json");
/* harmony import */ var _src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../../src/combatsimulator/data/houseRoomDetailMap.json */ "./src/combatsimulator/data/houseRoomDetailMap.json");
/* harmony import */ var _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json */ "./src/combatsimulator/data/abilitySlotsLevelRequirementList.json");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../stylefit.mjs */ "./tools/whatif/stylefit.mjs");
// Phase 3 upgrade levers of the what-if optimizer (docs/proposals/what-if.md 1.2, 1.4; 3.6 item 3): house rooms,
// ability levels and ability books (personal seals are out of scope for now). Each builder returns candidates in the optimizer's shape
// ({ id, kind, groups, player, monotone, desc, ops, cost: { cost, known, path, note } }); the optimizer's own runs
// measure every gain. Costs are buy-side only (buying pays no market tax).
//
// - houses: each room +1..+N (--house-up 2), up to the game's top level. Cost = the sum of the game's upgradeCostsMap
//   for each level crossed (houseRoomDetailMap.json): coin at face value, every item at its +0 ask. Rooms:
//   --house-rooms combat (default: rooms whose usableInActionTypeMap holds combat), all, or a comma list of room
//   names (dojo,gym). Every room also carries global wisdom and rare find, which apply in combat.
// - abilitylevels: each equipped ability +d for d in --ability-steps (default 1,3,5), up to level 200. Books needed =
//   ceil((XP at the target level - XP now) / the book's experienceGain), XP from the game's experience table
//   (levelExperienceTable.json; the same table holds for abilities, design 1.2). XP now is the exporter's
//   learnedAbilities[].experience when the export is this player's; else the XP at the start of the level, so the
//   cost is an upper bound: the cost carries costBound: 'upper' (the optimizer's rows copy it) and its note says so.
// - books: an ability not learned (needs the exporter's learnedAbilities) learned into each open slot (slot 0 takes
//   special abilities only) at each level in --book-levels (default 1): the first book learns it at level 1, XP 0
//   (Combat.md:11; learned abilities at level 1 show experience 0 in the export), duplicates add their XP.
// Ability levels and books follow the player's style and element (stylefit.mjs abilityMisfit): an ability that does not fit
// him is never learned and a held one is never levelled; each such candidate goes to onDrop(entry) (the optimizer's
// left-out list, result.json `otherStyle`) instead.



 // the item and ability maps of the set the rules setting picks
const itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_3__.gameMap)('itemDetailMap'), abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_3__.gameMap)('abilityDetailMap');


// The game's experience table, as charm.mjs reads it (read here, not imported: engine.mjs imports this file).
const XP = _levelExperienceTable_json__WEBPACK_IMPORTED_MODULE_0__.table;
const MAX_LEVEL = XP.length;

const short = (h) => h.split('/').pop();
const COIN = '/items/coin';
const LEVER_NAMES = ['houses', 'abilitylevels', 'books'];

// ---- House rooms ----
const COMBAT_ROOMS = Object.values(_src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__).filter((r) => r.usableInActionTypeMap?.['/action_types/combat']).map((r) => r.hrid);
const roomMaxLevel = (room) => Math.max(...Object.keys(_src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__[room].upgradeCostsMap).map(Number));

// buy(itemHrid) -> ask per unit, Infinity when no seller.
function roomUpgradeCost(room, from, to, buy) {
    let cost = 0;
    const missing = new Set();
    for (let L = from + 1; L <= to; L++) {
        for (const { itemHrid, count } of _src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__[room].upgradeCostsMap[String(L)] || []) {
            const unit = itemHrid === COIN ? 1 : buy(itemHrid);
            if (!Number.isFinite(unit)) missing.add(short(itemHrid));
            else cost += unit * count;
        }
    }
    if (missing.size) return { cost: Infinity, known: false, path: 'house upgrade', note: 'no seller: ' + [...missing].join(', ') };
    return { cost, known: true, path: 'house upgrade', note: '' };
}

function roomsFor(spec) {
    if (!spec || spec === 'combat') return COMBAT_ROOMS;
    if (spec === 'all') return Object.keys(_src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__);
    return String(spec).split(',').map((x) => (x.startsWith('/') ? x : '/house_rooms/' + x.trim())).map((h) => { if (!_src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__[h]) throw new Error('unknown house room ' + h); return h; });
}

function houseCands(setup, p, { rooms = COMBAT_ROOMS, maxUp = 2, buy }) {
    const out = [];
    for (const room of rooms) {
        const from = Number(setup.houseRooms?.[room] || 0), top = roomMaxLevel(room);
        for (let d = 1; d <= maxUp && from + d <= top; d++) {
            out.push({ id: `${p}:house:${short(room)}=${from + d}`, kind: 'house', groups: [`${p}:house:${short(room)}`], player: p, monotone: true, desc: `${p} ${_src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__[room].name} ${from} -> ${from + d}`, ops: [{ op: 'house', player: p, room, delta: d }], cost: roomUpgradeCost(room, from, from + d, buy) });
        }
    }
    return out;
}

// ---- Ability levels and books ----
const BOOK_OF = Object.fromEntries(Object.values(itemDetailMap).filter((it) => it.abilityBookDetail).map((it) => [it.abilityBookDetail.abilityHrid, it]));
const xpAt = (level) => XP[level - 1];

// Books to go from xpNow to the start of level `to` (first = true: learning it first takes one book, at level 1, XP 0).
function booksNeeded(xpNow, to, bookXp, first = false) {
    return (first ? 1 : 0) + Math.max(0, Math.ceil((xpAt(to) - (first ? 0 : xpNow)) / bookXp - 1e-9));
}

// What a player has of each ability before the search: { <ability>: { level, xp, exact } }. `base`: his setup as the search found it; `learned`: the
// exporter's learnedAbilities, or null. A held ability the export does not list at its level counts the XP at the start of the level (exact: false).
function ownedAbilities(base, learned) {
    const out = {};
    for (const l of learned || []) if (Number(l.level) > 0) out[l.abilityHrid] = { level: Number(l.level), xp: Number(l.experience), exact: true };
    for (const a of base.abilities || []) {
        const level = Number(a?.level);
        if (a?.abilityHrid && out[a.abilityHrid]?.level !== level) out[a.abilityHrid] = { level, xp: xpAt(level), exact: false };
    }
    return out;
}

// The books the abilities of a loadout take over what the player has: { <ability>: { book, books, cost, exact } }, none for one he has at that level.
function booksOf(abilities, owned, buy) {
    const out = {};
    for (const a of abilities || []) {
        const own = owned[a?.abilityHrid], level = Number(a?.level);
        if (!a?.abilityHrid || own?.level >= level) continue;
        const book = BOOK_OF[a.abilityHrid], books = book ? booksNeeded(own?.xp ?? 0, level, book.abilityBookDetail.experienceGain, !own) : 0;
        out[a.abilityHrid] = { book, books, cost: !book ? Infinity : books * buy(book.hrid), exact: !own || own.exact };
    }
    return out;
}

// The price of going from the loadout `before` to `after` (two `abilities` lists). The changes of a search are bought together, so the price is the
// books `after` takes less the books `before` takes, each counted from what the player has: the books of an ability a later change takes out of the
// loadout are never bought, and two level steps on one ability are one purchase.
//   cost, known, path, note   as every candidate; the note counts the books this change adds
//   costBound: 'upper'        an added book count starts from an unknown XP inside the level
//   insteadOf, spend          only when books are no longer bought: [{ item (the book), books, cost }], and what the change adds to the player's
//                             spending (budgets.mjs spendOf), below 0 when it frees more than it adds
function booksChange(before, after, owned, buy) {
    const was = booksOf(before, owned, buy), is = booksOf(after, owned, buy);
    const added = Object.keys(is).map((h) => ({ ...is[h], books: is[h].books - (was[h]?.books ?? 0), cost: is[h].cost - (was[h]?.cost ?? 0) }));
    const freed = Object.keys(was).filter((h) => !is[h] && was[h].books > 0).map((h) => ({ item: was[h].book.hrid, books: was[h].books, cost: was[h].cost }));
    if (added.some((a) => !a.book)) return { cost: Infinity, known: false, path: 'books', note: 'no ability book' };
    const noSeller = added.find((a) => !Number.isFinite(a.cost));
    if (noSeller) return { cost: Infinity, known: false, path: 'books', note: `no seller: ${short(noSeller.book.hrid)} (${noSeller.books} books)` };
    const cost = added.reduce((t, a) => t + a.cost, 0) - freed.reduce((t, f) => t + f.cost, 0), bought = added.filter((a) => a.books > 0), upper = bought.some((a) => !a.exact);
    return { cost, known: true, path: 'books', ...(upper ? { costBound: 'upper' } : {}), note: bought.map((a) => `${a.books} x ${short(a.book.hrid)}`).join(', ') + (upper ? '; upper bound (XP inside the level unknown)' : ''),
        ...(freed.length ? { spend: cost, insteadOf: freed } : {}) };
}
const withAbility = (abilities, i, a) => { const out = [...(abilities || [])]; out[i] = a; return out; };

// An ability that does not fit the player: hands the candidate to onDrop and returns true.
function dropped(fit, ability, rec, onDrop) {
    const bound = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_4__.abilityMisfit)(ability, fit);
    if (!bound) return false;
    onDrop?.({ ...rec, bound, wants: fit });
    return true;
}

// learned: the exporter's learnedAbilities for this player, or null. base: the player's setup as the search found it (the abilities he has before any
// change); none given: `setup` is it.
function abilityLevelCands(setup, p, { steps = [1, 3, 5], buy, learned = null, base = setup, onDrop = null }) {
    const out = [], fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_4__.playerFit)(setup, itemDetailMap), owned = ownedAbilities(base, learned);
    (setup.abilities || []).forEach((a, i) => {
        if (!a?.abilityHrid) return;
        const level = Number(a.level);
        for (const d of steps) {
            if (level + d > MAX_LEVEL) continue;
            const id = `${p}:ability${i}+${d}`, desc = `${p} ${short(a.abilityHrid)} ${level} -> ${level + d}`;
            if (dropped(fit, a.abilityHrid, { id, player: p, kind: 'abilityLevel', slot: `ability${i}`, desc, from: { ability: a.abilityHrid, level }, to: { ability: a.abilityHrid, level: level + d } }, onDrop)) continue;
            out.push({ id, kind: 'abilityLevel', groups: [`${p}:ability${i}`], player: p, monotone: true, desc, ops: [{ op: 'abilityLevel', player: p, index: i, delta: d }], cost: booksChange(setup.abilities, withAbility(setup.abilities, i, { ...a, level: level + d }), owned, buy) });
        }
    });
    return out;
}

const meetsReq = (setup, req = []) => req.every((r) => (setup.player[short(r.skillHrid) + 'Level'] ?? 0) >= r.level);
const slotOpen = (setup, i) => (setup.player.intelligenceLevel ?? 0) >= _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_2__[i + 1];

function bookCands(setup, p, { levels = [1], buy, learned, base = setup, onDrop = null }) {
    if (!learned) return [];
    const fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_4__.playerFit)(setup, itemDetailMap);
    const owned = ownedAbilities(base, learned); // never learned again, also when an earlier change took it out of the loadout
    const held = new Set((setup.abilities || []).map((a) => a?.abilityHrid).filter(Boolean));
    const out = [];
    for (const [ability, book] of Object.entries(BOOK_OF)) {
        const det = abilityDetailMap[ability];
        if (!det || owned[ability] || held.has(ability) || !meetsReq(setup, book.abilityBookDetail.levelRequirements)) continue;
        for (let i = 0; i < 5; i++) {
            if (!slotOpen(setup, i) || !!det.isSpecialAbility !== (i === 0)) continue;
            const was = setup.abilities?.[i]?.abilityHrid ? `${short(setup.abilities[i].abilityHrid)} ${setup.abilities[i].level}` : 'empty';
            for (const L of levels) {
                const id = `${p}:ability${i}=book:${short(ability)}@${L}`, desc = `${p} ability ${i + 1} ${was} -> learn ${short(ability)} ${L}`;
                if (dropped(fit, ability, { id, player: p, kind: 'book', slot: `ability${i}`, desc, from: setup.abilities?.[i]?.abilityHrid ? { ability: setup.abilities[i].abilityHrid, level: setup.abilities[i].level } : null, to: { ability, level: L } }, onDrop)) continue;
                out.push({ id, kind: 'book', groups: [`${p}:ability${i}`], player: p, monotone: false, desc, ops: [{ op: 'ability', player: p, index: i, ability, level: L }], cost: booksChange(setup.abilities, withAbility(setup.abilities, i, { abilityHrid: ability, level: L }), owned, buy) });
            }
        }
    }
    return out;
}

// The optimizer's entry: every open lever of this file for one player. arg(name, def) reads a command-line flag;
// ex is the exporter JSON when it is this player's, else null; base is the player's setup as the search found it. warn(line) prints a warning, once per player and
// lever for the run (the optimizer rebuilds candidates after each greedy step).
const warned = new Set();
function upgradeCands(setup, p, levers, { arg, pricer, ex, base = setup, onDrop = null, warn = (l) => console.log(l) }) {
    const buy = (h) => pricer.buy(h, 0).cost;
    const nums = (v, d) => (v && v !== true ? String(v).split(',').map(Number) : d);
    const learned = ex?.learnedAbilities || null;
    const once = (key, line) => { if (!warned.has(key)) { warned.add(key); warn(line); } };
    const levels = levers.has('abilitylevels') ? abilityLevelCands(setup, p, { steps: nums(arg('ability-steps', null), [1, 3, 5]), buy, learned, base, onDrop }) : [];
    const bounds = levels.filter((c) => c.cost.costBound === 'upper').length;
    if (bounds) once(p + ':abilitylevels', `warning: ${p}: ${bounds} of ${levels.length} ability-level rows cost an upper bound (no exporter experience for ${p} at that level; pass --export with ${p}'s export)`);
    if (levers.has('books') && !learned) once(p + ':books', `warning: ${p}: no book candidates generated; books need the exporter's learned-ability list for ${p} (--export with ${p}'s export)`);
    return [
        ...(levers.has('houses') ? houseCands(setup, p, { rooms: roomsFor(arg('house-rooms', 'combat')), maxUp: Number(arg('house-up', 2)), buy }) : []),
        ...levels,
        ...(levers.has('books') ? bookCands(setup, p, { levels: nums(arg('book-levels', null), [1]), buy, learned, base, onDrop }) : []),
    ];
}


/***/ }),

/***/ "./tools/whatif/levers/shrines.mjs":
/*!*****************************************!*\
  !*** ./tools/whatif/levers/shrines.mjs ***!
  \*****************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   COMBAT_BUFFS: () => (/* binding */ COMBAT_BUFFS),
/* harmony export */   DEFAULT_STEPS: () => (/* binding */ DEFAULT_STEPS),
/* harmony export */   SHRINE_SLUGS: () => (/* binding */ SHRINE_SLUGS),
/* harmony export */   TOKEN: () => (/* binding */ TOKEN),
/* harmony export */   buffLevel: () => (/* binding */ buffLevel),
/* harmony export */   buffMaxLevel: () => (/* binding */ buffMaxLevel),
/* harmony export */   capOf: () => (/* binding */ capOf),
/* harmony export */   creditRoutes: () => (/* binding */ creditRoutes),
/* harmony export */   parseCap: () => (/* binding */ parseCap),
/* harmony export */   parseSteps: () => (/* binding */ parseSteps),
/* harmony export */   shrineCands: () => (/* binding */ shrineCands),
/* harmony export */   shrineCost: () => (/* binding */ shrineCost),
/* harmony export */   tokenValue: () => (/* binding */ tokenValue)
/* harmony export */ });
/* harmony import */ var _src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../../src/combatsimulator/data/guildBuffDetailMap.json */ "./src/combatsimulator/data/guildBuffDetailMap.json");
/* harmony import */ var _src_guildLevels_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../../src/guildLevels.mjs */ "./src/guildLevels.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../gameData.mjs */ "./tools/whatif/gameData-page.mjs");
// The guild shrine lever of the what-if optimizer: one combat shrine buff of one player raised by a jump. Candidates in the
// optimizer's shape ({ id, kind, groups, player, monotone, desc, ops, cost: { cost, known, path, note, split } }), like houses.mjs.
//
// - Levels: guildBuffDetailMap.json, the combat buffs (isCombat). The level now is the setup's, read as the import reads it
//   (guildLevels, src/guildLevels.mjs). Each shrine's level in the guild caps its own buff: `cap` (--shrine-cap), either one number
//   for every shrine (the older form) or one level per shrine keyed by its slug ("tempo=5,force=0"; a shrine left out = the game's
//   maximum); empty = the game's maximum for all. Never above the buff's own top level.
// - Jumps: `steps` (--shrine-steps, a list, default 1,2,3,cap): each entry is a number of levels or `cap` (straight to the cap); a jump
//   past the cap is not offered, and two entries reaching the same level give one candidate. The rows of one buff are alternatives
//   (one group).
// - All five: per player, one row "all five combat buffs +1" and one "all five up to the cap" (`allFive`), each the sum of its parts;
//   a buff that cannot move is left out, and the row is not offered when fewer than two buffs can move. It touches every buff group,
//   so after it is taken the single rows are rebuilt from the new levels. Only this lever has a combined row.
// - Cost in Coin, from the price snapshot the search uses (the pricer's +0 buy price): each level's Guild Credits (levelCosts
//   creditCosts) at the cheapest market item that converts into that credit (itemDetailMap.json guildCreditConversions: itemCount
//   items give creditCount credits), plus the level's own Guild Tokens (guildTokenCost, payable only in tokens) at the token's best
//   exchange value (the most Coin one token's credits would cost bought as market items, /items/guild_token guildCreditConversions).
//   The search does not know how many tokens the player holds.
// - The split on each row (`cost.split`): the tokens the levels require, the credits priced as market items (Coin), and the same
//   credits paid with left-over tokens instead (how many tokens), so a row answers when tokens pay.


 // the item map of the set the rules setting picks
const itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_2__.gameMap)('itemDetailMap');

const short = (h) => h.split('/').pop();
const TOKEN = '/items/guild_token';
const COMBAT_BUFFS = Object.values(_src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__).filter((b) => b.isCombat).sort((a, b) => a.sortIndex - b.sortIndex).map((b) => b.hrid);
const buffMaxLevel = (buff) => Math.max(...Object.keys(_src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[buff].levelCosts).map(Number));
const known = (hrid) => !!_src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[hrid];
const buffLevel = (setup, buff) => Number((0,_src_guildLevels_mjs__WEBPACK_IMPORTED_MODULE_1__.guildLevels)(setup, known)[buff] || 0);
const TOKEN_CONVERSIONS = Object.fromEntries((itemDetailMap[TOKEN]?.guildCreditConversions || []).map((c) => [c.creditItemHrid, c]));

// The cheapest market route to each credit: { [credit]: { coin, item } }, coin per credit. buy(hrid) -> the +0 ask, Infinity when no seller.
function creditRoutes(buy) {
    const best = {};
    for (const it of Object.values(itemDetailMap)) {
        if (it.hrid === TOKEN || !it.guildCreditConversions) continue;
        const unit = buy(it.hrid);
        if (!Number.isFinite(unit)) continue;
        for (const c of it.guildCreditConversions) {
            const coin = (unit * c.itemCount) / c.creditCount;
            if (!best[c.creditItemHrid] || coin < best[c.creditItemHrid].coin) best[c.creditItemHrid] = { coin, item: it.hrid };
        }
    }
    return best;
}

// A token's best exchange: { coin, credit } (the credit whose market route its exchange saves the most Coin on), coin null with no route.
function tokenValue(routes) {
    let out = { coin: null, credit: null };
    for (const [credit, c] of Object.entries(TOKEN_CONVERSIONS)) {
        if (!routes[credit]) continue;
        const coin = (routes[credit].coin * c.creditCount) / c.itemCount;
        if (out.coin === null || coin > out.coin) out = { coin, credit };
    }
    return out;
}

// Levels from+1..to of one buff: the cost, its note and its split.
function shrineCost(buff, from, to, routes, token) {
    let tokens = 0;
    const credits = {};
    for (let L = from + 1; L <= to; L++) {
        const lc = _src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[buff].levelCosts[String(L)];
        tokens += lc.guildTokenCost || 0;
        for (const { itemHrid, count } of lc.creditCosts || []) credits[itemHrid] = (credits[itemHrid] || 0) + count;
    }
    const missing = Object.keys(credits).filter((h) => !routes[h]);
    if (missing.length || (tokens > 0 && token.coin === null)) return { cost: Infinity, known: false, path: 'guild shrine', note: 'no seller: ' + (missing.length ? missing.map(short).join(', ') : 'any credit (the token has no value)') };
    let creditsCoin = 0, creditsTokens = 0;
    for (const [h, n] of Object.entries(credits)) {
        creditsCoin += n * routes[h].coin;
        const t = TOKEN_CONVERSIONS[h];
        creditsTokens += t ? Math.ceil((n * t.itemCount) / t.creditCount) : Infinity;
    }
    const tokenCoin = tokens * (token.coin ?? 0);
    return { cost: creditsCoin + tokenCoin, known: true, path: 'guild shrine', note: '', split: { tokens, tokenCoin, tokenValue: token.coin, creditsCoin, creditsTokens: Number.isFinite(creditsTokens) ? creditsTokens : null } };
}

// The jump list: numbers and `cap` (a string, or a list from a command line "1,2,cap").
const DEFAULT_STEPS = [1, 2, 3, 'cap'];
function parseSteps(v, def = DEFAULT_STEPS) {
    if (v === null || v === undefined || v === true || v === '') return def;
    const list = (Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean).map((x) => (x === 'cap' ? 'cap' : Number(x)));
    if (!list.length || list.some((x) => x !== 'cap' && !(Number.isInteger(x) && x >= 1))) throw new Error('--shrine-steps: whole numbers of 1 or more, or cap (e.g. 1,2,cap)');
    return list;
}
// The guild's shrine levels: null (empty) = the game's maximum for every shrine; a number = that level for every shrine (the older form);
// else { <shrine slug>: level } from "tempo=5,force=0" or such an object (a shrine left out = the game's maximum). Levels: whole numbers of 0 or more.
const SHRINE_SLUGS = COMBAT_BUFFS.map((b) => short(_src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[b].shrineHrid));
function parseCap(v) {
    if (v === null || v === undefined || v === true || v === '') return null;
    const bad = () => new Error(`--shrine-cap: the guild's shrine level, a whole number of 0 or more for every shrine, or one per shrine as ${SHRINE_SLUGS[0]}=5,${SHRINE_SLUGS[1]}=0 (shrines: ${SHRINE_SLUGS.join(', ')}; empty or left out = the game's maximum)`);
    const level = (x) => { const n = Number(x); if (String(x).trim() === '' || !(Number.isInteger(n) && n >= 0)) throw bad(); return n; };
    if (typeof v === 'object') {
        if (Array.isArray(v)) throw bad();
        const out = {};
        for (const [k, x] of Object.entries(v)) { if (!SHRINE_SLUGS.includes(k)) throw bad(); if (x !== null && x !== '') out[k] = level(x); }
        return Object.keys(out).length ? out : null;
    }
    if (!String(v).includes('=')) return level(v);
    return parseCap(Object.fromEntries(String(v).split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [k, n, ...rest] = x.split('='); if (rest.length || n === undefined || n.trim() === "") throw bad(); return [k.trim(), n.trim()]; })));
}
// The cap of one shrine under a parsed cap: Infinity = none.
const capOf = (cap, slug) => (cap === null || cap === undefined ? Infinity : typeof cap === 'number' ? cap : cap[slug] ?? Infinity);

// The sum of several costs (the all-five rows): one Coin figure and one split, unknown when any part is.
function sumCosts(parts) {
    const bad = parts.find((c) => !c.known);
    if (bad) return { ...bad };
    const add = (k) => parts.reduce((a, c) => (a === null || c.split[k] === null ? null : a + c.split[k]), 0);
    return { cost: parts.reduce((a, c) => a + c.cost, 0), known: true, path: 'guild shrine', note: '', split: { tokens: add('tokens'), tokenCoin: add('tokenCoin'), tokenValue: parts[0].split.tokenValue, creditsCoin: add('creditsCoin'), creditsTokens: add('creditsTokens') } };
}

const routeMemo = new WeakMap(); // pricer -> { routes, token }: one scan of the item table per price snapshot
function shrineCands(setup, p, { pricer, cap = null, steps = DEFAULT_STEPS, allFive = true }) {
    if (!routeMemo.has(pricer)) { const routes = creditRoutes((h) => pricer.buy(h, 0).cost); routeMemo.set(pricer, { routes, token: tokenValue(routes) }); }
    const { routes, token } = routeMemo.get(pricer);
    const out = [], info = [];
    for (const buff of COMBAT_BUFFS) {
        const slug = short(_src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[buff].shrineHrid), from = buffLevel(setup, buff), top = Math.min(buffMaxLevel(buff), capOf(cap, slug));
        info.push({ buff, from, top, slug });
        const tos = [...new Set(steps.map((d) => (d === 'cap' ? top : from + d)))].filter((to) => to > from && to <= top).sort((a, b) => a - b);
        for (const to of tos) {
            out.push({ id: `${p}:shrine:${slug}=${to}`, kind: 'shrine', groups: [`${p}:shrine:${slug}`], player: p, monotone: true, desc: `${p} ${slug} ${from} -> ${to}`, ops: [{ op: 'shrine', player: p, buff, delta: to - from }], cost: shrineCost(buff, from, to, routes, token) });
        }
    }
    if (allFive) {
        const seen = new Set(); // one level below every cap the two rows are one change
        for (const target of [(b) => b.from + 1, (b) => b.top]) {
            const parts = info.map((b) => ({ ...b, to: target(b) })).filter((b) => b.to > b.from && b.to <= b.top);
            const id = `${p}:shrine:all=${parts.map((b) => b.slug + b.to).join('/')}`;
            if (parts.length < 2 || seen.has(id)) continue;
            seen.add(id);
            out.push({ id, kind: 'shrine', groups: info.map((b) => `${p}:shrine:${b.slug}`), player: p, monotone: true,
                desc: `${p} ${parts.map((b) => `${b.slug} ${b.from} -> ${b.to}`).join(', ')}`, ops: parts.map((b) => ({ op: 'shrine', player: p, buff: b.buff, delta: b.to - b.from })),
                cost: sumCosts(parts.map((b) => shrineCost(b.buff, b.from, b.to, routes, token))) });
        }
    }
    return out;
}


/***/ }),

/***/ "./tools/whatif/levers/skills.mjs":
/*!****************************************!*\
  !*** ./tools/whatif/levers/skills.mjs ***!
  \****************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   expToReach: () => (/* binding */ expToReach),
/* harmony export */   foldTime: () => (/* binding */ foldTime),
/* harmony export */   hoursAt: () => (/* binding */ hoursAt),
/* harmony export */   parseSkillLeft: () => (/* binding */ parseSkillLeft),
/* harmony export */   ratesOf: () => (/* binding */ ratesOf),
/* harmony export */   skillCands: () => (/* binding */ skillCands),
/* harmony export */   skillReport: () => (/* binding */ skillReport),
/* harmony export */   slotUnlock: () => (/* binding */ slotUnlock),
/* harmony export */   startOf: () => (/* binding */ startOf),
/* harmony export */   trainedSkills: () => (/* binding */ trainedSkills)
/* harmony export */ });
/* harmony import */ var _charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../charm-lib.mjs */ "./tools/whatif/charm-lib.mjs");
// Skill-level levers for the what-if optimizer (design 1.5, 4.3 item 1): "+1, +2 ... levels" of each combat skill the
// player's combat style trains. The gain comes from the optimizer's own runs (the `level` op, variants.mjs). The cost
// is time: the experience still to gain divided by that skill's simulated experience per hour in the base runs.
// Levelling by combat takes no time away from combat, so a skill level is shown with its days to reach and is never
// bought: the optimizer screens these candidates but never stacks them (`timeOnly`). Time folds into gold only for
// time spent away from the primary income: hours away x base profit per hour; for levelling by combat that is 0 hours.
// Also reported: the days to reach the Intelligence level that opens the 5th ability slot, for a player below it.
// The level timing and the experience table are charm.mjs's (levelExperienceTable.json).


// Experience left to the next level, typed per player: "P1:stamina=300.5K,magic=7.25M;P2:attack=1.2M".
// Suffixes K, M, B (x1e3, 1e6, 1e9). Returns { player: { skill: experience left } }.
function parseSkillLeft(text) {
    const out = {};
    if (!text || text === true) return out;
    const mult = { K: 1e3, M: 1e6, B: 1e9 };
    for (const part of String(text).split(';').map((s) => s.trim()).filter(Boolean)) {
        const i = part.indexOf(':');
        if (i < 1) throw new Error(`--skill-left: "${part}" is not <player>:<skill>=<left>,...`);
        const p = part.slice(0, i), m = (out[p] ||= {});
        for (const kv of part.slice(i + 1).split(',').map((s) => s.trim()).filter(Boolean)) {
            const r = /^([a-z]+)=([0-9.]+)([KMB]?)$/i.exec(kv);
            if (!r) throw new Error(`--skill-left: "${kv}" is not <skill>=<number>[K|M|B]`);
            m[r[1].toLowerCase()] = Number(r[2]) * (mult[r[3].toUpperCase()] || 1);
        }
    }
    return out;
}

// The skills a setup's combat style trains (the style's skill map, as charm.mjs reads it).
const trainedSkills = (setup, items, styles) => (0,_charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.candidates)(setup, items, styles, 'master').skills;

// Where a player stands in each skill: level from the setup; experience inside the level = the level's span minus
// the typed experience left (the table's experience at level + 1 minus the figure), else 0 (the level's start).
function startOf(setup, skills, left = {}) {
    const out = {};
    for (const s of skills) {
        const lv = Number(setup.player[s + 'Level']), l = left[s];
        if (l !== undefined && !(l >= 0 && l <= (0,_charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.toNext)(lv))) throw new Error(`${setup.name} ${s}: experience left ${l} is outside level ${lv}'s span ${(0,_charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.toNext)(lv)}`);
        out[s] = { lv, xpIn: l === undefined ? 0 : (0,_charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.toNext)(lv) - l, source: l === undefined ? 'level start (not known)' : 'typed' };
    }
    return out;
}

// Experience from (level lv, xpIn into it) to the start of level lv + d; null past the table's top.
function expToReach(lv, xpIn, d) {
    if (lv + d > _charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL) return null;
    return _charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.XP[lv + d - 1] - _charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.XP[lv - 1] - xpIn;
}
// Hours at a constant rate; Infinity with no experience in that skill.
const hoursAt = (exp, rate) => (exp === null ? null : exp <= 0 ? 0 : rate > 0 ? exp / rate : Infinity);

// Time folded into gold (design 3.1, 4.1 answer 2): hours not at the primary income x profit per hour there.
const foldTime = (hoursAway, profitPerHour) => hoursAway * profitPerHour;

// Candidates for one player: each trained skill +1..+maxUp, below the table's top.
function skillCands(setups, p, { maxUp = 2, items, styles }) {
    const s = setups.find((x) => x.name === p), out = [];
    for (const skill of trainedSkills(s, items, styles)) {
        const lv = Number(s.player[skill + 'Level']);
        for (let d = 1; d <= maxUp && lv + d <= _charm_lib_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL; d++) {
            out.push({
                id: `${p}:${skill}+${d}`, kind: 'skill', timeOnly: true, groups: [`${p}:skill:${skill}`], player: p, skill, delta: d,
                monotone: false, // a higher level can widen the party's level gap (debuffOnLevelGap), so not monotone
                desc: `${p} ${skill} ${lv} -> ${lv + d}`, ops: [{ op: 'level', player: p, skill, delta: d }],
                cost: { cost: 0, known: true, path: 'time (levelled by combat; days in the skill-level table)', note: '' },
            });
        }
    }
    return out;
}

// Mean experience per hour per skill of one player over base checkpoints (batch.mjs format).
function ratesOf(cps, p) {
    const o = {};
    for (const cp of cps) for (const [s, v] of Object.entries(cp.players[p]?.expPerHourBySkill || {})) o[s] = (o[s] || 0) + v / cps.length;
    return o;
}

// The 5th ability slot (index 4) opens at reqList[5] Intelligence (main.js, abilitySlotsLevelRequirementList).
function slotUnlock(setup, reqList, start, rate) {
    const gate = reqList[5], lv = Number(setup.player.intelligenceLevel);
    if (lv >= gate) return { player: setup.name, level: lv, gate, open: true };
    const exp = expToReach(lv, start?.xpIn ?? 0, gate - lv), h = hoursAt(exp, rate);
    return { player: setup.name, level: lv, gate, open: false, exp, rate, days: h === null ? null : h / 24, source: start?.source ?? 'level start (not known)' };
}

// The skill section of the optimizer's report. singles: result.singles; cands: the skill candidates screened;
// baseCps: base checkpoints at the finalist stage; names: the party, in order; goal: 'profit' | 'exp'.
function skillReport({ singles, cands, setups, players, baseCps, names, left, reqList, items, styles, goal, fmt }) {
    const nUsers = names.length;
    const baseParty = baseCps.reduce((a, cp) => a + cp.party.profitAfterTaxPerDay, 0) / baseCps.length;
    const ratePerHourUser = baseParty / nUsers / 24;
    const byId = new Map(singles.map((r) => [r.id, r]));
    const rows = [], unlocks = [];
    for (const p of players) {
        const s = setups.find((x) => x.name === p), skills = trainedSkills(s, items, styles);
        const st = startOf(s, [...new Set([...skills, 'intelligence'])], left[p]), rates = ratesOf(baseCps, p);
        for (const c of cands.filter((x) => x.player === p)) {
            const r = byId.get(c.id), a = st[c.skill], exp = expToReach(a.lv, a.xpIn, c.delta), h = hoursAt(exp, rates[c.skill]);
            const hoursAway = 0; // levelled by combat: no time away from combat (design 4.3 item 1)
            rows.push({
                id: c.id, player: p, skill: c.skill, from: a.lv, to: a.lv + c.delta, stage: r?.lastStage ?? null, gain: r?.gain ?? null, se: r?.se ?? null,
                gainUser: goal === 'profit' && r ? r.gain / nUsers : null, expPerHour: rates[c.skill] ?? 0, exp, days: h === null ? null : h / 24,
                startSource: a.source, hoursAway, foldedCost: foldTime(hoursAway, ratePerHourUser),
            });
        }
        unlocks.push(slotUnlock(s, reqList, st.intelligence, rates.intelligence));
    }
    rows.sort((x, y) => (y.gain ?? -Infinity) - (x.gain ?? -Infinity));
    const D = (d) => (d === null ? '-' : d === Infinity ? 'never with the charm worn now (no EXP in this skill: combat EXP goes 30% to the primary skill, 70% to the charm\'s focus skill or split over the style\'s skills without one; a charm swap is charm.mjs)' : d.toFixed(1));
    const gUnit = goal === 'exp' ? 'party EXP/h' : 'party coin/day';
    const L = ['', '## Skill levels (time, levelled by combat; never bought, never stacked)', '',
        `Days to reach: experience still to gain / the skill's EXP per hour in the base runs (${baseCps.length} runs), held at today's rate. Start: the typed experience left to the next level, else the level's start (stated per row). Folded gold cost = hours away from combat x base profit per hour per user (${fmt(ratePerHourUser)} coin/h after tax, from the base runs); levelling by combat takes 0 hours away, so it is 0.`, '',
        `| Change | Stage | Gain (${gUnit}) |${goal === 'profit' ? ' Gain per user/day |' : ''} EXP/h | EXP to gain | Days to reach | Start | Folded gold cost |`,
        `|---|---|---|${goal === 'profit' ? '---|' : ''}---|---|---|---|---|`];
    for (const r of rows) L.push(`| ${r.player} ${r.skill} ${r.from} -> ${r.to} | ${r.stage ?? '-'} | ${fmt(r.gain)} ± ${fmt(r.se)} |${goal === 'profit' ? ` ${fmt(r.gainUser)} |` : ''} ${fmt(r.expPerHour)} | ${fmt(r.exp)} | ${D(r.days)} | ${r.startSource} | ${fmt(r.foldedCost)} |`);
    L.push('', `### 5th ability slot (Intelligence ${reqList[5]})`, '');
    for (const u of unlocks) L.push(u.open ? `- ${u.player}: open (Intelligence ${u.level}).` : `- ${u.player}: Intelligence ${u.level} -> ${u.gate}, ${fmt(u.exp)} EXP at ${fmt(u.rate)} EXP/h: ${D(u.days)} days (start: ${u.source}). Its gain once filled is the abilities lever's.`);
    return { lines: L, json: { ratePerHourUser, rateLabel: 'base party profit per day after tax / party size / 24', rows, unlocks } };
}


/***/ }),

/***/ "./tools/whatif/options.mjs":
/*!**********************************!*\
  !*** ./tools/whatif/options.mjs ***!
  \**********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   list: () => (/* binding */ list),
/* harmony export */   makeArg: () => (/* binding */ makeArg),
/* harmony export */   parseFlags: () => (/* binding */ parseFlags)
/* harmony export */ });
// The optimizer's flags as data, for every shell: the command line (optimize.mjs) turns argv into `flags`, a page would build the same
// object from its form. No file access, no process: the search core (core.mjs) reads its settings only through arg().

// argv -> { name: value | true }. The first occurrence of a flag wins; a flag with no value, or whose next token is another flag, is true.
function parseFlags(argv) {
    const flags = {};
    for (let i = 0; i < argv.length; i++) {
        if (!argv[i].startsWith('--')) continue;
        const name = argv[i].slice(2);
        if (name in flags) continue;
        const v = argv[i + 1];
        flags[name] = v === undefined || v.startsWith('--') ? true : v;
    }
    return flags;
}

// arg(name, def): the flag's value; false when only --no-<name> is given; else def.
const makeArg = (flags) => (name, def) => (name in flags ? flags[name] : ('no-' + name) in flags ? false : def);

// A comma list to an array of trimmed non-empty strings; null when the flag is absent or has no value.
const list = (v) => (v && v !== true ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : null);


/***/ }),

/***/ "./tools/whatif/pools.mjs":
/*!********************************!*\
  !*** ./tools/whatif/pools.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   bestPerPlayer: () => (/* binding */ bestPerPlayer),
/* harmony export */   cutPool: () => (/* binding */ cutPool),
/* harmony export */   dropChainStates: () => (/* binding */ dropChainStates)
/* harmony export */ });
// Pure pool helpers of the what-if search (optimize.mjs): the cut between stages and the per-player choice of Stage F and D.
// No page, no optimizer globals, no side effects.

// The cut to the next stage. `pool` is already sorted best first (rankAcceptedFirst). Keeps the first `n` free candidates
// (cost 0) AND the first `n` paid ones (cost above 0) and returns their union in the pool's order: free changes (loadout
// tweaks, trigger terms, skill levels) are many and would take every place, so the paid ones (equipment, houses, books)
// would never reach the long measurement. With `byPlayer` the same cut is made for each player (Stage F and Stage D, where
// each player's best filling is wanted, so one player's fillings cannot crowd out another's).
function cutPool(pool, n, byPlayer = false) {
    const kept = new Set();
    for (const who of byPlayer ? [...new Set(pool.map((c) => c.player))] : [null]) {
        const mine = pool.filter((c) => who === null || c.player === who);
        for (const paid of [false, true]) for (const c of mine.filter((x) => (x.cost.cost > 0) === paid).slice(0, n)) kept.add(c);
    }
    return pool.filter((c) => kept.has(c));
}

// The chain guard of the greedy steps. `chain` holds the run key of every state the search has been in (the original base,
// the foods and drinks baseline, the state after each accepted step). A candidate whose resulting state (the base so far plus
// its ops, keyed by `keyOf`, which hashes the applied setup, so a full-list trigger op applied last-wins counts as the state it
// produces) is already in the chain is dropped before it is estimated. Why: an accepted change becomes the base, and the old
// state, rebuilt as a candidate (a trigger term back to its old value, an item swapped back), is measured on its own low seeds
// against the base's more numerous seeds; two states that simulate alike then show the same gain in both directions and the
// search flips between them forever. Returns { kept, dropped }, each in the input's order.
function dropChainStates(cands, baseOps, keyOf, chain) {
    const kept = [], dropped = [];
    for (const c of cands) (chain.has(keyOf([...baseOps, ...c.ops])) ? dropped : kept).push(c);
    return { kept, dropped };
}

// Stage F / Stage D: each player's best filling is the first accepted one of his in the sorted pool; a player with none accepted
// has no entry (his current items stay). Returns { <player>: candidate }.
function bestPerPlayer(pool, players) {
    const out = {};
    for (const p of players) {
        const best = pool.find((c) => c.player === p && c.est.accepted);
        if (best) out[p] = best;
    }
    return out;
}


/***/ }),

/***/ "./tools/whatif/progress.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/progress.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createParts: () => (/* binding */ createParts)
/* harmony export */ });
// The what-if search's progress as stacked parts (one row per part of the search). Pure: `createParts(plan)` returns a
// tracker; `sync(progress)` takes the optimizer's progress object (its `stage` string, runs and eta) and returns the
// array of parts for progress.json and the runner.
//
// plan: { stages: [{ k, h }], keep: [n, ...], candidates: n, maxSteps: n } (candidates = the pool entering the screen).
// Every bar is there from the start: the screen, one halving per further stage, a grey 'steps' row (up to maxSteps
// greedy steps) and a grey 'confirmation' row. The waiting halvings carry `runsUpTo` (the pool they would get times
// their seeds; a cached run is not counted, so the real count can be lower). When greedy step k starts it takes the
// 'steps' row's place; a grey 'moreSteps' row ({ stepsLeft: maxSteps - k }, hidden at 0 and once the confirmation has
// started) follows the steps and stays above the grey confirmation. Rows are added as steps start, so the count grows.
// With plan.kinds (the ticked ones of the foods and drinks levers, in that order) a part comes first for each: 'foods' (Stage F) and 'drinks' (Stage D), each its
// own three halvings run as one part; the runner reports stage 'foods' / 'drinks' and the part shows the current batch).
// A row whose winner is under its pick check carries checking, checkWhat ({ player, desc }), checkWho (foods and drinks: { index, of }), checkDone / checkPlanned;
// a row whose winner a check left out carries failed ([{ stage, player, desc, seeds, gainPerUser, sePerUser, buyerNet?, buyerNetSe? }], in order); a race row carries
// candidates (all of the stage's candidates, the bar's total), back (progress.stageBack: the changes a winner left out by its check brought back into the race) and, while a resumed round runs, kept ({ kept, total }: its runs the record held).
// A part: { kind: 'foods'|'drinks'|'screen'|'halving'|'steps'|'step'|'moreSteps'|'confirmation', index, state: 'waiting'|'running'|
// 'done'|'skipped' (a finished search: the part never started and will not), runsPlanned, runsDone, runsUpTo (waiting halving), candidatesLeft, etaSeconds, maxSteps ('steps'),
// stepsLeft ('moreSteps'), and on a part of a race stage: round, phase ('search', the one phase of a round), contending, paused, dropped, simHours
// (the stage's counters: runs and simHours are cumulative over the stage, dropped never falls; contending and paused are the last finished
// round's and may rise and fall, so the window shows them as numbers). A part with a round has no bar: a race stage has no known total. }. A stop leaves the running part running: the rows stay as they were.

function createParts(plan) {
    const { stages, keep = [], maxSteps, kinds = [] } = plan;
    // Pool entering each stage: the screen gets every candidate, each halving at most the survivors of the one before. A cut keeps
    // "keep" free AND "keep" paid candidates, so up to twice "keep" enter the next stage. Unknown until setCandidates (the rest of the
    // search is built on the foods and drinks Stages F and D choose).
    const poolsOf = () => {
        const pools = [];
        let pool = plan.candidates;
        for (let si = 0; si < stages.length; si++) {
            pools.push(pool);
            if (si < stages.length - 1) pool = pool == null ? null : Math.min(pool, 2 * (keep[si] ?? pool));
        }
        return pools;
    };
    // The pick check (core.mjs confirmPick, a set's measureSet) is drawn on the row of the race stage it checks the winner of (progress.checkingStage:
    // foods, drinks, the screen or a greedy step): one code flow whatever the row's kind. Its runs are the optimizer's distinct pick-check runs
    // (progress.picksPlanned / picksDone, global and never dropping), counted from where they stood when this check began (chkBase, reset at each new
    // check of a row: a row whose winner failed its check searches again and checks its next winner from 0).
    const seen = { planned: 0, done: 0 }, chkBase = {};
    let curChk = null; // the part key of the row whose check ran at the last message
    const rows = []; // started parts, in order: { kind, index, runsPlanned, runsDone, candidatesLeft, etaSeconds, state }
    const parse = (stage) => {
        if (stage === 'screen') return { kind: 'screen', index: 0 };
        if (kinds.includes(stage)) return { kind: stage, index: 0 };
        let m = /^halving (\d+)$/.exec(stage);
        if (m) return { kind: 'halving', index: Number(m[1]) };
        m = /^greedy step (\d+)$/.exec(stage);
        if (m) return { kind: 'step', index: Number(m[1]) };
        if (stage === 'confirmation') return { kind: 'confirmation', index: 0 };
        return null;
    };
    const sameRow = (r, k) => r.kind === k.kind && r.index === k.index;
    return {
        setCandidates(n) { plan.candidates = n; },
        sync(progress) {
            const key = parse(progress.stage), confirming = progress.stage === 'confirming picks';
            // The row the check runs on: the stage the core names (checkingStage; an older record names only a foods or drinks stage, in `checking`).
            const chk = confirming ? parse(progress.checkingStage ?? (kinds.includes(progress.checking) ? progress.checking : '')) : null;
            // A new check of a row counts from where the global counts stood before its first message (that message already carries its planned runs).
            const chkId = chk ? chk.kind + ':' + chk.index : null;
            if (chkId && chkId !== curChk) chkBase[chkId] = { planned: seen.planned, done: seen.done };
            curChk = chkId;
            if (progress.picksPlanned !== undefined) { seen.planned = progress.picksPlanned; seen.done = progress.picksDone ?? 0; }
            for (const r of rows) {
                r.checking = !!chk && sameRow(r, chk);
                if (r.checking) { r.checkWho = progress.checkingWho ?? null; r.checkWhat = progress.checkingWhat ?? null; r.checkPlanned = Math.max(0, seen.planned - chkBase[chkId].planned); r.checkDone = Math.min(r.checkPlanned, Math.max(0, seen.done - chkBase[chkId].done)); }
                else { delete r.checkWho; delete r.checkWhat; delete r.checkPlanned; delete r.checkDone; }
            }
            // A winner its check left out (progress.checkFailed: the stage, the change, the check's figures): kept on its row, every one in order, so the row
            // names it while its search goes on (the race brings candidates back and may check another winner) and after it ends.
            const failed = progress.checkFailed, fKey = failed ? parse(failed.stage) : null, fRow = fKey ? rows.find((r) => sameRow(r, fKey)) : null;
            if (fRow) { const id = JSON.stringify(failed); if (!(fRow.failed || []).some((f) => JSON.stringify(f) === id)) fRow.failed = [...(fRow.failed || []), failed]; }
            if (confirming) { for (const r of rows) r.state = 'done'; }
            if (progress.stage === 'done') for (const r of rows) r.state = 'done';
            else if (key) {
                for (const r of rows) if (!sameRow(r, key)) r.state = 'done';
                let row = rows.find((r) => sameRow(r, key));
                if (!row) { row = { ...key, state: 'running', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null }; rows.push(row); }
                // A race stage that has ended (progress.stageEnded names it) is done whatever message comes next: pick checks and the like.
                const ended = progress.stageEnded ? parse(progress.stageEnded) : null;
                row.state = ended && sameRow(row, ended) ? 'done' : 'running';
                if (row.state === 'done' && progress.stageSkipped) row.skipped = true; // a stage the user ended with Skip: its round was cut, not finished (progress.stageSkipped, core.mjs)
                row.runsPlanned = progress.runsPlanned ?? 0;
                row.runsDone = progress.runsDone ?? 0;
                row.candidatesLeft = progress.candidatesLeft ?? null;
                row.etaSeconds = progress.etaSeconds ?? null;
                // The bar of a part never goes back: a part that runs several batches (each batch restarts its own counts) or whose planned runs grow
                // keeps the highest fraction it has shown (`fill`, 0 to 1); the panel draws the bar from it.
                row.fill = Math.max(row.fill ?? 0, row.runsPlanned > 0 ? Math.min(1, row.runsDone / row.runsPlanned) : 0);
                // The round being run, its phase ('search') and the stage's own totals (see race() in core.mjs): carried only
                // when the stage reports a round, so a part of an older run keeps its shape.
                // The runs of the round the record kept from before a stop (core.mjs ensure: progress.runsKept names its stage and round): on that row while that round runs.
                const rk = progress.runsKept;
                if (rk && parse(rk.stage) && sameRow(row, parse(rk.stage)) && (rk.round ?? null) === (progress.round ?? null)) row.kept = { kept: rk.kept, total: rk.total };
                else if (row.kept && (progress.round ?? null) !== row.keptRound) delete row.kept;
                if (row.kept) row.keptRound = progress.round ?? null;
                if (progress.round !== undefined) Object.assign(row, { round: progress.round, phase: progress.phase, candidates: progress.stageCandidates ?? null, contending: progress.stageContending, paused: progress.stagePaused, dropped: progress.stageDropped, back: progress.stageBack ?? 0, acceptable: progress.stageAcceptable ?? 0, separate: progress.stageSeparate ?? null, runs: progress.stageRuns, simHours: progress.stageSimHours });
            }
            // 'stopped', 'probe' and 'start' change no row.
            for (const r of rows) if (r.state === 'done') { r.runsDone = r.runsPlanned; r.etaSeconds = 0; }
            const out = [];
            for (const kind of kinds) {
                const r = rows.find((x) => x.kind === kind);
                out.push(r ? { ...r } : { kind, index: 0, state: 'waiting', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null });
            }
            for (let si = 0; si < stages.length; si++) {
                const kind = si === 0 ? 'screen' : 'halving';
                const r = rows.find((x) => x.kind === kind && x.index === si);
                out.push(r ? { ...r } : waiting(kind, si, poolsOf()[si], stages[si].k));
            }
            const steps = rows.filter((r) => r.kind === 'step'), conf = rows.find((r) => r.kind === 'confirmation');
            if (!steps.length) out.push({ kind: 'steps', index: 0, state: 'waiting', maxSteps });
            for (const r of steps) out.push({ ...r });
            // The row of greedy step k is named "Change k+1" (the screen is change 1), so after it maxSteps - (k+1) changes can still be chosen.
            const k = steps.length ? steps[steps.length - 1].index : 0, more = maxSteps - k - 1;
            if (steps.length && more > 0 && !conf) out.push({ kind: 'moreSteps', index: k, state: 'waiting', stepsLeft: more });
            out.push(conf ? { ...conf } : { kind: 'confirmation', index: 0, state: 'waiting' });
            // A finished search (progress.stage 'done'): a part that never started will not run any more, so it is 'skipped' (the window says so, with no bar), and
            // the 'moreSteps' row (the steps the search could still have taken) goes. A part that ran is as it was.
            if (progress.stage === 'done') return out.filter((r) => r.kind !== 'moreSteps').map((r) => { if (r.state !== 'waiting') return r; const { runsUpTo, ...rest } = r; return { ...rest, state: 'skipped' }; });
            return out;
        },
    };
    function waiting(kind, index, poolSize, seeds) {
        return { kind, index, state: 'waiting', runsPlanned: 0, runsDone: 0, ...(poolSize == null ? {} : { runsUpTo: poolSize * seeds }), candidatesLeft: poolSize ?? null, etaSeconds: null };
    }
}


/***/ }),

/***/ "./tools/whatif/queue.mjs":
/*!********************************!*\
  !*** ./tools/whatif/queue.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createRunQueue: () => (/* binding */ createRunQueue),
/* harmony export */   taskId: () => (/* binding */ taskId)
/* harmony export */ });
// The run queue of the what-if search (docs/codebase/whatif-runner.md, "Run queue"): one queue keeps every thread of the pool busy. Pure: no fs, no
// process; core.mjs ensure() is its only user.
// Two kinds of runs wait in it:
//   pending  the runs the next decision needs (want): always started first, in the order given; until() resolves once they are all in.
//   ahead    the runs of later rounds (setAhead), made one depth at a time and only when a thread has no pending run to take. They only fill the
//            run cache: nothing reads them until a decision asks for those seeds (core.mjs `asked`, readTaken).
// A task: { variant, seed, h, ... } (the pool's task); ahead tasks also carry `round`, the round they belong to. Its id is variant#seed@h.
//   run(task)        the pool's: resolves with the result, or null when the run was ended
//   drop(test)       the pool's: ends the runs in flight whose task passes `test`
//   onStart(task), onEnd(task, result, { ahead })   called at a run's start and end (result null: it was ended)
const taskId = (t) => `${t.variant}#${t.seed}@${t.h}`;

function createRunQueue({ run, drop, jobs, onStart = () => {}, onEnd = () => {} }) {
    let pending = new Map(); // id -> task: not started yet
    let queued = []; // ahead tasks not started yet, in order
    let plan = null, depth = 0; // plan: { depths, tasks(n) }, the source of the ahead tasks; depth: how many of its depths were taken
    let halted = () => false; // true: nothing new starts (a stop, the time limit, a stage button)
    let waiter = null, error = null, endedPending = 0;
    const flight = new Map(); // id -> { task, ahead }
    const pendingInFlight = () => { for (const f of flight.values()) if (!f.ahead) return true; return false; };
    const nextAhead = () => {
        while (!queued.length && plan && depth < plan.depths) queued = plan.tasks(++depth).filter((t) => !flight.has(taskId(t)));
        return queued.shift() ?? null;
    };
    function start(task, ahead) {
        const id = taskId(task), f = { task, ahead };
        flight.set(id, f);
        onStart(task);
        run(task).then((res) => {
            flight.delete(id);
            if (res === null && !f.ahead) endedPending++;
            onEnd(task, res, { ahead: f.ahead });
        }).catch((e) => { flight.delete(id); error ??= e; }).then(() => { pump(); settle(); });
    }
    function pump() {
        while (!error && flight.size < jobs && !halted()) {
            const first = pending.entries().next().value;
            if (first) { pending.delete(first[0]); start(first[1], false); continue; }
            const t = nextAhead();
            if (!t) return;
            start(t, true);
        }
    }
    function settle() {
        if (!waiter) return;
        if (!error && (pendingInFlight() || (pending.size && !halted()))) return;
        const w = waiter, left = pending.size;
        waiter = null; pending = new Map();
        if (error) w.reject(error); else w.resolve({ left, ended: endedPending });
    }
    return {
        // Installs the runs ahead of the decision being waited for, in place of the earlier ones (those not started are dropped; the runs in flight go on).
        // `keeps(task)` false: a run of a change that left; its runs in flight are ended, those not started never start. Returns how many of both there were.
        setAhead(next, keeps = () => true) {
            const gone = [...flight.values()].filter((f) => f.ahead && !keeps(f.task)), never = queued.filter((t) => !keeps(t)).length;
            queued = []; plan = next; depth = 0;
            if (gone.length) { const set = new Set(gone.map((f) => f.task)); drop((t) => set.has(t)); }
            return gone.length + never;
        },
        // Waits for `tasks`; one already in flight ahead is taken over, never run twice. Resolves { left, ended }: the tasks never started (halted) and those ended.
        until(tasks, isHalted) {
            halted = isHalted; endedPending = 0;
            for (const t of tasks) { const id = taskId(t), f = flight.get(id); if (f) f.ahead = false; else pending.set(id, t); }
            return new Promise((resolve, reject) => { waiter = { resolve, reject }; pump(); settle(); });
        },
        inFlight: (task) => flight.has(taskId(task)),
        // The furthest round a run in flight belongs to (0: none).
        furthest: () => Math.max(0, ...[...flight.values()].map((f) => (f.ahead ? f.task.round ?? 0 : 0))),
        // Ends every run in flight and drops everything that waits.
        clear() { queued = []; plan = null; if (flight.size) drop(); },
    };
}


/***/ }),

/***/ "./tools/whatif/refine.mjs":
/*!*********************************!*\
  !*** ./tools/whatif/refine.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   refineTrigger: () => (/* binding */ refineTrigger)
/* harmony export */ });
// A trigger step is shown final (his go 2026-11-11: "trigger steps are merged as the chain builds, not at the end"). When the greedy
// step picks a trigger change, the owner's trigger is refined first, before the pick is checked and joins: the owner's local
// candidates (coordinate-wise rounds, triggers.mjs localCands) are measured against the chain with the trigger as it stands, the best
// accepted one is taken, and again, until none is accepted. The row is then one step, the owner's trigger from its value in the chain
// to its final value (a trigger op carries the owner's whole list, so the last op is the whole change). Pure: the runs are the
// caller's (`judge`).
//
// first: the picked candidate (its est set). Callbacks:
//   locals(cur)       the candidates to try around cur, already kept to states not visited ([] ends the refinement)
//   judge(cur, list)  sets list[i].est against the chain with cur applied; returns the list, or null when a stop ended the runs
//   rank(a, b)        the search's order of two candidates (best first)
//   join(cur, next)   the candidate that is cur then next as one change (desc joined, next's ops), est not measured yet
// Returns the final candidate (first itself when nothing improved it), or null when a stop ended the runs.
async function refineTrigger(first, { locals, judge, rank, join }) {
    let cur = first;
    for (;;) {
        const list = locals(cur);
        if (!list.length) return cur;
        if (await judge(cur, list) === null) return null;
        const next = list.filter((c) => c.est.accepted).sort(rank)[0];
        if (!next) return cur;
        cur = join(cur, next);
    }
}


/***/ }),

/***/ "./tools/whatif/rounds.mjs":
/*!*********************************!*\
  !*** ./tools/whatif/rounds.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   CURRENT: () => (/* binding */ CURRENT),
/* harmony export */   acceptTakes: () => (/* binding */ acceptTakes),
/* harmony export */   bounds: () => (/* binding */ bounds),
/* harmony export */   budgetGroups: () => (/* binding */ budgetGroups),
/* harmony export */   changeEntry: () => (/* binding */ changeEntry),
/* harmony export */   contention: () => (/* binding */ contention),
/* harmony export */   countsOf: () => (/* binding */ countsOf),
/* harmony export */   cutMult: () => (/* binding */ cutMult),
/* harmony export */   dfOf: () => (/* binding */ dfOf),
/* harmony export */   eliminate: () => (/* binding */ eliminate),
/* harmony export */   halfOf: () => (/* binding */ halfOf),
/* harmony export */   nearestSeparation: () => (/* binding */ nearestSeparation),
/* harmony export */   normCdf: () => (/* binding */ normCdf),
/* harmony export */   partyLoses: () => (/* binding */ partyLoses),
/* harmony export */   poolKey: () => (/* binding */ poolKey),
/* harmony export */   poolSorter: () => (/* binding */ poolSorter),
/* harmony export */   rankedOf: () => (/* binding */ rankedOf),
/* harmony export */   releaseOut: () => (/* binding */ releaseOut),
/* harmony export */   reopen: () => (/* binding */ reopen),
/* harmony export */   roundsToSeparate: () => (/* binding */ roundsToSeparate),
/* harmony export */   setKey: () => (/* binding */ setKey),
/* harmony export */   slotWinner: () => (/* binding */ slotWinner),
/* harmony export */   stampOut: () => (/* binding */ stampOut),
/* harmony export */   tCdf: () => (/* binding */ tCdf),
/* harmony export */   tMult: () => (/* binding */ tMult),
/* harmony export */   tQuantile: () => (/* binding */ tQuantile),
/* harmony export */   togetherOf: () => (/* binding */ togetherOf),
/* harmony export */   undecided: () => (/* binding */ undecided)
/* harmony export */ });
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _budgets_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./budgets.mjs */ "./tools/whatif/budgets.mjs");
// The pure part of the what-if search that keeps refining (design: the round driver in core.mjs). No I/O, no clock, no globals.
//
// A candidate here is { cost: { cost }, monotone, player, est } where est is estimate()'s result: { net, netSe } on the profit goal,
// { gain, se } on another. The ranked figure of a pool is the buyer's net (profit) or the gain, divided by the cost for a paid
// candidate (the payback order: the larger net per coin first) and as it is for a free one (the buyer's gain order); a monotone
// lever is floored at 0, as in scoreOf.




// ---- Student's t (the displayed range is an ordinary t range) ----
function lgamma(x) {
    const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    x -= 1;
    let a = 0.99999999999980993;
    const t = x + 7.5;
    for (let i = 0; i < 8; i++) a += g[i] / (x + i + 1);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function betacf(a, b, x) {
    const TINY = 1e-300;
    let c = 1, d = 1 - (a + b) * x / (a + 1);
    if (Math.abs(d) < TINY) d = TINY;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 300; m++) {
        const m2 = 2 * m;
        let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
        d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
        c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d; h *= d * c;
        aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
        d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
        c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d;
        const del = d * c;
        h *= del;
        if (Math.abs(del - 1) < 1e-14) break;
    }
    return h;
}
function ibeta(x, a, b) { // regularized incomplete beta I_x(a, b)
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
function tCdf(t, df) {
    const p = 0.5 * ibeta(df / (df + t * t), df / 2, 0.5); // P(T > |t|)
    return t > 0 ? 1 - p : p;
}
// The p-quantile of Student's t with df degrees of freedom (0.5 < p < 1), by bisection on the CDF.
function tQuantile(p, df) {
    let lo = 0, hi = 1;
    while (tCdf(hi, df) < p && hi < 1e7) hi *= 2;
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (tCdf(mid, df) < p) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
}
// The two-sided multiplier of the standard error for a coverage (0.99 -> 99%) at df degrees of freedom.
const tMult = (coverage, df) => tQuantile(1 - (1 - coverage) / 2, Math.max(1, df));

// The degrees of freedom of a difference of two means: n - 1 for the paired rule, Welch-Satterthwaite for the unpaired one.
function dfOf(vs, bs, rule) {
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const v2 = (a) => { const m = mean(a); return a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); };
    if (rule === 'paired') return vs.length - 1;
    const a = v2(vs) / vs.length, b = v2(bs) / bs.length;
    const den = a * a / (vs.length - 1) + b * b / (bs.length - 1);
    return den > 0 ? (a + b) ** 2 / den : vs.length + bs.length - 2;
}

// ---- The cut's multiplier ----
// The standard normal CDF (erfc by its Chebyshev fit, fractional error under 1.2e-7: Numerical Recipes, erfcc).
function normCdf(x) {
    const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.5 * z);
    const erfc = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? 1 - erfc / 2 : erfc / 2;
}
// The race's ranges at `mult` errors (--pause-mult, 3) mean the coverage of `mult` normal errors (3 -> 99.73 %, two-sided). An estimate's error comes
// from few seeds (2 in round 1), so the multiplier that keeps that coverage is Student's t at the estimate's own degrees of freedom `df`: tQuantile(Phi(mult), df)
// (TODO row 124: a flat 3 errors on 2 runs missed the figure of 16 or more runs about 7 % of the time on the stored searches). It falls to `mult` as df grows;
// an estimate with no df (an older one, a test's) keeps the flat `mult`. Memoized: the cuts ask for it many times per candidate and round.
const cutMemo = new Map();
function cutMult(mult, df) {
    if (!Number.isFinite(df) || df <= 0) return mult;
    const key = mult + '|' + df;
    let m = cutMemo.get(key);
    if (m === undefined) {
        if (cutMemo.size > 50000) cutMemo.clear();
        m = tQuantile(normCdf(mult), Math.max(1, df));
        cutMemo.set(key, m);
    }
    return m;
}

// ---- Bounds and contention ----
// The figure a pool ranks on, its error and the error's degrees of freedom (undefined on an estimate that has none), from the estimate (null when it has
// none: fewer than 2 seeds).
function rankedOf(est, goal) {
    if (!est) return null;
    const q = goal === 'profit' ? est.net : est.gain, se = goal === 'profit' ? est.netSe : est.se, df = goal === 'profit' ? est.netDf : est.df;
    return Number.isFinite(q) && Number.isFinite(se) ? { q, se, df } : null;
}
// The half width of a ranked figure's range at `mult` errors (the one place the race turns errors into a range: cutMult above).
const halfOf = (r, mult) => cutMult(mult, r.df) * r.se;
const scale = (c, x) => (c.monotone ? Math.max(x, 0) : x) / (c.cost.cost > 0 ? c.cost.cost : 1);
// The ranked value and its bounds at `mult` errors (halfOf). A candidate with no usable estimate is unbounded (always in contention).
function bounds(c, goal, mult) {
    const r = rankedOf(c.est, goal);
    if (!r) return { v: -Infinity, lo: -Infinity, hi: Infinity };
    const h = halfOf(r, mult);
    return { v: scale(c, r.q), lo: scale(c, r.q - h), hi: scale(c, r.q + h) };
}
const poolKey = (c, byPlayer) => `${byPlayer ? c.player + ':' : ''}${c.cost.cost > 0 ? 'paid' : 'free'}`;

// The contention test, on every candidate, every round. Two pools (free, paid; per player when `byPlayer`), K leaders each by
// `rank(a, b)` over the candidates (best first). A candidate is paused when its upper bound at `mult` errors is below the lowest
// lower bound among its pool's leaders; a leader is never paused; a candidate with no estimate yet is in contention. Sets
// `c.status` ('contending' | 'paused') and `c.bounds`; a candidate with `c.refuted` is left out of every pool and counted in none.
// A time-only candidate (a skill level: measured and shown, never bought) costs nothing and often gains the most of the free pool, so it is judged
// against its own kind alone: it is no leader and sets no line for the changes that can be picked, which the race would else pause for ever.
// Returns { pools: [{ key, leaders, line, contending, paused, size }], contending, paused }.
// The one order of the pool groups (rounds table, first look): the players in the party's own order (`order`, the names), a key without a
// player after them, and within a player the free pool before the paid one.
const poolSorter = (order = []) => {
    const at = (key) => { const s = String(key), i = order.indexOf(s.includes(':') ? s.slice(0, s.lastIndexOf(':')) : ''); return i < 0 ? order.length : i; };
    return (a, b) => (at(a[0]) - at(b[0])) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
};
function contention(cands, { K, mult, goal, byPlayer = false, rank, order = [] }) {
    const groups = new Map();
    for (const c of cands) {
        if (c.refuted) continue;
        c.bounds = bounds(c, goal, mult);
        const key = poolKey(c, byPlayer);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const pools = [];
    let contending = 0, paused = 0;
    for (const [key, list] of [...groups].sort(poolSorter(order))) {
        let nc = 0, np = 0;
        const judge = (part) => {
            const leaders = part.filter((c) => c.est).sort((a, b) => rank(a, b)).slice(0, K);
            const line = leaders.length ? Math.min(...leaders.map((c) => c.bounds.lo)) : -Infinity;
            for (const c of part) {
                c.status = !leaders.includes(c) && c.est && c.bounds.hi < line ? 'paused' : 'contending';
                if (c.status === 'paused') np++; else nc++;
            }
            return { leaders, line };
        };
        const { leaders, line } = judge(list.filter((c) => !c.timeOnly));
        judge(list.filter((c) => c.timeOnly));
        contending += nc; paused += np;
        pools.push({ key, leaders, line, contending: nc, paused: np, size: list.length });
    }
    return { pools, contending, paused };
}

// The three counts of a list of changes, from each one's own state: ruled out (`dropped`: refuted by the pick check, or out), set aside (`paused`: not
// ruled out, its contention status 'paused') and in the running (`contending`: every other one). They always add up to the list. Reads the changes and
// writes nothing (contention() sets the status the race reads, so it is never run again just to count): the window's counts are taken at each message and
// record, so they follow the cut, a leader left out by its check and a change that comes back at once.
function countsOf(cands) {
    const dropped = cands.filter((c) => c.refuted || c.out).length, paused = cands.filter((c) => !c.refuted && !c.out && c.status === 'paused').length;
    return { contending: cands.length - dropped - paused, paused, dropped };
}

// What the window's "Accept current winner" would take: in each pool that has no lock yet (a player's, or the stage's single one '*'), its best live
// leader (by `cmp`, the order the lock uses) whose mean net gain (`gainOf`) is above 0, never a time-only lever and never a candidate the elimination
// rule put out (`out`: beaten, under the bar or over the payback limit). A Map pool key -> candidate. The mean alone decides here; the pick check
// that follows every stage pick is what stops a clear loss (the caller does not lock without it).
function acceptTakes(live, gainOf, { byPlayer, players, locked, cmp }) {
    const best = (list) => list.filter((c) => !c.timeOnly && !c.out && gainOf(c) > 0).sort(cmp)[0] ?? null;
    const takes = new Map();
    if (byPlayer) { for (const p of players) if (!locked.has(p)) { const c = best(live.filter((x) => x.player === p)); if (c) takes.set(p, c); } }
    else if (!locked.has('*')) { const c = best(live); if (c) takes.set('*', c); }
    return takes;
}

// ---- Elimination (the owner, 2026-11-12) ----
// "A candidate stops being a valid candidate when its high end is below another candidate's low end. A leader is locked by being the last
// candidate standing." Per pool, the candidates are the changes plus the CURRENT setup, one candidate like the others: a point at gain 0 (the
// race's gains are paired against the unchanged setup, so its range is [0, 0]). A change is out when
//  - its upper end (bounds(), the pool's own unit and `mult` errors) is below another candidate's lower end (paused ones and the current setup
//    included; a candidate that has left the race, by the bar below, the payback limit or beaten, beats no other one), or
//  - its upper end is below the bar of its player: 1% of his own profit per day under the unchanged setup (`bars`: player -> bar, in the unit of
//    rankedOf(); a player without a bar above 0 has no such cut). The current setup is exempt: a change must still beat it.
//  - (profit goal, a paid candidate) its cost over the upper end of the buyer's gain goes over the payback limit (`payLimit`, days; 0 = none):
//    even its best case cannot pay back in time. A free candidate is never cut this way, or
//  - (profit goal) the upper end of the party's own gain is below 0: the current setup beats it, whatever its buyer saves (partyLoses below).
// `out` is kept on the candidate ('beaten' | 'bar' | 'payback' | 'tied'), who returns inside the race (the caller clears it when a new race starts) only
// as a 'tied' one whose A goes out or a 'beaten' one whose beaters have all left (releaseOut below), or as a 'beaten' or 'tied' one of a pool whose winner fails
// its pick check (reopen below); a 'bar' or 'payback' one never does. The current setup is worked out again every round. A refuted candidate (it failed the pick check) and a time-only lever (never picked) take no
// part. Returns one entry per pool, in the pool order: { key, player, changes: the changes still standing, noChange: the current setup is
// standing, size }. A pool with one change and no current setup has its last candidate standing; one with the current setup alone ends as
// "no change".
const CURRENT = Object.freeze({ current: true });
const spanOf = (c, goal, mult) => (c === CURRENT ? { lo: 0, hi: 0 } : bounds(c, goal, mult));
// The upper end in the unit of rankedOf() (not per coin); a monotone lever is floored at 0 as in bounds().
const rawHi = (c, goal, mult) => { const r = rankedOf(c.est, goal); if (!r) return Infinity; const hi = r.q + halfOf(r, mult); return c.monotone ? Math.max(hi, 0) : hi; };
// The lower end in the same unit (a monotone lever floored at 0 as in bounds()); -Infinity with no usable estimate.
const rawLo = (c, goal, mult) => { const r = rankedOf(c.est, goal); if (!r) return -Infinity; const lo = r.q - halfOf(r, mult); return c.monotone ? Math.max(lo, 0) : lo; };
// The tie rule (the owner, 2026-11-12: "your proposal seems fair", "Build it with no time limit"; changed with his approval on 2026-11-14). In a pool with two
// or more changes still standing, the higher one A (the pool's own order, bounds().v) and each other standing change B are tied when the best-case gap is below
// the bar of A's player (the 1% bar of the cut above) in both directions: A's upper end minus B's lower end, and B's upper end minus A's lower end. A change far
// above A in raw gain (A leads per coin, B gains much more) is no tie. The pool ends when every other standing change is tied with A: they go out as 'tied', each
// keeping the A it was tied with (`tiedTo`), and A is its pick (the pick check follows as for any pick). A tied change comes back into the race when its A goes
// out for any reason (the bar, the payback limit, beaten, tied with another) or is refuted by the pick check: releaseOut() below, the one place that does it.
// The gaps and the bar are in the unit of rankedOf() (the buyer's net, not per coin), like the bar cut; the error margins are inside the ends, so a wide range is
// no tie. A change of another player than A's never ties (a pool that mixes players, as the screen stage's, keeps going on it); no bar above 0 (or an end with no
// estimate) means no tie. The current setup takes no part.
function tieOf(list, { goal, mult, bars }) {
    const live = list.filter((c) => !c.out);
    if (live.length < 2) return;
    const A = live.reduce((a, c) => (bounds(c, goal, mult).v > bounds(a, goal, mult).v ? c : a));
    const bar = bars.get(A.player), hi = rawHi(A, goal, mult);
    if (!(bar > 0) || !Number.isFinite(hi)) return;
    const others = live.filter((c) => c !== A);
    const lo = rawLo(A, goal, mult);
    if (others.every((b) => b.player === A.player && hi - rawLo(b, goal, mult) < bar && rawHi(b, goal, mult) - lo < bar)) for (const b of others) { b.out = 'tied'; b.tiedTo = A; }
}
// The one place that brings a change back into the race without a failed pick check: its `out` is cleared. Used by eliminate() after every cut and by the race
// after the pick check refutes a leader. Returns the changes that came back.
//  - 'tied': it comes back when its A has gone out (any `out`) or been refuted.
//  - 'beaten' (the owner's pick, 2026-11-27: "Knocked-out changes come back": when a change leaves the race, under the bar, over the payback limit or beaten, the
//    changes only it had knocked out come back and are judged again on the current figures; the rule "every combination that only the winner had put out comes
//    back", of the failed pick check below, approved by the owner, 2026-11-14, applied to every exit): it keeps the changes that put it out (`beatenBy`, every one that beat it when it went out)
//    and comes back when all of them have left the race. While one of them still stands (or is set aside as tied: it has not left) it stays out, and the
//    current setup, which never leaves, keeps out what it beats. A change that comes back is judged again by eliminate() on the estimates as they stand, so
//    another change that beats it now puts it back out; its contention status is cleared, as in reopen().
// The chain is followed: a change that comes back stands again, so what it had put out itself stays out while it stands and comes back if it leaves in its turn, in
// the same round or a later one. The changes to bring back are picked before any is, so the order of the list decides nothing.
const hasLeft = (e) => e.refuted || (!!e.out && e.out !== 'tied');
function releaseOut(cands) {
    const back = cands.filter((c) => (c.out === 'tied' && c.tiedTo && (c.tiedTo.out || c.tiedTo.refuted)) || (c.out === 'beaten' && c.beatenBy?.every(hasLeft)));
    for (const c of back) { if (c.out === 'beaten') c.status = undefined; c.out = undefined; c.tiedTo = undefined; c.beatenBy = undefined; }
    return back;
}
// The rounds still needed to separate the top two standing changes (A, B: { mean, margin } in the unit above, `margin` the half width at `mult` errors) after
// `rounds` rounds of the race: both margins shrink as 1/sqrt(rounds), so the sum of the margins S falls under the gap D between the means after
// n more rounds when S * sqrt(rounds / (rounds + n)) < D, n > rounds * (S^2 / D^2 - 1). Returns the whole number of rounds (at least 1), or null when
// it cannot be told (no gap, no margins, or no rounds) or is above `cap` (the display says "more than 999").
function roundsToSeparate(a, b, rounds, cap = 999) {
    const S = a.margin + b.margin, D = Math.abs(a.mean - b.mean);
    if (!(S > 0) || !(D > 0) || !(rounds >= 1) || !Number.isFinite(S) || !Number.isFinite(D)) return null;
    if (S < D) return 1; // already apart: the elimination takes the lower one this round
    const n = Math.ceil(rounds * (S * S / (D * D) - 1));
    return n > cap ? null : Math.max(1, n);
}
// The pool nearest to ending, for the stage row: over the pools eliminate() returned, those with two or three changes standing (a lone one is its pick,
// four or more are far from it) each give the rounds to separate their top two (by the pool's own order); the smallest wins, a pool that cannot be told or is
// above the cap counts as infinitely far. Returns null when no pool qualifies, else { rounds: the whole number, or null for "more than 999" }.
function nearestSeparation(pools, { goal, mult, rounds, cap = 999 }) {
    let best = null;
    for (const p of pools) {
        if (p.changes.length < 2 || p.changes.length > 3) continue;
        const [a, b] = [...p.changes].sort((x, y) => bounds(y, goal, mult).v - bounds(x, goal, mult).v), ra = rankedOf(a.est, goal), rb = rankedOf(b.est, goal);
        const n = ra && rb ? roundsToSeparate({ mean: ra.q, margin: halfOf(ra, mult) }, { mean: rb.q, margin: halfOf(rb, mult) }, rounds, cap) : null;
        if (best === null || (n !== null && (best.rounds === null || n < best.rounds))) best = { rounds: n };
    }
    return best;
}
function cutOf(c, { goal, mult, bars, payLimit }) {
    const hi = rawHi(c, goal, mult);
    if (!Number.isFinite(hi)) return null; // no usable estimate yet: unbounded, never cut
    const bar = bars.get(c.player);
    if (bar > 0 && hi < bar) return 'bar';
    // Even its best case cannot pay back in time (the pick check's own definition, payback.mjs: an upper end of 0 or less is over the limit);
    // a free candidate is never cut here, and a goal without a limit (payLimit 0) cuts nothing.
    if (goal === 'profit' && c.cost.cost > 0 && (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.overPaybackLimit)(c.cost.cost, hi, payLimit)) return 'payback';
    return null;
}
// The party loses on this change (profit goal): even the best case of the party's shared gain is below 0. The accept rule (buyer.mjs acceptBoth) asks for a party
// gain that is no clear loss, so it can never be a pick, however much its buyer saves: the current setup beats it, and it beats no one. Without this cut such a
// change could lead its pool on the buyer's gain alone, be read to the pick check's last seed, fail there, and leave its place to the next one like it.
// A monotone lever (it can only help) is never cut here, as bounds() floors it at 0.
function partyLoses(c, { goal, mult }) {
    const e = c.est;
    return goal === 'profit' && !c.monotone && Number.isFinite(e?.gain) && Number.isFinite(e?.se) && e.gain + cutMult(mult, e.df) * e.se < 0;
}
function eliminate(cands, { goal, mult, byPlayer = false, bars = new Map(), payLimit = 0, order = [] }) {
    const groups = new Map();
    for (const c of cands) {
        if (c.refuted || c.timeOnly) continue;
        const key = poolKey(c, byPlayer);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const pools = [];
    for (const [key, list] of [...groups].sort(poolSorter(order))) {
        // A tied change whose A went out, and a beaten one whose beaters all left (or were refuted), come back before the cuts, and again after them while any falls,
        // so they are judged this round. The loop ends: a change put back out by the highest lower end returns only if that one leaves, and it leaves only to a
        // higher one. A beaten change beats no other change, but the current setup is judged against every one not cut by the bar or the payback limit (noChange).
        let standing, beatenBy;
        releaseOut(list);
        do {
            for (const c of list) if (!c.out) c.out = cutOf(c, { goal, mult, bars, payLimit }) ?? undefined;
            for (const c of list) if (!c.out && partyLoses(c, { goal, mult })) { c.out = 'beaten'; c.beatenBy = [CURRENT]; }
            standing = [CURRENT, ...list.filter((c) => c.out !== 'bar' && c.out !== 'payback' && !partyLoses(c, { goal, mult }))];
            const span = new Map(standing.map((c) => [c, spanOf(c, goal, mult)])), st = standing;
            beatenBy = (c) => st.some((e) => e !== c && span.get(e).lo > spanOf(c, goal, mult).hi);
            const racing = st.filter((e) => e.out !== 'beaten'), beaters = (c) => racing.filter((e) => e !== c && span.get(e).lo > spanOf(c, goal, mult).hi);
            for (const c of list) if (!c.out) { const by = beaters(c); if (by.length) { c.out = 'beaten'; c.beatenBy = by; } }
        } while (releaseOut(list).length);
        tieOf(list, { goal, mult, bars });
        pools.push({ key, player: byPlayer ? list[0].player : null, changes: list.filter((c) => !c.out), noChange: !beatenBy(CURRENT), size: list.length });
    }
    return pools;
}

// ---- A failed pick check (approved by the owner, 2026-11-14: "When a winner fails its check, every combination that only the winner had put out comes back, and
// the race goes on without it, until one passes or none is left." "Combinations cut for being worse than the current setup stay out." "Same rule for every
// stage") ----
// `failed` has just failed its pick check (in the race, or after its lock) and is refuted by the caller. Every change of its pool (poolKey) cut as 'beaten'
// or 'tied' has its cut lifted and the pool is judged again by eliminate() on the estimates as they stand, without `failed`: what only `failed` had put
// out stands again; what another change, or the current setup, still beats goes back out ('beaten'); a cut by the bar or the payback limit is never
// lifted. Recursive by itself: the next winner that fails brings back what only it had put out. A change that comes back has its contention status cleared
// (it is in contention until the next contention test says otherwise). `opts` are eliminate()'s, with the caller's own bars. Pure: estimates only, so a
// replay of the stored runs takes the same decision. Returns the changes that came back, in the pool's order.
function reopen(cands, failed, opts) {
    const key = poolKey(failed, opts.byPlayer);
    const pool = cands.filter((c) => c !== failed && !c.refuted && !c.timeOnly && poolKey(c, opts.byPlayer) === key);
    const lifted = pool.filter((c) => c.out === 'beaten' || c.out === 'tied');
    if (!lifted.length) return [];
    for (const c of lifted) { c.out = undefined; c.tiedTo = undefined; c.beatenBy = undefined; }
    eliminate(pool, opts);
    const back = lifted.filter((c) => !c.out);
    for (const c of back) c.status = undefined;
    return back;
}

// ---- Accept together (design: the private repo's docs/proposals/what-if-accept-together.md, approved 2026-11-14) ----
// The owner: "Maybe we should have a mode where all leading changes are tested together and then accepted together when the tool can't decide between
// them?" A race that picks one change per step ends with a set when, this round, (1) two or more changes stand (eliminate()'s pools, every pool together)
// and every one of them is a clear gain (`clear(c)`: a leader whose reading seeds pass the pick check, as the lock's own sure()); (2) changes of one slot
// (overlapping `groups`) are resolved at once: two levels of one item take the higher level, two items the larger estimate (rankedOf()'s mean, not per
// coin); (3) the search cannot decide: for every pair of one pool (the race compares changes only inside a pool: a free and a paid change never separate,
// so such a pair counts as undecided) the rounds the race still needs to separate them, in its own unit (per coin, bounds() at `mult` errors) and
// uncapped, are more than the `rounds` it has run; equal means never separate. A set whose member ids are in `failed` (its check failed in this race) is
// not offered again. `levelOf(c)` -> { item, level } or null: the item a change puts in its slot and its level.
// A trigger change counts as not clear (the owner's pick, 2026-11-14: "keep trigger changes out of sets"): its pick is refined before its check, which a set does not do.
// Pure: estimates and the caller's cached readings only, so a replay of the stored runs takes the same decision.
// Returns null (the race goes on as today) or { set: the changes in id order, slotLosers: the changes dropped by the slot rule }. A set of one is the slot
// rule leaving one change: it is that pool's pick, as a lone lock is.
const setKey = (list) => list.map((c) => c.id).sort().join(' + ');
const overlaps = (a, b) => a.groups?.some((g) => b.groups?.includes(g));
function slotWinner(a, b, { goal, levelOf = () => null }) {
    const la = levelOf(a), lb = levelOf(b);
    if (la && lb && la.item === lb.item && la.level !== lb.level) return la.level > lb.level ? a : b;
    const qa = rankedOf(a.est, goal)?.q ?? -Infinity, qb = rankedOf(b.est, goal)?.q ?? -Infinity;
    return qa !== qb ? (qa > qb ? a : b) : (a.id < b.id ? a : b);
}
function undecided(a, b, { goal, mult, rounds }) {
    if (poolKey(a, false) !== poolKey(b, false)) return true;
    const ba = bounds(a, goal, mult), bb = bounds(b, goal, mult);
    const A = { mean: ba.v, margin: (ba.hi - ba.lo) / 2 }, B = { mean: bb.v, margin: (bb.hi - bb.lo) / 2 };
    if (A.mean === B.mean) return true;
    const n = roundsToSeparate(A, B, rounds, Infinity);
    return n !== null && n > rounds;
}
function togetherOf(pools, { goal, mult, rounds, clear, levelOf, failed = new Set() }) {
    const standing = pools.flatMap((p) => p.changes);
    if (standing.length < 2 || !standing.every((c) => c.kind !== 'trigger' && clear(c))) return null; // a trigger change is never in a set (the owner, 2026-11-14): while one stands, the race goes on as today
    let set = [...standing].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const slotLosers = [];
    for (let again = true; again;) {
        again = false;
        for (let i = 0; i < set.length && !again; i++) for (let j = i + 1; j < set.length && !again; j++) {
            if (!overlaps(set[i], set[j])) continue;
            const loser = slotWinner(set[i], set[j], { goal, levelOf }) === set[i] ? set[j] : set[i];
            slotLosers.push(loser); set = set.filter((c) => c !== loser); again = true;
        }
    }
    if (set.length >= 2) {
        for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) if (!undecided(set[i], set[j], { goal, mult, rounds })) return null;
        if (failed.has(setKey(set))) return null;
    }
    return { set, slotLosers };
}

// The groups when a set does not fit the budgets (design section 4). Budgets are per player: for each player whose members do not all fit what he has
// left (`left(player)`), his maximal fitting subsets; with two or more players short, the products of each one's; the other players' members join every
// group. A group dominated by another (summed gain no higher and cost no lower, `gainOf(c)` the estimate's mean) falls out; the rest are ranked by summed
// gain (the owner's same-slot rule carried over: the larger total gain) and cut at `max` (4). Returns [] when every member fits (no groups needed), else the
// groups, each a list of members; one group left wins without a race.
function budgetGroups(set, { left, gainOf, max = 4 }) {
    const cost = _budgets_mjs__WEBPACK_IMPORTED_MODULE_1__.spendOf, sum = (g, f) => g.reduce((a, c) => a + f(c), 0);
    const byPlayer = new Map();
    for (const c of set) { if (!byPlayer.has(c.player)) byPlayer.set(c.player, []); byPlayer.get(c.player).push(c); }
    const options = [];
    let short = false;
    for (const [p, mine] of byPlayer) {
        if (sum(mine, cost) <= left(p)) { options.push([mine]); continue; }
        short = true;
        const fits = [];
        for (let mask = 1; mask < 1 << mine.length; mask++) { const s = mine.filter((_, i) => mask & (1 << i)); if (sum(s, cost) <= left(p)) fits.push(s); }
        const maximal = fits.filter((s) => !fits.some((t) => t.length > s.length && s.every((c) => t.includes(c))));
        options.push(maximal.length ? maximal : [[]]);
    }
    if (!short) return [];
    let groups = [[]];
    for (const opts of options) groups = groups.flatMap((g) => opts.map((o) => [...g, ...o]));
    groups = groups.filter((g) => g.length);
    const g = (x) => sum(x, gainOf), k = (x) => sum(x, cost);
    const kept = groups.filter((x) => !groups.some((y) => y !== x && g(y) >= g(x) && k(y) <= k(x) && (g(y) > g(x) || k(y) < k(x))));
    return kept.sort((a, b) => g(b) - g(a) || k(a) - k(b)).slice(0, max);
}

// ---- Why a change went out (result.changes; the owner, 2026-12-12: "the search saves each change's last figure and its reason") ----
// stampOut keeps, on each change that is out, the round and stage it went out in and what it was measured against (`outAt`: the player's bar for 'bar', the
// payback limit for 'payback'; who beat it or what it is tied to is read live from beatenBy / tiedTo), the first time it is seen out; a change no longer out
// loses it, so one that comes back carries no reason. Run after every eliminate() of a round.
function stampOut(cands, { round, stage, bars = new Map(), payLimit = 0 }) {
    for (const c of cands) {
        if (!c.out) { delete c.outAt; continue; }
        if (c.outAt && c.outAt.out === c.out) continue;
        c.outAt = { out: c.out, round, stage, ...(c.out === 'bar' ? { bar: bars.get(c.player) ?? null } : {}), ...(c.out === 'payback' ? { payLimit } : {}) };
    }
}
// The one saved entry of a change: its latest figure (the party gain per user `party` and, on the profit goal, the buyer's net `buyer`, each { v, pm } with pm
// the 99 % half-width: Student's t at the estimate's own df times its error, df and netDf from diffStat (buyer.mjs; seeds - 1 when an estimate has none); null under 2 seeds), the payback (cost / buyer's net, { v, lo: the best case from the high end,
// hi: from the low end, null when it never pays back }), its seeds, its state (refuted, out, leader (`leaders`), paused, contending) and, when out, `why`.
const idOf = (e) => (e === CURRENT ? 'current' : e.id);
function changeEntry(c, { goal, n, coverage = 0.99, leaders = null }) {
    const e = c.est, k = e?.seeds?.length ?? c.k ?? 0;
    const fig = (v, se, df) => (Number.isFinite(v) ? { v, pm: k >= 2 && Number.isFinite(se) ? tMult(coverage, Number.isFinite(df) ? df : k - 1) * se : null } : null);
    const party = e ? fig(e.gain / n, e.se / n, e.df) : null, buyer = goal === 'profit' && e ? fig(e.net, e.netSe, e.netDf) : null;
    const cost = c.cost.cost, q = buyer ?? party;
    const payback = cost > 0 && q && q.v > 0 ? { v: cost / q.v, lo: q.pm !== null ? cost / (q.v + q.pm) : null, hi: q.pm !== null && q.v - q.pm > 0 ? cost / (q.v - q.pm) : null } : null;
    const state = c.refuted ? 'refuted' : c.out ? 'out' : leaders?.has(c) ? 'leader' : c.status === 'paused' ? 'paused' : 'contending';
    const by = c.out === 'beaten' ? c.beatenBy?.map(idOf) : c.out === 'tied' && c.tiedTo ? [idOf(c.tiedTo)] : null;
    const why = c.out ? { ...(c.outAt ?? { out: c.out }), ...(by ? { by } : {}) } : null;
    return { id: c.id, desc: c.desc, player: c.player ?? null, kind: c.kind ?? null, cost, seeds: k, party, buyer, payback, state, why };
}


/***/ }),

/***/ "./tools/whatif/runkey.mjs":
/*!*********************************!*\
  !*** ./tools/whatif/runkey.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   keyOptionsOf: () => (/* binding */ keyOptionsOf),
/* harmony export */   runKey: () => (/* binding */ runKey),
/* harmony export */   runOptions: () => (/* binding */ runOptions)
/* harmony export */ });
/* harmony import */ var _src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/applyOps.mjs */ "./src/whatif/applyOps.mjs");
/* harmony import */ var _src_combatsimulator_rulesSetting_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/combatsimulator/rulesSetting.mjs */ "./src/combatsimulator/rulesSetting.mjs");
// The run key: the name a run is stored under (runs.jsonl, `key` + `#` + seed), one function for every reader. The search (core.mjs) and the
// places look (look.mjs) both key their runs here, so a look of a place's result finds the runs of that search's confirmation in its run store.
// Pure: no fs, no process (core.mjs imports it). Code doc: docs/codebase/whatif-runner.md, section "Places".



// The options a run is made with, in the key's own order (comdrop, comexp, tier, zone, prices): a run process reads them as they are. MooPass is
// among them only when it is on, so every run stored without it keeps its key. So are cowbells (the page's setting: a loose Cowbell counts as Coin): a stored run keeps its profit and not
// its drops, so a run with them on must never match one with them off.
const runOptions = ({ comdrop, comexp, moopass, tier, zone, cowbells }, prices) => ({ comdrop, comexp, tier, zone, prices, ...(moopass ? { moopass: true } : {}), ...(cowbells === true ? { cowbells: true } : {}) });

// The options inside the key: the prices file relative to the checkout (so runs cached in one worktree match in another), the version
// of the combat rules and game data (a run from before a patch never matches one after it), the version of the simulation's own code (simversion.cjs: a run
// never matches one of another version; null, a synthetic run, whose figures come from its scenario, has none), and the rules set when it is test (a test-rules
// run never matches a live one, also while both sets are the same: the next test patch makes them differ).
function keyOptionsOf(options, pricesKey, rules, simVersion) {
    if (simVersion === undefined) throw new Error('run key: the version of the simulation is missing (simversion.cjs; null for a synthetic run)');
    return { ...options, prices: pricesKey, rulesVersion: _src_combatsimulator_rulesSetting_mjs__WEBPACK_IMPORTED_MODULE_1__.RULES_VERSION, ...(simVersion === null ? {} : { simVersion }), ...(rules === 'test' ? { rules: 'test' } : {}) };
}

// The key of the party `setups` with `ops` applied, under `keyOptions`; `hash` is the sha1 hex of a text.
const runKey = (hash, setups, ops, keyOptions) => hash(JSON.stringify({ s: (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups, ops), o: keyOptions })).slice(0, 16);


/***/ }),

/***/ "./tools/whatif/stylefit.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/stylefit.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   abilityMisfit: () => (/* binding */ abilityMisfit),
/* harmony export */   boundsOf: () => (/* binding */ boundsOf),
/* harmony export */   dealsOf: () => (/* binding */ dealsOf),
/* harmony export */   isTankBuff: () => (/* binding */ isTankBuff),
/* harmony export */   misfit: () => (/* binding */ misfit),
/* harmony export */   playerFit: () => (/* binding */ playerFit)
/* harmony export */ });
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _drinkfill_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./drinkfill.mjs */ "./tools/whatif/drinkfill.mjs");
// Style fit of the what-if search: one place decides whether a piece of gear fits the player (`misfit`) and one whether an
// ability does (`abilityMisfit`); every candidate builder asks them, and what they drop is listed as left out. Gear or
// abilities of another style are never candidates, however good their other stats (Owner: "The other stats are too
// important"; "the what-if shouldn't even be TRYING to equip gear, abilities, coffees, etc., that don't match the player's
// combat style and element"). Everything is read from the game's own data; no item or ability is named here.
//
// Gear. What binds a piece (anything else is neutral and stays a candidate, unless a penalty rule below drops it):
//   - a POSITIVE base value of an offensive style stat: stab|slash|smash|melee, ranged or magic + Accuracy|Damage|Experience
//     (stab, slash, smash and melee all count as melee). Negative values (every melee and ranged piece carries a negative
//     magicAccuracy) and Evasion, Resistance, armor and the like say nothing about style.
//   - a POSITIVE base value of fire|water|nature + Amplify|Penetration binds it to that element.
//   - a weapon also binds to its own style (combatStats.combatStyleHrids[0]) and its element (combatStats.damageType).
// A piece fails the player when it is bound to styles that do not include his, or to elements that do not include his
// (only a mage has an element; a player with no element is never failed by an element binding, so a ranged piece with
// water amplify stays for a ranged player, and a style-free piece with an element amplify stays for melee and ranged),
// or by one of the two penalty rules:
//   P. a NEGATIVE value of his own style's Accuracy or Damage (melee: stab, slash, smash or melee), or, for a mage, of his
//      element's Amplify or Penetration (plate and bucklers for a mage: their magicAccuracy penalty);
//   F. for a ranged player, a piece whose level requirements name only Defense, with a negative magicAccuracy and no
//      positive stat of his style (the melee plate family, which carries no ranged penalty).
//
// Abilities. An ability fails the player by one of:
//   D. a damage effect whose combat style is not his (stab, slash, smash are melee); for a mage also one whose damage type is
//      not his element; for a melee player also one of another melee kind than his weapon's (a sword user is never offered
//      a stab or smash ability). An ability with no damage effect (heals, auras, buffs) is never failed by D.
//   B. a self buff with no damage effect, every boost of which helps only damage the player never deals. What a boost type
//      helps: `physical_amplify` physical damage, `<element>_amplify` that element's damage, `attack_speed` auto attacks
//      (a mage never auto attacks: the owner's 2026-11-10 ruling, the same one drinkfill.mjs rule b reads); any other boost
//      helps everyone. What the player deals: his weapon's damage type, the damage type of every ability D keeps for him,
//      and auto attacks unless he is a mage. So a mage drops a physical amplify or attack speed buff, a melee player an
//      elemental amplify buff, and a ranged player keeps it (his style's abilities deal elemental damage).
//   H. a heal (a heal effect and no damage effect), for a player who is not a mage (the owner's pick, 2026-11-17: "Drop both").
//   T. a tank buff (a self buff with no damage effect, every boost of which is threat, thorns, retaliation, evasion or
//      expose: Provoke's, on the enemies that attack the caster, as strong as his own resistances), for a
//      player who holds none now (`fit.tank`: the owner's "for a damage dealer", read as holding no tank buff; inferred, the
//      same pick). A buff with another boost (armor, resistances) is no tank buff here.
//
// The player's style is the one the engine reads from his weapon (drinkfill.mjs combatStyleOf), `kind` its raw style
// (stab|slash|smash|ranged|magic); his element is his weapon's damageType when he is a mage, else null. Pure functions.
 // the ability map of the set the rules setting picks

const abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_0__.gameMap)('abilityDetailMap');

const STYLE_STAT = /^(stab|slash|smash|melee|ranged|magic)(Accuracy|Damage|Experience)$/;
const ELEMENT_STAT = /^(fire|water|nature)(Amplify|Penetration)$/;
const MELEE = new Set(['stab', 'slash', 'smash', 'melee']);
const short = (h) => String(h).split('/').pop();
const group = (s) => (MELEE.has(s) ? 'melee' : s);

// { styles: ['melee'|'ranged'|'magic'], elements: ['fire'|'water'|'nature'] } the piece is bound to; empty = neutral.
function boundsOf(item) {
    const cs = item?.equipmentDetail?.combatStats || {}, styles = new Set(), elements = new Set();
    for (const [k, v] of Object.entries(cs)) {
        if (!(v > 0)) continue;
        let m = STYLE_STAT.exec(k);
        if (m) { styles.add(group(m[1])); continue; }
        m = ELEMENT_STAT.exec(k);
        if (m) elements.add(m[1]);
    }
    const style = cs.combatStyleHrids?.[0];
    if (style) styles.add(group(short(style)));
    const dmg = cs.damageType && short(cs.damageType);
    if (dmg && dmg !== 'physical') elements.add(dmg);
    return { styles: [...styles].sort(), elements: [...elements].sort() };
}

// The player's { style, element, kind, tank } from his setup (tank: he holds a tank buff now, rule T).
function playerFit(setup, items) {
    const tank = (setup?.abilities || []).some((a) => a?.abilityHrid && isTankBuff(abilityDetailMap[a.abilityHrid]));
    const kind = (0,_drinkfill_mjs__WEBPACK_IMPORTED_MODULE_1__.weaponStyleOf)(setup, items), style = group(kind);
    let element = null;
    if (style === 'magic') {
        for (const slot of ['main_hand', 'two_hand']) {
            const e = setup.player?.equipment?.find((x) => x.itemLocationHrid === '/item_locations/' + slot);
            const d = e && items[e.itemHrid]?.equipmentDetail?.combatStats?.damageType;
            if (d && short(d) !== 'physical') { element = short(d); break; }
        }
    }
    return { style, element, kind, tank };
}

// Rule P: the negative stats of the player's own style (and, for a mage, of his element) the piece carries.
function penaltiesOf(cs, fit) {
    const own = (k) => { const m = /^(stab|slash|smash|melee|ranged|magic)(Accuracy|Damage)$/.exec(k); return m && group(m[1]) === fit.style; };
    const elem = (k) => { const m = ELEMENT_STAT.exec(k); return m && fit.style === 'magic' && m[1] === fit.element; };
    return Object.entries(cs).filter(([k, v]) => v < 0 && (own(k) || elem(k))).map(([k]) => k).sort();
}
// Rule F: a Defense-only piece with a magic penalty and nothing for a ranged player.
function defenseOnlyFor(item, fit) {
    if (fit.style !== 'ranged') return false;
    const req = item?.equipmentDetail?.levelRequirements || [], cs = item?.equipmentDetail?.combatStats || {};
    return req.length > 0 && req.every((r) => short(r.skillHrid) === 'defense') && cs.magicAccuracy < 0 && !Object.entries(cs).some(([k, v]) => v > 0 && /^ranged(Accuracy|Damage|Experience)$/.test(k));
}

// null when the piece fits (or is neutral); else why it is kept out: its bounds { styles, elements }, plus `penalty` (rule P:
// the stats) or `defenseOnly: true` (rule F) when that is what drops it.
function misfit(item, fit) {
    const b = boundsOf(item);
    const styleOK = !b.styles.length || b.styles.includes(fit.style);
    const elemOK = !b.elements.length || fit.element == null || b.elements.includes(fit.element);
    if (!styleOK || !elemOK) return b;
    const penalty = penaltiesOf(item?.equipmentDetail?.combatStats || {}, fit);
    if (penalty.length) return { ...b, penalty };
    if (defenseOnlyFor(item, fit)) return { ...b, defenseOnly: true };
    return null;
}

// ---- Abilities ----
const damageEffects = (det) => (det?.abilityEffects || []).filter((e) => short(e.effectType) === 'damage');
// Rule D on one ability: null, or { styles, elements } of the damage effects that do not fit.
function damageMisfit(det, fit) {
    const bad = damageEffects(det).filter((e) => {
        const kind = short(e.combatStyleHrid), dmg = short(e.damageType);
        if (group(kind) !== fit.style) return true;
        if (fit.style === 'magic' && fit.element != null && dmg !== fit.element) return true;
        return fit.style === 'melee' && MELEE.has(fit.kind) && fit.kind !== 'melee' && kind !== fit.kind;
    });
    if (!bad.length) return null;
    return { styles: [...new Set(bad.map((e) => short(e.combatStyleHrid)))].sort(), elements: [...new Set(bad.map((e) => short(e.damageType)).filter((d) => d && d !== 'physical'))].sort() };
}
// What a boost type helps: a damage kind ('physical', an element, 'auto' for auto attacks), or null for everyone.
function helps(typeHrid) {
    const t = short(typeHrid);
    if (t === 'physical_amplify') return 'physical';
    if (t === 'attack_speed') return 'auto';
    const m = /^(fire|water|nature)_amplify$/.exec(t);
    return m ? m[1] : null;
}
// The damage kinds the player deals (see the header, rule B). Cached per fit.
const dealsCache = new Map();
function dealsOf(fit) {
    const key = `${fit.style}|${fit.element}|${fit.kind}`;
    let d = dealsCache.get(key);
    if (!d) {
        d = new Set(fit.style === 'magic' ? [] : ['auto', 'physical']);
        if (fit.style === 'magic' && fit.element) d.add(fit.element);
        for (const det of Object.values(abilityDetailMap)) if (!damageMisfit(det, fit)) for (const e of damageEffects(det)) d.add(short(e.damageType));
        dealsCache.set(key, d);
    }
    return d;
}
// Rule B on one ability: null, or { buffs: [boost types] } when it is a self buff that helps nothing the player deals.
function buffMisfit(det, fit) {
    const effects = det?.abilityEffects || [];
    if (!effects.length || damageEffects(det).length || !effects.every((e) => e.targetType === 'self' && short(e.effectType) === 'buff')) return null;
    const boosts = effects.flatMap((e) => e.buffs || []);
    if (!boosts.length) return null;
    const deals = dealsOf(fit);
    if (!boosts.every((b) => { const h = helps(b.typeHrid); return h != null && !deals.has(h); })) return null;
    return { styles: [], elements: [], buffs: [...new Set(boosts.map((b) => short(b.typeHrid)))].sort() };
}

// Rule H on one ability: null, or { heal: true } when it heals, deals no damage and the player is not a mage.
function healMisfit(det, fit) {
    if (fit.style === 'magic' || damageEffects(det).length || !(det?.abilityEffects || []).some((e) => short(e.effectType) === 'heal')) return null;
    return { styles: [], elements: [], heal: true };
}
// Whether an ability is a tank buff (rule T): a self buff with no damage effect, every boost of which is threat, thorns, retaliation, evasion or expose.
const TANK_BOOST = /^(threat|retaliation|evasion|expose|[a-z]+_thorns)$/;
function tankBoosts(det) {
    const effects = det?.abilityEffects || [];
    if (!effects.length || damageEffects(det).length || !effects.every((e) => e.targetType === 'self' && short(e.effectType) === 'buff')) return null;
    const boosts = effects.flatMap((e) => e.buffs || []).map((b) => short(b.typeHrid));
    return boosts.length && boosts.every((b) => TANK_BOOST.test(b)) ? [...new Set(boosts)].sort() : null;
}
const isTankBuff = (det) => tankBoosts(det) != null;
// Rule T on one ability: null, or { tank: [boost types] } when it is a tank buff and the player holds none now.
function tankMisfit(det, fit) {
    const boosts = !fit.tank && tankBoosts(det);
    return boosts ? { styles: [], elements: [], tank: boosts } : null;
}

// null when the ability fits the player; else why it is kept out: { styles, elements } of its damage (rule D), or
// { styles: [], elements: [] } with `buffs` (rule B), `heal: true` (rule H) or `tank` (rule T). `ability` is an ability hrid or its detail.
function abilityMisfit(ability, fit) {
    const det = typeof ability === 'string' ? abilityDetailMap[ability] : ability;
    if (!det) return null;
    return damageMisfit(det, fit) || buffMisfit(det, fit) || healMisfit(det, fit) || tankMisfit(det, fit);
}


/***/ }),

/***/ "./tools/whatif/sure.mjs":
/*!*******************************!*\
  !*** ./tools/whatif/sure.mjs ***!
  \*******************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   LEFT_OUT_ENDINGS: () => (/* binding */ LEFT_OUT_ENDINGS),
/* harmony export */   MIN_GAIN_PCT: () => (/* reexport safe */ _src_whatif_minGain_mjs__WEBPACK_IMPORTED_MODULE_1__.MIN_GAIN_PCT),
/* harmony export */   SURE_BLOCK: () => (/* binding */ SURE_BLOCK),
/* harmony export */   SURE_MAX: () => (/* binding */ SURE_MAX),
/* harmony export */   checkPick: () => (/* binding */ checkPick),
/* harmony export */   checkSet: () => (/* binding */ checkSet),
/* harmony export */   confirmFillings: () => (/* binding */ confirmFillings),
/* harmony export */   deciding: () => (/* binding */ deciding),
/* harmony export */   firstConfirmed: () => (/* binding */ firstConfirmed),
/* harmony export */   rangeOf: () => (/* binding */ rangeOf),
/* harmony export */   verdict: () => (/* binding */ verdict)
/* harmony export */ });
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _src_whatif_minGain_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/whatif/minGain.mjs */ "./src/whatif/minGain.mjs");
// The pick check of the greedy chain (his go 2026-11-11: "Confirm the run, reduce the noise, don't recommend what you can't ensure
// enough"). Pure decisions, no runs: optimize.mjs supplies `measure(k)`, the reading of k fresh seeds per arm.
//
// A reading: { accepted, gain, se, buyerNet?, buyerNetSe?, floor? } (accepted = the search's own accept rule on that measurement:
// acceptBoth on the profit goal, the party test on another). The deciding figure is the buyer's net on the profit goal, the party gain
// on another; `floor` is the smallest gain worth showing in that figure's unit (MIN_GAIN_PCT of the buyer's own profit per day on the
// profit goal, of the party figure on another: core.mjs freshRead), 0 when absent. "The range" is the deciding figure plus and minus z errors.
// The check has four endings (his "approved", 2026-11-15: a check that cannot tell is not a refutation):
//   'pass'   confirmed: accepted (acceptBoth on both figures; the party test on another goal);
//   'loss'   a loss: the whole range is below 0;
//   'small'  too small to matter: the whole range is under the floor;
//   'unsure' too small to tell: none of the three at `max` seeds.
// While none of them holds ('more': the range still reaches the floor and the change is not confirmed) the check takes another block of seeds.
// Only 'pass' accepts a change; each of the other three leaves it out.



const SURE_BLOCK = 16, SURE_MAX = 64;
// The default smallest gain worth showing, in % of the buyer's own profit per day (the search's --min-gain-pct, the window's field): src/whatif/minGain.mjs.

// The endings a check that left a change out can have (checkPick's `ending`, the result's and the progress record's `ending`); 'slow' is a
// confirmed change that pays back past the payback limit: refused in the race or after it, it goes to result.overPayback (core.mjs refusePick), never to
// result.notConfirmed, and is not a left-out ending of the check.
const LEFT_OUT_ENDINGS = ['loss', 'small', 'unsure'];

const deciding = (reading, goal) => (goal === 'profit' ? { v: reading.buyerNet, se: reading.buyerNetSe } : { v: reading.gain, se: reading.se });

// 'pass', 'loss', 'small', 'unsure', or 'more' (none of them yet: another block of seeds).
function verdict(reading, k, { z, goal, max = SURE_MAX }) {
    if (reading.accepted) return 'pass';
    const { v, se } = deciding(reading, goal), top = v + z * (se > 0 ? se : 0);
    if (top < 0) return 'loss';
    if (top < (reading.floor > 0 ? reading.floor : 0)) return 'small';
    return k < max ? 'more' : 'unsure';
}

// The range a check's ending is shown with, in the unit the window shows it (the buyer's gain per day on the profit goal, the gain per user
// on another, `n` players): { low, high, floor }. One function for the result, the progress record and the log.
function rangeOf(reading, { z, goal, n = 1 }) {
    const { v, se } = deciding(reading, goal), per = goal === 'profit' ? 1 : n, e = z * (se > 0 ? se : 0);
    return { low: (v - e) / per, high: (v + e) / per, floor: (reading.floor > 0 ? reading.floor : 0) / per };
}

// Measures at `block` seeds, then more while the verdict says so. Returns { passed, fresh, ending } or null when `measure` returns null
// (a stop or the time limit ended its runs); `ending` is 'pass', one of LEFT_OUT_ENDINGS, or 'slow'. `maxPayback` (days, 0 or none = no limit) with the pick's `cost`: a pick whose fresh
// reading pays back in more than that many days (cost over the fresh buyer's gain) fails like any other (overPaybackLimit).
async function checkPick(measure, { z, goal, block = SURE_BLOCK, max = SURE_MAX, cost, maxPayback }) {
    for (let k = block; ; k += block) {
        const fresh = await measure(k);
        if (fresh === null) return null;
        const v = verdict(fresh, k, { z, goal, max });
        if (v === 'more') continue;
        const ending = v === 'pass' && (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.overPaybackLimit)(cost, fresh.buyerNet, maxPayback) ? 'slow' : v;
        return { passed: ending === 'pass', fresh, ending };
    }
}

// The choice among ranked candidates: `ok` is the accepted, affordable candidates in rank order; each is checked in turn (`check(c)`
// returns { passed, fresh, ending } or null, and may add `cand` when what is checked is a refined version of `c`, the one that is shown and
// joins) until one passes. `onFail({ cand, orig, fresh, ending })` is called at once for each pick its check left out. Returns { best, orig, fresh,
// failed: [{ cand, orig, fresh, ending }] }, best null when none passed, or null when a check was stopped.
async function firstConfirmed(ok, check, onFail) {
    const failed = [];
    for (const orig of ok) {
        const r = await check(orig);
        if (r === null) return null;
        const cand = r.cand ?? orig;
        if (r.passed) return { best: cand, orig, fresh: r.fresh, failed };
        failed.push({ cand, orig, fresh: r.fresh, ending: r.ending });
        onFail?.({ cand, orig, fresh: r.fresh, ending: r.ending });
    }
    return { best: null, orig: null, fresh: null, failed };
}

// Foods and drinks (one stage): each player's chosen filling is confirmed like a step's pick, in party order, each alone against
// the original setup (`baseOps`, the stage's start), never against the earlier players' confirmed fillings. `pool` is the stage's
// pool in rank order; a player's candidates are his accepted ones. `check(baseOps, c)` is the pick check ({ passed, fresh } or null
// on a stop). A filling its check left out is passed to `onFail({ cand, fresh, ending })` and the player's next best is tried; none left leaves
// him unchanged (no entry in `chosen`). `asIs(c)` is true for a pick the user took with "Accept current winner": it joins with no check
// and no fresh reading (`fresh[player]` is null), as it is.
// Returns { baseOps, chosen: { <player>: cand }, fresh: { <player>: reading } }, or null when a check was stopped; its baseOps is
// the given baseOps extended with every chosen filling's ops, which the rest of the search is measured on.
async function confirmFillings(players, pool, baseOps, check, onFail, isOk = (c) => c.est.accepted, asIs = () => false) {
    const chosen = {}, fresh = {};
    let ops = baseOps;
    for (const p of players) {
        const mine = pool.filter((c) => c.player === p && isOk(c));
        if (!mine.length) continue;
        // A pick the user accepted as it is (`asIs(c)`, the first of his candidates) joins with no check and no fresh reading.
        if (asIs(mine[0])) { chosen[p] = mine[0]; ops = [...ops, ...mine[0].ops]; continue; }
        const picked = await firstConfirmed(mine, (c) => check(baseOps, c), onFail);
        if (picked === null) return null;
        if (!picked.best) continue;
        chosen[p] = picked.best; fresh[p] = picked.fresh;
        ops = [...ops, ...picked.best.ops];
    }
    return { baseOps: ops, chosen, fresh };
}

// The check of a set accepted together (design section 3): the set against the base as one change, by checkPick on the confirm seeds, then each
// member left out once on the same seeds. `measure(variant, against, k)` is the reading of base + every `variant` member's ops against base + every
// `against` member's ops on k fresh seeds per arm (`against` empty: against the base), its accept rule per buyer (each player who buys a member in
// variant and not in against: acceptBoth at z and the payback limit on his own cost), its deciding figure the weakest buyer's; null on a stop.
// m's marginal is the set against "set minus m", paired on the same seeds, under the same verdict at the set's seeds; a member whose marginal fails
// leaves the set (it is not refuted). One leaving: the reduced set is "set minus m", whose runs the leave-out already made, checked from them (no new
// run). Two or more leaving: the reduced set gets one more checkPick. Returns { passed, ending, set, fresh, marginals: Map member -> reading, left: [members] }
// (`ending`: the set's check's; when every member left, the last member's marginal's),
// or null on a stop. A set that fails refutes no one (the caller keeps it by setKey so it is not offered again in the race).
async function checkSet(members, measure, { z, goal, block = SURE_BLOCK, max = SURE_MAX }) {
    const whole = await checkPick((k) => measure(members, [], k), { z, goal, block, max, cost: 0, maxPayback: 0 });
    if (whole === null) return null;
    if (!whole.passed) return { passed: false, ending: whole.ending, set: members, fresh: whole.fresh, marginals: new Map(), left: [] };
    const k = whole.fresh.seeds, marginals = new Map(), left = [];
    for (const m of members) {
        const r = await measure(members, members.filter((x) => x !== m), k);
        if (r === null) return null;
        marginals.set(m, r);
        if (verdict(r, k, { z, goal, max: k }) !== 'pass') left.push(m);
    }
    if (!left.length) return { passed: true, ending: 'pass', set: members, fresh: whole.fresh, marginals, left };
    const rest = members.filter((m) => !left.includes(m));
    if (!rest.length) return { passed: false, ending: verdict(marginals.get(members[members.length - 1]), k, { z, goal, max: k }), set: members, fresh: whole.fresh, marginals, left };
    const again = left.length === 1
        ? await checkPick((kk) => measure(rest, [], kk), { z, goal, block: k, max: k, cost: 0, maxPayback: 0 })
        : await checkPick((kk) => measure(rest, [], kk), { z, goal, block, max, cost: 0, maxPayback: 0 });
    if (again === null) return null;
    return { passed: again.passed, ending: again.ending, set: rest, fresh: again.fresh, marginals, left };
}


/***/ }),

/***/ "./tools/whatif/zone-arg.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/zone-arg.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   COMBAT_ZONES: () => (/* binding */ COMBAT_ZONES),
/* harmony export */   zoneOf: () => (/* binding */ zoneOf)
/* harmony export */ });
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
// The --zone flag, checked against the game's combat zones (actionDetailMap: every action of the combat type, dungeons included).
// Git Bash rewrites an argument that starts with "/" into a Windows path ("/actions/combat/fly" -> "C:/Program Files/Git/actions/combat/fly"),
// so a value that holds "/actions/" after such a prefix is turned back into the zone it names. Anything else is an unknown zone, said
// plainly, instead of a TypeError deep in the engine (src/combatsimulator/zone.js).
 // the set the rules setting picks

const actionDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_0__.gameMap)('actionDetailMap');

const COMBAT_ZONES = new Set(Object.values(actionDetailMap).filter((a) => a.type === '/action_types/combat').map((a) => a.hrid));

// value -> the zone hrid it names, from `known` (a Set of hrids). Throws "unknown zone <value>" when it names none.
function zoneOf(value, known = COMBAT_ZONES) {
    const v = String(value);
    if (known.has(v)) return v;
    const slashed = v.replace(/\\/g, '/'), at = slashed.indexOf('/actions/');
    if (at > 0 && known.has(slashed.slice(at))) return slashed.slice(at);
    const hint = at > 0 || /^[A-Za-z]:/.test(v) ? ' (Git Bash turns an argument starting with "/" into a Windows path: set MSYS_NO_PATHCONV=1)' : '';
    throw new Error(`unknown zone ${v}${hint}`);
}


/***/ }),

/***/ "./tools/whatif/levelExperienceTable.json":
/*!************************************************!*\
  !*** ./tools/whatif/levelExperienceTable.json ***!
  \************************************************/
/***/ ((module) => {

module.exports = /*#__PURE__*/JSON.parse('{"source":"the game client (main chunk, its in-game experience table text), captured 2026-11-07; table[i-1] is the total experience to reach level i","table":[0,33,76,132,202,286,386,503,637,791,964,1159,1377,1620,1891,2192,2525,2893,3300,3750,4247,4795,5400,6068,6805,7618,8517,9508,10604,11814,13151,14629,16262,18068,20064,22271,24712,27411,30396,33697,37346,41381,45842,50773,56222,62243,68895,76242,84355,93311,103195,114100,126127,139390,154009,170118,187863,207403,228914,252584,278623,307256,338731,373318,411311,453030,498824,549074,604193,664632,730881,803472,882985,970050,1065351,1169633,1283701,1408433,1544780,1693774,1856536,2034279,2228321,2440088,2671127,2923113,3197861,3497335,3823663,4179145,4566274,4987741,5446463,5945587,6488521,7078945,7720834,8418485,9176537,10000000,11404976,12904567,14514400,16242080,18095702,20083886,22215808,24501230,26950540,29574787,32385721,35395838,38618420,42067584,45758332,49706603,53929328,58444489,63271179,68429670,73941479,79829440,86117783,92832214,100000000,114406130,130118394,147319656,166147618,186752428,209297771,233962072,260939787,290442814,322702028,357968938,396517495,438646053,484679494,534971538,589907252,649905763,715423218,786955977,865044093,950275074,1043287971,1144777804,1255500373,1376277458,1508002470,1651646566,1808265285,1979005730,2165114358,2367945418,2588970089,2829786381,3092129857,3377885250,3689099031,4027993033,4396979184,4798675471,5235923207,5711805728,6229668624,6793141628,7406162301,8073001662,8798291902,9587056372,10444742007,11377254401,12390995728,13492905745,14690506120,15991948361,17406065609,18942428633,20611406335,22424231139,24393069640,26531098945,28852589138,31372992363,34109039054,37078841860,40302007875,43799759843,47595067021,51712786465,56179815564,61025256696,66280594953,71979889960,78159982881,84860719814,92125192822,100000000000]}');

/***/ })

}]);
//# sourceMappingURL=src_whatif_pageApi_mjs.c5c2df5d.js.map