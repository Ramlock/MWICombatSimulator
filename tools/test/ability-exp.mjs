// Test: the abilities' part of the results' experience list (src/abilityExp.mjs): casts, experience and days to the next level, on made-up figures.
// Usage: node tools/test/run-tests.mjs ability-exp.mjs        Exit code 0 on pass, 1 on fail.
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
register(pathToFileURL(path.join(root, 'tools/calibration/hooks.mjs')).href);
const mod = (p) => import(pathToFileURL(path.join(root, p)).href);
const { abilityExpRows, abilityExpHtml, abilityLevelsOf } = await mod('src/abilityExp.mjs');
const { abilityXp, abilityClock, daysToNextLevel, levelOn, ABILITY_XP_PER_USE } = await mod('src/whatif/payback.mjs');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const XP = read('tools/whatif/levelExperienceTable.json').table;

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra))); if (!cond) failed++; };
const near = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
const A = (n) => '/abilities/' + n;

// ---- The rule and the clock ----
check('0.1 a cast, the same rule the payback clock uses', abilityXp(1240) === 1240 * 0.1 && abilityClock(0, 1240).perDay === abilityXp(1240) && ABILITY_XP_PER_USE === 0.1);
const from60 = abilityClock(XP[59] + 5, 1240 * 24);
check('days to the next level: what is missing to it over what a day gives', near(daysToNextLevel(from60, XP), (XP[60] - XP[59] - 5) / (1240 * 24 * 0.1)));
check('on that day the clock is at the next level, a moment before it is not', levelOn(from60, daysToNextLevel(from60, XP) + 1e-6, XP) === 61 && levelOn(from60, daysToNextLevel(from60, XP) - 1e-6, XP) === 60);
check('no day at the top level, nor with no casts', daysToNextLevel(abilityClock(XP[199], 100), XP) === null && daysToNextLevel(abilityClock(XP[59], 0), XP) === null);

// ---- The rows ----
const uses = { [A('mystic_aura')]: 110, [A('entangle')]: 2480, [A('toxic_pollen')]: 820, [A('fireball')]: 0 };
const levels = { [A('entangle')]: 60, [A('toxic_pollen')]: 70, [A('mystic_aura')]: 50, [A('fireball')]: 20 };
const learned = [{ abilityHrid: A('entangle'), level: 60, experience: XP[59] }, { abilityHrid: A('toxic_pollen'), level: 70, experience: XP[69] + 1 }, { abilityHrid: A('mystic_aura'), level: 48, experience: XP[47] }];
const rows = abilityExpRows({ uses, levels, learned, hours: 2, table: XP });
check('a row per ability cast, most casts first; one never cast has none', rows.map((r) => r.hrid).join() === [A('entangle'), A('toxic_pollen'), A('mystic_aura')].join(), rows);
check('casts and experience are per hour', rows[0].castsPerHour === 1240 && near(rows[0].xpPerHour, 124) && near(rows[2].xpPerHour, 5.5), rows);
check('the days come from the exported experience', near(rows[0].days, (XP[60] - XP[59]) / (124 * 24)) && near(rows[1].days, (XP[70] - XP[69] - 1) / (41 * 24)), rows);
check('no days for an ability simulated at another level than the exported experience has', rows[2].days === null && rows[2].level === 50);
for (const [what, list] of [['no export', undefined], ['an export with no ability list', null], ['an ability not in the list', []], ['an entry with no experience', [{ abilityHrid: A('entangle'), level: 60 }]]])
    check(`${what}: every other column stays, the days are empty`, abilityExpRows({ uses, levels, learned: list, hours: 2, table: XP }).every((r) => r.days === null && r.castsPerHour > 0));
check('a result with no cast count or no time has no rows, and no list', !abilityExpRows({ uses: undefined, levels, hours: 2, table: XP }).length && !abilityExpRows({ uses, levels, hours: 0, table: XP }).length && abilityExpHtml([], String) === '');
check('the levels of a run, from its players; an empty slot is skipped', JSON.stringify(abilityLevelsOf([{ hrid: 'player2', abilities: [null, { hrid: A('entangle'), level: '60' }] }, { hrid: 'player3' }])) === JSON.stringify({ player2: { [A('entangle')]: 60 }, player3: {} }));

// ---- The list's HTML and its texts ----
const html = abilityExpHtml(rows, (h) => h.split('/').pop());
check('every figure carries its exact value', html.includes('data-num="1240"') && html.includes(`data-num="${rows[0].days}"`));
check('an unknown day is an empty cell', /<td class="text-end"><\/td><\/tr>/.test(html));
const keys = [...html.matchAll(/data-i18n="common:simulationResults\.(\w+)"/g)].map((m) => m[1]);
for (const l of ['en', 'pt', 'zh']) {
    const texts = read(`locales/${l}/common.json`).simulationResults;
    check(`${l}: every text of the list is there, and the rule names the figure the code uses`, keys.length >= 6 && keys.every((k) => texts[k]) && texts.abilityExpRule.includes(String(ABILITY_XP_PER_USE)), keys.filter((k) => !texts[k]));
}
process.exit(failed ? 1 : 0);
