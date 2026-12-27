// Test: a Cowbell in a treasure chest is worth a tenth of a Bag of 10 Cowbells after the bag's own market tax (18 %), in the one place that fills
// the prices with no market row (src/unitPrice.mjs addDerivedPrices), for the page, the what-if engine and the profit measure (both through
// tools/whatif/engine.mjs loadPrices and dropValue). Made-up prices, hand-worked figures; the chests' contents are the game data's.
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

// Expected Cowbells per chest: 0.1 x 1.5 + 0.01 x 11.5; 0.1 x 4 + 0.01 x 30; 0.1 x 7.5 + 0.01 x 60.
const COWBELLS = { [SMALL]: 0.265, [MEDIUM]: 0.7, [LARGE]: 1.35 };
const without = (chest, price) => loot[chest].reduce((s, d) => s + (d.itemHrid === COWBELL ? 0 : (d.minCount + d.maxCount) / 2 * d.dropRate * price(d.itemHrid)), 0);
const withRows = (rows) => { const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mwi-cowbell-')), 'marketplace.json'); fs.writeFileSync(file, JSON.stringify({ timestamp: 1, marketData: rows })); return file; };

// The tools: every tradable content at ask 100 and bid 90, the bag at ask 2000 and bid 1000, so a Cowbell is worth 164 (ask) or 82 (bid).
const E = await imp('tools/whatif/engine.mjs');
const rows = Object.fromEntries([SMALL, MEDIUM, LARGE].flatMap((c) => loot[c]).map((d) => d.itemHrid).filter((h) => h !== COWBELL && h !== '/items/coin').map((h) => [h, { 0: { a: 100, b: 90 } }]));
const files = [withRows({ ...rows, [BAG]: { 0: { a: 2000, b: 1000 } } }), withRows(rows)];
try {
    const P = E.loadPrices(files[0]);
    for (const chest of [SMALL, MEDIUM, LARGE]) {
        const taxed = without(chest, (h) => (h === '/items/coin' ? 1 : 96));
        const v = E.dropValue(P, chest);
        equal(`tools: ${chest} holds ${COWBELLS[chest]} Cowbells at 164, not taxed again`, v.post, taxed + COWBELLS[chest] * 164);
        equal(`tools: ${chest}, the same before the market tax`, v.pre, v.post);
    }
    equal('tools: a Bag of 10 Cowbells is worth its ask less 18 %', E.dropValue(P, BAG).post, 1640);
    const other = Object.keys(rows)[0], o = E.dropValue(P, other);
    check('tools: another item keeps its price and the 4 % tax', near(o.pre, 100) && near(o.post, 96), o);
    check('tools: Coin is 1, not taxed', E.dropValue(P, '/items/coin').pre === 1 && E.dropValue(P, '/items/coin').post === 1);
    equal('tools: no bag in the list, a Cowbell is worth nothing', E.dropValue(E.loadPrices(files[1]), LARGE).post, without(LARGE, (h) => (h === '/items/coin' ? 1 : 96)));

    // The page's list: a chest's price before tax, by the side chosen; a side with no order takes the other one, as every price does.
    const U = await imp('src/unitPrice.mjs');
    const list = (bag) => { const p = Object.fromEntries(Object.keys(rows).map((h) => [h, { ask: 100, bid: 90, vendor: 1 }])); if (bag) p[BAG] = { ...bag, vendor: 0 }; return U.addDerivedPrices ? U.addDerivedPrices(p, loot) : {}; };
    const page = list({ ask: 2000, bid: 1000 }), plain = (side) => without(LARGE, (h) => (h === '/items/coin' ? 1 : side === 'ask' ? 100 : 90));
    equal('page: a Cowbell at the ask', U.unitPrice(page, COWBELL, 'ask'), 164);
    equal('page: a Cowbell at the bid', U.unitPrice(page, COWBELL, 'bid'), 82);
    equal('page: a large chest at the ask', U.unitPrice(page, LARGE, 'ask'), plain('ask') + 1.35 * 164);
    equal('page: a large chest at the bid', U.unitPrice(page, LARGE, 'bid'), plain('bid') + 1.35 * 82);
    const bidOnly = list({ ask: -1, bid: 1000 });
    equal('page: a bag with no seller, the ask setting takes the bid', U.unitPrice(bidOnly, LARGE, 'ask'), plain('ask') + 1.35 * 82);
    const noBag = list(null);
    check('page: no bag in the list, no Cowbell price, and the chest without it', U.unitPrice(noBag, COWBELL, 'ask') === -1 && near(U.unitPrice(noBag, LARGE, 'ask') ?? 0, plain('ask')), noBag[LARGE]);
    const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
    check('page: its price list goes through the shared function', /addDerivedPrices\(window\.prices, openableLootDropMap\)/.test(main) && !/prices\[chest\]\s*=/.test(main));
} finally {
    for (const f of files) fs.rmSync(path.dirname(f), { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
