// Test: a file of the What-if tools cut by a killed process or a power loss never stops a search or a run of places from going on, and never hides the others.
// (1) writeWhole (tools/whatif/files.mjs), for real: read by another process while it is replaced, killed while writing, held open by another program.
// (2) The run store: a cut line of runs.jsonl costs that run only, the next record is not lost with it, a cut cache file reads as absent.
// (3) The runner, with a fake search: cut progress, result, partial and marketplace files, and the list of earlier searches.
// (4) The runs of places: a cut record leaves the list, its request starts it again. (5) A real search (synthetic runs) goes on in a folder with cut files.
// Usage: node tools/test/run-tests.mjs whatif-cut-files.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const url = (p) => pathToFileURL(path.join(root, p)).href;
const F = await import(url('tools/whatif/files.mjs')), S = await import(url('tools/whatif/node-shell.mjs')), R = await import(url('tools/whatif/runner/server.mjs'));

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const part = async (name, f) => { try { await f(); } catch (e) { check(false, `${name}: threw`, e.stack); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-cut-test-'));
const script = (name, text) => { const f = path.join(tmp, name); writeFileSync(f, text); return f; };
const lineOf = (c, re) => new Promise((resolve, reject) => { let t = ''; c.stdout.on('data', (b) => { t += b; if (re.test(t)) resolve(t); }); c.on('exit', () => reject(new Error('ended: ' + t))); });
const ended = (c) => new Promise((r) => { if (c.exitCode !== null || c.signalCode !== null) r(); else c.on('exit', r); });
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
try {
    await part('writeWhole', async () => {
        const f = path.join(tmp, 'whole.json'), text = (n) => JSON.stringify({ n, fill: 'x'.repeat(200000) });
        F.writeWhole(f, text(0));
        // Another process reads the file every few milliseconds while it is replaced 200 times, as a search does with its progress.
        const reader = spawn(process.execPath, [script('reader.mjs', `import { readFileSync } from 'node:fs';
let bad = 0, reads = 0; console.log('go');
for (;;) { let n; try { n = JSON.parse(readFileSync(process.argv[2], 'utf8')).n; } catch { bad++; } reads++; if (n === 200 || reads > 20000) break; await new Promise((r) => setTimeout(r, 2)); }
console.log('reads ' + reads + ' bad ' + bad + ' end');`), f], { stdio: ['ignore', 'pipe', 'inherit'] });
        const told = lineOf(reader, /end/);
        await lineOf(reader, /go/);
        let left = 0;
        for (let n = 1; n < 200; n++) if (!F.writeWhole(f, text(n), { passing: true })) left++;
        F.writeWhole(f, text(200));
        const said = await told;
        check(/bad 0 /.test(said), 'writeWhole: a process that reads the file while it is replaced 200 times always reads a whole one', said.trim());
        check(left < 100, `writeWhole: the reader does not keep the writer out (${left} of 199 passing writes left out)`);

        // A process killed while it rewrites the file: 25 times, at another moment each time.
        const writer = script('writer.mjs', `import { writeWhole } from ${JSON.stringify(url('tools/whatif/files.mjs'))};
const text = JSON.stringify({ fill: 'y'.repeat(3000000) }); console.log('go'); for (;;) writeWhole(process.argv[2], text, { passing: true });`);
        const g = path.join(tmp, 'killed.json');
        F.writeWhole(g, '{}');
        const bad = (await Promise.all(Array.from({ length: 5 }, async (_, k) => {
            let n = 0;
            for (let i = 0; i < 5; i++) {
                const at = g + k;
                const c = spawn(process.execPath, [writer, at], { stdio: ['ignore', 'pipe', 'inherit'] });
                await lineOf(c, /go/); await sleep(20 + 7 * (5 * k + i)); c.kill(); await ended(c);
                if (existsSync(at)) try { json(at); } catch { n++; }
            }
            return n;
        }))).reduce((a, b) => a + b, 0);
        check(bad === 0, 'writeWhole: a process killed while it writes leaves the file whole (25 kills)', bad + ' cut');

        if (process.platform === 'win32') { // a program that does not let the file be replaced while it has it open
            const holder = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${f}', 'Open', 'Read', 'Read'); 'held'; Start-Sleep -Milliseconds 600; $f.Close(); 'free'; Start-Sleep -Seconds 2`], { stdio: ['ignore', 'pipe', 'inherit'] });
            await lineOf(holder, /held/);
            const t0 = performance.now(), passing = F.writeWhole(f, '{"n":"passing"}', { passing: true }), tPassing = performance.now() - t0;
            check(passing === false && tPassing < 300 && json(f).n === 200, `writeWhole: a passing write of a held file is left out at once (${Math.round(tPassing)} ms), the old content stays`);
            check(F.writeWhole(f, '{"n":"kept"}') === true && json(f).n === 'kept', 'writeWhole: any other write waits until the file is free');
            holder.kill(); await ended(holder);
        }
    });

    await part('store', async () => {
        const out = path.join(tmp, 'store'), rec = (seed) => ({ key: 'k', seed, hours: 5, checkpoints: [{ simHours: 5 }] }), runs = path.join(out, 'runs.jsonl');
        mkdirSync(out);
        writeFileSync(runs, JSON.stringify(rec(1)) + '\n' + JSON.stringify(rec(2)).slice(0, 20));
        const store = S.createNodeStore(out, null), seeds = (s) => [...s.load()].map((r) => r.seed).join();
        check(seeds(store) === '1', 'store: a cut last line of runs.jsonl is skipped, the runs before it are read');
        store.put(rec(3)); store.put(rec(4));
        check(seeds(S.createNodeStore(out, null)) === '1,3,4', 'store: a run saved after a cut line is not lost with it', readFileSync(runs, 'utf8'));
        writeFileSync(runs, JSON.stringify(rec(1)) + '\n' + '\0'.repeat(500));
        S.createNodeStore(out, null).put(rec(5));
        check(seeds(S.createNodeStore(out, null)) === '1,5', 'store: the same after a power loss that left empty bytes at the end');
        check([...S.createNodeStore(path.join(out, 'none'), runs).load()].every((r) => r.shared) && seeds(S.createNodeStore(path.join(out, 'none'), runs)) === '1,5', 'store: a cut line in another search\'s runs (--cache-from) is skipped too');
        for (const f of ['need.json', 'progress.json']) writeFileSync(path.join(out, f), f === 'need.json' ? '{"key":"k","ne' : '');
        check(store.readAux('need.json') === null && store.readAux('progress.json') === null, 'store: a cut or empty cache file reads as absent');
        store.writeAux('need.json', { a: 1 });
        check(store.readAux('need.json').a === 1, 'store: and is written again');
        writeFileSync(path.join(out, 'rounds.jsonl'), '{"round":1}\n{"rou');
        S.createNodeSink(out).round({ round: 2 });
        check(F.readLines(path.join(out, 'rounds.jsonl')).map((r) => r.round).join() === '1,2', 'rounds.jsonl: a round written after a cut line is not lost with it');
        writeFileSync(path.join(out, 'partial.json'), '{"goal"');
        S.createNodeSink(out).stopped({ goal: 'exp' }, { replay: true });
        check(json(path.join(out, 'partial.json')).goal === 'exp', 'partial.json: a cut one is not kept by a stop during the replay');
    });

    const generic = (name, weapon) => ({
        name, guildCombatBuffLevels: {}, achievements: {}, houseRooms: {}, triggerMap: {},
        player: { staminaLevel: 40, intelligenceLevel: 40, attackLevel: 40, meleeLevel: 40, defenseLevel: 40, rangedLevel: 40, magicLevel: 40, equipment: [{ itemLocationHrid: '/item_locations/main_hand', itemHrid: weapon, enhancementLevel: 0 }] },
        abilities: [null, null, null, null, null], food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] },
    });
    const setups = [generic('Alpha', '/items/cheese_sword'), generic('Beta', '/items/cheese_mace')];
    const fake = (list) => (args, d) => { const h = { args, dir: d, stop() { setTimeout(() => h.onExit(3, ''), 5); } }; list.push(h); return h; };
    const caller = (base) => async (p, body) => { const r = await fetch(base + p.slice(1), body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
    const settled = async (call, p, tries = 200, every = 10) => { for (let i = 0; i < tries; i++) { const s = (await call(p)).json; if (s.state !== 'running') return s; await sleep(every); } return null; };
    const results = path.join(tmp, 'results'), fakes = [];
    const open = async () => { const r = R.createRunner({ resultsDir: results, engine: 'abcd1234', launch: fake(fakes), launchLook: fake([]), lowPriority: false }); return { r, call: caller(await r.listen(0)) }; };

    await part('runner', async () => {
        const market = { marketData: { '/items/cheese_sword': { 0: { a: 10, b: 9 } } }, timestamp: 1700000000 };
        const bodies = ['profit', 'exp'].flatMap((goal) => [1, 2].map((n) => ({ setups, goal, budgets: { Alpha: n, Beta: n }, levers: ['equip'], options: { marketplace: market } })));
        let { r, call } = await open();
        const ids = [], put = (id, f, text) => writeFileSync(path.join(results, id, f), text), report = (mark) => JSON.stringify({ goal: 'profit', players: ['Alpha'], mark });
        for (const b of bodies) { const id = (await call('/api/search', b)).json.id; ids.push(id); await call(`/api/search/${id}/stop`, {}); await settled(call, '/api/search/' + id); }
        const [good, cutResult, cutPartial, cutBoth] = ids;
        put(good, 'result.json', report('good'));
        put(cutResult, 'result.json', report('cut').slice(0, 30)); put(cutResult, 'partial.json', report('so far'));
        put(cutPartial, 'partial.json', ''); put(cutPartial, 'progress.json', '');
        put(cutBoth, 'result.json', '{"goal"'); put(cutBoth, R.MARKETPLACE_FILE, '{"marketData":{'); put(cutBoth, 'rounds.jsonl', '{"round":1}\n{"rou');
        await r.close();
        ({ r, call } = await open()); // the runner started again, as after a power loss
        const list = await call('/api/results');
        check(list.status === 200 && list.json.map((x) => x.id + (x.stopped ? ' stopped' : '')).sort().join() === [good, cutResult + ' stopped'].sort().join(), 'runner: a cut report hides neither the other searches nor its own folder\'s report so far', JSON.stringify(list.json));
        const states = [];
        for (const id of ids) states.push((await call('/api/search/' + id)).json.state);
        check(states.join() === 'done,stopped,stopped,stopped', 'runner: a cut result does not count as finished, an empty progress file reads as none', states.join());
        check((await call('/api/results/' + cutResult)).json.mark === 'so far' && (await call('/api/results/' + cutBoth)).status === 404, 'runner: results/<id> serves the report that is whole, or none');
        const n = fakes.length, again = await call(`/api/search/${cutBoth}/stop`, {});
        check(again.status === 200 && again.json.resumed && again.json.id === cutBoth && fakes.length === n + 1, 'runner: a search with a cut result resumes', JSON.stringify(again));
        check(json(path.join(results, cutBoth, R.MARKETPLACE_FILE)).timestamp === 1700000000, 'runner: a cut price snapshot is written again from the request');
        await call(`/api/search/${cutBoth}/stop`, {}); await settled(call, '/api/search/' + cutBoth);
        put(cutPartial, 'request.json', '{"setups":[');
        check((await call('/api/search/' + cutPartial)).status === 404 && (await call('/api/search', bodies[2])).json.id === cutPartial && json(path.join(results, cutPartial, 'request.json')).goal === 'exp', 'runner: a cut request: no search of that id, and the same request posted again starts it');
        await call(`/api/search/${cutPartial}/stop`, {}); await settled(call, '/api/search/' + cutPartial);
        await r.close();
    });

    await part('places', async () => {
        const { r, call } = await open(), zone = '/actions/combat/fly';
        const body = (goal) => ({ request: { setups, goal, budgets: { Alpha: 5, Beta: 5 }, levers: ['equip'], options: { zone, tier: 0 } }, places: [{ zone, tier: 0 }, { zone, tier: 1 }] });
        const ids = [];
        for (const g of ['profit', 'exp']) { const id = (await call('/api/places', body(g))).json.id; ids.push(id); await call(`/api/places/${id}/stop`, {}); await settled(call, '/api/places/' + id); }
        const rec = path.join(results, 'places', ids[0], 'places.json');
        writeFileSync(rec, readFileSync(rec, 'utf8').slice(0, 50));
        writeFileSync(path.join(results, 'places', ids[0], 'request.json'), '');
        const list = await call('/api/places');
        check(list.status === 200 && list.json.map((x) => x.id).join() === ids[1], 'places: one cut record leaves the list, the others stay', JSON.stringify(list.json));
        const again = await call('/api/places', body('profit'));
        check(again.status === 200 && again.json.id === ids[0] && (await call('/api/places/' + ids[0])).json.state === 'running' && json(path.join(results, 'places', ids[0], 'request.json')).request.goal === 'profit', 'places: the same request starts it again, its files whole', JSON.stringify(again));
        await call(`/api/places/${ids[0]}/stop`, {}); await settled(call, '/api/places/' + ids[0]);
        await r.close();
    });

    await part('a real search', async () => {
        const sc = json(path.join(root, 'tools/test/synthetic/scenario.json'));
        sc.model.msPerRun = 0; sc.request = { ...sc.request, levers: ['equip'], 'max-steps': 1 };
        const dir = path.join(tmp, 'real'), r = R.createRunner({ resultsDir: dir, synthetic: script('scenario.json', JSON.stringify(sc)), lowPriority: false }), call = caller(await r.listen(0));
        const id = (await call('/api/search', { goal: 'profit' })).json.id, at = (f) => path.join(dir, id, f);
        const first = await settled(call, '/api/search/' + id, 600, 200);
        const whole = readFileSync(at('runs.jsonl'), 'utf8'), lines = whole.trimEnd().split('\n').length;
        writeFileSync(at('runs.jsonl'), whole.slice(0, -100));
        for (const f of ['progress.json', 'need.json', 'probe.json']) if (existsSync(at(f))) writeFileSync(at(f), '');
        writeFileSync(at('result.json'), readFileSync(at('result.json'), 'utf8').slice(0, 1000));
        await call('/api/search', { goal: 'profit' });
        const second = await settled(call, '/api/search/' + id, 600, 200);
        check(first?.state === 'done' && second?.state === 'done', 'a real search: its files cut, the same request goes on and finishes', String(first?.error) + ' / ' + String(second?.error));
        const steps = (s) => JSON.stringify(s?.result?.steps?.map((x) => x.id)), now = F.readLines(at('runs.jsonl')).length;
        check(steps(first) === steps(second) && now === lines, `a real search: with the same result, and only the cut run made again (${now} of ${lines} runs)`, steps(first) + ' / ' + steps(second));
        await r.close();
    });
} finally {
    try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a process still holds it */ }
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
