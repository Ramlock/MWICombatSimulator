// The run queue of the what-if search (docs/codebase/whatif-runner.md, "Run queue"): one queue keeps every thread of the pool busy. Pure: no fs, no
// process; core.mjs ensure() is its only user.
// Two kinds of runs wait in it:
//   pending  the runs the next decision needs (want): always started first, in the order given; until() resolves once they are all in.
//   ahead    the runs of later rounds (setAhead), made one depth at a time and only when a thread has no pending run to take. They only fill the
//            run cache: nothing reads them until a decision asks for those seeds (core.mjs `asked`, readTaken).
// A task: { variant, seed, h, ... } (the pool's task); ahead tasks also carry `round`, the round they belong to. Its id is variant#seed@h.
//   run(task)        the pool's: resolves with the result, or null when the run was ended
//   drop(test)       the pool's: ends the runs in flight whose task passes `test`
//   onStart(task), onEnd(task, result, { ahead })   called at a run's start and end (result null: it was ended)
export const taskId = (t) => `${t.variant}#${t.seed}@${t.h}`;

export function createRunQueue({ run, drop, jobs, onStart = () => {}, onEnd = () => {} }) {
    let pending = new Map(); // id -> task: not started yet
    let queued = []; // ahead tasks not started yet, in order
    let plan = null, depth = 0; // plan: { depths, tasks(n) }, the source of the ahead tasks; depth: how many of its depths were taken
    let halted = () => false; // true: nothing new starts (a stop, the time limit, a stage button)
    let waiter = null, error = null, endedPending = 0;
    const flight = new Map(); // id -> { task, ahead }
    const pendingInFlight = () => { for (const f of flight.values()) if (!f.ahead) return true; return false; };
    const nextAhead = () => {
        while (!queued.length && plan && depth < plan.depths) queued = plan.tasks(++depth).filter((t) => !flight.has(taskId(t)));
        return queued.shift() ?? null;
    };
    function start(task, ahead) {
        const id = taskId(task), f = { task, ahead };
        flight.set(id, f);
        onStart(task);
        run(task).then((res) => {
            flight.delete(id);
            if (res === null && !f.ahead) endedPending++;
            onEnd(task, res, { ahead: f.ahead });
        }).catch((e) => { flight.delete(id); error ??= e; }).then(() => { pump(); settle(); });
    }
    function pump() {
        while (!error && flight.size < jobs && !halted()) {
            const first = pending.entries().next().value;
            if (first) { pending.delete(first[0]); start(first[1], false); continue; }
            const t = nextAhead();
            if (!t) return;
            start(t, true);
        }
    }
    function settle() {
        if (!waiter) return;
        if (!error && (pendingInFlight() || (pending.size && !halted()))) return;
        const w = waiter, left = pending.size;
        waiter = null; pending = new Map();
        if (error) w.reject(error); else w.resolve({ left, ended: endedPending });
    }
    return {
        // Installs the runs ahead of the decision being waited for, in place of the earlier ones (those not started are dropped; the runs in flight go on).
        // `keeps(task)` false: a run of a change that left; its runs in flight are ended, those not started never start. Returns how many of both there were.
        setAhead(next, keeps = () => true) {
            const gone = [...flight.values()].filter((f) => f.ahead && !keeps(f.task)), never = queued.filter((t) => !keeps(t)).length;
            queued = []; plan = next; depth = 0;
            if (gone.length) { const set = new Set(gone.map((f) => f.task)); drop((t) => set.has(t)); }
            return gone.length + never;
        },
        // Waits for `tasks`; one already in flight ahead is taken over, never run twice. Resolves { left, ended }: the tasks never started (halted) and those ended.
        until(tasks, isHalted) {
            halted = isHalted; endedPending = 0;
            for (const t of tasks) { const id = taskId(t), f = flight.get(id); if (f) f.ahead = false; else pending.set(id, t); }
            return new Promise((resolve, reject) => { waiter = { resolve, reject }; pump(); settle(); });
        },
        inFlight: (task) => flight.has(taskId(task)),
        // The furthest round a run in flight belongs to (0: none).
        furthest: () => Math.max(0, ...[...flight.values()].map((f) => (f.ahead ? f.task.round ?? 0 : 0))),
        // Ends every run in flight and drops everything that waits.
        clear() { queued = []; plan = null; if (flight.size) drop(); },
    };
}
