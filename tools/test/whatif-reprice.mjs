// A stored run is priced again: it keeps its drops and what was used, so at another day's prices (or with the Cowbell setting changed) it is worth what a
// new run of the same fights would be, to the last digit, and a search over stored runs simulates only what the new prices ask for.
// Code doc: docs/codebase/whatif-runner.md, "A stored run at new prices".
import './heavyrun-guard.mjs';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (rel) => import(pathToFileURL(path.join(root, rel)).href);
let fails = 0;
const check = (ok, what, more = '') => { if (!ok) fails++; console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || !more ? '' : ': ' + more}`); };
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.trim());

const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-reprice-'));
try {
    const E = await mod('tools/whatif/engine.mjs');
    const { writeSetups } = await mod('tools/whatif/runner/server.mjs');
    const party = JSON.parse(readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8')).players;
    // Two price lists: the committed one, and one where every item moved by its own factor (0.4 to 1.9), up or down.
    const A = E.DEFAULT_PRICES, B = path.join(tmp, 'other.json'), market = JSON.parse(readFileSync(A, 'utf8'));
    Object.values(market.marketData).forEach((levels, i) => { const f = 0.4 + (i * 7 % 16) / 10; for (const q of Object.values(levels)) for (const k of ['a', 'b']) if (q[k] > 0) q[k] = Math.max(1, Math.round(q[k] * f)); });
    writeFileSync(B, JSON.stringify(market));

    // ---- (1) A run ----
    const run = async (prices, cowbells = false) => (await E.runParty({ setups: party, seed: 3, checkpoints: [1, 3], zone: '/actions/combat/fly', tier: 0, comdrop: 20, comexp: 20, prices, cowbells })).checkpoints;
    const text = (cps) => JSON.stringify(cps), stored = (cps) => JSON.parse(text(cps)); // as a run store keeps it
    const a = await run(A), b = await run(B), aCow = await run(A, true);
    check(text(a) !== text(b) && a[1].party.profitAfterTaxPerDay !== b[1].party.profitAfterTaxPerDay, 'the two price lists give two profits');
    check(text(stored(a).map(E.priceRun(B))) === text(b), 'a stored run at new prices is the new run at those prices, to the last digit');
    check(text(stored(b).map(E.priceRun(A))) === text(a), 'and back again');
    check(text(aCow) !== text(a) && text(stored(a).map(E.priceRun(A, { cowbells: true }))) === text(aCow), 'the same with the Cowbell setting changed');
    const { loot, ...old } = stored(a)[0];
    let refused = null; try { E.priceRun(B)(old); } catch (e) { refused = e.message; }
    check(/cannot be priced/.test(refused ?? ''), 'a run stored without its drops is refused, never read at its old money', refused);

    // ---- (2) A search over the runs of a search at other prices ----
    const setupsDir = path.join(tmp, 'setups');
    writeSetups(party, setupsDir);
    const search = (out, prices) => {
        const r = spawnSync(process.execPath, [path.join(root, 'tools/whatif/optimize.mjs'), '--out', out, '--setups', setupsDir, '--prices', prices, '--players', party[0].name, '--budget', '1e12', '--zone', '/actions/combat/fly', '--tier', '0',
            '--goal', 'profit', '--levers', 'equip,houses', '--slots', 'head,body,main_hand,ring', '--unit-hours', '1', '--confirm-hours', '1', '--max-rounds', '3', '--max-steps', '2', '--z', '0', '--ahead', '0'], { encoding: 'utf8', maxBuffer: 1 << 28 });
        if (r.status !== 0) throw new Error(`the search ended ${r.status}: ${r.stderr?.slice(-600)}`);
        const runs = new Map(lines(path.join(out, 'runs.jsonl')).map((l) => { const j = JSON.parse(l); return [j.key + '#' + j.seed, j]; }));
        return { result: JSON.parse(readFileSync(path.join(out, 'result.json'), 'utf8')), runs };
    };
    const dir = (n) => { const d = path.join(tmp, n); mkdirSync(d); return d; };
    const first = search(dir('a'), A), fresh = search(dir('b'), B), again = dir('b-over-a');
    copyFileSync(path.join(tmp, 'a', 'runs.jsonl'), path.join(again, 'runs.jsonl'));
    const over = search(again, B), made = over.runs.size - first.runs.size, missing = [...fresh.runs.keys()].filter((id) => !first.runs.has(id));
    // The whole result but its clocks, its folder and the counts of runs made in this call.
    const figures = (r) => JSON.stringify(r, (k, v) => (/timing|elapsed|seconds|wall|^args$|^simHours(All)?$/i.test(k) ? undefined : v));
    check(first.result.candidateList.length > 50, 'the search tries changes', String(first.result.candidateList.length));
    check(first.result.candidateList.every((c) => c.player === party[0].name && c.kind && c.ops?.length), 'each says who it is for, its kind and the ops that make it, so it can be measured alone');
    check(figures(first.result) !== figures(fresh.result), 'the new prices give other figures');
    check(figures(over.result) === figures(fresh.result), 'a search over the stored runs gives the result of a search from nothing at the new prices');
    check(made === missing.length && made < fresh.runs.size / 2, `and makes only the runs the new prices ask for (${made} of ${fresh.runs.size})`, `missing ${missing.length}`);
    check([...first.runs.values()].every((r) => r.checkpoints.every((cp) => cp.loot && Object.keys(cp.loot.players).length === party.length)), 'every stored run keeps each player\'s drops');
    check(!readFileSync(path.join(again, 'result.json'), 'utf8').includes('"loot":{"rare"'), 'the result does not carry them');
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
