// The values around a trigger change join the race that is about to pick it (core.mjs race(); docs/codebase/whatif-runner.md, "Nearby trigger values"). They join
// at that moment and not from the start: only the winner's surroundings are worth runs, and until then nobody knows which change that is. Pure.
import { joinTriggerDesc } from './triggers.mjs';

// One local value `l` (triggers.mjs localCands, built on the base with `c` applied) as a change of its own against the base `c` is measured against: a trigger op
// carries the owner's whole list, so its ops stand as they are; the words go from the base's value, and the id names every term that moved.
export function besideOf(c, l) {
    const at = (id) => id.slice(id.indexOf(':', id.indexOf(':trig:') + 6) + 1), step = at(l.id), term = step.slice(0, step.indexOf('=') + 1);
    const moved = [...at(c.id).split('~').filter((x) => !x.startsWith(term)), step].join('~');
    return { ...l, id: l.id.slice(0, l.id.length - step.length) + moved, desc: joinTriggerDesc(c.desc, l.desc), beside: c };
}

// Whether the values around `c` are still to be tried: for a trigger change of the search's own, and for a value that joined beside one only when it beat that one
// (or that one failed its check). One that is merely tied with it is on level ground, where a further step is worth less than the tie width.
export const triesNearby = (c) => c?.kind === 'trigger' && (!c.beside || c.beside.out === 'beaten' || !!c.beside.refuted);

// The changes that wait for the values that joined: they have more runs than the one with the fewest, so they get none until it has caught up.
export function waitsForNearby(todo) {
    const joined = todo.filter((c) => c.beside);
    if (!joined.length) return () => false;
    const fewest = Math.min(...joined.map((c) => c.k));
    return (c) => c.k > fewest;
}
