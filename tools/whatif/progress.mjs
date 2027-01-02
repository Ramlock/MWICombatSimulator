// The what-if search's progress as stacked parts (one row per part of the search). Pure: `createParts(plan)` returns a
// tracker; `sync(progress)` takes the optimizer's progress object (its `stage` string, runs and eta) and returns the
// array of parts for progress.json and the runner.
//
// plan: { stages: [{ k, h }], keep: [n, ...], candidates: n, maxSteps: n } (candidates = the pool entering the screen).
// Every bar is there from the start: the screen, one halving per further stage, a grey 'steps' row (up to maxSteps
// greedy steps) and a grey 'confirmation' row. The waiting halvings carry `runsUpTo` (the pool they would get times
// their seeds; a cached run is not counted, so the real count can be lower). When greedy step k starts it takes the
// 'steps' row's place; a grey 'moreSteps' row ({ stepsLeft: maxSteps - k }, hidden at 0 and once the confirmation has
// started) follows the steps and stays above the grey confirmation. Rows are added as steps start, so the count grows.
// With plan.kinds (the ticked ones of the foods and drinks levers, in that order) a part comes first for each: 'foods' (Stage F) and 'drinks' (Stage D), each its
// own three halvings run as one part; the runner reports stage 'foods' / 'drinks' and the part shows the current batch).
// With plan.loadouts (how many characters have their ability loadout searched) each one has its rows after the foods and drinks: 'loadout-sets', then
// 'loadout-specials' (a tank only, so it is there once it runs), 'loadout-orders'; after every character's, with plan.loadoutFinal (the profit goal), 'loadout-final' of each (its best
// ones at the character's real levels, with books): the order core.mjs runs them in; index = the character's place among them, from 1.
// With plan.charms (the charms stage runs) its row 'charms' follows them, before the screen.
// A row whose winner is under its pick check carries checking, checkWhat ({ player, desc }), checkWho (foods and drinks: { index, of }), checkDone / checkPlanned;
// a row whose winner a check left out carries failed ([{ stage, player, desc, seeds, gainPerUser, sePerUser, buyerNet?, buyerNetSe? }], in order); a race row carries
// candidates (all of the stage's candidates, the bar's total), back (progress.stageBack: the changes a winner left out by its check brought back into the race), nearby (progress.stageNearby: the values around the leading trigger change that joined the race and still stand in it: nearby.mjs), lastLook (progress.stageLastLook: the far jumps of houses and shrines this stage measured once more before the search ends; 0 = none) and, while a resumed round runs, kept ({ kept, total }: its runs the record held).
// The 'base' row (stage 'base') is there only once it runs: a search whose first race picked nothing measures the setup as it is on longer runs.
// A part: { kind: 'foods'|'drinks'|'screen'|'halving'|'charms'|'steps'|'step'|'moreSteps'|'base'|'confirmation', index, state: 'waiting'|'running'|
// 'done'|'skipped' (the part never started and will not: the search is finished, or has gone past it), runsPlanned, runsDone, runsUpTo (waiting halving), candidatesLeft, etaSeconds, maxSteps ('steps'),
// stepsLeft ('moreSteps'), and on a part of a race stage: round, phase ('search', the one phase of a round), contending, paused, dropped, simHours
// (the stage's counters: runs and simHours are cumulative over the stage, dropped never falls; contending and paused are the last finished
// round's and may rise and fall, so the window shows them as numbers). A part with a round has no bar: a race stage has no known total. }. A stop leaves the running part running: the rows stay as they were.

export function createParts(plan) {
    const { stages, keep = [], maxSteps, kinds = [], loadouts = 0, loadoutPlayers = [], loadoutFinal = false, loadoutParty = false, charms = false, had = () => ({ runs: 0, hours: 0 }) } = plan; const noFinals = new Set(); // had(stage): the runs a stage has made (stageruns.mjs), those from before a stop too; // loadoutParty: a dungeon (loadoutparty.mjs), whose auras come first and whose second pass and final check are of the whole party
    // Pool entering each stage: the screen gets every candidate, each halving at most the survivors of the one before. A cut keeps
    // "keep" free AND "keep" paid candidates, so up to twice "keep" enter the next stage. Unknown until setCandidates (the rest of the
    // search is built on the foods and drinks Stages F and D choose).
    const poolsOf = () => {
        const pools = [];
        let pool = plan.candidates;
        for (let si = 0; si < stages.length; si++) {
            pools.push(pool);
            if (si < stages.length - 1) pool = pool == null ? null : Math.min(pool, 2 * (keep[si] ?? pool));
        }
        return pools;
    };
    // The pick check (core.mjs confirmPick, a set's measureSet) is drawn on the row of the race stage it checks the winner of (progress.checkingStage:
    // foods, drinks, the screen or a greedy step): one code flow whatever the row's kind. Its runs are the optimizer's distinct pick-check runs
    // (progress.picksPlanned / picksDone, global and never dropping), counted from where they stood when this check began (chkBase, reset at each new
    // check of a row: a row whose winner failed its check searches again and checks its next winner from 0).
    const seen = { planned: 0, done: 0 }, chkBase = {};
    let curChk = null; // the part key of the row whose check ran at the last message
    const rows = []; // started parts, in order: { kind, index, runsPlanned, runsDone, candidatesLeft, etaSeconds, state }
    const parse = (stage) => {
        if (stage === 'screen') return { kind: 'screen', index: 0 };
        if (kinds.includes(stage)) return { kind: stage, index: 0 };
        let m = /^loadout (auras|sets|specials|orders|again|party|final) (\d+)$/.exec(stage);
        if (m) return { kind: 'loadout-' + m[1], index: Number(m[2]) };
        m = /^halving (\d+)$/.exec(stage);
        if (m) return { kind: 'halving', index: Number(m[1]) };
        m = /^greedy step (\d+)$/.exec(stage);
        if (m) return { kind: 'step', index: Number(m[1]) };
        if (stage === 'confirmation' || stage === 'base' || stage === 'charms') return { kind: stage, index: 0 };
        return null;
    };
    // A bar never goes back: the highest part of `full` it has shown.
    const highest = (was, done, all, full) => Math.max(was ?? 0, all > 0 ? Math.min(full, (full * done) / all) : 0);
    // The search's name of a row's stage (parse's inverse).
    const stageOf = (kind, index) => (kind === 'step' ? `greedy step ${index}` : kind === 'halving' ? `halving ${index}` : kind.startsWith('loadout-') ? `${kind.replace('-', ' ')} ${index}` : kind);
    // A row that waits in a resumed search, its stage run before the stop: the runs it had stay on it until the replay is there.
    const hadBefore = (kind, index) => { const n = had(stageOf(kind, index)); return n.runs > 0 ? { runs: n.runs, simHours: n.hours } : {}; };
    const sameRow = (r, k) => r.kind === k.kind && r.index === k.index;
    return {
        setCandidates(n) { plan.candidates = n; },
        // The character at place i has no loadout to check at the real levels (its stage was skipped): it has no such row.
        noFinal(i) { noFinals.add(i); },
        sync(progress) {
            const key = parse(progress.stage), confirming = progress.stage === 'confirming picks';
            // The row the check runs on: the stage the core names (checkingStage; an older record names only a foods or drinks stage, in `checking`).
            const chk = confirming ? parse(progress.checkingStage ?? (kinds.includes(progress.checking) ? progress.checking : '')) : null;
            // A new check of a row counts from where the global counts stood before its first message (that message already carries its planned runs).
            const chkId = chk ? chk.kind + ':' + chk.index : null;
            if (chkId && chkId !== curChk) chkBase[chkId] = { planned: seen.planned, done: seen.done };
            curChk = chkId;
            if (progress.picksPlanned !== undefined) { seen.planned = progress.picksPlanned; seen.done = progress.picksDone ?? 0; }
            for (const r of rows) {
                r.checking = !!chk && sameRow(r, chk);
                if (r.checking) { r.checkWho = progress.checkingWho ?? null; r.checkWhat = progress.checkingWhat ?? null; r.checkPlanned = Math.max(0, seen.planned - chkBase[chkId].planned); r.checkDone = Math.min(r.checkPlanned, Math.max(0, seen.done - chkBase[chkId].done)); }
                else { delete r.checkWho; delete r.checkWhat; delete r.checkPlanned; delete r.checkDone; }
            }
            // A winner its check left out (progress.checkFailed: the stage, the change, the check's figures): kept on its row, every one in order, so the row
            // names it while its search goes on (the race brings candidates back and may check another winner) and after it ends.
            const failed = progress.checkFailed, fKey = failed ? parse(failed.stage) : null, fRow = fKey ? rows.find((r) => sameRow(r, fKey)) : null;
            if (fRow) { const id = JSON.stringify(failed); if (!(fRow.failed || []).some((f) => JSON.stringify(f) === id)) fRow.failed = [...(fRow.failed || []), failed]; }
            if (confirming) { for (const r of rows) r.state = 'done'; }
            if (progress.stage === 'done') for (const r of rows) r.state = 'done';
            else if (key) {
                for (const r of rows) if (!sameRow(r, key)) r.state = 'done';
                let row = rows.find((r) => sameRow(r, key));
                if (!row) { row = { ...key, state: 'running', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null }; rows.push(row); }
                // A race stage that has ended (progress.stageEnded names it) is done whatever message comes next: pick checks and the like.
                const ended = progress.stageEnded ? parse(progress.stageEnded) : null;
                row.state = ended && sameRow(row, ended) ? 'done' : 'running';
                if (row.state === 'done' && progress.stageSkipped) row.skipped = true; // a stage the user ended with Skip: its round was cut, not finished (progress.stageSkipped, core.mjs)
                const round = progress.round === undefined ? null : progress.round + (progress.roundsBefore ?? 0); // the stage's rounds, counted on over its races
                row.runsPlanned = progress.runsPlanned ?? 0;
                row.runsDone = progress.runsDone ?? 0;
                row.candidatesLeft = progress.candidatesLeft ?? null;
                row.etaSeconds = progress.etaSeconds ?? null;
                // The bar of a part never goes back: a part that runs several batches (each batch restarts its own counts) or whose planned runs grow
                // keeps the highest fraction it has shown (`fill`, 0 to 1); the panel draws the bar from it.
                row.fill = highest(row.fill, row.runsDone, row.runsPlanned, 1);
                // The round being run, its phase ('search') and the stage's own totals (see race() in core.mjs): carried only
                // when the stage reports a round, so a part of an older run keeps its shape.
                // The runs of the round the record kept from before a stop (core.mjs ensure: progress.runsKept names its stage and round): on that row while that round runs.
                const rk = progress.runsKept;
                if (rk && parse(rk.stage) && sameRow(row, parse(rk.stage)) && (rk.round ?? null) === (progress.round ?? null)) row.kept = { kept: rk.kept, total: rk.total };
                else if (row.kept && round !== row.keptRound) delete row.kept;
                if (row.kept) row.keptRound = round;
                // The percent bar of a race row (`ruledPct`): its changes ruled out, about at the limit or tied with the best; one that comes back leaves the counts, not the bar.
                if (progress.round !== undefined) row.ruledPct = highest(row.ruledPct, (progress.stageDropped ?? 0) + (progress.stageNear ?? 0) + (progress.stageTied ?? 0), progress.stageCandidates, 100);
                if (progress.round !== undefined) Object.assign(row, { round, phase: progress.phase, candidates: progress.stageCandidates ?? null, contending: progress.stageContending, paused: progress.stagePaused, dropped: progress.stageDropped, near: progress.stageNear ?? 0, tied: progress.stageTied ?? 0, back: progress.stageBack ?? 0, nearby: progress.stageNearby ?? 0, lastLook: Math.max(row.lastLook ?? 0, progress.stageLastLook ?? 0), acceptable: progress.stageAcceptable ?? 0, separate: progress.stageSeparate ?? null, runs: progress.stageRuns, simHours: progress.stageSimHours });
            }
            // The race row the search is still on after its race ended (`toCheck`): its winner's check is not over, and one that fails takes the race up again. Not when the race left nothing to check (stageToCheck false; an older record does not say).
            const on = chk ?? key;
            if (on || progress.stage === 'done') for (const r of rows) { if (on && r.state === 'done' && r.round !== undefined && sameRow(r, on) && (chk || progress.stageToCheck !== false)) r.toCheck = true; else delete r.toCheck; }
            // 'stopped', 'probe' and 'start' change no row.
            for (const r of rows) if (r.state === 'done') { r.runsDone = r.runsPlanned; r.etaSeconds = 0; }
            const out = [];
            for (const kind of kinds) {
                const r = rows.find((x) => x.kind === kind);
                out.push(r ? { ...r } : { kind, index: 0, state: 'waiting', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null, ...hadBefore(kind, 0) });
            }
            const every = Array.from({ length: loadouts }, (_, i) => i + 1), own = every.flatMap((i) => ['loadout-sets', 'loadout-specials', 'loadout-orders'].map((kind) => [kind, i]));
            const loadoutRows = loadoutParty && loadouts ? [...(loadouts > 1 ? [['loadout-auras', 1]] : []), ...own, ...every.map((i) => ['loadout-again', i]), ['loadout-party', 1]] : [...own, ...(loadoutFinal ? every.filter((i) => !noFinals.has(i)).map((i) => ['loadout-final', i]) : [])];
            for (const [kind, i] of loadoutRows) {
                const r = rows.find((x) => x.kind === kind && x.index === i);
                // player: whose it is; goOn, of (progress.loadoutKept, by stage): how many of its loadouts went on to the next, of how many.
                const kept = progress.loadoutKept?.[`${kind.replace('-', ' ')} ${i}`], who = { ...(loadoutPlayers[i - 1] && kind !== 'loadout-auras' && kind !== 'loadout-party' ? { player: loadoutPlayers[i - 1] } : {}), ...(loadoutParty ? { party: true } : {}), ...(kept ? { goOn: kept.kept, of: kept.of } : {}) };
                if (r || !['loadout-specials', 'loadout-again'].includes(kind)) out.push(r ? { ...r, ...who } : { ...who, kind, index: i, state: 'waiting', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null, ...hadBefore(kind, i) });
            }
            if (charms) { const r = rows.find((x) => x.kind === 'charms'); out.push(r ? { ...r } : { kind: 'charms', index: 0, state: 'waiting', runsPlanned: 0, runsDone: 0, candidatesLeft: null, etaSeconds: null, ...hadBefore('charms', 0) }); }
            for (let si = 0; si < stages.length; si++) {
                const kind = si === 0 ? 'screen' : 'halving';
                const r = rows.find((x) => x.kind === kind && x.index === si);
                out.push(r ? { ...r } : waiting(kind, si, poolsOf()[si], stages[si].k));
            }
            const steps = rows.filter((r) => r.kind === 'step'), conf = rows.find((r) => r.kind === 'confirmation'), baseRow = rows.find((r) => r.kind === 'base');
            if (!steps.length) out.push({ kind: 'steps', index: 0, state: 'waiting', maxSteps });
            for (const r of steps) out.push({ ...r });
            // The row of greedy step k is named "Change k+1" (the screen is change 1), so after it maxSteps - (k+1) changes can still be chosen.
            const k = steps.length ? steps[steps.length - 1].index : 0, more = maxSteps - k - 1;
            if (steps.length && more > 0 && !conf) out.push({ kind: 'moreSteps', index: k, state: 'waiting', stepsLeft: more });
            if (baseRow) out.push({ ...baseRow });
            out.push(conf ? { ...conf } : { kind: 'confirmation', index: 0, state: 'waiting', ...hadBefore('confirmation', 0) });
            // A finished search (progress.stage 'done'): a part that never started will not run any more, so it is 'skipped' (the window says so, with no bar), and
            // the 'moreSteps' row (the steps the search could still have taken) goes. A part that ran is as it was.
            // While it runs, the same holds for a part that stands over one that has started: the search has gone past it (a stage with nothing to try, or after one the user ended).
            const past = progress.stage === 'done' ? out.length : out.findLastIndex((r) => r.state !== 'waiting');
            return out.filter((r, i) => i > past || r.kind !== 'moreSteps').map((r) => { if (r.state !== 'waiting' || out.indexOf(r) > past) return r; const { runsUpTo, ...rest } = r; return { ...rest, state: 'skipped' }; });
        },
    };
    function waiting(kind, index, poolSize, seeds) {
        return { kind, index, state: 'waiting', runsPlanned: 0, runsDone: 0, ...(poolSize == null ? {} : { runsUpTo: poolSize * seeds }), candidatesLeft: poolSize ?? null, etaSeconds: null, ...hadBefore(kind, index) };
    }
}
