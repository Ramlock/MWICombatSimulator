// The line-value measurement of one player (lines.mjs says what is run and why): paired runs of the player's own party, in rounds, on every core at the
// lowest priority. The Node shell the runner forks (tools/whatif/runner/talisman-job.mjs). Its runs go through the search's own run processes
// (tools/whatif/node-shell.mjs createNodePool) under the search's own run key, and are kept in <out>/runs.jsonl: stopped, the same command goes on where it was.
// Code doc: docs/codebase/talisman-planner.md.
//
// Usage: node tools/talisman/values/measure.mjs --out <dir> --spec <spec.json> [--rules live|test] [--synthetic <scenario.json>]
//   spec  { wearer, belt (the talisman belt the wearer has on, or null), cells: [{ cell, line?, grade?, skill?, setupsDir }] (the base first), hours, rounds: [seeds after each round], prices (marketplace.json),
//           zone, tier, comdrop, comexp, moopass, seals, cowbells, decision: null | { limit (days), gain: 'own' | 'party', market (marketplace.json), talismans? } }
// Writes <out>/values.json after every round (lines.mjs has its shape) with { hours, full, early, noStop, runsMade, runsReused, seconds, threadSeconds } and <out>/progress.json:
//   full    every round was run; early: the round the check stopped it at, with the check's figures (wait.mjs); noStop: why no check is made
// With an IPC channel it sends { type: 'progress', progress } and reads 'stop' (exit code 3, the runs in flight dropped).
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
import { parseFlags, makeArg } from '../../whatif/options.mjs';
import { readParty } from '../../whatif/variants.mjs';
import { createNodeStore, createNodePool, listenToRunner, sha1, tellRunner } from '../../whatif/node-shell.mjs';
import { writeWhole } from '../../whatif/files.mjs';
import { runOptions, keyOptionsOf, runKey } from '../../whatif/runkey.mjs';
import { simVersion } from '../../whatif/simversion.cjs';
import { gameMap, RULES } from '../../whatif/gameData.mjs';
import { DEFAULT_PRICES } from '../../whatif/engine.mjs';
import { loadScenario, createSyntheticPool } from '../../whatif/synthetic.mjs';
import { loadRules } from '../rollplan/game-data.mjs';
import { BASE, GAINS, SKILLS, gainsOf } from './lines.mjs';
import { noEarlyStop, settledWait } from './wait.mjs';
import { settledDone } from './done.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FIRST_SEEDS = 2; // after this many seeds a cell whose every run is the base's own run again (a melee line on a mage) gets no more
const arg = makeArg(parseFlags(process.argv.slice(2)));
const OUT = arg('out');
if (!OUT) throw new Error('--out required');
const spec = JSON.parse(readFileSync(arg('spec'), 'utf8')), { wearer, hours, rounds } = spec;
mkdirSync(OUT, { recursive: true });
os.setPriority(os.constants.priority.PRIORITY_LOW); // every run process takes this priority (createNodePool)
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
const t0 = Date.now();

const rules = loadRules({}, { server: RULES }), items = gameMap('itemDetailMap');
const table = JSON.parse(readFileSync(new URL('../../whatif/levelExperienceTable.json', import.meta.url), 'utf8')).table;
const prices = spec.prices ?? DEFAULT_PRICES, pricesKey = path.relative(ROOT, path.resolve(prices)).split(path.sep).join('/');
const options = runOptions({ comdrop: spec.comdrop ?? 20, comexp: spec.comexp ?? 20, moopass: spec.moopass, seals: spec.seals, tier: spec.tier, zone: spec.zone, cowbells: spec.cowbells }, prices);
const synthetic = arg('synthetic', null), keyOptions = keyOptionsOf(options, pricesKey, RULES, synthetic ? null : simVersion());
const parties = new Map(spec.cells.map((c) => [c.cell, readParty(c.setupsDir)]));
const cells = spec.cells.map((c) => ({ ...c, key: runKey(sha1, parties.get(c.cell), [], keyOptions) }));
const wearerSetup = parties.get(BASE).find((s) => s.name === wearer);
const levels = Object.fromEntries(SKILLS.map((s) => [s, Number(wearerSetup.player[s + 'Level']) || 1]));

// A run's record: its two figures, and the wearer's experience an hour by skill. The rest of a run's metrics is not kept.
const store = createNodeStore(OUT, ''), runs = new Map(); // key#seed -> record
for (const r of store.load()) if (r.hours === hours) runs.set(r.key + '#' + r.seed, r);
const have = (c, seed) => runs.get(c.key + '#' + seed);

const pool = synthetic ? createSyntheticPool(loadScenario(synthetic)) : createNodePool();
let stopped = false, runsMade = 0, runsReused = 0;
listenToRunner(() => { stopped = true; pool.kill(); }); // its 'stop', or the runner gone

const none = new Set(), decision = spec.decision ?? null, belt = spec.belt ?? null;
let noStop = noEarlyStop(decision, belt), lastCheck = null, round = 0, secondsPerRun = null;
const open = () => cells.filter((c) => !none.has(c.cell));
const missing = (seeds) => open().reduce((a, c) => { for (let s = 1; s <= seeds; s++) if (!have(c, s)) a++; return a; }, 0);
const lanes = Math.max(1, os.availableParallelism()); // every core: never a core limit
const progress = () => {
    const left = missing(rounds.at(-1)), leftNow = missing(rounds[round] ?? rounds.at(-1)), eta = (n) => (secondsPerRun === null ? null : Math.ceil(n * secondsPerRun));
    const p = { stage: 'values', round: round + 1, rounds: rounds.length, cells: open().length, runsDone: runsMade + runsReused, runsLeft: left, runsLeftThisRound: leftNow, secondsLeft: eta(left), secondsLeftThisRound: eta(leftNow), elapsedSeconds: Math.round((Date.now() - t0) / 1000), check: lastCheck, noStop };
    writeWhole(path.join(OUT, 'progress.json'), JSON.stringify(p), { passing: true });
    tellRunner({ type: 'progress', progress: p });
};

// Brings every open cell to seeds 1..upTo, seed by seed, so a stop leaves whole seeds.
async function runTo(upTo, from = 1) {
    const todo = [];
    for (let seed = from; seed <= upTo; seed++) for (const c of open()) { if (have(c, seed)) { runsReused++; continue; } todo.push({ c, seed }); }
    const start = Date.now();
    let next = 0, done = 0;
    progress();
    await Promise.all(Array.from({ length: Math.min(lanes, todo.length) }, async () => {
        while (!stopped && next < todo.length) {
            const { c, seed } = todo[next++];
            const res = await pool.run({ variant: c.key, cell: c.cell, ops: [], seed, options, setupsDir: c.setupsDir, tag: 'talisman', h: hours, checkpoints: [hours] });
            if (res === null) return; // ended by a stop: not stored
            const cp = res.checkpoints[0], xp = cp.players[wearer].expPerHourBySkill;
            const rec = { key: c.key, cell: c.cell, seed, hours, wallSeconds: res.wallSeconds, ...gainsOf(cp, wearer), ...(xp ? { xp } : {}) };
            store.put(rec); runs.set(c.key + '#' + seed, rec);
            runsMade++; done++;
            if (done >= lanes || done === todo.length) secondsPerRun = (Date.now() - start) / 1000 / done;
            progress();
        }
    }));
    if (stopped) { pool.kill(); process.exit(3); }
}

// The measurement so far, over seeds 1..n.
function valuesAt(n, more) {
    const seeds = Array.from({ length: n }, (_, i) => i + 1), base = seeds.map((s) => have(cells[0], s));
    const lists = {};
    for (const c of open()) lists[c.cell] = Object.fromEntries(GAINS.map((g) => [g, seeds.map((s, i) => have(c, s)[g] - (c.cell === BASE ? 0 : base[i][g]))]));
    return { wearer, hours, seeds, cells: lists, none: [...none], levels, xpSkills: SKILLS.filter((s) => base.some((r) => r.xp?.[s] > 0)), ...more, noStop, runsMade, runsReused, seconds: Math.round((Date.now() - t0) / 1000), threadSeconds: secondsPerRun === null ? null : secondsPerRun * lanes };
}

await runTo(Math.min(FIRST_SEEDS, rounds[0]));
{
    const seen = valuesAt(Math.min(FIRST_SEEDS, rounds[0]), {});
    for (const c of cells) {
        if (c.cell === BASE) continue;
        if ((c.skill && !seen.xpSkills.includes(c.skill)) || GAINS.every((g) => seen.cells[c.cell][g].every((x) => x === 0))) none.add(c.cell);
    }
    log(`${cells.length} cells, ${none.size} change nothing for this player: ${[...none].join(', ')}`);
}
let early = null;
for (round = 0; round < rounds.length && !early; round++) {
    await runTo(rounds[round], round ? rounds[round - 1] + 1 : FIRST_SEEDS + 1);
    const last = round === rounds.length - 1;
    let values = valuesAt(rounds[round], { full: last, early });
    if (!last && !noStop) {
        try {
            const game = { rules, items, table, actions: gameMap('actionDetailMap') }, asked = { ...decision, market: JSON.parse(readFileSync(decision.market, 'utf8')) };
            const c = belt ? settledDone(values, game, { ...asked, belt }) : settledWait(values, game, asked);
            lastCheck = { round: round + 1, limit: decision.limit, gain: decision.gain, ...c };
            if (c.settled) { early = lastCheck; values = valuesAt(rounds[round], { full: false, early }); }
        } catch (e) { noStop = e.message; values.noStop = noStop; } // a price is missing: the measurement goes on in full
    }
    writeWhole(path.join(OUT, 'values.json'), JSON.stringify(values));
    log(`round ${round + 1} of ${rounds.length}, ${rounds[round]} seeds of ${hours} h: ${runsMade} runs made, ${runsReused} read again${lastCheck ? `; check ${JSON.stringify(lastCheck)}` : ''}${noStop ? `; no early stop: ${noStop}` : ''}`);
}
progress();
pool.kill();
if (process.connected) process.disconnect();
