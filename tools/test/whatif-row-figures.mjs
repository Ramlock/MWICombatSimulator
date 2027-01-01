// Test: the figures the rows of Search progress open on (tools/whatif/rowfigures.mjs; src/whatif/partRows.mjs, history.mjs, chartView.mjs): how far a loadout stands behind the best one, the
// record of a part that is no race, and, on whole synthetic searches, that every row that ran has a chart and a list of its own and that an older runner's rows say so.
// Usage: node tools/test/run-tests.mjs whatif-row-figures.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { standBehind, partRecord } from '../whatif/rowfigures.mjs';
import { tMult } from '../whatif/rounds.mjs';
import { loadScenario, runSynthetic } from '../whatif/synthetic.mjs';
import { scenarioOf, PARTY, SLASH, SPECIALS } from './synthetic/loadout-scenario.mjs';
import { buildHistory, listRound } from '../../src/whatif/history.mjs';
import { poolModel } from '../../src/whatif/chartModel.mjs';
import { shownCharts } from '../../src/whatif/chartView.mjs';
import { partStage, ownStage, renderRounds, renderProgress } from '../../src/whatif/panel.mjs';
import { renderPartRows } from '../../src/whatif/partRows.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const words = JSON.parse(fs.readFileSync(path.join(root, 'locales/en/common.json'), 'utf8')).whatIf;
const t = (key, o = {}) => { const s = key.split('.').reduce((x, k) => x?.[k], words); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => o[k]) : '#' + key; };
const plain = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), near = (a, b) => Math.abs(a - b) < 1e-9;

// ---- How far behind the best: paired by seed, its margin at the coverage ----
{
    const rows = ['best', 'b', 'one', 'none'].map((id) => ({ id, reading: id === 'none' ? null : 1, readingSeeds: id === 'none' ? 0 : 4, seeds: id === 'none' ? 0 : 4, tooFew: id === 'none' }));
    const by = { best: { 1: 100, 2: 200, 3: 300 }, b: { 1: 90, 2: 170, 3: 280, 9: -1e9 }, one: { 2: 150 }, none: null };
    standBehind(rows, (id) => by[id], 0.99);
    const [best, b, one, none] = rows, m = tMult(0.99, 2) * Math.sqrt(100 / 3); // the differences -10, -30, -20
    check('behind: the best one stands at 0 with no margin', best.behind === 0 && best.behindLow === null && best.behindHigh === null);
    check('behind: the mean difference over the seeds both ran, never another seed, with its margin', near(b.behind, -20) && near(b.behindLow, -20 - m) && near(b.behindHigh, -20 + m), JSON.stringify(b));
    check('behind: one seed in common has a figure and no margin; a row with no run has neither', one.behind === -50 && one.behindLow === null && !('behind' in none), JSON.stringify([one, none]));
    check('behind: nothing is set where no row has a figure', (() => { const x = [{ id: 'none', reading: null, tooFew: true }]; standBehind(x, () => ({}), 0.99); return !('behind' in x[0]); })());
}

// ---- The record of a part that is no race ----
{
    const r = partRecord('confirmation', 'profit', 0.99, [{ key: 'confirmation', rows: [{ id: 'set', value: 50, error: 5, seeds: 16 }, { id: 'buyer:Ann', player: 'Ann', value: 7, pm: 2, seeds: 16 }, { id: 'x', status: 'noSeller', missing: '/abilities/heal' }] }, { key: 'empty', rows: [] }]);
    const [set, buyer, x] = r.pools[0].leaders, m = tMult(0.99, 15) * 5;
    check('part record: marked as one, one round, no pool with no row', r.part === true && r.round === 1 && r.pools.length === 1 && r.pools[0].size === 3);
    check('part record: a margin from the error of the mean, or the margin as given', near(set.low, 50 - m) && near(set.high, 50 + m) && buyer.low === 5 && buyer.high === 9);
    check('part record: a row with no figure says so and keeps its reason', x.tooFew === true && x.value === null && x.low === null && x.seeds === 0 && x.status === 'noSeller');
    const list = plain(renderPartRows(r, t, null, 'Final check'));
    check('part list: the set, each buyer, their margins and their runs, and the reason in words', list.includes(words.rows.set) && list.includes(t('rows.buyer', { player: 'Ann' })) && (list.match(/±/g) || []).length === 2 && /16/.test(list) && !/#\w/.test(list) && !/undefined|NaN/.test(list), list);
    const again = buildHistory([r, partRecord('confirmation', 'profit', 0.99, [{ key: 'confirmation', rows: [{ id: 'set', value: 60, error: 5, seeds: 32 }] }])]);
    check('part history: a later record of the same part takes the earlier one\'s place', again.stages.length === 1 && again.stages[0].rounds === 1 && JSON.stringify(again).includes('60') && poolModel(again.stages[0].pools[0]).mode !== 'empty' && again.stages[0].pools[0].toBeat.length === 0 && poolModel(again.stages[0].pools[0]).sides === true && poolModel(again.stages[0].pools[0]).xMax === again.stages[0].pools[0].latest.length + 0.5, JSON.stringify(again.stages.map((s) => [s.stage, s.rounds])));
}

// ---- A stage whose changes all went out: the last round that had some ----
{
    const row = (id, status = 'contending') => ({ id, desc: id, player: 'Ann', status, seeds: 8, readingSeeds: 8, tooFew: false, reading: 10, low: 5, high: 15, buyerNet: 10, netLow: 5, netHigh: 15 });
    const rec = (round, pools) => ({ stage: 'drinks', round, race: 1, candidates: { contending: 0, paused: 0 }, pools: Object.entries(pools).map(([key, leaders]) => ({ key, size: 4, contending: leaders.length, paused: 0, sortedBy: 'buyerNet', leaders })) });
    const recs = [rec(1, { 'Ann:free': [row('a'), row('b')], 'Bob:free': [row('x')] }), rec(2, { 'Ann:free': [row('a', 'refuted')], 'Bob:free': [row('x'), row('y')] }), rec(3, { 'Bob:free': [row('y')] })], is = (s) => s === 'drinks';
    const l = listRound(recs, is), [ann, bob] = l.pools, h = buildHistory(recs).stages[0].pools, live = buildHistory(recs, { running: 'drinks' }).stages[0].pools;
    check('ended: the list keeps each pool as it last held a change, and says the round', l.round === 3 && ann.leaders.map((x) => x.id).join() === 'a,b' && ann.from === 1 && ann.contending === 0 && bob.leaders.map((x) => x.id).join() === 'y' && !('from' in bob), JSON.stringify(l.pools));
    check('ended: its chart shows the same changes as its list', h[0].latest.map((x) => x.id).join() === 'a,b' && h[1].latest.map((x) => x.id).join() === 'y' && poolModel(h[0]).mode !== 'empty');
    check('while it runs the chart follows the last round alone', live[0].latest.length === 0);
    const html = plain(renderRounds(l, t, null));
    check('ended: the pool of an earlier round has its round in words', html.includes(t('rows.fromRound', { n: 1 })) && !html.includes(t('rows.fromRound', { n: 3 })) && html.split(t('rows.over')).length >= 3, html);
    check('ended: nothing in it reads measuring or ruled out (a change that was picked left the race too), and the head counts what the pools do', !html.includes(t('progress.col.dropped')) && !html.includes(t('rounds.state.measuring')) && l.candidates.contending === 1, html);
    check('ended: no record, no list', listRound([], is) === null && listRound(recs, (s) => s === 'foods') === null);
}

// ---- Whole searches: every row that ran ----
const base = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json')), gains = Object.fromEntries([...SLASH, ...SPECIALS].map((a, i) => [a, 20000 + 9000 * i]));
for (const [name, sc, opts, kinds] of [
    ['foods, drinks and gear', { ...base, request: { ...base.request, levers: ['foods', 'drinks', 'equip'] } }, { maxSteps: 2 }, ['foods', 'drinks', 'step', 'confirmation']],
    ['loadouts of two players', scenarioOf(PARTY, gains, { sd: 20000 }), { players: 'Sword,Mage', budgets: 'Sword=1000000000,Mage=1000000000', loadoutRuns: 4, loadoutKeep: 5 }, ['loadout-sets', 'loadout-final']],
    ['gear that gains nothing', { ...base, effects: [], request: { ...base.request, levers: ['equip'] } }, { maxSteps: 1 }, ['screen']],
]) {
    let parts = [];
    const log = console.log; console.log = () => {};
    const run = await runSynthetic(sc, opts, { onProgress: (p) => { if (p.parts) parts = structuredClone(p.parts); } });
    console.log = log;
    const records = run.rounds.filter((r) => !r.provisional), asRows = parts.map((r) => ({ stage: partStage(r), state: r.state, tried: r.candidates !== 0 }));
    const s = shownCharts(buildHistory(records), { parts: asRows }), ran = parts.filter((r) => r.state === 'done' && r.candidates !== 0);
    check(`${name}: the search has the rows the test is about`, kinds.every((k) => ran.some((r) => r.kind === k)), JSON.stringify(parts.map((r) => [r.kind, r.state])));
    const shut = ran.filter((r) => !s.openable.includes(partStage(r)) && !s.blank.includes(partStage(r)) && !s.noChart.includes(partStage(r))).map(partStage);
    check(`${name}: every row that ran opens, or says why not (${s.openable.length} open: ${s.openable.join(', ')})`, shut.length === 0 && s.old.length === 0, JSON.stringify([shut, s.old]));
    const bad = [];
    for (const stage of s.openable) {
        const own = records.filter((r) => ownStage(r.stage) === stage), last = own[own.length - 1], html = last.part ? renderPartRows(last, t, null, stage) : renderRounds(last, t, null), h = buildHistory(records).stages.filter((x) => ownStage(x.stage) === stage);
        const ids = new Set(own.flatMap((r) => r.pools.flatMap((p) => p.leaders.map((l) => l.id)))), models = h.flatMap((x) => x.pools.map((p) => poolModel(p)));
        if (!html.includes(`data-list-stage="${stage}"`) || !/<tr [^>]*data-cand/.test(html)) bad.push(stage + ': no list');
        // (loadouts that could not be measured have a reason in the list and nothing to draw)
        if (!models.some((m) => m.column.length || m.datasets.length) && !(last.part && last.pools.every((p) => p.leaders.every((l) => l.tooFew && l.status)))) bad.push(stage + ': no chart');
        if (models.some((m) => [...m.column, ...m.datasets].some((c) => !ids.has(c.id)))) bad.push(stage + ': a change of another row');
        if (/#\w+\.|undefined|NaN/.test(plain(html))) bad.push(stage + ': ' + plain(html).slice(0, 200));
    }
    check(`${name}: each has a chart and a list with rows, of its own changes alone`, bad.length === 0, bad.join('; '));
    const several = records.filter((r) => !r.part && /^loadout/.test(r.stage));
    if (several.length) check('loadouts: in every round one stands at 0 and no figure of the common level is a gain', several.every((r) => r.pools.every((p) => { const with_ = p.leaders.filter((l) => Number.isFinite(l.behind)); return !with_.length || (with_[0].behind === 0 && with_.length === p.leaders.filter((l) => !l.tooFew).length); })));
    // The same search from a runner of before this: no record of a part that is no race, nothing of how far behind.
    const before = records.filter((r) => !r.part), o = shownCharts(buildHistory(before), { parts: asRows }), lost = ran.map(partStage).filter((x) => x !== null && !before.some((r) => ownStage(r.stage) === x));
    const html = renderProgress({ state: 'done', progress: { parts } }, t, null, false, null, o);
    if (!lost.length) continue; // it had races alone
    check(`${name}, an older runner: each row it sent no figures for says to download the runner again, and has no button (${lost.join(', ')})`, lost.every((x) => o.old.includes(x) && !o.openable.includes(x)) && html.split('data-old-runner').length - 1 === lost.length && html.includes(words.rows.old), JSON.stringify([lost, o.old]));
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
