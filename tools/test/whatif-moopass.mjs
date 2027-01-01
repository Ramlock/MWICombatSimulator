// Test: a week of MooPass as a change of the what-if search (tools/whatif/moopass.mjs, charms.mjs, core.mjs). Made-up players, prices and gains, so the right answer is known:
// the expected sum is added up here level by level, from the experience table alone, without payback.mjs.
// Usage: node tools/test/run-tests.mjs whatif-moopass.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { page } from '../page-code.mjs';
import { splitGroupImport } from '../../src/groupSelection.mjs';
import { encodeGroup, decodeGroup } from '../../src/savedGroup.mjs';
import { modeAfterImport, slotCharacter, withSlotCharacter } from '../../src/slotNames.mjs';
import { pageSetups } from '../../src/whatif/panel.mjs';
import { xpPerBase, wisdomOf, runParty } from '../whatif/engine.mjs';
import { loadScenario, runSynthetic } from '../whatif/synthetic.mjs';
const { mooOffer, MOOPASS } = await import('../whatif/moopass.mjs');
const { charmsForPlayer, confirmCharm } = await import('../whatif/charms.mjs');
const { XP } = await import('../whatif/charm-lib.mjs');

const here = path.dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (ok, what, more = '') => { if (!ok) { fails++; console.log('FAIL', what, more); } else console.log('ok  ', what); };
const near = (a, b, eps) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
const scenario = loadScenario(path.join(here, 'synthetic', 'scenario.json'));

// ---- The offer ----
{
    const offer = (o) => mooOffer({ mode: 'standard', ask: 60000, affordable: () => true, ...o });
    check(offer().cost === 25 * 60000 && offer().why === null, 'offer: 25 bags at the ask');
    check(offer({ mode: 'ironcow' }).why === 'notStandard' && offer({ mode: 'legacy_ironcow' }).why === 'notStandard', 'offer: a character of another kind than Standard gets none');
    check(offer({ mode: undefined }).why === null, 'offer: a character whose kind nothing says gets one (its row says who the buff is for)');
    check(offer({ ask: null }).why === 'noSeller' && offer({ ask: 0 }).why === 'noSeller' && offer({ ask: null }).cost === null, 'offer: no seller of the bags, no price');
    check(offer({ affordable: (c) => c < 1e6 }).why === 'overBudget', 'offer: over the budget');
}

// ---- The XP of the week, against real runs with the page's own MooPass buff ----
{
    const coffee = (s) => ({ ...structuredClone(s), drinks: { '/action_types/combat': [{ itemHrid: '/items/wisdom_coffee' }, { itemHrid: '/items/lucky_coffee' }] } });
    const setups = scenario.players.map((s, i) => (i === 1 ? coffee(s) : s)), opts = { comdrop: 20, comexp: 20 };
    const run = async (moopass) => (await runParty({ setups, seed: 7, streams: true, checkpoints: [5], zone: '/actions/combat/smelly_planet', tier: 0, ...opts, moopass })).checkpoints[0];
    const [without, withIt] = [await run(false), await run(true)], bonus = setups.map((s) => wisdomOf(s, opts));
    let worst = 0, n = 0;
    setups.forEach((s, i) => { for (const [k, x] of Object.entries(without.players[s.name].expPerHourBySkill)) if (x > 0) { n++; worst = Math.max(worst, Math.abs(withIt.players[s.name].expPerHourBySkill[k] / x - (1 + MOOPASS.xp / (1 + bonus[i])))); } });
    check(n >= 12 && worst < 1e-9 && bonus[1] > bonus[0] && bonus[0] >= 0.2, `the XP a week adds: computed from the other bonuses, the same as a real run with MooPass (${n} figures)`, JSON.stringify([worst, bonus]));
    check(withIt.party.profitAfterTaxPerDay === without.party.profitAfterTaxPerDay, 'MooPass changes no Coin: the same profit on the same seed');
}

// ---- One player, by hand ----
const setup = scenario.players[0], name = setup.name, per = () => xpPerBase(setup), wisdom = 0.25, skills = ['attack', 'defense', 'intelligence', 'melee', 'stamina'];
const rates = Object.fromEntries(Object.entries(per()).map(([s, x]) => [s, x * 40000]));
// Every level a skill gains comes sooner by some hours; what the week earns is the sum of those, each times what a level is worth a day.
const byHand = (worth, days, rate = rates) => {
    let sum = 0;
    for (const s of skills) for (let L = 71; L <= 200; L++) {
        const need = XP[L - 1] - XP[69], r = (rate[s] ?? 0) * 24, more = r * 0.05 / (1 + wisdom);
        const plain = need / r, soon = need <= 7 * (r + more) ? need / (r + more) : (need - 7 * more) / r;
        sum += (worth[s] ?? 0) * Math.max(0, Math.min(days, plain) - Math.min(days, soon));
    }
    return sum;
};
const dayBy = (worth, cost) => { let d = 0; while (d < 5000 && byHand(worth, d) < cost) d += 0.25; return d; };
const gauss = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453, y = Math.sin(i * 269.5 + salt * 183.3) * 24634.6345; return Math.sqrt(-2 * Math.log(Math.max(1e-9, x - Math.floor(x)))) * Math.cos(2 * Math.PI * (y - Math.floor(y))); };
const fake = (worth, noise = 5000) => async (ops, k) => ({ xp: rates, samples: Object.fromEntries(Array.from({ length: k }, (_, i) => [i + 1, ops.length ? ops.reduce((a, x) => a + (worth[x.skill] ?? 0) * x.delta, 0) + noise * gauss(i + 1, ops.reduce((a, x) => a + x.delta + 211 * skills.indexOf(x.skill), 0)) : 0])) });
const stage = (worth, cost, limit = 365) => charmsForPlayer({ player: name, setup, cands: [], per, limit, firstHours: 75, fullHours: 300, measure: fake(worth), moo: { cost, wisdom } });
{
    const worth = { melee: 300000, attack: 40000, defense: 20000, stamina: 20000, intelligence: 5000 }, hand = byHand(worth, 365), cost = Math.round(hand / 2);
    const got = await stage(worth, cost), { row, check: again } = got.moo(null), day = dayBy(worth, cost);
    check(near(row.sum, hand, 0.03), `a week that pays: what it earns in a year is the sum by hand (${Math.round(row.sum)}, ${Math.round(hand)})`);
    check(row.payback !== null && Math.abs(row.payback - day) <= Math.max(2, 0.04 * day) && row.gain === 0 && row.cost === cost, `its payback is the day by hand (${row.payback?.toFixed(1)}, ${day}), with nothing gained on day one`);
    const melee = row.skills.find((s) => s.skill === 'melee'), at = XP[69] + rates.melee * 168; let L = 1; while (XP[L] <= at) L++;
    check(near(melee.ahead, rates.melee * 168 * 0.05 / (1 + wisdom) / (XP[L] - XP[L - 1]), 1e-9) && melee.ahead > 0 && melee.ahead < 1 && row.skills.length >= 4, 'each skill says how far ahead it is when the week ends, as a part of a level', JSON.stringify(row.skills.map((s) => [s.skill, s.ahead])));
    check(got.row === null && !got.others.length, 'no charm on sale: the week is judged alone');
    const ok = await confirmCharm(again, { measure: fake(worth), limit: 365, block: 16, max: 64, hours: 75 });
    check(ok && near(again.sum, hand, 0.03) && Math.abs(again.payback - day) <= Math.max(2, 0.05 * day) && again.paybackLow <= again.payback && again.payback <= again.paybackHigh, 'the check on fresh runs: the same sum and day', JSON.stringify([again.sum, hand, again.payback, day]));
    const less = Object.fromEntries(Object.entries(worth).map(([s, x]) => [s, x / 4])), no = got.moo(null).check;
    check(await confirmCharm(no, { measure: fake(less), limit: 365, block: 16, max: 64, hours: 75 }) === false && no.payback === null, 'the check refuses a week whose levels are worth a quarter on fresh runs');
    const dear = (await stage(worth, Math.round(hand * 1.5))).moo(null).row;
    check(dear.payback === null && near(dear.sum, hand, 0.03) && dear.net < 0, 'a week that does not pay by the limit: no payback day, its sum below its cost');
    const high = Math.round(byHand(worth, 900)), longer = (await stage(worth, high, 1826)).moo(null).row, later = dayBy(worth, high);
    check(high > hand * 1.05 && Math.abs(longer.payback - later) <= Math.max(2, 0.05 * later) && later > 365, `with five years to pay it does, on the day by hand (${longer.payback?.toFixed(1)}, ${later})`);
}

// ---- In the search ----
{
    const scen = structuredClone(scenario), [a, b, c] = scen.players.map((p) => p.name), bag = MOOPASS.bag;
    scen.players = scen.players.map((p) => ({ ...p, player: { ...p.player, equipment: [...p.player.equipment, { itemLocationHrid: '/item_locations/charm', itemHrid: '/items/basic_stamina_charm', enhancementLevel: 0 }] } }));
    for (const h of Object.keys(scen.market.marketData)) if (/_charm$/.test(h)) delete scen.market.marketData[h];
    scen.market.marketData[bag] = { 0: { a: 20000, b: 19000 } };
    scen.budgets = Object.fromEntries(scen.players.map((p) => [p.name, 1e9]));
    scen.model.xpPerHour = Object.fromEntries(scen.players.map((p) => [p.name, Object.fromEntries(Object.entries(xpPerBase(p)).map(([s, x]) => [s, x * 50000]))]));
    scen.effects.unshift({ match: { op: 'level', player: a, skill: 'melee' }, lootPerLevel: 900000, note: 'melee of the first player' });
    scen.exports = { ...(scen.exports || {}), [a]: { ...(scen.exports?.[a] || {}), gameMode: 'standard' }, [c]: { ...(scen.exports?.[c] || {}), gameMode: 'ironcow' } };
    scen.request = { ...scen.request, levers: ['charms'], 'max-steps': 6 };
    const go = (change = () => {}, flags = {}) => { const s = structuredClone(scen); change(s); return runSynthetic(s, flags); };
    const weeks = (r) => [...r.charms, ...r.charmsApart].filter((x) => x.kind === 'moopass'), of = (r, p) => weeks(r).find((x) => x.player === p);
    const run = await go(), r = run.result, row = of(r, a), step = r.steps.find((s) => s.kind === 'moopass');
    check(weeks(r).length === 3 && new Set(weeks(r).map((x) => x.player)).size === 3, 'search: one row per player');
    check(row?.step > 0 && step?.player === a && step.cost === 500000 && step.payback === row.payback && Array.isArray(step.ops) && !step.ops.length && Number.isFinite(row.sumErr) && !row.kindUnknown, 'search: the week that pays is a step of the plan, checked on fresh runs', JSON.stringify([row, r.steps.map((s) => [s.desc, s.payback])]));
    check(of(r, b)?.notTaken === 'noPayback' && of(r, b).kindUnknown === true, 'search: one whose levels are worth nothing is left out, and says that nothing told the character\'s kind', JSON.stringify(of(r, b)));
    check(of(r, c)?.notTaken === 'notStandard' && !of(r, c).step, 'search: a character that is not Standard is left out with that reason');
    check(r.confirmation === undefined || r.confirmation === null, 'search: a plan of the week alone changes no setup, so its last check has nothing to run');
    const gear = (await go((s) => { s.request.levers = ['equip', 'charms']; })).result, conf = gear.confirmation, own = conf.runningSpend[a] - 500000, by = conf.buyerByPlayer[a];
    check(gear.steps.some((s) => s.kind === 'moopass') && conf.charmSpend[a] === 500000 && own > 0 && by.gain > 0 && near(by.payback, own / by.gain, 1e-9), 'search: among other changes its cost is in the spend, and in no payback of the plan\'s last check', JSON.stringify([conf.charmSpend, conf.runningSpend, by, gear.steps.map((s) => s.desc)]));
    check(run.markdown.includes('MooPass, 7 days') && run.markdown.includes('Standard characters only'), 'search: result.md has the rows');
    const again = await runSynthetic(structuredClone(scen), {}, { records: run.records, aux: run.aux });
    check(again.runs === 0 && JSON.stringify(again.result.steps.map((s) => s.desc)) === JSON.stringify(r.steps.map((s) => s.desc)), 'search: the same search again makes no run and ends at the same plan', String(again.runs));
    const ends = [
        ['nobody sells the bags', (s) => { delete s.market.marketData[bag]; }, 'noSeller'],
        ['over the budget', (s) => { s.budgets[a] = 400000; }, 'overBudget'],
        ['too dear to pay back', (s) => { s.market.marketData[bag] = { 0: { a: 5e6, b: 4e6 } }; }, 'noPayback'],
    ];
    for (const [what, change, why] of ends) { const x = (await go(change)).result; check(of(x, a)?.notTaken === why && !x.steps.some((s) => s.kind === 'moopass'), `search: ${what}: left out with its reason`, JSON.stringify(of(x, a))); }
    const cow = (await go((s) => { s.request.cowbells = true; })).result;
    check(of(cow, a).cost === 500000, 'search: the setting of what a loose Cowbell counts for does not change the price');
    check(!weeks((await go((s) => { s.request.moopass = true; })).result).length, 'search: the party fights with MooPass already: no row');
    check(!weeks((await go((s) => { s.request.goal = 'exp'; s.request.slots = 'charm'; }, { 'max-steps': 0 })).result).length, 'search: an XP goal has no row');
    check(!weeks((await go((s) => { s.request.levers = ['equip']; })).result).length, 'search: without the charms box no row');
    // A charm in the plan sends the XP elsewhere: the week is judged under it.
    const charm = (await go((s) => { s.market.marketData['/items/basic_melee_charm'] = { 0: { a: 100000, b: 90000 } }; })).result, both = of(charm, a), worn = charm.steps.find((s) => s.kind === 'charm' && s.player === a), now = (x) => x.skills.find((s) => s.skill === 'melee').perHour;
    check(worn && both.step > worn.book.step && now(both) > now(row) * 1.02 && both.payback < row.payback, 'search: after a charm in the plan the week\'s XP is the one under that charm', JSON.stringify([charm.steps.map((s) => [s.desc, s.payback]), now(both), now(row), both.payback, row.payback]));
}
// ---- The kind of character, from the Tracker's export text to the offer ----
{
    const T = createRequire(import.meta.url)('../../userscript/mwics-exporter.user.js'), scen = structuredClone(scenario), [a, b, c] = scen.players.map((p) => p.name), bag = MOOPASS.bag;
    const levels = (p, id) => Object.entries(p.player).filter(([k]) => k.endsWith('Level')).map(([k, level]) => ({ characterID: id, skillHrid: '/skills/' + k.slice(0, -5), level }));
    const [pa, pb, pc] = scen.players;
    // The own character is Standard, one teammate Ironcow by the battle start, and nothing tells the other's kind. Every teammate's profile was opened.
    const exported = (modes, inProfile = {}) => {
        const kind = (m) => (m ? { gameMode: m } : {}), ids = [[pa, 1], [pb, 2], [pc, 3]];
        const members = T.trimBattle({ players: ids.map(([p, id]) => ({ name: p.name, character: { id, name: p.name, ...kind(modes[p.name]) } })) });
        const profiles = ids.slice(1).map(([p, id]) => T.trimProfile({ profile: { sharableCharacter: { name: p.name, ...kind(inProfile[p.name]) }, characterSkills: levels(p, id) } }));
        const toggles = Object.fromEntries(T.KINDS.map((k) => [k.key, k.key === 'skillLevels']));
        return JSON.stringify(T.buildGroupExport({ characterObj: { character: { id: 1, name: a, ...kind(modes[a]) }, characterSkills: levels(pa, 1) }, toggles, members, profiles }).group);
    };
    const text = exported({ [a]: 'standard', [c]: 'ironcow' }), sent = JSON.parse(text);
    check(sent[1].gameMode === 'standard' && !('gameMode' in sent[2]) && sent[3].gameMode === 'ironcow', 'export: the kind of each character the game tells, and no field for the others', text);
    check(JSON.parse(exported({}, { [b]: 'legacy_ironcow' }))[2].gameMode === 'legacy_ironcow', 'export: a teammate\'s kind comes from the opened profile when the battle start has none');
    check(T.buildExport({ character: { name: a, gameMode: 'standard' } }, null, {}).gameMode === 'standard' && !('gameMode' in T.buildExport({ character: { name: a } }, null, {})), 'export: the character\'s own export has it too');
    // The page: the import into its slots, a visit to each player's tab, the kept group, a reload.
    const nothing = () => {}, slots = Object.fromEntries(scen.players.map((p, i) => [i + 1, JSON.stringify(p)]));
    const p = page(['keptTriggers', 'mergePlayerImport', 'savePreviousPlayer'], { itemDetailMap: {}, importedTalismans: () => undefined, modeAfterImport, slotCharacter, EMPTY_PLAYER_DATA: '{"player":{},"triggerMap":{}}', convertLabyrinthUpgradesToExport: nothing, player: { equipment: {} }, food: [], drinks: [], triggerMap: {}, playerDataMap: {} });
    const taken = splitGroupImport(JSON.parse(text)), imported = Object.fromEntries(Object.entries(taken.slots).map(([id, s]) => [id, p.ctx.mergePlayerImport(slots[id], JSON.stringify(s))]));
    const kinds = (g) => JSON.stringify([1, 2, 3].map((id) => JSON.parse(g[id]).gameMode ?? null)), right = JSON.stringify(['standard', null, 'ironcow']);
    const reloaded = decodeGroup(encodeGroup(imported));
    check(kinds(reloaded) === right, 'page: the import, the kept group and a reload keep the kinds', kinds(reloaded));
    for (const id of [1, 2, 3]) { p.ctx.playerDataMap[id] = imported[id]; p.ctx.savePreviousPlayer(id); }
    check(kinds(p.ctx.playerDataMap) === right && JSON.parse(p.ctx.playerDataMap[1]).name === a, 'page: a slot saved from the screen keeps the kind and the name');
    const slot = JSON.stringify({ name: 'Xa', gameMode: 'ironcow' }), after = (o) => [JSON.parse(withSlotCharacter(slot, o)).gameMode, JSON.parse(p.ctx.mergePlayerImport(slot, JSON.stringify(o))).gameMode];
    const all = (o, want) => after(o).every((m) => m === want);
    check(all({ name: 'Xa' }, 'ironcow') && all({}, 'ironcow') && all({ name: 'Xb' }, undefined) && all({ name: 'Xb', gameMode: 'standard' }, 'standard'), 'page: a Solo and a party import with no kind leave it, unless they name another character');
    // The search, on the setups the window sends.
    scen.players = pageSetups(scenario.players.map((s, i) => ({ name: s.name, json: reloaded[i + 1] })));
    for (const h of Object.keys(scen.market.marketData)) if (/_charm$/.test(h)) delete scen.market.marketData[h];
    scen.market.marketData[bag] = { 0: { a: 20000, b: 19000 } };
    scen.budgets = Object.fromEntries(scen.players.map((x) => [x.name, 1e9]));
    scen.model.xpPerHour = Object.fromEntries(scen.players.map((x) => [x.name, Object.fromEntries(Object.entries(xpPerBase(x)).map(([s, xp]) => [s, xp * 50000]))]));
    for (const x of scen.players) for (const skill of Object.keys(scen.model.xpPerHour[x.name])) scen.effects.unshift({ match: { op: 'level', player: x.name, skill }, lootPerLevel: 900000, note: 'a level of each player' });
    scen.request = { ...scen.request, levers: ['charms'], 'max-steps': 6 };
    const r = (await runSynthetic(scen)).result, of = (n) => [...r.charms, ...r.charmsApart].find((x) => x.kind === 'moopass' && x.player === n);
    check(of(a)?.step > 0 && !of(a).kindUnknown, 'search: Standard in the export: offered, with no mark', JSON.stringify(of(a)));
    check(of(b)?.step > 0 && of(b).kindUnknown === true, 'search: no kind in the export: offered, marked as for Standard characters only', JSON.stringify(of(b)));
    check(of(c)?.notTaken === 'notStandard' && !of(c).step, 'search: Ironcow in the export: left out with that reason', JSON.stringify(of(c)));
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
