class Buff {
    startTime;

    constructor(buff, level = 1) {
        this.uniqueHrid = buff.uniqueHrid;
        this.typeHrid = buff.typeHrid;
        this.ratioBoost = buff.ratioBoost + (level - 1) * buff.ratioBoostLevelBonus;
        this.flatBoost = buff.flatBoost + (level - 1) * buff.flatBoostLevelBonus;
        this.duration = buff.duration;
        this.multiplierForSkillHrid = buff.multiplierForSkillHrid ?? "";
        this.multiplierPerSkillLevel = buff.multiplierPerSkillLevel ?? 0;
        // A buff given per damage dealt (Shield Bash in the test data; none in the live data): combatSimulator.js processAbilityBuffEffect.
        this.isPerDamageDealt = buff.isPerDamageDealt ?? false;
    }
}

export default Buff;
