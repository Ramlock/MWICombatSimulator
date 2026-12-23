// Test: the What-if window's setup in the built page (dist/), in our own headless Chrome, in en, pt and zh from 1100 to 1920 px wide: no sideways scroll,
// every "What to search" tick on one line, and the setup's labels in the page's language after its own language buttons and after a reload.
// No export is loaded, so the ticks that need one show their "needs export" mark: the widest state of the list.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-setup-width-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves a dark picture per language at 1100 px.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = path.join(root, 'dist');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.map': 'application/json' };
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    // A runner that answers and has no earlier search: the window opens in its search state.
    if (url.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(url.pathname === '/api/version' ? '{"runner":"test-runner","engine":"test-engine"}' : '[]'); }
    const file = path.join(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));
const LABELS = ['goalLabel', 'players', 'levers', 'maxPayback', 'minGainPct', 'budgets', 'earlier', 'load'];
const WIDTHS = [1100, 1200, 1280, 1365, 1366, 1440, 1600, 1680, 1681, 1920];

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-width-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1920, height: 900 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    const open = async () => {
        await page.send('Page.navigate', { url: base });
        await sleep(300);
        const ready = await until(`document.getElementById('selectZone')?.options.length > 3 && document.querySelectorAll('.language-switcher button').length === 3`);
        await js(`bootstrap.Modal.getOrCreateInstance(document.getElementById('whatIfModal')).show(), true`);
        return ready && until(`document.getElementById('whatIfModal').classList.contains('show') && document.querySelectorAll('#whatIfLevers .form-check').length > 0 && !document.getElementById('whatIfModal').classList.contains('whatif-norunner')`);
    };
    const labels = () => js(`${JSON.stringify(LABELS)}.map((k) => document.querySelector('#whatIfModal [data-i18n="common:whatIf.' + k + '"]')?.textContent)`);
    const wanted = (lng) => JSON.stringify(LABELS.map((k) => texts[lng][k]));

    check('the page loads and the window opens with a runner', await open());
    check('the page is dark', await js(`document.body.classList.contains('dark-mode')`));
    for (const [name, lng] of [['English', 'en'], ['Português', 'pt'], ['中文', 'zh']]) {
        await js(`[...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent.trim() === '${name}').click(), true`);
        await until(`i18next.language === '${lng}' && document.querySelector('#whatIfModal [data-i18n="common:whatIf.goalLabel"]').textContent === ${JSON.stringify(texts[lng].goalLabel)}`, 5000);
        const now = JSON.stringify(await labels());
        check(`${lng}: the setup's labels are in the page's language after its language button`, now === wanted(lng), now);
        for (const w of WIDTHS) {
            await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
            await sleep(100);
            const m = await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'), grid = document.getElementById('whatIfLevers');
                const lines = [...grid.querySelectorAll('.form-check')].map((r) => { const b = r.querySelector('b'); return Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)); });
                return { over: body.scrollWidth - body.clientWidth, gridOver: grid.scrollWidth - grid.clientWidth, marks: grid.querySelectorAll('input:disabled').length, lines }; })()`);
            check(`${lng}, ${w} px: no sideways scroll, What to search inside its column`, m.marks > 0 && m.over <= 0 && m.gridOver <= 0, JSON.stringify(m));
            check(`${lng}, ${w} px: every tick's name is on one line`, m.lines.length > 0 && m.lines.every((n) => n <= 1), JSON.stringify(m));
            if (shots && w === 1100) {
                const s = await page.send('Page.captureScreenshot', { format: 'png' });
                fs.mkdirSync(shots, { recursive: true });
                fs.writeFileSync(path.join(shots, `whatif-setup-${lng}-1100.png`), Buffer.from(s.data, 'base64'));
            }
        }
    }
    check('after a reload the window opens again', await open());
    const kept = JSON.stringify(await labels());
    check('after a reload the setup\'s labels are still in the language picked (zh)', kept === wanted('zh'), kept);
    page.close();
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
