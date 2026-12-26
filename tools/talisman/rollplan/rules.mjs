// Talisman roll rules for the roll planner: what each orb and core does to a talisman, read from the game's own records
// (talismanInfo and talismanModifierDetailMap, as src/combatsimulator/data/ holds them) plus the few rules the records do not
// state, each a named parameter (DEFAULT_RULE_PARAMS). Nothing here knows any player or any price.
//
// A full talisman (the game's state): { lines: [{ id, grade }], lock } with lock = the index of the locked line or -1.
// Lines never repeat a modifier (roll log: 0 of 254 results of 2 or more lines, design unknown 4).

// The rules the records leave open. Each is the reading the design settled (docs/what-if/talisman-design.md of the private repo,
// section 10) or the plainest reading where it is silent; a check against a captured roll log (kept with the private data, not here) measures the ones such a log can see.
export const DEFAULT_RULE_PARAMS = Object.freeze({
    // Fresh grade odds: each grade 1/gradeRatio as likely as the one below (the developer's 32:16:8:4:2:1), cut at the orb's cap.
    gradeRatio: 2,
    // Create and Upgrade roll a grade up to this cap (the records give none; the roll log saw 0 of 136 above G3).
    createGradeCap: 3,
    // A talisman holds at most one unique modifier: a draw never gives a second one (an unverified guess, design P13 first half).
    oneUniquePerTalisman: true,
    // Exchange: every permutation of the unlocked lines' grades equally likely, the unchanged one included (not settled by the log).
    exchangeIdentityAllowed: true,
    // Focus: a focused modifier's weight is multiplied by focusWeight; unique modifiers cannot be focused but can still be drawn.
    focusCanDrawUnique: true,
});

const COMBAT = '/talisman_types/combat';
const SPECIAL = '/talisman_modifier_groups/special';
const idOf = (hrid) => hrid.replace('/talisman_modifiers/', '');
const orbOf = (hrid) => hrid.split('/').pop().replace(/_orb$/, '');

// The rules object every other part of the planner reads.
// talismanType: the talisman type whose modifiers can be drawn (combat by default; the roll-log check also replays other types).
export function makeRules(modifierMap, info, params = {}, talismanType = COMBAT) {
    const p = { ...DEFAULT_RULE_PARAMS, ...params };
    const mods = Object.values(modifierMap)
        .filter((m) => m.talismanTypeHrid === talismanType)
        .sort((a, b) => a.sortIndex - b.sortIndex)
        .map((m) => ({ id: idOf(m.hrid), name: m.name, weight: m.weight, unique: m.groupHrid === SPECIAL, gradeValues: m.gradeValues }));
    const maxGrade = info.maxGrade;
    const gradeOdds = (cap) => {
        const w = [];
        for (let g = 1; g <= maxGrade; g++) w.push(g <= cap ? Math.pow(p.gradeRatio, maxGrade - g) : 0);
        const s = w.reduce((a, b) => a + b, 0);
        return w.map((x) => x / s);
    };
    const orbs = {};
    for (const [hrid, r] of Object.entries(info.rerollInputMap)) {
        orbs[orbOf(hrid)] = {
            item: hrid, mode: r.modeHrid.split('/').pop(), cap: r.gradeCap, lineCount: r.lineCount, minUnlocked: r.minUnlockedCount,
            up: r.shiftUpChance, down: r.shiftDownChance, gradeOdds: r.gradeCap > 0 ? gradeOdds(r.gradeCap) : null,
        };
    }
    const upgrade = {}; // number of lines after the upgrade -> { item, count }
    for (const [n, x] of Object.entries(info.addModifierInputMap)) upgrade[Number(n)] = { item: x.itemHrid, count: x.count };
    return {
        params: p, mods, byId: Object.fromEntries(mods.map((m) => [m.id, m])), maxGrade, maxLines: info.maxModifierCount,
        orbs, upgrade, create: { item: info.createInputItemHrid, count: 1 }, bind: { item: info.lockInputItemHrid, count: 1 },
        createOdds: gradeOdds(p.createGradeCap), gradeOdds, focusWeight: info.focusWeight, focusPickLimit: info.focusPickLimit,
    };
}

// The weight of each modifier for the next drawn line, given the modifiers already on the talisman (`present`, a Set of ids: the lines
// that stay plus the lines drawn so far in this roll) and the focused ids (a Set, or null). Returns [{ id, w }] with w > 0 only.
export function drawWeights(rules, present, focus = null) {
    const anyUnique = rules.params.oneUniquePerTalisman && [...present].some((id) => rules.byId[id]?.unique);
    const out = [];
    for (const m of rules.mods) {
        if (present.has(m.id)) continue;
        if (m.unique && anyUnique) continue;
        if (m.unique && focus && !rules.params.focusCanDrawUnique) continue;
        const w = m.weight * (focus && !m.unique && focus.has(m.id) ? rules.focusWeight : 1);
        if (w > 0) out.push({ id: m.id, w });
    }
    return out;
}

// Probability that the next drawn line is modifier `id` (0 when it cannot be drawn).
export function drawProb(rules, present, id, focus = null) {
    const ws = drawWeights(rules, present, focus);
    const tot = ws.reduce((a, x) => a + x.w, 0);
    const hit = ws.find((x) => x.id === id);
    return hit ? hit.w / tot : 0;
}

const pick = (rng, items, weightOf) => {
    let tot = 0;
    for (const it of items) tot += weightOf(it);
    let r = rng() * tot;
    for (const it of items) { r -= weightOf(it); if (r < 0) return it; }
    return items[items.length - 1];
};
const pickGrade = (rng, odds) => { let r = rng(); for (let g = 0; g < odds.length; g++) { r -= odds[g]; if (r < 0) return g + 1; } return odds.length; };

// One random line drawn onto a talisman whose present modifiers are `present` (the Set is updated).
function drawLine(rng, rules, present, odds, focus, fixedGrade) {
    const ws = drawWeights(rules, present, focus);
    const m = pick(rng, ws, (x) => x.w);
    present.add(m.id);
    return { id: m.id, grade: fixedGrade ?? pickGrade(rng, odds) };
}

const unlockedIdx = (t) => t.lines.map((_, i) => i).filter((i) => i !== t.lock);

// The moves, applied to a full talisman with a random source rng() in [0, 1). Each returns the new talisman (a reroll's result before
// the keep-or-take choice) and never changes its argument. focus: a Set of up to focusPickLimit plain modifier ids.
export function applyMove(rules, t, move, rng, focus = null) {
    const lines = (t?.lines ?? []).map((l) => ({ ...l }));
    const keepIds = (idx) => new Set(idx.map((i) => lines[i].id));
    switch (move) {
        case 'create': {
            const present = new Set();
            return { lines: [drawLine(rng, rules, present, rules.createOdds, null)], lock: -1 };
        }
        case 'upgrade': {
            if (lines.length >= rules.maxLines) throw new Error('upgrade: talisman is full');
            lines.push(drawLine(rng, rules, keepIds(lines.map((_, i) => i)), rules.createOdds, null));
            return { lines, lock: t.lock };
        }
        case 'unlock': return { lines, lock: -1 };
        case 'reshaping': case 'reforging': {
            const un = unlockedIdx(t);
            if (un.length < rules.orbs[move].minUnlocked) throw new Error(move + ': too few unlocked lines');
            const present = keepIds(t.lock >= 0 ? [t.lock] : []);
            for (const i of un) lines[i] = drawLine(rng, rules, present, rules.orbs[move].gradeOdds, null);
            return { lines, lock: t.lock };
        }
        case 'mutation': {
            const un = unlockedIdx(t), o = rules.orbs.mutation;
            if (un.length < o.minUnlocked) throw new Error('mutation: too few unlocked lines');
            const chosen = [];
            const pool = [...un];
            for (let k = 0; k < o.lineCount; k++) chosen.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
            const present = keepIds(lines.map((_, i) => i).filter((i) => !chosen.includes(i)));
            for (const i of chosen.sort((a, b) => a - b)) lines[i] = drawLine(rng, rules, present, o.gradeOdds, null);
            return { lines, lock: t.lock };
        }
        case 'attunement': {
            const o = rules.orbs.attunement;
            for (const i of unlockedIdx(t)) {
                const r = rng();
                const g = lines[i].grade + (r < o.down ? -1 : r < o.down + o.up ? 1 : 0);
                lines[i].grade = Math.min(rules.maxGrade, Math.max(1, g));
            }
            return { lines, lock: t.lock };
        }
        case 'exchange': {
            const un = unlockedIdx(t);
            if (un.length < rules.orbs.exchange.minUnlocked) throw new Error('exchange: too few unlocked lines');
            const grades = un.map((i) => lines[i].grade);
            for (;;) {
                for (let k = grades.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [grades[k], grades[j]] = [grades[j], grades[k]]; }
                if (rules.params.exchangeIdentityAllowed || grades.some((g, k) => g !== lines[un[k]].grade) || grades.every((g) => g === grades[0])) break;
            }
            un.forEach((i, k) => { lines[i].grade = grades[k]; });
            return { lines, lock: t.lock };
        }
        case 'focus': {
            const un = unlockedIdx(t);
            const present = keepIds(t.lock >= 0 ? [t.lock] : []);
            for (const i of un) lines[i] = drawLine(rng, rules, present, null, focus ?? new Set(), lines[i].grade);
            return { lines, lock: t.lock };
        }
        default: {
            const m = /^bind:(\d+)$/.exec(move);
            if (m) { const i = Number(m[1]); if (i >= lines.length) throw new Error('bind: no such line'); return { lines, lock: i }; }
            throw new Error('unknown move ' + move);
        }
    }
}

// The items one move consumes: [{ item, count }] (unlock is free; a reroll's orb is spent whether the result is kept or not).
export function moveInputs(rules, t, move) {
    if (move === 'create') return [rules.create];
    if (move === 'upgrade') return [rules.upgrade[t.lines.length + 1]];
    if (move === 'unlock' || move === 'stop') return [];
    if (move.startsWith('bind:')) return [rules.bind];
    return [{ item: rules.orbs[move].item, count: 1 }];
}
