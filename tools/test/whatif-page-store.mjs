// Test: the page's own search (src/whatif/pageSearch.mjs through pageApi.mjs) with no browser, on an IndexedDB in memory and the real engine in place of the workers.
//   1 with no room in the browser's store a search ends with storeFull, which the window words itself, never only the browser's text; so does a Start
//   2 a finished report that could not be stored says so (notStored) as long as the page has it
//   3 the stop route does only what the press was for (want): Stop on a search that has ended starts nothing, Resume on it goes on
//   4 two records of one run at two lengths are stored as one, with the checkpoints of both
// Usage: node tools/test/run-tests.mjs whatif-page-store.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { memoryIndexedDb, memoryKeyRange } from './synthetic/memory-idb.mjs';

globalThis.IDBKeyRange = memoryKeyRange;
globalThis.__SIM_VERSION__ = createRequire(import.meta.url)('../whatif/simversion.cjs').simVersion();
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 4 }, configurable: true }); // a browser without Web Locks
const E = await import('../whatif/engine.mjs'); // registers the loader hooks: the rest is imported after it
const { createPageSearch } = await import('../../src/whatif/pageSearch.mjs');
const { createPageApi } = await import('../../src/whatif/pageApi.mjs');
const { createIdbStore } = await import('../../src/whatif/idbStore.mjs');
const { API, renderProgress } = await import('../../src/whatif/panel.mjs');
const { runTask } = await import('../whatif/runTask.mjs');
const { runParty, measureNeed, measureAbility, buildPrices } = await import('../whatif/engine-pure.mjs');
const { probeRun } = await import('../whatif/probe.mjs');

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

// A worker's answers (searchWorker.mjs), given in this process.
function makeWorker() {
    let init = null, table = null;
    return {
        terminate() { this.over = true; },
        async postMessage(m) {
            if (m.type === 'init') { init = m; table = buildPrices(m.market, { cowbells: false }); return; }
            await new Promise((r) => setImmediate(r));
            if (this.over) return;
            const run = (o) => runParty({ ...o, priceTable: table }), fns = { probeRun: (o) => probeRun(run, o), measureNeed: (o) => measureNeed({ ...o, priceTable: table }), measureAbility: (o) => measureAbility({ ...o, priceTable: table }) };
            let data;
            try { data = { id: m.id, result: m.type === 'task' ? await runTask(m.task, { runParty: run, setups: init.setups }) : await fns[m.fn](m.opts) }; } catch (e) { data = { id: m.id, error: e.stack }; }
            if (!this.over) this.onmessage?.({ data });
        },
    };
}
const marketplace = JSON.parse(fs.readFileSync(E.DEFAULT_PRICES, 'utf8'));
const party = JSON.parse(fs.readFileSync(new URL('./synthetic/scenario.json', import.meta.url), 'utf8')).players.map((p) => ({ ...p, player: Object.fromEntries(Object.entries(p.player).map(([k, v]) => [k, /Level$/.test(k) ? 1000 : v])) }));
const bodyOf = (more = {}) => ({ setups: party, options: { zone: '/actions/combat/fly', tier: 0, marketplace, ...more }, goal: 'profit', budgets: { [party[0].name]: 1e9 }, players: [party[0].name], levers: ['equip'], slots: 'head', maxUp: 1, swaps: false, unitHours: 1, confirmHours: 1, confirmSeeds: 2, maxRounds: 1, maxSteps: 1, lockRule: 'reading', readingStep: 8, leaders: 2, z: 0 });
function page(full) {
    const search = createPageSearch({ indexedDB: memoryIndexedDb({ full }), size: 4, makeWorker }), api = createPageApi(search);
    const post = (url, body) => api.request(url, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
    return { search, api, post, start: async (body) => { const r = await post(API.search, body); await search.settled(); return r; }, status: async (id) => (await api.request(API.status(id, 0))).body };
}
const t = (key) => `[${key}]`;

// ---- 1. No room for the runs, and none for the request ----
{
    const w = page((store) => store === 'runs'), r = await w.start(bodyOf()), s = await w.status(r.body.id);
    check('no room for a run: the search ends as failed, for want of room', r.ok && s.state === 'error' && s.storeFull === true, JSON.stringify([r, s.state, s.error, s.storeFull]).slice(0, 300));
    const html = renderProgress(s, t);
    check('and the window says it in its own words, not the browser\'s', html.includes('[storeFull]') && !html.includes('Encountered'), html.slice(-300));
    const n = page((store, key) => key[1] === 'request.json'), no = await n.start(bodyOf());
    check('no room for the request: Start is refused for want of room', !no.ok && no.body.storeFull === true, JSON.stringify(no));
}

// ---- 2. The finished report ----
{
    const w = page((store, key) => key[1] === 'result.json'), r = await w.start(bodyOf()), s = await w.status(r.body.id);
    check('a finished report that could not be stored is there, and says it is not stored', s.state === 'done' && !!s.result && s.notStored === true, JSON.stringify([s.state, s.error, s.notStored]).slice(0, 300));
    check('and the window says so', renderProgress(s, t).includes('[notStored]'));
}

// ---- 3. Stop and Resume mean what was pressed ----
{
    const w = page(() => false), first = await w.post(API.search, bodyOf()), id = first.body.id;
    const stop = await w.post(API.stop(id, 'stop'));
    check('Stop on a running search stops it', stop.ok && stop.body.stopping === true, JSON.stringify(stop));
    await w.search.settled();
    const again = await w.post(API.stop(id, 'stop'));
    check('Stop on a stopped search starts nothing and answers its state', again.ok && again.body.state === 'stopped' && !again.body.resumed && (await w.status(id)).state === 'stopped', JSON.stringify(again).slice(0, 200));
    const resume = await w.post(API.stop(id, 'run'));
    check('Resume on it goes on', resume.ok && resume.body.resumed === true && resume.body.id === id, JSON.stringify(resume).slice(0, 200));
    const twice = await w.post(API.stop(id, 'run'));
    check('Resume on a running search does not stop it', twice.ok && twice.body.state === 'running' && !twice.body.stopping, JSON.stringify(twice).slice(0, 200));
    await w.search.settled();
    const s = await w.status(id), stored = (await w.api.request(API.result(id))).body;
    check('it ends finished and stored, with no note', s.state === 'done' && !('notStored' in s) && stored?.goal === 'profit' && renderProgress(s, t).indexOf('[notStored]') < 0, JSON.stringify([s.state, s.error, s.notStored]));
}

// ---- 4. One run at two lengths ----
{
    const store = await createIdbStore('aaaaaaaaaaaa', { indexedDB: memoryIndexedDb() }), at = (...h) => h.map((x) => ({ simHours: x, v: x }));
    const read = async () => { const out = []; for await (const r of store.load()) out.push(r); return out; };
    await store.put({ key: 'k', seed: 1, hours: 300, checkpoints: at(75, 300) });
    await store.put({ key: 'k', seed: 1, hours: 50, checkpoints: at(50) });
    const [r, ...rest] = await read();
    check('a shorter record with a checkpoint the longer one lacks adds it', rest.length === 0 && r.hours === 300 && r.checkpoints.map((c) => c.simHours).join() === '50,75,300', JSON.stringify(r));
    await store.put({ key: 'k', seed: 1, hours: 600, checkpoints: at(600) });
    check('a longer one keeps the checkpoints there are', (await read())[0].hours === 600 && (await read())[0].checkpoints.map((c) => c.simHours).join() === '50,75,300,600');
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
