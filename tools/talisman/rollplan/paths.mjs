// The likely paths of one slot, for the drawings: the rollouts of Method B folded into a few boxes. A box is what the talisman holds that
// the plan wants to end on; everything else on it is only counted as "to reroll". Arrows are the orb or core that led from one box to
// another, with how often it did.
//
// What the plan wants is read from the rollouts' own ends: a class counts from the grade that nine in ten of its final lines reach, when
// at least wantShare of the runs end on it. The unique modifiers it wants are drawn as one ("wanted unique"; `wanted` lists them).
import { MOVE, MOVE_NAME } from './solver.mjs';
import { FIRST_KEPT } from './collapse.mjs';

// runs: [{ mask, steps: [{ move, tries, s }] }], s = the collapsed state after the move. bitOf: unique class -> its bit in mask.
export function foldPaths({ model, classes, bitOf, runs, cut = 0.01, wantShare = 0.02 }) {
    const n = runs.length, isUsed = (c, mask) => bitOf.has(c) && (mask >> bitOf.get(c)) & 1;
    const finals = new Map();
    for (const r of runs) {
        if (!r.steps.length) continue;
        for (const kd of model.kinds[r.steps[r.steps.length - 1].s]) {
            const c = model.classOfKind(kd);
            if (c < FIRST_KEPT || isUsed(c, r.mask)) continue;
            if (!finals.has(c)) finals.set(c, []);
            finals.get(c).push(model.gradeOfKind(kd));
        }
    }
    const good = new Map(), wanted = [];
    for (const [c, g] of [...finals].sort((a, b) => a[0] - b[0])) {
        if (g.length < wantShare * n) continue;
        g.sort((a, b) => a - b);
        good.set(c, g[Math.floor(0.1 * g.length)]);
        wanted.push({ name: classes[c].name, unique: classes[c].unique, fromGrade: good.get(c), linesPerRun: g.length / n });
    }
    const gText = (g) => 'G' + g + (g < model.G ? '+' : '');
    const label = (s, mask) => {
        const parts = new Map();
        let rest = 0, lock = '';
        for (const kd of model.kinds[s]) {
            const c = model.classOfKind(kd), ok = good.has(c) && !isUsed(c, mask) && model.gradeOfKind(kd) >= good.get(c);
            const name = ok ? (classes[c].unique ? 'wanted unique' : classes[c].name + ' ' + gText(good.get(c))) : null;
            if (name) parts.set(name, (parts.get(name) || 0) + 1); else rest++;
            if (model.lock[s] === kd) lock = name ?? 'a line to reroll';
        }
        const t = [...parts].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, q]) => (q > 1 ? q + ' x ' : '') + k);
        if (rest) t.push(rest + ' to reroll');
        return t.join(', ') + (lock ? ' [locked: ' + lock + ']' : '');
    };
    // what the plan spends by situation, for the written rules: lines, the lock, how many lines are a wanted modifier at any grade, and
    // how many of those already have the wanted grade
    const spend = new Map();
    const situation = (s, mask) => {
        let right = 0, top = 0, lock = 'none';
        for (const kd of model.kinds[s]) {
            const c = model.classOfKind(kd), w = good.has(c) && !isUsed(c, mask), g = w && model.gradeOfKind(kd) >= good.get(c);
            right += w; top += g;
            if (model.lock[s] === kd) lock = (w ? (classes[c].unique ? 'unique' : classes[c].name) : 'other') + (g ? ' at grade' : ' below grade');
        }
        return `${model.nLines[s]} lines, lock ${lock}, ${right} right, ${top} at grade`;
    };
    const boxes = new Map(), edges = new Map(), stops = new Map(), paths = [];
    const box = (l) => { let b = boxes.get(l); if (!b) { b = { label: l, visits: 0, orbs: new Float64Array(MOVE_NAME.length) }; boxes.set(l, b); } return b; };
    for (const r of runs) {
        const path = new Set();
        let at = 'no talisman', sit = 'no talisman';
        box(at).visits++;
        for (const x of r.steps) {
            const to = label(x.s, r.mask);
            if (x.move !== MOVE.UNLOCK) box(at).orbs[x.move] += x.tries;
            const sp = spend.get(sit) || {}; sp[MOVE_NAME[x.move]] = (sp[MOVE_NAME[x.move]] || 0) + x.tries / n; spend.set(sit, sp);
            sit = situation(x.s, r.mask);
            if (to === at) continue;
            const k = at + '|' + MOVE_NAME[x.move] + '|' + to, e = edges.get(k) || { from: at, move: MOVE_NAME[x.move], to, n: 0, runs: 0 };
            e.n++; if (!path.has(k)) { e.runs++; path.add(k); }
            edges.set(k, e);
            at = to; box(at).visits++;
        }
        const end = r.steps.length ? at : 'slot left empty';
        stops.set(end, (stops.get(end) || 0) + 1); path.add('stop|' + end);
        paths.push(path);
    }
    const keptE = [...edges].filter(([, e]) => e.runs >= cut * n), keptS = [...stops].filter(([, q]) => q >= cut * n);
    const kept = new Set([...keptE.map(([k]) => k), ...keptS.map(([k]) => 'stop|' + k)]);
    const c = paths.filter((p) => [...p].every((k) => kept.has(k))).length / n;
    const names = new Set(keptE.flatMap(([, e]) => [e.from, e.to]));
    const orbsOf = (b) => Object.fromEntries([...b.orbs].map((q, m) => [MOVE_NAME[m], q / b.visits]).filter((q) => q[1] > 0));
    return {
        runs: n, cut, wanted, spend: Object.fromEntries(spend),
        boxes: [...boxes.values()].filter((b) => names.has(b.label)).map((b) => ({ label: b.label, visitsPerRun: b.visits / n, orbsPerVisit: orbsOf(b), stop: (stops.get(b.label) || 0) / n })),
        edges: keptE.map(([, e]) => ({ from: e.from, move: e.move, to: e.to, odds: e.n / boxes.get(e.from).visits, runShare: e.runs / n })),
        stops: keptS.map(([state, q]) => ({ state, share: q / n })),
        coverage: { share: c, half99: 2.5758 * Math.sqrt((c * (1 - c)) / n) },
    };
}

// The drawing as Graphviz text, on a dark background. Arrow odds: of the times the talisman is in the box, how often it leaves this way.
export function toDot(g, title) {
    const q = (s) => JSON.stringify(String(s)), pc = (x) => (x * 100 < 9.95 ? (x * 100).toFixed(1) : (x * 100).toFixed(0)) + ' %';
    const font = 'fontname="Segoe UI"';
    const out = [
        'digraph g {',
        `  graph [bgcolor="#14161a", fontcolor="#e6e6e6", ${font}, fontsize=18, labelloc=t, rankdir=TB, nodesep=0.3, ranksep=0.55, label=${q(title)}];`,
        `  node [shape=box, style="rounded,filled", fillcolor="#22262e", color="#5b6472", fontcolor="#e6e6e6", ${font}, fontsize=12];`,
        `  edge [color="#8a93a3", fontcolor="#c9d1dc", ${font}, fontsize=10];`,
    ];
    for (const b of g.boxes) {
        const orbs = Object.entries(b.orbsPerVisit).filter(([, x]) => x >= 0.05).sort((a, z) => z[1] - a[1]).slice(0, 3).map(([m, x]) => `${m} x ${x < 10 ? x.toFixed(1) : x.toFixed(0)}`);
        const lines = [b.label.replace(' [', '\n['), ...(orbs.length ? ['uses: ' + orbs.join(', ')] : []), ...(b.stop >= g.cut ? ['STOP here: ' + pc(b.stop) + ' of runs'] : [])];
        out.push(`  ${q(b.label)} [label=${q(lines.join('\n'))}${b.stop >= g.cut ? ', fillcolor="#1f3d2b", color="#5fbf7f"' : ''}];`);
    }
    // an arrow takes the colour of the box it leaves, so two that meet at one point are not read as one arrow with two heads
    const hues = ['#8fb8ff', '#ffb36b', '#8fe0a0', '#e79bf0', '#f2e26b', '#6fdde0', '#ff9a9a', '#c0c7d1'], from = [...new Set(g.edges.map((e) => e.from))];
    const hue = (e) => hues[from.indexOf(e.from) % hues.length];
    for (const e of g.edges) out.push(`  ${q(e.from)} -> ${q(e.to)} [label=${q(e.move + ' ' + pc(e.odds))}, color="${hue(e)}", fontcolor="${hue(e)}", penwidth=${(0.7 + 3.5 * Math.min(1, e.runShare)).toFixed(2)}];`);
    out.push('}');
    return out.join('\n');
}
