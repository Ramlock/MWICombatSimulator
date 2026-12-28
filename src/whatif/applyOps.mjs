// The what-if ops: a list of edits applied to clones of the party's setup JSON (the simulator's solo export format plus
// a "name"), shared by the Node tools (tools/whatif/variants.mjs re-exports it) and the What-if window in the page.
// Browser-safe: no Node imports. Each op names its player. Ops:
//   { "op": "enhance", "player": "<player>", "slot": "ring", "delta": 1 }        slot = item location without prefix
//   { "op": "equip", "player": "<player>", "slot": "ring", "item": "/items/x", "level": 5 }
//   { "op": "food", "player": "<player>", "index": 0, "item": "/items/spaceberry_cake" }   item null empties the slot;
//       "replace": "/items/x" instead of "index" picks the slot holding that item
//   { "op": "drink", "player": "<player>", "index": 0, "item": "/items/x" }
//   { "op": "ability", "player": "<player>", "index": 3, "ability": "/abilities/life_drain", "level": 51 }
//       "replace": "/abilities/x" instead of "index" picks the slot holding it; no "level" keeps the slot's level; ability null empties the slot
//   { "op": "abilityLevel", "player": "<player>", "index": 3, "delta": 1 }
//   { "op": "abilityOrder", "player": "<player>", "order": [0, 2, 1, 3, 4] }   new slot i holds old slot order[i]
//   { "op": "unequip", "player": "<player>", "slot": "off_hand" }                empties the slot (a two-hand swap)
//   { "op": "level", "player": "<player>", "skill": "magic", "delta": 1 }        a combat skill level (player.<skill>Level)
//   { "op": "house", "player": "<player>", "room": "/house_rooms/dojo", "delta": 1 }
//   { "op": "trigger", "player": "<player>", "hrid": "/abilities/x", "triggers": [ ... ] }
//   { "op": "shrine", "player": "<player>", "buff": "/guild_buffs/force_combat", "delta": 1 }   a combat guild shrine buff level
import { guildLevels } from '../guildLevels.mjs';

function slotOf(setup, slot) {
    const it = setup.player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + slot);
    if (!it) throw new Error(`${setup.name} has nothing in slot ${slot}`);
    return it;
}

export function applyOps(setups, ops = []) {
    const out = structuredClone(setups);
    for (const o of ops) {
        const s = out.find((x) => x.name === o.player);
        if (!s) throw new Error('No player ' + o.player);
        switch (o.op) {
            case 'enhance': slotOf(s, o.slot).enhancementLevel += o.delta; break;
            case 'equip': {
                const it = s.player.equipment.find((e) => e.itemLocationHrid === '/item_locations/' + o.slot);
                if (it) { it.itemHrid = o.item; it.enhancementLevel = o.level ?? 0; }
                else s.player.equipment.push({ itemLocationHrid: '/item_locations/' + o.slot, itemHrid: o.item, enhancementLevel: o.level ?? 0 });
                break;
            }
            case 'food':
            case 'drink': {
                const key = o.op === 'food' ? 'food' : 'drinks';
                const list = s[key]['/action_types/combat'];
                const i = o.replace ? list.findIndex((x) => x?.itemHrid === o.replace) : o.index;
                if (i < 0) throw new Error(`${s.name} has no ${o.replace}`);
                list[i] = o.item ? { itemHrid: o.item } : null;
                break;
            }
            case 'ability': {
                const i = o.replace ? s.abilities.findIndex((x) => x?.abilityHrid === o.replace) : o.index;
                if (i < 0) throw new Error(`${s.name} has no ${o.replace}`);
                s.abilities[i] = o.ability ? { abilityHrid: o.ability, level: o.level ?? s.abilities[i].level } : null;
                break;
            }
            case 'abilityLevel': s.abilities[o.index].level = Number(s.abilities[o.index].level) + o.delta; break;
            case 'abilityOrder': { const old = s.abilities; s.abilities = o.order.map((j) => old[j]); break; }
            case 'unequip': s.player.equipment = s.player.equipment.filter((e) => e.itemLocationHrid !== '/item_locations/' + o.slot); break;
            case 'level': { const k = o.skill + 'Level'; if (!(k in s.player)) throw new Error(`${s.name} has no ${k}`); s.player[k] = Number(s.player[k]) + o.delta; break; }
            case 'house': s.houseRooms[o.room] = (s.houseRooms[o.room] || 0) + o.delta; break;
            // The level now is read as the import reads it (guildLevels: guildBuffs wins over guildCombatBuffLevels); the new level goes into guildBuffs.
            case 'shrine': s.guildBuffs = { ...(s.guildBuffs || {}), [o.buff]: (guildLevels(s)[o.buff] || 0) + o.delta }; break;
            case 'trigger': s.triggerMap = { ...(s.triggerMap || {}), [o.hrid]: o.triggers }; break;
            default: throw new Error('Unknown op ' + o.op);
        }
    }
    return out;
}

// Puts a search's changes on the page's party as the search measured them: the ops run on the party the search started from (`base`), and what they change is
// written over the page's own value, never added to it. So one press, two presses, or step 1 and then steps 1 to 2 all give the same setup, and what the player
// changed on the page elsewhere since the search stays. The hands are one place (a two-hand weapon and a main or off hand never stand together), and so is a
// food, drink or ability list that would hold one thing twice. `page` and `base` are setups with names; every player of the ops is in both.
const HANDS = ['main_hand', 'off_hand', 'two_hand'];
const COMBAT = '/action_types/combat';
export function applyMeasured(page, base, ops = []) {
    const target = applyOps(base, ops), out = structuredClone(page);
    const loc = (slot) => '/item_locations/' + slot;
    const places = new Map(); // player and list ('food', 'drinks', 'abilities') -> the places the ops change; written once, at the end, from the final list
    const touch = (o, list, at) => { const k = o.player + '|' + list; places.set(k, { player: o.player, list, at: [...(places.get(k)?.at ?? []), ...at] }); };
    const listOf = (s, list) => (list === 'abilities' ? s.abilities : s[list]?.[COMBAT]) ?? [], idOf = (x) => x?.itemHrid ?? x?.abilityHrid;
    const placeOf = (o, list) => o.index ?? listOf(base.find((x) => x.name === o.player), list).findIndex((x) => idOf(x) === o.replace);
    for (const o of ops) {
        const s = out.find((x) => x.name === o.player), t = target.find((x) => x.name === o.player);
        if (!s || !t) throw new Error('No player ' + o.player);
        switch (o.op) {
            case 'enhance': case 'equip': case 'unequip': {
                const slots = (HANDS.includes(o.slot) ? HANDS : [o.slot]).map(loc), worn = t.player.equipment.filter((e) => slots.includes(e.itemLocationHrid));
                s.player.equipment = [...s.player.equipment.filter((e) => !slots.includes(e.itemLocationHrid)), ...structuredClone(worn)];
                break;
            }
            case 'food': touch(o, 'food', [placeOf(o, 'food')]); break;
            case 'drink': touch(o, 'drinks', [placeOf(o, 'drinks')]); break;
            case 'ability': case 'abilityLevel': touch(o, 'abilities', [placeOf(o, 'abilities')]); break;
            case 'abilityOrder': touch(o, 'abilities', o.order.flatMap((j, i) => (j !== i ? [i] : []))); break;
            case 'level': s.player[o.skill + 'Level'] = t.player[o.skill + 'Level']; break;
            case 'house': s.houseRooms = { ...(s.houseRooms || {}), [o.room]: t.houseRooms[o.room] }; break;
            case 'shrine': s.guildBuffs = { ...(s.guildBuffs || {}), [o.buff]: t.guildBuffs[o.buff] }; break;
            case 'trigger': s.triggerMap = { ...(s.triggerMap || {}), [o.hrid]: structuredClone(o.triggers) }; break;
            default: throw new Error('Unknown op ' + o.op);
        }
    }
    for (const { player, list, at } of places.values()) {
        const s = out.find((x) => x.name === player), mine = listOf(s, list), theirs = listOf(target.find((x) => x.name === player), list);
        const put = Array.from({ length: Math.max(mine.length, theirs.length) }, (_, i) => (at.includes(i) ? theirs : mine)[i] ?? null), held = put.map(idOf).filter(Boolean);
        const now = structuredClone(new Set(held).size < held.length ? theirs : put); // the whole measured list when one thing would stand twice
        if (list === 'abilities') s.abilities = now; else s[list] = { ...s[list], [COMBAT]: now };
    }
    return out;
}
