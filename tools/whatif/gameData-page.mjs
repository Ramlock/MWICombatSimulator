// gameData.mjs in a page bundle: the same exports with nothing read from disk. package.json's "browser" field puts this file in place of gameData.mjs in
// every webpack bundle (the page, its workers, the page tests); Node never loads it. The maps are the very objects the engine imports, and dataSet.js, loaded
// first, puts the contents of the page's Rules setting in them. A worker gets its rules in its init message (src/whatif/searchWorker.mjs calls useRules,
// which swaps the same objects), so read RULES on the page only.
import { currentRules } from '../../src/combatsimulator/dataSet.js';
import abilityDetailMap from '../../src/combatsimulator/data/abilityDetailMap.json';
import actionDetailMap from '../../src/combatsimulator/data/actionDetailMap.json';
import combatStyleDetailMap from '../../src/combatsimulator/data/combatStyleDetailMap.json';
import combatTriggerConditionDetailMap from '../../src/combatsimulator/data/combatTriggerConditionDetailMap.json';
import itemDetailMap from '../../src/combatsimulator/data/itemDetailMap.json';

const MAPS = { abilityDetailMap, actionDetailMap, combatStyleDetailMap, combatTriggerConditionDetailMap, itemDetailMap };
export const RULES = currentRules();

export function gameMap(name) {
    if (!MAPS[name]) throw new Error(`gameData-page.mjs: ${name} is not imported (add it to MAPS)`);
    return MAPS[name];
}
