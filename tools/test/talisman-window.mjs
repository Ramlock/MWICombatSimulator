// Test: the Talisman planner window's logic and text without a page (src/talisman/model.mjs, view.mjs): the talismans read from the Tracker's export, the
// page or typed; the live link with the game page; the request a measurement starts with and what makes a kept one too old; a waiting roll kept or refused; and the window's text in the three languages.
// Invented players only. The window itself in the built page: talisman-window-page.mjs. Usage: node tools/test/talisman-window.mjs   Exit code 0 on pass, 1 on fail.
import { readFileSync } from 'node:fs';
import { readData } from '../talisman/rollplan/game-data.mjs';
import { guildLevels } from '../../src/guildLevels.mjs';
import { buildDtos } from '../whatif/engine.mjs';
import { HELD, T, WITH, WITHOUT, exported, items, market, rules, scenario, wearing } from './synthetic/talisman-window.mjs';
import { beltsOf } from '../talisman/values/wait.mjs';
import { beltOn, importMark, isStale, measureBody, measureKey, readStore, readTalisman, roundTime, settleRoll, settledSetup, talismansOf, typedTalisman, withBelt, writeStore } from '../../src/talisman/model.mjs';
import { FROM_GAME, LANGUAGES, TO_GAME, V, answerFor, createLive, namesFor } from '../../src/talisman/live.mjs';
import { againHtml, answerBand, beltsHtml, biggerHtml, cardsHtml, measureBand, timeText, watchHtml } from '../../src/talisman/view.mjs';

let fails = 0;
const check = (ok, name, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  ' + extra)); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const belts = beltsOf(items), sc = scenario(), [aster, briar] = sc.players, DRAGON = '/items/dragon_belt';

// ---- the talismans ----
{
    const got = talismansOf({ kept: exported(HELD.rolling), setup: briar, slots: 2, rules });
    check(got.from === 'tracker' && same(got.talismans, HELD.rolling), 'the Tracker\'s export: each talisman in its slot, the spare one left out', JSON.stringify(got));
    const one = readTalisman({ locked: '/talisman_modifiers/armor', lines: [{ hrid: '/talisman_modifiers/threat', grade: 1 }, { hrid: '/talisman_modifiers/armor', grade: 3 }], pending: [{ hrid: '/talisman_modifiers/echo', grade: 2 }, { hrid: '/talisman_modifiers/armor', grade: 3 }] }, rules);
    check(one.lock === 1 && one.pending.length === 2 && one.pending[0].id === 'echo', 'its locked line and its waiting roll are read', JSON.stringify(one));
    check(readTalisman({ lines: [{ hrid: '/talisman_modifiers/no_such_line', grade: 2 }] }, rules) === null, 'a talisman with no combat line reads as an empty slot');
    const half = talismansOf({ kept: exported([null, HELD.rolling[1]]), setup: briar, slots: 2, rules }).talismans;
    check(half[0] === null && half[1].lines.length === 2, 'an empty first slot stays empty');
    const flat = (lines) => ({ ...briar, talismans: { power: 0.15, lines } });
    const placed = talismansOf({ kept: null, setup: flat([{ modifier: 'armor', grade: 2, slot: 2 }, { modifier: 'echo', grade: 1, slot: 1 }]), slots: 2, rules });
    check(placed.from === 'page' && placed.talismans[0].lines[0].id === 'echo' && placed.talismans[1].lines[0].id === 'armor', 'no export: the page\'s own lines, by their slots');
    const loose = flat([{ modifier: 'armor', grade: 2 }, { modifier: 'echo', grade: 1 }]);
    check(talismansOf({ kept: null, setup: loose, slots: 2, rules }).talismans === null && talismansOf({ kept: null, setup: loose, slots: 1, rules }).talismans[0].lines.length === 2, 'lines with no slot: one talisman on a belt of one, not known on a belt of two');
    check(same(talismansOf({ kept: { inventory: [] }, setup: briar, slots: 2, rules }).talismans, [null, null]), 'no talisman anywhere: empty slots');
}
{
    const none = { id: '', grade: 1 }, rows = [{ id: 'echo', grade: '3' }, none, { id: 'armor', grade: 2 }, none], empty = [none, none, none, none];
    check(same(typedTalisman({ rows, lock: 2, pending: empty }), { talisman: { lines: [{ id: 'echo', grade: 3 }, { id: 'armor', grade: 2 }], lock: 1 } }), 'typed: the lines, and the locked one by its place among them');
    check(typedTalisman({ rows: empty, lock: -1, pending: empty }).talisman === null, 'typed: nothing is an empty slot');
    check(typedTalisman({ rows: [rows[0], rows[0], none, none], lock: -1, pending: empty }).error === 'repeat', 'typed: a line twice is refused');
    const roll = (...l) => typedTalisman({ rows, lock: 2, pending: [...l, none, none] });
    check(roll({ id: 'threat', grade: 1 }, { id: 'armor', grade: 2 }).talisman.pending.length === 2 && roll({ id: 'threat', grade: 1 }, { id: 'smite', grade: 2 }).error === 'shape' && typedTalisman({ rows, lock: -1, pending: [rows[0], none, none, none] }).error === 'shape', 'typed: a waiting roll has as many lines, the locked one among them');
    const held = T('armor:3 threat:1', 0, 'echo:2 armor:3');
    check(same(settleRoll(held, true), { lines: held.pending, lock: 1 }) && same(settleRoll(held, false), T('armor:3 threat:1', 0)), 'a new roll used is the talisman now, its lock with it; with the current lines kept, the roll is gone');
}

// ---- the live link with the game page (src/talisman/live.mjs; the Tracker's end: userscript/test/talisman-link.test.cjs) ----
{
    const target = new EventTarget(), sent = [], heard = [], left = [], live = createLive({ target, heard: (m) => heard.push(m), left: (m) => left.push(m.id), now: () => 5 });
    target.addEventListener(TO_GAME, (e) => sent.push(JSON.parse(e.detail)));
    const tell = (m) => target.dispatchEvent(new CustomEvent(FROM_GAME, { detail: typeof m === 'string' ? m : JSON.stringify(m) })), state = { v: V, id: '7', name: WITH, sig: 'a', belt: DRAGON, talismans: [] };
    tell('no json'); tell({ ...state, v: V + 1 }); tell({ ...state, id: 7 }); tell({ ...state, talismans: null }); tell(state); tell({ v: V, id: '7', name: WITH, bye: true });
    check(heard.length === 1 && heard[0].sig === 'a' && same(left, ['7']), 'the game page is heard, what is no message of this version is not', JSON.stringify([heard, left]));
    live.say('7', 'a', { state: 'working' }); live.say('7', 'a', { state: 'working' }); live.say('7', 'a', { state: 'answer' }); tell(state); live.say('7', 'a', { state: 'answer' });
    check(same(sent.map((m) => [m.id, m.sig, m.state, m.n]), [['7', 'a', 'working', 1], ['7', 'a', 'answer', 2], ['7', 'a', 'answer', 3]]), 'the same answer goes out once, and again when the game page asks again', JSON.stringify(sent));
    const cell = (slot, more) => ({ slot, talisman: HELD.rolling[slot], now: { profit: 10 }, action: 'focus', item: { item: '/items/focus_orb', count: 1 }, price: 8, focus: ['echo'], cost: 90, profit: 70, profitMargin: 5, ...more }), x = { limit: 180, gain: 'own' }, earns = { profit: 20, margin: 2 };
    const keep = answerFor({ kind: 'keep', keep: true, slot: 1, earns, slots: [cell(0), cell(1, { roll: { keep: true, by: 1e6 } })] }, x), step = answerFor({ kind: 'step', step: { action: 'bind', slot: 0 }, earns, slots: [cell(0, { action: 'bind', bind: 1, focus: undefined })] }, x);
    check(keep.useNew === true && keep.by === 1e6 && keep.slot === 1 && same(keep.step, { action: 'focus', item: '/items/focus_orb', count: 1, price: 8, focus: ['echo'] }), 'a waiting roll: which button, what the new lines are worth more, and the step after it', JSON.stringify(keep));
    check(same([step.cost, step.profit, step.margin, step.now, step.earns, step.step.lock], [90, 70, 5, 10, 20, { id: 'armor', grade: 2 }]), 'a step: its figures and the line to lock', JSON.stringify(step));
    check(same(answerFor({ kind: 'step', step: { action: 'belt', item: DRAGON, count: 1, price: 3 }, plan: { cost: 9, profit: 4, profitMargin: 1 } }, x), { state: 'answer', kind: 'step', ...x, step: { action: 'belt', item: DRAGON, count: 1, price: 3 }, cost: 9, profit: 4, margin: 1 }) && same(answerFor({ kind: 'wait' }, x), { state: 'answer', kind: 'wait', ...x }), 'a belt to buy, and nothing to buy');
}

{
    const say = { item: (hrid, lng) => lng + ' ' + hrid, line: (id, lng) => lng + ' ' + id }, { names } = namesFor({ step: { item: '/items/focus_orb', focus: ['echo'], lock: { id: 'smite', grade: 2 } } }, say);
    check(same(Object.keys(names), LANGUAGES) && LANGUAGES.every((l) => same(names[l], { '/items/focus_orb': l + ' /items/focus_orb', echo: l + ' echo', smite: l + ' smite' })) && same(namesFor({ kind: 'wait' }, say), {}), 'an answer brings the names of its item and its lines in every language');
}

// ---- the measurement ----
{
    const options = { zone: '/actions/combat/fly', tier: 0, marketplace: market(1) }, request = { setups: sc.players, options };
    const body = measureBody({ request, player: WITH, belt: DRAGON, belts, talismans: HELD.rolling, limit: 180, gain: 'own' });
    check(body.player === WITH && body.decision.limit === 180 && body.decision.market === options.marketplace && same(body.decision.talismans, HELD.rolling), 'the request says the limit, whose gain, the prices and the talismans');
    check(!('talismans' in measureBody({ request, player: WITH, belt: DRAGON, belts, talismans: HELD.keep, limit: 180, gain: 'own' }).decision), 'with a roll that waits the talismans stay out, so the measurement runs in full');
    const typed = measureBody({ request, player: WITHOUT, belt: DRAGON, belts, talismans: [null, null], limit: 180, gain: 'own' }).request.setups;
    check(beltOn(typed[0], belts) === DRAGON && typed[1] === briar && beltOn(aster, belts) === null, 'a belt the player typed is on the setup sent, nobody else\'s setup changes');
    const key = (setups, more = {}) => measureKey({ setups, options: { ...options, ...more } }, WITHOUT, belts), now = key(sc.players);
    const rolled = [{ ...withBelt(aster, DRAGON, belts), talismans: { power: 0.15, lines: [{ modifier: 'armor', grade: 2 }] } }, briar, sc.players[2]];
    check(key(rolled) === now && key(sc.players, { marketplace: market(2) }) === now, 'a new belt, a new roll or new prices: the same measurement');
    check(key([aster, { ...briar, player: { ...briar.player, attackLevel: 99 } }, sc.players[2]]) !== now && key(sc.players, { tier: 1 }) !== now, 'another party or place: another one');
    const shrines = readData('guildBuffDetailMap.json'), told = { items, abilities: readData('abilityDetailMap.json'), guildLevels: (s) => guildLevels(s, (hrid) => !!shrines[hrid]) }, food = readData('itemDetailMap.json')['/items/blueberry_donut'].consumableDetail.defaultCombatTriggers;
    const shown = { ...aster, zone: '/actions/combat/other', simulationTime: '100', labyrinth: {}, player: { ...Object.fromEntries(Object.entries(aster.player).reverse()), equipment: aster.player.equipment.slice().reverse() }, abilities: [{ abilityHrid: '', level: '1' }, ...aster.abilities.map((a) => ({ ...a, level: String(a.level) })), ...Array.from({ length: 4 - aster.abilities.length }, () => ({ abilityHrid: '', level: '1' }))],
        triggerMap: { '/items/blueberry_donut': structuredClone(food) }, houseRooms: { '/house_rooms/dojo': 0 }, guildBuffs: {} };
    const settled = (s) => settledSetup(s, told), other = (change) => JSON.stringify(settled({ ...aster, ...change })) !== JSON.stringify(settled(aster));
    check(JSON.stringify(settled(shown)) === JSON.stringify(settled(aster)) && JSON.stringify(settled(settled(aster))) === JSON.stringify(settled(aster)), 'a setup the page wrote anew when its tab was shown is the same party', JSON.stringify([settled(aster), settled(shown)]));
    // A room or guild buff at 0 and an achievement not reached add nothing (Player.createFromDTO), and the order of the three says nothing; an expectedStrength of null reads as none (trigger.js).
    const party = (setups) => JSON.parse(JSON.stringify(buildDtos(setups), (k, v) => (k === 'expectedStrength' && v === null ? undefined : v))).map((d) => ({ ...d, ...Object.fromEntries(['houseRooms', 'guildBuffs', 'achievements'].map((k) => [k, Object.entries(d[k]).filter(([, v]) => v).sort()])) }));
    check(same(party(sc.players.map(settled)), party(sc.players)), 'and the simulation gets the very same players from it');
    check(other({ houseRooms: { '/house_rooms/dojo': 1 } }) && other({ triggerMap: { '/items/blueberry_donut': [] } }) && other({ abilities: [{ ...aster.abilities[0], level: 11 }] }) && other({ guildCombatBuffLevels: { force: 3 } }) && other({ player: { ...aster.player, equipment: aster.player.equipment.slice(1) } }), 'a room, a trigger, an ability level, a guild buff or a piece of gear more or less is another one');
    check(isStale({ values: {}, key: now, sim: 'a' }, now, 'b') && isStale({ values: {}, key: 'x', sim: 'a' }, now, 'a') && !isStale({ values: {}, key: now, sim: 'a' }, now, 'a') && !isStale({}, now, 'a'), 'kept values are old after a change of the party or of the simulation');
    const marks = [importMark(exported(HELD.rolling), briar, belts), importMark(exported(HELD.done), briar, belts), importMark(exported(HELD.rolling), wearing(briar, null), belts)];
    check(new Set(marks).size === 3 && importMark(exported(HELD.rolling, 1), briar, belts) === marks[0], 'typed talismans last until an import brings others, not only another sum of Coin');
}
{
    const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
    check(writeStore(storage, 'a', { x: 1 }) && readStore(storage, 'a').x === 1 && same(readStore(null, 'a'), {}) && writeStore(null, 'a', {}) === false, 'what is kept is read back; blocked storage keeps nothing and breaks nothing');
    check(same([30, 61, 560, 601, 5700].map((s) => Object.values(roundTime(s)).join(':')), ['0:1', '0:2', '0:10', '0:15', '1:35']), 'a time to come is rounded up', JSON.stringify([30, 61, 560, 601, 5700].map(roundTime)));
}

// ---- the text ----
const card = (slot, talisman, more) => ({ slot, talisman, now: { profit: 0, margin: 0 }, price: 0, item: null, cost: 0, profit: 0, profitMargin: 0, after: [], wanted: ['magic_damage', 'echo'], ...more });
const REROLL = card(0, HELD.rolling[0], { now: { profit: 3.5e5, margin: 3.3e4 }, action: 'reshaping', price: 1.6e6, item: { item: '/items/reshaping_orb', count: 1 }, cost: 4.5e7, profit: 6.7e5, profitMargin: 2.3e4, after: [
    { chance: 0.88, keep: false, then: ['reshaping'], what: { kind: 'nothing better' } }, { chance: 0.083, keep: true, then: ['focus'], what: { kind: 'high grade, unwanted' } }, { chance: 0.034, keep: true, then: ['stop'], what: { kind: 'wanted lines' } }, { chance: 0.004, keep: true, then: ['exchange', 'bind'], what: { kind: 'x', uniques: ['echo', 'smite'] } }] });
const ADD = card(1, HELD.rolling[1], { action: 'upgrade', price: 5.8e6, item: { item: '/items/advanced_talisman_core', count: 1 }, cost: 3.7e7, profit: 4.9e5, after: [{ chance: 0.85, keep: true, then: ['reshaping'], what: { kind: 'new line', grades: [1, 2] } }, { chance: 0.15, keep: true, then: ['stop'], what: { kind: 'new line', grades: [3], wanted: true } }] });
for (const lang of ['en', 'pt', 'zh']) {
    const strings = JSON.parse(readFileSync(new URL(`../../locales/${lang}/common.json`, import.meta.url), 'utf8')).talismanPlanner, missing = [];
    const t = (key, params = {}) => { const v = key.split('.').reduce((o, k) => o?.[k], strings); if (typeof v !== 'string') { missing.push(key); return key; } return v.replace(/\{\{(\w+)\}\}/g, (_, p) => { if (params[p] === undefined) missing.push(`${key} {{${p}}}`); return params[p]; }); };
    const x = { t, item: (h) => h.split('/').pop(), line: (id) => id, limit: 180, gain: 'own', savings: 4e7, coinPerDay: 1.2e6, rules, slots: 2 }, plain = (h) => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), out = {};
    const WAIT = { rows: [{ item: '/items/talisman_belt', slots: 1, days: 1044, margin: 207, cost: 5.19e8, profit: 5e5, profitMargin: 1e5 }, { item: '/items/orions_belt_refined', slots: 3, days: null }], of: 2 };
    out.wait = plain(answerBand({ kind: 'wait' }, x, WAIT)); out.never = plain(answerBand({ kind: 'wait' }, x, { rows: [WAIT.rows[1]], of: 1 })); out.soon = plain(answerBand({ kind: 'wait' }, x, { rows: [], of: 2 }));
    out.belts = plain(beltsHtml(WAIT, x)); out.beltsParty = plain(beltsHtml(WAIT, { ...x, gain: 'party' }));
    out.watch = plain(watchHtml({ days: [180, 365], relative: [0.198, 0.2], free: 594, rows: [{ item: '/items/talisman_belt', today: 1.35e8, start: [2.1e7, 4.3e7] }] }, '', x));
    out.buy = plain(answerBand({ kind: 'step', step: { action: 'belt', item: '/items/talisman_belt', price: 8e6 }, plan: { cost: 5e7, profit: 5e5, profitMargin: 2e4 } }, x)); out.buyParty = plain(answerBand({ kind: 'step', step: { action: 'belt', item: '/items/talisman_belt', price: 8e7 }, plan: { cost: 5e7, profit: 5e5, profitMargin: 2e4 } }, { ...x, gain: 'party' }));
    out.buyBigger = plain(answerBand({ kind: 'step', step: { action: 'belt', item: '/items/orions_belt', price: 8e7 }, slots: [] }, { ...x, coinPerDay: 0 })); out.unpriced = plain(answerBand({ kind: 'step', step: { action: 'belt', item: '/items/orions_belt', price: 8e7 }, slots: [] }, { ...x, savings: undefined }));
    const rolling = { kind: 'step', step: { action: 'reshaping', item: '/items/reshaping_orb', count: 1, price: 1.6e6, slot: 0 }, slots: [REROLL, ADD] };
    out.step = plain(answerBand(rolling, x)); out.stepLinked = plain(answerBand(rolling, { ...x, linked: true })); out.cards = plain(cardsHtml({ answer: rolling, talismans: HELD.rolling, slots: 2 }, x));
    for (const action of ['create', 'upgrade', 'unlock', 'bind']) out[action] = plain(answerBand({ kind: 'step', step: { action, price: 0, slot: 0, ...(action === 'unlock' ? {} : { item: '/items/basic_talisman_core', count: 2 }) }, slots: [card(0, HELD.rolling[0], { action, bind: 0, focus: ['magic_damage'] })] }, x));
    out.upgradeLinked = plain(answerBand({ kind: 'step', step: { action: 'upgrade', price: 0, slot: 0, item: '/items/basic_talisman_core', count: 2 }, slots: [card(0, HELD.rolling[0], { action: 'upgrade' })] }, { ...x, linked: true }));
    const roll = (keep) => ({ kind: 'keep', keep, slot: 0, slots: [{ ...REROLL, roll: { keep, lines: HELD.keep[0].pending } }, ADD] });
    out.keep = plain(answerBand(roll(true), x)); out.refuse = plain(answerBand(roll(false), x)); out.keepCards = plain(cardsHtml({ answer: roll(true), talismans: HELD.keep, slots: 2 }, x)); out.keepLinked = plain(cardsHtml({ answer: roll(true), talismans: HELD.keep, slots: 2 }, { ...x, linked: true }));
    const DONE = { kind: 'done', earns: { profit: 1.35e6, margin: 6e4 }, slots: [card(0, HELD.done[0], { action: 'stop' }), card(1, null, { action: 'leave empty' })] };
    out.done = plain(answerBand(DONE, x)); out.doneParty = plain(answerBand(DONE, { ...x, gain: 'party' })); out.doneCards = plain(cardsHtml({ answer: DONE, talismans: [HELD.done[0], null], slots: 2 }, x)); out.noTalisman = plain(answerBand({ ...DONE, kind: 'wait' }, x));
    const why = [{ kind: 'line', slot: 1, line: 3 }, { kind: 'orb', slot: 0 }, { kind: 'belt', slots: 3 }, { kind: 'talisman', slot: 1 }, { kind: 'belt', slots: 2 }], rows = why.map((w, i) => ({ item: '/items/x' + i, count: 1, today: 1e7, start: 5e6, why: w }));
    out.again = plain(againHtml([...rows, { ...rows[0], item: '/items/far', start: 1e5 }], x));
    out.lines = plain(againHtml([2, 4].map((line) => ({ ...rows[0], why: { ...why[0], line } })), x)); out.bigger = plain(biggerHtml({ item: '/items/orions_belt', price: 9.6e7 }, x));
    const draft = { slot: 0, rows: [{ id: 'echo', grade: 2 }, { id: '', grade: 1 }], lock: 0, pending: [{ id: '', grade: 1 }] };
    out.editor = plain(cardsHtml({ talismans: null, slots: 2, draft }, x)); for (const error of ['repeat', 'shape']) out[error] = plain(cardsHtml({ talismans: null, slots: 2, draft: { ...draft, error } }, x));
    const m = { seconds: 5700, belt: false, runner: null, error: 'x' }, progress = { round: 2, rounds: 5, runsDone: 30, runsLeft: 70, secondsLeft: 600 };
    for (const state of ['none', 'starting', 'stopping', 'stopped', 'failed', 'more']) out['m-' + state] = plain(measureBand({ ...m, state }, x));
    out['m-belt'] = plain(measureBand({ ...m, state: 'none', belt: true }, x)); out['m-running'] = plain(measureBand({ ...m, state: 'running', progress }, x)); for (const s of [60, 3600, 5700]) out['t' + s] = timeText(s, t);
    check(!missing.length, `${lang}: every text of the window is there, with its figures`, [...new Set(missing)].join(', '));
    const bad = Object.entries(out).filter(([, v]) => !v || /undefined|NaN|null|\{\{|\[object/.test(v));
    check(!bad.length, `${lang}: no hole in any text`, JSON.stringify(bad));
    check(!/import|export/i.test(out.step + out.upgrade + out.create) && !/importe|\u5bfc\u5165/.test(out.step + out.upgrade + out.create), `${lang}: no step asks for an export or an import`, out.step);
    // The two buttons of a waiting roll are called what the game calls them (its own texts, js/i18n.js): "keep" alone means the new roll to one player and the old lines to the next.
    const game = [...readFileSync(new URL('../../js/i18n.js', import.meta.url), 'utf8').matchAll(/"?keepCurrent"?: ("[^"]*"),\s*"?useNewRoll"?: ("[^"]*")/g)].map((m) => [JSON.parse(m[1]), JSON.parse(m[2])]);
    check(game.some(([keep, use]) => strings.keep.keepCurrent === keep && strings.keep.useNew === use && strings.do.keepCurrent.startsWith(keep) && strings.do.useNew.startsWith(use) && strings.do.useNewStop.startsWith(use)), `${lang}: a waiting roll is named by the game's own buttons`, JSON.stringify([game, strings.keep]));
    if (lang === 'en') {
        const has = (key, ...words) => check(words.every((w) => out[key].includes(w)), `${key}: ${words.join(' | ')}`, out[key]);
        has('wait', 'Wait', 'pays back in 1,044 ± 207 days', 'Your limit is 180'); has('never', 'No plan pays back within ten years'); has('belts', 'If you bought today anyway', 'over ten years', '— —');
        has('watch', 'Start at ( 180 days)', 'margin of about 20%', 'even free, the plan needs 594 days'); has('buyParty', 'your savings and Coin per day cover it in 34 days', 'earns the party'); has('buyBigger', 'your savings do not cover it'); has('unpriced', 'It costs 80');
        has('step', 'reshaping_orb Use it on talisman 1', 'your savings cover it', 'the table on the card below says what to do', 'only once you use a new roll'); has('stepLinked', 'comes here by itself'); check(!out.stepLinked.includes('ype'), 'linked: nothing to type', out.stepLinked); has('upgrade', 'type what changed'); has('upgradeLinked', 'the next step then comes here by itself'); has('cards', 'Do this first', 'After talisman 1', 'Keep Current, then another reshaping_orb', 'Use New Roll, and stop', 'echo or smite', 'under 1%', 'Add a line', 'The new line at G1 or G2');
        has('keep', 'Use New Roll', 'worth more than what is on it now'); has('refuse', 'Keep Current', 'worth no more'); has('keepCards', 'Waiting roll:', 'magic_damage G5', 'I used the new roll', 'I kept the current lines'); check(!out.keepLinked.includes('I used') && out.keepLinked.includes('Waiting roll:'), 'linked: no button to say what was done in the game'); has('done', 'Done', 'No roll and no bigger belt', 'earn you'); has('doneCards', 'Done', 'Leave empty', 'Empty slot');
        has('again', 'a third line on talisman 2', 'another roll of talisman 1', 'a third slot', 'more Talisman Power'); check(!out.again.includes('far'), 'a price that would have to fall to next to nothing is not named'); has('unlock', 'It is free', 'Lock magic_damage G3');
        has('m-none', 'It can take up to 1 h 35 min on this PC', 'Start'); has('m-belt', 'You wear a belt, so it stops early less often: it can take up to 1 h 35 min'); has('m-running', 'Round 2 of 5', '30 of 100 runs', 'at most 10 min left', 'Stop'); has('m-stopped', 'are kept', 'Go on');
    }
}
check(!cardsHtml({ talismans: HELD.rolling, slots: 2 }, { t: (k) => k, item: String, line: () => '<img src=x>', rules }).includes('<img'), 'a name is written as text, never as HTML');
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
