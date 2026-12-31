// Test: the built page (dist/) shows the results of a run that player 1 was not in, for the first player who was, and names them in the title; a click on another tab
// shows that player when they ran. In our own headless Chrome, made-up setups. Needs a built dist/ (npx webpack) and network for the CDN scripts.
// Usage: node tools/test/shown-player-page.mjs   Exit code 0 on pass, 1 on fail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../chrome-launcher.mjs';
import { serveDist } from '../page-link.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra))); if (!cond) failed++; };
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'shown-player-'));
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
    const until = async (expression, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
    await page.send('Page.navigate', { url: base });
    check('the page loads with its zones', await until(`document.getElementById('selectZone')?.options.length > 3`, 30000));
    const slot = (n) => ({ player: { attackLevel: 40 + n, meleeLevel: 40 + n, staminaLevel: 40, defenseLevel: 40 }, name: 'Name' + n });
    const group = { 1: slot(1), 2: slot(2), 3: slot(3), selected: [2, 3], fight: { zone: '/actions/combat/fly', tier: 0, kind: 'combat' } };
    await js(`(() => { document.getElementById('group-combat-tab').click(); document.getElementById('inputSetGroupCombatAll').value = ${JSON.stringify(JSON.stringify(group))}; document.getElementById('buttonImportSet').click(); return true; })()`);
    check('the open tab is player 1, who is not ticked', await js(`document.getElementById('player1-tab').classList.contains('active') && !document.getElementById('player1').checked && document.getElementById('player2').checked`));
    await js(`(() => { const t = document.getElementById('inputSimulationTime'); t.value = '1'; document.getElementById('buttonStartSimulation').click(); return true; })()`);
    const seen = () => js(`({ title: document.getElementById('simulationResultPlayer')?.parentElement.innerText ?? null, deaths: document.getElementById('simulationResultPlayerDeaths').childElementCount, damage: document.querySelector('#simulationResultTotalDamageDone [data-num]')?.dataset.num ?? null })`);
    check('the run ends with results on the page', await until(`document.getElementById('simulationResultPlayerDeaths').childElementCount > 0`, 60000), await seen());
    const first = await seen();
    check('the title names player 2, the first one ticked', first.title === 'Simulation Results: Name2', first);
    const open = async (n) => { await js(`document.getElementById('player${n}-tab').click(), true`); await until(`document.getElementById('player${n}-tab').classList.contains('active')`, 5000); await new Promise((r) => setTimeout(r, 500)); return seen(); };
    const third = await open(3);
    check('a click on player 3 shows player 3', third.title === 'Simulation Results: Name3' && third.damage !== first.damage, { first, third });
    const again = await open(1);
    check('a click on player 1, who did not run, shows player 2 again', again.title === 'Simulation Results: Name2' && again.damage === first.damage, { first, again });
    page.close();
} finally {
    await chrome.close();
    close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
