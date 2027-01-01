// The what-if search in the page (src/whatif/pageSearch.mjs) against the Node search, in headless Chrome. Three short searches: a dungeon with an invented party, the
// same with tokens counted as 0 (refused before any run), and the party's planet (read at run time from docs/ground-truth/setups, gitignored; left out with no
// setups). Each runs once in this process on the Node seams and once in the page through the page
// API (IndexedDB store, Web Workers, the worker's probeRun and measureNeed), and must reach the same result (timing fields aside). The Node search runs with no rounds ahead (--ahead 0), so its
// runs are the ones the search's decisions read: the page must hold every one of them with the same figures (it also holds runs made ahead, which depend on timing).
// Then the first search in a second database is reloaded mid-search: after the reload it reads stopped, and Start resumes it from its stored runs (counted
// before and after) to the same result. Figures (printed, not checked): the page's time against Node's, and the main thread's lag during the page search
// (a 20 ms timer chain: how late its ticks came). The page entry is tools/test/page-search/entry.mjs, bundled with the repo's webpack config into a
// scratch folder (never dist/); the page is served on a free loopback port and opened in headless Chrome only.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import webpack from 'webpack';
import { launchChrome } from '../chrome-launcher.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok' : 'FAIL'} ${name}${detail ? ' (' + detail + ')' : ''}`); if (!ok) failed++; };

const E = await import(toUrl(path.join(root, 'tools/whatif/engine.mjs'))); // the loader hooks first
const { readParty } = await import(toUrl(path.join(root, 'tools/whatif/variants.mjs')));
const setups = readParty();
const S = await import(toUrl(path.join(root, 'tools/whatif/node-shell.mjs')));
const { pageSettings } = await import(toUrl(path.join(root, 'src/whatif/pageSearch.mjs')));
const { main } = await import(toUrl(path.join(root, 'tools/whatif/core.mjs')));
const { simVersion } = createRequire(import.meta.url)('../whatif/simversion.cjs'); // the page's bundle gets the same from the repo's webpack config

// A short search: the first player's head +1, that player's food fillings and one food's trigger (so the sim calls run in a worker), few sim hours per run.
const marketplace = JSON.parse(fs.readFileSync(E.DEFAULT_PRICES, 'utf8'));
function bodyOf(setups, options, hours) {
    const p0 = setups[0], food0 = (p0.food?.['/action_types/combat'] || []).find((f) => f && f.itemHrid)?.itemHrid;
    return {
        setups, options: { ...options, marketplace }, goal: 'profit', budgets: { [p0.name]: 1e9 }, players: [p0.name],
        levers: food0 ? ['equip', 'foods', 'triggers'] : ['equip', 'foods'], slots: 'head', maxUp: 1, swaps: false, unitHours: hours, confirmHours: hours, maxRounds: 3,
        lockRule: 'reading', readingStep: 8, leaders: 4, z: 0, ...(food0 ? { probe: '1x1', triggerOwners: food0.split('/').pop() } : {}),
    };
}
// The invented party of the synthetic scenario, at levels that complete the dungeon's runs and fail none.
const invented = JSON.parse(fs.readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8')).players.map((p) => ({ ...p, player: Object.fromEntries(Object.entries(p.player).map(([k, v]) => [k, /Level$/.test(k) ? 1000 : v])) }));
const DEN = { zone: '/actions/combat/chimerical_den', tier: 0 };
const CASES = [
    { name: 'dungeon', body: bodyOf(invented, DEN, 3), made: (r, n) => n >= 16 && !r.refused && r.dungeon?.completed > 0 && r.dungeon.failed === 0 },
    { name: 'dungeon, tokens at 0', body: bodyOf(invented, { ...DEN, tokens: 'zero' }, 3), made: (r, n) => n === 0 && r.refused?.reason === 'keys-over-chests' },
    ...(setups.length ? [{ name: 'party', body: bodyOf(setups, { zone: '/actions/combat/fly', tier: 0 }, 1), made: (r, n) => n > 0 && !r.dungeon }] : []),
];
if (!setups.length) console.log('note: no setups in docs/ground-truth/setups, so the party\'s own search is left out');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'page-search-'));

// ---- Node: the core on the Node seams, in this process (the optimizer's own seams; the prices file holds the same snapshot, the run keys the page's name for it)
async function nodeSearch(body, out) {
    fs.mkdirSync(out, { recursive: true });
    const { settings, data } = pageSettings(body, os.availableParallelism(), simVersion());
    settings.pricesFile = path.join(out, 'marketplace.json');
    // Node's workers read the party from a folder (batch.mjs readParty), the page's get it with the request: the same setups in both.
    settings.setupsDir = path.join(out, 'setups');
    fs.mkdirSync(settings.setupsDir);
    fs.writeFileSync(path.join(settings.setupsDir, 'party.txt'), body.setups.map((s) => s.name).join('\n'));
    for (const s of body.setups) fs.writeFileSync(path.join(settings.setupsDir, s.name + '.json'), JSON.stringify(s));
    settings.flags = { ...settings.flags, ahead: '0' };
    fs.writeFileSync(settings.pricesFile, JSON.stringify(marketplace));
    const nodePool = S.createNodePool(), log = console.log;
    let tNode = performance.now();
    console.log = () => {};
    try {
        await main(settings, { data, store: S.createNodeStore(out, null), pool: nodePool, sink: S.createNodeSink(out), stop: { requested: false, done: false }, hash: S.sha1, sim: { probeRun: E.probeRun, measureNeed: E.measureNeed, measureAbility: E.measureAbility, zoneMonsters: E.zoneMonsters, buildDtos: E.buildDtos, priceRun: E.priceRun(settings.pricesFile), runValue: (zone, tier, { cowbells }) => E.dungeonRun(zone, tier, E.loadPrices(settings.pricesFile, { cowbells })).perRun } });
    } finally { console.log = log; nodePool.kill(); }
    tNode = (performance.now() - tNode) / 1000;
    const runs = path.join(out, 'runs.jsonl');
    return { seconds: tNode, result: JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')), text: fs.existsSync(runs) ? fs.readFileSync(runs, 'utf8') : '' };
}
// A search's runs as id -> hours (the longest kept, as the core keeps it).
const runIds = (text) => { const m = new Map(); for (const l of text.split('\n')) if (l.trim()) { const r = JSON.parse(l), id = r.key + '#' + r.seed; m.set(id, Math.max(m.get(id) ?? 0, r.hours)); } return m; };
// The figures of a search's runs: id -> its checkpoints.
const figures = (text) => new Map(text.split('\n').filter((l) => l.trim()).map((l) => { const r = JSON.parse(l); return [r.key + '#' + r.seed, JSON.stringify(r.checkpoints)]; }));
// How many of the Node search's runs `text` does not hold with the same figures.
const missing = (node, text) => { const m = figures(text); return [...figures(node.text)].filter(([id, v]) => m.get(id) !== v).length; };
const AHEAD_ONLY = ['.round.simHours', '.round.simHoursAll']; // the last round's simulated hours count the runs made ahead
// The paths where two results differ, timing fields aside. Two numbers are the same within ROUNDING, relative: the t multiplier of a margin (rounds.mjs tMult) goes through
// Math.log and Math.exp, whose last digit is the engine's own, and the browser and Node are two engines. The runs themselves are compared exactly (missing).
const IGNORE = /timing|elapsed|seconds|wall/i, ROUNDING = 1e-9;
const rounded = { n: 0, max: 0 }; // the numbers that were not the same to the last digit: how many, the largest relative difference
const sameNumber = (a, b) => { if (typeof a !== 'number' || typeof b !== 'number') return false; const r = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)); if (!(r <= ROUNDING)) return false; rounded.n++; rounded.max = Math.max(rounded.max, r); return true; };
// skip: paths also set aside (a resumed search's per-call figures: round.simHours counts the sim hours run in this call, core.mjs wallLog, in Node too).
function diff(a, b, skip = [], p = '', acc = []) {
    if (acc.length > 10 || skip.includes(p)) return acc;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) { if (JSON.stringify(a) !== JSON.stringify(b) && !sameNumber(a, b)) acc.push(`${p || '/'} ${JSON.stringify(a)?.slice(0, 40)} / ${JSON.stringify(b)?.slice(0, 40)}`); return acc; }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!IGNORE.test(k)) diff(a[k], b[k], skip, p + '.' + k, acc);
    return acc;
}

for (const [i, c] of CASES.entries()) { c.node = await nodeSearch(c.body, path.join(tmp, 'node' + i)); c.nodeRuns = runIds(c.node.text); }

// ---- The page
let bodyText = ''; // the body /body.json answers: the case on now
const bundleDir = path.join(tmp, 'bundle');
const base = createRequire(import.meta.url)('../../webpack.config.js');
const compiler = webpack({ ...base, entry: path.join(root, 'tools/test/page-search/entry.mjs'), output: { ...base.output, path: bundleDir, clean: true }, plugins: base.plugins.filter((p) => p.definitions), devtool: false });
const stats = await new Promise((res, rej) => compiler.run((e, s) => { compiler.close(() => {}); if (e) rej(e); else if (s.hasErrors()) rej(new Error(s.toString({ all: false, errors: true }))); else res(s); }));
const mainFile = stats.toJson({ all: false, assets: true, chunks: true }).assetsByChunkName.main.find((f) => f.endsWith('.js'));
const html = `<!doctype html><meta charset=utf-8><title>search</title><script src="/${mainFile}"></script>`;
const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(html); }
    if (p === '/body.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(bodyText); }
    const f = path.join(bundleDir, p.slice(1));
    if (!f.startsWith(bundleDir) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('.json') ? 'application/json' : 'text/javascript' });
    fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = await launchChrome({ userDataDir: path.join(tmp, 'profile'), commandTimeoutMs: 600000 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const ready = async () => { for (let i = 0; i < 100 && (await js('typeof window.go').catch(() => '')) !== 'function'; i++) await sleep(200); };
    const until = async (cond, ms = 3600000) => { const t = Date.now(); for (;;) { const v = await js('window.run && { state: run.state, runsDone: run.runsDone, error: run.error }'); if (cond(v)) return v; if (Date.now() - t > ms) throw new Error('timed out: ' + JSON.stringify(v)); await sleep(100); } };
    await page.send('Page.navigate', { url });
    await ready();

    // 1. Each whole search through the page API, the main thread's lag watched meanwhile.
    for (const [i, c] of CASES.entries()) {
        const { node, nodeRuns } = c, db = 'a' + i;
        bodyText = JSON.stringify(c.body);
        check(`${c.name}: the Node search went as this case is meant to`, c.made(node.result, nodeRuns.size), `${nodeRuns.size} runs, refused ${JSON.stringify(node.result.refused ?? null)}, dungeon ${JSON.stringify(node.result.dungeon ? { completed: node.result.dungeon.completed, failed: node.result.dungeon.failed } : null)}`);
        await js('lag.start()');
        const started = await js(`go('${db}')`);
        check(`${c.name}: start answers { id }, the runner's id for this request`, /^[0-9a-f]{12}$/.test(started.id || ''), JSON.stringify(started));
        const end = await until((v) => v && v.state !== 'running');
        const lag = await js('lag.stop()');
        check(`${c.name}: the page search ends done`, end.state === 'done', JSON.stringify(end));
        const run = await js('({ seconds: run.seconds, polls: run.polls, result: run.result })');
        const text = await js(`runsOf('${db}', ${JSON.stringify(started.id)})`) ?? '', pageRuns = runIds(text);
        check(`${c.name}: the page search holds every run the Node search read, with the same figures`, missing(node, text) === 0 && (nodeRuns.size > 0 || pageRuns.size === 0), `${pageRuns.size} page, ${nodeRuns.size} Node, ${missing(node, text)} missing or different`);
        const d = run.result ? diff(node.result, run.result, AHEAD_ONLY) : ['no result'];
        check(`${c.name}: the page's result equals Node's (timing fields aside)`, d.length === 0, d.join(', '));
        console.log(`figure: ${c.name}: numbers equal but for rounding so far: ${rounded.n}, largest relative difference ${rounded.max.toExponential(1)}`);
        console.log(`figure: ${c.name}: speed: page ${run.seconds.toFixed(1)} s, Node ${node.seconds.toFixed(1)} s (page / Node = ${(run.seconds / node.seconds).toFixed(2)}), ${pageRuns.size} runs in the page, ${nodeRuns.size} in Node`);
        console.log(`figure: ${c.name}: main-thread lag during the page search (ms late on a 20 ms timer, ${lag.n} ticks): p50 ${(lag.p50 ?? 0).toFixed(1)}, p95 ${(lag.p95 ?? 0).toFixed(1)}, p99 ${(lag.p99 ?? 0).toFixed(1)}, max ${(lag.max ?? 0).toFixed(1)}`);
        c.id = started.id;
    }

    // 2. A reload mid-search, then Start: the search resumes from IndexedDB.
    const { node, nodeRuns, id } = CASES[0];
    bodyText = JSON.stringify(CASES[0].body);
    await js(`go('b')`);
    const stopAt = Math.max(1, Math.floor(nodeRuns.size * 0.4));
    let mid = 0;
    for (const t = Date.now(); Date.now() - t < 3600000; await sleep(100)) { mid = await js(`countRuns('b', ${JSON.stringify(id)})`); if (mid >= stopAt || (await js('run.state')) !== 'running') break; }
    await page.send('Page.reload');
    await sleep(500);
    await ready();
    const before = await js(`countRuns('b', ${JSON.stringify(id)})`);
    const state = await js(`stateOf('b', ${JSON.stringify(id)})`);
    check('after the reload the search reads stopped, with runs stored', state === 'stopped' && before > 0 && before < nodeRuns.size, `state ${state}, ${before} of ${nodeRuns.size} runs stored`);
    await js(`go('b')`);
    const endB = await until((v) => v && v.state !== 'running');
    const after = await js(`countRuns('b', ${JSON.stringify(id)})`), textB = await js(`runsOf('b', ${JSON.stringify(id)})`);
    const runB = await js('({ result: run.result })');
    check('Start resumes it from the store: it ends done, holding every run the Node search read', endB.state === 'done' && after >= before && missing(node, textB) === 0, `before ${before}, after ${after}, Node ${nodeRuns.size}`);
    const dB = runB.result ? diff(node.result, runB.result, AHEAD_ONLY) : ['no result'];
    check('the resumed search\'s result equals Node\'s (timing fields and this call\'s round.simHours aside)', dB.length === 0, dB.join(', '));
    console.log(`figure: reload: ${before} runs stored before the reload, ${after} after the resumed search (${after - before} made after it)`);
} finally {
    await chrome.close();
    server.close();
}
console.log(failed ? `FAIL ${failed}` : 'PASS');
process.exit(failed ? 1 : 0);
