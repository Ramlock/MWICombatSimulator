// The What-if window's block for a run in level 95 gear, DOM-free so it is tested in Node: what every searched player would wear is shown before the start,
// the run (tools/whatif/gearrun.mjs, driven by the runner's gear job) is drawn from its record. The gear comes from the same rule the runner uses
// (tools/whatif/topgear.mjs), and every figure is a field of the record: nothing is worked out here. Code doc: docs/codebase/whatif-window.md, "Search in level 95 gear".
import { chip, help, esc, num, pmHtml, foldLine, halfOf, whenText } from './panel.mjs';
import { longRunApi, RUN_STATE_CHIP } from './longRun.mjs';
import { topGear } from '../../tools/whatif/topgear.mjs';
import { GEAR_PLUS, MAX_RUNS, FREE_LEVERS, keptOps, measuredRun, foundIn } from '../../tools/whatif/gearrun.mjs';

export const GEAR_API = longRunApi('gear');
const short = (h) => String(h ?? '').split('/').pop();

// What the run searches: every kind of change that buys nothing; other abilities only when a searched player has a list of learned ones (a search skips
// the players without one, so with none at all there is nothing to try).
export const gearLevers = (anyLearned) => FREE_LEVERS.filter((l) => l !== 'abilities' || anyLearned);

// The body of POST /api/gear: the window's own search request without the settings a run that buys nothing does not read, so a change of one of them neither
// makes another run of it nor turns Resume into Start.
export function gearBody(request, levers) {
    const { budgets, maxPayback, shrineCap, ...rest } = request;
    return { request: { ...rest, levers: [...levers] }, levers: [...levers] };
}

// The gear of each searched player before a start: [{ name, talismans, gear: topGear's answer }]. The pieces are the same at every enhancement.
export const gearPlayers = (setups, items) => setups.map((s) => ({ name: s.name, talismans: new Set((s.talismans?.lines ?? []).map((l) => l.slot)).size, gear: topGear(s, items, GEAR_PLUS[0]) }));
export const withoutWeapon = (players) => players.filter((p) => p.gear.error === 'noWeapon').map((p) => p.name);

const itemName = (names, hrid) => names.get('itemNames', short(hrid)) ?? short(hrid);
const plusText = (plus) => (plus > 0 ? ' +' + plus : '');
const dim = (html) => `<span class="whatif-dim">${html}</span>`;
const kv = (k, v, cls = '', tip = '') => chip(`<span class="whatif-chip-k">${esc(k)}</span> <b>${esc(v)}</b>`, cls, tip ? esc(tip) : '');
const leverNames = (levers, t) => levers.map((l) => t('lever.' + l + '.name')).join(', ');

// The table's rows, in the page's own order of the slots. always: shown even when nobody wears one there.
const ROWS = [['weapon', ['main_hand', 'two_hand']], ['off_hand', ['off_hand']], ['head', ['head']], ['body', ['body']], ['legs', ['legs']], ['feet', ['feet']], ['hands', ['hands']], ['back', ['back']]];
const KEPT = ['pouch', 'charm', 'trinket']; // as worn; a row only when somebody wears one

// The block's setup: what the run does, as chips, and what every searched player would wear, slot by slot.
export function renderGearSetup(players, levers, t, names) {
    const chips = [
        kv(t('gear.setups'), GEAR_PLUS.map((p) => t('gear.gearAt', { plus: p })).join(', ')),
        kv(t('gear.searches'), leverNames(levers, t)),
        kv(t('gear.buys'), t('gear.nothing')),
        kv(t('gear.repeats'), t('gear.atMost', { n: MAX_RUNS })),
    ].join('');
    const slotName = (slot) => (slot === 'weapon' ? t('gear.weapon') : names.get('equipmentTypeNames', slot) ?? slot);
    const worn = (p, slot) => p.gear.wears?.find((w) => w.slot === slot) ?? null;
    const none = dim(esc(t('gear.none')));
    const cell = (p, slots) => {
        if (p.gear.error) return slots.includes('main_hand') ? `<span class="whatif-loss">${esc(t('gear.noWeaponCell'))}</span>` : dim('—');
        const w = slots.map((s) => worn(p, s)).find(Boolean);
        if (!w) return slots[0] === 'off_hand' && worn(p, 'two_hand') ? dim(esc(t('gear.twoHanded'))) : none;
        if (w.worn) return dim(esc(itemName(names, w.item) + plusText(w.plus)) + ' ' + esc(t('gear.asWorn')));
        return esc(itemName(names, w.item)) + (w.below ? ' ' + chip(esc(t('gear.level', { n: w.level })), 'whatif-chip-warn', esc(t('gear.levelTip'))) : '');
    };
    const beltCell = (p) => {
        if (p.gear.error) return dim('—');
        const belt = worn(p, 'belt'), parts = [belt ? itemName(names, belt.item) + plusText(belt.plus) : '', p.talismans ? t(p.talismans === 1 ? 'gear.talisman' : 'gear.talismans', { n: p.talismans }) : ''].filter(Boolean);
        return parts.length ? dim(esc(parts.join(', ') + ' ' + t('gear.asWorn'))) : none;
    };
    const raisedCell = (p) => (p.gear.error ? dim('—') : p.gear.raised.length ? p.gear.raised.map((r) => `${dim(esc(names.get('skillNames', r.skill) ?? r.skill) + ' ' + num(r.from) + ' →')} <b>${num(r.to)}</b>`).join('<br>') : none);
    const row = (label, html, key) => `<tr data-gear-slot="${key}"><td class="whatif-dim">${esc(label)}</td>${players.map((p) => `<td>${html(p)}</td>`).join('')}</tr>`;
    const body = ROWS.map(([key, slots]) => row(slotName(key), (p) => cell(p, slots), key)).join('')
        + row(t('gear.jewellery'), (p) => (p.gear.error ? dim('—') : esc(t('gear.philosophers'))), 'jewellery')
        + KEPT.filter((s) => players.some((p) => worn(p, s))).map((s) => row(slotName(s), (p) => cell(p, [s]), s)).join('')
        + row(t('gear.belt'), beltCell, 'belt')
        + row(t('gear.raised'), raisedCell, 'raised');
    return `<div class="whatif-chips whatif-gear-chips">${chips}</div>`
        + `<table class="table table-sm whatif-table whatif-gear-setup"><thead><tr><th>${esc(t('gear.slot'))}</th>${players.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
}

const goalOf = (rec) => (rec.goal === 'exp' ? 'exp' : 'profit');
const placeText = (rec, zoneName) => (rec.zone ? `${zoneName(rec.zone)} T${rec.tier ?? 0}` : '');
const rowName = (row, t) => t('gear.row', { plus: row.plus });
// The rows as shown: the highest enhancement first.
const rowKeys = (rec) => [...rec.order].reverse();

// The runs of a row as chips: what each finished one changed, and the one running now.
function runChips(key, row, rec, t) {
    const step = rec.state === 'running' && rec.step?.place === key ? rec.step : null;
    const done = row.runs.map((r, i) => {
        const n = keptOps(r).length, what = n === 0 ? t('gear.noChange') : t(n === 1 ? 'gear.oneChange' : 'gear.changes', { n });
        return chip(`✓ ${esc(t('gear.run', { n: i + 1 }))}: ${esc(what)}`, '', n === 0 && r.ops?.length ? esc(t('gear.notKept')) : '');
    });
    if (step?.kind === 'search') done.push(chip(`▶ ${esc(t('gear.run', { n: row.runs.length + 1 }))}`, 'whatif-st-running'));
    if (row.status === 'done' && row.changed) done.push(chip(esc(t('gear.stillChanging')), 'whatif-chip-warn', esc(t('gear.stillChangingTip', { n: rec.maxRuns }))));
    return done.join(' ') || dim('—');
}
function statusChip(key, row, rec, t) {
    const step = rec.state === 'running' && rec.step?.place === key ? rec.step : null;
    const [word, cls] = row.status === 'done' ? ['done', 'done'] : step ? [step.kind === 'close' ? 'measuring' : 'searching', 'running'] : ['waiting', 'waiting'];
    return chip(esc(t('gear.st.' + word)), 'whatif-st-' + cls);
}

// What was found for each player: one line per player and distinct finding, naming the enhancements it holds for. A row that has not finished a run yet has none.
function foundRows(rec, t, names) {
    const keys = rec.order.filter((k) => rec.rows[k].runs.length), list = (ids) => ids.map((h) => itemName(names, h)).join(', ') || '—';
    const out = [];
    for (const name of Object.keys(rec.eats ?? {})) {
        const lines = new Map(); // what the line says -> the enhancements it holds for
        for (const k of keys) {
            const f = foundIn(rec, rec.rows[k], name);
            const other = [f.abilities ? t('gear.abilities', { n: f.abilities }) : '', f.order ? t('lever.order.name') : '', f.triggers ? t('gear.triggers', { n: f.triggers }) : ''].filter(Boolean).join(', ') || '—';
            const text = `<td class="wrap">${esc(list(f.foods))}</td><td class="wrap">${esc(list(f.drinks))}</td><td>${esc(other)}</td>`;
            lines.set(text, [...(lines.get(text) ?? []), rec.rows[k].plus]);
        }
        for (const [text, plus] of lines) out.push(`<tr data-gear-found="${esc(name)}"><td>${esc(name)}</td><td>${chip(plus.map((p) => '+' + p).join(' ' + esc(t('gear.and')) + ' '))}</td>${text}</tr>`);
    }
    return out;
}

// One run's block. `status`: the GET /api/gear/<id> answer. `busy`: a press not yet shown (Apply is disabled meanwhile).
export function renderGearRun(status, t, names, zoneName, busy = false) {
    if (!status) return '';
    const rec = status, goal = goalOf(rec), place = placeText(rec, zoneName);
    const head = `<div class="whatif-h whatif-chips"><span class="fw-bold">${esc(t('gear.runTitle'))}</span>`
        + (place ? kv(t('gear.place'), place) : '') + chip(esc(t('goal.' + goal))) + kv(t('gear.buys'), t('gear.nothing'))
        + `<span class="whatif-chip whatif-places-state whatif-gear-state" data-state="${esc(rec.state)}">${esc(t('stateChip.' + (RUN_STATE_CHIP[rec.state] || 'idle')))}</span></div>`;
    const error = rec.state === 'error' && rec.error ? `<div class="whatif-callout">${esc(rec.error)}</div>` : '';
    const rows = rowKeys(rec).map((k) => {
        const row = rec.rows[k], tot = row.total;
        const buttons = `<button type="button" class="btn btn-outline-light btn-sm py-0" data-gear-open="${esc(k)}"${row.runs.length ? '' : ' disabled'}>${esc(t('places.open'))}</button> `
            + `<button type="button" class="btn btn-outline-light btn-sm py-0" data-gear-apply="${esc(k)}"${row.status !== 'done' || busy ? ' disabled' : ''}>${esc(t('places.apply'))}</button>`;
        return `<tr data-gear-row="${esc(k)}"><td>${esc(rowName(row, t))}</td><td>${statusChip(k, row, rec, t)}</td><td class="wrap">${runChips(k, row, rec, t)}</td>`
            + `<td class="num">${tot ? pmHtml(tot.value, halfOf(tot.lo, tot.hi)) : dim('—')}</td><td class="num">${tot ? num(tot.deathsPerPlayerHour) : dim('—')}</td><td class="text-nowrap">${buttons}</td></tr>`;
    }).join('');
    const table = `<table class="table table-sm whatif-table whatif-gear-table"><thead><tr><th>${esc(t('gear.gear'))}</th><th>${esc(t('places.col.status'))}</th><th>${esc(t('gear.runs'))}</th>`
        + `<th class="num">${esc(t('places.col.goal.' + goal))}${help(esc(t('gear.goalTip')))}</th><th class="num">${esc(t('places.col.deaths'))}${help(esc(t('places.col.deathsTip')))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    const found = foundRows(rec, t, names);
    const best = found.length ? `<div class="whatif-h mt-3"><span class="fw-bold">${esc(t('gear.found'))}</span></div><table class="table table-sm whatif-table whatif-gear-found"><thead><tr><th>${esc(t('col.player'))}</th><th>${esc(t('gear.gear'))}</th><th>${esc(t('lever.foods.name'))}</th><th>${esc(t('lever.drinks.name'))}</th><th>${esc(t('gear.other'))}</th></tr></thead><tbody>${found.join('')}</tbody></table>` : '';
    return head + error + table + best;
}

// One entry of the "Earlier runs in level 95 gear" list: when, the goal, the place, its state.
export const gearEntry = (r, t, zoneName) => [whenText(r.updated), t('goal.' + goalOf(r)), placeText(r, zoneName), t('stateChip.' + (RUN_STATE_CHIP[r.state] || 'idle'))].filter(Boolean).join(' · ');

// [Open]: the search a row's total is measured on. [Apply]: the row's whole change from the party as it stood, the gear first; null before its total.
export const gearOpenId = (rec, key) => { const row = rec?.rows?.[key]; return row?.runs.length ? measuredRun(row).id : null; };
export const gearApply = (rec, key) => { const row = rec?.rows?.[key]; return row?.status === 'done' ? { ops: row.ops ?? [], plus: row.plus } : null; };

// The block's fold line (what everyone would wear behind Show / Hide).
export const gearFold = (t) => foldLine('whatIfGearSetup', esc(t('gear.title')), esc(t('gear.titleTip', { n: MAX_RUNS })), t('places.show'), t('places.hide'));
