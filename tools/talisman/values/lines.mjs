// What one talisman line is worth to one player, in Coin per day, from paired runs of the player's own party: which runs are needed (cellsFor), what a run
// says (gainsOf), and the line values the planner reads (lineValues). Pure: no file, no process. Code doc: docs/codebase/talisman-planner.md.
//
// A cell is the party with one thing changed on the wearer, whose own talismans are taken off in every cell, 'base' included:
//   base              nothing on
//   <line>|G6         one line at grade 6; its lower grades are read off a straight line through 0
//   <unique>|G3, |G6  a unique line at two grades; the grades between and past them are read off the two straight pieces
//   level_<skill>     the skill LEVEL_STEP levels up: what an experience line is worth is read off it, since profit moves with levels, not with experience
// All runs are made at Talisman Power 0, so the values hold for any belt: lineValues scales the lines by the belt's power.
// A cell's gain on a seed is its figure minus the base's on the same seed. Two gains come from the same runs:
//   own     the wearer's equal share of the party's loot (after tax) minus the wearer's own food and drinks
//   party   the whole party's loot (after tax) minus everyone's food and drinks

// The seeds of every cell after each round, and a run's sim hours. The last round gives a line 1,920 sim hours; the early stop is checked after each other one.
export const ROUNDS = [8, 16, 32, 64, 96], HOURS = 20;
export const LEVEL_STEP = 3;
export const SKILLS = ['stamina', 'intelligence', 'attack', 'defense', 'melee', 'ranged', 'magic'];
export const GAINS = ['own', 'party'];
export const BASE = 'base';
const xpSkill = (id) => /^(\w+)_experience$/.exec(id)?.[1] ?? null; // 'combat' for the line that counts for every skill

// Every cell of a measurement: [{ cell, line?, grade?, skill? }], the base first. rules: rollplan/rules.mjs makeRules.
export function cellsFor(rules) {
    const out = [{ cell: BASE }];
    for (const m of rules.mods) {
        if (xpSkill(m.id)) continue;
        for (const grade of m.unique ? [3, rules.maxGrade] : [rules.maxGrade]) out.push({ cell: `${m.id}|G${grade}`, line: m.id, grade });
    }
    for (const skill of SKILLS) out.push({ cell: 'level_' + skill, skill });
    return out;
}

// How long a full measurement may take on `threads` threads, before any run is made: { runs, seconds }, both at most: a line that changes nothing for the player gets
// two seeds only, and an early stop ends it sooner. threadSeconds: the time of one run on one thread: a former measurement's own (values.threadSeconds), else
// what a party of three took on an 8-core PC.
export const THREAD_SECONDS = 8.7;
export function measureTime(rules, threads, threadSeconds = THREAD_SECONDS) {
    const runs = cellsFor(rules).length * ROUNDS.at(-1);
    return { runs, seconds: Math.ceil((runs * threadSeconds) / Math.max(1, threads)) };
}

// The party as every cell sees it: the wearer without talismans and without the belt that holds them (belts: the items), which has no other stat. A new belt or
// a new roll therefore leaves a measurement as it was. No setup given is changed.
export const measuredParty = (setups, wearer, belts) => setups.map((s) => {
    if (s.name !== wearer) return s;
    const { talismans, ...rest } = s;
    return { ...rest, player: { ...s.player, equipment: (s.player.equipment ?? []).filter((e) => !belts.includes(e.itemHrid)) } };
});

// The party's setups for a cell. No setup given is changed.
export function setupsFor(setups, wearer, { line, grade, skill } = {}) {
    if (!setups.some((s) => s.name === wearer)) throw new Error('no player ' + wearer);
    return setups.map((s) => {
        if (s.name !== wearer) return s;
        const out = { ...structuredClone(s), talismans: { power: 0, lines: line ? [{ modifier: line, grade }] : [] } };
        if (skill) { const k = skill + 'Level'; if (!(k in out.player)) throw new Error(`${wearer} has no ${k}`); out.player[k] = Number(out.player[k]) + LEVEL_STEP; }
        return out;
    });
}

// A run's figures in Coin per day, whole: { own, party }. checkpoint: the engine's metrics (tools/whatif/engine-pure.mjs).
export function gainsOf(checkpoint, wearer) {
    const { players, party } = checkpoint, n = Object.keys(players).length;
    const loot = party.profitAfterTaxPerDay + party.consumablesPerDay;
    return { own: Math.round(loot / n - players[wearer].consumablesPerDay), party: Math.round(party.profitAfterTaxPerDay) };
}

// ---- statistics ----
const T95 = [0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086];
const T99 = [0, 63.657, 9.925, 5.841, 4.604, 4.032, 3.707, 3.499, 3.355, 3.25, 3.169, 3.106, 3.055, 3.012, 2.977, 2.947, 2.921, 2.898, 2.878, 2.861, 2.845];
// Two-sided Student t quantile at 95 or 99 %; past 20 degrees of freedom the first two terms of its expansion (good to 0.002).
export function tQuantile(df, level = 99) {
    const table = level === 95 ? T95 : T99;
    if (df < 1) return Infinity;
    if (df < table.length) return table[df];
    const z = level === 95 ? 1.95996 : 2.57583;
    return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df);
}
// { n, m, se } of a list of figures; se is Infinity with fewer than two.
export function statOf(a) {
    const n = a.length, m = a.reduce((x, y) => x + y, 0) / n;
    return { n, m, se: n > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1) / n) : Infinity };
}

// A measurement (the job's values.json, and what every function below reads):
//   { wearer, seeds: [..], cells: { <cell>: { own: [per seed], party: [per seed] } }, none: [cells that change nothing], levels: { <skill>: level }, xpSkills: [..] }
// A cell's list holds its gain over the base on each of `seeds`, in their order; 'base' itself holds its own figures. A cell in `none` has no list.
export const cellGain = (values, cell, gain) => (values.none.includes(cell) ? { n: values.seeds.length, m: 0, se: 0 } : statOf(values.cells[cell][gain]));

// Levels a (1 + bonus) times larger experience is ahead by, at `level`: experience grows by a near-constant factor a level. table: levelExperienceTable.json.
export function levelLead(bonus, level, table) {
    const at = Math.max(2, Math.min(Math.round(level), table.length - 1)); // table[at - 1]: the experience to reach level `at`
    return Math.log(1 + bonus) / Math.log(table[at] / table[at - 1]);
}

// The line values the planner reads: { v: { <line>: [Coin per day at G1..G6] }, se: { <line>: standard error at G6 } } at a belt's Talisman Power (a fraction).
//   count 'sure'   a line counts only when its G6 gain is above 0 with its 95 % range (the rule of the first value table); the others are worth 0
//   count 'least'  every line at the bottom of its 99 % range, 0 when that is below 0
//   count 'most'   every line at the top of its 99 % range: no true value is likely above it (settledWait, wait.mjs)
export function lineValues(values, rules, { power = 0, gain = 'own', count = 'sure', table }) {
    const v = {}, se = {}, scale = 1 + power;
    // 'least' is the bottom of the 99 % range, for the lines a talisman already has (wait.mjs settledDone)
    const read = (cell) => {
        const s = cellGain(values, cell, gain);
        const half = s.se > 0 ? tQuantile(s.n - 1, 99) * s.se : 0, g = count === 'most' ? s.m + half : count === 'least' ? s.m - half : s.m;
        return { ...s, g, counts: count !== 'sure' ? g > 0 : s.m - (s.se > 0 ? tQuantile(s.n - 1, 95) * s.se : 0) > 0 };
    };
    for (const m of rules.mods) {
        const gv = m.gradeValues.map(Math.abs), top = gv[rules.maxGrade - 1], skill = xpSkill(m.id);
        v[m.id] = gv.map(() => 0); se[m.id] = 0;
        if (skill) {
            const reached = (skill === 'combat' ? SKILLS : [skill]).filter((s) => values.xpSkills.includes(s));
            const parts = reached.map((s) => ({ ...read('level_' + s), level: values.levels[s] })).filter((p) => p.counts);
            v[m.id] = gv.map((b) => parts.reduce((a, p) => a + Math.max(0, p.g / LEVEL_STEP) * levelLead(b * scale, p.level, table), 0));
            se[m.id] = Math.sqrt(parts.reduce((a, p) => a + (p.se / LEVEL_STEP * levelLead(top * scale, p.level, table)) ** 2, 0));
        } else if (m.unique) {
            const lo = read(m.id + '|G3'), hi = read(`${m.id}|G${rules.maxGrade}`);
            if (!hi.counts) continue;
            const x3 = gv[2], at = (x) => (x <= x3 ? (lo.g * x) / x3 : lo.g + ((hi.g - lo.g) * (x - x3)) / (top - x3));
            v[m.id] = gv.map((x) => Math.max(0, at(x * scale)));
            se[m.id] = hi.se * scale;
        } else {
            const hi = read(`${m.id}|G${rules.maxGrade}`);
            if (!hi.counts) continue;
            v[m.id] = gv.map((x) => Math.max(0, (hi.g * x * scale) / top));
            se[m.id] = hi.se * scale;
        }
    }
    return { v, se };
}

// The 99 % half-width of what a mix of lines earns per day, from the same paired seeds: the mix's gain is worked out on every seed by itself, so what the lines'
// errors share (all are compared with the same base runs) is in it. mix: { <line>: [copies at G1..G6] }, copies fractional, a copy that only replaces another
// one counted as -1 at the other's grade. Only lines that count in the plan ('sure') add to it.
export function marginOf(values, rules, { power = 0, gain = 'own', table }, mix) {
    const { v } = lineValues(values, rules, { power, gain, table }), per = values.seeds.map(() => 0), scale = 1 + power;
    const on = (cell) => (values.none.includes(cell) ? null : values.cells[cell][gain]);
    const add = (cell, w) => { const a = on(cell); if (a && w) a.forEach((x, i) => { per[i] += w * x; }); };
    for (const [id, copies] of Object.entries(mix)) {
        const m = rules.byId[id], gv = m.gradeValues.map(Math.abs), top = gv[rules.maxGrade - 1], skill = xpSkill(id);
        if (!v[id].some((x) => x > 0)) continue;
        copies.forEach((w, g) => {
            const x = gv[g] * scale;
            if (!w) return;
            if (skill) {
                for (const s of (skill === 'combat' ? SKILLS : [skill]).filter((k) => values.xpSkills.includes(k))) {
                    const st = cellGain(values, 'level_' + s, gain);
                    if (st.m - (st.se > 0 ? tQuantile(st.n - 1, 95) * st.se : 0) > 0) add('level_' + s, (w * levelLead(x, values.levels[s], table)) / LEVEL_STEP);
                }
            } else if (m.unique) {
                const x3 = gv[2], hi = x <= x3 ? 0 : (x - x3) / (top - x3);
                add(id + '|G3', w * (x <= x3 ? x / x3 : 1 - hi)); add(`${id}|G${rules.maxGrade}`, w * hi);
            } else add(`${id}|G${rules.maxGrade}`, (w * x) / top);
        });
    }
    const s = statOf(per);
    return s.se > 0 ? tQuantile(s.n - 1, 99) * s.se : 0;
}
