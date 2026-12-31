// An IndexedDB in memory, as much of it as src/whatif/idbStore.mjs uses, for a test with no browser. `full`: a function (store, key) -> true makes that write fail
// as a browser's does when it has no room: the transaction ends with a QuotaExceededError. Keys are arrays of strings, in the order of their JSON text.
const later = (f) => setImmediate(f);
const text = (k) => JSON.stringify(k);

export const memoryKeyRange = { bound: (lower, upper, open = false) => ({ search: lower[0], after: open ? text(lower) : null }) };
const inRange = (range, key) => !range || (key[0] === range.search && (range.after === null || text(key) > range.after));

export function memoryIndexedDb({ full = () => false } = {}) {
    const stores = new Map();
    const request = (value, tx) => {
        const r = {};
        tx.open++;
        later(() => { r.result = value(); r.onsuccess?.(); tx.open--; tx.settle(); });
        return r;
    };
    const db = {
        objectStoreNames: { contains: (n) => stores.has(n) },
        createObjectStore: (n) => { stores.set(n, new Map()); },
        close() {},
        transaction(names) {
            const tx = { open: 0, error: null, ended: false, writes: [] };
            tx.settle = () => later(() => {
                if (tx.open || tx.ended) return;
                tx.ended = true;
                if (tx.error) { tx.onabort?.(); return; }
                for (const w of tx.writes) w();
                tx.oncomplete?.();
            });
            tx.settle();
            tx.objectStore = (n) => {
                const map = stores.get(n), rows = (range) => [...map.entries()].map(([k, v]) => [JSON.parse(k), v]).filter(([k]) => inRange(range, k)).sort((a, b) => (text(a[0]) < text(b[0]) ? -1 : 1));
                return {
                    get: (key) => request(() => structuredClone(map.get(text(key))), tx),
                    getAllKeys: (range, limit = Infinity) => request(() => rows(range).slice(0, limit).map(([k]) => k), tx),
                    getAll: (range, limit = Infinity) => request(() => rows(range).slice(0, limit).map(([, v]) => structuredClone(v)), tx),
                    count: (range) => request(() => rows(range).length, tx),
                    put: (value, key) => {
                        if (full(n, key)) tx.error = new DOMException('Encountered full disk while opening backing store for indexedDB.open.', 'QuotaExceededError');
                        const copy = structuredClone(value);
                        tx.writes.push(() => map.set(text(key), copy));
                        return request(() => key, tx);
                    },
                };
            };
            return tx;
        },
    };
    return {
        open() {
            const r = {};
            later(() => { r.result = db; if (!stores.size) r.onupgradeneeded?.(); r.onsuccess?.(); });
            return r;
        },
    };
}
