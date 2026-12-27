// One phase of a budget level, as the main thread and every worker run it: take the next chunk from the shared counter until none is
// left. The control words live in a shared Int32Array (CTL).
export const PHASE = Object.freeze({ SORT: 0, UNLOCKED: 1, LOCKED: 2, END: 9 });
export const CTL = Object.freeze({ EPOCH: 0, PHASE: 1, LEVEL: 2, NEXT: 3, DONE: 4, SIZE: 8 });
export const KEY_CHUNK = 64, STATE_CHUNK = 256;

export function runShare(kernel, ctx, ctl, phase) {
    const L = Atomics.load(ctl, CTL.LEVEL);
    if (phase === PHASE.SORT) {
        const nK = ctx.nK;
        for (;;) { const k0 = Atomics.add(ctl, CTL.NEXT, KEY_CHUNK); if (k0 >= nK) break; kernel.sortRange(L, k0, Math.min(nK, k0 + KEY_CHUNK)); }
        return;
    }
    const list = phase === PHASE.UNLOCKED ? ctx.unl : ctx.lck, n = list.length;
    for (;;) { const i0 = Atomics.add(ctl, CTL.NEXT, STATE_CHUNK); if (i0 >= n) break; kernel.statesRange(L, list, i0, Math.min(n, i0 + STATE_CHUNK)); }
}
