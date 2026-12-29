// Test: the live link between the game page and the Talisman planner window, in our own headless Chrome: the MWI Combat Tracker as it ships on a stand-in for the game page
// and on the built page (dist/), each in a tab of its own. The game's messages are played in one and the answer is read in the other, both ways: a waiting roll, one used, one
// not; the Coin; a second character; the window closed, the game page closed. --hidden <minutes>: the planner's tab stays hidden that long first (Chrome slows its timers down
// after five), and the time from the game's message to the answer back on the game page is measured, over several rolls.
// The script storage that joins the tabs is a stand-in too (this process passes each change on), so a script manager's own delivery is not part of what is measured.
// Invented players, prices and line values only. Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/talisman-live-page.mjs [--shots <dir>] [--hidden <minutes>]   Exit code 0 on pass, 1 on fail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, serveDist } from '../page-link.mjs';
import { exportKey } from '../../src/whatif/panel.mjs';
import { encodeGroup, KEPT_GROUP_KEY } from '../../src/savedGroup.mjs';
import { MARKETPLACE_URLS } from '../../src/marketplace.mjs';
import { playerKey } from '../../src/talisman/model.mjs';
import { HELD, T, WITH, WITHOUT, exported, market, measured, scenario } from './synthetic/talisman-window.mjs';

const option = (name) => { const at = process.argv.indexOf('--' + name); return at > 0 ? process.argv[at + 1] : null; }, shots = option('shots'), hidden = Number(option('hidden')) || 0;
const SRC = fs.readFileSync(new URL('../../userscript/mwics-exporter.user.js', import.meta.url), 'utf8');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), list = JSON.stringify;
const until = async (what, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await what()) return true; await sleep(50); } return false; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'talisman-live-')), site = await serveDist();
const chrome = await launchChrome({ userDataDir: path.join(tmp, 'profile'), width: 1400, height: 1000 });

// ---- the script storage: every tab has the whole of it, and hears another tab's change the moment it is made ----
const store = {}, tabs = new Set(), said = []; // said: each message of the planner, as the game pages got it
const manager = (first) => `(() => { const store = ${list(first)}, heard = {}; window.__gm = { store, changed(k, v) { const was = store[k]; store[k] = v; heard[k]?.(k, was, v, true); }, at: {} };
    const G = { GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { if (store[k] === v) return; store[k] = v; window.__gm.at[k] = Date.now(); window.gmSet(JSON.stringify([k, v])); }, GM_addValueChangeListener: (k, fn) => { heard[k] = fn; },
        GM_registerMenuCommand() {}, GM_setClipboard() {}, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 403, responseText: '' })), unsafeWindow: window };
    new Function(...Object.keys(G), ${list(SRC)})(...Object.values(G)); })();`;
async function newTab(seed, url) {
    const page = await chrome.newPage();
    const js = async (expression) => { const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expression.slice(0, 120) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
    const tab = { page, js, close: async () => { await js(`window.dispatchEvent(new Event('pagehide')), true`).catch(() => {}); await sleep(200); tabs.delete(tab); await page.send('Page.close').catch(() => {}); } };
    page.on('Runtime.bindingCalled', ({ name, payload }) => {
        if (name !== 'gmSet') return;
        const [k, v] = JSON.parse(payload); store[k] = v;
        if (k === 'mwicsTalismanPlanner') said.push(JSON.parse(v));
        for (const other of tabs) if (other !== tab) other.js(`window.__gm.changed(${list(k)}, ${list(v)}), true`).catch(() => {});
    });
    await page.send('Runtime.enable'); await page.send('Runtime.addBinding', { name: 'gmSet' });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: seed }); await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (/^https?:$/.test(location.protocol)) { ${manager(store)} }` });
    tabs.add(tab);
    await url(page);
    return tab;
}

// ---- the planner's page ----
async function plannerTab() {
    const seed = { [KEPT_GROUP_KEY]: encodeGroup(Object.fromEntries(scenario().players.map((p, i) => [i + 1, list({ food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] }, abilities: [], ...p })]))),
        [exportKey(WITH)]: list(exported(HELD.rolling)), [playerKey(WITH)]: list({ values: measured(WITH), at: '2026-12-26T12:00:00.000Z' }) };
    const tab = await newTab(`if (location.protocol === 'http:') { localStorage.clear(); for (const [k, v] of Object.entries(${list(seed)})) localStorage.setItem(k, v); const real = window.fetch; window.fetch = (u, o) => (${list(MARKETPLACE_URLS)}.includes(u) ? Promise.resolve(new Response(${list(list(market(1)))})) : real(u, o)); }`,
        async (page) => { await linkRunner(page, 'http://127.0.0.1:1/', 'granted'); await page.send('Page.navigate', { url: site.base + '?lng=en' }); });
    const { js } = tab;
    if (!(await until(() => js(`document.getElementById('buttonTalismanPlanner')?.style.display === '' && document.getElementById('selectZone')?.options.length > 3`).catch(() => false)))) throw new Error('the page did not load');
    tab.text = () => js(`document.getElementById('tpAnswer').innerText.replace(/\\s+/g, ' ').trim()`);
    tab.of = (id) => js(`(() => { const e = document.getElementById(${list(id)}); return e.value ?? e.innerText; })()`);
    tab.band = (words, ms) => until(async () => (await js(`document.querySelector('#tpAnswer [data-tp-band] .tp-big')?.innerText ?? ''`)).includes(words), ms);
    tab.set = (sel, value) => js(`(() => { const e = document.querySelector(${list(sel)}); e.value = ${list(value)}; e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
    tab.open = async () => { await js(`document.getElementById('buttonTalismanPlanner').click(), true`); return until(() => js(`document.getElementById('talismanModal').classList.contains('show')`)); };
    tab.shut = async () => { await js(`document.querySelector('#talismanModal .btn-close').click(), true`); return until(() => js(`!document.getElementById('talismanModal').classList.contains('show')`)); };
    tab.shot = async (name) => { if (!shots) return; await tab.page.send('Page.bringToFront'); fs.mkdirSync(shots, { recursive: true }); /* a tab behind another is never drawn */ fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await tab.page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); };
    return tab;
}

// ---- a game page: a stand-in the script takes for the game's, with the game's messages played into it ----
const line = (l) => ({ hrid: '/talisman_modifiers/' + l.id, grade: l.grade });
const held = (talismans) => talismans.map((t, i) => ({ id: i + 1, talismanTypeHrid: '/talisman_types/combat', slotIndex: i + 1, lockedModifierHrid: t.lock >= 0 ? '/talisman_modifiers/' + t.lines[t.lock].id : '', modifiers: t.lines.map(line), pendingModifiers: (t.pending ?? []).map(line) }));
async function gameTab(id, name, belt, talismans, coin) {
    const item = (n, hrid, at, count) => ({ id: n, characterID: id, itemHrid: hrid, itemLocationHrid: '/item_locations/' + at, enhancementLevel: 0, count });
    const tab = await newTab(`if (location.protocol === 'https:') { const s = new EventTarget(); s.url = 'wss://api.milkywayidle.com/ws?hash=1&characterId=${id}'; window.play = (m) => { if (!window.play.on) { window.play.on = true; s.addEventListener('message', (e) => e.data); } s.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m) })); return Date.now(); }; }`, async (page) => {
        page.on('Fetch.requestPaused', (p) => page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from('<!doctype html><meta charset="utf-8"><title>stand-in</title><body style="background:#131419">').toString('base64') }).catch(() => {}));
        await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://www.milkywayidle.com/*' }] });
        await page.send('Page.navigate', { url: 'https://www.milkywayidle.com/game?characterId=' + id });
    });
    if (!(await until(() => tab.js(`typeof window.play === 'function' && !!window.__gm && document.readyState === 'complete'`).catch(() => false)))) throw new Error('the stand-in game page did not load');
    tab.play = (m) => tab.js(`window.play(${list(m)})`);
    tab.now = (t) => tab.play({ type: 'talismans_updated', endCharacterTalismans: held(t), deletedTalismanIds: [] });
    tab.coin = (n) => tab.play({ type: 'items_updated', endCharacterItems: [item(2, '/items/coin', 'inventory', n)] });
    // The newest answer this page took, once it is one for `from` or later: { ...answer, ms: from the message to the answer kept here }.
    tab.answer = async (from, ms = 60000) => { let a = null; await until(async () => { a = await tab.js(`(() => { const k = 'mwicsTalismanAnswer.${id}', v = window.__gm.store[k], at = window.__gm.at[k]; return v && at >= ${from} ? { ...JSON.parse(v), ms: at - ${from} } : null; })()`); return !!a; }, ms); return a ?? {}; };
    tab.begin = () => tab.play({ type: 'init_character_data', character: { id, name }, characterTalismans: held(talismans), characterItems: [item(2, '/items/coin', 'inventory', coin), ...(belt ? [item(1, belt, 'belt', 1)] : [])], characterSkills: [], characterActions: [] });
    return tab;
}
const last = (id) => said.filter((m) => m.id === String(id)).at(-1) ?? {};
const DRAGON = '/items/dragon_belt', USED = [T('magic_damage:5 cast_speed:4 threat:1'), HELD.rolling[1]];

try {
    const p = await plannerTab(); await p.open(); await p.set('#tpPlayer', WITH);
    check('no game page: the export answers, and only a new roll that is used has to be typed', await p.band('Reshaping Orb') && (await p.text()).includes('only once you use a new roll') && (await p.of('tpSavings')) === '40,000,000' && !/import|export/i.test(await p.text()), await p.text());
    await p.shot('live-off');

    const g = await gameTab(7, WITH, DRAGON, HELD.rolling, 55e6);
    let a = await g.answer(await g.begin());
    check('the game page opens: its Coin and its belt stand in the window, and it gets the step', a.kind === 'step' && a.slot === 0 && a.step.action === 'reshaping' && a.step.price === 1.6e6 && await until(async () => (await p.of('tpSavings')) === '55,000,000' && (await p.of('tpBeltHint')) === 'live from the game' && (await p.of('tpSavingsHint')) === 'live from the game'), list([a, await p.of('tpSavings')]));
    check('the window says that nothing has to be typed', (await p.text()).includes('comes here by itself') && !(await p.text()).includes('Type the new lines'), await p.text());
    check('the figures of its reason go with it, and that the values are of another party', a.profit > a.now && a.cost > 0 && a.margin > 0 && a.limit === 180 && a.stale === true, list(a));
    check('the names go with it in every language, whatever the page\'s own', a.names?.en['/items/reshaping_orb'] === 'Reshaping Orb' && a.names.pt['/items/reshaping_orb'] === 'Orbe de Remodelação' && a.names.zh['/items/reshaping_orb'] === '重塑灵珠', list(a.names));
    { const lines = await p.js(`['en', 'pt', 'zh'].map((l) => i18next.t('common:talismans.names.echo', { lng: l }))`); check('a line no game text names is loaded in every language too', new Set(lines).size === 3 && lines[0] === 'Echo' && lines[1] === 'Eco', list(lines)); }
    await p.shot('live-step');

    a = await g.answer(await g.now(HELD.keep));
    check('a better roll waits: Use New Roll, on both pages, with what it is worth', a.kind === 'keep' && a.useNew === true && a.by > 0 && a.slot === 0 && await p.band('Use New Roll') && (await p.text()).includes('Magic Damage G5') && !(await p.js(`!!document.querySelector('#tpAnswer [data-tp="used"]')`)), list(a) + await p.text());
    await p.shot('live-use-new');
    a = await g.answer(await g.now(USED));
    check('used: the talisman has the new lines on the planner page, and the next step is back', a.kind === 'step' && await until(async () => (await p.text()).includes('Cast Speed G4') && !(await p.text()).includes('Waiting roll')), list(a) + await p.text());
    await g.now(HELD.rolling);
    a = await g.answer(await g.now(HELD.refuse));
    check('a worse roll waits: Keep Current, on both pages', a.kind === 'keep' && a.useNew === false && a.by <= 0 && await p.band('Keep Current'), list(a) + await p.text());
    a = await g.answer(await g.now(HELD.rolling));
    check('kept: the same orb again', a.kind === 'step' && a.step.action === 'reshaping' && await p.band('Reshaping Orb') && (await p.text()).includes('Magic Damage G3'), list(a) + await p.text());
    { const now = await g.js(`JSON.parse(window.__gm.store.mwicsTalismanGame).sig`); check('each answer names the state it was worked out for', a.sig === now, list([a.sig, now])); }
    // Lines typed over what the game told: no answer of the game's then, until the game changes.
    await p.js(`document.querySelector('#tpAnswer [data-tp-card="0"] [data-tp="edit"]').click(), true`); await p.set('#tpAnswer [data-tp-field="rows"][data-row="0"][data-of="grade"]', '6'); await p.js(`document.querySelector('#tpAnswer [data-tp="save"]').click(), true`);
    check('lines typed over the game\'s: the game page is told to look at the page', await until(() => last(7).state === 'look') && (await p.text()).includes('Magic Damage G6'), list(last(7)));
    a = await g.answer(await g.now(HELD.done));
    check('the next change in the game drops them; done is told too', a.kind === 'done' && a.earns > 0 && await p.band('Done') && !(await p.text()).includes('Magic Damage G6'), list(a) + await p.text());
    // A roll and its refusal bring the talismans back to the very state lines were typed over: those are gone all the same.
    a = await g.answer(await g.now(HELD.rolling));
    check('back at the lines that were typed over: the game\'s stand, and the step is back', a.kind === 'step' && (await p.text()).includes('Magic Damage G3') && !(await p.text()).includes('Magic Damage G6'), list(a) + await p.text());
    await p.set('#tpSavings', '1000'); await until(async () => (await p.of('tpSavingsHint')) === 'typed by you');
    await g.now(HELD.rolling); await p.band('Reshaping Orb');
    check('a typed Savings figure stands over the game\'s Coin', (await p.of('tpSavings')) === '1000' && (await p.text()).includes('your savings do not cover it') || (await p.text()).includes('cover it in'), await p.text());
    await p.set('#tpSavings', ''); await sleep(1500);

    // ---- a second character ----
    const h = await gameTab(8, WITHOUT, null, [], 1e6);
    await h.begin();
    check('a second character: its game page hears that the window shows another player', await until(() => last(8).state === 'other') && last(8).shown === WITH && last(7).state === 'answer', list([last(7), last(8)]));
    await p.set('#tpPlayer', WITHOUT);
    check('the window changes over: each game page hears about its own character', await until(() => last(8).state === 'measure' && last(7).state === 'other') && last(7).shown === WITHOUT && (await p.of('tpSavings')) === '1,000,000', list([last(7), last(8)]));
    await p.set('#tpPlayer', WITH); await until(() => last(7).state === 'answer');
    check('the first character\'s answer never went to the second', !(await h.js(`'mwicsTalismanAnswer.8' in window.__gm.store`)), '');
    await h.close();

    // ---- the planner's tab hidden, as while its player plays ----
    await g.page.send('Page.bringToFront'); await sleep(500);
    check('the planner\'s tab is hidden, the game\'s is not', (await p.js(`document.visibilityState`)) === 'hidden' && (await g.js(`document.visibilityState`)) === 'visible', list([await p.js(`document.visibilityState`), await g.js(`document.visibilityState`)]));
    await p.js(`(window.__ticks = [], window.__beat = setInterval(() => window.__ticks.push(Date.now()), 1000), true)`);
    if (hidden) {
        await g.coin(77e6);
        for (const end = Date.now() + hidden * 60000; Date.now() < end;) await sleep(1000); // nothing is asked of the hidden page meanwhile
    }
    const took = [], fresh = []; // fresh: lines this belt never had and no roll announced, so both talismans are planned from the start
    for (const [talismans, kind] of [[HELD.keep, 'keep'], [USED, 'step'], [HELD.refuse, 'keep'], [HELD.rolling, 'step'], [HELD.keep, 'keep'], [HELD.rolling, 'step'], [HELD.refuse, 'keep'], [HELD.done, 'done'], [HELD.keep, 'keep'], [HELD.rolling, 'step']]) {
        const from = await g.now(talismans), b = await g.answer(from), sig = await g.js(`JSON.parse(window.__gm.store.mwicsTalismanGame).sig`);
        if (b.kind !== kind || b.sig !== sig) check('hidden: the answer to ' + kind, false, list(b));
        (kind === 'done' ? fresh : took).push(b.ms); await sleep(7000);
    }
    const gaps = await p.js(`window.__ticks.map((t, i, a) => (i ? t - a[i - 1] : 0))`), sorted = took.slice().sort((x, y) => x - y);
    const line_ = `hidden for ${hidden} min first: from the game's message to the answer on the game page, ${took.length} rolls waiting, used or refused: ${took.join(', ')} ms (median ${sorted[Math.floor(sorted.length / 2)]}, longest ${sorted.at(-1)}), and two talismans with all other lines: ${fresh.join(', ')} ms; the hidden page's own one-second timer came up to ${Math.round(Math.max(0, ...gaps) / 1000)} s apart`;
    console.log('     ' + line_);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, 'hidden.txt'), line_ + '\n'); }
    check('hidden: every roll was answered within 5 s', took.length === 9 && took.every((ms) => ms < 5000) && fresh[0] < 30000, list([took, fresh]));
    if (hidden > 5.5) { check('and the page was slowed down as a hidden one is (its timers a minute apart)', Math.max(...gaps) > 50000, list(gaps.slice(-20))); check('the Coin that changed meanwhile stands in the window', (await p.of('tpSavings')) === '77,000,000', await p.of('tpSavings')); }
    await p.page.send('Page.bringToFront');

    // ---- the end of either page ----
    await p.shut();
    check('the window closes: the game page hears it, and nothing answers a roll', await until(() => said.at(-1).gone === true) && !(await g.answer(await g.now(HELD.keep), 7000)).kind, list(said.at(-1)));
    const n = said.length; await p.open(); await p.set('#tpPlayer', WITH);
    check('opened again: the roll that waited meanwhile is answered', await until(() => said.length > n && last(7).kind === 'keep') && await p.band('Use New Roll'), list(last(7)));
    await g.close();
    check('the game page closes: the window says when it last saw the talismans, and what to type', await until(async () => /^last seen in the game, /.test(await p.of('tpBeltHint'))) && await p.js(`!!document.querySelector('#tpAnswer [data-tp="used"]')`), await p.of('tpBeltHint'));
    await p.shot('live-game-closed');
} catch (err) { check('the test runs to its end', false, err.stack); }
finally {
    await chrome.close(); site.close();
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
