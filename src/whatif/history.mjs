// The history of a what-if search as the chart reads it: the finished round records (the runner's `rounds`, one per round, the lines of `rounds.jsonl`) grouped by
// stage and pool, and within a pool by candidate, so the chart is those records side by side. Data shaping only: every figure is a field of a record (the core
// computed it), nothing is estimated here. A live search and a finished one (read from its file) go through this one function.
import { figureSeeds, hasFigure, isRough } from './figure.mjs';

// The record fields the pool's table is sorted by, by the pool's sort column (`sortedBy`, or `sortPending` while the pool still keeps build order). Which column
// a pool sorts by is the core's choice (`sortRows` in tools/whatif/core.mjs); this table only says where that column's figure and range sit in a row.
// `better`: which direction is the better one (a payback is better the shorter it is; the chart then draws the best at the top).
const COLUMNS = {
    buyerNet: { value: 'buyerNet', low: 'netLow', high: 'netHigh', better: 'higher' },
    reading: { value: 'reading', low: 'low', high: 'high', better: 'higher' },
    behind: { value: 'behind', low: 'behindLow', high: 'behindHigh', better: 'higher' }, // how far a whole loadout stands behind the best one (0), in a race at one common level
    gain: { value: 'value', low: 'low', high: 'high', better: 'higher' }, // a part that is no race (tools/whatif/rowfigures.mjs): a gain,
    figure: { value: 'value', low: 'low', high: 'high', better: 'higher' }, // or the setup's own figure
    payback: { value: 'payback', low: 'paybackLow', high: 'paybackHigh', better: 'lower' },
};
export const columnOf = (col) => COLUMNS[col] ?? COLUMNS.reading;
// What the chart of a paid pool shows, whose table is sorted by payback: the buyer's gain (the default) or the payback days. The window's switch over that chart picks one
// (chartView.mjs); every other pool's chart shows the column its table is sorted by.
export const PAID_COLS = ['buyerNet', 'payback'];

// The player's limit (the smallest gain worth showing, a record's `limit`) as a level of a pool's chart: { low, high }, the same value twice for one player, the lowest and
// the highest of the players' limits in a pool they share. null when the record has none, or when the chart's axis is not the figure the limit is measured in.
function limitOn(rec, player, cols) {
    if (cols.value !== (rec?.goal === 'profit' ? 'buyerNet' : 'reading')) return null;
    const by = rec.limit?.by ?? {}, values = (player !== null ? [by[player]] : Object.values(by)).filter((v) => Number.isFinite(v) && v > 0);
    return values.length ? { low: Math.min(...values), high: Math.max(...values) } : null;
}

// The records of one search as one history, the stages in the order they first appeared. A stage races again after a failed check, from round 1, under the next
// race number (`race`): its races stay, one after the other, their rounds counted on. A resumed search replays its races from round 1 under the numbers they had,
// appending to the same file: a record takes the place of its own race's from that round on, and of the stage's later races. Records from before the race number
// count as one race, so of those a stage run again keeps its last run alone.
export function lastRuns(records) {
    const order = [], byStage = new Map();
    for (const r of Array.isArray(records) ? records : []) {
        if (!r || typeof r.stage !== 'string' || !Number.isFinite(r.round) || !Array.isArray(r.pools) || r.provisional) continue;
        if (!byStage.has(r.stage)) { order.push(r.stage); byStage.set(r.stage, []); }
        const race = r.race ?? 0;
        byStage.set(r.stage, [...byStage.get(r.stage).filter((x) => (x.race ?? 0) < race || ((x.race ?? 0) === race && x.round < r.round)), r]);
    }
    return order.map((stage) => {
        let before = 0, last = null; // the rounds of the stage's races before this record's
        return { stage, records: byStage.get(stage).map((r) => {
            if (last && (last.race ?? 0) !== (r.race ?? 0)) before += last.round;
            last = r;
            return before ? { ...r, round: before + r.round } : r;
        }) };
    });
}

// One row's point on its pool's chart, from its first run on, or null when the row has no figure to draw (no run yet, or no value). `rough`: figure.mjs isRough (a hollow mark).
function pointOf(row, round, cols) {
    if (!hasFigure(row)) return null;
    const value = row[cols.value];
    if (!Number.isFinite(value)) return null;
    const low = row[cols.low], high = row[cols.high];
    // A payback range with no upper end (the buyer's gain's low end is not above 0: no payback at that end) is open-ended: `openHigh`, the chart lets it run off the edge.
    const openHigh = cols.better === 'lower' && Number.isFinite(low) && !Number.isFinite(high);
    return { round, value, low: Number.isFinite(low) ? low : null, high: Number.isFinite(high) ? high : null, openHigh, seeds: figureSeeds(row) ?? null, aside: row.status === 'paused', rough: isRough(row) };
}

// stages: [{ stage, rounds, pools: [{ key, player, kind, col, paid, noPayback, better, limit, lines, toBeat, latest, latestRound, part (of a row without rounds: its figures side by side) }] }]
//   lines: one per candidate that was among the pool's leaders in some round: { id, desc, player, points: [{ round, value, low, high, openHigh, seeds, aside, rough }],
//          rank (1-based in the latest round, null when not among its leaders), inLatest, lastRound }; the points are the rounds where the candidate had a figure.
//   col: the column drawn; paid: the table is sorted by payback, so `paidCol` picked it (the ranks stay the table's); noPayback: the latest leaders with a figure and no payback, on a payback chart.
//   old: a race of whole loadouts whose rows carry no distance to the best one (an older runner's): nothing to draw.
//   limit: the player's limit on this axis in the latest round, { low, high }, or null (limitOn).
//   toBeat (none in a part that is no race, nor when the chart's column is not the one the table is sorted by: that race does not rank by it): [{ round, value }] per round, the lowest lower end among the leaders that have a firm figure (a rough one is drawn and sets no line; so are a change stopped at the run limit, status 'near', and one tied with the best, 'tied', which are no leaders) (for a payback, the highest upper end: the worse end).
//   latest: the latest round's leaders in the table's order: { id, rank, prev (the position in the round before, null when new or not given), value, low, high, openHigh, aside, rough, near, tied }.
//   tied: how many changes the latest round has as about as good as the best, and by what: { n, by: 'profit' | 'figure' (within 1 % of the player's own profit, of the figure on another goal) | 'runs' (a dungeon: not told apart after its runs) }, or null.
// `firstLook`: the provisional record of the round being run (the first look at a stage's round 1, `provisional: true`), or null. A stage that has no finished round
// yet gets its pools from it, with no lines and `firstLook: true`: the chart shows the first look as bars only (an empty frame while no change has a run). A stage with finished rounds ignores it.
// `running`: the stage that runs now, or null. A pool of any other stage whose changes all went out keeps the last round that had some (lastListed), for its chart as for its list (listRound).
export function buildHistory(records, { firstLook = null, paidCol = PAID_COLS[0], running = null } = {}) {
    const stages = lastRuns(records).map(({ stage, records: recs }) => {
        const keys = [];
        for (const r of recs) for (const p of r.pools) if (!keys.includes(p.key)) keys.push(p.key);
        const last = recs[recs.length - 1];
        return { stage, ...(last.part ? { part: true } : {}), rounds: last.round, firstRound: recs[0].round, lastRound: last.round, firstLook: false, pools: keys.map((key) => ({ ...poolHistory(key, recs, paidCol, stage !== running), ...(last.part ? { part: true } : {}) })) };
    });
    if (firstLook && firstLook.provisional === true && typeof firstLook.stage === 'string' && Array.isArray(firstLook.pools) && !stages.some((s) => s.stage === firstLook.stage)) {
        stages.push({ stage: firstLook.stage, rounds: 0, firstRound: firstLook.round, lastRound: 0, firstLook: true, pools: firstLook.pools.map((p) => poolHistory(p.key, [{ ...firstLook, provisional: false }], paidCol)) });
    }
    return { stages };
}

const inIt = (p) => (p?.leaders || []).some((l) => l.status !== 'refuted');
// Of a pool's entries, one per round in order ([{ r: the record, p: the pool in it }]), the last with a change still in it, else the last.
const lastListed = (list) => list.filter((x) => inIt(x.p)).pop() ?? list[list.length - 1];
// The record the list of a stage that no longer runs is drawn from: its last round's, with every pool the stage had as it last held a change. A pool from a round before the last one says so
// (`from`, its round) and has nothing in the running. `over`: nothing in it is measured any more. Null with no record. records: the search's; own(stage): whether a record is of the stage.
export function listRound(records, own) {
    const stages = lastRuns(records.filter((r) => own(r.stage))), stage = stages[stages.length - 1];
    if (!stage) return null;
    const recs = stage.records, last = recs[recs.length - 1], keys = [...new Set(recs.flatMap((r) => r.pools.map((p) => p.key)))];
    const pools = keys.map((key) => {
        const { r, p } = lastListed(recs.map((r) => ({ r, p: r.pools.find((q) => q.key === key) })).filter((x) => x.p));
        return r === last ? p : { ...p, contending: 0, paused: 0, from: r.round };
    });
    // A character's changes leave the race when it has its pick, and the record still counts them: the list's head counts what its pools do.
    const sum = (k) => pools.reduce((a, p) => a + (p[k] ?? 0), 0);
    return { ...last, over: true, pools, ...(last.candidates && pools.some((p) => p.from) ? { candidates: { ...last.candidates, contending: sum('contending'), paused: sum('paused') } } : {}) };
}

function poolHistory(key, recs, paidCol, over = false) {
    const text = String(key), at = text.lastIndexOf(':'), player = at >= 0 ? text.slice(0, at) : null, kind = at >= 0 ? text.slice(at + 1) : text;
    const withPool = recs.map((r) => ({ r, p: r.pools.find((q) => q.key === key) })).filter((x) => x.p);
    const sorted = withPool.map((x) => x.p.sortedBy ?? x.p.sortPending).filter(Boolean).pop() ?? 'reading', behind = /^loadout /.test(recs[0].stage) && !recs[0].part, paid = !behind && sorted === 'payback', col = behind ? 'behind' : paid && PAID_COLS.includes(paidCol) ? paidCol : sorted, cols = columnOf(col);
    const lines = new Map(), toBeat = [];
    for (const { r, p } of withPool) {
        const lows = [];
        for (const row of p.leaders || []) {
            if (row.status === 'refuted') continue;
            let line = lines.get(row.id);
            if (!line) lines.set(row.id, line = { id: row.id, desc: row.desc, player: row.player ?? null, points: [], rank: null, inLatest: false, lastRound: r.round });
            const pt = pointOf(row, r.round, cols);
            line.lastRound = r.round;
            if (pt) {
                line.points.push(pt);
                const worse = cols.better === 'lower' ? (pt.openHigh ? null : pt.high) : pt.low;
                if (Number.isFinite(worse) && !['near', 'tied'].includes(row.status) && !pt.rough) lows.push(worse);
            }
        }
        if (lows.length && col === sorted && !r.part) toBeat.push({ round: r.round, value: cols.better === 'lower' ? Math.max(...lows) : Math.min(...lows) });
    }
    const lastRec = over ? lastListed(withPool) : withPool[withPool.length - 1], latestRound = lastRec ? lastRec.r.round : null;
    const latestRows = (lastRec?.p.leaders || []).filter((row) => row.status !== 'refuted');
    const latest = latestRows.map((row, i) => {
        const line = lines.get(row.id), pt = pointOf(row, latestRound, cols);
        line.rank = i + 1; line.inLatest = true;
        return { id: row.id, rank: i + 1, prev: Number.isFinite(row.prev) ? row.prev : null, value: pt?.value ?? null, low: pt?.low ?? null, high: pt?.high ?? null, openHigh: pt?.openHigh ?? false, aside: pt?.aside ?? row.status === 'paused', rough: pt?.rough ?? false, near: row.status === 'near', tied: row.status === 'tied' };
    });
    // A change whose gain is 0 or less has a figure and no payback: the payback chart cannot draw it, and says how many there are.
    const noPayback = col === 'payback' ? latestRows.filter((row) => hasFigure(row) && !Number.isFinite(row.payback)).length : 0;
    const nTied = lastRec?.p.tied ?? 0, tied = nTied > 0 ? { n: nTied, by: latestRows.some((row) => row.tiedBy === 'runs') ? 'runs' : lastRec.r.goal === 'profit' ? 'profit' : 'figure' } : null;
    // Leaders with a figure and none behind the best: a runner from before that figure sent them. There is nothing to draw, and the window says to download it again.
    const old = behind && latestRows.some(hasFigure) && !latestRows.some((row) => Number.isFinite(row.behind));
    return { key, player, kind, col, ...(old ? { old: true } : {}), paid, noPayback, better: cols.better, limit: limitOn(lastRec?.r, player, cols), tied, lines: [...lines.values()].filter((l) => l.points.length), toBeat, latest, latestRound };
}
