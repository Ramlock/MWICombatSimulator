// Test: the browser's own parts (scroll bars, number arrows, open lists) follow the Dark Mode switch, in the built page (dist/), in our own headless Chrome:
// the page's color-scheme is dark while Dark Mode is on, and not while it is off, for the page and for a window over it; the pixels of the page's own scroll bar
// and of a scroll box say so too. And the arrow of a list (Bootstrap's picture, which follows no scheme) stands out from its field in both.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs dark-scheme-page.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../chrome-launcher.mjs';
import { serveDist } from '../page-link.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const site = await serveDist();
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'dark-scheme-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1366, height: 600 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const until = async (expression, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await sleep(100); } return false; };
    // The brightness (0 to 255) of the middle of a box's scroll bar, read from the picture Chrome draws; null when the box has none.
    const barLight = async (pick) => {
        const at = await js(`(() => { const e = ${pick}, b = e.getBoundingClientRect(), w = e.offsetWidth - e.clientWidth; return w > 4 && e.scrollHeight > e.clientHeight ? { x: Math.round(b.right - w), y: Math.round(b.top + 30), width: w, height: Math.round(e.clientHeight - 60) } : null; })()`);
        if (!at) return null;
        const s = await page.send('Page.captureScreenshot', { format: 'png' });
        return js(`(async () => { const i = new Image(); i.src = 'data:image/png;base64,${s.data}'; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
            const d = g.getImageData(${at.x}, ${at.y}, ${at.width}, ${at.height}).data; let sum = 0; for (let k = 0; k < d.length; k += 4) sum += (d[k] + d[k + 1] + d[k + 2]) / 3; return Math.round(sum / (d.length / 4)); })()`);
    };
    // The brightness of the page's own scroll bar, at the right edge of the window.
    const pixels = async (x, y, width, height, pick) => {
        const s = await page.send('Page.captureScreenshot', { format: 'png' });
        return js(`(async () => { const i = new Image(); i.src = 'data:image/png;base64,${s.data}'; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
            const d = g.getImageData(${x}, ${y}, ${width}, ${height}).data, v = []; for (let k = 0; k < d.length; k += 4) v.push((d[k] + d[k + 1] + d[k + 2]) / 3); return Math.round((${pick})(v)); })()`);
    };
    const pageBar = async () => { const [x, w, h] = await js(`[document.documentElement.clientWidth, innerWidth - document.documentElement.clientWidth, innerHeight]`); return w > 4 ? pixels(x, 30, w, h - 60, `(v) => v.reduce((a, b) => a + b, 0) / v.length`) : null; };
    // How far the arrow of a list on the page stands out from its field: the largest difference in brightness in the arrow's place (Bootstrap: 16 x 12 px, 12 px from the right).
    const arrow = async () => { const b = await js(`(() => { const e = [...document.querySelectorAll('select.form-select')].find((s) => { const r = s.getBoundingClientRect(); return r.width > 60 && r.left > 210 && r.top > 0 && r.bottom < innerHeight; }); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.right - 30), Math.round(r.top + r.height / 2 - 6)]; })()`); return b && pixels(b[0], b[1], 18, 12, `(v) => Math.max(...v.map((n) => Math.abs(n - v[0])))`); };
    const schemes = () => js(`[document.documentElement, document.querySelector('input[type="number"]'), document.querySelector('select'), document.querySelector('#whatIfModal .modal-body')].map((e) => getComputedStyle(e).colorScheme).join()`);
    const flip = () => js(`document.getElementById('darkModeToggle').click(), true`);
    // A scroll box of the page's own, over everything: nothing styles its bar, so its bar is the browser's.
    const box = `document.getElementById('testScrollBox')`;

    await page.send('Page.navigate', { url: site.base });
    check('the page loads', await until(`document.getElementById('selectZone')?.options.length > 3 && document.readyState === 'complete'`));
    await js(`(() => { const d = document.createElement('div'); d.id = 'testScrollBox'; d.style.cssText = 'position:fixed;left:0;top:0;width:200px;height:300px;overflow-y:scroll;z-index:99999'; d.innerHTML = '<div style="height:2000px"></div>'; document.body.append(d); return true; })()`);
    check('dark by default: the page, a number field, a list and a window are drawn with the dark scheme', await js(`document.body.classList.contains('dark-mode')`) && (await schemes()) === 'dark,dark,dark,dark', await schemes());
    const dark = await barLight(box);
    check('dark: the scroll bar is dark', dark !== null && dark < 110, String(dark));
    const darkPage = await pageBar(), darkArrow = await arrow();
    check('dark: the scroll bar of the page itself is dark', darkPage !== null && darkPage < 110, String(darkPage));
    check('dark: the arrow of a list stands out from its field', darkArrow > 90, String(darkArrow));
    // The grey hints and the text an empty field shows can be read: 4.5 to 1 against what is behind them (WCAG AA).
    const contrasts = await js(`(() => {
        const lum = (c) => { const v = c.match(/[\\d.]+/g).slice(0, 3).map((n) => { const s = n / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
        const behind = (e) => { for (; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (!/, 0\\)$/.test(b)) return b; } return 'rgb(0, 0, 0)'; };
        const ratio = (e, part) => { const a = lum(getComputedStyle(e, part).color), b = lum(behind(e)); return Math.round(100 * (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) / 100; };
        return { hint: ratio(document.querySelector('#whatIfShrineCaps .text-muted')), number: ratio(document.querySelector('#whatIfShrineCaps input[data-shrine]'), '::placeholder'), text: ratio(document.getElementById('inputSetSolo'), '::placeholder') }; })()`);
    check('dark: the hint over the shrine levels and the text of empty fields can be read', Object.values(contrasts).every((r) => r >= 4.5), JSON.stringify(contrasts));
    check('dark: the cross of every window is light', await js(`[...document.querySelectorAll('.btn-close')].every((e) => getComputedStyle(e).filter.includes('invert(1)') || e.classList.contains('btn-close-white'))`));
    check('dark: every list has the same arrow', await js(`new Set([...document.querySelectorAll('select.form-select')].map((e) => getComputedStyle(e).backgroundImage)).size === 1`));
    await flip();
    check('Dark Mode off: none of them is', !(await js(`document.body.classList.contains('dark-mode')`)) && !(await schemes()).includes('dark'), await schemes());
    const light = await barLight(box);
    check('light: the scroll bar is light', light !== null && light > 160, String(light));
    const lightAt = { switched: await pageBar() };
    await sleep(1000); lightAt.aSecondLater = await pageBar();
    await js(`(scrollTo(0, 200), true)`); await sleep(300); lightAt.scrolled = await pageBar(); await js(`(scrollTo(0, 0), true)`); await sleep(1000); // (Bootstrap scrolls smoothly)
    const lightArrow = await arrow();
    await page.send('Page.reload'); await sleep(500);
    check('the page loads again, light', await until(`document.getElementById('selectZone')?.options.length > 3 && document.readyState === 'complete' && !document.body.classList.contains('dark-mode')`));
    lightAt.reloaded = await pageBar();
    check('light: the scroll bar of the page itself is light after the switch, a second later, scrolled and loaded again', Object.values(lightAt).every((v) => v !== null && v > 160), JSON.stringify(lightAt));
    check('light: the arrow of a list stands out from its field', lightArrow > 90, String(lightArrow));
    await flip();
    check('Dark Mode on again: all of them are', (await schemes()) === 'dark,dark,dark,dark', await schemes());
    page.close();
} catch (e) {
    check('the page test ran to its end', false, e.stack);
} finally {
    await chrome.close();
    site.close();
    try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Chrome still holds a file */ }
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
