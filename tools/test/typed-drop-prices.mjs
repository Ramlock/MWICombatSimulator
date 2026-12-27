// Test: typed prices for drops with no market price (src/typedDropPrices.mjs), as the page and the Node tools use them.
// Covers: which drops count as having no market price (absent from a loaded list; a listed item with no orders, coin and a
// list not loaded do not); cleaning a typed list from untrusted input; the split of revenue into market and typed parts;
// the what-if engine's metrics with and without typed prices (a drop the list knows is unchanged; with no typed price the
// figures are the old ones exactly; the profit without unpriced drops); the calibration tool's --drop-prices file.
// Made-up prices only. Its lines carry no timestamp of their own: the test loop (run-tests.mjs) stamps every line.
// Usage: node tools/test/typed-drop-prices.mjs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const T = await import(pathToFileURL(path.join(root, 'src/typedDropPrices.mjs')).href);
const { metrics } = await import(pathToFileURL(path.join(root, 'tools/whatif/engine.mjs')).href);

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

// hasNoMarketPrice
const prices = { '/items/a': { ask: 10, bid: 8, vendor: 1 }, '/items/noorders': { ask: -1, bid: -1, vendor: 3 } };
check(T.hasNoMarketPrice(prices, '/items/new') === true, 'an item the loaded list does not know has no market price');
check(T.hasNoMarketPrice(prices, '/items/a') === false, 'a listed item has a market price');
check(T.hasNoMarketPrice(prices, '/items/noorders') === false, 'a listed item with no orders keeps its old price (vendor), not typed');
check(T.hasNoMarketPrice(prices, '/items/coin') === false, 'coin always has a price');
check(T.hasNoMarketPrice(undefined, '/items/new') === false && T.hasNoMarketPrice(null, '/items/new') === false, 'no list loaded: nothing counts as unpriced (old behaviour)');

// cleanTypedPrices
const c = T.cleanTypedPrices({ '/items/x': 100, '/items/y': '250', '/items/z': -5, '/items/w': 'abc', '/items/v': NaN, '/items/u': Infinity, '/items/t': 0, '/items/s': '', '/items/r': null });
check(JSON.stringify(c) === JSON.stringify({ '/items/x': 100, '/items/y': 250, '/items/t': 0 }), 'clean keeps finite prices >= 0 (numbers or numeric text), drops the rest', JSON.stringify(c));
check(JSON.stringify(T.cleanTypedPrices(null)) === '{}' && JSON.stringify(T.cleanTypedPrices([1])) === '{}' && JSON.stringify(T.cleanTypedPrices('x')) === '{}', 'clean of a non-object is empty');

// priceDrops
const drops = new Map([['/items/a', 2], ['/items/new', 3], ['/items/other_new', 4], ['/items/noorders', 1]]);
const mp = (h) => (h === '/items/a' ? 10 : 3);
const none = T.priceDrops(drops, prices, {}, mp);
check(close(none.marketRevenue, 23) && none.typedRevenue === 0, 'no typed price: unpriced drops are worth 0, market drops as before', JSON.stringify(none));
check(none.unpriced.map((r) => r.itemHrid).join() === '/items/new,/items/other_new' && none.unpriced.every((r) => !r.typed), 'the unpriced rows are listed, none marked typed');
const some = T.priceDrops(drops, prices, { '/items/new': 1000, '/items/a': 99999 }, mp);
check(close(some.marketRevenue, 23), 'a typed price never changes a drop that has a market price');
check(close(some.typedRevenue, 3000), 'a typed price fills its unpriced drop');
check(some.rows.find((r) => r.itemHrid === '/items/new').typed === true && some.rows.find((r) => r.itemHrid === '/items/other_new').typed === false, 'only the typed drop is marked typed');
const noList = T.priceDrops(drops, undefined, { '/items/new': 1000 }, () => -1);
check(noList.unpriced.length === 0 && close(noList.marketRevenue, -10), 'no list loaded: every drop goes through the caller\'s price (old -1 behaviour kept)');

// The what-if engine's metrics on a made-up snapshot: 1000 kills of one monster, one player.
const H = 3600e9;
const snap = {
    simulatedTime: 10 * H, lastEncounterFinishTime: 10 * H, difficultyTier: 0, numberOfPlayers: 1,
    deaths: { '/monsters/abyssal_imp': 1000 }, experienceGained: { player1: { attack: 100 } }, consumablesUsed: { player1: { '/items/coin': 0 } },
    dropRateMultiplier: { player1: 1 }, rareFindMultiplier: { player1: 1 }, combatDropQuantity: { player1: 0 }, debuffOnLevelGap: { player1: 0 },
};
const L = await import(pathToFileURL(path.join(root, 'src/combatsimulator/lootPricing.js')).href);
const exp = L.expectedDrops(snap, 'player1');
const full = {}; for (const h of exp.keys()) full[h] = { ask: 7, bid: 6, vendor: 1 };
full['/items/coin'] = { ask: 1, bid: 1, vendor: 1 };
const missing = { ...full }; delete missing['/items/abyssal_essence'];
check(exp.has('/items/abyssal_essence'), 'the fixture monster drops the item left out of the list');
const mFull = metrics(snap, ['P'], full), mFullTyped = metrics(snap, ['P'], full, { '/items/abyssal_essence': 5000 });
check(JSON.stringify(mFull.players.P) === JSON.stringify(mFullTyped.players.P), 'every drop listed: a typed price changes nothing (live output unchanged)');
check(close(mFull.players.P.profitWithoutUnpricedPerDay, mFull.players.P.profitPerDay) && Object.keys(mFull.players.P.unpricedDropsPerHour).length === 0, 'every drop listed: profit without unpriced drops is the profit; no unpriced drop');
const mMiss = metrics(snap, ['P'], missing), mMissTyped = metrics(snap, ['P'], missing, { '/items/abyssal_essence': 5000 });
const essPerDay = exp.get('/items/abyssal_essence') / 10 * 24;
check(close(mFull.players.P.profitPerDay - mMiss.players.P.profitPerDay, 7 * essPerDay), 'no typed price: the unpriced drop is worth 0 (as before)');
check(close(mMiss.players.P.profitWithoutUnpricedPerDay, mMiss.players.P.profitPerDay), 'no typed price: both profits agree');
check(close(mMissTyped.players.P.profitPerDay - mMiss.players.P.profitPerDay, 5000 * essPerDay), 'typed price: the profit gains the typed value of the drop');
check(close(mMissTyped.players.P.profitWithoutUnpricedPerDay, mMiss.players.P.profitPerDay), 'typed price: profit without unpriced drops leaves it out');
check(close(mMissTyped.players.P.profitAfterTaxPerDay - mMiss.players.P.profitAfterTaxPerDay, 5000 * 0.96 * essPerDay), 'typed price: after tax, it is taxed as a market sale');
check(close(mMissTyped.players.P.unpricedDropsPerHour['/items/abyssal_essence'], exp.get('/items/abyssal_essence') / 10), 'the unpriced drop\'s count per hour is reported');
check(close(mMissTyped.party.profitWithoutUnpricedPerDay, mMissTyped.players.P.profitWithoutUnpricedPerDay), 'the party sums the profit without unpriced drops');

// The calibration tool's --drop-prices file: only a missing drop takes it; the two profit figures are in its output.
// (A real run needs the party's setups, which the public fork does not hold, so the file is checked by its source.)
const runSrc = fs.readFileSync(path.join(root, 'tools/calibration/run.mjs'), 'utf8');
check(/--drop-prices/.test(runSrc) && /dailyProfitWithoutUnpriced/.test(runSrc) && /unpricedDrops:/.test(runSrc), 'the calibration tool takes --drop-prices and reports both profits and the unpriced drops');
check(/priceDrops\(/.test(runSrc), 'the calibration tool prices drops through the shared flow');

process.exit(fails ? 1 : 0);
