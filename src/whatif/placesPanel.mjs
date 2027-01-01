// The What-if window's runs of places, DOM-free so it is tested in Node: a run of places (tools/whatif/places.mjs, driven by the runner's places job)
// is started from the window's own request, shown live and reopened later. The window computes no figure: every number is a field of the record
// (`GET /api/places/<id>`), drawn by panel.mjs's helpers. Code doc: docs/codebase/whatif-window.md, "Places".
import { chip, help, fig, esc, num, pmHtml, fit, marginText, foldLine, halfOf, whenText, cowbellsChip, sureText } from './panel.mjs';
import { placeKey, placeOf, TIERS, SURVIVAL_LEVERS, SEARCHED_PLACES, deathsLimitOf, runDeathsLimit, survivalDue, overDeathsLimit, standingLook } from './placeKey.mjs';
import { formatNumber } from '../numberFormat.js';

const plain = (v) => (Number.isFinite(v) ? formatNumber(v) : '—'); // a number inside a sentence (escaped later as text)

export const PLACES_API = {
    start: '/api/places',
    list: '/api/places',
    status: (id) => '/api/places/' + encodeURIComponent(id),
    stop: (id, want) => '/api/places/' + encodeURIComponent(id) + '/stop?want=' + want, // want: as API.stop's (panel.mjs)
    anyway: (id) => '/api/places/' + encodeURIComponent(id) + '/anyway',
};
export { SURVIVAL_LEVERS, SEARCHED_PLACES, placeKey, placeOf, TIERS, deathsLimitOf };

// Every place of the picker: each planet the window's zone list offers (`planets`: [{ zone, name }], the options the Planets only test marks),
// at every tier. Ticked by default: all of them.
export const allPlaces = (planets) => planets.flatMap((p) => TIERS.map((tier) => placeKey({ zone: p.zone, tier })));

// The body of POST /api/places: the window's own search request, the ticked places (in the picker's order), the survival levers ticked and the
// deaths limit (null: none, the default; deathsLimitOf reads the window's field).
export function placesBody(request, picked, planets, survivalLevers, deathsLimit = null) {
    const on = new Set(picked);
    return { request, places: allPlaces(planets).filter((k) => on.has(k)).map(placeOf), survivalLevers: [...survivalLevers], deathsLimit };
}
// What decides Resume against Start on a halted run: the body without its market snapshot (as settingsKey does for a search).
export const placesKey = (body) => JSON.stringify({ ...body, request: { ...body.request, options: { ...(body.request?.options ?? {}), marketplace: null } } });

// The picker: one row per planet, a tick per tier; a tick in a column head ticks or unticks that tier on every planet, a tick on a planet's name its
// row. A head or name tick is ticked when its whole column or row is. Output only; main.js reads the ticks back from data-place.
export function renderPicker(planets, picked, t) {
    const on = new Set(picked), total = planets.length * TIERS.length;
    const box = (attrs, checked, label) => `<input class="form-check-input" type="checkbox" ${attrs}${checked ? ' checked' : ''} aria-label="${esc(label)}">`;
    const head = TIERS.map((tier) => `<th class="text-center">${box(`data-tier-all="${tier}"`, planets.every((p) => on.has(placeKey({ zone: p.zone, tier }))), 'T' + tier)} T${tier}</th>`).join('');
    const rows = planets.map((p) => {
        const keys = TIERS.map((tier) => placeKey({ zone: p.zone, tier }));
        return `<tr><td class="text-truncate" title="${esc(p.name)}"><label class="d-flex align-items-center gap-1">${box(`data-zone-all="${esc(p.zone)}"`, keys.every((k) => on.has(k)), p.name)}<span class="text-truncate">${esc(p.name)}</span></label></td>${keys.map((k, i) => `<td class="text-center">${box(`data-place="${esc(k)}"`, on.has(k), p.name + ' T' + TIERS[i])}</td>`).join('')}</tr>`;
    }).join('');
    const n = planets.reduce((s, p) => s + TIERS.filter((tier) => on.has(placeKey({ zone: p.zone, tier }))).length, 0);
    return `<div class="whatif-h whatif-chips"><span class="fw-bold">${esc(t('places.picker'))}</span>${chip(esc(t('places.pickedCount', { n, total })), 'whatif-chip-n')}${help(esc(t('places.pickerTip')))}</div>`
        + `<table class="whatif-table whatif-places-picker"><thead><tr><th>${esc(t('places.planet'))}</th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

// The survival levers ticks (the runner's SURVIVAL_LEVERS by default; the names are the window's lever names), and beside them the deaths limit
// (`deathsLimit`: the field's text; empty, the default, is no limit).
export function renderSurvival(ticked, t, deathsLimit = '') {
    const on = new Set(ticked);
    return `<div class="whatif-h whatif-chips"><span class="fw-bold">${esc(t('places.survival'))}</span>${help(esc(t('places.survivalTip')))}</div><div class="d-flex flex-wrap align-items-center gap-3">`
        + SURVIVAL_LEVERS.map((id) => `<div class="form-check"><input class="form-check-input" type="checkbox" id="whatIfSurvival_${id}" value="${id}"${on.has(id) ? ' checked' : ''}><label class="form-check-label fw-bold" for="whatIfSurvival_${id}">${esc(t('lever.' + id + '.name'))}</label></div>`).join('')
        + `<div class="d-flex align-items-center gap-1 whatif-deaths-limit"><label class="fw-bold text-nowrap" for="whatIfDeathsLimit">${esc(t('places.deathsLimit'))}</label>`
        + `<input type="number" min="0" step="any" class="form-control form-control-sm" style="width: 7em" id="whatIfDeathsLimit" value="${esc(deathsLimit)}" placeholder="${esc(t('places.deathsLimitNone'))}">${help(esc(t('places.deathsLimitTip')))}</div></div>`;
}

// A search, or a run of places, that can go on from what it has stored: one that was stopped, or one that failed.
export const halted = (state) => state === 'stopped' || state === 'error';
// The window's one button while it is about a run of places: what a click does now ('start' / 'stop' / 'resume'; null while a click is pending). On a halted run it reads Resume
// while the window's places body is the one that run was started with (sentKey), or the run was reopened (no sentKey: it goes on from its own
// saved request); Start once a setting differs.
export function placesAction(state, pending, sentKey, keyNow) {
    if (pending) return null;
    if (state === 'running') return 'stop';
    if (halted(state) && (!sentKey || sentKey === keyNow)) return 'resume';
    return 'start';
}

// The progress line's parts, from the record alone: { key, mark ('done' | 'running' | 'waiting'), done, total }. Counts are of the record's own
// rows: looks by the places that have the look's figure, survival searches by the places whose second look calls for one (survivalDue: measurable
// deaths; done once closed or marked), searches by the places in the second look's order that were searched. A place outside the best of the
// second look counts in neither, unless it is searched anyway.
export function placesProgress(rec) {
    const R = rec.rows, keys = rec.places, phase = rec.phase, ph = ['first', 'home', 'second', 'places', 'done'].indexOf(phase);
    const others = keys.filter((k) => k !== rec.home);
    const dying = (rec.order ?? []).filter((k) => R[k].second && survivalDue(rec, standingLook(R[k])) && !R[k].forced && !R[k].reason?.notBest);
    const survDone = dying.filter((k) => R[k].survival?.close || R[k].status === 'dies' || R[k].status === 'dropped').length;
    const searchedRows = (rec.order ?? []).filter((k) => R[k].status === 'searched').length;
    const standing = (rec.order ?? []).filter((k) => R[k].status !== 'dropped' && R[k].status !== 'dies').length;
    const step = rec.state === 'running' ? rec.step : null;
    const markOf = (i, running) => (ph > i || phase === 'done' ? 'done' : running ? 'running' : 'waiting');
    return [
        { key: 'firstLook', mark: markOf(0, phase === 'first' && step?.kind === 'look'), done: keys.filter((k) => R[k].first).length, total: keys.length },
        { key: 'homeSearch', mark: markOf(1, phase === 'home' && !!step), done: R[rec.home]?.total ? 1 : 0, total: 1 },
        { key: 'secondLook', mark: markOf(2, phase === 'second' && step?.kind === 'look'), done: others.filter((k) => R[k].second).length, total: others.length },
        { key: 'survival', mark: phase === 'done' || (ph > 3) ? 'done' : step && step.role === 'survival' ? 'running' : ph === 3 && survDone === dying.length ? 'done' : 'waiting', done: survDone, total: dying.length },
        { key: 'searches', mark: phase === 'done' ? 'done' : step && step.role === 'search' ? 'running' : 'waiting', done: searchedRows, total: standing },
    ];
}

const MARK = { done: '✓', running: '▶', waiting: '○' };
// The zone's name and the tier: "<zone name> T<n>".
const placeName = (k, zoneName) => { const p = placeOf(k); return `${zoneName(p.zone)} T${p.tier}`; };
// The order of the table: the home place first, then the second look's order (best first), then any place not yet in it (first-look order).
export function placesRows(rec) {
    const seen = new Set(), out = [];
    const add = (k) => { if (k && rec.rows[k] && !seen.has(k)) { seen.add(k); out.push(k); } };
    add(rec.home);
    for (const k of rec.order ?? []) add(k);
    for (const k of [...rec.places].sort((a, b) => (rec.rows[b].first?.value ?? -Infinity) - (rec.rows[a].first?.value ?? -Infinity))) add(k);
    return out;
}

// The rows in the table's order, in two parts: shown (the home place, the SEARCHED_PLACES best by the second look once it is done, and any other place
// searched, being searched or sent to Search anyway) and rest, behind the table's fold. Same for an old record.
export function placesSplit(rec) {
    const best = new Set((rec.order ?? []).slice(0, SEARCHED_PLACES)), step = rec.state === 'running' ? rec.step : null;
    const isShown = (k) => { const row = rec.rows[k]; return k === rec.home || best.has(k) || row.forced || row.search || row.status === 'searched' || step?.place === k; };
    const rows = placesRows(rec);
    return { shown: rows.filter((k) => isShown(k)), rest: rows.filter((k) => !isShown(k)) };
}

// A row's status words: the step running on it now, else its status (home, searched, waiting, not among the best of the second look, dropped with the cut's numbers, dies).
function statusOf(k, row, rec, t, zoneName) {
    const step = rec.state === 'running' ? rec.step : null;
    const home = rec.home === k;
    if (step && step.place === k) {
        const what = step.kind === 'close' ? t('places.st.measuring') : step.role === 'survival' ? t('places.st.survivalRunning') : t('places.st.searching');
        return { text: home ? t('places.st.homeWith', { what }) : what, cls: 'running' };
    }
    if (row.status === 'dropped' && row.reason?.notBest) return { text: t('places.st.notBest', { n: row.reason.notBest }), cls: 'dropped', tip: t('places.st.notBestTip', { n: row.reason.notBest }) };
    if (row.status === 'dropped' && row.reason) return { text: t('places.st.dropped', { best: plain(row.reason.hi + row.reason.allowance), lo: plain(row.reason.bestLo) }), cls: 'dropped', tip: t('places.st.droppedTip') };
    if (row.status === 'dies') return { text: t('places.st.dies'), cls: 'dies', tip: t('places.st.diesTip') };
    if (row.status === 'searched') return { text: home ? t('places.st.homeDone') : row.forced ? t('places.st.searchedAnyway') : t('places.st.searched'), cls: 'done' };
    return { text: home ? t('places.st.home') : t('places.st.waiting'), cls: 'waiting' };
}

// The goal figure cell: the place's total (its closing look, ± its range at the run's level); a place with no total yet shows its latest look dim, marked as a look.
function figureCell(row, t) {
    if (row.total) return `<td class="num">${pmHtml(row.total.value, halfOf(row.total.lo, row.total.hi))}</td>`;
    const look = row.survival?.close ?? row.second ?? row.first;
    if (!look) return '<td class="num whatif-dim">—</td>';
    return `<td class="num whatif-dim" title="${esc(t('places.lookOnly'))}">${pmHtml(look.value, halfOf(look.lo, look.hi))}</td>`;
}
const lookText = (l) => { const half = halfOf(l.lo, l.hi), shown = fit(l.value, half); return `${plain(shown)} ± ${marginText(shown, half)}`; };
const deathsLook = (row) => row.total ?? row.survival?.close ?? row.second ?? row.first;

// The line under a place that was also looked at with a charge stopped (row.charge): with whom and which ability, and what came of it: the place is among the best only
// by that look, stands by it, or it was no better; with the look's figure when it is the one the place stands by. '' for any other place.
function chargeLine(row, cols, t, abilityName) {
    const c = row.charge;
    if (!c?.looks?.length) return '';
    const who = (l) => t('places.charge.who', { player: l.player, abilityName: abilityName(l.ability) }), n = SEARCHED_PLACES;
    const text = c.best < 0 ? t('places.charge.noBetter', { who: [...new Set(c.looks.map(who))].join(', ') }) : t('places.charge.' + (c.lifted && !row.reason ? 'lifted' : row.reason?.notBest ? 'stillNot' : 'standsBy'), { who: who(c.looks[c.best]), value: lookText(c.looks[c.best].figure), n });
    return `<tr class="whatif-place-charge"><td></td><td colspan="${cols - 1}" class="whatif-dim wrap">${esc(text)}${help(esc(t('places.charge.tip')))}</td></tr>`;
}

// The block for one run of places: its head (home place, goal, the deaths limit, none by default, the allowance), the progress line, the
// places table with Open / Apply / Search anyway; the places of placesSplit's rest sit in a second body of the same table (so its columns line up),
// closed behind the fold line above it. `status`: the GET /api/places/<id> answer. `zoneName(hrid)`: the zone's name in the shown
// language, `abilityName(hrid)`: an ability's. `busy`: a press not yet shown (the row buttons are disabled meanwhile).
export function renderPlacesRun(status, t, zoneName, busy = false, abilityName = (hrid) => hrid) {
    if (!status) return '';
    const rec = status, goal = rec.goal === 'exp' ? 'exp' : 'profit';
    const live = rec.live?.progress, limit = runDeathsLimit(rec); // an old record's own threshold, shown as the limit it ran by
    const head = `<div class="whatif-h whatif-chips"><span class="fw-bold">${esc(t('places.runTitle'))}</span>`
        + chip(`<span class="whatif-chip-k">${esc(t('places.home'))}</span> ${rec.home ? esc(placeName(rec.home, zoneName)) : '—'}`, '', '')
        + chip(esc(t('goal.' + goal)))
        + chip(`<span class="whatif-chip-k">${esc(t('places.deathsLimit'))}</span> ${limit === null ? esc(t('places.deathsLimitNone')) : num(limit)}`, 'whatif-places-limit', esc(t('places.deathsLimitTip')))
        + (Number.isFinite(rec.allowance) ? chip(`<span class="whatif-chip-k">${esc(t('places.allowance'))}</span> ${num(rec.allowance)}`, '', esc(t('places.allowanceTip'))) : '')
        + `<span data-sure>${chip(`<span class="whatif-chip-k">${esc(t('sure.label'))}</span> ${esc(sureText((rec.sure ?? 99) / 100))}`)}</span>`
        + (rec.cowbells === true ? cowbellsChip(t) : '')
        + `<span class="whatif-chip whatif-places-state" data-state="${esc(rec.state)}">${esc(t(rec.state === 'away' ? 'places.away' : 'stateChip.' + ({ running: 'searching', stopped: 'stopped', done: 'done', error: 'error' }[rec.state] || 'idle')))}</span></div>`; // away: the runner stopped answering (main.js whatIfPlacesOnShow)
    const parts = placesProgress(rec).map((p) => `<span class="whatif-places-part whatif-places-${p.mark}" data-part="${p.key}"><span class="whatif-part-mark">${MARK[p.mark]}</span> ${esc(t('places.part.' + p.key))} ${p.key === 'homeSearch' ? '' : num(p.done) + '/' + num(p.total)}</span>`).join('<span class="whatif-dim"> · </span>');
    const runs = live && Number.isFinite(live.runsPlanned) ? fig(t('places.runs'), num(live.runsDone) + ' / ' + num(live.runsPlanned)) : '';
    const progress = `<div class="whatif-places-progress" id="whatIfPlacesProgress"><span class="fw-bold">${esc(t('places.progress'))}</span> ${parts} ${runs}</div>`;
    const error = rec.state === 'error' && rec.error ? `<div class="whatif-callout">${esc(rec.error)}</div>` : '';
    const goalHead = t('places.col.goal.' + goal);
    const cols = [t('places.col.place'), t('places.col.status'), goalHead, t('places.col.deaths'), t('places.col.changes'), t('places.col.cost'), ''];
    const tips = [null, null, t('places.col.goalTip', { sure: sureText((rec.sure ?? 99) / 100) }), t('places.col.deathsTip'), null, t('places.col.costTip'), null];
    const th = cols.map((c, i) => `<th${i >= 2 && i <= 5 ? ' class="num"' : ''}>${esc(c)}${tips[i] ? help(esc(tips[i])) : ''}</th>`).join('');
    const dis = busy || rec.state === 'running' ? ' disabled' : '';
    const rowHtml = (k) => {
        const row = rec.rows[k], st = statusOf(k, row, rec, t, zoneName);
        const searched = row.status === 'searched';
        const buttons = searched
            ? `<button type="button" class="btn btn-outline-light btn-sm py-0" data-place-open="${esc(k)}"${row.search?.id ? '' : ' disabled'}>${esc(t('places.open'))}</button> <button type="button" class="btn btn-outline-light btn-sm py-0" data-place-apply="${esc(k)}"${busy ? ' disabled' : ''}>${esc(t('places.apply'))}</button>`
            : row.status === 'dropped' || row.status === 'dies' ? `<button type="button" class="btn btn-outline-warning btn-sm py-0" data-place-anyway="${esc(k)}"${dis} title="${esc(t('places.anywayTip'))}">${esc(t('places.anyway'))}</button>` : '';
        const dl = deathsLook(row), d = dl?.deathsPerPlayerHour;
        return `<tr class="whatif-place whatif-place-${st.cls}" data-place-row="${esc(k)}"><td>${esc(placeName(k, zoneName))}</td><td>${chip(esc(st.text), 'whatif-st-' + st.cls, st.tip ? esc(st.tip) : '')}</td>${figureCell(row, t)}`
            + `<td class="num${overDeathsLimit(rec, dl) ? ' whatif-loss' : ''}">${num(d)}</td><td class="num">${searched ? num(row.changes) : '—'}</td><td class="num">${searched ? num(row.cost) : '—'}</td><td class="text-nowrap">${buttons}</td></tr>${chargeLine(row, cols.length, t, abilityName)}`;
    };
    const { shown, rest } = placesSplit(rec);
    const restFold = rest.length ? `<tbody><tr class="whatif-places-fold"><td colspan="${cols.length}">${foldLine('whatIfPlacesRest', esc(t('places.others')), esc(t('places.othersTip', { n: SEARCHED_PLACES })), t('places.show'), t('places.hide'), rest.length)}</td></tr></tbody><tbody id="whatIfPlacesRest" class="whatif-more" hidden>${rest.map(rowHtml).join('')}</tbody>` : '';
    return head + progress + error + `<table class="whatif-table whatif-places-table"><thead><tr>${th}</tr></thead><tbody>${shown.map(rowHtml).join('')}</tbody>${restFold}</table>`;
}

// A run of places in the "Earlier searches" list: when, that it is one, the goal, the home place, its state.
export const placesEntry = (r, t, zoneName) => [whenText(r.updated), t('places.runTitle'), t('goal.' + (r.goal === 'exp' ? 'exp' : 'profit')), r.home ? placeName(r.home, zoneName) : '', t('stateChip.' + ({ running: 'searching', stopped: 'stopped', done: 'done', error: 'error' }[r.state] || 'idle'))].filter(Boolean).join(' · ');

// What an Apply on a place sets: the place's whole change from the party as it stood (home, survival, its own: the record's `ops`), and the
// window's and the page's Zone and Tier. null for a place not searched.
export function placeApply(rec, key) {
    const row = rec?.rows?.[key];
    if (!row || row.status !== 'searched') return null;
    return { ops: row.ops ?? [], setups: rec.setups ?? null, zone: row.zone, tier: row.tier };
}
