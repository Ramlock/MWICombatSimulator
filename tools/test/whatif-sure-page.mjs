// Test: the "How sure" slider in the built page (dist/), in our own headless Chrome: 99 % and marked while untouched, its keys, a drag and a click on a mark, each mark under the thumb at its level
// and none over another, the words beside it in en, pt and zh, its help mark, no light colour in dark mode.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-sure-page.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves dark pictures.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, sendDist, TEST_VERSION } from '../page-link.mjs';
import { SURE_MARKS, placeOf, sureTimeText } from '../../src/whatif/howSure.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(url.pathname === '/api/version' ? JSON.stringify(TEST_VERSION) : '[]'); }
    sendDist(req, res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));
const tOf = (l) => (key, p = {}) => key.split('.').reduce((o, k) => o[k], texts[l]).replace(/\{\{(\w+)\}\}/g, (_, k) => String(p[k]));

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-sure-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1920, height: 1000 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    await linkRunner(page, base);
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    await page.send('Page.navigate', { url: base });
    await sleep(300);
    await until(`document.getElementById('selectZone')?.options.length > 3 && document.querySelectorAll('.language-switcher button').length === 3`);
    await js(`bootstrap.Modal.getOrCreateInstance(document.getElementById('whatIfModal')).show(), true`);
    check('the window opens', await until(`document.getElementById('whatIfModal').classList.contains('show') && document.querySelectorAll('.whatif-sure-marks span').length > 0 && document.getElementById('whatIfModal').dataset.runnerView === 'search'`));
    await js(`document.getElementById('whatIfSure').scrollIntoView({ block: 'center' }), true`);
    await sleep(300);
    const now = () => js(`(() => { const b = document.getElementById('whatIfSure'), i = b.querySelector('input'); return { level: b.querySelector('[data-sure-value]').textContent, time: b.querySelector('[data-sure-time]').textContent, at: Number(i.value), on: [...b.querySelectorAll('.whatif-sure-on')].map((m) => m.textContent).join(), said: i.getAttribute('aria-valuetext') }; })()`);
    const box = () => js(`(() => { const r = document.getElementById('inputWhatIfSure').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const shot = async (name) => {
        if (!shots) return;
        const r = await js(`(() => { const r = document.getElementById('whatIfSure').parentElement.getBoundingClientRect(); return { x: Math.max(0, r.x - 12), y: Math.max(0, r.y - 12), width: r.width + 24, height: Math.min(r.height + 24, 900) }; })()`);
        fs.mkdirSync(shots, { recursive: true });
        for (const [n, clip] of [[name, { ...r, scale: 2 }], [name + '-window', null]]) fs.writeFileSync(path.join(shots, n + '.png'), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) })).data, 'base64'));
    };
    const say = (level, l = 'en') => sureTimeText(level, tOf(l));
    const is = (s, level, l = 'en') => s.level === `${level} %` && s.on === (SURE_MARKS.includes(level) ? String(level) : '') && s.time === say(level, l) && s.said === `${level} %, ${say(level, l)}` && Math.abs(s.at - placeOf(level)) < 0.01;

    check('untouched it is at 99 %, the usual level', is(await now(), 99), JSON.stringify(await now()));
    await shot('slider-untouched');
    const marks = await js(`(() => { const i = document.getElementById('inputWhatIfSure').getBoundingClientRect(); return [...document.querySelectorAll('.whatif-sure-marks span')].map((m) => { const r = m.getBoundingClientRect(), p = m.closest('.whatif-sure').getBoundingClientRect(); return { t: m.textContent, mid: (r.left + r.width / 2 - i.left - 8) / (i.width - 16) * 100, l: r.left, r: r.right, top: r.top, b: r.bottom, out: r.right > p.right + 12 || r.left < p.left - 12 || r.bottom > p.bottom + 1, usual: m.classList.contains('whatif-sure-usual') }; }); })()`);
    check('the five marks, in full, 99 marked as the usual one', marks.map((m) => m.t).join() === SURE_MARKS.join() && marks.filter((m) => m.usual).map((m) => m.t).join() === '99', JSON.stringify(marks));
    check('each mark is where the thumb stands at its stop', marks.every((m, k) => Math.abs(m.mid - placeOf(SURE_MARKS[k])) < 1), JSON.stringify(marks.map((m) => m.mid)));
    const overText = await js(`(() => { const rs = [...document.querySelectorAll('.whatif-sure-marks span')].map((m) => { const g = document.createRange(); g.selectNodeContents(m); const r = g.getBoundingClientRect(); return [m.textContent, r.left, r.right, r.top, r.bottom]; }); const bad = []; rs.forEach((a, i) => rs.slice(i + 1).forEach((b) => { if (a[1] < b[2] + 1 && b[1] < a[2] + 1 && a[3] < b[4] && b[3] < a[4]) bad.push(a[0] + ' over ' + b[0]); })); return bad; })()`);
    check('no mark is written over another, and none leaves the box', overText.length === 0 && !marks.some((m) => m.out), overText.join(', ') + JSON.stringify(marks.filter((m) => m.out)));
    // The keyboard.
    await js(`document.getElementById('inputWhatIfSure').focus(), true`);
    const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: { ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35 }[k] }); await sleep(50); return now(); };
    const went = []; for (const k of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'End', 'ArrowRight', 'Home', 'ArrowLeft']) went.push([k, await key(k)]);
    check('the keys go one stop, Home and End to the ends', went.every(([, s], i) => is(s, [99.5, 99.7, 99.5, 99.999, 99.999, 95, 95][i])), JSON.stringify(went));
    await shot('slider-95'); await key('End'); await shot('slider-top');
    // A drag snaps to the nearest stop, and a click on a mark picks it.
    const drag = async (level, off) => {
        const b = await box(), x = (p) => b.x + 8 + (b.w - 16) * p / 100, y = b.y + b.h / 2, from = x((await now()).at), to = x(placeOf(level) + off);
        await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from, y, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 8; i++) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from + (to - from) * i / 8, y, button: 'left', buttons: 1 });
        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to, y, button: 'left', clickCount: 1 });
        await sleep(50); return now();
    };
    const d1 = await drag(99.9, 3), d2 = await drag(99.995, -3), d3 = await drag(95, 0.5);
    check('a drag snaps to the nearest stop', is(d1, 99.9) && is(d2, 99.995) && is(d3, 95), JSON.stringify([d1, d2, d3]));
    const at = await js(`(() => { const g = document.createRange(); g.selectNodeContents([...document.querySelectorAll('.whatif-sure-marks span')].find((m) => m.textContent === '99.99')); const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await sleep(50);
    check('a click on a mark picks it', is(await now(), 99.99), JSON.stringify(await now()));
    for (const [name, l] of [['Português', 'pt'], ['中文', 'zh'], ['English', 'en']]) {
        await js(`[...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent.trim() === '${name}').click(), true`);
        await until(`i18next.language === '${l}' && document.querySelector('#whatIfSure label').textContent === ${JSON.stringify(texts[l].sure.label)}`, 5000);
        const s = await now(), h = await js(`document.querySelector('#whatIfSure label').textContent + '|' + document.querySelector('#whatIfSure .whatif-help').dataset.tip`);
        check(`${l}: its label, its help and the time beside it are in the page's language, the level kept`, is(s, 99.99, l) && h === `${texts[l].sure.label}|${texts[l].sure.tip}`, JSON.stringify([s, h]));
        await shot('slider-' + l);
    }
    check('dark: no light background on it', await js(`[document.getElementById('whatIfSure'), ...document.querySelectorAll('#whatIfSure *')].every((e) => { const c = getComputedStyle(e).backgroundColor.match(/[\\d.]+/g).map(Number); return c[3] === 0 || (c[0] + c[1] + c[2]) / 3 < 128; }) && document.body.classList.contains('dark-mode')`));
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
    await js(`document.getElementById('whatIfSure').scrollIntoView({ block: 'center' }), true`); await sleep(200);
    check('1100 px wide: no sideways scroll', await js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'); return b.scrollWidth <= b.clientWidth; })()`));
    await shot('slider-narrow');
    page.close();
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
