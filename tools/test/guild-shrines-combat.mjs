// Test: in a fight only the combat guild shrines count (isCombat in the game data); a skilling one changes no stat and no result, and its level stays in the setup.
// The player is built as the page, the What-if and the calibration build it (createSimPlayer). Generic setup, no private data.
// Usage: node tools/test/run-tests.mjs guild-shrines-combat        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const { getTimeZeroPlayer } = await import(pathToFileURL(path.join(root, 'src/simSetup.js')).href);
const shrines = Object.values(JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data/guildBuffDetailMap.json'), 'utf8')));

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra))); if (!cond) failed++; };
const dto = (guildBuffs) => ({
    hrid: 'player1', staminaLevel: 80, intelligenceLevel: 80, attackLevel: 80, meleeLevel: 80, defenseLevel: 80, rangedLevel: 80, magicLevel: 80, equipment: {}, food: [null, null, null], drinks: [null, null, null],
    abilities: [null, null, null, null, null], houseRooms: {}, labyrinthUpgrades: {}, guildBuffs, achievements: {}, debuffOnLevelGap: 0,
});
// The combat stats and the buffs in force at the start of a fight.
const atStart = (guildBuffs) => { const p = getTimeZeroPlayer(dto(guildBuffs), { zoneHrid: '/actions/combat/fly', difficultyTier: 0 }, null, { mooPass: false, comExp: 0, comDrop: 0, personalBuffs: [] }); return JSON.stringify([p.combatDetails, p.combatBuffs]); };
const none = atStart({});
check('the data has combat and skilling shrines', shrines.some((s) => s.isCombat) && shrines.some((s) => !s.isCombat));
for (const { hrid, isCombat } of shrines) {
    const same = atStart({ [hrid]: 10 }) === none;
    check(isCombat ? `${hrid}: a combat shrine changes the fight` : `${hrid}: a skilling shrine changes nothing in the fight`, same === !isCombat);
}
const levels = Object.fromEntries(shrines.map((s) => [s.hrid, 10])), combatOnly = Object.fromEntries(shrines.filter((s) => s.isCombat).map((s) => [s.hrid, 10]));
const setup = structuredClone(levels);
check('every shrine at 10 fights as the combat ones at 10', atStart(setup) === atStart(combatOnly));
check('the levels in the setup stay as they were', JSON.stringify(setup) === JSON.stringify(levels));
console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
