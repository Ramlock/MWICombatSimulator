// Test: the what-if runner (tools/whatif/runner/server.mjs) and the optimizer's per-player budget, progress report,
// stop and resume and result fields (tools/whatif/optimize.mjs, tools/whatif/budgets.mjs). (1) Budgets as pure
// functions. (2) The request -> optimizer arguments. (3) The interface with a fake search: version, who may
// ask (the Host and Origin rules, CORS), one search at a time, progress, stop, resume by the same request, results, no page of its own. (4) A real
// optimizer run through the interface on a generic two-player party: a step is paid only from its own player's coin,
// progress arrives, a stop leaves the run store intact and the same request resumes and finishes; result.json carries
// the contract's fields. Generic setups only, no private data. Temporary folders under the OS temp folder, removed.
// Usage: node tools/test/run-tests.mjs whatif-runner.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasFigure, isRough } from '../../src/whatif/figure.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (p) => import(pathToFileURL(path.join(root, p)).href);
const B = await mod('tools/whatif/budgets.mjs');
const R = await mod('tools/whatif/runner/server.mjs');
const link = await mod('src/whatif/runnerLink.mjs');
const { simVersion } = await mod('tools/whatif/simversion.cjs');

let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const throws = (f) => { try { f(); return false; } catch { return true; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-runner-test-'));

// ---- (1) Budgets ----
check(B.parseCoin('1.5M') === 1.5e6 && B.parseCoin('200k') === 2e5 && B.parseCoin('3') === 3 && B.parseCoin('2B') === 2e9 && Number.isNaN(B.parseCoin('x')), 'parseCoin: plain, K, M, B; text is NaN');
check(JSON.stringify(B.parseBudgetList('A=1M, B=0')) === '{"A":1000000,"B":0}' && JSON.stringify(B.parseBudgetList(null)) === '{}', 'parseBudgetList: Name=coin list');
check(throws(() => B.parseBudgetList('A')) && throws(() => B.parseBudgetList('A=x')), 'parseBudgetList: a malformed entry throws');
check(JSON.stringify(B.resolveBudgets(['A', 'B'], { A: 5 }, 9)) === '{"A":5,"B":9}', 'resolveBudgets: --budgets per name, --budget for the rest');
check(throws(() => B.resolveBudgets(['A', 'B'], { A: 5 }, NaN)), 'resolveBudgets: a player with no budget throws (never a silent zero)');
{
    const u = B.resolveBudgets(['A', 'B', 'C'], { A: 0, B: 7 }, 0);
    check(u.A === Infinity && u.B === 7 && u.C === Infinity, 'resolveBudgets: a budget of 0 (the window sends an empty field as 0), per player or by --budget, is no limit (Infinity); any other amount stays');
    const c = (player, cost) => ({ player, cost: { cost } });
    check(B.affordable(c('A', 1e12), { A: u.A }, { A: 5e11 }) && !B.affordable(c('B', 8), { B: u.B }, null), 'affordable: an unlimited budget affords any cost, however much it has already spent');
}
check(throws(() => B.resolveBudgets(['A'], { A: 5, Z: 1 }, NaN)), 'resolveBudgets: a budget for a player not in --players throws');
const budgets = { A: 100, B: 10 }, cand = (player, cost) => ({ player, cost: { cost } });
check(B.affordable(cand('A', 100), budgets, null) && !B.affordable(cand('B', 11), budgets, null), 'affordable: within its own player\'s budget only');
check(!B.affordable(cand('B', 50), budgets, { A: 0, B: 0 }), 'affordable: A\'s coin never pays for B\'s change');
check(B.affordable(cand('B', 0), budgets, { B: 10 }) && B.affordable(cand('B', -5), budgets, { B: 10 }), 'affordable: a free change or a sale is always affordable');
check(!B.affordable(cand('C', 0), budgets, null), 'affordable: a candidate with no budgeted payer is refused');
let spent = B.zeroSpend(budgets);
spent = B.pay(spent, cand('A', 60));
check(spent.A === 60 && spent.B === 0 && !B.affordable(cand('A', 41), budgets, spent) && B.affordable(cand('A', 40), budgets, spent), 'pay: running spend per player; what is left shrinks for that player only');
check(B.pay(spent, cand('A', -30)).A === 60, 'pay: a sale never refunds a budget');
const opt = readFileSync(path.join(root, 'tools/whatif/core.mjs'), 'utf8');
check(!/budget - spent|cost <= budget\b/.test(opt) && (opt.match(/affordable\(c, budgets, spent\)/g) || []).length === 2 && /affordable\(c, budgets, null\)/.test(opt), 'optimizer: the screen, the last look and the rebuild all check per payer');

check(/dropChainStates\(list, baseOps, keyOf, chain\)/.test(opt) && /chain\.add\(keyOf\(baseOps\)\)/.test(opt) && /cur = guard\(cur\)/.test(opt) && /new Set\(\[keyOf\(\[\]\), keyOf\(baseOps\)\]\)/.test(opt), 'optimizer: the chain guard holds the original base and the baseline, adds each accepted state and filters the finalists before they are estimated');
check((opt.match(/reqPair\(/g) || []).length === 3 &&/bsSame = vSeeds\.map/.test(opt) && /diffStat\(v, b, bSame\)/.test(opt) && /gain on the same seeds/.test(opt) && !/base on \$\{baseMult\}x/.test(opt), 'optimizer: the variant\'s requests (stages, greedy steps) carry the base on the same seeds; the estimate and the confirmation take the gain against the base on the variant\'s seeds; the report says so');

// ---- (1a) The cut between stages and the per-player choice (tools/whatif/pools.mjs) ----
{
    const { cutPool, bestPerPlayer } = await mod('tools/whatif/pools.mjs');
    const mk = (id, player, cost, accepted = true) => ({ id, player, cost: { cost }, est: { accepted } });
    // 50 free candidates all rank above 5 paid ones: with keep 40 the paid ones still pass, 40 free and all 5 paid.
    const free = Array.from({ length: 50 }, (_, i) => mk('f' + i, 'A', 0)), paid = Array.from({ length: 5 }, (_, i) => mk('p' + i, 'A', 100));
    const sorted = [...free, ...paid]; // best first: every free one outranks every paid one
    const cut = cutPool(sorted, 40);
    check(cut.length === 45 && cut.filter((c) => c.cost.cost === 0).length === 40 && cut.filter((c) => c.cost.cost > 0).length === 5, 'cutPool: 50 free ahead of 5 paid with keep 40 keeps 40 free and all 5 paid');
    check(cut.slice(0, 40).every((c, i) => c === free[i]) && cut.slice(40).every((c, i) => c === paid[i]), 'cutPool: the union keeps the pool\'s order');
    check(cutPool(sorted, 3).length === 6 && cutPool(sorted, 100).length === 55 && cutPool([], 3).length === 0, 'cutPool: n of each; fewer than n of a kind keeps them all; empty pool');
    // Per player: one player's fillings cannot crowd out another's.
    const mixed = [...Array.from({ length: 6 }, (_, i) => mk('a' + i, 'A', 0)), ...Array.from({ length: 6 }, (_, i) => mk('b' + i, 'B', 0))];
    check(cutPool(mixed, 2).length === 2 && cutPool(mixed, 2, true).map((c) => c.id).join() === 'a0,a1,b0,b1', 'cutPool: byPlayer keeps n of each player (the plain cut keeps n in all)');
    // Best per player: the first accepted one in the sorted pool; none accepted leaves the player out.
    const pool = [mk('a0', 'A', 0, false), mk('b0', 'B', 0, true), mk('a1', 'A', 0, true), mk('a2', 'A', 0, true), mk('c0', 'C', 0, false)];
    const bp = bestPerPlayer(pool, ['A', 'B', 'C']);
    check(bp.A.id === 'a1' && bp.B.id === 'b0' && !('C' in bp), 'bestPerPlayer: the first accepted filling of each player; a player with none accepted has no entry (his items stay)');
}

// ---- (1b) The buyer's net, score and order (tools/whatif/buyer.mjs) ----
{
    const Bm = await mod('tools/whatif/buyer.mjs');
    const cp = (loot, cons, supplies) => ({ party: { profitAfterTaxPerDay: loot - cons, consumablesPerDay: cons }, players: { B: { consumablesPerDay: supplies } } });
    // Two players. Per seed the loot rises by L and the buyer's own supplies by L/2 - 5: q (his share of the loot minus his
    // supplies) rises by exactly 5 on every seed, so its error is 0. Adding the loot error and the supplies error (both
    // large, one series moving the other) would give a big error and refuse a change that is certain.
    const Ls = [10, 200, 30, 400], base = Ls.map(() => cp(1000, 100, 50));
    const variant = Ls.map((L) => cp(1000 + L, 100, 50 + L / 2 - 5));
    const paired = Bm.buyerNet(variant, base, 'B', 2, 'paired', 2);
    const lootD = Bm.diffStat(variant.map(Bm.lootOf), base.map(Bm.lootOf), 'paired'), supD = Bm.diffStat(variant.map((c) => Bm.suppliesOf(c, 'B')), base.map((c) => Bm.suppliesOf(c, 'B')), 'paired');
    check(Math.abs(paired.net - 5) < 1e-9 && paired.se < 1e-9 && paired.accepted, 'buyer net: the error is that of q itself (correlated loot and supplies: error 0, net 5, accepted)');
    check(lootD.se / 2 + supD.se > paired.net / 2, 'buyer net: adding the loot error and the supplies error would have refused it (the wrong rule)');
    const un = Bm.buyerNet(variant, base, 'B', 2, 'unpaired', 2);
    const qv = variant.map((c) => Bm.lootOf(c) / 2 - Bm.suppliesOf(c, 'B')), qb = base.map((c) => Bm.lootOf(c) / 2 - Bm.suppliesOf(c, 'B'));
    const m = (a) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a) => Math.sqrt(a.reduce((x, y) => x + (y - m(a)) ** 2, 0) / (a.length - 1));
    check(Math.abs(un.net - (m(qv) - m(qb))) < 1e-9 && Math.abs(un.se - Math.sqrt(sd(qv) ** 2 / 4 + sd(qb) ** 2 / 4)) < 1e-9, 'buyer net: unpaired rule = mean(q variant) - mean(q base) and sqrt(sv^2/kv + sb^2/kb)');
    check(Math.abs(un.net - 5) < 1e-9, 'buyer net: both rules give the same net');
    {   // Gain on the same seeds ("Compare on the same seeds"): the unpaired gain is against the base on the variant's own seeds, the error keeps all the base's seeds.
        const vs = [10, 12, 14, 16], bsAll = [1, 5, 9, 13, 17, 21, 25, 29, 3, 7, 11, 15, 19, 23, 27, 31], bsSame = [9, 11, 13, 15];
        const d = Bm.diffStat(vs, bsAll, 'unpaired', bsSame), old = Bm.diffStat(vs, bsAll, 'unpaired');
        check(Math.abs(d.gain - (m(vs) - m(bsSame))) < 1e-12 && Math.abs(old.gain - (m(vs) - m(bsAll))) < 1e-12 && Math.abs(d.gain - old.gain) > 1, 'same seeds: the unpaired gain is mean(variant) - mean(base on the variant\'s seeds); with no same-seed list it is the old mean(all base)');
        check(Math.abs(old.se - Math.sqrt(sd(vs) ** 2 / 4 + sd(bsAll) ** 2 / 16)) < 1e-12 && Math.abs(d.se - Math.sqrt(sd(vs) ** 2 / 4 + sd(bsAll) ** 2 / 4)) < 1e-12, 'same seeds: the error is that of the gain, the base\'s sd over all its seeds over the variant\'s 4 seeds (sb^2/kv; with no same-seed list sb^2/kb), TODO row 169');
        check(Math.abs(d.seSame - Math.sqrt(sd(vs) ** 2 / 4 + sd(bsSame) ** 2 / 4)) < 1e-12 && old.seSame === old.se, 'same seeds: seSame is the error with the base\'s variance over the same seeds only (reported, never used)');
        // The toggle case: a variant whose state equals the base's has the same runs, so the same values on the same seeds, and a gain of exactly 0.
        const same = [3, 1, 4, 1, 5, 9, 2, 6].map((x) => 1000 * x + 0.1 * x), tog = Bm.diffStat(same.slice(0, 4), same.concat([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]), 'unpaired', same.slice(0, 4));
        check(tog.gain === 0, 'same seeds: a variant identical to the base (the toggle case) has a gain of exactly 0', String(tog.gain));
        const cpx = (x) => ({ party: { profitAfterTaxPerDay: x - 10, consumablesPerDay: 10 }, players: { B: { consumablesPerDay: 5 } } });
        const bn = Bm.buyerNet([1, 2, 3, 4].map(cpx), [1, 2, 3, 4, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101].map(cpx), 'B', 2, 'unpaired', 2, [1, 2, 3, 4].map(cpx));
        check(bn.net === 0 && !bn.accepted, 'same seeds: the buyer\'s net of a variant identical to the base is exactly 0 and not accepted');
    }
    const loose = Ls.map((L, i) => cp(1000 + L, 100, 50 + L / 2 + 40));
    const worse = Bm.buyerNet(loose, base, 'B', 2, 'paired', 2);
    check(worse.net < 0 && !worse.accepted, 'buyer net: a party gain whose buyer supplies cost more than his share of it is refused (net below 0)');
    const edge = [3, 7, 3, 7].map((d) => cp(1000 + d, 100, 50));
    const e = Bm.buyerNet(edge, base, 'B', 1, 'paired', 2);
    { const ab = Bm.acceptBoth;
    // (gain, party error, net, buyer error, z): invented numbers. One side at least z errors above 0, the other not below -(z/2) errors.
    check(ab(0, 100, 250, 100, 2), 'acceptBoth: a pure cost cut (party 0 +- 100, buyer at 2.5 errors) is accepted');
    check(ab(-90, 100, 200, 100, 2) && ab(200, 100, -90, 100, 2), 'acceptBoth: party at -0.9 errors and buyer at 2 errors accepted; the symmetric case too');
    check(!ab(-110, 100, 500, 100, 2) && !ab(500, 100, -110, 100, 2), 'acceptBoth: party at -1.1 errors and buyer at 5 rejected; the symmetric case too');
    check(!ab(150, 100, 150, 100, 2), 'acceptBoth: both at 1.5 errors rejected (neither reaches 2)');
    check(!ab(0, 100, 0, 100, 2) && !ab(0, 100, 0, 100, 0), 'acceptBoth: both exactly 0 rejected, at z 2 and at z 0');
    check(ab(200, 100, 200, 100, 2) && ab(200, 100, 0, 100, 2) && !ab(199, 100, 199, 100, 2), 'acceptBoth: both at 2 errors accepted; one at 2 errors and the other exactly 0 accepted; both just under 2 rejected');
    check(ab(0.1, 5, 0.1, 5, 0) && ab(0.1, 5, 0, 5, 0) && !ab(0.1, 5, -0.1, 5, 0) && !ab(-0.1, 5, 0.1, 5, 0), 'acceptBoth: z 0 needs one above 0 and neither below 0'); }
    check(e.net > 0 && e.accepted === (e.net >= 2 * e.se) && Bm.buyerNet(edge, base, 'B', 1, 'paired', 1e6).accepted === false, 'buyer net: accepted only when the net is above z errors (--z follows)');
    check(Bm.scoreOf(5, 0, false) === Infinity && Bm.scoreOf(5, 0, true) === Infinity && Bm.scoreOf(-5, 0, false) === -5 && Bm.scoreOf(-5, 0, true) === 0, 'score: price 0 with a net above 0 is Infinity; a monotone lever is floored at 0');
    check(paired.accepted && Bm.scoreOf(paired.net, 0, false) === Infinity, 'price 0: accepted by the buyer test with a net above 0, score Infinity');
    check(Math.abs(Bm.scoreOf(100, 1000, false) - 0.1) < 1e-12 && Bm.scoreOf(100, 1000, false) > Bm.scoreOf(100, 2000, false), 'score: net over price (1 / the buyer payback)');
    const est = (score, net, gain) => ({ score, net, gain });
    const sorted = [est(0.1, 50, 9), est(0.2, 10, 1), est(0.1, 80, 1), est(Infinity, 5, 1), est(Infinity, 7, 0), est(0.1, 80, 4)].sort(Bm.rankEst);
    check(sorted.map((x) => x.net + '/' + x.gain).join() === '7/0,5/1,10/1,80/4,80/1,50/9' && sorted[0].score === Infinity && sorted[1].score === Infinity, 'order: the smaller buyer payback first, a tie by the larger net, then the larger party gain', JSON.stringify(sorted));
    check([est(1, undefined, 3), est(1, undefined, 9)].sort(Bm.rankEst)[0].gain === 9, 'order: with no net (a goal that is not profit) the party gain decides, as before');
    {
        const ea = (score, net, gain, accepted) => ({ score, net, gain, accepted });
        const first = Bm.rankAcceptedFirst;
        check([ea(Infinity, 90, -5, false), ea(0.01, 1, 1, true)].sort(first)[0].accepted === true, 'rankAcceptedFirst: an accepted row with a low score comes before a not-accepted row with a high score');
        const acc = [ea(0.1, 50, 9, true), ea(0.2, 10, 1, true), ea(0.1, 80, 1, true), ea(Infinity, 5, 1, true)];
        check(acc.slice().sort(first).map((x) => x.net + '/' + x.gain).join() === acc.slice().sort(Bm.rankEst).map((x) => x.net + '/' + x.gain).join(), 'rankAcceptedFirst: two or more accepted rows keep the rankEst order');
        const rej = [ea(0.1, 50, 9, false), ea(0.2, 10, 1, false), ea(0.1, 80, 1, false), ea(Infinity, 5, 1, false)];
        check(rej.slice().sort(first).map((x) => x.net + '/' + x.gain).join() === rej.slice().sort(Bm.rankEst).map((x) => x.net + '/' + x.gain).join(), 'rankAcceptedFirst: not-accepted rows keep the rankEst order');
        const mix = [ea(Infinity, 5, 1, false), ea(0.1, 50, 9, true), ea(0.3, 4, 1, false), ea(0.2, 10, 1, true)].sort(first);
        check(mix.map((x) => x.accepted).join() === 'true,true,false,false' && mix[0].score === 0.2 && mix[2].score === Infinity, 'rankAcceptedFirst: accepted rows first (rankEst order inside), then the rest (rankEst order inside)', JSON.stringify(mix));
    }
}

// ---- (2) Request -> arguments ----
const generic = (name, weapon, head) => ({
    name, guildCombatBuffLevels: {}, achievements: {}, houseRooms: {}, triggerMap: {},
    player: { staminaLevel: 40, intelligenceLevel: 40, attackLevel: 40, meleeLevel: 40, defenseLevel: 40, rangedLevel: 40, magicLevel: 40, equipment: [
        { itemLocationHrid: '/item_locations/main_hand', itemHrid: weapon, enhancementLevel: 0 },
        { itemLocationHrid: '/item_locations/head', itemHrid: head, enhancementLevel: 0 }] },
    abilities: [null, null, null, null, null], food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] },
});
const party = [generic('Alpha', '/items/cheese_sword', '/items/cheese_helmet'), generic('Beta', '/items/cheese_mace', '/items/cheese_helmet')];
const argDir = path.join(tmp, 'args');
const args = R.buildArgs({ setups: party, options: { zone: '/actions/combat/fly', tier: 0, comdrop: 0, prices: 'marketplace-2026-11-03.json' }, goal: 'profit', budgets: { Alpha: 1e6, Beta: 0 }, levers: ['equip'], stages: ['4x1', '4x1'], keep: [2], maxUp: 1, swaps: false }, argDir);
const at = (f) => args[args.indexOf('--' + f) + 1];
check(at('out') === argDir && at('setups') === path.join(argDir, 'setups') && args.includes('--low-priority'), 'buildArgs: out, setups folder, low priority');
check(readFileSync(path.join(argDir, 'setups', 'party.txt'), 'utf8') === 'Alpha\nBeta\n' && JSON.parse(readFileSync(path.join(argDir, 'setups', 'Beta.json'), 'utf8')).name === 'Beta', 'buildArgs: each setup written, party.txt in order');
check(at('budgets') === 'Alpha=1000000,Beta=0' && at('players') === 'Alpha,Beta' && at('levers') === 'equip' && at('stages') === '4x1,4x1' && at('keep') === '2' && at('max-up') === '1' && args.includes('--no-swaps'), 'buildArgs: budgets, players default to the party, lists, camelCase flags, false as --no-');
check(at('zone') === '/actions/combat/fly' && at('tier') === '0' && at('comdrop') === '0' && at('prices') === path.join(root, 'tools', 'calibration', 'marketplace-2026-11-03.json'), 'buildArgs: options, the price snapshot by name');
check(!R.buildArgs({ setups: party }, argDir).includes('--max-payback') && R.buildArgs({ setups: party, maxPayback: 0 }, argDir).join(' ').includes('--max-payback 0') && R.buildArgs({ setups: party, maxPayback: 365 }, argDir).join(' ').includes('--max-payback 365'), 'buildArgs: the payback limit passes to the search as --max-payback (0 = no limit), and is left to its default when the request has none');
check(throws(() => R.buildArgs({ setups: party, cacheFrom: 'x' }, argDir)) && throws(() => R.buildArgs({ setups: party, out: 'x' }, argDir)), 'buildArgs: an option the runner does not offer throws (out, cache-from)');
check(throws(() => R.buildArgs({ setups: party, options: { prices: '../../secret.json' } }, argDir)) && throws(() => R.buildArgs({ setups: party, options: { prices: 'nope.json' } }, argDir)), 'buildArgs: a price file outside the snapshots throws');
check(throws(() => R.buildArgs({ setups: [{ ...party[0], name: '../x' }] }, argDir)) && throws(() => R.buildArgs({ setups: [] }, argDir)) && throws(() => R.buildArgs({ setups: party, budgets: { 'A,B': 1 } }, argDir)), 'buildArgs: bad setup names, no setups, a bad budget name throw');
check(throws(() => R.buildArgs({ setups: party, zone: '--out' }, argDir)), 'buildArgs: a value that would be read as a flag throws');
// The window's market snapshot: saved once in the search's folder and passed as --prices; a second call (a resume) keeps it.
const snap = (timestamp) => ({ marketData: { '/items/cheese_sword': { 0: { a: 100, b: 90 } } }, timestamp });
const mpDir = path.join(tmp, 'mp');
const mpArgs = R.buildArgs({ setups: party, options: { marketplace: snap(1700000000) } }, mpDir);
const mpFile = path.join(mpDir, R.MARKETPLACE_FILE);
check(mpArgs[mpArgs.indexOf('--prices') + 1] === mpFile && JSON.parse(readFileSync(mpFile, 'utf8')).timestamp === 1700000000 && !mpArgs.some((a) => /marketplace/.test(a) && a !== mpFile && a !== '--prices'), 'buildArgs: options.marketplace is saved in the search folder and passed as --prices');
const mpArgs2 = R.buildArgs({ setups: party, options: { marketplace: snap(1800000000) } }, mpDir);
check(mpArgs2[mpArgs2.indexOf('--prices') + 1] === mpFile && JSON.parse(readFileSync(mpFile, 'utf8')).timestamp === 1700000000, 'buildArgs: a resume reuses the saved snapshot, never a new one');
check(throws(() => R.buildArgs({ setups: party, options: { marketplace: { marketData: {} } } }, path.join(tmp, 'mp2'))) && throws(() => R.buildArgs({ setups: party, options: { marketplace: [] } }, path.join(tmp, 'mp3'))), 'buildArgs: a marketplace with no timestamp or no marketData throws');
check(throws(() => R.buildArgs({ setups: party, options: { marketplace: snap(1), prices: 'marketplace-2026-11-03.json' } }, path.join(tmp, 'mp4'))), 'buildArgs: prices and marketplace together throw');
check(!R.buildArgs({ setups: party, options: {} }, path.join(tmp, 'mp5')).includes('--prices') && !existsSync(path.join(tmp, 'mp5', R.MARKETPLACE_FILE)), 'buildArgs: no snapshot, no --prices (the optimizer\'s committed default)');
const big = JSON.parse(readFileSync(path.join(root, 'tools/calibration/marketplace-2026-11-03.json'), 'utf8'));
check(JSON.stringify({ setups: party, options: { marketplace: big } }).length < 5e6, `the request limit (50 MB) holds a full marketplace.json (${Math.round(JSON.stringify(big).length / 1024)} KB)`);
check(R.searchId({ a: 1, b: [1, 2] }) === R.searchId({ b: [1, 2], a: 1 }) && R.searchId({ a: 1 }) !== R.searchId({ a: 2 }), 'searchId: the same request (any key order) is the same id');

// ---- HTTP helper ----
function call(base, method, p, body, headers = {}) {
    const u = new URL(p, base);
    return new Promise((resolve, reject) => {
        const data = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
        const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
            const parts = [];
            res.on('data', (b) => parts.push(b));
            res.on('end', () => { const t = Buffer.concat(parts).toString('utf8'); let j = null; try { j = JSON.parse(t); } catch { /* not JSON */ } resolve({ status: res.statusCode, json: j, text: t, type: res.headers['content-type'], headers: res.headers }); });
        });
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

// ---- (3) The interface with a fake search ----
const fakes = [];
const fakeLaunch = (a, dir) => { const h = { args: a, dir, stopped: false, onProgress: null, onExit: null, stop() { h.stopped = true; setTimeout(() => h.onExit(3, ''), 10); } }; fakes.push(h); return h; };
const resultsDir = path.join(tmp, 'results');
const fake = R.createRunner({ resultsDir, engine: 'abcd1234', launch: fakeLaunch, lowPriority: false });
const base = await fake.listen(0);
const port = new URL(base).port;
const v = await call(base, 'GET', '/api/version');
check(v.status === 200 && v.json.engine === 'abcd1234' && v.json.runner.startsWith(R.RUNNER_VERSION) && v.json.api === link.RUNNER_API && Number.isInteger(v.json.api), 'version: runner, engine (the bundle hash) and api (the request format, an integer)');
// Who may ask: the Host and the whole Origin, before any routing; what an allowed origin gets (CORS) and what a refused one does not.
{
    const PAGE = 'https://ramlock.github.io';
    const cors = (r) => Object.keys(r.headers).filter((h) => h.startsWith('access-control-'));
    const ask = (headers, method = 'GET', p = '/api/version', body) => call(base, method, p, body, headers);
    const none = await ask({});
    check(none.status === 200 && cors(none).length === 0, 'no Origin: answered, no CORS headers');
    const page = await ask({ Origin: PAGE });
    check(page.status === 200 && page.headers['access-control-allow-origin'] === PAGE && page.headers.vary === 'Origin' && !('access-control-allow-credentials' in page.headers), 'the public page is answered, with its own origin and Vary: Origin, no credentials', JSON.stringify(page.headers));
    const missing = await ask({ Origin: PAGE }, 'GET', '/api/search/zzz'), bad = await ask({ Origin: PAGE }, 'POST', '/api/search', '{bad');
    check(missing.status === 404 && bad.status === 400 && [missing, bad].every((r) => r.headers['access-control-allow-origin'] === PAGE), 'the public page can read an error too');
    for (const h of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]) check((await ask({ Origin: 'http://' + h })).status === 200, `the runner's own origin is accepted: http://<${h.replace(/:\d+$/, '')}>`);
    const before = fakes.length, search = JSON.stringify({ setups: party, goal: 'profit', budgets: { Alpha: 9, Beta: 9 } });
    const refused = { 'a longer host': PAGE + '.evil.example', 'a look-alike letter': 'https://rarnlock.github.io', 'http': 'http://ramlock.github.io', 'another port': PAGE + ':444',
        'null': 'null', 'an empty one': '', 'a path after it': PAGE + '/', 'two of them': PAGE + ', ' + PAGE, 'a subdomain': 'https://a.ramlock.github.io', 'another site': 'https://evil.example', 'another local port': 'http://127.0.0.1:' + (Number(port) + 1) };
    for (const [what, Origin] of Object.entries(refused)) {
        const got = [await ask({ Origin }), await ask({ Origin }, 'OPTIONS', '/api/search'), await ask({ Origin }, 'POST', '/api/search', search)];
        check(got.every((r) => r.status === 403 && cors(r).length === 0), `a refused Origin (${what}): 403 to GET, OPTIONS and POST, no CORS headers`, JSON.stringify(got.map((r) => [r.status, cors(r)])));
    }
    check(fakes.length === before, 'a refused Origin starts no search');
    const pre = await ask({ Origin: PAGE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }, 'OPTIONS', '/api/search');
    check(pre.status === 204 && pre.text === '' && pre.headers['access-control-allow-origin'] === PAGE && pre.headers['access-control-allow-methods'] === 'GET, POST' && pre.headers['access-control-allow-headers'] === 'Content-Type' && pre.headers['access-control-max-age'] === '600' && pre.headers.vary === 'Origin', 'OPTIONS from the public page: 204 and the preflight headers', JSON.stringify(pre.headers));
    check((await ask({ Origin: PAGE, Host: 'evil.example:' + port })).status === 403 && (await ask({ Host: 'evil.example:' + port })).status === 403 && (await ask({ Host: `127.0.0.1:${Number(port) + 1}` })).status === 403, 'a foreign Host (DNS rebinding) is refused, the public page\'s Origin or not');
    for (const p of ['/', '/index.html', '/dist/index.html', '/js/i18n.js', '/package.json']) { const r = await ask({}, 'GET', p); check(r.status === 404 && r.json?.error === 'no such endpoint', `no page of its own: GET ${p} is 404`, r.text.slice(0, 80)); }
    // The list is a constant: no argument, variable or file reaches it.
    const src = readFileSync(path.join(root, 'tools/whatif/runner/server.mjs'), 'utf8'), linkSrc = readFileSync(path.join(root, 'src/whatif/runnerLink.mjs'), 'utf8');
    check(/const allowedOrigins = \(\) => \[PAGE_ORIGIN, \.\.\.allowedHosts\(\)\.map\(\(h\) => 'http:\/\/' \+ h\)\];/.test(src) && /export const PAGE_ORIGIN = 'https:\/\/ramlock\.github\.io';/.test(linkSrc) && !/process\.env\.(?!BROWSER)/.test(src), 'the allowed origins are constants in the code, no flag or variable adds one');
}
check((await call(base, 'POST', '/api/search', 'x=1', { 'Content-Type': 'text/plain' })).status === 415, 'a search request that is not JSON is refused (415)');
check((await call(base, 'POST', '/api/search', '{bad')).status === 400, 'malformed JSON is refused (400)');
check((await call(base, 'POST', '/api/search', { setups: party, bogus: 1 })).status === 400, 'an unknown option is refused (400)');
const body = { setups: party, goal: 'profit', budgets: { Alpha: 5, Beta: 0 }, levers: ['equip'] };
const s1 = await call(base, 'POST', '/api/search', body);
check(s1.status === 200 && s1.json.id === R.searchId(body, simVersion()) && fakes.length === 1 && fakes[0].args.includes('--budgets'), 'search: starts, the id is the hash of the request and the simulation\'s version');
const s2 = await call(base, 'POST', '/api/search', { ...body, goal: 'exp' });
check(s2.status === 409 && s2.json.running === s1.json.id && s2.json.id === s1.json.id && fakes.length === 1, 'one search at a time: a second is refused with the running id');
check((await call(base, 'GET', '/api/version')).json.search === s1.json.id && !('search' in v.json), '/api/version names the search that runs, and none before it');
fakes[0].onProgress({ stage: 'screen', candidatesLeft: 7, runsDone: 3, runsPlanned: 10, secondsPerRun: 2.5, etaSeconds: 9 });
const g1 = await call(base, 'GET', '/api/search/' + s1.json.id);
check(g1.json.state === 'running' && g1.json.progress.runsDone === 3 && g1.json.progress.candidatesLeft === 7, 'progress: the optimizer\'s report is served while it runs');
check(JSON.stringify(g1.json.request) === JSON.stringify({ goal: 'profit', zone: null, tier: null, budgets: { Alpha: 5, Beta: 0 }, players: ['Alpha', 'Beta'], levers: ['equip'], maxPayback: null }), 'request: the status carries the settings the search was asked with (the summary bar\'s), no setups, prices or exports', JSON.stringify(g1.json.request));
{   // The live report: each snapshot the optimizer sends is served with a version, only when newer than the caller's `since`.
    const sid = s1.json.id;
    check(!('partial' in g1.json) && !('partialVersion' in g1.json), 'live report: before the first snapshot the status carries none');
    fakes[0].onPartial({ goal: 'profit', steps: [], best: { foods: {}, drinks: {} } });
    const a = (await call(base, 'GET', '/api/search/' + sid)).json;
    check(a.partial?.goal === 'profit' && Number.isInteger(a.partialVersion) && a.partialVersion > 0, 'live report: a snapshot is served with its version');
    const same = (await call(base, 'GET', `/api/search/${sid}?since=${a.partialVersion}`)).json;
    check(same.state === 'running' && !('partial' in same) && !('partialVersion' in same) && same.progress.runsDone === 3, 'live report: a poll with the current version gets the progress and no report');
    fakes[0].onPartial({ goal: 'profit', steps: [{ id: 'x' }] });
    const b = (await call(base, 'GET', `/api/search/${sid}?since=${a.partialVersion}`)).json;
    check(b.partialVersion > a.partialVersion && b.partial.steps.length === 1, 'live report: a newer snapshot goes out to a caller with the older version');
    check((await call(base, 'GET', `/api/search/${sid}?since=${b.partialVersion + 100}`)).json.partial === undefined && (await call(base, 'GET', `/api/search/${sid}?since=junk`)).json.partialVersion === b.partialVersion, 'live report: a version ahead of the runner gets none; a since that is not a number reads 0');
}
{   // The round history (the chart's data): every finished round newer than `since`, in order; a provisional first look is never kept.
    const sid = s1.json.id, rr = (n, extra = {}) => ({ round: n, stage: 'foods', pools: [], ...extra });
    check(!('rounds' in (await call(base, 'GET', '/api/search/' + sid)).json), 'round history: before the first finished round the status carries none');
    fakes[0].onRound(rr(1, { provisional: true }));
    check(!('rounds' in (await call(base, 'GET', '/api/search/' + sid)).json), 'round history: a provisional first look is served as the latest round and never kept in the history');
    fakes[0].onRound(rr(1)); fakes[0].onRound(rr(2)); fakes[0].onRound(rr(3));
    const all = (await call(base, 'GET', '/api/search/' + sid)).json;
    check(all.rounds?.map((r) => r.round).join() === '1,2,3' && all.round.round === 3 && all.roundVersion > 0, 'round history: a poll that missed three rounds gets all three, in order, and the latest as before');
    const from = (await call(base, 'GET', `/api/search/${sid}?since=${all.roundVersion}`)).json;
    check(!('rounds' in from) && !('round' in from), 'round history: a poll with the current version gets none');
    fakes[0].onRound(rr(4));
    const one = (await call(base, 'GET', `/api/search/${sid}?since=${all.roundVersion}`)).json;
    check(one.rounds?.map((r) => r.round).join() === '4', 'round history: a poll with an older version gets only the rounds after it');
    fakes[0].onPartial({ goal: 'profit', steps: [] });
    const afterPartial = (await call(base, 'GET', `/api/search/${sid}?since=${one.roundVersion}`)).json;
    check(afterPartial.partial && !('rounds' in afterPartial), 'round history: a report snapshot (the shared version counter) does not repeat the rounds already sent');
}
const st = await call(base, 'POST', `/api/search/${s1.json.id}/stop`);
await sleep(50);
const g2 =await call(base, 'GET', '/api/search/' + s1.json.id);
check(st.status === 200 && fakes[0].stopped && g2.json.state === 'stopped' && fake.running === null, 'stop: the search is told to stop and reads stopped');
const s3 = await call(base, 'POST', '/api/search', body);
check(s3.json.id === s1.json.id && fakes.length === 2 && fakes[1].dir === fakes[0].dir, 'resume: the same request again runs in the same folder (its run store)');
await call(base, 'POST', `/api/search/${s1.json.id}/stop`);
await sleep(50);
const rs = await call(base, 'POST', `/api/search/${s1.json.id}/stop`);
check(rs.status === 200 && rs.json.resumed && fakes.length === 3 && fakes[2].dir === fakes[0].dir && JSON.stringify(fakes[2].args) === JSON.stringify(fakes[0].args), 'resume: stop on a stopped search resumes it from its own request (the window\'s Resume)');
fakes.splice(1, 1); // keep fakes[1] as the running one below
writeFileSync(path.join(fakes[1].dir, 'result.json'), JSON.stringify({ goal: 'profit', players: ['Alpha', 'Beta'], steps: [] }));
fakes[1].onExit(0, '');
const g3 = await call(base, 'GET', '/api/search/' + s1.json.id);
check(g3.json.state === 'done' && g3.json.result.players.length === 2, 'done: the result is served with the state');
check((await call(base, 'POST', '/api/search', body)).json.id === s1.json.id && fakes.length === 2, 'a finished request is not run again');
const s4 = await call(base, 'POST', '/api/search', { ...body, goal: 'exp' });
fakes[2].onExit(1, 'line 1\nError: boom');
const g4 = await call(base, 'GET', '/api/search/' + s4.json.id);
check(g4.json.state === 'error' && g4.json.error.includes('boom'), 'error: a failed optimizer reads error with its last lines');
// A search with the window's snapshot through the interface: saved once, passed, and the Resume keeps the same file.
const mpBody = { setups: party, options: { marketplace: snap(1700000000) }, goal: 'exp', budgets: { Alpha: 1, Beta: 1 }, levers: ['equip'] };
const m1 = await call(base, 'POST', '/api/search', mpBody);
const mh = fakes[fakes.length - 1], mFile = path.join(mh.dir, R.MARKETPLACE_FILE);
check(m1.status === 200 && mh.args[mh.args.indexOf('--prices') + 1] === mFile && JSON.parse(readFileSync(mFile, 'utf8')).timestamp === 1700000000, 'search: the window\'s snapshot is saved in the search folder and passed to the optimizer');
const mStat = readFileSync(mFile, 'utf8');
await call(base, 'POST', `/api/search/${m1.json.id}/stop`);
await sleep(50);
const mr = await call(base, 'POST', `/api/search/${m1.json.id}/stop`);
const mh2 = fakes[fakes.length - 1];
check(mr.json.resumed && mh2 !== mh && mh2.args[mh2.args.indexOf('--prices') + 1] === mFile && readFileSync(mFile, 'utf8') === mStat, 'resume: the same saved snapshot is passed again');
mh2.stop(); await sleep(50);
const list = await call(base, 'GET', '/api/results');
check(list.json.length === 1 && list.json[0].id === s1.json.id && list.json[0].goal === 'profit' && !!Date.parse(list.json[0].finished), 'results: finished searches with id, finished, goal, players');
{ // the list reads a result.json again only when it changed (size or time): a second list answers the same; a rewritten one shows its new content
    const f = path.join(resultsDir, s1.json.id, 'result.json'), keep = readFileSync(f, 'utf8');
    const again = await call(base, 'GET', '/api/results');
    writeFileSync(f, JSON.stringify({ ...JSON.parse(keep), goal: 'exp', players: ['Changed'] }));
    const changed = await call(base, 'GET', '/api/results');
    writeFileSync(f, keep);
    check(JSON.stringify(again.json) === JSON.stringify(list.json) && changed.json[0].goal === 'exp' && changed.json[0].players[0] === 'Changed', 'results: the list is the same on a second call and follows a result.json that changed');
}
check((await call(base, 'GET', '/api/results/' + s1.json.id)).json.request?.budgets?.Alpha === 5 && (await call(base, 'GET', '/api/search/' + s1.json.id)).json.request?.levers?.[0] === 'equip', 'request: a saved report (results/<id>) and a finished search\'s status carry the settings it was asked with, from its request.json');
check(JSON.stringify(R.requestShown({ setups: party, options: { zone: '/actions/combat/golem_cave', tier: 2, marketplace: { marketData: {} } }, goal: 'exp', budgets: { Alpha: 7 }, players: ['Alpha'], levers: ['houses'], maxPayback: 90, export: { Alpha: {} } })) === JSON.stringify({ goal: 'exp', zone: '/actions/combat/golem_cave', tier: 2, budgets: { Alpha: 7 }, players: ['Alpha'], levers: ['houses'], maxPayback: 90, simulatedOnly: ['Beta'] }), 'request: requestShown keeps the zone, tier and payback limit, names who is simulated only, and drops setups, prices and exports');
check((await call(base, 'GET', '/api/results/' + s1.json.id)).json.goal === 'profit' && (await call(base, 'GET', '/api/results/000000000000')).status === 404 && (await call(base, 'GET', '/api/results/..%2F..')).status === 404, 'results/<id>: one result; unknown or malformed ids are 404');
{ // a stopped search (its folder holds partial.json, no result.json) is listed too, marked stopped, by the same list; its report is served; the
  // search running now is not listed (a resumed one still holds its old partial.json); once it finishes its result.json is what is listed
    writeFileSync(path.join(mh.dir, 'partial.json'), JSON.stringify({ goal: 'exp', players: ['Alpha', 'Beta'], steps: [], incomplete: true, stoppedBy: 'stop request' }));
    const withStopped = (await call(base, 'GET', '/api/results')).json, stopped = withStopped.find((e) => e.id === m1.json.id);
    check(withStopped.length === 2 && stopped?.stopped === true && stopped.goal === 'exp' && !!Date.parse(stopped.finished) && withStopped.find((e) => e.id === s1.json.id).stopped === undefined, 'results: a stopped search is listed, marked stopped; a finished one carries no mark');
    const report = await call(base, 'GET', '/api/results/' + m1.json.id);
    check(report.status === 200 && report.json.stoppedBy === 'stop request' && report.json.incomplete === true, 'results/<id>: a stopped search serves its partial.json');
    await call(base, 'POST', `/api/search/${m1.json.id}/stop`);
    const resumed = fakes[fakes.length - 1];
    check(fake.running === m1.json.id && !(await call(base, 'GET', '/api/results')).json.some((e) => e.id === m1.json.id), 'results: the search running now is not listed, though its old partial.json is there');
    writeFileSync(path.join(mh.dir, 'result.json'), JSON.stringify({ goal: 'exp', players: ['Alpha', 'Beta'], steps: [] }));
    resumed.onExit(0, '');
    const done = (await call(base, 'GET', '/api/results')).json.find((e) => e.id === m1.json.id);
    check(done && done.stopped === undefined && (await call(base, 'GET', '/api/results/' + m1.json.id)).json.incomplete === undefined, 'results: once it finishes its result.json is listed and served, with no stopped mark');
}
{   // The finished search's round history, from its rounds.jsonl.
    const dir = path.join(resultsDir, s1.json.id);
    check((await call(base, 'GET', `/api/results/${s1.json.id}/rounds`)).json?.length === 0, 'results/<id>/rounds: a finished search with no rounds file gives an empty list');
    writeFileSync(path.join(dir, 'rounds.jsonl'), '{"round":1,"stage":"foods","pools":[]}\n{"round":2,"stage":"foods","pools":[]}\n{"round":3,"sta\n{"round":1,"stage":"drinks","pools":[]}\n');
    const rj = await call(base, 'GET', `/api/results/${s1.json.id}/rounds`);
    check(rj.status === 200 && rj.json.map((r) => r.stage + r.round).join() === 'foods1,foods2,drinks1', 'results/<id>/rounds: one array, in file order, a line cut by a crash skipped');
    check((await call(base, 'GET', '/api/results/000000000000/rounds')).status === 404 && (await call(base, 'GET', '/api/results/..%2F..%2Frounds')).status === 404, 'results/<id>/rounds: an unknown or malformed id is 404');
}
check((await call(base, 'GET', '/api/search/zzz')).status === 404, 'search/<id>: a malformed id is 404');
await fake.close();

// ---- (4) A real optimizer run on a generic party ----
// Beta has no coin: no paid change of Beta's may be screened or bought. Two short stages; 1 or 2 simulated hours.
// The real optimizer is forked as the runner does it; a wrapper keeps every snapshot it sends (fork number, folder, report), in order.
const snaps = []; let forks = 0;
const recLaunch = (a, d) => { const h = R.forkOptimizer(a, d), n = ++forks; let cb = null; Object.defineProperty(h, 'onPartial', { get: () => (r) => { snaps.push({ fork: n, dir: d, r }); cb?.(r); }, set: (f) => { cb = f; } }); return h; };
const real = R.createRunner({ resultsDir: path.join(tmp, 'real'), launch: recLaunch, lowPriority: false });
// What only the end has: the snapshots do not carry it.
const endOnly = ['timing', 'confirmation', 'skills', 'incomplete', 'stoppedBy', 'round']; // (`round`: the last search round, which goes out on its own feed)
const lastSnapIs = (dirName, res) => {
    const mine = snaps.filter((s) => s.dir === dirName), last = mine.filter((s) => s.fork === mine.at(-1).fork).at(-1)?.r;
    if (!last) return 'no snapshot';
    const keys = new Set([...Object.keys(last), ...Object.keys(res)]);
    for (const k of keys) if (!endOnly.includes(k) && JSON.stringify(last[k]) !== JSON.stringify(res[k])) return 'differs at ' + k;
    return '';
};
const rb = await real.listen(0);
// The real search's market: the snapshot with an ask for the cheese helmet at +2, which it does not list (a level with no ask is not a
// candidate since the Philosopher's Mirror is not priced), so Alpha has 4 upgrades (gloves and earrings, +1 and +2) the round-1 checks count on.
// The real search's party wears Magnetic Gloves (best in slot, tools/whatif/bestinslot.mjs) and earrings too: they have enhancement steps, the
// cheese pieces have none. They are priced as the cheese sword and helmet.
const realParty = party.map((s) => ({ ...s, player: { ...s.player, equipment: [...s.player.equipment, { itemLocationHrid: '/item_locations/hands', itemHrid: '/items/magnetic_gloves', enhancementLevel: 0 }, { itemLocationHrid: '/item_locations/earrings', itemHrid: '/items/earrings_of_critical_strike', enhancementLevel: 0 }] } }));
const bigHelm2 = { ...big, marketData: { ...big.marketData, '/items/magnetic_gloves': big.marketData['/items/cheese_sword'], '/items/earrings_of_critical_strike': { ...big.marketData['/items/cheese_helmet'], 2: { a: 30000, b: 25000 } } } };
const req = { setups: realParty, options: { zone: '/actions/combat/fly', tier: 0, comdrop: 0, comexp: 0, marketplace: { ...bigHelm2, timestamp: 1700000000 } }, goal: 'profit', budgets: { Alpha: 1e9, Beta: 1 }, levers: ['equip'], unitHours: 2, confirmHours: 2, firstSeeds: 4, maxRounds: 6, lockRule: 'reading', readingStep: 8, leaders: 4, maxUp: 2, swaps: false, z: 0, jobs: 2 };
const wait = async (id, until, ms = 300000) => { const t = Date.now(); const trace = []; for (;;) { const r = (await call(rb, 'GET', '/api/search/' + id)).json; trace.push(r.progress); if (until(r) || Date.now() - t > ms) return { r, trace }; await sleep(150); } };
const r1 = await call(rb, 'POST', '/api/search', req);
const id = r1.json.id, dir = path.join(tmp, 'real', id);
const first = await wait(id, (r) => r.state !== 'running' || (r.progress?.runsDone ?? 0) >= 2);
await call(rb, 'POST', `/api/search/${id}/stop`);
const stopped = await wait(id, (r) => r.state !== 'running', 60000);
const runsAtStop = existsSync(path.join(dir, 'runs.jsonl')) ? readFileSync(path.join(dir, 'runs.jsonl'), 'utf8') : '';
const partial = existsSync(path.join(dir, 'partial.json')) ? JSON.parse(readFileSync(path.join(dir, 'partial.json'), 'utf8')) : null;
check(first.trace.some((p) => p && p.stage === 'screen' && p.runsPlanned > 0), 'progress: the screen stage reports runs planned');
check(stopped.r.state === 'stopped' && partial?.stoppedBy === 'stop request', 'stop: the real search stops with exit code 3 and says so in partial.json');
check(runsAtStop.split('\n').filter(Boolean).length >= 2 && runsAtStop.split('\n').filter(Boolean).every((l) => JSON.parse(l).checkpoints), 'stop: the run store keeps every finished run, whole lines');
await call(rb, 'POST', '/api/search', req);
const fin = await wait(id, (r) => r.state !== 'running');
const runsAfter = readFileSync(path.join(dir, 'runs.jsonl'), 'utf8');
const res = fin.r.result;
check(fin.r.state === 'done' && !!res, 'resume: the same request finishes');
check(runsAfter.startsWith(runsAtStop) && res?.timing.runsThisCall === runsAfter.split('\n').filter(Boolean).length - runsAtStop.split('\n').filter(Boolean).length, 'resume: the runs before the stop are reused, not run again');
check(fin.trace.some((p) => p && p.runsDone > 0 && p.secondsPerRun > 0 && p.etaSeconds != null), 'progress: runs done, seconds per run measured, time left');
check(fin.r.progress?.stage === 'done', 'progress: the last stage is done');
if (res) {
    check(JSON.stringify(res.budgets) === JSON.stringify({ Alpha: 1e9, Beta: 1 }) && res.setups.length === 2 && res.options.zone === '/actions/combat/fly' && res.options.levers.includes('equip') && res.partySize === 2, 'result: budgets per player, the base setups, the run options at the top');
    check(res.options.simVersion === simVersion(), 'result: names the version of the simulation its runs were made with', String(res.options.simVersion));
    check(res.options.pricesTimestamp === 1700000000 && res.options.pricesSource === 'snapshot' && res.options.prices.endsWith(id + '/' + R.MARKETPLACE_FILE) && existsSync(path.join(dir, R.MARKETPLACE_FILE)), 'result: the request\'s snapshot was used, its timestamp beside options.prices');
    check(res.overBudget.length > 0 && res.overBudget.every((c) => c.player === 'Beta' && c.cost > 0 && c.desc && c.id) && !res.candidateList.some((c) => res.overBudget.some((o) => o.id === c.id)), 'result: Beta\'s priced changes are listed as over budget (id, player, desc, cost), never screened');
    check(readFileSync(path.join(dir, 'result.md'), 'utf8').includes('## Priced, over budget, not ranked'), 'result.md: the over-budget list');
    {   // The live report: the snapshots of the last fork (the resumed one), in the order the optimizer sent them.
        const mine = snaps.filter((s) => s.dir === dir), lastFork = mine.at(-1)?.fork, seq = mine.filter((s) => s.fork === lastFork).map((s) => s.r);
        const iPriced = seq.findIndex((r) => r.candidateList && r.basePerUser === undefined), iHalved = seq.findIndex((r) => Number.isFinite(r.basePerUser));
        check(seq.length >= 2 + res.steps.length && iPriced >= 0 && iHalved > iPriced, 'live report: snapshots arrive in order: candidates priced, then the last halving, then one per step', `${seq.length} snapshots, priced at ${iPriced}, halved at ${iHalved}`);
        check(seq.every((r, i) => i === 0 || (r.steps.length >= seq[i - 1].steps.length && r.notConfirmed.length >= seq[i - 1].notConfirmed.length)) && seq.slice(0, iHalved + 1).every((r) => r.steps.length === 0) && seq.every((r) => !('timeOnly' in r) && !('timing' in r) && !('confirmation' in r)), 'live report: steps and not-confirmed only grow; no step before the last halving; no timing or confirmation in a snapshot');
        // The steps as the search took them; the rows of `steps` are one purchase per slot (oneperslot.mjs), so a later pick on a slot changes the row it joins.
        const stepsOf = (r) => r.searchSteps ?? r.steps;
        check(stepsOf(res).every((s, k) => seq.some((r) => stepsOf(r).length === k + 1 && JSON.stringify(stepsOf(r)[k]) === JSON.stringify(s))) && seq.every((r) => stepsOf(r).every((s, k) => JSON.stringify(s) === JSON.stringify(stepsOf(res)[k]))), 'live report: every step appears the moment it is confirmed, final as it is in the result, and never changes after');
        check(!res.steps.some((s) => s.pending) && new Set(res.steps.flatMap((s) => s.ops.map((o) => `${s.player}:${o.slot}`))).size === res.steps.length, 'live report: the result has one row per slot, each with its final figures', res.steps.map((s) => s.desc).join(' | '));
        const diff = lastSnapIs(dir, res);
        check(diff === '', 'live report: the last snapshot is the result without the confirmation, timing and skills ' + diff);
        check(Object.keys(res).every((k) => k in seq.at(-1) || endOnly.includes(k)), 'live report: the result has no key the last snapshot lacks, except the end-only ones');
        console.log(`     (live report: ${seq.length} snapshots in the resumed run)`);
    }
    check(Array.isArray(res.dominated) && res.dominated.length === 0, 'result: the dominated group is present (empty: this search has no market swaps)');
    check(res.candidateList.every((c) => !c.id.startsWith('Beta:') || c.cost <= 0) && res.candidateList.some((c) => c.id.startsWith('Alpha:') && c.cost > 0), 'budget per player: Beta\'s paid changes are never screened, Alpha\'s are');
    check(res.singles.length > 0 && res.singles.every((s) => s.player && Array.isArray(s.ops) && s.ops.length && typeof s.accepted === 'boolean' && Math.abs(s.gainPerUser * 2 - s.gain) < 1e-6 && Math.abs(s.sePerUser * 2 - s.se) < 1e-6), 'rows: player, ops, accepted, gainPerUser and sePerUser (party figure / party size)');
    check(res.steps.every((s) => s.runningSpend && s.runningSpend.Beta === 0 && s.runningSpend.Alpha <= 1e9 && s.player === 'Alpha'), 'steps: each carries every player\'s running spend; Beta spends nothing');
    let sum = 0;
    check(res.steps.every((s) => { sum += s.cost; return Math.abs(s.runningSpend.Alpha - sum) < 1e-6; }), 'steps: Alpha\'s running spend is the sum of Alpha\'s steps');
    {   // basePerUser: the party base (mean over the last stage's base seeds, from the run store) over the party size.
        const lines = readFileSync(path.join(dir, 'runs.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        const baseKey = lines.find((l) => l.tag === 'base')?.key, h = res.rounds.confirmHours, k = res.rounds.confirmSeeds * res.baseMult;
        const vals = lines.filter((l) => l.tag === 'base' && l.key === baseKey && l.checkpoints.some((c) => c.simHours === h)).sort((a, b) => a.seed - b.seed).slice(0, k).map((l) => l.checkpoints.find((c) => c.simHours === h).party.profitAfterTaxPerDay);
        const party = vals.reduce((a, x) => a + x, 0) / vals.length;
        check(vals.length === k && Number.isFinite(res.basePerUser) && Math.abs(res.basePerUser * res.partySize - party) < 1e-6 * Math.max(1, Math.abs(party)), 'result: basePerUser is the party base over the last stage base seeds divided by the party size', `${res.basePerUser} x ${res.partySize} vs ${party} (${vals.length} of ${k})`);
    }
    check(res.singles.every((s) => [s.sharedGainPerUser, s.sharedSePerUser, s.ownSuppliesPerDay, s.ownSuppliesSe].every(Number.isFinite) && s.sharedSePerUser >= 0 && s.ownSuppliesSe >= 0 && (s.paybackOwn === null || Math.abs(s.paybackOwn - s.cost / (s.sharedGainPerUser - s.ownSuppliesPerDay)) < 1e-6 * s.paybackOwn)) && res.singles.every((s) => (s.paybackOwn === null) === !(s.cost > 0 && s.sharedGainPerUser - s.ownSuppliesPerDay > 0)), 'rows: shared gain per user, own supplies and the buyer payback (cost / (shared - supplies), null unless both above 0)');
    check(res.steps.every((s) => Number.isFinite(s.sharedGainPerUser) && Number.isFinite(s.ownSuppliesPerDay) && 'paybackOwn' in s), 'steps: the split fields are present');
    {   // The pick check: every step was re-measured on fresh seeds (20001..) before it joined; the seeds stay out of the other blocks.
        const lines = readFileSync(path.join(dir, 'runs.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        check(res.steps.every((s) => s.fresh && s.fresh.seeds >= 16 && s.fresh.seeds <= 64 && s.fresh.seeds % 16 === 0 && s.fresh.seedFrom === 20001 && s.fresh.seedTo === 20000 + s.fresh.seeds && [s.fresh.gainPerUser, s.fresh.sePerUser, s.fresh.buyerNet, s.fresh.buyerNetSe].every(Number.isFinite) && s.fresh.accepted === true), 'pick check: every step carries its fresh reading (gain, error, buyer net per user, 16 to 64 seeds from 20001) and it was accepted');
        check(Array.isArray(res.notConfirmed) && res.notConfirmed.every((n) => n.desc && n.id && Number.isInteger(n.step) && n.step >= 1 && n.fresh && n.fresh.accepted === false && Number.isFinite(n.fresh.gainPerUser)) && res.pickCheck.firstSeed === 20001, 'pick check: notConfirmed is a list of rows with their step and fresh reading; the rule is in the result');
        check(lines.every((l) => ((l.tag === 'sure' || l.tag === 'read') === (l.seed > 20000)) && (l.tag !== 'confirm' || (l.seed > 10000 && l.seed <= 20000)) && (l.seed <= 10000 || l.tag === 'sure' || l.tag === 'read' || l.tag === 'confirm')) && lines.every((l) => (l.tag !== 'sure' && l.tag !== 'read') || (l.seed <= 20200 && l.checkpoints.some((c) => c.simHours === res.rounds.unitHours))), 'pick check: its runs and the leaders\' reading runs are tagged sure or read on seeds from 20001 only; the search seeds and the final confirmation seeds stay in their own blocks');
        // rounds.jsonl: finished rounds only (a provisional first-look record goes to the window, never here); each pool sorted by its column.
        const rl = readFileSync(path.join(dir, 'rounds.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        // The order is that of what the column shows: a figure whose range reaches 0 is written "≈ 0", so it ranks as 0.
        const shown = (l, col) => { const v = l[col]; if (col === 'payback' || isRough(l)) return v; const lo = col === 'buyerNet' ? l.netLow : l.low, hi = col === 'buyerNet' ? l.netHigh : l.high; return Number.isFinite(v) && Number.isFinite(lo) && Number.isFinite(hi) && Math.abs(v) <= (hi - lo) / 2 ? 0 : v; };
        // The order: while no row has a run (hasFigure, src/whatif/figure.mjs) the pool is in build order and says sortedBy null; else the firm figures come first,
        // then the rough ones (isRough), each part sorted by the column, and the rows with no run follow in build order.
        const builtUp = (rows) => rows.every((l, i) => i === 0 || rows[i - 1].built <= l.built);
        const sortedCol = (rows, col) => rows.every((l, i) => { if (i === 0) return true; const x = shown(rows[i - 1], col), y = shown(l, col); return !Number.isFinite(y) || (Number.isFinite(x) && (col === 'payback' ? x <= y : x >= y)); });
        const cols = ['buyerNet', 'payback', 'reading'], part = (l) => (!hasFigure(l) ? 2 : isRough(l) ? 1 : 0);
        const listOk = (rows, p) => { const parts = [0, 1, 2].map((n) => rows.filter((l) => part(l) === n)); return rows.every((l, i) => i === 0 || part(rows[i - 1]) <= part(l)) && (parts[2].length === rows.length ? p.sortedBy === null && cols.includes(p.sortPending) && builtUp(rows) : cols.includes(p.sortedBy) && sortedCol(parts[0], p.sortedBy) && sortedCol(parts[1], p.sortedBy) && builtUp(parts[2])); };
        const led = (p) => p.leaders.filter((l) => !['near', 'tied'].includes(l.status)), only = (p, s) => p.leaders.filter((l) => l.status === s); // after the leaders, the changes tied with the best, then those stopped at the run limit: a list each
        const sortedOk = (p) => (!led(p).length || listOk(led(p), p)) && p.leaders.map((l) => l.id).join() === [...led(p), ...only(p, 'tied'), ...only(p, 'near')].map((l) => l.id).join() && ['tied', 'near'].every((s) => !only(p, s).length || listOk(only(p, s), { sortedBy: p.sortedBy ?? p.sortPending }));
        const parts = rl.filter((r) => r.part); // a part that is no race: one round, rows of its own (rowfigures.mjs)
        check(parts.length > 0 && parts.every((r) => r.round === 1 && !r.provisional), 'rounds.jsonl: the parts that are no race have a record too', JSON.stringify(parts.map((r) => r.stage)));
        rl.splice(0, rl.length, ...rl.filter((r) => !r.part));
        check(rl.length > 0 && rl.every((r) => !r.provisional && r.readingMin === res.rounds.readingMin && r.pools.every((p) => p.leaders.every((l) => Number.isFinite(l.hours) && l.hours === l.searchHours + l.readHours))), 'rounds.jsonl: only finished rounds (no provisional record), each with the reading minimum and the hours of every leader (search + fresh)');
        check(rl.every((r) => r.pools.every(sortedOk)), 'rounds.jsonl: each pool is sorted by its one column (free by the buyer\'s gain, paid by payback shortest first), the firm figures before the rough ones; the changes stopped at the run limit follow in a list of their own');
        check(rl.every((r) => r.pools.every((p) => p.leaders.every((l) => l.status !== 'zero' || (Number.isFinite(l.netLow) ? l.netLow <= 0 && l.netHigh >= 0 : l.low <= 0 && l.high >= 0)))), 'rounds.jsonl: a leader is "zero" only when its range reaches 0');
        // round 1 asks for the runs seed by seed (seed 1 of every candidate, then seed 2, ...).
        // (the first 4 sweeps of 4 candidates: with the elimination rule the first race can lock in its 5th sweep, and the next race's seed 1 then follows)
        // Judged on the order they were asked in, which the finish order bounds whatever the load: with 2 lanes, by the i-th finish only the
        // first i + 2 runs were handed out, so a run finishing i-th was asked i-th or i+1-th at the latest; asked seed-major, every run of a
        // lower seed came before it, so no more than i + 1 of them can exist. A slow run (a busy machine) only finishes later, which this allows.
        const vr = lines.filter((l) => l.tag === 'variant').slice(0, 16);
        check(vr.length >= 8 && vr.every((l, i) => vr.filter((e) => e.seed < l.seed).length <= i + 1), 'round 1: the runs are asked for seed-major (with 2 lanes, the i-th run to finish has at most i + 1 runs of a lower seed among the first 16): ' + vr.map((l) => l.seed).join());
        // The pick check has no row of its own (d926965): it is drawn on the row of the stage whose winner it checks, from the global counts
        // progress.picksPlanned / picksDone. A check is too short for the 150 ms poll to be sure to see a row while it checks, so the counts are read.
        const pk = fin.trace.filter((p) => p && p.picksPlanned !== undefined), rowsSeen = fin.trace.flatMap((p) => p?.parts || []), endParts = fin.r.progress.parts;
        check((res.steps.length === 0 || pk.length > 0) && pk.every((p, i) => i === 0 || p.picksPlanned >= pk[i - 1].picksPlanned) && pk.every((p) => p.picksDone <= p.picksPlanned) && rowsSeen.every((r) => !r.checking || (r.checkDone <= r.checkPlanned)) && !endParts.some((r) => r.kind === 'picks' || r.checking) && (pk.length === 0 || pk.at(-1).picksDone === pk.at(-1).picksPlanned) && endParts.filter((r) => r.state !== 'waiting' && r.state !== 'skipped').every((r) => r.state === 'done'), 'pick check: the progress carries its runs (planned never drops, done never exceeds it, on a row too), all done at the end, no row still checking and no picks row');
        // A pick-check run the check runs itself is tagged sure (core.mjs sureReqs); one a leader's reading already ran on the same seed (tag read) is
        // reused, not run again, so the tags alone cannot count the check's runs: its own count is progress.picksPlanned.
        const fresh = lines.filter((l) => l.tag === 'sure' || l.tag === 'read');
        console.log(`     (pick check: ${res.steps.length} confirmed, ${res.notConfirmed.length} not confirmed, ${pk.at(-1)?.picksPlanned ?? 0} runs in its checks; on fresh seeds ${lines.filter((l) => l.tag === 'sure').length} runs by the checks alone and ${lines.filter((l) => l.tag === 'read').length} by the leaders' readings, which the checks reuse, ${fresh.reduce((a, l) => a + l.wallSeconds, 0).toFixed(1)} core-seconds for ${fresh.reduce((a, l) => a + l.hours, 0)} sim hours)`);
    }
    const { acceptBoth } = await mod('tools/whatif/buyer.mjs');
    check(res.singles.every((s) => Math.abs(s.gainPerUser - s.sharedGainPerUser) < 1e-9 * Math.max(1, Math.abs(s.gainPerUser)) && Math.abs(s.sePerUser - s.sharedSePerUser) < 1e-9 * Math.max(1, s.sePerUser)) && res.steps.every((s) => Math.abs(s.gainPerUser - s.sharedGainPerUser) < 1e-9 * Math.max(1, Math.abs(s.gainPerUser))), 'party figure: on the profit goal the party gain per user of a row and error are the shared loot gain per user and its error (no food or drink in them)');
    check(res.singles.every((s) => Number.isFinite(s.buyerNet) && s.buyerNetSe >= 0 && Math.abs(s.buyerNet - (s.sharedGainPerUser - s.ownSuppliesPerDay)) < 1e-6 * Math.max(1, Math.abs(s.buyerNet)) && s.accepted === (acceptBoth(s.gain, s.se, s.buyerNet, s.buyerNetSe, res.z) && !s.judged)), 'accept rule: every row carries the buyer net (his share of the loot gain minus his supplies change) and its error, and accepted is acceptBoth of the party gain and the buyer net at z');
    check(res.singles.every((s) => !('acceptedParty' in s) && !('helpsParty' in s)) && !('helpsParty' in res) && res.steps.every((s) => s.accepted && !('acceptedParty' in s)), 'no acceptedParty or helpsParty field in the rows, the steps or the result');
    check(!readFileSync(path.join(dir, 'result.md'), 'utf8').includes('Helps the party'), 'result.md: no helps-the-party section');
    check(!res.confirmation || (Object.keys(res.confirmation.buyerByPlayer).join() === Object.keys(res.budgets).join() && Object.entries(res.confirmation.buyerByPlayer).every(([p, b]) => Number.isFinite(b.gain) && b.se >= 0 && (b.payback === null || (b.payback > 0 && Math.abs(b.payback - res.confirmation.runningSpend[p] / b.gain) < 1e-6 * b.payback))) && res.confirmation.buyerByPlayer.Beta.payback === null && Number.isFinite(res.confirmation.sharedGainPerUser) && Object.keys(res.confirmation.ownSuppliesByPlayer).join() === Object.keys(res.budgets).join() && Object.keys(res.confirmation.paybackOwnByPlayer).join() === Object.keys(res.budgets).join() && res.confirmation.paybackOwnByPlayer.Beta === null), 'confirmation: buyerByPlayer (gain, error, payback = spent / gain, none for Beta who bought nothing), shared gain per user, supplies change and buyer payback per player');
    { const md = readFileSync(path.join(dir, 'result.md'), 'utf8'); check(md.includes('Party gain per user') && md.includes("Buyer's gain per day") && md.includes('Cost path') && !md.includes('Own supplies per day') && !md.includes('| Stage |') && !md.includes('Shared gain'), 'result.md: the party and buyer columns, no Stage, Shared gain or Own supplies'); }
    check(!res.confirmation || (res.confirmation.gainPerUser * 2 - res.confirmation.gain < 1e-6 && res.confirmation.runningSpend), 'confirmation: per-user figures and spend');
    console.log(`     (${res.steps.length} steps, ${res.singles.length} singles, ${res.timing.runsThisCall} runs after the resume)`);
}
// A request with no snapshot: result.json says the committed file was used, and its date.
const plainReq = { setups: party, options: { zone: '/actions/combat/fly', tier: 0, comdrop: 0, comexp: 0 }, goal: 'profit', budgets: { Alpha: 0, Beta: 0 }, levers: ['equip'], unitHours: 1, confirmHours: 1, onlyCandidates: ['none'], z: 0, jobs: 2 };
const p1 = await call(rb, 'POST', '/api/search', plainReq);
const pf = (await wait(p1.json.id, (r) => r.state !== 'running')).r;
if (pf.state !== 'done') console.log(JSON.stringify(pf).slice(0, 600));
check(pf.state === 'done' && pf.result.options.pricesSource === 'committed' && pf.result.options.pricesTimestamp === big.timestamp && pf.result.options.prices === 'tools/calibration/marketplace-2026-11-03.json', 'result: no snapshot in the request: the committed file, its name and its timestamp', JSON.stringify(pf.error || pf.result?.options));
// Foods and drinks first (Stage F, Stage D): the consumables lever decides each player's food filling and drink filling before the
// rest of the search and they become the baseline. A party with a giant pouch (3 food and 3 drink slots) would make hundreds of
// drink fillings, so this player has the pouch-less 1 slot of each: the stages stay small. Beta has no consumables to change.
{
    const eater = { ...party[0], name: 'Alpha', food: { '/action_types/combat': ['/items/donut'].map((itemHrid) => ({ itemHrid })) }, drinks: { '/action_types/combat': ['/items/attack_coffee'].map((itemHrid) => ({ itemHrid })) } };
    const reqF = { setups: [eater, party[1]], players: ['Alpha'], options: { zone: '/actions/combat/fly', tier: 0, comdrop: 0, comexp: 0 }, goal: 'profit', budgets: { Alpha: 0 }, levers: ['consumables', 'triggers'], probe: '1x1', unitHours: 1, confirmHours: 1, maxRounds: 6, lockRule: 'reading', readingStep: 8, leaders: 4, maxSteps: 0, z: 0, jobs: 2 };
    const f1 = await call(rb, 'POST', '/api/search', reqF);
    const ff = (await wait(f1.json.id, (r) => r.state !== 'running', 1800000)).r;
    if (ff.state !== 'done') console.log(JSON.stringify(ff).slice(0, 600));
    const fr = ff.result, ids = fr?.candidateList.map((c) => c.id) || [], singles = fr?.singles || [];
    check(ff.state === 'done' && !!fr, 'foods first: the search with the consumables lever finishes', String(ff.error || ''));
    const fills = singles.filter((s) => s.id.startsWith('Alpha:foodfill=')), dfills = singles.filter((s) => s.id.startsWith('Alpha:drinkfill='));
    check(fills.length > 0 && fills.every((s) => s.stage === 'food' && s.hiddenFood === true && 'judged' in s && [null, 'deaths', 'kills'].includes(s.judged) && s.ops.length > 0 && s.ops.every((o) => ['food', 'trigger'].includes(o.op))), 'Stage F: the food fillings are rows flagged stage food, hidden from the report, with the judge field and food ops');
    check(dfills.length > 0 && dfills.every((s) => s.stage === 'drink' && s.hiddenFood === true && s.ops.length > 0 && s.ops.every((o) => o.op === 'drink')), 'Stage D: the drink fillings are rows flagged stage drink, hidden from the report, with drink ops only (no trigger op)');
    check(!ids.some((i) => /foodfill|drinkfill|^Alpha:(food|drink)\d/.test(i)) && singles.filter((s) => !s.stage).every((s) => !/foodfill|drinkfill/.test(s.id)), 'the rest of the search has no food or drink candidates');
    check(!ids.some((i) => /^Alpha:trig:/.test(i) && !fr.best.foods.Alpha.items.some((f) => i.startsWith('Alpha:trig:' + f.item.split('/').pop() + ':')) && !/toxic|entangle/.test(i)), 'the trigger candidates are built on the baseline: food owners are the baseline foods; there are no drink owners');
    {   // The live report from the foods and drinks on: the foods first, then the drinks, then the priced candidates, then the last halving.
        const fdir = path.join(tmp, 'real', f1.json.id), seq = snaps.filter((s) => s.dir === fdir).map((s) => s.r);
        check(seq.length >= 4 && seq[0].best?.foods?.Alpha && !Object.keys(seq[0].best.drinks).length && !seq[0].candidateList && seq.find((r) => r.best.drinks?.Alpha) && !seq.find((r) => r.best.drinks?.Alpha).candidateList, 'live report (foods): the first snapshot has the foods and no drinks, the first with drinks has them (the foods stage may publish a snapshot per round before it), neither has the candidates yet', seq.map((r) => Object.keys(r.best.foods).length + '/' + Object.keys(r.best.drinks).length + '/' + !!r.candidateList).join(' '));
        // The foods stage may publish a snapshot per round (its best so far) before its last one (since bfeeba9 its race can read on for more rounds), so
        // the drinks' first snapshot is compared with the one just before it, the foods stage's last.
        const iD = seq.findIndex((r) => r.best.drinks?.Alpha);
        check(iD >= 1 && seq[iD].best.foods.Alpha && JSON.stringify(seq[iD].best.foods.Alpha) === JSON.stringify(seq[iD - 1].best.foods.Alpha) && JSON.stringify(seq[iD].best.foods.Alpha) === JSON.stringify(fr.best.foods.Alpha) && seq[iD].baselineOps !== undefined, 'live report (foods): the foods stay as they were when the drinks arrive (the foods stage\'s last snapshot, as in the result); the baseline ops are in the snapshot', `drinks first at ${iD}`);
        check(seq.some((r) => r.candidateList && r.basePerUser === undefined) && Number.isFinite(seq.at(-1).basePerUser), 'live report (foods): then the priced candidates, then the last halving');
        check(['foods', 'drinks'].every((k) => { const e = fr.best[k].Alpha; return e.unchanged ? !('fresh' in e) : (e.fresh && e.fresh.seeds >= 16 && e.fresh.seeds <= 64 && e.fresh.seedFrom === 20001 && e.fresh.accepted === true); }), 'best: a changed filling carries its fresh reading (16 to 64 seeds from 20001, accepted); an unchanged one has none');
        check((fr.notConfirmed || []).every((n) => ['food', 'drink'].includes(n.kind) && n.step === null && n.fresh && n.fresh.accepted === false), 'notConfirmed: a filling that failed has kind food or drink and no step');
        const diff = lastSnapIs(fdir, fr);
        check(diff === '', 'live report (foods): the last snapshot is the result without the confirmation, timing and skills ' + diff);
    }
    const b = fr.best, be = (kind) => b[kind].Alpha;
    check(b && Object.keys(b.foods).join() === 'Alpha' && Object.keys(b.drinks).join() === 'Alpha', 'result.best: foods and drinks, one entry per searched player');
    check(be('foods').items.length === 1 && 'trigger' in be('foods').items[0] && (be('foods').items[0].trigger === null || typeof be('foods').items[0].trigger === 'string') && be('drinks').items.length === 1 && !('trigger' in be('drinks').items[0]), 'result.best: items in slot order, a food with its trigger text (or null), a drink without a trigger');
    check(['foods', 'drinks'].every((k) => be(k).items.every((x) => Number.isInteger(x.slot) && (x.same === undefined || x.same === true)) && Array.isArray(be(k).empty) && Number.isInteger(be(k).slots) && be(k).slots >= be(k).items.length + be(k).empty.length), 'result.best: each item carries its slot (and same: true when the player has it there now), the entry the empty slots and the slot count');
    check(['foods', 'drinks'].every((k) => !be(k).unchanged || be(k).items.every((x) => x.same === true)), 'result.best: a player left unchanged has every item flagged same');
    for (const kind of ['foods', 'drinks']) {
        const e = be(kind);
        check(e.unchanged ? !('gain' in e) : [e.gain, e.se, e.buyerNet, e.buyerNetSe].every(Number.isFinite), 'result.best.' + kind + ': an unchanged player has no figures; a changed one has gain, se, buyerNet, buyerNetSe');
    }
    const chosenOps = fr.baselineOps || [];
    check(chosenOps.every((o) => ['food', 'drink', 'trigger'].includes(o.op) && o.player === 'Alpha') && (be('foods').unchanged ? !chosenOps.some((o) => o.op === 'food') : chosenOps.some((o) => o.op === 'food')) && (be('drinks').unchanged ? !chosenOps.some((o) => o.op === 'drink') : chosenOps.some((o) => o.op === 'drink')), 'baselineOps: the chosen filling ops, none for an unchanged kind');
    check(chosenOps.length === 0 ? !fr.confirmation : JSON.stringify(fr.confirmation?.ops) === JSON.stringify(chosenOps), 'confirmation: the original base against the final baseOps (foods and drinks included), none when nothing changed');
    check(Object.keys(fr.drinkPruning || {}).join() === 'Alpha' && fr.drinkPruning.Alpha.kept === 18 && fr.drinkPruning.Alpha.dropped.a === 6, 'result.drinkPruning: the counts per player', JSON.stringify(fr.drinkPruning));
    check(existsSync(path.join(tmp, 'real', f1.json.id, 'need.json')), 'need.json is kept in the search folder');
    const md = readFileSync(path.join(tmp, 'real', f1.json.id, 'result.md'), 'utf8');
    check([...fills, ...dfills].every((s) => !md.includes(s.desc)), 'the food and drink filling rows are not in result.md');
    const mdAt = (s) => md.indexOf(s);
    check(mdAt('## Best foods and drinks') >= 0 && mdAt('### Best foods') > mdAt('## Best foods and drinks') && mdAt('### Best drinks') > mdAt('### Best foods') && mdAt('Everything below is measured on top of these foods and drinks.') > mdAt('### Best drinks') && mdAt('## Changes, in order') > mdAt('Everything below is measured'), 'result.md: Best foods and drinks above Changes, in order, with the baseline line');
    check(md.includes('- Alpha: ' + be('foods').items.map((x) => x.item.split('/').pop() + (x.trigger ? ` (${x.trigger})` : '')).join(', ') + (be('foods').unchanged ? ' (no change)' : '')) && md.includes('- Alpha: ' + be('drinks').items.map((x) => x.item.split('/').pop()).join(', ') + (be('drinks').unchanged ? ' (no change)' : '')), 'result.md: one line per player with the items in slot order');
    // Off: without the consumables lever there is no Stage F, no Stage D and no best.
    const f2 = await call(rb, 'POST', '/api/search', { ...reqF, levers: ['equip'], onlyCandidates: ['none'], budgets: { Alpha: 0 } });
    const off = (await wait(f2.json.id, (r) => r.state !== 'running')).r;
    check(off.state === 'done' && Object.keys(off.result.best.foods).length === 0 && !off.result.singles.some((s) => s.stage), 'consumables off: no Stage F or Stage D, no filling rows, result.best empty');
    check(!readFileSync(path.join(tmp, 'real', f2.json.id, 'result.md'), 'utf8').includes('Best foods and drinks'), 'consumables off: result.md has no Best foods and drinks section');
    console.log('     (' + ids.length + ' candidates in the rest, ' + fills.length + ' food and ' + dfills.length + ' drink fillings)');
}
await real.close();

// ---- (5) A page of another origin reaches nothing, also from a real browser (the public page's way in: whatif-public-page.mjs) ----
// A headless Chrome this test launches itself (tools/chrome-launcher.mjs).
const { launchChrome } = await mod('tools/chrome-launcher.mjs');
const chromeExe = process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome';
if (!existsSync(chromeExe)) console.log('skip browser check: no Chrome');
else {
    const launched = [];
    const web = R.createRunner({ resultsDir: path.join(tmp, 'web'), launch: (a, d) => { const h = fakeLaunch(a, d); launched.push(h); return h; }, lowPriority: false });
    const url = await web.listen(0);
    const other = http.createServer((q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end('<p>other</p>'); });
    await new Promise((r) => other.listen(0, '127.0.0.1', r));
    const chrome = await launchChrome({ userDataDir: path.join(tmp, 'chrome') });
    try {
        const page = await chrome.newPage();
        const go = async (u) => { await page.send('Page.navigate', { url: u }); for (let i = 0; i < 100; i++) { const r = await page.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }); if (r.result.value === 'complete') return; await sleep(100); } };
        const ev = async (expr) => (await page.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
        await go(`http://127.0.0.1:${other.address().port}/`);
        const foreign = await ev(`fetch(${JSON.stringify(url + 'api/version')}).then((r) => 'read ' + r.status, () => 'blocked')`);
        await ev(`fetch(${JSON.stringify(url + 'api/search')}, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: '{}' }).then(() => 'sent', () => 'blocked')`);
        check(foreign === 'blocked' && launched.length === 0, 'browser: a page of another origin can neither read the interface nor start a search');
    } finally { await chrome.close(); other.close(); await web.close(); }
}

// ---- The port holder probe (holderVersion): a busy runner of ours is recognized; a stranger is decided at once, a silent one after the wait ----
{
    const serve = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => r(s)); });
    const timed = async (f) => { const t0 = Date.now(); const v = await f(); return [v, Date.now() - t0]; };
    const busy = await serve((req, res) => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ runner: 'r1', engine: 'e1' })); }, 3500));
    const [v1, ms1] = await timed(() => R.holderVersion(busy.address().port));
    check(v1?.runner === 'r1' && v1?.engine === 'e1' && ms1 >= 3400, `holderVersion: a runner of ours that answers after 3.5 s (busy) is recognized (${ms1} ms)`);
    const web = await serve((req, res) => { res.writeHead(404, { 'Content-Type': 'text/html' }); res.end('<h1>not found</h1>'); });
    const [v2, ms2] = await timed(() => R.holderVersion(web.address().port));
    check(v2 === null && ms2 < 1000, `holderVersion: another web server is a stranger, decided at once (${ms2} ms)`);
    const json = await serve((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"name":"other"}'); });
    const [v3, ms3] = await timed(() => R.holderVersion(json.address().port));
    check(v3 === null && ms3 < 1000, `holderVersion: a JSON answer without runner and engine is a stranger, decided at once (${ms3} ms)`);
    const net = await import('node:net');
    const closer = await new Promise((r) => { const s = net.createServer((c) => c.destroy()); s.listen(0, '127.0.0.1', () => r(s)); });
    const [v4, ms4] = await timed(() => R.holderVersion(closer.address().port));
    check(v4 === null && ms4 < 1000, `holderVersion: a program that drops the connection is a stranger, decided at once (${ms4} ms)`);
    const silent = await new Promise((r) => { const s = net.createServer(() => {}); s.listen(0, '127.0.0.1', () => r(s)); });
    const [v5, ms5] = await timed(() => R.holderVersion(silent.address().port, 1200));
    check(v5 === null && ms5 >= 1100 && ms5 < 3000 && R.HOLDER_WAIT_MS === 10000, `holderVersion: a silent holder is a stranger once the wait ends (1.2 s here, ${ms5} ms; 10 s by default)`);
    for (const s of [busy, web, json, closer, silent]) { s.closeAllConnections?.(); s.close(); }
    silent.unref(); closer.unref();
}

// The runner's version names the build's own commit: VERSION.txt of an unpacked build wins over the git HEAD of a repository around it
// (an unpacked exe inside some repository named that repository's commit); git is asked only when there is no stamp.
{
    console.log('-- runner version: the build stamp');
    const inRepo = mkdtempSync(path.join(root, '.tmp-stamp-'));
    try {
        writeFileSync(path.join(inRepo, 'VERSION.txt'), 'node v24.15.0; commit abc1234\n');
        check(R.buildCommit(inRepo) === 'abc1234', 'a build inside a repository names its VERSION.txt commit, not the HEAD around it');
        writeFileSync(path.join(inRepo, 'VERSION.txt'), 'node v24.15.0\n');
        check(R.buildCommit(inRepo) === null, 'a stamp that names no commit names none (never the HEAD around it)');
    } finally { rmSync(inRepo, { recursive: true, force: true }); }
    const head = (await import('node:child_process')).execFileSync('git', ['-C', root, 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim();
    check(R.buildCommit(root) === head, 'a checkout with no stamp names its git HEAD');
    const stamped = mkdtempSync(path.join(root, '.tmp-stamp-'));
    try {
        mkdirSync(path.join(stamped, 'dist')); writeFileSync(path.join(stamped, 'dist', 'index.html'), '<script src="bundle.00000000.js"></script>');
        writeFileSync(path.join(stamped, 'VERSION.txt'), 'node v24.15.0; engine abcd1234; commit abc1234\n');
        check(R.buildEngine(stamped) === 'abcd1234' && R.buildCommit(stamped) === 'abc1234', 'a build names its stamp\'s engine and commit, never a dist/ beside it');
        writeFileSync(path.join(stamped, 'VERSION.txt'), 'node v24.15.0; commit abc1234\n');
        check(R.buildEngine(stamped) === 'unknown', 'a stamp that names no engine names none');
    } finally { rmSync(stamped, { recursive: true, force: true }); }
    check(R.buildEngine(root) === /bundle\.([0-9a-f]+)\.js/.exec(readFileSync(path.join(root, 'dist', 'index.html'), 'utf8'))[1], 'a checkout with no stamp names its committed page\'s bundle hash');
}

// Chrome lets go of its profile some seconds after it is killed.
for (let i = 0; ; i++) { try { rmSync(tmp, { recursive: true, force: true }); break; } catch (e) { if (i === 30) { console.log(`warning: could not remove ${tmp}: ${e.code}`); break; } await sleep(1000); } }
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
