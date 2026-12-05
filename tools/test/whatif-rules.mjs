// Test: the what-if tools follow "Rules: live / test server" (src/combatsimulator/rulesSetting.mjs, tools/whatif/gameData.mjs). Their own game
// lists (the --zone list, the ability and item maps behind the books, shrines, triggers and style checks) come from the set the setting picks,
// without the loader hooks, so a live search never offers a test-only zone, book or ability; no what-if module reads a map that has a live copy
// any other way. The page's request carries the setting (src/whatif/panel.mjs searchBody) and the runner passes it to the search as --rules
// (tools/whatif/runner/server.mjs buildArgs), which the search's own child processes inherit. Each set runs in its own node process (the set is
// chosen once per process). Generic data, no private data.
// Usage: node tools/test/run-tests.mjs whatif-rules.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const self = fileURLToPath(import.meta.url);
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const DATA = path.join(root, 'src/combatsimulator/data');
const DRAGON_PLANET = '/actions/combat/dragon_planet', DRAGONBREATH = '/abilities/dragonbreath', BELT = '/items/small_talisman_belt';

// ---- Child: what this process's what-if modules see ----
const childAt = process.argv.indexOf('--child');
if (childAt >= 0) {
    const out = {};
    const { zoneOf, COMBAT_ZONES } = await imp('tools/whatif/zone-arg.mjs');
    try { zoneOf(DRAGON_PLANET); out.dragonZone = 'accepted'; } catch (e) { out.dragonZone = String(e?.message ?? e); }
    out.zonesHaveDragon = COMBAT_ZONES.has(DRAGON_PLANET);
    const { BOOK_OF } = await imp('tools/whatif/levers/houses.mjs');
    out.books = Object.entries(BOOK_OF).map(([ability, item]) => [ability, item.hrid]);
    const { effectiveTriggers } = await imp('tools/whatif/triggers.mjs');
    out.breathTriggers = effectiveTriggers({}, DRAGONBREATH).length;
    try { const { gameMap } = await imp('tools/whatif/gameData.mjs'); out.belt = !!gameMap('itemDetailMap')[BELT]; } catch (e) { out.belt = 'no gameData.mjs'; }
    out.env = process.env.MWI_RULES ?? null;
    console.log(JSON.stringify(out));
    process.exit(0);
}

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const child = (args, env = {}) => {
    const e = { ...process.env, ...env };
    if (!('MWI_RULES' in env)) delete e.MWI_RULES;
    const r = spawnSync(process.execPath, [self, '--child', ...args], { env: e, encoding: 'utf8', windowsHide: true });
    try { return JSON.parse(r.stdout.trim().split('\n').pop()); } catch (err) { return { error: r.stderr || r.stdout }; }
};
const json = (f) => JSON.parse(readFileSync(path.join(DATA, f), 'utf8'));
const liveAbilities = json('live/abilityDetailMap.json'), liveItems = json('live/itemDetailMap.json');

// ---- Live (no setting) ----
const live = child([]);
check('live: --zone refuses the Dragon Planet', typeof live.dragonZone === 'string' && live.dragonZone.startsWith('unknown zone'), JSON.stringify(live));
check('live: the zone list has no Dragon Planet', live.zonesHaveDragon === false);
check('live: the book list has no test-only book (every book and its ability are in the live maps)', Array.isArray(live.books) && live.books.length > 0 && live.books.every(([a, i]) => liveAbilities[a] && liveItems[i]));
check('live: the trigger defaults come from the live ability map (no Dragonbreath)', live.breathTriggers === 0, String(live.breathTriggers));
check('live: the item map has no talisman belt', live.belt === false, String(live.belt));

// ---- Test (MWI_RULES=test, and --rules test) ----
const test = child([], { MWI_RULES: 'test' });
check('test: --zone takes the Dragon Planet', test.dragonZone === 'accepted' && test.zonesHaveDragon === true, JSON.stringify(test));
check('test: the trigger defaults come from the test ability map (Dragonbreath has its own)', test.breathTriggers > 0, String(test.breathTriggers));
check('test: the item map has the talisman belts', test.belt === true, String(test.belt));
const arg = child(['--rules', 'test']);
check('--rules test: the what-if modules read the test set', arg.dragonZone === 'accepted' && arg.belt === true, JSON.stringify(arg));
check('--rules test: the setting is passed on to child processes (MWI_RULES=test in the environment)', arg.env === 'test', String(arg.env));

// ---- No what-if module reads a map that has a live copy other than through gameData.mjs ----
const liveNames = new Set(readdirSync(path.join(DATA, 'live')).filter((f) => f.endsWith('.json')));
const files = [];
const walk = (dir) => { for (const f of readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.mjs')) files.push(p); } };
walk(path.join(root, 'tools/whatif'));
const direct = [];
for (const f of files) {
    if (path.basename(f) === 'gameData.mjs') continue;
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const m = line.match(/data\/(\w+\.json)/);
        if (m && liveNames.has(m[1]) && /with \{ type: 'json' \}|readFileSync/.test(line)) direct.push(`${path.relative(root, f)}:${i + 1}`);
    });
}
check('no what-if module imports or reads a map with a live copy directly (only tools/whatif/gameData.mjs)', direct.length === 0, direct.join(', '));

// ---- The page's request and the runner ----
const panel = await imp('src/whatif/panel.mjs');
const body = (rules) => panel.searchBody({ slots: [], goal: 'profit', budgets: {}, levers: ['equip'], rules });
check('request: a page on Test server sends options.rules = test', body('test').options.rules === 'test');
check('request: a page on Live server sends no rules field (the same request as before the switch)', !('rules' in body('live').options));
const R = await imp('tools/whatif/runner/server.mjs');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-rules-test-'));
try {
    const setups = [{ name: 'Alpha', player: {} }];
    const args = R.buildArgs({ setups, options: { rules: 'test' }, goal: 'profit', budgets: {}, levers: ['equip'] }, tmp);
    const at = args.indexOf('--rules');
    check('runner: options.rules = test reaches the search as --rules test', at >= 0 && args[at + 1] === 'test', args.join(' '));
    const argsLive = R.buildArgs({ setups, options: {}, goal: 'profit', budgets: {}, levers: ['equip'] }, tmp);
    check('runner: a request with no rules passes no --rules (the search runs live)', !argsLive.includes('--rules'));
} finally { if (existsSync(tmp)) rmSync(tmp, { recursive: true, force: true }); }

console.log(failed ? `FAIL ${failed}` : 'PASS: what-if rules.');
process.exit(failed ? 1 : 0);
