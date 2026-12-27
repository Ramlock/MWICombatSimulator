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
    addEventListener() {}
    getContext() { return { canvas: this }; }
}
globalThis.document = { createElement: (tag) => new El(tag) };
let built = [];
class FakeChart { constructor(ctx, cfg) { this.canvas = ctx.canvas; this.options = cfg.options; this.data = cfg.data; built.push(this); } update() {} draw() {} destroy() {} }

const { createChartHost, endedStages, shownCharts } = await import(pathToFileURL(path.join(root, 'src/whatif/chartView.mjs')).href);
const { buildHistory } = await import(pathToFileURL(path.join(root, 'src/whatif/history.mjs')).href);
const en = JSON.parse(fs.readFileSync(path.join(root, 'locales/en/common.json'), 'utf8')).whatIf.chart;
const t = (key, o = {}) => { const s = en[key.replace(/^chart\./, '')]; return s == null ? key : s.replace(/\{\{(\w+)\}\}/g, (_, k) => o[k]); };
const stillToCome = t('chart.noFigures', { n: 4 }), noneCame = t('chart.noFiguresEnded', { n: 4 });
check('the two notes exist in en and differ', !!en.noFiguresEnded && stillToCome !== noneCame, JSON.stringify([stillToCome, noneCame]));

// Two stages whose changes have no run yet: foods, then the screen (Change 1).
const row = (id, o = {}) => ({ id, desc: 'Magic ' + id, player: 'Player 1', cost: 0, status: 'waiting', seeds: 0, readingSeeds: 0, tooFew: true, reading: null, low: null, high: null, buyerNet: null, netLow: null, netHigh: null, payback: null, ...o });
const rec = (stage, key) => ({ round: 1, stage, simHours: 100, coverage: 0.99, candidates: { total: 2, contending: 2, paused: 0, refuted: 0, locked: 0 }, pools: [{ key, size: 2, contending: 2, paused: 0, sortedBy: 'buyerNet', leaders: [row('a'), row('b')] }] });
const history = buildHistory([rec('foods', 'Player 1:free'), rec('screen', 'free')]);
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
    note = show([row('b', fig({ readingSeeds: 2, netLow: -500, netHigh: 600 }))]);
    check('a rough figure with a range asks for arrows where its bar is cut', built[0].data.datasets[0].errorBarStyle.arrows === true && built[0].data.datasets[0].errorBars[0].low === -500);
}
// Which charts stand: the running (or last) stage's; an earlier one once its row's button opened it; all for a loaded result.
{
    const s = shownCharts(history), names = ['foods', 'screen'], shown = (x) => names.filter(x.show).join();
    check('shownCharts: only the last stage by itself, the earlier one can be opened', shown(s) === 'screen' && s.openable.join() === 'foods');
    check('shownCharts: an opened stage stands beside it, and its button stays', shown(shownCharts(history, { open: new Set(['foods']) })) === 'foods,screen' && shownCharts(history, { open: new Set(['foods']) }).openable.join() === 'foods');
    check('shownCharts: a resumed search that replays an earlier stage shows that one; a running part with no chart (confirming picks) leaves the last', shown(shownCharts(history, { running: 'foods' })) === 'foods' && shownCharts(history, { running: 'foods' }).openable.join() === 'screen' && shown(shownCharts(history, { running: 'confirming picks' })) === 'screen');
    check('shownCharts: a loaded result shows every stage, with no buttons', shown(shownCharts(history, { all: true })) === 'foods,screen' && shownCharts(history, { all: true }).openable.length === 0);
    const grouped = shownCharts(buildHistory([rec('greedy step 1', 'free'), rec('greedy step 1 groups', 'free')]));
    check('shownCharts: a race over budget groups follows its stage', grouped.show('greedy step 1') && grouped.show('greedy step 1 groups') && grouped.openable.length === 0);
    check('shownCharts: a stage the user ended before its first round has a button too', shownCharts(history, { endedByUser: { drinks: 0, foods: 2 } }).openable.join() === 'foods,drinks');
    host.update(history, { running: 'screen', ended: () => false, show: s.show });
    check('the host draws only the stages it is told to show', container.childNodes.map((x) => x.dataset.stage).join() === 'screen');
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
