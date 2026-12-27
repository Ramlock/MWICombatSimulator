// The unit price of an item for a price setting ('bid' or 'ask'): that side if it has orders, else the other side, else the vendor price.
// -1 when the price list is missing or does not know the item. Every price lookup (drops, consumables, chest contents) goes through here.
export function unitPrice(prices, name, setting) {
    const item = prices?.[name];
    if (!item) return -1;
    const first = setting == 'bid' ? 'bid' : setting == 'ask' ? 'ask' : null;
    const second = first == 'bid' ? 'ask' : first == 'ask' ? 'bid' : null;
    if (first && item[first] !== -1) return item[first];
    if (second && item[second] !== -1) return item[second];
    return item['vendor'];
}

const CHESTS = ['/items/small_treasure_chest', '/items/medium_treasure_chest', '/items/large_treasure_chest'];

// Adds the prices no market row gives to a price list ({ itemHrid: { ask, bid, vendor } }, -1 = no order), for the page's window.prices and
// the Node tools' lists alike: Coin (1); a Cowbell (0: a loose one can be neither sold nor bagged, whatever a Bag of 10 Cowbells sells for); the
// treasure chests, the expected value of their contents by unitPrice (a content with no price is worth nothing).
// lootMap: openableLootDropMap.json.
export function addDerivedPrices(prices, lootMap) {
    prices['/items/coin'] = { ask: 1, bid: 1, vendor: 1 };
    prices['/items/cowbell'] = { ask: 0, bid: 0, vendor: 0 };
    for (const chest of CHESTS) {
        const value = (side) => lootMap[chest].map((d) => Math.max(0, unitPrice(prices, d.itemHrid, side)) * d.dropRate * (d.maxCount + d.minCount) / 2).reduce((a, b) => a + b, 0);
        prices[chest] = { ask: value('ask'), bid: value('bid'), vendor: lootMap[chest].map((d) => prices[d.itemHrid]?.vendor ?? 0).reduce((a, b) => a + b, 0) };
    }
    return prices;
}
