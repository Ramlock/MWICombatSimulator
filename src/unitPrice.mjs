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

// The market tax on selling a Bag of 10 Cowbells; every other sale pays 4 %. Source: the game client's market object (TAX_RATE .04,
// COWBELL_TAX_RATE .18) and its market guide text ("18% for Bag of 10 Cowbells"), read on 2026-12-26.
export const COWBELL_BAG_TAX = 0.18;
const COWBELL = '/items/cowbell', COWBELL_BAG = '/items/bag_of_10_cowbells';
const CHESTS = ['/items/small_treasure_chest', '/items/medium_treasure_chest', '/items/large_treasure_chest'];

// Adds the prices no market row gives to a price list ({ itemHrid: { ask, bid, vendor } }, -1 = no order), for the page's window.prices and
// the Node tools' lists alike: Coin (1); a Cowbell; the treasure chests, the expected value of their contents by unitPrice (a content with no
// price is worth nothing). It may run again on the same list with the other `cowbells`: it sets every one of these prices anew.
// cowbells (the player's setting, Price Settings; off by default and in every calibration tool): off, a Cowbell is 0, because a loose one can be
// neither sold nor bagged; on, a tenth of a Bag of 10 Cowbells after the bag's tax (so no tax comes off it again), each side from the same side of
// the bag, and 0 with no bag on the market.
// lootMap: openableLootDropMap.json.
export function addDerivedPrices(prices, lootMap, { cowbells = false } = {}) {
    prices['/items/coin'] = { ask: 1, bid: 1, vendor: 1 };
    const bag = prices[COWBELL_BAG], cowbell = (side) => (!cowbells ? 0 : bag?.[side] > 0 ? bag[side] * (1 - COWBELL_BAG_TAX) / 10 : -1);
    prices[COWBELL] = { ask: cowbell('ask'), bid: cowbell('bid'), vendor: 0 };
    for (const chest of CHESTS) {
        const value = (side) => lootMap[chest].map((d) => Math.max(0, unitPrice(prices, d.itemHrid, side)) * d.dropRate * (d.maxCount + d.minCount) / 2).reduce((a, b) => a + b, 0);
        prices[chest] = { ask: value('ask'), bid: value('bid'), vendor: lootMap[chest].map((d) => prices[d.itemHrid]?.vendor ?? 0).reduce((a, b) => a + b, 0) };
    }
    return prices;
}

// True for an item whose price is already what its owner gets: Coin, and a Cowbell (its bag's tax is off it).
export const isUntaxed = (itemHrid) => itemHrid === '/items/coin' || itemHrid === COWBELL;
