// Test: the charms stage of the what-if search (tools/whatif/charms.mjs) and its place in the search (core.mjs, on the synthetic pool).
// Made-up players, prices and gains, so the right answer is known. The expected sums are added up here day by day, without payback.mjs.
// Usage: node tools/test/run-tests.mjs whatif-charms.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { xpPerBase, runParty } from '../whatif/engine.mjs';
import { loadScenario, runSynthetic } from '../whatif/synthetic.mjs';
const { charmsForPlayer, skillXpNow, charmCands, chooseCharm, ratesUnder, confirmCharm } = await import('../whatif/charms.mjs');
const { applyOps } = await import('../../src/whatif/applyOps.mjs');
const { gameMap } = await import('../whatif/gameData.mjs');
const { makePricer, TRAINEE_CHARM_COIN } = await import('../whatif/prices.mjs');
const { XP } = await import('../whatif/charm-lib.mjs');

const here = path.dirname(fileURLToPath(import.meta.url)), items = gameMap('itemDetailMap');
let fails = 0;
const check = (ok, what, more = '') => { if (!ok) { fails++; console.log('FAIL', what, more); } else console.log('ok  ', what); };
const near = (a, b, eps) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

// ---- The one rule of which charm is recommended ----
{
    const a = { sum: 100, cost: 40 }, b = { sum: 130, cost: 60 }, c = { sum: 150, cost: 95 }, d = { sum: 10, cost: 20 }, free = { sum: -1, cost: 0 }, cheaper = { sum: -5, cost: -50 };
    check(chooseCharm([a, b, c, d]) === b, 'choice: the highest sum less cost (a dearer charm only when its extra cost alone is covered)');
    check(chooseCharm([d]) === null && chooseCharm([]) === null, 'choice: a charm that does not cover its price by the limit is no choice');
    check(chooseCharm([free, cheaper]) === null && chooseCharm([{ sum: 1, cost: 0 }]).sum === 1, 'choice: a charm that costs nothing, or frees Coin, only when its own sum is above 0');
}

// ---- XP under another charm: the engine's rule against real runs ----
const scenario = loadScenario(path.join(here, 'synthetic', 'scenario.json'));
const withCharm = (setup, charm) => ({ ...structuredClone(setup), player: { ...structuredClone(setup.player), equipment: [...setup.player.equipment.filter((e) => e.itemLocationHrid !== '/item_locations/charm'), ...(charm ? [{ itemLocationHrid: '/item_locations/charm', itemHrid: `/items/${charm[0]}`, enhancementLevel: charm[1] }] : [])] } });
{
    const s = scenario.players.map((p, i) => withCharm(p, [['advanced_stamina_charm', 3], ['trainee_melee_charm', 0], null][i]));
    const run = async (setups) => (await runParty({ setups, seed: 7, streams: true, checkpoints: [5], zone: '/actions/combat/smelly_planet', tier: 0, comdrop: 20, comexp: 20 })).checkpoints[0];
    const base = await run(s);
    let worst = 0, n = 0, profit = 0;
    for (const p of s) for (const c of [['advanced_attack_charm', 10], ['basic_melee_charm', 0]]) {
        const s2 = s.map((x) => (x === p ? withCharm(x, c) : x)), got = await run(s2), real = got.players[p.name].expPerHourBySkill, calc = ratesUnder(base.players[p.name].expPerHourBySkill, xpPerBase(p), xpPerBase(s2[s.indexOf(p)]));
        for (const k of Object.keys(real)) { n++; worst = Math.max(worst, Math.abs((calc[k] ?? 0) - real[k]) / Math.max(1, real[k])); }
        profit = Math.max(profit, Math.abs(got.party.profitAfterTaxPerDay - base.party.profitAfterTaxPerDay));
    }
    check(n >= 30 && worst < 1e-9, `XP under another charm: computed from one run, the same as a run of its own (${n} figures)`, String(worst));
    check(profit === 0, 'a charm changes no Coin: the same profit on the same seed', String(profit));
}

// ---- The stage, on a player whose right answer is known ----
const setup = withCharm(scenario.players[0], ['advanced_stamina_charm', 0]), name = setup.name, skills = ['attack', 'defense', 'intelligence', 'melee', 'stamina'];
const per = (c) => xpPerBase(c ? applyOps([setup], [{ op: 'equip', player: name, slot: 'charm', item: c.item, level: c.level }])[0] : setup);
const priceOf = { advanced: 20e6, basic: 3e6, trainee: 0.5e6 };
const price = (item, level) => ({ cost: priceOf[item.split('/')[2].split('_')[0]] * (1 + level / 5), known: true, path: 'buy, sell old' });
const cands = charmCands({ setup, skills, items, per, levelsOf: () => [0, 5, 10], price });
check(new Set(cands.map((c) => c.skill)).size === 5 && !cands.some((c) => c.item === '/items/advanced_stamina_charm' && c.level === 0) && cands.some((c) => c.item === '/items/advanced_stamina_charm' && c.level === 5), 'candidates: every skill of the style, the worn charm only at its higher levels', JSON.stringify(cands.map((c) => c.item + c.level)));
check(!cands.some((c) => /expert|master/.test(c.item) || /magic|ranged/.test(c.item)), 'candidates: none the player cannot wear, none of another style');
check(!charmCands({ setup, skills, items, per, levelsOf: () => [0, 5], price: () => ({ cost: 5, known: true, path: 'buy' }) }).some((c) => c.level === 0), 'candidates: of two at one price only the better one');
{
    const own = charmCands({ setup, skills, items, per, levelsOf: () => [], price, owned: [{ itemHrid: '/items/basic_melee_charm', enhancementLevel: 4 }, { itemHrid: '/items/expert_melee_charm' }] });
    check(own.length === 1 && own[0].cost === 0 && own[0].owned && own[0].level === 4, 'candidates: an owned charm costs nothing; one the player cannot wear is left out');
}
// ---- The shop's Trainee charms: never on the market, 250,000 Coin at +0 ----
{
    const T = '/items/trainee_melee_charm', worn = { '/items/advanced_stamina_charm': { 0: { a: 20e6, b: 10e6 } }, '/items/basic_melee_charm': { 0: { a: 3e6, b: 2e6 } } }, none = makePricer(worn);
    const a = none.buy(T, 0), b = none.swap('/items/advanced_stamina_charm', 0, T, 0), c = none.swap(null, 0, T, 0);
    check(TRAINEE_CHARM_COIN === 250000 && a.cost === 250000 && a.path === 'shop' && b.known && b.cost === 250000 - 9.6e6 && b.path === 'shop, sell old' && c.path === 'shop' && JSON.stringify(none.listedLevels(T)) === '[0]', 'shop: a Trainee charm has the shop\'s price, and its path says so', JSON.stringify([a, b, c]));
    check(!Number.isFinite(none.buy(T, 1).cost) && !Number.isFinite(none.buy('/items/advanced_melee_charm', 0).cost) && !none.listedLevels('/items/advanced_melee_charm').length, 'shop: only +0, and no other charm');
    check(makePricer({ [T]: { 0: { a: 90000, b: 1 } } }).buy(T, 0).cost === 90000 && makePricer({ [T]: { 0: { a: 400000, b: 1 } } }).buy(T, 0).cost === 250000, 'shop: the lower of the shop and the market');
    const got = charmCands({ setup, skills, items, per, levelsOf: none.listedLevels, price: (item, level) => none.swap('/items/advanced_stamina_charm', 0, item, level) });
    check(skills.every((s) => got.some((x) => x.item === `/items/trainee_${s}_charm` && x.level === 0 && x.path === 'shop, sell old')) && got.some((x) => x.item === '/items/basic_melee_charm'), 'candidates: the Trainee charm of every skill is there, beside the dearer ones', JSON.stringify(got.map((x) => x.item)));
}
const START_XPH = 20000 * 3, total = Object.values(per(null)).reduce((a, x) => a + x, 0), ratesNow = Object.fromEntries(Object.entries(per(null)).map(([s, x]) => [s, x / total * START_XPH]));
const gauss = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453, y = Math.sin(i * 269.5 + salt * 183.3) * 24634.6345; return Math.sqrt(-2 * Math.log(Math.max(1e-9, x - Math.floor(x)))) * Math.cos(2 * Math.PI * (y - Math.floor(y))); };
// worth: { <skill>: Coin a day per level }; knee: { <skill>: levels above the start past which a level is worth nothing }.
const fake = ({ worth, knee = {}, noise = 20000, seen = [] /* (a run's noise: the mean of its stretches of 75 h, so a longer run holds the shorter one) */ }) => async (ops, k, h) => {
    seen.push({ ops, k, h });
    const o = ops[0], salt = ops.reduce((a, x) => a + x.delta + skills.indexOf(x.skill) * 211, 0);
    return { xp: ratesNow, samples: Object.fromEntries(Array.from({ length: k }, (_, i) => [i + 1, o ? ops.reduce((a, x) => a + (worth[x.skill] ?? 0) * Math.min(x.delta, knee[x.skill] ?? Infinity), 0) + noise * 2 * Array.from({ length: h / 75 }, (_, part) => gauss(i + 1, salt + part * 1009)).reduce((a, x) => a + x, 0) / (h / 75) : 0])) };
};
const levelAt = (xp) => { let l = 1; while (l < XP.length && XP[l] <= xp) l++; return l; };
// What a charm earns by the limit, day by day.
const sumOf = (c, worth, days, knee = {}, from = {}) => {
    const then = per(c), all = Object.values(then).reduce((a, x) => a + x, 0) / total * START_XPH, tot = Object.values(then).reduce((a, x) => a + x, 0);
    let sum = 0;
    for (let d = 0; d < days; d++) for (const s of skills) {
        const at = (rate) => Math.min(levelAt((from[s] ?? XP[69]) + rate * 24 * (d + 0.5)), knee[s] ? 70 + knee[s] : Infinity);
        sum += (worth[s] ?? 0) * (at((then[s] ?? 0) / tot * all) - at(ratesNow[s] ?? 0));
    }
    return sum;
};
const stage = (o) => charmsForPlayer({ player: name, setup, cands, per, limit: 365, firstHours: 75, fullHours: 300, measure: fake(o), ...o });
const bestBy = (worth, days, knee) => cands.map((c) => ({ c, sum: sumOf(c, worth, days, knee) })).filter((x) => x.sum > x.c.cost).sort((a, b) => b.sum - b.c.cost - (a.sum - a.c.cost))[0];
{
    const worth = { melee: 300000, attack: 20000, stamina: 5000, defense: 5000, intelligence: 1000 }, seen = [], got = await stage({ worth, seen }), want = bestBy(worth, 365);
    check(got.row?.skill === 'melee' && got.row.item === want.c.item, `one skill worth far more: its charm is recommended (${got.row?.item} +${got.row?.level}, by hand ${want.c.item} +${want.c.level})`);
    check(near(got.row.sum, sumOf(got.row, worth, 365), 0.05), 'its summed gain is the one added up by hand, day by day', `${got.row.sum} ${sumOf(got.row, worth, 365)}`);
    check(want.sum - want.c.cost - (sumOf(got.row, worth, 365) - got.row.cost) <= 0.06 * (want.sum - want.c.cost), 'the charm recommended is the best by hand, or within the share that counts as the same');
    let sum = 0, day = 0; while (sum < got.row.cost) { sum = sumOf(got.row, worth, ++day); if (day > 400) break; }
    check(Math.abs(Math.ceil(got.row.payback) - day) <= Math.max(3, 0.05 * day), `its payback is the day by hand (${got.row.payback.toFixed(1)}, ${day})`);
    check(got.row.skills.find((s) => s.skill === 'stamina').ahead < 0 && got.row.skills.find((s) => s.skill === 'melee').ahead > 0, 'the skill of the worn charm falls behind, the new one goes ahead');
    const order = got.others.map((o) => o.net);
    check(got.others.every((o) => o.skill !== 'melee' && ['better', 'noGain', 'noPayback'].includes(o.notTaken)) && order.every((x, i) => i === 0 || x <= order[i - 1]), 'the best charm of each other skill is listed with its reason, the best first');
    check(new Set(seen.filter((s) => s.ops.length).map((s) => s.ops[0].op)).size === 1 && seen.filter((s) => s.ops.length).every((s) => s.ops[0].op === 'level'), 'no run wears another charm: every state is a level of a skill');
    for (const s of Object.keys(got.gains)) check(Math.abs(got.gains[s].perLevel - worth[s]) <= 0.75 * (got.gains[s].high - got.gains[s].low), `gain per level of ${s}: the true one is within three errors`, JSON.stringify(got.gains[s]));
    const conf = (w, knee, c = { ...got.check }) => confirmCharm(c, { measure: fake({ worth: w, knee }), limit: 365, block: 16, max: 64, hours: 75 }), sure = { ...got.check };
    check(await conf(worth, {}, sure) === true, 'the check on fresh runs confirms it');
    check(near(sure.sum, sumOf(got.row, worth, 365), 0.05) && Math.abs(sure.payback - day) <= Math.max(2, 0.05 * day) && sure.paybackLow <= sure.payback && sure.payback <= sure.paybackHigh, 'its sum and payback, measured at the levels of each day, are the ones by hand', JSON.stringify([sure.sum, sure.payback, day, sure.paybackLow, sure.paybackHigh]));
    // The real gain of a level is a quarter of the one the charm was chosen by: the check says so, and measures the later day it pays back on.
    const less = Object.fromEntries(Object.entries(worth).map(([s, x]) => [s, x / 4])), late = { ...got.check };
    let sum4 = 0, day4 = 0; while (sum4 < got.row.cost && day4 < 400) sum4 = sumOf(got.row, less, ++day4);
    check(await conf(less, {}, late) === true && near(late.sum, sumOf(got.row, less, 365), 0.05) && Math.abs(late.payback - day4) <= Math.max(2, 0.08 * day4) && late.measured.some((m) => Math.abs(m.day - late.payback) <= Math.max(1, 0.16 * late.payback)), 'a charm worth less than it was chosen by: its real sum and a later payback day', JSON.stringify([late.sum, sumOf(got.row, less, 365), late.payback, day4, late.measured.map((m) => m.day)]));
    check(await conf({}) === false, 'the check refuses a charm whose gain is not there on fresh runs');
    const poor = await stage({ worth, affordable: (cost) => cost < 4e6 });
    check(poor.row.cost < 4e6 && poor.others.some((o) => o.notTaken === 'overBudget' && o.skill === 'melee'), 'over the budget: the best charm it can pay, the better one listed as over the budget', JSON.stringify(poor.others.map((o) => [o.skill, o.notTaken])));
    const runsBefore = seen.length, next = got.again((cost) => cost < got.row.cost);
    check(next.row.cost < got.row.cost && next.row.net <= got.row.net && next.check.cost === next.row.cost && seen.length === runsBefore && got.again(() => false) === null, 'the budget left no longer pays for it: the best that fits, without a run; none fits: none', JSON.stringify([next.row.item, next.row.level]));
}
{
    const seen = [], none = await stage({ worth: { melee: 300, attack: 300, stamina: 300, defense: 300, intelligence: 300 }, noise: 500, seen });
    check(none.row === null && none.others.length === 5 && none.others.every((o) => o.notTaken === (o.sum <= 0 ? 'noGain' : 'noPayback') && o.payback === null), 'no charm pays back: none is recommended, each skill\'s best one is listed with that reason');
    check(seen.every((s) => s.k === 16 && s.h === 75), 'nothing to decide: no runs past the first block', JSON.stringify(seen.at(-1)));
    const worn = await stage({ worth: { stamina: 300000 } });
    check(worn.row?.skill === 'stamina' && per(worn.row).stamina > per(null).stamina, 'the worn charm trains the skill that pays: a better one for the same skill', JSON.stringify(worn.row?.item));
    const flat = { melee: 300000 }, knee = { melee: 3 }, k = await stage({ worth: flat, knee, noise: 5000 });
    check(k.gains.melee.mark === 'notEven' && k.gains.melee.knee === 80 && near(k.row.sum, sumOf(k.row, Object.fromEntries(Object.entries(k.gains).map(([s, x]) => [s, x.perLevel])), 365, { melee: 10 }), 0.05), 'a gain that stops (at +3, seen as flat from +10 on) is not counted past there', JSON.stringify([k.row?.sum, k.gains.melee]));
    check(k.gains.melee.stop === 'real', 'a gain that stops: no more of it at the level the charm reaches either');
    // A gain in steps: nothing between +15 and +25, then on. Two steps of the measuring read it as a stop; the look past it says it is none.
    const stairs = (d) => (d <= 15 ? d : Math.max(15, d - 10)), step = fake({ worth: {}, noise: 5000 }), s = await stage({ measure: async (ops, k2, h) => { const r = await step(ops, k2, h), add = ops.filter((o) => o.skill === 'melee').reduce((a, o) => a + 300000 * stairs(o.delta), 0); return { ...r, samples: Object.fromEntries(Object.entries(r.samples).map(([i, x]) => [i, x + add])) }; } });
    check(s.gains.melee.stop === 'false' && s.gains.melee.knee === undefined && s.gains.melee.perLevel > 150000 && s.row?.skill === 'melee', 'a gain in steps is not taken for one that stops', JSON.stringify(s.gains.melee));
    check(await stage({ worth: flat, measure: async () => null }) === null, 'a stop ends the stage');
}

// ---- The XP inside the level ----
{
    const L = Number(setup.player.meleeLevel), at = (n) => XP[n - 1], half = (at(L) + at(L + 1)) / 2, worth = { melee: 300000 };
    check(JSON.stringify(skillXpNow(setup, { melee: half, attack: at(Number(setup.player.attackLevel)) - 1, defense: 'x' })) === JSON.stringify({ melee: half }) && skillXpNow(setup, undefined) === null && skillXpNow(setup, { melee: at(L + 1) }) === null, 'the XP of an export counts only inside the level the setup has; none: null');
    const from0 = await stage({ worth }), fromHalf = await stage({ worth, xpNow: { melee: half } });
    const by = sumOf(fromHalf.row, worth, 365, {}, { melee: half }) / sumOf(from0.row, worth, 365);
    check(from0.row.levelStart === true && fromHalf.row.levelStart === false && fromHalf.gains.melee.xp === half && from0.gains.melee.xp === at(L) && by !== 1 && Math.abs(fromHalf.row.sum / from0.row.sum - by) < Math.abs(by - 1) / 4, 'from halfway into the level: the summed gain moves as the one added up by hand from there', JSON.stringify([fromHalf.row.sum / from0.row.sum, by]));
}

// ---- In the search ----
{
    const scen = structuredClone(scenario), [a, b, c] = scen.players.map((p) => p.name);
    scen.players = scen.players.map((p) => withCharm(p, ['advanced_stamina_charm', 0]));
    for (const it of Object.values(items)) if (/(advanced|basic)_(attack|defense|intelligence|melee|stamina)_charm$/.test(it.hrid)) scen.market.marketData[it.hrid] = Object.fromEntries([0, 5].map((l) => [l, { a: (/advanced/.test(it.hrid) ? 20e6 : 3e6) * (1 + l / 5), b: (/advanced/.test(it.hrid) ? 18e6 : 2.5e6) * (1 + l / 5) }]));
    scen.budgets = Object.fromEntries(scen.players.map((p) => [p.name, 1e9]));
    scen.model.xpPerHour = Object.fromEntries(scen.players.map((p) => [p.name, Object.fromEntries(Object.entries(xpPerBase(p)).map(([s, x]) => [s, x * 50000]))]));
    scen.effects.unshift({ match: { op: 'level', player: a, skill: 'melee' }, lootPerLevel: 900000, note: 'melee of the first player' });
    scen.request = { ...scen.request, levers: ['equip', 'charms'], 'max-steps': 4 };
    const run = await runSynthetic(scen), r = run.result, row = r.charms.find((x) => x.player === a), step = r.steps.find((s) => s.kind === 'charm');
    check(row?.skill === 'melee' && row.step > 0 && step?.player === a && step.payback === row.payback && r.steps[row.step - 1].kind === 'charm', 'search: the charm is a step of the plan, with the stage\'s payback', JSON.stringify([row, r.steps.map((s) => [s.desc, s.payback])]));
    // The last check runs the setup on the day of buying, where a charm gains nothing: its cost is in the spend, and in no payback.
    const cf = r.confirmation, rest = cf.runningSpend[a] - row.cost, by = cf.buyerByPlayer[a];
    check(cf.charmSpend[a] === row.cost && cf.charmSpend[b] === 0 && near(by.payback ?? 0, rest > 0 && by.gain > 0 ? rest / by.gain : 0, 1e-9), 'search: the plan\'s own payback leaves the charm\'s cost out', JSON.stringify([cf.charmSpend, cf.runningSpend, by]));
    check(r.steps.filter((s) => s.kind === 'charm').length === 1 && [b, c].every((p) => !r.charms.some((x) => x.player === p && x.step)), 'search: one row for the player it pays for, none for the others', JSON.stringify(r.charms.map((x) => [x.player, x.desc, x.step, x.notTaken])));
    check(r.charmsApart.some((x) => x.player === b && ['noGain', 'noPayback'].includes(x.notTaken)) && /## Charms/.test(run.markdown) && run.markdown.includes('melee_charm'), 'search: the others are listed with their reason, in result.md too');
    // The first player's budget pays for the recommended charm or for a quicker change, not for both: the charm gives its place to one that fits.
    const tight = structuredClone(scen), at = tight.effects.find((e) => e.match.skill === 'melee');
    // (the charm worn is the shop's own of that skill, which is always for sale and would be the best buy of all from any other)
    tight.players = tight.players.map((p) => withCharm(p, ['trainee_melee_charm', 0]));
    at.lootPerLevel = 600000;
    for (const x of Object.values(tight.market.marketData['/items/crimson_plate_body'])) { x.a *= 0.15; x.b *= 0.15; }
    tight.effects.unshift({ match: { op: 'level', player: a, skill: 'attack' }, lootPerLevel: 5000, note: 'attack of the first player' });
    delete tight.market.marketData['/items/advanced_melee_charm'];
    tight.market.marketData['/items/basic_melee_charm'] = { 0: { a: 3e6, b: 2.5e6 }, 5: { a: 9e6, b: 2.5e6 } };
    const wide = (await runSynthetic(tight)).result, first = wide.charms.find((x) => x.player === a), before = wide.steps.slice(0, first.step - 1).some((s) => (s.players ?? [s.player]).includes(a));
    tight.budgets = { ...tight.budgets, [a]: first.cost + 1000 };
    const t = (await runSynthetic(tight)).result, mine = t.charms.filter((x) => x.player === a), left = tight.budgets[a] - t.steps.reduce((x, s) => x + (s.player === a ? s.cost : 0), 0);
    check(before && mine.length === 2 && mine[0].notTaken === 'overBudget' && mine[1].step > 0 && mine[1].cost < mine[0].cost && left >= 0 && !t.charmsApart.some((x) => x.player === a && x.item === mine[1].item && x.level === mine[1].level), 'search: a charm the budget left cannot pay gives its place to the best one that fits', JSON.stringify([wide.steps.map((s) => [s.desc, s.cost, s.payback]), t.steps.map((s) => [s.desc, s.cost, s.payback]), mine.map((x) => [x.desc, x.cost, x.step, x.notTaken])]));
    // No other charm of that skill is on the market: the shop's is bought.
    const shop = structuredClone(scen);
    for (const x of ['advanced', 'basic']) delete shop.market.marketData[`/items/${x}_melee_charm`];
    const fromShop = (await runSynthetic(shop)).result.steps.find((s) => s.kind === 'charm');
    check(fromShop?.player === a && /trainee_melee_charm \+0$/.test(fromShop.desc) && fromShop.costPath === 'shop, sell old' && fromShop.cost === 250000 - 18e6 * 0.96, 'search: a Trainee charm is bought at the shop\'s price', JSON.stringify(fromShop && [fromShop.desc, fromShop.cost, fromShop.costPath]));
    const off = await runSynthetic({ ...scen, request: { ...scen.request, levers: ['equip'] } });
    check(!off.result.charms.length && !off.result.steps.some((s) => /charm/.test(s.desc)) && !off.result.candidateList.some((x) => /charm/.test(x.id)), 'search: without the charms lever no charm is looked at');
    const again = await runSynthetic(scen, {}, { records: run.records, aux: run.aux });
    check(again.runs === 0 && JSON.stringify(again.result.steps.map((s) => s.desc)) === JSON.stringify(r.steps.map((s) => s.desc)), 'search: the same search again makes no run and ends at the same plan', String(again.runs));
    const exp = await runSynthetic({ ...scen, request: { ...scen.request, goal: 'exp', slots: 'charm', swaps: true } }, { 'max-steps': 0 });
    check(!exp.result.charms.length && exp.result.candidateList.some((x) => /charm/.test(x.id)), 'search: an XP goal races its charms as before, and has no charms stage');
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
