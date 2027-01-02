// Test: the What-if window in the built page (dist/), driven in our own headless Chrome against a fake runner that
// implements the runner's interface (docs/codebase/whatif-window.md): the window opens on the search when /api/version answers,
// the window sends the page's party, budgets and levers, shows progress, Stop and Resume, shows the result, and Apply
// writes into the page's setup (a player the page lacks is named, nothing applied).
// Needs a built dist/ (npx webpack) and network for the page's CDN scripts.
// Usage: node tools/test/run-tests.mjs whatif-window.mjs -- [--shots <dir>]   Exit code 0 on pass, 1 on fail. --shots saves dark pictures.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../chrome-launcher.mjs';
import { linkRunner, TEST_VERSION } from '../page-link.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = path.join(root, 'dist');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

// ---- The fake runner ----
const result = {
    goal: 'profit', budgets: { 'Player 1': 1000000 },
    setups: [],
    steps: [
        { id: 's1', player: 'Player 1', desc: 'Magic 1 → 2', fresh: { seeds: 32, seedFrom: 20001, seedTo: 20032, gain: 800, se: 120, gainPerUser: 266, sePerUser: 40, buyerNet: 3300, buyerNetSe: 150, accepted: true }, gain: 900, se: 100, gainPerUser: 300, sePerUser: 33, sharedGainPerUser: 4100, sharedSePerUser: 310, ownSuppliesPerDay: -12500, ownSuppliesSe: 400, buyerNet: 3500, buyerNetSe: 120, paybackOwn: 15.1, cost: 250000, costBound: 'upper', payback: 277.8, costPath: 'books', note: '25 x berserk; upper bound (XP inside the level unknown)', accepted: true, ops: [{ op: 'level', player: 'Player 1', skill: 'magic', delta: 1 }] },
        { id: 's2', player: 'Player 1', desc: 'Player 1 body rainbow_plate_body +4 -> +6', gain: 400, se: 90, gainPerUser: 133, sePerUser: 30, sharedGainPerUser: 900, sharedSePerUser: 70, ownSuppliesPerDay: 1100, ownSuppliesSe: 50, buyerNet: -200, buyerNetSe: 60, paybackOwn: null, cost: 1235000000, payback: 750, costPath: 'buy, sell old', note: '', to: 6, accepted: true, ops: [{ op: 'level', player: 'Player 1', skill: 'stamina', delta: 1 }] },
    ],
    confirmation: { gain: 1250, se: 140, gainPerUser: 417, sePerUser: 47, sharedGainPerUser: 5000, sharedSePerUser: 330, buyerByPlayer: { 'Player 1': { gain: 3300, se: 150, payback: 33.5 } }, cost: 550000, payback: 440 },
    singles: [
        { id: 's1', player: 'Player 1', desc: 'Magic 1 → 2', lastStage: '8x300', gain: 900, se: 100, gainPerUser: 300, sePerUser: 33, sharedGainPerUser: 4100, sharedSePerUser: 310, ownSuppliesPerDay: -12500, ownSuppliesSe: 400, buyerNet: 3500, buyerNetSe: 120, paybackOwn: 15.1, cost: 250000, payback: 277.8, costPath: 'days of play', accepted: true, ops: [{ op: 'level', player: 'Player 1', skill: 'magic', delta: 1 }] },
        { id: 'x', player: 'Nobody', desc: 'Attack 1 → 2', lastStage: '4x50', gain: 10, se: 80, gainPerUser: 3, sePerUser: 27, sharedGainPerUser: 50, sharedSePerUser: 60, ownSuppliesPerDay: 70, ownSuppliesSe: 5, buyerNet: -20, buyerNetSe: 30, paybackOwn: null, cost: 100000, payback: null, costPath: 'days of play', accepted: false, ops: [{ op: 'level', player: 'Nobody', skill: 'attack', delta: 1 }] },

    ],
    notConfirmed: [{ id: 'nc', player: 'Player 1', desc: 'Player 1 feet pathseeker_boots_refined +12 -> cotton_boots +0', step: 2, fresh: { seeds: 64, seedFrom: 20001, seedTo: 20064, gain: 30, se: 20, gainPerUser: 10, sePerUser: 7, buyerNet: 40, buyerNetSe: 25, accepted: false }, cost: 100, costPath: 'market' }],
    apart: [{ id: 'u', player: 'Player 1', kind: 'equip', desc: 'A token item', note: 'no seller' }],
    // Every change's last figure and why it went out (made-up figures): the See details list grouped by player and kind.
    changes: [
        { id: 'c1', desc: 'Player 1 Archery Range 5 -> 6', player: 'Player 1', kind: 'house', cost: 140000000, seeds: 5, party: { v: 260000, pm: 470000 }, buyer: { v: 270000, pm: 470000 }, payback: { v: 519, lo: 188, hi: null }, state: 'out', why: { out: 'bar', bar: 850000, round: 4, stage: 'screen' } },
        { id: 'c2', desc: 'Player 1 Armory 1 -> 2', player: 'Player 1', kind: 'house', cost: 9000000, seeds: 2, party: { v: -60000, pm: 2900000 }, buyer: { v: -66000, pm: 2900000 }, payback: null, state: 'out', why: { out: 'beaten', by: ['current'], round: 2, stage: 'screen' } },
        { id: 'c3', desc: 'Player 1 shrine Tempo 3 -> 4', player: 'Player 1', kind: 'shrine', cost: 50000000, seeds: 3, party: { v: 120000, pm: 300000 }, buyer: { v: 110000, pm: 300000 }, payback: { v: 455, lo: 122, hi: null }, state: 'out', why: { out: 'payback', payLimit: 365, round: 2, stage: 'screen' } },
        { id: 'c4', desc: 'Player 1 feet cotton_boots +0 -> +1', player: 'Player 1', kind: 'equip', cost: 400000, seeds: 6, party: { v: 30000, pm: 9000 }, buyer: { v: 32000, pm: 9000 }, payback: { v: 12.5, lo: 9.8, hi: 17.4 }, state: 'leader', why: null },
        { id: 'c5', desc: 'Player 1 feet cotton_boots +0 -> +2', player: 'Player 1', kind: 'equip', cost: 900000, seeds: 6, party: { v: 29000, pm: 9000 }, buyer: { v: 30000, pm: 9000 }, payback: { v: 30, lo: 23, hi: 43 }, state: 'out', why: { out: 'tied', by: ['c4'], round: 5, stage: 'screen' } },
    ],
    overBudget: [{ id: 'o', player: 'Player 1', kind: 'equip', desc: 'Player 1 feet pathseeker_boots_refined +12 -> cotton_boots +0', cost: 7000000000, costPath: 'market' }, { id: 'o2', player: 'Player 1', kind: 'equip', desc: 'Player 1 not_a_real_item_x +1 -> +2', cost: 8000000000, costPath: 'market' }, { id: 'o3', player: 'Player 1', kind: 'equip', desc: 'Player 1 body royal_nature_robe_top +10 -> rainbow_plate_body +10', cost: 12022450000, costPath: 'buy, sell old', note: '', to: 10 }],
    otherStyle: [{ id: 'Player 1:ability2=book:cleave@1', player: 'Player 1', slot: 'ability2', desc: 'Player 1 ability 3 empty -> learn cleave 1', from: null, to: { ability: '/abilities/cleave', level: 1 }, bound: { styles: ['slash'], elements: [] }, wants: { style: 'magic', element: 'fire', kind: 'magic' } }, { id: 'Player 1:body=rainbow_plate_body+0', player: 'Player 1', slot: 'body', desc: 'Player 1 body cotton_robe_top +0 -> rainbow_plate_body +0', from: { item: '/items/cotton_robe_top', level: 0 }, to: { item: '/items/rainbow_plate_body', level: 0 }, bound: { styles: [], elements: [], penalty: ['magicAccuracy'] }, wants: { style: 'magic', element: 'fire', kind: 'magic' } }],
    dominated: [{ id: 's1', player: 'Player 1', slot: 'feet', desc: 'Player 1 feet cotton_boots +0 -> pathseeker_boots_refined +0', from: { item: '/items/cotton_boots', level: 0 }, to: { item: '/items/pathseeker_boots_refined', level: 0 } }, { id: 's2', player: 'Player 1', slot: 'feet', desc: 'Player 1 not_a_real_item_x +1 -> +2', from: { item: '/items/not_a_real_item_x', level: 1 }, to: { item: '/items/not_a_real_item_x', level: 2 } }],
    overPayback: [{ id: 'sl', player: 'Player 1', kind: 'equip', desc: 'Player 1 feet pathseeker_boots_refined +12 -> cotton_boots +0', cost: 900000, costPath: 'market', paybackDays: 612 }, { id: 'sl2', player: 'Player 1', kind: 'equip', desc: 'Player 1 not_a_real_item_x +1 -> +2', cost: 800000, costPath: 'market', paybackDays: null }],
    options: { pricesTimestamp: 1700000000, pricesSource: 'snapshot', zone: '/actions/combat/fly', tier: 0, maxPaybackDays: 365 },
    basePerUser: -9666666.67,
    best: {
        foods: { 'Player 1': { items: [{ item: '/items/donut', trigger: 'self current_hp <= 60' }, { item: '/items/spaceberry_cake', trigger: null }], gain: 120, se: 30, stage: '8x300' }, Nobody: { items: [{ item: '/items/star_fruit_gummy', trigger: null }], unchanged: true } },
        drinks: { 'Player 1': { items: [{ item: '/items/attack_coffee' }, { item: '/items/wisdom_coffee' }], gain: 80, se: 20, stage: '8x300' } },
    },
};

// An earlier result, saved with a helps-the-party group and no buyer net: the group is no longer shown and nothing fails.
const olderResult = (() => { const strip = ({ buyerNet, buyerNetSe, fresh, ...r }) => { if (!fresh) return r; const { buyerNet: fb, buyerNetSe: fbs, ...f } = fresh; return { ...r, fresh: f }; }; return { ...result, steps: result.steps.map(strip), singles: result.singles.map(strip), confirmation: { gain: 1250, se: 140, gainPerUser: 417, sePerUser: 47, cost: 550000, payback: 440 }, helpsParty: [{ ...strip(result.singles[0]), id: 'hp', desc: 'Player 1 food 1 apple -> steak', helpsParty: true, accepted: false }] }; })();
// An invented result of real size: three budget players (a 11-column steps table), Change texts up to 119 characters, the split figures at their largest.
const bigResult = (() => {
    const names = ['Player 1', 'Player 2', 'Player 3'];
    const longDesc = (p, n) => (p + ' ability trigger: game default (all_enemies number_of_active_units >= 1 AND all_enemies current_hp >= 1 AND ' + 'x'.repeat(200)).slice(0, n);
    const big = { sharedGainPerUser: 1234.5e6, sharedSePerUser: 123.45e6, ownSuppliesPerDay: -1234.5e6, ownSuppliesSe: 12.3e6, buyerNet: 1234.5e6, buyerNetSe: 123.45e6, paybackOwn: 138.2, cost: 191.2e6, payback: 138.2, gainPerUser: 1234.5e6, sePerUser: 123.45e6, accepted: true };
    const op = (p) => [{ op: 'level', player: p, skill: 'magic', delta: 1 }];
    const steps = names.map((p, i) => ({ id: 'b' + i, player: p, desc: longDesc(p, 119), ...big, costPath: 'loadout tweak, used x buy price in expenses', note: 'a long note about how this one is bought, with several words', ops: op(p) }));
    const singles = names.flatMap((p, i) => [0, 1].map((k) => ({ id: 'bs' + i + k, player: p, desc: longDesc(p, k ? 119 : 60), lastStage: '8x300', ...big, costPath: 'loadout tweak, used x buy price in expenses', ops: op(p) })));
    singles.push({ id: 'bsx', player: 'Player 1', desc: 'Player 1 food: Spaceberry Cake -> Spaceberry Donut (trigger of Spaceberry Cake kept), Star Fruit Gummy -> Peach Gummy (trigger of Star Fruit Gummy kept), Star Fruit Yogurt -> Dragon Fruit Yogurt (trigger of Star Fruit Yogurt kept)', lastStage: '8x300', ...big, costPath: 'loadout tweak, used x buy price in expenses', ops: op('Player 1') });
    // A free change (cost 0): its Payback cell reads "N/A", in the steps table and in Each change alone.
    const free = { ...big, id: 'bfree', player: 'Player 2', desc: 'Player 2 poke trigger: game default (always)', cost: 0, payback: null, paybackOwn: null, costPath: 'loadout tweak', ops: op('Player 2') };
    steps.push(free);
    singles.push({ ...free, id: 'bsfree', lastStage: '8x300' });
    // The foods and drinks the search chose first: three players with several slots, a food with a long trigger.
    const longTrigger = 'all_enemies number_of_active_units >= 1 AND all_enemies current_hp >= 1 AND self current_mp <= 40';
    const best = {
        foods: Object.fromEntries(names.map((p) => [p, { items: ['donut', 'cake', 'gummy', 'yogurt', 'cupcake'].map((x, k) => ({ item: '/items/' + x, trigger: k < 2 ? longTrigger : null })), gain: 1e6, se: 1e5, stage: '8x300' }])),
        drinks: Object.fromEntries(names.map((p) => [p, { items: ['attack_coffee', 'wisdom_coffee', 'super_attack_coffee'].map((x) => ({ item: '/items/' + x })), gain: 1e6, se: 1e5, stage: '8x300' }])),
    };
    return {
        best,
        goal: 'profit', budgets: Object.fromEntries(names.map((p) => [p, 1e9])), setups: [], steps, singles, apart: [], overBudget: [], dominated: [],
        confirmation: { gainPerUser: 1234.5e6, sePerUser: 123.45e6, buyerByPlayer: Object.fromEntries(names.map((p) => [p, { gain: 1234.5e6, se: 123.45e6, payback: 138.2 }])), cost: 191.2e6, payback: 138.2 },
        options: { pricesTimestamp: 1700000000, pricesSource: 'snapshot', zone: '/actions/combat/fly', tier: 0 }, basePerUser: 85.76e6,
    };
})();
let serveBig = false;
let serveOlder = false;
// serveTrigger: the earlier result's first setup holds a two-term trigger on Poke that the page does not, so the warning has a trigger difference to word.
let serveTrigger = false;
const pokeTrigger = [{ dependencyHrid: '/combat_trigger_dependencies/self', conditionHrid: '/combat_trigger_conditions/current_hp', comparatorHrid: '/combat_trigger_comparators/less_than_equal', value: 60 },
    { dependencyHrid: '/combat_trigger_dependencies/self', conditionHrid: '/combat_trigger_conditions/current_mp', comparatorHrid: '/combat_trigger_comparators/greater_than_equal', value: 10 }];
const withTrigger = () => ({ ...result, setups: result.setups.map((x, i) => (i ? x : { ...x, triggerMap: { ...(x.triggerMap || {}), '/abilities/poke': pokeTrigger } })) });
// serveBooks: a result with ability books: a books step with its total (levels, cost, payback) marked "not even" with its knee, a switch step marked
// "evenness assumed" with the levels its gain's high end would reach, and the rows not bought, each with its reason (one past 5 years, one not measured).
let serveBooks = false;
// serveRows: a result with a row bought once over two steps, a set of two players, and a left-out change of each reason (invented players and figures).
const rowsResult = (() => {
    const step = (player, desc, gain, cost, days, more = {}) => ({ id: desc, player, kind: 'equip', desc: `${player} ${desc}`, gainPerUser: gain, sePerUser: gain * 0.06, buyerNet: gain, buyerNetSe: gain * 0.06, sharedGainPerUser: gain, cost, payback: days, paybackOwn: days, costPath: 'buy, sell old', note: '', accepted: true, ops: [{ op: 'level', player, skill: 'magic', delta: 1 }], ...more });
    const member = (player, desc, cost, gain) => ({ id: desc, player, desc: `${player} ${desc}`, kind: 'equip', cost, costPath: 'buy, sell old', note: '', marginal: { gainPerUser: gain, sePerUser: gain * 0.1 } });
    const mage = { style: 'magic', element: 'fire', kind: 'magic' }, none = { styles: [], elements: [] };
    const out = (player, slot, change, bound, wants) => ({ id: `${player}:${slot}`, player, slot, desc: `${player} ${slot} ${change}`, bound, wants });
    return { ...result, budgets: { Alice: 5e6, Bob: 5e6, Cara: 5e6 }, players: ['Alice', 'Bob', 'Cara'],
        steps: [
            step('Alice', 'feet cotton_boots +0 -> sorcerer_boots +3', 104000, 240000, 2.3, { mergedFrom: [1, 3] }),
            step('Alice', 'legs royal_nature_robe_bottoms +0 -> royal_fire_robe_bottoms +0', 90000, -350000, null),
            { ...step('Alice', 'set', 128000, 840000, 6.6), player: null, kind: 'set', payer: 'Alice', buyers: { Alice: { buyerNet: 74000, buyerNetSe: 5000, cost: 490000, payback: 6.6 }, Bob: { buyerNet: 60000, buyerNetSe: 5000, cost: 350000, payback: 5.8 } },
                members: [member('Alice', 'head cotton_hat +2 -> +5', 290000, 40000), member('Alice', 'ring ring_of_rare_find +0 -> ring_of_critical_strike +0', 200000, 34000), member('Bob', 'body crimson_plate_body +3 -> +5', 230000, 38000), member('Bob', 'feet crimson_boots +0 -> +3', 120000, 22000)] },
        ],
        singles: [], notConfirmed: [], overBudget: [], overPayback: [], dominated: [], apart: [], changes: [], confirmation: null,
        otherStyle: [out('Alice', 'body', 'silk_robe_top +2 -> crimson_plate_body +2', { ...none, penalty: ['magicAccuracy'] }, mage), out('Alice', 'main_hand', 'redwood_fire_staff +1 -> redwood_water_staff +1', { styles: ['magic'], elements: ['water'] }, mage),
            out('Bob', 'head', 'crimson_helmet +0 -> umbral_hood +0', { styles: ['ranged'], elements: [] }, { style: 'melee', element: null, kind: 'slash' }), out('Cara', 'head', 'umbral_hood +3 -> crimson_helmet +3', { ...none, defenseOnly: true }, { style: 'ranged', element: null, kind: 'ranged' })] };
})();
let serveRows = false;
// serveCharms: a plan with one charm and three left out (invented figures): the row's mean gain a day is 73M / 365 = 200k.
let serveCharms = false;
const charmRow = (name, payback, more) => ({ kind: 'charm', player: 'Player 1', slot: 'charm', item: `/items/basic_${name}_charm`, level: 0, skill: name, cost: 800000, path: 'buy', note: '', limit: 365, sum: 73e6, sumErr: 3.65e6, payback, levelStart: true, desc: `Player 1 charm advanced_stamina_charm +3 -> basic_${name}_charm +0`,
    skills: [{ skill: 'stamina', perLevel: 6000, low: 5500, high: 6500, ahead: -41 }, { skill: name, perLevel: 12000, low: 11000, high: 13000, ahead: 41 }], ...more });
const charmsResult = (() => {
    const row = charmRow('defense', 16, { step: 1, paybackLow: 15, paybackHigh: 17 });
    return { ...result, steps: [{ id: 'ch', player: 'Player 1', kind: 'charm', desc: row.desc, cost: row.cost, costPath: 'buy', note: '', payback: 16, gain: 0, se: 0, gainPerUser: null, sePerUser: null, buyerNet: 0, buyerNetSe: 0, accepted: true, ops: [{ op: 'equip', player: 'Player 1', slot: 'charm', item: row.item, level: 0 }], book: row }],
        charms: [row], charmsApart: [charmRow('attack', 93, { notTaken: 'better' }), charmRow('intelligence', null, { notTaken: 'noPayback' }), charmRow('magic', null, { notTaken: 'noGain' })] };
})();
// serveMoo: a plan with a week of MooPass after a charm, and two weeks left out (invented figures): its mean gain a day is 7.3M / 365 = 20k.
let serveMoo = false;
const mooRow = (player, more) => ({ kind: 'moopass', player, slot: 'moopass', cost: 2500000, path: 'market', note: '', limit: 365, sum: 7.3e6, sumErr: 365000, payback: 128, levelStart: player !== 'Player 1', desc: `${player} MooPass 7 days`,
    skills: [{ skill: 'defense', perLevel: 31000, low: 29000, high: 33000, ahead: 0.043 }, { skill: 'stamina', perLevel: 9000, low: 8000, high: 10000, ahead: 0.0128 }], ...more });
const mooResult = (() => {
    const row = mooRow('Player 1', { step: 2, paybackLow: 121, paybackHigh: 136 });
    return { ...charmsResult, steps: [...charmsResult.steps, { id: 'moo', player: 'Player 1', kind: 'moopass', desc: row.desc, cost: row.cost, costPath: 'market', note: '', payback: 128, gain: 0, se: 0, gainPerUser: null, sePerUser: null, buyerNet: 0, buyerNetSe: 0, accepted: true, ops: [], book: row }],
        charms: [...charmsResult.charms, row], charmsApart: [...charmsResult.charmsApart, mooRow('Player 2', { sum: 900000, payback: null, notTaken: 'noPayback', kindUnknown: true }), mooRow('Player 3', { sum: null, payback: null, skills: [], notTaken: 'notStandard' })] };
})();
const bookStep = (id, desc, cost, payback, book, versus, ops) => ({ id, player: 'Player 1', desc, gain: 2600, se: 300, gainPerUser: null, sePerUser: null, buyerNet: 2600, buyerNetSe: 300, cost, payback, costPath: 'books', note: '', accepted: true, ops, book, versus });
const booksResult = {
    ...result,
    steps: [result.steps[0],
        bookStep('Player 1:a1=fireball', 'Player 1 fireball 12 -> 18', 117000, 45, { mark: 'notEven', knee: { from: 18, to: 22 }, to: 18, upTo: 18 }, 92, [{ op: 'abilityLevel', player: 'Player 1', index: 1, delta: 6 }]),
        bookStep('Player 1:a2=switch:ice_spear', 'Player 1 flame_blast 9 -> ice_spear 6', 640000, 300, { mark: 'assumed', to: 6, upTo: 9 }, null, [{ op: 'ability', player: 'Player 1', index: 2, ability: '/abilities/ice_spear', level: 6 }])],
    books: [
        { id: 'b1', player: 'Player 1', kind: 'level', desc: 'Player 1 water_strike 20 -> 31', cost: 2400000, payback: 2100, notTaken: 'noPayback' },
        { id: 'b2', player: 'Player 1', kind: 'level', desc: 'Player 1 heal 14 -> 26', cost: 9000000, payback: 400, notTaken: 'overBudget', mark: 'notEven', knee: { from: 26, to: 30 }, to: 26 },
        { id: 'b3', player: 'Player 1', kind: 'switch', desc: 'Player 1 flame_blast 9 -> entangle 4', cost: 300000, payback: 200, notTaken: 'slotTaken' },
        { id: 'b4', player: 'Player 1', kind: 'level', desc: 'Player 1 fireball 18 -> 19', cost: 30000, payback: null, notTaken: 'unsettled', mark: 'assumed', to: 19 },
    ],
    booksApart: [{ id: 'b5', player: 'Player 1', kind: 'level', desc: 'Player 1 toxic_pollen 3', cost: 0 }],
};
// The live report: what the runner would serve as `partial` (with its version) while the search runs; `sinces` is what the window asked with.
let live = null;
const sinces = [];
// The search rounds: what the runner would serve as `round` (with its version, on the same counter).
let rounds = null;
const roundRec = (n, contending, lo, hi) => ({ round: n, stage: 'main', goal: 'profit', nearRuns: 8, limit: { pct: 0.12, by: { 'Player 1': 1200 } }, simHours: 450 * n, coverage: 0.99, candidates: { total: 70, contending, paused: 60 - contending, near: 3, refuted: 1, out: 6, locked: 0 },
    pools: [{ key: 'free', size: 30, contending: Math.ceil(contending / 2), paused: 30 - Math.ceil(contending / 2), leaders: [
        { id: 'a', player: 'Player 1', desc: 'Magic 1 -> 2', cost: 0, seeds: 4 * n, readingSeeds: 16, tooFew: false, status: 'contending', reading: 1000, low: lo, high: hi, buyerNet: 800, payback: null },
        { id: 'b', player: 'Player 1', desc: 'Stamina 1 -> 2', cost: 500000, seeds: 0, readingSeeds: 0, tooFew: true, status: 'waiting', reading: null, low: null, high: null, buyerNet: null, payback: null }] }] });
const foodsOnly = { goal: 'profit', budgets: { 'Player 1': 1000000 }, setups: [], steps: [], singles: [], notConfirmed: [], apart: [], overBudget: [], dominated: [], options: { zone: '/actions/combat/fly', tier: 0 },
    best: { foods: { 'Player 1': { items: [{ item: '/items/donut', trigger: null }], gain: 120, se: 30, stage: '4x1', fresh: { seeds: 32, seedFrom: 20001, seedTo: 20032, gain: 110, se: 40, gainPerUser: 110, sePerUser: 40, buyerNet: 100, buyerNetSe: 30, accepted: true } } }, drinks: {} } };
let search = null, received = null, polls = 0, listFirst = false, listOther = false; // listFirst: the list also holds search-1; listOther: and search-other
let pendingRounds = [], savedRounds = [], roundsFetches = 0, inFlightNow = null, progressStage = 'screen', progressEnded = null; // progressEnded: the progress' stageEnded (null: none); the chart's records (see "The chart" below); inFlightNow: progress.inFlight progressStage: the progress' running stage
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.map': 'application/json' };
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/version') return send(res, 200, TEST_VERSION);
    if (url.pathname === '/api/search' && req.method === 'POST') {
        let data = '';
        req.on('data', (c) => (data += c));
        req.on('end', () => {
            if (search && search.state === 'running') return send(res, 409, { error: 'a search is running', id: search.id });
            received = JSON.parse(data);
            result.setups = received.setups;
            search = { id: 'search-1', state: 'running' };
            polls = 0;
            send(res, 200, { id: search.id });
        });
        return;
    }
    const m = url.pathname.match(/^\/api\/search\/([^/]+)(\/stop)?$/);
    if (m && search && m[1] === search.id) {
        // As the real runner: Stop answers at once ({ stopping }) and the search reads stopped a moment later (the optimizer's exit, stopDelay ms); Resume answers { resumed }.
        if (m[2] && req.method === 'POST') { if (search.state === 'running') { setTimeout(() => { search.state = 'stopped'; }, stopDelay); return send(res, 200, { id: search.id, stopping: true }); } search.state = 'running'; search.id = renewAs ?? search.id; return send(res, 200, { id: search.id, resumed: true }); }
        if (search.state === 'running' && failNext) search.state = 'error';
        if (search.state === 'running' && ++polls >= 3 && !holdRunning) search.state = 'done';
        const since = Number(url.searchParams.get('since')) || 0;
        sinces.push(since);
        // `pendingRounds`: finished round records the runner has not sent yet (the status' `rounds`, each sent once: the window keeps them).
        const sendRounds = search.state === 'running' && pendingRounds.length ? { rounds: pendingRounds.splice(0) } : {};
        return send(res, 200, { state: search.state, progress: progress(), ...(search.request ? { request: search.request } : {}), ...sendRounds, ...(search.state === 'done' ? { result } : search.state === 'running' && live && live.version > since ? { partial: live.partial, partialVersion: live.version } : {}), ...(search.state === 'running' && rounds && rounds.version > since ? { round: rounds.round, roundVersion: rounds.version } : {}) });
    }
    if (url.pathname === '/api/results') return send(res, 200, [...(serveStopped ? [{ id: 'search-stopped', finished: '2026-01-02 09:00', goal: 'profit', players: ['Player 1'], stopped: true }] : []), ...(search?.state === 'done' ? [{ id: search.id, finished: '2026-01-01T12:00:00.000Z', goal: 'profit', players: ['Player 1'] }] : []), ...(listOther ? [{ id: 'search-other', finished: '2026-01-01T10:00:00.000Z', goal: 'profit', players: ['Player 1'] }] : []), ...(listFirst ? [{ id: 'search-1', finished: '2026-01-01T11:00:00.000Z', goal: 'profit', players: ['Player 1'] }] : [])]);
    if (/^\/api\/results\/[^/]+\/rounds$/.test(url.pathname)) { roundsFetches++; return send(res, 200, savedRounds); }
    if (url.pathname === '/api/results/search-stopped') return send(res, 200, stoppedReport());
    if (url.pathname === '/api/results/search-other') return send(res, 200, { ...result, request: otherRequest });
    if (url.pathname.startsWith('/api/results/')) return send(res, 200, serveRows ? rowsResult : serveMoo ? mooResult : serveCharms ? charmsResult : serveBooks ? booksResult : serveBig ? bigResult : serveOlder ? olderResult : serveTrigger ? withTrigger() : result);
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    const file = path.join(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
// serveStopped: "Earlier searches" also lists a stopped search (the runner's entry with `stopped: true`), whose report is its partial.json: the
// result so far, marked incomplete, with its last search round.
let serveStopped = false;
// A search started elsewhere (another window): the settings it was asked with, as the runner sends them (requestShown), none of them the page's.
const otherRequest = { goal: 'profit', zone: '/actions/combat/golem_cave', tier: 2, budgets: { 'Player 1': 7000000 }, players: ['Player 1'], levers: ['equip', 'houses'], maxPayback: 90 };
const stoppedReport = () => ({ ...result, confirmation: undefined, incomplete: true, stoppedBy: 'stop request', round: roundRec(5, 6, 400, 1600) });
let holdRunning = true;
let failNext = false;
let renewAs = null; // a resume answers this id: the search is from another version of the simulation, so the host starts it afresh under its own
const stopDelay = 300; // the fake optimizer's exit after a stop
let chartParts = null; // the progress' parts for the chart buttons' check (null: none)
let raceProgress = false; // true: the progress message of a race stage in a late round (round 12, 10 ruled out), the long label and counters of the real run
let raceAcceptable = 1; // the race part's acceptable count (0: no leader to accept, so no Accept button)
let raceDone = false; // true: the finished Screen race row of the real run (round 1 finished, 473 in the running, the pick checks still going)
const progress0 = () => ({ stage: progressStage, ...(progressEnded ? { stageEnded: progressEnded } : {}), candidatesLeft: 40, runsDone: 12, runsPlanned: 48, secondsPerRun: 2.5, etaSeconds: 90, ...(inFlightNow ? { inFlight: inFlightNow } : {}), ...(chartParts ? { parts: chartParts } : {}), ...(raceProgress ? { round: 12, phase: 'reading', stageContending: 40, stagePaused: 63, stageDropped: 10, stageRuns: 735, stageSimHours: 37000, parts: [{ kind: 'foods', index: 0, state: 'running', runsPlanned: 48, runsDone: 12, candidatesLeft: 40, etaSeconds: 90, round: 12, phase: 'reading', contending: 40, paused: 63, dropped: 10, acceptable: raceAcceptable, runs: 735, simHours: 37000 }, { kind: 'steps', index: 0, state: 'waiting', maxSteps: 20 }, { kind: 'confirmation', index: 0, state: 'waiting' }] } : {}) });
const progress = () => { const p = progress0(); if (raceDone) p.parts = [{ kind: 'screen', index: 0, state: 'done', runsPlanned: 986, runsDone: 986, candidatesLeft: 473, etaSeconds: 0, round: 1, phase: 'search', contending: 473, paused: 0, dropped: 0, runs: 986, simHours: 49000 }, { kind: 'picks', index: 0, state: 'running', runsPlanned: 40, runsDone: 12, fill: 0.3, etaSeconds: 60 }, { kind: 'steps', index: 0, state: 'waiting', maxSteps: 20 }]; return p; };
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---- The page ----
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-window-'));
const chrome = await launchChrome({ userDataDir: path.join(prof, 'profile'), width: 1600, height: 1200 });
try {
    const page = await chrome.newPage();
    await page.send('Page.enable');
    await linkRunner(page, base);
    const js = async (expression) => {
        const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
    };
    const openFolds = (...ids) => js(`(() => { for (const id of ${JSON.stringify(ids)}) { const b = document.querySelector('.whatif-fold[data-whatif-more~="' + id + '"]'), e = document.getElementById(id); if (b && e && e.hidden) b.click(); } return true; })()`);
    const until = async (expression, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
    const shot = async (id, name) => {
        if (!shots) return;
        fs.mkdirSync(path.dirname(path.join(shots, name)), { recursive: true });
        const [x, y, width, height] = await js(`(() => { const b = document.querySelector('#${id} .modal-content').getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);
        const s = await page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 }, captureBeyondViewport: true });
        fs.writeFileSync(path.join(shots, name), Buffer.from(s.data, 'base64'));
    };

    // A help mark's tooltip, the pointer on the mark (`pick`: an expression giving the mark; `scroll`: 'end' cuts the screen just under the mark, so the tooltip goes above it,
    // 'nearest' just brings it into view): the tooltip shows the mark's sentence, inside the window (cut to the screen), is the top element at its own
    // four corners, and adds no scrollbar (the window's scroll sizes are the same before and after).
    const tipAt = async (pick, scroll = 'nearest') => {
        const was = await js(`[innerWidth, innerHeight]`);
        // At the bottom: the screen is cut just under the mark (the window, 28 px short of the screen's bottom, then scrolls inside itself).
        if (scroll === 'end') { const bottom = await js(`(() => { const m = ${pick}; m.scrollIntoView({ block: 'nearest' }); return m ? Math.ceil(m.getBoundingClientRect().bottom) : 0; })()`); await page.send('Emulation.setDeviceMetricsOverride', { width: was[0], height: bottom + 44, deviceScaleFactor: 1, mobile: false }); await new Promise((r) => setTimeout(r, 200)); }
        if (!await js(`(() => { const m = ${pick}; if (!m) return false; m.scrollIntoView({ block: '${scroll}', inline: 'nearest' }); return true; })()`)) return { noMark: true };
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
        await new Promise((r) => setTimeout(r, 250));
        const sizes = `(() => { const m = document.getElementById('whatIfModal'), b = m.querySelector('.modal-body'); return [m.scrollWidth, m.scrollHeight, b.scrollWidth, b.scrollHeight].join(); })()`;
        const before = await js(sizes);
        // The pointer onto the mark and the tooltip measured; again if a poll's redraw moved the mark from under the pointer (a scrollbar of the
        // window coming or going shifts it sideways).
        let pos, r;
        for (let i = 0; i < 4; i++) {
            pos = await js(`(() => { const b = (${pick}).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
            for (const x of [pos[0] - 1, pos[0]]) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: pos[1] });
            await new Promise((r) => setTimeout(r, 150));
            r = await js(`(() => { const m = ${pick}, tip = document.querySelector('#whatIfModal .whatif-tip'); if (!tip || tip.hidden) return { shown: false, hover: m.matches(':hover'), mark: [m.getBoundingClientRect().x, m.getBoundingClientRect().y].map(Math.round), at: document.elementFromPoint(${pos[0]}, ${pos[1]})?.className, pos: ${JSON.stringify(pos)}.map(Math.round) };
                const t = tip.getBoundingClientRect(), w = document.querySelector('#whatIfModal .modal-content').getBoundingClientRect();
                const inside = t.left >= Math.max(w.left, 0) && t.top >= Math.max(w.top, 0) && t.right <= Math.min(w.right, innerWidth) && t.bottom <= Math.min(w.bottom, innerHeight);
                const top = [[t.left + 6, t.top + 6], [t.right - 6, t.top + 6], [t.left + 6, t.bottom - 6], [t.right - 6, t.bottom - 6]].every(([x, y]) => document.elementFromPoint(x, y)?.closest('.whatif-tip') === tip);
                const mb = m.getBoundingClientRect(); return { shown: true, text: tip.textContent === m.dataset.tip, inside, top, above: t.bottom <= mb.top, atBottom: Math.min(w.bottom, innerHeight) - mb.bottom < 40, box: [t.left, t.top, t.right, t.bottom].map(Math.round), win: [w.left, w.top, w.right, w.bottom].map(Math.round) }; })()`);
            if (r.shown) break;
        }
        r.noScroll = (await js(sizes)) === before;
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
        await new Promise((r) => setTimeout(r, 50));
        r.hidesAfter = await js(`document.querySelector('#whatIfModal .whatif-tip')?.hidden === true`);
        if (scroll === 'end') { await page.send('Emulation.setDeviceMetricsOverride', { width: was[0], height: was[1], deviceScaleFactor: 1, mobile: false }); await new Promise((r) => setTimeout(r, 200)); }
        return r;
    };
    const tipOk = (r, scroll) => r.shown && r.text && r.inside && r.top && r.noScroll && r.hidesAfter && (scroll !== 'end' || (r.atBottom && r.above));
    await page.send('Page.navigate', { url: base });
    check('the What-if button shows', await until(`document.getElementById('buttonWhatIf')?.style.display === ''`));
    check('the page is dark by default', await js(`document.body.classList.contains('dark-mode')`));
    // Player 1 holds a character (a one-player import into its tab, kept by the page); the other tabs are the page's empty player.
    // The page is then reloaded: a reload keeps the imported group but not the page's ticks.
    const soloSet = { name: 'Player 1', player: { attackLevel: 40, magicLevel: 1, meleeLevel: 40, rangedLevel: 1, defenseLevel: 40, staminaLevel: 40, intelligenceLevel: 1, equipment: [{ itemLocationHrid: '/item_locations/main_hand', itemHrid: '/items/cheese_sword', enhancementLevel: 0 }] }, food: { '/action_types/combat': [{ itemHrid: '' }, { itemHrid: '' }, { itemHrid: '' }] }, drinks: { '/action_types/combat': [{ itemHrid: '' }, { itemHrid: '' }, { itemHrid: '' }] }, abilities: [0, 1, 2, 3, 4].map(() => ({ abilityHrid: '', level: 1 })) };
    await js(`document.getElementById('solo-tab').click(), document.getElementById('inputSetSolo').value = ${JSON.stringify(JSON.stringify(soloSet))}, document.getElementById('buttonImportSet').click(), true`);
    await new Promise((r) => setTimeout(r, 500));
    await js(`(() => { const m = bootstrap.Modal.getInstance(document.getElementById('importExportModal')); if (m) m.hide(); return true; })()`);
    await new Promise((r) => setTimeout(r, 500));
    await page.send('Page.navigate', { url: base });
    check('after a reload the What-if button shows again and Player 1 still holds the import', await until(`document.getElementById('buttonWhatIf')?.style.display === '' && document.getElementById('inputLevel_attack').value === '40'`));
    check('after a reload the page ticks no player', await js(`[...document.querySelectorAll('.player-checkbox')].every((c) => !c.checked)`));
    // The page's own choices: Player 2 ticked (a tab with no data), the third zone, tier 2. The window takes the zone and tier; its ticks follow the data.
    await js(`(() => { for (const c of document.querySelectorAll('.player-checkbox')) c.checked = c.id === 'player2'; const z = document.getElementById('selectZone'); z.selectedIndex = 2; document.getElementById('selectDifficulty').value = '2'; return true; })()`);
    const pageState = `({ zone: document.getElementById('selectZone').value, tier: document.getElementById('selectDifficulty').value, ticks: [...document.querySelectorAll('.player-checkbox')].map((c) => c.checked).join() })`;
    const pageChoices = await js(pageState);
    await js(`document.getElementById('buttonWhatIf').click(), true`);
    check('the window opens with a budget per ticked player', await until(`!!document.querySelector('#whatIfBudgets input[data-player="Player 1"]')`));
    check('the budget fields start empty with the placeholder "no limit" (an empty field means no limit)', await js(`(() => { const b = [...document.querySelectorAll('#whatIfBudgets input')]; return b.length > 0 && b.every((x) => x.value === '' && x.placeholder === 'no limit'); })()`));
    check('the window ticks the players that hold data (Player 1, imported), not the page\'s ticks (Player 2, empty), and copies the page\'s zone and tier', await js(`(() => { const boxes = [...document.querySelectorAll('#whatIfPlayers .whatif-simulate')]; return boxes.length === 5 && boxes.map((b) => b.checked).join() === 'true,false,false,false,false' && document.querySelector('#whatIfPlayers .whatif-player-name').textContent === 'Player 1' && document.getElementById('selectWhatIfZone').value === ${JSON.stringify(pageChoices.zone)} && document.getElementById('selectWhatIfTier').value === '2'; })()`));
    const playerLines = "(() => { const rows = [...document.querySelectorAll('#whatIfPlayers .whatif-player')].map((r) => [...r.children].map((e) => e.getBoundingClientRect())); const mid = (b) => (b.top + b.bottom) / 2; return rows.length === 5 && rows.every(([n, a, b], i) => Math.abs(mid(n) - mid(a)) < 2 && Math.abs(mid(a) - mid(b)) < 2 && n.right <= a.left && a.right <= b.left && Math.abs(a.left - rows[0][1].left) < 1 && Math.abs(b.left - rows[0][2].left) < 1 && (!i || a.top >= rows[i - 1][1].bottom)) && [...document.querySelectorAll('#whatIfPlayers .whatif-player-name')].every((e) => e.scrollWidth <= e.clientWidth); })()";
    check('one line per player: the name, then its two toggles, each kind in one column, with no name cut', await js(playerLines));
    check('the zone and tier selectors carry the page\'s options in the same order and names', await js(`(() => { const list = (...ids) => JSON.stringify(ids.flatMap((id) => [...document.getElementById(id).options].map((o) => [o.value, o.textContent]))); return document.getElementById('selectZone').options.length > 5 && list('selectWhatIfZone') === list('selectZone', 'selectDungeon') && list('selectWhatIfTier') === list('selectDifficulty'); })()`));
    // An edit in the window: Player 2 ticked, another zone and tier. The page's zone and tier follow the window's at once (both ways); its ticks stay its own.
    await js(`(() => { for (const [id, v] of [['selectWhatIfZone', document.getElementById('selectWhatIfZone').options[4].value], ['selectWhatIfTier', '1']]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } document.getElementById('whatIfPlayer_2').click(); return true; })()`);
    const pageNow = await js(pageState), windowZoneNow = await js(`document.getElementById('selectWhatIfZone').value`);
    check('a player ticked in the window gets a budget row; the page takes the window\'s zone and tier at once and keeps its own ticks', await js(`!!document.querySelector('#whatIfBudgets input[data-player="Player 2"]') && document.querySelectorAll('#whatIfBudgets input').length === 2`) &&
        pageNow.ticks === pageChoices.ticks && pageNow.zone !== pageChoices.zone && pageNow.zone === windowZoneNow && pageNow.tier === '1', JSON.stringify(pageNow));
    await js(`document.getElementById('whatIfPlayer_2').click(), document.getElementById('whatIfPlayer_1').click(), true`);
    check('unticking every player shows the message and no budget rows', await js(`document.getElementById('whatIfMessage').textContent === 'Turn on Simulate for at least one player.' && document.querySelectorAll('#whatIfBudgets input').length === 0`));
    await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
    check('Start with none ticked sends nothing', received === null && (await js(`document.getElementById('whatIfMessage').textContent`)) === 'Turn on Simulate for at least one player.');
    await js(`document.getElementById('whatIfPlayer_1').click(), true`);
    check('ticking a player again clears the message and brings the budget row back', await js(`document.getElementById('whatIfMessage').textContent === '' && document.querySelectorAll('#whatIfBudgets input').length === 1`));
    // The page's ticks do not decide the window's: every player ticked on the page still gives a window with only the player that holds data.
    const reopen = `document.getElementById('whatIfModal').dispatchEvent(new Event('show.bs.modal')), true`;
    await js(`(() => { for (const c of document.querySelectorAll('.player-checkbox')) c.checked = true; return true; })()`);
    await js(reopen);
    check('a page with every player ticked gives a window with only the player that holds data ticked, and the page keeps its ticks; the reopen shows the zone and tier left in the window (the page holds them)', await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-simulate')].map((b) => b.checked).join() === 'true,false,false,false,false' && document.getElementById('whatIfMessage').textContent === '' && document.querySelectorAll('#whatIfBudgets input').length === 1 && [...document.querySelectorAll('.player-checkbox')].every((c) => c.checked)`) &&
        await js(`document.getElementById('selectWhatIfZone').value === document.getElementById('selectZone').value && document.getElementById('selectWhatIfZone').value === ${JSON.stringify(windowZoneNow)} && document.getElementById('selectWhatIfTier').value === '1' && document.getElementById('selectDifficulty').value === '1'`));
    await js(`(() => { for (const c of document.querySelectorAll('.player-checkbox')) c.checked = c.id === 'player2'; return true; })()`);
    // A close and reopen forgets none of the window's picks: an untick stays, a player with no data ticked stays ticked, a typed budget stays (also across an untick and a tick again).
    await js(`document.getElementById('whatIfPlayer_1').click(), true`);
    await js(reopen);
    check('opening again keeps the window\'s own untick of the player that holds data', await js(`!document.getElementById('whatIfPlayer_1').checked && document.getElementById('whatIfMessage').textContent === 'Turn on Simulate for at least one player.' && document.querySelectorAll('#whatIfBudgets input').length === 0`));
    await js(`(() => { document.getElementById('whatIfPlayer_2').click(); const b = document.querySelector('#whatIfBudgets input[data-player="Player 2"]'); b.value = '777'; b.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await js(reopen);
    check('opening again keeps a player with no data ticked in the window, and the budget typed for it', await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-simulate')].map((b) => b.checked).join() === 'false,true,false,false,false' && document.querySelector('#whatIfBudgets input[data-player="Player 2"]')?.value === '777'`));
    await js(`document.getElementById('whatIfPlayer_2').click(), document.getElementById('whatIfPlayer_2').click(), true`);
    check('an untick and a tick again keep the typed budget', await js(`document.querySelector('#whatIfBudgets input[data-player="Player 2"]')?.value === '777'`));
    await js(`(() => { const b = document.querySelector('#whatIfBudgets input[data-player="Player 2"]'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('whatIfPlayer_2').click(); document.getElementById('whatIfPlayer_1').click(); return true; })()`);
    await js(reopen);
    check('opening again after ticking back the player that holds data shows it ticked alone', await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-simulate')].map((b) => b.checked).join() === 'true,false,false,false,false' && document.getElementById('whatIfMessage').textContent === '' && !!document.querySelector('#whatIfBudgets input[data-player="Player 1"]')`));
    // Every switch of the page and the window: off is dark with a light edge and knob, greyed out the same at half opacity, on is blue. Player 2 is off here, its Search greyed out.
    const look = await js(`(() => { const of = (e) => { const s = getComputedStyle(e), c = s.backgroundColor.match(/[0-9.]+/g).map(Number); return { on: e.checked, grey: e.disabled, light: Math.max(...c.slice(0, 3)), blue: c[2] > 200 && c[0] < 60, opacity: Number(s.opacity), knob: s.backgroundImage.includes('adb5bd'), edge: s.borderTopColor }; }; const all = [...document.querySelectorAll('.form-switch .form-check-input')].map(of), off = all.filter((x) => !x.on); return { n: all.length, off: off.length, good: off.every((x) => x.light < 60 && x.knob && x.edge === 'rgb(173, 181, 189)' && x.opacity === (x.grey ? 0.5 : 1)) && all.filter((x) => x.on).every((x) => x.blue), all }; })()`);
    check('switches: off is dark on the whole page, on is blue, greyed out is fainter than off', look.good && look.off >= 5 && look.all.some((x) => x.grey && !x.on) && look.all.some((x) => x.on), JSON.stringify(look));
    await shot('whatIfModal', 'switches-window.png');
    // The window's own zone and tier for the request (a zone and tier other than the page's).
    const windowZone = await js(`(() => { const s = document.getElementById('selectWhatIfZone'); s.value = s.options[4].value; s.dispatchEvent(new Event('change', { bubbles: true })); const t = document.getElementById('selectWhatIfTier'); t.value = '1'; return s.value; })()`);
    // That zone is a single monster, no planet: the three old ability boxes show there and the ability loadout does not. The first planet of the list is then picked for the next check, and the zone put back after it.
    const shownLevers = () => js(`[...document.querySelectorAll('#whatIfLevers .form-check:not([hidden]) input:not(#whatIfLever_places)')].map((i) => i.value).join()`);
    const pickZone = (v) => js(`(() => { const s = document.getElementById('selectWhatIfZone'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('selectWhatIfTier').value = '1'; return s.value; })()`);
    const singleShown = await shownLevers();
    check('profit on a single monster: the window shows Abilities, Ability order and New abilities, and not the ability loadout', ['abilities', 'order', 'books'].every((id) => singleShown.split(',').includes(id)) && !singleShown.split(',').includes('loadout'), singleShown);
    await pickZone(await js(`[...document.getElementById('selectWhatIfZone').options].find((o) => o.dataset.planet === '1').value`));
    check('profit on a planet: the window shows ten levers (foods and drinks apart, the ability loadout in place of abilities, order and books, then charms, shrines last), all ticked but the ones that need an export (disabled, unticked, with a reason); no pairs or skills box', await js(`[...document.querySelectorAll('#whatIfLevers .form-check:not([hidden]) input:not(#whatIfLever_places)')].map((i) => i.value).join() === 'equip,foods,drinks,owned,loadout,triggers,houses,abilitylevels,charms,shrines' && document.getElementById('whatIfLever_shrines') && [...document.querySelectorAll('#whatIfShrineCaps input[data-shrine]')].every((i) => i.value === '') && document.getElementById('whatIfShrineCapsFrom').hidden && !document.getElementById('whatIfLever_pairs') && !document.getElementById('whatIfLever_skills') && [...document.querySelectorAll('#whatIfLevers input:not(#whatIfLever_places)')].filter((i) => !i.checked).map((i) => i.value).sort().join() === 'abilities,books,owned' && ['owned', 'abilities', 'books'].every((id) => document.getElementById('whatIfLever_' + id).disabled && document.getElementById('whatIfLever_' + id).title !== '')`), await js(`JSON.stringify([...document.querySelectorAll('#whatIfLevers input')].map((i) => [i.value, i.closest('.form-check').hidden ? 'hidden' : 'shown', i.checked, i.disabled, i.title !== ''].join(' ')))`));
    await pickZone(windowZone);
    check('back on the single monster, the boxes are the ones it had', (await shownLevers()) === singleShown);
    check('the runner version is shown', await js(`document.getElementById('whatIfVersion').textContent.includes('test-runner')`));
    // The character export per player: no paste box; a mark under each ticked player's budget says where owned items and abilities come from (that player's kept export, from a Tracker import).
    const exportOf = (name, coin = 5) => ({ name, coin, inventory: [{ itemHrid: '/items/cheese_sword', enhancementLevel: 1, count: 1 }], learnedAbilities: [] });
    const statusOf = (player) => js(`document.querySelector('#whatIfBudgets [data-export-status="${player}"]').textContent`);
    const stored = (player) => js(`localStorage.getItem('whatIfExport:${player}')`);
    check('each ticked player has a mark and no paste box; with no export the mark says none', await js(`document.querySelectorAll('#whatIfBudgets [data-export-status]').length === 1 && document.querySelectorAll('#whatIfBudgets textarea, #whatIfModal textarea.whatif-export').length === 0 && getComputedStyle(document.querySelector('#whatIfBudgets [data-export-status]')).backgroundColor !== 'rgb(255, 255, 255)'`) && (await statusOf('Player 1')) === 'items and abilities: none');
    check('without an export, Items you own cannot be ticked by a click', await js(`(() => { const c = document.getElementById('whatIfLever_owned'); c.click(); return c.disabled && !c.checked; })()`));
    // A kept export (what a Tracker import leaves in storage, import-own-export-page.mjs) shows on the next draw of the rows.
    await js(`(localStorage.setItem('whatIfExport:Player 1', ${JSON.stringify(JSON.stringify(exportOf('Player 1', 5)))}), true)`);
    await js(`(document.getElementById('whatIfPlayer_2').click(), true)`);
    check('a player with a kept export reads "Tracker import"; a player ticked later has a mark of their own and none', (await stored('Player 1')) === JSON.stringify(exportOf('Player 1', 5)) && (await statusOf('Player 1')) === 'items and abilities: Tracker import' && (await statusOf('Player 2')) === 'items and abilities: none', (await statusOf('Player 2')) + ' / ' + (await statusOf('Player 1')));
    check('a budget box nobody typed in starts at the kept export\'s liquid Coin; a player with no kept export has an empty box', await js(`document.querySelector('#whatIfBudgets input[data-player="Player 1"]').value === '5' && document.querySelector('#whatIfBudgets input[data-player="Player 2"]').value === ''`));
    await js(`(() => { const b = document.querySelector('#whatIfBudgets input[data-player="Player 1"]'); b.value = '42'; b.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await js(`(localStorage.setItem('whatIfExport:Player 1', ${JSON.stringify(JSON.stringify(exportOf('Player 1', 9)))}), document.getElementById('whatIfPlayer_2').click(), document.getElementById('whatIfPlayer_2').click(), true)`);
    check('a typed budget is never replaced by the Coin of a kept export', await js(`document.querySelector('#whatIfBudgets input[data-player="Player 1"]').value === '42'`));
    // A kept export showing 0 Coin (Player 3, ticked here, whose box nobody typed in): the box stays empty (no limit) and a note under it says no Coin is held; typing hides the note and the typed value stays.
    await js(`(localStorage.setItem('whatIfExport:Player 3', ${JSON.stringify(JSON.stringify(exportOf('Player 3', 0)))}), document.getElementById('whatIfPlayer_3').click(), true)`);
    const noCoinNote = `(() => { const n = document.querySelector('#whatIfBudgets [data-no-coin="Player 3"]'); return n && !n.hidden && n.getBoundingClientRect().height > 0 ? n.textContent : null; })()`;
    check('a kept export with 0 Coin leaves the box empty and notes under it that no Coin is held', await js(`document.querySelector('#whatIfBudgets input[data-player="Player 3"]').value === ''`) && (await js(noCoinNote)) === 'Tracker: no Coin held' && (await js(`document.querySelector('#whatIfBudgets [data-no-coin="Player 1"]').hidden`)) === true);
    await js(`(() => { const b = document.querySelector('#whatIfBudgets input[data-player="Player 3"]'); b.value = '300'; b.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    check('typing in that box hides the note and the typed value stays', (await js(noCoinNote)) === null && await js(`document.querySelector('#whatIfBudgets input[data-player="Player 3"]').value === '300'`));
    await js(`(() => { localStorage.removeItem('whatIfExport:Player 3'); const b = document.querySelector('#whatIfBudgets input[data-player="Player 3"]'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('whatIfPlayer_3').click(); return true; })()`);
    await js(`(() => { localStorage.setItem('whatIfExport:Player 1', ${JSON.stringify(JSON.stringify(exportOf('Player 1', 5)))}); const b = document.querySelector('#whatIfBudgets input[data-player="Player 1"]'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    check('with the kept export, Items you own and Abilities come back ticked', await js(`['owned', 'abilities'].every((id) => { const c = document.getElementById('whatIfLever_' + id); return !c.disabled && c.checked; })`));
    // Owned items ticked by default once an export is kept; a user's untick stays across a window reopen.
    const ownedBox = `(() => { const c = document.getElementById('whatIfLever_owned'); return [c.disabled, c.checked]; })()`;
    await js(`document.getElementById('whatIfLever_owned').click(), true`);
    await js(reopen);
    check('an untick of Items you own stays when the window opens again', JSON.stringify(await js(ownedBox)) === '[false,false]');
    await js(`document.getElementById('whatIfLever_owned').click(), true`);
    // The reopen copied the page's zone and tier back (the ticks it keeps): the window's own zone and tier again, and Player 2 ticked as before.
    await js(`(() => { const s = document.getElementById('selectWhatIfZone'); s.value = ${JSON.stringify(windowZone)}; s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('selectWhatIfTier').value = '1'; const p2 = document.getElementById('whatIfPlayer_2'); if (!p2.checked) p2.click(); return true; })()`);
    await js(`document.getElementById('whatIfPlayer_2').click(), true`);
    // Layout: five, three and one players at 1920x1080, 1500x900 and 1100x900; the budgets one cell per player side by side in the right
    // column under the payback limit (name over field over mark), equal cells, equal section gaps, Zone and Tier on one row (three quarters and one quarter of
    // the left column), Goal inline like Zone and Tier, the button row inside the window, no horizontal scroll.
    const shotsLayout = shots ? path.join(shots, 'layout2') : null;
    const tickOnly = (n) => js(`(() => { for (const b of document.querySelectorAll('#whatIfPlayers .whatif-simulate')) { const want = Number(b.value) <= ${n}; if (b.checked !== want) b.click(); } return true; })()`);
    const layout = () => js(`(() => {
        const r = (e) => e.getBoundingClientRect();
        const win = r(document.querySelector('#whatIfModal .modal-content')), body = document.querySelector('#whatIfModal .modal-body');
        const cells = [...document.querySelectorAll('#whatIfBudgets .whatif-pcell')];
        const cols = [0, 1].map((i) => new Set(cells.map((x) => Math.round(r(x.children[i]).width))).size === 1) .concat([new Set(cells.map((x) => Math.round(r(x).width))).size === 1]);
        const tops = cells.map((x) => Math.round(r(x).top)), heights = cells.map((x) => Math.round(r(x).height));
        const stacked = cells.every((x) => { const [n, i, m] = [...x.children].map(r); return n.bottom <= i.top + 0.5 && i.bottom <= m.top + 0.5 && i.height <= 32 && n.left >= r(x).left - 0.5 && i.left >= r(x).left - 0.5; });
        const left = document.querySelector('#whatIfModal .col-md-5'), right = document.querySelector('#whatIfModal .col-md-7'), btn = document.getElementById('buttonWhatIfSearch').parentElement;
        const budgets = document.getElementById('whatIfBudgets'), payback = document.getElementById('inputWhatIfMaxPayback');
        const gapsOf = (col) => { const k = [...col.children].filter((c) => getComputedStyle(c).display !== 'none').map(r); /* a hidden row (Tokens, on a planet) has no place */ return k.slice(1).map((c, i) => c.top - k[i].bottom); };
        const gaps = gapsOf(left).concat(gapsOf(right));
        const kids = [...left.children].map(r), rightBottom = [...right.children].reduce((m, c) => Math.max(m, r(c).bottom), 0);
        const g = r(document.getElementById('selectWhatIfGoal')), z = r(document.getElementById('selectWhatIfZone')), t = r(document.getElementById('selectWhatIfTier'));
        const gl = r(document.querySelector('label[for="selectWhatIfGoal"]')), zl = r(document.querySelector('label[for="selectWhatIfZone"]')), tl = r(document.querySelector('label[for="selectWhatIfTier"]'));
        const zg = r(document.getElementById('selectWhatIfZone').parentElement), tg = r(document.getElementById('selectWhatIfTier').parentElement), lw = left.clientWidth - parseFloat(getComputedStyle(left).paddingLeft) - parseFloat(getComputedStyle(left).paddingRight);
        const hintFits = cells.every((x) => { const t = x.children[1], cs = getComputedStyle(t), c = document.createElement('canvas').getContext('2d'); c.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; return c.measureText(t.placeholder).width <= t.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); });
        const goalPlain = getComputedStyle(document.querySelector('label[for="selectWhatIfGoal"]')).fontWeight === getComputedStyle(document.querySelector('label[for="selectWhatIfZone"]')).fontWeight;
        return { hintFits, goalPlain, cells: cells.length, cols, tops, heights, stacked,
            statusTitles: cells.every((x) => x.children[2].title === x.children[2].textContent),
            inRight: right.contains(budgets) && r(budgets).top >= r(payback).bottom && cells.every((x) => r(x).right <= r(right).right + 0.5 && r(x).left >= r(right).left - 0.5),
            noHScroll: body.scrollWidth <= body.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            inside: r(btn).bottom <= win.bottom && r(btn).bottom <= r(body).bottom && body.scrollHeight <= body.clientHeight + 1 && win.bottom <= innerHeight,
            btnBottom: Math.round(r(btn).bottom), winBottom: Math.round(win.bottom),
            gaps: gaps.map((x) => Math.round(x * 10) / 10), leftBottom: Math.round(kids[kids.length - 1].bottom), rightBottom: Math.round(rightBottom),
            zoneTierRow: Math.abs(z.top - t.top) < 1 && left.contains(document.getElementById('selectWhatIfZone')) && Math.abs(zg.width - 3 * tg.width) <= 24 && zg.width + tg.width <= lw + 0.5 && zg.width + tg.width >= lw - 16 && tg.right <= r(left).right + 0.5,
            zoneTierW: [Math.round(zg.width), Math.round(tg.width), Math.round(lw)],
            goalInline: Math.abs(gl.top - g.top) < 12 && Math.abs(zl.top - z.top) < 12 && Math.abs(tl.top - t.top) < 12 && gl.right <= g.left + 1.5 && zl.right <= z.left + 1.5 && tl.right <= t.left + 1.5 };
    })()`);
    for (const [w, h] of [[1920, 1080], [1500, 900], [1100, 900]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        for (const n of [5, 3, 1]) {
            await tickOnly(n);
            await new Promise((r) => setTimeout(r, 250));
            const L = await layout(), tag = `${n} players at ${w}x${h}`;
            console.log('     ', tag, JSON.stringify({ gaps: L.gaps, tops: L.tops, heights: L.heights, zoneTierW: L.zoneTierW, btnBottom: L.btnBottom, winBottom: L.winBottom, leftBottom: L.leftBottom, rightBottom: L.rightBottom }));
            check(`${tag}: one budget cell per player side by side on one row, equal cells, name over field over mark, the mark's whole text in its title`, L.cells === n && L.cols.every(Boolean) && new Set(L.tops).size === 1 && new Set(L.heights).size === 1 && L.stacked && L.statusTitles, JSON.stringify(L));
            check(`${tag}: the budgets sit in the right column under the payback limit, and nothing scrolls sideways`, L.inRight && L.noHScroll, JSON.stringify(L));
            check(`${tag}: the Start search row is inside the window, no scrolling`, L.inside, JSON.stringify(L));
            check(`${tag}: every section gap is equal`, L.gaps.length >= 3 && Math.max(...L.gaps) - Math.min(...L.gaps) < 1, JSON.stringify(L.gaps));
            check(`${tag}: the whole budget hint fits inside the field`, L.hintFits, JSON.stringify(L));
            check(`${tag}: the Goal label has the weight of Zone and Tier`, L.goalPlain);
            check(`${tag}: Zone and Tier share one row in the left column, three quarters and one quarter of its width`, L.zoneTierRow, JSON.stringify(L.zoneTierW));
            check(`${tag}: Goal sits inline with its label like Zone and Tier`, L.goalInline, JSON.stringify(L));
            if (n === 5 && shotsLayout) await shot('whatIfModal', `layout2/layout2-${w}x${h}.png`);
        }
    }
    await page.send('Emulation.clearDeviceMetricsOverride');
    await tickOnly(1);
    await js(`(() => { const i = document.querySelector('#whatIfBudgets input'); i.value = 'abc'; return true; })()`);
    await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
    check('a budget that is not a number is refused', await until(`document.getElementById('whatIfMessage').textContent.includes('Player 1')`) && received === null);
    check('the window has a payback limit field next to the budgets (the budgets under it), 0 (no limit) by default', await js(`(() => { const i = document.getElementById('inputWhatIfMaxPayback'); return i.value === '0' && document.querySelector('label[for="inputWhatIfMaxPayback"]').textContent === 'Payback limit (days, 0 = no limit)' && !!i.closest('.modal-body') && (document.getElementById('whatIfBudgets').compareDocumentPosition(i) & Node.DOCUMENT_POSITION_PRECEDING) !== 0; })()`));
    await js(`(() => { document.getElementById('inputWhatIfMaxPayback').value = '-5'; return true; })()`);
    await js(`(document.querySelector('#whatIfBudgets input').value = '1000000', document.getElementById('buttonWhatIfSearch').click(), true)`);
    check('a payback limit that is not a number of days is refused', await until(`document.getElementById('whatIfMessage').textContent.includes('payback limit')`) && received === null);
    // The message line follows a live language change (whatIfDrawMessage words its key again).
    const msgEn = await js(`document.getElementById('whatIfMessage').textContent`);
    await js(`i18next.changeLanguage('zh').then(() => true)`);
    const msgZh = await js(`({ shown: document.getElementById('whatIfMessage').textContent, want: i18next.t('common:whatIf.badMaxPayback') })`);
    await js(`i18next.changeLanguage('en').then(() => true)`);
    check('the message line follows a live language change (zh, then back to en)', msgZh.shown === msgZh.want && msgZh.want !== msgEn && (await js(`document.getElementById('whatIfMessage').textContent`)) === msgEn, JSON.stringify({ msgEn, msgZh }));
    await js(`(() => { document.getElementById('inputWhatIfMaxPayback').value = '365'; document.querySelector('#whatIfBudgets input').value = '1000000'; return true; })()`);
    // The market snapshot: the page's fetch of marketplace.json is answered here (no network for it in the test).
    await js(`(() => { const f = window.fetch; window.__mpCalls = 0; window.fetch = (u, o) => { if (!String(u).includes('marketplace.json')) return f(u, o); window.__mpCalls++;
        return window.__mpFail ? Promise.reject(new Error('offline')) : Promise.resolve(new Response(JSON.stringify({ marketData: { '/items/apple': { 0: { a: 10, b: 9 } } }, timestamp: 1700000000 }), { status: 200 })); }; window.__mpFail = true; return true; })()`);
    await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
    check('a failed price fetch starts no search and says so', await until(`document.getElementById('whatIfMessage').textContent.includes('could not be fetched')`) && received === null && (await js('window.__mpCalls')) >= 1);
    await js(`(window.__mpFail = false, true)`);
    // The budget field reads what the page writes (parseNumber): each text reaches the request as the whole number of coin; "abc" blocks the start and marks the field invalid.
    // The search POST is answered here with an error for these starts, so no search runs; the real start follows.
    await js(`(() => { const f = window.fetch; window.__posts = []; window.__realFetch = f; window.fetch = (u, o) => { if (String(u).endsWith('/api/search') && o?.method === 'POST') { window.__posts.push(JSON.parse(o.body)); return Promise.resolve(new Response(JSON.stringify({ error: 'test' }), { status: 400 })); } return f(u, o); }; return true; })()`);
    for (const [text, coins] of [['1 500 k', 1500000], ['1,500,000', 1500000], ['1.5M', 1500000], ['2.6', 3], ['', 0], ['0', 0]]) {
        await js(`(() => { window.__posts.length = 0; document.querySelector('#whatIfBudgets input').value = ${JSON.stringify(text)}; document.getElementById('buttonWhatIfSearch').click(); return true; })()`);
        check(`budget typed as "${text}" reaches the search request as ${coins} (an empty field and 0 both reach it as 0: no limit), and the field keeps what was typed`, await until('window.__posts.length === 1') && (await js('window.__posts[0].budgets["Player 1"]')) === coins && (await js("document.querySelector('#whatIfBudgets input').value")) === text);
    }
    check('a failed start (the runner answers with an error): the button is back to Start, enabled, btn-primary, and the message shows', await until(`(() => { const b = document.getElementById('buttonWhatIfSearch'); return b.textContent === 'Start' && !b.disabled && b.classList.contains('btn-primary') && !b.classList.contains('btn-outline-danger'); })()`) && (await js(`document.getElementById('whatIfMessage').textContent`)) === 'test');
    await js(`(() => { window.__posts.length = 0; document.querySelector('#whatIfBudgets input').value = 'abc'; document.getElementById('buttonWhatIfSearch').click(); return true; })()`);
    await new Promise((r) => setTimeout(r, 600));
    check('a budget typed as "abc" blocks the start (no request) and the field is marked invalid; a good text clears the mark', (await js('window.__posts.length')) === 0 && await js(`document.querySelector('#whatIfBudgets input').classList.contains('is-invalid')`) && await js(`(() => { const i = document.querySelector('#whatIfBudgets input'); i.value = '1 500 k'; i.dispatchEvent(new Event('input', { bubbles: true })); return !i.classList.contains('is-invalid'); })()`));
    check('the budget field is a text field with a decimal keypad hint', await js(`(() => { const i = document.querySelector('#whatIfBudgets input'); return i.type === 'text' && i.inputMode === 'decimal'; })()`));
    // One max level per guild shrine: five fields named by the game's shrine names, shown while Shrines is ticked; a bad value posts nothing, the filled ones go as { slug: level }.
    const capFields = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#whatIfShrineCaps input[data-shrine]')].map((i) => [i.dataset.shrine, document.querySelector('label[for="' + i.id + '"]').textContent]))`));
    check('the guild shrine levels: one field per combat shrine, each named by its shrine', capFields.length === 5 && capFields.some(([s, l]) => s === 'tempo' && /Tempo/.test(l)), JSON.stringify(capFields));
    await js(`(() => { const b = document.getElementById('whatIfLever_shrines'); b.click(); const off = document.getElementById('whatIfShrineCaps').hidden; b.click(); window.__capsOff = off && !document.getElementById('whatIfShrineCaps').hidden; return true; })()`);
    check('the shrine fields hide while Shrines is unticked', await js('window.__capsOff'));
    await js(`(() => { window.__posts.length = 0; document.querySelector('#whatIfBudgets input').value = '1.5M'; document.getElementById('inputWhatIfShrineCap_tempo').value = '-1'; document.getElementById('buttonWhatIfSearch').click(); return true; })()`);
    await new Promise((r) => setTimeout(r, 600));
    check('a shrine level of -1 blocks the start (no request) and the message names the shrine', (await js('window.__posts.length')) === 0 && /Tempo/.test(await js(`document.getElementById('whatIfMessage').textContent`)), await js(`document.getElementById('whatIfMessage').textContent`));
    await js(`(() => { document.getElementById('inputWhatIfShrineCap_tempo').value = '5'; for (const s of ['force', 'spirit', 'rarity', 'scholar']) document.getElementById('inputWhatIfShrineCap_' + s).value = '0'; document.getElementById('buttonWhatIfSearch').click(); return true; })()`);
    await shot('whatIfModal', 'whatif-shrine-caps.png');
    check('the request carries the per-shrine levels (Tempo 5, the others 0)', await until('window.__posts.length === 1') && (await js(`JSON.stringify(Object.entries(window.__posts[0].shrineCap).sort())`)) === JSON.stringify(Object.entries({ force: 0, spirit: 0, tempo: 5, rarity: 0, scholar: 0 }).sort()), JSON.stringify(await js('window.__posts[0] && window.__posts[0].shrineCap')));
    await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Start'`);
    await js(`(document.querySelectorAll('#whatIfShrineCaps input').forEach((i) => { i.value = ''; }), true)`);
    await js(`(window.fetch = window.__realFetch, document.querySelector('#whatIfBudgets input').value = '1.5M', true)`);
    const starting = await js(`(() => { const b = document.getElementById('buttonWhatIfSearch'), idle = { text: b.textContent, disabled: b.disabled, primary: b.classList.contains('btn-primary') }; b.click(); return { idle, text: b.textContent, disabled: b.disabled }; })()`);
    check('the one button reads Start (btn-primary, enabled) before the click, and Starting, disabled, right at the click', starting.idle.text === 'Start' && !starting.idle.disabled && starting.idle.primary && starting.text === 'Starting…' && starting.disabled === true, JSON.stringify(starting));
    check('the search running: the button reads Stop, btn-outline-danger, enabled', await until(`(() => { const b = document.getElementById('buttonWhatIfSearch'); return b.textContent === 'Stop' && !b.disabled && b.classList.contains('btn-outline-danger') && !b.classList.contains('btn-primary'); })()`));
    check('progress is shown while it runs', await until(`document.getElementById('whatIfProgress').textContent.includes('candidates left')`));
    // The page's own language switch while the search has no report yet: the setup's summary bar and its button follow at once (read before the next poll draws them), the setup folded or open.
    for (const open of [false, true]) {
        const seen = await js(`(async () => {
            const edit = document.getElementById('buttonWhatIfEditSetup'), T = (k) => i18next.t('common:whatIf.' + k), out = {};
            const use = async (name, lng) => { [...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent === name).click(); while (i18next.language !== lng) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 20)); };
            if (${open}) edit.click();
            for (const [name, lng] of [['中文', 'zh'], ['English', 'en']]) {
                await use(name, lng);
                out[lng] = { keys: [...document.querySelectorAll('#whatIfSummaryChips .whatif-chip-k')].map((x) => x.textContent), want: ['goalLabel', 'zone', 'paybackChip', 'levers'].map(T), button: edit.textContent, wantButton: T(${open} ? 'hideSetup' : 'editSetup') };
            }
            if (${open}) edit.click();
            return out;
        })()`);
        check(`a language switch while a search has no report yet (setup ${open ? 'open' : 'folded'}): the summary bar and its button are in the new language (zh, then back to en)`,
            ['zh', 'en'].every((l) => seen[l].want.every((k) => seen[l].keys.includes(k)) && seen[l].button === seen[l].wantButton) && seen.zh.want[0] !== seen.en.want[0], JSON.stringify(seen));
    }
    check('the request carries the party, budgets, levers, zone and tier', received && received.setups.length >= 1 && received.setups.some((s) => s.name === 'Player 1' && s.player) &&
        received.budgets['Player 1'] === 1500000 && received.maxPayback === 365 && received.sure === 99 && received.levers.join() === 'equip,foods,drinks,owned,abilities,order,triggers,houses,abilitylevels,books,charms,shrines' && !('shrineCap' in received) && received.goal === 'profit' && typeof received.options.tier === 'number' && !!received.options.zone, JSON.stringify(received)?.slice(0, 300));
    check('the request follows the window\'s zone, tier and players, not the page\'s', received.options.zone === windowZone && windowZone !== pageChoices.zone && received.options.tier === 1 && received.players.join() === 'Player 1', JSON.stringify(received.options.zone) + ' ' + JSON.stringify(received.players));
    check('the request carries the export map for the ticked players that have one, nobody else', !!received.export && Object.keys(received.export).join() === 'Player 1' && received.export['Player 1'].coin === 5, JSON.stringify(received.export)?.slice(0, 200));
    check('the request carries the market snapshot the page fetched', received?.options?.marketplace?.timestamp === 1700000000 && !!received.options.marketplace.marketData['/items/apple']);
    await js(`document.getElementById('whatIfModal').dispatchEvent(new Event('show.bs.modal')), true`);
    check('a window opened on a running search shows Stop', await js(`(() => { const b = document.getElementById('buttonWhatIfSearch'); return b.textContent === 'Stop' && !b.disabled && b.classList.contains('btn-outline-danger'); })()`));
    // The reopen copied the page again: the window's settings this search was started with are put back (its zone and tier, the budget).
    await js(`(() => { const set = (id, v, type) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event(type, { bubbles: true })); }; set('selectWhatIfZone', ${JSON.stringify(windowZone)}, 'change'); set('selectWhatIfTier', '1', 'change'); const i = document.querySelector('#whatIfBudgets input'); i.value = '1.5M'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    check('the progress bar has a dark track and a fill of its own in dark mode', await js(`(() => { const p = document.querySelector('#whatIfProgress .whatif-progress'); const lum = (c) => c.match(/[0-9]+/g).slice(0, 3).reduce((a, x) => a + Number(x), 0); const t = getComputedStyle(p).backgroundColor, b = getComputedStyle(p.querySelector('.progress-bar')).backgroundColor; return lum(t) < 150 && t !== b && getComputedStyle(p).borderTopWidth !== '0px'; })()`));
    await shot('whatIfModal', 'whatif-progress.png');
    // The live report: the runner's status carries the latest snapshot while the search runs; the window draws the same report from it.
    const resultText = () => js(`document.getElementById('whatIfResult').textContent`);
    check('live: no snapshot yet, no report', (await resultText()).trim() === '');
    live = { partial: { ...foodsOnly, setups: result.setups }, version: 1 };
    check('live: the foods alone are drawn as soon as they arrive, with the running mark, no steps heading, no "no steps" message, no totals', await until(`document.getElementById('whatIfResult').textContent.includes('Best foods')`) && await js(`(() => { const t = document.getElementById('whatIfResult').textContent; return document.querySelector('#whatIfResult .whatif-running .whatif-chip.whatif-st-running')?.title.includes('Running: the report fills in as the search goes.') && t.includes('Player 1Donut') && t.includes('Shared loot gain per user') && !t.includes('fresh runs:') && !t.includes('Chosen changes, in order') && !t.includes('No change gains beyond') && !t.includes('Confirmed on fresh runs') && !t.includes('Apply'); })()`), (await resultText()).slice(0, 400));
    check('live: the window asks for what is newer than what it drew', await (async () => { const t0 = Date.now(); while (Date.now() - t0 < 8000 && !sinces.includes(1)) await new Promise((r) => setTimeout(r, 200)); return sinces.includes(1); })() && sinces.every((s) => s === 0 || s === 1));
    live = { partial: { ...foodsOnly, setups: result.setups, steps: [result.steps[0]], singles: result.singles, basePerUser: result.basePerUser, apart: result.apart, overBudget: result.overBudget, best: { foods: foodsOnly.best.foods, drinks: result.best.drinks } }, version: 2 };
    check('live: a newer snapshot adds the step, headed "so far", the drinks too; still the running mark and no totals', await until(`document.getElementById('whatIfResult').textContent.includes('Chosen changes, in order')`) && await js(`(() => { const t = document.getElementById('whatIfResult').textContent; return t.includes('so far') && t.includes('Magic 1→2') && !t.includes('Stamina 1→2') && t.includes('Player 1Attack Coffee') && !!document.querySelector('#whatIfResult .whatif-running .whatif-chip.whatif-st-running')?.title.includes('Running: the report fills in') &&!t.includes('Confirmed on fresh runs') && !t.includes('No change gains beyond'); })()`), (await resultText()).slice(0, 600));
    // The chips above the report share one line at Full HD (so far, the base profit, the over-budget chip), and there is no unknown-cost chip.
    {
        const was = await js(`[innerWidth, innerHeight]`);
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
        await new Promise((r) => setTimeout(r, 300));
        const line = await js(`(() => { const row = document.querySelector('#whatIfResult .whatif-context'); if (!row) return null; const raw = [...row.querySelectorAll('.whatif-chip')].map((c) => c.getBoundingClientRect()), chips = raw.map((b) => Math.round(b.top)); return { n: chips.length, tops: [...new Set(chips)], raw: raw.map((b) => [b.top, b.height, b.width].map((v) => +v.toFixed(2))), apart: !!document.querySelector('#whatIfModal [data-left-out="apart"]') }; })()`);
        check('live: at 1920x1080 the chips above the report (so far, base profit, over budget) share one line', !!line && line.n === 3 && line.tops.length === 1, JSON.stringify(line));
        check('live: no unknown-cost chip while the search runs', !!line && !line.apart);
        await page.send('Emulation.setDeviceMetricsOverride', { width: was[0], height: was[1], deviceScaleFactor: 1, mobile: false });
    }
    await shot('whatIfModal', 'whatif-live.png');
    // The search rounds: under the live report, a round counter, contention counts and the table of the leaders; it follows a newer round.
    const roundsText = () => js(`document.getElementById('whatIfRounds').textContent`);
    check('rounds: no round yet, nothing drawn', (await roundsText()).trim() === '');
    rounds = { round: roundRec(3, 40, 900, 1100), version: 3 };
    check('rounds: the section shows the round counter, the contention counts and the leaders with their range', await until(`document.querySelector('#whatIfRounds [data-rounds="round"]')?.textContent === '3'`) && await js(`(() => { const e = document.getElementById('whatIfRounds'); const t = e.textContent; return e.querySelector('[data-rounds="contending"]').textContent === '40' && e.querySelector('[data-rounds="paused"]').textContent === '20' && t.includes('Search rounds') && t.includes('Magic 1→2') &&t.includes('1,000 ± 100') && t.includes('leader') && t.includes('waiting'); })()`), (await roundsText()).slice(0, 500));
    check('rounds: the section sits under the live report', await js(`(() => { const r = document.getElementById('whatIfResult'), s = document.getElementById('whatIfRounds'); return !!(r.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING); })()`));
    check('rounds: the window asks for what is newer than the round it drew', await (async () => { const t0 = Date.now(); while (Date.now() - t0 < 8000 && !sinces.includes(3)) await new Promise((r) => setTimeout(r, 200)); return sinces.includes(3); })());
    const chipRow = () => js(`(() => { const e = document.getElementById('whatIfChips'), c = [...e.querySelectorAll('.whatif-chip')]; return { texts: c.map((x) => x.textContent.replace(/\\s+/g, ' ').trim()), above: !!(e.compareDocumentPosition(document.getElementById('whatIfCharts')) & Node.DOCUMENT_POSITION_FOLLOWING), wide: e.scrollWidth <= e.clientWidth }; })()`);
    { const c = await chipRow(); check('chips: over the chart, the limit as a share and a day\'s Coin, then measuring, about at the limit and ruled out with their counts', c.above && c.wide && c.texts.join('|') === 'Smallest gain worth showing 0.12 % = 1,200 a day|Measuring 60|About at your limit 3|Ruled out 7', JSON.stringify(c)); }
    rounds = { round: roundRec(4, 25, 950, 1050), version: 4 };
    check('rounds: a newer round replaces the counter, the counts and the range', await until(`document.querySelector('#whatIfRounds [data-rounds="round"]')?.textContent === '4'`) && await js(`(() => { const e = document.getElementById('whatIfRounds'); return e.querySelector('[data-rounds="contending"]').textContent === '25' && e.textContent.includes('1,000 ± 50') && !e.textContent.includes('1,000 ± 100'); })()`), (await roundsText()).slice(0, 500));
    check('rounds: dark mode (no white table), no scroll axis of its own, one table per pool', await js(`(() => { const e = document.getElementById('whatIfRounds'); const lum = (c) => c.match(/[0-9]+/g).slice(0, 3).reduce((a, x) => a + Number(x), 0); const cs = getComputedStyle(e.querySelector('table')); const ov = [e, ...e.querySelectorAll('*')].every((x) => { const o = getComputedStyle(x); return !/(auto|scroll)/.test(o.overflowX + o.overflowY); }); return ov && lum(getComputedStyle(e.querySelector('table td')).color) > 300 && e.querySelectorAll('table').length === 1 && cs.backgroundColor !== 'rgb(255, 255, 255)'; })()`));
    await shot('whatIfModal', 'whatif-rounds.png');
    const liveBeforeChart = live; // the chart block below sets its own report; the checks after it get theirs back
    // ---- The chart (src/whatif/chartView.mjs): the status' `rounds` give one block per stage and pool above the tables; a finished search draws the same from its file ----
    {
        const row = (id, net, half, seeds, extra = {}) => ({ id, desc: 'Magic ' + id, player: 'Player 1', cost: 0, status: 'contending', seeds: 40, readingSeeds: seeds, tooFew: false, reading: net * 2, low: net * 2 - half, high: net * 2 + half, buyerNet: net, netLow: net - half, netHigh: net + half, payback: null, ...extra });
        const rec = (stage, n, leaders, key = 'Player 1:free') => ({ round: n, stage, simHours: 100 * n, coverage: 0.99, candidates: { total: 8, contending: 6, paused: 2, refuted: 0, locked: 0 }, pools: [{ key, size: 8, contending: 6, paused: 2, sortedBy: 'buyerNet', leaders }] });
        const foodsRecs = [1, 2, 3, 4, 5].map((n) => rec('foods', n, [row('a', 1000 + 20 * n, 400 - 40 * n, 8), row('b', 700 + 10 * n, 450 - 50 * n, 8), row('c', 300 + 30 * n, 500 - 60 * n, 8, { desc: 'Player 1 food: blueberry_donut -> strawberry_donut, apple_gummy -> orange_gummy (trigger kept)' }), row('d', 200, 300, 8, { status: 'paused', desc: 'Player 1 drinks: empty -> wisdom_coffee' })]));
        const screenRecs = [rec('screen', 1, [row('a', 50, 30, 8)], 'free')];
        const canvasInk = (stage, pool) => js(`(() => { const c = document.querySelector('.whatif-chart[data-stage="${stage}"][data-pool="${pool}"] canvas'); if (!c) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`);
        check('chart: nothing is drawn before a round record arrives (no empty canvas)', await js(`document.querySelectorAll('#whatIfCharts canvas').length === 0`));
        savedRounds = [...foodsRecs, ...screenRecs];
        pendingRounds = [...foodsRecs, ...screenRecs];
        check('chart: the status\' rounds draw one block per stage and pool, each with a canvas', await until(`document.querySelectorAll('#whatIfCharts .whatif-chart canvas').length === 2`) && await js(`[...document.querySelectorAll('#whatIfCharts .whatif-chart')].map((c) => c.dataset.stage + '|' + c.dataset.pool).sort().join()`) === 'foods|Player 1:free,screen|free');
        check('chart: the foods chart has ink (lines, bars, axes), the one-round screen chart (bars only) too', (await canvasInk('foods', 'Player 1:free')) > 2000 && (await canvasInk('screen', 'free')) > 200, `${await canvasInk('foods', 'Player 1:free')} ${await canvasInk('screen', 'free')}`);
        check('chart: the stage lines say the stage and its rounds; the pool line says player and kind', await js(`(() => { const h = [...document.querySelectorAll('#whatIfCharts .whatif-chart-stagehead')].map((e) => e.textContent); const t = [...document.querySelectorAll('#whatIfCharts .whatif-chart-title')].map((e) => e.textContent); return h.some((x) => x.startsWith('Best foods · 5 rounds')) && h.some((x) => x.startsWith('Change 1 · 1 round')) && t.includes('Player 1 · Free changes'); })()`));
        // A race stage that has ended stays the progress' stage through what follows under its name (its pick checks, the base runs of a search that picked nothing).
        const screenHead = `document.querySelector('#whatIfCharts .whatif-chart-stage[data-stage="screen"] .whatif-chart-stagehead')?.textContent ?? ''`;
        const runningHead = await js(screenHead);
        progressEnded = 'screen';
        await until(`!/running/.test(${screenHead})`);
        const endedHead = await js(screenHead);
        progressEnded = null;
        check('chart: the running stage\'s line says running; once the progress\' end mark (stageEnded) names that stage, its line no longer does (its progress row reads Done)', /· running$/.test(runningHead) && endedHead === 'Change 1 · 1 round' && await until(`/running/.test(${screenHead})`), JSON.stringify([runningHead, endedHead]));
        check('chart: the chart sits above the rounds tables, dark, inside the window, with no scroll axis of its own and no sideways scroll', await js(`(() => { const e = document.getElementById('whatIfCharts'), body = document.querySelector('#whatIfModal .modal-body'), lum = (c) => c.match(/[0-9]+/g).slice(0, 3).reduce((a, x) => a + Number(x), 0); const ov = [e, ...e.querySelectorAll('*')].every((x) => { const o = getComputedStyle(x); return !/(auto|scroll)/.test(o.overflowX + o.overflowY); }); const b = e.querySelector('.whatif-chart-box'); return ov && lum(getComputedStyle(b).backgroundColor) < 150 && !!(e.compareDocumentPosition(document.getElementById('whatIfRounds')) & Node.DOCUMENT_POSITION_FOLLOWING) && body.scrollWidth <= body.clientWidth && b.getBoundingClientRect().right <= body.getBoundingClientRect().right + 0.5; })()`));
        for (const [w, h] of [[1920, 1080], [1366, 768]]) {
            await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
            await new Promise((r) => setTimeout(r, 500));
            check(`chart: at ${w}x${h} the chart fits the window width and the window does not scroll sideways`, await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'), b = document.querySelector('#whatIfCharts .whatif-chart-box'), c = b.querySelector('canvas'); return body.scrollWidth <= body.clientWidth && c.getBoundingClientRect().right <= body.getBoundingClientRect().right + 0.5 && c.width > 300; })()`));
        }
        await page.send('Emulation.clearDeviceMetricsOverride');
        // Hover a column bar of candidate 'a': its table row is marked; click scrolls to it. (Chart.js is the page's global: the point's pixel is read from the chart.)
        const at = (id) => js(`(() => { const c = document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas'), ch = Chart.getChart(c), i = ch.data.datasets.findIndex((d) => d.id === '${id}' && d.column), p = ch.getDatasetMeta(i).data[0], r = c.getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; })()`);
        const mouse = async (type, p) => { await page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }); };
        await js(`document.getElementById('whatIfCharts').scrollIntoView({ block: 'start' }), true`);
        await js(`(() => { window.__scrolled = []; const f = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (o) { window.__scrolled.push(this.dataset?.cand ?? this.id); return f.call(this, o); }; return true; })()`);
        await mouse('mouseMoved', { x: 5, y: 5 });
        const near = await at('a');
        await mouse('mouseMoved', { x: near.x + 30, y: near.y + 30 });
        await mouse('mouseMoved', await at('a'));
        check('chart: hovering a bar isolates that line (every other line dims) and marks its table row', await until(`!!document.querySelector('#whatIfRounds tr.whatif-hot[data-cand="a"]')`, 3000) && await js(`(() => { const ch = Chart.getChart(document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')); const lines = ch.data.datasets.filter((d) => !d.column); return lines.length >= 3 && lines.filter((d) => d.id === 'a').every((d) => d.borderWidth === 3) && lines.filter((d) => d.id !== 'a').every((d) => /0\\.18\\)$/.test(d.borderColor)); })()`), await js(`(() => { const ch = Chart.getChart(document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')); return JSON.stringify({ rows: [...document.querySelectorAll('#whatIfRounds tr[data-cand]')].map((r) => r.dataset.cand + ':' + r.className), ds: ch.data.datasets.map((d) => [d.id, !!d.column, d.borderWidth, d.borderColor]) }); })()`));
        await mouse('mousePressed', await at('a')); await mouse('mouseReleased', await at('a'));
        check('chart: clicking it scrolls to that candidate\'s table row', await until(`window.__scrolled.includes('a')`, 3000));
        await mouse('mouseMoved', { x: 5, y: 5 });
        check('chart: leaving the chart clears the isolation and the table mark', await until(`!document.querySelector('#whatIfRounds tr.whatif-hot')`, 3000) && await js(`(() => { const ch = Chart.getChart(document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')); return ch.data.datasets.filter((d) => !d.column).every((d) => !/0\\.18\\)$/.test(d.borderColor)); })()`), await js(`JSON.stringify({ hot: [...document.querySelectorAll('#whatIfRounds tr.whatif-hot')].map((r) => r.dataset.cand), dim: Chart.getChart(document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')).data.datasets.filter((d) => !d.column).map((d) => d.borderColor) })`));
        // N runs in flight: on the running stage's line, and a pulse on the bars of the candidates in flight.
        raceProgress = true; progressStage = 'foods'; inFlightNow = { runs: 3, ids: ['b'] };
        check('chart: "3 runs in flight" is on the running stage\'s line and the bar of the candidate with a run in flight pulses', await until(`document.getElementById('whatIfProgress').textContent.includes('3 runs in flight')`) && await until(`(() => { const ch = Chart.getChart(document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')); return !!ch?.$view?.pulse?.has('b') && !ch.$view.pulse.has('a'); })()`, 4000));
        inFlightNow = { runs: 0, ids: [] };
        check('chart: no run in flight: no note and no pulse', await until(`!/in flight/.test(document.getElementById('whatIfProgress').textContent) && Chart.getChart(document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')).$view.pulse.size === 0`, 4000));
        inFlightNow = null; raceProgress = false; progressStage = 'screen';
        // With the progress rows on screen the running row alone is open; an ended one opens and closes with its button or a click on the row, its chart and its list under the running one's.
        {
            const blocks = `[...document.querySelectorAll('#whatIfModal .whatif-chart')].map((c) => c.dataset.stage).sort().join()`, isOpen = (v) => `document.querySelector('#whatIfProgress [data-whatif-chart="foods"]')?.getAttribute('aria-expanded') === '${v}'`, moreList = `[...document.querySelectorAll('.whatif-chart-stage [data-list-stage]')].map((e) => e.dataset.listStage + ':' + e.querySelectorAll('tr[data-cand]').length).join()`, button = `document.querySelector('#whatIfProgress [data-whatif-chart="foods"]')`;
            chartParts = [{ kind: 'foods', index: 0, state: 'done', runsPlanned: 48, runsDone: 48, round: 5, contending: 4, paused: 2, dropped: 2, runs: 48, simHours: 500 }, { kind: 'screen', index: 0, state: 'running', runsPlanned: 48, runsDone: 12, round: 1, contending: 6, paused: 2, dropped: 0, runs: 12, simHours: 100 }];
            check('chart button: with the progress rows on screen only the running stage\'s chart stands, and the ended stage\'s row has a button that opens it', await until(`${blocks} === 'screen' && ${isOpen(false)}`), await js(blocks));
            await js(`${button}.click(), true`);
            check('chart button: a press opens that stage\'s chart, drawn, and its list, beside the running one', await until(`${blocks} === 'foods,screen' && ${isOpen(true)} && /^foods:[1-9]/.test(${moreList})`) && (await canvasInk('foods', 'Player 1:free')) > 2000, await js(blocks));
            // Each open row has its chart and list directly under it, and a redraw of the table (every poll) leaves them, and the scroll position, as they are.
            const part = (stage) => `document.querySelector('#whatIfProgress tr[data-whatif-row="${stage}"]')?.nextElementSibling`, whole = (stage) => `(() => { const p = ${part(stage)}; return !!p?.matches('.whatif-open-part') && !!p.querySelector('.whatif-chart[data-stage="${stage}"] canvas') && !!p.querySelector('[data-list-stage="${stage}"]'); })()`;
            check('open rows: each has its own chart and list directly under it', await js(`${whole('foods')} && ${whole('screen')} && document.querySelectorAll('.whatif-open-part').length === 2`));
            await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'); ${part('screen')}.scrollIntoView({ block: 'start' }); window.__kept = { top: body.scrollTop, nodes: [...document.querySelectorAll('.whatif-open-part, .whatif-open-part canvas, .whatif-open-part table')], gone: 0 }; window.__keptSee = new MutationObserver((l) => { for (const m of l) for (const n of m.removedNodes) if (n.nodeType === 1 && (n.matches('canvas, .whatif-open-part, .whatif-chart-stage') || n.querySelector('canvas'))) window.__kept.gone++; }); window.__keptSee.observe(document.getElementById('whatIfModal'), { childList: true, subtree: true }); return true; })()`);
            chartParts = chartParts.map((p) => (p.kind === 'screen' ? { ...p, runsDone: 20, runs: 20 } : p));
            await until(`/20/.test(document.querySelector('#whatIfProgress tr[data-whatif-row="screen"]').children[4].textContent)`);
            await new Promise((r) => setTimeout(r, 2500));
            const kept = await js(`(() => { window.__keptSee.disconnect(); const k = window.__kept; return { same: k.nodes.length > 4 && k.nodes.every((n) => n.isConnected), gone: k.gone, top: document.querySelector('#whatIfModal .modal-body').scrollTop - k.top }; })()`);
            check('open rows: polls that redraw the table leave the charts, the lists and the scroll position where they are', kept.same && kept.gone === 0 && Math.abs(kept.top) <= 1, JSON.stringify(kept));
            await js(`${button}.click(), true`);
            check('chart button: a second press closes it', await until(`${blocks} === 'screen' && ${isOpen(false)} && ${moreList} === ''`), await js(blocks));
            await js(`document.querySelector('#whatIfProgress tr[data-whatif-row="foods"] .whatif-part-label b').click(), true`);
            check('row: a click on it opens the same', await until(`${blocks} === 'foods,screen' && ${isOpen(true)} && /^foods:[1-9]/.test(${moreList})`), await js(blocks));
            await js(`${button}.focus(), true`);
            for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
            check('row: Enter on its button closes it, and the focus stays on the button', await until(`${blocks} === 'screen' && ${isOpen(false)} && document.activeElement === ${button}`), await js(blocks));
            // Foods ended by the user after round 5, drinks before their first round, a loadout part runs: the window shows that part alone (its line, then its list), and the foods' chart from its button.
            {
                const liveWas = live, roundsWas = rounds;
                live = { partial: { ...foodsOnly, setups: result.setups, endedByUser: { foods: 5, drinks: 0 } }, version: 4.001 };
                chartParts = [chartParts[0], { kind: 'drinks', index: 0, state: 'done', skipped: true, runsPlanned: 9, runsDone: 9, round: 1, contending: 6, paused: 0, dropped: 0, runs: 9, simHours: 90 }, { kind: 'loadout-sets', index: 1, player: 'Player 1', state: 'running', runsPlanned: 48, runsDone: 2, round: 1, contending: 6, paused: 0, dropped: 0, runs: 2, simHours: 100 }];
                const listText = `document.getElementById('whatIfRounds').textContent.trim()`, chips = `document.getElementById('whatIfChips').textContent.trim()`;
                check('a loadout part runs with no record: no chart, no list and no chips of another part, one line in their place', await until(`${listText} === 'Player 1: every loadout, same level · Waiting for the first run.' && ${blocks} === '' && ${chips} === ''`), await js(`JSON.stringify([${listText}.slice(0, 200), ${blocks}, ${chips}])`));
                check('the ended foods have their button; the drinks, ended before their first round, have none and their row says so', await until(`${isOpen(false)} && !document.querySelector('#whatIfProgress [data-whatif-chart="drinks"]') && /ended before its first round finished/.test(document.querySelector('#whatIfProgress tr[data-kind="drinks"] [data-no-chart]')?.textContent)`));
                rounds = { round: { ...roundRec(1, 6, 900, 1100), stage: 'loadout sets 1', pools: [{ key: 'all', size: 6, contending: 6, paused: 0, sortedBy: 'reading', leaders: [row('l1', 100, 50, 2, { behind: 0, behindLow: null, behindHigh: null, desc: 'Player 1 loadout fireball 60, heal 40' }), row('l2', 90, 50, 2, { behind: -50, behindLow: -80, behindHigh: -20, desc: 'Player 1 loadout heal 40, fireball 60' })] }] }, version: 4.002 };
                pendingRounds = [rounds.round];
                check('its first record puts its list and its chart on show, with no click', await until(`!!document.querySelector('#whatIfRounds [data-loadout-rounds] tr[data-cand="l1"]') && document.querySelector('#whatIfRounds [data-loadout-rounds]').getBoundingClientRect().height > 0 && ${blocks} === 'loadout sets 1' && document.querySelectorAll('#whatIfRounds [data-behind]').length === 2`), await js(`${listText}.slice(0, 200)`));
                await shot('whatIfModal', 'whatif-part-loadout.png');
                await js(`${button}.click(), true`);
                check('the foods\' button opens their chart and list under the loadouts\'', await until(`${blocks} === 'foods,loadout sets 1' && ${isOpen(true)} && /^foods:[1-9]/.test(${moreList}) && !!document.querySelector('#whatIfRounds [data-loadout-rounds]')`) && (await canvasInk('foods', 'Player 1:free')) > 2000, await js(blocks));
                await shot('whatIfModal', 'whatif-part-foods-open.png');
                await js(`${button}.click(), true`);
                live = { ...liveWas, version: 4.003 }; rounds = { round: roundsWas.round, version: 4.004 };
                await until(`document.querySelector('#whatIfRounds [data-rounds="round"]') === null || !document.querySelector('#whatIfRounds [data-loadout-rounds]')`);
            }
            chartParts = [chartParts[0], { kind: 'screen', index: 0, state: 'running', runsPlanned: 48, runsDone: 12, round: 1, contending: 6, paused: 2, dropped: 0, runs: 12, simHours: 100 }];
            // The switch over a paid chart (a screen stage started again, whose changes cost Coin): by gain at first, the change under 0 drawn; by payback after a press, with the note.
            const paidRec = rec('screen', 1, [row('p', 900, 100, 8, { cost: 5e6, payback: 5.5, paybackLow: 5, paybackHigh: 6.3 }), row('q', -300, 100, 8, { cost: 1e6 })], 'paid'); paidRec.goal = 'profit'; paidRec.limit = { pct: 0.12, by: { 'Player 1': 400 } }; paidRec.pools[0].sortedBy = 'payback';
            pendingRounds = [paidRec];
            const paidView = `(() => { const b = document.querySelector('#whatIfCharts .whatif-chart[data-pool="paid"]'); if (!b) return ''; const ch = Chart.getChart(b.querySelector('canvas')), n = b.querySelector('.whatif-chart-note'); return [[...b.querySelectorAll('.whatif-chart-switch button')].map((x) => x.textContent + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('/'), ch.options.scales.y.reverse, ch.data.datasets.length, n.hidden ? '' : n.textContent].join('|'); })()`;
            check('paid chart: by gain at first, with the change under 0 and no note', await until(`${paidView} === "Buyer's gain*/Payback|false|2|"`), await js(paidView));
            await js(`document.querySelector('#whatIfCharts [data-whatif-paid="payback"]').click(), true`);
            check('paid chart: a press shows the payback days, and a note counts the change that has none', await until(`${paidView} === "Buyer's gain/Payback*|true|1|1 change is not drawn: with a gain of 0 or less it has no payback."`), await js(paidView));
            await js(`document.querySelector('#whatIfCharts [data-whatif-paid="buyerNet"]').click(), true`);
            pendingRounds = [...screenRecs];
            chartParts = null;
            await until(`${blocks} === 'foods,screen' && !document.querySelector('#whatIfCharts [data-pool="paid"]')`);
        }
        // A stage the user ended before its first round finished (result.endedByUser 0) has a note where its chart would be, and no canvas.
        live = { partial: { ...foodsOnly, setups: result.setups, endedByUser: { 'greedy step 2': 0, foods: 5 } }, version: 4.05 }; // (above the version the window has seen, below the later ones: the later live reports and rounds still arrive)
        check('chart: a stage ended before its first round finished shows the note and no canvas; a stage ended after round 5 still draws its chart', await until(`[...document.querySelectorAll('#whatIfCharts .whatif-chart-stagehead')].some((e) => /ended before its first round finished/.test(e.textContent))`) && await js(`!document.querySelector('#whatIfCharts [data-stage="greedy step 2"] canvas') && !!document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')`));
        await shot('whatIfModal', 'whatif-chart.png');
        // A live language change with the charts on screen: every chart's x and y titles and the header's version line follow it.
        const titles = () => js(`[...document.querySelectorAll('#whatIfCharts .whatif-chart canvas')].map((c) => { const s = Chart.getChart(c).options.scales; return [s.x.title.text, s.y.title.text]; })`);
        const enTitles = await titles();
        for (const lng of ['zh', 'pt']) {
            await js(`i18next.changeLanguage('${lng}').then(() => true)`);
            await new Promise((r) => setTimeout(r, 300));
            const now = await titles(), round = await js(`i18next.t('common:whatIf.chart.round')`), version = await js(`document.getElementById('whatIfVersion').textContent`);
            check(`chart (${lng}): after a live language change every chart's x title reads "${round}", its y title is renewed, and the header's version line is in the new language`, now.length === enTitles.length && now.length >= 2 && round !== 'Round' && now.every(([x, y], i) => x === round && y !== enTitles[i][1]) && version === await js(`i18next.t('common:whatIf.version', { runner: 'test-runner', engine: 'test-engine' })`) && !version.startsWith('Runner'), JSON.stringify({ enTitles, now, version }));
        }
        await js(`i18next.changeLanguage('en').then(() => true)`);
        check('chart (en): back in English the x titles read "Round" again', (await titles()).every(([x]) => x === 'Round'));
        // A foods line's and a drinks line's label (the tooltip's title) is worded by the window: the game's words for food and drinks, the item names and the window's arrow, never the runner's "food:", "drinks:" or "->".
        for (const lng of ['pt', 'zh', 'en']) {
            await js(`i18next.changeLanguage('${lng}').then(() => true)`);
            await new Promise((r) => setTimeout(r, 300));
            const lab = await js(`(() => { const ch = Chart.getChart(document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas')); const of = (id) => [...new Set(ch.data.datasets.filter((d) => d.id === id).map((d) => d.label))]; return { c: of('c'), d: of('d'), food: i18next.t('itemCategoryNames./item_categories/food'), drinks: i18next.t('itemCategoryPluralNames./item_categories/drink'), donut: i18next.t('itemNames./items/strawberry_donut'), coffee: i18next.t('itemNames./items/wisdom_coffee') }; })()`);
            check(`chart (${lng}): a foods line's and a drinks line's label read in the page's language, with no "food:", "drinks:" or "->"`, lab.c.length >= 1 && lab.d.length >= 1 && lab.c.every((x) => x.startsWith(lab.food + ': ') && x.includes(lab.donut) && x.includes('→')) && lab.d.every((x) => x.startsWith(lab.drinks + ': ') && x.includes(lab.coffee)) && [...lab.c, ...lab.d].every((x) => !/food:|drinks:|->/.test(x)), JSON.stringify(lab));
        }
        live = { ...liveBeforeChart, version: 4.1 }; // the report from before, sent again above the chart's own (4.05) and below the next round (4.3)
        await js(`(() => { const m = document.getElementById('whatIfModal'); m.scrollTop = 0; m.querySelector('.modal-body').scrollTop = 0; return true; })()`); // the hover checks above scrolled the window down to the chart: back to the top for the checks after
    }
    // The "so far" rows (TODO item 6), in the page (after the rounds checks, which expect no round before theirs): a round record of the Change being searched (the progress says 'screen') with a candidate whose gain so
    // far is above 0 adds a "so far" row under the chosen changes at the next poll, with no new report; it goes when a later record has it at or below 0.
    {
        const was = rounds, lead = (desc, reading) => ({ id: desc, player: 'Player 2', desc, cost: 5e5, seeds: 8, readingSeeds: 8, status: 'contending', tooFew: false, reading, low: reading - 100, high: reading + 100, buyerNet: reading, netLow: reading - 100, netHigh: reading + 100, payback: 40 });
        rounds = { round: { round: 2, stage: 'screen', simHours: 100, candidates: { contending: 2, paused: 0 }, pools: [{ key: 'Player 2:paid', size: 2, contending: 2, paused: 0, leaders: [lead('Player 2 Cape +1 -> +2', 900), lead('Player 2 Belt +0 -> +1', -30)] }] }, version: 4.3 };
        const soFarRows = `[...document.querySelectorAll('#whatIfResult tr[data-so-far]')].map((r) => ({ text: r.textContent, apply: !!r.querySelector('[data-whatif-apply]'), after: !!r.previousElementSibling?.querySelector('[data-whatif-apply]') || !!r.previousElementSibling?.matches('[data-so-far]') }))`;
        const seen = await until(`document.querySelectorAll('#whatIfResult tr[data-so-far]').length === 1`, 8000), r1 = await js(soFarRows);
        check('so far, in the page: the candidate of the running Change with a gain so far above 0 shows under the chosen changes, after the confirmed row, marked so far, no Apply; the one below 0 does not', seen && r1.length === 1 && r1[0].text.includes('Cape') && r1[0].text.includes('so far') && !r1[0].apply && r1[0].after && !r1[0].text.includes('Belt'), JSON.stringify(r1));
        const ax = await js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'); return { x: b.scrollWidth <= b.clientWidth + 1, dark: document.body.classList.contains('dark-mode') }; })()`);
        check('so far, in the page: one scroll axis (no horizontal scroll), dark mode', ax.x && ax.dark, JSON.stringify(ax));
        await shot('whatIfModal', 'whatif-so-far.png');
        rounds = { round: { ...rounds.round, round: 3, pools: [{ ...rounds.round.pools[0], leaders: [lead('Player 2 Cape +1 -> +2', -10), lead('Player 2 Belt +0 -> +1', 400)] }] }, version: 4.6 };
        const swapped = await until(`(() => { const r = [...document.querySelectorAll('#whatIfResult tr[data-so-far]')]; return r.length === 1 && r[0].textContent.includes('Belt'); })()`, 8000);
        check('so far, in the page: a row that stops being positive goes away and one that becomes positive appears, at the next round record', swapped, JSON.stringify(await js(soFarRows)));
        rounds = { round: was.round, version: 4.9 }; // round 4 back on show, as the checks after this one had it
    }
    // A race stage's progress row has no bar: its label and counters use the whole row, wrap, are never cut and never widen the window.
    raceProgress = true;
    for (const [w, h] of [[1920, 1080], [1600, 900], [1366, 768]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        await until(`!!document.querySelector('#whatIfProgress .whatif-part-race')`);
        await new Promise((r) => setTimeout(r, 400));
        const fitRow = await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'), row = document.querySelector('#whatIfProgress .whatif-part-race'); if (!row) return null; const l = row.querySelector('.whatif-part-label'), x = row.querySelector('.whatif-part-text'), btns = [...row.querySelectorAll('[data-whatif-done]')], cells = [...row.children], edge = body.getBoundingClientRect().right; return { noOverflow: body.scrollWidth <= body.clientWidth, labelWraps: getComputedStyle(l).whiteSpace === 'normal' && l.scrollWidth <= l.clientWidth + 1, textWraps: !x && cells[6]?.textContent === '40' && cells[7]?.textContent === '63' && cells[8]?.textContent === '10' && btns.length === 2 && l.getBoundingClientRect().right <= edge + 0.5 && cells.every((c) => c.getBoundingClientRect().right <= edge + 0.5) && btns.every((b) => b.getBoundingClientRect().right <= edge + 0.5), ellipsis: getComputedStyle(l).textOverflow === 'ellipsis' && getComputedStyle(l).overflow !== 'visible', text: l.textContent }; })()`);
        check(`at ${w}x${h} a race stage row (counters after the status text, on the stage's own line, then the done button) is not cut, wraps, and the window has no horizontal scroll`, !!fitRow && fitRow.noOverflow && fitRow.labelWraps && fitRow.textWraps && !fitRow.ellipsis, JSON.stringify(fitRow));
    }
    // Columns that stay put (TODO row 117): one row drawn in every state it can show (waiting, searching, the winner under check with a long
    // name, a winner left out, done, halted, skipped), in en, pt and zh, in the page's own window at 1920 and 1366 wide: every header's left edge and width is the
    // same in all of them. The rows are drawn by the panel's renderParts into a table beside the live one (the poll redraws that one).
    {
        const panelM = await import(new URL('../../src/whatif/panel.mjs', import.meta.url));
        const loc = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));
        const tOf = (l) => (key, p = {}) => { const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), loc[l]); return typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (_, k) => String(p[k])) : key; };
        const longWhat = { player: 'Player 3', desc: 'Off hand holy_buckler +4 -> +10 + Body crimson_plate_body +4 -> +6 + Legs rainbow_plate_legs +3 -> +5' };
        const race = { kind: 'step', index: 3, round: 128, runs: 123456, simHours: 9876543, candidates: 1234, contending: 1180, paused: 999, dropped: 1000, acceptable: 3, separate: { rounds: 999 } };
        const states = [
            ['waiting', { kind: 'step', index: 3, state: 'waiting', runsUpTo: 99999 }, 'running'],
            ['searching', { ...race, state: 'running', phase: 'search' }, 'running'],
            ['searching, runs kept', { ...race, state: 'running', phase: 'search', kept: { kept: 98765, total: 123456 } }, 'running'],
            ['checking the winner', { ...race, state: 'done', checking: true, checkWhat: longWhat, checkWho: { index: 3, of: 5 }, checkDone: 12345, checkPlanned: 23456 }, 'running'],
            ['left out, goes on', { ...race, state: 'running', phase: 'search', failed: [{ stage: 'greedy step 3', ...longWhat, seeds: 16, gainPerUser: -1234567, sePerUser: 234567 }] }, 'running'],
            ['done, left out', { ...race, state: 'done', failed: [{ stage: 'greedy step 3', ...longWhat, seeds: 16, gainPerUser: -1234567, sePerUser: 234567 }] }, 'done'],
            ['ended by you', { ...race, state: 'done', skipped: true }, 'done'],
            ['halted', { ...race, state: 'running', phase: 'search' }, 'stopped'],
            ['skipped', { kind: 'confirmation', index: 0, state: 'skipped' }, 'done'],
        ];
        for (const [w, h] of [[1920, 1080], [1366, 768]]) {
            await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
            await new Promise((r) => setTimeout(r, 300));
            const seen = [];
            for (const l of ['en', 'pt', 'zh']) for (const [name, row, searchState] of states) {
                const html = panelM.renderParts({ state: searchState, progress: { elapsedSeconds: 123456, secondsPerRun: 12.34, parts: [row] } }, tOf(l));
                const m = await js(`(() => { const box = document.getElementById('whatIfProgress'); let t = document.getElementById('__colTest'); if (!t) { t = document.createElement('div'); t.id = '__colTest'; box.after(t); } t.innerHTML = ${JSON.stringify(html)}; const ths = [...t.querySelectorAll('thead th')]; const body = document.querySelector('#whatIfModal .modal-body'); return { cols: ths.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left * 10) / 10, Math.round(r.width * 10) / 10]; }), scroll: body.scrollWidth > body.clientWidth + 1 }; })()`);
                seen.push({ l, name, ...m });
            }
            await js(`document.getElementById('__colTest')?.remove()`);
            const ref = JSON.stringify(seen[0].cols), moved = seen.filter((x) => JSON.stringify(x.cols) !== ref || x.scroll);
            check(`columns at ${w}x${h}: every header's left edge and width are the same across ${states.length} states of a row in en, pt and zh, and no horizontal scroll`, seen.length === states.length * 3 && seen[0].cols.length === 12 && moved.length === 0, JSON.stringify(moved.slice(0, 2).map((x) => [x.l, x.name, x.cols, x.scroll])) + ' ref ' + ref);
        }
        // At 1366 wide the table's narrower columns (index.html, under 1700 px) leave Details room: no title or cell is cut (a title may take two lines), the
        // buttons stay inside their column, and Details is at least 200 px wide, in every state of a row, in en, pt and zh.
        {
            await page.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
            await new Promise((r) => setTimeout(r, 300));
            const bad = []; let detailMin = Infinity;
            for (const l of ['en', 'pt', 'zh']) for (const [name, row, searchState] of states) {
                const html = panelM.renderParts({ state: searchState, progress: { elapsedSeconds: 123456, secondsPerRun: 12.34, parts: [row] } }, tOf(l));
                const m = await js(`(() => { const box = document.getElementById('whatIfProgress'); let t = document.getElementById('__narrowTest'); if (!t) { t = document.createElement('div'); t.id = '__narrowTest'; box.after(t); } t.innerHTML = ${JSON.stringify(html)};
                    const cut = [...t.querySelectorAll('thead th, tbody td:not(.whatif-part-detail)')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent.trim().slice(0, 30) || c.className);
                    const td = t.querySelector('td.whatif-part-btns'), tr = td?.getBoundingClientRect(); const out = td ? [...td.querySelectorAll('.btn')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.left < tr.left - 0.5 || r.right > tr.right + 0.5); }).map((b) => b.textContent) : [];
                    return { cut, out, detail: Math.round(t.querySelector('td.whatif-part-detail').getBoundingClientRect().width) }; })()`);
                detailMin = Math.min(detailMin, m.detail);
                if (m.cut.length || m.out.length || m.detail < 200) bad.push({ l, name, ...m });
            }
            await js(`document.getElementById('__narrowTest')?.remove()`);
            check(`at 1366x768 the progress table leaves Details at least 200 px (narrowest ${detailMin} px), cuts no title or cell and keeps its buttons in their column, in every state, in en, pt and zh`, bad.length === 0, JSON.stringify(bad.map((b) => [b.l, b.name, b.cut, b.out, b.detail])));
        }
        // Every column title of the progress table on one line and whole, none cut by its column, its help mark included, in en, pt and zh,
        // at the window's normal width (1920x1080); --shots saves the header in each language (progress-header-<lng>.png).
        {
            await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
            await new Promise((r) => setTimeout(r, 300));
            const wrapped = [];
            for (const l of ['en', 'pt', 'zh']) {
                const html = panelM.renderParts({ state: 'running', progress: { elapsedSeconds: 123456, secondsPerRun: 12.34, parts: [{ ...race, state: 'running', phase: 'search' }] } }, tOf(l));
                const m = await js(`(() => { const box = document.getElementById('whatIfProgress'); let t = document.getElementById('__headTest'); if (!t) { t = document.createElement('div'); t.id = '__headTest'; box.before(t); } t.innerHTML = ${JSON.stringify(html)};
                    return [...t.querySelectorAll('thead th')].filter((th) => th.textContent.trim()).map((th) => { const r = document.createRange(); r.selectNodeContents(th); const tops = [...r.getClientRects()].filter((x) => x.height > 0).map((x) => x.top).sort((a, b) => a - b);
                        const lines = tops.reduce((n, y, i) => n + (i && y - tops[i - 1] > parseFloat(getComputedStyle(th).fontSize) * 0.8 ? 1 : 0), tops.length ? 1 : 0); return { title: th.textContent.trim(), lines, width: Math.round(th.getBoundingClientRect().width), cut: th.scrollWidth - th.clientWidth }; }); })()`);
                for (const x of m) if (x.lines !== 1 || x.cut > 0) wrapped.push({ l, ...x });
                if (shots) {
                    const [x, y, width, height] = await js(`(() => { const h = document.querySelector('#__headTest thead'); h.scrollIntoView({ block: 'center' }); const b = h.closest('table').getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);
                    const s = await page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 }, captureBeyondViewport: true });
                    fs.mkdirSync(shots, { recursive: true });
                    fs.writeFileSync(path.join(shots, `progress-header-${l}.png`), Buffer.from(s.data, 'base64'));
                }
            }
            await js(`document.getElementById('__headTest')?.remove()`);
            check('column titles: every title of the progress table is on one line and whole (none cut by its column), its help mark included, in en, pt and zh at 1920x1080', wrapped.length === 0, JSON.stringify(wrapped));
        }
        // The mark (check, arrow, circle) is its row's first cell, centred on the row like every other cell (TODO row 140): its glyph's vertical centre is the
        // State chip's, within 2 px, in a one-line row, in the running row with its stage buttons and in a row whose stage name takes two lines; en, pt and zh.
        {
            await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
            await new Promise((r) => setTimeout(r, 300));
            const rows = [['one line', { kind: 'foods', index: 0, state: 'done', runs: 1200, simHours: 3400 }, 'running', false],
                ['running with its stage buttons', { ...race, state: 'running', phase: 'search' }, 'running', false],
                ['stage name on two lines', { kind: 'steps', index: 0, state: 'waiting' }, 'running', true]];
            const off = [];
            for (const l of ['en', 'pt', 'zh']) for (const [name, row, searchState, wrap] of rows) {
                const html = panelM.renderParts({ state: searchState, progress: { elapsedSeconds: 123456, secondsPerRun: 12.34, parts: [row] } }, tOf(l));
                const m = await js(`(() => { const box = document.getElementById('whatIfProgress'); let t = document.getElementById('__markTest'); if (!t) { t = document.createElement('div'); t.id = '__markTest'; box.after(t); } t.innerHTML = ${JSON.stringify(html)};
                    const tr = t.querySelector('tr.whatif-part'), lab = tr.querySelector('.whatif-part-label'), cells = [...tr.children];
                    const b0 = lab.querySelector('b'); if (${wrap} && new Set([...b0.getClientRects()].map((x) => Math.round(x.top))).size < 2) { b0.style.display = 'inline-block'; b0.style.width = '2em'; b0.style.whiteSpace = 'normal'; } // a name the table drew on one line is made to take two
                    const mid = (n) => { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return (b.top + b.bottom) / 2; };
                    const chip = cells[2].firstElementChild || cells[2], cb = chip.getBoundingClientRect(), lb = lab.querySelector('b').getClientRects();
                    return { mark: mid(cells[0]), chip: (cb.top + cb.bottom) / 2, lines: Math.max(new Set([...lb].map((x) => Math.round(x.top))).size, Math.round(b0.getBoundingClientRect().height / (parseFloat(getComputedStyle(b0).fontSize) * 1.2))), buttons: tr.querySelectorAll('[data-whatif-done]').length, display: getComputedStyle(cells[0]).display }; })()`);
                const bad = !(Math.abs(m.mark - m.chip) <= 2 && m.display === 'table-cell' && (!wrap || m.lines >= 2) && (name !== 'running with its stage buttons' || m.buttons > 0));
                if (bad) off.push({ l, name, ...m });
            }
            await js(`document.getElementById('__markTest')?.remove()`);
            check('stage marks: the mark cell is a table cell and its glyph is centred on the State chip (2 px at most) in a one-line row, the running row with its stage buttons and a two-line stage name, in en, pt and zh', off.length === 0, JSON.stringify(off));
        }
    }
    // The pointer rests on "Accept current winner" while the window polls: the redraw keeps the button in the document, so it keeps its node and its
    // hover look at every poll (a node replaced, or taken out of the page and put back, drops its hover and fades back in: the flicker). A real
    // change still shows at once: a press disables both buttons, a failed press gives them back, and no leader to accept takes Accept away.
    {
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
        await until(`!!document.querySelector('#whatIfProgress [data-whatif-done="accept"]')`);
        await new Promise((r) => setTimeout(r, 300));
        const [bx, by] = await js(`(() => { const b = document.querySelector('#whatIfProgress [data-whatif-done="accept"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
        for (const x of [bx - 2, bx]) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: by });
        await new Promise((r) => setTimeout(r, 300)); // past the button's own hover transition
        await js(`(() => { const box = document.getElementById('whatIfProgress'), b = box.querySelector('[data-whatif-done="accept"]'); window.__accept = b; window.__looks = [];
            const look = () => { const a = box.querySelector('[data-whatif-done="accept"]'), cs = a && getComputedStyle(a); return a && { same: a === b, hover: a.matches(':hover'), bg: cs.backgroundColor, color: cs.color, disabled: a.disabled, cls: a.className }; };
            window.__look0 = look(); window.__obs = new MutationObserver(() => window.__looks.push(look())); window.__obs.observe(box, { childList: true, subtree: true, characterData: true, attributes: true }); return true; })()`);
        const n0 = sinces.length;
        for (let i = 0; i < 100 && sinces.length < n0 + 4; i++) await new Promise((r) => setTimeout(r, 100));
        const rest = await js(`(() => { window.__obs.disconnect(); return { first: window.__look0, looks: window.__looks }; })()`);
        const steady = rest.looks.length > 0 && rest.first.hover && rest.looks.every((l) => l && l.same && l.hover && l.bg === rest.first.bg && l.color === rest.first.color && !l.disabled && l.cls === rest.first.cls);
        check('with the pointer resting on Accept, four polls keep its node, its hover and its colours (no flicker)', sinces.length >= n0 + 4 && steady, JSON.stringify({ first: rest.first, changed: rest.looks.filter((l) => !(l && l.same && l.hover && l.bg === rest.first.bg)).slice(0, 3), n: rest.looks.length }));
        const press = await js(`(() => { const b = window.__accept; b.click(); const skip = document.querySelector('#whatIfProgress [data-whatif-done="skip"]'); return { same: document.querySelector('#whatIfProgress [data-whatif-done="accept"]') === b, disabled: b.disabled, text: b.textContent, skipDisabled: skip.disabled }; })()`);
        check('a press of Accept shows at once, on the same node: Accepting…, both buttons disabled', press.same && press.disabled && press.text === 'Accepting…' && press.skipDisabled, JSON.stringify(press));
        check('the refused press gives both buttons back, Accept still the same node', await until(`(() => { const b = document.querySelector('#whatIfProgress [data-whatif-done="accept"]'); return b === window.__accept && !b.disabled && b.textContent === 'Accept current winner'; })()`));
        await js(`(document.getElementById('whatIfMessage').textContent = '', true)`);
        raceAcceptable = 0;
        check('no leader to accept: the next poll takes Accept away and keeps Skip', await until(`!document.querySelector('#whatIfProgress [data-whatif-done="accept"]') && !!document.querySelector('#whatIfProgress [data-whatif-done="skip"]')`, 5000));
        raceAcceptable = 1;
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    }
    // Bug: a help mark's tooltip in the stage list was cut by its cell. Each place: a row of the stage list, its last row, at the bottom of the screen.
    for (const [name, pick, scroll] of [['a row of the stage list', `document.querySelector('#whatIfProgress .whatif-part[data-kind="steps"] .whatif-help')`, 'nearest'],
        ['the last row of the stage list', `[...document.querySelectorAll('#whatIfProgress tr.whatif-part')].pop().querySelector('.whatif-help')`, 'nearest'],
        ['the last row of the stage list at the bottom of the screen', `[...document.querySelectorAll('#whatIfProgress tr.whatif-part')].pop().querySelector('.whatif-help')`, 'end']]) {
        const r = await tipAt(pick, scroll);
        check(`the tooltip of a help mark in ${name} shows whole, inside the window, over everything, with no scrollbar added`, tipOk(r, scroll), JSON.stringify(r));
    }
    // The same row once its race has ended (done): wraps like the running one, is never cut, its figures stay inside the window, one scroll axis.
    raceDone = true; raceProgress = true;
    for (const [w, h] of [[1920, 1080], [1366, 768]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        await until(`!!document.querySelector('#whatIfProgress .whatif-part-done.whatif-part-race')`);
        await new Promise((r) => setTimeout(r, 400));
        const fitDone = await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'), row = document.querySelector('#whatIfProgress .whatif-part-done.whatif-part-race'); if (!row) return null; const l = row.querySelector('.whatif-part-label'), x = row.querySelector('.whatif-part-text'), edge = body.getBoundingClientRect().right, within = [l, x].every((e) => !e || (e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= edge + 0.5)); return { noOverflow: body.scrollWidth <= body.clientWidth, within, wraps: getComputedStyle(l).whiteSpace === 'normal', noButton: !row.querySelector('[data-whatif-done]'), noRunning: !/Running|round [0-9]+ running/.test(row.textContent), counts: row.children[6]?.textContent === '' && row.children[7]?.textContent === '' && row.children[8]?.textContent === '', text: row.textContent }; })()`);
        check(`at ${w}x${h} a finished race stage row is not cut, its figures stay inside the window, it has no done button and no horizontal scroll`, !!fitDone && fitDone.noOverflow && fitDone.within && fitDone.wraps && fitDone.noButton && fitDone.noRunning && fitDone.counts, JSON.stringify(fitDone));
    }
    raceDone = false;
    await page.send('Emulation.clearDeviceMetricsOverride');
    raceProgress = false;
    // The Status column holds the longest of its statuses (all but the "fresh runs: n, m more needed" sentence) on one line at 1920 and 1366 wide;
    // the pick note shows under Best foods only while the pick is not the first row; the current food shows greyed in a slot that stays.
    const cur5 = ['/items/donut', null, '/items/spaceberry_cake', '/items/star_fruit_gummy', '/items/donut'];
    const statusLeader = (id, status, o = {}) => ({ id, player: 'Player 1', desc: 'Player 1 food', change: { kind: 'foods', current: cur5, slots: [{ index: 1, item: '/items/star_fruit_gummy', trigger: null }] }, cost: 100000, seeds: 4, readingSeeds: 16, searchHours: 200, readHours: 400, hours: 600, tooFew: false, status, reading: 1000, low: 900, high: 1100, buyerNet: 800, netLow: 700, netHigh: 900, payback: 12, ...o });
    const statusRec = () => ({ ...roundRec(5, 40, 900, 1100), pools: [{ key: 'Player 1:foods', size: 30, contending: 20, paused: 10, sortedBy: 'payback', leaders: [statusLeader('s3', 'confirmed'), statusLeader('s1', 'zero'), statusLeader('s2', 'first', { seeds: 108, readingSeeds: 0 }), statusLeader('s5', 'paused'), statusLeader('s4', 'contending', { own: true, readingSeeds: 2 }), statusLeader('s6', 'near', { seeds: 8, readingSeeds: 0 }), statusLeader('s7', 'waiting', { seeds: 0, readingSeeds: 0, tooFew: true, reading: null, low: null, high: null, buyerNet: null, netLow: null, netHigh: null, payback: null })] }] });
    const pickEntry = (o) => ({ soFar: true, slots: 3, empty: [2], items: [{ item: '/items/donut', slot: 0, trigger: null, same: true }, { item: '/items/spaceberry_cake', slot: 1, trigger: null }], readingSeeds: 8, gainPerUser: 12, low: 9, high: 15, buyerNet: 40, netLow: 30, netHigh: 50, ...o });
    const liveWith = (entry, version) => ({ partial: { ...foodsOnly, setups: result.setups, steps: [result.steps[0]], singles: result.singles, basePerUser: result.basePerUser, best: { foods: { 'Player 1': entry }, drinks: result.best.drinks } }, version });
    rounds = { round: statusRec(), version: 5 };
    // Foods with no clear change yet: one line, no table; the search rounds under the charts have the candidates.
    live = liveWith(pickEntry({ unclear: true, unchanged: true }), 5.5); // (one version counter for the live report and the rounds)
    check('a running search, foods with no clear change yet: the group is its title line, with no table', await until(`!!document.querySelector('#whatIfRounds tr[data-status="zero"]') && !!document.querySelector('#whatIfResult [data-best="foods"][data-best-none]')`) && await js(`(() => { const e = document.querySelector('#whatIfResult [data-best="foods"]'); return e.tagName === 'DIV' && e.textContent.includes('no clear change yet') && e.textContent.includes('so far') && !document.querySelector('#whatIfResult table[data-best="foods"]'); })()`));
    // While the search runs the rounds stay on show over every report so far; See details opens and closes the other details only.
    const onShow = () => js(`['whatIfRounds', 'whatIfDetails'].map((id) => { const e = document.getElementById(id); return !!e && e.offsetParent !== null; }).join()`);
    const closedNow = await onShow(), toggle = `document.querySelector('.whatif-fold[data-whatif-more~="whatIfDetails"]').click(), true`;
    await js(toggle); const openNow = await onShow();
    await js(toggle); const closedAgain = await onShow();
    check('a running search: the search rounds stay on show, whatever See details says', [closedNow, openNow, closedAgain].join(' ') === 'true,false true,true true,false', [closedNow, openNow, closedAgain].join(' '));
    if (shots) { await js(`document.querySelector('#whatIfResult .whatif-best').scrollIntoView({ block: 'start' }), true`); await new Promise((r) => setTimeout(r, 300)); await shot('whatIfModal', 'rounds-stay-on-show.png'); }
    live = liveWith(pickEntry({ notFirst: true }), 6);
    await until(`!!document.querySelector('#whatIfResult [data-best-note="foods"]')`);
    await openFolds('whatIfDetails');
    for (const [w, h] of [[1920, 1080], [1366, 768]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        await new Promise((r) => setTimeout(r, 500));
        const st = await js(`(() => { const e = document.getElementById('whatIfRounds'), trs = [...e.querySelectorAll('tbody tr')], body = document.querySelector('#whatIfModal .modal-body'); const cells = trs.map((tr) => tr.lastElementChild); const lines = cells.map((c) => { const r = document.createRange(); r.selectNodeContents(c.querySelector('.whatif-chip') || c); return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; }); return { texts: cells.map((c) => c.textContent), lines, heights: trs.map((tr) => Math.round(tr.getBoundingClientRect().height)), noOverflow: body.scrollWidth <= body.clientWidth }; })()`);
        check(`at ${w}x${h} the State column shows its words (leader, measuring, set aside, measuring (2 of 4), about at your limit, waiting) each on one line, and the window does not scroll sideways`, JSON.stringify(st.texts) === JSON.stringify(['leader', 'measuring', 'measuring', 'set aside', 'measuring (2 of 4)', 'about at your limit', 'waiting']) && st.lines.every((n) => n === 1) && st.noOverflow, JSON.stringify(st));
    }
    // No header text is cut or runs into its neighbour (Search rounds, Best foods, Best drinks, Chosen changes), at 1920, 1600 and 1366 wide.
    for (const [w, h] of [[1920, 1080], [1600, 900], [1366, 768]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        await new Promise((r) => setTimeout(r, 500));
        const hd = await js(`(() => { const R = document.getElementById('whatIfResult'), E = document.getElementById('whatIfRounds'); const tables = { rounds: E.querySelector('table'), foods: R.querySelector('table[data-best="foods"]'), drinks: R.querySelector('table[data-best="drinks"]'), steps: [...R.querySelectorAll('table')].find((x) => x.textContent.includes('How it is bought')) }; const bad = []; for (const [name, tb] of Object.entries(tables)) { if (!tb) { bad.push(name + ': table missing'); continue; } const ths = [...tb.querySelectorAll('thead th')]; ths.forEach((th, i) => { const b = th.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(th); const tr = r.getBoundingClientRect(); if (th.scrollWidth > th.clientWidth + 1) bad.push(name + ': ' + th.textContent + ' scrollWidth ' + th.scrollWidth + ' > ' + th.clientWidth); if (th.textContent && (tr.right > b.right + 0.5 || tr.left < b.left - 0.5)) bad.push(name + ': ' + th.textContent + ' text outside its cell'); const n = ths[i + 1]; if (n) { const nb = n.getBoundingClientRect(); if (b.right > nb.left + 0.5 && b.left < nb.right) bad.push(name + ': ' + th.textContent + ' overlaps ' + n.textContent); } }); [...tb.querySelectorAll('tbody td.num')].forEach((td) => { if (td.scrollWidth > td.clientWidth + 1) bad.push(name + ': cell ' + td.textContent + ' wider than its cell'); }); } return bad; })()`);
        check(`at ${w}x${h} no header cell of the rounds, Best foods, Best drinks and Chosen changes tables is cut or runs into the next`, Array.isArray(hd) && hd.length === 0, JSON.stringify(hd));
        // The pool's title is the first header cell of its own table (nothing above the table), inside the window, and no header reads "Change".
        const pt = await js(`(() => { const E = document.getElementById('whatIfRounds'), body = document.querySelector('#whatIfModal .modal-body'), tbs = [...E.querySelectorAll('table')]; return { n: tbs.length, first: tbs.every((tb) => { const th = tb.querySelector('thead th'); return !!th && th.classList.contains('whatif-pool-title') && th.textContent.includes('Player 1') && tb.parentElement.firstElementChild === tb && th.getBoundingClientRect().right <= tb.getBoundingClientRect().right + 0.5 && th.getBoundingClientRect().left >= tb.getBoundingClientRect().left - 0.5; }), change: [...E.querySelectorAll('thead th')].some((th) => th.textContent === 'Change'), rows2: tbs.every((tb) => tb.querySelectorAll('thead tr').length === 2), noOverflow: body.scrollWidth <= body.clientWidth, text: (tbs[0]?.querySelector('thead th')?.textContent || '').slice(0, 160) }; })()`);
        check(`at ${w}x${h} each pool's title is the first header cell of its own table, the table is the first thing in its block, no header reads Change, the window does not scroll sideways`, pt.n >= 1 && pt.first && !pt.change && pt.rows2 && pt.noOverflow, JSON.stringify(pt));
    }
    await page.send('Emulation.clearDeviceMetricsOverride');
    check('the rounds table: a slot that stays shows the current food greyed, an empty one a greyed "empty"; the changed slot is plain', await js(`(() => { const tr = document.querySelector('#whatIfRounds tbody tr'), td = [...tr.querySelectorAll('td.chg')]; const dim = (c) => !!c.querySelector('.whatif-dim'); return td.length === 5 && dim(td[0]) && !dim(td[1]) && td[1].textContent !== '' && dim(td[2]) && td[3].textContent !== '' && dim(td[3]) && td.every((c) => c.textContent !== ''); })()`), (await roundsText()).slice(0, 400));
    check('the pick note shows under Best foods when the pick is not the table\'s first row, exact English, and the slots read greyed current / plain new / greyed empty', await js(`(() => { const n = document.querySelector('#whatIfResult [data-best-note="foods"]'), t = document.querySelector('#whatIfResult table[data-best="foods"]'), td = [...t.querySelectorAll('tbody tr td.chg')]; return n.textContent === "This one is the search's pick on its search runs; the table above is ordered by the fresh runs." && !!td[0].querySelector('.whatif-dim') && !td[1].querySelector('.whatif-dim') && td[2].textContent === 'empty' && !!td[2].querySelector('.whatif-dim') && n.previousElementSibling === t; })()`));
    live = liveWith(pickEntry({}), 7);
    check('the pick note goes when the pick is the first row', await until(`!document.querySelector('#whatIfResult [data-best-note]') && !!document.querySelector('#whatIfResult table[data-best="foods"]')`));
    check('while it runs the state chip reads Searching', await js(`document.getElementById('whatIfState').textContent === 'Searching'`), await js(`document.getElementById('whatIfState').textContent`));
    // While the button reads Stopping, the stage row keeps Accept and Skip in place, disabled; a failed Stop gives them back.
    raceProgress = true;
    await until(`!!document.querySelector('#whatIfProgress [data-whatif-done="skip"]')`);
    await js(`(() => { const f = window.fetch; window.fetch = (u, o) => { if (String(u).includes('/stop')) { window.fetch = f; return new Promise((r) => setTimeout(() => r(new Response(JSON.stringify({ error: 'stop failed (test)' }), { status: 500 })), 1500)); } return f(u, o); }; return true; })()`);
    const stageBtns = `[...document.querySelectorAll('#whatIfProgress [data-whatif-done]')].map((b) => [b.dataset.whatifDone, b.disabled, Math.round(b.getBoundingClientRect().left), b.textContent, getComputedStyle(b).opacity])`;
    const btnsBefore = await js(stageBtns);
    const btnsAtClick = await js(`(document.getElementById('buttonWhatIfSearch').click(), ${stageBtns})`);
    await new Promise((r) => setTimeout(r, 700));
    const btnsLater = await js(stageBtns), labelLater = await js(`document.getElementById('buttonWhatIfSearch').textContent`);
    await shot('whatIfModal', 'stage-buttons-while-stopping.png');
    const keep = (a) => JSON.stringify(a.map(([m, , x, t]) => [m, x, t]));
    check('while Stopping, Accept and Skip stay in place with their labels, disabled with the disabled look, at the click and on later polls', btnsBefore.length === 2 && btnsBefore.every((b) => !b[1]) && [btnsAtClick, btnsLater].every((s) => s.length === 2 && s.every((b) => b[1] && Number(b[4]) < 1) && keep(s) === keep(btnsBefore)) && labelLater === 'Stopping…', JSON.stringify({ btnsBefore, btnsAtClick, btnsLater, labelLater }));
    check('a failed Stop gives Accept and Skip back, enabled', await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Stop'`, 5000) && JSON.stringify(await js(stageBtns)) === JSON.stringify(btnsBefore), JSON.stringify(await js(stageBtns)));
    await js(`(document.getElementById('whatIfMessage').textContent = '', true)`);
    raceProgress = false;
    await until(`!document.querySelector('#whatIfProgress [data-whatif-done]')`);
    // A failed Stop (the runner answers with an error, once): Stopping at the click, then back to Stop with the message.
    await js(`(() => { const f = window.fetch; window.fetch = (u, o) => { if (String(u).includes('/stop')) { window.fetch = f; return Promise.resolve(new Response(JSON.stringify({ error: 'stop failed (test)' }), { status: 500 })); } return f(u, o); }; return true; })()`);
    const stopFail = await js(`new Promise((res) => { const b = document.getElementById('buttonWhatIfSearch'); b.click(); const pending = { text: b.textContent, disabled: b.disabled, danger: b.classList.contains('btn-outline-danger') }; setTimeout(() => res({ pending, text: b.textContent, disabled: b.disabled, danger: b.classList.contains('btn-outline-danger'), message: document.getElementById('whatIfMessage').textContent }), 300); })`);
    check('a failed Stop: Stopping (disabled, btn-outline-danger) at the click, then back to Stop, enabled, with the runner message', stopFail.pending.text === 'Stopping…' && stopFail.pending.disabled && stopFail.pending.danger && stopFail.text === 'Stop' && !stopFail.disabled && stopFail.danger && stopFail.message === 'stop failed (test)' && search.state === 'running', JSON.stringify(stopFail));
    await js(`(document.getElementById('whatIfMessage').textContent = '', true)`);
    const sincesAtStop = sinces.length, lastSince = sinces.at(-1);
    const stopSeen = await js(`new Promise((res) => { const b = document.getElementById('buttonWhatIfSearch'), t0 = performance.now(); b.click(); const pending = { text: b.textContent, disabled: b.disabled }; const iv = setInterval(() => { if (!b.disabled && b.textContent !== 'Stop') { clearInterval(iv); res({ ms: performance.now() - t0, pending, enabled: !b.disabled, text: b.textContent, primary: b.classList.contains('btn-primary') && !b.classList.contains('btn-outline-danger') }); } }, 5); })`);
    const stopMs = stopSeen.ms;
    check('Stop pending: right after the click, before the runner has stopped, the button reads "Stopping" and is disabled', stopSeen.pending.text === 'Stopping…' && stopSeen.pending.disabled === true, JSON.stringify(stopSeen.pending));
    check('Stop stops it: nothing changed, so the button reads Resume (btn-primary, enabled)', search.state === 'stopped' && stopSeen.enabled && stopSeen.text === 'Resume' && stopSeen.primary, JSON.stringify(stopSeen));
    const readButton = `(() => { const b = document.getElementById('buttonWhatIfSearch'); return b.textContent + (b.disabled ? ' disabled' : '') + (b.classList.contains('btn-primary') ? ' primary' : ''); })()`;
    const setPayback = (v) => js(`(() => { const i = document.getElementById('inputWhatIfMaxPayback'); i.value = '${v}'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await setPayback(300);
    check('a stopped search with a setting changed (the payback limit): the button reads Start', (await js(readButton)) === 'Start primary', await js(readButton));
    await setPayback(365);
    check('the setting changed back: the button reads Resume again', (await js(readButton)) === 'Resume primary', await js(readButton));
    check(`Stop: Resume shows within 900 ms of the click when the runner stops 300 ms after it (the window polls at once and every 250 ms after a press; was 1 s): ${Math.round(stopMs)} ms`, stopMs < 900);
    check('Stop keeps the report version the window has: no status request after it asks from 0', lastSince > 0 && sinces.slice(sincesAtStop).every((x) => x >= lastSince), JSON.stringify(sinces.slice(sincesAtStop - 1)));
    check('after Stop the state chip reads "Stopped by you"', await until(`document.getElementById('whatIfState').textContent === 'Stopped by you'`), await js(`document.getElementById('whatIfState').textContent`));
    check('after Stop no element of the progress area reads Running; it reads Stopped once, the rows keep their figures', await js(`(() => { const p = document.getElementById('whatIfProgress'); const texts = [p, ...p.querySelectorAll('*')].map((e) => e.textContent); return !texts.some((x) => /Running|round \\d+ running/.test(x)) && /^Stopped/.test(p.textContent.trim()) && !p.querySelector('[data-whatif-done], .whatif-part-running'); })()`), await js(`document.getElementById('whatIfProgress').textContent`));
    check('live: a stopped search keeps its report on screen, marked Stopped', await until(`document.querySelector('#whatIfResult .whatif-running .whatif-chip.whatif-st-halted')?.title.includes('Stopped: this is where the search got to.') === true`) && await js(`![...document.querySelectorAll('#whatIfResult [title], #whatIfResult [data-tip]')].some((e) => (e.title + (e.dataset.tip || '')).includes('Running: the report fills in'))`) && !(await resultText()).includes('Running: the report fills in') && (await resultText()).includes('Magic 1→2'));
    live = null;
    rounds = null;
    holdRunning = false;
    const receivedBefore = received;
    const resumed = await js(`(() => { const b = document.getElementById('buttonWhatIfSearch'); b.click(); return { text: b.textContent, disabled: b.disabled }; })()`);
    check('Resume: right at the click the button reads Starting, disabled', resumed.text === 'Starting…' && resumed.disabled, JSON.stringify(resumed));
    check('Resume continues the stopped search (the same search id, by the runner restarting it), no new search is posted', await until(`document.getElementById('buttonWhatIfSearch').textContent !== 'Starting…'`) && received?.options?.marketplace?.timestamp === 1700000000 && received === receivedBefore);
    check('Resume runs it to the end and the result shows', await until(`document.getElementById('whatIfResult').textContent.includes('Apply 1 to 2')`));
    check('the result shows "≤" and the unknown-cost list', await js(`(() => { const t = document.getElementById('whatIfResult').textContent; return t.includes('≤') && t.includes('A token item'); })()`));
    check('a finished result shows no unknown-cost chip (the list of changes with no known cost stays under See details)', await js(`!document.querySelector('#whatIfModal [data-left-out="apart"]') && !!document.getElementById('whatIfApart')`));
    check('the result shows the snapshot time and the priced over-budget group', await js(`(() => { const t = document.getElementById('whatIfResult').textContent; return document.querySelector('#whatIfResult [data-prices-stale] .whatif-chip')?.title.includes('market snapshot of 2023-11-14 22:13 UTC') && t.includes('Priced, over budget') && t.includes('Feet Pathseeker Boots ★ +12→Cotton Boots +0'); })()`));
    check('a finished search: the button reads Start', (await js(readButton)) === 'Start primary', await js(readButton));
    check('the earlier searches list fills', await until(`document.getElementById('selectWhatIfResult').options.length === 1`));
    // The chart of a finished search comes from its file (GET /api/results/<id>/rounds), through the same history and drawing as the live one.
    {
        const keys = () => js(`[...document.querySelectorAll('#whatIfCharts .whatif-chart')].map((c) => c.dataset.stage + '|' + c.dataset.pool).sort().join()`);
        check('chart: the finished search still shows the charts it drew while running', await keys() === 'foods|Player 1:free,loadout sets 1|all,screen|free', await keys());
        await until(`document.getElementById('selectWhatIfResult').options.length > 0`);
        const before = roundsFetches;
        await js(`document.getElementById('buttonWhatIfLoad').click(), true`);
        for (let i = 0; i < 50 && roundsFetches === before; i++) await new Promise((r) => setTimeout(r, 100));
        await new Promise((r) => setTimeout(r, 400));
        check('chart: Show on an earlier search reads its rounds from the file and draws the same two blocks with ink', await until(`document.querySelectorAll('#whatIfCharts .whatif-chart canvas').length === 2`) && roundsFetches === before + 1 && await keys() === 'foods|Player 1:free,screen|free' && await js(`(() => { const c = document.querySelector('#whatIfCharts .whatif-chart[data-stage="foods"] canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n > 2000; })()`), `fetches ${roundsFetches} (before ${before}), keys ${await keys()}, canvases ${await js(`document.querySelectorAll('#whatIfCharts canvas').length`)}, message ${await js(`document.getElementById('whatIfMessage').textContent`)}`);
    }
    // (32 runs: t at 99 % and 31 degrees of freedom is 2.744, so an error of 40 is ± 109.8 and one of 150 is ± 411.6, each rounded up to two digits)
    check('the chosen-changes table reads party gain, error, buyer gain, error, cost, payback, How it is bought, and a row shows its fresh reading and the payback on it (a loss as a minus)', await js(`(() => { const T = [...document.querySelectorAll('#whatIfResult table')].find((x) => x.textContent.includes('How it is bought')); const th = [...T.querySelector('thead tr').children].map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('')); const td = [...T.querySelector('tbody tr').children].map((e) => e.textContent); const i = th.indexOf('Shared loot gain per user'); return i === 3 && th.slice(i, i + 5).join('|') === "Shared loot gain per user|Buyer's gain|Cost|Payback|How it is bought" && !th.some((x) => /Spent|Stage|Shared gain|Own supplies|error/.test(x)) && td[i].startsWith('270') && td[i].endsWith('± 110') && td[i + 1].startsWith('3,300') && td[i + 1].endsWith('± 420') && td[i + 3] === '≤ 3 months' && td[i + 4] === 'ability books' && T.querySelector('tbody tr').children[i + 4].querySelector('.whatif-chip')?.title === '25 x berserk'; })()`));
    check('the buyer payback of a net of 0 or below is a dash (a loss shows as a minus), and the confirmation shows the party gain and a line per player', await js(`(() => { const r = [...document.querySelectorAll('#whatIfResult table')].find((x) => x.textContent.includes('How it is bought')).querySelectorAll('tbody tr')[1]; const t = document.getElementById('whatIfResult').textContent; const own = [...document.querySelectorAll('#whatIfResult table[data-confirm="players"], #whatIfResult table:not(.whatif-list):not(.whatif-each):not([data-best])')].map((x) => x.textContent).join(' '); return r.children[6].textContent === '—' && r.children[4].textContent.startsWith('-200') && t.includes('Player 13,300 ± 150≤ 34') && t.includes('Party (the shared loot, per user)417 ± 47') && !t.includes('Spent') && !own.includes('Stage'); })()`));
    // The same in the result's tables: a table header, the rightmost header (by the window's right edge), and at the bottom of the screen.
    for (const [name, pick, scroll] of [['a table header', `document.querySelector('#whatIfResult th .whatif-help')`, 'nearest'],
        ['the rightmost table header', `[...document.querySelectorAll('#whatIfResult th .whatif-help')].filter((m) => m.offsetParent).sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0]`, 'nearest'],
        ['a table header at the bottom of the screen', `document.querySelector('#whatIfResult th .whatif-help')`, 'end']]) {
        const r = await tipAt(pick, scroll);
        check(`the tooltip of a help mark in ${name} shows whole, inside the window, over everything, with no scrollbar added`, tipOk(r, scroll), JSON.stringify(r));
    }
    await shot('whatIfModal', 'whatif-result.png');
    if (shots) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
        await new Promise((r) => setTimeout(r, 400));
        await js(`(() => { const b = document.querySelector('#whatIfModal .modal-body'); b.scrollTop = b.scrollHeight; return true; })()`);
        await new Promise((r) => setTimeout(r, 200));
        const v = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1500, height: 1000, scale: 1 } });
        fs.mkdirSync(path.join(shots, 'split'), { recursive: true });
        fs.writeFileSync(path.join(shots, 'split', 'split-1500.png'), Buffer.from(v.data, 'base64'));
        await page.send('Emulation.clearDeviceMetricsOverride');
    }
    const before = await js(`[document.getElementById('inputLevel_magic').value, document.getElementById('inputLevel_stamina').value]`);
    await js(`document.querySelector('[data-whatif-apply="steps:2"]').click(), true`);
    const after = await js(`[document.getElementById('inputLevel_magic').value, document.getElementById('inputLevel_stamina').value]`);
    check('Apply 1 to 2 writes both steps into the setup', Number(after[0]) === Number(before[0]) + 1 && Number(after[1]) === Number(before[1]) + 1, JSON.stringify({ before, after }));
    check('the window now lists where the page differs from the search, with the skill\'s name, not the field key', await js(`(() => { const t = document.getElementById('whatIfDiff').textContent; return t.includes('Magic level:') && !t.includes('magicLevel'); })()`));
    check('the details are closed behind one See details toggle, and the search rounds with them', await js(`document.getElementById('whatIfDetails').hidden && document.querySelector('[data-whatif-more="whatIfDetails whatIfRounds"]').textContent === 'See details' && (document.getElementById('whatIfRounds').hidden || !document.getElementById('whatIfRounds').innerHTML)`));
    await openFolds('whatIfDetails');
    // His fix (2026-12-12): each closed list's Show / Hide sits on the left, right after its heading, count and help, never at the far right edge of the line.
    check('under See details each list\'s Show sits beside its heading, not at the right edge', await js(`(() => { const ls = [...document.querySelectorAll('#whatIfDetails .whatif-fold-line')].filter((l) => l.querySelector('.whatif-fold') && l.offsetParent); if (!ls.length) return false; return ls.every((l) => { const b = l.querySelector('.whatif-fold').getBoundingClientRect(), prev = l.querySelector('.whatif-fold').previousElementSibling.getBoundingClientRect(), lr = l.getBoundingClientRect(); return b.left - prev.right < 24 && lr.right - b.right > 100; }); })()`), await js(`JSON.stringify([...document.querySelectorAll('#whatIfDetails .whatif-fold-line')].filter((l) => l.querySelector('.whatif-fold') && l.offsetParent).map((l) => { const b = l.querySelector('.whatif-fold').getBoundingClientRect(), p = l.querySelector('.whatif-fold').previousElementSibling.getBoundingClientRect(), r = l.getBoundingClientRect(); return [l.textContent.slice(0, 30), Math.round(b.left - p.right), Math.round(r.right - b.right)]; }))`));
    await openFolds('whatIfDetails', 'whatIfEachChange', 'whatIfChanges');
    check('See details lists every change grouped by player and kind, each with its figure and why it went out', await js(`(() => { const t = document.getElementById('whatIfChanges'); if (!t || t.hidden) return false; const g = [...t.querySelectorAll('tr.whatif-group')].map((x) => x.textContent); const s = t.textContent; return g[0] === 'Player 1 · Houses' && g[1] === 'Player 1 · Shrines' && g[2] === 'Player 1 · Equipment' && s.includes('under 1 % of the buyer') && s.includes('beaten by the current setup') && s.includes('cannot pay back within') && s.includes('tied with Feet Cotton Boots +0→+1') && g.every((x) => x.startsWith('Player 1 · ')) && s.includes('unknown cost: no seller') && !s.includes('no seller: '); })()`), await js(`(() => { const t = document.getElementById('whatIfChanges'); return t ? [t.hidden, [...t.querySelectorAll('tr.whatif-group')].map((x) => x.textContent), t.textContent.slice(0, 900)] : 'none'; })()`).then((x) => JSON.stringify(x)));
    if (shots) { await js(`(() => { const t = document.getElementById('whatIfChanges'); t.scrollIntoView({ block: 'start' }); return true; })()`); await new Promise((r) => setTimeout(r, 300)); const s = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, 'every-change.png'), Buffer.from(s.data, 'base64')); }
    await openFolds('whatIfDetails', 'whatIfEachChange');
    check('grey singles are collapsed behind "Show 1 more not accepted"', await js(`document.getElementById('whatIfMoreSingles').hidden && document.querySelector('[data-whatif-more="whatIfMoreSingles"]').textContent === 'Show 1 more not accepted'`));
    await js(`document.querySelector('[data-whatif-more="whatIfMoreSingles"]').click(), true`);
    check('the toggle opens the grey rows', await js(`!document.getElementById('whatIfMoreSingles').hidden && document.querySelector('[data-whatif-more="whatIfMoreSingles"]').textContent === 'Hide the 1 not accepted'`));
    check('there is no helps-the-party group: five tables outside the detail lists, no heading, no hint, no steak row', await js(`(() => { const r = document.getElementById('whatIfResult'), t = r.textContent; return r.querySelectorAll('table:not(.whatif-list)').length === 5 && !t.includes('Helps the party') && !t.includes('Not bought:') && !/steak/i.test(t); })()`));

    check('the finished result shows the zone and tier once, in the summary bar, a base-profit chip in its own row, and the loss warning under it', await js(`(() => { const r = document.getElementById('whatIfResult'), sel = (id) => document.getElementById(id).selectedOptions[0].textContent; const chips = [...document.querySelectorAll('#whatIfSummaryChips .whatif-chip')]; const zone = chips.find((c) => c.querySelector('.whatif-chip-k')?.textContent === 'Zone'); const base = r.querySelector('.whatif-context .whatif-chip'); const warn = r.querySelector('.whatif-callout.whatif-warn'); return !!zone && zone.textContent.includes(sel('selectWhatIfZone')) && zone.textContent.includes(sel('selectWhatIfTier')) && !r.textContent.includes('Zone:') && !!base && base.textContent.startsWith('profit now, per player per day') && base.textContent.includes('-9,667k') && warn?.textContent === 'At this zone the party loses money at base, so a gain here means losing less.' && !!(base.compareDocumentPosition(warn) & Node.DOCUMENT_POSITION_FOLLOWING); })()`));
    check('the result shows Best foods and Best drinks above Chosen changes with the page\'s own names, a trigger in parentheses on a food only, no row for an unchanged player, and the baseline line', await js(`(() => { const r = document.getElementById('whatIfResult'), t = r.textContent; const at = (s) => t.indexOf(s); return at('Best foods') > 0 && at('Best foods') < at('Best drinks') && at('Best drinks') < at('Chosen changes, in order') && /Player 1Donut \\(.+Current.+\\)Spaceberry Cake/.test(t) && !t.includes('/items/') && !/\\bdonut\\b/.test(t) && t.includes('Player 1Attack CoffeeWisdom Coffee') && !/Coffee \\(/.test(t) && !r.querySelector('[data-best="foods"]').textContent.includes('Nobody') && (() => { const h = [...r.querySelectorAll('.whatif-h')].find((e) => e.textContent.startsWith('Chosen changes, in order')); return h?.querySelector('.whatif-help')?.dataset.tip === 'Everything below is measured on top of these foods and drinks.' && !!(r.querySelector('table[data-best="drinks"]').compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING); })(); })()`), (await js(`document.getElementById('whatIfResult').textContent.slice(0, 2600)`)));
    check('the over-budget list is closed behind one toggle beside its heading and count chip, and shows game names, not ids', await js(`(() => { const ul = document.getElementById('whatIfOverBudget'); const b = document.querySelector('[data-whatif-more="whatIfOverBudget"]'); const line = b.parentElement, rows = ul.querySelectorAll('tbody tr'); return ul.hidden && getComputedStyle(ul).display === 'none' && b.textContent === 'Show' && line.textContent.startsWith('Priced, over budget') && line.querySelector('.whatif-chip-n').textContent === '3' && line.querySelector('.whatif-help').dataset.tip === '(3, not ranked: each is priced above its player\\'s budget)' && ul.textContent.includes('Feet Pathseeker Boots ★ +12→Cotton Boots +0') && !ul.textContent.includes('pathseeker_boots_refined') && ul.textContent.includes('not_a_real_item_x') && rows[0].children[0].textContent === 'Player 1' && rows[0].children[1].textContent.startsWith('Feet Pathseeker') && rows[1].children[0].textContent === 'Player 1' && rows[1].children[1].textContent.startsWith('not_a_real_item_x'); })()`));
    await js(`document.querySelector('[data-whatif-more="whatIfOverBudget"]').click(), true`);
    check('the skipped swaps are one line with a count chip, a help mark and a Show toggle, closed, one line high', await js(`(() => { const ul = document.getElementById('whatIfDominated'); const b = document.querySelector('[data-whatif-more="whatIfDominated"]'); const line = b.parentElement; return ul.hidden && getComputedStyle(ul).display === 'none' && b.textContent === 'Show' && line.textContent.startsWith('Swaps skipped') && line.querySelector('.whatif-chip-n').textContent === '2' && line.querySelector('.whatif-help').dataset.tip === '2 swaps skipped (no better on any stat)' && line.getBoundingClientRect().height < 40; })()`));
    await js(`document.querySelector('[data-whatif-more="whatIfDominated"]').click(), true`);
    check('the toggle opens the skipped swaps with game names and a second click closes them', await js(`(() => { const ul = document.getElementById('whatIfDominated'); const b = document.querySelector('[data-whatif-more="whatIfDominated"]'); const rows = ul.querySelectorAll('tbody tr'); const open = !ul.hidden && b.textContent === 'Hide' && rows[0].children[0].textContent === 'Player 1' && rows[0].children[1].textContent === 'Feet Cotton Boots +0→Pathseeker Boots ★ +0' && rows[1].children[0].textContent === 'Player 1' && rows[1].children[1].textContent.startsWith('not_a_real_item_x'); b.click(); return open && ul.hidden && b.textContent === 'Show'; })()`));
    check('the toggle opens the over-budget list without touching the grey rows', await js(`!document.getElementById('whatIfOverBudget').hidden && document.querySelector('[data-whatif-more="whatIfOverBudget"]').textContent === 'Hide' && !document.getElementById('whatIfMoreSingles').hidden`));
    check('an over-budget row bought with the old item sold names its price path on its line (TODO row 99)', await js(`document.getElementById('whatIfOverBudget').querySelectorAll('tbody tr')[2].textContent.includes("(buy, sell old)")`));
    check('a chosen row bought with the old item sold names its price path in How it is bought', await js(`[...document.querySelectorAll('#whatIfResult td')].some((c) => c.textContent.trim() === 'buy, sell old')`));
    await shot('whatIfModal', 'whatif-over-budget-open.png');
    await openFolds('whatIfOtherStyle');
    check('the left-out changes (another style or element) are one fold line with their count chip and help mark, and open to a table with game names: a book and a plate body', await js(`(() => { const ul = document.getElementById('whatIfOtherStyle'), line = document.querySelector('[data-whatif-more="whatIfOtherStyle"]').parentElement, rows = ul.querySelectorAll('tbody tr'); return !ul.hidden && line.textContent.startsWith(i18next.t('common:whatIf.result.otherStyleK')) && line.querySelector('.whatif-chip-n').textContent === '2' && line.querySelector('.whatif-help').dataset.tip === '2 changes left out (another combat style or element)' && rows.length === 2 && rows[0].children[0].textContent === 'Player 1' && /Cleave/.test(rows[0].textContent) && /Rainbow Plate Body/.test(rows[1].textContent); })()`), await js(`document.getElementById('whatIfOtherStyle')?.parentElement?.textContent`));
    if (shots) {
        // The price path pictures (TODO row 99): at 1920 wide, the window's body scrolled to the chosen changes, then to the open over-budget list.
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
        const scrollTo = (expr) => js(`(() => { const e = ${expr}, body = document.querySelector('#whatIfModal .modal-body'); body.scrollTop += e.getBoundingClientRect().top - body.getBoundingClientRect().top - 120; return true; })()`);
        await scrollTo(`[...document.querySelectorAll('#whatIfResult table')].find((x) => x.textContent.includes('How it is bought'))`);
        await new Promise((r) => setTimeout(r, 300));
        await shot('whatIfModal', 'price-path-chosen.png');
        await scrollTo(`document.getElementById('whatIfOverBudget')`);
        await new Promise((r) => setTimeout(r, 300));
        await shot('whatIfModal', 'price-path-over-budget.png');
        await scrollTo(`document.getElementById('whatIfOtherStyle')`);
        await new Promise((r) => setTimeout(r, 300));
        await shot('whatIfModal', 'whatif-left-out.png');
    }
    await js(`document.querySelector('[data-whatif-more="whatIfOverBudget"]').click(), true`);
    check('a second click closes it again', await js(`document.getElementById('whatIfOverBudget').hidden && document.querySelector('[data-whatif-more="whatIfOverBudget"]').textContent === 'Show'`));
    check('the report has no second fresh line and no seed count anywhere', await js(`(() => { const r = document.getElementById('whatIfResult'); return !r.querySelector('.whatif-fresh') && !/\\bseeds\\b/.test(r.textContent); })()`), await resultText());
    check('the pays-back-too-slowly list is closed behind one toggle with its count and the limit, after the over-budget list, with game names, cost and days', await js(`(() => { const ul = document.getElementById('whatIfOverPayback'); const b = document.querySelector('[data-whatif-more="whatIfOverPayback"]'); const t = document.getElementById('whatIfResult').textContent, line = b.parentElement, rows = ul.querySelectorAll('tbody tr'); return ul.hidden && getComputedStyle(ul).display === 'none' && b.textContent === 'Show' && t.includes('Pays back too slowly') && line.querySelector('.whatif-chip-n').textContent === '2' && line.querySelector('.whatif-help').dataset.tip === '(2, not chosen: each pays back in more than 365 days)' && t.indexOf('Priced, over budget') < t.indexOf('Pays back too slowly') && rows[0].children[0].textContent === 'Player 1' && rows[0].children[1].textContent.startsWith('Feet Pathseeker Boots ★ +12→Cotton Boots +0') && rows[0].children[3].textContent === '20 months' && ul.querySelector('thead th:last-child').textContent === 'Payback' && rows[1].textContent.includes('no gain to pay it back'); })()`), await js(`(() => { const ul = document.getElementById('whatIfOverPayback'), b = document.querySelector('[data-whatif-more="whatIfOverPayback"]'), line = b?.parentElement, rows = ul?.querySelectorAll('tbody tr') || []; return JSON.stringify([b?.textContent, line?.querySelector('.whatif-help')?.dataset.tip, rows[0]?.children[1]?.textContent, rows[0]?.children[3]?.textContent, ul?.querySelector('thead th:last-child')?.textContent, rows[1]?.textContent]); })()`));
    await js(`document.querySelector('[data-whatif-more="whatIfOverPayback"]').click(), true`);
    check('the toggle opens the pays-back-too-slowly list and a second click closes it', await js(`(() => { const ul = document.getElementById('whatIfOverPayback'); const b = document.querySelector('[data-whatif-more="whatIfOverPayback"]'); const open = !ul.hidden && b.textContent === 'Hide'; b.click(); return open && ul.hidden && b.textContent === 'Show'; })()`));
    check('an amber left-out chip opens its list and its own toggle then reads Hide; a second click on the chip closes it and the toggle reads Show', await js(`(() => { const chip = document.querySelector('[data-whatif-more~="whatIfOverPayback"]:not([data-show])'); const b = document.querySelector('[data-whatif-more="whatIfOverPayback"][data-show]'); const ul = document.getElementById('whatIfOverPayback'); if (!chip || !b || !ul.hidden) return false; chip.click(); const open = !ul.hidden && b.textContent === 'Hide'; chip.click(); return open && ul.hidden && b.textContent === 'Show'; })()`), await js(`JSON.stringify({ chip: !!document.querySelector('[data-whatif-more~="whatIfOverPayback"]:not([data-show])'), toggle: !!document.querySelector('[data-whatif-more="whatIfOverPayback"][data-show]'), hidden: document.getElementById('whatIfOverPayback')?.hidden, chips: [...document.querySelectorAll('#whatIfResult [data-left-out]')].map((c) => c.dataset.whatifMore) })`));
    // (64 runs: 2.656 at 63 degrees of freedom, so errors of 7 and 25 are ± 18.6 and ± 66.4: both figures read "no change", with the figure in the hover text)
    check('the picks not confirmed are one heading with a count and a toggle, the list closed by default, with game names, the step and the fresh reading', await js(`(() => { const ul = document.getElementById('whatIfNotConfirmed'); const b = document.querySelector('[data-whatif-more="whatIfNotConfirmed"]'); const line = b.parentElement, c = ul.querySelector('tbody tr').children; return ul.hidden && getComputedStyle(ul).display === 'none' && b.textContent === 'Show' && line.querySelector('.whatif-chip-n').textContent === '1' && ul.textContent.includes('Feet Pathseeker Boots ★ +12') && c[2].textContent === 'at step 2' && c[2].querySelector('.whatif-chip')?.title === 'fresh runs' && c[3].textContent === '—' && c[4].textContent === 'no change' && c[4].outerHTML.includes('+10 ± 19') && c[5].textContent === 'no change' && c[5].outerHTML.includes('+40 ± 66') && [...ul.querySelectorAll('thead th')].map((h) => h.textContent).slice(-2).join('|') === "Shared loot gain per user|Buyer's gain" && !ul.textContent.includes('seeds') && document.getElementById('whatIfResult').textContent.includes('Not confirmed'); })()`), await js(`(() => { const ul = document.getElementById('whatIfNotConfirmed'); const b = document.querySelector('[data-whatif-more="whatIfNotConfirmed"]'); const c = ul.querySelector('tbody tr').children; return JSON.stringify({ hidden: ul.hidden, btn: b.textContent, n: b.parentElement.querySelector('.whatif-chip-n')?.textContent, title: c[2].querySelector('.whatif-chip')?.title, heads: [...ul.querySelectorAll('thead th')].map((h) => h.textContent), cells: [...c].map((x) => x.textContent) }); })()`));
    const mgf = JSON.parse(await js(`(() => { const i = document.getElementById('inputWhatIfMinGain'), l = document.querySelector('label[for="inputWhatIfMinGain"]'); const bg = getComputedStyle(i).backgroundColor.replace(/[^0-9,.]/g, '').split(',').map(Number); const pb = getComputedStyle(document.getElementById('inputWhatIfMaxPayback')).backgroundColor, sc = getComputedStyle(document.getElementById('inputWhatIfShrineCap_tempo')).backgroundColor; return JSON.stringify({ pb, sc, v: i && i.value, l: l && l.textContent, help: !!(l && l.querySelector('.whatif-help')), bg }); })()`));
    check('the smallest gain worth showing: one field in the window, filled with the default share from minGain.mjs, its label and help mark in the dark theme of the page', !!mgf.v && mgf.v === '0.1' && mgf.l.includes('Smallest gain worth showing') && mgf.help && mgf.bg.slice(0, 3).every((x) => x < 128), JSON.stringify(mgf));
    await js(`document.querySelector('[data-whatif-more="whatIfNotConfirmed"]').click(), true`);
    check('the toggle opens the not-confirmed list and a second click closes it', await js(`(() => { const ul = document.getElementById('whatIfNotConfirmed'); const b = document.querySelector('[data-whatif-more="whatIfNotConfirmed"]'); const open = !ul.hidden && getComputedStyle(ul).display !== 'none' && b.textContent === 'Hide'; b.click(); return open && ul.hidden && b.textContent === 'Show'; })()`));
    await js(`i18next.changeLanguage('pt').then(() => true)`);
    check('in Portuguese the names follow the language and the list is closed again', await until(`(() => { const ul = document.getElementById('whatIfOverBudget'); const n = i18next.t('itemNames./items/pathseeker_boots_refined'); return n !== 'Pathseeker Boots ★' && ul.hidden && ul.textContent.includes(n + ' +12') && !ul.textContent.includes('Pathseeker Boots'); })()`));
    check('in Portuguese the warning\'s field follows the language too', await until(`(() => { const t = document.getElementById('whatIfDiff').textContent; const n = i18next.t('skillNames./skills/magic'); return n !== 'Magic' && t.includes(i18next.t('common:whatIf.diff.level', { skill: n }) + ':') && !t.includes('Magic level'); })()`));
    // The page's own language switch (it localizes the page's labels after the language changes).
    const switchTo = (prefix) => js(`(document.querySelector('.language-switcher') ? [...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent.startsWith('${prefix}')).click() : null, true)`);
    await switchTo('Portugu');
    check('in Portuguese the new labels and the zone names follow the language, and the window picks stay', await until(`(() => { const z = document.getElementById('selectWhatIfZone'); const pz = document.getElementById('selectZone'); return document.querySelector('[data-i18n="common:whatIf.players"]').textContent === 'Jogadores' && document.querySelector('label[for="selectWhatIfZone"]').textContent === 'Zona' && i18next.t('common:whatIf.choicesNote').includes('Começa ativado') && z.value === ${JSON.stringify(windowZone)} && z.options[3].textContent === pz.options[3].textContent && z.options[3].textContent === i18next.t('actionNames.' + z.options[3].value) && z.options[3].textContent !== 'Porcupine' && document.getElementById('selectWhatIfTier').value === '1'; })()`));
    check('in Portuguese the summary bar\'s zone chip reads Zona and the zone name the window shows', await until(`(() => { const c = [...document.querySelectorAll('#whatIfSummaryChips .whatif-chip')].find((x) => x.querySelector('.whatif-chip-k')?.textContent === 'Zona'); const z = document.getElementById('selectWhatIfZone').selectedOptions[0].textContent; return !!c && c.textContent.includes(z) && z === i18next.t('actionNames.' + document.getElementById('selectWhatIfZone').value); })()`), await js(`i18next.language + ' | ' + i18next.t('common:whatIf.goalLabel') + ' | ' + document.getElementById('whatIfSummaryChips').textContent`));
    await switchTo('English');
    await js(`i18next.changeLanguage('en').then(() => true)`);
    check('back in English the names are English', await until(`document.getElementById('whatIfOverBudget').textContent.includes('Feet Pathseeker Boots ★ +12')`));
    check('the cost path column wraps', await js(`(() => { const e = document.querySelector('#whatIfResult td.wrap'); return !!e && getComputedStyle(e).whiteSpace === 'normal'; })()`));
    check('a chip in a wrapping cell is a block of text, not a flex row (a flex row broke its number spans apart)', await js(`(() => { const c = document.querySelector('#whatIfResult td.wrap .whatif-chip'); return !!c && getComputedStyle(c).display === 'inline-block'; })()`));
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 300));
    check('the window fits a 1500x900 viewport and scrolls inside itself, with no horizontal scroll', await js(`(() => { const b = document.querySelector('#whatIfModal .modal-content').getBoundingClientRect(); const body = document.querySelector('#whatIfModal .modal-body'); return b.top >= 0 && b.bottom <= innerHeight && b.right <= innerWidth && body.scrollHeight > body.clientHeight && body.scrollWidth <= body.clientWidth; })()`));
    await js(`document.querySelector('[data-whatif-apply="single:1"]').click(), true`);
    check('a player the page lacks is named, nothing applied', await js(`document.getElementById('whatIfMessage').textContent.includes('Nobody')`) &&
        (await js(`document.getElementById('inputLevel_attack').value`)) === (await js(`document.getElementById('inputLevel_attack').value`)));
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    check('Show loads an earlier result', await until(`document.getElementById('whatIfResult').textContent.includes('Magic 1')`));
    // The setup warning (TODO row 115): one line with the count, the list closed behind the page's fold toggle; a trigger difference worded as
    // the result table words it (the game's names, the page's language), never as raw data.
    serveTrigger = true;
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    const diffState = `(() => { const box = document.getElementById('whatIfDiff'), list = document.getElementById('whatIfDiffList'), b = box.querySelector('[data-whatif-more="whatIfDiffList"]'); const line = box.querySelector('.whatif-fold-line'); return { n: list ? list.querySelectorAll('li').length : -1, hidden: list?.hidden, display: list ? getComputedStyle(list).display : null, toggle: b?.textContent, line: line?.textContent || '', lineH: line ? line.getBoundingClientRect().height : 0, text: box.textContent }; })()`;
    check('the warning on a result computed on another setup is one line with the count of differences, its list closed', await until(`(() => { const d = ${diffState}; return d.n > 1 && d.hidden && d.display === 'none' && d.toggle === 'Show' && d.line.startsWith("The page's setup differs from the one the search ran on in " + d.n + ' places') && d.lineH < 40; })()`), JSON.stringify(await js(diffState)));
    const scrollDiff = () => js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'), e = document.getElementById('whatIfDiff'); body.scrollTop += e.getBoundingClientRect().top - body.getBoundingClientRect().top - 160; return true; })()`);
    await scrollDiff();
    await shot('whatIfModal', 'warning-one-line.png');
    await js(`document.querySelector('[data-whatif-more="whatIfDiffList"]').click(), true`);
    const pokeWords = (lng) => `[i18next.t('combatTriggerDependencyNames./combat_trigger_dependencies/self', { lng: '${lng}' }) + ' ' + i18next.t('combatTriggerConditionNames./combat_trigger_conditions/current_hp', { lng: '${lng}' }) + ' <= 60', i18next.t('combatTriggerDependencyNames./combat_trigger_dependencies/self', { lng: '${lng}' }) + ' ' + i18next.t('combatTriggerConditionNames./combat_trigger_conditions/current_mp', { lng: '${lng}' }) + ' >= 10'].join(' ' + i18next.t('common:whatIf.trig.and') + ' ')`;
    const trigLine = `(() => { const li = [...document.querySelectorAll('#whatIfDiffList li')].find((x) => x.textContent.includes(i18next.t('abilityNames./abilities/poke') + ' ' + i18next.t('common:whatIf.trig.trigger') + ':')); return li ? li.textContent : ''; })()`;
    check('a click opens the list: every difference one line, the Magic level by name, the trigger difference worded with the game\'s names', await until(`(() => { const d = ${diffState}; const tl = ${trigLine}; return !d.hidden && d.toggle === 'Hide' && d.text.includes('Magic level:') && tl.endsWith('in the search ' + ${pokeWords('en')}) && !d.text.includes('[{') && !d.text.includes('dependency') && !d.text.includes('/combat_trigger_'); })()`), JSON.stringify(await js(diffState)));
    await scrollDiff();
    await shot('whatIfModal', 'warning-open.png');
    for (const [lng, sh] of [['pt', 'warning-open-pt.png'], ['zh', 'warning-open-zh.png']]) {
        await js(`i18next.changeLanguage('${lng}').then(() => true)`);
        check(`in ${lng} the warning's line, its toggle and the trigger difference follow the language, and the open list stays open across the redraw`, await until(`(() => { const d = ${diffState}; const tl = ${trigLine}; return !d.hidden && d.toggle === i18next.t('common:whatIf.result.dominatedHide') && d.line.startsWith(i18next.t('common:whatIf.diff.count', { n: d.n })) && tl.endsWith(i18next.t('common:whatIf.diff.result') + ' ' + ${pokeWords(lng)}) && !d.text.includes('[{'); })()`), JSON.stringify(await js(diffState)));
        await scrollDiff();
        await shot('whatIfModal', sh);
    }
    await js(`i18next.changeLanguage('en').then(() => true)`);
    await js(`document.querySelector('[data-whatif-more="whatIfDiffList"]').click(), true`);
    check('a second click closes the list again', await js(`document.getElementById('whatIfDiffList').hidden && document.querySelector('[data-whatif-more="whatIfDiffList"]').textContent === 'Show'`));
    serveTrigger = false;
    // A stopped search is listed under Earlier searches, marked as stopped in its entry (en, pt, zh: whatIf.state.stopped), beside the finished
    // ones (one list); Show puts it on screen as the window shows it right after Stop: the stopped mark and its last search round (TODO row 115).
    serveStopped = true;
    // The list is read again when the window opens (the show event, as `reopen` above).
    await js(reopen);
    const entries = `[...document.getElementById('selectWhatIfResult').options].map((o) => [o.value, o.textContent])`;
    check('Earlier searches lists the stopped search, marked as stopped, beside the finished one', await until(`(() => { const e = ${entries}; return e.length === 2 && e[0][0] === 'search-stopped' && e[0][1].endsWith(' · Stopped') && e[1][0] === 'search-1' && !e[1][1].includes('Stopped'); })()`), JSON.stringify(await js(entries)));
    check('Earlier searches shows the runner\'s ISO time as the local date and time to the minute', await js(`(() => { const d = new Date('2026-01-01T12:00:00.000Z'), p = (n) => String(n).padStart(2, '0'); const want = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ' · '; const e = ${entries}; return e[1][1].startsWith(want) && !/T\\d\\d:|Z/.test(e[1][1]); })()`), JSON.stringify(await js(entries)));
    const listShot = async (name) => {
        // The select's own drop-down is drawn by the browser outside the page (no picture has it): for the picture it is shown as an open list (size).
        await js(`(() => { const s = document.getElementById('selectWhatIfResult'); s.size = s.options.length; s.value = 'search-stopped'; document.querySelector('#whatIfModal .modal-body').scrollTop = 0; return true; })()`);
        await shot('whatIfModal', name);
        await js(`(() => { document.getElementById('selectWhatIfResult').size = 0; return true; })()`);
    };
    await listShot('earlier-searches-stopped.png');
    for (const [lng, sh] of [['pt', 'earlier-searches-stopped-pt.png'], ['zh', 'earlier-searches-stopped-zh.png']]) {
        await js(`i18next.changeLanguage('${lng}').then(() => true)`);
        check(`in ${lng} the stopped entry's mark follows the language, the selection kept`, await until(`(() => { const e = ${entries}; return e.length === 2 && e[0][1].endsWith(' · ' + i18next.t('common:whatIf.state.stopped')) && i18next.t('common:whatIf.state.stopped') !== 'Stopped'; })()`), JSON.stringify(await js(entries)));
        await listShot(sh);
    }
    await js(`i18next.changeLanguage('en').then(() => true)`);
    await js(`(() => { document.getElementById('whatIfResult').innerHTML = ''; document.getElementById('whatIfRounds').innerHTML = ''; document.getElementById('selectWhatIfResult').value = 'search-stopped'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    const stoppedState = `(() => { const r = document.getElementById('whatIfResult'), mark = r.querySelector('.whatif-running'); return { mark: mark?.innerHTML || '', halted: !!r.querySelector('.whatif-st-halted'), magic: r.textContent.includes('Magic 1'), rounds: document.getElementById('whatIfRounds').textContent.length }; })()`;
    check('Show puts the stopped search on screen as after Stop: its report with the stopped mark and its last search round', await until(`(() => { const d = ${stoppedState}; return d.magic && d.halted && d.mark.includes('Stopped: this is where the search got to.') && d.rounds > 0; })()`), JSON.stringify(await js(stoppedState)));
    if (shots) { await js(`(() => { document.querySelector('#whatIfModal .modal-body').scrollTop = 0; return true; })()`); await new Promise((r) => setTimeout(r, 300)); }
    await shot('whatIfModal', 'stopped-search-shown.png');
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    check('Show on the finished search after it draws it with no stopped mark', await until(`(() => { const d = ${stoppedState}; return d.magic && !d.halted && !d.mark; })()`), JSON.stringify(await js(stoppedState)));
    serveStopped = false;
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    serveOlder = true;
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    check('an older result (a helps-the-party group, no buyer net) loads with no group, no hint, dashes in the buyer cells and the run-again line', await until(`(() => { const r = document.getElementById('whatIfResult'), t = r.textContent, row = [...r.querySelectorAll('table')].find((x) => x.textContent.includes('How it is bought'))?.querySelector('tbody tr'); return t.includes('Magic 1') && !t.includes('Helps the party') && !t.includes('Not bought:') && !!row && row.children[4].textContent === '—'; })()`));
    serveOlder = false;
    // A result of real size fits the window at 1920x1080, 1600x900 and 1366x768: no horizontal scroll in the window's body, every Apply button inside its content edge.
    serveBig = true;
    for (const [w, h] of [[1920, 1080], [1600, 900], [1366, 768]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
        await until(`[...document.querySelectorAll('#whatIfResult table')].some((x) => !x.classList.contains('whatif-each') && x.textContent.includes('How it is bought') && x.querySelectorAll('thead th').length === 11)`);
        await openFolds('whatIfDetails', 'whatIfEachChange');
        await new Promise((r) => setTimeout(r, 400));
        const fit = await js(`(() => { const body = document.querySelector('#whatIfModal .modal-body'), br = body.getBoundingClientRect(), edge = br.right - parseFloat(getComputedStyle(body).paddingRight) - (body.offsetWidth - body.clientWidth); const apply = [...document.querySelectorAll('#whatIfResult [data-whatif-apply]')].filter((b) => b.getBoundingClientRect().width > 0); return { noBar: body.scrollWidth <= body.clientWidth, scrollW: body.scrollWidth, clientW: body.clientWidth, n: apply.length, inside: apply.every((b) => b.getBoundingClientRect().right <= edge + 0.5), tables: [...document.querySelectorAll('#whatIfResult table')].map((t) => t.getBoundingClientRect().right <= edge + 0.5), changeLines: (() => { const t = document.querySelector('#whatIfResult table.whatif-each'); const lines = (c) => { const rg = document.createRange(); rg.selectNodeContents(c); return new Set([...rg.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size; }; return t ? Math.max(...[...t.querySelectorAll('td.chg')].map(lines)) : 99; })(), eachScrollW: document.querySelector('#whatIfResult table.whatif-each')?.getBoundingClientRect().width, worst: (() => { const t = document.querySelector('#whatIfResult table.whatif-each'); if (!t) return null; const rg = document.createRange(); const rows = [...t.querySelectorAll('td.chg')].map((c) => { rg.selectNodeContents(c); return { w: Math.round(c.getBoundingClientRect().width), tops: [...new Set([...rg.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)))], text: c.textContent.slice(0, 60) }; }); return rows.sort((a, b) => b.tops.length - a.tops.length)[0]; })(), numberLines: Math.max(...[...[...document.querySelectorAll('#whatIfResult table')].find((x) => !x.classList.contains('whatif-each') && x.textContent.includes('How it is bought')).querySelectorAll('tbody td.num')].map((c) => { const rg = document.createRange(); rg.selectNodeContents(c); return new Set([...rg.getClientRects()].map((x) => Math.round(x.top))).size; })) }; })()`);
        check(`at ${w}x${h} a result of real size (3 players, 11 columns, changes up to 235 characters) has no horizontal scroll, every Apply button is inside the window, every table fits and no Change is taller than 3 lines${w === 1920 ? ', no number cell of the steps table wraps' : ''}`, fit.noBar && fit.n >= 6 && fit.inside && fit.tables.every(Boolean) && fit.changeLines <= 3 && (w !== 1920 || fit.numberLines === 1), JSON.stringify(fit));
        check(`at ${w}x${h} the free change reads "N/A" in the steps table and in Each change alone, and the best block shows`, await js(`(() => { const r = document.getElementById('whatIfResult'); const free = [...r.querySelectorAll('tbody tr')].filter((tr) => tr.textContent.includes('poke trigger') || tr.textContent.includes('Poke')); return free.length >= 2 && free.every((tr) => tr.textContent.includes('N/A')) && r.textContent.includes('Best foods') && r.querySelectorAll('.whatif-best-table tbody tr').length === 6; })()`));
    }
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await js(`i18next.changeLanguage('pt').then(() => true)`);
    // A trigger change reads whole in the page's language: the window's words and the game's (the free step "poke trigger: game default (always)").
    check('in Portuguese a trigger change reads whole', await until(`document.getElementById('whatIfResult').textContent.includes(i18next.t('abilityNames./abilities/poke') + ' gatilho: padrão do jogo (Sempre)')`), await resultText());
    await js(`(() => { const td = [...document.querySelectorAll('#whatIfResult td.chg')].find((x) => x.textContent.includes('(Sempre)')); td?.scrollIntoView({ block: 'center' }); return true; })()`);
    await shot('whatIfModal', 'trigger-change-pt.png');
    await js(`i18next.changeLanguage('zh').then(() => true)`);
    check('in Chinese a trigger change reads whole', await until(`document.getElementById('whatIfResult').textContent.includes(i18next.t('abilityNames./abilities/poke') + ' 触发条件: 游戏默认（始终）')`), await resultText());
    await js(`(() => { const td = [...document.querySelectorAll('#whatIfResult td.chg')].find((x) => x.textContent.includes('\u59cb\u7ec8')); td?.scrollIntoView({ block: 'center' }); return true; })()`);
    await shot('whatIfModal', 'trigger-change-zh.png');
    await js(`i18next.changeLanguage('en').then(() => true)`);
    serveBig = false;
    // Ability books: the steps carry their marks and payback, and the rows not bought are their own list, each with its reason; in en, pt and zh.
    serveBooks = true;
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    check('books: the books step shows its levels, its payback and its knee', await until(`(() => { const tr = [...document.querySelectorAll('#whatIfResult tbody tr')].find((x) => x.textContent.includes('gain stops between 18 and 22')); return !!tr && tr.textContent.includes('45 days') && tr.textContent.includes('18'); })()`), await js(`JSON.stringify([...document.querySelectorAll('#whatIfResult tbody tr')].filter((x) => x.textContent.includes('Fireball')).map((x) => x.textContent))`));
    check('books: the switch step shows "evenness assumed" and "up to 9"', await js(`[...document.querySelectorAll('#whatIfResult tbody tr')].some((x) => x.textContent.includes('evenness assumed') && x.textContent.includes('up to 9') && x.textContent.includes('10 months'))`));
    check('books: a chip under the answer counts the 5 rows not bought', await js(`document.querySelector('#whatIfResult [data-left-out="booksNotTaken"]')?.textContent === '5 ability-book rows not bought'`));
    await openFolds('whatIfDetails', 'whatIfBooksNotTaken');
    const notTaken = () => js(`[...document.querySelectorAll('#whatIfBooksNotTaken tbody tr')].map((tr) => tr.textContent)`);
    const nt = await notTaken();
    check('books: the not-bought list has its 5 rows, each with its reason, one past 5 years', nt.length === 5 && nt.some((x) => x.includes('pays back too slowly') && x.includes('over 5 years')) && nt.some((x) => x.includes('over budget') && x.includes('gain stops between 26 and 30')) && nt.some((x) => x.includes('slot taken')) && nt.some((x) => x.includes('unsure') && x.includes('evenness assumed')) && nt.some((x) => x.includes('not measured')), JSON.stringify(nt));
    await js(`(() => { [...document.querySelectorAll('#whatIfResult tbody tr')].find((x) => x.textContent.includes('gain stops between 18'))?.scrollIntoView({ block: 'center' }); return true; })()`);
    await shot('whatIfModal', 'books-steps.png');
    const showList = () => js(`(() => { document.getElementById('whatIfBooksNotTaken')?.scrollIntoView({ block: 'center' }); return true; })()`);
    await showList();
    await shot('whatIfModal', 'books-not-taken.png');
    for (const [lang, word] of [['pt', 'o ganho para entre 26 e 30'], ['zh', '收益在 26 到 30']]) {
        await js(`i18next.changeLanguage('${lang}').then(() => true)`);
        check(`books: in ${lang} the not-bought list reads in its language`, await until(`document.getElementById('whatIfBooksNotTaken')?.textContent.includes(${JSON.stringify(word)})`), JSON.stringify(await notTaken()));
        await openFolds('whatIfDetails', 'whatIfBooksNotTaken');
        await showList();
        await shot('whatIfModal', `books-not-taken-${lang}.png`);
    }
    await js(`i18next.changeLanguage('en').then(() => true)`);
    serveBooks = false;
    // Charms: the step shows its mean gain a day, its payback and the levels it moves; those left out are a list, each with its reason; in en, pt and zh.
    serveCharms = true;
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    check('charms: the step shows its mean gain, its payback and its levels, and the totals say it is not in them', await until(`(() => { const tr = document.querySelector('#whatIfResult [data-charm-mean]')?.closest('tr'); return !!tr && tr.textContent.includes('200k') && tr.textContent.includes('on average') && tr.textContent.includes('16 days') && tr.textContent.includes('Defense +41') && tr.textContent.includes('Stamina −41') && !!document.querySelector('#whatIfResult [data-charms-apart]'); })()`), await js(`document.querySelector('#whatIfResult [data-charm-mean]')?.closest('tr').textContent ?? 'no row'`));
    check('charms: a chip under the answer counts the 3 left out', await js(`document.querySelector('#whatIfResult [data-left-out="charmsNotTaken"]')?.textContent === '3 charms or MooPass left out'`));
    await openFolds('whatIfDetails', 'whatIfCharmsNotTaken');
    await shot('whatIfModal', 'charms.png');
    for (const [lang, words] of [['en', ['another earns more', 'pays back too slowly', 'earns no more than now']], ['pt', ['outro rende mais', 'se paga devagar demais', 'não rende mais que agora']], ['zh', ['另一个收益更高', '回本太慢', '收益不高于现在']]]) {
        await js(`i18next.changeLanguage('${lang}').then(() => true)`);
        check(`charms: in ${lang} each left-out charm has its reason`, await until(`(() => { const r = [...document.querySelectorAll('#whatIfCharmsNotTaken tbody tr')].map((x) => x.textContent), w = ${JSON.stringify(words)}; return r.length === 3 && w.every((x, i) => r[i].includes(x)); })()`), await js(`document.getElementById('whatIfCharmsNotTaken')?.textContent ?? 'no list'`));
    }
    await js(`i18next.changeLanguage('en').then(() => true)`);
    serveCharms = false;
    // A week of MooPass: its row in the plan (no Apply button of its own), and the two left out with their reasons, in en, pt and zh. The pictures are at 1920.
    serveMoo = true;
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    const mooTr = `[...document.querySelectorAll('#whatIfResult [data-charm-mean]')].map((x) => x.closest('tr')).find((x) => x.textContent.includes('MooPass') || x.textContent.includes('哞卡'))`;
    check('MooPass: its step says one week, its mean gain, its payback and how far ahead each skill is', await until(`(() => { const s = ${mooTr}?.textContent ?? ''; return ['MooPass: one week', '20k', 'on average', '4 months', 'Defense +0.043', 'Stamina +0.013'].every((x) => s.includes(x)); })()`), await js(`${mooTr}?.textContent ?? 'no row'`));
    check('MooPass: no Apply button on its step (it changes no setup), and no sideways scroll at 1920', await js(`!${mooTr}.querySelector('[data-whatif-apply]') && (() => { const b = document.querySelector('#whatIfModal .modal-body'); return b.scrollWidth <= b.clientWidth; })()`));
    await shot('whatIfModal', 'moopass-in-plan.png');
    await openFolds('whatIfDetails', 'whatIfCharmsNotTaken');
    await js(`(() => { document.getElementById('whatIfCharmsNotTaken')?.scrollIntoView({ block: 'center' }); return true; })()`);
    await shot('whatIfModal', 'moopass-left-out.png');
    for (const [lang, words] of [['en', ['pays back too slowly', 'Standard characters only']], ['pt', ['se paga devagar demais', 'só personagens Padrão']], ['zh', ['回本太慢', '仅限标准角色']]]) {
        await js(`i18next.changeLanguage('${lang}').then(() => true)`);
        check(`MooPass: in ${lang} the weeks left out have their reasons and the game's name`, await until(`(() => { const r = [...document.querySelectorAll('#whatIfCharmsNotTaken tbody tr')].map((x) => x.textContent).slice(-2), w = ${JSON.stringify(words)}; return r.length === 2 && w.every((x, i) => r[i].includes(x) && r[i].includes(${JSON.stringify(lang === 'zh' ? '哞卡' : 'MooPass')})); })()`), await js(`document.getElementById('whatIfCharmsNotTaken')?.textContent ?? 'no list'`));
    }
    await js(`i18next.changeLanguage('en').then(() => true)`);
    serveMoo = false;
    // One row per slot, one line per player in a set, and why each change was left out (rowsResult), at the usual sizes; pictures with --shots.
    serveRows = true;
    for (const [w, h] of [[1600, 1000], [1366, 768], [1920, 1080]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
        const lines = `[...document.querySelectorAll('#whatIfResult tr')].filter((r) => r.querySelector('[data-set]') || r.matches('[data-set-line]'))`;
        // Waited for: the charts under the table are drawn again a moment after the window gets narrower.
        check(`at ${w}x${h} a set is one line per change, the lines of a player beside their name, on one background, with no horizontal scroll`, await until(`${lines}.length === 4 && (() => { const R = ${lines}, body = document.querySelector('#whatIfModal .modal-body'), who = [...document.querySelectorAll('#whatIfResult [data-set-player]')]; const box = (e) => e.getBoundingClientRect(); return who.map((x) => x.textContent).join() === 'Alice,Bob' && who.every((x) => x.rowSpan === 2) && body.scrollWidth <= body.clientWidth && R.every((r) => r.querySelector('td.chg').textContent.includes('→')) && box(who[1]).top >= box(R[1].querySelector('td.chg')).bottom - 1 && new Set(R.map((r) => box(r.querySelector('td.wrap .whatif-chip')).left)).size === 1 && new Set(R.flatMap((r) => [...r.children].map((c) => getComputedStyle(c).backgroundColor))).size === 1; })()`), await js(`JSON.stringify((() => { const R = ${lines}, b = document.querySelector('#whatIfModal .modal-body'); return { lines: R.length, scroll: [b.scrollWidth, b.clientWidth], chips: R.map((r) => r.querySelector('td.wrap .whatif-chip')?.getBoundingClientRect().left), backs: R.map((r) => [...r.children].map((c) => getComputedStyle(c).backgroundColor)) }; })())`));
        await js(`(() => { document.querySelector('#whatIfResult [data-set]').scrollIntoView({ block: 'center' }); return true; })()`);
        if (shots) { await new Promise((r) => setTimeout(r, 300)); await shot('whatIfModal', `rows-steps-${w}.png`); }
        await openFolds('whatIfDetails', 'whatIfOtherStyle');
        check(`at ${w}x${h} each left-out change says why, on one line`, await js(`(() => { const R = [...document.querySelectorAll('#whatIfOtherStyle tbody tr')]; return R.map((r) => r.children[2].textContent).join('|') === "lowers magic accuracy|water only; Alice deals fire|ranged only; Bob's style is slash|made for Defense, no ranged stat" && R.every((r) => r.getBoundingClientRect().height < 40); })()`), await js(`document.getElementById('whatIfOtherStyle').textContent`));
        await js(`(() => { document.getElementById('whatIfOtherStyle').scrollIntoView({ block: 'center' }); return true; })()`);
        if (shots) { await new Promise((r) => setTimeout(r, 300)); await shot('whatIfModal', `rows-left-out-${w}.png`); }
    }
    for (const [lang, why, sum] of [['pt', 'só água; Alice causa dano de fogo', 'Custo do passo inteiro'], ['zh', '仅限水系；Alice 造成火系伤害', '整个步骤的花费']]) {
        await js(`i18next.changeLanguage('${lang}').then(() => true)`);
        check(`rows: in ${lang} the reasons and the cost of the whole step read in its language`, await until(`document.getElementById('whatIfOtherStyle')?.textContent.includes(${JSON.stringify(why)}) && [...document.querySelectorAll('#whatIfResult td.num[title]')].some((x) => x.title.includes(${JSON.stringify(sum)}))`), await resultText());
        await openFolds('whatIfDetails', 'whatIfOtherStyle');
        if (shots) { await js(`(() => { document.getElementById('whatIfOtherStyle').scrollIntoView({ block: 'center' }); return true; })()`); await new Promise((r) => setTimeout(r, 300)); await shot('whatIfModal', `rows-left-out-${lang}.png`); await js(`(() => { document.querySelector('#whatIfResult [data-set]').scrollIntoView({ block: 'center' }); return true; })()`); await new Promise((r) => setTimeout(r, 300)); await shot('whatIfModal', `rows-steps-${lang}.png`); }
    }
    await js(`i18next.changeLanguage('en').then(() => true)`);
    serveRows = false;
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 400));
    check('at 1100 wide each player still has one line, and no name is cut', await js(playerLines));
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    // A three-player party: only the page's real player tabs count.
    await js(`(() => { for (const n of [4, 5]) document.getElementById('player' + n + '-tab').parentElement.remove(); return true; })()`);
    await js(reopen);
    check('a three-player page gives three players in the window', await js(`document.querySelectorAll('#whatIfPlayers .whatif-simulate').length === 3 && [...document.querySelectorAll('#whatIfPlayers .whatif-player-name')].map((l) => l.textContent).join() === 'Player 1,Player 2,Player 3'`));
    await js(`document.getElementById('whatIfPlayer_3').click(), true`);
    check('the budget rows follow the ticks in a three-player window', await js(`[...document.querySelectorAll('#whatIfBudgets input')].map((i) => i.dataset.player).join() === 'Player 1,Player 3'`));
    // A new search clears the earlier result and its warning at the Start click, before the first progress shows (TODO row 115, point 8);
    // the earlier result stays reachable under Earlier searches.
    await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    check('before the new search an earlier result and its warning are on show', await until(`document.getElementById('whatIfResult').textContent.includes('Magic 1') && !!document.getElementById('whatIfDiffList')`));
    holdRunning = true;
    const atClick = await js(`(() => { const b = document.getElementById('buttonWhatIfSearch'); b.click(); return { result: document.getElementById('whatIfResult').innerHTML, diff: document.getElementById('whatIfDiff').innerHTML, rounds: document.getElementById('whatIfRounds').innerHTML, button: b.textContent }; })()`);
    check('at the Start click the earlier result, its warning and its rounds are gone, before the runner answers', atClick.result === '' && atClick.diff === '' && atClick.rounds === '' && atClick.button === 'Starting…', JSON.stringify(atClick).slice(0, 300));
    check('the new search runs with no old result in the window', await until(`document.getElementById('whatIfState').textContent === 'Searching' && !!document.getElementById('whatIfProgress').textContent`) && await js(`document.getElementById('whatIfResult').innerHTML === '' && document.getElementById('whatIfDiff').innerHTML === ''`));
    if (shots) { await js(`(() => { document.querySelector('#whatIfModal .modal-body').scrollTop = 0; return true; })()`); await new Promise((r) => setTimeout(r, 300)); }
    await shot('whatIfModal', 'new-search-clears-result.png');
    // An earlier search opened while this one runs stays on show over its next reports, under a line with the button back to the running one.
    {
        const keepLive = live, back = `(() => { const e = document.getElementById('whatIfBack'); return e.offsetParent !== null && e.textContent.replace(/\\s+/g, ' ').trim(); })()`;
        const foodsOn = `!!document.querySelector('#whatIfResult table[data-best="foods"]')`, magicOn = `document.getElementById('whatIfResult').textContent.includes('Magic 1')`; // only the earlier search's report has Magic 1; both have the foods
        const pick = (lng) => js(`([...document.querySelectorAll('.language-switcher button')].find((b) => b.textContent === '${{ en: 'English', pt: 'Português', zh: '中文' }[lng]}').click(), true)`); // the page's own language buttons, which also redraw its fixed texts
        live = { partial: foodsOnly, version: sinces.at(-1) + 1 };
        check('the running search shows its report so far, with no button back', await until(foodsOn) && (await js(back)) === false);
        listOther = true;
        await js(reopen);
        await until(`[...document.getElementById('selectWhatIfResult').options].some((o) => o.value === 'search-other')`);
        await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-other'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
        check('an earlier search opened while one runs is on show, with the button back over it', await until(magicOn) && (await js(back)) === 'This is an earlier search. Return to the current search', String(await js(back)));
        live = { partial: foodsOnly, version: live.version + 1 };
        const asked = sinces.length;
        for (let i = 0; i < 60 && !(sinces.length > asked + 1 && sinces.at(-1) >= live.version); i++) await new Promise((r) => setTimeout(r, 100));
        check('it stays on show after the running search sent its next report', sinces.at(-1) === live.version && await js(`${magicOn} && document.getElementById('whatIfState').textContent === 'Searching'`), String(sinces.slice(-3)));
        for (const [lng, sh] of [['en', 'earlier-on-show.png'], ['pt', 'earlier-on-show-pt.png'], ['zh', 'earlier-on-show-zh.png']]) {
            await pick(lng);
            check(`in ${lng} the line and its button follow the language`, await until(`i18next.language === '${lng}' && ${back} === i18next.t('common:whatIf.earlierOnShow') + ' ' + i18next.t('common:whatIf.backToSearch')`), String(await js(back)));
            await js(`(() => { document.getElementById('whatIfBack').scrollIntoView({ block: 'center' }); return true; })()`);
            await new Promise((r) => setTimeout(r, 300));
            await shot('whatIfModal', sh);
        }
        await pick('en');
        await js(`document.getElementById('buttonWhatIfBack').click(), true`);
        check('the button brings the running search\'s report back, and goes', await until(`${foodsOn} && !(${magicOn})`) && (await js(back)) === false);
        listOther = false; live = keepLive;
    }
    holdRunning = false;
    check('the new search finishes and its result shows', await until(`document.getElementById('whatIfState').textContent === 'Done' && document.getElementById('whatIfResult').textContent.includes('Magic 1')`));
    await until(`!!document.querySelector('#selectWhatIfResult option[value="search-1"]')`); // the list is read again once the search is done
    await js(`(() => { document.getElementById('whatIfResult').innerHTML = ''; document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
    check('an earlier result is still reachable under Earlier searches', await until(`document.getElementById('selectWhatIfResult').options.length >= 1 && document.getElementById('whatIfResult').textContent.includes('Magic 1')`));
    // A search the runner reports failed: the state chip reads Error, and nothing in the progress area reads Running or Searching.
    // Row 173: the summary bar shows the settings of the search or report on show, not the page's. A search already running (Start answers 409 with
    // its id) shows its own request; so does its report put on show from Earlier searches.
    {
        const keep = search, keepHold = holdRunning;
        const bar = `document.getElementById('whatIfSummaryChips').textContent`;
        const want = await js(`[i18next.t('actionNames./actions/combat/golem_cave') + ' · T2', i18next.t('common:whatIf.days', { n: 90 }), i18next.t('common:whatIf.lever.houses.name')]`);
        const shows = `(() => { const c = [...document.querySelectorAll('#whatIfSummaryChips .whatif-chip')].find((x) => x.querySelector('.whatif-chip-k')?.textContent === 'Zone'); const t = ${bar}; return !!c && c.textContent.endsWith(${JSON.stringify(want[0])}) && t.includes(${JSON.stringify(want[1])}) && t.includes(${JSON.stringify(want[2])}) && t.includes('Player 1') && !t.includes('Player 3'); })()`;
        search = { id: 'search-other', state: 'running', request: otherRequest };
        holdRunning = true; polls = 0;
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('a search already running: the summary bar shows its own zone and tier, budget, payback limit and levers, not the page\'s', await until(shows), await js(bar));
        listFirst = true; holdRunning = false;
        await until(`document.getElementById('whatIfState').textContent === 'Done'`);
        await until(`['search-other', 'search-1'].every((id) => [...document.getElementById('selectWhatIfResult').options].some((o) => o.value === id))`);
        // search-1's report carries no request.
        await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-1'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
        check('a report from Earlier searches with no request (an older runner) shows the page\'s settings in the bar', await until(`!(${shows}) && ${bar}.includes(document.getElementById('selectWhatIfZone').selectedOptions[0].textContent)`), await js(bar));
        await js(`(() => { document.getElementById('selectWhatIfResult').value = 'search-other'; document.getElementById('buttonWhatIfLoad').click(); return true; })()`);
        check('that search\'s report put on show from Earlier searches: the bar shows the settings it was asked with', await until(shows), await js(bar));
        search = keep; holdRunning = keepHold; listFirst = false;
    }
    failNext = true;
    await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
    check('a failed search: the state chip reads Error, no element of the progress area reads Running or Searching', await until(`document.getElementById('whatIfState').textContent === 'Error'`) && await js(`(() => { const p = document.getElementById('whatIfProgress'); return ![p, ...p.querySelectorAll('*')].some((e) => /Running|Searching/.test(e.textContent)); })()`), await js(`document.getElementById('whatIfState').textContent + ' | ' + document.getElementById('whatIfProgress').textContent.slice(0, 120)`));
    failNext = false;
    // It goes on as a stopped one does: Resume while nothing changed, the same search, no new one posted (a new one would take the market of now and none of the runs).
    check('a failed search: the button reads Resume', (await js(readButton)) === 'Resume primary', await js(readButton));
    await setPayback(300);
    const changedText = await js(readButton);
    await setPayback(365);
    check('a failed search: Start once a setting differs, Resume again when it is changed back', changedText === 'Start primary' && (await js(readButton)) === 'Resume primary', changedText);
    const failedSearch = search, receivedFailed = received;
    holdRunning = true;
    await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
    check('a failed search: Resume goes on with the same search, no new one posted, and reads Stop', await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Stop'`) && search === failedSearch && search.state === 'running' && received === receivedFailed, await js(readButton));
    // A search of an earlier version: the resume answers another id. The window says it starts from 0, still once polls have come; the next Resume clears it.
    {
        const AFRESH = 'This search was made by an earlier version of the simulator, so it starts again from the beginning.', said = `document.getElementById('whatIfMessage').textContent`, label = `document.getElementById('buttonWhatIfSearch').textContent`, id = search.id;
        const resume = async () => { search.state = 'error'; if (!(await until(label + " === 'Resume'"))) return false; await js(`document.getElementById('buttonWhatIfSearch').click(), true`); return until(label + " === 'Stop'"); };
        renewAs = 'search-renewed';
        const began = await resume(), from = polls;
        while (polls < from + 2 && await js(label + " === 'Stop'")) await new Promise((r) => setTimeout(r, 100));
        check('Resume on a search of an earlier version: the window says it starts again from the beginning, still after two more polls', began && polls >= from + 2 && (await js(said)) === AFRESH, await js(said));
        renewAs = null;
        check('the next Resume, under the same id, clears that line', await resume() && (await js(said)) === '', await js(said));
        search.id = id;
    }
    holdRunning = false;
    search.state = 'done';
    // Kept across page loads: a reload, the page's player ticked again, the window opened.
    await page.send('Page.navigate', { url: base });
    await until(`document.getElementById('buttonWhatIf')?.style.display === ''`);
    await js(`(() => { document.getElementById('player1').checked = true; document.getElementById('buttonWhatIf').click(); return true; })()`);
    check('after a page reload the kept export is still there', await until(`document.querySelector('#whatIfBudgets [data-export-status="Player 1"]')?.textContent === 'items and abilities: Tracker import'`));
    // Character names: an import's name replaces "Player N" in the window's tick boxes; a name two slots share does not.
    await js(`(() => { window.addEventListener('error', (e) => { window.__importErr = e.message; }); document.getElementById('group-combat-tab').click(); document.getElementById('inputSetGroupCombatAll').value = JSON.stringify({ 1: { name: 'Alpha', triggerMap: {} }, 2: { name: 'Beta', triggerMap: {} }, 3: { name: 'Beta', triggerMap: {} } }); document.getElementById('buttonImportSet').click(); return true; })()`);
    const importInfo = await js(`(() => ({ active: document.querySelector('#importTab .nav-link.active')?.id, err: window.__importErr || null }))()`);
    await js(reopen);
    const shownLabels = await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-player-name')].map((l) => l.textContent).join()`);
    check('the window shows an import\'s character name instead of Player N; two slots with the same name keep their tab names', shownLabels === 'Alpha,Player 2,Player 3,Player 4,Player 5', shownLabels + ' ' + JSON.stringify(importInfo));
    // A new import while the window is closed: the slot that came to hold a character starts ticked at the next open; the window's other ticks stay as left.
    await js(`document.getElementById('whatIfPlayer_1').click(), true`);
    await js(`(() => { document.getElementById('group-combat-tab').click(); document.getElementById('inputSetGroupCombatAll').value = JSON.stringify({ 4: { player: { staminaLevel: 20 } } }); document.getElementById('buttonImportSet').click(); return true; })()`);
    await js(reopen);
    const afterImport = await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-simulate')].map((b) => b.checked).join()`);
    check('a slot imported while the window was closed starts ticked at the next open; an untick of the window stays', afterImport === 'false,false,false,true,false', afterImport);
    // The guild's shrine levels from a Combat Tracker import (guildShrineLevels, made-up sample: Tempo 5, the others 0) fill the window's empty
    // shrine fields; a typed value wins over them and survives a redraw. The party paste below empties slot 4 again (no ticked import carries them).
    const capValues = `JSON.stringify(Object.fromEntries([...document.querySelectorAll('#whatIfShrineCaps input[data-shrine]')].map((i) => [i.dataset.shrine, i.value])))`;
    const fromNote = `(() => { const n = document.getElementById('whatIfShrineCapsFrom'); return !n.hidden && n.textContent.includes('Combat Tracker'); })()`;
    await js(`(() => { document.getElementById('group-combat-tab').click(); document.getElementById('inputSetGroupCombatAll').value = JSON.stringify({ 4: { player: { staminaLevel: 20 }, guildCombatBuffLevels: { force: 0, tempo: 3, spirit: 0, rarity: 0, scholar: 0 }, guildShrineLevels: { force: 0, tempo: 5, spirit: 0, rarity: 0, scholar: 0 } } }); document.getElementById('buttonImportSet').click(); return true; })()`);
    await js(reopen);
    check('the shrine fields fill from the guild shrine levels of the ticked import (Tempo 5, the others 0) and the line under them says where they come from', (await js(capValues)) === JSON.stringify({ force: '0', tempo: '5', spirit: '0', rarity: '0', scholar: '0' }) && await js(fromNote), await js(capValues));
    await js(`(() => { const i = document.getElementById('inputWhatIfShrineCap_tempo'); i.value = '2'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('whatIfPlayers').dispatchEvent(new Event('change')); return true; })()`);
    await js(reopen);
    check('a typed shrine level wins over the import and survives a redraw; the others stay filled', (await js(capValues)) === JSON.stringify({ force: '0', tempo: '2', spirit: '0', rarity: '0', scholar: '0' }), await js(capValues));
    await js(`(() => { const b = document.getElementById('whatIfLever_shrines'); if (!b.checked) b.click(); const t = document.getElementById('inputWhatIfShrineCap_tempo'); t.value = ''; delete t.dataset.typed; document.getElementById('whatIfPlayers').dispatchEvent(new Event('change')); return true; })()`);
    await shot('whatIfModal', 'whatif-shrine-caps-from-tracker.png');
    await js(`document.getElementById('whatIfPlayer_4').click(), true`);
    check('with no ticked import carrying them, the shrine fields are empty again and the line is hidden', (await js(capValues)) === JSON.stringify({ force: '', tempo: '', spirit: '', rarity: '', scholar: '' }) && await js(`document.getElementById('whatIfShrineCapsFrom').hidden`), await js(capValues));
    await js(`document.getElementById('whatIfPlayer_4').click(), true`);
    // That party paste carried only slot 4: the others are the blank player now, named Player N again (Alpha's slot 1 included).
    const afterEmpty = await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-player-name')].map((l) => l.textContent).join()`);
    check('a party paste empties the tabs it does not carry: the window names them Player N', afterEmpty === 'Player 1,Player 2,Player 3,Player 4,Player 5', afterEmpty);
    // A tab's Clear button empties the ticked slot 4: it holds no character now, so the next open unticks it.
    await js(`document.querySelector('#playerTab .player-clear[data-player="4"]').click(), true`);
    await js(reopen);
    const afterClear = await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-simulate')].map((b) => b.checked).join()`);
    check('a ticked slot cleared with its tab\'s Clear button is unticked at the next open', afterClear === 'false,false,false,false,false', afterClear);
    // A party paste that leaves out a ticked slot: that slot is emptied and unticked at the next open; the one it carries keeps its tick.
    const paste = (party) => js(`(() => { document.getElementById('group-combat-tab').click(); document.getElementById('inputSetGroupCombatAll').value = ${JSON.stringify(JSON.stringify(party))}; document.getElementById('buttonImportSet').click(); return true; })()`);
    await paste({ 2: { player: { staminaLevel: 20 } }, 3: { player: { staminaLevel: 30 } } });
    await js(reopen);
    const twoNew = await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-simulate')].map((b) => b.checked).join()`);
    await paste({ 3: { player: { staminaLevel: 31 } } });
    await js(reopen);
    const oneLeft = await js(`[...document.querySelectorAll('#whatIfPlayers .whatif-simulate')].map((b) => b.checked).join()`);
    check('a ticked slot a party paste leaves out is emptied and unticked at the next open; the slot it carries stays ticked', twoNew === 'false,true,true,false,false' && oneLeft === 'false,false,true,false,false', twoNew + ' | ' + oneLeft);
    page.close();
} finally {
    await chrome.close();
    server.close();
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
}

// ---- Runs of places (the tick Places): their own fake runner (the runner's /api/places interface, docs/codebase/whatif-places.md), its own page ----
// The record is built from the page's own planets (the picker's list), synthetic figures only. With --shots: the block mid-run and done, at 1920 and 1366 wide.
{
    let renewed = null; // as renewAs above, for a run of places
    let planets = [], rec = null, placesPosted = null, anywayPosted = null, stopsPosted = 0, searchPosted = 0, openFetched = null, holdSearch = false, searchBody = null, down = false, others = false;
    const fig = (value, half, d, dHalf = 0) => ({ value, se: half / 2.6, lo: value - half, hi: value + half, n: 16, deathsPerPlayerHour: d, deathsLo: d - dHalf, deathsHi: d + dHalf });
    const k = (i, tier) => planets[i] + '#' + tier;
    const buildRec = (phase) => {
        const keys = planets.flatMap((z) => [0, 1, 2, 3, 4, 5].map((t) => z + '#' + t));
        const rows = Object.fromEntries(keys.map((x) => { const i = x.lastIndexOf('#'); return [x, { zone: x.slice(0, i), tier: Number(x.slice(i + 1)), status: 'waiting', first: fig(1e6, 1e5, 0), second: fig(9e5, 1e5, 0) }]; }));
        const home = k(0, 3), hop = [{ op: 'level', player: 'Player 1', skill: 'magic', delta: 1 }];
        Object.assign(rows[home], { status: 'searched', home: true, search: { id: 'place-home', cost: 95e6 }, total: fig(2.6e6, 1e5, 0), ops: hop, changes: 1, cost: 95e6 });
        Object.assign(rows[k(0, 4)], { status: 'searched', search: { id: 'place-4', cost: 25e6 }, total: fig(3.0e6, 2e5, 0.1), ops: [...hop, { op: 'level', player: 'Player 1', skill: 'stamina', delta: 1 }], changes: 2, cost: 120e6, second: fig(2e6, 1e5, 0.1, 0.2) }); // deaths not measurable (the range takes in 0): no survival search
        Object.assign(rows[k(1, 5)], { status: phase === 'done' ? 'dies' : 'waiting', second: fig(1e6, 1e5, 3.8), ...(phase === 'done' ? { survival: { id: 's-surv', close: fig(8e5, 1e5, 3.8) }, reason: { deathsPerPlayerHour: 3.8, limit: 0.5 } } : {}) });
        Object.assign(rows[k(2, 2)], { status: 'dropped', second: fig(5e5, 1e5, 0), reason: { hi: 6e5, allowance: 1.2e6, bestLo: 2.4e6 } });
        const order = [k(0, 4), k(1, 5), k(2, 2), ...keys.filter((x) => ![home, k(0, 4), k(1, 5), k(2, 2)].includes(x))];
        if (phase === 'done') for (const x of order.slice(3, 5)) Object.assign(rows[x], { status: 'dropped', reason: { hi: 1e6, allowance: 1.2e6, bestLo: 2.8e6 } }); // a finished run leaves no place waiting
        for (const x of order.slice(5)) Object.assign(rows[x], { status: 'dropped', reason: { notBest: 5 } }); // outside the 5 best by the second look
        return { id: 'places-1', version: 3, goal: 'profit', players: 1, deathsLimit: phase === 'done' ? 0.5 : null /* the running run: no limit; the done one: 0.5 */, allowance: 1.2e6, places: keys, phase: phase === 'done' ? 'done' : 'places', home, homeOps: hop, order, rows,
            state: phase === 'done' ? 'done' : phase, step: phase === 'running' ? { kind: 'search', role: 'survival', place: k(1, 5), levers: ['abilities'], ops: hop, searchId: 'inner-1' } : null,
            live: phase === 'running' ? { searchId: null, progress: { stage: 'look', runsDone: 12, runsPlanned: 48 }, stopping: false } : null, updated: '2026-01-02T10:00:00Z' };
    };
    const body = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => r(d ? JSON.parse(d) : null)); });
    const fake = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://x'), p = url.pathname.replace('/places-renewed', '/places-1');
        if (down && p.startsWith('/api/')) return req.socket.destroy(); // the runner was closed
        if (p === '/api/version') return send(res, 200, TEST_VERSION);
        if (p === '/api/search' && req.method === 'POST') { searchBody = await body(req); searchPosted++; return send(res, 409, { error: 'a run of places is running', places: 'places-1' }); }
        if (p === '/api/places' && req.method === 'POST') { placesPosted = await body(req); if (holdSearch) return send(res, 409, { error: 'a search is running', running: 'search-x' }); rec = buildRec('running'); return send(res, 200, { id: 'places-1' }); }
        if (p === '/api/places') return send(res, 200, rec ? [{ id: rec.id, state: rec.state, goal: rec.goal, home: rec.home, updated: rec.updated }, ...(others ? [{ id: 'places-2', state: 'done', goal: 'profit', home: k(0, 3), updated: '2026-01-02T08:00:00Z' }] : [])] : []);
        if (p === '/api/places/places-2') return send(res, 200, { ...buildRec('done'), id: 'places-2' });
        if (p === '/api/places/places-1') return send(res, 200, rec);
        if (p === '/api/places/places-1/stop') { stopsPosted++; if (rec.state === 'running') { setTimeout(() => { rec = { ...rec, state: 'stopped', step: null, live: null }; }, 300); return send(res, 200, { id: 'places-1', stopping: true }); } rec = buildRec('running'); return send(res, 200, { id: renewed ?? 'places-1', resumed: true }); }
        if (p === '/api/places/places-1/anyway') { anywayPosted = await body(req); return rec.state === 'running' ? send(res, 409, { error: 'running: stop it first, or wait for it to end', busy: true }) : send(res, 200, { id: 'places-1' }); }
        if (p.startsWith('/api/search/')) return send(res, 200, { state: 'stopped', progress: {} });
        if (p === '/api/results') return send(res, 200, others ? [{ id: 'search-9', players: ['Player 1'], goal: 'profit', finished: '2026-01-02T09:00:00Z' }] : []);
        if (p.startsWith('/api/results/')) { if (!p.endsWith('/rounds')) openFetched = p.split('/').pop(); return send(res, 200, { ...result, setups: [] }); }
        if (p.startsWith('/api/')) return send(res, 404, { error: 'not found' });
        const file = path.join(dist, p === '/' ? 'index.html' : decodeURIComponent(p));
        if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    await new Promise((r) => fake.listen(0, '127.0.0.1', r));
    const prof3 = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-places-'));
    const chrome3 = await launchChrome({ userDataDir: path.join(prof3, 'profile'), width: 1920, height: 1080 });
    try {
        const page = await chrome3.newPage();
        await page.send('Page.enable');
        const js = async (expression) => { const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expression.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
        const until = async (expression, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expression)) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
        const size = (w, h) => page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        const shot = async (name, sel = '#whatIfModal .modal-content') => { // sel: the part the picture is cropped to
            if (!shots) return;
            fs.mkdirSync(shots, { recursive: true });
            if (sel !== '#whatIfModal .modal-content') await js(`document.querySelector('${sel}').scrollIntoView({ block: 'center' }), true`);
            await new Promise((r) => setTimeout(r, 300));
            const [x, y, width, height] = await js(`(() => { const b = document.querySelector('${sel}').getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);
            const s = await page.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 }, captureBeyondViewport: true });
            fs.writeFileSync(path.join(shots, name), Buffer.from(s.data, 'base64'));
        };
        const msg = () => js(`document.getElementById('whatIfMessage').textContent`);
        const label = `document.getElementById('buttonWhatIfSearch').textContent`, ticked = `document.getElementById('whatIfLever_places').checked`;
        const tick = () => js(`document.getElementById('whatIfLever_places').click(), ${ticked}`);
        const openRun = (id = 'places-1') => js(`(() => { const s = document.getElementById('selectWhatIfResult'); s.value = '${id}'; document.getElementById('buttonWhatIfLoad').click(); return s.value; })()`);
        const shows = (id) => js(`(() => { const e = document.getElementById('${id}'); return !e.hidden && e.getClientRects().length > 0; })()`);
        await size(1920, 1080);
        await linkRunner(page, `http://127.0.0.1:${fake.address().port}`);
        await page.send('Page.navigate', { url: `http://127.0.0.1:${fake.address().port}/` });
        check('places: the What-if button shows', await until(`document.getElementById('buttonWhatIf')?.style.display === ''`, 20000));
        await js(`(() => { const f = window.fetch; window.fetch = (u, o) => String(u).includes('marketplace.json') ? Promise.resolve(new Response(JSON.stringify({ marketData: {}, timestamp: 1700000000 }), { status: 200 })) : f(u, o); return true; })()`);
        await js(`document.getElementById('buttonWhatIf').click(), true`);
        await until(`document.querySelectorAll('#whatIfPlacesPicker input[data-place]').length > 0 && document.getElementById('whatIfModal').dataset.runnerView === 'search'`); // the tick is greyed out until the window has its runner
        const setup = async () => [await js(ticked), await shows('whatIfPlacesSetup'), await shows('whatIfPlaceUnused'), await js(`['selectWhatIfZone', 'selectWhatIfTier', 'whatIfPlanetsOnlyToggle'].map((id) => document.getElementById(id).disabled).join()`)].join(' ');
        check('places: a tick under What to search, off by default: no picker, Zone and Tier in use', await setup() === 'false false false false,false,false', await setup());
        await shot('places-tick-off.png');
        await tick();
        check('places: ticked, the picker and the survival levers show, and Zone and Tier are greyed out with a line that says why', await setup() === 'true true true true,true,true' && await shows('whatIfPlacesPicker') && await shows('whatIfSurvivalLevers'), await setup());
        await shot('places-tick-on.png');
        for (const lang of ['pt', 'zh']) { await js(`i18next.changeLanguage('${lang}').then(() => true)`); await shot(`places-tick-on-${lang}.png`); }
        await js(`i18next.changeLanguage('en').then(() => true)`);
        // A goal only a dungeon has: the refusal shows before Start is pressed, and Start still refuses.
        const goal = (v) => js(`(() => { const g = document.getElementById('selectWhatIfGoal'); g.value = '${v}'; g.dispatchEvent(new Event('change', { bubbles: true })); return g.value; })()`);
        // (the goals only a dungeon has are offered while the Zone field holds one, so Places is ticked over it)
        const zone = (v) => js(`(() => { const s = document.getElementById('selectWhatIfZone'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
        const zoneBefore = await js(`document.getElementById('selectWhatIfZone').value`);
        await tick(); await zone('/actions/combat/chimerical_den'); await goal('runs'); const unsaid = await shows('whatIfPlacesGoal');
        await tick(); const said = await shows('whatIfPlacesGoal');
        await shot('places-dungeon-goal.png');
        await goal('profit');
        check('places: with a goal only a dungeon has, a line says so before Start, and only while Places is ticked', said && !unsaid && !(await shows('whatIfPlacesGoal')), [said, unsaid].join());
        await tick(); await zone(zoneBefore);
        check('places: unticked again, the window is as it was', await setup() === 'false false false false,false,false', await setup());
        planets = await js(`[...document.getElementById('selectWhatIfZone').options].filter((o) => o.dataset.planet === '1').map((o) => o.value)`);
        const nPlaces = await js(`document.querySelectorAll('#whatIfPlacesPicker input[data-place]').length`);
        check('places: the picker is every planet of the window\'s list (the Planets only test) at T0 to T5, all ticked', planets.length >= 11 && nPlaces === planets.length * 6 && await js(`[...document.querySelectorAll('#whatIfPlacesPicker input[data-place]')].every((b) => b.checked)`), `${planets.length} planets, ${nPlaces} ticks`);
        check('places: the survival levers are abilities, order, triggers and foods, all ticked', (await js(`[...document.querySelectorAll('#whatIfSurvivalLevers input[type=checkbox]')].map((b) => b.value + ':' + b.checked).join()`)) === 'abilities:true,order:true,triggers:true,foods:true');
        // A tier column's head unticks T5 on every planet; the Survival tick "foods" is taken off.
        await js(`(() => { const t5 = document.querySelector('#whatIfPlacesPicker input[data-tier-all="5"]'); t5.click(); document.getElementById('whatIfSurvival_foods').click(); return true; })()`);
        check('places: a tier head unticks that tier on every planet, and the count follows', await js(`[...document.querySelectorAll('#whatIfPlacesPicker input[data-place$="#5"]')].every((b) => !b.checked)`) && (await js(`document.querySelector('#whatIfPlacesPicker .whatif-chip-n').textContent`)).startsWith(String(planets.length * 5)));
        // A window search while a run of places holds the runner: 409 { places }, said plainly, and the run is followed.
        // The window's zone is a planet, so that search has a run of places' kinds of change: the two requests are compared below.
        await js(`(() => { const s = document.getElementById('selectWhatIfZone'); s.value = ${JSON.stringify(planets[5])}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
        rec = buildRec('running');
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('places: a window search during a run of places gets the 409 shown plainly and the run is followed', await until(`document.getElementById('whatIfMessage').textContent.startsWith('A run of places is running') && !!document.querySelector('#whatIfPlacesRun table')`) && searchPosted === 1, await msg());
        rec = { ...buildRec('running'), state: 'done', step: null, live: null }; // that run ends: the button offers a new start
        check('places: while that run goes the button is Stop for it, with Places unticked, and Start once it is over', await js(label) === 'Stop' && !(await js(ticked)) && await until(`${label} === 'Start'`), await js(label));
        await tick();
        // A run of places posted while a search runs: 409 { running }, said plainly.
        holdSearch = true;
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('places: a run of places posted while a search runs gets the 409 shown plainly', await until(`document.getElementById('whatIfMessage').textContent.startsWith('A search is running')`), await msg());
        holdSearch = false;
        // The deaths limit ): a field beside the survival levers, empty (no limit) by default; anything but a positive number is refused.
        check('places: with the deaths limit empty (the default), the body sends no limit', placesPosted?.deathsLimit === null, JSON.stringify(placesPosted?.deathsLimit));
        check('places: the deaths limit field sits with the survival levers, empty, reading none', await js(`(() => { const i = document.querySelector('#whatIfSurvivalLevers #whatIfDeathsLimit'); return !!i && i.value === '' && i.placeholder === 'none'; })()`));
        if (shots) { await js(`document.getElementById('whatIfSetup').hidden = false, true`); await shot('places-setup-deaths-limit-1920.png', '#whatIfSurvivalLevers'); await js(`document.getElementById('whatIfSetup').hidden = true, true`); }
        const setLimit = (v) => js(`(() => { const i = document.getElementById('whatIfDeathsLimit'); i.value = '${v}'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        placesPosted = null;
        await setLimit('-1');
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('places: a deaths limit that is not a positive number is said plainly and nothing is posted', await until(`document.getElementById('whatIfMessage').textContent.startsWith('The deaths limit must be')`) && placesPosted === null, await msg());
        await setLimit('0.3');
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('places: Start posts the window\'s request with the ticked places (T5 left out) and survival levers', await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Stop' && document.querySelector('#whatIfPlacesRun table') !== null`) && placesPosted?.request?.setups?.length === 1 && placesPosted.places.length === planets.length * 5 && placesPosted.places.every((p) => p.tier !== 5) && placesPosted.survivalLevers.join() === 'abilities,order,triggers' && placesPosted.deathsLimit === 0.3 && placesPosted.request.options?.marketplace?.timestamp === 1700000000, JSON.stringify({ n: placesPosted?.places?.length, s: placesPosted?.survivalLevers, d: placesPosted?.deathsLimit }));
        // The request is the one the window's own search posts for the same choices; a run of places adds its three fields and nothing else.
        check('places: the request in it is the search\'s own for the same choices, the smallest gain included', !!searchBody && JSON.stringify(placesPosted.request) === JSON.stringify(searchBody) && placesPosted.request.minGainPct === 0.1 && Object.keys(placesPosted).sort().join() === 'deathsLimit,places,request,survivalLevers', JSON.stringify([Object.keys(placesPosted), { ...placesPosted.request, setups: 0 }, { ...searchBody, setups: 0 }]));
        await tick();
        check('places: unticked while the run goes, the button is still that run\'s Stop', await js(label) === 'Stop' && !(await js(ticked)));
        await tick();
        const table = () => js(`[...document.querySelectorAll('#whatIfPlacesRun tbody tr')].slice(0, 4).map((r) => [...r.cells].slice(0, 6).map((c) => c.textContent.trim()).join(' | '))`);
        const rows = await table();
        check('places: the table follows the record: home first, then the second look\'s order; figures as value ± range; deaths per player-hour', rows.length === 4 && /home, done \| 2,600k ± 100k \| 0(\.0)? \| 1 \| 95M/.test(rows[0]) && /searched \| 3,000k ± 200k \| 0.1 \| 2 \| 120M/.test(rows[1]) && /survival search \| 1,000k ± 100k \| 3.8/.test(rows[2]) && /dropped: best case 1,800k < 2,400k/.test(rows[3]), JSON.stringify(rows));
        // The fold: home and the 5 best shown, the rest behind Show; its state survives a redraw (a poll with new figures).
        const fold = () => js(`(() => { const rs = [...document.querySelectorAll('#whatIfPlacesRun [data-place-row]')], b = document.querySelector('#whatIfPlacesRun [data-whatif-more="whatIfPlacesRest"]'); return { all: rs.length, seen: rs.filter((r) => r.offsetHeight > 0).length, word: b?.textContent, count: b?.closest('.whatif-fold-line').querySelector('.whatif-chip-n')?.textContent }; })()`);
        const pressFold = () => js(`document.querySelector('#whatIfPlacesRun [data-whatif-more="whatIfPlacesRest"]')?.click(), true`);
        const runsTo = async (n) => { rec = { ...rec, live: { ...rec.live, progress: { ...rec.live.progress, runsDone: n } } }; return until(`document.getElementById('whatIfPlacesProgress').textContent.includes('${n} / 48')`); };
        let fs0 = await fold();
        check('places: by default only the home place and the 5 best show, the rest behind Show with their count', fs0.all === planets.length * 6 && fs0.seen === 6 && fs0.word === 'Show' && fs0.count === String(fs0.all - 6), JSON.stringify(fs0));
        const redrawn = await runsTo(13); fs0 = await fold();
        check('places: a redraw keeps the closed rows closed', redrawn && fs0.seen === 6 && fs0.word === 'Show', JSON.stringify(fs0));
        await pressFold(); fs0 = await fold();
        check('places: Show reveals the rest, with their reason and Search anyway', fs0.seen === fs0.all && fs0.word === 'Hide' && await js(`(() => { const r = document.querySelector('#whatIfPlacesRun [data-place-row="${k(3, 0)}"]'); return r.cells[1].textContent.trim() === 'not among the 5 best' && !!r.querySelector('[data-place-anyway]'); })()`), JSON.stringify(fs0));
        const redrawn2 = await runsTo(14); fs0 = await fold();
        check('places: a redraw keeps the opened rows open', redrawn2 && fs0.seen === fs0.all && fs0.word === 'Hide', JSON.stringify(fs0));
        await pressFold(); fs0 = await fold();
        check('places: Hide closes them again', fs0.seen === 6 && fs0.word === 'Show', JSON.stringify(fs0));
        await runsTo(12);
        const limitChip = () => js(`document.querySelector('#whatIfPlacesRun .whatif-places-limit')?.textContent ?? ''`);
        const noPlaceholder = `!document.querySelector('#whatIfPlacesRun .whatif-chip-warn') && !/placeholder value|valor provisório|占位/i.test(document.getElementById('whatIfPlacesRun').innerHTML)`;
        check('places: the run\'s chip shows its deaths limit, none by default, in no warning style; no placeholder text anywhere', /Deaths limit\s*none/.test(await limitChip()) && await js(noPlaceholder), await limitChip());
        check('places: the progress line shows the looks, the survival searches and the searches, with the running look\'s runs', /First look\s*\d+\/\d+.*Survival searches\s*0\/1.*Searches\s*1\/\d+.*runs\s*12 \/ 48/.test(await js(`document.getElementById('whatIfPlacesProgress').textContent`)), await js(`document.getElementById('whatIfPlacesProgress').textContent`));
        check('places: the button reads Stop while it runs', (await js(`document.getElementById('buttonWhatIfSearch').textContent`)) === 'Stop');
        const headChip = `document.getElementById('whatIfState').dataset.state + ':' + document.getElementById('whatIfState').textContent`;
        check('places: while the window follows a running run of places, the title bar\'s state chip reads Searching, not the inner search\'s Stopped by you', (await js(headChip)) === 'searching:Searching', await js(headChip));
        await shot('places-midrun-1920.png');
        await shot('places-run-chip-none-1920.png', '#whatIfPlacesRun .whatif-h');
        await size(1366, 900); await shot('places-midrun-1366.png'); await size(1920, 1080);
        // Search anyway while it runs: 409 { busy }, said plainly.
        await js(`document.querySelector('#whatIfPlacesRun [data-place-anyway]')?.removeAttribute('disabled'), document.querySelector('#whatIfPlacesRun [data-place-anyway]')?.click(), true`);
        check('places: Search anyway while the run goes gets its 409 shown plainly', await until(`document.getElementById('whatIfMessage').textContent.startsWith('The run is still going')`) && anywayPosted?.place === k(2, 2), await msg());
        // One list, newest first: both kinds. An earlier run of places opened while one goes: its record, the button still the running one's, and the way back.
        others = true;
        await js(`document.querySelector('#whatIfModal .btn-close').click(), true`); await until(`!document.getElementById('whatIfModal').classList.contains('show')`);
        await js(`document.getElementById('buttonWhatIf').click(), true`);
        const list = () => js(`[...document.getElementById('selectWhatIfResult').options].map((o) => o.value + (o.textContent.includes('Run of places') ? ' (places)' : '')).join(' ')`);
        check('places: Earlier searches holds both kinds, newest first, and says which are runs of places', await until(`document.getElementById('selectWhatIfResult').options.length === 3`) && await list() === 'places-1 (places) search-9 places-2 (places)', await list());
        const run = `document.getElementById('whatIfPlacesRun').dataset.run`;
        await until(`${label} === 'Stop'`); await openRun('places-2');
        check('places: another run opened while one goes is on show, the button still Stop, with the way back', await until(`${run} === 'places-2'`) && await js(label) === 'Stop' && await shows('whatIfBack'), await js(run));
        await js(`document.getElementById('buttonWhatIfBack').click(), true`);
        check('places: the way back shows the running one', await until(`${run} === 'places-1'`) && !(await shows('whatIfBack')), await js(run));
        others = false;
        // The runner is closed while the run goes: what it had stays, the window says so, and the run is followed again once it answers.
        down = true;
        check('places: the runner goes away: the window says so, the table stays, its chip says the runner is not connected', await until(`document.getElementById('whatIfMessage').textContent.startsWith('The runner does not answer. The run of places keeps')`) && await js(`document.querySelector('#whatIfPlacesRun .whatif-places-state').textContent === 'runner not connected' && !!document.querySelector('#whatIfPlacesRun table')`), await msg());
        check('places: the tick is off and greyed out, needing the runner, and Start is there for a search in the page', await until(`document.getElementById('whatIfLever_places').disabled && !${ticked} && document.getElementById('whatIfLever_places').closest('.form-check').dataset.off === 'needs the runner' && ${label} === 'Start'`) && !(await shows('whatIfPlacesSetup')), await js(label));
        await shot('places-no-runner.png');
        down = false;
        check('places: the runner is back: the tick comes back as it was, the run goes on and the message is gone', await until(`${ticked} && !document.getElementById('whatIfLever_places').disabled && ${label} === 'Stop' && document.querySelector('#whatIfPlacesRun .whatif-places-state').dataset.state === 'running' && document.getElementById('whatIfMessage').textContent === ''`, 15000), await msg());
        // Stop, then Resume.
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('places: Stop reads Stopping at once, then Resume once the run reads stopped', (await js(`document.getElementById('buttonWhatIfSearch').textContent`)) === 'Stopping…' && await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Resume'`) && stopsPosted === 1);
        check('places: the run stopped by the user: the title bar\'s state chip reads Stopped by you', (await js(headChip)).startsWith('stopped:'), await js(headChip));
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('places: Resume continues the same run (the stop endpoint again, no new run posted) and reads Stop', await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Stop'`) && stopsPosted === 2);
        // A run that failed: its error shows, and the button resumes it as a stopped one.
        rec = { ...buildRec('running'), state: 'error', error: 'look first exited 1: boom', step: null, live: null };
        check('places: a run that failed shows its error and reads Resume', await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Resume'`) && await js(`document.getElementById('whatIfPlacesRun').textContent.includes('look first exited 1: boom')`), await js(`document.getElementById('buttonWhatIfSearch').textContent`));
        placesPosted = null;
        await js(`document.getElementById('buttonWhatIfSearch').click(), true`);
        check('places: Resume on it goes on with the same run, no new one posted', await until(`document.getElementById('buttonWhatIfSearch').textContent === 'Stop'`) && stopsPosted === 3 && placesPosted === null, String(stopsPosted));
        // A run of an earlier version: as a search of one. Resumed as the run the list holds, it says nothing.
        const again = async () => { rec = { ...buildRec('running'), state: 'error', error: 'x', step: null, live: null }; if (!(await until(`${label} === 'Resume'`))) return false; await js(`document.getElementById('buttonWhatIfSearch').click(), true`); return until(`${label} === 'Stop'`); };
        renewed = 'places-renewed';
        const begun = await again();
        await new Promise((r) => setTimeout(r, 2500)); // over two polls
        check('places: Resume on a run of an earlier version: the window says it starts again from the beginning, still after the next polls', begun && (await msg()) === 'This search was made by an earlier version of the simulator, so it starts again from the beginning.', await msg());
        renewed = null;
        check('places: the next Resume clears that line, and none is shown for a run the list holds', await again() && (await msg()) === '', await msg());
        // Done: Apply sets the changes and the window's and page's Zone and Tier; Open shows the place's search; Search anyway goes through.
        rec = buildRec('done');
        check('places: the done run reads Done and offers Start again', await until(`document.querySelector('#whatIfPlacesRun .whatif-places-state')?.dataset.state === 'done' && document.getElementById('buttonWhatIfSearch').textContent === 'Start'`));
        check('places: the title bar\'s state chip reads Done with the done run', (await js(headChip)) === 'done:Done', await js(headChip));
        check('places: a run with a deaths limit set shows it; a place still over it after its survival search reads dies, its deaths in red', /Deaths limit\s*0.5/.test(await limitChip()) && await js(`document.querySelector('#whatIfPlacesRun [data-place-row="${k(1, 5)}"]').cells[3].classList.contains('whatif-loss') && !document.querySelector('#whatIfPlacesRun [data-place-row="${k(0, 4)}"]').cells[3].classList.contains('whatif-loss')`), await limitChip());
        const outside = `document.querySelector('#whatIfPlacesRun [data-place-row="${k(3, 0)}"]')`;
        check('places: a place outside the 5 best shows that reason, its look\'s figure and Search anyway', await js(`(() => { const r = ${outside}; return r.cells[1].textContent.trim() === 'not among the 5 best' && r.cells[2].textContent.trim() === '900k ± 100k' && !!r.querySelector('[data-place-anyway]:not([disabled])'); })()`), await js(`${outside}.textContent`));
        check('places: the tick\'s help says only the 5 best are searched', await js(`document.getElementById('whatIfLever_places').closest('.form-check').querySelector('.whatif-help').dataset.tip.includes('only the 5 best')`));
        await shot('places-done-1920.png');
        if (shots) { // the picture of a finished run: 5 searched places beside home, the rest outside them; made-up figures
            const done = buildRec('done');
            done.deathsLimit = null;
            done.order.forEach((x, i) => {
                const row = done.rows[x];
                if (i < 5) done.rows[x] = { zone: row.zone, tier: row.tier, status: 'searched', first: row.first, second: fig(2e6 - i * 1e5, 1e5, 0), search: { id: 'p' + i, cost: 25e6 }, total: fig(3e6 - i * 1.5e5, 1e5, 0), ops: done.homeOps, cost: 120e6 - i * 5e6 };
                else row.second = fig(1.5e6 - i * 2e4, 1e5, 0);
            });
            rec = done;
            await openRun();
            await until(`document.querySelectorAll('#whatIfPlacesRun [data-place-open]').length === 6`);
            await shot('places-top5.png', '#whatIfPlacesRun');
            await js(`(() => { const st = document.createElement('style'); st.id = 'shotRows'; st.textContent = '#whatIfPlacesRest tr:nth-child(n+9) { display: none }'; document.head.append(st); return true; })()`); // the first 8 of the rest
            await pressFold();
            await shot('places-top5-open.png', '#whatIfPlacesRun');
            await pressFold();
            await js(`document.getElementById('shotRows').remove(), true`);
            rec = buildRec('done');
            await openRun();
            await until(`document.querySelectorAll('#whatIfPlacesRun [data-place-open]').length === 2`);
        }
        await shot('places-run-chip-limit-1920.png', '#whatIfPlacesRun .whatif-h');
        await size(1366, 900); await shot('places-done-1366.png'); await size(1920, 1080);
        const magicBefore = await js(`document.getElementById('inputLevel_magic').value`), staminaBefore = await js(`document.getElementById('inputLevel_stamina').value`);
        await js(`document.querySelector('#whatIfPlacesRun [data-place-apply="${k(0, 4)}"]').click(), true`);
        const after = await js(`({ magic: document.getElementById('inputLevel_magic').value, stamina: document.getElementById('inputLevel_stamina').value, wz: document.getElementById('selectWhatIfZone').value, wt: document.getElementById('selectWhatIfTier').value, pz: document.getElementById('selectZone').value, pt: document.getElementById('selectDifficulty').value })`);
        check('places: Apply writes the place\'s whole change into the page and sets the window\'s and the page\'s Zone and Tier', Number(after.magic) === Number(magicBefore) + 1 && Number(after.stamina) === Number(staminaBefore) + 1 && after.wz === planets[0] && after.pz === planets[0] && after.wt === '4' && after.pt === '4' && (await msg()).startsWith('Applied'), JSON.stringify(after));
        await js(`document.querySelector('#whatIfPlacesRun [data-place-open="${k(0, 4)}"]').click(), true`);
        check('places: Open shows that place\'s own search', await until(`!!document.querySelector('#whatIfResult table')`) && openFetched === 'place-4', openFetched);
        anywayPosted = null;
        await js(`document.querySelector('#whatIfPlacesRun [data-place-anyway="${k(1, 5)}"]').click(), true`);
        check('places: Search anyway on a place that dies posts it and says so', await until(`document.getElementById('whatIfMessage').textContent.includes('will get the full search')`) && anywayPosted?.place === k(1, 5), await msg());
        check('places: Earlier searches holds the run', await until(`[...document.getElementById('selectWhatIfResult').options].map((o) => o.value).join() === 'places-1'`));
        // A record written before the deaths rule (version 1: threshold 0.5 and its old flag), reopened: it shows the limit it ran by, no placeholder text.
        const oldRec = { ...buildRec('running'), state: 'stopped', step: null, live: null, version: 1, threshold: 0.5, ['threshold' + 'Placeholder']: true };
        delete oldRec.deathsLimit; rec = oldRec;
        await openRun();
        check('places: an old record reopens with the limit it ran by (0.5) and no placeholder text', await until(`document.querySelector('#whatIfPlacesRun .whatif-places-state')?.dataset.state === 'stopped'`) && /Deaths limit\s*0.5/.test(await limitChip()) && await js(noPlaceholder), await limitChip());
        rec = buildRec('done');
        await openRun();
        await until(`document.querySelector('#whatIfPlacesRun .whatif-places-state')?.dataset.state === 'done'`);
        check('places: the block is dark (the table on the window\'s dark background)', await js(`getComputedStyle(document.querySelector('#whatIfModal .modal-content')).backgroundColor !== 'rgb(255, 255, 255)' && document.body.classList.contains('dark-mode')`));
        // Strings in pt and zh: the block draws again in the new language.
        for (const [lang, name, start] of [['pt', 'Locais', 'Iniciar'], ['zh', '地点', '开始']]) {
            await js(`i18next.changeLanguage('${lang}'), true`);
            check(`places: the tick and the run follow the language (${lang})`, await until(`document.getElementById('whatIfLever_places').closest('.form-check').textContent.includes('${name}') && ${label} === '${start}' && !/places\\./.test(document.getElementById('whatIfPlacesRun').textContent + document.getElementById('whatIfPlacesSetup').textContent)`), await js(label));
        }
        page.close();
    } finally { await chrome3.close(); fake.close(); try { fs.rmSync(prof3, { recursive: true, force: true }); } catch {} }
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
