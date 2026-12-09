// Savings and Coin per day: the exact plan when the player has savings S to put into talismans at once and Coin per day I from then on.
//
// The objective is the solver's (solver.mjs): H x (profit per day of what the slot ends on) - Coin spent, with a finite income also
// discounted by 1/H per day and the profit earned while waiting counted. Coin on hand b enters the state, on a lattice of g Coin (every
// price is a whole number of steps, so the lattice is exact). A move the player can pay for is paid at once and lowers b; one that costs
// more than b waits for the income, (c - b) / I days, and leaves b = 0, where the plan is the income-only one (solveValues with that
// income, the proposal's option 1). With no income a move above b cannot be made. Every priced move lowers b and the one free move
// (removing the lock) goes from a locked state to an unlocked one at the same b, so level L = b / g needs only the levels below it:
// one pass per level, no iteration. A level needs the Wn - 1 levels below it (the dearest move's steps), kept in a ring. One pass up to
// S gives the exact answer for every savings amount from 0 to S.
//
// Within a level the states do not depend on each other (unlocked ones first, then locked), so each level is split across worker
// threads (budget-worker.mjs; every core, never a limit), sharing every array.
//
//   S = 0 with I > 0 is the income-only plan; I = 0 is a pure budget; S large is the plan with unlimited Coin (solveValues).
import os from 'node:os';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { solveValues, evaluate, MOVE } from './solver.mjs';
import { makeKernel } from './budget-kernel.mjs';
import { PHASE, CTL, runShare } from './budget-phase.mjs';

const alloc = (Ctor, n) => new Ctor(new SharedArrayBuffer(Math.max(1, n) * Ctor.BYTES_PER_ELEMENT));
const memo = new WeakMap();
// a shared copy of a model's array, made once per array
const share = (src) => { let a = memo.get(src); if (!a) { a = alloc(src.constructor, src.length); a.set(src); memo.set(src, a); } return a; };
const sharedOf = (Ctor, src) => { const a = alloc(Ctor, src.length); a.set(src); return a; };

// Worker threads for the level passes: one per core but the main thread's, which takes its share too.
export function makePool(n = os.availableParallelism() - 1) {
    const workers = Array.from({ length: Math.max(0, n) }, () => new Worker(new URL('./budget-worker.mjs', import.meta.url)));
    return { workers, size: workers.length, close: () => Promise.all(workers.map((w) => w.terminate())) };
}

const keyPrice = (mp, move) => (move === MOVE.REFORGING ? mp.reforging : move === MOVE.RESHAPING ? mp.reshaping : move === MOVE.FOCUS ? mp.focus : move === MOVE.MUTATION ? mp.mutation : mp.create);

// The flattened outcome lists of a model's keys (once per set of draw odds).
function flatKeys(model) {
    let f = memo.get(model.keyLists);
    if (f) return f;
    const nK = model.nK, kOff = alloc(Int32Array, nK + 1);
    for (let k = 0; k < nK; k++) kOff[k + 1] = kOff[k] + model.keyLists[k].idx.length;
    const total = kOff[nK], kIdx = alloc(Int32Array, total), kP = alloc(Float64Array, total);
    for (let k = 0; k < nK; k++) { kIdx.set(model.keyLists[k].idx, kOff[k]); kP.set(model.keyLists[k].p, kOff[k]); }
    f = { kOff, kIdx, kP, total };
    memo.set(model.keyLists, f);
    return f;
}

// solveBudget(model, mp, H, opts) -> { fresh: { V, P, X, T, created } per level, base, capture, keep, ms, ... }
//   opts.income  Coin per day (0: savings only)            opts.g        lattice step (default 10,000)
//   opts.levels  how many levels, b = 0 .. (levels - 1) g  opts.flow     profit per day of each state (default model.profit)
//   opts.stop    H x flow by default: the value of stopping, before what the later slots add
//   opts.ends    the later slots: { endId (per state), V, P, X, T (Float64Array, per end and level: end * levels + L) }
//   opts.skip    no talisman on this slot: { V, P, X, T } per level (default: nothing, 0)
//   opts.pool    a makePool() (default: this thread alone)   opts.capture  levels whose values are copied out ({ V, P, X, T })
//   opts.keep    keep every level's values (Float32, levels x states) for a forward pass
//   opts.base    the income-only plan at b = 0, when already solved ({ sol, ev })
export async function solveBudget(model, mp, H, opts = {}) {
    const t0 = Date.now();
    const { nS, nK, nF } = model, I = opts.income ?? 0, g = opts.g ?? 1e4, levels = opts.levels;
    if (!(levels >= 1)) throw new Error('levels must be at least 1');
    if (!(I >= 0) || !Number.isFinite(I)) throw new Error('income must be a finite number >= 0 (unlimited Coin is solveValues)');
    // a price in lattice steps; one above every level is never paid from savings (capped at `levels`, so the ring stays small)
    const unit = (c) => {
        const u = Math.round(c / g);
        if (u >= 1 && Math.abs(u * g - c) <= 1e-9 * Math.max(1, c)) return Math.min(u, levels);
        if (!opts.roundUp) throw new Error(`price ${c} is not a whole number of lattice steps of ${g}`);
        return Math.min(levels, Math.max(1, Math.ceil(c / g - 1e-9)));
    };
    const keys = flatKeys(model), { kOff, kIdx, kP, total } = keys;
    const kU = alloc(Int32Array, nK), kC = alloc(Float64Array, nK), kDis = alloc(Uint8Array, nK);
    for (let k = 0; k < nK; k++) {
        kC[k] = keyPrice(mp, model.keyMove[k]); kU[k] = unit(kC[k]);
        kDis[k] = model.focusOk && model.keyFocus[k] >= 0 && !model.focusOk[model.keyFocus[k]] ? 1 : 0;
    }
    const cUpg = sharedOf(Float64Array, mp.upgrade), uUpg = sharedOf(Int32Array, mp.upgrade.map((c) => (c > 0 ? unit(c) : 0)));
    const uBind = unit(mp.bind), uMut = unit(mp.mutation), uAtt = unit(mp.attunement), uExc = unit(mp.exchange);
    const Wn = Math.max(uBind, uMut, uAtt, uExc, ...uUpg, ...kU) + 1;
    const flow = opts.flow ?? model.profit;
    const flowH = alloc(Float64Array, nS), stopV = alloc(Float64Array, nS), stopP = sharedOf(Float64Array, flow);
    for (let s = 0; s < nS; s++) { flowH[s] = H * flow[s]; stopV[s] = opts.stop ? opts.stop[s] : H * flow[s]; }
    const ends = opts.ends ?? null;
    const endId = ends ? sharedOf(Int32Array, ends.endId) : null;
    const contV = ends ? sharedOf(Float64Array, ends.V) : null, contP = ends ? sharedOf(Float64Array, ends.P) : null;
    const contX = ends ? sharedOf(Float64Array, ends.X) : null, contT = ends ? sharedOf(Float64Array, ends.T) : null;

    // the income-only plan at b = 0: its values, every state's expectations, and each key's outcomes sorted by its values
    let base = null;
    const V0 = alloc(Float64Array, nS), P0 = alloc(Float64Array, nS), X0 = alloc(Float64Array, nS), T0 = alloc(Float64Array, nS);
    const s0 = ['V', 'P', 'PV', 'PP', 'PX', 'PT'].map(() => alloc(Float64Array, I > 0 ? total : 0));
    const tb = Date.now();
    if (I > 0) {
        const c0 = (arr, s) => (ends ? arr[ends.endId[s] * levels] : 0);
        const stop0 = Float64Array.from({ length: nS }, (_, s) => stopV[s] + c0(ends?.V, s));
        base = opts.base ?? (() => {
            const sol = solveValues(model, mp, H, { income: I, flow, stop: stop0, tol: opts.baseTol ?? 1e-10, scratch: {} });
            const ev = evaluate(model, sol, { end: Float64Array.from({ length: nS }, (_, s) => flow[s] + c0(ends?.P, s)), endX: ends ? Float64Array.from({ length: nS }, (_, s) => c0(ends.X, s)) : null, endT: ends ? Float64Array.from({ length: nS }, (_, s) => c0(ends.T, s)) : null });
            return { sol, ev };
        })();
        const { sol, ev } = base;
        V0.set(sol.V); P0.set(ev.P); X0.set(ev.X); T0.set(ev.T);
        const [sv, sp, spv, spp, spx, spt] = s0;
        sv.set(sol.sX); sp.set(sol.cP); spv.set(sol.cPX);
        for (let k = 0; k < nK; k++) {
            let a = 0, b = 0, c = 0;
            for (let j = kOff[k]; j < kOff[k + 1]; j++) { const q = sol.cP[j] - (j > kOff[k] ? sol.cP[j - 1] : 0), y = sol.sIdx[j]; a += q * ev.P[y]; b += q * ev.X[y]; c += q * ev.T[y]; spp[j] = a; spx[j] = b; spt[j] = c; }
        }
    }
    const msBase = Date.now() - tb;

    let lists = memo.get(model.lock);
    if (!lists) {
        const u = [], l = [];
        for (let s = 0; s < nS; s++) (model.lock[s] < 0 ? u : l).push(s);
        lists = { unl: sharedOf(Int32Array, u), lck: sharedOf(Int32Array, l) };
        memo.set(model.lock, lists);
    }
    const ord = alloc(Int32Array, total);
    for (let k = 0; k < nK; k++) for (let j = kOff[k]; j < kOff[k + 1]; j++) ord[j] = j - kOff[k];
    const ring = () => alloc(Float64Array, Wn * nS), keep = opts.keep ? alloc(Float32Array, levels * nS) : null;
    const ctx = {
        nS, nK, nF, Wn, createKey: model.createKey, levels, H, I, g,
        nLines: share(model.nLines), unlockT: share(model.unlockT), refK: share(model.refK), reshK: share(model.reshK), focK: share(model.focK),
        upgOff: share(model.upg.off), upgA: share(model.upg.a), upgB: share(model.upg.b), bindOff: share(model.bind.off), bindA: share(model.bind.a),
        mutOff: share(model.mut.off), mutA: share(model.mut.a), mutB: share(model.mut.b), attOff: share(model.att.off), attA: share(model.att.a), attB: share(model.att.b),
        excOff: share(model.exc.off), excA: share(model.exc.a), excB: share(model.exc.b),
        kOff, kIdx, kP, kU, kC, kDis, cUpg, uUpg, cBind: mp.bind, uBind, cMut: mp.mutation, uMut, cAtt: mp.attunement, uAtt, cExc: mp.exchange, uExc,
        flowH, stopV, stopP, endId, contV, contP, contX, contT,
        V0, P0, X0, T0, s0V: s0[0], s0P: s0[1], s0PV: s0[2], s0PP: s0[3], s0PX: s0[4], s0PT: s0[5],
        RV: ring(), RP: ring(), RX: ring(), RT: ring(),
        ord, sV: alloc(Float64Array, total), cP: alloc(Float64Array, total), cPV: alloc(Float64Array, total), cPP: alloc(Float64Array, total), cPX: alloc(Float64Array, total), cPT: alloc(Float64Array, total),
        keep, unl: lists.unl, lck: lists.lck,
    };
    const kernel = makeKernel(ctx), ctl = alloc(Int32Array, CTL.SIZE), workers = opts.pool?.workers ?? [], nW = workers.length;
    if (nW) {
        const ready = workers.map((w) => once(w, 'message'));
        for (const w of workers) w.postMessage({ ctx, ctl, epoch: Atomics.load(ctl, CTL.EPOCH) });
        await Promise.all(ready);
    }
    const phase = (ph, L) => {
        Atomics.store(ctl, CTL.PHASE, ph); Atomics.store(ctl, CTL.LEVEL, L); Atomics.store(ctl, CTL.NEXT, 0); Atomics.store(ctl, CTL.DONE, 0);
        Atomics.add(ctl, CTL.EPOCH, 1); Atomics.notify(ctl, CTL.EPOCH);
        runShare(kernel, ctx, ctl, ph);
        for (let d; (d = Atomics.load(ctl, CTL.DONE)) < nW;) Atomics.wait(ctl, CTL.DONE, d);
    };
    const fresh = { V: new Float64Array(levels), P: new Float64Array(levels), X: new Float64Array(levels), T: new Float64Array(levels), created: new Uint8Array(levels) };
    const capture = new Map(), want = new Set(opts.capture ?? []);
    const tp = Date.now();
    try {
        for (let L = 0; L < levels; L++) {
            phase(PHASE.SORT, L); phase(PHASE.UNLOCKED, L); phase(PHASE.LOCKED, L);
            const f = kernel.freshAt(L, opts.skip ?? null);
            fresh.V[L] = f[0]; fresh.P[L] = f[1]; fresh.X[L] = f[2]; fresh.T[L] = f[3]; fresh.created[L] = f[4];
            if (want.has(L)) { const o = (L % Wn) * nS, cp = (a) => Float64Array.from(a.subarray(o, o + nS)); capture.set(L, { V: cp(ctx.RV), P: cp(ctx.RP), X: cp(ctx.RX), T: cp(ctx.RT) }); }
            if (opts.onLevel) opts.onLevel(L, fresh, Date.now() - tp);
        }
    } finally {
        if (nW) {
            const ended = workers.map((w) => once(w, 'message'));
            Atomics.store(ctl, CTL.PHASE, PHASE.END); Atomics.add(ctl, CTL.EPOCH, 1); Atomics.notify(ctl, CTL.EPOCH);
            await Promise.all(ended);
        }
    }
    const msPass = Date.now() - tp;
    return {
        H, income: I, g, levels, Wn, threads: nW + 1, fresh, base, capture, keep,
        ms: { total: Date.now() - t0, base: msBase, pass: msPass, perLevel: msPass / levels }, rssMB: Math.round(process.memoryUsage().rss / 2 ** 20),
    };
}
