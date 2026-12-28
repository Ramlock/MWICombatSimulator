// Gold cost of equipment changes, from the per-level market entries, with 4% market tax on every sale (design
// docs/proposals/what-if.md 1.1, 2.3).
// - Buy +N: the +N ask. A +N with no ask is "no seller", never priced from the bid.
// - Sell +M: the +M bid less 4% tax. No bid means "no buyer": the old item is kept and its value is not counted.
// - Upgrade own +M to +N: buy +N and sell +M.
// - The Philosopher's Mirror is not priced, for now: his words, 2026-11-14, "drop philo mirrors entirely _for now_" and "we include
//   philo-mirrors if/when we include self-enhancing". A level nobody sells has no price, so it is never offered.

import { isUntaxed } from '../../src/unitPrice.mjs';

export const MARKET_TAX = 0.04; // the engine's number too: engine.mjs re-exports it
export const TAX_LABEL = 'after 4% market tax';
// The game's highest enhancement level: src/combatsimulator/data/enhancementLevelTotalBonusMultiplierTable.json has +0 to +20.
export const MAX_ENHANCEMENT = 20;

// Value of one dropped unit. Pre-tax: Toolasha's panel "hybrid" valuation, asks, and a container the expected value of its contents, which already
// carry their market tax. After tax: the same, with 4% off every other market sale; Coin is not taxed, and a Cowbell's price, when the player
// counts one, has its bag's tax off it already (src/unitPrice.mjs). Every Node tool that values a drop goes through here. lootMap: openableLootDropMap.json.
export function dropValueOf(prices, hrid, lootMap) {
    const ask = (h) => (h === '/items/coin' ? 1 : prices[h]?.ask > 0 ? prices[h].ask : 0), net = (h) => ask(h) * (isUntaxed(h) ? 1 : 1 - MARKET_TAX);
    if (lootMap[hrid]) {
        let ev = 0;
        for (const d of lootMap[hrid]) if (d.dropRate > 0) ev += (d.minCount + d.maxCount) / 2 * d.dropRate * net(d.itemHrid);
        return { pre: ev, post: ev };
    }
    return { pre: ask(hrid), post: net(hrid) };
}

// loadMarket (the file read) is in node-shell.mjs: this file has no file access, so the search core can use it in any shell.

export function makePricer(market) {
    const entry = (hrid, lvl) => market[hrid]?.[String(lvl)];

    // { cost, path: 'market' }; cost Infinity = no seller.
    function buy(hrid, lvl) {
        const ask = entry(hrid, lvl)?.a;
        return { cost: ask > 0 ? ask : Infinity, path: 'market' };
    }

    function sell(hrid, lvl) {
        const bid = entry(hrid, lvl)?.b;
        return bid > 0 ? { value: bid * (1 - MARKET_TAX), bid } : { value: 0, bid: -1, noBuyer: true };
    }

    // Own +from -> +to, to > from.
    function upgrade(hrid, from, to) {
        const b = buy(hrid, to), s = sell(hrid, from);
        return finish({ cost: b.cost - s.value, path: 'buy, sell old', noBuyer: !!s.noBuyer }, to);
    }

    // Own `fromHrid` +from -> buy `toHrid` +to, sell the old. fromHrid null: an empty slot, nothing to sell (cost = the buy price).
    function swap(fromHrid, from, toHrid, to) {
        const b = buy(toHrid, to), s = fromHrid ? sell(fromHrid, from) : { value: 0 };
        return finish({ cost: b.cost - s.value, path: fromHrid ? 'buy, sell old' : 'buy', noBuyer: !!s.noBuyer }, to);
    }

    function finish(r, to) {
        const out = { ...r, to, known: Number.isFinite(r.cost) };
        if (!out.known) out.note = 'no seller';
        if (r.noBuyer) out.note = (out.note ? out.note + '; ' : '') + 'old item has no buyer, kept, not counted';
        return out;
    }

    // The levels 0 to MAX_ENHANCEMENT of an item that the market lists with a seller (an ask), lowest first: the levels that have a price.
    function listedLevels(hrid) {
        const out = [];
        for (let l = 0; l <= MAX_ENHANCEMENT; l++) if (entry(hrid, l)?.a > 0) out.push(l);
        return out;
    }

    return { buy, sell, upgrade, swap, listedLevels };
}

// ---- One purchase per slot ----
// The changes of one search are bought together, so a later change to a slot already changed replaces the earlier one: the earlier item is never
// bought, never resold, and the slot is one purchase from the item the player owns to the last item picked.
// A purchase: { from: { item, level } | null (the item owned; null = an empty slot), to: { item, level }, cost (buy `to`, sell `from`), path, note (the price path) }.
// The search keeps one per changed slot, by '<player>:<slot>' (bookPurchases).

// The price of putting `to` in a slot that now shows `worn` (null = empty). `bought`: the slot's purchase so far, none when the worn item is one the
// player owns. With one, the price is the difference between the two whole purchases:
//   cost       what the change adds to the slot's purchase (below 0 when the new item is the cheaper one);
//   spend      what it adds to the player's spending, where a purchase that frees Coin counts 0 (budgets.mjs spendOf);
//   purchase   the slot's whole purchase with this change in it;
//   insteadOf  the purchases it replaces, [{ item, level, cost }].
export function slotPrice(pricer, bought, worn, to) {
    const from = bought ? bought.from : worn, back = from && from.item === to.item && from.level === to.level;
    const whole = back ? { cost: 0, path: 'owned', to: to.level, known: true } : pricer.swap(from?.item ?? null, from?.level ?? 0, to.item, to.level);
    const purchase = { from, to, cost: whole.cost, path: whole.path, note: whole.note ?? '' };
    if (!bought) return { ...whole, purchase };
    return { ...whole, cost: whole.cost - bought.cost, spend: Math.max(whole.cost, 0) - Math.max(bought.cost, 0), purchase, insteadOf: [{ ...bought.to, cost: bought.cost }] };
}

// The levels of one other item offered for one slot, as changes with their price: every one that costs Coin, and of those that cost nothing or free Coin the
// highest alone. A lower level of the same item never gains more, and the search ranks free changes by their gain, never by the Coin they free.
export function highestFree(swaps) {
    const level = (c) => c.ops[0].level, top = Math.max(...swaps.filter((c) => c.cost.cost <= 0).map(level));
    return swaps.filter((c) => c.cost.cost > 0 || level(c) === top);
}

// The price of wearing an item the player already owns in the slots `keys`: nothing to buy, and what the search bought for those slots is not bought
// after all. {} when it bought nothing there.
export function ownedInstead(purchases, keys) {
    const dropped = keys.map((k) => purchases[k]).filter(Boolean);
    if (!dropped.length) return {};
    const cost = dropped.reduce((a, d) => a - Math.max(d.cost, 0), 0);
    return { cost, spend: cost, insteadOf: dropped.map((d) => ({ ...d.to, cost: d.cost })) };
}

// The purchases once the change `m` is taken: a bought item's slot holds its purchase, an owned item's slots hold none.
export function bookPurchases(purchases, m) {
    const out = { ...purchases };
    if (m.kind === 'owned') for (const g of m.groups) delete out[g];
    else if (m.cost.purchase) out[`${m.player}:${m.slot}`] = m.cost.purchase;
    return out;
}

// His words, 2026-11-14: "I think this limitation needs to go away, try every level. Most will fail fast on cost anyway." With no
// --max-up and no --swap-levels, the levels offered are the levels the market sells.

// The levels an owned +from is offered at as an upgrade: +from+1 to +from+maxUp (one with no ask has no price and is listed apart as
// "no seller", as before), then, when allListed (no --max-up given), every higher level the market sells.
export function upgradeLevels(pricer, hrid, from, maxUp, allListed) {
    const out = [];
    for (let d = 1; d <= maxUp && from + d <= MAX_ENHANCEMENT; d++) out.push(from + d);
    if (allListed) for (const l of pricer.listedLevels(hrid)) if (l > from + maxUp) out.push(l);
    return out;
}

// The levels a swapped-in item is offered at. allListed false (--swap-levels given): the given ones ('same' = the worn item's
// level; an empty slot has none, so 0), as before. allListed true: every level of the new item the market sells.
export function swapLevelsOf(pricer, hrid, worn, levels, allListed) {
    if (allListed) return pricer.listedLevels(hrid);
    return [...new Set(worn == null ? [0] : levels.map((x) => (x === 'same' ? worn : Number(x))))];
}
