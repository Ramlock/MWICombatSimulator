import { smiteMultiplier, shatterPenetration, consistencyMinRaise, consistencyMinDamage, overkillSpend, overkillStore, uniqueValue, UNIQUE_SETTINGS } from "./talismans";
import { PATCH_RULES } from "./patchRules";

// Mayhem and Pierce against the last enemy (PATCH_RULES.LAST_ENEMY_AUTO_ATTACK), the game client's figures.
const MAYHEM_LAST_ENEMY_DAMAGE = 0.05;
const PIERCE_LAST_ENEMY_ARMOR_PENETRATION = 0.1;

// Smite on the test server (PATCH_RULES.SMITE_BY_MAX_HP, upstream's formula): owner's damage on foe x(1 + smite x min(1, foe's max HP / 10,000)),
// any foe, on hits, thorns and retaliation alike. Live: talismans.js smiteMultiplier (bosses only).
const smiteByMaxHp = (owner, foe) => 1 + uniqueValue(owner, 'smite') * Math.min(1, foe.combatDetails.maxHitpoints / 10000);
// Task Damage applies against this foe: live always; the test server only against a task monster (PATCH_RULES.TASK_DAMAGE_TASK_MONSTER_ONLY).
const taskDamageApplies = (foe) => !PATCH_RULES.TASK_DAMAGE_TASK_MONSTER_ONLY || !!foe.isTaskMonster;

class CombatUtilities {
    static getTarget(enemies) {
        if (!enemies) {
            return null;
        }
        let target = enemies.find((enemy) => enemy.combatDetails.currentHitpoints > 0);

        return target ?? null;
    }

    static randomInt(min, max) {
        if (max < min) {
            let temp = min;
            min = max;
            max = temp;
        }

        let minCeil = Math.ceil(min);
        let maxFloor = Math.floor(max);

        if (Math.floor(min) == maxFloor) {
            return Math.floor((min + max) / 2 + Math.random());
        }

        let minTail = -1 * (min - minCeil);
        let maxTail = max - maxFloor;

        let balancedWeight = 2 * minTail + (maxFloor - minCeil);
        let balancedAverage = (maxFloor + minCeil) / 2;
        let average = (max + min) / 2;
        let extraTailWeight = (balancedWeight * (average - balancedAverage)) / (maxFloor + 1 - average);
        let extraTailChance = Math.abs(extraTailWeight / (extraTailWeight + balancedWeight));

        if (Math.random() < extraTailChance) {
            if (maxTail > minTail) {
                return Math.floor(maxFloor + 1);
            } else {
                return Math.floor(minCeil - 1);
            }
        }

        if (maxTail > minTail) {
            return Math.floor(min + Math.random() * (maxFloor + minTail - min + 1));
        } else {
            return Math.floor(minCeil - maxTail + Math.random() * (max - (minCeil - maxTail) + 1));
        }
    }

    // attack: an object shared by every target of one attack (Overkill: the same attack's later targets do not spend its own store);
    // null = this call is an attack of its own. isParry: the call is a parry's counterattack.
    // echo: Echo's repeat of an ability hit (talisman), { strength, roll }: the damage roll times strength; roll = an earlier
    // attackResult whose damage roll and crit it takes instead of rolling its own (ECHO_OWN_DAMAGE_ROLL off), null = its own.
    static processAttack(source, target, abilityEffect = null, attack = null, isParry = false, echo = null) {
        let combatStyle = abilityEffect
            ? abilityEffect.combatStyleHrid
            : source.combatDetails.combatStats.combatStyleHrid;
        let damageType = abilityEffect ? abilityEffect.damageType : source.combatDetails.combatStats.damageType;

        let sourceAccuracyRating = 1;
        let sourceAutoAttackMaxDamage = 1;
        let targetEvasionRating = 1;

        switch (combatStyle) {
            case "/combat_styles/stab":
                sourceAccuracyRating = source.combatDetails.stabAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.stabMaxDamage;
                targetEvasionRating = target.combatDetails.stabEvasionRating;
                break;
            case "/combat_styles/slash":
                sourceAccuracyRating = source.combatDetails.slashAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.slashMaxDamage;
                targetEvasionRating = target.combatDetails.slashEvasionRating;
                break;
            case "/combat_styles/smash":
                sourceAccuracyRating = source.combatDetails.smashAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.smashMaxDamage;
                targetEvasionRating = target.combatDetails.smashEvasionRating;
                break;
            case "/combat_styles/ranged":
                sourceAccuracyRating = source.combatDetails.rangedAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.rangedMaxDamage;
                targetEvasionRating = target.combatDetails.rangedEvasionRating;
                break;
            case "/combat_styles/magic":
                sourceAccuracyRating = source.combatDetails.magicAccuracyRating;
                sourceAutoAttackMaxDamage = source.combatDetails.magicMaxDamage;
                targetEvasionRating = target.combatDetails.magicEvasionRating;
                break;
            case "/combat_styles/dragonbreath":
                sourceAccuracyRating = 10 + source.combatDetails.attackLevel;
                sourceAutoAttackMaxDamage = 10 + source.combatDetails.attackLevel;
                targetEvasionRating = 10 + target.combatDetails.defenseLevel;
                break;
            default:
                throw new Error("Unknown combat style: " + combatStyle);
        }

        let sourceDamageMultiplier = 1;
        let targetDamageMultiplier = 1;
        let sourceResistance = 0;
        let sourcePenetration = 0;
        let targetResistance = 0;
        let targetThornPower = 0;
        let targetPenetration = 0;
        let thornType;

        switch (damageType) {
            case "/damage_types/physical":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.physicalAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.physicalAmplify;
                sourceResistance = source.combatDetails.totalArmor;
                sourcePenetration = source.combatDetails.combatStats.armorPenetration;
                targetResistance = target.combatDetails.totalArmor;
                targetThornPower = target.combatDetails.combatStats.physicalThorns;
                targetPenetration = target.combatDetails.combatStats.armorPenetration;
                thornType = "physicalThorns";
                break;
            case "/damage_types/water":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.waterAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.waterAmplify;
                sourceResistance = source.combatDetails.totalWaterResistance;
                sourcePenetration = source.combatDetails.combatStats.waterPenetration;
                targetResistance = target.combatDetails.totalWaterResistance;
                targetThornPower = target.combatDetails.combatStats.elementalThorns;
                targetPenetration = target.combatDetails.combatStats.waterPenetration;
                thornType = "elementalThorns";
                break;
            case "/damage_types/nature":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.natureAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.natureAmplify;
                sourceResistance = source.combatDetails.totalNatureResistance;
                sourcePenetration = source.combatDetails.combatStats.naturePenetration;
                targetResistance = target.combatDetails.totalNatureResistance;
                targetThornPower = target.combatDetails.combatStats.elementalThorns;
                targetPenetration = target.combatDetails.combatStats.naturePenetration;
                thornType = "elementalThorns";
                break;
            case "/damage_types/fire":
                sourceDamageMultiplier = 1 + source.combatDetails.combatStats.fireAmplify;
                targetDamageMultiplier = 1 + target.combatDetails.combatStats.fireAmplify;
                sourceResistance = source.combatDetails.totalFireResistance;
                sourcePenetration = source.combatDetails.combatStats.firePenetration;
                targetResistance = target.combatDetails.totalFireResistance;
                targetThornPower = target.combatDetails.combatStats.elementalThorns;
                targetPenetration = target.combatDetails.combatStats.firePenetration;
                thornType = "elementalThorns";
                break;
            case "/damage_types/dragonbreath":
                sourceDamageMultiplier = 1;
                sourceResistance = source.combatDetails.totalOverallResistance;
                sourcePenetration = 0;
                targetResistance = target.combatDetails.totalOverallResistance;
                let overallResistanceBuffBoost = target.getBuffBoost("/buff_types/dragonbreath_resistance");
                targetResistance += overallResistanceBuffBoost.flatBoost;
                targetThornPower = 0; 
                targetPenetration = 0;
                thornType = "";
                break;
            default:
                throw new Error("Unknown damage type: " + damageType);
        }

        let hitChance = 1;
        let critChance = 0;
        let isCrit = false;
        let bonusCritChance = source.combatDetails.combatStats.criticalRate;
        let bonusCritDamage = source.combatDetails.combatStats.criticalDamage;

        if (abilityEffect) {
            sourceAccuracyRating *= (1 + abilityEffect.bonusAccuracyRatio);
        }

        if (combatStyle != "/combat_styles/dragonbreath" && source.isWeakened) {
            sourceAccuracyRating = sourceAccuracyRating - (source.weakenPercentage * sourceAccuracyRating);
        }

        hitChance =
            Math.pow(sourceAccuracyRating, 1.4) /
            (Math.pow(sourceAccuracyRating, 1.4) + Math.pow(targetEvasionRating, 1.4));

        if (combatStyle == "/combat_styles/ranged") {
            critChance = 0.3 * hitChance;
        }

        critChance = critChance + bonusCritChance;

        // Echo's repeat on the test server: its strength on the ratios, before the roll (PATCH_RULES.ECHO_HALVES_RATIOS); live on the roll, below.
        const echoOnRatios = !!echo && !echo.roll && PATCH_RULES.ECHO_HALVES_RATIOS;
        const ratioShare = echoOnRatios ? echo.strength : 1;
        let baseDamageFlat = (abilityEffect ? abilityEffect.damageFlat : 0) * ratioShare;
        let baseDamageRatio = (abilityEffect ? abilityEffect.damageRatio : 1) * ratioShare;

        let armorDamageRatioFlat = abilityEffect ? abilityEffect.armorDamageRatio * ratioShare * source.combatDetails.totalArmor : 0;
        // A share of the source's Overall Resistance as damage (Shield Bash in the patch data; 0 for an ability without it).
        let overallResistanceDamageRatioFlat = abilityEffect?.overallResistanceDamageRatio ? abilityEffect.overallResistanceDamageRatio * ratioShare * source.combatDetails.totalOverallResistance : 0;

        // Consistency (talisman, upstream's formula, not checked against fights): raises the minimum roll.
        const consistency = consistencyMinRaise(source, baseDamageRatio, sourceAutoAttackMaxDamage, !!abilityEffect);
        let sourceMinDamage = sourceDamageMultiplier * (1 + consistency + baseDamageFlat + armorDamageRatioFlat + overallResistanceDamageRatioFlat);
        let sourceMaxDamage = sourceDamageMultiplier * (baseDamageRatio * sourceAutoAttackMaxDamage + baseDamageFlat + armorDamageRatioFlat + overallResistanceDamageRatioFlat);
        // Consistency on the test server: an auto attack's minimum is at least a share of its maximum (talismans.js consistencyMinDamage).
        sourceMinDamage = consistencyMinDamage(source, sourceMinDamage, sourceMaxDamage, !!abilityEffect);

        // Dragonbreath (patch data): the minimum roll is half the maximum.
        if (combatStyle == "/combat_styles/dragonbreath") {
            sourceMinDamage = sourceMaxDamage * 0.5;
        }

        if (echo?.roll) {
            isCrit = echo.roll.isCrit;
        } else if (Math.random() < critChance) {
            sourceMaxDamage = sourceMaxDamage * (1 + bonusCritDamage);
            sourceMinDamage = sourceMaxDamage;
            isCrit = true;
        }
        // Shatter (talisman, from the in-game text): a crit's penetration for this hit only.
        sourcePenetration = shatterPenetration(source, sourcePenetration, isCrit, !!abilityEffect);
        // An auto attack against the last enemy on the test server (combatSimulator.js processAutoAttackEvent marks attack.lastEnemy).
        const onLastEnemy = PATCH_RULES.LAST_ENEMY_AUTO_ATTACK && !abilityEffect && !!attack?.lastEnemy;
        if (onLastEnemy && damageType == "/damage_types/physical" && source.combatDetails.combatStats.pierce > 0) sourcePenetration += PIERCE_LAST_ENEMY_ARMOR_PENETRATION;

        let damageRoll = echo?.roll ? echo.roll.damageRollRaw : CombatUtilities.randomInt(sourceMinDamage, sourceMaxDamage);
        const damageRollRaw = damageRoll;
        if (taskDamageApplies(target)) damageRoll *= (1 + source.combatDetails.combatStats.taskDamage);
        damageRoll *= (1 + target.combatDetails.combatStats.damageTaken);
        // Smite (talisman): bosses only live (talismans.js smiteMultiplier), any target by its max HP on the test server (smiteByMaxHp).
        if (PATCH_RULES.SMITE_BY_MAX_HP) {
            if (uniqueValue(source, 'smite') > 0) damageRoll *= smiteByMaxHp(source, target);
        } else {
            const smite = smiteMultiplier(source, target);
            if (smite !== 1) damageRoll *= smite;
        }
        if (!abilityEffect) {
            damageRoll += damageRoll * source.combatDetails.combatStats.autoAttackDamage;
            if (onLastEnemy && source.combatDetails.combatStats.mayhem > 0) damageRoll *= (1 + MAYHEM_LAST_ENEMY_DAMAGE);
        } else if (!abilityEffect.ignoreAbilityDamage) { // Blaze on the test server (combatSimulator.js tryUseAbility, PATCH_RULES.BLAZE_PLAIN_HIT)
            damageRoll *= (1 + source.combatDetails.combatStats.abilityDamage);
        }
        // Echo (talisman): the repeat's roll at its strength (half), before armor; on the test server already on the ratios (above).
        if (echo && !echoOnRatios) damageRoll *= echo.strength;

        // Finisher (a stat only the patch data has): more damage to a target at or below half its maximum HP, as upstream reads it.
        if (source.combatDetails.combatStats.finisher > 0 && target.combatDetails.currentHitpoints <= target.combatDetails.maxHitpoints * 0.5) {
            damageRoll *= (1 + source.combatDetails.combatStats.finisher);
        }

        let damageDone = 0;
        let hitDamageDone = 0; // damageDone without Overkill's true damage: what life steal, HP drain and mana leech take
        let thornDamageDone = 0;

        let didHit = false;
        if (Math.random() < hitChance) {
            didHit = true;
            let penetratedTargetResistance = targetResistance;

            if (sourcePenetration > 0 && targetResistance > 0) {
                penetratedTargetResistance = targetResistance / (1 + sourcePenetration);
            }

            let targetDamageTakenRatio = 100 / (100 + penetratedTargetResistance);
            if (penetratedTargetResistance < 0) {
                targetDamageTakenRatio = (100 - penetratedTargetResistance) / 100;
            }

            let mitigatedDamage = Math.ceil(targetDamageTakenRatio * damageRoll);
            const hpBefore = target.combatDetails.currentHitpoints;
            hitDamageDone = Math.min(mitigatedDamage, hpBefore);
            damageDone = hitDamageDone;
            // Overkill (talisman, from the in-game text): a direct attack's first landed hit adds the stored true damage; a kill fills the store.
            const direct = !isParry || UNIQUE_SETTINGS.OVERKILL_PARRY_IS_DIRECT;
            // Test server: Echo's repeat never spends the store (PATCH_RULES.ECHO_REPEAT_BARE_HIT), nor an ability's targets after its
            // first (PATCH_RULES.OVERKILL_FIRST_TARGET_COUNTS: combatSimulator.js marks attack.firstTargetDone).
            const spends = direct && !(echo && PATCH_RULES.ECHO_REPEAT_BARE_HIT) && !(attack?.firstTargetDone && PATCH_RULES.OVERKILL_FIRST_TARGET_COUNTS);
            const trueDamage = spends ? overkillSpend(source, attack) : 0;
            if (trueDamage > 0) damageDone += Math.min(trueDamage, hpBefore - hitDamageDone);
            target.combatDetails.currentHitpoints -= damageDone;
            if (direct && hpBefore > 0 && target.combatDetails.currentHitpoints <= 0 && uniqueValue(source, 'overkill')
                && (abilityEffect?.targetType !== 'allEnemies' || UNIQUE_SETTINGS.OVERKILL_AREA_KILLS)) {
                const dealt = UNIQUE_SETTINGS.OVERKILL_EXCESS_AFTER_MITIGATION ? mitigatedDamage : damageRoll;
                overkillStore(source, dealt + trueDamage - hpBefore, attack);
            }
        }

        // Thorns and retaliation on the test server (PATCH_RULES.REFLECT_CRIT_AMPLIFY_SHATTER): they crit with their owner's critical
        // rate and damage (a crit rolls the maximum), take the owner's Amplify and Shatter on a crit. Live: none of it, and no extra
        // random draw, so a live run's random sequence is the one it had before.
        const reflectRules = PATCH_RULES.REFLECT_CRIT_AMPLIFY_SHATTER;
        let targetCritChance = target.combatDetails.combatStats.criticalRate; // upstream: "TODO ranged or not?"
        let targetCritDamage = target.combatDetails.combatStats.criticalDamage;

        if (targetThornPower > 0.0 && targetResistance > -99.0) {
            const thornsIsCrit = reflectRules && targetCritChance > Math.random();

            let penetratedSourceResistance = sourceResistance;
            if (sourceResistance > 0) {
                penetratedSourceResistance = sourceResistance / (1 + shatterPenetration(target, targetPenetration, thornsIsCrit, false));
            }

            let sourceDamageTakenRatio = 100.0 / (100 + penetratedSourceResistance);
            if (penetratedSourceResistance < 0) {
                sourceDamageTakenRatio = (100 - penetratedSourceResistance) / 100;
            }

            let targetTaskDamageMultiplier = taskDamageApplies(source) ? 1.0 + target.combatDetails.combatStats.taskDamage : 1.0;
            let sourceDamageTakenMultiplier = 1.0 + source.combatDetails.combatStats.damageTaken;
            let targetDamageDoneMultiplier = targetTaskDamageMultiplier * sourceDamageTakenMultiplier * (reflectRules ? targetDamageMultiplier : 1)
                * (PATCH_RULES.SMITE_BY_MAX_HP ? smiteByMaxHp(target, source) : 1);

            let thornsMinDamage = 1;
            let thornsMaxDamage = targetDamageDoneMultiplier
                * target.combatDetails.defensiveMaxDamage
                * (1.0 + targetResistance / 100.0)
                * targetThornPower;

            if (thornsIsCrit) {
                thornsMaxDamage *= (1 + targetCritDamage);
                thornsMinDamage = thornsMaxDamage;
            }

            let thornsDamageRoll = CombatUtilities.randomInt(thornsMinDamage, thornsMaxDamage);

            // Smite (talisman): the thorns a player deals to a boss (live; the test server's is in the multiplier above).
            if (UNIQUE_SETTINGS.SMITE_ON_REFLECT && !PATCH_RULES.SMITE_BY_MAX_HP) {
                const smiteThorns = smiteMultiplier(target, source);
                if (smiteThorns !== 1) thornsDamageRoll *= smiteThorns;
            }

            let mitigatedThornsDamage = Math.ceil(sourceDamageTakenRatio * thornsDamageRoll);

            const thornsHpBefore = source.combatDetails.currentHitpoints;
            thornDamageDone = Math.min(mitigatedThornsDamage, source.combatDetails.currentHitpoints);
            source.combatDetails.currentHitpoints -= thornDamageDone;
            if (UNIQUE_SETTINGS.OVERKILL_REFLECT_KILLS && thornsHpBefore > 0 && source.combatDetails.currentHitpoints <= 0) {
                overkillStore(target, (UNIQUE_SETTINGS.OVERKILL_EXCESS_AFTER_MITIGATION ? mitigatedThornsDamage : thornsDamageRoll) - thornsHpBefore, null);
            }
        }

        let retaliationDamageDone = 0;
        if (target.combatDetails.combatStats.retaliation > 0) {
            let retaliationHitChance =
                Math.pow(target.combatDetails.smashAccuracyRating, 1.4) /
                (Math.pow(target.combatDetails.smashAccuracyRating, 1.4) + Math.pow(source.combatDetails.smashEvasionRating, 1.4));

            if (retaliationHitChance > Math.random()) {
                const retaliationIsCrit = reflectRules && targetCritChance > Math.random();

                let sourceEffectiveArmor = source.combatDetails.totalArmor;
                if (sourceEffectiveArmor > 0) {
                    sourceEffectiveArmor = sourceEffectiveArmor / (1.0 + shatterPenetration(target, target.combatDetails.combatStats.armorPenetration, retaliationIsCrit, false));
                }

                let sourceDamageTakenRatio = 100.0 / (100.0 + sourceEffectiveArmor);
                if (sourceEffectiveArmor < 0) {
                    sourceDamageTakenRatio = (100.0 - sourceEffectiveArmor) / 100.0;
                }

                let targetTaskDamageMultiplier = taskDamageApplies(source) ? 1.0 + target.combatDetails.combatStats.taskDamage : 1.0;
                let sourceDamageTakenMultiplier = 1.0 + source.combatDetails.combatStats.damageTaken;
                let targetPhysicalAmplify = reflectRules ? 1.0 + target.combatDetails.combatStats.physicalAmplify : 1.0;
                let retaliationDamageMultiplier = targetTaskDamageMultiplier * sourceDamageTakenMultiplier * targetPhysicalAmplify
                    * (PATCH_RULES.SMITE_BY_MAX_HP ? smiteByMaxHp(target, source) : 1);

                let premitigatedDamage = damageRoll;
                premitigatedDamage = Math.min(premitigatedDamage, target.combatDetails.defensiveMaxDamage * 5);

                let retaliationMinDamage = retaliationDamageMultiplier * target.combatDetails.combatStats.retaliation * premitigatedDamage;
                let retaliationMaxDamage = retaliationDamageMultiplier * target.combatDetails.combatStats.retaliation * (target.combatDetails.defensiveMaxDamage + premitigatedDamage);

                if (retaliationIsCrit) {
                    retaliationMaxDamage *= (1 + targetCritDamage);
                    retaliationMinDamage = retaliationMaxDamage;
                }

                let retaliationDamageRoll = CombatUtilities.randomInt(retaliationMinDamage, retaliationMaxDamage);
                // Smite (talisman): the retaliation a player deals to a boss (live; the test server's is in the multiplier above).
                if (UNIQUE_SETTINGS.SMITE_ON_REFLECT && !PATCH_RULES.SMITE_BY_MAX_HP) {
                    const smiteRetaliation = smiteMultiplier(target, source);
                    if (smiteRetaliation !== 1) retaliationDamageRoll *= smiteRetaliation;
                }
                let mitigatedRetaliationDamage = Math.ceil(sourceDamageTakenRatio * retaliationDamageRoll);
                const retaliationHpBefore = source.combatDetails.currentHitpoints;
                retaliationDamageDone = Math.min(mitigatedRetaliationDamage, source.combatDetails.currentHitpoints);
                source.combatDetails.currentHitpoints -= retaliationDamageDone;
                if (UNIQUE_SETTINGS.OVERKILL_REFLECT_KILLS && retaliationHpBefore > 0 && source.combatDetails.currentHitpoints <= 0) {
                    overkillStore(target, (UNIQUE_SETTINGS.OVERKILL_EXCESS_AFTER_MITIGATION ? mitigatedRetaliationDamage : retaliationDamageRoll) - retaliationHpBefore, null);
                }
            }
        }

        let lifeStealHeal = 0;
        if (!abilityEffect && didHit && source.combatDetails.combatStats.lifeSteal > 0) {
            // Test server: Overkill's true damage counts too (PATCH_RULES.OVERKILL_FIRST_TARGET_COUNTS).
            lifeStealHeal = source.addHitpoints(Math.floor(source.combatDetails.combatStats.lifeSteal * (PATCH_RULES.OVERKILL_FIRST_TARGET_COUNTS ? damageDone : hitDamageDone)));
        }

        let hpDrain = 0;
        if (abilityEffect && didHit && abilityEffect.hpDrainRatio > 0) {
            let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
            hpDrain = source.addHitpoints(Math.floor(abilityEffect.hpDrainRatio * hitDamageDone * healingAmplify));
        }

        let manaLeechMana = 0;
        if (!abilityEffect && didHit && source.combatDetails.combatStats.manaLeech > 0) {
            manaLeechMana = source.addManapoints(Math.floor(source.combatDetails.combatStats.manaLeech * hitDamageDone));
        }

        return { damageDone, hitDamageDone, didHit, thornDamageDone, thornType, retaliationDamageDone, lifeStealHeal, hpDrain, manaLeechMana, isCrit, damageRollRaw };
    }

    // strength: a factor on the heal roll (Echo's repeat, talisman), floored to whole HP; on the test server a factor on the heal
    // ratios before the roll (PATCH_RULES.ECHO_HALVES_RATIOS).
    static processHeal(source, abilityEffect, target, strength = 1) {
        if (abilityEffect.combatStyleHrid != "/combat_styles/magic") {
            throw new Error("Heal ability effect not supported for combat style: " + abilityEffect.combatStyleHrid);
        }

        let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
        let magicMaxDamage = source.combatDetails.magicMaxDamage;

        const onRatios = strength !== 1 && PATCH_RULES.ECHO_HALVES_RATIOS;
        let baseHealFlat = abilityEffect.damageFlat * (onRatios ? strength : 1);
        let baseHealRatio = abilityEffect.damageRatio * (onRatios ? strength : 1);

        let minHeal = healingAmplify * (1 + baseHealFlat);
        let maxHeal = healingAmplify * (baseHealRatio * magicMaxDamage + baseHealFlat);

        let heal = this.randomInt(minHeal, maxHeal);
        if (strength !== 1 && !onRatios) heal = Math.floor(heal * strength);
        let amountHealed = target.addHitpoints(heal);

        return amountHealed;
    }

    static processRevive(source, abilityEffect, target) {
        if (abilityEffect.combatStyleHrid != "/combat_styles/magic") {
            throw new Error("Heal ability effect not supported for combat style: " + abilityEffect.combatStyleHrid);
        }

        let healingAmplify = 1 + source.combatDetails.combatStats.healingAmplify;
        let magicMaxDamage = source.combatDetails.magicMaxDamage;

        let baseHealFlat = abilityEffect.damageFlat;
        let baseHealRatio = abilityEffect.damageRatio;

        let minHeal = healingAmplify * (1 + baseHealFlat);
        let maxHeal = healingAmplify * (baseHealRatio * magicMaxDamage + baseHealFlat);

        // Test server: a revive restores its maximum, no roll (PATCH_RULES.REVIVE_HEALS_MAX).
        let heal = PATCH_RULES.REVIVE_HEALS_MAX ? maxHeal : this.randomInt(minHeal, maxHeal);
        let amountHealed = target.addHitpoints(heal);
        target.combatDetails.currentManapoints = target.combatDetails.maxManapoints;
        target.clearCCs();

        // target.clearBuffs();

        return amountHealed;
    }

    static processSpendHp(source, abilityEffect) {
        let currentHp = source.combatDetails.currentHitpoints;
        let spendHpRatio = abilityEffect.spendHpRatio;

        let spentHp = Math.floor(currentHp * spendHpRatio);

        source.combatDetails.currentHitpoints -= spentHp;

        return spentHp;
    }

    static calculateTickValue(totalValue, totalTicks, currentTick) {
        let currentSum = Math.floor((currentTick * totalValue) / totalTicks);
        let previousSum = Math.floor(((currentTick - 1) * totalValue) / totalTicks);

        return currentSum - previousSum;
    }
}

export default CombatUtilities;
