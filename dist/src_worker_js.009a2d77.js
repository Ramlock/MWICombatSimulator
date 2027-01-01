"use strict";
(self["webpackChunkmwicombatsimulator"] = self["webpackChunkmwicombatsimulator"] || []).push([["src_worker_js"],{

/***/ "./src/numberFormat.js":
/*!*****************************!*\
  !*** ./src/numberFormat.js ***!
  \*****************************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MAX_COLUMN_DECIMALS: () => (/* binding */ MAX_COLUMN_DECIMALS),
/* harmony export */   alignNumberColumns: () => (/* binding */ alignNumberColumns),
/* harmony export */   cellValue: () => (/* binding */ cellValue),
/* harmony export */   decimalsNeeded: () => (/* binding */ decimalsNeeded),
/* harmony export */   exactNumber: () => (/* binding */ exactNumber),
/* harmony export */   exactUnit: () => (/* binding */ exactUnit),
/* harmony export */   fixedHtml: () => (/* binding */ fixedHtml),
/* harmony export */   formatNumber: () => (/* binding */ formatNumber),
/* harmony export */   formatPercent: () => (/* binding */ formatPercent),
/* harmony export */   formatUnit: () => (/* binding */ formatUnit),
/* harmony export */   numberFormatSettings: () => (/* binding */ numberFormatSettings),
/* harmony export */   numberHtml: () => (/* binding */ numberHtml),
/* harmony export */   parseNumber: () => (/* binding */ parseNumber),
/* harmony export */   percentFixedHtml: () => (/* binding */ percentFixedHtml),
/* harmony export */   percentHtml: () => (/* binding */ percentHtml),
/* harmony export */   percentSign: () => (/* binding */ percentSign),
/* harmony export */   refreshFormattedNumbers: () => (/* binding */ refreshFormattedNumbers),
/* harmony export */   setNumberFormatSettings: () => (/* binding */ setNumberFormatSettings),
/* harmony export */   setNumberText: () => (/* binding */ setNumberText),
/* harmony export */   unitOf: () => (/* binding */ unitOf)
/* harmony export */ });
// Display formatting for numbers shown in the simulator UI. Display only: stored data, exports, URLs and the
// import/export formats keep full precision and never go through this module.
//
// Rules: whole numbers with at least 2 significant figures. The largest suffix (k, M, B, T) whose whole-number mantissa
// still has 2 or more digits is used, and a mantissa up to 9999 is allowed: 9,999 stays, 10,000 is 10k, 111,111 is 111k,
// 1,111,111 is 1,111k, 11,111,111 is 11M. Below 10 a value that is not whole shows the fewest decimals that give it 2
// significant figures (5.3, 0.42, 0.042). Values of 10 and up are whole.
// A column of numbers shares one number of decimals (alignNumberColumns), so the points line up; `decimals` renders a value
// with exactly that many. Percentages take the same rules plus a percent sign. ISO mode (the page's ISO toggle) separates the
// percent sign ("1.79 %") and groups thousands with a space ("1 234"); off, it is "1.79%" and "1,234". The ISO gaps are
// no-break spaces (U+00A0), so "100 %" never wraps onto two lines in a narrow column.

const SUFFIXES = [
    { base: 1e3, suffix: "k" },
    { base: 1e6, suffix: "M" },
    { base: 1e9, suffix: "B" },
    { base: 1e12, suffix: "T" },
];

const MAX_WHOLE_MANTISSA = 9999;
const MIN_SIG_FIGS = 2;
const MAX_COLUMN_DECIMALS = 3;
const PERCENT_MIN_DECIMALS = 1;

// Page-wide settings, set from the UI (the ISO toggle). Pure calls can pass their own options instead:
// { iso } overrides the toggle, { thousandsSeparator } overrides the separator the mode implies,
// { decimals } fixes the decimals of the (mantissa of the) text.
const numberFormatSettings = {
    iso: false,
};

function isIso(options) {
    return options.iso ?? numberFormatSettings.iso;
}

function setNumberFormatSettings(settings) {
    Object.assign(numberFormatSettings, settings);
}

function groupThousands(integerText, separator) {
    return integerText.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

// The suffix a magnitude is written with: none while it rounds to at most 9999, else the smallest suffix whose rounded
// mantissa is at most 9999 (the last, T, takes anything).
function pickScale(abs) {
    if (Math.round(abs) <= MAX_WHOLE_MANTISSA) return { base: 1, suffix: "" };
    for (let i = 0; i < SUFFIXES.length; i++) {
        const { base, suffix } = SUFFIXES[i];
        if (i === SUFFIXES.length - 1 || Math.round(abs / base) <= MAX_WHOLE_MANTISSA) return { base, suffix };
    }
}

// Decimals a magnitude needs on its own: none from 10 up (and for whole numbers), else the fewest that give 2 significant figures.
function ownDecimals(abs) {
    if (abs === 0 || abs >= 10 || Number.isInteger(abs) || pickScale(abs).base !== 1) return 0;
    const rounded = Number(abs.toPrecision(MIN_SIG_FIGS));
    if (rounded >= 10) return 0;
    const places = Math.max(0, MIN_SIG_FIGS - 1 - Math.floor(Math.log10(rounded)));
    const text = rounded.toFixed(places);
    return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "").split(".")[1]?.length ?? 0 : 0;
}

// The decimals a value asks of its column: its own, at least `minDecimals`, at most MAX_COLUMN_DECIMALS.
function decimalsNeeded(value, minDecimals = 0) {
    const number = typeof value === "string" ? Number(value) : value;
    if (typeof number !== "number" || !Number.isFinite(number)) return 0;
    return Math.min(MAX_COLUMN_DECIMALS, Math.max(ownDecimals(Math.abs(number)), minDecimals));
}

function mantissaText(abs, decimals, separator) {
    const fixed = abs.toFixed(decimals);
    const [integerText, fraction] = fixed.split(".");
    return groupThousands(integerText, separator) + (fraction === undefined ? "" : "." + fraction);
}

// The display text of a number. Non-numbers and non-finite values pass through as text.
// ISO mode spaces the magnitude letter like a unit ("301 k", "1 031 k", "12 B"; no-break space). B and T stay the
// game's letters rather than SI G and T.
function formatNumber(value, options = {}) {
    const text = formatNumberAttached(value, options);
    return isIso(options) ? text.replace(/(\d)([kMBT])$/, "$1 $2") : text;
}

// The unit another number is written in to match this one as displayed: { base, decimals } (the suffix's base, 1 for none, and the
// decimals the value shows on its own). Used with the `scale` option.
function unitOf(value) {
    const abs = Math.abs(Number(value));
    return { base: pickScale(abs).base, decimals: ownDecimals(abs) };
}

// `scale` option: write the number in a given unit (base 1, 1e3, 1e6, 1e9, 1e12) with `decimals` decimals (default 0), rounded UP when
// `up` is set (a margin is never written smaller than it is), else to nearest. A whole unit stays (7000 in k is 7k).
function scaledText(number, abs, options, separator) {
    const { suffix } = SUFFIXES.find((s) => s.base === options.scale) ?? { suffix: "" };
    const decimals = options.decimals ?? 0;
    const scaled = abs / options.scale;
    const factor = 10 ** decimals;
    const mantissa = (options.up ? Math.ceil(Math.round(scaled * factor * 1e6) / 1e6) : Math.round(scaled * factor)) / factor;
    return (number < 0 && mantissa !== 0 ? "-" : "") + mantissaText(mantissa, decimals, separator) + suffix;
}

function formatNumberAttached(value, options) {
    const separator = options.thousandsSeparator ?? (isIso(options) ? " " : ",");
    const number = typeof value === "string" ? Number(value) : value;
    if (typeof number !== "number" || !Number.isFinite(number)) return String(value);

    const abs = Math.abs(number);
    if (options.scale !== undefined) return scaledText(number, abs, options, separator);
    const { base, suffix } = pickScale(abs);
    const decimals = options.decimals ?? ownDecimals(abs);
    let shown;
    if (base === 1 && options.decimals === undefined && decimals > 0) {
        // Under 10 with a fraction: 2 significant figures, trailing zeros dropped (5.04 is 5).
        shown = mantissaText(Number(abs.toPrecision(MIN_SIG_FIGS)), decimals, separator);
    } else {
        shown = mantissaText(abs / base, decimals, separator);
    }
    const isZero = Number(shown.replaceAll(separator, "")) === 0;
    return (number < 0 && !isZero ? "-" : "") + shown + suffix;
}

// The inverse of formatNumber, for text a person types. Spaces (plain, no-break U+00A0, narrow no-break U+202F) and commas are thousands
// separators, dropped between digits; a period is the decimal point (the page never writes one as a thousands separator); a suffix
// k, M, B, T (also k K m b t, with or without a space before it) multiplies. Leading and trailing spaces are ignored.
// Returns the number (exact, not rounded), null for empty text (no value) and NaN for anything else (two suffixes, letters, two periods, a
// minus sign): never a silent 0.
const PARSE_SEPARATORS = " ,  ";
const PARSE_PATTERN = new RegExp("^(\\d+(?:[" + PARSE_SEPARATORS + "]\\d+)*)?(\\.\\d*)?[ \\u00a0\\u202f]*([kKmMbBtT])?$");
const PARSE_BASES = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
function parseNumber(text) {
    const trimmed = String(text ?? "").replace(/^[   \t]+|[   \t]+$/g, "");
    if (trimmed === "") return null;
    const match = PARSE_PATTERN.exec(trimmed);
    if (!match) return NaN;
    const [, whole = "", fraction = "", suffix] = match;
    if (whole === "" && fraction.length < 2) return NaN;
    const mantissa = Number((whole.replace(/[ ,  ]/g, "") || "0") + (fraction.length > 1 ? fraction : ""));
    return Number((mantissa * (suffix ? PARSE_BASES[suffix.toLowerCase()] : 1)).toPrecision(15));
}

// A value already in percent units (12.5 for 12.5%).
function formatPercent(value, options = {}) {
    const text = formatNumber(value, options);
    return / [kMBT]$/.test(text) ? text + "%" : text + percentSign(options);
}

// The percent sign as the mode writes it: "%" off, a no-break space and "%" in ISO mode.
function percentSign(options = {}) {
    return isIso(options) ? " %" : "%";
}

// A number followed by a unit ("2.878s"): ISO mode puts a no-break space between them ("2.878 s"), as it does before "%".
function formatUnit(value, unit = "", options = {}) {
    const text = formatNumber(value, options);
    if (!unit) return text;
    if (!isIso(options)) return text + unit;
    // ISO: a magnitude letter joins the unit as its prefix ("123.5 ks", "1.2 Ms"); otherwise a no-break space ("2.878 s").
    return / [kMBT]$/.test(text) ? text + unit : text + " " + unit;
}

// The exact value, for the hover title. It follows the mode like the display text: off "1,234,567.891",
// ISO "1 234 567.891" (no-break spaces).
function exactNumber(value, options = {}) {
    const number = typeof value === "string" ? Number(value) : value;
    if (typeof number !== "number" || !Number.isFinite(number)) return String(value);
    const text = number.toLocaleString("en-US", { maximumSignificantDigits: 15 });
    return isIso(options) ? text.replace(/,/g, " ") : text;
}

// The exact value with its unit, spaced like formatUnit: off "2.87769784172662s", ISO "2.87769784172662 s".
function exactUnit(value, unit = "", options = {}) {
    if (!unit) return exactNumber(value, options);
    return exactNumber(value, options) + (isIso(options) ? " " : "") + unit;
}

function escapeAttribute(text) {
    return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

// HTML for innerHTML sites: the display text with the exact value on hover. `unit` is appended to both.
// The raw value rides along (data-num / data-pct) so refreshFormattedNumbers can re-format after a toggle.
// `minDecimals` (data-min) is the least decimals the column pass gives this kind of number (attack interval: 2).
// `scale` (+ `decimals`) writes it in a fixed unit rounded up (data-scale, data-dec; see scaledText): a margin beside a value, the column pass leaves it be.
function numberHtml(value, unit = "", options = {}) {
    const scaleAttributes = options.scale === undefined ? "" : ' data-scale="' + options.scale + '" data-dec="' + (options.decimals ?? 0) + '"';
    return '<span data-num="' + escapeAttribute(String(value)) + '" data-unit="' + escapeAttribute(unit) + '"' + minAttribute(options.minDecimals) + scaleAttributes +
        ' title="' + escapeAttribute(exactUnit(value, unit)) + '">' + formatUnit(value, unit, options.scale === undefined ? {} : { scale: options.scale, up: true, decimals: options.decimals ?? 0 }) + "</span>";
}

function minAttribute(minDecimals) {
    return minDecimals > 0 ? ' data-min="' + minDecimals + '"' : "";
}

// A percentage with exactly two decimals ("94.10%"), for rows that must line up; the raw value rides along (data-pct2).
function percentFixedHtml(value) {
    return '<span data-pct2="' + escapeAttribute(String(value)) + '" title="' + escapeAttribute(exactNumber(value) + percentSign()) + '">' +
        Number(value).toFixed(2) + percentSign() + "</span>";
}

// A percentage column shows at least one decimal (the column pass honours `minDecimals`, default 1).
function percentHtml(value, options = {}) {
    return '<span data-pct="' + escapeAttribute(String(value)) + '"' + minAttribute(options.minDecimals ?? PERCENT_MIN_DECIMALS) +
        ' title="' + escapeAttribute(exactNumber(value) + percentSign()) + '">' + formatPercent(value) + "</span>";
}

// A number with exactly `decimals` decimals (completed dungeon runs an hour: as many as its margin supports), the exact value on hover. For values under 1,000.
function fixedHtml(value, decimals) {
    return '<span data-fixed="' + escapeAttribute(String(value)) + '" title="' + escapeAttribute(exactNumber(value)) + '">' + Number(value).toFixed(decimals) + "</span>";
}

// For textContent sites: sets the display text and the hover title on an element.
function setNumberText(element, value, unit = "") {
    element.textContent = formatUnit(value, unit);
    element.title = exactUnit(value, unit);
    element.dataset.num = String(value);
    element.dataset.unit = unit;
}

// The number a cell holds, for comparisons and exports: the exact value this module stored (data-num, or a table's
// data-sort-value), never the display text, which can read "12.3k" or "1 234". A cell with no exact value is a bug in how it was built, so this throws rather than reading its text.
function cellValue(cell) {
    const raw = cell.dataset?.num ?? cell.dataset?.sortValue;
    if (raw === undefined || raw === "") throw new Error("cellValue: the cell carries no exact value (data-num / data-sort-value)");
    return Number(raw);
}

const NUMBER_SELECTOR = "[data-num], [data-pct]";

function renderSpan(element, decimals) {
    // A span with a fixed unit (data-scale) keeps it, rounded up, and its own decimals: the column pass does not touch it.
    if (element.dataset.scale !== undefined) {
        element.textContent = formatUnit(element.dataset.num, element.dataset.unit ?? "", { scale: Number(element.dataset.scale), up: true, decimals: Number(element.dataset.dec ?? 0) });
        return;
    }
    const options = decimals === undefined ? {} : { decimals };
    if (element.dataset.pct !== undefined) element.textContent = formatPercent(element.dataset.pct, options);
    else element.textContent = formatUnit(element.dataset.num, element.dataset.unit ?? "", options);
}

function indexIn(parent, child) {
    return Array.prototype.indexOf.call(parent.children, child);
}

// Where a rendered number sits: the cell (a table cell, or a direct child of a `.row`), its container (the table, or the
// parent of the rows) and the cell's index in its row. A number outside both has no column.
function columnOf(element) {
    for (let cell = element; cell.parentElement; cell = cell.parentElement) {
        const parent = cell.parentElement;
        if (parent.tagName === "TR") {
            let container = parent.parentElement;
            while (container && container.tagName !== "TABLE") container = container.parentElement;
            return { cell, container: container ?? parent.parentElement, index: indexIn(parent, cell) };
        }
        if (String(parent.className ?? "").split(/\s+/).includes("row")) return { cell, container: parent.parentElement, index: indexIn(parent, cell) };
    }
    return null;
}

// Every column of numbers under `root` shares one number of decimals, so the points line up: the most any cell of the
// column needs (its own for a value under 10, the kind's minimum), at most MAX_COLUMN_DECIMALS. A column is the same
// position in the rows of one table (or of the `.row`s under one parent); plain numbers, percentages and each unit are
// groups of their own, and a second number in one cell is its own group. Run it after a table renders and after the ISO toggle.
function alignNumberColumns(root) {
    const groups = new Map();
    const perCell = new Map();
    root.querySelectorAll(NUMBER_SELECTOR).forEach((element) => {
        if (element.dataset.scale !== undefined) return;
        const column = columnOf(element);
        if (!column) return;
        const inCell = perCell.get(column.cell) ?? 0;
        perCell.set(column.cell, inCell + 1);
        const kind = element.dataset.pct !== undefined ? "%" : "n" + (element.dataset.unit ?? "");
        const byKey = groups.get(column.container) ?? new Map();
        groups.set(column.container, byKey);
        const key = column.index + "/" + inCell + "/" + kind;
        const members = byKey.get(key) ?? [];
        byKey.set(key, members);
        members.push(element);
    });
    for (const byKey of groups.values()) {
        for (const members of byKey.values()) {
            const decimals = Math.max(...members.map((e) => decimalsNeeded(e.dataset.pct ?? e.dataset.num, Number(e.dataset.min ?? 0))));
            members.forEach((element) => renderSpan(element, decimals));
        }
    }
}

// Re-formats every number this module rendered under `root`, after the settings change, then lines the columns up.
function refreshFormattedNumbers(root) {
    root.querySelectorAll("[data-num]").forEach((element) => {
        element.title = exactUnit(element.dataset.num, element.dataset.unit ?? "");
    });
    root.querySelectorAll("[data-pct2]").forEach((element) => {
        element.textContent = Number(element.dataset.pct2).toFixed(2) + percentSign();
        element.title = exactNumber(element.dataset.pct2) + percentSign();
    });
    root.querySelectorAll("[data-pct]").forEach((element) => {
        element.title = exactNumber(element.dataset.pct) + percentSign();
    });
    root.querySelectorAll(NUMBER_SELECTOR).forEach((element) => renderSpan(element));
    alignNumberColumns(root);
}


/***/ }),

/***/ "./src/worker.js":
/*!***********************!*\
  !*** ./src/worker.js ***!
  \***********************/
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _combatsimulator_combatSimulator__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./combatsimulator/combatSimulator */ "./src/combatsimulator/combatSimulator.js");
/* harmony import */ var _abilityExp_mjs__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./abilityExp.mjs */ "./src/abilityExp.mjs");
/* harmony import */ var _simSetup__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./simSetup */ "./src/simSetup.js");




onmessage = async function (event) {
    switch (event.data.type) {
        case "start_simulation":
            // The setup is inside the try too: a setup the engine refuses (an unknown talisman line, zone or item) must reach the page as an error.
            try {
                (0,_simSetup__WEBPACK_IMPORTED_MODULE_2__.applyRuleSettings)(event.data.extra); // first: the data set and rules the setup reads
                let playersData = event.data.players;
                let players = [];
                let { zone, labyrinth } = (0,_simSetup__WEBPACK_IMPORTED_MODULE_2__.createZoneAndLabyrinth)(event.data.zone, event.data.labyrinth);
                for (let i = 0; i < playersData.length; i++) {
                    players.push((0,_simSetup__WEBPACK_IMPORTED_MODULE_2__.createSimPlayer)(playersData[i], zone, labyrinth, (0,_simSetup__WEBPACK_IMPORTED_MODULE_2__.buildExtraBuffs)(event.data.extra, playersData[i].hrid)));
                }
                let simulationTimeLimit = event.data.simulationTimeLimit;
                let enableHpMpVisualization = event.data.extra.enableHpMpVisualization || false;
                let combatSimulator = new _combatsimulator_combatSimulator__WEBPACK_IMPORTED_MODULE_0__["default"](players, zone, labyrinth, { enableHpMpVisualization });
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
                this.postMessage({ type: "simulation_result", simResult: Object.assign(simResult, { abilityLevels: (0,_abilityExp_mjs__WEBPACK_IMPORTED_MODULE_1__.abilityLevelsOf)(playersData) }) });
            } catch (e) {
                console.log(e);
                this.postMessage({ type: "simulation_error", error: e });
            }
            break;
    }
};


/***/ }),

/***/ "./src/abilityExp.mjs":
/*!****************************!*\
  !*** ./src/abilityExp.mjs ***!
  \****************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   abilityExpHtml: () => (/* binding */ abilityExpHtml),
/* harmony export */   abilityExpRows: () => (/* binding */ abilityExpRows),
/* harmony export */   abilityLevelsOf: () => (/* binding */ abilityLevelsOf)
/* harmony export */ });
/* harmony import */ var _whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./whatif/payback.mjs */ "./src/whatif/payback.mjs");
/* harmony import */ var _numberFormat_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./numberFormat.js */ "./src/numberFormat.js");
// The experience each ability earned in a simulation, and the days to its next level: the "Abilities" part of the results' experience list
// (showExperienceGained in main.js). The rule (0.1 a cast) and the level clock are the payback's own (src/whatif/payback.mjs): one rule for both.
// Pure: it takes the result's counts and returns rows, then HTML. No page, no storage.



// The ability levels a run was made with, per player hrid and ability hrid. The worker puts them beside its result, so a setup changed on the page
// after the run does not change what the list says.
const abilityLevelsOf = (players) => Object.fromEntries((players ?? []).map((p) =>
    [p.hrid, Object.fromEntries((p.abilities ?? []).filter(Boolean).map((a) => [a.hrid, Number(a.level)]))]));

// One row per ability cast, most casts first: { hrid, level, castsPerHour, xpPerHour, days }.
// uses: { <ability hrid>: casts } of the whole run; levels: { <ability hrid>: level } of the run; learned: the learnedAbilities of the player's own
// Tracker export, or null; table: the game's experience table. days is null (an empty cell) when the ability's experience is not known: no
// export, the ability not in it, or an experience of another level than the one simulated. It is null at the top level too.
function abilityExpRows({ uses, levels, learned, hours, table }) {
    if (!(hours > 0)) return [];
    return Object.entries(uses ?? {}).filter(([, casts]) => casts > 0).sort((a, b) => b[1] - a[1]).map(([hrid, casts]) => {
        const level = levels?.[hrid] ?? null, castsPerHour = casts / hours;
        const xp = (Array.isArray(learned) ? learned : []).find((l) => l?.abilityHrid === hrid)?.experience;
        const known = typeof xp === 'number' && Number.isFinite(xp) && (0,_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.levelAt)(xp, table) === level;
        return { hrid, level, castsPerHour, xpPerHour: (0,_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.abilityXp)(castsPerHour), days: known ? (0,_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.daysToNextLevel)((0,_whatif_payback_mjs__WEBPACK_IMPORTED_MODULE_0__.abilityClock)(xp, castsPerHour * 24), table) : null };
    });
}

const COLUMNS = [['abilityExpCasts', 'casts'], ['abilityExpXp', 'EXP'], ['abilityExpDays', 'days to next level']];
const NOTES = [['abilityExpRule', '0.1 EXP a cast. Wisdom does not raise it. Auto attacks give none.'], ['abilityExpNeedsExport', 'Days to next level needs your own Tracker export; without it the column stays empty.']];

// The rows' HTML, '' for none. nameOf(hrid): the ability's English name, for the first draw; the page's translation follows each data-i18n key.
function abilityExpHtml(rows, nameOf) {
    if (!rows.length) return '';
    const own = (key, text) => `<span data-i18n="common:simulationResults.${key}">${text}</span>`;
    const head = COLUMNS.map(([key, text]) => `<th class="text-end">${own(key, text)}</th>`).join('');
    const body = rows.map((r) => `<tr data-ability="${r.hrid}"><td><span data-i18n="abilityNames.${r.hrid}">${nameOf(r.hrid)}</span>${r.level === null ? '' : `, <span class="ability-exp-level">${own('abilityExpLevel', 'level')} ${r.level}</span>`}</td>`
        + `<td class="text-end">${(0,_numberFormat_js__WEBPACK_IMPORTED_MODULE_1__.numberHtml)(r.castsPerHour)}</td><td class="text-end ability-exp-xp">${(0,_numberFormat_js__WEBPACK_IMPORTED_MODULE_1__.numberHtml)(r.xpPerHour)}</td><td class="text-end">${r.days === null ? '' : (0,_numberFormat_js__WEBPACK_IMPORTED_MODULE_1__.numberHtml)(r.days)}</td></tr>`).join('');
    return `<table class="ability-exp"><thead><tr><th><b data-i18n="abilitiesPanel.title">Abilities</b></th>${head}</tr></thead><tbody>${body}</tbody></table>`
        + NOTES.map(([key, text]) => `<div class="ability-exp-note">${own(key, text)}</div>`).join('');
}


/***/ }),

/***/ "./src/whatif/payback.mjs":
/*!********************************!*\
  !*** ./src/whatif/payback.mjs ***!
  \********************************/
/***/ ((__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) => {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   ABILITY_XP_PER_USE: () => (/* binding */ ABILITY_XP_PER_USE),
/* harmony export */   HORIZON_DAYS: () => (/* binding */ HORIZON_DAYS),
/* harmony export */   abilityClock: () => (/* binding */ abilityClock),
/* harmony export */   abilityLevelOn: () => (/* binding */ abilityLevelOn),
/* harmony export */   abilityXp: () => (/* binding */ abilityXp),
/* harmony export */   breakEven: () => (/* binding */ breakEven),
/* harmony export */   daysToNextLevel: () => (/* binding */ daysToNextLevel),
/* harmony export */   evenness: () => (/* binding */ evenness),
/* harmony export */   leadDays: () => (/* binding */ leadDays),
/* harmony export */   levelAt: () => (/* binding */ levelAt),
/* harmony export */   levelOn: () => (/* binding */ levelOn),
/* harmony export */   overPaybackLimit: () => (/* binding */ overPaybackLimit),
/* harmony export */   payback: () => (/* binding */ payback),
/* harmony export */   paybackDays: () => (/* binding */ paybackDays),
/* harmony export */   paybackUnit: () => (/* binding */ paybackUnit),
/* harmony export */   skillClock: () => (/* binding */ skillClock),
/* harmony export */   skillLevelOn: () => (/* binding */ skillLevelOn),
/* harmony export */   stoppingLevel: () => (/* binding */ stoppingLevel),
/* harmony export */   worthIt: () => (/* binding */ worthIt),
/* harmony export */   xpOn: () => (/* binding */ xpOn)
/* harmony export */ });
// The buyer's payback, in one place: the report window (src/whatif/panel.mjs) and the search (tools/whatif/core.mjs, optimize.mjs,
// sure.mjs, rounds.mjs) read it from here, so the figure shown and the figure the limit is checked on are the same.
// The rule (docs/proposals/break-even-payback.md in the project's records, sections 1 and 2; docs/codebase/payback.md):
// - Today is the base: levels, uses per day and XP per hour are today's; nothing else is bought; prices stay today's.
// - The level clock: an ability's level moves by its uses per day (0.1 XP per use), a combat skill's by its XP per hour, against
//   the game's experience table; whole levels only, up to the game's top level (200).
// - A change is a cost, a gain on day one (per day, may be negative) and, for each ability or skill it touches, a lead: whole levels
//   ahead (or behind) on each later day against not making the change, worth a gain per whole level per day.
// - The payback is the first point at which the summed difference (day-one gain plus gain per level times the lead, day by day,
//   losing days counted) covers the cost. One function, payback(); paybackDays and overPaybackLimit are its no-lead case.

// XP one cast of an ability gives that ability.
const ABILITY_XP_PER_USE = 0.1;
// The XP a number of casts gives (a run's, an hour's, a day's): the one place the rule is applied; the results' ability list reads it too (src/abilityExp.mjs).
const abilityXp = (casts) => casts * ABILITY_XP_PER_USE;

// The horizon (design section 5): "no limit" on the Payback limit is a cap of 5 years; past it market prices alone will have moved
// too far for a payback to mean anything.
const HORIZON_DAYS = 5 * 365;

// ---- The level clock ----
// table: the game's experience table (tools/whatif/levelExperienceTable.json `table`): table[i - 1] is the total XP to reach level i,
// so its length is the top level. Passed in, not imported, so this file stays plain for the page's bundle.

// The whole level for a total XP: the highest level whose total the XP reaches (1 at XP 0), never past the table's top.
function levelAt(xp, table) {
    let lo = 0, hi = table.length - 1; // the last index whose total is reached
    if (!(xp >= table[0])) return 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (table[mid] <= xp) lo = mid; else hi = mid - 1; }
    return lo + 1;
}

// A clock: XP now and XP gained per day. The two ways the game gives XP to what the payback follows.
const abilityClock = (xp, usesPerDay) => ({ xp, perDay: abilityXp(usesPerDay) });
const skillClock = (xp, xpPerHour) => ({ xp, perDay: xpPerHour * 24 });

// A clock may have an `extra`: { perDay, days }, more XP a day for its first days only, which stays afterwards (a week of MooPass: tools/whatif/moopass.mjs).
const xpOn = (clock, day) => clock.xp + clock.perDay * day + (clock.extra ? clock.extra.perDay * Math.min(day, clock.extra.days) : 0);

// The whole level of a clock `day` days from now (a day may be fractional).
const levelOn = (clock, day, table) => levelAt(xpOn(clock, day), table);
const abilityLevelOn = (xp, usesPerDay, day, table) => levelOn(abilityClock(xp, usesPerDay), day, table);
const skillLevelOn = (xp, xpPerHour, day, table) => levelOn(skillClock(xp, xpPerHour), day, table);

// The days until a clock reaches its next whole level, from now; null when it never does (no XP coming in, or the top level reached).
function daysToNextLevel(clock, table) {
    const lv = levelAt(clock.xp, table);
    return clock.perDay > 0 && lv < table.length ? (table[lv] - clock.xp) / clock.perDay : null;
}

// The first whole day index after `day` on which the clock's level, read at the middle of that day, differs from its level at the
// middle of `day`; Infinity when it never moves again (no XP coming in, or the top level reached).
function nextMove(clock, day, table) {
    if (!Number.isFinite(clock.xp)) throw new Error('payback: a clock without its XP'); // (the search below would never end)
    const lv = levelOn(clock, day + 0.5, table);
    if (!(clock.perDay > 0) || lv >= table.length) return Infinity;
    let d = Math.max(day + 1, Math.ceil((table[lv] - clock.xp) / clock.perDay - 0.5));
    while (d - 1 > day && levelOn(clock, d - 0.5, table) > lv) d--; // floating safety: the analytic day, checked against the clock itself
    while (levelOn(clock, d + 0.5, table) === lv) d++;
    return d;
}

// The moment after `day` at which the clock reaches its next whole level, a part of a day; Infinity when it never does. For a change with an `extra` clock: its lead
// is hours long, and a reading once a day would see most of it or none by chance.
const MOMENT = 1e-6; // days
function nextMoment(clock, day, table) {
    if (!Number.isFinite(clock.xp)) throw new Error('payback: a clock without its XP');
    const lv = levelOn(clock, day + MOMENT, table), { perDay: more = 0, days = 0 } = clock.extra ?? {};
    if (!(clock.perDay > 0) || lv >= table.length) return Infinity;
    const need = table[lv] - clock.xp, soon = need / (clock.perDay + more);
    return Math.max(day + MOMENT, soon <= days ? soon : (need - more * days) / clock.perDay);
}

// ---- The one function ----
// change: { cost, gain, leads: [{ gainPerLevel, with: clock, without: clock }] }
//   cost: what the change costs, once. gain: the gain per day on day one, before any lead (may be negative; 0 for books alone).
//   leads: one per ability or skill the change touches; its lead on a day is levelOn(with) - levelOn(without), read at the middle
//   of the day (whole levels), worth gainPerLevel per whole level per day. A lead's `knee` (optional, a level): the gain stops there
//   (design 9.1 point 8), so a level past it counts as the knee itself, for the levels bought and the levels that come by themselves alike.
// opts: { table (needed when there are leads), maxDays (the most days looked at; default no end) }.
// Returns the payback in days, or null: null for no cost, a gain that is not a number, or a summed difference that never covers
// the cost within maxDays. Each day's difference accrues evenly through that day, so the figure is the exact crossing point:
// for a change with no lead it is cost / gain (today's figure), and with a lead its ceiling is the first whole day whose summed
// difference covers the cost (the books report's break-even day). The design's "payback day" is the ceiling of what this returns;
// the limit is checked on the figure itself.
function payback(change, { table, maxDays = Infinity } = {}) {
    const { cost, gain } = change;
    if (!(Number.isFinite(cost) && cost > 0) || !Number.isFinite(gain)) return null;
    let sum = 0;
    for (const { from, to, perDay } of spans(change, { table, maxDays })) {
        if (perDay > 0 && sum + perDay * (to - from) >= cost) return from + (cost - sum) / perDay;
        if (to === Infinity) return null;
        sum += perDay * (to - from);
    }
    return null;
}

// The days of a change from its first on, in stretches of one gain per day: { from, to, perDay, levels } (levels: each lead's own, in order), up to maxDays (the last one ends at Infinity with no
// maxDays and no clock that moves again). None when a lead's gain per level is not a number.
function* spans({ gain, leads = [] }, { table, maxDays = Infinity }) {
    if (leads.length && !table) throw new Error('payback: a change with a lead needs the experience table');
    if (leads.some((l) => !Number.isFinite(l.gainPerLevel))) return;
    const clocks = leads.flatMap((l) => [l.with, l.without]);
    const lv = (l, clock, mid) => Math.min(levelOn(clock, mid, table), l.knee ?? Infinity);
    const exact = clocks.some((c) => c.extra), next = exact ? nextMoment : nextMove; // whole days read at their middle, or every level at its moment
    let day = 0;
    while (day < maxDays) {
        const mid = day + (exact ? MOMENT : 0.5);
        const levels = leads.map((l) => lv(l, l.with, mid) - lv(l, l.without, mid));
        const perDay = leads.reduce((a, l, i) => a + l.gainPerLevel * levels[i], gain);
        const end = Math.min(maxDays, ...clocks.map((c) => next(c, day, table))); // the difference holds from `day` up to `end`
        yield { from: day, to: end, perDay, levels };
        day = end;
    }
}

// The payback in days for a change with no lead: the cost over the buyer's gain per day. null unless both are above 0 (a free change
// has nothing to pay back, a change with no positive buyer's gain never does).
const paybackDays = (cost, buyerNet) => payback({ cost, gain: buyerNet });

// Whether a change pays back too slowly for the limit (days; 0, null or undefined = no limit). A free change (cost 0) always passes;
// a change with a cost and no positive buyer's gain has no payback and is over the limit.
function overPaybackLimit(cost, buyerNet, limit) {
    if (!(limit > 0) || !(cost > 0)) return false;
    const days = paybackDays(cost, buyerNet);
    return days === null || days > limit;
}

// ---- A payback as it is shown ----
// Every payback a player reads, in the window and in the report file, is in the unit that reads well and has no decimals: "under" a day; under 60 days whole
// days, the payback day (the ceiling, the first whole day the change has paid for itself); under two years whole months (30.44 days); then whole years; past
// the horizon "over" 5 years. up: the figure is an upper bound (shown after "≤"), so months and years round up too, never below the bound itself. Display only: every comparison, sort and limit reads the days themselves. Not a number: null.
const MONTH_DAYS = 365.25 / 12;
function paybackUnit(days, up = false) {
    const round = up ? Math.ceil : Math.round;
    if (typeof days !== 'number' || !Number.isFinite(days)) return null;
    if (days > HORIZON_DAYS) return { unit: 'over', n: Math.round(HORIZON_DAYS / 365) };
    if (days < 1) return { unit: 'under', n: 1 };
    if (days < 60) return { unit: 'days', n: Math.ceil(days) };
    if (days < 730) return { unit: 'months', n: round(days / MONTH_DAYS) };
    return { unit: 'years', n: round(days / 365.25) };
}

// ---- The evenness check (section 2) ----
// steps: the measured steps of one ability or skill, by level step ascending: [{ levels, gain, se, samples? }] (e.g. +10, +20, +40 ...;
// gain per day against the start, se its standard error; samples, optional: { <seed>: that seed's gain }, the per-seed differences
// against the start on the seed's own start run). Each step is checked against the one before it: the earlier gain against the later
// gain scaled to the earlier step's levels (the +10 gain against half the +20 gain), within `margin` (2) times the standard error of
// their difference. When both steps carry samples on two or more common seeds (the search runs every state of one ability on the same
// seeds, tools/whatif/ladder.mjs), the difference and its true error are taken on those seeds, paired: per seed a - k b, its mean and
// sd / sqrt(n). Otherwise the two errors are taken as independent: sqrt(se_a^2 + (k se_b)^2). The first step that fails ends the
// check: nothing past it is used.
// A check that could not have failed is not called even (design 9.1 point 5): a pair passes "assumed" when both flat shapes would also
// have passed, all of the later step's gain inside the earlier one (a = b) and none of it (a = 0), so it tested nothing.
// Returns { perLevel, perLevelSe, lastEven, flagged, pairs, mark, knee }: perLevel = the last even step's gain over its levels, perLevelSe
// its error over its levels; lastEven = that step; flagged = a step failed (the gain is not even: "for us to rethink our strategy");
// pairs = each check made ({ from, to, diff, seDiff, paired, even, assumed }); mark = 'notEven' (flagged), 'even' (some pair passed
// that could have failed) or 'assumed' (no pair could have failed, one step alone included); knee = flagged: { from, to }, the levels of
// the last even step and of the failed one (the gain stops between them), else null. With no steps: perLevel null, mark null.
function evenness(steps, { margin = 2 } = {}) {
    for (let i = 1; i < steps.length; i++) if (!(steps[i].levels > steps[i - 1].levels)) throw new Error('evenness: steps must rise in levels');
    if (steps.some((s) => !(s.levels > 0) || !Number.isFinite(s.gain) || !(s.se >= 0))) throw new Error('evenness: each step needs levels > 0, a gain and an error');
    if (!steps.length) return { perLevel: null, perLevelSe: null, lastEven: null, flagged: false, pairs: [], mark: null, knee: null };
    const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
    const pairs = [];
    let last = steps[0], flagged = false;
    for (let i = 1; i < steps.length; i++) {
        const a = steps[i - 1], b = steps[i], k = a.levels / b.levels;
        const common = a.samples && b.samples ? Object.keys(a.samples).filter((s) => s in b.samples) : [];
        let diff, seDiff, later;
        const paired = common.length >= 2;
        if (paired) {
            const d = common.map((s) => a.samples[s] - k * b.samples[s]);
            diff = mean(d); seDiff = Math.sqrt(d.reduce((s, v) => s + (v - diff) ** 2, 0) / (d.length - 1) / d.length);
            later = mean(common.map((s) => b.samples[s]));
        } else { diff = a.gain - b.gain * k; seDiff = Math.sqrt(a.se * a.se + (b.se * k) ** 2); later = b.gain; }
        const even = Math.abs(diff) <= margin * seDiff;
        const assumed = even && Math.max(k, 1 - k) * Math.abs(later) <= margin * seDiff;
        pairs.push({ from: a.levels, to: b.levels, diff, seDiff, paired, even, assumed });
        if (!even) { flagged = true; break; }
        last = b;
    }
    const mark = flagged ? 'notEven' : pairs.some((p) => p.even && !p.assumed) ? 'even' : 'assumed';
    return { perLevel: last.gain / last.levels, perLevelSe: last.se / last.levels, lastEven: last, flagged, pairs, mark, knee: flagged ? { from: last.levels, to: pairs.at(-1).to } : null };
}

// Whether a change that costs nothing (or frees Coin: a cost below 0) loses no Coin over maxDays: with the Coin it frees, its days' differences add up to 0 or
// more. False when its gain is not a number.
function losesNothing(change, opts) {
    let sum = Math.max(0, -change.cost), any = false;
    for (const { from, to, perDay } of spans(change, opts)) { any = true; if (perDay !== 0) sum += perDay * (to - from); }
    return any && sum >= 0;
}

// Whether a change is worth making: it pays back within maxDays, or, when it costs nothing, it loses no Coin over them.
const worthIt = (change, opts) => (change.cost > 0 ? payback(change, opts) !== null : losesNothing(change, opts));

// The days until a change that is worth making has earned what it cost, or null when it is not: payback() for one with a cost; for one with none, 0 when it never
// stands below today's setup, else the day from which it no longer does (it loses at first, while its levels come).
function breakEven(change, opts) {
    if (!worthIt(change, opts)) return null;
    if (change.cost > 0) return payback(change, opts);
    let sum = Math.max(0, -change.cost), day = 0;
    for (const { from, to, perDay } of spans(change, opts)) {
        const next = perDay === 0 ? sum : sum + perDay * (to - from);
        if (sum < 0 && next >= 0) day = from - sum / perDay;
        sum = next;
    }
    return day;
}

// How much each lead of a change weighs in its summed difference: at the end of every stretch (the last one at maxDays), the whole levels ahead added up day by
// day since the start, one figure per lead: [{ day, levelDays: [...] }]. The sum up to `day` is gain x day plus each lead's gain per level x its levelDays.
function leadDays(change, opts) {
    const sum = (change.leads || []).map(() => 0), out = [];
    for (const { from, to, levels } of spans(change, opts)) { levels.forEach((n, i) => { sum[i] += n * (to - from); }); out.push({ day: to, levelDays: [...sum] }); }
    return out;
}

// ---- The stopping level (section 2, "What is recommended") ----
// Levels one at a time while the next level alone still pays back within the limit; the top level is the only other end.
// opts: { from (the level today), changeAt(level) -> the change of having `level` instead of today (a change as payback() takes,
//   its leads in the same order and with the same `without` clocks at every level), limit (days: the Payback limit, or the horizon
//   when there is none), measuredTo (the highest level measured: today's level plus the largest step), table, top (default the
//   table's top level) }.
// The next level alone is the change from level n to n + 1: the cost and day-one gain between them, each lead's `with` at n + 1
// against its `with` at n. Returns { level, levels, cost, payback, pastMeasured }: level = where the recommendation stops (from when
// not even one level pays back); levels = level - from; cost and payback = the whole change to that level (payback null with no
// level); pastMeasured = the level lies past measuredTo (the search measures further, part 2).
// A next level that costs nothing more (the books already bought reach it) has no payback to judge: it is taken as long as it loses no Coin over the
// limit, and the walk goes on to the next level that does cost something.
function stoppingLevel({ from, changeAt, limit, measuredTo, table, top = table.length }) {
    const alone = (a, b) => ({ cost: b.cost - a.cost, gain: b.gain - a.gain, leads: (b.leads || []).map((l, i) => ({ ...l, without: a.leads[i].with })) }); // the lead keeps its knee
    const today = { cost: 0, gain: 0, leads: (changeAt(from + 1).leads || []).map((l) => ({ ...l, with: l.without })) };
    let level = from, at = today;
    while (level < top) {
        const next = changeAt(level + 1);
        if (!worthIt(alone(at, next), { table, maxDays: limit })) break;
        level++; at = next;
    }
    return { level, levels: level - from, cost: at.cost, payback: level > from ? payback(at, { table }) : null, pastMeasured: level > measuredTo };
}


/***/ })

}]);
//# sourceMappingURL=src_worker_js.009a2d77.js.map