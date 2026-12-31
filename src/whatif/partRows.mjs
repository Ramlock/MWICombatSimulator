// The list of a part of the search that is no race (a player's loadouts at the real levels, the setup as it is, the final check of the set), from its round record
// (tools/whatif/rowfigures.mjs partRecord). Output only: every figure is a field of the record.
// panel.mjs and this file import each other: only inside functions, so the order they load in does not matter.
import { esc, num, pmCell, plainFig, halfOf, localizeDesc } from './panel.mjs';

const abilityName = (hrid, names) => { const id = String(hrid).split('/').pop(); return names?.get('abilityNames', id) ?? id; };
// What a row is, as plain text: the chart's labels and the list's first column.
export function partRowText(row, t, names = null) {
    if (row.id === 'set') return t('rows.set');
    if (row.id === 'base') return t('rows.base');
    if (String(row.id).startsWith('buyer:')) return t('rows.buyer', { player: row.player });
    if (row.abilities) return row.abilities.map((a) => abilityName(a, names)).join(', ');
    return localizeDesc(row.desc ?? row.id, names, [row.player], row.player);
}
// The unit-free name of a pool's figure: a gain, or the setup's own figure.
export const partFigureName = (col, t) => t(col === 'figure' ? 'rows.figure' : 'rows.gain');

export function renderPartRows(round, t, names = null, title = '') {
    const tables = (round.pools || []).map((p) => {
        const words = (p.leaders || []).some((r) => r.tooFew); // a row with a sentence in the figures' place needs the room for it
        const rows = (p.leaders || []).map((r, i) => `<tr data-cand="${esc(r.id)}"><td class="num">${i + 1}</td><td class="chg">${esc(partRowText(r, t, names))}</td>` + (r.tooFew
            ? `<td colspan="2" class="whatif-dim wrap" data-no-figure="${esc(r.status ?? '')}">${['noSeller', 'castsUnknown'].includes(r.status) ? t('loadout.' + r.status, { ability: r.missing ? esc(abilityName(r.missing, names)) : '' }) : '—'}</td>`
            : `${p.sortedBy === 'figure' ? `<td class="num">${plainFig(r.value, halfOf(r.low, r.high))}</td>` : pmCell(r.value, halfOf(r.low, r.high), t)}<td class="num">${num(r.seeds)}</td>`) + '</tr>').join('');
        const own = String(p.key).endsWith(':levels') && round.pools.length > 1 ? `${esc(String(p.key).slice(0, -':levels'.length))} · ` : '';
        return `<table class="whatif-table" data-pool="${esc(p.key)}"><thead><tr><th class="num c-n">#</th><th>${own}${esc(t('rows.what'))}</th><th class="num ${words ? 'c-why' : 'c-behind'}">${esc(partFigureName(p.sortedBy, t))}</th><th class="num c-hours">${esc(t('progress.col.runs'))}</th></tr></thead><tbody>${rows}</tbody></table>`;
    }).join('');
    return `<div class="whatif-rounds whatif-sec" data-part-rows data-list-stage="${esc(round.stage)}"><div class="whatif-parts-head"><span class="whatif-title">${esc(title)}</span></div>${tables}</div>`;
}
