// What-if runner (delivery design sections 3 and 10): a local web server on the loopback address that answers the
// search interface under /api/ for the public page (PAGE_ORIGIN; it serves no page of its own), and runs the optimizer (tools/whatif/optimize.mjs) at
// the lowest priority on every core (the server itself runs below normal, one step above). Code doc: docs/codebase/whatif-runner.md.
//
// Usage: node tools/whatif/runner/server.mjs [--port 8787] [--results <dir>] [--demo-runs <runs.jsonl>] [--demo-prices <marketplace.json>] [--synthetic <scenario.json>]
//   --port 0 picks a free port. --results defaults to <home>/MWI-WhatIf/results (never inside the repo).
//   --demo-runs: that run file is read into every search's run store (the optimizer's --cache-from); --demo-prices: that price snapshot
//   replaces the request's own. Both are off by default and meant for showing a search from saved runs.
//
// Interface (JSON over HTTP):
//   GET  /api/version              { runner, engine, api }: api is the request and answer format (RUNNER_API, src/whatif/runnerLink.mjs)
//   POST /api/search               body { setups, options: { zone, tier, comdrop, comexp, prices | marketplace }, goal, budgets,
//                                  levers, players, stages, keep, export?, ...the optimizer's own flags without the
//                                  dashes }; answer { id }. One search at a time: 409 { error, running } otherwise.
//                                  The id is a hash of the request and of the simulation's version (simversion.cjs), so the same request again resumes its run
//                                  store, and after an update that changed the simulation it is a new search.
//   GET  /api/search/<id>[?since=<n>]  { state: running|stopped|done|error, progress, error?, result?, partial?, partialVersion?, round?, roundVersion? }; a running
//                                  search carries its report so far (partial) and its version only when newer than `since`, and the latest
//                                  search round (round, roundVersion) the same way (one counter, one `since`)
//   POST /api/search/<id>/stop     stops it (exit code 3, run store kept); on a stopped search, resumes it: { id, resumed }, another id when the stopped
//                                  search is of another version of the simulation (its request starts afresh, its own folder and report stay)
//   GET  /api/results              earlier searches, finished and stopped, newest first: [{ id, finished, goal, players, stopped? }]
//   GET  /api/results/<id>         one result.json, or a stopped search's partial.json, with `request` (requestShown) when its request.json is there
//   Every status above carries `request` too (requestShown: goal, zone, tier, budgets, players, levers, maxPayback; the window's summary bar)
//   GET  /api/results/<id>/rounds  the saved search's round records (rounds.jsonl as one array; the live status carries `rounds` the same way)
//   POST /api/places               body { request (a /api/search body), places?, survivalLevers?, threshold? }: a run of places (places-job.mjs); answer { id }.
//                                  One at a time, and no window search while it runs (409 { error, places }); the same body again resumes it.
//   GET  /api/places               runs of places, newest first: [{ id, state, goal, home, updated }]
//   GET  /api/places/<id>          its record (places.mjs) with { state: running|stopped|done|error, step, live: { searchId, progress } | null }
//   POST /api/places/<id>/stop     stops it (the look or search running now keeps its runs); on a stopped run, or one that failed, resumes it
//   POST /api/places/<id>/anyway   body { place: '<zone>#<tier>' }: search a dropped place anyway
//   POST /api/gear                 body { request, levers? }: a run in level 95 gear (gear-job.mjs); answer { id }. The same rules as a run of places, and one of the two at a time
//                                  (409 { error, places | gear }); 400 { error, noWeapon: [names] } when a searched player has no weapon.
//   GET  /api/gear, /api/gear/<id>, POST /api/gear/<id>/stop   as for places; the record is tools/whatif/gearrun.mjs's
// Who may ask: the Host must be the loopback address and port, and an Origin, when there is one, must be exactly the public page's
// (PAGE_ORIGIN) or the runner's own loopback one; anything else is refused with 403. An allowed Origin gets the CORS headers, and OPTIONS its preflight answer.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fork, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMarketplace } from '../../../src/marketplace.mjs';
import { PAGE_ORIGIN, PAGE_URL, RUNNER_API, RUNNER_PORT } from '../../../src/whatif/runnerLink.mjs';
import { loadScenario, applyScenarioToRequest } from '../synthetic.mjs';
import { createPlacesJob } from './places-job.mjs';
import { createGearJob } from './gear-job.mjs';
import { simVersion } from '../simversion.cjs';
import { readJsonOr, readLines, writeWhole } from '../files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..', '..');
const OPTIMIZER = path.join(ROOT, 'tools', 'whatif', 'optimize.mjs');
const PRICES_DIR = path.join(ROOT, 'tools', 'calibration');
export const RUNNER_VERSION = '0.1.0';
export const MARKETPLACE_FILE = 'marketplace.json';
export const DEFAULT_RESULTS = path.join(os.homedir(), 'MWI-WhatIf', 'results');

// The optimizer's flags a request may set (camelCase or dashed). --out, --setups, --export and --prices are set by
// the runner itself; --cache-from is not offered (it reads arbitrary files).
// The rounds options (unit-hours ... confirm-seeds, confirm-hours) are the search's named options; `stages` and `keep` are still accepted and ignored by the search.
const PASS = ['unit-hours', 'first-seeds', 'round-seeds', 'leaders', 'pause-mult', 'coverage', 'reading-step', 'reading-min', 'lock-rule', 'max-rounds', 'confirm-seeds', 'confirm-hours', 'players', 'levers', 'goal', 'stages', 'keep', 'error', 'base-mult', 'z', 'max-up', 'swaps', 'swap-levels', 'sell-down', 'slots', 'only-candidates', 'max-steps', 'max-payback', 'min-gain-pct', 'jobs', 'max-minutes', 'confirm-seed-offset', 'skill-up', 'skill-left', 'charms', 'house-rooms', 'house-up', 'ability-steps', 'book-levels', 'shrine-cap', 'shrine-steps', 'probe', 'trigger-owners', 'trigger-fixed', 'budget', 'comdrop', 'comexp', 'tier', 'zone', 'rules'];
const dashed = (k) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
const RESERVED = new Set(['synthetic', 'setups', 'options', 'budgets', 'export', 'prices', 'marketplace', 'triggerCands', 'trigger-cands']);
const SAFE_NAME = /^[^\\/:*?"<>|\r\n]+$/;

const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
// A search's folder (its runs and result) is named by this id. The foods and drinks levers used to be one lever, `consumables`: a request that
// ticks both hashes in that old form, so a rerun with both ticked finds the old search's folder, runs and result. Foods alone or drinks alone is its own search.
const oldLevers = (levers) => { const i = levers.indexOf('foods'); return i < 0 || !levers.includes('drinks') ? levers : levers.flatMap((l, j) => (j === i ? ['consumables'] : l === 'drinks' ? [] : [l])); };
// `version`: the simulation's (simversion.cjs), so a search made with another version is never resumed or answered as this one's; null (a synthetic scenario) adds nothing.
export const searchId = (body, version = null) => createHash('sha1').update(JSON.stringify(canonical(Array.isArray(body?.levers) ? { ...body, levers: oldLevers(body.levers) } : body)) + (version ?? '')).digest('hex').slice(0, 12);

// The settings of a request the window's summary bar shows (goal, zone and tier, budgets, payback limit, levers): its own fields, never the setups,
// prices or exports. The status of a search and a saved report served by /api/results/<id> carry it as `request` (from the search's request.json).
// simulatedOnly: the party's players the search was told not to search, only when there are any.
const simulatedOnlyOf = (body) => (Array.isArray(body?.players) && Array.isArray(body?.setups) ? body.setups.map((s) => s?.name).filter((n) => !body.players.includes(n)) : []);
export const requestShown = (body) => ({ goal: body?.goal ?? null, zone: body?.options?.zone ?? null, tier: body?.options?.tier ?? null, budgets: body?.budgets ?? {}, players: body?.players ?? Object.keys(body?.budgets ?? {}), levers: body?.levers ?? [], maxPayback: body?.maxPayback ?? null, ...(simulatedOnlyOf(body).length ? { simulatedOnly: simulatedOnlyOf(body) } : {}) });

// A price snapshot by file name, from tools/calibration only (default: the optimizer's own default).
export function pricesPath(name) {
    if (name == null) return null;
    const base = path.basename(String(name));
    const f = path.join(PRICES_DIR, base);
    if (base !== String(name) || !/^marketplace-[\w-]+\.json$/.test(base) || !existsSync(f)) throw new Error(`unknown price snapshot ${name}`);
    return f;
}

// The request as optimizer arguments; writes the setups (and the exporter JSON, the user's trigger candidates) into
// the search's own folder. Throws on a malformed request.
// `demo` (the runner's --demo-runs / --demo-prices, both off by default): { runs: <runs.jsonl path>, prices: <marketplace.json path> }.
// demo.runs is passed as --cache-from (the optimizer reads it into its run store, never writes it); demo.prices replaces the request's
// price snapshot and is used in place (the run keys hold the price file's path relative to the checkout, so saved runs hit only
// when that path is the one they were made with).
// The party's setups as files in `setupsDir` (one <name>.json each, and party.txt in their order): a search's own folder, and a run of places' base.
export function writeSetups(setups, setupsDir) {
    if (!Array.isArray(setups) || !setups.length || setups.some((s) => !s || typeof s.name !== 'string' || !SAFE_NAME.test(s.name) || !s.player)) throw new Error('setups: a list of setups, each with a name and a player');
    mkdirSync(setupsDir, { recursive: true });
    for (const s of setups) writeWhole(path.join(setupsDir, s.name + '.json'), JSON.stringify(s));
    writeWhole(path.join(setupsDir, 'party.txt'), setups.map((s) => s.name).join('\n') + '\n');
}

// The price snapshot file a request uses in folder `outDir`, or null for the optimizer's own default. The window's market snapshot (delivery design
// section 3) is saved once in the folder and used from there; a resume finds it and keeps it (the run cache's key holds the price file, so it must
// not change). A run of places' closing look reads a search's prices the same way, so its run keys are the search's.
export function searchPrices(body, outDir, demo = {}) {
    const market = body.options?.marketplace;
    if (demo.prices) return demo.prices;
    if (market != null) {
        if (body.options.prices != null) throw new Error('options: prices or marketplace, not both');
        if (!isMarketplace(market)) throw new Error('options.marketplace: the marketplace.json body, { marketData, timestamp }');
        const f = path.join(outDir, MARKETPLACE_FILE);
        if (!readJsonOr(f)) writeWhole(f, JSON.stringify(market)); // not there, or cut: the request's own again
        return f;
    }
    return body.options?.prices != null ? pricesPath(body.options.prices) : null;
}

export function buildArgs(body, outDir, demo = {}) {
    if (!body || typeof body !== 'object') throw new Error('body must be a JSON object');
    const setups = body.setups, setupsDir = path.join(outDir, 'setups');
    writeSetups(setups, setupsDir);
    const args = ['--out', outDir, '--setups', setupsDir, '--low-priority'];
    const flags = { ...(body.options || {}), ...body };
    if (demo.runs) args.push('--cache-from', demo.runs);
    const prices = searchPrices(body, outDir, demo);
    if (prices) args.push('--prices', prices);
    if (body.budgets != null) {
        if (typeof body.budgets !== 'object') throw new Error('budgets: { "<player>": <coin> }');
        const list = Object.entries(body.budgets).map(([p, v]) => { if (!SAFE_NAME.test(p) || p.includes(',') || p.includes('=') || !(Number(v) >= 0)) throw new Error(`budgets: bad entry ${p}`); return `${p}=${Number(v)}`; });
        if (list.length) args.push('--budgets', list.join(','));
    }
    // export: the old single character export (an object with its `name`) or a map { "<player name>": that player's export }; written as it comes.
    if (body.export != null && (typeof body.export !== 'object' || Array.isArray(body.export))) throw new Error('export: a character export object, or { "<player name>": <export> }');
    if (body.export != null) { const f = path.join(outDir, 'export.json'); writeWhole(f, JSON.stringify(body.export)); args.push('--export', f); }
    const tc = body.triggerCands ?? body['trigger-cands'];
    if (tc != null) { const f = path.join(outDir, 'trigger-cands.json'); writeWhole(f, JSON.stringify(tc)); args.push('--trigger-cands', f); }
    if (body.players == null) args.push('--players', setups.map((s) => s.name).join(','));
    for (const [k, v] of Object.entries(flags)) {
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

// Starts the optimizer for one search at the lowest priority: set right after the fork (the runner's own server is one step above, below
// normal), and by the optimizer's own --low-priority. Every log line is timestamped into <out>/log.txt.
export function forkOptimizer(args, outDir) {
    const log = createWriteStream(path.join(outDir, 'log.txt'), { flags: 'a' });
    const stamp = (src) => (buf) => { for (const l of String(buf).split(/\r?\n/).filter(Boolean)) log.write(`${new Date().toISOString()} ${src} ${l}\n`); };
    const c = fork(OPTIMIZER, args, { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    try { os.setPriority(c.pid, os.constants.priority.PRIORITY_LOW); } catch { /* it exited already */ }
    let tail = '';
    c.stdout.on('data', stamp('out'));
    c.stderr.on('data', (b) => { tail = (tail + b).slice(-4000); stamp('err')(b); });
    const handle = {
        pid: c.pid,
        onProgress: null, onPartial: null, onRound: null, onExit: null,
        stop: () => { if (c.connected) c.send('stop'); },
        done: (mode) => { if (c.connected) c.send({ done: mode }); }, // the race stage running now ends after its round: 'accept' or 'skip'
    };
    c.on('message', (m) => { if (m?.type === 'progress') handle.onProgress?.(m.progress); else if (m?.type === 'partial') handle.onPartial?.(m.result); else if (m?.type === 'round') handle.onRound?.(m.round); });
    c.on('exit', (code) => { log.end(); handle.onExit?.(code, tail); });
    return handle;
}

// The runner's commit: the build's own stamp (VERSION.txt at the root of an unpacked build or zip: "node v<version>; engine <hash>; commit <short sha>"); git
// is asked only when there is no stamp (a checkout), so an unpacked build inside some other repository never names that repository's commit.
export function buildCommit(root = ROOT) {
    try { const m = /commit ([0-9a-f]{4,40})/.exec(readFileSync(path.join(root, 'VERSION.txt'), 'utf8')); if (m) return m[1]; } catch { /* no stamp */ }
    if (existsSync(path.join(root, 'VERSION.txt'))) return null; // a stamp that names no commit: never fall back to the surrounding repository
    try { return execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim() || null; } catch { return null; }
}

// The simulator this runner was built with, named by its page's bundle hash (bundle.<hash>.js): the build's stamp, written by build-zip.ps1 from
// the same commit's dist/index.html. A checkout has no stamp: its committed dist/ names the hash. 'unknown' when neither does.
export function buildEngine(root = ROOT) {
    const read = (f, re) => { try { return re.exec(readFileSync(path.join(root, f), 'utf8'))?.[1] ?? null; } catch { return null; } };
    if (existsSync(path.join(root, 'VERSION.txt'))) return read('VERSION.txt', /engine ([0-9a-f]+)/) ?? 'unknown';
    return read('dist/index.html', /bundle\.([0-9a-f]+)\.js/) ?? 'unknown';
}

// opts: { resultsDir, engine (default buildEngine), simVersion (default the version of the files here; null with a synthetic scenario), launch(args, outDir) -> handle (default forkOptimizer), lowPriority (default true) }.
// Returns { server, listen(port, host) -> Promise<url> }.
export function createRunner(opts = {}) {
    const resultsDir = path.resolve(opts.resultsDir || DEFAULT_RESULTS);
    const launch = opts.launch || forkOptimizer;
    const synthFile = opts.synthetic ? path.resolve(opts.synthetic) : null, scenario = synthFile ? loadScenario(synthFile) : null; // the runner's --synthetic <scenario.json>
    mkdirSync(resultsDir, { recursive: true });
    // The web server itself runs one step above the searches (below normal), so the window's requests are answered while every core is busy; the
    // optimizer it forks is set to the lowest at once (forkOptimizer), and its run processes take the optimizer's.
    if (opts.lowPriority !== false) os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
    const commit = buildCommit();
    const version = { runner: RUNNER_VERSION + (commit ? '+' + commit : ''), engine: opts.engine ?? buildEngine(), api: RUNNER_API };
    const simNow = opts.simVersion !== undefined ? opts.simVersion : scenario ? null : simVersion();
    const searches = new Map(); // id -> { state, progress, error, handle }
    let running = null;
    let port = null;
    let partialSeq = 0; // the version of the live report: one counter for the runner, up with every snapshot, so a new search is always newer than what a window saw

    const dirOf = (id) => { if (!/^[0-9a-f]{12}$/.test(id)) throw Object.assign(new Error('bad id'), { status: 404 }); return path.join(resultsDir, id); };
    // A file of a search's folder that is not whole (files.mjs) counts as not there: a cut result.json is no finished search, its request runs again.
    const resultOf = (dir) => readJsonOr(path.join(dir, 'result.json'));
    // `since`: the live report's version the caller has; the running status carries the latest snapshot (`partial`, `partialVersion`) only
    // when it is newer (the report is big once the each-change-alone table is in it).
    // The settings the search was asked with (requestShown), from its request.json; null for a folder with none.
    const requestOf = (dir) => { const body = readJsonOr(path.join(dir, 'request.json')); return body && requestShown(body); };
    function status(id, since = 0) {
        const dir = dirOf(id), s = searches.get(id);
        const progress = s?.progress ?? readJsonOr(path.join(dir, 'progress.json'));
        const request = s?.request ?? requestOf(dir);
        const st = statusOf(since, dir, s, progress, request);
        return st && request ? { ...st, request } : st;
    }
    function statusOf(since, dir, s, progress, request) {
        // The search rounds (`round`, the latest round record, `roundVersion`) are served the same way, on the same counter and the same `since`.
        // `rounds`: every finished round record newer than `since`, in order (the chart's history; a provisional first look is never kept). A poll that
        // came late gets all the rounds it missed, not only the latest.
        const newer = (s?.rounds ?? []).filter((x) => x.v > since).map((x) => x.r);
        if (s?.state === 'running') return { state: 'running', progress, ...(s.partial && s.partialVersion > since ? { partial: s.partial, partialVersion: s.partialVersion } : {}), ...(s.round && s.roundVersion > since ? { round: s.round, roundVersion: s.roundVersion } : {}), ...(newer.length ? { rounds: newer } : {}) };
        const result = resultOf(dir);
        if (result) return { state: 'done', progress, result };
        if (s?.state === 'error') return { state: 'error', progress, error: s.error };
        if (request) return { state: 'stopped', progress };
        return null;
    }
    // The run of several searches going on now (a run of places, a run in level 95 gear), as the 409 body that names it; null for none. `but`: a kind left out.
    const jobRunning = (but) => { for (const [kind, job, what] of [['places', places, 'a run of places'], ['gear', gear, 'a run in level 95 gear']]) if (kind !== but && job.active()) return { error: `${what} is running`, [kind]: job.active() }; return null; };
    // fromJob: a search such a run starts (its request is final: the scenario is already in it); any other search waits for the run.
    function start(body0, fromJob = false) {
        // --synthetic (test tooling): the scenario's party and prices replace the window's request, the optimizer is told to answer its runs from the scenario.
        const body = scenario && !fromJob ? applyScenarioToRequest(body0, scenario) : body0;
        if (running) return { status: 409, body: { error: 'a search is running', id: running, running } }; // the window reads id
        if (!fromJob && jobRunning()) return { status: 409, body: jobRunning() };
        const id = searchId(body, simNow), dir = dirOf(id);
        if (resultOf(dir)) return { status: 200, body: { id } }; // finished already
        mkdirSync(dir, { recursive: true });
        const args = buildArgs(body, dir, { runs: opts.demoRuns, prices: opts.demoPrices });
        writeWhole(path.join(dir, 'request.json'), JSON.stringify(body));
        const s = { state: 'running', progress: { stage: 'start', candidatesLeft: null, runsDone: 0, runsPlanned: 0, secondsPerRun: null, etaSeconds: null }, error: null, request: requestShown(body), waiters: [] };
        searches.set(id, s);
        running = id;
        if (scenario) args.push('--synthetic', synthFile);
        s.handle = launch(args, dir);
        s.handle.onProgress = (p) => { s.progress = p; };
        s.handle.onPartial = (r) => { s.partial = r; s.partialVersion = ++partialSeq; };
        s.rounds = []; // the finished round records of this run, each with its version: { v, r }
        s.handle.onRound = (r) => { s.round = r; s.roundVersion = ++partialSeq; if (!r.provisional) s.rounds.push({ v: s.roundVersion, r }); };
        s.handle.onExit = (code, tail) => {
            running = null;
            if (code === 0 && resultOf(dir)) s.state = 'done';
            else if (code === 3) s.state = 'stopped';
            else { s.state = 'error'; s.error = `optimizer exited ${code}: ${String(tail || '').split(/\r?\n/).filter((l) => l.trim() && !/^\s+at |^Node\.js v/.test(l)).slice(-4).join(' | ')}`; }
            for (const w of s.waiters.splice(0)) w(endOf(id));
        };
        return { status: 200, body: { id } };
    }
    // How a search ended, for a run that waits on it: { state, result? (done), error? }.
    const endOf = (id) => { const st = status(id); return { state: st?.state ?? 'error', ...(st?.result ? { result: st.result } : {}), ...(st?.error ? { error: st.error } : {}) }; };
    const waitSearch = (id) => { const s = searches.get(id); return s?.state === 'running' ? new Promise((r) => s.waiters.push(r)) : Promise.resolve(endOf(id)); };
    const seams = {
        simVersion: simNow, startSearch: (b) => start(b, true), waitSearch, stopSearch: (id) => searches.get(id)?.handle.stop(), searchDir: dirOf,
        busy: (own) => jobRunning(own) ?? (running ? { error: 'a search is running', running } : null),
        writeSetups, searchPrices: (b, d) => searchPrices(b, d, { prices: opts.demoPrices }),
    };
    const jobOpts = (kind) => ({ dir: path.join(resultsDir, kind), launchLook: opts.launchLook, synthetic: synthFile });
    const places = createPlacesJob(seams, jobOpts('places')), gear = createGearJob(seams, jobOpts('gear'));
    const jobs = { places, gear };

    // The list of earlier searches: finished ones (result.json) and stopped ones (partial.json, what the search got to; entry `stopped: true`),
    // one path for both (savedReport). The search running now is left out (a resumed one still holds its old partial.json). A report is read (in
    // full: it is one JSON) only when it is new or changed since the last list (its size and time), so opening the window does not parse every saved
    // result each time. A folder whose report does not read is left out, the rest is listed.
    const listed = new Map(); // file -> { mtimeMs, size, entry (null: not whole) }
    // The report a search holds, { file, entry (its line in the list) }: its result.json when it finished, else its partial.json when it was stopped; null
    // for neither. One that is not whole is no report, so it hides neither the other file nor the rest of the list.
    const savedReport = (id) => {
        for (const [name, stopped] of [['result.json', false], ['partial.json', true]]) {
            const file = path.join(dirOf(id), name), st = statSync(file, { throwIfNoEntry: false });
            if (!st) continue;
            let seen = listed.get(file);
            if (!seen || seen.mtimeMs !== st.mtimeMs || seen.size !== st.size) {
                const r = readJsonOr(file);
                listed.set(file, seen = { mtimeMs: st.mtimeMs, size: st.size, entry: r && { id, finished: st.mtime.toISOString(), goal: r.goal, players: r.players, ...(stopped ? { stopped: true } : {}) } });
            }
            if (seen.entry) return { file, entry: seen.entry };
        }
        return null;
    };
    // A finished search's round records, from its rounds.jsonl (one JSON line per finished round, in the order the optimizer wrote them; a line that does not
    // parse, such as one cut by a crash, is skipped). A resumed search's file holds the replayed rounds after the first run's: the reader of the history
    // (src/whatif/history.mjs) keeps the last run of each stage.
    function roundsOf(id) {
        return readLines(path.join(dirOf(id), 'rounds.jsonl'));
    }
    function results() {
        if (!existsSync(resultsDir)) return [];
        return readdirSync(resultsDir).filter((d) => /^[0-9a-f]{12}$/.test(d) && d !== running).map((d) => { try { return savedReport(d)?.entry; } catch { return null; } }).filter(Boolean).sort((a, b) => (a.finished < b.finished ? 1 : -1));
    }

    // The Host must be this loopback address and port (no DNS rebinding). An Origin, when the browser sends one, must be one of these whole strings
    // (scheme, host and port; never a prefix, a suffix or a pattern): the public page's, or this runner's own. `null` is not one. Nothing adds to the list.
    const allowedHosts = () => [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
    const allowedOrigins = () => [PAGE_ORIGIN, ...allowedHosts().map((h) => 'http://' + h)];
    const hostAllowed = (req) => allowedHosts().includes(String(req.headers.host || '').toLowerCase());
    const originAllowed = (req) => req.headers.origin === undefined || allowedOrigins().includes(req.headers.origin.toLowerCase());
    const send = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(b); };
    const readBody = (req) => new Promise((resolve, reject) => {
        let n = 0; const parts = [];
        req.on('data', (b) => { n += b.length; if (n > 50e6) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); } else parts.push(b); });
        req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || 'null')); } catch { reject(Object.assign(new Error('body is not JSON'), { status: 400 })); } });
        req.on('error', reject);
    });

    const server = http.createServer(async (req, res) => {
        try {
            if (!hostAllowed(req) || !originAllowed(req)) return send(res, 403, { error: `requests only from ${PAGE_ORIGIN}` });
            // From here on every answer, an error too, can be read by the allowed page that asked.
            if (req.headers.origin !== undefined) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin'); }
            if (req.method === 'OPTIONS' && req.headers.origin !== undefined) {
                res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
                return res.end();
            }
            const url = new URL(req.url, 'http://' + req.headers.host);
            const p = url.pathname;
            let m;
            if (req.method === 'GET' && p === '/api/version') return send(res, 200, version);
            if (req.method === 'POST' && p === '/api/search') {
                if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Content-Type must be application/json' });
                const r = start(await readBody(req));
                return send(res, r.status, r.body);
            }
            if (req.method === 'GET' && (m = /^\/api\/search\/([^/]+)$/.exec(p))) { const s = status(m[1], Number(url.searchParams.get('since')) || 0); return s ? send(res, 200, s) : send(res, 404, { error: 'no such search' }); }
            if (req.method === 'POST' && (m = /^\/api\/search\/([^/]+)\/stop$/.exec(p))) {
                const s = searches.get(m[1]);
                // Stop on a stopped search resumes it from its own request (the window's Resume button); the same
                // request posted to /api/search again does the same.
                if ((!s || s.state !== 'running') && status(m[1])?.state === 'stopped') {
                    const r = start(readJsonOr(path.join(dirOf(m[1]), 'request.json')));
                    return send(res, r.status, r.status === 200 ? { ...r.body, resumed: true } : r.body);
                }
                if (!s || s.state !== 'running') return send(res, 409, { error: 'not running', state: status(m[1])?.state ?? null });
                s.handle.stop();
                return send(res, 200, { id: m[1], stopping: true });
            }
            if (req.method === 'POST' && (m = /^\/api\/search\/([^/]+)\/done$/.exec(p))) {
                const s = searches.get(m[1]);
                if (!s || s.state !== 'running') return send(res, 409, { error: 'not running', state: status(m[1])?.state ?? null });
                const mode = (await readBody(req))?.mode;
                if (mode !== 'accept' && mode !== 'skip') return send(res, 400, { error: 'mode must be accept or skip' });
                s.handle.done(mode);
                return send(res, 200, { id: m[1], done: mode });
            }
            if (req.method === 'GET' && p === '/api/results') return send(res, 200, results());
            if (req.method === 'GET' && (m = /^\/api\/results\/([^/]+)$/.exec(p))) {
                const saved = savedReport(m[1]);
                if (!saved) return send(res, 404, { error: 'no such result' });
                const request = requestOf(dirOf(m[1]));
                return send(res, 200, { ...readJsonOr(saved.file), ...(request ? { request } : {}) });
            }
            // A run of places and a run in level 95 gear answer the same calls, each on its own address.
            if (req.method === 'POST' && (m = /^\/api\/(places|gear)$/.exec(p))) {
                if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Content-Type must be application/json' });
                const b = await readBody(req);
                const r = jobs[m[1]].start(scenario && b?.request ? { ...b, request: applyScenarioToRequest(b.request, scenario) } : b);
                return send(res, r.status, r.body);
            }
            if (req.method === 'GET' && (m = /^\/api\/(places|gear)$/.exec(p))) return send(res, 200, jobs[m[1]].list());
            if (req.method === 'GET' && (m = /^\/api\/(places|gear)\/([^/]+)$/.exec(p))) { const s = jobs[m[1]].status(m[2]); return s ? send(res, 200, s) : send(res, 404, { error: 'no such run' }); }
            if (req.method === 'POST' && (m = /^\/api\/(places|gear)\/([^/]+)\/stop$/.exec(p))) { const r = jobs[m[1]].stop(m[2]); return send(res, r.status, r.body); }
            if (req.method === 'POST' && (m = /^\/api\/places\/([^/]+)\/anyway$/.exec(p))) { const r = places.anyway(m[1], (await readBody(req))?.place); return send(res, r.status, r.body); }
            if (req.method === 'GET' && (m = /^\/api\/results\/([^/]+)\/rounds$/.exec(p))) return savedReport(m[1]) ? send(res, 200, roundsOf(m[1])) : send(res, 404, { error: 'no such result' });
            return send(res, 404, { error: 'no such endpoint' });
        } catch (e) {
            return send(res, e.status || 400, { error: e.message, ...(e.noWeapon ? { noWeapon: e.noWeapon } : {}) });
        }
    });
    return {
        server,
        get running() { return running; },
        get version() { return version; },
        listen: (p = RUNNER_PORT, host = '127.0.0.1') => new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(p, host, () => { port = server.address().port; resolve(`http://${host}:${port}/`); });
        }),
        places, gear,
        close: () => new Promise((r) => { places.close(); gear.close(); for (const s of searches.values()) if (s.state === 'running') s.handle.stop(); server.close(() => r()); server.closeAllConnections?.(); }),
    };
}

// Is the holder of this loopback port one of our runners? Its /api/version answers { runner, engine }; a stranger's server does not.
// Returns that version, or null for a stranger. A runner of ours busy with a search can take seconds to answer (its event loop is
// shared with the search's messages, on a full CPU), so the probe waits up to HOLDER_WAIT_MS for an answer. The wait is only that long
// for a holder that takes the connection and stays silent: a stranger that answers anything (another web server) or refuses the
// connection is decided as soon as it does, and nothing that answers is ever waited on past its answer.
export const HOLDER_WAIT_MS = 10000;
export async function holderVersion(port, wait = HOLDER_WAIT_MS) {
    try {
        const r = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(wait) });
        const j = await r.json();
        return r.ok && typeof j?.runner === 'string' && typeof j?.engine === 'string' ? { runner: j.runner, engine: j.engine } : null;
    } catch { return null; }
}

// Opens the page in the default browser (or in $BROWSER, the usual override: a program that takes the address). Only ever
// called once a runner answers on that address.
export function openBrowser(url) {
    const [cmd, args] = process.env.BROWSER ? [process.env.BROWSER, [url]]
        : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
            : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try { spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref(); } catch { /* no browser to open: the address is printed anyway */ }
}

// Exit codes of a start: 1 = could not start (the port is used by something that is not our runner, or any other failure),
// 3 = a runner of the same version already answers on the port (the page is opened with --open, nothing is started),
// 4 = a runner of another version holds the port (nothing is started, nothing is opened).
export const EXIT_ALREADY_RUNNING = 3;
export const EXIT_OTHER_VERSION = 4;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
    const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
    const open = process.argv.includes('--open');
    const port = Number(arg('port', RUNNER_PORT));
    const r = createRunner({ resultsDir: arg('results', DEFAULT_RESULTS), demoRuns: arg('demo-runs', undefined), demoPrices: arg('demo-prices', undefined), synthetic: arg('synthetic', undefined) });
    const openPage = () => { log(`Opening ${PAGE_URL} in your browser.`); openBrowser(PAGE_URL); };
    let url;
    try { url = await r.listen(port); } catch (e) {
        const held = e.code === 'EADDRINUSE' ? await holderVersion(port) : null;
        if (held) {
            const there = `http://127.0.0.1:${port}/`;
            const fmt = (v) => `runner ${v.runner}, engine ${v.engine}`;
            if (held.runner === r.version.runner && held.engine === r.version.engine) {
                log(`The What-if runner is already running on ${there} (${fmt(held)}).`);
                if (open) openPage();
                process.exit(EXIT_ALREADY_RUNNING);
            }
            log(`A What-if runner of another version is already running on ${there}: ${fmt(held)}. This one is ${fmt(r.version)}. Close that one and start this again. The page is not opened.`);
            process.exit(EXIT_OTHER_VERSION);
        }
        log(e.code === 'EADDRINUSE' ? `EADDRINUSE: port ${port} is used by another program (not the What-if runner).` : `The runner could not start: ${e.message}`);
        process.exit(1);
    }
    log(`What-if runner ${url} (results: ${path.resolve(arg('results', DEFAULT_RESULTS))}, searches at the lowest priority). The page that uses it: ${PAGE_URL}${port === RUNNER_PORT ? '' : `, which looks for a runner on port ${RUNNER_PORT} only`}`);
    if (open) openPage();
}
