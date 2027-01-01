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
/* harmony export */   mergeRuns: () => (/* binding */ mergeRuns),
/* harmony export */   openWhatIfDb: () => (/* binding */ openWhatIfDb)
/* harmony export */ });
// The core's store seam in the page: IndexedDB (database `mwi-whatif`), one search's records under its search id.
//   runs  the run records, the same record the Node store appends to runs.jsonl, keyed [search, record.key + '#' + record.seed] (the core's own run id);
//         two records of one id are the same run at two lengths: the longer one is kept, with the checkpoints of both (mergeRuns; the core's cache does the same)
//   aux   the small cache files of the Node store (need.json, probe.json, presses.json, progress.json), keyed [search, name]
// put / putAll / writeAux resolve once their transaction has committed. load() streams the search's runs in batches (each batch its own transaction,
// so the reader may await between records). `indexedDB` is passed in so a test can give its own.
const DB_NAME = 'mwi-whatif', DB_VERSION = 1, BATCH = 500;

const done = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const committed = (tx) => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); }); // a request that fails aborts its transaction, which then holds the error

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
// `a` is stored, `b` comes: `a` itself when b adds nothing.
function mergeRuns(a, b) {
    if (!a) return b;
    const [long, short] = b.hours > a.hours ? [b, a] : [a, b], has = new Set(long.checkpoints?.map((cp) => Math.round(cp.simHours)));
    const more = (short.checkpoints ?? []).filter((cp) => !has.has(Math.round(cp.simHours)));
    return more.length ? { ...long, checkpoints: [...long.checkpoints ?? [], ...more].sort((x, y) => x.simHours - y.simHours) } : long;
}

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
    // Writes the records in one transaction, each only when it adds to the stored one.
    async function write(records) {
        const byId = new Map(); // one record per id (a runs.jsonl may hold an id twice)
        for (const r of records) byId.set(runId(r), mergeRuns(byId.get(runId(r)), r));
        const tx = db.transaction('runs', 'readwrite'), os = tx.objectStore('runs'), end = committed(tx);
        for (const r of byId.values()) {
            const k = [search, runId(r)], get = os.get(k);
            get.onsuccess = () => { const kept = mergeRuns(get.result, r); if (kept !== get.result) os.put(kept, k); };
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
// body: { error, ... } } with the fields the runner sends; body.otherTab: another tab of this page runs a search; body.storeFull: the browser has no room left.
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
            if (post && act === 'stop') { const r = await search.stop(id, searchParams.get('want')); return 'progress' in r ? ok(r) : answer(r); } // its state, which may be a failed search's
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
        request: async (url, options = {}) => { try { return await route(url, options); } catch (e) { return refused((0,_pageSearch_mjs__WEBPACK_IMPORTED_MODULE_0__.errorOf)(e)); } },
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
// call(fn, opts) runs one of the sim seam's engine calls in a worker the same way ('probeRun', 'measureNeed' or 'measureAbility', searchWorker.mjs), so the page's sim
// seam does no simulation on the main thread. drop() leaves calls alone (a stage button ends race runs only); kill() rejects a call in flight with an
// Error whose name is 'stopped' (the core has no null answer for a call).
//   init  { setups, market, rules (the page's Rules setting, 'live' or 'test': a worker reads no localStorage) }
//   opts  { size (default hardwareConcurrency), makeWorker (default: the real worker; a test passes a fake) }
function createPagePool(init, { size = (globalThis.navigator && navigator.hardwareConcurrency) || 4, makeWorker = () => new Worker(new URL(/* worker import */ __webpack_require__.p + __webpack_require__.u("src_combatsimulator_lootPricing_js-src_importGuildBuffs_js-src_typedDropPrices_mjs-src_unitPr-c288a1"), __webpack_require__.b)) } = {}) {
    const idle = [], all = new Set(), waiting = [];
    // Ends a worker for good. One ended while its script still loads reports that as an error of its own: it is taken here, or the page would show it as a fault of the page.
    const close = (w) => { w.onmessage = null; w.onerror = (e) => e?.preventDefault?.(); w.terminate(); };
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
            if (e.data.error !== undefined) { all.delete(w); close(w); job.reject(new Error(e.data.error)); } else { idle.push(w); job.resolve(e.data.result); }
            next();
        };
        w.onerror = (e) => { all.delete(w); close(w); if (killed) job.resolve(null); else job.reject(new Error('worker error: ' + (e && e.message))); next(); };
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
            if (w) { all.delete(w); close(w); }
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
            for (const w of all) { close(w); }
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
/* harmony export */   errorOf: () => (/* binding */ errorOf),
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












// The price snapshot's name in the result: the page has no file, so its content names it (the run keys hold no price).
const pricesKeyOf = (marketplace) => 'snapshot:' + (0,_sha1_mjs__WEBPACK_IMPORTED_MODULE_6__.sha1)(JSON.stringify(marketplace)).slice(0, 12);

// A failure as the window reads it: its text, and storeFull when the browser had no room to store more (the window has its own words for that).
const errorOf = (e) => ({ error: String(e?.message || e), ...(e?.name === 'QuotaExceededError' ? { storeFull: true } : {}) });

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
function pageSettings(body, jobs, simVersion = "1e0a36a3e75b") {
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
    const idOf = (body) => (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.searchIdWith)(_sha1_mjs__WEBPACK_IMPORTED_MODULE_6__.sha1, body, "1e0a36a3e75b");

    async function launch(id, body, free) {
        const store = await storeOf(id), hasPartial = (await store.readAux('partial.json')) !== null;
        const rounds = (await store.readAux('rounds.json')) ?? []; // what the runs before this one stored
        const { settings, data } = pageSettings(body, size);
        const pool = (0,_pagePool_mjs__WEBPACK_IMPORTED_MODULE_8__.createPagePool)({ setups: data.setups, market: data.market, rules: (0,_combatsimulator_dataSet_js__WEBPACK_IMPORTED_MODULE_4__.currentRules)() }, { size, ...(opts.makeWorker ? { makeWorker: opts.makeWorker } : {}) });
        const table = (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.buildPrices)(data.market, { cowbells: settings.flags.cowbells === true }); // the money of every run, stored or new
        const breather = createPageBreather(), stop = { requested: false, done: false, breathe: breather.breathe }, writes = [], unstored = new Set(); // unstored: the files whose latest write failed
        const write = (name, value) => { writes.push(store.writeAux(name, value).then(() => { unstored.delete(name); }, () => { unstored.add(name); })); };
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
        const sim = { probeRun: call('probeRun'), measureNeed: call('measureNeed'), measureAbility: call('measureAbility'), zoneMonsters: _tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.zoneMonsters, buildDtos: (setups, o) => (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.buildDtos)(setups, o), priceRun: (cp) => (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.priceCheckpoint)(cp, table), xpPerBase: _tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.xpPerBase, wisdomOf: _tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.wisdomOf, runValue: (zone, tier, { cowbells }) => (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.dungeonRun)(zone, tier, (0,_tools_whatif_engine_pure_mjs__WEBPACK_IMPORTED_MODULE_2__.buildPrices)(data.market, { cowbells })).perRun };
        const seams = { data, store: watched, pool, sink, stop, hash: _sha1_mjs__WEBPACK_IMPORTED_MODULE_6__.sha1, sim };
        write('running.json', true);
        write('saved.json', new Date().toISOString());
        // The runner's exit codes, here: done (result written), stopped (Stop, or --max-minutes), error (the core threw; a call the Stop ended counts as stopped).
        s.ended = (0,_tools_whatif_core_mjs__WEBPACK_IMPORTED_MODULE_0__.main)(settings, seams).then(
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
        const request = s?.request ?? (body && (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.requestShown)(body)), st = await statusOf(s, store, since);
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
        if (now && !(0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.pressActs)(want, now.state)) return { id, ...now };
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
        const progress = r && await store.readAux('progress.json'); // its rows of Search progress, for the window
        return r && { ...r, ...(body ? { request: (0,_request_mjs__WEBPACK_IMPORTED_MODULE_7__.requestShown)(body) } : {}), ...(progress?.parts ? { progress } : {}) };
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
/* harmony export */   pressActs: () => (/* binding */ pressActs),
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
const PASS = ['sure', 'unit-hours', 'first-seeds', 'round-seeds', 'leaders', 'pause-mult', 'coverage', 'reading-step', 'reading-min', 'near-runs', 'lock-rule', 'max-rounds', 'confirm-seeds', 'confirm-hours', 'players', 'levers', 'goal', 'stages', 'keep', 'error', 'base-mult', 'z', 'max-up', 'swaps', 'swap-levels', 'sell-down', 'slots', 'only-candidates', 'max-steps', 'max-payback', 'min-gain-pct', 'jobs', 'max-minutes', 'confirm-seed-offset', 'skill-up', 'skill-left', 'charms', 'house-rooms', 'house-up', 'ability-steps', 'book-levels', 'shrine-cap', 'shrine-steps', 'probe', 'trigger-owners', 'trigger-fixed', 'budget', 'comdrop', 'comexp', 'moopass', 'seals', 'cowbells', 'tokens', 'tier', 'zone', 'rules'];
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
// simulatedOnly: the party's players the search was told not to search, only when there are any. tokens: 'zero' when a dungeon's tokens were counted as 0, else left out.
const simulatedOnlyOf = (body) => (Array.isArray(body?.players) && Array.isArray(body?.setups) ? body.setups.map((s) => s?.name).filter((n) => !body.players.includes(n)) : []);
const requestShown = (body) => ({ goal: body?.goal ?? null, zone: body?.options?.zone ?? null, tier: body?.options?.tier ?? null, budgets: body?.budgets ?? {}, players: body?.players ?? Object.keys(body?.budgets ?? {}), levers: body?.levers ?? [], maxPayback: body?.maxPayback ?? null, ...(Number.isFinite(body?.sure) ? { sure: body.sure } : {}), ...(body?.options?.tokens === 'zero' ? { tokens: 'zero' } : {}), ...(simulatedOnlyOf(body).length ? { simulatedOnly: simulatedOnlyOf(body) } : {}) });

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

// The stop route is the window's one button for Stop and Resume. `want` says which of the two was pressed ('stop' or 'run'), since the search may no longer be in
// the state the window last saw: a press for the state it is already in, or for one it cannot reach, does nothing (its state is the answer). With no want (an
// older page), it acts on whatever state it finds.
const pressActs = (want, state) => !want || want === (state === 'running' ? 'stop' : state === 'stopped' || state === 'error' ? 'run' : null);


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


// The one switch for the paid changes. true: paid alternatives of one setting (equipment +5 and +6 of one slot, a house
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
/* harmony export */   abilityLadder: () => (/* binding */ abilityLadder),
/* harmony export */   bookSlotNow: () => (/* binding */ bookSlotNow),
/* harmony export */   booksForPlayer: () => (/* binding */ booksForPlayer),
/* harmony export */   perDayOf: () => (/* binding */ perDayOf)
/* harmony export */ });
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _ladder_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./ladder.mjs */ "./tools/whatif/ladder.mjs");
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ./stylefit.mjs */ "./tools/whatif/stylefit.mjs");
// The books stage of the what-if search: ability books on the abilities held now, and switches to a not-learned ability, each judged
// alone against one start (the baseline after foods and drinks) by the measuring loop (ladder.mjs) and the break-even rule (payback.mjs);
// no "too small to matter" rule. The one the plan is about to buy is read again on fresh seeds first (`checks`; loadoutfinal.mjs confirmRow): the best of many
// rows reads better on the runs that judged them than it is. Design: docs/proposals/break-even-payback.md
// in the project's records, sections 2, 3 and 9.1; docs/codebase/payback.md.
//
// One player at a time; the held abilities first (a switch gives up the held ability of its slot, whose gain per level it needs), then
// the switches. Every state runs on the pick check's seeds (one block at a time up to the ceiling), so the loop's differences are paired.
// The rows carry no figure of their own: the payback is payback() of the change at the recommended level, at the centre gain per level.




 // the game maps of the set the rules setting picks

const abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_4__.gameMap)('abilityDetailMap'), itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_4__.gameMap)('itemDetailMap');

// The first block's hours per seed (--books-first-hours), a quarter of the pick check's: on the measured noise by run length it cut the stage's core-hours by more than half against 300 h, with the same recommendations; shorter blocks saved little more for more states per row.
const BOOKS_FIRST_HOURS = 75;

const short = (h) => String(h).split('/').pop();
const meetsReq = (setup, req = []) => req.every((r) => (setup.player[short(r.skillHrid) + 'Level'] ?? 0) >= r.level);

// The XP a day of an ability from the player's casts a day ({ <ability>: casts }), or null when the casts are not known (uses null: a run recorded before the
// count existed): an unknown count is never read as zero (casting would then never raise the ability, and every lead would look longer than it is). An ability
// the list does not name was never cast: 0.
const perDayOf = (uses, hrid) => (uses ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.abilityClock)(0, uses[hrid] ?? 0).perDay : null);

// The level an ability has after `limit` days with this XP and this much more a day: how far a look past a seeming stop goes (ladder.mjs `reach`).
const levelBy = (xp, perDay, limit) => (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.levelOn)({ xp, perDay: perDay || 0 }, limit, _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP);

// A state's reading as the ladder takes it, from its samples by seed.
function stateOf(levels, s) {
    const v = Object.values(s.samples), m = v.reduce((a, x) => a + x, 0) / v.length, sd = Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1));
    return { levels, gain: m, se: sd / Math.sqrt(v.length), samples: s.samples, uses: s.uses };
}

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
// Returns null on a stop, else { rows, apart, held, checks, within }: checks: Map(row with levels to buy -> the same change as confirmRow takes it: the gain on the day bought with the
// levels in it, what casting adds after them, and the growth given up); within: Map(row with levels to buy -> (canPay(cost)) => { row, check } at the highest level the budget pays for that
// pays back, from the gains already measured (no run): the row itself when it pays for all of it, null when nothing fits; row.byBudget: the level the gain alone would take it to); rows (each judged by the loop), apart (not judged, with the reason) and held, what each held ability gives and
// how fast it grows, by slot (the switches and the loadouts' final check give these up): { slot, ability, xp, perDay, perLevel, knee, samples, last, bookXp }.
// - margin: the errors at each end of a range (level.mjs errorsAt); max: the most seeds of a check (none: ladder.mjs precisions' own)
// - gainsOfAll: measure a held ability nothing sells a book for too (its level still grows by casting); it is listed apart all the same
// Where a row's change goes in the plan's setup as it is now (`abilities`: the player's list): the place of the ability the row was measured on (a held
// ability's levels: that ability; a switch: the one it replaces), which a reorder may have moved. A switch into an empty slot: that slot while it is
// empty. null: a step of the plan took that ability out, or filled that slot, so the row no longer applies.
function bookSlotNow(row, abilities) {
    const on = row.kind === 'switch' ? row.was?.ability : row.ability;
    if (!on) return abilities?.[row.slot]?.abilityHrid ? null : row.slot;
    const i = (abilities || []).findIndex((a) => a?.abilityHrid === on);
    return i < 0 ? null : i;
}

// The ladder of one ability's levels (ladder.mjs), from the level it has (`from`, with `xp`; a first book leaves level 1, XP 0) up to the last level whose books pay
// back by themselves. unit: one book's price, not a finite number when nothing sells it (the gain per level is measured all the same, no level is bought).
// measure(levels, k, h): a Promise of { samples, uses } for that many levels above `from`, against `from` itself, or null on a stop.
// Returns null on a stop, else { r (measureLadder's), books(level), bookXp, xpAfter(level), changeAt(level): the books' change at the centre gain per level,
// samples: the gain per level by seed at the last even step, last: that step's levels, knee: the level the gain stops at, or undefined, high: the most a level may
// be worth (the high end of its range; after a knee, of every state measured), stopAt(perLevel): the level the books would stop at at that gain per level, no knee }.
async function abilityLadder({ ability, from, xp, unit, perDay, limit, schedule, measure, margin = 2 }) {
    const bookXp = _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.BOOK_OF[ability]?.abilityBookDetail.experienceGain ?? 1, books = (L) => (L > from ? (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.booksNeeded)(xp, L, bookXp) : 0), at = new Map();
    const seen = [], shape = { xpNow: xp, perDay, costAt: (L) => (books(L) ? unit * books(L) : 0), xpAfter: (L) => xp + books(L) * bookXp };
    const changeAt = (p, knee) => (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.booksChangeAt)({ ...shape, perLevel: p, knee: knee == null ? undefined : from + knee });
    const r = await (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.measureLadder)({
        room: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.MAX_LEVEL - from, schedule, margin, stopAt: (p, knee) => (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.stopOf)({ from, changeAt: changeAt(p, knee), limit, table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP }).level - from,
        reach: (levels) => levelBy(shape.xpAfter(from + levels), perDay, limit) - from,
        measure: async (levels, k, h) => {
            const s = await measure(levels, k, h);
            if (s === null) return null;
            at.set(levels, s.samples);
            seen.push(stateOf(levels, s));
            return seen.at(-1);
        },
    });
    if (r === null) return null;
    const last = r.steps.at(-1)?.levels ?? 0;
    const high = Math.max(r.perLevelHigh ?? 0, ...(r.mark === 'notEven' ? seen.map((s) => (s.gain + (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_3__.errorsAt)(margin, Object.keys(s.samples).length - 1) * s.se) / s.levels) : []));
    return { high, stopAt: (p) => (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.stopOf)({ from, changeAt: changeAt(p, null), limit, table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP }).level, r, books, bookXp, xpAfter: shape.xpAfter, changeAt: changeAt(r.perLevel, r.knee?.from), last, knee: r.knee ? from + r.knee.from : undefined, samples: last ? Object.fromEntries(Object.entries(at.get(last)).map(([s, g]) => [s, g / last])) : {} };
}

async function booksForPlayer({ player, setup, learned, buy, limit, measure, firstHours, fullHours, switches = true, gainsOfAll = false, margin = 2, max = undefined }) {
    const schedule = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.precisions)({ firstHours, fullHours, max });
    const lim = limit > 0 ? limit : _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.HORIZON_DAYS, rows = [], apart = [], held = {}, checks = new Map(), within = new Map();
    const start = await measure([], schedule[0].k, schedule[0].h);
    if (start === null) return null;
    const result = () => ({ rows, apart, held: Object.values(held), checks, within });
    // A row at the levels the gain is worth, and at fewer when the budget asks for it. rowAt(level): the row that buys up to there; slopeAt(level): what casting adds after that.
    const offer = (rowAt, costAt, slopeAt, { from, to }, gone) => {
        const full = rowAt(to), checkOf = (row, level) => ({ ops: row.ops, price: { cost: row.cost }, slopes: [slopeAt(level)], held: gone ? [gone] : [] });
        rows.push(full);
        if (!full.ops) return;
        checks.set(full, checkOf(full, to));
        within.set(full, (canPay) => {
            const at = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.levelsWithin)([{ from, to, perLevel: full.perLevel, costAt }], ([level]) => level <= from || canPay(costAt(level)))?.[0];
            if (!(at > from)) return null;
            const row = at === to ? rowAt(to) : { ...rowAt(at), byBudget: to };
            return row.payback !== null && row.payback <= lim ? { row, check: checkOf(row, at) } : null;
        });
    };
    const usesNow = start.uses;
    const toLadder = (samplesOf) => async (levels, k, h) => {
        const s = await samplesOf(levels, k, h);
        return s === null ? null : stateOf(levels, s);
    };
    const rowOf = (base, r, from, changeAtCentre, levels = r.levels) => {
        const to = from + levels, at = levels > 0 || base.kind === 'switch' && levels >= 0 ? changeAtCentre(to) : null;
        return {
            ...base, from, to, upTo: from + r.upTo, measuredTo: from + r.measuredTo,
            cost: at ? at.cost : 0, payback: at ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.payback)(at, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP }) : null,
            perLevel: r.perLevel, perLevelSe: r.perLevelSe, perLevelLow: r.perLevelLow, perLevelHigh: r.perLevelHigh, mark: r.mark,
            knee: r.knee ? { from: from + r.knee.from, to: from + r.knee.to } : null, seeds: r.seeds, hours: r.hours, states: r.runs.length, ...(r.stop ? { stop: r.stop } : {}),
        };
    };

    // ---- The abilities held now ----
    for (const [i, a] of (setup.abilities || []).entries()) {
        if (!a?.abilityHrid) continue;
        const ability = a.abilityHrid, L0 = Number(a.level), book = _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.BOOK_OF[ability], base = { kind: 'abilityLevel', player, slot: i, ability };
        if (!(L0 < _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.MAX_LEVEL)) { held[i] = { slot: i, ability, xp: (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.xpAt)(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.MAX_LEVEL), perDay: 0, perLevel: 0, samples: {}, last: 0, bookXp: 1 }; continue; }
        const unit = book ? buy(book.hrid) : Infinity, sold = Number.isFinite(unit);
        if (!sold) apart.push({ ...base, from: L0, note: book ? `no seller: ${short(book.hrid)}` : 'no ability book' });
        if (!sold && !gainsOfAll) continue;
        const perDay = perDayOf(usesNow, ability);
        if (perDay === null) { if (sold) apart.push({ ...base, from: L0, note: 'casts a day unknown (runs recorded before the count existed): start a new search' }); continue; }
        const ex = learned?.find((l) => l.abilityHrid === ability && Number(l.level) === L0 && (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.xpOfLearned)(l) !== null), xpNow = ex ? (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.xpOfLearned)(ex) : (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.xpAt)(L0);
        const ops = (levels) => [{ op: 'abilityLevel', player, index: i, delta: levels }];
        const ladder = await abilityLadder({ ability, from: L0, xp: xpNow, unit, perDay, limit: lim, schedule, margin, measure: (levels, k, h) => measure(ops(levels), k, h) });
        if (ladder === null) return null;
        const { r, books: nBooks, changeAt } = ladder;
        held[i] = { slot: i, ability, xp: xpNow, perDay, perLevel: r.perLevel, knee: ladder.knee, samples: ladder.samples, hours: r.hours, last: ladder.last, bookXp: ladder.bookXp };
        if (!sold) continue;
        // ops, gain: the change at the recommended level (what the plan buys when the row is taken) and its gain a day on the day bought.
        const rowAt = (level) => { const n = level - L0; return { ...rowOf(base, r, L0, changeAt, n), books: nBooks(level), ...(ex ? {} : { costBound: 'upper' }), ops: n > 0 ? ops(n) : null, gain: r.perLevel * n, gainSe: r.perLevelSe * n }; };
        offer(rowAt, (level) => changeAt(level).cost, (level) => ({ perLevel: r.perLevel, knee: ladder.knee, xp: ladder.xpAfter(level), perDay, samples: ladder.samples }), { from: L0, to: L0 + r.levels }, held[i]);
    }
    if (!switches || !learned) return result();

    // ---- Switches: one row per open slot and not-learned ability that fits it ----
    const known = new Set(learned.filter((l) => Number(l.level) > 0).map((l) => l.abilityHrid));
    const fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_5__.playerFit)(setup, itemDetailMap); // the style's own abilities only (houses.mjs bookCands: a misfit is never a candidate)
    const holding = new Set((setup.abilities || []).map((a) => a?.abilityHrid).filter(Boolean));
    for (const [ability, book] of Object.entries(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.BOOK_OF)) {
        const det = abilityDetailMap[ability];
        if (!det || known.has(ability) || holding.has(ability) || !meetsReq(setup, book.abilityBookDetail.levelRequirements) || (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_5__.abilityMisfit)(ability, fit)) continue;
        for (let i = 0; i < 5; i++) {
            if (!(0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.slotOpen)(setup, i) || !!det.isSpecialAbility !== (i === 0)) continue;
            const was = setup.abilities?.[i]?.abilityHrid ? { ability: setup.abilities[i].abilityHrid, level: Number(setup.abilities[i].level) } : null;
            const base = { kind: 'switch', player, slot: i, ability, was };
            const unit = buy(book.hrid);
            if (!Number.isFinite(unit)) { apart.push({ ...base, note: `no seller: ${short(book.hrid)}` }); continue; }
            const old = was && held[i]?.last ? held[i] : null;
            if (was && !old) { apart.push({ ...base, note: `the replaced ability's gain per level is not known (${apart.find((x) => x.kind === 'abilityLevel' && x.slot === i)?.note ?? 'not measured'})` }); continue; }
            // The day-one state (the new ability at level 1 in the slot) is the ladder's start: each state's gain against it is its gain
            // against the search's start minus the day-one state's, seed by seed. The day-one gain and the new ability's casts a day are read
            // from the day-one state at the loop's current seeds.
            const bookXp = book.abilityBookDetail.experienceGain, nBooks = (L) => (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.booksNeeded)(0, L, bookXp, true);
            const ops = (L) => [{ op: 'ability', player, index: i, ability, level: L }];
            let dayOne = null;
            const perLevelAt = new Map(); // levels -> the gain per level by seed, as the last run of that step read it
            const samplesOf = async (levels, k, h) => {
                const one = await measure(ops(1), k, h), at = one && await measure(ops(1 + levels), k, h);
                if (!at) return null;
                const v = Object.values(one.samples), m = v.reduce((a, x) => a + x, 0) / v.length;
                dayOne = { gain: m, se: Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1) / v.length), seeds: v.length, uses: one.uses };
                const samples = Object.fromEntries(Object.entries(at.samples).map(([s, g]) => [s, g - one.samples[s]]));
                perLevelAt.set(levels, Object.fromEntries(Object.entries(samples).map(([s, g]) => [s, g / levels])));
                return { samples, uses: at.uses };
            };
            const changeAt = (p, knee, gain = dayOne.gain) => (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.switchChangeAt)({
                dayOne: gain, costAt: (L) => unit * nBooks(L), xpAfter: (L) => (nBooks(L) - 1) * bookXp,
                newPerDay: perDayOf(dayOne.uses, ability) ?? 0, newPerLevel: p, newKnee: knee == null ? undefined : 1 + knee,
                oldXp: old?.xp ?? 0, oldPerDay: old?.perDay ?? 0, oldPerLevel: old?.perLevel ?? 0, oldKnee: old?.knee,
            });
            // The ends of the range carry the day-one gain's range too (its own ± margin errors, the same side): a switch whose favourable
            // end does not pay back is settled out after the first block and gets no more runs (9.1 points 1 and 2).
            const stopAt = (p, knee, end = 'centre') => {
                const gain = dayOne.gain + { low: -1, centre: 0, high: 1 }[end] * (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_3__.errorsAt)(margin, dayOne.seeds - 1) * dayOne.se;
                return (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.stopOf)({ from: 0, changeAt: changeAt(p, knee, gain), limit: lim, table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.XP }).level - 1;
            };
            const r = await (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_1__.measureLadder)({ room: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_2__.MAX_LEVEL - 1, measure: toLadder(samplesOf), stopAt, schedule, margin,
                reach: (levels) => levelBy((nBooks(1 + Math.max(0, levels)) - 1) * bookXp, perDayOf(dayOne.uses, ability), lim) - 1 });
            if (r === null) return null;
            if (perDayOf(dayOne.uses, ability) === null) { apart.push({ ...base, note: 'casts a day unknown (runs recorded before the count existed): start a new search' }); continue; }
            // (level 0: no switch, not even the first book pays back; the row keeps its figures, with no level bought.)
            const one = dayOne, rowAt = (level) => {
                const row = { ...rowOf(base, r, 1, (to) => changeAt(r.perLevel, r.knee?.from, one.gain)(to), level - 1) }, day = { dayOne: one.gain, dayOneSe: one.se, dayOneDf: one.seeds - 1 };
                return level < 1 ? { ...row, to: 0, cost: 0, payback: null, books: 0, ...day, ops: null }
                    : { ...row, books: nBooks(level), ...day, ops: ops(level), gain: one.gain + r.perLevel * (level - 1), gainSe: Math.hypot(one.se, r.perLevelSe * (level - 1)) };
            };
            offer(rowAt, (level) => unit * nBooks(level), (level) => ({ perLevel: r.perLevel, knee: r.knee ? 1 + r.knee.from : undefined, xp: (nBooks(level) - 1) * bookXp, perDay: perDayOf(one.uses, ability), samples: perLevelAt.get(r.steps.at(-1)?.levels) ?? {} }), { from: 0, to: 1 + r.levels }, old);
        }
    }
    return result();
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
/* harmony export */   pairedDiff: () => (/* binding */ pairedDiff),
/* harmony export */   rankAcceptedFirst: () => (/* binding */ rankAcceptedFirst),
/* harmony export */   rankEst: () => (/* binding */ rankEst),
/* harmony export */   scoreOf: () => (/* binding */ scoreOf),
/* harmony export */   suppliesOf: () => (/* binding */ suppliesOf)
/* harmony export */ });
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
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
// mean(base on the variant's own seeds): `bsSame`, the base's values on exactly the seeds the variant ran;
// with no `bsSame` it is mean(bs). The error is that of this gain: the base's mean is over the variant's kv seeds,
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

// How far one change stands above another, on the seeds both have: `a` and `b` are what the race ranks them by, run by run ({ seed: value }, core.mjs rankedValues). The mean
// of the per-seed differences with its error and degrees of freedom, in the shape of rounds.mjs rankedOf; null under two common seeds.
// The base's runs are in neither value, so the base's error, which both gains carry, is not in the difference; what two runs of one seed share drops out too (little: on
// the stored runs of a real search two changes shared about 2 % of their noise).
function pairedDiff(a, b) {
    const seeds = Object.keys(a).filter((s) => s in b);
    if (seeds.length < 2) return null;
    const { gain: q, se, df } = diffStat(seeds.map((s) => a[s]), seeds.map((s) => b[s]), 'paired');
    return { q, se, df };
}

// The buyer's net for a change bought by `player`: per run q = (the party's loot per user, over `n` players) minus the
// buyer's own supplies per day; the net and its error are diffStat of that one series (never the loot error plus the
// supplies error: the two move together). Accepted when the net is above 0 by `z` errors. `vcp` / `bcp`: the variant's and
// the base's checkpoints, in seed order; `bcpSame` (optional): the base's checkpoints on the variant's own seeds (see diffStat).
// `player` may be a list (a budget group of the accept-together rule, bought by several): q is then the sum of each buyer's own q.
function buyerNet(vcp, bcp, player, n, rule, z, bcpSame) {
    const ps = Array.isArray(player) ? player : [player], q = (cp) => ps.reduce((a, p) => a + lootOf(cp) / n - suppliesOf(cp, p), 0);
    const { gain: net, se, df, seSame } = diffStat(vcp.map(q), bcp.map(q), rule, bcpSame && bcpSame.map(q));
    return { net, se, df, seSame, accepted: net > 0 && net >= (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_0__.errorsAt)(z, df) * se };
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
// net/netSe the buyer's, df/netDf the degrees of freedom of the two errors (level.mjs errorsAt). At z = 0 neither may be below 0 and one must be above 0.
const acceptBoth = (gain, se, net, netSe, z, df, netDf) => {
    const party = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_0__.errorsAt)(z, df) * se, buyer = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_0__.errorsAt)(z, netDf) * netSe, clear = (v, e) => v > 0 && v >= e, notLoss = (v, e) => v >= -e / 2;
    return (clear(gain, party) && notLoss(net, buyer)) || (clear(net, buyer) && notLoss(gain, party));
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

/***/ "./tools/whatif/charms.mjs":
/*!*********************************!*\
  !*** ./tools/whatif/charms.mjs ***!
  \*********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   SAME_CHOICE: () => (/* binding */ SAME_CHOICE),
/* harmony export */   charmCands: () => (/* binding */ charmCands),
/* harmony export */   charmChange: () => (/* binding */ charmChange),
/* harmony export */   charmsForPlayer: () => (/* binding */ charmsForPlayer),
/* harmony export */   checkDays: () => (/* binding */ checkDays),
/* harmony export */   chooseCharm: () => (/* binding */ chooseCharm),
/* harmony export */   confirmCharm: () => (/* binding */ confirmCharm),
/* harmony export */   paysBack: () => (/* binding */ paysBack),
/* harmony export */   ratesUnder: () => (/* binding */ ratesUnder),
/* harmony export */   skillXpNow: () => (/* binding */ skillXpNow)
/* harmony export */ });
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _ladder_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./ladder.mjs */ "./tools/whatif/ladder.mjs");
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
/* harmony import */ var _moopass_mjs__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./moopass.mjs */ "./tools/whatif/moopass.mjs");
// The charms stage of the what-if search: another charm, or a higher level of the worn one, judged by the break-even rule (payback.mjs; the private design's
// sections 1 to 3 and 9.1; docs/codebase/payback.md). A sister of the books stage (books.mjs). Pure decisions: the core gives it the runs (`measure`).
//
// A charm changes only where the experience goes, so its gain on the day bought is 0 and everything it earns is a lead: for each skill the player trains, the whole
// levels ahead or behind on each later day, from the XP per hour under the new charm against the XP per hour under the worn one.
// - XP per hour: measured once, under the worn charm; under any other charm it follows from the engine's own rule (engine-pure.mjs xpPerBase), exactly.
// - Gain per level: measured once per skill, not once per charm, by the measuring loop of the books (ladder.mjs), which runs more only where the choice between
//   two charms, or between a charm and none, hangs on it.
// - The pick is measured for real before it enters the plan, at the levels it gives against the worn charm's, on fresh seeds (confirmCharm): its payback day comes from there.






// Two charms whose summed results differ by less than this share of the better one's count as the same choice: no runs are spent on telling them apart.
const SAME_CHOICE = 0.05;
// The errors inside which two steps of a skill count as even. Three, not the ladder's two: a charm carries a skill tens of levels, so a gain wrongly read as stopping after
// ten would turn the choice around, and a search reads five skills of every player.
const EVEN = 3;
const PASSES = 3; // the skills are measured side by side, each with the others' gains as last read; again while the choice moved

const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;
const errorOf = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1) / v.length) : 0; };

// ---- Which charm is recommended ----
// The one place of the rule. list: [{ sum (what the charm earns or loses up to the limit, its price not counted), cost }]. The one with the highest sum less cost,
// among those that pay back inside the limit: with a cost, the sum covers it by the limit; with none, the sum itself is above 0 (Coin freed by a cheaper charm
// does not make a losing one good). null: none, the worn charm stays.
const paysBack = (x) => (x.cost > 0 ? x.sum > x.cost : x.sum > 0);
function chooseCharm(list) {
    let best = null;
    for (const x of list) if (paysBack(x) && (!best || x.sum - x.cost > best.sum - best.cost)) best = x;
    return best;
}

// ---- The candidates ----
// Every charm the player can wear for a skill of the combat style (`skills`), at each level the market sells (a Trainee charm: +0, from the shop) and as owned, but the worn one and its lower levels:
// [{ item, level, skill, cost, path, note, owned }], price(item, level): { cost, known, path, note }, per as below. Of charms that train one skill, only those that no
// other at the same price or less gives more XP than.
function charmCands({ setup, skills, items, levelsOf, price, per, owned = [] }) {
    const worn = setup.player.equipment.find((e) => e.itemLocationHrid === '/item_locations/charm') ?? null;
    const out = [];
    for (const it of Object.values(items)) {
        const d = it.equipmentDetail, skill = d?.type === '/equipment_types/charm' ? d.combatStats?.focusTraining?.split('/')[2] : null;
        if (!skill || !skills.includes(skill) || !(d.levelRequirements || []).every((r) => (setup.player[r.skillHrid.split('/')[2] + 'Level'] ?? 0) >= r.level)) continue;
        const own = owned.filter((o) => o.itemHrid === it.hrid).map((o) => Number(o.enhancementLevel) || 0);
        for (const level of new Set([...own, ...levelsOf(it.hrid)])) {
            if (worn?.itemHrid === it.hrid && level <= worn.enhancementLevel) continue;
            const c = own.includes(level) ? { cost: 0, known: true, path: 'owned', note: '' } : price(it.hrid, level);
            if (c.known) out.push({ item: it.hrid, level, skill, cost: c.cost, path: c.path, note: c.note ?? '', price: c, owned: own.includes(level), xp: per({ item: it.hrid, level })[skill] });
        }
    }
    return out.filter((a) => !out.some((b) => b !== a && b.skill === a.skill && b.cost <= a.cost && b.xp >= a.xp && (b.cost < a.cost || b.xp > a.xp || out.indexOf(b) < out.indexOf(a))));
}

// ---- The leads ----
// rates: XP per hour by skill under the worn charm; per(charm | null): the XP by skill one base XP gives under that charm (null: as worn). The base XP an hour is the
// same whichever charm is worn.
function ratesUnder(rates, worn, other) {
    const all = (o) => Object.values(o).reduce((a, x) => a + x, 0), base = all(worn) > 0 ? all(rates) / all(worn) : 0;
    return Object.fromEntries(Object.entries(other).map(([s, x]) => [s, x * base]));
}
// The change of a charm as payback() takes it. gains: { <skill>: { perLevel, knee (a level, or undefined) } }; xp: { <skill>: the XP it has now }.
const charmChange = ({ cost, now, then, xp, gains }) => ({
    cost, gain: 0,
    leads: Object.keys(gains).map((s) => ({ skill: s, gainPerLevel: gains[s].perLevel, knee: gains[s].knee, with: (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.skillClock)(xp[s], then[s] ?? 0), without: (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.skillClock)(xp[s], now[s] ?? 0) })),
});

// The XP each combat skill has now, from the player's own export (its skillXp, the Combat Tracker 0.17.4), for the skills whose figure is inside the level the
// setup has (an older export, or a level changed by hand: that skill starts at the beginning of its level). null: none (a teammate, an older export).
function skillXpNow(setup, skillXp) {
    const out = {};
    for (const [s, x] of Object.entries(skillXp && typeof skillXp === 'object' ? skillXp : {})) { const L = Number(setup.player[s + 'Level']); if (Number.isFinite(x) && L >= 1 && x >= (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.xpAt)(L) && (L >= _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL || x < (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.xpAt)(L + 1))) out[s] = x; }
    return Object.keys(out).length ? out : null;
}

// opts: player, setup (at the start), cands (charmCands), per (above), xpNow { <skill>: XP } or null (the start of each level), limit (days), firstHours, fullHours,
// margin, max (as booksForPlayer), affordable(cost),
// moo: a week of MooPass is on offer to this player ({ cost, wisdom }, moopass.mjs), or null: the skills' gains are then measured as far as its payback hangs on them too,
// measure(ops, k, h): a Promise of { samples: { seed: gain a day against the start }, xp: { <skill>: XP an hour } (means) }, null on a stop.
// Resolves to null on a stop, else { row, others, gains, again }:
// - row: the charm to buy (null: none), with `check` for confirmCharm kept apart from it
// - again(affordable): { row, check } chosen once more among those that fit, from the gains already measured (no runs), when the budget left no longer pays for `row`; null: none fits
// - moo(charm): the week of MooPass as { row, check } from the gains measured, with the XP this charm ({ item, level }; null: the worn one) brings; null when none is on offer or no skill trains
// - others: one row per skill, its best charm that is not taken, with `notTaken` (better, noGain, noPayback, overBudget)
// - gains: by skill { perLevel, low, high, mark, knee, stop ('real' or 'false': a gain that seemed to stop, by the look past it; none: no stop, or no choice hangs on it), seeds, hours, states, xp, perHour }: what a level of it is worth a day (any other change that brings XP reads it)
async function charmsForPlayer({ player, setup, cands, per, xpNow = null, limit, measure, firstHours, fullHours, margin = 2, max = undefined, affordable = () => true, moo = null }) {
    const none = { row: null, check: null, again: () => null, moo: () => null, others: [], gains: {} };
    if (!cands.length && !moo) return none;
    const schedule = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_2__.precisions)({ firstHours, fullHours, max }), start = await measure([], schedule[0].k, schedule[0].h);
    if (start === null) return null;
    const nowPer = per(null), now = start.xp, level = (s) => Number(setup.player[s + 'Level']), xp = {}, then = new Map(cands.map((c) => [c, ratesUnder(now, nowPer, per(c))]));
    const all = [...new Set([...Object.keys(nowPer), ...cands.flatMap((c) => Object.keys(then.get(c)))])];
    for (const s of all) xp[s] = xpNow?.[s] ?? (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.xpAt)(level(s));
    // The level-days of a charm's lead in one skill up to the limit, by the level its gain stops at.
    const memo = new Map();
    const daysOf = (c, s, knee) => {
        const key = `${cands.indexOf(c)}|${s}|${knee ?? ''}`;
        if (!memo.has(key)) memo.set(key, (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.leadDays)(charmChange({ cost: c.cost, now, then: then.get(c), xp, gains: { [s]: { perLevel: 1, knee } } }), { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }).at(-1)?.levelDays[0] ?? 0);
        return memo.get(key);
    };
    // The same of a week of MooPass, under the worn charm (null) or another.
    const mooDays = (c, s, knee) => {
        const key = `moo|${c ? cands.indexOf(c) : ''}|${s}|${knee ?? ''}`;
        if (!memo.has(key)) memo.set(key, (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.leadDays)((0,_moopass_mjs__WEBPACK_IMPORTED_MODULE_4__.mooChange)({ cost: moo.cost, rates: c ? then.get(c) : now, xp, gains: { [s]: { perLevel: 1, knee } }, wisdom: moo.wisdom }), { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }).at(-1)?.levelDays[0] ?? 0);
        return memo.get(key);
    };
    const mooPays = (g, c) => !!moo && skills.reduce((a, s) => a + g[s].perLevel * mooDays(c, s, g[s].knee), 0) > moo.cost;
    const skills = all.filter((s) => level(s) < _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL && (cands.some((c) => daysOf(c, s) !== 0) || (moo && mooDays(null, s) > 0))); // (a skill no charm moves by a whole level is not measured)
    if (!skills.length) return none;
    const gains = {};
    const judged = (g) => cands.map((c) => ({ c, cost: c.cost, sum: skills.reduce((a, s) => a + g[s].perLevel * daysOf(c, s, g[s].knee), 0) }));
    const choose = (g) => chooseCharm(judged(g).filter((x) => affordable(x.cost)));
    const reach = (c, s) => (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.levelOn)((0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.skillClock)(xp[s], (c ? then.get(c) : now)[s] ?? 0), limit, _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP) - level(s);

    const measureSkill = async (s, others, was) => {
        const from = level(s), dayOf = (c) => (c ? daysOf(c, s) : 0), order = [...new Set([null, ...cands].map(dayOf))].sort((a, b) => a - b);
        // How far the recommendation carries this skill, at this gain per level: the level it reaches by the limit, and the charm's place by the levels it brings
        // (a part of a level, so another charm that reaches the same level is another answer). The more a level is worth, the further the best charm takes it.
        const stopAt = (p, knee) => {
            if (!others) return 0;
            const g = { ...others, [s]: { perLevel: p, knee: knee == null ? undefined : from + knee } }, best = choose(g), held = was && judged(g).find((x) => x.c === was);
            const same = best && held && paysBack(held) && (held.sum - held.cost) >= (1 - SAME_CHOICE) * (best.sum - best.cost), c = same ? was : best?.c ?? null;
            return Math.max(0, reach(c, s)) + order.indexOf(dayOf(c)) / 1000 + (mooPays(g, c) ? 0.0005 : 0);
        };
        const r = await (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_2__.measureLadder)({
            room: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL - from, schedule: others ? schedule : schedule.slice(0, 1), margin, even: EVEN, stopAt,
            // (the first pass knows nothing of the other skills yet, so it looks past every stop)
            reach: () => Math.max(...[null, ...cands].map((c) => reach(c, s))), lookAlways: !others,
            measure: async (levels, k, h) => {
                const got = await measure([{ op: 'level', player, skill: s, delta: levels }], k, h);
                if (got === null) return null;
                const v = Object.values(got.samples);
                return { levels, gain: mean(v), se: errorOf(v), samples: got.samples };
            },
        });
        if (r === null) return null;
        return { perLevel: r.perLevel, low: r.perLevelLow, high: r.perLevelHigh, mark: r.mark, knee: r.knee ? from + r.knee.from : undefined, kneeTo: r.knee ? from + r.knee.to : undefined, last: r.steps.at(-1).levels, seeds: r.seeds, hours: r.hours, states: r.runs.length, ...(r.stop ? { stop: r.stop } : {}), ...(r.stop === 'false' ? { stopAt: from + r.stoppedAt } : {}) };
    };
    const passOf = async (others, was) => {
        const got = await Promise.all(skills.map((s) => measureSkill(s, others, was)));
        if (got.some((x) => x === null)) return false;
        skills.forEach((s, i) => { gains[s] = got[i]; });
        return true;
    };
    if (!await passOf(null, null)) return null;
    for (let i = 0, was = choose(gains)?.c ?? null, pays = mooPays(gains, was); i < PASSES; i++) {
        if (!await passOf({ ...gains }, was)) return null;
        const next = choose(gains)?.c ?? null, pay = mooPays(gains, next);
        if (next === was && pay === pays) break;
        was = next; pays = pay;
    }

    const list = judged(gains), best = choose(gains);
    const rowOf = ({ c, sum }) => {
        const change = charmChange({ cost: c.cost, now, then: then.get(c), xp, gains: Object.fromEntries(skills.map((s) => [s, gains[s]])) });
        const moved = skills.filter((s) => daysOf(c, s, gains[s].knee) !== 0);
        return {
            kind: 'charm', player, slot: 'charm', item: c.item, level: c.level, skill: c.skill, owned: c.owned, cost: c.cost, path: c.path, note: c.note, limit, sum, net: sum - c.cost,
            payback: paysBack({ sum, cost: c.cost }) ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.breakEven)(change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }) : null, levelStart: !xpNow,
            skills: moved.map((s) => ({ skill: s, perLevel: gains[s].perLevel, low: gains[s].low, high: gains[s].high, mark: gains[s].mark, ahead: reach(c, s) - reach(null, s), perHour: then.get(c)[s] ?? 0, perHourNow: now[s] ?? 0 })),
        };
    };
    const pickOf = (x) => {
        const row = { ...rowOf(x), ops: [{ op: 'equip', player, slot: 'charm', item: x.c.item, level: x.c.level }], gain: 0, gainSe: 0, seeds: Math.max(...skills.map((s) => gains[s].seeds)) };
        // For the check on fresh seeds: the changes of level that make the player's state on a day, with this charm and with the worn one, and what the gains per level say of the two.
        const levelsOn = (day, rates) => Object.fromEntries(all.map((s) => [s, Math.min(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL, (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.levelOn)((0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.skillClock)(xp[s], rates[s] ?? 0), day, _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP))]));
        const opsOf = (lv) => all.filter((s) => lv[s] !== level(s)).map((s) => ({ op: 'level', player, skill: s, delta: lv[s] - level(s) }));
        const check = {
            cost: x.c.cost, payback: row.payback,
            states: (day) => [then.get(x.c), now].map((rates) => opsOf(levelsOn(day, rates))),
            line: (day) => { const a = levelsOn(day, then.get(x.c)), b = levelsOn(day, now); return skills.reduce((t, s) => t + gains[s].perLevel * (a[s] - b[s]), 0); },
        };
        return { row, check };
    };
    const { row, check } = best ? pickOf(best) : { row: null, check: null };
    const again = (fits) => { const x = chooseCharm(list.filter((y) => fits(y.cost))); return x ? pickOf(x) : null; };
    const others = [];
    for (const skill of new Set(cands.map((c) => c.skill))) {
        const mine = list.filter((x) => x.c.skill === skill && x !== best && !(best && best.c.skill === skill && affordable(x.cost))), top = mine.length ? mine.reduce((a, x) => (x.sum - x.cost > a.sum - a.cost ? x : a)) : null;
        if (top) others.push({ ...rowOf(top), notTaken: top.sum <= 0 ? 'noGain' : !paysBack(top) ? 'noPayback' : !affordable(top.cost) ? 'overBudget' : 'better' });
    }
    others.sort((a, b) => b.net - a.net);
    const mooOf = (charm) => {
        const c = charm && cands.find((x) => x.item === charm.item && x.level === charm.level);
        return moo && (0,_moopass_mjs__WEBPACK_IMPORTED_MODULE_4__.mooRow)({ player, cost: moo.cost, wisdom: moo.wisdom, rates: c ? then.get(c) : now, xp, gains: Object.fromEntries(skills.map((s) => [s, gains[s]])), limit, all, level: Object.fromEntries(all.map((s) => [s, level(s)])), levelStart: !xpNow });
    };
    return { row, check, again, moo: mooOf, others, gains: Object.fromEntries(skills.map((s) => [s, { ...gains[s], xp: xp[s], perHour: now[s] ?? 0 }])) };
}

// The days a charm is checked on: three up to its payback, where the day it pays back is settled, and three more, evenly spaced in ratio, up to the limit.
function checkDays(payback, limit) {
    const p = Math.min(limit, Math.max(3, payback || 0)), r = Math.cbrt(limit / p);
    return [...new Set([p / 3, p * 2 / 3, p, p * r, p * r * r, limit].map((d) => Math.max(1, Math.round(d))))].sort((a, b) => a - b);
}
// The pick measured for real, on runs it was not chosen on: on each of those days the player at the levels of that day with the charm, against the same player at the
// levels of that day with the worn one, the same seeds. Gains come in steps and do not stop where two measured steps suggest, so the sum and the payback day come from
// here; the gains per level only give the shape between two measured days. A block of seeds at a time, until what the charm earns up to the limit is above its price at
// the low end of its range, or not even at the high end.
// A check with `summed` (a week of MooPass) reads on each day what was earned by then, not that day's gain: its state's gain times `scale(day)`, and `line(day)` is that sum.
// The check gets `status` ('in', 'out', or 'unsettled' when `max` seeds cannot tell), `sum`, `sumErr`, `payback`, `paybackLow`, `paybackHigh` (null: not by the limit),
// `measured` ([{ day, gain, err }]), `seeds`, `hours`. Resolves to whether it is confirmed, or null on a stop.
async function confirmCharm(check, { measure, limit, block, max, hours, margin = 2 }) {
    const bar = Math.max(0, check.cost), days = checkDays(check.payback, limit), whole = Math.round(limit), line = Array.from({ length: whole }, (_, i) => check.line(check.summed ? i + 1 : i + 0.5));
    const read = async (k) => {
        const got = await Promise.all(days.flatMap((d) => check.states(d).map((ops) => measure(ops, k, hours))));
        if (got.some((x) => x === null)) return null;
        const seeds = Object.keys(got[0].samples), e = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_3__.errorsAt)(margin, seeds.length - 1), at = days.map((day, i) => { const scale = check.scale?.(day) ?? 1; return seeds.map((s) => scale * (got[2 * i].samples[s] - got[2 * i + 1].samples[s])); });
        // (the shape between two measured days: the line of the gains per level, at the size that fits what was measured)
        const on = days.map(check.line), fit = on.reduce((a, y, i) => a + y * mean(at[i]), 0) / (on.reduce((a, y) => a + y * y, 0) || 1), offs = at.map((v, i) => v.map((x) => x - fit * on[i]));
        // Per seed, the running sum at the end of each day.
        const sums = seeds.map((_, n) => {
            let sum = 0, j = 0;
            return line.map((x, i) => {
                const d = i + (check.summed ? 1 : 0.5);
                while (j < days.length - 1 && days[j] < d) j++;
                const from = j ? days[j - 1] : 0, was = j ? offs[j - 1][n] : 0, f = Math.min(1, (d - from) / (days[j] - from));
                const v = fit * x + was * (1 - f) + offs[j][n] * f;
                return check.summed ? v : (sum += v);
            });
        });
        const mid = line.map((_, i) => mean(sums.map((s) => s[i]))), err = line.map((_, i) => e * errorOf(sums.map((s) => s[i])));
        // The day from which the running sum stays at the cost or above it (0: it never stands below it).
        const dayOf = (f) => {
            if (!(f(whole - 1) >= check.cost)) return null;
            let i = whole - 1;
            while (i >= 0 && f(i) >= check.cost) i--;
            if (i < 0) return check.cost > 0 ? check.cost / f(0) : 0;
            return i + 1 + (check.cost - f(i)) / (f(i + 1) - f(i));
        };
        const sum = mid.at(-1), sumErr = err.at(-1), status = sum - sumErr > bar ? 'in' : sum + sumErr <= bar ? 'out' : 'unsettled';
        Object.assign(check, { status, seeds: seeds.length, hours, sum, sumErr, gain: 0, gainSe: 0, payback: status === 'out' ? null : dayOf((i) => mid[i]), paybackLow: dayOf((i) => mid[i] + err[i]), paybackHigh: dayOf((i) => mid[i] - err[i]), measured: days.map((day, i) => ({ day, gain: mean(at[i]), err: e * errorOf(at[i]) })) });
        return true;
    };
    for (let k = block, moved = 0; ;) {
        if (!await read(k)) return null;
        // It pays back on another day than the gains per level said: that day is measured too (twice at most).
        const p = check.payback === null ? 0 : Math.max(1, Math.round(check.payback));
        if (check.status === 'in' && p && moved < 2 && !days.some((d) => Math.abs(d - p) <= Math.max(1, 0.15 * p))) { days.push(p); days.sort((a, b) => a - b); moved++; continue; }
        if (check.status !== 'unsettled' || k + block > max) break;
        k += block;
    }
    return check.confirmed = check.status === 'in';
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
/* harmony import */ var _oneperslot_mjs__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ./oneperslot.mjs */ "./tools/whatif/oneperslot.mjs");
/* harmony import */ var _nearpick_mjs__WEBPACK_IMPORTED_MODULE_8__ = __webpack_require__(/*! ./nearpick.mjs */ "./tools/whatif/nearpick.mjs");
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_9__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
/* harmony import */ var _triggers_mjs__WEBPACK_IMPORTED_MODULE_10__ = __webpack_require__(/*! ./triggers.mjs */ "./tools/whatif/triggers.mjs");
/* harmony import */ var _src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_11__ = __webpack_require__(/*! ../../src/whatif/trigger-words.mjs */ "./src/whatif/trigger-words.mjs");
/* harmony import */ var _margin_mjs__WEBPACK_IMPORTED_MODULE_12__ = __webpack_require__(/*! ./margin.mjs */ "./tools/whatif/margin.mjs");
/* harmony import */ var _levers_skills_mjs__WEBPACK_IMPORTED_MODULE_13__ = __webpack_require__(/*! ./levers/skills.mjs */ "./tools/whatif/levers/skills.mjs");
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _books_mjs__WEBPACK_IMPORTED_MODULE_15__ = __webpack_require__(/*! ./books.mjs */ "./tools/whatif/books.mjs");
/* harmony import */ var _moopass_mjs__WEBPACK_IMPORTED_MODULE_16__ = __webpack_require__(/*! ./moopass.mjs */ "./tools/whatif/moopass.mjs");
/* harmony import */ var _charms_mjs__WEBPACK_IMPORTED_MODULE_17__ = __webpack_require__(/*! ./charms.mjs */ "./tools/whatif/charms.mjs");
/* harmony import */ var _loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__ = __webpack_require__(/*! ./loadoutsearch.mjs */ "./tools/whatif/loadoutsearch.mjs");
/* harmony import */ var _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__ = __webpack_require__(/*! ./loadoutparty.mjs */ "./tools/whatif/loadoutparty.mjs");
/* harmony import */ var _loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__ = __webpack_require__(/*! ./loadoutfinal.mjs */ "./tools/whatif/loadoutfinal.mjs");
/* harmony import */ var _ladder_mjs__WEBPACK_IMPORTED_MODULE_21__ = __webpack_require__(/*! ./ladder.mjs */ "./tools/whatif/ladder.mjs");
/* harmony import */ var _levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_22__ = __webpack_require__(/*! ./levers/shrines.mjs */ "./tools/whatif/levers/shrines.mjs");
/* harmony import */ var _budgets_mjs__WEBPACK_IMPORTED_MODULE_23__ = __webpack_require__(/*! ./budgets.mjs */ "./tools/whatif/budgets.mjs");
/* harmony import */ var _dominated_mjs__WEBPACK_IMPORTED_MODULE_24__ = __webpack_require__(/*! ./dominated.mjs */ "./tools/whatif/dominated.mjs");
/* harmony import */ var _bestinslot_mjs__WEBPACK_IMPORTED_MODULE_25__ = __webpack_require__(/*! ./bestinslot.mjs */ "./tools/whatif/bestinslot.mjs");
/* harmony import */ var _calibration_default_player_mjs__WEBPACK_IMPORTED_MODULE_26__ = __webpack_require__(/*! ../calibration/default-player.mjs */ "./tools/calibration/default-player.mjs");
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_27__ = __webpack_require__(/*! ./stylefit.mjs */ "./tools/whatif/stylefit.mjs");
/* harmony import */ var _progress_mjs__WEBPACK_IMPORTED_MODULE_28__ = __webpack_require__(/*! ./progress.mjs */ "./tools/whatif/progress.mjs");
/* harmony import */ var _rowfigures_mjs__WEBPACK_IMPORTED_MODULE_29__ = __webpack_require__(/*! ./rowfigures.mjs */ "./tools/whatif/rowfigures.mjs");
/* harmony import */ var _stageruns_mjs__WEBPACK_IMPORTED_MODULE_30__ = __webpack_require__(/*! ./stageruns.mjs */ "./tools/whatif/stageruns.mjs");
/* harmony import */ var _shortlook_mjs__WEBPACK_IMPORTED_MODULE_31__ = __webpack_require__(/*! ./shortlook.mjs */ "./tools/whatif/shortlook.mjs");
/* harmony import */ var _src_whatif_minGain_mjs__WEBPACK_IMPORTED_MODULE_32__ = __webpack_require__(/*! ../../src/whatif/minGain.mjs */ "./src/whatif/minGain.mjs");
/* harmony import */ var _src_whatif_seals_mjs__WEBPACK_IMPORTED_MODULE_33__ = __webpack_require__(/*! ../../src/whatif/seals.mjs */ "./src/whatif/seals.mjs");
/* harmony import */ var _level_mjs__WEBPACK_IMPORTED_MODULE_34__ = __webpack_require__(/*! ./level.mjs */ "./tools/whatif/level.mjs");
/* harmony import */ var _sure_mjs__WEBPACK_IMPORTED_MODULE_35__ = __webpack_require__(/*! ./sure.mjs */ "./tools/whatif/sure.mjs");
/* harmony import */ var _lastlook_mjs__WEBPACK_IMPORTED_MODULE_36__ = __webpack_require__(/*! ./lastlook.mjs */ "./tools/whatif/lastlook.mjs");
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__ = __webpack_require__(/*! ../../src/whatif/figure.mjs */ "./src/whatif/figure.mjs");
/* harmony import */ var _refine_mjs__WEBPACK_IMPORTED_MODULE_39__ = __webpack_require__(/*! ./refine.mjs */ "./tools/whatif/refine.mjs");
/* harmony import */ var _queue_mjs__WEBPACK_IMPORTED_MODULE_40__ = __webpack_require__(/*! ./queue.mjs */ "./tools/whatif/queue.mjs");
/* harmony import */ var _buyer_mjs__WEBPACK_IMPORTED_MODULE_41__ = __webpack_require__(/*! ./buyer.mjs */ "./tools/whatif/buyer.mjs");
/* harmony import */ var _options_mjs__WEBPACK_IMPORTED_MODULE_42__ = __webpack_require__(/*! ./options.mjs */ "./tools/whatif/options.mjs");
/* harmony import */ var _runkey_mjs__WEBPACK_IMPORTED_MODULE_43__ = __webpack_require__(/*! ./runkey.mjs */ "./tools/whatif/runkey.mjs");
/* harmony import */ var _src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__ = __webpack_require__(/*! ../../src/whatif/dungeon.mjs */ "./src/whatif/dungeon.mjs");
/* harmony import */ var _zone_arg_mjs__WEBPACK_IMPORTED_MODULE_45__ = __webpack_require__(/*! ./zone-arg.mjs */ "./tools/whatif/zone-arg.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_46__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_47__ = __webpack_require__(/*! ../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json */ "./src/combatsimulator/data/abilitySlotsLevelRequirementList.json");
// The what-if search, as a function (docs/codebase/whatif-runner.md): rounds that keep refining every single change still in contention (two pools,
// K leaders each, readings on fresh seeds for the leaders), greedy stacking with a pick check on fresh seeds, one confirmation. It was tools/whatif/optimize.mjs; that file is now the Node shell (command line, files, forked run processes).
// This file imports no fs, process, os or child_process, so any shell can drive it. A shell hands it:
//   settings  { flags, argsText, jobs, pricesFile, pricesKey, setupsDir, simVersion }: the flags as data (options.mjs; the flags are listed in optimize.mjs),
//             the command line for the report, the run processes to use, the price snapshot's name (opaque; the run processes read it) and
//             its name in the result, the setups folder name (opaque, passed to the run processes), the version of the simulation the runs are made with
//             (simversion.cjs, in the run keys and in the result; null when a scenario answers the runs)
//   seams     { data, store, pool, sink, stop, hash, sim }:
//     data   { setups, market, pricesTimestamp, exportData, userTrig }: the party, the price snapshot, the exporter JSON, the user's trigger candidates
//     store  load() yields every saved run record (a sync or an async iterable); put(record) saves one; readAux(name) / writeAux(name, value) keep need.json, probe.json and presses.json;
//            each may answer a value or a promise of it: the core awaits every call (the Node store is synchronous, the page's IndexedDB store is not)
//     pool   run(task) resolves with the run's result { variant, seed, wallSeconds, checkpoints }, or null once drop() (the runs in flight) or kill() (the pool) ended it
//     sink   progress(p), partial(snapshot), round(r), stopped(snapshot, { replay }) (replay: this call made no run of its own, so a report already there says more and stays), final(snapshot, markdown) -> where the markdown went
//     stop   { requested, done }: requested is true once the user asked to stop; done is 'accept' or 'skip' once he pressed one of the two stage buttons (the race stage running now ends at once, its runs in flight ended: Accept with its pick taken as it is; Skip with a pool that has no lock left unchanged); press(mode) is the core's (set by main()): the shell calls it on a press, never sets done itself; breathe(), optional, lets the shell's messages in (a 'stop' is only read between two pieces of work): the core awaits it inside its long work
//     hash   sha1 hex of a text (the run keys)
//     sim    { probeRun, measureNeed, measureAbility, zoneMonsters, buildDtos, priceRun, runValue }: the engine's own functions (priceRun(checkpoint): a run's checkpoint with its
//            money at this search's prices, engine-pure.mjs priceCheckpoint; probeRun: the trigger counter's run, tools/whatif/probe.mjs; it
//            answers only plain numbers, so a page worker can run it); the core awaits every call that simulates (zoneMonsters, priceRun and runValue run none and answer at once); runValue(zone, tier, { cowbells }): one finished dungeon run's value at the search's prices (dungeonRun's perRun, engine-pure.mjs; asked for a dungeon only); enhanceBar, optional, replaces bestinslot.mjs's (a synthetic scenario with enhanceAny)
// Resolves with { stopped } (stopped: the search ended early, every finished run is in the store, the same call resumes).












 // the one ±

 // houses, abilitylevels, books (phase 3)
 // the books stage: ability books and switches, judged by the measuring loop
 // a week of MooPass, judged as a charm is
 // the charms stage: another charm, judged by the levels it brings
 // the loadout stage: whole ability sets
 // a dungeon's: the whole party, its auras first
 // its best ones at the character's real levels, with books

 // guild shrines






 // what the window's rows open on, beside the race records
 // the runs each stage has made, over its races and a resume
 // the short first look of the coffee stage


 // how sure the search must be: one level for its ranges, its cuts and its checks




// A count with its noun, singular for 1 ("1 run", "2 runs").
const nOf = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;




 // the run key, shared with the places look (look.mjs)
 // a dungeon run's value, its goals and the failed-runs rule
 // --zone checked against the game's combat zones (Git Bash path conversion undone)
 // the game maps of the set the rules setting picks

const itemDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_46__.gameMap)('itemDetailMap'), abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_46__.gameMap)('abilityDetailMap'), combatStyleDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_46__.gameMap)('combatStyleDetailMap');

async function main(settings, seams) {
    const { data, store: runStore, pool: runPool, sink: outSink, stop: stopSignal, hash, sim } = seams;
    const { probeRun, measureNeed, measureAbility, zoneMonsters, buildDtos, priceRun, xpPerBase, wisdomOf, enhanceBar: barOf = _bestinslot_mjs__WEBPACK_IMPORTED_MODULE_25__.enhanceBar } = sim;
    const arg = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_42__.makeArg)(settings.flags);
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
    // round (the stage's round), phase: 'look' | 'search' | 'reading' (it ended that phase's runs in flight) | 'end' (read once the round was in) }. A resume (the same
    // search's folder) replays each one at the same point through stop.press, the live press's own path; a new search has its own folder and reads none.
    const presses = (await runStore.readAux?.('presses.json')) ?? [];

    const ownGoal = arg('goal', 'profit');
    let goal = ownGoal; // what the running stage ranks by: the search's goal, or in a dungeon a party can hardly finish 'wave' (rankBy, src/whatif/dungeon.mjs measureOf)
    const errorRule = arg('error', 'unpaired'); // design revision 6
    const baseMult = Number(arg('base-mult', errorRule === 'unpaired' ? 4 : 1));
    const level = (0,_level_mjs__WEBPACK_IMPORTED_MODULE_34__.levelOf)(arg('sure', null)); // --sure, in %: what follows is its value unless the flag of its own is given; none: the levels from before it
    const z = arg('z', null) === null ? level.z : Number(arg('z')), zMany = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.errorsAt)(z), checkMax = level.checkMax; // the check's errors (by the runs read: errorsAt), those of very many runs, and the most seeds of a check
    // The smallest gain worth showing (sure.mjs): a change whose best case is under it leaves the race (barsOf), and a check stops on 'too small to matter' once its whole range is under this % of the buyer's own profit
    // per day (of the party figure on another goal), measured on the check's own base arm (freshRead). 0 = no change is ruled out as too small, and only a loss ends a check early.
    const minGainPct = Number(arg('min-gain-pct', _src_whatif_minGain_mjs__WEBPACK_IMPORTED_MODULE_32__.MIN_GAIN_PCT));
    if (!(minGainPct >= 0)) throw new Error('--min-gain-pct: a share of the buyer\'s own profit per day, in %, 0 or more');
    // The search that keeps refining (anytime-search-design.md). Every number below is a named option with the design's proposed value;
    // none is decided (the report lists them as open). Unit of work: one seed of `unit-hours` (50). Round 1 gives every candidate
    // `first-seeds` (2) seeds; each later round gives every candidate still in contention `round-seeds` more.
    let unitH = Number(arg('unit-hours', 50)); // (a race with its own run length, a dungeon's loadouts, has it here while it runs)
    const firstK = Number(arg('first-seeds', 2));
    const roundSeeds = Number(arg('round-seeds', 1));
    const leadersK = Number(arg('leaders', 10)); // K leaders per pool
    const pauseMult = Number(arg('pause-mult', level.pauseMult)); // errors: a candidate is paused when its upper bound at this many errors is below the leaders' line
    const coverage = Number(arg('coverage', level.coverage)); // the displayed range is a t range at this coverage
    const lastLookOn = arg('last-look', 'on') !== 'off'; // the far jumps set aside by the payback limit are measured once more before the search ends (off: for the tests and measurements)
    const nearRuns = Number(arg('near-runs', level.nearRuns)); // a change whose range is still on both sides of the smallest gain worth showing after this many runs stops being measured (rounds.mjs stopNear; 0 = never)
    const readStep = Number(arg('reading-step', 2)); // reading seeds added per leader per round (0 = none)
    const readMin = Number(arg('reading-min', 8)); // a leader with fewer reading seeds is shown as too few
    const lockRule = String(arg('lock-rule', 'both')); // 'both': the elimination rule's last candidate standing whose reading seeds pass the pick check; 'reading': the pick check only
    const aheadRounds = Number(arg('ahead', 4)); // rounds run ahead of the pending decision, only by threads its own runs leave free (queue.mjs; 0 = none)
    const frontFirst = Number(arg('leaders-first', 1)) > 0; // the last decision's leaders get their next run before the other changes (rounds.mjs leadersFirst; 0 = the order the changes were built in)
    const look = (0,_shortlook_mjs__WEBPACK_IMPORTED_MODULE_31__.lookOptions)(arg, { unitH }); // the short first look before round 1 of a race that asks for one (the drinks): --look-runs (5, 0 = none) runs of --look-hours (2)
    const fillKeep = Number(arg('fill-keep', _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.FILL_KEEP)); // (a dungeon) the foods or coffee sets of a player that race after their short look
    const maxRounds = Number(arg('max-rounds', 0)); // rounds per race (0 = no limit: the search ends by stop, --max-minutes, or when nothing can still help)
    const finK = Number(arg('confirm-seeds', level.confirmSeeds)); // seeds of the pick check, the foods and drinks confirmation, the final confirmation (and a trigger refinement's judgement)
    const finH = Number(arg('confirm-hours', (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.dungeonOf)((0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_46__.gameMap)('actionDetailMap')[(0,_zone_arg_mjs__WEBPACK_IMPORTED_MODULE_45__.zoneOf)(arg('zone', '/actions/combat/infernal_abyss'))]) ? 50 : 300)); // their hours per seed: the old last stage's, so a pick is measured as it was before the rounds search (the race itself runs at unit-hours); 50 in a dungeon, whose runs are steadier
    if (!(firstK >= 2 && roundSeeds >= 1 && leadersK >= 1 && pauseMult > 0 && coverage > 0 && coverage < 1 && readStep >= 0 && nearRuns >= 0 && aheadRounds >= 0 && ['both', 'reading'].includes(lockRule))) throw new Error('rounds options: --first-seeds >= 2, --round-seeds >= 1, --leaders >= 1, --pause-mult > 0, 0 < --coverage < 1, --reading-step >= 0, --ahead >= 0, --lock-rule both|reading');
    if (errorRule === 'unpaired' && firstK < 2) throw new Error('unpaired rule: at least 2 runs per variant');
    const stages = [{ k: firstK, h: unitH }]; // the one fixed stage left: round 1, today's screen
    const fin = { k: finK, h: finH }; // the measurement of the pick checks, the confirmation and the trigger refinement
    const booksFirstH = Number(arg('books-first-hours', _books_mjs__WEBPACK_IMPORTED_MODULE_15__.BOOKS_FIRST_HOURS)); // the books stage's first block: hours per seed (books.mjs; more only where a row is unsettled, up to --confirm-hours)
    if (!(booksFirstH > 0)) throw new Error('--books-first-hours must be above 0');
    const keep = [];
    const players = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_42__.list)(arg('players', null) ?? (0,_calibration_default_player_mjs__WEBPACK_IMPORTED_MODULE_26__.defaultPlayer)(data.setups.map((s) => s.name)));
    // With no --max-up, the upgrades are every level the market sells above the worn one (+1 to +3 with no ask listed apart as no
    // seller); with no --swap-levels, the swaps are every level of the new item the market sells (prices.mjs upgradeLevels,
    // swapLevelsOf). Either option given keeps its old meaning: +1 to +max-up (3); the given levels (0 and the worn level).
    const maxUp = Number(arg('max-up', 3));
    const upAllListed = arg('max-up', null) == null;
    const swapsOn = arg('swaps', true) !== false;
    const swapLevels = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_42__.list)(arg('swap-levels', '0,same'));
    const swapAllListed = arg('swap-levels', null) == null;
    const onlySlots = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_42__.list)(arg('slots', null));
    const onlyCands = (0,_options_mjs__WEBPACK_IMPORTED_MODULE_42__.list)(arg('only-candidates', null));
    const maxSteps = Number(arg('max-steps', 20));
    const jobs = settings.jobs;
    const maxMinutes = Number(arg('max-minutes', Infinity));
    const confirmOffset = Number(arg('confirm-seed-offset', 10000));
    // The pick check (confirmPick): seeds above the final confirmation's block (10001..20000), blocks of SURE_BLOCK per arm, at most checkMax.
    const sureOffset = confirmOffset + 10000;
    const buyOffset = sureOffset + 20000; // the seeds a loadout is checked on before it is bought (the pick check's chose it)
    const lookOffset = sureOffset + 10000; // the seeds of the short first look's runs (shortlook.mjs), a block of their own
    const partyOffset = lookOffset + 10000; // the seeds a dungeon's loadouts are chosen on in their final check: the pick check that follows reads its own, so a lucky choice does not confirm itself (buyOffset's block too: a search has the one check or the other, never both)
    const setupsDir = settings.setupsDir, pricesFile = settings.pricesFile;
    const options = (0,_runkey_mjs__WEBPACK_IMPORTED_MODULE_43__.runOptions)({ comdrop: Number(arg('comdrop', 20)), comexp: Number(arg('comexp', 20)), moopass: arg('moopass', false) === true, seals: (0,_src_whatif_seals_mjs__WEBPACK_IMPORTED_MODULE_33__.parseSeals)(arg('seals', null), data.setups.map((s) => s.name)), tier: Number(arg('tier', 4)), zone: (0,_zone_arg_mjs__WEBPACK_IMPORTED_MODULE_45__.zoneOf)(arg('zone', '/actions/combat/infernal_abyss')), cowbells: arg('cowbells', false) === true }, pricesFile);
    // A dungeon (docs/codebase/whatif-dungeons.md): its tiers and party size are the game data's; two goals of its own; --tokens zero counts its tokens as 0.
    const dungeon = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.dungeonOf)((0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_46__.gameMap)('actionDetailMap')[options.zone]), dungeonName = options.zone.split('/').pop();
    const tieRuns = Number(arg('tie-runs', dungeon ? finK : 0)); // (a dungeon) changes of one player still standing together after this many runs each count as tied (rounds.mjs tieOf; 0 = only by the tie width): the pick check has no more
    const tokens = String(arg('tokens', 'shop'));
    if (!['profit', 'exp', ..._src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.DUNGEON_GOALS].includes(goal)) throw new Error(`unknown goal ${goal}; goals: profit, exp, and in a dungeon ${_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.DUNGEON_GOALS.join(', ')}`);
    if (!dungeon && _src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.DUNGEON_GOALS.includes(goal)) throw new Error(`--goal ${goal} is for a dungeon; ${dungeonName} is none`);
    if (!_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.TOKEN_VALUES.includes(tokens)) throw new Error(`--tokens: ${_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.TOKEN_VALUES.join(' or ')}`);
    if (goal === 'tokens' && tokens === 'zero') throw new Error('--goal tokens with --tokens zero: every token would be worth 0');
    if (dungeon && !(options.tier >= 0 && options.tier <= dungeon.maxTier)) throw new Error(`${dungeonName} has tiers 0 to ${dungeon.maxTier}, not ${options.tier}`);
    if (dungeon && data.setups.length > dungeon.maxPartySize) throw new Error(`${dungeonName} takes up to ${dungeon.maxPartySize} players, not ${data.setups.length}`);
    const LEVERS = ['equip', 'foods', 'drinks', 'owned', 'abilities', 'order', 'triggers', 'skills', ..._levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.LEVER_NAMES, 'charms', 'shrines', 'loadout'];
    const ALL_LEVERS = LEVERS.filter((l) => l !== 'loadout'); // `all`: every lever but the loadout search, while 'abilities' and 'order' still are levers of their own
    const shrineOpts = { cap: (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_22__.parseCap)(arg('shrine-cap', null)), steps: (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_22__.parseSteps)(arg('shrine-steps', null)) }; // the guild's shrine levels (null = the game's maximum; a number = every shrine; else { <slug>: level }) and the jumps
    const skillOpts = { maxUp: Number(arg('skill-up', 2)), left: (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_13__.parseSkillLeft)(arg('skill-left', null)), items: itemDetailMap, styles: combatStyleDetailMap };
    // `pairs` is no longer a lever (the foods and drinks race tries whole combinations): an old command line or request that names it still runs, the name is ignored.
    // `consumables`, the one lever the foods and the drinks were before they were split, is read as both (an old command line, request or saved search).
    const levers = new Set(String(arg('levers', 'equip')).split(',').flatMap((x) => (x === 'all' ? ALL_LEVERS : x.trim() === 'consumables' ? ['foods', 'drinks'] : [x.trim()])).filter((x) => x !== 'pairs'));
    for (const l of levers) if (!LEVERS.includes(l)) throw new Error('unknown lever ' + l + '; levers: ' + LEVERS.join(','));
    // The loadout search (loadoutsearch.mjs) works its trigger values out from the place's monsters.
    const loadoutMonsters = levers.has('loadout') ? zoneMonsters(options.zone, options.tier) : null;
    const loadoutRule = { keep: Number(arg('loadout-keep', _loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__.KEEP)), maxRuns: Number(arg('loadout-runs', _loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__.MAX_RUNS)), tankSets: Number(arg('loadout-tank-sets', _loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__.TANK_SETS)) };
    if (!(loadoutRule.keep >= 1 && loadoutRule.tankSets >= 1 && loadoutRule.maxRuns >= firstK)) throw new Error('loadout options: --loadout-keep >= 1, --loadout-tank-sets >= 1, --loadout-runs >= --first-seeds');
    // --export: the old single character export (an object with its `name`), or a map { "<player name>": <that player's export> }.
    // Levers that need a player's export never block a search: that player is skipped by the lever (result.skippedNoExport).
    const exportData = data.exportData ?? null;
    const exportMap = exportData && typeof exportData.name !== 'string' ? exportData : null;
    let budget = null, budgetSource;
    const budgetList = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.parseBudgetList)(arg('budgets', null) === true ? null : arg('budgets', null));
    if (arg('budget', null) !== null) { budget = Number(arg('budget')); budgetSource = 'typed'; }
    else if (exportData && !exportMap) { budget = exportData.coin; budgetSource = 'exporter coin'; if (!(budget >= 0)) throw new Error('exporter JSON has no coin'); }
    else if (Object.keys(budgetList).length) budgetSource = 'per player';
    else throw new Error('--budget, --budgets or --export required');
    if (Object.keys(budgetList).length && budget != null) budgetSource = `per player, else ${budgetSource}`;
    const budgets = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.resolveBudgets)(players, budgetList, budget ?? NaN);
    const maxPayback = Number(arg('max-payback', 0));
    if (!(maxPayback >= 0)) throw new Error('--max-payback: a number of days, 0 for no limit');

    const [probeK, probeH] = String(arg('probe', '1x50')).split('x').map(Number);
    const trigOpts = { owners: (0,_options_mjs__WEBPACK_IMPORTED_MODULE_42__.list)(arg('trigger-owners', null)), fixed: (0,_options_mjs__WEBPACK_IMPORTED_MODULE_42__.list)(arg('trigger-fixed', null)), charging: levers.has('triggers') && (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.zoneCharges)(loadoutMonsters ?? zoneMonsters(options.zone, options.tier)) };
    const userTrig = data.userTrig ?? {};
    let probeStore = null; // set by probeBase() before candidates are built
    let needStore = null; // set by needBase() before candidates are built: the party's food need per player (foodfill.mjs)
    const metric = (cp) => (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.goalFigure)(cp, goal);
    // A stored checkpoint as this search reads it: a dungeon's tokens at 0 when the setting says so (the store always holds them at their shop trade).
    const asRead = (cp) => (dungeon && tokens === 'zero' ? (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.tokensAtZero)(cp, _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.MARKET_TAX) : cp);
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
    const stageRuns = (0,_stageruns_mjs__WEBPACK_IMPORTED_MODULE_30__.createStageRuns)();
    let noDrops = 0; // the stored runs left out because they hold no drops (put)
    for await (const r of runStore.load()) { put(r); stageRuns.load(r.key + '#' + r.seed, r); if (r.shared) show(r.key, r.seed); }
    if (noDrops) console.log(`${noDrops} stored runs hold no drops (made before runs kept them) and cannot be priced: they are not read, and what this search needs of them is run again`);
    // The runs the record held when this process started (a resume's runs kept from before the stop): ensure() counts the ones a batch asks for (progress.runsKept).
    const fromRecord = new Set(cache.keys());
    // A resumed search's elapsed time goes on from where it stopped: the time the search's folder recorded (its last progress.json) plus this process's own.
    const elapsedBefore = Number((await runStore.readAux?.('progress.json'))?.elapsedSeconds) || 0;
    // A run's checkpoint as the search reads it: its money at this search's prices, whatever it was made at (the drops stay in the store).
    function valued(raw) { const { loot, ...cp } = priceRun(raw); return asRead(cp); }
    function put(r) {
        const id = r.key + '#' + r.seed;
        const prev = cache.get(id);
        if (dungeon && r.checkpoints.some((cp) => cp.dungeon?.wave === undefined)) return; // a dungeon run stored before its waves were counted, or before runs were valued (its profit then counted the monsters' loot)
        if (settings.simVersion && r.checkpoints.some((cp) => !cp.loot)) { noDrops++; return; } // stored before runs kept their drops: it cannot be priced, so it is made again, never read at its old money
        const byHours = {};
        for (const cp of r.checkpoints) byHours[Math.round(cp.simHours)] = valued(cp);
        // Two records of one id are the same run at two lengths: the longer one counts, with the checkpoints of both. A record an earlier version made at
        // other stage hours is longer than a run asked for now, and may lack its checkpoint.
        const { wallSeconds, hours } = prev && prev.hours >= r.hours ? prev : r;
        cache.set(id, { wallSeconds, hours, byHours: { ...byHours, ...prev?.byHours } });
    }
    function show(key, seed) {
        if (!seedIndex.has(key)) seedIndex.set(key, new Set());
        seedIndex.get(key).add(seed);
    }
    // The search asks for these runs: the ones in the cache count from here, the others once they land (ensure).
    function askFor(reqs) {
        for (const r of reqs) { const key = keyOf(r.ops), id = key + '#' + r.seed; asked.add(id); if (cache.has(id)) show(key, r.seed); }
    }
    // No price stands in the key: put() prices every run, stored or new, at this search's prices (runkey.mjs).
    const keyOptions = (0,_runkey_mjs__WEBPACK_IMPORTED_MODULE_43__.keyOptionsOf)(options, _gameData_mjs__WEBPACK_IMPORTED_MODULE_46__.RULES, settings.simVersion); // a test-rules run never matches a live one (runkey.mjs)
    // The snapshot's own time (marketplace.json timestamp, seconds) and where it came from, for result.json (not in the key).
    // "committed": a file of tools/calibration (the repo's saved snapshot); "snapshot": any other file, such as the one the
    // runner saves from the window's request.
    const pricesStamp = data.pricesTimestamp;
    const pricesMeta = { pricesTimestamp: Number.isFinite(pricesStamp) ? pricesStamp : null, pricesSource: settings.pricesKey.startsWith('tools/calibration/') ? 'committed' : 'snapshot' };
    const keys = new Map(); // the ops as text -> their run key: a round asks for the key of every seed it reads, and the rounds ahead ask again
    // The one run key (runkey.mjs): the places look keys its runs the same way.
    const keyOf = (ops) => { const s = JSON.stringify(ops); let k = keys.get(s); if (k === undefined) keys.set(s, k = (0,_runkey_mjs__WEBPACK_IMPORTED_MODULE_43__.runKey)(hash, setups0, ops, keyOptions)); return k; };
    const BOOK_LEVERS = ['abilitylevels', 'books'], partyOn = levers.has('loadout') && !!dungeon, fillsOn = !!dungeon && ['foods', 'drinks'].some((k) => levers.has(k)), finalOn = levers.has('loadout') && goal === 'profit' && !partyOn, charmStageOn = levers.has('charms') && goal === 'profit', booksOn = (BOOK_LEVERS.some((l) => levers.has(l)) || finalOn) && goal === 'profit'; // the books stage and the loadouts' final check (profit goal only: their rule is the payback)
    const allHours = [...new Set([...stages.map((s) => s.h), fin.h, ...(partyOn || fillsOn ? [_loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.LOOK.hours, _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.RACE_HOURS] : []), ...(partyOn ? _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.PARTY_SCHEDULE.map((x) => x.h) : []), ...(booksOn || charmStageOn ? (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_21__.precisions)({ firstHours: booksFirstH, fullHours: fin.h }).map((x) => x.h) : [])])].sort((a, b) => a - b);
    let stoppedByTime = false;
    const wallLog = [], wallSum = { h: 0, s: 0 }; // per run actually made in this invocation, and the sums of their sim. hours and wall seconds (every progress message reads them)
    // The stage a run made now is of (stageruns.mjs): the race's, else the part that is reported; none while a Change is under check (its runs count on the check).
    let raceStage = null;
    const stageNow = () => raceStage ?? (checkCtx ? null : progress.stage);

    // ---- Progress (delivery design section 3): the stage, candidates left, runs of the current batch, seconds per run
    // measured, and the batch's time left from the measured core-seconds per sim hour. The batch is one stage (the
    // screen, a halving, a greedy step, the confirmation); later stages are not in etaSeconds (etaScope: 'stage').
    const progress = { coverage, stage: 'start', candidatesLeft: null, runsDone: 0, runsPlanned: 0, secondsPerRun: null, etaSeconds: null, etaScope: 'stage', elapsedSeconds: 0 };
    let batch = { hoursLeft: 0, wall: 0, done: 0 };
    // The runs of the pick checks, counted as distinct runs (a run is one arm on one seed; a run counted once is never counted again, a
    // cached run is done when it is counted): planned never drops and done never exceeds it. Shown as the part "Confirming the picks".
    // The same counts take every run of a Change's work between its race's end and its pick being taken or left out (checkOn, below): the trigger refinement,
    // the refined change's measurement, the original base the first step's single rows need, a budget-group race; a run is done once (doneIds).
    const sure = { planned: 0, done: 0, counted: new Set(), doneIds: new Set() };
    let partsTracker = null; // stacked parts (progress.mjs), created once the candidates are known
    const STAGE_FIELDS = ['round', 'phase', 'stageCandidates', 'stageContending', 'stagePaused', 'stageAcceptable', 'stageSeparate', 'stageDropped', 'stageNear', 'stageBack', 'stageLastLook', 'stageRuns', 'stageSimHours', 'roundsAhead', 'runsAhead', 'runsEnded', 'roundsBefore', 'stageEnded', 'stageSkipped', 'stageToCheck']; // the progress fields of a race stage
    // The end mark of a race stage outlives the race: the pick checks that follow report under the same stage name, and the row must stay done (no
    // stage buttons) through them. It goes when the next race starts, and at the confirmation and the end (they carry no stage field).
    // stageToCheck: whether the ended race left something to check (a check that fails takes it up again); false once that is over, so the row is done for good.
    const STAGE_END = ['stageEnded', 'stageSkipped', 'stageToCheck'];
    let notConfirmedList = null; // result.notConfirmed once the report exists (read by report())
    let stageCtx = null; // the race stage's own counters (race() sets it, clears it at the stage's end): added to every progress message of the stage
    // The check of a Change (checkOn): while it is set, every progress message is that Change's check (stage 'confirming picks', checkingStage its race stage),
    // whatever runs, so its row reads "Checking the winner" with these runs counted, never "Done", until the pick is taken or left out (checkOff).
    let checkCtx = null;
    const checkOff = () => { checkCtx = null; if (progress.stageToCheck) progress.stageToCheck = false; };
    function report(patch = {}) {
        if (patch.stage === 'base' || patch.stage === 'confirmation' || patch.stage === 'done') for (const k of STAGE_END) delete progress[k];
        if (patch.stage === 'confirmation' || patch.stage === 'done' || patch.stage === 'stopped') checkOff();
        // A part that is no race counts its runs over all its batches, from what it had before a stop (ensure).
        if (patch.stage && patch.stage !== progress.stage && !stageCtx && !checkCtx) progress.runsDone = progress.runsPlanned = stageRuns.of(patch.stage).runs;
        Object.assign(progress, patch, stageCtx ? stageCtx() : {}, checkCtx ?? {});
        // A first look announces itself before its runs are asked for: what the stage already had (a resume) stays on its row.
        if (patch.look && !stageCtx && !checkCtx) { progress.runsDone = stageRuns.of(patch.stage).runs; progress.runsPlanned = Math.max(progress.runsPlanned, progress.runsDone); }
        const wall = wallSum.s, hours = wallSum.h;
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
    const taskOf = (key, r) => ({ variant: key, ops: r.ops, seed: r.seed, options, setupsDir, tag: r.tag, h: r.h, checkpoints: allHours.includes(r.h) ? allHours.filter((x) => x <= r.h) : [r.h] });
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
    const queue = (0,_queue_mjs__WEBPACK_IMPORTED_MODULE_40__.createRunQueue)({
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
            const made = stageRuns.land(id, stageNow(), t.h);
            if (made) rec.made = made;
            save(rec);
            put(rec);
            if (asked.has(id)) show(t.variant, t.seed); else madeAhead.add(id);
            wallLog.push({ tag: t.tag, h: t.h, wallSeconds: res.wallSeconds }); wallSum.h += t.h; wallSum.s += res.wallSeconds;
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
            if (cache.get(id)?.byHours[r.h]) { if (fromRecord.has(id)) stageRuns.take(id, stageNow(), r.h); continue; }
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
        if (!stageCtx && !checkCtx) { // a part that is no race: its batches add up, and what it kept is of the same count
            const { runs } = stageRuns.of(progress.stage), had = stageRuns.keptOf(progress.stage);
            if (had > 0) progress.runsKept = { kept: had, total: runs + tasks.length, stage: progress.stage, round: null };
            else delete progress.runsKept;
            report({ runsDone: runs, runsPlanned: runs + tasks.length });
        } else report({ runsDone: (more ? progress.runsDone : 0) + early, runsPlanned: (more ? progress.runsPlanned : 0) + early + tasks.length });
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
    const diffStat = (vs, bs, same) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.diffStat)(vs, bs, errorRule, same);
    // The base's figure per user and its margin at the search's coverage, from the party's figure of each seed (null with one seed).
    const baseFigure = (xs) => { const n = xs.length, m = xs.reduce((a, x) => a + x, 0) / n; return { basePerUser: m / setups0.length, basePm: (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_12__.halfWidth)(Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1) / n) / setups0.length, n - 1, coverage) }; };
    // The buyer's own payback in days: the price over (his share of the loot gain per user minus the change in his own supplies
    // spend); null unless that net and the price are above 0.
    const paybackOwnOf = (cost, sharedPerUser, supplies) => (goal === 'profit' ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(cost, sharedPerUser - supplies) : null);
    // The payback limit the picks are held to: the profit goal only (the other goals have no buyer's gain: 0 there, no limit).
    // The Payback limit the search applies (days): the user's, or with none (0) the horizon, HORIZON_DAYS (5 years: "no limit" is a cap of 5 years,
    // past which market prices alone have moved too far for a payback to mean anything). result.options.maxPaybackDays keeps the user's own value.
    const askedLimit = ownGoal === 'profit' ? (maxPayback > 0 ? maxPayback : _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.HORIZON_DAYS) : 0;
    let payLimit = askedLimit;
    function rankBy(g) { goal = g; payLimit = g === ownGoal ? askedLimit : 0; }
    // A dungeon only: how the setup `ops` does, from every run of it so far ({ share, wave }, null with none), and ranking by what fits it (a comparison has one measure for both sides).
    const doneSoFar = (ops) => { const key = keyOf(ops), cps = [...(seedIndex.get(key) ?? [])].map((s) => { const by = cache.get(key + '#' + s)?.byHours; return by && by[Math.max(...Object.keys(by).map(Number))]; }).filter(Boolean); return cps.length ? (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.runsOf)(cps) : null; };
    const rankFor = (ops) => { const r = dungeon ? doneSoFar(ops) : null; if (r) rankBy((0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.measureOf)(ownGoal, [{ rows: [r], keep: 1 }])); };
    const rankedBy = {}; // stage -> what ranked it (result.rankedBy, a dungeon only)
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

    // ---- The pick check (each pick is confirmed before it joins the chain) ----
    // A pick is re-measured on fresh seeds (sureOffset + 1..) against the chain's state at that moment: the arm "chain so far" (baseOps)
    // and the arm "chain + this pick", the same seeds on both. The same seeds block serves every step, so one step's "chain + pick" arm
    // is the next step's "chain so far" arm and the run cache gives it for free.
    const sureSeeds = (k) => Array.from({ length: k }, (_, i) => sureOffset + i + 1);
    // The reading of k seeds per arm, by the search's own rules (the error rule, acceptBoth): the party's shared gain and the buyer's net.
    function freshRead(baseOps, c, k, h) {
        const vOps = [...baseOps, ...c.ops], seeds = sureSeeds(k), n = setups0.length;
        const vcp = seeds.map((s) => cpOf(vOps, s, h)), bcp = seeds.map((s) => cpOf(baseOps, s, h));
        let gain, se, df, net, netSe, netDf, accepted;
        if (goal === 'profit') {
            ({ gain, se, df } = diffStat(vcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf), bcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)));
            ({ net, se: netSe, df: netDf } = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.buyerNet)(vcp, bcp, c.player, n, errorRule, z));
            accepted = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.acceptBoth)(gain, se, net, netSe, z, df, netDf);
        } else {
            ({ gain, se, df } = diffStat(vcp.map(metric), bcp.map(metric)));
            accepted = gain > 0 && gain >= (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.errorsAt)(z, df) * se;
        }
        // The smallest gain worth showing, in the deciding figure's unit (sure.mjs `floor`): the elimination bar's own function (barsFrom) at
        // minGainPct on this reading's base arm, summed over the buyers (a budget group's buyer is a list).
        const buyers = Array.isArray(c.player) ? c.player : [c.player ?? players[0]], bars = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.barsFrom)(bcp, { players: buyers, n, goal, metric, fraction: minGainPct / 100 });
        const floor = goal === 'profit' ? buyers.reduce((a, p) => a + (bars.get(p) ?? 0), 0) : bars.get(buyers[0]) ?? 0;
        return { seeds: k, seedFrom: seeds[0], seedTo: seeds[k - 1], hours: h, gain, se, df, gainPerUser: gain / n, sePerUser: se / n, ...(goal === 'profit' ? { buyerNet: net, buyerNetSe: netSe, buyerNetDf: netDf } : {}), accepted, floor };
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
    const checkLine = (label, what, k, fresh, withBuyer) => console.log(`  ${label} check of ${what}: ${k} seeds per arm, gain ${pmText(fresh.gain, fresh, 'se')}${withBuyer && goal === 'profit' ? `, buyer ${pmText(fresh.buyerNet, fresh, 'buyerNetSe')}` : ''}, ${ENDING_LOG[(0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.verdict)(fresh, k, { z, goal, max: checkMax })] ?? 'not decided yet'}`);
    const ENDING_LOG = { pass: 'passes', loss: 'a loss', small: `too small to matter (under ${minGainPct} % of the buyer's profit)`, unsure: 'too small to tell' };
    // A change a check left out, as the result and the progress record carry it: its ending (sure.mjs LEFT_OUT_ENDINGS, or 'slow') and the range it
    // is shown with (sure.mjs rangeOf: the buyer's gain per day on the profit goal, per user on another; floor = the smallest gain worth showing).
    const checkOf = (fresh, ending) => (fresh ? { ending, range: (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.rangeOf)(fresh, { z, goal, n: setups0.length }) } : { ending });
    // The change under check, as the window names it on its row (progress.checkingWhat): the candidate's player and desc, the result's own wording.
    const whatOf = (list) => { const ps = [...new Set(list.map((c) => c.player).filter(Boolean))]; return { player: ps.length === 1 ? ps[0] : null, desc: list.map((c) => c.desc).join(' + ') }; };
    // A row's winner that its check left out (the one path, a lone pick's or a set's): the progress record names the row's stage (checkFailed.stage), the
    // change and the check's two figures, so the row says which winner was left out while its search goes on (progress.mjs keeps every one per row).
    function leftOutByCheck(at, list, fresh, ending) {
        report({ checkFailed: { stage: at, ...whatOf(list), ...checkOf(fresh, ending), goal, seeds: fresh?.seeds ?? null, gainPerUser: fresh?.gainPerUser ?? null, sePerUser: fresh?.sePerUser ?? null, df: fresh?.df ?? null, ...(Number.isFinite(fresh?.buyerNet) ? { buyerNet: fresh.buyerNet, buyerNetSe: fresh.buyerNetSe, buyerNetDf: fresh.buyerNetDf } : {}) } });
    }
    // `at`: the race stage whose row the check is drawn on (progress.checkingStage): 'foods', 'drinks', 'screen' or 'greedy step n'.
    async function confirmPick(baseOps, c, fin, label, who, at = label) {
        const got = await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.checkPick)(async (k) => {
            if (!await measureArms(baseOps, c, k, fin.h, label, who ?? null, at, whatOf([c]))) return null;
            const fresh = freshRead(baseOps, c, k, fin.h);
            checkLine(label, c.desc, k, fresh, true);
            return fresh;
        }, { z, goal, max: checkMax, cost: c.cost.cost, maxPayback: payLimit });
        if (got && !got.passed) leftOutByCheck(at, [c], got.fresh, got.ending);
        return got;
    }

    // The check of a change that stopped at the run limit (nearpick.mjs), the one path for a step's and for a player's foods or coffees: `got` is its pick check, which must also
    // still reach the smallest gain worth showing. One that passes is no longer about at the limit (`c`, the change of the race); one that does not stays listed as it was.
    function nearChecked(c, got, label) {
        got.passed &&= (0,_nearpick_mjs__WEBPACK_IMPORTED_MODULE_8__.reachesLimit)(got.fresh, { z, goal });
        console.log(`${label}: ${(got.cand ?? c).desc}, the best of the changes about at the limit, ${got.passed ? 'passes' : 'does not pass'} its check on fresh seeds`);
        if (!got.passed) return got;
        c.out = undefined;
        changeLog.set(c.id, { ...(0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.changeEntry)(c, { goal, n: setups0.length, coverage, leaders: new Set([c]) }), ...(goal !== ownGoal ? { rankedBy: goal } : {}) });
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
            const fresh = { ...weakest.r, accepted: reads.every((x) => x.r.accepted && (goal !== 'profit' || !(0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.overPaybackLimit)(x.cost, x.r.buyerNet, payLimit))), ...(goal === 'profit' ? { buyers: Object.fromEntries(reads.map((x) => [x.p, { buyerNet: x.r.buyerNet, buyerNetSe: x.r.buyerNetSe, buyerNetDf: x.r.buyerNetDf, cost: x.cost }])) } : {}) };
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
        const bound = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_27__.misfit)(item, fit);
        if (!bound) return false;
        leaveOut({ ...rec, bound, wants: fit });
        return true;
    }
    function abilityDrop(fit, ability, rec) {
        const bound = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_27__.abilityMisfit)(ability, fit);
        if (!bound) return false;
        leaveOut({ ...rec, bound, wants: fit });
        return true;
    }

    // Charms change only EXP, so the race of a profit goal leaves them out: their stage judges them by the levels they bring (charms.mjs; phase 1 measured exactly zero for every charm, docs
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
        const s = setups.find((x) => x.name === p), out = [], fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_27__.playerFit)(s, itemDetailMap);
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
                const swaps = [];
                for (const L of (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.swapLevelsOf)(pricer, item.hrid, it ? it.enhancementLevel : null, swapLevels, swapAllListed)) {
                    const alone = pricer.swap(it?.itemHrid ?? null, it?.enhancementLevel ?? 0, item.hrid, L); // against the item the slot shows, also one picked earlier: which swaps are offered does not depend on the slot's purchases
                    if (!alone.known) continue; // no seller at this level: not a market swap
                    const owned = purchases[`${p}:${slot}`]?.from;
                    if (owned?.item === item.hrid && L < owned.level) continue; // the item the player owns, sold down a level: never offered (a cheaper swap to another item is, as a free change)
                    const c = priceOf(item.hrid, L);
                    const id = `${p}:${slot}=${item.hrid.split('/').pop()}+${L}`, desc = `${p} ${slot} ${was} -> ${item.hrid.split('/').pop()} +${L}`;
                    if (styleDrop(fit, item, { id, player: p, kind: 'equip', slot, desc, from: it ? { item: it.itemHrid, level: it.enhancementLevel } : null, to: { item: item.hrid, level: L } })) continue;
                    if (it && (0,_dominated_mjs__WEBPACK_IMPORTED_MODULE_24__.isDominatedSwap)(itemDetailMap[it.itemHrid], it.enhancementLevel, item, L)) {
                        if (!dominatedKeys.has(desc)) { dominatedKeys.add(desc); dominated.push({ id, player: p, kind: 'equip', slot, desc, from: { item: it.itemHrid, level: it.enhancementLevel }, to: { item: item.hrid, level: L } }); }
                        continue;
                    }
                    swaps.push({ id, kind: 'equip', groups: [`${p}:${slot}`], player: p, slot, monotone: false, desc, ops: [{ op: 'equip', player: p, slot, item: item.hrid, level: L }], cost: c });
                }
                out.push(...(0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.highestFree)(swaps));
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
        const { cands, stats } = (0,_drinkfill_mjs__WEBPACK_IMPORTED_MODULE_5__.drinkFillCands)(p, { items: itemDetailMap, market, baseline: list, setup: s, goal: ownGoal });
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
        const s = setups.find((x) => x.name === p), out = [], seen = new Set(), fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_27__.playerFit)(s, itemDetailMap);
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
        const s = setups.find((x) => x.name === p), out = [], ex = exportFor(p), fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_27__.playerFit)(s, itemDetailMap);
        const ab = s.abilities || [], open = (i) => (s.player.intelligenceLevel ?? 0) >= _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_47__[i + 1];
        const name = (a) => (a?.abilityHrid ? short(a.abilityHrid) + ' ' + a.level : 'empty');
        if (withSwaps && ex) {
            const held = new Set(ab.map((a) => a?.abilityHrid).filter(Boolean));
            // Nothing to buy; the books the search bought for the ability this one takes out are not bought after all (levers/houses.mjs booksChange).
            const owned = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.ownedAbilities)(setups0.find((x) => x.name === p), ex.learnedAbilities), bookPrice = (h) => pricer.buy(h, 0).cost;
            const swapCost = (after) => { const c = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.booksChange)(ab, after, owned, bookPrice); return { ...FREE('learned'), ...(c.insteadOf ? { cost: c.cost, spend: c.spend, insteadOf: c.insteadOf } : {}) }; };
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
            ...(0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.upgradeCands)(setups.find((x) => x.name === p), p, raceLevers, { arg, pricer, ex: exportFor(p), base: setups0.find((x) => x.name === p), onDrop: leaveOut }), // ability books and switches: the books stage alone judges them (search())
            ...(levers.has('triggers') ? (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.triggerCands)(setups.find((x) => x.name === p), p, probeStore, { ...trigOpts, user: userTrig[p] }) : []),
            ...(levers.has('skills') ? (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_13__.skillCands)(setups, p, skillOpts) : []),
            ...(levers.has('shrines') ? (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_22__.shrineCands)(setups.find((x) => x.name === p), p, { pricer, ...shrineOpts }) : []),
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
            if (cached && JSON.stringify(cached) !== JSON.stringify(valued(res.checkpoints[0]))) throw new Error(`probe changed the run of seed ${seed}: the counter must only observe`);
            console.log(`probe seed ${seed} ${probeH} h: ${((Date.now() - t1) / 1000).toFixed(0)} s, ${cached ? 'equal to the cached plain run' : 'no cached plain run to compare'}`);
            stores.push(res.probe);
        }
        const store = (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.mergeProbes)(stores);
        await runStore.writeAux('probe.json', { key, k: probeK, h: probeH, store });
        return store;
    }
    const openSlots = onlySlots || COMBAT_SLOTS;

    // ---- Estimates ----
    const estimate = (baseOps, c, st, baseSeeds) => estimateOn(baseOps, c, st.h, pick([...baseOps, ...c.ops], st.h, st.k), pick(baseOps, st.h, baseSeeds));
    // The estimate on the runs named (all in the cache): `vSeeds` the variant's, each with the base's run on it, `bSeeds` the base's. The race takes its round's (estimate, above), the
    // first look those that have finished so far. One variant run gives the gain with no error (se and df are NaN).
    function estimateOn(baseOps, c, h, vSeeds, bSeeds) {
        const st = { k: vSeeds.length, h }, vOps = [...baseOps, ...c.ops];
        const vs = vSeeds.map((i) => val(vOps, i, st.h));
        const bs = bSeeds.map((i) => val(baseOps, i, st.h));
        // The gain's base: the base on exactly the variant's seeds (its error keeps all of `bs`).
        const bsSame = vSeeds.map((i) => val(baseOps, i, st.h));
        const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        let gain, se, df;
        ({ gain, se, df } = diffStat(vs, bs, bsSame)); // the search's one rule (buyer.mjs diffStat): its error and degrees of freedom feed the race's cuts
        const vcp = vSeeds.map((i) => cpOf(vOps, i, st.h)), bcp = bSeeds.map((i) => cpOf(baseOps, i, st.h)), bcpSame = vSeeds.map((i) => cpOf(baseOps, i, st.h));
        const shared = diffStat(vcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf), bcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf), bcpSame.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)), own = diffStat(vcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, c.player)), bcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, c.player)), bcpSame.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, c.player)));
        // The party figure on the profit goal is the shared loot gain only, with no one's food or drink in it (Owner: "Gain is per
        // party, cost is per person"). Another goal keeps its own metric and the party test.
        if (goal === 'profit') ({ gain, se, df } = shared);
        const cost = c.cost.cost;
        const g = c.monotone ? Math.max(gain, 0) : gain; // a monotone lever can only help (3.2 item 1): rank by its size
        const payback = goal === 'profit' && gain > 0 && cost > 0 ? cost / gain : null;
        const acceptedParty = gain > 0 && gain >= (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.errorsAt)(z, df) * se; // a zero gain (an EXP-only charm on a profit goal) is never accepted
        // The buyer's net (profit goal): per run q = the party's loot per user minus the buyer's own supplies; the net and its
        // error are the search's own rule on that one series (never the loot error plus the supplies error: they are correlated).
        // Accepted by acceptBoth: one of the party's shared gain and the buyer's net is at least z errors above 0 and the other is not
        // below -(z/2) errors. Another goal keeps the party test and the party score as they were.
        let net, netSe, netSeSame, netDf, accepted = acceptedParty, score;
        if (goal === 'profit') {
            ({ net, se: netSe, seSame: netSeSame, df: netDf } = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.buyerNet)(vcp, bcp, c.buyers ?? c.player, setups0.length, errorRule, z, bcpSame)); // a budget group: its buyers' summed net
            accepted = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.acceptBoth)(gain, se, net, netSe, z, df, netDf);
            score = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.scoreOf)(net, cost, c.monotone); // 1 / the buyer's payback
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
        return d.gain > (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.errorsAt)(z, d.df) * d.se ? 'deaths' : -k.gain > (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.errorsAt)(z, k.df) * k.se ? 'kills' : null;
    }
    // Order: the buyer's score (1 / his payback), a tie by the larger buyer net, then the larger party gain.
    const rank = (a, b) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.rankEst)(a.est, b.est);
    const rankFirst = (a, b) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.rankAcceptedFirst)(a.est, b.est);
    const logCandidates = (n, list) => { for (const c of list) console.log(`  step ${n} candidate: ${c.desc}, gain ${pmText(c.est.gain, c.est, 'se')}, buyer ${pmText(c.est.net, c.est, 'netSe')}, ${c.est.accepted ? 'accepted' : c.est.judged ? 'marked (' + c.est.judged + ')' : 'not accepted'}`); };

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
    // the same rounds, each player ends when his own leader locks. `several` ({ keep, maxRuns, unitOf, pickOf }, rounds.mjs severalEnd): the loadout stage's race, which
    // picks no winner: no lock, no leaders' check (no reading seeds), no bar, and it ends with its best few, `best` in the answer. Returns { locked, leaders }: locked is a Map player -> candidate
    // (byPlayer) or the candidate / null. A leader that fails the pick check on its reading seeds leaves the race (onRefute).
    let roundNo = 0, raceNo = 0, liveCands = null, lastRound = null, lastBase = [];
    const stageRounds = new Map(); // a race stage -> the rounds its finished races had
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
        const m1 = k < 2 ? null : (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_12__.halfWidth)(f.sePerUser, f.df, coverage);
        // One reading seed gives the figure and no range (a range needs two seeds): low and high are null then.
        const out = { k, figure: f.gainPerUser, low: m1 === null ? null : f.gainPerUser - m1, high: m1 === null ? null : f.gainPerUser + m1, accepted: f.accepted, gain: f.gain, se: f.se, df: f.df, sePerUser: f.sePerUser };
        if (goal === 'profit') {
            const m2 = k < 2 ? null : (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_12__.halfWidth)(f.buyerNetSe, f.buyerNetDf, coverage);
            Object.assign(out, { net: f.buyerNet, netSe: f.buyerNetSe, netDf: f.buyerNetDf, netLow: m2 === null ? null : f.buyerNet - m2, netHigh: m2 === null ? null : f.buyerNet + m2, payback: f.buyerNet > 0 && c.cost.cost > 0 ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(c.cost.cost, f.buyerNet) : null });
        }
        return out;
    }
    // today's pick check (sure.mjs verdict) on the reading seeds already in the cache, block by block: 'wait' (the seeds are not all
    // there), 'pass', or 'fail' (left out: `ending` says which of sure.mjs LEFT_OUT_ENDINGS, or 'slow': it would have passed but pays back
    // past the limit, so refusePick lists it in result.overPayback). Runs nothing, so the same rule is applied again by confirmPick later from the same cache.
    function peekCheck(base, c, h) {
        for (let k = _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK; k <= checkMax; k += _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK) {
            if (readCount(base, c, h) < k) return { verdict: 'wait' };
            const fresh = freshRead(base, c, k, h), v = (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.verdict)(fresh, k, { z, goal, max: checkMax });
            if (v === 'more') continue;
            const slow = v === 'pass' && (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.overPaybackLimit)(c.cost.cost, fresh.buyerNet, payLimit);
            return { verdict: v === 'pass' && !slow ? 'pass' : 'fail', ending: slow ? 'slow' : v, fresh };
        }
        return { verdict: 'wait' };
    }
    // Whether a leader still needs reading runs this round: the one place that decides which leaders the reading phase runs (a later rule adds its case here).
    // A leader needs them only while its pick check has no verdict ('wait'). A verdict, once given, is read from the same seeds every later round of the race
    // (peekCheck reads its blocks from the first reading seed up, on a base that does not change), so a run past it changes no decision: not the lock, not the
    // refutation, not accept together (its `clear` is this same verdict, read every round for every standing change). The check is never bounded higher than
    // checkMax, where the verdict always falls. What still reads every reading seed: the figure and range shown (readingOf), which stop narrowing at the verdict.
    const needsReading = (base, c, h) => peekCheck(base, c, h).verdict === 'wait';
    // ---- The rows of a round record (the real round's and the first look's: one shape, one order) ----
    // What a foods or drinks candidate changes, slot by slot: the new item of each slot it changes (the panel leaves the other slots blank), with the
    // readable text of its trigger when the candidate sets one (an unchanged trigger is the default and is not said). Others have none: the panel
    // shows their desc. Worked out once per candidate and base.
    // The trigger text the player has in a food slot: that of the item in the slot (its own or the default); the item's own when the slot is empty.
    const slotTrigger = (setup, i, item) => (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.triggerText)((0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.effectiveTriggers)(setup, setup?.food?.['/action_types/combat']?.[i]?.itemHrid || item));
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
        return (c.change = { kind, current: cur, slots: ops.map((o) => { const t = kind === 'foods' && trig.some((x) => x.hrid === o.item) ? (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.triggerText)((0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.effectiveTriggers)(setup, o.item)) : null; return { index: o.index, item: o.item, trigger: t !== null && t !== slotTrigger(now, o.index, o.item) ? t : null }; }) });
    }
    // The race's own figure of a change, from its estimate (its search runs): the reading's shape (readingOf), so one row code draws both. The range is Student's t at the
    // estimate's own degrees of freedom, as changeEntry's margin (rounds.mjs); one run has no range (low and high are null, as readingOf's). `e`: the race's estimate, or the first look's.
    function raceFigure(c, e = c.est) {
        const n = setups0.length, one = e.seeds.length < 2, range = (v, se, df) => { const m = one ? null : (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_12__.halfWidth)(se, Number.isFinite(df) ? df : e.seeds.length - 1, coverage); return m === null ? [null, null] : [v - m, v + m]; };
        const [low, high] = range(e.gain / n, e.se / n, e.df), out = { k: e.seeds.length, figure: e.gain / n, low, high };
        if (goal === 'profit') { const [netLow, netHigh] = range(e.net, e.netSe, e.netDf); Object.assign(out, { net: e.net, netLow, netHigh, payback: e.net > 0 && c.cost.cost > 0 ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(c.cost.cost, e.net) : null }); }
        return out;
    }
    const screenOf = (e) => (goal === 'profit' ? e.net : e.gain) / setups0.length; // a row's `screen`: the gain the race ranks by, per user
    // A range that reaches 0 (the buyer's gain's on the profit goal, the figure's otherwise) is not a result yet: status 'zero', never 'confirmed'.
    const zeroed = (r) => { const lo = goal === 'profit' ? r.netLow : r.low, hi = goal === 'profit' ? r.netHigh : r.high; return r.k >= 2 && Number.isFinite(lo) && Number.isFinite(hi) && lo <= 0 && hi >= 0; };
    // A shared loot gain whose whole range is below 0 (profit goal): the party loses on this row, whatever the buyer's gain reads. Status 'loses' only (the search's choice is unchanged).
    const loses = (r) => goal === 'profit' && r.k >= 2 && Number.isFinite(r.high) && r.high < 0;
    // `r`: the reading { k, figure, low, high, net, netLow, netHigh, payback } or null (none yet).
    // `built`: the candidate's place in the list the race was built from, the order of a pool's table while no row has the runs for a figure (display only).
    // `own`: `r` is the race's own figure, shown until the change has the fresh runs for a figure (figure.mjs isRough). Such a rough row, the first look's and one stopped at the run limit keep
    // their status: only a figure from enough fresh runs is judged as 'zero' or 'loses'.
    const PLAIN_STATUS = ['refuted', 'near', 'first', 'waiting'];
    function rowShape(base, c, r, { seeds, readingSeeds, few, status, screen, built, own = false }) {
        const has = !!r && r.net !== undefined, searchHours = seeds * unitH, readHours = readingSeeds * unitH;
        return { id: c.id, built, player: c.player, desc: c.desc, change: changeOf(base, c), cost: c.cost.cost, seeds, readingSeeds, searchHours, readHours, hours: searchHours + readHours, tooFew: !r, few, ...(own ? { own: true } : {}), status: PLAIN_STATUS.includes(status) || own || !r ? status : loses(r) ? 'loses' : zeroed(r) ? 'zero' : status, screen,
            reading: r ? r.figure : null, low: r ? r.low : null, high: r ? r.high : null,
            buyerNet: has ? r.net : null, netLow: has ? r.netLow : null, netHigh: has ? r.netHigh : null, payback: r ? r.payback ?? null : null,
            // The payback's own range (days), for the window's chart: the cost over the buyer's gain at each end of its range. The short end is the cost over the high end of the gain
            // (null when that is not above 0: no payback at all), the long end the cost over its low end (null when that is not above 0: the range has no upper end, it is open).
            paybackLow: has ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(c.cost.cost, r.netHigh) : null, paybackHigh: has ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(c.cost.cost, r.netLow) : null };
    }
    // The order of a pool's table, by one column: a free pool by the buyer's gain (largest first), a paid pool by its payback (shortest first, none
    // last), a goal without a buyer's gain by the figure; a tie by the larger buyer's gain, then the id.
    // The firm figures come first, then the rough ones (src/whatif/figure.mjs isRough), each part sorted as above; the rows with no run yet follow in the order the candidates
    // were built (`built`). While no row has a run, `sortedBy` is null and the column it will sort by goes in `sortPending`.
    // Display order only: no choice of the search reads the order of these rows. Returns the pool's order fields.
    function sortRows(rows, key) {
        const col = goal !== 'profit' ? 'reading' : String(key).endsWith('free') ? 'buyerNet' : 'payback', down = col !== 'payback';
        const byBuilt = (a, b) => a.built - b.built;
        if (!rows.some(_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.hasFigure)) { rows.sort(byBuilt); return { sortedBy: null, sortPending: col }; }
        // The order is the order of what the column shows: a firm figure whose range reaches 0 is written "≈ 0" (|figure| <= half the range), so it ranks as 0; a rough one is written as it is.
        const of = (r) => {
            if (col === 'payback') return r.payback;
            if ((0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.isRough)(r)) return col === 'buyerNet' ? r.buyerNet : r.reading;
            const v = col === 'buyerNet' ? r.buyerNet : r.reading, lo = col === 'buyerNet' ? r.netLow : r.low, hi = col === 'buyerNet' ? r.netHigh : r.high;
            return Number.isFinite(v) && Number.isFinite(lo) && Number.isFinite(hi) && Math.abs(v) <= (hi - lo) / 2 ? 0 : v;
        };
        const tie = (a, b) => ((b.buyerNet ?? b.reading ?? -Infinity) - (a.buyerNet ?? a.reading ?? -Infinity)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const cmp = (a, b) => { const x = of(a), y = of(b), fx = Number.isFinite(x), fy = Number.isFinite(y); if (fx !== fy) return fx ? -1 : 1; if (fx && x !== y) return down ? y - x : x - y; return tie(a, b); };
        const part = (r) => (!(0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.hasFigure)(r) ? 2 : (0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.isRough)(r) ? 1 : 0);
        rows.sort((a, b) => (part(a) - part(b)) || (part(a) === 2 ? byBuilt(a, b) : cmp(a, b)));
        return { sortedBy: col };
    }
    // What the race ranks a change by, run by run: { seed: value } of the change with that id (`ran`: id -> { c, seeds }), for standBehind.
    function rankedValues(base, ran) {
        const n = setups0.length;
        return (id) => { const got = ran.get(id); return got && Object.fromEntries(got.seeds.map((s) => { const cp = cpOf([...base, ...got.c.ops], s, unitH); return [s, goal === 'profit' ? [].concat(got.c.buyers ?? got.c.player).reduce((a, p) => a + (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)(cp) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p), 0) : metric(cp) / n]; })); };
    }
    // The difference of two changes of a race on `base`, on the search runs both have, in the unit of rounds.mjs rankedOf (rankedValues is per user on a goal that is not profit): what the
    // tie rule reads (rounds.mjs tieOf). None for a figure of the short look, whose runs have another length.
    function diffOn(base) {
        const valuesOf = (c) => rankedValues(base, new Map([[c.id, { c, seeds: c.est.seeds }]]))(c.id);
        return (a, b) => {
            if (!a.est || !b.est || a.est.look || b.est.look) return null;
            const d = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.pairedDiff)(valuesOf(a), valuesOf(b)), unit = goal === 'profit' ? 1 : setups0.length;
            return d && { q: d.q * unit, se: d.se * unit, df: d.df };
        };
    }
    // A part that is no race sends its figures as a round record of its own (rowfigures.mjs).
    const partRound = (stage, pools) => outSink.round((0,_rowfigures_mjs__WEBPACK_IMPORTED_MODULE_29__.partRecord)(stage, goal, coverage, pools));
    // The first look at a race (round 1): a provisional round record from the cache alone. Every change still standing has a row: its figure by the race's own rule
    // (estimateOn, raceFigure) on those of the round's runs that have finished, so nothing jumps when the round ends; one with no run yet says 'waiting'. Same rows, same order, same pools as a
    // round record, with `provisional: true` and the count of candidates that have a figure. Read-only: no field of a candidate is set that a
    // choice reads, and nothing here is used to pause, lock or choose.
    function firstLook(cands, base, byPlayer, stage, round, several = null) {
        const looked = new Map(); // (several) id -> { c, seeds }, for how far each stands behind the best
        const bk = keyOf(base), done = (key, s) => !!cache.get(key + '#' + s)?.byHours[unitH];
        const ranOf = (key) => [...(seedIndex.get(key) || [])].filter((s) => s <= confirmOffset && done(key, s)).sort((a, b) => a - b), baseRan = ranOf(bk);
        const pools = new Map(); let have = 0, total = 0;
        for (const [built, c] of cands.entries()) {
            if (c.refuted || c.out) continue; // the rows still standing: a change the cut ruled out (eliminate: c.out) leaves the table at the cut
            total++;
            const key = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.poolKey)(c, byPlayer), pool = pools.get(key) || pools.set(key, { size: 0, rows: [] }).get(key);
            pool.size++;
            if (c.vkeyBase !== bk) { c.vkeyBase = bk; c.vkey = keyOf([...base, ...c.ops]); }
            const vSeeds = ranOf(c.vkey).filter((s) => done(bk, s)).slice(0, c.k || firstK), k = vSeeds.length;
            if (k) have++;
            const e = k ? estimateOn(base, c, unitH, vSeeds, baseRan.slice(0, Math.max(k, (c.k || firstK) * baseMult))) : null;
            if (several && k) looked.set(c.id, { c, seeds: vSeeds });
            pool.rows.push(rowShape(base, c, e && raceFigure(c, e), { seeds: k, readingSeeds: 0, few: false, status: k ? 'first' : 'waiting', screen: e ? screenOf(e) : null, built }));
        }
        return { provisional: true, ...(several ? { several: true } : {}), round, ...(stageRounds.get(stage) ? { roundsBefore: stageRounds.get(stage) } : {}), stage, simHours: wallLog.reduce((a, r) => a + r.h, 0), unitHours: unitH, coverage, pauseMult, leadersK, goal, readingMin: readMin, firstLook: { have, total },
            candidates: { total: cands.length, contending: total, paused: 0, refuted: cands.filter((c) => c.refuted).length, out: cands.filter((c) => !c.refuted && c.out && c.out !== 'near').length, near: cands.filter((c) => !c.refuted && c.out === 'near').length, locked: 0 },
            nearRuns, limit: limitOf(barsOn(base, baseRan.slice(0, Math.max(firstK, ...cands.map((c) => c.k || 0)) * baseMult)).bars, cands),
            pools: [...pools].sort((0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.poolSorter)(players)).map(([key, p]) => { const order = sortRows(p.rows, key), shown = p.rows.slice(0, leadersK); if (several) (0,_rowfigures_mjs__WEBPACK_IMPORTED_MODULE_29__.standBehind)(shown, rankedValues(base, looked), coverage); return { key, size: p.size, contending: p.size, paused: 0, line: null, rangeWidth: null, ...order, leaders: shown }; }) };
    }
    // Two shares of each player's own profit per day under the unchanged setup. `bars`: the limit that rules a change out, the smallest gain worth
    // showing (minGainPct, the window's field). `ties`: TIE_FRACTION, how close two changes must be to count as tied (rounds.mjs tieOf); it does not follow
    // the field, since at its default far fewer pairs would tie and a race would go on with changes nobody can tell apart. Each is the mean over the base's seeds the round already has (cached runs, none of its own). His own profit is what the buyer's
    // gain is measured in: the party's loot per user minus his own supplies; on another goal the party figure, as rankedOf() reads it. A player
    // whose figure is zero or negative has no bar above 0 (eliminate() applies no cut to him).
    const TIE_FRACTION = 0.01;
    const barsOf = (base, count) => barsOn(base, pick(base, unitH, count));
    function barsOn(base, seeds) {
        const cps = seeds.map((s) => cpOf(base, s, unitH)), at = (fraction) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.barsFrom)(cps, { players, n: setups0.length, goal, metric, fraction });
        return { bars: at(minGainPct / 100), ties: at(TIE_FRACTION), diffOf: diffOn(base) }; // (with the difference of two changes that the tie width is held against)
    }
    // The limit as a round record carries it (`limit`), for the window's chip and the chart's line: the share in % and, per player with a change of his own in
    // this race, its value in the unit of a row's deciding figure (the buyer's gain per day; on another goal the figure per user). A player with no limit above 0
    // is not in `by`, and a race over budget groups has none (eliminate() applies no such cut to a group). Display only.
    function limitOf(bars, cands) {
        const own = new Set(cands.map((c) => c.player));
        return { pct: minGainPct, by: Object.fromEntries([...bars].filter(([p, v]) => own.has(p) && v > 0).map(([p, v]) => [p, goal === 'profit' ? v : v / setups0.length])) };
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
    async function race(cands, base, { stage, byPlayer, onRefute, onRound, onEnd, onBack, reopenFor = [], failedSets = new Set(), left = null, extraRows = null, asCheck = false, several = null, withLook = false, hours = unitH, lastLookAt = 0 }) {
        const H = hours, bk = keyOf(base), n = setups0.length, raceAt = ++raceNo, hoursBefore = unitH;
        unitH = H;
        rankFor(base); // until round 1 has its runs (below)
        if (!several) { liveCands = cands; lastBase = base; } // (loadouts are no single changes: a stop's report does not list them as such)
        const mayRun = (c, more = 0) => !several || c.k + more < several.maxRuns, runsTo = (k) => (several ? Math.min(k, several.maxRuns) : k); // a race with several left gives no one more than maxRuns runs
        let bestNow = [], bestPrev = []; // the best few of this round and of the last finished one (several)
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
        // The stage's runs and sim. hours are all it ever made (stageruns.mjs): its earlier races' (a winner that failed its check takes the race up again) and those from
        // before a stop, so they never fall. Its rounds count on over its races too, as in its chart.
        raceStage = stage;
        const before = stageRounds.get(stage) ?? 0;
        Object.assign(aheadLog, { done: 0, ended: 0, furthest: 0 });
        const sinceStart = roundNo;
        // A race stage has no total known in advance, so its progress part shows no bar: only counters that never go down (the round being run,
        // the runs finished in the stage and the simulated hours spent in it, both cumulative over every batch of every round) and the candidates
        // in contention, paused and dropped (rounds.mjs countsOf, taken live at every message and record: plain numbers, they may fall and rise,
        // and they add up to the stage's candidates). report() adds them to every progress message of the stage (stageCtx), whichever batch is running.
        const widthPrev = new Map(); // pool key -> the top leader's range width of the last round (item: range width and the one before)
        const placePrev = new Map(); // pool key -> { candidate id -> its place (1 = first) in the pool's table last round }: the leader rows' `prev`, for the window's chart
        let stageCont = { acceptable: 0 };
        let stageBack = 0; // the changes that came back into this race after a failed pick check (reopen), counted once per return
        stageCtx = () => { const counts = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.countsOf)(cands), ran = stageRuns.of(stage); return { stageCandidates: cands.length, stageContending: counts.contending, stagePaused: counts.paused, stageAcceptable: stageCont.acceptable, stageSeparate: stageCont.separate ?? null, stageDropped: counts.dropped, stageNear: counts.near, stageBack, stageLastLook: lastLookAt, stageRuns: ran.runs, stageSimHours: ran.hours, roundsBefore: before, roundsAhead: aheadLog.furthest, runsAhead: aheadLog.done, runsEnded: aheadLog.ended }; };
        // The stage's end (the one path): its last figures and its end go to the progress record at once (stageEnded names the stage), so the row stops
        // reading "running" and drops the buttons however long the pick checks take. A stage that stops (return null) is not ended: it stays the part that was running, drawn halted.
        let front = []; // the leaders at the last decision, best first in each pool: their runs are asked for first (roundReqs); none before round 1's decision
        let prevLive = [], prevTakes = new Map(); // the leaders of the last finished round and what its Accept would take (what a press before the next round finishes returns)
        let together = null, groupsOut = null, togetherKey = null, closeTo = null; // a set accepted together this round (togetherOf), or its budget groups: the race's end
        const endStage = (leaders, accepted, bySkip = false, best = []) => {
            progress.stageToCheck = !several && (!!together || !!groupsOut || [...lockedBy.values()].some((c) => !accepted.includes(c)) || (!bySkip && cands.some((c) => c.out === 'near'))); // (one stopped at the run limit may be checked in the place of a pick: nearpick.mjs)
            onEnd?.(); // the report takes the end mark (result.endedByUser) at once, not after the pick checks that follow
            Object.assign(progress, stageCtx(), { stageEnded: stage }, bySkip ? { stageSkipped: true } : {});
            report();
            return { locked: byPlayer ? lockedBy : lockedBy.get('*') ?? null, leaders, accepted, set: together, groups: groupsOut, togetherKey, closeTo, best, skipped: bySkip };
        };
        // A failed pick check (rounds.mjs reopen): the changes of the failed one's pool that only it had put out come back into the race, judged on the
        // estimates as they stand (`limits`: the players' bars and tie widths of the round, barsOf()); the log names them and the failed check, and onBack
        // gives them to the caller (the failed one's entry's `back`: markBack). One path for a leader refuted in the race and for a pick that failed after its lock.
        // The leaders this race's pick check left out, by ending (the round record's candidates.leftOut, the Search rounds table).
        const leftOutBy = { loss: 0, small: 0, unsure: 0 };
        const fallBack = (failed, limits) => {
            const back = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.reopen)(cands, failed, { goal, mult: pauseMult, byPlayer, ...limits, payLimit, nearRuns, tieRuns, order: players });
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
            endedByUser[stage] = before + stageRound - 1;
            if (mode === 'skip') endedBySkip[stage] = true;
            const accepted = mode === 'accept' ? prevTakes : new Map();
            for (const [k, c] of accepted) lockedBy.set(k, c);
            return endStage(prevLive, [...accepted.values()], mode === 'skip', bestPrev);
        };
        // The runs a round asks for, at k(c) seeds per change: { baseReqs, pairs, reqs } (`reqs` in the order they are asked for, below). The one function for the
        // round being decided and for the rounds ahead (`view`: pick's).
        const roundReqs = (active, todo, k, view = null) => {
            const maxK = Math.max(...active.map(k), 0), baseReqs = req(base, H, maxK * baseMult, 'base', false, view);
            const pairs = (frontFirst ? (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.leadersFirst)(todo, front) : todo).map((c) => ({ k: k(c), pr: reqPair(base, [...base, ...c.ops], H, k(c), 'variant', false, view) }));
            // The order: the base's first seed, then seed 1 of every candidate (and the base on it), then seed 2 of every candidate, and so on, then the base's
            // other seeds: the first look has a figure of every candidate after the first sweep, long before the last seed of the first candidate would have been done.
            // Inside a sweep the last decision's leaders come first (`front`), in this round and in the rounds ahead: the changes most likely to be picked are measured first.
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
                        const n = depth - shift, left = active.filter((c) => !gone(c)), run = new Set(todo.filter((c) => !gone(c) && mayRun(c, (n - 1) * roundSeeds))), out = [];
                        if (n > 0 && run.size) { const { reqs } = roundReqs(left, [...run], (c) => (run.has(c) ? runsTo(c.k + n * roundSeeds) : c.k), view); note(reqs); out.push(...reqs); }
                        for (const r of readers) if (!gone(r.c)) out.push(...readReqs(r.c, Math.min(Math.ceil((r.n + (guess ? readStep : 0)) / _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK) * _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK, r.n + depth * readStep), r.n));
                        const ids = new Set();
                        return out.map((r) => ({ ...taskOf(keyOf(r.ops), r), round: stageRound + n })).filter((t) => { const id = t.variant + '#' + t.seed; if (ids.has(id) || asked.has(id) || cache.get(id)?.byHours[H]) return false; ids.add(id); return true; });
                    },
                },
            };
        };
        // The short first look (shortlook.mjs) before round 1: every candidate this race has not measured yet, on short runs; those clearly behind leave. True, or what ended it (ensure's answer).
        const lookFirst = async (stageRound) => {
            const opsOf = (c) => (c ? [...base, ...c.ops] : base), owners = new Map(cands.map((c) => [keyOf(opsOf(c)), c.id]));
            const got = await (0,_shortlook_mjs__WEBPACK_IMPORTED_MODULE_31__.shortLook)(cands, { ...look, dungeon: !!(0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_46__.gameMap)('actionDetailMap')[options.zone]?.combatZoneInfo?.isDungeon, baseKey: bk, baseMult, breathe, seeds: (k) => seedsFor(k, lookOffset), longSeeds: seedsFor(firstK), longHours: H,
                has: (c, seed, h) => !!cache.get(keyOf(opsOf(c)) + '#' + seed)?.byHours[h],
                ask: (list, more) => ensure(list.map(({ c, seed }) => ({ ops: opsOf(c), seed, h: look.hours, tag: 'look' })), { skippable: true, owners, more }),
                baseRuns: (seeds) => seeds.map((s) => cpOf(base, s, look.hours)), estimate: (c, vs, bs) => estimateOn(base, c, look.hours, vs, bs),
                limits: (cps) => ({ goal, mult: pauseMult, byPlayer, order: players, payLimit, bars: (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.barsFrom)(cps, { players, n, goal, metric, fraction: minGainPct / 100 }) }),
                stamp: { round: stageRound, stage, barPct: minGainPct } });
            if ('ended' in got) return got.ended;
            if (got.tried) console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${stage}, short first look: ${got.left} of ${got.tried} left after ${got.runs} runs of ${got.hours} h`);
            return true;
        };
        let readers = []; // the leaders whose check had no verdict at the last decision, with the reading seeds each has
        try {
        for (;;) {
            roundNo++;
            const stageRound = roundNo - sinceStart; // the round's number inside its own stage: a stage's first round is round 1 (roundNo runs across the stages)
            if (withLook && stageRound === 1) {
                report({ stage, round: stageRound, phase: 'search', candidatesLeft: cands.filter((c) => !c.refuted && !c.out).length });
                const looked = replay(stageRound, 'look') ? BY_USER : await lookFirst(stageRound);
                if (looked === BY_USER) return await userEnd(stageRound, 'look');
                if (!looked) return null;
            }
            const active = cands.filter((c) => !c.refuted && !c.out && !(byPlayer && lockedBy.has(c.player)));
            const todo = active.filter((c) => c.status !== 'paused' && mayRun(c));
            for (const c of todo) c.k = c.k ? runsTo(c.k + roundSeeds) : firstK;
            // A round is one phase, 'search', whatever its runs are for: its leaders' reading runs share the queue with its search runs and the rounds ahead.
            report({ stage, round: stageRound, phase: 'search', candidatesLeft: todo.length });
            const { maxK, sweeps, reqs: searchReqs } = roundReqs(active, todo, (c) => c.k);
            const sweepIds = sweeps.map((sw) => sw.map((r) => keyOf(r.ops) + '#' + r.seed));
            let doneSweeps = 0, sweepAt = 0, lastLook = 0; // sweepAt: the first run of the sweep not seen in yet (a run that is in stays in)
            const first = stageRound === 1;
            // The first look (round 1 of a race): a provisional round record per finished sweep and, while a sweep runs, every few seconds. It is
            // read from the cache only, goes to the sink and nowhere else; nothing chooses, pauses or locks from it.
            const look = (force) => {
                const now = Date.now();
                if (!force && now - lastLook < 3000) return;
                lastLook = now;
                outSink.round(firstLook(cands, base, byPlayer, stage, stageRound, several));
            };
            const onRun = first ? () => {
                const was = doneSweeps;
                for (; doneSweeps < sweepIds.length; doneSweeps++, sweepAt = 0) {
                    const sweep = sweepIds[doneSweeps];
                    while (sweepAt < sweep.length && cache.get(sweep[sweepAt])?.byHours[H]) sweepAt++;
                    if (sweepAt < sweep.length) break;
                }
                look(doneSweeps > was);
            } : undefined;
            askFor(searchReqs); // the runs the record holds count from here: the first look of a resumed race shows them
            if (first) look(true);
            const owners = new Map(cands.map((c) => [keyOf([...base, ...c.ops]), c.id])); // the variant each candidate's runs are of: progress.inFlight.ids
            const searched = replay(stageRound, 'search') ? BY_USER : await ensure(searchReqs, { onRun, skippable: true, owners, ahead: aheadOf(stageRound, active, todo, searchReqs, readers, true) });
            if (searched === BY_USER) return await userEnd(stageRound, 'search'); // awaited inside the try: its finally clears stageCtx, which endStage reads after userEnd's first await
            if (!searched) return null;
            // A dungeon: what the race ranks by, from round 1's runs, for the whole race: by the last row that would go on, in each player's own race (a race for one winner: the best row,
            // the current setup counted).
            if (dungeon && stageRound === 1) {
                const pools = new Map(), rowOf = (ops, k) => (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.runsOf)(pick(ops, H, k).map((s) => cpOf(ops, s, H)));
                for (const c of active) { const key = byPlayer ? c.player : '', id = several ? several.unitOf(c) : c.id, r = rowOf([...base, ...c.ops], c.k), units = pools.get(key) || pools.set(key, new Map()).get(key); if (!units.has(id) || units.get(id).wave < r.wave) units.set(id, r); }
                const now = several ? [] : [rowOf(base, maxK)];
                rankBy((0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.measureOf)(ownGoal, [...pools.values()].map((units) => ({ rows: [...units.values(), ...now], keep: several?.keep ?? 1 }))));
                rankedBy[stage] = goal;
                for (const c of cands) { if (c.rankedBy !== goal && !c.refuted) { c.out = undefined; c.status = undefined; } c.rankedBy = goal; }
            }
            for (const c of todo) { await breathe(); c.est = estimate(base, c, { k: c.k, h: H }, c.k * baseMult); c.history = [c.est]; }
            // The elimination rule (rounds.mjs eliminate): per pool, the changes and the current setup; who is out leaves the race (c.out), until what put it out has left (releaseOut).
            // The bar of each player is worked out from the base runs this round already has (no run of its own).
            const barsNow = several ? { bars: new Map(), ties: new Map(), current: false, oneBeater: true } : barsOf(base, maxK * baseMult);
            const standing = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.eliminate)(cands.filter((c) => !c.refuted && !(byPlayer && lockedBy.has(c.player))), { goal, mult: pauseMult, byPlayer, ...barsNow, payLimit: several ? 0 : payLimit, nearRuns: several ? 0 : nearRuns, tieRuns: several ? 0 : tieRuns, order: players });
            (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.stampOut)(cands, { round: stageRound, stage, bars: barsNow.bars, barPct: minGainPct, payLimit }); // why each change that is out went out (result.changes)
            const cont = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.contention)(active.filter((c) => !c.out), { K: leadersK, mult: pauseMult, goal, byPlayer, rank: rankFirst, order: players });
            // The progress row and the table follow the cut at once, not after the leaders' check below (which may take minutes): "In the running" and
            // "Set aside" follow it from here, as "Ruled out" (countsOf, live, so the three add up), with the pool nearest to ending (rounds.mjs
            // nearestSeparation: the rounds it still needs to separate its top two); round 1's first look goes out again with only the changes still standing.
            stageCont = { separate: several ? null : (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.nearestSeparation)(standing, { goal, mult: pauseMult, rounds: stageRound, ties: barsNow.ties, diffOf: barsNow.diffOf }) };
            report();
            if (first) outSink.round(firstLook(cands, base, byPlayer, stage, stageRound, several));
            // A pool's last candidate standing is read even when it is not among the K best by rank (it is the one that can be locked).
            const leaders = [...new Set([...cont.pools.flatMap((p) => p.leaders), ...standing.filter((p) => !p.noChange && p.changes.length === 1 && !p.changes[0].est?.look).map((p) => p.changes[0])])]; // (one back from the short look has its long runs first)
            // More changes standing than leaders: once the leaders are clear the next ones are read as well, or the race could not end (rounds.mjs readNext).
            const passed = (c) => peekCheck(base, c, H).verdict === 'pass', endsTogether = !several && !byPlayer && lockRule !== 'reading' && !lockedBy.has('*');
            if (endsTogether && readStep > 0) leaders.push(...(0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.readNext)(standing, leaders, { K: leadersK, clear: passed, open: (c) => !c.est?.look && needsReading(base, c, H), rank }));
            front = leaders;
            // The reading phase runs only for the leaders that need it (needsReading); a round where none does has no reading phase (no wait, no phase shown).
            const reading = readStep > 0 && !several ? leaders.filter((c) => needsReading(base, c, H)) : [];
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
            const released = [...failedNow.flatMap((c) => fallBack(c, barsNow)), ...(0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.releaseOut)(cands)];
            const live = leaders.filter((c) => !c.refuted);
            const builtAt = new Map(cands.map((c, i) => [c, i]));
            // A leader's figure is its reading's (fresh runs) once that rests on FIGURE_MIN_SEEDS of them; until then the race's own figure stays, marked `own` (a rough one). `few` while the
            // leader has fewer than --reading-min (its status says so). 'confirmed' (the fresh seeds
            // word) needs --reading-min seeds. 'zero': the range reaches 0 (rowShape).
            const rowFor = (c) => {
                // A race with several left has no fresh runs: its rows show the race's own runs, as the first look's do (status 'first').
                if (several) return { ...rowShape(base, c, raceFigure(c), { seeds: c.k, readingSeeds: 0, few: false, status: 'first', screen: screenOf(c.est), built: builtAt.get(c) }), status: 'first' };
                const r = read.get(c), few = !!r && r.k < readMin, own = !r || r.k < _src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.FIGURE_MIN_SEEDS;
                return rowShape(base, c, own ? raceFigure(c) : r, { own, seeds: c.k, readingSeeds: r ? r.k : 0, few, status: c.refuted ? 'refuted' : few ? 'few' : peek.get(c).verdict === 'pass' ? 'confirmed' : c.status, screen: screenOf(c.est), built: builtAt.get(c) });
            };
            const rows = (p) => p.leaders.map(rowFor);
            // The changes stopped at the run limit (rounds.mjs stopNear) stay listed under their pool's leaders, with the race's own figure and range, at most as many as the
            // leaders; a pool whose every change stopped or went out has only them.
            const nearIn = new Map();
            for (const c of cands) if (!c.refuted && c.out === 'near') { const key = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.poolKey)(c, byPlayer); (nearIn.get(key) || nearIn.set(key, []).get(key)).push(c); }
            const nearRows = (key) => { const list = (nearIn.get(key) || []).map((c) => rowShape(base, c, raceFigure(c), { seeds: c.k, readingSeeds: readCount(base, c, H), few: false, status: 'near', screen: screenOf(c.est), built: builtAt.get(c) })); sortRows(list, key); return list.slice(0, leadersK); };
            const poolsNow = [...cont.pools, ...[...nearIn.keys()].filter((key) => !cont.pools.some((p) => p.key === key)).map((key) => ({ key, size: 0, line: null, leaders: [] }))].sort((a, b) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.poolSorter)(players)([a.key], [b.key]));
            const counts = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.countsOf)(cands);
            const wallH = wallLog.reduce((a, r) => a + r.h, 0);
            // race: which race of the search this is, counted from 1 (a stage races again after a failed check, from round 1); a resumed search counts them alike.
            const rec = { round: stageRound, ...(before ? { roundsBefore: before } : {}), stage, race: raceAt, simHours: wallH, simHoursAll: [...cache.values()].reduce((a, r) => a + r.hours, 0), unitHours: H, coverage, pauseMult, leadersK, goal, readingMin: readMin, ...(several ? { several: { keep: several.keep, maxRuns: several.maxRuns } } : {}),
                candidates: { total: cands.length, contending: counts.contending, paused: counts.paused, refuted: cands.filter((c) => c.refuted).length, out: cands.filter((c) => c.out && c.out !== 'near').length, near: counts.near, locked: lockedBy.size, leftOut: { ...leftOutBy } },
                nearRuns, limit: limitOf(barsNow.bars, cands),
                // rangeWidth: the width (high minus low, per user per day) of the pool's top leader's range (none while its figure is a rough one); rangeWidthPrev: the same pool's width one round
                // earlier of this race (absent on the stage's first round, or when that round had no range). Computed here once; the panel only prints them.
                pools: poolsNow.map((p) => {
                    const now = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.countsOf)(cands.filter((c) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.poolKey)(c, byPlayer) === p.key)); // the pool's counts after the leaders' check, as the record's
                    // extraRows: rows shown in the pool that do not race (the merge's books rows), sorted with the leaders; the range width stays the race's.
                    const lr = [...rows(p), ...(extraRows?.(p.key) ?? [])], order = sortRows(lr, p.key), t = lr.find((l) => l.status !== 'books'), w = t && (0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.hasFigure)(t) && !(0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.isRough)(t) && t.low !== null && t.high !== null ? t.high - t.low : null, was = widthPrev.get(p.key) ?? null;
                    widthPrev.set(p.key, w);
                    // `prev` on each leader row: its place in this pool's table the round before (null when it was not among the leaders then, or on the stage's first round).
                    const placed = placePrev.get(p.key);
                    lr.push(...nearRows(p.key));
                    if (several) (0,_rowfigures_mjs__WEBPACK_IMPORTED_MODULE_29__.standBehind)(lr, rankedValues(base, new Map(p.leaders.map((c) => [c.id, { c, seeds: c.est?.seeds ?? [] }]))), coverage);
                    for (const l of lr) l.prev = placed?.get(l.id) ?? null;
                    placePrev.set(p.key, new Map(lr.map((l, i) => [l.id, i + 1])));
                    return { key: p.key, size: p.size, contending: now.contending, paused: now.paused, near: now.near, line: Number.isFinite(p.line) ? p.line : null, rangeWidth: w, ...(was !== null ? { rangeWidthPrev: was } : {}), ...order, leaders: lr };
                }) };
            lastRound = rec;
            if (!several) { const lead = new Set(live); for (const c of cands) changeLog.set(c.id, { ...(0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.changeEntry)(c, { goal, n, coverage, leaders: lead }), ...(goal !== ownGoal ? { rankedBy: goal } : {}) }); }
            report(); // the progress row takes the leaders' check's outcome (a leader its check left out is ruled out from here)
            outSink.round(rec);
            onRound?.(rec, live);
            const top = rec.pools.map((p) => { const l = p.leaders[0]; return l ? `${p.key} ${l.desc.slice(0, 48)} ${l.own ? `(${l.readingSeeds} reading seeds, too few)` : `${fmt(l.reading)} [${fmt(l.low)}, ${fmt(l.high)}] n=${l.readingSeeds}`}` : `${p.key} none`; }).join('; ');
            console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] round ${stageRound} ${stage}: ${counts.contending} in contention, ${counts.paused} paused, ${counts.near} about at the limit, ${rec.candidates.refuted} refuted, ${rec.simHours} sim h; ${top}`);
            // Locks: a pool's last candidate standing (a change, with the current setup out) whose reading seeds pass the pick check (peek) is the pool's
            // pick. lockRule 'reading': the best leader whose reading seeds pass the pick check, standing or not.
            const sure = (c) => !c.timeOnly && peek.get(c)?.verdict === 'pass';
            const lastStanding = (pools) => pools.filter((p) => !p.noChange && p.changes.length === 1).map((p) => p.changes[0]).filter(sure);
            // Accept together (rounds.mjs togetherOf), checked before the lone-standing lock, in a race that picks one change per step: every standing change
            // a clear gain and the race unable to separate them soon. The slot rule leaving one change makes it the pick. A set that does not fit the
            // budgets (`left`: what each player has left) goes on as its fitting groups (budgetGroups); one group left wins at once.
            if (endsTogether) {
                const tg = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.togetherOf)(standing, { goal, mult: pauseMult, rounds: stageRound, clear: (c) => !c.timeOnly && !c.refuted && passed(c), levelOf: levelAt(base), failed: failedSets });
                const groups = tg && !tg.barred && tg.set.length > 1 && left ? (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.budgetGroups)(tg.set, { left, gainOf: (c) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.rankedOf)(c.est, goal)?.q ?? 0 }) : [];
                // A barred set (its check failed on this base, or it holds a trigger change): the race can neither take it nor separate its changes, so the first by the lock's own order is the pick, alone.
                // Every one of them is clear (togetherOf), and the pick check on fresh seeds follows as for any pick; the others are candidates of the next step, on top of it.
                const first = tg?.barred ? [...tg.set].sort(rank)[0] : null;
                if (first) closeTo = tg.set.filter((c) => c !== first).map((c) => c.desc);
                const set = !tg ? null : first ? [first] : !groups.length ? tg.set : groups.length === 1 ? groups[0] : null;
                if (tg) console.log(`  ${stage}: ${first ? `almost equal, and not to be taken together: ${first.desc} goes first, before ${closeTo.join(', ')}` : set ? `accepted together: ${set.map((c) => c.desc).join(' + ')}` : `the set does not fit the budgets: ${groups.length} groups race`}${tg.slotLosers.length ? ` (same slot, left: ${tg.slotLosers.map((c) => c.desc).join(', ')})` : ''}`);
                if (tg) togetherKey = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.setKey)(tg.set);
                if (set && set.length === 1) lockedBy.set('*', set[0]);
                else if (set) together = set;
                else if (tg) groupsOut = groups;
            }
            if (several) { /* no one winner: no lock */ } else if (together || groupsOut) { /* the set (or its groups) ends the race; no lone lock */ } else if (byPlayer) {
                for (const p of players) if (!lockedBy.has(p)) { const c = (lockRule === 'reading' ? live.filter((x) => x.player === p && sure(x)) : lastStanding(standing.filter((q) => q.player === p))).sort(rankFirst)[0]; if (c) lockedBy.set(p, c); }
            } else {
                const c = (lockRule === 'reading' ? live.filter(sure) : lastStanding(standing)).sort(rank)[0];
                if (c) lockedBy.set('*', c);
            }
            // What "Accept current winner" would take: in each pool that has no lock (a player's, or the stage's single one), its best live leader (the
            // lock's own order) whose reading has a mean net gain above 0 (the buyer's gain; the figure on another goal) AND whose figure the window
            // shows as a figure (showsFigure: the runs for one, not "≈ 0"). It becomes that pool's lock only if the button was pressed, and the
            // pick is then taken as it is: no pick check follows it (the user accepted the figure he saw).
            const gainOf = (c) => { const r = read.get(c); return r && (0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_38__.showsFigure)(rowFor(c)) ? (goal === 'profit' ? r.net : r.figure) : null; };
            const takes = several ? new Map() : (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.acceptTakes)(live, gainOf, { byPlayer, players, locked: lockedBy, cmp: byPlayer ? rankFirst : rank });
            if (several) bestNow = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.severalBest)(standing.flatMap((p) => p.changes), several, rank); // what goes on if the race ends here ("Accept current winner" ends it here)
            stageCont.acceptable = several ? bestNow.length : takes.size;
            // Nothing but the current setup can still stand in the pool(s): the pool(s) end as "no change" (a refuted last candidate leaves none).
            const resolved = (pools) => pools.every((q) => q.changes.every((c) => c.refuted));
            const settled = several ? (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.severalEnd)(standing.flatMap((p) => p.changes), several) : byPlayer ? players.every((p) => lockedBy.has(p) || (resolved(standing.filter((q) => q.player === p)) && !released.some((c) => c.player === p))) : !!together || !!groupsOut || lockedBy.size > 0 || (resolved(standing) && !released.length);
            // The window's two buttons (stop.done is 'accept' or 'skip') pressed once the round's runs were all in (a press during them ends the stage at
            // once, userEnd above): the race ends here, after the round just published, with the leaders as --max-rounds returns them. 'skip' leaves a pool that has no lock unchanged; 'accept' first locks the best positive leader of every pool
            // that has no lock (takes, above). A stage that ends this way without the search's own lock is marked in the report (result.endedByUser).
            replay(stageRound, 'end');
            const mode = stopSignal.done, byUser = !!mode;
            if (byUser) { stopSignal.done = false; await took(stageRound, 'end', mode); }
            if (byUser && !settled) endedByUser[stage] = before + roundNo - sinceStart; // a Skip that lands at the end of a round is still a Skip (the round in flight is the next one)
            if (byUser && !settled && mode === 'skip') endedBySkip[stage] = true;
            const accepted = mode === 'accept' && !together && !groupsOut ? takes : new Map();
            if (!settled && !byUser && maxRounds > 0 && roundNo - sinceStart >= maxRounds) endedByCap[stage] = { rounds: before + roundNo - sinceStart, left: ((n) => n.contending + n.paused)((0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.countsOf)(cands)) }; // the round limit ended the stage with no pick
            if (settled || byUser || (maxRounds > 0 && roundNo - sinceStart >= maxRounds)) {
                for (const [k, c] of accepted) lockedBy.set(k, c);
                return endStage(live, [...accepted.values()], byUser && !settled && mode === 'skip', bestNow); // the race has ended (by its lock, the round limit or a button)
            }
            prevLive = live; prevTakes = takes; bestPrev = bestNow;
            readers = readStep > 0 && !several ? live.filter((c) => peek.get(c).verdict === 'wait').map((c) => ({ c, n: readCount(base, c, H) })) : [];
        }
        } finally {
            queue.clear(); // the race has ended: its runs ahead are never read again
            unitH = hoursBefore;
            // The stage's own fields leave the shared progress object with the stage: the next, non-race stage (the confirmation) or message (a pick check) must not
            // carry the round, phase and counters of the race before it (progress.mjs copies them onto any row whose message has a round). The ended stage's row
            // already holds its last figures (endStage's report); its end mark (STAGE_END) stays, so the pick checks after it do not draw it running again.
            stageCtx = null; raceStage = null;
            if (lastRound?.race === raceAt) stageRounds.set(stage, before + lastRound.round);
            for (const k of STAGE_FIELDS) if (!STAGE_END.includes(k)) delete progress[k];
        }
    }
    // A dungeon's races have far more rows than long runs can be spent on, so one short run of every row comes first (loadoutparty.mjs LOOK) and only the best `keep` race: of every
    // player's own (poolOf), counted by unitOf. What ranks them is decided there as in a race (measureOf), by the last one kept. A row left out has no run of the race (`out` 'look');
    // `lookFigure` is what the look ranked it by. The looks' runs have the first look's own block of seeds. Resolves to the rows that go on, or null on a stop.
    async function looked(cands, base, { stage, keep, unitOf = (c) => c.id, poolOf = () => '' }) {
        const pools = Map.groupBy(cands, poolOf), asked = [...pools.values()].filter((list) => new Set(list.map(unitOf)).size > keep), h = _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.LOOK.hours, seed = seedsFor(1, lookOffset)[0];
        if (!asked.length) return cands;
        report({ stage, look: true, candidatesLeft: cands.length, runsDone: 0, runsPlanned: asked.reduce((a, l) => a + l.length, 0) });
        const ran = await ensure(asked.flat().map((c) => ({ ops: [...base, ...c.ops], seed, h, tag: 'look' })));
        delete progress.look;
        if (!ran) return null;
        const runOf = (c) => cpOf([...base, ...c.ops], seed, h), ranked = asked.map((list) => {
            const best = new Map();
            for (const c of list) { const r = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.runsOf)([runOf(c)]), id = unitOf(c); if (!best.has(id) || best.get(id).wave < r.wave) best.set(id, r); }
            return { rows: [...best.values()], keep };
        });
        rankBy((0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.measureOf)(ownGoal, ranked));
        for (const list of asked) {
            for (const c of list) { const cp = runOf(c); c.lookFigure = goal === 'profit' ? (c.buyers ?? [c.player]).reduce((a, p) => a + (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)(cp) / setups0.length - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p), 0) : metric(cp); }
            const go = new Set();
            for (const c of [...list].sort((a, b) => b.lookFigure - a.lookFigure)) if (go.size < keep) go.add(unitOf(c));
            for (const c of list) if (!go.has(unitOf(c))) c.out = 'look';
        }
        const left = cands.filter((c) => c.out !== 'look');
        console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${stage}, short look by ${goal}: ${left.length} of ${cands.length} rows left after runs of ${h} h`);
        return left;
    }
    async function lookedRace(cands, base, stage, several) {
        const left = await looked(cands, base, { stage, keep: several.lookKeep ?? _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.LOOK.keep, unitOf: several.unitOf });
        return left && race(left, base, { stage, byPlayer: false, several, hours: _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.RACE_HOURS, onEnd: () => publish(searchResult) });
    }
    // An object keyed by player name, rebuilt in the party's own order (the order of `players`; a key that is no player after them).
    const inParty = (obj) => Object.fromEntries(partyEntries(obj));
    const partyEntries = (obj) => { const at = (k) => { const i = players.indexOf(k); return i < 0 ? players.length : i; }; return Object.entries(obj || {}).sort((a, b) => at(a[0]) - at(b[0])); };
    // One player's entry of result.best: his items in slot order after the stage (a food with the readable text of its trigger, null
    // when it always fires), with the chosen filling's figures at its last stage; no figures and unchanged: true without one.
    // The trigger text of a food only when it differs from the player's own on the setup he came with (the default or his kept one is not repeated).
    const shownTrigger = (setup, i, item) => { const t = (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.triggerText)((0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.effectiveTriggers)(setup, item)), orig = setups0.find((x) => x.name === setup.name); return t !== null && (!orig || t !== slotTrigger(orig, i, item)) ? t : null; };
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
    // a leader with no figure from enough fresh runs yet (`own`) has its items and tooFew: true. The stage's end replaces it with bestEntry's.
    function liveBest(kind, base, rec, live) {
        const rowOf = new Map(rec.pools.flatMap((p) => p.leaders.map((r) => [r.id, r]))), out = {};
        for (const p of players) {
            const c = live.filter((x) => x.player === p).sort(rankFirst)[0], r = c && rowOf.get(c.id);
            if (!r) continue;
            const sp = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, [...base, ...c.ops]).find((s) => s.name === p), items = bestItems(kind, sp);
            const figures = { readingSeeds: r.readingSeeds, ...(r.own ? { tooFew: true } : { gainPerUser: r.reading, low: r.low, high: r.high, ...(r.buyerNet === null ? {} : { buyerNet: r.buyerNet, netLow: r.netLow, netHigh: r.netHigh }) }) };
            // A leader without a clear gain (the buyer's gain range, the figure's otherwise, does not lie entirely above 0, or it has fewer than
            // --reading-min fresh runs, or the shared loot falls) is not a recommendation: the entry is the final's unchanged form (the player's current
            // items), flagged `unclear`, with the leader's items and figures kept as `candidate` for the panel's tooltip.
            const lo = r.buyerNet === null ? r.low : r.netLow;
            if (r.own || r.readingSeeds < readMin || r.status === 'loses' || !(Number.isFinite(lo) && lo > 0)) {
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
        return { ...(asIs ? { acceptedAsIs: true } : {}), items, empty, slots, gain: e.gain, se: e.se, df: e.df, gainPerUser: e.gain / n, sePerUser: e.se / n, ...(e.net !== undefined ? { buyerNet: e.net, buyerNetSe: e.netSe, buyerNetDf: e.netDf } : {}), ...(e.own ? { ownSuppliesPerDay: e.own.gain } : {}), stage: e.stage, ...(fresh ? { fresh } : {}) };
    }

    // ---- Search ----
    const taken = []; // the steps as they were taken (oneperslot.mjs)
    let planRows = null; // the rows of the result as the steps stand, once the steps can come
    let searchResult = null; // the report search() builds, for a stop that comes inside its long work (breathe)
    async function search() {
        const result = { args: settings.argsText, goal, errorRule, baseMult, z: zMany, ...(level.sure !== null ? { sure: level.sure } : {}), stages: stages.map((s) => `${s.k}x${s.h}`), keep, budget, budgets, budgetSource, taxLabel: _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL, players, partySize: setups0.length, options: { ...options, prices: settings.pricesKey, ...keyOptions, ...pricesMeta, levers: [...levers], maxPaybackDays: maxPayback, ...(dungeon ? { tokens } : {}), ...(levers.has('shrines') ? { shrineCap: shrineOpts.cap } : {}) }, setups: setups0, steps: [], singles: [], apart: [], overBudget: [], overPayback: [], dominated, otherStyle, skippedNoExport: [], notConfirmed: [], notBestInSlot: notBest, pickCheck: { seedsPerBlock: _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK, maxSeeds: checkMax, firstSeed: sureOffset + 1, minGainPct } };
        notConfirmedList = result.notConfirmed;
        searchResult = result;
        result.rounds = { firstSeeds: firstK, roundSeeds, unitHours: unitH, leaders: leadersK, pauseMult, coverage, readingStep: readStep, readingMin: readMin, nearRuns, lookRuns: look.runs, lookHours: look.hours, lockRule, confirmSeeds: finK, confirmHours: finH, maxRounds };
        let baseOps = [], spent = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.zeroSpend)(budgets);
        // A search for profit where one finished run's keys cost more than its chests are worth is refused before any run (keysRefusal). Else a dungeon is
        // measured first: result.dungeon has its figures as the party stands, and a tier that often fails is not searched (refuse).
        if (dungeon) {
            const perRun = sim.runValue(options.zone, options.tier, { cowbells: options.cowbells === true }), pointless = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.keysRefusal)(perRun, goal, tokens);
            if (pointless) { result.dungeon = { perRun }; return refuse(result, pointless); }
            report({ stage: 'dungeon' });
            if (!await ensure(req([], unitH, finK, 'base'))) return stop(result);
            result.dungeon = { ...(0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.dungeonFigures)(pick([], unitH, finK).map((s) => cpOf([], s, unitH)), (df) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.tMult)(coverage, df)), coverage, failedLimit: _src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.FAILED_RUNS_LIMIT };
            const refused = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.refusalOf)(result.dungeon, goal);
            if (refused) return refuse(result, refused);
            result.dungeon.failing = result.dungeon.failedShare.v > _src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.FAILED_RUNS_LIMIT; // the party does not pass this tier as it stands
            result.rankedBy = rankedBy;
            publish(result);
        }
        const kinds = ['foods', 'drinks'].filter((k) => levers.has(k)); // the ticked ones, foods first
        partsTracker = (0,_progress_mjs__WEBPACK_IMPORTED_MODULE_28__.createParts)({ stages, keep, candidates: null, maxSteps, kinds, loadouts: levers.has('loadout') ? players.length : 0, loadoutPlayers: players, loadoutFinal: finalOn, loadoutParty: partyOn, charms: charmStageOn, had: (stage) => stageRuns.of(stage) });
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
                // in the cache. None locked, and none at the run limit that passes that check, leaves him unchanged (confirmFillings in sure.mjs). A filling that fails its check reopens its player's race
                // (race reopenFor: what only it had put out comes back) on the same start, with only the players whose filling failed, until each one's
                // pick passes or none is left; a player with a confirmed filling is not reopened. baseOps then holds every confirmed filling, in party order.
                const start = baseOps, chosen = {}, freshOf = {}, asIs = new Set(), reopenFor = [];
                let open = dungeon ? await looked(fc, start, { stage: kind, keep: fillKeep, poolOf: (c) => c.player }) : fc;
                if (!open) return stop(result);
                const racing = open;
                for (;;) {
                    const res = await race(open, start, { stage: kind, byPlayer: true, onRefute: refute, onRound, onEnd: () => publish(result), onBack: markBack, reopenFor: reopenFor.splice(0), withLook: kind === 'drinks', ...(dungeon ? { hours: _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.RACE_HOURS } : {}) });
                    if (!res) return stop(result);
                    // A player whose race ended with nothing standing, only fillings stopped at the run limit: the best of them is checked in the place of a pick (nearpick.mjs), once. A Skip leaves him as he is.
                    const atLimit = new Set(res.skipped ? [] : players.filter((p) => !res.locked.has(p)).map((p) => (0,_nearpick_mjs__WEBPACK_IMPORTED_MODULE_8__.nearPickOf)(open.filter((c) => c.player === p), rankFirst)).filter(Boolean));
                    const fpool = [...res.locked.values(), ...atLimit];
                    // A pick the user accepted with "Accept current winner" is taken as it is: no check, not counted among the checks.
                    for (const c of res.accepted) asIs.add(c);
                    const checkers = players.filter((p) => fpool.some((c) => c.player === p && !asIs.has(c))); // the players with a pick to check, in party order (confirmFillings checks them in this order)
                    // The first block of every player's check is planned before the first one starts, so the row's total is the whole first-block total from the start (the stage's
                    // start arm is shared); only an extension (a pick between z/2 and z errors) adds runs, and that is not known before the readings.
                    for (const p of checkers) planSure(sureReqs(start, fpool.find((c) => c.player === p), _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK, fin.h));
                    const got = await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.confirmFillings)(players, fpool, start, async (ops, c) => {
                        const r = await confirmPick(ops, c, fin, kind, { index: checkers.indexOf(c.player) + 1, of: checkers.length });
                        return r && atLimit.has(c) ? nearChecked(c, r, kind) : r;
                    }, ({ cand, fresh, ending }) => {
                        if (atLimit.has(cand)) return; // it stays listed as about at the limit: no left-out list, and its race is not raced again
                        result.notConfirmed.push({ ...row(cand), step: null, kind: flag, fresh, ...checkOf(fresh, ending) });
                        console.log(`${kind}: ${cand.desc} not confirmed on fresh seeds (${fresh.seeds} per arm), left out`);
                        reopenFor.push(cand);
                    }, () => true, (c) => asIs.has(c));
                    if (!got) return stop(result);
                    Object.assign(chosen, got.chosen); Object.assign(freshOf, got.fresh);
                    if (!reopenFor.length) break;
                    const again = new Set(reopenFor.map((c) => c.player));
                    open = racing.filter((c) => again.has(c.player));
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
        // STAGE L, the loadout search (loadoutsearch.mjs): the best few whole ability sets of each character, the others held, on the baseline after foods and
        // drinks. result.loadout holds them; nothing is bought here (their final check comes with the books stage, below).
        if (levers.has('loadout')) {
            result.loadout = {};
            const setupsL = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps), learnedOf = (p) => exportFor(p)?.learnedAbilities ?? null;
            // One ability's mean hit and heal for its trigger value, kept in <out>/loadout-inputs.json as need.json is. `on`: what the party holds on top of the baseline.
            const measureOn = (p, on = []) => async (run) => {
                const kept = (await runStore.readAux('loadout-inputs.json')) ?? {}, id = [keyOf([...baseOps, ...on, ...run.ops]), p, run.ability, _loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__.MEASURE.seeds.join(','), _loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__.MEASURE.hours].join('|');
                if (kept[id]) return kept[id];
                report({ stage: 'loadout inputs', candidatesLeft: 0 });
                const m = await measureAbility({ ...options, setups: (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setupsL, [...on, ...run.ops]), name: p, ability: run.ability, ..._loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__.MEASURE, breathe });
                await runStore.writeAux('loadout-inputs.json', { ...kept, [id]: m });
                return m;
            };
            // Every loadout tried and what beat it, in <out>/loadouts.json: up to thousands of rows, so not in the result.
            const saveOf = (p) => async (stage, rows, kept) => { progress.loadoutKept = { ...progress.loadoutKept, [stage]: kept }; await runStore.writeAux('loadouts.json', { ...((await runStore.readAux('loadouts.json')) ?? {}), [stage]: { player: p, rows } }); };
            const log = (s) => console.log(s);
            if (partyOn) { // a dungeon: the whole party, its auras first (loadoutparty.mjs)
                const got = await (0,_loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.searchParty)({ setups: setupsL, players, items: itemDetailMap, monsters: loadoutMonsters, learnedOf, rule: { ...loadoutRule, keep: Math.min(loadoutRule.keep, _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.PARTY_KEEP) }, apply: _src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps, measureOn, saveOf, log,
                    raceOn: (on) => (cands, stage, several) => lookedRace(cands, [...baseOps, ...on], stage, several),
                    onPlayer: (p, so) => { result.auras = so.auras; result.loadout = { ...so.loadout }; publish(result); } });
                if (!got) return stop(result);
                Object.assign(result, got);
            } else for (const [i, p] of players.entries()) {
                const got = await (0,_loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_18__.searchLoadout)({ setups: setupsL, player: p, index: i + 1, items: itemDetailMap, monsters: loadoutMonsters, learned: learnedOf(p), rule: loadoutRule, log, measure: measureOn(p), save: saveOf(p),
                    race: (cands, stage, several) => race(cands, baseOps, { stage, byPlayer: false, several, onEnd: () => publish(result) }) });
                if (!got) return stop(result);
                result.loadout[p] = got;
                if (!got.best.length) partsTracker.noFinal(i + 1);
                publish(result);
            }
        }
        // A dungeon's final check: the party's new loadouts at the characters' real levels, chosen together and confirmed as one change, the first step of the plan.
        const partyStep = partyOn ? await checkParty(result, baseOps) : null;
        if (partyStep === false) return stop(result);
        const partyOps = partyStep ? setOps(partyStep.set) : [], onParty = [...baseOps, ...partyOps]; // what the stages before that step is taken build on
        if (partyOn) rankFor(onParty);
        // STAGE B, the books stage (the private design's section 10): every held ability's books and every switch to a not-learned ability,
        // each measured once against this start (the baseline after foods and drinks) by the measuring loop and the break-even rule
        // (books.mjs). The rows go to result.books; the greedy steps below merge them into the plan by payback (placement B:
        // bookPool). Its states run on the pick check's seeds (sureSeeds), first block at --books-first-hours.
        // STAGE C, the loadouts' final check (loadoutfinal.mjs), follows it for each character: the loadouts stage L kept, at the character's real levels with
        // the books worth buying, against the same start and on the same seeds; it takes from the books stage what each held ability gives and how fast it
        // grows. Its rows go to result.loadout[<player>].final, and the merge below buys the best of them as one step.
        result.books = []; result.booksApart = [];
        const bookChecks = new Map(); // a books row -> its change as confirmRow takes it, and `confirm`
        const bookWithin = new Map(); // a books row -> (canPay(cost)) => the row and its check at the levels that budget pays for (books.mjs `within`)
        const loadoutPlans = new Map(); // player -> { rows, shown (the rows as the result has them), owned, held, xpNow, undone, step }
        if (booksOn && goal === 'profit') { // (books pay by profit only: a party that still fails has none to pay them with)
            const startOps = onParty, setupsB = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, startOps), n = setups0.length;
            const q = (cp, p) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)(cp) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p); // the buyer's net of one run (buyer.mjs)
            for (const [pi, p] of players.entries()) {
                if (!BOOK_LEVERS.some((l) => levers.has(l)) && !result.loadout[p]?.best.length) continue; // no loadout to check and no books asked for: nothing here is read
                // The runs of a list of states [{ ops, k, h }], each with the start's on the same seeds; null on a stop.
                const buySeeds = (k) => seedsFor(k, buyOffset);
                const runStates = async (list, stage, seedsOf = sureSeeds) => {
                    if (stage) report({ stage, candidatesLeft: 0, checking: p });
                    return await ensure(list.flatMap(({ ops, k, h }) => seedsOf(k).flatMap((seed) => [{ ops: startOps, seed, h, tag: 'books' }, { ops: [...startOps, ...ops], seed, h, tag: 'books' }]))) === true ? true : null;
                };
                const finalStage = `loadout final ${pi + 1}`, booksStage = BOOK_LEVERS.some((l) => levers.has(l)) ? 'books' : finalStage;
                const measureBy = (run, seedsOf = sureSeeds) => async (ops, k, h) => {
                    if (!await run({ ops, k, h })) return null;
                    const vOps = [...startOps, ...ops], seeds = seedsOf(k), samples = {}, usesAll = [];
                    for (const s of seeds) { const v = cpOf(vOps, s, h); samples[s] = q(v, p) - q(cpOf(startOps, s, h), p); usesAll.push(v.players?.[p]?.abilityUsesPerDay); }
                    return { samples, uses: meanUses(usesAll) };
                };
                const measure = measureBy((state) => runStates([state], booksStage));
                // A switch needs the player's learned abilities (the export): without them no switch row is made, and the player is listed as skipped.
                const learned = Array.isArray(exportFor(p)?.learnedAbilities) ? exportFor(p).learnedAbilities : null;
                if (levers.has('books') && !learned) skipNoExport('books', p);
                const got = await (0,_books_mjs__WEBPACK_IMPORTED_MODULE_15__.booksForPlayer)({ player: p, setup: setupsB.find((x) => x.name === p), learned, buy: (h) => pricer.buy(h, 0).cost, limit: payLimit, measure, firstHours: booksFirstH, fullHours: fin.h, margin: z, max: checkMax, switches: levers.has('books') && !finalOn && !partyOn, gainsOfAll: finalOn }); // (a switch is a part of the loadout search)
                if (!got) return stop(result);
                const rows = levers.has('abilitylevels') ? got.rows : got.rows.filter((r) => r.kind === 'switch');
                const apart = got.apart.filter((r) => levers.has(r.kind === 'switch' ? 'books' : 'abilitylevels'));
                for (const r of [...rows, ...apart]) r.desc = bookDesc(r);
                result.books.push(...rows); result.booksApart.push(...apart);
                for (const r of rows) console.log(`books: ${bookRowText(r)}`);
                const confirmWith = (floor) => (row) => (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.confirmRow)(row, { measure: measureBy((state) => runStates([state], null, buySeeds), buySeeds), limit: payLimit, floor, block: _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK, max: checkMax, hours: fin.h, margin: z });
                for (const [r, check] of got.checks) bookChecks.set(r, Object.assign(check, { confirm: confirmWith(0) })); // (floor 0: books have no "too small to matter" rule)
                for (const [r, fit] of got.within) bookWithin.set(r, fit);
                if (finalOn && result.loadout[p].best.length) {
                    const setup = setupsB.find((x) => x.name === p), owned = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.ownedAbilities)(setups0.find((x) => x.name === p), learned), first = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_21__.precisions)({ firstHours: booksFirstH, fullHours: fin.h })[0];
                    const floor = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.barsFrom)(sureSeeds(first.k).map((s) => cpOf(startOps, s, first.h)), { players: [p], n, goal, metric, fraction: minGainPct / 100 }).get(p);
                    const checked = await (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.finalCheck)({ player: p, setup, best: result.loadout[p].best, owned, listed: !!learned, held: got.held, buy: (h) => pricer.buy(h, 0).cost, affordable: (cost) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost }, budgets, null), limit: payLimit, floor,
                        measure: measureBy((0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.batched)((list) => runStates(list, finalStage))), schedule: (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_21__.precisions)({ firstHours: booksFirstH, fullHours: fin.h, max: checkMax }), margin: z,
                        onRows: (list) => partRound(finalStage, [{ key: p + ':levels', rows: (0,_rowfigures_mjs__WEBPACK_IMPORTED_MODULE_29__.loadoutFigures)(list.map((r) => (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.rowOf)(p, r)), loadoutDesc) }]) });
                    if (!checked) return stop(result);
                    const shown = checked.map((r) => (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.rowOf)(p, r));
                    result.loadout[p].final = shown;
                    loadoutPlans.set(p, { rows: checked, shown, owned, held: got.held, xpNow: {}, undone: 0, step: null,
                        confirm: confirmWith(floor) });
                    for (const r of shown) console.log(`loadout: ${loadoutRowText(r)}`);
                }
                publish(result);
            }
        }
        // STAGE M, the charms (charms.mjs): per player one charm at most, by the levels it brings against the same start. Its row goes to result.charms and into the merge below.
        result.charms = []; result.charmsApart = []; result.skillGains = {};
        const mooUnder = new Map(); // player -> (charm) => the week of MooPass once that charm is in the plan, { row, check }
        const charmAgain = new Map(); // player -> (affordable) => the charm to take in place of one the budget no longer pays for, its row in result.charms; null: none fits
        if (charmStageOn && goal === 'profit') {
            const startOps = onParty, setupsB = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, startOps), n = setups0.length, q = (cp, p) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)(cp) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p);
            for (const p of players) {
                const setup = setupsB.find((x) => x.name === p), worn = slotItem(setupsB, p, 'charm'), per = (c) => xpPerBase(c ? (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)([setup], [{ op: 'equip', player: p, slot: 'charm', item: c.item, level: c.level }])[0] : setup);
                const measureOn = (seedsOf, stage) => { const run = (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.batched)(async (list) => {
                    if (stage) report({ stage, candidatesLeft: 0, checking: p });
                    return await ensure(list.flatMap(({ ops, k, h }) => seedsOf(k).flatMap((seed) => [{ ops: startOps, seed, h, tag: 'charms' }, { ops: [...startOps, ...ops], seed, h, tag: 'charms' }]))) === true ? true : null;
                }); return async (ops, k, h) => {
                    if (!await run({ ops, k, h })) return null;
                    const vOps = [...startOps, ...ops], seeds = seedsOf(k);
                    return { samples: Object.fromEntries(seeds.map((s) => [s, q(cpOf(vOps, s, h), p) - q(cpOf(startOps, s, h), p)])), xp: (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_13__.ratesOf)(seeds.map((s) => cpOf(vOps, s, h)), p) };
                }; };
                const cands = (0,_charms_mjs__WEBPACK_IMPORTED_MODULE_17__.charmCands)({ setup, skills: ['main_hand', 'two_hand'].some((h) => slotItem(setupsB, p, h)) ? (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_13__.trainedSkills)(setup, itemDetailMap, combatStyleDetailMap) : [], items: itemDetailMap, per, levelsOf: (h) => pricer.listedLevels(h), owned: levers.has('owned') ? exportFor(p)?.inventory ?? [] : [],
                    price: (item, level) => pricer.swap(worn?.itemHrid ?? null, worn?.enhancementLevel ?? 0, item, level) });
                // A week of MooPass, unless the party already fights with it: bags of Cowbells at the ask, and its XP by what the skills' levels are worth (moopass.mjs).
                const mode = exportFor(p)?.gameMode ?? setup.gameMode, offer = options.moopass ? null : (0,_moopass_mjs__WEBPACK_IMPORTED_MODULE_16__.mooOffer)({ mode, ask: pricer.buy(_moopass_mjs__WEBPACK_IMPORTED_MODULE_16__.MOOPASS.bag, 0).cost, affordable: (cost) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost: { cost } }, budgets, null) });
                const moo = offer && !offer.why ? { cost: offer.cost, wisdom: wisdomOf(setup, options) } : null;
                const got = await (0,_charms_mjs__WEBPACK_IMPORTED_MODULE_17__.charmsForPlayer)({ player: p, setup, cands, per, xpNow: (0,_charms_mjs__WEBPACK_IMPORTED_MODULE_17__.skillXpNow)(setup, exportFor(p)?.skillXp), limit: payLimit, measure: measureOn(sureSeeds, 'charms'), firstHours: booksFirstH, fullHours: fin.h, margin: z, max: checkMax, affordable: (cost) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost: { cost } }, budgets, null), moo });
                if (!got) return stop(result);
                const from = worn ? { item: worn.itemHrid, level: worn.enhancementLevel } : null, named = (r) => Object.assign(r, { from, desc: `${p} charm ${worn ? `${short(worn.itemHrid)} +${worn.enhancementLevel}` : 'empty'} -> ${short(r.item)} +${r.level}` });
                got.others.forEach(named);
                result.skillGains[p] = got.gains; result.charmsApart.push(...got.others);
                const checked = (row, check) => bookChecks.set(row, Object.assign(check, { confirm: (check) => (0,_charms_mjs__WEBPACK_IMPORTED_MODULE_17__.confirmCharm)(check, { measure: measureOn((k) => seedsFor(k, buyOffset), null), limit: payLimit, block: _sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK, max: checkMax, hours: booksFirstH, margin: z }) }));
                const keep = ({ row, check }) => {
                    result.charms.push(named(row));
                    checked(row, check);
                    console.log(`charms: ${row.desc}, cost ${fmt(row.cost)}, payback ${paybackWords(row.payback)}`);
                    return row;
                };
                if (got.row) keep(got);
                if (offer?.why) result.charmsApart.push({ kind: 'moopass', player: p, slot: 'moopass', desc: `${p} MooPass ${_moopass_mjs__WEBPACK_IMPORTED_MODULE_16__.MOOPASS.days} days`, cost: offer.cost, sum: null, payback: null, skills: [], notTaken: offer.why });
                const week = got.moo(null);
                if (week) {
                    if (!mode) week.row.kindUnknown = true;
                    result.charms.push(week.row); checked(week.row, week.check);
                    mooUnder.set(p, (charm) => { const { row, check } = got.moo(charm); checked(week.row, check); for (const k of ['sumErr', 'paybackLow', 'paybackHigh', 'measured']) delete week.row[k]; return Object.assign(week.row, row); }); // (what a check read under the old charm no longer stands)
                    console.log(`moopass: ${week.row.desc}, cost ${fmt(week.row.cost)}, payback ${paybackWords(week.row.payback)}`);
                }
                if (got.row) charmAgain.set(p, (fits) => {
                    const next = got.again(fits);
                    if (next) result.charmsApart = result.charmsApart.filter((r) => r.player !== p || r.item !== next.row.item || r.level !== next.row.level); // (it was listed as left out)
                    return next && keep(next);
                });
            }
            publish(result);
        }
        if (levers.has('triggers')) { report({ stage: 'probe' }); probeStore = await probeBase(onParty); }
        const setupsBase = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, onParty);
        let cands = await candsOfAll((p) => allCandidates(setupsBase, p));
        if (onlyCands) cands = cands.filter((c) => onlyCands.includes(c.id));
        result.apart = cands.filter((c) => !c.cost.known).map((c) => ({ id: c.id, player: c.player, kind: c.kind, desc: c.desc, note: c.cost.note }));
        // Priced but over its own player's budget: listed in their own group, never ranked (so a result with no steps says why).
        result.overBudget = cands.filter((c) => c.cost.known && !(0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)(c, budgets, null)).map((c) => ({ id: c.id, player: c.player, kind: c.kind, desc: c.desc, cost: c.cost.cost, ...(c.cost.costBound ? { costBound: c.cost.costBound } : {}), ...priceFields(c.cost) }));
        cands = cands.filter((c) => c.cost.known && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)(c, budgets, null)); // each within its own player's budget
        // Monotone levers first (3.2 item 1), then the rest; screen then halving.
        cands.sort((a, b) => (b.monotone - a.monotone));
        result.candidates = cands.length;
        result.candidateList = cands.map((c) => ({ id: c.id, player: c.player, kind: c.kind, ops: c.ops, desc: c.desc, cost: c.cost.cost, path: c.cost.path, note: c.cost.note || "", ...(c.cost.split ? { shrineSplit: c.cost.split } : {}) }));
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
                if (!result.overPayback.some((x) => x.id === c.id)) result.overPayback.push({ ...row(c), paybackDays: (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(c.cost.cost, fresh.buyerNet) });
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
        const refineAt = (chainOps, c, fin, visited) => (0,_refine_mjs__WEBPACK_IMPORTED_MODULE_39__.refineTrigger)(c, {
            locals: (cur) => {
                const at = [...chainOps, ...cur.ops];
                const all = (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.localCands)((0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, at).find((x) => x.name === c.player), c.player, probeStore, c.owner);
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
            join: (cur, next) => { visited.add(keyOf([...chainOps, ...next.ops])); return { ...next, desc: (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_10__.joinTriggerDesc)(cur.desc, next.desc), est: undefined, history: undefined }; },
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
        const horizon = askedLimit; // the user's limit, or the 5-year horizon
        const bookPick = (r) => ({
            id: `${r.kind}:${r.player}:${r.slot}:${short(r.ability)}:${r.to}`, kind: r.kind === 'switch' ? 'switch' : 'books', player: r.player, ops: r.ops, groups: [`${r.player}:ability${r.slot}`], monotone: false,
            desc: bookDesc(r), cost: { cost: r.cost, known: true, path: '', ...(r.costBound ? { costBound: r.costBound } : {}) },
            est: { gain: r.gain, se: r.gainSe, df: r.seeds - 1, net: r.gain, netSe: r.gainSe, netDf: r.seeds - 1, payback: r.payback, accepted: true, stage: 'books' }, book: r });
        const bookPool = result.books.filter((r) => r.ops && r.payback != null && r.payback <= horizon).map(bookPick);
        const bookAt = (b, at) => ({ ops: b.book.ops.map((o) => ({ ...o, index: at })), groups: [`${b.player}:ability${at}`] }); // the slot its ability is in now
        // (a charm's row goes the same way: measured once against the baseline, checked on fresh seeds, bought when its payback is the shortest)
        const ONLY_XP = new Set(['charm', 'moopass']); // no gain on the day bought: their gain comes with the levels
        const xpPick = (r, id) => ({ id: `${r.player}:${id}`, kind: r.kind, player: r.player, slot: r.slot, ops: r.ops, groups: [`${r.player}:${r.slot}`], monotone: false, desc: r.desc, cost: { cost: r.cost, known: true, path: r.path, note: r.note },
            est: { gain: 0, se: 0, df: 1, net: 0, netSe: 0, netDf: 1, payback: r.payback, accepted: true, stage: 'charms' }, book: r });
        const charmPick = (r) => xpPick(r, `charm=${short(r.item)}+${r.level}`);
        // (a week of MooPass too; one that does not pay back stays in the pool, closed, since a charm in the plan may change that)
        const mooPick = (r) => xpPick(r, 'moopass');
        const mooFits = (r) => { if (r.payback !== null) delete r.notTaken; else r.notTaken = 'noPayback'; };
        result.charms.filter((r) => r.kind === 'moopass').forEach(mooFits);
        bookPool.push(...result.charms.map((r) => (r.kind === 'moopass' ? mooPick(r) : charmPick(r))));
        // What the budget left no longer pays for gives its place to the best that fits, by the gains already measured: a charm to another charm, books to fewer levels of the same
        // ability (and back to more, should a later step free Coin). Books of which nothing fits stay as they were, too dear to be offered.
        const fitRows = () => {
            for (const b of bookPool.filter((x) => bookWithin.has(x.book) && !x.book.step && !x.book.notTaken)) {
                const within = bookWithin.get(b.book), { row, check } = within((cost) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: b.player, cost: { cost } }, budgets, spent)) ?? within(() => true);
                if (row.to === b.book.to) continue;
                delete b.book.byBudget; delete b.book.gainDf;
                Object.assign(b.book, row, { desc: bookDesc(row) });
                Object.assign(bookChecks.get(b.book), check, { confirmed: false });
                Object.assign(b, bookPick(b.book), b.at === undefined ? {} : bookAt(b, b.at));
            }
            for (const b of bookPool.filter((x) => x.kind === 'charm' && !x.book.step && !x.book.notTaken && !(0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)(x, budgets, spent))) {
                b.book.notTaken = 'overBudget';
                const r = charmAgain.get(b.player)((cost) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: b.player, cost: { cost } }, budgets, spent));
                if (r) bookPool.push(charmPick(r));
            }
        };
        // A character's checked loadout, the one to buy on the plan as it stands (loadoutfinal.mjs loadoutNow: priced again after every step, on what is left of
        // the budget): one step, and the last change to that character's abilities. null: none, or one is in the plan.
        const bookPrice = (h) => pricer.buy(h, 0).cost;
        const aurasBeside = (p, setupsNow) => new Set(setupsNow.filter((s) => s.name !== p).flatMap((s) => (s.abilities || []).map((a) => a?.abilityHrid)).filter((h) => h && (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_27__.isAura)(abilityDetailMap[h])));
        const loadoutRow = (p, setupsNow) => {
            const plan = loadoutPlans.get(p);
            if (!plan || plan.step) return null;
            const taken = aurasBeside(p, setupsNow), abilities = setupsNow.find((s) => s.name === p).abilities;
            // (each at the levels the budget left pays for)
            (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.rowsWithin)(plan.rows, (loadout) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost: (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.booksChange)(abilities, loadout, plan.owned, bookPrice) }, budgets, spent)).forEach((r, i) => {
                if (r !== plan.rows[i]) { plan.rows[i] = r; Object.assign(plan.shown[i], (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.rowOf)(p, r)); }
            });
            const now = (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.loadoutNow)(plan.rows, { owned: plan.owned, buy: bookPrice, limit: horizon, abilities, xpNow: plan.xpNow, undone: plan.undone, taken, affordable: (cost) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost }, budgets, spent) });
            if (!now) return null;
            const gain = now.row.gain - plan.undone, shown = plan.shown[plan.rows.indexOf(now.row)];
            return { id: `${now.row.id}@${now.row.levels.map((l) => l.to).join(',')}`, kind: 'loadout', player: p, ops: now.row.ops, monotone: false, desc: loadoutDesc(shown), cost: now.cost, loadout: shown,
                groups: [...[0, 1, 2, 3, 4].map((i) => `${p}:ability${i}`), ...now.row.levels.map((l) => `${p}:trigger:${l.ability}`)], est: { gain, se: now.row.gainSe, df: now.row.seeds - 1, net: gain, netSe: now.row.gainSe, netDf: now.row.seeds - 1, payback: now.payback, accepted: true, stage: 'loadout' } };
        };
        // The book rows and the loadouts the plan can still buy, the shortest payback first.
        const openRows = () => {
            fitRows();
            const setupsNow = loadoutPlans.size ? (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps) : [];
            return [...bookPool.filter((b) => !b.book.step && !b.book.notTaken && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)(b, budgets, spent)), ...[...loadoutPlans.keys()].map((p) => loadoutRow(p, setupsNow)).filter(Boolean)].sort((a, b) => a.est.payback - b.est.payback);
        };
        const nextRow = () => openRows()[0] ?? null;
        fitRows();
        // The rows not yet taken that their player's budget can pay, as rows of the race's paid pool (status 'books'): the rounds table and its chart
        // list them by payback beside the race's own changes, the order the merge buys in. Display only: the race reads none of them. Their figure is
        // the buyer's gain on the day bought (measured once, not run again), its range the errors of the check; no party figure (the books stage measures the buyer's).
        const bookRows = (key) => (key !== 'paid' ? [] : openRows().filter((b) => b.cost.cost > 0).map((b) => ({ b, of: b.book ?? b.loadout })).map(({ b, of }, i) => ({
            id: b.id, built: -1 - i, player: b.player, desc: b.desc, change: null, cost: b.cost.cost, seeds: of.seeds, readingSeeds: of.seeds, searchHours: null, readHours: null, hours: null,
            tooFew: false, few: false, status: 'books', screen: b.est.net, reading: null, low: null, high: null, buyerNet: b.est.net, ...((m) => ({ netLow: m === null ? null : b.est.net - m, netHigh: m === null ? null : b.est.net + m }))((0,_margin_mjs__WEBPACK_IMPORTED_MODULE_12__.halfWidth)(b.est.netSe, b.est.netDf, coverage)),
            payback: b.est.payback, paybackLow: null, paybackHigh: null, ...(b.book ? { book: { mark: b.book.mark, knee: b.book.knee, to: b.book.to, upTo: b.book.upTo } } : { loadout: true }) })));
        const pickPayback = (list) => { const cost = list.reduce((a, m) => a + m.cost.cost, 0); return cost <= 0 ? 0 : (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(cost, list.reduce((a, m) => a + (m.est?.net ?? 0), 0)) ?? Infinity; };
        // One row per slot (oneperslot.mjs): what the result shows and applies. `taken`: the steps as they were taken; `readAgain`: the readings of the rows
        // whose setup underneath is not the one they were measured on, made once, before the confirmation. The search itself reads neither.
        const readAgain = new Map(), memberOf = (m, reading) => ({ id: m.id, desc: m.desc, player: m.player, kind: m.kind, owner: m.owner, ops: m.ops, cost: m.cost.cost, spend: (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.spendOf)(m), costPath: m.cost.path, note: m.cost.note || '', ...(m.cost.costBound ? { costBound: m.cost.costBound } : {}), ...(m.cost.split ? { shrineSplit: m.cost.split } : {}), reading });
        const estReading = (m) => ({ gain: m.est.gain, se: m.est.se, df: m.est.df, ...(m.est.net !== undefined ? { buyerNet: m.est.net, buyerNetSe: m.est.netSe, buyerNetDf: m.est.netDf } : {}) });
        planRows = () => {
            const start = result.baselineOps ?? [], rows = (0,_oneperslot_mjs__WEBPACK_IMPORTED_MODULE_7__.rowsOf)(taken, (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, start), _src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps), under = [];
            let ops = start;
            for (const r of rows) { under.push(ops); ops = [...ops, ...(0,_oneperslot_mjs__WEBPACK_IMPORTED_MODULE_7__.rowOps)(r)]; }
            // A books or loadout row was measured against the start, not on top of the rows before it: never stale.
            const stale = rows.map((r, i) => r.merged || taken[r.step].by !== goal || // (read by another measure than the result's)
                (!result.steps[r.step].book && !result.steps[r.step].loadout && keyOf(under[i]) !== keyOf(taken[r.step].under)));
            const steps = (0,_oneperslot_mjs__WEBPACK_IMPORTED_MODULE_7__.resultRows)(rows, result.steps, { n: setups0.length, zero: (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.zeroSpend)(budgets), paybackDays: (cost, net) => (cost > 0 && net > 0 ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(cost, net) : null), stale: (i) => stale[i], readingOf: (i) => readAgain.get(keyOf([...under[i], ...(0,_oneperslot_mjs__WEBPACK_IMPORTED_MODULE_7__.rowOps)(rows[i])]) + under[i].length) ?? null });
            return { rows, steps, under, stale };
        };
        // Measures the stale rows again: each on top of the rows above it as they now are, on as many seeds as the longest check of its steps (16 at least); a row of several
        // changes also without each of them in turn. One that is no sure gain any more stays, with its new figure. false: a stop or the time limit.
        const measureRowsAgain = async () => {
            const { rows, under, stale } = planRows(), jobs = [];
            rows.forEach((r, i) => {
                if (!stale[i]) return;
                const k = Math.max(_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.SURE_BLOCK, ...r.steps.map((s) => result.steps[s].fresh?.seeds ?? 0)), changes = r.parts.flatMap((p) => p.changes), whole = (0,_oneperslot_mjs__WEBPACK_IMPORTED_MODULE_7__.rowOps)(r);
                const arms = [{ base: under[i], ops: whole, changes }, ...(changes.length > 1 ? changes.map((c) => ({ base: [...under[i], ...changes.filter((x) => x !== c).flatMap((x) => x.ops)], ops: c.ops, changes: [c] })) : [])];
                jobs.push({ id: keyOf([...under[i], ...whole]) + under[i].length, k, arms });
            });
            if (!jobs.length) return true;
            console.log(`${nOf(jobs.length, 'row')} measured again, one row per slot`);
            if (!await ensure(jobs.flatMap(({ k, arms }) => arms.flatMap((a) => sureReqs(a.base, { ops: a.ops }, k, fin.h))))) return false;
            for (const { id, k, arms } of jobs) {
                const read = (a, player) => freshRead(a.base, { ops: a.ops, player }, k, fin.h), [whole, ...single] = arms, buyers = [...new Set(whole.changes.map((c) => c.player))], by = buyers.map((p) => [p, read(whole, p)]);
                const weakest = by.reduce((a, x) => (goal === 'profit' && a && a[1].buyerNet / (a[1].buyerNetSe || 1) <= x[1].buyerNet / (x[1].buyerNetSe || 1) ? a : x), null)[1];
                readAgain.set(id, { ...weakest, accepted: by.every(([, r]) => r.accepted), ...(goal === 'profit' && buyers.length > 1 ? { buyers: Object.fromEntries(by.map(([p, r]) => [p, { buyerNet: r.buyerNet, buyerNetSe: r.buyerNetSe, buyerNetDf: r.buyerNetDf }])) } : {}), ...(single.length ? { marginals: single.map((a) => read(a, a.changes[0].player)) } : {}) });
            }
            return true;
        };
        let step = 0;
        // A far jump (`far`, the levers: a room or one shrine many levels up) that the payback limit ruled out is set aside (`aside`, ids) when a step is taken, not raced
        // again after every step: its room or shrine is as it was. When no change is left that pays, those set aside whose best case was in reach (lastlook.mjs) are measured once more on the setup as it then
        // stands, in the same stage and under the same cuts (`looking`, their ids): one that pays is a step like any other, and the search goes on; none, and the search ends.
        const aside = new Set();
        let looking = null;
        const lookAgain = async (at) => {
            if (!lastLookOn || looking || step >= maxSteps || !aside.size || at in endedByUser || at in endedByCap) return false;
            const setupsNow = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps), have = new Set(cur.map((c) => c.id));
            const back = guard((await candsOfAll((p) => allCandidates(setupsNow, p))).filter((c) => aside.has(c.id) && !have.has(c.id) && !dead.has(c.id) && c.cost.known && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)(c, budgets, spent)));
            aside.clear();
            if (!back.length) return false;
            console.log(`step ${step + 1}: last look at ${nOf(back.length, 'far jump')} set aside by the payback limit`);
            looking = new Set(back.map((c) => c.id));
            cur = [...cur, ...back];
            return true;
        };
        const REBUILT = new Set(['equip', 'owned', 'house', 'shrine', 'order']);
        const takeStep = async (members, fresh, asIs, marginals, orig = members[0], closeTo = null) => {
            checkOff(); // the pick is taken: its row is done
            for (const m of members) { spent = (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.pay)(spent, m); purchases = (0,_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.bookPurchases)(purchases, m); }
            taken.push({ by: goal, ops: setOps(members), under: baseOps, purchases, members: members.map((m) => memberOf(m, members.length > 1 ? marginals?.get(m) ?? estReading(m) : fresh ?? estReading(m))) });
            baseOps = [...baseOps, ...setOps(members)];
            chain.add(keyOf(baseOps));
            const inPlan = new Set([orig.id, ...members.map((m) => m.id)]);
            result.overPayback = result.overPayback.filter((x) => !inPlan.has(x.id)); // refused as too late at an earlier step, taken now: no longer left out
            const running = { runningCost: Object.values(spent).reduce((a, x) => a + x, 0), runningSpend: { ...spent } };
            if (members.length === 1) {
                const best = members[0];
                // `accepted` is the pick check's reading, the one that decided: the search's own few seeds may have read the same change as not accepted.
                // A books or switch row: its gain is the buyer's (the stage measures no party gain), its payback the row's own; versus: the race pick's payback it beat.
                const book = best.book || best.loadout ? { ...(best.loadout?.party ? {} : { gainPerUser: null, sePerUser: null }), ...(best.book ? { book: best.book } : { loadout: best.loadout }), versus: Number.isFinite(best.versus) ? best.versus : null } : {};
                result.steps.push({ ...row(best), ...(asIs ? { acceptedAsIs: true } : fresh ? { fresh, accepted: fresh.accepted } : { fresh }), ...(closeTo ? { closeTo } : {}), kind: best.kind, owner: best.owner, ...book, ...running });
                console.log(`step ${step + 1}: ${best.desc}, gain ${pmText(best.est.gain, best.est, 'se')}, cost ${fmt(best.cost.cost)}`);
            } else {
                const cost = members.reduce((a, m) => a + m.cost.cost, 0), n = setups0.length, ps = [...new Set(members.map((m) => m.player))];
                // Payback per buyer (design: his members' cost over his own net, the limit on him): the row shows the buyer the limit binds, the longest payback,
                // with that buyer's net; every buyer's figures stay on the step (buyers), so a window draws them and never recomputes them.
                const buyers = goal === 'profit' && fresh.buyers ? Object.fromEntries(Object.entries(fresh.buyers).map(([p, b]) => [p, { ...b, payback: b.cost > 0 && b.buyerNet > 0 ? (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackDays)(b.cost, b.buyerNet) : null }])) : null;
                const binding = buyers && Object.entries(buyers).reduce((a, e) => (!a || (e[1].payback ?? -1) > (a[1].payback ?? -1) ? e : a), null);
                const mark = (r) => r && { gainPerUser: r.gain / n, sePerUser: r.se / n, df: r.df, ...(r.buyerNet !== undefined ? { buyerNet: r.buyerNet, buyerNetSe: r.buyerNetSe, buyerNetDf: r.buyerNetDf } : {}), seeds: r.seeds };
                result.steps.push({ ...(goal !== ownGoal ? { rankedBy: goal } : {}), id: (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.setKey)(members), player: ps.length === 1 ? ps[0] : null, players: ps, ops: setOps(members), desc: members.map((m) => m.desc).join(' + '), ...perUser(fresh.gain, fresh.se), gain: fresh.gain, se: fresh.se, df: fresh.df, cost,
                    ...(binding ? { buyerNet: binding[1].buyerNet, buyerNetSe: binding[1].buyerNetSe, buyerNetDf: binding[1].buyerNetDf, payer: binding[0], buyers } : {}), payback: binding ? binding[1].payback : null, accepted: true, fresh, kind: 'set',
                    costPath: members.map((m) => m.cost.path).filter(Boolean).join(' + '), note: '', members: members.map((m) => ({ id: m.id, desc: m.desc, player: m.player, cost: m.cost.cost, kind: m.kind, costPath: m.cost.path, ...(m.cost.insteadOf ? { insteadOf: m.cost.insteadOf, ...(m.cost.purchase ? { purchase: m.cost.purchase } : {}) } : {}), marginal: mark(marginals?.get(m)) })), ...running });
                console.log(`step ${step + 1}: together ${members.map((m) => m.desc).join(' + ')}, gain ${pmText(fresh.gain, fresh, 'se')}, cost ${fmt(cost)}`);
            }
            publish(result); // snapshot 5: a confirmed step; the row is final
            step++;
            const setupsNow = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps);
            // The books rows not yet taken follow the plan: their op goes to the slot their ability is in now (a reorder moves it); a row whose ability a step took out is closed.
            for (const b of bookPool) {
                if (b.kind === 'moopass') { // a charm in the plan changes where the week's XP goes
                    const charm = members.find((m) => m.kind === 'charm' && m.player === b.player);
                    if (charm && !b.book.step) { mooFits(mooUnder.get(b.player)(charm.book)); b.est.payback = b.book.payback; }
                    continue;
                }
                if (b.book.step || b.book.notTaken || b.kind === 'charm') continue;
                const at = (0,_books_mjs__WEBPACK_IMPORTED_MODULE_15__.bookSlotNow)(b.book, setupsNow.find((x) => x.name === b.player).abilities);
                if (at === null) b.book.notTaken = 'slotTaken';
                else Object.assign(b, { at }, bookAt(b, at));
            }
            // What the step means for the checked loadouts of the characters it changed: a loadout is in the plan (the book rows of its abilities are closed: it has their
            // levels); books on a held ability are in it (its XP, and a loadout that keeps it pays only the rest); any other change to an ability, its slot or its trigger
            // is one a loadout takes back, so its gain is no longer that loadout's.
            for (const m of members) {
                const plan = loadoutPlans.get(m.player);
                if (!plan) continue;
                if (m.loadout) { plan.step = m.loadout.step = result.steps.length; for (const b of bookPool) if (b.player === m.player && !ONLY_XP.has(b.kind) && !b.book.step) b.book.notTaken ??= 'slotTaken'; continue; }
                const on = m.book && plan.held.find((h) => h.ability === m.book.ability);
                if (on) plan.xpNow[on.ability] = on.xp + m.book.books * on.bookXp;
                else if (m.groups.some((g) => g.startsWith(`${m.player}:ability`) || g.startsWith(`${m.player}:trigger:/abilities/`))) plan.undone += (members.length > 1 ? marginals?.get(m) : fresh)?.buyerNet ?? m.est?.net ?? 0;
            }
            const touched = new Set(members.flatMap((m) => m.groups));
            const ids = new Set(members.flatMap((m) => [m.id, m === members[0] ? orig.id : m.id]));
            looking = null;
            const setAside = (c) => c.far && c.out === 'payback';
            for (const c of cur) if (setAside(c)) { if ((0,_lastlook_mjs__WEBPACK_IMPORTED_MODULE_36__.inReach)(c, { goal, mult: pauseMult, payLimit })) aside.add(c.id); else aside.delete(c.id); }
            const survivors = new Set(cur.filter((c) => !ids.has(c.id) && c !== orig && !c.timeOnly && !setAside(c)).map((c) => c.id));
            cur = (await candsOfAll((p) => allCandidates(setupsNow, p))).filter((c) => !dead.has(c.id) && c.cost.known && (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)(c, budgets, spent) && (
                c.groups.some((g) => touched.has(g)) && REBUILT.has(c.kind)
                    ? (c.monotone || !onlyCands || onlyCands.includes(c.id))
                    : c.groups.some((g) => touched.has(g)) && (c.kind === 'trigger' || c.kind === 'food-fill') ? false // stale: built on the owner's old list / old foods
                        : survivors.has(c.id)));
            // (The owner's coordinate-wise rounds ran before the pick was confirmed: refineTrigger.)
            cur = guard(cur).filter((c) => !c.timeOnly);
        };
        if (partyStep) {
            await takeStep(partyStep.set, partyStep.fresh, false, partyStep.marginals);
            for (const m of partyStep.set) m.loadout.step = result.steps.length;
            cands = cur; // each change alone is measured on top of it
            publish(result);
        }
        for (; step <= maxSteps;) { // (the race runs once more after the last step, so the leaders are the ones for the final base; no pick joins past maxSteps)
            const label = `step ${step + 1}`, at = step === 0 ? 'screen' : `greedy step ${step}`; // `at`: this step's race stage, the row its checks are drawn on
            // A leader that fails the pick check on its reading seeds leaves the race (refusePick; inRace: it had no run of its own).
            const refuteStep = (c, p) => {
                refusePick(c, c, p, { inRace: true });
                publish(result);
            };
            const res = await race(cur, baseOps, { stage: at, byPlayer: false, onRefute: refuteStep, onEnd: () => publish(result), onBack: markBack, reopenFor: reopenFor.splice(0), failedSets: failedAt(baseOps), left: (p) => (p in budgets ? budgets[p] - (spent[p] ?? 0) : 0), extraRows: step < maxSteps ? bookRows : null, lastLookAt: looking?.size ?? 0 });
            if (!res) return stop(result);
            // From here until its pick is taken (takeStep) or left out (the next race), the Change's work is its check on its row (checkOn): the original base the
            // first step's single rows need, a trigger pick's refinement and its measurement, a budget-group race, the pick check itself. A race that picked
            // nothing, the race after the last step and a pick taken as it is ("Accept current winner") have no check: the row is done.
            const nearPick = step < maxSteps && !res.locked && !res.set && !res.groups && !nextRow() ? (0,_nearpick_mjs__WEBPACK_IMPORTED_MODULE_8__.nearPickOf)(looking ? cur.filter((c) => looking.has(c.id)) : cur, rank) : null; // nothing left but changes stopped at the run limit: the best of them is checked (after the last look: of those it measured)
            const toCheck = step >= maxSteps ? null : nearPick ? [nearPick] : res.groups ? [...new Set(res.groups.flat())] : res.set ? res.set : res.locked && !res.accepted.includes(res.locked) ? [res.locked] : null;
            if (toCheck) checkOn(label, at, whatOf(toCheck));
            if (!singlesDone) {
                singlesDone = true;
                // With a pick, the original base's runs count on that Change's check (checkOn above). With none, they are a part of their own ('base'), so the
                // window shows the search's last measurement and not a finished search that goes on for minutes.
                if (!toCheck) report({ stage: 'base', candidatesLeft: 0 });
                // The original base (no food or drink change), per user, in the goal's unit: the mean over the base seeds of the confirmation's block.
                // The rows below are measured against the baseline, this figure stays the original base.
                if (!await ensure(req([], fin.h, fin.k * baseMult, 'base'))) return stop(result);
                Object.assign(result, baseFigure(pick([], fin.h, fin.k * baseMult).map((i) => val([], i, fin.h))));
                if (!toCheck) partRound('base', [{ key: 'base', col: 'figure', rows: [{ id: 'base', value: result.basePerUser, pm: result.basePm, seeds: fin.k * baseMult }] }]);
                ({ rows: result.singles, notShown: result.singlesNotShown } = singleRows(cands, baseOps, result.singles));
                publish(result); // snapshot 4: the first race has a pick (each change alone, the base)
            }
            logCandidates(step + 1, res.leaders.filter((c) => !c.timeOnly).slice(0, 5));
            // The merge: the best row not yet taken against the race's pick (a lone pick, a set, or the first budget group); a pick the user
            // accepted as it is always joins. The row with the shorter payback is bought; the race runs again on top of it.
            const racing = res.locked ? [res.locked] : res.set ?? res.groups?.[0] ?? [], versus = racing.length ? pickPayback(racing) : Infinity;
            let rowNext = step < maxSteps && !res.accepted?.length ? nextRow() : null;
            // A books row or a loadout is checked on runs of its own before it is bought (loadoutfinal.mjs confirmRow); with its new figures, or without it, the next row is asked for again.
            for (; rowNext && rowNext.est.payback < versus; rowNext = nextRow()) {
                const plan = rowNext.loadout ? loadoutPlans.get(rowNext.player) : null, row = plan ? plan.rows[plan.shown.indexOf(rowNext.loadout)] : bookChecks.get(rowNext.book);
                if (row.confirmed) break;
                checkOn(label, at, whatOf([rowNext]));
                const sure = await (plan ?? row).confirm(row);
                if (sure === null) return stop(result);
                if (plan) { Object.assign(rowNext.loadout, (0,_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.rowOf)(rowNext.player, row)); result.loadout[rowNext.player].final = [...plan.shown].sort(_loadoutfinal_mjs__WEBPACK_IMPORTED_MODULE_20__.soonestFirst); } // (plan.shown keeps its order: it goes with plan.rows)
                else {
                    Object.assign(rowNext.book, { gain: row.gain, gainSe: row.gainSe, gainDf: row.seeds - 1, payback: row.payback, ...(ONLY_XP.has(rowNext.kind) ? { sum: row.sum, sumErr: row.sumErr, net: row.sum - row.cost, paybackLow: row.paybackLow, paybackHigh: row.paybackHigh, measured: row.measured, seeds: row.seeds, hours: row.hours } : {}) });
                    Object.assign(rowNext.est, { gain: row.gain, se: row.gainSe, df: row.seeds - 1, net: row.gain, netSe: row.gainSe, netDf: row.seeds - 1, payback: row.payback });
                    if (!sure) rowNext.book.notTaken = row.status === 'unsettled' ? 'unsettled' : 'noPayback';
                }
                console.log(`${label}: ${rowNext.desc} ${sure ? 'confirmed' : `not confirmed (${row.status})`} on fresh runs, gain ${pmText(row.gain, row, 'gainSe')}`);
                if (!sure) checkOff();
                publish(result);
            }
            if (rowNext) {
                if (rowNext.est.payback < versus) {
                    rowNext.versus = versus;
                    if (rowNext.book) for (const b of bookPool) if (b !== rowNext && b.player === rowNext.player && (b.book.slot === rowNext.book.slot || (b.book.ability && b.book.ability === rowNext.book.ability))) b.book.notTaken ??= 'slotTaken';
                    console.log(`${label}: ${rowNext.desc}, payback ${paybackWords(rowNext.est.payback)}, before the race's pick (${Number.isFinite(versus) ? paybackWords(versus) : 'none'})`);
                    await takeStep([rowNext], null, false, null);
                    if (rowNext.book) rowNext.book.step = result.steps.length;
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
                        console.log(`  ${label}: ${c.desc} refined to ${cand.desc}, gain ${pmText(cand.est.gain, cand.est, 'se')}`);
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
                const gc = res.groups.map((g) => ({ id: (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.setKey)(g), kind: 'group', members: g, player: g[0].player, buyers: [...new Set(g.map((m) => m.player))], desc: g.map((m) => m.desc).join(' + '), ops: setOps(g), groups: [...new Set(g.flatMap((m) => m.groups))], monotone: false, cost: { cost: 0, known: true, path: '' } }));
                const gr = await race(gc, baseOps, { stage: `${step === 0 ? 'screen' : `greedy step ${step}`} groups`, byPlayer: false, onRefute: (c) => console.log(`${label}: the group ${c.desc} not confirmed on its reading seeds`), onEnd: () => publish(result), asCheck: true });
                if (!gr) return stop(result);
                const win = gr.locked ?? (gr.set?.length === 1 ? gr.set[0] : null);
                if (!win) { failedAt(baseOps).add(res.togetherKey); console.log(`${label}: no budget group won, the set is put by`); continue; }
                res.set = win.members;
            }
            if (res.set && step < maxSteps) {
                const got = await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.checkSet)(res.set, measureSet(baseOps, fin, label, at), { z, goal, max: checkMax });
                if (got === null) return stop(result);
                if (!got.passed) leftOutByCheck(at, got.set, got.fresh, got.ending);
                if (!got.passed) { failedAt(baseOps).add((0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.setKey)(res.set)); failedAt(baseOps).add(res.togetherKey); console.log(`${label}: the set ${res.set.map((c) => c.desc).join(' + ')} not confirmed on fresh seeds, no member refuted`); continue; }
                if (got.left.length) console.log(`${label}: left out of the set (marginal not confirmed): ${got.left.map((c) => c.desc).join(', ')}`);
                await takeStep(got.set, got.fresh, false, got.marginals);
                continue;
            }
            if (nearPick) {
                const got = await checkPickAt(nearPick);
                if (got === null) return stop(result);
                if (!nearChecked(nearPick, got, label).passed) { if (await lookAgain(at)) continue; break; } // it stays listed as about at the limit, and the search ends as it did
                await takeStep([got.cand], got.fresh, false, null, nearPick);
                continue;
            }
            if (!ok.length) { if (await lookAgain(at)) continue; break; }
            // A pick the user accepted with "Accept current winner" joins as it is: no refinement, no pick check, no fresh reading (result.steps[].acceptedAsIs).
            const asIs = ok.length > 0 && res.accepted.includes(res.locked);
            const picked = asIs ? { best: res.locked, orig: res.locked, fresh: null, failed: [] } : await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.firstConfirmed)(ok, checkPickAt, ({ cand, orig, fresh, ending }) => {
                refusePick(cand, orig, { fresh, ending });
                // reopenFor refutes it in every later race on this base. One that pays back too late stays in `cur`, as one refused in the race does, so
                // the next step's rebuild can offer it again.
                if (ending !== 'slow') cur = cur.filter((f) => f !== orig);
                reopenFor.push(orig);
                publish(result); // snapshot 5: a failed pick
            });
            if (picked === null) return stop(result);
            if (!picked.best) continue; // not confirmed: it left the race, the race goes on without it
            await takeStep([picked.best], picked.fresh, asIs, null, picked.orig, res.closeTo);
        }
        fitRows(); // (on what the last step left)
        // Every books or switch row the plan did not take says why (result.books[].notTaken; a taken one has its step): unsettled (no level
        // settled in, some may pay back: the range), noPayback (no level pays back inside the limit), slotTaken (another change to the same
        // ability slot or ability was bought), overBudget (its player's budget left was too small), stepLimit (the plan ended at --max-steps).
        for (const r of result.books) if (!r.step) r.notTaken ??= !r.ops ? (r.upTo > r.to ? 'unsettled' : 'noPayback') : !(r.payback <= horizon) ? 'noPayback' : !(0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: r.player, cost: { cost: r.cost } }, budgets, spent) ? 'overBudget' : 'stepLimit';
        for (const r of result.charms) if (!r.step) r.notTaken ??= !(0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: r.player, cost: { cost: r.cost } }, budgets, spent) ? 'overBudget' : 'stepLimit';
        // The same for each checked loadout (result.loadout[<player>].final[].notTaken): what its check said (unsettled, small, noPayback, noSeller, castsUnknown), over the
        // budget, better (another loadout of the character is in the plan), aura (another member brings its aura), noPayback (not on top of the plan) or stepLimit.
        for (const [p, plan] of loadoutPlans) {
            const setupsNow = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, baseOps), next = loadoutRow(p, setupsNow), auras = aurasBeside(p, setupsNow), mine = setupsNow.find((s) => s.name === p).abilities;
            const why = (r, out) => {
                if (['in', 'unsettled'].includes(r.status) && !(0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost: r.price }, budgets, null)) return 'overBudget';
                if (r.status !== 'in') return r.status === 'out' ? 'noPayback' : r.status;
                if (plan.step) return 'better';
                if (next) return next.loadout === out ? 'stepLimit' : 'better';
                if (auras.has(r.special)) return 'aura';
                return (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost: (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.booksChange)(mine, r.loadout, plan.owned, bookPrice) }, budgets, spent) ? 'noPayback' : 'overBudget';
            };
            plan.rows.forEach((r, i) => { const out = plan.shown[i]; if (!out.step) out.notTaken = why(r, out); });
        }
        // One confirmation on fresh seeds (3.3): the original base against the final result (the chosen foods and drinks and every
        // accepted step), so the combined gain is shown.
        rankFor(baseOps); // the result is told by the search's goal when the party it ends on finishes its runs, else by the waves
        if (dungeon) rankedBy.result = goal;
        if (baseOps.length) {
            report({ stage: 'confirmation', candidatesLeft: 0 });
            if (!await measureRowsAgain()) return stop(result);
            publish(result); // the rows with their final figures, before the confirmation
            const fs = pick([], fin.h, fin.k * baseMult, true), vs = pick(baseOps, fin.h, fin.k, true);
            // The gain's base is the original base on the result's own seeds (vs); the other base seeds of fs feed the error.
            if (!await ensure([...fs.map((i) => ({ ops: [], seed: i, h: fin.h, tag: 'confirm' })), ...vs.map((i) => ({ ops: [], seed: i, h: fin.h, tag: 'confirm' })), ...vs.map((i) => ({ ops: baseOps, seed: i, h: fin.h, tag: 'confirm' }))], { more: true })) return stop(result);
            const v = vs.map((i) => val(baseOps, i, fin.h)), b = fs.map((i) => val([], i, fin.h)), bSame = vs.map((i) => val([], i, fin.h));
            let { gain, se, df } = diffStat(v, b, bSame); // the search's one rule (buyer.mjs diffStat)
            if (dungeon) Object.assign(result, baseFigure(b)); // (by the measure the result is told in)
            const total = Object.values(spent).reduce((a, x) => a + x, 0);
            // A charm's gain, or a week of MooPass's, is not in these runs (it comes with the levels), so its cost is in no payback here: its own row has both.
            const charmSpend = Object.fromEntries(players.map((p) => [p, result.steps.reduce((a, s) => a + (['charm', 'moopass'].includes(s.kind) && s.player === p ? s.cost || 0 : 0), 0)])), charmTotal = Object.values(charmSpend).reduce((a, x) => a + x, 0), paidBy = (p) => (spent[p] || 0) - charmSpend[p];
            const vcp = vs.map((i) => cpOf(baseOps, i, fin.h)), bcp = fs.map((i) => cpOf([], i, fin.h)), bcpSame = vs.map((i) => cpOf([], i, fin.h));
            const shared = diffStat(vcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf), bcp.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf), bcpSame.map(_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)), n = setups0.length;
            if (goal === 'profit') ({ gain, se, df } = shared); // the party line is the shared loot gain on the fresh runs, like the rows' party figure
            const ownBy = Object.fromEntries(players.map((p) => [p, diffStat(vcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p)), bcp.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p)), bcpSame.map((cp) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p))).gain]));
            const own = goal === 'profit' ? { sharedGainPerUser: shared.gain / n, sharedSePerUser: shared.se / n, sharedSeSamePerUser: shared.seSame / n, ownSuppliesByPlayer: ownBy, paybackOwnByPlayer: Object.fromEntries(players.map((p) => [p, paybackOwnOf(paidBy(p), shared.gain / n, ownBy[p])])) } : {};
            const buyerByPlayer = goal === 'profit' ? Object.fromEntries(players.map((p) => { const b = (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.buyerNet)(vcp, bcp, p, n, errorRule, z, bcpSame); return [p, { gain: b.net, se: b.se, df: b.df, seSame: b.seSame, payback: paidBy(p) > 0 && b.net > 0 ? paidBy(p) / b.net : null }]; })) : undefined;
            result.confirmation = { seeds: { base: fs, result: vs }, gain, se, df, ...perUser(gain, se), accepted: gain > 0 && gain >= (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.errorsAt)(z, df) * se, cost: total, runningSpend: { ...spent }, ...(charmTotal || result.steps.some((s) => s.kind === 'charm') ? { charmSpend } : {}), payback: goal === 'profit' && gain > 0 ? (total - charmTotal) / gain : null, ...own, ...(buyerByPlayer ? { buyerByPlayer } : {}), ops: baseOps };
            const c = result.confirmation;
            partRound('confirmation', [{ key: 'confirmation', rows: [{ id: 'set', value: c.gainPerUser, error: c.sePerUser, df: c.df, seeds: vs.length }, ...(buyerByPlayer ? players.map((p) => ({ id: 'buyer:' + p, player: p, value: buyerByPlayer[p].gain, error: buyerByPlayer[p].se, df: buyerByPlayer[p].df, seeds: vs.length })) : [])] }]);
            // Whether the party passes the tier with the found changes: its runs with them, on fresh seeds.
            if (dungeon) { const after = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.dungeonFigures)(vcp, (df) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.tMult)(coverage, df)); result.dungeon.after = { ...after, failing: !after.failedShare || after.failedShare.v > _src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.FAILED_RUNS_LIMIT }; }
        }
        return done(result);
    }

    // One player's casts a day by ability, over its runs. A run recorded before the casts were counted has no abilityUsesPerDay: the casts are then unknown (null), never 0.
    const meanUses = (all) => (all.every((u) => u && typeof u === 'object') ? Object.fromEntries([...new Set(all.flatMap(Object.keys))].map((a) => [a, all.reduce((x, u) => x + (u[a] ?? 0), 0) / all.length])) : null);
    // The final check of a dungeon's loadouts (loadoutparty.mjs partyCheck), then the chosen ones as one change on the pick check's own rule (sure.mjs checkSet). Resolves to { set, fresh,
    // marginals } for takeStep, null when nothing is to be taken, false on a stop. result.loadout[<player>].final has every loadout it looked at.
    async function checkParty(result, base) {
        const setups = (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups0, base), buy = (h) => pricer.buy(h, 0).cost, at = 'loadout party 1', n = setups0.length, who = players.filter((p) => result.loadout[p]?.best.length);
        if (!who.length) return null;
        const level = Object.fromEntries(who.map((p) => [p, result.loadout[p].level])), rules = Object.fromEntries(who.map((p) => {
            const learned = Array.isArray(exportFor(p)?.learnedAbilities) ? exportFor(p).learnedAbilities : null;
            return [p, { owned: (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_14__.ownedAbilities)(setups0.find((s) => s.name === p), learned), listed: !!learned, buy, affordable: (cost) => (0,_budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.affordable)({ player: p, cost }, budgets, null) }];
        }));
        const options = Object.fromEntries(who.map((p) => [p, (0,_loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.optionsOf)(setups.find((s) => s.name === p), result.loadout[p].best.slice(0, _loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.PARTY_KEEP), { level: level[p], ...rules[p] })]));
        const by = {
            run: async (states, k, h) => { report({ stage: at, candidatesLeft: 0 }); return await ensure(states.flatMap((ops) => seedsFor(k, partyOffset).map((seed) => ({ ops: [...base, ...ops], seed, h, tag: 'loadout' })))) === true; },
            settle: (ops, k, h) => { rankBy((0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.measureOf)(ownGoal, [{ rows: [(0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.runsOf)(seedsFor(k, partyOffset).map((s) => cpOf([...base, ...ops], s, h)))], keep: 1 }])); rankedBy[at] = goal; },
            value: (ops, p, k, h) => Object.fromEntries(seedsFor(k, partyOffset).map((s) => { const cp = cpOf([...base, ...ops], s, h); return [s, goal === 'profit' ? (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.lootOf)(cp) / n - (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.suppliesOf)(cp, p) : metric(cp) / n]; })),
            limit: () => payLimit, margin: z };
        const got = await (0,_loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.partyCheck)({ players: who, options, ...by });
        if (!got) return false;
        // The levels in between for the abilities new in the chosen loadouts, and the choice once more, among the levels of each chosen loadout.
        const steps = await (0,_loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.stepsOf)({ players: who, setups, options, choice: got.choice, level, rules, ...by, uses: (ops, p, k, h) => meanUses(seedsFor(k, partyOffset).map((s) => cpOf([...base, ...ops], s, h).players?.[p]?.abilityUsesPerDay)) });
        if (!steps) return false;
        if (Object.keys(steps).length) {
            const chosen = got.choice, near = Object.fromEntries(who.map((p) => [p, chosen[p].keep ? [chosen[p]] : [...options[p].filter((o) => o.keep || (o.loadout === chosen[p].loadout && (!steps[p] || o.kind !== 'books'))), ...(steps[p] ? [steps[p]] : [])]]));
            const again = await (0,_loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.partyCheck)({ players: who, options: near, start: chosen, ...by, settle: () => {} });
            if (!again) return false;
            // (levels in between that turn out to bring nothing leave the choice as it was)
            for (const p of who) if (!chosen[p].keep && !again.choice[p].keep) got.rows[p] = [...got.rows[p].filter((r) => r.option.loadout !== chosen[p].loadout), ...again.rows[p]];
            got.choice = Object.fromEntries(who.map((p) => [p, again.choice[p].keep ? chosen[p] : again.choice[p]]));
        }
        const members = [];
        for (const p of who) {
            const final = result.loadout[p].final = (0,_loadoutparty_mjs__WEBPACK_IMPORTED_MODULE_19__.partyRows)(p, got.rows[p], { limit: payLimit }), row = final.find((r) => r.chosen);
            for (const r of final) { if (goal !== ownGoal) r.rankedBy = goal; console.log(`loadout: ${loadoutDesc(r)}: ${r.gain === undefined ? r.status : `${pmText(r.gain, r, 'gainSe')} by ${goal}, cost ${fmt(r.cost)}, ${r.chosen ? 'chosen' : r.tied ? 'as good as the chosen one' : r.status}`}`); }
            if (row) members.push({ id: `${row.id}@${row.levels.map((l) => l.to).join(',')}`, kind: 'loadout', player: p, ops: row.ops, monotone: false, desc: loadoutDesc(row), cost: got.choice[p].price, loadout: row,
                groups: [...[0, 1, 2, 3, 4].map((i) => `${p}:ability${i}`), ...row.levels.map((l) => `${p}:trigger:${l.ability}`)], est: { gain: row.gain * n, se: row.gainSe * n, df: row.seeds - 1, ...(goal === 'profit' ? { net: row.gain, netSe: row.gainSe, netDf: row.seeds - 1 } : {}), payback: row.payback, accepted: true, stage: 'loadout' } });
        }
        const shown = () => partRound(at, who.map((p) => ({ key: p + ':levels', rows: (0,_rowfigures_mjs__WEBPACK_IMPORTED_MODULE_29__.loadoutFigures)(result.loadout[p].final, loadoutDesc) })));
        shown();
        publish(result);
        const checked = members.length ? await (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_35__.checkSet)(members, measureSet(base, fin, 'loadouts', at), { z, goal, max: checkMax }) : { passed: false, set: [] };
        if (checked === null) return false;
        const taken = new Set(checked.passed ? checked.set : []);
        const takes = (p) => members.some((m) => m.player === p); // (a player whose best choice is the setup as it is has nothing for a loadout to be tied with)
        // What each player's own part gives that player, with the others' in place, on the runs that confirmed it.
        for (const m of taken) { const r = checked.marginals.get(m) ?? checked.fresh, gain = goal === 'profit' ? r.buyerNet : r.gain / n; Object.assign(m.loadout, { gain, gainSe: goal === 'profit' ? r.buyerNetSe : r.se / n, gainDf: goal === 'profit' ? r.buyerNetDf : r.df, seeds: r.seeds, hours: fin.h, payback: payLimit && gain > 0 ? Math.max(m.cost.cost, 0) / gain : null }); }
        for (const p of who) for (const r of result.loadout[p].final) if (![...taken].some((m) => m.loadout === r)) r.notTaken = r.chosen ? 'notConfirmed' : r.tied && takes(p) ? 'tied' : ['noSeller', 'overBudget'].includes(r.status) || (r.status === 'unsettled' && takes(p)) ? r.status : r.status === 'in' && takes(p) ? 'better' : 'noGain';
        shown();
        checkOff();
        return checked.passed ? checked : null;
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
        return { ...split, ...(goal !== ownGoal ? { rankedBy: goal } : {}), ...(c.timeOnly ? { timeOnly: true } : {}), id: c.id, player: c.player, kind: c.kind, ops: c.ops, desc: c.desc, ...perUser(c.est.gain, c.est.se), cost: c.cost.cost, ...(c.cost.costBound ? { costBound: c.cost.costBound } : {}), ...priceFields(c.cost), gain: c.est.gain, se: c.est.se, df: c.est.df, payback: c.est.payback, score: c.est.score, accepted: c.est.accepted, judged: c.est.judged ?? null, ...(c.est.net !== undefined ? { buyerNet: c.est.net, buyerNetSe: c.est.netSe, buyerNetDf: c.est.netDf, buyerNetSeSame: c.est.netSeSame } : {}), lastStage: c.est.stage, stageIndex: c.history?.length ?? 0, history: c.history?.map((h) => ({ stage: h.stage, gain: h.gain, se: h.se, df: h.df, seeds: h.seeds, baseSeeds: h.baseSeeds })) };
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
            const score = goal === 'profit' ? (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.scoreOf)(net, cost, c.monotone) : cost <= 0 ? (r.gain > 0 ? Infinity : r.gain) : r.gain / cost;
            const split = net !== undefined && plain.sharedGainPerUser !== undefined ? { sharedGainPerUser: r.figure, sharedSePerUser: r.sePerUser, ownSuppliesPerDay: r.figure - r.net, paybackOwn: paybackOwnOf(cost, r.figure, r.figure - r.net) } : {};
            picked.push({ est: { score, net, gain: r.gain }, row: { ...plain, ...split, gain: r.gain, se: r.se, df: r.df, gainPerUser: r.figure, sePerUser: r.sePerUser, payback: r.payback ?? null, accepted: r.accepted && !c.est.judged, readingSeeds: k, ...(net !== undefined ? { buyerNet: r.net, buyerNetSe: r.netSe, buyerNetDf: r.netDf } : {}) } });
        }
        // One row per setting (alternatives.mjs): the other rows of a setting get hiddenAlt and stay in the result; the order is the same one comparator.
        const estOf = new Map(picked.map((x) => [x.row, x.est])), mine = picked.sort((a, b) => (0,_buyer_mjs__WEBPACK_IMPORTED_MODULE_41__.rankEst)(a.est, b.est)).map((x) => x.row);
        (0,_alternatives_mjs__WEBPACK_IMPORTED_MODULE_4__.hideSettingAlternatives)(mine, (r) => estOf.get(r));
        return { rows: [...mine, ...rest], notShown };
    }
    // The report as it stands (the whole report unfolds live): one function builds it, the live snapshots and the final
    // result both come from it (the final result is the last snapshot plus the parts only the end has: the confirmation, the skills
    // report, the timing). A copy of the arrays the search still appends to; `timeOnly` is the search's own working list, never reported.
    function snapshot(result) {
        const { timeOnly, ...rest } = result;
        return { ...rest, changes: [...changeLog.values()], ...shownRows(result), notConfirmed: [...result.notConfirmed], overPayback: [...result.overPayback], skippedNoExport: skippedGroup() };
    }
    // The chosen changes as the report has them, one row per slot (oneperslot.mjs), and the steps as the search took them (`searchSteps`) when a row stands for more than one.
    // The step a books or loadout row names is then its row's number.
    function shownRows(result) {
        const view = result.steps.length && planRows ? planRows() : null;
        if (!view?.stale.some(Boolean)) return { steps: withRuns(result.steps, view) };
        const at = (s) => view.rows.findIndex((r) => r.step === s - 1) + 1, renumber = (r) => (r.step ? { ...r, step: at(r.step) } : r);
        return { steps: withRuns(view.steps, view), searchSteps: [...result.steps], ...(result.books ? { books: result.books.map(renumber) } : {}), ...(result.charms ? { charms: result.charms.map(renumber) } : {}),
            ...(result.loadout ? { loadout: Object.fromEntries(Object.entries(result.loadout).map(([p, l]) => [p, l.final ? { ...l, final: l.final.map(renumber) } : l])) } : {}) };
    }
    // In a dungeon each chosen change carries how the party's runs go with it and every change above it (`dungeon`: runFigures), from the check runs already
    // made of that setup. A row whose setup was never run as a whole (a books row is measured alone against the start) carries none; nothing is run for it.
    function withRuns(steps, view) {
        if (!dungeon || !view) return [...steps];
        return steps.map((s, i) => {
            const id = keyOf([...view.under[i], ...(0,_oneperslot_mjs__WEBPACK_IMPORTED_MODULE_7__.rowOps)(view.rows[i])]) + '#', cps = sureSeeds(checkMax).map((seed) => cache.get(id + seed)?.byHours[fin.h]).filter(Boolean);
            return cps.length ? { ...s, dungeon: (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.runFigures)(cps, (df) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_9__.tMult)(coverage, df)) } : s;
        });
    }
    // Hands the snapshot to the sink (the Node shell sends it to the runner when there is an IPC channel).
    function publish(result) {
        outSink.partial(snapshot(result));
    }
    const endedMd = (n, skip) => (skip ? `ended by you during round ${n + 1}, its finished runs kept` : `ended by you after round ${n}`); // result.endedByUser: the rounds the stage finished; a Skip ends the round in flight
    const abilityName = (h) => short(h).replaceAll('_', ' ');
    const bookChangeText = (r) => (r.kind === 'switch' ? `ability ${r.slot + 1}: ${r.was ? `${abilityName(r.was.ability)} ${r.was.level}` : 'empty'} -> learn ${abilityName(r.ability)}${r.dayOne != null ? ` (day one ${pmText(r.dayOne, r, 'dayOneSe')})` : ''}` : `${abilityName(r.ability)} ${r.from}`);
    const budgetText = (r) => (r.byBudget ? `, held to ${r.to} by the budget (the gain alone: ${r.byBudget})` : '');
    const bookLevelsText = (r) => (r.kind === 'switch' && !(r.to >= 1) ? 'no switch' : r.to === r.from && r.kind !== 'switch' ? 'none' : `${r.kind === 'switch' ? `learn to ${r.to}` : `to ${r.to}`}${budgetText(r)}${r.upTo > (r.byBudget ?? r.to) ? `, up to ${r.upTo}` : ''}`);
    const bookMarkText = (r) => (r.mark === 'notEven' ? `not even: the gain stops between ${r.knee.from} and ${r.knee.to}` : r.mark === 'assumed' ? 'evenness assumed' : r.mark === 'even' ? 'even' : '-');
    // A books row's desc (every row of result.books and result.booksApart carries it; the merge's steps too): the abilities by their slugs, so the
    // window words them in the page's language (panel.mjs localizeDesc). A held ability "<p> <ability> <from> -> <to>" ("<p> <ability> <from>" when
    // no level is recommended), a switch "<p> <old ability> <its level> -> <new ability> <to>" ("—" for an empty slot; no level when none).
    const bookDesc = (r) => (r.kind === 'switch'
        ? `${r.player} ${r.was ? `${short(r.was.ability)} ${r.was.level}` : '—'} -> ${short(r.ability)}${r.to >= 1 ? ` ${r.to}` : ''}`
        : `${r.player} ${short(r.ability)}${r.from != null ? ` ${r.from}` : ''}${r.to > r.from ? ` -> ${r.to}` : ''}`);
    // A checked loadout's desc and its line in the log: the special and the other abilities in cast order, each with its level.
    const loadoutDesc = (r) => `${r.player} loadout ${[r.special, ...r.abilities].filter(Boolean).map((h) => `${short(h)} ${r.levels.find((l) => l.ability === h).to}`).join(', ')}${(0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_11__.chargeNote)(r)}`;
    const loadoutRowText = (r) => (r.levels ? `${loadoutDesc(r)}: gain on the day bought ${pmText(r.gain, r, 'gainSe')}, ${r.books} books${r.levels.some((l) => l.byBudget) ? ' (held by the budget)' : ''}, cost ${fmt(r.cost)}, ${backWords(r.payback)}, ${r.status}${r.quick ? ', quick check' : ''}` : `${r.id}: ${r.status}`);
    const backWords = (days) => (days === null ? 'does not pay back' : days === 0 ? 'better today' : `pays back in ${paybackWords(days)}`);
    const NOT_TAKEN_MD = { unsettled: 'not taken: no level settled in', noPayback: 'not taken: no level pays back in time', slotTaken: 'not taken: another change to this ability was bought', overBudget: 'not taken: over the budget left', stepLimit: 'not taken: the plan reached its step limit',
        small: 'not taken: too small a gain to matter', better: 'not taken: another loadout is better', aura: 'not taken: another member brings its aura', noSeller: 'not checked: nothing sells a book it needs', castsUnknown: 'not checked: casts a day unknown', tied: 'not taken: as good as the chosen one, as far as this check can tell', noGain: 'not taken: no gain shown', notConfirmed: 'not taken: its gain did not hold on fresh runs' };
    const CHARM_NOT_TAKEN_MD = { ...NOT_TAKEN_MD, better: 'not taken: another charm earns more', noGain: 'not taken: earns no more than the one worn', noPayback: 'not taken: does not pay back in time', unsettled: 'not taken: its gain is not sure enough', noSeller: 'not offered: nobody sells a Bag of 10 Cowbells', notStandard: 'not offered: its XP is for Standard characters only' };
    const bookRowText = (r) => `${r.player} ${bookChangeText(r)}: ${bookLevelsText(r)}, cost ${fmt(r.cost)}, payback ${paybackWords(r.payback)}, ${bookMarkText(r)}, ${r.states} states`;
    // A payback in the report and the log, in the window's own units (payback.mjs paybackUnit), in English: the report file has no language.
    const paybackWords = (days) => { const u = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_37__.paybackUnit)(days); return !u ? '-' : u.unit === 'under' ? '< 1 day' : u.unit === 'over' ? `over ${u.n} years` : `${u.n} ${u.unit === 'days' && u.n === 1 ? 'day' : u.unit}`; };
    // "value ± range" of an error field of a record, as the report and the log write it (margin.mjs: the range at the search's level); no range known (one run): the value alone.
    function pmText(v, o, key, within = null) { const { half } = (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_12__.marginOf)(o, key, { coverage, within }); return half === null ? fmt(v) : `${fmt(v)} ± ${fmt(half)}`; }
    const fmt = (x) => (x == null ? '-' : goal === 'runs' && Math.abs(x) < 1e3 ? x.toFixed(3) : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(1));
    const unit = () => ({ wave: 'waves', exp: 'EXP/h', runs: 'completed runs/h', tokens: 'coin of dungeon tokens/day ' + _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL }[goal] ?? 'coin/day ' + _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL);
    const goalMd = () => ({ wave: 'the mean wave the party reaches (it finishes too few runs to rank by the goal)', exp: 'party EXP per hour', runs: 'completed dungeon runs per hour', tokens: 'value of the dungeon tokens per day at their best shop trade, ' + _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL }[goal] ?? 'party profit per day, ' + _prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL);
    // result.md's part on a dungeon: the party as it stands, one run's value, what has no price, and why it is not searched (result.refused).
    function dungeonMd(result) {
        const d = result.dungeon;
        if (!d) return [];
        const num = (x) => (Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(2)), pct = (x) => (100 * x).toFixed(1) + ' %', short = (h) => h.split('/').pop();
        const m = (f, show = num) => (f ? `${show(f.v)}${f.pm === null ? '' : ` ± ${show(f.pm)}`}` : '-');
        const r = d.perRun, L = !d.seeds ? ['## The dungeon', '', `${dungeonName} T${options.tier}, ${setups0.length} players. Nothing was simulated.`, ''] : ['## The dungeon, with the party as it stands', '', `${dungeonName} T${options.tier}, ${setups0.length} players, ${d.seeds} seeds, ${Math.round(d.simHours)} simulated hours; every ± is the ${Number((d.coverage * 100).toFixed(4))} % range. Party totals.`, '',
            '| Completed runs per hour | Failed runs | Profit per day | Profit per day, tokens at 0 | Token value per day | EXP per hour |', '|---|---|---|---|---|---|',
            `| ${m(d.completedPerHour)} | ${m(d.failedShare, pct)} | ${m(d.profitPerDay)} | ${m(d.profitTokensZeroPerDay)} | ${m(d.tokenValuePerDay)} | ${m(d.expPerHour)} |`, ''];
        const waves = (f) => { const w = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.waveShown)(f); return !w ? 'no run ended' : w.finished ? 'every run finished' : `mean wave ${m(w, (x) => x.toFixed(1))} of ${f.lastWave}`; }, fails = (f) => `${m(f.failedShare, pct)} of its runs fail, ${waves(f)}`;
        if (d.failing) L.push(`**The party fails this tier as it stands:** ${fails(d)}; it passes at ${pct(d.failedLimit)} or fewer.${!d.after ? (result.steps?.length ? '' : ' No change was found that takes it further.') : d.after.failing ? ` With the changes below it still fails: ${fails(d.after)}.` : ` With the changes below it passes: ${fails(d.after)}.`}`, '');
        const byWave = Object.entries(result.rankedBy ?? {}).filter(([k, g]) => g === 'wave' && k !== 'result').map(([k]) => k);
        if (byWave.length) L.push(`Ranked by the mean wave the party reaches, since hardly a run was finished: ${byWave.join(', ')}.`, '');
        L.push(`One completed run, per player, ${_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL}: rewards ${num(r.reward)} (of it tokens ${num(r.tokenValue)}), keys ${num(r.keysCost)}, net ${num(r.net)}. A failed run costs no key.`);
        for (const [h, t] of Object.entries(r.tokens)) L.push('', t.trade ? `${short(h)}: traded for ${short(t.trade.itemHrid)}, ${t.trade.count} each.` : `${short(h)}: no shop trade known.`);
        if (r.shut.length) L.push('', `Left shut, the key costs more than the contents: ${r.shut.map(short).join(', ')}.`);
        if (r.unpriced.length) L.push('', `No price known, counted as 0: ${r.unpriced.map(short).join(', ')}.`);
        const k = (0,_src_whatif_dungeon_mjs__WEBPACK_IMPORTED_MODULE_44__.keysAgainstChests)(r, tokens);
        if (goal === 'profit' && k.keys > k.chests && k.unknown.length) L.push('', `The keys cost ${num(k.keys)}, more than the ${num(k.chests)} the chests are worth without ${k.unknown.map(short).join(', ')}, with no known price: searched, since the chests may be worth more.`);
        if (result.refused) L.push('', `**Not searched:** ${refusedMd(result.refused, pct, short, num)}`);
        return [...L, ''];
    }
    const refusedMd = (why, pct, short, num) => ({
        'keys-over-chests': () => `one finished run's keys cost ${num(why.keys)} and its chests are worth ${num(why.chests)} per player${why.tokens === 'zero' ? ', tokens counted as 0' : ''}. A faster party pays the same for its keys, so no change can make this dungeon pay.`,
        'failed-runs': () => `${pct(why.failedShare.v)} of the runs fail, over the limit of ${pct(why.limit)}. So many failed runs hide what a change does.`,
        'no-run': () => 'no run ended in the simulated hours.',
        'no-token-price': () => `the goal is the tokens' value, and ${why.tokens.map(short).join(', ')} has no known shop trade.`,
    }[why.reason]());
    // A dungeon not searched, with the reason: before any run (result.dungeon then holds perRun alone, no seeds), or once measured (a tier the party often
    // fails is shown, its search refused). A finished result with result.dungeon and result.refused, no steps and no single changes.
    function refuse(result, refused) {
        result.refused = refused;
        timing(result);
        const where = outSink.final(snapshot(result), ['# What-if result', '', `Run: \`node tools/whatif/optimize.mjs ${result.args}\``, '', `Goal: ${goalMd()}.`, '', ...dungeonMd(result)].join('\n'));
        report({ stage: 'done', candidatesLeft: 0 });
        console.log(`not searched (${refused.reason}); ${where}`);
        return { stopped: false };
    }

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
            const sk = (0,_levers_skills_mjs__WEBPACK_IMPORTED_MODULE_13__.skillReport)({ singles: result.singles, cands: result.timeOnly, setups: setups0, players, baseCps, names: setups0.map((s) => s.name), left: skillOpts.left, reqList: _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_47__, items: itemDetailMap, styles: combatStyleDetailMap, goal, fmt, coverage });
            result.skills = sk.json;
            skillLines = sk.lines;
        }
        const L = [`# What-if result`, '', `Run: \`node tools/whatif/optimize.mjs ${result.args}\``, '', `Goal: ${goalMd()}. Budget per player: ${partyEntries(budgets).map(([p, b]) => `${p} ${b === Infinity ? _budgets_mjs__WEBPACK_IMPORTED_MODULE_23__.NO_LIMIT_TEXT : fmt(b)}`).join(', ')} (${budgetSource}). Error rule: ${errorRule}, gain on the same seeds, accept at ${Number(zMany.toFixed(2))} se${level.sure !== null ? ` (${level.sure} % sure, by Student's t at the runs read)` : ''}. Rounds: ${firstK} seeds of ${unitH} h for every candidate, then ${roundSeeds} more per round for those not paused; ${leadersK} leaders per pool, paused below the leaders' lower bound at ${Number(pauseMult.toFixed(2))} errors, every ± is the ${Number((coverage * 100).toFixed(4))} % range of its figure, by Student's t at its runs. Costs ${_prices_mjs__WEBPACK_IMPORTED_MODULE_1__.TAX_LABEL} on every sale.`, '', ...dungeonMd(result)];
        // The cost path as the report shows it: the note without the upper-bound caveat (the "≤" on the cost carries that).
        const pathMd = (s) => { const note = (s.note || '').replace('; upper bound (XP inside the level unknown)', ''); return s.costPath + (note ? ' (' + note + ')' : '') + (s.insteadOf ? `; instead of ${s.insteadOf.map((x) => (x.books ? `${x.books} x ${short(x.item)}` : `${short(x.item)} +${x.level}`)).join(' and ')}, no longer bought` : ''); };
        // Every ± is the figure's range at the search's level (margin.mjs, the one place). A gain whose range reaches 0 reads "no change" with the real value in brackets (a file has no hover).
        const signed = (v) => (v > 0 ? '+' : '') + fmt(v);
        const gainMd = (v, o, key, within = null) => { const { half } = (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_12__.marginOf)(o, key, { coverage, within }); return Number.isFinite(v) && half !== null && Math.abs(v) < half ? `no change (${signed(v)} ± ${fmt(half)})` : pmText(v, o, key, within); };
        const buyerMd = (s) => (Number.isFinite(s.buyerNet) ? gainMd(s.buyerNet, s, 'buyerNetSe', s.fresh) : '-');
        const NO_COST = 'N/A'; // a cost of exactly 0 has nothing to pay back (a cost above 0 with no gain keeps "-")
        const paybackMd = (s) => { const v = s.paybackOwn !== undefined ? s.paybackOwn : s.payback; return v == null && s.cost === 0 ? NO_COST : paybackWords(v); };
        // Best foods and drinks: one line per player, items in slot order, a food's trigger in brackets; a player left unchanged says so.
        const bestKinds = [['foods', 'Best foods'], ['drinks', 'Best drinks']].filter(([k]) => Object.keys(result.best?.[k] || {}).length);
        if (bestKinds.length) {
            L.push('## Best foods and drinks', '');
            for (const [kind, label] of bestKinds) {
                L.push(`### ${label}${endedByUser[kind] !== undefined ? ` (${endedMd(endedByUser[kind], endedBySkip[kind])})` : ''}`, '');
                for (const [p, e] of partyEntries(result.best[kind])) L.push(`- ${p}: ${e.acceptedAsIs ? '[accepted as is] ' : ''}${e.items.map((x) => x.item.split('/').pop() + (x.trigger ? ` (${x.trigger})` : '')).join(', ') || 'none'}${e.unchanged ? ' (no change)' : Number.isFinite(e.buyerNet) ? ` (party gain ${pmText(e.gainPerUser, e, 'sePerUser')}, buyer's gain ${pmText(e.buyerNet, e, 'buyerNetSe')} per day${Number.isFinite(e.ownSuppliesPerDay) ? `; ${fmt(e.gainPerUser)} loot share ${e.ownSuppliesPerDay <= 0 ? `+ ${fmt(-e.ownSuppliesPerDay)} food and drink saved` : `- ${fmt(e.ownSuppliesPerDay)} more food and drink bought`}` : ''})` : ''}`);
                L.push('');
            }
            L.push('Everything below is measured on top of these foods and drinks.', '');
        }
        // The loadout search: the best few of each character. With no final check (another goal than profit) no figure: they are measured at one common level.
        for (const [p, l] of partyEntries(result.loadout)) {
            if (l.final?.some((r) => r.levels)) {
                L.push(`## Ability loadouts of ${p}: the best ${l.final.length} of ${l.loadouts}, at the character's own levels`, '', '| Cast order | Levels to buy | Gain on the day bought | Books | Cost | Pays back in | In the plan |', '|---|---|---|---|---|---|---|');
                for (const r of l.final) {
                    const up = (r.levels || []).filter((x) => x.to > x.known).map((x) => `${abilityName(x.ability)} ${x.known} -> ${x.to}`).join(', ');
                    L.push(`| ${[r.special, ...r.abilities].filter(Boolean).map(abilityName).join(', ')}${r.quick ? ' (quick check)' : ''}${(0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_11__.chargeNote)(r)} | ${r.levels ? up || 'none' : '-'} | ${r.levels ? pmText(r.gain, r, 'gainSe') : '-'} | ${r.books ?? '-'} | ${r.levels ? `${r.costBound === 'upper' ? '≤ ' : ''}${fmt(r.cost)}` : '-'} | ${!r.levels || r.payback === null ? '-' : r.payback === 0 ? 'better today' : paybackWords(r.payback)} | ${r.step ? `step ${r.step}` : NOT_TAKEN_MD[r.notTaken] ?? '-'} |`);
                }
                if (l.final[0].party) L.push('', `Each is measured with the others at the loadouts chosen for them, against ${p}'s own setup, the levels it buys counted in full, by ${{ wave: 'the mean wave the party reaches', profit: "the player's own gain per day" }[l.final[0].rankedBy ?? ownGoal] ?? 'the goal'}. The chosen loadouts are one change of the whole party, confirmed together on other seeds.`, '');
                else L.push('', 'Each is one change against the setup after foods and drinks: the books, the gain on the day bought (the levels bought in it), the levels casting brings later, and the growth of the abilities it gives up. It is bought when it pays back even at the low end of its range. "Quick check": it could not become the best one, so it was measured on the short first runs only, and its books and gain are less sure.', '');
                continue;
            }
            L.push(`## Ability loadouts of ${p}: the best ${l.best.length} of ${l.loadouts}`, '', `First look only: every ability at level ${l.level}, no book priced, best first.`, '');
            l.best.forEach((b, i) => L.push(`${i + 1}. ${[b.special, ...b.abilities].filter(Boolean).map(abilityName).join(', ')}${(0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_11__.chargeNote)(b)}`));
            L.push('');
        }
        for (const [stage, n] of Object.entries(endedByUser)) if (stage !== 'foods' && stage !== 'drinks') L.push(`The ${stage} stage was ${endedMd(n, endedBySkip[stage])}.`, '');
        const rows = shownRows(result).steps;
        L.push('## Changes, in order', '','| # | Change | Party gain per user | Buyer\'s gain per day | Cost | Payback | Running cost | Cost path |', '|---|---|---|---|---|---|---|---|');
        rows.forEach((s, i) => {
            L.push(`| ${i + 1} | ${s.desc}${s.mergedFrom?.length > 1 ? ` (one purchase: steps ${s.mergedFrom.join(', ')} of the search)` : ''}${s.acceptedAsIs ? ' (accepted as is)' : ''}${s.closeTo ? ` (almost equal to ${s.closeTo.join(', ')}: the better one goes first)` : ''}${s.members ? ' (accepted together)' : ''}${s.book || s.loadout ? ` (${s.book ? 'books' : 'ability loadout'}: before the race's pick${s.versus != null ? `, ${paybackWords(s.versus)}` : ''})` : ''} | ${s.book || s.loadout ? '-' : gainMd(s.gainPerUser, s, 'sePerUser', s.fresh)} | ${buyerMd(s)} | ${s.costBound === 'upper' ? '≤ ' : ''}${fmt(s.cost)} | ${paybackMd(s)} | ${fmt(s.runningCost)} | ${pathMd(s)} |`);
            // A set accepted together: one indented line per member, with its own gain (the set against the set without it, same seeds).
            for (const m of s.members || []) L.push(`|  | ↳ ${m.desc} (own gain ${m.marginal ? gainMd(m.marginal.gainPerUser, m.marginal, 'sePerUser') : '—'}) |  |  | ${fmt(m.cost)} |  |  |  |`);
            // A set of two or more buyers: one line per buyer, his own net and payback on his own cost (the row shows the longest, s.payer's).
            if (s.buyers && Object.keys(s.buyers).length > 1) for (const [p, b] of Object.entries(s.buyers)) L.push(`|  | ↳ ${p} pays ${fmt(b.cost)} |  | ${gainMd(b.buyerNet, b, 'buyerNetSe', s.fresh)} | ${fmt(b.cost)} | ${paybackWords(b.payback)} |  |  |`);
        });
        if (rows.some((s) => s.book || s.loadout)) L.push('', "A books, switch or ability loadout step is measured once against the baseline after foods and drinks, not on top of the steps before it, and only its settled-in levels are bought; the race's picks are measured on top of the plan so far. Its gain is the buyer's on the day bought.");
        L.push('', "Party gain: the change in the group's shared loot per player per day, before anyone's food and drink. Buyer's gain: that player's share of it plus the change in what they spend on their own food and drink, so a free change can show no party gain and still pay the player by saving food and drink.");
        if (result.confirmation) {
            const c = result.confirmation;
            L.push('', `Confirmation on fresh seeds (base ${c.seeds.base[0]}..${c.seeds.base.at(-1)}, result ${c.seeds.result[0]}..${c.seeds.result.at(-1)}): party gain (the shared loot, before anyone's food and drink) ${gainMd(c.gainPerUser, c, 'sePerUser')} per user per day (${unit()}), cost ${fmt(c.cost)}${c.buyerByPlayer ? '' : c.payback == null && c.cost === 0 ? `, ${NO_COST}` : `, payback ${c.payback?.toFixed(1) ?? '-'} days`}.`);
            if (c.buyerByPlayer) { L.push(''); for (const [p, b] of partyEntries(c.buyerByPlayer)) L.push(`- ${p}: gain ${gainMd(b.gain, b, 'se', c)} per day (${Number.isFinite(c.sharedGainPerUser) && Number.isFinite(c.ownSuppliesByPlayer?.[p]) ? (c.ownSuppliesByPlayer[p] <= 0 ? `${fmt(c.sharedGainPerUser)} loot share + ${fmt(-c.ownSuppliesByPlayer[p])} food and drink saved` : `${fmt(c.sharedGainPerUser)} loot share - ${fmt(c.ownSuppliesByPlayer[p])} more food and drink bought`) : 'loot share and own food and drink'}), ${b.payback == null && c.runningSpend?.[p] === 0 ? NO_COST : `pays back in ${b.payback?.toFixed(1) ?? '-'} days`}`); }
        }
        L.push('', '## Ranked single changes (vs the original base, at the last stage each reached)', '', '| Change | Party gain per user | Buyer\'s gain per day | Cost | Payback | Cost path |', '|---|---|---|---|---|---|');
        const rowMd = (s) => `| ${s.desc} | ${gainMd(s.gainPerUser, s, 'sePerUser', s.fresh)} | ${buyerMd(s)} | ${s.costBound === 'upper' ? '≤ ' : ''}${fmt(s.cost)} | ${paybackMd(s)} | ${pathMd(s)} |`;
        for (const s of result.singles) if (!s.hiddenFood && !s.hiddenAlt) L.push(rowMd(s));
        L.push(...skillLines);
        if (result.overBudget.length) { L.push('', '## Priced, over budget, not ranked', ''); for (const a of result.overBudget) L.push(`- ${a.player}, ${a.desc}: ${a.costBound === 'upper' ? '≤ ' : ''}${fmt(a.cost)}`); }
        if (result.apart.length) { L.push('', '## Unknown cost, not ranked', ''); for (const a of result.apart) L.push(`- ${a.desc}: ${a.note}`); }
        if (result.charms?.length || result.charmsApart?.length) {
            L.push('', '## Charms (each alone against the baseline after foods and drinks)', '', `A charm gains nothing on the day bought: it earns by the levels its XP brings. A skill starts at the XP the player's own export has, else at the beginning of its level. Summed: the levels ahead or behind, day by day, up to the ${paybackWords(askedLimit)} looked at, the price not taken off.`, '', '| Player | Charm | Cost | Payback | Summed | Skills: levels ahead by then, gain per level per day | In the plan |', '|---|---|---|---|---|---|---|');
            for (const r of [...result.charms, ...result.charmsApart]) L.push(`| ${r.player} | ${r.kind === 'moopass' ? `MooPass, ${_moopass_mjs__WEBPACK_IMPORTED_MODULE_16__.MOOPASS.days} days` : r.desc.slice(r.player.length + 7)}${r.owned ? ' (owned)' : ''} | ${fmt(r.cost)} | ${r.payback === 0 ? 'better today' : paybackWords(r.payback)} | ${fmt(r.sum)} | ${r.skills.map((s) => `${s.skill} ${s.ahead > 0 ? '+' : ''}${r.kind === 'moopass' ? s.ahead.toFixed(3) : s.ahead}, ${fmt(s.perLevel)} (${fmt(s.low)} to ${fmt(s.high)})${s.mark === 'assumed' ? ', evenness assumed' : s.mark === 'notEven' ? ', not even' : ''}`).join('; ')} | ${r.step ? `step ${r.step}` : CHARM_NOT_TAKEN_MD[r.notTaken] ?? '-'} |`);
            L.push('', 'Gain per level of each skill, as measured:', '');
            for (const [p, g] of Object.entries(result.skillGains)) for (const [s, x] of Object.entries(g)) L.push(`- ${p} ${s}: ${fmt(x.perLevel)} a day (${fmt(x.low)} to ${fmt(x.high)}), ${x.seeds} x ${x.hours} h, ${x.states} states`);
        }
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
/* harmony export */   levelsWithin: () => (/* binding */ levelsWithin),
/* harmony export */   measureLadder: () => (/* binding */ measureLadder),
/* harmony export */   precisions: () => (/* binding */ precisions),
/* harmony export */   stopOf: () => (/* binding */ stopOf),
/* harmony export */   switchChangeAt: () => (/* binding */ switchChangeAt)
/* harmony export */ });
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _sure_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./sure.mjs */ "./tools/whatif/sure.mjs");
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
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
// - A knee is believed only after one look past it (pastStop below), for a caller that gives `reach`, and only where the recommendation differs with the
//   stop and without it: gains come in steps, and two steps apart read as a stop.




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

// The levels to buy when the budget does not reach the ones worth buying, by the gains already measured: one rule for a books row, a switch and a loadout's abilities.
// parts: [{ from, to, perLevel, costAt(level) }], one per ability (to: the level worth buying); fits(levels): whether the budget pays for them together. Returns the
// levels, `to` itself when the budget reaches it, or null when nothing fits. One level at a time leaves, the one that gives least for its Coin; then whatever still
// fits comes back, the one that gives most for its Coin first. One ability alone: the highest level that fits.
function levelsWithin(parts, fits) {
    const at = parts.map((p) => p.to), worth = (i, level) => parts[i].perLevel / (parts[i].costAt(level) - parts[i].costAt(level - 1));
    while (!fits(at)) {
        const open = at.map((_, i) => i).filter((i) => at[i] > parts[i].from);
        if (!open.length) return null;
        at[open.reduce((a, i) => (worth(i, at[i]) < worth(a, at[a]) ? i : a))]--;
    }
    for (;;) {
        const open = at.map((_, i) => i).filter((i) => at[i] < parts[i].to && fits(at.map((l, j) => (j === i ? l + 1 : l))));
        if (!open.length) return at;
        at[open.reduce((a, i) => (worth(i, at[i] + 1) > worth(a, at[a] + 1) ? i : a))]++;
    }
}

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
// margin: the errors at each end of a range (level.mjs errorsAt, at the seeds read); even: the errors inside which two steps count as even (a test of the shape, not of a gain: the same at every level).
// schedule: the precisions in order (precisions() above); default: `block` seeds up to `max`, at the caller's hours.
// reach(levels): the most levels above the start the change can carry it to by the limit when it buys `levels`; given, a knee is looked past before it is believed.
// lookAlways: look past every knee, for a caller that cannot say yet what hangs on it. The result's `stop`: 'real' | 'false' (no knee then: `stoppedAt` is where the
// gain seemed to stop) | null (no knee, or not looked past).
async function measureLadder({ room, measure, stopAt, reach = null, lookAlways = false, margin = 2, even = 2, block = _sure_mjs__WEBPACK_IMPORTED_MODULE_1__.SURE_BLOCK, max = _sure_mjs__WEBPACK_IMPORTED_MODULE_1__.SURE_MAX, schedule = null }) {
    const plan = schedule ?? Array.from({ length: Math.floor(max / block) }, (_, i) => ({ k: (i + 1) * block, h: undefined }));
    const empty = { steps: [], seeds: 0, hours: null, perLevel: null, perLevelLow: null, perLevelHigh: null, mark: null, knee: null, stops: { low: 0, centre: 0, high: 0 }, levels: 0, upTo: 0, measuredTo: 0, runs: [] };
    if (!(room >= 1)) return empty;
    const at = new Map(), runs = [];
    let prec = 0, fence = Infinity, failed = null, confirmed = false; // fence: the lowest step a failed pair stops the walk at; a knee once found is kept (below)
    const errorsOf = (s) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_2__.errorsAt)(margin, (s.samples ? Object.keys(s.samples).length : plan[prec].k) - 1);
    const shown = (s) => ({ levels: s.levels, gain: s.gain, se: s.se, seeds: s.samples ? Object.keys(s.samples).length : null });
    const failedAt = new Map(); // a failed step's levels -> the precisions its pair failed at
    const run = async (levels) => { const { k, h } = plan[prec], s = await measure(levels, k, h); if (s === null) return false; at.set(levels, s); runs.push({ levels, seeds: k, hours: h ?? null }); return true; };
    // The walk over the steps below the fence. A failed pair is a suspect (returned, to be measured again at the next precision) until it
    // has failed at two precisions, or at the last one; then it lowers the fence to its failed step. The fence never rises: a halving
    // state or more seeds on the last even step re-judge only the steps below it, so a later noisy pass between the halves cannot carry
    // the walk past a knee once found.
    const judge = () => {
        for (;;) {
            const steps = [...at.values()].filter((s) => s.levels < fence).sort((a, b) => a.levels - b.levels), ev = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.evenness)(steps, { margin: even });
            if (!ev.flagged) return { steps, ev, suspect: null };
            const seen = failedAt.get(ev.knee.to) ?? new Set();
            seen.add(prec); failedAt.set(ev.knee.to, seen);
            if (seen.size < 2 && prec < plan.length - 1) return { steps, ev, suspect: ev.knee };
            fence = ev.knee.to; failed = ev.pairs.at(-1); confirmed = true;
        }
    };
    const stopsOf = (s, m, knee) => Object.fromEntries([['low', -1], ['centre', 0], ['high', 1]].map(([end, sg]) => [end, stopAt((s.gain + sg * m * s.se) / s.levels, knee, end)]));
    // The one look past a confirmed knee: at the furthest the change can carry the levels with no stop, and at least twice the step that failed. A real stop gives no
    // more there than at the failed step, which lies at the stop or past it (a failed step that gave more a level than the last even one is no stop at all: then no
    // more than at the last even step). More, by more than the error of the two on the same seeds, may still be a real stop a little further than it was read (a pair that
    // failed on noise below it): so once more halfway, and only when the gain still grows from there to the end is the stop false, and a level worth that gain over all
    // those levels. Returns 'real', 'false', null (nothing hangs on it: not looked), or undefined on a stop of the runs.
    const pastStop = async (last, to) => {
        const f = at.get(to), m = errorsOf(last), free = [stopsOf(last, m, null), stopsOf(f, errorsOf(f), null)], held = [stopsOf(last, m, last.levels), stopsOf(f, errorsOf(f), last.levels)];
        if (!lookAlways && !['low', 'high'].some((end) => free.some((x) => x[end] !== held[0][end]))) return null;
        const far = Math.min(room, Math.max(2 * to, reach(Math.max(...free.map((x) => x.high)))));
        if (far > to && !await run(far)) return undefined;
        const top = at.get(far), moreThan = (low) => {
            const more = Object.keys(top.samples).filter((s) => s in low.samples).map((s) => top.samples[s] - low.samples[s]), mean = more.reduce((a, x) => a + x, 0) / more.length;
            return mean > (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_2__.errorsAt)(margin, more.length - 1) * Math.sqrt(more.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, more.length - 1) / more.length);
        };
        if (!moreThan(f.gain / f.levels > last.gain / last.levels ? last : f)) return 'real';
        const mid = Math.round((to + far) / 2);
        if (mid > to && mid < far) { if (!await run(mid)) return undefined; if (!moreThan(at.get(mid))) return 'real'; }
        return 'false';
    };
    for (const l of firstSteps(room)) if (!await run(l)) return null;
    for (let guard = 0; ; guard++) {
        const { steps, ev, suspect } = judge();
        if (suspect) {
            // It matters when the two readings stop elsewhere at either end of the range: the knee's (the last even step's gain per level,
            // the gain stopping there) and no knee's (the failed step's gain per level, going on: the earlier step may be the one that read
            // low). A knee changes a stop below it too: it caps the levels casting brings later.
            const f = at.get(suspect.to), m = errorsOf(ev.lastEven ?? f), mf = errorsOf(f);
            const matters = [-1, 1].some((sg) => { const end = sg < 0 ? 'low' : 'high';
                return stopAt(ev.perLevel + sg * m * ev.perLevelSe, suspect.from, end) !== stopAt((f.gain + sg * mf * f.se) / f.levels, null, end); });
            if (matters && guard < MAX_STATES) { // confirm the failed pair: both its states again, at the next precision
                prec++;
                if (!await run(suspect.from) || !await run(suspect.to)) return null;
                continue;
            }
            fence = suspect.to; confirmed = matters; failed = { ...ev.pairs.at(-1), confirmed }; // the guard spent (it matters): it counts as it is
            continue;
        }
        const flagged = fence < Infinity;
        const last = ev.lastEven, m = errorsOf(last), largest = steps.at(-1).levels, knee = flagged ? { from: last.levels, to: fence } : null;
        const tell = Math.max(2, ev.perLevel > 0 ? m * last.se / ev.perLevel : Infinity);
        // The knee's place matters only when the stops differ with the knee at either end of its bracket, at either end of the range (a knee
        // changes a stop below it too: it caps the levels casting brings later). Otherwise no halving (no unsettled level, no more runs).
        const kneeMatters = flagged && confirmed && [-1, 1].some((sg) => { const end = sg < 0 ? 'low' : 'high', p = ev.perLevel + sg * m * ev.perLevelSe;
            return stopAt(p, knee.to, end) !== stopAt(p, knee.from, end); });
        if (guard < MAX_STATES && kneeMatters && knee.to - knee.from > tell) {
            if (!await run(Math.round((knee.from + knee.to) / 2))) return null;
            continue;
        }
        const measuredTo = largest; // the last even step after a knee
        const ends = { low: ev.perLevel - m * ev.perLevelSe, centre: ev.perLevel, high: ev.perLevel + m * ev.perLevelSe };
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
        const look = flagged && confirmed && reach ? await pastStop(last, fence) : null;
        if (look === undefined) return null;
        if (look === 'false') { // no stop: the gain per level is the furthest state's, settled as above (a bigger step, then more seeds)
            for (;;) {
                const top = at.get(Math.max(...at.keys())), m2 = errorsOf(top), s2 = stopsOf(top, m2, null), se = top.se / top.levels, p = top.gain / top.levels;
                let next = null;
                if (Math.floor(s2.centre) > top.levels && top.levels < room) next = Math.min(2 * top.levels, room);
                else if (s2.low < s2.high && prec < plan.length - 1) { prec++; next = top.levels; }
                if (next !== null) { if (!await run(next)) return null; continue; }
                const levels = Math.min(s2.low, top.levels);
                return { steps: [...steps, top].map(shown), seeds: plan[prec].k, hours: plan[prec].h ?? null, perLevel: p, perLevelSe: se, perLevelLow: p - m2 * se, perLevelHigh: p + m2 * se, mark: 'even', knee: null, stop: 'false', stoppedAt: last.levels, pairs: [...ev.pairs, failed], stops: s2, levels, upTo: Math.max(levels, Math.min(s2.high, top.levels)), measuredTo: top.levels, runs };
            }
        }
        const levels = Math.min(stops.low, measuredTo), upTo = Math.max(levels, Math.min(stops.high, measuredTo));
        const mark = flagged && confirmed ? 'notEven' : ev.mark, pairs = flagged ? [...ev.pairs, failed] : ev.pairs;
        return { steps: steps.map(shown), seeds: plan[prec].k, hours: plan[prec].h ?? null, perLevel: ev.perLevel, perLevelSe: ev.perLevelSe, perLevelLow: ends.low, perLevelHigh: ends.high, mark, knee: confirmed ? knee : null, stop: look, pairs, stops, levels, upTo, measuredTo, runs };
    }
}


/***/ }),

/***/ "./tools/whatif/lastlook.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/lastlook.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   LAST_LOOK_REACH: () => (/* binding */ LAST_LOOK_REACH),
/* harmony export */   inReach: () => (/* binding */ inReach)
/* harmony export */ });
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
// The last look (core.mjs lookAgain; docs/codebase/whatif-runner.md, "Far jumps and the last look"): which of the far jumps the payback limit ruled out are measured
// once more before the search ends.



// A far jump whose best case pays back in more than this many times the payback limit gets no last look: it could pay only if its gain grew to more than three times
// its best case through the other changes bought. Chosen, not derived: with every level tried and no cap on the shrines, a look at all of them cost 5 % more simulated hours, and this one 1 %.
const LAST_LOOK_REACH = 3;

// `c`: a candidate the payback limit ruled out, its estimate as it was then. The best case is the upper end the cut itself read (rounds.mjs; for a paid change bounds() is per Coin).
const inReach = (c, { goal, mult, payLimit }) => !(0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.overPaybackLimit)(c.cost.cost, (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_0__.bounds)(c, goal, mult).hi * c.cost.cost, LAST_LOOK_REACH * payLimit);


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
/* harmony export */   roomChange: () => (/* binding */ roomChange),
/* harmony export */   roomLevel: () => (/* binding */ roomLevel),
/* harmony export */   roomMaxLevel: () => (/* binding */ roomMaxLevel),
/* harmony export */   roomUpgradeCost: () => (/* binding */ roomUpgradeCost),
/* harmony export */   roomsFor: () => (/* binding */ roomsFor),
/* harmony export */   slotOpen: () => (/* binding */ slotOpen),
/* harmony export */   upgradeCands: () => (/* binding */ upgradeCands),
/* harmony export */   xpAt: () => (/* binding */ xpAt),
/* harmony export */   xpOfLearned: () => (/* binding */ xpOfLearned)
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
// - houses: each room at every level from the next one to the game's top (--house-up N: +1..+N only). Cost = the sum of the game's upgradeCostsMap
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

const roomLevel = (setup, room) => Number(setup.houseRooms?.[room] || 0);
// A room raised from one level to another, as a change: a candidate's, and a row's that stands for several picks (oneperslot.mjs).
const roomChange = (p, room, from, to) => ({ id: `${p}:house:${short(room)}=${to}`, desc: `${p} ${_src_combatsimulator_data_houseRoomDetailMap_json__WEBPACK_IMPORTED_MODULE_1__[room].name} ${from} -> ${to}`, ops: [{ op: 'house', player: p, room, delta: to - from }] });

// maxUp: the most levels above the one owned; without it, every level up to the top, those more than FAR_ABOVE away marked `far` (core.mjs: one ruled out by
// the payback limit waits for the last look instead of being measured after every step).
const FAR_ABOVE = 2;
function houseCands(setup, p, { rooms = COMBAT_ROOMS, maxUp = Infinity, buy }) {
    const out = [];
    for (const room of rooms) {
        const from = roomLevel(setup, room), top = roomMaxLevel(room);
        for (let d = 1; d <= maxUp && from + d <= top; d++) {
            out.push({ ...roomChange(p, room, from, from + d), kind: 'house', groups: [`${p}:house:${short(room)}`], player: p, monotone: true, ...(maxUp === Infinity && d > FAR_ABOVE ? { far: true } : {}), cost: roomUpgradeCost(room, from, from + d, buy) });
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
// exporter's learnedAbilities, or null. A held ability the export does not list at its level, or one listed with no XP figure (a teammate's: the game shows only
// its level), counts the XP at the start of the level (exact: false).
const xpOfLearned = (l) => (l?.experience == null || !Number.isFinite(Number(l.experience)) ? null : Number(l.experience));
function ownedAbilities(base, learned) {
    const out = {};
    for (const l of learned || []) if (Number(l.level) > 0) { const xp = xpOfLearned(l); out[l.abilityHrid] = { level: Number(l.level), xp: xp ?? xpAt(Number(l.level)), exact: xp !== null }; }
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
        ...(levers.has('houses') ? houseCands(setup, p, { rooms: roomsFor(arg('house-rooms', 'combat')), maxUp: Number(arg('house-up', Infinity)), buy }) : []),
        ...levels,
        ...(levers.has('books') ? bookCands(setup, p, { levels: nums(arg('book-levels', null), [1]), buy, learned, base, onDrop }) : []),
    ];
}


/***/ }),

/***/ "./tools/whatif/levers/loadout.mjs":
/*!*****************************************!*\
  !*** ./tools/whatif/levers/loadout.mjs ***!
  \*****************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   abilitySets: () => (/* binding */ abilitySets),
/* harmony export */   allowedOrders: () => (/* binding */ allowedOrders),
/* harmony export */   firstLookLevel: () => (/* binding */ firstLookLevel),
/* harmony export */   firstOrder: () => (/* binding */ firstOrder),
/* harmony export */   loadoutCands: () => (/* binding */ loadoutCands),
/* harmony export */   loadoutsOf: () => (/* binding */ loadoutsOf),
/* harmony export */   measureRuns: () => (/* binding */ measureRuns),
/* harmony export */   openAbilitySlots: () => (/* binding */ openAbilitySlots)
/* harmony export */ });
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../gameData.mjs */ "./tools/whatif/gameData-page.mjs");
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../stylefit.mjs */ "./tools/whatif/stylefit.mjs");
/* harmony import */ var _triggers_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../triggers.mjs */ "./tools/whatif/triggers.mjs");
/* harmony import */ var _src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ../../../src/whatif/trigger-words.mjs */ "./src/whatif/trigger-words.mjs");
/* harmony import */ var _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json */ "./src/combatsimulator/data/abilitySlotsLevelRequirementList.json");
// The ability loadout search's candidates: which full sets of abilities a character can bring, and the cast orders of a set. Pure functions over the
// pool and the order places of ../stylefit.mjs; the search itself (rounds, triggers, levels) is not here.
//
// A loadout is one special and one ability in every other unlocked slot (fewer only when the pool is smaller than the slots). A mage's no-cooldown
// ability is in every loadout; a threat buff never stands beside another one; fillers come in only for the slots the other abilities cannot fill.





const abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_0__.gameMap)('abilityDetailMap');
const indexOf = (h) => abilityDetailMap[h].sortIndex;

// The unlocked slots of a setup: { special: whether slot 0 is open, normals: how many of the other four are }.
function openAbilitySlots(setup) {
    const open = [0, 1, 2, 3, 4].filter((i) => (setup.player?.intelligenceLevel ?? 0) >= _src_combatsimulator_data_abilitySlotsLevelRequirementList_json__WEBPACK_IMPORTED_MODULE_4__[i + 1]);
    return { special: open.includes(0), normals: open.filter((i) => i > 0).length };
}

function choose(list, k) {
    if (k === 0) return [[]];
    if (list.length < k) return [];
    return [...choose(list.slice(1), k - 1).map((r) => [list[0], ...r]), ...choose(list.slice(1), k)];
}

// Every set of `slots` normal abilities, each in the game's ability order.
function abilitySets(pool, slots) {
    if (slots <= 0) return [];
    const always = pool.last ? [pool.last] : [], n = slots - always.length;
    const threat = pool.normals.filter((h) => (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_1__.abilityKind)(h) === 'threat'), others = pool.normals.filter((h) => !threat.includes(h));
    const most = others.length + (threat.length ? 1 : 0), regular = Math.min(n, most), fill = Math.min(n - regular, pool.fillers.length);
    const sets = [...choose(others, regular), ...threat.flatMap((t) => choose(others, regular - 1).map((r) => [t, ...r]))];
    return sets.flatMap((s) => choose(pool.fillers, fill).map((f) => [...s, ...f, ...always].sort((a, b) => indexOf(a) - indexOf(b))));
}

const permutations = (a) => (a.length <= 1 ? [a] : a.flatMap((x, k) => permutations([...a.slice(0, k), ...a.slice(k + 1)]).map((r) => [x, ...r])));

// Whether the rules want `a` cast before `b`. firstLook: the heals and defences also stand right after group 1.
function mustPrecede(a, b, firstLook) {
    if (a.heal && b.heal) return a.all && !b.all;
    if (a.free && b.free) return false;
    if (a.free) return b.group >= (firstLook ? 2 : 6);
    if (b.free) return a.group <= (firstLook ? 1 : 0);
    if (a.group !== b.group) return a.group < b.group;
    if (a.amplify && !b.amplify && b.damage) return true;
    return a.extra && !b.extra;
}
function fits(order, place, firstLook) {
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) if (mustPrecede(place.get(order[j]), place.get(order[i]), firstLook)) return false;
    const heals = order.map((h, i) => (place.get(h).heal ? i : -1)).filter((i) => i >= 0);
    return !heals.length || heals[heals.length - 1] - heals[0] === heals.length - 1; // the heals stand next to each other
}
const placesOf = (set, pool) => new Map(set.map((h) => [h, { ...(0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_1__.orderPlace)(h, { filler: pool ? pool.fillers.includes(h) : _stylefit_mjs__WEBPACK_IMPORTED_MODULE_1__.FILLERS.has(h) }), damage: (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_1__.abilityKind)(h) === null }]));

// Every cast order of a set the rules allow.
function allowedOrders(set, pool = null) {
    const place = placesOf(set, pool);
    return permutations(set).filter((o) => fits(o, place, false));
}

// The one order the first look casts a set in. Where the rules leave it open, two abilities the character holds now keep their order, and the others stand
// in the game's ability order: of the orders the rules allow, the one that breaks the fewest held pairs, then the fewest pairs of the game's order.
// held: the character's own normal abilities, in slot order.
function firstOrder(set, held = [], pool = null) {
    const place = placesOf(set, pool), at = new Map(held.filter(Boolean).map((h, i) => [h, i]));
    const broken = (o) => {
        let own = 0, game = 0;
        for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) {
            if (at.has(o[i]) && at.has(o[j])) own += at.get(o[i]) > at.get(o[j]) ? 1 : 0;
            else game += indexOf(o[i]) > indexOf(o[j]) ? 1 : 0;
        }
        return own * 100 + game;
    };
    let best = null, least = Infinity;
    for (const o of permutations([...set].sort((a, b) => indexOf(a) - indexOf(b)))) {
        if (!fits(o, place, true)) continue;
        const n = broken(o);
        if (n < least) { best = o; least = n; }
    }
    return best;
}

// The first look's loadouts of a character: every set with every special, each in its first order: [{ special, abilities }]. special null: none can be used.
function loadoutsOf(setup, pool) {
    const open = openAbilitySlots(setup), ab = setup.abilities || [], held = (ab.length === 5 ? ab.slice(1) : ab).map((a) => a?.abilityHrid);
    const specials = open.special && pool.specials.length ? pool.specials : [null];
    return abilitySets(pool, open.normals).map((s) => firstOrder(s, held, pool)).flatMap((abilities) => specials.map((special) => ({ special, abilities })));
}

// The one level the first look casts every ability at: the median of the abilities the character holds, the mean of the middle two rounded down for an even
// count; 1, what a first book gives, when it holds none.
function firstLookLevel(setup) {
    const l = (setup.abilities || []).filter((a) => a?.abilityHrid && Number(a.level) > 0).map((a) => Number(a.level)).sort((a, b) => a - b);
    return l.length ? Math.floor((l[(l.length - 1) >> 1] + l[l.length >> 1]) / 2) : 1;
}

// The runs that measure what the trigger values need, one per ability of the pool whose value rests on its own hit or heal: [{ ability, ops }]. The character
// keeps its loadout, every ability at `level`; an ability it does not hold takes the first empty normal slot, else the last one; the measured ability casts by
// the game's own trigger.
function measureRuns(setup, pool, level) {
    const player = setup.name, held = setup.abilities || [], open = openAbilitySlots(setup).normals, out = [];
    if (!open) return out;
    const levels = held.flatMap((a, index) => (a?.abilityHrid ? [{ op: 'ability', player, index, ability: a.abilityHrid, level }] : []));
    const slots = Array.from({ length: open }, (_, i) => i + 1), free = slots.find((i) => !held[i]?.abilityHrid) ?? open;
    for (const ability of [...pool.normals, ...pool.fillers]) {
        if (!['hit', 'heal'].includes((0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_1__.triggerBasis)(ability))) continue;
        const put = held.some((a, i) => i > 0 && i <= open && a?.abilityHrid === ability) ? [] : [{ op: 'ability', player, index: free, ability, level }];
        out.push({ ability, ops: [...levels.filter((o) => !put.length || o.index !== free), ...put, { op: 'trigger', player, hrid: ability, triggers: structuredClone(abilityDetailMap[ability].defaultCombatTriggers || []) }] });
    }
    return out;
}

const combos = (lists) => lists.reduce((a, l) => a.flatMap((r) => l.map((x) => [...r, x])), [[]]);
const slug = (h) => (h ? h.split('/').pop() : 'none');

// The loadouts of a list as the race's candidates, one per combination of its abilities' trigger candidates (loadoutTriggers: two for a heal, and for a stun or silence where a monster charges). Each one's ops
// put the whole loadout on, every ability at `level`, and set its triggers; an open slot the loadout does not fill is emptied.
// list: [{ special, abilities, triggers }], triggers (optional): { <ability>: the id of the one trigger candidate to use }. inputs: loadoutTriggers' own.
function loadoutCands(setup, list, { level, inputs }) {
    const player = setup.name, open = openAbilitySlots(setup), slots = [...(open.special ? [0] : []), ...Array.from({ length: open.normals }, (_, i) => i + 1)];
    const groups = slots.map((i) => `${player}:ability${i}`), known = new Map();
    const triggersOf = (h) => known.get(h) ?? known.set(h, (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_2__.loadoutTriggers)(h, inputs)).get(h);
    return list.flatMap(({ special, abilities, triggers: only }) => {
        const at = (i) => (i === 0 ? special : abilities[i - 1]) ?? null, used = slots.map(at).filter(Boolean);
        const put = slots.filter((i) => at(i) || setup.abilities?.[i]?.abilityHrid).map((index) => ({ op: 'ability', player, index, ability: at(index), level }));
        return combos(used.map((h) => triggersOf(h).filter((t) => !only || t.id === only[h]).map((t) => ({ hrid: h, ...t })))).map((chosen) => {
            const triggers = Object.fromEntries(chosen.map((t) => [t.hrid, t.id])), split = chosen.filter((t) => triggersOf(t.hrid).length > 1).map((t) => t.id);
            const ops = [...put, ...chosen.map((t) => ({ op: 'trigger', player, hrid: t.hrid, triggers: t.triggers }))];
            return {
                id: `${player}:loadout=${slug(special)}|${abilities.map(slug).join(',')}${split.length ? '|' + split.join(',') : ''}`, kind: 'loadout', groups, player, monotone: false,
                desc: `${player} loadout ${[special, ...abilities].filter(Boolean).map(slug).join(', ')}${(0,_src_whatif_trigger_words_mjs__WEBPACK_IMPORTED_MODULE_3__.chargeNote)({ triggers, ops })}`, special, abilities, triggers, cost: { cost: 0, known: true, path: 'loadout', note: '' },
                ops,
            };
        });
    });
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
/* harmony export */   SHRINE_SLUGS: () => (/* binding */ SHRINE_SLUGS),
/* harmony export */   TOKEN: () => (/* binding */ TOKEN),
/* harmony export */   buffLevel: () => (/* binding */ buffLevel),
/* harmony export */   buffMaxLevel: () => (/* binding */ buffMaxLevel),
/* harmony export */   capOf: () => (/* binding */ capOf),
/* harmony export */   creditRoutes: () => (/* binding */ creditRoutes),
/* harmony export */   parseCap: () => (/* binding */ parseCap),
/* harmony export */   parseSteps: () => (/* binding */ parseSteps),
/* harmony export */   shrineCands: () => (/* binding */ shrineCands),
/* harmony export */   shrineChange: () => (/* binding */ shrineChange),
/* harmony export */   shrineCost: () => (/* binding */ shrineCost),
/* harmony export */   sumSplits: () => (/* binding */ sumSplits),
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
// - Levels tried: every one from the next to the cap. With `steps` (--shrine-steps, a list such as 1,2,cap) only those jumps: each
//   entry is a number of levels or `cap` (straight to the cap); a jump past the cap is not offered, and two entries reaching the
//   same level give one candidate. The rows of one buff are alternatives (one group).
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

// The jump list: numbers and `cap` (a string, or a list from a command line "1,2,cap"); null (none given) = every level.
function parseSteps(v) {
    if (v === null || v === undefined || v === true || v === '') return null;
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

// The split of several shrine costs together (null = one of them has no route for its tokens).
function sumSplits(splits) {
    const add = (k) => splits.reduce((a, s) => (a === null || s[k] === null ? null : a + s[k]), 0);
    return { tokens: add('tokens'), tokenCoin: add('tokenCoin'), tokenValue: splits[0].tokenValue, creditsCoin: add('creditsCoin'), creditsTokens: add('creditsTokens') };
}

// The sum of several costs (the all-five rows): one Coin figure and one split, unknown when any part is.
function sumCosts(parts) {
    const bad = parts.find((c) => !c.known);
    if (bad) return { ...bad };
    return { cost: parts.reduce((a, c) => a + c.cost, 0), known: true, path: 'guild shrine', note: '', split: sumSplits(parts.map((c) => c.split)) };
}

// Shrine buffs raised together, as one change: a candidate's, and a row's that stands for several picks (oneperslot.mjs). raised: [{ buff, from, to }].
const slugOf = (buff) => short(_src_combatsimulator_data_guildBuffDetailMap_json__WEBPACK_IMPORTED_MODULE_0__[buff].shrineHrid);
function shrineChange(p, raised) {
    const at = raised.map((b) => ({ ...b, slug: slugOf(b.buff) }));
    return { id: `${p}:shrine:${at.length === 1 ? `${at[0].slug}=${at[0].to}` : `all=${at.map((b) => b.slug + b.to).join('/')}`}`,
        desc: `${p} ${at.map((b) => `${b.slug} ${b.from} -> ${b.to}`).join(', ')}`, ops: at.map((b) => ({ op: 'shrine', player: p, buff: b.buff, delta: b.to - b.from })) };
}

const routeMemo = new WeakMap(); // pricer -> { routes, token }: one scan of the item table per price snapshot
const FAR_ABOVE = 3; // with every level tried, one shrine's levels more than this above the one owned are marked `far` (levers/houses.mjs, core.mjs), the jump to the cap aside: it stays in the race, as in every search before
function shrineCands(setup, p, { pricer, cap = null, steps = null, allFive = true }) {
    if (!routeMemo.has(pricer)) { const routes = creditRoutes((h) => pricer.buy(h, 0).cost); routeMemo.set(pricer, { routes, token: tokenValue(routes) }); }
    const { routes, token } = routeMemo.get(pricer);
    const out = [], info = [];
    for (const buff of COMBAT_BUFFS) {
        const slug = slugOf(buff), from = buffLevel(setup, buff), top = Math.min(buffMaxLevel(buff), capOf(cap, slug));
        info.push({ buff, from, top, slug });
        const tos = [...new Set(steps ? steps.map((d) => (d === 'cap' ? top : from + d)) : Array.from({ length: Math.max(top - from, 0) }, (_, i) => from + 1 + i))].filter((to) => to > from && to <= top).sort((a, b) => a - b);
        for (const to of tos) {
            out.push({ ...shrineChange(p, [{ buff, from, to }]), kind: 'shrine', groups: [`${p}:shrine:${slug}`], player: p, monotone: true, ...(!steps && to - from > FAR_ABOVE && to < top ? { far: true } : {}), cost: shrineCost(buff, from, to, routes, token) });
        }
    }
    if (allFive) {
        const seen = new Set(); // one level below every cap the two rows are one change
        for (const target of [(b) => b.from + 1, (b) => b.top]) {
            const parts = info.map((b) => ({ ...b, to: target(b) })).filter((b) => b.to > b.from && b.to <= b.top);
            if (parts.length < 2) continue;
            const change = shrineChange(p, parts);
            if (seen.has(change.id)) continue;
            seen.add(change.id);
            out.push({ ...change, kind: 'shrine', groups: info.map((b) => `${p}:shrine:${b.slug}`), player: p, monotone: true,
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
/* harmony import */ var _margin_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../margin.mjs */ "./tools/whatif/margin.mjs");
// Skill-level levers for the what-if optimizer (design 1.5, 4.3 item 1): "+1, +2 ... levels" of each combat skill the
// player's combat style trains. The gain comes from the optimizer's own runs (the `level` op, variants.mjs). The cost
// is time: the experience still to gain divided by that skill's simulated experience per hour in the base runs.
// Levelling by combat takes no time away from combat, so a skill level is shown with its days to reach and is never
// bought: the optimizer screens these candidates but never stacks them (`timeOnly`). Time folds into gold only for
// time spent away from the primary income: hours away x base profit per hour; for levelling by combat that is 0 hours.
// Also reported: the days to reach the Intelligence level that opens the 5th ability slot, for a player below it.
// The level timing and the experience table are charm.mjs's (levelExperienceTable.json).

 // the one ±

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
function skillReport({ singles, cands, setups, players, baseCps, names, left, reqList, items, styles, goal, fmt, coverage }) {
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
                id: c.id, player: p, skill: c.skill, from: a.lv, to: a.lv + c.delta, stage: r?.lastStage ?? null, gain: r?.gain ?? null, se: r?.se ?? null, df: r?.df ?? null, runs: (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_1__.runsOf)(r),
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
    const gainText = (r) => { const { half } = (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_1__.marginOf)({ se: r.se, df: r.df, seeds: r.runs }, 'se', { coverage }); return half === null ? fmt(r.gain) : `${fmt(r.gain)} ± ${fmt(half)}`; };
    for (const r of rows) L.push(`| ${r.player} ${r.skill} ${r.from} -> ${r.to} | ${r.stage ?? '-'} | ${gainText(r)} |${goal === 'profit' ? ` ${fmt(r.gainUser)} |` : ''} ${fmt(r.expPerHour)} | ${fmt(r.exp)} | ${D(r.days)} | ${r.startSource} | ${fmt(r.foldedCost)} |`);
    L.push('', `### 5th ability slot (Intelligence ${reqList[5]})`, '');
    for (const u of unlocks) L.push(u.open ? `- ${u.player}: open (Intelligence ${u.level}).` : `- ${u.player}: Intelligence ${u.level} -> ${u.gate}, ${fmt(u.exp)} EXP at ${fmt(u.rate)} EXP/h: ${D(u.days)} days (start: ${u.source}). Its gain once filled is the abilities lever's.`);
    return { lines: L, json: { ratePerHourUser, rateLabel: 'base party profit per day after tax / party size / 24', rows, unlocks } };
}


/***/ }),

/***/ "./tools/whatif/loadoutfinal.mjs":
/*!***************************************!*\
  !*** ./tools/whatif/loadoutfinal.mjs ***!
  \***************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MARGIN: () => (/* binding */ MARGIN),
/* harmony export */   batched: () => (/* binding */ batched),
/* harmony export */   bestOf: () => (/* binding */ bestOf),
/* harmony export */   changeOf: () => (/* binding */ changeOf),
/* harmony export */   confirmRow: () => (/* binding */ confirmRow),
/* harmony export */   finalCheck: () => (/* binding */ finalCheck),
/* harmony export */   loadoutNow: () => (/* binding */ loadoutNow),
/* harmony export */   rowOf: () => (/* binding */ rowOf),
/* harmony export */   rowsWithin: () => (/* binding */ rowsWithin),
/* harmony export */   soonestFirst: () => (/* binding */ soonestFirst)
/* harmony export */ });
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _books_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./books.mjs */ "./tools/whatif/books.mjs");
/* harmony import */ var _ladder_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./ladder.mjs */ "./tools/whatif/ladder.mjs");
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
// The last stage of the ability loadout search (docs/codebase/whatif-loadout.md, "The final check"): the loadouts that came out of loadoutsearch.mjs, each at
// the character's own levels, with the books worth buying and the levels casting brings, as one change that pays back in so many days. Pure decisions: the
// core gives it the runs (`measure`), and buys the one it recommends as a step of the plan (loadoutNow, core.mjs takeStep).
//
// One loadout is one change against the setup as it stands (payback.mjs):
//   cost    the books it takes over what the character has (levers/houses.mjs booksChange): the first book of an ability it does not know, and the levels
//           whose books each pay back by themselves (books.mjs abilityLadder, one ability at a time, the rest of the loadout held)
//   gain    a day, on the day bought: the loadout with those levels against the setup as it is, measured as one state, so abilities that work together or
//           against each other are in it
//   leads   each of its abilities growing by casting from the level bought; and the held abilities, whose growth the character gives up
// It is "in" when it pays back inside the limit even at the low end of its range (2 errors), as a level of the books stage is. All on the pick check's seeds.
// Every loadout at the first precision, then one precision at a time only the one to recommend and those that could still take its place (finalCheck).






const MARGIN = 2; // errors at each end of the range, the ladder's own margin; a search with a level of its own gives its `margin` (level.mjs errorsAt)

const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;
const errorOf = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1) / v.length) : 0; };
const minus = (a, b) => Object.fromEntries(Object.keys(a).filter((s) => s in b).map((s) => [s, a[s] - b[s]]));

// Reads asked for at the same time go out as one batch, so several ladders side by side keep every core busy. `ensure(list)`: runs the states [{ ops, k, h }],
// null on a stop. Returns run(state), a Promise of what ensure answered for the batch the state was in.
function batched(ensure) {
    let waiting = [], going = false;
    const tick = () => new Promise((r) => setTimeout(r, 0));
    async function flush() {
        await tick();
        while (waiting.length) {
            const now = waiting; waiting = [];
            try { const ok = await ensure(now.map((x) => x.state)); for (const x of now) x.done(ok); } catch (e) { for (const x of now) x.fail(e); }
            await tick(); // the ladders that got theirs ask for their next one
        }
        going = false;
    }
    return (state) => new Promise((done, fail) => { waiting.push({ state, done, fail }); if (!going) { going = true; flush(); } });
}

// ---- The change of one loadout, as payback() takes it ----
// row: { gain (on the day bought), slopes: [{ perLevel, knee, xp (after its books), perDay }], held: what the abilities held at the search's start give up
// (books.mjs booksForPlayer `held`) }; xpNow: { <ability>: the XP it has in the plan so far, when an earlier step bought its books }; undone: the buyer's gain of the
// plan's steps this loadout takes back.
function changeOf(row, { cost, xpNow = {}, undone = 0 }) {
    return {
        cost, gain: row.gain - undone,
        leads: [
            ...row.slopes.map((s) => ({ gainPerLevel: s.perLevel, knee: s.knee, with: { xp: s.xp, perDay: s.perDay }, without: { xp: s.xp, perDay: 0 } })),
            ...row.held.map((h) => ({ gainPerLevel: h.perLevel, knee: h.knee, with: { xp: h.xp, perDay: 0 }, without: { xp: xpNow[h.ability] ?? h.xp, perDay: h.perDay } })),
        ],
    };
}
// `a` in place of `b`: what it costs more, and earns more.
const instead = (a, b) => ({ cost: a.cost - b.cost, gain: a.gain - b.gain, leads: [...a.leads, ...b.leads.map((l) => ({ ...l, gainPerLevel: -l.gainPerLevel }))] });

// The one loadout to recommend of [{ change }]: from the cheapest up, a dearer one takes the place of the best so far when what it costs more is worth paying by
// itself (worthIt: the rule a next level of an ability is bought by). null when none is worth making.
function bestOf(list, limit) {
    const opts = { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit };
    let best = null;
    for (const x of [...list].sort((a, b) => a.change.cost - b.change.cost)) if ((0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.worthIt)(best ? instead(x.change, best.change) : x.change, opts) && (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.worthIt)(x.change, opts)) best = x;
    return best;
}

// One loadout's readings less another's, as spreadOf takes them (its leads in the order of instead()).
const flip = (s) => ({ perLevel: -s.perLevel, samples: Object.fromEntries(Object.entries(s.samples).map(([seed, x]) => [seed, -x])) });
const lessRow = (a, b) => ({ samples: minus(a.samples, b.samples), slopes: [...a.slopes, ...a.held, ...[...b.slopes, ...b.held].map(flip)], held: [] });

// The summed difference of a change by the limit, with its range: { end: { sum, e (`margin` errors), slope and day1 (its two parts, one error each) }, covers }.
// The error of the summed difference on a day: the day bought's gain over all its days, and every lead's gain per level over its level-days, added up seed by
// seed (they share the runs they are measured against).
function spreadOf(row, change, limit, margin) {
    const all = [...row.slopes, ...row.held], knots = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.leadDays)(change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }), cost = Math.max(change.cost, 0);
    const known = all.map((s, i) => ({ s, i })).filter(({ s }) => Object.keys(s.samples).length), seeds = known.length ? Object.keys(known[0].s.samples).filter((x) => known.every(({ s }) => x in s.samples)) : [];
    const gainSe = errorOf(Object.values(row.samples)), errors = (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_3__.errorsAt)(margin, Math.min(Object.keys(row.samples).length, seeds.length || Infinity) - 1); // (two errors added: the fewer runs of the two)
    const at = knots.map(({ day, levelDays }) => {
        const sum = change.gain * day + levelDays.reduce((a, d, i) => a + d * all[i].perLevel, 0);
        const slope = seeds.length ? errorOf(seeds.map((x) => known.reduce((a, { s, i }) => a + s.samples[x] * levelDays[i], 0))) : 0, day1 = gainSe * day;
        return { sum, slope, day1, e: errors * Math.hypot(slope, day1) };
    }), end = at.at(-1);
    // Whether the end `sg` of the range (-1 low, 1 high), with `more` Coin on top, covers the cost.
    return { end, covers: (sg, more = 0) => !!end && (change.cost > 0 ? at.some((x) => x.sum + more + sg * x.e >= cost) : end.sum + more + sg * end.e >= 0) };
}
// How sure the reading is: { status, bySlopes (whether the gains per level make its range wider than the day bought's gain does) }.
//   in        even the low end (`margin` errors) pays back inside the limit
//   small     even the high end earns less a day than `floor`, the smallest gain worth showing (the pick check's rule)
//   out       even the high end does not pay back
//   unsettled none of them yet
function sureOf(row, change, { limit, floor, margin }) {
    const { end, covers } = spreadOf(row, change, limit, margin);
    if (!end) return { status: 'out' };
    const top = end.sum + end.e;
    const status = covers(-1) && (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.worthIt)(change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }) ? 'in' : !covers(1) ? 'out' : top / limit < floor ? 'small' : 'unsettled';
    return { status, bySlopes: end.slope > end.day1 };
}

// What more an ability's books may turn out to be worth by the limit, over what the ladder (books.mjs abilityLadder) settled at its precisions: bought up to where they
// would stop at the most a level may be worth, with no knee, less the levels bought at the same worth a level (up to the knee, if it has one), each with the price of its
// books taken off. A ladder read at the first precisions only may stop too early by its noise alone.
function roomOf({ xp, perDay }, ladder, from, limit) {
    const value = (level, perLevel, knee) => perLevel * ((0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.leadDays)({ cost: 0, gain: 0, leads: [{ gainPerLevel: perLevel, knee, with: { xp: ladder.xpAfter(level), perDay }, without: { xp, perDay: 0 } }] }, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }).at(-1)?.levelDays[0] ?? 0) - ladder.changeAt(level).cost;
    const to = from + ladder.r.levels, top = Math.max(to, ladder.stopAt(ladder.high)), now = value(to, ladder.high, ladder.r.mark === 'notEven' ? ladder.knee : undefined);
    return Math.max(0, value(top, ladder.high) - now);
}

// The order the loadouts are listed in: the soonest to pay back first, then the larger gain.
const soonestFirst = (a, b) => (a.payback ?? Infinity) - (b.payback ?? Infinity) || (b.gain ?? -Infinity) - (a.gain ?? -Infinity);

// opts:
// - player, setup (as it stands), best (result.loadout[player].best), owned (levers/houses.mjs ownedAbilities), listed (whether the character's list of learned
//   abilities is known: without it a book count is an upper figure), held (books.mjs booksForPlayer `held`, measured for every held ability)
// - buy(item): the unit price; affordable(cost): whether the player can pay it; limit: days; floor: the smallest gain a day worth showing
// - measure(ops, k, h): { samples (the buyer's gain a day by seed against the setup as it stands), uses (casts a day by ability, null when not known) }, or null
// - schedule: the precisions (ladder.mjs precisions)
// Every ability of every loadout has a ladder of its own, so they are read one precision at a time: first each loadout at the first precision only; then the one to recommend, and
// each whose high end could still take its place (couldBeat), at one precision more, asked again after each. The one to recommend ends with its ladders at every precision, so the
// number of its books is settled as a row of the books stage is.
// Returns the rows, one per loadout, the ones that pay back soonest first, or null on a stop. row.status: sureOf's, or 'noSeller' | 'castsUnknown'. row.depth: the precisions its
// ladders had; row.quick: not all of them.
async function finalCheck({ player, setup, best, owned, listed, held, buy, affordable, limit, floor, measure, schedule, margin = MARGIN, onRows = () => {} }) {
    const heldNow = (setup.abilities || []).filter((a) => a?.abilityHrid), first = schedule[0];
    const rows = best.map((b) => {
        const put = b.ops.filter((o) => o.op === 'ability' && o.ability);
        const abilities = put.map((o) => { const own = owned[o.ability]; return { index: o.index, ability: o.ability, known: own?.level ?? 0, from: own?.level ?? 1, xp: own?.xp ?? 0 }; });
        const opsAt = (level) => b.ops.map((o) => (o.op === 'ability' && o.ability ? { ...o, level: level[o.ability] } : o));
        return { id: b.id, special: b.special, abilities: b.abilities, triggers: b.triggers, put: abilities, opsAt, base: Object.fromEntries(abilities.map((a) => [a.ability, a.from])) };
    });
    const unknown = heldNow.some((a) => !held.some((h) => h.ability === a.abilityHrid));
    let stopped = false;

    const emptied = (row, i) => row.opsAt(row.base).some((o) => o.op === 'ability' && o.index === i); // the loadout leaves this slot empty

    // One loadout, its ladders at the precisions of `plan`: each ability's levels about the loadout at the levels known now, then the loadout with the levels bought, as one state.
    async function measureRow(row, plan) {
        if (unknown) { row.status = 'castsUnknown'; return; }
        const missing = row.put.find((a) => !a.known && !Number.isFinite(buy(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.BOOK_OF[a.ability]?.hrid)));
        if (missing) { row.status = 'noSeller'; row.missing = missing.ability; return; }
        const start = await measure(row.opsAt(row.base), first.k, first.h);
        if (!start) { stopped = true; return; }
        if (!start.uses) { row.status = 'castsUnknown'; return; }
        const raised = (a, levels) => row.opsAt({ ...row.base, [a.ability]: a.from + levels });
        // The gain per level by seed of one ability, `levels` above its known level, against the loadout at the known levels.
        const stepOf = (a) => async (levels, k, h) => {
            const [one, at] = await Promise.all([measure(row.opsAt(row.base), k, h), measure(raised(a, levels), k, h)]);
            return one && at ? { samples: minus(at.samples, one.samples), uses: at.uses } : null;
        };
        const ladders = await Promise.all(row.put.map((a) => (a.from >= _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP.length ? { top: true } : (0,_books_mjs__WEBPACK_IMPORTED_MODULE_1__.abilityLadder)({ ability: a.ability, from: a.from, xp: a.xp, unit: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.BOOK_OF[a.ability] ? buy(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.BOOK_OF[a.ability].hrid) : Infinity, perDay: (0,_books_mjs__WEBPACK_IMPORTED_MODULE_1__.perDayOf)(start.uses, a.ability), limit, schedule: plan, measure: stepOf(a) }))));
        if (ladders.some((l) => l === null)) { stopped = true; return; }
        // The levels worth buying, or those the budget pays for: the loadout is measured as it would be bought.
        const worth = row.put.map((a, i) => ({ from: a.from, to: ladders[i].top ? a.from : a.from + ladders[i].r.levels, perLevel: ladders[i].r?.perLevel ?? 0, costAt: (level) => (ladders[i].top ? 0 : ladders[i].changeAt(level).cost) }));
        const loadoutAt = (to) => [0, 1, 2, 3, 4].map((i) => { const j = row.put.findIndex((a) => a.index === i); return j >= 0 ? { abilityHrid: row.put[j].ability, level: to[j] } : emptied(row, i) ? null : setup.abilities?.[i] ?? null; });
        const bought = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_2__.levelsWithin)(worth, (to) => { const price = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.booksChange)(setup.abilities, loadoutAt(to), owned, buy); return !price.known || affordable(price); }) ?? worth.map((w) => w.to);
        const levelsAt = (at) => row.put.map((a, i) => {
            const l = ladders[i], to = at[i];
            return { index: a.index, ability: a.ability, known: a.known, to, ...(to < worth[i].to ? { byBudget: worth[i].to } : {}), upTo: l.top ? to : a.from + l.r.upTo, mark: l.top ? null : l.r.mark, knee: l.r?.knee ? { from: a.from + l.r.knee.from, to: a.from + l.r.knee.to } : null, perLevel: l.r?.perLevel ?? 0, perLevelSe: l.r?.perLevelSe ?? 0 };
        });
        // What the row buys, at these levels: its changes, its loadout, its price and its books.
        const buyAt = (at) => {
            const levels = levelsAt(at), loadout = loadoutAt(at), price = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.booksChange)(setup.abilities, loadout, owned, buy);
            if (!listed && price.cost > 0 && row.put.some((a) => !a.known)) price.costBound = 'upper';
            return { levels, ops: row.opsAt(Object.fromEntries(levels.map((l) => [l.ability, l.to]))), loadout, price, books: levels.reduce((n, l, i) => n + (row.put[i].known ? 0 : 1) + (ladders[i].top ? 0 : ladders[i].books(l.to)), 0) };
        };
        Object.assign(row, buyAt(bought));
        const day = await measure(row.ops, first.k, first.h);
        if (!day) { stopped = true; return; }
        row.slopes = row.put.map((a, i) => { const l = ladders[i], read = stepOf(a); return l.top ? { perLevel: 0, samples: {}, xp: a.xp, perDay: 0, last: 0 } : { perLevel: l.r.perLevel, knee: l.knee, samples: l.samples, xp: l.xpAfter(bought[i]), perDay: (0,_books_mjs__WEBPACK_IMPORTED_MODULE_1__.perDayOf)(day.uses, a.ability), last: l.last, hours: l.r.hours, read: async (k, h) => (await read(l.last, k, h))?.samples }; });
        row.held = held.map((h) => ({ ...h, read: async (k, hours) => (await measure([{ op: 'abilityLevel', player, index: h.slot, delta: h.last }], k, hours))?.samples }));
        row.at = 0; row.slopesAt = 0;
        row.depth = plan.length; row.quick = row.depth < schedule.length;
        row.room = row.quick ? row.put.reduce((t, a, i) => t + (ladders[i].top ? 0 : roomOf({ xp: a.xp, perDay: (0,_books_mjs__WEBPACK_IMPORTED_MODULE_1__.perDayOf)(start.uses, a.ability) }, ladders[i], a.from, limit)), 0) : 0;
        // The same loadout with fewer levels, for a budget an earlier step of the plan spent a part of (canPay(loadout)): no run, the gain on the day bought less the levels left
        // out at what the ladders say one is worth. The plan reads it again on fresh seeds before it buys it (confirmRow), as every row. null: nothing fits.
        const made = new Map();
        row.within = (canPay) => {
            const at = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_2__.levelsWithin)(worth.map((w, i) => ({ ...w, to: bought[i] })), (to) => canPay(loadoutAt(to)));
            if (!at) return null;
            if (at.every((l, i) => l === bought[i])) return row;
            if (!made.has(at.join())) {
                const less = row.slopes.map((s, i) => ({ s, n: bought[i] - at[i] })).filter((x) => x.n > 0);
                const fewer = { ...row, ...buyAt(at), full: row, confirmed: false, slopes: row.slopes.map((s, i) => (ladders[i].top ? s : { ...s, xp: ladders[i].xpAfter(at[i]) })) };
                fewer.samples = Object.fromEntries(Object.entries(row.samples).map(([seed, g]) => [seed, g - less.reduce((t, { s, n }) => t + n * (s.samples[seed] ?? s.perLevel), 0)]));
                fewer.gain = mean(Object.values(fewer.samples)); fewer.gainSe = errorOf(Object.values(fewer.samples));
                settle(fewer);
                fewer.payback = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.breakEven)(fewer.change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit });
                made.set(at.join(), fewer);
            }
            return made.get(at.join());
        };
        read(row, day.samples);
    }
    function read(row, samples) {
        row.samples = samples; row.gain = mean(Object.values(samples)); row.gainSe = errorOf(Object.values(samples)); row.seeds = Object.keys(samples).length; row.hours = schedule[row.at].h;
        settle(row);
    }
    function settle(row) { row.change = changeOf(row, { cost: row.price.cost }); row.sure = sureOf(row, row.change, { limit, floor, margin }); row.status = row.sure.status; }
    // One more reading of an unsettled loadout, of what makes its range wide: the day bought's gain (up to the pick check's ceiling), or every gain per level (up
    // to the pick check's hours on the first block's seeds: ten states a loadout). false when neither can be read better, null on a stop.
    async function refine(row) {
        const canDay = row.at < schedule.length - 1, canSlopes = schedule[row.slopesAt + 1]?.k === first.k && [...row.slopes, ...row.held].some((s) => s.last);
        if (canSlopes && (row.sure.bySlopes || !canDay)) {
            // (a gain per level its ladder already read at that precision or a better one stays as it is)
            const { k, h } = schedule[++row.slopesAt], sharper = (s) => { const n = Object.keys(s.samples).length; return n < k || (n === k && (s.hours ?? 0) < h); };
            const list = [...row.slopes, ...row.held].filter((s) => s.last && sharper(s)), got = await Promise.all(list.map((s) => s.read(k, h)));
            if (got.some((g) => !g)) return null;
            list.forEach((s, i) => { s.samples = Object.fromEntries(Object.entries(got[i]).map(([seed, g]) => [seed, g / s.last])); s.hours = h; s.perLevel = mean(Object.values(s.samples)); });
            settle(row);
            return true;
        }
        if (!canDay) return false;
        const { k, h } = schedule[++row.at], day = await measure(row.ops, k, h);
        if (!day) return null;
        read(row, day.samples);
        return true;
    }

    // Of a loadout not read at every precision: whether its high end pays back at all, and whether it could take the place of `b` as bestOf chooses (what the dearer of the
    // two costs more is worth paying by itself).
    const couldPay = (r) => { const s = spreadOf(r, r.change, limit, margin); return s.covers(1, r.room) && (s.end.sum + s.end.e + r.room) / limit >= floor; };
    const couldBeat = (r, b) => (r.change.cost > b.change.cost ? spreadOf(lessRow(r, b), instead(r.change, b.change), limit, margin).covers(1, r.room) : !spreadOf(lessRow(b, r), instead(b.change, r.change), limit, margin).covers(-1, -r.room));

    // (onRows: the loadouts read so far, after each new reading; for the window alone)
    const seen = () => { if (!stopped) onRows(rows.filter((r) => r.status)); };
    await Promise.all(rows.map(async (r) => { await measureRow(r, schedule.slice(0, 1)); seen(); }));
    if (stopped) return null;
    // Only what could be recommended is read again: the best of those standing until it is settled in, then, with none that pays back at its centre, the
    // unsettled one with the highest high end.
    const spent = new Set(), topOf = (r) => r.gain + (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_3__.errorsAt)(margin, r.seeds - 1) * r.gainSe;
    for (;;) {
        const payable = rows.filter((r) => !spent.has(r) && r.price?.known && affordable(r.price)); // (one precision more can change the price)
        const pick = bestOf(payable.filter((r) => ['in', 'unsettled'].includes(r.status)), limit);
        const next = pick ?? payable.filter((r) => r.status === 'unsettled' || (r.quick && couldPay(r))).sort((a, b) => topOf(b) - topOf(a))[0];
        if (!next) break;
        const again = payable.filter((r) => r.quick && (r === next || (pick && couldPay(r) && couldBeat(r, pick))));
        if (again.length) {
            await Promise.all(again.map((r) => measureRow(r, schedule.slice(0, r.depth + 1))));
            if (stopped) return null;
            seen();
            continue;
        }
        if (next.status === 'in') break;
        const more = await refine(next);
        if (more === null) return null;
        if (!more) spent.add(next);
        else seen();
    }
    for (const r of rows) if (r.change) r.payback = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.breakEven)(r.change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit });
    return rows.sort(soonestFirst);
}

// The check of a loadout before it is bought, on runs it was not chosen on: finalCheck picks the best of several on one set of runs, and the best of several reads better there
// than it is. Its gain on the day bought is read again by `measure` (other seeds than finalCheck's), a block at a time until its range says yes or no, and takes the place of the
// one it was chosen by. The gains per level stay as its ladders read them. The row is then `confirmed` when it still pays back at the low end of its range, else its status says why
// not ('unsettled' when `max` seeds cannot tell). Resolves to whether it is confirmed, or null on a stop.
async function confirmRow(row, { measure, limit, floor, block, max, hours, margin = MARGIN }) {
    for (let k = block; ; k += block) {
        const got = await measure(row.ops, k, hours);
        if (!got) return null;
        row.samples = got.samples; row.gain = mean(Object.values(got.samples)); row.gainSe = errorOf(Object.values(got.samples)); row.seeds = k; row.hours = hours;
        row.change = changeOf(row, { cost: row.price.cost });
        row.status = sureOf(row, row.change, { limit, floor, margin }).status;
        if (row.status !== 'unsettled' || k + block > max) break;
    }
    row.payback = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.breakEven)(row.change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit });
    return row.confirmed = row.status === 'in';
}

// What to buy now of a character's checked loadouts, on the plan as it stands: { row, cost (booksChange's), change, payback }, or null. now: { abilities (the
// plan's), xpNow, undone (changeOf), taken (the auras the other members hold), affordable(cost) }. The books the plan bought for an ability the loadout leaves out
// are not bought after all, as for every change to a slot already changed.
function loadoutNow(rows, { owned, buy, limit, abilities, xpNow, undone, taken, affordable }) {
    const list = rows.filter((r) => r.status === 'in' && !taken.has(r.special)).map((row) => {
        const cost = { ...(0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.booksChange)(abilities, row.loadout, owned, buy), ...(row.price.costBound ? { costBound: 'upper' } : {}) };
        return { row, cost, change: changeOf(row, { cost: cost.cost, xpNow, undone }) };
    }).filter((x) => x.cost.known && affordable(x.cost));
    const best = bestOf(list, limit);
    return best ? { ...best, payback: (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_4__.breakEven)(best.change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }) } : null;
}

// The rows as the budget left can pay for them: each that pays back and is now too dear at the levels it still reaches, each that fits again as it was measured. fits(loadout).
function rowsWithin(rows, fits) {
    return rows.map((r) => {
        const full = r.full ?? r;
        if (full.status !== 'in' || !full.within) return full;
        const now = full.within(fits);
        return now?.status === 'in' ? now : full;
    });
}

// A row as the result carries it.
const rowOf = (player, r) => ({
    player, id: r.id, special: r.special, abilities: r.abilities, triggers: r.triggers, status: r.status, ...(r.missing ? { missing: r.missing } : {}), ...(r.quick ? { quick: true } : {}),
    ...(r.change ? { levels: r.levels, books: r.books, cost: r.price.cost, note: r.price.note, ...(r.price.costBound ? { costBound: r.price.costBound } : {}), gain: r.gain, gainSe: r.gainSe, payback: r.payback, seeds: r.seeds, hours: r.hours, ops: r.ops } : {}),
});


/***/ }),

/***/ "./tools/whatif/loadoutparty.mjs":
/*!***************************************!*\
  !*** ./tools/whatif/loadoutparty.mjs ***!
  \***************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   AGAIN_ROWS: () => (/* binding */ AGAIN_ROWS),
/* harmony export */   AURA_KEEP: () => (/* binding */ AURA_KEEP),
/* harmony export */   FILL_KEEP: () => (/* binding */ FILL_KEEP),
/* harmony export */   LOOK: () => (/* binding */ LOOK),
/* harmony export */   MARGIN: () => (/* binding */ MARGIN),
/* harmony export */   PARTY_KEEP: () => (/* binding */ PARTY_KEEP),
/* harmony export */   PARTY_SCHEDULE: () => (/* binding */ PARTY_SCHEDULE),
/* harmony export */   RACE_HOURS: () => (/* binding */ RACE_HOURS),
/* harmony export */   auraCands: () => (/* binding */ auraCands),
/* harmony export */   levelSteps: () => (/* binding */ levelSteps),
/* harmony export */   optionsOf: () => (/* binding */ optionsOf),
/* harmony export */   partyCheck: () => (/* binding */ partyCheck),
/* harmony export */   partyRows: () => (/* binding */ partyRows),
/* harmony export */   searchParty: () => (/* binding */ searchParty),
/* harmony export */   stepsOf: () => (/* binding */ stepsOf)
/* harmony export */ });
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./stylefit.mjs */ "./tools/whatif/stylefit.mjs");
/* harmony import */ var _levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./levers/loadout.mjs */ "./tools/whatif/levers/loadout.mjs");
/* harmony import */ var _triggers_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./triggers.mjs */ "./tools/whatif/triggers.mjs");
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _books_mjs__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./books.mjs */ "./tools/whatif/books.mjs");
/* harmony import */ var _ladder_mjs__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ./ladder.mjs */ "./tools/whatif/ladder.mjs");
/* harmony import */ var _loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ./loadoutsearch.mjs */ "./tools/whatif/loadoutsearch.mjs");
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
/* harmony import */ var _gameData_mjs__WEBPACK_IMPORTED_MODULE_8__ = __webpack_require__(/*! ./gameData.mjs */ "./tools/whatif/gameData-page.mjs");
// The ability loadout search of a party in a dungeon (docs/codebase/whatif-loadout.md, "In a dungeon"): loadoutsearch.mjs looks at one character with the others
// held, and in a dungeon what one of them brings (a heal, an aura) decides what the others should. So here:
//   auras    first who holds which special ability, every way the party can split them, no aura twice
//   pass 1   each character's loadout, on top of the ones found before it
//   pass 2   each character's AGAIN_ROWS best rows once more, with the others' new loadouts in place
//   check    (partyCheck, stepsOf) the loadouts at the characters' real levels, as one change of the whole party: an aura that moves from one to another is only worth something as one
// Pure decisions: the core gives it the races and the runs, and buys what the check chose as one step.









const abilityDetailMap = (0,_gameData_mjs__WEBPACK_IMPORTED_MODULE_8__.gameMap)('abilityDetailMap');

// A dungeon's own run lengths: a run through one is steady, so far shorter runs than a planet's 50 h tell loadouts apart.
const LOOK = { hours: 3, keep: 100 }; // the short look before a race: one run each, the best rows go on
const FILL_KEEP = 100; // the foods or the coffee sets of a character that go on from the same look
const RACE_HOURS = 12;
const AURA_KEEP = 30; // the splits of the auras that go on from their short look
const AGAIN_ROWS = 300;
const PARTY_KEEP = 5; // the loadouts of a character that get the final check
const PARTY_SCHEDULE = [{ k: 16, h: 12 }, { k: 16, h: 25 }, { k: 16, h: 50 }]; // the final check's precisions
const MARGIN = 2; // errors at each end of a range, as loadoutfinal.mjs (a search's own: `margin`)
const ROUNDS = 3; // how often the final check asks every character again after another one's choice changed

const slug = (h) => h.split('/').pop();
const withoutSpecial = (s) => ({ ...s, abilities: (s.abilities || []).map((a, i) => (i === 0 ? null : a)) });

// Every way the searched characters can split their special abilities, as the race's candidates: each character's own rules (stylefit.mjs), no aura twice, none
// that a character who is not searched holds. [] when no one has a choice.
function auraCands(setups, players, { items, monsters, learnedOf }) {
    const cleared = setups.map((s) => (players.includes(s.name) ? withoutSpecial(s) : s)), inputs = { enemyHp: (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_2__.meanEnemyHp)(monsters), measured: {}, partySize: setups.length, dungeon: true };
    const lists = players.map((p) => {
        const setup = setups.find((s) => s.name === p);
        if (!(0,_levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__.openAbilitySlots)(setup).special) return [null];
        const specials = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__.abilityPool)((0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__.playerFit)(setup, items), (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__.poolContext)(cleared, p, items, { monsters, dungeon: true, learned: learnedOf(p) ?? [] })).specials;
        return specials.length ? specials : [null];
    });
    if (lists.every((l) => l.length === 1)) return [];
    let ways = [[]];
    for (const list of lists) ways = ways.flatMap((w) => list.filter((h) => !(h && (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__.isAura)(abilityDetailMap[h]) && w.includes(h))).map((h) => [...w, h]));
    return ways.map((way) => {
        const put = players.map((player, i) => ({ player, ability: way[i] })).filter((x) => x.ability);
        return {
            id: `party:auras=${put.map((x) => `${x.player}:${slug(x.ability)}`).join(',')}`, kind: 'auras', groups: put.map((x) => `${x.player}:ability0`), player: players[0], buyers: players, monotone: false,
            desc: put.map((x) => `${x.player} ${slug(x.ability)}`).join(', '), auras: Object.fromEntries(put.map((x) => [x.player, x.ability])), cost: { cost: 0, known: true, path: 'loadout', note: '' },
            ops: put.flatMap((x) => [{ op: 'ability', player: x.player, index: 0, ability: x.ability, level: (0,_levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__.firstLookLevel)(setups.find((s) => s.name === x.player)) }, { op: 'trigger', player: x.player, hrid: x.ability, triggers: (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_2__.loadoutTriggers)(x.ability, inputs)[0].triggers }]),
        };
    });
}

// The search: { auras (null, or { ways, best: { <player>: ability }, skipped }), loadout: { <player>: searchLoadout's answer, `again` with the second pass's } },
// or null on a stop. setups: the party on the search's baseline. apply(setups, ops). raceOn(ops): the core's race with `ops` on top of the baseline, as
// searchLoadout takes it; measureOn(player, ops) and saveOf(player) alike.
async function searchParty({ setups, players, items, monsters, learnedOf, rule, apply, raceOn, measureOn, saveOf, log = () => {}, onPlayer = () => {} }) {
    const out = { auras: null, loadout: {} }, ways = players.length > 1 ? auraCands(setups, players, { items, monsters, learnedOf }) : [];
    let auraOps = [];
    if (ways.length > 1) {
        const res = await raceOn([])(ways, 'loadout auras 1', { keep: 1, maxRuns: rule.maxRuns, unitOf: (c) => c.id, pickOf: (c) => c.id, lookKeep: AURA_KEEP });
        if (!res) return null;
        const best = res.skipped ? null : res.best[0];
        auraOps = best?.ops ?? [];
        out.auras = { ways: ways.length, best: best?.auras ?? null, ...(res.skipped ? { skipped: true } : {}) };
        log(`auras: ${ways.length} ways, ${best ? best.desc : 'none chosen'}`);
    }
    const found = {}, seen = {}, first = {};
    const besides = (p) => [...auraOps, ...players.filter((q) => q !== p).flatMap((q) => found[q] ?? [])];
    for (const pass of [1, 2]) for (const [i, p] of players.entries()) {
        const ops = besides(p), key = JSON.stringify(ops);
        if (pass === 2 && (seen[p] === key || !first[p].rows?.length)) continue; // nothing beside this character changed since its first pass
        seen[p] = key;
        const got = await (0,_loadoutsearch_mjs__WEBPACK_IMPORTED_MODULE_6__.searchLoadout)({ setups: apply(setups, ops), player: p, index: i + 1, items, monsters, dungeon: true, learned: learnedOf(p), rule, race: raceOn(ops), measure: measureOn(p, ops), save: saveOf(p), log,
            ...(pass === 2 ? { again: first[p].rows.slice(0, AGAIN_ROWS), inputs: first[p].inputs } : {}) });
        if (!got) return null;
        const { rows, ...shown } = got;
        if (pass === 1) { first[p] = got; out.loadout[p] = shown; } else if (got.best.length) out.loadout[p] = { ...out.loadout[p], best: got.best, stages: [...out.loadout[p].stages, ...got.stages], again: true };
        found[p] = out.loadout[p].best[0]?.ops ?? [];
        onPlayer(p, out);
    }
    return out;
}

// ---- The final check ----
const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;
const errorOf = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1) / v.length) : 0; };

// One loadout of a character with each of its abilities at the level `to` names: what it costs and whether the player can pay it. kind: how the levels were chosen (optionsOf, stepsOf).
function optionAt(setup, b, kind, to, { owned, listed, buy, affordable }) {
    const put = b.ops.filter((o) => o.op === 'ability' && o.ability), known = (h) => owned[h]?.level ?? 0;
    const ops = b.ops.map((o) => (o.op === 'ability' && o.ability ? { ...o, level: to[o.ability] } : o));
    const loadout = [0, 1, 2, 3, 4].map((i) => { const o = ops.find((x) => x.op === 'ability' && x.index === i); return o ? (o.ability ? { abilityHrid: o.ability, level: o.level } : null) : setup.abilities?.[i] ?? null; });
    const price = (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_3__.booksChange)(setup.abilities, loadout, owned, buy);
    if (!listed && price.known && price.cost > 0 && put.some((o) => !known(o.ability))) price.costBound = 'upper';
    return { id: `${b.id}@${kind}`, loadout: b, kind, ops, price, levels: put.map((o) => ({ index: o.index, ability: o.ability, known: known(o.ability), to: to[o.ability], upTo: to[o.ability], mark: null, knee: null })), usable: price.known && affordable(price) };
}
// What a character can take: its setup as it stands ({ keep }), and each of its best loadouts at the levels it has (an ability it does not know at 1, with its
// first book) and, where one of them is under `level` (the level the search cast every ability at), with the books up to there.
function optionsOf(setup, best, { level, ...rules }) {
    const player = setup.name, out = [{ id: `${player}:keep`, keep: true, ops: [], price: { cost: 0, known: true }, usable: true }];
    for (const b of best) {
        const put = b.ops.filter((o) => o.op === 'ability' && o.ability).map((o) => o.ability);
        const own = Object.fromEntries(put.map((h) => [h, rules.owned[h]?.level || 1])), up = Object.fromEntries(put.map((h) => [h, Math.max(own[h], level)]));
        out.push(optionAt(setup, b, 'own', own, rules));
        if (put.some((h) => up[h] !== own[h])) out.push(optionAt(setup, b, 'books', up, rules));
    }
    return out;
}

// The loadouts to take, as one change of the party. options: { <player>: optionsOf }. run(states [ops], k, h): null on a stop. value(ops, player, k, h): the
// figures by seed of the player's own gain (the goal's rule). settle(ops, k, h): called once the first choice has its runs, before any figure is read (the core
// picks the measure there). start: the choice to begin from. limit(): the payback limit in days, 0 for a goal that has none.
// { choice: { <player>: option }, rows: { <player>: [{ option, gain, se, seeds, hours, status, tied }] } }, or null. gain: against the character's own setup, the others
// at their choice. status: 'in', 'out' (its high end is under 0), 'unsettled', 'noSeller', 'overBudget'. tied: this check cannot tell it from the one chosen.
async function partyCheck({ players, options, run, value, settle = () => {}, limit = () => 0, schedule = PARTY_SCHEDULE, start = null, margin = MARGIN }) {
    const sure = (d) => (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.errorsAt)(margin, d.seeds - 1) * d.se; // the half width of a difference's range
    const choice = start ? { ...start } : Object.fromEntries(players.map((p) => { const list = options[p].filter((o) => o.usable && !o.keep); return [p, list.find((o) => o.loadout === list[0].loadout && o.kind === 'books') ?? list[0] ?? options[p][0]]; }));
    const stateOf = (p, o) => players.flatMap((q) => (q === p ? o.ops : choice[q].ops));
    let rows = {}, settled = false;
    for (let round = 0; round < ROUNDS; round++) {
        const usable = Object.fromEntries(players.map((p) => [p, options[p].filter((o) => o.usable)])), was = { ...choice };
        rows = {};
        // One character after the other, each beside the choices made so far: two loadouts that spoil each other never both go, nor both stay.
        for (const p of players) {
            const at = new Map(), go = async (list, i) => { const { k, h } = schedule[i]; if (!await run(list.map(({ p, o }) => stateOf(p, o)), k, h)) return false; for (const { o } of list) at.set(o, i); return true; };
            if (!await go(usable[p].map((o) => ({ p, o })), 0)) return null;
            if (!settled) { settle(players.flatMap((q) => choice[q].ops), schedule[0].k, schedule[0].h); settled = true; }
            // `a` less `b`, on the seeds of the best precision both have.
            const less = (a, b) => { const { k, h } = schedule[Math.min(at.get(a), at.get(b))], x = value(stateOf(p, a), p, k, h), y = value(stateOf(p, b), p, k, h), d = Object.keys(x).map((s) => x[s] - y[s]); return { gain: mean(d), se: errorOf(d), seeds: d.length, hours: h }; };
            const keep = usable[p][0];
            // From the cheapest up, a loadout takes the place of the one before when it is clearly better and, on a goal with a payback, what it costs more is worth paying.
            const pickOf = () => {
                let best = keep;
                for (const { o } of usable[p].slice(1).map((o) => ({ o, gain: less(o, keep).gain })).sort((a, b) => a.o.price.cost - b.o.price.cost || b.gain - a.gain)) {
                    const d = less(o, best), more = o.price.cost - best.price.cost;
                    if (d.gain > sure(d) && d.gain > 0 && (!limit() || more <= d.gain * limit())) best = o;
                }
                return best;
            };
            let pick = pickOf();
            for (let i = 1; i < schedule.length; i++) {
                const near = usable[p].filter((o) => o !== pick && Math.abs(less(o, pick).gain) <= sure(less(o, pick)) && less(o, pick).se > 0);
                if (!near.length) break;
                if (!await go([...new Set([pick, keep, ...near])].filter((o) => at.get(o) < i).map((o) => ({ p, o })), i)) return null;
                pick = pickOf();
            }
            rows[p] = options[p].filter((o) => !o.keep).map((option) => {
                if (!option.usable) return { option, status: option.price.known ? 'overBudget' : 'noSeller' };
                const d = less(option, keep), v = option === pick ? null : less(option, pick);
                return { option, ...d, status: d.gain > sure(d) && d.gain > 0 ? 'in' : d.gain + sure(d) < 0 ? 'out' : 'unsettled', ...(option === pick ? { chosen: true } : Math.abs(v.gain) <= sure(v) ? { tied: true } : {}) };
            });
            choice[p] = pick;
        }
        if (players.every((p) => was[p] === choice[p])) break;
    }
    return { choice, rows };
}

// The levels in between for the abilities that are new in the chosen loadouts: optionsOf has them at level 1 and at the search's common level only, and the best buy is often neither.
//   with a payback    each new ability's ladder from level 1, as the planet search walks it (books.mjs abilityLadder): a level is bought while it pays back by itself
//   without one       the lowest level of levelSteps that cannot be told from the best of them, one ability after the other, up to the common level
// The party stays at `choice` but for the ability read. uses(ops, player, k, h): that player's casts a day by ability, null when not known. Returns { <player>: option } (kind 'steps') for
// those whose levels are other than the options they have, or null on a stop; the caller lets partyCheck choose between them and those.
async function stepsOf({ players, setups, options, choice, level, rules, run, value, uses, limit, schedule = PARTY_SCHEDULE, margin = MARGIN }) {
    const out = {}, first = schedule[0], last = schedule.at(-1);
    for (const p of players) {
        const now = choice[p], fresh = now.keep ? [] : now.levels.filter((l) => !l.known && level[p] > 1).map((l) => l.ability);
        if (!fresh.length) continue;
        const held = {}; // ability -> the level its gain alone would take it to, where the budget stops it lower
        const setup = setups.find((s) => s.name === p), at = Object.fromEntries(now.levels.map((l) => [l.ability, l.to]));
        const stateOf = (to) => players.flatMap((q) => (q === p ? now.ops.map((o) => (o.op === 'ability' && o.ability ? { ...o, level: to[o.ability] } : o)) : choice[q].ops));
        const less = (a, b, k, h) => { const x = value(a, p, k, h), y = value(b, p, k, h); return Object.fromEntries(Object.keys(x).map((s) => [s, x[s] - y[s]])); };
        if (limit()) {
            for (const h of fresh) at[h] = 1;
            const base = stateOf(at);
            if (!await run([base], first.k, first.h)) return null;
            const casts = uses(base, p, first.k, first.h);
            if (!casts) continue; // (the runs carry no casts a day: no level can be judged by its payback)
            const to = { ...at }, parts = [];
            for (const ability of fresh) {
                const got = await (0,_books_mjs__WEBPACK_IMPORTED_MODULE_4__.abilityLadder)({ ability, from: 1, xp: 0, unit: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_3__.BOOK_OF[ability] ? rules[p].buy(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_3__.BOOK_OF[ability].hrid) : Infinity, perDay: (0,_books_mjs__WEBPACK_IMPORTED_MODULE_4__.perDayOf)(casts, ability), limit: limit(), schedule, margin, measure: async (levels, k, h) => {
                    const up = stateOf({ ...at, [ability]: 1 + levels });
                    return await run([base, up], k, h) ? { samples: less(up, base, k, h), uses: uses(up, p, k, h) } : null;
                } });
                if (!got) return null;
                to[ability] = 1 + got.r.levels;
                parts.push({ from: 1, to: to[ability], perLevel: got.r.perLevel, costAt: (l) => got.changeAt(l).cost });
            }
            // (over the budget together: the levels it pays for, as in the planet search's check)
            const levels = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_5__.levelsWithin)(parts, (ls) => { const o = optionAt(setup, now.loadout, 'steps', { ...to, ...Object.fromEntries(fresh.map((h, i) => [h, ls[i]])) }, rules[p]); return o.usable || !o.price.known; });
            if (levels) fresh.forEach((h, i) => { if (levels[i] < to[h]) { held[h] = to[h]; to[h] = levels[i]; } });
            Object.assign(at, to);
        } else for (const ability of fresh) {
            const steps = levelSteps(level[p]), stateAt = (l) => stateOf({ ...at, [ability]: l });
            if (!await run(steps.map(stateAt), first.k, first.h)) return null;
            const of = (l) => mean(Object.values(value(stateAt(l), p, first.k, first.h))), best = steps.reduce((a, l) => (of(l) > of(a) ? l : a));
            const told = (l, { k, h }) => { const d = Object.values(less(stateAt(best), stateAt(l), k, h)); return mean(d) > (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_7__.errorsAt)(margin, d.length - 1) * errorOf(d); };
            let take = best;
            for (const l of steps.filter((x) => x < best && !told(x, first))) {
                if (!await run([stateAt(l), stateAt(best)], last.k, last.h)) return null; // (a first look may miss a difference: asked again on the longest runs)
                if (!told(l, last)) { take = l; break; }
            }
            at[ability] = take;
        }
        if (!options[p].some((o) => o.loadout === now.loadout && o.levels.every((l) => l.to === at[l.ability]))) {
            out[p] = optionAt(setup, now.loadout, 'steps', at, rules[p]);
            for (const l of out[p].levels) if (held[l.ability]) l.byBudget = held[l.ability];
        }
    }
    return out;
}
// The levels asked about, as the ladder steps: 1, 10 and 20 above it, twice as far each time, and the top.
function levelSteps(top) {
    const up = (0,_ladder_mjs__WEBPACK_IMPORTED_MODULE_5__.firstSteps)(top - 1);
    while (up.length && up.at(-1) * 2 < top - 1) up.push(up.at(-1) * 2);
    return [...new Set([1, ...up.map((x) => 1 + x), top])];
}

// The rows as the result carries them (result.loadout[<player>].final): one per loadout, the chosen kind of levels, else the better one; the best first.
function partyRows(player, rows, { limit = 0 } = {}) {
    const by = new Map();
    for (const r of rows) {
        const id = r.option.loadout.id, was = by.get(id), rank = (x) => (x.chosen ? 2 : x.gain === undefined ? 0 : 1);
        if (!was || rank(r) > rank(was) || (rank(r) === rank(was) && (r.gain ?? 0) > (was.gain ?? 0))) by.set(id, r);
    }
    return [...by.values()].map((r) => {
        const { option: o } = r, b = o.loadout, books = [...(o.price.note ?? '').matchAll(/(\d+) x /g)].reduce((a, m) => a + Number(m[1]), 0);
        return { player, id: b.id, special: b.special, abilities: b.abilities, triggers: b.triggers, status: r.status, party: true, ...(r.chosen ? { chosen: true } : {}), ...(r.tied ? { tied: true } : {}), levels: o.levels, ops: o.ops,
            ...(o.price.known ? { books, cost: o.price.cost, note: o.price.note, ...(o.price.costBound ? { costBound: o.price.costBound } : {}) } : {}),
            ...(r.gain === undefined ? {} : { gain: r.gain, gainSe: r.se, seeds: r.seeds, hours: r.hours, payback: limit && r.gain > 0 ? Math.max(o.price.cost, 0) / r.gain : null }) };
    }).sort((a, b) => Number(!!b.chosen) - Number(!!a.chosen) || (b.gain ?? -Infinity) - (a.gain ?? -Infinity));
}


/***/ }),

/***/ "./tools/whatif/loadoutsearch.mjs":
/*!****************************************!*\
  !*** ./tools/whatif/loadoutsearch.mjs ***!
  \****************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   KEEP: () => (/* binding */ KEEP),
/* harmony export */   MAX_RUNS: () => (/* binding */ MAX_RUNS),
/* harmony export */   MEASURE: () => (/* binding */ MEASURE),
/* harmony export */   TANK_ALONE_TWO_PASSES: () => (/* binding */ TANK_ALONE_TWO_PASSES),
/* harmony export */   TANK_SETS: () => (/* binding */ TANK_SETS),
/* harmony export */   searchLoadout: () => (/* binding */ searchLoadout)
/* harmony export */ });
/* harmony import */ var _stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./stylefit.mjs */ "./tools/whatif/stylefit.mjs");
/* harmony import */ var _levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./levers/loadout.mjs */ "./tools/whatif/levers/loadout.mjs");
/* harmony import */ var _triggers_mjs__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./triggers.mjs */ "./tools/whatif/triggers.mjs");
// The ability loadout search of one character, the rest of the party held (docs/codebase/whatif-loadout.md, "The search"): which whole loadouts are raced, in
// which stages, and what goes from one stage to the next. The race itself is core.mjs race() with `several` (rounds.mjs severalEnd): this file runs nothing
// itself, it gets race() and the measuring run from the core.
//
// Stages, each a race that ends when `keep` loadouts or fewer stand or each one standing has `maxRuns` runs, its `keep` best going on:
//   sets      every set with every special, in one order, every ability at one common level
//   specials  a tank only: its first stage has every set with one special, and its `tankSets` best sets race here with every special
//   orders    the survivors in every order the rules allow
// Skip leaves a stage out: what stood before it goes on (nothing, for the first). Accept takes the best as they stand.




const KEEP = 10, MAX_RUNS = 4, TANK_SETS = 20;
const TANK_ALONE_TWO_PASSES = true; // a tank playing alone gets the two passes of a tank in a party (sets, then specials); false: the full count in one stage
const MEASURE = { seeds: [1], hours: 20 }; // the runs that measure an ability's mean hit or heal: the value they feed is a trigger's threshold, so a few % is enough

const setOf = (c) => [...c.abilities].sort().join(), loadoutOf = (c) => `${c.special}|${setOf(c)}`;

// Resolves with result.loadout[player], or null when a stop ended a race. `race(cands, stage, several)`: core.mjs race(); `measure({ ability, ops })`: the
// ability's mean hit and heal; `save(stage, rows, { kept, of })`: every loadout a stage tried, and how many go on; it may answer a promise (the page's store).
async function searchLoadout({ setups, player, index, items, monsters, dungeon = false, learned, rule, race, measure, save = () => {}, log = () => {}, again = null, inputs: known = null }) {
    const setup = setups.find((s) => s.name === player), fit = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__.playerFit)(setup, items);
    const pool = (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__.abilityPool)(fit, (0,_stylefit_mjs__WEBPACK_IMPORTED_MODULE_0__.poolContext)(setups, player, items, { monsters, dungeon, learned: learned ?? [] })), all = (0,_levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__.loadoutsOf)(setup, pool), level = (0,_levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__.firstLookLevel)(setup);
    const out = { role: fit.role, level, loadouts: all.length, noLearnedList: !learned, stages: [], best: [] };
    if (!all.length) return out;
    const measured = {};
    if (!known) for (const run of (0,_levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__.measureRuns)(setup, pool, level)) measured[run.ability] = await measure(run);
    const inputs = known ?? { enemyHp: (0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_2__.meanEnemyHp)(monsters), measured, partySize: setups.length, ...((0,_triggers_mjs__WEBPACK_IMPORTED_MODULE_2__.zoneCharges)(monsters) ? { charging: true } : {}), ...(dungeon ? { dungeon: true } : {}) };
    out.inputs = inputs;
    const candsOf = (list) => (0,_levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__.loadoutCands)(setup, list, { level, inputs });

    const tried = []; // (a dungeon) every row, the last stage's first, the best of a stage first: what the second pass of loadoutparty.mjs takes up
    // One stage: the best of `cands`, or `before` when it was skipped; null on a stop.
    async function stage(name, cands, before, { keep, unitOf, pickOf }) {
        const label = `loadout ${name} ${index}`, res = await race(cands, label, { keep, maxRuns: rule.maxRuns, unitOf, pickOf });
        if (!res) return null;
        const best = res.skipped ? before : res.best;
        if (dungeon && !again) tried.unshift(...[...cands].sort((a, b) => (b.lookFigure ?? -Infinity) - (a.lookFigure ?? -Infinity)));
        out.stages.push({ stage: name, rows: cands.length, loadouts: new Set(cands.map(unitOf)).size, out: cands.filter((c) => c.out).length, runs: cands.reduce((a, c) => a + (c.k || 0), 0), kept: best.length, ...(res.skipped ? { skipped: true } : {}) });
        await save(label, cands.map((c) => ({ id: c.id, runs: c.k || 0, net: c.est?.net ?? c.est?.gain ?? null, se: c.est?.netSe ?? c.est?.se ?? null, ...(c.out ? { beatenBy: c.beatenBy?.[0]?.id ?? null } : {}) })), { kept: best.length, of: out.stages.at(-1).loadouts });
        log(`${player} loadout ${name}: ${cands.length} rows, ${best.length} go on`);
        return best;
    }

    const special = setup.abilities?.[0]?.abilityHrid, first = pool.specials.includes(special) ? special : pool.specials[0];
    // In a dungeon every character takes the two passes: which special it brings was chosen with the party's auras, and its best sets try the others.
    const twoPasses = (dungeon || (fit.role === 'tank' && (setups.length > 1 || TANK_ALONE_TWO_PASSES))) && new Set(all.map((l) => l.special)).size > 1;
    let best;
    if (again) {
        best = await stage('again', candsOf(again), [], { keep: rule.keep, unitOf: loadoutOf, pickOf: loadoutOf });
        if (!best) return null;
        out.best = best.map((c) => ({ id: c.id, special: c.special, abilities: c.abilities, triggers: c.triggers, ops: c.ops }));
        return out;
    }
    if (twoPasses) {
        const sets = await stage('sets', candsOf(all.filter((l) => l.special === first)), [], { keep: rule.tankSets, unitOf: setOf, pickOf: setOf });
        if (!sets) return null;
        const go = new Set(sets.map(setOf));
        best = sets.slice(0, rule.keep);
        if (go.size) best = await stage('specials', candsOf(all.filter((l) => go.has(setOf(l)))), best, { keep: rule.keep, unitOf: loadoutOf, pickOf: loadoutOf });
    } else best = await stage('sets', candsOf(all), [], { keep: rule.keep, unitOf: loadoutOf, pickOf: loadoutOf });
    if (!best) return null;
    // Every order of each survivor, its first one among them (its runs are in the store), with the triggers it won with. Each row counts as one for the
    // stage's end; of one loadout only its best order goes on.
    const orders = best.flatMap((c) => candsOf((0,_levers_loadout_mjs__WEBPACK_IMPORTED_MODULE_1__.allowedOrders)(c.abilities, pool).map((abilities) => ({ special: c.special, abilities, triggers: c.triggers }))));
    if (orders.length > best.length) best = await stage('orders', orders, best, { keep: rule.keep, unitOf: (c) => c.id, pickOf: loadoutOf });
    if (!best) return null;
    out.best = best.map((c) => ({ id: c.id, special: c.special, abilities: c.abilities, triggers: c.triggers, ops: c.ops }));
    if (dungeon) out.rows = [...new Map([...best, ...tried].map((c) => [c.id, { special: c.special, abilities: c.abilities, triggers: c.triggers }])).values()];
    return out;
}


/***/ }),

/***/ "./tools/whatif/moopass.mjs":
/*!**********************************!*\
  !*** ./tools/whatif/moopass.mjs ***!
  \**********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MOOPASS: () => (/* binding */ MOOPASS),
/* harmony export */   mooChange: () => (/* binding */ mooChange),
/* harmony export */   mooOffer: () => (/* binding */ mooOffer),
/* harmony export */   mooRow: () => (/* binding */ mooRow)
/* harmony export */ });
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/whatif/payback.mjs */ "./src/whatif/payback.mjs");
// A week of MooPass as a change of the what-if search, judged by the break-even rule as a charm is (payback.mjs; docs/codebase/payback.md). Pure: the charms stage
// (charms.mjs) measures what a level of each skill is worth, and the core hands over the price and the fight.
//
// The game's text: "+5% XP buff (limited to Standard character)". It gives no Coin on any day by itself. For a week every trained skill gets a little more XP; the XP
// stays afterwards, so each later level comes a little sooner, and that is all it earns.
// - The buff adds 0.05 to the same factor as every other wisdom bonus (simResult.js addExperienceGain: 1 + combatExperience), so with other bonuses the XP rises by less than 5 %.
// - Skills only: the engine gives ability XP by casts, with no wisdom in it, and the game's text does not say that the buff covers it.
// - The XP ahead is worth hours, not days, of training: far less than a level. So the clocks are read to the moment of each level (payback.mjs `extra`), not once a day.



const MOOPASS = { days: 7, bags: 25, bag: '/items/bag_of_10_cowbells', xp: 0.05 };

// What a week costs (the bags are bought at the market's ask, whatever a loose Cowbell counts for) and why it is not offered, if so: { cost, why }.
// mode: the character's game mode when the setup or the export says it ('standard', 'ironcow', 'legacy_ironcow'), else nothing: then it is offered, and the row says who the buff is for.
function mooOffer({ mode, ask, affordable }) {
    const cost = ask > 0 && Number.isFinite(ask) ? MOOPASS.bags * ask : null;
    return { cost, why: mode && mode !== 'standard' ? 'notStandard' : cost === null ? 'noSeller' : !affordable(cost) ? 'overBudget' : null };
}

// The change as payback() takes it. rates: XP an hour by skill under the charm worn then; xp: the XP each skill has now; gains: { <skill>: { perLevel, knee } };
// wisdom: the sum of the XP bonuses the player fights with (engine-pure.mjs wisdomOf).
const mooChange = ({ cost, rates, xp, gains, wisdom }) => ({
    cost, gain: 0,
    leads: Object.keys(gains).map((s) => { const without = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.skillClock)(xp[s], rates[s] ?? 0); return { skill: s, gainPerLevel: gains[s].perLevel, knee: gains[s].knee, with: { ...without, extra: { perDay: without.perDay * MOOPASS.xp / (1 + wisdom), days: MOOPASS.days } }, without }; }),
});

// The row, and its check for confirmCharm (charms.mjs). `level`: the level of each skill today. payback null: it does not pay back inside `limit`.
function mooRow({ player, cost, rates, xp, gains, wisdom, limit, level, levelStart, all }) {
    const change = mooChange({ cost, rates, xp, gains, wisdom }), skills = Object.keys(gains), opts = { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: limit }, ends = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.leadDays)(change, opts);
    const sumAt = (days) => days.reduce((a, d, i) => a + change.leads[i].gainPerLevel * d, 0), sum = sumAt(ends.at(-1)?.levelDays ?? []);
    const row = {
        kind: 'moopass', player, slot: 'moopass', desc: `${player} MooPass ${MOOPASS.days} days`, cost, path: 'market', note: '', limit, sum, net: sum - cost, payback: (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.breakEven)(change, opts), levelStart, ops: [], gain: 0, gainSe: 0, seeds: Math.max(0, ...skills.map((s) => gains[s].seeds)),
        skills: change.leads.map(({ skill, with: w }) => {
            const at = w.xp + w.perDay * MOOPASS.days, lv = (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.levelAt)(at, _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP), more = w.extra.perDay * MOOPASS.days; // the XP ahead after the week, as a part of the level it then is at
            return { skill, perLevel: gains[skill].perLevel, low: gains[skill].low, high: gains[skill].high, mark: gains[skill].mark, ahead: lv < _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL ? more / (_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP[lv] - _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP[lv - 1]) : 0, xp: more, perHour: rates[skill] ?? 0 };
        }).filter((s) => s.xp > 0),
    };
    // On fresh seeds: every level the player gains comes sooner by the same hours, so what the week has earned by a day is the gain of all the levels gained by then, times those
    // hours. That gain is one state (the levels of that day against today's), steps and all. `line`: what the gains per level say it has earned by a day; `scale`: from the state to it.
    const levelsOn = (day) => Object.fromEntries(all.map((s) => [s, Math.min(_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.MAX_LEVEL, (0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.levelOn)((0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.skillClock)(xp[s], rates[s] ?? 0), day, _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP))]));
    const line = (day) => sumAt((0,_src_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_1__.leadDays)(change, { table: _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.XP, maxDays: day }).at(-1)?.levelDays ?? []);
    const grown = (day) => { const on = levelsOn(day); return skills.reduce((a, s) => a + gains[s].perLevel * (Math.min(on[s], gains[s].knee ?? Infinity) - Math.min(level[s], gains[s].knee ?? Infinity)), 0); };
    const check = {
        cost, payback: row.payback, summed: true, line,
        states: (day) => { const on = levelsOn(day); return [all.filter((s) => on[s] !== level[s]).map((s) => ({ op: 'level', player, skill: s, delta: on[s] - level[s] })), []]; },
        scale: (day) => { const g = grown(day); return g > 0 ? line(day) / g : 0; },
    };
    return { row, check };
}


/***/ }),

/***/ "./tools/whatif/nearpick.mjs":
/*!***********************************!*\
  !*** ./tools/whatif/nearpick.mjs ***!
  \***********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   nearPickOf: () => (/* binding */ nearPickOf),
/* harmony export */   reachesLimit: () => (/* binding */ reachesLimit)
/* harmony export */ });
/* harmony import */ var _sure_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./sure.mjs */ "./tools/whatif/sure.mjs");


// The one more check at the limit (docs/codebase/whatif-runner.md, the run limit): a race that ends with nothing standing, only changes stopped at the run limit
// (rounds.mjs stopNear, `out` 'near'), gives the best of them, by the search's own order `rank`, to the check on fresh runs every pick passes. null when a change still
// stands (in the running or set aside), or when none stopped that way.
function nearPickOf(cands, rank) {
    const left = cands.filter((c) => !c.refuted && !c.timeOnly);
    if (left.some((c) => !c.out)) return null;
    return left.filter((c) => c.out === 'near' && c.est).sort(rank)[0] ?? null;
}

// Whether its fresh reading still reaches the smallest gain worth showing (sure.mjs: "too small to matter" is a whole range under the floor). The search could not
// tell which side of that limit the change is on; when the fresh runs say it is under it, a gain above 0 is not enough.
const reachesLimit = (fresh, { z, goal }) => { const { high, floor } = (0,_sure_mjs__WEBPACK_IMPORTED_MODULE_0__.rangeOf)(fresh, { z, goal }); return high >= floor; };


/***/ }),

/***/ "./tools/whatif/oneperslot.mjs":
/*!*************************************!*\
  !*** ./tools/whatif/oneperslot.mjs ***!
  \*************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   addUp: () => (/* binding */ addUp),
/* harmony export */   resultRows: () => (/* binding */ resultRows),
/* harmony export */   rowOps: () => (/* binding */ rowOps),
/* harmony export */   rowsOf: () => (/* binding */ rowsOf)
/* harmony export */ });
/* harmony import */ var _levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./levers/houses.mjs */ "./tools/whatif/levers/houses.mjs");
/* harmony import */ var _levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./levers/shrines.mjs */ "./tools/whatif/levers/shrines.mjs");
// One row per equipment slot, house room and guild shrine (docs/codebase/whatif-runner.md, "One row per slot"): the search picks step by step, and what its
// result shows and applies is one purchase per place. A later pick on a place already changed joins the earlier row: that row goes from what the player owns
// (the item, the room's or the shrine's level) to the last pick, priced once, in the earlier row's place. Any player, any place, any number of times.
// A change of several shrines at once stays one change: one that shares a shrine with an earlier row joins it, so each shrine stands in one row.
// Any other change (an ability, a trigger) keeps its own row (its cost is already only what it adds). Pure functions: core.mjs hands
// the steps as taken, the setups and the readings, and measures again the rows whose setup underneath changed (needsReading).



// What an op changes, for the kinds that join: an equipment slot, a room, a shrine's buff. A change with any other op has none and keeps its own row.
const PLACE = { enhance: 'slot', equip: 'slot', unequip: 'slot', house: 'room', shrine: 'buff' };
const placesOf = (ops) => (ops?.length && ops.every((o) => PLACE[o.op]) ? [...new Set(ops.map((o) => o[PLACE[o.op]]))] : []);
const isRoom = (place) => place.startsWith('/house_rooms/'), isBuff = (place) => place.startsWith('/guild_buffs/');
const short = (h) => h.split('/').pop();
const itemAt = (setups, p, slot) => { const e = setups.find((s) => s.name === p)?.player.equipment.find((x) => x.itemLocationHrid === '/item_locations/' + slot); return e ? { item: e.itemHrid, level: e.enhancementLevel ?? 0 } : null; };
const standsAt = (setups, p, place) => {
    if (!isRoom(place) && !isBuff(place)) return itemAt(setups, p, place);
    const s = setups.find((x) => x.name === p);
    return { item: place, level: isRoom(place) ? (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.roomLevel)(s, place) : (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_1__.buffLevel)(s, place) };
};
const same = (a, b) => (a?.item ?? null) === (b?.item ?? null) && (a?.level ?? null) === (b?.level ?? null);

// The room or the shrines `places` of player `p` raised from the level owned to the level picked last, as one change. `picks`: the changes it stands for.
// Each was priced for the levels it adds, so their costs add up to every level paid once.
function raisedOf(p, places, from, to, picks) {
    const at = places.map((place) => ({ place, from: standsAt(from, p, place).level, to: standsAt(to, p, place).level }));
    const change = isRoom(places[0]) ? (0,_levers_houses_mjs__WEBPACK_IMPORTED_MODULE_0__.roomChange)(p, places[0], at[0].from, at[0].to)
        : (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_1__.shrineChange)(p, at.map((x) => ({ buff: x.place, from: x.from, to: x.to })).sort((a, b) => _levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_1__.COMBAT_BUFFS.indexOf(a.buff) - _levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_1__.COMBAT_BUFFS.indexOf(b.buff)));
    const last = picks.at(-1), splits = picks.map((c) => c.shrineSplit).filter(Boolean), sum = (k) => picks.reduce((a, c) => a + c[k], 0);
    return [{ player: p, kind: last.kind, ...change, cost: sum('cost'), spend: sum('spend'), costPath: last.costPath, note: last.note, ...(splits.length ? { shrineSplit: (0,_levers_shrines_mjs__WEBPACK_IMPORTED_MODULE_1__.sumSplits)(splits) } : {}) }];
}

// The slots `slots` of player `p` taken from the item owned (`from`) to the item picked last (`to`), as changes of the result: one per slot that ends with
// another item, each { player, slot, kind, desc, ops, cost, spend, costPath, note }. A slot that is only emptied (a two-hand weapon's hands) goes with the first of the others.
function changesOf(p, slots, from, to, purchases, kind) {
    const out = [], emptied = [];
    for (const slot of slots) {
        const a = itemAt(from, p, slot), b = itemAt(to, p, slot);
        if (same(a, b)) continue;
        if (!b) { emptied.push({ op: 'unequip', player: p, slot }); continue; }
        const level = a && a.item === b.item, bought = purchases[`${p}:${slot}`], cost = bought?.cost ?? 0;
        out.push({
            player: p, slot, kind: bought ? 'equip' : kind, id: `${p}:${slot}=${bought ? '' : 'own:'}${short(b.item)}+${b.level}`,
            desc: `${p} ${slot} ${a ? `${short(a.item)} +${a.level}` : 'empty'} -> ${level ? '' : (bought ? '' : 'owned ') + short(b.item) + ' '}+${b.level}`,
            ops: [level ? { op: 'enhance', player: p, slot, delta: b.level - a.level } : { op: 'equip', player: p, slot, item: b.item, level: b.level }],
            cost, spend: Math.max(cost, 0), costPath: bought ? bought.path ?? '' : 'owned', note: bought?.note ?? '',
        });
    }
    if (emptied.length && out.length) out[0].ops = [...emptied, ...out[0].ops];
    return out;
}

// The steps as taken -> the rows. `log`: one entry per step, { ops, purchases (after the step, prices.mjs bookPurchases), members: [{ ops, player, kind, desc,
// id, cost, spend, costPath, note, reading }] }, where `reading` is the member's own gain on top of what stood under it. Returns, in order,
// { step (the row's own step, 0 the first), steps (every step it stands for), merged, parts: [{ changes, readings, player }] }.
function rowsOf(log, setups0, applyOps) {
    let rows = [], before = setups0;
    for (const [i, entry] of log.entries()) {
        const after = applyOps(before, entry.ops), row = { step: i, steps: [i], merged: false, parts: [] };
        for (const m of entry.members) {
            const slots = placesOf(m.ops).filter((s) => !same(standsAt(before, m.player, s), standsAt(after, m.player, s)));
            const part = { player: m.player, slots, changes: [m], readings: [m.reading] };
            const over = [...rows, row].flatMap((r) => r.parts.filter((x) => x.player === m.player && x.slots.some((s) => slots.includes(s))).map((x) => ({ r, x })));
            if (!over.length) { row.parts.push(part); continue; }
            const all = [...new Set([...over.flatMap(({ x }) => x.slots), ...slots])], [{ r: first, x: place }] = over;
            const changes = isRoom(all[0]) || isBuff(all[0]) ? raisedOf(m.player, all, setups0, after, [...over.flatMap(({ x }) => x.changes), m]) : changesOf(m.player, all, setups0, after, entry.purchases, m.kind);
            const joined = { player: m.player, slots: all, changes, readings: [...over.flatMap(({ x }) => x.readings), m.reading] };
            for (const { r, x } of over) { if (x !== place) r.parts = r.parts.filter((y) => y !== x); r.merged = true; }
            first.parts = joined.changes.length ? first.parts.map((x) => (x === place ? joined : x)) : first.parts.filter((x) => x !== place);
            first.steps = [...new Set([...over.flatMap(({ r }) => r.steps), ...first.steps, i])].sort((a, b) => a - b);
        }
        rows = [...rows, row].filter((r) => r.parts.length);
        before = after;
    }
    return rows;
}

const rowOps = (row) => row.parts.flatMap((p) => p.changes.flatMap((c) => c.ops));

// Readings added up: what a row is shown with until it is measured again (each was measured on top of the ones before it), its error the root of the sum of the squares.
function addUp(readings) {
    const list = readings.filter(Boolean), sum = (k) => list.reduce((a, r) => a + (r[k] ?? 0), 0), root = (k) => Math.sqrt(list.reduce((a, r) => a + (r[k] ?? 0) ** 2, 0));
    const net = list.length > 0 && list.every((r) => Number.isFinite(r.buyerNet));
    const fewest = (k) => { const all = list.map((r) => r[k]); return all.length && all.every(Number.isFinite) ? Math.min(...all) : undefined; }; // (the range of a sum: at the fewest runs of its parts)
    return { gain: sum('gain'), se: root('se'), df: fewest('df'), ...(net ? { buyerNet: sum('buyerNet'), buyerNetSe: root('buyerNetSe'), buyerNetDf: fewest('buyerNetDf') } : {}) };
}

// The rows as the result carries them (result.steps). `steps`: the steps as taken; `n`: the party's size; `paybackDays(cost, net)`; `readingOf(index)`: a
// row's new reading (freshRead's shape, `buyers` with several buyers, `marginals` one per change), null until it is measured; `stale(index)`: the setup under the row is not the one it
// was measured on, or the row is another change now. A row that is neither is its step as it was, with the running cost of the rows.
function resultRows(rows, steps, { n, paybackDays, readingOf, stale, zero }) {
    let spent = { ...zero };
    return rows.map((row, i) => {
        const was = steps[row.step], changes = row.parts.flatMap((p) => p.changes);
        for (const c of changes) spent = { ...spent, [c.player]: (spent[c.player] ?? 0) + c.spend };
        const running = { runningCost: Object.values(spent).reduce((a, x) => a + x, 0), runningSpend: { ...spent } };
        if (!stale(i)) return { ...was, ...running };
        const fresh = readingOf(i), f = fresh ?? addUp(row.parts.flatMap((p) => p.readings)), cost = changes.reduce((a, c) => a + c.cost, 0), players = [...new Set(changes.map((c) => c.player))];
        const figures = { gain: f.gain, se: f.se, df: f.df, gainPerUser: f.gain / n, sePerUser: f.se / n, ...(f.buyerNet !== undefined ? { buyerNet: f.buyerNet, buyerNetSe: f.buyerNetSe, buyerNetDf: f.buyerNetDf } : {}) };
        const marks = { ...(row.merged ? { mergedFrom: row.steps.map((s) => s + 1) } : {}), ...(fresh ? { fresh, accepted: fresh.accepted } : { accepted: true, pending: true }), ...(row.steps.some((s) => steps[s].acceptedAsIs) ? { acceptedAsIs: true } : {}), ...((close) => (close.length ? { closeTo: close } : {}))([...new Set(row.steps.flatMap((s) => steps[s].closeTo ?? []))]) };
        const payback = f.buyerNet !== undefined ? paybackDays(cost, f.buyerNet) : null;
        if (changes.length === 1) {
            // The buyer's split of a single row (core.mjs row): the party's loot per player, and what the change does to the buyer's own supplies.
            const c = changes[0], split = f.buyerNet !== undefined ? { sharedGainPerUser: f.gain / n, sharedSePerUser: f.se / n, ownSuppliesPerDay: f.gain / n - f.buyerNet, paybackOwn: payback } : {};
            return { ...split, id: c.id, player: c.player, kind: c.kind, owner: c.owner, ops: c.ops, desc: c.desc, ...figures, cost, costPath: c.costPath, note: c.note, ...(c.costBound ? { costBound: c.costBound } : {}), ...(c.shrineSplit ? { shrineSplit: c.shrineSplit } : {}), payback, ...marks, ...running };
        }
        // Several changes: a set accepted together, each buyer's own net and payback, the row showing the longest (core.mjs takeStep).
        const by = (p) => fresh?.buyers?.[p] ?? addUp(row.parts.filter((x) => x.player === p).flatMap((x) => x.readings));
        const buyers = f.buyerNet === undefined ? null : Object.fromEntries(players.map((p) => { const b = by(p), own = changes.filter((c) => c.player === p).reduce((a, c) => a + c.spend, 0); return [p, { buyerNet: b.buyerNet, buyerNetSe: b.buyerNetSe, buyerNetDf: b.buyerNetDf, cost: own, payback: own > 0 && b.buyerNet > 0 ? paybackDays(own, b.buyerNet) : null }]; }));
        const binding = buyers && Object.entries(buyers).reduce((a, e) => (!a || (e[1].payback ?? -1) > (a[1].payback ?? -1) ? e : a), null);
        const mark = (r) => (r ? { gainPerUser: r.gain / n, sePerUser: r.se / n, df: r.df, ...(r.buyerNet !== undefined ? { buyerNet: r.buyerNet, buyerNetSe: r.buyerNetSe, buyerNetDf: r.buyerNetDf } : {}), seeds: r.seeds } : null);
        return { id: changes.map((c) => c.id).sort().join(' + '), player: players.length === 1 ? players[0] : null, players, ops: changes.flatMap((c) => c.ops), desc: changes.map((c) => c.desc).join(' + '), ...figures, cost,
            ...(binding ? { buyerNet: binding[1].buyerNet, buyerNetSe: binding[1].buyerNetSe, buyerNetDf: binding[1].buyerNetDf, payer: binding[0], buyers } : {}), payback: binding ? binding[1].payback : null, kind: 'set', costPath: changes.map((c) => c.costPath).filter(Boolean).join(' + '), note: '',
            members: changes.map((c, j) => ({ id: c.id, desc: c.desc, player: c.player, cost: c.cost, kind: c.kind, costPath: c.costPath, note: c.note, marginal: mark(fresh?.marginals?.[j]) })), ...marks, ...running };
    });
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
// With plan.loadouts (how many characters have their ability loadout searched) each one has its rows after the foods and drinks: 'loadout-sets', then
// 'loadout-specials' (a tank only, so it is there once it runs), 'loadout-orders'; after every character's, with plan.loadoutFinal (the profit goal), 'loadout-final' of each (its best
// ones at the character's real levels, with books): the order core.mjs runs them in; index = the character's place among them, from 1.
// With plan.charms (the charms stage runs) its row 'charms' follows them, before the screen.
// A row whose winner is under its pick check carries checking, checkWhat ({ player, desc }), checkWho (foods and drinks: { index, of }), checkDone / checkPlanned;
// a row whose winner a check left out carries failed ([{ stage, player, desc, seeds, gainPerUser, sePerUser, buyerNet?, buyerNetSe? }], in order); a race row carries
// candidates (all of the stage's candidates, the bar's total), back (progress.stageBack: the changes a winner left out by its check brought back into the race), lastLook (progress.stageLastLook: the far jumps of houses and shrines this stage measured once more before the search ends; 0 = none) and, while a resumed round runs, kept ({ kept, total }: its runs the record held).
// The 'base' row (stage 'base') is there only once it runs: a search whose first race picked nothing measures the setup as it is on longer runs.
// A part: { kind: 'foods'|'drinks'|'screen'|'halving'|'charms'|'steps'|'step'|'moreSteps'|'base'|'confirmation', index, state: 'waiting'|'running'|
// 'done'|'skipped' (the part never started and will not: the search is finished, or has gone past it), runsPlanned, runsDone, runsUpTo (waiting halving), candidatesLeft, etaSeconds, maxSteps ('steps'),
// stepsLeft ('moreSteps'), and on a part of a race stage: round, phase ('search', the one phase of a round), contending, paused, dropped, simHours
// (the stage's counters: runs and simHours are cumulative over the stage, dropped never falls; contending and paused are the last finished
// round's and may rise and fall, so the window shows them as numbers). A part with a round has no bar: a race stage has no known total. }. A stop leaves the running part running: the rows stay as they were.

function createParts(plan) {
    const { stages, keep = [], maxSteps, kinds = [], loadouts = 0, loadoutPlayers = [], loadoutFinal = false, loadoutParty = false, charms = false, had = () => ({ runs: 0, hours: 0 }) } = plan; const noFinals = new Set(); // had(stage): the runs a stage has made (stageruns.mjs), those from before a stop too; // loadoutParty: a dungeon (loadoutparty.mjs), whose auras come first and whose second pass and final check are of the whole party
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
        let m = /^loadout (auras|sets|specials|orders|again|party|final) (\d+)$/.exec(stage);
        if (m) return { kind: 'loadout-' + m[1], index: Number(m[2]) };
        m = /^halving (\d+)$/.exec(stage);
        if (m) return { kind: 'halving', index: Number(m[1]) };
        m = /^greedy step (\d+)$/.exec(stage);
        if (m) return { kind: 'step', index: Number(m[1]) };
        if (stage === 'confirmation' || stage === 'base' || stage === 'charms') return { kind: stage, index: 0 };
        return null;
    };
    // A bar never goes back: the highest part of `full` it has shown.
    const highest = (was, done, all, full) => Math.max(was ?? 0, all > 0 ? Math.min(full, (full * done) / all) : 0);
    // The search's name of a row's stage (parse's inverse).
    const stageOf = (kind, index) => (kind === 'step' ? `greedy step ${index}` : kind === 'halving' ? `halving ${index}` : kind.startsWith('loadout-') ? `${kind.replace('-', ' ')} ${index}` : kind);
    // A row that waits in a resumed search, its stage run before the stop: the runs it had stay on it until the replay is there.
    const hadBefore = (kind, index) => { const n = had(stageOf(kind, index)); return n.runs > 0 ? { runs: n.runs, simHours: n.hours } : {}; };
    const sameRow = (r, k) => r.kind === k.kind && r.index === k.index;
    return {
        setCandidates(n) { plan.candidates = n; },
        // The character at place i has no loadout to check at the real levels (its stage was skipped): it has no such row.
        noFinal(i) { noFinals.add(i); },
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
                const round = progress.round === undefined ? null : progress.round + (progress.roundsBefore ?? 0); // the stage's rounds, counted on over its races
                row.runsPlanned = progress.runsPlanned ?? 0;
                row.runsDone = progress.runsDone ?? 0;
                row.candidatesLeft = progress.candidatesLeft ?? null;
                row.etaSeconds = progress.etaSeconds ?? null;
                // The bar of a part never goes back: a part that runs several batches (each batch restarts its own counts) or whose planned runs grow
                // keeps the highest fraction it has shown (`fill`, 0 to 1); the panel draws the bar from it.
                row.fill = highest(row.fill, row.runsDone, row.runsPlanned, 1);
                // The round being run, its phase ('search') and the stage's own totals (see race() in core.mjs): carried only
                // when the stage reports a round, so a part of an older run keeps its shape.
                // The runs of the round the record kept from before a stop (core.mjs ensure: progress.runsKept names its stage and round): on that row while that round runs.
                const rk = progress.runsKept;
                if (rk && parse(rk.stage) && sameRow(row, parse(rk.stage)) && (rk.round ?? null) === (progress.round ?? null)) row.kept = { kept: rk.kept, total: rk.total };
                else if (row.kept && round !== row.keptRound) delete row.kept;
                if (row.kept) row.keptRound = round;
                // The percent bar of a race row (`ruledPct`): its changes ruled out or about at the limit; one that comes back leaves the counts, not the bar.
                if (progress.round !== undefined) row.ruledPct = highest(row.ruledPct, (progress.stageDropped ?? 0) + (progress.stageNear ?? 0), progress.stageCandidates, 100);
                if (progress.round !== undefined) Object.assign(row, { round, phase: progress.phase, candidates: progress.stageCandidates ?? null, contending: progress.stageContending, paused: progress.stagePaused, dropped: progress.stageDropped, near: progress.stageNear ?? 0, back: progress.stageBack ?? 0, lastLook: Math.max(row.lastLook ?? 0, progress.stageLastLook ?? 0), acceptable: progress.stageAcceptable ?? 0, separate: progress.stageSeparate ?? null, runs: progress.stageRuns, simHours: progress.stageSimHours });
            }
            // The race row the search is still on after its race ended (`toCheck`): its winner's check is not over, and one that fails takes the race up again. Not when the race left nothing to check (stageToCheck false; an older record does not say).
            const on = chk ?? key;
            if (on || progress.stage === 'done') for (const r of rows) { if (on && r.state === 'done' && r.round !== undefined && sameRow(r, on) && (chk || progress.stageToCheck !== false)) r.toCheck = true; else delete r.toCheck; }
            // 'stopped', 'probe' and 'start' change no row.
            for (const r of rows) if (r.state === 'done') { r.runsDone = r.runsPlanned; r.etaSeconds = 0; }
            const out = [];
            for (const kind of kinds) {
                const r = rows.find((x) => x.kind === kind);
                out.push(r ? { ...r } : { kind, index: 0, state: 'waiting', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null, ...hadBefore(kind, 0) });
            }
            const every = Array.from({ length: loadouts }, (_, i) => i + 1), own = every.flatMap((i) => ['loadout-sets', 'loadout-specials', 'loadout-orders'].map((kind) => [kind, i]));
            const loadoutRows = loadoutParty && loadouts ? [...(loadouts > 1 ? [['loadout-auras', 1]] : []), ...own, ...every.map((i) => ['loadout-again', i]), ['loadout-party', 1]] : [...own, ...(loadoutFinal ? every.filter((i) => !noFinals.has(i)).map((i) => ['loadout-final', i]) : [])];
            for (const [kind, i] of loadoutRows) {
                const r = rows.find((x) => x.kind === kind && x.index === i);
                // player: whose it is; goOn, of (progress.loadoutKept, by stage): how many of its loadouts went on to the next, of how many.
                const kept = progress.loadoutKept?.[`${kind.replace('-', ' ')} ${i}`], who = { ...(loadoutPlayers[i - 1] && kind !== 'loadout-auras' && kind !== 'loadout-party' ? { player: loadoutPlayers[i - 1] } : {}), ...(loadoutParty ? { party: true } : {}), ...(kept ? { goOn: kept.kept, of: kept.of } : {}) };
                if (r || !['loadout-specials', 'loadout-again'].includes(kind)) out.push(r ? { ...r, ...who } : { ...who, kind, index: i, state: 'waiting', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null, ...hadBefore(kind, i) });
            }
            if (charms) { const r = rows.find((x) => x.kind === 'charms'); out.push(r ? { ...r } : { kind: 'charms', index: 0, state: 'waiting', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null, ...hadBefore('charms', 0) }); }
            for (let si = 0; si < stages.length; si++) {
                const kind = si === 0 ? 'screen' : 'halving';
                const r = rows.find((x) => x.kind === kind && x.index === si);
                out.push(r ? { ...r } : waiting(kind, si, poolsOf()[si], stages[si].k));
            }
            const steps = rows.filter((r) => r.kind === 'step'), conf = rows.find((r) => r.kind === 'confirmation'), baseRow = rows.find((r) => r.kind === 'base');
            if (!steps.length) out.push({ kind: 'steps', index: 0, state: 'waiting', maxSteps });
            for (const r of steps) out.push({ ...r });
            // The row of greedy step k is named "Change k+1" (the screen is change 1), so after it maxSteps - (k+1) changes can still be chosen.
            const k = steps.length ? steps[steps.length - 1].index : 0, more = maxSteps - k - 1;
            if (steps.length && more > 0 && !conf) out.push({ kind: 'moreSteps', index: k, state: 'waiting', stepsLeft: more });
            if (baseRow) out.push({ ...baseRow });
            out.push(conf ? { ...conf } : { kind: 'confirmation', index: 0, state: 'waiting', ...hadBefore('confirmation', 0) });
            // A finished search (progress.stage 'done'): a part that never started will not run any more, so it is 'skipped' (the window says so, with no bar), and
            // the 'moreSteps' row (the steps the search could still have taken) goes. A part that ran is as it was.
            // While it runs, the same holds for a part that stands over one that has started: the search has gone past it (a stage with nothing to try, or after one the user ended).
            const past = progress.stage === 'done' ? out.length : out.findLastIndex((r) => r.state !== 'waiting');
            return out.filter((r, i) => i > past || r.kind !== 'moreSteps').map((r) => { if (r.state !== 'waiting' || out.indexOf(r) > past) return r; const { runsUpTo, ...rest } = r; return { ...rest, state: 'skipped' }; });
        },
    };
    function waiting(kind, index, poolSize, seeds) {
        return { kind, index, state: 'waiting', runsPlanned: 0, runsDone: 0, ...(poolSize == null ? {} : { runsUpTo: poolSize * seeds }), candidatesLeft: poolSize ?? null, etaSeconds: null, ...hadBefore(kind, index) };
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
// A trigger step is shown final (merged as the chain builds, not at the end). When the greedy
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

/***/ "./tools/whatif/rowfigures.mjs":
/*!*************************************!*\
  !*** ./tools/whatif/rowfigures.mjs ***!
  \*************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   loadoutFigures: () => (/* binding */ loadoutFigures),
/* harmony export */   partRecord: () => (/* binding */ partRecord),
/* harmony export */   standBehind: () => (/* binding */ standBehind)
/* harmony export */ });
/* harmony import */ var _margin_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./margin.mjs */ "./tools/whatif/margin.mjs");
/* harmony import */ var _src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../../src/whatif/figure.mjs */ "./src/whatif/figure.mjs");
// The figures the window's rows of Search progress open on that no race record carries (docs/codebase/whatif-window.md, "A row's chart and list"). Display only: nothing the search
// chooses reads them, and no run is made for them.
//
// - A race of whole loadouts (`several`, rounds.mjs severalEnd) measures every loadout at one common level, so a gain against the setup would mislead: each of its rows gets how far it
//   stands behind the best one (standBehind).
// - A part that is no race (the real levels, the setup as it is, the final check of the set) has a round record of its own (partRecord), through the same sink as a race's, so it is
//   stored, sent, resumed and read back as those are. It has one round: a later record of the part takes the earlier one's place.
 // the one ±


const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
// The mean of a list with its two-sided range at `coverage`; one value has no range.
function rangeOf(list, coverage) {
    const v = mean(list), n = list.length;
    if (n < 2) return [v, null, null];
    const m = (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_0__.halfWidth)(Math.sqrt(list.reduce((a, x) => a + (x - v) ** 2, 0) / (n - 1) / n), n - 1, coverage);
    return [v, v - m, v + m];
}

// rows: a pool's rows in the table's order (the best first); valuesOf(id): that row's measure by seed, { seed: value }. Sets behind, behindLow and behindHigh on every row with a figure:
// its measure minus the best one's, paired by seed (0 for the best one itself).
function standBehind(rows, valuesOf, coverage) {
    const top = rows.find(_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_1__.hasFigure), best = top && valuesOf(top.id);
    if (!best) return;
    for (const row of rows) {
        if (!(0,_src_whatif_figure_mjs__WEBPACK_IMPORTED_MODULE_1__.hasFigure)(row)) continue;
        if (row === top) { Object.assign(row, { behind: 0, behindLow: null, behindHigh: null }); continue; }
        const own = valuesOf(row.id) ?? {}, both = Object.keys(own).filter((s) => s in best).map((s) => own[s] - best[s]);
        if (both.length) [row.behind, row.behindLow, row.behindHigh] = rangeOf(both, coverage);
    }
}

// The record of a part that is no race. pools: [{ key, col ('gain', or 'figure' for a value that is no gain), rows: [{ id, desc?, player?, value, error (of the mean; df: its degrees of freedom, seeds - 1 without) or pm (its margin), seeds, status?, missing? }] }].
function partRecord(stage, goal, coverage, pools) {
    return { part: true, round: 1, stage, goal, pools: pools.filter((p) => p.rows.length).map((p) => ({ key: p.key, size: p.rows.length, sortedBy: p.col ?? 'gain', leaders: p.rows.map(({ value, error, df, pm, seeds, ...r }) => {
        const has = Number.isFinite(value), m = pm ?? (0,_margin_mjs__WEBPACK_IMPORTED_MODULE_0__.halfWidth)(error, df ?? seeds - 1, coverage);
        return { ...r, seeds: has ? seeds : 0, readingSeeds: has ? seeds : 0, tooFew: !has, value: has ? value : null, low: has && m !== null ? value - m : null, high: has && m !== null ? value + m : null };
    }) })) };
}

// The rows of a player's loadouts at the real levels (loadoutfinal.mjs, loadoutparty.mjs), as a part record has them; `descOf`: its text.
const loadoutFigures = (list, descOf) => list.map((r) => ({ id: r.id, player: r.player, ...(r.levels ? { desc: descOf(r) } : { abilities: [r.special, ...r.abilities].filter(Boolean) }), value: r.gain, error: r.gainSe, df: r.gainDf, seeds: r.seeds, status: r.status, ...(r.missing ? { missing: r.missing } : {}) }));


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
// among them only when it is on, so every run stored without it keeps its key. So are the seals (src/whatif/seals.mjs) and cowbells (the page's setting: a loose Cowbell counts as Coin).
const runOptions = ({ comdrop, comexp, moopass, seals, tier, zone, cowbells }, prices) => ({ comdrop, comexp, tier, zone, prices, ...(moopass ? { moopass: true } : {}), ...(seals ? { seals } : {}), ...(cowbells === true ? { cowbells: true } : {}) });

// The options inside the key: all but the prices and the cowbells, which change what a run is worth and not its fights. A stored run keeps its drops and what
// was used (engine-pure.mjs `loot`), and every reader puts today's money on it (priceCheckpoint), so one run serves every price list. Then the version
// of the combat rules and game data (a run from before a patch never matches one after it), the version of the simulation's own code (simversion.cjs: a run
// never matches one of another version; null, a synthetic run, whose figures come from its scenario, has none), and the rules set when it is test (a test-rules
// run never matches a live one, also while both sets are the same: the next test patch makes them differ).
function keyOptionsOf({ prices, cowbells, ...fight }, rules, simVersion) {
    if (simVersion === undefined) throw new Error('run key: the version of the simulation is missing (simversion.cjs; null for a synthetic run)');
    return { ...fight, rulesVersion: _src_combatsimulator_rulesSetting_mjs__WEBPACK_IMPORTED_MODULE_1__.RULES_VERSION, ...(simVersion === null ? {} : { simVersion }), ...(rules === 'test' ? { rules: 'test' } : {}) };
}

// The key of the party `setups` with `ops` applied, under `keyOptions`; `hash` is the sha1 hex of a text.
const runKey = (hash, setups, ops, keyOptions) => hash(JSON.stringify({ s: (0,_src_whatif_applyOps_mjs__WEBPACK_IMPORTED_MODULE_0__.applyOps)(setups, ops), o: keyOptions })).slice(0, 16);


/***/ }),

/***/ "./tools/whatif/shortlook.mjs":
/*!************************************!*\
  !*** ./tools/whatif/shortlook.mjs ***!
  \************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   LOOK_FIGHTS: () => (/* binding */ LOOK_FIGHTS),
/* harmony export */   LOOK_HOURS: () => (/* binding */ LOOK_HOURS),
/* harmony export */   LOOK_RUNS: () => (/* binding */ LOOK_RUNS),
/* harmony export */   fightsPerRun: () => (/* binding */ fightsPerRun),
/* harmony export */   lookOptions: () => (/* binding */ lookOptions),
/* harmony export */   shortLook: () => (/* binding */ shortLook)
/* harmony export */ });
/* harmony import */ var _rounds_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./rounds.mjs */ "./tools/whatif/rounds.mjs");
// The short first look of a race with very many candidates (the coffee stage: every whole set of three coffees per player). Code doc:
// docs/codebase/whatif-runner.md, "The short first look".
//
// Round 1 of a race gives every candidate two runs of --unit-hours (50), before any can leave. Most coffee sets are behind by far more than that
// precision tells apart, so each set is first measured with a few short runs (--look-runs of --look-hours), and only a set that is clearly behind
// leaves on them: the race's own cut (rounds.mjs eliminate), at the race's own certainty, with the error of the set's own short runs. What stays goes
// through the race as before, from round 1, on long runs. A set never leaves without runs of its own, and one that left as 'beaten' comes back by the
// race's own rules (releaseOut, reopen) when what beat it leaves; it then gets its long runs like any other.
//
// The look ends nothing: no tie, no run limit, no lock and no reading seeds. Its runs have a block of seeds of their own, so every later run of the race
// is the run it would have been without a look, and a short run is never averaged with a long one. An estimate made of them carries `look`: the hours of
// a run. Pure but for `ask`, which makes the runs: no page, no clock, no globals.


const LOOK_HOURS = 2, LOOK_RUNS = 5;
// The fights a short run must hold (the mean over the current setup's short runs). A zone's bosses come every tenth fight, so a run of only a few fights
// says how many bosses fell inside it more than how good a setup is, and all its seeds may agree on that: a race in such a zone has no look. Neither has
// one in a dungeon, whose loot comes only at the end of a whole run through it.
const LOOK_FIGHTS = 100;

// The options --look-runs and --look-hours, checked. `runs` 0: no look. A search whose own runs are no longer than a short one has none, unless
// --look-hours names a length, which is then checked.
function lookOptions(arg, { unitH }) {
    const runs = Number(arg('look-runs', LOOK_RUNS)), hours = Number(arg('look-hours', LOOK_HOURS));
    if (!(Number.isInteger(runs) && (runs === 0 || runs >= 3))) throw new Error('--look-runs: 0 (no short first look), or a whole number of 3 or more');
    if (arg('look-hours', null) == null && hours >= unitH) return { runs: 0, hours };
    if (runs && !(hours > 0 && hours < unitH)) throw new Error('--look-hours: above 0 and under --unit-hours');
    return { runs, hours };
}

const fightsPerRun = (cps, hours) => (cps.length ? cps.reduce((a, cp) => a + (cp.encountersPerHour ?? 0), 0) / cps.length * hours : 0);

// The look itself. `cands`: the race's candidates (those with a `k`, already out or refuted have been measured on this base and take no part). `at`:
//   runs, hours, baseMult    a set's short runs, their hours, and the current setup's runs per run of a set (the race's own --base-mult)
//   dungeon, baseKey         whether the zone is a dungeon; the run key of the current setup (a set is looked at once on one base)
//   seeds(k)                 the first k seeds of the look's own block
//   has(c, seed, h)          whether the store holds that run of c
//   longSeeds                the seeds of round 1's long runs: a set the store holds all of them for, and no short run, was measured by a search from before
//                            the look, and goes to round 1 with them
//   ask(list, more)          makes the runs [{ c, seed }] (c null: the current setup): true, or anything else when the search or the stage ended meanwhile
//   baseRuns(seeds)          the checkpoints of the current setup's short runs
//   estimate(c, vs, bs)      the race's estimate on the runs named
//   breathe                  lets the shell's messages in
//   limits(cps)              { goal, mult, byPlayer, order, payLimit, bars } for eliminate(), the bars from the current setup's short runs
//   stamp                    { round, stage, barPct } for stampOut()
// Returns { ended } with what ask() answered when it was not true, else { tried, left, runs, hours } (tried 0: no look was made).
async function shortLook(cands, at) {
    const { runs, hours } = at, none = { tried: 0, left: 0, runs: 0, hours };
    const fresh = runs && !at.dungeon ? cands.filter((c) => !c.k && !c.out && !c.refuted && c.lookBase !== at.baseKey && !(at.longSeeds.every((s) => at.has(c, s, at.longHours)) && !at.has(c, at.seeds(1)[0], hours))) : [];
    if (!fresh.length) return none;
    const vs = at.seeds(runs), bs = at.seeds(runs * at.baseMult);
    const base = await at.ask(bs.map((seed) => ({ c: null, seed })), false);
    if (base !== true) return { ended: base };
    const cps = at.baseRuns(bs);
    if (fightsPerRun(cps, hours) < LOOK_FIGHTS) return none;
    // Seed by seed over every set, as round 1 asks for its runs.
    const got = await at.ask(vs.flatMap((seed) => fresh.map((c) => ({ c, seed }))), true);
    if (got !== true) return { ended: got };
    for (const c of fresh) { await at.breathe(); c.est = { ...at.estimate(c, vs, bs), look: hours }; c.lookBase = at.baseKey; }
    const limits = at.limits(cps);
    (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_0__.eliminate)(fresh, { ...limits, ties: new Map(), nearRuns: 0, oneBeater: true });
    (0,_rounds_mjs__WEBPACK_IMPORTED_MODULE_0__.stampOut)(fresh, { ...at.stamp, bars: limits.bars, payLimit: limits.payLimit });
    return { tried: fresh.length, left: fresh.filter((c) => !c.out).length, runs: fresh.length * runs + bs.length, hours };
}


/***/ }),

/***/ "./tools/whatif/stageruns.mjs":
/*!************************************!*\
  !*** ./tools/whatif/stageruns.mjs ***!
  \************************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createStageRuns: () => (/* binding */ createStageRuns)
/* harmony export */ });
// The runs and simulated hours each stage of a what-if search has made, over all its races and over a stop and a resume: the Runs and Sim. hours of a row of
// Search progress. Pure.
// A run's record says which stage made it (`made`: [[stage, hours], ...], one entry each time the run was made, a longer one after a shorter one), so a resumed
// search knows from its first message what every stage had, whatever its replay asks for again: runs made ahead of a round and never asked for, and the runs of a
// round a button ended, count too. A run made outside a stage (a winner's check) has no entry.
// A record from before `made`, and one of another search (`shared`), count for the stage that takes them from the record, the first time (take).
function createStageRuns() {
    const made = new Map(), taken = new Map(), records = new Map(), takenHours = new Map(); // made: every run a stage made; taken: the untagged ones it took; records: run id -> its `made`
    const add = (to, stage, h, n = 1) => { const s = to.get(stage) ?? { runs: 0, hours: 0 }; to.set(stage, { runs: s.runs + n, hours: s.hours + h }); };
    const none = { runs: 0, hours: 0 };
    const held = new Map(); // what the record held at the start
    return {
        // A record the store held. Two records of one id are one run at two lengths: the later one's list holds the earlier one's.
        load(id, rec) {
            if (!Array.isArray(rec.made) || rec.shared) return;
            const was = records.get(id) ?? [];
            if (rec.made.length <= was.length) return;
            records.set(id, rec.made);
            for (const [stage, h] of rec.made.slice(was.length)) { add(made, stage, h); add(held, stage, h); }
        },
        // A run of `h` hours has been made for `stage` (null: for none): what its record says (its `made`), or undefined.
        land(id, stage, h) {
            if (stage) { records.set(id, [...(records.get(id) ?? []), [stage, h]]); add(made, stage, h); }
            return records.get(id);
        },
        // `stage` asks for a run of `h` hours the record held.
        take(id, stage, h) {
            const had = takenHours.get(id) ?? 0;
            if (!stage || records.has(id) || h <= had) return;
            takenHours.set(id, h);
            add(taken, stage, h - had, had ? 0 : 1);
        },
        of(stage) { const a = made.get(stage) ?? none, b = taken.get(stage) ?? none; return { runs: a.runs + b.runs, hours: a.hours + b.hours }; },
        // Of those, the ones kept from before the stop.
        keptOf: (stage) => (held.get(stage)?.runs ?? 0) + (taken.get(stage)?.runs ?? 0),
    };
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


/***/ })

}]);
//# sourceMappingURL=src_whatif_pageApi_mjs.08c4b272.js.map