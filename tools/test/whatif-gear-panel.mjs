// Test: the block of a run in level 95 gear (src/whatif/gearPanel.mjs) as HTML, in Node: what everyone would wear before the start, the run's rows and
// chips, what was found for each player, the request it posts, and every string in the three languages. Invented players only. Seconds, no simulation.
// The window itself, in a browser: whatif-gear-page.mjs.
// Usage: node tools/test/run-tests.mjs whatif-gear-panel.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as P from '../../src/whatif/gearPanel.mjs';
import { newGearRecord, nextGearStep, foldGearStep, foundIn, FREE_LEVERS } from '../whatif/gearrun.mjs';
import { gameMapFor } from '../whatif/gameData.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' ' + extra)); };
const items = gameMapFor('itemDetailMap', 'live');
const locale = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));
const missing = new Set();
// The window's t(): a dotted key of whatIf, its {{params}} filled in. A key that is not there is noted.
const tr = (lang) => (key, params = {}) => {
    const s = key.split('.').reduce((o, k) => o?.[k], locale[lang]);
    if (typeof s !== 'string') { missing.add(lang + ':' + key); return key; }
    return s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in params ? String(params[k]) : m));
};
const names = { get: (table, id) => (table === 'itemNames' ? items['/items/' + id]?.name ?? null : table === 'skillNames' ? id[0].toUpperCase() + id.slice(1) : null) };
const zoneName = () => 'Smelly Planet';
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const rowOf = (html, attr) => text(html.match(new RegExp(`<tr[^>]*${attr}[^>]*>(.*?)</tr>`, 's'))?.[1] ?? '');

const player = (name, weapon, more = [], levels = {}, talismans) => ({
    name, ...(talismans ? { talismans } : {}),
    player: {
        attackLevel: 120, meleeLevel: 120, defenseLevel: 120, rangedLevel: 120, magicLevel: 120, staminaLevel: 100, intelligenceLevel: 100, ...levels,
        equipment: [...(weapon ? [{ itemLocationHrid: '/item_locations/' + items[weapon].equipmentDetail.type.split('/').pop(), itemHrid: weapon, enhancementLevel: 12 }] : []), ...more.map(([slot, item, plus = 0]) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: item, enhancementLevel: plus }))],
    },
    food: { '/action_types/combat': [{ itemHrid: '/items/donut' }, null] }, drinks: { '/action_types/combat': [{ itemHrid: '/items/lucky_coffee' }] },
});
const ayla = player('Ayla', '/items/cheese_sword', [['pouch', '/items/giant_pouch', 3]], { defenseLevel: 88 });
const bram = player('Bram', '/items/cheese_bulwark', [['belt', '/items/talisman_belt', 2]], {}, { power: 0, lines: [{ modifier: 'x', grade: 1, slot: 1 }, { modifier: 'y', grade: 1, slot: 1 }, { modifier: 'x', grade: 1, slot: 2 }] });
const t = tr('en');

// ---- Before the start ----
{
    const html = P.renderGearSetup(P.gearPlayers([ayla, bram], items), P.gearLevers(true), t, names);
    check(rowOf(html, 'data-gear-slot="weapon"') === 'Weapon Regal Sword Griffin Bulwark', 'setup: the weapon each would hold', rowOf(html, 'data-gear-slot="weapon"'));
    check(rowOf(html, 'data-gear-slot="off_hand"').endsWith("Knight's Aegis two-handed weapon"), 'setup: a two-handed weapon leaves the off-hand out, and says so', rowOf(html, 'data-gear-slot="off_hand"'));
    check(rowOf(html, 'data-gear-slot="back"').split('level 80').length === 3, 'setup: a piece below level 95 is marked with its level', rowOf(html, 'data-gear-slot="back"'));
    check(rowOf(html, 'data-gear-slot="pouch"') === 'pouch Giant Pouch +3 (as worn) none', 'setup: what stays as worn says so', rowOf(html, 'data-gear-slot="pouch"'));
    check(rowOf(html, 'data-gear-slot="belt"') === 'Belt and talismans none Talisman Belt +2, 2 talismans (as worn)', 'setup: belt and talismans only on the player who wears them', rowOf(html, 'data-gear-slot="belt"'));
    check(rowOf(html, 'data-gear-slot="raised"') === 'Levels raised Defense 88 → 95 none', 'setup: the levels raised', rowOf(html, 'data-gear-slot="raised"'));
    check(!html.includes('data-gear-slot="charm"') && !html.includes('data-gear-slot="trinket"'), 'setup: no row for a slot nobody uses');
    check(/Two setups gear \+5, gear \+8/.test(text(html)) && /Buys nothing/.test(text(html)) && /at most 3 times/.test(text(html)) && /Searches Foods, Drinks, Abilities, Ability order, Triggers/.test(text(html)), 'setup: the chips say what the run does', text(html).slice(0, 200));
    check(P.gearLevers(false).join() === FREE_LEVERS.filter((l) => l !== 'abilities').join(), 'setup: no abilities when no searched player has a list of learned ones');
    const bare = P.gearPlayers([player('Cora', null), ayla], items);
    check(P.withoutWeapon(bare).join() === 'Cora' && rowOf(P.renderGearSetup(bare, P.gearLevers(true), t, names), 'data-gear-slot="weapon"') === 'Weapon no weapon Regal Sword', 'setup: a player with no weapon is named, not guessed for');
}

// ---- The request ----
{
    const req = { setups: [ayla], players: ['Ayla'], goal: 'profit', budgets: { Ayla: 5 }, maxPayback: 30, shrineCap: { force: 3 }, levers: ['equip', 'houses'], options: { zone: 'z', tier: 1 }, export: { Ayla: {} } };
    const b = P.gearBody(req, ['foods', 'drinks']);
    check(b.levers.join() === 'foods,drinks' && b.request.levers.join() === 'foods,drinks' && !('budgets' in b.request) && !('maxPayback' in b.request) && !('shrineCap' in b.request) && b.request.setups === req.setups && b.request.export === req.export, 'request: the window\'s own, without the settings a run that buys nothing does not read', JSON.stringify(Object.keys(b.request)));
}

// ---- The run ----
const food = (player, item, index = 0) => ({ op: 'food', player, index, item }), drink = (player, item, index = 0) => ({ op: 'drink', player, index, item });
const trig = (player, hrid) => ({ op: 'trigger', player, hrid, triggers: [] });
const rec0 = () => ({ ...newGearRecord({ id: 'g', goal: 'profit', setups: [ayla, bram], searched: ['Ayla', 'Bram'], items, zone: 'z', tier: 3 }), state: 'running', step: null });
// Runs the record through `outs` (what each search finds), stopping before the step for which `at` says so.
const drive = (outs, at = () => false) => {
    let r = rec0();
    for (let n = 0; ;) {
        const s = nextGearStep(r);
        if (s.kind === 'done') return { ...r, state: 'done' };
        if (at(s)) return { ...r, step: s };
        r = { ...r, ...foldGearStep(r, s, s.kind === 'search' ? { id: 's' + n, ...(outs[n++] ?? { ops: [], gain: 0 }) } : { value: 2310000, lo: 2250000, hi: 2370000, deathsPerPlayerHour: 0.02 }) };
    }
};
const draw = (rec, busy) => P.renderGearRun({ ...rec, live: null }, t, names, zoneName, busy);
{
    const same = { ops: [food('Ayla', '/items/spaceberry_cake'), trig('Ayla', '/abilities/a'), trig('Ayla', '/abilities/a')], gain: 10 };
    const rec = drive([same, { ops: [], gain: 0 }, { ops: [...same.ops, drink('Bram', '/items/critical_coffee', 1)], gain: 10 }, { ops: [trig('Bram', '/abilities/b')], gain: -3 }]);
    const html = draw(rec);
    check(html.indexOf('data-gear-row="+8"') < html.indexOf('data-gear-row="+5"') && rowOf(html, 'data-gear-row="\\+8"').startsWith('Level 95, +8 done'), 'run: the highest enhancement first', rowOf(html, 'data-gear-row="\\+8"'));
    check(/✓ Run 1: 3 changes ✓ Run 2: no change/.test(rowOf(html, 'data-gear-row="\\+5"')) && /✓ Run 1: 4 changes ✓ Run 2: no change/.test(rowOf(html, 'data-gear-row="\\+8"')), 'run: a chip per run says what it changed', rowOf(html, 'data-gear-row="\\+5"'));
    check(html.split(t('gear.notKept')).length === 2, 'run: a run whose changes showed no gain says why they were not kept');
    check(!html.includes(t('gear.stillChanging')) && /Place Smelly Planet T3/.test(text(html)), 'run: its place, and no mark when the last run changed nothing');
    check(rowOf(html, 'data-gear-found="Ayla"') === 'Ayla +5 and +8 Spaceberry Cake Lucky Coffee Triggers: 1', 'found: one line when both enhancements end the same', rowOf(html, 'data-gear-found="Ayla"'));
    const lines = [...html.matchAll(/<tr data-gear-found="Bram">(.*?)<\/tr>/gs)].map((m) => text(m[1]));
    check(lines.length === 2 && lines[0] === 'Bram +5 Donut Lucky Coffee —' && lines[1] === 'Bram +8 Donut Lucky Coffee, Critical Coffee —', 'found: one line per enhancement when they differ', JSON.stringify(lines));
    check(foundIn(rec, rec.rows['+5'], 'Bram').foods.join() === '/items/donut', 'found: with no change, what the player eats now');
    check(P.gearOpenId(rec, '+5') === 's0' && P.gearApply(rec, '+8').plus === 8 && P.gearApply(rec, '+8').ops.some((o) => o.op === 'equip') && P.gearApply(rec, '+8').ops.some((o) => o.op === 'food'), 'Open: the search the total is measured on; Apply: the gear and what was found');
    check(!/data-gear-apply="[^"]*" disabled/.test(html) && /data-gear-apply="[^"]*" disabled/.test(draw(rec, true)), 'Apply is off while a press is pending');
    const four = drive([1, 2, 3, 4, 5, 6].map((n) => ({ ops: [trig('Ayla', '/abilities/x' + n)], gain: 5 })));
    check(draw(four).split(t('gear.stillChanging')).length >= 3, 'run: three runs that all changed something are marked as still changing');
}
{
    const going = drive([{ ops: [food('Ayla', '/items/spaceberry_cake')], gain: 10 }], (s) => s.kind === 'search' && s.run === 2), html = draw(going);
    check(/searching ✓ Run 1: 1 change ▶ Run 2/.test(rowOf(html, 'data-gear-row="\\+5"')) && /waiting/.test(rowOf(html, 'data-gear-row="\\+8"')), 'run: the run going now, and the setup that waits', rowOf(html, 'data-gear-row="\\+5"'));
    check(P.gearApply(going, '+5') === null && P.gearOpenId(going, '+8') === null && /data-gear-open="\+8" disabled/.test(html), 'run: no Apply before the total, no Open before a run');
    const fresh = draw(rec0());
    check(!fresh.includes('whatif-gear-found') && P.renderGearRun(null, t, names, zoneName) === '', 'run: nothing found, no table of findings; no run, no block');
    check(/measuring/.test(rowOf(draw(drive([], (s) => s.kind === 'close')), 'data-gear-row="\\+5"')), 'run: the closing look reads measuring');
    check(text(draw({ ...going, state: 'error', step: null, error: 'it <broke>' })).includes('it &lt;broke&gt;'), 'run: an error is shown, escaped');
}

// ---- Every language ----
for (const lang of ['en', 'pt', 'zh']) {
    const tl = tr(lang), full = drive([{ ops: [food('Ayla', '/items/spaceberry_cake'), { op: 'abilityOrder', player: 'Ayla', order: [0] }, { op: 'ability', player: 'Ayla', index: 1, ability: '/abilities/a' }, trig('Ayla', '/abilities/a')], gain: 1 }]);
    const html = P.gearFold(tl) + P.renderGearSetup(P.gearPlayers([ayla, bram, player('Cora', null)], items), P.gearLevers(true), tl, names) + P.renderGearRun({ ...full, live: null }, tl, names, zoneName) + P.gearEntry({ updated: '2026-12-26T20:10:00Z', goal: 'exp', zone: 'z', tier: 3, state: 'done' }, tl, zoneName);
    check(!/\{\{|undefined|NaN/.test(html), `${lang}: every string is filled in`, html.match(/.{30}(\{\{|undefined|NaN).{30}/)?.[0]);
}
const keys = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, at + k + '.') : [at + k])).sort().join();
check(keys(locale.en.gear) === keys(locale.pt.gear) && keys(locale.en.gear) === keys(locale.zh.gear), 'the three languages have the same strings');
check(!missing.size, 'no string is missing', [...missing].join());
process.exit(fails ? 1 : 0);
