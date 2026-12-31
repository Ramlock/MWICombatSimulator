// Test: the foods and the coffees of a player whose race ends with nothing standing, only sets stopped at the run limit (rounds.mjs stopNear). The best of them gets the check
// on fresh runs every pick gets, as a step's does (tools/whatif/nearpick.mjs): it is taken when it passes, and when it does not the player stays as he is. Whole searches on
// the synthetic pool with known gains, on a planet and in a dungeon. Generic players and prices.
// Usage: node tools/test/run-tests.mjs whatif-fill-limit.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { fileURLToPath } from 'node:url';
import { loadScenario } from '../whatif/synthetic.mjs';
import { search, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck();
const source = loadScenario(fileURLToPath(new URL('./synthetic/scenario.json', import.meta.url)));
// Every other food and coffee loses, so the one set with a gain of its own is the only one that can be near Alice's limit (0.12 % of her 850k a day, about 1,000 a day). `loot`: what
// that food (or coffee) adds to the party's loot a day, of which a third is hers; `luck`: what it seems to add besides on the search's own runs, never on fresh ones.
const DEN = { zone: '/actions/combat/chimerical_den', tier: 0 };
function scenario({ op, item, loot, luck = 0, dungeon = false }) {
    const s = structuredClone(source);
    s.effects = [{ match: { op, player: 'Alice', item }, loot, searchBonus: luck }, { match: { op }, loot: -60_000 }];
    if (dungeon) s.model.dungeon = { completedPerHour: 6, failedShare: 0 };
    return s;
}
const run = (what, extra = {}, opts = {}) => search(scenario(what), { ...(what.dungeon ? DEN : {}), levers: what.op === 'food' ? 'foods' : 'drinks', 'max-steps': 0, players: 'Alice,Bob,Cara', ...extra }, opts);
const FOOD = { op: 'food', item: '/items/apple_yogurt' }, COFFEE = { op: 'drink', item: '/items/swiftness_coffee' };
// What happened to Alice: the sets that were about at the limit in the race's last round, what she got, the state each of them has in the result.
function alice(r, stage) {
    const last = r.rounds.filter((x) => x.stage === stage).at(-1), pool = last.pools.filter((p) => p.key.startsWith('Alice:')).flatMap((p) => p.leaders);
    const best = r.result.best[stage].Alice, near = pool.filter((l) => l.status === 'near').map((l) => l.id), mine = r.result.changes.filter((c) => c.player === 'Alice');
    return { near, standing: pool.filter((l) => l.status !== 'near').length, best, near2: mine.filter((c) => c.state === 'near').map((c) => c.id), nearRuns: mine.filter((c) => c.state === 'near').map((c) => c.why.runs), leader: mine.filter((c) => c.state === 'leader').map((c) => c.id), leftOut: r.result.notConfirmed.filter((c) => c.player === 'Alice').map((c) => c.id), ops: r.result.baselineOps.filter((o) => o.player === 'Alice') };
}
const brief = (r, stage) => { const a = alice(r, stage); return JSON.stringify({ ...a, best: { ...a.best, items: a.best?.items?.map((x) => x.item ?? x) } }).slice(0, 900); };

for (const [name, base] of [['foods', FOOD], ['coffees', COFFEE], ['foods in a dungeon', { ...FOOD, dungeon: true }]]) {
    const stage = base.op === 'food' ? 'foods' : 'drinks';
    const yes = await run({ ...base, loot: 9_000 }), a = alice(yes, stage);
    check(a.near.length >= 1 && a.standing === 0, `${name}: her race ends with nothing standing, only sets about at the limit`, brief(yes, stage));
    check(a.best.unchanged !== true && a.ops.some((o) => o.item === base.item) && a.best.fresh?.accepted && a.best.fresh.seeds >= 16, `${name}: the best of them passes its check on fresh runs and is taken`, brief(yes, stage));
    check(a.leader.length === 1 && a.near.includes(a.leader[0]) && !a.near2.includes(a.leader[0]), `${name}: it is listed as taken, no longer as about at the limit`, brief(yes, stage));
    check(['Bob', 'Cara'].every((p) => yes.result.best[stage][p].unchanged), `${name}: a player whose every change loses stays as he is`);
    const no = await run({ ...base, loot: -15_000, luck: 24_000 }), b = alice(no, stage);
    check(b.near.length >= 1 && b.standing === 0 && b.best.unchanged === true && !b.ops.length, `${name}: one that only looked good on the search's runs is not taken`, brief(no, stage));
    check(b.near2.length === b.near.length && !b.near.some((id) => b.leftOut.includes(id)) && b.nearRuns.every((n) => n === (base.dungeon ? 16 : 8)) && no.outcome.stopped === false, `${name}: it stays listed as about at the limit after ${base.dungeon ? 16 : 8} runs, in no left-out list, and the search ends`, brief(no, stage));
}

// Stopped inside that check and resumed: the same end.
{
    const what = { ...FOOD, loot: 9_000 }, ending = (r) => JSON.stringify([r.result.best, r.result.baselineOps, r.result.confirmation, r.result.changes.map((c) => [c.id, c.state, c.seeds, c.buyer])]);
    let ask = null;
    const part = await run(what, {}, { onStart: (stop) => { ask = stop; }, onProgress: (p) => { if (p.stage === 'confirming picks' && p.runsDone > 3) ask.requested = true; } });
    const again = await run(what, {}, { records: part.records }), whole = await run(what);
    check(part.outcome.stopped && part.result.best.foods.Alice?.fresh === undefined && ending(again) === ending(whole), 'stopped inside the check and resumed, the search ends the same', JSON.stringify([part.outcome, part.result?.best]));
}
end();
