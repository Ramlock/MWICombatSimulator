// The runs and simulated hours each stage of a what-if search has made, over all its races and over a stop and a resume: the Runs and Sim. hours of a row of
// Search progress. Pure.
// A run's record says which stage made it (`made`: [[stage, hours], ...], one entry each time the run was made, a longer one after a shorter one), so a resumed
// search knows from its first message what every stage had, whatever its replay asks for again: runs made ahead of a round and never asked for, and the runs of a
// round a button ended, count too. A run made outside a stage (a winner's check) has no entry.
// A record from before `made`, and one of another search (`shared`), count for the stage that takes them from the record, the first time (take).
export function createStageRuns() {
    const made = new Map(), taken = new Map(), records = new Map(), takenHours = new Map(); // made: every run a stage made; taken: the untagged ones it took; records: run id -> its `made`
    const add = (to, stage, h, n = 1) => { const s = to.get(stage) ?? { runs: 0, hours: 0 }; to.set(stage, { runs: s.runs + n, hours: s.hours + h }); };
    const none = { runs: 0, hours: 0 };
    const held = new Map(); // what the record held at the start
    return {
        // A record the store held. Two records of one id are one run at two lengths: the later one's list holds the earlier one's.
        load(id, rec) {
            if (!Array.isArray(rec.made) || rec.shared) return;
            const was = records.get(id) ?? [];
            if (rec.made.length <= was.length) return;
            records.set(id, rec.made);
            for (const [stage, h] of rec.made.slice(was.length)) { add(made, stage, h); add(held, stage, h); }
        },
        // A run of `h` hours has been made for `stage` (null: for none): what its record says (its `made`), or undefined.
        land(id, stage, h) {
            if (stage) { records.set(id, [...(records.get(id) ?? []), [stage, h]]); add(made, stage, h); }
            return records.get(id);
        },
        // `stage` asks for a run of `h` hours the record held.
        take(id, stage, h) {
            const had = takenHours.get(id) ?? 0;
            if (!stage || records.has(id) || h <= had) return;
            takenHours.set(id, h);
            add(taken, stage, h - had, had ? 0 : 1);
        },
        of(stage) { const a = made.get(stage) ?? none, b = taken.get(stage) ?? none; return { runs: a.runs + b.runs, hours: a.hours + b.hours }; },
        // Of those, the ones kept from before the stop.
        keptOf: (stage) => (held.get(stage)?.runs ?? 0) + (taken.get(stage)?.runs ?? 0),
    };
}
