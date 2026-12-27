// The runner's job for a run of places (tools/whatif/places.mjs): it takes the next step from the record, runs it (a look through tools/whatif/look.mjs,
// or an ordinary search through the runner's own start()), folds the outcome back and saves the record, until the run is done, stopped or fails. It
// goes on with the window closed; the window polls its status and sends Stop (on a stopped run: Resume) and Search anyway.
// Code doc: docs/codebase/whatif-places.md.
//
// One folder per run, <results>/places/<id>/ (id: a hash of the request, so the same request again resumes it or returns it finished):
//   request.json     the request as posted
//   setups/          the party as it stood (party.txt with it), the looks' base
//   marketplace.json the window's price snapshot, when it sent one
//   places.json      the record (places.mjs newRecord / foldStep) plus { state, error?, step, updated }
//   look-<name>/     each look's own folder: its spec, runs.jsonl, progress.json, look.json, log.txt
// The searches are ordinary searches in the runner's own folders (<results>/<search id>/); the record names each one's id.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fork } from 'node:child_process';
import os from 'node:os';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { applyOps } from '../../../src/whatif/applyOps.mjs';
import { placeList, placeKey, newRecord, nextStep, foldStep, forcePlace, searchOutcome, seedsFrom, SURVIVAL_LEVERS, deathsLimitOf } from '../places.mjs';
import { gameMapFor } from '../gameData.mjs';

const LOOK = fileURLToPath(new URL('../look.mjs', import.meta.url));
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
export const placesId = (body) => createHash('sha1').update(JSON.stringify(canonical(body))).digest('hex').slice(0, 12);

// Forks the look at the lowest priority; every log line timestamped into <out>/log.txt. Same handle shape as the runner's forkOptimizer.
export function forkLook(args, outDir) {
    const log = createWriteStream(path.join(outDir, 'log.txt'), { flags: 'a' });
    const stamp = (src) => (buf) => { for (const l of String(buf).split(/\r?\n/).filter(Boolean)) log.write(`${new Date().toISOString()} ${src} ${l}\n`); };
    const c = fork(LOOK, args, { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    try { os.setPriority(c.pid, os.constants.priority.PRIORITY_LOW); } catch { /* it exited already */ }
    let tail = '';
    c.stdout.on('data', stamp('out'));
    c.stderr.on('data', (b) => { tail = (tail + b).slice(-4000); stamp('err')(b); });
    const handle = { onProgress: null, onExit: null, stop: () => { if (c.connected) c.send('stop'); } };
    c.on('message', (m) => { if (m?.type === 'progress') handle.onProgress?.(m.progress); });
    c.on('exit', (code) => { log.end(); handle.onExit?.(code, tail); });
    return handle;
}

// runner: { startSearch(body) -> { status, body }, waitSearch(id) -> Promise<{ state, result?, error? }>, stopSearch(id), searchDir(id),
//           writeSetups(setups, dir), searchPrices(body, dir) -> the prices file a search with that request in that folder uses (null: the optimizer's default) }
// opts: { dir (<results>/places), launchLook (default forkLook), synthetic (a scenario file: the looks answer from it), defaultPrices }
export function createPlacesJob(runner, opts) {
    const dir = opts.dir, launchLook = opts.launchLook ?? forkLook;
    mkdirSync(dir, { recursive: true });
    const live = new Map(); // id -> { stop: bool, child: handle | null, searchId, progress, done: Promise }
    const dirOf = (id) => { if (!/^[0-9a-f]{12}$/.test(id)) throw Object.assign(new Error('bad id'), { status: 404 }); return path.join(dir, id); };
    const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
    const recFile = (id) => path.join(dirOf(id), 'places.json');
    const load = (id) => (existsSync(recFile(id)) ? readJson(recFile(id)) : null);
    const save = (id, rec) => { rec.updated = new Date().toISOString(); writeFileSync(recFile(id), JSON.stringify(rec)); };
    const active = () => [...live.keys()][0] ?? null;

    // The request a step's search is: the window's own request at the step's place, on the party with the step's changes applied, with the step's levers.
    const searchBody = (req, step) => ({ ...req, setups: applyOps(req.setups, step.ops), options: { ...(req.options ?? {}), ...step.placeAt }, levers: step.levers });
    const confirmOf = (req) => { const f = (a, b, d) => Number(req[a] ?? req[b] ?? d); return { seeds: f('confirmSeeds', 'confirm-seeds', 16), hours: f('confirmHours', 'confirm-hours', 300), from: f('confirmSeedOffset', 'confirm-seed-offset', 10000) + 1 }; };

    async function runLook(id, L, name, spec) {
        const out = path.join(dirOf(id), 'look-' + name);
        mkdirSync(out, { recursive: true });
        writeFileSync(path.join(out, 'spec.json'), JSON.stringify(spec));
        const args = ['--out', out, '--spec', path.join(out, 'spec.json'), ...(spec.rules ? ['--rules', spec.rules] : []), ...(opts.synthetic ? ['--synthetic', opts.synthetic] : [])];
        const code = await new Promise((resolve) => {
            const h = launchLook(args, out); L.child = h;
            h.onProgress = (p) => { L.progress = p; };
            h.onExit = (c, tail) => { L.child = null; L.tail = tail; resolve(c); };
            if (L.stop) h.stop();
        });
        if (code === 3) return null;
        if (code !== 0) throw new Error(`look ${name} exited ${code}: ${String(L.tail || '').split(/\r?\n/).filter((l) => l.trim() && !/^\s+at /.test(l)).slice(-3).join(' | ')}`);
        const look = readJson(path.join(out, 'look.json'));
        return look;
    }

    async function drive(id, L) {
        const req = readJson(path.join(dirOf(id), 'request.json')).request;
        const seqDir = dirOf(id), setupsDir = path.join(seqDir, 'setups'), prices = runner.searchPrices(req, seqDir) ?? opts.defaultPrices;
        const base = { goal: req.goal ?? 'profit', players: req.setups.length, comdrop: Number(req.options?.comdrop ?? 20), comexp: Number(req.options?.comexp ?? 20), moopass: req.options?.moopass === true, cowbells: req.options?.cowbells === true, rules: req.rules ?? req.options?.rules ?? null };
        let rec = load(id);
        for (;;) {
            if (L.stop) { rec.state = 'stopped'; rec.step = null; save(id, rec); return; }
            const step = nextStep(rec);
            rec.step = step; rec.state = 'running'; save(id, rec); L.progress = null; L.searchId = null;
            if (step.kind === 'done' || step.kind === 'mark') { rec = foldStep(rec, step, null); if (step.kind === 'done') { rec.state = 'done'; rec.step = null; save(id, rec); return; } continue; }
            if (step.kind === 'look') {
                const items = step.places.map((k) => ({ key: k, zone: rec.rows[k].zone, tier: rec.rows[k].tier, setupsDir, prices, ops: step.ops }));
                const look = await runLook(id, L, step.name, { ...base, seeds: seedsFrom(rec.look.from, rec.look.seeds), hours: rec.look.hours, items, cacheFrom: [] });
                if (!look) { L.stop = true; continue; } // stopped: the loop records it
                rec = foldStep(rec, step, look.figures); rec.looks = { ...(rec.looks ?? {}), [step.name]: { runsMade: look.runsMade, runsReused: look.runsReused, seconds: look.seconds } };
            } else if (step.kind === 'search') {
                const row = rec.rows[step.place];
                const r = runner.startSearch(searchBody(req, { ...step, placeAt: { zone: row.zone, tier: row.tier } }));
                if (r.status !== 200) throw new Error(`search at ${step.place}: ${r.body?.error ?? r.status}`);
                L.searchId = r.body.id; rec.step = { ...step, searchId: r.body.id }; save(id, rec);
                if (L.stop) runner.stopSearch(r.body.id);
                const end = await runner.waitSearch(r.body.id);
                if (end.state === 'stopped') { L.stop = true; continue; } // a stop of the search itself (the window's search Stop) stops the run with it
                if (end.state !== 'done') throw new Error(`search ${r.body.id} at ${step.place}: ${end.error ?? end.state}`);
                rec = foldStep(rec, step, searchOutcome(r.body.id, end.result));
            } else if (step.kind === 'close') {
                const sDir = runner.searchDir(step.searchId), sReq = readJson(path.join(sDir, 'request.json')), result = readJson(path.join(sDir, 'result.json'));
                const c = confirmOf(sReq), row = rec.rows[step.place];
                const seeds = result.confirmation?.seeds?.result ?? seedsFrom(c.from, c.seeds);
                const item = { key: step.place, zone: row.zone, tier: row.tier, setupsDir: path.join(sDir, 'setups'), prices: runner.searchPrices(sReq, sDir) ?? opts.defaultPrices, ops: result.confirmation?.ops ?? [] };
                const look = await runLook(id, L, `close-${step.role}-${step.searchId}`, { ...base, seeds, hours: c.hours, items: [item], cacheFrom: [path.join(sDir, 'runs.jsonl')], confirmOffset: c.from - 1 });
                if (!look) { L.stop = true; continue; }
                rec = foldStep(rec, step, { ...look.figures[step.place], runsMade: look.runsMade, runsReused: look.runsReused });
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

    // body: { request (the window's search request: setups, options, goal, levers, budgets, ...), places? ([{ zone, tier }], default every place
    // of the request's Rules switch), survivalLevers? (default SURVIVAL_LEVERS), threshold? (deaths per player-hour, default the placeholder) }.
    function start(body) {
        if (!body?.request || !Array.isArray(body.request.setups) || !body.request.setups.length) throw new Error('request: the search request, with its setups');
        const a = active();
        if (a) return { status: 409, body: { error: 'a run of places is running', places: a } };
        if (runner.running()) return { status: 409, body: { error: 'a search is running', running: runner.running() } };
        if (Number.isNaN(deathsLimitOf(body))) return { status: 400, body: { error: 'the deaths limit must be empty (no limit) or a positive number' } };
        const id = placesId(body), d = dirOf(id);
        const old = load(id);
        if (old?.state === 'done') return { status: 200, body: { id } };
        if (!old) {
            mkdirSync(d, { recursive: true });
            const req = body.request, rules = req.rules ?? req.options?.rules ?? 'live';
            writeFileSync(path.join(d, 'request.json'), JSON.stringify(body));
            runner.writeSetups(req.setups, path.join(d, 'setups'));
            const places = body.places ?? placeList(gameMapFor('actionDetailMap', rules === 'test' ? 'test' : 'live'));
            const confirm = confirmOf(req);
            save(id, { ...newRecord({ id, goal: req.goal ?? 'profit', players: req.setups.length, places, levers: req.levers ?? ['equip'], survivalLevers: body.survivalLevers ?? SURVIVAL_LEVERS, deathsLimit: deathsLimitOf(body), confirm }), ...(req.options?.cowbells === true ? { cowbells: true } : {}), state: 'running', step: null });
        }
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
        if (!parties.has(id)) { const f = path.join(dirOf(id), 'request.json'); parties.set(id, (existsSync(f) && readJson(f).request?.setups) || null); }
        return { ...st, setups: parties.get(id) };
    }

    // Stop on a running run: the step running now is stopped (its look or search keeps its runs) and the run is stopped. Stop on a stopped one resumes it.
    function stop(id) {
        const L = live.get(id);
        if (L) { L.stop = true; L.child?.stop(); if (L.searchId) runner.stopSearch(L.searchId); return { status: 200, body: { id, stopping: true } }; }
        const st = status(id);
        if (st?.state !== 'stopped') return { status: 409, body: { error: 'not running', state: st?.state ?? null } };
        const r = start(readJson(path.join(dirOf(id), 'request.json')));
        return r.status === 200 ? { status: 200, body: { id, resumed: true } } : r;
    }

    // Search anyway (a dropped place, or one that dies at the deaths limit): it gets the full search; a finished run goes on for it.
    function anyway(id, key) {
        const rec = load(id);
        if (!rec) return { status: 404, body: { error: 'no such run of places' } };
        const next = forcePlace(rec, key);
        if (live.has(id)) return { status: 409, body: { error: 'running: stop it first, or wait for it to end', busy: true } };
        if (next.phase === 'places' && rec.state === 'done') next.state = 'stopped';
        save(id, next);
        return next.state === 'stopped' ? stop(id) : { status: 200, body: { id } };
    }

    const list = () => readdirSync(dir).filter((d) => /^[0-9a-f]{12}$/.test(d) && existsSync(recFile(d))).map((d) => { const s = status(d); return { id: d, state: s.state, goal: s.goal, home: s.home, updated: s.updated }; }).sort((a, b) => (a.updated < b.updated ? 1 : -1));
    const close = () => { for (const L of live.values()) { L.stop = true; L.child?.stop(); } };
    return { start, status, shown, stop, anyway, list, active, close, live };
}

export { placeKey };
