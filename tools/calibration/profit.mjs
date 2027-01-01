// Profit measure: the simulator's predicted daily profit for the party against the profit the Combat Tracker recorded,
// one day at a time, each as value ± its 99 % margin, plus the "no recording after a day played" check.
//
// Usage: node tools/calibration/profit.mjs --combat <folder of combat-YYYY-MM.jsonl> --setups <folder of group-export-*.json>
//          --out <folder for run files> --trend <trend .md file> [--days 2026-12-01..2026-12-15 | default: yesterday]
//          [--utc-offset -3] [--seeds 24] [--hours 24] [--prices <marketplace.json> | default: fetched live once per run]
//          [--helper-logs <folder of helper-YYYY-MM-DD.log> --check-day <day | default: yesterday>]
//
// Prediction: the party of the newest group export taken at or before the day's end whose loadouts fit the day's fight (pickExport; the Tracker's recorded exports, else the
// export files; a day with none before it uses the earliest and is marked), in the day's main fight (zone, tier, party
// size; the most hours among the fights the simulator can run), with the day's recorded community drop buff; tools/whatif/batch.mjs runs --seeds runs of --hours sim hours on every
// core; value = mean of the seeds' profit per day, margin = 2.576 sd / sqrt(seeds).
// Rules: each day runs on the engine that holds the game's rules of that day (the ENGINES table, engines.mjs; a new patch is one line
// there); a day a patch falls in is cut at the switch, and the trend file starts a new section there.
// Recorded: the day's live encounters of that fight, valued by that engine's own dropValue and consumableCost (tools/whatif/engine.mjs)
// at the same prices; rate per 24 h of recorded fight time, margin from the day's 1-hour blocks (ratio estimator).
// Without drop luck: the same recorded fights, their monsters valued at the mean loot the engine's own drop code gives for them (expected.mjs), less the
// same foods and drinks; its gap to the prediction has no rare drop in it, so it shows a far smaller error.
// Main figure: after the 4 % market tax; pre-tax and "without rare-table drops" (whose luck dominates one day) beside it.
// Private data stays where the arguments point: nothing here holds a name, a figure or a path of anyone's.
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import * as R from './recording.mjs';
import { dayParts, missingParts, addTrendLine, loadEngine, canRun } from './engines.mjs';
import { killRules, lootValueOfKills } from './expected.mjs';

const log = (...a) => console.log(new Date().toISOString(), ...a);

function arg(name, def) {
    const i = process.argv.indexOf('--' + name);
    if (i < 0) return def;
    const v = process.argv[i + 1];
    return v === undefined || (v.startsWith('--') && !/^-\d/.test(v)) ? true : v;
}
R.setUtcOffset(Number(arg('utc-offset', 0)));
const COMBAT = arg('combat'), SETUPS = arg('setups'), OUT = arg('out'), TREND = arg('trend');
const SEEDS = Number(arg('seeds', 24)), HOURS = Number(arg('hours', 24));
const yesterday = R.addDays(R.dayOf(Date.now()), -1);
const DAYS = R.dayRange(arg('days', yesterday));
const HELPER = arg('helper-logs', null), CHECK_DAY = arg('check-day', yesterday);
if (!COMBAT || !OUT || !TREND) throw new Error('--combat, --out and --trend are required');
mkdirSync(OUT, { recursive: true });

const { matchSlots } = await import('../attribution/attribution-core.mjs');
// The monsters a zone can spawn (its random spawns and its boss), in an engine's game data.
function zoneMonsters(engine, zone) {
    const f = engine.gameMap('actionDetailMap')[zone]?.combatZoneInfo?.fightInfo;
    return [...new Set([...(f?.randomSpawnInfo?.spawns || []), ...(f?.bossSpawns || [])].map((s) => s.combatMonsterHrid))];
}

// Prices: one live price list per run, kept in the run folder so a line can be redone.
async function pricesFile() {
    const given = arg('prices', null);
    if (given) return given;
    const dir = path.join(OUT, 'prices');
    mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `marketplace-${R.dayOf(Date.now())}.json`);
    if (existsSync(f)) return f;
    const res = await fetch('https://www.milkywayidle.com/game_data/marketplace.json');
    if (!res.ok) throw new Error(`price list fetch: HTTP ${res.status}`);
    const text = await res.text();
    JSON.parse(text).marketData; // refuse a non-price answer before it is kept
    writeFileSync(f, text);
    return f;
}

// The hours of other fights a day's line leaves out, as flags: those the simulator could run, and each kind it cannot (Labyrinth).
function leftOut(excluded) {
    const other = excluded.filter((x) => x.runs).reduce((a, x) => a + x.hours, 0), cannot = {};
    for (const x of excluded) if (!x.runs) { const z = x.fight.split('|')[0].split('/')[2]; cannot[z] = (cannot[z] || 0) + x.hours; }
    return [...(other > 0.05 ? [`${other.toFixed(1)} h of other fights left out`] : []),
        ...Object.entries(cannot).map(([z, h]) => `${h.toFixed(1)} h of ${z} left out: the simulator cannot run it`)];
}

// The recording files a set of days can be in: each day's month and the next day's (a backlog is written later).
function combatFiles(days) {
    const months = new Set(days.flatMap((d) => [d.slice(0, 7), R.addDays(d, 1).slice(0, 7)]));
    return [...months].sort().map((m) => path.join(COMBAT, `combat-${m}.jsonl`));
}

// Runs the sim for one party, fight and buff level through the engine's own tools/whatif/batch.mjs (every core, no limit) and
// returns the per-seed metrics. Runs are kept by spec, the engine's commit in it, so a repeated day costs nothing.
async function predict(engine, commit, exp, fight, comdrop, prices) {
    const setupsDir = path.join(OUT, 'setups', exp.party.id);
    if (!existsSync(setupsDir)) {
        mkdirSync(setupsDir, { recursive: true });
        exp.party.setups.forEach((s) => writeFileSync(path.join(setupsDir, s.name + '.json'), JSON.stringify(s)));
        writeFileSync(path.join(setupsDir, 'party.txt'), exp.party.names.join('\n') + '\n');
    }
    const spec = { engine: commit, checkpoints: [HOURS], seeds: { from: 1, to: SEEDS }, setupsDir, options: { zone: fight.zone, tier: fight.tier, comdrop, prices }, variants: [{ name: 'base', ops: [] }] };
    const id = createHash('sha1').update(JSON.stringify(spec)).digest('hex').slice(0, 12);
    const dir = path.join(OUT, 'runs');
    mkdirSync(dir, { recursive: true });
    const specFile = path.join(dir, id + '.spec.json'), outFile = path.join(dir, id + '.jsonl');
    writeFileSync(specFile, JSON.stringify(spec, null, 1));
    await new Promise((resolve, reject) => {
        const c = spawn(process.execPath, [path.join(engine.tree, 'tools', 'whatif', 'batch.mjs'), '--spec', specFile, '--out', outFile], { stdio: 'inherit' });
        c.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`batch.mjs exit ${code}`))));
    });
    const rows = readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.variant === 'base');
    return rows.map((r) => r.checkpoints[0]);
}

const fmtM = (v) => (Number.isFinite(v) ? (v / 1e6).toFixed(2) + 'M' : 'n/a');
const pm = (e) => `${fmtM(e.value)} ± ${fmtM(e.margin)}`;
const pmPct = (g) => `${fmtM(g.value)} ± ${fmtM(g.margin)} (${g.pct.toFixed(1)} % ± ${g.pctMargin.toFixed(1)})`;
const TABLE_HEAD = [
    '| Day | Fight | Recorded hours, fights, blocks | Setup (export time) | Predicted | Recorded | Gap | Gap, no rare | Gap per player | Recorded without drop luck | Gap without drop luck: party; per player | Flags |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
];
const TREND_HEAD = [
    '# Predicted against recorded daily profit',
    '',
    'One line per day, written by `tools/calibration/profit.mjs` (fork). Coin per 24 h of recorded fight time, after the 4 % market tax; each figure is value ± its 99 % margin. Predicted: mean of the seeds (count in its cell). Recorded: the day\'s 1-hour blocks (count in the Recorded column). Gap = recorded − predicted. "No rare" leaves the rare-table drops out of both sides. "Without drop luck": the recorded kills at the mean loot of the engine\'s drop code, less the recorded foods and drinks. Per-day detail: the run folder\'s `days/<day>.json`.',
    '',
    ...TABLE_HEAD,
];

async function main() {
    const t0 = Date.now();
    const parts = missingParts(existsSync(TREND) ? readFileSync(TREND, 'utf8') : '', DAYS.flatMap((d) => dayParts(d)));
    const days = [...new Set(parts.map((p) => p.day))];
    const readDays = [...new Set([...days, ...(HELPER ? [CHECK_DAY] : [])])];
    log(`days to measure: ${parts.map((p) => p.label).join(', ') || 'none'}${HELPER ? `; check day ${CHECK_DAY}` : ''}`);
    if (!readDays.length) return;
    const rec = await R.readRecording(combatFiles(readDays), readDays);
    log(`recording read: ${rec.encounters.size} live fights, ${rec.windows.size} windows, ${rec.exports.size} recorded exports (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

    // The check first: it must not wait on a long backfill.
    if (HELPER) {
        const f = path.join(HELPER, `helper-${CHECK_DAY}.log`);
        // readFileSync opens with read, write and delete sharing on Windows (libuv), so the helper's writes are never blocked.
        const text = existsSync(f) ? readFileSync(f, 'utf8') : null;
        const [s, e] = R.dayBounds(CHECK_DAY);
        const n = [...rec.encounters.values()].filter((x) => x.startedAt >= s && x.startedAt < e).length;
        const c = R.checkRecording(text, n);
        const wf = path.join(OUT, `warning-${CHECK_DAY}.txt`);
        if (c.warn) { writeFileSync(wf, `No new Combat Tracker recording for ${CHECK_DAY}: ${c.reason}.\n`); log('WARNING', CHECK_DAY, c.reason); }
        else log('recording check', CHECK_DAY, 'ok:', c.reason);
    }
    if (!days.length) return;

    const prices = await pricesFile();
    const exportsAll = [...rec.exports.values(), ...R.exportFiles(SETUPS)];
    mkdirSync(path.join(OUT, 'days'), { recursive: true });
    if (!existsSync(TREND)) writeFileSync(TREND, TREND_HEAD.join('\n') + '\n');

    for (const { day, label, start, end, engine: pin } of parts) {
        const bounds = [start, end];
        const engine = await loadEngine(pin.commit), runs = (zone) => canRun(engine.gameMap, zone);
        const addLine = (line) => { writeFileSync(TREND + '.new', addTrendLine(readFileSync(TREND, 'utf8'), pin, line, TABLE_HEAD)); renameSync(TREND + '.new', TREND); };
        const { dropValue, consumableCost, rareTableItems } = engine, P = engine.loadPrices(prices);
        // The rare-table items of every monster the day's fight zone can spawn (set once the fight is known).
        let rare = new Set();
        const value = (loot) => {
            let post = 0, pre = 0, rarePost = 0;
            for (const [h, k] of Object.entries(loot)) { const v = dropValue(P, h); post += v.post * k; pre += v.pre * k; if (rare.has(h)) rarePost += v.post * k; }
            return { post, pre, rarePost };
        };
        const cost = (used) => Object.entries(used).reduce((a, [h, k]) => a + consumableCost(P, h) * k, 0);
        const day0 = R.recordedDay(rec, day, () => ({ post: 0, pre: 0, rarePost: 0 }), () => 0, bounds, runs);
        if (day0 && !day0.zone && day0.otherEncounters) {
            const flags = leftOut(day0.excluded);
            addLine(`| ${label} | none the simulator can run | 0.0 h, 0, 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | ${flags.join('; ')} |`);
            log(label, 'no fight the simulator can run:', flags.join('; '));
            continue;
        }
        if (!day0 || !day0.encounters) { log(label, 'no recorded live fight: skipped'); continue; }
        rare = rareTableItems(zoneMonsters(engine, day0.zone));
        const rd = R.recordedDay(rec, day, value, cost, bounds, runs);
        const comdrop = R.communityDropLevel(rec, day, bounds);
        const fight = { zone: rd.zone, tier: rd.tier };
        // Slot -> setup: by ability set (tools/attribution/attribution-core.mjs matchSlots).
        const win = rd.lastWindow;
        const slotsOf = (setups) => matchSlots({ players: win.players.map((p) => ({ slot: p.slot, stats: { abilities: p.abilities } })) },
            setups.map((s) => ({ base: { abilities: (s.abilities || []).filter(Boolean).map((a) => ({ hrid: a.abilityHrid })) } })));
        const exp = R.pickExport(exportsAll, day, rd.n, bounds, (e) => Object.keys(slotsOf(e.party.setups)).length);
        if (!exp) { log(label, `no export of a ${rd.n}-player party: skipped`); continue; }
        const names = exp.party.names;
        log(label, `engine ${pin.commit.slice(0, 8)}, ${rd.zone.split('/').pop()} T${rd.tier} ${rd.n}p, ${rd.hours.toFixed(1)} h, ${rd.encounters} fights; export ${exp.source} ${new Date(exp.t).toISOString()}; community drop level ${comdrop.toFixed(2)}`);
        const seeds = await predict(engine, pin.commit, exp, fight, comdrop, prices);
        const rules = await killRules(engine, { setups: exp.party.setups, zone: fight.zone, tier: fight.tier, comdrop, prices, hours: HOURS });
        const meanLoot = rd.blocks.map((b) => lootValueOfKills(engine, rules, b.kills, names, P)); // per block, per setup

        const slotTo = slotsOf(exp.party.setups);
        const flags = [];
        if (exp.newerThanDay) flags.push('setup newer than the day');
        if (pin.from && exp.t < Date.parse(pin.from)) flags.push('setup from before the patch');
        flags.push(...leftOut(rd.excluded));
        if (rd.unmatched) flags.push(`${rd.unmatched} fights outside any window`);
        const sumSlots = (field, slots) => rd.blocks.map((b) => slots.reduce((a, s) => a + (b.slots[s]?.[field] || 0), 0));
        const xs = rd.blocks.map((b) => b.hours);
        const allSlots = win.players.map((p) => p.slot);
        const rec3 = {
            post: R.ratePerDay(sumSlots('post', allSlots), xs),
            pre: R.ratePerDay(sumSlots('pre', allSlots), xs),
            noRare: R.ratePerDay(rd.blocks.map((b) => allSlots.reduce((a, s) => a + ((b.slots[s]?.post || 0) - (b.slots[s]?.rarePost || 0)), 0)), xs),
        };
        const pred = {
            post: R.meanMargin(seeds.map((m) => m.party.profitAfterTaxPerDay)),
            pre: R.meanMargin(seeds.map((m) => m.party.profitPerDay)),
            noRare: R.meanMargin(seeds.map((m) => m.party.profitAfterTaxPerDay - m.party.rareAfterTaxPerDay)),
            encountersPerHour: R.meanMargin(seeds.map((m) => m.encountersPerHour)),
        };
        // Per block: the mean loot of its kills for these slots, less what they ate and drank. A slot that matches no setup has no figure.
        const noLuck = (slots) => R.ratePerDay(rd.blocks.map((b, k) => slots.reduce((a, s) => a + (meanLoot[k][slotTo[s]] ?? NaN) - (b.slots[s]?.cons || 0), 0)), xs);
        const recNoLuck = noLuck(allSlots), gapNoLuck = R.gap(recNoLuck, pred.post);
        const perPlayer = {};
        for (const p of win.players) {
            const i = slotTo[p.slot];
            if (i === undefined) { flags.push(`slot ${p.slot} matches no setup`); continue; }
            const name = names[i];
            const drift = R.setupDrift(exp.party.setups[i], R.abilitiesAfterExport(rd.windows, p.slot, exp.t), rd.consumed[p.slot]);
            if (drift.length) flags.push(`${name}: ${drift.join(', ')}`);
            const r = R.ratePerDay(sumSlots('post', [p.slot]), xs), q = R.meanMargin(seeds.map((m) => m.players[name].profitAfterTaxPerDay));
            const mean = noLuck([p.slot]);
            perPlayer[name] = { recorded: r, predicted: q, gap: R.gap(r, q), withoutLuck: { recorded: mean, gap: R.gap(mean, q) }, drift };
        }
        const g = R.gap(rec3.post, pred.post), gNo = R.gap(rec3.noRare, pred.noRare);
        const detail = {
            day, part: label, engine: pin.commit, fight: rd.zone, tier: rd.tier, players: rd.n, recordedHours: rd.hours, fights: rd.encounters, blocks: rec3.post.n, excluded: rd.excluded,
            recordedFightsPerHour: rd.encounters / rd.hours, predictedFightsPerHour: pred.encountersPerHour,
            export: { source: exp.source, t: new Date(exp.t).toISOString(), id: exp.party.id, newerThanDay: exp.newerThanDay }, communityDropLevel: comdrop,
            prices: path.basename(prices), seeds: SEEDS, simHours: HOURS,
            afterTax: { predicted: pred.post, recorded: rec3.post, gap: g }, preTax: { predicted: pred.pre, recorded: rec3.pre, gap: R.gap(rec3.pre, pred.pre) },
            withoutRare: { predicted: pred.noRare, recorded: rec3.noRare, gap: gNo },
            withoutLuck: { predicted: pred.post, recorded: recNoLuck, gap: gapNoLuck }, perPlayer, flags,
        };
        writeFileSync(path.join(OUT, 'days', label.replace(/:/g, '').replace(/ /g, '-') + '.json'), JSON.stringify(detail, null, 1));
        const line = `| ${label} | ${rd.zone.split('/').pop()} T${rd.tier} ${rd.n}p | ${rd.hours.toFixed(1)} h, ${rd.encounters}, ${rec3.post.n} | ${new Date(exp.t).toISOString().slice(0, 16).replace('T', ' ')} UTC | ${pm(pred.post)} (${SEEDS}) | ${pm(rec3.post)} | ${pmPct(g)} | ${pmPct(gNo)} | ${Object.entries(perPlayer).map(([n, x]) => `${n} ${x.gap.pct.toFixed(1)} % ± ${x.gap.pctMargin.toFixed(1)}`).join('; ')} | ${pm(recNoLuck)} | ${[pmPct(gapNoLuck), ...Object.entries(perPlayer).map(([n, x]) => `${n} ${x.withoutLuck.gap.pct.toFixed(1)} % ± ${x.withoutLuck.gap.pctMargin.toFixed(1)}`)].join('; ')} | ${flags.join('; ') || 'none'} |`;
        addLine(line);
        log(label, 'predicted', pm(pred.post), 'recorded', pm(rec3.post), 'gap', pmPct(g), 'gap without drop luck', pmPct(gapNoLuck));
    }
    log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await main();
