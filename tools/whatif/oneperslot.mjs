// One row per equipment slot (docs/codebase/whatif-runner.md, "One row per slot"): the search picks step by step, and what its result shows and applies is
// one purchase per slot. A later pick on a slot already changed joins the earlier row: that row goes from the item the player owns to the last item picked,
// priced once, in the earlier row's place. Any player, any slot, any number of times, a change of level or of item.
// Only equipment: an ability, a house room or any other change keeps its own row (its cost is already only what it adds). Pure functions: core.mjs hands
// the steps as taken, the setups and the readings, and measures again the rows whose setup underneath changed (needsReading).
const GEAR = new Set(['enhance', 'equip', 'unequip']);
export const isGear = (ops) => !!ops?.length && ops.every((o) => GEAR.has(o.op));
const short = (h) => h.split('/').pop();
const itemAt = (setups, p, slot) => { const e = setups.find((s) => s.name === p)?.player.equipment.find((x) => x.itemLocationHrid === '/item_locations/' + slot); return e ? { item: e.itemHrid, level: e.enhancementLevel ?? 0 } : null; };
const same = (a, b) => (a?.item ?? null) === (b?.item ?? null) && (a?.level ?? null) === (b?.level ?? null);

// The slots `slots` of player `p` taken from the item owned (`from`) to the item picked last (`to`), as changes of the result: one per slot that ends with
// another item, each { player, slot, kind, desc, ops, cost, spend, costPath, note }. A slot that is only emptied (a two-hand weapon's hands) goes with the first of the others.
function changesOf(p, slots, from, to, purchases, kind) {
    const out = [], emptied = [];
    for (const slot of slots) {
        const a = itemAt(from, p, slot), b = itemAt(to, p, slot);
        if (same(a, b)) continue;
        if (!b) { emptied.push({ op: 'unequip', player: p, slot }); continue; }
        const level = a && a.item === b.item, bought = purchases[`${p}:${slot}`], cost = bought?.cost ?? 0;
        out.push({
            player: p, slot, kind: bought ? 'equip' : kind, id: `${p}:${slot}=${bought ? '' : 'own:'}${short(b.item)}+${b.level}`,
            desc: `${p} ${slot} ${a ? `${short(a.item)} +${a.level}` : 'empty'} -> ${level ? '' : (bought ? '' : 'owned ') + short(b.item) + ' '}+${b.level}`,
            ops: [level ? { op: 'enhance', player: p, slot, delta: b.level - a.level } : { op: 'equip', player: p, slot, item: b.item, level: b.level }],
            cost, spend: Math.max(cost, 0), costPath: bought ? bought.path ?? '' : 'owned', note: bought?.note ?? '',
        });
    }
    if (emptied.length && out.length) out[0].ops = [...emptied, ...out[0].ops];
    return out;
}

// The steps as taken -> the rows. `log`: one entry per step, { ops, purchases (after the step, prices.mjs bookPurchases), members: [{ ops, player, kind, desc,
// id, cost, spend, costPath, note, reading }] }, where `reading` is the member's own gain on top of what stood under it. Returns, in order,
// { step (the row's own step, 0 the first), steps (every step it stands for), merged, parts: [{ changes, readings, player }] }.
export function rowsOf(log, setups0, applyOps) {
    let rows = [], before = setups0;
    for (const [i, entry] of log.entries()) {
        const after = applyOps(before, entry.ops), row = { step: i, steps: [i], merged: false, parts: [] };
        for (const m of entry.members) {
            const slots = isGear(m.ops) ? [...new Set(m.ops.map((o) => o.slot))].filter((s) => !same(itemAt(before, m.player, s), itemAt(after, m.player, s))) : [];
            const part = { player: m.player, slots, changes: [m], readings: [m.reading] };
            const over = [...rows, row].flatMap((r) => r.parts.filter((x) => x.player === m.player && x.slots.some((s) => slots.includes(s))).map((x) => ({ r, x })));
            if (!over.length) { row.parts.push(part); continue; }
            const all = [...new Set([...over.flatMap(({ x }) => x.slots), ...slots])], [{ r: first, x: place }] = over;
            const joined = { player: m.player, slots: all, changes: changesOf(m.player, all, setups0, after, entry.purchases, m.kind), readings: [...over.flatMap(({ x }) => x.readings), m.reading] };
            for (const { r, x } of over) { if (x !== place) r.parts = r.parts.filter((y) => y !== x); r.merged = true; }
            first.parts = joined.changes.length ? first.parts.map((x) => (x === place ? joined : x)) : first.parts.filter((x) => x !== place);
            first.steps = [...new Set([...over.flatMap(({ r }) => r.steps), ...first.steps, i])].sort((a, b) => a - b);
        }
        rows = [...rows, row].filter((r) => r.parts.length);
        before = after;
    }
    return rows;
}

export const rowOps = (row) => row.parts.flatMap((p) => p.changes.flatMap((c) => c.ops));

// Readings added up: what a row is shown with until it is measured again (each was measured on top of the ones before it), its error the root of the sum of the squares.
export function addUp(readings) {
    const list = readings.filter(Boolean), sum = (k) => list.reduce((a, r) => a + (r[k] ?? 0), 0), root = (k) => Math.sqrt(list.reduce((a, r) => a + (r[k] ?? 0) ** 2, 0));
    const net = list.length > 0 && list.every((r) => Number.isFinite(r.buyerNet));
    const fewest = (k) => { const all = list.map((r) => r[k]); return all.length && all.every(Number.isFinite) ? Math.min(...all) : undefined; }; // (the range of a sum: at the fewest runs of its parts)
    return { gain: sum('gain'), se: root('se'), df: fewest('df'), ...(net ? { buyerNet: sum('buyerNet'), buyerNetSe: root('buyerNetSe'), buyerNetDf: fewest('buyerNetDf') } : {}) };
}

// The rows as the result carries them (result.steps). `steps`: the steps as taken; `n`: the party's size; `paybackDays(cost, net)`; `readingOf(index)`: a
// row's new reading (freshRead's shape, `buyers` with several buyers, `marginals` one per change), null until it is measured; `stale(index)`: the setup under the row is not the one it
// was measured on, or the row is another change now. A row that is neither is its step as it was, with the running cost of the rows.
export function resultRows(rows, steps, { n, paybackDays, readingOf, stale, zero }) {
    let spent = { ...zero };
    return rows.map((row, i) => {
        const was = steps[row.step], changes = row.parts.flatMap((p) => p.changes);
        for (const c of changes) spent = { ...spent, [c.player]: (spent[c.player] ?? 0) + c.spend };
        const running = { runningCost: Object.values(spent).reduce((a, x) => a + x, 0), runningSpend: { ...spent } };
        if (!stale(i)) return { ...was, ...running };
        const fresh = readingOf(i), f = fresh ?? addUp(row.parts.flatMap((p) => p.readings)), cost = changes.reduce((a, c) => a + c.cost, 0), players = [...new Set(changes.map((c) => c.player))];
        const figures = { gain: f.gain, se: f.se, df: f.df, gainPerUser: f.gain / n, sePerUser: f.se / n, ...(f.buyerNet !== undefined ? { buyerNet: f.buyerNet, buyerNetSe: f.buyerNetSe, buyerNetDf: f.buyerNetDf } : {}) };
        const marks = { ...(row.merged ? { mergedFrom: row.steps.map((s) => s + 1) } : {}), ...(fresh ? { fresh, accepted: fresh.accepted } : { accepted: true, pending: true }), ...(row.steps.some((s) => steps[s].acceptedAsIs) ? { acceptedAsIs: true } : {}) };
        const payback = f.buyerNet !== undefined ? paybackDays(cost, f.buyerNet) : null;
        if (changes.length === 1) {
            // The buyer's split of a single row (core.mjs row): the party's loot per player, and what the change does to the buyer's own supplies.
            const c = changes[0], split = f.buyerNet !== undefined ? { sharedGainPerUser: f.gain / n, sharedSePerUser: f.se / n, ownSuppliesPerDay: f.gain / n - f.buyerNet, paybackOwn: payback } : {};
            return { ...split, id: c.id, player: c.player, kind: c.kind, owner: c.owner, ops: c.ops, desc: c.desc, ...figures, cost, costPath: c.costPath, note: c.note, ...(c.costBound ? { costBound: c.costBound } : {}), ...(c.shrineSplit ? { shrineSplit: c.shrineSplit } : {}), payback, ...marks, ...running };
        }
        // Several changes: a set accepted together, each buyer's own net and payback, the row showing the longest (core.mjs takeStep).
        const by = (p) => fresh?.buyers?.[p] ?? addUp(row.parts.filter((x) => x.player === p).flatMap((x) => x.readings));
        const buyers = f.buyerNet === undefined ? null : Object.fromEntries(players.map((p) => { const b = by(p), own = changes.filter((c) => c.player === p).reduce((a, c) => a + c.spend, 0); return [p, { buyerNet: b.buyerNet, buyerNetSe: b.buyerNetSe, buyerNetDf: b.buyerNetDf, cost: own, payback: own > 0 && b.buyerNet > 0 ? paybackDays(own, b.buyerNet) : null }]; }));
        const binding = buyers && Object.entries(buyers).reduce((a, e) => (!a || (e[1].payback ?? -1) > (a[1].payback ?? -1) ? e : a), null);
        const mark = (r) => (r ? { gainPerUser: r.gain / n, sePerUser: r.se / n, df: r.df, ...(r.buyerNet !== undefined ? { buyerNet: r.buyerNet, buyerNetSe: r.buyerNetSe, buyerNetDf: r.buyerNetDf } : {}), seeds: r.seeds } : null);
        return { id: changes.map((c) => c.id).sort().join(' + '), player: players.length === 1 ? players[0] : null, players, ops: changes.flatMap((c) => c.ops), desc: changes.map((c) => c.desc).join(' + '), ...figures, cost,
            ...(binding ? { buyerNet: binding[1].buyerNet, buyerNetSe: binding[1].buyerNetSe, buyerNetDf: binding[1].buyerNetDf, payer: binding[0], buyers } : {}), payback: binding ? binding[1].payback : null, kind: 'set', costPath: changes.map((c) => c.costPath).filter(Boolean).join(' + '), note: '',
            members: changes.map((c, j) => ({ id: c.id, desc: c.desc, player: c.player, cost: c.cost, kind: c.kind, costPath: c.costPath, note: c.note, marginal: mark(fresh?.marginals?.[j]) })), ...marks, ...running };
    });
}
