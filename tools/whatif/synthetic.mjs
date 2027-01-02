// Synthetic simulation for the what-if search (test tooling; the core's code path stays one). A scenario file (tools/test/synthetic/*.json) holds a small
// generic party, a generic price snapshot and, for the changes the core will build from them, each one's known true gain, cost and noise. The core gets
// the real seams everywhere (data, store, sink, hash, buildDtos) except two, which this file fakes:
//   pool  createSyntheticPool(scenario): run(task) answers { variant, seed, wallSeconds, checkpoints } computed from the scenario instead of an engine run
//   sim   syntheticSim(realSim, scenario): measureNeed answers the scenario's food need, measureAbility one made-up mean hit and heal; probeRun throws (the trigger lever is off)
// The core does not know it is fake. Nothing here imports the core, the engine or any file API but readFileSync (loadScenario).
//
// Scenario:
//   name, players (the setups, each with its name), market ({ marketData, timestamp }), budgets { <player>: coin },
//   exports   optional { <player>: the exporter's JSON ({ inventory, learnedAbilities }) }: what the levers that read an export get (owned, abilities, books)
//   request   the search's own flags/levers the runner puts over the window's request (applyScenarioToRequest)
//   places    optional { '<zone>#<tier>': { lootPerDay, deathsPerHour, ... } }: model fields that differ at that place (the places search's tests)
//   model     { lootPerDay (party loot after tax per day), lootSd50 (its sd at 50 sim hours; falls as 1/sqrt(hours/50)), supplies { <player>: per day },
//               dungeon (optional, for a dungeon zone: { completedPerHour, runsSd50, failedShare, tokenValuePerDay (party), tokensUnpriced, perRun (fields of one run's value: engine.mjs dungeonRun), perRunCowbells (the fields that differ with --cowbells) }; an effect's `runs` moves the completed runs an hour;
//               failedWave (25): the mean wave a failed run reaches, waveSd50 its noise; an effect's `waves` moves the mean wave of all runs, its `share` the failed share: a healer at -1 lets a party that never finishes pass),
//               suppliesSd50, need { <player>: { hp, mp } per hour }, deathsPerHour, encountersPerHour, expPerHour, msPerRun (pause per run, for a page run) }
//   effects   [{ match: { op, player, slot|index, delta|item ... }, loot, supplies, searchBonus, noiseSd, note }]: what one op of a task changes, the first match wins, an op
//             that matches none changes nothing. loot = the party's loot per day; supplies = that op's player's own consumables per day (negative = saves);
//             searchBonus = extra loot per day on the search seeds only (1..confirmOffset): a change that looks better in the search than on fresh seeds;
//             lucky = { from, to, loot }: extra loot per day on those seeds only: a change that looks better on the runs it is chosen by than it is;
//             model.sharedNoise (0..1, default 0) = the share of a run's loot noise that every task has alike on one seed (0 is close to the engine: two setups share about 2 %);
//             noiseSd = extra sd (50 h) in quadrature; lootPerLevel = loot per day per level of the op's `delta` (an abilityLevel op of any size), up to
//             kneeDelta levels when given; on an `ability` op, per level above `fromLevel` (1 when not given), below it a loss (wavesPerLevel alike, in waves). A task's ops add up (the chain stacks), the level steps of one place first joined into one (joinSteps). `when` (optional, beside `match`, the same fields): the
//             effect counts only in a task that also holds an op it describes (a change worth something only together with another).
//             On a trigger op, `curve` is what its number is worth (curveLoot below).
//   model.abilityUses (optional) { <player>: { <ability hrid>: casts per day } }: each player's abilityUsesPerDay in every checkpoint; without it the
//             checkpoints carry none (a run recorded before the casts were counted).
//   model.xpPerHour (optional) { <player>: { <skill>: XP an hour } }: each player's expPerHourBySkill in every checkpoint (the charms stage reads it).
import { RULES_VERSION } from '../../src/combatsimulator/rulesSetting.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const loadScenario = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const scenarioHash = (scenario) => createHash('sha1').update(JSON.stringify(scenario)).digest('hex').slice(0, 12);

// The ops of a task that `match` describes: every field of the match equals the op's (a list, an ability order's or a trigger's, by its entries).
export const opMatches = (op, match) => Object.entries(match).every(([k, v]) => op[k] === v || (Array.isArray(v) && Array.isArray(op[k]) && JSON.stringify(v) === JSON.stringify(op[k])));
export const effectOf = (scenario, op, ops = [op]) => scenario.effects.find((e) => opMatches(op, e.match) && (!e.when || ops.some((o) => opMatches(o, e.when)))) ?? null;

// The ops with the level steps of one place joined: +1 then +1 on a slot (or an ability, a room, a shrine) is the +2 it amounts to, as long as nothing else was put there in
// between. The two are one setup under one run key, so they must have one figure whichever way the search went there (the engine runs the setup, not the way).
// A player's ability orders are joined the same way, into the one order they amount to; exchanging two abilities and exchanging them back is no change at all.
export function joinSteps(ops) {
    const out = [], at = new Map(); // player and place -> the index in `out` of the level step a later one there joins
    for (const op of ops) {
        // Where the op works: an equipment slot, a house room, a guild shrine buff or an ability slot; any other op on the abilities (a new order) ends every join on them.
        const kind = op.slot !== undefined ? 'slot ' + op.slot : op.room !== undefined ? 'room ' + op.room : op.buff !== undefined ? 'buff ' + op.buff : /^ability/.test(op.op) && op.index !== undefined ? 'ability ' + op.index : null;
        if (kind === null && /^(abilit|order)/i.test(op.op)) for (const k of [...at.keys()]) if (k.startsWith(`${op.player}|ability `)) at.delete(k);
        const place = `${op.player}|${kind}`, step = kind !== null && ['enhance', 'abilityLevel', 'house', 'shrine'].includes(op.op), i = at.get(place);
        if (step && i !== undefined && out[i].op === op.op) { out[i] = { ...out[i], delta: out[i].delta + op.delta }; continue; }
        if (step) at.set(place, out.length); else at.delete(place);
        out.push(op);
    }
    // A trigger op carries its owner's whole list: of several for one owner the last one is what stands.
    for (let i = out.length - 1, last = new Set(); i >= 0; i--) if (out[i].op === 'trigger') { const key = `${out[i].player}|${out[i].hrid}`; if (last.has(key)) out.splice(i, 1); else last.add(key); }
    const orders = new Map(); // player -> the order all of the player's orders amount to, new slot i holding old slot order[i]
    for (const op of out) if (op.op === 'abilityOrder') { const was = orders.get(op.player); orders.set(op.player, was ? op.order.map((j) => was[j]) : op.order); }
    return out.flatMap((op) => {
        if (op.op !== 'abilityOrder') return [op];
        const order = orders.get(op.player);
        orders.delete(op.player); // one op stands for them all
        return order?.some((j, i) => j !== i) ? [{ ...op, order }] : [];
    });
}

// Deterministic gaussian from a text (Box-Muller on two 32-bit halves of its sha1).
export function gauss(text) {
    const h = createHash('sha1').update(text).digest();
    const u1 = (h.readUInt32BE(0) + 1) / 4294967297, u2 = h.readUInt32BE(4) / 4294967296;
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// A run's noise at `h` sim hours, seeded by (variant, seed) alone: one draw per run, shrunk by sqrt(50/h), so the readings of one run at different
// hours agree with each other (the longer reading is the shorter one with less noise) and a run recorded at one length answers a reading of
// any other length with the value a run of that length would have given. That is what lets a replay of recorded runs follow the same search.
export const walk = (text, h) => Math.sqrt(50 / h) * gauss(text);

// What a trigger op's own number is worth (an effect's `curve`): { term (its index), points: [[value, loot a day], ...] }, straight lines between the points and level past the ends; `of` terms in
// the list and the comparator `cmp` say which lists it is about (one with a term dropped, added or turned around is worth the effect's `loot` alone).
export function curveLoot(curve, op) {
    const t = op.triggers?.[curve?.term ?? 0];
    if (!curve || !t || op.triggers.length !== (curve.of ?? 1) || (curve.cmp && t.comparatorHrid !== curve.cmp)) return 0;
    const p = curve.points, v = t.value, i = p.findIndex(([x]) => x >= v);
    return i === 0 ? p[0][1] : i < 0 ? p.at(-1)[1] : p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (v - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
}

// One checkpoint of a task at `h` sim hours: the model's base figures plus the ops' effects plus noise (walk above).
export function checkpointFor(scenario, task, h, confirmOffset = 10000) {
    // `places` (optional, the places search's tests): { '<zone>#<tier>': { model fields } } over the model for a run at that place.
    const m = { ...scenario.model, ...(scenario.places?.[`${task.options?.zone}#${task.options?.tier}`] ?? {}) }, names = scenario.players.map((p) => p.name);
    const ops = joinSteps(task.ops), eff = ops.map((op) => effectOf(scenario, op, ops));
    const search = task.seed <= confirmOffset, shared = m.sharedNoise ?? 0;
    const sdLoot50 = Math.sqrt(m.lootSd50 ** 2 + eff.reduce((a, e) => a + (e?.noiseSd ?? 0) ** 2, 0));
    const loot = m.lootPerDay + eff.reduce((a, e, i) => a + (e?.loot ?? 0) + curveLoot(e?.curve, ops[i]) + (e?.lootPerLevel ?? 0) * Math.min(ops[i].delta ?? (ops[i].level === undefined ? 0 : ops[i].level - (e?.fromLevel ?? 1)), e?.kneeDelta ?? Infinity) + (search ? (e?.searchBonus ?? 0) : 0) + (e?.lucky && task.seed >= e.lucky.from && task.seed <= e.lucky.to ? e.lucky.loot : 0), 0) + sdLoot50 * Math.sqrt(1 - shared) * walk(`${m.noiseSalt ?? ''}|${task.variant}|${task.seed}|loot`, h) + (shared ? m.lootSd50 * Math.sqrt(shared) * walk(`${m.noiseSalt ?? ''}|shared|${task.seed}|loot`, h) : 0);
    const players = {};
    for (const n of names) {
        const delta = ops.reduce((a, op, i) => a + (op.player === n ? (eff[i]?.supplies ?? 0) : 0), 0);
        players[n] = { consumablesPerDay: Math.max(0, m.supplies[n] + delta + m.suppliesSd50 * walk(`${m.noiseSalt ?? ''}|${task.variant}|${task.seed}|sup|${n}`, h)), ...(m.abilityUses?.[n] ? { abilityUsesPerDay: { ...m.abilityUses[n] } } : {}), ...(m.xpPerHour?.[n] ? { expPerHourBySkill: { ...m.xpPerHour[n] } } : {}) };
    }
    const consumables = Object.values(players).reduce((a, p) => a + p.consumablesPerDay, 0);
    const cp = { simHours: h, players, party: { profitAfterTaxPerDay: loot - consumables, consumablesPerDay: consumables, expPerHour: m.expPerHour, deathsPerHour: m.deathsPerHour }, encountersPerHour: m.encountersPerHour };
    if (!m.dungeon) return cp;
    // A dungeon's checkpoint, with the fields engine.mjs metrics gives it.
    const { completedPerHour, runsSd50 = 0, tokenValuePerDay = 0, failedWave = 25, waveSd50 = 0 } = m.dungeon, lastWave = 50, failedShare = Math.min(1, Math.max(0, m.dungeon.failedShare + eff.reduce((a, e) => a + (e?.share ?? 0), 0)));
    const perHour = failedShare === 1 ? 0 : Math.max(0, completedPerHour + eff.reduce((a, e) => a + (e?.runs ?? 0), 0) + runsSd50 * walk(`${m.noiseSalt ?? ''}|${task.variant}|${task.seed}|runs`, h));
    const completed = Math.round(perHour * h), failed = failedShare < 1 ? Math.round(completed * failedShare / (1 - failedShare)) : Math.round(h), ended = completed + failed;
    const wave = ended ? Math.min(lastWave + 1, Math.max(1, (completed * (lastWave + 1) + failed * failedWave) / ended + eff.reduce((a, e, i) => a + (e?.waves ?? 0) + (e?.wavesPerLevel ?? 0) * Math.min((ops[i].level ?? 1) - (e?.fromLevel ?? 1), e?.kneeDelta ?? Infinity), 0) + waveSd50 * walk(`${m.noiseSalt ?? ''}|${task.variant}|${task.seed}|wave`, h))) : null;
    cp.party.tokenValuePerDay = tokenValuePerDay;
    for (const p of Object.values(players)) p.tokenValuePerDay = tokenValuePerDay / names.length;
    cp.dungeon = { completed, failed, failedShare: ended ? failed / ended : null, wave, lastWave, completedPerHour: perHour, perRun: perRunOf(m) };
    return cp;
}

// One run's value as the scenario has it: the model's dungeon.perRun over a run that gives nothing and costs nothing.
function perRunOf(model, cowbells = false) {
    const { tokensUnpriced = [], perRun = {}, perRunCowbells = {} } = model.dungeon;
    return { net: 0, reward: 0, tokenValue: 0, keysCost: 0, keys: {}, shut: [], tokens: {}, tokensUnpriced, unknown: tokensUnpriced, unpriced: tokensUnpriced, ...perRun, ...(cowbells ? perRunCowbells : {}) };
}

// The pool seam: run(task) resolves with the run's result (after msPerRun, so a page can watch the search); null when drop(test) was called while it
// ran and its task passes `test` (no test: every run in flight ends) or once kill() was called (every run ends). `msOf(task)` (tests): that run's own pause, in ms.
export function createSyntheticPool(scenario, { confirmOffset = 10000, msOf = null } = {}) {
    let killed = false;
    const ms = scenario.model.msPerRun ?? 0;
    const inFlight = new Map(); // each run's pause, as a function that ends it now (the run then answers null) -> its task
    const end = (test = () => true) => { for (const [f, t] of [...inFlight]) if (test(t)) { inFlight.delete(f); f(); } };
    const pause = (task, wait) => new Promise((res) => { const f = () => { clearTimeout(timer); res(false); }; const timer = setTimeout(() => { inFlight.delete(f); res(true); }, wait); inFlight.set(f, task); });
    return {
        async run(task) {
            if (killed) return null;
            const wait = msOf ? msOf(task) : ms;
            if (wait > 0 && !(await pause(task, wait))) return null;
            if (killed) return null;
            return { variant: task.variant, seed: task.seed, wallSeconds: Math.max(wait, 1) / 1000, checkpoints: task.checkpoints.map((h) => checkpointFor(scenario, task, h, confirmOffset)) };
        },
        drop(test) { end(test); },
        kill() { killed = true; end(); },
    };
}

// The sim seam: the real buildDtos, the scenario's food need, no engine run.
export function syntheticSim(realSim, scenario) {
    return {
        ...realSim,
        ...(scenario.model.dungeon ? { runValue: (zone, tier, { cowbells }) => perRunOf(scenario.model, cowbells) } : {}),
        ...(scenario.enhanceAny ? { enhanceBar: () => null } : {}), // low gear whose enhancement steps have known answers: the best-in-slot rule is off
        async measureNeed({ seeds, hours = 20 }) {
            return { hours, seeds, perSeed: [], mean: structuredClone(scenario.model.need), sources: { hp: [], mp: [] } };
        },
        async measureAbility({ ability }) { return { ability, hit: { mean: 400, n: 1000 }, heal: { mean: 200, n: 1000 } }; },
        priceRun: (cp) => cp, // a scenario answers with money, not with drops
        // With `plainProbe` (beside model.sharedNoise 1 and suppliesSd50 0, where a run's figures do not hang on its key): the plain run, with nothing counted, so the trigger lever offers the changes that need no count, and those of scenario.probe (what the count would have seen: triggers.mjs installProbe's store).
        async probeRun({ seed, checkpoints, zone, tier }) {
            if (scenario.plainProbe) return { probe: structuredClone(scenario.probe ?? {}), checkpoints: checkpoints.map((h) => checkpointFor(scenario, { ops: [], variant: '', seed, options: { zone, tier } }, h)) };
            throw new Error('synthetic scenario: probeRun is not available (the trigger lever must be off)');
        },
    };
}

// The runner's request with the scenario's party and prices in place of the window's: the window's own fields stay except the party, the price
// snapshot, the budgets and what the scenario's `request` sets; `synthetic` (the scenario's hash) makes the search id follow the scenario.
export function applyScenarioToRequest(body, scenario) {
    const options = { ...(body?.options ?? {}) };
    delete options.prices;
    options.marketplace = scenario.market;
    return { ...(body ?? {}), ...(scenario.request ?? {}), setups: scenario.players, players: scenario.players.map((p) => p.name), options, budgets: scenario.budgets, synthetic: scenarioHash(scenario) };
}

// The scenario's request as the optimizer's flags (what the command line would have been).
export function flagsFromRequest(req, extra = {}) {
    const flags = {};
    for (const [k, v] of Object.entries({ ...req, ...extra })) {
        const name = k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        if (v === false) flags['no-' + name] = true;
        else if (v === true) flags[name] = true;
        else if (v != null) flags[name] = Array.isArray(v) ? v.join(',') : String(v);
    }
    return flags;
}

// The whole search on a scenario, in this process, without a page: the real core on the real seams except the pool and measureNeed (above) and an in-memory store
// and sink. `extra` flags win over the scenario's request; `onRound(record, stop)` can press the stage buttons (stop.press('accept' | 'skip'), the core's own press) or stop.requested = true.
// `records` primes the store with earlier runs (a run that reaches the pool is a store miss, counted in `runs`). `aux` primes the small files (need.json, probe.json, progress.json) with an earlier run's. `storeWrap` replaces the store's calls (a store that answers promises). Resolves { outcome, result, markdown, rounds, partials, lastProgress, runs, records, aux, stop, seen }.
export async function runSynthetic(scenario, extra = {}, { onRound, onProgress, records: prior = [], aux: priorAux = null, poolWrap = (p) => p, storeWrap = (s) => s, onStart, breathe, msOf = null } = {}) {
    const E = await import('./engine.mjs'); // registers the loader hooks: the core is imported after it
    const { main } = await import('./core.mjs');
    const flags = flagsFromRequest(scenario.request, { budgets: Object.entries(scenario.budgets).map(([p, v]) => `${p}=${v}`).join(','), jobs: 8, players: scenario.players.map((p) => p.name), ...extra });
    const records = [...prior], aux = new Map(priorAux ?? []), rounds = [], partials = [];
    const seen = { separate: new Set(), checkingWho: new Set(), checking: new Set(), flightRuns: new Set(), flightIds: new Set(), flightShapes: new Set() }; // what the progress records showed (the stage rows read them)
    const stop = { requested: false, done: false, breathe };
    onStart?.(stop);
    let result = null, markdown = null, lastProgress = null, runs = 0;
    const pool = createSyntheticPool({ ...scenario, model: { ...scenario.model, msPerRun: 0 } }, { confirmOffset: Number(flags['confirm-seed-offset'] ?? 10000), msOf });
    const counted = poolWrap({ run: async (t) => { runs++; return pool.run(t); }, drop: pool.drop, kill: pool.kill });
    const seams = {
        data: { setups: structuredClone(scenario.players), market: scenario.market.marketData, pricesTimestamp: scenario.market.timestamp, exportData: scenario.exports ?? null, userTrig: {} },
        store: storeWrap({ *load() { yield* records; }, put(r) { records.push(r); }, readAux: (n) => aux.get(n) ?? null, writeAux: (n, v) => { aux.set(n, JSON.parse(JSON.stringify(v))); } }),
        // The run key without the rules version (runkey.mjs keyOptionsOf): a run's noise is seeded by its key, and its figures come from the scenario,
        // not from the engine, so a new version of the game's rules leaves every draw as it was. The word that stood in the key for the prices is put back in
        // for the same reason: the scenarios' known answers were set on those draws.
        pool: counted, stop, hash: (t) => createHash('sha1').update(t.replace(`,"rulesVersion":"${RULES_VERSION}"`, ',"prices":"synthetic"')).digest('hex'),
        sink: {
            progress(p) {
                lastProgress = JSON.parse(JSON.stringify(p)); aux.set('progress.json', lastProgress); // the node shell writes progress.json into the folder readAux reads
                onProgress?.(lastProgress);
                if (p.stageSeparate) seen.separate.add(p.stageSeparate.rounds);
                if (p.checkingWho) seen.checkingWho.add(`${p.checking} ${p.checkingWho.index} of ${p.checkingWho.of}`);
                if (p.checking) seen.checking.add(p.checking);
                if (p.inFlight) { seen.flightRuns.add(p.inFlight.runs); for (const id of p.inFlight.ids) seen.flightIds.add(id); seen.flightShapes.add(Number.isInteger(p.inFlight.runs) && Array.isArray(p.inFlight.ids) ? 'ok' : 'bad'); }
            },
            partial(s) { partials.push(s); },
            round(r) { if (!r.provisional) rounds.push(r); onRound?.(r, stop); },
            stopped(s) { result = s; },
            final(s, md) { result = s; markdown = md; return 'memory'; },
        },
        sim: syntheticSim({ probeRun: E.probeRun, measureNeed: E.measureNeed, zoneMonsters: E.zoneMonsters, buildDtos: E.buildDtos, xpPerBase: E.xpPerBase, wisdomOf: E.wisdomOf, runValue: (hrid, tier, { cowbells }) => E.dungeonRun(hrid, tier, E.loadPrices(undefined, { cowbells })).perRun }, scenario),
    };
    const settings = { flags, argsText: 'synthetic', jobs: Number(flags.jobs), pricesFile: 'synthetic', pricesKey: 'synthetic', setupsDir: 'synthetic', simVersion: null };
    const outcome = await main(settings, seams);
    return { outcome, result, markdown, rounds, partials, lastProgress, runs, records, aux, stop, seen };
}
