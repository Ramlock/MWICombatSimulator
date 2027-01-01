// Test: a later change to an equipment slot already changed replaces the earlier one, priced as one purchase (tools/whatif/prices.mjs slotPrice, ownedInstead,
// bookPurchases; tools/whatif/budgets.mjs spendOf). (1) The pure functions on a made-up price list. (2) The whole search (core.mjs main) on the synthetic pool, a
// party of one: a level bought over a level bought, and a cheaper item bought over a dearer pick. (3) The same on ability books (levers/houses.mjs booksChange):
// a book over a book, a learned ability over a book, two level steps on one ability. Generic players and prices.
// Usage: node tools/test/run-tests.mjs whatif-one-purchase.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { makePricer, slotPrice, ownedInstead, bookPurchases } = await imp('tools/whatif/prices.mjs');
const { spendOf, affordable, pay } = await imp('tools/whatif/budgets.mjs');
const { budgetGroups } = await imp('tools/whatif/rounds.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;

// ---- (1) The pure functions ----
// The worn boots +0 sell for 96 after tax; the new boots sell at +0 for 200 (bid 150), +3 for 230, +5 for 500; the plain ones for 40; the lone ones have no seller.
const at = (item, level) => ({ item, level });
const pricer = makePricer({ worn: { 0: { a: 120, b: 100 } }, next: { 0: { a: 200, b: 150 }, 3: { a: 230, b: 0 }, 5: { a: 500, b: 0 } }, plain: { 0: { a: 40, b: 30 } }, lone: { 0: { a: 0, b: 10 } } });
const owned = at('worn', 0), first = slotPrice(pricer, null, owned, at('next', 0));
check('the first change of a slot: buy the new item, sell the owned one, as before', near(first.cost, 200 - 96) && first.path === 'buy, sell old' && first.known && !('insteadOf' in first) && !('spend' in first));
const second = slotPrice(pricer, first.purchase, at('next', 0), at('next', 3));
check('a later level: the difference of the two prices, no resale loss', near(second.cost, 30), `cost ${second.cost}`);
check('a later level: the slot is one purchase, from the owned item to the last one', near(second.purchase.cost, 230 - 96) && second.purchase.from.item === 'worn' && second.purchase.to.level === 3);
check('a later level: names the pick it replaces, with its cost', second.insteadOf.length === 1 && second.insteadOf[0].item === 'next' && second.insteadOf[0].level === 0 && near(second.insteadOf[0].cost, 104));
const third = slotPrice(pricer, second.purchase, at('next', 3), at('next', 5));
check('three times on one slot: the three costs add up to the one purchase', near(first.cost + second.cost + third.cost, 500 - 96) && near(third.purchase.cost, 500 - 96));
const cheaper = slotPrice(pricer, second.purchase, at('next', 3), at('plain', 0));
check('a cheaper item: the cost is below 0, the spending gives back only what was to be spent', near(cheaper.cost, 40 - 230) && near(cheaper.spend, -(230 - 96)) && near(cheaper.purchase.cost, 40 - 96));
const upAgain = slotPrice(pricer, cheaper.purchase, at('plain', 0), at('next', 3));
check('and dearer again: the spending is that of the last purchase, not of the way there', near(upAgain.spend, 230 - 96) && near(upAgain.cost, 190));
const back = slotPrice(pricer, first.purchase, at('next', 0), owned);
check('back to the owned item: nothing is bought or sold', near(back.cost, -104) && near(back.purchase.cost, 0) && back.path === 'owned');
const none = slotPrice(pricer, first.purchase, at('next', 0), at('lone', 0));
check('no seller: the price stays unknown', none.known === false && none.cost === Infinity);
const empty = slotPrice(pricer, null, null, at('next', 0)), emptyUp = slotPrice(pricer, empty.purchase, at('next', 0), at('next', 3));
check('an empty slot: nothing to sell, then the difference', empty.cost === 200 && empty.path === 'buy' && emptyUp.cost === 30);

const taken = (p, slot, cost, kind = 'equip', groups = [`${p}:${slot}`]) => ({ player: p, slot, kind, groups, cost });
let kept = bookPurchases({}, taken('A', 'feet', first));
check('the purchases are per player and slot: another player and another slot are untouched', kept['A:feet'].cost === first.cost && !kept['B:feet'] && !kept['A:legs']);
check('a change with no purchase (a room, a book) keeps them as they are', JSON.stringify(bookPurchases(kept, taken('A', undefined, { cost: 5 }, 'house', ['A:house:gym']))) === JSON.stringify(kept));
kept = { 'A:main_hand': { from: owned, to: at('next', 0), cost: 104 }, 'A:off_hand': { from: null, to: at('next', 5), cost: 500 }, 'A:feet': { from: owned, to: at('plain', 0), cost: -56 } };
const two = ['A:main_hand', 'A:off_hand', 'A:two_hand'], own = ownedInstead(kept, two);
check('an owned two-hand weapon over two bought hands: both purchases are dropped', near(own.cost, -604) && near(own.spend, -604) && own.insteadOf.length === 2);
check('an owned item over a purchase that freed Coin, or over none, costs nothing', ownedInstead(kept, ['A:feet']).cost === 0 && Object.keys(ownedInstead(kept, ['A:ring'])).length === 0);
check('the slots of a taken owned item hold no purchase', Object.keys(bookPurchases(kept, taken('A', 'main_hand', { cost: 0 }, 'owned', two))).join() === 'A:feet');

{
    const c = (cost) => ({ player: 'A', cost }), budgets = { A: 140 };
    let spent = pay({ A: 0 }, c(first));
    check('budget: the later level fits what is left (36), where the full price less the resale (86) did not', near(spent.A, 104) && affordable(c(second), budgets, spent) && !affordable(c({ cost: 230 - 144 }), budgets, spent));
    spent = pay(spent, c(second));
    check('budget: after both, the player has spent the one purchase', near(spent.A, 230 - 96));
    check('budget: a cheaper item gives its Coin back; a plain sale still refunds nothing', near(pay(spent, c(cheaper)).A, 0) && pay({ A: 50 }, c({ cost: -20 })).A === 50 && spendOf(c({ cost: -20 })) === 0);
    const m = (id, cost) => ({ id, player: 'A', cost });
    check('budget: a set accepted together counts a replacement at what it adds', budgetGroups([m('a', second), m('b', { cost: 6 })], { left: () => 36, gainOf: () => 1 }).length === 0);
}

// ---- (2) The search ----
await imp('tools/whatif/engine.mjs'); // registers the loader hooks
const { runSynthetic, loadScenario } = await imp('tools/whatif/synthetic.mjs');
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const alice = scenario.players.find((p) => p.name === 'Alice');
const M = (over) => ({ ...scenario.market, marketData: { ...scenario.market.marketData, ...over } });
const one = (effects, market, budget = 1e9) => ({ ...scenario, players: [alice], budgets: { Alice: budget }, market, effects, model: { ...scenario.model, lootPerDay: 1_000_000, lootSd50: 3000, supplies: { Alice: 100_000 }, suppliesSd50: 500, need: { Alice: scenario.model.need.Alice } } });
const tax = 0.96, sellOwned = 1_000_000 * tax;
const flags = { levers: 'equip', 'max-up': 1, 'max-steps': 2 };
{
    // Body +4 to +5 (1.66M) gains, then +5 to +6 (1.96M) gains: +5 has no buyer, so the old price charged the second one 1.96M in full.
    const s = one([{ match: { op: 'enhance', player: 'Alice', slot: 'body', delta: 1 }, loot: 60_000 }, { match: { op: 'enhance', player: 'Alice', slot: 'body', delta: 2 }, loot: 120_000 }], M({})); // +5 then +6 is the +2 it amounts to
    const { result, markdown } = await runSynthetic(s, { ...flags, slots: 'body' });
    const [a, b] = result.searchSteps ?? []; // the steps as taken; the result shows them as one row (whatif-one-row-per-slot.mjs)
    check('search: two steps on the body, one row', result.searchSteps?.length === 2 && result.steps.length === 1 && /\+4 -> \+5/.test(a.desc) && /\+5 -> \+6/.test(b.desc), result.steps.map((x) => x.desc).join(' | '));
    check('search: the first is bought and the owned one sold; the second costs the difference', near(a.cost, 1_660_000 - sellOwned) && !a.insteadOf && near(b.cost, 300_000), `${a?.cost} ${b?.cost}`);
    check('search: its payback is on that cost', b?.fresh && near(b.payback, 300_000 / b.gain) && b.insteadOf[0].level === 5 && b.purchase.to.level === 6);
    check('search: the spending, the running cost and the total are the one purchase', near(b.runningSpend.Alice, 1_960_000 - sellOwned) && near(b.runningCost, 1_960_000 - sellOwned) && near(result.confirmation.cost, 1_960_000 - sellOwned));
    check('report: the one row goes from the owned item to the last', /crimson_plate_body \+4 -> \+6 \(one purchase: steps 1, 2 of the search\)/.test(markdown));
    // A budget of one purchase of +6: the second step fits only when it is charged the difference.
    const tight = await runSynthetic(one(s.effects, s.market, 1_000_000), { ...flags, slots: 'body' });
    check('search: a budget of exactly the one purchase takes both steps', tight.result.searchSteps?.length === 2 && near(tight.result.confirmation.cost, 1_000_000));
}
{
    // Legs +4 to +5 (1.26M) gains; then the body; then another item for the legs for 0.9M, worth something only with the body: a cheaper item over a dearer pick.
    const body = { op: 'enhance', player: 'Alice', slot: 'body', delta: 1 }, rainbow = { op: 'equip', player: 'Alice', slot: 'legs', item: '/items/rainbow_plate_legs' };
    const s = one([{ match: { op: 'enhance', player: 'Alice', slot: 'legs', delta: 1 }, loot: 60_000 }, { match: rainbow, loot: 90_000, when: body }, { match: rainbow, loot: -20_000 }, { match: body, loot: 40_000 }],
        M({ '/items/rainbow_plate_legs': { 5: { a: 900_000, b: 0 } }, '/items/burble_plate_legs': {}, '/items/crimson_plate_legs': { 4: { a: 0, b: 1_000_000 }, 5: { a: 1_260_000, b: 0 } } }));
    const { result } = await runSynthetic(s, { ...flags, slots: 'legs,body', swaps: true, 'max-steps': 3 });
    const [a, b, c] = result.searchSteps ?? [], bodyCost = 1_660_000 - sellOwned;
    check('search: a cheaper item over a dearer pick is still offered and taken', result.searchSteps?.length === 3 && /body/.test(b.desc) && /rainbow_plate_legs/.test(c.desc), result.steps.map((x) => x.desc).join(' | '));
    check('search: it costs less than nothing, and only the body is spent in the end', near(a?.cost, 300_000) && near(c?.cost, 900_000 - 1_260_000) && near(c?.runningSpend.Alice, bodyCost) && near(result.confirmation?.cost, bodyCost), `${a?.cost} ${c?.cost} ${c?.runningSpend?.Alice}`);
    check('search: the legs are one row, from the owned ones to the cheaper item', result.steps.length === 2 && /legs crimson_plate_legs \+4 -> rainbow_plate_legs \+5$/.test(result.steps[0].desc) && near(result.steps[0].cost, 900_000 - sellOwned), result.steps.map((x) => `${x.desc} ${x.cost}`).join(' | '));
}
// ---- (3) Ability books ----
// Alice holds scratch 10 (XP 800; level 11 at 964, 13 at 1377; a scratch book gives 50 XP and costs 10k) and has learned crippling slash. A cleave book costs
// 100k, a maim book 600k. The race offers no ability books (the books stage alone judges them, tools/whatif/books.mjs), so a book over a book and two level
// steps on one ability are checked on the price itself; a learned ability over bought books is checked in the whole search.
{
    const { ownedAbilities, booksChange } = await imp('tools/whatif/levers/houses.mjs');
    const A = (n, level) => ({ abilityHrid: `/abilities/${n}`, level }), learned = [{ abilityHrid: '/abilities/scratch', level: 10, experience: 800 }, { abilityHrid: '/abilities/crippling_slash', level: 5, experience: 210 }];
    const held = [null, A('scratch', 10), null, null, null], owned = ownedAbilities({ abilities: held }, learned), buy = (h) => ({ '/items/cleave': 100_000, '/items/maim': 600_000, '/items/scratch': 10_000 })[h] ?? Infinity;
    const price = (before, after) => booksChange([null, before], [null, after], owned, buy);
    const cleave = price(A('scratch', 10), A('cleave', 1)), maim = price(A('cleave', 1), A('maim', 1));
    check('books: a book over a bought book: the maim book alone is paid', near(cleave.cost, 100_000) && !cleave.insteadOf && near(maim.cost, 500_000) && near(maim.spend, 500_000));
    check('books: the change names the book no longer bought', maim.insteadOf?.length === 1 && maim.insteadOf[0].item === '/items/cleave' && maim.insteadOf[0].books === 1);
    const up = price(A('scratch', 10), A('scratch', 11)), more = price(A('scratch', 11), A('scratch', 13));
    check('books: two level steps on one ability buy the books of one purchase, 12 (4, then 8 more), and the cost is exact', near(up.cost, 40_000) && near(more.cost, 80_000) && !more.costBound, `${up.cost} ${more.cost}`);

    // The books stage buys scratch levels first (the shortest payback). A free change ranks first, so the learned ability must be worth something only later:
    // it is a loss until the body is +5, then better than anything else. Scratch gains nothing past level 23 (kneeDelta), so its books fit the budget: with no such
    // stop the stage recommends level 56, whose books cost more than the whole budget.
    const body = { op: 'enhance', player: 'Alice', slot: 'body', delta: 1 }, slash = { op: 'ability', player: 'Alice', index: 1, ability: '/abilities/crippling_slash' };
    const base = one([{ match: { op: 'abilityLevel', player: 'Alice', index: 1 }, lootPerLevel: 9000, kneeDelta: 13 }, { match: slash, loot: 100_000, when: body }, { match: slash, loot: -20_000 }, { match: body, loot: 60_000 }], M({ '/items/scratch': { 0: { a: 10_000, b: 0 } } }));
    // The budget holds the scratch books and the body (1.62M), never the body's next level (0.3M more), so the last step is the swap alone.
    const s = { ...base, budgets: { Alice: 1_700_000 }, players: [{ ...alice, abilities: held }], exports: { Alice: { learnedAbilities: learned } }, model: { ...base.model, abilityUses: { Alice: { '/abilities/scratch': 400 } } } };
    const { result, markdown } = await runSynthetic(s, { ...flags, levers: 'equip,abilities,abilitylevels', slots: 'body', 'max-steps': 3 });
    const [a, b, c] = result.steps, say = result.steps.map((x) => `${x.desc} (${x.cost})`).join(' | ');
    check('books: scratch levels, then the body, then a learned ability in the slot of scratch', result.steps.length === 3 && a.book && a.cost > 0 && /\+4 -> \+5$/.test(b.desc) && /-> crippling_slash 5$/.test(c.desc), say);
    check('books: then the scratch books are no longer paid for', near(c?.cost, -a?.cost) && near(a?.cost, 10_000 * c?.insteadOf?.[0].books) && c?.insteadOf?.[0].item === '/items/scratch', `${say} ${JSON.stringify(c?.insteadOf)}`);
    check('books: the player has spent the body alone, step by step and in the end', near(c?.runningSpend.Alice, 1_660_000 - sellOwned) && near(result.confirmation?.cost, 1_660_000 - sellOwned), `${c?.runningSpend.Alice} ${result.confirmation?.cost}`);
    // The budget against the books (issue #5053): scratch with no stop is worth level 56 (33.87M). bodyLoot: what the body is worth a day.
    const pool = (budget, bodyLoot, levers) => runSynthetic({ ...s, budgets: { Alice: budget }, effects: one([{ match: { op: 'abilityLevel', player: 'Alice', index: 1 }, lootPerLevel: 9000 }, { match: body, loot: bodyLoot }], base.market).effects }, { ...flags, levers, slots: 'body', 'max-steps': 3 });
    const costTo = (level) => price(A('scratch', 10), A('scratch', level)).cost, upTo = (coin) => { let l = 10; while (costTo(l + 1) <= coin) l++; return l; };
    const free = (await pool(0, 60_000, 'abilitylevels')).result.books[0], held10 = await pool(1_700_000, 60_000, 'abilitylevels'), h = held10.result.books[0], hs = held10.result.steps[0];
    check('budget: with no limit the books go as far as their gain says, far over 1.7M', free.to === 56 && free.step === 1 && free.cost > 30e6 && !free.byBudget, JSON.stringify(free));
    check('budget: on 1.7M the books are bought up to the highest level it pays for', h.step === 1 && h.to === upTo(1_700_000) && near(h.cost, costTo(h.to)) && h.byBudget === 56 && near(hs.cost, h.cost) && hs.ops[0].delta === h.to - 10 && h.desc.endsWith(` -> ${h.to}`), JSON.stringify(h));
    check('budget: its gain and payback are those of the levels bought, and the report says what held them', Math.abs(h.gain - 9000 * (h.to - 10)) < 5 * h.gainSe + 1 && h.payback < free.payback && hs.payback === h.payback && held10.markdown.includes(`held to ${h.to} by the budget (the gain alone: 56)`), JSON.stringify([h.gain, h.gainSe, h.payback, free.payback]));
    const none = (await pool(30_000, 60_000, 'abilitylevels')).result;
    check('budget: not one level fits: nothing is bought, the row stays at its full level and says over budget', !none.steps.length && none.books[0].to === 56 && !none.books[0].byBudget && none.books[0].notTaken === 'overBudget', JSON.stringify(none.books[0]));
    const after = (await pool(1_700_000, 3_000_000, 'equip,abilitylevels')).result, first = after.steps[0], second = after.steps.find((x) => x.book), left = 1_700_000 - (first?.runningSpend.Alice ?? 0);
    check('budget: an earlier step spent a part of it: the books go as far as the rest pays for', first && !first.book && second && left < 1_700_000 && second.book.to === upTo(left) && second.book.byBudget === 56 && second.runningSpend.Alice <= 1_700_000, JSON.stringify(after.steps.map((x) => [x.desc, x.cost, x.runningSpend])));
    check('books: the report names the books no longer bought', /instead of \d+ x scratch, no longer bought/.test(markdown));
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
