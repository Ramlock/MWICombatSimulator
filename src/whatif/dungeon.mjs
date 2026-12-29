// What a dungeon run is worth, and what a what-if search reads from a dungeon (docs/codebase/whatif-dungeons.md). Pure: the game maps and the prices
// are handed in, so the engine tools (tools/whatif/engine.mjs), the search core (tools/whatif/core.mjs) and the page read one set of rules.
//
// The rules, per player and completed run (a failed run costs no key and gives nothing; no monster loot is counted):
//   - the dungeon's own rewardDropTable (actionDetailMap.json), each entry at dropRate + dropRatePerDifficultyTier x tier, held in 0..1;
//   - an entry that needs a key to open (itemDetailMap openKeyItemHrid: the chest, and the refinement chest, which takes a chest key of its own) is
//     opened: its contents (openableLootDropMap.json) are the drops, and it costs one of its keys. It is left shut, for 0, when its key costs more
//     than what is in it, and only when everything in it has a price: an unknown price never makes a chest worthless;
//   - one entry key (dungeonInfo.keyItemHrid);
//   - a token is worth its best trade in the game's Dungeon Shop (dungeonShopItemDetailMap.json): the item's price over the tokens it takes.

export const TOKEN_VALUES = ['shop', 'zero']; // how the search counts tokens: at the best shop trade (the default), or as 0
export const DUNGEON_GOALS = ['runs', 'tokens']; // the goals only a dungeon has, beside 'profit' and 'exp'
// A party passes a tier when at most this share of its runs fails; one with more is searched for what gets it there first.
export const FAILED_RUNS_LIMIT = 0.05;
// Up to this share of finished runs a party is ranked by the mean wave it reaches: with hardly a run finished, its profit says nothing about which change helps.
export const WAVE_SHARE = 0.05;

// The dungeon an action is ({ hrid, maxTier, maxPartySize, info }), or null for any other place.
export function dungeonOf(action) {
    const z = action?.combatZoneInfo;
    if (!z?.isDungeon) return null;
    return { hrid: action.hrid, maxTier: action.maxDifficulty, maxPartySize: action.maxPartySize, info: z.dungeonInfo };
}

const meanCount = (d) => (d.minCount + d.maxCount) / 2;
const rateAt = (d, tier) => Math.min(1, Math.max(0, d.dropRate + (d.dropRatePerDifficultyTier ?? 0) * tier));

// What one completed run gives one player on average, and the keys it takes: { drops, keys, shut }, drops and keys each a Map itemHrid -> count, shut
// the chests not worth their key. valueOf(itemHrid): one item sold, after tax, or null with no price known; keyCost(itemHrid): one key bought, or null.
export function runRewards(dungeon, tier, { items, openables, valueOf, keyCost }) {
    const drops = new Map(), keys = new Map(), shut = [];
    const add = (map, hrid, n) => { if (n > 0) map.set(hrid, (map.get(hrid) ?? 0) + n); };
    add(keys, dungeon.info.keyItemHrid, 1);
    for (const r of dungeon.info.rewardDropTable ?? []) {
        const n = rateAt(r, tier) * meanCount(r), key = items[r.itemHrid]?.openKeyItemHrid;
        if (!key || !openables[r.itemHrid]) { add(drops, r.itemHrid, n); continue; }
        const inside = openables[r.itemHrid].map((c) => ({ hrid: c.itemHrid, n: rateAt(c, 0) * meanCount(c), value: valueOf(c.itemHrid) }));
        if (keyCost(key) !== null && inside.every((c) => c.value !== null) && inside.reduce((a, c) => a + c.n * c.value, 0) < keyCost(key)) { if (n > 0) shut.push(r.itemHrid); continue; }
        add(keys, key, n);
        for (const c of inside) add(drops, c.hrid, n * c.n);
    }
    return { drops, keys, shut };
}

// A dungeon token: a currency other than coin.
export const isToken = (items, hrid) => hrid !== '/items/coin' && items[hrid]?.categoryHrid === '/item_categories/currency';

// The best trade of one token in the shop: { price (before tax, per token), itemHrid, count }, or null when the shop data has no priced trade for it.
// unitPrice(itemHrid): the item's market price before tax, 0 when it has none (a cape is never priced, so it is never the trade).
export function tokenTrade(token, shop, unitPrice) {
    let best = null;
    for (const s of Object.values(shop)) {
        if (s.costs?.length !== 1 || s.costs[0].itemHrid !== token) continue;
        const price = unitPrice(s.itemHrid) / s.costs[0].count;
        if (price > 0 && (!best || price > best.price)) best = { price, itemHrid: s.itemHrid, count: s.costs[0].count };
    }
    return best;
}

// ---- Reading a dungeon's checkpoints (engine.mjs metrics: `dungeon` on the checkpoint, tokenValuePerDay and keysPerDay per player and party) ----

// The same checkpoint with its tokens worth 0. The stored runs always hold the tokens at their shop trade, so the setting needs no new run.
export function tokensAtZero(cp, tax) {
    if (!cp.dungeon || cp.dungeon.tokensAtZero) return cp;
    const less = (p) => { const post = p.tokenValuePerDay, pre = post / (1 - tax); return { ...p, incomePerDay: p.incomePerDay - pre, profitPerDay: p.profitPerDay - pre, profitAfterTaxPerDay: p.profitAfterTaxPerDay - post }; };
    return { ...cp, party: less(cp.party), players: Object.fromEntries(Object.entries(cp.players).map(([n, p]) => [n, less(p)])), dungeon: { ...cp.dungeon, tokensAtZero: true } };
}

// The party figure of a goal at one checkpoint. Everyone in the party gets a run's chest and tokens, so both dungeon goals are party totals:
// divided by the party's size they read as completed runs an hour, and one player's token value a day.
export function goalFigure(cp, goal) {
    if (goal === 'exp') return cp.party.expPerHour;
    if (goal === 'runs') return cp.dungeon.completedPerHour * Object.keys(cp.players).length;
    if (goal === 'tokens') return cp.party.tokenValuePerDay;
    if (goal === 'wave') return (cp.dungeon.wave ?? 0) * Object.keys(cp.players).length; // no goal to ask for: what a failing party is ranked by (measureOf)
    return cp.party.profitAfterTaxPerDay;
}

// How a setup's runs went, over its checkpoints: { share (of finished runs, 0 when none ended), wave (the mean one) }.
export function runsOf(cps) {
    const ended = cps.reduce((a, cp) => a + cp.dungeon.completed + cp.dungeon.failed, 0);
    if (!ended) return { share: 0, wave: 0 };
    return { share: cps.reduce((a, cp) => a + cp.dungeon.completed, 0) / ended, wave: cps.reduce((a, cp) => a + (cp.dungeon.wave ?? 0) * (cp.dungeon.completed + cp.dungeon.failed), 0) / ended };
}
// What a stage ranks its rows by: 'wave' while the last row that would go on finishes WAVE_SHARE of its runs or fewer, else the search's own goal. EXP is paid for
// every wave, in a failed run too, so it always ranks by itself. pools: [{ rows: [{ share, wave }], keep }], one per place in the result that is decided on its own.
export function measureOf(goal, pools) {
    if (goal === 'exp') return goal;
    const last = ({ rows, keep }) => [...rows].sort((a, b) => b.wave - a.wave)[Math.min(keep, rows.length) - 1];
    return pools.some((p) => p.rows.length && last(p).share <= WAVE_SHARE) ? 'wave' : goal;
}

// One figure from a list with one value per seed: { v, pm }, the mean and its margin at the caller's coverage (tOf(df): the t multiplier; none with one seed).
function figOf(xs, tOf) {
    const k = xs.length, v = xs.reduce((a, x) => a + x, 0) / k;
    return { v, pm: k > 1 ? tOf(k - 1) * Math.sqrt(xs.reduce((a, x) => a + (x - v) ** 2, 0) / (k - 1) / k) : null };
}
// How a party's runs go: the completed runs an hour, the failed share and the mean wave reached (a completed run counts as one wave more than the dungeon has:
// lastWave + 1), one checkpoint per seed. The last two are of all the runs (not the mean of the seeds' figures), their margins from the seeds' own; null when no run ended.
export function runFigures(cps, tOf) {
    const runsOf = (cp) => cp.dungeon.completed + cp.dungeon.failed, ended = cps.filter((cp) => cp.dungeon.failedShare !== null), runs = ended.reduce((a, cp) => a + runsOf(cp), 0);
    const ofRuns = (f) => (ended.length ? { v: ended.reduce((a, cp) => a + f(cp) * runsOf(cp), 0) / runs, pm: ended.length === cps.length ? figOf(cps.map(f), tOf).pm : null } : null);
    return { completedPerHour: figOf(cps.map((cp) => cp.dungeon.completedPerHour), tOf), failedShare: ofRuns((cp) => cp.dungeon.failedShare), wave: ofRuns((cp) => cp.dungeon.wave), lastWave: cps[0].dungeon.lastWave };
}

// The mean wave of runFigures as a player reads it: a completed run reached the last wave, not the one past it that the ranking counts, so the figure never
// names a wave the dungeon does not have. { v, pm, finished (every run completed) }, null when no run ended. The margin is the ranking's, a little wide here.
export function waveShown(f) {
    if (!f?.wave) return null;
    const done = 1 - (f.failedShare?.v ?? 1);
    return { v: Math.min(f.lastWave ?? Infinity, f.wave.v - done), pm: f.wave.pm, finished: done === 1 };
}

// The figures of a dungeon from its base runs, one checkpoint per seed: each { v, pm } (figOf).
export function dungeonFigures(cps, tOf) {
    const fig = (xs) => figOf(xs, tOf);
    const withTokens = (cp) => cp.party.profitAfterTaxPerDay + (cp.dungeon.tokensAtZero ? cp.party.tokenValuePerDay : 0);
    const sum = (f) => cps.reduce((a, cp) => a + f(cp), 0);
    return {
        seeds: cps.length, simHours: sum((cp) => cp.simHours), completed: sum((cp) => cp.dungeon.completed), failed: sum((cp) => cp.dungeon.failed), ...runFigures(cps, tOf),
        profitPerDay: fig(cps.map(withTokens)), profitTokensZeroPerDay: fig(cps.map((cp) => withTokens(cp) - cp.party.tokenValuePerDay)),
        tokenValuePerDay: fig(cps.map((cp) => cp.party.tokenValuePerDay)), expPerHour: fig(cps.map((cp) => cp.party.expPerHour)), deathsPerHour: fig(cps.map((cp) => cp.party.deathsPerHour)),
        perRun: cps[0].dungeon.perRun,
    };
}

// Why a search for profit is not started at all, before any run, or null. One finished run's keys against its chests, per player, at the search's own
// prices and token setting (perRun: engine.mjs dungeonRun). A faster party spends less food and drink a run, but the keys' price does not move: with
// keys that cost more than the chests are worth, no change can make the dungeon pay. Food and drink are left out on purpose: a party that loses Coin
// to them today is searched. A reward that could be sold and has no known price (perRun.unknown) may be worth anything, so it is never refused then.
// { reason: 'keys-over-chests', chests, keys, tokens }.
export function keysRefusal(perRun, goal, tokens = 'shop') {
    if (goal !== 'profit') return null;
    const { chests, keys, unknown } = keysAgainstChests(perRun, tokens);
    return keys > chests && !unknown.length ? { reason: 'keys-over-chests', chests, keys, tokens } : null;
}

// One finished run's chests and keys, in Coin per player, and the rewards with no known price that could still change the answer: with the tokens
// counted as 0, a token's price is no longer one of them.
export function keysAgainstChests(perRun, tokens = 'shop') {
    const zero = tokens === 'zero';
    return { chests: perRun.reward - (zero ? perRun.tokenValue : 0), keys: perRun.keysCost, unknown: (perRun.unknown ?? []).filter((h) => !(zero && h in perRun.tokens)) };
}

// Why a measured dungeon is not searched, or null: { reason: 'no-run' } (no run ended in the measured hours) or { reason: 'no-token-price', tokens } (the token
// goal with no shop trade known for the dungeon's token). A tier the party often fails is searched (measureOf); a result from before that has the reason 'failed-runs'.
export function refusalOf(figures, goal) {
    if (!figures.failedShare) return { reason: 'no-run' };
    if (goal === 'tokens' && figures.perRun.tokensUnpriced.length) return { reason: 'no-token-price', tokens: figures.perRun.tokensUnpriced };
    return null;
}
