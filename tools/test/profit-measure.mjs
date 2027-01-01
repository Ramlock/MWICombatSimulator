// Test: the profit measure's recording side (tools/calibration/recording.mjs) on synthetic records: days at an offset,
// the rate and margins, export choice, the day's main fight, setup drift, and the "no recording after a day played"
// check, which is tested both where it must warn and where it must not; and the engine of each day (tools/calibration/engines.mjs):
// a day cut at a patch, the trend file's sections, and every pinned commit unpacked, loaded and run for a moment; and the recorded figure without
// drop luck (tools/calibration/expected.mjs) on a made drop table whose mean loot is worked out by hand here.
// Usage: node tools/test/profit-measure.mjs        Exit code 0 on pass, 1 on fail.
import * as R from '../calibration/recording.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { ENGINES, dayParts, missingParts, addTrendLine, loadEngine, canRun } from '../calibration/engines.mjs';
import { killRules, lootValueOfKills } from '../calibration/expected.mjs';
let failed = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) failed++; };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
const H = 3600e3;

R.setUtcOffset(-3);
const [s, e] = R.dayBounds('2026-12-10');
check('a day at UTC-3 starts at 03:00 UTC', s === Date.parse('2026-12-10T03:00:00Z') && e - s === 24 * H);
check('dayOf is the inverse of dayBounds', R.dayOf(s) === '2026-12-10' && R.dayOf(s - 1) === '2026-12-09');
check('a day range lists every day', R.dayRange('2026-11-29..2026-12-02').join() === '2026-11-29,2026-11-30,2026-12-01,2026-12-02');

// Rate: blocks proportional to their hours have no spread; the formula otherwise.
const flat = R.ratePerDay([10, 5, 20], [1, 0.5, 2]);
check('a rate with no spread: value per 24 h, margin 0', near(flat.value, 240) && near(flat.margin, 0) && flat.n === 3);
const r = R.ratePerDay([10, 14, 0, 6], [1, 1, 0, 1]);
const R0 = 30 / 3, ss = (10 - R0) ** 2 + (14 - R0) ** 2 + (6 - R0) ** 2, se = Math.sqrt(3 / 2 * ss) / 3;
check('a rate leaves out blocks with no hours and takes the ratio margin', r.n === 3 && near(r.value, 240) && near(r.margin, R.Z99 * se * 24));
const m = R.meanMargin([1, 2, 3, 4]);
check('mean of seeds and its 99 % margin', near(m.value, 2.5) && near(m.margin, R.Z99 * Math.sqrt(5 / 3) / 2) && m.n === 4);
const g = R.gap({ value: 110, margin: 3 }, { value: 100, margin: 4 });
check('a gap adds margins in quadrature', near(g.value, 10) && near(g.margin, 5) && near(g.pct, 10) && near(g.pctMargin, 5));

// Exports: an entry without its player part is no party; a volatile field does not make a new export.
const setup = (name, abil, food) => ({ name, player: { staminaLevel: 1 }, abilities: abil.map(([h, l]) => ({ abilityHrid: '/abilities/' + h, level: l })), food: { '/action_types/combat': food.map((f) => ({ itemHrid: '/items/' + f })) }, drinks: { '/action_types/combat': [] } });
const A = setup('A', [['x', 10], ['y', 5]], ['cake']), B = setup('B', [['z', 7]], ['donut']);
check('an export with a teammate without player part is no party', R.partyFromExport({ 1: A, 2: { name: 'B' }, selected: [1, 2] }) === null);
const p1 = R.partyFromExport({ 1: A, 2: B, selected: [1, 2] }), p2 = R.partyFromExport({ 1: { ...A, profileSeen: 123 }, 2: B, selected: [1, 2] });
check('a party in selected order (selected holds the entries\' keys), the same id when only profileSeen differs', p1.names.join() === 'A,B' && p1.id === p2.id);
check('only the selected entries are the party', R.partyFromExport({ 1: A, 2: B, 3: setup('C', [], []), selected: [1, 3] }).names.join() === 'A,C');
check('a changed setup is a new export', R.partyFromExport({ 1: setup('A', [['x', 11], ['y', 5]], ['cake']), 2: B, selected: [1, 2] }).id !== p1.id);
const exps = [{ t: s - 5 * H, party: p1 }, { t: s + 30 * H, party: p2 }];
check('the newest export at or before the day end is used', R.pickExport(exps, '2026-12-10').t === s - 5 * H && !R.pickExport(exps, '2026-12-10').newerThanDay);
check('a day before every export takes the earliest, marked newer', R.pickExport(exps, '2026-12-01').newerThanDay === true);
const solo = R.partyFromExport({ 1: A, selected: [1] });
const exps2 = [{ t: s - 30 * H, party: p1 }, { t: s - 5 * H, party: solo }];
const fits = (e) => e.fit, loadouts = [{ t: s - 200 * H, party: p1, fit: 2 }, { t: s + 2 * H, party: p1, fit: 2 }, { t: s + 3 * H, party: p2, fit: 2 }, { t: s + 9 * H, party: p1, fit: 1 }, { t: s + 40 * H, party: p1, fit: 2 }];
check('loadouts changed for another fight later that day: the newest export that fits the fight is used', R.pickExport(loadouts, '2026-12-10', 2, undefined, fits).t === s + 3 * H);
check('an export of over a week ago is not used for its fit, nor one from after the day', R.pickExport(loadouts.filter((e) => e.fit === 1 || e.t < s || e.t > s + 24 * H), '2026-12-10', 2, undefined, fits).t === s + 9 * H);
check('an export of another party size is passed over', R.pickExport(exps2, '2026-12-10', 2).t === s - 30 * H && R.pickExport(exps2, '2026-12-10', 1).t === s - 5 * H);

// One day of recording: two fights, the longer is the day's; per block and per slot values.
const win = (start, end, zone, n) => ({ id: `${start}:${n}`, startedAt: start, endedAt: end, zone, tier: 4, n, battles: 1, players: [{ slot: 0, abilities: A.abilities }, { slot: 1, abilities: B.abilities }].slice(0, n) });
const enc = (t, n, coin, used = {}) => ({ key: 'enc:' + t, startedAt: t, endedAt: t + 60e3, players: Array.from({ length: n }, (_, i) => ({ slot: i, loot: { '/items/coin': coin }, consumablesUsed: i === 0 ? used : {} })) });
const rec = { windows: new Map(), encounters: new Map(), snapshots: [] };
for (const w of [win(s - 2 * H, s + 10 * H, 'zoneA', 2), win(s + 12 * H, s + 13 * H, 'zoneB', 1)]) rec.windows.set(w.id, w);
for (const x of [enc(s + 0.5 * H, 2, 100, { '/items/cake': 1 }), enc(s + 1.5 * H, 2, 300, { '/items/tea': 1 }), enc(s + 12.5 * H, 1, 999), enc(s + 20 * H, 2, 5)]) rec.encounters.set(x.key, x);
const value = (loot) => ({ post: loot['/items/coin'] || 0, pre: loot['/items/coin'] || 0, rarePost: 0 });
const cost = (used) => Object.values(used).reduce((a, k) => a + 10 * k, 0);
const d = R.recordedDay(rec, '2026-12-10', value, cost);
check('the main fight is the one with the most recorded hours that day', d.zone === 'zoneA' && d.n === 2 && near(d.hours, 10));
check('the other fight is left out and reported', d.otherEncounters === 1 && d.excluded.length === 1 && near(d.excluded[0].hours, 1) && d.excluded[0].fight === 'zoneB|4|1' && d.excluded[0].runs);
const short = R.recordedDay(rec, '2026-12-10', value, cost, undefined, (z) => z !== 'zoneA');
check('the main fight is picked among those the simulator can run, the longer one it cannot is left out and marked', short.zone === 'zoneB' && short.n === 1 && near(short.hours, 1) && short.encounters === 1 && short.excluded.length === 1 && short.excluded[0].fight === 'zoneA|4|2' && near(short.excluded[0].hours, 10) && !short.excluded[0].runs);
const none = R.recordedDay(rec, '2026-12-10', value, cost, undefined, () => false);
check('a day with no fight the simulator can run: no zone, every fight left out', none.zone === null && none.encounters === 0 && none.otherEncounters === 3 && none.excluded.length === 2 && near(none.hours, 0));
check('a fight outside every window is counted apart', d.unmatched === 1 && d.encounters === 2);
check('block sums per slot: loot minus foods and drinks', d.blocks[0].slots[0].post === 90 && d.blocks[1].slots[0].post === 290 && d.blocks[1].slots[1].post === 300 && near(d.blocks[0].hours, 1) && d.blocks[11].hours === 0);
check('foods and drinks used are listed per slot', d.consumed[0].join() === '/items/cake,/items/tea');

// The monsters whose loot a fight's record holds: all of a completed fight's, none of one left, lost or cut from its loot.
const mon = (hrid, killMs) => ({ hrid, killMs }), got = [{ loot: { '/items/coin': 1 } }, { loot: {} }], nothing = [{ loot: {} }];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check('kills: every monster of a fight all seen killed, with loot or not', same(R.killsOf({ monsters: [mon('a', 5), mon('b', 6), mon('a', 7)], players: nothing }), { a: 2, b: 1 }));
check('kills: a kill not seen counts when anyone got loot, no monster counts when nobody did', same(R.killsOf({ monsters: [mon('a', 5), mon('b', null)], players: got }), { a: 1, b: 1 }) && same(R.killsOf({ monsters: [mon('a', 5), mon('b', null)], players: nothing }), {}));
check('kills: none of a fight whose loot was never recorded', same(R.killsOf({ diffSkipped: true, monsters: [mon('a', 5)], players: nothing }), {}));
const rk = { ...rec, encounters: new Map([...rec.encounters].map(([k, x]) => [k, { ...x, kills: { a: 2, b: 1 } }])) };
const dk = R.recordedDay(rk, '2026-12-10', value, cost);
check('a block holds the kills of its own fights of the main fight, once for the party', same(dk.blocks[0].kills, { a: 2, b: 1 }) && same(dk.blocks[1].kills, { a: 2, b: 1 }) && dk.blocks.slice(2).every((b) => same(b.kills, {})));

// Fights after a window's last snapshot belong to it (same game combat session) and stretch its hours.
const rs = { windows: new Map(), encounters: new Map(), snapshots: [] };
const w1 = { ...win(s + 1 * H, s + 3 * H, 'zoneA', 2), combatStartTime: 'c1' }, w2 = { ...win(s + 5 * H, s + 6 * H, 'zoneA', 2), combatStartTime: 'c1' };
for (const w of [w1, w2]) rs.windows.set(w.id, w);
for (const x of [{ ...enc(s + 2 * H, 2, 10), combatStartTime: 'c1' }, { ...enc(s + 3.5 * H, 2, 10), combatStartTime: 'c1' }, { ...enc(s + 6.5 * H, 2, 10), combatStartTime: 'c1' }]) rs.encounters.set(x.key, x);
const ds = R.recordedDay(rs, '2026-12-10', value, cost);
check('fights after the last snapshot count in their window and stretch its hours', ds.unmatched === 0 && ds.encounters === 3 && near(ds.hours, 4 + 2 / 60)); // 1 h-3.5 h (+1 min) and 5 h-6.5 h (+1 min)

// Drift: a level change, a used item the setup lacks.
const drift = R.setupDrift(A, [{ abilityHrid: '/abilities/x', level: 11 }, { abilityHrid: '/abilities/y', level: 5 }], ['/items/cake', '/items/tea']);
check('drift names a changed ability level and a food not in the setup', drift.length === 2 && drift[0] === 'x 10 -> 11' && drift[1] === 'uses tea, not in setup');
check('no drift when the recording matches the setup', R.setupDrift(A, A.abilities, ['/items/cake']).length === 0);

// An export taken after a window started: a level gained in between is no drift; a window started after the export is compared.
const lv = (start, end, level) => ({ ...win(start, end, 'zoneA', 2), players: [{ slot: 0, abilities: [{ abilityHrid: '/abilities/x', level }, { abilityHrid: '/abilities/y', level: 5 }] }, { slot: 1, abilities: B.abilities }] });
const dayDrift = (wins, exportT) => {
    const rl = { windows: new Map(wins.map((w) => [w.id, w])), encounters: new Map(), snapshots: [] };
    const day = R.recordedDay(rl, '2026-12-10', value, cost);
    return R.setupDrift(A, R.abilitiesAfterExport(day.windows, 0, exportT), ['/items/tea']).join();
};
check('no ability drift when the only window started before the export; the consumables check stays', dayDrift([lv(s + 1 * H, s + 3 * H, 9)], s + 2 * H) === 'uses tea, not in setup');
check('ability drift is found in a window started after the export', dayDrift([lv(s + 1 * H, s + 3 * H, 9), lv(s + 4 * H, s + 5 * H, 11)], s + 2 * H) === 'x 10 -> 11,uses tea, not in setup');

// Community drop buff level from the snapshots' flat boost.
const rc = { snapshots: [{ t: s + H, comFlat: 0.295 }, { t: s + 2 * H, comFlat: 0.285 }, { t: s - H, comFlat: 0.5 }] };
check('community drop level is the day\'s mean level', near(R.communityDropLevel(rc, '2026-12-10'), 19));

// The check: warns when the game page posted that day and no live fight was recorded, or when the log is missing.
const L = (k) => `2026-12-10 10:00:00.000 -03:00 ${k}`;
const chatOnly = [L('start port=1 cursor=yes'), L('POST /v1/lines 200 lines=3 written=3 guild=3 party=0 duplicate=0 rejected=0 refused=0')].join('\n');
const liveCombat = L('POST /v1/combat 200 records=4 accepted=4 duplicate=0 rejected=0');
const testOnly = [L('start port=1'), L('POST /v1/combat 200 records=4 accepted=4 duplicate=0 rejected=0 server=test')].join('\n');
check('warns: chat posted, no live fight recorded', R.checkRecording(chatOnly, 0).warn === true);
check('warns: live combat posted, no live fight in the recording', R.checkRecording(liveCombat, 0).warn === true);
check('no warning: live fights recorded on a day played', R.checkRecording(liveCombat, 120).warn === false);
check('no warning: the page did not post that day', R.checkRecording(L('start port=1'), 0).warn === false);
check('no warning: only the test server was played', R.checkRecording(testOnly, 0).warn === false && R.checkRecording(testOnly, 0).played === false);
check('warns: no helper log for the day', R.checkRecording(null, 0).warn === true);

// The engine of each day, on a made table with two switches: 2026-12-10 12:30 and 2026-12-20 00:00, both at UTC-3.
const T = [{ from: null, commit: 'a'.repeat(40) }, { from: '2026-12-10T15:30:00Z', commit: 'b'.repeat(40) }, { from: '2026-12-20T03:00:00Z', commit: 'c'.repeat(40) }];
const labels = (day) => dayParts(day, T).map((p) => `${p.label}=${p.engine.commit[0]}`).join();
check('a day before every switch is whole, on the first engine', labels('2026-12-09') === '2026-12-09=a');
check('the switch day is cut at the switch, each part on its own engine', labels('2026-12-10') === '2026-12-10 until 12:30=a,2026-12-10 from 12:30=b');
check('the parts of a cut day meet at the switch and cover the day', (([x, y]) => x.start === s && x.end === y.start && y.start === Date.parse(T[1].from) && y.end === e)(dayParts('2026-12-10', T)));
check('a day after a switch is whole, on its engine; a switch at midnight cuts no day', labels('2026-12-11') === '2026-12-11=b' && labels('2026-12-19') === '2026-12-19=b' && labels('2026-12-20') === '2026-12-20=c');

// A part of a day: only its own fights, hours, setup and buff level; the cut hour keeps its time inside the part.
const cutAt = s + 1.25 * H;
const before = R.recordedDay(rec, '2026-12-10', value, cost, [s, cutAt]), after = R.recordedDay(rec, '2026-12-10', value, cost, [cutAt, e]);
check('each part holds only its own fights and hours', before.encounters === 1 && after.encounters === 1 && near(before.hours, 1.25) && near(after.hours, 8.75));
check('the cut hour is shared by its time on each side', near(before.blocks[1].hours, 0.25) && near(after.blocks[1].hours, 0.75) && after.blocks[0].hours === 0 && after.blocks[1].slots[0].post === 290);
check('the parts add up to the day', near(before.hours + after.hours, d.hours) && before.encounters + after.encounters === d.encounters);
const exps3 = [{ t: s + 1 * H, party: p1 }, { t: s + 5 * H, party: p2 }];
check('a part takes the newest export at or before its own end', R.pickExport(exps3, '2026-12-10', 2, [s, cutAt]).t === s + 1 * H && R.pickExport(exps3, '2026-12-10', 2, [cutAt, e]).t === s + 5 * H);
check('a part takes its own buff level', near(R.communityDropLevel(rc, '2026-12-10', [s, s + 1.5 * H]), 20) && near(R.communityDropLevel(rc, '2026-12-10', [s + 1.5 * H, e]), 18));

// The trend file: a new section at each switch, every line written before kept as it is.
const head = ['| Day | Gap |', '| --- | --- |'];
const old = ['# Title', '', 'Text.', '', ...head, '| 2026-12-08 | 1 |', '| 2026-12-10 | 2 |', ''].join('\n');
const t1 = addTrendLine(old, T[1], '| 2026-12-11 | 3 |', head, T);
check('the first line after a switch starts a section with its own table, the old text untouched', t1 === old + ['', '## Rules from 2026-12-10 12:30, engine bbbbbbbb', '', ...head, '| 2026-12-11 | 3 |', ''].join('\n'));
const t2 = addTrendLine(t1, T[1], '| 2026-12-12 | 4 |', head, T);
check('the next line goes to the end of that section', t2 === t1 + '| 2026-12-12 | 4 |\n');
check('a backfilled old day goes to the old section', addTrendLine(t2, T[0], '| 2026-12-09 | 5 |', head, T) === t2.replace('| 2026-12-10 | 2 |\n', '| 2026-12-10 | 2 |\n| 2026-12-09 | 5 |\n'));
const t3 = addTrendLine(old, T[2], '| 2026-12-20 | 6 |', head, T), t4 = addTrendLine(t3, T[1], '| 2026-12-11 | 3 |', head, T);
check('a section made late goes before the later one', t4 === t1 + t3.slice(old.length));
const wide = ['| Day | Gap | More |', '| --- | --- | --- |'];
const t5 = addTrendLine(t2, T[1], '| 2026-12-13 | 7 | x |', wide, T);
check('a line with a new column starts a new table below the old lines, which stay as they are', t5 === t2 + ['', ...wide, '| 2026-12-13 | 7 | x |', ''].join('\n'));
check('the next line with that column goes to the same table', addTrendLine(t5, T[1], '| 2026-12-14 | 8 | y |', wide, T) === t5 + '| 2026-12-14 | 8 | y |\n');
const left = (text, day) => missingParts(text, dayParts(day, T)).map((p) => p.label).join();
check('a day with a whole line is done, both parts', left(old, '2026-12-10') === '' && left(old, '2026-12-09') === '2026-12-09');
check('a part with its own line is done, the other is not', left(old.replace('2026-12-10', '2026-12-10 until 12:30'), '2026-12-10') === '2026-12-10 from 12:30');

// The real table: in time order, full commits, and each one unpacks, has what the measure needs and runs.
check('ENGINES: only the first line has no start, the rest in time order', ENGINES[0].from === null && ENGINES.slice(1).every((x, i) => Date.parse(x.from) > (i ? Date.parse(ENGINES[i].from) : 0)));
check('ENGINES: every commit in full', ENGINES.every((x) => /^[0-9a-f]{40}$/.test(x.commit)));
check('the 2026-12-23 patch: the day before it on the old engine, the day after it on the new', dayParts('2026-12-22')[0].engine === ENGINES[0] && dayParts('2026-12-24')[0].engine === ENGINES[1] && dayParts('2026-12-23').map((p) => p.label).join() === '2026-12-23 until 23:02,2026-12-23 from 23:02');
const fighter = { name: 'A', player: { ...Object.fromEntries(['stamina', 'intelligence', 'defense', 'attack', 'melee', 'ranged', 'magic'].map((k) => [k + 'Level', 100])), equipment: [] }, abilities: [], food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] }, houseRooms: {}, triggerMap: {} };
const dragon = [];
for (const { commit } of ENGINES) {
    const at = commit.slice(0, 8);
    try {
        const en = await loadEngine(commit);
        check(`engine ${at} can run a combat zone, not Labyrinth; a zone its data lacks is not passed over`, canRun(en.gameMap, '/actions/combat/fly') && !canRun(en.gameMap, '/actions/labyrinth/explore') && canRun(en.gameMap, '/actions/combat/no_such_zone'));
        dragon.push(!!en.gameMap('actionDetailMap')['/actions/combat/dragon_planet']);
        const run = await en.runParty({ setups: [fighter], seed: 1, checkpoints: [0.2], tier: 0, zone: '/actions/combat/fly' });
        const c = run.checkpoints[0];
        // Mean loot by hand: tier 2, a party of two. Monster A: Coin at 0.2 + 0.05 a tier, 10 to 30; Coin at 0.9, always 5 (over 1 at this tier, so 1);
        // Coin from tier 3 on (never here); rare: Coin at 0.01, 1000 to 3000. Monster B: Coin at 0.1, always 100. A tier adds 20 % to a normal drop's rate,
        // and before the 2026-12-23 patch 10 %: then 0.36 and 0.432 stand for 0.42 and 0.504, and 0.12 and 0.144 for 0.14 and 0.168.
        const [ha1, ha2, hb1, hb2] = commit === ENGINES[0].commit ? [2596.8, 966, 82.8, 36] : [2679.6, 1002, 96.6, 42];
        const monsters = (await import(pathToFileURL(path.join(en.tree, 'src', 'combatsimulator', 'data', 'combatMonsterDetailMap.json')).href)).default;
        const coin = (dropRate, minCount, maxCount, more = {}) => ({ itemHrid: '/items/coin', dropRate, minCount, maxCount, minDifficultyTier: 0, ...more });
        monsters['/monsters/made_a'] = { hrid: '/monsters/made_a', dropTable: [coin(0.2, 10, 30, { dropRatePerDifficultyTier: 0.05 }), coin(0.9, 5, 5), coin(1, 1e6, 1e6, { minDifficultyTier: 3 })], rareDropTable: [coin(0.01, 1000, 3000)] };
        monsters['/monsters/made_b'] = { hrid: '/monsters/made_b', dropTable: [coin(0.1, 100, 100)], rareDropTable: [] };
        // Player 1 made a quarter of the run's kills at drop rate x1, the rest at x1.2, with rare find x1.5; player 2 all at x1, with half the drops (level gap). Quantity +20 %.
        const g1 = (dropRate, n) => ({ dropRate, rareFind: 1.5, dropQuantity: 0.2, deaths: { '/monsters/made_a': n } });
        const rules = { killMultipliers: { player1: { x: g1(1, 5), y: g1(1.2, 15) }, player2: { x: { dropRate: 1, rareFind: 1, dropQuantity: 0.2, deaths: { '/monsters/made_a': 20 } } } }, debuffOnLevelGap: { player1: 0, player2: -0.5 }, numberOfPlayers: 2, difficultyTier: 2 };
        const P = en.loadPrices(), worth = (kills) => lootValueOfKills(en, rules, kills, ['A', 'B'], P);
        // A x 100, player 1: Coin (25 x 0.42 + 75 x 0.504) x 20 x 1.2 / 2 = 579.6; the sure 5: 100 x 5 x 1.2 / 2 = 300; rare 100 x 0.015 x 2000 x 1.2 / 2 = 1800.
        // Player 2: 100 x 0.42 x 20 x 0.5 x 1.2 / 2 = 252; 150; 100 x 0.01 x 2000 x 0.5 x 1.2 / 2 = 600.
        const [a1, a2] = worth({ '/monsters/made_a': 100 });
        check(`engine ${at}: the mean loot of 100 kills is the one worked out by hand`, near(a1, ha1) && near(a2, ha2));
        // B x 10, which the run did not meet, so shared as all its kills: player 1 (2.5 x 0.14 + 7.5 x 0.168) x 100 x 1.2 / 2 = 96.6; player 2 10 x 0.14 x 100 x 0.5 x 1.2 / 2 = 42.
        const [b1, b2] = worth({ '/monsters/made_b': 10 }), [c1, c2] = worth({ '/monsters/made_a': 100, '/monsters/made_b': 10 });
        check(`engine ${at}: a monster the run did not meet, and the kills of two add up`, near(b1, hb1) && near(b2, hb2) && near(c1, a1 + b1) && near(c2, a2 + b2));
        check(`engine ${at}: no kill, no loot`, worth({}).every((x) => x === 0));
        // The run's own kills put back in give the run's own profit but for its foods and drinks (this fighter has none).
        const own = { setups: [fighter], tier: 0, zone: '/actions/combat/fly', seed: 1 }, ran = await killRules(en, { ...own, hours: 0.2 }), kills = {};
        for (const g of Object.values(ran.killMultipliers.player1)) for (const [m, n] of Object.entries(g.deaths)) kills[m] = (kills[m] || 0) + n;
        const [mine] = lootValueOfKills(en, ran, kills, ['A'], P);
        check(`engine ${at}: a run's own kills are worth that run's loot`, mine > 0 && near(mine / ran.hours * 24, c.players.A.profitAfterTaxPerDay, 1e-6));
        check(`engine ${at} runs a fight and gives the figures the measure reads`, c.encounters > 0 && [c.encountersPerHour, c.party.profitPerDay, c.party.profitAfterTaxPerDay, c.party.rareAfterTaxPerDay, c.players.A.profitAfterTaxPerDay].every(Number.isFinite));
    } catch (err) { check(`engine ${at}: ${err.message}`, false); }
}
check('the engines hold different rules: only the patched one knows Dragon Planet on the live server', dragon.join() === 'false,true');

// The tool itself, on made recordings: a day of Labyrinth alone, and a Labyrinth day with a shorter fight it can run.
const tmp = mkdtempSync(path.join(os.tmpdir(), 'profit-measure-'));
try {
    const day = '2026-12-28', [d0] = R.dayBounds(day), members = { 1: fighter, selected: [1] };
    const lineOf = (type, key, data) => JSON.stringify({ v: 1, seen: `${day}T12:00:00`, rec: { type, key, data: { server: 'live', ...data } } });
    const recWin = (from, hours, zone) => lineOf('window', 'win:' + from, { startedAt: d0 + from * H, endedAt: d0 + (from + hours) * H, combatStartTime: zone, zone, difficultyTier: 0, numberOfPlayers: 1, battles: 1, players: [{ slot: 0, stats: { abilities: [] } }], group: { t: d0, export: members } });
    const recEnc = (at, zone) => lineOf('encounter', 'enc:' + at, { startedAt: d0 + at * H, endedAt: d0 + at * H + 60e3, combatStartTime: zone, monsters: [{ hrid: '/monsters/fly', killMs: 5e3 }], players: [{ slot: 0, loot: { '/items/coin': 1000 }, consumablesUsed: {} }] });
    const lab = [recWin(1, 5, '/actions/labyrinth/explore'), recEnc(2, '/actions/labyrinth/explore')], fly = [recWin(8, 2, '/actions/combat/fly'), recEnc(8.5, '/actions/combat/fly'), recEnc(9.5, '/actions/combat/fly')];
    const tool = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'calibration', 'profit.mjs');
    const prices = path.resolve(path.dirname(tool), 'marketplace-2026-11-03.json');
    const measure = (name, lines) => {
        const dir = path.join(tmp, name), trend = path.join(dir, 'trend.md');
        mkdirSync(dir);
        writeFileSync(path.join(dir, 'combat-2026-12.jsonl'), lines.join('\n') + '\n');
        const run = spawnSync(process.execPath, [tool, '--combat', dir, '--setups', dir, '--out', path.join(dir, 'out'), '--trend', trend, '--utc-offset', '-3', '--days', day, '--prices', prices, '--seeds', '2', '--hours', '0.2'], { encoding: 'utf8' });
        if (run.status) console.log(run.stdout, run.stderr);
        const detail = path.join(dir, 'out', 'days', `${day}.json`);
        return { code: run.status, detail: existsSync(detail) ? JSON.parse(readFileSync(detail, 'utf8')) : null, line: existsSync(trend) ? readFileSync(trend, 'utf8').split('\n').find((l) => l.startsWith(`| ${day} |`)) ?? '' : '' };
    };
    const only = measure('only', lab), mixed = measure('mixed', [...lab, ...fly]);
    check('a day of Labyrinth alone: a line saying so, exit 0', only.code === 0 && only.line.includes('| none the simulator can run |') && only.line.includes('5.0 h of labyrinth left out: the simulator cannot run it'));
    check('a Labyrinth day with a shorter fight it can run: that fight measured, the Labyrinth hours left out, exit 0', mixed.code === 0 && mixed.line.includes('| fly T0 1p | 2.0 h, 2, 2 |') && mixed.line.includes('5.0 h of labyrinth left out') && !/NaN|n\/a/.test(mixed.line));
    const w = mixed.detail?.withoutLuck, one = w?.recorded.value / 24; // two fights in two hours: one fly an hour
    check('the day has its figure without drop luck, for the party and each player, in the detail and the line', one > 0 && one < 1000 && near(w.recorded.margin, 0) && near(mixed.detail.perPlayer.A.withoutLuck.recorded.value, w.recorded.value) && near(w.gap.value, w.recorded.value - mixed.detail.afterTax.predicted.value) && mixed.line.split('|').length === only.line.split('|').length && mixed.line.split('|').length === 14);
} finally { rmSync(tmp, { recursive: true, force: true }); }

process.exit(failed ? 1 : 0);
