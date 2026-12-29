// Test: dungeons in the what-if (docs/codebase/whatif-dungeons.md): what one completed run is worth and the keys it takes (src/whatif/dungeon.mjs), the
// engine's checkpoint of a dungeon (tools/whatif/engine.mjs: runs an hour, no monster loot, keys, tokens), the three goals, what is refused and what a tier
// the party fails is ranked by (tools/whatif/core.mjs, on the synthetic pool), and two short real runs. Generic parties and prices only.
// Usage: node tools/test/run-tests.mjs whatif-dungeon.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const errorOf = async (f) => { try { await f(); return null; } catch (e) { return String(e?.message ?? e); } };

const D = await imp('src/whatif/dungeon.mjs');
const E = await imp('tools/whatif/engine.mjs');
const actions = json('src/combatsimulator/data/actionDetailMap.json'), items = json('src/combatsimulator/data/itemDetailMap.json'), openables = json('src/combatsimulator/data/openableLootDropMap.json'), shop = json('src/combatsimulator/data/dungeonShopItemDetailMap.json');

// ---- One run's rewards and keys, on an invented dungeon worked out by hand ----
{
    const one = (itemHrid, dropRate, minCount = 1, maxCount = minCount, more = {}) => ({ itemHrid, dropRate, minCount, maxCount, ...more });
    const inv = { items: { chest: { openKeyItemHrid: 'ckey' }, refined: { openKeyItemHrid: 'ckey' } }, openables: { chest: [one('gem', 1, 2, 4), one('cape', 0.1)], refined: [one('shard', 1, 1, 3)] } };
    const dungeon = { info: { keyItemHrid: 'ekey', rewardDropTable: [one('chest', 1), one('refined', -0.3, 1, 1, { dropRatePerDifficultyTier: 0.6 }), one('rune', -0.01, 1, 1, { dropRatePerDifficultyTier: 0.04 })] } };
    const at = (tier, value = {}) => { const v = { gem: 100, shard: 50, rune: 1000, cape: null, ckey: 90, ...value }; return D.runRewards(dungeon, tier, { ...inv, valueOf: (h) => v[h], keyCost: (h) => v[h] ?? null }); };
    const t0 = at(0), t1 = at(1), t2 = at(2);
    check('keys: one entry key, one chest key for the chest and one for each refinement chest', [t0, t1, t2].every((r) => r.keys.get('ekey') === 1) && close(t0.keys.get('ckey'), 1) && close(t1.keys.get('ckey'), 1.3) && close(t2.keys.get('ckey'), 1.9), JSON.stringify([t0, t1, t2].map((r) => [...r.keys])));
    check('drops: a rate below 0 gives nothing, a rate rises with the tier, the counts are the means', !t0.drops.has('shard') && !t0.drops.has('rune') && close(t2.drops.get('gem'), 3) && close(t2.drops.get('shard'), 1.8) && close(t2.drops.get('rune'), 0.07) && close(t0.drops.get('cape'), 0.1), JSON.stringify([...t2.drops]));
    // The refinement chest holds 2 shards: 100 at 50 each against a key of 90; 80 at 40 each.
    const shut = at(2, { shard: 40 });
    check('a refinement chest whose key costs more than its contents is left shut: no key, no shards, the chest itself still opened', shut.shut.join() === 'refined' && close(shut.keys.get('ckey'), 1) && !shut.drops.has('shard') && close(shut.drops.get('gem'), 3), JSON.stringify([...shut.keys]));
    check('a chest worth exactly its key or more is opened', at(2, { shard: 45 }).shut.length === 0 && t2.shut.length === 0);
    check('an unknown price never makes a chest worthless: a chest with an unpriced item, or a key with no price, is opened', at(0, { gem: 1 }).shut.length === 0 && at(2, { shard: null }).shut.length === 0 && at(2, { shard: 40, ckey: null }).shut.length === 0);
    check('a tier that gives no refinement chest leaves none shut', at(0, { shard: 1 }).shut.length === 0);
}

// ---- The game's dungeons ----
const DUNGEONS = Object.values(actions).map((a) => D.dungeonOf(a)).filter(Boolean);
check('dungeonOf: the game has five dungeons of up to 5 players and tier 2; a planet is none', DUNGEONS.length === 5 && DUNGEONS.every((d) => d.maxTier === 2 && d.maxPartySize === 5) && D.dungeonOf(actions['/actions/combat/fly']) === null && D.dungeonOf(undefined) === null, JSON.stringify(DUNGEONS.map((d) => [d.hrid, d.maxTier, d.maxPartySize])));
const NOVEMBER = E.loadPrices(E.DEFAULT_PRICES);
for (const d of DUNGEONS) {
    const k = d.hrid.split('/').pop().split('_')[0], keysAt = (t) => Object.entries(E.dungeonRun(d.hrid, t, NOVEMBER).perRun.keys).map(([h, n]) => `${h.slice(7)} ${n.toFixed(2)}`).sort().join();
    check(`${k}: its own keys, chest keys 1, 1.3 and 1.9 at T0 to T2`, [1, 1.3, 1.9].every((n, t) => keysAt(t) === `${k}_chest_key ${n.toFixed(2)},${k}_entry_key 1.00`), keysAt(2));
}
{
    // By hand: 0.3 x 3 large treasure chests a run, 0.1 x 7.5 + 0.01 x 60 cowbells in each, a tenth of a bag of 1,325,000 less its 18 % tax for one: 1.215 x 108,650.
    const at = (cowbells) => E.dungeonRun('/actions/combat/chimerical_den', 0, E.loadPrices(E.DEFAULT_PRICES, { cowbells })).perRun.reward;
    check('cowbells: worth nothing in a run unless the Cowbell setting is on, then their share of a bag', close(at(false), E.dungeonRun('/actions/combat/chimerical_den', 0, NOVEMBER).perRun.reward) && close(at(true) - at(false), 132009.75, 1e-6), String(at(true) - at(false)));
}
// The design's table (2026-12-21), worked out by another program from the game's own files at the same price snapshot: net per run, M Coin, T0 / T1 / T2.
for (const [z, nets, token] of [['chimerical_den', [0.17, 0.25, 0.39], 2670], ['sinister_circus', [0.45, 0.56, 0.79], 3150], ['enchanted_fortress', [0.53, 0.67, 0.96], 2780], ['pirate_cove', [0.39, 0.45, 0.58], 2710]]) {
    const runs = nets.map((_, t) => E.dungeonRun('/actions/combat/' + z, t, NOVEMBER).perRun);
    check(`${z}: net per run at the November prices is the design's, and so is its token's best trade`, runs.every((r, t) => Math.abs(r.net / 1e6 - nets[t]) < 0.0051) && Object.values(runs[0].tokens)[0].trade.price === token, JSON.stringify(runs.map((r) => r.net)));
}
{
    const r = E.dungeonRun('/actions/combat/constellation_temple', 0, NOVEMBER).perRun;
    check('a token whose trades have no market price is said to have none, never guessed', r.tokensUnpriced.join() === '/items/constellation_token' && r.tokenValue === 0 && r.unpriced.includes('/items/constellation_token') && r.tokens['/items/constellation_token'].trade === null);
    const typed = E.dungeonRun('/actions/combat/chimerical_den', 0, NOVEMBER, { '/items/chimerical_token': 100 }).perRun;
    check('a typed token price wins over the shop trade', close(typed.tokenValue, 487.5 * 100 * 0.96), String(typed.tokenValue)); // 1 x 375 + 0.05 x 2250 tokens
}
{
    // The market's asks of 2026-12-27 23:06 (UTC-3) for all a Constellation Temple run gives and takes. The expected nets come from another program (Python, over the
    // game's own init_client_data v1.20261223.0): ask, 4 % tax, cowbells 0, a token at Orion's Star over 2,000. M Coin per player, T0 / T1 / T2.
    const asks = { constellation_entry_key: 3228000, constellation_chest_key: 6650000, purity_rune: 4144000, constellation_essence: 2490, moonstone: 38080, sunstone: 403200, fracturing_impact: 53200, penetrating_shot: 171600, smoke_burst: 219200, mana_spring: 133000, chaos_rune: 7770000, balance_rune: 8460000, infinity_rune: 4288000, gemini_sigil: 17940000, orions_light: 14850000, orions_star: 22640000, dracos_eye: 26900000, taurus_horn: 13600000, gemini_gloves: 196000000, orions_shield: 169200000, taurus_slasher: 392000000, constellation_refinement_shard: 15780000, pearl: 12050, amber: 19280, garnet: 26600, jade: 26600, amethyst: 26700 };
    const DECEMBER = Object.fromEntries(Object.entries(asks).map(([h, ask]) => ['/items/' + h, { ask }])), runs = [0, 1, 2].map((t) => E.dungeonRun('/actions/combat/constellation_temple', t, DECEMBER).perRun);
    check('constellation_temple: net per run at the prices of 27 December, its token traded for the Star', [3.195, 9.841, 23.052].every((n, t) => Math.abs(runs[t].net / 1e6 - n) < 0.0006) && Object.values(runs[0].tokens)[0].trade.itemHrid === '/items/orions_star' && runs[0].unknown.length === 0, JSON.stringify(runs.map((r) => r.net)));
    check('its keys against its chests: searched with the tokens valued; with the tokens at 0, T0 is refused and T1 is not', D.keysRefusal(runs[0], 'profit') === null && D.keysRefusal(runs[0], 'profit', 'zero')?.reason === 'keys-over-chests' && D.keysRefusal(runs[1], 'profit', 'zero') === null);
    const den = E.dungeonRun('/actions/combat/chimerical_den', 0, NOVEMBER).perRun;
    check('an item nobody can sell (the quiver) has no price but is no unknown value, so it holds no refusal back', den.unpriced.includes('/items/chimerical_quiver') && den.unknown.length === 0 && D.keysRefusal(den, 'profit', 'zero')?.reason === 'keys-over-chests');
}
{
    // Chests 100 of which tokens 30; the keys are the case.
    const run = (keysCost, more = {}) => ({ reward: 100, tokenValue: 30, keysCost, tokens: { tok: {} }, unknown: [], ...more }), why = (...a) => D.keysRefusal(...a);
    check('keys over chests: refused with both figures; keys that cost as much as the chests or less are searched', JSON.stringify(why(run(101), 'profit')) === JSON.stringify({ reason: 'keys-over-chests', chests: 100, keys: 101, tokens: 'shop' }) && why(run(100), 'profit') === null && why(run(99), 'profit') === null);
    check('tokens counted as 0: the chests are worth that much less', why(run(71), 'profit') === null && JSON.stringify(why(run(71), 'profit', 'zero')) === JSON.stringify({ reason: 'keys-over-chests', chests: 70, keys: 71, tokens: 'zero' }) && why(run(70), 'profit', 'zero') === null);
    check('the other goals are never refused for their keys', ['exp', 'runs', 'tokens'].every((g) => why(run(1000), g) === null));
    check('a reward with no known price holds the refusal back; an unpriced token does not once tokens count as 0', why(run(1000, { unknown: ['gem'] }), 'profit') === null && why(run(1000, { unknown: ['tok'] }), 'profit') === null && why(run(1000, { unknown: ['tok'] }), 'profit', 'zero')?.keys === 1000 && why(run(1000, { unknown: ['tok', 'gem'] }), 'profit', 'zero') === null);
}
{
    const S = { a: { itemHrid: 'x', costs: [{ itemHrid: 'tok', count: 10 }] }, b: { itemHrid: 'y', costs: [{ itemHrid: 'tok', count: 3 }] }, cape: { itemHrid: 'cape', costs: [{ itemHrid: 'tok', count: 1 }] }, other: { itemHrid: 'x', costs: [{ itemHrid: 'tok2', count: 1 }] } };
    const t = D.tokenTrade('tok', S, (h) => ({ x: 1000, y: 330 }[h] ?? 0));
    check('tokenTrade: the best price per token of its own trades; an item with no price is never the trade', t.itemHrid === 'y' && close(t.price, 110) && t.count === 3 && D.tokenTrade('tok2', S, () => 0) === null);
    check('every trade of the shop file is one dungeon token for one item the game has', Object.values(shop).length === 35 && Object.values(shop).every((s) => items[s.itemHrid] && s.costs.length === 1 && D.isToken(items, s.costs[0].itemHrid)));
    const temple = Object.values(shop).filter((s) => s.costs[0].itemHrid === '/items/constellation_token').map((s) => `${s.itemHrid.slice(7)} ${s.costs[0].count}`).sort().join(', ');
    check('the Constellation Temple\'s eight trades (game data v1.20261223.0)', temple === 'balance_rune 1000, constellation_essence 1, dracos_eye 3000, gemini_sigil 2000, infinity_rune 2000, orions_light 2000, orions_star 2000, taurus_horn 3000', temple);
    check('coin and materials are no tokens', !D.isToken(items, '/items/coin') && !D.isToken(items, '/items/chimerical_essence'));
}

// ---- The engine's checkpoint of a dungeon, from a made-up snapshot ----
const HOUR = 3600e9;
const snap = { simulatedTime: 10 * HOUR, lastEncounterFinishTime: 10 * HOUR, encounters: 500, deaths: { '/monsters/rat': 5000, player1: 10 }, experienceGained: { player1: { a: 1000 }, player2: { a: 3000 } }, consumablesUsed: { player1: { '/items/none': 24 }, player2: {} }, dropRateMultiplier: {}, rareFindMultiplier: {}, combatDropQuantity: {}, killMultipliers: {}, debuffOnLevelGap: {}, numberOfPlayers: 2, difficultyTier: 1,
    dungeon: { hrid: '/actions/combat/chimerical_den', completed: 16, failed: 4, runTime: 8 * HOUR, waves: 16 * 51 + 4 * 20, lastWave: 50 } };
{
    const cp = E.metrics(snap, ['P1', 'P2'], NOVEMBER), per = E.dungeonRun(snap.dungeon.hrid, 1, NOVEMBER).perRun;
    check('runs an hour are over the time the ended runs took (16 in 8 h), not over the run still going', close(cp.dungeon.completedPerHour, 2) && close(cp.dungeon.failedShare, 0.2), JSON.stringify(cp.dungeon));
    check('the mean wave is over every ended run, a completed one at a wave more than the dungeon has: (16 x 51 + 4 x 20) / 20', close(cp.dungeon.wave, 44.8) && cp.dungeon.lastWave === 50, JSON.stringify(cp.dungeon));
    check('profit = the completed runs times one run\'s net, less food and drink: 48 runs a day, and the 5,000 rats give no loot', close(cp.players.P2.profitAfterTaxPerDay, 48 * per.net) && close(cp.players.P1.profitAfterTaxPerDay, 48 * per.net - 24 * 500 * 2.4) && close(cp.party.profitAfterTaxPerDay, 96 * per.net - 28800), JSON.stringify(cp.party));
    check('keys and tokens a day are the runs\'', close(cp.party.keysPerDay, 96 * per.keysCost) && close(cp.party.tokenValuePerDay, 96 * per.tokenValue) && close(cp.players.P1.tokenValuePerDay, 48 * per.tokenValue));
    const zero = D.tokensAtZero(cp, E.MARKET_TAX);
    check('tokens at 0: the profit falls by the tokens\' value and by nothing else; twice is once', close(zero.party.profitAfterTaxPerDay, cp.party.profitAfterTaxPerDay - cp.party.tokenValuePerDay) && close(zero.players.P1.profitAfterTaxPerDay, cp.players.P1.profitAfterTaxPerDay - cp.players.P1.tokenValuePerDay) && zero.party.expPerHour === cp.party.expPerHour && D.tokensAtZero(zero, E.MARKET_TAX) === zero && !cp.dungeon.tokensAtZero);
    check('the goals: party profit, EXP, runs (party total: 2 an hour x 2 players), token value', D.goalFigure(cp, 'profit') === cp.party.profitAfterTaxPerDay && D.goalFigure(cp, 'exp') === cp.party.expPerHour && close(D.goalFigure(cp, 'runs'), 4) && D.goalFigure(cp, 'tokens') === cp.party.tokenValuePerDay);
    const f = D.dungeonFigures([zero, zero], () => 1);
    check('the figures shown are the same whichever way the search counts tokens', close(f.profitPerDay.v, cp.party.profitAfterTaxPerDay) && close(f.profitTokensZeroPerDay.v, zero.party.profitAfterTaxPerDay) && f.completed === 32 && f.failed === 8 && close(f.failedShare.v, 0.2));
    const none = E.metrics({ ...snap, dungeon: { ...snap.dungeon, completed: 0, failed: 0, runTime: 0, waves: 0 } }, ['P1', 'P2'], NOVEMBER);
    check('no run ended: no rate and no wave made up, and the tier is not searched for that reason', none.dungeon.completedPerHour === 0 && none.dungeon.failedShare === null && none.dungeon.wave === null && D.dungeonFigures([none, none], () => 1).wave === null && D.refusalOf(D.dungeonFigures([none, none], () => 1), 'profit').reason === 'no-run');
    const { dungeon, ...planet } = snap, z = E.metrics(planet, ['P1', 'P2'], NOVEMBER);
    check('any other place has none of a dungeon\'s fields', !('dungeon' in z) && !('keysPerDay' in z.party) && !('tokenValuePerDay' in z.players.P1));
}
{
    // Two seeds, 8 of 100 and 0 of 100 runs failed: 4 % of all, the seeds' own shares 4 points either side: sd 5.657 points, error 4, at t 2 a margin of 8.
    const cp = (failedRuns) => ({ simHours: 50, party: { profitAfterTaxPerDay: 0, tokenValuePerDay: 0, expPerHour: 0, deathsPerHour: 0 }, players: {}, dungeon: { completed: 100 - failedRuns, failed: failedRuns, failedShare: failedRuns / 100, wave: ((100 - failedRuns) * 51 + failedRuns * 26) / 100, lastWave: 50, completedPerHour: 2, perRun: { tokensUnpriced: [] } } });
    const f = D.dungeonFigures([cp(8), cp(0)], () => 2);
    check('the failed share is of all the runs, with its margin from the seeds', close(f.failedShare.v, 0.04) && close(f.failedShare.pm, 0.08), JSON.stringify(f.failedShare));
    check('the mean wave is of all the runs too: a failed one at 26 of 51 takes 25 waves off, 4 % of them 1 wave, its margin 2', close(f.wave.v, 50) && close(f.wave.pm, 2) && f.lastWave === 50, JSON.stringify(f.wave));
    check('a tier the party fails is searched, however many of its runs fail', D.FAILED_RUNS_LIMIT === 0.05 && [5, 6, 50, 100].every((n) => D.refusalOf(D.dungeonFigures([cp(n), cp(n)], () => 2), 'profit') === null));
    // 8 of 100 failed at wave 26, then 100 of 100: 92 of 200 finished, (92 x 51 + 108 x 26) / 200 waves.
    const r = D.runsOf([cp(8), cp(100)]);
    check('runsOf: the finished share and the mean wave over all the runs; no run ended reads 0', close(r.share, 0.46) && close(r.wave, 37.5) && JSON.stringify(D.runsOf([{ dungeon: { completed: 0, failed: 0, wave: null } }])) === '{"share":0,"wave":0}', JSON.stringify(r));
}
{
    // What ranks a stage: the last row that would go on decides.
    const row = (share, wave) => ({ share, wave }), of = (keep, ...rows) => D.measureOf('profit', [{ rows, keep }]);
    check('measure: the waves up to 5 % finished runs, the goal above', of(1, row(0.05, 30)) === 'wave' && of(1, row(0.051, 30)) === 'profit' && of(1, row(0, 10)) === 'wave');
    check('measure: judged at the last row that would go on, by the waves, not at the best one', of(2, row(0.6, 45), row(0, 20), row(0, 25)) === 'wave' && of(2, row(0.6, 45), row(0, 20), row(0.3, 40)) === 'profit' && of(5, row(0.6, 45), row(0, 20)) === 'wave');
    check('measure: with several places decided apart, one that still fails has them all ranked by the waves', D.measureOf('runs', [{ rows: [row(1, 51)], keep: 1 }, { rows: [row(0, 12)], keep: 1 }]) === 'wave' && D.measureOf('runs', [{ rows: [row(1, 51)], keep: 1 }]) === 'runs');
    check('measure: EXP is paid in failed runs too, so it always ranks by itself', D.measureOf('exp', [{ rows: [row(0, 5)], keep: 1 }]) === 'exp');
}

// ---- The search, on the synthetic pool ----
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const DEN = { zone: '/actions/combat/chimerical_den', tier: 0, levers: ['equip'], 'max-steps': 1 };
const withDungeon = (dungeon, more = {}) => ({ ...scenario, ...more, model: { ...scenario.model, dungeon: { completedPerHour: 6, failedShare: 0, tokenValuePerDay: 900000, ...dungeon } } });
{
    // Alice's body +2 takes a party that never finishes 4 waves further and gives no Coin; her legs +1 give Coin and take 1 wave off: the waves must rank.
    const effects = [{ match: { op: 'enhance', player: 'Alice', slot: 'body', delta: 2 }, waves: 4 }, { match: { op: 'enhance', player: 'Alice', slot: 'legs', delta: 1 }, loot: 9e6, waves: -1 }], alone = { effects, budgets: { Alice: scenario.budgets.Alice } };
    const only = { ...DEN, 'max-up': 2, players: ['Alice'] }, r = await runSynthetic(withDungeon({ failedShare: 1, failedWave: 20, waveSd50: 0.05 }, alone), only), s = r.result.steps[0];
    check('a tier the party never finishes is searched, and the change that takes it furthest is taken, not the one that gives Coin', !r.result.refused && s?.id === 'Alice:body=crimson_plate_body+6' && Math.abs(s.gainPerUser - 4) < 0.2 && s.rankedBy === 'wave' && r.result.rankedBy.result === 'wave', JSON.stringify([s?.id, s?.gainPerUser, s?.rankedBy, r.result.rankedBy]));
    check('the result says it fails before and after, with the waves', r.result.dungeon.failing === true && r.result.dungeon.after.failing === true && Math.abs(r.result.dungeon.wave.v - 20) < 0.2 && Math.abs(r.result.dungeon.after.wave.v - 24) < 0.2 && /fails this tier/.test(r.markdown) && /still fails/.test(r.markdown) && !/NaN|undefined/.test(r.markdown), JSON.stringify([r.result.dungeon.failing, r.result.dungeon.after]));
    // The same body now also lets it finish: 20 % failed left, over the limit of 5 %.
    const half = await runSynthetic(withDungeon({ failedShare: 0.2 }, alone), only), h = half.result;
    check('a tier it finishes most of the time is ranked by the goal, though it does not pass: 20 % of the runs fail', !h.refused && h.dungeon.failing === true && h.steps[0]?.id === 'Alice:legs=crimson_plate_legs+5' && !h.steps[0].rankedBy && h.rankedBy.result === 'profit' && close(h.dungeon.completedPerHour.v, 6) && h.dungeon.seeds === 16 && h.dungeon.simHours === 800, JSON.stringify([h.steps[0]?.id, h.rankedBy]));
    // The body takes it further, and only on top of that the legs get it through, which pays: the first change is taken by the waves, the second by the goal, and both read by it.
    const cured = { ...alone, effects: [effects[0], { match: effects[1].match, when: effects[0].match, share: -1, loot: 6e6 }] }, both = await runSynthetic(withDungeon({ failedShare: 1, failedWave: 20, waveSd50: 0.05 }, cured), { ...only, 'max-steps': 2 }), b = both.result, taken = both.partials.map((x) => x.steps ?? []).find((x) => x.length === 1)?.[0];
    check('the change that takes it further is taken by the waves, the one that then gets it through by the goal', b.steps.map((x) => x.id).join() === 'Alice:body=crimson_plate_body+6,Alice:legs=crimson_plate_legs+5' && b.rankedBy.screen === 'wave' && b.rankedBy['greedy step 1'] === 'profit' && taken?.rankedBy === 'wave' && Math.abs(taken.gainPerUser - 4) < 0.2, JSON.stringify([b.steps.map((x) => [x.id, x.gainPerUser, x.rankedBy]), b.rankedBy, taken?.gainPerUser]));
    check('the finished result reads both by the goal: no waves in a column of Coin', b.rankedBy.result === 'profit' && b.steps.every((x) => !x.rankedBy) && Math.abs(b.steps[0].gainPerUser) < 2e5 && b.steps[0].gainPerUser !== taken?.gainPerUser && Math.abs(b.steps[1].gainPerUser - 2e6) < 2e5 && b.dungeon.after.failing === false, JSON.stringify(b.steps.map((x) => [x.id, x.gainPerUser, x.rankedBy])));
    const strong = await runSynthetic(withDungeon({}, alone), only);
    check('a tier it passes says so', strong.result.dungeon.failing === false && strong.result.dungeon.after.failing === false && !/fails this tier/.test(strong.markdown));
}
{
    // One finished run: chests 1.5 M, of it tokens 0.4 M. With no run ended in its hours a search that is let through stops right after its 16 measuring runs.
    const sc = (keysCost, more = {}, model = {}) => withDungeon({ completedPerHour: 0, ...model, perRun: { reward: 1.5e6, tokenValue: 0.4e6, keysCost, net: 1.5e6 - keysCost, ...more } });
    const r = await runSynthetic(sc(1.6e6), DEN);
    check('keys over chests: refused before any run, the reason and both figures in the result', !r.outcome.stopped && r.runs === 0 && r.result.refused?.reason === 'keys-over-chests' && r.result.refused.keys === 1.6e6 && r.result.refused.chests === 1.5e6 && r.result.steps.length === 0 && r.result.singles.length === 0 && r.lastProgress.stage === 'done', `runs ${r.runs} ${JSON.stringify(r.result?.refused)}`);
    check('result.md says so: nothing simulated, the keys, the chests', /Nothing was simulated/.test(r.markdown) && /Not searched:\*\* one finished run's keys cost 1\.60M and its chests are worth 1\.50M per player\./.test(r.markdown) && !/NaN|undefined/.test(r.markdown), r.markdown);
    const [exp, runs, valued, zero] = [await runSynthetic(sc(1.6e6), { ...DEN, goal: 'exp' }), await runSynthetic(sc(1.6e6), { ...DEN, goal: 'runs' }), await runSynthetic(sc(1.2e6), DEN), await runSynthetic(sc(1.2e6), { ...DEN, tokens: 'zero' })];
    check('the same keys with another goal: measured as before', [exp, runs].every((x) => x.runs === 16 && x.result.refused.reason === 'no-run'));
    check('the search\'s own token setting decides: keys of 1.2 M are measured with the tokens valued, refused with no run at 0', valued.runs === 16 && valued.result.refused.reason === 'no-run' && zero.runs === 0 && zero.result.refused.reason === 'keys-over-chests' && /worth 1\.10M per player, tokens counted as 0\./.test(zero.markdown), zero.markdown);
    const gem = await runSynthetic(sc(1.6e6, { unknown: ['/items/chaos_rune'], unpriced: ['/items/chaos_rune'] }), DEN);
    check('a reward with no known price: not refused for its keys, and result.md names it', gem.runs === 16 && gem.result.refused.reason === 'no-run' && /The keys cost 1\.60M, more than the 1\.50M the chests are worth without chaos_rune, with no known price: searched/.test(gem.markdown), gem.markdown);
    const bags = sc(1.6e6); bags.model.dungeon.perRunCowbells = { reward: 1.7e6 };
    const [off, on] = [await runSynthetic(bags, DEN), await runSynthetic(bags, { ...DEN, cowbells: true })];
    check('the search\'s own Cowbell setting decides: refused with no run while they count as 0, measured when they lift the chests over the keys', off.runs === 0 && off.result.refused.reason === 'keys-over-chests' && on.runs === 16 && on.result.refused.reason === 'no-run', `${off.runs} ${on.runs}`);
    const lean = sc(1.2e6, {}, { completedPerHour: 6 }), poor = await runSynthetic({ ...lean, budgets: { Alice: scenario.budgets.Alice }, model: { ...lean.model, lootPerDay: 0 } }, { ...DEN, players: ['Alice'], 'max-up': 1 });
    check('a party that loses Coin to its food is searched when the chests are worth more than the keys', poor.result.basePerUser < 0 && !poor.result.refused && poor.runs > 16, `${poor.result.basePerUser} ${JSON.stringify(poor.result.refused)} ${poor.runs}`);
}
{
    // Alice's body +2 is worth nothing in Coin here and 0.6 runs an hour; her legs +1 is worth Coin and no run: each goal must take its own.
    const effects = [{ match: { op: 'enhance', player: 'Alice', slot: 'body', delta: 2 }, loot: 0, runs: 0.6 }, { match: { op: 'enhance', player: 'Alice', slot: 'legs', delta: 1 }, loot: 900000 }];
    const sc = withDungeon({ failedShare: 0.02, runsSd50: 0.05 }, { effects, budgets: { Alice: scenario.budgets.Alice } }), only = { ...DEN, 'max-payback': 0, 'max-up': 2, players: ['Alice'] };
    const [runs, profit] = [await runSynthetic(sc, { ...only, goal: 'runs' }), await runSynthetic(sc, only)];
    const first = (r) => r.result.steps[0];
    check('goal runs: the change that adds completed runs is chosen, its gain per player in runs an hour', first(runs)?.id === 'Alice:body=crimson_plate_body+6' && Math.abs(first(runs).gainPerUser - 0.6) < 0.1 && !runs.result.refused, JSON.stringify(first(runs) && [first(runs).id, first(runs).gainPerUser]));
    check('goal profit: the change that adds Coin is chosen', first(profit)?.id === 'Alice:legs=crimson_plate_legs+5', JSON.stringify(first(profit)?.id));
    // The base is 6 runs an hour with 2 % failed; the body adds 0.6, the legs none.
    check('each chosen change carries the party\'s runs with it: 6.6 an hour with the body, 6 with the legs, the failed share beside them', Math.abs(first(runs).dungeon?.completedPerHour.v - 6.6) < 0.1 && first(runs).dungeon.completedPerHour.pm > 0 && Math.abs(first(profit).dungeon?.completedPerHour.v - 6) < 0.1 && Math.abs(first(runs).dungeon.failedShare.v - 0.02) < 0.005, JSON.stringify([first(runs)?.dungeon, first(profit)?.dungeon]));
    const planet = await runSynthetic({ ...sc, model: { ...sc.model, dungeon: undefined } }, { ...only, zone: '/actions/combat/fly' });
    check('on a planet no step carries runs', planet.result.steps.length > 0 && planet.result.steps.every((s) => !('dungeon' in s)) && !planet.result.dungeon);
    check('the result says how tokens were counted and what the dungeon gives as the party stands', profit.result.options.tokens === 'shop' && close(profit.result.dungeon.tokenValuePerDay.v, 900000) && profit.result.dungeon.failedShare.v < 0.05);
    const zero = await runSynthetic(sc, { ...only, tokens: 'zero', records: undefined }, { records: profit.records });
    check('tokens at 0 needs no new run of the party as it stands, and its base profit is lower by the tokens\' share', zero.result.options.tokens === 'zero' && close(profit.result.basePerUser - zero.result.basePerUser, 300000, 1e-6), `${profit.result.basePerUser} ${zero.result.basePerUser}`);
}
{
    // Coffees for a party that never finishes. Two slots each: a Stamina Coffee takes it 2 waves further, a Defense Coffee 1.5, a Critical Coffee 1; Lucky Coffee only gives Coin.
    const coffee = (n, e) => ({ match: { op: 'drink', item: `/items/${n}_coffee` }, ...e }), effects = [coffee('stamina', { waves: 2 }), coffee('defense', { waves: 1.5 }), coffee('critical', { waves: 1 }), coffee('lucky', { loot: 9e6 })];
    const sc = withDungeon({ failedShare: 1, failedWave: 20, waveSd50: 0.05 }, { effects }), only = { zone: DEN.zone, tier: 0, levers: ['drinks'], 'max-steps': 0 }, names = scenario.players.map((p) => p.name);
    const set = (r, p) => r.result.best.drinks[p].items.map((x) => (x?.item ?? x)?.split('/').pop()).sort().join(), best = 'defense_coffee,stamina_coffee';
    const all = await runSynthetic(sc, only), cut = await runSynthetic(sc, { ...only, fillKeep: 10 });
    check('coffees: a failing party has them first, every player, by the waves and not by the Coin', names.length === 3 && names.every((p) => set(all, p) === best) && all.result.rankedBy.drinks === 'wave' && Math.abs(all.result.dungeon.after.wave.v - 30.5) < 0.3 && all.result.dungeon.after.failing, JSON.stringify([names.map((p) => all.result.best.drinks[p]), all.result.rankedBy, all.result.dungeon.after?.wave]));
    const long = (r) => new Set(r.records.filter((x) => x.tag === 'variant').map((x) => x.key)).size, looks = cut.records.filter((x) => x.tag === 'look').length;
    check('coffees: with a short look the same sets come out, and only the 10 best of each player have longer runs', names.every((p) => set(cut, p) === best) && looks === new Set(cut.records.filter((x) => x.tag === 'look').map((x) => x.key)).size && looks > 60 && long(cut) <= 30 && long(all) === looks && cut.runs < all.runs, JSON.stringify([looks, long(cut), long(all), cut.runs, all.runs, names.map((p) => set(cut, p))]));
    // With one more coffee the party gets through: from there on the search goes for its goal.
    const through = withDungeon({ failedShare: 1, failedWave: 20, waveSd50: 0.05 }, { effects: [coffee('stamina', { share: -0.4, waves: 2, loot: 1e6 }), { match: { op: 'enhance', player: 'Alice', slot: 'legs', delta: 1 }, loot: 9e6 }] });
    const on = await runSynthetic(through, { ...DEN, levers: ['drinks', 'equip'], 'max-up': 1, 'max-steps': 1 });
    check('coffees: once they get the party through, the search goes on for its goal', on.result.rankedBy.drinks !== undefined && on.result.rankedBy.result === 'profit' && on.result.steps[0]?.id === 'Alice:legs=crimson_plate_legs+5' && on.result.dungeon.failing && !on.result.dungeon.after.failing, JSON.stringify([on.result.rankedBy, on.result.steps.map((s) => s.id), on.result.dungeon.after?.failedShare]));
    check('coffees: a Stamina Coffee beside any other is worth the same here, and the party earns nothing to measure 1 % of: the sets nobody can tell apart end as tied after 16 runs', on.result.changes.some((c) => c.why?.out === 'tied' && /drinks/.test(c.desc)) && on.runs < 5000, JSON.stringify([on.runs, on.result.changes.filter((c) => /drinks/.test(c.desc)).slice(0, 3)]));
    const food = await runSynthetic(sc, { ...only, levers: ['foods'] });
    check('foods: a failing party is searched for them too', !food.outcome.stopped && food.result.rankedBy.foods === 'wave' && names.every((p) => food.result.best.foods[p]), JSON.stringify(food.result.rankedBy));
}
{
    const r = await runSynthetic(withDungeon({ tokensUnpriced: ['/items/constellation_token'], tokenValuePerDay: 0 }), { ...DEN, goal: 'tokens' });
    check('goal tokens with no known shop trade is not searched, and names the token', r.result.refused?.reason === 'no-token-price' && /constellation_token has no known shop trade/.test(r.markdown), JSON.stringify(r.result.refused));
    const old = await runSynthetic(withDungeon({ completedPerHour: 0 }), DEN);
    const stale = old.records.map((x) => ({ ...x, checkpoints: x.checkpoints.map(({ dungeon, ...cp }) => cp) }));
    const again = await runSynthetic(withDungeon({ completedPerHour: 0 }), DEN, { records: stale });
    check('a dungeon run stored before runs were valued is run again; one stored since is not', again.runs === 16 && (await runSynthetic(withDungeon({ completedPerHour: 0 }), DEN, { records: old.records })).runs === 0, String(again.runs));
}
{
    const sc = withDungeon({}), err = (extra, s = sc) => errorOf(() => runSynthetic(s, { ...DEN, ...extra }));
    check('a tier the dungeon does not have is refused by name', (await err({ tier: 3 })) === 'chimerical_den has tiers 0 to 2, not 3');
    check('a party over the dungeon\'s size is refused', (await err({}, { ...sc, players: [...sc.players, ...sc.players].map((p, i) => ({ ...p, name: 'P' + i })), budgets: Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => ['P' + i, 1])), model: { ...sc.model, supplies: {} } })) === 'chimerical_den takes up to 5 players, not 6');
    check('the dungeon goals are for a dungeon only', (await err({ zone: '/actions/combat/fly', goal: 'runs' })) === '--goal runs is for a dungeon; fly is none');
    check('an unknown goal, an unknown token value, and tokens worth 0 as the goal are refused', /^unknown goal gold;/.test(await err({ goal: 'gold' })) && /^--tokens: shop or zero/.test(await err({ tokens: 'ask' })) && /every token would be worth 0/.test(await err({ goal: 'tokens', tokens: 'zero' })));
}

// ---- Two short real runs: the counts against a second observer of the same run ----
for (const [label, level, hours] of [['a strong party that completes runs', 1000, 3], ['a weak party that fails them', 40, 2]]) {
    const setups = scenario.players.map((p) => { const s = structuredClone(p); for (const k of Object.keys(s.player)) if (/Level$/.test(k)) s.player[k] = level; return s; });
    const done = [], fail = [], starts = [], waves = [];
    const log = console.log; console.log = () => {}; // the engine prints each wipe
    let r;
    try {
        r = await E.runParty({ setups, seed: 1, tier: 0, zone: '/actions/combat/chimerical_den', checkpoints: [hours], onPlayers: (pls, names, sim) => {
            const z = sim.zone, next = z.getNextWave, lose = z.failWave;
            z.getNextWave = function () { const before = z.dungeonsCompleted, w = next.call(z); if (z.dungeonsCompleted > before) done.push(sim.simulationTime); if (z.encountersKilled === 2) starts.push(sim.simulationTime); return w; };
            z.failWave = function () { fail.push(sim.simulationTime); waves.push(z.encountersKilled - 1); return lose.call(z); };
        } });
    } finally { console.log = log; }
    const cp = r.checkpoints[0], d = cp.dungeon, per = d.perRun;
    check(`${label}: ${done.length} completed and ${fail.length} failed, as the second observer counted; runs an hour over the ended runs' time`, (level === 1000 ? done.length > 0 : fail.length > 0) && d.completed === done.length && d.failed === fail.length && close(d.completedPerHour, done.length / (starts.at(-1) / HOUR)), JSON.stringify({ d, done: done.length, fail: fail.length }));
    check(`${label}: the mean wave its runs reached, as the second observer saw them`, close(d.wave, (done.length * (d.lastWave + 1) + waves.reduce((a, x) => a + x, 0)) / (done.length + fail.length)) && d.lastWave === actions['/actions/combat/chimerical_den'].combatZoneInfo.dungeonInfo.maxWaves && (level === 1000 ? d.wave > 25 : d.wave < 25), JSON.stringify({ wave: d.wave, waves }));
    check(`${label}: the party's profit is its runs' net less its food and drink`, close(cp.party.profitAfterTaxPerDay, d.completedPerHour * 24 * 3 * per.net - cp.party.consumablesPerDay, 1e-6), JSON.stringify(cp.party));
}
process.exit(failed ? 1 : 0);
