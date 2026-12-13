// Headless Chrome test for the live damage panel of userscript/mwics-exporter.user.js: the script as it ships, on a stand-in for the game page
// (no network: every request is answered here), fed the game's own message types with made-up names and numbers.
// Run: node userscript/test/damage-panel-page.test.mjs [--shots <folder>] [--time]
//   --shots: also writes the part's pictures there.  --time: also times the panel's work per hit and per redraw (mean and its 99 % margin).
// Skipped, with a line saying so, where there is no Chrome.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../../tools/chrome-launcher.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(here, '..', 'mwics-exporter.user.js'), 'utf8');
const ALL = JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'src', 'combatsimulator', 'data', 'abilityDetailMap.json'), 'utf8'));
const ABILITIES = Object.fromEntries(['critical_aura', 'fierce_aura', 'mystic_aura', 'guardian_aura', 'speed_aura'].map((k) => ['/abilities/' + k, ALL['/abilities/' + k]]));
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const SHOTS = arg('--shots'), TIME = process.argv.includes('--time');
if (process.platform === 'win32' && !fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')) { console.log('SKIPPED damage-panel-page: no Chrome here'); process.exit(0); }

const GAME = `<!doctype html><html lang="en"><meta charset="utf-8"><title>stand-in</title><style>
*{box-sizing:border-box}html,body{margin:0;height:100%;background:#0e1116;color:#8793a4;font:13px/1.4 "Segoe UI",sans-serif;overflow:hidden}
#game{height:100%;display:grid;grid-template:44px 1fr/190px 1fr 300px;background:#10141b}header{grid-column:1/-1;background:#151a22;padding:12px 16px}nav{border-right:1px solid #222a35}aside{border-left:1px solid #222a35;padding:14px}
aside i{display:block;height:9px;border-radius:4px;background:#1b212b;margin-bottom:11px}main{padding:16px}.side{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:22px}.unit{width:118px;height:110px;background:#171d26;border:1px solid #252d39;border-radius:8px;padding:8px}
span,i,b{letter-spacing:5px}@media(max-width:900px){#game{grid-template:44px 1fr/1fr}nav,aside{display:none}.unit{width:100px;height:84px}}</style>
<div id="game"><header>Game screen (stand-in)</header><nav></nav><main><div class="side">${['Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda'].map((n) => `<div class="unit">${n}</div>`).join('')}</div><div class="side">${['Stone Warden', 'Ash Hound', 'Ash Hound', 'Cave Lurker'].map((n) => `<div class="unit">${n}</div>`).join('')}</div></main><aside>${Array.from({ length: 26 }, (_, i) => `<i style="width:${45 + (i * 37) % 50}%"></i>`).join('')}</aside></div></html>`;

// Runs in the page before the script: the manager's functions over one plain store, a clock that can be moved, a game socket, and the timing of each redraw.
const HARNESS = `(() => {
  const T = window.T = { store: STORE, commands: {}, errors: [], draws: [], off: 0 };
  const now = Date.now.bind(Date), born = now(); Date.now = () => (T.live ? now() : born) + T.off; // stands still between T.off steps, unless T.live
  const err = console.error.bind(console); console.error = (...a) => { T.errors.push(a.map(String).join(' ')); err(...a); };
  const G = { GM_getValue: (k, d) => (k in T.store ? T.store[k] : d), GM_setValue: (k, v) => { T.store[k] = v; }, GM_registerMenuCommand: (n, f) => { T.commands[n] = f; }, GM_setClipboard() {}, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 403, responseText: '' })), unsafeWindow: window,
    setTimeout: (fn, ms) => window.setTimeout(() => { const a = performance.now(); fn(); T.draws.push({ at: a, took: performance.now() - a }); }, T.fast ? 0 : ms) };
  T.boot = (src) => new Function(...Object.keys(G), src)(...Object.values(G));
  T.pure = (src) => { const m = { exports: {} }; new Function('module', src)(m); return m.exports; };
  const socket = new EventTarget(); socket.url = 'wss://api.milkywayidle.com/ws'; socket.addEventListener('message', (e) => e.data);
  T.send = (m) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m) }));
  const unit = (o) => ({ currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 10, maxManapoints: 10, attackAttemptCounter: 0, damageSplatCounter: 0, criticalDamageSplatCounter: 0, preparingAbilityHrid: '', isPreparingAutoAttack: true, combatDetails: { combatStats: {} }, combatAbilities: [], combatConsumables: [], combatBuffMap: {}, totalLootMap: {}, totalSkillExperienceMap: {}, totalAbilityExperienceMap: {}, deathCount: 0, ...o });
  const F = { id: 0, hp: 0, dmg: 0, atk: [], crit: 0 };
  // Each player brings one aura; all five are on everyone. Made-up stats.
  T.AURAS = { critical_aura: [['rate', 'critical_rate', 0, 0.06], ['damage', 'critical_damage', 0, 0.06]], fierce_aura: [['', 'physical_amplify', 0, 0.12]], mystic_aura: [['nature_amplify', 'nature_amplify', 0, 0.16]], guardian_aura: [['armor', 'armor', 0, 15]], speed_aura: [['attack_speed', 'attack_speed', 0.1, 0], ['cast_speed', 'cast_speed', 0, 0.1]] };
  window.localStorageUtil = { getInitClientData: () => (T.noData ? null : { abilityDetailMap: ABILITIES }) };
  T.kit = (i, n, at) => ({ combatDetails: { rangedMaxDamage: 900, magicMaxDamage: 800, slashMaxDamage: 700, rangedAccuracyRating: 900, magicAccuracyRating: 900, slashAccuracyRating: 900, totalCastSpeed: 0.3, combatStats: { combatStyleHrids: ['/combat_styles/' + ['ranged', 'slash', 'magic', 'slash', 'magic'][i]], damageType: '/damage_types/' + ['physical', 'physical', 'nature', 'physical', 'nature'][i], physicalAmplify: 0.4, natureAmplify: 0.5, criticalRate: 0.2, criticalDamage: 0.3 } },
    combatAbilities: [{ abilityHrid: '/abilities/' + Object.keys(T.AURAS)[i], level: 40 }],
    combatBuffMap: Object.fromEntries(Object.entries(T.AURAS).slice(0, n).flatMap(([k, l]) => l.map(([part, type, ratioBoost, flatBoost]) => { const u = '/buff_uniques/' + k + (part ? '_' + part : ''); return [u, { uniqueHrid: u, typeHrid: '/buff_types/' + type, ratioBoost, flatBoost, startTime: new Date(at - 10000).toISOString(), duration: 120e9 }]; }))) });
  T.foe = () => ({ combatDetails: { rangedEvasionRating: 400, magicEvasionRating: 400, slashEvasionRating: 400, totalArmor: 60, totalNatureResistance: 80, combatStats: {} } });
  T.NAMES = ['Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda'];
  T.init = () => T.send({ type: 'init_character_data', character: { id: 1, name: 'Kestrel' } });
  T.fight = (names = T.NAMES) => { F.id++; F.hp = 1e12; F.dmg = 0; F.crit = 0; F.atk = names.map(() => 0); T.send({ type: 'new_battle', battleId: F.id, combatStartTime: 'run', players: names.map((n, i) => unit({ character: { id: i + 1, name: n }, ...T.kit(i, names.length, Date.now()) })), monsters: [{ ...unit({ currentHitpoints: F.hp, maxHitpoints: F.hp, ...T.foe() }), hrid: '/monsters/m' }] }); };
  T.hit = (slot, d) => { F.hp -= d; if (slot >= 0 && F.dmg % 3 === 0) F.crit = F.dmg + 1; T.send({ type: 'battle_updated', battleId: F.id, pMap: slot < 0 ? {} : { [slot]: { atkCounter: ++F.atk[slot], isAutoAtk: true } }, mMap: { 0: { cHP: F.hp, dmgCounter: ++F.dmg, critCounter: F.crit } } }); };
  // n fights of 18 s in which player i deals per[i] a second
  T.play = (n, per, other = 0) => { for (let f = 0; f < n; f++) { T.fight(); for (let s = 0; s < 15; s++) { T.off += 1000; per.forEach((d, i) => T.hit(i, Math.round(d * 18 / 15))); } if (other) T.hit(-1, other); T.off += 3000; } };
  T.root = () => document.getElementById('mwics-damage-panel')?.shadowRoot || null;
  T.q = (s) => T.root()?.querySelector(s); T.qa = (s) => [...(T.root()?.querySelectorAll(s) || [])];
  T.box = (s) => { const r = T.q(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; };
  T.rows = () => T.qa('.row:not(.h)').map((r) => ({ name: r.children[0].textContent, w: [...r.querySelectorAll('.bar i')].reduce((a, i) => a + parseFloat(i.style.width), 0), parts: [...r.querySelectorAll('.bar i')].map((i) => ({ w: parseFloat(i.style.width), color: i.style.backgroundColor, avg: getComputedStyle(i).backgroundImage !== 'none' })), gave: r.children[4].textContent, color: r.querySelector('i').style.backgroundColor, rate: r.children[2].textContent, share: r.children[3].textContent, tip: r.title }));
  T.shown = (s) => { const e = T.q(s); return !!e && e.getClientRects().length > 0; };
  T.cut = () => T.qa('.hd,.row,.ft,.row>*:not(.nm),.ft>*').filter((e) => e.scrollWidth > e.clientWidth + 1 && e.getClientRects().length).map((e) => e.className + ':' + e.textContent);
  T.wait = (ms) => new Promise((r) => window.setTimeout(r, ms));
})()`;

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'damage-panel-'));
const chrome = await launchChrome({ userDataDir: path.join(userDataDir, 'p'), extraArgs: ['--host-resolver-rules=MAP * 127.0.0.1:9'] });
let code = 0, n = 0;
try {
    const page = await chrome.newPage();
    page.on('Fetch.requestPaused', (p) => page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from(GAME).toString('base64') }).catch(() => {}));
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await page.send('Runtime.enable');
    const run = async (expression) => { const r = await page.send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true }, 120000); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const size = (width, height, deviceScaleFactor = 1) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    let loads = 0;
    const open = async (store = {}, lang) => {
        await page.send('Page.navigate', { url: 'https://www.milkywayidle.com/game?' + ++loads });
        for (let i = 0; ; i++) { if (await run(`return document.readyState === 'complete' && location.search === '?${loads}'`)) break; if (i > 100) throw new Error('the stand-in page did not load'); await new Promise((r) => setTimeout(r, 50)); }
        await run(`localStorage.clear(); ${lang ? `localStorage.setItem('i18nextLng', '${lang}');` : ''} ${HARNESS.replace('STORE', JSON.stringify(store)).replace('abilityDetailMap: ABILITIES', 'abilityDetailMap: ' + JSON.stringify(ABILITIES))}; T.boot(${JSON.stringify(SRC)}); T.init();`);
    };
    const mouse = (type, x, y) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const clickAt = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
    const click = async (sel) => { const b = await run(`return T.box(${JSON.stringify(sel)})`); await clickAt(b.cx, b.cy); };
    const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const s = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); };
    const test = async (name, fn) => { await fn(); n++; console.log('ok - ' + name); };
    const PER = '[9400, 8300, 7600, 4100, 2700]';
    const FOLD = '.fold', FIGHT = '.seg button:nth-child(1)', SESSION = '.seg button:nth-child(2)', NEW = '.ft button';

    await test('nothing shows before a fight; then one bar per player, the longest first, at the top right, and the game page is not changed', async () => {
        await size(1600, 900); await open();
        const r = await run(`const before = document.getElementById('game').outerHTML; await T.wait(700); const early = !!T.root(); T.play(1, ${PER}); T.hit(1, 9); await T.wait(650);
            return { early, same: before === document.getElementById('game').outerHTML, rows: T.rows(), box: T.box('.panel'), z: getComputedStyle(document.getElementById('mwics-damage-panel')).zIndex, kids: document.body.children.length, cut: T.cut(), errors: T.errors, sum: T.q('.hd').textContent }`);
        assert.equal(r.early, false); assert.equal(r.same, true); assert.equal(r.kids, 2); assert.equal(r.z, '1200'); assert.deepEqual(r.errors, []); assert.deepEqual(r.cut, []);
        assert.deepEqual(r.rows.map((x) => x.name), ['Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda']);
        assert.ok(Math.abs(r.rows[0].w - 100) < 0.05, 'the pieces fill the bar: ' + r.rows[0].w); assert.ok(Math.abs(r.rows[4].w - 2700 / 9400 * 100) < 0.1, 'a bar is as long as its damage');
        assert.equal(new Set(r.rows.map((x) => x.color)).size, 5); assert.equal(r.rows[0].color, 'rgb(91, 157, 240)');
        assert.equal(r.rows[0].rate, '9.4\u202fk', '9400 a second over the fight'); assert.equal(r.rows[0].share, '29.3\u202f%'); assert.match(r.rows[0].tip, /^Kestrel\. Damage dealt: 169\u202f200\nOwn: 1[0-9]{2}\u202f[0-9]{3}\nAdded by Tomo: [0-9]+\u202f[0-9]{3}\nAdded by Oda: ≈\u202f[0-9]+\u202f[0-9]{3}$/);
        assert.match(r.sum, /Damage.*Party 32\.1\u202fk\/s/);
        assert.equal(Math.round(r.box.right), 1586); assert.equal(Math.round(r.box.y), 58);
    });

    await test("a bar starts with the player's own damage, then one piece per teammate in their colour, an average striped; gave; the key", async () => {
        const r = await run(`return { rows: T.rows(), key: T.q('.key').textContent, titles: T.qa('.row.h button').map((b) => [b.textContent, b.title]) }`);
        const colors = r.rows.map((x) => x.color), k = r.rows[0], w = r.rows[3];
        assert.equal(k.parts[0].color, colors[0]); assert.equal(k.parts[0].avg, false);
        assert.deepEqual(k.parts.slice(1).map((p) => [p.color, p.avg]), [[colors[1], false], [colors[4], true]], 'Fierce Aura from Tomo, Speed Aura from Oda; its own Critical Aura is its own damage');
        // amplify 1.4 with 0.12 of it the aura's, speed 1.1 with 0.1 of it: what each adds alone and beside the other, halved
        const full = 1.4 * 1.1, tomo = (0.12 * 1.1 + 0.12 * 1) / 2 / full, oda = (0.1 * 1.4 + 0.1 * 1.28) / 2 / full;
        assert.ok(Math.abs(k.parts[1].w - tomo * 100) < 0.02 && Math.abs(k.parts[2].w - oda * 100) < 0.02, JSON.stringify([k.parts, tomo, oda]));
        assert.deepEqual(w.parts.slice(1).map((p) => [p.color, p.avg]), [[colors[0], false], [colors[0], true], [colors[1], false], [colors[4], true]], "Wren: crit damage, crit chance, amplify, speed");
        assert.equal(w.gave, '0', 'an aura of armor adds no damage here'); assert.match(r.rows[4].gave, /^≈\u202f\+[0-9.]+\u202fk$/); assert.match(r.rows[1].gave, /^\+[0-9.]+\u202fk$/);
        assert.match(r.key, /own damage.*that teammate.*an estimate.*Gave/); assert.match(r.titles[1][1], /waits between/);
        await open(); assert.deepEqual(await run(`T.noData = true; T.play(1, ${PER}); await T.wait(650); return [T.rows()[0].parts.length, T.shown('.key'), T.shown('.gv')]`), [1, false, false], 'no game data: plain bars, nothing claimed');
        await open(); assert.deepEqual(await run(`T.fight(['Kestrel']); T.off += 4000; T.hit(0, 500); await T.wait(650); return [T.rows().length, T.shown('.key'), T.shown('.gv')]`), [1, false, false], 'alone: nobody to credit');
    });

    await test('session, "Not attributed", and pictures', async () => {
        await open(); await size(1600, 900, 1.5);
        await run(`T.play(140, ${PER}, 4000); T.fight(); for (let s = 0; s < 14; s++) { T.off += 1000; [9900, 7800, 8100, 3900, 2900].forEach((d, i) => T.hit(i, d)); } await T.wait(650);`);
        await shot('part2-desktop-fight.png');
        await click(SESSION); await run('await T.wait(50)');
        const r = await run(`return { rows: T.rows(), ft: T.q('.ft span').textContent, cut: T.cut(), span: JSON.parse(T.store.mwicsDamagePanel).span }`);
        assert.equal(r.ft, '42\u202fmin 14\u202fs, 141 fights'); assert.equal(r.span, 'session'); assert.deepEqual(r.cut, []);
        assert.equal(r.rows.length, 6); assert.equal(r.rows[5].name, 'Not attributed'); assert.equal(r.rows[5].share, '0.7\u202f%');
        await shot('part2-desktop-session.png');
        await size(1600, 900);
    });

    await test('a column title orders the rows, a second click goes back to damage; "Not attributed" stays last', async () => {
        await click('.row.h button'); assert.deepEqual(await run('return T.rows().map((x) => x.name)'), ['Brisa', 'Kestrel', 'Oda', 'Tomo', 'Wren', 'Not attributed']);
        await click('.row.h button'); assert.deepEqual(await run('return T.rows().map((x) => x.name)'), ['Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda', 'Not attributed']);
    });

    await test('it folds to its title with the button under the same mouse, unfolds, and remembers both over a reload', async () => {
        const a = await run(`return T.box('${FOLD}')`); await clickAt(a.cx, a.cy);
        const r = await run(`return { body: T.shown('.bd'), seg: T.shown('.seg'), text: T.q('.hd').textContent, at: T.box('${FOLD}'), w: T.box('.panel').w, store: T.store }`);
        assert.equal(r.body, false); assert.equal(r.seg, false); assert.match(r.text, /Damage.*\/s/); assert.ok(r.w < 260, 'narrower: ' + r.w);
        assert.ok(Math.abs(r.at.cx - a.cx) < 1 && Math.abs(r.at.cy - a.cy) < 1, 'the button did not move');
        await size(1600, 900, 1.5); await shot('part2-desktop-folded.png'); await size(1600, 900);
        await open(r.store); await run(`T.off = 3e6; T.play(1, ${PER}); await T.wait(650)`);
        assert.equal(await run(`return T.shown('.bd')`), false, 'still folded');
        await click(FOLD); assert.equal(await run(`return T.shown('.bd')`), true);
        assert.match(await run(`return T.q('.ft span').textContent`), /141 fights/, 'the session went on over the reload: 140 finished fights and this one');
    });

    await test('dragging the title moves it, never off the screen, and the place is remembered; a click on a button drags nothing', async () => {
        const a = await run(`return T.box('.hd b')`), p = await run(`return T.box('.panel')`);
        await mouse('mousePressed', a.cx, a.cy); await mouse('mouseMoved', a.cx - 300, a.cy + 120); await mouse('mouseReleased', a.cx - 300, a.cy + 120);
        const b = await run(`return T.box('.panel')`);
        assert.ok(Math.abs(b.x - (p.x - 300)) < 1 && Math.abs(b.y - (p.y + 120)) < 1, JSON.stringify([p, b]));
        const store = await run('return T.store'); await open(store); await run(`T.fight(); T.off += 4000; T.hit(0, 5); await T.wait(650)`);
        const c = await run(`return T.box('.panel')`); assert.ok(Math.abs(c.x - b.x) < 1 && Math.abs(c.y - b.y) < 1, 'same place after a reload');
        const d = await run(`return T.box('.hd b')`);
        await mouse('mousePressed', d.cx, d.cy); await mouse('mouseMoved', 5000, 5000); await mouse('mouseReleased', 5000, 5000);
        const e = await run(`return { p: T.box('.panel'), h: T.box('.hd') }`); assert.ok(e.p.right <= 1600.5 && e.h.bottom <= 900, JSON.stringify(e));
        await size(1000, 500); await run('await T.wait(100)');
        const f = await run(`return { p: T.box('.panel'), h: T.box('.hd') }`); assert.ok(f.p.x >= 0 && f.p.right <= 1000.5 && f.p.bottom <= 500.5, 'a smaller window pulls it back in: ' + JSON.stringify(f));
        await size(1600, 900);
    });

    await test('a narrow window: docked at the bottom, nothing cut, the title does not drag', async () => {
        await size(620, 900, 1.5); await open(); await run(`T.play(1, ${PER}, 900); T.fight(); for (let s = 0; s < 6; s++) { T.off += 1000; ${PER}.forEach((d, i) => T.hit(i, d)); } await T.wait(650)`);
        const r = await run(`return { p: T.box('.panel'), cut: T.cut(), page: document.documentElement.scrollWidth }`);
        assert.deepEqual([r.p.x, r.p.right, r.p.bottom].map(Math.round), [8, 612, 892]); assert.deepEqual(r.cut, []); assert.equal(r.page, 620);
        const a = await run(`return T.box('.hd b')`); await mouse('mousePressed', a.cx, a.cy); await mouse('mouseMoved', a.cx - 90, a.cy - 90); await mouse('mouseReleased', a.cx - 90, a.cy - 90);
        assert.deepEqual(await run(`return T.box('.panel')`), r.p);
        await shot('part2-narrow.png');
        await size(360, 640); await run('await T.wait(100)'); assert.deepEqual(await run('return T.cut()'), [], 'nor on a phone');
    });

    await test('one scroll axis: a low window scrolls the panel up and down only', async () => {
        await size(1200, 230); await open(); await run(`T.play(1, ${PER}, 900); T.fight(); T.off += 4000; T.hit(0, 3); await T.wait(650)`);
        const r = await run(`const b = T.q('.bd'), p = T.q('.panel'); return { v: b.scrollHeight > b.clientHeight, h: b.scrollWidth > b.clientWidth, outer: p.scrollHeight > p.clientHeight, bottom: T.box('.panel').bottom }`);
        assert.deepEqual(r.v, true); assert.equal(r.h, false); assert.equal(r.outer, false); assert.ok(r.bottom <= 230);
        await size(1600, 900);
    });

    await test('a reload mid-fight shows "Waiting for the next fight"; New session waits too, then starts over', async () => {
        await open(); await run(`T.send({ type: 'battle_updated', battleId: 77, pMap: {}, mMap: { 0: { cHP: 5 } } }); await T.wait(650)`);
        assert.equal(await run(`return T.shown('.wait') && !T.shown('.row') && T.q('.wait').textContent`), 'Waiting for the next fight');
        await size(1600, 900, 1.5); await shot('part2-desktop-waiting.png'); await size(1600, 900);
        await run(`T.play(3, ${PER}); T.fight(); T.off += 4000; T.hit(0, 10); await T.wait(650)`);
        await click(SESSION); assert.match(await run(`return T.q('.ft span').textContent`), /, 4 fights/);
        await click(NEW); assert.equal(await run(`return T.shown('.wait')`), true);
        await run(`T.off += 3000; T.fight(); T.off += 4000; T.hit(0, 10); await T.wait(650)`);
        assert.match(await run(`return T.q('.ft span').textContent`), /^4\u202fs, 1 fight$/);
    });

    await test('the switch in Settings takes it off at once and brings it back; the recording goes on', async () => {
        await run(`T.commands['Settings']()`);
        const at = (t) => run(`const l = [...document.querySelectorAll('#mwics-exporter-settings label')].find((x) => x.textContent.startsWith('${t}')); const r = l.querySelector('input').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, on: l.querySelector('input').checked }`);
        const s = await at('Damage panel'); assert.equal(s.on, true); await size(1600, 900, 1.5); await shot('part2-settings.png'); await size(1600, 900);
        await clickAt(s.x, s.y); assert.equal(await run('return !!T.root()'), false);
        await run(`T.off += 3000; T.fight(); T.off += 2000; T.hit(0, 10); await T.wait(650)`); assert.equal(await run('return !!T.root()'), false);
        await clickAt(s.x, s.y); await run(`T.off += 3000; T.fight(); T.off += 2000; T.hit(0, 10); await T.wait(650)`); assert.equal(await run('return !!T.root()'), true);
        const r = await at('Combat recorder'); await clickAt(r.x, r.y); assert.equal(await run('return !!T.root()'), false, 'no recorder, no panel');
        assert.deepEqual(await run('return T.errors'), []);
    });

    await test('pt and zh: every text fits', async () => {
        for (const [lang, title] of [['pt', 'Dano'], ['zh', '伤害']]) {
            await open({}, lang); await run(`T.play(2, ${PER}, 900); T.fight(); T.off += 4000; T.hit(0, 3); await T.wait(650)`); await click(SESSION);
            assert.equal(await run(`return T.q('.hd b').textContent`), title); assert.deepEqual(await run('return T.cut()'), [], lang);
            if (SHOTS) { await size(1600, 900, 1.5); await shot('part2-desktop-' + lang + '.png'); await size(1600, 900); }
        }
    });

    await test('at most two redraws a second, whatever the hits', async () => {
        await open(); const r = await run(`T.live = true; T.fight(); await T.wait(600); T.draws.length = 0; const end = performance.now() + 3000; let i = 0; while (performance.now() < end) { for (let k = 0; k < 20; k++) T.hit(i++ % 5, 7); await T.wait(5); } return { i, draws: T.draws.map((d) => d.at) }`);
        assert.ok(r.i > 2000, 'hits: ' + r.i); assert.ok(r.draws.length >= 4 && r.draws.length <= 7, 'redraws in 3 s: ' + r.draws.length);
        r.draws.slice(1).forEach((t, i) => assert.ok(t - r.draws[i] >= 490, 'only ' + (t - r.draws[i]) + ' ms apart'));
    });

    if (TIME) {
        const stat = (a) => { const m = a.reduce((s, x) => s + x, 0) / a.length, sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); return `${m.toFixed(3)} ± ${(2.66 * sd / Math.sqrt(a.length)).toFixed(3)} (${a.length} runs)`; }; // 2.66: Student's t, 99 %, 59 degrees of freedom (more runs: a little wide)
        // Per hit: the same messages through the recorder with and without the panel's counting, run after run; the difference is the panel's.
        await open(); const d = await run(`
            const U = T.pure(${JSON.stringify(SRC)}), N = 20000, nb = { type: 'new_battle', battleId: 1, combatStartTime: 'x', players: T.NAMES.map((n, i) => ({ character: { id: i, name: n }, ...T.kit(i, 5, 0) })), monsters: [{ hrid: '/monsters/m', currentHitpoints: 1e12, maxHitpoints: 1e12, ...T.foe() }] };
            const msgs = Array.from({ length: N }, (_, i) => ({ type: 'battle_updated', battleId: 1, pMap: { [i % 5]: { atkCounter: i + 1, isAutoAtk: true } }, mMap: { 0: { cHP: 1e12 - 7 * (i + 1), dmgCounter: i + 1, critCounter: i - i % 3 + 1 } } }));
            const pass = (on) => { const r = U.createRecorder({}); if (on) { const m = U.createDamageModel({ place: () => null, load: () => null, save() {}, abilities: () => window.localStorageUtil.getInitClientData().abilityDetailMap }); r.watch(m.watch); } r.handle(nb, 0); const a = performance.now(); for (let i = 0; i < N; i++) r.handle(msgs[i], i); return (performance.now() - a) * 1000 / N; };
            for (let i = 0; i < 10; i++) { pass(true); pass(false); }
            const off = [], more = []; for (let r = 0; r < 200; r++) { let a, b; if (r % 2) { a = pass(false); b = pass(true); } else { b = pass(true); a = pass(false); } off.push(a); more.push(b - a); }
            T.fast = true; T.fight(); for (let i = 0; i < 5; i++) T.hit(i, 9); await T.wait(50); T.draws.length = 0;
            for (let r = 0; r < 300; r++) { T.off += 600; if (r % 40 === 0) T.fight(); for (let i = 0; i < 5; i++) T.hit(i, 1000 + (r * 7919 * (i + 1)) % 5000); await T.wait(5); }
            return { off, more, draws: T.draws.map((x) => x.took), errors: T.errors };`);
        assert.deepEqual(d.errors, []); assert.ok(d.draws.length >= 300);
        console.log('recorder alone, µs per hit: ' + stat(d.off)); console.log('added by the panel, µs per hit: ' + stat(d.more)); console.log('one redraw with its layout, ms: ' + stat(d.draws));
    }
    console.log(n + ' tests passed');
} catch (e) { console.error(e); code = 1; } finally { await chrome.close(); await new Promise((r) => setTimeout(r, 500)); try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* Chrome may hold it a moment longer */ } }
process.exit(code);
