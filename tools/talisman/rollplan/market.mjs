// What each core and orb costs, from a snapshot of the game's market (marketplace.json: { marketData, timestamp }): the lowest ask or
// the cost of crafting it, whichever is less, its ingredients priced the same way. An Advanced core's recipe uses up a Basic one and an
// Expert core's an Advanced one, so each is counted once. Never an item's vendor sell price, which is far below what an orb costs.
// Pure, so the page's workers can read it too; prices.mjs is the same with the game data's own action records.
// The items a plan can spend: [itemHrid].
export const planItems = (rules) => [...new Set([rules.create, rules.bind, ...Object.values(rules.upgrade), ...Object.values(rules.orbs)].map((x) => x.item))];

// market: the parsed snapshot. items: the itemHrids wanted. Returns { [itemHrid]: Coin }; throws when an item has neither an ask nor a
// recipe whose every ingredient can be priced. actions: the action records (actionDetailMap).
export function marketPrices(market, items, actions) {
    if (!market?.marketData || typeof market.marketData !== 'object') throw new Error('not a market snapshot: no marketData');
    const recipes = new Map();
    for (const a of Object.values(actions)) for (const o of a.outputItems ?? []) {
        const inputs = [...(a.inputItems ?? []), ...(a.upgradeItemHrid ? [{ itemHrid: a.upgradeItemHrid, count: 1 }] : [])];
        if (inputs.length && a.outputItems.length === 1) recipes.set(o.itemHrid, [...(recipes.get(o.itemHrid) ?? []), { count: o.count, inputs }]);
    }
    const done = new Map([['/items/coin', 1]]), open = new Set();
    const cost = (h) => {
        if (done.has(h)) return done.get(h);
        const ask = market.marketData[h]?.['0']?.a; // -1: none on sale
        let c = ask > 0 ? ask : Infinity;
        open.add(h);
        for (const r of recipes.get(h) ?? []) {
            if (r.inputs.some((i) => open.has(i.itemHrid))) continue; // a recipe that needs the item itself
            c = Math.min(c, r.inputs.reduce((s, i) => s + i.count * cost(i.itemHrid), 0) / r.count);
        }
        open.delete(h);
        done.set(h, c);
        return c;
    };
    const out = Object.fromEntries(items.map((h) => [h, Math.round(cost(h))])), none = items.filter((h) => !Number.isFinite(out[h]));
    if (none.length) throw new Error('no price in the market snapshot, by ask or by recipe: ' + none.join(', '));
    return out;
}

// The step of Coin a plan with Coin on hand counts in: 10k, or coarser when there is more Coin than 800 such steps (the solve's time and
// memory grow with the steps). Prices are rounded to the nearest whole step, at least one.
export function coinStep(coin) {
    let g = 1e4;
    for (let k = 0; coin / g > 800 + 1e-9; k++) g *= [2, 2.5, 2][k % 3];
    return g;
}
export const toSteps = (prices, g) => Object.fromEntries(Object.entries(prices).map(([h, c]) => [h, Math.max(1, Math.round(c / g)) * g]));
