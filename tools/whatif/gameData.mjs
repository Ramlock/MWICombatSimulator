// The game maps the what-if tools read themselves (the --zone list, the books, the shrine token conversions, the trigger defaults, the
// style checks), from the set "Rules: live / test server" picks: the engine's own reading (src/combatsimulator/rulesSetting.mjs) and the
// engine's files. A map a test patch changes has its live copy in data/live/ (src/combatsimulator/dataSet.js swaps the same files), so under
// live rules that copy is read; every other map is one file for both sets (all of them now: data/live/ is gone). Read from disk, not imported: these
// tools run without the loader hooks. Each map is read once per process.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startRules } from '../../src/combatsimulator/rulesSetting.mjs';

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'combatsimulator', 'data');
export const RULES = startRules();
const maps = new Map();

// name: the map's file name without .json, e.g. 'itemDetailMap'.
export const gameMap = (name) => gameMapFor(name, RULES);

// The same map under a rules set this process did not start on ('live' or 'test'): the runner reads a places run's zone list by its request's
// Rules switch (tools/whatif/runner/places-job.mjs). dir: another data folder (tests).
export function gameMapFor(name, rules, dir = DATA) {
    const id = rules + ':' + dir + ':' + name;
    if (!maps.has(id)) {
        const live = path.join(dir, 'live', name + '.json');
        const file = rules === 'live' && existsSync(live) ? live : path.join(dir, name + '.json');
        maps.set(id, JSON.parse(readFileSync(file, 'utf8')));
    }
    return maps.get(id);
}
