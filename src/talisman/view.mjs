// What the Talisman planner window draws, as HTML text: the answer band, the talisman cards, the tables under them, the measurement's box. It works out no
// figure: every number comes from the answer (tools/talisman/plan/answer.mjs) or the measurement's progress. DOM-free, tested in Node (tools/test/talisman-window.mjs).
// x: { t(key, params) (this window's strings), item(hrid), line(id) (the game's names), limit, gain, savings, coinPerDay, rules, slots (of the belt worn),
//   linked (the game page tells the talismans by itself: live.mjs) }. A waiting roll is named by the game's own two buttons: Use New Roll and Keep Current.
import { numberHtml, percentHtml, unitOf } from '../numberFormat.js';
import { fit } from '../whatif/panel.mjs';
import { daysToPay } from '../../tools/talisman/plan/answer.mjs';
import { roundTime } from './model.mjs';

export const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const b = (html) => `<b>${html}</b>`;
// A figure, and its 99 % margin in the figure's own unit, rounded up.
const coin = (v, half) => { if (!(half > 0)) return numberHtml(v); const shown = fit(v, half), u = unitOf(shown); return `${numberHtml(shown)} ± ${numberHtml(half, '', { scale: u.base, decimals: u.decimals })}`; };
const days = (d, half, { t }) => (d === null ? esc(t('overTen')) : t('days', { n: numberHtml(Math.round(d)) + (half > 0 ? ` ± ${numberHtml(Math.ceil(half))}` : '') }));
const listed = (names, t) => (names.length > 1 ? names.slice(0, -1).join(t('roll.comma')) + t('roll.or') + names.at(-1) : names.join(''));
const many = (name, count) => (count > 1 ? `${count} × ${name}` : name);
const inline = (n, t) => b(esc(t('card.talisman', { n: n + 1 })));

export const button = (act, text, kind = 'primary') => `<button type="button" class="btn btn-${kind} btn-sm" data-tp="${act}">${esc(text)}</button>`;
export const band = (tone, big, lines) => `<div class="tp-band tp-${tone}" data-tp-band="${tone}"><div class="tp-big">${big}</div><div class="tp-say">${lines.filter(Boolean).map((l) => `<div>${l}</div>`).join('')}</div></div>`;
export function timeText(seconds, t) { const { h, min } = roundTime(seconds); return h ? (min ? t('time.hmin', { h, min }) : t('time.h', { h })) : t('time.min', { min }); }

// ---- the measurement ----
// m: { state: 'none' | 'starting' | 'running' | 'stopping' | 'stopped' | 'more' | 'failed', seconds (how long it may take, at most), progress?, error?, belt (one is worn), runner: null or the
// one line that says what to do, with its buttons (runnerLine) }. The band that stands where the answer would.
export function measureBand(m, { t }) {
    const time = () => t(m.belt ? 'measure.timeBelt' : 'measure.time', { time: b(esc(timeText(m.seconds, t))) });
    const act = (key) => m.runner ?? button('start', t(key));
    if (m.state === 'starting' || m.state === 'running' || m.state === 'stopping') {
        const p = m.progress, all = p ? p.runsDone + p.runsLeft : 0;
        const says = m.state === 'stopping' ? t('measure.stopping') : !p ? t('measure.starting') : [t('measure.round', { round: Math.min(p.round, p.rounds), rounds: p.rounds }), t('measure.runs', { done: numberHtml(p.runsDone), all: numberHtml(all) }), p.secondsLeft === null ? '' : t('measure.left', { time: esc(timeText(p.secondsLeft, t)) })].filter(Boolean).join(' · ');
        const bar = `<div class="progress whatif-progress tp-progress"><div class="progress-bar" style="width: ${all ? Math.round((100 * p.runsDone) / all) : 0}%"></div></div>`;
        return band('busy', esc(t('measure.runningBig')), [says, bar, m.state === 'running' ? button('stop', t('measure.stop'), 'secondary') : '']);
    }
    if (m.state === 'stopped') return band('busy', esc(t('measure.stoppedBig')), [t('measure.stopped'), time(), act('measure.goOn')]);
    if (m.state === 'failed') return band('wait', esc(t('measure.failedBig')), [esc(m.error), act('measure.goOn')]);
    if (m.state === 'more') return band('busy', esc(t('measure.moreBig')), [t('measure.more'), time(), act('measure.goOn')]);
    return band('busy', esc(t('measure.big')), [t('measure.what'), time(), act('measure.start')]);
}

// ---- the answer band ----
function pays(price, { t, savings, coinPerDay }) {
    const d = daysToPay(price, savings, coinPerDay), p = { price: b(numberHtml(price)) };
    return d === undefined ? t('step.costs', p) : d === 0 ? t('step.costsNow', p) : d === null ? t('step.costsNever', p) : t('step.costsIn', { ...p, n: numberHtml(d) });
}
// What a card's own step is called: "Reshaping Orb", "Add a line".
const actionName = (action, item, { t, item: name }) => (action === 'upgrade' ? esc(t('card.addLine')) : action === 'create' ? esc(t('card.make')) : action === 'unlock' ? esc(t('card.unlock')) : esc(name(item.item)));
const detail = (c, { t, line }) => [c.focus?.length ? t('step.focusOn', { lines: b(c.focus.map((id) => esc(line(id))).join(', ')) }) : '', c.bind !== undefined && c.talisman ? t('step.lock', { line: b(`${esc(line(c.talisman.lines[c.bind].id))} G${c.talisman.lines[c.bind].grade}`) }) : ''].filter(Boolean).join(' ');
const NO_ROLL = ['create', 'upgrade', 'bind', 'unlock'];

// belts: { rows, of } so far; a table still being worked out leaves its figure for later.
export function answerBand(a, x, belts) {
    const { t, limit, gain } = x, n = numberHtml(limit);
    if (a.kind === 'wait' && !a.slots) {
        const ready = belts && belts.rows.length === belts.of, best = ready ? belts.rows.filter((r) => r.days !== null).sort((p, q) => p.days - q.days)[0] : null;
        return band('wait', esc(t('wait.big')), [!ready ? t('wait.none', { limit: n }) : best ? t('wait.best', { days: b(days(best.days, best.margin, x)), limit: n }) : t('wait.never', { limit: n }), t('wait.buyWhen', { startAt: b(esc(t('watch.startAt'))) })]);
    }
    if (a.kind === 'wait') return band('wait', esc(t('wait.big')), [t('wait.noTalisman', { limit: n })]);
    if (a.kind === 'done') return band('done', esc(t('done.big')), [t('done.none', { limit: n }), t(gain === 'party' ? 'done.earnParty' : 'done.earn', { gain: b(coin(a.earns.profit, a.earns.margin)) })]);
    if (a.kind === 'keep') {
        const c = a.slots[a.slot];
        const then = c.action === 'stop' ? '' : t('keep.next', { step: b(actionName(c.action, c.item, x)) });
        return band(a.keep ? 'done' : 'wait', esc(t(a.keep ? 'keep.useNew' : 'keep.keepCurrent')), [t(a.keep ? 'keep.better' : 'keep.worse', { talisman: inline(a.slot, t) }), then]);
    }
    const s = a.step;
    if (s.action === 'belt') return band('step', esc(x.item(s.item)), [pays(s.price, x), a.plan ? t(gain === 'party' ? 'step.planParty' : 'step.plan', { cost: b(numberHtml(a.plan.cost)), gain: b(coin(a.plan.profit, a.plan.profitMargin)), limit: n }) : t('step.bigger', { limit: n })]);
    const c = a.slots[s.slot], where = { talisman: inline(s.slot, t) };
    const does = t(s.action === 'create' ? 'step.make' : s.action === 'upgrade' ? 'step.addLine' : s.action === 'unlock' ? 'step.unlock' : 'step.use', where);
    return band('step', s.item ? many(esc(x.item(s.item)), s.count) : actionName(s.action, null, x), [`${does} ${s.price > 0 ? pays(s.price, x) : ''} ${detail(c, x)}`, t(NO_ROLL.includes(s.action) ? (x.linked ? 'step.then' : 'step.typeThen') : x.linked ? 'step.thenRoll' : 'step.typeRoll')]);
}

// ---- the cards ----
const chip = (l, on, x, more = '') => `<span class="tp-chip${on ? ' tp-on' : ''}">${esc(x.line(l.id))} G${l.grade}${more}</span>`;
const chips = (lines, c, x, lock = -1) => `<div class="tp-chips">${lines.map((l, i) => chip(l, c.wanted.includes(l.id), x, i === lock ? ` · ${esc(x.t('card.locked'))}` : '')).join('')}</div>`;
function rollWhat(r, { t, line }) {
    const w = r.what, grades = w.grades ? listed(w.grades.map((g) => 'G' + g), t) : '';
    if (w.uniques?.length) return w.uniques.length <= 3 ? esc(listed(w.uniques.map((id) => line(id)), t)) : esc(t('roll.anyUnique'));
    if (w.kind === 'nothing better') return esc(t('roll.nothing'));
    if (w.kind === 'new line') return esc(t(w.wanted === true ? 'roll.newLineWanted' : w.wanted === false ? 'roll.newLineUnwanted' : 'roll.newLine', { grades }));
    return esc(t(r.rare ? 'roll.rare' : w.kind === 'wanted lines' ? 'roll.wanted' : w.kind === 'high grade, unwanted' ? 'roll.high' : 'roll.other'));
}
function rollDo(r, c, x) {
    const { t, rules } = x, itemOf = (a) => (rules.orbs[a] ? rules.orbs[a].item : a === 'bind' ? rules.bind.item : null);
    const names = r.then.filter((a) => a !== 'stop').map((a) => (itemOf(a) ? esc(x.item(itemOf(a))) : actionName(a, null, x))), stops = r.then.includes('stop');
    if (!r.keep) return t('do.keepCurrent', { orb: names[0] });
    const step = listed([...names, ...(stops ? [esc(t('do.stop'))] : [])], t);
    if (c.action === 'upgrade') return names.length ? step : esc(t('do.stopOnly'));
    return `<span class="whatif-gain">${names.length ? t('do.useNew', { step }) : esc(t('do.useNewStop'))}</span>`;
}
const table = (head, rows, cls = '') => `<table class="tp-table ${cls}"><thead><tr>${head.map(([text, num]) => `<th${num ? ' class="num"' : ''}>${text}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((cell, i) => `<td${head[i][1] ? ' class="num"' : ''}>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

// One talisman. held: the talisman as the game shows it now; first: the slot the band speaks of.
function card(c, held, first, x) {
    const { t } = x, i = c.slot, idle = c.action === 'stop' || c.action === 'leave empty', now = i === first;
    const badge = now ? ['primary', t('card.first')] : idle ? c.action === 'stop' ? ['success', t('card.done')] : ['secondary', t('card.empty')] : first === null ? ['secondary', t('card.later')] : ['secondary', t('card.after', { n: first + 1 })];
    const head = `<div class="tp-card-head"><span class="tp-h">${esc(t('card.title', { n: i + 1 }))}</span> <span class="badge bg-${badge[0]}">${esc(badge[1])}</span><button type="button" class="btn btn-link btn-sm tp-edit" data-tp="edit" data-slot="${i}">${esc(t('card.edit'))}</button></div>`;
    const lines = held ? chips(held.lines, c, x, held.lock) : `<div class="whatif-dim">${esc(t('card.emptySlot'))}</div>`;
    const roll = c.roll ? `<div class="tp-roll"><span class="whatif-dim">${esc(t('keep.waiting'))}</span> ${chips(c.roll.lines, c, x)}${x.linked ? '' : `<div class="tp-buttons">${button('used', t('keep.usedNew'), c.roll.keep ? 'success' : 'outline-light')} ${button('kept', t('keep.keptCurrent'), c.roll.keep ? 'outline-light' : 'success')}</div>`}</div>`.replaceAll('data-tp=', `data-slot="${i}" data-tp=`) : '';
    if (idle) return `<div class="tp-card${now ? ' tp-now' : ''}" data-tp-card="${i}">${head}${lines}${roll}${c.now.profit > 0 ? `<div class="whatif-dim">${t('card.perDay', { gain: coin(c.now.profit, c.now.margin) })}</div>` : ''}</div>`;
    const what = `${actionName(c.action, c.item, x)}${NO_ROLL.slice(0, 2).includes(c.action) ? ` · ${many(esc(x.item(c.item.item)), c.item.count)}` : ''}${c.price > 0 ? ` · ${numberHtml(c.price)}` : ''}`;
    const after = c.after.length ? `<div class="tp-h tp-sub">${esc(t(c.action === 'upgrade' ? 'card.afterLine' : 'card.afterRoll'))}</div>${table([[esc(t('card.get'))], [esc(t('card.chance')), true], [esc(t('card.do'))]], c.after.map((r) => [rollWhat(r, x), r.chance < 0.01 ? esc(t('roll.under')) : percentHtml(Math.round(r.chance * 1000) / 10), rollDo(r, c, x)]), 'tp-after')}` : '';
    return `<div class="tp-card${now ? ' tp-now' : ''}" data-tp-card="${i}">${head}${lines}${roll}<div class="tp-h tp-next">${what}</div>${detail(c, x) ? `<div>${detail(c, x)}</div>` : ''}<div class="whatif-dim">${t('card.fromHere', { cost: numberHtml(c.cost), gain: coin(c.profit, c.profitMargin) })}</div>${after}</div>`;
}
// The typing of one talisman's lines. draft: { slot, rows: [{ id, grade }], lock, pending: [..], error? }.
function editor(d, x) {
    const { t, rules } = x, option = (v, text, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(text)}</option>`;
    const names = rules.mods.map((m) => [m.id, x.line(m.id)]).sort((p, q) => p[1].localeCompare(q[1]));
    const row = (list, r, i) => `<div class="tp-edit-row"><select class="form-select form-select-sm" data-tp-field="${list}" data-row="${i}" data-of="id" aria-label="${esc(t('edit.line', { n: i + 1 }))}">${option('', t('edit.none'), !r.id)}${names.map(([id, text]) => option(id, text, r.id === id)).join('')}</select>`
        + `<select class="form-select form-select-sm tp-grade" data-tp-field="${list}" data-row="${i}" data-of="grade" aria-label="${esc(t('edit.grade'))}">${Array.from({ length: rules.maxGrade }, (_, g) => option(g + 1, 'G' + (g + 1), Number(r.grade) === g + 1)).join('')}</select>`
        + (list === 'rows' ? `<label class="tp-lock"><input type="radio" class="form-check-input" name="tpLock" data-tp-field="lock" data-row="${i}"${d.lock === i ? ' checked' : ''}> ${esc(t('edit.lock'))}</label>` : '') + '</div>';
    return `<div class="tp-card tp-editing" data-tp-card="${d.slot}"><div class="tp-card-head"><span class="tp-h">${esc(t('card.title', { n: d.slot + 1 }))}</span></div>${d.rows.map((r, i) => row('rows', r, i)).join('')}`
        + `<div class="tp-sub">${esc(t('edit.waiting'))}</div>${d.pending.map((r, i) => row('pending', r, i)).join('')}${d.error ? `<div class="whatif-loss">${esc(t('edit.' + d.error))}</div>` : ''}<div class="tp-buttons">${button('save', t('edit.save'))} ${button('cancel', t('edit.cancel'), 'secondary')}</div></div>`;
}
// The cards of a belt: the answer's, or, before there is one, the talismans alone. talismans null: the page cannot tell them apart.
export function cardsHtml({ answer, talismans, slots, draft }, x) {
    const first = answer?.kind === 'step' ? answer.step.slot ?? null : answer?.kind === 'keep' ? answer.slot : null, { t } = x;
    const bare = (i) => { const h = talismans?.[i]; return `<div class="tp-card" data-tp-card="${i}"><div class="tp-card-head"><span class="tp-h">${esc(t('card.title', { n: i + 1 }))}</span><button type="button" class="btn btn-link btn-sm tp-edit" data-tp="edit" data-slot="${i}">${esc(t('card.edit'))}</button></div>${h ? chips(h.lines, { wanted: [] }, x, h.lock) : `<div class="whatif-dim">${esc(t(talismans ? 'card.emptySlot' : 'card.unknown'))}</div>`}</div>`; };
    return `<div class="tp-cards">${Array.from({ length: slots }, (_, i) => (draft?.slot === i ? editor(draft, x) : answer?.slots?.[i] ? card(answer.slots[i], talismans[i], first, x) : bare(i))).join('')}</div>`;
}

// ---- the tables ----
const title = (text, note) => `<div class="tp-title"><span class="tp-h">${esc(text)}</span>${note ? ` <span class="whatif-dim">· ${note}</span>` : ''}</div>`;
export function watchHtml(w, market, x) {
    const { t } = x;
    if (!w) return '';
    const cols = [[esc(t('watch.item'))], [esc(t('watch.today')), true], ...w.days.map((d) => [t('watch.start', { n: numberHtml(d) }), true])];
    const rows = w.rows.map((r) => [esc(x.item(r.item)), numberHtml(r.today), ...r.start.map((v, i) => (i ? numberHtml(v) : `<span class="tp-start">${numberHtml(v)}</span>`))]);
    const margin = Math.ceil(100 * w.relative[0] - 1e-9);
    const free = w.free === null || w.free > x.limit ? ' ' + t('watch.belt', { days: days(w.free, 0, x) }) : '';
    return title(t('watch.title'), `${market} · ${esc(t('watch.note'))}`) + table(cols, rows) + `<div class="whatif-dim">${margin > 0 ? t('watch.margin', { pct: percentHtml(margin, { minDecimals: 0 }) }) : ''}${free}</div>`;
}
// Every belt's quickest payback, under "wait". A belt to buy now is the one worth most by the limit, which need not be the quickest, so there the table is left out.
export function beltsHtml(belts, x) {
    const { t, gain } = x;
    if (!belts) return '';
    const cols = [[esc(t('belts.belt'))], [esc(t('belts.talismans')), true], [esc(t('belts.cost')), true], [esc(t(gain === 'party' ? 'belts.gainParty' : 'belts.gain')), true], [esc(t('belts.back')), true]];
    const rows = belts.rows.map((r) => [esc(x.item(r.item)), String(r.slots), ...(r.days === null ? ['—', '—'] : [numberHtml(r.cost), coin(r.profit, r.profitMargin)]), days(r.days, r.margin, x)]);
    return title(t('belts.anyway'), belts.rows.length < belts.of ? esc(t('working')) : '') + table(cols, rows);
}
const FOR = (w, x) => { const { t } = x, talisman = w.slot === undefined ? '' : esc(t('card.talisman', { n: w.slot + 1 })); return w.kind === 'line' ? t('again.line' + w.line, { talisman }) : w.kind === 'orb' ? t('again.orb', { talisman }) : w.kind === 'talisman' ? talisman : t(w.slots > x.slots ? 'again.belt' + w.slots : 'again.beltPower'); };
// The nearest few; a thing that would have to fall to next to nothing is no price to watch.
const AGAIN_ROWS = 5, AGAIN_SHARE = 0.05;
export function againHtml(all, x) {
    const { t } = x, rows = (all ?? []).filter((r) => r.start >= AGAIN_SHARE * r.today).slice(0, AGAIN_ROWS);
    if (!rows.length) return '';
    return title(t('again.title'), esc(t('again.note'))) + table([[esc(t('again.next'))], [esc(t('again.for'))], [esc(t('watch.today')), true], [esc(t('watch.startAt')), true]], rows.map((r) => [many(esc(x.item(r.item)), r.count), FOR(r.why, x), numberHtml(r.today), `<span class="tp-start">${numberHtml(r.start)}</span>`]));
}
export const biggerHtml = (big, x) => (big ? `<div class="tp-note">${x.t('bigger', { belt: b(esc(x.item(big.item))), price: numberHtml(big.price), limit: numberHtml(x.limit) })}</div>` : '');
