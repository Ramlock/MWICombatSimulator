// A run in level 95 gear, pure: no fs, no process, nothing run here. Every searched player wears the invented gear (topgear.mjs) at one enhancement, and the
// search that buys nothing runs on it again and again until it changes nothing, at most MAX_RUNS times; once per enhancement (GEAR_PLUS). The runner
// drives it (tools/whatif/runner/gear-job.mjs, the same driver as a run of places). Code doc: docs/codebase/whatif-gear.md.
//
// Why again: foods and drinks are chosen before abilities and triggers, so what a run chose later can change the best food.
import { topGear, GEAR_LEVEL } from './topgear.mjs';
import { applyOps } from '../../src/whatif/applyOps.mjs';

export const GEAR_PLUS = Object.freeze([5, 8]);
export const MAX_RUNS = 3;
export const GEAR_RECORD_VERSION = 1;
// The kinds of change that buy nothing.
export const FREE_LEVERS = Object.freeze(['foods', 'drinks', 'abilities', 'order', 'triggers']);
export const gearKey = (plus) => '+' + plus;
const COMBAT = '/action_types/combat';

// setups: the party as it stands; searched: the names that wear the gear (the others stay as they are); items: the item map of the request's rules.
// Throws { status: 400, noWeapon: [names] } when a searched player has no weapon.
export function newGearRecord({ id, goal, setups, searched, items, zone = null, tier = null, plus = GEAR_PLUS, levers = FREE_LEVERS, confirm = { seeds: 16, hours: 300, from: 10001 } }) {
    const wearing = setups.filter((s) => searched.includes(s.name));
    const rows = {}, noWeapon = new Set();
    for (const p of plus) {
        const by = wearing.map((s) => ({ name: s.name, ...topGear(s, items, p) }));
        for (const g of by) if (g.error) noWeapon.add(g.name);
        rows[gearKey(p)] = {
            plus: p, zone, tier, status: 'waiting', runs: [], total: null,
            gearOps: by.flatMap((g) => g.ops ?? []),
            players: Object.fromEntries(by.map((g) => [g.name, { wears: g.wears, raised: g.raised }])),
        };
    }
    if (noWeapon.size) throw Object.assign(new Error('no weapon: ' + [...noWeapon].join(', ')), { status: 400, noWeapon: [...noWeapon] });
    // What each of them eats and drinks as the party stands, so a reader of the record alone can say what a row ends with (foundIn).
    const eats = Object.fromEntries(wearing.map((s) => [s.name, { food: s.food?.[COMBAT] ?? [], drinks: s.drinks?.[COMBAT] ?? [] }]));
    return { version: GEAR_RECORD_VERSION, id, goal, level: GEAR_LEVEL, players: setups.length, eats, levers: FREE_LEVERS.filter((l) => levers.includes(l)), maxRuns: MAX_RUNS, confirm, zone, tier, order: plus.map(gearKey), rows };
}

// What a run changed for good: its changes when its confirmation, on runs of its own, measured a gain; else nothing, so a change that only looked good in
// the search is never carried on.
export const keptOps = (run) => (run.gain > 0 ? run.ops : []);
// The whole change of a row from the party as it stood: the gear, then every run's changes in order.
export const rowOps = (row) => [...row.gearOps, ...row.runs.flatMap(keptOps)];
// What a row found for one player so far: the foods and drinks the player ends with (item ids, empty slots left out), and how many abilities and triggers changed
// and whether the ability order did.
export function foundIn(record, row, name) {
    const ops = row.runs.flatMap(keptOps).filter((o) => o.player === name), of = (op) => ops.filter((o) => o.op === op);
    const base = record.eats?.[name] ?? { food: [], drinks: [] };
    const [after] = applyOps([{ name, food: { [COMBAT]: base.food }, drinks: { [COMBAT]: base.drinks } }], [...of('food'), ...of('drink')]);
    const ids = (list) => list.map((x) => x?.itemHrid).filter(Boolean);
    return {
        foods: ids(after.food[COMBAT]), drinks: ids(after.drinks[COMBAT]),
        abilities: new Set(of('ability').map((o) => o.index ?? o.replace)).size, order: of('abilityOrder').length > 0, triggers: new Set(of('trigger').map((o) => o.hrid)).size,
    };
}
const settled = (record, row) => row.runs.length > 0 && (row.runs.length >= record.maxRuns || !keptOps(row.runs.at(-1)).length);

// The run a row's total is measured on: the last one that changed something, whose confirmation already ran it; the first, on the bare gear, when none did.
export const measuredRun = (row) => row.runs.findLast((r) => keptOps(r).length) ?? row.runs[0] ?? null;

// The next step, from the record alone, in the driver's own step kinds (tools/whatif/runner/chain-job.mjs):
//   { kind: 'search', role: 'run', place: <row key>, run: n, levers, ops }   run n on the party with `ops` applied
//   { kind: 'close', role: 'run', place, searchId, ops }                     the row's total: `ops` on top of that search's own party
//   { kind: 'done' }
export function nextGearStep(record) {
    for (const key of record.order) {
        const row = record.rows[key];
        if (row.status === 'done') continue;
        if (!settled(record, row)) return { kind: 'search', role: 'run', place: key, run: row.runs.length + 1, levers: record.levers, ops: rowOps(row) };
        const last = measuredRun(row);
        return { kind: 'close', role: 'run', place: key, searchId: last.id, ops: keptOps(last) };
    }
    return { kind: 'done' };
}

export function foldGearStep(record0, step, outcome) {
    const record = structuredClone(record0);
    if (step.kind === 'search') {
        const row = record.rows[step.place];
        row.runs.push({ ...outcome });
        row.status = 'running';
    } else if (step.kind === 'close') {
        const row = record.rows[step.place];
        row.total = outcome; row.ops = rowOps(row); row.status = 'done';
        row.changed = keptOps(row.runs.at(-1)).length > 0; // the last allowed run still changed something
    }
    return record;
}
