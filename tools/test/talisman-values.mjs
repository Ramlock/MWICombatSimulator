// Test: what each talisman line is worth to a player (tools/talisman/values/): the cells, the line values read off them, the early stop, and the runner's
// job (tools/whatif/runner/talisman-job.mjs) with its stop, resume and early stop, on a synthetic scenario; then a few short runs of the real engine.
// Invented players and prices only. Usage: node tools/test/talisman-values.mjs        Exit code 0 on pass, 1 on fail.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRules, readData } from '../talisman/rollplan/game-data.mjs';
import { marketPrices, planItems } from '../talisman/rollplan/prices.mjs';
import { makeJointPlanner } from '../talisman/rollplan/joint.mjs';
import { BASE, LEVEL_STEP, cellsFor, gainsOf, levelLead, lineValues, measuredParty, setupsFor, statOf, tQuantile } from '../talisman/values/lines.mjs';
import { beltWorn, beltsOf, noEarlyStop, settledWait } from '../talisman/values/wait.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, name, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  ' + extra)); if (!ok) fails++; };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const rules = loadRules(), items = readData('itemDetailMap.json'), actions = readData('actionDetailMap.json');
const table = JSON.parse(readFileSync(path.join(root, 'tools/whatif/levelExperienceTable.json'), 'utf8')).table;
const sc = JSON.parse(readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8'));
const wearer = sc.players[0].name;

// ---- the cells ----
const cells = cellsFor(rules), uniques = rules.mods.filter((m) => m.unique), xp = rules.mods.filter((m) => m.id.endsWith('_experience')), plain = rules.mods.filter((m) => !m.unique && !xp.includes(m));
check(cells[0].cell === BASE && cells.length === 1 + plain.length + 2 * uniques.length + 7, `cells: the base, ${plain.length} plain lines at G6, ${uniques.length} unique ones at G3 and G6, 7 skills`, String(cells.length));
check(!cells.some((c) => /experience/.test(c.cell)), 'cells: an experience line is not run itself');
{
    const party = structuredClone(sc.players); party[0].talismans = { power: 0.2, lines: [{ modifier: 'armor', grade: 6 }] }; party[1].talismans = { power: 0.1, lines: [{ modifier: 'threat', grade: 2 }] };
    const before = JSON.stringify(party), base = setupsFor(party, wearer, cells[0]), one = setupsFor(party, wearer, { line: 'smite', grade: 3 }), up = setupsFor(party, wearer, { skill: 'melee' });
    check(JSON.stringify(base[0].talismans) === '{"power":0,"lines":[]}' && base[1] === party[1], 'a cell: the wearer\'s own talismans come off, the others keep theirs');
    check(JSON.stringify(one[0].talismans) === '{"power":0,"lines":[{"modifier":"smite","grade":3}]}', 'a cell: one line at its grade, at Talisman Power 0');
    check(up[0].player.meleeLevel === party[0].player.meleeLevel + LEVEL_STEP && JSON.stringify(party) === before, 'a cell: a skill some levels up; the party given is not changed');
}
{
    const g = gainsOf({ players: { A: { consumablesPerDay: 10 }, B: { consumablesPerDay: 50 } }, party: { profitAfterTaxPerDay: 940, consumablesPerDay: 60 } }, 'A');
    check(g.own === 490 && g.party === 940, 'a run\'s figures: own is the equal share of the loot less the wearer\'s supplies, party is all of it less everyone\'s', JSON.stringify(g));
}
check(near(tQuantile(7), 3.499) && Math.abs(tQuantile(40) - 2.704) < 0.003 && Math.abs(tQuantile(95) - 2.629) < 0.002 && Math.abs(tQuantile(30, 95) - 2.042) < 0.002, 'the Student t quantiles, from the table and past it');

// ---- the line values ----
// Exact figures (every seed the same): a cell's gain is what the list says.
const flat = (gains, more = {}) => {
    const lists = Object.fromEntries(cells.filter((c) => gains[c.cell] !== undefined).map((c) => [c.cell, { own: Array(8).fill(gains[c.cell]), party: Array(8).fill(3 * gains[c.cell]) }]));
    return { wearer, seeds: [1, 2, 3, 4, 5, 6, 7, 8], cells: { base: { own: Array(8).fill(1e6), party: Array(8).fill(3e6) }, ...lists }, none: cells.map((c) => c.cell).filter((c) => c !== BASE && !(c in lists)), levels: { magic: 100, stamina: 90 }, xpSkills: ['magic', 'stamina'], ...more };
};
{
    const values = flat({ 'magic_damage|G6': 8e5, 'smite|G3': 3e5, 'smite|G6': 9e5, 'armor|G6': -1e5, level_magic: 3e5, level_stamina: 6e4 });
    const { v, se } = lineValues(values, rules, { power: 0.1, table }), gv = rules.byId.magic_damage.gradeValues;
    check(v.magic_damage.every((x, g) => near(x, 8e5 * gv[g] / gv[5] * 1.1)) && se.magic_damage === 0, 'a plain line: a straight line through its G6 gain, times 1 + Talisman Power');
    const sv = rules.byId.smite.gradeValues, at = (x) => (x <= sv[2] ? 3e5 * x / sv[2] : 3e5 + 6e5 * (x - sv[2]) / (sv[5] - sv[2]));
    check(v.smite.every((x, g) => near(x, at(sv[g] * 1.1))) && !near(v.smite[5], 9.9e5), 'a unique line: through its G3 and G6 gains, each grade read at the grade value the power gives');
    check(v.armor.every((x) => x === 0) && v.threat.every((x) => x === 0), 'a line that costs profit, and one that changes nothing, are worth 0');
    const lead = (b, l) => levelLead(b * 1.1, l, table);
    check(near(v.magic_experience[5], 1e5 * lead(0.06, 100)) && near(v.combat_experience[0], 1e5 * lead(0.01, 100) + 2e4 * lead(0.01, 90)) && v.ranged_experience[5] === 0, 'an experience line: the levels it is ahead by times what a level is worth, for each skill that gets experience');
    check(near(lineValues(values, rules, { gain: 'party', table }).v.magic_damage[5], 2.4e6), 'the party\'s gain comes from the same runs');
    const noisy = flat({ 'magic_damage|G6': 8e5, 'thorns|G6': 0 }); noisy.cells['thorns|G6'].own = [4e5, -3e5, 2e5, -2e5, 3e5, -1e5, 1e5, 0];
    const s = statOf(noisy.cells['thorns|G6'].own);
    check(lineValues(noisy, rules, { table }).v.thorns[5] === 0 && near(lineValues(noisy, rules, { table, count: 'most' }).v.thorns[5], s.m + 3.499 * s.se), 'an unproven line is worth 0 in the plan, and the top of its 99 % range in the early stop\'s check');
}

// ---- the early stop's check ----
const belts = beltsOf(items);
check(belts.map((b) => `${b.slots}:${b.power}`).join() === '1:0.1,2:0.15,3:0.2,3:0.216', 'the game\'s talisman belts: 1, 2 and 3 slots at 10, 15 and 20 %, and the refined one at 21.6 %', JSON.stringify(belts));
// Invented prices; k scales them all.
const PRICE = { basic_talisman_core: 20e6, advanced_talisman_core: 60e6, expert_talisman_core: 200e6, reshaping_orb: 15e6, focus_orb: 70e6, reforging_orb: 60e6, mutation_orb: 150e6, exchange_orb: 150e6, attunement_orb: 200e6, binding_orb: 400e6, talisman_belt: 60e6, dragon_belt: 400e6, orions_belt: 1500e6 };
const marketAt = (k) => ({ timestamp: 1798322760, marketData: Object.fromEntries(Object.entries(PRICE).map(([i, a]) => ['/items/' + i, { 0: { a: Math.round(a * k), b: 1 } }])) });
const rich = flat(Object.fromEntries([...plain.map((m, i) => [m.id + '|G6', Math.max(0, 9e5 - 3e4 * i)]), ...uniques.flatMap((m) => [[m.id + '|G3', 3e5], [m.id + '|G6', 7e5]])]));
const ctx = { rules, items, table, actions };
{
    const dear = settledWait(rich, ctx, { limit: 180, gain: 'own', market: marketAt(1) }), cheap = settledWait(rich, ctx, { limit: 180, gain: 'own', market: marketAt(0.05) }), party = settledWait(rich, ctx, { limit: 1000, gain: 'party', market: marketAt(1) });
    check(dear.settled && dear.belts.length === 3 && !dear.belts.some((b) => /refined/.test(b.item)) && dear.belts.every((b) => b.most < b.cost), 'dear prices: "wait" is settled, for each belt that has a price (the refined one has none here)', JSON.stringify(dear));
    check([cheap, party].every((c) => !c.settled && c.belts.at(-1).most >= c.belts.at(-1).cost), 'prices at a twentieth, or a long limit with the party\'s gain: not settled, and it ends at the first belt that may pay', JSON.stringify({ cheap, party }));
    // Against the whole planner at the same limit: what the check allows a belt is never less than what the plan earns.
    const rows = [], few = flat(Object.fromEntries([...plain.map((m, i) => [m.id + '|G6', Math.max(0, 9e5 - 6e4 * i)]), ['smite|G3', 3e5], ['smite|G6', 7e5]])); // one unique line of worth: the full planner's time grows fast with them
    for (const [k, limit] of [[0.1, 365]]) for (const b of belts.slice(0, 1)) {
        const { v } = lineValues(few, rules, { power: b.power, table }), pr = marketPrices(marketAt(k), planItems(rules), actions);
        const plan = makeJointPlanner({ rules, values: v, prices: pr, opts: { tiers: 2, top: 0 } }).lookup(limit, null, [], b.slots);
        const most = settledWait(few, ctx, { limit, gain: 'own', market: marketAt(k) }).belts.find((x) => x.slots === b.slots).most;
        rows.push({ k, slots: b.slots, plan: Math.round(plan.value), most });
    }
    check(rows.every((r) => r.plan > 0 && r.most >= r.plan * 0.995), 'the check never allows a belt less than the full plan earns (1 slot)', JSON.stringify(rows));
    console.log('     ' + JSON.stringify(rows));
}
{
    const belted = structuredClone(sc.players[0]); belted.player.equipment.push({ itemLocationHrid: '/item_locations/belt', itemHrid: '/items/dragon_belt', enhancementLevel: 0 });
    check(beltWorn(sc.players[0], items) === null && beltWorn(belted, items)?.slots === 2, 'the belt a setup wears');
    const on = beltWorn(belted, items).item;
    check(noEarlyStop({ limit: 1 }, on) === 'belt' && noEarlyStop(null, null) === 'no limit' && noEarlyStop({ limit: 1 }, null) === null && noEarlyStop({ limit: 1, talismans: [null, null] }, on) === null, 'no early stop for a player who has a belt and did not say its talismans, or with no limit');
}

// ---- the runner's job, on the scenario ----
const tmp = mkdtempSync(path.join(tmpdir(), 'mwi-talisman-values-'));
try {
    const R = await import('../whatif/runner/server.mjs');
    const { ROUNDS } = await import('../whatif/runner/talisman-job.mjs');
    sc.model.msPerRun = 0; sc.model.expBySkill = { [wearer]: { melee: 5e5, stamina: 1e5 } };
    // Loot a day for the party of three: a line of 900k is worth 300k to the wearer.
    sc.cells = { 'melee_damage|G6': { loot: 9e5 }, 'melee_accuracy|G6': { loot: 6e5 }, 'critical_rate|G6': { loot: 4e5, supplies: { [wearer]: 2e4 } }, 'smite|G3': { loot: 3e5 }, 'smite|G6': { loot: 7e5 }, level_melee: { loot: 3e5 }, level_stamina: { loot: 1e4 } };
    const scFile = path.join(tmp, 'scenario.json'), slowFile = path.join(tmp, 'slow.json');
    writeFileSync(scFile, JSON.stringify(sc)); writeFileSync(slowFile, JSON.stringify({ ...sc, model: { ...sc.model, msPerRun: 40 } }));
    const serve = async (file, dir) => {
        const runner = R.createRunner({ resultsDir: path.join(tmp, dir), synthetic: file, lowPriority: false }), url = await runner.listen(0);
        const api = async (p, body) => { const r = await fetch(url + p.slice(1), body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
        const end = async (id, ms = 180000) => { for (const t = Date.now(); ;) { const s = (await api('/api/talisman/' + id)).body; if (s.state !== 'running' || Date.now() - t > ms) return s; await sleep(100); } };
        return { runner, api, end };
    };
    const lines = (dir, id) => readFileSync(path.join(tmp, dir, 'talisman', id, 'values', 'runs.jsonl'), 'utf8').trim().split('\n').length;
    const request = { goal: 'profit', options: { zone: '/actions/combat/fly', tier: 0 } }, wait = { limit: 180, gain: 'own', market: marketAt(1) };
    const theJob = async () => {
        const { runner, api, end } = await serve(scFile, 'a');
        for (const [bad, what] of [[{ request, player: 'Nobody' }, 'a player who is not in the party'], [{ request, player: wearer, decision: { ...wait, limit: 0 } }, 'a limit of 0'], [{ request, player: wearer, decision: { ...wait, gain: 'all' } }, 'an unknown gain'], [{ request, player: wearer, decision: { ...wait, market: {} } }, 'a market that is none'], [{ request, player: wearer, decision: { ...wait, talismans: [{ lines: [{ id: 'armor' }] }] } }, 'a talisman line with no grade']]) check((await api('/api/talisman', bad)).status === 400, 'refused: ' + what);
        const st = await api('/api/talisman', { request, player: wearer, decision: wait }), id = st.body.id;
        check(st.status === 200 && /^[0-9a-f]{12}$/.test(id), 'started', JSON.stringify(st.body));
        const blocked = await api('/api/search', { setups: sc.players, options: request.options, goal: 'profit' });
        check(blocked.status === 409 && blocked.body.talisman === id, 'a search waits while it runs (409, names it)', JSON.stringify(blocked.body));
        let s = await end(id);
        check(s.state === 'done' && s.values.full === false && s.values.early?.round === 1 && s.values.seeds.length === ROUNDS[0], '"wait" was settled after the first round, and the rest was not run', s.error ?? JSON.stringify({ state: s.state, early: s.values?.early }));
        check(s.values.none.length === cells.length - 1 - Object.keys(sc.cells).length && s.values.none.includes('level_magic') && !s.values.none.includes('smite|G3'), 'the cells that change nothing got two seeds and no more', String(s.values.none.length));
        const early = lines('a', id);
        check(early === 2 * cells.length + (ROUNDS[0] - 2) * (1 + Object.keys(sc.cells).length), 'the runs made: 2 seeds of every cell, then 6 more of those that matter', String(early));
        const { v } = lineValues(s.values, rules, { table });
        check(near(v.melee_damage[5], 3e5, 0.1) && near(v.critical_rate[5], 4e5 / 3 - 2e4, 0.2) && near(v.smite[2], 1e5, 0.3) && v.melee_experience[5] > 0 && v.magic_damage[5] === 0, 'the line values are the scenario\'s own', JSON.stringify({ md: v.melee_damage[5], cr: v.critical_rate[5], sm: v.smite }));
        const list = (await api('/api/talisman')).body;
        check(list.length === 1 && list[0].player === wearer && list[0].full === false, 'listed, with the player and that it stopped early');
        // The same measurement, asked with other prices: checked again on the runs it has, none made.
        const same = await api('/api/talisman', { request: { ...request, goal: 'exp' }, player: wearer, decision: { ...wait, market: marketAt(0.9) } }); s = await end(id);
        check(same.body.id === id && same.body.resumed && s.state === 'done' && s.values.early && lines('a', id) === early && s.values.runsMade === 0, 'new prices: the same measurement, still settled, no new run', JSON.stringify({ made: s.values?.runsMade, state: s.state }));
        // Another limit, at which "wait" is no longer sure: it goes on, in full.
        const more = await api('/api/talisman', { request, player: wearer, decision: { ...wait, limit: 365, gain: 'party', market: marketAt(0.05) } }); s = await end(id);
        check(more.body.id === id && s.state === 'done' && s.values.full && !s.values.early && s.values.seeds.length === ROUNDS.at(-1) && s.decision.gain === 'party', 'a limit it is not settled for: the same measurement goes on to its last round', s.error ?? JSON.stringify({ n: s.values?.seeds.length, d: s.decision }));
        const full = lines('a', id), again = await api('/api/talisman', { request, player: wearer, decision: wait });
        check(again.body.id === id && !again.body.resumed && (await end(id)).values.full && lines('a', id) === full, 'one that ran in full is answered as it is');
        const other = await api('/api/talisman', { request: { ...request, options: { ...request.options, tier: 1 } }, player: wearer, decision: wait });
        const bought = structuredClone(sc.players); bought[0].player.equipment.push({ itemLocationHrid: '/item_locations/belt', itemHrid: '/items/dragon_belt', enhancementLevel: 0 }); bought[0].talismans = { power: 0.15, lines: [{ modifier: 'armor', grade: 2 }] };
        const party = measuredParty(bought, wearer, beltsOf(items).map((b) => b.item));
        check(JSON.stringify(party[0]) === JSON.stringify(sc.players[0]) && party[1] === bought[1] && bought[0].talismans, 'the party every cell sees: the same before and after the wearer buys a belt and rolls a talisman');
        check(other.body.id !== id, 'another tier is another measurement'); await end(other.body.id);
        await runner.close();
    };
    const withBelt = async () => {   // a player who wears a belt: an early stop once told the talismans
        const party = structuredClone(sc.players); party[0].player.equipment.push({ itemLocationHrid: '/item_locations/belt', itemHrid: '/items/talisman_belt', enhancementLevel: 0 });
        const file = path.join(tmp, 'belt.json'); writeFileSync(file, JSON.stringify({ ...sc, players: party }));
        const { runner, api, end } = await serve(file, 'c'), talismans = [{ lines: [{ id: 'armor', grade: 2 }], lock: -1 }];
        const s = await end((await api('/api/talisman', { request, player: wearer, decision: { ...wait, market: marketAt(10), talismans } })).body.id);
        check(s.state === 'done' && s.values.early?.round === 1 && s.values.early.slots?.length === 1 && s.values.early.belts.length === 2, 'a player with a belt and a talisman no orb pays for: "done" was settled after the first round', s.error ?? JSON.stringify({ early: s.values?.early, no: s.values?.noStop }));
        check(s.values.threadSeconds >= 0 && s.values.threadSeconds !== null, 'the measurement says how long a run takes on one thread');
        await runner.close();
    };
    const stopResume = async () => {   // with runs that take a while
        const { runner, api, end } = await serve(slowFile, 'b');
        const id = (await api('/api/talisman', { request, player: wearer })).body.id;
        let s;
        for (let i = 0; i < 600; i++) { s = (await api('/api/talisman/' + id)).body; if (s.live?.progress?.runsDone > 2 * cells.length + 20) break; await sleep(50); }
        check(s.live.progress.noStop === 'no limit' && s.live.progress.secondsLeft > 0 && s.live.progress.rounds === ROUNDS.length, 'its progress: runs done, runs and seconds left, the round', JSON.stringify(s.live?.progress));
        const stp = await api(`/api/talisman/${id}/stop`, {}); s = await end(id);
        const kept = lines('b', id);
        check(stp.body.stopping && s.state === 'stopped' && s.values === null && kept > 2 * cells.length, 'stop: it stops and keeps its runs', JSON.stringify({ state: s.state, kept }));
        const res = await api(`/api/talisman/${id}/stop`, {}); s = await end(id);
        check(res.body.resumed && s.state === 'done' && s.values.full && s.values.runsReused >= kept && lines('b', id) === kept + s.values.runsMade, 'resume: it goes on from them to the end', s.error ?? JSON.stringify({ made: s.values?.runsMade, reused: s.values?.runsReused, kept }));
        await runner.close();
    };
    const realEngine = async () => {   // a few short runs, no runner
        const out = path.join(tmp, 'real'), pick = [BASE, 'melee_damage|G6', 'magic_damage|G6', 'consistency|G3', 'consistency|G6', 'level_melee', 'level_magic']; // not Smite (it goes by the foe's max HP, next to nothing on a fly) nor Shatter (it needs crits)
        const real = cells.filter((c) => pick.includes(c.cell)).map((c) => ({ ...c, setupsDir: path.join(out, 'cells', c.cell.replace('|', '-')) }));
        for (const c of real) { mkdirSync(c.setupsDir, { recursive: true }); const p = setupsFor(sc.players, wearer, c); for (const s of p) writeFileSync(path.join(c.setupsDir, s.name + '.json'), JSON.stringify(s)); writeFileSync(path.join(c.setupsDir, 'party.txt'), p.map((s) => s.name).join('\n')); }
        writeFileSync(path.join(out, 'spec.json'), JSON.stringify({ wearer, cells: real, hours: 1, rounds: [2, 3], zone: request.options.zone, tier: 0, decision: null }));
        const r = await new Promise((done) => { const p = spawn(process.execPath, [path.join(root, 'tools/talisman/values/measure.mjs'), '--out', out, '--spec', path.join(out, 'spec.json')]); let said = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { said += d; }); p.on('close', (status) => done({ status, said })); });
        const v = existsSync(path.join(out, 'values.json')) ? JSON.parse(readFileSync(path.join(out, 'values.json'), 'utf8')) : null;
        check(r.status === 0 && v?.full && v.seeds.length === 3, 'the real engine: a small measurement runs to its end', r.said.slice(-600));
        check(v?.none.includes('magic_damage|G6') && v.none.includes('level_magic') && !v.none.includes('melee_damage|G6') && !v.none.includes('consistency|G6') && v.xpSkills.includes('melee'), 'the real engine: a magic line and the magic skill change nothing for a melee player, a melee line and Consistency do', JSON.stringify({ none: v?.none, xp: v?.xpSkills }));
    };
    await Promise.all([theJob(), withBelt(), stopResume(), realEngine()]);
} finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
