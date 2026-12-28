// Headless Chrome test for the reload of the game page by userscript/mwics-exporter.user.js: the script as it ships, on a stand-in for the game page with a
// chat box. It checks what a real page adds: the notice's look at two widths, its button, the chat box, the page really loaded again, and what was saved.
// When a reload is due: recorder-hook.test.cjs. No network: every request is answered here. Run: node userscript/test/reload-page.test.mjs [--shots <folder>]
// Skipped, with a line saying so, where there is no Chrome.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../../tools/chrome-launcher.mjs';

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'mwics-exporter.user.js'), 'utf8');
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (process.platform === 'win32' && !fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')) { console.log('SKIPPED reload-page: no Chrome here'); process.exit(0); }

const PAGE = '<!doctype html><html lang="en"><meta charset="utf-8"><title>stand-in</title><style>body{margin:0;height:100vh;background:#131419;color:#e7e7e7;font:14px/1.4 Roboto,"Segoe UI",sans-serif}form{position:absolute;left:12px;top:12px}input{background:#2b2f3c;color:#e7e7e7;border:1px solid #98a7e9;padding:6px;width:260px}</style><form onsubmit="return false"><input class="Chat_chatInput__16dhX" type="text" name="chat_message" placeholder="Enter message"></form></html>';
// The script storage is in sessionStorage, so it outlives the reload; the clock is moved by hand (T.off); T.look: the script's look for a silence.
const HARNESS = `(() => {
  const T = window.T = { errors: [], off: 0 }, born = Date.now(), real = window.setInterval;
  Date.now = () => born + T.off + performance.now() - T.t0; T.t0 = performance.now();
  const err = console.error.bind(console); console.error = (...a) => { T.errors.push(a.map(String).join(' ')); err(...a); };
  window.setInterval = (fn, ms) => { if (ms === 30000) T.look = fn; return real(fn, ms); };
  T.store = JSON.parse(sessionStorage.getItem('store') || '{}');
  const G = { GM_getValue: (k, d) => (k in T.store ? T.store[k] : d), GM_setValue: (k, v) => { T.store[k] = v; sessionStorage.setItem('store', JSON.stringify(T.store)); }, GM_registerMenuCommand() {}, GM_setClipboard() {}, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 403, responseText: '' })), unsafeWindow: window };
  new Function(...Object.keys(G), SOURCE)(...Object.values(G));
  const socket = new EventTarget(); socket.url = 'wss://api.milkywayidle.com/ws?hash=1&characterId=7'; socket.addEventListener('message', (e) => e.data);
  T.send = (m) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m) }));
  const unit = (o) => ({ currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatDetails: { combatStats: {} }, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
  // A fight with one hit of 250, then nothing for 10 minutes.
  T.silent = () => {
    T.send({ type: 'init_character_data', character: { id: 7, name: 'Kestrel' }, characterItems: [], characterSkills: [], characterActions: [{ id: 3, actionHrid: '/actions/combat/reed_marsh', difficultyTier: 1, isDone: false }] });
    T.send({ type: 'new_battle', battleId: 1, combatStartTime: 'run', players: [unit({ character: { id: 7, name: 'Kestrel' } })], monsters: [unit({ hrid: '/monsters/reed_crab' })] });
    T.off += 2000; T.send({ type: 'battle_updated', battleId: 1, pMap: { 0: { atkCounter: 1, isAutoAtk: true } }, mMap: { 0: { cHP: 750, dmgCounter: 1, critCounter: 0 } } });
    for (let i = 0; i < 6; i++) { T.off += 100001; T.look(); }
  };
  T.bar = () => { const no = [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Not now'); if (no.length !== 1) return no.length; const e = no[0].parentNode, r = e.getBoundingClientRect(), b = no[0].getBoundingClientRect(); return { text: e.firstChild.textContent, in: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, cut: [e, ...e.children].some((x) => x.scrollWidth > x.clientWidth + 1), bg: getComputedStyle(e).backgroundColor, x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
  T.notice = () => [...document.body.children].some((e) => /reload the game page\\.$/.test(e.textContent));
})()`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reload-page-'));
const chrome = await launchChrome({ userDataDir: path.join(dir, 'p'), extraArgs: ['--host-resolver-rules=MAP * 127.0.0.1:9'] });
let code = 0, n = 0;
try {
    const page = await chrome.newPage();
    page.on('Fetch.requestPaused', (p) => page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from(PAGE).toString('base64') }).catch(() => {}));
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }); await page.send('Runtime.enable'); await page.send('Page.enable');
    const size = (width, height) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
    const run = async (expression) => { const r = await page.send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true }, 30000); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (what, expression, ms = 8000) => { for (const end = Date.now() + ms; ;) { let v = null; try { v = await run(expression); } catch { /* the page is being loaded */ } if (v) return v; if (Date.now() > end) throw new Error('waited in vain: ' + what); await wait(50); } };
    let loads = 0;
    const boot = () => run(HARNESS.replace('SOURCE', () => JSON.stringify(SRC)));
    const open = async () => { await page.send('Page.navigate', { url: 'https://www.milkywayidle.com/game?' + ++loads }); await until('the stand-in page', `return document.readyState === 'complete' && location.search === '?${loads}'`); await run('sessionStorage.clear()'); await boot(); await run('T.silent()'); };
    const loadedAgain = `return !window.T && document.readyState === 'complete' && performance.getEntriesByType('navigation')[0].type === 'reload'`;
    const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const s = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); };
    const test = async (name, fn) => { await fn(); n++; console.log('ok - ' + name); };

    await test('the countdown: dark, whole and inside the page at 1200 and 360 px', async () => {
        await size(1200, 420); await open();
        for (const [w, h, name] of [[1200, 420, 'reload-countdown.png'], [360, 640, 'reload-countdown-narrow.png']]) {
            await size(w, h); await wait(100); const b = await run('return T.bar()');
            assert.match(b.text, /The page reloads by itself in (30|29|28|27|26|25) s\.$/); assert.deepEqual([b.in, b.cut, b.bg], [true, false, 'rgb(30, 31, 36)'], w + ' px'); await shot(name);
        }
        assert.deepEqual(await run('return T.errors'), []);
    });
    await test('text in the chat box holds it; sent, the page is loaded again, with the fight under way saved', async () => {
        await size(1200, 420); await open(); await run(`document.querySelector('input').focus()`); await page.send('Input.insertText', { text: 'one moment' });
        await run('T.off += 60000'); await until('the hold', `return /once your chat message is sent or cleared\\.$/.test(T.bar().text)`); await wait(1500); assert.equal(typeof await run('return T.bar().text'), 'string');
        await run(`document.querySelector('input').value = ''; T.off += 40000`);
        await until('the page loaded again', loadedAgain);
        const s = await run(`return JSON.parse(sessionStorage.getItem('store'))`), fights = JSON.parse(s.mwicsRecorderEncounters), key = Object.keys(s).filter((k) => /^mwicsReload/.test(k));
        assert.deepEqual([fights.length, fights[0].battleId, fights[0].players[0].dealt.total], [1, 1, 250]); assert.deepEqual(key, ['mwicsReload.7']);
        assert.deepEqual(JSON.parse(s['mwicsDamageSession.7']).dealt, { 7: 250 }, 'and in the damage panel\'s session');
        await boot(); await run('T.silent()'); assert.deepEqual(await run('return [T.bar(), T.notice(), T.errors]'), [0, true, []], 'silent again within the hour: the notice alone');
    });
    await test('"Not now", clicked: the notice stays, the page is not loaded again', async () => {
        await open(); const b = await run('return T.bar()');
        for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: b.x, y: b.y, button: 'left', clickCount: 1 });
        assert.deepEqual(await run('return [T.bar(), T.notice()]'), [0, true]); await run('T.off += 60000; T.look()'); await wait(1500); assert.deepEqual(await run('return [T.bar(), T.notice(), T.errors]'), [0, true, []]);
    });
    console.log(n + ' tests passed');
} catch (e) { console.error(e); code = 1; } finally { await chrome.close(); await new Promise((r) => setTimeout(r, 500)); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Chrome may hold it a moment longer */ } }
process.exit(code);
