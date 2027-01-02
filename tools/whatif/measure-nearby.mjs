// What the values around a trigger winner cost and bring (nearby.mjs): whole trigger searches of one step (core.mjs) on the synthetic pool, where the worth of every value of a trigger is a
// made-up curve, so the best value is known. Test tooling, no engine run. Code doc: docs/codebase/whatif-runner.md, "Nearby trigger values".
// Each search: the runs and simulated hours until its first step is taken, and how far the value taken is below the best one, in tie widths (1 % of the player's own profit a day).
// Usage: node tools/whatif/measure-nearby.mjs [--from 1] [--count 20] [--tools <another copy's tools/whatif>] --out <file.jsonl> | --read <old.jsonl> --with <new.jsonl> (the same searches, paired)
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parseFlags, makeArg } from './options.mjs';
import { loadScenario, curveLoot } from './synthetic.mjs';
import { tMult } from './rounds.mjs';

const arg = makeArg(parseFlags(process.argv.slice(2)));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), P = '/combat_trigger_', GE = P + 'comparators/greater_than_equal';
const random = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const TIE = 100000; // 1 % of a profit of 10M a day
export function scenarioOf(seed) {
    const s = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), rnd = random(seed * 7919), player = s.players[0], between = (a, b) => a + (b - a) * rnd();
    const owners = ['/abilities/frost_surge', '/abilities/mana_spring'], term = { dependencyHrid: P + 'dependencies/all_enemies', conditionHrid: P + 'conditions/current_hp', comparatorHrid: GE, value: 1 };
    player.abilities = owners.map((abilityHrid) => ({ abilityHrid, level: 50 }));
    player.triggerMap = Object.fromEntries(owners.map((h) => [h, [{ ...term }]]));
    s.players = [player];
    // What the count saw: the enemies' health, 1 to about 4000; and each ability's worth over its value, a hill somewhere in it (straight lines on a log scale's points).
    const seen = Array.from({ length: 400 }, () => Math.round(Math.exp(between(4, 8.3))));
    s.probe = { [player.name]: Object.fromEntries(owners.map((h) => [h, { 'all_enemies/current_hp': { n: seen.length, s: seen } }])) };
    s.effects = owners.map((hrid, i) => {
        const top = between(4.5, 8), wide = between(0.6, 2), high = TIE * (i ? between(0, 12) : between(3, 18)), worth = (v) => high * Math.exp(-(((Math.log(v) - top) / wide) ** 2));
        const points = Array.from({ length: 90 }, (_, j) => Math.round(Math.exp(j * 0.1))).filter((v, j, a) => v !== a[j - 1]), at1 = worth(1);
        return { match: { op: 'trigger', player: player.name, hrid }, loot: -2 * TIE, curve: { term: 0, of: 1, cmp: GE, points: points.map((v) => [v, 2 * TIE + worth(v) - at1]) } };
    });
    s.model = { ...s.model, lootPerDay: 100 * TIE, lootSd50: TIE * between(0.9, 1.9), suppliesSd50: 0, supplies: { [player.name]: 0 }, noiseSalt: 'near' + seed };
    s.budgets = { [player.name]: 1000000000 };
    s.plainProbe = true;
    s.request = { ...s.request, levers: ['triggers'], 'max-steps': 1, slots: undefined };
    return s;
}

async function searchOf(seed, runSynthetic) {
    const s = scenarioOf(seed), best = Math.max(0, ...s.effects.flatMap((e) => e.curve.points.map(([, loot]) => loot + e.loot)));
    let runs = 0, hours = 0, race = null;
    const log = console.log; console.log = () => {};
    let got;
    try {
        got = await runSynthetic(s, {}, {
            poolWrap: (p) => ({ ...p, async run(t) { const r = await p.run(t); if (r) { runs++; hours += Math.max(...t.checkpoints); } return r; } }),
            onProgress: (p) => { if (race === null && p.stageEnded === 'screen') race = { runs, hours, rounds: p.round }; },
            onRound: (rec, stop) => { if (rec.stage === 'greedy step 1') stop.requested = true; },
        });
    } finally { console.log = log; }
    const step = got.result.steps[0] ?? null, op = step?.ops?.[0], effect = op && s.effects.find((e) => e.match.hrid === op.hrid), gain = op ? effect.loot + curveLoot(effect.curve, op) : 0;
    return { seed, id: step?.id ?? null, best: best / TIE, loss: (best - gain) / TIE, runs, hours, race };
}

if (arg('read', null)) {
    const load = (f) => new Map(readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.seed, r]));
    const was = load(arg('read', null)), now = load(arg('with', null)), both = [...was.keys()].filter((k) => now.has(k)), pairs = both.map((k) => [was.get(k), now.get(k)]);
    const stat = (xs) => { const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)); return `${m.toFixed(3)} ± ${(tMult(0.99, n - 1) * sd / Math.sqrt(n)).toFixed(3)}`; };
    const total = (i, k) => pairs.reduce((a, p) => a + p[i][k], 0);
    // (a ratio of two sums: its margin from the spread of each search's share of the difference)
    const saved = (k) => { const r = total(1, k) / total(0, k), m = total(0, k) / pairs.length; return `${(100 * (1 - r)).toFixed(1)} % ± ${(100 * tMult(0.99, pairs.length - 1) * Math.sqrt(pairs.reduce((a, p) => a + (p[1][k] - r * p[0][k]) ** 2, 0) / (pairs.length - 1) / pairs.length) / m).toFixed(1)}`; };
    console.log(`${pairs.length} searches, 99 % margins; below the best value, in tie widths: old ${stat(pairs.map((p) => p[0].loss))}, new ${stat(pairs.map((p) => p[1].loss))}, new minus old ${stat(pairs.map((p) => p[1].loss - p[0].loss))}`);
    console.log(`saved until the step is taken: runs ${saved('runs')}, simulated hours ${saved('hours')}; a search: runs ${(total(0, 'runs') / pairs.length).toFixed(0)} -> ${(total(1, 'runs') / pairs.length).toFixed(0)}, hours ${(total(0, 'hours') / pairs.length).toFixed(0)} -> ${(total(1, 'hours') / pairs.length).toFixed(0)}`);
    console.log(`more than a tie width below the best: old ${pairs.filter((p) => p[0].loss > 1).length}, new ${pairs.filter((p) => p[1].loss > 1).length}; no step: old ${pairs.filter((p) => !p[0].id).length}, new ${pairs.filter((p) => !p[1].id).length}; the race alone: runs ${(pairs.reduce((a, p) => a + (p[0].race?.runs ?? 0), 0) / pairs.length).toFixed(0)} -> ${(pairs.reduce((a, p) => a + (p[1].race?.runs ?? 0), 0) / pairs.length).toFixed(0)}`);
} else if (arg('count', null)) {
    const tools = path.resolve(arg('tools', path.dirname(fileURLToPath(import.meta.url)))), { runSynthetic } = await import(pathToFileURL(path.join(tools, 'synthetic.mjs')).href);
    const from = Number(arg('from', 1)), count = Number(arg('count', 20)), out = arg('out', null);
    for (let i = from; i < from + count; i++) { const r = JSON.stringify(await searchOf(i, runSynthetic)); if (out) appendFileSync(out, r + '\n'); else console.log(r); }
}
