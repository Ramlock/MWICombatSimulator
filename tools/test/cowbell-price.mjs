// Test: a Cowbell counts 0, on its own and in a treasure chest, even when the Bag of 10 Cowbells has a price: a loose Cowbell can be neither sold
// nor bagged. So a chest's value equals its other contents, for the page, the what-if engine and the profit measure (src/unitPrice.mjs
// addDerivedPrices; tools/whatif/engine.mjs loadPrices and dropValue). Made-up prices, hand-worked figures; the chests' contents are the game data's.
// Usage: node tools/test/cowbell-price.mjs        Exit code 0 on pass, 1 on fail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (p) => import(pathToFileURL(path.join(root, p)).href);
const loot = JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data/openableLootDropMap.json'), 'utf8'));
const SMALL = '/items/small_treasure_chest', MEDIUM = '/items/medium_treasure_chest', LARGE = '/items/large_treasure_chest', BAG = '/items/bag_of_10_cowbells', COWBELL = '/items/cowbell';

let failed = 0;
const check = (name, ok, info = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + JSON.stringify(info))); if (!ok) failed++; };
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
const equal = (name, got, want) => check(name, near(got, want), { got, want });

const without = (chest, price) => loot[chest].reduce((s, d) => s + (d.itemHrid === COWBELL ? 0 : (d.minCount + d.maxCount) / 2 * d.dropRate * price(d.itemHrid)), 0);
const withRows = (rows) => { const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mwi-cowbell-')), 'marketplace.json'); fs.writeFileSync(file, JSON.stringify({ timestamp: 1, marketData: rows })); return file; };

// The tools: every tradable content at ask 100 and bid 90, the bag at ask 2000 and bid 1000 or absent.
const E = await imp('tools/whatif/engine.mjs');
const rows = Object.fromEntries([SMALL, MEDIUM, LARGE].flatMap((c) => loot[c]).map((d) => d.itemHrid).filter((h) => h !== COWBELL && h !== '/items/coin').map((h) => [h, { 0: { a: 100, b: 90 } }]));
const files = [withRows({ ...rows, [BAG]: { 0: { a: 2000, b: 1000 } } }), withRows(rows)];
try {
    for (const [label, file] of [['bag priced', files[0]], ['no bag in the list', files[1]]]) {
        const P = E.loadPrices(file), cowbell = E.dropValue(P, COWBELL);
        check(`tools, ${label}: a Cowbell is worth 0`, cowbell.pre === 0 && cowbell.post === 0, cowbell);
        for (const chest of [SMALL, MEDIUM, LARGE]) {
            const v = E.dropValue(P, chest), want = without(chest, (h) => (h === '/items/coin' ? 1 : 96));
            check(`tools: ${chest} does hold Cowbells`, loot[chest].some((d) => d.itemHrid === COWBELL && d.dropRate > 0 && d.maxCount > 0));
            equal(`tools, ${label}: ${chest} is worth its other contents`, v.post, want);
            equal(`tools, ${label}: ${chest}, the same before the market tax`, v.pre, want);
        }
    }
    const P = E.loadPrices(files[0]);
    const other = Object.keys(rows)[0], o = E.dropValue(P, other);
    check('tools: another item keeps its price and the 4 % tax', near(o.pre, 100) && near(o.post, 96), o);
    check('tools: Coin is 1, not taxed', E.dropValue(P, '/items/coin').pre === 1 && E.dropValue(P, '/items/coin').post === 1);

    // The page's list: a chest's price before tax, by the side chosen.
    const U = await imp('src/unitPrice.mjs');
    const list = (bag) => { const p = Object.fromEntries(Object.keys(rows).map((h) => [h, { ask: 100, bid: 90, vendor: 1 }])); if (bag) p[BAG] = { ...bag, vendor: 0 }; return U.addDerivedPrices ? U.addDerivedPrices(p, loot) : {}; };
    const plain = (chest, side) => without(chest, (h) => (h === '/items/coin' ? 1 : side === 'ask' ? 100 : 90));
    for (const [label, page] of [['bag priced', list({ ask: 2000, bid: 1000 })], ['bag with no seller', list({ ask: -1, bid: 1000 })], ['no bag in the list', list(null)]]) for (const side of ['ask', 'bid']) {
        check(`page, ${label}: a Cowbell at the ${side} is 0`, U.unitPrice(page, COWBELL, side) === 0, page[COWBELL]);
        for (const chest of [SMALL, MEDIUM, LARGE]) equal(`page, ${label}: ${chest} at the ${side} is worth its other contents`, U.unitPrice(page, chest, side), plain(chest, side));
    }
    const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
    check('page: its price list goes through the shared function', /addDerivedPrices\(window\.prices, openableLootDropMap\)/.test(main) && !/prices\[chest\]\s*=/.test(main));
} finally {
    for (const f of files) fs.rmSync(path.dirname(f), { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
