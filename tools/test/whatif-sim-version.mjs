// Test: runs of two versions of the simulation are never mixed, and a finished search is never answered with another version's result.
// (1) The version (tools/whatif/simversion.cjs): a hash of every file of ours a run process loads, alike on Windows and Linux line ends, and the page's build has the same one.
// (2) The run key holds it. (3) The runner, with a fake search, updated between two calls: the same request is a new search, Resume starts afresh under the id
// it answers, the old search's report and result still open. (4) The same for a run of places, and Search anyway on an old one. (5) A real look stores its run
// under the key with the version.
// Usage: node tools/test/run-tests.mjs whatif-sim-version.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (p) => import(pathToFileURL(path.join(root, p)).href);
const { simVersion, simFiles } = await mod('tools/whatif/simversion.cjs');
const K = await mod('tools/whatif/runkey.mjs');
const R = await mod('tools/whatif/runner/server.mjs');
const { sha1 } = await mod('tools/whatif/node-shell.mjs');

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const throws = (f) => { try { f(); return false; } catch { return true; } };
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-simversion-test-'));
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
try {
    // ---- (1) The version ----
    const dir = path.join(tmp, 'sim'), money = ['src/money.mjs'], write = (f, text) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), text); };
    const put = (f, text) => write('src/combatsimulator/' + f, text), version = () => simVersion(dir, money);
    write(money[0], 'm\n'); put('a.js', 'one\ntwo\n'); put('data/map.json', '{"x":1}\n');
    const v0 = version();
    check(/^[0-9a-f]{12}$/.test(v0) && version() === v0, 'version: 12 hex digits, the same for the same files', v0);
    put('a.js', 'one\r\ntwo\r\n'); write(money[0], 'm\r\n');
    check(version() === v0, 'version: a checkout with Windows line ends has the same one');
    write(money[0], 'n\n');
    check(version() !== v0, 'version: a change of a file outside src/combatsimulator that a run goes through changes it');
    write(money[0], 'm\n'); put('data/map.json', '{"x":2}\n');
    const v1 = version();
    check(v1 !== v0, 'version: a change of the game data changes it');
    put('data/map.json', '{"x":1}\n'); put('b.js', '');
    check(![v0, v1].includes(version()), 'version: a new file changes it, an empty one too');
    check(throws(() => simVersion(path.join(tmp, 'none'))) && throws(() => simVersion(dir, ['src/none.mjs'])), 'version: a folder or a file that is not there throws, never a version of nothing');
    const now = simVersion(), require = createRequire(import.meta.url);
    const page = require(path.join(root, 'webpack.config.js')).plugins.map((p) => p.definitions?.__SIM_VERSION__).find(Boolean);
    check(page === JSON.stringify(now), 'version: the page is built with the version the runner reads from its own files', String(page));

    // Every file of ours a run process loads, told by Node itself: hooks set before anything else write each resolved address down.
    const seen = path.join(tmp, 'loaded.txt'), hooks = path.join(tmp, 'log-hooks.mjs'), reg = path.join(tmp, 'log-register.mjs');
    writeFileSync(hooks, `import { appendFileSync } from 'node:fs';\nexport async function resolve(s, c, next) { const r = await next(s, c); appendFileSync(${JSON.stringify(seen)}, r.url + String.fromCharCode(10)); return r; }\n`);
    writeFileSync(reg, `import { register } from 'node:module';\nregister(${JSON.stringify(pathToFileURL(hooks).href)});\n`);
    const load = spawnSync(process.execPath, ['--import', pathToFileURL(reg).href, '--input-type=module', '-e', `process.argv.push('--child'); await import(${JSON.stringify(pathToFileURL(path.join(root, 'tools/whatif/batch.mjs')).href)}); process.exit(0);`], { encoding: 'utf8', cwd: root });
    const loaded = [...new Set((existsSync(seen) ? readFileSync(seen, 'utf8') : '').split('\n').filter((u) => u.startsWith('file:')).map((u) => path.relative(root, fileURLToPath(u)).split(path.sep).join('/')))].filter((f) => !f.startsWith('..') && !path.isAbsolute(f) && !f.startsWith('node_modules/'));
    const hashed = new Set(simFiles()), missing = loaded.filter((f) => !hashed.has(f));
    check(load.status === 0 && loaded.length > 40 && ['src/unitPrice.mjs', 'src/whatif/applyOps.mjs', 'src/combatsimulator/combatSimulator.js'].every((f) => loaded.includes(f)) && !missing.length, `version: every file of ours a run process loads is hashed (${loaded.length} loaded)`, missing.join(', ') + ' ' + String(load.stderr).slice(-600));

    // ---- (2) The run key ----
    const generic = (name, weapon) => ({
        name, guildCombatBuffLevels: {}, achievements: {}, houseRooms: {}, triggerMap: {},
        player: { staminaLevel: 40, intelligenceLevel: 40, attackLevel: 40, meleeLevel: 40, defenseLevel: 40, rangedLevel: 40, magicLevel: 40, equipment: [{ itemLocationHrid: '/item_locations/main_hand', itemHrid: weapon, enhancementLevel: 0 }] },
        abilities: [null, null, null, null, null], food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] },
    });
    const party = [generic('Alpha', '/items/cheese_sword'), generic('Beta', '/items/cheese_mace')];
    const o = K.runOptions({ comdrop: 0, comexp: 0, tier: 0, zone: '/actions/combat/fly' }, 'f.json'), keyAt = (v) => K.runKey(sha1, party, [], K.keyOptionsOf(o, 'f.json', 'live', v));
    check(keyAt('aaa') === keyAt('aaa') && keyAt('aaa') !== keyAt('bbb'), 'run key: a run of one version never matches one of another');
    check(keyAt(null) !== keyAt('aaa') && !('simVersion' in K.keyOptionsOf(o, 'f.json', 'live', null)), 'run key: a synthetic run names no version');
    check(throws(() => K.keyOptionsOf(o, 'f.json', 'live')), 'run key: a shell that names no version is refused, never keyed without it');

    // ---- (3) The runner before and after an update ----
    const results = path.join(tmp, 'results'), fakes = [];
    const fake = (list) => (args, d) => { const h = { args, dir: d, stop() { setTimeout(() => h.onExit(3, ''), 5); } }; list.push(h); return h; };
    const runnerAt = async (v) => { const r = R.createRunner({ resultsDir: results, engine: 'abcd1234', simVersion: v, launch: fake(fakes), launchLook: fake([]), lowPriority: false }); return { r, url: await r.listen(0) }; };
    const call = async (at, p, body) => { const r = await fetch(at.url + p.slice(1), body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
    const settled = async (at, p) => { for (let i = 0; i < 200; i++) { const s = (await call(at, p)).json; if (s.state !== 'running') return s; await new Promise((r) => setTimeout(r, 10)); } return null; };
    const body = { setups: party, goal: 'profit', budgets: { Alpha: 5, Beta: 5 }, levers: ['equip'] }, body2 = { ...body, goal: 'exp' };
    // A search saved before searches carried a version: its folder has the id of the request alone.
    const before = path.join(results, R.searchId(body));
    mkdirSync(before, { recursive: true });
    writeFileSync(path.join(before, 'request.json'), JSON.stringify(body));
    writeFileSync(path.join(before, 'result.json'), JSON.stringify({ goal: 'profit', players: ['Alpha'], mark: 'before' }));

    const A = await runnerAt('aaa');
    const a1 = (await call(A, '/api/search', body)).json;
    check(a1.id !== path.basename(before) && fakes.length === 1, 'runner: a request whose stored result names no version is searched, not answered with it');
    writeFileSync(path.join(fakes[0].dir, 'result.json'), JSON.stringify({ goal: 'profit', players: ['Alpha'], mark: 'aaa' }));
    fakes[0].onExit(0, '');
    check((await call(A, '/api/search', body)).json.id === a1.id && fakes.length === 1, 'runner: the same request, the same version: the finished search, not run again');
    const a2 = (await call(A, '/api/search', body2)).json;
    await call(A, `/api/search/${a2.id}/stop`, {});
    await settled(A, '/api/search/' + a2.id);
    writeFileSync(path.join(fakes[1].dir, 'partial.json'), JSON.stringify({ goal: 'exp', players: ['Alpha'], mark: 'aaa stopped' }));
    const same = (await call(A, `/api/search/${a2.id}/stop`, {})).json;
    check(same.resumed && same.id === a2.id && fakes[2].dir === fakes[1].dir, 'runner: Resume, the same version: the same search');
    await call(A, `/api/search/${a2.id}/stop`, {});
    await settled(A, '/api/search/' + a2.id);
    // Places: stopped in its first look.
    const pBody = { request: { ...body, options: { zone: '/actions/combat/fly', tier: 0 } }, places: [{ zone: '/actions/combat/fly', tier: 0 }, { zone: '/actions/combat/fly', tier: 1 }] };
    const p1 = (await call(A, '/api/places', pBody)).json;
    await call(A, `/api/places/${p1.id}/stop`, {});
    const pStopped = await settled(A, '/api/places/' + p1.id);
    check(pStopped?.state === 'stopped' && pStopped.simVersion === 'aaa', 'places: the record names the version it was made with', JSON.stringify(pStopped));
    await A.r.close();

    const B = await runnerAt('bbb'), had = fakes.length;
    const b1 = (await call(B, '/api/search', body)).json;
    check(b1.id !== a1.id && fakes.length === had + 1 && fakes.at(-1).dir !== fakes[0].dir, 'updated runner: the same request is a new search in its own folder, never the old result', JSON.stringify({ a1, b1 }));
    const old = (await call(B, '/api/results/' + a1.id)).json, oldest = (await call(B, '/api/results/' + path.basename(before))).json;
    check(old.mark === 'aaa' && oldest.mark === 'before' && (await call(B, '/api/search/' + a1.id)).json.state === 'done', 'updated runner: the results of searches from before still open');
    const listed = (await call(B, '/api/results')).json.map((x) => x.id);
    check([a1.id, a2.id, path.basename(before)].every((id) => listed.includes(id)), 'updated runner: and they are still listed', listed.join());
    await call(B, `/api/search/${b1.id}/stop`, {});
    await settled(B, '/api/search/' + b1.id);
    const b2 = (await call(B, `/api/search/${a2.id}/stop`, {})).json;
    check(b2.resumed && b2.id !== a2.id && fakes.at(-1).dir === path.join(results, b2.id) && (await call(B, '/api/search/' + b2.id)).json.state === 'running', 'updated runner: Resume on an old stopped search starts its request afresh and answers the new id', JSON.stringify(b2));
    check((await call(B, '/api/results/' + a2.id)).json.mark === 'aaa stopped', 'updated runner: the old stopped search keeps its report');
    await call(B, `/api/search/${b2.id}/stop`, {});
    await settled(B, '/api/search/' + b2.id);

    // ---- (4) A run of places ----
    const recFile = path.join(results, 'places', p1.id, 'places.json'), recBefore = readFileSync(recFile, 'utf8');
    const any = await call(B, `/api/places/${p1.id}/anyway`, { place: '/actions/combat/fly#1' });
    check(any.status === 409 && any.json.otherVersion && readFileSync(recFile, 'utf8') === recBefore, 'places: Search anyway on a run of another version is refused and changes nothing', JSON.stringify(any));
    const p2 = (await call(B, `/api/places/${p1.id}/stop`, {})).json;
    check(p2.resumed && p2.id !== p1.id && json(path.join(results, 'places', p2.id, 'places.json')).simVersion === 'bbb', 'places: Resume on a run of another version starts afresh and answers the new id', JSON.stringify(p2));
    check((await call(B, '/api/places/' + p1.id)).json.state === 'stopped', 'places: the old run still opens');
    await call(B, `/api/places/${p2.id}/stop`, {});
    await settled(B, '/api/places/' + p2.id);
    await B.r.close();

    // ---- (5) A real look ----
    const setupsDir = path.join(tmp, 'look-setups'), out = path.join(tmp, 'look'), prices = path.join(root, 'tools', 'calibration', 'marketplace-2026-11-03.json');
    R.writeSetups(party, setupsDir);
    const item = { key: 'x', zone: '/actions/combat/fly', tier: 0, setupsDir, prices, ops: [] };
    writeFileSync(path.join(tmp, 'spec.json'), JSON.stringify({ goal: 'profit', players: 2, seeds: [1], hours: 1, comdrop: 0, comexp: 0, items: [item] }));
    const look = spawnSync(process.execPath, [path.join(root, 'tools/whatif/look.mjs'), '--out', out, '--spec', path.join(tmp, 'spec.json')], { encoding: 'utf8' });
    const stored = existsSync(path.join(out, 'runs.jsonl')) ? JSON.parse(readFileSync(path.join(out, 'runs.jsonl'), 'utf8').split('\n')[0]).key : null;
    const { readParty } = await mod('tools/whatif/variants.mjs');
    const want = K.runKey(sha1, readParty(setupsDir), [], K.keyOptionsOf(K.runOptions({ comdrop: 0, comexp: 0, tier: 0, zone: item.zone }, prices), 'tools/calibration/marketplace-2026-11-03.json', 'live', now));
    check(look.status === 0 && stored === want, 'look: a real run is stored under the key with the version of the files that made it', JSON.stringify({ status: look.status, stored, want, err: look.stderr?.slice(-400) }));
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
