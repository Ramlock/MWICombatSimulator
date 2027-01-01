// Phase 3 upgrade levers of the what-if optimizer (docs/proposals/what-if.md 1.2, 1.4; 3.6 item 3): house rooms,
// ability levels and ability books (personal seals are out of scope for now). Each builder returns candidates in the optimizer's shape
// ({ id, kind, groups, player, monotone, desc, ops, cost: { cost, known, path, note } }); the optimizer's own runs
// measure every gain. Costs are buy-side only (buying pays no market tax).
//
// - houses: each room at every level from the next one to the game's top (--house-up N: +1..+N only). Cost = the sum of the game's upgradeCostsMap
//   for each level crossed (houseRoomDetailMap.json): coin at face value, every item at its +0 ask. Rooms:
//   --house-rooms combat (default: rooms whose usableInActionTypeMap holds combat), all, or a comma list of room
//   names (dojo,gym). Every room also carries global wisdom and rare find, which apply in combat.
// - abilitylevels: each equipped ability +d for d in --ability-steps (default 1,3,5), up to level 200. Books needed =
//   ceil((XP at the target level - XP now) / the book's experienceGain), XP from the game's experience table
//   (levelExperienceTable.json; the same table holds for abilities, design 1.2). XP now is the exporter's
//   learnedAbilities[].experience when the export is this player's; else the XP at the start of the level, so the
//   cost is an upper bound: the cost carries costBound: 'upper' (the optimizer's rows copy it) and its note says so.
// - books: an ability not learned (needs the exporter's learnedAbilities) learned into each open slot (slot 0 takes
//   special abilities only) at each level in --book-levels (default 1): the first book learns it at level 1, XP 0
//   (Combat.md:11; learned abilities at level 1 show experience 0 in the export), duplicates add their XP.
// Ability levels and books follow the player's style and element (stylefit.mjs abilityMisfit): an ability that does not fit
// him is never learned and a held one is never levelled; each such candidate goes to onDrop(entry) (the optimizer's
// left-out list, result.json `otherStyle`) instead.
import xpTable from '../levelExperienceTable.json' with { type: 'json' };
import houseRoomDetailMap from '../../../src/combatsimulator/data/houseRoomDetailMap.json' with { type: 'json' };
import abilitySlotsLevelRequirementList from '../../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json' with { type: 'json' };
import { gameMap } from '../gameData.mjs'; // the item and ability maps of the set the rules setting picks
const itemDetailMap = gameMap('itemDetailMap'), abilityDetailMap = gameMap('abilityDetailMap');
import { playerFit, abilityMisfit } from '../stylefit.mjs';

// The game's experience table, as charm.mjs reads it (read here, not imported: engine.mjs imports this file).
export const XP = xpTable.table;
export const MAX_LEVEL = XP.length;

const short = (h) => h.split('/').pop();
const COIN = '/items/coin';
export const LEVER_NAMES = ['houses', 'abilitylevels', 'books'];

// ---- House rooms ----
export const COMBAT_ROOMS = Object.values(houseRoomDetailMap).filter((r) => r.usableInActionTypeMap?.['/action_types/combat']).map((r) => r.hrid);
export const roomMaxLevel = (room) => Math.max(...Object.keys(houseRoomDetailMap[room].upgradeCostsMap).map(Number));

// buy(itemHrid) -> ask per unit, Infinity when no seller.
export function roomUpgradeCost(room, from, to, buy) {
    let cost = 0;
    const missing = new Set();
    for (let L = from + 1; L <= to; L++) {
        for (const { itemHrid, count } of houseRoomDetailMap[room].upgradeCostsMap[String(L)] || []) {
            const unit = itemHrid === COIN ? 1 : buy(itemHrid);
            if (!Number.isFinite(unit)) missing.add(short(itemHrid));
            else cost += unit * count;
        }
    }
    if (missing.size) return { cost: Infinity, known: false, path: 'house upgrade', note: 'no seller: ' + [...missing].join(', ') };
    return { cost, known: true, path: 'house upgrade', note: '' };
}

export function roomsFor(spec) {
    if (!spec || spec === 'combat') return COMBAT_ROOMS;
    if (spec === 'all') return Object.keys(houseRoomDetailMap);
    return String(spec).split(',').map((x) => (x.startsWith('/') ? x : '/house_rooms/' + x.trim())).map((h) => { if (!houseRoomDetailMap[h]) throw new Error('unknown house room ' + h); return h; });
}

export const roomLevel = (setup, room) => Number(setup.houseRooms?.[room] || 0);
// A room raised from one level to another, as a change: a candidate's, and a row's that stands for several picks (oneperslot.mjs).
export const roomChange = (p, room, from, to) => ({ id: `${p}:house:${short(room)}=${to}`, desc: `${p} ${houseRoomDetailMap[room].name} ${from} -> ${to}`, ops: [{ op: 'house', player: p, room, delta: to - from }] });

// maxUp: the most levels above the one owned; without it, every level up to the top, those more than FAR_ABOVE away marked `far` (core.mjs: one ruled out by
// the payback limit waits for the last look instead of being measured after every step).
const FAR_ABOVE = 2;
export function houseCands(setup, p, { rooms = COMBAT_ROOMS, maxUp = Infinity, buy }) {
    const out = [];
    for (const room of rooms) {
        const from = roomLevel(setup, room), top = roomMaxLevel(room);
        for (let d = 1; d <= maxUp && from + d <= top; d++) {
            out.push({ ...roomChange(p, room, from, from + d), kind: 'house', groups: [`${p}:house:${short(room)}`], player: p, monotone: true, ...(maxUp === Infinity && d > FAR_ABOVE ? { far: true } : {}), cost: roomUpgradeCost(room, from, from + d, buy) });
        }
    }
    return out;
}

// ---- Ability levels and books ----
export const BOOK_OF = Object.fromEntries(Object.values(itemDetailMap).filter((it) => it.abilityBookDetail).map((it) => [it.abilityBookDetail.abilityHrid, it]));
export const xpAt = (level) => XP[level - 1];

// Books to go from xpNow to the start of level `to` (first = true: learning it first takes one book, at level 1, XP 0).
export function booksNeeded(xpNow, to, bookXp, first = false) {
    return (first ? 1 : 0) + Math.max(0, Math.ceil((xpAt(to) - (first ? 0 : xpNow)) / bookXp - 1e-9));
}

// What a player has of each ability before the search: { <ability>: { level, xp, exact } }. `base`: his setup as the search found it; `learned`: the
// exporter's learnedAbilities, or null. A held ability the export does not list at its level, or one listed with no XP figure (a teammate's: the game shows only
// its level), counts the XP at the start of the level (exact: false).
export const xpOfLearned = (l) => (l?.experience == null || !Number.isFinite(Number(l.experience)) ? null : Number(l.experience));
export function ownedAbilities(base, learned) {
    const out = {};
    for (const l of learned || []) if (Number(l.level) > 0) { const xp = xpOfLearned(l); out[l.abilityHrid] = { level: Number(l.level), xp: xp ?? xpAt(Number(l.level)), exact: xp !== null }; }
    for (const a of base.abilities || []) {
        const level = Number(a?.level);
        if (a?.abilityHrid && out[a.abilityHrid]?.level !== level) out[a.abilityHrid] = { level, xp: xpAt(level), exact: false };
    }
    return out;
}

// The books the abilities of a loadout take over what the player has: { <ability>: { book, books, cost, exact } }, none for one he has at that level.
function booksOf(abilities, owned, buy) {
    const out = {};
    for (const a of abilities || []) {
        const own = owned[a?.abilityHrid], level = Number(a?.level);
        if (!a?.abilityHrid || own?.level >= level) continue;
        const book = BOOK_OF[a.abilityHrid], books = book ? booksNeeded(own?.xp ?? 0, level, book.abilityBookDetail.experienceGain, !own) : 0;
        out[a.abilityHrid] = { book, books, cost: !book ? Infinity : books * buy(book.hrid), exact: !own || own.exact };
    }
    return out;
}

// The price of going from the loadout `before` to `after` (two `abilities` lists). The changes of a search are bought together, so the price is the
// books `after` takes less the books `before` takes, each counted from what the player has: the books of an ability a later change takes out of the
// loadout are never bought, and two level steps on one ability are one purchase.
//   cost, known, path, note   as every candidate; the note counts the books this change adds
//   costBound: 'upper'        an added book count starts from an unknown XP inside the level
//   insteadOf, spend          only when books are no longer bought: [{ item (the book), books, cost }], and what the change adds to the player's
//                             spending (budgets.mjs spendOf), below 0 when it frees more than it adds
export function booksChange(before, after, owned, buy) {
    const was = booksOf(before, owned, buy), is = booksOf(after, owned, buy);
    const added = Object.keys(is).map((h) => ({ ...is[h], books: is[h].books - (was[h]?.books ?? 0), cost: is[h].cost - (was[h]?.cost ?? 0) }));
    const freed = Object.keys(was).filter((h) => !is[h] && was[h].books > 0).map((h) => ({ item: was[h].book.hrid, books: was[h].books, cost: was[h].cost }));
    if (added.some((a) => !a.book)) return { cost: Infinity, known: false, path: 'books', note: 'no ability book' };
    const noSeller = added.find((a) => !Number.isFinite(a.cost));
    if (noSeller) return { cost: Infinity, known: false, path: 'books', note: `no seller: ${short(noSeller.book.hrid)} (${noSeller.books} books)` };
    const cost = added.reduce((t, a) => t + a.cost, 0) - freed.reduce((t, f) => t + f.cost, 0), bought = added.filter((a) => a.books > 0), upper = bought.some((a) => !a.exact);
    return { cost, known: true, path: 'books', ...(upper ? { costBound: 'upper' } : {}), note: bought.map((a) => `${a.books} x ${short(a.book.hrid)}`).join(', ') + (upper ? '; upper bound (XP inside the level unknown)' : ''),
        ...(freed.length ? { spend: cost, insteadOf: freed } : {}) };
}
const withAbility = (abilities, i, a) => { const out = [...(abilities || [])]; out[i] = a; return out; };

// An ability that does not fit the player: hands the candidate to onDrop and returns true.
function dropped(fit, ability, rec, onDrop) {
    const bound = abilityMisfit(ability, fit);
    if (!bound) return false;
    onDrop?.({ ...rec, bound, wants: fit });
    return true;
}

// learned: the exporter's learnedAbilities for this player, or null. base: the player's setup as the search found it (the abilities he has before any
// change); none given: `setup` is it.
export function abilityLevelCands(setup, p, { steps = [1, 3, 5], buy, learned = null, base = setup, onDrop = null }) {
    const out = [], fit = playerFit(setup, itemDetailMap), owned = ownedAbilities(base, learned);
    (setup.abilities || []).forEach((a, i) => {
        if (!a?.abilityHrid) return;
        const level = Number(a.level);
        for (const d of steps) {
            if (level + d > MAX_LEVEL) continue;
            const id = `${p}:ability${i}+${d}`, desc = `${p} ${short(a.abilityHrid)} ${level} -> ${level + d}`;
            if (dropped(fit, a.abilityHrid, { id, player: p, kind: 'abilityLevel', slot: `ability${i}`, desc, from: { ability: a.abilityHrid, level }, to: { ability: a.abilityHrid, level: level + d } }, onDrop)) continue;
            out.push({ id, kind: 'abilityLevel', groups: [`${p}:ability${i}`], player: p, monotone: true, desc, ops: [{ op: 'abilityLevel', player: p, index: i, delta: d }], cost: booksChange(setup.abilities, withAbility(setup.abilities, i, { ...a, level: level + d }), owned, buy) });
        }
    });
    return out;
}

const meetsReq = (setup, req = []) => req.every((r) => (setup.player[short(r.skillHrid) + 'Level'] ?? 0) >= r.level);
export const slotOpen = (setup, i) => (setup.player.intelligenceLevel ?? 0) >= abilitySlotsLevelRequirementList[i + 1];

export function bookCands(setup, p, { levels = [1], buy, learned, base = setup, onDrop = null }) {
    if (!learned) return [];
    const fit = playerFit(setup, itemDetailMap);
    const owned = ownedAbilities(base, learned); // never learned again, also when an earlier change took it out of the loadout
    const held = new Set((setup.abilities || []).map((a) => a?.abilityHrid).filter(Boolean));
    const out = [];
    for (const [ability, book] of Object.entries(BOOK_OF)) {
        const det = abilityDetailMap[ability];
        if (!det || owned[ability] || held.has(ability) || !meetsReq(setup, book.abilityBookDetail.levelRequirements)) continue;
        for (let i = 0; i < 5; i++) {
            if (!slotOpen(setup, i) || !!det.isSpecialAbility !== (i === 0)) continue;
            const was = setup.abilities?.[i]?.abilityHrid ? `${short(setup.abilities[i].abilityHrid)} ${setup.abilities[i].level}` : 'empty';
            for (const L of levels) {
                const id = `${p}:ability${i}=book:${short(ability)}@${L}`, desc = `${p} ability ${i + 1} ${was} -> learn ${short(ability)} ${L}`;
                if (dropped(fit, ability, { id, player: p, kind: 'book', slot: `ability${i}`, desc, from: setup.abilities?.[i]?.abilityHrid ? { ability: setup.abilities[i].abilityHrid, level: setup.abilities[i].level } : null, to: { ability, level: L } }, onDrop)) continue;
                out.push({ id, kind: 'book', groups: [`${p}:ability${i}`], player: p, monotone: false, desc, ops: [{ op: 'ability', player: p, index: i, ability, level: L }], cost: booksChange(setup.abilities, withAbility(setup.abilities, i, { abilityHrid: ability, level: L }), owned, buy) });
            }
        }
    }
    return out;
}

// The optimizer's entry: every open lever of this file for one player. arg(name, def) reads a command-line flag;
// ex is the exporter JSON when it is this player's, else null; base is the player's setup as the search found it. warn(line) prints a warning, once per player and
// lever for the run (the optimizer rebuilds candidates after each greedy step).
const warned = new Set();
export function upgradeCands(setup, p, levers, { arg, pricer, ex, base = setup, onDrop = null, warn = (l) => console.log(l) }) {
    const buy = (h) => pricer.buy(h, 0).cost;
    const nums = (v, d) => (v && v !== true ? String(v).split(',').map(Number) : d);
    const learned = ex?.learnedAbilities || null;
    const once = (key, line) => { if (!warned.has(key)) { warned.add(key); warn(line); } };
    const levels = levers.has('abilitylevels') ? abilityLevelCands(setup, p, { steps: nums(arg('ability-steps', null), [1, 3, 5]), buy, learned, base, onDrop }) : [];
    const bounds = levels.filter((c) => c.cost.costBound === 'upper').length;
    if (bounds) once(p + ':abilitylevels', `warning: ${p}: ${bounds} of ${levels.length} ability-level rows cost an upper bound (no exporter experience for ${p} at that level; pass --export with ${p}'s export)`);
    if (levers.has('books') && !learned) once(p + ':books', `warning: ${p}: no book candidates generated; books need the exporter's learned-ability list for ${p} (--export with ${p}'s export)`);
    return [
        ...(levers.has('houses') ? houseCands(setup, p, { rooms: roomsFor(arg('house-rooms', 'combat')), maxUp: Number(arg('house-up', Infinity)), buy }) : []),
        ...levels,
        ...(levers.has('books') ? bookCands(setup, p, { levels: nums(arg('book-levels', null), [1]), buy, learned, base, onDrop }) : []),
    ];
}
