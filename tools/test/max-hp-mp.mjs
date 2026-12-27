// Test: maximum HP and MP are rounded to the nearest whole number, as the game sends them (docs/codebase/toolasha-loot-tracker.md, "Max HP
// and MP rounding"). The expected figures are hand-worked from the formula, or sent by the game where said, never the engine's output.
// Usage: node tools/test/max-hp-mp.mjs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src/combatsimulator', p)).href;
const { default: CombatUnit } = await import(src('combatUnit.js'));
const { default: Monster } = await import(src('monster.js'));

let failed = 0;
const check = (name, got, want) => { const ok = got === want; console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ` got ${got}, want ${want}`)); if (!ok) failed++; };

// A unit at Stamina and Intelligence 100, so 10 x (10 + 100) = 1100 before the flat stat and the ratio.
const unit = (flat, ratio, buffRatio = 0) => {
    const u = new CombatUnit();
    u.isPlayer = true; u.staminaLevel = u.intelligenceLevel = 100;
    Object.assign(u.combatDetails.combatStats, { maxHitpoints: flat, maxManapoints: flat, maxHitpointsRatio: ratio, maxManapointsRatio: ratio });
    for (const stat of ['hitpoints', 'manapoints']) if (buffRatio) u.combatBuffs[stat] = { uniqueHrid: '/buff_uniques/' + stat, typeHrid: '/buff_types/max_' + stat, ratioBoost: buffRatio, flatBoost: 0 };
    u.updateCombatDetails();
    return u.combatDetails;
};
// (1100 + 622.5) x 1.02 = 1756.95; (1100 + 592.5) x 1.02 = 1726.35; (1100 + 100) x 1.04 = 1248.
for (const [what, args] of [['the stat', [622.5, 0.02]], ['a buff', [622.5, 0, 0.02]]]) {
    check(`HP: 1756.95 with the ratio from ${what} is 1757`, unit(...args).maxHitpoints, 1757);
    check(`MP: 1756.95 with the ratio from ${what} is 1757`, unit(...args).maxManapoints, 1757);
}
check('HP: 1726.35 is 1726', unit(592.5, 0.02).maxHitpoints, 1726);
check('MP: 1726.35 is 1726', unit(592.5, 0.02).maxManapoints, 1726);
check('HP: a whole number stays', unit(100, 0.04).maxHitpoints, 1248);
check('MP: a whole number stays', unit(100, 0.04).maxManapoints, 1248);

// Labyrinth monsters, as the game sent them: 10 x (10 + 100 x room / 100) x 4, a whole number that floating point leaves just below itself.
for (const [name, room, sent] of [['siren', 114, 4960], ['dryad', 114, 4960], ['frost_sniper', 114, 4960], ['giant_mantis', 113, 4920], ['siren', 100, 4400]]) {
    const m = new Monster('/monsters/' + name, 0, room);
    m.updateCombatDetails();
    check(`${name}, Labyrinth room ${room}: HP ${sent}`, m.combatDetails.maxHitpoints, sent);
    check(`${name}, Labyrinth room ${room}: MP ${sent}`, m.combatDetails.maxManapoints, sent);
}
process.exit(failed ? 1 : 0);
