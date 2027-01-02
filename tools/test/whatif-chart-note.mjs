// Test: what a what-if chart shows where no change has a run yet (src/whatif/chartView.mjs), and which charts are on screen. A stage that runs, or the last stage of a stopped
// search (it may run on after Resume), draws its bare frame and reads chart.noFigures; a stage that has ended has no chart and reads chart.noFiguresEnded,
// since no figure is to come. Which stages have ended: endedStages (the rule main.js passes to the chart host as ctx.ended); which are on screen: shownCharts.
// Runs in node on a small fake DOM and a fake Chart class that keeps what it was given.
// Usage: node tools/test/run-tests.mjs whatif-chart-note.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

class El {
    constructor(tag) { this.tagName = tag; this.childNodes = []; this.dataset = {}; this.style = {}; this.hidden = false; this.text = ''; this.className = ''; this.parent = null; }
    get textContent() { return this.text + this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) { for (const c of this.childNodes) c.parent = null; this.childNodes = []; this.text = String(v); }
    get firstChild() { return this.childNodes[0] ?? null; }
    append(...kids) { for (let k of kids) { if (typeof k === 'string') { const s = new El('#text'); s.text = k; k = s; } k.remove(); k.parent = this; this.childNodes.push(k); } }
    replaceChildren(...kids) { this.textContent = ''; this.append(...kids); }
    remove() { if (this.parent) { this.parent.childNodes = this.parent.childNodes.filter((x) => x !== this); this.parent = null; } }
    addEventListener(type, f) { (this.on ??= {})[type] = f; }
    getContext() { return { canvas: this }; }
}
globalThis.document = { createElement: (tag) => new El(tag) };
let built = [];
class FakeChart { constructor(ctx, cfg) { this.canvas = ctx.canvas; this.options = cfg.options; this.data = cfg.data; built.push(this); } update() {} draw() {} destroy() {} }

const { createChartHost, endedStages, shownCharts, limitLevels } = await import(pathToFileURL(path.join(root, 'src/whatif/chartView.mjs')).href);
const { buildHistory } = await import(pathToFileURL(path.join(root, 'src/whatif/history.mjs')).href);
const en = JSON.parse(fs.readFileSync(path.join(root, 'locales/en/common.json'), 'utf8')).whatIf.chart;
const t = (key, o = {}) => { const s = en[key.replace(/^chart\./, '')]; return s == null ? key : s.replace(/\{\{(\w+)\}\}/g, (_, k) => o[k]); };
const stillToCome = t('chart.noFigures', { n: 4 }), noneCame = t('chart.noFiguresEnded', { n: 4 });
check('the two notes exist in en and differ', !!en.noFiguresEnded && stillToCome !== noneCame, JSON.stringify([stillToCome, noneCame]));

// Two stages whose changes have no run yet: foods, then the screen (Change 1).
const row = (id, o = {}) => ({ id, desc: 'Magic ' + id, player: 'Player 1', cost: 0, status: 'waiting', seeds: 0, readingSeeds: 0, tooFew: true, reading: null, low: null, high: null, buyerNet: null, netLow: null, netHigh: null, payback: null, ...o });
const rec = (stage, key) => ({ round: 1, stage, simHours: 100, coverage: 0.99, candidates: { total: 2, contending: 2, paused: 0, refuted: 0, locked: 0 }, pools: [{ key, size: 2, contending: 2, paused: 0, sortedBy: 'buyerNet', leaders: [row('a'), row('b')] }] });
const history = buildHistory([rec('foods', 'Player 1:free'), rec('screen', 'free')]);
// The same with a figure for each change, as a round that is over has.
const recF = (stage, key) => { const r = rec(stage, key); r.pools[0].leaders = ['a', 'b'].map((id) => row(id, { status: 'contending', seeds: 8, readingSeeds: 8, tooFew: false, reading: 100, low: 50, high: 150, buyerNet: 100, netLow: 50, netHigh: 150 })); return r; };
const container = new El('div');
const host = createChartHost(container, { t, format: (v) => String(v), stageLabel: (s) => s, Chart: FakeChart });
const notes = () => Object.fromEntries(container.childNodes.map((st) => [st.dataset.stage, st.childNodes.filter((c) => c.className === 'whatif-chart').map((b) => b.childNodes.find((x) => /whatif-chart-note/.test(x.className))).map((n) => (n.hidden ? '(hidden)' : n.textContent)).join('|')]));
const draw = (running, live, done) => { host.update(history, { running, ended: endedStages(history, { running, live, done }) }); return notes(); };

const boxes = () => Object.fromEntries(container.childNodes.map((st) => [st.dataset.stage, st.childNodes.filter((c) => c.className === 'whatif-chart').map((b) => b.childNodes.find((x) => x.className === 'whatif-chart-box').hidden).join()]));

let n = draw('screen', true, false);
{
    const y = built[0]?.options.scales.y;
    check('before the first run: the running stage has its frame on screen (one chart, no mark, 0 its only tick), the ended stage has no chart', built.length === 1 && boxes().screen === 'false' && boxes().foods === 'true' && built[0].data.datasets.length === 0 && y.min < 0 && y.max > 0 && y.ticks.callback(0) === '0' && y.ticks.callback(0.5) === '', JSON.stringify([built.length, boxes()]));
}
check('running search: the running stage reads the note of figures yet to come, the stage before it (ended) the ended note', n.screen === stillToCome && n.foods === noneCame, JSON.stringify(n));
n = draw(null, true, false); // the screen's end mark names it (main.js: running is null), its pick checks run
check('running search, the last stage ended (its pick checks run): every stage reads the ended note', n.screen === noneCame && n.foods === noneCame, JSON.stringify(n));
n = draw(null, false, false);
check('stopped search: its last stage (it may run on after Resume) reads the note of figures yet to come, the stage before it the ended note', n.screen === stillToCome && n.foods === noneCame, JSON.stringify(n));
n = draw(null, false, true);
check('finished search: every stage reads the ended note', n.screen === noneCame && n.foods === noneCame, JSON.stringify(n));

// The player's limit: a dashed line with its value, on the chart it is a level of; two lines, named once, where players of one pool have different limits.
{
    built = [];
    const c3 = new El('div'), h3 = createChartHost(c3, { t, format: (v) => String(v), stageLabel: (s) => s, Chart: FakeChart });
    const fig = { status: 'contending', tooFew: false, seeds: 8, readingSeeds: 8, reading: 100, low: 50, high: 150, buyerNet: 50, netLow: 25, netHigh: 75 };
    const levels = (limit) => { h3.update(buildHistory([{ ...rec('screen', 'free'), goal: 'profit', limit, pools: [{ key: 'free', size: 1, contending: 1, paused: 0, sortedBy: 'buyerNet', leaders: [row('a', fig)] }] }]), { running: 'screen' }); return built[0].$view.levels; };
    const one = levels({ pct: 0.12, by: { 'Player 1': 20.04 } });
    check('the limit line stands beside 0 and the to-beat line, dashed, named, in a colour of its own', one.length === 3 && one[2].value === 20.04 && one[2].text === 'your limit 20' && one[2].dash.length === 2 && new Set(one.map((l) => l.color)).size === 3, JSON.stringify(one));
    const two = levels({ pct: 0.12, by: { 'Player 1': 20, 'Player 2': 30 } }).slice(2);
    check('two players with different limits: a line at each end, one of them named', two.map((l) => l.value).join() === '30,20' && two[0].text === "the players' limits 20 – 30" && two[1].text === '', JSON.stringify(two));
    check('no limit in the record: no line', levels(undefined).length === 2 && limitLevels(null, t, String).length === 0);
}

// The switch over a paid pool's chart: the buyer's gain (first) or the payback days, on one chart; a free pool has none.
{
    built = [];
    const c4 = new El('div'), pressed = [], h4 = createChartHost(c4, { t, format: (v) => String(v), formatPayback: (v) => String(v), stageLabel: (s) => s, Chart: FakeChart, onPaidCol: (col) => { pressed.push(col); show(col); } });
    const fig = (net, pay) => ({ status: 'contending', tooFew: false, seeds: 8, readingSeeds: 8, reading: net, low: net - 5, high: net + 5, buyerNet: net, netLow: net - 5, netHigh: net + 5, payback: pay, paybackLow: pay, paybackHigh: pay });
    const recs = [{ ...rec('screen', 'paid'), goal: 'profit', limit: { pct: 0.12, by: { 'Player 1': 20 } }, pools: [{ key: 'paid', size: 3, contending: 3, paused: 0, sortedBy: 'payback', leaders: [row('a', fig(50, 30)), row('b', fig(-40, null))] }, { key: 'free', size: 1, contending: 1, paused: 0, sortedBy: 'buyerNet', leaders: [row('f', fig(50, null))] }] }];
    const show = (paidCol) => h4.update(buildHistory(recs, { paidCol }), { running: 'screen' });
    show();
    const find = (el, cls) => (String(el.className).split(' ').includes(cls) ? el : el.childNodes.map((k) => find(k, cls)).find(Boolean)), [paid, free] = c4.childNodes[0].childNodes.filter((x) => x.className === 'whatif-chart');
    const sw = find(paid, 'whatif-chart-switch'), note = find(paid, 'whatif-chart-note'), state = () => sw.childNodes.map((b) => b.ariaPressed).join(), chart = built[0], levels = () => chart.$view.levels.map((l) => l.value).join();
    check('a paid chart has the switch, on the gain at first; a free one has none', sw.hidden === false && state() === 'true,false' && find(free, 'whatif-chart-switch').hidden === true);
    check('by gain: the change under 0 is drawn, the limit is a line, no to-beat line and no note', chart.data.datasets.length === 2 && levels() === '0,20' && chart.options.scales.y.reverse === false && note.hidden === true, JSON.stringify([chart.data.datasets.length, levels(), note.textContent]));
    sw.childNodes[1].on.click();
    check('by payback, after a press: the same chart, reversed, the to-beat line back, no limit line, and a note counting the change it cannot draw', pressed.join() === 'payback' && state() === 'false,true' && built.length === 2 && chart.data.datasets.length === 1 && levels() === '0,30' && chart.options.scales.y.reverse === true && note.hidden === false && note.textContent === t('chart.noPaybackOne', { n: 1 }), JSON.stringify([pressed, state(), built.length, levels(), note.textContent]));
    sw.childNodes[0].on.click();
    check('a second press goes back to the gain', state() === 'true,false' && levels() === '0,20' && note.hidden === true);
}

// The first runs: rough figures (hollow marks, arrows at a cut end) and a change stopped at the run limit (an outlined mark), each with its line in the note.
{
    built = [];
    const c2 = new El('div'), h2 = createChartHost(c2, { t, format: (v) => String(v), stageLabel: (s) => s, Chart: FakeChart });
    const fig = (o) => ({ status: 'contending', tooFew: false, seeds: 8, readingSeeds: 8, reading: 100, low: 50, high: 150, buyerNet: 50, netLow: 25, netHigh: 75, ...o });
    const show = (rows) => { h2.update(buildHistory([{ ...rec('screen', 'free'), pools: [{ key: 'free', size: 3, contending: 3, paused: 0, sortedBy: 'buyerNet', leaders: rows }] }]), { running: 'screen' }); return c2.childNodes[0].childNodes[1].childNodes.find((x) => /whatif-chart-note/.test(x.className)); };
    let note = show([row('a', fig({}))]);
    check('firm figures only: a plain dot and no note', note.hidden === true && built[0].data.datasets[0].pointBackgroundColor === built[0].data.datasets[0].borderColor && !built[0].data.datasets[0].errorBarStyle.arrows);
    note = show([row('a', fig({})), row('b', fig({ readingSeeds: 1, low: null, high: null, netLow: null, netHigh: null })), row('m', fig({ status: 'near' }))]);
    const [a, b, m] = built[0].data.datasets;
    check('a figure from one run is a hollow mark with no bar; the note says what a hollow and an outlined mark are', b.errorBars[0] === null && b.pointBackgroundColor !== b.borderColor && a.pointBackgroundColor === a.borderColor && note.textContent === t('chart.legendRough', { n: 4 }) + ' ' + t('chart.legendNear') && !note.hidden, note.textContent);
    check('a change stopped at the run limit has an outline of its own colour, its mark filled', m.pointBorderColor !== m.borderColor && m.pointBackgroundColor === m.borderColor);
    const tiedPool = (n) => { h2.update(buildHistory([{ ...rec('screen', 'free'), goal: 'profit', pools: [{ key: 'free', size: 3, contending: 1, paused: 0, tied: n, sortedBy: 'buyerNet', leaders: [row('a', fig({})), row('m', fig({ status: 'tied' }))] }] }]), { running: 'screen' }); return [note.textContent, built[0].data.datasets]; };
    const [one, sets] = tiedPool(1), [three] = tiedPool(3);
    check('a change tied with the best keeps a mark and a line of its own colour, not the grey dashes, and the note says it is about as good, not ruled out', one === t('chart.tiedProfitOne', { n: 1 }) && three === t('chart.tiedProfit', { n: 3 }) && /not ruled out/.test(three) && sets.length === 2 && sets[1].borderColor !== sets[0].borderColor && !(sets[1].borderDash ?? []).length && sets[1].pointBackgroundColor === sets[1].borderColor, JSON.stringify([one, three, sets.map((d) => [d.borderColor, d.borderDash])]));
    note = show([row('b', fig({ readingSeeds: 2, netLow: -500, netHigh: 600 }))]);
    check('a rough figure with a range asks for arrows where its bar is cut', built[0].data.datasets[0].errorBarStyle.arrows === true && built[0].data.datasets[0].errorBars[0].low === -500);
}
// Which rows are open: by itself the running (or last) stage's; after a click exactly the player's own; every stage for a search with no rows.
{
    const blank = shownCharts(history), history2 = buildHistory([recF('foods', 'Player 1:free'), recF('screen', 'free')]);
    check('shownCharts: an ended stage with nothing to draw has no button, and is named', blank.openable.length === 0 && blank.blank.join() === 'foods,screen');
    const none = shownCharts(buildHistory([recF('foods', 'Player 1:free'), { ...rec('greedy step 1', 'free'), pools: [] }]));
    check('shownCharts: a last stage with nothing to try leaves the one before it on show', none.show('foods') && !none.show('greedy step 1') && none.blank.length === 0);
    const s = shownCharts(history2), names = ['foods', 'screen'], shown = (x) => names.filter(x.show).join();
    check('shownCharts: only the last stage by itself, and both can be opened and closed', shown(s) === 'screen' && s.openable.join() === 'foods,screen' && s.opened.join() === 'screen');
    check('shownCharts: rows opened by hand are exactly the open ones: one, both or none', ['foods', 'foods,screen', ''].every((o) => { const x = shownCharts(history2, { open: new Set(o.split(',')) }); return shown(x) === o && x.opened.join() === o && x.openable.join() === 'foods,screen'; }));
    const replay = shownCharts(history2, { part: { stage: 'foods' } });
    check('shownCharts: a resumed search that replays an earlier stage shows that one', shown(replay) === 'foods' && replay.openable.join() === 'foods,screen');
    check('shownCharts: a loaded result shows every stage, with no buttons', shown(shownCharts(history2, { all: true })) === 'foods,screen' && shownCharts(history2, { all: true }).openable.length === 0);
    const grouped = shownCharts(buildHistory([recF('greedy step 1', 'free'), recF('greedy step 1 groups', 'free')]));
    check('shownCharts: a race over budget groups follows its stage', grouped.show('greedy step 1') && grouped.show('greedy step 1 groups') && grouped.openable.join() === 'greedy step 1');
    const cut = shownCharts(history2, { endedByUser: { drinks: 0, foods: 2 } });
    check('shownCharts: a stage the user ended before its first round has no button, and is named as one with no chart', cut.openable.join() === 'foods,screen' && cut.noChart.join() === 'drinks');
    const rows = [{ stage: 'foods', state: 'done', tried: true }, { stage: 'drinks', state: 'done', tried: true }, { stage: 'screen', state: 'done', tried: true }, { stage: 'confirmation', state: 'done', tried: true }];
    check('shownCharts: a done row with no record at all is an older runner\'s: named, with nothing to open; one the user ended early, one with nothing to try and one that waits are not', shownCharts(history2, { parts: rows, endedByUser: { drinks: 0 } }).old.join() === 'confirmation' && shownCharts(history2, { parts: rows.map((r) => ({ ...r, tried: r.stage !== 'drinks', state: r.stage === 'confirmation' ? 'waiting' : 'done' })) }).old.length === 0 && !shownCharts(history2, { parts: rows }).openable.includes('confirmation'));
    const back = shownCharts(history2, { parts: rows.map((r) => ({ ...r, state: r.stage === 'foods' ? 'done' : 'waiting' })) });
    check('shownCharts: a resumed search has not come back to a stage yet: its row waits, so its old rounds are not on show', back.openable.join() === 'foods' && shown(back) === '');
    host.update(history2, { running: 'screen', ended: () => false, show: s.show });
    check('the host draws only the stages it is told to show', container.childNodes.map((x) => x.dataset.stage).join() === 'screen');
}

// The part on show while a search runs: charts, list and chips all follow panel.mjs partOnShow, on the rows the search's own tracker makes (tools/whatif/progress.mjs).
{
    const { partOnShow, partStage, roundOnShow, renderNoRound, renderProgress } = await import(pathToFileURL(path.join(root, 'src/whatif/panel.mjs')).href);
    const { partRecord } = await import(pathToFileURL(path.join(root, 'tools/whatif/rowfigures.mjs')).href);
    const { createParts } = await import(pathToFileURL(path.join(root, 'tools/whatif/progress.mjs')).href);
    const words = JSON.parse(fs.readFileSync(path.join(root, 'locales/en/common.json'), 'utf8')).whatIf;
    const w = (key, o = {}) => { const s = key.split('.').reduce((x, k) => x?.[k], words); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => o[k]) : key; };
    const foods = [{ ...recF('foods', 'Player 1:free'), round: 1 }, { ...recF('foods', 'Player 1:free'), round: 2 }], race = (stage, o = {}) => ({ stage, round: 1, phase: 'search', stageRuns: 5, ...o });
    // The search so far as a list of progress messages; what the window then shows of `records`, the last of them also the latest round record.
    const scene = (messages, { records = foods, round = records[records.length - 1], endedByUser = {}, open = null, firstLook = null } = {}) => {
        const tracker = createParts({ stages: [{ k: 1, h: 10 }], maxSteps: 3, kinds: ['foods', 'drinks'], loadouts: 1, loadoutPlayers: ['Ann'] });
        let parts; for (const m of messages) parts = tracker.sync(m);
        const status = { state: 'running', progress: { ...messages[messages.length - 1], parts } }, part = partOnShow(status), h = buildHistory(records, { firstLook });
        const s = shownCharts(h, { part, open, endedByUser, parts: parts.map((r) => ({ stage: partStage(r), state: r.state, tried: r.candidates !== 0 })) }), html = renderProgress(status, w, null, false, null, s);
        return { part: part?.stage, charts: h.stages.map((x) => x.stage).filter(s.show).join(), list: roundOnShow(round, part)?.stage ?? null, line: roundOnShow(round, part) ? '' : renderNoRound(part, w).replace(/<[^>]+>/g, ''),
            buttons: [...html.matchAll(/data-whatif-chart="([^"]*)" aria-expanded="(\w+)"/g)].map((m) => m[1] + (m[2] === 'true' ? '*' : '')).join(), notes: [...html.matchAll(/data-no-chart>([^<]*)</g)].map((m) => m[1]).join() };
    };
    const is = (name, got, want) => check(name, Object.entries(want).every(([k, v]) => got[k] === v), JSON.stringify(got));
    const foodsDone = [race('foods'), race('foods', { stageEnded: 'foods' })], drinksCut = [...foodsDone, race('drinks'), race('drinks', { stageEnded: 'drinks', stageSkipped: true })];
    is('foods run: their chart and their list', scene([race('foods')]), { charts: 'foods', list: 'foods', line: '', buttons: 'foods*' });
    is('foods ended, drinks run with no record: no chart, no list of the foods, one line that no run is in under the open row, and the foods have their button', scene([...foodsDone, race('drinks')], { endedByUser: { foods: 2 } }), { charts: '', list: null, line: 'Best drinks · Waiting for the first run.', buttons: 'foods,drinks*' });
    const look = { ...rec('drinks', 'Player 1:free'), provisional: true };
    is('foods ended, drinks in their first look: the drinks alone', scene([...foodsDone, race('drinks')], { round: look, firstLook: look }), { charts: 'drinks', list: 'drinks', line: '', buttons: 'foods,drinks*' });
    is('the foods\' chart opened from its button stands while the drinks run', scene([...foodsDone, race('drinks')], { open: new Set(['foods']) }), { charts: 'foods', list: null, buttons: 'foods*,drinks' });
    is('drinks ended before their first round, the next part not started: nothing of the foods, no line, no button for the drinks, their row says why', scene(drinksCut, { endedByUser: { drinks: 0 } }), { part: 'drinks', charts: '', list: null, line: '', buttons: 'foods', notes: 'Best drinks: ended before its first round finished, so there is no chart.' });
    is('a message of no part of its own (the loadouts\' inputs) changes nothing', scene([...drinksCut, { stage: 'loadout inputs' }], { endedByUser: { drinks: 0 } }), { part: 'drinks', charts: '', list: null, line: '', buttons: 'foods' });
    is('foods and drinks ended, a loadout part runs with no record: the line, under its own name', scene([...drinksCut, race('loadout sets 1')], { endedByUser: { drinks: 0 } }), { part: 'loadout sets 1', charts: '', list: null, line: 'Ann: every loadout, same level · Waiting for the first run.', buttons: 'foods,loadout sets 1*' });
    is('the same with a record: its own chart and list', scene([...drinksCut, race('loadout sets 1')], { records: [...foods, recF('loadout sets 1', 'all')], endedByUser: { drinks: 0 } }), { charts: 'loadout sets 1', list: 'loadout sets 1', line: '', buttons: 'foods,loadout sets 1*' });
    is('the foods\' picks are checked: the foods stay', scene([...foodsDone, { stage: 'confirming picks', checkingStage: 'foods', picksPlanned: 16, picksDone: 2 }]), { charts: 'foods', list: 'foods', line: '', buttons: 'foods*' });
    is('the drinks\' picks are checked: the drinks stay, not the foods', scene([...foodsDone, race('drinks'), race('drinks', { stageEnded: 'drinks' }), { stage: 'confirming picks', checkingStage: 'drinks', picksPlanned: 16, picksDone: 2 }], { records: [...foods, recF('drinks', 'Player 1:free')] }), { charts: 'drinks', list: 'drinks', buttons: 'foods,drinks*' });
    is('a race over budget groups is its stage\'s', scene([...drinksCut, race('screen')], { records: [...foods, rec('screen', 'free'), rec('screen groups', 'free')] }), { charts: 'screen,screen groups', list: 'screen groups', line: '' });
    is('the final check runs: no other part\'s charts or list, one line that its figures come at its end, and every row has its button', scene([...drinksCut, race('screen'), { stage: 'confirmation', runsPlanned: 16, runsDone: 1 }], { records: [...foods, recF('screen', 'free')] }), { charts: '', list: null, line: 'Final check of the whole set · ' + words.rows.atEnd, buttons: 'foods,screen,confirmation*' });
    is('the final check done, with its record: its own chart and list', scene([...drinksCut, race('screen'), { stage: 'confirmation', runsPlanned: 16, runsDone: 16 }], { records: [...foods, recF('screen', 'free'), partRecord('confirmation', 'profit', 0.99, [{ key: 'confirmation', col: 'gain', rows: [{ id: 'set', value: 50, error: 5, seeds: 16 }] }])] }), { charts: 'confirmation', list: 'confirmation' });
    check('no part decides once the search does not run, before a part has started, and with no parts', partOnShow({ state: 'stopped', progress: { parts: [{ kind: 'foods', state: 'running' }] } }) === null && partOnShow({ state: 'running', progress: { parts: [{ kind: 'foods', state: 'waiting' }] } }) === null && partOnShow({ state: 'running', progress: {} }) === null && roundOnShow(foods[0], null) === foods[0]);
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
