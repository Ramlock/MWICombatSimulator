// Test, end to end: the What-if window walked through the states of a search in the page (docs/codebase/whatif-window-states.md), with real simulations of the
// invented party. At every state the rules of window-walk/rules.mjs are held against what is on show; a sampler holds them between the states too.
// First search: two players, foods, drinks, the ability loadouts, triggers and houses; stages skipped before and after their first round, stopped, resumed,
// reloaded in the middle. Second: one player, a winner accepted, run to its end, an earlier search opened while it runs and after.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-walk-page.mjs -- [--shots <dir>] [--root <dir>]   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { serve, browser, setUp, choose, drive, report, check, say, finish, en, sleep } from './window-walk/drive.mjs';

const SHORT = { slots: 'head,body', maxUp: 2, swaps: false, unitHours: 1, confirmHours: 1, maxRounds: 8, lockRule: 'reading', readingStep: 8, leaders: 4, z: 0 };
const site = await serve(), b = await browser({ base: site.base, short: SHORT });
const START = '#buttonWhatIfSearch', reads = (t, word, ms = 60000) => t.until(`document.querySelector('${START}').textContent === ${JSON.stringify(word)} && !document.querySelector('${START}').disabled`, ms);
try {
    const t = await b.tab();
    check('the page loads', await t.load());
    await setUp(t, { searched: 2, levers: ['foods', 'drinks', 'loadout', 'triggers', 'houses'] });
    await t.visit('before the first Start');

    // ---- The first search ----
    const plan = (row, n) => ({ foods: 'skip0', drinks: 'skip', 'loadout-sets': n ? 'skip0' : 'accept', 'loadout-orders': 'skip', 'loadout-final': 'natural', screen: 'accept', step: n ? 'skip' : 'skip0' })[row.kind] ?? 'natural';
    await t.click(START);
    check('Start: the search runs in the page', await reads(t, en.stop) && await t.state() === 'searching', await t.js(`document.getElementById('whatIfMessage').textContent`));
    const at = await drive(t, plan, { stopAt: (row, n) => row.kind === 'loadout-sets' && n === 0 && t.looked.has('loadout-sets no-round') });
    say(`stops in ${at?.kind}`);
    await t.click(START);
    await t.visit('Stop pressed');
    check('Stop: it stops', await reads(t, en.resume));
    await sleep(500);
    say(`${await t.visitAtRest('stopped')} figures compared with the record`);
    await t.click(START);
    check('Resume: it goes on', await reads(t, en.stop));
    await t.visit('just resumed');
    await drive(t, plan, { stopAt: (row) => row.kind === 'step' || (row.kind === 'screen' && row.phase !== 'no-round') });
    await sleep(5500); // its report so far is stored every 5 s
    const before = await report(t, 'the first search up to the reload');
    check('after a reload the window shows the cut search', await t.load() && await t.open() && await reads(t, en.resume));
    await t.visitAtRest('reloaded');
    await t.click(START);
    check('Resume after the reload: it goes on', await reads(t, en.stop));
    await t.visit('resumed after a reload');
    await drive(t, plan);
    check('the first search ends', await t.until(`__walk.state() === 'done'`), await t.state());
    await sleep(500);
    say(`${await t.visitAtRest('finished')} figures compared with the record`);
    await report(t, 'the first search to its end');

    // ---- The second search: an earlier one opened while it runs ----
    await choose(t, { searched: 1, levers: ['foods', 'drinks', 'triggers', 'houses'] });
    await t.js(`__walk.again(), window.__short = { ...window.__short, z: 0 }, true`);
    await t.click(START);
    check('a second search starts', await reads(t, en.stop));
    await t.js(`__walk.again(), true`); // the rows on show are the new search's from here on
    const plan2 = (row, n) => ({ foods: 'accept', drinks: 'slow', screen: 'slow', step: n ? 'skip' : 'accept' })[row.kind] ?? 'natural';
    await drive(t, plan2, { stopAt: (row) => ['drinks', 'screen'].includes(row.kind) });
    await t.js(`window.__pace = 60, true`);
    await t.click('#buttonWhatIfLoad');
    check('an earlier search opens while another runs', await t.until(`document.getElementById('whatIfBack').hidden === false`));
    await t.visit('an earlier search on show, another runs');
    await t.click('#buttonWhatIfBack');
    await t.visit('back to the running search');
    await drive(t, plan2);
    check('the second search ends', await t.until(`__walk.state() === 'done'`), await t.state());
    await sleep(500);
    say(`${await t.visitAtRest('the second search finished')} figures compared with the record`);
    await t.js(`(() => { const s = document.getElementById('selectWhatIfResult'); s.selectedIndex = s.options.length - 1; return true; })()`);
    await t.click('#buttonWhatIfLoad');
    await sleep(800);
    check('an earlier search on show, none runs: no rows of another search over its report', (await t.rows()).length === 0);
    await t.visit('an earlier search on show, none runs');
    await report(t, 'the second search');
    say('states seen: ' + Object.keys(await t.js(`__walk.seen`)).sort().join(', '));
} catch (err) { check('the walk goes on to its end', false, err.stack); } finally { await b.close(); site.close(); }
finish();
