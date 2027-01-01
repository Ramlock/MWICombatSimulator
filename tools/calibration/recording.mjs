// The Combat Tracker's recording (combat-<YYYY-MM>.jsonl, one {v, seen, rec} per line, written by the local helper),
// read for the profit measure (tools/calibration/profit.mjs): fights per day, recorded hours, the party's exports,
// the community drop buff, and the "no recording after a day played" check. No engine import: plain data only.
import { createReadStream, readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import readline from 'node:readline';
import path from 'node:path';
import { createRequire } from 'node:module';
const { unpackHits } = createRequire(import.meta.url)('../../userscript/mwics-exporter.user.js'); // the one decoder of a fight's hit list

export const Z99 = 2.5758293035489; // two-sided 99 %
const HOUR_MS = 3600e3;
const DAY_MS = 24 * HOUR_MS;
// A day is a calendar day at a fixed UTC offset, in hours (profit.mjs --utc-offset; UTC by default).
let DAY_OFFSET_MS = 0;
export function setUtcOffset(hours) { DAY_OFFSET_MS = Number(hours) * HOUR_MS; }

// [start, end) of a day 'YYYY-MM-DD' in epoch ms.
export function dayBounds(day) {
    const start = Date.parse(day + 'T00:00:00Z') - DAY_OFFSET_MS;
    return [start, start + DAY_MS];
}
export function dayOf(ms) {
    return new Date(ms + DAY_OFFSET_MS).toISOString().slice(0, 10);
}
// The time of day at the offset, HH:MM.
export function clockOf(ms) {
    return new Date(ms + DAY_OFFSET_MS).toISOString().slice(11, 16);
}
export function addDays(day, n) {
    return dayOf(dayBounds(day)[0] + n * DAY_MS);
}
// '2026-12-01..2026-12-15' or one day.
export function dayRange(spec) {
    const [a, b = a] = spec.split('..');
    const out = [];
    for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
    return out;
}

// The setup part of an export entry, without the fields that change while nothing about the player does.
const VOLATILE = new Set(['profileSeen']);
function exportSig(entries) {
    return JSON.stringify(entries.map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([f]) => !VOLATILE.has(f)))]));
}
// A group export ({"1": setup, "2": setup, ..., selected: [1, 2, ...], the selected entries' keys}) as the party's setups in selected order, or null when
// a selected entry has no player part (the Tracker's early exports held only names for teammates).
export function partyFromExport(exp) {
    if (!exp) return null;
    const keys = Object.keys(exp).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b);
    const sel = Array.isArray(exp.selected) ? exp.selected.map(String).filter((k) => keys.includes(k)) : keys;
    const entries = sel.map((k) => [k, exp[k]]);
    if (!entries.length || entries.some(([, v]) => !v?.player || !v.name)) return null;
    const sig = exportSig(entries);
    return { id: createHash('sha1').update(sig).digest('hex').slice(0, 12), setups: entries.map(([, v]) => v), names: entries.map(([, v]) => v.name) };
}

// The time of the last thing a recorded fight holds a time for (hit, kill, cast, ambiguous event); its stored end when it holds none.
function lastEventAt(d) {
    const ts = [...unpackHits(d.hits || { n: 0 }, d.startedAt).slice(-1).map((h) => h.t), ...(d.monsters || []).filter((m) => m.killMs != null).map((m) => d.startedAt + m.killMs), ...(d.casts || []).map((c) => c.t), ...(d.ambiguous || []).map((a) => a.t)];
    return ts.length ? Math.min(d.endedAt, Math.max(...ts)) : d.endedAt;
}

// When each combat session (combatStartTime) ended. Up to 0.17.0 the Combat Tracker let the last fight before a stop, and its window, run on
// until combat was started again, hours later or not, so a reader cuts them here. That fight is the last one known of its session and closed by
// another session's start (diffSkipped); a diffSkipped fight with a later one of its session ran until that one, and stays.
// add(data): every fight read. cut(row): the end of a fight or window of the session moved back to it when later.
export function createSessionEnds() {
    const last = new Map(); // combatStartTime -> { startedAt, end: null while no stop is known }
    const endOf = (session) => last.get(session)?.end ?? Infinity;
    return {
        add(d) {
            if (d.combatStartTime && !(last.get(d.combatStartTime)?.startedAt > d.startedAt)) last.set(d.combatStartTime, { startedAt: d.startedAt, end: d.diffSkipped ? lastEventAt(d) : null });
        },
        cut(row) { row.endedAt = Math.min(row.endedAt, endOf(row.combatStartTime)); return row; },
    };
}

// The foods and drinks a player used in a fight. Up to 0.17.1 the Combat Tracker counted one use of an item per fight and stored the others as sold
// (a negative trade). They are uses again here, up to one more per minute of the fight: no food or drink has a shorter cooldown.
export function usesOf(p, fightMs) {
    const used = { ...(p.consumablesUsed || {}) }, more = Math.floor(fightMs / 60e3);
    for (const [item, d] of Object.entries(p.trades || {})) if (d < 0 && used[item] === 1) used[item] += Math.min(-d, more);
    return used;
}

// The monsters whose loot a fight's record holds: { monsterHrid: count }. A fight gives its loot when it is completed, so all its monsters count, one whose
// kill was not seen too, once all are seen killed or anyone got loot; a fight left or lost gives none, and a diffSkipped one's loot was never recorded.
export function killsOf(d) {
    const out = {}, monsters = d.monsters || [];
    const completed = !d.diffSkipped && (monsters.every((m) => m.killMs != null) || (d.players || []).some((p) => Object.keys(p.loot || {}).length));
    if (completed) for (const m of monsters) out[m.hrid] = (out[m.hrid] || 0) + 1;
    return out;
}

// Streams the recording files once and keeps what the measure needs for the given days (live server only).
// Returns { encounters: Map key -> enc, windows: Map id -> longest window snapshot, snapshots: [{t, comFlat}], exports: Map id -> {t, party} }.
export async function readRecording(files, days) {
    const minDay = days.reduce((a, b) => (a < b ? a : b));
    const [lo] = dayBounds(minDay), [, hi] = dayBounds(days.reduce((a, b) => (a > b ? a : b)));
    const encounters = new Map(), windows = new Map(), snapshots = [], exports = new Map(), sessions = createSessionEnds();
    for (const f of files) {
        if (!existsSync(f)) continue;
        const rl = readline.createInterface({ input: createReadStream(f), crlfDelay: Infinity });
        for await (const line of rl) {
            const isEnc = line.includes('"type":"encounter"');
            const isWin = !isEnc && line.includes('"type":"window"');
            if (!isEnc && !isWin) continue;
            // The helper stamps the time it wrote the line (local ISO); a record of day D is never written before D.
            const seen = line.slice(0, 60).match(/"seen":"(\d{4}-\d\d-\d\d)/)?.[1];
            if (isEnc && seen && seen < minDay) continue;
            const o = JSON.parse(line);
            const d = o.rec?.data;
            if (!d || d.server !== 'live') continue;
            if (isEnc) {
                sessions.add(d); // also a fight of another day: its false end can reach into these
                if (!(d.startedAt >= lo && d.startedAt < hi)) continue;
                encounters.set(o.rec.key, {
                    key: o.rec.key, startedAt: d.startedAt, endedAt: d.endedAt, combatStartTime: d.combatStartTime, kills: killsOf(d),
                    players: (d.players || []).map((p) => ({ slot: p.slot, loot: p.loot || {}, consumablesUsed: usesOf(p, d.endedAt - d.startedAt) })),
                });
                continue;
            }
            const party = partyFromExport(d.group?.export);
            if (party && !exports.has(party.id)) exports.set(party.id, { t: d.group.t, source: 'recording', party });
            if (d.endedAt < lo - 7 * DAY_MS || d.startedAt >= hi) continue;
            const com = Object.values(d.players?.[0]?.stats?.buffs || {}).find((b) => b?.uniqueHrid === '/buff_uniques/combat_community_buff');
            snapshots.push({ endedAt: d.endedAt, combatStartTime: d.combatStartTime, comFlat: com ? com.flatBoost : 0 });
            const id = `${d.startedAt}:${d.numberOfPlayers}`;
            const prev = windows.get(id);
            if (!prev || d.endedAt - d.startedAt >= prev.endedAt - prev.startedAt) {
                windows.set(id, {
                    id, startedAt: d.startedAt, endedAt: d.endedAt, combatStartTime: d.combatStartTime, zone: d.zone, tier: d.difficultyTier, n: d.numberOfPlayers, battles: d.battles,
                    players: (d.players || []).map((p) => ({ slot: p.slot, abilities: (p.stats?.abilities || []).map((a) => ({ abilityHrid: a.abilityHrid, level: a.level })) })),
                });
            }
        }
    }
    for (const row of [...encounters.values(), ...windows.values(), ...snapshots]) sessions.cut(row);
    return { encounters, windows, snapshots: snapshots.map((s) => ({ t: s.endedAt, comFlat: s.comFlat })), exports };
}

// The group-export-YYYY-MM-DD.json files of a setups folder, taken at their file time.
export function exportFiles(dir) {
    if (!dir || !existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => /^group-export-.*\.json$/.test(f)).map((f) => {
        const p = path.join(dir, f);
        const party = partyFromExport(JSON.parse(readFileSync(p, 'utf8')));
        return party && { t: statSync(p).mtimeMs, source: f, party };
    }).filter(Boolean);
}

// The export a day is predicted with: of the exports holding the fight's party size n (a recorded export can hold fewer
// players than the party, when the recorder saw only its own setup), the newest taken at or before the day's end (or the end of its part, bounds),
// else the earliest (marked newer). fits(export): how many players of the day's fight it holds with the abilities they fought it with. A party that changes
// its loadouts for another fight later that day leaves a newest export of the wrong loadouts, so of the exports of the last FIT_DAYS the newest of those
// that fit the most players is taken. An older one is not: its gear and levels are further off than one wrong loadout.
export const FIT_DAYS = 7;
export function pickExport(exports, day, n, [, end] = dayBounds(day), fits = () => 0) {
    const all = [...exports].filter((e) => n === undefined || e.party.names.length === n).sort((a, b) => a.t - b.t);
    const before = all.filter((e) => e.t < end);
    if (before.length) {
        const recent = before.filter((e) => e.t >= end - FIT_DAYS * 86400e3), most = Math.max(...recent.map(fits));
        return { ...(recent.filter((e) => fits(e) === most).at(-1) ?? before.at(-1)), newerThanDay: false };
    }
    return all.length ? { ...all[0], newerThanDay: true } : null;
}

// The window a recorded encounter belongs to: of the windows of its game combat session (combatStartTime) and party size,
// the last one started by the encounter's start (a window snapshot is taken every few minutes, so the last fights of a
// window come after its last snapshot); else a window of that size holding its start.
function windowOf(windows, enc) {
    let best = null;
    for (const w of windows) if (w.n === enc.players.length && w.combatStartTime && w.combatStartTime === enc.combatStartTime && w.startedAt <= enc.startedAt + 1000 && (!best || w.startedAt > best.startedAt)) best = w;
    if (best) return best;
    for (const w of windows) if (w.n === enc.players.length && enc.startedAt >= w.startedAt && enc.startedAt <= w.endedAt + 1000) return w;
    return null;
}
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

// The windows with each one's end moved to its last recorded encounter's end when that is later.
function stretchedWindows(rec) {
    const all = [...rec.windows.values()].map((w) => ({ ...w }));
    for (const e of rec.encounters.values()) { const w = windowOf(all, e); if (w && e.endedAt > w.endedAt) w.endedAt = e.endedAt; }
    return all;
}

// One day of the recording, valued with value(loot) -> {post, pre, rarePost} and cost(consumablesUsed) -> number:
// the day's main fight (zone, tier, party size with the most recorded hours), its hours from the windows (each
// running to its last encounter's end), and per
// 1-hour block and per player slot the summed values (and per block the monsters killed, kills: killsOf). Other fights' hours are reported as excluded.
// bounds: a part of the day (engines.mjs dayParts); the blocks stay the day's hours, and one the part cuts holds only its time inside.
// canRun(zone): whether the simulator can run that fight; the day's fight is picked among those only, the others' hours are excluded
// (runs: false). With none it can run, zone is null and only the excluded fights and their count (otherEncounters) are filled.
export function recordedDay(rec, day, value, cost, [start, end] = dayBounds(day), canRun = () => true) {
    const [day0] = dayBounds(day);
    const wins = stretchedWindows(rec).filter((w) => overlap(w.startedAt, w.endedAt, start, end) > 0);
    const groups = new Map();
    for (const w of wins) {
        const g = `${w.zone}|${w.tier}|${w.n}`;
        groups.set(g, (groups.get(g) || 0) + overlap(w.startedAt, w.endedAt, start, end) / HOUR_MS);
    }
    const ranked = [...groups].sort((a, b) => b[1] - a[1]);
    if (!ranked.length) return null;
    const runs = (key) => canRun(key.split('|')[0]);
    const [mainKey, hours] = ranked.find(([k]) => runs(k)) ?? [null, 0];
    const [zone, tier, n] = mainKey?.split('|') ?? [null, 0, 0];
    const main = wins.filter((w) => `${w.zone}|${w.tier}|${w.n}` === mainKey);
    const blocks = Array.from({ length: 24 }, (_, i) => {
        const b0 = Math.max(start, day0 + i * HOUR_MS), b1 = Math.min(end, day0 + (i + 1) * HOUR_MS);
        return { hours: main.reduce((a, w) => a + overlap(w.startedAt, w.endedAt, b0, b1), 0) / HOUR_MS, slots: {}, kills: {} };
    });
    let encounters = 0, unmatched = 0, other = 0;
    const consumed = {};
    for (const e of rec.encounters.values()) {
        if (e.startedAt < start || e.startedAt >= end) continue;
        const w = windowOf(wins, e);
        if (!w) { unmatched++; continue; }
        if (`${w.zone}|${w.tier}|${w.n}` !== mainKey) { other++; continue; }
        encounters++;
        const b = blocks[Math.floor((e.startedAt - day0) / HOUR_MS)];
        for (const [h, k] of Object.entries(e.kills || {})) b.kills[h] = (b.kills[h] || 0) + k;
        for (const p of e.players) {
            const s = (b.slots[p.slot] ??= { post: 0, pre: 0, rarePost: 0, cons: 0 });
            const v = value(p.loot), c = cost(p.consumablesUsed);
            s.post += v.post - c; s.pre += v.pre - c; s.rarePost += v.rarePost; s.cons += c;
            const cs = (consumed[p.slot] ??= new Set());
            for (const [h, k] of Object.entries(p.consumablesUsed)) if (k > 0) cs.add(h);
        }
    }
    const lastWin = main.reduce((a, w) => (!a || w.endedAt > a.endedAt ? w : a), null);
    return {
        day, zone, tier: Number(tier), n: Number(n), hours, encounters, unmatched, otherEncounters: other,
        excluded: ranked.filter(([k]) => k !== mainKey).map(([k, h]) => ({ fight: k, hours: h, runs: runs(k) })),
        blocks, consumed: Object.fromEntries(Object.entries(consumed).map(([k, s]) => [k, [...s].sort()])), lastWindow: lastWin, windows: main,
    };
}

// Rate per 24 h of a sum over blocks, with its 99 % margin (ratio estimator: blocks of unequal recorded hours).
// ys[i]: the block's sum, xs[i]: its recorded hours. Blocks with no hours are left out. n: the blocks used.
export function ratePerDay(ys, xs) {
    const pts = ys.map((y, i) => [y, xs[i]]).filter(([, x]) => x > 0);
    const n = pts.length, X = pts.reduce((a, [, x]) => a + x, 0), Y = pts.reduce((a, [y]) => a + y, 0);
    if (!n || !(X > 0)) return { value: NaN, margin: NaN, n };
    const R = Y / X;
    if (n < 2) return { value: R * 24, margin: NaN, n };
    const ss = pts.reduce((a, [y, x]) => a + (y - R * x) ** 2, 0);
    const se = Math.sqrt(n / (n - 1) * ss) / X;
    return { value: R * 24, margin: Z99 * se * 24, n };
}

// Mean and 99 % margin of the mean of independent values (the sim's seeds).
export function meanMargin(xs) {
    const n = xs.length;
    const m = xs.reduce((a, b) => a + b, 0) / n;
    if (n < 2) return { value: m, margin: NaN, n };
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
    return { value: m, margin: Z99 * sd / Math.sqrt(n), n };
}

// Difference a - b of two independent estimates, margins added in quadrature.
export function gap(a, b) {
    return { value: a.value - b.value, margin: Math.hypot(a.margin, b.margin), pct: (a.value - b.value) / Math.abs(b.value) * 100, pctMargin: Math.hypot(a.margin, b.margin) / Math.abs(b.value) * 100 };
}

// The community drop-quantity buff level over the day, from the window snapshots' recorded buff (flatBoost
// 0.2 + 0.005 (level - 1)), each snapshot weighted alike; 0 when the day has none or the buff is off.
export function communityDropLevel(rec, day, [start, end] = dayBounds(day)) {
    const xs = rec.snapshots.filter((s) => s.t >= start && s.t < end).map((s) => (s.comFlat > 0 ? (s.comFlat - 0.2) / 0.005 + 1 : 0));
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

// The recorded abilities of a slot a setup export taken at exportT can be compared with: those of the last of the day's windows
// that started once the export was taken, or null when there is none. A window holds the levels at its start, so one started
// before the export differs by any level gained in between, with nothing drifted.
export function abilitiesAfterExport(windows, slot, exportT) {
    const w = windows.reduce((a, x) => (x.startedAt >= exportT && (!a || x.endedAt > a.endedAt) ? x : a), null);
    return w?.players.find((p) => p.slot === slot)?.abilities ?? null;
}

// Differences between a player's setup and what the recording shows for that slot: abilities (by level; none compared when
// recordedAbilities is null), and foods or drinks used that day that the setup does not hold.
export function setupDrift(setup, recordedAbilities, consumedItems) {
    const out = [];
    const own = new Map((setup.abilities || []).filter(Boolean).map((a) => [a.abilityHrid, a.level]));
    const rec = new Map((recordedAbilities || []).map((a) => [a.abilityHrid, a.level]));
    for (const [h, l] of rec) if (!own.has(h)) out.push(`ability ${h.split('/').pop()} ${l} not in setup`); else if (own.get(h) !== l) out.push(`${h.split('/').pop()} ${own.get(h)} -> ${l}`);
    for (const h of own.keys()) if (rec.size && !rec.has(h)) out.push(`ability ${h.split('/').pop()} not recorded`);
    const items = new Set([...(setup.food?.['/action_types/combat'] || []), ...(setup.drinks?.['/action_types/combat'] || [])].filter(Boolean).map((x) => x.itemHrid));
    for (const h of consumedItems || []) if (!items.has(h)) out.push(`uses ${h.split('/').pop()}, not in setup`);
    return out;
}

// The "no recording after a day played" check for one day. helperLog: that day's helper log text, or null when the file
// is missing. liveEncounters: the live encounters the recording holds for that day.
// Played = the game page posted to the helper that day (a guild or party chat batch, or a combat batch of the live server).
export function checkRecording(helperLog, liveEncounters) {
    if (helperLog == null) return { warn: true, played: null, reason: 'no helper log for the day: the helper did not run, so nothing could be recorded' };
    const lines = helperLog.split(/\r?\n/);
    const liveCombat = lines.filter((l) => / POST \/v1\/combat /.test(l) && !/server=test/.test(l)).length;
    const chat = lines.filter((l) => / POST \/v1\/lines /.test(l)).length;
    const played = liveCombat + chat > 0;
    if (played && liveEncounters === 0) return { warn: true, played, reason: `the game page posted to the helper (${liveCombat} live combat, ${chat} chat batches) but the recording holds no live fight that day` };
    return { warn: false, played, reason: played ? `${liveEncounters} live fights recorded` : 'the game page did not post to the helper that day' };
}
