// Test: the simulator page and its workers, one section per finding of the page review of 2026-12-26 (M1 to M13). The page's functions are cut
// out of src/main.js and run against a stub page (tools/page-code.mjs); the workers run as they are, with stub messages. No browser, made-up data only.
// Its lines carry no timestamp of their own: the test loop (run-tests.mjs) stamps every line.
// Usage: node tools/test/run-tests.mjs page-bugs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { page, data, root } from '../page-code.mjs';

register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src', p)).href;
let fails = 0;
// Each check catches its own error, so one that throws fails only its own line. fn returns true, or [ok, what was seen].
const check = async (what, fn) => {
    let ok = false, info = '';
    try { const r = await fn(); ok = (Array.isArray(r) ? r[0] : r) === true; if (Array.isArray(r)) info = JSON.stringify(r[1]); } catch (e) { info = 'threw ' + (e?.stack ?? e); }
    console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' ' + info));
    if (!ok) fails++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const log = console.log;

// ---- M2: Moo Pass after a reload ----
const storage = (init = {}) => { const m = { ...init }; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, m }; };
const mooPassBox = (localStorage) => {
    const p = page(['initExtraBuffSection'], { localStorage, i18next: { exists: () => false }, setTimeout: () => {} });
    p.el('input[name="personalBuffsMode"]:checked').value = 'global';
    p.run('initExtraBuffSection()');
    return p.el('mooPassToggle');
};
for (const on of [false, true]) {
    await check(`M2 Moo Pass switched ${on ? 'on stays on' : 'off stays off'} after a reload`, () => {
        const kept = storage(), box = mooPassBox(kept);
        box.checked = on; box.onchange();
        return [mooPassBox(kept).checked === on, kept.m];
    });
}

console.log(fails ? `FAIL ${fails}` : 'PASS');
process.exit(fails ? 1 : 0);
