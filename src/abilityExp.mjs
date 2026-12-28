// The experience each ability earned in a simulation, and the days to its next level: the "Abilities" part of the results' experience list
// (showExperienceGained in main.js). The rule (0.1 a cast) and the level clock are the payback's own (src/whatif/payback.mjs): one rule for both.
// Pure: it takes the result's counts and returns rows, then HTML. No page, no storage.
import { abilityXp, abilityClock, daysToNextLevel, levelAt } from './whatif/payback.mjs';
import { numberHtml } from './numberFormat.js';

// The ability levels a run was made with, per player hrid and ability hrid. The worker puts them beside its result, so a setup changed on the page
// after the run does not change what the list says.
export const abilityLevelsOf = (players) => Object.fromEntries((players ?? []).map((p) =>
    [p.hrid, Object.fromEntries((p.abilities ?? []).filter(Boolean).map((a) => [a.hrid, Number(a.level)]))]));

// One row per ability cast, most casts first: { hrid, level, castsPerHour, xpPerHour, days }.
// uses: { <ability hrid>: casts } of the whole run; levels: { <ability hrid>: level } of the run; learned: the learnedAbilities of the player's own
// Tracker export, or null; table: the game's experience table. days is null (an empty cell) when the ability's experience is not known: no
// export, the ability not in it, or an experience of another level than the one simulated. It is null at the top level too.
export function abilityExpRows({ uses, levels, learned, hours, table }) {
    if (!(hours > 0)) return [];
    return Object.entries(uses ?? {}).filter(([, casts]) => casts > 0).sort((a, b) => b[1] - a[1]).map(([hrid, casts]) => {
        const level = levels?.[hrid] ?? null, castsPerHour = casts / hours;
        const xp = (Array.isArray(learned) ? learned : []).find((l) => l?.abilityHrid === hrid)?.experience;
        const known = typeof xp === 'number' && Number.isFinite(xp) && levelAt(xp, table) === level;
        return { hrid, level, castsPerHour, xpPerHour: abilityXp(castsPerHour), days: known ? daysToNextLevel(abilityClock(xp, castsPerHour * 24), table) : null };
    });
}

const COLUMNS = [['abilityExpCasts', 'casts'], ['abilityExpXp', 'EXP'], ['abilityExpDays', 'days to next level']];
const NOTES = [['abilityExpRule', '0.1 EXP a cast. Wisdom does not raise it. Auto attacks give none.'], ['abilityExpNeedsExport', 'Days to next level needs your own Tracker export; without it the column stays empty.']];

// The rows' HTML, '' for none. nameOf(hrid): the ability's English name, for the first draw; the page's translation follows each data-i18n key.
export function abilityExpHtml(rows, nameOf) {
    if (!rows.length) return '';
    const own = (key, text) => `<span data-i18n="common:simulationResults.${key}">${text}</span>`;
    const head = COLUMNS.map(([key, text]) => `<th class="text-end">${own(key, text)}</th>`).join('');
    const body = rows.map((r) => `<tr data-ability="${r.hrid}"><td><span data-i18n="abilityNames.${r.hrid}">${nameOf(r.hrid)}</span>${r.level === null ? '' : `, <span class="ability-exp-level">${own('abilityExpLevel', 'level')} ${r.level}</span>`}</td>`
        + `<td class="text-end">${numberHtml(r.castsPerHour)}</td><td class="text-end ability-exp-xp">${numberHtml(r.xpPerHour)}</td><td class="text-end">${r.days === null ? '' : numberHtml(r.days)}</td></tr>`).join('');
    return `<table class="ability-exp"><thead><tr><th><b data-i18n="abilitiesPanel.title">Abilities</b></th>${head}</tr></thead><tbody>${body}</tbody></table>`
        + NOTES.map(([key, text]) => `<div class="ability-exp-note">${own(key, text)}</div>`).join('');
}
