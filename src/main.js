// First: the saved "Rules: live / test server" set is swapped in before any other module reads the game maps (dataSet.js).
import { currentRules, rulesDiffer, RULES_STORAGE_KEY } from "./combatsimulator/dataSet.js";
import { UNVERIFIED_RULES, UNVERIFIED_NOTES } from "./combatsimulator/patchRules.js";
import { UNIQUE_SETTINGS } from "./combatsimulator/talismans.js";
import Equipment from "./combatsimulator/equipment.js";
import Player from "./combatsimulator/player.js";
import abilityDetailMap from "./combatsimulator/data/abilityDetailMap.json";
import itemDetailMap from "./combatsimulator/data/itemDetailMap.json";
import houseRoomDetailMap from "./combatsimulator/data/houseRoomDetailMap.json";
import labyrinthUpgradeDetailMap from "./combatsimulator/data/labyrinthUpgradeDetailMap.json";
import guildBuffDetailMap from "./combatsimulator/data/guildBuffDetailMap.json";
import Ability from "./combatsimulator/ability.js";
import Consumable from "./combatsimulator/consumable.js";
import HouseRoom from "./combatsimulator/houseRoom"
import LabyrinthUpgrade from "./combatsimulator/labyrinthUpgrade";
import GuildBuff from "./combatsimulator/guildBuff";
import getImportedGuildBuffs from "./importGuildBuffs.js";
import { getTimeZeroPlayer, personalBuffHrids } from "./simSetup.js";
import { isPlanetZone } from "./zones.mjs";
import { getCombatStatsPanelValues, getCombatStatsPanelZeroKeys } from "./combatStatsPanel.js";
import { summarizeTriggerHolds } from "./combatsimulator/triggerHolds.js";
import { hasHold, heldPopupHtml } from "./combatsimulator/heldPopup.js";
import { rolledDrops, expectedDrops } from "./combatsimulator/lootPricing.js";
import { cellValue, parseNumber, formatNumber, formatUnit, percentSign, percentFixedHtml, exactNumber, exactUnit, numberHtml, percentHtml, setNumberText, setNumberFormatSettings, refreshFormattedNumbers, alignNumberColumns } from "./numberFormat.js";
import combatTriggerDependencyDetailMap from "./combatsimulator/data/combatTriggerDependencyDetailMap.json";
import combatTriggerConditionDetailMap from "./combatsimulator/data/combatTriggerConditionDetailMap.json";
import combatTriggerComparatorDetailMap from "./combatsimulator/data/combatTriggerComparatorDetailMap.json";
import abilitySlotsLevelRequirementList from "./combatsimulator/data/abilitySlotsLevelRequirementList.json";
import actionDetailMap from "./combatsimulator/data/actionDetailMap.json";
import combatMonsterDetailMap from "./combatsimulator/data/combatMonsterDetailMap.json";
import damageTypeDetailMap from "./combatsimulator/data/damageTypeDetailMap.json";
import combatStyleDetailMap from "./combatsimulator/data/combatStyleDetailMap.json";
import openableLootDropMap from "./combatsimulator/data/openableLootDropMap.json";
import achievementTierMap from "./combatsimulator/data/achievementTierDetailMap.json"
import achievementDetailMap from "./combatsimulator/data/achievementDetailMap.json"

import { fetchMarketplace } from "./marketplace.mjs";
import { profitPerDay, mapKey } from "./xpChart.mjs";
import { priceDrops, cleanTypedPrices } from "./typedDropPrices.mjs";
import { unitPrice, addDerivedPrices } from "./unitPrice.mjs";
import { workerErrorReport, windowErrorReport } from "./errorReport.mjs";
import { createXpChartView } from "./xpChartView.js";
import { splitGroupImport, applyGroupSelection } from "./groupSelection.mjs";
import { withSlotCharacter, slotCharacter, modeAfterImport, shownNames, uniqueSlotNames } from "./slotNames.mjs";
import { importedNames, showImportNote } from "./importNote.mjs";
import { wrongInSolo, wrongInGroup } from "./importCheck.mjs";
import { keepGroup, loadKeptGroup } from "./savedGroup.mjs";
import { renameOldItems } from "./renamedItems.mjs";
import { setupInRules } from "./setupInRules.mjs";
import { parseMinGain, MIN_GAIN_PCT as WHATIF_MIN_GAIN_PCT } from './whatif/minGain.mjs';
import { makeSure as whatIfMakeSure } from './whatif/howSure.mjs';
import { LEVERS as WHATIF_LEVERS, API as WHATIF_API, pageSetups as whatIfPageSetups, searchRequest as whatIfSearchRequest, settingsKey as whatIfSettingsKey, applyToSlots as whatIfApplyToSlots, opsFor as whatIfOpsFor, diffSetups as whatIfDiffSetups, renderProgress as whatIfRenderProgress, renderRounds as whatIfRenderRounds, partOnShow as whatIfPartOnShow, ownStage as whatIfOwnStage, roundOnShow as whatIfRoundOnShow, partStage as whatIfPartStage, rowLabel as whatIfRowLabel, renderNoRound as whatIfRenderNoRound, renderRoundChips as whatIfRenderRoundChips, renderResult as whatIfRenderResult, soFarSteps as whatIfSoFarSteps, namesFrom as whatIfNamesFrom, renderDiff as whatIfRenderDiff, parseExport as whatIfParseExport, exportStatus as whatIfExportStatus, exportKey as whatIfExportKey, EXPORT_LEVERS as WHATIF_EXPORT_LEVERS, exportLeverView as whatIfExportLeverView, exportHolds as whatIfExportHolds, noAbilityList as whatIfNoAbilityList, SEARCH_OFF_KEY as WHATIF_SEARCH_OFF_KEY, parseSearchOff as whatIfParseSearchOff, searchOffText as whatIfSearchOffText, pollDelay as whatIfPollDelay, FAST_FOR_MS as WHATIF_FAST_FOR_MS, slotHasData as whatIfSlotHasData, shrineLevelsFromSlots as whatIfShrineLevelsFromSlots, openTicks as whatIfOpenTicks, budgetDefault as whatIfBudgetDefault, noCoinHeld as whatIfNoCoinHeld, stageLabel as whatIfStageLabel, localizeDesc as whatIfLocalizeDesc } from "./whatif/panel.mjs";
import { buildHistory as whatIfBuildHistory, listRound as whatIfListRound } from "./whatif/history.mjs";
import { renderPartRows as whatIfRenderPartRows, partRowText as whatIfPartRowText } from "./whatif/partRows.mjs";
import { sealsOf } from "./whatif/seals.mjs";
import { leverShown as whatIfLeverShown, noList as whatIfNoLoadoutList } from "./whatif/loadoutPanel.mjs";
import { dungeonsOf, goalWord as whatIfGoalWord, isDungeonGoal } from "./whatif/dungeonPanel.mjs";
import { fillZones as whatIfFillZones, nameZoneGroups as whatIfNameZoneGroups, fitPlaceFields as whatIfFitPlaceFields, pageZone as whatIfPageZone, pickedMaxTier as whatIfPickedMaxTier, setPagePlace as whatIfSetPagePlace, tokensPicked as whatIfTokensPicked } from "./whatif/placeFields.mjs";
import { POLL_MS as WHATIF_POLL_MS, FAST_POLL_MS as WHATIF_FAST_POLL_MS, searchBody as whatIfSearchBody, whenText as whatIfWhenText, paybackText as whatIfPaybackText } from "./whatif/panel.mjs";
import { PLACES_API, SURVIVAL_LEVERS as WHATIF_SURVIVAL_LEVERS, SEARCHED_PLACES as WHATIF_SEARCHED_PLACES, allPlaces as whatIfAllPlaces, placesBody as whatIfPlacesBody, placesKey as whatIfPlacesKey, renderPicker as whatIfRenderPicker, renderSurvival as whatIfRenderSurvival, placesAction as whatIfPlacesAction, halted as whatIfHalted, renderPlacesRun as whatIfRenderPlacesRun, placesEntry as whatIfPlacesEntry, placeApply as whatIfPlaceApply, deathsLimitOf as whatIfDeathsLimitOf } from "./whatif/placesPanel.mjs";
import { createChartHost as whatIfCreateCharts, endedStages as whatIfEndedStages, shownCharts as whatIfShownCharts } from "./whatif/chartView.mjs";
import { RUNNER_DOWNLOAD_URL, RUNNER_ZIP_URL } from "./whatif/runnerDownload.mjs";
import { PAGE_URL, RUNNER_URL, RUNNER_TIMEOUT_MS, RUNNER_RETRY_MS, PERMISSION_NAMES as RUNNER_PERMISSION_NAMES, onOpen as runnerOnOpen, afterProbe as runnerAfterProbe, engineDiffers as runnerEngineDiffers, engineOf as runnerEngineOf, siteSettingsAddress as runnerSiteSettingsAddress, placesUsable as runnerPlacesUsable } from "./whatif/runnerLink.mjs";
import { talismanViewHtml } from "./talismanView.mjs";
import { abilityExpRows, abilityExpHtml } from "./abilityExp.mjs";
import { damageRows } from "./damageRows.mjs";
import levelExperienceTable from "../tools/whatif/levelExperienceTable.json";
import { importedTalismans } from "./combatsimulator/talismans";
import { morphInto as whatIfMorphInto } from "./whatif/morph.mjs";
import { attachTips as whatIfAttachTips } from "./whatif/tip.mjs";
import patchNote from "../patchNote.json";
import patchNoteI18n from "../patchNote.i18n.json";

const ONE_SECOND = 1e9;
const ONE_HOUR = 60 * 60 * ONE_SECOND;

let buttonStartSimulation = document.getElementById("buttonStartSimulation");
let buttonStopSimulation = document.getElementById("buttonStopSimulation");
let progressbar = document.getElementById("simulationProgressBar");
let simStartTime = 0;

// The progress bar text, "37% (1.2s)", with the exact elapsed time on hover, both in the number mode in force when drawn.
function setProgressText(percent) {
    const elapsed = (Date.now() - simStartTime) / 1000;
    progressbar.innerHTML = percent + percentSign() + " (" + formatUnit(elapsed, "s") + ")";
    progressbar.title = percent + percentSign() + " (" + exactUnit(elapsed, "s") + ")";
}

let worker = new Worker(new URL("worker.js", import.meta.url));
let multiWorker = new Worker(new URL("multiWorker.js", import.meta.url));
let workerPool = [];


let player = new Player();
let selectedPlayers = [];
let food = [null, null, null];
let drinks = [null, null, null];
let abilities = [null, null, null, null];
let triggerMap = {};
let modalTriggers = [];
let currentSimResults = {};

let currentPlayerTabId = '1';
// What an empty player is: the sim's defaults, and what a party import falls back to for a kind a slot holds nothing for.
const EMPTY_PLAYER_DATA = "{\"player\":{\"attackLevel\":1,\"magicLevel\":1,\"meleeLevel\":1,\"rangedLevel\":1,\"defenseLevel\":1,\"staminaLevel\":1,\"intelligenceLevel\":1,\"equipment\":[]},\"food\":{\"/action_types/combat\":[{\"itemHrid\":\"\"},{\"itemHrid\":\"\"},{\"itemHrid\":\"\"}]},\"drinks\":{\"/action_types/combat\":[{\"itemHrid\":\"\"},{\"itemHrid\":\"\"},{\"itemHrid\":\"\"}]},\"abilities\":[{\"abilityHrid\":\"\",\"level\":\"1\"},{\"abilityHrid\":\"\",\"level\":\"1\"},{\"abilityHrid\":\"\",\"level\":\"1\"},{\"abilityHrid\":\"\",\"level\":\"1\"},{\"abilityHrid\":\"\",\"level\":\"1\"}],\"triggerMap\":{},\"zone\":\"/actions/combat/fly\",\"simulationTime\":\"100\",\"houseRooms\":{\"/house_rooms/dairy_barn\":0,\"/house_rooms/garden\":0,\"/house_rooms/log_shed\":0,\"/house_rooms/forge\":0,\"/house_rooms/workshop\":0,\"/house_rooms/sewing_parlor\":0,\"/house_rooms/kitchen\":0,\"/house_rooms/brewery\":0,\"/house_rooms/laboratory\":0,\"/house_rooms/dining_room\":0,\"/house_rooms/library\":0,\"/house_rooms/dojo\":0,\"/house_rooms/gym\":0,\"/house_rooms/armory\":0,\"/house_rooms/archery_range\":0,\"/house_rooms/mystical_study\":0,\"/house_rooms/observatory\":0},\"achievements\":{}}";
let playerDataMap = {
    "1": EMPTY_PLAYER_DATA,
    "2": EMPTY_PLAYER_DATA,
    "3": EMPTY_PLAYER_DATA,
    "4": EMPTY_PLAYER_DATA,
    "5": EMPTY_PLAYER_DATA
};
window.revenue = 0;
window.noRngRevenue = 0;
window.expenses = 0;
window.profit = 0;
window.noRngProfit = 0;

// #region Worker

function onWorkerMessage(event) {
    switch (event.data.type) {
        case "simulation_result":
            progressbar.style.width = "100%";
            setProgressText("100");
            //console.log("SIM RESULTS: ", event.data.simResult);
            showSimulationResult(event.data.simResult);
            updateContent();
            buttonStartSimulation.disabled = false;
            buttonStopSimulation.style.display = 'none';
            document.getElementById('buttonShowAllSimData').style.display = 'none';
            break;
        case "simulation_progress":
            let progress = Math.floor(100 * event.data.progress);
            progressbar.style.width = progress + "%";
            setProgressText(progress);
            // 实时更新图表
            if (event.data.timeSeriesData && document.getElementById('hpMpVisualizationToggle').checked) {
                updateChartsRealtime(event.data.timeSeriesData);
            }
            break;
        case "simulation_error":
            showErrorModal(workerErrorReport(event.data.error));
            break;
    }
};

function onMultiWorkerMessage(event) {
    switch (event.data.type) {
        case "simulation_result_allZones":
        case "simulation_result_allLabyrinths":
            progressbar.style.width = "100%";
            setProgressText("100");
            showAllSimulationResults(event.data.simResults);
            updateContent();
            buttonStartSimulation.disabled = false;
            buttonStopSimulation.style.display = 'none';
            document.getElementById('buttonShowAllSimData').style.display = 'block';
            break;
        case "simulation_progress":
            let progress = Math.floor(100 * event.data.progress);
            progressbar.style.width = progress + "%";
            setProgressText(progress);
            break;
        case "simulation_error":
            showErrorModal(workerErrorReport(event.data.error));
            break;
    }
};

// #endregion

// #region Equipment

function initEquipmentSection() {
    ["head", "body", "legs", "feet", "hands", "main_hand", "two_hand", "off_hand", "pouch", "neck", "earrings", "ring", "back", "belt", "charm"].forEach((type) => {
        initEquipmentSelect(type);
        initEnhancementLevelInput(type);
    });
}

function initEquipmentSelect(equipmentType) {
    let selectId = "selectEquipment_";
    if (equipmentType == "main_hand" || equipmentType == "two_hand") {
        selectId += "weapon";
    } else {
        selectId += equipmentType;
    }
    let selectElement = document.getElementById(selectId);

    let gameEquipment = Object.values(itemDetailMap)
        .filter((item) => item.categoryHrid == "/item_categories/equipment")
        .filter((item) => item.equipmentDetail.type == "/equipment_types/" + equipmentType)
        .sort((a, b) => a.sortIndex - b.sortIndex);

    for (const equipment of Object.values(gameEquipment)) {
        let opt = new Option(equipment.name, equipment.hrid);
        opt.setAttribute("data-i18n", "itemNames." + equipment.hrid);
        selectElement.add(opt);
    }

    selectElement.addEventListener("change", (event) => {
        equipmentSelectHandler(event, equipmentType);
    });
}

function initHouseRoomsModal() {
    let houseRoomsList = document.getElementById("houseRoomsList");
    let newChildren = [];
    let houseRooms = Object.values(houseRoomDetailMap).sort((a, b) => a.sortIndex - b.sortIndex);
    player.houseRooms = {};

    for (const room of Object.values(houseRooms)) {
        player.houseRooms[room.hrid] = 0;

        let row = createElement("div", "row mb-2");

        let nameCol = createElement("div", "col-md-4 offset-md-3 align-self-center", room.name);
        nameCol.setAttribute("data-i18n", "houseRoomNames." + room.hrid);
        row.appendChild(nameCol);

        let levelCol = createElement("div", "col-md-2");
        let levelInput = createHouseInput(room.hrid);

        levelInput.addEventListener("input", function (e) {
            let inputValue = e.target.value;
            const hrid = e.target.dataset.houseHrid;
            player.houseRooms[hrid] = parseInt(inputValue);
        });

        levelCol.appendChild(levelInput);
        row.appendChild(levelCol);

        newChildren.push(row);
    }

    houseRoomsList.replaceChildren(...newChildren);
}

function createHouseInput(hrid) {
    let levelInput = document.createElement("input");
    levelInput.className = "form-control";
    levelInput.type = "number";
    levelInput.placeholder = 0;
    levelInput.min = 0;
    levelInput.max = 8;
    levelInput.step = 1;
    levelInput.dataset.houseHrid = hrid;

    return levelInput;
}

function initLabyrinthUpgradesModal() {
    let labyrinthUpgradesList = document.getElementById("labyrinthUpgradesList");
    let newChildren = [];
    let labyrinthUpgrades = Object.values(labyrinthUpgradeDetailMap).sort((a, b) => a.sortIndex - b.sortIndex);
    player.labyrinthUpgrades = {};

    for (const upgrade of Object.values(labyrinthUpgrades)) {
        player.labyrinthUpgrades[upgrade.uniqueHrid] = 0;

        let row = createElement("div", "row mb-2");

        let nameCol = createElement("div", "col-md-4 offset-md-3 align-self-center");
        let nameText = createElement("div", "");
        nameText.setAttribute("data-i18n", "buffTypeNames." + upgrade.typeHrid);
        nameCol.appendChild(nameText);
        row.appendChild(nameCol);

        let levelCol = createElement("div", "col-md-2");
        let levelInput = createLabyrinthUpgradeInput(upgrade.uniqueHrid, upgrade.maxLevel);

        levelInput.addEventListener("input", function (e) {
            const hrid = e.target.dataset.labyrinthUpgradeHrid;
            player.labyrinthUpgrades[hrid] = parseInt(e.target.value) || 0;
        });

        levelCol.appendChild(levelInput);
        row.appendChild(levelCol);

        newChildren.push(row);
    }

    labyrinthUpgradesList.replaceChildren(...newChildren);
}

function createLabyrinthUpgradeInput(hrid, maxLevel) {
    let levelInput = document.createElement("input");
    levelInput.className = "form-control";
    levelInput.type = "number";
    levelInput.placeholder = 0;
    levelInput.min = 0;
    levelInput.max = maxLevel;
    levelInput.step = 1;
    levelInput.dataset.labyrinthUpgradeHrid = hrid;

    return levelInput;
}

function initGuildBuffsModal() {
    let guildBuffsList = document.getElementById("guildBuffsList");
    let newChildren = [];
    let guildBuffs = Object.values(guildBuffDetailMap)
        // .filter((guildBuff) => guildBuff.isCombat === true)
        .sort((a, b) => a.sortIndex - b.sortIndex);
    player.guildBuffs = {};

    for (const guildBuff of Object.values(guildBuffs)) {
        player.guildBuffs[guildBuff.hrid] = 0;

        let row = createElement("div", "row mb-2");

        let nameCol = createElement("div", "col-md-6 offset-md-1 align-self-center");
        let nameText = createElement("div", "");
        nameText.setAttribute("data-i18n", "guildShrineNames." + guildBuff.shrineHrid);
        nameCol.appendChild(nameText);

        let buffDesc = createElement("div", "small text-secondary");
        let buffType = createElement("span", "");
        buffType.setAttribute("data-i18n", "guildPanel." + (guildBuff.isCombat?"combat":"skilling"));
        buffDesc.appendChild(buffType);

        guildBuff.buffs.forEach((buff, index) => {
            if (index > 0) {
                buffDesc.appendChild(document.createTextNode(" / "));
            }
            let buffName = createElement("span", "");
            buffName.setAttribute("data-i18n", "buffTypeNames." + buff.typeHrid);
            buffDesc.appendChild(buffName);
        });
        nameCol.appendChild(buffDesc);
        row.appendChild(nameCol);

        let levelCol = createElement("div", "col-md-2");
        let levelInput = createGuildBuffInput(guildBuff.hrid);

        levelInput.addEventListener("input", function (e) {
            const hrid = e.target.dataset.guildBuffHrid;
            player.guildBuffs[hrid] = parseInt(e.target.value) || 0;
        });

        levelCol.appendChild(levelInput);
        row.appendChild(levelCol);

        newChildren.push(row);
    }

    guildBuffsList.replaceChildren(...newChildren);
}

function createGuildBuffInput(hrid) {
    let levelInput = document.createElement("input");
    levelInput.className = "form-control";
    levelInput.type = "number";
    levelInput.placeholder = 0;
    levelInput.min = 0;
    levelInput.max = 20;
    levelInput.step = 1;
    levelInput.dataset.guildBuffHrid = hrid;

    return levelInput;
}

const labyrinthUpgradeExportKeyMap = {
    "/buff_uniques/labyrinth_upgrade_attack_speed": "labyrinthAttackSpeedLevel",
    "/buff_uniques/labyrinth_upgrade_cast_speed": "labyrinthCastSpeedLevel",
    "/buff_uniques/labyrinth_upgrade_combat_damage": "labyrinthCombatDamageLevel",
    "/buff_uniques/labyrinth_upgrade_critical_rate": "labyrinthCriticalRateLevel",
    "/buff_uniques/labyrinth_upgrade_experience": "labyrinthExperienceLevel",
};

function convertLabyrinthUpgradesToExport(labyrinthUpgrades) {
    let labyrinth = {};
    for (const [hrid, level] of Object.entries(labyrinthUpgrades ?? {})) {
        const exportKey = labyrinthUpgradeExportKeyMap[hrid];
        if (exportKey && level > 0) {
            labyrinth[exportKey] = level;
        }
    }
    return labyrinth;
}

function convertLabyrinthExportToUpgrades(labyrinth) {
    let labyrinthUpgrades = {};
    for (const [hrid, exportKey] of Object.entries(labyrinthUpgradeExportKeyMap)) {
        const level = parseInt(labyrinth?.[exportKey]) || 0;
        if (level > 0) {
            labyrinthUpgrades[hrid] = level;
        }
    }
    return labyrinthUpgrades;
}

function applyLabyrinthUpgradesToState(labyrinth) {
    const importMap = convertLabyrinthExportToUpgrades(labyrinth);
    let labyrinthUpgrades = Object.values(labyrinthUpgradeDetailMap).sort((a, b) => a.sortIndex - b.sortIndex);
    for (const upgrade of labyrinthUpgrades) {
        const field = document.querySelector('[data-labyrinth-upgrade-hrid="' + upgrade.uniqueHrid + '"]');
        const level = importMap[upgrade.uniqueHrid] || 0;
        field.value = level ? level : '';
        player.labyrinthUpgrades[upgrade.uniqueHrid] = level;
    }
}

// The house rooms of an import, an equipment set or a player: a room it leaves out is 0, one the data does not know is skipped.
function applyHouseRoomsToState(houseRooms) {
    player.houseRooms = {};
    for (const { hrid } of Object.values(houseRoomDetailMap)) {
        const level = parseInt(houseRooms?.[hrid]) || 0;
        document.querySelector('[data-house-hrid="' + hrid + '"]').value = level ? level : '';
        player.houseRooms[hrid] = level;
    }
}

// Every shrine of the list, combat and skilling: a level the setup leaves out is 0.
function applyGuildBuffsToState(importMap) {
    for (const guildBuff of Object.values(guildBuffDetailMap)) {
        const field = document.querySelector('[data-guild-buff-hrid="' + guildBuff.hrid + '"]');
        const level = parseInt(importMap?.[guildBuff.hrid]) || 0;
        field.value = level ? level : '';
        player.guildBuffs[guildBuff.hrid] = level;
    }
}

function refreshAchievementStatics() {
    let tierMap = Object.values(achievementTierMap).sort((a, b) => a.sortIndex - b.sortIndex);
    for(const tier of Object.values(tierMap)) {
        const checks = document.querySelectorAll(`input[data-achievement-hrid][data-tier="${tier.sortIndex}"]`);
        const done = Array.from(checks).filter(cb => cb.checked).length;
        const total = checks.length;

        const stat = document.getElementById(`AchTier${tier.sortIndex}Statics`);
        stat.innerText = `(${done}/${total})`;
        if (done == total) {
            // set to green
            stat.classList.remove("text-secondary");
            stat.classList.add("text-success");
        } else {
            // set to secondary
            stat.classList.remove("text-success");
            stat.classList.add("text-secondary");
        }
    }
}

function initAchievementsModal(){
    let achievementsList = document.getElementById("achievementsList");
    let newChildren = [];
    player.achievements = {};

    let tierMap = Object.values(achievementTierMap).sort((a, b) => a.sortIndex - b.sortIndex);
    for(const tier of Object.values(tierMap)) {
        let detailMap = Object.values(achievementDetailMap).filter((detail) => detail.tierHrid == tier.hrid).sort((a, b) => a.sortIndex - b.sortIndex);
        let detailMapCount = detailMap.length;
        if (detailMapCount <= 0) continue;

        let card = createElement("div", "card");
        let cardHeader = createElement("div", "card-header d-flex align-items-center");

        let cardTitle = createElement("a", "btn", tier.name);
        cardTitle.setAttribute("data-bs-toggle","collapse");
        cardTitle.setAttribute("href", `#AchTier${tier.sortIndex}`);
        cardTitle.setAttribute("data-i18n", "achievementTierNames."+tier.hrid);
        cardHeader.appendChild(cardTitle);

        let bufDesc = createElement("div", "small text-secondary");
        let buffName = createElement("i", "");
        buffName.setAttribute("data-i18n", "buffTypeNames."+tier["buff"].typeHrid);
        bufDesc.appendChild(buffName);
        let buffValue = createElement("i", "");
        const buffPercent = parseFloat(tier["buff"].ratioBoost==0?tier["buff"].flatBoost:tier["buff"].ratioBoost)*100;
        buffValue.innerText = ":+" + buffPercent + percentSign();
        buffValue.title = "+" + exactNumber(buffPercent) + percentSign();
        bufDesc.appendChild(buffValue);
        cardHeader.appendChild(bufDesc);

        let cardStatics = createElement("div", "ms-auto btn", `(0/${detailMapCount})`);
        cardStatics.id = `AchTier${tier.sortIndex}Statics`;
        cardStatics.dataset.checked = "true";
        cardStatics.addEventListener("click", function (e) {
            const checks = document.querySelectorAll(`input[data-achievement-hrid][data-tier="${tier.sortIndex}"]`);
            for (const check of checks) {
                check.checked = cardStatics.dataset.checked == "true";
                const hrid = check.dataset.achievementHrid;
                player.achievements[hrid] = check.checked;
            }
            cardStatics.dataset.checked = cardStatics.dataset.checked == "true" ? "false" : "true";
            refreshAchievementStatics();
            updateCombatStatsUI();
        });
        cardHeader.appendChild(cardStatics);

        card.appendChild(cardHeader);

        let cardMain = createElement("div", "collapse");
        cardMain.id = `AchTier${tier.sortIndex}`;
        let cardBody = createElement("div", "card-body");

        for (const detail of Object.values(detailMap)) {
            let row = createElement("div", "row mb-2");

            let formCheck = createElement("div", "form-check");
            let input = createElement("input", "form-check-input");
            input.setAttribute("type", "checkbox");
            input.setAttribute("data-tier", tier.sortIndex);
            input.id = `AchDetail${detail.sortIndex}`;
            input.dataset.achievementHrid = detail.hrid;
            input.addEventListener("change", function (e) {
                const hrid = e.target.dataset.achievementHrid;
                player.achievements[hrid] = e.target.checked;

                refreshAchievementStatics();
            });
            formCheck.appendChild(input);

            let name = createElement("label", "form-check-label", detail.name);
            name.setAttribute("data-i18n", "achievementNames." + detail.hrid);
            name.setAttribute("for", `AchDetail${detail.sortIndex}`);
            formCheck.appendChild(name);
            row.appendChild(formCheck);
            cardBody.appendChild(row);
        }
        cardMain.appendChild(cardBody);
        card.appendChild(cardMain);

        newChildren.push(card);
    }

    achievementsList.replaceChildren(...newChildren);
}

function initEnhancementLevelInput(equipmentType) {
    let inputId = "inputEquipmentEnhancementLevel_";
    if (equipmentType == "main_hand" || equipmentType == "two_hand") {
        inputId += "weapon";
    } else {
        inputId += equipmentType;
    }

    let inputElement = document.getElementById(inputId);
    inputElement.value = 0;
    inputElement.addEventListener("change", enhancementLevelInputHandler);
}

function equipmentSelectHandler(event, type) {
    let equipmentType = "/equipment_types/" + type;

    if (!event.target.value) {
        updateEquipmentState();
        updateUI();
        return;
    }

    let gameItem = itemDetailMap[event.target.value];

    // Weapon select has two handlers because of mainhand and twohand weapons. Ignore the handler with the wrong type
    if (gameItem.equipmentDetail.type != equipmentType) {
        return;
    }

    if (type == "two_hand") {
        document.getElementById("selectEquipment_off_hand").value = "";
        document.getElementById("inputEquipmentEnhancementLevel_off_hand").value = 0;
    }
    if (type == "off_hand" && player.equipment["/equipment_types/two_hand"]) {
        document.getElementById("selectEquipment_weapon").value = "";
        document.getElementById("inputEquipmentEnhancementLevel_weapon").value = 0;
    }

    updateEquipmentState();
    updateUI();
}

function enhancementLevelInputHandler() {
    updateEquipmentState();
    updateUI();
}

function updateEquipmentState() {
    ["head", "body", "legs", "feet", "hands", "main_hand", "two_hand", "off_hand", "pouch", "neck", "earrings", "ring", "back", "belt", "charm"].forEach((type) => {
        let equipmentType = "/equipment_types/" + type;
        let selectType = type;
        if (type == "main_hand" || type == "two_hand") {
            selectType = "weapon";
        }

        let equipmentSelect = document.getElementById("selectEquipment_" + selectType);
        let equipmentHrid = equipmentSelect.value;

        if (!equipmentHrid) {
            player.equipment[equipmentType] = null;
            return;
        }

        let gameItem = itemDetailMap[equipmentHrid];

        // Clear old weapon if a weapon of a different type is equipped
        if (gameItem.equipmentDetail.type != equipmentType) {
            player.equipment[equipmentType] = null;
            return;
        }

        let enhancementLevel = Number(document.getElementById("inputEquipmentEnhancementLevel_" + selectType).value);
        player.equipment[equipmentType] = new Equipment(gameItem.hrid, enhancementLevel);
    });
}

document.getElementById("selectEquipment_set").onchange = changeEquipmentSetListener;

function changeEquipmentSetListener() {
    let value = this.value
    let optgroupType = this.options[this.selectedIndex].parentNode.label;

    ["head", "body", "legs", "feet", "hands"].forEach((type) => {
        let selectType = type;

        let currentEquipment = document.getElementById("selectEquipment_" + selectType);
        if (type === "feet") {
            type = "_boots";
        }
        if (type === "hands") {
            if (optgroupType === "RANGED") {
                type = "_bracers";
            } else if (optgroupType === "MAGIC") {
                type = "_gloves";
            } else {
                type = "_gauntlets";
            }
        }
        if (type === "head") {
            if (optgroupType === "RANGED") {
                type = "_hood";
            } else if (optgroupType === "MAGIC") {
                type = "_hat";
            } else {
                type = "_helmet";
            }
        }
        if (type === "legs") {
            if (optgroupType === "RANGED") {
                type = "_chaps";
            } else if (optgroupType === "MAGIC") {
                type = "_robe_bottoms";
            } else {
                type = "_plate_legs";
            }
        }
        if (type === "body") {
            if (optgroupType === "RANGED") {
                type = "_tunic";
            } else if (optgroupType === "MAGIC") {
                type = "_robe_top";
            } else {
                type = "_plate_body";
            }
        }
        currentEquipment.value = "/items/" + value.toLowerCase() + type;
    });
    updateEquipmentState();
    updateUI();
}

// #endregion

// #region Combat Stats

// The visible player as the engine has it at time 0 of a simulation of the selected zone, with the slotted drinks and the equipped auras on (as in the first seconds of a fight): the DTO the
// worker gets and the worker's own setup (src/simSetup.js), so house rooms, achievements, guild buffs,
// labyrinth upgrades (labyrinth simulations only), zone buffs, Moo Pass, community and personal buffs are in.
function getCombatStatsUnit() {
    player.updateCombatDetails(); // equipment-only stats of the UI player; buildSimPlayerDTO reads its slot counts
    try {
        let { simZone, simLabyrinth } = getSimZoneSpecs();
        return getTimeZeroPlayer(buildSimPlayerDTO(), simZone, simLabyrinth, getSimExtra());
    } catch (e) {
        // e.g. no zone selected yet while the page loads
        console.error(e);
        return player;
    }
}

function updateCombatStatsUI() {
    let unit = getCombatStatsUnit();

    let combatStyleElement = document.getElementById("combatStat_combatStyleHrid");
    let combatStyle = unit.combatDetails.combatStats.combatStyleHrid;
    combatStyleElement.setAttribute("data-i18n", "combatStyleNames." + combatStyle);
    combatStyleElement.innerHTML = combatStyleDetailMap[combatStyle].name;

    let damageTypeElement = document.getElementById("combatStat_damageType");
    let damageType = damageTypeDetailMap[unit.combatDetails.combatStats.damageType];
    damageTypeElement.setAttribute("data-i18n", "damageTypeNames." + damageType.hrid);
    damageTypeElement.innerHTML = damageType.name;

    // The two training rows are written already translated (their data-i18n key through i18next): the stats are redrawn on a zone, tier or
    // buff change (initCombatStatsRefresh) with no translation pass after, so a raw hrid written here would stay on screen.
    const translated = (key, raw) => (i18next.isInitialized ? i18next.t(key) : raw);
    let primaryTrainingElement = document.getElementById("combatStat_primaryTraining");
    let primaryTraining = unit.combatDetails.combatStats.primaryTraining;
    primaryTrainingElement.setAttribute("data-i18n", "skillNames." + primaryTraining);
    primaryTrainingElement.textContent = translated("skillNames." + primaryTraining, primaryTraining);

    let focusTrainingElement = document.getElementById("combatStat_focusTraining");
    let focusTraining = unit.combatDetails.combatStats.focusTraining;
    const focusKey = focusTraining ? "skillNames." + focusTraining : "characterSelectPage.slots.empty";
    focusTrainingElement.setAttribute("data-i18n", focusKey);
    focusTrainingElement.textContent = translated(focusKey, focusTraining ?? "");

    const zeroStats = new Set(getCombatStatsPanelZeroKeys(unit.combatDetails));
    for (const [stat, value] of Object.entries(getCombatStatsPanelValues(unit.combatDetails))) {
        const element = document.getElementById("combatStat_" + stat);
        element.innerHTML = value;
        const row = element.closest(".row");
        if (row) row.style.display = zeroStats.has(stat) ? "none" : "";
    }
    alignNumbers();
}

// Lines the numbers of every column up (one number of decimals per column, src/numberFormat.js); run after a table or list renders.
function alignNumbers() {
    alignNumberColumns(document);
}

// #endregion

// #region Level

function initLevelSection() {
    ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"].forEach((skill) => {
        let levelInput = document.getElementById("inputLevel_" + skill);
        levelInput.value = 1;
        levelInput.addEventListener("change", levelInputHandler);
    });
}

function levelInputHandler() {
    updateLevels();
    updateUI();
}

function updateLevels() {
    ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"].forEach((skill) => {
        let levelInput = document.getElementById("inputLevel_" + skill);
        player[skill + "Level"] = Number(levelInput.value);
    });
    updateCombatLevel();
}

function calcCombatLevel(staminaLevel, intelligenceLevel, defenseLevel, attackLevel, meleeLevel, rangedLevel, magicLevel) {
    return 0.1 * (staminaLevel + intelligenceLevel + attackLevel + defenseLevel + Math.max(meleeLevel, rangedLevel, magicLevel)) + 
        0.5 * Math.max(attackLevel, defenseLevel, meleeLevel, rangedLevel, magicLevel)
    ;
}


function updateCombatLevel() {
    let staminaLevel = player["staminaLevel"];
    let intelligenceLevel = player["intelligenceLevel"];
    let defenseLevel = player["defenseLevel"];
    let attackLevel = player["attackLevel"];
    let meleeLevel = player["meleeLevel"];
    let rangedLevel = player["rangedLevel"];
    let magicLevel = player["magicLevel"];

    let levelInput = document.getElementById("inputLevel_combat");
    levelInput.value = parseFloat(calcCombatLevel(staminaLevel, intelligenceLevel, defenseLevel, attackLevel, meleeLevel, rangedLevel, magicLevel).toFixed(1));
}

// #endregion

// #region Food

function initFoodSection() {
    for (let i = 0; i < 3; i++) {
        let element = document.getElementById("selectFood_" + i);

        let gameFoods = Object.values(itemDetailMap)
            .filter((item) => item.categoryHrid == "/item_categories/food")
            .sort((a, b) => a.sortIndex - b.sortIndex);

        for (const food of Object.values(gameFoods)) {
            let opt = new Option(food.name, food.hrid);
            opt.setAttribute("data-i18n", "itemNames." + food.hrid);
            element.add(opt);
        }

        element.addEventListener("change", foodSelectHandler);
    }
}

function foodSelectHandler() {
    updateFoodState();
    updateUI();
}

function updateFoodState() {
    for (let i = 0; i < 3; i++) {
        let foodSelect = document.getElementById("selectFood_" + i);
        food[i] = foodSelect.value;
        if (food[i] && !triggerMap[food[i]]) {
            let gameItem = itemDetailMap[food[i]];
            triggerMap[food[i]] = structuredClone(gameItem.consumableDetail.defaultCombatTriggers);
        }
    }
}

function updateFoodUI() {
    for (let i = 0; i < 3; i++) {
        let selectElement = document.getElementById("selectFood_" + i);
        let triggerButton = document.getElementById("buttonFoodTrigger_" + i);

        selectElement.disabled = i >= player.combatDetails.combatStats.foodSlots;
        triggerButton.disabled = i >= player.combatDetails.combatStats.foodSlots || !food[i];
    }
}

// #endregion

// #region Drinks

function initDrinksSection() {
    for (let i = 0; i < 3; i++) {
        let element = document.getElementById("selectDrink_" + i);

        let gameDrinks = Object.values(itemDetailMap)
            .filter((item) => item.categoryHrid == "/item_categories/drink")
            .filter((item) => item.consumableDetail.usableInActionTypeMap["/action_types/combat"])
            .sort((a, b) => a.sortIndex - b.sortIndex);

        for (const drink of Object.values(gameDrinks)) {
            let opt = new Option(drink.name, drink.hrid);
            opt.setAttribute("data-i18n", "itemNames." + drink.hrid);
            element.add(opt);
        }

        element.addEventListener("change", drinkSelectHandler);
    }
}

function drinkSelectHandler() {
    updateDrinksState();
    updateDrinksUI();
}

function updateDrinksState() {
    for (let i = 0; i < 3; i++) {
        let drinkSelect = document.getElementById("selectDrink_" + i);
        drinks[i] = drinkSelect.value;
        if (drinks[i] && !triggerMap[drinks[i]]) {
            let gameItem = itemDetailMap[drinks[i]];
            triggerMap[drinks[i]] = structuredClone(gameItem.consumableDetail.defaultCombatTriggers);
        }
    }
}

function updateDrinksUI() {
    for (let i = 0; i < 3; i++) {
        let selectElement = document.getElementById("selectDrink_" + i);
        let triggerButton = document.getElementById("buttonDrinkTrigger_" + i);

        selectElement.disabled = i >= player.combatDetails.combatStats.drinkSlots;
        triggerButton.disabled = i >= player.combatDetails.combatStats.drinkSlots || !drinks[i];
    }
}

// #endregion

// #region Abilities

function initAbilitiesSection() {
    for (let i = 0; i < 5; i++) {
        let selectElement = document.getElementById("selectAbility_" + i);
        let inputElement = document.getElementById("inputAbilityLevel_" + i);

        inputElement.value = 1;

        let gameAbilities;
        if (i == 0) {
            gameAbilities = Object.values(abilityDetailMap).filter(x => x.isSpecialAbility).sort((a, b) => a.sortIndex - b.sortIndex);
        } else {
            gameAbilities = Object.values(abilityDetailMap).filter(x => !x.isSpecialAbility).sort((a, b) => a.sortIndex - b.sortIndex);
        }


        for (const ability of Object.values(gameAbilities)) {
            let opt = new Option(ability.name, ability.hrid);
            opt.setAttribute("data-i18n", "abilityNames." + ability.hrid);
            selectElement.add(opt);
        }

        selectElement.addEventListener("change", abilitySelectHandler);
    }

    document.getElementById('abilityOrderSwitch').addEventListener('change', function() {
            const gear = document.getElementById('gearLabel');
            const arrow = document.getElementById('arrowLabel');
            
            if (this.checked) {
                gear.classList.remove('text-primary', 'fw-bold');
                gear.classList.add('text-secondary');
                
                arrow.classList.remove('text-secondary');
                arrow.classList.add('text-primary', 'fw-bold');
            } else {
                gear.classList.remove('text-secondary');
                gear.classList.add('text-primary', 'fw-bold');
                
                arrow.classList.remove('text-primary', 'fw-bold');
                arrow.classList.add('text-secondary');
            }

            for (let i = 0; i < 5; i++) {
                let triggerButton = document.getElementById("buttonAbilityTrigger_" + i);
                triggerButton.parentElement.style.display = this.checked ? 'none' : 'block';
                let moveButton = document.getElementById("selectAbilityMoveUp_" + i);
                moveButton.parentElement.style.display = this.checked ? 'block' : 'none';
            }
        });

}

function abilitySelectHandler() {
    updateAbilityState();
    updateAbilityUI();
}

function updateAbilityState() {
    for (let i = 0; i < 5; i++) {
        let abilitySelect = document.getElementById("selectAbility_" + i);
        abilities[i] = abilitySelect.value;
        if (abilities[i] && !triggerMap[abilities[i]]) {
            let gameAbility = abilityDetailMap[abilities[i]];
            triggerMap[abilities[i]] = structuredClone(gameAbility.defaultCombatTriggers);
        }
    }
}

function updateAbilityUI() {
    for (let i = 0; i < 5; i++) {
        let selectElement = document.getElementById("selectAbility_" + i);
        let inputElement = document.getElementById("inputAbilityLevel_" + i);
        let triggerButton = document.getElementById("buttonAbilityTrigger_" + i);

        selectElement.disabled = player.intelligenceLevel < abilitySlotsLevelRequirementList[i + 1];
        inputElement.disabled = player.intelligenceLevel < abilitySlotsLevelRequirementList[i + 1];
        triggerButton.disabled = player.intelligenceLevel < abilitySlotsLevelRequirementList[i + 1] || !abilities[i];
        let moveUpButton = document.getElementById("selectAbilityMoveUp_" + i);
        moveUpButton.onclick = () => swapAbilityOrder(i, -1);
    }
}

function swapAbilityOrder(abilityIndex, step) {
    const swapIndex = abilityIndex + step;
    if (swapIndex < 0 || swapIndex > 4) {
        return;
    }

    let abilitySelect = document.getElementById("selectAbility_" + abilityIndex);
    let abilityLevelInput = document.getElementById("inputAbilityLevel_" + abilityIndex);

    const tempAbility = abilities[abilityIndex];
    abilities[abilityIndex] = abilities[swapIndex];
    abilities[swapIndex] = tempAbility;

    const tempLevel = abilityLevelInput.value;
    abilityLevelInput.value = document.getElementById("inputAbilityLevel_" + swapIndex).value;
    document.getElementById("inputAbilityLevel_" + swapIndex).value = tempLevel;

    abilitySelect.value = document.getElementById("selectAbility_" + (swapIndex)).value;
    document.getElementById("selectAbility_" + swapIndex).value = abilities[swapIndex];

    updateAbilityState();
    updateAbilityUI();
}

// #endregion

// #region Trigger

function initTriggerModal() {
    let modal = document.getElementById("triggerModal");
    modal.addEventListener("show.bs.modal", (event) => triggerModalShownHandler(event));

    let triggerSaveButton = document.getElementById("buttonTriggerModalSave");
    triggerSaveButton.addEventListener("click", (event) => triggerModalSaveHandler(event));

    let triggerAddButton = document.getElementById("buttonAddTrigger");
    triggerAddButton.addEventListener("click", (event) => triggerAddButtonHandler(event));

    let triggerDefaultButton = document.getElementById("buttonDefaultTrigger");
    triggerDefaultButton.addEventListener("click", (event) => triggerDefaultButtonHandler(event));

    for (let i = 0; i < 4; i++) {
        let triggerDependencySelect = document.getElementById("selectTriggerDependency_" + i);
        let triggerConditionSelect = document.getElementById("selectTriggerCondition_" + i);
        let triggerComparatorSelect = document.getElementById("selectTriggerComparator_" + i);
        let triggerValueInput = document.getElementById("inputTriggerValue_" + i);
        let triggerRemoveButton = document.getElementById("buttonRemoveTrigger_" + i);

        triggerDependencySelect.addEventListener("change", (event) => triggerDependencySelectHandler(event, i));
        triggerConditionSelect.addEventListener("change", (event) => triggerConditionSelectHandler(event, i));
        triggerComparatorSelect.addEventListener("change", (event) => triggerComparatorSelectHander(event, i));
        triggerValueInput.addEventListener("change", (event) => triggerValueInputHandler(event, i));
        triggerRemoveButton.addEventListener("click", (event) => triggerRemoveButtonHandler(event, i));
    }
}

function triggerModalShownHandler(event) {
    let triggerButton = event.relatedTarget;

    let triggerType = triggerButton.getAttribute("data-bs-triggertype");
    let triggerIndex = Number(triggerButton.getAttribute("data-bs-triggerindex"));

    let triggerTarget;
    switch (triggerType) {
        case "food":
            triggerTarget = food[triggerIndex];
            break;
        case "drink":
            triggerTarget = drinks[triggerIndex];
            break;
        case "ability":
            triggerTarget = abilities[triggerIndex];
            break;
    }

    let triggerTargetnput = document.getElementById("inputModalTriggerTarget");
    triggerTargetnput.value = triggerTarget;
    modalTriggers = structuredClone(triggerMap[triggerTarget]); // a copy: only Save writes it to the setup
    updateTriggerModal();
}

function triggerModalSaveHandler(event) {
    let triggerTargetnput = document.getElementById("inputModalTriggerTarget");
    let triggerTarget = triggerTargetnput.value;

    triggerMap[triggerTarget] = modalTriggers;
}

function triggerDependencySelectHandler(event, index) {
    modalTriggers[index].dependencyHrid = event.target.value;
    modalTriggers[index].conditionHrid = "";
    modalTriggers[index].comparatorHrid = "";
    modalTriggers[index].value = 0;

    updateTriggerModal();
}

function triggerConditionSelectHandler(event, index) {
    modalTriggers[index].conditionHrid = event.target.value;
    modalTriggers[index].comparatorHrid = "";
    modalTriggers[index].value = 0;

    updateTriggerModal();
}

function triggerComparatorSelectHander(event, index) {
    modalTriggers[index].comparatorHrid = event.target.value;

    updateTriggerModal();
}

function triggerValueInputHandler(event, index) {
    modalTriggers[index].value = Number(event.target.value);

    updateTriggerModal();
}

function triggerRemoveButtonHandler(event, index) {
    modalTriggers.splice(index, 1);

    updateTriggerModal();
}

function triggerAddButtonHandler(event) {
    if (modalTriggers.length == 4) {
        return;
    }

    modalTriggers.push({
        dependencyHrid: "",
        conditionHrid: "",
        comparatorHrid: "",
        value: 0,
    });

    updateTriggerModal();
}

function triggerDefaultButtonHandler(event) {
    let triggerTargetnput = document.getElementById("inputModalTriggerTarget");
    let triggerTarget = triggerTargetnput.value;

    if (triggerTarget.startsWith("/items/")) {
        modalTriggers = structuredClone(itemDetailMap[triggerTarget].consumableDetail.defaultCombatTriggers);
    } else {
        modalTriggers = structuredClone(abilityDetailMap[triggerTarget].defaultCombatTriggers);
    }

    updateTriggerModal();
}

function updateTriggerModal() {
    let triggerStartTextElement = document.getElementById("triggerStartText");
    if (modalTriggers.length == 0) {
        triggerStartTextElement.innerHTML = "Activate as soon as it's off cooldown";
    } else {
        triggerStartTextElement.innerHTML = "Activate when:";
    }

    let triggerAddButton = document.getElementById("buttonAddTrigger");
    triggerAddButton.disabled = modalTriggers.length == 4;

    let triggersValid = true;

    for (let i = 0; i < 4; i++) {
        let triggerElement = document.getElementById("modalTrigger_" + i);

        if (!modalTriggers[i]) {
            hideElement(triggerElement);
            continue;
        }

        showElement(triggerElement);

        let triggerDependencySelect = document.getElementById("selectTriggerDependency_" + i);
        let triggerConditionSelect = document.getElementById("selectTriggerCondition_" + i);
        let triggerComparatorSelect = document.getElementById("selectTriggerComparator_" + i);
        let triggerValueInput = document.getElementById("inputTriggerValue_" + i);

        showElement(triggerDependencySelect);
        fillTriggerDependencySelect(triggerDependencySelect);

        if (modalTriggers[i].dependencyHrid == "") {
            hideElement(triggerConditionSelect);
            hideElement(triggerComparatorSelect);
            hideElement(triggerValueInput);
            triggersValid = false;
            continue;
        }

        triggerDependencySelect.value = modalTriggers[i].dependencyHrid;
        showElement(triggerConditionSelect);
        fillTriggerConditionSelect(triggerConditionSelect, modalTriggers[i].dependencyHrid);

        if (modalTriggers[i].conditionHrid == "") {
            hideElement(triggerComparatorSelect);
            hideElement(triggerValueInput);
            triggersValid = false;
            continue;
        }

        triggerConditionSelect.value = modalTriggers[i].conditionHrid;
        showElement(triggerComparatorSelect);
        fillTriggerComparatorSelect(triggerComparatorSelect, modalTriggers[i].conditionHrid);

        if (modalTriggers[i].comparatorHrid == "") {
            hideElement(triggerValueInput);
            triggersValid = false;
            continue;
        }

        triggerComparatorSelect.value = modalTriggers[i].comparatorHrid;

        if (combatTriggerComparatorDetailMap[modalTriggers[i].comparatorHrid].allowValue) {
            showElement(triggerValueInput);
            triggerValueInput.value = modalTriggers[i].value;
        } else {
            hideElement(triggerValueInput);
        }
    }

    let triggerSaveButton = document.getElementById("buttonTriggerModalSave");
    triggerSaveButton.disabled = !triggersValid;

    updateContent();
}

function fillTriggerDependencySelect(element) {
    element.length = 0;
    element.add(new Option("", ""));

    for (const dependency of Object.values(combatTriggerDependencyDetailMap).sort(
        (a, b) => a.sortIndex - b.sortIndex
    )) {
        let opt = new Option(dependency.name, dependency.hrid);
        opt.setAttribute("data-i18n", "combatTriggerDependencyNames." + dependency.hrid);
        element.add(opt);
    }
}

function fillTriggerConditionSelect(element, dependencyHrid) {
    let dependency = combatTriggerDependencyDetailMap[dependencyHrid];

    let conditions;
    if (dependency.isSingleTarget) {
        conditions = Object.values(combatTriggerConditionDetailMap).filter((condition) => condition.isSingleTarget);
    } else {
        conditions = Object.values(combatTriggerConditionDetailMap).filter((condition) => condition.isMultiTarget);
    }

    element.length = 0;
    element.add(new Option("", ""));

    for (const condition of Object.values(conditions).sort((a, b) => a.sortIndex - b.sortIndex)) {
        let opt = new Option(condition.name, condition.hrid);
        opt.setAttribute("data-i18n", "combatTriggerConditionNames." + condition.hrid);
        element.add(opt);
    }
}

function fillTriggerComparatorSelect(element, conditionHrid) {
    let condition = combatTriggerConditionDetailMap[conditionHrid];

    let comparators = condition.allowedComparatorHrids.map((hrid) => combatTriggerComparatorDetailMap[hrid]);

    element.length = 0;
    element.add(new Option("", ""));

    for (const comparator of Object.values(comparators).sort((a, b) => a.sortIndex - b.sortIndex)) {
        let opt = new Option(comparator.name, comparator.hrid);
        opt.setAttribute("data-i18n", "combatTriggerComparatorNames." + comparator.hrid);
        element.add(opt);
    }
}

function hideElement(element) {
    element.classList.remove("d-flex");
    element.classList.add("d-none");
}

function showElement(element) {
    element.classList.remove("d-none");
    element.classList.add("d-flex");
}

// #endregion

// #region Zones

// "Planets only": one setting, two checkboxes (the page's zone picker and the What-if window's, there named "Hide single monsters"), kept in the browser under one key.
// On, a zone picker hides every option that is not a planet, except the selected one (picked with the toggle off, or set by a load
// or an import), which stays until another is picked. The What-if window's dungeons are always listed. Nothing here changes a selection.
const PLANETS_ONLY_KEY = "zonesPlanetsOnly";
const PLANETS_ONLY_TOGGLES = ["planetsOnlyToggle", "whatIfPlanetsOnlyToggle"];
const PLANETS_ONLY_SELECTS = ["selectZone", "selectWhatIfZone"];

function planetsOnlyStored() {
    try { return localStorage.getItem(PLANETS_ONLY_KEY) !== "0"; } catch (e) { return true; }
}

function applyPlanetsOnly(select) {
    const on = document.getElementById("planetsOnlyToggle").checked;
    for (const option of select.options) option.hidden = on && option.dataset.planet !== "1" && option.dataset.maxTier === undefined && option.value !== select.value;
    if (select.id === "selectWhatIfZone") whatIfNameZoneGroups(whatIfT, on, Math.max(...WHATIF_DUNGEONS.map((d) => actionDetailMap[d.hrid].maxPartySize)));
}

function initPlanetsOnly() {
    const on = planetsOnlyStored();
    for (const id of PLANETS_ONLY_TOGGLES) {
        const toggle = document.getElementById(id);
        toggle.checked = on;
        toggle.addEventListener("change", () => {
            for (const other of PLANETS_ONLY_TOGGLES) document.getElementById(other).checked = toggle.checked;
            try { localStorage.setItem(PLANETS_ONLY_KEY, toggle.checked ? "1" : "0"); } catch (e) { }
            for (const s of PLANETS_ONLY_SELECTS) applyPlanetsOnly(document.getElementById(s));
        });
    }
    // A load or an import sets the value without a change event, so the list is brought up to date again before it opens.
    for (const id of PLANETS_ONLY_SELECTS) {
        const select = document.getElementById(id);
        for (const type of ["change", "focus", "mousedown", "keydown"]) select.addEventListener(type, () => applyPlanetsOnly(select));
    }
    // A fresh page starts on the first zone the picker lists (a load or an import sets its own afterwards).
    const zoneSelect = document.getElementById("selectZone");
    if (on) zoneSelect.value = [...zoneSelect.options].find((o) => o.dataset.planet === "1")?.value ?? zoneSelect.value;
    applyPlanetsOnly(zoneSelect);
}

function initZones() {
    let zoneSelect = document.getElementById("selectZone");

    // TOOD dungeon wave spawns
    let gameZones = Object.values(actionDetailMap)
        .filter((action) => action.type == "/action_types/combat" && action.category != "/action_categories/combat/dungeons")
        .sort((a, b) => a.sortIndex - b.sortIndex);

    for (const zone of Object.values(gameZones)) {
        let opt = new Option(zone.name, zone.hrid);
        opt.setAttribute("data-i18n", "actionNames." + zone.hrid);
        if (isPlanetZone(zone)) opt.dataset.planet = "1";
        zoneSelect.add(opt);
    }
    initPlanetsOnly();


    let zoneCheckBox = document.getElementById("zoneCheckBox");
    let checkAllZonesToggle = document.getElementById('checkAllZones');

    let simAllZonesToggle = document.getElementById("simAllZoneToggle");
    simAllZonesToggle.addEventListener("change", (event) => {
        if (simAllZonesToggle.checked) {
            zoneCheckBox.classList.remove("d-none");
            zoneCheckBox.querySelectorAll(".zone-checkbox").forEach(checkbox => checkbox.checked = true);
            checkAllZonesToggle.checked = true;
        } else {
            zoneCheckBox.classList.add("d-none");
        }
    });

    let zoneHrids = Object.values(actionDetailMap)
        .filter((action) => isPlanetZone(action))
        .sort((a, b) => a.sortIndex - b.sortIndex)
        .flat();

    for (const zoneHrid of zoneHrids) {
        const newZone = document.createElement('div');
        newZone.classList.add('form-check');
        newZone.innerHTML = `
            <input class="form-check-input zone-checkbox" type="checkbox" id="${zoneHrid.hrid}">
            <label class="form-check-label" for="${zoneHrid.hrid}" data-i18n="actionNames.${zoneHrid.hrid}">
                ${zoneHrid.name}
            </label>
        `;
        zoneCheckBox.append(newZone);
    }

    let checkZoneToggles = document.querySelectorAll('.zone-checkbox');
    checkAllZonesToggle.addEventListener('change', () => {
        checkZoneToggles.forEach(cb => cb.checked = checkAllZonesToggle.checked);
    });

    checkZoneToggles.forEach(cb =>
        cb.addEventListener('change', () => {
            checkAllZonesToggle.checked = [...checkZoneToggles].every(x => x.checked);
        })
    );


    let soloCheckBox = document.getElementById("soloCheckBox");
    let checkAllSolosToggle = document.getElementById('checkAllSolos');

    let simAllSoloToggle = document.getElementById("simAllSoloToggle");
    simAllSoloToggle.addEventListener("change", (event) => {
        if (simAllSoloToggle.checked) {
            soloCheckBox.classList.remove("d-none");
            soloCheckBox.querySelectorAll(".solo-checkbox").forEach(checkbox => checkbox.checked = true);
            checkAllSolosToggle.checked = true;
        } else {
            soloCheckBox.classList.add("d-none");
        }
    });

    let soloHrids = Object.values(actionDetailMap)
        .filter((action) => action.type == "/action_types/combat" && action.category != "/action_categories/combat/dungeons" && action.combatZoneInfo.fightInfo.randomSpawnInfo.maxSpawnCount == 1)
        .sort((a, b) => a.sortIndex - b.sortIndex)
        .flat();

    for (const zoneHrid of soloHrids) {
        const newZone = document.createElement('div');
        newZone.classList.add('form-check');
        newZone.innerHTML = `
            <input class="form-check-input solo-checkbox" type="checkbox" id="${zoneHrid.hrid}">
            <label class="form-check-label" for="${zoneHrid.hrid}" data-i18n="actionNames.${zoneHrid.hrid}">
                ${zoneHrid.name}
            </label>
        `;
        soloCheckBox.append(newZone);
    }

    let checkSoloToggles = document.querySelectorAll('.solo-checkbox');
    checkAllSolosToggle.addEventListener('change', () => {
        checkSoloToggles.forEach(cb => cb.checked = checkAllSolosToggle.checked);
    });

    checkSoloToggles.forEach(cb =>
        cb.addEventListener('change', () => {
            checkAllSolosToggle.checked = [...checkSoloToggles].every(x => x.checked);
        })
    );
}

function initDungeons() {
    let dungeonSelect = document.getElementById("selectDungeon");

    let gameDungeons = Object.values(actionDetailMap)
        .filter((action) => action.type == "/action_types/combat" && action.category == "/action_categories/combat/dungeons")
        .sort((a, b) => a.sortIndex - b.sortIndex);

    for (const dungeon of Object.values(gameDungeons)) {
        let opt = new Option(dungeon.name, dungeon.hrid);
        opt.setAttribute("data-i18n", "actionNames." + dungeon.hrid);
        dungeonSelect.add(opt);
    }
}

let LabyrinthSupplyItems =
{
    TeaCrates: ["/items/basic_tea_crate", "/items/advanced_tea_crate", "/items/expert_tea_crate"],
    CoffeeCrates: ["/items/basic_coffee_crate", "/items/advanced_coffee_crate", "/items/expert_coffee_crate"],
    FoodCrates: ["/items/basic_food_crate", "/items/advanced_food_crate", "/items/expert_food_crate"]
};

let isLabyRinthSim = false;

function initLabyrinth() {
    let labyrinthSelect = document.getElementById("selectLabyrinth");

    let gameLabyrinths = Object.values(combatMonsterDetailMap)
        .filter((monster) => monster.isLabyrinthMonster === true)
        .sort((a, b) => a.sortIndex - b.sortIndex);

    for (const labyrinth of Object.values(gameLabyrinths)) {
        let opt = new Option(labyrinth.name, labyrinth.hrid);
        opt.setAttribute("data-i18n", "monsterNames." + labyrinth.hrid);
        labyrinthSelect.add(opt);
    }

    Object.keys(LabyrinthSupplyItems).forEach((categoryKey, index) => {
        const items = LabyrinthSupplyItems[categoryKey];

        const categorySelect = document.getElementById('select'+categoryKey);
        if (!categorySelect) return;

        // Create radio buttons
        items.forEach((item, itemIndex) => {
            let opt = new Option(item, item);
            opt.setAttribute("data-i18n", "itemNames." + item);
            categorySelect.add(opt);
        });
    });


    const updateLabyrinthToggle = () => {
        let isLabyrinth = simLabyrinthToggle.checked || simAllLabyrinthsToggle.checked;
        if (isLabyRinthSim === isLabyrinth) return;

        const labyrinthSupplyItemsBox = document.getElementById('labyrinthSupplyItemsBox');
        if (!isLabyRinthSim) {
            labyrinthSupplyItemsBox.classList.remove("d-none");
        } else {
            labyrinthSupplyItemsBox.classList.add("d-none");
        }
        isLabyRinthSim = isLabyrinth;
    }
    const simLabyrinthToggle = document.getElementById('simLabyrinthToggle');
    simLabyrinthToggle.onchange = updateLabyrinthToggle;
    const simAllLabyrinthsToggle = document.getElementById('simAllLabyrinthsToggle');
    simAllLabyrinthsToggle.onchange = updateLabyrinthToggle;

}

// #endregion

// #region Simulation Result

function createDamageDoneAccordion(enemyIndex) {
    const accordionDiv = createElement('div', 'row d-none', '', `simulationResultDamageDoneAccordionEnemy${enemyIndex}`);

    const colDiv = createElement('div', 'col');
    const accordionMainDiv = createElement('div', 'accordion');
    const accordionItemDiv = createElement('div', 'accordion-item');

    const headerH2 = createElement('h2', 'accordion-header');
    const button = createElement('button', 'accordion-button collapsed',
        `<b>Damage Done (Enemy ${enemyIndex})</b>`,
        `buttonSimulationResultDamageDoneAccordionEnemy${enemyIndex}`
    );
    button.setAttribute('type', 'button');
    button.setAttribute('data-bs-toggle', 'collapse');
    button.setAttribute('data-bs-target', `#collapseDamageDone${enemyIndex}`);
    button.style.padding = '0.5em';

    const collapseDiv = createElement('div', 'accordion-collapse collapse', '', `collapseDamageDone${enemyIndex}`);
    const accordionBodyDiv = createElement('div', 'accordion-body');

    const headerRow = createElement('div', 'row');
    headerRow.innerHTML = `
        <div class="col-md-5"><b data-i18n="common:simulationResults.source">Source</b></div>
        <div class="col-md-3 text-end"><b data-i18n="common:simulationResults.hitChance">Hitchance</b></div>
        <div class="col-md-2 text-end"><b>DPS</b></div>
        <div class="col-md-2 text-end"><b>%</b></div>
    `;

    const resultDiv = createElement('div', '', '', `simulationResultDamageDoneEnemy${enemyIndex}`);

    accordionBodyDiv.appendChild(headerRow);
    accordionBodyDiv.appendChild(resultDiv);
    collapseDiv.appendChild(accordionBodyDiv);
    headerH2.appendChild(button);
    accordionItemDiv.appendChild(headerH2);
    accordionItemDiv.appendChild(collapseDiv);
    accordionMainDiv.appendChild(accordionItemDiv);
    colDiv.appendChild(accordionMainDiv);
    accordionDiv.appendChild(colDiv);

    return accordionDiv;
}
function createDamageTakenAccordion(enemyIndex) {
    const accordionDiv = createElement('div', 'row d-none', '', `simulationResultDamageTakenAccordionEnemy${enemyIndex}`);

    const colDiv = createElement('div', 'col');
    const accordionMainDiv = createElement('div', 'accordion');
    const accordionItemDiv = createElement('div', 'accordion-item');

    const headerH2 = createElement('h2', 'accordion-header');
    const button = createElement('button', 'accordion-button collapsed',
        `<b>Damage Taken (Enemy ${enemyIndex})</b>`,
        `buttonSimulationResultDamageTakenAccordionEnemy${enemyIndex}`
    );
    button.setAttribute('type', 'button');
    button.setAttribute('data-bs-toggle', 'collapse');
    button.setAttribute('data-bs-target', `#collapseDamageTaken${enemyIndex}`);
    button.style.padding = '0.5em';

    const collapseDiv = createElement('div', 'accordion-collapse collapse', '', `collapseDamageTaken${enemyIndex}`);
    const accordionBodyDiv = createElement('div', 'accordion-body');

    const headerRow = createElement('div', 'row');
    headerRow.innerHTML = `
        <div class="col-md-5"><b data-i18n="common:simulationResults.source">Source</b></div>
        <div class="col-md-3 text-end"><b data-i18n="common:simulationResults.hitChance">Hitchance</b></div>
        <div class="col-md-2 text-end"><b>DPS</b></div>
        <div class="col-md-2 text-end"><b>%</b></div>
    `;

    const resultDiv = createElement('div', '', '', `simulationResultDamageTakenEnemy${enemyIndex}`);

    accordionBodyDiv.appendChild(headerRow);
    accordionBodyDiv.appendChild(resultDiv);
    collapseDiv.appendChild(accordionBodyDiv);
    headerH2.appendChild(button);
    accordionItemDiv.appendChild(headerH2);
    accordionItemDiv.appendChild(collapseDiv);
    accordionMainDiv.appendChild(accordionItemDiv);
    colDiv.appendChild(accordionMainDiv);
    accordionDiv.appendChild(colDiv);

    return accordionDiv;
}


function initDamageDoneTaken() {
    for (let i = 64; i > 0; i--) {
        document.getElementById("simulationResultTotalDamageDone").insertAdjacentElement('afterend', createDamageDoneAccordion(i));
        document.getElementById("simulationResultTotalDamageTaken").insertAdjacentElement('afterend', createDamageTakenAccordion(i));
    }
}

function showSimulationResult(simResult) {
    currentSimResults = simResult;
    let expensesModalTable = document.querySelector("#expensesTable > tbody");
    expensesModalTable.innerHTML = '<th data-i18n=\"marketplacePanel.item\">Item</th><th data-i18n=\"marketplacePanel.price\">Price</th><th data-i18n=\"common:amount\">Amount</th><th data-i18n=\"common:total\">Total</th>';
    let revenueModalTable = document.querySelector("#revenueTable > tbody");
    revenueModalTable.innerHTML = '<th data-i18n=\"marketplacePanel.item\">Item</th><th data-i18n=\"marketplacePanel.price\">Price</th><th data-i18n=\"common:amount\">Amount</th><th data-i18n=\"common:total\">Total</th>';
    let noRngRevenueModalTable = document.querySelector("#noRngRevenueTable > tbody");
    noRngRevenueModalTable.innerHTML = '<th data-i18n=\"marketplacePanel.item\">Item</th><th data-i18n=\"marketplacePanel.price\">Price</th><th data-i18n=\"common:amount\">Amount</th><th data-i18n=\"common:total\">Total</th>';
    // The open tab's player when the run had them, else the first one it had. The title names them, as the open tab may be another.
    const playerToDisplay = [currentPlayerTabId, 1, 2, 3, 4, 5].map((n) => "player" + n).find((p) => simResult.dropRateMultiplier[p]);
    if (!playerToDisplay) {
        return;
    }
    document.getElementById("simulationResultPlayer").textContent = ": " + document.getElementById(playerToDisplay + "-tab").textContent.trim();

    showKills(simResult, playerToDisplay);
    showDeaths(simResult, playerToDisplay);
    showExperienceGained(simResult, playerToDisplay);
    showConsumablesUsed(simResult, playerToDisplay);
    showHpSpent(simResult, playerToDisplay);
    showManaUsed(simResult, playerToDisplay);
    showHitpointsGained(simResult, playerToDisplay);
    showManapointsGained(simResult, playerToDisplay);
    showDamageDone(simResult, playerToDisplay);
    showDamageTaken(simResult, playerToDisplay);
    renderWipeEvents(simResult);
    window.profit = window.revenue - window.expenses;
    setMoneyText(document.getElementById('profitSpan'), window.profit);
    setMoneyText(document.getElementById('profitPreview'), window.profit);
    window.noRngProfit = window.noRngRevenue - window.expenses;
    setMoneyText(document.getElementById('noRngProfitSpan'), window.noRngProfit);
    setMoneyText(document.getElementById('noRngProfitPreview'), window.noRngProfit);
    renderUnpricedDrops();
    alignNumbers();

    // 显示战斗图表
    if (document.getElementById('hpMpVisualizationToggle').checked) {
        renderCombatCharts(simResult);
    }
}

// The multi-zone results on the page, with the players they are shown for, so a changed price setting can redraw them; null before the first ones.
let shownAllSims = null;

function showAllSimulationResults(simResults, players = [...selectedPlayers]) {
    shownAllSims = { simResults, players };
    let displaySimResults = manipulateSimResultsDataForDisplay(simResults, players);
    updateAllSimsModal(displaySimResults);

    let isLabyrinth = simResults?.[0].isLabyrinth ?? false;
    // The chart is drawn from these rows, never from the table cells.
    getXpChartView().setRows(displaySimResults, isLabyrinth);
    if (isLabyrinth) {
        const table = document.getElementById('allZonesData');
        const rows = table.getElementsByTagName('tr');
        const col = 3;

        for (let row = 1; row < rows.length; row++) {
            const cell = rows[row].cells[col];
            const value = cellValue(cell);
            if (value >= 30) {
                cell.style.backgroundColor = 'green';
                cell.style.color = 'white';
            }
        }        
    } else {
        const table = document.getElementById('allZonesData');
        const rows = table.getElementsByTagName('tr');
        const numCols = rows[0].cells.length;

        // 遍历每一列
        for (let col = 5; col < numCols; col++) {
            let max = -Infinity;
            let maxCell = null;

            // 找到最大值及其单元格
            for (let row = 1; row < rows.length; row++) {
                const cell = rows[row].cells[col];
                const value = cellValue(cell);
                if (value > max) {
                    max = value;
                    maxCell = cell;
                }
            }

            if (maxCell && max != 0) {
                maxCell.style.backgroundColor = 'green';
                maxCell.style.color = 'white';
            }
        }
    }
}

// #region 战斗图表功能

let combatCharts = {
    hpChart: null,
    mpChart: null
};

let lastUpdateTime = 0;
const UPDATE_INTERVAL = 1000; // 每秒更新一次图表

// 实时更新图表
function updateChartsRealtime(timeSeriesData) {
    // 节流：避免过于频繁的更新
    const now = Date.now();
    if (now - lastUpdateTime < UPDATE_INTERVAL) {
        return;
    }
    lastUpdateTime = now;
    
    if (!timeSeriesData || !timeSeriesData.timestamps || timeSeriesData.timestamps.length === 0) {
        return;
    }
    
    // 显示图表容器
    const container = document.getElementById('combatChartsContainer');
    if (container) {
        container.classList.remove('d-none');
    }
    
    // 如果图表不存在，先创建
    if (!combatCharts.hpChart || !combatCharts.mpChart) {
        initializeRealtimeCharts();
        // 等待下一次更新周期再更新数据
        return;
    }
    
    const timeLabels = timeSeriesData.timestamps.map(t => (t / ONE_SECOND).toFixed(1));
    const playerIds = Object.keys(timeSeriesData.players);
    
    // 生成颜色方案
    const colors = [
        { border: 'rgb(75, 192, 192)', bg: 'rgba(75, 192, 192, 0.2)' },
        { border: 'rgb(255, 99, 132)', bg: 'rgba(255, 99, 132, 0.2)' },
        { border: 'rgb(54, 162, 235)', bg: 'rgba(54, 162, 235, 0.2)' },
        { border: 'rgb(255, 206, 86)', bg: 'rgba(255, 206, 86, 0.2)' },
        { border: 'rgb(153, 102, 255)', bg: 'rgba(153, 102, 255, 0.2)' }
    ];
    
    // 重建datasets以确保完整更新
    const hpDatasets = playerIds.map((playerId, index) => {
        const playerData = timeSeriesData.players[playerId];
        return {
            label: playerId + ' HP',
            data: playerData.hp,
            borderColor: colors[index % colors.length].border,
            backgroundColor: colors[index % colors.length].bg,
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.1
        };
    });
    
    const mpDatasets = playerIds.map((playerId, index) => {
        const playerData = timeSeriesData.players[playerId];
        return {
            label: playerId + ' MP',
            data: playerData.mp,
            borderColor: colors[index % colors.length].border,
            backgroundColor: colors[index % colors.length].bg,
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.1
        };
    });
    
    // 更新HP图表
    combatCharts.hpChart.data.labels = timeLabels;
    combatCharts.hpChart.data.datasets = hpDatasets;
    combatCharts.hpChart.options.plugins.legend.display = true;
    combatCharts.hpChart.options.plugins.title.text = i18next.t('common:Experiment.hpOverTime');
    combatCharts.hpChart.update('none');
    
    // 更新MP图表
    combatCharts.mpChart.data.labels = timeLabels;
    combatCharts.mpChart.data.datasets = mpDatasets;
    combatCharts.mpChart.options.plugins.legend.display = true;
    combatCharts.mpChart.options.plugins.title.text = i18next.t('common:Experiment.mpOverTime');
    combatCharts.mpChart.update('none');
}

function renderCombatCharts(simResult) {
    // 显示图表容器
    const container = document.getElementById('combatChartsContainer');
    if (container) {
        container.classList.remove('d-none');
    }
    
    if (!simResult.timeSeriesData || !simResult.timeSeriesData.timestamps || simResult.timeSeriesData.timestamps.length === 0) {
        // 显示空状态
        showEmptyCharts();
        return;
    }
    
    const timeLabels = simResult.timeSeriesData.timestamps.map(t => (t / ONE_SECOND).toFixed(1));
    
    // 获取所有玩家
    const playerIds = Object.keys(simResult.timeSeriesData.players);
    
    // 生成颜色方案
    const colors = [
        { border: 'rgb(75, 192, 192)', bg: 'rgba(75, 192, 192, 0.2)' },
        { border: 'rgb(255, 99, 132)', bg: 'rgba(255, 99, 132, 0.2)' },
        { border: 'rgb(54, 162, 235)', bg: 'rgba(54, 162, 235, 0.2)' },
        { border: 'rgb(255, 206, 86)', bg: 'rgba(255, 206, 86, 0.2)' },
        { border: 'rgb(153, 102, 255)', bg: 'rgba(153, 102, 255, 0.2)' }
    ];
    
    // HP图表
    destroyChart('hpChart');
    const hpDatasets = playerIds.map((playerId, index) => {
        const playerData = simResult.timeSeriesData.players[playerId];
        return {
            label: playerId + ' HP',
            data: playerData.hp,
            borderColor: colors[index % colors.length].border,
            backgroundColor: colors[index % colors.length].bg,
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.1
        };
    });
    
    combatCharts.hpChart = new Chart(document.getElementById('hpChart'), {
        type: 'line',
        data: {
            labels: timeLabels,
            datasets: hpDatasets
        },
        options: getChartOptions(i18next.t('common:Experiment.hpOverTime'), i18next.t('common:Experiment.timeInSeconds'), 'HP')
    });
    
    // MP图表
    destroyChart('mpChart');
    const mpDatasets = playerIds.map((playerId, index) => {
        const playerData = simResult.timeSeriesData.players[playerId];
        return {
            label: playerId + ' MP',
            data: playerData.mp,
            borderColor: colors[index % colors.length].border,
            backgroundColor: colors[index % colors.length].bg,
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.1
        };
    });
    
    combatCharts.mpChart = new Chart(document.getElementById('mpChart'), {
        type: 'line',
        data: {
            labels: timeLabels,
            datasets: mpDatasets
        },
        options: getChartOptions(i18next.t('common:Experiment.mpOverTime'), i18next.t('common:Experiment.timeInSeconds'), 'MP')
    });
}

function destroyChart(chartName) {
    if (combatCharts[chartName]) {
        combatCharts[chartName].destroy();
        combatCharts[chartName] = null;
    }
}

function getChartOptions(title, xLabel, yLabel) {
    return {
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
            legend: {
                display: true,
                position: 'top',
                labels: {
                    color: '#eee',
                    font: {
                        size: 11
                    }
                }
            },
            title: {
                display: true,
                text: title,
                color: '#eee',
                font: {
                    size: 14
                }
            }
        },
        scales: {
            x: {
                display: true,
                title: {
                    display: true,
                    text: xLabel,
                    color: '#eee'
                },
                ticks: {
                    color: '#ccc',
                    maxTicksLimit: 10
                },
                grid: {
                    color: 'rgba(255, 255, 255, 0.1)'
                }
            },
            y: {
                display: true,
                title: {
                    display: true,
                    text: yLabel,
                    color: '#eee'
                },
                ticks: {
                    color: '#ccc'
                },
                grid: {
                    color: 'rgba(255, 255, 255, 0.1)'
                }
            }
        },
        interaction: {
            intersect: false,
            mode: 'index'
        }
    };
}

// 初始化实时图表（用于模拟过程中更新）
function initializeRealtimeCharts() {
    // 销毁现有图表
    destroyChart('hpChart');
    destroyChart('mpChart');
    
    const hpCanvas = document.getElementById('hpChart');
    const mpCanvas = document.getElementById('mpChart');
    
    if (!hpCanvas || !mpCanvas) {
        console.warn('图表canvas元素未找到');
        return;
    }
    
    // 显示等待状态
    const emptyOptions = {
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
            legend: { display: false },
            title: {
                display: true,
                text: i18next.t('common:Experiment.waitingForData'),
                color: '#888',
                font: { size: 14 }
            }
        },
        scales: {
            x: {
                display: true,
                ticks: { color: '#555' },
                grid: { color: 'rgba(255, 255, 255, 0.05)' }
            },
            y: {
                display: true,
                ticks: { color: '#555' },
                grid: { color: 'rgba(255, 255, 255, 0.05)' }
            }
        }
    };
    
    try {
        combatCharts.hpChart = new Chart(hpCanvas, {
            type: 'line',
            data: { labels: [], datasets: [] },
            options: emptyOptions
        });
        
        combatCharts.mpChart = new Chart(mpCanvas, {
            type: 'line',
            data: { labels: [], datasets: [] },
            options: emptyOptions
        });
    } catch (e) {
        console.error('创建图表时出错:', e);
    }
}

// 显示空图表状态
function showEmptyCharts() {
    initializeRealtimeCharts();
}

// 初始化HP/MP可视化开关事件
function initHpMpVisualization() {
    const toggle = document.getElementById('hpMpVisualizationToggle');
    const container = document.getElementById('combatChartsContainer');

    const enableHpMpVisualization = localStorage.getItem('enableHpMpVisualization');
    if (enableHpMpVisualization === 'true') {
        toggle.checked = true;
        container.classList.remove('d-none');
        showEmptyCharts();
    }
    
    if (toggle && container) {
        toggle.addEventListener('change', function() {
            if (this.checked) {
                container.classList.remove('d-none');
                showEmptyCharts();
            } else {
                container.classList.add('d-none');
                destroyChart('hpChart');
                destroyChart('mpChart');
            }
            localStorage.setItem('enableHpMpVisualization', this.checked);
        });
    }
}

// #endregion

function manipulateSimResultsDataForDisplay(simResults, players) {
    let displaySimResults = [];
    for (let i = 0; i < simResults.length; i++) {
        for (let j = 0; j < players.length; j++) {
            let playerToDisplay = "player" + players[j].toString();
            let simResult = simResults[i];
            let hoursSimulated = simResult.simulatedTime / ONE_HOUR;
            let zoneName = simResult.zoneName;
            let difficultyTier = simResult.difficultyTier;
            if (simResult.isLabyrinth) {
                zoneName = simResult.labyrinthName;
                difficultyTier = simResult.roomLevel;
            }

            let encountersPerHour = simResult.encounters / hoursSimulated;
            let playerDeaths = simResult.deaths[playerToDisplay] ?? 0;
            let deathsPerHour = playerDeaths / hoursSimulated;

            let totalExperience = 0;
            if (simResult.experienceGained[playerToDisplay]) {
                totalExperience = Object.values(simResult.experienceGained[playerToDisplay]).reduce((prev, cur) => prev + cur, 0);
            }
            let totalExperiencePerHour = totalExperience / hoursSimulated;

            let experiencePerHour = {};
            const skills = ["Stamina", "Intelligence", "Attack", "Melee", "Defense", "Ranged", "Magic"];
            skills.forEach((skill) => {
                const skillLower = skill.toLowerCase();
                let experience = simResult.experienceGained[playerToDisplay]?.[skillLower] ?? 0;
                let experiencePerHourValue = 0;
                if (experience != 0) {
                    experiencePerHourValue = experience / hoursSimulated;
                }
                experiencePerHour[skill] = experiencePerHourValue;
            });
            getDropProfit(simResult, playerToDisplay);
            let noRngRevenue = simResult["noRngRevenue"];
            let noRngProfit = simResult["noRngProfit"];
            let expenses = simResult["expenses"];

            let displaySimRow = {
                "ZoneName": zoneName, "DifficultyTier": difficultyTier, "Player": playerToDisplay, "Encounters": encountersPerHour, "Deaths": deathsPerHour,
                "TotalExperience": totalExperiencePerHour, "Stamina": experiencePerHour["Stamina"],
                "Intelligence": experiencePerHour["Intelligence"], "Attack": experiencePerHour["Attack"],
                "Magic": experiencePerHour["Magic"], "Ranged": experiencePerHour["Ranged"],
                "Melee": experiencePerHour["Melee"], "Defense": experiencePerHour["Defense"],
                "noRngRevenue": noRngRevenue,
                "expenses": expenses,
                "noRngProfit": noRngProfit,
                // Chart only: the table loop skips it (see CHART_ONLY_KEYS). Profit scaled to one day, so the chart does not depend on the Duration input.
                "ProfitPerDay": profitPerDay(noRngProfit, hoursSimulated)
            };
            displaySimResults.push(displaySimRow);
        }
    }
    return displaySimResults;
}

// The player's drops of the run: totalDropMap rolled kill by kill, noRngTotalDropMap the expected amounts. Each kill is
// priced with the multipliers the player had at it (src/combatsimulator/lootPricing.js). A result's drops are rolled once and kept with it, so a
// redraw (another price setting, another player's tab and back) shows the same drops.
const dropMapsOf = new WeakMap(); // simResult -> { <player>: its two maps }
function calcDropMaps(simResult, playerToDisplay) {
    if (!dropMapsOf.has(simResult)) dropMapsOf.set(simResult, {});
    return dropMapsOf.get(simResult)[playerToDisplay] ??= { totalDropMap: rolledDrops(simResult, playerToDisplay), noRngTotalDropMap: expectedDrops(simResult, playerToDisplay) };
}

// The price of an item for the results. With no price list loaded nothing has a price: the money figures show a dash (setMoneyText), never a sum.
function marketPrice(itemHrid, setting) {
    return window.prices ? unitPrice(window.prices, itemHrid, setting) : 0;
}

function setMoneyText(element, value) {
    if (window.prices) return setNumberText(element, value);
    element.textContent = NO_FIGURE;
    element.title = '';
    delete element.dataset.num;
}

function getDropProfit(simResult, playerToDisplay) {
    let { totalDropMap, noRngTotalDropMap } = calcDropMaps(simResult, playerToDisplay);

    let noRngTotal = 0;
    const dropSetting = document.getElementById('selectPrices_drops').value;
    const priced = priceDrops(noRngTotalDropMap, window.prices, loadTypedDropPrices(), (h) => marketPrice(h, dropSetting));
    noRngTotal = priced.marketRevenue + priced.typedRevenue;

    let consumablesUsed = simResult.consumablesUsed?.[playerToDisplay];

    if (consumablesUsed) {
        consumablesUsed = Object.entries(consumablesUsed).sort((a, b) => b[1] - a[1]);
    } else {
        consumablesUsed = [];
    }

    let expenses = 0;
    for (const [consumable, amount] of consumablesUsed) {
        let price = marketPrice(consumable, document.getElementById('selectPrices_consumables').value);
        expenses += price * amount;
    }

    if (!window.prices) noRngTotal = expenses = NaN; // shown as a dash
    simResult["noRngRevenue"] = noRngTotal;
    simResult["expenses"] = expenses;
    simResult["noRngProfit"] = noRngTotal - expenses;
}

// Keys of a display row that are for the chart only and never a table column.
const CHART_ONLY_KEYS = new Set(['ProfitPerDay']);

const NO_FIGURE = '—';

let xpChartView = null;
function getXpChartView() {
    if (!xpChartView) {
        xpChartView = createXpChartView({ t: (key) => i18next.t(key), format: (v) => formatNumber(v), Chart });
        i18next.on('languageChanged', () => xpChartView.refreshLabels());
    }
    return xpChartView;
}

function updateAllSimsModal(data) {
    const tableBody = document.getElementById('allZonesData').getElementsByTagName('tbody')[0];
    tableBody.innerHTML = '';
    data.forEach(item => {
        const row = document.createElement('tr');
        // The chart finds the rows of a map by these, never by cell text.
        row.dataset.mapKey = mapKey(item.ZoneName, item.DifficultyTier);
        row.dataset.player = item.Player;

        Object.keys(item).forEach(key => {
            if (CHART_ONLY_KEYS.has(key)) return;
            const cell = document.createElement('td');
            if (typeof item[key] === 'number' && key !== 'DifficultyTier') {
                if (Number.isNaN(item[key])) cell.textContent = NO_FIGURE;
                else setNumberText(cell, item[key]);
                cell.dataset.sortValue = item[key];
            } else {
                cell.textContent = item[key];
                // The tier shows as plain text but carries its exact value like every numeric cell.
                if (typeof item[key] === 'number') cell.dataset.sortValue = item[key];
            }
            if (key === 'ZoneName') {
                if (String(item[key]).startsWith("/action")) {
                    cell.setAttribute("data-i18n", "actionNames." + item[key]);
                } else if (String(item[key]).startsWith("/monsters")) {
                    cell.setAttribute("data-i18n", "monsterNames." + item[key]);
                }

            }
            row.appendChild(cell);
        });

        tableBody.appendChild(row);
    });
    alignNumbers();
}

let currentSortColumn = null;
let currentSortDirection = 'desc';

function sortTable(tableId, columnIndex, direction) {
    const table = document.getElementById(tableId);
    const tbody = table.querySelector('tbody');
    const rows = Array.from(tbody.querySelectorAll('tr'));

    const sortedRows = rows.sort((rowA, rowB) => {
        // The exact value the cell was built with (cellValue throws when a cell has none), never its display text.
        const valueA = cellValue(rowA.children[columnIndex]);
        const valueB = cellValue(rowB.children[columnIndex]);

        return direction === 'asc' ? valueA - valueB : valueB - valueA;
    });

    sortedRows.forEach(row => tbody.appendChild(row));
    updateSortIndicators(tableId, columnIndex, direction);
}

function updateSortIndicators(tableId, columnIndex, direction) {
    const headers = document.querySelectorAll(`#${tableId} th`);
    headers.forEach((header, index) => {
        header.classList.remove('sort-asc', 'sort-desc');
        if (index === columnIndex) {
            header.classList.add(direction === 'asc' ? 'sort-asc' : 'sort-desc');
        }
    });
}

document.querySelectorAll('#allZonesData th').forEach((header, index) => {
    if (index === 0) return;
    if (index === 1) return;
    if (index === 2) return;

    header.addEventListener('click', () => {
        if (currentSortColumn === index) {
            currentSortDirection = currentSortDirection === 'asc' ? 'desc' : 'asc';
        } else {
            currentSortColumn = index;
            currentSortDirection = 'desc';
        }
        getXpChartView().clearHighlight();
        sortTable('allZonesData', currentSortColumn, currentSortDirection);
    });
});

document.getElementById('buttonExportResults').addEventListener('click', function () {
    var table = document.getElementById('allZonesData');
    var csv = [];
    var rows = table.querySelectorAll('tr');

    for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var cols = row.querySelectorAll('th, td');
        var csvRow = [];

        cols.forEach(function (col) {
            // Numbers export as their exact value, not the display text ("12.3k"); header and text cells export their text.
            const text = col.dataset.num ?? (col.dataset.sortValue === 'NaN' ? '' : col.dataset.sortValue) ?? col.innerText;
            csvRow.push('"' + text.replace(/"/g, '""') + '"');
        });

        csv.push(csvRow.join(','));
    }

    var csvFile = new Blob([csv.join('\n')], { type: 'text/csv' });
    var downloadLink = document.createElement('a');
    downloadLink.download = 'simData.csv';
    downloadLink.href = URL.createObjectURL(csvFile);
    downloadLink.style.display = 'none';
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
});

function showKills(simResult, playerToDisplay) {
    let resultDiv = document.getElementById("simulationResultKills");
    let dropsResultDiv = document.getElementById("simulationResultDrops");
    let noRngDropsResultDiv = document.getElementById("noRngDrops");
    let newChildren = [];
    let newDropChildren = [];
    let newNoRngDropChildren = [];

    let hoursSimulated = simResult.simulatedTime / ONE_HOUR;
    if (simResult.isDungeon && simResult.lastDungeonFinishTime > 0) {
        hoursSimulated = simResult.lastDungeonFinishTime / ONE_HOUR;
    } else if (simResult.lastEncounterFinishTime > 0) {
        hoursSimulated = simResult.lastEncounterFinishTime / ONE_HOUR;
    }

    let encountersPerHour = 0;
    let encountersRow = null;
    if (simResult.isDungeon) {
        let wavesCompletedRow = createRow(["col-md-6", "col-md-6 text-end"], ["Max Wave Reached", simResult.maxWaveReached]);
        wavesCompletedRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.maxWaveReached");
        newChildren.push(wavesCompletedRow);
        let completedDungeonsRow = createRow(["col-md-6", "col-md-6 text-end"], ["Completed Dungeons", simResult.dungeonsCompleted]);
        completedDungeonsRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.dungeonsCompleted");
        newChildren.push(completedDungeonsRow);
        if (simResult.dungeonsFailed > 0) {
            let failedDungeonsRow = createRow(["col-md-6", "col-md-6 text-end"], ["Failed Dungeons", simResult.dungeonsFailed]);
            failedDungeonsRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.dungeonsFailed");
            newChildren.push(failedDungeonsRow);
        }
        encountersPerHour = numberHtml(simResult.dungeonsCompleted / hoursSimulated);
        let averageTime = numberHtml(hoursSimulated * 60 / simResult.dungeonsCompleted);
        encountersRow = createRow(["col-md-6", "col-md-6 text-end"], ["Average Time", averageTime]);
        encountersRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.averageTime");
        if (simResult.minDungenonTime > 0) {
            let minimumTime = numberHtml(simResult.minDungenonTime / ONE_SECOND / 60);
            let minimumTimeRow = createRow(["col-md-6", "col-md-6 text-end"], ["Minimum Time", minimumTime]);
            minimumTimeRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.minimumTime");
            newChildren.push(minimumTimeRow);
        }
        if (simResult.maxDungenonTime > 0) {
            let maximumTime = numberHtml(simResult.maxDungenonTime / ONE_SECOND / 60);
            let maximumTimeRow = createRow(["col-md-6", "col-md-6 text-end"], ["Maximum Time", maximumTime]);
            maximumTimeRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.maximumTime");
            newChildren.push(maximumTimeRow);
        }
    } else {
        encountersPerHour = numberHtml(simResult.encounters / hoursSimulated);
        encountersRow = createRow(["col-md-6", "col-md-6 text-end"], ["Encounters", encountersPerHour]);
        encountersRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.encounters");
    }

    if (simResult.labyAttemptCount > 0) {
        let labyAttemptCountRow = createRow(["col-md-6", "col-md-6 text-end"], ["Labyrinth Attempt Count", numberHtml(simResult.labyAttemptCount / hoursSimulated)]);
        labyAttemptCountRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.labyAttemptCount");
        newChildren.push(labyAttemptCountRow);

        let labySuccessRateRow = createRow(["col-md-6", "col-md-6 text-end"], ["Labyrinth Success Rate", percentHtml(simResult.encounters / simResult.labyAttemptCount * 100)]);
        labySuccessRateRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.labySuccessRate");
        newChildren.push(labySuccessRateRow);
    }

    if (simResult.maxEnrageStack > 0) {
        let enrageRow = createRow(["col-md-6", "col-md-6 text-end"], ["Max Enrage Stack", simResult.maxEnrageStack]);
        enrageRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.maxEnrageStack");
        newChildren.push(enrageRow);
    }

    if (simResult.debuffOnLevelGap[playerToDisplay] != 0) {
        let debuffOnLevelGapRow = createRow(["col-md-6", "col-md-6 text-end"], ["Debuff on Level Gap", percentHtml(simResult.debuffOnLevelGap[playerToDisplay] * 100)]);
        debuffOnLevelGapRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.debuffOnLevelGap");
        newChildren.push(debuffOnLevelGapRow);
    }

    newChildren.push(encountersRow);

    Object.keys(simResult.deaths)
        .filter(enemy => enemy !== "player1" && enemy !== "player2" && enemy !== "player3" && enemy !== "player4" && enemy !== "player5")
        .sort()
        .forEach(monster => {
            let killsPerHour = numberHtml(simResult.deaths[monster] / hoursSimulated);
            let monsterRow = createRow(
                ["col-md-6", "col-md-6 text-end"],
                [combatMonsterDetailMap[monster].name, killsPerHour]
            );
            monsterRow.firstElementChild.setAttribute("data-i18n", "monsterNames." + monster);
            newChildren.push(monsterRow);
        });

    let { totalDropMap, noRngTotalDropMap } = !simResult.isDungeon ? calcDropMaps(simResult, playerToDisplay) : {totalDropMap:new Map(), noRngTotalDropMap:new Map()};

    let revenueModalTable = document.querySelector("#revenueTable > tbody");
    let total = 0;
    const typedPrices = loadTypedDropPrices();
    const dropSetting = document.getElementById('selectPrices_drops').value;
    const rolledPriced = priceDrops(totalDropMap, window.prices, typedPrices, (h) => marketPrice(h, dropSetting));
    for (let { itemHrid: name, amount: dropAmount, price } of rolledPriced.rows) {
        let dropRow = createRow(
            ["col-md-6", "col-md-6 text-end"],
            [name, numberHtml(dropAmount)]
        );
        dropRow.firstElementChild.setAttribute("data-i18n", "itemNames." + name);
        newDropChildren.push(dropRow);

        let tableRow = '<tr class="' + name.replace(/\s+/g, '') + '"><td data-i18n="itemNames.';
        tableRow += name;
        tableRow += '"></td><td contenteditable="true">';
        tableRow += window.prices ? priceText(price) : '';
        tableRow += '</td><td data-amount="' + dropAmount + '">';
        tableRow += numberHtml(dropAmount);
        tableRow += '</td><td data-total="' + price * dropAmount + '">';
        tableRow += window.prices ? numberHtml(price * dropAmount) : NO_FIGURE;
        tableRow += '</td></tr>';
        revenueModalTable.innerHTML += tableRow;
        total += price * dropAmount;
    }



    let noRngRevenueModalTable = document.querySelector("#noRngRevenueTable > tbody");
    let noRngTotal = 0;
    const noRngPriced = priceDrops(noRngTotalDropMap, window.prices, typedPrices, (h) => marketPrice(h, dropSetting));
    for (let { itemHrid: name, amount: dropAmount, price } of noRngPriced.rows) {
        let noRngDropRow = createRow(
            ["col-md-6", "col-md-6 text-end"],
            [name, numberHtml(dropAmount)]
        );
        noRngDropRow.firstElementChild.setAttribute("data-i18n", "itemNames." + name);
        newNoRngDropChildren.push(noRngDropRow);

        let tableRow = '<tr class="' + name.replace(/\s+/g, '') + '"><td data-i18n="itemNames.';
        tableRow += name;
        tableRow += '"></td><td contenteditable="true">';
        tableRow += window.prices ? priceText(price) : '';
        tableRow += '</td><td data-amount="' + dropAmount + '">';
        tableRow += numberHtml(dropAmount);
        tableRow += '</td><td data-total="' + price * dropAmount + '">';
        tableRow += window.prices ? numberHtml(price * dropAmount) : NO_FIGURE;
        tableRow += '</td></tr>';
        noRngRevenueModalTable.innerHTML += tableRow;
        noRngTotal += price * dropAmount;
    }

    setMoneyText(document.getElementById('revenueSpan'), total);
    window.revenue = total;
    setMoneyText(document.getElementById('noRngRevenueSpan'), noRngTotal);
    window.noRngRevenue = noRngTotal;
    window.noRngTypedRevenue = noRngPriced.typedRevenue;
    window.unpricedDrops = noRngPriced.unpriced;
    window.unpricedDropsHours = simResult.simulatedTime / ONE_HOUR;

    let resultAccordion = document.getElementById("noRngDropsAccordion");
    showElement(resultAccordion);

    resultDiv.replaceChildren(...newChildren);
    dropsResultDiv.replaceChildren(...newDropChildren);
    noRngDropsResultDiv.replaceChildren(...newNoRngDropChildren);
}

// Typed prices for drops with no market price (src/typedDropPrices.mjs), kept in the browser under this key.
const TYPED_DROP_PRICES_KEY = 'typedDropPrices';
function loadTypedDropPrices() {
    try { return cleanTypedPrices(JSON.parse(localStorage.getItem(TYPED_DROP_PRICES_KEY) || '{}')); } catch { return {}; }
}
function saveTypedDropPrice(itemHrid, text) {
    const typed = loadTypedDropPrices();
    if (String(text).trim() === '') delete typed[itemHrid];
    else typed[itemHrid] = text;
    localStorage.setItem(TYPED_DROP_PRICES_KEY, JSON.stringify(cleanTypedPrices(typed)));
}

// Under the results: every drop with no market price, its count per hour (No RNG) and a box for a typed price, and the
// profit per hour without those drops and with the typed prices. Hidden when every drop has a market price.
function renderUnpricedDrops() {
    const box = document.getElementById('unpricedDropsBox');
    const list = window.unpricedDrops || [];
    if (!list.length) { box.classList.add('d-none'); return; }
    const hours = window.unpricedDropsHours;
    const rows = list.map((d) => {
        const row = createElement('div', 'row align-items-center');
        const name = createElement('div', 'col-md-5', i18next.t('itemNames.' + d.itemHrid));
        name.setAttribute('data-i18n', 'itemNames.' + d.itemHrid);
        const perHour = createElement('div', 'col-md-3 text-end');
        setNumberText(perHour, d.amount / hours);
        const priceCol = createElement('div', 'col-md-4 text-end');
        const input = document.createElement('input');
        input.type = 'number'; input.min = '0'; input.step = 'any';
        input.className = 'form-control form-control-sm d-inline-block w-auto unpriced-drop-price' + (d.typed ? ' border-warning' : '');
        input.dataset.itemHrid = d.itemHrid;
        if (d.typed) input.value = d.price;
        input.onchange = () => {
            saveTypedDropPrice(d.itemHrid, input.value);
            redrawPricedResults();
        };
        priceCol.appendChild(input);
        if (d.typed) {
            const mark = createElement('span', 'badge text-bg-warning ms-1 unpriced-drop-typed', i18next.t('common:unpricedDropsTyped'));
            mark.setAttribute('data-i18n', 'common:unpricedDropsTyped');
            priceCol.appendChild(mark);
        }
        row.append(name, perHour, priceCol);
        return row;
    });
    document.getElementById('unpricedDrops').replaceChildren(...rows);
    setNumberText(document.getElementById('unpricedProfitWithout'), (window.noRngProfit - window.noRngTypedRevenue) / hours);
    setNumberText(document.getElementById('unpricedProfitTyped'), window.noRngProfit / hours);
    box.classList.remove('d-none');
}

function showDeaths(simResult, playerToDisplay) {
    let resultDiv = document.getElementById("simulationResultPlayerDeaths");

    let hoursSimulated = simResult.simulatedTime / ONE_HOUR;
    let playerDeaths = simResult.deaths[playerToDisplay] ?? 0;
    let deathsPerHour = numberHtml(playerDeaths / hoursSimulated);

    let deathRow = createRow(["col-md-6", "col-md-6 text-end"], ["Player", deathsPerHour]);
    deathRow.firstElementChild.setAttribute("data-i18n", "common:player");
    resultDiv.replaceChildren(deathRow);
}

function showExperienceGained(simResult, playerToDisplay) {
    let resultDiv = document.getElementById("simulationResultExperienceGain");
    let newChildren = [];

    let hoursSimulated = simResult.simulatedTime / ONE_HOUR;

    let totalExperience = 0;
    if (simResult.experienceGained[playerToDisplay]) {
        totalExperience = Object.values(simResult.experienceGained[playerToDisplay]).reduce((prev, cur) => prev + cur, 0);
    }
    let totalExperiencePerHour = numberHtml(totalExperience / hoursSimulated);
    let totalRow = createRow(["col-md-6", "col-md-6 text-end"], ["Total", totalExperiencePerHour]);
    totalRow.firstElementChild.setAttribute("data-i18n", "common:total");
    newChildren.push(totalRow);

    ["Stamina", "Intelligence", "Attack", "Melee", "Defense", "Ranged", "Magic"].forEach((skill) => {
        let experience = simResult.experienceGained[playerToDisplay]?.[skill.toLowerCase()] ?? 0;
        if (experience == 0) {
            return;
        }
        let experiencePerHour = numberHtml(experience / hoursSimulated);
        let experienceRow = createRow(["col-md-6", "col-md-6 text-end"], [skill, experiencePerHour]);
        experienceRow.firstElementChild.setAttribute("data-i18n", "leaderboardCategoryNames." + skill.toLowerCase());
        newChildren.push(experienceRow);
    });

    newChildren.push(createElement("div", "ability-exp-box", abilityExperienceHtml(simResult, playerToDisplay)));

    resultDiv.replaceChildren(...newChildren);
}

// The abilities' part of the list (src/abilityExp.mjs). The days read the player's own kept Tracker export, under the name the player's tab shows.
function abilityExperienceHtml(simResult, playerToDisplay) {
    const name = whatIfPlayerNames()[Number(playerToDisplay.replace("player", "")) - 1];
    return abilityExpHtml(abilityExpRows({
        uses: simResult.abilityUses?.[playerToDisplay], levels: simResult.abilityLevels?.[playerToDisplay], learned: whatIfKeptExport(name)?.learnedAbilities,
        hours: simResult.simulatedTime / ONE_HOUR, table: levelExperienceTable.table,
    }), (hrid) => abilityDetailMap[hrid]?.name ?? hrid);
}

function showHpSpent(simResult, playerToDisplay) {
    let hpSpentHeadingDiv = document.getElementById("simulationHpSpentHeading");
    hpSpentHeadingDiv.classList.add("d-none");
    let hpSpentDiv = document.getElementById("simulationHpSpent");
    hpSpentDiv.classList.add("d-none");

    if (simResult.hitpointsSpent[playerToDisplay]) {
        let hoursSimulated = simResult.simulatedTime / ONE_HOUR;
        let hpSpentSources = [];
        for (const source of Object.keys(simResult.hitpointsSpent[playerToDisplay])) {
            let hpSpentPerHour = numberHtml(simResult.hitpointsSpent[playerToDisplay][source] / hoursSimulated);
            let hpSpentRow = createRow(["col-md-6", "col-md-6 text-end"], [abilityDetailMap[source].name, hpSpentPerHour]);
            hpSpentRow.firstElementChild.setAttribute("data-i18n", "abilityNames." + source);
            hpSpentSources.push(hpSpentRow);
        }
        hpSpentDiv.replaceChildren(...hpSpentSources);
        hpSpentHeadingDiv.classList.remove("d-none");
        hpSpentDiv.classList.remove("d-none");
    }
}

function showConsumablesUsed(simResult, playerToDisplay) {
    let resultDiv = document.getElementById("simulationResultConsumablesUsed");
    let newChildren = [];

    let hoursSimulated = simResult.simulatedTime / ONE_HOUR;

    let consumablesUsed = Object.entries(simResult.consumablesUsed[playerToDisplay] ?? {}).sort((a, b) => b[1] - a[1]);

    let expensesModalTable = document.querySelector("#expensesTable > tbody");
    let total = 0;
    for (const [consumable, amount] of consumablesUsed) {
        let consumablesPerHour = numberHtml(amount / hoursSimulated);
        let consumableRow = createRow(
            ["col-md-6", "col-md-6 text-end"],
            [itemDetailMap[consumable].name, consumablesPerHour]
        );
        consumableRow.firstElementChild.setAttribute("data-i18n", "itemNames." + consumable);
        newChildren.push(consumableRow);

        let tableRow = '<tr class="' + consumable + '"><td data-i18n="itemNames.';
        tableRow += consumable;
        tableRow += '"></td><td contenteditable="true">';
        let price = marketPrice(consumable, document.getElementById('selectPrices_consumables').value);
        tableRow += window.prices ? priceText(price) : '';
        tableRow += '</td><td data-amount="' + amount + '">';
        tableRow += numberHtml(amount);
        tableRow += '</td><td data-total="' + price * amount + '">';
        tableRow += window.prices ? numberHtml(price * amount) : NO_FIGURE;
        tableRow += '</td></tr>';
        expensesModalTable.innerHTML += tableRow;
        total += price * amount;
    }

    setMoneyText(document.getElementById('expensesSpan'), total);
    window.expenses = total;

    resultDiv.replaceChildren(...newChildren);
}

function showManaUsed(simResult, playerToDisplay) {
    let resultDiv = document.getElementById("simulationResultManaUsed");
    let newChildren = [];

    let hoursSimulated = simResult.simulatedTime / ONE_HOUR;

    if (!simResult.manaUsed || !simResult.manaUsed[playerToDisplay]) {
        resultDiv.replaceChildren(...newChildren);
        return;
    }

    let playerManaUsed = simResult.manaUsed[playerToDisplay];

    for (let ability in playerManaUsed) {
        let manaUsed = playerManaUsed[ability];
        let manaPerHourValue = Math.round(manaUsed / hoursSimulated);
        let manaPerHour = numberHtml(manaPerHourValue);
        let castsPerHour = " (" + numberHtml(manaPerHourValue / abilityDetailMap[ability].manaCost) + ")";

        let manaRow = createRow(
            ["col-md-6", "col-md-2", "col-md-4 text-end"],
            [ability.split("/")[2].replaceAll("_", " "), castsPerHour, manaPerHour]
        );
        manaRow.firstElementChild.setAttribute("data-i18n", "abilityNames." + ability);
        newChildren.push(manaRow);
    }

    resultDiv.replaceChildren(...newChildren);
}

function showHitpointsGained(simResult, playerToDisplay) {
    let resultDiv = document.getElementById("simulationResultHealthRestored");
    let newChildren = [];

    let secondsSimulated = simResult.simulatedTime / ONE_SECOND;

    if (!simResult.hitpointsGained[playerToDisplay]) {
        resultDiv.replaceChildren(...newChildren);
        return;
    }

    let hitpointsGained = Object.entries(simResult.hitpointsGained[playerToDisplay]).sort((a, b) => b[1] - a[1]);

    let totalHitpointsGained = hitpointsGained.reduce((prev, cur) => prev + cur[1], 0);
    let totalHitpointsPerSecond = numberHtml(totalHitpointsGained / secondsSimulated);
    let totalRow = createRow(
        ["col-md-6", "col-md-3 text-end", "col-md-3 text-end"],
        ["Total", totalHitpointsPerSecond, percentHtml(100)]
    );
    totalRow.firstElementChild.setAttribute("data-i18n", "common:total");
    newChildren.push(totalRow);

    for (const [source, amount] of hitpointsGained) {
        if (amount == 0) {
            continue;
        }

        let sourceText;
        let sourceFullHrid;
        switch (source) {
            case "regen":
                sourceText = "Regen";
                sourceFullHrid = "combatStats.hpRegenPer10";
                break;
            case "lifesteal":
                sourceText = "Life Steal";
                sourceFullHrid = "combatStats.lifeSteal";
                break;
            case "bloom":
                sourceText = "Bloom";
                sourceFullHrid = "combatStats.bloom";
                break;
            case "parry":
                sourceText = "Parry";
                sourceFullHrid = "combatStats.parry";
                break;
            default:
                if (itemDetailMap[source]) {
                    sourceText = itemDetailMap[source].name;
                    sourceFullHrid = "itemNames." + source;
                } else if (abilityDetailMap[source]) {
                    sourceText = abilityDetailMap[source].name;
                    sourceFullHrid = "abilityNames." + source;
                }
                break;
        }
        let hitpointsPerSecond = numberHtml(amount / secondsSimulated);
        let percentage = percentHtml((100 * amount) / totalHitpointsGained);

        let row = createRow(
            ["col-md-6", "col-md-3 text-end", "col-md-3 text-end"],
            [sourceText, hitpointsPerSecond, percentage]
        );
        row.firstElementChild.setAttribute("data-i18n", sourceFullHrid);
        newChildren.push(row);
    }

    resultDiv.replaceChildren(...newChildren);
}

function showManapointsGained(simResult, playerToDisplay) {
    let resultDiv = document.getElementById("simulationResultManaRestored");
    let newChildren = [];

    let secondsSimulated = simResult.simulatedTime / ONE_SECOND;

    if (!simResult.manapointsGained[playerToDisplay]) {
        resultDiv.replaceChildren(...newChildren);
        return;
    }

    let manapointsGained = Object.entries(simResult.manapointsGained[playerToDisplay]).sort((a, b) => b[1] - a[1]);

    let totalManapointsGained = manapointsGained.reduce((prev, cur) => prev + cur[1], 0);
    let totalManapointsPerSecond = numberHtml(totalManapointsGained / secondsSimulated);
    let totalRow = createRow(
        ["col-md-6", "col-md-3 text-end", "col-md-3 text-end"],
        ["Total", totalManapointsPerSecond, percentHtml(100)]
    );
    totalRow.firstElementChild.setAttribute("data-i18n", "common:total");
    newChildren.push(totalRow);

    for (const [source, amount] of manapointsGained) {
        if (amount == 0) {
            continue;
        }

        let sourceText;
        let sourceFullHrid;
        switch (source) {
            case "regen":
                sourceText = "Regen";
                sourceFullHrid = "combatStats.mpRegenPer10";
                break;
            case "manaLeech":
                sourceText = "Mana Leech";
                sourceFullHrid = "combatStats.manaLeech";
                break;
            case "ripple":
                sourceText = "Ripple";
                sourceFullHrid = "combatStats.ripple";
                break;
            default:
                sourceText = itemDetailMap[source].name;
                sourceFullHrid = "itemNames." + source;
                break;
        }
        let manapointsPerSecond = numberHtml(amount / secondsSimulated);
        let percentage = percentHtml((100 * amount) / totalManapointsGained);

        let row = createRow(
            ["col-md-6", "col-md-3 text-end", "col-md-3 text-end"],
            [sourceText, manapointsPerSecond, percentage]
        );
        row.firstElementChild.setAttribute("data-i18n", sourceFullHrid);
        newChildren.push(row);
    }

    // Mana Run Out Ratio, always shown (0% when the player never ran out); no separate Yes/No row.
    let ranOutOfManaStat = simResult.playerRanOutOfManaTime[playerToDisplay]; // {isOutOfMana, startTimeForOutOfMana, totalTimeForOutOfMana}
    let totalTimeForOut = ranOutOfManaStat ? ranOutOfManaStat.totalTimeForOutOfMana + (ranOutOfManaStat.isOutOfMana ? (simResult.simulatedTime - ranOutOfManaStat.startTimeForOutOfMana) : 0) : 0;
    let ranOutOfManaStatRow = createRow(
        ["col-md-8 text-nowrap", "col-md-4 text-end"],
        [
            "Run Out Ratio",
            percentHtml(simResult.simulatedTime > 0 ? totalTimeForOut / simResult.simulatedTime * 100 : 0)
        ]
    );
    ranOutOfManaStatRow.firstElementChild.setAttribute("data-i18n", "common:simulationResults.ranOutOfManaRatio");
    newChildren.push(ranOutOfManaStatRow);

    newChildren.push(...triggerHoldRows(simResult, playerToDisplay));

    resultDiv.replaceChildren(...newChildren);
}

function showDamageDone(simResult, playerToDisplay) {
    let totalDamageDone = {};
    let enemyIndex = 1;

    let totalSecondsSimulated = simResult.simulatedTime / ONE_SECOND;

    for (let i = 1; i < 64; i++) {
        let accordion = document.getElementById("simulationResultDamageDoneAccordionEnemy" + i);
        hideElement(accordion);
    }

    let bossTimeHeadingDiv = document.getElementById("simulationBossTimeHeading");
    bossTimeHeadingDiv.classList.add("d-none");
    let bossTimeDiv = document.getElementById("simulationBossTime");
    bossTimeDiv.classList.add("d-none");

    if (!simResult.attacks[playerToDisplay]) {
        return;
    }

    for (const [target, abilities] of Object.entries(simResult.attacks[playerToDisplay])) {
        let targetDamageDone = {};

        const i = simResult.timeSpentAlive.findIndex(e => e.name === target);
        let aliveSecondsSimulated = simResult.timeSpentAlive[i].timeSpentAlive / ONE_SECOND;

        for (const [ability, { casts, misses, damage }] of Object.entries(damageRows(abilities, simResult.talismanHits?.[playerToDisplay]?.[target]))) {
            targetDamageDone[ability] = {
                casts,
                misses,
                damage,
            };
            if (totalDamageDone[ability]) {
                totalDamageDone[ability].casts += casts;
                totalDamageDone[ability].misses += misses;
                totalDamageDone[ability].damage += damage;
            } else {
                totalDamageDone[ability] = {
                    casts,
                    misses,
                    damage,
                };
            }
        }

        let resultDiv = document.getElementById("simulationResultDamageDoneEnemy" + enemyIndex);
        createDamageTable(resultDiv, targetDamageDone, aliveSecondsSimulated);

        let resultAccordion = document.getElementById("simulationResultDamageDoneAccordionEnemy" + enemyIndex);
        showElement(resultAccordion);

        let resultAccordionButton = document.getElementById(
            "buttonSimulationResultDamageDoneAccordionEnemy" + enemyIndex
        );
        let targetName = combatMonsterDetailMap[target].name;
        resultAccordionButton.innerHTML = "<b><span data-i18n=\"common:simulationResults.damageDone\">Damage Done</span> (" + "<span data-i18n=\"monsterNames." + target + "\">" + targetName + "</span>" + ")</b>";

        if (simResult.bossSpawns.includes(target)) {
            let hoursSpentOnBoss = numberHtml(aliveSecondsSimulated / 60 / 60, "h");
            let percentSpentOnBoss = percentHtml(aliveSecondsSimulated / totalSecondsSimulated * 100);

            let bossRow = createRow(["col-md-6", "col-md-6 text-end"], [targetName, hoursSpentOnBoss + "(" + percentSpentOnBoss + ")"]);
            bossRow.firstElementChild.setAttribute("data-i18n", "monsterNames." + target);
            bossTimeDiv.replaceChildren(bossRow);

            bossTimeHeadingDiv.classList.remove("d-none");
            bossTimeDiv.classList.remove("d-none");
        }

        enemyIndex++;
    }

    if (simResult.isDungeon) {
        let newChildren = [];
        for (const waveName of simResult.bossSpawns) {
            // waveName is something like "#15,/monsters/jackalope,/monsters/butterjerry"
            let waveNumber = waveName.split(",")[0];
            const idx = simResult.timeSpentAlive.findIndex(e => e.name === waveNumber);
            if (idx == -1 || simResult.timeSpentAlive[idx].count == 0) {
                continue;
            }
            let aliveSecondsSimulated = simResult.timeSpentAlive[idx].timeSpentAlive / ONE_SECOND / simResult.timeSpentAlive[idx].count;
            let bossRow = createRow(["col-md-6", "col-md-2", "col-md-4 text-end"], [waveNumber, simResult.timeSpentAlive[idx].count, numberHtml(aliveSecondsSimulated, "s")]);
            newChildren.push(bossRow);
        }
        if (newChildren.length > 0) {
            bossTimeHeadingDiv.classList.remove("d-none");
            bossTimeDiv.classList.remove("d-none");
            bossTimeDiv.replaceChildren(...newChildren);
        }
    }

    let totalResultDiv = document.getElementById("simulationResultTotalDamageDone");
    createDamageTable(totalResultDiv, totalDamageDone, totalSecondsSimulated);
}

function showDamageTaken(simResult, playerToDisplay) {
    let totalDamageTaken = {};
    let enemyIndex = 1;

    let totalSecondsSimulated = simResult.simulatedTime / ONE_SECOND;

    for (let i = 1; i < 64; i++) {
        let accordion = document.getElementById("simulationResultDamageTakenAccordionEnemy" + i);
        hideElement(accordion);
    }

    for (const [source, targets] of Object.entries(simResult.attacks)) {
        const validSources = ["player1", "player2", "player3", "player4", "player5"];
        if (validSources.includes(source)) {
            continue;
        }
        const i = simResult.timeSpentAlive.findIndex(e => e.name === source);
        let aliveSecondsSimulated = simResult.timeSpentAlive[i].timeSpentAlive / ONE_SECOND;
        let sourceDamageTaken = {};
        if (targets[playerToDisplay] && Object.keys(targets[playerToDisplay]).length > 0) {
            for (const [ability, abilityCasts] of Object.entries(targets[playerToDisplay])) {
                let casts = Object.values(abilityCasts).reduce((prev, cur) => prev + cur, 0);
                let misses = abilityCasts["miss"] ?? 0;
                let damage = Object.entries(abilityCasts)
                    .filter((entry) => entry[0] != "miss")
                    .reduce((prev, cur) => prev + Number(cur[0]) * cur[1], 0);

                sourceDamageTaken[ability] = {
                    casts,
                    misses,
                    damage,
                };
                if (totalDamageTaken[ability]) {
                    totalDamageTaken[ability].casts += casts;
                    totalDamageTaken[ability].misses += misses;
                    totalDamageTaken[ability].damage += damage;
                } else {
                    totalDamageTaken[ability] = {
                        casts,
                        misses,
                        damage,
                    };
                }
            }
        }

        let resultDiv = document.getElementById("simulationResultDamageTakenEnemy" + enemyIndex);
        createDamageTable(resultDiv, sourceDamageTaken, aliveSecondsSimulated);

        let resultAccordion = document.getElementById("simulationResultDamageTakenAccordionEnemy" + enemyIndex);
        showElement(resultAccordion);

        let resultAccordionButton = document.getElementById(
            "buttonSimulationResultDamageTakenAccordionEnemy" + enemyIndex
        );
        let sourceName = combatMonsterDetailMap[source].name;
        resultAccordionButton.innerHTML = "<b><span data-i18n=\"common:simulationResults.damageTaken\">Damage Taken</span> (" + "<span data-i18n=\"monsterNames." + source + "\">" + sourceName + "</span>" + ")</b>";

        enemyIndex++;
    }

    let totalResultDiv = document.getElementById("simulationResultTotalDamageTaken");
    createDamageTable(totalResultDiv, totalDamageTaken, totalSecondsSimulated);
}

function createDamageTable(resultDiv, damageDone, secondsSimulated) {
    let newChildren = [];

    let sortedDamageDone = Object.entries(damageDone).sort((a, b) => b[1].damage - a[1].damage);

    let totalCasts = sortedDamageDone.reduce((prev, cur) => prev + cur[1].casts, 0);
    let totalMisses = sortedDamageDone.reduce((prev, cur) => prev + cur[1].misses, 0);
    let totalDamage = sortedDamageDone.reduce((prev, cur) => prev + cur[1].damage, 0);
    let totalHitChance = percentHtml((100 * (totalCasts - totalMisses)) / totalCasts);
    let totalDamagePerSecond = numberHtml(totalDamage / secondsSimulated);

    let totalRow = createRow(
        ["col-md-5", "col-md-3 text-end", "col-md-2 text-end", "col-md-2 text-end"],
        ["Total", totalHitChance, totalDamagePerSecond, percentHtml(100)]
    );
    totalRow.firstElementChild.setAttribute("data-i18n", "common:total");
    newChildren.push(totalRow);

    for (const [ability, damageInfo] of sortedDamageDone) {
        let abilityText;
        let abilityFullHrid;
        switch (ability) {
            case "autoAttack":
                abilityText = "Auto Attack";
                abilityFullHrid = "combatUnit.autoAttack";
                break;
            case "parry":
                abilityText = "Parry Attack";
                abilityFullHrid = "common:simulationResults.parryAttack";
                break;
            case "damageOverTime":
                abilityText = "Damage Over Time";
                abilityFullHrid = "common:simulationResults.damageOverTime";
                break;
            case "physicalThorns":
                abilityText = "Physical Thorns";
                abilityFullHrid = "combatStats.physicalThorns";
                break;
            case "elementalThorns":
                abilityText = "Elemental Thorns";
                abilityFullHrid = "combatStats.elementalThorns";
                break;
            case "retaliation":
                abilityText = "Retaliation";
                abilityFullHrid = "combatStats.retaliation";
                break;
            case 'blaze':
                abilityText = "Blaze";
                abilityFullHrid = "combatStats.blaze";
                break;
            case "echo": // Echo's repeats and Overkill's carried damage, taken out of their ability (src/damageRows.mjs)
                abilityText = "Echo";
                abilityFullHrid = "common:talismans.names.echo";
                break;
            case "overkill":
                abilityText = "Overkill";
                abilityFullHrid = "common:talismans.names.overkill";
                break;
            default:
                abilityText = abilityDetailMap[ability].name;
                abilityFullHrid = "abilityNames." + ability;
                break;
        }

        let hitChance = damageInfo.casts > 0 ? percentHtml((100 * (damageInfo.casts - damageInfo.misses)) / damageInfo.casts) : ""; // Overkill's row is no attack of its own
        let damagePerSecond = numberHtml(damageInfo.damage / secondsSimulated);
        let percentage = percentHtml((100 * damageInfo.damage) / totalDamage);

        let row = createRow(
            ["col-md-5", "col-md-3 text-end", "col-md-2 text-end", "col-md-2 text-end"],
            [abilityText, hitChance, damagePerSecond, percentage]
        );
        row.firstElementChild.setAttribute("data-i18n", abilityFullHrid);
        newChildren.push(row);
    }

    resultDiv.replaceChildren(...newChildren);
}

// "Held by trigger": the panel keeps only a details button, shown when the summary has a hold; the pop-up body
// (#heldByTriggerBody, in index.html) is built from the result object (summarizeTriggerHolds), never from the page.
function triggerHoldRows(simResult, playerToDisplay) {
    const holds = summarizeTriggerHolds(simResult, playerToDisplay);
    const body = document.getElementById("heldByTriggerBody");
    if (!hasHold(holds)) {
        body.replaceChildren();
        return [];
    }
    body.innerHTML = heldPopupHtml(holds, {
        abilityName: (hrid) => `<span data-i18n="abilityNames.${hrid}">${abilityDetailMap[hrid]?.name ?? hrid}</span>`,
        conditionHtml: triggerConditionHtml,
        percentHtml: percentFixedHtml,
    });
    const row = createRow(["col-md-12"], [`<button type="button" id="heldByTriggerButton" class="btn btn-sm btn-secondary" data-bs-toggle="modal" data-bs-target="#heldByTriggerModal" data-i18n="common:simulationResults.heldByTriggerDetails">Held by trigger: details</button>`]);
    return [row];
}

// A trigger condition in the game's words ("My Current Mp >= 300"), each part localized by its game key.
function triggerConditionHtml(c) {
    const part = (key, map, hrid) => `<span data-i18n="${key}.${hrid}">${map[hrid]?.name ?? hrid}</span>`;
    let html = part("combatTriggerDependencyNames", combatTriggerDependencyDetailMap, c.dependencyHrid) + " "
        + part("combatTriggerConditionNames", combatTriggerConditionDetailMap, c.conditionHrid) + " "
        + part("combatTriggerComparatorNames", combatTriggerComparatorDetailMap, c.comparatorHrid);
    if (combatTriggerComparatorDetailMap[c.comparatorHrid]?.allowValue) html += " " + numberHtml(c.value);
    return html;
}

function createRow(columnClassNames, columnValues) {
    let row = createElement("div", "row");

    for (let i = 0; i < columnClassNames.length; i++) {
        let column = createElement("div", columnClassNames[i], columnValues[i]);
        row.appendChild(column);
    }

    return row;
}

function createElement(tagName, className, innerHTML = "", id = "") {
    let element = document.createElement(tagName);
    element.className = className;
    element.innerHTML = innerHTML;
    if (id) element.id = id;
    return element;
}

// #endregion

// #region Simulation Controls

// The labels that copy a player tab's text (the Select Players boxes).
function updatePlayerNames() {
    const tabLinks = document.querySelectorAll('#playerTab .nav-link');
    tabLinks.forEach((tabLink, index) => {
        const label = document.querySelectorAll(`label[for="player${index + 1}"]`);
        if (label) {
            label.forEach((l) => {
                l.textContent = tabLink.textContent.trim();
            });
        }
    });
}

// Every import path ends here: each player tab, and every label that copies it, shows the character name its slot carries
// (src/slotNames.mjs: a name two slots share, or none, leaves the tab's text). The What-if window and search read the same names.
function applySlotNames() {
    const tabs = [...document.querySelectorAll('#playerTab .nav-link')];
    const names = uniqueSlotNames(tabs.map((_, i) => playerDataMap[i + 1]));
    // A tab is written once per name: its own edit after that stays until the slot's name changes.
    tabs.forEach((tab, i) => { if (names[i] && tab.dataset.slotName !== names[i]) { tab.textContent = names[i]; tab.dataset.slotName = names[i]; } });
    updatePlayerNames();
}

document.addEventListener('DOMContentLoaded', function () {
    const simDungeonToggle = document.getElementById('simDungeonToggle');
    const playerContainer = document.getElementById('playerCheckBox');

    const player4Input = document.getElementById('player4');
    const player5Input = document.getElementById('player5');

    function addPlayers() {
        player4Input.parentElement.style.display = 'block';
        player5Input.parentElement.style.display = 'block';
    }

    function removePlayers() {
        player4Input.parentElement.style.display = 'none';
        player5Input.parentElement.style.display = 'none';
    }

    function updatePlayersCheckbox(isCheck) {
        const boxes = playerContainer.querySelectorAll('.player-checkbox');
        boxes.forEach((checkBox) => { checkBox.checked = isCheck });
    }

    function updateDifficultySelect(isCheck) {
        const difficultySelect = document.getElementById('selectDifficulty');
        // disable last four option
        if (isCheck && Number(difficultySelect.value) >= 3) {
            difficultySelect.value = 0;
        }
        for (let i = 3; i < difficultySelect.options.length; i++) {
            difficultySelect.options[i].disabled = isCheck;
        }
    }

    simDungeonToggle.addEventListener('change', function () {
        if (simDungeonToggle.checked) {
            addPlayers();
            updatePlayersCheckbox(true);
            updateDifficultySelect(true);
        } else {
            removePlayers();
            updatePlayersCheckbox(false);
            updateDifficultySelect(false);
        }
        updatePlayerNames();
    });

    document.getElementById('buttonSimulationSetup').addEventListener('click', function () {
        updatePlayerNames();
    });
});

function onTabChange(event) {
    const nextPlayerTabId = event.target.getAttribute('href').substring(7);
    savePreviousPlayer(currentPlayerTabId);
    updateNextPlayer(nextPlayerTabId);
    currentPlayerTabId = nextPlayerTabId;
    updateState();
    updateUI();
    if (Object.keys(currentSimResults).length !== 0) {
        showSimulationResult(currentSimResults);
    }

    updateContent();
}

document.querySelectorAll('#playerTab .nav-link').forEach(tab => {
    tab.addEventListener('shown.bs.tab', onTabChange);
});
document.querySelectorAll('#playerTab .player-clear').forEach((button) => button.addEventListener('click', () => clearPlayerTab(button.dataset.player)));

function initSimulationControls() {
    let simulationTimeInput = document.getElementById("inputSimulationTime");
    simulationTimeInput.value = 24;

    buttonStartSimulation.addEventListener("click", (event) => {
        let invalidElements = document.querySelectorAll(":invalid");
        if (invalidElements.length > 0) {
            invalidElements.forEach((element) => element.reportValidity());
            return;
        }
        savePreviousPlayer(currentPlayerTabId);

        const simDungeonToggle = document.getElementById("simDungeonToggle");
        const checkboxes = document.querySelectorAll('.player-checkbox');
        selectedPlayers = [];
        checkboxes.forEach(checkbox => {
            if (checkbox.checked) {
                const playerNumber = parseInt(checkbox.id.replace('player', ''));
                selectedPlayers.push(playerNumber);
            }
        });

        if (selectedPlayers.length === 0) {
            alert("You need to select at least one player to sim.");
            return;
        }
        const isOn = (id) => document.getElementById(id).checked;
        if (!isOn("simAllLabyrinthsToggle") && (isOn("simAllZoneToggle") || isOn("simAllSoloToggle")) && zonesToSim().length === 0) {
            alert(i18next.t("common:noZoneTicked"));
            return;
        }
        // buttonStartSimulation.disabled = true;
        buttonStopSimulation.style.display = 'block';
        startSimulation(selectedPlayers);
    });

    buttonStopSimulation.style.display = 'none';
    buttonStopSimulation.addEventListener("click", (event) => {
        progressbar.style.width = "0%";
        progressbar.innerHTML = "0%";
        if (worker) {
            worker.terminate();
        }
        worker = new Worker(new URL("worker.js", import.meta.url));

        if (multiWorker) {
            multiWorker.terminate();
        }
        multiWorker = new Worker(new URL("multiWorker.js", import.meta.url));

        for (let worker of workerPool) {
            worker.worker.terminate();
        }

        buttonStartSimulation.disabled = false;
        buttonStopSimulation.style.display = 'none';
    });
}

// The player DTO the worker gets for the player currently loaded in the UI (startSimulation sets its hrid).
function buildSimPlayerDTO() {
    let simLabyrinthToggle = document.getElementById("simLabyrinthToggle");
    let simAllLabyrinthsToggle = document.getElementById("simAllLabyrinthsToggle");
    if (simLabyrinthToggle.checked || simAllLabyrinthsToggle.checked) {
        // The Labyrinth takes crates only (the game's battle panel shows no food or drinks there): the slots are emptied, since `player` still holds the last zone's.
        player.food.fill(null);
        player.drinks.fill(null);
    } else {
        for (let i = 0; i < 3; i++) {
            if (food[i] && i < player.combatDetails.combatStats.foodSlots) {
                let consumable = new Consumable(food[i], triggerMap[food[i]]);
                player.food[i] = consumable;
            } else {
                player.food[i] = null;
            }

            if (drinks[i] && i < player.combatDetails.combatStats.drinkSlots) {
                let consumable = new Consumable(drinks[i], triggerMap[drinks[i]]);
                player.drinks[i] = consumable;
            } else {
                player.drinks[i] = null;
            }
        }
    }

    for (let i = 0; i < 5; i++) {
        if (abilities[i] && player.intelligenceLevel >= abilitySlotsLevelRequirementList[i + 1]) {
            let abilityLevelInput = document.getElementById("inputAbilityLevel_" + i);
            let ability = new Ability(abilities[i], Number(abilityLevelInput.value), triggerMap[abilities[i]]);
            player.abilities[i] = ability;
        } else {
            player.abilities[i] = null;
        }
    }

    let simPlayer = structuredClone(player);
    if (!simLabyrinthToggle.checked && !simAllLabyrinthsToggle.checked) {
        // Labyrinth upgrade buffs only apply in labyrinth simulations
        simPlayer.labyrinthUpgrades = {};
    }
    return simPlayer;
}

// The extra buffs part of the worker message: Moo Pass, community buffs, personal buffs.
function getSimExtra() {
    let extra = {};
    extra.mooPass = document.getElementById("mooPassToggle").checked;
    extra.comExp = 0;
    if (document.getElementById("comExpToggle").checked) {
        extra.comExp = Number(document.getElementById("comExpInput").value);
    }
    extra.comDrop = 0;
    if (document.getElementById("comDropToggle").checked) {
        extra.comDrop = Number(document.getElementById("comDropInput").value);
    }
    extra.enableHpMpVisualization = document.getElementById("hpMpVisualizationToggle").checked;
    extra.personalBuffs = getPersonalBuffSelection();
    extra.rules = currentRules();
    extra.unverified = getUnverifiedSelection();
    return extra;
}

// The zone (or labyrinth) of a single simulation, as the worker message carries it.
function getSimZoneSpecs() {
    let simZone = null;
    let simLabyrinth = null;
    if (document.getElementById("simLabyrinthToggle").checked) {
        let crates = [];
        Object.keys(LabyrinthSupplyItems).forEach((categoryKey) => {
            const categorySelect = document.getElementById('select' + categoryKey);
            if (!categorySelect) return;

            if (categorySelect.value !== "") crates.push(categorySelect.value);
        });
        let labyrinthHrid = document.getElementById("selectLabyrinth").value;
        let roomLevel = Number(document.getElementById("inputRoomLevel").value);
        simLabyrinth = { labyrinthHrid: labyrinthHrid, roomLevel: roomLevel, crates: crates };
    } else {
        let zoneHrid = document.getElementById("selectZone").value;
        let difficultyTier = Number(document.getElementById("selectDifficulty").value);
        if (document.getElementById("simDungeonToggle").checked) {
            zoneHrid = document.getElementById("selectDungeon").value;
        }
        simZone = { zoneHrid: zoneHrid, difficultyTier: difficultyTier };
    }
    return { simZone, simLabyrinth };
}

// The ticked zones of an all-zones or all-solo run, each at every tier.
function zonesToSim() {
    let targetHrids = {};

    if (document.getElementById("simAllZoneToggle").checked) {
        Object.values(actionDetailMap)
            .filter(a => isPlanetZone(a) && document.getElementById(a.hrid)?.checked)
            .forEach(a => { targetHrids[a.hrid] = a; });
    }

    if (document.getElementById("simAllSoloToggle").checked) {
        Object.values(actionDetailMap)
            .filter(a =>
                a.type === "/action_types/combat" &&
                a.category !== "/action_categories/combat/dungeons" &&
                a.combatZoneInfo.fightInfo.randomSpawnInfo.maxSpawnCount === 1 &&
                document.getElementById(a.hrid)?.checked
            )
            .forEach(a => { targetHrids[a.hrid] = a; });
    }

    return Object.values(targetHrids)
        .sort((a, b) => a.sortIndex - b.sortIndex)
        .map(action => {
            let result = [];
            for (let difficultyTier = 0; difficultyTier <= action.maxDifficulty; difficultyTier++) {
                result.push({ zoneHrid: action.hrid, difficultyTier: difficultyTier });
            }
            return result;
        })
        .flat();
}

function startSimulation(selectedPlayers) {
    let simLabyrinthToggle = document.getElementById("simLabyrinthToggle");
    let simAllLabyrinthsToggle = document.getElementById("simAllLabyrinthsToggle");

    let playersToSim = [];
    for (let j = 1; j < 6; j++) {
        if (selectedPlayers.includes(j)) {
            updateNextPlayer(j);
            updateState();
            updateUI();
            player.hrid = "player" + j.toString();
            playersToSim.push(buildSimPlayerDTO());
        }
    }
    updateNextPlayer(currentPlayerTabId);
    updateState();
    updateUI();

    let maxPlayerCombatLevel = 1;
    for (let player of playersToSim) {
        player.combatLevel = calcCombatLevel(player.staminaLevel, player.intelligenceLevel, player.defenseLevel, player.attackLevel, player.meleeLevel, player.rangedLevel, player.magicLevel);
        maxPlayerCombatLevel = Math.max(maxPlayerCombatLevel, player.combatLevel);
    }

    for (let player of playersToSim) {
        if ((maxPlayerCombatLevel / player.combatLevel) > 1.2) {
            const maxDebuffOnLevelGap = 0.9;
            let levelPercent = (maxPlayerCombatLevel / player.combatLevel) - 1.2;

            player.debuffOnLevelGap = -1 * Math.min(maxDebuffOnLevelGap, 3 * levelPercent);

            console.log("player " + player.hrid + " debuff on level gap: " + player.debuffOnLevelGap * 100 + "% for " + (maxPlayerCombatLevel / player.combatLevel));
        }
        else {
            player.debuffOnLevelGap = 0;
        }
    }

    let extra = getSimExtra();

    let simAllZonesToggle = document.getElementById("simAllZoneToggle");
    let simAllSoloToggle = document.getElementById("simAllSoloToggle");
    let simDungeonToggle = document.getElementById("simDungeonToggle");
    let zoneSelect = document.getElementById("selectZone");
    let dungeonSelect = document.getElementById("selectDungeon");
    let difficultySelect = document.getElementById("selectDifficulty");
    let labyrinthSelect = document.getElementById("selectLabyrinth");
    let roomLevelInput = document.getElementById("inputRoomLevel");
    let simulationTimeInput = document.getElementById("inputSimulationTime");
    let simulationTimeLimit = Number(simulationTimeInput.value) * ONE_HOUR;
    buttonStopSimulation.style.display = 'block';

    let crates = [];
    Object.keys(LabyrinthSupplyItems).forEach((categoryKey, index) => {
        const categorySelect = document.getElementById('select'+categoryKey);
        if (!categorySelect) return;

        if (categorySelect.value !== "") crates.push(categorySelect.value);
    });

    if (!simAllZonesToggle.checked && !simAllSoloToggle.checked && !simAllLabyrinthsToggle.checked) {
        let { simZone, simLabyrinth } = getSimZoneSpecs();

        let workerMessage = {
            type: "start_simulation",
            workerId: Math.floor(Math.random() * 1e9).toString(),
            players: playersToSim,
            zone: simZone,
            labyrinth: simLabyrinth,
            simulationTimeLimit: simulationTimeLimit,
            extra : extra
        };
        simStartTime = Date.now();
        if (!worker) {
            worker = new Worker(new URL("multiWorker.js", import.meta.url));
        }
        worker.onmessage = onWorkerMessage;
        worker.postMessage(workerMessage);
    } else if (simAllLabyrinthsToggle.checked) {
        let gameLabyrinths = Object.values(combatMonsterDetailMap)
        .filter((monster) => monster.isLabyrinthMonster === true)
        .sort((a, b) => a.sortIndex - b.sortIndex);

        let simHrids = gameLabyrinths
            .map(action => {
                let result = [];
                // floor 1 is room level 20-40, +20 level per floor
                for (let roomLevel = 40; roomLevel <= 220; roomLevel+=20) {
                    result.push({ labyrinthHrid: action.hrid, roomLevel: roomLevel, crates: crates });
                }
                return result;
            })
            .flat();

        let workerMessage = {
            type: "start_simulation_all_labyrinths",
            workerId: Math.floor(Math.random() * 1e9).toString(),
            players: playersToSim,
            labyrinths: simHrids,
            simulationTimeLimit: simulationTimeLimit,
            extra: extra
        };
        simStartTime = Date.now();
        if (!multiWorker) {
            multiWorker = new Worker(new URL("multiWorker.js", import.meta.url));
        }
        multiWorker.onmessage = onMultiWorkerMessage;
        multiWorker.postMessage(workerMessage);
    } else if (simAllZonesToggle.checked || simAllSoloToggle.checked) {
        let workerMessage = {
            type: "start_simulation_all_zones",
            workerId: Math.floor(Math.random() * 1e9).toString(),
            players: playersToSim,
            zones: zonesToSim(),
            simulationTimeLimit: simulationTimeLimit,
            extra: extra
        };
        simStartTime = Date.now();
        if (!multiWorker) {
            multiWorker = new Worker(new URL("multiWorker.js", import.meta.url));
        }
        multiWorker.onmessage = onMultiWorkerMessage;
        multiWorker.postMessage(workerMessage);
    }
}

function parsePlayerJson(playerJson, hrid) {
    let playerData = {
        hrid: hrid,
        food: [],
        drinks: [],
        abilities: [],
        ...playerJson.player,
        houseRooms: playerJson.houseRooms,
        labyrinthUpgrades: convertLabyrinthExportToUpgrades(playerJson.labyrinth),
        guildBuffs: getImportedGuildBuffs(playerJson),
    };
    playerData.equipment = {};
    const triggerMap = playerJson.triggerMap;
    ["head", "body", "legs", "feet", "hands", "off_hand", "pouch", "neck", "earrings", "ring", "back", "main_hand", "two_hand", "belt", "charm"].forEach((type) => {
        let currentEquipment = playerJson.player.equipment.find(item => item.itemLocationHrid === "/item_locations/" + type);
        if (currentEquipment){
            playerData.equipment[`/equipment_types/${type}`] = new Equipment(currentEquipment.itemHrid, currentEquipment.enhancementLevel);
        }
    });

    for (const foodHrid of playerJson.food["/action_types/combat"]) {
        if (foodHrid.itemHrid === "") continue;
        const food = new Consumable(foodHrid.itemHrid, triggerMap[foodHrid.itemHrid]);
        playerData.food.push(food);
    }
    for (const drinkHrid of playerJson.drinks["/action_types/combat"]) {
        if (drinkHrid.itemHrid === "") continue;
        const drink = new Consumable(drinkHrid.itemHrid, triggerMap[drinkHrid.itemHrid]);
        playerData.drinks.push(drink);
    }
    for (const ability of playerJson.abilities) {
        if (ability.abilityHrid === "") continue;
        const abilityLevel = Number(ability.level);
        const abilityHrid = ability.abilityHrid;
        if (abilityLevel > 0) {
            const abilityObj = new Ability(abilityHrid, abilityLevel, triggerMap[abilityHrid]);
            playerData.abilities.push(abilityObj);
        }
    }
    const player = Player.createFromDTO(playerData)
    player.updateCombatDetails();
    player.houseRooms = playerJson.houseRooms;
    player.labyrinthUpgrades = convertLabyrinthExportToUpgrades(playerJson.labyrinth);
    player.guildBuffs = getImportedGuildBuffs(playerJson);
    player.achievements = playerJson.achievements ?? {};
    if (playerJson.talismans) player.talismans = playerJson.talismans; // applied by the engine's one talisman step (src/simSetup.js)
    return player;
}
// read JSON file to simulate
document.getElementById("buttonUploadJSONSimulate").addEventListener("click", (event) => {
    let extra = {};
    extra.mooPass = document.getElementById("mooPassToggle").checked;
    extra.comExp = 0;
    if (document.getElementById("comExpToggle").checked) {
        extra.comExp = Number(document.getElementById("comExpInput").value);
    }
    extra.comDrop = 0;
    if (document.getElementById("comDropToggle").checked) {
        extra.comDrop = Number(document.getElementById("comDropInput").value);
    }

    let fileInput = document.getElementById("inputUploadJSONSimulation");
    let file = fileInput.files[0];
    if (!file) {
        alert("Please select a file to upload.");
        return;
    }

    let reader = new FileReader();
    reader.onload = function (event) {
        let fileContent = event.target.result;
        const jsonDataList = JSON.parse(fileContent);
        try {
            const simDataList = [];
            for (const key in jsonDataList) {
                if (jsonDataList[key].cases) {
                    const cases = getProductCases(jsonDataList[key], jsonDataList[key].cases);
                    simDataList.push(...cases);
                } else {
                    simDataList.push(jsonDataList[key]);
                }
            }
            for (const key in simDataList) {
                const jsonData = simDataList[key];
                if (!jsonData || !jsonData.zone || !jsonData.players) {
                    alert("Invalid JSON file format. Please ensure it contains a 'simulationResult' property.");
                    return;
                }
                const playersToSim = Object.values(jsonData.players).map(
                    (player, index) => parsePlayerJson(player, `player${index + 1}`)
                );

                let maxPlayerCombatLevel = 1.0;
                for (let player of playersToSim) {
                    player.combatLevel = calcCombatLevel(player.staminaLevel, player.intelligenceLevel, player.defenseLevel, player.attackLevel, player.meleeLevel, player.rangedLevel, player.magicLevel);
                    maxPlayerCombatLevel = Math.max(maxPlayerCombatLevel, player.combatLevel);
                }

                for (let player of playersToSim) {
                    if ((maxPlayerCombatLevel / player.combatLevel) > 1.2) {
                        const maxDebuffOnLevelGap = 0.9;
                        let levelPercent = Math.floor(((maxPlayerCombatLevel / player.combatLevel) - 1.2) * 100) / 100;
                        player.debuffOnLevelGap = -1 * Math.min(maxDebuffOnLevelGap, 3 * levelPercent);
                        console.log("player " + player.hrid + " debuff on level gap: " + player.debuffOnLevelGap * 100 + "% for " + (maxPlayerCombatLevel / player.combatLevel));
                    }
                    else {
                        player.debuffOnLevelGap = 0;
                    }
                }

                const simulationTimeLimit = (jsonData.simulationTimeLimit || 24) * ONE_HOUR;
                const simName = jsonData.name || `Json ${key}`;
                const zoneHrid = jsonData.zone;
                if (zoneHrid === "all") {
                    let targetHrids = {};

                    if (simAllZonesToggle.checked) {
                        Object.values(actionDetailMap)
                            .filter(a => isPlanetZone(a))
                            .forEach(a => { targetHrids[a.hrid] = a; });
                    }

                    let simHrids = Object.values(targetHrids)
                        .sort((a, b) => a.sortIndex - b.sortIndex)
                        .map(action => {
                            let result = [];
                            for (let difficultyTier = 0; difficultyTier <= action.maxDifficulty; difficultyTier++) {
                                result.push({ zoneHrid: action.hrid, difficultyTier: difficultyTier });
                            }
                            return result;
                        })
                        .flat();

                    let workerMessage = {
                        simulationName: simName,
                        type: "start_simulation_all_zones",
                        workerId: Math.floor(Math.random() * 1e9).toString(),
                        players: playersToSim,
                        zones: simHrids,
                        simulationTimeLimit: simulationTimeLimit,
                        extra : extra
                    };
                    const worker = new Worker(new URL("worker.js", import.meta.url)); 
                    worker.onmessage = mainWorkerOnMessage;
                    worker.postMessage(workerMessage);
                    customAlert("Simulation task Created", "info")
                    workerPool.push({
                        workerId: workerMessage.workerId,
                        worker: worker,
                    });
                } else {
                    let difficultyTier = jsonData.difficultyTier || 0;
                    let workerMessage = {
                        simulationName: simName,
                        type: "start_simulation",
                        workerId: Math.floor(Math.random() * 1e9).toString(),
                        players: playersToSim,
                        zone: { zoneHrid: zoneHrid, difficultyTier: difficultyTier },
                        simulationTimeLimit: simulationTimeLimit,
                        extra : extra
                    };
                    const worker = new Worker(new URL("worker.js", import.meta.url)); 
                    worker.onmessage = mainWorkerOnMessage;
                    worker.postMessage(workerMessage);
                    customAlert("Simulation task Created", "info")
                    workerPool.push({
                        workerId: workerMessage.workerId,
                        worker: worker,
                    });
                }
            }
        } catch (error) {
            // alert("Error parsing JSON file: " + error.message);
            customAlert("Error parsing JSON file: " + error.message, "danger");
        }
    }
    reader.readAsText(file);
});


// #endregion

// #region WipeEvents

function renderWipeEvents(simResult) {
    const selector = document.getElementById('wipeEventSelector');
    const logsContainer = document.getElementById('wipeLogsContainer');
    const waveBadge = document.getElementById('wipeWaveBadge');
    const timeInfo = document.getElementById('wipeTimeInfo');

    selector.innerHTML = '';
    logsContainer.innerHTML = '';

    if (!simResult.wipeEvents || simResult.wipeEvents.length === 0) {
        selector.innerHTML = `<option value="-1" data-i18n="common:noWipeEvents">No Wipe Events</option>`;
        logsContainer.innerHTML = `<div class="text-center py-4" data-i18n="common:noWipeEventsDetected">No Wipe Events Detected</div>`;
        waveBadge.textContent = '';
        timeInfo.textContent = '';
        return;
    }

    simResult.wipeEvents.forEach((event, index) => {
        const wave = event.wave || '?';
        // const time = (event.simulationTime / 1e9).toFixed(2);
        // const timestamp = new Date(event.timestamp).toLocaleTimeString();

        const option = document.createElement('option');
        option.value = index;
        option.textContent = `#${index + 1} - 波次: ${wave}`;
        selector.appendChild(option);
    });

    selector.value = 0;
    renderSelectedWipeEvent(0, simResult);

    // Set, not added: the list is filled again at every shown result, and an added listener would keep each older one.
    selector.onchange = () => renderSelectedWipeEvent(selector.value, simResult);
}

// 渲染选中的团灭事件
function renderSelectedWipeEvent(index, simResult) {
    const logsContainer = document.getElementById('wipeLogsContainer');
    const waveBadge = document.getElementById('wipeWaveBadge');
    const timeInfo = document.getElementById('wipeTimeInfo');

    logsContainer.innerHTML = '';

    if (index < 0 || index >= simResult.wipeEvents.length) {
        logsContainer.innerHTML = `<div class="text-center py-4" data-i18n="common:noWipeEvents">No Wipe Events</div>`;
        waveBadge.textContent = '';
        timeInfo.textContent = '';
        return;
    }

    const wipeEvent = simResult.wipeEvents[index];
    const wave = wipeEvent.wave || '?';
    const time = (wipeEvent.simulationTime / 1e9).toFixed(2);
    const timestamp = new Date(wipeEvent.timestamp).toLocaleString();

    waveBadge.textContent = `波次: ${wave}`;
    timeInfo.textContent = `模拟时间: ${time}s | 记录时间: ${timestamp}`;

    const logsByTime = groupLogsByTime(wipeEvent.logs);

    const baseTime = logsByTime.length > 0 ? logsByTime[0].time : 0;

    logsByTime.forEach(group => {
        const timeGroupElement = document.createElement('div');
        timeGroupElement.className = 'log-time-group';

        const relativeTime = (group.time - baseTime) / 1e9;

        // 时间标题
        const timeHeader = document.createElement('div');
        timeHeader.className = 'log-time-header';
        timeHeader.textContent = `[${relativeTime.toFixed(2)}s] [Wave#${group.wave}]`;
        timeGroupElement.appendChild(timeHeader);

        // 事件列表
        const eventsList = document.createElement('div');
        eventsList.className = 'log-events';

        const damagedPlayers = new Set();

        group.logs.forEach(log => {
            const eventElement = document.createElement('div');
            eventElement.className = 'log-event';

            damagedPlayers.add(log.target);

            const sourceSpan = document.createElement('span');
            sourceSpan.className = 'log-source';
            if (log.ability === "damageOverTime") {
                sourceSpan.textContent = log.target;
            } else if(log.source == 'UNKNOWN_SOURCE') {
                sourceSpan.textContent = 'UNKNOWN';
            } else {
                sourceSpan.setAttribute('data-i18n', `monsterNames.${log.source}`);
                sourceSpan.textContent = log.source;
            }

            const castSpan = document.createElement('span');
            castSpan.className = 'log-cast';
            castSpan.setAttribute('data-i18n', `common:cast`);
            castSpan.textContent = ' cast ';

            const abilitySpan = document.createElement('span');
            abilitySpan.className = 'log-ability';
            if (log.ability === "autoAttack") {
                abilitySpan.setAttribute('data-i18n', 'combatUnit.autoAttack');
                abilitySpan.textContent = 'Auto Attack';
            } else if (log.ability === "physicalThorns") {
                abilitySpan.setAttribute('data-i18n', `combatStats.physicalThorns`);
                abilitySpan.textContent = 'Physical Thorns';
            } else if (log.ability === "elementalThorns") {
                abilitySpan.setAttribute('data-i18n', `combatStats.elementalThorns`);
                abilitySpan.textContent = 'Elemental Thorns';
            } else if (log.ability === "retaliation") {
                abilitySpan.setAttribute('data-i18n', `combatStats.retaliation`);
                abilitySpan.textContent = 'Retaliation';
            } else if (log.ability === "damageOverTime") {
                abilitySpan.setAttribute('data-i18n', `common:simulationResults.damageOverTime`);
                abilitySpan.textContent = 'Damage Over Time';
            } else {
                abilitySpan.setAttribute('data-i18n', `abilityNames.${log.ability}`);
                abilitySpan.textContent = log.ability;
            }

            const toSpan = document.createElement('span');
            toSpan.className = 'log-to';
            toSpan.setAttribute('data-i18n', `common:to`);
            toSpan.textContent = ' to ';

            const targetSpan = document.createElement('span');
            targetSpan.className = 'log-target';
            targetSpan.textContent = log.target;

            const dealDamageSpan = document.createElement('span');
            dealDamageSpan.className = 'log-deal-damage';
            dealDamageSpan.setAttribute('data-i18n', `common:dealDamage`);
            dealDamageSpan.textContent = ' deal damage ';

            const damageDoneSpan = document.createElement('span');
            damageDoneSpan.className = 'log-damage-done';
            damageDoneSpan.textContent = log.damage;
            if (log.isCrit) {
                damageDoneSpan.style.fontWeight = 'bold';
                damageDoneSpan.textContent += '!!!';
            }

            eventElement.appendChild(sourceSpan);
            eventElement.appendChild(castSpan);
            eventElement.appendChild(abilitySpan);
            eventElement.appendChild(toSpan);
            eventElement.appendChild(targetSpan);
            eventElement.appendChild(dealDamageSpan);
            eventElement.appendChild(damageDoneSpan);
            eventElement.appendChild(document.createTextNode(` , HP ${log.beforeHp} → ${log.afterHp}`));

            eventsList.appendChild(eventElement);
        });

        timeGroupElement.appendChild(eventsList);

        const lastLog = group.logs[group.logs.length - 1];
        const playersHpElement = document.createElement('div');

        const playerHpTitle = document.createElement('span');
        playerHpTitle.className = 'log-players-hp';
        playerHpTitle.setAttribute('data-i18n', `common:playersHp`);
        playerHpTitle.textContent = 'Players HP: ';
        playersHpElement.appendChild(playerHpTitle);

        lastLog.playersHp.forEach((player, idx) => {
            const playerElement = document.createElement('span');
            playerElement.className = 'log-player-hp';
            playerElement.textContent = `${player.hrid}: ${player.current}/${player.max}`;

            if (player.current <= 0) {
                playerElement.style.color = darkModeToggle.checked ? '#FF6347' : '#CC0000';
            } else if (damagedPlayers.has(player.hrid)) {
                playerElement.style.color = darkModeToggle.checked ? '#00BFFF' : '#007BFF';
            }

            if (idx > 0) {
                playersHpElement.appendChild(document.createTextNode(' | '));
            }
            playersHpElement.appendChild(playerElement);
        });
        const spacer = document.createElement('div');
        spacer.style.height = '15px';
        logsContainer.appendChild(spacer);
        timeGroupElement.appendChild(playersHpElement);
        logsContainer.appendChild(timeGroupElement);
    });

    // 更新汉化
    updateContent()
}

// 按时间分组日志
function groupLogsByTime(logs) {
    const groups = [];
    let currentGroup = null;

    logs.forEach(log => {
        if (!currentGroup || currentGroup.time !== log.time) {
            currentGroup = {
                time: log.time,
                wave: log.wave,
                logs: [log]
            };
            groups.push(currentGroup);
        } else {
            currentGroup.logs.push(log);
        }
    });

    groups.forEach(group => {
        let hpMap = {};
        if (group.logs.length > 0) {
            group.logs[0].playersHp.forEach(p => {
                hpMap[p.hrid] = { current: p.current, max: p.max };
            });
        }
        group.logs.forEach(log => {
            if (hpMap[log.target]) {
                hpMap[log.target].current = log.afterHp;
            }
        });
        group.logs.forEach(log => {
            log.playersHp = Object.entries(hpMap).map(([hrid, val]) => ({
                hrid,
                current: val.current,
                max: val.max
            }));
        });
    });

    return groups;
}

// #endregion


// #region Equipment Sets

function initEquipmentSetsModal() {
    let equipmentSetsModal = document.getElementById("equipmentSetsModal");
    equipmentSetsModal.addEventListener("show.bs.modal", equipmentSetsModalShownHandler);

    let equipmentSetNameInput = document.getElementById("inputEquipmentSetName");
    equipmentSetNameInput.addEventListener("input", (event) => equipmentSetNameChangedHandler(event));

    let createEquipmentSetButton = document.getElementById("buttonCreateNewEquipmentSet");
    createEquipmentSetButton.addEventListener("click", createNewEquipmentSetHandler);
}

function equipmentSetsModalShownHandler() {
    resetNewEquipmentSetControls();
    updateEquipmentSetList();
}

function resetNewEquipmentSetControls() {
    let equipmentSetNameInput = document.getElementById("inputEquipmentSetName");
    equipmentSetNameInput.value = "";

    let createEquipmentSetButton = document.getElementById("buttonCreateNewEquipmentSet");
    createEquipmentSetButton.disabled = true;
}

function updateEquipmentSetList() {
    let newChildren = [];
    let equipmentSets = loadEquipmentSets();

    for (const equipmentSetName of Object.keys(equipmentSets)) {
        let row = createElement("div", "row mb-2");

        let nameCol = createElement("div", "col align-self-center", equipmentSetName);
        row.appendChild(nameCol);

        let loadButtonCol = createElement("div", "col-md-auto");
        let loadButton = createElement("button", "btn btn-primary", "Load");
        loadButton.setAttribute("data-i18n", "common:controls.load");
        loadButton.setAttribute("type", "button");
        loadButton.addEventListener("click", (_) => loadEquipmentSetHandler(equipmentSetName));
        loadButtonCol.appendChild(loadButton);
        row.appendChild(loadButtonCol);

        let saveButtonCol = createElement("div", "col-md-auto");
        let saveButton = createElement("button", "btn btn-primary", "Save");
        saveButton.setAttribute("data-i18n", "common:controls.save");
        saveButton.setAttribute("type", "button");
        saveButton.addEventListener("click", (_) => updateEquipmentSetHandler(equipmentSetName));
        saveButtonCol.appendChild(saveButton);
        row.appendChild(saveButtonCol);

        let deleteButtonCol = createElement("div", "col-md-auto");
        let deleteButton = createElement("button", "btn btn-danger", "Delete");
        deleteButton.setAttribute("data-i18n", "common:controls.delete");
        deleteButton.setAttribute("type", "button");
        deleteButton.addEventListener("click", (_) => deleteEquipmentSetHandler(equipmentSetName));
        deleteButtonCol.appendChild(deleteButton);
        row.appendChild(deleteButtonCol);

        newChildren.push(row);
    }

    let equipmentSetList = document.getElementById("equipmentSetList");
    equipmentSetList.replaceChildren(...newChildren);

    updateContent();
}

function equipmentSetNameChangedHandler(event) {
    let invalid = false;

    if (event.target.value.length == 0) {
        invalid = true;
    }

    let equipmentSets = loadEquipmentSets();
    if (equipmentSets[event.target.value]) {
        invalid = true;
    }

    let createEquipmentSetButton = document.getElementById("buttonCreateNewEquipmentSet");
    createEquipmentSetButton.disabled = invalid;
}

function createNewEquipmentSetHandler() {
    let equipmentSetNameInput = document.getElementById("inputEquipmentSetName");
    let equipmentSetName = equipmentSetNameInput.value;

    let equipmentSet = getEquipmentSetFromUI();
    let equipmentSets = loadEquipmentSets();
    equipmentSets[equipmentSetName] = equipmentSet;
    saveEquipmentSets(equipmentSets);

    resetNewEquipmentSetControls();
    updateEquipmentSetList();
}

function loadEquipmentSetHandler(name) {
    let equipmentSets = loadEquipmentSets();
    loadEquipmentSetIntoUI(equipmentSets[name]);
}

function updateEquipmentSetHandler(name) {
    let equipmentSet = getEquipmentSetFromUI();
    let equipmentSets = loadEquipmentSets();
    equipmentSets[name] = equipmentSet;
    saveEquipmentSets(equipmentSets);
}

function deleteEquipmentSetHandler(name) {
    let equipmentSets = loadEquipmentSets();
    delete equipmentSets[name];
    saveEquipmentSets(equipmentSets);

    updateEquipmentSetList();
}

function loadEquipmentSets() {
    return JSON.parse(renameOldItems(localStorage.getItem("equipmentSets"))) ?? {};
}

function saveEquipmentSets(equipmentSets) {
    localStorage.setItem("equipmentSets", JSON.stringify(equipmentSets));
}

function getEquipmentSetFromUI() {
    let equipmentSet = {
        levels: {},
        equipment: {},
        food: {},
        drinks: {},
        abilities: {},
        triggerMap: {},
        houseRooms: {},
        labyrinth: {},
        guildBuffs: {},
        achievements: {},
    };

    ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"].forEach((skill) => {
        let levelInput = document.getElementById("inputLevel_" + skill);
        equipmentSet.levels[skill] = Number(levelInput.value);
    });

    ["head", "body", "legs", "feet", "hands", "weapon", "off_hand", "pouch", "neck", "earrings", "ring", "back", "belt", "charm"].forEach((type) => {
        let equipmentSelect = document.getElementById("selectEquipment_" + type);
        let enhancementLevelInput = document.getElementById("inputEquipmentEnhancementLevel_" + type);

        equipmentSet.equipment[type] = {
            equipment: equipmentSelect.value,
            enhancementLevel: Number(enhancementLevelInput.value),
        };
    });

    for (let i = 0; i < 3; i++) {
        let foodSelect = document.getElementById("selectFood_" + i);
        equipmentSet.food[i] = foodSelect.value;
    }

    for (let i = 0; i < 3; i++) {
        let drinkSelect = document.getElementById("selectDrink_" + i);
        equipmentSet.drinks[i] = drinkSelect.value;
    }

    for (let i = 0; i < 5; i++) {
        let abilitySelect = document.getElementById("selectAbility_" + i);
        let abilityLevelInput = document.getElementById("inputAbilityLevel_" + i);
        equipmentSet.abilities[i] = {
            ability: abilitySelect.value,
            level: Number(abilityLevelInput.value),
        };
    }

    equipmentSet.triggerMap = triggerMap;

    equipmentSet.houseRooms = player.houseRooms;
    equipmentSet.labyrinth = convertLabyrinthUpgradesToExport(player.labyrinthUpgrades);
    equipmentSet.guildBuffs = player.guildBuffs;
    equipmentSet.achievements = player.achievements;
    equipmentSet.talismans = player.talismans ?? null; // null: saved with none; a set saved before this field has no key

    return equipmentSet;
}

function fixTriggerMap(triggerMap) {
    let delKeys = []
    for (const key of Object.keys(triggerMap)) {
        let err = false;
        if (null == triggerMap[key]) {
            triggerMap[key] = [];
        }
        for (const trigger of triggerMap[key]) {
            if (!combatTriggerConditionDetailMap[trigger.conditionHrid]) {
                err = true;
                break;
            }
        }
        if (err) {
            delKeys.push(key);
        }
    }
    for (const key of delKeys) {
        delete triggerMap[key];
    }
}

function loadEquipmentSetIntoUI(equipmentSet) {
    ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"].forEach((skill) => {
        let levelInput = document.getElementById("inputLevel_" + skill);
        if (skill == "melee" && !equipmentSet.levels["meleeLevel"] && equipmentSet.levels["powerLevel"]) {
            equipmentSet.levels["meleeLevel"] = equipmentSet.levels["powerLevel"];
        }
        levelInput.value = equipmentSet.levels[skill] ?? 1;
    });

    ["head", "body", "legs", "feet", "hands", "weapon", "off_hand", "pouch", "neck", "earrings", "ring", "back", "belt", "charm"].forEach((type) => {
        let equipmentSelect = document.getElementById("selectEquipment_" + type);
        let enhancementLevelInput = document.getElementById("inputEquipmentEnhancementLevel_" + type);

        let currentEquipment = equipmentSet.equipment[type];
        if (currentEquipment !== undefined) {
            equipmentSelect.value = currentEquipment.equipment;
            enhancementLevelInput.value = currentEquipment.enhancementLevel;
        } else {
            equipmentSelect.value = "";
            enhancementLevelInput.value = 0;
        }
    });

    for (let i = 0; i < 3; i++) {
        let foodSelect = document.getElementById("selectFood_" + i);
        foodSelect.value = equipmentSet.food[i];
    }

    for (let i = 0; i < 3; i++) {
        let drinkSelect = document.getElementById("selectDrink_" + i);
        drinkSelect.value = equipmentSet.drinks[i].replace("power", "melee");
    }

    let hasSpecial = false;
    if (equipmentSet.abilities && Object.keys(equipmentSet.abilities).length == 5) {
        hasSpecial = true;
    }

    for (let i = 0; i < (hasSpecial ? 5 : 4); i++) {
        let abilitySlot = hasSpecial ? i : (i + 1);
        let abilitySelect = document.getElementById("selectAbility_" + abilitySlot);
        let abilityLevelInput = document.getElementById("inputAbilityLevel_" + abilitySlot);

        if (hasSpecial && i == 0 && (
            equipmentSet.abilities[i].ability == "/abilities/aqua_aura" ||
            equipmentSet.abilities[i].ability == "/abilities/flame_aura" ||
            equipmentSet.abilities[i].ability == "/abilities/sylvan_aura"
        )
        ) {
            equipmentSet.abilities[i].ability = "/abilities/mystic_aura";
        }

        if (equipmentSet.abilities[i].ability == "/abilities/arcane_reflection") {
            equipmentSet.abilities[i].ability = "/abilities/retribution";
        }

        abilitySelect.value = equipmentSet.abilities[i].ability;
        abilityLevelInput.value = equipmentSet.abilities[i].level;
    }

    triggerMap = equipmentSet.triggerMap;
    fixTriggerMap(triggerMap);

    applyHouseRoomsToState(equipmentSet.houseRooms);

    applyLabyrinthUpgradesToState(equipmentSet.labyrinth);
    applyGuildBuffsToState(getImportedGuildBuffs(equipmentSet));

    if (equipmentSet.achievements) {
        for (const achievement in equipmentSet.achievements) {
            const field = document.querySelector('[data-achievement-hrid="' + achievement + '"]');
            if (!field) continue;
            if (equipmentSet.achievements[achievement]) {
                field.checked = true;
            } else {
                field.checked = false;
            }
            player.achievements[achievement] = field.checked;
        }
    } else {
        let achievements = Object.values(achievementDetailMap);
        for (const detail of Object.values(achievements)) {
            const field = document.querySelector('[data-achievement-hrid="' + detail.hrid + '"]');
            field.checked = false;
            player.achievements[detail.hrid] = false;
        }
    }
    refreshAchievementStatics();

    if (equipmentSet.talismans !== undefined) setPlayerTalismans(equipmentSet.talismans); // an older set leaves the ones on screen

    updateState();
    updateUI();

    updateContent();
}

// #endregion

// #region Error Handling

function initErrorHandling() {
    window.addEventListener("error", (event) => {
        showErrorModal(windowErrorReport(event));
    });

    let copyErrorButton = document.getElementById("buttonCopyError");
    copyErrorButton.addEventListener("click", (event) => {
        let errorInput = document.getElementById("inputError");
        navigator.clipboard.writeText(errorInput.value);
    });
}

// #region What-if window. A search runs in this page (src/whatif/pageApi.mjs), or in the local what-if runner at RUNNER_URL when one is connected (how it is reached: whatIfCheckRunner; the rules: src/whatif/runnerLink.mjs);
// the logic is in src/whatif/panel.mjs, the interface in docs/codebase/whatif-window.md. Every figure shown is the
// runner's or the result's own; the window computes none.
const WHATIF_DUNGEONS = dungeonsOf(actionDetailMap);
const whatIfT = (key, params) => i18next.t('common:whatIf.' + key, params);
const whatIf = { searchId: null, host: 'page', page: null, listTurn: 0, runnerOpen: false, state: null, watch: null, result: null, resultRunning: false, resultLoaded: false, earlier: [], partialVersion: 0, pressed: null, status: null, pending: null, sentKey: null, cutId: null, rounds: [], roundsFor: null, away: null, loadedId: null, roundsLoaded: null, charts: null, moreCharts: null, moreParts: new Map(), paidCol: undefined, rowsOpen: null, rows: null, rowNow: null, hotCand: null, picks: null, searchOff: null, budgets: {}, view: null, version: null, open: false, turn: 0, retry: null, asking: null, permission: null };
// whatIf.host: where the watched search runs, 'page' or 'runner'; it stays with that search when a runner connects or goes. whatIf.page: the page's own search (whatIfPage).
// whatIf.loadedId: the search whose report was put on show from "Earlier searches" (while whatIf.resultLoaded); whatIf.away: the watched search's own view meanwhile (whatIfAway).
// whatIf.picks: the window's player ticks (openTicks in panel.mjs), kept for the page load so a close and reopen forgets none. whatIf.budgets: the
// text typed in each player's budget box (by player name), kept the same way, also across an untick and a tick again; a box nobody typed in shows
// whatIfBudgetDefault (that player's kept liquid Coin, else empty). whatIf.searchOff: the names whose Search toggle is off (whatIfSearchOff).

// A row's chart and list (src/whatif/chartView.mjs, panel.mjs renderRounds, partRows.mjs). Every row of Search progress that ran opens its own: the row of the part on show (chartView.mjs
// shownCharts `now`) in #whatIfChips, #whatIfCharts and #whatIfRounds (together #whatIfOnShow), every other open one in blocks of its own, drawn by the same code; each stands right under its row, in the
// place the table keeps for it (whatIfSlot). Only a search with no rows, or a row that is not on screen, has them at the end of the window. whatIf.rowsOpen: null while the open row follows the search,
// or the Set of stages the player has open since a click; whatIf.rows: shownCharts' answer, which the rows' buttons and notes read.
// The history is the search's round records: the status' `rounds` while the search runs (kept in whatIf.rounds), GET /api/results/<id>/rounds for a finished or an earlier one; both go
// through buildHistory, so a finished search draws what the live one drew.
// The table row of the candidate the chart points at (hover or click) is marked; the table is drawn again every poll, so the id is kept and the mark put back after each draw.
function whatIfMarkHot(id) {
    whatIf.hotCand = id ?? null;
    for (const row of document.querySelectorAll('#whatIfRounds tr[data-cand], .whatif-chart-stage tr[data-cand]')) row.classList.toggle('whatif-hot', whatIf.hotCand !== null && row.dataset.cand === whatIf.hotCand);
}
function whatIfDrawCharts() {
    // The chart is a picture of the rounds: a fault in it is logged and never stops the status handling (the poll's catch reads any throw as "the runner is gone").
    try { whatIfDrawChartsNow(); } catch (err) { console.error('What-if chart:', err); whatIfDrawRounds(whatIfLive()); }
}
const whatIfLive = () => whatIf.state === 'running' && whatIf.status?.state === 'running' && !whatIf.resultLoaded; // an earlier search's chart is of no running one
// The progress of the search on show: an earlier search's own (its report carries it), else the watched one's. Its parts are the rows that can be opened.
const whatIfShownProgress = () => (whatIf.resultLoaded ? whatIf.result?.progress : whatIf.status?.progress) ?? null;
const whatIfHasRows = () => !!whatIfShownProgress()?.parts?.length;
function whatIfStageName(stage) {
    const part = whatIfShownProgress()?.parts?.find((r) => whatIfPartStage(r) === stage);
    return part ? whatIfRowLabel(part, whatIfT) : whatIfStageLabel(stage, whatIfT);
}
function whatIfChartHost(box, list) {
    return whatIfCreateCharts(box, {
        t: whatIfT, format: (v) => formatNumber(v), formatPayback: (days) => whatIfPaybackText(days, whatIfT, true), stageLabel: whatIfStageName,
        labelOf: (d) => (d.label ? whatIfLocalizeDesc(d.label, whatIfNames(), d.player ? [d.player] : [], d.player ?? null) : whatIfPartRowText(d, whatIfT, whatIfNames())),
        onPaidCol: (col) => { whatIf.paidCol = col; whatIfDrawCharts(); }, // kept for the page load, as the opened rows are
        onHover: (id) => whatIfMarkHot(id),
        onPick: (id) => { whatIfMarkHot(id); document.querySelector(list + ' tr.whatif-hot')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
    });
}
function whatIfDrawChartsNow() {
    const box = document.getElementById('whatIfCharts'), more = document.getElementById('whatIfMore');
    if (!box) return;
    const live = whatIfLive(), first = live && whatIf.round?.provisional === true ? whatIf.round : null, progress = live ? whatIf.status?.progress : null;
    if (!whatIf.charts) { whatIf.charts = whatIfChartHost(box, '#whatIfRounds'); whatIf.moreCharts = whatIfChartHost(more, '.whatif-chart-stage'); }
    // The stage that runs now: the progress' stage, unless its end mark (stageEnded) names it. An ended race stage stays the progress' stage through
    // what follows it under its name (its pick checks, the base runs of a search that picked nothing); its progress row reads Done, so its chart does too.
    const running = progress && progress.stageEnded !== progress.stage ? progress.stage ?? null : null;
    const history = whatIfBuildHistory(whatIf.rounds, { firstLook: first, paidCol: whatIf.paidCol, running }), endedByUser = (whatIf.result ?? whatIf.status?.partial)?.endedByUser;
    const rows = whatIfShownCharts(history, { part: live ? whatIfPartOnShow(whatIf.status) : null, open: whatIf.rowsOpen, all: !whatIfHasRows(), endedByUser,
        parts: (whatIfShownProgress()?.parts ?? []).map((r) => ({ stage: whatIfPartStage(r), state: r.state, tried: r.candidates !== 0 && !(r.skipped && r.round === 1) })) });
    const changed = JSON.stringify(rows) !== JSON.stringify(whatIf.rows);
    whatIf.rows = rows; whatIf.rowNow = rows.now ?? null;
    document.getElementById('whatIfProgress').dataset.openRows = whatIf.rowsOpen ? 'hand' : 'auto'; // whose the open rows are (the window's walk reads it)
    // The rows first (their buttons, notes and the places of the open ones), then what stands in those places: a chart is laid out where it stays.
    if (changed || rows.opened.some((stage) => !whatIfSlot(stage))) whatIfDrawProgress();
    const all = !whatIfHasRows(), ctx = { running, ended: whatIfEndedStages(history, { running, live, done: whatIf.resultLoaded ? whatIf.resultRunning === false : whatIf.state === 'done' }), flying: progress?.inFlight?.ids ?? [], endedByUser };
    // Its chips stand under its chart's title, as those of every other open row; over the box when it has no chart.
    const chips = document.getElementById('whatIfChips');
    whatIf.charts.update(history, { ...ctx, show: (stage) => rows.show(stage) && (all || whatIfOwnStage(stage) === rows.now), around: (stage) => (!all && stage === rows.now ? { before: chips } : null) });
    if (!box.contains(chips) || all) box.before(chips);
    whatIf.moreCharts.update(history, { ...ctx, show: (stage) => !all && rows.show(stage) && whatIfOwnStage(stage) !== rows.now, around: whatIfRowList, place: (stage) => whatIfSlot(whatIfOwnStage(stage)) });
    whatIfDrawRounds(live);
}
// The place under an open row of Search progress for its chart and list (panel.mjs openPart), or null.
const whatIfSlot = (stage) => [...document.querySelectorAll('[data-row-slot]')].find((e) => e.dataset.rowSlot === stage) ?? null;
// #whatIfOnShow in its row's place, or at the end of the window. Called after every redraw of the rows, which may have taken that place away with what stood in it; moved only when it is elsewhere.
function whatIfPlaceOnShow() {
    const home = (whatIf.rows?.opened.includes(whatIf.rowNow) && whatIfSlot(whatIf.rowNow)) || document.getElementById('whatIfAtEnd');
    if (whatIf.onShow.parentNode !== home) home.append(whatIf.onShow);
}
// The last finished round of a stage on show, a race over its budget groups with it.
const whatIfLastRound = (stage) => whatIf.rounds.filter((r) => !r.provisional && whatIfOwnStage(r.stage) === stage).pop() ?? null;
// What the list of a stage that no longer runs is drawn from: every pool as it last held a change.
const whatIfListOf = (stage) => whatIfListRound(whatIf.rounds, (s) => s === stage) ?? whatIfLastRound(stage);
const whatIfListHtml = (round) => (round.part ? whatIfRenderPartRows(round, whatIfT, whatIfNames(), whatIfStageName(round.stage)) : whatIfRenderRounds(round, whatIfT, whatIfNames(), whatIfShownProgress()?.parts?.find((r) => whatIfPartStage(r) === whatIfOwnStage(round.stage))?.simHours));
// An open row other than the one on show: its chips over its chart and its list under it. A race over budget groups is drawn with its stage, which carries the list.
function whatIfRowList(stage) {
    if (whatIfOwnStage(stage) !== stage) return null;
    let nodes = whatIf.moreParts.get(stage);
    if (!nodes) whatIf.moreParts.set(stage, nodes = { before: document.createElement('div'), after: document.createElement('div') });
    const round = whatIfLastRound(stage);
    nodes.after.dataset.rowList = stage;
    whatIfMorphInto(nodes.before, whatIfRenderRoundChips(round, whatIfT, false));
    whatIfMorphInto(nodes.after, round ? whatIfListHtml(whatIfListOf(stage)) : '');
    return nodes;
}
// A row opened or closed by hand. From then on the open rows are the player's own, until they are again what would be open by itself.
function whatIfToggleRow(stage) {
    const own = new Set(whatIf.rowsOpen ?? (whatIf.rowNow === null ? [] : [whatIf.rowNow]));
    if (!own.delete(stage)) own.add(stage);
    whatIf.rowsOpen = own.size === 1 && own.has(whatIf.rowNow) ? null : own;
    whatIfDrawCharts();
    if (whatIf.hotCand) whatIfMarkHot(whatIf.hotCand);
}

// The round records of a search the window did not watch run (an earlier search, or one finished before the window looked): fetched once per search id.
async function whatIfLoadRounds(id, host) {
    if (!id || whatIf.roundsLoaded === id) return;
    whatIf.roundsLoaded = id;
    try {
        const { ok, body } = await whatIfRequest(host, WHATIF_API.rounds(id));
        if (ok && Array.isArray(body) && whatIf.roundsLoaded === id) { whatIf.rounds = body; whatIfDrawCharts(); }
    } catch (err) { /* the runner is gone; the chart stays as it is */ }
}

// The page's player slots, one per real player tab; the current tab is saved first, so the slots hold what the screen
// shows. With onlySelected, the players whose Simulate toggle is on in the window (never the page's ticks).
function whatIfSlots(onlySelected) {
    savePreviousPlayer(currentPlayerTabId);
    const names = whatIfPlayerNames();
    const selected = new Set([...document.querySelectorAll('#whatIfPlayers .whatif-simulate:checked')].map((c) => c.value));
    const slots = [];
    for (let i = 1; i <= names.length; i++) {
        if (onlySelected && !selected.has(String(i))) continue;
        slots.push({ id: String(i), name: names[i - 1], json: playerDataMap[i] });
    }
    return slots;
}
// The slots as a search takes them: an item or ability the rules on show lack is an empty slot on every tab, as it is on the one on screen
// (src/setupInRules.mjs). whatIfSlots itself keeps them: Apply writes its slots back into the page.
const whatIfSearchSlots = (onlySelected) => whatIfSlots(onlySelected).map((s) => ({ ...s, json: setupInRules(s.json, itemDetailMap, abilityDetailMap) }));

// The names whose Search toggle is off (a Set): read from the browser's storage once, then the window's own; a name that is only a tab's ("Player 2") is
// kept for the page load and not stored (searchOffText). Every other player in the simulation is searched.
function whatIfSearchOff() {
    if (!whatIf.searchOff) {
        let text = null;
        try { text = localStorage.getItem(WHATIF_SEARCH_OFF_KEY); } catch (e) { /* storage blocked: every player is searched */ }
        whatIf.searchOff = new Set(whatIfParseSearchOff(text));
    }
    return whatIf.searchOff;
}
function whatIfSetSearched(name, on) {
    const off = whatIfSearchOff();
    if (on) off.delete(name); else off.add(name);
    try { localStorage.setItem(WHATIF_SEARCH_OFF_KEY, whatIfSearchOffText(off)); } catch (e) { /* storage full or blocked: kept for the page load */ }
}
// The slots the search tries changes on: their Simulate and Search toggles both on.
function whatIfSearchedSlots() { return whatIfSlots(true).filter((s) => !whatIfSearchOff().has(s.name)); }

// The state of each player's Search toggle: whether changes are searched for that player. Off and disabled while the player is not simulated; it comes
// back as it was with Simulate, since only a click on it changes what is remembered. Updated in place, so the toggle just clicked keeps the focus.
function whatIfDrawSearched() {
    const off = whatIfSearchOff(), names = whatIfPlayerNames();
    for (const [i, row] of document.querySelectorAll('#whatIfPlayers .whatif-player').entries()) {
        const search = row.querySelector('.whatif-search'), simulated = row.querySelector('.whatif-simulate').checked;
        search.dataset.player = names[i];
        search.disabled = !simulated;
        search.closest('.form-check').title = simulated ? '' : whatIfT('searchTickOff', { player: names[i] });
        search.checked = simulated && !off.has(search.dataset.player);
    }
}

// The notice above Start: the searched players with no learned-ability list, for whom the search tries no other ability (noAbilityList), or, with the
// Ability loadout box, tries them all at an upper cost (loadoutPanel.mjs noList). Hidden while a search runs (whatIfShowNotice), since it is about the next one.
function whatIfDrawNoAbilities() {
    const box = document.getElementById('whatIfNoAbilities');
    const searched = whatIfSearchedSlots().map((s) => ({ name: s.name, kept: whatIfKeptExport(s.name) })), loadout = whatIfLeverShown('loadout', whatIfAt());
    const names = loadout ? whatIfNoLoadoutList(searched, document.getElementById('whatIfLever_loadout')?.checked) : whatIfNoAbilityList(searched, document.getElementById('whatIfLever_abilities'));
    const [before, after] = whatIfT(loadout ? 'loadout.noList' : 'noAbilities', { players: '|' }).split('|'), who = document.createElement('b');
    who.textContent = names.join(', ');
    box.replaceChildren(...(names.length ? [before, who, after] : []));
    whatIfShowNotice();
}
function whatIfShowNotice() {
    const box = document.getElementById('whatIfNoAbilities'), busy = whatIf.state === 'running' || !!whatIf.pending || whatIfPlacesBusy();
    box.hidden = !box.childNodes.length || busy;
    // A goal only a dungeon has, with Places ticked: Start would refuse it, and this says so before it is pressed.
    document.getElementById('whatIfPlacesGoal').hidden = busy || !whatIfPlacesOn() || !isDungeonGoal(document.getElementById('selectWhatIfGoal').value);
}

// The name each player tab is shown under in the window and in the search: the character name the slot's import carried
// (its `name`), else the tab's own text. A name two slots share, or an empty one, falls back to the tab's text.
function whatIfPlayerNames() {
    const tabs = [...document.querySelectorAll('#playerTab .nav-link')];
    return shownNames(tabs.map((_, i) => playerDataMap[i + 1]), tabs.map((tab) => tab.textContent));
}

// The window's own choices: a tick box per player tab, and a zone and a tier selector built from the page's. The ticks are the window's
// own (whatIf.picks), whatever the page's ticks: when the window opens (fromPage) they come from openTicks (panel.mjs): on the page load's
// first open every player whose slot holds a character (slotHasData: an import or a setup made by hand), or the first player when none does,
// on a later open the ticks as the window was left plus a player whose slot came to hold a character since. The zone and tier go both ways:
// copied from the page when the window opens, and a change of either in the window sets the page's at once (initWhatIf), so a reopen shows
// what was left. Otherwise (a language change) only the names are redrawn and the window's own picks are kept. Nothing here writes to the page.
function whatIfRenderChoices(fromPage) {
    const tabs = [...document.querySelectorAll('#playerTab .nav-link')];
    savePreviousPlayer(currentPlayerTabId);
    const shownNames = whatIfPlayerNames();
    const players = document.getElementById('whatIfPlayers');
    if (fromPage || !whatIf.picks) whatIf.picks = whatIfOpenTicks(tabs.map((_, i) => whatIfSlotHasData(playerDataMap[i + 1])), whatIf.picks);
    const ticked = new Set(whatIf.picks.ticked);
    players.replaceChildren();
    // One line per player: the name (a long one is cut with an ellipsis, its title holds the whole name), then the two toggles.
    const toggle = (kind, id, text, says) => {
        const box = document.createElement('div'), input = document.createElement('input'), label = document.createElement('label');
        box.className = 'form-check form-switch';
        Object.assign(input, { type: 'checkbox', className: 'form-check-input whatif-' + kind, id });
        input.setAttribute('role', 'switch');
        input.setAttribute('aria-label', says);
        label.className = 'form-check-label';
        label.htmlFor = id;
        label.textContent = text;
        box.append(input, label);
        return { box, input };
    };
    tabs.forEach((tab, index) => {
        const n = index + 1, player = shownNames[index], row = document.createElement('div'), name = document.createElement('span');
        row.className = 'whatif-player';
        name.className = 'whatif-player-name';
        name.textContent = name.title = player;
        const simulate = toggle('simulate', 'whatIfPlayer_' + n, whatIfT('simulateTick'), whatIfT('simulateTickFor', { player }));
        simulate.input.value = String(n);
        simulate.input.checked = ticked.has(simulate.input.value);
        const search = toggle('search', 'whatIfSearch_' + n, whatIfT('searchTick'), whatIfT('searchTickFor', { player }));
        row.append(name, simulate.box, search.box);
        players.append(row);
    });
    whatIfDrawSearched();
    const copySelect = (id, pageId) => {
        const select = document.getElementById(id);
        const keep = fromPage ? document.getElementById(pageId).value : select.value;
        // An option keeps the page's data-i18n key, so the page's own language switch (which localizes after the
        // languageChanged event) renames it too.
        select.replaceChildren(...[...document.getElementById(pageId).options].map((o) => {
            const copy = new Option(o.textContent, o.value);
            if (o.dataset.i18n) copy.dataset.i18n = o.dataset.i18n;
            return copy;
        }));
        select.value = keep;
    };
    whatIfFillZones(WHATIF_DUNGEONS, fromPage ? whatIfPageZone() : document.getElementById('selectWhatIfZone').value);
    applyPlanetsOnly(document.getElementById('selectWhatIfZone'));
    copySelect('selectWhatIfTier', 'selectDifficulty');
}

// The kept character export of a player (browser storage, one key per player name), or null.
function whatIfKeptExport(name) {
    try { const text = localStorage.getItem(whatIfExportKey(name)); return text ? JSON.parse(text) : null; } catch (e) { return null; }
}

// Keeps one player's character export under the player's name (browser storage), then redraws the marks and the ticks that need it.
// A party import ends here (whatIfKeepImportedExports). `data`: the export object; a valid one replaces the kept one, a bad one is not kept.
// One with the Coin alone (its lists switched off in the tracker) leaves the kept lists as they are.
function whatIfKeepExport(name, data) {
    const listed = ['inventory', 'learnedAbilities', 'talismanInventory'].some((k) => Array.isArray(data?.[k]));
    const parsed = whatIfParseExport(JSON.stringify(listed ? data : { ...whatIfKeptExport(name), ...data }));
    if (parsed.ok) {
        try { localStorage.setItem(whatIfExportKey(name), JSON.stringify(parsed.data)); } catch (e) { /* storage full or blocked: the mark below says none */ }
    }
    whatIfShowExportStatus();
    whatIfFillBudgetDefaults();
    whatIfApplyExportLevers();
}

// A box nobody typed in follows its default (a kept export that came while the window shows it); a typed one is never touched.
function whatIfFillBudgetDefaults() {
    for (const input of document.querySelectorAll('#whatIfBudgets input[data-player]')) {
        if (whatIf.budgets[input.dataset.player] === undefined) { input.value = whatIfBudgetDefault(whatIfKeptExport(input.dataset.player)); whatIfMarkBudget(input); }
        whatIfShowNoCoin(input.dataset.player);
    }
}
function whatIfShowNoCoin(name) {
    const note = document.querySelector(`#whatIfBudgets [data-no-coin="${CSS.escape(name)}"]`);
    if (note) note.hidden = whatIf.budgets[name] !== undefined || !whatIfNoCoinHeld(whatIfKeptExport(name));
}

// Each player's mark under the budget: where the owned items and abilities come from (that player's kept export).
function whatIfShowExportStatus() {
    for (const mark of document.querySelectorAll('#whatIfBudgets [data-export-status]')) {
        mark.textContent = whatIfExportStatus(whatIfKeptExport(mark.dataset.exportStatus), whatIfT);
        mark.title = mark.textContent;
    }
}

// Shown while no player is ticked in the window, or none of them is searched; cleared again once one is (only its own texts).
function whatIfCheckPlayers() {
    const none = !document.querySelector('#whatIfPlayers .whatif-simulate:checked') ? 'noPlayers' : !whatIfSearchedSlots().length ? 'noSearched' : null;
    if (none) whatIfMessage(whatIfSaid(none));
    else if (['noPlayers', 'noSearched'].includes(whatIf.message?.key)) whatIfMessage('');
}

// The page's own search, its code loaded at the first use. A load that fails (no network, or a new release took this page's files away) is tried again at the next use.
function whatIfPage() { return whatIf.page ??= import('./whatif/pageApi.mjs').then((m) => m.createPageApi()).catch((err) => { whatIf.page = null; throw err; }); }

// The one request to a search's host: 'page' (this page's own search) or 'runner'. It throws when the page's search cannot be loaded, or the runner does not
// answer (within RUNNER_TIMEOUT_MS, unless `options` brings its own signal); a body that is not JSON reads {}.
async function whatIfRequest(host, url, options) {
    if (host === 'page') return (await whatIfPage()).request(url, options);
    const response = await fetch(RUNNER_URL + url, { signal: AbortSignal.timeout(RUNNER_TIMEOUT_MS), ...options, targetAddressSpace: 'loopback' });
    const body = await response.json().catch((err) => { if (err?.name !== 'SyntaxError') throw err; return {}; });
    return { ok: response.ok, body };
}
// A poll's request that timed out (the PC is busy with the search) is asked again; only a refused one reads as "the runner is gone".
const whatIfTimedOut = (err) => err?.name === 'TimeoutError';

// The window's message line: '' (none), a text as it came (the runner's own error) or a window string (whatIfSaid: its key and params),
// kept so that a language change words it again (whatIfDrawMessage).
const whatIfSaid = (key, params) => ({ key, params });
// What a request to `host` that threw, and a refusal, say.
const whatIfGone = (host) => whatIfSaid(host === 'page' ? 'pageFailed' : whatIf.pl.following && whatIf.pl.status?.state === 'running' ? 'places.gone' : 'runnerGone');
const whatIfRefusal = (body) => (body.otherTab ? whatIfSaid('otherTab') : body.storeFull ? whatIfSaid('storeFull') : body.error || whatIfSaid('runnerError'));
function whatIfMessage(message) { whatIf.message = message || ''; whatIfDrawMessage(); }
function whatIfDrawMessage() {
    const m = whatIf.message;
    document.getElementById('whatIfMessage').textContent = m && typeof m === 'object' ? whatIfT(m.key, m.params) : m || '';
}

// A budget is a number of coin: parseNumber's reading, rounded to a whole coin; an empty field is 0 (the search reads 0 as no limit);
// null when not readable (the field is then marked invalid).
function whatIfBudgetValue(input) {
    if (input.value.trim() === '') return 0;
    const value = parseNumber(input.value);
    return value === null || Number.isNaN(value) ? null : Math.round(value);
}
function whatIfMarkBudget(input) {
    input.classList.toggle('is-invalid', whatIfBudgetValue(input) === null);
}

function whatIfRenderSetup() {
    whatIfDrawSearched();
    const budgets = document.getElementById('whatIfBudgets');
    budgets.replaceChildren();
    for (const slot of whatIfSearchedSlots()) {
        // One cell per searched player, side by side: name, budget, the mark saying where owned items and abilities come from.
        const player = document.createElement('div');
        player.className = 'whatif-pcell';
        const label = document.createElement('span');
        label.className = 'whatif-pname';
        label.textContent = slot.name;
        label.title = slot.name;
        const input = document.createElement('input');
        // A text field, not a number one: the budget takes what the page writes ("1 500 k", "1,500,000", "1.5M"); parseNumber reads it and the text stays as typed.
        input.type = 'text';
        input.inputMode = 'decimal';
        input.autocomplete = 'off';
        input.className = 'form-control form-control-sm';
        input.dataset.player = slot.name;
        input.value = whatIf.budgets[slot.name] ?? whatIfBudgetDefault(whatIfKeptExport(slot.name));
        input.placeholder = whatIfT('budgetPlaceholder');
        input.addEventListener('input', () => { whatIf.budgets[slot.name] = input.value; whatIfMarkBudget(input); whatIfShowNoCoin(slot.name); });
        // Under the box and its mark, while nobody typed in the box: the tracker shows no Coin held (a kept coin of 0; the box stays empty, no limit).
        const noCoin = document.createElement('span');
        noCoin.className = 'small whatif-dim whatif-nocoin';
        noCoin.dataset.noCoin = slot.name;
        noCoin.textContent = whatIfT('noCoinHeld');
        const status = document.createElement('span');
        status.className = 'whatif-chip whatif-pstatus';
        status.dataset.exportStatus = slot.name;
        player.append(label, input, status, noCoin);
        noCoin.hidden = whatIf.budgets[slot.name] !== undefined || !whatIfNoCoinHeld(whatIfKeptExport(slot.name));
        budgets.append(player);
    }
    whatIfShowExportStatus();
    const levers = document.getElementById('whatIfLevers');
    // The boxes that needed the export and were off before this redraw (all of them on the first draw): they come back ticked once one is there.
    const prevDisabled = new Set(WHATIF_EXPORT_LEVERS.filter((id) => { const old = document.getElementById('whatIfLever_' + id); return !old || old.disabled; }));
    const checked = levers.childElementCount ? new Set([...levers.querySelectorAll('input:checked')].map((i) => i.value)) : new Set(WHATIF_LEVERS.filter((l) => l.def).map((l) => l.id));
    levers.replaceChildren();
    // Places is a tick like the others, but no kind of change: it says where to search (whatIfDrawPlacesTick draws its state).
    for (const lever of [...WHATIF_LEVERS, { id: 'places' }]) {
        const row = document.createElement('div');
        row.className = 'form-check';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'form-check-input';
        input.id = 'whatIfLever_' + lever.id;
        input.value = lever.id;
        input.checked = checked.has(lever.id);
        const label = document.createElement('label');
        label.className = 'form-check-label';
        label.htmlFor = input.id;
        // A short bold label; its sentence is the help mark's (hover and keyboard focus); a tick that is off for want of an export shows "needs export" (CSS, from data-off).
        const name = document.createElement('b');
        name.textContent = whatIfT('lever.' + lever.id + '.name');
        label.append(name);
        const helpMark = document.createElement('span');
        helpMark.className = 'whatif-help';
        helpMark.tabIndex = 0;
        helpMark.dataset.tip = whatIfT('lever.' + lever.id + '.desc', { n: WHATIF_SEARCHED_PLACES });
        helpMark.textContent = '?';
        row.dataset.off = whatIfT(lever.id === 'places' ? 'places.needsRunnerBadge' : 'needsExport');
        row.append(input, label, helpMark);
        levers.append(row);
    }
    whatIfApplyExportLevers(prevDisabled);
    whatIfDrawPlacesTick(); // and the boxes that show (whatIfShowLevers)
    whatIfDrawShrineCaps();
}
// The boxes follow the goal and the zone (loadoutPanel.mjs leverShown). A hidden box keeps its tick for when it shows again, and is not searched.
// With Places ticked the search is on planets, whatever zone the window's field holds.
function whatIfAt() { return whatIfPlacesOn() ? { goal: document.getElementById('selectWhatIfGoal').value, planet: true, dungeon: false } : { goal: document.getElementById('selectWhatIfGoal').value, planet: document.getElementById('selectWhatIfZone').selectedOptions[0]?.dataset.planet === '1', dungeon: whatIfPickedMaxTier() !== null }; }
function whatIfShowLevers() {
    whatIfFitPlaceFields(); // the tiers, goals and token setting the picked place has
    for (const input of document.querySelectorAll('#whatIfLevers input:not(#whatIfLever_places)')) input.closest('.form-check').hidden = !whatIfLeverShown(input.value, whatIfAt());
    whatIfDrawNoAbilities();
}
// The ticked kinds of change a search at `at` (whatIfAt's shape) looks at: the boxes that show there.
function whatIfTicked(at = whatIfAt()) { return [...document.querySelectorAll('#whatIfLevers input:checked:not(#whatIfLever_places)')].map((i) => i.value).filter((id) => whatIfLeverShown(id, at)); }

// The guild's level of each combat shrine (the search's --shrine-cap, one per shrine): one field per shrine, named by the game's shrine name in the
// shown language, empty = the game's maximum; typed values survive a redraw. A field the user has not typed into is filled from the ticked players'
// imports (whatIfFillShrineCaps). Shown only while Shrines is ticked.
function whatIfDrawShrineCaps() {
    const box = document.querySelector('#whatIfShrineCaps .whatif-shrine-caps');
    const kept = Object.fromEntries([...box.querySelectorAll('input[data-shrine][data-typed]')].map((i) => [i.dataset.shrine, i.value]));
    box.replaceChildren();
    const buffs = Object.values(guildBuffDetailMap).filter((b) => b.isCombat).sort((a, b) => a.sortIndex - b.sortIndex);
    for (const b of buffs) {
        const slug = b.shrineHrid.split('/').pop();
        const cell = document.createElement('div'), label = document.createElement('label'), input = document.createElement('input');
        cell.className = 'whatif-pcell';
        label.className = 'whatif-pname';
        label.htmlFor = input.id = 'inputWhatIfShrineCap_' + slug;
        label.textContent = label.title = i18next.t('guildShrineNames.' + b.shrineHrid);
        Object.assign(input, { type: 'number', min: 0, step: 1, value: kept[slug] ?? '', className: 'form-control form-control-sm', placeholder: String(Math.max(...Object.keys(b.levelCosts).map(Number))) });
        input.dataset.shrine = slug;
        if (slug in kept) input.dataset.typed = '1';
        input.addEventListener('input', () => { input.dataset.typed = '1'; });
        cell.append(label, input);
        box.append(cell);
    }
    whatIfFillShrineCaps();
    whatIfShowShrineCaps();
}
// Each shrine field the user has not typed into takes the guild's level from the ticked players' imports (the highest across them; the Combat
// Tracker exports it), a real value sent with the request; with no ticked import carrying it, it stays empty (the game's maximum). A typed value
// always wins. The line under the fields says where the filled values come from.
function whatIfFillShrineCaps() {
    const levels = whatIfShrineLevelsFromSlots(whatIfSlots(true).map((s) => s.json));
    let filled = false;
    for (const input of document.querySelectorAll('#whatIfShrineCaps input[data-shrine]')) {
        if (input.dataset.typed) continue;
        const v = levels?.[input.dataset.shrine];
        input.value = v === undefined ? '' : String(v);
        if (v !== undefined) filled = true;
    }
    const note = document.getElementById('whatIfShrineCapsFrom');
    note.textContent = filled ? whatIfT('shrineCapFrom') : '';
    note.hidden = !filled;
}
function whatIfShowShrineCaps() {
    document.getElementById('whatIfShrineCaps').hidden = !document.getElementById('whatIfLever_shrines')?.checked;
}

// "Items you own" and "Abilities" need the character export: off (unticked, not interactable, tooltip saying why) while no searched player's
// kept export holds what the lever reads, on and ticked as soon as one does (a later tick of the reader is kept). `prevDisabled`: the ids that were off before a redraw (none
// given: read from the boxes as they are now).
function whatIfApplyExportLevers(prevDisabled = null) {
    const exports = whatIfSearchedSlots().map((s) => whatIfKeptExport(s.name));
    for (const id of WHATIF_EXPORT_LEVERS) {
        const input = document.getElementById('whatIfLever_' + id);
        if (!input) continue;
        const view = whatIfExportLeverView({ hasExport: exports.some((kept) => whatIfExportHolds(kept, id)), wasDisabled: prevDisabled ? prevDisabled.has(id) : input.disabled, wasChecked: input.checked }, whatIfT);
        input.disabled = view.disabled;
        input.checked = view.checked;
        input.title = view.title;
        input.closest('.form-check').title = view.title;
    }
    whatIfDrawNoAbilities();
}

// The game's names in the shown language, from the same bundles the page's data-i18n lookups read (output only).
function whatIfNames() {
    const bundle = (lng) => i18next.getResourceBundle(lng, 'translation');
    return whatIfNamesFrom(bundle(i18next.resolvedLanguage || i18next.language), bundle('en'), { empty: whatIfT('rounds.slotEmpty'), mooWeek: whatIfT('charms.moo.week', { name: bundle(i18next.resolvedLanguage || i18next.language)?.cowbellStorePanel?.mooPass || 'MooPass' }), ability: bundle(i18next.resolvedLanguage || i18next.language)?.abilitySlot?.ability || bundle('en')?.abilitySlot?.ability, trig: Object.fromEntries(['trigger', 'always', 'and', 'then', 'gameDefault', 'drop', 'add', 'kept', 'copied'].map((k) => [k, whatIfT('trig.' + k, { x: '{x}' })])) });
}

// `running`: the report so far of a search that is still going (the runner's `partial`), drawn as the finished report is, with a
// running mark. A lists the reader opened (the folds) stays open when one running report replaces another.
// `loaded`: the report was put on show from "Earlier searches" (whatIfLoadResult), not by the search the window watches.
// The "so far" rows of a running report (panel soFarSteps): from the latest round record and the stage the progress names; none for a report put on show
// from "Earlier searches", a stopped one or a finished one. The key tells a poll whether they changed (the report is redrawn only then).
function whatIfSoFarOf(result, running) { return running === true && !whatIf.resultLoaded ? whatIfSoFarSteps(whatIf.round, whatIf.status?.progress, result?.searchSteps ?? result?.steps) : []; }
function whatIfSoFarKey(rows) { return JSON.stringify(rows.map((r) => [r.desc, r.gainPerUser, r.pmPerUser, r.buyerNet, r.buyerNetPm])); }
function whatIfShowResult(result, running = false, loaded = false) {
    const box = document.getElementById('whatIfResult');
    const open = running && whatIf.resultRunning ? [...box.querySelectorAll('.whatif-more:not([hidden])')].map((e) => e.id) : [];
    whatIf.result = result;
    whatIf.resultRunning = running;
    whatIf.resultLoaded = loaded;
    const soFar = whatIfSoFarOf(result, running);
    whatIf.soFarKey = whatIfSoFarKey(soFar);
    box.innerHTML = result ? whatIfRenderResult(result, whatIfT, Date.now(), whatIfNames(), running, soFar, whatIfHasRows()) : '';
    for (const id of open) {
        const body = document.getElementById(id);
        if (body) body.hidden = false;
    }
    whatIfSyncToggles(box);
    whatIfDrawBack();
    // The list opens and closes with its row. Only a search with no rows (an old one) has it under the result's "See details" toggle (data-whatif-more lists both ids).
    const details = document.getElementById('whatIfDetails');
    document.getElementById('whatIfRounds').hidden = !!box.querySelector('[data-whatif-more~="whatIfRounds"]') && (!details || details.hidden);
    alignNumbers();
    whatIfShowDiff();
    whatIfShowSetup();
}

// The setup and the result are separate areas: once a search runs or a result shows, the setup folds into one bar of chips (goal, zone and tier,
// each player's budget, the payback limit, the ticked kinds of change), whose button opens it again.
function whatIfShowSetup() {
    const run = whatIfPlacesOnShow(), shown = !!(whatIf.result || whatIf.status || run);
    document.getElementById('whatIfSetup').hidden = shown && !whatIf.setupOpen;
    const bar = document.getElementById('whatIfSummary');
    bar.hidden = !shown;
    document.getElementById('buttonWhatIfEditSetup').textContent = whatIfT(whatIf.setupOpen ? 'hideSetup' : 'editSetup');
    if (!shown) return;
    const chip = (k, v) => { const c = document.createElement('span'), key = document.createElement('span'); c.className = 'whatif-chip'; key.className = 'whatif-chip-k'; key.textContent = k; c.append(key, ' ' + v); return c; };
    // The settings the bar shows are those of the search or report on show: the request the runner sends with it (the status' `request` for the
    // watched search, the report's `request` for one put on show from "Earlier searches"; tools/whatif/runner/server.mjs requestShown), whoever started
    // it. The page form only when no search or report is on show, or the runner sent none (an older runner or report). One settings shape for both.
    const req = whatIf.resultLoaded ? whatIf.result?.request : whatIf.status?.request;
    // A run of places with no search of its own on show yet: what its record says (its goal and how many places).
    if (!req && run && !whatIf.result && !whatIf.status) { document.getElementById('whatIfSummaryChips').replaceChildren(chip(whatIfT('goalLabel'), whatIfT('goal.' + whatIfGoalWord(run.goal))), chip(whatIfT('lever.places.name'), formatNumber(run.places.length))); return; }
    const budgetInputs = [...document.querySelectorAll('#whatIfBudgets input[data-player]')];
    const s = req ?? { goal: document.getElementById('selectWhatIfGoal').value, zone: document.getElementById('selectWhatIfZone').value, tier: document.getElementById('selectWhatIfTier').value,
        budgets: Object.fromEntries(budgetInputs.map((i) => [i.dataset.player, whatIfBudgetValue(i)])), players: budgetInputs.map((i) => i.dataset.player),
        simulatedOnly: whatIfSlots(true).map((p) => p.name).filter((n) => whatIfSearchOff().has(n)),
        maxPayback: Number(document.getElementById('inputWhatIfMaxPayback').value), levers: whatIfTicked(), sure: whatIf.sure.get(), tokens: whatIfTokensPicked() };
    const tierText = (v) => (v === null || v === undefined || v === '' ? '—' : [...document.getElementById('selectWhatIfTier').options].find((o) => o.value === String(v))?.textContent ?? 'T' + v);
    document.getElementById('whatIfSummaryChips').replaceChildren(
        // Goal and zone names come from the locale, not from the selects' text: on a language change this runs before the page relabels the selects.
        chip(whatIfT('goalLabel'), whatIfT('goal.' + s.goal)),
        chip(whatIfT('zone'), (s.zone ? i18next.t('actionNames.' + s.zone) : '—') + ' · ' + tierText(s.tier)),
        ...(s.tokens === 'zero' ? [chip(whatIfT('dungeon.tokensLabel'), whatIfT('dungeon.tokensZero'))] : []),
        ...(s.players || []).map((p) => chip(p, s.budgets?.[p] ? formatNumber(s.budgets[p]) : whatIfT('budgetPlaceholder'))),
        ...(s.simulatedOnly || []).map((p) => chip(p, whatIfT('simulatedOnly'))),
        chip(whatIfT('paybackChip'), s.maxPayback > 0 ? whatIfT('days', { n: s.maxPayback }) : whatIfT('budgetPlaceholder')),
        ...(Number.isFinite(s.sure) ? [chip(whatIfT('sure.label'), s.sure + ' %')] : []),
        chip(whatIfT('levers'), (s.levers || []).map((id) => whatIfT('lever.' + id + '.name')).join(', ')));
}

// The help marks the page's own markup carries (data-whatif-tip = a locale key): their sentence, in the current language.
function whatIfTips() {
    whatIf.sure.draw(); // the time beside the slider, in the same language
    for (const e of document.querySelectorAll('#whatIfModal [data-whatif-tip]')) e.dataset.tip = whatIfT(e.dataset.whatifTip);
}

// Where the page's setup differs from the one the search ran on.
function whatIfShowDiff() {
    const result = whatIf.result;
    const box = document.getElementById('whatIfDiff');
    if (!result?.setups) { box.innerHTML = ''; return; }
    const names = new Set(result.setups.map((s) => s.name));
    const page = whatIfPageSetups(whatIfSearchSlots(false).filter((s) => names.has(s.name)));
    // The list behind the warning's one line stays open when a redraw replaces it (each running report redraws the warning).
    const open = document.getElementById('whatIfDiffList')?.hidden === false;
    box.innerHTML = whatIfRenderDiff(whatIfDiffSetups(page, result.setups), whatIfT, whatIfNames());
    const list = document.getElementById('whatIfDiffList');
    if (open && list) list.hidden = false;
    whatIfSyncToggles(box);
}

// A new search clears the result on show, its setup warning and its search rounds, at the Start click once the settings are read (a start the
// window refuses keeps them); the result stays reachable under "Earlier searches" when its search had finished.
function whatIfClearResult() {
    whatIf.round = null;
    whatIfDrawRounds(false);
    whatIf.rounds = []; whatIf.roundsFor = null; whatIf.away = null; whatIf.roundsLoaded = null; whatIf.rowsOpen = null; whatIf.rows = null; whatIf.rowNow = null;
    whatIfShowResult(null);
    whatIfDrawCharts();
}

// Redraws the progress box in place (whatIfMorphInto, morph.mjs): a stage button, or any part of a row, whose markup did not change keeps its node in
// the document, so the button under the pointer keeps its hover across polls (no flicker). `whatIf.pressed` ({ key, mode }) is in the markup, so a
// pressed button is drawn disabled by every redraw, not only by the click; so is Stopping (whatIf.pending), which draws both disabled.
function whatIfDrawProgress() {
    // An earlier search on show has its own rows, over its report; the watched search's rows then open nothing.
    const loaded = whatIf.resultLoaded && whatIfHasRows();
    whatIf.onShow ??= document.getElementById('whatIfOnShow');
    whatIfMorphInto(document.getElementById('whatIfEarlierRows'), loaded ? whatIfRenderProgress({ state: whatIf.resultRunning === 'stopped' ? 'stopped' : 'done', progress: whatIf.result.progress }, whatIfT, null, false, whatIfNames(), whatIf.rows) : '');
    if (whatIf.status) whatIfMorphInto(document.getElementById('whatIfProgress'), whatIfRenderProgress(whatIf.status, whatIfT, whatIf.pressed, whatIf.pending === 'stopping', whatIfNames(), whatIf.resultLoaded ? null : whatIf.rows));
    whatIfPlaceOnShow();
    if (whatIf.status) alignNumbers();
}

// The list and the chips of the part on show (whatIf.rowNow): while it runs from whatIf.round (panel.mjs partOnShow; before its first record a line says so), at rest from its last round. Drawn
// in place as the progress box (a help mark keeps its hover). Nothing while its row is closed. `live`: the search runs, so its changes are still being measured.
function whatIfDrawRounds(live) {
    const part = live ? whatIfPartOnShow(whatIf.status) : null, stage = part ? part.stage : whatIf.rowNow, rows = whatIfHasRows(), closed = rows && whatIf.rows !== null && !whatIf.rows.opened.includes(stage);
    const round = !rows ? whatIf.round : closed ? null : part ? whatIfRoundOnShow(whatIf.round, part) ?? whatIfLastRound(stage) : (stage !== null && whatIfLastRound(stage)) || null, going = part?.row.state === 'running';
    whatIfMorphInto(document.getElementById('whatIfChips'), round ? whatIfRenderRoundChips(round, whatIfT, live) : '');
    whatIfMorphInto(document.getElementById('whatIfRounds'), round ? whatIfListHtml((rows && !going && !round.provisional && whatIfListOf(whatIfOwnStage(round.stage))) || round) : closed ? '' : whatIfRenderNoRound(part, whatIfT));
}

// The one state indicator in the window's title bar: idle, starting, searching, stopping, stopped (by you), done or error.
// It follows what the window follows: the window's own search, or, from a run of places followed (whatIf.pl.following: set by whatIfPlacesFollow,
// cleared by a Start or Resume of the window's own search), that run's state and its pending press; never the state of the run's inner search,
// which a run stops or ends at each of its steps without the user stopping anything.
// A search that a closed or reloaded page cut off (whatIf.cutId, whatIfShowCut) reads "Stopped", not "Stopped by you", until it goes on.
const WHATIF_STATE_CHIP = { running: 'searching', stopped: 'stopped', done: 'done', error: 'error' };
function whatIfDrawState() {
    const pl = whatIf.pl;
    if (whatIf.state === 'running') whatIf.cutId = null;
    const key = whatIf.pending || pl.pending || (pl.following ? WHATIF_STATE_CHIP[whatIfPlacesState()] : WHATIF_STATE_CHIP[whatIf.state]) || 'idle';
    whatIfSetState(key, key === 'stopped' && !pl?.following && whatIf.cutId !== null && whatIf.cutId === whatIf.searchId ? 'state.stopped' : undefined);
}
function whatIfSetState(key, text = 'stateChip.' + key) {
    const chip = document.getElementById('whatIfState');
    chip.dataset.state = key;
    chip.textContent = whatIfT(text);
}

// While a report from "Earlier searches" is on show, the watched search's own view is kept here and not drawn: its last round, its chart's rounds and its
// report ({ id, live, round, rounds, result, resultRunning }, the fields whatIf has for what is on show). null while the watched search itself is on show.
// live: it has run since the report was opened, so the window offers the way back to it (whatIfDrawBack).
function whatIfAway() {
    if (!whatIf.resultLoaded || !whatIf.searchId || whatIf.loadedId === whatIf.searchId) return null;
    if (whatIf.away?.id !== whatIf.searchId) whatIf.away = { id: whatIf.searchId, live: false, round: null, rounds: [], result: null, resultRunning: false };
    return whatIf.away;
}
// The line over the report with the button back to the watched search. That search's rows stay over an earlier search's report only while it runs: at rest they would read as the report's own.
function whatIfDrawBack() {
    // The same search's own report, opened from the list, brings its rows with it (#whatIfEarlierRows).
    document.getElementById('whatIfProgress').hidden = (whatIf.state !== 'running' && !!whatIfAway()) || (whatIf.resultLoaded && whatIf.loadedId === whatIf.searchId && whatIfHasRows());
    document.getElementById('whatIfBack').hidden = !whatIf.pl.shown && !(whatIf.resultLoaded && whatIf.away?.live && whatIf.away.id === whatIf.searchId);
}
function whatIfBackToSearch() {
    if (whatIf.pl.shown) { whatIf.pl.shown = null; whatIfDrawPlacesRun(); } // the run of places that goes
    const own = whatIf.away;
    if (!own) return;
    Object.assign(whatIf, { away: null, rowsOpen: null, rows: null, rowNow: null, round: own.round, rounds: own.rounds, roundsFor: own.id, roundsLoaded: null });
    whatIfDrawRounds(whatIf.state === 'running');
    whatIfShowResult(own.result, own.resultRunning);
    whatIfDrawCharts();
    if (whatIf.state !== 'running' && !own.rounds.length) whatIfLoadRounds(own.id, whatIf.host);
}

function whatIfShowStatus(status) {
    whatIf.state = status.state;
    whatIf.status = status;
    if (whatIf.pending === 'starting' || status.state !== 'running') whatIf.pending = null; // the press shows: the state the runner reports is drawn
    whatIfDrawProgress();
    whatIfDrawSearchButton();
    // The search rounds: the runner sends the latest round record only when newer than `since` (one counter with the live report); the
    // last one stays on show when the search stops or is done (the result carries it too).
    // `view`: where its rounds and report go, what is on show or, while an earlier search is, whatIf.away (nothing of it is drawn then).
    const away = whatIfAway(), view = away ?? whatIf;
    const show = (result, running = false) => { if (away) Object.assign(away, { result, resultRunning: running }); else whatIfShowResult(result, running); };
    if (away && status.state === 'running') away.live = true;
    if (status.round) { view.round = status.round; whatIf.partialVersion = Math.max(whatIf.partialVersion, status.roundVersion || 0); }
    else if (status.state === 'done' && status.result?.round) view.round = status.result.round;
    // The chart's history: every finished round after `since` comes with the status (the runner's `rounds`); a search that is no longer running and brought none (the window
    // opened on it, or the runner restarted) is read from its file. A resumed search keeps what it had: its replayed rounds come again and buildHistory keeps each stage's last run.
    if (!away && whatIf.roundsFor !== whatIf.searchId) { whatIf.rounds = []; whatIf.rowsOpen = null; whatIf.roundsFor = whatIf.searchId; whatIf.roundsLoaded = null; }
    if (Array.isArray(status.rounds)) view.rounds.push(...status.rounds);
    if (!away && status.state !== 'running' && !whatIf.rounds.length) whatIfLoadRounds(whatIf.searchId, whatIf.host);
    if (status.state === 'done' && status.result) show(status.result);
    else if (status.state === 'running' && status.partial) { whatIf.partialVersion = Math.max(whatIf.partialVersion, status.partialVersion || 0); show(status.partial, true); }
    else if (whatIfHalted(status.state) && view.resultRunning === true) show(view.result, 'stopped'); // what it got to stays, marked
    else if (status.state === 'running' && view.resultRunning === 'stopped' && (away || !whatIf.resultLoaded)) show(view.result, true); // resumed, no new report yet: the old report loses its stopped mark
    else if (!away && status.state === 'running' && whatIf.resultRunning === true && whatIf.result && whatIfSoFarKey(whatIfSoFarOf(whatIf.result, true)) !== whatIf.soFarKey) whatIfShowResult(whatIf.result, true); // the "so far" rows follow a new round or stage
    whatIfDrawBack();
    if (!away) { whatIfDrawCharts(); if (whatIf.hotCand) whatIfMarkHot(whatIf.hotCand); } // after the result: the chart notes a stage the user ended before its first round (result.endedByUser)
    if (status.state !== 'running') whatIfStopWatching();
    if (status.state !== 'running') whatIfLoadList(); // a stopped search is listed too, and one that failed after an earlier stop
    whatIfShowSetup();
}

// Which kind of run the one button is about, 'search' or 'places': the one that runs, or whose click is still to show, whatever the tick says now; with none, the kind
// the tick says. A run of places first: its own searches run in whatIf.state too.
const whatIfKind = () => (whatIfPlacesBusy() ? 'places' : whatIf.state === 'running' || whatIf.pending ? 'search' : whatIfPlacesOn() ? 'places' : 'search');
// The one Start / Stop button (#buttonWhatIfSearch): this function is the one place that decides its label, its look and what a click does,
// from the state of the run it is about (whatIfKind), and returns { kind, action } ('start' / 'stop' / 'resume', null while a click is pending; a run of places: placesAction). Start (btn-primary)
// when no search runs; Starting, disabled, from the click until the runner reports the search; Stop (btn-outline-danger) while it runs;
// Stopping, disabled, from the click until it reads stopped. On a stopped or failed search it reads Resume while the window's settings are still the
// ones that search was started with (whatIf.sentKey, settingsKey in panel.mjs: the request without its prices), and a click continues it with
// its stored runs (its host restarts it from its own saved request; a runner that is not connected cannot); once a setting differs it reads Start (a new search). A finished
// search reads Start. whatIf.pending is the click not yet shown ('starting' / 'stopping'); a failed start or stop clears it, so the button is
// back to what it was. It also redraws the title bar's state chip (whatIfDrawState) from the same state, so the two never disagree.
function whatIfDrawSearchButton() {
    const button = document.getElementById('buttonWhatIfSearch'), kind = whatIfKind(), p = whatIf.pl, pending = kind === 'places' ? p.pending : whatIf.pending, state = whatIf.state, plState = whatIfPlacesState();
    const action = kind === 'places' ? whatIfPlacesAction(plState, pending, p.sentKey, whatIfHalted(plState) && p.sentKey ? whatIfPlacesKeyNow() : null)
        : pending ? null : state === 'running' ? 'stop' : whatIfHalted(state) && (whatIf.host === 'page' || whatIf.view === 'search') && whatIf.sentKey !== null && whatIf.sentKey === (whatIfSettingsKeyNow() ?? '') ? 'resume' : 'start';
    const look = pending === 'stopping' || action === 'stop' ? 'stop' : 'start';
    button.textContent = whatIfT(pending || action);
    button.disabled = !!pending;
    button.classList.toggle('btn-primary', look === 'start');
    button.classList.toggle('btn-outline-danger', look === 'stop');
    whatIfShowNotice();
    whatIfDrawState();
    return { kind, action };
}

// The window's settings as a start would send them, without the prices (null when a start would refuse them).
function whatIfSettingsKeyNow() {
    const read = whatIfReadSettings(false);
    return read.params ? whatIfSettingsKey(read.params) : null;
}

// A click on the one button does what it reads (whatIfDrawSearchButton decides it).
function whatIfSearchButton() {
    const { kind, action } = whatIfDrawSearchButton(), places = kind === 'places';
    if (action === 'stop' || action === 'resume') (places ? whatIfPlacesStopOrResume : whatIfStopOrResume)();
    else if (action === 'start') (places ? whatIfPlacesStart : whatIfStart)();
}

function whatIfStopWatching() {
    if (whatIf.watch) clearTimeout(whatIf.watch.timer);
    whatIf.watch = null;
}

// Watches a search: polls its status now, then again after whatIfPollDelay (panel.mjs: 1 s, or 250 ms while a press is still to show), one
// request at a time (the next is set once the last answer is in). A new search id starts afresh (its report and rounds are asked for again);
// the same id keeps what the window has (Resume).
function whatIfWatch(id, host) {
    whatIfStopWatching();
    if (id !== whatIf.searchId || host !== whatIf.host) {
        whatIf.partialVersion = 0; // the report so far is asked for again (the runner sends it only when newer than this)
        if (!whatIf.resultLoaded) whatIf.round = null; // an earlier search's stays with its report
    }
    whatIf.searchId = id; whatIf.host = host; whatIf.lost = null;
    whatIf.pressed = null; whatIf.status = null;
    whatIf.watch = { timer: null, busy: false, again: false, fastUntil: 0 };
    whatIfPoll(whatIf.watch);
}

// Every Show / Hide toggle in `box` says what a click on it would do now, from its first body (a left-out chip opens a list whose own
// toggle names it too; the chips carry no Show / Hide text of their own).
function whatIfSyncToggles(box) {
    for (const toggle of box.querySelectorAll('[data-whatif-more][data-show]')) {
        const first = document.getElementById(toggle.dataset.whatifMore.split(' ')[0]);
        if (first) toggle.textContent = first.hidden ? toggle.dataset.show : toggle.dataset.hide;
    }
}

// A control was pressed (Stop, Resume, a stage button): the watch polls at once and fast until the press shows (whatIfPollDelay).
function whatIfPollSoon() {
    const w = whatIf.watch;
    if (!w) return;
    w.fastUntil = Date.now() + WHATIF_FAST_FOR_MS;
    if (w.busy) { w.again = true; return; }
    clearTimeout(w.timer);
    whatIfPoll(w);
}

async function whatIfPoll(w) {
    w.timer = null; w.busy = true;
    try {
        const { ok, body } = await whatIfRequest(whatIf.host, WHATIF_API.status(whatIf.searchId, whatIf.partialVersion));
        if (w !== whatIf.watch) return;
        if (ok) whatIfShowStatus(body); // a state other than running ends the watch
        else { whatIfMessage(whatIfRefusal(body)); whatIfStopWatching(); }
    } catch (err) {
        if (w === whatIf.watch && !whatIfTimedOut(err)) {
            whatIfMessage(whatIfGone(whatIf.host)); whatIfStopWatching();
            if (whatIf.host === 'runner' && whatIf.open) whatIf.retry = setTimeout(whatIfCheckRunner, RUNNER_RETRY_MS); // whether it is really gone, and its search with it
        }
    }
    finally { w.busy = false; }
    if (w !== whatIf.watch) return;
    const delay = w.again ? 0 : whatIfPollDelay(whatIf.status, whatIf.pressed, Date.now(), w.fastUntil);
    w.again = false;
    w.timer = setTimeout(() => whatIfPoll(w), delay);
}

// Start: the button reads Starting at the click; once a search is watched the status it reports draws the button (whatIfShowStatus); a start
// that ends with no search watched (a check, the prices or the runner failed; its message is shown) puts the button back to Start.
async function whatIfStart() {
    whatIf.pl.following = false; // the window's own search (a run of places that holds the runner is followed again by its 409)
    whatIf.pending = 'starting'; whatIfDrawSearchButton();
    try { await whatIfPostSearch(); }
    finally { if (!whatIf.watch && whatIf.pending === 'starting') { whatIf.pending = null; whatIfDrawSearchButton(); } }
}

// The window's settings for a start: { params } (searchBody's input, without the prices), or { message } when a start must refuse them.
// mark: the budget fields are marked valid or not (a start does; the button's draw only reads). at: where the search runs (whatIfTicked).
function whatIfReadSettings(mark, at = whatIfAt()) {
    const slots = whatIfSearchSlots(true);
    if (!slots.length) return { message: whatIfSaid('noPlayers') };
    const searched = whatIfSearchedSlots();
    if (!searched.length) return { message: whatIfSaid('noSearched') };
    const budgets = {};
    let badBudget = null;
    for (const input of document.querySelectorAll('#whatIfBudgets input')) {
        if (mark) whatIfMarkBudget(input);
        const value = whatIfBudgetValue(input);
        if (value === null) { badBudget ??= input; continue; }
        budgets[input.dataset.player] = value;
    }
    if (badBudget) return { message: whatIfSaid('badBudget', { player: badBudget.dataset.player }) };
    const maxPayback = document.getElementById('inputWhatIfMaxPayback').value;
    if (maxPayback === '' || !Number.isFinite(Number(maxPayback)) || Number(maxPayback) < 0) return { message: whatIfSaid('badMaxPayback') };
    // The smallest gain worth showing (src/whatif/minGain.mjs: its unit and default): empty = the default.
    const minGainPct = parseMinGain(document.getElementById('inputWhatIfMinGain').value);
    if (minGainPct === null) return { message: whatIfSaid('badMinGain') };
    // The guild's level of each combat shrine: empty = the game's maximum, else a whole number of 0 or more (the search's --shrine-cap, per shrine).
    const shrineCap = {};
    for (const input of document.querySelectorAll('#whatIfShrineCaps input[data-shrine]')) {
        const v = input.value.trim();
        if (v !== '' && !(Number.isInteger(Number(v)) && Number(v) >= 0)) return { message: whatIfSaid('badShrineCap', { shrine: i18next.t('guildShrineNames./guild_shrines/' + input.dataset.shrine) }) };
        shrineCap[input.dataset.shrine] = v;
    }
    const levers = whatIfTicked(at);
    if (!levers.length) return { message: whatIfSaid('noLevers') };
    const exports = {};
    for (const slot of searched) { const kept = whatIfKeptExport(slot.name); if (kept) exports[slot.name] = kept; }
    const names = slots.map((s) => s.name);
    if (new Set(names).size !== names.length) return { message: whatIfSaid('sameNames') };
    const { comDrop, comExp, mooPass, personalBuffs } = getSimExtra(); // the community buffs, MooPass and the seals the page's own simulation runs with
    return { params: { slots, players: searched.map((s) => s.name), goal: document.getElementById('selectWhatIfGoal').value, budgets, levers, exports, maxPayback, shrineCap, minGainPct, sure: whatIf.sure.get(),
        zone: document.getElementById('selectWhatIfZone').value, tier: document.getElementById('selectWhatIfTier').value, rules: currentRules(), comDrop, comExp, mooPass, seals: sealsOf(slots, (player) => personalBuffHrids(personalBuffs, player)), cowbells: countCowbells(), tokens: whatIfTokensPicked() } };
}

// The search request with the market prices of now: the snapshot is fetched here and sent with the request; when the fetch fails nothing
// starts (no older snapshot is used in its place) and null comes back, the message said. The one price fetch of a search's and a run of places' start.
async function whatIfPricedRequest(params) {
    whatIfMessage(whatIfSaid('fetchingPrices'));
    const request = await whatIfSearchRequest(params, () => fetchMarketplace());
    if (request.error) { whatIfMessage(whatIfSaid('pricesFailed', { error: request.error })); return null; }
    whatIfMessage('');
    return request.body;
}

async function whatIfPostSearch() {
    whatIfMessage('');
    const read = whatIfReadSettings(true);
    if (read.message) { whatIfMessage(read.message); return; }
    whatIfClearResult();
    whatIfPlacesLeave();
    const body = await whatIfPricedRequest(read.params);
    if (!body) return;
    const host = whatIf.view === 'search' ? 'runner' : 'page'; // the runner when one is connected; one too old for this page starts nothing
    try {
        const { ok, body: answer } = await whatIfRequest(host, WHATIF_API.search, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        // whatIf.sentKey: the settings this search was started with, so a stop of it offers Resume while they stay the same.
        if (ok) { whatIf.sentKey = whatIfSettingsKey(read.params); whatIfWatch(answer.id, host); }
        else if (answer.places) { whatIfMessage(whatIfSaid('places.placesRunning')); whatIfPlacesFollow(answer.places, false); } // a run of places holds the runner: the window follows it
        else if (answer.id) whatIfFollow(answer.id, host);
        else whatIfMessage(whatIfRefusal(answer));
    } catch (err) { whatIfMessage(whatIfGone(host)); }
}

// A search that runs already, started by another tab or before a reload: the window follows it. Its settings are not this window's, so a stop of it offers Start.
function whatIfFollow(id, host) { whatIf.sentKey = null; whatIfMessage(whatIfSaid('alreadyRunning')); whatIfWatch(id, host); }

// A resume answered with another id: the search (or run of places) is from before a change of the simulation, so none of its runs count and it starts from 0. Not
// said when that other one is in "Earlier searches": it was resumed so before, and goes on from its own runs.
const whatIfAfresh = (id, was) => !!id && id !== was && !whatIf.earlier.some((r) => r.id === id);

async function whatIfStopOrResume() {
    if (!whatIf.searchId || whatIf.pending) return;
    const resuming = whatIfHalted(whatIf.state);
    if (resuming) { whatIf.pl.following = false; whatIfMessage(''); }
    whatIf.pending = resuming ? 'starting' : 'stopping'; whatIfDrawSearchButton(); whatIfDrawProgress(); // until the runner's state shows (whatIfShowStatus); Stopping disables the stage buttons
    const failed = (message) => { whatIf.pending = null; whatIfDrawSearchButton(); whatIfDrawProgress(); whatIfMessage(message); };
    try {
        const { ok, body } = await whatIfRequest(whatIf.host, WHATIF_API.stop(whatIf.searchId, resuming ? 'run' : 'stop'), { method: 'POST' });
        if (!ok) { failed(whatIfRefusal(body)); return; }
        // Its state in place of an answer to the press: it was there already (a runner started again since the last poll reads its search as stopped).
        if (body.state) { whatIfShowStatus(body); if (body.state === 'running') whatIfWatch(whatIf.searchId, whatIf.host); return; }
        // The runner answers at once ({ stopping } or { resumed }); the change itself shows at the poll that sees it.
        // A resume is a new optimizer process: its report is asked for again from version 0 (the runner may have been restarted since the stop).
        if (resuming) whatIf.partialVersion = 0;
        // The resumed search's id is the host's word: a search from before a change of the simulation starts afresh under its own.
        const afresh = resuming && whatIfAfresh(body.id, whatIf.searchId);
        if (resuming || !whatIf.watch) whatIfWatch(body.id ?? whatIf.searchId, whatIf.host);
        if (afresh) whatIfMessage(whatIfSaid('startsAfresh')); // it stays until the next Start or Resume: no poll clears it
        whatIfPollSoon();
    } catch (err) { failed(whatIfGone(whatIf.host)); }
}

// "Earlier searches": this page's searches and, while a runner is connected, its searches and its runs of places (finished and stopped, one list, newest first; each entry with
// its host and its kind, 'search' or 'places'), kept in whatIf.earlier so a language change redraws it. A host that does not answer keeps the entries it had (the Start button
// reports it). A run of places that runs is followed, unless the window follows one already or a search runs in this page.
async function whatIfLoadList() {
    const turn = ++whatIf.listTurn;
    const read = async (host, kind = 'search') => {
        try { const { ok, body } = await whatIfRequest(host, kind === 'places' ? PLACES_API.list : WHATIF_API.results); if (ok && Array.isArray(body)) return body.map((r) => ({ ...r, host, kind, finished: kind === 'places' ? r.updated : r.finished })); }
        catch (err) { /* kept below */ }
        return whatIf.earlier.filter((r) => r.host === host && r.kind === kind);
    };
    const lists = await Promise.all([read('page'), ...(whatIfConnected() ? [read('runner'), read('runner', 'places')] : [])]);
    if (turn !== whatIf.listTurn) return; // a newer read is on its way
    whatIf.earlier = lists.flat().sort((a, b) => (a.finished < b.finished ? 1 : -1));
    whatIfDrawList();
    const running = whatIf.earlier.find((r) => r.kind === 'places' && r.state === 'running');
    if (running && whatIfConnected() && !whatIf.pl.watch && !whatIfPageRuns()) whatIfPlacesFollow(running.id);
}

const whatIfEmpty = () => !whatIf.searchId && !whatIf.pending && !whatIf.resultLoaded && !whatIf.pl.id && !whatIf.pl.pending; // no search and no report in the window

// A search that ran in this page when the page was closed or reloaded, put on show when the window opens with none of its own: its report so far, marked
// stopped, and the button on Resume until a setting is changed. Resume goes on with the search's own stored request (its setups and prices), not the page's.
async function whatIfShowCut() {
    try {
        const id = whatIfEmpty() && await (await whatIfPage()).cut();
        if (!id) return;
        const { ok, body } = await whatIfRequest('page', WHATIF_API.result(id));
        if (!whatIfEmpty()) return;
        whatIf.sentKey = whatIfSettingsKeyNow() ?? '';
        if (ok) whatIfShowResult(body, 'stopped');
        whatIf.cutId = id;
        whatIfWatch(id, 'page');
        whatIf.round = (ok && body.round) || null;
        whatIfMessage(whatIfSaid('cut'));
    } catch (err) { /* the page's search cannot be loaded; the Start button reports it */ }
}
// One entry per run of places (placesEntry, placesPanel.mjs) or search: when (whenText, panel.mjs: local, to the minute), who, the goal, and "Stopped" (whatIf.state.stopped) for a search that was stopped before it finished.
function whatIfDrawList() {
    const select = document.getElementById('selectWhatIfResult');
    const keep = whatIf.earlierShown?.[select.selectedIndex];
    whatIf.earlierShown = whatIf.earlier;
    select.replaceChildren(...whatIf.earlier.map((r) => {
        const option = document.createElement('option');
        option.value = r.id;
        option.textContent = r.kind === 'places' ? whatIfPlacesEntry(r, whatIfT, whatIfZoneName) : [whatIfWhenText(r.finished), (r.players || []).join(', '), whatIfT('goal.' + whatIfGoalWord(r.goal)), r.stopped ? whatIfT('state.stopped') : ''].filter(Boolean).join(' · ');
        return option;
    }));
    const at = keep ? whatIf.earlier.findIndex((r) => r.id === keep.id && r.host === keep.host && r.kind === keep.kind) : -1;
    if (at >= 0) select.selectedIndex = at;
    const show = document.getElementById('buttonWhatIfLoad'); // with no earlier search there is nothing to show
    show.disabled = select.disabled = !whatIf.earlier.length;
    show.title = select.title = whatIf.earlier.length ? '' : whatIfT('earlierNone');
}

// Show a saved search or run of places: the one picked in "Earlier searches", or `entry` ({ id, host, stopped }: a place's [Open] in the places table).
async function whatIfLoadResult(entry = whatIf.earlier[document.getElementById('selectWhatIfResult').selectedIndex]) {
    if (!entry) return;
    if (entry.kind === 'places') { whatIfPlacesOpen(entry.id); return; }
    const { id, host, stopped } = entry;
    try {
        const { ok, body } = await whatIfRequest(host, WHATIF_API.result(id));
        // A stopped search (the runner sends its partial.json) is put on show as the window shows it right after Stop: its report with the
        // stopped mark and its last search round under it; a finished one as before, with its last round. The id's entry says which.
        if (ok) {
            whatIfMessage('');
            if (entry.kind && !whatIfPlacesBusy()) whatIfPlacesLeave(); // picked in the list, so not a search of the run of places on show
            // The watched search's view is kept (whatIfAway): its host sends each round and report once.
            if (!whatIf.resultLoaded && whatIf.searchId && whatIf.roundsFor === whatIf.searchId) whatIf.away = { id: whatIf.searchId, live: whatIf.state === 'running', round: whatIf.round, rounds: whatIf.rounds, result: whatIf.result, resultRunning: whatIf.resultRunning };
            if (id === whatIf.searchId) whatIf.away = null;
            whatIf.loadedId = id;
            Object.assign(whatIf, { round: body.round ?? null, rounds: [], rowsOpen: null, rows: null, rowNow: null });
            whatIfDrawRounds(false);
            whatIfShowResult(body, stopped ? 'stopped' : false, true);
            whatIfDrawProgress(); whatIf.roundsFor = id; whatIf.roundsLoaded = null; whatIfDrawCharts(); whatIfLoadRounds(id, host); // its chart, from its stored rounds
        }
        else whatIfMessage(whatIfRefusal(body));
    } catch (err) { whatIfMessage(whatIfGone(host)); }
}

// Writes ops into the page's slots, as an import does (false, with the message, when an op names a player no tab is named after: nothing applied).
// `base`: the setups the ops were measured from; the measured result is written, so a second press changes nothing (applyMeasured).
// The one apply path: a result's Apply buttons (whatIfApply) and a place's Apply (whatIfPlaceApplyClick).
function whatIfApplyOps(ops, base) {
    const out = whatIfApplyToSlots(whatIfSlots(false), ops, base);
    if (out.missing) { whatIfMessage(whatIfSaid('missingPlayer', { names: out.missing.join(', ') })); return false; }
    for (const [id, json] of Object.entries(out.slots)) playerDataMap[id] = json;
    updateNextPlayer(currentPlayerTabId);
    updateState();
    updateUI();
    return true;
}
function whatIfApply(key) {
    if (!whatIfApplyOps(whatIfOpsFor(whatIf.result, key), whatIf.result.setups)) return;
    whatIfMessage(whatIfSaid('applied'));
    whatIfShowDiff();
}

// #region What-if places
// A run of places (src/whatif/placesPanel.mjs; the runner's side: docs/codebase/whatif-places.md): the kind of run that Start, Stop and Resume are about while "Places" is ticked under
// What to search. whatIf.pl: on (the tick as the user left it; it counts only while the runner can be there, whatIfPlacesOn), picked (the ticked place keys;
// null = every place, the default, until a tick changes), survival (the ticked survival levers), deathsLimit (the deaths limit field's text; empty,
// the default, is no limit), id and status (the run followed and its last GET /api/places/<id>), watch (its poll loop, one request at a time), pending
// ('starting' / 'stopping': the click not yet shown), sentKey (the body key of the run this window started, for Resume against Start), following (the title
// bar's state chip follows this run, whatIfDrawState), away (the runner stopped answering while the run went: what it had stays on show), tick (its first
// answer ticks Places unless it is done, so that Stop and Resume are about it), shown (the record of another run, opened while the one followed goes on).
whatIf.pl = { on: false, picked: null, survival: [...WHATIF_SURVIVAL_LEVERS], deathsLimit: '', id: null, status: null, watch: null, pending: null, sentKey: null, following: false, away: false, tick: false, shown: null };
const whatIfZoneName = (hrid) => i18next.t('actionNames.' + hrid);
// The picker's planets: the window's zone options the Planets only test marks (data-planet), in the list's order.
function whatIfPlanets() { return [...document.getElementById('selectWhatIfZone').options].filter((o) => o.dataset.planet === '1').map((o) => ({ zone: o.value, name: whatIfZoneName(o.value) })); }
function whatIfPicked() { const all = whatIfAllPlaces(whatIfPlanets()); return whatIf.pl.picked ? all.filter((k) => whatIf.pl.picked.has(k)) : all; }
// The deaths limit a Start sends: null (none) when the field is empty, the number when positive, NaN when the field holds anything else.
const whatIfPlacesLimit = () => whatIfDeathsLimitOf({ deathsLimit: whatIf.pl.deathsLimit.trim() });

// Whether the setup is that of a run of places: the tick is on and the runner is, or may be, there (placesUsable, runnerLink.mjs).
const whatIfPlacesOn = () => whatIf.pl.on && runnerPlacesUsable(whatIf.view);
// The state of the run followed, null when none is or when the runner is away with it.
const whatIfPlacesState = () => (whatIf.pl.away ? null : whatIf.pl.status?.state ?? null);
const whatIfPlacesBusy = () => !!whatIf.pl.pending || whatIfPlacesState() === 'running';
// The record the block draws and its buttons act on.
const whatIfPlacesOnShow = () => whatIf.pl.shown ?? (whatIf.pl.away && whatIf.pl.status ? { ...whatIf.pl.status, state: 'away' } : whatIf.pl.status);

// The tick "Places" under What to search and what follows it: its picker and survival levers, and the Zone, Tier and token fields, which a run of places does not use.
// Off and greyed out with its reason while no runner can be there; it comes back as the user left it.
function whatIfDrawPlacesTick() {
    const box = document.getElementById('whatIfLever_places');
    if (!box) return; // the window has not been opened yet
    const on = whatIfPlacesOn();
    box.disabled = !runnerPlacesUsable(whatIf.view);
    box.checked = on;
    document.getElementById('whatIfPlacesSetup').hidden = document.getElementById('whatIfPlaceUnused').hidden = !on;
    for (const id of ['selectWhatIfZone', 'selectWhatIfTier', 'whatIfPlanetsOnlyToggle', 'selectWhatIfTokens']) document.getElementById(id).disabled = on;
    whatIfShowLevers();
}
function whatIfDrawPlacesSetup() {
    document.getElementById('whatIfPlacesPicker').innerHTML = whatIfRenderPicker(whatIfPlanets(), whatIfPicked(), whatIfT);
    document.getElementById('whatIfSurvivalLevers').innerHTML = whatIfRenderSurvival(whatIf.pl.survival, whatIfT, whatIf.pl.deathsLimit);
    whatIfDrawSearchButton();
}
// A tick in the picker: one place, a tier column (its head) or a planet's row (its name).
function whatIfPickerChange(event) {
    const box = event.target, d = box.dataset, planets = whatIfPlanets(), all = whatIfAllPlaces(planets);
    const keys = d.place ? [d.place] : d.tierAll !== undefined ? all.filter((k) => k.endsWith('#' + d.tierAll)) : d.zoneAll ? whatIfAllPlaces([{ zone: d.zoneAll }]) : [];
    const picked = new Set(whatIfPicked());
    for (const k of keys) { if (box.checked) picked.add(k); else picked.delete(k); }
    whatIf.pl.picked = picked;
    whatIfDrawPlacesSetup();
}

function whatIfDrawPlacesRun() {
    const box = document.getElementById('whatIfPlacesRun');
    if (!box) return;
    // The fold over the other places is drawn closed: one the user opened stays open over a redraw of the same run; another run starts closed.
    const rec = whatIfPlacesOnShow(), id = rec?.id ?? '', open = box.dataset.run === id && document.getElementById('whatIfPlacesRest')?.hidden === false;
    whatIfMorphInto(box, whatIfRenderPlacesRun(rec, whatIfT, whatIfZoneName, !!whatIf.pl.pending, (hrid) => i18next.t('abilityNames.' + hrid)));
    box.dataset.run = id;
    const rest = document.getElementById('whatIfPlacesRest');
    if (rest) rest.hidden = !open;
    whatIfSyncToggles(box);
    whatIfDrawBack();
    whatIfShowSetup();
    alignNumbers();
}
// The window's settings for a run of places: its places are planets, so a goal only a dungeon has is refused, and the token setting is not sent.
// Every place of a run is a planet, whatever place the window shows: the kinds of change are a planet's.
function whatIfPlacesSettings(mark) {
    const read = whatIfReadSettings(mark, { ...whatIfAt(), planet: true, dungeon: false });
    if (!read.params) return read;
    return isDungeonGoal(read.params.goal) ? { message: whatIfSaid('places.dungeonGoal') } : { params: { ...read.params, tokens: undefined } };
}
// The body key a Start would send now, without prices (null when a start would refuse the window's settings).
function whatIfPlacesKeyNow() {
    const read = whatIfPlacesSettings(false);
    return read.params ? whatIfPlacesKey(whatIfPlacesBody(whatIfSearchBody({ ...read.params, marketplace: null }), whatIfPicked(), whatIfPlanets(), whatIf.pl.survival, whatIfPlacesLimit())) : null;
}
// A refusal of the runner, worded by its fields: a run of places holds the runner (409 places), a search does (409 running), a run that must be
// stopped first (409 busy), else the runner's own text.
const whatIfPlacesRefusal = (body) => (body?.running ? whatIfSaid('places.searchRunning') : body?.places ? whatIfSaid('places.placesRunning') : body?.busy ? whatIfSaid('places.anywayBusy') : body?.error || whatIfSaid('runnerError'));

// Start: the window's own search request (its settings and fresh prices, as a search's Start) with the ticked places and survival levers.
async function whatIfPlacesStart() {
    const p = whatIf.pl;
    p.pending = 'starting'; whatIfDrawSearchButton();
    try {
        whatIfMessage('');
        const read = whatIfPlacesSettings(true);
        if (read.message) { whatIfMessage(read.message); return; }
        const planets = whatIfPlanets(), picked = whatIfPicked();
        if (!picked.length) { whatIfMessage(whatIfSaid('places.noPlaces')); return; }
        const limit = whatIfPlacesLimit();
        if (Number.isNaN(limit)) { whatIfMessage(whatIfSaid('places.deathsLimitBad')); return; }
        if (whatIf.view === 'connect' && !(await whatIfConnectFirst())) return;
        const request = await whatIfPricedRequest(read.params);
        if (!request) return;
        const body = whatIfPlacesBody(request, picked, planets, p.survival, limit);
        const { ok, body: answer } = await whatIfRequest('runner', PLACES_API.start, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (ok) { p.sentKey = whatIfPlacesKey(body); p.status = null; whatIfClearSearch(); whatIfPlacesFollow(answer.id); } // the same id again (a resumed or finished run): its old record is not drawn as the new one
        else {
            whatIfMessage(whatIfPlacesRefusal(answer));
            if (answer.places) { p.sentKey = null; whatIfPlacesFollow(answer.places); } // the run that holds the runner is followed
            else if (answer.running) { p.following = false; whatIfDrawState(); if (answer.running !== whatIf.searchId) whatIfWatch(answer.running, 'runner'); } // and so is the search
        }
    } catch (err) { whatIfMessage(whatIfSaid('runnerGone')); }
    finally { if (p.pending === 'starting' && !p.watch) { p.pending = null; whatIfDrawSearchButton(); } }
}
// A run of places started: the window's last search leaves the window, as it does when another search starts (it stays under "Earlier searches"), and the run's own searches show.
function whatIfClearSearch() {
    whatIfStopWatching();
    Object.assign(whatIf, { searchId: null, state: null, status: null, sentKey: null, rows: null });
    whatIfDrawProgress(); // with no rows open: what stood under one goes back to its place at the end
    document.getElementById('whatIfProgress').replaceChildren();
    whatIfClearResult();
}
// The run of places on show leaves the window (a search of the window's own takes its place); the run itself stays under "Earlier searches".
function whatIfPlacesLeave() {
    whatIfPlacesStopWatching();
    Object.assign(whatIf.pl, { id: null, status: null, sentKey: null, following: false, away: false, shown: null });
    whatIfDrawPlacesRun();
}
// A Start in the view 'connect': connects as a click on Connect does (it may raise the browser's prompt). Whether the runner is there for the run; when
// it is not, the message line says why, in the words of the view the window turned to (nothing when the prompt was only dismissed).
async function whatIfConnectFirst() {
    await whatIfCheckRunner(true);
    if (whatIf.view === 'search') return whatIf.open; // a window closed meanwhile starts nothing
    if (['waiting', 'blocked', 'other', 'old', 'newer', 'unsupported'].includes(whatIf.view)) whatIfMessage(whatIfSaid('link.' + whatIf.view));
    return false;
}
async function whatIfPlacesStopOrResume() {
    const p = whatIf.pl;
    if (!p.id || p.pending) return;
    const resuming = whatIfHalted(p.status?.state);
    if (resuming) whatIfMessage('');
    p.pending = resuming ? 'starting' : 'stopping'; whatIfDrawSearchButton(); whatIfDrawPlacesRun();
    const failed = (message) => { p.pending = null; whatIfDrawSearchButton(); whatIfDrawPlacesRun(); if (message) whatIfMessage(message); };
    try {
        if (whatIf.view === 'connect' && !(await whatIfConnectFirst())) { failed(); return; }
        const { ok, body } = await whatIfRequest('runner', PLACES_API.stop(p.id, resuming ? 'run' : 'stop'), { method: 'POST' });
        if (!ok) { failed(whatIfPlacesRefusal(body)); return; }
        const afresh = resuming && whatIfAfresh(body.id, p.id);
        whatIfPlacesFollow(body.id ?? p.id); // a run from before a change of the simulation resumes as a new one
        if (afresh) whatIfMessage(whatIfSaid('startsAfresh'));
    } catch (err) { failed(whatIfSaid('runnerGone')); }
}

function whatIfPlacesStopWatching() { if (whatIf.pl.watch) clearTimeout(whatIf.pl.watch.timer); whatIf.pl.watch = null; }
// Follows a run of places: polls its record now and again (POLL_MS, FAST_POLL_MS while a press is still to show) while it runs, one request at a time.
// tick: its first answer ticks Places, unless the run is done (the window follows a run nobody asked it for with false: a search was refused because of it).
function whatIfPlacesFollow(id, tick = true) {
    whatIfPlacesStopWatching();
    if (id !== whatIf.pl.id) whatIf.pl.status = null;
    Object.assign(whatIf.pl, { id, tick, following: true, away: false, shown: null });
    whatIf.pl.watch = { timer: null };
    whatIfPlacesPoll(whatIf.pl.watch);
}
async function whatIfPlacesPoll(w) {
    try {
        const { ok, body } = await whatIfRequest('runner', PLACES_API.status(whatIf.pl.id));
        if (w !== whatIf.pl.watch) return;
        if (!ok || !body || typeof body !== 'object') { whatIfPlacesLost(body?.error || whatIfSaid('runnerError')); return; }
        whatIfPlacesShow(body);
    } catch (err) {
        if (w === whatIf.pl.watch && !whatIfTimedOut(err)) {
            whatIfPlacesLost(whatIfGone('runner'));
            if (whatIf.open) { clearTimeout(whatIf.retry); whatIf.retry = setTimeout(whatIfCheckRunner, RUNNER_RETRY_MS); } // whether it is really gone; once it answers the run is followed again
        }
    }
    if (w !== whatIf.pl.watch) return;
    if (whatIf.pl.status && whatIf.pl.status.state !== 'running') { whatIfPlacesStopWatching(); whatIfLoadList(); return; }
    w.timer = setTimeout(() => whatIfPlacesPoll(w), whatIf.pl.pending ? WHATIF_FAST_POLL_MS : WHATIF_POLL_MS);
}
// The runner does not answer for the run any more: what it had stays on show, and Start is free for a search in this page.
function whatIfPlacesLost(message) {
    whatIfPlacesStopWatching();
    Object.assign(whatIf.pl, { away: true, pending: null });
    whatIfMessage(message);
    whatIfDrawPlacesRun();
    whatIfDrawSearchButton();
}
function whatIfPlacesShow(status) {
    const p = whatIf.pl;
    p.status = status;
    if (p.tick && status.state !== 'done' && !p.on) { p.on = true; whatIfDrawPlacesTick(); }
    p.tick = false;
    if (p.pending === 'starting' || status.state !== 'running') p.pending = null;
    // While a search step runs, the window's own progress and report follow that search (poll /api/search/<live.searchId>), unless a report
    // was put on show by hand (Earlier searches, a place's Open).
    const sid = status.live?.searchId;
    if (status.state === 'running' && sid && sid !== whatIf.searchId && !whatIf.resultLoaded && !whatIfPageRuns()) { whatIf.sentKey = null; whatIfClearResult(); whatIfWatch(sid, 'runner'); } // the place before it leaves the screen: its report is not this search's
    // Its entry in "Earlier searches" follows the record (state, home), so the list never shows an older state of the run on show.
    const entry = whatIf.earlier.find((r) => r.kind === 'places' && r.id === p.id);
    if (entry && (entry.state !== status.state || entry.home !== status.home)) { entry.state = status.state; entry.home = status.home; whatIfDrawList(); }
    whatIfDrawPlacesRun();
    whatIfDrawSearchButton();
}

// [Open]: the place's own search, shown as Earlier searches shows one.
function whatIfPlaceOpen(key) {
    const id = whatIfPlacesOnShow()?.rows?.[key]?.search?.id;
    if (!id) return;
    const at = whatIf.earlier.findIndex((r) => r.kind === 'search' && r.id === id && r.host === 'runner');
    if (at >= 0) document.getElementById('selectWhatIfResult').selectedIndex = at;
    whatIfLoadResult({ id, host: 'runner', stopped: whatIf.earlier[at]?.stopped });
}
// [Apply]: the place's whole change (home, survival, its own) into the page's slots, and the window's and the page's Zone and Tier set to the place
// (the page's own change event, as a change in the window does).
function whatIfPlaceApplyClick(key) {
    const a = whatIfPlaceApply(whatIfPlacesOnShow(), key);
    if (!a || !whatIfApplyOps(a.ops, a.setups)) return;
    document.getElementById('selectWhatIfZone').value = a.zone;
    document.getElementById('selectWhatIfTier').value = String(a.tier);
    applyPlanetsOnly(document.getElementById('selectWhatIfZone'));
    whatIfShowLevers();
    whatIfSetPagePlace();
    whatIfMessage(whatIfSaid('places.applied', { place: whatIfZoneName(a.zone) + ' T' + a.tier }));
    whatIfShowDiff();
}
// [Search anyway]: the runner puts the place back, forced; a finished, stopped or failed run goes on for it, a running one refuses (409 busy).
async function whatIfPlaceAnyway(key) {
    const id = whatIfPlacesOnShow()?.id;
    if (!id) return;
    if (whatIf.view !== 'search') { whatIfMessage(whatIfSaid('places.needsRunner')); return; }
    try {
        const { ok, body } = await whatIfRequest('runner', PLACES_API.anyway(id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ place: key }) });
        if (!ok) { whatIfMessage(whatIfPlacesRefusal(body)); return; }
        const where = key.slice(0, key.lastIndexOf('#'));
        whatIfMessage(whatIfSaid('places.anywayQueued', { place: whatIfZoneName(where) + ' T' + key.slice(key.lastIndexOf('#') + 1) }));
        whatIfPlacesFollow(id);
    } catch (err) { whatIfMessage(whatIfSaid('runnerGone')); }
}

// Show on a run of places under "Earlier searches". While another one runs, only its record is shown, with the way back (whatIfDrawBack); the running one is still followed.
async function whatIfPlacesOpen(id) {
    const p = whatIf.pl;
    if (whatIfPlacesState() !== 'running' || id === p.id) {
        if (whatIf.state !== 'running') whatIfClearResult();
        if (id !== p.id) p.sentKey = null;
        whatIfPlacesFollow(id);
        return;
    }
    try {
        const { ok, body } = await whatIfRequest('runner', PLACES_API.status(id));
        if (!ok) { whatIfMessage(body?.error || whatIfSaid('runnerError')); return; }
        p.shown = body;
        whatIfMessage('');
        whatIfDrawPlacesRun();
    } catch (err) { whatIfMessage(whatIfGone('runner')); }
}
function whatIfInitPlaces(fold) {
    document.getElementById('whatIfPlacesRun').addEventListener('click', (event) => {
        const b = event.target.closest('[data-place-open],[data-place-apply],[data-place-anyway]');
        if (b && !b.disabled) {
            if (b.dataset.placeOpen) whatIfPlaceOpen(b.dataset.placeOpen);
            else if (b.dataset.placeApply) whatIfPlaceApplyClick(b.dataset.placeApply);
            else whatIfPlaceAnyway(b.dataset.placeAnyway);
        }
        fold(event);
    });
    document.getElementById('whatIfPlacesPicker').addEventListener('change', whatIfPickerChange);
    document.getElementById('whatIfSurvivalLevers').addEventListener('change', () => { whatIf.pl.survival = [...document.querySelectorAll('#whatIfSurvivalLevers input[type=checkbox]:checked')].map((i) => i.value); whatIfDrawSearchButton(); });
    document.getElementById('whatIfSurvivalLevers').addEventListener('input', (event) => { if (event.target.id === 'whatIfDeathsLimit') { whatIf.pl.deathsLimit = event.target.value; whatIfDrawSearchButton(); } });
}
// #endregion

// How the window finds the runner (docs/codebase/whatif-window.md, "Reaching the runner"). whatIf.view: the view on show (runnerLink.mjs lists them);
// index.html's data-on-view panes and its CSS follow the modal's data-runner-view. With no runner connected the search runs in this page, and a strip on top says
// what the runner adds, with its download, a button that opens the view's pane (whatIf.runnerOpen) and, in the view 'connect', Connect itself. Nothing is asked before the
// window opens, and nothing that could raise the browser's prompt before a click on Connect, or on Start with Places ticked in that view (whatIfConnectFirst).
const WHATIF_SEARCH_VIEWS = ['search', 'old'];
const whatIfConnected = () => WHATIF_SEARCH_VIEWS.includes(whatIf.view);
const whatIfPageRuns = () => whatIf.host === 'page' && whatIf.state === 'running';
function whatIfSetView(view) {
    whatIf.view = view;
    const modal = document.getElementById('whatIfModal'), hidden = (v) => !v || v === 'checking', shown = !hidden(modal.dataset.runnerView);
    modal.dataset.runnerView = view;
    for (const part of modal.querySelectorAll('[data-on-view]')) part.hidden = !part.dataset.onView.split(' ').includes(view) || (part.dataset.onBrave !== undefined && (part.dataset.onBrave === 'yes') !== !!navigator.brave);
    if (!whatIfConnected()) whatIf.version = null;
    whatIfDrawVersion();
    whatIfDrawRunnerPanes();
    if (whatIf.host === 'runner' && whatIf.state === 'running' && !whatIf.watch && !whatIfConnected()) { // the runner went with its search: Start is this page's, and the search's rows stand as stopped ones until it is back
        whatIf.state = null; whatIf.lost = whatIf.searchId;
        if (whatIf.status) { whatIf.status = { ...whatIf.status, state: 'stopped' }; whatIfDrawProgress(); }
    }
    document.getElementById('whatIfEngineNote').hidden = view !== 'search' || !runnerEngineDiffers(whatIf.version, runnerEngineOf([...document.scripts].map((s) => s.src)));
    whatIfDrawPlacesTick();
    whatIfDrawSearchButton();
    if (!shown && !hidden(view)) whatIfDrawCharts(); // a chart is as wide as its box, which had no width until now
}

function whatIfDrawRunnerPanes() {
    document.getElementById('whatIfRunnerPanes').hidden = !whatIf.runnerOpen || whatIfConnected();
    document.getElementById('buttonWhatIfRunnerSetup').setAttribute('aria-expanded', String(whatIf.runnerOpen));
}

// 'prompt', 'granted', 'denied', or null when this browser does not know the permission. The first status object is kept: its change (the prompt
// answered, or the site settings) is the one sign the page gets.
async function whatIfPermission() {
    for (const name of RUNNER_PERMISSION_NAMES) {
        try {
            const status = await navigator.permissions.query({ name });
            if (!whatIf.permission) { whatIf.permission = status; status.addEventListener('change', whatIfPermissionChanged); }
            return status.state;
        } catch (err) { /* a name this browser does not know */ }
    }
    return null;
}
function whatIfPermissionChanged() {
    if (whatIf.asking) whatIf.asking.limit(); // the prompt was answered: the request waiting behind it has its time from now
    else if (whatIf.open) whatIfCheckRunner();
}

// /api/version's body, {} for an answer that is an error, null when the request failed. While the browser's prompt is open the request waits behind it,
// so its time limit starts only when the prompt is answered.
async function whatIfAskVersion(permission) {
    const abort = new AbortController();
    let timer = null;
    const asking = { limit: () => { timer ??= setTimeout(() => abort.abort(), RUNNER_TIMEOUT_MS); } };
    if (permission !== 'prompt') asking.limit();
    whatIf.asking = asking;
    try { const { ok, body } = await whatIfRequest('runner', WHATIF_API.version, { signal: abort.signal }); return ok ? body ?? {} : {}; }
    catch (err) { return null; }
    finally { clearTimeout(timer); if (whatIf.asking === asking) whatIf.asking = null; }
}

// Asks the runner for its version, when the rules let it, and puts the view it calls for on show. Runs when the window opens, on a click on Connect
// (connect: the one that may raise the browser's prompt), when the permission changes, and every RUNNER_RETRY_MS while the runner does not answer.
async function whatIfCheckRunner(connect = false) {
    const turn = ++whatIf.turn, current = () => turn === whatIf.turn; // a newer check, or the window closed: this one's answer is dropped
    clearTimeout(whatIf.retry);
    const framed = window.top !== window;
    const permission = framed ? null : await whatIfPermission();
    if (!current()) return;
    const first = runnerOnOpen({ framed, permission });
    if (!first.probe && !(connect && first.view === 'connect')) { whatIfSetView(first.view); return; }
    // What is on show stays while the answer comes, but for a first look (nothing known yet).
    if (first.probe && !whatIf.view) whatIfSetView('checking');
    const buttons = document.querySelectorAll('#whatIfModal [data-runner-connect]');
    for (const b of buttons) b.disabled = true;
    const answer = await whatIfAskVersion(permission);
    for (const b of buttons) b.disabled = false;
    if (!current()) return;
    const after = await whatIfPermission();
    if (!current()) return;
    const view = runnerAfterProbe({ permission: after, answer });
    whatIf.version = WHATIF_SEARCH_VIEWS.includes(view) ? answer : null;
    if (connect && view !== 'connect' && !WHATIF_SEARCH_VIEWS.includes(view)) whatIf.runnerOpen = true; // a click that did not connect opens the pane that says why
    whatIfSetView(view);
    if (whatIfConnected()) {
        if (['runnerGone', 'places.gone'].includes(whatIf.message?.key) || whatIf.message?.key?.startsWith('link.')) whatIfMessage('');
        if (whatIf.pl.away && whatIf.pl.status?.state === 'running' && !whatIfPageRuns()) whatIfPlacesFollow(whatIf.pl.id, false); // the run it was away with: it runs on, or stopped with the runner
        if (answer.search && whatIfEmpty()) whatIfFollow(answer.search, 'runner'); // an older runner does not name it
        whatIfLoadList();
        if (whatIf.host === 'runner' && !whatIf.pending && !whatIf.watch && (whatIf.state === 'running' || (whatIf.searchId && whatIf.lost === whatIf.searchId))) whatIfWatch(whatIf.searchId, 'runner'); // it was away for a moment: its search runs on, or stopped with it
    } else if (view === 'waiting') whatIf.retry = setTimeout(whatIfCheckRunner, RUNNER_RETRY_MS);
}

// The panes' links and buttons, once. The download links are the two constants of runnerDownload.mjs.
function whatIfInitRunnerPanes() {
    const modal = document.getElementById('whatIfModal');
    document.getElementById('linkWhatIfRunner').href = RUNNER_DOWNLOAD_URL;
    document.getElementById('linkWhatIfRunnerLinux').href = RUNNER_ZIP_URL;
    for (const a of modal.querySelectorAll('[data-runner-get]')) a.href = /Linux/.test(navigator.userAgent) ? RUNNER_ZIP_URL : RUNNER_DOWNLOAD_URL;
    document.getElementById('linkWhatIfPage').href = document.getElementById('linkWhatIfPage').textContent = PAGE_URL;
    document.getElementById('whatIfSiteSettings').textContent = runnerSiteSettingsAddress(navigator.userAgent);
    for (const b of modal.querySelectorAll('[data-runner-connect]')) b.addEventListener('click', () => whatIfCheckRunner(true));
    document.getElementById('buttonWhatIfRunnerSetup').addEventListener('click', () => { whatIf.runnerOpen = !whatIf.runnerOpen; whatIfDrawRunnerPanes(); });
    document.getElementById('buttonWhatIfReload').addEventListener('click', () => location.reload());
    modal.addEventListener('hide.bs.modal', () => { whatIf.open = false; whatIf.turn++; clearTimeout(whatIf.retry); });
}

// The window's strings are i18next's common namespace, fetched after the page starts (js/i18n.js): the What-if button shows
// only once they are loaded, so an early open never shows raw keys (TODO row 105).
function whatIfShowButton() {
    const ready = () => i18next.isInitialized && i18next.hasLoadedNamespace('common');
    const show = () => { document.getElementById('buttonWhatIf').style.display = ''; };
    if (ready()) return show();
    const on = () => { if (!ready()) return; i18next.off('initialized', on); i18next.off('loaded', on); show(); };
    i18next.on('initialized', on);
    i18next.on('loaded', on);
}

// The header's version line in the page's language (drawn when the window opens and again on a language change).
function whatIfDrawVersion() { document.getElementById('whatIfVersion').textContent = whatIf.version ? whatIfT('version', { runner: whatIf.version.runner, engine: whatIf.version.engine }) : ''; }

function initWhatIf() {
    whatIfInitRunnerPanes();
    whatIfShowButton();
    { const g = document.getElementById('inputWhatIfMinGain'); if (g.value === '') g.value = String(WHATIF_MIN_GAIN_PCT); } // the default lives in minGain.mjs only
    whatIf.sure = whatIfMakeSure(document.getElementById('whatIfSure'), whatIfT); // 99 % until it is moved (howSure.mjs)
    whatIfAttachTips(document.getElementById('whatIfModal')); // every help mark of the window: one tooltip over everything (tip.mjs)
    // Strings are read when the window opens (the button shows only once they are loaded: whatIfShowButton).
    document.getElementById('whatIfModal').addEventListener('show.bs.modal', () => {
        whatIfDrawVersion(); whatIfRenderChoices(true); whatIfRenderSetup(); whatIfCheckPlayers(); whatIfShowDiff(); whatIfTips(); whatIfShowSetup(); whatIfDrawSearchButton(); whatIfDrawPlacesSetup();
        whatIf.open = true; whatIfCheckRunner(); whatIfLoadList(); whatIfShowCut(); }); // the runner's lists are read once it answers
    document.getElementById('buttonWhatIfEditSetup').addEventListener('click', () => { whatIf.setupOpen = !whatIf.setupOpen; whatIfShowSetup(); });
    document.getElementById('whatIfPlayers').addEventListener('change', (event) => {
        if (event.target.classList.contains('whatif-search')) whatIfSetSearched(event.target.dataset.player, event.target.checked);
        if (whatIf.picks) whatIf.picks.ticked = [...document.querySelectorAll('#whatIfPlayers .whatif-simulate:checked')].map((c) => c.value);
        whatIfRenderSetup(); whatIfCheckPlayers(); });
    document.getElementById('buttonWhatIfSearch').addEventListener('click', whatIfSearchButton);
    document.getElementById('whatIfLevers').addEventListener('change', () => { whatIfShowShrineCaps(); whatIfDrawNoAbilities(); });
    document.getElementById('whatIfLevers').addEventListener('change', (event) => { if (event.target.id !== 'whatIfLever_places') return; whatIf.pl.on = event.target.checked; whatIfDrawPlacesTick(); whatIfDrawSearchButton(); });
    // Zone and tier go both ways: a change in the window sets the page's place at once, with the page's own change events (its Combat Stats and
    // the rest follow); the window takes the page's at each open (whatIfRenderChoices).
    for (const id of ['selectWhatIfGoal', 'selectWhatIfZone', 'selectWhatIfTier']) document.getElementById(id).addEventListener('change', () => { whatIfShowLevers(); if (id !== 'selectWhatIfGoal') whatIfSetPagePlace(); });
    // A setting changed in the window: the button reads Resume or Start on a stopped or failed search (whatIfDrawSearchButton).
    for (const type of ['input', 'change']) document.getElementById('whatIfModal').addEventListener(type, () => { if (whatIfHalted(whatIf.state) || whatIfHalted(whatIfPlacesState())) whatIfDrawSearchButton(); });
    document.getElementById('buttonWhatIfLoad').addEventListener('click', () => whatIfLoadResult());
    document.getElementById('buttonWhatIfBack').addEventListener('click', whatIfBackToSearch);
    whatIfInitPlaces(fold);
    // "Accept current winner" / "Skip <stage>" (the buttons on the race stage that runs now): the runner ends that stage at once, its runs in flight ended (Accept with its pick taken as it is; Skip with nothing taken).
    document.getElementById('whatIfEarlierRows').addEventListener('click', openRow);
    document.getElementById('whatIfProgress').addEventListener('click', async (event) => {
        if (openRow(event)) return;
        const button = event.target.closest('[data-whatif-done]');
        if (!button || !whatIf.searchId) return;
        if (button.disabled) return;
        const pressed = { key: button.dataset.whatifPart, mode: button.dataset.whatifDone };
        whatIf.pressed = pressed; whatIfDrawProgress(); // the press shows at once (both disabled), and stays in every redraw until the stage ends
        const failed = (message) => { if (whatIf.pressed === pressed) whatIf.pressed = null; whatIfMessage(message); whatIfDrawProgress(); };
        try { const { ok, body } = await whatIfRequest(whatIf.host, WHATIF_API.done(whatIf.searchId), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: pressed.mode }) }); if (!ok) failed(whatIfRefusal(body)); else whatIfPollSoon(); }
        catch (err) { failed(whatIfGone(whatIf.host)); }
    });
    // A click on a row of Search progress that has something to open, or on its button (the keyboard's way), opens or closes its chart and list; one on another control in the row does not.
    function openRow(event) {
        const row = event.target.closest('[data-whatif-chart], button, a, .whatif-help') ?? event.target.closest('tr[data-whatif-row]'), stage = row?.dataset.whatifChart ?? row?.dataset.whatifRow;
        if (stage === undefined) return false;
        whatIfToggleRow(stage);
        return true;
    }
    // A fold toggle (data-whatif-more) in the result, the setup warning or the run of places opens or closes its bodies.
    function fold(event) {
        const more = event.target.closest('[data-whatif-more]');
        if (!more) return;
        // One toggle may open several bodies (the ids it lists, space-separated): the first decides, the others follow it.
        const bodies = more.dataset.whatifMore.split(' ').map((id) => document.getElementById(id)).filter(Boolean);
        const hide = !bodies[0].hidden;
        for (const body of bodies) body.hidden = hide;
        whatIfSyncToggles(event.currentTarget);
    }
    document.getElementById('whatIfResult').addEventListener('click', (event) => {
        const button = event.target.closest('[data-whatif-apply]');
        if (button) whatIfApply(button.dataset.whatifApply);
        fold(event);
    });
    document.getElementById('whatIfDiff').addEventListener('click', fold);
    // Every part of the window is drawn again in the new language: the state badge and the Start / Stop button, the progress table, the rounds, the result, the charts.
    const draw = () => {
        if (!i18next.isInitialized) return; // the page's first language, before its texts are loaded: drawn once they are
        whatIfDrawVersion(); whatIfDrawMessage(); whatIfTips(); whatIfRenderChoices(false); whatIfRenderSetup(); whatIfCheckPlayers(); whatIfDrawList(); whatIfDrawSearchButton(); whatIfDrawProgress();
        whatIfShowSetup(); // not only through whatIfShowResult: a search with no report yet has none to draw
        whatIfDrawRounds(whatIf.state === 'running' && !whatIf.resultLoaded);
        if (whatIf.result) whatIfShowResult(whatIf.result, whatIf.resultRunning, whatIf.resultLoaded);
        whatIfDrawCharts();
        whatIfDrawPlacesSetup(); whatIfDrawPlacesRun();
    };
    i18next.on('languageChanged', draw);
    i18next.on('initialized', draw);
}
// #endregion

function initImportExportModal() {
    let exportSetButton = document.getElementById("buttonExportSet");
    exportSetButton.addEventListener("click", (event) => {
        savePreviousPlayer(currentPlayerTabId);
        const activeTab = document.querySelector('#importTab .nav-link.active');
        if (activeTab.id === 'group-combat-tab') {
            doGroupExport();
        } else if (activeTab.id === 'solo-tab') {
            doSoloExport();
        }
    });

    let importSetButton = document.getElementById("buttonImportSet");
    importSetButton.addEventListener("click", (event) => {
        const activeTab = document.querySelector('#importTab .nav-link.active');
        // A text that cannot be imported gets one line in the window; the texts stay in the boxes and nothing on the page changes.
        const wrong = wrongInBoxes(activeTab.id);
        showImportWrong(wrong);
        if (wrong) return;
        let ownExports = {}, slots = [];
        if (activeTab.id === 'group-combat-tab') {
            ({ exports: ownExports, slots } = doGroupImport());
        } else if (activeTab.id === 'solo-tab') {
            doSoloImport();
            slots = [currentPlayerTabId];
        }
        applySlotNames();
        updateState();
        updateUI();
        saveImportedGroup();
        whatIfKeepImportedExports(ownExports);
        resetImportInputs();
        // A successful import closes the popup (a failed one threw above: the popup stays open with the error and the pasted text).
        bootstrap.Modal.getOrCreateInstance(document.getElementById("importExportModal")).hide();
        const names = importedNames(slots, PLAYER_SLOT_IDS.map((id) => playerDataMap[id]), [...document.querySelectorAll('#playerTab .nav-link')].map((tab) => tab.textContent));
        showImportNote(document.getElementById("importNote"), names.length ? i18next.t("common:controls.imported", { names: names.join(", ") }) : "");
    });
    // The line goes once the player types or pastes, changes the tab or opens the window again.
    for (const event of ['input', 'shown.bs.tab', 'show.bs.modal']) document.getElementById('importExportModal').addEventListener(event, () => showImportWrong(null));
}

function wrongInBoxes(tabId) {
    const text = (id) => document.getElementById(id)?.value ?? '';
    return tabId === 'solo-tab' ? wrongInSolo(text('inputSetSolo')) : wrongInGroup(text('inputSetGroupCombatAll'), ['1', '2', '3', '4', '5'].map((i) => text('inputSetGroupCombatplayer' + i)));
}

// `wrong` from src/importCheck.mjs, or null for no line. The box it is about gets a red edge.
function showImportWrong(wrong) {
    const line = document.getElementById('importWrong');
    line.textContent = wrong ? i18next.t('common:controls.' + wrong.text, { group: i18next.t('common:groupCombat'), solo: i18next.t('common:solo') }) : '';
    line.hidden = !wrong;
    for (const box of document.querySelectorAll('#importExportModal input')) box.classList.toggle('is-invalid', box.id === wrong?.box);
}

function resetImportInputs() {
    document.getElementById('inputSetGroupCombatAll').value = '';
    document.getElementById('inputSetGroupCombatplayer1').value = '';
    document.getElementById('inputSetGroupCombatplayer2').value = '';
    document.getElementById('inputSetGroupCombatplayer3').value = '';
    document.getElementById('inputSetGroupCombatplayer4').value = '';
    document.getElementById('inputSetGroupCombatplayer5').value = '';
    document.getElementById('inputSetSolo').value = '';
}

function doGroupExport() {
    try {
        navigator.clipboard.writeText(JSON.stringify(playerDataMap)).then(() => alert("Current Group has been copied to clipboard."));
    } catch (err) {
        alert('Error copying to clipboard: ' + err);
    }
}

function doSoloExport() {
    let zoneSelect = document.getElementById("selectZone");
    let simulationTimeInput = document.getElementById("inputSimulationTime");
    let equipmentArray = [];
    for (const item in player.equipment) {
        if (player.equipment[item] != null) {
            equipmentArray.push({
                "itemLocationHrid": player.equipment[item].gameItem.equipmentDetail.type.replaceAll("equipment_types", "item_locations"),
                "itemHrid": player.equipment[item].hrid,
                "enhancementLevel": player.equipment[item].enhancementLevel
            });
        }
    }
    let playerArray = {
        "attackLevel": player.attackLevel,
        "magicLevel": player.magicLevel,
        "meleeLevel": player.meleeLevel,
        "rangedLevel": player.rangedLevel,
        "defenseLevel": player.defenseLevel,
        "staminaLevel": player.staminaLevel,
        "intelligenceLevel": player.intelligenceLevel,
        "equipment": equipmentArray
    };
    let abilitiesArray = [];
    for (let i = 0; i < 5; i++) {
        let abilityLevelInput = document.getElementById("inputAbilityLevel_" + i);
        let abilityName = document.getElementById("selectAbility_" + i);
        abilitiesArray[i] = { "abilityHrid": abilityName.value, "level": abilityLevelInput.value };
    }
    let drinksArray = [];
    for (let i = 0; i < drinks?.length; i++) {
        drinksArray.push({ "itemHrid": drinks[i] });
    }
    let foodArray = [];
    for (let i = 0; i < food?.length; i++) {
        foodArray.push({ "itemHrid": food[i] });
    }
    let state = {
        player: playerArray,
        food: { "/action_types/combat": foodArray },
        drinks: { "/action_types/combat": drinksArray },
        abilities: abilitiesArray,
        triggerMap: triggerMap,
        zone: zoneSelect.value,
        simulationTime: simulationTimeInput.value,
        houseRooms: player.houseRooms,
        labyrinth: convertLabyrinthUpgradesToExport(player.labyrinthUpgrades),
        guildBuffs: player.guildBuffs,
        achievements: player.achievements
    };
    // The talismans the import carried (not on the screen, no input): kept with the slot, absent when it has none.
    if (player.talismans) state.talismans = player.talismans;
    if (player.guildShrineLevels) state.guildShrineLevels = player.guildShrineLevels;
    try {
        navigator.clipboard.writeText(JSON.stringify(state)).then(() => alert("Current set has been copied to clipboard."));
    } catch (err) {
        alert('Error copying to clipboard: ' + err);
    }
}

// Triggers belong to their kind (abilities, food, drinks): of the ones a player has now, those of each kind an import does not carry, which stay.
function keptTriggers(current, carries) {
    const kept = {};
    for (const hrid in (current ?? {})) {
        const kind = hrid.startsWith("/abilities/") ? "abilities" : itemDetailMap[hrid]?.categoryHrid == "/item_categories/drink" ? "drinks" : "food";
        if (!carries[kind]) kept[hrid] = current[hrid];
    }
    return kept;
}

// A party import writes one player's JSON over what that slot already holds, kind by kind. A kind missing from the import is
// unknown, never empty: the slot keeps its own prior value for it (docs/proposals/what-if.md 4.4 item 2). Not the screen's value:
// the screen still shows the previous tab's player when updateNextPlayer runs. A kind the slot holds nothing for falls back to
// the empty player (EMPTY_PLAYER_DATA).
function mergePlayerImport(priorJson, incomingJson) {
    const empty = JSON.parse(EMPTY_PLAYER_DATA);
    let prior = {};
    try { prior = JSON.parse(priorJson) ?? {}; } catch (err) { prior = {}; }
    const incoming = typeof incomingJson === "string" ? JSON.parse(incomingJson) : (incomingJson ?? {});
    const merged = Object.assign({}, empty, prior);
    merged.player = Object.assign({}, empty.player, prior.player);

    // Skill levels (each one a kind) and gear: per key of the incoming "player".
    const incomingPlayer = Object.assign({}, incoming.player);
    if (!incomingPlayer["meleeLevel"] && incomingPlayer["powerLevel"]) {
        incomingPlayer["meleeLevel"] = incomingPlayer["powerLevel"];
    }
    Object.assign(merged.player, incomingPlayer);

    if (incoming.triggerMap) {
        merged.triggerMap = Object.assign(keptTriggers(merged.triggerMap, { abilities: incoming.abilities, food: incoming.food, drinks: incoming.drinks }), incoming.triggerMap);
    }

    // Guild buffs come under either key; whichever the import carries replaces both, and the guild's shrine levels with them.
    if (incoming.guildCombatBuffLevels || incoming.guildBuffs || incoming.guildShrineLevels) {
        delete merged.guildCombatBuffLevels;
        delete merged.guildBuffs;
        delete merged.guildShrineLevels;
    }

    // Talismans have three places (talismans.js importedTalismans); whichever the import carries replaces them all.
    if (importedTalismans(incoming) !== undefined) {
        delete merged.talismans;
        delete merged.slottedTalismans;
        if (!incoming.player?.slottedTalismans) delete merged.player.slottedTalismans;
    }

    // Every other key present in the import replaces the slot's: food, drinks, abilities, house rooms, achievements, guild buffs,
    // and zone, simulation time, labyrinth, name.
    for (const key of Object.keys(incoming)) {
        if (key === "player" || key === "triggerMap") continue;
        merged[key] = incoming[key];
    }
    merged.gameMode = modeAfterImport(prior, incoming); // undefined: no key in the JSON
    return JSON.stringify(merged);
}

// The one function that builds the page's players from a group (slot id -> that player's JSON, a string or an object): the
// Import button (All players and the per-player boxes) and the restore on page load both call it. The current tab's slot is
// saved first (the screen may hold edits since); the screen is reloaded when the group wrote the current tab's slot.
function importGroupSlots(importMap) {
    savePreviousPlayer(currentPlayerTabId);
    for (const id of Object.keys(importMap)) {
        const slotJson = renameOldItems(typeof importMap[id] === "string" ? importMap[id] : JSON.stringify(importMap[id]));
        playerDataMap[id] = mergePlayerImport(playerDataMap[id], slotJson);
    }
    if (currentPlayerTabId in importMap) {
        updateNextPlayer(currentPlayerTabId);
    }
}

// The non-empty per-player boxes of the Group tab, as a group.
function groupFromPlayerBoxes() {
    const importMap = {};
    for (const i of ['1', '2', '3', '4', '5']) {
        const value = document.getElementById("inputSetGroupCombatplayer" + i)?.value.trim() ?? "";
        if (value) importMap[i] = value;
    }
    return importMap;
}

// Returns { exports: the character exports the import carried (slot id -> export), slots: the slot ids it wrote }, from the all-players field or the per-player fields alike.
function doGroupImport() {
    const value = document.getElementById("inputSetGroupCombatAll")?.value || "";
    // `selected` (slot numbers to tick) and `fight` (zone, tier, kind) travel next to the slots in the all-players field; they are not players
    // (the per-player fields carry neither, so nothing is applied for them).
    const { slots: importMap, selected, fight, exports } = splitGroupImport(value.trim() ? JSON.parse(value) : groupFromPlayerBoxes());
    importGroupSlots(importMap);
    // A party pasted in the all-players field empties every tab it does not carry (the blank player of a fresh page), so no character of an
    // earlier party stays behind in a tab the new one does not fill.
    if (value.trim() && Object.keys(importMap).length) emptySlots(PLAYER_SLOT_IDS.filter((id) => !(id in importMap)));
    const applied = applyGroupSelection(document, { selected, fight });
    if (applied.skipped.length) console.info("Group import: left as it is (the page does not offer it): " + applied.skipped.join(", "));
    return { exports, slots: Object.keys(importMap) };
}

// The character exports an import carried (slot id -> export, from doGroupImport: the all-players field or a per-player field) go to the What-if window's kept exports,
// through whatIfKeepExport, under the name the window shows that player by (so after applySlotNames).
function whatIfKeepImportedExports(exports) {
    const names = whatIfPlayerNames();
    for (const id of Object.keys(exports || {})) {
        const name = names[Number(id) - 1];
        if (name) whatIfKeepExport(name, exports[id]);
    }
}

// The imported group is kept in the browser's own storage (src/savedGroup.mjs) and restored when the page loads.
function browserStorage() {
    try { return window.localStorage; } catch (err) { return null; }
}

// After an Import: the screen's player is saved into its slot, then every slot is kept, replacing the group kept before.
function saveImportedGroup() {
    savePreviousPlayer(currentPlayerTabId);
    keepGroup(browserStorage(), playerDataMap);
}

const PLAYER_SLOT_IDS = ['1', '2', '3', '4', '5'];

// The one place a slot is emptied (a group import that does not carry it, or its tab's Clear button): it becomes the blank player a fresh
// page shows and its tab is named Player N again; the screen is reloaded when it shows one of them. The caller saves the screen first.
function emptySlots(ids) {
    const tabs = document.querySelectorAll('#playerTab .nav-link');
    for (const id of ids) {
        playerDataMap[id] = EMPTY_PLAYER_DATA;
        const tab = tabs[Number(id) - 1];
        if (tab) { tab.textContent = 'Player ' + id; delete tab.dataset.slotName; }
    }
    if (ids.includes(currentPlayerTabId)) updateNextPlayer(currentPlayerTabId);
}

// A tab's Clear button: that tab becomes the blank player, no confirm step. A kept group is rewritten so a reload keeps it blank; with none
// kept (nothing imported yet) nothing is kept.
function clearPlayerTab(id) {
    savePreviousPlayer(currentPlayerTabId);
    emptySlots([id]);
    applySlotNames();
    updateState();
    updateUI();
    if (loadKeptGroup(browserStorage())) saveImportedGroup();
}

// On page load: the kept group (when it is there and of the shape this page writes) goes through the same function as an
// import. A value that is not usable is ignored and the page starts blank.
function restoreImportedGroup() {
    const slots = loadKeptGroup(browserStorage());
    if (!slots) return;
    const before = { ...playerDataMap };
    try {
        importGroupSlots(slots);
        applySlotNames();
        updateState();
        updateUI();
    } catch (err) {
        playerDataMap = before;
        console.warn("The kept group could not be restored: " + err);
    }
}

// Writes an import's abilities list to the ability slots (the one place that does it; the Solo import and the tab load use it).
// The slot follows what the ability is, not the list length: a special ability (an aura, isSpecialAbility in abilityDetailMap; the old aura names
// aqua/flame/sylvan count as the mystic aura) goes to the special slot 0, the others fill slots 1-4 in their order. A list of exactly 5 entries is
// the sim's own shape (slot 0 first, as written, whatever it holds). A list with no special ability leaves slot 0 alone. An entry that is
// missing or null (a list shorter than its slots, or a null inside it) clears its slot (empty ability, level 1). The old aura names become the
// mystic aura in slot 0, and arcane_reflection becomes retribution in any slot.
function applyAbilitySlots(abilities) {
    const list = Object.values(abilities ?? []);
    const oldAuras = ["/abilities/aqua_aura", "/abilities/flame_aura", "/abilities/sylvan_aura"];
    const isSpecial = (entry) => entry != null && (oldAuras.includes(entry.abilityHrid) || abilityDetailMap[entry.abilityHrid]?.isSpecialAbility === true);
    let special = null;
    let normal = list;
    let hasSpecial = false;
    if (list.length == 5) {
        hasSpecial = true;
        special = list[0];
        normal = list.slice(1);
    } else {
        const at = list.findIndex(isSpecial);
        if (at >= 0) {
            hasSpecial = true;
            special = list[at];
            normal = list.filter((_, i) => i != at);
        }
    }
    const write = (abilitySlot, entry) => {
        const abilitySelect = document.getElementById("selectAbility_" + abilitySlot);
        const abilityLevelInput = document.getElementById("inputAbilityLevel_" + abilitySlot);
        if (entry == null) {
            abilitySelect.value = "";
            abilityLevelInput.value = "1";
            return;
        }
        if (abilitySlot == 0 && oldAuras.includes(entry.abilityHrid)) {
            entry.abilityHrid = "/abilities/mystic_aura";
        }
        if (entry.abilityHrid == "/abilities/arcane_reflection") {
            entry.abilityHrid = "/abilities/retribution";
        }
        abilitySelect.value = entry.abilityHrid;
        abilityLevelInput.value = String(entry.level);
    };
    if (hasSpecial) write(0, special);
    for (let i = 0; i < 4; i++) write(i + 1, normal[i]);
}

function doSoloImport() {
    let importSet = document.getElementById("inputSetSolo").value;
    importSet = JSON.parse(renameOldItems(importSet));
    // The character's name goes with the slot (the what-if window and search show it instead of "Player N"), and so does its kind (gameMode).
    playerDataMap[currentPlayerTabId] = withSlotCharacter(playerDataMap[currentPlayerTabId], importSet);
    // A kind missing from the import is unknown, never empty: it leaves what the sim already holds for it
    // (docs/proposals/what-if.md 4.4 item 2; the MWICS Exporter leaves out each kind switched off).
    const importPlayer = importSet.player ?? {};
    ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"].forEach((skill) => {
        let levelInput = document.getElementById("inputLevel_" + skill);
        if (skill == "melee" && !importPlayer["meleeLevel"] && importPlayer["powerLevel"]) {
            importPlayer["meleeLevel"] = importPlayer["powerLevel"];
        }
        if ((skill + "Level") in importPlayer) {
            levelInput.value = importPlayer[skill + "Level"];
        }
    });

    if (Array.isArray(importPlayer.equipment)) {
    ["head", "body", "legs", "feet", "hands", "off_hand", "pouch", "neck", "earrings", "ring", "back", "belt", "charm"].forEach((type) => {
        let equipmentSelect = document.getElementById("selectEquipment_" + type);
        let enhancementLevelInput = document.getElementById("inputEquipmentEnhancementLevel_" + type);
        let currentEquipment = importSet.player.equipment.find(item => item.itemLocationHrid === "/item_locations/" + type);
        if (currentEquipment !== undefined) {
            equipmentSelect.value = currentEquipment.itemHrid;
            enhancementLevelInput.value = currentEquipment.enhancementLevel;
        } else {
            equipmentSelect.value = "";
            enhancementLevelInput.value = 0;
        }
    });

    let weaponSelect = document.getElementById("selectEquipment_weapon");
    let weaponEnhancementLevelInput = document.getElementById("inputEquipmentEnhancementLevel_weapon");
    let mainhandWeapon = importSet.player.equipment.find(item => item.itemLocationHrid === "/item_locations/main_hand");
    let twohandWeapon = importSet.player.equipment.find(item => item.itemLocationHrid === "/item_locations/two_hand");
    if (mainhandWeapon !== undefined) {
        weaponSelect.value = mainhandWeapon.itemHrid;
        weaponEnhancementLevelInput.value = mainhandWeapon.enhancementLevel;
    } else if (twohandWeapon !== undefined) {
        weaponSelect.value = twohandWeapon.itemHrid;
        weaponEnhancementLevelInput.value = twohandWeapon.enhancementLevel;
    } else {
        weaponSelect.value = "";
        weaponEnhancementLevelInput.value = 0;
    }
    }
    const hasDrinks = importSet.drinks != null;
    const hasFood = importSet.food != null;
    if (hasDrinks) importSet.drinks = importSet.drinks["/action_types/combat"] ?? [];
    if (hasFood) importSet.food = importSet.food["/action_types/combat"] ?? [];
    for (let i = 0; i < 3; i++) {
        let drinkSelect = document.getElementById("selectDrink_" + i);
        let foodSelect = document.getElementById("selectFood_" + i);
        if (hasDrinks) {
            if (importSet.drinks[i] != null) {
                drinkSelect.value = importSet.drinks[i].itemHrid.replace('power', 'melee');
            } else {
                drinkSelect.value = "";
            }
        }
        if (hasFood) {
            if (importSet.food[i] != null) {
                foodSelect.value = importSet.food[i].itemHrid;
            } else {
                foodSelect.value = "";
            }
        }
    }

    if (importSet.abilities) {
        applyAbilitySlots(importSet.abilities);
    }

    if (importSet.triggerMap) {
        triggerMap = Object.assign(keptTriggers(triggerMap, { abilities: importSet.abilities, food: hasFood, drinks: hasDrinks }), importSet.triggerMap);
        fixTriggerMap(triggerMap);
    }

    if (importSet.houseRooms) applyHouseRoomsToState(importSet.houseRooms);

    if (importSet.labyrinth) applyLabyrinthUpgradesToState(importSet.labyrinth);
    if (importSet.guildCombatBuffLevels || importSet.guildBuffs) {
        applyGuildBuffsToState(getImportedGuildBuffs(importSet));
    }
    // The guild's level per shrine comes with the guild buffs (the Tracker's guildShrineLevels): an import carrying guild buffs without it clears it.
    if (importSet.guildCombatBuffLevels || importSet.guildBuffs || importSet.guildShrineLevels) setPlayerShrineLevels(importSet.guildShrineLevels);

    // Talismans: a kind missing from the import is unknown, so the slot keeps its own (the Tracker leaves the field out with no talisman data).
    // Talismans in this fork's shape ({ power, lines }) or upstream's (slottedTalismans, at the top level or under player): talismans.js.
    const talismans = importedTalismans(importSet);
    if (talismans !== undefined) setPlayerTalismans(talismans);
    if (importSet.achievements) {
        for (const achievement in importSet.achievements) {
            const field = document.querySelector('[data-achievement-hrid="' + achievement + '"]');
            if (!field) continue;
            if (importSet.achievements[achievement]) {
                field.checked = true;
            } else {
                field.checked = false;
            }
            player.achievements[achievement] = field.checked;
        }
    }
    refreshAchievementStatics();

    if ("zone" in importSet) {
        let zoneSelect = document.getElementById("selectZone");
        zoneSelect.value = importSet["zone"];
    }

    if ("simulationTime" in importSet) {
        let simulationDuration = document.getElementById("inputSimulationTime");
        simulationDuration.value = importSet["simulationTime"];
    }
}

// The screen player's talismans ({ power, lines }, src/combatsimulator/talismans.js; null or absent = none): kept on `player`, so the sim DTO
// (buildSimPlayerDTO) carries them to the engine's one talisman step, and shown read-only with the equipment (src/talismanView.mjs).
function setPlayerTalismans(talismans) {
    if (talismans && Array.isArray(talismans.lines) && talismans.lines.length) player.talismans = talismans;
    else delete player.talismans;
    const box = document.getElementById("talismanView");
    if (!box) return;
    box.innerHTML = talismanViewHtml(player.talismans, (key) => i18next.t(key));
    box.hidden = !box.innerHTML;
}

// The guild's level of each combat shrine ({ <shrine slug>: level }, the Tracker's guildShrineLevels; absent = not known): kept on `player`
// and with the slot, not on the screen. The What-if window fills its empty shrine fields from it (whatIfFillShrineCaps). The sim does not use it.
function setPlayerShrineLevels(levels) {
    if (levels && typeof levels === "object" && !Array.isArray(levels)) player.guildShrineLevels = levels;
    else delete player.guildShrineLevels;
}

function savePreviousPlayer(playerId) {
    let zoneSelect = document.getElementById("selectZone");
    let simulationTimeInput = document.getElementById("inputSimulationTime");
    let equipmentArray = [];
    for (const item in player.equipment) {
        if (player.equipment[item] != null) {
            equipmentArray.push({
                "itemLocationHrid": player.equipment[item].gameItem.equipmentDetail.type.replaceAll("equipment_types", "item_locations"),
                "itemHrid": player.equipment[item].hrid,
                "enhancementLevel": player.equipment[item].enhancementLevel
            });
        }
    }
    let playerArray = {
        "attackLevel": player.attackLevel,
        "magicLevel": player.magicLevel,
        "meleeLevel": player.meleeLevel,
        "rangedLevel": player.rangedLevel,
        "defenseLevel": player.defenseLevel,
        "staminaLevel": player.staminaLevel,
        "intelligenceLevel": player.intelligenceLevel,
        "equipment": equipmentArray
    };
    let abilitiesArray = [];
    for (let i = 0; i < 5; i++) {
        let abilityLevelInput = document.getElementById("inputAbilityLevel_" + i);
        let abilityName = document.getElementById("selectAbility_" + i);
        abilitiesArray[i] = { "abilityHrid": abilityName.value, "level": abilityLevelInput.value };
    }
    let drinksArray = [];
    for (let i = 0; i < drinks?.length; i++) {
        drinksArray.push({ "itemHrid": drinks[i] });
    }
    let foodArray = [];
    for (let i = 0; i < food?.length; i++) {
        foodArray.push({ "itemHrid": food[i] });
    }
    let state = {
        player: playerArray,
        food: { "/action_types/combat": foodArray },
        drinks: { "/action_types/combat": drinksArray },
        abilities: abilitiesArray,
        triggerMap: triggerMap,
        zone: zoneSelect.value,
        simulationTime: simulationTimeInput.value,
        houseRooms: player.houseRooms,
        labyrinth: convertLabyrinthUpgradesToExport(player.labyrinthUpgrades),
        guildBuffs: player.guildBuffs,
        achievements: player.achievements
    };
    // The talismans the import carried (not on the screen, no input): kept with the slot, absent when it has none.
    if (player.talismans) state.talismans = player.talismans;
    if (player.guildShrineLevels) state.guildShrineLevels = player.guildShrineLevels;
    // The slot's character name and kind (carried by an import) are not on the screen; keep what the slot held.
    state = { ...slotCharacter(playerDataMap[playerId]), ...state };
    try {
        playerDataMap[playerId] = JSON.stringify(state);
    } catch (err) {
        alert('Error copying to clipboard: ' + err);
    }
}

function updateNextPlayer(currentPlayerNumber) {
    let playerImportData = playerDataMap[currentPlayerNumber];
    let importSet = JSON.parse(playerImportData);
    setPlayerTalismans(importedTalismans(importSet));
    setPlayerShrineLevels(importSet.guildShrineLevels);
    ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"].forEach((skill) => {
        let levelInput = document.getElementById("inputLevel_" + skill);
        if (skill == "melee" && !importSet.player["meleeLevel"] && importSet.player["powerLevel"]) {
            importSet.player["meleeLevel"] = importSet.player["powerLevel"];
        }
        levelInput.value = importSet.player[skill + "Level"];
    });

    ["head", "body", "legs", "feet", "hands", "off_hand", "pouch", "neck", "earrings", "ring", "back", "belt", "charm"].forEach((type) => {

        let equipmentSelect = document.getElementById("selectEquipment_" + type);
        let enhancementLevelInput = document.getElementById("inputEquipmentEnhancementLevel_" + type);
        let currentEquipment = importSet.player.equipment.find(item => item.itemLocationHrid === "/item_locations/" + type);
        if (currentEquipment !== undefined) {
            equipmentSelect.value = currentEquipment.itemHrid;
            enhancementLevelInput.value = currentEquipment.enhancementLevel;
        } else {
            equipmentSelect.value = "";
            enhancementLevelInput.value = 0;
        }
    });

    let weaponSelect = document.getElementById("selectEquipment_weapon");
    let weaponEnhancementLevelInput = document.getElementById("inputEquipmentEnhancementLevel_weapon");
    let mainhandWeapon = importSet.player.equipment.find(item => item.itemLocationHrid === "/item_locations/main_hand");
    let twohandWeapon = importSet.player.equipment.find(item => item.itemLocationHrid === "/item_locations/two_hand");
    if (mainhandWeapon !== undefined) {
        weaponSelect.value = mainhandWeapon.itemHrid;
        weaponEnhancementLevelInput.value = mainhandWeapon.enhancementLevel;
    } else if (twohandWeapon !== undefined) {
        weaponSelect.value = twohandWeapon.itemHrid;
        weaponEnhancementLevelInput.value = twohandWeapon.enhancementLevel;
    } else {
        weaponSelect.value = "";
        weaponEnhancementLevelInput.value = 0;
    }
    importSet.drinks = importSet.drinks["/action_types/combat"];
    importSet.food = importSet.food["/action_types/combat"];
    for (let i = 0; i < 3; i++) {
        let drinkSelect = document.getElementById("selectDrink_" + i);
        let foodSelect = document.getElementById("selectFood_" + i);
        if (importSet.drinks[i] != null) {
            drinkSelect.value = importSet.drinks[i].itemHrid.replace('power', 'melee');
        } else {
            drinkSelect.value = "";
        }
        if (importSet.food[i] != null) {
            foodSelect.value = importSet.food[i].itemHrid;
        } else {
            foodSelect.value = "";
        }
    }

    applyAbilitySlots(importSet.abilities);

    if (importSet.triggerMap) {
        triggerMap = importSet.triggerMap;
        fixTriggerMap(triggerMap);
    }

    applyHouseRoomsToState(importSet.houseRooms);

    applyLabyrinthUpgradesToState(importSet.labyrinth);
    applyGuildBuffsToState(getImportedGuildBuffs(importSet));

    { // reset all achievements
        let achievements = Object.values(achievementDetailMap);
        for (const detail of Object.values(achievements)) {
            const field = document.querySelector('[data-achievement-hrid="' + detail.hrid + '"]');
            field.checked = false;
            player.achievements[detail.hrid] = false;
        }
    }
    if (importSet.achievements) {
        for (const achievement in importSet.achievements) {
            const field = document.querySelector('[data-achievement-hrid="' + achievement + '"]');
            if (!field) continue;
            if (importSet.achievements[achievement]) {
                field.checked = true;
                player.achievements[achievement] = true;
            } else {
                field.checked = false;
                player.achievements[achievement] = false;
            }
        }
    }
    refreshAchievementStatics();
}

// report: { message, stack } from src/errorReport.mjs; the copied JSON carries both.
function showErrorModal(report) {
    let zoneSelect = document.getElementById("selectZone");
    let simulationTimeInput = document.getElementById("inputSimulationTime");

    let state = {
        error: report.message,
        stack: report.stack,
        player: player,
        food: food,
        drinks: drinks,
        abilities: abilities,
        triggerMap: triggerMap,
        modalTriggers: modalTriggers,
        zone: zoneSelect.value,
        simulationTime: simulationTimeInput.value,
    };

    for (let i = 0; i < 5; i++) {
        let abilityLevelInput = document.getElementById("inputAbilityLevel_" + i);
        state["abilityLevel" + i] = abilityLevelInput.value;
    }

    let errorInput = document.getElementById("inputError");
    errorInput.value = JSON.stringify(state);

    let errorModal = new bootstrap.Modal(document.getElementById("errorModal"));
    errorModal.show();
}

window.prices;

async function fetchPrices() {
    let pricesJson;
    try {
        pricesJson = await fetchMarketplace();
    } catch (error) {
        console.error(error);
        console.log('Error fetching prices');
        return;
    }

    try {

        let btn = document.querySelector('#buttonGetPrices');
        btn.style.backgroundColor = 'green';

        const priceTmp = pricesJson['marketData'];
        window.prices = {};
        for (const item in itemDetailMap) {
            const hrid = itemDetailMap[item].hrid;
            if (hrid in priceTmp) {
                window.prices[hrid] = { "ask": -1, "bid": -1, "vendor": itemDetailMap[item].sellPrice };
                if (priceTmp[hrid]['0']) {
                    window.prices[hrid].ask = priceTmp[hrid]['0'].a;
                    window.prices[hrid].bid = priceTmp[hrid]['0'].b;
                }
            }
        } 

        addDerivedPrices(window.prices, openableLootDropMap, { cowbells: countCowbells() }); // Coin, Cowbells and the treasure chests: no market row of their own

    } catch (error) {
        console.error(error);
    }
}

document.getElementById("buttonGetPrices").onclick = async () => {
    await fetchPrices();
    redrawPricedResults();
};

// A price cell of the tables under the results. What is typed counts once it is a price (a number, 0 or more, as for a typed drop price); until then
// the last price stays in use, and a cell left with no price in it shows that one again.
const isPriceCell = (element) => element.tagName == "TD" && element.parentNode.parentNode.parentNode.classList.value.includes('profit-table');
const typedPrice = (text) => cleanTypedPrices({ price: text }).price;

document.addEventListener("focusin", (e) => {
    if (isPriceCell(e.target)) e.target.dataset.price ??= e.target.innerText;
});
document.addEventListener("focusout", (e) => {
    if (isPriceCell(e.target) && typedPrice(e.target.innerText) === undefined) e.target.innerText = e.target.dataset.price;
});

// A price as its cell shows it: at most two decimals, as a price that is worked out (a chest, a Cowbell) can end in 0.0000000002. The totals use the exact price.
const priceText = (price) => String(Math.round(price * 100) / 100);

// The results on the page drawn again at the prices and price settings of now: the last single result and the last multi-zone table, with their own
// drops. No simulation runs. Every change of a price setting (Price Settings, a typed drop price) goes through here.
function redrawPricedResults() {
    if (Object.keys(currentSimResults).length !== 0) showSimulationResult(currentSimResults);
    if (shownAllSims) {
        showAllSimulationResults(shownAllSims.simResults, shownAllSims.players);
        if (currentSortColumn !== null) sortTable('allZonesData', currentSortColumn, currentSortDirection);
    }
    updateContent();
}
for (const id of ['selectPrices_consumables', 'selectPrices_drops']) document.getElementById(id).addEventListener('change', redrawPricedResults);

// Price Settings: whether a loose Cowbell counts as Coin (src/unitPrice.mjs addDerivedPrices), off by default, kept in the browser. A change sets the
// prices that follow from it anew (a price typed for a Cowbell or a chest goes); a What-if search reads it at its start.
const COUNT_COWBELLS_KEY = 'countCowbells';
const countCowbellsToggle = document.getElementById('countCowbellsToggle');
countCowbellsToggle.checked = localStorage.getItem(COUNT_COWBELLS_KEY) === 'true';
function countCowbells() { return countCowbellsToggle.checked; }
countCowbellsToggle.addEventListener('change', () => {
    localStorage.setItem(COUNT_COWBELLS_KEY, countCowbells());
    if (window.prices) addDerivedPrices(window.prices, openableLootDropMap, { cowbells: countCowbells() });
    redrawPricedResults();
});

document.addEventListener("input", (e) => {
    let element = e.target;
    if (isPriceCell(element)) {
        let tableId = element.parentNode.parentNode.parentNode.id;
        let row = element.parentNode.querySelectorAll('td');
        let item = row[0].getAttribute('data-i18n').split('.')[1];
        let newPrice = typedPrice(element.innerText);
        if (newPrice === undefined) return;

        let revenueSetting = document.getElementById('selectPrices_drops').value;
        let expensesSetting = document.getElementById('selectPrices_consumables').value;

        if (tableId == 'expensesTable') {
            updateTable('expensesTable', item, newPrice);
            if (revenueSetting == expensesSetting) {
                updateTable('revenueTable', item, newPrice);
                updateTable('noRngRevenueTable', item, newPrice);
            }
            if (window.prices) {
                if (!window.prices[item]) window.prices[item] = { "ask": -1, "bid": -1, "vendor": itemDetailMap[item].sellPrice };
                if (expensesSetting == 'bid') {
                    window.prices[item]['bid'] = newPrice;
                } else {
                    window.prices[item]['ask'] = newPrice;
                }
            }
        } else {
            updateTable('revenueTable', item, newPrice);
            updateTable('noRngRevenueTable', item, newPrice);
            if (revenueSetting == expensesSetting) {
                updateTable('expensesTable', item, newPrice);
            }
            if (window.prices) {
                if (!window.prices[item]) window.prices[item] = { "ask": -1, "bid": -1, "vendor": itemDetailMap[item].sellPrice };
                if (revenueSetting == 'bid') {
                    window.prices[item]['bid'] = newPrice;
                } else {
                    window.prices[item]['ask'] = newPrice;
                }
            }
        }

        window.expenses = tableTotal('expensesTable');
        setNumberText(document.getElementById('expensesSpan'), window.expenses);
        window.revenue = tableTotal('revenueTable');
        setNumberText(document.getElementById('revenueSpan'), window.revenue);
        window.noRngRevenue = tableTotal('noRngRevenueTable');
        setNumberText(document.getElementById('noRngRevenueSpan'), window.noRngRevenue);

        window.profit = window.revenue - window.expenses;
        setNumberText(document.getElementById('profitPreview'), window.profit);
        setNumberText(document.getElementById('profitSpan'), window.profit);
        window.noRngProfit = window.noRngRevenue - window.expenses;
        setNumberText(document.getElementById('noRngProfitSpan'), window.noRngProfit);
        setNumberText(document.getElementById('noRngProfitPreview'), window.noRngProfit);
        alignNumbers();
    }
});

function updateTable(tableId, item, price) {
    let row = document.querySelector('#' + tableId + ' .' + CSS.escape(item));
    if (row == null) {
        return;
    }

    row = row.querySelectorAll('td');
    let priceTd = row[1];
    let amountTd = row[2];
    let totalTd = row[3];
    // The amount comes from the cell's exact value (data-amount), never its text.
    let newTotal = price * Number(amountTd.dataset.amount);

    if (priceTd.innerText != price) {
        priceTd.innerText = price;
    }
    priceTd.dataset.price = price;
    // The total shows formatted (numberHtml: exact value on hover, ISO toggle refreshes it); the exact value stays in data-total.
    totalTd.innerHTML = numberHtml(newTotal);
    totalTd.dataset.total = newTotal;
}

// The sum of a price table's rows, from their exact totals.
function tableTotal(tableId) {
    return [...document.querySelectorAll('#' + tableId + ' [data-total]')].reduce((sum, td) => sum + Number(td.dataset.total), 0);
}

// #endregion

function initPatchNotes() {
    renderPatchNotes();
    // The language switcher in js/i18n.js calls its own updateContent, so redraw on the event instead.
    i18next.on('languageChanged', renderPatchNotes);
}

function renderPatchNotes() {
    const patchNotesRows = document.getElementById("patchNotes");
    patchNotesRows.replaceChildren();
    const shownLanguage = i18next.language || "en";
    const lang = shownLanguage.startsWith("zh") ? "zh" : shownLanguage.startsWith("pt") ? "pt" : "en";
    for (const pn in patchNote) {
        const patchNoteContainer = document.createElement("div");
        patchNotesRows.setAttribute('class', 'col-12 mb-4');

        // An entry is either upstream's plain list of notes (all from shykai's fork, checked
        // against git history) or { fork, notes } for an entry from another fork.
        const entry = Array.isArray(patchNote[pn]) ? { fork: "shykai", notes: patchNote[pn] } : patchNote[pn];
        // This fork's machine translation (patchNote.i18n.json), when the shown language is not the entry's own.
        const tr = patchNoteI18n[pn];
        const shown = tr && tr.from !== lang && tr[lang] ? tr[lang] : null;
        const patchNoteElement = document.createElement("h6");
        patchNoteElement.innerHTML = shown ? shown.title : pn;
        const forkBadge = document.createElement("span");
        forkBadge.className = "badge bg-secondary ms-2";
        forkBadge.textContent = entry.fork;
        patchNoteElement.appendChild(forkBadge);
        if (shown) {
            const mtLabel = document.createElement("small");
            mtLabel.className = "text-muted fst-italic ms-2 fw-normal";
            mtLabel.textContent = patchNoteI18n._label[lang];
            patchNoteElement.appendChild(mtLabel);
        }
        const patchNoteList = document.createElement("ul");
        for (const note of (shown ? shown.notes : entry.notes)) {
            const noteElement = document.createElement("li");
            noteElement.innerHTML = note;
            patchNoteList.appendChild(noteElement);
        }
        patchNoteContainer.appendChild(patchNoteElement);
        patchNoteContainer.appendChild(patchNoteList);

        patchNotesRows.appendChild(patchNoteContainer);
    }
}

function initExtraBuffSection() {
    // mooPass
    let mooPassToggle = document.getElementById("mooPassToggle");
    let mooPass = localStorage.getItem('mooPass');
    if (mooPass) {
        mooPassToggle.checked = mooPass === 'true';
    }
    mooPassToggle.onchange = () => {
        localStorage.setItem('mooPass', mooPassToggle.checked);
    }
    
    // comExp
    let comExpToggle = document.getElementById("comExpToggle");
    let comExpInput = document.getElementById("comExpInput");
    let comExp = localStorage.getItem('comExp');
    if (comExp) {
        let comExpNumber = Number(comExp);
        if (comExpNumber > 0) {
            comExpToggle.checked = true;
            comExpInput.value = comExpNumber;
        } else {
            comExpToggle.checked = false;
            comExpInput.disabled = true;
        }
    }
    const updateComExp = () => {
        if (comExpToggle.checked) {
            let comExp = Number(comExpInput.value);
            localStorage.setItem('comExp', comExp); 
            comExpInput.disabled = false;
        } else {
            localStorage.setItem('comExp', 0);
            comExpInput.disabled = true;
        }
    }
    comExpToggle.onchange = updateComExp;
    comExpInput.onchange = updateComExp;

    // comDrop
    let comDropToggle = document.getElementById("comDropToggle");
    let comDropInput = document.getElementById("comDropInput");
    let comDrop = localStorage.getItem('comDrop');
    if (comDrop) {
        let comDropNumber = Number(comDrop);
        if (comDropNumber > 0) {
            comDropToggle.checked = true;
            comDropInput.value = comDropNumber;
        } else {
            comDropToggle.checked = false;
            comDropInput.disabled = true;
        }
    }
    const updateComDrop = () => {
        if (comDropToggle.checked) {
            let comDrop = Number(comDropInput.value);
            localStorage.setItem('comDrop', comDrop); 
            comDropInput.disabled = false;
        } else {
            localStorage.setItem('comDrop', 0);
            comDropInput.disabled = true;
        }
    }
    comDropToggle.onchange = updateComDrop;
    comDropInput.onchange = updateComDrop;

    // personalBuffs
    const personalBuffKeys = [
        "/items/seal_of_combat_drop",
        "/items/seal_of_attack_speed",
        "/items/seal_of_cast_speed",
        "/items/seal_of_damage",
        "/items/seal_of_critical_rate",
        "/items/seal_of_wisdom",
        "/items/seal_of_rare_find",
    ];
    const personalBuffsTable = document.getElementById('personalBuffsBox');
    const personalBuffsByPlayerTable = document.getElementById('personalBuffsByPlayerBox');
    const personalBuffsModeGroup = document.getElementById('personalBuffsModeGroup');
    const personalBuffsToggle = document.getElementById("personalBuffsToggle");

    const getPersonalBuffName = (buffHrid) => {
        let key = "itemNames." + buffHrid;
        return i18next.exists(key) ? i18next.t(key) : buffHrid;
    };

    for (const buff of personalBuffKeys) {
        const buffDiv = document.createElement('div');
        buffDiv.className = 'form-check form-switch mb-1';
        const buffInput = document.createElement('input');
        buffInput.className = 'form-check-input';
        buffInput.type = 'checkbox';
        buffInput.id = buff.split('/').pop() + 'Toggle';
        buffInput.value = buff;
        buffDiv.appendChild(buffInput);
        const buffLabel = document.createElement('label');
        buffLabel.className = 'form-check-label';
        buffLabel.setAttribute('for', buffInput.id);
        buffLabel.textContent = getPersonalBuffName(buff);
        buffLabel.setAttribute("data-i18n", "itemNames." + buff);
        buffDiv.appendChild(buffLabel);

        personalBuffsTable.appendChild(buffDiv);
    }

    // 按玩家分列的个人增益表
    const personalBuffsTableElement = document.createElement('table');
    personalBuffsTableElement.className = 'table table-sm align-middle mb-0';
    const tableHead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const headLabelCell = document.createElement('th');
    headLabelCell.scope = 'col';
    headRow.appendChild(headLabelCell);
    for (let playerIndex = 1; playerIndex <= 5; playerIndex++) {
        const headCell = document.createElement('th');
        headCell.scope = 'col';
        headCell.className = 'text-center';
        headCell.dataset.playerCol = playerIndex;
        headCell.textContent = 'P' + playerIndex;
        headRow.appendChild(headCell);
    }
    tableHead.appendChild(headRow);
    personalBuffsTableElement.appendChild(tableHead);

    const tableBody = document.createElement('tbody');
    for (const buff of personalBuffKeys) {
        const row = document.createElement('tr');
        const labelCell = document.createElement('td');
        labelCell.textContent = getPersonalBuffName(buff);
        labelCell.setAttribute("data-i18n", "itemNames." + buff);
        row.appendChild(labelCell);
        for (let playerIndex = 1; playerIndex <= 5; playerIndex++) {
            const cell = document.createElement('td');
            cell.className = 'text-center';
            cell.dataset.playerCell = playerIndex;
            const input = document.createElement('input');
            input.className = 'form-check-input';
            input.type = 'checkbox';
            input.value = buff;
            input.id = 'personalBuff_player' + playerIndex + '_' + buff.split('/').pop();
            input.dataset.player = playerIndex;
            cell.appendChild(input);
            row.appendChild(cell);
        }
        tableBody.appendChild(row);
    }
    personalBuffsTableElement.appendChild(tableBody);
    personalBuffsByPlayerTable.appendChild(personalBuffsTableElement);

    const updatePersonalBuffsPlayerColumns = () => {
        const tableElement = personalBuffsByPlayerTable.querySelector('table');
        if (!tableElement) return;
        for (let playerIndex = 1; playerIndex <= 5; playerIndex++) {
            const playerCheckbox = document.getElementById('player' + playerIndex);
            const visible = !playerCheckbox || playerCheckbox.parentElement.style.display !== 'none';
            tableElement.querySelectorAll('[data-player-col="' + playerIndex + '"], [data-player-cell="' + playerIndex + '"]')
                .forEach((cell) => cell.classList.toggle('d-none', !visible));
        }
    };

    const updatePersonalBuffsModeVisibility = () => {
        const mode = document.querySelector('input[name="personalBuffsMode"]:checked').value;
        personalBuffsModeGroup.classList.toggle('d-none', !personalBuffsToggle.checked);
        personalBuffsTable.classList.toggle('d-none', !personalBuffsToggle.checked || mode !== 'global');
        personalBuffsByPlayerTable.classList.toggle('d-none', !personalBuffsToggle.checked || mode !== 'personal');
        updatePersonalBuffsPlayerColumns();
    };

    personalBuffsToggle.onchange = updatePersonalBuffsModeVisibility;
    document.querySelectorAll('input[name="personalBuffsMode"]').forEach((radio) => {
        radio.onchange = updatePersonalBuffsModeVisibility;
    });
    const simDungeonToggle = document.getElementById('simDungeonToggle');
    if (simDungeonToggle) {
        simDungeonToggle.addEventListener('change', () => {
            setTimeout(updatePersonalBuffsPlayerColumns, 0);
        });
    }

    updatePersonalBuffsModeVisibility();
}

function getPersonalBuffSelection() {
    if (!document.getElementById("personalBuffsToggle").checked) {
        return { mode: "global", buffs: [], byPlayer: {} };
    }

    const mode = document.querySelector('input[name="personalBuffsMode"]:checked').value;
    if (mode === "global") {
        let buffs = [];
        document.getElementById("personalBuffsBox").querySelectorAll("input").forEach((buff) => {
            if (buff.checked) {
                buffs.push(buff.value);
            }
        });
        return { mode: "global", buffs: buffs, byPlayer: {} };
    }

    let byPlayer = {};
    document.getElementById("personalBuffsByPlayerBox").querySelectorAll("input").forEach((buff) => {
        if (buff.checked) {
            let player = buff.dataset.player;
            if (!byPlayer[player]) {
                byPlayer[player] = [];
            }
            byPlayer[player].push(buff.value);
        }
    });
    return { mode: "personal", buffs: [], byPlayer: byPlayer };
}


// The Combat Stats panel shows the engine's time-0 stats, so every input that feeds a permanent buff
// (house rooms, labyrinth upgrades, guild buffs, achievements, Moo Pass, community and personal buffs, drinks, abilities and their levels,
// the zone or labyrinth and its crates) refreshes it. Element handlers run first, so the state is current.
const combatStatsBuffInputs = [
    "#houseRoomsList", "#labyrinthUpgradesList", "#guildBuffsList", "#achievementsList",
    "#mooPassToggle", "#comExpToggle", "#comExpInput", "#comDropToggle", "#comDropInput",
    "#personalBuffsToggle", "#personalBuffsBox", "#personalBuffsByPlayerBox", 'input[name="personalBuffsMode"]',
    ...[0, 1, 2].map((i) => "#selectDrink_" + i),
    ...[0, 1, 2, 3, 4].flatMap((i) => ["#selectAbility_" + i, "#inputAbilityLevel_" + i]),
    "#selectZone", "#selectDungeon", "#selectDifficulty", "#simDungeonToggle",
    "#simLabyrinthToggle", "#simAllLabyrinthsToggle", "#selectLabyrinth", "#inputRoomLevel",
    ...Object.keys(LabyrinthSupplyItems).map((categoryKey) => "#select" + categoryKey),
].join(", ");

function initCombatStatsRefresh() {
    for (const type of ["input", "change"]) {
        document.addEventListener(type, (event) => {
            if (event.target.closest?.(combatStatsBuffInputs)) {
                updateCombatStatsUI();
            }
        });
    }
}

function updateState() {
    updateEquipmentState();
    updateLevels();
    updateFoodState();
    updateDrinksState();
    updateAbilityState();
}

function updateUI() {
    updateCombatStatsUI();
    updateFoodUI();
    updateDrinksUI();
    updateAbilityUI();

    updateContent();
}

// Portuguese item and price names are longer than the dropdowns ("Perneiras de Placas Sagradas"): in Portuguese, hovering a
// dropdown shows its full selected name as a tooltip. English and Chinese get no tooltip.
document.addEventListener('mouseover', (event) => {
    const select = event.target.closest?.('select');
    if (!select) return;
    if (document.documentElement.lang === 'pt-BR') {
        select.title = select.options[select.selectedIndex]?.text ?? '';
        select.dataset.hoverName = '1';
    } else if (select.dataset.hoverName) {
        select.removeAttribute('title');
        delete select.dataset.hoverName;
    }
});

const darkModeToggle = document.getElementById('darkModeToggle');
const body = document.body;

// Dark Mode is the default; a stored 'false' (the user turned it off) wins. index.html applies the class before first paint.
if (localStorage.getItem('darkModeEnabled') !== 'false') {
    body.classList.add('dark-mode');
    const tables = document.getElementsByClassName('profit-table');
    for (const table of tables) {
        table.classList.toggle('table-striped');
    }
    darkModeToggle.checked = true;
}

darkModeToggle.addEventListener('change', () => {
    body.classList.toggle('dark-mode');
    const tables = document.getElementsByClassName('profit-table');
    for (const table of tables) {
        table.classList.toggle('table-striped');
    }
    localStorage.setItem('darkModeEnabled', darkModeToggle.checked);
});

// ISO number display (1 234, 1.79 %): off by default, remembered like Dark Mode.
const isoNumbersToggle = document.getElementById('isoNumbersToggle');
isoNumbersToggle.checked = localStorage.getItem('isoNumbersEnabled') === 'true';
setNumberFormatSettings({ iso: isoNumbersToggle.checked });

// Rules: live / test server (dataSet.js): the page loads with the saved set; a change saves it and reloads the page.
const rulesSetSelect = document.getElementById('rulesSetSelect');
rulesSetSelect.value = currentRules();
// While no test patch is out, both choices give the same results: the switch says so.
document.getElementById('rulesSameNote').hidden = rulesDiffer();
rulesSetSelect.addEventListener('change', () => { localStorage.setItem(RULES_STORAGE_KEY, rulesSetSelect.value); location.reload(); });
// The unverified rules: toggles (upstream's reading as default, kept in the browser) and notes. They apply under both sets, so they always show.
const UNVERIFIED_STORAGE_KEY = 'unverifiedRules';
const UNVERIFIED_DEFAULTS = { ...UNVERIFIED_RULES, SPECIAL_ONCE_AT_BEST_GRADE: UNIQUE_SETTINGS.SPECIAL_ONCE_AT_BEST_GRADE };
function getUnverifiedSelection() {
    const out = {};
    document.querySelectorAll('[data-unverified-rule]').forEach((box) => { out[box.dataset.unverifiedRule] = box.checked; });
    return out;
}
(function initUnverifiedRules() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(UNVERIFIED_STORAGE_KEY)) ?? {}; } catch (e) { saved = {}; }
    document.querySelectorAll('[data-unverified-rule]').forEach((box) => {
        const key = box.dataset.unverifiedRule;
        box.checked = typeof saved[key] === 'boolean' ? saved[key] : UNVERIFIED_DEFAULTS[key];
        box.addEventListener('change', () => localStorage.setItem(UNVERIFIED_STORAGE_KEY, JSON.stringify(getUnverifiedSelection())));
    });
    const notes = document.getElementById('unverifiedRulesNotes');
    notes.innerHTML = UNVERIFIED_NOTES.map((key) => `<li data-i18n="common:rulesSwitch.notes.${key}"></li>`).join('');
})();

isoNumbersToggle.addEventListener('change', () => {
    setNumberFormatSettings({ iso: isoNumbersToggle.checked });
    localStorage.setItem('isoNumbersEnabled', isoNumbersToggle.checked);
    refreshFormattedNumbers(document);
});

function updateContent() {
    if (!i18next.isInitialized) return; // before the texts are loaded a tooltip would read "undefined": drawn once they are
    document.querySelectorAll('[data-i18n]').forEach(function (element) {
        const key = element.getAttribute('data-i18n');
        if (key) {
            element.textContent = i18next.t(key);
        }
    });

    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (element) {
        const key = element.getAttribute('data-i18n-placeholder');
        if (key) {
            element.placeholder = i18next.t(key);
        }
    });

    document.querySelectorAll('[data-i18n-title]').forEach(function (element) {
        const key = element.getAttribute('data-i18n-title');
        if (key) {
            element.title = i18next.t(key);
        }
    });

    document.querySelectorAll('option[data-i18n]').forEach(function (element) {
        const key = element.getAttribute('data-i18n');
        if (key) {
            element.textContent = i18next.t(key);
        }
    });
}
// js/i18n.js draws the page's texts itself, without the tooltips.
i18next.on('initialized', updateContent);
i18next.on('languageChanged', updateContent);

initEquipmentSection();
initHouseRoomsModal();
initLabyrinthUpgradesModal();
initGuildBuffsModal();
initAchievementsModal();
initLevelSection();
initFoodSection();
initDrinksSection();
initAbilitiesSection();
initZones();
initDungeons();
initLabyrinth();
initTriggerModal();
initSimulationControls();
initEquipmentSetsModal();
initErrorHandling();
initImportExportModal();
initWhatIf();
initDamageDoneTaken();
initPatchNotes();
initExtraBuffSection();
initCombatStatsRefresh();
initHpMpVisualization();

updateState();
updateUI();
restoreImportedGroup();
