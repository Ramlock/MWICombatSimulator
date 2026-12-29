// The Talisman planner window's logic that needs no page: the player's talismans read from the Tracker's export (or typed), the request a measurement is
// started with, when a kept measurement is too old, and what is kept in the browser. DOM-free, tested in Node (tools/test/talisman-window.mjs).
// Code doc: docs/codebase/talisman-planner.md, "The window".
import { measuredParty } from '../../tools/talisman/values/lines.mjs';
import { sha1 } from '../whatif/sha1.mjs';

export const API = { start: '/api/talisman', status: (id) => '/api/talisman/' + encodeURIComponent(id), stop: (id) => `/api/talisman/${encodeURIComponent(id)}/stop` };
export const SETTINGS = { limit: 180, gain: 'own' }; // the payback limit in days and whose gain counts, until the player changes them
export const SETTINGS_KEY = 'talismanPlanner', playerKey = (name) => 'talismanPlanner:' + name;
export const WATCH_DAYS = 365; // the start prices' second column, beside the player's own limit
const BELT_PLACE = '/item_locations/belt';

const lineId = (hrid) => String(hrid ?? '').split('/').pop();
const lineOf = (rules, id, grade) => (rules.byId[id] && Number.isInteger(grade) && grade >= 1 && grade <= rules.maxGrade ? { id, grade } : null);

// One talisman of the Tracker's export (talismanInventory: { slotIndex, equipped, locked, lines: [{ hrid, grade }], pending? }) as the planner reads it, or null
// when it holds no combat line.
export function readTalisman(t, rules) {
    const lines = (t?.lines ?? []).map((l) => lineOf(rules, lineId(l.hrid), l.grade)).filter(Boolean);
    if (!lines.length) return null;
    const pending = (t.pending ?? []).map((l) => lineOf(rules, lineId(l.hrid), l.grade)).filter(Boolean);
    return { lines, lock: t.locked ? lines.findIndex((l) => l.id === lineId(t.locked)) : -1, ...(pending.length ? { pending } : {}) };
}

// The talismans on a belt of `slots` slots: { from: 'tracker' | 'page' | 'none', talismans: [by slot, null for an empty one] }, or { from: 'unknown', talismans: null }
// when the page knows lines but not which talisman each is on. kept: the player's kept character export; setup: the player's setup on the page.
export function talismansOf({ kept, setup, slots, rules }) {
    const out = Array.from({ length: slots }, () => null);
    if (Array.isArray(kept?.talismanInventory)) {
        for (const t of kept.talismanInventory) if (t?.equipped && t.slotIndex >= 1 && t.slotIndex <= slots) out[t.slotIndex - 1] = readTalisman(t, rules);
        return { from: 'tracker', talismans: out };
    }
    const flat = setup?.talismans?.lines ?? [];
    if (!flat.length) return { from: 'none', talismans: out };
    if (slots === 1 && flat.length <= rules.maxLines) for (const l of flat) l.slot === undefined && (out[0] ??= { lines: [], lock: -1 }).lines.push(lineOf(rules, l.modifier, l.grade));
    else if (flat.some((l) => !(l.slot >= 1))) return { from: 'unknown', talismans: null };
    for (const l of flat) if (l.slot >= 1 && l.slot <= slots) (out[l.slot - 1] ??= { lines: [], lock: -1 }).lines.push(lineOf(rules, l.modifier, l.grade));
    return { from: 'page', talismans: out.map((t) => { const lines = t?.lines.filter(Boolean) ?? []; return lines.length ? { lines, lock: -1 } : null; }) };
}

export const beltOn = (setup, belts) => belts.find((b) => setup?.player?.equipment?.some((e) => e?.itemHrid === b.item))?.item ?? null;
// The setup with that talisman belt on, or none (null).
export const withBelt = (setup, item, belts) => ({ ...setup, player: { ...setup.player, equipment: [...(setup.player?.equipment ?? []).filter((e) => !belts.some((b) => b.item === e?.itemHrid)), ...(item ? [{ itemLocationHrid: BELT_PLACE, itemHrid: item, enhancementLevel: 0 }] : [])] } });

// A setup in one settled form: what a run reads of it (tools/calibration/setupDto-pure.mjs buildDto), in a fixed order, and nothing else. The page writes a player's
// setup anew when its tab is shown (another order, today's default triggers, rooms at 0), and none of that is another party to measure. items, abilities: the game's records;
// guildLevels(setup): its guild buffs (src/importGuildBuffs.js).
const WORN = ['head', 'body', 'legs', 'feet', 'hands', 'off_hand', 'pouch', 'neck', 'earrings', 'ring', 'back', 'belt', 'charm', 'main_hand', 'two_hand'].map((l) => '/item_locations/' + l);
const SKILLS = ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'].map((s) => s + 'Level'), COMBAT = '/action_types/combat';
const sorted = (map, keep) => Object.fromEntries(Object.entries(map ?? {}).filter(([, v]) => keep(v)).sort(([a], [b]) => (a < b ? -1 : 1)));
const levels = (map) => sorted(Object.fromEntries(Object.entries(map ?? {}).map(([k, v]) => [k, Number(v)])), (v) => v > 0);
export function settledSetup(setup, { items, abilities, guildLevels }) {
    const { player, name, talismans, slottedTalismans } = setup, worn = player.equipment ?? [], spells = setup.abilities ?? [];
    const table = (list) => Array.from({ length: 3 }, (_, i) => ({ itemHrid: list?.[COMBAT]?.[i]?.itemHrid || '' })), food = table(setup.food), drinks = table(setup.drinks).map((d) => ({ itemHrid: d.itemHrid.replace('power', 'melee') }));
    const cast = Array.from({ length: 5 }, (_, i) => { const a = spells.length === 5 ? spells[i] : spells[i - 1]; return a?.abilityHrid && Number(a.level) > 0 ? { abilityHrid: a.abilityHrid, level: Number(a.level) } : { abilityHrid: '', level: 1 }; });
    const triggers = (hrid, own) => setup.triggerMap?.[hrid] ?? (hrid in (setup.triggerMap ?? {}) ? [] : own ?? []);
    return {
        name,
        player: {
            ...Object.fromEntries(SKILLS.map((k) => [k, Number(player[k] ?? (k === 'meleeLevel' ? player.powerLevel : undefined) ?? 1)])),
            equipment: WORN.flatMap((l) => { const e = worn.find((x) => x?.itemLocationHrid === l); return e?.itemHrid ? [{ itemLocationHrid: l, itemHrid: e.itemHrid, enhancementLevel: Number(e.enhancementLevel) || 0 }] : []; }),
            ...(player.slottedTalismans ? { slottedTalismans: player.slottedTalismans } : {}),
        },
        food: { [COMBAT]: food }, drinks: { [COMBAT]: drinks }, abilities: cast,
        triggerMap: Object.fromEntries([...[...food, ...drinks].filter((x) => x.itemHrid).map((x) => [x.itemHrid, triggers(x.itemHrid, items[x.itemHrid]?.consumableDetail?.defaultCombatTriggers)]), ...cast.filter((a) => a.abilityHrid).map((a) => [a.abilityHrid, triggers(a.abilityHrid, abilities[a.abilityHrid]?.defaultCombatTriggers)])]),
        houseRooms: levels(setup.houseRooms), guildBuffs: levels(guildLevels(setup)), achievements: sorted(setup.achievements, Boolean),
        ...(talismans ? { talismans } : {}), ...(slottedTalismans && !('talismans' in setup) ? { slottedTalismans } : {}),
    };
}

// What the typed belt and talismans were typed over: a newer import brings its own, and the typed ones are dropped.
export const importMark = (kept, setup, belts) => sha1(JSON.stringify([kept?.talismanInventory ?? null, setup?.talismans ?? null, beltOn(setup, belts)]));

// The body POST /api/talisman takes. request: the window's search request (panel.mjs searchBody), with the market of now. A talisman with a roll that waits is a question
// the early stop cannot settle, so the talismans are left out then and the measurement runs in full.
export function measureBody({ request, player, belt, belts, talismans, limit, gain }) {
    const { marketplace } = request.options, sendable = belt && talismans && !talismans.some((t) => t?.pending);
    const setups = request.setups.map((s) => (s.name === player ? withBelt(s, belt, belts) : s));
    return { request: { setups, options: request.options }, player, decision: { limit, gain, market: marketplace, ...(sendable ? { talismans: talismans.map((t) => t && { lines: t.lines, lock: t.lock }) } : {}) } };
}
// What a measurement was made of, as one short text: the party without the wearer's talismans and belt, the place and the other options, never the prices.
export function measureKey(request, player, belts) {
    const { marketplace, ...options } = request.options;
    return sha1(JSON.stringify([measuredParty(request.setups, player, belts.map((b) => b.item)), options]));
}

// "about 1 h 35 min" is said of a time to come: up to the next 5 minutes from 10 on, to the next minute below. { h, min }.
export function roundTime(seconds) {
    const m = Math.max(1, Math.ceil(seconds / 60)), up = m >= 10 ? Math.ceil(m / 5) * 5 : m;
    return { h: Math.floor(up / 60), min: up % 60 };
}

// ---- what the browser keeps ----
// Settings: { limit, gain }. A player: { values?, key?, sim?, at?, job?: { id, key }, hand?: { mark, sig?, belt, talismans }, live?: { id, sig, belt, talismans, coin, at, over }, savings?, coin? }, savings and coin as typed;
// live: the newest state the game page told (live.mjs), over: the importMark it stands over.
export function readStore(storage, key) { try { return JSON.parse(storage.getItem(key)) ?? {}; } catch { return {}; } }
export function writeStore(storage, key, value) { try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }

// Whether kept line values are of another party, place or version of the game's rules than the page's now.
export const isStale = (player, key, sim) => !!player.values && (player.key !== key || (player.sim ?? null) !== (sim ?? null));

// The lines typed for one talisman: rows [{ id, grade }] (id '' = none) and the locked row; { talisman } (null: an empty slot) or { error: 'repeat' | 'shape' }.
export function typedTalisman({ rows, lock, pending }) {
    const read = (list) => list.filter((r) => r.id).map((r) => ({ id: r.id, grade: Number(r.grade) }));
    const lines = read(rows), roll = read(pending), twice = (l) => new Set(l.map((x) => x.id)).size !== l.length;
    if (twice(lines) || twice(roll)) return { error: 'repeat' };
    if (!lines.length) return roll.length ? { error: 'shape' } : { talisman: null };
    const locked = rows[lock]?.id ? lines.findIndex((l) => l.id === rows[lock].id) : -1;
    // A roll keeps the number of lines and the locked one.
    if (roll.length && (roll.length !== lines.length || (locked >= 0 && !roll.some((l) => l.id === lines[locked].id && l.grade === lines[locked].grade)))) return { error: 'shape' };
    return { talisman: { lines, lock: locked, ...(roll.length ? { pending: roll } : {}) } };
}
// The talisman after the player clicked Use New Roll (useNew) or Keep Current in the game.
export function settleRoll(t, useNew) {
    const { pending, ...now } = t;
    return useNew ? { lines: pending, lock: t.lock >= 0 ? pending.findIndex((l) => l.id === t.lines[t.lock].id) : -1 } : now;
}
