// The game's records the planner reads, and the rules made from them: the live server's by default.
//
// src/combatsimulator/data/live/ holds the live server's copy of a record where the two servers differ; data/ holds the test server's
// there, and the only copy of a record with none in live/ (talismanInfo.json, the same on both). The fork's main has the talisman map
// in live/ (since the test server's records moved into data/); a tree from before that holds only the live map, in data/. Every driver
// loads the records through here, so a merge of main can never switch the planner to the test server's rules unseen.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeRules } from './rules.mjs';

export const DATA = fileURLToPath(new URL('../../../src/combatsimulator/data/', import.meta.url));

// server: 'live' (default): the live/ copy where there is one, else data/'s; 'test': data/'s
export function dataPath(name, server = 'live') {
    if (server !== 'live' && server !== 'test') throw new Error(`no server "${server}": live or test`);
    const live = DATA + 'live/' + name;
    return server === 'live' && existsSync(live) ? live : DATA + name;
}
export const readData = (name, server = 'live') => JSON.parse(readFileSync(dataPath(name, server), 'utf8'));

// The item records: the live copy's, with an item it lacks (the talisman cores and orbs, on main) taken from data/.
export const readItems = (server = 'live') => ({ ...JSON.parse(readFileSync(DATA + 'itemDetailMap.json', 'utf8')), ...(server === 'live' ? readData('itemDetailMap.json', 'live') : {}) });

// The planner's rules from the game's records (rules.mjs's makeRules), the live server's unless server is 'test'.
export const loadRules = (params = {}, { server = 'live', talismanType } = {}) =>
    makeRules(readData('talismanModifierDetailMap.json', server), readData('talismanInfo.json', server), params, talismanType);
