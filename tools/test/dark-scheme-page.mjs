// Test: the browser's own parts (scroll bars, number arrows, open lists) follow the Dark Mode switch, in the built page (dist/), in our own headless Chrome:
// the page's color-scheme is dark while Dark Mode is on, and not while it is off, for the page and for a window over it; the scroll bar's own pixels say so too.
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
    await flip();
    check('Dark Mode off: none of them is', !(await js(`document.body.classList.contains('dark-mode')`)) && !(await schemes()).includes('dark'), await schemes());
    const light = await barLight(box);
    check('light: the scroll bar is light', light !== null && light > 160, String(light));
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
