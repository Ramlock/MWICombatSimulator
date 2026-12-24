// Test: the final patch notes of the "Talismans, Dragon Planet, and Constellation Temple" patch (2026-12-23) against the test server's rules and
// data. Every expected figure is the notes' (or, where said, the game client's own text), never the engine's output. The rules the notes add have
// both sides checked: the flag off leaves the live engine as it was. Also: the live copies of the maps the merge changed, and upstream's
// slottedTalismans read from both places an export has carried them. Generic setups, Math.random fixed where a roll matters.
// Usage: node tools/test/patch-notes-1223.mjs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

process.env.MWI_RULES = 'test'; // this process runs under the test server's set
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src', p)).href;
const json = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));
const DATA = 'src/combatsimulator/data/';

const { PATCH_RULES, UNVERIFIED_NOTES } = await import(src('combatsimulator/patchRules.js'));
const T = await import(src('combatsimulator/talismans.js'));
const { default: CombatSimulator } = await import(src('combatsimulator/combatSimulator.js'));
const { default: CombatUtilities } = await import(src('combatsimulator/combatUtilities.js'));
const { default: Monster } = await import(src('combatsimulator/monster.js'));
const { default: Ability } = await import(src('combatsimulator/ability.js'));
const { default: Zone } = await import(src('combatsimulator/zone.js'));
const { default: Equipment } = await import(src('combatsimulator/equipment.js'));
const { default: SimResult } = await import(src('combatsimulator/simResult.js'));
const { buildExtraBuffs, createZoneAndLabyrinth, createSimPlayer, startPlayerAtTimeZero } = await import(src('simSetup.js'));

let failed = 0;
const check = (name, fn) => {
    let ok = false, info = '';
    try { const r = fn(); ok = Array.isArray(r) ? r[0] === true : r === true; if (Array.isArray(r)) info = r[1] ?? ''; } catch (e) { info = 'threw ' + (e?.stack ?? e); }
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + (typeof info === 'string' ? info : JSON.stringify(info))));
    if (!ok) failed++;
};
const withFlag = (key, value, fn) => { const was = PATCH_RULES[key]; PATCH_RULES[key] = value; try { return fn(); } finally { PATCH_RULES[key] = was; } };
const withRandom = (r, fn) => { const real = Math.random; let n = 0; Math.random = () => (typeof r === 'function' ? r(n++) : r); try { return fn(); } finally { Math.random = real; } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

const ZONE = { zoneHrid: '/actions/combat/fly', difficultyTier: 0 };
const { zone, labyrinth } = createZoneAndLabyrinth(ZONE, null);
const extra = buildExtraBuffs({ mooPass: false, comExp: 0, comDrop: 0, personalBuffs: [] });
const player = (weapon, hrid = 'player1') => startPlayerAtTimeZero(createSimPlayer({
    hrid, staminaLevel: 100, intelligenceLevel: 100, attackLevel: 100, meleeLevel: 100, defenseLevel: 100, rangedLevel: 100, magicLevel: 100,
    equipment: { ['/equipment_types/' + (weapon === 'taurus_slasher' ? 'two_hand' : 'main_hand')]: new Equipment('/items/' + weapon, 0) },
    food: [null, null, null], drinks: [null, null, null], abilities: [null, null, null, null, null],
    houseRooms: {}, labyrinthUpgrades: {}, guildBuffs: {}, achievements: {}, debuffOnLevelGap: 0,
}, zone, labyrinth, extra));
const monster = (armor = 0) => { const m = new Monster('/monsters/fly', 0, 0); m.reset(0); m.combatDetails.maxHitpoints = m.combatDetails.currentHitpoints = 1e7; m.combatDetails.totalArmor = armor; return m; };
const sim = (players, enemies) => {
    const s = new CombatSimulator(players, new Zone(ZONE.zoneHrid, 0), null, {});
    s.simulationTime = 0; s.players = players; s.enemies = enemies;
    for (const m of enemies) s.simResult.updateTimeSpentAlive(m.hrid, true, 0);
    return s;
};
// The damage each enemy took from one auto attack of a player with this weapon, every roll 0.2 (it hits; Pierce's 25 % succeeds).
const autoAttack = (weapon, enemies) => { const p = player(weapon), s = sim([p], enemies); withRandom(0.2, () => s.processAutoAttackEvent({ source: p })); return enemies.map((m) => 1e7 - m.combatDetails.currentHitpoints); };

// ---- Chaotic Flail: "Mayhem now also makes auto-attacks against the last enemy deal 5% more damage, even when facing a single enemy." ----
const LAST = 'LAST_ENEMY_AUTO_ATTACK';
check('mayhem: one enemy, 5 % more damage on the test server than live', () => {
    const l = withFlag(LAST, false, () => autoAttack('chaotic_flail', [monster()])[0]), t = withFlag(LAST, true, () => autoAttack('chaotic_flail', [monster()])[0]);
    return [l > 50 && Math.abs(t - 1.05 * l) <= 1.05, { l, t }];
});
check('mayhem: a hit on the first of two enemies is not raised', () => {
    const l = withFlag(LAST, false, () => autoAttack('chaotic_flail', [monster(), monster()])), t = withFlag(LAST, true, () => autoAttack('chaotic_flail', [monster(), monster()]));
    return [l[0] > 0 && t[0] === l[0] && t[1] === 0, { l, t }];
});
check('mayhem: with the first enemy dead, the one left is the last', () => {
    const run = () => { const dead = monster(); dead.combatDetails.currentHitpoints = 0; return autoAttack('chaotic_flail', [monster(), dead])[0]; };
    const l = withFlag(LAST, false, run), t = withFlag(LAST, true, run);
    return [l > 50 && Math.abs(t - 1.05 * l) <= 1.05, { l, t }];
});
check('last enemy: a weapon with neither Mayhem nor Pierce gets nothing', () => {
    const l = withFlag(LAST, false, () => autoAttack('regal_sword', [monster(1000)])[0]), t = withFlag(LAST, true, () => autoAttack('regal_sword', [monster(1000)])[0]);
    return [l > 0 && l === t, { l, t }];
});
// ---- Sundering Crossbow: "Pierce now also gives auto-attacks against the last enemy 10% armor penetration, even when facing a single enemy." ----
// 1000 armor lets 100 / 1100 of the damage through; with 10 % penetration 100 / (100 + 1000 / 1.1).
const PIERCED = 1100 / (100 + 1000 / 1.1);
check('pierce: one enemy, 10 % armor penetration on the test server', () => {
    const l = withFlag(LAST, false, () => autoAttack('sundering_crossbow', [monster(1000)])[0]), t = withFlag(LAST, true, () => autoAttack('sundering_crossbow', [monster(1000)])[0]);
    return [l > 20 && Math.abs(t - PIERCED * l) <= 2, { l, t, want: PIERCED * l }];
});
check('pierce: two enemies, only the second (the last) is hit with the penetration', () => {
    const l = withFlag(LAST, false, () => autoAttack('sundering_crossbow', [monster(1000), monster(1000)])), t = withFlag(LAST, true, () => autoAttack('sundering_crossbow', [monster(1000), monster(1000)]));
    return [l[0] === l[1] && t[0] === l[0] && Math.abs(t[1] - PIERCED * l[1]) <= 2, { l, t }];
});
check('last enemy: an ability is no auto attack, so it gets neither', () => {
    const hit = (weapon) => { const m = monster(1000); withRandom(0.01, () => CombatUtilities.processAttack(player(weapon), m, new Ability('/abilities/poke', 1).abilityEffects[0], { lastEnemy: true })); return m.combatDetails.currentHitpoints; };
    return ['chaotic_flail', 'sundering_crossbow'].every((w) => withFlag(LAST, true, () => hit(w)) === withFlag(LAST, false, () => hit(w)));
});

// ---- Regal Sword: "Parry now also heals the lowest HP% ally for 100 HP." ----
const HEAL = 'PARRY_HEALS_LOWEST_ALLY';
const party = () => {
    const ps = [player('regal_sword', 'player1'), player('chaotic_flail', 'player2'), player('chaotic_flail', 'player3')];
    ps.forEach((p, i) => { p.combatDetails.maxHitpoints = 1000 * (i + 1); p.combatDetails.currentHitpoints = [900, 1100, 1200][i]; }); // 90 %, 55 %, 40 %: the lowest share is not the lowest HP
    return ps;
};
const hpAfter = (attackWith, players = party()) => { const m = monster(), s = sim(players, [m]); withRandom(0.01, () => attackWith(s, m)); return { hp: players.map((p) => p.combatDetails.currentHitpoints), gained: s.simResult.hitpointsGained, dealt: 1e7 - m.combatDetails.currentHitpoints }; };
const byAuto = (s, m) => s.processAutoAttackEvent({ source: m });
const byAbility = (s, m) => s.processAbilityDamageEffect(m, new Ability('/abilities/poke', 1), new Ability('/abilities/poke', 1).abilityEffects[0]);
for (const [name, how] of [['an auto attack', byAuto], ['an ability', byAbility]]) {
    check(`parry heal: test, parrying ${name} heals the ally with the lowest HP share for 100`, () => withFlag(HEAL, true, () => { const r = hpAfter(how); return [r.dealt > 0 && r.hp.join() === '900,1100,1300' && r.gained.player3?.parry === 100, r]; }));
    check(`parry heal: live, parrying ${name} heals nobody`, () => withFlag(HEAL, false, () => { const r = hpAfter(how); return [r.dealt > 0 && r.hp.join() === '900,1100,1200' && !r.gained.player3?.parry, r]; }));
}
check('parry heal: never above the maximum, and a dead ally is not healed', () => withFlag(HEAL, true, () => {
    const ps = party(); ps[2].combatDetails.currentHitpoints = 0; ps[1].combatDetails.maxHitpoints = 1130; ps[0].combatDetails.maxHitpoints = 900;
    const r = hpAfter(byAuto, ps);
    return [r.hp.join() === '900,1130,0' && r.gained.player2?.parry === 30, r];
}));

// ---- Taurus Slasher's Finisher (client text: "Deals {{value}} more damage to enemies below 50% HP"; upstream's data: 30 %) ----
check('finisher: 30 % more damage to a target under half its HP, none above; off a player with none', () => {
    const at = (weapon, share) => { const m = monster(); m.combatDetails.currentHitpoints = 1e7 * share; withRandom(0.2, () => CombatUtilities.processAttack(player(weapon), m)); return 1e7 * share - m.combatDetails.currentHitpoints; };
    const high = at('taurus_slasher', 0.9), low = at('taurus_slasher', 0.4);
    return [high > 50 && Math.abs(low - 1.3 * high) <= 1.3 && at('regal_sword', 0.9) === at('regal_sword', 0.4), { high, low }];
});

// ---- Difficulty tiers, first casts, dungeons ----
const fly = (tier) => { const m = new Monster('/monsters/fly', tier, 0); m.reset(0); return m; };
const flyData = json(DATA + 'combatMonsterDetailMap.json')['/monsters/fly'];
check('tiers: experience x1.6 / 2.5 / 3.7 / 5.2 / 7 at T1 to T5', () => { const got = [1, 2, 3, 4, 5].map((t) => fly(t).experience / (flyData.experience + 5 * t)); return [[1.6, 2.5, 3.7, 5.2, 7].every((x, i) => near(got[i], x)), got]; });
check('tiers: Stamina +50 % per tier', () => [1, 2, 5].every((t) => near(fly(t).staminaLevel, (1 + 0.5 * t) * (flyData.combatDetails.staminaLevel + 20 * t))));
check('first casts: 30-70 % of the cooldown left, 10-40 % for a special ability, in the Labyrinth too', () => {
    const left = (hrid, r, roomLevel) => { const m = new Monster('/monsters/fly', 0, roomLevel); const a = new Ability(hrid, 1); m.abilities = [a]; withRandom(r, () => m.reset(0)); return (a.lastUsed + a.cooldownDuration) / a.cooldownDuration; };
    const got = [0, 100].flatMap((room) => [left('/abilities/poke', 0, room), left('/abilities/poke', 1, room), left('/abilities/speed_aura', 0, room), left('/abilities/speed_aura', 1, room)]);
    return [[0.3, 0.7, 0.1, 0.4, 0.3, 0.7, 0.1, 0.4].every((x, i) => near(got[i], x, 1e-6)), got];
});
const actions = json(DATA + 'actionDetailMap.json'), liveActions = json(DATA + 'live/actionDetailMap.json');
const dungeons = (map) => Object.values(map).filter((a) => a.combatZoneInfo?.isDungeon);
check('dungeons: no Wisdom bonus on the test server, 20 % live', () => dungeons(actions).length === 5 && dungeons(actions).every((a) => !(a.buffs ?? []).some((b) => b.typeHrid === '/buff_types/wisdom')) && dungeons(liveActions).length === 4 && dungeons(liveActions).every((a) => a.buffs.some((b) => b.typeHrid === '/buff_types/wisdom' && b.flatBoost === 0.2)));
check('experience: a skill\'s own bonus multiplies with Wisdom', () => {
    const p = player('regal_sword'); p.combatDetails.combatStats.combatExperience = 0.3; p.combatDetails.combatStats.meleeExperience = 0.1;
    const r = new SimResult(new Zone(ZONE.zoneHrid, 0), 1); r.addExperienceGain(p, 1000);
    const q = player('regal_sword'); q.combatDetails.combatStats.combatExperience = 0; q.combatDetails.combatStats.meleeExperience = 0;
    const r0 = new SimResult(new Zone(ZONE.zoneHrid, 0), 1); r0.addExperienceGain(q, 1000);
    return [near(r.experienceGained.player1.melee / r0.experienceGained.player1.melee, 1.3 * 1.1), [r.experienceGained, r0.experienceGained]];
});

// ---- Constellation Temple and Dragon Planet ----
check('Constellation Temple: 50 waves, its 6 bosses; every wave of it builds', () => {
    const z = new Zone('/actions/combat/constellation_temple', 2), seen = new Set(); let waves = 0;
    for (let i = 0; i < 50; i++) { const ms = z.getNextWave(); waves++; ms.forEach((m) => { m.reset(0); seen.add(m.hrid.slice(10)); }); }
    return [z.dungeonSpawnInfo.maxWaves === 50 && z.dungeonsCompleted === 0 && ['pegasus', 'gemini', 'leo', 'taurus', 'draco', 'orion'].every((b) => seen.has(b)), [...seen]];
});
check('Dragon Planet: its three dragons and the Elder Dragon boss each have Dragonbreath', () => {
    const f = actions['/actions/combat/dragon_planet'].combatZoneInfo.fightInfo, m = json(DATA + 'combatMonsterDetailMap.json');
    const names = [...f.randomSpawnInfo.spawns, ...f.bossSpawns].map((s) => s.combatMonsterHrid);
    return [['frostfire_dragon', 'evergreen_dragon', 'sky_dragon', 'elder_dragon'].every((d) => names.includes('/monsters/' + d) && m['/monsters/' + d].abilities.some((a) => a.abilityHrid === '/abilities/dragonbreath')), names];
});
check('Overall Resistance: the average of armor and the average elemental resistance', () => { const d = player('regal_sword').combatDetails; return near(d.totalOverallResistance, (d.totalArmor + (d.totalWaterResistance + d.totalNatureResistance + d.totalFireResistance) / 3) / 2); });

// ---- Shield Bash and Provoke ----
check('Provoke: 4 % per 100 Overall Resistance at level 1, more with its level, 50 % at most, for 6 s', () => {
    const lost = (level, resistance) => {
        const p = player('regal_sword'), m = monster(), s = sim([p], [m]);
        s.processAbilityBuffEffect(p, new Ability('/abilities/provoke', level), new Ability('/abilities/provoke', level).abilityEffects[0]);
        p.combatDetails.totalOverallResistance = resistance;
        s.applyProvokeExpose(m, p, { didHit: true });
        const b = Object.values(m.combatBuffs).filter((x) => x.uniqueHrid.startsWith('/buff_uniques/provoke_expose'));
        return { n: b.length, share: -b[0].ratioBoost, s: b[0].duration / 1e9 };
    };
    const a = lost(1, 100), b = lost(1, 300), c = lost(51, 100), d = lost(1, 5000);
    return [a.n === 4 && near(a.share, 0.04) && near(b.share, 0.12) && c.share > a.share && near(d.share, 0.5) && a.s === 6, { a, b, c, d }];
});
check('Provoke: the page no longer lists its Expose as the same for every level', () => !UNVERIFIED_NOTES.includes('provokePerLevel') && ['en', 'pt', 'zh'].every((l) => !json(`locales/${l}/common.json`).rulesSwitch.notes.provokePerLevel));
check('Shield Bash: 100 % of Overall Resistance, none of armor; armor and each resistance up by 20 % of the damage dealt, 10 s', () => {
    const [hit, buffs] = new Ability('/abilities/shield_bash', 1).abilityEffects;
    const p = player('regal_sword'), s = sim([p], [monster()]);
    const before = { ...p.combatDetails }; p.lastDamageDone = 500;
    s.processAbilityBuffEffect(p, new Ability('/abilities/shield_bash', 1), buffs);
    const up = ['totalArmor', 'totalWaterResistance', 'totalNatureResistance', 'totalFireResistance'].map((k) => p.combatDetails[k] - before[k]);
    return [hit.overallResistanceDamageRatio === 1 && hit.armorDamageRatio === 0 && up.every((x) => near(x, 100)) && buffs.buffs.every((b) => b.duration === 10e9), { up }];
});

// ---- Gear figures the notes give: [item, stat, live, test] ----
const items = json(DATA + 'itemDetailMap.json'), liveItems = json(DATA + 'live/itemDetailMap.json');
const GEAR = [['chaotic_flail', 'smashAccuracy', 0.75, 0.8], ['sundering_crossbow', 'rangedDamage', 1.2, 1.24], ['regal_sword', 'slashDamage', 1.55, 1.6],
    ...['stabDamage', 'slashDamage'].flatMap((s) => [['maelstrom_plate_body', s, 0.25, 0.28], ['maelstrom_plate_legs', s, 0.2, 0.22]]), ['maelstrom_plate_body', 'smashDamage', 0.28, 0.32], ['maelstrom_plate_legs', 'smashDamage', 0.22, 0.25],
    ['kraken_tunic', 'rangedDamage', 0.15, 0.18], ['kraken_chaps', 'rangedDamage', 0.12, 0.14],
    ...['stabAccuracy', 'slashAccuracy', 'smashAccuracy'].flatMap((s) => [['anchorbound_plate_body', s, 0.18, 0.21], ['anchorbound_plate_legs', s, 0.15, 0.17]]), ['anchorbound_plate_body', 'autoAttackDamage', 0.08, 0.09], ['anchorbound_plate_legs', 'autoAttackDamage', 0.08, 0.09]];
check('gear: every figure of the notes, before and after', () => { const bad = GEAR.filter(([i, s, l, t]) => liveItems['/items/' + i].equipmentDetail.combatStats[s] !== l || items['/items/' + i].equipmentDetail.combatStats[s] !== t); return [bad.length === 0, bad]; });
check('gear: every bow attacks each 3 s (3.2 s live)', () => { const bows = (m) => Object.values(m).filter((i) => i.hrid.match(/_bow(_refined)?$/) && i.equipmentDetail).map((i) => i.equipmentDetail.combatStats.attackInterval / 1e9); return [bows(items).length >= 10 && bows(items).every((x) => x === 3) && bows(liveItems).every((x) => x === 3.2), [bows(items), bows(liveItems)]]; });
check('gear: no bulwark gives Defense Experience', () => { const b = Object.values(items).filter((i) => i.hrid.includes('bulwark') && i.equipmentDetail); return [b.length > 5 && b.every((i) => !i.equipmentDetail.combatStats.defenseExperience), b.map((i) => i.hrid)]; });
check('belts: 1, 2 and 3 talisman slots', () => ['talisman_belt', 'dragon_belt', 'orions_belt'].every((b, i) => new Equipment('/items/' + b, 0).getCombatStat('talismanSlots') === i + 1));

// ---- The live set keeps what it had: the loot map the merge changed is swapped with the others ----
check('live copies: the new chests are in the test loot map only', () => { const live = json(DATA + 'live/openableLootDropMap.json'), test = json(DATA + 'openableLootDropMap.json'); return !live['/items/constellation_chest'] && !!test['/items/constellation_chest'] && !!live['/items/chimerical_chest']; });

// ---- An export's slottedTalismans: upstream's older place (player) and its new one (top level) ----
{
    const slotted = [{ talismanTypeHrid: '/talisman_types/combat', modifiers: [{ hrid: '/talisman_modifiers/armor', grade: 2 }], slotIndex: 1 }];
    const want = JSON.stringify({ lines: [{ modifier: 'armor', grade: 2, slot: 1 }] });
    const read = (set) => JSON.stringify(T.importedTalismans(set));
    check('import: slottedTalismans under player (setups saved until now)', () => read({ player: { slottedTalismans: slotted } }) === want);
    check('import: slottedTalismans at the top level (upstream since 43ef8bb)', () => read({ player: {}, slottedTalismans: slotted }) === want);
    check('import: this fork\'s own talismans field wins, an empty one included', () => read({ talismans: { power: 0.1, lines: [] }, slottedTalismans: slotted, player: {} }) === JSON.stringify({ power: 0.1, lines: [] }) && T.importedTalismans({ talismans: null, player: { slottedTalismans: slotted } }) === null);
    check('import: an empty top-level list with a filled older place takes the older place; an empty list is no talismans', () => read({ slottedTalismans: [], player: { slottedTalismans: slotted } }) === want && T.importedTalismans({ slottedTalismans: [], player: {} }) === null);
    const { renameOldItems } = await import(src('renamedItems.mjs'));
    check('import: the three belts saved under their old names load as the renamed ones, in a slot text inside a group text too', () => {
        const slot = JSON.stringify({ player: { equipment: ['small', 'medium', 'large'].map((s) => ({ itemHrid: `/items/${s}_talisman_belt` })) } });
        const got = JSON.parse(JSON.parse(renameOldItems(JSON.stringify({ 1: slot })))[1]).player.equipment.map((e) => e.itemHrid);
        return [got.join() === '/items/talisman_belt,/items/dragon_belt,/items/orions_belt' && got.every((h) => items[h]) && renameOldItems(null) === null, got];
    });
    check('import: no talisman field at all is unknown', () => T.importedTalismans({ player: {} }) === undefined);
}

console.log(failed ? `FAIL ${failed}` : 'PASS: the patch notes of 2026-12-23.');
process.exit(failed ? 1 : 0);
