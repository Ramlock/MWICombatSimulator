// The What-if window's logic, DOM-free so it is tested in Node (tools/test/whatif-panel.mjs). The window talks to the
// local runner (docs/codebase/whatif-window.md): it sends the page's setup and the search settings, shows the runner's
// progress, and shows the optimizer's result.json as it is. It computes no figure: every number shown is a field of the
// result or of the progress (the UI is output only); the only thing it works out itself is which page slot an op names
// and where the page's setup differs from the one the search ran on.
import { EN as TRIG_EN, readChange, readList, changeWords, listWords, termOf } from './trigger-words.mjs';
import { whyLeftOut } from './leftOutWhy.mjs'; // why a change of another style or element was left out
import { applyOps, applyMeasured } from './applyOps.mjs';
import { numberHtml, formatNumber, unitOf } from '../numberFormat.js';
import { isMarketplace } from '../marketplace.mjs';
import { guildLevels } from '../guildLevels.mjs';
import { paybackDays, paybackUnit, HORIZON_DAYS } from './payback.mjs';
import { FIGURE_MIN_SEEDS, figureSeeds, hasFigure, isRough } from './figure.mjs';
import { marginOf, withRanges, coverageOf } from '../../tools/whatif/margin.mjs'; // the one ±
import { LOADOUT_BOX_TICKED, isLoadoutStage, isLoadoutPart, loadoutStageLabel, partLabel, partTip, partBits, partButtonTips, loadoutText, renderLoadoutRounds, renderLoadouts } from './loadoutPanel.mjs'; // the ability loadout search's blocks
import { hasBuyer, isDungeonGoal, goalKey, goalOf, byWave, runsHtml, dungeonChips, failingBlock, runLine, stepHead, stepCells, refusedBlock } from './dungeonPanel.mjs'; // a dungeon's parts of the result

// The optimizer's levers (tools/whatif/optimize.mjs LEVERS), in the order the window lists them. Seals and the
// Labyrinth are not levers. Ability books are two boxes: `abilitylevels` (books on the abilities held) and `books` (a new ability in a slot,
// a switch); the search measures each row's levels by their payback day (docs/codebase/payback.md). The window no longer offers `pairs`
// (the foods and drinks race tries whole combinations; the optimizer ignores the name) nor `skills` (the optimizer keeps the lever, only the
// window stops offering it). `def` = checked by default: every box starts ticked (a lever that needs an export stays ticked, its player is skipped and listed).
// Whether the two ability-book boxes start ticked: the one place their default is set.
export const BOOK_BOXES_TICKED = true;
export const LEVERS = [
    { id: 'equip', def: true },
    { id: 'foods', def: true },
    { id: 'drinks', def: true },
    { id: 'owned', def: true },
    { id: 'loadout', def: LOADOUT_BOX_TICKED }, // whole ability loadouts, in place of abilities, order and books for profit on a planet (loadoutPanel.mjs leverShown)
    { id: 'abilities', def: true },
    { id: 'order', def: true },
    { id: 'triggers', def: true },
    { id: 'houses', def: true },
    { id: 'abilitylevels', def: BOOK_BOXES_TICKED },
    { id: 'books', def: BOOK_BOXES_TICKED },
    { id: 'charms', def: true }, // another charm, or a higher level of the worn one, by the levels its XP brings (tools/whatif/charms.mjs); profit only (loadoutPanel.mjs leverShown)
    { id: 'shrines', def: true }, // guild shrines, capped by the guild's shrine level field (shrineCap)
];

export const API = {
    version: '/api/version',
    search: '/api/search',
    // since: the version of the live report the window has; the runner sends the report so far only when it has a newer one.
    status: (id, since) => '/api/search/' + encodeURIComponent(id) + (since ? '?since=' + encodeURIComponent(since) : ''),
    // want: what the press is for, 'stop' or 'run' (request.mjs pressActs).
    stop: (id, want) => '/api/search/' + encodeURIComponent(id) + '/stop?want=' + want,
    done: (id) => '/api/search/' + encodeURIComponent(id) + '/done',
    results: '/api/results',
    result: (id) => '/api/results/' + encodeURIComponent(id),
    // A saved search's round records (rounds.jsonl as one array): the chart's history of an earlier search.
    rounds: (id) => '/api/results/' + encodeURIComponent(id) + '/rounds',
};

// A level as it is written everywhere: "99.9 %" from 0.999.
export const sureText = (coverage) => Number((coverage * 100).toFixed(4)) + ' %';
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? numberHtml(v) : '—');
const plainNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? formatNumber(v) : '—'); // a number as plain text, for a title attribute (no markup)
const upper = (row) => row?.costBound === 'upper';
// A figure is read as "no change" (a player is not used to error margins) when its range reaches past 0 (strictly inside its ±), or smaller than
// `floor` (the size floor: result.basePerUser / 10000, worked out once in renderResult and passed down; null = no floor). The word
// replaces the value and its error, so they never show on different scales; the real value ("+288K ± 242K") is its hover title.
// Exactly its ± shows the number. Every ± here is the range at the search's level, by the runs the figure has (tools/whatif/margin.mjs withRanges, the one place), never one error. This is the one helper for the rule: every place that shows a value with its error goes through it.
const isNoChange = (v, half, floor) => Number.isFinite(v) && ((Number.isFinite(half) && Math.abs(v) < half) || (Number.isFinite(floor) && Math.abs(v) < floor));
const signedPlain = (v) => (v > 0 ? '+' : '') + formatNumber(v);
const realValue = (v, half) => signedPlain(v) + (Number.isFinite(half) ? ' ± ' + formatNumber(half) : '');
const noChange = (v, half, t) => `<span title="${esc(realValue(v, half))}">${esc(t('result.noChange'))}</span>`;
// Precision follows the error: a figure is written with no digit finer than its ± supports (the ± itself to its leading two digits), so a
// figure never reads "-2,118 ± 337k". `half`: the ± (the error, or half a range, which is symmetric: a t range around the figure). The one
// helper every figure with an error goes through, in the rounds table, the Best tables and the Each change alone table.
export function fit(v, half) {
    if (!Number.isFinite(v) || !(half > 0)) return v;
    const unit = 10 ** (Math.floor(Math.log10(half)) - 1);
    return Number((Math.round(v / unit) * unit).toFixed(Math.max(0, Math.round(-Math.log10(unit)))));
}
// A margin to its leading two digits, rounded up: beside a figure that is written in full (-5,000), 17,033 reads 18,000.
const fitUp = (half) => { const f = fit(half, half); return f >= half ? f : f + 10 ** (Math.floor(Math.log10(half)) - 1); };
// The margin (±) beside a figure is written in the figure's own unit and decimals as it is displayed (`shown`, after fit), rounded UP from the
// raw error `raw` (a margin is never written smaller than it is), to two digits at most: 2,293k ± 7,500 reads "2,293k ± 8k", 303k ± 300 reads "303k ± 1k", -6,100 ± 3,996 reads "-6,100 ± 4,000". A margin of 0
// or none has no unit to round up in: it reads as the plain number. The one helper every ± in the window goes through (html and plain text);
// the hover titles keep the full figures. The html span carries its unit (data-scale) so the ISO toggle and the column pass keep it.
const marginOptions = (shown) => { const u = unitOf(shown); return { scale: u.base, decimals: u.decimals }; };
const marginHtml = (shown, raw) => (raw > 0 ? numberHtml(fitUp(raw), '', marginOptions(shown)) : num(raw));
export const marginText = (shown, raw) => (raw > 0 ? formatNumber(fitUp(raw), { ...marginOptions(shown), up: true }) : formatNumber(raw));
// Half the width of a range [low, high] (the ± of a t range), null without one.
export const halfOf = (low, high) => (Number.isFinite(low) && Number.isFinite(high) ? (high - low) / 2 : null);
// The parts of "<figure> ± <error>": { main, err, zero }. A figure whose range reaches 0 (|v| <= ±) reads "≈ 0"; no error known (one run): the
// bare figure and err null; no figure: null.
function pmParts(v, half) {
    if (!Number.isFinite(v)) return null;
    if (!(half > 0)) return { main: num(v), err: null, zero: false };
    const zero = Math.abs(v) <= half;
    return { main: zero ? '≈ 0' : num(fit(v, half)), err: zero ? num(fit(half, half)) : marginHtml(fit(v, half), half), zero };
}
// "<figure> ± <error>" in one cell, greyed when the range reaches 0; "—" without a figure.
function pm(v, half) {
    const p = pmParts(v, half);
    if (!p) return '—';
    if (p.zero) return `<span class="whatif-dim">${p.err === null ? p.main : p.main + ' ± ' + p.err}</span>`;
    // A gain green, a loss red (its minus sign says it too), the error dim: as in gainCell.
    return `<span class="${v < 0 ? 'whatif-loss' : 'whatif-gain'}">${p.main}</span>${p.err === null ? '' : '<span class="whatif-pm"> ± ' + p.err + '</span>'}`;
}
// One table cell for a figure that rests on runs: the party gain, the buyer's gain (rounds tables and Best tables) and the payback of a rounds-table
// row (the one helper for these columns). `seeds`: the runs the figure rests on (null = not known, an older result: the figure is drawn). Fewer than
// FIGURE_MIN_SEEDS: a dim "—" and a hover text, in every such column alike.
function figCell(html, t, seeds = null) {
    if (Number.isFinite(seeds) && seeds < FIGURE_MIN_SEEDS) return `<td class="num whatif-dim" title="${esc(t('rounds.needsMoreRuns'))}">—</td>`;
    return `<td class="num">${html}</td>`;
}
export const pmCell = (v, half, t, seeds = null) => figCell(pm(v, half), t, seeds);
// A rough figure (figure.mjs isRough): the number and its ± as they are, never "≈ 0" (nearly every range reaches 0 that early), with no gain or loss colour; its row is greyed (whatif-rough).
export const plainFig = (v, half) => roughFig(v, half); // the same for a figure that is no gain (dungeonPanel.mjs)
const roughFig = (v, half) => (!Number.isFinite(v) ? '—' : half > 0 ? num(fit(v, half)) + ' ± ' + marginHtml(fit(v, half), half) : num(v));
const roughCell = (html) => `<td class="num">${html}</td>`;
// One figure in a line of text: "no change", or "<value> ± <range>" (the value alone with no range known: one run).
const figure = (v, half, t, floor, waves = false) => (isNoChange(v, half, floor) ? noChange(v, half, t) : waves ? runsHtml({ v, pm: half }) : num(fit(v, half)) + (Number.isFinite(half) ? ' ± ' + marginHtml(fit(v, half), half) : ''));
// One cell for a gain and its error, "<value> ± <error>": "no change" (the real value as title) when it reads as no change.
// unit: the word after it ('' for none). waves: a gain in waves, written with the decimals its error has (5.00 ± 0.03; a Coin figure's own decimals would make it 5 ± 1).
function gainCell(v, half, t, floor, unit = '', waves = false) {
    if (isNoChange(v, half, floor)) return `<td class="num whatif-dim" title="${esc(realValue(v, half))}">${esc(t('result.noChange'))}</td>`;
    // A gain is green and a loss red (its minus sign says it too); the error after it is dim.
    return `<td class="num ${v < 0 ? 'whatif-loss' : 'whatif-gain'}">${waves ? runsHtml({ v, pm: half }).replace(/ ± (.*)$/, '<span class="whatif-pm"> ± $1</span>') : num(fit(v, half)) + (Number.isFinite(half) ? '<span class="whatif-pm"> ± ' + marginHtml(fit(v, half), half) + '</span>' : '')}${unit}</td>`;
}
// What the waves ranked is in waves, which stand beside other rows' Coin: the word goes with the figure, and the Coin floor of "no change" does not apply.
const waveUnit = (row, t) => (byWave(row) ? ' ' + esc(t('dungeon.waves')) : '');
// A chosen change or filling shows its fresh reading (the optimizer's pick check: the same change measured again on fresh seeds
// against what was chosen before it) in place of the search's own: [value, ±] of a pair of fields (withRanges) from `fresh` when it has both,
// else from `row` (an older result with no fresh reading, and a row that has none). Output only: every figure is a field.
const reading = (fresh, row, valueKey, errorKey) => (Number.isFinite(fresh?.[valueKey]) && Number.isFinite(fresh?.[errorKey]) ? [fresh[valueKey], fresh[errorKey]] : [row[valueKey], row[errorKey]]);

// slots: [{ id: "1", name: "<tab name>", json: "<the slot's setup JSON>" }] for the players in the search.
// The setups the runner gets: each slot's JSON with its name, in the optimizer's setup format.
export function pageSetups(slots) {
    return slots.map((s) => ({ ...JSON.parse(s.json), name: s.name }));
}

// Whether a player slot (its setup JSON, as the page keeps it) holds a character: some skill level above 1, some equipment, or
// some food, drink or ability chosen. An untouched tab is the page's empty player (every level 1, nothing chosen) and does not;
// an import (a party's or one player's) or a hand-made setup does. Zone, simulation time, house rooms, triggers, achievements
// and the name are not looked at. The window ticks the players that hold one when it opens (whatIfRenderChoices).
export function slotHasData(json) {
    let s;
    try { s = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return false; }
    if (!s || typeof s !== 'object') return false;
    const p = s.player || {};
    if (Object.keys(p).some((k) => /Level$/.test(k) && Number(p[k]) > 1)) return true;
    if ((p.equipment || []).some((e) => e && e.itemHrid)) return true;
    const list = (v) => (Array.isArray(v) ? v : Object.values(v?.['/action_types/combat'] ?? v ?? {}));
    if ([...list(s.food), ...list(s.drinks)].some((x) => x && x.itemHrid)) return true;
    return Object.values(s.abilities || {}).some((a) => a && a.abilityHrid);
}

// The window's player ticks when it opens. hasData: one boolean per player tab, in tab order (slotHasData of its slot). kept: what openTicks
// returned at the last open, with `ticked` brought up to date by the window's own tick changes since; null on the page load's first open.
// First open: the players whose slot holds a character, or the first player when none does. Every later open: the window's ticks as it was left (a close and reopen forgets
// nothing), plus a player whose slot came to hold a character since the last open (a new import or setup). A slot that held one already
// keeps its tick as left, even when a new import replaced it; one that held a character and holds none now (its tab cleared, or a group import
// that did not carry it) is unticked. Returns { ticked, hadData } (slot ids as strings), to keep for the next open.
export function openTicks(hasData, kept) {
    const ids = hasData.map((_, i) => String(i + 1));
    const withData = ids.filter((_, i) => hasData[i]);
    // A first open with no slot holding a character ticks the first player.
    if (!kept) return { ticked: withData.length ? withData : ids.slice(0, 1), hadData: withData };
    const had = new Set(kept.hadData);
    const left = new Set(kept.ticked);
    // A slot that held a character at the last open and holds none now (cleared, or emptied by a group import) is unticked; a slot ticked
    // by hand that never held one stays ticked.
    const has = (id) => withData.includes(id);
    return { ticked: ids.filter((id) => (left.has(id) && (has(id) || !had.has(id))) || (has(id) && !had.has(id))), hadData: withData };
}

// ---- The Search ticks: which players in the simulation the search tries changes on ----
// Every player is searched unless the user took the player's Search tick off. The names taken off are kept in the browser (one key, a JSON list), by
// character name whatever the party: the same key a budget and an export go by.
export const SEARCH_OFF_KEY = 'whatIfNotSearched';
// A tab with no character name ("Player 2"): whoever sits in it next is someone else, so it is never kept.
const isTabName = (name) => /^Player \d+$/.test(name);
export function parseSearchOff(text) {
    try { const l = JSON.parse(text); return Array.isArray(l) ? l.filter((n) => typeof n === 'string' && n && !isTabName(n)) : []; } catch (e) { return []; }
}
export const searchOffText = (names) => JSON.stringify([...new Set(names)].filter((n) => !isTabName(n)).sort());

// The searched players the notice above Start names: those with no learned-ability list in their kept export (none kept, or one without the list), for
// whom the search tries no other ability. searched: [{ name, kept }]. tick: the Abilities box ({ disabled, checked }); a box the user unticked asks for
// no such changes, so nobody is named, while a box that is off for want of a list still names them.
export function noAbilityList(searched, tick) {
    if (!tick || (!tick.disabled && !tick.checked)) return [];
    return searched.filter((p) => !exportHolds(p.kept, 'abilities')).map((p) => p.name);
}

// The request body of POST /api/search (delivery design, section 10). budgets: { "<player>": coin }.
// marketplace: the market snapshot fetched when the search starts ({ marketData, timestamp }), sent as it came.
// players: the names of the players searched (the window's Search ticks), every slot when not given; the others are in the simulation as they stand.
// The search refuses a budget of a player it does not search, so budgets and exports are those of the searched ones only.
// comDrop, comExp (levels, 0 = off) and mooPass: the page's community buffs and MooPass, as its own simulation uses them (getSimExtra). Sent only where they
// differ from what a search runs with when it is told nothing (COMMUNITY_LEVEL, no MooPass), so a request at those values is the one it always was: same id, same runs.
// seals: the seals ticked on the page (seals.mjs sealsOf), sent only when at least one is.
// tokens: how a dungeon's tokens are counted, sent only when they count as 0 ('zero').
export const COMMUNITY_LEVEL = 20;
export function searchBody({ slots, players, goal, budgets, levers, zone, tier, marketplace, exports, maxPayback, shrineCap, minGainPct, rules, comDrop, comExp, mooPass, seals, cowbells, tokens, sure }) {
    const setups = pageSetups(slots);
    const options = {};
    if (zone) options.zone = zone;
    if (tier !== undefined && tier !== null && tier !== '') options.tier = Number(tier);
    if (marketplace) options.marketplace = marketplace;
    // "Rules: live / test server": a page on Test server searches on the test rules (the runner passes --rules test); live sends nothing,
    // so a live request is the one it was before the switch.
    if (rules === 'test') options.rules = 'test';
    if (Number.isFinite(comDrop) && comDrop !== COMMUNITY_LEVEL) options.comdrop = comDrop;
    if (Number.isFinite(comExp) && comExp !== COMMUNITY_LEVEL) options.comexp = comExp;
    if (mooPass) options.moopass = true;
    if (seals) options.seals = seals;
    // The page's Cowbell setting (Price Settings): sent only when on, so a request with it off, and its search id, is the one it was before the setting.
    if (cowbells === true) options.cowbells = true;
    if (tokens === 'zero') options.tokens = 'zero';
    const searched = setups.map((s) => s.name).filter((n) => !players || players.includes(n));
    const ofSearched = (map) => Object.fromEntries(Object.entries(map || {}).filter(([n]) => searched.includes(n)));
    const body = { setups, options, goal, budgets: ofSearched(budgets), levers, players: searched };
    // exports: { "<player name>": that player's character export }, only for players that have one.
    const sent = ofSearched(exports);
    if (Object.keys(sent).length) body.export = sent;
    // The payback limit in days (0 = no limit): the runner passes it to the search as --max-payback.
    if (maxPayback !== undefined && maxPayback !== null && maxPayback !== '') body.maxPayback = Number(maxPayback);
    // The smallest gain worth showing, in % of the buyer's own profit per day (src/whatif/minGain.mjs): sent as --min-gain-pct, the default too:
    // an older runner has another default of its own.
    if (Number.isFinite(minGainPct)) body.minGainPct = minGainPct;
    // How sure the search must be, in % (src/whatif/howSure.mjs): always sent, 99 when the slider is untouched; a search with none keeps the levels from before it (tools/whatif/level.mjs).
    if (Number.isFinite(sure)) body.sure = sure;
    // The guild's shrine levels, only with Shrines ticked (--shrine-cap): { <shrine slug>: level } for the filled fields (a shrine left empty =
    // the game's maximum, sent as nothing); a plain number (the older single field) stays one level for every shrine.
    const caps = shrineCapBody(shrineCap);
    if (caps !== null && (levers || []).includes('shrines')) body.shrineCap = caps;
    return body;
}

// The character export (the userscript's "Copy character export"): a JSON object with an inventory, a learned-ability list or the liquid Coin.
// The levers that skip a player with none (the optimizer's skippedNoExport). Ability levels are not among them: without
// the export they keep their labelled upper-bound cost.
export const EXPORT_LEVERS = ['owned', 'abilities', 'books'];
// Whether a kept export (or null) holds what a lever reads: the inventory for owned, the learned-ability list for abilities and books (New abilities, a switch). An export may carry one only.
const EXPORT_FIELD = { owned: 'inventory', abilities: 'learnedAbilities', books: 'learnedAbilities' };
export const exportHolds = (kept, lever) => Array.isArray(kept?.[EXPORT_FIELD[lever]]);
export const exportKey = (name) => 'whatIfExport:' + name;
// The boxes of the levers that need a character export ("Items you own", "Abilities"): off, unticked and not interactable (with a tooltip
// saying why) while no searched player's kept export holds what the lever reads (exportHolds), and on, ticked, the moment one does. `hasExport`:
// some searched player's does; `wasDisabled`: the box was off before (true on the first draw); `wasChecked`: its tick before. Returns the box's state.
export function exportLeverView({ hasExport, wasDisabled, wasChecked }, t) {
    if (!hasExport) return { disabled: true, checked: false, title: t('exportLeverOff') };
    return { disabled: false, checked: wasDisabled ? true : !!wasChecked, title: '' };
}
export function parseExport(text) {
    try {
        const d = JSON.parse(text);
        if (d && typeof d === 'object' && !Array.isArray(d) && (Array.isArray(d.inventory) || Array.isArray(d.learnedAbilities) || keptCoin(d) !== null)) return { ok: true, data: d };
    } catch (e) { /* not JSON */ }
    return { ok: false };
}
// What a player's budget box starts at while nobody typed in it: the liquid Coin of that player's kept export (its `coin`, written by
// the tracker in the character export and, from 0.17.3, in "Import party from game"; the copied party text carries none), as a whole number; '' (no limit) with no kept export or no `coin` in it.
// A kept coin of 0 also gives '' (no limit: 0 means no limit to the search), and noCoinHeld says so under the box.
const keptCoin = (kept) => { const coin = Number(kept?.coin); return kept && kept.coin !== undefined && kept.coin !== null && kept.coin !== '' && Number.isFinite(coin) && coin >= 0 ? Math.floor(coin) : null; };
export function budgetDefault(kept) {
    const coin = keptCoin(kept);
    return coin ? String(coin) : '';
}
// Whether the kept export shows no Coin held (its coin is 0): the window then notes it under the empty box.
export const noCoinHeld = (kept) => keptCoin(kept) === 0;

// The mark under a player's budget: where that player's owned items and abilities come from. kept: the stored export or null.
export function exportStatus(kept, t) {
    const items = exportHolds(kept, 'owned'), abilities = exportHolds(kept, 'abilities');
    return t(items && abilities ? 'exportFromTracker' : items ? 'exportItemsOnly' : abilities ? 'exportAbilitiesOnly' : 'exportFromNone');
}

// The request with the market snapshot fetched now (delivery design section 3). Returns { body }, or { error } when
// the fetch fails or answers no snapshot: then no search starts (no fallback to an older snapshot).
export async function searchRequest(params, getMarketplace) {
    let marketplace;
    try { marketplace = await getMarketplace(); } catch (e) { return { error: String(e?.message || e) }; }
    if (!isMarketplace(marketplace)) return { error: 'no marketData or timestamp' };
    return { body: searchBody({ ...params, marketplace }) };
}

// The settings of a request, without its prices: the body searchBody builds with no market snapshot, as one string. Two starts with the
// same key differ only in their prices; the window offers Resume on a stopped search while its settings still give the key it was started with.
// shrineCap as the window holds it: a number or text (one level for every shrine) or { <slug>: text } (the per-shrine fields) -> the body's form, null when empty.
export function shrineCapBody(cap) {
    if (cap === undefined || cap === null || cap === '') return null;
    if (typeof cap !== 'object') return Number(cap);
    const out = Object.fromEntries(Object.entries(cap).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '').map(([k, v]) => [k, Number(v)]));
    return Object.keys(out).length ? out : null;
}

// The guild's level of each combat shrine as the ticked players' imports carry it (the Combat Tracker's guildShrineLevels, kept with the slot):
// slot JSONs (strings or objects) -> { <shrine slug>: the highest whole level of 0 or more across them }, null when none carries one.
// The window fills each shrine field the user has not typed into from it.
export function shrineLevelsFromSlots(jsons) {
    const out = {};
    for (const json of jsons || []) {
        let set = json;
        if (typeof json === 'string') { try { set = JSON.parse(json); } catch { continue; } }
        const levels = set?.guildShrineLevels;
        if (!levels || typeof levels !== 'object') continue;
        for (const [slug, v] of Object.entries(levels)) if (Number.isInteger(v) && v >= 0) out[slug] = Math.max(out[slug] ?? 0, v);
    }
    return Object.keys(out).length ? out : null;
}

export const settingsKey = (params) => JSON.stringify(searchBody({ ...params, marketplace: null }));

// Apply ops to the page's slots. Returns { missing: [player names no slot holds] } and applies nothing when any op
// names a player the page does not hold; else { slots: { "<slot id>": "<new slot JSON>" } } for every slot an op touched.
// `base`: the setups the search started from (result.setups): the ops' measured result is written (applyMeasured), so a second press
// changes nothing. Without them (a report or a runner from before they were sent) the ops run on the page's own setups.
export function applyToSlots(slots, ops, base = null) {
    const names = new Set(slots.map((s) => s.name));
    const missing = [...new Set(ops.map((o) => o.player).filter((p) => !names.has(p)))];
    if (missing.length) return { missing };
    const touched = new Set(ops.map((o) => o.player));
    const measured = base && [...touched].every((n) => base.some((s) => s.name === n));
    const after = measured ? applyMeasured(pageSetups(slots), base, ops) : applyOps(pageSetups(slots), ops);
    const out = {};
    slots.forEach((s, i) => {
        if (!touched.has(s.name)) return;
        const { name, ...rest } = after[i];
        out[s.id] = JSON.stringify(rest);
    });
    return { slots: out };
}

// The ops of the first n chosen steps, in order ("Apply 1 to n").
export const stepsOps = (result, n) => result.steps.slice(0, n).flatMap((s) => s.ops || []);

// The best foods and drinks the search chose first (result.baselineOps; every other row is measured on top of them). Every Apply
// puts them in first, then its own ops, so one click gives the measured setup. A result without the field (older) adds nothing.
const baselineOps = (result) => (Array.isArray(result.baselineOps) ? result.baselineOps : []);

// Where the page's setup differs from the result's base setups, on what the levers touch. Each difference:
// { player, field, page, result } with raw values (hrids, levels); a player missing on either side has field "player".
export function diffSetups(page, base) {
    const out = [];
    const byName = (list) => new Map((list || []).map((s) => [s.name, s]));
    const P = byName(page), B = byName(base);
    for (const name of new Set([...P.keys(), ...B.keys()])) {
        const p = P.get(name), b = B.get(name);
        if (!p || !b) { out.push({ player: name, field: 'player', page: p ? 'present' : 'absent', result: b ? 'present' : 'absent' }); continue; }
        const add = (field, x, y) => { if (JSON.stringify(x ?? null) !== JSON.stringify(y ?? null)) out.push({ player: name, field, page: x ?? null, result: y ?? null }); };
        for (const k of ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic']) add(k + 'Level', Number(p.player?.[k + 'Level']), Number(b.player?.[k + 'Level']));
        const eq = (s) => Object.fromEntries((s.player?.equipment || []).map((e) => [e.itemLocationHrid.replace('/item_locations/', ''), e.itemHrid + ' +' + Number(e.enhancementLevel)]));
        const pe = eq(p), be = eq(b);
        for (const slot of new Set([...Object.keys(pe), ...Object.keys(be)])) add(slot, pe[slot], be[slot]);
        const items = (s, k) => (s[k]?.['/action_types/combat'] || []).map((x) => x?.itemHrid || null);
        const pf = items(p, 'food'), bf = items(b, 'food'), pd = items(p, 'drinks'), bd = items(b, 'drinks');
        for (let i = 0; i < Math.max(pf.length, bf.length); i++) add('food ' + (i + 1), pf[i] || null, bf[i] || null);
        for (let i = 0; i < Math.max(pd.length, bd.length); i++) add('drink ' + (i + 1), pd[i] || null, bd[i] || null);
        const ab = (s) => (s.abilities || []).map((a) => (a?.abilityHrid ? a.abilityHrid + ' ' + Number(a.level) : null));
        const pa = ab(p), ba = ab(b);
        for (let i = 0; i < Math.max(pa.length, ba.length); i++) add('ability ' + (i + 1), pa[i] || null, ba[i] || null);
        const rooms = (s) => Object.fromEntries(Object.entries(s.houseRooms || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]));
        const pr = rooms(p), br = rooms(b);
        for (const r of new Set([...Object.keys(pr), ...Object.keys(br)])) add(r, pr[r] ?? 0, br[r] ?? 0);
        // The guild's shrines, read as the import reads them (guildLevels), each under its shrine's id, which has a name; no level is level 0.
        const shrines = (s) => Object.fromEntries(Object.entries(guildLevels(s)).map(([k, v]) => [k.replace(/^\/guild_buffs\/(\w+)_combat$/, '/guild_shrines/$1'), Number(v) || 0]));
        const ps = shrines(p), bs = shrines(b);
        for (const k of new Set([...Object.keys(ps), ...Object.keys(bs)])) add(k, ps[k] ?? 0, bs[k] ?? 0);
        const pt = p.triggerMap || {}, bt = b.triggerMap || {};
        for (const h of new Set([...Object.keys(pt), ...Object.keys(bt)])) add('triggers ' + h, pt[h], bt[h]);
    }
    return out;
}

// Under the progress of a search that ended: why it failed (the page's own search says so when the browser has no room for it: storeFull), or that its report could not be stored (notStored).
function endNote(status, t) {
    const text = status.state === 'error' ? (status.storeFull ? t('storeFull') : status.error) : status.notStored ? t('notStored') : '';
    return text ? `<div class="whatif-callout whatif-callout-danger">${esc(text)}</div>` : '';
}

// Progress line from GET /api/search/<id>: the runner's own fields, shown as they come.
// `charts` (chartView.mjs shownCharts): { openable, opened, noChart, blank, old }, stage names: openable, the rows that open their own chart and list (by a click on the row or by its button);
// opened, the ones that are open; noChart, the ones ended before their first round finished, blank and old: each says so in its Details, and opens nothing.
export function renderProgress(status, t, pressed = null, stopping = false, names = null, charts = null) {
    if (!status) return '';
    const p = status.progress || {};
    if (Array.isArray(p.parts) && p.parts.length) return renderParts(status, t, pressed, stopping, names, charts);
    const parts = [`<b>${esc(t('state.' + status.state))}</b>`];
    if (p.stage) parts.push(p.stage === 'dungeon' ? esc(t('dungeon.stage')) : esc(t('progress.stage')) + ' ' + esc(p.stage));
    if (p.candidatesLeft !== undefined) parts.push(esc(t('progress.candidatesLeft')) + ' ' + num(p.candidatesLeft));
    if (p.runsPlanned !== undefined) parts.push(esc(t('progress.runs')) + ' ' + num(p.runsDone) + ' / ' + num(p.runsPlanned));
    if (p.secondsPerRun !== undefined) parts.push(esc(t('progress.secondsPerRun')) + ' ' + num(p.secondsPerRun));
    if (p.etaSeconds !== undefined && p.etaSeconds !== null) parts.push(esc(t('progress.eta')) + ' ' + esc(duration(p.etaSeconds)));
    let html = parts.join(' · ');
    if (p.runsPlanned > 0) {
        const pct = Math.min(100, Math.max(0, (p.runsDone / p.runsPlanned) * 100));
        html += `<div class="progress whatif-progress mt-1" style="height: 6px;"><div class="progress-bar" style="width: ${pct}%"></div></div>`;
    }
    html += endNote(status, t);
    return html;
}

// Stacked rows from progress.parts (one per part of the search; output only, every figure is a field of the part).
// Params given to t() here are already-escaped HTML (num()), so the translated line is not escaped again.
const fill = (t, key, params) => t(key, params);
// A count with a noun after it: the key's own singular (key + 'One', in every language) when the count is 1.
const plural = (t, key, n, params) => t(Number(n) === 1 ? key + 'One' : key, params);
// A part's key (the buttons' data-whatif-part, and the pressed button main.js keeps): the same part keeps the same key across polls.
export const partKey = (r) => r.kind + ':' + (r.index ?? 0);
// The stage name a part's round records go by (tools/whatif/core.mjs), or null for a row that is no part of its own.
export const partStage = (r) => (r.kind === 'step' ? `greedy step ${r.index}` : ['foods', 'drinks', 'charms', 'screen', 'base', 'confirmation'].includes(r.kind) ? r.kind : isLoadoutPart(r) ? `${r.kind.replace('-', ' ')} ${r.index}` : null);
// A race over budget groups ('<stage> groups') belongs to its stage.
export const ownStage = (stage) => String(stage).replace(/ groups$/, '');
// The part of a running search that the charts, the list and the chips are of (the one place that decides it): the one whose picks are checked, else the one that runs, else (between two
// parts) the last one started. { row, stage (partStage) }, or null where no part decides: the search does not run, no part has started, or the progress has no parts.
export function partOnShow(status) {
    const parts = status?.state === 'running' && Array.isArray(status.progress?.parts) ? status.progress.parts : [];
    const started = parts.filter((r) => r.state !== 'waiting' && r.state !== 'skipped');
    const row = started.find((r) => r.checking) ?? started.find((r) => r.state === 'running') ?? started[started.length - 1];
    return row ? { row, stage: partStage(row) } : null;
}
// The round record the list and the chips draw: `round`, or null when it is another part's than the one on show.
export const roundOnShow = (round, part) => (round && part && ownStage(round.stage) !== part.stage ? null : round);
// The line in the list's place while the part on show runs and has no record yet; '' for any other.
export const renderNoRound = (part, t) => (part && part.stage !== null && part.row.state === 'running' ? `<div class="small whatif-dim" data-no-round="${esc(part.stage)}"><b>${esc(rowLabel(part.row, t))}</b> · ${esc(t(['base', 'charms', 'confirmation', 'loadout-party'].includes(part.row.kind) ? 'rows.atEnd' : 'chart.noFigures'))}</div>` : '');
// The button that opens and closes a row's own chart and list, for the keyboard and as the sign that the row can be clicked; '' for a row with nothing to open.
function rowOpener(r, label, charts, t) {
    const stage = partStage(r);
    if (stage === null || r.state === 'waiting' || r.state === 'skipped' || !charts?.openable?.includes(stage)) return '';
    const open = charts.opened.includes(stage), title = esc(t(open ? 'rows.close' : 'rows.open', { row: label }));
    return `<button type="button" class="whatif-row-open" data-whatif-chart="${esc(stage)}" aria-expanded="${open}" aria-label="${title}" title="${title}">${open ? '▾' : '▸'}</button>`;
}
// Right under an open row, over the table's whole width: the place of its chart and list, which main.js puts in (whatIfSlot) and no redraw of the table touches (morph.mjs).
const openPart = (stage) => `<tr class="whatif-open-part" data-morph-key="${esc(stage)}"><td colspan="${PART_COL_WIDTHS.length}"><div data-row-slot="${esc(stage)}" data-morph-own></div></td></tr>`;
// The window's status poll (main.js whatIfPoll, the one poll loop): the wait before the next poll. POLL_MS normally; FAST_POLL_MS while a press is
// still to show: until `fastUntil` (set FAST_FOR_MS after a press of Stop, Resume or a stage button), and, for a pressed stage button, as long as
// its part is still running (a stage normally ends within a poll or two of the press; this keeps the poll fast if it takes longer than FAST_FOR_MS).
export const POLL_MS = 1000, FAST_POLL_MS = 250, FAST_FOR_MS = 30000;
export function pollDelay(status, pressed, now, fastUntil) {
    if (now < fastUntil) return FAST_POLL_MS;
    const parts = status?.progress?.parts;
    if (pressed && Array.isArray(parts) && parts.some((r) => partKey(r) === pressed.key && r.state === 'running')) return FAST_POLL_MS;
    return POLL_MS;
}
// The name of a greedy-step race by the change it looks for: the screen is the race for change 1 (progress.partScreen), the race of
// "greedy step n" (the search's stage name, tools/whatif/core.mjs) runs after change n and looks for change n + 1. The one place the +1 is made.
const stepLabel = (t, index) => t('progress.partStep', { n: Number(index) + 1 });
// The name a stage of a round record goes by in the window ('foods', 'drinks', 'screen', 'greedy step N'): the same words the progress parts use (the chart's titles).
export function stageLabel(stage, t, players = null) {
    if (isLoadoutStage(stage)) return loadoutStageLabel(stage, t, players);
    const s = String(stage), step = /^greedy step (\d+)$/.exec(s), groups = /^(.+) groups$/.exec(s);
    // A set that did not fit the budgets races its budget groups as a race of its own ('screen groups', 'greedy step N groups').
    if (groups) return t('chart.groupsStage', { stage: stageLabel(groups[1], t) });
    return s === 'foods' ? t('progress.partFoods') : s === 'drinks' ? t('progress.partDrinks') : s === 'charms' ? t('progress.partCharms') : s === 'screen' ? t('progress.partScreen') : step ? stepLabel(t, step[1]) : s;
}
// A progress row's name.
export function rowLabel(r, t) {
    return isLoadoutPart(r) ? partLabel(r, t)
        : r.kind === 'foods' ? t('progress.partFoods')
        : r.kind === 'drinks' ? t('progress.partDrinks')
        : r.kind === 'charms' ? t('progress.partCharms')
        : r.kind === 'screen' ? t('progress.partScreen')
        : r.kind === 'halving' ? t('progress.partHalving', { n: r.index })
        : r.kind === 'steps' ? t('progress.partStepsShort')
        : r.kind === 'step' ? stepLabel(t, r.index)
        : r.kind === 'moreSteps' ? t('progress.partMoreSteps', { n: r.stepsLeft })
        : r.kind === 'base' ? t('progress.partBase')
        : t('progress.partConfirmation');
}
// The two buttons of the race stage that runs now (main.js posts API.done with the mode): "Accept current winner" (only while some pool without a
// lock has a leader whose figure is shown with a gain above 0: row.acceptable) and "Skip <stage>". Both end the stage at once (its runs in flight
// are ended): Accept with its pick as it is, Skip with nothing taken. `pressed` ({ key, mode }, main.js): the button pressed on this part stays drawn
// in its pending state ("Accepting…" / "Skipping…", whatif-pending), both buttons disabled (the second press would change the first). `stopping`:
// the Start / Stop button reads Stopping, so both are drawn disabled in place (the row keeps its shape). The state is in the markup, so the redraw
// of the next poll gives the same button.
// The window's small parts: a chip (a short fact, its label dim), a help mark (a sentence on hover and on keyboard focus; `tip` is escaped
// html), a labelled figure, and a change "from → to" split in two (the text is escaped html; "->" or "→" splits it; a change of several
// parts, each "a -> b" and joined by ", " like a shrine row's all five, splits each part, so no raw "->" is left).
const chip = (html, cls = '', tip = '') => `<span class="whatif-chip${cls ? ' ' + cls : ''}"${tip ? ` title="${tip}"` : ''}>${html}</span>`;
const help = (tip) => (tip ? `<span class="whatif-help" tabindex="0" data-tip="${tip}">?</span>` : '');
// A books or switch row's marks (its `book`: mark, knee, to, upTo, byBudget; docs/codebase/payback.md): "not even" with the knee's levels, "evenness
// assumed", "held by the budget" when it stops at fewer levels than its gain is worth, and "up to N" when the gain's range leaves levels unsettled. Html, each mark a chip after the change (empty for any other row).
const bookMarks = (b, t) => (!b ? '' : [
    b.mark === 'notEven' && b.knee ? chip(esc(t('books.notEven', { from: b.knee.from, to: b.knee.to })), 'whatif-chip-warn', esc(t('books.notEvenTip', { from: b.knee.from, to: b.knee.to }))) : '',
    b.mark === 'assumed' ? chip(esc(t('books.assumed')), '', esc(t('books.assumedTip'))) : '',
    b.byBudget ? chip(esc(t('books.byBudget')), 'whatif-chip-warn', esc(t('books.byBudgetTip', { n: b.byBudget, to: b.to }))) : '',
    b.upTo > (b.byBudget ?? b.to) ? chip(esc(t('books.upTo', { n: b.upTo })), '', esc(t('books.upToTip', { n: b.upTo }))) : '',
].filter(Boolean).map((h) => ' ' + h).join(''));
// A charm row's marks: for each skill it moves, the whole levels ahead (or behind) by the end of the days looked at, what one is worth a day on hover. A week of MooPass is
// ahead by a part of a level only; its row also says who the buff is for when nothing told the search what kind of character this is (kindUnknown).
const aheadText = (s) => String(Number.isInteger(s.ahead) ? Math.abs(s.ahead) : Number(Math.abs(s.ahead).toPrecision(2)));
const charmMarks = (r, t, names) => (r.kindUnknown ? ' ' + chip(esc(t('charms.moo.standardOnly')), 'whatif-chip-warn', esc(t('charms.moo.standardOnlyTip'))) : '') + (r.skills || []).filter((s) => s.ahead).map((s) => ' ' + chip(esc(`${names?.get('skillNames', s.skill) ?? s.skill} ${s.ahead > 0 ? '+' : '−'}${aheadText(s)}`), '', plainOf(fill(t, 'charms.skillTip', { gain: num(s.perLevel), low: num(s.low), high: num(s.high) })))).join('');
const fig = (k, v) => `<span class="whatif-fig"><span class="whatif-fig-k">${esc(k)}</span> <span class="whatif-fig-v">${v}</span></span>`;
const arrowOne = (html) => html.replace(/^(.*?)\s*(?:-&gt;|→)\s*(.*)$/, '<span class="whatif-from">$1</span><span class="whatif-arrow">→</span><span class="whatif-to">$2</span>');
const ARROW = /-&gt;|→/g;
const arrowed = (html) => { const parts = html.split(', '); return parts.length > 1 && parts.every((x) => (x.match(ARROW) || []).length === 1) ? parts.map(arrowOne).join(', ') : arrowOne(html); };
function stageButtons(t, acceptable, key, pressed, stopping = false, tips = { accept: 'progress.stageAcceptTip', skip: 'progress.stageSkipTip' }) {
    const done = pressed && pressed.key === key ? pressed.mode : null;
    const b = (mode, text, tip) => `<button type="button" class="btn btn-outline-light btn-sm py-0 whatif-stage-done${done === mode ? ' whatif-pending' : ''}" data-whatif-done="${mode}" data-whatif-part="${esc(key)}" title="${esc(t(tip))}"${done || stopping ? ' disabled' : ''}>${esc(done === mode ? t(mode === 'accept' ? 'progress.stageAccepting' : 'progress.stageSkipping') : text)}</button>`;
    // With no winner to accept, a hidden slot of the same size stands in for Accept, so its coming and going never changes the row's height.
    return (acceptable > 0 || done === 'accept' ? b('accept', t('progress.stageAccept'), tips.accept) : '<span class="btn btn-sm py-0 whatif-btn-slot" aria-hidden="true">&nbsp;</span>') + ' ' + b('skip', t('progress.stageSkip'), tips.skip);
}
// The Search progress table's column widths (a fixed layout: no state, badge, count, bar or text of a row moves a column; the Details column takes the rest
// of the width and cuts a long text, its whole text in its tooltip). One per column of `cols` below, in order; null = the rest. Each title fits its column on one line in en, pt and zh (whatif-window.mjs, "column titles").
// Each width is a CSS variable's fallback (--whatif-col-<i>): a narrower window (under 1700 px, index.html) sets narrower widths there, so Details keeps room
// and the buttons stay in their column (whatif-window.mjs, "at 1366").
export const PART_COL_WIDTHS = ['1.75rem', '10rem', '10.5rem', '4rem', '5.5rem', '6rem', '6rem', '5.5rem', '6.5rem', '8rem', null, '16rem'];
// Markup to plain text, for a title attribute (escaped again where it is put in one).
const plainOf = (html) => String(html).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export function renderParts(status, t, pressed = null, stopping = false, names = null, charts = null) {
    const p = status.progress || {}, parts = p.parts;
    // A change a row names (the winner under check, one its check left out): the result's own wording (localizeDesc: the game's names in the page's
    // language), its player first.
    const whatHtml = (w) => (w ? `${w.player ? chip(esc(w.player)) + ' ' : ''}${arrowed(esc(localizeDesc(w.desc, names, w.player ? [w.player] : [], w.player)))}` : '');
    const coverage = Number.isFinite(p.coverage) ? p.coverage : undefined, pm = (v, f, key) => { const { half } = marginOf(f, key, { coverage }); return Number.isFinite(v) ? num(fit(v, half)) + (half === null ? '' : ' ± ' + marginHtml(fit(v, half), half)) : '—'; };
    // The search's own state decides what is drawn as running: a search that is stopped, done or failed has no part that runs, whatever the
    // last progress record says (the part that was running when it stopped is drawn halted, with the figures it had).
    const live = status.state === 'running';
    const running = live ? parts.findIndex((r) => r.state === 'running') : -1;
    // A table: one row per part, a fact per column (no fact inside a sentence). A count of 0 is an empty cell; the sentence a state stands for
    // (checking picks, why a part never ran, the time left) is the state chip's tooltip.
    const cell = (v) => `<td class="num">${Number(v) > 0 ? num(v) : ''}</td>`;
    const rowsHtml = parts.map((row) => {
        const r = (row.state === 'running' || row.checking || row.toCheck) && !live ? { ...row, state: 'halted', checking: false } : row;
        const label = rowLabel(r, t);
        // A long stage name is a short label; its sentence (the step limit, when the final check runs) is the label's help mark.
        const labelTip = r.kind === 'steps' ? t('progress.partSteps', { n: r.maxSteps }) : r.kind === 'base' ? t('progress.partBaseTip') : r.kind === 'charms' ? t('progress.partCharmsTip') : r.kind === 'confirmation' && r.state === 'waiting' ? t('progress.partConfirmationWaiting') : partTip(r, t);
        const rounded = r.round !== undefined && r.round !== null && r.state !== 'waiting';
        const race = rounded && r.state === 'running';
        // The row's winner under its check (one code flow for every kind of row): the row reads "Checking the winner", the Details cell names the change and
        // the check's runs (done / planned); the state's tooltip says the same in a sentence (foods and drinks: whose pick, of how many).
        const checkRuns = r.checking ? plural(t, 'progress.runsOf', r.checkPlanned, { done: num(r.checkDone), total: num(r.checkPlanned) }) : '';
        let text = '', cls;
        if (r.state === 'waiting') { if (r.runsUpTo !== undefined) text = plural(t, 'progress.upTo', r.runsUpTo, { n: num(r.runsUpTo) }); cls = 'waiting'; }
        else if (r.state === 'done') {
            text = r.checking ? (r.checkWho ? fill(t, 'progress.checkingWinnerOf', { n: num(r.checkWho.index), of: num(r.checkWho.of), runs: checkRuns }) : fill(t, 'progress.checkingWinnerTip', { runs: checkRuns })) : '';
            cls = r.checking ? 'running' : 'done';
        }
        else if (r.state === 'skipped') { text = esc(t(r.kind === 'confirmation' ? 'progress.skippedNoStep' : isLoadoutPart(r) || r.kind === 'charms' ? 'progress.skippedPast' : 'progress.skippedNoPick')); cls = 'skipped'; }
        else if (r.state === 'halted') cls = 'halted';
        else {
            if (!rounded && r.etaSeconds !== null && r.etaSeconds !== undefined) text = esc(t('progress.timeLeft', { time: duration(r.etaSeconds) }));
            cls = 'running';
        }
        if (race && r.separate) text = r.separate.rounds === null ? t('progress.separateFar') : plural(t, r.separate.tie ? 'progress.tieRounds' : 'progress.separateRounds', r.separate.rounds, { n: num(r.separate.rounds) });
        const mark = { done: '✓', running: '▶︎', waiting: '○', halted: '■︎', skipped: '–' }[cls];
        const stKey = cls !== 'running' ? (r.state === 'done' && r.skipped ? 'ended' : cls) : r.state === 'done' ? 'checkingWinner' : rounded ? 'searching' : 'running';
        const st = `<span class="whatif-chip whatif-st-${cls}"${text ? ` title="${esc(plainOf(text))}"` : ''}>${esc(t('progress.st.' + stKey))}</span>`;
        const pct = (r.state === 'running' || r.state === 'halted') && r.runsPlanned > 0 ? Math.min(100, Math.max(0, Number.isFinite(r.fill) ? r.fill * 100 : (r.runsDone / r.runsPlanned) * 100)) : 0;
        // Runs: a race stage's count; another part's "done / planned", with a thin bar while it runs (a waiting part has none; a waiting
        // re-check whose runs are planned shows them).
        const runs = rounded || r.state === 'waiting' ? cell(r.runs) : r.runsPlanned > 0 && (cls === 'done' || cls === 'running' || cls === 'halted' || r.kind === 'picks')
            ? `<td class="num">${num(r.state === 'done' ? r.runsPlanned : r.runsDone)} / ${num(r.runsPlanned)}${cls === 'running' || cls === 'halted' ? `<div class="progress whatif-progress mt-1" style="height: 4px;"><div class="progress-bar" style="width: ${pct}%"></div></div>` : ''}</td>` : '<td></td>';
        const round = rounded && (Number(r.round) > 1 || race) ? `<td class="num">${num(r.round)}</td>` : '<td></td>';
        const left = !rounded && (r.kind === 'halving' || r.kind === 'foods' || r.kind === 'drinks') && r.candidatesLeft != null ? r.candidatesLeft : null;
        // A row that is done has no candidate in the running nor set aside: its race is over (a done row whose winner its check left out says so in Details).
        const over = r.state === 'done';
        // Progress of a race row: its candidates no longer measured (ruled out, or about at the limit) over all its candidates (a count of candidates, not of time), the highest it has been (ruledPct, progress.mjs); a done row is 100 % once its winner's check is over (toCheck: a check that fails takes the race up again).
        const ruled = rounded && (over || Number(r.candidates) > 0) ? (over && !r.toCheck ? 100 : Number.isFinite(r.ruledPct) ? r.ruledPct : Math.min(100, Math.max(0, (100 * ((Number(r.dropped) || 0) + (Number(r.near) || 0) + (Number(r.tied) || 0))) / Number(r.candidates)))) : null;
        const pctCell = ruled === null ? '<td></td>' : `<td class="whatif-part-pct"><div class="whatif-pct-in"><div class="progress whatif-progress" style="height: 6px;"><div class="progress-bar" style="width: ${ruled}%"></div></div><span class="num">${Math.floor(ruled)}%</span></div></td>`;
        // Details: the winner under check and its runs; otherwise the runs of this round kept from before a stop, and the last winner a check left out (every
        // one, with the check's two figures, in its help mark). A change's name is cut when it is too long, its whole text the cell's tooltip; the counts go to a next line and are never cut. Nothing widens the column.
        const failed = !r.checking && Array.isArray(r.failed) && r.failed.length ? r.failed : [];
        const lastFail = failed[failed.length - 1];
        const bits = r.checking ? [`<span class="whatif-part-what">${whatHtml(r.checkWhat)}</span>`, `<span class="whatif-part-runs">${checkRuns}</span>`]
            : [...partBits(r, t), ...(over && r.candidates === 0 ? [`<span class="whatif-part-runs" data-nothing>${esc(t('progress.nothingToTry'))}</span>`] : []), ...(over && charts?.blank?.includes(partStage(r)) ? [`<span class="whatif-part-runs" data-blank-chart>${esc(t('chart.noFiguresEnded'))}</span>`] : []), ...(over && (charts?.noChart?.includes(partStage(r)) || (isLoadoutPart(r) && r.skipped && r.round === 1)) ? [`<span class="whatif-part-runs" data-no-chart>${esc(t('chart.noRounds', { stage: label }))}</span>`] : []), ...(over && charts?.old?.includes(partStage(r)) ? [`<span class="whatif-part-runs" data-old-runner>${esc(t('rows.old'))}</span>`] : []), ...(r.kept && r.state !== 'waiting' ? [`<span class="whatif-part-kept">${plural(t, 'progress.keptRuns', r.kept.total, { kept: num(r.kept.kept), total: num(r.kept.total) })}</span>`] : []),
                ...(lastFail ? [`<span class="whatif-part-what" data-left-out="${failed.length}" data-ending="${esc(lastFail.ending ?? '')}">${esc(t(lastFail.ending === 'unsure' ? (over ? 'progress.unsureEnded' : 'progress.unsureGoesOn') : over ? 'progress.leftOutEnded' : 'progress.leftOutGoesOn'))} ${whatHtml(lastFail)}</span>`] : []),
                // The changes that winner had put out and that came back into the race (progress.stageBack), while the race goes on.
                ...(lastFail && !over && Number(r.back) > 0 ? [`<span class="whatif-part-runs whatif-part-back">${plural(t, 'progress.backInRace', r.back, { n: num(r.back) })}</span>`] : []),
                // The values around the leading trigger change, which joined the race before its winner is picked and checked (progress.stageNearby), while they race.
                ...(race && Number(r.nearby) > 0 ? [`<span class="whatif-part-runs whatif-part-nearby">${plural(t, 'progress.nearby', r.nearby, { n: num(r.nearby) })}</span>`] : []),
                // The far jumps of houses and shrines measured once more before the search ends (progress.stageLastLook), while the stage runs and after it.
                ...(rounded && Number(r.lastLook) > 0 ? [`<span class="whatif-part-runs whatif-part-last">${plural(t, 'progress.lastLook', r.lastLook, { n: num(r.lastLook) })}</span>`] : []),
                // The changes stopped at the run limit (rounds.mjs stopNear), while the race goes on and after it.
                ...(rounded && Number(r.near) > 0 ? [`<span class="whatif-part-runs whatif-part-near">${plural(t, 'progress.near', r.near, { n: num(r.near) })}</span>`] : []),
                // The changes that count as tied with the best (rounds.mjs tieOf): not ruled out, no longer measured.
                ...(rounded && Number(r.tied) > 0 ? [`<span class="whatif-part-runs whatif-part-tied">${plural(t, 'progress.tied', r.tied, { n: num(r.tied) })}</span>`] : []),
                // The runs going at this moment (progress.inFlight.runs, the core's count), on the running race stage's row only.
                ...(race && Number(p.inFlight?.runs) > 0 ? [`<span class="whatif-part-runs whatif-part-flying">${plural(t, 'progress.inFlight', p.inFlight.runs, { n: num(p.inFlight.runs) })}</span>`] : [])];
        const opener = rowOpener(r, label, charts, t);
        // Stopped before it had a figure to open on.
        if (cls === 'halted' && charts && !opener) bits.push(`<span class="whatif-part-runs" data-no-chart>${esc(t('rows.halted'))}</span>`);
        const failTip = failed.map((f) => plainOf(t('progress.leftOutTip', { change: whatHtml(f), ending: f.ending ? endingText(f, t, f.goal) : esc(t('progress.leftOutPlain')), gain: pm(f.gainPerUser, f, 'sePerUser'), buyer: pm(f.buyerNet, f, 'buyerNetSe'), seeds: num(f.seeds) }))).join('\n');
        const detail = bits.length ? `<td class="whatif-part-detail"><div class="whatif-part-detail-in" title="${esc(bits.map(plainOf).join(' · '))}">${bits.join('')}</div>${help(esc(failTip))}</td>` : '<td class="whatif-part-detail"></td>';
        return `<tr class="whatif-part whatif-part-${cls}${rounded ? ' whatif-part-race' : ''}" data-kind="${esc(r.kind)}" data-state="${cls}"${opener ? ` data-whatif-row="${esc(partStage(r))}"` : ''}><td class="whatif-part-mark">${mark}</td><td class="whatif-part-label">${opener}<b>${esc(label)}</b>${help(esc(labelTip))}</td><td>${st}</td>${round}${runs}${cell(r.simHours)}${cell(over ? null : rounded ? r.contending : left)}${cell(over ? null : r.paused)}${cell(r.dropped)}${pctCell}${detail}<td class="whatif-part-btns">${race ? stageButtons(t, r.acceptable, partKey(r), pressed, stopping, isLoadoutPart(r) ? partButtonTips(r) : undefined) : ''}</td></tr>${opener && charts.opened.includes(partStage(r)) ? openPart(partStage(r)) : ''}`;
    }).join('');
    const cols = ['', 'stage', 'state', 'round', 'runs', 'hours', 'contending', 'paused', 'dropped', 'progress', 'detail', ''];
    const head = cols.map((c, i) => `<th${i >= 3 && i <= 8 ? ' class="num"' : ''}>${c ? esc(t('progress.col.' + c)) : ''}${c === 'progress' ? help(esc(t('progress.col.progressTip'))) : ''}</th>`).join('');
    const colgroup = `<colgroup>${PART_COL_WIDTHS.map((w, i) => (w ? `<col style="width: var(--whatif-col-${i}, ${w})">` : '<col>')).join('')}</colgroup>`;
    const figs = [];
    if (running >= 0) figs.push(fig(t('progress.col.part'), `${num(running + 1)} / ${num(parts.length)}`));
    if (p.secondsPerRun !== undefined && p.secondsPerRun !== null) figs.push(fig(t('progress.secondsPerRunCap'), `<span title="${esc(p.secondsPerRun)}">${esc(Number(p.secondsPerRun).toFixed(2))}</span>`));
    if (p.elapsedSeconds !== undefined && p.elapsedSeconds !== null) figs.push(fig(t('progress.elapsed'), esc(duration(p.elapsedSeconds))));
    let html = `<div class="whatif-parts"><div class="whatif-parts-head"><span class="whatif-title">${esc(t('progress.title'))}</span>${figs.join('')}</div><table class="table table-sm whatif-table whatif-parts-table${parts.some(isLoadoutPart) ? ' whatif-parts-loadout' : ''}">${colgroup}<thead><tr>${head}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
    html += endNote(status, t);
    return html;
}

// The search rounds (the runner's `round` record, one per round of the search that keeps refining): a round counter, the contention counts and,
// per pool, the table of its current leaders. Output only: every figure is a field of the record (the figure and its range are the leader's
// reading seeds', the runner/optimizer computed them); a leader with too few reading seeds says so. `names`: the game names (namesFrom), or null.
// `state` of a row, the one word of its State cell: about at the limit (stopped), waiting (no run yet), set aside, measuring n of 4 (a rough figure), leader, or measuring.
// The chips over the chart (#whatIfChips), from the same round record: the player's limit as its share and what that is in Coin a day (the record's `limit`), how many changes are being
// measured (in the running or set aside; only while the search runs, `live`), about at the limit, about as good as the best (tied; only when there are any), and ruled out (by the cut or by the leaders' check: the progress row's count). A record
// from before a figure existed leaves its chip out.
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export function renderRoundChips(round, t, live = false) {
    if (!round || !Array.isArray(round.pools)) return '';
    const c = round.candidates || {}, limit = round.limit, unit = { profit: 'rounds.limitDay', tokens: 'rounds.limitDay', runs: 'rounds.limitRuns', wave: 'rounds.limitWaves' }[round.goal] ?? 'rounds.limitHour';
    const one = (name, k, v, cls = '', tip = '') => `<span data-round-chip="${name}">${chip(`<span class="whatif-chip-k">${esc(k)}</span> <b>${v}</b>`, cls, esc(tip))}</span>`;
    const chips = [];
    if (Number.isFinite(limit?.pct)) {
        const by = Object.entries(limit.by || {}), short = (v) => num(Number(v.toPrecision(3)));
        const value = by.length ? ' = ' + t(unit, { v: by.length === 1 ? short(by[0][1]) : by.map(([p, v]) => `${esc(p)} ${short(v)}`).join(' · ') }) : '';
        chips.push(one('limit', t('rounds.limitK'), `${num(limit.pct)} %${value}`, 'whatif-chip-wrap', t('rounds.limitTip', { n: plainNum(round.nearRuns ?? 8) })));
    }
    if (live && Number.isFinite(c.contending)) chips.push(one('measuring', cap(t('rounds.state.measuring')), num(c.contending + (c.paused || 0)), '', t('rounds.poolCounts', { contending: plainNum(c.contending), paused: plainNum(c.paused || 0) })));
    if (Number.isFinite(c.near)) chips.push(one('near', cap(t('rounds.near')), num(c.near), '', t('rounds.status.nearTip', { n: plainNum(round.nearRuns ?? 8) })));
    if (c.tied > 0) chips.push(one('tied', cap(t('rounds.tied')), num(c.tied), 'whatif-chip-good', t('rounds.status.tiedTip')));
    if (Number.isFinite(c.refuted) || Number.isFinite(c.out)) chips.push(one('out', cap(t('rounds.refuted')), num((c.refuted || 0) + (c.out || 0)), 'whatif-chip-warn'));
    return chips.length ? `<div class="whatif-chips mb-2">${chips.join('')}</div>` : '';
}

const CLEAR = ['confirmed', 'few', 'contending']; // the statuses of a figure that is neither 'zero' (its range reaches 0) nor 'loses'
const rowState = (l, isLead) => (['near', 'tied', 'books'].includes(l.status) ? l.status : !hasFigure(l) ? 'waiting' : l.status === 'paused' ? 'paused' : isRough(l) ? 'measuringOf' : isLead ? 'leader' : 'measuring');
// hours: the simulated hours of the row the list belongs to; left out, the record's own (the whole search's up to that round).
export function renderRounds(round, t, names = null, hours = null) {
    if (!round || !Array.isArray(round.pools)) return '';
    const who = (p) => p;
    const players = [...new Set(round.pools.flatMap((p) => (p.leaders || []).map((l) => l.player).filter(Boolean)))];
    const c = round.candidates || {};
    // A provisional record (`provisional: true`) is the first look at round 1: the candidates that have a first figure so far, in the same
    // tables; it carries no contention counts (nothing has been paused yet), and the real round replaces it.
    const prov = round.provisional === true;
    const head = [
        `<span class="whatif-title">${esc(t('rounds.title'))}</span>`,
        // A real round record is a finished round; the first look (provisional) is the round still being run.
        fig(t('progress.col.round'), `<span data-rounds="round">${num(round.round + (round.roundsBefore ?? 0))}</span>`) + (prov ? chip(esc(t('progress.st.running')), 'whatif-st-running') : ''),
        fig(t('rounds.simHours'), num(hours ?? round.simHours)),
        ...(prov ? [`<span data-rounds="firstLook">${chip(esc(plural(t, 'rounds.firstLook', round.firstLook?.total ?? 0, { have: round.firstLook?.have ?? 0, total: round.firstLook?.total ?? 0 })))}</span>`] : [
            fig(t('rounds.contending'), `<span data-rounds="contending">${num(c.contending)}</span>`),
            fig(t('rounds.paused'), `<span data-rounds="paused">${num(c.paused)}</span>`) + help(esc(t('rounds.pausedTip'))),
            // The leaders this race's check left out, by ending (round.candidates.leftOut), each count only when above 0.
            ...[['loss', 'outLoss'], ['small', 'outSmall'], ['unsure', 'outUnsure']].filter(([e]) => c.leftOut?.[e] > 0).map(([e, k]) => `<span data-rounds="out-${e}">${fig(t('rounds.' + k), num(c.leftOut[e]))}</span>` + help(esc(t('rounds.outTip')))),
            fig(t('rounds.coverageK'), sureText(round.coverage ?? 0)),
        ]),
    ].join('');
    if (isLoadoutStage(round.stage)) return renderLoadoutRounds(round, t, names, head);
    const readingMin = round.readingMin ?? 8;
    const tables = round.pools.map((p) => {
        const [owner, kind] = String(p.key).includes(':') ? String(p.key).split(':') : [null, p.key];
        // The top leader's range width and the one a round earlier (the core's fields; a first round, or one with no range before, has no "was").
        const width = Number.isFinite(p.rangeWidth) ? ' · ' + (Number.isFinite(p.rangeWidthPrev) ? t('rounds.rangeWidthWas', { now: plainNum(p.rangeWidth), before: plainNum(p.rangeWidthPrev) }) : t('rounds.rangeWidth', { now: plainNum(p.rangeWidth) })) : '';
        const counts = prov ? plural(t, 'rounds.poolSize', p.size, { n: p.size }) : t('rounds.poolCounts', { contending: p.contending, paused: p.paused });
        // A pool the core has not sorted yet (no row has enough runs for a figure; `sortedBy` null, the column it will sort by in `sortPending`) keeps the build order.
        const colName = (c) => t(c === 'reading' ? goalKey('col.partyGain', round.goal) : c === 'buyerNet' ? 'col.buyerGain' : 'rounds.col.' + c);
        const order = p.sortedBy ? ' · ' + t('rounds.sortedBy', { col: colName(p.sortedBy) }) : p.sortPending ? ' · ' + t('rounds.sortedByLater', { col: colName(p.sortPending) }) : '';
        const title = `${esc(t('rounds.pool.' + kind))}</b> ${owner ? chip(esc(who(owner))) : ''}${p.from ? chip(esc(t('rows.fromRound', { n: p.from }))) : ''}${prov ? chip(esc(counts)) : chip(`<span class="whatif-chip-k">${esc(t('progress.col.contending'))}</span> ${num(p.contending)}`) + chip(`<span class="whatif-chip-k">${esc(t('progress.col.paused'))}</span> ${num(p.paused)}`) + (p.near ? chip(`<span class="whatif-chip-k">${esc(t('rounds.near'))}</span> ${num(p.near)}`) : '') + (p.tied ? chip(`<span class="whatif-chip-k">${esc(t('rounds.tied'))}</span> ${num(p.tied)}`) : '')}${order ? chip(esc(order.replace(/^ · /, ''))) : ''}${help(esc(width.replace(/^ · /, '')))}<b>`;
        // A candidate ruled out is not listed (the heading counts it).
        const leaders = (p.leaders || []).filter((l) => l.status !== 'refuted');
        // A foods or drinks pool: one column per slot, the cell holding only the new item of a slot the candidate changes and nothing where the slot
        // stays; any other pool: one Change column with the candidate's text (the player is in the heading when the pool is his).
        const bySlot = leaders.length > 0 && leaders.every((l) => l.change && Array.isArray(l.change.slots));
        const nSlots = bySlot ? Math.max(...leaders.flatMap((l) => [...l.change.slots.map((s) => s.index + 1), (l.change.current || []).length]), 1) : 0;
        // A slot the candidate changes shows the new item; one it leaves alone shows what the player has there now, greyed ("empty", greyed, when there is nothing).
        const changeCells = (l) => (bySlot
            ? Array.from({ length: nSlots }, (_, i) => {
                const s = l.change.slots.find((x) => x.index === i), cur = (l.change.current || [])[i];
                return `<td class="chg">${s ? itemLabel(s, names) : cur ? greyed(itemLabel({ item: cur }, names)) : i < (l.change.current || []).length ? emptyWord(t) : ''}</td>`;
            }).join('')
            : `<td class="chg">${!owner && l.player ? chip(esc(who(l.player))) + ' ' : ''}${arrowed(esc(localizeDesc(l.desc, names, players, owner || l.player)))}${bookMarks(l.book, t)}</td>`);
        // The pool's title is the header of its own table: it takes the place of the first column's header (the Change column). A table with one
        // column per slot puts it over the slot columns (a header row of its own), the slot names under it; the other columns span both rows.
        const titleTh = `<th class="whatif-pool-title"${bySlot ? ` colspan="${nSlots}"` : ''} data-pool="${esc(p.key)}"><b>${title}</b></th>`;
        const slotHead = bySlot ? Array.from({ length: nSlots }, (_, i) => `<th>${esc(t('result.slot', { n: i + 1 }))}</th>`).join('') : '';
        // The pool's leader: its first firm row (they stand first), when that is a clear gain.
        const top = leaders.find((l) => hasFigure(l) && !isRough(l) && !['near', 'tied', 'books'].includes(l.status)), lead = top && CLEAR.includes(top.status) && Number(top.buyerNet ?? top.reading) > 0 ? top : null;
        const rows = leaders.map((l) => {
            // (A pool of an earlier round, `from`: history.mjs listRound. Its changes left the race after it, ruled out or because the pick was made: the record does not say which, so the row does not either.)
            // The state: one plain word per change (rowState) that says whether it is still measured; what its figure says so far and the counts are the cell's tooltip.
            // A rough figure greys the row (whatif-rough), and so does a range that reaches 0 (status zero).
            const sk = l.tooFew ? 'tooFew' : l.status, vals = { n: l.status === 'first' || l.status === 'near' ? l.seeds : l.readingSeeds, more: Math.max(0, readingMin - (l.readingSeeds ?? 0)), min: readingMin };
            const rough = hasFigure(l) && isRough(l), state = rowState(l, l === lead), runs = l.own ? l.readingSeeds : figureSeeds(l);
            const status = state === 'books' ? t('rounds.status.books') : t('rounds.state.' + state, { n: runs, of: FIGURE_MIN_SEEDS });
            const statusTip = state === 'waiting' ? t('rounds.state.waitingTip') : l.own ? t('rounds.state.ownTip', { n: l.seeds, fresh: l.readingSeeds, of: FIGURE_MIN_SEEDS }) : rough && state !== 'books' ? t('rounds.state.roughTip', { of: FIGURE_MIN_SEEDS })
                : [t('rounds.status.' + sk), t('rounds.status.' + sk + 'Tip', vals)].filter((x, i, a) => x !== status && a.indexOf(x) === i).join(': ');
            const figSeeds = figureSeeds(l);
            const figures = rough ? roughCell(roughFig(l.reading, halfOf(l.low, l.high))) + roughCell(roughFig(l.buyerNet, halfOf(l.netLow, l.netHigh))) + roughCell(paybackCell({ payback: l.payback ?? null }, t))
                : pmCell(l.reading, halfOf(l.low, l.high), t, figSeeds) + pmCell(l.buyerNet, halfOf(l.netLow, l.netHigh), t, figSeeds) + figCell(l.tooFew ? '—' : paybackCell({ payback: l.payback ?? null }, t, [l.buyerNet, halfOf(l.netLow, l.netHigh)]), t, figSeeds);
            const hours = Number.isFinite(l.hours) ? `<td class="num" title="${esc(t('rounds.hoursTitle', { search: formatNumber(l.searchHours), fresh: formatNumber(l.readHours) }))}">${num(l.hours)}</td>` : '<td class="num">—</td>';
            return `<tr data-status="${esc(l.status)}" data-cand="${esc(l.id)}"${rough || !hasFigure(l) ? ' class="whatif-rough"' : l.status === 'zero' ? ' class="whatif-dim"' : ''}>${changeCells(l)}<td class="num">${num(l.cost)}</td>${hours}${figures}${(p.from && state !== 'tied') || (round.over && ['measuring', 'measuringOf', 'waiting'].includes(state)) ? `<td data-row-state="over">${chip(esc(t('rows.over')), '', p.from ? '' : esc(statusTip))}</td>` : `<td data-row-state="${state}">${chip(esc(status), 'whatif-st-' + state, esc(statusTip))}</td>`}</tr>`;
        }).join('');
        const head2 = `<th class="num c-cost">${esc(t('rounds.col.cost'))}</th><th class="num c-hours">${esc(t('rounds.col.hours'))}</th>${gainTh(t, goalKey('partyGain', round.goal), ' c-gain')}${gainTh(t, 'buyerGain', ' c-gain')}<th class="num c-pay">${esc(t('rounds.col.payback'))}</th><th class="c-status">${esc(t('rounds.col.status'))}</th>`;
        const thead = bySlot ? `<tr>${titleTh}${head2.replace(/<th /g, '<th rowspan="2" ')}</tr><tr>${slotHead}</tr>` : `<tr>${titleTh}${head2}</tr>`;
        return `<div class="whatif-sec">${listTable(t, leaders.length, () => `<table class="whatif-table"><thead>${thead}</thead><tbody>${rows}</tbody></table>`)}</div>`;
    }).filter((h, i, all) => !(i > 0 && h.includes('data-none') && all[i - 1].includes('data-none'))).join(''); // a run of empty pools is ONE "None." line, not one per pool
    return `<div class="whatif-rounds whatif-sec" data-list-stage="${esc(ownStage(round.stage))}"><div class="whatif-parts-head">${head}</div>${tables}</div>`;
}

// Seconds as h:mm:ss (a clock reading of the runner's figure, not a new figure).
export function duration(s) {
    const x = Math.max(0, Math.round(Number(s)));
    const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), sec = x % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

// ---- Game names in the descriptions (output only: the ids stay in the result and the Apply buttons read the ops) ----
// The runner writes each desc with the game's internal ids (the last part of a hrid: "pathseeker_boots_refined",
// "feet", "berserk"). The window shows the names the page itself shows in its current language: the game bundle's
// itemNames, abilityNames, skillNames, equipmentTypeNames (slots), combatTriggerDependencyNames and
// combatTriggerConditionNames; a house room is written as its English name and is looked up by that name in
// houseRoomNames. A refined item has its own itemNames entry (with the page's "★"), so it needs no rule here.
const NAME_TABLES = {
    itemCategoryNames: '/item_categories/', // a food or drink slot of the setup warning: "Food 1"
    itemNames: '/items/',
    abilityNames: '/abilities/',
    skillNames: '/skills/',
    equipmentTypeNames: '/equipment_types/',
    combatTriggerDependencyNames: '/combat_trigger_dependencies/',
    combatTriggerConditionNames: '/combat_trigger_conditions/',
    actionNames: '/actions/', // the zone: "combat/fly"
    itemCategoryPluralNames: '/item_categories/', // a drinks filling: "Drinks: ..."
    houseRoomNames: '/house_rooms/', // the "where the page differs" warning holds room hrids
    guildShrineNames: '/guild_shrines/', // a shrine change: "force 2 -> 3"
    combatTriggerComparatorNames: '/combat_trigger_comparators/', // and trigger terms as JSON
    combatStyleNames: '/combat_styles/', // why a change was left out (leftOutWhy.mjs): the player's style and element, a stat, a buff
    damageTypeNames: '/damage_types/',
    buffTypeNames: '/buff_types/',
    combatStats: '',
};
// The lookups `localizeDesc` takes, from the game bundle of the shown language (`current`) and of English (`english`,
// the fallback i18next uses and the language the room names are written in). A bundle is { itemNames: { "/items/x": name }, ... }.
// words: the window's own words a desc may hold, by their English id ({ empty: <the shown language's word> }: an empty slot).
export function namesFrom(current, english = current, words = {}) {
    const get = (table, slug) => {
        const hrid = NAME_TABLES[table] + slug;
        const name = current?.[table]?.[hrid] ?? english?.[table]?.[hrid];
        return typeof name === 'string' && name !== '' ? name : null;
    };
    const rooms = Object.entries(english?.houseRoomNames || {}).map(([hrid, en]) => [en, current?.houseRoomNames?.[hrid] || en])
        .sort((a, b) => b[0].length - a[0].length);
    return { get, rooms, words };
}

const ITEMS_ETC = ['itemNames', 'abilityNames', 'skillNames', 'equipmentTypeNames', 'guildShrineNames'];
const TRIGGER_TERMS = ['combatTriggerDependencyNames', 'combatTriggerConditionNames', 'combatTriggerComparatorNames'];
// A trigger change in the page's language: the runner's text read back (trigger-words.mjs readChange) and worded with the window's strings
// (names.words.trig) and the game's names; null when the text is not one (an older or a hand-written text, then shown with its ids swapped).
const TRIG_TABLE = { dep: 'combatTriggerDependencyNames', cond: 'combatTriggerConditionNames', cmp: 'combatTriggerComparatorNames' };
const trigNames = (names) => (kind, slug) => names.get(TRIG_TABLE[kind], slug);
const trigWords = (names) => ({ ...TRIG_EN, ...(names.words?.trig || {}) });
const changeShown = (text, names) => { const c = readChange(text); return c && changeWords(c, trigWords(names), trigNames(names)); };
const SLUG = /(?<![A-Za-z0-9_])[a-z][a-z0-9_]*(?![A-Za-z0-9_])/g;
const swap = (text, tables, names) => text.replace(SLUG, (id) => {
    for (const table of tables) { const name = names.get(table, id); if (name !== null) return name; }
    return typeof names.words?.[id] === 'string' ? names.words[id] : id;
});
// The slot's word before the item worn there ("ring ring_of_rare_find +0 -> ...") is left out where the item's own name says it, in the shown language: a word of the
// name that starts with it ("Neck", "Necklace Of Wisdom"; never "ring" inside another word). Chinese names have no spaces, so there it is anywhere in the name.
const WORN = /(?<![A-Za-z0-9_])([a-z][a-z0-9_]*) ([a-z][a-z0-9_]*)(?= \+\d)/g;
const slotOnce = (text, names) => text.replace(WORN, (both, slot, item) => {
    const word = names.get('equipmentTypeNames', slot)?.toLowerCase(), name = names.get('itemNames', item)?.toLowerCase();
    if (!word || !name) return both;
    for (let at = name.indexOf(word); at >= 0; at = name.indexOf(word, at + 1)) if (!/\p{Script=Latin}/u.test(name[at - 1] ?? '')) return item;
    return both;
});
const FILL_EN = { kept: 'trigger kept', copied: 'trigger copied from {x}' };
const FILL_NOTE = /(\(trigger kept\)|\(trigger copied from [^)]*\))/;
function fillShown(kind, parts, names) {
    const word = (kind === 'food' ? names.get('itemCategoryNames', 'food') : names.get('itemCategoryPluralNames', 'drink')) ?? kind;
    const w = { ...FILL_EN, ...(names.words?.trig || {}) };
    const shown = parts.split(FILL_NOTE).map((s, i) => {
        if (i % 2 === 0) return swap(s, ITEMS_ETC, names).replace(/ -> /g, ' → '); // the window's arrow, as the tables draw it
        if (s === '(trigger kept)') return '(' + w.kept + ')';
        return '(' + w.copied.replace('{x}', swap(s.slice('(trigger copied from '.length, -1), ITEMS_ETC, names)) + ')';
    }).join('');
    return word + ': ' + shown;
}
// A desc with every game id replaced by its name; an id with no name stays. `players` are the names the result
// holds: the player name leads the desc and is never touched. Trigger descs ("<owner> trigger: <terms>") read the
// owner as an item or ability and the terms as trigger dependency and condition (a condition can share an id with an ability).
// `dropPlayer`: when the desc leads with that player (the row's own, which has its own column), the lead is left off the shown desc.
export function localizeDesc(desc, names, players = [], dropPlayer = null) {
    const text = String(desc ?? '');
    const lead = [...players].sort((a, b) => b.length - a.length).find((p) => p && text.startsWith(p + ' '));
    const head = lead && lead !== dropPlayer ? lead + ' ' : '';
    const skip = lead ? lead.length + 1 : 0;
    if (!names) return head + text.slice(skip);
    const rest = text.slice(skip);
    if (/^MooPass \d+ days$/.test(rest)) return head + (names.words?.mooWeek ?? rest); // a week of MooPass (tools/whatif/moopass.mjs)
    const room = names.rooms.find(([en]) => rest.startsWith(en + ' '));
    if (room) return head + room[1] + rest.slice(room[0].length);
    // A food or drinks filling ("food: a -> b (trigger kept), empty -> c (trigger copied from a)", foodfill.mjs / drinkfill.mjs): the game's
    // words for food and drinks, the slot changes with their names and the window's arrow, the trigger notes in the window's words (the tables and the charts' labels).
    const fill = /^(food|drinks): /.exec(rest);
    if (fill) return head + fillShown(fill[1], rest.slice(fill[0].length), names);
    // A loadout with an ability kept for a charge (trigger-words.mjs chargeNote): the loadout, then each trigger worded as a trigger change is.
    if (rest.startsWith('loadout ') && rest.includes('; ')) return head + rest.split('; ').map((x) => localizeDesc(x, names)).join('; ');
    const loadout = loadoutText(rest, (x) => swap(x, ['abilityNames'], names));
    if (loadout !== null) return head + loadout;
    const at = rest.indexOf(' trigger: ');
    // Two trigger changes of one owner in a row ("<change>; then <player> <owner> trigger: <change>"): each part is worded alone.
    const then = rest.indexOf(`; ${TRIG_EN.then} `);
    if (at >= 0 && then > at) return localizeDesc(text.slice(0, skip + then), names, players, dropPlayer) + `; ${trigWords(names).then} ` + localizeDesc(rest.slice(then + TRIG_EN.then.length + 3), names, players, dropPlayer);
    if (at >= 0) {
        const change = rest.slice(at + ' trigger: '.length);
        return head + swap(rest.slice(0, at), ITEMS_ETC, names) + ' ' + trigWords(names).trigger + ': ' + (changeShown(change, names) ?? swap(change, TRIGGER_TERMS, names));
    }
    return head + swap(slotOnce(rest, names), ITEMS_ETC, names);
}

// The split of a player's confirmed gain: his share of the party's loot gain plus the food and drink he saved (or spent more on).
// `c.ownSuppliesByPlayer[p]` is the change in his own supplies spend (below 0 = saved); an older result has neither field: no note.
// The loot share is the party's gain per user: when that reads as no change (inside its ± `half`, or under `floor`) the note says so too.
const supplyNote = (c, p, t, half, floor) => {
    const loot = c?.sharedGainPerUser, own = c?.ownSuppliesByPlayer?.[p];
    if (!Number.isFinite(loot) || !Number.isFinite(own)) return '';
    return help(esc(String(t(own <= 0 ? 'result.playerSplitSaved' : 'result.playerSplitMore', { loot: isNoChange(loot, half, floor) ? t('result.noChange') + ' (' + realValue(loot, half) + ')' : num(loot), amount: num(Math.abs(own)) })).replace(/<[^>]+>/g, '')));
};
// A cost cell: "≤" when the cost is only an upper bound.
const costCell = (row) => (upper(row) ? '≤ ' : '') + num(row.cost);
// In the confirmation lines, a payback that is not a number above 0 (a saved 0 means nothing was bought) is missing.
const confirmedPayback = (v) => (typeof v === 'number' && v > 0 ? v : null);
// Every payback the window shows: the one formatter (the units and the rounding: payback.mjs paybackUnit; no decimals). Past the horizon ("no limit" is a
// cap of 5 years) it reads "over 5 years", its note on hover. `plain`: text with no markup (a title attribute, the chart). Not a number: a dash.
// The number is plain text, never a data-num span: the page re-renders those with its own digits (45 days would read 45.0).
export function paybackText(days, t, plain = false, up = false) {
    const u = paybackUnit(days, up);
    if (!u) return '—';
    const text = u.unit === 'days' ? plural(t, 'payback.days', u.n, { n: plainNum(u.n) }) : t('payback.' + u.unit, { n: plainNum(u.n) });
    return plain ? text : esc(text) + (u.unit === 'over' ? help(esc(t('payback.overTip'))) : '');
}
// The Payback limit of a result, in the days the player typed (result.options.maxPaybackDays; `saved`: the limit an entry carries, for a result with no
// options); with none typed, the horizon the search used instead, "5 years".
const payLimitText = (result, t, saved = 0) => {
    const typed = result.options?.maxPaybackDays > 0 ? result.options.maxPaybackDays : saved === HORIZON_DAYS ? 0 : saved;
    return typed > 0 ? plural(t, 'payback.days', typed, { n: plainNum(typed) }) : paybackText(HORIZON_DAYS, t, true);
};
// A cost of exactly 0 (a free change) has nothing to pay back: that reads as words, not as the dash of a cost with no gain.
// `gain`: [value, error] of the gain the payback rests on (with `floor`): when it reads as no change (isNoChange), a payback beside it would contradict
// it, so the cell is a dash with the real payback as its hover title, as the gain cells do. The one helper of every Payback cell.
const paybackCell = (row, t, gain = null, floor = null) => {
    if (row.payback === null || row.payback === undefined) return row.cost === 0 ? esc(t('result.noCost')) : '—';
    // An upper bound rounds up ("≤ 2 months" on 2.49 months would be false); past the horizon it reads "over 5 years" alone, as "≤ over" says nothing.
    const bound = upper(row) && row.payback >= 1 && row.payback <= HORIZON_DAYS;
    const shown = (plain) => (bound ? '≤ ' : '') + paybackText(row.payback, t, plain, bound);
    return gain && isNoChange(gain[0], gain[1], floor) ? `<span title="${esc(shown(true))}">—</span>` : shown(false);
};

// The split of a row: the party's gain per user and its error, then the buyer's gain per day and its error (profit goal; "—" on the EXP
// goal and on a result saved before the buyer's net). hasSplit: the row carries the buyer's split, so Payback is the buyer's.
const hasSplit = (row) => Number.isFinite(row?.sharedGainPerUser);
// withFresh: a chosen change, whose row shows its fresh reading.
function gainCells(row, goalExp, t, floor, withFresh = false) {
    const f = withFresh ? row.fresh : null, [gain, gainPm] = reading(f, row, 'gainPerUser', 'pmPerUser'), [net, netPm] = reading(row.members ? null : f, row, 'buyerNet', 'buyerNetPm'); // a set: the buyer its payback is (row.payer), never the fresh reading's weakest
    if (byWave(row)) return gainCell(gain, gainPm, t, null, waveUnit(row, t), true) + '<td class="num">—</td>';
    return gainCell(gain, gainPm, t, floor) + (!goalExp && Number.isFinite(net) ? gainCell(net, netPm, t, floor) : '<td class="num">—</td>');
}
// A shrine change's split (the row's shrineSplit, tools/whatif/levers/shrines.mjs): the Guild Tokens its levels require, and its Guild Credits
// either bought as market items (Coin) or paid with spare tokens (how many). Html: the figures are numberHtml, as in the other figure texts (i18next does not escape).
export const shrineSplitText = (sp, t) => t('shrine.split', { tokens: num(sp.tokens), coin: num(sp.creditsCoin), alt: Number.isFinite(sp.creditsTokens) ? num(sp.creditsTokens) : '—' });
// How a row was priced (its price path), in the shown language: the one helper of every list with a cost (chosen changes, each change alone,
// priced over budget, pays back too slowly). From the core's fields (tools/whatif/core.mjs priceFields): costPath and note. A cost path or note this table does not know shows as the core wrote it (an older result).
// The upper-bound caveat is left out (the "≤" on the cost and the footnote carry it). priceHow is the path, priceNotes its notes; pricePath is
// both as one plain text, "<path> (<notes>)" ('' when the row has no path).
const PATH_KEYS = { market: 'buy', buy: 'buy', 'buy, sell old': 'buySellOld', shop: 'shop', 'shop, sell old': 'shopSellOld', 'loadout tweak': 'loadout', 'loadout tweak, used x buy price in expenses': 'loadoutUsed', owned: 'owned', learned: 'learned', 'house upgrade': 'house', books: 'books' };
const NOTE_KEYS = { 'old item has no buyer, kept, not counted': 'noteNoBuyer' };
function priceHow(s, t) {
    const path = String(s?.costPath || '');
    if (/^time\b/.test(path)) return t('price.time');
    return path.split(' + ').map((p) => (PATH_KEYS[p] ? t('price.' + PATH_KEYS[p]) : p)).join(' + '); // a set's path: its members' paths joined by " + " (core.mjs)
}
const priceNotes = (s, t) => String(s?.note || '').split('; ').filter((x) => x && !/^upper bound/.test(x)).map((x) => (NOTE_KEYS[x] ? t('price.' + NOTE_KEYS[x]) : x)).join('; ');
export function pricePath(s, t) {
    const how = priceHow(s, t), notes = priceNotes(s, t);
    return how + (notes ? ` (${notes})` : '');
}
// The price path as html: a shrine change names its split (shrineSplitText), any other row its price path.
const pathHtml = (s, t) => (s?.shrineSplit ? shrineSplitText(s.shrineSplit, t) : esc(pricePath(s, t)));
// The How it is bought cell: the price path as a chip, its notes as the chip's hover text; a shrine change, its split. A skill level (cost
// path "time ..."): the word, the runner's full text on hover.
const pathCell = (s, t) => {
    if (/^time\b/.test(String(s.costPath || ''))) return `<td title="${esc(s.costPath)}">${esc(priceHow(s, t))}</td>`;
    const notes = priceNotes(s, t);
    return `<td class="wrap">${chip(s.shrineSplit ? shrineSplitText(s.shrineSplit, t) : esc(priceHow(s, t)), '', notes ? esc(notes) : '')}</td>`;
};
// A plain market buy (cost path "market", no note): a list line names no path for it.
const isPlainBuy = (s) => s?.costPath === 'market' && !s.note;
// The same after a cost in a list's Cost cell: "(<price path>)", nothing for a plain market buy or a row with no path.
const pathAfter = (s, t) => { if (isPlainBuy(s)) return ''; const how = pathHtml(s, t); return how ? ` <span class="text-secondary">(${how})</span>` : ''; };
// A skill level is not a setup change: it comes with time spent fighting (cost path "time ..."), so it has no Apply button.
const isTimeOnly = (s) => s.timeOnly === true || /^time/.test(String(s.costPath || ''));
// A chosen change (withFresh) with a fresh reading and a cost: the cost over the fresh buyer's gain (paybackDays, the search's own helper);
// with no cost or no positive buyer's gain, or any other row, what the row says.
// The gain it rests on: the buyer's (the reading gainCells shows) whenever the row carries one on the profit goal (a row's payback is the cost over
// the buyer's gain: core.mjs, and a "so far" row's from its round record), else the party's (the EXP goal, a result saved before the buyer's net).
const buyerPayback = (row, goalExp, t, withFresh = false, floor = null) => {
    const f = withFresh ? row.fresh : null;
    const days = withFresh && !goalExp && !row.members ? paybackDays(row.cost, row.fresh?.buyerNet) : null; // a set carries its own payback (its payer's)
    const net = reading(row.members ? null : f, row, 'buyerNet', 'buyerNetPm'), party = reading(f, row, 'gainPerUser', 'pmPerUser');
    if (days !== null) return paybackCell({ payback: days, costBound: row.costBound, cost: row.cost }, t, net, floor);
    if (goalExp || !hasSplit(row)) return paybackCell(row, t, !goalExp && Number.isFinite(net[0]) ? net : party, floor);
    return paybackCell({ payback: row.paybackOwn, costBound: row.costBound, cost: row.cost }, t, net, floor);
};
// The Payback cell: the words of a free change (class whatif-free) may wrap, so a narrow window gives the room to the Change column.
const paybackTd = (row, goalExp, t, withFresh = false, floor = null) => { const html = buyerPayback(row, goalExp, t, withFresh, floor); return `<td class="num${html === esc(t('result.noCost')) ? ' whatif-free' : ''}">${html}</td>`; };

// ---- Best foods and drinks (result.best) ----
// One line per player: "<player>: A, B, C" in slot order. A food shows its trigger in parentheses when it has one (the readable
// text of the runner, its game ids named like the trigger descs); a drink never does. A player the search left unchanged shows his
// current items and "no change". Returns '' for a result without `best` (saved before the foods-first search) or with no player in it.
const slugOf = (hrid) => String(hrid).split('/').pop();
// An item's shown name (the page's own, else its id) and, for a food with a trigger, the readable text of the trigger in parentheses.
const itemLabel = (x, names) => {
    const name = names?.get('itemNames', slugOf(x.item)) ?? slugOf(x.item);
    const list = names && x.trigger ? readList(String(x.trigger)) : null;
    return esc(name) + (x.trigger ? ' (' + esc(list ? listWords(list, trigWords(names), trigNames(names)) : names ? swap(String(x.trigger), TRIGGER_TERMS, names) : String(x.trigger)) + ')' : '');
};
// A slot the change leaves alone shows what the player has there now, greyed (an item flagged `same`); a slot empty now and staying empty says
// "empty" greyed. The one place these two are written, for the rounds, Best foods and Best drinks tables.
const greyed = (html) => `<span class="whatif-dim">${html}</span>`;
const emptyWord = (t) => greyed(esc(t('rounds.slotEmpty')));
const slotText = (x, label) => (x.same ? greyed(label(x)) : label(x));
// "ended by you after round N" (Accept; result.endedByUser: the rounds the stage finished), or for a Skip (result.endedBySkip) "ended by you during round N+1, its finished runs kept".
// Why no change was picked (the "Chosen changes" line of a search that picked none): "No change gains beyond its error" only when every candidate was decided. A search whose
// picking stage (the screen or a greedy step, not the foods or drinks) ended on the round limit, or by the user, with changes still in the running was never decided.
// (noStepsText returns html: the cap line holds `num` spans, the other two are escaped.)
const pickStage = (stage) => stage !== 'foods' && stage !== 'drinks';
function noStepsWhy(result) {
    if (Object.entries(result.endedByCap || {}).some(([s, e]) => pickStage(s) && e.left > 0)) return 'cap';
    if (Object.keys(result.endedByUser || {}).some(pickStage)) return 'user';
    return 'none';
}
function noStepsText(result, t) {
    const why = noStepsWhy(result);
    if (why === 'cap') { const [, e] = Object.entries(result.endedByCap).filter(([s, x]) => pickStage(s) && x.left > 0).pop(); return plural(t, 'result.noStepsCap', e.left, { rounds: num(e.rounds), n: num(e.left) }); }
    if (why === 'user') return esc(t('result.noStepsUser'));
    return esc(t('result.noSteps'));
}
const endedText = (t, n, skip) => skip ? t('result.endedByUserDuring', { n: n + 1 }) : t('result.endedByUser', { n });
// The mark of a pick the user took with "Accept current winner": taken as it is, with no check on fresh runs (result.steps[] / result.best[kind][p] acceptedAsIs).
const asIsMark = (t) => `<br><span class="whatif-dim small" data-accepted-as-is>${esc(t('result.acceptedAsIs'))}</span>`;
// Why a step came before others the search could not rank against it (result.steps[] closeTo): their set was not confirmed, so the better one went first. Not a tie.
const closeMark = (s, t) => (s.closeTo?.length ? `<br><span class="whatif-dim small" data-close-to>${esc(t('result.closeTo', { changes: s.closeTo.join(', ') }))}</span>` : '');
export function bestBlock(result, t, names = null, running = false, floor = null) {
    result = withRanges(result);
    const best = result?.best;
    if (!best) return '';
    const readingMin = result.rounds?.readingMin ?? 8;
    const itemText = (x) => itemLabel(x, names);
    // One table per kind: Player, one column per slot (the item names), the party's gain per user and its error, the buyer's gain and its error
    // (the filling's fresh reading when it has one, else the search's own: an older result), then the split note. A player the search left unchanged
    // has a row saying "no change". A player whose stage still runs (soFar) shows the leader of his pool as the rounds table holds it: the figure,
    // its range in place of the error (one reading seed: "no range yet"), and a "few seeds (n)" note while it has fewer than --reading-min seeds.
    const table = (kind, label) => {
        const per = best[kind] || {}, kindGoal = result.rankedBy?.[kind] ?? result.goal; // (a dungeon: what ranked that stage)
        const all = Object.keys(per);
        if (!all.length) return '';
        // A player the search left alone (the final's "no change") has no row: it would hold no information. When no player has a row, the table is one
        // line: the heading, "no change" ("no clear change yet" while a player's stage still runs) and the stage note.
        // Nor has a so-far leader without a clear gain (`unclear`: no change can be told yet, or the shared loot falls): it has no figure to show, and
        // the rounds table under the charts, on show while the search runs, has the candidate itself.
        const waits = (p) => !!per[p].soFar && !!per[p].unclear, who = all.filter((p) => !per[p].unchanged && !waits(p));
        const slots = Math.max(1, ...who.map((p) => Math.max(per[p].slots ?? 0, ...(per[p].items || []).map((x, k) => (x.slot ?? k) + 1))));
        const rows = who.map((p) => {
            const e = per[p], items = e.items || [];
            // A slot is shown by its place (older results have no `slot`: the item's order); one the pick leaves as it is shows the current food
            // greyed, one that is empty now and stays empty a greyed "empty" word, one the player does not have a dash.
            const cells = Array.from({ length: slots }, (_, i) => {
                const x = items.find((y, k) => (y.slot ?? k) === i);
                return `<td class="chg">${x ? slotText(x, itemText) : (e.empty || []).includes(i) ? emptyWord(t) : '—'}</td>`;
            }).join('');
            let nums, note = '';
            // A row with no figure is one cell over the two gain columns, centred between their headings (a left-aligned word sat under the gap
            // left of the first heading, as if in a column of its own).
            const spanCell = (text) => `<td colspan="2" class="whatif-dim whatif-span">${esc(text)}</td>`;
            if (e.soFar && e.tooFew) nums = spanCell(t('rounds.tooFew'));
            else if (e.soFar) {
                nums = pmCell(e.gainPerUser, halfOf(e.low, e.high), t, e.readingSeeds) + pmCell(e.buyerNet, halfOf(e.netLow, e.netHigh), t, e.readingSeeds);
            } else {
                const [gain, gainPm] = reading(e.fresh, e, 'gainPerUser', 'pmPerUser'), [net, netPm] = reading(e.fresh, e, 'buyerNet', 'buyerNetPm');
                const seeds = e.fresh?.seeds ?? e.readingSeeds;
                nums = pmCell(gain, gainPm, t, seeds) + (Number.isFinite(net) ? pmCell(net, netPm, t, seeds) : '<td class="num">—</td>');
                // The two parts of the split add up to the buyer's gain beside them, so with a fresh reading both come from it (the search's own supplies figure is from other runs).
                const own = Number.isFinite(e.fresh?.gainPerUser) && Number.isFinite(e.fresh?.buyerNet) ? e.fresh.gainPerUser - e.fresh.buyerNet : e.ownSuppliesPerDay;
                if (Number.isFinite(net)) note = supplyNote({ sharedGainPerUser: gain, ownSuppliesByPlayer: { [p]: own } }, p, t, gainPm, floor);
            }
            return `<tr><td>${esc(p)}${e.acceptedAsIs ? asIsMark(t) : ''}</td>${cells}${nums}<td class="small">${note}</td></tr>`;
        });
        // A group with an entry still so far (its stage is running) carries the same "so far" mark as the steps heading.
        const endedRound = result.endedByUser?.[kind];
        // A stage the user has ended no longer reads "so far": it says "ended by you after round N" alone (its pick check shows on its progress row).
        const soFar = (endedRound === undefined && (who.some((p) => per[p].soFar) || all.some(waits)) ? chip(esc(t('result.soFar')), 'whatif-st-running', esc(t(running === 'stopped' ? 'result.stoppedMark' : 'result.running'))) : '')
            + (endedRound !== undefined ? `<span data-ended="${kind}">${chip(esc(t('progress.st.ended')))}${help(esc(endedText(t, endedRound, result.endedBySkip?.[kind])))}</span>` : '');
        if (!who.length) return `<div class="whatif-h whatif-chips" data-best="${kind}" data-best-none><span>${esc(label)}</span>${chip(esc(t(all.some(waits) ? 'rounds.status.zero' : 'result.noChange')))}${soFar}</div>`;
        const head = `<th>${esc(t('col.player'))}</th>` + Array.from({ length: slots }, (_, i) => `<th>${esc(t('result.slot', { n: i + 1 }))}</th>`).join('') + colHead(t, kindGoal) + '<th></th>';
        // The search picks on its own runs and the rounds table orders by the fresh ones: when a player's pick is not the table's first row, one line says so.
        const pickNote = who.some((p) => per[p].soFar && per[p].notFirst) ? `<div class="small text-secondary" data-best-note="${kind}">${esc(t('result.pickNote'))}</div>` : '';
        return `<div class="whatif-h whatif-chips"><span>${esc(label)}</span>${soFar}</div><table class="table table-sm whatif-table whatif-best-table" data-best="${kind}"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>${pickNote}`;
    };
    const foods = table('foods', t('result.bestFoods')), drinks = table('drinks', t('result.bestDrinks'));
    if (!foods && !drinks) return '';
    // While the search runs the line waits for both groups, final: it says everything below is measured on the foods and drinks.
    const anySoFar = ['foods', 'drinks'].some((k) => Object.values(best[k] || {}).some((e) => e.soFar));
    return `<div class="whatif-best">${foods}${drinks}</div>`;
}
// The one line of every detail list: its bold heading (html), its small grey note (html, may be '') and, right after them on the same line (on the left, his fix 2026-12-12), the toggle
// that opens the body with id `id` (none when `id` is null: a heading with nothing to open). `show` / `hide` are the toggle's two texts (plain).
// The window's small parts, shared with the places block (placesPanel.mjs): one helper each, so both draw alike.
export { chip, help, fig, esc, num, pm as pmHtml, foldLine, gainCell };
// When an earlier search or run of places was saved, as the lists show it: the local date and time to the minute ("2026-12-11 02:04"). The runner sends an ISO
// time (UTC); a text that is no time is shown as it came.
export function whenText(iso) {
    const d = new Date(iso ?? '');
    if (!Number.isFinite(d.getTime())) return String(iso ?? '');
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function foldLine(id, heading, note, show, hide, n = null) {
    const toggle = id ? `<button type="button" class="btn btn-link btn-sm p-0 whatif-fold" data-whatif-more="${id}" data-show="${esc(show)}" data-hide="${esc(hide)}">${esc(show)}</button>` : '';
    return `<div class="whatif-fold-line"><span class="fw-bold">${heading}</span>${n !== null ? chip(num(n), 'whatif-chip-n') : ''}${help(note)}${toggle}</div>`;
}
// A change a check left out (a result.notConfirmed entry or a progress record's checkFailed): its ending in words with its range (`range`: sure.mjs
// rangeOf, the buyer's gain per day on the profit goal, per user on another), as HTML. One function for the result's lists and the progress row's tip.
function endingText(a, t, goal) {
    const r = a.range || {}, nums = { low: num(r.low), high: num(r.high), floor: num(r.floor) };
    if (a.ending === 'small') return t(hasBuyer(goal) ? 'result.ending.small' : 'result.ending.smallExp', nums);
    return a.ending === 'loss' || a.ending === 'unsure' ? t('result.ending.' + a.ending, nums) : a.ending === 'slow' ? esc(t('result.ending.slow')) : '—';
}
// The same as a chip with its tooltip (the result's "Why" column); an older result with no ending shows a dash.
function endingChip(a, result, t) {
    if (!a.ending) return '—';
    const tip = t('result.ending.' + a.ending + (a.ending === 'loss' && Number.isFinite(result.sure) ? 'TipSure' : 'Tip'), { sure: sureText(coverageOf(result)), z: num(result.z), pct: num(result.pickCheck?.minGainPct), seeds: num(a.fresh?.seeds) });
    return `<span data-ending="${esc(a.ending)}">${chip(endingText(a, t, goalOf(a, result)), '', esc(plainOf(tip)))}</span>`;
}
// A closed list: its fold line and the items (html of <li>s) hidden behind it. The over-budget, pays-back-too-slowly, left-out, not-confirmed and
// unknown-cost lists are this one renderer; `key` names their locale keys: <key>, <key>Note, <key>Show, <key>Hide.
function closedList(key, id, rows, note, t, head) {
    const n = rows.length;
    return foldLine(id, esc(t('result.' + key)), esc(t('result.' + key + 'Note', { n, ...note })), t('result.dominatedShow'), t('result.dominatedHide'), n) + detailTable(id, head, rows);
}
// The table behind a detail list: `head` the column titles ([text, numeric?]), `rows` the html of its <tr>s.
const detailTable = (id, head, rows) => `<table class="table table-sm whatif-table whatif-list whatif-more" id="${id}" hidden><thead><tr>${head.map(([h, isNum]) => `<th${isNum ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
// A count line (the skipped swaps, the players skipped for want of an export): the same fold line, Show / Hide, its list behind it.
const countList = (label, sentence, id, rows, head, t) => foldLine(id, esc(label), esc(sentence), t('result.dominatedShow'), t('result.dominatedHide'), rows.length) + detailTable(id, head, rows);
// The one renderer of every list the window draws as a table: with no row it is ONE grey line ("None."), never a header row over nothing and never a label
// of its own. `table` makes the whole table's html, called only when there are rows.
function listTable(t, count, table) {
    if (count > 0) return table();
    return `<div class="whatif-dim" data-none>${esc(t('result.none'))}</div>`;
}
// The goal a table's gain column is headed by: the waves when they ranked every one of its rows (a mixed table keeps the search's goal, and its rows in waves say so).
const headGoal = (rows, goal) => (rows?.length && rows.every(byWave) ? 'wave' : goal);
const colHead = (t, goal) => [
    gainTh(t, goalKey('partyGain', goal)), gainTh(t, 'buyerGain')].join('');
// The two gain column heads (name and tooltip): the one definition every table with these columns uses (the rounds table too).
function gainTh(t, key, cls = '') { return `<th class="num${cls}">${esc(t('col.' + key))}${help(esc(t('col.' + key + 'Tip')))}</th>`; }

// The result: chosen steps, confirmation, ranked singles, unknown costs, each player's spend. Buttons carry
// data-whatif-apply="steps:<n>" or "single:<index>".
// `running`: true, or 'stopped' for the last report of a search that stopped or failed: the result is the report so far of a search that is still going (a snapshot of the optimizer, the runner's `partial`): the
// same report with a "running" mark; what only the end has (the totals) is not there to draw, "so far" follows the steps heading, and
// the messages that say there is nothing ("no steps", "no change") are not shown, since the rows may simply not have come yet.
// The "so far" rows of the Change being searched: from the latest round record (the one the Search rounds table draws), every candidate whose gain so far
// (its figure in that table, shown there too, from its first run; a rough one greyed and after the firm ones) is above 0, shaped as a chosen change and drawn by the same row code, marked "so far", with no Apply button.
// Only while that record's stage (the screen or a greedy step) is the stage running now, its pick check included; a candidate already among the chosen
// changes is not repeated (its check passed: it is a confirmed row now). A round record lists each pool's leaders, so those are the candidates that can show.
// Largest gain so far first.
export function soFarSteps(round, progress, steps = []) {
    const now = progress?.stage === 'confirming picks' ? progress.checkingStage : progress?.stage;
    if (!round || !Array.isArray(round.pools) || !/^(screen|greedy step \d+)$/.test(String(round.stage)) || round.stage !== now) return [];
    const taken = new Set((steps || []).flatMap((s) => (Array.isArray(s.members) && s.members.length ? s.members : [s]).map((m) => m.desc)));
    return round.pools.flatMap((p) => p.leaders || [])
        .filter((l) => !['refuted', 'near', 'tied'].includes(l.status) && hasFigure(l) && Number(l.reading) > 0 && !taken.has(l.desc))
        .sort((a, b) => (Number(isRough(a)) - Number(isRough(b))) || (b.reading - a.reading))
        .map((l) => ({ ...(isRough(l) ? { rough: true } : {}), player: l.player, desc: l.desc, gainPerUser: l.reading, pmPerUser: halfOf(l.low, l.high), buyerNet: l.buyerNet, buyerNetPm: halfOf(l.netLow, l.netHigh), cost: l.cost, payback: l.payback, soFar: true, ...(byWave(round) ? { rankedBy: 'wave' } : {}) }));
}
// soFar: the "so far" rows (soFarSteps), drawn under the chosen changes while the search runs.
// ---- Every change, its last figure and why it went out (result.changes, saved by the search each round: rounds.mjs changeEntry) ----
// "See details" lists every change with its last figure and its reason, grouped by player and kind. The changes the search raced come from
// result.changes; the ones it never raced (no seller, over budget, over the payback limit, not best in slot, dominated, another style) from their own lists, with
// that list as their state. Grouped by player (the party's order) then kind (CHANGE_KINDS order), sorted by figure within a group. A result saved before
// result.changes existed shows one note instead (result.ch.old). Reads saved fields only; computes no figure.
export const CHANGE_KINDS = ['house', 'shrine', 'equip', 'food', 'drink', 'ability', 'order', 'trigger', 'owned', 'other'];
const KIND_OF = { house: 'house', shrine: 'shrine', equip: 'equip', food: 'food', 'food-fill': 'food', drink: 'drink', 'drink-fill': 'drink', ability: 'ability', book: 'ability', order: 'order', trigger: 'trigger', owned: 'owned' };
export const changeKind = (e) => KIND_OF[e.kind] ?? (/^ability|order$/i.test(e.kind || '') ? 'ability' : 'other');
const LIST_STATES = [['apart', 'apart'], ['overBudget', 'overBudget'], ['overPayback', 'overPayback'], ['notBestInSlot', 'notBestInSlot'], ['dominated', 'dominated'], ['otherStyle', 'otherStyle']];
export function changeRows(result) {
    const rows = [...(result.changes || [])];
    const have = new Set(rows.map((e) => e.id + '|' + e.desc));
    for (const [list, state] of LIST_STATES) for (const a of result[list] || []) {
        if (have.has(a.id + '|' + a.desc)) continue;
        have.add(a.id + '|' + a.desc);
        rows.push({ id: a.id ?? null, desc: a.desc, player: a.player ?? null, kind: a.kind ?? (/^ability/.test(a.slot || '') ? 'ability' : a.slot ? 'equip' : null), cost: Number.isFinite(a.cost) ? a.cost : null, party: null, buyer: null, payback: Number.isFinite(a.paybackDays) ? { v: a.paybackDays } : null, state, note: a.note ?? null });
    }
    return rows;
}
function changesBlock(result, t, shown, td) {
    if (!result.changes) return `<div class="whatif-dim small mb-2" data-changes-old>${esc(t('result.ch.old'))}</div>`;
    const rows = changeRows(result);
    if (!rows.length) return ''; // (nothing was raced or listed: a search of charms or books alone)
    const order = result.players || (result.setups || []).map((x) => x.name), byId = new Map(rows.filter((e) => e.id).map((e) => [e.id, e]));
    const pAt = (p) => { if (p === null || p === undefined) return order.length + 1; const i = order.indexOf(p); return i < 0 ? order.length : i; };
    const figOf = (e) => (e.buyer ?? e.party)?.v ?? -Infinity;
    rows.sort((a, b) => pAt(a.player) - pAt(b.player) || String(a.player ?? '').localeCompare(String(b.player ?? '')) || CHANGE_KINDS.indexOf(changeKind(a)) - CHANGE_KINDS.indexOf(changeKind(b)) || figOf(b) - figOf(a));
    const name = (id) => (id === 'current' ? esc(t('result.ch.current')) : byId.has(id) ? shown(byId.get(id)) : esc(id));
    const reason = (e) => {
        const w = e.why;
        if (e.state === 'apart') { const bare = t('result.ch.why.apartBare'), n = String(e.note ?? '').trim(); return !n || [bare, 'unknown cost'].includes(n.toLowerCase()) ? esc(bare) : t('result.ch.why.apart', { note: esc(n) }); } // "unknown cost: <note>", never the note twice
        if (!w) return esc(t('result.ch.state.' + e.state));
        const at = t('result.ch.at', { round: num(w.round), stage: esc(stageLabel(w.stage, t)) }), goal = goalOf(e, result), bar = isDungeonGoal(goal) || byWave(e) ? w.bar / (result.partySize || 1) : w.bar;
        const by = (w.by || []).map(name).join(', ');
        const main = w.out === 'bar' ? t(goalKey(goal === 'exp' ? 'result.ch.why.barExp' : 'result.ch.why.bar', goal), { bar: num(bar), pct: plainNum(w.pct ?? 1) }) + (Number.isFinite(w.pct) ? t('result.ch.why.barField') : '') : w.out === 'near' ? t('result.ch.why.near', { n: num(w.runs), bar: num(bar) }) : w.out === 'payback' ? t('result.ch.why.payback', { days: esc(payLimitText(result, t, w.payLimit)) }) : t('result.ch.why.' + (w.noBetter ? 'noBetter' : w.out), { by });
        return main + ' · ' + at;
    };
    const head = [[t('col.change')], [t('result.ch.figure'), true], [t('col.cost'), true], [t('col.payback'), true], [t('result.ch.stateCol')]];
    const out = [];
    let group = null;
    for (const e of rows) {
        const g = (e.player ?? '') + '|' + changeKind(e);
        if (g !== group) { group = g; out.push(`<tr class="whatif-group"><th colspan="5">${esc(e.player ?? '')}${e.player ? ' · ' : ''}${esc(t('result.ch.kind.' + changeKind(e)))}</th></tr>`); }
        const f = e.buyer ?? e.party, pb = e.payback;
        const pbHtml = pb && Number.isFinite(pb.v) ? paybackText(pb.v, t) + (Number.isFinite(pb.lo) ? ` <span class="whatif-pm">(${esc(paybackText(pb.lo, t, true))}–${Number.isFinite(pb.hi) ? esc(paybackText(pb.hi, t, true)) : '∞'})</span>` : '') : e.cost === 0 ? esc(t('result.noCost')) : '—';
        out.push(`<tr data-change-state="${esc(e.state)}"${e.why ? ` data-out="${esc(e.why.out)}"` : ''}>${td(shown(e))}${td(f ? pm(f.v, f.pm) + waveUnit(e, t) : '—', true)}${td(Number.isFinite(e.cost) ? num(e.cost) : '—', true)}${td(pbHtml, true)}<td class="text-start whatif-why">${reason(e)}</td></tr>`);
    }
    return closedList('ch.list', 'whatIfChanges', out, { n: rows.length }, t, head);
}

// How sure the result is: the level its search was made with; a search from before the setting names the two it used. And, for an older result that does not say how many runs some
// figure rests on, that its ± is one plain error.
const sureChips = (result, t) => {
    if (!result.rounds && !result.oneError) return [];
    const shown = sureText(coverageOf(result)), own = Number.isFinite(result.sure);
    return [...(result.rounds ? [`<span data-sure>${chip(`<span class="whatif-chip-k">${esc(t('sure.label'))}</span> ${esc(shown)}`, '', esc(t(own ? 'sure.resultTip' : 'sure.oldTip', { sure: shown, z: formatNumber(result.z ?? 2) })))}</span>`] : []),
        ...(result.oneError ? [`<span data-one-error>${chip(esc(t('sure.oneError')), 'whatif-chip-warn', esc(t('sure.oneErrorTip')))}</span>`] : [])];
};
export function renderResult(result, t, now = Date.now(), names = null, running = false, soFar = [], rows = false) {
    if (!result) return '';
    result = withRanges(result);
    const L = [];
    // The top line: the running (or stopped) mark and the base profit share one row of chips, which wraps only when the width runs out; with no
    // answer drawn (a report still running, or a result with no confirmation) the left-out and stale-prices chips join it (topChips, below).
    const topChips = [];
    if (running) topChips.push(`<span class="whatif-running">${chip(esc(t(running === 'stopped' ? 'progress.st.halted' : 'result.soFar')), running === 'stopped' ? 'whatif-st-halted' : 'whatif-st-running', esc(t(running === 'stopped' ? 'result.stoppedMark' : 'result.running')))}</span>`);
    const known = [...new Set([...Object.keys(result.budgets || {}), ...(result.setups || []).map((x) => x.name)])];
    const limitText = payLimitText(result, t);
    const shown = (row) => arrowed(esc(localizeDesc(row.desc, names, row.player ? [row.player, ...known] : known, row.player)));
    // Goal and zone show once, in the summary bar over the result (or in the open setup form); the result's own row keeps the base profit.
    const base = zoneBase(result);
    const inDungeon = dungeonChips(result, t, names);
    if (inDungeon.length) topChips.push(...inDungeon);
    else if (base !== null) topChips.push(chip(`<span class="whatif-chip-k">${esc(t('result.baseProfit'))}</span> ${num(base)}`, '', esc(t('result.baseProfitTip'))));
    if (result.options?.cowbells === true) topChips.push(cowbellsChip(t));
    if (!running || topChips.length > 1) topChips.push(...sureChips(result, t));
    const topAt = L.length;
    if (losesAtBase(result)) L.push(`<div class="mb-2 whatif-warn whatif-callout">${esc(t('result.baseLoses'))}</div>`);
    const prices = pricesLine(result, t, now);
    const pricesChip = prices ? `<span data-prices-stale>${chip(esc(t('result.pricesChip')), 'whatif-chip-warn', esc(prices.replace(/<[^>]+>/g, '')))}</span>` : '';
    const goalExp = !hasBuyer(result.goal); // EXP and a dungeon's own goals: no buyer's gain, no payback
    // A dungeon the search did not go into: the reason, the figures it has and what a run is worth, and nothing of a search.
    if (result.refused) {
        if (pricesChip) topChips.push(pricesChip);
        return (topChips.length ? `<div class="mb-2 whatif-chips whatif-context">${topChips.join('')}</div>` : '') + refusedBlock(result, t, names) + runLine(result, t, names);
    }
    const failing = failingBlock(result, t, !!running);
    if (failing) L.push(failing);
    // The size floor of the "no change" rule, worked out once here and passed down to every figure with an error.
    const floor = Number.isFinite(result.basePerUser) ? result.basePerUser / 10000 : null;
    const bestAt = L.length;
    const bestHtml = bestBlock(result, t, names, running, floor);
    if (bestHtml) L.push(bestHtml);
    const loadouts = renderLoadouts(result, t, names, floor);
    if (loadouts) L.push(loadouts);
    // The screen and the greedy steps the user ended with "done with this stage": one line each, under the steps heading.
    const endedStages = Object.entries(result.endedByUser || {}).filter(([k]) => k !== 'foods' && k !== 'drinks');
    if (!running || result.steps?.length || soFar.length) L.push(`<div class="whatif-h">${esc(t('result.steps'))}${result.best ? help(esc(t('result.bestBaseline'))) : ''}${running ? ' <span class="text-secondary fw-normal small">· ' + esc(t('result.soFar')) + '</span>' : ''}</div>`);
    for (const [stage, n] of endedStages) {
        L.push(`<div class="small text-secondary" data-ended="${esc(stage)}">${esc(stageLabel(stage, t, result.players))} · ${esc(endedText(t, n, result.endedBySkip?.[stage]))}</div>`);
    }
    if (!result.steps?.length && !soFar.length) { if (!running) L.push(`<div class="text-secondary" data-no-steps="${noStepsWhy(result)}">${noStepsText(result, t)}</div>`); }
    else {
        L.push('<table class="table table-sm whatif-table"><thead><tr>' +
            ['#', t('col.player'), t('col.change')].map((h) => `<th>${esc(h)}</th>`).join('') + colHead(t, headGoal(result.steps?.length ? result.steps : soFar, result.goal)) + stepHead(result, t) + [t('col.cost'), t('col.payback')].map((h) => `<th class="num">${esc(h)}</th>`).join('') +
            `<th>${esc(t('col.costPath'))}</th><th></th></tr></thead><tbody>`);
        // One row of the chosen changes: a confirmed step (its number, its fresh reading, its Apply button) or a "so far" row (no number, its figure so far,
        // the "so far" mark where the Apply button stands: it can never be applied or read as final).
        // A step the merge bought from the ability-book rows (s.book; tools/whatif/core.mjs bookPool): its marks, and on hover how it was bought (before
        // the race's pick, whose payback it beat: s.versus) and that it was measured once against the start, not on top of the steps before it.
        // An ability loadout's step (s.loadout) was bought the same way.
        // A charm's step (kind 'charm'): the levels it brings, and on hover how its payback day was measured.
        const charmStep = (s) => charmMarks(s.book, t, names) + help(esc(t(s.kind === 'moopass' ? 'charms.moo.stepTip' : 'charms.stepTip', { days: limitText }) + (Number.isFinite(s.book.paybackLow) && s.payback > 0 ? ' ' + t('charms.stepRange', { low: paybackText(s.book.paybackLow, t, true), high: Number.isFinite(s.book.paybackHigh) ? paybackText(s.book.paybackHigh, t, true) : t('charms.never') }) : '') + (s.book.levelStart ? ' ' + t('charms.levelStart') : '')));
        // Its gain: the mean a day over the days looked at, from the same check (on the day bought it is 0), marked as a mean. Its payback is the check's own.
        const charmGains = (s) => { const days = s.book.limit, pm = Number.isFinite(s.book.sumErr) ? s.book.sumErr / days : null; return '<td class="num">—</td>' + gainCell(s.book.sum / days, pm, t, null, ` <span class="whatif-dim" data-charm-mean title="${esc(t('charms.meanTip', { days: limitText }))}">${esc(t('charms.mean'))}</span>`); };
        const onlyXp = (s) => s.kind === 'charm' || s.kind === 'moopass'; // a change that earns by the levels its XP brings, nothing on the day bought
        const bookStep = (s) => (onlyXp(s) && s.book ? charmStep(s) : s.book || s.loadout ? bookMarks(s.book, t) + help(esc(t((s.book ? 'books.' : 'loadout.') + (s.versus != null ? 'stepTip' : 'stepTipAlone'), { versus: paybackText(s.versus, t, true) }))) : '');
        // One purchase per slot: a row that took several steps of the search says which, and that its gain is their sum until it is measured again.
        const mergedNote = (s) => (s.mergedFrom?.length > 1 ? help(esc(t('result.mergedTip', { steps: s.mergedFrom.join(', ') }) + (s.pending ? ' ' + t('result.pendingTip') : ''))) : s.pending ? help(esc(t('result.pendingTip'))) : '');
        const stepRow = (s, i) => {
            const cls = s.soFar ? ` class="whatif-so-far${s.rough ? ' whatif-rough' : ''}" data-so-far` : s.accepted === false ? ' class="whatif-weak"' : '';
            const end = s.soFar ? `<td>${chip(esc(t('result.soFar')), 'whatif-st-running', esc(t('result.soFarRowTip')))}</td>`
                : s.kind === 'moopass' ? '<td></td>' // (it changes nothing in a setup: nothing to apply)
                : `<td><button type="button" class="btn btn-primary btn-sm py-0" data-whatif-apply="steps:${i + 1}">${esc(i === 0 ? t('apply') : t('applyTo', { n: i + 1 }))}</button></td>`;
            const num1 = `<td>${s.soFar ? '' : i + 1}</td>`, marks = `${s.acceptedAsIs ? asIsMark(t) : ''}${closeMark(s, t)}${bookStep(s)}${mergedNote(s)}`;
            const charm = onlyXp(s) && Number.isFinite(s.book?.sum) && s.book.limit > 0;
            const gains = charm ? charmGains(s) : s.rough ? roughCell(roughFig(s.gainPerUser, s.pmPerUser) + waveUnit(s, t)) + roughCell(goalExp || byWave(s) ? '—' : roughFig(s.buyerNet, s.buyerNetPm)) : gainCells(s, goalExp, t, floor, true);
            const runs = stepCells(result, s, t);
            const pays = charm ? `<td class="num">${paybackCell(s, t)}</td>` : s.rough ? roughCell(paybackCell(s, t)) : paybackTd(s, goalExp, t, true, floor);
            if (Array.isArray(s.members) && s.members.length > 1) return setRows(s, { cls, num1, marks, gains: gains + runs, pays, end });
            return `<tr${cls}>${num1}<td>${esc(s.player)}</td><td class="chg">${shown(s)}${marks}</td>${gains}${runs}<td class="num">${costCell(s)}</td>${pays}` + (s.soFar && !s.costPath ? '<td></td>' : pathCell(s, t)) + end + '</tr>';
        };
        // A step that holds a set accepted together: one line per change under its player, each change with how it is bought and each player with their own cost (the
        // sum on hover); what is the whole set's (its number, gains, payback and button) stands once beside the lines. On hover of a change: each member's own gain
        // (its marginal) and each buyer's payback.
        const setRows = (s, { cls, num1, marks, gains, pays, end }) => {
            const tip = esc([t('result.setMarginals'), ...s.members.map((m) => `${localizeDesc(m.desc, names, [m.player, ...known], m.player)}: ${m.marginal ? (Number.isFinite(m.marginal.pmPerUser) ? `${plainNum(fit(m.marginal.gainPerUser, m.marginal.pmPerUser))} ± ${marginText(fit(m.marginal.gainPerUser, m.marginal.pmPerUser), m.marginal.pmPerUser)}` : plainNum(m.marginal.gainPerUser)) : '—'}`),
                ...(s.buyers && Object.keys(s.buyers).length > 1 ? Object.entries(s.buyers).map(([p, b]) => t('result.setBuyer', { who: p, net: plainNum(b.buyerNet), days: paybackText(b.payback, t, true) })) : [])].join(String.fromCharCode(10)));
            const who = [...new Set(s.members.map((m) => m.player))], of = who.map((p) => s.members.filter((m) => m.player === p)), n = s.members.length;
            const over = (html, rows) => (rows > 1 ? html.replace(/<td/g, `<td rowspan="${rows}"`) : html);
            // Members with no cost or price path of their own (an older saved result): the set's own, once.
            const ownCost = s.members.every((m) => Number.isFinite(m.cost)), ownPath = s.members.every((m) => m.costPath);
            const sum = who.length > 1 ? ` title="${esc(t('result.setCost', { cost: plainNum(s.cost) }))}"` : '';
            const lines = of.flatMap((mine, k) => mine.map((m, j) => {
                const first = k === 0 && j === 0, inside = j < mine.length - 1 ? ' whatif-line' : '';
                const cost = ownCost ? (j === 0 ? over(`<td class="num"${sum}>${costCell({ cost: mine.reduce((a, x) => a + x.cost, 0), costBound: s.costBound })}</td>`, mine.length) : '') : first ? over(`<td class="num">${costCell(s)}</td>`, n) : '';
                const path = ownPath ? pathCell(m, t).replace('class="wrap"', `class="wrap${inside}"`) : first ? over(pathCell(s, t), n) : '';
                return `<tr${cls ? cls.replace('class="', 'class="whatif-set ') : ' class="whatif-set"'}${first ? '' : ' data-set-line'}>${first ? over(num1, n) : ''}${j === 0 ? over(`<td data-set-player>${esc(m.player)}</td>`, mine.length) : ''}<td class="chg${inside}" title="${tip}"${first ? ` data-set="${n}"` : ''}>${shown(m)}${first ? marks : ''}</td>` +
                    `${first ? over(gains, n) : ''}${cost}${first ? over(pays, n) : ''}${path}${first ? over(end, n) : ''}</tr>`;
            }));
            return lines.join('');
        };
        (result.steps || []).forEach((s, i) => L.push(stepRow(s, i)));
        // Below the confirmed rows, the "so far" rows of the Change being searched.
        soFar.forEach((s, i) => L.push(stepRow(s, i)));
        L.push('</tbody></table>');
    }
    L.push(runLine(result, t, names));
    const confAt = L.length;
    const c = result.confirmation;
    if (c) {
        // With the per-player lines the party payback is dropped (each line has its own buyer's payback); an older result keeps it.
        const perPlayer = !goalExp && !!c.buyerByPlayer, waves = result.rankedBy?.result === 'wave'; // waves: the party still fails its tier with the changes, so the gain is how much further it gets
        const bound = (result.steps || []).some(upper) ? 'upper' : undefined;
        if (!perPlayer) L.push(`<div class="mb-2">${esc(t(waves ? 'dungeon.confirmedWaves' : goalExp ? 'result.confirmed' : 'result.confirmedParty'))}: <b>${figure(c.gainPerUser, c.pmPerUser, t, waves ? null : floor, waves)}</b> ${esc(t(waves ? 'dungeon.waves' : result.goal === 'runs' ? 'result.perHour' : 'result.perUserDay'))}, ` +
            `${esc(t('col.cost'))} ${costCell({ cost: c.cost, costBound: bound })}, ${esc(t('col.payback'))} ${paybackCell({ payback: confirmedPayback(c.payback), costBound: bound, cost: c.cost }, t, [c.gainPerUser, c.pmPerUser], floor)}</div>`);
        if (perPlayer) {
            // One table: Player, the buyer's gain per day and its error, the days he takes to pay back (a player who bought nothing, his running
            // spend exactly 0, has nothing to pay back: the free wording, not a dash), then the split note.
            const party = `<tr data-confirm-row="party"><td>${esc(t('result.confirmedPartyRow'))}</td>${gainCell(c.gainPerUser, c.pmPerUser, t, floor)}<td class="num">—</td><td class="small">${esc(t('col.cost'))} ${costCell({ cost: c.cost, costBound: bound })}</td></tr>`;
            const body = party + Object.entries(c.buyerByPlayer).map(([p, b]) => {
                const free = c.runningSpend?.[p] === 0;
                const payback = free ? esc(t('result.noCost')) : paybackCell({ payback: confirmedPayback(b.payback), costBound: bound }, t, [b.gain, b.pm], floor);
                return `<tr><td>${esc(p)}</td>${gainCell(b.gain, b.pm, t, floor)}<td class="num${free ? ' whatif-free' : ''}">${payback}</td><td class="small">${supplyNote(c, p, t, c.pmPerUser, floor)}</td></tr>`;
            }).join('');
            L.push(`<table class="table table-sm whatif-table whatif-confirm" data-confirm="players"><thead><tr><th>${esc(t('col.player'))}</th><th class="num">${esc(t('result.gainPerDay'))}</th><th class="num">${esc(t('result.paysBackIn'))}</th><th></th></tr></thead><tbody>${body}</tbody></table>` +
                ((result.steps || []).some((s) => s.kind === 'charm' || s.kind === 'moopass') ? `<div class="mb-1 small whatif-dim" data-charms-apart>${esc(t('charms.notInTotal'))}</div>` : ''));
        }
        else if (!goalExp && !waves) L.push(`<div class="mb-1 small whatif-dim">${esc(t('result.oldSplit'))}</div>`);
    }
    // The answer first: the confirmed gains under their heading, then one line per limit that left changes out (their lists stay under See details),
    // above the best fillings and the chosen steps.
    const answer = L.splice(confAt);
    if (answer.length) answer.unshift(`<div class="whatif-h">${esc(t('result.answer'))}</div>`);
    // What a limit or a missing price left out, and stale prices: one row of chips under the answer, each opening its list under See details.
    // (No chip for the changes with no known cost: their list under See details says it.)
    // notBestInSlot: the enhancement steps the best-in-slot rule never offered (tools/whatif/bestinslot.mjs, result.json notBestInSlot).
    // The Payback limit the search applied: the user's, or with none the 5-year horizon ("no limit" is a cap of 5 years).
    // The ability-book rows the plan did not buy (each with its reason, result.books[].notTaken) and those not judged (result.booksApart: casts a day unknown).
    const booksNotTaken = [...(result.books || []).filter((r) => r.notTaken), ...(result.booksApart || []).map((r) => ({ ...r, notTaken: 'castsUnknown' }))];
    // The charms not in the plan: one per skill, its best (result.charmsApart), and one the plan could not take (result.charms), each with its reason.
    const charmsNotTaken = [...(result.charms || []), ...(result.charmsApart || [])].filter((r) => r.notTaken);
    const listOf = (k) => (k === 'booksNotTaken' ? booksNotTaken : k === 'charmsNotTaken' ? charmsNotTaken : result[k] || []);
    const leftOut = [['overPayback', 'leftOutPayback', 'whatIfOverPayback', { days: limitText }], ['overBudget', 'leftOutBudget', 'whatIfOverBudget', {}], ['booksNotTaken', 'leftOutBooks', 'whatIfBooksNotTaken', {}], ['charmsNotTaken', 'leftOutCharms', 'whatIfCharmsNotTaken', { days: limitText }], ['notBestInSlot', 'leftOutNotBest', 'whatIfNotBestInSlot', {}]]
        .filter(([k]) => listOf(k).length).map(([k, key, id, p]) => { const n = listOf(k).length; return `<button type="button" class="whatif-chip whatif-chip-warn" data-left-out="${k}" data-whatif-more="${id} whatIfDetails" title="${esc(t('result.' + k + 'Note', { n, ...p }))}">${esc(plural(t, 'result.' + key, n, { n }))}</button>`; });
    const under = answer.length ? [...leftOut, pricesChip].filter(Boolean) : [];
    if (!answer.length) topChips.push(...leftOut, ...(pricesChip ? [pricesChip] : []));
    const chipsRow = under.length ? [`<div class="whatif-chips mb-2">${under.join('')}</div>`] : [];
    L.splice(bestAt, 0, ...answer, ...chipsRow);
    // The running mark alone (no base profit yet, nothing left out) is no line of its own when a Best foods or drinks heading already carries "so far" (with the same tooltip).
    const markOnly = running === true && topChips.length === 1 && L.some((x) => x.includes('whatif-h whatif-chips') && x.includes('whatif-st-running'));
    if (topChips.length && !markOnly) L.splice(topAt, 0, `<div class="mb-2 whatif-chips whatif-context">${topChips.join('')}</div>`);
    const hiddenRow = (s) => s.hiddenFood || s.hiddenAlt; // hiddenFood: a food row the search left out (one per player); hiddenAlt: another value of a setting a kept row already changes (one row per setting)
    const anySingles = (result.singles || []).some((s) => !hiddenRow(s));
    // Everything below is detail: it sits closed behind one "See details" toggle (each list still closed on its own under it).
    const D = [];
    const singlesNote = esc(t('result.singlesNote'));
    // With a round table (the race has run and the first figures exist) a change is counted as not measured only for want of the reading minimum:
    // the line says how many were searched and that none is checked on that many fresh runs yet, not that none was measured.
    const readMin = result.round?.readingMin;
    const yet = Number.isFinite(readMin) && readMin > 0 && result.singlesNotShown > 0;
    if (!result.singles?.length) { if (!running) D.push(foldLine(null, esc(t('result.singles')), singlesNote) + `<div class="text-secondary">${yet ? plural(t, 'result.noSinglesYet', result.singlesNotShown, { n: num(result.singlesNotShown), need: num(readMin) }) : esc(t('result.noSingles'))}</div>`); }
    else if (running && !anySingles) { /* only the foods and drinks fillings are in so far: they are not a table */ }
    else {
        const eachHead = '<thead><tr>' + [t('col.player'), t('col.change')].map((h) => `<th>${esc(h)}</th>`).join('') + colHead(t, headGoal(result.singles, result.goal)) + [t('col.cost'), t('col.payback')].map((h) => `<th class="num">${esc(h)}</th>`).join('') + `<th>${esc(t('col.costPath'))}</th>` + '<th></th></tr></thead>';
        // Accepted rows first; the grey rows sit in a second body, collapsed behind one toggle (N is a row count).
        const row = (s, i) => `<tr${s.accepted ? '' : ' class="whatif-weak"'}><td>${esc(s.player)}</td><td class="chg">${shown(s)}</td>` +
            gainCells(s, goalExp, t, floor) + `<td class="num">${costCell(s)}</td>${paybackTd(s, goalExp, t, false, floor)}` + pathCell(s, t) +
            (isTimeOnly(s) ? '<td></td>' : `<td><button type="button" class="btn ${s.accepted ? 'btn-primary' : 'btn-secondary'} btn-sm py-0" data-whatif-apply="single:${i}">${esc(t('apply'))}</button></td>`) + '</tr>';
        const rows = result.singles.map((s, i) => [s, i]).filter(([s]) => !hiddenRow(s));
        const weak = rows.filter(([s]) => !s.accepted);
        // The accepted rows are two lists, free changes first (ranked by the buyer's gain), then those that cost something (by payback): the core
        // sorted them with one comparator, the window only splits them by cost.
        const accepted = rows.filter(([s]) => s.accepted), isFree = ([s]) => !(s.cost > 0);
        const group = (key, list) => (list.length ? `<tr class="whatif-group" data-group="${key}"><td colspan="8" class="small text-secondary">${esc(t(key === 'notAccepted' ? 'result.notAccepted' : 'rounds.pool.' + key))}</td></tr>` + list.map(([s, i]) => row(s, i)).join('') : '');
        // The accepted rows are the list; the grey rows stay behind the toggle, in the same table (so the columns line up when it opens), or, when nothing is
        // accepted, in a table of their own (hidden whole, header included), so that no header stands over an empty list.
        const weakBody = '<tbody class="whatif-more" id="whatIfMoreSingles" hidden>' + group('notAccepted', weak) + '</tbody>';
        const eachTable = (inner, attrs = '') => `<table class="table table-sm whatif-table whatif-each"${attrs}>${eachHead}${inner}</table>`;
        // The whole table (its accepted rows, its grey rows and their own toggle) sits closed behind one toggle under the heading, as the closed lists below do;
        // the toggle shows the count of rows in it (result.eachShow / eachHide).
        const eachCount = rows.length;
        D.push(foldLine('whatIfEachChange', esc(t('result.singles')), singlesNote, t('result.dominatedShow'), t('result.dominatedHide'), eachCount) + '<div class="whatif-more" id="whatIfEachChange" hidden>');
        D.push(listTable(t, accepted.length, () => eachTable('<tbody>' + group('free', accepted.filter(isFree)) + group('paid', accepted.filter((r) => !isFree(r))) + '</tbody>' + (weak.length ? weakBody : ''))));
        if (!accepted.length && weak.length) D.push(`<table class="table table-sm whatif-table whatif-each" id="whatIfMoreSingles" hidden>${eachHead}<tbody class="whatif-more">${group('notAccepted', weak)}</tbody></table>`);
        if (weak.length) D.push(`<button type="button" class="btn btn-link btn-sm p-0 mb-2" data-whatif-more="whatIfMoreSingles" data-show="${esc(t('result.showMore', { n: weak.length }))}" data-hide="${esc(t('result.showLess', { n: weak.length }))}">${esc(t('result.showMore', { n: weak.length }))}</button>`);
        D.push('</div>');
    }
    if (result.singlesNotShown > 0 && (anySingles || !running)) D.push(`<div class="small text-secondary mb-2" data-singles="not-shown">${yet ? plural(t, 'result.singlesNotShownYet', result.singlesNotShown, { n: num(result.singlesNotShown), need: num(readMin) }) : t('result.singlesNotShown', { n: num(result.singlesNotShown) })}</div>`);
    const H = { player: [t('col.player')], change: [t('col.change')], cost: [t('col.cost'), true], payback: [t('col.payback'), true] };
    const td = (html, isNum = false) => `<td${isNum ? ' class="num"' : ''}>${html}</td>`;
    if (result.changes?.length || running !== true) D.push(changesBlock(result, t, shown, td)); // (a running search that has read no change yet is no old result)
    if (result.overBudget?.length) {
        // The list sits closed behind one toggle, as the grey singles do; the heading keeps its count.
        D.push(closedList('overBudget', 'whatIfOverBudget', result.overBudget.map((a) => `<tr>${td(esc(a.player))}${td(shown(a))}${td(costCell(a) + pathAfter(a, t), true)}</tr>`), {}, t, [H.player, H.change, H.cost]));
    }
    if (result.overPayback?.length) {
        // The changes the payback limit left out (result.options.maxPaybackDays): each with its cost and the days it would take to pay back.
        const days = (a) => (Number.isFinite(a.paybackDays) ? paybackText(a.paybackDays, t) : chip(esc(t('result.overPaybackNever'))));
        D.push(closedList('overPayback', 'whatIfOverPayback', result.overPayback.map((a) => `<tr>${td(esc(a.player))}${td(shown(a))}${td(costCell(a) + pathAfter(a, t), true)}${td(days(a), true)}</tr>`), { days: limitText }, t, [H.player, H.change, H.cost, H.payback]));
    }
    if (booksNotTaken.length) {
        // The ability-book rows not bought: each with its levels' marks, its cost, its payback and why it was not taken (the reason's sentence on hover).
        const why = (r) => `<span data-not-taken="${esc(r.notTaken)}">${chip(esc(t('books.reason.' + r.notTaken)), '', esc(t('books.reason.' + r.notTaken + 'Tip', { days: limitText })))}</span>`;
        D.push(closedList('booksNotTaken', 'whatIfBooksNotTaken', booksNotTaken.map((r) => `<tr>${td(esc(r.player))}${td(shown(r) + bookMarks(r, t))}${td(r.cost > 0 ? costCell(r) : '—', true)}${td(paybackCell({ ...r, cost: r.cost > 0 ? r.cost : null }, t), true)}${td(why(r))}</tr>`), {}, t, [H.player, H.change, H.cost, H.payback, [t('result.endingCol')]]));
    }
    if (charmsNotTaken.length) {
        const tipOf = (r) => (r.kind === 'moopass' && r.notTaken === 'noPayback' ? 'charms.moo.noPaybackTip' : 'charms.reason.' + r.notTaken + 'Tip');
        const why = (r) => `<span data-not-taken="${esc(r.notTaken)}">${chip(esc(t('charms.reason.' + r.notTaken)), '', esc(t(tipOf(r), { days: limitText })))}</span>`;
        D.push(closedList('charmsNotTaken', 'whatIfCharmsNotTaken', charmsNotTaken.map((r) => `<tr>${td(esc(r.player))}${td(shown(r) + charmMarks(r, t, names))}${td(r.cost > 0 ? costCell(r) : '—', true)}${td(r.payback === null ? '—' : paybackText(r.payback, t), true)}${td(why(r))}</tr>`), { days: limitText }, t, [H.player, H.change, H.cost, H.payback, [t('result.endingCol')]]));
    }
    if (result.notBestInSlot?.length) {
        // The enhancement steps on a worn item that is not best in slot (row 166's rule): never offered, so no cost or payback; the reason is the list's own.
        D.push(closedList('notBestInSlot', 'whatIfNotBestInSlot', result.notBestInSlot.map((a) => `<tr>${td(esc(a.player))}${td(shown(a))}</tr>`), {}, t, [H.player, H.change]));
    }
    if (result.notConfirmed?.length) {
        // The picks the search left out because their fresh reading did not confirm them: closed behind one toggle, like the over-budget list.
        // Two causes, two lists (one label each): a leader the pick check on the race's own reading seeds refused (`inRace`: it led a race at some point, no run of its own),
        // and a pick that was locked and then not confirmed on its own fresh runs (a greedy step, or the foods and drinks confirmation).
        const item = (a) => {
            const f = a.fresh || {}, key = a.inRace ? 'leftOutItem' : 'notConfirmedItem', why = endingChip(a, result, t);
            // Where it was left out: a greedy step, or the foods or the drinks stage (the optimizer's `kind`).
            // HTML: the step's figure is num() markup, so the two plain strings are escaped here and the whole goes into the chip as it is.
            const at = a.kind === 'food' ? esc(t('result.notConfirmedAtFood')) : a.kind === 'drink' ? esc(t('result.notConfirmedAtDrink')) : t('result.notConfirmedAtStep', { step: num(a.step) });
            const buyer = Number.isFinite(f.buyerNet) && !goalExp && !byWave(a) ? figure(f.buyerNet, f.buyerNetPm, t, floor) : '—';
            return `<tr>${td(esc(a.player))}${td(shown(a))}${td(chip(at, '', esc(t('result.' + key + 'Tip'))))}${td(why)}${td(figure(f.gainPerUser, f.pmPerUser, t, byWave(a) ? null : floor, byWave(a)) + waveUnit(a, t), true)}${td(buyer, true)}</tr>`;
        };
        const ncHead = [H.player, H.change, [t('progress.col.stage')], [t('result.endingCol')], [t(goalKey('col.partyGain', result.goal)), true], [t('col.buyerGain'), true]];
        // A change its check could not tell (ending 'unsure') was not refuted: it is listed apart, never with the loss and too-small ones.
        const told = result.notConfirmed.filter((a) => a.ending !== 'unsure'), unsure = result.notConfirmed.filter((a) => a.ending === 'unsure');
        const inRace = told.filter((a) => a.inRace), confirmed = told.filter((a) => !a.inRace);
        if (inRace.length) D.push(closedList('leftOut', 'whatIfLeftOut', inRace.map(item), {}, t, ncHead));
        if (confirmed.length) D.push(closedList('notConfirmed', 'whatIfNotConfirmed', confirmed.map(item), {}, t, ncHead));
        if (unsure.length) D.push(closedList('unsure', 'whatIfUnsure', unsure.map(item), {}, t, ncHead));
    }
    // The swaps the search skipped (no better on any stat; only another style's bonuses) and the players the export levers skipped: one count line each.
    const swapRow = (a) => `<tr>${td(esc(a.player))}${td(shown(a))}</tr>`;
    if (result.dominated?.length) D.push(countList(t('result.dominatedK'), plural(t, 'result.dominated', result.dominated.length, { n: result.dominated.length }), 'whatIfDominated', result.dominated.map(swapRow), [H.player, H.change], t));
    if (result.otherStyle?.length) D.push(countList(t('result.otherStyleK'), plural(t, 'result.otherStyle', result.otherStyle.length, { n: result.otherStyle.length }), 'whatIfOtherStyle', result.otherStyle.map((a) => `<tr>${td(esc(a.player))}${td(shown(a))}<td class="text-start whatif-why">${esc(whyLeftOut(a, t, names))}</td></tr>`), [H.player, H.change, [t('result.leftOutWhy.col')]], t));
    if (result.skippedNoExport?.length) {
        const lever = (g) => t('lever.' + g.lever + '.name');
        const n = new Set(result.skippedNoExport.flatMap((g) => g.players)).size;
        D.push(countList(t('result.skippedNoExportK'), plural(t, 'result.skippedNoExport', n, { n, levers: result.skippedNoExport.map(lever).join(', ') }), 'whatIfSkippedNoExport', result.skippedNoExport.map((g) => `<tr>${td(chip(esc(lever(g))))}${td(g.players.map((x) => chip(esc(x))).join(' '))}</tr>`), [[t('progress.col.stage')], H.player], t));
    }
    if (result.apart?.length) D.push(closedList('apart', 'whatIfApart', result.apart.map((a) => `<tr>${td(esc(a.player ?? ''))}${td(shown(a))}${td(chip(esc(a.note)))}</tr>`), {}, t, [H.player, H.change, ['']]));
    if ((result.steps || []).some(upper) || (result.singles || []).some(upper) || (result.overBudget || []).some(upper)) D.push(`<div class="mt-2">${chip('≤ ' + esc(t('result.upperChip')))}${help(esc(t('result.upperNote')))}</div>`);
    // The "See details" toggle opens the details and the search rounds (#whatIfRounds, drawn by main.js under the result) together. While the search
    // runs, or has rows that open their own lists (`rows`), the rounds are no part of it: the toggle is the details' alone, and there is none with no details.
    const live = running === true || rows, details = D.join('');
    if (details || (!live && (result.round || running))) L.push(`<div class="whatif-details-line">${foldLine(live ? 'whatIfDetails' : 'whatIfDetails whatIfRounds', '', '', t('result.detailsShow'), t('result.detailsHide'))}</div><div class="whatif-more whatif-details" id="whatIfDetails" hidden>${details}</div>`);
    return L.join('');
}

// Whether the party loses money as it stands and still would with the plan, so that a gain only means losing less. The loss has to be told apart from 0
// (basePm, its margin; an older result has none), and the plan is its confirmed gain less the food and drink it adds, or its steps so far while the search runs.
// Never on a dungeon tier the party fails: there the block on the tier says what stands in the way (dungeonPanel.mjs failingBlock).
export function losesAtBase(result) {
    const base = result.basePerUser, n = result.partySize || result.setups?.length || 1, c = result.confirmation;
    if (!hasBuyer(result.goal) || result.dungeon?.failing || !(base < 0) || base >= -(result.basePm ?? 0)) return false;
    const plan = c ? (c.gainPerUser ?? 0) - Object.values(c.ownSuppliesByPlayer ?? {}).reduce((a, x) => a + x, 0) / n : (result.steps || []).reduce((a, s) => a + (s.gainPerUser ?? 0) - (s.ownSuppliesPerDay ?? 0) / n, 0);
    return base + plan < 0;
}

// The party base profit per user the search compared against (result.basePerUser, already per user; profit goal only), for the
// base-profit chip; null when the result holds no zone (an older result), the goal is another than profit, or the figure is missing.
function zoneBase(result) {
    const hrid = result?.options?.zone;
    if (typeof hrid !== 'string' || !hrid) return null;
    return hasBuyer(result.goal) && Number.isFinite(result.basePerUser) ? result.basePerUser : null;
}

// The mark of a result that counts a loose Cowbell as Coin (the page's setting was on when it was started; result.options.cowbells, and a run of places' record).
export const cowbellsChip = (t) => `<span data-cowbells>${chip(esc(t('result.cowbells')), '', esc(t('result.cowbellsTip')))}</span>`;

// The prices the search used: the snapshot's own time (result.options.pricesTimestamp, seconds) and its age at `now`
// (a clock reading of that field, as duration() is); "committed file" when the request carried no snapshot.
// Only a stale-prices warning (the caller draws it in the warning colour): a market snapshot under STALE_PRICES_SECONDS old
// when shown has no line; one of that age or older has it; the simulator's own saved snapshot always has it.
export const STALE_PRICES_SECONDS = 24 * 3600;
export function pricesLine(result, t, now = Date.now()) {
    const ts = result?.options?.pricesTimestamp;
    if (!Number.isFinite(ts)) return '';
    const elapsed = (now / 1000) - ts, committed = result.options.pricesSource === 'committed';
    if (!committed && elapsed < STALE_PRICES_SECONDS) return '';
    const when = new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    return esc(t(committed ? 'result.pricesCommitted' : 'result.pricesSnapshot', { when, elapsed: age(elapsed, t) }));
}
// Seconds as the largest whole unit (days, hours or minutes).
export function age(s, t) {
    const x = Math.max(0, Number(s));
    if (x >= 86400) return plural(t, 'age.days', Math.floor(x / 86400), { n: Math.floor(x / 86400) });
    if (x >= 3600) return plural(t, 'age.hours', Math.floor(x / 3600), { n: Math.floor(x / 3600) });
    return plural(t, 'age.minutes', Math.floor(x / 60), { n: Math.floor(x / 60) });
}

// The ops behind a button's data-whatif-apply value.
export function opsFor(result, key) {
    const [kind, n] = String(key).split(':');
    if (kind === 'steps') return [...baselineOps(result), ...stepsOps(result, Number(n))];
    if (kind === 'single') { const own = result.singles[Number(n)]?.ops; return own ? [...baselineOps(result), ...own] : []; }
    throw new Error('unknown apply key ' + key);
}

// Every hrid in a text ("/items/x +12", a trigger term's JSON) replaced by its game name through the same lookup as the
// descriptions; an hrid with no name (or of a kind no table covers) stays as it is.
const PREFIX_TABLE = Object.fromEntries(Object.entries(NAME_TABLES).map(([table, prefix]) => [prefix, table]));
const HRID = /\/[a-z_]+\/[a-z0-9_]+/g;
const hridsToNames = (text, names) => text.replace(HRID, (hrid) => {
    const cut = hrid.indexOf('/', 1) + 1;
    const table = PREFIX_TABLE[hrid.slice(0, cut)];
    return (table && names.get(table, hrid.slice(cut))) ?? hrid;
});

// A difference's field label as the warning shows it (output only; the difference keeps its raw field): a skill level
// ("magicLevel") as "<skill name> level", a slot ("feet") as its slot name, a room or a "triggers <hrid>" field with the hrid
// as a name. With no names, or no name for an id, the field stays as it is.
export function diffLabel(field, names, t) {
    if (!names) return field;
    const level = /^([a-z]+)Level$/.exec(field);
    if (level) { const skill = names.get('skillNames', level[1]); return skill === null ? field : t('diff.level', { skill }); }
    // A food, drink or ability slot ("food 1"): the game's own word for it (its item category; an ability slot: words.ability, the game's abilitySlot word) and its number.
    const slot = /^(food|drink|ability) (\d+)$/.exec(field);
    if (slot) { const w = slot[1] === 'ability' ? names.words?.ability : names.get('itemCategoryNames', slot[1]); return w ? `${w} ${slot[2]}` : field; }
    if (/^[a-z_]+$/.test(field)) return names.get('equipmentTypeNames', field) ?? field;
    // A trigger field as the result table words a trigger change's owner: "<owner name> trigger" (trigWords: the window's own word).
    if (field.startsWith('triggers ')) return hridsToNames(field.slice(9), names) + ' ' + trigWords(names).trigger;
    return hridsToNames(field, names);
}

// A difference's value as the warning shows it (output only). A trigger list (the game's terms) is worded by the one wording of a trigger
// (trigger-words.mjs listWords, as the result table words it): the page's language and the game's names, "always" for an empty list; with no
// names, the English words and the ids. Any other value: its text, every hrid in it as its name ('—' for none).
export function diffValue(d, side, names = null) {
    const v = d[side];
    if (d.field.startsWith('triggers ') && Array.isArray(v)) return names ? listWords(v.map(termOf), trigWords(names), trigNames(names)) : listWords(v.map(termOf));
    return names ? hridsToNames(fmtRaw(v), names) : fmtRaw(v);
}
// The warning: one line with the count of differences ("differs in N places"; diff.count / diff.countOne) and, at its right end, the page's
// fold toggle (foldLine), which opens the list of them, one line each, closed by default (#whatIfDiffList). `names`: see namesFrom.
export function renderDiff(diff, t, names = null) {
    if (!diff.length) return '';
    const n = diff.length;
    const rows = diff.map((d) => `<li>${esc(d.player)}, ${esc(diffLabel(d.field, names, t))}: ${esc(t('diff.page'))} ${esc(diffValue(d, 'page', names))}, ${esc(t('diff.result'))} ${esc(diffValue(d, 'result', names))}</li>`).join('');
    const line = foldLine('whatIfDiffList', esc(plural(t, 'diff.count', n, { n })), '', t('result.dominatedShow'), t('result.dominatedHide'));
    return `<div class="whatif-warn whatif-diff">${line}<ul class="mb-0 whatif-more" id="whatIfDiffList" hidden>${rows}</ul></div>`;
}
const fmtRaw = (v) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
