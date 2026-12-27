// Typed prices for drops with no market price (the new planet's drops before the live market lists them). A drop has no
// market price when a price list is loaded and does not know the item at all; an item the market lists (even with no
// orders, which falls back to its vendor price) is priced as before. One flow for the page (src/main.js) and the Node tools
// (tools/calibration/run.mjs, tools/whatif/engine.mjs).

// True when a price list is loaded and has no entry for the item. Coin always has a price.
export function hasNoMarketPrice(prices, itemHrid) {
    if (itemHrid === '/items/coin') return false;
    return prices != null && !(itemHrid in prices);
}

// A typed price list from untrusted input (a prices file, the browser's storage): { itemHrid: price } keeping only
// finite prices >= 0. Anything else (not an object, a bad value) is dropped.
export function cleanTypedPrices(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [hrid, v] of Object.entries(raw)) {
        const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
        if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[hrid] = n;
    }
    return out;
}

// Splits a drop map (Map itemHrid -> amount) into priced rows.
// marketPrice(itemHrid): the unit price of a drop that has a market price (the caller's own rule, unchanged).
// Returns { rows: [{ itemHrid, amount, price, unpriced, typed }], marketRevenue, typedRevenue, unpriced: rows with no
// market price }. An unpriced drop is worth its typed price, or 0 with no typed price (not counted in either revenue).
export function priceDrops(drops, prices, typed, marketPrice) {
    const rows = [];
    let marketRevenue = 0, typedRevenue = 0;
    for (const [itemHrid, amount] of drops) {
        if (hasNoMarketPrice(prices, itemHrid)) {
            const t = typed?.[itemHrid];
            const isTyped = typeof t === 'number' && Number.isFinite(t) && t >= 0;
            const price = isTyped ? t : 0;
            typedRevenue += price * amount;
            rows.push({ itemHrid, amount, price, unpriced: true, typed: isTyped });
        } else {
            const price = marketPrice(itemHrid);
            marketRevenue += price * amount;
            rows.push({ itemHrid, amount, price, unpriced: false, typed: false });
        }
    }
    return { rows, marketRevenue, typedRevenue, unpriced: rows.filter((r) => r.unpriced) };
}
