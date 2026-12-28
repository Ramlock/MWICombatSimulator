// The runner's driver for a job made of several steps (a run of places, a run in level 95 gear, a measurement of talisman lines): it takes the next step from the job's record, runs it (a
// look through tools/whatif/look.mjs, or an ordinary search through the runner's own start()), folds the outcome back and saves the record, until the
// job is done, stopped or fails. It goes on with the window closed; the window polls its status and sends Stop (on a stopped job: Resume).
// What the steps are comes from the job's own pure module, as a `plan` (places-job.mjs, gear-job.mjs, talisman-job.mjs). Code doc: docs/codebase/whatif-places.md.
//
// One folder per job, <results>/<plan.kind>/<id>/ (id: a hash of the request and of the simulation's version, so the same request again resumes it
// or returns it finished, and after an update that changed the simulation it is a new job: one job never holds figures of two versions):
//   request.json     the request as posted
//   setups/          the party as it stood (party.txt with it), the looks' base
//   marketplace.json the window's price snapshot, when it sent one
//   <kind>.json      the record (the plan's) plus { state, error?, step, updated, simVersion }
//   look-<name>/     each look's own folder: its spec, runs.jsonl, progress.json, look.json, log.txt
// The searches are ordinary searches in the runner's own folders (<results>/<search id>/); the record names each one's id.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { applyOps } from '../../../src/whatif/applyOps.mjs';
import { searchOutcome, seedsFrom } from '../places.mjs';
import { readJsonOr, writeWhole } from '../files.mjs';
import { forkJob } from './fork-job.mjs';

const LOOK = fileURLToPath(new URL('../look.mjs', import.meta.url));
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
export const jobId = (body, version = null) => createHash('sha1').update(JSON.stringify(canonical(body)) + (version ?? '')).digest('hex').slice(0, 12);

// Starts a look (fork-job.mjs).
export const forkLook = (args, outDir) => forkJob(LOOK, args, outDir);

// runner: { startSearch(body) -> { status, body }, waitSearch(id) -> Promise<{ state, result?, error? }>, stopSearch(id), searchDir(id),
//           writeSetups(setups, dir), searchPrices(body, dir) -> the prices file a search with that request in that folder uses (null: the optimizer's default) }
//           simVersion: the version of the simulation the searches run with (simversion.cjs; null: a synthetic scenario's),
//           busy(own) -> null, or the 409 body naming what runs now (a search, or a job of another kind than `own`) }
// plan: { kind ('places', 'gear': the folder, the record's file name and the answer's field that names a running job), what (the job in words, for errors),
//         refuse(body) -> null | why the body is refused (400), newRecord(id, body) -> record, nextStep(record) -> step, foldStep(record, step, outcome) -> record,
//         listed(record) -> its own fields in the list }
//   A plan whose request holds a part that does not say what the job is (talisman-job.mjs: when it may stop early) also gives: identity(body) -> the part
//   the job's id is made of; resumed(storedBody, body) -> the request it goes on with; again(record, body) -> the record asked again, not `done` to go on.
//   A step: { kind: 'tool', name } (a process of the plan's own, in the folder `name`: tool(step, { body, dir, base, prices, writeSetups }) ->
//   { script, spec, result: the file it answers with }, forked and stopped as a look is) | { kind: 'look', name, places, ops } | { kind: 'search', place, levers, ops } | { kind: 'close', role, place, searchId, ops? } | { kind: 'mark', place } | { kind: 'done' };
//   `place` is a key of record.rows, whose zone and tier (null: the request's own) are where the step runs. A close measures `ops` on the search's own
//   party (left out: that search's confirmed changes).
// opts: { dir (<results>/<plan.kind>), launchLook (default forkLook), synthetic (a scenario file: the looks answer from it), defaultPrices }
export function createChainJob(runner, plan, opts) {
    const dir = opts.dir, launchLook = opts.launchLook ?? forkLook;
    mkdirSync(dir, { recursive: true });
    const live = new Map(); // id -> { stop: bool, child: handle | null, searchId, progress, done: Promise }
    const dirOf = (id) => { if (!/^[0-9a-f]{12}$/.test(id)) throw Object.assign(new Error('bad id'), { status: 404 }); return path.join(dir, id); };
    const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
    const recFile = (id) => path.join(dirOf(id), plan.kind + '.json');
    const load = (id) => readJsonOr(recFile(id)); // null: no such job, or a record that is not whole (its request, posted again, starts it anew; its looks and searches keep their runs)
    const save = (id, rec) => { rec.updated = new Date().toISOString(); writeWhole(recFile(id), JSON.stringify(rec)); };
    const active = () => [...live.keys()][0] ?? null;

    // The request a step's search is: the window's own request at the step's place, on the party with the step's changes applied, with the step's levers.
    const searchBody = (req, step) => ({ ...req, setups: applyOps(req.setups, step.ops), options: { ...(req.options ?? {}), ...Object.fromEntries(Object.entries(step.placeAt).filter(([, v]) => v != null)) }, levers: step.levers });
    const confirmOf = (req) => { const f = (a, b, d) => Number(req[a] ?? req[b] ?? d); return { seeds: f('confirmSeeds', 'confirm-seeds', 16), hours: f('confirmHours', 'confirm-hours', 300), from: f('confirmSeedOffset', 'confirm-seed-offset', 10000) + 1 }; };

    // Runs a tool of the runner's own (a look, or a plan's `tool` step) in <job>/<folder>/ and returns what it wrote to `result`; null when it was stopped.
    async function runTool(id, L, { folder, spec, rules, result, launch }) {
        const out = path.join(dirOf(id), folder);
        mkdirSync(out, { recursive: true });
        writeWhole(path.join(out, 'spec.json'), JSON.stringify(spec));
        const args = ['--out', out, '--spec', path.join(out, 'spec.json'), ...(rules ? ['--rules', rules] : []), ...(opts.synthetic ? ['--synthetic', opts.synthetic] : [])];
        const code = await new Promise((resolve) => {
            const h = launch(args, out); L.child = h;
            h.onProgress = (p) => { L.progress = p; };
            h.onExit = (c, tail) => { L.child = null; L.tail = tail; resolve(c); };
            if (L.stop) h.stop();
        });
        if (code === 3) return null;
        if (code !== 0) throw new Error(`${folder.replace('-', ' ')} exited ${code}: ${String(L.tail || '').split(/\r?\n/).filter((l) => l.trim() && !/^\s+at /.test(l)).slice(-3).join(' | ')}`);
        return readJson(path.join(out, result));
    }
    const runLook = (id, L, name, spec) => runTool(id, L, { folder: 'look-' + name, spec, rules: spec.rules, result: 'look.json', launch: launchLook });

    async function drive(id, L) {
        const body = readJson(path.join(dirOf(id), 'request.json')), req = body.request;
        const seqDir = dirOf(id), setupsDir = path.join(seqDir, 'setups'), prices = runner.searchPrices(req, seqDir) ?? opts.defaultPrices;
        const base = { goal: req.goal ?? 'profit', players: req.setups.length, comdrop: Number(req.options?.comdrop ?? 20), comexp: Number(req.options?.comexp ?? 20), moopass: req.options?.moopass === true, ...(req.options?.seals ? { seals: req.options.seals } : {}), cowbells: req.options?.cowbells === true, rules: req.rules ?? req.options?.rules ?? null };
        let rec = load(id);
        delete rec.error; // a run that failed goes on: its error is over
        for (;;) {
            if (L.stop) { rec.state = 'stopped'; rec.step = null; save(id, rec); return; }
            const step = plan.nextStep(rec);
            rec.step = step; rec.state = 'running'; save(id, rec); L.progress = null; L.searchId = null;
            if (step.kind === 'done' || step.kind === 'mark') { rec = plan.foldStep(rec, step, null); if (step.kind === 'done') { rec.state = 'done'; rec.step = null; save(id, rec); return; } continue; }
            if (step.kind === 'tool') {
                const { script, spec, result } = plan.tool(step, { body, dir: seqDir, base, prices, writeSetups: runner.writeSetups });
                const outcome = await runTool(id, L, { folder: step.name, spec, rules: base.rules, result, launch: (args, out) => forkJob(script, args, out) });
                if (!outcome) { L.stop = true; continue; }
                rec = plan.foldStep(rec, step, outcome);
            } else if (step.kind === 'look') {
                const items = step.places.map((k) => ({ key: k, zone: rec.rows[k].zone, tier: rec.rows[k].tier, setupsDir, prices, ops: step.ops }));
                const look = await runLook(id, L, step.name, { ...base, seeds: seedsFrom(rec.look.from, rec.look.seeds), hours: rec.look.hours, items, cacheFrom: [] });
                if (!look) { L.stop = true; continue; } // stopped: the loop records it
                rec = plan.foldStep(rec, step, look.figures); rec.looks = { ...(rec.looks ?? {}), [step.name]: { runsMade: look.runsMade, runsReused: look.runsReused, seconds: look.seconds } };
            } else if (step.kind === 'search') {
                const row = rec.rows[step.place];
                const r = runner.startSearch(searchBody(req, { ...step, placeAt: { zone: row.zone, tier: row.tier } }));
                if (r.status !== 200) throw new Error(`search at ${step.place}: ${r.body?.error ?? r.status}`);
                L.searchId = r.body.id; rec.step = { ...step, searchId: r.body.id }; save(id, rec);
                if (L.stop) runner.stopSearch(r.body.id);
                const end = await runner.waitSearch(r.body.id);
                if (end.state === 'stopped') { L.stop = true; continue; } // a stop of the search itself (the window's search Stop) stops the run with it
                if (end.state !== 'done') throw new Error(`search ${r.body.id} at ${step.place}: ${end.error ?? end.state}`);
                rec = plan.foldStep(rec, step, searchOutcome(r.body.id, end.result));
            } else if (step.kind === 'close') {
                const sDir = runner.searchDir(step.searchId), sReq = readJson(path.join(sDir, 'request.json')), result = readJson(path.join(sDir, 'result.json'));
                const c = confirmOf(sReq), row = rec.rows[step.place];
                const seeds = result.confirmation?.seeds?.result ?? seedsFrom(c.from, c.seeds);
                const item = { key: step.place, zone: row.zone ?? sReq.options?.zone, tier: row.tier ?? sReq.options?.tier, setupsDir: path.join(sDir, 'setups'), prices: runner.searchPrices(sReq, sDir) ?? opts.defaultPrices, ops: step.ops ?? result.confirmation?.ops ?? [] };
                const look = await runLook(id, L, `close-${step.role}-${step.searchId}`, { ...base, seeds, hours: c.hours, items: [item], cacheFrom: [path.join(sDir, 'runs.jsonl')], confirmOffset: c.from - 1 });
                if (!look) { L.stop = true; continue; }
                rec = plan.foldStep(rec, step, { ...look.figures[step.place], runsMade: look.runsMade, runsReused: look.runsReused });
            }
            save(id, rec);
        }
    }

    function run(id) {
        const L = { stop: false, child: null, searchId: null, progress: null };
        live.set(id, L);
        L.done = drive(id, L).catch((e) => { const rec = load(id); rec.state = 'error'; rec.error = e.message; rec.step = null; save(id, rec); }).finally(() => live.delete(id));
        return L;
    }

    // body: { request (the window's search request: setups, options, goal, levers, budgets, ...), ... the plan's own fields }.
    function start(body) {
        if (!body?.request || !Array.isArray(body.request.setups) || !body.request.setups.length) throw new Error('request: the search request, with its setups');
        const a = active();
        if (a) return { status: 409, body: { error: `${plan.what} is running`, [plan.kind]: a } };
        const other = runner.busy(plan.kind);
        if (other) return { status: 409, body: other };
        const why = plan.refuse?.(body);
        if (why) return { status: 400, body: { error: why } };
        const id = jobId(plan.identity?.(body) ?? body, runner.simVersion), d = dirOf(id);
        let old = load(id);
        const stored = old && plan.resumed ? readJsonOr(path.join(d, 'request.json')) : null;
        if (stored) { body = plan.resumed(stored, body); old = plan.again(old, body); }
        if (old?.state === 'done') return { status: 200, body: { id } };
        if (stored) save(id, old);
        const rec = old ? null : plan.newRecord(id, body, confirmOf(body.request)); // before anything is written: it may refuse the request
        mkdirSync(d, { recursive: true });
        writeWhole(path.join(d, 'request.json'), JSON.stringify(body)); // on a resume too: the same request, whole again if a file of it was cut
        runner.writeSetups(body.request.setups, path.join(d, 'setups'));
        if (rec) save(id, { ...rec, ...(body.request.options?.cowbells === true ? { cowbells: true } : {}), simVersion: runner.simVersion ?? null, state: 'running', step: null });
        run(id);
        return { status: 200, body: { id, ...(old ? { resumed: true } : {}) } };
    }

    // A record on disk that says running with no live job (the runner was closed mid-run) reads as stopped: Resume goes on from it.
    function status(id) {
        const rec = load(id);
        if (!rec) return null;
        const L = live.get(id);
        if (!L) return { ...rec, state: rec.state === 'running' ? 'stopped' : rec.state, live: null };
        return { ...rec, live: { searchId: L.searchId, progress: L.progress, stopping: L.stop } };
    }

    // The status the window gets: with `setups`, the party the run started from (its request's), which every row's ops are measured on (the window's Apply). Read once per run.
    const parties = new Map();
    function shown(id) {
        const st = status(id);
        if (!st) return null;
        if (!parties.has(id)) parties.set(id, readJsonOr(path.join(dirOf(id), 'request.json'))?.request?.setups ?? null);
        return { ...st, setups: parties.get(id) };
    }

    // Stop on a running run: the step running now is stopped (its look or search keeps its runs) and the run is stopped. Stop on a stopped one, or on one that
    // failed, resumes it from its record (the step that failed runs again);
    // one of another version of the simulation starts afresh from its request, and the answer names the new run's id.
    function stop(id) {
        const L = live.get(id);
        if (L) { L.stop = true; L.child?.stop(); if (L.searchId) runner.stopSearch(L.searchId); return { status: 200, body: { id, stopping: true } }; }
        const st = status(id);
        if (st?.state !== 'stopped' && st?.state !== 'error') return { status: 409, body: { error: 'not running', state: st?.state ?? null } };
        const r = start(readJsonOr(path.join(dirOf(id), 'request.json')));
        return r.status === 200 ? { status: 200, body: { ...r.body, resumed: true } } : r;
    }

    // Changes a job that is not running (`change(record)` gives the new record) and goes on with it: a finished one when that gave it something to do (Search
    // anyway), one that is stopped, failed or was cut off by the runner's end always.
    function change(id, fn) {
        const rec = load(id);
        if (!rec) return { status: 404, body: { error: 'no such job' } };
        if ((rec.simVersion ?? null) !== (runner.simVersion ?? null)) return { status: 409, body: { error: 'this run was made with another version of the simulation: start it again first', otherVersion: true } };
        const next = fn(rec);
        if (live.has(id)) return { status: 409, body: { error: 'running: stop it first, or wait for it to end', busy: true } };
        const goesOn = rec.state !== 'done' || plan.nextStep(next).kind !== 'done';
        if (goesOn) next.state = 'stopped';
        save(id, next);
        return goesOn ? stop(id) : { status: 200, body: { id } };
    }

    // A folder whose record does not read is left out, the rest is listed.
    const list = () => readdirSync(dir).filter((d) => /^[0-9a-f]{12}$/.test(d)).map((d) => { try { return [d, status(d)]; } catch { return [d, null]; } }).filter(([, s]) => s).map(([d, s]) => ({ id: d, state: s.state, goal: s.goal, ...plan.listed(s), updated: s.updated })).sort((a, b) => (a.updated < b.updated ? 1 : -1));
    const close = () => { for (const L of live.values()) { L.stop = true; L.child?.stop(); } };
    return { start, status, shown, stop, change, list, active, close, live };
}
