// The what-if search, as a function (docs/codebase/whatif-runner.md): rounds that keep refining every single change still in contention (two pools,
// K leaders each, readings on fresh seeds for the leaders), greedy stacking with a pick check on fresh seeds, one confirmation. It was tools/whatif/optimize.mjs; that file is now the Node shell (command line, files, forked run processes).
// This file imports no fs, process, os or child_process, so any shell can drive it. A shell hands it:
//   settings  { flags, argsText, jobs, pricesFile, pricesKey, setupsDir, simVersion }: the flags as data (options.mjs; the flags are listed in optimize.mjs),
//             the command line for the report, the run processes to use, the price snapshot's name (opaque; the run processes read it) and
//             its name in the result, the setups folder name (opaque, passed to the run processes), the version of the simulation the runs are made with
//             (simversion.cjs, in the run keys and in the result; null when a scenario answers the runs)
//   seams     { data, store, pool, sink, stop, hash, sim }:
//     data   { setups, market, pricesTimestamp, exportData, userTrig }: the party, the price snapshot, the exporter JSON, the user's trigger candidates
//     store  load() yields every saved run record (a sync or an async iterable); put(record) saves one; readAux(name) / writeAux(name, value) keep need.json, probe.json and presses.json;
//            each may answer a value or a promise of it: the core awaits every call (the Node store is synchronous, the page's IndexedDB store is not)
//     pool   run(task) resolves with the run's result { variant, seed, wallSeconds, checkpoints }, or null once drop() (the runs in flight) or kill() (the pool) ended it
//     sink   progress(p), partial(snapshot), round(r), stopped(snapshot, { replay }) (replay: this call made no run of its own, so a report already there says more and stays), final(snapshot, markdown) -> where the markdown went
//     stop   { requested, done }: requested is true once the user asked to stop; done is 'accept' or 'skip' once he pressed one of the two stage buttons (the race stage running now ends at once, its runs in flight ended: Accept with its pick taken as it is; Skip with a pool that has no lock left unchanged); press(mode) is the core's (set by main()): the shell calls it on a press, never sets done itself; breathe(), optional, lets the shell's messages in (a 'stop' is only read between two pieces of work): the core awaits it inside its long work
//     hash   sha1 hex of a text (the run keys)
//     sim    { probeRun, measureNeed, measureAbility, zoneMonsters, buildDtos, priceRun, runValue }: the engine's own functions (priceRun(checkpoint): a run's checkpoint with its
//            money at this search's prices, engine-pure.mjs priceCheckpoint; probeRun: the trigger counter's run, tools/whatif/probe.mjs; it
//            answers only plain numbers, so a page worker can run it); the core awaits every call that simulates (zoneMonsters, priceRun and runValue run none and answer at once); runValue(zone, tier, { cowbells }): one finished dungeon run's value at the search's prices (dungeonRun's perRun, engine-pure.mjs; asked for a dungeon only); enhanceBar, optional, replaces bestinslot.mjs's (a synthetic scenario with enhanceAny)
// Resolves with { stopped } (stopped: the search ended early, every finished run is in the store, the same call resumes).
import { applyOps } from '../../src/whatif/applyOps.mjs';
import { makePricer, MARKET_TAX, TAX_LABEL, upgradeLevels, swapLevelsOf, slotPrice, highestFree, ownedInstead, bookPurchases } from './prices.mjs';
import { consumableType } from './consumables.mjs';
import { foodFillCands } from './foodfill.mjs';
import { hideSettingAlternatives } from './alternatives.mjs';
import { drinkFillCands } from './drinkfill.mjs';
import { dropChainStates } from './pools.mjs';
import { rowsOf, rowOps, resultRows } from './oneperslot.mjs';
import { nearPickOf, reachesLimit } from './nearpick.mjs';
import { tMult, errorsAt, contention, countsOf, eliminate, releaseOut, reopen, nearestSeparation, bounds, poolKey, poolSorter, acceptTakes, togetherOf, readNext, setKey, budgetGroups, rankedOf, stampOut, changeEntry, leadersFirst, severalEnd, severalBest } from './rounds.mjs';
import { mergeProbes, triggerCands, localCands, zoneCharges, effectiveTriggers, triggerText, joinTriggerDesc } from './triggers.mjs';
import { chargeNote } from '../../src/whatif/trigger-words.mjs';
import { halfWidth, marginOf } from './margin.mjs'; // the one ±
import { skillCands, skillReport, parseSkillLeft, trainedSkills, ratesOf } from './levers/skills.mjs';
import { upgradeCands, ownedAbilities, booksChange, LEVER_NAMES as UPGRADE_LEVERS } from './levers/houses.mjs'; // houses, abilitylevels, books (phase 3)
import { booksForPlayer, bookSlotNow, BOOKS_FIRST_HOURS } from './books.mjs'; // the books stage: ability books and switches, judged by the measuring loop
import { MOOPASS, mooOffer } from './moopass.mjs'; // a week of MooPass, judged as a charm is
import { charmsForPlayer, skillXpNow, charmCands, confirmCharm } from './charms.mjs'; // the charms stage: another charm, judged by the levels it brings
import { searchLoadout, KEEP, MAX_RUNS, TANK_SETS, MEASURE } from './loadoutsearch.mjs'; // the loadout stage: whole ability sets
import { searchParty, partyCheck, stepsOf, partyRows, optionsOf, LOOK as PARTY_LOOK, FILL_KEEP, RACE_HOURS, PARTY_KEEP, PARTY_SCHEDULE } from './loadoutparty.mjs'; // a dungeon's: the whole party, its auras first
import { finalCheck, confirmRow, loadoutNow, rowsWithin, soonestFirst, batched, rowOf as loadoutRowOf } from './loadoutfinal.mjs'; // its best ones at the character's real levels, with books
import { precisions } from './ladder.mjs';
import { shrineCands, parseSteps as parseShrineSteps, parseCap as parseShrineCap } from './levers/shrines.mjs'; // guild shrines
import { parseBudgetList, resolveBudgets, zeroSpend, affordable, pay, spendOf, NO_LIMIT_TEXT } from './budgets.mjs';
import { isDominatedSwap } from './dominated.mjs';
import { enhanceBar } from './bestinslot.mjs';
import { defaultPlayer } from '../calibration/default-player.mjs';
import { isAura, playerFit, misfit, abilityMisfit } from './stylefit.mjs';
import { createParts } from './progress.mjs';
import { standBehind, partRecord, loadoutFigures } from './rowfigures.mjs'; // what the window's rows open on, beside the race records
import { createStageRuns } from './stageruns.mjs'; // the runs each stage has made, over its races and a resume
import { lookOptions, shortLook } from './shortlook.mjs'; // the short first look of the coffee stage
import { MIN_GAIN_PCT } from '../../src/whatif/minGain.mjs';
import { parseSeals } from '../../src/whatif/seals.mjs';
import { levelOf } from './level.mjs'; // how sure the search must be: one level for its ranges, its cuts and its checks
import { SURE_BLOCK, verdict, rangeOf, checkPick, firstConfirmed, confirmFillings, checkSet } from './sure.mjs';
import { inReach } from './lastlook.mjs';
import { paybackDays, overPaybackLimit, paybackUnit, HORIZON_DAYS } from '../../src/whatif/payback.mjs';
import { FIGURE_MIN_SEEDS, hasFigure, isRough, showsFigure } from '../../src/whatif/figure.mjs';
// A count with its noun, singular for 1 ("1 run", "2 runs").
const nOf = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
import { refineTrigger } from './refine.mjs';
import { createRunQueue } from './queue.mjs';
import { lootOf, suppliesOf, barsFrom, diffStat as diffStatBy, pairedDiff, buyerNet, acceptBoth, scoreOf, rankEst, rankAcceptedFirst } from './buyer.mjs';
import { makeArg, list } from './options.mjs';
import { runOptions, keyOptionsOf, runKey } from './runkey.mjs'; // the run key, shared with the places look (look.mjs)
import { dungeonOf, dungeonFigures, runFigures, refusalOf, keysRefusal, keysAgainstChests, tokensAtZero, goalFigure, TOKEN_VALUES, DUNGEON_GOALS, FAILED_RUNS_LIMIT, measureOf, runsOf, waveShown } from '../../src/whatif/dungeon.mjs'; // a dungeon run's value, its goals and the failed-runs rule
import { zoneOf } from './zone-arg.mjs'; // --zone checked against the game's combat zones (Git Bash path conversion undone)
import { gameMap, RULES } from './gameData.mjs'; // the game maps of the set the rules setting picks
import abilitySlotsLevelRequirementList from '../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json' with { type: 'json' };
const itemDetailMap = gameMap('itemDetailMap'), abilityDetailMap = gameMap('abilityDetailMap'), combatStyleDetailMap = gameMap('combatStyleDetailMap');

export async function main(settings, seams) {
    const { data, store: runStore, pool: runPool, sink: outSink, stop: stopSignal, hash, sim } = seams;
    const { probeRun, measureNeed, measureAbility, zoneMonsters, buildDtos, priceRun, xpPerBase, wisdomOf, enhanceBar: barOf = enhanceBar } = sim;
    const arg = makeArg(settings.flags);
    // A press of a stage button (the shell calls stop.press(mode) on the runner's { done } message): stop.done takes the mode, and a race batch that
    // runs now has its runs in flight ended at once (dropRuns, set by ensure() while such a batch runs: the pool's drop()).
    let dropRuns = null;
    // Long work outside the run processes (the need and probe runs, building the candidates, a round's estimates, a resumed search's replay) lets the shell's
    // messages in as it goes, so a stop asked for meanwhile ends the search there: breathe() throws STOPPED, which main() turns into the stop.
    const STOPPED = Symbol('stopped');
    const breathe = async () => { await stopSignal.breathe?.(); if (stopSignal.requested) throw STOPPED; };
    stopSignal.press = (mode) => { stopSignal.done = mode; dropRuns?.(); };
    // The stage-button presses this search took (presses.json in its own folder, beside its runs): one entry per press at the point it took effect,
    // { mode: 'accept' | 'skip', stage, race (the race's number in the search, from 1: a stage that races again after a failed pick check is a new race),
    // round (the stage's round), phase: 'look' | 'search' | 'reading' (it ended that phase's runs in flight) | 'end' (read once the round was in) }. A resume (the same
    // search's folder) replays each one at the same point through stop.press, the live press's own path; a new search has its own folder and reads none.
    const presses = (await runStore.readAux?.('presses.json')) ?? [];

    const ownGoal = arg('goal', 'profit');
    let goal = ownGoal; // what the running stage ranks by: the search's goal, or in a dungeon a party can hardly finish 'wave' (rankBy, src/whatif/dungeon.mjs measureOf)
    const errorRule = arg('error', 'unpaired'); // design revision 6
    const baseMult = Number(arg('base-mult', errorRule === 'unpaired' ? 4 : 1));
    const level = levelOf(arg('sure', null)); // --sure, in %: what follows is its value unless the flag of its own is given; none: the levels from before it
    const z = arg('z', null) === null ? level.z : Number(arg('z')), zMany = errorsAt(z), checkMax = level.checkMax; // the check's errors (by the runs read: errorsAt), those of very many runs, and the most seeds of a check
    // The smallest gain worth showing (sure.mjs): a change whose best case is under it leaves the race (barsOf), and a check stops on 'too small to matter' once its whole range is under this % of the buyer's own profit
    // per day (of the party figure on another goal), measured on the check's own base arm (freshRead). 0 = no change is ruled out as too small, and only a loss ends a check early.
    const minGainPct = Number(arg('min-gain-pct', MIN_GAIN_PCT));
    if (!(minGainPct >= 0)) throw new Error('--min-gain-pct: a share of the buyer\'s own profit per day, in %, 0 or more');
    // The search that keeps refining (anytime-search-design.md). Every number below is a named option with the design's proposed value;
    // none is decided (the report lists them as open). Unit of work: one seed of `unit-hours` (50). Round 1 gives every candidate
    // `first-seeds` (2) seeds; each later round gives every candidate still in contention `round-seeds` more.
    let unitH = Number(arg('unit-hours', 50)); // (a race with its own run length, a dungeon's loadouts, has it here while it runs)
    const firstK = Number(arg('first-seeds', 2));
    const roundSeeds = Number(arg('round-seeds', 1));
    const leadersK = Number(arg('leaders', 10)); // K leaders per pool
    const pauseMult = Number(arg('pause-mult', level.pauseMult)); // errors: a candidate is paused when its upper bound at this many errors is below the leaders' line
    const coverage = Number(arg('coverage', level.coverage)); // the displayed range is a t range at this coverage
    const lastLookOn = arg('last-look', 'on') !== 'off'; // the far jumps set aside by the payback limit are measured once more before the search ends (off: for the tests and measurements)
    const nearRuns = Number(arg('near-runs', level.nearRuns)); // a change whose range is still on both sides of the smallest gain worth showing after this many runs stops being measured (rounds.mjs stopNear; 0 = never)
    const readStep = Number(arg('reading-step', 2)); // reading seeds added per leader per round (0 = none)
    const readMin = Number(arg('reading-min', 8)); // a leader with fewer reading seeds is shown as too few
    const lockRule = String(arg('lock-rule', 'both')); // 'both': the elimination rule's last candidate standing whose reading seeds pass the pick check; 'reading': the pick check only
    const aheadRounds = Number(arg('ahead', 4)); // rounds run ahead of the pending decision, only by threads its own runs leave free (queue.mjs; 0 = none)
    const frontFirst = Number(arg('leaders-first', 1)) > 0; // the last decision's leaders get their next run before the other changes (rounds.mjs leadersFirst; 0 = the order the changes were built in)
    const look = lookOptions(arg, { unitH }); // the short first look before round 1 of a race that asks for one (the drinks): --look-runs (5, 0 = none) runs of --look-hours (2)
    const fillKeep = Number(arg('fill-keep', FILL_KEEP)); // (a dungeon) the foods or coffee sets of a player that race after their short look
    const maxRounds = Number(arg('max-rounds', 0)); // rounds per race (0 = no limit: the search ends by stop, --max-minutes, or when nothing can still help)
    const finK = Number(arg('confirm-seeds', level.confirmSeeds)); // seeds of the pick check, the foods and drinks confirmation, the final confirmation (and a trigger refinement's judgement)
    const finH = Number(arg('confirm-hours', dungeonOf(gameMap('actionDetailMap')[zoneOf(arg('zone', '/actions/combat/infernal_abyss'))]) ? 50 : 300)); // their hours per seed: the old last stage's, so a pick is measured as it was before the rounds search (the race itself runs at unit-hours); 50 in a dungeon, whose runs are steadier
    if (!(firstK >= 2 && roundSeeds >= 1 && leadersK >= 1 && pauseMult > 0 && coverage > 0 && coverage < 1 && readStep >= 0 && nearRuns >= 0 && aheadRounds >= 0 && ['both', 'reading'].includes(lockRule))) throw new Error('rounds options: --first-seeds >= 2, --round-seeds >= 1, --leaders >= 1, --pause-mult > 0, 0 < --coverage < 1, --reading-step >= 0, --ahead >= 0, --lock-rule both|reading');
    if (errorRule === 'unpaired' && firstK < 2) throw new Error('unpaired rule: at least 2 runs per variant');
    const stages = [{ k: firstK, h: unitH }]; // the one fixed stage left: round 1, today's screen
    const fin = { k: finK, h: finH }; // the measurement of the pick checks, the confirmation and the trigger refinement
    const booksFirstH = Number(arg('books-first-hours', BOOKS_FIRST_HOURS)); // the books stage's first block: hours per seed (books.mjs; more only where a row is unsettled, up to --confirm-hours)
    if (!(booksFirstH > 0)) throw new Error('--books-first-hours must be above 0');
    const keep = [];
    const players = list(arg('players', null) ?? defaultPlayer(data.setups.map((s) => s.name)));
    // With no --max-up, the upgrades are every level the market sells above the worn one (+1 to +3 with no ask listed apart as no
    // seller); with no --swap-levels, the swaps are every level of the new item the market sells (prices.mjs upgradeLevels,
    // swapLevelsOf). Either option given keeps its old meaning: +1 to +max-up (3); the given levels (0 and the worn level).
    const maxUp = Number(arg('max-up', 3));
    const upAllListed = arg('max-up', null) == null;
    const swapsOn = arg('swaps', true) !== false;
    const swapLevels = list(arg('swap-levels', '0,same'));
    const swapAllListed = arg('swap-levels', null) == null;
    const onlySlots = list(arg('slots', null));
    const onlyCands = list(arg('only-candidates', null));
    const maxSteps = Number(arg('max-steps', 20));
    const jobs = settings.jobs;
    const maxMinutes = Number(arg('max-minutes', Infinity));
    const confirmOffset = Number(arg('confirm-seed-offset', 10000));
    // The pick check (confirmPick): seeds above the final confirmation's block (10001..20000), blocks of SURE_BLOCK per arm, at most checkMax.
    const sureOffset = confirmOffset + 10000;
    const buyOffset = sureOffset + 20000; // the seeds a loadout is checked on before it is bought (the pick check's chose it)
    const lookOffset = sureOffset + 10000; // the seeds of the short first look's runs (shortlook.mjs), a block of their own
    const partyOffset = lookOffset + 10000; // the seeds a dungeon's loadouts are chosen on in their final check: the pick check that follows reads its own, so a lucky choice does not confirm itself (buyOffset's block too: a search has the one check or the other, never both)
    const setupsDir = settings.setupsDir, pricesFile = settings.pricesFile;
    const options = runOptions({ comdrop: Number(arg('comdrop', 20)), comexp: Number(arg('comexp', 20)), moopass: arg('moopass', false) === true, seals: parseSeals(arg('seals', null), data.setups.map((s) => s.name)), tier: Number(arg('tier', 4)), zone: zoneOf(arg('zone', '/actions/combat/infernal_abyss')), cowbells: arg('cowbells', false) === true }, pricesFile);
    // A dungeon (docs/codebase/whatif-dungeons.md): its tiers and party size are the game data's; two goals of its own; --tokens zero counts its tokens as 0.
    const dungeon = dungeonOf(gameMap('actionDetailMap')[options.zone]), dungeonName = options.zone.split('/').pop();
    const tieRuns = Number(arg('tie-runs', dungeon ? finK : 0)); // (a dungeon) changes of one player still standing together after this many runs each count as tied (rounds.mjs tieOf; 0 = only by the tie width): the pick check has no more
    const tokens = String(arg('tokens', 'shop'));
    if (!['profit', 'exp', ...DUNGEON_GOALS].includes(goal)) throw new Error(`unknown goal ${goal}; goals: profit, exp, and in a dungeon ${DUNGEON_GOALS.join(', ')}`);
    if (!dungeon && DUNGEON_GOALS.includes(goal)) throw new Error(`--goal ${goal} is for a dungeon; ${dungeonName} is none`);
    if (!TOKEN_VALUES.includes(tokens)) throw new Error(`--tokens: ${TOKEN_VALUES.join(' or ')}`);
    if (goal === 'tokens' && tokens === 'zero') throw new Error('--goal tokens with --tokens zero: every token would be worth 0');
    if (dungeon && !(options.tier >= 0 && options.tier <= dungeon.maxTier)) throw new Error(`${dungeonName} has tiers 0 to ${dungeon.maxTier}, not ${options.tier}`);
    if (dungeon && data.setups.length > dungeon.maxPartySize) throw new Error(`${dungeonName} takes up to ${dungeon.maxPartySize} players, not ${data.setups.length}`);
    const LEVERS = ['equip', 'foods', 'drinks', 'owned', 'abilities', 'order', 'triggers', 'skills', ...UPGRADE_LEVERS, 'charms', 'shrines', 'loadout'];
    const ALL_LEVERS = LEVERS.filter((l) => l !== 'loadout'); // `all`: every lever but the loadout search, while 'abilities' and 'order' still are levers of their own
    const shrineOpts = { cap: parseShrineCap(arg('shrine-cap', null)), steps: parseShrineSteps(arg('shrine-steps', null)) }; // the guild's shrine levels (null = the game's maximum; a number = every shrine; else { <slug>: level }) and the jumps
    const skillOpts = { maxUp: Number(arg('skill-up', 2)), left: parseSkillLeft(arg('skill-left', null)), items: itemDetailMap, styles: combatStyleDetailMap };
    // `pairs` is no longer a lever (the foods and drinks race tries whole combinations): an old command line or request that names it still runs, the name is ignored.
    // `consumables`, the one lever the foods and the drinks were before they were split, is read as both (an old command line, request or saved search).
    const levers = new Set(String(arg('levers', 'equip')).split(',').flatMap((x) => (x === 'all' ? ALL_LEVERS : x.trim() === 'consumables' ? ['foods', 'drinks'] : [x.trim()])).filter((x) => x !== 'pairs'));
    for (const l of levers) if (!LEVERS.includes(l)) throw new Error('unknown lever ' + l + '; levers: ' + LEVERS.join(','));
    // The loadout search (loadoutsearch.mjs) works its trigger values out from the place's monsters.
    const loadoutMonsters = levers.has('loadout') ? zoneMonsters(options.zone, options.tier) : null;
    const loadoutRule = { keep: Number(arg('loadout-keep', KEEP)), maxRuns: Number(arg('loadout-runs', MAX_RUNS)), tankSets: Number(arg('loadout-tank-sets', TANK_SETS)) };
    if (!(loadoutRule.keep >= 1 && loadoutRule.tankSets >= 1 && loadoutRule.maxRuns >= firstK)) throw new Error('loadout options: --loadout-keep >= 1, --loadout-tank-sets >= 1, --loadout-runs >= --first-seeds');
    // --export: the old single character export (an object with its `name`), or a map { "<player name>": <that player's export> }.
    // Levers that need a player's export never block a search: that player is skipped by the lever (result.skippedNoExport).
    const exportData = data.exportData ?? null;
    const exportMap = exportData && typeof exportData.name !== 'string' ? exportData : null;
    let budget = null, budgetSource;
    const budgetList = parseBudgetList(arg('budgets', null) === true ? null : arg('budgets', null));
    if (arg('budget', null) !== null) { budget = Number(arg('budget')); budgetSource = 'typed'; }
    else if (exportData && !exportMap) { budget = exportData.coin; budgetSource = 'exporter coin'; if (!(budget >= 0)) throw new Error('exporter JSON has no coin'); }
    else if (Object.keys(budgetList).length) budgetSource = 'per player';
    else throw new Error('--budget, --budgets or --export required');
    if (Object.keys(budgetList).length && budget != null) budgetSource = `per player, else ${budgetSource}`;
    const budgets = resolveBudgets(players, budgetList, budget ?? NaN);
    const maxPayback = Number(arg('max-payback', 0));
    if (!(maxPayback >= 0)) throw new Error('--max-payback: a number of days, 0 for no limit');

    const [probeK, probeH] = String(arg('probe', '1x50')).split('x').map(Number);
    const trigOpts = { owners: list(arg('trigger-owners', null)), fixed: list(arg('trigger-fixed', null)), charging: levers.has('triggers') && zoneCharges(loadoutMonsters ?? zoneMonsters(options.zone, options.tier)) };
    const userTrig = data.userTrig ?? {};
    let probeStore = null; // set by probeBase() before candidates are built
    let needStore = null; // set by needBase() before candidates are built: the party's food need per player (foodfill.mjs)
    const metric = (cp) => goalFigure(cp, goal);
    // A stored checkpoint as this search reads it: a dungeon's tokens at 0 when the setting says so (the store always holds them at their shop trade).
    const asRead = (cp) => (dungeon && tokens === 'zero' ? tokensAtZero(cp, MARKET_TAX) : cp);
    const setups0 = data.setups;
    const market = data.market; // the price snapshot's market table
    const pricer = makePricer(market);
    const t0 = Date.now();

    // ---- Run cache and pool ----
    // key -> Set of the seeds run for that setup that this search has asked for (`asked`): what pick() and the first look count. A run made ahead, or held by this
    // search's own record from before a stop, is in the cache only: it counts once the search asks for it, so every decision reads the seeds it would read if each round
    // ran alone, and a resumed search follows the uninterrupted one. The runs of another search's record (--cache-from, `shared`) count from the start.
    const seedIndex = new Map(), asked = new Set();
    const cache = new Map(); // key#seed -> { wallSeconds, hours, byHours: {h: metricsCheckpoint} }
    // --cache-from a.jsonl,b.jsonl: earlier runs.jsonl files read as well (never written), so a new search reuses
    // another search's runs of the same setups without copying them.
    const stageRuns = createStageRuns();
    let noDrops = 0; // the stored runs left out because they hold no drops (put)
    for await (const r of runStore.load()) { put(r); stageRuns.load(r.key + '#' + r.seed, r); if (r.shared) show(r.key, r.seed); }
    if (noDrops) console.log(`${noDrops} stored runs hold no drops (made before runs kept them) and cannot be priced: they are not read, and what this search needs of them is run again`);
    // The runs the record held when this process started (a resume's runs kept from before the stop): ensure() counts the ones a batch asks for (progress.runsKept).
    const fromRecord = new Set(cache.keys());
    // A resumed search's elapsed time goes on from where it stopped: the time the search's folder recorded (its last progress.json) plus this process's own.
    const elapsedBefore = Number((await runStore.readAux?.('progress.json'))?.elapsedSeconds) || 0;
    // A run's checkpoint as the search reads it: its money at this search's prices, whatever it was made at (the drops stay in the store).
    function valued(raw) { const { loot, ...cp } = priceRun(raw); return asRead(cp); }
    function put(r) {
        const id = r.key + '#' + r.seed;
        const prev = cache.get(id);
        if (dungeon && r.checkpoints.some((cp) => cp.dungeon?.wave === undefined)) return; // a dungeon run stored before its waves were counted, or before runs were valued (its profit then counted the monsters' loot)
        if (settings.simVersion && r.checkpoints.some((cp) => !cp.loot)) { noDrops++; return; } // stored before runs kept their drops: it cannot be priced, so it is made again, never read at its old money
        const byHours = {};
        for (const cp of r.checkpoints) byHours[Math.round(cp.simHours)] = valued(cp);
        // Two records of one id are the same run at two lengths: the longer one counts, with the checkpoints of both. A record an earlier version made at
        // other stage hours is longer than a run asked for now, and may lack its checkpoint.
        const { wallSeconds, hours } = prev && prev.hours >= r.hours ? prev : r;
        cache.set(id, { wallSeconds, hours, byHours: { ...byHours, ...prev?.byHours } });
    }
    function show(key, seed) {
        if (!seedIndex.has(key)) seedIndex.set(key, new Set());
        seedIndex.get(key).add(seed);
    }
    // The search asks for these runs: the ones in the cache count from here, the others once they land (ensure).
    function askFor(reqs) {
        for (const r of reqs) { const key = keyOf(r.ops), id = key + '#' + r.seed; asked.add(id); if (cache.has(id)) show(key, r.seed); }
    }
    // No price stands in the key: put() prices every run, stored or new, at this search's prices (runkey.mjs).
    const keyOptions = keyOptionsOf(options, RULES, settings.simVersion); // a test-rules run never matches a live one (runkey.mjs)
    // The snapshot's own time (marketplace.json timestamp, seconds) and where it came from, for result.json (not in the key).
    // "committed": a file of tools/calibration (the repo's saved snapshot); "snapshot": any other file, such as the one the
    // runner saves from the window's request.
    const pricesStamp = data.pricesTimestamp;
    const pricesMeta = { pricesTimestamp: Number.isFinite(pricesStamp) ? pricesStamp : null, pricesSource: settings.pricesKey.startsWith('tools/calibration/') ? 'committed' : 'snapshot' };
    const keys = new Map(); // the ops as text -> their run key: a round asks for the key of every seed it reads, and the rounds ahead ask again
    // The one run key (runkey.mjs): the places look keys its runs the same way.
    const keyOf = (ops) => { const s = JSON.stringify(ops); let k = keys.get(s); if (k === undefined) keys.set(s, k = runKey(hash, setups0, ops, keyOptions)); return k; };
    const BOOK_LEVERS = ['abilitylevels', 'books'], partyOn = levers.has('loadout') && !!dungeon, fillsOn = !!dungeon && ['foods', 'drinks'].some((k) => levers.has(k)), finalOn = levers.has('loadout') && goal === 'profit' && !partyOn, charmStageOn = levers.has('charms') && goal === 'profit', booksOn = (BOOK_LEVERS.some((l) => levers.has(l)) || finalOn) && goal === 'profit'; // the books stage and the loadouts' final check (profit goal only: their rule is the payback)
    const allHours = [...new Set([...stages.map((s) => s.h), fin.h, ...(partyOn || fillsOn ? [PARTY_LOOK.hours, RACE_HOURS] : []), ...(partyOn ? PARTY_SCHEDULE.map((x) => x.h) : []), ...(booksOn || charmStageOn ? precisions({ firstHours: booksFirstH, fullHours: fin.h }).map((x) => x.h) : [])])].sort((a, b) => a - b);
    let stoppedByTime = false;
    const wallLog = [], wallSum = { h: 0, s: 0 }; // per run actually made in this invocation, and the sums of their sim. hours and wall seconds (every progress message reads them)
    // The stage a run made now is of (stageruns.mjs): the race's, else the part that is reported; none while a Change is under check (its runs count on the check).
    let raceStage = null;
    const stageNow = () => raceStage ?? (checkCtx ? null : progress.stage);

    // ---- Progress (delivery design section 3): the stage, candidates left, runs of the current batch, seconds per run
    // measured, and the batch's time left from the measured core-seconds per sim hour. The batch is one stage (the
    // screen, a halving, a greedy step, the confirmation); later stages are not in etaSeconds (etaScope: 'stage').
    const progress = { coverage, stage: 'start', candidatesLeft: null, runsDone: 0, runsPlanned: 0, secondsPerRun: null, etaSeconds: null, etaScope: 'stage', elapsedSeconds: 0 };
    let batch = { hoursLeft: 0, wall: 0, done: 0 };
    // The runs of the pick checks, counted as distinct runs (a run is one arm on one seed; a run counted once is never counted again, a
    // cached run is done when it is counted): planned never drops and done never exceeds it. Shown as the part "Confirming the picks".
    // The same counts take every run of a Change's work between its race's end and its pick being taken or left out (checkOn, below): the trigger refinement,
    // the refined change's measurement, the original base the first step's single rows need, a budget-group race; a run is done once (doneIds).
    const sure = { planned: 0, done: 0, counted: new Set(), doneIds: new Set() };
    let partsTracker = null; // stacked parts (progress.mjs), created once the candidates are known
    const STAGE_FIELDS = ['round', 'phase', 'stageCandidates', 'stageContending', 'stagePaused', 'stageAcceptable', 'stageSeparate', 'stageDropped', 'stageNear', 'stageTied', 'stageBack', 'stageLastLook', 'stageRuns', 'stageSimHours', 'roundsAhead', 'runsAhead', 'runsEnded', 'roundsBefore', 'stageEnded', 'stageSkipped', 'stageToCheck']; // the progress fields of a race stage
    // The end mark of a race stage outlives the race: the pick checks that follow report under the same stage name, and the row must stay done (no
    // stage buttons) through them. It goes when the next race starts, and at the confirmation and the end (they carry no stage field).
    // stageToCheck: whether the ended race left something to check (a check that fails takes it up again); false once that is over, so the row is done for good.
    const STAGE_END = ['stageEnded', 'stageSkipped', 'stageToCheck'];
    let notConfirmedList = null; // result.notConfirmed once the report exists (read by report())
    let stageCtx = null; // the race stage's own counters (race() sets it, clears it at the stage's end): added to every progress message of the stage
    // The check of a Change (checkOn): while it is set, every progress message is that Change's check (stage 'confirming picks', checkingStage its race stage),
    // whatever runs, so its row reads "Checking the winner" with these runs counted, never "Done", until the pick is taken or left out (checkOff).
    let checkCtx = null;
    const checkOff = () => { checkCtx = null; if (progress.stageToCheck) progress.stageToCheck = false; };
    function report(patch = {}) {
        if (patch.stage === 'base' || patch.stage === 'confirmation' || patch.stage === 'done') for (const k of STAGE_END) delete progress[k];
        if (patch.stage === 'confirmation' || patch.stage === 'done' || patch.stage === 'stopped') checkOff();
        // A part that is no race counts its runs over all its batches, from what it had before a stop (ensure).
        if (patch.stage && patch.stage !== progress.stage && !stageCtx && !checkCtx) progress.runsDone = progress.runsPlanned = stageRuns.of(patch.stage).runs;
        Object.assign(progress, patch, stageCtx ? stageCtx() : {}, checkCtx ?? {});
        // A first look announces itself before its runs are asked for: what the stage already had (a resume) stays on its row.
        if (patch.look && !stageCtx && !checkCtx) { progress.runsDone = stageRuns.of(patch.stage).runs; progress.runsPlanned = Math.max(progress.runsPlanned, progress.runsDone); }
        const wall = wallSum.s, hours = wallSum.h;
        const left = progress.runsPlanned - progress.runsDone;
        progress.secondsPerRun = batch.done ? batch.wall / batch.done : wallLog.length ? wall / wallLog.length : null;
        progress.etaSeconds = left <= 0 ? 0 : hours ? Math.round((wall / hours) * batch.hoursLeft / Math.min(jobs, left)) : null;
        progress.elapsedSeconds = elapsedBefore + Math.round((Date.now() - t0) / 1000);
        if (sure.planned) { progress.picksPlanned = sure.planned; progress.picksDone = sure.done; }
        // The runs going at this moment (the run queue's): their count, and the candidates they belong to (ids, from the race's `owners`; a run no candidate owns, the base's, counts but has no id).
        progress.inFlight = { runs: flightRuns, ids: [...new Set([...flightKeys.keys()].map((k) => flightOwners?.get(k)).filter((id) => id !== undefined))] };
        if (partsTracker) progress.parts = partsTracker.sync(progress);
        outSink.progress(progress);
    }
    let flightRuns = 0, flightOwners = null; // runs in flight now; variant key -> candidate id of the batch that runs (ensure's `owners`)
    const flightKeys = new Map(); // variant key -> the runs of it in flight
    const madeAhead = new Set(); // the runs made ahead and not asked for yet
    const aheadLog = { done: 0, ended: 0, furthest: 0 }; // the race's runs made ahead of the pending round, those ended or dropped because their change left, the furthest round run
    let onLanded = null; // ensure's `onRun`, while it waits
    const taskOf = (key, r) => ({ variant: key, ops: r.ops, seed: r.seed, options, setupsDir, tag: r.tag, h: r.h, checkpoints: allHours.includes(r.h) ? allHours.filter((x) => x <= r.h) : [r.h] });
    // A store that answers a promise (the page's) is written while the threads go on; ensure() and the search's end wait until every run so far is stored, and a
    // failed write ends the search with its error, as a failed write of the Node store does.
    const saving = new Set();
    let saveError = null;
    function save(rec) {
        const w = runStore.put(rec);
        if (typeof w?.then !== 'function') return;
        const p = w.then(() => {}, (e) => { saveError ??= e; }).then(() => saving.delete(p));
        saving.add(p);
    }
    async function saved() { while (saving.size) await Promise.all(saving); if (saveError) throw saveError; }
    // The one queue every run goes through (queue.mjs): the runs a decision waits for first, then the rounds ahead.
    const queue = createRunQueue({
        run: (t) => runPool.run(t), drop: (test) => runPool.drop(test), jobs,
        onStart(t) {
            flightRuns++; flightKeys.set(t.variant, (flightKeys.get(t.variant) || 0) + 1);
            if (t.round) aheadLog.furthest = Math.max(aheadLog.furthest, t.round);
            report();
        },
        onEnd(t, res, { ahead }) {
            flightRuns--; if ((flightKeys.get(t.variant) || 0) <= 1) flightKeys.delete(t.variant); else flightKeys.set(t.variant, flightKeys.get(t.variant) - 1);
            if (res === null) return; // the run was ended (a stop request killed the pool, a stage button dropped the runs in flight, or its change left): not stored
            const rec = { key: res.variant, seed: res.seed, hours: t.h, tag: t.tag, wallSeconds: res.wallSeconds, checkpoints: res.checkpoints }, id = t.variant + '#' + t.seed;
            const made = stageRuns.land(id, stageNow(), t.h);
            if (made) rec.made = made;
            save(rec);
            put(rec);
            if (asked.has(id)) show(t.variant, t.seed); else madeAhead.add(id);
            wallLog.push({ tag: t.tag, h: t.h, wallSeconds: res.wallSeconds }); wallSum.h += t.h; wallSum.s += res.wallSeconds;
            batch.wall += res.wallSeconds; batch.done++;
            if (ahead) { aheadLog.done++; report(); } else { batch.hoursLeft -= t.h; sureDone(id); report({ runsDone: progress.runsDone + 1 }); }
            onLanded?.();
        },
    });

    // reqs: [{ops, seed, h, tag}], run in the order given (tasks of equal length keep it). `onRun`: called after each finished run (the first
    // look of round 1 listens: it only reads the cache and the sink, it never feeds a choice).
    // `skippable` (the race's own batches): a press of one of the window's two stage buttons (stopSignal.done, 'accept' or 'skip') ends the batch at
    // once: the queue starts no new run, and every run in flight is ended (dropRuns, set here while the batch runs: stopSignal.press calls it); an ended
    // run is not stored (its compute is lost). The call then returns BY_USER (not false, which ends the whole search) when runs were left or ended.
    // `owners` (the race's batches): variant key -> the candidate id the runs of that variant belong to, for progress.inFlight.ids.
    // `ahead` (the race's batches): the rounds run ahead while this one is waited for, { plan: { depths, tasks(n) }, keeps(task) } (queue.mjs setAhead).
    // `more`: the same round's second batch, whose runs add to the round's counts (runsDone, runsPlanned).
    async function ensure(reqs, { onRun, skippable = false, owners = null, ahead = null, more = false } = {}) {
        const tasks = [], need = new Map(); // id -> task, at the longest length asked for that run
        let early = 0; // runs of this batch made ahead: done already
        for (const r of reqs) {
            await breathe();
            const key = keyOf(r.ops), id = key + '#' + r.seed;
            if (cache.get(id)?.byHours[r.h]) { if (fromRecord.has(id)) stageRuns.take(id, stageNow(), r.h); continue; }
            const t = need.get(id);
            if (t) { t.h = Math.max(t.h, r.h); continue; }
            need.set(id, { key, ops: r.ops, seed: r.seed, tag: r.tag, h: r.h });
        }
        for (const r of reqs) if (madeAhead.delete(keyOf(r.ops) + '#' + r.seed)) early++;
        askFor(reqs);
        for (const [id, r] of need) if (!cache.get(id)?.byHours[r.h]) tasks.push(taskOf(r.key, r)); // (one in flight ahead may have landed while this list was made)
        tasks.sort((a, b) => b.h - a.h); // longest first, so the last wave is short
        batch = { hoursLeft: tasks.reduce((a, t) => a + t.h, 0), wall: 0, done: 0 };
        if (checkCtx) planSure(reqs); // a Change's check: every run of its work counts on its row (planned once, a cached one done at once)
        // The runs of this batch the record already held when the search was resumed (kept from before the stop), of all the batch asks for. Only a batch that
        // kept some sets it; it names the stage and round it belongs to, so the window shows it on that row while that round runs (progress.mjs).
        const ids = new Set(reqs.map((r) => keyOf(r.ops) + '#' + r.seed)), kept = [...ids].filter((id) => fromRecord.has(id) && !need.has(id)).length;
        if (kept > 0) progress.runsKept = { kept, total: ids.size, stage: progress.stage, round: progress.round ?? null };
        if (ahead) aheadLog.ended += queue.setAhead(ahead.plan, ahead.keeps);
        if (!stageCtx && !checkCtx) { // a part that is no race: its batches add up, and what it kept is of the same count
            const { runs } = stageRuns.of(progress.stage), had = stageRuns.keptOf(progress.stage);
            if (had > 0) progress.runsKept = { kept: had, total: runs + tasks.length, stage: progress.stage, round: null };
            else delete progress.runsKept;
            report({ runsDone: runs, runsPlanned: runs + tasks.length });
        } else report({ runsDone: (more ? progress.runsDone : 0) + early, runsPlanned: (more ? progress.runsPlanned : 0) + early + tasks.length });
        if (!tasks.length) return true;
        if (stopSignal.requested) { stoppedByTime = true; return false; }
        console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${nOf(tasks.length, 'run')}, ${tasks.reduce((a, t) => a + t.h, 0)} sim h`);
        const byUser = () => skippable && !!stopSignal.done, late = () => (Date.now() - t0) / 60000 >= maxMinutes;
        flightOwners = owners; onLanded = onRun;
        if (skippable) dropRuns = () => queue.clear();
        let got;
        try { got = await queue.until(tasks, () => byUser() || stopSignal.requested || late()); }
        finally { onLanded = null; if (skippable) dropRuns = null; }
        await saved();
        // A stop kills the runs in flight, and the time limit leaves runs not started: this batch is incomplete, the search ends (as it does for a stop asked during it).
        if (stopSignal.requested || (got.left && !byUser())) stoppedByTime = true;
        if (stoppedByTime) return false;
        return byUser() && (got.left || got.ended) ? BY_USER : true;
    }
    const BY_USER = Symbol('byUser'); // ensure(): a stage button ended the batch with runs left or ended (the stage ends, the search goes on)
    const val = (ops, seed, h) => metric(cache.get(keyOf(ops) + '#' + seed).byHours[h]);
    // The parts of a checkpoint (no new run, same cache); the readers and the buyer's net are in buyer.mjs.
    const cpOf = (ops, seed, h) => cache.get(keyOf(ops) + '#' + seed).byHours[h];
    // The change (variant minus base) and its error, by the same rule as the search's gain. `same`: the base's values on the
    // variant's own seeds, the gain's base (the error keeps `bs`, all the base's seeds).
    const diffStat = (vs, bs, same) => diffStatBy(vs, bs, errorRule, same);
    // The base's figure per user and its margin at the search's coverage, from the party's figure of each seed (null with one seed).
    const baseFigure = (xs) => { const n = xs.length, m = xs.reduce((a, x) => a + x, 0) / n; return { basePerUser: m / setups0.length, basePm: halfWidth(Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1) / n) / setups0.length, n - 1, coverage) }; };
    // The buyer's own payback in days: the price over (his share of the loot gain per user minus the change in his own supplies
    // spend); null unless that net and the price are above 0.
    const paybackOwnOf = (cost, sharedPerUser, supplies) => (goal === 'profit' ? paybackDays(cost, sharedPerUser - supplies) : null);
    // The payback limit the picks are held to: the profit goal only (the other goals have no buyer's gain: 0 there, no limit).
    // The Payback limit the search applies (days): the user's, or with none (0) the horizon, HORIZON_DAYS (5 years: "no limit" is a cap of 5 years,
    // past which market prices alone have moved too far for a payback to mean anything). result.options.maxPaybackDays keeps the user's own value.
    const askedLimit = ownGoal === 'profit' ? (maxPayback > 0 ? maxPayback : HORIZON_DAYS) : 0;
    let payLimit = askedLimit;
    function rankBy(g) { goal = g; payLimit = g === ownGoal ? askedLimit : 0; }
    // A dungeon only: how the setup `ops` does, from every run of it so far ({ share, wave }, null with none), and ranking by what fits it (a comparison has one measure for both sides).
    const doneSoFar = (ops) => { const key = keyOf(ops), cps = [...(seedIndex.get(key) ?? [])].map((s) => { const by = cache.get(key + '#' + s)?.byHours; return by && by[Math.max(...Object.keys(by).map(Number))]; }).filter(Boolean); return cps.length ? runsOf(cps) : null; };
    const rankFor = (ops) => { const r = dungeon ? doneSoFar(ops) : null; if (r) rankBy(measureOf(ownGoal, [{ rows: [r], keep: 1 }])); };
    const rankedBy = {}; // stage -> what ranked it (result.rankedBy, a dungeon only)
    const seedsFor = (k, off = 0) => Array.from({ length: k }, (_, i) => off + i + 1);
    // Seeds of k samples of a setup at h hours. Paired: the fixed list 1..k (approved 3.3). Unpaired (delta 4, his point
    // 23:14 BRT): any k runs of that setup that reach h, the lowest seeds first, and for the rest the next seeds that
    // setup never ran (a counter), so no run is duplicated. Search seeds stay below --confirm-seed-offset; the final
    // confirmation's "fresh" seeds are above it. Every run's seed is recorded in runs.jsonl.
    // `view` (the rounds ahead only): key -> Set of seeds taken as run at h, the ones the rounds before it will have asked for.
    function pick(ops, h, k, fresh = false, view = null) {
        const lo = fresh ? confirmOffset : 0;
        if (errorRule === 'paired') return seedsFor(k, lo);
        const key = keyOf(ops), hi = fresh ? sureOffset : confirmOffset, will = view?.get(key); // the pick checks' seeds (above sureOffset) are in neither block
        const ran = [...new Set([...(seedIndex.get(key) || []), ...(will || [])])].filter((x) => x > lo && x <= hi).sort((a, b) => a - b);
        const out = ran.filter((x) => will?.has(x) || cache.get(key + '#' + x).byHours[h]).slice(0, k);
        let next = Math.max(lo, ...ran) + 1;
        while (out.length < k) out.push(next++);
        return out;
    }
    const req = (ops, h, k, tag, fresh = false, view = null) => pick(ops, h, k, fresh, view).map((seed) => ({ ops, seed, h, tag }));
    // A variant's runs and, on exactly those seeds, the base's: the gain is the variant against the base on the same seeds ("Compare
    // on the same seeds"), so a base run the variant's seeds need that is not saved yet is run here. The base's own k x baseMult
    // seeds (the error) are requested separately.
    const reqPair = (baseOps, vOps, h, k, tag, fresh = false, view = null) => { const v = req(vOps, h, k, tag, fresh, view); return [...v, ...v.map((r) => ({ ops: baseOps, seed: r.seed, h, tag: 'base' }))]; };

    // ---- The pick check (each pick is confirmed before it joins the chain) ----
    // A pick is re-measured on fresh seeds (sureOffset + 1..) against the chain's state at that moment: the arm "chain so far" (baseOps)
    // and the arm "chain + this pick", the same seeds on both. The same seeds block serves every step, so one step's "chain + pick" arm
    // is the next step's "chain so far" arm and the run cache gives it for free.
    const sureSeeds = (k) => Array.from({ length: k }, (_, i) => sureOffset + i + 1);
    // The reading of k seeds per arm, by the search's own rules (the error rule, acceptBoth): the party's shared gain and the buyer's net.
    function freshRead(baseOps, c, k, h) {
        const vOps = [...baseOps, ...c.ops], seeds = sureSeeds(k), n = setups0.length;
        const vcp = seeds.map((s) => cpOf(vOps, s, h)), bcp = seeds.map((s) => cpOf(baseOps, s, h));
        let gain, se, df, net, netSe, netDf, accepted;
        if (goal === 'profit') {
            ({ gain, se, df } = diffStat(vcp.map(lootOf), bcp.map(lootOf)));
            ({ net, se: netSe, df: netDf } = buyerNet(vcp, bcp, c.player, n, errorRule, z));
            accepted = acceptBoth(gain, se, net, netSe, z, df, netDf);
        } else {
            ({ gain, se, df } = diffStat(vcp.map(metric), bcp.map(metric)));
            accepted = gain > 0 && gain >= errorsAt(z, df) * se;
        }
        // The smallest gain worth showing, in the deciding figure's unit (sure.mjs `floor`): the elimination bar's own function (barsFrom) at
        // minGainPct on this reading's base arm, summed over the buyers (a budget group's buyer is a list).
        const buyers = Array.isArray(c.player) ? c.player : [c.player ?? players[0]], bars = barsFrom(bcp, { players: buyers, n, goal, metric, fraction: minGainPct / 100 });
        const floor = goal === 'profit' ? buyers.reduce((a, p) => a + (bars.get(p) ?? 0), 0) : bars.get(buyers[0]) ?? 0;
        return { seeds: k, seedFrom: seeds[0], seedTo: seeds[k - 1], hours: h, gain, se, df, gainPerUser: gain / n, sePerUser: se / n, ...(goal === 'profit' ? { buyerNet: net, buyerNetSe: netSe, buyerNetDf: netDf } : {}), accepted, floor };
    }
    // Runs the check (sure.mjs: 16 seeds per arm, more while it is neither confirmed, a loss nor too small to matter, up to 64). Returns { passed, fresh, ending },
    // or null when the time limit or a stop ended the runs.
    // `who` ({ index, of }, foods and drinks only): which player's pick this is of how many are checked in the stage; the row of the stage shows "player N of M".
    // The runs of a check at k seeds per arm: the start's arm and the pick's arm, same seeds.
    const sureReqs = (baseOps, c, k, h) => sureSeeds(k).flatMap((seed) => [{ ops: baseOps, seed, h, tag: 'sure' }, { ops: [...baseOps, ...c.ops], seed, h, tag: 'sure' }]);
    // A run is planned once; a cached one is done at once. A planned run is done once (sureDone), whichever batch runs it.
    function planSure(reqs) {
        for (const r of reqs) {
            const id = keyOf(r.ops) + '#' + r.seed;
            if (sure.counted.has(id)) continue;
            sure.counted.add(id); sure.planned++;
            if (cache.get(id)?.byHours[r.h]) sureDone(id);
        }
    }
    function sureDone(id) { if (sure.counted.has(id) && !sure.doneIds.has(id)) { sure.doneIds.add(id); sure.done++; } }
    // The check of a Change, shown on its race stage's row (`at`, progress.checkingStage) with the change it checks (`what`) and, for foods and drinks, which
    // player's (`who`): the one path for a pick check and for every other run of that Change's work after its race ended (checkCtx, report()).
    function checkOn(label, at, what, who = null) {
        checkCtx = { stage: 'confirming picks', candidatesLeft: 0, checking: label, checkingWho: who, checkingStage: at, checkingWhat: what };
        report();
    }
    // One measurement of a check (confirmPick and measureSet, one code flow): the runs of k seeds per arm, `against` and `against` + c's ops, planned
    // and run, with the check shown on the progress row; false when a stop or the time limit ended them. Its log line: checkLine.
    async function measureArms(against, c, k, h, label, who = null, at = label, what = null) {
        checkOn(label, at, what, who);
        return !!await ensure(sureReqs(against, c, k, h));
    }
    const checkLine = (label, what, k, fresh, withBuyer) => console.log(`  ${label} check of ${what}: ${k} seeds per arm, gain ${pmText(fresh.gain, fresh, 'se')}${withBuyer && goal === 'profit' ? `, buyer ${pmText(fresh.buyerNet, fresh, 'buyerNetSe')}` : ''}, ${ENDING_LOG[verdict(fresh, k, { z, goal, max: checkMax })] ?? 'not decided yet'}`);
    const ENDING_LOG = { pass: 'passes', loss: 'a loss', small: `too small to matter (under ${minGainPct} % of the buyer's profit)`, unsure: 'too small to tell' };
    // A change a check left out, as the result and the progress record carry it: its ending (sure.mjs LEFT_OUT_ENDINGS, or 'slow') and the range it
    // is shown with (sure.mjs rangeOf: the buyer's gain per day on the profit goal, per user on another; floor = the smallest gain worth showing).
    const checkOf = (fresh, ending) => (fresh ? { ending, range: rangeOf(fresh, { z, goal, n: setups0.length }) } : { ending });
    // The change under check, as the window names it on its row (progress.checkingWhat): the candidate's player and desc, the result's own wording.
    const whatOf = (list) => { const ps = [...new Set(list.map((c) => c.player).filter(Boolean))]; return { player: ps.length === 1 ? ps[0] : null, desc: list.map((c) => c.desc).join(' + ') }; };
    // A row's winner that its check left out (the one path, a lone pick's or a set's): the progress record names the row's stage (checkFailed.stage), the
    // change and the check's two figures, so the row says which winner was left out while its search goes on (progress.mjs keeps every one per row).
    function leftOutByCheck(at, list, fresh, ending) {
        report({ checkFailed: { stage: at, ...whatOf(list), ...checkOf(fresh, ending), goal, seeds: fresh?.seeds ?? null, gainPerUser: fresh?.gainPerUser ?? null, sePerUser: fresh?.sePerUser ?? null, df: fresh?.df ?? null, ...(Number.isFinite(fresh?.buyerNet) ? { buyerNet: fresh.buyerNet, buyerNetSe: fresh.buyerNetSe, buyerNetDf: fresh.buyerNetDf } : {}) } });
    }
    // `at`: the race stage whose row the check is drawn on (progress.checkingStage): 'foods', 'drinks', 'screen' or 'greedy step n'.
    async function confirmPick(baseOps, c, fin, label, who, at = label) {
        const got = await checkPick(async (k) => {
            if (!await measureArms(baseOps, c, k, fin.h, label, who ?? null, at, whatOf([c]))) return null;
            const fresh = freshRead(baseOps, c, k, fin.h);
            checkLine(label, c.desc, k, fresh, true);
            return fresh;
        }, { z, goal, max: checkMax, cost: c.cost.cost, maxPayback: payLimit });
        if (got && !got.passed) leftOutByCheck(at, [c], got.fresh, got.ending);
        return got;
    }

    // The check of a change that stopped at the run limit (nearpick.mjs), the one path for a step's and for a player's foods or coffees: `got` is its pick check, which must also
    // still reach the smallest gain worth showing. One that passes is no longer about at the limit (`c`, the change of the race); one that does not stays listed as it was.
    function nearChecked(c, got, label) {
        got.passed &&= reachesLimit(got.fresh, { z, goal });
        console.log(`${label}: ${(got.cand ?? c).desc}, the best of the changes about at the limit, ${got.passed ? 'passes' : 'does not pass'} its check on fresh seeds`);
        if (!got.passed) return got;
        c.out = undefined;
        changeLog.set(c.id, { ...changeEntry(c, { goal, n: setups0.length, coverage, leaders: new Set([c]) }), ...(goal !== ownGoal ? { rankedBy: goal } : {}) });
        return got;
    }

    // The reading of a set accepted together (sure.mjs checkSet): base + every `variant` member's ops against base + every `against` member's ops, on
    // k confirm seeds per arm, the same runs and freshRead as a pick check (the store key is the applied setup, so members of different slots in any
    // order are one arm). Its accept rule is per buyer (each player who buys a member of variant not in against): freshRead's own acceptBoth for him,
    // and the payback limit on his own cost; its buyer's figure is the weakest buyer's (net over error), so sure.mjs verdict reads it unchanged.
    const setOps = (list) => list.flatMap((m) => m.ops);
    function measureSet(baseOps, fin, label, at = label) {
        return async (variant, against, k) => {
            const aOps = [...baseOps, ...setOps(against)], added = variant.filter((m) => !against.includes(m)), one = { ops: setOps(added), cost: { cost: 0 } };
            if (!await measureArms(aOps, one, k, fin.h, label, null, at, whatOf(variant))) return null;
            const buyers = [...new Set(added.map((m) => m.player))];
            const reads = buyers.map((p) => ({ p, cost: added.filter((m) => m.player === p).reduce((a, m) => a + Math.max(m.cost.cost, 0), 0), r: freshRead(aOps, { ...one, player: p }, k, fin.h) }));
            const weakest = reads.reduce((a, x) => (goal !== 'profit' || !a || x.r.buyerNet / (x.r.buyerNetSe || 1) < a.r.buyerNet / (a.r.buyerNetSe || 1) ? x : a), null);
            const fresh = { ...weakest.r, accepted: reads.every((x) => x.r.accepted && (goal !== 'profit' || !overPaybackLimit(x.cost, x.r.buyerNet, payLimit))), ...(goal === 'profit' ? { buyers: Object.fromEntries(reads.map((x) => [x.p, { buyerNet: x.r.buyerNet, buyerNetSe: x.r.buyerNetSe, buyerNetDf: x.r.buyerNetDf, cost: x.cost }])) } : {}) };
            checkLine(label, `${added.map((m) => m.desc).join(' + ')}${against.length ? ` over ${against.map((m) => m.desc).join(' + ')}` : ''}`, k, fresh, false);
            return fresh;
        };
    }

    // ---- Candidates ----
    const COMBAT_SLOTS = ['head', 'body', 'legs', 'feet', 'hands', 'main_hand', 'two_hand', 'off_hand', 'pouch', 'back', 'neck', 'earrings', 'ring', 'trinket', 'charm'];
    const slotItem = (setups, p, slot) => setups.find((s) => s.name === p).player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + slot);
    const meetsReq = (setup, item) => (item.equipmentDetail.levelRequirements || []).every((r) => (setup.player[r.skillHrid.split('/').pop() + 'Level'] ?? 0) >= r.level);
    // Market swaps no better on any combat stat (dominated.mjs): never offered, listed in result.json `dominated`.
    const dominated = [], dominatedKeys = new Set();
    // Enhancement steps on a worn item that is not best in slot (bestinslot.mjs): never offered, listed in result.json `notBestInSlot`.
    const notBest = [], notBestKeys = new Set();
    // Changes that do not fit the player's combat style or element (stylefit.mjs): never offered, listed in result.json
    // `otherStyle` (each with why: `bound`, and what the player wants: `wants`). Gear: market swaps, owned items and enhance
    // steps on a held piece (styleDrop); abilities: swaps, books and level steps on a held ability (abilityDrop here,
    // levers/houses.mjs through leaveOut).
    const otherStyle = [], otherStyleKeys = new Set();
    function leaveOut(entry) {
        if (!otherStyleKeys.has(entry.desc)) { otherStyleKeys.add(entry.desc); otherStyle.push(entry); }
    }
    function styleDrop(fit, item, rec) {
        const bound = misfit(item, fit);
        if (!bound) return false;
        leaveOut({ ...rec, bound, wants: fit });
        return true;
    }
    function abilityDrop(fit, ability, rec) {
        const bound = abilityMisfit(ability, fit);
        if (!bound) return false;
        leaveOut({ ...rec, bound, wants: fit });
        return true;
    }

    // Charms change only EXP, so the race of a profit goal leaves them out: their stage judges them by the levels they bring (charms.mjs; phase 1 measured exactly zero for every charm, docs
    // what-if/phase-1.md in the private repo); --charms keeps them. An EXP goal keeps them.
    const charmsOn = goal === 'exp' || arg('charms', false) === true;
    // Each candidate names the groups it changes (`<player>:<slot>`, `:food<i>`, `:drink<i>`, `:ability<i>`); after a
    // greedy step, candidates touching the accepted change's groups are rebuilt from the new setup.
    // An id names what the change ends at (`head=crimson_helmet+6`, `house:dojo=5`, `order=2:fireball/3:entangle`), never the way from the
    // setup of the moment ("one level up"): the search keeps ids over its steps (a refused change, the changes still in the race, the
    // lists of the report), and after a step the same way would name another change.
    // An empty slot offers the market items of the slot's own type at +0 (cost = the buy price, nothing sold), through the same swap
    // loop below (pricer.swap with no old item). The weapon slots are left alone while any of them holds a weapon (a two-hand weapon
    // empties the main and off hand; a main-hand weapon leaves the two-hand slot empty), and the two-hand slot is never filled here.
    function emptySlotOpen(setups, p, slot) {
        if (slot === 'two_hand') return false;
        if (slot === 'main_hand' || slot === 'off_hand') return !slotItem(setups, p, 'two_hand');
        return true;
    }
    // The purchases the chosen steps have made so far, one per changed equipment slot (prices.mjs bookPurchases): a change to a slot already changed is
    // priced as bought instead of the earlier item.
    let purchases = {};
    function candidatesFor(setups, p, slots) {
        const s = setups.find((x) => x.name === p), out = [], fit = playerFit(s, itemDetailMap);
        for (const slot of slots) {
            if (slot === 'charm' && !charmsOn) continue;
            const it = slotItem(setups, p, slot);
            if (!it && !(swapsOn && emptySlotOpen(setups, p, slot))) continue;
            const name = it ? it.itemHrid.split('/').pop() : 'empty';
            const worn = it ? { item: it.itemHrid, level: it.enhancementLevel } : null, priceOf = (item, level) => slotPrice(pricer, purchases[`${p}:${slot}`], worn, { item, level });
            const bar = it ? barOf(itemDetailMap[it.itemHrid], itemDetailMap) : null;
            for (const to of it ? upgradeLevels(pricer, it.itemHrid, it.enhancementLevel, maxUp, upAllListed) : []) {
                const d = to - it.enhancementLevel, id = `${p}:${slot}=${name}+${to}`, desc = `${p} ${slot} ${name} +${it.enhancementLevel} -> +${it.enhancementLevel + d}`;
                if (styleDrop(fit, itemDetailMap[it.itemHrid], { id, player: p, kind: 'equip', slot, desc, from: { item: it.itemHrid, level: it.enhancementLevel }, to: { item: it.itemHrid, level: it.enhancementLevel + d } })) continue;
                if (bar) {
                    if (!notBestKeys.has(desc)) { notBestKeys.add(desc); notBest.push({ id, player: p, kind: 'equip', slot, desc, from: { item: it.itemHrid, level: it.enhancementLevel }, to: { item: it.itemHrid, level: to }, reason: bar }); }
                    continue;
                }
                const c = priceOf(it.itemHrid, to);
                out.push({ id, kind: 'equip', groups: [`${p}:${slot}`], player: p, slot, monotone: true, desc, ops: [{ op: 'enhance', player: p, slot, delta: d }], cost: c });
            }
            if (!swapsOn) continue;
            const type = it ? itemDetailMap[it.itemHrid]?.equipmentDetail?.type : '/equipment_types/' + slot;
            const was = it ? `${name} +${it.enhancementLevel}` : 'empty';
            for (const item of Object.values(itemDetailMap)) {
                if (item.hrid === it?.itemHrid || item.equipmentDetail?.type !== type || !meetsReq(s, item)) continue;
                const swaps = [];
                for (const L of swapLevelsOf(pricer, item.hrid, it ? it.enhancementLevel : null, swapLevels, swapAllListed)) {
                    const alone = pricer.swap(it?.itemHrid ?? null, it?.enhancementLevel ?? 0, item.hrid, L); // against the item the slot shows, also one picked earlier: which swaps are offered does not depend on the slot's purchases
                    if (!alone.known) continue; // no seller at this level: not a market swap
                    const owned = purchases[`${p}:${slot}`]?.from;
                    if (owned?.item === item.hrid && L < owned.level) continue; // the item the player owns, sold down a level: never offered (a cheaper swap to another item is, as a free change)
                    const c = priceOf(item.hrid, L);
                    const id = `${p}:${slot}=${item.hrid.split('/').pop()}+${L}`, desc = `${p} ${slot} ${was} -> ${item.hrid.split('/').pop()} +${L}`;
                    if (styleDrop(fit, item, { id, player: p, kind: 'equip', slot, desc, from: it ? { item: it.itemHrid, level: it.enhancementLevel } : null, to: { item: item.hrid, level: L } })) continue;
                    if (it && isDominatedSwap(itemDetailMap[it.itemHrid], it.enhancementLevel, item, L)) {
                        if (!dominatedKeys.has(desc)) { dominatedKeys.add(desc); dominated.push({ id, player: p, kind: 'equip', slot, desc, from: { item: it.itemHrid, level: it.enhancementLevel }, to: { item: item.hrid, level: L } }); }
                        continue;
                    }
                    swaps.push({ id, kind: 'equip', groups: [`${p}:${slot}`], player: p, slot, monotone: false, desc, ops: [{ op: 'equip', player: p, slot, item: item.hrid, level: L }], cost: c });
                }
                out.push(...highestFree(swaps));
            }
        }
        return out;
    }

    // ---- Phase 2 levers (design 1.1-1.3, 3.6 item 2): loadout tweaks, no gold cost ----
    const short = (h) => h.split('/').pop();
    const FREE = (path, note = '') => ({ cost: 0, known: true, path, note });
    const exportFor = (p) => (exportMap ? (exportMap[p] && typeof exportMap[p] === 'object' ? exportMap[p] : null) : exportData && exportData.name === p ? exportData : null);
    // The players a lever skipped for want of their export: lever -> Set(player). The levers that need it: owned, abilities
    // (swaps) and books. Ability levels have a labelled upper-bound cost without it and never skip.
    const skippedNoExport = new Map();
    const skipNoExport = (lever, p) => { if (!skippedNoExport.has(lever)) skippedNoExport.set(lever, new Set()); skippedNoExport.get(lever).add(p); };
    const skippedGroup = () => [...skippedNoExport].map(([lever, ps]) => ({ lever, players: [...ps] }));
    const hasAsk = (h) => market[h]?.['0']?.a > 0; // a consumable with no ask has no expense price (engine.mjs metrics uses 500)
    const combatUse = (it) => it.consumableDetail?.usableInActionTypeMap?.['/action_types/combat'];
    const FOODS = Object.values(itemDetailMap).filter((it) => it.categoryHrid === '/item_categories/food' && combatUse(it) && hasAsk(it.hrid)).map((it) => it.hrid);
    const DRINKS = Object.values(itemDetailMap).filter((it) => it.categoryHrid === '/item_categories/drink' && combatUse(it) && hasAsk(it.hrid)).map((it) => it.hrid);
    // Open food and drink slots, as setupDto.mjs gates them (the pouch): fill every slot and count what the DTO keeps.
    async function consumableSlots(setups, p) {
        const t = structuredClone(setups), i = t.findIndex((x) => x.name === p);
        t[i].food = { '/action_types/combat': FOODS.slice(0, 3).map((h) => ({ itemHrid: h })) };
        t[i].drinks = { '/action_types/combat': DRINKS.slice(0, 3).map((h) => ({ itemHrid: h })) };
        const d = (await buildDtos(t))[i];
        return { food: d.food.filter(Boolean).length, drink: d.drinks.filter(Boolean).length };
    }
    // Foods and drinks are decided before the rest of the search (Stage F, Stage D in main()), each as whole fillings of every open
    // slot of a player: foods from the party's measured need (foodfill.mjs), drinks from the pruned drink pool (drinkfill.mjs). The
    // rest of the search has no food or drink candidates. `setups` are the setups the filling is built on (the baseline so far).
    const typeOf = (h) => consumableType(itemDetailMap[h]);
    const slotList = async (setups, p, kind) => {
        const s = setups.find((x) => x.name === p), n = (await consumableSlots(setups, p))[kind === 'food' ? 'food' : 'drink'];
        return { s, list: Array.from({ length: n }, (_, i) => s[kind === 'food' ? 'food' : 'drinks']['/action_types/combat']?.[i]?.itemHrid || null) };
    };
    async function foodStageCands(setups, p) {
        const { s, list } = await slotList(setups, p, 'food');
        return foodCands(s, p, list);
    }
    const drinkStats = {}; // player -> pruning counts of Stage D (result.drinkPruning)
    async function drinkStageCands(setups, p) {
        const { s, list } = await slotList(setups, p, 'drink');
        const { cands, stats } = drinkFillCands(p, { items: itemDetailMap, market, baseline: list, setup: s, goal: ownGoal });
        const r = stats.byRule;
        console.log(`${p} drinks: ${stats.style} style, ${stats.table} drinks with an ask; dropped by main stat ${r.a}, basic attack ${r.b}, profit/exp ${r.c}, dominance ${r.d}; ${stats.kept.length} kept of ${stats.types} types; ${stats.fillings} fillings`);
        drinkStats[p] = { style: stats.style, table: stats.table, dropped: stats.byRule, kept: stats.kept.length, types: stats.types, fillings: stats.fillings };
        return cands;
    }
    function foodCands(s, p, baseline) {
        const need = needStore?.mean[p];
        if (!need) return [];
        const { cands, stats: st } = foodFillCands(p, { items: itemDetailMap, market, baseline, triggerMap: s.triggerMap, need });
        const f = (x) => Math.round(x);
        console.log(st.qualify ? `${p} food: need ${f(need.hp)} HP and ${f(need.mp)} MP per hour; ${st.dominated} of ${st.foods} foods dominated; ${st.qualify} fillings qualify; ${st.left} left after the cheapest 3 per type (current foods kept, the current filling left out)`
            : `${p} food: need ${f(need.hp)} HP and ${f(need.mp)} MP per hour; no filling qualifies, no food-fill candidates`);
        return cands;
    }
    // The need: HP and MP per hour the base party gets from its foods (engine.mjs measureNeed), kept in <out>/need.json for
    // this base and these seeds, like probe.json.
    const NEED_SEEDS = seedsFor(3), NEED_HOURS = 20;
    async function needBase() {
        const key = keyOf([]), n0 = await runStore.readAux('need.json');
        if (n0) { const n = n0; if (n.key === key && n.hours === NEED_HOURS && JSON.stringify(n.seeds) === JSON.stringify(NEED_SEEDS)) return n; }
        const t1 = Date.now(), m = await measureNeed({ ...options, setups: setups0, seeds: NEED_SEEDS, hours: NEED_HOURS, breathe });
        console.log(`need: ${NEED_SEEDS.length} seeds x ${NEED_HOURS} h, ${((Date.now() - t1) / 1000).toFixed(0)} s`);
        const n = { key, ...m };
        await runStore.writeAux('need.json', n);
        return n;
    }
    // Swaps to an item in the exporter's inventory: no gold cost; selling it instead is its only price (after tax).
    // The hands are one place: a two-hand weapon empties the main and the off hand, a main-hand weapon empties the two-hand slot (its row
    // changes all three groups, so the off hand is offered its items once the step is taken), and an off-hand item waits while a two-hand
    // weapon is worn (emptySlotOpen, the market swaps' rule): alone it would leave the player with no weapon.
    function ownedCands(setups, p, slots) {
        const ex = exportFor(p);
        if (!ex) return [];
        const s = setups.find((x) => x.name === p), out = [], seen = new Set(), fit = playerFit(s, itemDetailMap);
        for (const inv of ex.inventory || []) {
            const item = itemDetailMap[inv.itemHrid], type = item?.equipmentDetail?.type?.split('/').pop();
            if (!type || !meetsReq(s, item)) continue;
            const L = inv.enhancementLevel || 0, key = inv.itemHrid + '+' + L;
            if (seen.has(key)) continue;
            seen.add(key);
            const twoHand = type === 'two_hand', wornTwo = slotItem(setups, p, 'two_hand'), overTwo = type === 'main_hand' && !!wornTwo;
            if (type === 'off_hand' && !emptySlotOpen(setups, p, type)) continue;
            const slot = twoHand ? 'main_hand' : type; // a two-hand weapon replaces the main hand and empties the off hand
            if (!slots.includes(slot) || (slot === 'charm' && !charmsOn)) continue;
            const it = slotItem(setups, p, slot) || (twoHand || overTwo ? wornTwo : null);
            if (it && it.itemHrid === inv.itemHrid && it.enhancementLevel === L) continue;
            const desc = `${p} ${slot} ${it ? short(it.itemHrid) + ' +' + it.enhancementLevel : 'empty'} -> owned ${short(inv.itemHrid)} +${L}`;
            if (styleDrop(fit, item, { id: `${p}:${slot}=own:${short(inv.itemHrid)}+${L}`, player: p, kind: 'owned', slot, desc, from: it ? { item: it.itemHrid, level: it.enhancementLevel } : null, to: { item: inv.itemHrid, level: L } })) continue;
            const sale = pricer.sell(inv.itemHrid, L);
            const note = sale.noBuyer ? 'owned; no buyer' : `owned; selling it instead: ${fmt(sale.value)} ${TAX_LABEL}`;
            const ops = twoHand ? [{ op: 'unequip', player: p, slot: 'main_hand' }, { op: 'unequip', player: p, slot: 'off_hand' }, { op: 'equip', player: p, slot: 'two_hand', item: inv.itemHrid, level: L }]
                : [...(overTwo ? [{ op: 'unequip', player: p, slot: 'two_hand' }] : []), { op: 'equip', player: p, slot, item: inv.itemHrid, level: L }];
            const groups = twoHand || overTwo ? [`${p}:main_hand`, `${p}:off_hand`, `${p}:two_hand`] : [`${p}:${slot}`];
            out.push({ id: `${p}:${slot}=own:${short(inv.itemHrid)}+${L}`, kind: 'owned', groups, player: p, slot, monotone: false, desc, ops, cost: { ...FREE('owned', note), ...ownedInstead(purchases, groups) } });
        }
        return out;
    }
    // Swaps to a learned ability at its learned level (slot 0 takes special abilities only, src/main.js:807-812), and
    // every order of the other slots.
    function abilityCands(setups, p, withSwaps, withOrder) {
        const s = setups.find((x) => x.name === p), out = [], ex = exportFor(p), fit = playerFit(s, itemDetailMap);
        const ab = s.abilities || [], open = (i) => (s.player.intelligenceLevel ?? 0) >= abilitySlotsLevelRequirementList[i + 1];
        const name = (a) => (a?.abilityHrid ? short(a.abilityHrid) + ' ' + a.level : 'empty');
        if (withSwaps && ex) {
            const held = new Set(ab.map((a) => a?.abilityHrid).filter(Boolean));
            // Nothing to buy; the books the search bought for the ability this one takes out are not bought after all (levers/houses.mjs booksChange).
            const owned = ownedAbilities(setups0.find((x) => x.name === p), ex.learnedAbilities), bookPrice = (h) => pricer.buy(h, 0).cost;
            const swapCost = (after) => { const c = booksChange(ab, after, owned, bookPrice); return { ...FREE('learned'), ...(c.insteadOf ? { cost: c.cost, spend: c.spend, insteadOf: c.insteadOf } : {}) }; };
            for (let i = 0; i < 5; i++) {
                if (!open(i)) continue;
                for (const l of ex.learnedAbilities || []) {
                    if (held.has(l.abilityHrid) || !abilityDetailMap[l.abilityHrid] || !!abilityDetailMap[l.abilityHrid].isSpecialAbility !== (i === 0)) continue;
                    const id = `${p}:ability${i}=${short(l.abilityHrid)}`, desc = `${p} ability ${i + 1} ${name(ab[i])} -> ${short(l.abilityHrid)} ${l.level}`;
                    if (abilityDrop(fit, l.abilityHrid, { id, player: p, kind: 'ability', slot: `ability${i}`, desc, from: ab[i]?.abilityHrid ? { ability: ab[i].abilityHrid, level: ab[i].level } : null, to: { ability: l.abilityHrid, level: l.level } })) continue;
                    out.push({ id, kind: 'ability', groups: [`${p}:ability${i}`], player: p, monotone: false, desc, ops: [{ op: 'ability', player: p, index: i, ability: l.abilityHrid, level: l.level }], cost: swapCost(ab.map((a, j) => (j === i ? { abilityHrid: l.abilityHrid, level: l.level } : a))) });
                }
            }
        }
        if (withOrder) {
            const slots = [1, 2, 3, 4].filter((i) => open(i) && ab[i]?.abilityHrid);
            const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, k) => perms([...a.slice(0, k), ...a.slice(k + 1)]).map((r) => [x, ...r])));
            for (const pm of perms(slots)) {
                const order = [0, 1, 2, 3, 4];
                slots.forEach((slot, k) => { order[slot] = pm[k]; });
                const moved = order.map((j, i) => (j !== i ? i : -1)).filter((i) => i >= 0);
                if (!moved.length) continue;
                out.push({ id: `${p}:order=${moved.map((i) => `${i + 1}:${short(ab[order[i]].abilityHrid)}`).join('/')}`, kind: 'order', groups: moved.map((i) => `${p}:ability${i}`), player: p, monotone: false, desc: `${p} ability order ${order.slice(1).map((j) => name(ab[j]).split(' ')[0]).join(', ')}`, ops: [{ op: 'abilityOrder', player: p, order }], cost: FREE('loadout tweak') });
            }
        }
        return out;
    }
    const raceLevers = new Set([...levers].filter((l) => !BOOK_LEVERS.includes(l)));
    function allCandidates(setups, p) {
        // An export may carry only the items or only the learned abilities: each lever skips a player whose export lacks the list it reads.
        for (const [l, list] of [['owned', 'inventory'], ['abilities', 'learnedAbilities'], ['books', 'learnedAbilities']]) if (levers.has(l) && !Array.isArray(exportFor(p)?.[list])) skipNoExport(l, p);
        return [
            ...(levers.has('equip') ? candidatesFor(setups, p, openSlots) : []),
            ...(levers.has('owned') ? ownedCands(setups, p, openSlots) : []),
            ...abilityCands(setups, p, levers.has('abilities'), levers.has('order')),
            ...upgradeCands(setups.find((x) => x.name === p), p, raceLevers, { arg, pricer, ex: exportFor(p), base: setups0.find((x) => x.name === p), onDrop: leaveOut }), // ability books and switches: the books stage alone judges them (search())
            ...(levers.has('triggers') ? triggerCands(setups.find((x) => x.name === p), p, probeStore, { ...trigOpts, user: userTrig[p] }) : []),
            ...(levers.has('skills') ? skillCands(setups, p, skillOpts) : []),
            ...(levers.has('shrines') ? shrineCands(setups.find((x) => x.name === p), p, { pricer, ...shrineOpts }) : []),
        ];
    }

    // Every player's candidates, in party order (`of`: one player's).
    async function candsOfAll(of) {
        const out = [];
        for (const p of players) { out.push(...await of(p)); await breathe(); }
        return out;
    }

    // The trigger counter (design 3.5 item 2): runs of the baseline (the original base with the chosen foods and drinks, so the
    // counter and the food-trigger candidates see the new foods) with the probe, cut to percentiles, kept in <out>/probe.json
    // for this baseline. Each probe run must equal the plain run of the same seed (the probe only observes): it is checked
    // against the cached plain run when there is one (tools/test/whatif-triggers.mjs checks it on a generic party).
    async function probeBase(baseOps) {
        const key = keyOf(baseOps), setupsB = applyOps(setups0, baseOps), p0 = await runStore.readAux('probe.json');
        if (p0) { const p = p0; if (p.key === key && p.k === probeK && p.h === probeH) return p.store; }
        const stores = [];
        for (const seed of seedsFor(probeK)) {
            const t1 = Date.now();
            const res = await probeRun({ ...options, setups: setupsB, seed, checkpoints: [probeH], breathe, players });
            const cached = cache.get(key + '#' + seed)?.byHours[probeH];
            if (cached && JSON.stringify(cached) !== JSON.stringify(valued(res.checkpoints[0]))) throw new Error(`probe changed the run of seed ${seed}: the counter must only observe`);
            console.log(`probe seed ${seed} ${probeH} h: ${((Date.now() - t1) / 1000).toFixed(0)} s, ${cached ? 'equal to the cached plain run' : 'no cached plain run to compare'}`);
            stores.push(res.probe);
        }
        const store = mergeProbes(stores);
        await runStore.writeAux('probe.json', { key, k: probeK, h: probeH, store });
        return store;
    }
    const openSlots = onlySlots || COMBAT_SLOTS;

    // ---- Estimates ----
    const estimate = (baseOps, c, st, baseSeeds) => estimateOn(baseOps, c, st.h, pick([...baseOps, ...c.ops], st.h, st.k), pick(baseOps, st.h, baseSeeds));
    // The estimate on the runs named (all in the cache): `vSeeds` the variant's, each with the base's run on it, `bSeeds` the base's. The race takes its round's (estimate, above), the
    // first look those that have finished so far. One variant run gives the gain with no error (se and df are NaN).
    function estimateOn(baseOps, c, h, vSeeds, bSeeds) {
        const st = { k: vSeeds.length, h }, vOps = [...baseOps, ...c.ops];
        const vs = vSeeds.map((i) => val(vOps, i, st.h));
        const bs = bSeeds.map((i) => val(baseOps, i, st.h));
        // The gain's base: the base on exactly the variant's seeds (its error keeps all of `bs`).
        const bsSame = vSeeds.map((i) => val(baseOps, i, st.h));
        const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        let gain, se, df;
        ({ gain, se, df } = diffStat(vs, bs, bsSame)); // the search's one rule (buyer.mjs diffStat): its error and degrees of freedom feed the race's cuts
        const vcp = vSeeds.map((i) => cpOf(vOps, i, st.h)), bcp = bSeeds.map((i) => cpOf(baseOps, i, st.h)), bcpSame = vSeeds.map((i) => cpOf(baseOps, i, st.h));
        const shared = diffStat(vcp.map(lootOf), bcp.map(lootOf), bcpSame.map(lootOf)), own = diffStat(vcp.map((cp) => suppliesOf(cp, c.player)), bcp.map((cp) => suppliesOf(cp, c.player)), bcpSame.map((cp) => suppliesOf(cp, c.player)));
        // The party figure on the profit goal is the shared loot gain only, with no one's food or drink in it (Owner: "Gain is per
        // party, cost is per person"). Another goal keeps its own metric and the party test.
        if (goal === 'profit') ({ gain, se, df } = shared);
        const cost = c.cost.cost;
        const g = c.monotone ? Math.max(gain, 0) : gain; // a monotone lever can only help (3.2 item 1): rank by its size
        const payback = goal === 'profit' && gain > 0 && cost > 0 ? cost / gain : null;
        const acceptedParty = gain > 0 && gain >= errorsAt(z, df) * se; // a zero gain (an EXP-only charm on a profit goal) is never accepted
        // The buyer's net (profit goal): per run q = the party's loot per user minus the buyer's own supplies; the net and its
        // error are the search's own rule on that one series (never the loot error plus the supplies error: they are correlated).
        // Accepted by acceptBoth: one of the party's shared gain and the buyer's net is at least z errors above 0 and the other is not
        // below -(z/2) errors. Another goal keeps the party test and the party score as they were.
        let net, netSe, netSeSame, netDf, accepted = acceptedParty, score;
        if (goal === 'profit') {
            ({ net, se: netSe, seSame: netSeSame, df: netDf } = buyerNet(vcp, bcp, c.buyers ?? c.player, setups0.length, errorRule, z, bcpSame)); // a budget group: its buyers' summed net
            accepted = acceptBoth(gain, se, net, netSe, z, df, netDf);
            score = scoreOf(net, cost, c.monotone); // 1 / the buyer's payback
        } else score = cost <= 0 ? (g > 0 ? Infinity : g) : g / cost;
        const judged = judgeFood(c, vcp, bcp, bcpSame);
        return { judged, stage: `${st.k}x${st.h}`, seeds: vSeeds, baseSeeds: bSeeds, gain, se, df, shared, own, ...(goal === 'profit' ? { net, netSe, netSeSame, netDf } : {}), base: mean(bs), score, payback, accepted: accepted && !judged };
    }
    // A mark on a food filling: 'deaths' when, on the same series and error rule as the gain, the party's deaths per hour are higher than the base's by
    // more than z x the error, 'kills' when its encounters per hour are lower by that much, else null (and for every other kind of candidate). It refuses
    // nothing: deaths cost what they take from the party's profit or experience per hour, which the gain already measures, so a marked filling stays in the
    // race and can win it. The mark only puts it after the accepted ones where the race sorts them (`accepted` false, rankAcceptedFirst).
    function judgeFood(c, vcp, bcp, bcpSame) {
        if (c.kind !== 'food-fill') return null;
        const d = diffStat(vcp.map((cp) => cp.party.deathsPerHour), bcp.map((cp) => cp.party.deathsPerHour), bcpSame.map((cp) => cp.party.deathsPerHour)), k = diffStat(vcp.map((cp) => cp.encountersPerHour), bcp.map((cp) => cp.encountersPerHour), bcpSame.map((cp) => cp.encountersPerHour));
        return d.gain > errorsAt(z, d.df) * d.se ? 'deaths' : -k.gain > errorsAt(z, k.df) * k.se ? 'kills' : null;
    }
    // Order: the buyer's score (1 / his payback), a tie by the larger buyer net, then the larger party gain.
    const rank = (a, b) => rankEst(a.est, b.est);
    const rankFirst = (a, b) => rankAcceptedFirst(a.est, b.est);
    const logCandidates = (n, list) => { for (const c of list) console.log(`  step ${n} candidate: ${c.desc}, gain ${pmText(c.est.gain, c.est, 'se')}, buyer ${pmText(c.est.net, c.est, 'netSe')}, ${c.est.accepted ? 'accepted' : c.est.judged ? 'marked (' + c.est.judged + ')' : 'not accepted'}`); };

    // ---- Rounds (anytime-search-design.md) ----
    // One race of a set of candidates against `base` (ops of the baseline so far). Round 1 gives every candidate `firstK` seeds of
    // `unitH` hours (today's screen); each later round gives every candidate that is not paused `roundSeeds` more, plus the base's
    // `baseMult` times as many. After the new seeds: every candidate's figure is estimate() at its own seed count (no second formula),
    // the contention test runs on every candidate (rounds.mjs: two pools, K leaders each, pause below the leaders' lowest lower bound at
    // `pauseMult` errors, a paused one resumes by itself), and the current leaders whose pick check has no verdict yet (needsReading) get `readStep` more READING seeds (sureSeeds: from
    // sureOffset + 1, the pick check's block, never used to choose): the figure shown as a result and its t range come only from those.
    // A round record goes out through outSink.round. The race ends with a lock (the leader's reading seeds pass the pick check's accept
    // rule, and with lockRule 'both' it is its pool's last candidate standing: eliminate() in rounds.mjs), with no change left standing (no upper
    // bound above 0), or at --max-rounds; a stop or the time limit returns null. `byPlayer`: Stage F / D, one race per player inside
    // the same rounds, each player ends when his own leader locks. `several` ({ keep, maxRuns, unitOf, pickOf }, rounds.mjs severalEnd): the loadout stage's race, which
    // picks no winner: no lock, no leaders' check (no reading seeds), no bar, and it ends with its best few, `best` in the answer. Returns { locked, leaders }: locked is a Map player -> candidate
    // (byPlayer) or the candidate / null. A leader that fails the pick check on its reading seeds leaves the race (onRefute).
    let roundNo = 0, raceNo = 0, liveCands = null, lastRound = null, lastBase = [];
    const stageRounds = new Map(); // a race stage -> the rounds its finished races had
    const changeLog = new Map(); // change id -> its latest saved entry (rounds.mjs changeEntry): result.changes, the latest only, never a history
    const endedByUser = {}; // stage -> the rounds the stage finished when the user ended it (result.endedByUser)
    const endedByCap = {}; // stage -> { rounds, left }: the stage ended on --max-rounds with `left` candidates still in the running (no lock, not ended by the user): result.endedByCap
    const endedBySkip = {}; // stage -> true when the end was a Skip (during round endedByUser + 1, its finished runs kept), absent for an Accept (result.endedBySkip)
    // The reading seeds this search has asked for, per base, variant and hours (set by the race's reading phase). A run already in the store from an earlier
    // call (a resume) counts only once the search has asked for it again, round by round, so a resumed race reads, peeks and refutes in the same round
    // as the uninterrupted one (a verdict read from every stored reading seed at round 1 moved refutations, and with them the cuts, earlier).
    const readTaken = new Map(), readKey = (base, c, h) => keyOf(base) + '|' + keyOf([...base, ...c.ops]) + '|' + h;
    // The reading seeds a candidate has (consecutive from sureOffset + 1, both arms cached), up to those this search has asked for (readTaken).
    const readCountAsked = (base, c, h) => readTaken.get(readKey(base, c, h)) ?? 0;
    function readCount(base, c, h) {
        const vOps = [...base, ...c.ops], bk = keyOf(base), vk = keyOf(vOps), max = readCountAsked(base, c, h);
        let k = 0;
        while (k < max && cache.get(bk + '#' + (sureOffset + k + 1))?.byHours[h] && cache.get(vk + '#' + (sureOffset + k + 1))?.byHours[h]) k++;
        return k;
    }
    // The figure and range of a leader from its k reading seeds: the search's own error rule (freshRead) and an ordinary t range at `coverage`.
    function readingOf(base, c, k, h) {
        const f = freshRead(base, c, k, h), n = setups0.length;
        const m1 = k < 2 ? null : halfWidth(f.sePerUser, f.df, coverage);
        // One reading seed gives the figure and no range (a range needs two seeds): low and high are null then.
        const out = { k, figure: f.gainPerUser, low: m1 === null ? null : f.gainPerUser - m1, high: m1 === null ? null : f.gainPerUser + m1, accepted: f.accepted, gain: f.gain, se: f.se, df: f.df, sePerUser: f.sePerUser };
        if (goal === 'profit') {
            const m2 = k < 2 ? null : halfWidth(f.buyerNetSe, f.buyerNetDf, coverage);
            Object.assign(out, { net: f.buyerNet, netSe: f.buyerNetSe, netDf: f.buyerNetDf, netLow: m2 === null ? null : f.buyerNet - m2, netHigh: m2 === null ? null : f.buyerNet + m2, payback: f.buyerNet > 0 && c.cost.cost > 0 ? paybackDays(c.cost.cost, f.buyerNet) : null });
        }
        return out;
    }
    // today's pick check (sure.mjs verdict) on the reading seeds already in the cache, block by block: 'wait' (the seeds are not all
    // there), 'pass', or 'fail' (left out: `ending` says which of sure.mjs LEFT_OUT_ENDINGS, or 'slow': it would have passed but pays back
    // past the limit, so refusePick lists it in result.overPayback). Runs nothing, so the same rule is applied again by confirmPick later from the same cache.
    function peekCheck(base, c, h) {
        for (let k = SURE_BLOCK; k <= checkMax; k += SURE_BLOCK) {
            if (readCount(base, c, h) < k) return { verdict: 'wait' };
            const fresh = freshRead(base, c, k, h), v = verdict(fresh, k, { z, goal, max: checkMax });
            if (v === 'more') continue;
            const slow = v === 'pass' && overPaybackLimit(c.cost.cost, fresh.buyerNet, payLimit);
            return { verdict: v === 'pass' && !slow ? 'pass' : 'fail', ending: slow ? 'slow' : v, fresh };
        }
        return { verdict: 'wait' };
    }
    // Whether a leader still needs reading runs this round: the one place that decides which leaders the reading phase runs (a later rule adds its case here).
    // A leader needs them only while its pick check has no verdict ('wait'). A verdict, once given, is read from the same seeds every later round of the race
    // (peekCheck reads its blocks from the first reading seed up, on a base that does not change), so a run past it changes no decision: not the lock, not the
    // refutation, not accept together (its `clear` is this same verdict, read every round for every standing change). The check is never bounded higher than
    // checkMax, where the verdict always falls. What still reads every reading seed: the figure and range shown (readingOf), which stop narrowing at the verdict.
    const needsReading = (base, c, h) => peekCheck(base, c, h).verdict === 'wait';
    // ---- The rows of a round record (the real round's and the first look's: one shape, one order) ----
    // What a foods or drinks candidate changes, slot by slot: the new item of each slot it changes (the panel leaves the other slots blank), with the
    // readable text of its trigger when the candidate sets one (an unchanged trigger is the default and is not said). Others have none: the panel
    // shows their desc. Worked out once per candidate and base.
    // The trigger text the player has in a food slot: that of the item in the slot (its own or the default); the item's own when the slot is empty.
    const slotTrigger = (setup, i, item) => triggerText(effectiveTriggers(setup, setup?.food?.['/action_types/combat']?.[i]?.itemHrid || item));
    function changeOf(base, c) {
        const bk = keyOf(base);
        if (c.changeBase === bk) return c.change;
        const ops = c.ops.filter((o) => o.op === 'food' || o.op === 'drink'), trig = c.ops.filter((o) => o.op === 'trigger');
        c.changeBase = bk;
        if (!ops.length) return (c.change = null);
        const kind = ops[0].op === 'food' ? 'foods' : 'drinks', setup = applyOps(setups0, [...base, ...c.ops]).find((s) => s.name === c.player), now = applyOps(setups0, base).find((s) => s.name === c.player);
        // A slot shows its trigger only when the candidate changes it from the player's current one in that slot (the setup the stage measures on top of).
        // `current`: the item the player has in each slot now (null for an empty one): the panel greys it in a slot the candidate leaves alone.
        const cur = (now?.[kind === 'foods' ? 'food' : 'drinks']?.['/action_types/combat'] || []).map((x) => x?.itemHrid || null);
        return (c.change = { kind, current: cur, slots: ops.map((o) => { const t = kind === 'foods' && trig.some((x) => x.hrid === o.item) ? triggerText(effectiveTriggers(setup, o.item)) : null; return { index: o.index, item: o.item, trigger: t !== null && t !== slotTrigger(now, o.index, o.item) ? t : null }; }) });
    }
    // The race's own figure of a change, from its estimate (its search runs): the reading's shape (readingOf), so one row code draws both. The range is Student's t at the
    // estimate's own degrees of freedom, as changeEntry's margin (rounds.mjs); one run has no range (low and high are null, as readingOf's). `e`: the race's estimate, or the first look's.
    function raceFigure(c, e = c.est) {
        const n = setups0.length, one = e.seeds.length < 2, range = (v, se, df) => { const m = one ? null : halfWidth(se, Number.isFinite(df) ? df : e.seeds.length - 1, coverage); return m === null ? [null, null] : [v - m, v + m]; };
        const [low, high] = range(e.gain / n, e.se / n, e.df), out = { k: e.seeds.length, figure: e.gain / n, low, high };
        if (goal === 'profit') { const [netLow, netHigh] = range(e.net, e.netSe, e.netDf); Object.assign(out, { net: e.net, netLow, netHigh, payback: e.net > 0 && c.cost.cost > 0 ? paybackDays(c.cost.cost, e.net) : null }); }
        return out;
    }
    const screenOf = (e) => (goal === 'profit' ? e.net : e.gain) / setups0.length; // a row's `screen`: the gain the race ranks by, per user
    // A range that reaches 0 (the buyer's gain's on the profit goal, the figure's otherwise) is not a result yet: status 'zero', never 'confirmed'.
    const zeroed = (r) => { const lo = goal === 'profit' ? r.netLow : r.low, hi = goal === 'profit' ? r.netHigh : r.high; return r.k >= 2 && Number.isFinite(lo) && Number.isFinite(hi) && lo <= 0 && hi >= 0; };
    // A shared loot gain whose whole range is below 0 (profit goal): the party loses on this row, whatever the buyer's gain reads. Status 'loses' only (the search's choice is unchanged).
    const loses = (r) => goal === 'profit' && r.k >= 2 && Number.isFinite(r.high) && r.high < 0;
    // `r`: the reading { k, figure, low, high, net, netLow, netHigh, payback } or null (none yet).
    // `built`: the candidate's place in the list the race was built from, the order of a pool's table while no row has the runs for a figure (display only).
    // `own`: `r` is the race's own figure, shown until the change has the fresh runs for a figure (figure.mjs isRough). Such a rough row, the first look's and one stopped at the run limit keep
    // their status: only a figure from enough fresh runs is judged as 'zero' or 'loses'.
    const PLAIN_STATUS = ['refuted', 'near', 'tied', 'first', 'waiting'];
    function rowShape(base, c, r, { seeds, readingSeeds, few, status, screen, built, own = false }) {
        const has = !!r && r.net !== undefined, searchHours = seeds * unitH, readHours = readingSeeds * unitH;
        return { id: c.id, built, player: c.player, desc: c.desc, change: changeOf(base, c), cost: c.cost.cost, seeds, readingSeeds, searchHours, readHours, hours: searchHours + readHours, tooFew: !r, few, ...(own ? { own: true } : {}), status: PLAIN_STATUS.includes(status) || own || !r ? status : loses(r) ? 'loses' : zeroed(r) ? 'zero' : status, screen,
            reading: r ? r.figure : null, low: r ? r.low : null, high: r ? r.high : null,
            buyerNet: has ? r.net : null, netLow: has ? r.netLow : null, netHigh: has ? r.netHigh : null, payback: r ? r.payback ?? null : null,
            // The payback's own range (days), for the window's chart: the cost over the buyer's gain at each end of its range. The short end is the cost over the high end of the gain
            // (null when that is not above 0: no payback at all), the long end the cost over its low end (null when that is not above 0: the range has no upper end, it is open).
            paybackLow: has ? paybackDays(c.cost.cost, r.netHigh) : null, paybackHigh: has ? paybackDays(c.cost.cost, r.netLow) : null };
    }
    // The order of a pool's table, by one column: a free pool by the buyer's gain (largest first), a paid pool by its payback (shortest first, none
    // last), a goal without a buyer's gain by the figure; a tie by the larger buyer's gain, then the id.
    // The firm figures come first, then the rough ones (src/whatif/figure.mjs isRough), each part sorted as above; the rows with no run yet follow in the order the candidates
    // were built (`built`). While no row has a run, `sortedBy` is null and the column it will sort by goes in `sortPending`.
    // Display order only: no choice of the search reads the order of these rows. Returns the pool's order fields.
    function sortRows(rows, key) {
        const col = goal !== 'profit' ? 'reading' : String(key).endsWith('free') ? 'buyerNet' : 'payback', down = col !== 'payback';
        const byBuilt = (a, b) => a.built - b.built;
        if (!rows.some(hasFigure)) { rows.sort(byBuilt); return { sortedBy: null, sortPending: col }; }
        // The order is the order of what the column shows: a firm figure whose range reaches 0 is written "≈ 0" (|figure| <= half the range), so it ranks as 0; a rough one is written as it is.
        const of = (r) => {
            if (col === 'payback') return r.payback;
            if (isRough(r)) return col === 'buyerNet' ? r.buyerNet : r.reading;
            const v = col === 'buyerNet' ? r.buyerNet : r.reading, lo = col === 'buyerNet' ? r.netLow : r.low, hi = col === 'buyerNet' ? r.netHigh : r.high;
            return Number.isFinite(v) && Number.isFinite(lo) && Number.isFinite(hi) && Math.abs(v) <= (hi - lo) / 2 ? 0 : v;
        };
        const tie = (a, b) => ((b.buyerNet ?? b.reading ?? -Infinity) - (a.buyerNet ?? a.reading ?? -Infinity)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const cmp = (a, b) => { const x = of(a), y = of(b), fx = Number.isFinite(x), fy = Number.isFinite(y); if (fx !== fy) return fx ? -1 : 1; if (fx && x !== y) return down ? y - x : x - y; return tie(a, b); };
        const part = (r) => (!hasFigure(r) ? 2 : isRough(r) ? 1 : 0);
        rows.sort((a, b) => (part(a) - part(b)) || (part(a) === 2 ? byBuilt(a, b) : cmp(a, b)));
        return { sortedBy: col };
    }
    // What the race ranks a change by, run by run: { seed: value } of the change with that id (`ran`: id -> { c, seeds }), for standBehind.
    function rankedValues(base, ran) {
        const n = setups0.length;
        return (id) => { const got = ran.get(id); return got && Object.fromEntries(got.seeds.map((s) => { const cp = cpOf([...base, ...got.c.ops], s, unitH); return [s, goal === 'profit' ? [].concat(got.c.buyers ?? got.c.player).reduce((a, p) => a + lootOf(cp) / n - suppliesOf(cp, p), 0) : metric(cp) / n]; })); };
    }
    // The difference of two changes of a race on `base`, on the search runs both have, in the unit of rounds.mjs rankedOf (rankedValues is per user on a goal that is not profit): what the
    // tie rule reads (rounds.mjs tieOf). None for a figure of the short look, whose runs have another length.
    function diffOn(base) {
        const valuesOf = (c) => rankedValues(base, new Map([[c.id, { c, seeds: c.est.seeds }]]))(c.id);
        return (a, b) => {
            if (!a.est || !b.est || a.est.look || b.est.look) return null;
            const d = pairedDiff(valuesOf(a), valuesOf(b)), unit = goal === 'profit' ? 1 : setups0.length;
            return d && { q: d.q * unit, se: d.se * unit, df: d.df };
        };
    }
    // A part that is no race sends its figures as a round record of its own (rowfigures.mjs).
    const partRound = (stage, pools) => outSink.round(partRecord(stage, goal, coverage, pools));
    // The first look at a race (round 1): a provisional round record from the cache alone. Every change still standing has a row: its figure by the race's own rule
    // (estimateOn, raceFigure) on those of the round's runs that have finished, so nothing jumps when the round ends; one with no run yet says 'waiting'. Same rows, same order, same pools as a
    // round record, with `provisional: true` and the count of candidates that have a figure. Read-only: no field of a candidate is set that a
    // choice reads, and nothing here is used to pause, lock or choose.
    function firstLook(cands, base, byPlayer, stage, round, several = null) {
        const looked = new Map(); // (several) id -> { c, seeds }, for how far each stands behind the best
        const bk = keyOf(base), done = (key, s) => !!cache.get(key + '#' + s)?.byHours[unitH];
        const ranOf = (key) => [...(seedIndex.get(key) || [])].filter((s) => s <= confirmOffset && done(key, s)).sort((a, b) => a - b), baseRan = ranOf(bk);
        const pools = new Map(); let have = 0, total = 0;
        for (const [built, c] of cands.entries()) {
            if (c.refuted || c.out) continue; // the rows still standing: a change the cut ruled out (eliminate: c.out) leaves the table at the cut
            total++;
            const key = poolKey(c, byPlayer), pool = pools.get(key) || pools.set(key, { size: 0, rows: [] }).get(key);
            pool.size++;
            if (c.vkeyBase !== bk) { c.vkeyBase = bk; c.vkey = keyOf([...base, ...c.ops]); }
            const vSeeds = ranOf(c.vkey).filter((s) => done(bk, s)).slice(0, c.k || firstK), k = vSeeds.length;
            if (k) have++;
            const e = k ? estimateOn(base, c, unitH, vSeeds, baseRan.slice(0, Math.max(k, (c.k || firstK) * baseMult))) : null;
            if (several && k) looked.set(c.id, { c, seeds: vSeeds });
            pool.rows.push(rowShape(base, c, e && raceFigure(c, e), { seeds: k, readingSeeds: 0, few: false, status: k ? 'first' : 'waiting', screen: e ? screenOf(e) : null, built }));
        }
        return { provisional: true, ...(several ? { several: true } : {}), round, ...(stageRounds.get(stage) ? { roundsBefore: stageRounds.get(stage) } : {}), stage, simHours: wallLog.reduce((a, r) => a + r.h, 0), unitHours: unitH, coverage, pauseMult, leadersK, goal, readingMin: readMin, firstLook: { have, total },
            candidates: { total: cands.length, contending: total, paused: 0, refuted: cands.filter((c) => c.refuted).length, out: countsOf(cands.filter((c) => !c.refuted)).dropped, near: countsOf(cands).near, tied: countsOf(cands).tied, locked: 0 },
            nearRuns, limit: limitOf(barsOn(base, baseRan.slice(0, Math.max(firstK, ...cands.map((c) => c.k || 0)) * baseMult)).bars, cands),
            pools: [...pools].sort(poolSorter(players)).map(([key, p]) => { const order = sortRows(p.rows, key), shown = p.rows.slice(0, leadersK); if (several) standBehind(shown, rankedValues(base, looked), coverage); return { key, size: p.size, contending: p.size, paused: 0, line: null, rangeWidth: null, ...order, leaders: shown }; }) };
    }
    // Two shares of each player's own profit per day under the unchanged setup. `bars`: the limit that rules a change out, the smallest gain worth
    // showing (minGainPct, the window's field). `ties`: TIE_FRACTION, how close two changes must be to count as tied (rounds.mjs tieOf); it does not follow
    // the field, since at its default far fewer pairs would tie and a race would go on with changes nobody can tell apart. Each is the mean over the base's seeds the round already has (cached runs, none of its own). His own profit is what the buyer's
    // gain is measured in: the party's loot per user minus his own supplies; on another goal the party figure, as rankedOf() reads it. A player
    // whose figure is zero or negative has no bar above 0 (eliminate() applies no cut to him).
    const TIE_FRACTION = 0.01;
    const barsOf = (base, count) => barsOn(base, pick(base, unitH, count));
    function barsOn(base, seeds) {
        const cps = seeds.map((s) => cpOf(base, s, unitH)), at = (fraction) => barsFrom(cps, { players, n: setups0.length, goal, metric, fraction });
        return { bars: at(minGainPct / 100), ties: at(TIE_FRACTION), diffOf: diffOn(base) }; // (with the difference of two changes that the tie width is held against)
    }
    // The limit as a round record carries it (`limit`), for the window's chip and the chart's line: the share in % and, per player with a change of his own in
    // this race, its value in the unit of a row's deciding figure (the buyer's gain per day; on another goal the figure per user). A player with no limit above 0
    // is not in `by`, and a race over budget groups has none (eliminate() applies no such cut to a group). Display only.
    function limitOf(bars, cands) {
        const own = new Set(cands.map((c) => c.player));
        return { pct: minGainPct, by: Object.fromEntries([...bars].filter(([p, v]) => own.has(p) && v > 0).map(([p, v]) => [p, goal === 'profit' ? v : v / setups0.length])) };
    }
    // The item a change puts in its slot and its level (rounds.mjs togetherOf's same-slot rule: two levels of one item take the higher): an enhance step
    // names the held item at its new level, a swap its own item and level; anything else has none.
    const levelAt = (base) => (c) => {
        if (c.ops.length !== 1) return null;
        const o = c.ops[0];
        if (o.op === 'equip') return { item: o.item, level: o.level };
        if (o.op !== 'enhance') return null;
        const it = slotItem(applyOps(setups0, base), o.player, o.slot);
        return it ? { item: it.itemHrid, level: it.enhancementLevel + o.delta } : null;
    };
    async function race(cands, base, { stage, byPlayer, onRefute, onRound, onEnd, onBack, reopenFor = [], failedSets = new Set(), left = null, extraRows = null, asCheck = false, several = null, withLook = false, hours = unitH, lastLookAt = 0 }) {
        const H = hours, bk = keyOf(base), n = setups0.length, raceAt = ++raceNo, hoursBefore = unitH;
        unitH = H;
        rankFor(base); // until round 1 has its runs (below)
        if (!several) { liveCands = cands; lastBase = base; } // (loadouts are no single changes: a stop's report does not list them as such)
        const mayRun = (c, more = 0) => !several || c.k + more < several.maxRuns, runsTo = (k) => (several ? Math.min(k, several.maxRuns) : k); // a race with several left gives no one more than maxRuns runs
        let bestNow = [], bestPrev = []; // the best few of this round and of the last finished one (several)
        // presses.json (main): the press this search took at this point of this race before a stop, if any; replay() presses it again (stop.press, so
        // the same code ends the stage); took() stores a press the moment it takes effect (once: a replayed press is already stored).
        const pressAt = (stageRound, phase) => presses.find((p) => p.race === raceAt && p.stage === stage && p.round === stageRound && p.phase === phase);
        const replay = (stageRound, phase) => { const p = pressAt(stageRound, phase); if (p) stopSignal.press(p.mode); return !!p; };
        const took = async (stageRound, phase, mode) => { if (!pressAt(stageRound, phase)) { presses.push({ mode, stage, race: raceAt, round: stageRound, phase }); await runStore.writeAux?.('presses.json', presses); } };
        for (const c of cands) if (c.raceBase !== bk) { c.raceBase = bk; c.k = 0; c.status = undefined; c.refuted = false; c.out = undefined; }
        const lockedBy = new Map(); // player (or '*') -> candidate
        stopSignal.done = false; // a press before this stage's first round belongs to no stage that ran: dropped
        for (const k of STAGE_END) delete progress[k]; // the stage before this one has its row done already (its key is not this one)
        if (!asCheck) checkOff(); // a race stage of its own: no Change is under check now (a budget-group race is part of its Change's check: asCheck)
        // The stage's runs and sim. hours are all it ever made (stageruns.mjs): its earlier races' (a winner that failed its check takes the race up again) and those from
        // before a stop, so they never fall. Its rounds count on over its races too, as in its chart.
        raceStage = stage;
        const before = stageRounds.get(stage) ?? 0;
        Object.assign(aheadLog, { done: 0, ended: 0, furthest: 0 });
        const sinceStart = roundNo;
        // A race stage has no total known in advance, so its progress part shows no bar: only counters that never go down (the round being run,
        // the runs finished in the stage and the simulated hours spent in it, both cumulative over every batch of every round) and the candidates
        // in contention, paused and dropped (rounds.mjs countsOf, taken live at every message and record: plain numbers, they may fall and rise,
        // and they add up to the stage's candidates). report() adds them to every progress message of the stage (stageCtx), whichever batch is running.
        const widthPrev = new Map(); // pool key -> the top leader's range width of the last round (item: range width and the one before)
        const placePrev = new Map(); // pool key -> { candidate id -> its place (1 = first) in the pool's table last round }: the leader rows' `prev`, for the window's chart
        let stageCont = { acceptable: 0 };
        let stageBack = 0; // the changes that came back into this race after a failed pick check (reopen), counted once per return
        stageCtx = () => { const counts = countsOf(cands), ran = stageRuns.of(stage); return { stageCandidates: cands.length, stageContending: counts.contending, stagePaused: counts.paused, stageAcceptable: stageCont.acceptable, stageSeparate: stageCont.separate ?? null, stageDropped: counts.dropped, stageNear: counts.near, stageTied: counts.tied, stageBack, stageLastLook: lastLookAt, stageRuns: ran.runs, stageSimHours: ran.hours, roundsBefore: before, roundsAhead: aheadLog.furthest, runsAhead: aheadLog.done, runsEnded: aheadLog.ended }; };
        // The stage's end (the one path): its last figures and its end go to the progress record at once (stageEnded names the stage), so the row stops
        // reading "running" and drops the buttons however long the pick checks take. A stage that stops (return null) is not ended: it stays the part that was running, drawn halted.
        let front = []; // the leaders at the last decision, best first in each pool: their runs are asked for first (roundReqs); none before round 1's decision
        let prevLive = [], prevTakes = new Map(); // the leaders of the last finished round and what its Accept would take (what a press before the next round finishes returns)
        let together = null, groupsOut = null, togetherKey = null, closeTo = null; // a set accepted together this round (togetherOf), or its budget groups: the race's end
        const endStage = (leaders, accepted, bySkip = false, best = []) => {
            progress.stageToCheck = !several && (!!together || !!groupsOut || [...lockedBy.values()].some((c) => !accepted.includes(c)) || (!bySkip && cands.some((c) => c.out === 'near'))); // (one stopped at the run limit may be checked in the place of a pick: nearpick.mjs)
            onEnd?.(); // the report takes the end mark (result.endedByUser) at once, not after the pick checks that follow
            Object.assign(progress, stageCtx(), { stageEnded: stage }, bySkip ? { stageSkipped: true } : {});
            report();
            return { locked: byPlayer ? lockedBy : lockedBy.get('*') ?? null, leaders, accepted, set: together, groups: groupsOut, togetherKey, closeTo, best, skipped: bySkip };
        };
        // A failed pick check (rounds.mjs reopen): the changes of the failed one's pool that only it had put out come back into the race, judged on the
        // estimates as they stand (`limits`: the players' bars and tie widths of the round, barsOf()); the log names them and the failed check, and onBack
        // gives them to the caller (the failed one's entry's `back`: markBack). One path for a leader refuted in the race and for a pick that failed after its lock.
        // The leaders this race's pick check left out, by ending (the round record's candidates.leftOut, the Search rounds table).
        const leftOutBy = { loss: 0, small: 0, unsure: 0 };
        const fallBack = (failed, limits) => {
            const back = reopen(cands, failed, { goal, mult: pauseMult, byPlayer, ...limits, payLimit, nearRuns, tieRuns, order: players });
            stageBack += back.length;
            console.log(`  ${stage}: ${failed.desc} left out by its pick check; ${back.length ? `back in the race: ${back.map((c) => c.desc).join(', ')}` : 'nothing it had put out comes back'}`);
            onBack?.(failed, back);
            return back;
        };
        // Picks that failed their check after the race that locked them ended (`reopenFor`, the same base): refuted, and their pools reopened before round 1.
        if (reopenFor.length) {
            for (const f of reopenFor) f.refuted = true;
            const bars0 = barsOf(base, Math.max(...cands.filter((c) => !c.refuted && !c.out).map((c) => c.k || 0), 0) * baseMult);
            for (const f of reopenFor) fallBack(f, bars0);
        }
        // A stage button pressed while a round's runs were still being asked for: ensure() ended the runs in flight, and the stage ends at once with the
        // locks it already has, the leaders of the last finished round, read from stored runs (none in round 1), and the number of rounds it finished (0:
        // ended before the first round finished). Skip leaves a pool with no lock as it is; Accept also locks what that round offered to accept
        // (prevTakes: the window offers Accept from the last finished round's figures).
        // A replayed press of this kind (phase 'search' or 'reading') skips the batch: the runs it had ended were never stored, and the ones it asked for
        // may since be in the store from a later stage, which would let the batch finish and move the end.
        const userEnd = async (stageRound, phase) => {
            const mode = stopSignal.done;
            stopSignal.done = false;
            await took(stageRound, phase, mode);
            endedByUser[stage] = before + stageRound - 1;
            if (mode === 'skip') endedBySkip[stage] = true;
            const accepted = mode === 'accept' ? prevTakes : new Map();
            for (const [k, c] of accepted) lockedBy.set(k, c);
            return endStage(prevLive, [...accepted.values()], mode === 'skip', bestPrev);
        };
        // The runs a round asks for, at k(c) seeds per change: { baseReqs, pairs, reqs } (`reqs` in the order they are asked for, below). The one function for the
        // round being decided and for the rounds ahead (`view`: pick's).
        const roundReqs = (active, todo, k, view = null) => {
            const maxK = Math.max(...active.map(k), 0), baseReqs = req(base, H, maxK * baseMult, 'base', false, view);
            const pairs = (frontFirst ? leadersFirst(todo, front) : todo).map((c) => ({ k: k(c), pr: reqPair(base, [...base, ...c.ops], H, k(c), 'variant', false, view) }));
            // The order: the base's first seed, then seed 1 of every candidate (and the base on it), then seed 2 of every candidate, and so on, then the base's
            // other seeds: the first look has a figure of every candidate after the first sweep, long before the last seed of the first candidate would have been done.
            // Inside a sweep the last decision's leaders come first (`front`), in this round and in the rounds ahead: the changes most likely to be picked are measured first.
            const sweeps = Array.from({ length: maxK }, (_, s) => pairs.filter((x) => s < x.k).flatMap((x) => [x.pr[s], x.pr[x.k + s]]));
            return { maxK, sweeps, reqs: [baseReqs[0], ...sweeps.flat(), ...baseReqs.slice(1)].filter(Boolean) };
        };
        const readReqs = (c, n, from = 0) => sureSeeds(n).slice(from).flatMap((seed) => [{ ops: base, seed, h: H, tag: 'read' }, { ops: [...base, ...c.ops], seed, h: H, tag: 'read' }]);
        // The rounds run ahead of the decision `pending` (its requests) waits for: what each round would ask for if every change still in contention stayed in it, and
        // the reading seeds of the leaders whose check has no verdict (`readers`: [{ c, n }], n the seeds asked for so far), up to the end of the block of
        // SURE_BLOCK they are in (the verdict falls there). `guess`: the pending round's own reading runs are not known yet, so the readers' next step is its guess.
        // Depth by depth, a depth made only when a thread is free for it; `view` holds what the rounds before it will have asked for.
        const aheadOf = (stageRound, active, todo, pending, readers, guess) => {
            const gone = (c) => c.refuted || c.out || (byPlayer && lockedBy.has(c.player)), view = new Map();
            const stays = new Set([bk, ...active.filter((c) => !gone(c)).map((c) => keyOf([...base, ...c.ops]))]);
            const note = (reqs) => { for (const r of reqs) { const key = keyOf(r.ops); (view.get(key) || view.set(key, new Set()).get(key)).add(r.seed); } };
            let noted = false;
            const shift = guess ? 1 : 0, last = maxRounds > 0 ? Math.min(aheadRounds, maxRounds - stageRound) : aheadRounds;
            return {
                keeps: (t) => stays.has(t.variant),
                plan: {
                    depths: aheadRounds > 0 ? last + shift : 0,
                    tasks(depth) {
                        if (!noted) { note(pending); noted = true; }
                        const n = depth - shift, left = active.filter((c) => !gone(c)), run = new Set(todo.filter((c) => !gone(c) && mayRun(c, (n - 1) * roundSeeds))), out = [];
                        if (n > 0 && run.size) { const { reqs } = roundReqs(left, [...run], (c) => (run.has(c) ? runsTo(c.k + n * roundSeeds) : c.k), view); note(reqs); out.push(...reqs); }
                        for (const r of readers) if (!gone(r.c)) out.push(...readReqs(r.c, Math.min(Math.ceil((r.n + (guess ? readStep : 0)) / SURE_BLOCK) * SURE_BLOCK, r.n + depth * readStep), r.n));
                        const ids = new Set();
                        return out.map((r) => ({ ...taskOf(keyOf(r.ops), r), round: stageRound + n })).filter((t) => { const id = t.variant + '#' + t.seed; if (ids.has(id) || asked.has(id) || cache.get(id)?.byHours[H]) return false; ids.add(id); return true; });
                    },
                },
            };
        };
        // The short first look (shortlook.mjs) before round 1: every candidate this race has not measured yet, on short runs; those clearly behind leave. True, or what ended it (ensure's answer).
        const lookFirst = async (stageRound) => {
            const opsOf = (c) => (c ? [...base, ...c.ops] : base), owners = new Map(cands.map((c) => [keyOf(opsOf(c)), c.id]));
            const got = await shortLook(cands, { ...look, dungeon: !!gameMap('actionDetailMap')[options.zone]?.combatZoneInfo?.isDungeon, baseKey: bk, baseMult, breathe, seeds: (k) => seedsFor(k, lookOffset), longSeeds: seedsFor(firstK), longHours: H,
                has: (c, seed, h) => !!cache.get(keyOf(opsOf(c)) + '#' + seed)?.byHours[h],
                ask: (list, more) => ensure(list.map(({ c, seed }) => ({ ops: opsOf(c), seed, h: look.hours, tag: 'look' })), { skippable: true, owners, more }),
                baseRuns: (seeds) => seeds.map((s) => cpOf(base, s, look.hours)), estimate: (c, vs, bs) => estimateOn(base, c, look.hours, vs, bs),
                limits: (cps) => ({ goal, mult: pauseMult, byPlayer, order: players, payLimit, bars: barsFrom(cps, { players, n, goal, metric, fraction: minGainPct / 100 }) }),
                stamp: { round: stageRound, stage, barPct: minGainPct } });
            if ('ended' in got) return got.ended;
            if (got.tried) console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${stage}, short first look: ${got.left} of ${got.tried} left after ${got.runs} runs of ${got.hours} h`);
            return true;
        };
        let readers = []; // the leaders whose check had no verdict at the last decision, with the reading seeds each has
        try {
        for (;;) {
            roundNo++;
            const stageRound = roundNo - sinceStart; // the round's number inside its own stage: a stage's first round is round 1 (roundNo runs across the stages)
            if (withLook && stageRound === 1) {
                report({ stage, round: stageRound, phase: 'search', candidatesLeft: cands.filter((c) => !c.refuted && !c.out).length });
                const looked = replay(stageRound, 'look') ? BY_USER : await lookFirst(stageRound);
                if (looked === BY_USER) return await userEnd(stageRound, 'look');
                if (!looked) return null;
            }
            const active = cands.filter((c) => !c.refuted && !c.out && !(byPlayer && lockedBy.has(c.player)));
            const todo = active.filter((c) => c.status !== 'paused' && mayRun(c));
            for (const c of todo) c.k = c.k ? runsTo(c.k + roundSeeds) : firstK;
            // A round is one phase, 'search', whatever its runs are for: its leaders' reading runs share the queue with its search runs and the rounds ahead.
            report({ stage, round: stageRound, phase: 'search', candidatesLeft: todo.length });
            const { maxK, sweeps, reqs: searchReqs } = roundReqs(active, todo, (c) => c.k);
            const sweepIds = sweeps.map((sw) => sw.map((r) => keyOf(r.ops) + '#' + r.seed));
            let doneSweeps = 0, sweepAt = 0, lastLook = 0; // sweepAt: the first run of the sweep not seen in yet (a run that is in stays in)
            const first = stageRound === 1;
            // The first look (round 1 of a race): a provisional round record per finished sweep and, while a sweep runs, every few seconds. It is
            // read from the cache only, goes to the sink and nowhere else; nothing chooses, pauses or locks from it.
            const look = (force) => {
                const now = Date.now();
                if (!force && now - lastLook < 3000) return;
                lastLook = now;
                outSink.round(firstLook(cands, base, byPlayer, stage, stageRound, several));
            };
            const onRun = first ? () => {
                const was = doneSweeps;
                for (; doneSweeps < sweepIds.length; doneSweeps++, sweepAt = 0) {
                    const sweep = sweepIds[doneSweeps];
                    while (sweepAt < sweep.length && cache.get(sweep[sweepAt])?.byHours[H]) sweepAt++;
                    if (sweepAt < sweep.length) break;
                }
                look(doneSweeps > was);
            } : undefined;
            askFor(searchReqs); // the runs the record holds count from here: the first look of a resumed race shows them
            if (first) look(true);
            const owners = new Map(cands.map((c) => [keyOf([...base, ...c.ops]), c.id])); // the variant each candidate's runs are of: progress.inFlight.ids
            const searched = replay(stageRound, 'search') ? BY_USER : await ensure(searchReqs, { onRun, skippable: true, owners, ahead: aheadOf(stageRound, active, todo, searchReqs, readers, true) });
            if (searched === BY_USER) return await userEnd(stageRound, 'search'); // awaited inside the try: its finally clears stageCtx, which endStage reads after userEnd's first await
            if (!searched) return null;
            // A dungeon: what the race ranks by, from round 1's runs, for the whole race: by the last row that would go on, in each player's own race (a race for one winner: the best row,
            // the current setup counted).
            if (dungeon && stageRound === 1) {
                const pools = new Map(), rowOf = (ops, k) => runsOf(pick(ops, H, k).map((s) => cpOf(ops, s, H)));
                for (const c of active) { const key = byPlayer ? c.player : '', id = several ? several.unitOf(c) : c.id, r = rowOf([...base, ...c.ops], c.k), units = pools.get(key) || pools.set(key, new Map()).get(key); if (!units.has(id) || units.get(id).wave < r.wave) units.set(id, r); }
                const now = several ? [] : [rowOf(base, maxK)];
                rankBy(measureOf(ownGoal, [...pools.values()].map((units) => ({ rows: [...units.values(), ...now], keep: several?.keep ?? 1 }))));
                rankedBy[stage] = goal;
                for (const c of cands) { if (c.rankedBy !== goal && !c.refuted) { c.out = undefined; c.status = undefined; } c.rankedBy = goal; }
            }
            for (const c of todo) { await breathe(); c.est = estimate(base, c, { k: c.k, h: H }, c.k * baseMult); c.history = [c.est]; }
            // The elimination rule (rounds.mjs eliminate): per pool, the changes and the current setup; who is out leaves the race (c.out), until what put it out has left (releaseOut).
            // The bar of each player is worked out from the base runs this round already has (no run of its own).
            const barsNow = several ? { bars: new Map(), ties: new Map(), current: false, oneBeater: true } : barsOf(base, maxK * baseMult);
            const standing = eliminate(cands.filter((c) => !c.refuted && !(byPlayer && lockedBy.has(c.player))), { goal, mult: pauseMult, byPlayer, ...barsNow, payLimit: several ? 0 : payLimit, nearRuns: several ? 0 : nearRuns, tieRuns: several ? 0 : tieRuns, order: players });
            stampOut(cands, { round: stageRound, stage, bars: barsNow.bars, barPct: minGainPct, payLimit }); // why each change that is out went out (result.changes)
            const cont = contention(active.filter((c) => !c.out), { K: leadersK, mult: pauseMult, goal, byPlayer, rank: rankFirst, order: players });
            // The progress row and the table follow the cut at once, not after the leaders' check below (which may take minutes): "In the running" and
            // "Set aside" follow it from here, as "Ruled out" (countsOf, live, so the three add up), with the pool nearest to ending (rounds.mjs
            // nearestSeparation: the rounds it still needs to separate its top two); round 1's first look goes out again with only the changes still standing.
            stageCont = { separate: several ? null : nearestSeparation(standing, { goal, mult: pauseMult, rounds: stageRound, ties: barsNow.ties, diffOf: barsNow.diffOf }) };
            report();
            if (first) outSink.round(firstLook(cands, base, byPlayer, stage, stageRound, several));
            // A pool's last candidate standing is read even when it is not among the K best by rank (it is the one that can be locked).
            const leaders = [...new Set([...cont.pools.flatMap((p) => p.leaders), ...standing.filter((p) => !p.noChange && p.changes.length === 1 && !p.changes[0].est?.look).map((p) => p.changes[0])])]; // (one back from the short look has its long runs first)
            // More changes standing than leaders: once the leaders are clear the next ones are read as well, or the race could not end (rounds.mjs readNext).
            const passed = (c) => peekCheck(base, c, H).verdict === 'pass', endsTogether = !several && !byPlayer && lockRule !== 'reading' && !lockedBy.has('*');
            if (endsTogether && readStep > 0) leaders.push(...readNext(standing, leaders, { K: leadersK, clear: passed, open: (c) => !c.est?.look && needsReading(base, c, H), rank }));
            front = leaders;
            // The reading phase runs only for the leaders that need it (needsReading); a round where none does has no reading phase (no wait, no phase shown).
            const reading = readStep > 0 && !several ? leaders.filter((c) => needsReading(base, c, H)) : [];
            if (reading.length) {
                // Each one asks for readStep more reading seeds than it has (readTaken: from here on they count, whether run now or already stored).
                const reqs = reading.flatMap((c) => { const n = readCount(base, c, H) + readStep; readTaken.set(readKey(base, c, H), n); return readReqs(c, n); });
                askFor(reqs);
                const read1 = replay(stageRound, 'reading') ? BY_USER : await ensure(reqs, { skippable: true, owners, more: true, ahead: aheadOf(stageRound, active.filter((c) => !c.out), todo.filter((c) => c.status !== 'paused'), searchReqs, reading.map((c) => ({ c, n: readCountAsked(base, c, H) })), false) });
                if (read1 === BY_USER) return await userEnd(stageRound, 'reading'); // awaited inside the try: its finally clears stageCtx, which endStage reads after userEnd's first await
                if (!read1) return null;
            }
            // Readings, the pick check on them, the refuted, the locks.
            const read = new Map(), peek = new Map();
            for (const c of leaders) {
                const k = readCount(base, c, H);
                read.set(c, k >= 1 ? readingOf(base, c, k, H) : null);
                peek.set(c, peekCheck(base, c, H));
            }
            const failedNow = leaders.filter((c) => peek.get(c).verdict === 'fail');
            for (const c of failedNow) c.refuted = true;
            for (const c of failedNow) { const e = peek.get(c).ending; if (e in leftOutBy) leftOutBy[e]++; leftOutByCheck(stage, [c], peek.get(c).fresh, e); onRefute?.(c, peek.get(c)); }
            // What only a leader refuted just now had put out comes back (fallBack: rounds.mjs reopen), and so does a change set aside as tied with it
            // (releaseOut): its pool is not settled this round.
            const released = [...failedNow.flatMap((c) => fallBack(c, barsNow)), ...releaseOut(cands)];
            const live = leaders.filter((c) => !c.refuted);
            const builtAt = new Map(cands.map((c, i) => [c, i]));
            // A leader's figure is its reading's (fresh runs) once that rests on FIGURE_MIN_SEEDS of them; until then the race's own figure stays, marked `own` (a rough one). `few` while the
            // leader has fewer than --reading-min (its status says so). 'confirmed' (the fresh seeds
            // word) needs --reading-min seeds. 'zero': the range reaches 0 (rowShape).
            const readNow = (c) => { if (!read.has(c)) { const k = readCount(base, c, H); read.set(c, k >= 1 ? readingOf(base, c, k, H) : null); } return read.get(c); }; // (a tied change is no leader: its reading is taken here)
            const rowFor = (c) => {
                // A race with several left has no fresh runs: its rows show the race's own runs, as the first look's do (status 'first').
                if (several) return { ...rowShape(base, c, raceFigure(c), { seeds: c.k, readingSeeds: 0, few: false, status: 'first', screen: screenOf(c.est), built: builtAt.get(c) }), status: 'first' };
                const r = readNow(c), few = !!r && r.k < readMin, own = !r || r.k < FIGURE_MIN_SEEDS;
                return rowShape(base, c, own ? raceFigure(c) : r, { own, seeds: c.k, readingSeeds: r ? r.k : 0, few, status: c.refuted ? 'refuted' : few ? 'few' : peek.get(c)?.verdict === 'pass' ? 'confirmed' : c.status, screen: screenOf(c.est), built: builtAt.get(c) });
            };
            const rows = (p) => p.leaders.map(rowFor);
            // The changes stopped at the run limit (rounds.mjs stopNear) stay listed under their pool's leaders, with the race's own figure and range, at most as many as the
            // leaders; a pool whose every change stopped or went out has only them.
            const nearIn = new Map();
            for (const c of cands) if (!c.refuted && c.out === 'near') { const key = poolKey(c, byPlayer); (nearIn.get(key) || nearIn.set(key, []).get(key)).push(c); }
            const nearRows = (key) => { const list = (nearIn.get(key) || []).map((c) => rowShape(base, c, raceFigure(c), { seeds: c.k, readingSeeds: readCount(base, c, H), few: false, status: 'near', screen: screenOf(c.est), built: builtAt.get(c) })); sortRows(list, key); return list.slice(0, leadersK); };
            // The changes that count as tied with the best (rounds.mjs tieOf) stay listed under their pool's leaders in the same way, each with the figure it had: they are not ruled out.
            const tiedRows = (key) => { const list = cands.filter((c) => !c.refuted && c.out === 'tied' && poolKey(c, byPlayer) === key).map((c) => ({ ...rowFor(c), status: 'tied', ...(c.tiedBy === 'runs' ? { tiedBy: 'runs' } : {}) })); sortRows(list, key); return list.slice(0, leadersK); };
            const poolsNow = [...cont.pools, ...[...nearIn.keys()].filter((key) => !cont.pools.some((p) => p.key === key)).map((key) => ({ key, size: 0, line: null, leaders: [] }))].sort((a, b) => poolSorter(players)([a.key], [b.key]));
            const counts = countsOf(cands);
            const wallH = wallLog.reduce((a, r) => a + r.h, 0);
            // race: which race of the search this is, counted from 1 (a stage races again after a failed check, from round 1); a resumed search counts them alike.
            const rec = { round: stageRound, ...(before ? { roundsBefore: before } : {}), stage, race: raceAt, simHours: wallH, simHoursAll: [...cache.values()].reduce((a, r) => a + r.hours, 0), unitHours: H, coverage, pauseMult, leadersK, goal, readingMin: readMin, ...(several ? { several: { keep: several.keep, maxRuns: several.maxRuns } } : {}),
                candidates: { total: cands.length, contending: counts.contending, paused: counts.paused, refuted: cands.filter((c) => c.refuted).length, out: cands.filter((c) => c.out && !['near', 'tied'].includes(c.out)).length, near: counts.near, tied: counts.tied, locked: lockedBy.size, leftOut: { ...leftOutBy } },
                nearRuns, limit: limitOf(barsNow.bars, cands),
                // rangeWidth: the width (high minus low, per user per day) of the pool's top leader's range (none while its figure is a rough one); rangeWidthPrev: the same pool's width one round
                // earlier of this race (absent on the stage's first round, or when that round had no range). Computed here once; the panel only prints them.
                pools: poolsNow.map((p) => {
                    const now = countsOf(cands.filter((c) => poolKey(c, byPlayer) === p.key)); // the pool's counts after the leaders' check, as the record's
                    // extraRows: rows shown in the pool that do not race (the merge's books rows), sorted with the leaders; the range width stays the race's.
                    const lr = [...rows(p), ...(extraRows?.(p.key) ?? [])], order = sortRows(lr, p.key), t = lr.find((l) => l.status !== 'books'), w = t && hasFigure(t) && !isRough(t) && t.low !== null && t.high !== null ? t.high - t.low : null, was = widthPrev.get(p.key) ?? null;
                    widthPrev.set(p.key, w);
                    // `prev` on each leader row: its place in this pool's table the round before (null when it was not among the leaders then, or on the stage's first round).
                    const placed = placePrev.get(p.key);
                    lr.push(...tiedRows(p.key), ...nearRows(p.key));
                    if (several) standBehind(lr, rankedValues(base, new Map(p.leaders.map((c) => [c.id, { c, seeds: c.est?.seeds ?? [] }]))), coverage);
                    for (const l of lr) l.prev = placed?.get(l.id) ?? null;
                    placePrev.set(p.key, new Map(lr.map((l, i) => [l.id, i + 1])));
                    return { key: p.key, size: p.size, contending: now.contending, paused: now.paused, near: now.near, tied: now.tied, line: Number.isFinite(p.line) ? p.line : null, rangeWidth: w, ...(was !== null ? { rangeWidthPrev: was } : {}), ...order, leaders: lr };
                }) };
            lastRound = rec;
            if (!several) { const lead = new Set(live); for (const c of cands) changeLog.set(c.id, { ...changeEntry(c, { goal, n, coverage, leaders: lead }), ...(goal !== ownGoal ? { rankedBy: goal } : {}) }); }
            report(); // the progress row takes the leaders' check's outcome (a leader its check left out is ruled out from here)
            outSink.round(rec);
            onRound?.(rec, live);
            const top = rec.pools.map((p) => { const l = p.leaders[0]; return l ? `${p.key} ${l.desc.slice(0, 48)} ${l.own ? `(${l.readingSeeds} reading seeds, too few)` : `${fmt(l.reading)} [${fmt(l.low)}, ${fmt(l.high)}] n=${l.readingSeeds}`}` : `${p.key} none`; }).join('; ');
            console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] round ${stageRound} ${stage}: ${counts.contending} in contention, ${counts.paused} paused, ${counts.near} about at the limit, ${rec.candidates.refuted} refuted, ${rec.simHours} sim h; ${top}`);
            // Locks: a pool's last candidate standing (a change, with the current setup out) whose reading seeds pass the pick check (peek) is the pool's
            // pick. lockRule 'reading': the best leader whose reading seeds pass the pick check, standing or not.
            const sure = (c) => !c.timeOnly && peek.get(c)?.verdict === 'pass';
            const lastStanding = (pools) => pools.filter((p) => !p.noChange && p.changes.length === 1).map((p) => p.changes[0]).filter(sure);
            // Accept together (rounds.mjs togetherOf), checked before the lone-standing lock, in a race that picks one change per step: every standing change
            // a clear gain and the race unable to separate them soon. The slot rule leaving one change makes it the pick. A set that does not fit the
            // budgets (`left`: what each player has left) goes on as its fitting groups (budgetGroups); one group left wins at once.
            if (endsTogether) {
                const tg = togetherOf(standing, { goal, mult: pauseMult, rounds: stageRound, clear: (c) => !c.timeOnly && !c.refuted && passed(c), levelOf: levelAt(base), failed: failedSets });
                const groups = tg && !tg.barred && tg.set.length > 1 && left ? budgetGroups(tg.set, { left, gainOf: (c) => rankedOf(c.est, goal)?.q ?? 0 }) : [];
                // A barred set (its check failed on this base, or it holds a trigger change): the race can neither take it nor separate its changes, so the first by the lock's own order is the pick, alone.
                // Every one of them is clear (togetherOf), and the pick check on fresh seeds follows as for any pick; the others are candidates of the next step, on top of it.
                const first = tg?.barred ? [...tg.set].sort(rank)[0] : null;
                if (first) closeTo = tg.set.filter((c) => c !== first).map((c) => c.desc);
                const set = !tg ? null : first ? [first] : !groups.length ? tg.set : groups.length === 1 ? groups[0] : null;
                if (tg) console.log(`  ${stage}: ${first ? `almost equal, and not to be taken together: ${first.desc} goes first, before ${closeTo.join(', ')}` : set ? `accepted together: ${set.map((c) => c.desc).join(' + ')}` : `the set does not fit the budgets: ${groups.length} groups race`}${tg.slotLosers.length ? ` (same slot, left: ${tg.slotLosers.map((c) => c.desc).join(', ')})` : ''}`);
                if (tg) togetherKey = setKey(tg.set);
                if (set && set.length === 1) lockedBy.set('*', set[0]);
                else if (set) together = set;
                else if (tg) groupsOut = groups;
            }
            if (several) { /* no one winner: no lock */ } else if (together || groupsOut) { /* the set (or its groups) ends the race; no lone lock */ } else if (byPlayer) {
                for (const p of players) if (!lockedBy.has(p)) { const c = (lockRule === 'reading' ? live.filter((x) => x.player === p && sure(x)) : lastStanding(standing.filter((q) => q.player === p))).sort(rankFirst)[0]; if (c) lockedBy.set(p, c); }
            } else {
                const c = (lockRule === 'reading' ? live.filter(sure) : lastStanding(standing)).sort(rank)[0];
                if (c) lockedBy.set('*', c);
            }
            // What "Accept current winner" would take: in each pool that has no lock (a player's, or the stage's single one), its best live leader (the
            // lock's own order) whose reading has a mean net gain above 0 (the buyer's gain; the figure on another goal) AND whose figure the window
            // shows as a figure (showsFigure: the runs for one, not "≈ 0"). It becomes that pool's lock only if the button was pressed, and the
            // pick is then taken as it is: no pick check follows it (the user accepted the figure he saw).
            const gainOf = (c) => { const r = read.get(c); return r && showsFigure(rowFor(c)) ? (goal === 'profit' ? r.net : r.figure) : null; };
            const takes = several ? new Map() : acceptTakes(live, gainOf, { byPlayer, players, locked: lockedBy, cmp: byPlayer ? rankFirst : rank });
            if (several) bestNow = severalBest(standing.flatMap((p) => p.changes), several, rank); // what goes on if the race ends here ("Accept current winner" ends it here)
            stageCont.acceptable = several ? bestNow.length : takes.size;
            // Nothing but the current setup can still stand in the pool(s): the pool(s) end as "no change" (a refuted last candidate leaves none).
            const resolved = (pools) => pools.every((q) => q.changes.every((c) => c.refuted));
            const settled = several ? severalEnd(standing.flatMap((p) => p.changes), several) : byPlayer ? players.every((p) => lockedBy.has(p) || (resolved(standing.filter((q) => q.player === p)) && !released.some((c) => c.player === p))) : !!together || !!groupsOut || lockedBy.size > 0 || (resolved(standing) && !released.length);
            // The window's two buttons (stop.done is 'accept' or 'skip') pressed once the round's runs were all in (a press during them ends the stage at
            // once, userEnd above): the race ends here, after the round just published, with the leaders as --max-rounds returns them. 'skip' leaves a pool that has no lock unchanged; 'accept' first locks the best positive leader of every pool
            // that has no lock (takes, above). A stage that ends this way without the search's own lock is marked in the report (result.endedByUser).
            replay(stageRound, 'end');
            const mode = stopSignal.done, byUser = !!mode;
            if (byUser) { stopSignal.done = false; await took(stageRound, 'end', mode); }
            if (byUser && !settled) endedByUser[stage] = before + roundNo - sinceStart; // a Skip that lands at the end of a round is still a Skip (the round in flight is the next one)
            if (byUser && !settled && mode === 'skip') endedBySkip[stage] = true;
            const accepted = mode === 'accept' && !together && !groupsOut ? takes : new Map();
            if (!settled && !byUser && maxRounds > 0 && roundNo - sinceStart >= maxRounds) endedByCap[stage] = { rounds: before + roundNo - sinceStart, left: ((n) => n.contending + n.paused)(countsOf(cands)) }; // the round limit ended the stage with no pick
            if (settled || byUser || (maxRounds > 0 && roundNo - sinceStart >= maxRounds)) {
                for (const [k, c] of accepted) lockedBy.set(k, c);
                return endStage(live, [...accepted.values()], byUser && !settled && mode === 'skip', bestNow); // the race has ended (by its lock, the round limit or a button)
            }
            prevLive = live; prevTakes = takes; bestPrev = bestNow;
            readers = readStep > 0 && !several ? live.filter((c) => peek.get(c).verdict === 'wait').map((c) => ({ c, n: readCount(base, c, H) })) : [];
        }
        } finally {
            queue.clear(); // the race has ended: its runs ahead are never read again
            unitH = hoursBefore;
            // The stage's own fields leave the shared progress object with the stage: the next, non-race stage (the confirmation) or message (a pick check) must not
            // carry the round, phase and counters of the race before it (progress.mjs copies them onto any row whose message has a round). The ended stage's row
            // already holds its last figures (endStage's report); its end mark (STAGE_END) stays, so the pick checks after it do not draw it running again.
            stageCtx = null; raceStage = null;
            if (lastRound?.race === raceAt) stageRounds.set(stage, before + lastRound.round);
            for (const k of STAGE_FIELDS) if (!STAGE_END.includes(k)) delete progress[k];
        }
    }
    // A dungeon's races have far more rows than long runs can be spent on, so one short run of every row comes first (loadoutparty.mjs LOOK) and only the best `keep` race: of every
    // player's own (poolOf), counted by unitOf. What ranks them is decided there as in a race (measureOf), by the last one kept. A row left out has no run of the race (`out` 'look');
    // `lookFigure` is what the look ranked it by. The looks' runs have the first look's own block of seeds. Resolves to the rows that go on, or null on a stop.
    async function looked(cands, base, { stage, keep, unitOf = (c) => c.id, poolOf = () => '' }) {
        const pools = Map.groupBy(cands, poolOf), asked = [...pools.values()].filter((list) => new Set(list.map(unitOf)).size > keep), h = PARTY_LOOK.hours, seed = seedsFor(1, lookOffset)[0];
        if (!asked.length) return cands;
        report({ stage, look: true, candidatesLeft: cands.length, runsDone: 0, runsPlanned: asked.reduce((a, l) => a + l.length, 0) });
        const ran = await ensure(asked.flat().map((c) => ({ ops: [...base, ...c.ops], seed, h, tag: 'look' })));
        delete progress.look;
        if (!ran) return null;
        const runOf = (c) => cpOf([...base, ...c.ops], seed, h), ranked = asked.map((list) => {
            const best = new Map();
            for (const c of list) { const r = runsOf([runOf(c)]), id = unitOf(c); if (!best.has(id) || best.get(id).wave < r.wave) best.set(id, r); }
            return { rows: [...best.values()], keep };
        });
        rankBy(measureOf(ownGoal, ranked));
        for (const list of asked) {
            for (const c of list) { const cp = runOf(c); c.lookFigure = goal === 'profit' ? (c.buyers ?? [c.player]).reduce((a, p) => a + lootOf(cp) / setups0.length - suppliesOf(cp, p), 0) : metric(cp); }
            const go = new Set();
            for (const c of [...list].sort((a, b) => b.lookFigure - a.lookFigure)) if (go.size < keep) go.add(unitOf(c));
            for (const c of list) if (!go.has(unitOf(c))) c.out = 'look';
        }
        const left = cands.filter((c) => c.out !== 'look');
        console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${stage}, short look by ${goal}: ${left.length} of ${cands.length} rows left after runs of ${h} h`);
        return left;
    }
    async function lookedRace(cands, base, stage, several) {
        const left = await looked(cands, base, { stage, keep: several.lookKeep ?? PARTY_LOOK.keep, unitOf: several.unitOf });
        return left && race(left, base, { stage, byPlayer: false, several, hours: RACE_HOURS, onEnd: () => publish(searchResult) });
    }
    // An object keyed by player name, rebuilt in the party's own order (the order of `players`; a key that is no player after them).
    const inParty = (obj) => Object.fromEntries(partyEntries(obj));
    const partyEntries = (obj) => { const at = (k) => { const i = players.indexOf(k); return i < 0 ? players.length : i; }; return Object.entries(obj || {}).sort((a, b) => at(a[0]) - at(b[0])); };
    // One player's entry of result.best: his items in slot order after the stage (a food with the readable text of its trigger, null
    // when it always fires), with the chosen filling's figures at its last stage; no figures and unchanged: true without one.
    // The trigger text of a food only when it differs from the player's own on the setup he came with (the default or his kept one is not repeated).
    const shownTrigger = (setup, i, item) => { const t = triggerText(effectiveTriggers(setup, item)), orig = setups0.find((x) => x.name === setup.name); return t !== null && (!orig || t !== slotTrigger(orig, i, item)) ? t : null; };
    // Each item carries its slot and `same: true` when it is the item (and, for a food, the trigger) the player has in that slot now: the panel
    // greys it, since the slot does not change. `emptySlots`: the slots that hold nothing now and after (the panel says "empty" there).
    const setupSlots = (kind, setup) => setup[kind === 'foods' ? 'food' : 'drinks']?.['/action_types/combat'] || [];
    const bestItems = (kind, setup) => {
        const orig = setups0.find((x) => x.name === setup.name);
        return setupSlots(kind, setup).map((x, i) => (x?.itemHrid ? { item: x.itemHrid, i } : null)).filter(Boolean)
            .map(({ item, i }) => { const trigger = kind === 'foods' ? shownTrigger(setup, i, item) : null; return { item, ...(kind === 'foods' ? { trigger } : {}), slot: i, ...(orig && setupSlots(kind, orig)[i]?.itemHrid === item && trigger === null ? { same: true } : {}) }; });
    };
    const emptySlots = (kind, setup) => setupSlots(kind, setup).map((x, i) => (x?.itemHrid ? -1 : i)).filter((i) => i >= 0);
    // The same entry while the stage still runs (soFar: true): each player's leader as the lock would take it (the best ranked of his live
    // leaders), with the figure and the range of its row in the round record, the data the rounds table shows (no second computation);
    // a leader with no figure from enough fresh runs yet (`own`) has its items and tooFew: true. The stage's end replaces it with bestEntry's.
    function liveBest(kind, base, rec, live) {
        const rowOf = new Map(rec.pools.flatMap((p) => p.leaders.map((r) => [r.id, r]))), out = {};
        for (const p of players) {
            const c = live.filter((x) => x.player === p).sort(rankFirst)[0], r = c && rowOf.get(c.id);
            if (!r) continue;
            const sp = applyOps(setups0, [...base, ...c.ops]).find((s) => s.name === p), items = bestItems(kind, sp);
            const figures = { readingSeeds: r.readingSeeds, ...(r.own ? { tooFew: true } : { gainPerUser: r.reading, low: r.low, high: r.high, ...(r.buyerNet === null ? {} : { buyerNet: r.buyerNet, netLow: r.netLow, netHigh: r.netHigh }) }) };
            // A leader without a clear gain (the buyer's gain range, the figure's otherwise, does not lie entirely above 0, or it has fewer than
            // --reading-min fresh runs, or the shared loot falls) is not a recommendation: the entry is the final's unchanged form (the player's current
            // items), flagged `unclear`, with the leader's items and figures kept as `candidate` for the panel's tooltip.
            const lo = r.buyerNet === null ? r.low : r.netLow;
            if (r.own || r.readingSeeds < readMin || r.status === 'loses' || !(Number.isFinite(lo) && lo > 0)) {
                const now = applyOps(setups0, base).find((s) => s.name === p);
                out[p] = { ...bestEntry(kind, now, null), soFar: true, unclear: true, ...(r.status === 'loses' ? { loses: true } : {}), candidate: items, ...figures };
                continue;
            }
            // `notFirst`: the pick (by the search's own runs) is not the first row of its pool's table (ordered by the fresh runs); the panel says so.
            const pool = rec.pools.find((q) => q.leaders.some((x) => x.id === r.id)), first = pool?.leaders.find((x) => x.status !== 'refuted');
            out[p] = { soFar: true, ...(first && first.id !== r.id ? { notFirst: true } : {}), items, empty: emptySlots(kind, sp), slots: setupSlots(kind, sp).length, ...figures };
        }
        return out;
    }
    function bestEntry(kind, setup, chosen, fresh, asIs = false) {
        const items = bestItems(kind, setup), empty = emptySlots(kind, setup), slots = setupSlots(kind, setup).length;
        if (!chosen) return { items, empty, slots, unchanged: true };
        const e = chosen.est, n = setups0.length;
        return { ...(asIs ? { acceptedAsIs: true } : {}), items, empty, slots, gain: e.gain, se: e.se, df: e.df, gainPerUser: e.gain / n, sePerUser: e.se / n, ...(e.net !== undefined ? { buyerNet: e.net, buyerNetSe: e.netSe, buyerNetDf: e.netDf } : {}), ...(e.own ? { ownSuppliesPerDay: e.own.gain } : {}), stage: e.stage, ...(fresh ? { fresh } : {}) };
    }

    // ---- Search ----
    const taken = []; // the steps as they were taken (oneperslot.mjs)
    let planRows = null; // the rows of the result as the steps stand, once the steps can come
    let searchResult = null; // the report search() builds, for a stop that comes inside its long work (breathe)
    async function search() {
        const result = { args: settings.argsText, goal, errorRule, baseMult, z: zMany, ...(level.sure !== null ? { sure: level.sure } : {}), stages: stages.map((s) => `${s.k}x${s.h}`), keep, budget, budgets, budgetSource, taxLabel: TAX_LABEL, players, partySize: setups0.length, options: { ...options, prices: settings.pricesKey, ...keyOptions, ...pricesMeta, levers: [...levers], maxPaybackDays: maxPayback, ...(dungeon ? { tokens } : {}), ...(levers.has('shrines') ? { shrineCap: shrineOpts.cap } : {}) }, setups: setups0, steps: [], singles: [], apart: [], overBudget: [], overPayback: [], dominated, otherStyle, skippedNoExport: [], notConfirmed: [], notBestInSlot: notBest, pickCheck: { seedsPerBlock: SURE_BLOCK, maxSeeds: checkMax, firstSeed: sureOffset + 1, minGainPct } };
        notConfirmedList = result.notConfirmed;
        searchResult = result;
        result.rounds = { firstSeeds: firstK, roundSeeds, unitHours: unitH, leaders: leadersK, pauseMult, coverage, readingStep: readStep, readingMin: readMin, nearRuns, lookRuns: look.runs, lookHours: look.hours, lockRule, confirmSeeds: finK, confirmHours: finH, maxRounds };
        let baseOps = [], spent = zeroSpend(budgets);
        // A search for profit where one finished run's keys cost more than its chests are worth is refused before any run (keysRefusal). Else a dungeon is
        // measured first: result.dungeon has its figures as the party stands, and a tier that often fails is not searched (refuse).
        if (dungeon) {
            const perRun = sim.runValue(options.zone, options.tier, { cowbells: options.cowbells === true }), pointless = keysRefusal(perRun, goal, tokens);
            if (pointless) { result.dungeon = { perRun }; return refuse(result, pointless); }
            report({ stage: 'dungeon' });
            if (!await ensure(req([], unitH, finK, 'base'))) return stop(result);
            result.dungeon = { ...dungeonFigures(pick([], unitH, finK).map((s) => cpOf([], s, unitH)), (df) => tMult(coverage, df)), coverage, failedLimit: FAILED_RUNS_LIMIT };
            const refused = refusalOf(result.dungeon, goal);
            if (refused) return refuse(result, refused);
            result.dungeon.failing = result.dungeon.failedShare.v > FAILED_RUNS_LIMIT; // the party does not pass this tier as it stands
            result.rankedBy = rankedBy;
            publish(result);
        }
        const kinds = ['foods', 'drinks'].filter((k) => levers.has(k)); // the ticked ones, foods first
        partsTracker = createParts({ stages, keep, candidates: null, maxSteps, kinds, loadouts: levers.has('loadout') ? players.length : 0, loadoutPlayers: players, loadoutFinal: finalOn, loadoutParty: partyOn, charms: charmStageOn, had: (stage) => stageRuns.of(stage) });
        result.best = { foods: {}, drinks: {} };
        result.endedByUser = endedByUser;
        result.endedBySkip = endedBySkip;
        result.endedByCap = endedByCap;
        result.baselineOps = [];
        // A failed pick check brings back what only the failed pick had put out (race fallBack): its entry in result.notConfirmed (the latest one with its
        // id, pushed when it failed), or in result.overPayback for one that pays back too late, lists them as `back` ([] when none came back).
        const markBack = (failed, back) => { const e = [...result.overPayback, ...result.notConfirmed].findLast((x) => x.id === failed.id); if (e) e.back = back.map((c) => ({ id: c.id, desc: c.desc })); }; // the next publish carries it
        if (kinds.length) {
            // STAGE F, then STAGE D: the foods and the drinks are decided first, whole fillings of every open slot, each against the
            // baseline so far; all players' choices together are the baseline the rest of the search is measured on. Only the ticked kinds
            // run; an unticked one stays as the setup has it.
            for (const kind of kinds) {
                if (kind === 'foods') { report({ stage: 'need' }); needStore = await needBase(); } // the foods are built from the party's measured need
                const setupsNow = applyOps(setups0, baseOps);
                const fc = await candsOfAll((p) => (kind === 'foods' ? foodStageCands(setupsNow, p) : drinkStageCands(setupsNow, p)));
                const flag = kind === 'foods' ? 'food' : 'drink';
                const refute = (c, p) => { // a leader that failed the pick check on its reading seeds leaves the race (as a failed pick does today)
                    result.notConfirmed.push({ ...row(c), step: null, kind: flag, fresh: p.fresh, ...checkOf(p.fresh, p.ending), inRace: true }); // inRace: left out by the pick check on the race's reading seeds (no run of its own), not by a confirmation
                    console.log(`${kind}: ${c.desc} not confirmed on fresh seeds (${p.fresh.seeds} per arm), left out`);
                };
                // Each round the report shows the current best of the stage (soFar), the same data as the rounds table.
                const onRound = (rec, live) => { result.best[kind] = inParty({ ...result.best[kind], ...liveBest(kind, baseOps, rec, live) }); publish(result); };
                // Each player's locked filling (his leader whose reading seeds passed the pick check) is confirmed on fresh seeds, in party order,
                // each alone against the stage's start (not the earlier players' confirmed fillings); the runs are the reading seeds, already
                // in the cache. None locked, and none at the run limit that passes that check, leaves him unchanged (confirmFillings in sure.mjs). A filling that fails its check reopens its player's race
                // (race reopenFor: what only it had put out comes back) on the same start, with only the players whose filling failed, until each one's
                // pick passes or none is left; a player with a confirmed filling is not reopened. baseOps then holds every confirmed filling, in party order.
                const start = baseOps, chosen = {}, freshOf = {}, asIs = new Set(), reopenFor = [];
                let open = dungeon ? await looked(fc, start, { stage: kind, keep: fillKeep, poolOf: (c) => c.player }) : fc;
                if (!open) return stop(result);
                const racing = open;
                for (;;) {
                    const res = await race(open, start, { stage: kind, byPlayer: true, onRefute: refute, onRound, onEnd: () => publish(result), onBack: markBack, reopenFor: reopenFor.splice(0), withLook: kind === 'drinks', ...(dungeon ? { hours: RACE_HOURS } : {}) });
                    if (!res) return stop(result);
                    // A player whose race ended with nothing standing, only fillings stopped at the run limit: the best of them is checked in the place of a pick (nearpick.mjs), once. A Skip leaves him as he is.
                    const atLimit = new Set(res.skipped ? [] : players.filter((p) => !res.locked.has(p)).map((p) => nearPickOf(open.filter((c) => c.player === p), rankFirst)).filter(Boolean));
                    const fpool = [...res.locked.values(), ...atLimit];
                    // A pick the user accepted with "Accept current winner" is taken as it is: no check, not counted among the checks.
                    for (const c of res.accepted) asIs.add(c);
                    const checkers = players.filter((p) => fpool.some((c) => c.player === p && !asIs.has(c))); // the players with a pick to check, in party order (confirmFillings checks them in this order)
                    // The first block of every player's check is planned before the first one starts, so the row's total is the whole first-block total from the start (the stage's
                    // start arm is shared); only an extension (a pick between z/2 and z errors) adds runs, and that is not known before the readings.
                    for (const p of checkers) planSure(sureReqs(start, fpool.find((c) => c.player === p), SURE_BLOCK, fin.h));
                    const got = await confirmFillings(players, fpool, start, async (ops, c) => {
                        const r = await confirmPick(ops, c, fin, kind, { index: checkers.indexOf(c.player) + 1, of: checkers.length });
                        return r && atLimit.has(c) ? nearChecked(c, r, kind) : r;
                    }, ({ cand, fresh, ending }) => {
                        if (atLimit.has(cand)) return; // it stays listed as about at the limit: no left-out list, and its race is not raced again
                        result.notConfirmed.push({ ...row(cand), step: null, kind: flag, fresh, ...checkOf(fresh, ending) });
                        console.log(`${kind}: ${cand.desc} not confirmed on fresh seeds (${fresh.seeds} per arm), left out`);
                        reopenFor.push(cand);
                    }, () => true, (c) => asIs.has(c));
                    if (!got) return stop(result);
                    Object.assign(chosen, got.chosen); Object.assign(freshOf, got.fresh);
                    if (!reopenFor.length) break;
                    const again = new Set(reopenFor.map((c) => c.player));
                    open = racing.filter((c) => again.has(c.player));
                }
                checkOff(); // every pick of the stage is taken or left out
                baseOps = [...start, ...players.flatMap((p) => chosen[p]?.ops ?? [])];
                const after = applyOps(setups0, baseOps);
                for (const p of players) result.best[kind][p] = bestEntry(kind, after.find((s) => s.name === p), chosen[p], freshOf[p], !!chosen[p] && asIs.has(chosen[p]));
                result.singles.push(...fc.filter((c) => c.est).map((c) => ({ ...row(c), stage: flag, hiddenFood: true }))); // a candidate with no estimate (a Skip pressed before the first round finished) has no row
                console.log(`${kind}: ${players.map((p) => `${p} ${chosen[p] ? chosen[p].desc.slice(p.length + 1) : 'unchanged'}`).join('; ')}`);
                result.baselineOps = baseOps;
                result.drinkPruning = drinkStats;
                publish(result); // snapshot 1 (foods) and 2 (drinks)
            }
        }
        // STAGE L, the loadout search (loadoutsearch.mjs): the best few whole ability sets of each character, the others held, on the baseline after foods and
        // drinks. result.loadout holds them; nothing is bought here (their final check comes with the books stage, below).
        if (levers.has('loadout')) {
            result.loadout = {};
            const setupsL = applyOps(setups0, baseOps), learnedOf = (p) => exportFor(p)?.learnedAbilities ?? null;
            // One ability's mean hit and heal for its trigger value, kept in <out>/loadout-inputs.json as need.json is. `on`: what the party holds on top of the baseline.
            const measureOn = (p, on = []) => async (run) => {
                const kept = (await runStore.readAux('loadout-inputs.json')) ?? {}, id = [keyOf([...baseOps, ...on, ...run.ops]), p, run.ability, MEASURE.seeds.join(','), MEASURE.hours].join('|');
                if (kept[id]) return kept[id];
                report({ stage: 'loadout inputs', candidatesLeft: 0 });
                const m = await measureAbility({ ...options, setups: applyOps(setupsL, [...on, ...run.ops]), name: p, ability: run.ability, ...MEASURE, breathe });
                await runStore.writeAux('loadout-inputs.json', { ...kept, [id]: m });
                return m;
            };
            // Every loadout tried and what beat it, in <out>/loadouts.json: up to thousands of rows, so not in the result.
            const saveOf = (p) => async (stage, rows, kept) => { progress.loadoutKept = { ...progress.loadoutKept, [stage]: kept }; await runStore.writeAux('loadouts.json', { ...((await runStore.readAux('loadouts.json')) ?? {}), [stage]: { player: p, rows } }); };
            const log = (s) => console.log(s);
            if (partyOn) { // a dungeon: the whole party, its auras first (loadoutparty.mjs)
                const got = await searchParty({ setups: setupsL, players, items: itemDetailMap, monsters: loadoutMonsters, learnedOf, rule: { ...loadoutRule, keep: Math.min(loadoutRule.keep, PARTY_KEEP) }, apply: applyOps, measureOn, saveOf, log,
                    raceOn: (on) => (cands, stage, several) => lookedRace(cands, [...baseOps, ...on], stage, several),
                    onPlayer: (p, so) => { result.auras = so.auras; result.loadout = { ...so.loadout }; publish(result); } });
                if (!got) return stop(result);
                Object.assign(result, got);
            } else for (const [i, p] of players.entries()) {
                const got = await searchLoadout({ setups: setupsL, player: p, index: i + 1, items: itemDetailMap, monsters: loadoutMonsters, learned: learnedOf(p), rule: loadoutRule, log, measure: measureOn(p), save: saveOf(p),
                    race: (cands, stage, several) => race(cands, baseOps, { stage, byPlayer: false, several, onEnd: () => publish(result) }) });
                if (!got) return stop(result);
                result.loadout[p] = got;
                if (!got.best.length) partsTracker.noFinal(i + 1);
                publish(result);
            }
        }
        // A dungeon's final check: the party's new loadouts at the characters' real levels, chosen together and confirmed as one change, the first step of the plan.
        const partyStep = partyOn ? await checkParty(result, baseOps) : null;
        if (partyStep === false) return stop(result);
        const partyOps = partyStep ? setOps(partyStep.set) : [], onParty = [...baseOps, ...partyOps]; // what the stages before that step is taken build on
        if (partyOn) rankFor(onParty);
        // STAGE B, the books stage (the private design's section 10): every held ability's books and every switch to a not-learned ability,
        // each measured once against this start (the baseline after foods and drinks) by the measuring loop and the break-even rule
        // (books.mjs). The rows go to result.books; the greedy steps below merge them into the plan by payback (placement B:
        // bookPool). Its states run on the pick check's seeds (sureSeeds), first block at --books-first-hours.
        // STAGE C, the loadouts' final check (loadoutfinal.mjs), follows it for each character: the loadouts stage L kept, at the character's real levels with
        // the books worth buying, against the same start and on the same seeds; it takes from the books stage what each held ability gives and how fast it
        // grows. Its rows go to result.loadout[<player>].final, and the merge below buys the best of them as one step.
        result.books = []; result.booksApart = [];
        const bookChecks = new Map(); // a books row -> its change as confirmRow takes it, and `confirm`
        const bookWithin = new Map(); // a books row -> (canPay(cost)) => the row and its check at the levels that budget pays for (books.mjs `within`)
        const loadoutPlans = new Map(); // player -> { rows, shown (the rows as the result has them), owned, held, xpNow, undone, step }
        if (booksOn && goal === 'profit') { // (books pay by profit only: a party that still fails has none to pay them with)
            const startOps = onParty, setupsB = applyOps(setups0, startOps), n = setups0.length;
            const q = (cp, p) => lootOf(cp) / n - suppliesOf(cp, p); // the buyer's net of one run (buyer.mjs)
            for (const [pi, p] of players.entries()) {
                if (!BOOK_LEVERS.some((l) => levers.has(l)) && !result.loadout[p]?.best.length) continue; // no loadout to check and no books asked for: nothing here is read
                // The runs of a list of states [{ ops, k, h }], each with the start's on the same seeds; null on a stop.
                const buySeeds = (k) => seedsFor(k, buyOffset);
                const runStates = async (list, stage, seedsOf = sureSeeds) => {
                    if (stage) report({ stage, candidatesLeft: 0, checking: p });
                    return await ensure(list.flatMap(({ ops, k, h }) => seedsOf(k).flatMap((seed) => [{ ops: startOps, seed, h, tag: 'books' }, { ops: [...startOps, ...ops], seed, h, tag: 'books' }]))) === true ? true : null;
                };
                const finalStage = `loadout final ${pi + 1}`, booksStage = BOOK_LEVERS.some((l) => levers.has(l)) ? 'books' : finalStage;
                const measureBy = (run, seedsOf = sureSeeds) => async (ops, k, h) => {
                    if (!await run({ ops, k, h })) return null;
                    const vOps = [...startOps, ...ops], seeds = seedsOf(k), samples = {}, usesAll = [];
                    for (const s of seeds) { const v = cpOf(vOps, s, h); samples[s] = q(v, p) - q(cpOf(startOps, s, h), p); usesAll.push(v.players?.[p]?.abilityUsesPerDay); }
                    return { samples, uses: meanUses(usesAll) };
                };
                const measure = measureBy((state) => runStates([state], booksStage));
                // A switch needs the player's learned abilities (the export): without them no switch row is made, and the player is listed as skipped.
                const learned = Array.isArray(exportFor(p)?.learnedAbilities) ? exportFor(p).learnedAbilities : null;
                if (levers.has('books') && !learned) skipNoExport('books', p);
                const got = await booksForPlayer({ player: p, setup: setupsB.find((x) => x.name === p), learned, buy: (h) => pricer.buy(h, 0).cost, limit: payLimit, measure, firstHours: booksFirstH, fullHours: fin.h, margin: z, max: checkMax, switches: levers.has('books') && !finalOn && !partyOn, gainsOfAll: finalOn }); // (a switch is a part of the loadout search)
                if (!got) return stop(result);
                const rows = levers.has('abilitylevels') ? got.rows : got.rows.filter((r) => r.kind === 'switch');
                const apart = got.apart.filter((r) => levers.has(r.kind === 'switch' ? 'books' : 'abilitylevels'));
                for (const r of [...rows, ...apart]) r.desc = bookDesc(r);
                result.books.push(...rows); result.booksApart.push(...apart);
                for (const r of rows) console.log(`books: ${bookRowText(r)}`);
                const confirmWith = (floor) => (row) => confirmRow(row, { measure: measureBy((state) => runStates([state], null, buySeeds), buySeeds), limit: payLimit, floor, block: SURE_BLOCK, max: checkMax, hours: fin.h, margin: z });
                for (const [r, check] of got.checks) bookChecks.set(r, Object.assign(check, { confirm: confirmWith(0) })); // (floor 0: books have no "too small to matter" rule)
                for (const [r, fit] of got.within) bookWithin.set(r, fit);
                if (finalOn && result.loadout[p].best.length) {
                    const setup = setupsB.find((x) => x.name === p), owned = ownedAbilities(setups0.find((x) => x.name === p), learned), first = precisions({ firstHours: booksFirstH, fullHours: fin.h })[0];
                    const floor = barsFrom(sureSeeds(first.k).map((s) => cpOf(startOps, s, first.h)), { players: [p], n, goal, metric, fraction: minGainPct / 100 }).get(p);
                    const checked = await finalCheck({ player: p, setup, best: result.loadout[p].best, owned, listed: !!learned, held: got.held, buy: (h) => pricer.buy(h, 0).cost, affordable: (cost) => affordable({ player: p, cost }, budgets, null), limit: payLimit, floor,
                        measure: measureBy(batched((list) => runStates(list, finalStage))), schedule: precisions({ firstHours: booksFirstH, fullHours: fin.h, max: checkMax }), margin: z,
                        onRows: (list) => partRound(finalStage, [{ key: p + ':levels', rows: loadoutFigures(list.map((r) => loadoutRowOf(p, r)), loadoutDesc) }]) });
                    if (!checked) return stop(result);
                    const shown = checked.map((r) => loadoutRowOf(p, r));
                    result.loadout[p].final = shown;
                    loadoutPlans.set(p, { rows: checked, shown, owned, held: got.held, xpNow: {}, undone: 0, step: null,
                        confirm: confirmWith(floor) });
                    for (const r of shown) console.log(`loadout: ${loadoutRowText(r)}`);
                }
                publish(result);
            }
        }
        // STAGE M, the charms (charms.mjs): per player one charm at most, by the levels it brings against the same start. Its row goes to result.charms and into the merge below.
        result.charms = []; result.charmsApart = []; result.skillGains = {};
        const mooUnder = new Map(); // player -> (charm) => the week of MooPass once that charm is in the plan, { row, check }
        const charmAgain = new Map(); // player -> (affordable) => the charm to take in place of one the budget no longer pays for, its row in result.charms; null: none fits
        if (charmStageOn && goal === 'profit') {
            const startOps = onParty, setupsB = applyOps(setups0, startOps), n = setups0.length, q = (cp, p) => lootOf(cp) / n - suppliesOf(cp, p);
            for (const p of players) {
                const setup = setupsB.find((x) => x.name === p), worn = slotItem(setupsB, p, 'charm'), per = (c) => xpPerBase(c ? applyOps([setup], [{ op: 'equip', player: p, slot: 'charm', item: c.item, level: c.level }])[0] : setup);
                const measureOn = (seedsOf, stage) => { const run = batched(async (list) => {
                    if (stage) report({ stage, candidatesLeft: 0, checking: p });
                    return await ensure(list.flatMap(({ ops, k, h }) => seedsOf(k).flatMap((seed) => [{ ops: startOps, seed, h, tag: 'charms' }, { ops: [...startOps, ...ops], seed, h, tag: 'charms' }]))) === true ? true : null;
                }); return async (ops, k, h) => {
                    if (!await run({ ops, k, h })) return null;
                    const vOps = [...startOps, ...ops], seeds = seedsOf(k);
                    return { samples: Object.fromEntries(seeds.map((s) => [s, q(cpOf(vOps, s, h), p) - q(cpOf(startOps, s, h), p)])), xp: ratesOf(seeds.map((s) => cpOf(vOps, s, h)), p) };
                }; };
                const cands = charmCands({ setup, skills: ['main_hand', 'two_hand'].some((h) => slotItem(setupsB, p, h)) ? trainedSkills(setup, itemDetailMap, combatStyleDetailMap) : [], items: itemDetailMap, per, levelsOf: (h) => pricer.listedLevels(h), owned: levers.has('owned') ? exportFor(p)?.inventory ?? [] : [],
                    price: (item, level) => pricer.swap(worn?.itemHrid ?? null, worn?.enhancementLevel ?? 0, item, level) });
                // A week of MooPass, unless the party already fights with it: bags of Cowbells at the ask, and its XP by what the skills' levels are worth (moopass.mjs).
                const mode = exportFor(p)?.gameMode ?? setup.gameMode, offer = options.moopass ? null : mooOffer({ mode, ask: pricer.buy(MOOPASS.bag, 0).cost, affordable: (cost) => affordable({ player: p, cost: { cost } }, budgets, null) });
                const moo = offer && !offer.why ? { cost: offer.cost, wisdom: wisdomOf(setup, options) } : null;
                const got = await charmsForPlayer({ player: p, setup, cands, per, xpNow: skillXpNow(setup, exportFor(p)?.skillXp), limit: payLimit, measure: measureOn(sureSeeds, 'charms'), firstHours: booksFirstH, fullHours: fin.h, margin: z, max: checkMax, affordable: (cost) => affordable({ player: p, cost: { cost } }, budgets, null), moo });
                if (!got) return stop(result);
                const from = worn ? { item: worn.itemHrid, level: worn.enhancementLevel } : null, named = (r) => Object.assign(r, { from, desc: `${p} charm ${worn ? `${short(worn.itemHrid)} +${worn.enhancementLevel}` : 'empty'} -> ${short(r.item)} +${r.level}` });
                got.others.forEach(named);
                result.skillGains[p] = got.gains; result.charmsApart.push(...got.others);
                const checked = (row, check) => bookChecks.set(row, Object.assign(check, { confirm: (check) => confirmCharm(check, { measure: measureOn((k) => seedsFor(k, buyOffset), null), limit: payLimit, block: SURE_BLOCK, max: checkMax, hours: booksFirstH, margin: z }) }));
                const keep = ({ row, check }) => {
                    result.charms.push(named(row));
                    checked(row, check);
                    console.log(`charms: ${row.desc}, cost ${fmt(row.cost)}, payback ${paybackWords(row.payback)}`);
                    return row;
                };
                if (got.row) keep(got);
                if (offer?.why) result.charmsApart.push({ kind: 'moopass', player: p, slot: 'moopass', desc: `${p} MooPass ${MOOPASS.days} days`, cost: offer.cost, sum: null, payback: null, skills: [], notTaken: offer.why });
                const week = got.moo(null);
                if (week) {
                    if (!mode) week.row.kindUnknown = true;
                    result.charms.push(week.row); checked(week.row, week.check);
                    mooUnder.set(p, (charm) => { const { row, check } = got.moo(charm); checked(week.row, check); for (const k of ['sumErr', 'paybackLow', 'paybackHigh', 'measured']) delete week.row[k]; return Object.assign(week.row, row); }); // (what a check read under the old charm no longer stands)
                    console.log(`moopass: ${week.row.desc}, cost ${fmt(week.row.cost)}, payback ${paybackWords(week.row.payback)}`);
                }
                if (got.row) charmAgain.set(p, (fits) => {
                    const next = got.again(fits);
                    if (next) result.charmsApart = result.charmsApart.filter((r) => r.player !== p || r.item !== next.row.item || r.level !== next.row.level); // (it was listed as left out)
                    return next && keep(next);
                });
            }
            publish(result);
        }
        if (levers.has('triggers')) { report({ stage: 'probe' }); probeStore = await probeBase(onParty); }
        const setupsBase = applyOps(setups0, onParty);
        let cands = await candsOfAll((p) => allCandidates(setupsBase, p));
        if (onlyCands) cands = cands.filter((c) => onlyCands.includes(c.id));
        result.apart = cands.filter((c) => !c.cost.known).map((c) => ({ id: c.id, player: c.player, kind: c.kind, desc: c.desc, note: c.cost.note }));
        // Priced but over its own player's budget: listed in their own group, never ranked (so a result with no steps says why).
        result.overBudget = cands.filter((c) => c.cost.known && !affordable(c, budgets, null)).map((c) => ({ id: c.id, player: c.player, kind: c.kind, desc: c.desc, cost: c.cost.cost, ...(c.cost.costBound ? { costBound: c.cost.costBound } : {}), ...priceFields(c.cost) }));
        cands = cands.filter((c) => c.cost.known && affordable(c, budgets, null)); // each within its own player's budget
        // Monotone levers first (3.2 item 1), then the rest; screen then halving.
        cands.sort((a, b) => (b.monotone - a.monotone));
        result.candidates = cands.length;
        result.candidateList = cands.map((c) => ({ id: c.id, player: c.player, kind: c.kind, ops: c.ops, desc: c.desc, cost: c.cost.cost, path: c.cost.path, note: c.cost.note || "", ...(c.cost.split ? { shrineSplit: c.cost.split } : {}) }));
        publish(result); // snapshot 3: the candidates are priced (over-budget list, unknown costs, skipped swaps, the count)
        console.log(`${nOf(cands.length, 'candidate')} within budget, ${result.overBudget.length} priced over budget and ${result.apart.length} with unknown cost listed apart; ${nOf(dominated.length, 'swap')} skipped (no better on any stat), ${nOf(otherStyle.length, 'swap')} skipped (only another style's bonuses)`);

        // The rest of the search runs on the baseline (baseOps: the chosen foods and drinks): a race of every candidate (rounds, two
        // pools, K leaders each) until a pick locks, then the pick joins the baseline and the race goes on from the new baseline.
        partsTracker.setCandidates(cands.length);
        result.timeOnly = cands.filter((c) => c.timeOnly); // time-only levers (skill levels) are shown, never bought
        let cur = cands, singlesDone = false;
        const dead = new Set(); // ids of picks that failed their check (not those that only pay back too late): never tried again
        const reopenFor = []; // a pick that failed its check after its lock: the next race on the same base reopens its pool (race fallBack)
        // A step's pick its check left out, in the race or after its lock (the one path). One that only pays back past the limit ('slow') is listed once by id
        // in result.overPayback with its days and may be tried again after a later step, which can change what it earns; any other is not confirmed
        // (result.notConfirmed) and never tried again. `orig`: the race's candidate a refined pick came from.
        const refusePick = (c, orig, { fresh, ending }, mark = {}) => {
            if (ending === 'slow') {
                if (!result.overPayback.some((x) => x.id === c.id)) result.overPayback.push({ ...row(c), paybackDays: paybackDays(c.cost.cost, fresh.buyerNet) });
            } else {
                dead.add(orig.id);
                result.overPayback = result.overPayback.filter((x) => x.id !== c.id); // refused as too late at an earlier step: listed once, by its last refusal
                result.notConfirmed.push({ ...row(c), step: step + 1, fresh, ...checkOf(fresh, ending), ...mark });
            }
            console.log(`step ${step + 1}: ${c.desc} ${ending === 'slow' ? 'pays back past the limit' : 'not confirmed'} on fresh seeds (${fresh.seeds} per arm), left out`);
        };
        // Sets accepted together whose check failed, by member ids, per base (keyOf): not offered again in that race (it restarts on the same base and
        // replays its stored rounds); no member is refuted.
        const failedSets = new Map(), failedAt = (ops) => { const k = keyOf(ops); if (!failedSets.has(k)) failedSets.set(k, new Set()); return failedSets.get(k); };
        // Greedy stacking on the race's winners.
        // The chain guard (pools.mjs dropChainStates): no candidate may lead back to a state the search has already been in.
        const chain = new Set([keyOf([]), keyOf(baseOps)]);
        const guard = (list) => { const { kept, dropped } = dropChainStates(list, baseOps, keyOf, chain); if (dropped.length) console.log(`  ${dropped.length} candidate(s) lead back to a state already in the chain, dropped: ${dropped.map((c) => c.id).join(', ')}`); return kept; };
        // The trigger refinement (refine.mjs): the owner's local candidates against the chain with the trigger as it stands, never to a state
        // the search has been in (the chain) or the refinement has been in.
        const visitedFor = (c) => new Set([...chain, keyOf([...baseOps, ...c.ops])]);
        const refineAt = (chainOps, c, fin, visited) => refineTrigger(c, {
            locals: (cur) => {
                const at = [...chainOps, ...cur.ops];
                const all = localCands(applyOps(setups0, at).find((x) => x.name === c.player), c.player, probeStore, c.owner);
                const { kept, dropped } = dropChainStates(all, at, keyOf, visited);
                if (dropped.length) console.log(`  ${dropped.length} refinement(s) of ${c.owner.split('/').pop()} lead back to a state already visited, dropped`);
                return kept;
            },
            judge: async (cur, list) => {
                const at = [...chainOps, ...cur.ops];
                if (!await ensure([...req(at, fin.h, fin.k * baseMult, 'base'), ...list.flatMap((l) => reqPair(at, [...at, ...l.ops], fin.h, fin.k, 'variant'))])) return null;
                for (const l of list) l.est = estimate(at, l, fin, fin.k * baseMult);
                return list;
            },
            rank,
            join: (cur, next) => { visited.add(keyOf([...chainOps, ...next.ops])); return { ...next, desc: joinTriggerDesc(cur.desc, next.desc), est: undefined, history: undefined }; },
        });
        // A step joins the chain (one path for a lone pick and a set accepted together): every member is paid and joins the base; a set is one step whose
        // row is the members joined (" + "), their summed cost and the set's fresh reading, with `members` (each one's marginal: the set against the set
        // without it, on the same seeds). The race restarts on the new base with the survivors, rebuilt from the new setup (a survivor whose change no
        // longer applies drops out): a place the step changed (an equipment slot, a room, a shrine, the ability order) gets every change of its REBUILT kinds from
        // the new setup, the next level included; the other changes keep only their survivors, so a loadout step does not re-add dozens. `orig`: the race's candidate a refined pick came from.
        // THE MERGE (the private design's section 10, placement B): each round, the books or switch row not yet taken with the shortest payback
        // is compared with the race's pick, and the shorter payback is taken; a taken row is bought through takeStep (its levels join the base,
        // its cost leaves its player's budget) and the race runs again on top of it. Both paybacks come from payback() (books.mjs for a row,
        // paybackDays, its no-lead case, for a race pick). Known weak point (result.md and docs/codebase/payback.md say it): a race pick's
        // payback is measured on top of the plan so far, a row's against the baseline, and only a row's settled-in levels are bought. A row
        // whose levels do not pay back inside the Payback limit (or the 5-year horizon) is never taken.
        const horizon = askedLimit; // the user's limit, or the 5-year horizon
        const bookPick = (r) => ({
            id: `${r.kind}:${r.player}:${r.slot}:${short(r.ability)}:${r.to}`, kind: r.kind === 'switch' ? 'switch' : 'books', player: r.player, ops: r.ops, groups: [`${r.player}:ability${r.slot}`], monotone: false,
            desc: bookDesc(r), cost: { cost: r.cost, known: true, path: '', ...(r.costBound ? { costBound: r.costBound } : {}) },
            est: { gain: r.gain, se: r.gainSe, df: r.seeds - 1, net: r.gain, netSe: r.gainSe, netDf: r.seeds - 1, payback: r.payback, accepted: true, stage: 'books' }, book: r });
        const bookPool = result.books.filter((r) => r.ops && r.payback != null && r.payback <= horizon).map(bookPick);
        const bookAt = (b, at) => ({ ops: b.book.ops.map((o) => ({ ...o, index: at })), groups: [`${b.player}:ability${at}`] }); // the slot its ability is in now
        // (a charm's row goes the same way: measured once against the baseline, checked on fresh seeds, bought when its payback is the shortest)
        const ONLY_XP = new Set(['charm', 'moopass']); // no gain on the day bought: their gain comes with the levels
        const xpPick = (r, id) => ({ id: `${r.player}:${id}`, kind: r.kind, player: r.player, slot: r.slot, ops: r.ops, groups: [`${r.player}:${r.slot}`], monotone: false, desc: r.desc, cost: { cost: r.cost, known: true, path: r.path, note: r.note },
            est: { gain: 0, se: 0, df: 1, net: 0, netSe: 0, netDf: 1, payback: r.payback, accepted: true, stage: 'charms' }, book: r });
        const charmPick = (r) => xpPick(r, `charm=${short(r.item)}+${r.level}`);
        // (a week of MooPass too; one that does not pay back stays in the pool, closed, since a charm in the plan may change that)
        const mooPick = (r) => xpPick(r, 'moopass');
        const mooFits = (r) => { if (r.payback !== null) delete r.notTaken; else r.notTaken = 'noPayback'; };
        result.charms.filter((r) => r.kind === 'moopass').forEach(mooFits);
        bookPool.push(...result.charms.map((r) => (r.kind === 'moopass' ? mooPick(r) : charmPick(r))));
        // What the budget left no longer pays for gives its place to the best that fits, by the gains already measured: a charm to another charm, books to fewer levels of the same
        // ability (and back to more, should a later step free Coin). Books of which nothing fits stay as they were, too dear to be offered.
        const fitRows = () => {
            for (const b of bookPool.filter((x) => bookWithin.has(x.book) && !x.book.step && !x.book.notTaken)) {
                const within = bookWithin.get(b.book), { row, check } = within((cost) => affordable({ player: b.player, cost: { cost } }, budgets, spent)) ?? within(() => true);
                if (row.to === b.book.to) continue;
                delete b.book.byBudget; delete b.book.gainDf;
                Object.assign(b.book, row, { desc: bookDesc(row) });
                Object.assign(bookChecks.get(b.book), check, { confirmed: false });
                Object.assign(b, bookPick(b.book), b.at === undefined ? {} : bookAt(b, b.at));
            }
            for (const b of bookPool.filter((x) => x.kind === 'charm' && !x.book.step && !x.book.notTaken && !affordable(x, budgets, spent))) {
                b.book.notTaken = 'overBudget';
                const r = charmAgain.get(b.player)((cost) => affordable({ player: b.player, cost: { cost } }, budgets, spent));
                if (r) bookPool.push(charmPick(r));
            }
        };
        // A character's checked loadout, the one to buy on the plan as it stands (loadoutfinal.mjs loadoutNow: priced again after every step, on what is left of
        // the budget): one step, and the last change to that character's abilities. null: none, or one is in the plan.
        const bookPrice = (h) => pricer.buy(h, 0).cost;
        const aurasBeside = (p, setupsNow) => new Set(setupsNow.filter((s) => s.name !== p).flatMap((s) => (s.abilities || []).map((a) => a?.abilityHrid)).filter((h) => h && isAura(abilityDetailMap[h])));
        const loadoutRow = (p, setupsNow) => {
            const plan = loadoutPlans.get(p);
            if (!plan || plan.step) return null;
            const taken = aurasBeside(p, setupsNow), abilities = setupsNow.find((s) => s.name === p).abilities;
            // (each at the levels the budget left pays for)
            rowsWithin(plan.rows, (loadout) => affordable({ player: p, cost: booksChange(abilities, loadout, plan.owned, bookPrice) }, budgets, spent)).forEach((r, i) => {
                if (r !== plan.rows[i]) { plan.rows[i] = r; Object.assign(plan.shown[i], loadoutRowOf(p, r)); }
            });
            const now = loadoutNow(plan.rows, { owned: plan.owned, buy: bookPrice, limit: horizon, abilities, xpNow: plan.xpNow, undone: plan.undone, taken, affordable: (cost) => affordable({ player: p, cost }, budgets, spent) });
            if (!now) return null;
            const gain = now.row.gain - plan.undone, shown = plan.shown[plan.rows.indexOf(now.row)];
            return { id: `${now.row.id}@${now.row.levels.map((l) => l.to).join(',')}`, kind: 'loadout', player: p, ops: now.row.ops, monotone: false, desc: loadoutDesc(shown), cost: now.cost, loadout: shown,
                groups: [...[0, 1, 2, 3, 4].map((i) => `${p}:ability${i}`), ...now.row.levels.map((l) => `${p}:trigger:${l.ability}`)], est: { gain, se: now.row.gainSe, df: now.row.seeds - 1, net: gain, netSe: now.row.gainSe, netDf: now.row.seeds - 1, payback: now.payback, accepted: true, stage: 'loadout' } };
        };
        // The book rows and the loadouts the plan can still buy, the shortest payback first.
        const openRows = () => {
            fitRows();
            const setupsNow = loadoutPlans.size ? applyOps(setups0, baseOps) : [];
            return [...bookPool.filter((b) => !b.book.step && !b.book.notTaken && affordable(b, budgets, spent)), ...[...loadoutPlans.keys()].map((p) => loadoutRow(p, setupsNow)).filter(Boolean)].sort((a, b) => a.est.payback - b.est.payback);
        };
        const nextRow = () => openRows()[0] ?? null;
        fitRows();
        // The rows not yet taken that their player's budget can pay, as rows of the race's paid pool (status 'books'): the rounds table and its chart
        // list them by payback beside the race's own changes, the order the merge buys in. Display only: the race reads none of them. Their figure is
        // the buyer's gain on the day bought (measured once, not run again), its range the errors of the check; no party figure (the books stage measures the buyer's).
        const bookRows = (key) => (key !== 'paid' ? [] : openRows().filter((b) => b.cost.cost > 0).map((b) => ({ b, of: b.book ?? b.loadout })).map(({ b, of }, i) => ({
            id: b.id, built: -1 - i, player: b.player, desc: b.desc, change: null, cost: b.cost.cost, seeds: of.seeds, readingSeeds: of.seeds, searchHours: null, readHours: null, hours: null,
            tooFew: false, few: false, status: 'books', screen: b.est.net, reading: null, low: null, high: null, buyerNet: b.est.net, ...((m) => ({ netLow: m === null ? null : b.est.net - m, netHigh: m === null ? null : b.est.net + m }))(halfWidth(b.est.netSe, b.est.netDf, coverage)),
            payback: b.est.payback, paybackLow: null, paybackHigh: null, ...(b.book ? { book: { mark: b.book.mark, knee: b.book.knee, to: b.book.to, upTo: b.book.upTo } } : { loadout: true }) })));
        const pickPayback = (list) => { const cost = list.reduce((a, m) => a + m.cost.cost, 0); return cost <= 0 ? 0 : paybackDays(cost, list.reduce((a, m) => a + (m.est?.net ?? 0), 0)) ?? Infinity; };
        // One row per slot (oneperslot.mjs): what the result shows and applies. `taken`: the steps as they were taken; `readAgain`: the readings of the rows
        // whose setup underneath is not the one they were measured on, made once, before the confirmation. The search itself reads neither.
        const readAgain = new Map(), memberOf = (m, reading) => ({ id: m.id, desc: m.desc, player: m.player, kind: m.kind, owner: m.owner, ops: m.ops, cost: m.cost.cost, spend: spendOf(m), costPath: m.cost.path, note: m.cost.note || '', ...(m.cost.costBound ? { costBound: m.cost.costBound } : {}), ...(m.cost.split ? { shrineSplit: m.cost.split } : {}), reading });
        const estReading = (m) => ({ gain: m.est.gain, se: m.est.se, df: m.est.df, ...(m.est.net !== undefined ? { buyerNet: m.est.net, buyerNetSe: m.est.netSe, buyerNetDf: m.est.netDf } : {}) });
        planRows = () => {
            const start = result.baselineOps ?? [], rows = rowsOf(taken, applyOps(setups0, start), applyOps), under = [];
            let ops = start;
            for (const r of rows) { under.push(ops); ops = [...ops, ...rowOps(r)]; }
            // A books or loadout row was measured against the start, not on top of the rows before it: never stale.
            const stale = rows.map((r, i) => r.merged || taken[r.step].by !== goal || // (read by another measure than the result's)
                (!result.steps[r.step].book && !result.steps[r.step].loadout && keyOf(under[i]) !== keyOf(taken[r.step].under)));
            const steps = resultRows(rows, result.steps, { n: setups0.length, zero: zeroSpend(budgets), paybackDays: (cost, net) => (cost > 0 && net > 0 ? paybackDays(cost, net) : null), stale: (i) => stale[i], readingOf: (i) => readAgain.get(keyOf([...under[i], ...rowOps(rows[i])]) + under[i].length) ?? null });
            return { rows, steps, under, stale };
        };
        // Measures the stale rows again: each on top of the rows above it as they now are, on as many seeds as the longest check of its steps (16 at least); a row of several
        // changes also without each of them in turn. One that is no sure gain any more stays, with its new figure. false: a stop or the time limit.
        const measureRowsAgain = async () => {
            const { rows, under, stale } = planRows(), jobs = [];
            rows.forEach((r, i) => {
                if (!stale[i]) return;
                const k = Math.max(SURE_BLOCK, ...r.steps.map((s) => result.steps[s].fresh?.seeds ?? 0)), changes = r.parts.flatMap((p) => p.changes), whole = rowOps(r);
                const arms = [{ base: under[i], ops: whole, changes }, ...(changes.length > 1 ? changes.map((c) => ({ base: [...under[i], ...changes.filter((x) => x !== c).flatMap((x) => x.ops)], ops: c.ops, changes: [c] })) : [])];
                jobs.push({ id: keyOf([...under[i], ...whole]) + under[i].length, k, arms });
            });
            if (!jobs.length) return true;
            console.log(`${nOf(jobs.length, 'row')} measured again, one row per slot`);
            if (!await ensure(jobs.flatMap(({ k, arms }) => arms.flatMap((a) => sureReqs(a.base, { ops: a.ops }, k, fin.h))))) return false;
            for (const { id, k, arms } of jobs) {
                const read = (a, player) => freshRead(a.base, { ops: a.ops, player }, k, fin.h), [whole, ...single] = arms, buyers = [...new Set(whole.changes.map((c) => c.player))], by = buyers.map((p) => [p, read(whole, p)]);
                const weakest = by.reduce((a, x) => (goal === 'profit' && a && a[1].buyerNet / (a[1].buyerNetSe || 1) <= x[1].buyerNet / (x[1].buyerNetSe || 1) ? a : x), null)[1];
                readAgain.set(id, { ...weakest, accepted: by.every(([, r]) => r.accepted), ...(goal === 'profit' && buyers.length > 1 ? { buyers: Object.fromEntries(by.map(([p, r]) => [p, { buyerNet: r.buyerNet, buyerNetSe: r.buyerNetSe, buyerNetDf: r.buyerNetDf }])) } : {}), ...(single.length ? { marginals: single.map((a) => read(a, a.changes[0].player)) } : {}) });
            }
            return true;
        };
        let step = 0;
        // A far jump (`far`, the levers: a room or one shrine many levels up) that the payback limit ruled out is set aside (`aside`, ids) when a step is taken, not raced
        // again after every step: its room or shrine is as it was. When no change is left that pays, those set aside whose best case was in reach (lastlook.mjs) are measured once more on the setup as it then
        // stands, in the same stage and under the same cuts (`looking`, their ids): one that pays is a step like any other, and the search goes on; none, and the search ends.
        const aside = new Set();
        let looking = null;
        const lookAgain = async (at) => {
            if (!lastLookOn || looking || step >= maxSteps || !aside.size || at in endedByUser || at in endedByCap) return false;
            const setupsNow = applyOps(setups0, baseOps), have = new Set(cur.map((c) => c.id));
            const back = guard((await candsOfAll((p) => allCandidates(setupsNow, p))).filter((c) => aside.has(c.id) && !have.has(c.id) && !dead.has(c.id) && c.cost.known && affordable(c, budgets, spent)));
            aside.clear();
            if (!back.length) return false;
            console.log(`step ${step + 1}: last look at ${nOf(back.length, 'far jump')} set aside by the payback limit`);
            looking = new Set(back.map((c) => c.id));
            cur = [...cur, ...back];
            return true;
        };
        const REBUILT = new Set(['equip', 'owned', 'house', 'shrine', 'order']);
        const takeStep = async (members, fresh, asIs, marginals, orig = members[0], closeTo = null) => {
            checkOff(); // the pick is taken: its row is done
            for (const m of members) { spent = pay(spent, m); purchases = bookPurchases(purchases, m); }
            taken.push({ by: goal, ops: setOps(members), under: baseOps, purchases, members: members.map((m) => memberOf(m, members.length > 1 ? marginals?.get(m) ?? estReading(m) : fresh ?? estReading(m))) });
            baseOps = [...baseOps, ...setOps(members)];
            chain.add(keyOf(baseOps));
            const inPlan = new Set([orig.id, ...members.map((m) => m.id)]);
            result.overPayback = result.overPayback.filter((x) => !inPlan.has(x.id)); // refused as too late at an earlier step, taken now: no longer left out
            const running = { runningCost: Object.values(spent).reduce((a, x) => a + x, 0), runningSpend: { ...spent } };
            if (members.length === 1) {
                const best = members[0];
                // `accepted` is the pick check's reading, the one that decided: the search's own few seeds may have read the same change as not accepted.
                // A books or switch row: its gain is the buyer's (the stage measures no party gain), its payback the row's own; versus: the race pick's payback it beat.
                const book = best.book || best.loadout ? { ...(best.loadout?.party ? {} : { gainPerUser: null, sePerUser: null }), ...(best.book ? { book: best.book } : { loadout: best.loadout }), versus: Number.isFinite(best.versus) ? best.versus : null } : {};
                result.steps.push({ ...row(best), ...(asIs ? { acceptedAsIs: true } : fresh ? { fresh, accepted: fresh.accepted } : { fresh }), ...(closeTo ? { closeTo } : {}), kind: best.kind, owner: best.owner, ...book, ...running });
                console.log(`step ${step + 1}: ${best.desc}, gain ${pmText(best.est.gain, best.est, 'se')}, cost ${fmt(best.cost.cost)}`);
            } else {
                const cost = members.reduce((a, m) => a + m.cost.cost, 0), n = setups0.length, ps = [...new Set(members.map((m) => m.player))];
                // Payback per buyer (design: his members' cost over his own net, the limit on him): the row shows the buyer the limit binds, the longest payback,
                // with that buyer's net; every buyer's figures stay on the step (buyers), so a window draws them and never recomputes them.
                const buyers = goal === 'profit' && fresh.buyers ? Object.fromEntries(Object.entries(fresh.buyers).map(([p, b]) => [p, { ...b, payback: b.cost > 0 && b.buyerNet > 0 ? paybackDays(b.cost, b.buyerNet) : null }])) : null;
                const binding = buyers && Object.entries(buyers).reduce((a, e) => (!a || (e[1].payback ?? -1) > (a[1].payback ?? -1) ? e : a), null);
                const mark = (r) => r && { gainPerUser: r.gain / n, sePerUser: r.se / n, df: r.df, ...(r.buyerNet !== undefined ? { buyerNet: r.buyerNet, buyerNetSe: r.buyerNetSe, buyerNetDf: r.buyerNetDf } : {}), seeds: r.seeds };
                result.steps.push({ ...(goal !== ownGoal ? { rankedBy: goal } : {}), id: setKey(members), player: ps.length === 1 ? ps[0] : null, players: ps, ops: setOps(members), desc: members.map((m) => m.desc).join(' + '), ...perUser(fresh.gain, fresh.se), gain: fresh.gain, se: fresh.se, df: fresh.df, cost,
                    ...(binding ? { buyerNet: binding[1].buyerNet, buyerNetSe: binding[1].buyerNetSe, buyerNetDf: binding[1].buyerNetDf, payer: binding[0], buyers } : {}), payback: binding ? binding[1].payback : null, accepted: true, fresh, kind: 'set',
                    costPath: members.map((m) => m.cost.path).filter(Boolean).join(' + '), note: '', members: members.map((m) => ({ id: m.id, desc: m.desc, player: m.player, cost: m.cost.cost, kind: m.kind, costPath: m.cost.path, ...(m.cost.insteadOf ? { insteadOf: m.cost.insteadOf, ...(m.cost.purchase ? { purchase: m.cost.purchase } : {}) } : {}), marginal: mark(marginals?.get(m)) })), ...running });
                console.log(`step ${step + 1}: together ${members.map((m) => m.desc).join(' + ')}, gain ${pmText(fresh.gain, fresh, 'se')}, cost ${fmt(cost)}`);
            }
            publish(result); // snapshot 5: a confirmed step; the row is final
            step++;
            const setupsNow = applyOps(setups0, baseOps);
            // The books rows not yet taken follow the plan: their op goes to the slot their ability is in now (a reorder moves it); a row whose ability a step took out is closed.
            for (const b of bookPool) {
                if (b.kind === 'moopass') { // a charm in the plan changes where the week's XP goes
                    const charm = members.find((m) => m.kind === 'charm' && m.player === b.player);
                    if (charm && !b.book.step) { mooFits(mooUnder.get(b.player)(charm.book)); b.est.payback = b.book.payback; }
                    continue;
                }
                if (b.book.step || b.book.notTaken || b.kind === 'charm') continue;
                const at = bookSlotNow(b.book, setupsNow.find((x) => x.name === b.player).abilities);
                if (at === null) b.book.notTaken = 'slotTaken';
                else Object.assign(b, { at }, bookAt(b, at));
            }
            // What the step means for the checked loadouts of the characters it changed: a loadout is in the plan (the book rows of its abilities are closed: it has their
            // levels); books on a held ability are in it (its XP, and a loadout that keeps it pays only the rest); any other change to an ability, its slot or its trigger
            // is one a loadout takes back, so its gain is no longer that loadout's.
            for (const m of members) {
                const plan = loadoutPlans.get(m.player);
                if (!plan) continue;
                if (m.loadout) { plan.step = m.loadout.step = result.steps.length; for (const b of bookPool) if (b.player === m.player && !ONLY_XP.has(b.kind) && !b.book.step) b.book.notTaken ??= 'slotTaken'; continue; }
                const on = m.book && plan.held.find((h) => h.ability === m.book.ability);
                if (on) plan.xpNow[on.ability] = on.xp + m.book.books * on.bookXp;
                else if (m.groups.some((g) => g.startsWith(`${m.player}:ability`) || g.startsWith(`${m.player}:trigger:/abilities/`))) plan.undone += (members.length > 1 ? marginals?.get(m) : fresh)?.buyerNet ?? m.est?.net ?? 0;
            }
            const touched = new Set(members.flatMap((m) => m.groups));
            const ids = new Set(members.flatMap((m) => [m.id, m === members[0] ? orig.id : m.id]));
            looking = null;
            const setAside = (c) => c.far && c.out === 'payback';
            for (const c of cur) if (setAside(c)) { if (inReach(c, { goal, mult: pauseMult, payLimit })) aside.add(c.id); else aside.delete(c.id); }
            const survivors = new Set(cur.filter((c) => !ids.has(c.id) && c !== orig && !c.timeOnly && !setAside(c)).map((c) => c.id));
            cur = (await candsOfAll((p) => allCandidates(setupsNow, p))).filter((c) => !dead.has(c.id) && c.cost.known && affordable(c, budgets, spent) && (
                c.groups.some((g) => touched.has(g)) && REBUILT.has(c.kind)
                    ? (c.monotone || !onlyCands || onlyCands.includes(c.id))
                    : c.groups.some((g) => touched.has(g)) && (c.kind === 'trigger' || c.kind === 'food-fill') ? false // stale: built on the owner's old list / old foods
                        : survivors.has(c.id)));
            // (The owner's coordinate-wise rounds ran before the pick was confirmed: refineTrigger.)
            cur = guard(cur).filter((c) => !c.timeOnly);
        };
        if (partyStep) {
            await takeStep(partyStep.set, partyStep.fresh, false, partyStep.marginals);
            for (const m of partyStep.set) m.loadout.step = result.steps.length;
            cands = cur; // each change alone is measured on top of it
            publish(result);
        }
        for (; step <= maxSteps;) { // (the race runs once more after the last step, so the leaders are the ones for the final base; no pick joins past maxSteps)
            const label = `step ${step + 1}`, at = step === 0 ? 'screen' : `greedy step ${step}`; // `at`: this step's race stage, the row its checks are drawn on
            // A leader that fails the pick check on its reading seeds leaves the race (refusePick; inRace: it had no run of its own).
            const refuteStep = (c, p) => {
                refusePick(c, c, p, { inRace: true });
                publish(result);
            };
            const res = await race(cur, baseOps, { stage: at, byPlayer: false, onRefute: refuteStep, onEnd: () => publish(result), onBack: markBack, reopenFor: reopenFor.splice(0), failedSets: failedAt(baseOps), left: (p) => (p in budgets ? budgets[p] - (spent[p] ?? 0) : 0), extraRows: step < maxSteps ? bookRows : null, lastLookAt: looking?.size ?? 0 });
            if (!res) return stop(result);
            // From here until its pick is taken (takeStep) or left out (the next race), the Change's work is its check on its row (checkOn): the original base the
            // first step's single rows need, a trigger pick's refinement and its measurement, a budget-group race, the pick check itself. A race that picked
            // nothing, the race after the last step and a pick taken as it is ("Accept current winner") have no check: the row is done.
            const nearPick = step < maxSteps && !res.locked && !res.set && !res.groups && !nextRow() ? nearPickOf(looking ? cur.filter((c) => looking.has(c.id)) : cur, rank) : null; // nothing left but changes stopped at the run limit: the best of them is checked (after the last look: of those it measured)
            const toCheck = step >= maxSteps ? null : nearPick ? [nearPick] : res.groups ? [...new Set(res.groups.flat())] : res.set ? res.set : res.locked && !res.accepted.includes(res.locked) ? [res.locked] : null;
            if (toCheck) checkOn(label, at, whatOf(toCheck));
            if (!singlesDone) {
                singlesDone = true;
                // With a pick, the original base's runs count on that Change's check (checkOn above). With none, they are a part of their own ('base'), so the
                // window shows the search's last measurement and not a finished search that goes on for minutes.
                if (!toCheck) report({ stage: 'base', candidatesLeft: 0 });
                // The original base (no food or drink change), per user, in the goal's unit: the mean over the base seeds of the confirmation's block.
                // The rows below are measured against the baseline, this figure stays the original base.
                if (!await ensure(req([], fin.h, fin.k * baseMult, 'base'))) return stop(result);
                Object.assign(result, baseFigure(pick([], fin.h, fin.k * baseMult).map((i) => val([], i, fin.h))));
                if (!toCheck) partRound('base', [{ key: 'base', col: 'figure', rows: [{ id: 'base', value: result.basePerUser, pm: result.basePm, seeds: fin.k * baseMult }] }]);
                ({ rows: result.singles, notShown: result.singlesNotShown } = singleRows(cands, baseOps, result.singles));
                publish(result); // snapshot 4: the first race has a pick (each change alone, the base)
            }
            logCandidates(step + 1, res.leaders.filter((c) => !c.timeOnly).slice(0, 5));
            // The merge: the best row not yet taken against the race's pick (a lone pick, a set, or the first budget group); a pick the user
            // accepted as it is always joins. The row with the shorter payback is bought; the race runs again on top of it.
            const racing = res.locked ? [res.locked] : res.set ?? res.groups?.[0] ?? [], versus = racing.length ? pickPayback(racing) : Infinity;
            let rowNext = step < maxSteps && !res.accepted?.length ? nextRow() : null;
            // A books row or a loadout is checked on runs of its own before it is bought (loadoutfinal.mjs confirmRow); with its new figures, or without it, the next row is asked for again.
            for (; rowNext && rowNext.est.payback < versus; rowNext = nextRow()) {
                const plan = rowNext.loadout ? loadoutPlans.get(rowNext.player) : null, row = plan ? plan.rows[plan.shown.indexOf(rowNext.loadout)] : bookChecks.get(rowNext.book);
                if (row.confirmed) break;
                checkOn(label, at, whatOf([rowNext]));
                const sure = await (plan ?? row).confirm(row);
                if (sure === null) return stop(result);
                if (plan) { Object.assign(rowNext.loadout, loadoutRowOf(rowNext.player, row)); result.loadout[rowNext.player].final = [...plan.shown].sort(soonestFirst); } // (plan.shown keeps its order: it goes with plan.rows)
                else {
                    Object.assign(rowNext.book, { gain: row.gain, gainSe: row.gainSe, gainDf: row.seeds - 1, payback: row.payback, ...(ONLY_XP.has(rowNext.kind) ? { sum: row.sum, sumErr: row.sumErr, net: row.sum - row.cost, paybackLow: row.paybackLow, paybackHigh: row.paybackHigh, measured: row.measured, seeds: row.seeds, hours: row.hours } : {}) });
                    Object.assign(rowNext.est, { gain: row.gain, se: row.gainSe, df: row.seeds - 1, net: row.gain, netSe: row.gainSe, netDf: row.seeds - 1, payback: row.payback });
                    if (!sure) rowNext.book.notTaken = row.status === 'unsettled' ? 'unsettled' : 'noPayback';
                }
                console.log(`${label}: ${rowNext.desc} ${sure ? 'confirmed' : `not confirmed (${row.status})`} on fresh runs, gain ${pmText(row.gain, row, 'gainSe')}`);
                if (!sure) checkOff();
                publish(result);
            }
            if (rowNext) {
                if (rowNext.est.payback < versus) {
                    rowNext.versus = versus;
                    if (rowNext.book) for (const b of bookPool) if (b !== rowNext && b.player === rowNext.player && (b.book.slot === rowNext.book.slot || (b.book.ability && b.book.ability === rowNext.book.ability))) b.book.notTaken ??= 'slotTaken';
                    console.log(`${label}: ${rowNext.desc}, payback ${paybackWords(rowNext.est.payback)}, before the race's pick (${Number.isFinite(versus) ? paybackWords(versus) : 'none'})`);
                    await takeStep([rowNext], null, false, null);
                    if (rowNext.book) rowNext.book.step = result.steps.length;
                    continue;
                }
            }
            // The locked pick joins only once it is confirmed on fresh seeds against the chain as it is now (the same cache as its reading
            // seeds); one that is not is left out (refusePick). No lock ends the chain. A trigger pick is refined
            // first, so the row that is confirmed and shown is the owner's trigger from its value in the chain to its final one.
            const ok = res.locked && step < maxSteps ? [res.locked] : [];
            const checkPickAt = async (c) => {
                let cand = c;
                if (c.kind === 'trigger') {
                    cand = await refineAt(baseOps, c, fin, visitedFor(c));
                    if (cand === null) return null;
                    if (cand !== c) { // the refined change is measured against the chain as one change (the figures the row shows)
                        checkOn(label, at, whatOf([cand]));
                        if (!await ensure([...req(baseOps, fin.h, fin.k * baseMult, 'base'), ...reqPair(baseOps, [...baseOps, ...cand.ops], fin.h, fin.k, 'variant')])) return null;
                        cand.est = estimate(baseOps, cand, fin, fin.k * baseMult);
                        console.log(`  ${label}: ${c.desc} refined to ${cand.desc}, gain ${pmText(cand.est.gain, cand.est, 'se')}`);
                    }
                }
                const r = await confirmPick(baseOps, cand, fin, label, null, at);
                return r && { ...r, cand };
            };
            // A set accepted together (the race's `set`): checked as one change against the chain, each member left out once (sure.mjs checkSet). One
            // that fails refutes no one: the race restarts on the same base without offering it again. What passes is one step holding its members.
            // A set that does not fit the budgets: its groups race as candidates (one pool ranked by raw gain: a group is raced at cost 0, so the race's
            // own order and elimination, the bar tie included, read its buyers' summed net; its members' costs are in `members`), and the winner is the
            // set checked below. No winner, or a check that fails, puts the set by: the race restarts without offering it again.
            if (res.groups && step < maxSteps) {
                const gc = res.groups.map((g) => ({ id: setKey(g), kind: 'group', members: g, player: g[0].player, buyers: [...new Set(g.map((m) => m.player))], desc: g.map((m) => m.desc).join(' + '), ops: setOps(g), groups: [...new Set(g.flatMap((m) => m.groups))], monotone: false, cost: { cost: 0, known: true, path: '' } }));
                const gr = await race(gc, baseOps, { stage: `${step === 0 ? 'screen' : `greedy step ${step}`} groups`, byPlayer: false, onRefute: (c) => console.log(`${label}: the group ${c.desc} not confirmed on its reading seeds`), onEnd: () => publish(result), asCheck: true });
                if (!gr) return stop(result);
                const win = gr.locked ?? (gr.set?.length === 1 ? gr.set[0] : null);
                if (!win) { failedAt(baseOps).add(res.togetherKey); console.log(`${label}: no budget group won, the set is put by`); continue; }
                res.set = win.members;
            }
            if (res.set && step < maxSteps) {
                const got = await checkSet(res.set, measureSet(baseOps, fin, label, at), { z, goal, max: checkMax });
                if (got === null) return stop(result);
                if (!got.passed) leftOutByCheck(at, got.set, got.fresh, got.ending);
                if (!got.passed) { failedAt(baseOps).add(setKey(res.set)); failedAt(baseOps).add(res.togetherKey); console.log(`${label}: the set ${res.set.map((c) => c.desc).join(' + ')} not confirmed on fresh seeds, no member refuted`); continue; }
                if (got.left.length) console.log(`${label}: left out of the set (marginal not confirmed): ${got.left.map((c) => c.desc).join(', ')}`);
                await takeStep(got.set, got.fresh, false, got.marginals);
                continue;
            }
            if (nearPick) {
                const got = await checkPickAt(nearPick);
                if (got === null) return stop(result);
                if (!nearChecked(nearPick, got, label).passed) { if (await lookAgain(at)) continue; break; } // it stays listed as about at the limit, and the search ends as it did
                await takeStep([got.cand], got.fresh, false, null, nearPick);
                continue;
            }
            if (!ok.length) { if (await lookAgain(at)) continue; break; }
            // A pick the user accepted with "Accept current winner" joins as it is: no refinement, no pick check, no fresh reading (result.steps[].acceptedAsIs).
            const asIs = ok.length > 0 && res.accepted.includes(res.locked);
            const picked = asIs ? { best: res.locked, orig: res.locked, fresh: null, failed: [] } : await firstConfirmed(ok, checkPickAt, ({ cand, orig, fresh, ending }) => {
                refusePick(cand, orig, { fresh, ending });
                // reopenFor refutes it in every later race on this base. One that pays back too late stays in `cur`, as one refused in the race does, so
                // the next step's rebuild can offer it again.
                if (ending !== 'slow') cur = cur.filter((f) => f !== orig);
                reopenFor.push(orig);
                publish(result); // snapshot 5: a failed pick
            });
            if (picked === null) return stop(result);
            if (!picked.best) continue; // not confirmed: it left the race, the race goes on without it
            await takeStep([picked.best], picked.fresh, asIs, null, picked.orig, res.closeTo);
        }
        fitRows(); // (on what the last step left)
        // Every books or switch row the plan did not take says why (result.books[].notTaken; a taken one has its step): unsettled (no level
        // settled in, some may pay back: the range), noPayback (no level pays back inside the limit), slotTaken (another change to the same
        // ability slot or ability was bought), overBudget (its player's budget left was too small), stepLimit (the plan ended at --max-steps).
        for (const r of result.books) if (!r.step) r.notTaken ??= !r.ops ? (r.upTo > r.to ? 'unsettled' : 'noPayback') : !(r.payback <= horizon) ? 'noPayback' : !affordable({ player: r.player, cost: { cost: r.cost } }, budgets, spent) ? 'overBudget' : 'stepLimit';
        for (const r of result.charms) if (!r.step) r.notTaken ??= !affordable({ player: r.player, cost: { cost: r.cost } }, budgets, spent) ? 'overBudget' : 'stepLimit';
        // The same for each checked loadout (result.loadout[<player>].final[].notTaken): what its check said (unsettled, small, noPayback, noSeller, castsUnknown), over the
        // budget, better (another loadout of the character is in the plan), aura (another member brings its aura), noPayback (not on top of the plan) or stepLimit.
        for (const [p, plan] of loadoutPlans) {
            const setupsNow = applyOps(setups0, baseOps), next = loadoutRow(p, setupsNow), auras = aurasBeside(p, setupsNow), mine = setupsNow.find((s) => s.name === p).abilities;
            const why = (r, out) => {
                if (['in', 'unsettled'].includes(r.status) && !affordable({ player: p, cost: r.price }, budgets, null)) return 'overBudget';
                if (r.status !== 'in') return r.status === 'out' ? 'noPayback' : r.status;
                if (plan.step) return 'better';
                if (next) return next.loadout === out ? 'stepLimit' : 'better';
                if (auras.has(r.special)) return 'aura';
                return affordable({ player: p, cost: booksChange(mine, r.loadout, plan.owned, bookPrice) }, budgets, spent) ? 'noPayback' : 'overBudget';
            };
            plan.rows.forEach((r, i) => { const out = plan.shown[i]; if (!out.step) out.notTaken = why(r, out); });
        }
        // One confirmation on fresh seeds (3.3): the original base against the final result (the chosen foods and drinks and every
        // accepted step), so the combined gain is shown.
        rankFor(baseOps); // the result is told by the search's goal when the party it ends on finishes its runs, else by the waves
        if (dungeon) rankedBy.result = goal;
        if (baseOps.length) {
            report({ stage: 'confirmation', candidatesLeft: 0 });
            if (!await measureRowsAgain()) return stop(result);
            publish(result); // the rows with their final figures, before the confirmation
            const fs = pick([], fin.h, fin.k * baseMult, true), vs = pick(baseOps, fin.h, fin.k, true);
            // The gain's base is the original base on the result's own seeds (vs); the other base seeds of fs feed the error.
            if (!await ensure([...fs.map((i) => ({ ops: [], seed: i, h: fin.h, tag: 'confirm' })), ...vs.map((i) => ({ ops: [], seed: i, h: fin.h, tag: 'confirm' })), ...vs.map((i) => ({ ops: baseOps, seed: i, h: fin.h, tag: 'confirm' }))], { more: true })) return stop(result);
            const v = vs.map((i) => val(baseOps, i, fin.h)), b = fs.map((i) => val([], i, fin.h)), bSame = vs.map((i) => val([], i, fin.h));
            let { gain, se, df } = diffStat(v, b, bSame); // the search's one rule (buyer.mjs diffStat)
            if (dungeon) Object.assign(result, baseFigure(b)); // (by the measure the result is told in)
            const total = Object.values(spent).reduce((a, x) => a + x, 0);
            // A charm's gain, or a week of MooPass's, is not in these runs (it comes with the levels), so its cost is in no payback here: its own row has both.
            const charmSpend = Object.fromEntries(players.map((p) => [p, result.steps.reduce((a, s) => a + (['charm', 'moopass'].includes(s.kind) && s.player === p ? s.cost || 0 : 0), 0)])), charmTotal = Object.values(charmSpend).reduce((a, x) => a + x, 0), paidBy = (p) => (spent[p] || 0) - charmSpend[p];
            const vcp = vs.map((i) => cpOf(baseOps, i, fin.h)), bcp = fs.map((i) => cpOf([], i, fin.h)), bcpSame = vs.map((i) => cpOf([], i, fin.h));
            const shared = diffStat(vcp.map(lootOf), bcp.map(lootOf), bcpSame.map(lootOf)), n = setups0.length;
            if (goal === 'profit') ({ gain, se, df } = shared); // the party line is the shared loot gain on the fresh runs, like the rows' party figure
            const ownBy = Object.fromEntries(players.map((p) => [p, diffStat(vcp.map((cp) => suppliesOf(cp, p)), bcp.map((cp) => suppliesOf(cp, p)), bcpSame.map((cp) => suppliesOf(cp, p))).gain]));
            const own = goal === 'profit' ? { sharedGainPerUser: shared.gain / n, sharedSePerUser: shared.se / n, sharedSeSamePerUser: shared.seSame / n, ownSuppliesByPlayer: ownBy, paybackOwnByPlayer: Object.fromEntries(players.map((p) => [p, paybackOwnOf(paidBy(p), shared.gain / n, ownBy[p])])) } : {};
            const buyerByPlayer = goal === 'profit' ? Object.fromEntries(players.map((p) => { const b = buyerNet(vcp, bcp, p, n, errorRule, z, bcpSame); return [p, { gain: b.net, se: b.se, df: b.df, seSame: b.seSame, payback: paidBy(p) > 0 && b.net > 0 ? paidBy(p) / b.net : null }]; })) : undefined;
            result.confirmation = { seeds: { base: fs, result: vs }, gain, se, df, ...perUser(gain, se), accepted: gain > 0 && gain >= errorsAt(z, df) * se, cost: total, runningSpend: { ...spent }, ...(charmTotal || result.steps.some((s) => s.kind === 'charm') ? { charmSpend } : {}), payback: goal === 'profit' && gain > 0 ? (total - charmTotal) / gain : null, ...own, ...(buyerByPlayer ? { buyerByPlayer } : {}), ops: baseOps };
            const c = result.confirmation;
            partRound('confirmation', [{ key: 'confirmation', rows: [{ id: 'set', value: c.gainPerUser, error: c.sePerUser, df: c.df, seeds: vs.length }, ...(buyerByPlayer ? players.map((p) => ({ id: 'buyer:' + p, player: p, value: buyerByPlayer[p].gain, error: buyerByPlayer[p].se, df: buyerByPlayer[p].df, seeds: vs.length })) : [])] }]);
            // Whether the party passes the tier with the found changes: its runs with them, on fresh seeds.
            if (dungeon) { const after = dungeonFigures(vcp, (df) => tMult(coverage, df)); result.dungeon.after = { ...after, failing: !after.failedShare || after.failedShare.v > FAILED_RUNS_LIMIT }; }
        }
        return done(result);
    }

    // One player's casts a day by ability, over its runs. A run recorded before the casts were counted has no abilityUsesPerDay: the casts are then unknown (null), never 0.
    const meanUses = (all) => (all.every((u) => u && typeof u === 'object') ? Object.fromEntries([...new Set(all.flatMap(Object.keys))].map((a) => [a, all.reduce((x, u) => x + (u[a] ?? 0), 0) / all.length])) : null);
    // The final check of a dungeon's loadouts (loadoutparty.mjs partyCheck), then the chosen ones as one change on the pick check's own rule (sure.mjs checkSet). Resolves to { set, fresh,
    // marginals } for takeStep, null when nothing is to be taken, false on a stop. result.loadout[<player>].final has every loadout it looked at.
    async function checkParty(result, base) {
        const setups = applyOps(setups0, base), buy = (h) => pricer.buy(h, 0).cost, at = 'loadout party 1', n = setups0.length, who = players.filter((p) => result.loadout[p]?.best.length);
        if (!who.length) return null;
        const level = Object.fromEntries(who.map((p) => [p, result.loadout[p].level])), rules = Object.fromEntries(who.map((p) => {
            const learned = Array.isArray(exportFor(p)?.learnedAbilities) ? exportFor(p).learnedAbilities : null;
            return [p, { owned: ownedAbilities(setups0.find((s) => s.name === p), learned), listed: !!learned, buy, affordable: (cost) => affordable({ player: p, cost }, budgets, null) }];
        }));
        const options = Object.fromEntries(who.map((p) => [p, optionsOf(setups.find((s) => s.name === p), result.loadout[p].best.slice(0, PARTY_KEEP), { level: level[p], ...rules[p] })]));
        const by = {
            run: async (states, k, h) => { report({ stage: at, candidatesLeft: 0 }); return await ensure(states.flatMap((ops) => seedsFor(k, partyOffset).map((seed) => ({ ops: [...base, ...ops], seed, h, tag: 'loadout' })))) === true; },
            settle: (ops, k, h) => { rankBy(measureOf(ownGoal, [{ rows: [runsOf(seedsFor(k, partyOffset).map((s) => cpOf([...base, ...ops], s, h)))], keep: 1 }])); rankedBy[at] = goal; },
            value: (ops, p, k, h) => Object.fromEntries(seedsFor(k, partyOffset).map((s) => { const cp = cpOf([...base, ...ops], s, h); return [s, goal === 'profit' ? lootOf(cp) / n - suppliesOf(cp, p) : metric(cp) / n]; })),
            limit: () => payLimit, margin: z };
        const got = await partyCheck({ players: who, options, ...by });
        if (!got) return false;
        // The levels in between for the abilities new in the chosen loadouts, and the choice once more, among the levels of each chosen loadout.
        const steps = await stepsOf({ players: who, setups, options, choice: got.choice, level, rules, ...by, uses: (ops, p, k, h) => meanUses(seedsFor(k, partyOffset).map((s) => cpOf([...base, ...ops], s, h).players?.[p]?.abilityUsesPerDay)) });
        if (!steps) return false;
        if (Object.keys(steps).length) {
            const chosen = got.choice, near = Object.fromEntries(who.map((p) => [p, chosen[p].keep ? [chosen[p]] : [...options[p].filter((o) => o.keep || (o.loadout === chosen[p].loadout && (!steps[p] || o.kind !== 'books'))), ...(steps[p] ? [steps[p]] : [])]]));
            const again = await partyCheck({ players: who, options: near, start: chosen, ...by, settle: () => {} });
            if (!again) return false;
            // (levels in between that turn out to bring nothing leave the choice as it was)
            for (const p of who) if (!chosen[p].keep && !again.choice[p].keep) got.rows[p] = [...got.rows[p].filter((r) => r.option.loadout !== chosen[p].loadout), ...again.rows[p]];
            got.choice = Object.fromEntries(who.map((p) => [p, again.choice[p].keep ? chosen[p] : again.choice[p]]));
        }
        const members = [];
        for (const p of who) {
            const final = result.loadout[p].final = partyRows(p, got.rows[p], { limit: payLimit }), row = final.find((r) => r.chosen);
            for (const r of final) { if (goal !== ownGoal) r.rankedBy = goal; console.log(`loadout: ${loadoutDesc(r)}: ${r.gain === undefined ? r.status : `${pmText(r.gain, r, 'gainSe')} by ${goal}, cost ${fmt(r.cost)}, ${r.chosen ? 'chosen' : r.tied ? 'as good as the chosen one' : r.status}`}`); }
            if (row) members.push({ id: `${row.id}@${row.levels.map((l) => l.to).join(',')}`, kind: 'loadout', player: p, ops: row.ops, monotone: false, desc: loadoutDesc(row), cost: got.choice[p].price, loadout: row,
                groups: [...[0, 1, 2, 3, 4].map((i) => `${p}:ability${i}`), ...row.levels.map((l) => `${p}:trigger:${l.ability}`)], est: { gain: row.gain * n, se: row.gainSe * n, df: row.seeds - 1, ...(goal === 'profit' ? { net: row.gain, netSe: row.gainSe, netDf: row.seeds - 1 } : {}), payback: row.payback, accepted: true, stage: 'loadout' } });
        }
        const shown = () => partRound(at, who.map((p) => ({ key: p + ':levels', rows: loadoutFigures(result.loadout[p].final, loadoutDesc) })));
        shown();
        publish(result);
        const checked = members.length ? await checkSet(members, measureSet(base, fin, 'loadouts', at), { z, goal, max: checkMax }) : { passed: false, set: [] };
        if (checked === null) return false;
        const taken = new Set(checked.passed ? checked.set : []);
        const takes = (p) => members.some((m) => m.player === p); // (a player whose best choice is the setup as it is has nothing for a loadout to be tied with)
        // What each player's own part gives that player, with the others' in place, on the runs that confirmed it.
        for (const m of taken) { const r = checked.marginals.get(m) ?? checked.fresh, gain = goal === 'profit' ? r.buyerNet : r.gain / n; Object.assign(m.loadout, { gain, gainSe: goal === 'profit' ? r.buyerNetSe : r.se / n, gainDf: goal === 'profit' ? r.buyerNetDf : r.df, seeds: r.seeds, hours: fin.h, payback: payLimit && gain > 0 ? Math.max(m.cost.cost, 0) / gain : null }); }
        for (const p of who) for (const r of result.loadout[p].final) if (![...taken].some((m) => m.loadout === r)) r.notTaken = r.chosen ? 'notConfirmed' : r.tied && takes(p) ? 'tied' : ['noSeller', 'overBudget'].includes(r.status) || (r.status === 'unsettled' && takes(p)) ? r.status : r.status === 'in' && takes(p) ? 'better' : 'noGain';
        shown();
        checkOff();
        return checked.passed ? checked : null;
    }

    // How a row was priced, for the window's price path (src/whatif/panel.mjs pricePath): the cost path and note. A change to a slot already changed also
    // carries what it replaces (insteadOf) and the slot's whole purchase (purchase): its cost is only the difference. One helper for every list.
    function priceFields(cost) {
        return { costPath: cost.path, note: cost.note || '', ...(cost.split ? { shrineSplit: cost.split } : {}), ...(cost.insteadOf ? { insteadOf: cost.insteadOf, ...(cost.purchase ? { purchase: cost.purchase } : {}) } : {}) };
    }
    // Per user: the party figure split equally over the party (the contract's gainPerUser / sePerUser).
    const perUser = (gain, se) => ({ gainPerUser: gain / setups0.length, sePerUser: se / setups0.length });
    function row(c) {
        const est = c.est, n = setups0.length;
        const split = goal === 'profit' && est.shared ? { sharedGainPerUser: est.shared.gain / n, sharedSePerUser: est.shared.se / n, sharedSeSamePerUser: est.shared.seSame / n, ownSuppliesPerDay: est.own.gain, ownSuppliesSe: est.own.se, paybackOwn: paybackOwnOf(c.cost.cost, est.shared.gain / n, est.own.gain) } : {};
        return { ...split, ...(goal !== ownGoal ? { rankedBy: goal } : {}), ...(c.timeOnly ? { timeOnly: true } : {}), id: c.id, player: c.player, kind: c.kind, ops: c.ops, desc: c.desc, ...perUser(c.est.gain, c.est.se), cost: c.cost.cost, ...(c.cost.costBound ? { costBound: c.cost.costBound } : {}), ...priceFields(c.cost), gain: c.est.gain, se: c.est.se, df: c.est.df, payback: c.est.payback, score: c.est.score, accepted: c.est.accepted, judged: c.est.judged ?? null, ...(c.est.net !== undefined ? { buyerNet: c.est.net, buyerNetSe: c.est.netSe, buyerNetDf: c.est.netDf, buyerNetSeSame: c.est.netSeSame } : {}), lastStage: c.est.stage, stageIndex: c.history?.length ?? 0, history: c.history?.map((h) => ({ stage: h.stage, gain: h.gain, se: h.se, df: h.df, seeds: h.seeds, baseSeeds: h.baseSeeds })) };
    }
    // "Each change alone": only a change with a reading from reading seeds (at least --reading-min of them, on the baseline the race ran from) is a
    // row, and its figures are the reading's (figure, error, buyer's gain, error, payback, accepted by the search's own rule); the others are counted
    // (notShown), never listed. Ordered by the one comparator (rankEst on the reading's own score, net and gain: a free change with a gain first).
    function singleRows(list, base, rest) {
        const picked = [];
        let notShown = 0;
        for (const c of list.filter((x) => x.est)) {
            const k = readCount(base, c, unitH);
            if (k < readMin || k < 2) { notShown++; continue; }
            const r = readingOf(base, c, k, unitH), plain = row(c);
            const cost = c.cost.cost, net = goal === 'profit' ? r.net : undefined;
            const score = goal === 'profit' ? scoreOf(net, cost, c.monotone) : cost <= 0 ? (r.gain > 0 ? Infinity : r.gain) : r.gain / cost;
            const split = net !== undefined && plain.sharedGainPerUser !== undefined ? { sharedGainPerUser: r.figure, sharedSePerUser: r.sePerUser, ownSuppliesPerDay: r.figure - r.net, paybackOwn: paybackOwnOf(cost, r.figure, r.figure - r.net) } : {};
            picked.push({ est: { score, net, gain: r.gain }, row: { ...plain, ...split, gain: r.gain, se: r.se, df: r.df, gainPerUser: r.figure, sePerUser: r.sePerUser, payback: r.payback ?? null, accepted: r.accepted && !c.est.judged, readingSeeds: k, ...(net !== undefined ? { buyerNet: r.net, buyerNetSe: r.netSe, buyerNetDf: r.netDf } : {}) } });
        }
        // One row per setting (alternatives.mjs): the other rows of a setting get hiddenAlt and stay in the result; the order is the same one comparator.
        const estOf = new Map(picked.map((x) => [x.row, x.est])), mine = picked.sort((a, b) => rankEst(a.est, b.est)).map((x) => x.row);
        hideSettingAlternatives(mine, (r) => estOf.get(r));
        return { rows: [...mine, ...rest], notShown };
    }
    // The report as it stands (the whole report unfolds live): one function builds it, the live snapshots and the final
    // result both come from it (the final result is the last snapshot plus the parts only the end has: the confirmation, the skills
    // report, the timing). A copy of the arrays the search still appends to; `timeOnly` is the search's own working list, never reported.
    function snapshot(result) {
        const { timeOnly, ...rest } = result;
        return { ...rest, changes: [...changeLog.values()], ...shownRows(result), notConfirmed: [...result.notConfirmed], overPayback: [...result.overPayback], skippedNoExport: skippedGroup() };
    }
    // The chosen changes as the report has them, one row per slot (oneperslot.mjs), and the steps as the search took them (`searchSteps`) when a row stands for more than one.
    // The step a books or loadout row names is then its row's number.
    function shownRows(result) {
        const view = result.steps.length && planRows ? planRows() : null;
        if (!view?.stale.some(Boolean)) return { steps: withRuns(result.steps, view) };
        const at = (s) => view.rows.findIndex((r) => r.step === s - 1) + 1, renumber = (r) => (r.step ? { ...r, step: at(r.step) } : r);
        return { steps: withRuns(view.steps, view), searchSteps: [...result.steps], ...(result.books ? { books: result.books.map(renumber) } : {}), ...(result.charms ? { charms: result.charms.map(renumber) } : {}),
            ...(result.loadout ? { loadout: Object.fromEntries(Object.entries(result.loadout).map(([p, l]) => [p, l.final ? { ...l, final: l.final.map(renumber) } : l])) } : {}) };
    }
    // In a dungeon each chosen change carries how the party's runs go with it and every change above it (`dungeon`: runFigures), from the check runs already
    // made of that setup. A row whose setup was never run as a whole (a books row is measured alone against the start) carries none; nothing is run for it.
    function withRuns(steps, view) {
        if (!dungeon || !view) return [...steps];
        return steps.map((s, i) => {
            const id = keyOf([...view.under[i], ...rowOps(view.rows[i])]) + '#', cps = sureSeeds(checkMax).map((seed) => cache.get(id + seed)?.byHours[fin.h]).filter(Boolean);
            return cps.length ? { ...s, dungeon: runFigures(cps, (df) => tMult(coverage, df)) } : s;
        });
    }
    // Hands the snapshot to the sink (the Node shell sends it to the runner when there is an IPC channel).
    function publish(result) {
        outSink.partial(snapshot(result));
    }
    const endedMd = (n, skip) => (skip ? `ended by you during round ${n + 1}, its finished runs kept` : `ended by you after round ${n}`); // result.endedByUser: the rounds the stage finished; a Skip ends the round in flight
    const abilityName = (h) => short(h).replaceAll('_', ' ');
    const bookChangeText = (r) => (r.kind === 'switch' ? `ability ${r.slot + 1}: ${r.was ? `${abilityName(r.was.ability)} ${r.was.level}` : 'empty'} -> learn ${abilityName(r.ability)}${r.dayOne != null ? ` (day one ${pmText(r.dayOne, r, 'dayOneSe')})` : ''}` : `${abilityName(r.ability)} ${r.from}`);
    const budgetText = (r) => (r.byBudget ? `, held to ${r.to} by the budget (the gain alone: ${r.byBudget})` : '');
    const bookLevelsText = (r) => (r.kind === 'switch' && !(r.to >= 1) ? 'no switch' : r.to === r.from && r.kind !== 'switch' ? 'none' : `${r.kind === 'switch' ? `learn to ${r.to}` : `to ${r.to}`}${budgetText(r)}${r.upTo > (r.byBudget ?? r.to) ? `, up to ${r.upTo}` : ''}`);
    const bookMarkText = (r) => (r.mark === 'notEven' ? `not even: the gain stops between ${r.knee.from} and ${r.knee.to}` : r.mark === 'assumed' ? 'evenness assumed' : r.mark === 'even' ? 'even' : '-');
    // A books row's desc (every row of result.books and result.booksApart carries it; the merge's steps too): the abilities by their slugs, so the
    // window words them in the page's language (panel.mjs localizeDesc). A held ability "<p> <ability> <from> -> <to>" ("<p> <ability> <from>" when
    // no level is recommended), a switch "<p> <old ability> <its level> -> <new ability> <to>" ("—" for an empty slot; no level when none).
    const bookDesc = (r) => (r.kind === 'switch'
        ? `${r.player} ${r.was ? `${short(r.was.ability)} ${r.was.level}` : '—'} -> ${short(r.ability)}${r.to >= 1 ? ` ${r.to}` : ''}`
        : `${r.player} ${short(r.ability)}${r.from != null ? ` ${r.from}` : ''}${r.to > r.from ? ` -> ${r.to}` : ''}`);
    // A checked loadout's desc and its line in the log: the special and the other abilities in cast order, each with its level.
    const loadoutDesc = (r) => `${r.player} loadout ${[r.special, ...r.abilities].filter(Boolean).map((h) => `${short(h)} ${r.levels.find((l) => l.ability === h).to}`).join(', ')}${chargeNote(r)}`;
    const loadoutRowText = (r) => (r.levels ? `${loadoutDesc(r)}: gain on the day bought ${pmText(r.gain, r, 'gainSe')}, ${r.books} books${r.levels.some((l) => l.byBudget) ? ' (held by the budget)' : ''}, cost ${fmt(r.cost)}, ${backWords(r.payback)}, ${r.status}${r.quick ? ', quick check' : ''}` : `${r.id}: ${r.status}`);
    const backWords = (days) => (days === null ? 'does not pay back' : days === 0 ? 'better today' : `pays back in ${paybackWords(days)}`);
    const NOT_TAKEN_MD = { unsettled: 'not taken: no level settled in', noPayback: 'not taken: no level pays back in time', slotTaken: 'not taken: another change to this ability was bought', overBudget: 'not taken: over the budget left', stepLimit: 'not taken: the plan reached its step limit',
        small: 'not taken: too small a gain to matter', better: 'not taken: another loadout is better', aura: 'not taken: another member brings its aura', noSeller: 'not checked: nothing sells a book it needs', castsUnknown: 'not checked: casts a day unknown', tied: 'not taken: as good as the chosen one, as far as this check can tell', noGain: 'not taken: no gain shown', notConfirmed: 'not taken: its gain did not hold on fresh runs' };
    const CHARM_NOT_TAKEN_MD = { ...NOT_TAKEN_MD, better: 'not taken: another charm earns more', noGain: 'not taken: earns no more than the one worn', noPayback: 'not taken: does not pay back in time', unsettled: 'not taken: its gain is not sure enough', noSeller: 'not offered: nobody sells a Bag of 10 Cowbells', notStandard: 'not offered: its XP is for Standard characters only' };
    const bookRowText = (r) => `${r.player} ${bookChangeText(r)}: ${bookLevelsText(r)}, cost ${fmt(r.cost)}, payback ${paybackWords(r.payback)}, ${bookMarkText(r)}, ${r.states} states`;
    // A payback in the report and the log, in the window's own units (payback.mjs paybackUnit), in English: the report file has no language.
    const paybackWords = (days) => { const u = paybackUnit(days); return !u ? '-' : u.unit === 'under' ? '< 1 day' : u.unit === 'over' ? `over ${u.n} years` : `${u.n} ${u.unit === 'days' && u.n === 1 ? 'day' : u.unit}`; };
    // "value ± range" of an error field of a record, as the report and the log write it (margin.mjs: the range at the search's level); no range known (one run): the value alone.
    function pmText(v, o, key, within = null) { const { half } = marginOf(o, key, { coverage, within }); return half === null ? fmt(v) : `${fmt(v)} ± ${fmt(half)}`; }
    const fmt = (x) => (x == null ? '-' : goal === 'runs' && Math.abs(x) < 1e3 ? x.toFixed(3) : Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(1));
    const unit = () => ({ wave: 'waves', exp: 'EXP/h', runs: 'completed runs/h', tokens: 'coin of dungeon tokens/day ' + TAX_LABEL }[goal] ?? 'coin/day ' + TAX_LABEL);
    const goalMd = () => ({ wave: 'the mean wave the party reaches (it finishes too few runs to rank by the goal)', exp: 'party EXP per hour', runs: 'completed dungeon runs per hour', tokens: 'value of the dungeon tokens per day at their best shop trade, ' + TAX_LABEL }[goal] ?? 'party profit per day, ' + TAX_LABEL);
    // result.md's part on a dungeon: the party as it stands, one run's value, what has no price, and why it is not searched (result.refused).
    function dungeonMd(result) {
        const d = result.dungeon;
        if (!d) return [];
        const num = (x) => (Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : Math.abs(x) >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : x.toFixed(2)), pct = (x) => (100 * x).toFixed(1) + ' %', short = (h) => h.split('/').pop();
        const m = (f, show = num) => (f ? `${show(f.v)}${f.pm === null ? '' : ` ± ${show(f.pm)}`}` : '-');
        const r = d.perRun, L = !d.seeds ? ['## The dungeon', '', `${dungeonName} T${options.tier}, ${setups0.length} players. Nothing was simulated.`, ''] : ['## The dungeon, with the party as it stands', '', `${dungeonName} T${options.tier}, ${setups0.length} players, ${d.seeds} seeds, ${Math.round(d.simHours)} simulated hours; every ± is the ${Number((d.coverage * 100).toFixed(4))} % range. Party totals.`, '',
            '| Completed runs per hour | Failed runs | Profit per day | Profit per day, tokens at 0 | Token value per day | EXP per hour |', '|---|---|---|---|---|---|',
            `| ${m(d.completedPerHour)} | ${m(d.failedShare, pct)} | ${m(d.profitPerDay)} | ${m(d.profitTokensZeroPerDay)} | ${m(d.tokenValuePerDay)} | ${m(d.expPerHour)} |`, ''];
        const waves = (f) => { const w = waveShown(f); return !w ? 'no run ended' : w.finished ? 'every run finished' : `mean wave ${m(w, (x) => x.toFixed(1))} of ${f.lastWave}`; }, fails = (f) => `${m(f.failedShare, pct)} of its runs fail, ${waves(f)}`;
        if (d.failing) L.push(`**The party fails this tier as it stands:** ${fails(d)}; it passes at ${pct(d.failedLimit)} or fewer.${!d.after ? (result.steps?.length ? '' : ' No change was found that takes it further.') : d.after.failing ? ` With the changes below it still fails: ${fails(d.after)}.` : ` With the changes below it passes: ${fails(d.after)}.`}`, '');
        const byWave = Object.entries(result.rankedBy ?? {}).filter(([k, g]) => g === 'wave' && k !== 'result').map(([k]) => k);
        if (byWave.length) L.push(`Ranked by the mean wave the party reaches, since hardly a run was finished: ${byWave.join(', ')}.`, '');
        L.push(`One completed run, per player, ${TAX_LABEL}: rewards ${num(r.reward)} (of it tokens ${num(r.tokenValue)}), keys ${num(r.keysCost)}, net ${num(r.net)}. A failed run costs no key.`);
        for (const [h, t] of Object.entries(r.tokens)) L.push('', t.trade ? `${short(h)}: traded for ${short(t.trade.itemHrid)}, ${t.trade.count} each.` : `${short(h)}: no shop trade known.`);
        if (r.shut.length) L.push('', `Left shut, the key costs more than the contents: ${r.shut.map(short).join(', ')}.`);
        if (r.unpriced.length) L.push('', `No price known, counted as 0: ${r.unpriced.map(short).join(', ')}.`);
        const k = keysAgainstChests(r, tokens);
        if (goal === 'profit' && k.keys > k.chests && k.unknown.length) L.push('', `The keys cost ${num(k.keys)}, more than the ${num(k.chests)} the chests are worth without ${k.unknown.map(short).join(', ')}, with no known price: searched, since the chests may be worth more.`);
        if (result.refused) L.push('', `**Not searched:** ${refusedMd(result.refused, pct, short, num)}`);
        return [...L, ''];
    }
    const refusedMd = (why, pct, short, num) => ({
        'keys-over-chests': () => `one finished run's keys cost ${num(why.keys)} and its chests are worth ${num(why.chests)} per player${why.tokens === 'zero' ? ', tokens counted as 0' : ''}. A faster party pays the same for its keys, so no change can make this dungeon pay.`,
        'failed-runs': () => `${pct(why.failedShare.v)} of the runs fail, over the limit of ${pct(why.limit)}. So many failed runs hide what a change does.`,
        'no-run': () => 'no run ended in the simulated hours.',
        'no-token-price': () => `the goal is the tokens' value, and ${why.tokens.map(short).join(', ')} has no known shop trade.`,
    }[why.reason]());
    // A dungeon not searched, with the reason: before any run (result.dungeon then holds perRun alone, no seeds), or once measured (a tier the party often
    // fails is shown, its search refused). A finished result with result.dungeon and result.refused, no steps and no single changes.
    function refuse(result, refused) {
        result.refused = refused;
        timing(result);
        const where = outSink.final(snapshot(result), ['# What-if result', '', `Run: \`node tools/whatif/optimize.mjs ${result.args}\``, '', `Goal: ${goalMd()}.`, '', ...dungeonMd(result)].join('\n'));
        report({ stage: 'done', candidatesLeft: 0 });
        console.log(`not searched (${refused.reason}); ${where}`);
        return { stopped: false };
    }

    function timing(result) {
        const runs = [...cache.values()];
        result.timing = { wallMinutes: (Date.now() - t0) / 60000, runsThisCall: wallLog.length, coreHoursThisCall: wallLog.reduce((a, r) => a + r.wallSeconds, 0) / 3600, simHoursThisCall: wallLog.reduce((a, r) => a + r.h, 0), coreHoursAllRuns: runs.reduce((a, r) => a + r.wallSeconds, 0) / 3600, simHoursAllRuns: runs.reduce((a, r) => a + r.hours, 0) };
        result.timing.secondsPerSimHour = result.timing.simHoursAllRuns ? result.timing.coreHoursAllRuns * 3600 / result.timing.simHoursAllRuns : null;
    }
    // The report at a stop is the leaders as they stand: the last round (result.round) and, when the first race has not ended, every
    // candidate's figure so far as the single changes.
    function stop(result) {
        if (lastRound) result.round = lastRound;
        if (liveCands && !result.singles.some((s) => !s.hiddenFood)) ({ rows: result.singles, notShown: result.singlesNotShown } = singleRows(liveCands, lastBase, result.singles));
        timing(result); result.incomplete = true; result.stoppedBy = stopSignal.requested ? 'stop request' : '--max-minutes';
        outSink.stopped(snapshot(result), { replay: !wallLog.length });
        report({ stage: 'stopped' });
        console.log(`stopped by ${result.stoppedBy}; rerun the same command to resume`);
        return { stopped: true }; // the shell exits with code 3
    }
    function done(result) {
        if (lastRound) result.round = lastRound;
        timing(result);
        let skillLines = [];
        if (levers.has('skills')) {
            const bk = keyOf([]);
            const baseCps = pick([], fin.h, fin.k * baseMult).map((s) => cache.get(bk + '#' + s)?.byHours[fin.h]).filter(Boolean);
            const sk = skillReport({ singles: result.singles, cands: result.timeOnly, setups: setups0, players, baseCps, names: setups0.map((s) => s.name), left: skillOpts.left, reqList: abilitySlotsLevelRequirementList, items: itemDetailMap, styles: combatStyleDetailMap, goal, fmt, coverage });
            result.skills = sk.json;
            skillLines = sk.lines;
        }
        const L = [`# What-if result`, '', `Run: \`node tools/whatif/optimize.mjs ${result.args}\``, '', `Goal: ${goalMd()}. Budget per player: ${partyEntries(budgets).map(([p, b]) => `${p} ${b === Infinity ? NO_LIMIT_TEXT : fmt(b)}`).join(', ')} (${budgetSource}). Error rule: ${errorRule}, gain on the same seeds, accept at ${Number(zMany.toFixed(2))} se${level.sure !== null ? ` (${level.sure} % sure, by Student's t at the runs read)` : ''}. Rounds: ${firstK} seeds of ${unitH} h for every candidate, then ${roundSeeds} more per round for those not paused; ${leadersK} leaders per pool, paused below the leaders' lower bound at ${Number(pauseMult.toFixed(2))} errors, every ± is the ${Number((coverage * 100).toFixed(4))} % range of its figure, by Student's t at its runs. Costs ${TAX_LABEL} on every sale.`, '', ...dungeonMd(result)];
        // The cost path as the report shows it: the note without the upper-bound caveat (the "≤" on the cost carries that).
        const pathMd = (s) => { const note = (s.note || '').replace('; upper bound (XP inside the level unknown)', ''); return s.costPath + (note ? ' (' + note + ')' : '') + (s.insteadOf ? `; instead of ${s.insteadOf.map((x) => (x.books ? `${x.books} x ${short(x.item)}` : `${short(x.item)} +${x.level}`)).join(' and ')}, no longer bought` : ''); };
        // Every ± is the figure's range at the search's level (margin.mjs, the one place). A gain whose range reaches 0 reads "no change" with the real value in brackets (a file has no hover).
        const signed = (v) => (v > 0 ? '+' : '') + fmt(v);
        const gainMd = (v, o, key, within = null) => { const { half } = marginOf(o, key, { coverage, within }); return Number.isFinite(v) && half !== null && Math.abs(v) < half ? `no change (${signed(v)} ± ${fmt(half)})` : pmText(v, o, key, within); };
        const buyerMd = (s) => (Number.isFinite(s.buyerNet) ? gainMd(s.buyerNet, s, 'buyerNetSe', s.fresh) : '-');
        const NO_COST = 'N/A'; // a cost of exactly 0 has nothing to pay back (a cost above 0 with no gain keeps "-")
        const paybackMd = (s) => { const v = s.paybackOwn !== undefined ? s.paybackOwn : s.payback; return v == null && s.cost === 0 ? NO_COST : paybackWords(v); };
        // Best foods and drinks: one line per player, items in slot order, a food's trigger in brackets; a player left unchanged says so.
        const bestKinds = [['foods', 'Best foods'], ['drinks', 'Best drinks']].filter(([k]) => Object.keys(result.best?.[k] || {}).length);
        if (bestKinds.length) {
            L.push('## Best foods and drinks', '');
            for (const [kind, label] of bestKinds) {
                L.push(`### ${label}${endedByUser[kind] !== undefined ? ` (${endedMd(endedByUser[kind], endedBySkip[kind])})` : ''}`, '');
                for (const [p, e] of partyEntries(result.best[kind])) L.push(`- ${p}: ${e.acceptedAsIs ? '[accepted as is] ' : ''}${e.items.map((x) => x.item.split('/').pop() + (x.trigger ? ` (${x.trigger})` : '')).join(', ') || 'none'}${e.unchanged ? ' (no change)' : Number.isFinite(e.buyerNet) ? ` (party gain ${pmText(e.gainPerUser, e, 'sePerUser')}, buyer's gain ${pmText(e.buyerNet, e, 'buyerNetSe')} per day${Number.isFinite(e.ownSuppliesPerDay) ? `; ${fmt(e.gainPerUser)} loot share ${e.ownSuppliesPerDay <= 0 ? `+ ${fmt(-e.ownSuppliesPerDay)} food and drink saved` : `- ${fmt(e.ownSuppliesPerDay)} more food and drink bought`}` : ''})` : ''}`);
                L.push('');
            }
            L.push('Everything below is measured on top of these foods and drinks.', '');
        }
        // The loadout search: the best few of each character. With no final check (another goal than profit) no figure: they are measured at one common level.
        for (const [p, l] of partyEntries(result.loadout)) {
            if (l.final?.some((r) => r.levels)) {
                L.push(`## Ability loadouts of ${p}: the best ${l.final.length} of ${l.loadouts}, at the character's own levels`, '', '| Cast order | Levels to buy | Gain on the day bought | Books | Cost | Pays back in | In the plan |', '|---|---|---|---|---|---|---|');
                for (const r of l.final) {
                    const up = (r.levels || []).filter((x) => x.to > x.known).map((x) => `${abilityName(x.ability)} ${x.known} -> ${x.to}`).join(', ');
                    L.push(`| ${[r.special, ...r.abilities].filter(Boolean).map(abilityName).join(', ')}${r.quick ? ' (quick check)' : ''}${chargeNote(r)} | ${r.levels ? up || 'none' : '-'} | ${r.levels ? pmText(r.gain, r, 'gainSe') : '-'} | ${r.books ?? '-'} | ${r.levels ? `${r.costBound === 'upper' ? '≤ ' : ''}${fmt(r.cost)}` : '-'} | ${!r.levels || r.payback === null ? '-' : r.payback === 0 ? 'better today' : paybackWords(r.payback)} | ${r.step ? `step ${r.step}` : NOT_TAKEN_MD[r.notTaken] ?? '-'} |`);
                }
                if (l.final[0].party) L.push('', `Each is measured with the others at the loadouts chosen for them, against ${p}'s own setup, the levels it buys counted in full, by ${{ wave: 'the mean wave the party reaches', profit: "the player's own gain per day" }[l.final[0].rankedBy ?? ownGoal] ?? 'the goal'}. The chosen loadouts are one change of the whole party, confirmed together on other seeds.`, '');
                else L.push('', 'Each is one change against the setup after foods and drinks: the books, the gain on the day bought (the levels bought in it), the levels casting brings later, and the growth of the abilities it gives up. It is bought when it pays back even at the low end of its range. "Quick check": it could not become the best one, so it was measured on the short first runs only, and its books and gain are less sure.', '');
                continue;
            }
            L.push(`## Ability loadouts of ${p}: the best ${l.best.length} of ${l.loadouts}`, '', `First look only: every ability at level ${l.level}, no book priced, best first.`, '');
            l.best.forEach((b, i) => L.push(`${i + 1}. ${[b.special, ...b.abilities].filter(Boolean).map(abilityName).join(', ')}${chargeNote(b)}`));
            L.push('');
        }
        for (const [stage, n] of Object.entries(endedByUser)) if (stage !== 'foods' && stage !== 'drinks') L.push(`The ${stage} stage was ${endedMd(n, endedBySkip[stage])}.`, '');
        const rows = shownRows(result).steps;
        L.push('## Changes, in order', '','| # | Change | Party gain per user | Buyer\'s gain per day | Cost | Payback | Running cost | Cost path |', '|---|---|---|---|---|---|---|---|');
        rows.forEach((s, i) => {
            L.push(`| ${i + 1} | ${s.desc}${s.mergedFrom?.length > 1 ? ` (one purchase: steps ${s.mergedFrom.join(', ')} of the search)` : ''}${s.acceptedAsIs ? ' (accepted as is)' : ''}${s.closeTo ? ` (almost equal to ${s.closeTo.join(', ')}: the better one goes first)` : ''}${s.members ? ' (accepted together)' : ''}${s.book || s.loadout ? ` (${s.book ? 'books' : 'ability loadout'}: before the race's pick${s.versus != null ? `, ${paybackWords(s.versus)}` : ''})` : ''} | ${s.book || s.loadout ? '-' : gainMd(s.gainPerUser, s, 'sePerUser', s.fresh)} | ${buyerMd(s)} | ${s.costBound === 'upper' ? '≤ ' : ''}${fmt(s.cost)} | ${paybackMd(s)} | ${fmt(s.runningCost)} | ${pathMd(s)} |`);
            // A set accepted together: one indented line per member, with its own gain (the set against the set without it, same seeds).
            for (const m of s.members || []) L.push(`|  | ↳ ${m.desc} (own gain ${m.marginal ? gainMd(m.marginal.gainPerUser, m.marginal, 'sePerUser') : '—'}) |  |  | ${fmt(m.cost)} |  |  |  |`);
            // A set of two or more buyers: one line per buyer, his own net and payback on his own cost (the row shows the longest, s.payer's).
            if (s.buyers && Object.keys(s.buyers).length > 1) for (const [p, b] of Object.entries(s.buyers)) L.push(`|  | ↳ ${p} pays ${fmt(b.cost)} |  | ${gainMd(b.buyerNet, b, 'buyerNetSe', s.fresh)} | ${fmt(b.cost)} | ${paybackWords(b.payback)} |  |  |`);
        });
        if (rows.some((s) => s.book || s.loadout)) L.push('', "A books, switch or ability loadout step is measured once against the baseline after foods and drinks, not on top of the steps before it, and only its settled-in levels are bought; the race's picks are measured on top of the plan so far. Its gain is the buyer's on the day bought.");
        L.push('', "Party gain: the change in the group's shared loot per player per day, before anyone's food and drink. Buyer's gain: that player's share of it plus the change in what they spend on their own food and drink, so a free change can show no party gain and still pay the player by saving food and drink.");
        if (result.confirmation) {
            const c = result.confirmation;
            L.push('', `Confirmation on fresh seeds (base ${c.seeds.base[0]}..${c.seeds.base.at(-1)}, result ${c.seeds.result[0]}..${c.seeds.result.at(-1)}): party gain (the shared loot, before anyone's food and drink) ${gainMd(c.gainPerUser, c, 'sePerUser')} per user per day (${unit()}), cost ${fmt(c.cost)}${c.buyerByPlayer ? '' : c.payback == null && c.cost === 0 ? `, ${NO_COST}` : `, payback ${c.payback?.toFixed(1) ?? '-'} days`}.`);
            if (c.buyerByPlayer) { L.push(''); for (const [p, b] of partyEntries(c.buyerByPlayer)) L.push(`- ${p}: gain ${gainMd(b.gain, b, 'se', c)} per day (${Number.isFinite(c.sharedGainPerUser) && Number.isFinite(c.ownSuppliesByPlayer?.[p]) ? (c.ownSuppliesByPlayer[p] <= 0 ? `${fmt(c.sharedGainPerUser)} loot share + ${fmt(-c.ownSuppliesByPlayer[p])} food and drink saved` : `${fmt(c.sharedGainPerUser)} loot share - ${fmt(c.ownSuppliesByPlayer[p])} more food and drink bought`) : 'loot share and own food and drink'}), ${b.payback == null && c.runningSpend?.[p] === 0 ? NO_COST : `pays back in ${b.payback?.toFixed(1) ?? '-'} days`}`); }
        }
        L.push('', '## Ranked single changes (vs the original base, at the last stage each reached)', '', '| Change | Party gain per user | Buyer\'s gain per day | Cost | Payback | Cost path |', '|---|---|---|---|---|---|');
        const rowMd = (s) => `| ${s.desc} | ${gainMd(s.gainPerUser, s, 'sePerUser', s.fresh)} | ${buyerMd(s)} | ${s.costBound === 'upper' ? '≤ ' : ''}${fmt(s.cost)} | ${paybackMd(s)} | ${pathMd(s)} |`;
        for (const s of result.singles) if (!s.hiddenFood && !s.hiddenAlt) L.push(rowMd(s));
        L.push(...skillLines);
        if (result.overBudget.length) { L.push('', '## Priced, over budget, not ranked', ''); for (const a of result.overBudget) L.push(`- ${a.player}, ${a.desc}: ${a.costBound === 'upper' ? '≤ ' : ''}${fmt(a.cost)}`); }
        if (result.apart.length) { L.push('', '## Unknown cost, not ranked', ''); for (const a of result.apart) L.push(`- ${a.desc}: ${a.note}`); }
        if (result.charms?.length || result.charmsApart?.length) {
            L.push('', '## Charms (each alone against the baseline after foods and drinks)', '', `A charm gains nothing on the day bought: it earns by the levels its XP brings. A skill starts at the XP the player's own export has, else at the beginning of its level. Summed: the levels ahead or behind, day by day, up to the ${paybackWords(askedLimit)} looked at, the price not taken off.`, '', '| Player | Charm | Cost | Payback | Summed | Skills: levels ahead by then, gain per level per day | In the plan |', '|---|---|---|---|---|---|---|');
            for (const r of [...result.charms, ...result.charmsApart]) L.push(`| ${r.player} | ${r.kind === 'moopass' ? `MooPass, ${MOOPASS.days} days` : r.desc.slice(r.player.length + 7)}${r.owned ? ' (owned)' : ''} | ${fmt(r.cost)} | ${r.payback === 0 ? 'better today' : paybackWords(r.payback)} | ${fmt(r.sum)} | ${r.skills.map((s) => `${s.skill} ${s.ahead > 0 ? '+' : ''}${r.kind === 'moopass' ? s.ahead.toFixed(3) : s.ahead}, ${fmt(s.perLevel)} (${fmt(s.low)} to ${fmt(s.high)})${s.mark === 'assumed' ? ', evenness assumed' : s.mark === 'notEven' ? ', not even' : ''}`).join('; ')} | ${r.step ? `step ${r.step}` : CHARM_NOT_TAKEN_MD[r.notTaken] ?? '-'} |`);
            L.push('', 'Gain per level of each skill, as measured:', '');
            for (const [p, g] of Object.entries(result.skillGains)) for (const [s, x] of Object.entries(g)) L.push(`- ${p} ${s}: ${fmt(x.perLevel)} a day (${fmt(x.low)} to ${fmt(x.high)}), ${x.seeds} x ${x.hours} h, ${x.states} states`);
        }
        if (result.books?.length || result.booksApart?.length) {
            L.push('', '## Ability books and switches (each alone against the baseline after foods and drinks)', '', '| Player | Change | Levels | Cost | Payback | Gain per level per day | Evenness | Seeds x hours, states | In the plan |', '|---|---|---|---|---|---|---|---|---|');
            for (const r of result.books) L.push(`| ${r.player} | ${bookChangeText(r)} | ${bookLevelsText(r)} | ${r.costBound === 'upper' ? '≤ ' : ''}${fmt(r.cost)} | ${paybackWords(r.payback)} | ${fmt(r.perLevel)} (${fmt(r.perLevelLow)} to ${fmt(r.perLevelHigh)}) | ${bookMarkText(r)} | ${r.seeds} x ${r.hours ?? fin.h} h, ${r.states} | ${r.step ? `step ${r.step}` : NOT_TAKEN_MD[r.notTaken] ?? '-'} |`);
            L.push('', 'Levels: the levels bought that pay back at the low end of the gain per level; "up to" the high end\'s, when the range leaves some unsettled. A switch\'s first book teaches the ability at level 1; its day-one gain (the new ability at level 1 against the one it replaces) is in the change. Evenness: "even" (the steps agree and could have disagreed), "evenness assumed" (the check could not have failed: the gain is about the size of its error), "not even" (the gain stops between the two levels named; nothing past the first is recommended).');
            for (const a of result.booksApart || []) L.push(`- ${a.player}, ${bookChangeText(a)}: not judged, ${a.note}`);
        }
        const t = result.timing;
        L.push('', `Timing: ${t.wallMinutes.toFixed(1)} min wall this call, ${t.coreHoursAllRuns.toFixed(2)} core-hours over all cached runs (${t.simHoursAllRuns} sim h, ${t.secondsPerSimHour?.toFixed(2)} s per sim hour).`);
        const where = outSink.final(snapshot(result), L.join('\n') + '\n'); // result.json and result.md
        report({ stage: 'done', candidatesLeft: 0 });
        console.log(`done: ${nOf(result.steps.length, 'step')}; ${where}`);
        return { stopped: false };
    }

    try { return await search(); } catch (e) { if (e !== STOPPED) throw e; return stop(searchResult); } finally { await saved(); }
}
