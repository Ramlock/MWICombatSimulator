// Charm what-if: which focus charm to wear for a while, and at which level of its skill to sell it and put the
// current charm back on. A charm changes only experience (the 70% focus share, src/combatsimulator/simResult.js
// addExperienceGain), so its value comes only through levelling. Design: the brief "MWI Charm What-If", version four.
// - One levelling run per candidate charm (the same tier and enhancement for every skill the player's combat style
//   trains), worn from day 0: experience per hour per skill from the simulator at the current level vector,
//   level-ups by the game's experience table (levelExperienceTable.json), progress inside a level carried per skill.
// - Baseline: the charm the player wears now, worn the whole time (the same kind of run).
// - A branch sells charm c at a level-up of c's skill and puts the current charm back on, keeping the levels.
//   Its gain per day = profit per day at the branch's levels minus the baseline's at the same elapsed time (per user,
//   party profit after tax / party size, paired seeds). Its cost = buy - sell-back after 4% tax, minus the profit
//   difference summed over the wear days (either sign). Payback = cost / gain per day, per user and per party.
// - Profit depends only on the level vector (the charm leaves profit unchanged; checked on every shared seed), so
//   runs are cached by level vector; experience per hour is read from the run of the charm being worn.
// - Pruning: a charm's run is extended while its branch gain rises and stops after --fall level-ups in a row below
//   its peak, or at --max-days. The best --look-best branches are followed --lookahead days with the current
//   charm back on, to report how far the gain moved.
// Usage: node tools/whatif/charm.mjs --out <dir> --setups <dir> [--player <name>] [--seeds 32] [--hours 150]
//   [--tier-name master] [--level 5] [--charms stamina,magic,...] [--max-days 120] [--fall 3] [--window 6]
//   [--lookahead 60] [--look-best 3] [--start-exp stamina=123,magic=456] [--jobs 24] [--max-minutes 50]
//   [--prices <marketplace.json>] [--comdrop 20] [--comexp 20] [--tier 4] [--zone /actions/combat/infernal_abyss] [--dry]
// Writes <out>/runs.jsonl (the run cache, batch.mjs format), <out>/result.json and <out>/result.md.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { gameMap } from './gameData.mjs';
import { halfWidth } from './margin.mjs'; // the one ±
import { levelOf, SURE_USUAL } from './level.mjs';
import { zoneOf } from './zone-arg.mjs'; // --zone checked against the game's combat zones (Git Bash path conversion undone)
import { fileURLToPath } from 'node:url';

import { XP, MAX_LEVEL, toNext, vecKey, parseKey, nextLevelUp, advance, trajectory, segAt, pairedDiff, wearSum, branches, payback, peakOf, candidates } from './charm-lib.mjs';
export { XP, MAX_LEVEL, toNext, vecKey, parseKey, nextLevelUp, advance, trajectory, segAt, pairedDiff, wearSum, branches, payback, peakOf, candidates };

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

// ---------------------------------------------------------------------------------------------------------------
async function main() {
    const arg = (name, def) => { const i = process.argv.indexOf('--' + name); if (i < 0) return def; const v = process.argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
    const OUT = arg('out'); if (!OUT) throw new Error('--out required');
    mkdirSync(OUT, { recursive: true });
    const setupsDir = arg('setups', path.join(root, 'docs', 'ground-truth', 'setups'));
    const { readParty } = await import('./variants.mjs');
    const { makePricer } = await import('./prices.mjs');
    const { loadMarket } = await import('./node-shell.mjs');
    const { DEFAULT_PRICES } = await import('./engine.mjs');
    const party = readParty(setupsDir);
    const names = party.map((s) => s.name);
    const player = arg('player', names[0]);
    const setup = party.find((s) => s.name === player); if (!setup) throw new Error('no player ' + player);
    const items = gameMap('itemDetailMap'), styles = gameMap('combatStyleDetailMap'); // the set the rules setting picks
    const enh = Number(arg('level', 5));
    const cand = candidates(setup, items, styles, arg('tier-name', 'master'));
    if (!cand.base?.skill) throw new Error(player + ' wears no focus charm: the baseline is the charm worn now');
    const only = arg('charms', null);
    const charms = cand.charms.filter((c) => c.skill !== cand.base.skill && (!only || only.split(',').includes(c.skill)));
    const skills = cand.skills;
    const seeds = Array.from({ length: Number(arg('seeds', 32)) }, (_, i) => i + 1);
    const hours = Number(arg('hours', 150));
    const sure = levelOf(arg('sure', SURE_USUAL)).sure; // the level of every ±, in %
    const maxH = Number(arg('max-days', 120)) * 24, lookH = Number(arg('lookahead', 60)) * 24;
    const fall = Number(arg('fall', 3)), win = Number(arg('window', 6)), lookBest = Number(arg('look-best', 3));
    const pricesFile = arg('prices', DEFAULT_PRICES);
    const options = { comdrop: Number(arg('comdrop', 20)), comexp: Number(arg('comexp', 20)), tier: Number(arg('tier', 4)), zone: zoneOf(arg('zone', '/actions/combat/infernal_abyss')), prices: pricesFile, streams: true };
    const startLv = Object.fromEntries(skills.map((s) => [s, Number(setup.player[s + 'Level'])]));
    const startXp = Object.fromEntries(skills.map((s) => [s, 0]));
    if (arg('start-exp', null)) for (const p of String(arg('start-exp')).split(',')) { const [s, v] = p.split('='); if (!(s in startXp)) throw new Error('--start-exp: unknown skill ' + s); startXp[s] = Number(v); }
    const start = { lv: startLv, xp: startXp };
    const pricer = makePricer(loadMarket(pricesFile));
    const CACHE = path.join(OUT, 'runs.jsonl');
    const t0 = Date.now(), maxMin = Number(arg('max-minutes', Infinity));
    const runner = { base: cand.base, ...Object.fromEntries(charms.map((c) => [c.skill, { ...c, level: enh }])) };
    const opsFor = (charm, key) => {
        const lv = parseKey(key), c = charm === 'base' ? cand.base : runner[charm];
        return [{ op: 'equip', player, slot: 'charm', item: c.hrid, level: c.level }, ...skills.filter((s) => lv[s] !== startLv[s]).map((s) => ({ op: 'level', player, skill: s, delta: lv[s] - startLv[s] }))];
    };

    let state;
    for (let round = 0; ; round++) {
        // Indexes from the cache.
        const rows = existsSync(CACHE) ? readFileSync(CACHE, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : [];
        const prof = new Map(), xp = new Map(), done = new Set();
        let charmProfitMismatch = 0;
        for (const r of rows) {
            done.add(r.variant + '#' + r.seed);
            if (!seeds.includes(r.seed)) continue;
            const [charm, key] = r.variant.split('|');
            const cp = r.checkpoints.at(-1);
            const u = cp.party.profitAfterTaxPerDay / names.length;
            if (!prof.has(key)) prof.set(key, new Map());
            const pm = prof.get(key);
            if (pm.has(r.seed)) charmProfitMismatch = Math.max(charmProfitMismatch, Math.abs(pm.get(r.seed) - u)); else pm.set(r.seed, u);
            const xk = charm + '|' + key;
            if (!xp.has(xk)) xp.set(xk, []);
            xp.get(xk).push(cp.players[player].expPerHourBySkill);
        }
        const f = (key) => { const m = prof.get(key); if (!m || m.size < seeds.length) return null; const v = [...m.values()]; return { mean: v.reduce((a, b) => a + b, 0) / v.length, seeds: m }; };
        const rateOf = (charm) => (key) => { const a = xp.get(charm + '|' + key); if (!a || a.length < seeds.length) return null; const o = {}; for (const e of a) for (const [s, v] of Object.entries(e)) o[s] = (o[s] || 0) + v / a.length; return o; };

        const need = new Set();
        const base = trajectory(start, skills, rateOf('base'), maxH + lookH, win);
        for (const k of base.need) need.add('base|' + k);
        const res = {};
        for (const c of charms) {
            const costRound = pricer.buy(c.hrid, enh).cost - pricer.sell(c.hrid, enh).value;
            let tr = trajectory(start, skills, rateOf(c.skill), maxH, win);
            let br = branches({ skill: c.skill, segs: tr.segs, baseSegs: base.segs, f, costRound, nUsers: names.length });
            const pk = peakOf(br, fall);
            if (pk.past) { tr = trajectory(start, skills, rateOf(c.skill), pk.stopHours + 1e-6, win); br = br.filter((b) => b.hours <= pk.stopHours + 1e-6); }
            for (const k of tr.need) need.add(c.skill + '|' + k);
            res[c.skill] = { charm: c, costRound, segs: tr.segs, branches: br, peak: pk.peak, past: pk.past };
        }
        // Lookahead, once the charm runs need nothing: the best branches followed with the current charm back on.
        const look = [];
        if (![...need].some((n) => !n.startsWith('base|'))) {
            const all = Object.values(res).flatMap((r) => (r.peak ? [{ skill: r.charm.skill, row: r.peak }] : [])).sort((a, b) => b.row.gainUser - a.row.gainUser).slice(0, lookBest);
            for (const { skill, row } of all) {
                const tr = trajectory(row.state, skills, rateOf('base'), lookH, win);
                for (const k of tr.need) need.add('base|' + k);
                const end = row.hours + lookH, bEnd = segAt(base.segs, end), aEnd = tr.segs.at(-1);
                const g = aEnd && bEnd && !tr.need.length ? pairedDiff(f, aEnd.key, bEnd.key) : null;
                look.push({ skill, level: row.level, atSwap: { mean: row.gainUser, se: row.se }, after: g, days: lookH / 24, endKey: aEnd?.key, baseEndKey: bEnd?.key });
            }
        }
        state = { res, base, look, charmProfitMismatch, rowsCount: rows.length };
        const todo = [...need].flatMap((n) => seeds.filter((s) => !done.has(n + '#' + s)).length ? [n] : []);
        console.log(`[round ${round}] ${rows.length} runs cached, ${todo.length} level vectors to run`);
        if (!todo.length || arg('dry', false) === true) break;
        if ((Date.now() - t0) / 60000 > maxMin) { console.log('stopped at --max-minutes; rerun to resume from the cache'); break; }
        const spec = { checkpoints: [hours], seeds, options, setupsDir, variants: todo.map((n) => { const [charm, key] = n.split('|'); return { name: n, ops: opsFor(charm, key) }; }) };
        const specFile = path.join(OUT, 'round-spec.json');
        writeFileSync(specFile, JSON.stringify(spec));
        const r = spawnSync(process.execPath, [path.join(here, 'batch.mjs'), '--spec', specFile, '--out', CACHE, '--jobs', String(arg('jobs', 24))], { stdio: 'inherit' });
        if (r.status !== 0) throw new Error('batch exited ' + r.status);
    }
    report(OUT, state, { sure, player, names, skills, start, cand, enh, seeds, hours, maxH, lookH, fall, pricesFile, options });
}

const M = (x) => (x === undefined || x === null ? '-' : Math.abs(x) >= 1e9 ? (x / 1e9).toFixed(2) + 'B' : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : (x / 1e3).toFixed(1) + 'K');
const D = (x) => (x === undefined ? '-' : x === Infinity ? 'never' : x.toFixed(1));

function report(OUT, st, ctx) {
    const strip = (b) => { const { state, ...r } = b; return r; };
    const charms = Object.values(st.res).map((r) => ({ skill: r.charm.skill, hrid: r.charm.hrid, costRound: r.costRound, past: r.past, peak: r.peak ? strip(r.peak) : null, branches: r.branches.map(strip), levels: r.segs.map((s) => ({ t0: s.t0, t1: s.t1, lv: s.lv, up: s.up })) }));
    charms.sort((a, b) => (b.peak?.gainUser ?? -Infinity) - (a.peak?.gainUser ?? -Infinity));
    const result = {
        player: ctx.player, partySize: ctx.names.length, skills: ctx.skills, start: ctx.start, baselineCharm: ctx.cand.base, enhancement: ctx.enh,
        sure: ctx.sure, seeds: ctx.seeds.length, simHours: ctx.hours, maxDays: ctx.maxH / 24, lookaheadDays: ctx.lookH / 24, fall: ctx.fall, prices: path.basename(ctx.pricesFile), options: ctx.options,
        charmProfitMismatch: st.charmProfitMismatch, runs: st.rowsCount,
        baseline: st.base.segs.map((s) => ({ t0: s.t0, t1: s.t1, lv: s.lv, up: s.up })), charms, lookahead: st.look,
    };
    writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 1));
    const half = (se) => halfWidth(se, ctx.seeds.length - 1, ctx.sure / 100);
    const best = charms[0]?.peak;
    const tie = (p) => best && p && p !== best && Math.abs(best.gainUser - p.gainUser) < half(Math.hypot(best.se, p.se));
    const pm = (v, se) => { const range = half(se); return range === null ? M(v) : `${M(v)} ± ${M(range)}`; };
    const L = [];
    L.push(`# Charm what-if: ${ctx.player}`, '');
    L.push(`Per user = party profit per day after 4% market tax / ${ctx.names.length}. Each ± is the ${ctx.sure} % range over ${ctx.seeds.length} paired seeds x ${ctx.hours} sim h. Prices: ${path.basename(ctx.pricesFile)}, held fixed. Baseline: ${ctx.cand.base.hrid.split('/')[2]} +${ctx.cand.base.level} worn the whole time. Candidates: ${ctx.cand.style.split('/')[2]} style trains ${ctx.skills.join(', ')}; each candidate is the ${ctx.enh > 0 ? '+' + ctx.enh : ''} charm of that skill.`, '');
    L.push('| Charm | Sell at skill level | Day | Gain per day (per user) | Charm round trip | Wear-day profit (per user) | Cost per user | Payback days (per user) | Payback days (party) | Note |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const c of charms) {
        const p = c.peak;
        if (!p) { L.push(`| ${c.skill} | - | - | - | ${M(c.costRound)} | - | - | - | - | no level-up measured |`); continue; }
        const note = [p === best ? 'best' : tie(p) ? 'tie with the best (inside the range of their difference)' : '', c.past ? '' : `no peak by day ${ctx.maxH / 24}: still rising`, p.provisional ? 'provisional' : ''].filter(Boolean).join('; ');
        L.push(`| ${c.skill} | ${p.level} | ${p.days.toFixed(1)} | ${pm(p.gainUser, p.se)} | ${M(p.costRound)} | ${M(p.wearUser)} | ${M(p.costUser)} | ${D(p.paybackUserDays)} | ${D(p.paybackPartyDays)} | ${note} |`);
    }
    L.push('', '## Every branch', '');
    for (const c of charms) {
        L.push(`### ${c.skill}`, '', '| Skill level | Day | Gain per day (per user) | Cost per user | Payback days (per user) |', '|---|---|---|---|---|');
        for (const b of c.branches) L.push(`| ${b.level} | ${b.days.toFixed(1)} | ${pm(b.gainUser, b.se)} | ${M(b.costUser)} | ${D(b.paybackUserDays)} |`);
        L.push('');
    }
    L.push('## Look-ahead', '', `The best branches followed ${ctx.lookH / 24} days with the baseline charm back on, against the baseline at the same time.`, '');
    for (const l of st.look) L.push(`- ${l.skill} sold at ${l.level}: gain per day at the swap ${pm(l.atSwap.mean, l.atSwap.se)}, ${l.days} days later ${l.after ? pm(l.after.mean, l.after.se) : 'not measured'}.`);
    L.push('', `Check: profit is the same whichever charm is worn, on every seed run with two charms at one level vector (largest difference ${M(st.charmProfitMismatch)}).`);
    writeFileSync(path.join(OUT, 'result.md'), L.join('\n') + '\n');
    console.log(L.slice(0, 6 + charms.length).join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
