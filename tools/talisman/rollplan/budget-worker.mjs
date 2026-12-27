// A worker thread of budget.mjs: takes the shares of each phase (sort the keys, the unlocked states, the locked states) of every level
// of one solve, handed out through a shared counter, until the main thread ends the solve.
import { parentPort } from 'node:worker_threads';
import { makeKernel } from './budget-kernel.mjs';
import { PHASE, CTL, runShare } from './budget-phase.mjs';

parentPort.on('message', (msg) => {
    const { ctx, ctl, epoch } = msg, kernel = makeKernel(ctx);
    parentPort.postMessage('ready');
    let seen = epoch;
    for (;;) {
        Atomics.wait(ctl, CTL.EPOCH, seen);
        seen = Atomics.load(ctl, CTL.EPOCH);
        const phase = Atomics.load(ctl, CTL.PHASE);
        if (phase === PHASE.END) break;
        runShare(kernel, ctx, ctl, phase);
        Atomics.add(ctl, CTL.DONE, 1);
        Atomics.notify(ctl, CTL.DONE);
    }
    globalThis.gc?.();
    parentPort.postMessage('ended');
});
