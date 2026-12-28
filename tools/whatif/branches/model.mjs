// The tree of a What-if search as data (docs/codebase/whatif-branches.md): the setup, then one column per step with what joined it, what is still weighed against it
// or lost it closely, and how many were ruled out. Shaping only: every figure is one the search saved (rounds.jsonl, the report, changes.jsonl); the one thing
// added up here is a branch's total over its steps (wholeOf). Pure: no I/O, no words.
import { lastRuns } from '../../../src/whatif/history.mjs';
import { hasFigure } from '../../../src/whatif/figure.mjs';
import { halfOf } from '../../../src/whatif/panel.mjs';
import { tMult } from '../rounds.mjs';
import { isStep } from '../step-lists.mjs';

export const CLOSE = 4; // the most changes drawn as "close behind" in a step that is over; the others are in its list
export const WEIGHED = 8; // the most drawn as still being weighed in the step that runs
const COVERAGE = 0.99;

export const stageOf = (i) => (i === 0 ? 'screen' : `greedy step ${i}`);
const indexOf = (stage) => (stage === 'screen' ? 0 : Number(String(stage).split(' ').pop()));
const fig = (v, pm) => (Number.isFinite(v) ? { v, pm: Number.isFinite(pm) ? pm : null } : null);
const marginOf = (se, seeds) => (Number.isFinite(se) && seeds >= 2 ? tMult(COVERAGE, seeds - 1) * se : null);

// The search's own order inside a step: what costs nothing first, by its gain, then the shorter payback; a change with no payback last.
const deciding = (c) => (c.net ?? c.gain)?.v ?? -Infinity;
const byOrder = (a, b) => (a.cost > 0) - (b.cost > 0) || (a.cost > 0 ? (a.payback ?? Infinity) - (b.payback ?? Infinity) : 0) || deciding(b) - deciding(a);
const clearGain = (c) => [c.net ?? c.gain, c.gain ?? c.net].every((f) => f && f.v > 0 && !(f.pm >= f.v));
// What a change is about, from its id ("<player>:<slot>=<item>+<level>", "<player>:house:<room>+<n>"): a search saved without its lists does not say which changes went on,
// but another level or item for what just joined never did.
export const aboutOf = (id) => String(id).split(/[=+]/)[0];

const cardOfRow = (r) => ({ id: r.id, player: r.player ?? null, desc: [r.desc], cost: r.cost, payback: r.payback ?? null, status: r.status,
    gain: hasFigure(r) ? fig(r.reading, halfOf(r.low, r.high)) : null, net: hasFigure(r) ? fig(r.buyerNet, halfOf(r.netLow, r.netHigh)) : null });
const cardOfEntry = (e) => ({ id: e.id, player: e.player ?? null, desc: [e.desc], cost: e.cost, payback: e.payback?.v ?? null, status: e.state, gain: e.party ?? null, net: e.buyer ?? null });
// A step that joined: its reading on fresh runs, the one that decided; a pick the player accepted as it was has the search's own figure, with the error it saved.
function cardOfStep(s) {
    const f = s.fresh ?? s, seeds = s.fresh?.seeds ?? null, m = (se) => (seeds ? marginOf(se, seeds) : null);
    const several = Array.isArray(s.members), net = several || s.fresh?.buyerNet === undefined ? [s.buyerNet, s.buyerNetSe] : [s.fresh.buyerNet, s.fresh.buyerNetSe];
    return { id: s.id, ids: several ? s.members.map((x) => x.id) : [s.id], player: s.player ?? null, desc: several ? s.members.map((x) => x.desc) : [s.desc], cost: s.cost, status: 'taken',
        payback: !several && s.cost > 0 && net[0] > 0 ? s.cost / net[0] : s.payback ?? null, gain: fig(f.gainPerUser, m(f.sePerUser)), net: fig(net[0], m(net[1])), nets: Object.values(s.buyers ?? {}).map((b) => b.buyerNet), asIs: s.acceptedAsIs === true };
}

// A branch whole: its steps up to here and, for a change still weighed, that change on top. The gain is the sum of theirs, its margin the root of the squares of
// theirs; the payback is the whole cost over what the buyers gain a day. null when a part has no figure of its own.
export function wholeOf(cards) {
    const netOf = (c) => (c.nets?.length ? c.nets.reduce((a, x) => a + x, 0) : (c.net ?? c.gain)?.v);
    const gains = cards.map((c) => c.gain), cost = cards.reduce((a, c) => a + (c.cost ?? 0), 0), net = cards.reduce((a, c) => a + netOf(c), 0);
    if (gains.some((g) => !g)) return null;
    return { gain: fig(gains.reduce((a, g) => a + g.v, 0), gains.every((g) => g.pm !== null) ? Math.hypot(...gains.map((g) => g.pm)) : null), cost, payback: cost > 0 && net > 0 ? cost / net : null };
}

// search: { state: 'running' | 'stopped' | 'done' | 'error', progress, result (the report, whole or so far), rounds (round records), first (a provisional first look, or null), lists (step-lists.mjs stepLists) }
// Returns { state, goal, elapsed, root: { perUser (the setup as it came, before the foods and drinks: the search saves no figure of it with them), stocked (it picked some) }, columns: [{ index, stage, status, cards: [...], more, ruled, kept }] }
//   status  taken | deciding | checking | stopped | none (the race after the last step: nothing more joined)
//   cards   the best on top: kind 'taken' (joined), 'weighed' (measured against the setup so far) or 'close' (lost, and was not ruled out; one the next step does not race is in the list); `lead` on the best weighed one, `goesOn` (true, or null: not known) on a close one, `whole` (wholeOf)
//   ruled   how many more the step ruled out; more: how many are still in and not drawn; kept: the step's full list is on disk
export function branchModel({ state, progress = null, result = null, rounds = [], first = null, lists = new Map() }) {
    const steps = result?.steps ?? [], runs = lastRuns(rounds), at = new Map(runs.map((r) => [r.stage, r.records]));
    if (first?.provisional && !at.has(first.stage)) at.set(first.stage, [first]);
    const seen = [...at.keys()].filter(isStep).map(indexOf), count = Math.max(steps.length, ...seen.map((i) => i + 1), 0);
    const idsIn = (i) => { const l = lists.get(stageOf(i)); return new Set([...(l?.changes ?? []).map((e) => e.id), ...(at.get(stageOf(i)) ?? []).flatMap((r) => r.pools.flatMap((p) => p.leaders.map((x) => x.id)))]); };
    const columns = [], branch = [];
    for (let i = 0; i < count; i++) {
        const stage = stageOf(i), records = at.get(stage) ?? [], last = records[records.length - 1] ?? null, list = lists.get(stage) ?? null, step = steps[i] ? cardOfStep(steps[i]) : null;
        const live = !step && i === count - 1 && state !== 'done';
        const status = step ? 'taken' : !live ? 'none' : state !== 'running' ? 'stopped' : progress?.checkingStage === stage ? 'checking' : 'deciding';
        const c = last?.candidates ?? {}, outs = (c.out ?? 0) + (c.refuted ?? 0) + (c.near ?? 0), ins = (c.contending ?? 0) + (c.paused ?? 0);
        const cards = [];
        let ruled = outs, more = 0;
        if (step) cards.push({ ...step, kind: 'taken', whole: wholeOf([...branch, step]) });
        if (live) {
            // The budget groups of a set that does not fit race after the step's own round: they are what is left to decide.
            const groups = at.get(stage + ' groups'), rows = (groups ? groups[groups.length - 1] : last)?.pools.flatMap((p) => p.leaders) ?? [];
            const standing = rows.filter((r) => !['refuted', 'near', 'waiting'].includes(r.status)).map(cardOfRow).sort(byOrder);
            for (const [j, x] of standing.slice(0, WEIGHED).entries()) cards.push({ ...x, kind: 'weighed', lead: j === 0 && !!(x.net ?? x.gain), whole: branch.length ? wholeOf([...branch, x]) : null });
            more = groups ? 0 : Math.max(0, ins - cards.length);
        } else {
            const joined = new Set(step?.ids ?? []), about = new Set((step?.ids ?? []).map(aboutOf));
            // Every change the step measured: from its own list when it was kept, else those that were ever among its leaders, each at its last figure.
            const latest = new Map();
            for (const r of records) for (const p of r.pools) for (const x of p.leaders) if (hasFigure(x) || x.status === 'refuted') latest.set(x.id, x);
            const lost = list ? list.changes.filter((e) => !e.taken && e.goesOn !== false && (['leader', 'contending', 'paused'].includes(e.state) || ['beaten', 'tied'].includes(e.why?.out))).map((e) => ({ ...cardOfEntry(e), goesOn: e.goesOn ?? null }))
                : [...latest.values()].filter((x) => !joined.has(x.id) && !about.has(aboutOf(x.id)) && !['refuted', 'near', 'books'].includes(x.status)).map((x) => ({ ...cardOfRow(x), goesOn: i + 1 < count && idsIn(i + 1).has(x.id) ? true : null }));
            const close = lost.filter(clearGain).sort(byOrder).slice(0, CLOSE);
            cards.push(...close.map((x) => ({ ...x, kind: 'close' })));
            const all = list ? list.changes.filter((e) => !e.taken).length : Math.max(0, outs + ins - joined.size);
            ruled = Math.max(0, all - close.length);
        }
        if (step) branch.push(step);
        columns.push({ index: i, stage, status, cards, more, ruled, kept: !!list });
    }
    return { state, goal: result?.goal ?? rounds[0]?.goal ?? 'profit', elapsed: progress?.elapsedSeconds ?? null, root: { perUser: result?.basePerUser ?? null, stocked: (result?.baselineOps?.length ?? 0) > 0 }, columns };
}
