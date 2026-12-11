// Test: the engine prints nothing per Enrage stack. A look's run processes inherit its stdout (tools/whatif/node-shell.mjs, batch.mjs), and the
// runner writes that stdout into the search's log.txt, so a print per stack per enemy grew one log to 19 MB. One short real look at a place where a
// weak player cannot kill the monsters (they enrage) must write no Enrage line, and its figure must still come out.
// Usage: node tools/test/run-tests.mjs enrage-quiet.mjs   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enrage-quiet-'));
try {
    const setups = path.join(dir, 'setups');
    fs.mkdirSync(setups);
    const empty = (n) => Array.from({ length: n }, () => ({ itemHrid: '' }));
    fs.writeFileSync(path.join(setups, 'Alpha.json'), JSON.stringify({ name: 'Alpha', player: { attackLevel: 40, magicLevel: 1, meleeLevel: 40, rangedLevel: 1, defenseLevel: 40, staminaLevel: 40, intelligenceLevel: 1,
        equipment: [{ itemLocationHrid: '/item_locations/main_hand', itemHrid: '/items/cheese_sword', enhancementLevel: 0 }] },
        food: { '/action_types/combat': empty(3) }, drinks: { '/action_types/combat': empty(3) }, abilities: Array.from({ length: 5 }, () => ({ abilityHrid: '', level: 1 })) }));
    fs.writeFileSync(path.join(setups, 'party.txt'), 'Alpha\n');
    const prices = path.join(root, 'tools', 'calibration', 'marketplace-2026-11-03.json');
    const key = '/actions/combat/smelly_planet#2';
    const spec = { goal: 'profit', players: 1, seeds: [1], hours: 10, comdrop: 20, comexp: 20, cacheFrom: [], items: [{ key, zone: '/actions/combat/smelly_planet', tier: 2, setupsDir: setups, prices, ops: [] }] };
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec));
    const out = path.join(dir, 'out');
    const r = spawnSync(process.execPath, [path.join(root, 'tools', 'whatif', 'look.mjs'), '--out', out, '--spec', path.join(dir, 'spec.json')], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    const text = (r.stdout || '') + (r.stderr || '');
    const enrage = text.split(/\r?\n/).filter((l) => /Enrage/.test(l)).length;
    check('the look ends with exit code 0', r.status === 0, `exit ${r.status}: ${text.slice(-600)}`);
    const look = fs.existsSync(path.join(out, 'look.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'look.json'), 'utf8')) : null;
    // The player dies there (deaths per player-hour well above 0): the monsters outlive their enrage time, so the old print would have fired.
    check('the place is one where the player dies (the monsters live long enough to enrage)', look?.figures?.[key]?.deathsPerPlayerHour > 1, JSON.stringify(look?.figures?.[key]));
    check('no Enrage line reaches the look\'s output (was one per stack per enemy)', enrage === 0, `${enrage} lines`);
    check('the output stays small (under 4 KB)', text.length < 4096, `${text.length} bytes`);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
