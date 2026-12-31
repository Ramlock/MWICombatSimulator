// Headless Chrome test for the live damage panel of userscript/mwics-exporter.user.js: the script as it ships, on a stand-in for the game page
// (no network: every request is answered here), fed the game's own message types with made-up names and numbers.
// Run: node userscript/test/damage-panel-page.test.mjs [--shots <folder>] [--time] [--only <text>]
//   --only: just the tests whose name holds the text.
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
const ABILITIES = Object.fromEntries(['critical_aura', 'fierce_aura', 'mystic_aura', 'guardian_aura', 'speed_aura', 'rain_of_arrows', 'penetrating_shot', 'toxic_pollen', 'entangle'].map((k) => ['/abilities/' + k, ALL['/abilities/' + k]]));
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const SHOTS = arg('--shots'), TIME = process.argv.includes('--time'), ONLY = arg('--only');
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
  const F = { id: 0, hp: [], dmg: [], atk: [], crit: [], n: 0 };
  T.FOES = ['stone_warden', 'ash_hound', 'ash_hound', 'cave_lurker']; // the last one is not in the game data
  T.MORE = [['rain_of_arrows', 'penetrating_shot'], [], ['toxic_pollen', 'entangle'], [], []];
  // Each player brings one aura; all five are on everyone. Made-up stats.
  T.AURAS = { critical_aura: [['rate', 'critical_rate', 0, 0.06], ['damage', 'critical_damage', 0, 0.06]], fierce_aura: [['', 'physical_amplify', 0, 0.12]], mystic_aura: [['nature_amplify', 'nature_amplify', 0, 0.16]], guardian_aura: [['armor', 'armor', 0, 15]], speed_aura: [['attack_speed', 'attack_speed', 0.1, 0], ['cast_speed', 'cast_speed', 0, 0.1]] };
  window.localStorageUtil = { getInitClientData: () => (T.noData ? null : { abilityDetailMap: ABILITIES, combatMonsterDetailMap: { '/monsters/stone_warden': { name: 'Stone Warden' }, '/monsters/ash_hound': { name: 'Ash Hound' } } }) };
  T.kit = (i, n, at) => ({ combatDetails: { rangedMaxDamage: 900, magicMaxDamage: 800, slashMaxDamage: 700, rangedAccuracyRating: 900, magicAccuracyRating: 900, slashAccuracyRating: 900, totalCastSpeed: 0.3, attackInterval: T.every, combatStats: { combatStyleHrids: ['/combat_styles/' + ['ranged', 'slash', 'magic', 'slash', 'magic'][i]], damageType: '/damage_types/' + ['physical', 'physical', 'nature', 'physical', 'nature'][i], physicalAmplify: 0.4, natureAmplify: 0.5, criticalRate: 0.2, criticalDamage: 0.3 } },
    combatAbilities: [Object.keys(T.AURAS)[i], ...T.MORE[i]].map((k) => ({ abilityHrid: '/abilities/' + k, level: 40 })),
    combatBuffMap: Object.fromEntries(Object.entries(T.AURAS).slice(0, n).flatMap(([k, l]) => l.map(([part, type, ratioBoost, flatBoost]) => { const u = '/buff_uniques/' + k + (part ? '_' + part : ''); return [u, { uniqueHrid: u, typeHrid: '/buff_types/' + type, ratioBoost, flatBoost, startTime: new Date(at - 10000).toISOString(), duration: 120e9 }]; }))) });
  T.foe = () => ({ combatDetails: { rangedEvasionRating: 400, magicEvasionRating: 400, slashEvasionRating: 400, totalArmor: 60, totalNatureResistance: 80, combatStats: {} } });
  T.NAMES = ['Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda'];
  T.init = () => T.send({ type: 'init_character_data', character: { id: 1, name: 'Kestrel' } });
  T.fight = (names = T.NAMES) => { F.id++; F.hp = T.FOES.map(() => 1e12); F.dmg = T.FOES.map(() => 0); F.crit = T.FOES.map(() => 0); F.n = 0; F.atk = names.map(() => 0); T.send({ type: 'new_battle', battleId: F.id, combatStartTime: 'run', players: names.map((n, i) => unit({ character: { id: i + 1, name: n }, ...T.kit(i, names.length, T.sent ? T.sent() : Date.now()) })), monsters: T.FOES.map((k) => ({ ...unit({ currentHitpoints: 1e12, maxHitpoints: 1e12, ...T.foe() }), hrid: '/monsters/' + k })) }); };
  T.hit = (slot, d, m = 0, use = '') => { if (use) T.send({ type: 'battle_updated', battleId: F.id, pMap: { [slot]: { abilityHrid: '/abilities/' + use, isAutoAtk: false } }, mMap: {} }); F.hp[m] -= d; if (slot >= 0 && d && F.n++ % 3 === 0) F.crit[m] = F.dmg[m] + 1; T.send({ type: 'battle_updated', battleId: F.id, pMap: slot < 0 ? {} : { [slot]: { atkCounter: ++F.atk[slot], isAutoAtk: true } }, mMap: { [m]: { cHP: F.hp[m], dmgCounter: ++F.dmg[m], critCounter: F.crit[m] } } }); };
  // n fights of 18 s with abilities, several enemies, a miss now and then, and damage that moves up and down
  T.show = (n, per) => { for (let f = 0; f < n; f++) { T.fight(); for (let s = 0; s < 15; s++) { T.off += 1000; per.forEach((d, i) => { const own = T.MORE[i], k = f * 15 + s; T.hit(i, (s + i) % 9 === 4 ? 0 : Math.round(d * 1.35 * (1 + 0.16 * Math.sin(k / 60 + i * 2) + 0.07 * Math.sin(k * 1.7 + i))), (s * 3 + i) % 4, (s + i) % 3 ? own[(s + i) % 3 - 1] : ''); }); } T.off += 3000; } };
  // n fights of 18 s in which player i deals per[i] a second
  T.play = (n, per, other = 0) => { for (let f = 0; f < n; f++) { T.fight(); for (let s = 0; s < 15; s++) { T.off += 1000; per.forEach((d, i) => T.hit(i, Math.round(d * 18 / 15))); } if (other) T.hit(-1, other); T.off += 3000; } };
  // The guild's combat Trial: of n members, the page's own player at place me of them. T.gplay: s seconds in which each acts every 2 s and deals more the lower i * 7 % n is.
  const CREW = ['Kestrel', 'Juniper', 'Marlow', 'Tomo', 'Sable', 'Quill', 'Brisa', 'Fenn', 'Odalys', 'Corvin', 'Pim', 'Hazel', 'Ragnar', 'Lumen', 'Isolde', 'Wick', 'Thistle', 'Bram', 'Nyx', 'Oriel', 'Perrin', 'Saffron', 'Dace', 'Elowen', 'Gus', 'Hollis', 'Ines', 'Jory', 'Kit', 'Linnea', 'Moss', 'Neve', 'Otto', 'Petra', 'Rook', 'Sorrel', 'Tamsin', 'Ulric', 'Vesper', 'Yarrow'], GB = { hp: [], dmg: [], atk: [], crit: [] };
  T.guild = (tier, n = 20, me = 5) => { const crew = CREW.slice(1, n); crew.splice(me, 0, CREW[0]); Object.assign(GB, { tier, n, hp: [1e12, 1e12], dmg: [0, 0], crit: [0, 0], atk: crew.map(() => 0) }); T.send({ type: 'new_guild_battle', battleId: 900 + tier, wave: 1, combatStartTime: 'trial', tier, players: crew.map((name) => unit({ character: { id: CREW.indexOf(name) + 1, name } })), monsters: ['stone_warden', 'ash_hound'].map((k) => ({ ...unit({ currentHitpoints: 1e12, maxHitpoints: 1e12 }), hrid: '/monsters/' + k })) }); };
  T.ghit = (slot, d, m = 0, use = '') => { if (use) T.send({ type: 'guild_battle_updated', tier: GB.tier, pMap: { [slot]: { abilityHrid: '/abilities/' + use, isAutoAtk: false } }, mMap: {} }); GB.hp[m] -= d; if (d && GB.dmg[m] % 4 === 0) GB.crit[m] = GB.dmg[m] + 1; T.send({ type: 'guild_battle_updated', tier: GB.tier, pMap: slot < 0 ? {} : { [slot]: { atkCounter: ++GB.atk[slot], isAutoAtk: true } }, mMap: { [m]: { cHP: GB.hp[m], dmgCounter: ++GB.dmg[m], critCounter: GB.crit[m] } } }); };
  T.gsecond = (s) => { for (let i = s % 2; i < GB.n; i += 2) T.ghit(i, (s + i) % 9 === 4 ? 0 : Math.round(2 * (9200 / (1 + (i * 7 % GB.n) * 9 / GB.n)) * (1 + 0.2 * Math.sin(s / 9 + i))), (s + i) % 5 ? 0 : 1, ['', 'rain_of_arrows', 'toxic_pollen', 'entangle'][(s + i) % 4]); if (s % 6 === 0) T.ghit(-1, 9000); };
  T.gplay = (secs) => { for (let s = 1; s <= secs; s++) { T.off += 1000; T.gsecond(s); } };
  T.root = () => document.getElementById('mwics-damage-panel')?.shadowRoot || null;
  T.q = (s) => T.root()?.querySelector(s); T.qa = (s) => [...(T.root()?.querySelectorAll(s) || [])];
  T.lists = () => T.qa('.info > div:not(.view, .src)'); // by ability, by enemy, teammates; not the switch above them, nor "Where it comes from"
  T.box = (s) => { const r = T.q(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; };
  T.rows = () => T.qa('.row:not(.h)').map((r) => ({ name: r.children[0].textContent, w: [...r.querySelectorAll('.bar i')].reduce((a, i) => a + parseFloat(i.style.width), 0), parts: [...r.querySelectorAll('.bar i')].map((i) => ({ w: parseFloat(i.style.width), color: i.style.backgroundColor, avg: getComputedStyle(i).backgroundImage !== 'none' })), gave: r.children[4].textContent, color: r.querySelector('i').style.backgroundColor, rate: r.children[2].textContent, share: r.children[3].textContent, tip: r.title }));
  T.shown = (s) => { const e = T.q(s); return !!e && e.getClientRects().length > 0; };
  T.cut = () => T.qa('.hd,.hd>*,.row,.ft,.row>*:not(.nm),.ft>*,.dr>.r').filter((e) => e.scrollWidth > e.clientWidth + 1 && e.getClientRects().length).map((e) => e.className + ':' + e.textContent);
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
    const open = async (store = {}, lang, src = SRC) => {
        await page.send('Page.navigate', { url: 'https://www.milkywayidle.com/game?' + ++loads });
        for (let i = 0; ; i++) { if (await run(`return document.readyState === 'complete' && location.search === '?${loads}'`)) break; if (i > 100) throw new Error('the stand-in page did not load'); await new Promise((r) => setTimeout(r, 50)); }
        await run(`localStorage.clear(); ${lang ? `localStorage.setItem('i18nextLng', '${lang}');` : ''} ${HARNESS.replace('STORE', JSON.stringify(store)).replace('abilityDetailMap: ABILITIES', 'abilityDetailMap: ' + JSON.stringify(ABILITIES))}; T.boot(${JSON.stringify(src)}); T.init();`);
    };
    const mouse = (type, x, y) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const clickAt = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
    const click = async (sel) => { const b = await run(`return T.box(${JSON.stringify(sel)})`); await clickAt(b.cx, b.cy); };
    const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const s = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(s.data, 'base64')); };
    const test = async (name, fn) => { if (ONLY && !name.includes(ONLY)) return; await fn(); n++; console.log('ok - ' + name); };
    const PER = '[9400, 8300, 7600, 4100, 2700]';
    const FOLD = '.fold', FIGHT = '.seg button:nth-child(1)', SESSION = '.seg button:nth-child(2)', NEW = '.ft button', DEALT = '.mode button:nth-child(1)', CREDITED = '.mode button:nth-child(2)';
    let kept = null; // the store after Credited was picked

    await test('nothing shows before a fight; then one bar per player, the longest first, at the top right, and the game page is not changed', async () => {
        await size(1600, 900); await open();
        const r = await run(`const before = document.getElementById('game').outerHTML; await T.wait(700); const early = !!T.root(); T.play(1, ${PER}); T.hit(1, 9); await T.wait(650);
            return { early, same: before === document.getElementById('game').outerHTML, rows: T.rows(), box: T.box('.panel'), z: getComputedStyle(document.getElementById('mwics-damage-panel')).zIndex, kids: document.body.children.length, cut: T.cut(), errors: T.errors, sum: T.q('.hd').textContent }`);
        assert.equal(r.early, false); assert.equal(r.same, true); assert.equal(r.kids, 2); assert.equal(r.z, '1200'); assert.deepEqual(r.errors, []); assert.deepEqual(r.cut, []);
        assert.deepEqual(r.rows.map((x) => x.name), ['Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda']);
        assert.ok(Math.abs(r.rows[0].w - 100) < 0.05, 'the pieces fill the bar: ' + r.rows[0].w); assert.ok(Math.abs(r.rows[4].w - 2700 / 9400 * 100) < 0.1, 'a bar is as long as its damage');
        assert.equal(new Set(r.rows.map((x) => x.color)).size, 5); assert.equal(r.rows[0].color, 'rgb(91, 157, 240)');
        assert.equal(r.rows[0].rate, '9.4\u202fk', '9400 a second over the fight'); assert.equal(r.rows[0].share, '29.3\u202f%'); assert.match(r.rows[0].tip, /^Kestrel\. Damage dealt: 169\u202f200\nOwn: 1[0-9]{2}\u202f[0-9]{3}\nAdded by Tomo: [0-9]+\u202f[0-9]{3}\nAdded by Oda: ≈\u202f[0-9]+\u202f[0-9]{3}\nClick for the details$/);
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

    await test('the first minutes of a session: a point each 3 s, also where the first blows are three times the usual ones', async () => {
        const store = await run('return T.store'); await size(1600, 900, 1.5);
        for (const [burst, name] of [[1, 'session-first-minutes.png'], [3, 'session-first-minutes-burst.png']]) {
            await open({});
            await run(`T.fight(); for (let s = 0; s < 15; s++) { T.off += 1000; ${PER}.forEach((d, i) => T.hit(i, Math.round(d * (s < 3 ? ${burst} : 1) * (1 + 0.1 * Math.sin(s * 1.7 + i))), s % 4)); } T.off += 3000; T.show(5, ${PER}); T.fight(); T.off += 1000; T.hit(0, 9000); await T.wait(650);`);
            await click(SESSION); await run('await T.wait(50)');
            const r = await run(`return { points: T.qa('polyline').map((p) => p.getAttribute('points').split(' ').length - 2), tip: T.q('.sh').title, ft: T.q('.ft span').textContent, cut: T.cut(), errors: T.errors }`);
            assert.deepEqual(r.points, Array(5).fill(36), '6 fights of 18 s, 6 points each; the second of the one under way is in the last point'); assert.match(r.tip, /at least 3\u202fs$/); assert.match(r.ft, /7 fights/); assert.deepEqual([r.cut, r.errors], [[], []]);
            await shot(name);
        }
        await size(1600, 900); await open(store);
    });

    await test('the lines: one per player in its colour, their names at the ends without touching, marks on both scales; a click puts the details in their place', async () => {
        const store = await run('return T.store'); await open({}); await size(1600, 900, 1.5);
        await run(`T.show(140, ${PER}); T.fight(); for (let s = 0; s < 14; s++) { T.off += 1000; ${PER}.forEach((d, i) => T.hit(i, d + s * 90 * (i - 2), s % 4)); } await T.wait(650);`);
        const lines = () => run(`return { on: T.shown('.chart'), info: T.shown('.info'), colors: T.qa('polyline').map((p) => p.getAttribute('stroke')), names: T.qa('.chart .nm').map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, y: r.y, b: r.bottom, r: r.right }; }), marks: T.qa('.chart text').map((e) => e.textContent), box: T.box('.chart'), cut: T.cut(), ends: T.qa('polyline').map((p) => p.getAttribute('points').split(' ').length), tip: T.q('.sh').title }`);
        let r = await lines();
        const tidy = (l) => { assert.equal(l.on, true); assert.equal(l.info, false); assert.deepEqual(l.cut, []); assert.deepEqual(l.colors, ['#5b9df0', '#e0a63a', '#45b89a', '#e27ba6', '#a583e8']); assert.deepEqual(l.names.map((x) => x.t).sort(), ['Brisa', 'Kestrel', 'Oda', 'Tomo', 'Wren']); l.names.forEach((x, i) => assert.ok(x.y >= l.box.y - 1 && x.b <= l.box.bottom && (!i || x.y >= l.names[i - 1].b - 0.5), JSON.stringify(l.names))); };
        tidy(r); assert.deepEqual(r.marks, ['0', '5\u202fk', '0\u202fs', '5\u202fs', '10\u202fs']); assert.match(r.tip, /at least 3\u202fs$/);
        await shot('part3-desktop-fight.png');
        await click(SESSION); await run('await T.wait(50)'); r = await lines(); tidy(r);
        assert.deepEqual(r.marks, ['0', '5\u202fk', '10\u202fk', '0\u202fmin', '10\u202fmin', '20\u202fmin', '30\u202fmin', '40\u202fmin']); assert.ok(r.ends[0] > 25 && r.ends[0] <= 62, r.ends[0] + ' points');
        assert.deepEqual(r.names.slice().sort((a, b) => a.y - b.y).map((x) => x.t), (await run('return T.rows()')).map((x) => x.name), "session: the names at the lines' ends come in the bars' order");
        await shot('part3-desktop-session.png');
        if (SHOTS) fs.copyFileSync(path.join(SHOTS, 'part3-desktop-session.png'), path.join(SHOTS, 'session-average.png'));
        const row = (i) => `.row:not(.h):nth-child(${i + 2})`;
        // Credited: the bars, the key and the lines follow; a giver's details say what their abilities added to teammates
        const dealtRows = await run('return T.rows()'); await click(CREDITED); await run('await T.wait(50)'); r = await lines(); tidy(r);
        const cr = await run(`return { rows: T.rows(), key: T.q('.key').textContent, on: T.qa('.mode button').map((b) => b.classList.contains('on')), mode: JSON.parse(T.store.mwicsDamagePanel).mode, store: T.store, head: T.cut() }`);
        assert.deepEqual(cr.on, [false, true]); assert.equal(cr.mode, 'credited'); assert.match(cr.key, /Credited: other colours/); assert.deepEqual(cr.head, []); kept = cr.store;
        assert.deepEqual(r.names.slice().sort((a, b) => a.y - b.y).map((x) => x.t), cr.rows.map((x) => x.name), "credited: the names at the lines' ends come in the bars' order");
        assert.notDeepEqual(cr.rows.map((x) => x.rate), dealtRows.map((x) => x.rate), 'the rates follow the view');
        await shot('credited.png');
        const giver = cr.rows.findIndex((x) => x.name === 'Brisa'); await click(row(giver)); await run('await T.wait(50)');
        const cd = await run(`return { heads: T.lists().filter((s) => !s.hidden).map((s) => s.querySelector('b').textContent), lists: T.lists().map((s) => [...s.querySelectorAll('.dr')].map((d) => [...d.children].map((c) => c.textContent))), cut: T.cut() }`);
        assert.deepEqual(cd.heads, ['Brisa: by ability, damage a second', 'By enemy', 'Added to teammates']); assert.deepEqual(cd.cut, []);
        // Only the estimated part of an ability is striped and marked ≈; its exact part is solid and plain.
        const marks = await run(`const on = (i) => !i.hidden && parseFloat(i.style.width) > 0; return [...T.lists()[0].querySelectorAll('.dr')].map((d) => { const [a, b] = d.querySelectorAll('.bar i'); return [d.children[0].textContent, d.children[2].textContent, on(a) && getComputedStyle(a).backgroundImage === 'none', on(b) && getComputedStyle(b).backgroundImage !== 'none'] })`);
        for (const [name, text, solid, striped] of marks) assert.deepEqual([text.includes('≈'), / \+ ≈/.test(text)], [striped, solid && striped], 'the figure says what the bar shows: ' + JSON.stringify([name, text, solid, striped]));
        assert.ok(marks.some((x) => x[0] === 'Mystic Aura' && !x[1].includes('≈') && x[2] && !x[3]), 'an aura with only what it added, exact, stays plain: ' + JSON.stringify(marks));
        // An ability's own hits are the hit less the teammates' parts, solid and plain like the own part of a player's bar, also where a teammate's part was an average
        assert.ok(['Entangle', 'Auto attack', 'Toxic Pollen'].every((n) => marks.some((x) => x[0] === n && x[2] && !x[3] && !x[1].includes('≈'))), 'own hits are exact: ' + JSON.stringify(marks));
        // Every figure fits on one line
        assert.deepEqual(await run(`return T.qa('.dr > .r').filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.offsetHeight > 24)).map((e) => e.textContent)`), [], 'no figure wraps or is cut');
        // By enemy is folded until opened, and stays as it was left
        let fo;
        const foes = () => run(`const s = T.lists()[1]; return { open: s.querySelector('.tg').getAttribute('aria-expanded'), shown: [...s.querySelectorAll('.dr')].filter((d) => d.offsetParent).length, pref: JSON.parse(T.store.mwicsDamagePanel).foes }`);
        fo = await foes(); assert.deepEqual([fo.open, fo.shown, fo.pref], ['false', 0, undefined], 'By enemy starts folded');
        await click('.tg'); fo = await foes(); assert.equal(fo.open, 'true'); assert.ok(fo.shown > 0); assert.equal(fo.pref, true);
        await click('.tg'); fo = await foes(); assert.deepEqual([fo.open, fo.shown, fo.pref], ['false', 0, false]);
        assert.ok(cd.lists[0].some((x) => x[0] === 'Toxic Pollen'), 'Toxic Pollen is in its caster\'s abilities: ' + JSON.stringify(cd.lists[0])); assert.ok(cd.lists[2].every((x) => x[0] !== 'Brisa'), JSON.stringify(cd.lists[2]));
        await shot('credited-details.png');
        await size(620, 900, 1.5); await run('await T.wait(50)'); assert.deepEqual(await run('return T.cut()'), [], 'narrow: no figure cut'); await shot('credited-details-narrow.png'); await size(1600, 900); await run('await T.wait(50)'); await click(row(giver)); await run('await T.wait(50)');
        const ks = cr.rows.findIndex((x) => x.name === 'Kestrel'); await click(row(ks)); await run('await T.wait(50)');
        const kd = await run(`return T.lists().map((s) => [...s.querySelectorAll('.dr')].map((d) => [...d.children].map((c) => c.textContent)))`);
        assert.ok(kd[0].some((x) => x[0] === 'Critical Aura' && / \+ ≈\u202f/.test(x[2])) && kd[2].some((x) => x[1] === 'Critical Aura' && / \+ ≈\u202f/.test(x[2])), 'an exact and an average part show both: ' + JSON.stringify(kd));
        for (const [w, name] of [[1600, 'credited-details-both.png'], [620, 'credited-details-both-narrow.png']]) { await size(w, 900, 1.5); await run('await T.wait(50)'); assert.deepEqual(await run('return T.cut()'), [], w + ': `exact + ≈ avg` fits on one line'); await shot(name); }
        await size(1600, 900); await run('await T.wait(50)');
        await click(row(ks)); await click(DEALT); await run('await T.wait(50)');
        assert.deepEqual((await run('return T.rows()')).map((x) => x.rate), dealtRows.map((x) => x.rate), 'Dealt: as before');
        const info = () => run(`return { lines: T.shown('.chart'), on: T.shown('.info'), heads: T.lists().filter((s) => !s.hidden).map((s) => s.querySelector('b').textContent), lists: T.lists().map((s) => [...s.querySelectorAll('.dr')].map((d) => [...d.children].map((c) => c.textContent))), hits: T.q('.info .sh').textContent, tips: T.qa('.dr').map((d) => d.title), sel: T.qa('.sel').map((e) => e.children[0].textContent), rate: T.rows()[0].rate, cut: T.cut(), wide: T.q('.bd').scrollWidth > T.q('.bd').clientWidth }`);
        await click(row(0)); let d = await info();
        assert.equal(d.lines, false); assert.equal(d.on, true); assert.deepEqual(d.sel, ['Kestrel']); assert.deepEqual(d.cut, []); assert.equal(d.wide, false);
        assert.deepEqual(d.heads, ['Kestrel: by ability, damage a second', 'By enemy', 'Added by teammates']);
        assert.deepEqual(d.lists[0].map((x) => x[0]).sort(), ['Auto attack', 'Penetrating Shot', 'Rain Of Arrows']); assert.deepEqual(d.lists[1].map((x) => x[0]).sort(), ['Ash Hound', 'Cave Lurker', 'Stone Warden']);
        assert.ok(d.lists[2].some((x) => x[0] === 'Tomo' && x[1] === 'Fierce Aura' && !x[2].includes('≈')) && d.lists[2].some((x) => x[0] === 'Oda' && x[1] === 'Speed Aura' && x[2].startsWith('≈')) && d.lists[2].some((x) => x[0] === 'Brisa' && x[1] === 'Toxic Pollen'), JSON.stringify(d.lists[2]));
        const part = (l) => l.reduce((a, x) => a + parseFloat(x[3]), 0); assert.ok(Math.abs(part(d.lists[0]) - 100) < 0.16 && Math.abs(part(d.lists[1]) - 100) < 0.16, 'the shares add up to the bar');
        assert.match(d.hits, /Back to the lines.*Hit rate [89][0-9]\.[0-9]\u202f%.*Crit rate 3[0-9]\.[0-9]\u202f%/); assert.match(d.tips[0], /Damage dealt: [0-9\u202f]+\nHit rate /);
        await shot('part3-desktop-player.png');
        await click(row(1)); d = await info(); assert.deepEqual(d.sel, ['Tomo']); assert.deepEqual(d.lists[0].map((x) => x[0]), ['Auto attack'], 'the details follow the player');
        await click(row(1)); d = await info(); assert.equal(d.lines, true); assert.equal(d.on, false); assert.deepEqual(d.sel, []);
        await run(`T.q('${row(2)}').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))`); assert.deepEqual((await info()).sel, ['Brisa'], 'by key too');
        await click('.info .sh button'); assert.equal((await info()).lines, true, 'Back to the lines');
        await size(620, 900, 1.5); await run('await T.wait(50)'); await click(row(0)); await run('await T.wait(50)'); d = await info(); assert.deepEqual(d.cut, []); assert.equal(d.wide, false); await shot('part3-narrow-player.png');
        await click(row(0)); await run('await T.wait(50)'); tidy(await lines()); await shot('part3-narrow.png');
        await size(360, 640); await run('T.off += 1000; T.hit(0, 5); await T.wait(650)'); tidy(await lines()); await size(1600, 900);
        assert.deepEqual(await run('return T.errors'), []);
        // who helped whom, opened from the panel, in the same place
        await run("T.play(1, " + PER + ")"); await size(1600, 900, 1.5); await run('T.off += 1000; T.hit(0, 5); await T.wait(650)');
        const HELP = '.sh button:last-child', table = () => run(`const c = T.qa('.tb > *'); return { on: T.shown('.tb'), lines: T.shown('.chart'), info: T.shown('.info'), cols: getComputedStyle(T.q('.tb')).gridTemplateColumns.split(' ').length, cells: c.map((e) => e.textContent), tips: c.map((e) => e.title), over: c.filter((e) => e.scrollWidth > e.clientWidth + 1 && !e.classList.contains('nm')).map((e) => e.textContent), cut: T.cut(), rows: T.rows() }`);
        await click(HELP); let t = await table();
        assert.deepEqual([t.on, t.lines, t.info], [true, false, false]); assert.equal(t.cols, 7); assert.equal(t.cells.length, 7 * 7); assert.deepEqual(t.over, []); assert.deepEqual(t.cut, []);
        assert.deepEqual(t.cells.slice(0, 7), ['From ↓ to →', 'Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda', 'gave']); assert.deepEqual(t.rows.map((r) => r.gave), [1, 2, 3, 4, 5].map((i) => t.cells[7 * i + 6]), 'the same "gave" as beside the bars');
        assert.equal(t.cells[7 * 4 + 6], '0'); assert.match(t.cells[7 * 5 + 1], /^≈\u202f\+/); assert.match(t.cells[7 * 2 + 1], /^\+[0-9]/); assert.match(t.tips[7 * 2 + 1], /^Tomo → Kestrel: [0-9\u202f]+$/); assert.deepEqual(t.cells.slice(43, 48), t.rows.map((r) => r.rate));
        await shot('part4-desktop-table.png');
        await size(620, 900, 1.5); await run('await T.wait(50)'); t = await table(); assert.deepEqual(t.over, []); assert.deepEqual(t.cut, []); await shot('part4-narrow-table.png');
        await size(360, 640); await run('await T.wait(50)'); t = await table(); assert.deepEqual(t.over, [], 'on a phone'); await size(1600, 900); await run('await T.wait(50)'); // the click below waits for the layout of the new size
        await click(row(0)); t = await table(); assert.deepEqual([t.on, t.info], [false, true], 'a player over the table'); await click('.info .sh button'); t = await table(); assert.deepEqual([t.on, t.lines], [false, true]);
        await click(HELP); await click('.help .sh button'); t = await table(); assert.deepEqual([t.on, t.lines], [false, true], 'and back');
        await click(HELP); await run("T.off += 3000; T.fight(['Kestrel']); T.off += 4000; T.hit(0, 500); await T.wait(650)"); t = await table(); assert.deepEqual([t.on, t.lines], [false, true], 'alone: nobody to help'); assert.equal(await run("return T.shown('" + HELP + "')"), false);
        // a buff whose caster is not known, and a player who leaves while their details show
        await open({}); await run(`T.MORE[3] = ['speed_aura']; T.play(1, ${PER}); T.fight(); T.off += 4000; T.hit(0, 500); await T.wait(650)`); await click(row(0)); d = await info();
        assert.deepEqual(d.lists[2].map((x) => [x[0], x[1], x[2][0]]), [['Tomo', 'Fierce Aura', d.lists[2][0][2][0]], ['Origin not known', 'Speed Aura', '≈']]);
        await run("T.off += 3000; T.fight(['Kestrel', 'Tomo']); T.off += 4000; T.hit(1, 500); await T.wait(650)"); await click(row(0)); assert.deepEqual((await info()).sel, ['Tomo']);
        await run("T.off += 3000; T.fight(['Kestrel']); T.off += 4000; T.hit(0, 500); await T.wait(650)"); d = await info(); assert.equal(d.lines, true); assert.deepEqual(d.sel, []); assert.deepEqual(await run('return T.errors'), []);
        await open(store); await run(`T.off = 2.6e6; T.play(1, ${PER}, 4000); await T.wait(650)`);
    });

    await test('a column title orders the rows, a second click goes back to damage; "Not attributed" stays last', async () => {
        await click('.row.h button'); assert.deepEqual(await run('return T.rows().map((x) => x.name)'), ['Brisa', 'Kestrel', 'Oda', 'Tomo', 'Wren', 'Not attributed']);
        await click('.row.h button'); assert.deepEqual(await run('return T.rows().map((x) => x.name)'), ['Kestrel', 'Tomo', 'Brisa', 'Wren', 'Oda', 'Not attributed']);
    });

    await test('the Dealt / Credited switch is remembered over a reload', async () => {
        await open(kept); await run(`T.play(1, ${PER}); await T.wait(650)`);
        assert.deepEqual(await run(`return T.qa('.mode button').map((b) => b.classList.contains('on'))`), [false, true]);
        await click(DEALT); assert.equal(await run('return JSON.parse(T.store.mwicsDamagePanel).mode'), 'dealt');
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

    await test('fights the page read late, eight minutes in two seconds: their own length and chart, and one line that says so, in each language', async () => {
        // Every player attacks each 1.5 s of the game's time, and the buffs carry that time (T.sent); the page reads on time, stands still in the fourth fight, and then reads 200 times as fast.
        const play = `T.every = 1.5e9; const base = T.off, zero = Date.now(), from = 173000, read = (g) => (g < from ? g : Math.max(g, from + 480000 + (g - from) / 200)); let game = 0; T.sent = () => zero + game;
            const fight = (n) => { T.off = base + read(game); T.fight(); for (let s = 0; s < n; s++) { game += 1500; T.off = base + read(game); ${PER}.forEach((d, i) => T.hit(i, Math.round(d * 1.5 * (1 + 0.16 * Math.sin(s / 5 + i))))); } game += 3000; };`;
        const seen = `return { line: T.shown('.late') ? T.q('.late').textContent : null, time: T.q('.ft span').textContent, cut: T.cut() }`;
        for (const [lang, one, many] of [['en', 'Read late', 'Fights read late: 7'], ['pt', 'Lida com atraso', 'Lutas lidas com atraso: 7'], ['zh', '读取延迟', '读取延迟的战斗：7']]) {
            await size(1600, 900, 1.5); await open({}, lang); await run(play + 'for (let f = 0; f < 2; f++) fight(32); fight(1); await T.wait(650)');
            let r = await run(seen); assert.equal(r.line, null, 'on time: no line'); assert.equal(r.time, '51\u202fs');
            await open({}, lang); await run(play + 'for (let f = 0; f < 9; f++) fight(32); fight(1); await T.wait(650)');
            r = await run(seen); assert.ok(r.line.startsWith(one), r.line); assert.equal(r.time, '51\u202fs'); assert.deepEqual(r.cut, []); if (lang === 'en') await shot('late-fight.png');
            await click(SESSION); await run('await T.wait(50)'); r = await run(seen); assert.ok(r.line.startsWith(many), r.line); assert.deepEqual(r.cut, []); if (lang === 'en') await shot('late-session.png');
            await size(420, 800, 2); await run('await T.wait(1200)'); r = await run(seen); assert.deepEqual(r.cut, []); await shot('late-session-420-' + lang + '.png');
        }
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

    await test('a window up to 500 px wide: the switches on a second line, whole in each language; folded, one line', async () => {
        const heads = `const y = (q) => Math.round(T.box(q).cy); return { lines: [y('.hd .seg') > y('.hd b'), y('.hd .seg') === y('.hd .mode'), y('.fold') === y('.hd b')], cut: T.cut(), page: document.documentElement.scrollWidth }`;
        for (const lang of ['en', 'pt', 'zh']) {
            await size(420, 800, 2); await open({}, lang); await run(`T.play(1, ${PER}, 900); T.fight(); for (let s = 0; s < 6; s++) { T.off += 1000; ${PER}.forEach((d, i) => T.hit(i, d)); } await T.wait(650)`);
            for (const w of [360, 420, 500]) { await size(w, 800, 2); await run('await T.wait(50)'); assert.deepEqual(await run(heads), { lines: [true, true, true], cut: [], page: w }, lang + ' ' + w); }
            await size(501, 800, 2); await run('await T.wait(50)'); assert.deepEqual(await run(heads), { lines: [false, true, true], cut: [], page: 501 }, lang + ' 501');
            await size(420, 800, 2); await run('await T.wait(50)'); await shot('header-420-' + lang + '.png');
            // the check itself: with the switches on the title's line, as before 0.17.2, they are found cut
            assert.ok((await run(`const s = document.createElement('style'); s.textContent = '.panel:not(.folded) .hd{flex-wrap:nowrap}.panel:not(.folded) .hd::after{content:none}.hd .seg{flex:0 1 auto}'; T.q('.hd').getRootNode().append(s); const c = T.cut(); s.remove(); return c`)).some((c) => c.startsWith('seg')), lang + ': the check finds a cut switch');
        }
        await click('.fold'); await run('await T.wait(50)'); assert.deepEqual(await run(`return [Math.round(T.box('.hd').h), T.shown('.hd .seg'), T.cut()]`), [40, false, []]);
    });

    await test('after the fights have ended, a change of the width draws the chart again for it', async () => {
        const widths = async (src) => {
            await size(860, 800); await open({}, 'en', src); await run(`T.play(1, ${PER}, 900); T.fight(); for (let s = 0; s < 6; s++) { T.off += 1000; ${PER}.forEach((d, i) => T.hit(i, d)); } T.off += 60000; await T.wait(1200)`);
            await size(420, 800); return run(`await T.wait(1200); const s = T.q('svg[viewBox]'); return [Number(s.getAttribute('viewBox').split(' ')[2]), Math.max(220, s.parentNode.clientWidth)]`);
        };
        const [drawn, wide] = await widths(); assert.equal(drawn, wide); await shot('resized-420.png');
        // the check itself: a script that only moves the box, as before 0.17.2, leaves the chart of the wide window
        const bad = SRC.replace('layout(); schedule(); }', 'layout(); }'); assert.notEqual(bad, SRC); const [old, now] = await widths(bad); assert.ok(old > now + 20, old + " for " + now);
        await size(1600, 900);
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
            await click('.row:not(.h)'); await run('await T.wait(50)'); assert.deepEqual(await run('return T.cut()'), [], lang + ' details'); await click('.info .sh button'); await click('.sh button:last-child'); await run('await T.wait(50)'); assert.equal(await run(`return T.shown('.tb')`), true); assert.deepEqual(await run(`return T.cut().concat(T.qa('.tb > *:not(.nm)').filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))`), [], lang + ' table'); await click('.row:not(.h)'); if (SHOTS) { await size(1600, 900, 1.5); await shot('part3-desktop-' + lang + '-player.png'); await size(1600, 900); } await click('.row:not(.h)');
            if (SHOTS) { await size(1600, 900, 1.5); await shot('part2-desktop-' + lang + '.png'); await size(1600, 900); }
        }
    });

    await test('at most two redraws a second, whatever the hits', async () => {
        await open(); const r = await run(`T.live = true; T.fight(); await T.wait(600); T.draws.length = 0; const end = performance.now() + 3000; let i = 0; while (performance.now() < end) { for (let k = 0; k < 20; k++) T.hit(i++ % 5, 7); await T.wait(5); } return { i, draws: T.draws.map((d) => d.at) }`);
        assert.ok(r.i > 2000, 'hits: ' + r.i); assert.ok(r.draws.length >= 4 && r.draws.length <= 7, 'redraws in 3 s: ' + r.draws.length);
        r.draws.slice(1).forEach((t, i) => assert.ok(t - r.draws[i] >= 490, 'only ' + (t - r.draws[i]) + ' ms apart'));
    });

    const COMBAT = '.kind button:nth-child(1)', TRIAL = '.kind button:nth-child(2)', THREE = '[9400, 8300, 7600]', TRIO = "['Kestrel', 'Tomo', 'Brisa']";
    // A normal fight of three with a Trial's seconds between its own, or without (trial = 0).
    const beside = (trial) => `const both = (f, secs) => { T.fight(${TRIO}); for (let s = 1; s <= secs; s++) { T.off += 1000; ${THREE}.forEach((d, i) => T.hit(i, Math.round(d * (1 + 0.2 * Math.sin(s + i))), s % 4)); ${trial ? 'T.gsecond(f * 15 + s);' : ''} } }; ${trial ? `T.guild(3, ${trial});` : ''} for (let f = 0; f < 6; f++) { if (${trial ? 'f === 2' : 'false'}) T.guild(4, ${trial}); both(f, 15); T.off += 3000; } both(6, 6); await T.wait(650);`;

    await test('Trial: no switch before one is seen; beside a normal fight its figures are apart, and the normal ones are the same', async () => {
        const look = `return { rows: T.rows(), span: T.q('.ft span').textContent, sum: T.q('.hd .mu').parentNode.textContent, chart: T.q('.chart').innerHTML, key: T.shown('.key'), kind: T.shown('.kind'), saved: T.store['mwicsDamageSession.1'] }`;
        await size(1600, 900, 1.5); await open(); await run(beside(0)); const a = await run(look); await click(SESSION); const as = await run(look); assert.equal(a.kind, false);
        await open(); await run(beside(20)); const b = await run(look); assert.equal(b.kind, true); await shot('combat-beside-trial.png'); assert.deepEqual(await run('return T.cut()'), []); await click(SESSION); const bs = await run(look);
        for (const [x, y] of [[a, b], [as, bs]]) { delete x.kind; delete y.kind; assert.ok(x.rows.length === 3); assert.deepEqual(y, x); }
        await click(FIGHT); await click(TRIAL); await run('await T.wait(50)');
        const t = await run(look); assert.equal(t.rows.length, 12, 'the first ten, your own and "Not attributed"'); assert.ok(t.rows.some((r) => /^\d+\. Kestrel$/.test(r.name))); assert.equal(t.key, false); assert.match(t.sum, /^Trial /);
        assert.deepEqual(await run('return T.cut()'), []); await shot('trial-20.png');
        assert.equal(await run(`return T.qa('.seg button.on').filter((e) => e.getClientRects().length).map((e) => e.textContent).join()`), 'This tier,Trial');
        await click(SESSION); await run('await T.wait(50)'); assert.match(await run(`return T.q('.ft span').textContent`), /, 2 tiers$/); assert.equal(await run(`return T.shown('.ft button')`), false, 'no "New session"'); await shot('trial-20-whole.png');
        await click('.row.pick:nth-child(3)'); await run('await T.wait(50)'); assert.deepEqual(await run('return T.cut()'), []); assert.equal(await run(`return T.shown('.info') && !T.shown('.view') && T.lists()[2].hidden`), true); await shot('trial-20-details.png');
        await click(COMBAT); await run('await T.wait(50)'); assert.deepEqual((await run(look)).rows, b.rows, 'back to the normal fight, which kept its own span'); assert.deepEqual(await run('return T.errors'), []);
    });

    await test('Trial: 40 players, one scroll direction, your own row always seen; all of them on a click', async () => {
        const me = `(() => { const r = T.q('.row.me').getBoundingClientRect(), b = T.q('.bd').getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1; })()`;
        await size(1600, 900, 1.5); await open(); await run(beside(40)); await click(TRIAL); await run('await T.wait(50)');
        assert.equal(await run('return T.rows().length'), 12); assert.equal(await run(`return T.q('.more').textContent`), 'Show all 40 players'); assert.deepEqual(await run('return T.cut()'), []); await shot('trial-40.png');
        assert.equal(await run(`return T.qa('.chart .nm').length`), 5, 'names of the coloured lines only'); assert.equal(await run(`return T.qa('.chart polyline').length`), 40);
        await click('.more'); await run('await T.wait(50)'); assert.equal(await run('return T.rows().length'), 41);
        for (const at of [0, 300, 99999]) { await run(`T.q('.bd').scrollTop = ${at}; await T.wait(30)`); if (at < 99999) assert.equal(await run('return ' + me), true, 'own row at ' + at); }
        assert.deepEqual(await run(`const b = T.q('.bd'); return [b.scrollHeight > b.clientHeight, b.scrollWidth > b.clientWidth, T.cut()]`), [true, false, []]);
        await run(`T.q('.bd').scrollTop = 0`); await shot('trial-40-all.png'); await run(`T.q('.more').scrollIntoView()`); await click('.more'); await run('await T.wait(50)'); assert.equal(await run('return T.rows().length'), 12);
    });

    await test('Trial: with no normal fight the panel shows the switch, and after the end the figures stay still', async () => {
        await size(1600, 900, 1.5); await open(); await run(`T.guild(1, 20); T.gplay(20); await T.wait(650)`);
        assert.equal(await run(`return T.shown('.wait') && T.shown('.kind')`), true, 'Combat shows until the click'); await click(TRIAL); await run(`T.send({ type: 'end_guild_battle' }); await T.wait(650)`);
        const a = await run(`return [T.rows().map((r) => r.rate), T.q('.ft span').textContent]`); await run('T.off += 60000; T.draws.length = 0; await T.wait(1300)'); assert.equal(await run('return T.draws.length'), 0, 'no redraws'); assert.deepEqual(await run(`T.gplay(5); await T.wait(650); return [T.rows().map((r) => r.rate), T.q('.ft span').textContent]`), a);
        await click('.fold'); await run('await T.wait(50)'); assert.deepEqual(await run(`return [Math.round(T.box('.hd').h), T.shown('.hd .seg'), T.cut()]`), [40, false, []]);
    });

    await test('Trial: every text fits in each language, in a narrow window too', async () => {
        for (const lang of ['en', 'pt', 'zh']) for (const w of [1600, 420, 360]) {
            await size(w, 900, 1.5); await open({}, lang); await run(beside(20)); assert.deepEqual(await run('return T.cut()'), [], lang + ' ' + w + ' combat'); await click(TRIAL); await click(SESSION); await run('await T.wait(50)');
            assert.deepEqual(await run('return T.cut()'), [], lang + ' ' + w); assert.equal(await run('return document.documentElement.scrollWidth'), w); if (w !== 360) await shot('trial-' + lang + '-' + w + '.png');
        }
        await size(1600, 900);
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
            const lines = T.draws.map((x) => x.took); T.draws.length = 0; T.q('.row.pick').click();
            for (let r = 0; r < 300; r++) { T.off += 600; if (r % 40 === 0) T.fight(); for (let i = 0; i < 5; i++) T.hit(i, 1000 + (r * 7919 * (i + 1)) % 5000, r % 4, T.MORE[i][r % 2]); await T.wait(5); }
            return { off, more, draws: lines, info: T.draws.map((x) => x.took), errors: T.errors };`);
        assert.deepEqual(d.errors, []); assert.ok(d.draws.length >= 300);
        console.log('recorder alone, µs per hit: ' + stat(d.off)); console.log('added by the panel, µs per hit: ' + stat(d.more)); console.log('one redraw with the lines, ms: ' + stat(d.draws)); console.log('one redraw with the details, ms: ' + stat(d.info));
    }
    console.log(n + ' tests passed');
} catch (e) { console.error(e); code = 1; } finally { await chrome.close(); await new Promise((r) => setTimeout(r, 500)); try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* Chrome may hold it a moment longer */ } }
process.exit(code);
