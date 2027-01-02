// The What-if window's live chart: one block per stage and pool, drawn with Chart.js (the page's global, or `opts.Chart`) from the history (history.mjs) through the pure model
// (chartModel.mjs). The ± bars, the bands and the faded ends are the shared base's plugin (src/charts/base.mjs); this file adds the reference levels, the pulse on a bar whose
// candidate has a run in flight, the slide of the axis, the hover (one line isolated, its table row marked through `onHover`) and the click (`onPick`). Output only.
import { THEME, darkAxis, errorBarsPlugin, withAlpha } from '../charts/base.mjs';
import { poolModel, columnLayout, EMPTY_AXIS, paybackTicks } from './chartModel.mjs';
import { FIGURE_MIN_SEEDS } from './figure.mjs';
import { PAID_COLS } from './history.mjs';
import { ownStage } from './panel.mjs';

const SLIDE_MS = 350, PULSE_MS = 1300, CHART_HEIGHT = 280;
// The column marks: a rough figure (few runs) is a ring filled with the chart's own background (.whatif-chart-box), a change stopped at the run limit a dot with an amber outline.
const BACK = '#16181c', AMBER = '#f0c060';

// The reference levels (0, the round's to-beat level and the player's limit), drawn under the lines, each with a small label on its left; and the separator before the right-edge column.
// A level's label baseline (text drawn upward from it, 11 px font): over its line, or under it when that would overlap a label already drawn (within 13 px), be crossed by the line of another level (`lines`, their pixels) or leave the area.
export const LABEL_H = 13;
export function levelLabelY(py, taken, area, lines = []) {
    const clear = (ly) => ly - LABEL_H + 2 >= area.top && ly <= area.bottom && taken.every((t) => Math.abs(t - ly) >= LABEL_H);
    const uncrossed = (ly) => clear(ly) && lines.every((l) => l <= ly - LABEL_H + 2 || l >= ly);
    const above = py - 2, below = py + LABEL_H;
    return uncrossed(above) ? above : uncrossed(below) ? below : clear(above) ? above : clear(below) ? below : taken.length ? Math.max(...taken) + LABEL_H : above;
}
const levelsPlugin = {
    id: 'whatifLevels',
    beforeDatasetsDraw(chart) {
        const v = chart.$view, area = chart.chartArea, y = chart.scales.y, x = chart.scales.x;
        if (!v || !y || !x) return;
        const ctx = chart.ctx;
        ctx.save(); ctx.beginPath(); ctx.rect(area.left, area.top, area.right - area.left, area.bottom - area.top); ctx.clip();
        ctx.font = '11px sans-serif'; ctx.textBaseline = 'bottom';
        const labels = []; // the baselines of the labels drawn so far: a label that would sit on another (two close levels) goes under its own line instead
        const lines = v.levels.map((lv) => y.getPixelForValue(lv.value));
        for (const [i, lv] of v.levels.entries()) {
            const py = lines[i];
            if (!(py >= area.top && py <= area.bottom)) continue;
            ctx.strokeStyle = lv.color; ctx.lineWidth = 1; ctx.setLineDash(lv.dash); ctx.beginPath(); ctx.moveTo(area.left, py); ctx.lineTo(area.right, py); ctx.stroke();
            if (!lv.text) continue;
            const ly = levelLabelY(py, labels, area, lines);
            labels.push(ly);
            ctx.setLineDash([]); ctx.fillStyle = lv.color; ctx.fillText(lv.text, area.left + 4, ly);
        }
        if (Number.isFinite(v.sepX)) {
            const px = x.getPixelForValue(v.sepX);
            ctx.setLineDash([2, 4]); ctx.strokeStyle = THEME.grid; ctx.beginPath(); ctx.moveTo(px, area.top); ctx.lineTo(px, area.bottom); ctx.stroke();
        }
        ctx.restore();
    },
    // The pulse: a ring that grows and fades around the figure mark of each column bar whose candidate has a run in flight.
    afterDatasetsDraw(chart) {
        const v = chart.$view;
        if (!v || !v.pulse.size) return;
        const phase = (Date.now() % PULSE_MS) / PULSE_MS, ctx = chart.ctx;
        chart.data.datasets.forEach((ds, i) => {
            if (!ds.column || !v.pulse.has(ds.id)) return;
            const el = chart.getDatasetMeta(i).data[0];
            if (!el || el.skip) return;
            ctx.save(); ctx.strokeStyle = withAlpha(ds.color, 0.85 * (1 - phase)); ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(el.x, el.y, 4 + 7 * phase, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        });
    },
};

// A caption for a figure with its range (the tooltip text): the page's number writer `format`. `round`: null for a figure of a row without rounds.
const tipOf = (t, format, round, value, low, high) => (round === null ? format(value) + (Number.isFinite(low) && Number.isFinite(high) ? ` [${format(low)}, ${format(high)}]` : '') : Number.isFinite(low) && Number.isFinite(high)
    ? t('chart.tipFigure', { value: format(value), low: format(low), high: format(high), round }) : t('chart.tipFigureOne', { value: format(value), round }));

// What the chart says of the changes that count as tied with the best (history.mjs `tied`).
const tiedNote = (tied, t) => (tied ? t('chart.tied' + { profit: 'Profit', figure: 'Figure', runs: 'Runs' }[tied.by] + (tied.n === 1 ? 'One' : ''), { n: tied.n }) : '');

// The player's limit as levels: one amber dashed line with its value; in a pool of several players whose limits differ, one at the lowest and one at the highest, named once.
const LIMIT_LINE = 'rgba(255, 193, 7, 0.9)', TO_BEAT_LINE = 'rgba(222, 226, 230, 0.6)';
export function limitLevels(limit, t, format) {
    if (!limit) return [];
    const line = (value, text) => ({ value, text, color: LIMIT_LINE, dash: [5, 4] }), short = (v) => format(Number(v.toPrecision(3)));
    return limit.low === limit.high ? [line(limit.high, t('chart.limit') + ' ' + short(limit.high))] : [line(limit.high, t('chart.limits') + ' ' + short(limit.low) + ' – ' + short(limit.high)), line(limit.low, '')];
}

// The Chart.js datasets of a model: the lines (worst first), then one single-point dataset per column bar (its ± is the bar). `plotPx`: the plot's width estimate.
export function datasetsOf(model, { t, format, labelOf, layout }) {
    const out = model.datasets.map((d) => {
        const last = d.data.length - 1, color = d.dim ? withAlpha(d.color, 0.18) : d.color;
        return {
            type: 'line', id: d.id, label: labelOf({ id: d.id, label: d.label, player: d.player }), data: d.data, borderColor: color, backgroundColor: color, borderWidth: d.width, tension: 0, spanGaps: true,
            borderDash: d.out ? [4, 4] : [], pointRadius: d.data.map((_, i) => (i === last && !d.out ? 2.5 : 0)), pointHoverRadius: 4, pointHitRadius: 8,
            segment: { borderDash: (c) => (d.dashTo[c.p1DataIndex] ? [3, 4] : undefined) },
            errorBand: d.band && !d.dim ? d.band : undefined, errorBandColor: withAlpha(d.color, 0.1),
            tips: d.data.map((p, i) => tipOf(t, format, p.x, p.y, d.band?.[i]?.low, d.band?.[i]?.high)),
        };
    });
    model.column.forEach((c, i) => {
        if (!Number.isFinite(c.value)) return;
        const hover = model.hover, dim = hover !== null && hover !== c.id, color = dim ? withAlpha(c.color, 0.25) : c.color;
        // A payback range open above has no upper end: the bar runs off the top of the chart.
        const high = c.openHigh && model.axis ? model.axis.max + (model.axis.max - model.axis.min) * 10 : c.high;
        out.push({
            type: 'line', id: c.id, column: true, color: c.color, label: labelOf({ id: c.id, label: c.desc, player: c.player }), data: [{ x: layout.xs[i], y: c.value }], showLine: false, pointRadius: c.rough || c.near ? 4 : 3, pointHoverRadius: 5, pointHitRadius: 8, pointBorderWidth: c.rough ? 1.5 : c.near ? 2 : 1,
            borderColor: color, backgroundColor: color, pointBorderColor: c.near ? withAlpha(AMBER, dim ? 0.25 : 1) : color, pointBackgroundColor: c.rough ? BACK : color, errorBars: [Number.isFinite(c.low) && Number.isFinite(high) ? { low: c.low, high } : null], errorBarStyle: { color, width: 1.5, cap: 3, ...(c.rough ? { hollow: BACK, arrows: true } : {}) },
            tips: [tipOf(t, format, model.sides ? null : model.latestRound, c.value, c.low, c.openHigh ? NaN : c.high)],
        });
    });
    return out;
}

// Puts `kids` in `parent` in that order; a parent that already holds exactly them is left alone (a canvas moved in the DOM is laid out again).
// Which stages of a chart history have ended (their chart says no figure is to come): any stage but the running one while the search runs (stages run
// in order), every stage of a finished search, and every stage before the last of a stopped one (the last may run on after Resume).
// history: buildHistory's result; running: the stage that runs now (or null); live: the search runs; done: the search has finished. Returns stage -> bool.
export function endedStages(history, { running = null, live = false, done = false } = {}) {
    const last = history.stages[history.stages.length - 1]?.stage;
    return (stage) => stage !== running && (live || done || stage !== last);
}

// Which rows of Search progress are open (each with its own chart and list), and what the others have to open. By itself one row is open: the part on show (`part`, panel.mjs partOnShow), also
// while it has no figure yet; with no such part (nothing runs) the last race that tried something. `open`: null for that, or the Set of stage names the player opened by hand: then exactly those.
// `parts`: the rows, [{ stage, state, tried (it had something to try) }]; a done one that sent no record at all is an older runner's (`old`). `all`: every stage (a search with no rows to open).
// endedByUser: result.endedByUser (a stage ended before its first round finished has nothing to open).
// Returns { show: stage -> bool, openable: the stage names a row can open, in order, opened: the ones that are open, noChart: the stages ended before their first round finished,
// blank: the ended ones whose every change was ruled out before it had a figure, old, now: the stage that is open by itself }.
export function shownCharts(history, { part = null, open = null, all = false, endedByUser = {}, parts = [] } = {}) {
    const noChart = Object.keys(endedByUser || {}).filter((k) => endedByUser[k] === 0 && !history.stages.some((s) => ownStage(s.stage) === k && s.rounds > 0));
    const tried = history.stages.filter((s) => s.pools.some((p) => p.lines.length || p.latest.length)), names = (list) => [...new Set(list.map((s) => ownStage(s.stage)))];
    const ran = tried.filter((s) => s.rounds > 0), drawn = names(ran.filter((s) => s.part || s.pools.some((p) => p.old || p.noPayback || poolModel(p).mode !== 'empty'))), blank = names(ran).filter((n) => !drawn.includes(n));
    const now = part ? part.stage : names(tried.filter((s) => !s.part)).pop() ?? names(tried).pop() ?? noChart[noChart.length - 1];
    if (all) return { show: (stage) => names(tried).includes(ownStage(stage)) || noChart.includes(ownStage(stage)), openable: [], opened: [], noChart: [], blank: [], old: [], now };
    // A row that waits has nothing to open, also while a resumed search has yet to come back to it.
    const canOpen = (n) => !parts.length || parts.some((r) => r.stage === n && !['waiting', 'skipped'].includes(r.state));
    const openable = [...drawn.filter(canOpen), ...(part && part.stage !== null && part.row?.state === 'running' && !drawn.includes(part.stage) ? [part.stage] : [])], opened = open ? openable.filter((n) => open.has(n)) : openable.filter((n) => n === now);
    const old = !history.stages.length ? [] : parts.filter((r) => r.stage !== null && r.state === 'done' && r.tried && r.stage !== part?.stage && !history.stages.some((s) => ownStage(s.stage) === r.stage) && !noChart.includes(r.stage)).map((r) => r.stage);
    return { show: (stage) => opened.includes(ownStage(stage)), openable, opened, noChart, blank, old, now };
}

const setChildren = (parent, kids) => { if (parent.childNodes.length !== kids.length || kids.some((k, i) => parent.childNodes[i] !== k)) parent.replaceChildren(...kids); };

// The host: `container` gets one block per stage and pool, kept across updates (a canvas is never recreated while its pool is shown).
// opts: { t, format (a gain), formatPayback (days, in the unit every payback is shown in), stageLabel(stage), labelOf({ id, label (the candidate's desc), player }) (the shown text), onHover(id|null), onPick(id), onPaidCol(col) (a press of the switch over a paid
// pool's chart: the caller builds the history again with that column), Chart (default: the global) }.
export function createChartHost(container, opts) {
    const { t } = opts, stages = new Map(), blocks = new Map();
    const ChartCtor = () => opts.Chart || globalThis.Chart;
    const labelOf = (d) => (opts.labelOf ? opts.labelOf(d) : d.label ?? d.id);

    function build(block) {
        const ctx = block.canvas.getContext('2d'), Chart = ChartCtor();
        try { block.chart = new Chart(ctx, {
            type: 'line', data: { datasets: [] }, plugins: [errorBarsPlugin, levelsPlugin],
            options: {
                animation: false, maintainAspectRatio: false, responsive: true, parsing: false, normalized: true,
                interaction: { mode: 'nearest', intersect: true },
                layout: { padding: { right: 6 } },
                plugins: { legend: { display: false }, tooltip: { callbacks: { title: (items) => items[0]?.dataset.label ?? '', label: (item) => item.dataset.tips?.[item.dataIndex] ?? '' } } },
                scales: { x: { type: 'linear', ...darkAxis({ title: t('chart.round') }), ticks: { color: THEME.text, precision: 0, callback: (v) => (block.names ? block.names[v - 1] ?? '' : Number.isInteger(v) && v <= (block.xMax ?? Infinity) ? v : '') } }, y: darkAxis({}) },
                onHover: (event, els) => {
                    const id = els.length ? block.chart.data.datasets[els[0].datasetIndex]?.id ?? null : null;
                    event.native?.target && (event.native.target.style.cursor = id ? 'pointer' : 'default');
                    // Chart.js replays its last pointer event after every update(): once the pointer has left, that replayed event (the same native event) must not isolate the line again.
                    if (event.native && event.native === block.leftWith) return;
                    block.leftWith = null; block.lastNative = event.native ?? null;
                    if (id !== block.hover) { block.hover = id; draw(block, false); opts.onHover?.(id); }
                },
                onClick: (event, els) => { const id = els.length ? block.chart.data.datasets[els[0].datasetIndex]?.id : null; if (id) opts.onPick?.(id); },
            },
        }); } catch (err) { Chart.getChart?.(block.canvas)?.destroy(); block.chart = null; throw err; } // a half-built chart must not keep the canvas
        // Chart.js calls onHover only inside the plot area: the pointer leaving the canvas (or the page's box around it) clears the isolation here.
        const leave = () => { block.leftWith = block.lastNative; if (block.hover !== null) { block.hover = null; draw(block, false); opts.onHover?.(null); } };
        for (const type of ['mouseleave', 'mouseout', 'pointerleave']) block.chart.canvas.addEventListener(type, leave);
        block.box.addEventListener('mouseleave', leave);
    }

    // Applies the block's pool (with its hover and flying set) to its chart. `slide`: the y axis moves to its new fit over a short time instead of jumping.
    function draw(block, slide) {
        const pool = block.pool, model = poolModel(pool, { hover: block.hover, flying: block.flying });
        const note = block.note, box = block.box;
        // Nothing to draw yet: the bare frame (axes, the 0 level) while figures are still to come, no chart at all once the stage has ended.
        const empty = model.mode === 'empty';
        box.hidden = empty && (block.ended || !!pool.old);
        note.textContent = [pool.col === 'behind' && !pool.old ? t('rows.behindNote') : '', pool.old ? t('rows.old') : empty && !pool.noPayback ? t(['gain', 'figure'].includes(pool.col) ? 'rows.unmeasured' : block.ended ? 'chart.noFiguresEnded' : 'chart.noFigures') : block.firstLook ? t('chart.firstLook') : '',
            model.column.some((c) => c.rough) ? t('chart.legendRough', { n: FIGURE_MIN_SEEDS }) : '', model.column.some((c) => c.near && Number.isFinite(c.value)) ? t('chart.legendNear') : '', tiedNote(pool.tied, t),
            pool.noPayback ? t(pool.noPayback === 1 ? 'chart.noPaybackOne' : 'chart.noPayback', { n: pool.noPayback }) : ''].filter(Boolean).join(' ');
        note.hidden = note.textContent === '';
        if (box.hidden) { block.pulseOff(); return; }
        if (empty) Object.assign(model, { axis: EMPTY_AXIS, xMin: 1, xMax: 2 });
        block.xMax = model.xMax; // read by the x axis' tick labels (also while the chart is being built)
        if (!block.chart) build(block);
        const payback = model.better === 'lower', format = payback ? opts.formatPayback : opts.format; // a paid pool's figures are paybacks (days)
        const chart = block.chart, plotPx = Math.max((box.clientWidth || 800) - 70, 200), sides = !!model.sides, layout = sides ? { xs: model.column.map((_, i) => i + 1), sepX: NaN, xEnd: model.xMax } : columnLayout(model.column.length, plotPx, model.xMin, model.xMax);
        const colored = model.column.filter((c) => Number.isFinite(c.value)).length;
        chart.$view = {
            xMax: model.xMax, sepX: colored ? layout.sepX : NaN, pulse: new Set(model.column.filter((c) => c.pulse).map((c) => c.id)),
            levels: [
                { value: 0, text: pool.col === 'behind' ? t('rows.best') : opts.format(0), color: THEME.zero, dash: [] },
                ...(Number.isFinite(model.toBeat) ? [{ value: model.toBeat, text: t('chart.toBeat') + ' ' + format(model.toBeat), color: TO_BEAT_LINE, dash: [2, 4] }] : []),
                ...limitLevels(model.limit, t, format),
            ],
        };
        // Under each figure of a row without rounds: its name, then the figure with its range, rounded for show (the tooltip has it whole).
        const short = (v) => format(Number(v.toPrecision(3)));
        block.names = sides ? model.column.map((c) => [labelOf({ id: c.id, label: c.desc, player: c.player }), ...(Number.isFinite(c.value) ? [short(c.value) + (Number.isFinite(c.low) && Number.isFinite(c.high) ? ` [${short(c.low)}, ${short(c.high)}]` : '')] : [])]) : null;
        chart.data.datasets = datasetsOf(model, { t, format, labelOf, layout });
        const x = chart.options.scales.x, y = chart.options.scales.y;
        x.min = model.xMin; x.max = colored ? layout.xEnd : model.xMax;
        x.title = { display: !pool.part, text: t('chart.round'), color: THEME.text }; // renewed on every draw, as the y title is: a language change redraws the chart
        x.afterBuildTicks = pool.part ? (axis) => { axis.ticks = (block.names ?? []).map((_, i) => ({ value: i + 1 })); } : undefined; x.ticks.autoSkip = !pool.part;
        x.ticks.stepSize = Math.max(1, Math.ceil((model.xMax - model.xMin) / 12)); x.ticks.includeBounds = false; // a tick per round (or every few), none at the column's odd end
        const title = (payback ? t('chart.paybackUp', { col: t('rounds.col.payback') }) : t({ buyerNet: 'col.buyerGain', behind: 'rows.behind', gain: 'rows.gain', figure: 'rows.figure' }[model.col] ?? 'col.partyGain'));
        const next = { min: model.axis.min, max: model.axis.max };
        y.reverse = model.reverse; y.title = { display: true, text: title, color: THEME.text };
        y.ticks = { color: THEME.text, includeBounds: false, callback: (v) => (v === 0 ? opts.format(0) : empty ? '' : format(v)) }; // a bare frame has no scale yet, only its 0
        y.afterBuildTicks = payback && !empty ? (axis) => { axis.ticks = paybackTicks(axis.min, axis.max).map((value) => ({ value })); } : undefined;
        const from = block.axis;
        block.axis = next;
        if (block.slideFrame) { cancelAnimationFrame?.(block.slideFrame); block.slideFrame = 0; }
        if (slide && from && (from.min !== next.min || from.max !== next.max) && typeof requestAnimationFrame === 'function') {
            const t0 = performance.now(), ease = (p) => 1 - (1 - p) ** 3;
            const step = (now) => {
                const p = Math.min((now - t0) / SLIDE_MS, 1), e = ease(p);
                y.min = from.min + (next.min - from.min) * e; y.max = from.max + (next.max - from.max) * e;
                chart.update('none');
                block.slideFrame = p < 1 ? requestAnimationFrame(step) : 0;
            };
            block.slideFrame = requestAnimationFrame(step);
        } else { y.min = next.min; y.max = next.max; chart.update('none'); }
        // The pulse needs a redraw every so often while some bar's candidate has a run in flight.
        if (chart.$view.pulse.size && !block.pulseTimer) block.pulseTimer = setInterval(() => block.chart?.draw(), 90);
        else if (!chart.$view.pulse.size) block.pulseOff();
    }

    // The switch over a paid pool's chart: one button per column (PAID_COLS), named as the table's columns are. Drawn again in place, so a button keeps its hover.
    const PAID_LABEL = { buyerNet: 'col.buyerGain', payback: 'rounds.col.payback' };
    function drawSwitch(block) {
        block.sw.hidden = !block.pool.paid;
        for (const b of block.sw.childNodes) {
            const on = b.dataset.whatifPaid === block.pool.col;
            b.textContent = t(PAID_LABEL[b.dataset.whatifPaid]); b.ariaPressed = String(on); b.className = 'btn btn-sm py-0 ' + (on ? 'btn-secondary' : 'btn-outline-light');
        }
    }

    function blockFor(stageEl, stage, pool) {
        const id = stage + '|' + pool.key;
        let block = blocks.get(id);
        if (block) return block;
        const el = document.createElement('div');
        el.className = 'whatif-chart'; el.dataset.stage = stage; el.dataset.pool = pool.key;
        const title = document.createElement('div'); title.className = 'small whatif-chart-title';
        const sw = document.createElement('div'); sw.className = 'btn-group whatif-chart-switch';
        for (const col of PAID_COLS) { const b = document.createElement('button'); b.type = 'button'; b.dataset.whatifPaid = col; b.addEventListener('click', () => opts.onPaidCol?.(col)); sw.append(b); }
        const head = document.createElement('div'); head.className = 'whatif-chart-head'; head.append(title, sw);
        const box = document.createElement('div'); box.className = 'whatif-chart-box'; box.style.height = CHART_HEIGHT + 'px';
        const canvas = document.createElement('canvas'); box.append(canvas);
        const note = document.createElement('div'); note.className = 'whatif-dim small whatif-chart-note'; note.hidden = true;
        el.append(head, box, note);
        block = { id, stage, key: pool.key, el, title, sw, box, canvas, note, chart: null, hover: null, flying: new Set(), axis: null, slideFrame: 0, pulseTimer: 0, pool, firstLook: false, pulseOff() { if (this.pulseTimer) { clearInterval(this.pulseTimer); this.pulseTimer = 0; } } };
        blocks.set(id, block);
        return block;
    }

    function dropBlock(block) {
        block.pulseOff(); if (block.slideFrame) cancelAnimationFrame?.(block.slideFrame);
        block.chart?.destroy(); block.el.remove(); blocks.delete(block.id);
    }

    return {
        // history: buildHistory's result. ctx: { running (the stage name that runs now, or null), ended (stage name -> true when the stage has ended), flying (candidate ids with a run in flight), endedByUser (result.endedByUser), show (stage name -> whether its chart is on screen, shownCharts; left out: all), place (stage name -> the element its charts stand in, or null for the container; left out: the container), around (stage name -> { before, after }, nodes drawn over and under its charts, after may be left out; left out: none) }.
        update(history, ctx = {}) {
            const flying = new Set(ctx.flying || []), wanted = new Set(), homes = new Map([[container, []]]);
            const rows = history.stages.map((s) => ({ ...s, note: null }));
            // A stage the user ended before its first round finished has no rounds: its note stands where its chart would, no canvas.
            for (const [stage, n] of Object.entries(ctx.endedByUser || {})) if (n === 0 && !rows.some((s) => s.stage === stage)) rows.push({ stage, pools: [], rounds: 0, firstLook: false, note: t('chart.noRounds', { stage: opts.stageLabel(stage) }) });
            for (const s of rows) {
                if (ctx.show && !ctx.show(s.stage)) continue;
                let stageEl = stages.get(s.stage);
                if (!stageEl) { stageEl = document.createElement('div'); stageEl.className = 'whatif-chart-stage'; stageEl.dataset.stage = s.stage; stageEl.append(Object.assign(document.createElement('div'), { className: 'whatif-chart-stagehead small' })); stages.set(s.stage, stageEl); }
                const head = stageEl.firstChild, running = ctx.running === s.stage;
                head.replaceChildren(); const b = document.createElement('b'); b.textContent = opts.stageLabel(s.stage); head.append(b);
                if (!s.part) head.append(' · ' + (s.rounds ? t(s.rounds === 1 ? 'chart.roundsOne' : 'chart.rounds', { n: s.rounds }) : '') + (running ? (s.rounds ? ' · ' : '') + t('chart.running') : ''));
                if (s.note) { head.textContent = s.note; head.className = 'whatif-chart-stagehead small whatif-dim'; } else head.className = 'whatif-chart-stagehead small';
                wanted.add(s.stage);
                const home = ctx.place?.(s.stage) ?? container;
                homes.set(home, [...(homes.get(home) ?? []), stageEl]);
                const around = ctx.around?.(s.stage); // { before, after }: the row's chips and its list, for a row whose list stands with its chart
                const kids = [head, ...(around ? [around.before] : [])];
                for (const pool of s.pools) {
                    const block = blockFor(stageEl, s.stage, pool);
                    if (block.pool.col !== pool.col) block.axis = null; // another column: its axis does not slide from the old one's
                    block.pool = pool; block.flying = running ? flying : new Set(); block.firstLook = s.firstLook; block.ended = !running && !!ctx.ended?.(s.stage);
                    block.title.textContent = (pool.player && pool.col !== 'behind' ? pool.player + ' · ' : '') + t('rounds.pool.' + (pool.col === 'behind' ? 'behind' : pool.kind));
                    drawSwitch(block);
                    const hadChart = !!block.chart;
                    draw(block, hadChart);
                    kids.push(block.el); wanted.add(block.id);
                }
                if (around?.after) kids.push(around.after);
                setChildren(stageEl, kids);
            }
            for (const [home, els] of homes) setChildren(home, els);
            for (const [stage, el] of [...stages]) if (!wanted.has(stage)) { el.remove(); stages.delete(stage); }
            for (const block of [...blocks.values()]) if (!wanted.has(block.id)) dropBlock(block);
        },
        // Marks the table row of the hovered candidate is main.js's; the host only reports the id.
        clear() { for (const block of [...blocks.values()]) dropBlock(block); stages.clear(); container.replaceChildren(); },
        redraw() { for (const block of blocks.values()) if (block.chart) draw(block, false); },
    };
}
