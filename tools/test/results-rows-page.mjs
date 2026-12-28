// Test: the built page (dist/) shows the abilities' experience under the experience list, and Echo and Overkill as rows of their own in the damage table, in
// our own headless Chrome, served from dist/ by this test: a real run of an invented mage, first with the ability experience of a Tracker import, then without it. Needs a built dist/ (npx webpack) and network for the CDN scripts.
// Usage: node tools/test/results-rows-page.mjs [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves the list and the damage table in three languages (dark).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../chrome-launcher.mjs';
import { serveDist } from '../page-link.mjs';

const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra))); if (!cond) failed++; };

const XP = JSON.parse(fs.readFileSync(new URL('../whatif/levelExperienceTable.json', import.meta.url), 'utf8')).table;
const A = (n) => '/abilities/' + n;
const loc = (type, hrid, level = 5) => ({ itemLocationHrid: '/item_locations/' + type, itemHrid: hrid, enhancementLevel: level });
const held = [['mystic_aura', 50], ['toxic_pollen', 70], ['natures_veil', 50], ['entangle', 60]];
const setup = {
    name: 'Alpha',
    player: { staminaLevel: 90, intelligenceLevel: 100, attackLevel: 90, meleeLevel: 60, defenseLevel: 90, rangedLevel: 60, magicLevel: 100, equipment: [loc('main_hand', '/items/blooming_trident'), loc('body', '/items/royal_nature_robe_top'), loc('legs', '/items/royal_nature_robe_bottoms')] },
    food: { '/action_types/combat': [{ itemHrid: '/items/spaceberry_donut' }, { itemHrid: '/items/star_fruit_yogurt' }, null] },
    drinks: { '/action_types/combat': [null, null, null] },
    abilities: held.map(([a, level]) => ({ abilityHrid: A(a), level })),
    triggerMap: {},
    talismans: { power: 0.2, lines: [{ modifier: 'echo', grade: 6 }, { modifier: 'overkill', grade: 6 }] },
};
// Nature's Veil is learned at another level than the one simulated: its day stays empty.
const learnedAbilities = held.map(([a, level]) => ({ abilityHrid: A(a), level: a === 'natures_veil' ? 48 : level, experience: XP[(a === 'natures_veil' ? 48 : level) - 1] + 10 }));

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'results-rows-'));
const { base, close } = await serveDist();
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1920, height: 1080 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (expression, ms = 180000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await wait(300); } return false; };
    const size = (width, height) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // A crop of the page around one element, a margin on each side; the page's fixed toggles are hidden for the picture.
    const shot = async (name, selector, pad = 14, top = 38) => {
        if (!shots) return;
        await wait(400);
        const [x, y, width, height] = await js(`(() => { for (const e of document.querySelectorAll('body *')) if (getComputedStyle(e).position === 'fixed') e.style.visibility = 'hidden'; const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);
        const s = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: Math.max(0, x - pad), y: Math.max(0, y - top), width: width + 2 * pad + 12, height: height + top + 4, scale: 1 }, captureBeyondViewport: true });
        fs.mkdirSync(shots, { recursive: true });
        fs.writeFileSync(path.join(shots, name), Buffer.from(s.data, 'base64'));
        await js(`(() => { for (const e of document.querySelectorAll('body *')) if (e.style.visibility === 'hidden') e.style.visibility = ''; return true; })()`);
    };
    const LIST = '#simulationResultExperienceGain';
    // The rows as the page holds them: the exact values, never the shown text, and the shown text beside them.
    const rowsNow = () => js(`[...document.querySelectorAll('${LIST} .ability-exp tbody tr')].map((r) => ({ ability: r.dataset.ability, name: r.cells[0].textContent, values: [1, 2, 3].map((i) => { const n = r.cells[i].querySelector('[data-num]'); return n ? Number(n.dataset.num) : null; }), shown: [1, 2, 3].map((i) => r.cells[i].textContent) }))`);
    // The page's own language buttons.
    const language = async (l) => {
        await js(`[...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent === ${JSON.stringify({ en: 'English', pt: 'Português', zh: '中文' }[l])}).click(), true`);
        await until(`i18next.language === '${l}'`, 10000);
        await wait(500);
    };
    const run = async () => {
        await js(`document.getElementById('simulationResultExperienceGain').replaceChildren(), document.getElementById('buttonStartSimulation').click(), true`);
        return until(`!!document.querySelector('${LIST} .ability-exp')`);
    };
    const importSolo = async (what) => {
        await js(`document.getElementById('buttonImportExport').click(), true`);
        await until(`document.getElementById('importExportModal').classList.contains('show')`, 10000);
        await js(`document.getElementById('solo-tab').click(), true`);
        await wait(300);
        await js(`(() => { document.getElementById('inputSetSolo').value = ${JSON.stringify(JSON.stringify(what))}; document.getElementById('buttonImportSet').click(); return true; })()`);
        await until(`!document.querySelector('.modal.show, .modal-backdrop')`, 10000);
        await wait(500);
    };

    await size(1920, 1080);
    await page.send('Page.navigate', { url: base });
    check('the page loads with its zones', await until(`document.getElementById('selectZone')?.options.length > 3`, 30000));
    await js(`window.__alerts = [], window.alert = (text) => { window.__alerts.push(String(text)); }, true`);
    await importSolo(setup);
    await js(`localStorage.setItem('whatIfExport:Alpha', ${JSON.stringify(JSON.stringify({ name: 'Alpha', inventory: [], learnedAbilities }))}), true`);
    await js(`(() => { const z = document.getElementById('selectZone'); z.value = '/actions/combat/swamp_planet'; z.dispatchEvent(new Event('change', { bubbles: true })); const d = document.getElementById('inputSimulationTime'); d.value = '24'; d.dispatchEvent(new Event('input', { bubbles: true })); for (let i = 1; i <= 5; i++) { const c = document.getElementById('player' + i); if (c.checked !== (i === 1)) c.click(); } return true; })()`);
    const filled = await run();
    check('a run fills the list', filled, await js(`({ alerts: window.__alerts, error: document.querySelector('#errorModal.show')?.innerText.slice(0, 600) ?? null, names: [...document.querySelectorAll('.player-checkbox')].map((c) => c.checked) })`));
    if (!filled) throw new Error('no result to read: the checks after this one need it');
    const rows = await rowsNow();
    console.log('     ' + JSON.stringify(rows));
    check('a row for each of the four abilities, most casts first', rows.length === 4 && rows.every((r, i) => !i || rows[i - 1].values[0] >= r.values[0]) && held.every(([a]) => rows.some((r) => r.ability === A(a))), rows);
    check('the name carries the level simulated', held.every(([a, level]) => rows.find((r) => r.ability === A(a))?.name.endsWith(', level ' + level)), rows.map((r) => r.name));
    check('experience is 0.1 a cast', rows.every((r) => Math.abs(r.values[1] - r.values[0] * 0.1) < 1e-9), rows);
    const day = (a) => { const r = rows.find((x) => x.ability === A(a)), level = held.find(([n]) => n === a)[1]; return Math.abs(r.values[2] - (XP[level] - XP[level - 1] - 10) / (r.values[1] * 24)) < 1e-6 * r.values[2]; };
    check('the days come from the imported experience', ['mystic_aura', 'toxic_pollen', 'entangle'].every(day), rows);
    check('an ability learned at another level than simulated has an empty day', rows.find((r) => r.ability === A('natures_veil'))?.values[2] === null && rows.find((r) => r.ability === A('natures_veil'))?.shown[2] === '');
    const fits = () => js(`(() => { const l = document.querySelector('${LIST}'), t = l.querySelector('.ability-exp'); const text = (c) => { const r = document.createRange(); r.selectNodeContents(c); return r.getBoundingClientRect(); };
        const out = [...t.querySelectorAll('th, td')].filter((c) => { const a = text(c), b = c.getBoundingClientRect(); return a.width > 0 && (a.left < b.left - 1 || a.right > b.right + 1); }).map((c) => c.textContent);
        return out.length === 0 && t.scrollWidth <= l.clientWidth + 1 && t.getBoundingClientRect().right <= l.getBoundingClientRect().right + 1; })()`);
    check('the list stays inside its column', await fits());
    check('the page is dark', await js(`document.body.classList.contains('dark-mode')`));
    await shot('en.png', LIST);
    // The damage table: the exact values its cells carry. The rows add up to the Total row; Echo has a hit chance, Overkill (no attack of its own) has none.
    const TABLE = '#simulationResultTotalDamageDone';
    const damage = await js(`[...document.querySelectorAll('${TABLE} > .row')].map((r) => ({ key: r.children[0].dataset.i18n, name: r.children[0].textContent, hit: r.children[1].textContent, dps: Number(r.children[2].querySelector('[data-num]').dataset.num), share: Number(r.children[3].querySelector('[data-pct]').dataset.pct) }))`);
    console.log('     ' + JSON.stringify(damage));
    const rowOf = (id) => damage.find((r) => r.key === 'common:talismans.names.' + id), others = damage.slice(1);
    check('Echo and Overkill have a row each in the damage table', rowOf('echo')?.name === 'Echo' && rowOf('overkill')?.name === 'Overkill' && rowOf('echo').dps > 0 && rowOf('overkill').dps > 0, damage);
    check('Echo shows its hit chance, Overkill an empty cell', /%/.test(rowOf('echo')?.hit) && rowOf('overkill')?.hit === '', damage);
    check('the rows add up to the total, and their shares to 100 %', Math.abs(others.reduce((a, r) => a + r.dps, 0) - damage[0].dps) < 1e-6 * damage[0].dps && Math.abs(others.reduce((a, r) => a + r.share, 0) - 100) < 1e-6, damage);
    await shot('damage-en.png', TABLE);
    for (const l of ['pt', 'zh']) {
        await language(l);
        const texts = JSON.parse(fs.readFileSync(new URL(`../../locales/${l}/common.json`, import.meta.url), 'utf8')).simulationResults;
        const shown = await js(`document.querySelector('${LIST}').innerText`);
        check(`${l}: the whole list is in the language, inside its column`, ['abilityExpCasts', 'abilityExpDays', 'abilityExpRule', 'abilityExpNeedsExport'].every((k) => shown.includes(texts[k])) && await fits(), shown);
        await shot(l + '.png', LIST);
        const names = JSON.parse(fs.readFileSync(new URL(`../../locales/${l}/common.json`, import.meta.url), 'utf8')).talismans.names, table = await js(`document.querySelector('${TABLE}').innerText`);
        check(`${l}: Echo and Overkill have the game's names in the damage table`, table.includes(names.echo) && table.includes(names.overkill), table);
        await shot(`damage-${l}.png`, TABLE);
    }
    for (const l of ['pt', 'zh', 'en']) {
        await language(l);
        for (const width of [1800, 1680, 1366, 1200, 1000]) { await size(width, 900); await wait(300); check(`${l}, ${width} px: every cell of the list stays inside its place`, await fits()); }
        await size(1200, 900);
        await shot(`narrow-1200-${l}.png`, LIST);
    }
    await size(1920, 1080);
    await js(`localStorage.removeItem('whatIfExport:Alpha'), true`);
    check('a second run, with no import kept', await run());
    const bare = await rowsNow();
    check('with no Tracker import the days are empty and the rest stays', bare.length === 4 && bare.every((r) => r.values[2] === null && r.shown[2] === '' && r.values[1] > 0), bare);
    await shot('no-export.png', LIST);
    page.close();
} finally {
    await chrome.close();
    close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
