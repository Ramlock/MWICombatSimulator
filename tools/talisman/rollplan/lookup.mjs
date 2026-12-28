// "What next": the planner's answer for one talisman in hand: stop, or which core or orb next, and what to lock or focus.
//
//   node tools/talisman/rollplan/lookup.mjs --values values.json --H 20 --talisman "echo:4*,magic_damage:6,armor:1"
//
//   --values    JSON { modifierId: [profit per day of one line at G1..G6] }, or { values: { name: {...} } } with --player name
//   --H         days: one Coin of profit per day is worth H Coin spent
//   --talisman  its lines as modifier:grade, * after the locked one; "none" for no talisman yet
//   --belt      the talismans already finished on the other slots, written the same way, separated by ; (default none)
//   --waiting   with --income: the talismans already created that wait for their turn, written the same way, separated by ; (default none)
//   --slots     how many slots the belt has, the finished ones included (default 3)
//   --market    a snapshot of the game's market (marketplace.json): each core and orb costs its lowest ask or its crafting cost at the
//               asks, whichever is less (prices.mjs); this or --prices is required
//   --prices    JSON { itemHrid: Coin }, instead of --market
//   --tiers     groups of near-equal plain modifiers (default 2)
//   --top       the choosier Focus: the first group is exactly this many of the best plain modifiers (3 per slot: 9 for a belt of
//               three), so each talisman aims at the best lines still free and the last takes exactly the last three (default:
//               3 per slot with --tiers 2 or more; 0: off)
//   --cache     a folder to keep what the later slots are worth, so the next question at the same H and values answers in seconds
//               (with unlimited Coin only: not with --coin or --income)
//   --coin      the Coin on hand now: the plan never spends more than this, plus what --income brings (default: unlimited Coin)
//   --income    Coin per day from now on, spent on talismans as it comes (default 0 with --coin; with --income alone, --coin is 0)
//   --server    whose rules: live (default) or test (src/combatsimulator/data/live/ holds the live server's records where it exists)
//   --json      print the answer as JSON
//
// The first question at a new H solves the later slots too, which can take minutes (with --coin, longer for more Coin: one pass per
// 10k Coin, on every core). Run every --talisman of one slot with the same --belt.
// With --coin or --income the later slots come from the belt solve with Coin on hand (joint-budget.mjs, its default: exact for this
// talisman, the later talismans exact at every end its plan reaches often, rarer ends at the nearest solved plan; not the exact belt).
// With --income, every empty slot gets a talisman before any is rolled, so the ones that wait earn meanwhile: until every slot has one
// (--talisman, --belt and --waiting together), the answer is to create the next. No income: the slots are filled one after the other.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { loadRules } from './game-data.mjs';
import { marketPrices, planItems, coinStep, toSteps } from './prices.mjs';
import { makeJointPlanner } from './joint.mjs';
import { makeBudgetBelt } from './joint-budget.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i].replace(/^--/, ''); args[k] = k === 'json' ? true : process.argv[++i]; }
const fail = (m) => { console.error(m); process.exit(2); };
if (!args.values || !(Number(args.H) > 0) || !args.talisman) fail('usage: lookup.mjs --values <file> --market <marketplace.json> --H <days> --talisman "modifier:grade,modifier:grade*" | none  [--player --belt --waiting --slots --prices --tiers --top --cache --coin --income --server --json]');

const json = (p) => JSON.parse(readFileSync(p, 'utf8')), server = args.server ?? 'live';
if (server !== 'live' && server !== 'test') fail('--server is live or test');
const rules = loadRules({}, { server });
const file = json(args.values), values = file.values ? file.values[args.player] : file;
if (!values) fail(`no values for --player ${args.player}; the file has: ${Object.keys(file.values).join(', ')}`);
if (!args.market === !args.prices) fail('give the prices: --market <marketplace.json>, or --prices <file> (one of them)');
let prices = null, market = null;
if (args.prices) prices = json(args.prices);
else { market = json(args.market); try { prices = marketPrices(market, planItems(rules)); } catch (e) { fail('--market: ' + e.message); } }

function parseTalisman(text) {
    if (text.trim() === 'none') return null;
    let lock = -1;
    const lines = text.split(',').map((x, i) => {
        const m = x.trim().match(/^([a-z_]+):([1-6])(\*?)$/);
        if (!m || !rules.byId[m[1]]) fail(`cannot read the line "${x.trim()}"; write modifier:grade, with one of: ${rules.mods.map((q) => q.id).join(', ')}`);
        if (m[3]) { if (lock >= 0) fail('only one line can be locked'); lock = i; }
        return { id: m[1], grade: Number(m[2]) };
    });
    if (lines.length > rules.maxLines) fail(`a talisman has at most ${rules.maxLines} lines`);
    if (new Set(lines.map((l) => l.id)).size < lines.length) fail('a talisman never holds the same modifier twice');
    if (lines.filter((l) => rules.byId[l.id].unique).length > 1) fail('a talisman holds at most one unique modifier');
    return { lines, lock };
}

const H = Number(args.H), slots = Number(args.slots ?? 3), tiers = Number(args.tiers ?? 2), top = Number(args.top ?? (tiers >= 2 ? 3 * slots : 0));
if (!(top >= 0) || (top > 0 && tiers < 2)) fail('--top is a count of plain modifiers (0: off), and needs --tiers 2 or more');
const belt = (args.belt ?? '').split(';').filter((x) => x.trim()).map(parseTalisman).filter(Boolean);
const waiting = (args.waiting ?? '').split(';').filter((x) => x.trim()).map(parseTalisman).filter(Boolean);
const waitingCoin = waiting.length * prices[rules.create.item], budget = args.coin !== undefined || args.income !== undefined, coin = Number(args.coin ?? 0), income = Number(args.income ?? 0);
if (budget && !(coin >= 0 && income >= 0 && coin < Infinity)) fail('--coin and --income are amounts of Coin (0 or more)');
// Coin on hand is counted in steps (coinStep), rounded down; every price is a whole number of steps
const g = coinStep(coin + waitingCoin);
if (budget) prices = toSteps(prices, g);
const planner = makeJointPlanner({ rules, values, prices, opts: { tiers, top } });
if (budget && args.cache) fail('--cache keeps only plans with unlimited Coin; leave it out with --coin or --income');
if (waiting.length && !(income > 0)) fail('--waiting is for a plan with Coin per day (--income)');
const cacheFile = args.cache && !budget ? join(args.cache, 'later-' + createHash('sha1').update(JSON.stringify([values, prices, H, tiers, top, rules.params])).digest('hex').slice(0, 16) + '.json') : null;
if (cacheFile && existsSync(cacheFile)) planner.importW(H, json(cacheFile));
const talisman = parseTalisman(args.talisman);
let r;
if (budget) {
    const { makePool } = await import('./budget.mjs'), pool = makePool();
    try { r = await makeBudgetBelt(planner, { H, income, levels: Math.max(2, Math.floor(coin / g + 1e-9) + 1 + waiting.length * Math.round(planner.mp.create / g)), g, slots, pool }).lookup(talisman, belt, coin, waiting); }
    finally { await pool.close(); }
} else r = planner.lookup(H, talisman, belt, slots);
if (cacheFile) { mkdirSync(args.cache, { recursive: true }); writeFileSync(cacheFile, JSON.stringify(planner.exportW(H))); }

if (args.json) console.log(JSON.stringify(r));
else {
    const M = (x) => (x / 1e6).toFixed(2) + 'M', name = (id) => rules.byId[id].name;
    const say = {
        stop: 'Stop: keep this talisman.', ahead: 'Create a talisman on an empty slot first, so it earns while the others are rolled; then ask again with it in --waiting.', 'leave empty': 'Leave the slot empty: no talisman pays back at this H.', create: 'Create a new talisman' + (talisman ? ' (this one is not worth more orbs; keep it until the new one is better).' : '.'),
        upgrade: 'Upgrade: add a line.', unlock: 'Remove the lock (free), then ask again.', bind: 'Binding Orb: lock ' + (r.bindLine >= 0 ? `${name(talisman.lines[r.bindLine].id)} G${talisman.lines[r.bindLine].grade}` : '') + '.',
        focus: 'Focus Orb on: ' + (r.focus ?? []).map(name).join(', ') + '.',
    };
    if (market) console.log(`Prices: the market of ${new Date(market.timestamp * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC, the lowest ask or the crafting cost.`);
    console.log('Next: ' + (say[r.ahead ? 'ahead' : r.action] ?? r.action[0].toUpperCase() + r.action.slice(1) + ' Orb.'));
    if (r.state) console.log('The planner sees: ' + r.state);
    if (r.wait) console.log(`The Coin on hand does not cover it: wait for the income (${M(r.coin)} on hand now), then buy it.`);
    if (r.coinAfter !== undefined && !r.wait) console.log(`Coin on hand after paying: ${M(r.coinAfter)}.`);
    if (budget && r.expected) console.log(`From here the belt is expected to end at ${M(r.expected.profit)} profit per day, for ${M(r.expected.cost)} more Coin` + (income > 0 ? ` over ${r.expected.days.toFixed(1)} days` : '') + (waiting.length ? ' (the expectation of the plan, less the creates already paid; not a measured figure).' : ' (exact expectation of the plan, not a measured figure).'));
    else if (r.expected && r.action !== 'stop') console.log(`From here this slot is expected to cost ${M(r.expected.cost)} more Coin and end at ${M(r.expected.profit)} profit per day (exact expectation of the plan, not a measured figure).`);
    if (!['stop', 'leave empty', 'create', 'upgrade', 'unlock', 'bind'].includes(r.action)) console.log('After the roll, ask again with the new lines: keep the roll only if its value (--json, "value") is higher than ' + (r.keepAbove ?? r.value).toFixed(0) + (r.coinAfter !== undefined ? ` (ask with --coin ${r.coinAfter})` : '') + '.');
}
