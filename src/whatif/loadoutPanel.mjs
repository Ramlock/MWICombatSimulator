// The ability loadout search in the What-if window (docs/codebase/whatif-loadout.md, "In the window"): which boxes show, its notice, its progress rows, its
// rounds and its results table. DOM-free, as panel.mjs is: it computes no figure, every number is a field of the result or of the progress.
// panel.mjs and this file import each other: only inside functions, so the order they load in does not matter.
import { esc, num, plainFig, halfOf, chip, help, gainCell, paybackText, exportHolds, localizeDesc } from './panel.mjs';
import { withRanges } from '../../tools/whatif/margin.mjs'; // the one ±
import { byWave, goalKey, hasBuyer } from './dungeonPanel.mjs';
import { chargeTexts } from './trigger-words.mjs';

// Whether the box starts ticked: the one place its default is set.
export const LOADOUT_BOX_TICKED = true;

// ---- The boxes ----
// One search over whole loadouts in place of three over the same slots: for profit on a planet (the final check's rule is the payback), and in a dungeon for every
// goal, where the party is searched together. In every other case the three show and this one does not. Never all of them: they would search the same slots and disagree.
const REPLACED = ['abilities', 'order', 'books'];
// at: { goal, planet, dungeon (whether the place is one) }.
export function leverShown(id, { goal, planet, dungeon }) {
    const here = !!dungeon || (goal === 'profit' && !!planet);
    if (id === 'charms') return goal === 'profit'; // (judged by payback; an XP goal has its charms in the gear it races)
    return id === 'loadout' ? here : !(here && REPLACED.includes(id));
}
// The searched players the notice above Start names while this box shows: ticked, those with no list of learned abilities (their costs are upper figures).
// searched: [{ name, kept (the stored export or null) }].
export const noList = (searched, ticked) => (ticked ? searched.filter((p) => !exportHolds(p.kept, 'abilities')).map((p) => p.name) : []);

// ---- The stages ----
const STAGE = /^loadout (auras|sets|specials|orders|again|party|final) (\d+)$/;
export const isLoadoutStage = (stage) => STAGE.test(String(stage));
export const isLoadoutPart = (row) => /^loadout-/.test(String(row?.kind));
const nameOf = (kind, player, t) => t('loadout.part.' + kind, { player });
// A stage's name, or null for another stage. players: the searched ones in order (the stage's number is the character's place in it); with none, the number stands.
export function loadoutStageLabel(stage, t, players = null) {
    const m = STAGE.exec(String(stage));
    return m ? nameOf(m[1], players?.[m[2] - 1] ?? '#' + m[2], t) : null;
}
// A progress row's label, its help mark's sentence, and its fact in Details once it is done: how many go on, of how many.
export const partLabel = (row, t) => nameOf(row.kind.slice('loadout-'.length), row.player ?? '#' + row.index, t);
export const partTip = (row, t) => (row.kind === 'loadout-specials' ? t(row.party ? 'loadout.specialsAfter' : 'loadout.twoPasses') : '');
// The tips of its two buttons (Accept, Skip): a split of the auras has no loadout to go back to.
export const partButtonTips = (row) => ({ accept: 'loadout.acceptTip', skip: row.kind === 'loadout-auras' ? 'loadout.skipTipAuras' : 'loadout.skipTip' });
export function partBits(row, t) {
    if (row.state !== 'done' || !(row.goOn > 0)) return [];
    return [`<span class="whatif-part-runs" data-go-on>${t('loadout.goOn', { n: num(row.goOn), of: num(row.of) })}</span>`];
}

// "loadout a 63, b 5" (a candidate's or a step's text, its player taken off) in the page's language: the abilities in cast order. `word`: one id to its name.
export const loadoutText = (rest, word) => (rest.startsWith('loadout ') ? word(rest.slice('loadout '.length)) : null);

// The rounds of one of its stages: who leads, and how far each stands behind the best, with no gain. Every loadout there is measured at one common level against the setup at its real
// levels, so only the order and the distances mean something; the gains come with the final check.
export function renderLoadoutRounds(round, t, names, head) {
    // A split of the auras is "Ann fierce_aura, Bob revive": who holds which, the ability in the page's language.
    const auras = /^loadout auras /.test(round.stage), who = (l) => l.desc.split(', ').map((x) => { const at = x.lastIndexOf(' '), id = x.slice(at + 1); return `${x.slice(0, at)}: ${names?.get('abilityNames', id) ?? id}`; }).join(', ');
    const leaders = round.pools.flatMap((p) => p.leaders || []).filter((l) => l.status !== 'refuted');
    const far = leaders.some((l) => Number.isFinite(l.behind)); // (an older runner sends none)
    const rows = leaders.map((l, i) => `<tr data-cand="${esc(l.id)}"><td class="num">${i + 1}</td><td class="chg">${esc(auras ? who(l) : localizeDesc(l.desc, names, [l.player], l.player))}</td><td class="num">${num(l.hours)}</td>${far ? `<td class="num" data-behind>${!Number.isFinite(l.behind) ? '—' : i === 0 && l.behind === 0 ? esc(t('rows.best')) : plainFig(l.behind, halfOf(l.behindLow, l.behindHigh))}</td>` : ''}</tr>`).join('');
    return `<div class="whatif-rounds whatif-sec" data-loadout-rounds data-list-stage="${esc(round.stage)}"><div class="whatif-parts-head">${head}</div><div class="small whatif-dim">${esc(t('loadout.noFigure'))}</div>` +
        (rows ? `<table class="whatif-table"><thead><tr><th class="num c-n">#</th><th>${esc(t(auras ? 'loadout.col.auras' : 'loadout.col.order'))}</th><th class="num c-hours">${esc(t('rounds.col.hours'))}</th>${far ? `<th class="num c-behind">${esc(t('rows.behind'))}</th>` : ''}</tr></thead><tbody>${rows}</tbody></table>` : '') + '</div>';
}

// ---- The results: each character's best loadouts at its real levels (result.loadout[<player>].final, tools/whatif/loadoutfinal.mjs; a dungeon's, `party`: loadoutparty.mjs) ----
// Why a party's loadout was not taken (notTaken), in words; '' for one that was.
const WHY = ['tied', 'better', 'noGain', 'unsettled', 'notConfirmed', 'noSeller', 'overBudget'];
const whyNot = (r, t) => (r.party && !r.step && WHY.includes(r.notTaken) ? t('loadout.why.' + r.notTaken) : '');
const slugOf = (hrid) => String(hrid).split('/').pop();
export function renderLoadouts(result, t, names = null, floor = null) {
    result = withRanges(result);
    const word = (hrid) => esc(names?.get('abilityNames', slugOf(hrid)) ?? slugOf(hrid));
    const order = (r) => [r.special ? word(r.special) : '', r.abilities.filter(Boolean).map(word).join(', ')].filter(Boolean).join(' · ');
    // What it takes that the character does not have, from the level it has now: 0 for an ability it does not know, whose first book teaches it at level 1.
    const fresh = (r) => {
        const up = r.levels.filter((l) => l.to > l.known).map((l) => `${word(l.ability)} ${l.known} → ${l.to}`), held = r.levels.filter((l) => l.byBudget);
        return up.length ? `<td class="chg">${up.join(', ')}${held.length ? ' ' + chip(esc(t('books.byBudget')), 'whatif-chip-warn', held.map((l) => esc(t('loadout.byBudgetTip', { what: names?.get('abilityNames', slugOf(l.ability)) ?? slugOf(l.ability), n: l.byBudget, to: l.to }))).join(' ')) : ''}</td>` : `<td class="whatif-dim">${esc(t('loadout.nothingNew'))}</td>`;
    };
    const paysBack = (r) => (r.payback === 0 ? `<td class="num whatif-gain">${esc(t('loadout.betterToday'))}</td>` : `<td class="num">${r.payback === null ? '—' : paybackText(r.payback, t)}</td>`);
    const row = (r, i) => {
        const first = `<tr data-loadout="${esc(r.id)}" data-status="${esc(r.status)}"><td>${i + 1}</td><td class="chg">${order(r)}${r.step ? ' ' + chip(esc(t('loadout.inPlan')), 'whatif-st-done') : ''}${r.quick ? ` <span class="small whatif-dim" data-quick>${esc(t('loadout.quick'))}</span>${help(esc(t('loadout.quickTip')))}` : ''}${chargeTexts(r).map((x) => `<div class="small whatif-dim" data-charge>${esc(localizeDesc(x, names))}</div>`).join('')}${r.gain !== undefined && whyNot(r, t) ? `<div class="small whatif-dim" data-not-taken="${esc(r.notTaken)}">${esc(whyNot(r, t))}</div>` : ''}</td>`;
        if (r.party && r.gain === undefined) return `${first}<td colspan="5" class="whatif-dim" data-not-taken="${esc(r.notTaken)}">${esc(whyNot(r, t))}</td></tr>`;
        // Not measured: the reason in place of its figures.
        if (!r.levels) return `${first}<td colspan="5" class="whatif-dim">${t('loadout.' + r.status, { ability: r.missing ? word(r.missing) : '' })}</td></tr>`;
        return `${first}${fresh(r)}${gainCell(r.gain, r.gainPm, t, byWave(r) ? null : floor, '', byWave(r))}<td class="num">${num(r.books)}</td><td class="num">${r.costBound === 'upper' ? '≤ ' : ''}${num(r.cost)}</td>${paysBack(r)}</tr>`;
    };
    return Object.entries(result?.loadout || {}).filter(([, l]) => l.final?.length).map(([player, l]) => {
        // A party's own: the measure that ranked it (the waves while it fails the tier), else the search's goal.
        const party = !!l.final[0].party, by = l.final[0].rankedBy ?? result.goal, gain = party && !hasBuyer(by) ? goalKey('col.partyGain', by) : 'loadout.col.gain', tip = party && hasBuyer(by) ? 'loadout.col.gainTipParty' : gain + 'Tip';
        const head = [['#'], [t('loadout.col.order')], [t('loadout.col.fresh')], [t(gain), true, t(tip)], [t('loadout.col.books'), true], [t('col.cost'), true], [t('result.paysBackIn'), true]]
            .map(([text, isNum, tip]) => `<th${isNum ? ' class="num"' : ''}>${esc(text)}${tip ? help(esc(tip)) : ''}</th>`).join('');
        const twoPasses = (l.stages || []).some((s) => s.stage === 'specials');
        return `<div class="whatif-h whatif-chips" data-loadouts="${esc(player)}"><span>${esc(t('loadout.title', { player }))} <span class="text-secondary fw-normal small">· ${esc(t(party ? 'loadout.titleNoteParty' : 'loadout.titleNote'))}</span></span></div>` +
            `<table class="table table-sm whatif-table whatif-loadouts"><thead><tr>${head}</tr></thead><tbody>${l.final.map(row).join('')}</tbody></table>` +
            (twoPasses ? `<div class="small whatif-dim" data-two-passes>${esc(t(party ? 'loadout.specialsAfter' : 'loadout.twoPasses'))}</div>` : '');
    }).join('');
}
