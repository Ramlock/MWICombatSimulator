// The work of one budget level (budget.mjs), shared by the main thread and the worker threads: every array lives in a
// SharedArrayBuffer, so each thread reads the levels below and writes its own share of the level being solved.
//
// Values at Coin on hand b = L x g, for every state s, kept in a ring of Wn levels (Wn - 1 = the most lattice steps a move costs):
//   RV value, RP expected profit per day of what it ends on, RX expected Coin still spent, RT expected days (finite income only).
// A move of price c = u steps is paid at once when u <= L (to level L - u, no time passes). When u > L and there is income I, the
// player waits (c - b) / I days, earning the talisman's profit, then pays and lands at b = 0, the income-only plan (V0, P0, X0, T0);
// with no income the move cannot be paid. A rejected reroll keeps the state, at the level it lands on.
//
// With keepV / keepM, every level's values (Float32) and decisions (one byte, DECIDE below) are kept for a forward pass (budget.mjs,
// playSlot).

// a decision in one byte: the move, the focus option or the bind target's place in the state's bind list, and WAIT when it is bought
// with the income (it then lands at b = 0)
export const DECIDE = Object.freeze({ STOP: 0, UNLOCK: 1, UPGRADE: 2, CREATE: 3, REFORGING: 4, RESHAPING: 5, MUTATION: 6, ATTUNEMENT: 7, EXCHANGE: 8, FOCUS: 16, BIND: 32, WAIT: 128 });
// a kept decision of state s as [solver MOVE, arg, bought with the income]; arg as in solveValues (the bind target, the key, or -1)
const MOVE_OF = [0, 1, 3, 10, 4, 5, 6, 7, 8]; // solver.mjs MOVE: STOP, UNLOCK, UPGRADE, CREATE, REFORGING, RESHAPING, MUTATION, ATTUNEMENT, EXCHANGE
export function decodeDecision(model, code, s) {
    const mv = code & 127, wait = (code & DECIDE.WAIT) !== 0;
    if (mv >= DECIDE.BIND) return [2, model.bind.a[model.bind.off[s] + mv - DECIDE.BIND], wait];
    if (mv >= DECIDE.FOCUS) return [9, model.focK[s * model.nF + mv - DECIDE.FOCUS], wait];
    const arg = mv === DECIDE.UNLOCK ? model.unlockT[s] : mv === DECIDE.CREATE ? model.createKey : mv === DECIDE.REFORGING ? model.refK[s] : mv === DECIDE.RESHAPING ? model.reshK[s] : -1;
    return [MOVE_OF[mv], arg, wait];
}

export function makeKernel(c) {
    const { nS, nF, Wn, createKey, levels, H, I, g } = c;
    const { nLines, unlockT, refK, reshK, focK, upgOff, upgA, upgB, bindOff, bindA, mutOff, mutA, mutB, attOff, attA, attB, excOff, excA, excB } = c;
    const { kOff, kIdx, kP, kU, kC, kDis, cUpg, uUpg, flowH, stopV, stopP, endId, contV, contP, contX, contT } = c;
    const { V0, P0, X0, T0, s0V, s0P, s0PV, s0PP, s0PX, s0PT, RV, RP, RX, RT, ord, sV, cP, cPV, cPP, cPX, cPT, keepV, keepM } = c;
    const { cBind, uBind, cMut, uMut, cAtt, uAtt, cExc, uExc } = c;
    const wait = I > 0, invIH = wait ? 1 / (I * H) : 0, perDay = wait ? 1 / I : 0;
    const eps = (v) => 1e-12 * Math.abs(v) + 1e-9;
    // outcomes of key k above v, on this level's sort (sV) or on the income-only plan's (s0V)
    const above = (k, v) => { let lo = kOff[k], hi = kOff[k + 1]; while (lo < hi) { const m = (lo + hi) >> 1; if (sV[m] > v) lo = m + 1; else hi = m; } return lo - kOff[k]; };
    const above0 = (k, v) => { let lo = kOff[k], hi = kOff[k + 1]; while (lo < hi) { const m = (lo + hi) >> 1; if (s0V[m] > v) lo = m + 1; else hi = m; } return lo - kOff[k]; };

    // each key's outcomes in descending value at the level its price leads to from L, with prefix sums of p, p V, p P, p X, p T;
    // each key keeps its last order (an insertion pass usually restores it, a full sort is the fallback)
    function sortRange(L, k0, k1) {
        for (let k = k0; k < k1; k++) {
            if (kDis[k] || kU[k] > L) continue;
            const lv = ((L - kU[k]) % Wn) * nS, o = kOff[k], n = kOff[k + 1] - o;
            let shifts = 8 * n;
            for (let j = 1; j < n && shifts >= 0; j++) {
                const i = ord[o + j], x = RV[lv + kIdx[o + i]];
                let q = j - 1;
                while (q >= 0 && RV[lv + kIdx[o + ord[o + q]]] < x) { ord[o + q + 1] = ord[o + q]; q--; }
                ord[o + q + 1] = i; shifts -= j - 1 - q;
            }
            if (shifts < 0) ord.set(Array.from(ord.subarray(o, o + n)).sort((a, b) => RV[lv + kIdx[o + b]] - RV[lv + kIdx[o + a]]), o);
            let sp = 0, spv = 0, spp = 0, spx = 0, spt = 0;
            for (let j = 0; j < n; j++) {
                const i = ord[o + j], y = lv + kIdx[o + i], q = kP[o + i], v = RV[y];
                sV[o + j] = v; sp += q; spv += q * v; spp += q * RP[y]; spx += q * RX[y]; spt += q * RT[y];
                cP[o + j] = sp; cPV[o + j] = spv; cPP[o + j] = spp; cPX[o + j] = spx; cPT[o + j] = spt;
            }
        }
    }

    // the states list[i0 .. i1) at level L
    function statesRange(L, list, i0, i1) {
        const r = (L % Wn) * nS, b = L * g;
        let bv = 0, bp = 0, bx = 0, bt = 0, bm = 0;
        const cand = (v, p, x, t, m) => { if (v > bv + eps(bv)) { bv = v; bp = p; bx = x; bt = t; bm = m; } };
        const W = DECIDE.WAIT;
        for (let i = i0; i < i1; i++) {
            const s = list[i], fl = flowH[s];
            if (endId) { const e = endId[s] * levels + L; bv = stopV[s] + contV[e]; bp = stopP[s] + contP[e]; bx = contX[e]; bt = contT[e]; }
            else { bv = stopV[s]; bp = stopP[s]; bx = 0; bt = 0; }
            bm = DECIDE.STOP;
            // remove the lock (free, same level)
            const ut = unlockT[s];
            if (ut >= 0) cand(RV[r + ut], RP[r + ut], RX[r + ut], RT[r + ut], DECIDE.UNLOCK);
            // Binding Orb
            if (bindOff[s + 1] > bindOff[s]) {
                if (uBind <= L) {
                    const lv = ((L - uBind) % Wn) * nS;
                    for (let j = bindOff[s]; j < bindOff[s + 1]; j++) { const y = lv + bindA[j]; cand(RV[y] - cBind, RP[y], RX[y] + cBind, RT[y], DECIDE.BIND + j - bindOff[s]); }
                } else if (wait) {
                    const d = Math.exp(-(cBind - b) * invIH), A = fl * (1 - d) - cBind * d, tau = (cBind - b) * perDay;
                    for (let j = bindOff[s]; j < bindOff[s + 1]; j++) { const y = bindA[j]; cand(A + d * V0[y], P0[y], cBind + X0[y], tau + T0[y], W | (DECIDE.BIND + j - bindOff[s])); }
                }
            }
            // upgrade: one more line
            if (upgOff[s + 1] > upgOff[s]) {
                const nl = nLines[s] + 1, cu = cUpg[nl], uu = uUpg[nl];
                if (uu <= L) {
                    const lv = ((L - uu) % Wn) * nS;
                    let v = 0, p = 0, x = 0, t = 0;
                    for (let j = upgOff[s]; j < upgOff[s + 1]; j++) { const y = lv + upgA[j], q = upgB[j]; v += q * RV[y]; p += q * RP[y]; x += q * RX[y]; t += q * RT[y]; }
                    cand(v - cu, p, x + cu, t, DECIDE.UPGRADE);
                } else if (wait) {
                    const d = Math.exp(-(cu - b) * invIH), A = fl * (1 - d) - cu * d, tau = (cu - b) * perDay;
                    let v = 0, p = 0, x = 0, t = 0;
                    for (let j = upgOff[s]; j < upgOff[s + 1]; j++) { const y = upgA[j], q = upgB[j]; v += q * V0[y]; p += q * P0[y]; x += q * X0[y]; t += q * T0[y]; }
                    cand(A + d * v, p, cu + x, tau + t, W | DECIDE.UPGRADE);
                }
            }
            // the shared rerolls: create, Reforging, Reshaping, Focus
            for (let f = -3; f < nF; f++) {
                const k = f === -3 ? createKey : f === -2 ? refK[s] : f === -1 ? reshK[s] : focK[s * nF + f];
                if (k < 0 || kDis[k]) continue;
                const u = kU[k], ck = kC[k], o = kOff[k], code = f === -3 ? DECIDE.CREATE : f === -2 ? DECIDE.REFORGING : f === -1 ? DECIDE.RESHAPING : DECIDE.FOCUS + f;
                if (u <= L) {
                    const lv = ((L - u) % Wn) * nS + s, v0 = RV[lv], na = above(k, v0 + eps(v0)), rest = 1 - (na ? cP[o + na - 1] : 0);
                    if (na) cand(-ck + cPV[o + na - 1] + v0 * rest, cPP[o + na - 1] + RP[lv] * rest, ck + cPX[o + na - 1] + RX[lv] * rest, cPT[o + na - 1] + RT[lv] * rest, code);
                } else if (wait) {
                    const d = Math.exp(-(ck - b) * invIH), A = fl * (1 - d) - ck * d, tau = (ck - b) * perDay;
                    const v0 = V0[s], na = above0(k, v0 + eps(v0)), rest = 1 - (na ? s0P[o + na - 1] : 0);
                    if (na) cand(A + d * (s0PV[o + na - 1] + v0 * rest), s0PP[o + na - 1] + P0[s] * rest, ck + s0PX[o + na - 1] + X0[s] * rest, tau + s0PT[o + na - 1] + T0[s] * rest, W | code);
                }
            }
            // Mutation: a mix of shared lists
            if (mutOff[s + 1] > mutOff[s]) {
                if (uMut <= L) {
                    const lv = ((L - uMut) % Wn) * nS + s, v0 = RV[lv], p0 = RP[lv], x0 = RX[lv], t0 = RT[lv], e0 = v0 + eps(v0);
                    let v = 0, p = 0, x = 0, t = 0;
                    for (let j = mutOff[s]; j < mutOff[s + 1]; j++) {
                        const k = mutA[j], w = mutB[j], na = above(k, e0), o = kOff[k], rest = 1 - (na ? cP[o + na - 1] : 0);
                        v += w * ((na ? cPV[o + na - 1] : 0) + v0 * rest); p += w * ((na ? cPP[o + na - 1] : 0) + p0 * rest); x += w * ((na ? cPX[o + na - 1] : 0) + x0 * rest); t += w * ((na ? cPT[o + na - 1] : 0) + t0 * rest);
                    }
                    cand(v - cMut, p, x + cMut, t, DECIDE.MUTATION);
                } else if (wait) {
                    const d = Math.exp(-(cMut - b) * invIH), A = fl * (1 - d) - cMut * d, tau = (cMut - b) * perDay;
                    const v0 = V0[s], p0 = P0[s], x0 = X0[s], t0 = T0[s], e0 = v0 + eps(v0);
                    let v = 0, p = 0, x = 0, t = 0;
                    for (let j = mutOff[s]; j < mutOff[s + 1]; j++) {
                        const k = mutA[j], w = mutB[j], na = above0(k, e0), o = kOff[k], rest = 1 - (na ? s0P[o + na - 1] : 0);
                        v += w * ((na ? s0PV[o + na - 1] : 0) + v0 * rest); p += w * ((na ? s0PP[o + na - 1] : 0) + p0 * rest); x += w * ((na ? s0PX[o + na - 1] : 0) + x0 * rest); t += w * ((na ? s0PT[o + na - 1] : 0) + t0 * rest);
                    }
                    cand(A + d * v, p, cMut + x, tau + t, W | DECIDE.MUTATION);
                }
            }
            // Attunement and Exchange: their own outcome lists
            for (let m = 0; m < 2; m++) {
                const off = m ? excOff : attOff, a = m ? excA : attA, w = m ? excB : attB, cm = m ? cExc : cAtt, um = m ? uExc : uAtt, code = m ? DECIDE.EXCHANGE : DECIDE.ATTUNEMENT;
                if (off[s + 1] === off[s]) continue;
                if (um <= L) {
                    const lv = ((L - um) % Wn) * nS, v0 = RV[lv + s], e0 = v0 + eps(v0);
                    let v = 0, p = 0, x = 0, t = 0;
                    for (let j = off[s]; j < off[s + 1]; j++) { const y = lv + a[j], q = w[j], vy = RV[y], z = vy > e0 ? y : lv + s; v += q * (vy > e0 ? vy : v0); p += q * RP[z]; x += q * RX[z]; t += q * RT[z]; }
                    cand(v - cm, p, x + cm, t, code);
                } else if (wait) {
                    const d = Math.exp(-(cm - b) * invIH), A = fl * (1 - d) - cm * d, tau = (cm - b) * perDay, v0 = V0[s], e0 = v0 + eps(v0);
                    let v = 0, p = 0, x = 0, t = 0;
                    for (let j = off[s]; j < off[s + 1]; j++) { const y = a[j], q = w[j], z = V0[y] > e0 ? y : s; v += q * V0[z]; p += q * P0[z]; x += q * X0[z]; t += q * T0[z]; }
                    cand(A + d * v, p, cm + x, tau + t, W | code);
                }
            }
            RV[r + s] = bv; RP[r + s] = bp; RX[r + s] = bx; RT[r + s] = bt;
            if (keepV) { keepV[L * nS + s] = bv; keepM[L * nS + s] = bm; }
        }
    }

    // no talisman at level L: create one (the first is always kept: every state can create again) or keep the Coin (skip: what the
    // later slots are worth with it); returns [V, P, X, T, created]
    function freshAt(L, skip) {
        const k = createKey, u = kU[k], ck = kC[k], o = kOff[k], n = kOff[k + 1] - o, b = L * g;
        let v = -Infinity, p = 0, x = 0, t = 0;
        if (u <= L) {
            const lv = ((L - u) % Wn) * nS;
            v = 0; for (let j = 0; j < n; j++) { const y = lv + kIdx[o + j], q = kP[o + j]; v += q * RV[y]; p += q * RP[y]; x += q * RX[y]; t += q * RT[y]; }
            v -= ck; x += ck;
        } else if (wait) {
            const d = Math.exp(-(ck - b) * invIH);
            v = 0; for (let j = 0; j < n; j++) { const y = kIdx[o + j], q = kP[o + j]; v += q * V0[y]; p += q * P0[y]; x += q * X0[y]; t += q * T0[y]; }
            v = d * v - ck * d; x += ck; t += (ck - b) * perDay;
        }
        const sv = skip ? skip.V[L] : 0;
        if (v > sv + eps(sv)) return [v, p, x, t, 1];
        return skip ? [sv, skip.P[L], skip.X[L], skip.T[L], 0] : [0, 0, 0, 0, 0];
    }

    return { sortRange, statesRange, freshAt };
}
