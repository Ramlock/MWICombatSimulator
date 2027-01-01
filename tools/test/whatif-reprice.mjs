// A stored run is priced again: it keeps its drops and what was used, so at another day's prices (or with the Cowbell setting changed) it is worth what a
// new run of the same fights would be, to the last digit, and a search over stored runs simulates only what the new prices ask for.
// Every stage that reads a run is tried: the gear race, charms with a week of MooPass, books, whole loadouts with their final check, a dungeon (its chests, keys and tokens),
// and the places look. Arguments after -- name the parts to run (run, gear, charms, books, loadout, dungeon, dungeon-zero, look); none: all of them.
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
const only = process.argv.slice(2), on = (part) => !only.length || only.includes(part);
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.trim());

const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-reprice-'));
try {
    const E = await mod('tools/whatif/engine.mjs');
    const { writeSetups } = await mod('tools/whatif/runner/server.mjs');
    const party = JSON.parse(readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8')).players;
    // Two price lists: the committed one, and one where every item moved by its own factor (0.4 to 1.9), up or down.
    const A = E.DEFAULT_PRICES, B = path.join(tmp, 'other.json'), market = JSON.parse(readFileSync(A, 'utf8'));
    Object.values(market.marketData).forEach((levels, i) => { const f = 0.4 + (i * 7 % 16) / 10; for (const q of Object.values(levels)) for (const k of ['a', 'b']) if (q[k] > 0) q[k] = Math.max(1, Math.round(q[k] * f)); });
    for (const k of ['entry', 'chest']) for (const q of Object.values(market.marketData[`/items/chimerical_${k}_key`])) q.a = Math.round(q.a / 2); // (cheap keys: the dungeon pays at both lists)
    writeFileSync(B, JSON.stringify(market));
    const strong = party.map((p) => { const x = structuredClone(p); for (const k of Object.keys(x.player)) if (/Level$/.test(k)) x.player[k] = 1000; return x; });

    // ---- (1) A run ----
    if (on('run')) {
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

    // A dungeon's run: its chests and keys are worked out at the prices asked, a chest that is not worth its key any more included.
    const C = path.join(tmp, 'dear-key.json'), dear = JSON.parse(readFileSync(A, 'utf8'));
    dear.marketData['/items/pirate_chest_key']['0'].a *= 100;
    writeFileSync(C, JSON.stringify(dear));
    const den = async (prices) => { const log = console.log; console.log = () => {}; try { return (await E.runParty({ setups: strong, seed: 3, checkpoints: [1, 2], zone: '/actions/combat/pirate_cove', tier: 0, comdrop: 20, comexp: 20, prices })).checkpoints; } finally { console.log = log; } };
    const dA = await den(A), dB = await den(B), dC = await den(C);
    check(dA[1].dungeon.completed > 0 && dA[1].dungeon.perRun.shut.length === 0 && dC[1].dungeon.perRun.shut.length > 0, 'a dungeon run: the chest is opened at one price list and left shut at another');
    check(text(stored(dA).map(E.priceRun(B))) === text(dB) && text(stored(dA).map(E.priceRun(C))) === text(dC) && text(stored(dC).map(E.priceRun(A))) === text(dA), 'a stored dungeon run at new prices is the new run at those prices, to the last digit, its chest opened or left shut by them');
    }

    // ---- (2) A search over the runs of a search at other prices ----
    const dir = (n) => { const d = path.join(tmp, n); mkdirSync(d); return d; };
    const node = (tool, args) => { const r = spawnSync(process.execPath, [path.join(root, 'tools/whatif', tool), ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`${tool} ended ${r.status}: ${r.stderr?.slice(-600)}`); return r.stdout; };
    const runsIn = (out) => new Map(lines(path.join(out, 'runs.jsonl')).map((l) => { const j = JSON.parse(l); return [j.key + '#' + j.seed, j]; }));
    // The whole result but its clocks, its folder and the counts of runs made in this call.
    const figures = (r) => JSON.parse(JSON.stringify(r, (k, v) => (/timing|elapsed|seconds|wall|^args$|^simHours(All)?$/i.test(k) ? undefined : v)));
    const apart = (x, y, at = '') => (x && y && typeof x === 'object' && typeof y === 'object' ? [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => apart(x[k], y[k], at ? `${at}.${k}` : k)) : Object.is(x, y) ? [] : [at]);
    const told = (list) => `${list.length} figures differ, in ${[...new Set(list.map((p) => p.split('.')[0]))].join(', ')}; the first: ${list.slice(0, 3).join(', ')}`;
    const LISTS = [A, B];
    function compare(part, setups, flags, tries, [A, B] = LISTS) {
        if (!on(part)) return;
        const t0 = Date.now(), setupsDir = path.join(tmp, part + '-setups');
        writeSetups(setups, setupsDir);
        const search = (out, prices) => {
            const log = node('optimize.mjs', ['--out', out, '--setups', setupsDir, '--prices', prices, '--players', setups[0].name, '--budget', '1e12', '--goal', 'profit', '--ahead', '0', ...flags]);
            return { log, result: JSON.parse(readFileSync(path.join(out, 'result.json'), 'utf8')), runs: runsIn(out) };
        };
        const first = search(dir(part + '-a'), A), fresh = search(dir(part + '-b'), B), again = dir(part + '-b-over-a');
        copyFileSync(path.join(tmp, part + '-a', 'runs.jsonl'), path.join(again, 'runs.jsonl'));
        const over = search(again, B), made = over.runs.size - first.runs.size, missing = [...fresh.runs.keys()].filter((id) => !first.runs.has(id)), off = apart(figures(over.result), figures(fresh.result));
        const what = tries(fresh.result);
        check(what.ok, `${part}: the search tries ${what.text}`, JSON.stringify(what));
        check(apart(figures(first.result), figures(fresh.result)).length > 0, `${part}: the new prices give other figures`);
        check(off.length === 0, `${part}: a search over the stored runs gives the result of a search from nothing at the new prices`, told(off));
        check(made === missing.length && made < fresh.runs.size, `${part}: and makes only the runs the new prices ask for (${made} of ${fresh.runs.size})`, `missing ${missing.length}`);
        check([...first.runs.values()].every((r) => r.checkpoints.every((cp) => cp.loot && Object.keys(cp.loot.players).length === setups.length)), `${part}: every stored run keeps each player's drops`);
        check(!readFileSync(path.join(again, 'result.json'), 'utf8').includes('"loot":{'), `${part}: the result does not carry them`);
        console.log(`(${part}: ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
        return { first, fresh, setupsDir };
    }
    const FLY = ['--zone', '/actions/combat/fly', '--tier', '0'], one = [party[0]], short = ['--unit-hours', '1', '--confirm-hours', '2', '--confirm-seeds', '4', '--books-first-hours', '1', '--max-rounds', '2', '--max-steps', '2'];
    const gear = compare('gear', party, [...FLY, '--levers', 'equip,houses', '--slots', 'head,body,main_hand,ring', '--unit-hours', '1', '--confirm-hours', '1', '--max-rounds', '3', '--max-steps', '2', '--z', '0'], (r) => ({ ok: r.candidateList.length > 50, text: `${r.candidateList.length} changes` }));
    // Runs stored before they kept their drops: not read, said so, and the search gives the result of a search from nothing.
    if (gear) {
        const old = dir('gear-old'), strip = (r) => ({ ...r, checkpoints: r.checkpoints.map(({ loot, ...cp }) => cp) });
        writeFileSync(path.join(old, 'runs.jsonl'), [...gear.first.runs.values()].map((r) => JSON.stringify(strip(r)) + '\n').join(''));
        const log = node('optimize.mjs', ['--out', old, '--setups', gear.setupsDir, '--prices', B, '--players', party[0].name, '--budget', '1e12', '--goal', 'profit', '--ahead', '0', ...FLY, '--levers', 'equip,houses', '--slots', 'head,body,main_hand,ring', '--unit-hours', '1', '--confirm-hours', '1', '--max-rounds', '3', '--max-steps', '2', '--z', '0']);
        const off = apart(figures(JSON.parse(readFileSync(path.join(old, 'result.json'), 'utf8'))), figures(gear.fresh.result));
        check(log.includes(`${gear.first.runs.size} stored runs hold no drops`) && off.length === 0, 'runs stored without their drops are not read, the log says so, and the result is that of a search from nothing', told(off));
    }
    compare('charms', one, [...FLY, ...short, '--levers', 'charms', '--max-payback', '300'], (r) => { const all = [...r.charms ?? [], ...r.charmsApart ?? []], n = (k) => all.filter((x) => x.kind === k).length; return { ok: n('charm') > 0 && n('moopass') > 0, text: `charms (${n('charm')} rows) and a week of MooPass (${n('moopass')})` }; });
    const exportFile = path.join(tmp, 'export.json');
    writeFileSync(exportFile, JSON.stringify({ [one[0].name]: { name: one[0].name, inventory: [], learnedAbilities: [{ abilityHrid: '/abilities/poke', level: 10, experience: 5000 }] } }));
    compare('books', one, [...FLY, '--confirm-hours', '1', ...short, '--levers', 'abilitylevels,books', '--export', exportFile, '--max-payback', '300'], (r) => { const n = (r.books?.length ?? 0) + (r.booksApart?.length ?? 0); return { ok: n > 0, text: `books (${n} rows)`, keys: Object.keys(r) }; });
    compare('loadout', one, [...FLY, ...short, '--levers', 'loadout', '--export', exportFile, '--loadout-keep', '2', '--loadout-runs', '2', '--max-payback', '300'], (r) => { const l = r.loadout?.[one[0].name]; return { ok: (l?.best?.length ?? 0) > 0, text: `whole loadouts (${l?.loadouts})`, keys: Object.keys(r) }; });
    // (with its tokens at 0 a dungeon pays only with keys at a tenth of their price: a search for profit is refused otherwise)
    const cheap = (file) => { const m = JSON.parse(readFileSync(file, 'utf8')), to = file === A ? path.join(tmp, 'a-cheap-keys.json') : path.join(tmp, 'b-cheap-keys.json'); for (const k of ['entry', 'chest']) m.marketData[`/items/chimerical_${k}_key`]['0'].a = Math.round(m.marketData[`/items/chimerical_${k}_key`]['0'].a / 10); writeFileSync(to, JSON.stringify(m)); return to; };
    for (const tokens of ['shop', 'zero']) compare(tokens === 'shop' ? 'dungeon' : 'dungeon-zero', strong, ['--zone', '/actions/combat/chimerical_den', '--tier', '0', '--unit-hours', '1', '--confirm-hours', '1', '--confirm-seeds', '4', '--max-rounds', '2', '--max-steps', '1', '--levers', 'equip', '--slots', 'head,ring', '--max-up', '1', '--swap-levels', '0', '--z', '0', '--tokens', tokens], (r) => ({ ok: !r.refused && r.dungeon?.completed > 0 && r.candidateList?.length > 5, text: `${r.candidateList?.length} changes in a dungeon, its tokens at ${tokens}`, refused: r.refused }), tokens === 'zero' ? LISTS.map(cheap) : LISTS);

    // ---- (3) The places look over the runs of a look at other prices ----
    if (on('look')) {
        const setupsDir = path.join(tmp, 'look-setups');
        writeSetups(party, setupsDir);
        const look = (name, prices, cacheFrom) => {
            const out = dir('look-' + name), spec = path.join(out, 'spec.json');
            writeFileSync(spec, JSON.stringify({ goal: 'profit', players: party.length, seeds: [1, 2, 3], hours: 1, cacheFrom, items: [0, 1].map((tier) => ({ key: 'fly#' + tier, zone: '/actions/combat/fly', tier, setupsDir, prices, ops: [] })) }));
            node('look.mjs', ['--out', out, '--spec', spec]);
            return JSON.parse(readFileSync(path.join(out, 'look.json'), 'utf8'));
        };
        const a = look('a', A, []), b = look('b', B, []), over = look('b-over-a', B, [path.join(tmp, 'look-a', 'runs.jsonl')]), off = apart(over.figures, b.figures);
        check(apart(a.figures, b.figures).length > 0 && off.length === 0 && over.runsMade === 0, 'look: a look over the stored runs gives the figures of a look from nothing at the new prices, and makes no run', `${told(off)}; made ${over.runsMade}`);
    }
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
