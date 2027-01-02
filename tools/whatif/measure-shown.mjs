// How far the figure a race shows for its leader is from the truth, by what it rests on: whole drinks races (core.mjs) on the synthetic pool, each with its own made-up true gains and noise, so the
// true gain of every change is known. Test tooling, no engine run. Code doc: docs/codebase/whatif-runner.md, "Reading seeds".
//   race: the race's own runs (those that chose the leader: the best of many looks too good); fresh: the reading seeds alone; both: the two together;
//   late: the reading seeds and the race's runs from after the check's verdict on them (none of those chose the change as a leader).
// It also counts what more fresh runs for every standing leader, in every round, would add to a race (--step of them a round).
// Usage: node tools/whatif/measure-shown.mjs [--from 1] [--count 40] [--rounds 5,10,20,40] [--spread 15000] [--scale 12000] [--out <file.jsonl>] | --read <file.jsonl>[,<file.jsonl>]
//   spread: of one run's party loot (1 % of a player's own profit, the tie width, is 24 000 of it); scale: of one drink's true worth
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseFlags, makeArg, list } from './options.mjs';
import { loadScenario, runSynthetic, effectOf, joinSteps } from './synthetic.mjs';
import { buyerNet } from './buyer.mjs';
import { tMult } from './rounds.mjs';

const arg = makeArg(parseFlags(process.argv.slice(2)));
const from = Number(arg('from', 1)), count = Number(arg('count', 40)), at = list(arg('rounds', '5,10,20,40')).map(Number), spread = Number(arg('spread', 15000)), scale = Number(arg('scale', 12000)), out = arg('out', null), read = arg('read', null);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const random = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const DRINKS = ['melee_coffee', 'super_melee_coffee', 'ultra_melee_coffee', 'lucky_coffee', 'swiftness_coffee', 'critical_coffee', 'wisdom_coffee', 'stamina_coffee', 'super_stamina_coffee', 'ultra_stamina_coffee', 'defense_coffee', 'super_defense_coffee', 'attack_coffee', 'super_attack_coffee', 'ultra_attack_coffee', 'intelligence_coffee', 'super_intelligence_coffee'];
function scenarioOf(seed) {
    const s = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), rnd = random(seed * 7919);
    s.effects = s.players.flatMap((p) => DRINKS.map((d) => ({ match: { op: 'drink', player: p.name, item: '/items/' + d }, loot: (rnd() * 1.4 - 0.2) * scale * s.players.length })));
    s.model = { ...s.model, noiseSalt: 'shown' + seed, lootSd50: spread, supplies: Object.fromEntries(s.players.map((p) => [p.name, 200000])) };
    s.request = { ...s.request, levers: ['drinks'], 'max-steps': 0 };
    return s;
}

async function searchOf(seed) {
    const s = scenarioOf(seed), n = s.players.length, runs = new Map(), opsOf = new Map(), log = console.log; // variant -> { seed: checkpoint }; the id of a change -> its variant and true gain
    console.log = () => {};
    const got = await runSynthetic(s, {}, { poolWrap: (p) => ({ ...p, async run(t) { const r = await p.run(t); if (r && t.checkpoints.includes(50)) { (runs.get(t.variant) || runs.set(t.variant, { ops: t.ops, by: new Map() }).get(t.variant)).by.set(t.seed, r.checkpoints[t.checkpoints.indexOf(50)]); } return r; } }) });
    console.log = log;
    for (const [variant, v] of runs) opsOf.set(JSON.stringify(v.ops), variant);
    const base = runs.get(opsOf.get('[]')), idOps = new Map(), lines = [];
    // A drinks change's id names its player and its drinks: the variant is the one whose ops put those drinks there.
    for (const [variant, v] of runs) if (v.ops.length) idOps.set(`${v.ops[0].player}:${v.ops.map((o) => `${o.index}=${o.item}`).sort().join()}`, variant);
    const variantOf = (l) => idOps.get(`${l.player}:${l.change.slots.map((x) => `${x.index}=${x.item}`).sort().join()}`);
    const figure = (variant, player, seeds, baseSeeds) => { const v = runs.get(variant), pick = (x, ss) => ss.map((k) => x.by.get(k)); const f = buyerNet(pick(v, seeds), pick(base, baseSeeds), player, n, 'unpaired', 2, pick(base, seeds)); return { v: f.net, half: tMult(0.99, f.df) * f.se, se: f.se }; };
    const truth = (variant) => joinSteps(runs.get(variant).ops).reduce((a, op) => a + (effectOf(s, op)?.loot ?? 0), 0) / n;
    const upTo = (k, start = 0) => Array.from({ length: k }, (_, i) => start + i + 1);
    let more = 0; const last = new Map(), verdictK = new Map(); // the reading seeds a change had the round before; the race's runs it had at its verdict
    const races = got.rounds.filter((r) => r.stage === 'drinks' && (r.race ?? 1) === 1), step1 = { extra: 0 };
    for (const r of races) {
        let baseMore = 0;
        for (const p of r.pools) {
            const live = p.leaders.filter((l) => l.status !== 'refuted' && l.status !== 'near' && l.readingSeeds > 0);
            for (const l of live) { const was = last.get(l.id); if (was === l.readingSeeds) { step1.extra++; baseMore = 1; } else verdictK.set(l.id, l.seeds); last.set(l.id, l.readingSeeds); }
            if (!at.includes(r.round) || !live.length) continue;
            const rows = live.map((l) => { const v = variantOf(l), k = upTo(l.seeds), f = upTo(l.readingSeeds, 20000), b = upTo(2 * l.seeds).filter((x) => base.by.has(x)); return { id: l.id, k: l.seeds, f: l.readingSeeds, truth: truth(v), screen: l.screen * n, race: figure(v, l.player, k, b), fresh: f.length > 1 ? figure(v, l.player, f, f) : null, both: figure(v, l.player, [...k, ...f], [...b, ...f]), late: ((x) => (x.length + f.length > 1 ? figure(v, l.player, [...x, ...f], [...b.filter((y) => y > verdictK.get(l.id)), ...f]) : null))(k.filter((y) => y > verdictK.get(l.id))) }; }).sort((a, b) => b.race.v - a.race.v);
            lines.push({ seed, pool: p.key, round: r.round, standing: p.contending, rows });
        }
        more += baseMore;
    }
    const raceRuns = [...runs.values()].reduce((a, v) => a + v.by.size, 0);
    return [{ seed, rounds: races.length, runs: got.runs, raceRuns, extra: step1.extra + more }, ...lines];
}

const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const pm = (x, d = 2) => { const m = mean(x), sd = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1)); return `${m.toFixed(d)} ± ${(tMult(0.99, x.length - 1) * sd / Math.sqrt(x.length)).toFixed(d)}`; };
function report(all) {
    const searches = all.filter((l) => l.runs), pools = all.filter((l) => l.rows), TIE = 8000;
    for (const step of [1, 2]) console.log(`${step} more fresh run(s) a round for every standing leader: ${pm(searches.map((s) => 100 * step * s.extra / s.raceRuns), 1)} % more runs in the race (${searches.length} searches, ${pm(searches.map((s) => s.rounds), 0)} rounds)`);
    for (const round of at) {
        const here = pools.filter((l) => l.round === round && l.rows[0].fresh);
        if (here.length < 5) { console.log(`round ${round}: ${here.length} races`); continue; }
        for (const [who, rowsOf] of [['the leader', (l) => [l.rows[0]]], ['every standing change shown', (l) => l.rows]]) {
            console.log(`round ${round}, ${who}, ${here.length} races (fresh runs ${mean(here.map((l) => l.rows[0].f)).toFixed(0)}):`);
            for (const way of ['race', 'fresh', 'both', 'late']) {
                const per = (f) => here.map((l) => mean(rowsOf(l).filter((r) => r[way]).map(f)));
                console.log(`  ${way.padEnd(5)} too high by ${pm(per((r) => 100 * (r[way].v - r.truth) / TIE), 1)} % of the tie width, ${pm(per((r) => (r[way].v - r.truth) / r[way].se))} errors; its 99 % range misses the truth in ${pm(per((r) => 100 * (Math.abs(r[way].v - r.truth) > r[way].half)), 1)} %; half range ${pm(per((r) => 100 * r[way].half / TIE), 1)} % of the tie width`);
            }
            if (who === 'the leader') { const best = (l) => [...l.rows].sort((a, b) => b.truth - a.truth)[0].id, top = (l, way) => [...l.rows].filter((r) => r[way]).sort((a, b) => b[way].v - a[way].v)[0]?.id, many = here.filter((l) => l.rows.length > 1); if (many.length > 4) for (const way of ['race', 'fresh', 'both', 'late']) console.log(`  the top one by ${way.padEnd(5)}: the truly best of those shown in ${pm(many.map((l) => 100 * (top(l, way) === best(l))), 1)} %, the race's own top in ${pm(many.map((l) => 100 * (top(l, way) === l.rows[0].id)), 1)} % (${many.length} races)`); }
        }
    }
}
if (read) report(list(read).flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l))));
else {
    const all = [];
    for (let seed = from; seed < from + count; seed++) { const got = await searchOf(seed); all.push(...got); if (out) appendFileSync(out, got.map((l) => JSON.stringify(l)).join('\n') + '\n'); }
    report(all);
}
