// Test: "Rules: live / test server" (src/combatsimulator/dataSet.js, patchRules.js). A start with each setting gets the matching game
// maps and rules (Node by MWI_RULES and by --rules, a web worker by its start message through simSetup.applyRuleSettings); a swap to the
// other set after a simulation is set up throws; each rule the switch moves, on both sides: tier stamina, experience and drop rate,
// the first-cast window (and Labyrinth's unverified setting), Smite, an interrupted charge's cooldown (unverified setting).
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
    const out = {};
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
    Object.assign(out, { rules: D.currentRules(), dragonPlanet: !!actions['/actions/combat/dragon_planet'], belt: !!items['/items/small_talisman_belt'], flags: Object.values(PATCH_RULES) });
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
const allFlags = (r, v) => Array.isArray(r.flags) && r.flags.length > 0 && r.flags.every((f) => f === v);

// ---- Starts ----
const plain = child(['plain']);
check(plain.rules === 'live' && !plain.dragonPlanet && !plain.belt && allFlags(plain, false), 'start: no setting = live maps (no Dragon Planet, no belts) and live rules', JSON.stringify(plain));
const envTest = child(['plain'], { MWI_RULES: 'test' });
check(envTest.rules === 'test' && envTest.dragonPlanet && envTest.belt && allFlags(envTest, true), 'start: MWI_RULES=test = test maps and test rules', JSON.stringify(envTest));
const envLive = child(['plain'], { MWI_RULES: 'live' });
check(envLive.rules === 'live' && !envLive.dragonPlanet && allFlags(envLive, false), 'start: MWI_RULES=live = live maps and rules', JSON.stringify(envLive));
const argTest = child(['plain', '--rules', 'test']);
check(argTest.rules === 'test' && argTest.dragonPlanet && allFlags(argTest, true), 'start: --rules test = test maps and rules', JSON.stringify(argTest));
const worker = child(['worker']);
check(worker.rules === 'test' && worker.dragonPlanet && worker.belt && allFlags(worker, true), 'start: a worker start message with rules test (applyRuleSettings) = test maps and rules', JSON.stringify(worker));
const lock = child(['lock']);
check(lock.sameAfterLock === true && lock.swapAfterLock === 'refused' && lock.rules === 'live' && !lock.dragonPlanet, 'lock: after a simulation is set up, the same set is accepted and a swap to the other is refused', JSON.stringify(lock));

// ---- Each rule on both sides (this process: live set) ----
const { PATCH_RULES, UNVERIFIED_RULES } = await import(src('combatsimulator/patchRules.js'));
const { default: Monster } = await import(src('combatsimulator/monster.js'));
const { default: monsters } = await import(src('combatsimulator/data/combatMonsterDetailMap.json'));
const { monsterDrops } = await import(src('combatsimulator/lootPricing.js'));
const near = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
const withFlag = (key, value, fn) => { const was = PATCH_RULES[key]; PATCH_RULES[key] = value; try { return fn(); } finally { PATCH_RULES[key] = was; } };

const hrid = Object.keys(monsters).find((h) => monsters[h].abilities?.length && monsters[h].dropTable?.some((d) => !d.minDifficultyTier && d.dropRate < 0.3));
const md = monsters[hrid];
const mk = (...args) => { const m = new Monster(...args); m.updateCombatDetails(); return m; };
const t = 2;
const stamina = (on) => withFlag('TIER_STAMINA', on, () => mk(hrid, t).staminaLevel);
check(near(stamina(false), (1 + 0.25 * t) * (md.combatDetails.staminaLevel + 20 * t)), 'tier stamina: live x(1 + 0.25 t)', String(stamina(false)));
check(near(stamina(true), (1 + 0.5 * t) * (md.combatDetails.staminaLevel + 20 * t)), 'tier stamina: test x(1 + 0.5 t)', String(stamina(true)));
const exp = (on) => withFlag('TIER_EXPERIENCE', on, () => mk(hrid, t).experience);
check(near(exp(false), 2 * (md.experience + 5 * t)), 'tier experience: live x(1 + 0.5 t) = x2 at T2', String(exp(false)));
check(near(exp(true), 2.25 * (md.experience + 5 * t)), 'tier experience: test x2.25 at T2', String(exp(true)));
const group = { dropRate: 1, rareFind: 1 };
const drop0 = md.dropTable.find((d) => !d.minDifficultyTier && d.dropRate < 0.3);
const rate = (on) => withFlag('TIER_DROP_RATE', on, () => monsterDrops(hrid, t, group).find((d) => d.itemHrid === drop0.itemHrid).dropRate);
const base = drop0.dropRate + (drop0.dropRatePerDifficultyTier ?? 0) * t;
check(near(rate(false), Math.min(1, 1.2 * base)), 'tier drop rate: live x(1 + 0.1 t)', String(rate(false)));
check(near(rate(true), Math.min(1, 1.4 * base)), 'tier drop rate: test x(1 + 0.2 t)', String(rate(true)));

// First-cast window: the share of the cooldown already run at the start, over many resets.
const shares = (on, roomLevel = 0, labyrinthSetting = true) => withFlag('FIRST_CAST_WINDOW', on, () => {
    const was = UNVERIFIED_RULES.LABYRINTH_NEW_FIRST_CAST_WINDOW;
    UNVERIFIED_RULES.LABYRINTH_NEW_FIRST_CAST_WINDOW = labyrinthSetting;
    try {
        const m = mk(hrid, 0, roomLevel);
        const out = [];
        for (let i = 0; i < 300; i++) {
            m.resetCooldowns(0);
            for (const a of m.abilities.filter((x) => x && !x.isSpecialAbility && x.cooldownDuration > 0)) out.push(-a.lastUsed / a.cooldownDuration);
        }
        return out;
    } finally { UNVERIFIED_RULES.LABYRINTH_NEW_FIRST_CAST_WINDOW = was; }
});
const inRange = (xs, lo, hi) => xs.length > 0 && xs.every((x) => x >= lo - 1e-9 && x <= hi + 1e-9);
const live = shares(false), test = shares(true);
check(inRange(live, 0, 0.5) && Math.min(...live) < 0.3, 'first cast: live, a regular ability has run 0-50 % of its cooldown (starts 50-100 % in)', `${Math.min(...live)}..${Math.max(...live)}`);
check(inRange(test, 0.3, 0.7), 'first cast: test, a regular ability has run 30-70 %', `${Math.min(...test)}..${Math.max(...test)}`);
const roomLevel = new Monster(hrid).LabyrinthMonsterBaseRoomLevel || 1;
check(inRange(shares(true, roomLevel, true), 0.3, 0.7), 'first cast: test, a labyrinth monster with its setting on takes the new window');
const labyOff = shares(true, roomLevel, false);
check(inRange(labyOff, 0, 0.5) && Math.min(...labyOff) < 0.3, 'first cast: test, a labyrinth monster with its setting off keeps the live window');

// Smite: bosses only live; by max HP on test.
const { smiteMultiplier } = await import(src('combatsimulator/talismans.js'));
const smiter = { isPlayer: true, talismanStats: { smite: 0.1 } };
const foe = (maxHitpoints, boss) => ({ isPlayer: false, spawnedAsBoss: boss, combatDetails: { maxHitpoints } });
check(withFlag('SMITE_BY_MAX_HP', false, () => smiteMultiplier(smiter, foe(5000, false)) === 1 && near(smiteMultiplier(smiter, foe(5000, true)), 1.1)), 'smite: live, x(1 + v) on a boss only');
check(withFlag('SMITE_BY_MAX_HP', true, () => near(smiteMultiplier(smiter, foe(5000, false)), 1.05) && near(smiteMultiplier(smiter, foe(20000, false)), 1.1)), 'smite: test, x(1 + v x min(1, max HP / 10,000)) on any foe');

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

// Thorns and retaliation: live, no crit, no Amplify, no Shatter and no extra random draw; test, they crit with the owner's critical rate
// and damage and take the owner's Amplify, and Shatter on a crit. One attack, Math.random fixed at 0.5 and its draws counted.
const { default: CombatUtilities } = await import(src('combatsimulator/combatUtilities.js'));
const reflectOf = (on, { critRate = 1, critDamage = 2, amplify = 1, shatter = 1 } = {}) => withFlag('REFLECT_CRIT_AMPLIFY_SHATTER', on, () => {
    const attacker = mk(hrid), owner = mk(hrid);
    Object.assign(attacker.combatDetails.combatStats, { combatStyleHrid: '/combat_styles/smash', damageType: '/damage_types/physical', physicalAmplify: 0, damageTaken: 0 });
    Object.assign(attacker.combatDetails, { totalArmor: 200, smashEvasionRating: 1, currentHitpoints: 1e9 });
    Object.assign(owner.combatDetails.combatStats, { physicalThorns: 0.5, retaliation: 0.5, criticalRate: critRate, criticalDamage: critDamage, physicalAmplify: amplify, armorPenetration: 0, taskDamage: 0 });
    Object.assign(owner.combatDetails, { smashAccuracyRating: 1e6, totalArmor: 0, currentHitpoints: 1e9 });
    owner.talismanStats = { shatter };
    const real = Math.random; let draws = 0;
    Math.random = () => { draws++; return 0.5; };
    try { const r = CombatUtilities.processAttack(attacker, owner); return { thorns: r.thornDamageDone, retaliation: r.retaliationDamageDone, draws }; } finally { Math.random = real; }
});
const liveFull = reflectOf(false), liveBare = reflectOf(false, { critDamage: 0, amplify: 0, shatter: 0 });
check(liveFull.thorns > 0 && liveFull.retaliation > 0, 'reflect: the setup deals thorns and retaliation', JSON.stringify(liveFull));
check(liveFull.thorns === liveBare.thorns && liveFull.retaliation === liveBare.retaliation, 'reflect: live, the owner\'s critical damage, Amplify and Shatter change nothing', `${JSON.stringify(liveFull)} vs ${JSON.stringify(liveBare)}`);
const testFull = reflectOf(true);
const testNoCrit = reflectOf(true, { critRate: 0 }), testNoAmp = reflectOf(true, { amplify: 0 }), testNoShatter = reflectOf(true, { shatter: 0 });
const liveNoCrit = reflectOf(false, { critRate: 0 }); // no crit on either side, so the damage rolls draw alike and only the crit rolls differ
check(testNoCrit.draws === liveNoCrit.draws + 2, 'reflect: live draws two random numbers fewer (no crit roll for thorns or retaliation)', `live ${liveNoCrit.draws}, test ${testNoCrit.draws}`);
check(testFull.thorns > testNoCrit.thorns && testFull.retaliation > testNoCrit.retaliation, 'reflect: test, a crit raises thorns and retaliation', `${JSON.stringify(testFull)} vs ${JSON.stringify(testNoCrit)}`);
check(testFull.thorns > testNoAmp.thorns && testFull.retaliation > testNoAmp.retaliation, 'reflect: test, the owner\'s Amplify raises thorns and retaliation', JSON.stringify(testNoAmp));
check(testFull.thorns > testNoShatter.thorns && testFull.retaliation > testNoShatter.retaliation, 'reflect: test, Shatter on a crit raises thorns and retaliation', JSON.stringify(testNoShatter));
check(reflectOf(true, { critRate: 0, shatter: 1 }).thorns === reflectOf(true, { critRate: 0, shatter: 0 }).thorns, 'reflect: test, Shatter without a crit changes nothing');

console.log(failed ? `FAIL ${failed}` : 'PASS: rules switch.');
process.exit(failed ? 1 : 0);
