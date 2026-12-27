// Test: the What-if window's Search ticks (which players in the simulation are searched) and the notice of a missing learned-ability list, without a page:
// the request, what is kept in the browser, whom the notice names (src/whatif/panel.mjs), the runner's arguments and its `request` summary, and the search
// itself on the synthetic scenario (tools/whatif/synthetic.mjs): a player who is not searched fights and gets no change.
// Usage: node tools/test/run-tests.mjs whatif-searched.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const panel = await imp('src/whatif/panel.mjs'), R = await imp('tools/whatif/runner/server.mjs');
let failed = 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

const slots = ['Ayla', 'Bram', 'Cora'].map((name, i) => ({ id: String(i + 1), name, json: JSON.stringify({ player: { attackLevel: 10 + i } }) }));
const own = { inventory: [{ itemHrid: '/items/x', count: 1 }], learnedAbilities: [{ abilityHrid: '/abilities/x', level: 3 }] };

// ---- The request ----
{
    const ask = { slots, goal: 'profit', budgets: { Ayla: 5, Bram: 6, Cora: 7 }, levers: ['equip'], exports: { Ayla: own, Bram: own } };
    const all = panel.searchBody(ask), one = panel.searchBody({ ...ask, players: ['Bram'] });
    check('request: with no choice given every player is searched, as before', same(all.players, ['Ayla', 'Bram', 'Cora']) && same(all.budgets, { Ayla: 5, Bram: 6, Cora: 7 }) && same(Object.keys(all.export), ['Ayla', 'Bram']));
    check('request: one searched player: the whole party is still sent, as it stands', same(one.setups.map((s) => [s.name, s.player.attackLevel]), [['Ayla', 10], ['Bram', 11], ['Cora', 12]]));
    check('request: only the searched player is in players, budgets and export', same(one.players, ['Bram']) && same(one.budgets, { Bram: 6 }) && same(Object.keys(one.export), ['Bram']), JSON.stringify([one.players, one.budgets]));
    check('request: no searched player with an export sends no export', !('export' in panel.searchBody({ ...ask, players: ['Cora'] })));
    check('request: the players keep the party\'s order, whatever order they are named in', same(panel.searchBody({ ...ask, players: ['Cora', 'Ayla'] }).players, ['Ayla', 'Cora']));
    check('request: another choice of players is another search to resume', panel.settingsKey(ask) !== panel.settingsKey({ ...ask, players: ['Bram'] }) && panel.settingsKey(ask) === panel.settingsKey({ ...ask, players: ['Ayla', 'Bram', 'Cora'] }));

    // ---- The runner ----
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif-searched-'));
    const args = R.buildArgs(one, dir), at = (k) => args[args.indexOf('--' + k) + 1];
    check('runner: the search gets the whole party\'s setups, and the searched player with their budget', fs.readdirSync(path.join(dir, 'setups')).filter((f) => f.endsWith('.json')).length === 3 && at('players') === 'Bram' && at('budgets') === 'Bram=6', args.join(' '));
    fs.rmSync(dir, { recursive: true, force: true });
    check('runner: the request summary names the players who are simulated only', same(R.requestShown(one).simulatedOnly, ['Ayla', 'Cora']) && same(R.requestShown(one).players, ['Bram']));
    check('runner: no such field when every player is searched, or the request names none', !('simulatedOnly' in R.requestShown(all)) && !('simulatedOnly' in R.requestShown({ ...all, players: undefined })));
}

// ---- What the browser keeps ----
{
    check('kept: the names taken off, each once, read back as written', same(panel.parseSearchOff(panel.searchOffText(['Cora', 'Ayla', 'Cora'])), ['Ayla', 'Cora']));
    check('kept: a tab with no character name ("Player 2") is never kept nor read; a name that only starts so is', panel.searchOffText(['Player 2', 'Player 12', 'Player 2x', 'Bram']) === '["Bram","Player 2x"]' && same(panel.parseSearchOff('["Player 3","Bram"]'), ['Bram']));
    check('kept: nothing, a broken text or another shape reads as nobody taken off', [null, '', '{', '{"a":1}', '"Bram"', 'null'].every((x) => same(panel.parseSearchOff(x), [])) && same(panel.parseSearchOff('[1,"","Bram",null]'), ['Bram']));
}

// ---- The notice: whom it names ----
{
    const on = { disabled: false, checked: true }, off = { disabled: false, checked: false }, greyed = { disabled: true, checked: false };
    const searched = [{ name: 'Ayla', kept: own }, { name: 'Bram', kept: null }, { name: 'Cora', kept: { inventory: own.inventory } }];
    check('notice: it names those with no export and those whose export has no learned-ability list', same(panel.noAbilityList(searched, on), ['Bram', 'Cora']));
    check('notice: nobody when every searched player has the list', same(panel.noAbilityList(searched.slice(0, 1), on), []));
    check('notice: nobody when the user unticked Abilities; still named when Abilities is off because nobody has a list', same(panel.noAbilityList(searched, off), []) && same(panel.noAbilityList(searched.slice(1), greyed), ['Bram', 'Cora']));
    check('export: what it holds is read per lever', panel.exportHolds(own, 'owned') && panel.exportHolds(own, 'abilities') && panel.exportHolds({ inventory: [] }, 'owned') && !panel.exportHolds({ inventory: [] }, 'abilities') && !panel.exportHolds({ learnedAbilities: [] }, 'owned') && !panel.exportHolds(null, 'abilities'));
    const t = (k) => k;
    check('export mark: both lists, items only, abilities only, none', same([own, { inventory: [] }, { learnedAbilities: [] }, null].map((k) => panel.exportStatus(k, t)), ['exportFromTracker', 'exportItemsOnly', 'exportAbilitiesOnly', 'exportFromNone']));
}

// ---- The strings ----
for (const l of ['en', 'pt', 'zh']) {
    const w = JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf;
    const keys = ['simulateTick', 'simulateTickFor', 'searchTick', 'searchTickFor', 'simulatedOnly', 'noSearched', 'noAbilities', 'exportItemsOnly', 'exportAbilitiesOnly'];
    check(`strings (${l}): each is there, the notice and the tick's name hold their player, and the notice has no "|" of its own (main.js splits on it)`, keys.every((k) => typeof w[k] === 'string' && w[k]) && w.noAbilities.split('{{players}}').length === 2 && w.searchTickFor.includes('{{player}}') && w.simulateTickFor.includes('{{player}}') && !w.noAbilities.includes('|'));
    check(`strings (${l}): the Players help says what the two toggles do, by their own names`, w.choicesNote.includes(w.simulateTick) && w.choicesNote.includes(w.searchTick));
}

// ---- The search, on the synthetic scenario (Alice, Bob, Cara), three rounds a stage ----
{
    const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
    const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
    const run = async (players) => (await runSynthetic(scenario, { players, budgets: players.map((p) => `${p}=${scenario.budgets[p]}`).join(','), 'max-rounds': 3 })).result;
    const one = await run(['Alice']), owners = (r) => [...new Set([...r.singles, ...r.steps, ...r.notConfirmed].map((s) => s.player))].sort();
    check('search: with one of three searched, the party simulated is still three', one.partySize === 3 && same(one.players, ['Alice']), JSON.stringify([one.partySize, one.players]));
    check('search: every change, food and drink is the searched player\'s', same(owners(one), ['Alice']) && same(Object.keys(one.best.foods), ['Alice']) && same(Object.keys(one.best.drinks), ['Alice']), JSON.stringify(owners(one)));
    const all = await run(['Alice', 'Bob', 'Cara']);
    check('search: with all three searched, all three get changes (the check above can tell)', same(owners(all), ['Alice', 'Bob', 'Cara']), JSON.stringify(owners(all)));
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
