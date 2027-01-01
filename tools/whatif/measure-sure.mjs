// How often a search loses the truly best change, by how sure it must be (--sure, level.mjs): whole searches (core.mjs) on the synthetic pool, each with its own made-up true gains and
// noise, so the best change is known. Test tooling, no engine run. Code doc: docs/codebase/whatif-runner.md, "How sure".
// Usage: node tools/whatif/measure-sure.mjs --levels before,90,99 --from 1 --count 200 --out <file.jsonl> [--ups 6] [--spread 15000] [--scale 20000]
//   one line per search: { level, seed, best: how the truly best change ended, kept, picked, worse: the picked change's true gain per Coin over the best one's, outs: the changes ruled out by another one, wrong: those of them that are truly better than it }
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseFlags, makeArg, list } from './options.mjs';
import { loadScenario, runSynthetic } from './synthetic.mjs';

const arg = makeArg(parseFlags(process.argv.slice(2)));
const levels = list(arg('levels', 'before,99')), from = Number(arg('from', 1)), count = Number(arg('count', 10)), out = arg('out', null), ups = Number(arg('ups', 6)), spread = Number(arg('spread', 15000)), scale = Number(arg('scale', 20000));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const plain = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));

// A small random generator of its own (mulberry32), so a seed gives the same party everywhere.
const random = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// Every step on a slot is worth something like its price: most pay back in about the same time, some lose, as a real party's upgrades do.
function scenarioOf(seed) {
    const s = structuredClone(plain), rnd = random(seed * 7919), n = s.players.length;
    s.effects = [];
    for (const p of s.players) for (const slot of ['head', 'body', 'legs']) {
        let loot = 0;
        for (let delta = 1; delta <= ups; delta++) { loot += (rnd() * 1.3 - 0.3) * scale * n * (0.6 + 0.4 * delta); s.effects.push({ match: { op: 'enhance', player: p.name, slot, delta }, loot }); }
    }
    s.model = { ...s.model, noiseSalt: 'sure' + seed, lootSd50: spread, supplies: Object.fromEntries(s.players.map((p) => [p.name, 200000])) };
    s.request = { ...s.request, levers: ['equip'], 'max-up': ups, 'max-payback': 0 };
    return s;
}
const log = console.log;
for (let seed = from; seed < from + count; seed++) for (const level of levels) {
    const s = scenarioOf(seed), t0 = Date.now();
    console.log = () => {};
    const ask = (steps) => runSynthetic(s, { 'max-steps': steps, ...(level === 'before' ? {} : { sure: level }) }), race = await ask(0), run = await ask(1); // the first race alone (who is ruled out), and with the check of what it offers
    console.log = log;
    const n = s.players.length, gainOf = (c) => { const m = /^(\w+):(\w+)=.*\+(\d+)$/.exec(c.id); return s.effects.find((e) => e.match.player === m[1] && e.match.slot === m[2] && e.match.delta === Number(m[3]) - 4).loot / n; };
    const paid = race.result.changes.filter((c) => c.cost > 0 && /=/.test(c.id)).map((c) => ({ ...c, worth: gainOf(c) / c.cost })).sort((a, b) => b.worth - a.worth), best = paid[0];
    const step = run.result.steps[0], taken = step ? (step.members ?? [step]).map((m) => m.id) : [], picks = paid.filter((c) => taken.includes(c.id));
    const worth = new Map(paid.map((c) => [c.id, c.worth])), outs = paid.filter((c) => c.state === 'out' && c.why?.out === 'beaten' && c.why.by?.some((b) => worth.has(b))), wrong = outs.filter((c) => c.why.by.some((b) => worth.has(b) && worth.get(b) < c.worth));
    const line = { level, seed, changes: paid.length, best: best.state, why: best.why?.out ?? null, by: best.why?.by?.[0] ?? null, kept: best.state !== 'out', picked: taken.includes(best.id), steps: taken.length, outs: outs.length, wrong: wrong.length, next: paid[1].worth / best.worth,
        worse: picks.length ? picks[0].worth / best.worth : null, loses: picks.some((c) => c.worth < 0), runs: run.runs, notConfirmed: run.result.notConfirmed.length, ms: Date.now() - t0 };
    if (out) appendFileSync(out, JSON.stringify(line) + '\n'); else log(JSON.stringify(line));
}
