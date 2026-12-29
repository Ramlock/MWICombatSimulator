import CombatSimulator from "./combatsimulator/combatSimulator";
import { abilityLevelsOf } from "./abilityExp.mjs";
import { applyRuleSettings, buildExtraBuffs, createZoneAndLabyrinth, createSimPlayer } from "./simSetup";

onmessage = async function (event) {
    switch (event.data.type) {
        case "start_simulation":
            // The setup is inside the try too: a setup the engine refuses (an unknown talisman line, zone or item) must reach the page as an error.
            try {
                applyRuleSettings(event.data.extra); // first: the data set and rules the setup reads
                let playersData = event.data.players;
                let players = [];
                let { zone, labyrinth } = createZoneAndLabyrinth(event.data.zone, event.data.labyrinth);
                for (let i = 0; i < playersData.length; i++) {
                    players.push(createSimPlayer(playersData[i], zone, labyrinth, buildExtraBuffs(event.data.extra, playersData[i].hrid)));
                }
                let simulationTimeLimit = event.data.simulationTimeLimit;
                let enableHpMpVisualization = event.data.extra.enableHpMpVisualization || false;
                let combatSimulator = new CombatSimulator(players, zone, labyrinth, { enableHpMpVisualization });
                combatSimulator.addEventListener("progress", (event) => {
                    this.postMessage({ 
                        type: "simulation_progress", 
                        progress: event.detail.progress, 
                        zone: event.detail.zone, 
                        difficultyTier: event.detail.difficultyTier,
                        labyrinth: event.detail.labyrinth,
                        roomLevel: event.detail.roomLevel,
                        timeSeriesData: event.detail.timeSeriesData
                    });
                });

                let simResult = await combatSimulator.simulate(simulationTimeLimit);
                this.postMessage({ type: "simulation_result", simResult: Object.assign(simResult, { abilityLevels: abilityLevelsOf(playersData) }) });
            } catch (e) {
                console.log(e);
                this.postMessage({ type: "simulation_error", error: e });
            }
            break;
    }
};
