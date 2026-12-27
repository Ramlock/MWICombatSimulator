// Method A of the design (section 6, settled by MWI Manager in section 10 item 8): value iteration on the collapsed state.
//
// For an exchange rate H (days: one Coin of profit per day is worth H Coin), every state s gets
//   V(s) = max( H x profit(s)                                      stop here
//             , max over moves m of the move's value )             or use one more core or orb
// A reroll orb's value is the fixed point v = -price + E[max(v, V(s'))]: the orb is spent either way and the better of the current
// line-up and the new roll is kept (P4), and a rejected roll returns to s, so the fixed point already counts every repeated use. It is
// solved exactly per state (the expectation is piecewise linear in v). Upgrade has no reject: -price + E[V(s')]. Bind moves the lock
// for a Binding Orb, unlocking is free, and "create" starts a fresh talisman while this one stays in the inventory as the fallback.
// Moves whose outcome list does not depend on the state beyond a shared key (Reshaping, Reforging and Focus depend only on the locked
// line, the unlocked count and, for Focus, the unlocked grades; create on nothing) have one fixed point per key, shared by every state.
//
// Sweeping H traces the frontier of expected Coin spent against expected profit per day (the curve); propagate() gives, for one
// start, the expected cost, the expected profit and the distribution of the talisman it ends on, exactly, under the solved policy.

export const MOVE = Object.freeze({ STOP: 0, UNLOCK: 1, BIND: 2, UPGRADE: 3, REFORGING: 4, RESHAPING: 5, MUTATION: 6, ATTUNEMENT: 7, EXCHANGE: 8, FOCUS: 9, CREATE: 10 });
export const MOVE_NAME = ['stop', 'unlock', 'bind', 'upgrade', 'reforging', 'reshaping', 'mutation', 'attunement', 'exchange', 'focus', 'create'];

// ---- the state space and every move's outcomes (independent of prices and H) ----
// model.reweigh(classes, focusOk): the same state space with other class sizes (fewer members of a tier left to draw), sharing every
// table but the draw odds. focusOk[f] says which focus options may still be used.
export function buildModel(rules, cls) {
    const { classes, focusOptions } = cls;
    const C = classes.length, G = rules.maxGrade, K = C * G, L = rules.maxLines;
    const classOfKind = (k) => (k / G) | 0, gradeOfKind = (k) => (k % G) + 1;
    const capOf = classes.map((c) => (c.unique ? 1 : Math.min(L, c.m)));
    const oneU = rules.params.oneUniquePerTalisman;
    const B = K + 1;
    const keyOf = (kinds, lock) => { let k = 0; for (let i = 0; i < L; i++) k = k * B + (i < kinds.length ? kinds[i] : K); return k * B + (lock + 1); };

    // enumerate every valid multiset of 1..L kinds, and every lock (none or one of its kinds)
    const st = { kinds: [], lock: [] };
    const index = new Map();
    const counts = new Array(C).fill(0);
    const rec = (kinds, from) => {
        if (kinds.length) {
            const locks = [-1, ...new Set(kinds)];
            for (const lk of locks) { index.set(keyOf(kinds, lk), st.kinds.length); st.kinds.push(kinds.slice()); st.lock.push(lk); }
        }
        if (kinds.length === L) return;
        for (let k = from; k < K; k++) {
            const c = classOfKind(k);
            if (counts[c] >= capOf[c]) continue;
            if (oneU && classes[c].unique && classes.some((x, i) => x.unique && counts[i] > 0)) continue;
            counts[c]++; kinds.push(k); rec(kinds, k); kinds.pop(); counts[c]--;
        }
    };
    rec([], 0);
    const nS = st.kinds.length;
    const idxOf = (kinds, lock) => { const i = index.get(keyOf(kinds, lock)); if (i === undefined) throw new Error('state not in the model: ' + kinds + ' lock ' + lock); return i; };
    const profitG = classes.map((c) => c.valueG);
    const profit = new Float64Array(nS), nLines = new Int8Array(nS);
    for (let s = 0; s < nS; s++) { nLines[s] = st.kinds[s].length; profit[s] = st.kinds[s].reduce((a, k) => a + profitG[classOfKind(k)][gradeOfKind(k) - 1], 0); }

    // class draw weights for the next line, given class counts already on the talisman
    const classW = (cnt, focusSet, classes) => {
        const anyU = oneU && classes.some((c, i) => c.unique && cnt[i] > 0);
        const w = new Float64Array(C);
        for (let c = 0; c < C; c++) {
            const avail = classes[c].m - cnt[c];
            if (avail <= 0 || (classes[c].unique && anyU)) continue;
            w[c] = classes[c].wPerType * avail * (focusSet && focusSet.has(c) ? rules.focusWeight : 1);
        }
        return w;
    };
    const insertSorted = (arr, k) => { const out = arr.slice(); let i = out.length; out.push(k); while (i > 0 && out[i - 1] > k) { out[i] = out[i - 1]; i--; } out[i] = k; return out; };
    // u new lines drawn one after another onto a talisman holding baseKinds: Map(sorted new kinds joined -> probability).
    // gradeFor(i): [[grade, p], ...] for the i-th drawn line.
    const drawLines = (baseKinds, u, gradeFor, focusSet = null, cl = classes) => {
        const baseCnt = new Array(C).fill(0);
        for (const k of baseKinds) baseCnt[classOfKind(k)]++;
        let parts = new Map([['', { kinds: [], p: 1 }]]);
        for (let i = 0; i < u; i++) {
            const next = new Map(), gd = gradeFor(i);
            for (const pt of parts.values()) {
                const cnt = baseCnt.slice();
                for (const k of pt.kinds) cnt[classOfKind(k)]++;
                const w = classW(cnt, focusSet, cl);
                let tot = 0; for (let c = 0; c < C; c++) tot += w[c];
                if (tot <= 0) throw new Error('nothing can be drawn');
                for (let c = 0; c < C; c++) {
                    if (w[c] <= 0) continue;
                    for (const [g, pg] of gd) {
                        if (pg <= 0) continue;
                        const kinds = insertSorted(pt.kinds, c * G + g - 1), key = kinds.join(',');
                        const e = next.get(key);
                        if (e) e.p += pt.p * (w[c] / tot) * pg; else next.set(key, { kinds, p: pt.p * (w[c] / tot) * pg });
                    }
                }
            }
            parts = next;
        }
        return [...parts.values()];
    };
    const oddsList = (odds) => odds.map((p, g) => [g + 1, p]).filter((x) => x[1] > 0);
    const merge = (a, b) => { const out = a.slice(); for (const k of b) { let i = out.length; out.push(k); while (i > 0 && out[i - 1] > k) { out[i] = out[i - 1]; i--; } out[i] = k; } return out; }; // a sorted

    // shared keys: id -> outcome list
    const keyIds = new Map(), keyMove = [], keyLists = [], keyFocus = [], keyBuild = [];
    const sharedKey = (name, move, build, focusIdx = -1) => {
        let id = keyIds.get(name);
        if (id !== undefined) return id;
        id = keyLists.length; keyIds.set(name, id); keyMove.push(move); keyFocus.push(focusIdx); keyBuild.push(build);
        const acc = new Map();
        for (const { idx, p } of build(classes)) acc.set(idx, (acc.get(idx) || 0) + p);
        keyLists.push({ idx: Int32Array.from(acc.keys()), p: Float64Array.from(acc.values()) });
        return id;
    };
    const fromDraws = (base, lock, draws) => draws.map((d) => ({ idx: idxOf(merge(base, d.kinds), lock), p: d.p }));
    const createKey = sharedKey('create', MOVE.CREATE, (cl) => fromDraws([], -1, drawLines([], 1, () => oddsList(rules.createOdds), null, cl)));

    // per-state move tables (CSR)
    const csr = () => ({ off: [0], a: [], b: [] });
    const push = (t, pairs) => { for (const [x, y] of pairs) { t.a.push(x); t.b.push(y); } t.off.push(t.a.length); };
    const upg = csr(), bind = csr(), mut = csr(), att = csr(), exc = csr();
    const unlockT = new Int32Array(nS).fill(-1), refK = new Int32Array(nS).fill(-1), reshK = new Int32Array(nS).fill(-1);
    const nF = focusOptions.length, focK = new Int32Array(nS * Math.max(1, nF)).fill(-1);
    const focusSets = focusOptions.map((f) => new Set(f));
    const collect = (list) => { const m = new Map(); for (const { idx, p } of list) m.set(idx, (m.get(idx) || 0) + p); return [...m.entries()]; };
    const att0 = rules.orbs.attunement;
    for (let s = 0; s < nS; s++) {
        const kinds = st.kinds[s], lock = st.lock[s], n = kinds.length;
        const un = kinds.slice(); if (lock >= 0) un.splice(un.indexOf(lock), 1);
        const base = lock >= 0 ? [lock] : [], u = un.length;
        // upgrade
        push(upg, n < L ? collect(fromDraws(kinds, lock, drawLines(kinds, 1, () => oddsList(rules.createOdds)))) : []);
        // lock moves
        if (lock >= 0) unlockT[s] = idxOf(kinds, -1);
        push(bind, [...new Set(kinds)].filter((k) => k !== lock).map((k) => [idxOf(kinds, k), 0]));
        if (u >= 1) {
            for (const [orb, arr] of [['reforging', refK], ['reshaping', reshK]]) {
                const o = rules.orbs[orb];
                if (u >= o.minUnlocked) arr[s] = sharedKey(`R|${orb}|${lock}|${u}`, orb === 'reforging' ? MOVE.REFORGING : MOVE.RESHAPING, (cl) => fromDraws(base, lock, drawLines(base, u, () => oddsList(o.gradeOdds), null, cl)));
            }
            const gr = un.map(gradeOfKind).sort((a, b) => a - b);
            for (let f = 0; f < nF; f++) {
                focK[s * nF + f] = sharedKey(`F|${f}|${lock}|${gr.join(',')}`, MOVE.FOCUS, (cl) => fromDraws(base, lock, drawLines(base, u, (i) => [[gr[i], 1]], focusSets[f], cl)), f);
            }
        }
        // mutation: 2 of the unlocked lines, each pair equally likely
        const pairs = new Map();
        if (u >= rules.orbs.mutation.minUnlocked) {
            const o = rules.orbs.mutation, np = (u * (u - 1)) / 2;
            for (let i = 0; i < u; i++) for (let j = i + 1; j < u; j++) {
                const rem = base.concat(un.filter((_, x) => x !== i && x !== j)).sort((a, b) => a - b);
                const id = sharedKey(`M|${lock}|${rem.join(',')}`, MOVE.MUTATION, (cl) => fromDraws(rem, lock, drawLines(rem, o.lineCount, () => oddsList(o.gradeOdds), null, cl)));
                pairs.set(id, (pairs.get(id) || 0) + 1 / np);
            }
        }
        push(mut, [...pairs.entries()]);
        // attunement: each unlocked line shifts on its own
        let outs = [{ g: [], p: 1 }];
        for (const k of un) {
            const g = gradeOfKind(k), nx = [];
            for (const o of outs) for (const [d, pd] of [[-1, att0.down], [0, 1 - att0.down - att0.up], [1, att0.up]]) nx.push({ g: o.g.concat([classOfKind(k) * G + Math.min(G, Math.max(1, g + d)) - 1]), p: o.p * pd });
            outs = nx;
        }
        push(att, u >= att0.minUnlocked ? collect(outs.map((o) => ({ idx: idxOf(merge(base, o.g), lock), p: o.p }))) : []);
        // exchange: the unlocked grades permuted, every permutation equally likely
        if (u >= rules.orbs.exchange.minUnlocked) {
            const grades = un.map(gradeOfKind), perms = [];
            const permute = (arr, k) => { if (k === arr.length) { perms.push(arr.slice()); return; } for (let i = k; i < arr.length; i++) { [arr[k], arr[i]] = [arr[i], arr[k]]; permute(arr, k + 1); [arr[k], arr[i]] = [arr[i], arr[k]]; } };
            permute(grades.slice(), 0);
            const ok = rules.params.exchangeIdentityAllowed ? perms : perms.filter((pm) => pm.some((g, i) => g !== grades[i]));
            const use = ok.length ? ok : perms;
            push(exc, collect(use.map((pm) => ({ idx: idxOf(merge(base, un.map((k, i) => classOfKind(k) * G + pm[i] - 1)), lock), p: 1 / use.length }))));
        } else push(exc, []);
    }
    const pack = (t, A = Int32Array, Bt = Float64Array) => ({ off: Int32Array.from(t.off), a: A.from(t.a), b: Bt.from(t.b) });
    const reweigh = (cl, focusOk = null) => {
        const b = new Float64Array(model.upg.b.length);
        for (let s = 0; s < nS; s++) {
            if (model.upg.off[s + 1] === model.upg.off[s]) continue;
            const odds = new Map(fromDraws(st.kinds[s], st.lock[s], drawLines(st.kinds[s], 1, () => oddsList(rules.createOdds), null, cl)).map((x) => [x.idx, x.p]));
            for (let j = model.upg.off[s]; j < model.upg.off[s + 1]; j++) b[j] = odds.get(model.upg.a[j]) ?? 0;
        }
        const lists = keyLists.map((L, k) => {
            if (focusOk && keyFocus[k] >= 0 && !focusOk[keyFocus[k]]) return { idx: L.idx, p: L.p };
            const acc = new Map();
            for (const { idx, p } of keyBuild[k](cl)) acc.set(idx, (acc.get(idx) || 0) + p);
            return { idx: L.idx, p: L.idx.length === acc.size ? Float64Array.from(L.idx, (i) => acc.get(i)) : Float64Array.from(L.idx, (i) => acc.get(i) ?? 0) };
        });
        return { ...model, upg: { off: model.upg.off, a: model.upg.a, b }, keyLists: lists, keyOrder: null, focusOk };
    };
    const model = {
        reweigh, focusOk: null,
        rules, cls, C, G, K, nS, kinds: st.kinds, lock: Int16Array.from(st.lock), nLines, profit, index, keyOf, idxOf, classOfKind, gradeOfKind,
        upg: pack(upg), bind: pack(bind), mut: pack(mut), att: pack(att), exc: pack(exc), unlockT, refK, reshK, focK, nF,
        keyMove, keyLists, keyFocus, createKey, nK: keyLists.length,
    };
    return model;
}

// The price of each move, from item prices { [itemHrid]: coin }.
export function movePrices(rules, prices) {
    const pr = (x) => { const v = prices[x.item]; if (v === undefined) throw new Error('no price for ' + x.item); return v * x.count; };
    return {
        upgrade: [0, 0, pr(rules.upgrade[2]), pr(rules.upgrade[3]), pr(rules.upgrade[4])], bind: pr(rules.bind), create: pr(rules.create),
        reforging: pr({ item: rules.orbs.reforging.item, count: 1 }), reshaping: pr({ item: rules.orbs.reshaping.item, count: 1 }),
        mutation: pr({ item: rules.orbs.mutation.item, count: 1 }), attunement: pr({ item: rules.orbs.attunement.item, count: 1 }),
        exchange: pr({ item: rules.orbs.exchange.item, count: 1 }), focus: pr({ item: rules.orbs.focus.item, count: 1 }),
    };
}
const keyPrice = (mp, move) => (move === MOVE.REFORGING ? mp.reforging : move === MOVE.RESHAPING ? mp.reshaping : move === MOVE.FOCUS ? mp.focus : move === MOVE.MUTATION ? mp.mutation : mp.create);

// ---- value iteration ----
// Returns { H, V, move, arg, keyV (each shared key's fixed point), sweeps, sorted } ; arg = bind target, focus option, or key id.
// opts.stop: the value of stopping in each state (default H x profit(s)); the whole-belt planner adds what the later slots can still
// earn to it.
//
// opts.income: Coin per day put into rolling, spent as it comes in (default Infinity: every move at once, the plan above). With a
// finite income I, H is also a discount of 1/H per day: a move that costs c waits c / I days, during which the talisman held earns
// its profit per day (opts.flow, default model.profit), and what comes after is worth e^(-days / H) as much; Coin is counted when spent,
// at the same discount. Stopping is still worth H x profit, the discounted worth of that profit for ever. A move's value is then
//   H x flow(s) x (1 - d) - c x d + d x (what it leads to),   d = e^(-c / (I H)),
// which is the plan above when d = 1. A rejected reroll returns to s, so a reroll's fixed point depends on flow(s): each state solves
// its own (sol.perState), where with unlimited income one fixed point per shared key serves every state.
export const discountFor = (H, income) => (Number.isFinite(income) ? (c) => Math.exp(-c / (income * H)) : () => 1);
export function solveValues(model, mp, H, opts = {}) {
    const { nS, nK, keyLists, profit } = model;
    const income = opts.income ?? Infinity, perState = Number.isFinite(income);
    if (perState && !(income > 0)) throw new Error('income must be above 0 (or Infinity)');
    const flow = opts.flow ?? profit, dOf = discountFor(H, income);
    const dBind = dOf(mp.bind), dUpg = mp.upgrade.map(dOf), dMut = dOf(mp.mutation), dAtt = dOf(mp.attunement), dExc = dOf(mp.exchange);
    const dKey = Float64Array.from({ length: nK }, (_, k) => dOf(keyPrice(mp, model.keyMove[k])));
    const stop = opts.stop ?? null;
    const stopV = stop ? (s) => stop[s] : (s) => H * profit[s];
    const V = new Float64Array(nS);
    for (let s = 0; s < nS; s++) V[s] = stopV(s);
    if (opts.init) V.set(opts.init);
    const move = new Int8Array(nS), arg = new Int32Array(nS);
    const keyV = new Float64Array(nK);
    // sorted views of each key list (descending V of the outcome), with prefix sums of p and p x
    let total = 0; const kOff = new Int32Array(nK + 1);
    for (let k = 0; k < nK; k++) { kOff[k] = total; total += keyLists[k].idx.length; } kOff[nK] = total;
    // opts.scratch: an object whose outcome buffers are reused, so only the last solution solved with it can be propagated
    const sc = opts.scratch?.total === total ? opts.scratch : Object.assign(opts.scratch ?? {}, { total, sIdx: new Int32Array(total), sX: new Float64Array(total), cP: new Float64Array(total), cPX: new Float64Array(total) });
    const { sIdx, sX, cP, cPX } = sc;
    const focusOk = model.focusOk, keyOff = (k) => focusOk && model.keyFocus[k] >= 0 && !focusOk[model.keyFocus[k]];
    // each key keeps its last order (also between solves of the same model): values move little from sweep to sweep, so an insertion
    // pass usually restores it, and a full sort is the fallback
    if (!model.keyOrder) model.keyOrder = keyLists.map((L) => L.idx.map((_, i) => i));
    const sortKeys = () => {
        for (let k = 0; k < nK; k++) {
            if (keyOff(k)) { keyV[k] = -Infinity; continue; }
            const L = keyLists[k], o = kOff[k], n = L.idx.length, ord = model.keyOrder[k], idx = L.idx;
            let shifts = 8 * n;
            for (let j = 1; j < n && shifts >= 0; j++) {
                const i = ord[j], x = V[idx[i]];
                let q = j - 1;
                while (q >= 0 && V[idx[ord[q]]] < x) { ord[q + 1] = ord[q]; q--; }
                ord[q + 1] = i; shifts -= j - 1 - q;
            }
            if (shifts < 0) ord.set(Array.from(ord).sort((a, b) => V[idx[b]] - V[idx[a]]));
            let sp = 0, spx = 0, best = -Infinity;
            const c = keyPrice(mp, model.keyMove[k]), d = dKey[k];
            for (let j = 0; j < n; j++) {
                const i = ord[j], x = V[idx[i]], p = L.p[i];
                sIdx[o + j] = idx[i]; sX[o + j] = x; sp += p; spx += p * x; cP[o + j] = sp; cPX[o + j] = spx;
                // keep the top j + 1 outcomes; with finite income this is the value from a state earning nothing (no talisman)
                const r = perState ? (d * (spx - c)) / (1 - d + d * sp) : (spx - c) / sp; if (r > best) best = r;
            }
            keyV[k] = best;
        }
    };
    // number of outcomes of key k with value > v (binary search on the descending list)
    const above = (k, v) => { let lo = kOff[k], hi = kOff[k + 1]; while (lo < hi) { const m = (lo + hi) >> 1; if (sX[m] > v) lo = m + 1; else hi = m; } return lo - kOff[k]; };
    const eps = (v) => 1e-12 * Math.abs(v) + 1e-9;
    // The fixed points below solve v = A + d x E[max(v, X)], A = H x flow(s) x (1 - d) - c x d (= -c with unlimited income, d = 1),
    // from v0 by Newton's method from below; each returns v0 when the move does not beat v0.
    // one shared key, from one state (finite income only)
    const fixedKey = (k, A, d, v0) => {
        let v = v0;
        const o = kOff[k];
        for (let it = 0; it < 200; it++) {
            const na = above(k, v), tp = na ? cP[o + na - 1] : 0, tpx = na ? cPX[o + na - 1] : 0;
            const g = A + d * (tpx + v * (1 - tp)) - v;
            if (g <= eps(v)) return v;
            v += g / Math.max(1e-300, 1 - d * (1 - tp));
        }
        return v;
    };
    // a mix of key lists (Mutation)
    const fixedMix = (s, A, d, v0) => {
        const { off, a, b } = model.mut;
        let v = v0;
        for (let it = 0; it < 200; it++) {
            let e = 0, F = 0;
            for (let j = off[s]; j < off[s + 1]; j++) {
                const k = a[j], w = b[j], na = above(k, v), o = kOff[k];
                const tp = na ? cP[o + na - 1] : 0, tpx = na ? cPX[o + na - 1] : 0;
                e += w * (tpx + v * (1 - tp)); F += w * (1 - tp);
            }
            const g = A + d * e - v;
            if (g <= eps(v)) return v;
            v += g / Math.max(1e-300, 1 - d * F);
        }
        return v;
    };
    const fixedExplicit = (t, s, A, d, v0) => {
        const { off, a, b } = t;
        let v = v0;
        for (let it = 0; it < 200; it++) {
            let e = 0, F = 0;
            for (let j = off[s]; j < off[s + 1]; j++) { const x = V[a[j]]; if (x > v) e += b[j] * x; else { e += b[j] * v; F += b[j]; } }
            const g = A + d * e - v;
            if (g <= eps(v)) return v;
            v += g / Math.max(1e-300, 1 - d * F);
        }
        return v;
    };
    // sweep order: more lines first (upgrade outcomes are fresher)
    const order = Array.from({ length: nS }, (_, i) => i).sort((x, y) => model.nLines[y] - model.nLines[x]);
    const tol = opts.tol ?? 1e-7;
    let sweeps = 0;
    for (; sweeps < (opts.maxSweeps ?? 2000); sweeps++) {
        sortKeys();
        let maxD = 0, scale = 1;
        const cv = keyV[model.createKey];
        for (const s of order) {
            let best = stopV(s), mv = MOVE.STOP, ag = -1;
            // what a move of price c (discount d) is worth before what it leads to: -c with unlimited income (fl = 0, d = 1)
            const fl = perState ? H * flow[s] : 0, pre = (c, d) => fl * (1 - d) - c * d;
            const consider = (v, m, a) => { if (v > best + eps(best)) { best = v; mv = m; ag = a; } };
            const keyMv = (k, m) => {
                if (k < 0) return;
                if (!perState) { if (keyV[k] > best) consider(keyV[k], m, k); return; }
                if (keyV[k] === -Infinity) return;
                const d = dKey[k];
                consider(fixedKey(k, pre(keyPrice(mp, model.keyMove[k]), d), d, best), m, k);
            };
            if (model.unlockT[s] >= 0) consider(V[model.unlockT[s]], MOVE.UNLOCK, model.unlockT[s]);
            for (let j = model.bind.off[s]; j < model.bind.off[s + 1]; j++) consider(pre(mp.bind, dBind) + dBind * V[model.bind.a[j]], MOVE.BIND, model.bind.a[j]);
            if (model.upg.off[s + 1] > model.upg.off[s]) {
                const nl = model.nLines[s] + 1;
                let e = 0; for (let j = model.upg.off[s]; j < model.upg.off[s + 1]; j++) e += model.upg.b[j] * V[model.upg.a[j]];
                consider(pre(mp.upgrade[nl], dUpg[nl]) + dUpg[nl] * e, MOVE.UPGRADE, -1);
            }
            if (perState) keyMv(model.createKey, MOVE.CREATE); else consider(cv, MOVE.CREATE, model.createKey);
            keyMv(model.refK[s], MOVE.REFORGING);
            keyMv(model.reshK[s], MOVE.RESHAPING);
            for (let f = 0; f < model.nF; f++) keyMv(model.focK[s * model.nF + f], MOVE.FOCUS);
            if (model.mut.off[s + 1] > model.mut.off[s]) consider(fixedMix(s, pre(mp.mutation, dMut), dMut, best), MOVE.MUTATION, -1);
            if (model.att.off[s + 1] > model.att.off[s]) consider(fixedExplicit(model.att, s, pre(mp.attunement, dAtt), dAtt, best), MOVE.ATTUNEMENT, -1);
            if (model.exc.off[s + 1] > model.exc.off[s]) consider(fixedExplicit(model.exc, s, pre(mp.exchange, dExc), dExc, best), MOVE.EXCHANGE, -1);
            const d = Math.abs(best - V[s]);
            if (d > maxD) maxD = d;
            if (Math.abs(best) > scale) scale = Math.abs(best);
            V[s] = best; move[s] = mv; arg[s] = ag;
        }
        if (maxD <= tol * scale) { sweeps++; break; }
    }
    sortKeys();
    return { H, mp, income, perState, flow, V, move, arg, keyV, sweeps, kOff, sIdx, sX, cP, cPX, above, eps };
}

// ---- exact forward pass under the solved policy ----
// start: { state: idx } or { fresh: true } (no talisman: create while it pays). Returns the expected Coin spent, the expected profit
// per day of the talisman it ends on, the expected number of each move, final (probability of ending on each state), and with a finite
// income the expected days the rolling takes (Coin / income).
// opts.profit: the profit per day of each state, when it differs from the model's (default model.profit).
export function propagate(model, sol, start, opts = {}) {
    const { nS, nK } = model;
    const { V, move, arg, keyV, kOff, sIdx, sX, cP, mp, above, eps } = sol;
    const mass = new Float64Array(nS), kmass = new Float64Array(nK), final = new Float64Array(nS);
    const uses = new Float64Array(MOVE_NAME.length), useCost = new Float64Array(MOVE_NAME.length);
    let cost = 0;
    if (start.fresh) { if (keyV[model.createKey] > 0) kmass[model.createKey] = 1; }
    else mass[start.state] = 1;
    // node order: ascending value, a key after the states of equal value; moves go up in value except upgrade (handled by more passes)
    if (!sol.order) {
        const nodes = Array.from({ length: nS + nK }, (_, i) => i);
        const val = (i) => (i < nS ? V[i] : keyV[i - nS]);
        nodes.sort((a, b) => (val(a) - val(b)) || ((a >= nS) - (b >= nS)) || (model.lock[b] ?? 0) - (model.lock[a] ?? 0));
        sol.order = Int32Array.from(nodes);
    }
    const take = (k, v) => above(k, v + eps(v));
    const add = (m, c) => { uses[m] += 0; cost += c; useCost[m] += c; };
    // a shared key used from state value v (the key's own value from no talisman): the orbs until an outcome above v comes
    const keyFrom = (k, v, m) => {
        const na = take(k, v), o = kOff[k];
        if (!na) throw new Error('a key with no better outcome was chosen');
        const pt = cP[o + na - 1], mv = model.keyMove[k], c = keyPrice(mp, mv);
        uses[mv] += m / pt; add(mv, (m * c) / pt);
        for (let j = 0; j < na; j++) { const x = o + j, p = (j ? cP[x] - cP[x - 1] : cP[x]); mass[sIdx[x]] += (m * p) / pt; }
    };
    for (let pass = 0; pass < (opts.maxPasses ?? 500); pass++) {
        let moved = 0;
        for (const node of sol.order) {
            if (node >= nS) {
                const k = node - nS, m = kmass[k];
                if (m <= 0) continue;
                kmass[k] = 0; moved += m;
                keyFrom(k, keyV[k], m);
                continue;
            }
            const s = node, m = mass[s];
            if (m <= 0) continue;
            mass[s] = 0; moved += m;
            switch (move[s]) {
                case MOVE.STOP: final[s] += m; break;
                case MOVE.UNLOCK: mass[arg[s]] += m; break;
                case MOVE.BIND: uses[MOVE.BIND] += m; add(MOVE.BIND, m * mp.bind); mass[arg[s]] += m; break;
                case MOVE.UPGRADE: {
                    uses[MOVE.UPGRADE] += m; add(MOVE.UPGRADE, m * mp.upgrade[model.nLines[s] + 1]);
                    for (let j = model.upg.off[s]; j < model.upg.off[s + 1]; j++) mass[model.upg.a[j]] += m * model.upg.b[j];
                    break;
                }
                case MOVE.MUTATION: {
                    const v = V[s]; let pt = 0;
                    for (let j = model.mut.off[s]; j < model.mut.off[s + 1]; j++) { const k = model.mut.a[j], na = take(k, v); if (na) pt += model.mut.b[j] * cP[kOff[k] + na - 1]; }
                    uses[MOVE.MUTATION] += m / pt; add(MOVE.MUTATION, (m * mp.mutation) / pt);
                    for (let j = model.mut.off[s]; j < model.mut.off[s + 1]; j++) {
                        const k = model.mut.a[j], w = model.mut.b[j], na = take(k, v), o = kOff[k];
                        for (let q = 0; q < na; q++) { const x = o + q, p = (q ? cP[x] - cP[x - 1] : cP[x]); mass[sIdx[x]] += (m * w * p) / pt; }
                    }
                    break;
                }
                case MOVE.ATTUNEMENT: case MOVE.EXCHANGE: {
                    const t = move[s] === MOVE.ATTUNEMENT ? model.att : model.exc, c = move[s] === MOVE.ATTUNEMENT ? mp.attunement : mp.exchange;
                    const v = V[s] + eps(V[s]); let pt = 0;
                    for (let j = t.off[s]; j < t.off[s + 1]; j++) if (V[t.a[j]] > v) pt += t.b[j];
                    uses[move[s]] += m / pt; add(move[s], (m * c) / pt);
                    for (let j = t.off[s]; j < t.off[s + 1]; j++) if (V[t.a[j]] > v) mass[t.a[j]] += (m * t.b[j]) / pt;
                    break;
                }
                default: // a shared-key move: with unlimited income the key node spends the orbs, else the state's own fixed point does
                    if (sol.perState) keyFrom(arg[s], V[s], m); else kmass[arg[s]] += m;
            }
        }
        if (moved < (opts.massTol ?? 1e-13)) break;
    }
    let profit = 0, left = 0;
    const prof = opts.profit ?? model.profit;
    for (let s = 0; s < nS; s++) { profit += final[s] * prof[s]; left += mass[s]; }
    for (let k = 0; k < nK; k++) left += kmass[k];
    const days = Number.isFinite(sol.income) ? cost / sol.income : 0;
    return { cost, profit, days, uses, useCost, final, left };
}

// ---- every state's expectations under the solved policy ----
// For each state: the expected profit per day it ends on (P, from opts.end, default model.profit: what stopping in a state leaves; the
// whole belt adds the later slots' to it), the expected Coin still spent (X) and, with a finite income, the expected days (T), with
// opts.endX / opts.endT what stopping in a state still costs (the later slots). A reroll repeats until an outcome above the state's own
// value comes (a rejected roll returns to the state), so its share is solved in closed form; the rest (upgrade, whose outcomes can be
// worth less) by sweeps in descending value until nothing moves.
export function evaluate(model, sol, opts = {}) {
    const { nS } = model, { V, move, arg, mp, kOff, sIdx, cP, above, eps } = sol;
    const income = sol.income ?? Infinity, perDay = Number.isFinite(income) ? 1 / income : 0;
    const end = opts.end ?? model.profit, endX = opts.endX ?? null, endT = opts.endT ?? null;
    const P = new Float64Array(nS), X = new Float64Array(nS), T = new Float64Array(nS);
    const order = Int32Array.from({ length: nS }, (_, i) => i).sort((a, b) => V[b] - V[a]);
    const tol = opts.tol ?? 1e-12;
    let sweeps = 0;
    for (; sweeps < (opts.maxSweeps ?? 500); sweeps++) {
        let maxD = 0;
        for (const s of order) {
            let p = 0, x = 0, t = 0;
            const m = move[s];
            const key = (k, v, c) => {
                const na = above(k, v + eps(v)), o = kOff[k], pt = cP[o + na - 1];
                for (let j = 0; j < na; j++) { const q = o + j, w = (j ? cP[q] - cP[q - 1] : cP[q]) / pt, y = sIdx[q]; p += w * P[y]; x += w * X[y]; t += w * T[y]; }
                x += c / pt; t += (c * perDay) / pt;
            };
            if (m === MOVE.STOP) { p = end[s]; x = endX ? endX[s] : 0; t = endT ? endT[s] : 0; }
            else if (m === MOVE.UNLOCK) { const y = arg[s]; p = P[y]; x = X[y]; t = T[y]; }
            else if (m === MOVE.BIND) { const y = arg[s]; p = P[y]; x = mp.bind + X[y]; t = mp.bind * perDay + T[y]; }
            else if (m === MOVE.UPGRADE) {
                const c = mp.upgrade[model.nLines[s] + 1];
                for (let j = model.upg.off[s]; j < model.upg.off[s + 1]; j++) { const y = model.upg.a[j], w = model.upg.b[j]; p += w * P[y]; x += w * X[y]; t += w * T[y]; }
                x += c; t += c * perDay;
            } else if (m === MOVE.MUTATION) {
                const v = V[s], c = mp.mutation;
                let pt = 0;
                for (let j = model.mut.off[s]; j < model.mut.off[s + 1]; j++) { const k = model.mut.a[j], na = above(k, v + eps(v)); if (na) pt += model.mut.b[j] * cP[kOff[k] + na - 1]; }
                for (let j = model.mut.off[s]; j < model.mut.off[s + 1]; j++) {
                    const k = model.mut.a[j], w0 = model.mut.b[j], na = above(k, v + eps(v)), o = kOff[k];
                    for (let q = 0; q < na; q++) { const z = o + q, w = (w0 * (q ? cP[z] - cP[z - 1] : cP[z])) / pt, y = sIdx[z]; p += w * P[y]; x += w * X[y]; t += w * T[y]; }
                }
                x += c / pt; t += (c * perDay) / pt;
            } else if (m === MOVE.ATTUNEMENT || m === MOVE.EXCHANGE) {
                const tb = m === MOVE.ATTUNEMENT ? model.att : model.exc, c = m === MOVE.ATTUNEMENT ? mp.attunement : mp.exchange, v = V[s] + eps(V[s]);
                let pt = 0;
                for (let j = tb.off[s]; j < tb.off[s + 1]; j++) if (V[tb.a[j]] > v) pt += tb.b[j];
                for (let j = tb.off[s]; j < tb.off[s + 1]; j++) { const y = tb.a[j]; if (V[y] > v) { const w = tb.b[j] / pt; p += w * P[y]; x += w * X[y]; t += w * T[y]; } }
                x += c / pt; t += (c * perDay) / pt;
            } else key(arg[s], V[s], keyPrice(mp, model.keyMove[arg[s]]));
            const d = Math.max(Math.abs(p - P[s]) / Math.max(1, Math.abs(p)), Math.abs(x - X[s]) / Math.max(1, Math.abs(x)));
            if (d > maxD) maxD = d;
            P[s] = p; X[s] = x; T[s] = t;
        }
        if (maxD <= tol) { sweeps++; break; }
    }
    return { P, X, T, sweeps };
}
