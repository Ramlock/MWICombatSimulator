// The places look (tools/whatif/places.mjs): the base party, with given changes applied, at each of a list of places, on given seeds and hours; one
// figure per place (places.mjs figureOf: the goal's mean and range, deaths per player-hour). The Node shell the runner forks for a run of places'
// first, second and closing looks (tools/whatif/runner/places-job.mjs). Runs go through the search's own run processes (node-shell.mjs
// createNodePool, batch.mjs) on every core at the lowest priority, keyed by the search's own run key (runkey.mjs) and kept in <out>/runs.jsonl, so a
// look that is stopped resumes, and a closing look reads the runs of its search's confirmation (`cacheFrom`) instead of running them again.
// Code doc: docs/codebase/whatif-places.md.
//
// Usage: node tools/whatif/look.mjs --out <dir> --spec <look.json> [--rules live|test] [--synthetic <scenario.json>]
//   spec  { goal, players (how many), seeds: [..], hours, comdrop, comexp, moopass, seals, cowbells, cacheFrom: [runs.jsonl ..],
//           items: [{ key, zone, tier, setupsDir, prices, ops }] }
// Writes <out>/look.json { figures: { <key>: figure }, runsMade, runsReused, seconds } and <out>/progress.json; with an IPC channel it sends
// { type: 'progress', progress } and reads 'stop' (no new runs, the runs in flight dropped; exit code 3, the same command resumes).
import os from 'node:os';
import path from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
import { parseFlags, makeArg } from './options.mjs';
import { readParty } from './variants.mjs';
import { createNodeStore, createNodePool, listenToRunner, sha1, tellRunner } from './node-shell.mjs';
import { writeWhole } from './files.mjs';
import { runOptions, keyOptionsOf, runKey } from './runkey.mjs';
import { simVersion } from './simversion.cjs';
import { priceRun } from './engine.mjs';
import { RULES } from './gameData.mjs';
import { figureOf } from './places.mjs';
import { loadScenario, createSyntheticPool } from './synthetic.mjs';

const arg = makeArg(parseFlags(process.argv.slice(2)));
const OUT = arg('out'), spec = JSON.parse(readFileSync(arg('spec'), 'utf8'));
if (!OUT) throw new Error('--out required');
mkdirSync(OUT, { recursive: true });
os.setPriority(os.constants.priority.PRIORITY_LOW); // every run process takes this priority (createNodePool)
const t0 = Date.now();
const store = createNodeStore(OUT, (spec.cacheFrom ?? []).join(','));
const cache = new Map(); // key#seed -> { hours, byHours }
for (const r of store.load()) {
    const id = r.key + '#' + r.seed, prev = cache.get(id);
    if (prev && prev.hours >= r.hours) continue;
    cache.set(id, { hours: r.hours, byHours: Object.fromEntries(r.checkpoints.map((cp) => [Math.round(cp.simHours), cp])) });
}
const version = arg('synthetic', null) ? null : simVersion(); // in the run keys, as the search's (optimize.mjs)
const parties = new Map(); // setupsDir -> setups
const partyOf = (dir) => { if (!parties.has(dir)) parties.set(dir, readParty(dir)); return parties.get(dir); };
const want = []; // { item, seed, key, task }
for (const it of spec.items) {
    const options = runOptions({ comdrop: spec.comdrop ?? 20, comexp: spec.comexp ?? 20, moopass: spec.moopass, seals: spec.seals, tier: it.tier, zone: it.zone, cowbells: spec.cowbells }, it.prices);
    const key = runKey(sha1, partyOf(it.setupsDir), it.ops ?? [], keyOptionsOf(options, RULES, version));
    for (const seed of spec.seeds) want.push({ item: it, seed, key, task: { variant: key, ops: it.ops ?? [], seed, options, setupsDir: it.setupsDir, tag: 'look', h: spec.hours, checkpoints: [spec.hours] } });
}
const have = (w) => cache.get(w.key + '#' + w.seed)?.byHours[spec.hours];
const todo = want.filter((w) => !have(w)), reused = want.length - todo.length;
const progress = { stage: 'look', runsDone: 0, runsPlanned: todo.length, runsReused: reused, elapsedSeconds: 0 };
const report = () => { progress.elapsedSeconds = Math.round((Date.now() - t0) / 1000); writeWhole(path.join(OUT, 'progress.json'), JSON.stringify(progress), { passing: true }); tellRunner({ type: 'progress', progress }); };
report();
// --synthetic <scenario.json> (test tooling, tools/whatif/synthetic.mjs): the runs are answered from the scenario, the rest is real.
const pool = arg('synthetic', null) ? createSyntheticPool(loadScenario(arg('synthetic')), { confirmOffset: Number(spec.confirmOffset ?? 10000) }) : createNodePool();
let stopped = false;
listenToRunner(() => { stopped = true; pool.kill(); }); // its 'stop', or the runner gone
let next = 0;
const lane = async () => {
    while (!stopped && next < todo.length) {
        const w = todo[next++];
        const res = await pool.run(w.task);
        if (res === null) return; // ended by a stop: not stored
        const rec = { key: res.variant, seed: res.seed, hours: spec.hours, tag: 'look', wallSeconds: res.wallSeconds, checkpoints: res.checkpoints };
        store.put(rec);
        cache.set(rec.key + '#' + rec.seed, { hours: rec.hours, byHours: Object.fromEntries(rec.checkpoints.map((cp) => [Math.round(cp.simHours), cp])) });
        progress.runsDone++; report();
    }
};
await Promise.all(Array.from({ length: Math.max(1, Math.min(os.availableParallelism(), todo.length)) }, lane)); // every core: never a core limit
pool.kill();
if (stopped || want.some((w) => !have(w))) process.exit(3);
// Every run, read or made here, is worth what the item's own prices say (a scenario answers with money, not with drops).
const priced = (it) => (arg('synthetic', null) ? (cp) => cp : priceRun(it.prices, { cowbells: spec.cowbells === true }));
const figures = Object.fromEntries(spec.items.map((it) => [it.key, figureOf(want.filter((w) => w.item === it).map(have).map(priced(it)), spec.goal, spec.players)]));
writeWhole(path.join(OUT, 'look.json'), JSON.stringify({ figures, runsMade: todo.length, runsReused: reused, seconds: (Date.now() - t0) / 1000 }));
if (process.connected) process.disconnect();
