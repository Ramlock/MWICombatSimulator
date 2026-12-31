// The core's store seam in the page: IndexedDB (database `mwi-whatif`), one search's records under its search id.
//   runs  the run records, the same record the Node store appends to runs.jsonl, keyed [search, record.key + '#' + record.seed] (the core's own run id);
//         two records of one id are the same run at two lengths: the longer one is kept, with the checkpoints of both (mergeRuns; the core's cache does the same)
//   aux   the small cache files of the Node store (need.json, probe.json, presses.json, progress.json), keyed [search, name]
// put / putAll / writeAux resolve once their transaction has committed. load() streams the search's runs in batches (each batch its own transaction,
// so the reader may await between records). `indexedDB` is passed in so a test can give its own.
const DB_NAME = 'mwi-whatif', DB_VERSION = 1, BATCH = 500;

const done = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const committed = (tx) => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); }); // a request that fails aborts its transaction, which then holds the error

export function openWhatIfDb(idb = globalThis.indexedDB, name = DB_NAME) {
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
export function mergeRuns(a, b) {
    if (!a) return b;
    const [long, short] = b.hours > a.hours ? [b, a] : [a, b], has = new Set(long.checkpoints?.map((cp) => Math.round(cp.simHours)));
    const more = (short.checkpoints ?? []).filter((cp) => !has.has(Math.round(cp.simHours)));
    return more.length ? { ...long, checkpoints: [...long.checkpoints ?? [], ...more].sort((x, y) => x.simHours - y.simHours) } : long;
}

// Every search with cache files: { <search id>: [its aux names] }.
export async function listSearches({ indexedDB, dbName } = {}) {
    const db = await openWhatIfDb(indexedDB, dbName);
    try {
        const keys = await done(db.transaction('aux').objectStore('aux').getAllKeys());
        const out = {};
        for (const [search, name] of keys) (out[search] ||= []).push(name);
        return out;
    } finally { db.close(); }
}

export async function createIdbStore(search, { indexedDB, dbName } = {}) {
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
