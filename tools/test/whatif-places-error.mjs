// Test: a search that failed, and a run of places (or in level 95 gear) that failed, goes on from what it has stored, like one that was stopped: the window's button reads Resume, the runner's
// stop call resumes it, Search anyway starts it, and the old error is gone. The runner is real, its looks and searches are fakes that fail when told to.
// Usage: node tools/test/run-tests.mjs whatif-places-error.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (p) => import(pathToFileURL(path.join(root, p)).href);
const R = await mod('tools/whatif/runner/server.mjs'), { placesAction } = await mod('src/whatif/placesPanel.mjs');

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- The button ----
check(placesAction('error', null, null, null) === 'resume' && placesAction('error', null, 'a', 'a') === 'resume', 'button: a run that failed reads Resume, reopened or with the settings it was started with');
check(placesAction('error', null, 'a', 'b') === 'start' && placesAction('error', 'starting', 'a', 'a') === null && placesAction('done', null, null, null) === 'start', 'button: Start once a setting differs; nothing while a click is pending; a finished run is not resumed');

// ---- The runner ----
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-places-error-test-'));
try {
    const started = [], fake = (args, d) => { const h = { args, dir: d, stop() { setTimeout(() => h.onExit(3, ''), 5); } }; started.push(h); return h; }; // looks and searches alike
    const open = async () => {
        const r = R.createRunner({ resultsDir: tmp, engine: 'abcd1234', launch: fake, launchLook: fake, lowPriority: false }), url = await r.listen(0);
        return { r, call: async (p, body) => { const a = await fetch(url + p.slice(1), body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: a.status, json: await a.json() }; } };
    };
    const until = async (call, p, state) => { let s; for (let i = 0; i < 100; i++) { s = (await call(p)).json; if (s.state === state) break; await sleep(10); } return s; };
    const setup = { name: 'Alpha', guildCombatBuffLevels: {}, achievements: {}, houseRooms: {}, triggerMap: {}, player: { staminaLevel: 40, intelligenceLevel: 40, attackLevel: 100, meleeLevel: 100, defenseLevel: 100, rangedLevel: 40, magicLevel: 40, equipment: [{ itemLocationHrid: '/item_locations/main_hand', itemHrid: '/items/cheese_sword', enhancementLevel: 0 }] }, abilities: [null, null, null, null, null], food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] } };
    const zone = '/actions/combat/fly', request = { setups: [setup], goal: 'profit', budgets: { Alpha: 5 }, levers: ['equip'], options: { zone, tier: 0 } };
    let { r, call } = await open();
    for (const [kind, body] of [['places', { request, places: [{ zone, tier: 0 }, { zone, tier: 1 }] }], ['gear', { request }]]) {
        const id = (await call('/api/' + kind, body)).json.id, at = `/api/${kind}/${id}`, n = started.length;
        started.at(-1).onExit(1, 'Error: boom');
        const failed = await until(call, at, 'error');
        check(failed.state === 'error' && /boom/.test(failed.error), `${kind}: a step that fails ends the run with its error`, JSON.stringify(failed).slice(0, 300));
        const again = await call(at + '/stop', {}), s = (await call(at)).json;
        check(again.status === 200 && again.json.resumed && again.json.id === id && started.length === n + 1 && started.at(-1).dir === started.at(-2).dir && s.state === 'running' && !('error' in s), `${kind}: Resume on it runs the step again, in the same folder, and the error is gone`, JSON.stringify([again, started.length - n, s.state, s.error]));
        started.at(-1).onExit(1, 'Error: boom');
        await until(call, at, 'error');
        await r.close();
        ({ r, call } = await open()); // the state is in the file: a runner started again resumes it too
        const before = started.length, stop = await call(at + '/stop?want=stop', {});
        check(stop.status === 200 && !stop.json.resumed && stop.json.state === 'error' && started.length === before, `${kind}: a Stop press on it starts nothing`, JSON.stringify(stop));
        const later = await call(at + '/stop', {});
        check(later.status === 200 && later.json.resumed && (await call(at)).json.state === 'running', `${kind}: and so after the runner was started again`, JSON.stringify(later));
        if (kind === 'places') {
            started.at(-1).onExit(1, 'Error: boom');
            await until(call, at, 'error');
            // Search anyway, on a run that failed and on one cut off by the runner's end (its record still says running).
            const file = path.join(tmp, 'places', id, 'places.json'), key = zone + '#1';
            for (const state of ['error', 'running']) {
                const rec = JSON.parse(readFileSync(file, 'utf8')), had = started.length;
                Object.assign(rec, { state }); Object.assign(rec.rows[key], { status: 'dropped', reason: { bestLo: 1 } }); delete rec.rows[key].forced;
                writeFileSync(file, JSON.stringify(rec));
                const any = await call(at + '/anyway', { place: key }), now = (await call(at)).json;
                check(any.status === 200 && any.json.resumed && started.length === had + 1 && now.state === 'running' && !('error' in now) && now.rows[key].forced, `places: Search anyway on a run whose record says ${state} goes on for the place`, JSON.stringify([any, started.length - had, now.state]));
                await call(at + '/stop', {}); await until(call, at, 'stopped');
            }
        } else { await call(at + '/stop', {}); await until(call, at, 'stopped'); }
    }
    // ---- A plain search ----
    // Its runs and its prices are the ones of its own folder: a new Start would send the market of now, which is another search with no runs.
    const market = (t) => ({ marketData: { '/items/cheese': { 0: { a: t, b: t } } }, timestamp: t }), asked = (t) => ({ ...request, options: { ...request.options, marketplace: market(t) } });
    const id = (await call('/api/search', asked(1700000000))).json.id, at = '/api/search/' + id, dir = started.at(-1).dir;
    const kept = () => readFileSync(path.join(dir, 'runs.jsonl'), 'utf8') === 'a run\n' && JSON.parse(readFileSync(path.join(dir, 'marketplace.json'), 'utf8')).timestamp === 1700000000;
    writeFileSync(path.join(dir, 'runs.jsonl'), 'a run\n');
    started.at(-1).onExit(1, 'Error: boom');
    const failed = (await call(at)).json, n = started.length;
    check(failed.state === 'error' && /boom/.test(failed.error), 'search: one that fails reads error, with its reason', JSON.stringify(failed));
    const again = await call(at + '/stop', {}), s = (await call(at)).json;
    check(again.status === 200 && again.json.resumed && again.json.id === id && started.length === n + 1 && started.at(-1).dir === dir && s.state === 'running' && !('error' in s), 'search: Resume on it goes on in the same folder, with the same runner, and the error is gone', JSON.stringify([again, started.length - n, s.state, s.error]));
    check(started.length === n + 1 && kept() && JSON.stringify(started[n].args) === JSON.stringify(started[n - 1].args), 'search: with the runs it has and the prices it was started with');
    if (s.state === 'running') { await call(at + '/stop', {}); await until(call, at, 'stopped'); }
    // Stop pressed on a page that still shows the search running, after the runner was started again: its state is the answer.
    await r.close();
    ({ r, call } = await open());
    const had = started.length, press = await call(at + '/stop?want=stop', {});
    check(press.status === 200 && press.json.state === 'stopped' && !press.json.resumed && started.length === had && (await call(at)).json.state === 'stopped', 'search: a Stop press after the runner was started again starts nothing', JSON.stringify(press).slice(0, 200));
    const go = await call(at + '/stop?want=run', {}), on = await call(at + '/stop?want=run', {});
    check(go.json.resumed === true && started.length === had + 1 && on.status === 200 && on.json.state === 'running' && (await call(at)).json.state === 'running', 'search: a Resume press goes on with it, and a second one does not stop it', JSON.stringify([go, on]).slice(0, 300));
    await call(at + '/stop?want=stop', {}); await until(call, at, 'stopped');
    const other = await call('/api/search', asked(1700009999));
    check(other.status === 200 && other.json.id !== id && kept(), 'search: a Start with the market of now is another search, the failed one keeps its runs', JSON.stringify(other));
    started.at(-1).onExit(1, 'Error: boom');
    await r.close();
} finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
