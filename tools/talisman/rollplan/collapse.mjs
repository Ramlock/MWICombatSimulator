// The collapse that makes Method A affordable (design section 6): a line is kept only as (class, grade). A class is a group of
// modifiers the solver treats as one: a tier of plain modifiers of near-equal value (each tier's value is its members' mean), one class
// per kept unique modifier, and "other" (every modifier worth nothing to this slot: no value, or already used on another talisman of
// the belt, which never carries the same modifier twice). Draw odds keep each class's true number of modifiers and weights, so a
// class of m modifiers that holds j lines draws as (m - j) modifiers.
//
// values: { [modifierId]: [v1..v6] } the profit per day one line adds at each grade (already scaled by talisman power); every
// modifier absent or all-zero is "other". pool: a Set of the modifier ids this slot may still use (null = all).

// Split values sorted high to low into k groups with the least within-group squared error (1-D, exact, dynamic programming).
// Returns [[start, end)] index ranges.
export function tiersOf(vals, k) {
    const n = vals.length;
    if (n === 0) return [];
    k = Math.min(k, n);
    const pre = [0], pre2 = [0];
    for (const v of vals) { pre.push(pre[pre.length - 1] + v); pre2.push(pre2[pre2.length - 1] + v * v); }
    const cost = (i, j) => { const s = pre[j] - pre[i], s2 = pre2[j] - pre2[i]; return s2 - (s * s) / (j - i); };
    const D = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity)), B = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
    D[0][0] = 0;
    for (let t = 1; t <= k; t++) for (let j = t; j <= n; j++) for (let i = t - 1; i < j; i++) {
        const c = D[t - 1][i] + cost(i, j);
        if (c < D[t][j]) { D[t][j] = c; B[t][j] = i; }
    }
    const cuts = [];
    for (let t = k, j = n; t > 0; t--) { const i = B[t][j]; cuts.unshift([i, j]); j = i; }
    return cuts;
}

// Build the classes for one slot. opts: { tiers: 3, uniques: 2, top: 0 } (how many plain tiers, how many unique classes at most; top > 0:
// the first tier is exactly the top best plain modifiers and the rest make the other tiers: the choosier Focus, which with top = 3 x
// slots aims each talisman at the best lines still free, so the last one takes exactly the last three of them).
// Returns { classes: [{ name, members, m, wPerType, unique, valueG }], classOf: Map(id -> class index), focusOptions: [[class idx]] }.
// Class 0 is "other" (plain), class 1 "other unique".
export function makeClasses(rules, values, pool = null, opts = {}) {
    const nTiers = opts.tiers ?? 3, nUniques = opts.uniques ?? 2;
    const usable = (id) => (pool === null || pool.has(id)) && (values[id] ?? []).some((v) => v > 0);
    const g6 = (id) => values[id][rules.maxGrade - 1];
    const plain = rules.mods.filter((m) => !m.unique && usable(m.id)).sort((a, b) => g6(b.id) - g6(a.id));
    const uniq = rules.mods.filter((m) => m.unique && usable(m.id)).sort((a, b) => g6(b.id) - g6(a.id)).slice(0, nUniques);
    const kept = new Set([...plain, ...uniq].map((m) => m.id));
    const other = rules.mods.filter((m) => !kept.has(m.id) && !m.unique), otherU = rules.mods.filter((m) => !kept.has(m.id) && m.unique);
    const mean = (ids) => Array.from({ length: rules.maxGrade }, (_, g) => ids.reduce((s, id) => s + Math.max(0, values[id][g]), 0) / ids.length);
    const avgW = (ms) => ms.reduce((s, m) => s + m.weight, 0) / Math.max(1, ms.length);
    // class 1: the unique modifiers worth nothing here; kept apart from class 0 because a talisman holding one can draw no other unique
    const classes = [
        { name: 'other', members: other.map((m) => m.id), m: other.length, wPerType: avgW(other), unique: false, valueG: new Array(rules.maxGrade).fill(0) },
        { name: 'other unique', members: otherU.map((m) => m.id), m: otherU.length, wPerType: avgW(otherU), unique: true, valueG: new Array(rules.maxGrade).fill(0) },
    ];
    if (opts.top > 0 && nTiers < 2) throw new Error('top needs at least two tiers: the top lines and the rest');
    const top = Math.min(opts.top ?? 0, plain.length), rest = top ? tiersOf(plain.slice(top).map((m) => g6(m.id)), nTiers - 1).map(([i, j]) => [i + top, j + top]) : [];
    (top ? [[0, top], ...rest] : tiersOf(plain.map((m) => g6(m.id)), nTiers)).forEach(([i, j], t) => {
        const ids = plain.slice(i, j).map((m) => m.id);
        classes.push({ name: 'tier' + (t + 1), members: ids, m: ids.length, wPerType: 1, unique: false, valueG: mean(ids) });
    });
    for (const u of uniq) classes.push({ name: u.id, members: [u.id], m: 1, wPerType: u.weight, unique: true, valueG: values[u.id].map((v) => Math.max(0, v)) });
    const classOf = new Map();
    classes.forEach((c, i) => c.members.forEach((id) => classOf.set(id, i)));
    // the class a modifier falls in once another talisman of the belt holds it (never twice: worth nothing here)
    const usedClass = (id) => (rules.byId[id]?.unique ? 1 : 0);
    // Focus: any set of whole plain tiers of at most focusPickLimit modifiers (uniques cannot be focused).
    const tierIdx = classes.map((c, i) => i).filter((i) => i > 0 && !classes[i].unique);
    const focusOptions = [];
    for (let mask = 1; mask < (1 << tierIdx.length); mask++) {
        const set = tierIdx.filter((_, b) => mask & (1 << b));
        if (set.reduce((s, i) => s + classes[i].m, 0) <= rules.focusPickLimit) focusOptions.push(set);
    }
    return { classes, classOf, usedClass, focusOptions, firstKept: FIRST_KEPT };
}
// Classes 0 and 1 are the two "other" classes; kept classes start here.
export const FIRST_KEPT = 2;
