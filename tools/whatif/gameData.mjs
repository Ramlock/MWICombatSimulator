// The game maps the what-if tools read themselves (the --zone list, the books, the shrine token conversions, the trigger defaults, the
// style checks), from the set "Rules: live / test server" picks: the engine's own reading (src/combatsimulator/rulesSetting.mjs) and the
// engine's files. A map the patch changed has its live copy in data/live/ (src/combatsimulator/dataSet.js swaps the same files), so under
// live rules that copy is read; every other map is one file for both sets and is imported as before. Read from disk, not imported: these
// tools run without the loader hooks. Each map is read once per process.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startRules } from '../../src/combatsimulator/rulesSetting.mjs';

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'combatsimulator', 'data');
export const RULES = startRules();
const maps = new Map();

// name: the map's file name without .json, e.g. 'itemDetailMap'.
export function gameMap(name) {
    if (!maps.has(name)) {
        const live = path.join(DATA, 'live', name + '.json');
        const file = RULES === 'live' && existsSync(live) ? live : path.join(DATA, name + '.json');
        maps.set(name, JSON.parse(readFileSync(file, 'utf8')));
    }
    return maps.get(name);
}
