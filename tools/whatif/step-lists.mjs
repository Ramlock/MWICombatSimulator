// The full list of changes of every step of the search, each with the reason it left (docs/codebase/whatif-runner.md, "The changes of every step").
// result.changes keeps one entry per change, its latest; a step's own reasons are gone from it once the next step races the same change again. This keeps the
// step's entries as its races go (the screen and the greedy steps; not the foods, the drinks or the budget groups) and hands them over once, when the step ends:
// `write` ({ stage, changes, unfinished? }), one line of <out>/changes.jsonl in the Node shell. No I/O here, and nothing the search chooses from.
//   changes      rounds.mjs changeEntry's entries, with `taken: true` on what joined the setup, `goesOn` (is it in the next step's race) on the others of a step that took something
//   unfinished   the step was stopped: its changes as its last finished round left them
export const isStep = (stage) => stage === 'screen' || /^greedy step \d+$/.test(String(stage));

// Figures to 6 digits: a step has up to some 600 changes, and nobody reads the rest of a double.
const short = (key, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v);

export function createStepLists(write = () => {}) {
    let stage = null, entries = new Map(), refused = new Map();
    const clear = () => { stage = null; entries = new Map(); refused = new Map(); };
    return {
        // The entries of one finished round. A step that races again after a failed check goes on under the same stage: a change that left in between keeps its last entry.
        round(at, list) {
            if (!isStep(at)) return;
            if (at !== stage) { entries = new Map(); refused = new Map(); stage = at; }
            for (const e of list) entries.set(e.id, e);
        },
        // A change its pick check left out: `slow` pays back past the limit, any other ending did not confirm its gain. Kept aside, since the round it falls in is recorded after it.
        refuse(id, ending) { refused.set(id, ending === 'slow' ? 'overPayback' : 'refuted'); },
        // The step's end: `taken` the ids that joined, `next` the ids of the next step's race (null: there is none). Nothing raced since the last end: nothing to write.
        end({ taken = [], next = null, unfinished = false } = {}) {
            if (!stage || !entries.size) return clear();
            const joined = new Set(taken);
            const changes = [...entries.values()].map((e) => {
                if (joined.has(e.id)) return { ...e, state: 'taken', why: null, taken: true };
                const out = refused.has(e.id) ? { ...e, state: refused.get(e.id), why: null } : e;
                return next ? { ...out, goesOn: next.has(e.id) } : out;
            });
            write(JSON.parse(JSON.stringify({ stage, ...(unfinished ? { unfinished: true } : {}), changes }, short)));
            clear();
        },
    };
}

// The kept lists by stage, from the lines of changes.jsonl. A resumed search replays its steps and writes them again: the later line of a step stands, but the list
// of a step stopped halfway never takes the place of its whole one.
export function stepLists(lines) {
    const by = new Map();
    for (const l of lines) if (l && isStep(l.stage) && Array.isArray(l.changes) && !(l.unfinished && by.has(l.stage) && !by.get(l.stage).unfinished)) by.set(l.stage, l);
    return by;
}
