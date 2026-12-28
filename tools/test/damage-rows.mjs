// Test: the damage table's rows for Echo's repeats and Overkill's carried damage (src/damageRows.mjs, SimResult.talismanHits): on one seed the hits recorded are the
// very ones from before these rows existed, the rows add up to them, and each new row holds what the engine really dealt. A made-up mage.
// Usage: node tools/test/run-tests.mjs damage-rows.mjs        Exit code 0 on pass, 1 on fail.
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = async (p) => import(pathToFileURL(path.join(root, 'src', p)).href);
const { createSimPlayer, buildExtraBuffs } = await src('simSetup.js');
const { default: CombatSimulator } = await src('combatsimulator/combatSimulator.js');
const { default: CombatUtilities } = await src('combatsimulator/combatUtilities.js');
const { default: Zone } = await src('combatsimulator/zone.js');
const { default: Ability } = await src('combatsimulator/ability.js');
const { default: Equipment } = await src('combatsimulator/equipment.js');
const { damageRows } = await src('damageRows.mjs').catch(() => ({})); // absent on the engine the pin below is taken from

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra))); if (!cond) failed++; };
const lcg = (seed) => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

// Five hours on Swamp Planet at tier 2 with single-target and area abilities. seen: what each hit the player landed really was, told by the engine's own calls.
const LINES = [{ modifier: 'echo', grade: 6 }, { modifier: 'overkill', grade: 6 }];
async function run(lines, seed) {
    const zone = new Zone('/actions/combat/swamp_planet', 2);
    const dto = {
        hrid: 'player1', staminaLevel: 90, intelligenceLevel: 90, attackLevel: 100, meleeLevel: 60, defenseLevel: 100, rangedLevel: 60, magicLevel: 110,
        equipment: { '/equipment_types/main_hand': new Equipment('/items/blooming_trident', 5), '/equipment_types/body': new Equipment('/items/royal_nature_robe_top', 5) },
        food: [null, null, null], drinks: [null, null, null],
        abilities: [null, ...['toxic_pollen', 'entangle', 'fireball', 'flame_blast'].map((a) => new Ability('/abilities/' + a, 40))],
        houseRooms: {}, labyrinthUpgrades: {}, guildBuffs: {}, achievements: {}, debuffOnLevelGap: 0, talismans: { power: 0.2, lines },
    };
    const seen = { echo: { casts: 0, misses: 0, damage: 0 }, overkill: 0 };
    const random = Math.random, attack = CombatUtilities.processAttack;
    Math.random = lcg(seed);
    CombatUtilities.processAttack = function (source, target, effect, shared, isParry, echo) {
        const r = attack.apply(this, arguments);
        if (source.isPlayer) {
            if (echo) { seen.echo.casts++; if (r.didHit) seen.echo.damage += r.damageDone; else seen.echo.misses++; }
            seen.overkill += r.damageDone - r.hitDamageDone;
        }
        return r;
    };
    try {
        const result = await new CombatSimulator([createSimPlayer(dto, zone, null, buildExtraBuffs({ mooPass: false, comExp: 0, comDrop: 0, personalBuffs: [] }))], zone, null, {}).simulate(5 * 3600e9);
        return { result, seen };
    } finally { Math.random = random; CombatUtilities.processAttack = attack; }
}
const add = (rows) => Object.values(rows).reduce((t, r) => ({ casts: t.casts + r.casts, misses: t.misses + r.misses, damage: t.damage + r.damage }), { casts: 0, misses: 0, damage: 0 });
const same = (a, b) => ['casts', 'misses', 'damage'].every((k) => Math.abs(a[k] - b[k]) < 1e-6);

const { result, seen } = await run(LINES, 20261228);
const sha = createHash('sha256').update(JSON.stringify([result.attacks, result.deaths, result.encounters, result.experienceGained])).digest('hex');
// Taken on commit ac4c8f82, the engine before the talisman parts were recorded; an engine change that moves this run re-pins it here.
const PIN = '9ea34e7605ead9fcabe580a3f91388828bdb4fddcfea4b08e84d00a8bc749694';
if (process.argv.includes('--pin')) { console.log(sha); process.exit(0); }
check('the hits, kills and experience of the run are the ones from before the new rows', sha === PIN, sha);

const total = { new: { casts: 0, misses: 0, damage: 0 }, old: { casts: 0, misses: 0, damage: 0 } }, echo = { casts: 0, misses: 0, damage: 0 };
let overkill = 0, perTarget = true, noNegative = true;
const into = (t, r) => { for (const k of ['casts', 'misses', 'damage']) t[k] += r[k]; };
for (const [target, abilities] of Object.entries(result.attacks.player1)) {
    // The sums as the table made them before: each ability's counts, whole.
    const before = add(Object.fromEntries(Object.entries(abilities).map(([a, h]) => [a, { casts: Object.values(h).reduce((x, y) => x + y, 0), misses: h.miss ?? 0, damage: Object.entries(h).reduce((x, [d, n]) => x + (d === 'miss' ? 0 : d * n), 0) }])));
    const rows = damageRows(abilities, result.talismanHits?.player1?.[target]), after = add(rows);
    perTarget &&= same(before, after); noNegative &&= Object.values(rows).every((r) => r.casts >= 0 && r.misses >= 0 && r.damage >= 0);
    into(total.old, before); into(total.new, after); if (rows.echo) into(echo, rows.echo); overkill += rows.overkill?.damage ?? 0;
}
console.log('     total ' + JSON.stringify(total.new) + ' echo ' + JSON.stringify(echo) + ' overkill ' + overkill);
check('old rows and new rows add up to the same total, for each monster and for all', perTarget && same(total.old, total.new) && total.new.damage > 0, total);
check('no row goes below zero', noNegative);
check('Echo\'s row holds every repeat the engine made, misses included', echo.casts > 50 && echo.misses > 0 && same(echo, seen.echo), { echo, seen: seen.echo });
check('Overkill\'s row holds exactly the damage carried over', overkill > 0 && Math.abs(overkill - seen.overkill) < 1e-6, { overkill, seen: seen.overkill });

const bare = await run([], 20261228);
check('without the two lines nothing is kept apart, and there is no new row', bare.result.talismanHits === undefined && Object.values(bare.result.attacks.player1).every((a) => { const r = damageRows(a, undefined); return !r.echo && !r.overkill && Object.keys(r).join() === Object.keys(a).join(); }));

// By hand: 3 hits of 100 and a miss, one of the hits and the miss are Echo's, and 30 of the damage is Overkill's.
const byHand = damageRows({ x: { 100: 3, miss: 1 }, y: { 7: 2 } }, { x: { echo: { 100: 1, miss: 1 }, overkill: 30 } });
check('by hand: 300 damage is 170, 100 of Echo and 30 of Overkill', JSON.stringify(byHand) === JSON.stringify({ x: { casts: 2, misses: 0, damage: 170 }, echo: { casts: 2, misses: 1, damage: 100 }, overkill: { casts: 0, misses: 0, damage: 30 }, y: { casts: 2, misses: 0, damage: 14 } }), byHand);
process.exit(failed ? 1 : 0);
