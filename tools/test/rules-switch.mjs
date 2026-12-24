// Test: "Rules: live / test server" (src/combatsimulator/dataSet.js, patchRules.js), and rules of the 2026-12-23 patch. Both sets are the same
// now: every start (Node by MWI_RULES and by --rules, a web worker by its start message through simSetup.applyRuleSettings) gets the patched
// maps and talisman table, and rulesDiffer() is false. The mechanism stays ready for the next test patch: with an invented map pair and an
// invented flag, a swap moves both, both ways, and runs the hooks; a swap to the other set after a simulation is set up throws. The rules:
// tier stamina, experience and drop rate, the first-cast window of regular and special abilities (and Labyrinth's unverified setting), Smite on
// hits and thorns, thorns and retaliation, a charge's cast speed and cooldown (unverified settings). The patch's other rules: patch-rules-1207.mjs.
// Generic setup, no private data. Each start case runs in its own node process (the set is chosen once per process).
// Usage: node tools/test/rules-switch.mjs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const src = (p) => pathToFileURL(path.join(root, 'src', p)).href;
const self = fileURLToPath(import.meta.url);

// ---- Child: report what this process got ----
const childAt = process.argv.indexOf('--child');
if (childAt >= 0) {
    const mode = process.argv[childAt + 1];
    const D = await import(src('combatsimulator/dataSet.js'));
    const { PATCH_RULES } = await import(src('combatsimulator/patchRules.js'));
    const { default: actions } = await import(src('combatsimulator/data/actionDetailMap.json'));
    const { default: items } = await import(src('combatsimulator/data/itemDetailMap.json'));
    const T = await import(src('combatsimulator/talismans.js'));
    const out = {};
    if (mode === 'mechanism' || mode === 'worker-swap' || mode === 'lock') {
        // The next test patch, invented: a map with one entry changed and one new on the test side, and one flag.
        D.useRules('test');
        const map = { kept: 1, changed: 'test', added: true }, liveCopy = { kept: 1, changed: 'live', dropped: true };
        const abilityCount = async () => Object.keys((await import(src('combatsimulator/data/abilityDetailMap.json'))).default).length;
        const abilitiesBefore = await abilityCount();
        out.differBefore = D.rulesDiffer();
        D.MAP_PAIRS.push([map, liveCopy]); PATCH_RULES.INVENTED = true;
        out.differAfter = D.rulesDiffer();
        out.hooks = []; D.onRulesSwap(() => out.hooks.push(map.changed + ':' + PATCH_RULES.INVENTED));
        const now = () => JSON.stringify([D.currentRules(), map, PATCH_RULES.INVENTED]);
        D.useRules('live'); out.live = now();
        if (mode === 'worker-swap') { const { applyRuleSettings } = await import(src('simSetup.js')); applyRuleSettings({ rules: 'test' }); out.test = now(); }
        if (mode === 'mechanism') { D.useRules('test'); out.test = now(); D.useRules('live'); out.liveAgain = now(); }
        out.otherMapsUntouched = await abilityCount() === abilitiesBefore;
    }
    if (mode === 'worker') {
        const { applyRuleSettings } = await import(src('simSetup.js'));
        applyRuleSettings({ rules: 'test' });
    }
    if (mode === 'lock') {
        const { default: CombatSimulator } = await import(src('combatsimulator/combatSimulator.js'));
        new CombatSimulator([], null, null);
        try { D.useRules('live'); out.sameAfterLock = true; } catch (e) { out.sameAfterLock = false; }
        try { D.useRules('test'); out.swapAfterLock = 'allowed'; } catch (e) { out.swapAfterLock = 'refused'; }
    }
    Object.assign(out, { rules: D.currentRules(), differ: D.rulesDiffer(), dragonPlanet: !!actions['/actions/combat/dragon_planet'], belt: !!items['/items/talisman_belt'], flags: Object.values(PATCH_RULES), armorG1: T.TALISMAN_MODIFIERS.armor?.grades[0], skilling: T.SKILLING_MODIFIER_IDS.length });
    console.log(JSON.stringify(out));
    process.exit(0);
}

let failed = 0;
const check = (cond, name, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const child = (args, env = {}) => {
    const e = { ...process.env, ...env };
    if (!('MWI_RULES' in env)) delete e.MWI_RULES;
    const r = spawnSync(process.execPath, [self, '--child', ...args], { env: e, encoding: 'utf8', windowsHide: true });
    try { return JSON.parse(r.stdout.trim().split('\n').pop()); } catch (err) { return { error: r.stderr || r.stdout }; }
};
// The patched set: the Dragon Planet and the belts, Armor G1 +3, 70 skilling lines, no flag left, and no difference between the two sets.
const patched = (r) => r.dragonPlanet && r.belt && r.armorG1 === 3 && r.skilling === 70 && r.flags?.length === 0 && r.differ === false;

// ---- Starts: the two sets are the same ----
for (const [name, want, r] of [['no setting = live', 'live', child(['plain'])], ['MWI_RULES=test', 'test', child(['plain'], { MWI_RULES: 'test' })], ['MWI_RULES=live', 'live', child(['plain'], { MWI_RULES: 'live' })],
    ['--rules test', 'test', child(['plain', '--rules', 'test'])], ["a worker's start message with rules test (applyRuleSettings)", 'test', child(['worker'])]]) {
    check(r.rules === want && patched(r), `start: ${name}, the patched maps, talisman table and rules`, JSON.stringify(r));
}

// ---- The mechanism, with an invented map pair and flag ----
const LIVE = JSON.stringify(['live', { kept: 1, changed: 'live', dropped: true }, false]), TEST = JSON.stringify(['test', { kept: 1, changed: 'test', added: true }, true]);
const mech = child(['mechanism']);
check(mech.differBefore === false && mech.differAfter === true, 'mechanism: the sets differ once a map pair or a flag is listed', JSON.stringify(mech));
check(mech.live === LIVE, 'mechanism: live takes the live copy of the map and turns the flag off', mech.live ?? mech.error);
check(mech.test === TEST && mech.liveAgain === LIVE, 'mechanism: back to test and to live again, each set whole', JSON.stringify([mech.test, mech.liveAgain]));
check(mech.hooks?.join() === 'live:false,test:true,live:false', 'mechanism: the swap hooks run after each swap and see the new map and flag', JSON.stringify(mech.hooks));
check(mech.otherMapsUntouched === true, 'mechanism: a map with no pair stays as it is');
check(child(['worker-swap']).test === TEST, "mechanism: a worker's start message swaps the maps after its modules loaded");
const lock = child(['lock']);
check(lock.sameAfterLock === true && lock.swapAfterLock === 'refused' && lock.live === LIVE && lock.rules === 'live', 'lock: after a simulation is set up, the same set is accepted and a swap to the other is refused', JSON.stringify(lock));

// ---- The rules ----
const { UNVERIFIED_RULES } = await import(src('combatsimulator/patchRules.js'));
const { default: Monster } = await import(src('combatsimulator/monster.js'));
const { default: monsters } = await import(src('combatsimulator/data/combatMonsterDetailMap.json'));
const { default: abilityMap } = await import(src('combatsimulator/data/abilityDetailMap.json'));
const { monsterDrops } = await import(src('combatsimulator/lootPricing.js'));
const near = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));

const hrid = Object.keys(monsters).find((h) => monsters[h].abilities?.length && monsters[h].dropTable?.some((d) => !d.minDifficultyTier && d.dropRate < 0.3));
const md = monsters[hrid];
const mk = (...args) => { const m = new Monster(...args); m.updateCombatDetails(); return m; };
const t = 2;
const stamina = mk(hrid, t).staminaLevel, exp = mk(hrid, t).experience;
check(near(stamina, (1 + 0.5 * t) * (md.combatDetails.staminaLevel + 20 * t)), 'tier stamina: x(1 + 0.5 t)', String(stamina));
check(near(exp, 2.5 * (md.experience + 5 * t)), 'tier experience: x(1 + 0.45 t + 0.15 t^2) = x2.5 at T2', String(exp));
const drop0 = md.dropTable.find((d) => !d.minDifficultyTier && d.dropRate < 0.3);
const rate = monsterDrops(hrid, t, { dropRate: 1, rareFind: 1 }).find((d) => d.itemHrid === drop0.itemHrid).dropRate;
const base = drop0.dropRate + (drop0.dropRatePerDifficultyTier ?? 0) * t;
check(near(rate, Math.min(1, 1.4 * base)), 'tier drop rate: x(1 + 0.2 t)', String(rate));

// First-cast window: the share of the cooldown already run at the start, over many resets.
const shares = (roomLevel = 0, labyrinthSetting = true, special = false, mh = hrid) => {
    const was = UNVERIFIED_RULES.LABYRINTH_NEW_FIRST_CAST_WINDOW;
    UNVERIFIED_RULES.LABYRINTH_NEW_FIRST_CAST_WINDOW = labyrinthSetting;
    try {
        const m = mk(mh, 0, roomLevel);
        const out = [];
        for (let i = 0; i < 300; i++) {
            m.resetCooldowns(0);
            for (const a of m.abilities.filter((x) => x && !!x.isSpecialAbility === special && x.cooldownDuration > 0)) out.push(-a.lastUsed / a.cooldownDuration);
        }
        return out;
    } finally { UNVERIFIED_RULES.LABYRINTH_NEW_FIRST_CAST_WINDOW = was; }
};
const inRange = (xs, lo, hi) => xs.length > 0 && xs.every((x) => x >= lo - 1e-9 && x <= hi + 1e-9);
const regular = shares();
check(inRange(regular, 0.3, 0.7), 'first cast: a regular ability has run 30-70 % of its cooldown', `${Math.min(...regular)}..${Math.max(...regular)}`);
const roomLevel = new Monster(hrid).LabyrinthMonsterBaseRoomLevel || 1;
check(inRange(shares(roomLevel, true), 0.3, 0.7), 'first cast: a labyrinth monster with its setting on takes the same window');
const labyOff = shares(roomLevel, false);
check(inRange(labyOff, 0, 0.5) && Math.min(...labyOff) < 0.3, 'first cast: a labyrinth monster with its setting off keeps the window from before the patch (0-50 % run)');
// A special ability (a monster that has one, its abilities made special if the data has none): 10-40 % of its cooldown left.
const specialHrid = Object.keys(monsters).find((h) => monsters[h].abilities?.some((a) => abilityMap[a.abilityHrid]?.isSpecialAbility)) ?? hrid;
const realReset = Monster.prototype.resetCooldowns;
Monster.prototype.resetCooldowns = function (now) { for (const a of this.abilities) if (a && a.cooldownDuration > 0) a.isSpecialAbility = true; return realReset.call(this, now); };
const special = shares(0, true, true, specialHrid);
Monster.prototype.resetCooldowns = realReset;
check(inRange(special, 0.6, 0.9) && Math.max(...special) > 0.8, 'first cast: a special ability has 10-40 % of its cooldown left (60-90 % run)', `${Math.min(...special)}..${Math.max(...special)}`);

// Smite (talisman +10 %): any foe, x(1 + 0.1 x min(1, max HP / 10,000)), on hits and on thorns.
// processAttack with Math.random fixed at 0.5: two calls differ only by the Smite line and the foe.
const { default: CombatUtilities } = await import(src('combatsimulator/combatUtilities.js'));
const smiteHit = (smite, maxHitpoints) => {
    const attacker = mk(hrid), foe = mk(hrid);
    attacker.talismanStats = { smite };
    Object.assign(attacker.combatDetails.combatStats, { damage: 0 });
    attacker.combatDetails.smashMaxDamage = attacker.combatDetails.stabMaxDamage = attacker.combatDetails.slashMaxDamage = 1e5;
    attacker.combatDetails.rangedMaxDamage = attacker.combatDetails.magicMaxDamage = 1e5;
    Object.assign(attacker.combatDetails.combatStats, { criticalRate: 0 });
    Object.assign(attacker.combatDetails, { smashAccuracyRating: 1e9, stabAccuracyRating: 1e9, slashAccuracyRating: 1e9, rangedAccuracyRating: 1e9, magicAccuracyRating: 1e9 });
    Object.assign(foe.combatDetails, { maxHitpoints, currentHitpoints: 1e12, totalArmor: 0, totalWaterResistance: 0, totalNatureResistance: 0, totalFireResistance: 0 });
    const real = Math.random; Math.random = () => 0.5;
    try { return CombatUtilities.processAttack(attacker, foe).damageDone; } finally { Math.random = real; }
};
const ratio = (maxHitpoints) => smiteHit(0.1, maxHitpoints) / smiteHit(0, maxHitpoints);
const r3 = (x) => Math.round(x * 1000) / 1000;
check(smiteHit(0, 5000) > 1000, 'smite: the setup deals a hit large enough to measure', String(smiteHit(0, 5000)));
check(r3(ratio(5000)) === 1.05 && r3(ratio(20000)) === 1.1, 'smite: x(1 + v x min(1, max HP / 10,000)) on any foe', `${ratio(5000)} ${ratio(20000)}`);
const smiteThorns = (smite) => {
    const attacker = mk(hrid), owner = mk(hrid);
    Object.assign(attacker.combatDetails.combatStats, { combatStyleHrid: '/combat_styles/smash', damageType: '/damage_types/physical', damageTaken: 0 });
    Object.assign(attacker.combatDetails, { totalArmor: 0, smashEvasionRating: 1, currentHitpoints: 1e12, maxHitpoints: 20000 });
    Object.assign(owner.combatDetails.combatStats, { physicalThorns: 1, criticalRate: 0, taskDamage: 0 });
    Object.assign(owner.combatDetails, { smashAccuracyRating: 1e6, totalArmor: 1000, currentHitpoints: 1e12 });
    owner.talismanStats = { smite };
    const real = Math.random; Math.random = () => 0.5;
    try { return CombatUtilities.processAttack(attacker, owner).thornDamageDone; } finally { Math.random = real; }
};
check(smiteThorns(0) > 0 && smiteThorns(0.1) > smiteThorns(0), 'smite: Smite raises thorns against any foe', `${smiteThorns(0.1)} ${smiteThorns(0)}`);

// An interrupted charge's cooldown (unverified setting): counted from the charge's start when on; untouched (ready again) when off.
const { default: CombatSimulator } = await import(src('combatsimulator/combatSimulator.js'));
const { default: AbilityCastEndEvent } = await import(src('combatsimulator/events/abilityCastEndEvent.js'));
const interrupted = (setting) => {
    const was = UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN;
    UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN = setting;
    try {
        const target = { isCharged: false };
        const ability = { isCharged: true, lastUsed: -1e12 };
        const cast = new AbilityCastEndEvent(7e9, target, ability);
        cast.startTime = 2e9;
        const queue = { getMatching: (fn) => (fn(cast) ? cast : null) };
        CombatSimulator.prototype.interruptCharge.call({ eventQueue: queue }, target);
        return ability.lastUsed;
    } finally { UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN = was; }
};
check(interrupted(true) === 2e9, 'charge: an interrupt with the setting on starts the cooldown at the charge\'s start');
check(interrupted(false) === -1e12, 'charge: an interrupt with the setting off leaves the cooldown as it was (upstream: ready again)');
check(UNVERIFIED_RULES.INTERRUPTED_CHARGE_SPENDS_COOLDOWN === true, 'charge: an interrupted charge spends its cooldown by default');

// Cast speed on a charge (unverified setting): shortens a charge only with the setting on; a regular cast either way.
const { castDurationOf } = await import(src('combatsimulator/combatSimulator.js'));
const withUnverified = (key, value, fn) => { const was = UNVERIFIED_RULES[key]; UNVERIFIED_RULES[key] = value; try { return fn(); } finally { UNVERIFIED_RULES[key] = was; } };
const caster = { combatDetails: { combatStats: { castSpeed: 0.5 } } };
const chargeCast = { isCharged: true, castDuration: 3e9 }, plainCast = { isCharged: false, castDuration: 3e9 };
const castOf = (ability, setting) => (typeof castDurationOf === 'function' ? withUnverified('CHARGE_USES_CAST_SPEED', setting, () => castDurationOf(ability, caster)) : NaN);
check(near(castOf(chargeCast, true), 2e9), 'cast speed: a charge with the setting on is shortened, 3 s / 1.5 = 2 s', String(castOf(chargeCast, true)));
check(near(castOf(chargeCast, false), 3e9), 'cast speed: a charge with the setting off keeps its 3 s', String(castOf(chargeCast, false)));
check(near(castOf(plainCast, true), 2e9) && near(castOf(plainCast, false), 2e9), 'cast speed: a regular cast is shortened under either setting');

// Thorns and retaliation crit with the owner's critical rate and damage and take the owner's Amplify, and Shatter on a crit. One attack,
// Math.random fixed at 0.5.
const reflectOf = ({ critRate = 1, critDamage = 2, amplify = 1, shatter = 1 } = {}) => {
    const attacker = mk(hrid), owner = mk(hrid);
    Object.assign(attacker.combatDetails.combatStats, { combatStyleHrid: '/combat_styles/smash', damageType: '/damage_types/physical', physicalAmplify: 0, damageTaken: 0 });
    Object.assign(attacker.combatDetails, { totalArmor: 200, smashEvasionRating: 1, currentHitpoints: 1e9 });
    Object.assign(owner.combatDetails.combatStats, { physicalThorns: 0.5, retaliation: 0.5, criticalRate: critRate, criticalDamage: critDamage, physicalAmplify: amplify, armorPenetration: 0, taskDamage: 0 });
    Object.assign(owner.combatDetails, { smashAccuracyRating: 1e6, totalArmor: 0, currentHitpoints: 1e9 });
    owner.talismanStats = { shatter };
    const real = Math.random; Math.random = () => 0.5;
    try { const r = CombatUtilities.processAttack(attacker, owner); return { thorns: r.thornDamageDone, retaliation: r.retaliationDamageDone }; } finally { Math.random = real; }
};
const full = reflectOf();
check(full.thorns > 0 && full.retaliation > 0, 'reflect: the setup deals thorns and retaliation', JSON.stringify(full));
const noCrit = reflectOf({ critRate: 0 }), noAmp = reflectOf({ amplify: 0 }), noShatter = reflectOf({ shatter: 0 });
check(full.thorns > noCrit.thorns && full.retaliation > noCrit.retaliation, 'reflect: a crit raises thorns and retaliation', `${JSON.stringify(full)} vs ${JSON.stringify(noCrit)}`);
check(full.thorns > noAmp.thorns && full.retaliation > noAmp.retaliation, 'reflect: the owner\'s Amplify raises thorns and retaliation', JSON.stringify(noAmp));
check(full.thorns > noShatter.thorns && full.retaliation > noShatter.retaliation, 'reflect: Shatter on a crit raises thorns and retaliation', JSON.stringify(noShatter));
check(reflectOf({ critRate: 0, shatter: 1 }).thorns === reflectOf({ critRate: 0, shatter: 0 }).thorns, 'reflect: Shatter without a crit changes nothing');

console.log(failed ? `FAIL ${failed}` : 'PASS: rules switch.');
process.exit(failed ? 1 : 0);
