// A dungeon in the What-if window (docs/codebase/whatif-dungeons.md, "In the window"): the Zone list's two groups, the tiers and goals a place has, and what
// the result shows of a dungeon: its figures as the party stands, what a finished run is worth, the two columns of the chosen changes and why a search was not
// made. DOM-free, as panel.mjs is: every figure is a field of the result, a party figure divided by the party's size, since the window's figures are per player.
// panel.mjs and this file import each other: only inside functions, so the order they load in does not matter.
import { esc, num, chip, help, plainFig, fit } from './panel.mjs';
import { fixedHtml, percentHtml } from '../numberFormat.js';
import { DUNGEON_GOALS, dungeonOf, keysAgainstChests, waveShown } from './dungeon.mjs';

// ---- The setup ----
// Only profit has a buyer's gain and a payback; EXP, completed runs and tokens are the whole party's.
export const hasBuyer = (goal) => goal === 'profit';
export const isDungeonGoal = (goal) => DUNGEON_GOALS.includes(goal);
// Whether a row (or a round, by its goal) was ranked by the waves the party reaches: a tier it fails has no profit to rank by (tools/whatif/core.mjs, dungeon.mjs measureOf).
export const byWave = (row) => row?.rankedBy === 'wave' || row?.goal === 'wave';
// The goal a row's figures are in: what ranked it, else the search's.
export const goalOf = (row, result) => row?.rankedBy ?? result.goal;
// A goal the window has words for; anything else (an older or a newer result) reads as profit.
export const goalWord = (goal) => (goal === 'exp' || isDungeonGoal(goal) ? goal : 'profit');
// The key of a text that differs by goal: `key` for profit and EXP, key + 'Runs' / 'Tokens' for a dungeon's own goals, key + 'Waves' for what the waves ranked.
export const goalKey = (key, goal) => key + ({ runs: 'Runs', tokens: 'Tokens', wave: 'Waves' }[goal] ?? '');

// The game's dungeons in the game's order: [{ hrid, name, maxTier }].
export const dungeonsOf = (actions) => Object.values(actions).filter((a) => dungeonOf(a)).sort((a, b) => a.sortIndex - b.sortIndex).map((a) => ({ hrid: a.hrid, name: a.name, maxTier: a.maxDifficulty }));
// The tier a place takes when `tier` was picked: the same, or T0 when the place has no such tier. maxTier null: every tier there is.
export const tierAt = (tier, maxTier) => (maxTier === null || Number(tier) <= maxTier ? String(tier) : '0');
// The goal that stays when the place changes: a dungeon's own goal is profit on a planet.
export const goalAt = (goal, dungeon) => (!dungeon && isDungeonGoal(goal) ? 'profit' : goal);
// The token setting shows where it changes something: a search for profit in a dungeon.
export const tokensShown = (goal, dungeon) => dungeon && goal === 'profit';

// ---- The result ----
// Completed runs an hour, written as finely as the margin tells them apart (6.29 ± 0.01): two changes often differ by less than a tenth of a run.
export function runsHtml(f) {
    if (!f || !Number.isFinite(f.v)) return '—';
    const pm = f.pm > 0 ? f.pm : null, places = pm === null ? 2 : Math.min(4, Math.max(0, -Math.floor(Math.log10(pm)))), unit = 10 ** places;
    return fixedHtml(f.v, places) + (pm === null ? '' : ' ± ' + fixedHtml(Math.ceil(Math.round(pm * unit * 1e6) / 1e6) / unit, places));
}
export function shareHtml(f) {
    if (!f || !Number.isFinite(f.v)) return '—';
    return percentHtml(fit(100 * f.v, 100 * f.pm)) + (f.pm > 0 ? ' ± ' + percentHtml(fit(100 * f.pm, 100 * f.pm)) : '');
}
const perPlayer = (f, n) => (f ? { v: f.v / n, pm: f.pm === null ? null : f.pm / n } : null);
const slugOf = (hrid) => String(hrid).split('/').pop();
const itemName = (names) => (hrid) => names?.get('itemNames', slugOf(hrid)) ?? slugOf(hrid);
const listed = (hrids, names) => hrids.map(itemName(names)).join(', ');

// The chips of a measured dungeon, the party as it stands; [] for any other place, or a dungeon refused before any run. The first is the profit every gain
// is measured against, tokens counted as the search counts them, and the last the profit with the tokens counted the other way.
export function dungeonChips(result, t, names = null) {
    const d = result?.dungeon;
    if (!d?.seeds) return [];
    const n = result.partySize || 1, zero = result.options?.tokens === 'zero';
    const one = (key, k, v, tip, cls = '') => `<span data-dungeon="${key}">${chip(`<span class="whatif-chip-k">${esc(k)}</span> ${v}`, cls, esc(tip))}</span>`;
    const coin = (f) => { const p = perPlayer(f, n); return p ? plainFig(p.v, p.pm) : '—'; };
    const base = zero ? d.profitTokensZeroPerDay : d.profitPerDay, other = zero ? d.profitPerDay : d.profitTokensZeroPerDay;
    const range = t('dungeon.rangeTip', { pct: Number((100 * (d.coverage ?? 0.99)).toFixed(4)), hours: Math.round(d.simHours) });
    const trades = Object.entries(d.perRun.tokens ?? {}).map(([h, x]) => (x.trade ? t('dungeon.trade', { token: itemName(names)(h), item: itemName(names)(x.trade.itemHrid), count: x.trade.count }) : t('dungeon.noTrade', { token: itemName(names)(h) })));
    return [
        one('profit', t('result.baseProfit'), coin(base), t(zero ? 'dungeon.profitZeroTip' : 'dungeon.profitTip') + ' ' + range),
        one('runs', t('dungeon.runs'), runsHtml(d.completedPerHour), t('dungeon.runsTip') + ' ' + range),
        one('failed', t('dungeon.failed'), shareHtml(d.failedShare), t('dungeon.failedTip', { completed: d.completed, failed: d.failed })),
        one('tokens', t('dungeon.tokens'), coin(d.tokenValuePerDay), trades.join(' ')),
        one('other', t(zero ? 'dungeon.profitShop' : 'dungeon.profitZero'), coin(other), t(zero ? 'dungeon.profitTip' : 'dungeon.profitZeroTip'), other?.v < 0 ? 'whatif-chip-warn' : ''),
    ];
}

// The mean wave the runs reached (dungeon.mjs waveShown), as finely as its margin tells: a word when every run is completed, a dash when none ended.
const waveHtml = (f, t) => { const w = waveShown(f); return w?.finished ? esc(t('dungeon.finished')) : runsHtml(w); };
// A tier the party fails as it stands (result.dungeon.failing): how badly, what the changes were ranked by, and whether the found ones get it through
// (dungeon.after, once the search has confirmed them). '' for a tier it passes, and for any other place.
export function failingBlock(result, t, running = false) {
    const d = result?.dungeon;
    if (!d?.failing || !d.seeds) return '';
    const words = (f) => ({ share: shareHtml(f.failedShare), wave: waveHtml(f, t), last: num(f.lastWave), limit: percentHtml(100 * d.failedLimit) }), after = d.after;
    const then = after ? t(after.failing ? 'dungeon.fails.still' : 'dungeon.fails.passes', words(after)) : running || result.steps?.length ? '' : esc(t('dungeon.fails.none'));
    return `<div class="mb-2 whatif-callout${after && !after.failing ? '' : ' whatif-warn'}" data-failing="${after ? (after.failing ? 'still' : 'passes') : 'now'}"><b>${esc(t('dungeon.fails.title'))}</b> ${t('dungeon.fails.now', words(d))}${then ? ` <b data-failing-after>${then}</b>` : ''} <span class="whatif-dim">${t('dungeon.fails.rule', words(d))}</span></div>`;
}

// What one finished run is worth to one player, under the chosen changes; '' with no dungeon.
export function runLine(result, t, names = null) {
    const r = result?.dungeon?.perRun;
    if (!r) return '';
    const { chests, keys, unknown } = keysAgainstChests(r, result.options?.tokens), open = [...new Set([...unknown, ...Object.keys(r.keys ?? {}).filter((h) => (r.unpriced ?? []).includes(h))])];
    const parts = [t('dungeon.run', { chests: num(chests), keys: num(keys), net: num(chests - keys) }), esc(t('dungeon.runRules'))];
    if (r.shut?.length) parts.push(esc(t('dungeon.shut', { items: listed(r.shut, names) })));
    if (open.length) parts.push(esc(t('dungeon.unpriced', { items: listed(open, names) })));
    return `<div class="small text-secondary mb-2" data-dungeon-run>${parts.join(' ')}</div>`;
}

// The columns of the chosen changes in a dungeon: the party with that change and all above it (the wave it reaches, on a tier it fails as it stands). '' for any other place.
export const stepHead = (result, t) => (result?.dungeon ? `<th class="num">${esc(t('dungeon.col.runs'))}${help(esc(t('dungeon.col.runsTip')))}</th><th class="num">${esc(t('dungeon.col.failed'))}</th>${result.dungeon.failing ? `<th class="num">${esc(t('dungeon.col.wave'))}${help(esc(t('dungeon.col.waveTip')))}</th>` : ''}` : '');
export const stepCells = (result, step, t) => (result?.dungeon ? `<td class="num" data-step-runs>${runsHtml(step.dungeon?.completedPerHour)}</td><td class="num" data-step-failed>${shareHtml(step.dungeon?.failedShare)}</td>${result.dungeon.failing ? `<td class="num" data-step-wave>${waveHtml(step.dungeon, t)}</td>` : ''}` : '');

// Why no change was searched (result.refused), or '' for a search that was made.
export function refusedBlock(result, t, names = null) {
    const why = result?.refused;
    if (!why) return '';
    const text = {
        'keys-over-chests': () => t(why.tokens === 'zero' ? 'dungeon.refused.keysZero' : 'dungeon.refused.keys', { keys: num(why.keys), chests: num(why.chests) }),
        'failed-runs': () => t('dungeon.refused.failed', { share: percentHtml(100 * why.failedShare.v), limit: percentHtml(100 * why.limit) }),
        'no-run': () => esc(t('dungeon.refused.noRun')),
        'no-token-price': () => esc(t('dungeon.refused.noTokenPrice', { items: listed(why.tokens, names) })),
    }[why.reason];
    return `<div class="whatif-callout" data-refused="${esc(why.reason)}"><b>${esc(t('dungeon.refused.title'))}</b> ${text ? text() : esc(why.reason)}</div>`;
}
