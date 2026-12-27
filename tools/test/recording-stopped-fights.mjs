// Test: recordings the Combat Tracker made up to 0.17.0 (tools/calibration/recording.mjs): the last fight before a stop, and its window, were stored
// as running until combat was started again. The reader ends them at the fight's last recorded event. Synthetic records, no engine, no real recording.
// Usage: node tools/test/recording-stopped-fights.mjs        Exit code 0 on pass, 1 on fail.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import * as R from '../calibration/recording.mjs';
const { createHitLog } = createRequire(import.meta.url)('../../userscript/mwics-exporter.user.js');
let failed = 0;
const check = (name, cond, got) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' Error: got ' + JSON.stringify(got))); if (!cond) failed++; };
const MIN = 60e3, H = 60 * MIN;

const [d0] = R.dayBounds('2026-12-10'), day2 = R.dayBounds('2026-12-11')[0];
const row = (type, key, data) => JSON.stringify({ v: 1, seen: '2026-12-11T12:00:00', rec: { type, key, data: { server: 'live', ...data } } });
const fight = (session, from, to, more = {}) => row('encounter', 'enc:' + from, { startedAt: from, endedAt: to, combatStartTime: session, casts: [], ambiguous: [], monsters: [], players: [{ slot: 0, loot: { '/items/coin': 10 }, consumablesUsed: {} }], ...more });
const win = (session, from, to, level = 0) => row('window', 'win:' + from + to, { startedAt: from, endedAt: to, combatStartTime: session, zone: '/actions/combat/fly', difficultyTier: 0, numberOfPlayers: 1, battles: 1, players: [{ slot: 0, stats: { abilities: [], buffs: level ? { c: { uniqueHrid: '/buff_uniques/combat_community_buff', flatBoost: 0.2 + 0.005 * (level - 1) } } : {} } }] });
const hitsAt = (from, ...ms) => { const L = createHitLog(from); for (const t of ms) L.add(from + t, 0, 'auto', 0, 5, true, false); return L.finish(); };
const value = (loot) => ({ post: loot['/items/coin'] || 0, pre: 0, rarePost: 0 });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'stopped-'));
let n = 0;
const read = async (days, lines) => { const f = path.join(tmp, `combat-${n++}.jsonl`); writeFileSync(f, lines.join('\n') + '\n'); const rec = await R.readRecording([f], days); return { rec, day: (d) => R.recordedDay(rec, d, value, () => 0) }; };
const endOf = (rec, from) => rec.encounters.get('enc:' + from)?.endedAt - from;
try {
    // One hour of fighting from 01:00, stopped at 02:00:20, started again at 10:00 for one hour. The last fight and the window ran on to 10:00.
    const a = d0 + H, stop = a + H, b = d0 + 10 * H, skip = { diffSkipped: true };
    const second = [fight('s2', b, b + H), win('s2', b, b + H)];
    const base = [fight('s1', a, stop), fight('s1', stop, b, { ...skip, hits: hitsAt(stop, 3000, 20e3) }), win('s1', a, b), ...second];
    const r1 = await read(['2026-12-10'], base);
    check('the fight before the stop ends at its last hit', endOf(r1.rec, stop) === 20e3, endOf(r1.rec, stop));
    check('the hours of the day are the hours fought', Math.abs(r1.day('2026-12-10').hours - (2 + 20 / 3600)) < 1e-9, r1.day('2026-12-10').hours);
    check('no fight is lost: loot and count stay', r1.day('2026-12-10').encounters === 3 && r1.day('2026-12-10').blocks.reduce((s, x) => s + (x.slots[0]?.post || 0), 0) === 30);
    check('the other fights keep their ends', endOf(r1.rec, a) === H && endOf(r1.rec, b) === H);

    // The latest of every kind of timed event counts, and none can move the end later than stored.
    const ends = async (more) => { const x = await read(['2026-12-10'], [fight('s1', stop, b, { ...skip, ...more }), ...second]); return endOf(x.rec, stop); };
    const all = { hits: hitsAt(stop, 1000), monsters: [{ killMs: 2000 }, { killMs: null }], casts: [{ t: stop + 3000 }], ambiguous: [{ t: stop + 4000 }] };
    const got = [await ends(all), await ends({ ...all, ambiguous: [] }), await ends({ ...all, ambiguous: [], casts: [] }), await ends({ ...all, ambiguous: [], casts: [], monsters: [] })];
    check('hits, kills, casts and ambiguous events each set the end (a row from before the hit list has only the others)', got.join() === '4000,3000,2000,1000', got);
    const over = await ends({ casts: [{ t: b + 5000 }] }), bare = await ends({});
    check('never later than stored; a fight with no timed event keeps its end', over === b - stop && bare === b - stop, [over, bare]);

    // A fight with skipped differences and a later fight of the same session ran until that one.
    const mid = await read(['2026-12-10'], [fight('s1', a, stop, { ...skip, hits: hitsAt(a, 5000) }), fight('s1', stop, stop + MIN), win('s1', a, stop + MIN)]);
    check('a skipped fight inside a session keeps its end, and so does the window', endOf(mid.rec, a) === H && Math.abs(mid.day('2026-12-10').hours - 61 / 60) < 1e-9, endOf(mid.rec, a));

    // Stopped at 23:00:10 the day before, started again at 09:00: only the second day is read, so the stopped fight is not of the days asked for.
    const late = day2 - H, again = day2 + 9 * H;
    const over2 = await read(['2026-12-11'], [fight('s1', late, again, { ...skip, hits: hitsAt(late, 10e3) }), win('s1', late - H, again, 11), fight('s2', again, again + H), win('s2', again, again + H, 21)]);
    check('a stop on the day before gives the next day no hours', Math.abs(over2.day('2026-12-11').hours - 1) < 1e-9, over2.day('2026-12-11').hours);
    check('nor its community buff level', Math.abs(R.communityDropLevel(over2.rec, '2026-12-11') - 21) < 1e-9, R.communityDropLevel(over2.rec, '2026-12-11'));

    // A row of 0.17.1 is right already.
    const now = await read(['2026-12-10'], [fight('s1', a, stop), fight('s1', stop, stop + 20e3, { ...skip, hits: hitsAt(stop, 20e3) }), win('s1', a, stop + 20e3), ...second]);
    check('a recording of 0.17.1 gives the same hours', now.day('2026-12-10').hours === r1.day('2026-12-10').hours);

    // Up to 0.17.1 a food eaten more than once in a fight was stored as one use and the rest as sold.
    const uses = R.usesOf({ consumablesUsed: { gummy: 1, donut: 1, tea: 1, yogurt: 2 }, trades: { gummy: -1, donut: -7, cake: -3, tea: 4, yogurt: -1 } }, 130e3);
    check('the uses stored as sold count as uses, up to one more a minute; a sale, a purchase and a row of 0.17.2 stay', JSON.stringify(uses) === '{"gummy":2,"donut":3,"tea":1,"yogurt":2}', uses);
    const eaten = await read(['2026-12-10'], [fight('s1', a, a + 90e3, { players: [{ slot: 0, loot: {}, consumablesUsed: { gummy: 1 }, trades: { gummy: -1 } }] }), win('s1', a, a + 90e3)]);
    check('the reader gives them to the measure', eaten.rec.encounters.get('enc:' + a).players[0].consumablesUsed.gummy === 2);
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} failed` : 'all tests passed');
process.exit(failed ? 1 : 0);
