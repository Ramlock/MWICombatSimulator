// Test: a What-if search runs with the page's community buffs, MooPass and seals (src/whatif/panel.mjs searchBody, the runner's buildArgs, core.mjs, runkey.mjs), as the
// page's own simulation does. What a search ran with before (both buffs at level 20, no MooPass, no seal) is sent as nothing and keys as it did, so stored runs stay valid.
// Usage: node tools/test/run-tests.mjs whatif-buffs.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs'; // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const J = JSON.stringify;

// The request.
const panel = await imp('src/whatif/panel.mjs');
const ask = { slots: [], goal: 'profit', budgets: {}, levers: ['equip'], zone: '/actions/combat/fly', tier: '0' };
const options = (page) => panel.searchBody({ ...ask, ...page }).options;
check('request: both buffs at 20 and no MooPass is the request it always was', J(options({ comDrop: 20, comExp: 20, mooPass: false })) === J(options({})), J(options({ comDrop: 20, comExp: 20, mooPass: false })));
check('request: a buff turned off goes as level 0', J(options({ comDrop: 0, comExp: 0 })) === J({ zone: ask.zone, tier: 0, comdrop: 0, comexp: 0 }), J(options({ comDrop: 0, comExp: 0 })));
check('request: another level and MooPass go as they are, what stands at 20 is left out', J(options({ comDrop: 20, comExp: 7, mooPass: true })) === J({ zone: ask.zone, tier: 0, comexp: 7, moopass: true }), J(options({ comDrop: 20, comExp: 7, mooPass: true })));
check('request: MooPass on is another search to resume', panel.settingsKey({ ...ask, mooPass: true }) !== panel.settingsKey(ask));

// The seals: the page's selection as { "<player name>": "<seal>+<seal>" } (src/whatif/seals.mjs), nothing while none is ticked.
const { sealsOf, parseSeals, sealHrids } = await imp('src/whatif/seals.mjs');
const slots = [{ id: '1', name: 'Alpha' }, { id: '3', name: 'Beta' }], dmg = '/items/seal_of_damage', wis = '/items/seal_of_wisdom';
const both = sealsOf(slots, () => [dmg, wis]), one = sealsOf(slots, (p) => (p === 'player3' ? [dmg] : []));
check('seals: the same for everyone, for one player by the tab, and none', J(both) === J({ Alpha: 'seal_of_damage+seal_of_wisdom', Beta: 'seal_of_damage+seal_of_wisdom' }) && J(one) === J({ Beta: 'seal_of_damage' }) && sealsOf(slots, () => []) === null, J([both, one]));
check('request: none ticked is the request it always was; one ticked goes along and is another search', J(options({ seals: null })) === J(options({})) && J(options({ seals: one }).seals) === J(one) && panel.settingsKey({ ...ask, seals: one }) !== panel.settingsKey(ask));
let refused = 0;
for (const bad of ['Gamma=seal_of_damage', 'Alpha=cheese', 'Alpha']) try { parseSeals(bad, ['Alpha', 'Beta']); } catch { refused++; }
check('seals: a player who is not there and a thing that is no seal are refused', refused === 3 && parseSeals(null, []) === null);

// The page: the window reads them where its own simulation does.
const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8'), settings = main.slice(main.indexOf('function whatIfReadSettings('), main.indexOf('async function whatIfPricedRequest('));
check('page: the window\'s settings take them from getSimExtra', /const \{ comDrop, comExp, mooPass, personalBuffs \} = getSimExtra\(\)/.test(settings) && /params: \{[^}]*comDrop, comExp, mooPass, seals: sealsOf\(slots, \(player\) => personalBuffHrids\(personalBuffs, player\)\)/.test(settings));

// The runner's arguments.
const R = await imp('tools/whatif/runner/server.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-buffs-test-'));
try {
    let args = [];
    try { args = R.buildArgs({ setups: [{ name: 'Alpha', player: {} }], options: { comdrop: 0, comexp: 7, moopass: true }, levers: ['equip'] }, tmp); } catch (e) { args = [String(e.message)]; }
    check('runner: they reach the search as --comdrop 0 --comexp 7 --moopass', args.join(' ').includes('--comdrop 0 --comexp 7 --moopass'), args.join(' '));
    let sealed = [];
    try { sealed = R.buildArgs({ setups: [{ name: 'Alpha', player: {} }, { name: 'Beta', player: {} }], options: { seals: both }, levers: ['equip'] }, tmp); } catch (e) { sealed = [String(e.message)]; }
    check('runner: the seals reach the search as --seals and read back as they were', J(parseSeals(sealed[sealed.indexOf('--seals') + 1], ['Alpha', 'Beta'])) === J(both), sealed.join(' '));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// The search: every run it asks for carries them; without them the options are the old ones, field by field (they are in the run key).
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const runsOf = async (flags) => { const seen = new Set(); await runSynthetic(scenario, { levers: 'order', 'max-steps': 1, ...flags }, { poolWrap: (p) => ({ ...p, run: (t) => { seen.add(J(t.options)); return p.run(t); } }) }); return [...seen]; };
const plain = await runsOf({}), page = await runsOf({ comdrop: 0, comexp: 7, moopass: true });
check('search: without them every run has the options it always had', plain.length === 1 && Object.keys(JSON.parse(plain[0])).join() === 'comdrop,comexp,tier,zone,prices', plain.join(' '));
const got = page.length === 1 ? JSON.parse(page[0]) : {};
check('search: with them every run has the drop level, the EXP level and MooPass', got.comdrop === 0 && got.comexp === 7 && got.moopass === true, page.join(' '));

const names = scenario.players.map((p) => p.name), sealed = await runsOf({ seals: `${names[0]}=seal_of_damage` });
check('search: a seal is in the options of every run, so in its key', sealed.length === 1 && J(JSON.parse(sealed[0]).seals) === J({ [names[0]]: 'seal_of_damage' }), sealed.join(' '));

// The simulation: the player who has the seal gets the buff the page's own simulation gives, the others none; with no seal nothing changes.
const E = await imp('tools/whatif/engine.mjs');
const buffsOf = async (seals) => { let seen; await E.runParty({ setups: scenario.players, seed: 1, checkpoints: [0.01], tier: 0, zone: '/actions/combat/fly', ...(seals ? { seals } : {}), onPlayers: (players) => { seen = players.map((p) => p.extraBuffs.map((b) => b.typeHrid + ':' + (b.flatBoost || b.ratioBoost))); } }); return seen; };
const worn = { [names[1]]: 'seal_of_damage' }, without = await buffsOf(null), withSeal = await buffsOf(worn);
const { buildExtraBuffs } = await imp('src/simSetup.js'), [want] = buildExtraBuffs({ personalBuffs: sealHrids(worn, names[1]) });
check('simulation: only the player with the seal has its buff, the one the page gives', !!want && J(withSeal) === J(without.map((list, i) => (i === 1 ? [...list, want.typeHrid + ':' + (want.flatBoost || want.ratioBoost)] : list))), J([without, withSeal]));

console.log(failed ? `FAIL ${failed}` : 'PASS: the page\'s buffs reach the search.');
process.exit(failed ? 1 : 0);
