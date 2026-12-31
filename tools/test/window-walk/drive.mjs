// What the walks of the What-if window share (whatif-walk-page.mjs and its sisters): the built page served with the invented party's market, our own headless Chrome
// with the rules (rules.mjs) in every page, a search made short from outside the page (as whatif-page-window.mjs does), and the driver that takes a search
// from stage to stage. The page's console is part of the rules: an error or a warning there is a fault.
// --root <folder>: another built page (its dist/ and locales/), to see what the rules say of an older one. --shots <folder>: a picture of every state looked at.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../../chrome-launcher.mjs';
import { linkRunner } from '../../page-link.mjs';
import { walkInPage, SAMPLE_MS } from './rules.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
export const root = path.resolve(arg('--root') ?? repo), shots = arg('--shots');
export const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));
export const en = texts.en, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const scenario = JSON.parse(fs.readFileSync(path.join(repo, 'tools/test/synthetic/scenario.json'), 'utf8'));
const NAMES = { en: 'English', pt: 'Português', zh: '中文' };
const t0 = Date.now(), clock = () => ((Date.now() - t0) / 1000).toFixed(0).padStart(4) + ' s';

let failed = 0;
export const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
export const say = (line) => console.log(`     ${clock()}  ${line}`);
export function finish() { console.log(failed ? failed + ' FAILED' : 'PASS'); process.exit(failed ? 1 : 0); }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.map': 'application/json' };
// The built page and the market; `api(req, res, path)`: a stand-in runner's answers (left out: no runner, the connection is cut).
export async function serve(api = (req) => req.socket.destroy()) {
    const dist = path.join(root, 'dist');
    const server = http.createServer((req, res) => {
        const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(dist, p === '/' ? 'index.html' : p);
        if (p.startsWith('/api/')) return api(req, res, p);
        if (p === '/market.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(scenario.market)); }
        if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
        if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { base: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

// Runs in the page before its own scripts: the scenario's prices, the options that make a search short (window.__short), and the workers' answers let
// through one every window.__pace ms, so a stage lasts long enough to be looked at on any PC.
function shorten(short) {
    let at = 0;
    window.__pace = 0; window.__short = short;
    window.Worker = class extends window.Worker {
        get onmessage() { return this.heard ?? null; }
        set onmessage(f) {
            this.heard = f;
            super.onmessage = f && ((e) => { at = Math.max(performance.now(), at + window.__pace); setTimeout(() => { if (this.heard === f) f.call(this, e); }, at - performance.now()); });
        }
    };
    const real = window.fetch.bind(window), stringify = JSON.stringify;
    window.fetch = (u, o) => real(String(u).includes('marketplace.json') ? '/market.json' : u, o);
    JSON.stringify = (v, ...rest) => stringify(v && Array.isArray(v.setups) && Array.isArray(v.levers) && v.options?.marketplace ? { ...v, ...window.__short } : v, ...rest);
}

export async function browser({ base, short, permission = 'prompt', width = 1920, height = 1080 }) {
    const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'window-walk-')), chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width, height, commandTimeoutMs: 600000 });
    async function tab() {
        const page = await chrome.newPage(), logged = [];
        await page.send('Page.enable'); await page.send('Runtime.enable');
        page.on?.('Runtime.exceptionThrown', (e) => logged.push('exception: ' + (e.exceptionDetails.exception?.description ?? e.exceptionDetails.text)));
        page.on?.('Runtime.consoleAPICalled', (e) => { if (['error', 'warning', 'assert'].includes(e.type)) logged.push(e.type + ': ' + e.args.map((a) => a.value ?? a.description).join(' ')); });
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${shorten})(${JSON.stringify(short)});(${walkInPage})(${JSON.stringify(texts)}, ${SAMPLE_MS});` });
        await linkRunner(page, base, permission);
        const js = async (expression) => {
            const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (r.exceptionDetails) throw new Error(expression.slice(0, 120) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
            return r.result.value;
        };
        const until = async (expression, ms = 120000) => { const from = Date.now(); while (Date.now() - from < ms) { if (await js(expression)) return true; await sleep(80); } return false; };
        const load = async () => { await page.send('Page.navigate', { url: base + '?lng=en' }); return until(`!!window.__walk && document.getElementById('selectZone')?.options.length > 3 && document.getElementById('buttonWhatIf')?.style.display === ''`, 40000); };
        const open = async () => { await js(`document.getElementById('buttonWhatIf').click(), true`); return until(`document.getElementById('whatIfModal').classList.contains('show') && !['', undefined, 'checking'].includes(document.getElementById('whatIfModal').dataset.runnerView)`); };
        const language = async (l) => { await js(`[...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent.trim() === '${NAMES[l]}').click(), true`); await until(`i18next.language === '${l}'`, 5000); await sleep(120); };
        const rows = () => js(`__walk.rows()`), state = () => js(`__walk.state()`);
        const click = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
        let n = 0;
        // The whole window in one picture, however tall.
        const shot = async (name) => {
            if (!shots) return;
            fs.mkdirSync(shots, { recursive: true });
            const h = await js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'); return Math.ceil(b.scrollHeight + document.querySelector('#whatIfModal .modal-content').offsetHeight - b.clientHeight + 40); })()`);
            await page.send('Emulation.setDeviceMetricsOverride', { width, height: Math.min(4000, Math.max(height, h)), deviceScaleFactor: 1, mobile: false });
            await sleep(150);
            const s = await page.send('Page.captureScreenshot', { format: 'png' });
            await page.send('Emulation.clearDeviceMetricsOverride');
            fs.writeFileSync(path.join(shots, `${String(++n).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-')}.png`), Buffer.from(s.data, 'base64'));
        };
        // One state looked at with every rule, in the three languages, its buttons pressed.
        const looked = new Set();
        const visit = async (name) => {
            if (looked.has(name)) return;
            looked.add(name); say(name);
            for (const l of ['pt', 'zh', 'en']) { await language(l); await js(`__walk.keep(__walk.look(), ${JSON.stringify(l + ', ' + name)}), true`); }
            await js(`__walk.press().then((f) => (__walk.keep(f, ${JSON.stringify(name)}), true))`);
            await shot(name);
            await js(`(document.querySelector('#errorModal.show .btn-close')?.click(), true)`); // seen and said: out of the way of the next state
        };
        // A window at rest: the same, and its figures against the search's stored record.
        const visitAtRest = async (name, id = null) => {
            await visit(name);
            const r = await js(`__walk.record(${JSON.stringify(id)}).then((r) => (__walk.keep(r.found, ${JSON.stringify(name)}), r))`);
            return r.compared;
        };
        const found = async () => [...await js(`__walk.found.splice(0)`), ...logged.splice(0).map((what) => ({ rule: 'console', what: what.slice(0, 300), where: '' }))];
        return { page, js, until, load, open, language, rows, state, click, shot, visit, visitAtRest, looked, found };
    }
    return { chrome, tab, close: async () => { await chrome.close(); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the profile is still held */ } } };
}

// The invented party in the page, `searched` of its players searched, `levers` ticked, on the first planet, for profit.
export async function setUp(t, { searched, levers, place = (o) => o.dataset.planet === '1' }) {
    await t.js(`(() => { const s = ${JSON.stringify(scenario.players)}; document.getElementById('group-combat-tab').click(); s.forEach((p, i) => { document.getElementById('inputSetGroupCombatplayer' + (i + 1)).value = JSON.stringify(p); }); document.getElementById('buttonImportSet').click(); return true; })()`);
    await sleep(500);
    await t.open();
    await choose(t, { searched, levers, place });
}
export const choose = (t, { searched, levers, place = (o) => o.dataset.planet === '1' }) => t.js(`(() => {
    if (document.getElementById('whatIfSetup').hidden) document.getElementById('buttonWhatIfEditSetup').click();
    const pick = (id, v) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); };
    pick('selectWhatIfZone', [...document.getElementById('selectWhatIfZone').options].find(${place}).value);
    document.querySelectorAll('#whatIfPlayers .whatif-simulate').forEach((c, i) => { if (c.checked !== (i < ${scenario.players.length})) c.click(); });
    [...document.querySelectorAll('#whatIfPlayers .whatif-search')].forEach((c, i) => { if (c.checked !== (i < ${searched})) c.click(); });
    for (const c of document.querySelectorAll('#whatIfLevers input')) if (!c.disabled && c.checked !== ${JSON.stringify(levers)}.includes(c.value)) c.click();
    return true; })()`);

// Takes the running search from stage to stage. plan(row, nth) -> how the nth row of its kind ends: 'skip0' (Skip before its first round), 'skip' (Skip after
// one), 'accept' (Accept as soon as it is offered, Skip when `patience` rounds brought no winner), 'natural' (left alone), 'slow' (left alone, its runs let through one by one).
// Each state of each kind of row is looked at once (visit). until(row): stops there (a Stop, a reload); returns the row, or null when the search ended. named(row): the row under another kind, so that its states are looked at again (a dungeon's).
export async function drive(t, plan, { slow = 60, fast = 0, stopAt = () => false, patience = 6, minutes = 15, named = (row) => row } = {}) {
    const nth = new Map(), from = Date.now(), pressed = new Set();
    while (Date.now() - from < minutes * 60000) {
        const s = await t.state();
        if (s !== 'searching' && s !== 'starting') return null;
        const rows = (await t.rows()).map(named), row = rows.find((r) => ['no-round', 'rounds', 'checking', 'running'].includes(r.phase));
        if (!row) { await sleep(60); continue; }
        const key = row.kind + row.label;
        if (!nth.has(key)) nth.set(key, [...nth.keys()].filter((k) => k.startsWith(row.kind)).length);
        const how = plan(row, nth.get(key)), name = `${row.kind} ${row.phase}`, isNew = !t.looked.has(name);
        await t.js(`window.__pace = ${isNew || pressed.has(key) || how === 'skip0' || how === 'slow' ? slow : fast}, true`);
        if (stopAt(row, nth.get(key))) return row;
        if (isNew) { await t.visit(name); continue; }
        const press = async (mode) => { if (await t.click(`#whatIfProgress [data-whatif-done="${mode}"]:not([disabled])`)) { pressed.add(key); await t.visit(`${row.kind} ${mode} pressed`); return true; } return false; };
        if (!pressed.has(key)) {
            if (how === 'skip0' && row.phase === 'no-round') await press('skip');
            else if (['skip', 'skip0'].includes(how) && row.phase === 'rounds') await press('skip');
            else if (how === 'accept' && row.phase === 'rounds' && !(await press('accept')) && row.round > patience) await press('skip');
        }
        await sleep(60);
    }
    check('the stage ends in time', false, JSON.stringify(await t.rows()));
    return null;
}

// Faults that are known and open: said, and no failure of the walk. Take the line out with the fix.
const KNOWN = [
    { rule: 'runsFall', where: /./, why: 'a stage counts its runs from 0 again when its race goes on after a check that left its winner out, and when it is replayed after Resume (tools/whatif/core.mjs, stageRuns)' },
];
// The faults a walk found, each said once, and the states it saw.
export async function report(t, name) {
    const all = await t.found(), known = (f) => KNOWN.find((k) => k.rule === f.rule && k.where.test(f.where)), list = all.filter((f) => !known(f));
    for (const f of all) console.log(`     ${known(f) ? 'known' : 'fault'} [${f.rule}] ${f.what}   (${f.where})`);
    check(`${name}: no fault`, list.length === 0, `${list.length} found`);
    return list;
}
