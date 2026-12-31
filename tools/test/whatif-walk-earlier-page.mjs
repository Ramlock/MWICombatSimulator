// Test, end to end: the second half of the What-if window's walk (whatif-walk-page.mjs has the first and says how it works): a short search, then one of one
// player with a winner accepted, run to its end, the earlier search opened while it runs and after.
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-walk-earlier-page.mjs -- [--shots <dir>] [--root <dir>]   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { serve, browser, setUp, choose, drive, report, check, say, finish, en, sleep } from './window-walk/drive.mjs';

const SHORT = { slots: 'head,body', maxUp: 2, swaps: false, unitHours: 1, confirmHours: 1, maxRounds: 8, lockRule: 'reading', readingStep: 8, leaders: 4, z: 0 };
const site = await serve(), b = await browser({ base: site.base, short: SHORT });
const START = '#buttonWhatIfSearch', reads = (t, word, ms = 60000) => t.until(`document.querySelector('${START}').textContent === ${JSON.stringify(word)} && !document.querySelector('${START}').disabled`, ms);
try {
    const t = await b.tab();
    check('the page loads', await t.load());
    await setUp(t, { searched: 1, levers: ['foods'] });

    // ---- The earlier search: its one stage skipped ----
    await t.click(START);
    check('a short search starts', await reads(t, en.stop), await t.js(`document.getElementById('whatIfMessage').textContent`));
    await drive(t, () => 'skip0');
    check('it ends', await t.until(`__walk.state() === 'done'`), await t.state());

    // ---- The search walked: the earlier one opened while it runs ----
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
    const rowPresses = await t.js(`__walk.rowsPressed()`);
    check(`rows of Search progress were opened and closed by the button and by the row (${rowPresses} presses)`, rowPresses > 20);
    say('states seen: ' + Object.keys(await t.js(`__walk.seen`)).sort().join(', '));
} catch (err) { check('the walk goes on to its end', false, err.stack); } finally { await b.close(); site.close(); }
finish();
