import Buff from "./buff";
import guildBuffDetailMap from "./data/guildBuffDetailMap.json";

class GuildBuff {
    constructor(hrid, level) {
        this.hrid = hrid;
        this.level = level;

        let gameGuildBuff = guildBuffDetailMap[this.hrid];
        if (!gameGuildBuff) {
            throw new Error("No guild buff found for hrid: " + this.hrid);
        }

        // A skilling shrine (isCombat false) keeps its level and gives a fight nothing.
        this.buffs = [];
        for (const buffDetail of gameGuildBuff.isCombat ? gameGuildBuff.buffs : []) {
            this.buffs.push(new Buff(buffDetail, level));
        }
    }
}

export default GuildBuff;
