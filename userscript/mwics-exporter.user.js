// ==UserScript==
// @name         MWI Combat Tracker
// @namespace    https://github.com/Ramlock/MWICombatSimulator
// @version      0.18.0
// @description  Combat recorder and read-only export for the MWICS combat simulator: your character (setup JSON, learned abilities, inventory, Coin) and a combat recorder (loot, damage, healing, buffs per party slot) that can append to a file through a local helper. Sends nothing to the game or to any server (it reads the game's public market price file); the only place it can send to is a helper on 127.0.0.1 that you give a token. Presses nothing in the game.
// @author       Ramlock
// @license      CC-BY-NC-SA-4.0
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://ramlock.github.io/MWICombatSimulator/*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      127.0.0.1
// @connect      localhost
// @downloadURL  https://raw.githubusercontent.com/Ramlock/MWICombatSimulator/main/userscript/mwics-exporter.user.js
// @updateURL    https://raw.githubusercontent.com/Ramlock/MWICombatSimulator/main/userscript/mwics-exporter.user.js
// ==/UserScript==

// Attribution (CC-BY-NC-SA-4.0, shared alike):
// - Toolasha by Celasha (https://greasyfork.org/en/scripts/562662-toolasha), version 2.108.4: the shape of the sim export
//   (constructSelfPlayer) and the guild shrine levels (buildSelfGuildCombatBuffLevels), reworked here.
// - MWITools by bot7420, shykai and Stella (https://greasyfork.org/en/scripts/494467), version 26.4.23: the read-only
//   MessageEvent.prototype.data hook (hookWS) and the game socket hosts, reworked here.
// Field map: docs/codebase/game-data-fields.md in https://github.com/Ramlock/MWICombatSimulator.

(function () {
    'use strict';

    // One toggle row per data kind, in the design's order (docs/proposals/what-if.md, 4.4 item 2). All on by default.
    const KINDS = [
        { key: 'gear', label: 'Equipped gear and enhancement levels' },
        { key: 'equippedAbilities', label: 'Equipped abilities and their triggers' },
        { key: 'consumables', label: 'Food, drinks and their triggers' },
        { key: 'houseRooms', label: 'House rooms' },
        { key: 'achievements', label: 'Achievements' },
        { key: 'guildBuffs', label: 'Guild buffs' },
        { key: 'skillLevels', label: 'Skill levels' },
        { key: 'skillXp', label: 'XP of each combat skill' },
        { key: 'learnedAbilities', label: 'Learned abilities with XP' },
        { key: 'inventory', label: 'Inventory' },
        { key: 'talismanInventory', label: 'Talisman inventory' },
        { key: 'coin', label: 'Liquid Coin' },
    ];
    // The slots the sim imports (the skilling tool slots, /item_locations/*_tool, stay out).
    const COMBAT_SLOTS = ['head', 'body', 'legs', 'feet', 'hands', 'off_hand', 'pouch', 'neck', 'earrings', 'ring', 'back', 'belt', 'charm', 'trinket', 'main_hand', 'two_hand'].map((s) => '/item_locations/' + s);
    const COMBAT_SKILLS = ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'];
    const COMBAT_SHRINES = ['force', 'tempo', 'spirit', 'rarity', 'scholar'];
    // Used only when the game's own ability data (init client data) cannot be read.
    const FALLBACK_SPECIAL_ABILITIES = ['/abilities/critical_aura', '/abilities/fierce_aura', '/abilities/guardian_aura', '/abilities/insanity', '/abilities/invincible', '/abilities/mystic_aura', '/abilities/promote', '/abilities/revive', '/abilities/speed_aura'];
    const GAME_SOCKET_HOSTS = ['api.milkywayidle.com/ws', 'api-test.milkywayidle.com/ws'];
    const INVENTORY = '/item_locations/inventory';
    const COIN = '/items/coin';
    const COMBAT = '/action_types/combat';

    function defaultToggles() {
        const t = {};
        for (const k of KINDS) t[k.key] = true;
        return t;
    }

    function isSpecial(abilityHrid, clientObj) {
        const detail = clientObj?.abilityDetailMap?.[abilityHrid];
        if (detail) return !!detail.isSpecialAbility;
        return FALLBACK_SPECIAL_ABILITIES.includes(abilityHrid);
    }

    function combatBuffHrid(name, clientObj) {
        const shrineHrid = '/guild_shrines/' + name;
        for (const [hrid, buff] of Object.entries(clientObj?.guildBuffDetailMap || {})) {
            if (buff.shrineHrid === shrineHrid && buff.isCombat) return hrid;
        }
        return '/guild_buffs/' + name + '_combat';
    }
    function guildCombatBuffLevels(characterObj, clientObj) {
        const buffMap = characterObj.characterGuildBuffMap || {};
        const unlocked = characterObj.guildBuildingLevelMap || {};
        const levels = {};
        for (const name of COMBAT_SHRINES) levels[name] = Math.min(buffMap[combatBuffHrid(name, clientObj)]?.level || 0, unlocked['/guild_shrines/' + name] || 0);
        return levels;
    }
    // The guild's level of each combat shrine (guildBuildingLevelMap, your own character only: a teammate's profile does not show it).
    function guildShrineLevels(characterObj) {
        const built = characterObj.guildBuildingLevelMap || {};
        const levels = {};
        for (const name of COMBAT_SHRINES) levels[name] = built['/guild_shrines/' + name] || 0;
        return levels;
    }
    // A teammate's own purchased levels, from their shared profile (guildBuffLevelMap, keyed by guild-buff hrid; no unlocked cap is shown).
    function profileGuildLevels(levelMap, clientObj) {
        const levels = {};
        for (const name of COMBAT_SHRINES) { const v = levelMap[combatBuffHrid(name, clientObj)]; levels[name] = typeof v === 'number' ? v : v?.level || 0; }
        return levels;
    }

    // The sim's five ability slots: the special ability first, then up to four others in the order given.
    function abilitySlots(list, clientObj) {
        const slots = [];
        for (let i = 0; i < 5; i++) slots.push({ abilityHrid: '', level: 1 });
        let next = 1;
        for (const a of list || []) {
            if (!a?.abilityHrid) continue;
            if (isSpecial(a.abilityHrid, clientObj)) slots[0] = { abilityHrid: a.abilityHrid, level: a.level || 1 };
            else if (next < 5) slots[next++] = { abilityHrid: a.abilityHrid, level: a.level || 1 };
        }
        return slots;
    }

    // Pure: builds the export from the game's init_character_data payload. A kind switched off is left out (unknown, never empty).
    // tal (optional): the recorder's live talisman state ({ list, power, seen }, kept from talismans_updated and character_stats_updated
    // after init_character_data); used when it has seen the game's list, else the payload's own characterTalismans and talisman power.
    function buildExport(characterObj, clientObj, toggles, tal) {
        const on = { ...defaultToggles(), ...(toggles || {}) };
        const out = {};

        if (on.skillLevels || on.gear) out.player = {};
        if (on.skillLevels) {
            for (const s of COMBAT_SKILLS) out.player[s + 'Level'] = 1;
            for (const skill of characterObj.characterSkills || []) {
                const name = String(skill.skillHrid || '').split('/').pop();
                if (COMBAT_SKILLS.includes(name)) out.player[name + 'Level'] = skill.level;
            }
        }
        if (on.gear) {
            out.player.equipment = [];
            for (const item of characterObj.characterItems || []) {
                if (COMBAT_SLOTS.includes(item.itemLocationHrid)) {
                    out.player.equipment.push({ itemLocationHrid: item.itemLocationHrid, itemHrid: item.itemHrid, enhancementLevel: item.enhancementLevel || 0 });
                }
            }
        }

        // The equipped talismans, with the gear: the simulator's field { power, lines: [{ modifier, grade }] } (src/combatsimulator/talismans.js),
        // read through talismanLines (slotted talismans only). No talisman data, or no equipped line: no field (absent, never empty or zero).
        if (on.gear) {
            const t = talismansForSim(characterObj, clientObj, tal);
            if (t) out.talismans = t;
        }

        if (on.consumables) {
            const slots = (map) => {
                const list = [];
                const src = map?.[COMBAT] || [];
                for (let i = 0; i < 3; i++) list.push({ itemHrid: src[i]?.itemHrid || '' });
                return { [COMBAT]: list };
            };
            out.food = slots(characterObj.actionTypeFoodSlotsMap);
            out.drinks = slots(characterObj.actionTypeDrinkSlotsMap);
        }

        if (on.equippedAbilities) {
            out.abilities = abilitySlots(characterObj.combatUnit?.combatAbilities, clientObj);
        }

        if (on.equippedAbilities || on.consumables) {
            out.triggerMap = {
                ...(on.equippedAbilities ? characterObj.abilityCombatTriggersMap || {} : {}),
                ...(on.consumables ? characterObj.consumableCombatTriggersMap || {} : {}),
            };
        }

        if (on.houseRooms) {
            out.houseRooms = {};
            for (const room of Object.values(characterObj.characterHouseRoomMap || {})) out.houseRooms[room.houseRoomHrid] = room.level;
        }

        if (on.achievements) {
            out.achievements = {};
            for (const a of characterObj.characterAchievements || []) {
                if (a?.achievementHrid) out.achievements[a.achievementHrid] = !!a.isCompleted;
            }
        }

        if (on.guildBuffs) {
            out.guildCombatBuffLevels = guildCombatBuffLevels(characterObj, clientObj);
            out.guildShrineLevels = guildShrineLevels(characterObj);
        }

        const name = characterObj.character?.name;
        if (name) out.name = name;
        // The character's kind (the game's gameMode: standard, ironcow, legacy_ironcow), shown to everyone in the game, so like the name it has no switch. None told: no field.
        if (characterObj.character?.gameMode) out.gameMode = characterObj.character.gameMode;

        // New keys, not read by today's import (docs/codebase/game-data-fields.md, "The export").
        // The XP each combat skill has now (its total): how far into its level it is. A skill the game gives no number for is left out; none at all: no field.
        if (on.skillXp) {
            const xp = {};
            for (const s of characterObj.characterSkills || []) { const k = String(s?.skillHrid || '').split('/').pop(); if (COMBAT_SKILLS.includes(k) && Number.isFinite(s.experience)) xp[k] = s.experience; }
            if (Object.keys(xp).length) out.skillXp = xp;
        }
        if (on.learnedAbilities) {
            out.learnedAbilities = (characterObj.characterAbilities || []).filter((a) => a?.abilityHrid).map((a) => ({ abilityHrid: a.abilityHrid, level: a.level || 0, experience: a.experience || 0 }));
        }
        if (on.inventory) {
            out.inventory = (characterObj.characterItems || []).filter((i) => i.itemLocationHrid === INVENTORY && i.itemHrid !== COIN).map((i) => ({ itemHrid: i.itemHrid, enhancementLevel: i.enhancementLevel || 0, count: i.count || 0 }));
        }
        // Every talisman the character owns, equipped or not (talismanInventory: see talismanInventory). No talisman data, or an empty list: no field.
        if (on.talismanInventory) {
            const ti = talismanInventory(characterObj, clientObj, tal);
            if (ti) out.talismanInventory = ti;
        }
        if (on.coin) {
            const coin = (characterObj.characterItems || []).find((i) => i.itemLocationHrid === INVENTORY && i.itemHrid === COIN);
            out.coin = coin?.count || 0;
        }
        return out;
    }

    // ================= Group export (the party, for the sim's "All players import") =================
    // Pure. The sim takes one JSON object keyed by slot "1".."5", each value a player in the same shape as buildExport. Self comes
    // from init_character_data. The others come from what the game shows for them: the battle start (abilities, food, drinks, slot
    // order) and, once the player opened a member's profile in the game, the shared profile (levels, gear, triggers, house, achievements).
    // A kind nothing supplies is left out (unknown, never empty): the sim keeps the slot's prior value for it.
    const PROFILE_MAX = 20;
    const SLOT_KINDS = ['skillLevels', 'gear', 'equippedAbilities', 'consumables', 'triggers', 'houseRooms', 'achievements', 'guildBuffs'];

    // A battle start cut down to what the group export needs, in the game's slot order.
    function trimBattle(msg) {
        return (msg && msg.players || []).filter((p) => p && p.isPlayer !== false).map((p) => ({
            id: p.character?.id ?? null,
            name: p.name || p.character?.name || '',
            ...(p.character?.gameMode ? { gameMode: p.character.gameMode } : {}),
            abilities: (p.combatAbilities || []).filter((a) => a?.abilityHrid).map((a) => ({ abilityHrid: a.abilityHrid, level: a.level || 1 })),
            consumables: (p.combatConsumables || []).filter((c) => c?.itemHrid).map((c) => c.itemHrid),
        }));
    }

    // When the current fight began (ms): the battle start's combatStartTime, the start of the combat action (the same in every battle of it).
    // Null when it does not parse. The game writes nanoseconds; the fraction is cut to milliseconds before parsing.
    function fightStartOf(msg) {
        const s = msg && typeof msg.combatStartTime === 'string' ? msg.combatStartTime.replace(/(\.\d{3})\d+/, '$1') : '';
        const t = s ? Date.parse(s) : NaN;
        return Number.isFinite(t) ? t : null;
    }
    // The abilities as a comparable key (ability and level, order ignored).
    const abilityKey = (list) => (Array.isArray(list) ? list : []).filter((a) => a && a.abilityHrid).map((a) => a.abilityHrid + ':' + (a.level || 1)).sort().join('|');

    // A shared profile (the game's profile_shared message) cut down to what the group export needs; null when it names nobody.
    function trimProfile(msg) {
        const p = (msg && msg.profile) || null;
        if (!p) return null;
        const id = p.characterSkills?.[0]?.characterID ?? p.sharableCharacter?.id ?? null;
        const name = p.sharableCharacter?.name || '';
        if (id == null && !name) return null;
        const out = { id, name, t: Date.now() };
        if (p.sharableCharacter?.gameMode) out.gameMode = p.sharableCharacter.gameMode;
        if (Array.isArray(p.characterSkills)) {
            out.skills = {};
            for (const s of p.characterSkills) {
                const k = String(s.skillHrid || '').split('/').pop();
                if (COMBAT_SKILLS.includes(k)) out.skills[k] = s.level;
            }
        }
        if (p.wearableItemMap) out.equipment = Object.values(p.wearableItemMap).filter((i) => i && COMBAT_SLOTS.includes(i.itemLocationHrid)).map((i) => ({ itemLocationHrid: i.itemLocationHrid, itemHrid: i.itemHrid, enhancementLevel: i.enhancementLevel || 0 }));
        if (Array.isArray(p.equippedAbilities)) out.abilities = p.equippedAbilities.filter((a) => a?.abilityHrid).map((a) => ({ abilityHrid: a.abilityHrid, level: a.level || 1 }));
        if (p.abilityCombatTriggersMap) out.abilityTriggers = p.abilityCombatTriggersMap;
        if (p.consumableCombatTriggersMap) out.consumableTriggers = p.consumableCombatTriggersMap;
        if (p.characterHouseRoomMap) { out.houseRooms = {}; for (const r of Object.values(p.characterHouseRoomMap)) if (r?.houseRoomHrid) out.houseRooms[r.houseRoomHrid] = r.level; }
        if (p.guildId != null) out.guildId = p.guildId;
        if (p.guildBuffLevelMap && typeof p.guildBuffLevelMap === 'object') out.guildBuffLevelMap = p.guildBuffLevelMap;
        if (p.characterAchievements) { out.achievements = {}; for (const a of Object.values(p.characterAchievements)) if (a?.achievementHrid) out.achievements[a.achievementHrid] = !!a.isCompleted; }
        return out;
    }

    // Who is in the group, in slot order: [{ id, name, unit (the last battle's member, or null) }]. members: the last battle seen by any character of
    // this browser, so it counts only when this character was in it. party: the game's partyInfo when it came after that battle, null for no party,
    // undefined when the battle is the newer of the two. A party that lists other people than the battle wins (its battle has not been seen); one that
    // lists nobody but is not over says nothing.
    function groupRoster(co, selfId, members, party) {
        const mine = selfId == null || members.some((m) => m.id === selfId) ? members : [];
        const listed = (p) => Object.values((p && p.partySlotMap) || {}).filter((m) => m && m.characterID != null).slice(0, 5).map((m) => ({ id: m.characterID, name: '', unit: null }));
        const ofBattle = mine.slice(0, 5).map((m) => ({ id: m.id, name: m.name, unit: m }));
        if (!mine.length) return listed(party === undefined ? co && co.partyInfo : party);
        if (party === undefined) return ofBattle;
        if (!party || !party.party || party.party.status === 'disbanded') return ofBattle.filter((r) => r.id === selfId);
        const now = listed(party), same = now.length === ofBattle.length && now.every((r) => ofBattle.some((b) => b.id === r.id));
        return !now.length || same ? ofBattle : now.map((r) => ofBattle.find((b) => b.id === r.id) || r);
    }

    // ctx: { characterObj (init_character_data), clientObj, toggles, members (trimBattle result), partyInfo (groupRoster's party), profiles (trimProfile results),
    // ownExport, fightStart }. fightStart (ms, fightStartOf of the last battle start): a member's profile seen before it is old.
    // ownExport (the snapshot for the simulator page only, never the clipboard copy): the user's own slot also carries
    // the inventory, the talisman inventory, the learned abilities, the XP of each combat skill and the liquid Coin, as the character export writes them (the page keeps them for the What-if searches
    // and never puts them in a sim slot). The clipboard copy has none of them, Coin above all: players paste it to each other. No other member has any.
    // Returns { group, slots: [{ slot, name, self, have[], missing[], seen?, old? }] }, or null when no slot has any data. A member slot
    // whose profile was opened carries seen (the profile's time, ms) and, in the export, profileSeen (the same time, ISO; the simulator's import
    // keeps it as an inert key of that slot). old lists why that profile is out of date: 'beforeFight' (seen before fightStart) and
    // 'abilities' (its abilities differ from the battle start's); absent when it is not.
    function buildGroupExport(ctx) {
        const base = { ...defaultToggles(), ...(ctx.toggles || {}) };
        const on = { ...base, skillXp: ctx.ownExport ? !!base.skillXp : false, learnedAbilities: ctx.ownExport ? !!base.learnedAbilities : false, inventory: ctx.ownExport ? !!base.inventory : false, talismanInventory: ctx.ownExport ? !!base.talismanInventory : false, coin: ctx.ownExport ? !!base.coin : false };
        const co = ctx.characterObj || null, client = ctx.clientObj || null;
        const selfId = co?.character?.id ?? null;
        const profiles = ctx.profiles || [];
        const roster = groupRoster(co, selfId, ctx.members || [], ctx.partyInfo);
        const fightStart = roster.some((r) => r.unit) ? ctx.fightStart : null; // of a battle this group was in
        const group = {}, slots = [];
        const find = (r) => profiles.find((p) => (p.id != null && p.id === r.id) || (p.name && p.name === r.name));
        const add = (slot, r) => {
            const isSelf = !!co && selfId != null && r.id === selfId;
            const prof = isSelf ? null : find(r);
            let out, guild, seen = null; const have = [], old = [];
            if (isSelf) {
                out = buildExport(co, client, on, ctx.tal);
                if (on.skillLevels) have.push('skillLevels');
                if (on.gear) have.push('gear');
                if (on.equippedAbilities) have.push('equippedAbilities');
                if (on.consumables) have.push('consumables');
                if (on.equippedAbilities || on.consumables) have.push('triggers');
                if (on.houseRooms) have.push('houseRooms');
                if (on.achievements) have.push('achievements');
                if (on.guildBuffs) have.push('guildBuffs');
            } else {
                out = {};
                const player = {};
                if (on.skillLevels && prof?.skills) { for (const s of COMBAT_SKILLS) if (prof.skills[s] != null) player[s + 'Level'] = prof.skills[s]; have.push('skillLevels'); }
                if (on.gear && prof?.equipment) { player.equipment = prof.equipment; have.push('gear'); }
                if (Object.keys(player).length) out.player = player;
                if (on.equippedAbilities) {
                    const list = r.unit ? r.unit.abilities : prof?.abilities;
                    if (list) { out.abilities = abilitySlots(list, client); have.push('equippedAbilities'); }
                }
                if (on.consumables && r.unit) {
                    const drinks = [], food = [];
                    for (const h of r.unit.consumables || []) {
                        const cat = client?.itemDetailMap?.[h]?.categoryHrid;
                        const isDrink = cat ? cat.endsWith('/drink') : /coffee$/.test(h);
                        (isDrink ? drinks : food).push(h);
                    }
                    const pad = (a) => { const l = []; for (let i = 0; i < 3; i++) l.push({ itemHrid: a[i] || '' }); return { [COMBAT]: l }; };
                    out.food = pad(food); out.drinks = pad(drinks); have.push('consumables');
                }
                const trig = { ...(on.equippedAbilities && prof?.abilityTriggers ? prof.abilityTriggers : {}), ...(on.consumables && prof?.consumableTriggers ? prof.consumableTriggers : {}) };
                if ((on.equippedAbilities && prof?.abilityTriggers) || (on.consumables && prof?.consumableTriggers)) { out.triggerMap = trig; have.push('triggers'); }
                if (on.houseRooms && prof?.houseRooms) { out.houseRooms = prof.houseRooms; have.push('houseRooms'); }
                if (on.achievements && prof?.achievements) { out.achievements = prof.achievements; have.push('achievements'); }
                // Guild buffs: the teammate's own levels, when their profile was opened (a profile cached before 0.7.0 has none).
                if (on.guildBuffs && prof?.guildBuffLevelMap) { out.guildCombatBuffLevels = profileGuildLevels(prof.guildBuffLevelMap, client); have.push('guildBuffs'); guild = 'profile'; }
                if (r.name || prof?.name) out.name = r.name || prof.name;
                const mode = r.unit?.gameMode || prof?.gameMode; // the battle start names it, and so does the profile
                if (mode) out.gameMode = mode;
                if (prof && Number.isFinite(prof.t)) {
                    seen = prof.t;
                    out.profileSeen = new Date(seen).toISOString();
                    if (Number.isFinite(fightStart) && seen < fightStart) old.push('beforeFight');
                }
                if (prof && Array.isArray(prof.abilities) && r.unit && abilityKey(prof.abilities) !== abilityKey(r.unit.abilities)) old.push('abilities');
            }
            if (!have.length) return;
            const wanted = SLOT_KINDS.filter((k) => (k === 'triggers' ? (on.equippedAbilities || on.consumables) : on[k]));
            group[String(slot)] = out;
            slots.push({ slot, name: out.name || '', self: isSelf, have, missing: wanted.filter((k) => !have.includes(k)), ...(guild ? { guild } : {}), ...(seen != null ? { seen } : {}), ...(old.length ? { old } : {}) });
        };
        if (!roster.length && co && selfId != null) roster.push({ id: selfId, name: co.character?.name || '', unit: null });
        roster.forEach((r, i) => add(i + 1, r));
        if (co && selfId != null && !roster.some((r) => r.id === selfId)) {
            for (let s = 1; s <= 5; s++) if (!group[String(s)] && !roster[s - 1]) { add(s, { id: selfId, name: co.character?.name || '', unit: null }); break; }
        }
        return slots.length ? { group, slots } : null;
    }

    // The game tab leaves the latest group export in the script's storage; the simulator page reads it (cross-tab link).
    const SNAP_MAX_AGE_MS = 30 * 60000;
    function checkGroupSnapshot(raw, now) {
        let s = null;
        try { s = JSON.parse(raw); } catch { s = null; }
        if (!s || !s.group || !Object.keys(s.group).length) return { ok: false, message: 'MWI Combat Tracker: no party data from the game yet. Open the game in another tab with the exporter on, start a battle, then try again.' };
        const ageMin = Math.max(0, Math.round((now - (s.t || 0)) / 60000));
        if (now - (s.t || 0) > SNAP_MAX_AGE_MS) return { ok: false, message: 'MWI Combat Tracker: the party data from the game is ' + ageMin + ' min old (limit ' + SNAP_MAX_AGE_MS / 60000 + '). Open or refresh the game tab, then try again.' };
        // `selected` and `fight` are optional (a snapshot written before 0.8.0 has neither); a malformed one is dropped, never an error.
        const selected = Array.isArray(s.selected) ? s.selected.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 5) : null;
        const fight = s.fight && typeof s.fight === 'object' && !Array.isArray(s.fight) ? s.fight : null;
        return { ok: true, group: s.group, slots: s.slots || [], ageMin, ...(selected ? { selected } : {}), ...(fight ? { fight } : {}) };
    }

    // One snapshot per character: its own key (SNAP_CHAR_PREFIX + the character id, the same text as the single snapshot) and an index of
    // [{ id, name, t }], newest first, at most SNAP_KEEP characters. The single snapshot key keeps the latest save of any character.
    const SNAP_KEEP = 10;
    function mergeSnapIndex(stored, entry, keep) {
        const m = new Map();
        for (const e of Array.isArray(stored) ? stored : []) if (e && typeof e === 'object' && e.id != null) m.set(String(e.id), { id: e.id, name: String(e.name || ''), t: Number(e.t) || 0 });
        const cur = m.get(String(entry.id));
        if (!cur || entry.t >= cur.t) m.set(String(entry.id), { id: entry.id, name: String(entry.name || ''), t: entry.t });
        const all = [...m.values()].sort((a, b) => b.t - a.t);
        return { index: all.slice(0, keep), dropped: all.slice(keep).map((e) => e.id) };
    }
    // The picker's label: the name, then the time of the last save as the viewer's clock shows it (fmt(t) -> text).
    const snapLabel = (e, fmt) => (e.name || 'Character ' + e.id) + ', saved ' + fmt(e.t);

    // ---- The fight the group is in (zone, tier) and who to tick; read-only from the game's own messages ----
    // actions: the game's characterActions list (the current action is the first). applyActionsUpdate mirrors how the game's client
    // keeps it for actions_updated.endCharacterActions: a finished action leaves, a known id is replaced, a new one is added;
    // party actions sort first, then by ordinal.
    function applyActionsUpdate(actions, updates) {
        let list = Array.isArray(actions) ? actions.slice() : [];
        let resort = false;
        for (const u of Array.isArray(updates) ? updates : []) {
            if (!u) continue;
            if (u.isDone) { list = list.filter((a) => a.id !== u.id); continue; }
            const i = list.findIndex((a) => a.id === u.id);
            if (i >= 0) { if (list[i].ordinal !== u.ordinal) resort = true; list[i] = u; } else { list.push(u); resort = true; }
        }
        if (resort) list.sort((a, b) => (a.partyID !== 0 && b.partyID === 0 ? -1 : a.partyID === 0 && b.partyID !== 0 ? 1 : a.ordinal - b.ordinal));
        return list;
    }
    // The action under way: a battling party names it (source 'party'), otherwise the character's current action does ('action'); hrid null when there
    // is none. ctx: { actions (characterActions), partyInfo }. The one place that decides it, for currentFight and for the recorder's zone.
    function currentAction(ctx) {
        const party = ctx.partyInfo && ctx.partyInfo.party || null;
        const status = party && typeof party.status === 'string' ? party.status : null;
        const first = Array.isArray(ctx.actions) && ctx.actions.length ? ctx.actions[0] : null;
        if (party && status === 'battling' && party.actionHrid) return { hrid: party.actionHrid, tier: party.difficultyTier, status, source: 'party' };
        if (first && first.actionHrid) return { hrid: first.actionHrid, tier: first.difficultyTier, status, source: 'action' };
        return { hrid: null, tier: null, status, source: party ? 'party' : 'action' };
    }
    // ctx: { actions, partyInfo (currentAction's), clientObj, now }. Returns { zone, tier, kind, status, source, t }, or null when nothing is known.
    // Idle (no action) is kind 'idle'; the Labyrinth has no zone or tier. A dungeon is told by the client data's category.
    function currentFight(ctx) {
        const { hrid, tier, status, source } = currentAction(ctx);
        if (!hrid) return Array.isArray(ctx.actions) || (ctx.partyInfo && ctx.partyInfo.party) ? { zone: null, tier: null, kind: 'idle', status, source, t: ctx.now } : null;
        const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
        if (String(hrid).startsWith('/actions/labyrinth')) return { zone: null, tier: null, kind: 'labyrinth', status, source, t: ctx.now };
        if (!String(hrid).startsWith('/actions/combat/')) return { zone: null, tier: null, kind: 'idle', status, source, t: ctx.now };
        return { zone: hrid, tier: num(tier), kind: isDungeon(hrid, ctx.clientObj) ? 'dungeon' : 'combat', status, source, t: ctx.now };
    }
    function isDungeon(hrid, clientObj) { return clientObj?.actionDetailMap?.[hrid]?.category === '/action_categories/combat/dungeons'; }
    // A place (placeText) where another combatStartTime does not say that combat was stopped: every room of the Labyrinth has its own, and whether a new run
    // of a dungeon has is not known (if it has, each run would end the damage panel's session).
    function manyStarts(place, clientObj) { return place === 'labyrinth' || isDungeon(String(place).split(' T')[0], clientObj); }

    // The group as the simulator's paste box takes it: the slots, plus `selected` and `fight` as top-level keys beside them (never inside a
    // slot). Without a fight the key is left out; without slots there is nothing to copy.
    function groupWithSelection(r, fight) {
        if (!r || !r.group) return null;
        return { ...r.group, selected: r.slots.map((x) => x.slot), ...(fight ? { fight } : {}) };
    }

    // Applies a snapshot's selection to the simulator page (the older page has no paste support for it). `doc` is the page's document.
    // Order: the dungeon toggle (its change handler ticks all and limits the tiers), the player ticks, the zone, the tier.
    // A zone or tier the page does not offer is left as it is; it is listed in `skipped`, never an error.
    function applySelectionDom(doc, snap) {
        const out = { ticked: null, dungeon: null, zone: null, tier: null, skipped: [] };
        const selected = snap && snap.selected, fight = snap && snap.fight;
        if (!selected && !fight) return out;
        const get = (id) => doc.getElementById(id);
        const offers = (sel, v) => !!sel && Array.from(sel.options || []).some((o) => o.value === v && !o.disabled);
        const toggle = get('simDungeonToggle'), zoneSel = get('selectZone'), dungeonSel = get('selectDungeon'), tierSel = get('selectDifficulty');
        const zone = fight && typeof fight.zone === 'string' && fight.zone ? fight.zone : null;
        const tier = fight && fight.tier !== null && fight.tier !== undefined && fight.tier !== '' && Number.isInteger(Number(fight.tier)) ? String(Number(fight.tier)) : null;
        const kind = fight && (fight.kind === 'dungeon' || fight.kind === 'combat') ? fight.kind : (zone && offers(dungeonSel, zone) ? 'dungeon' : (zone && offers(zoneSel, zone) ? 'combat' : null));
        if (toggle && kind && toggle.checked !== (kind === 'dungeon')) { toggle.checked = kind === 'dungeon'; const E = (doc.defaultView && doc.defaultView.Event) || (typeof Event === 'function' ? Event : null); toggle.dispatchEvent(E ? new E('change') : { type: 'change' }); }
        if (toggle) out.dungeon = !!toggle.checked;
        if (selected) {
            out.ticked = [];
            for (let n = 1; n <= 5; n++) { const box = get('player' + n); if (!box) continue; box.checked = selected.includes(n); if (box.checked) out.ticked.push(n); }
        }
        if (zone) {
            const target = toggle && toggle.checked ? dungeonSel : zoneSel;
            if (offers(target, zone)) { target.value = zone; out.zone = zone; } else out.skipped.push('zone ' + zone);
        }
        if (tier !== null) {
            if (offers(tierSel, tier)) { tierSel.value = tier; out.tier = Number(tier); } else out.skipped.push('tier ' + tier);
        }
        return out;
    }

    // ================= Bonus attribution (pure; no DOM, no game access) =================
    // attributeBonuses(formula, names, opts): formula(on) takes an array of booleans (one per name, true = that bonus applies) and returns the
    // final damage with exactly those bonuses on. Two answers per bonus, both computed from the formula's output only:
    //  - leaveOneOut[i] = f(all on) - f(all on except i): "what did my bonus add".
    //  - shapley[i] = the even split: the average marginal of i over every order of adding the bonuses ("share of the total"). An interaction
    //    term is split evenly among the bonuses in it; base + the sum of shapley equals f(all on) exactly (up to float rounding).
    // base = f(none on), the part no bonus claims. Exact up to ATTR.EXACT_MAX bonuses (2^n evaluations, each subset evaluated once);
    // above that, ATTR.SAMPLES random orders are averaged and the standard error of each share is reported.
    const ATTR = { EXACT_MAX: 20, SAMPLES: 2000 };
    function attributeBonuses(formula, names, opts) {
        opts = opts || {};
        const n = names.length, rand = opts.rand || Math.random;
        const exactMax = opts.exactMax != null ? opts.exactMax : ATTR.EXACT_MAX;
        const on = new Array(n).fill(false);
        const full = formula(on.map(() => true));
        const loo = new Array(n), sh = new Array(n).fill(0);
        let method = 'exact', samples = 0, stderr = null, evals = 0;
        if (n === 0) return { names, full, base: full, leaveOneOut: [], shapley: [], method, samples, stderr, evals: 1 };
        if (n <= exactMax) {
            const size = 1 << n, val = new Float64Array(size);
            const cur = new Array(n);
            for (let m = 0; m < size; m++) { for (let i = 0; i < n; i++) cur[i] = (m >> i & 1) === 1; val[m] = formula(cur); }
            evals = size;
            const w = new Float64Array(n); w[0] = 1 / n;
            for (let k = 1; k < n; k++) w[k] = w[k - 1] * k / (n - k);
            const pop = new Uint8Array(size);
            for (let m = 1; m < size; m++) pop[m] = pop[m >> 1] + (m & 1);
            const all = size - 1;
            for (let i = 0; i < n; i++) {
                const bit = 1 << i;
                loo[i] = val[all] - val[all ^ bit];
                let s = 0;
                for (let m = 0; m < size; m++) if (!(m & bit)) s += w[pop[m]] * (val[m | bit] - val[m]);
                sh[i] = s;
            }
            return { names, full: val[all], base: val[0], leaveOneOut: loo, shapley: sh, method, samples, stderr, evals };
        }
        const K = opts.samples || ATTR.SAMPLES;
        for (let i = 0; i < n; i++) { const o = on.map(() => true); o[i] = false; loo[i] = full - formula(o); }
        const split = createOrderSplit((got) => [formula(got.map((v) => v > 0))], n, { rand });
        while (split.next() < K);
        evals = 2 + n + K * n; samples = K; method = 'sampled';
        stderr = split.sums.map(([[v]], i) => { const mean = v / K; return Math.sqrt(Math.max(0, split.squares[i][0][0] / K - mean * mean) / K); });
        return { names, full, base: split.none[0], leaveOneOut: loo, shapley: split.sums.map(([[v]]) => v / K), method, samples, stderr, evals };
    }
    // The even split from sampled orders: every order is an exact efficient split, so the shares still sum to f(all) - f(none). One evaluation of the formula
    // at a time (next), so that a page can do it in its idle time. formula(on) returns a list of numbers, each split by itself. on[i] = how many of part
    // i's steps are on: a part can have more than one (steps[i]: an item, then its enhancement), which always come right after each other.
    // even: the orders are not drawn by chance but spread out: each part's place comes from its own evenly spaced sequence (steps of the square root of a prime,
    // begun at random), and every second order is the one before it backwards. On a made-up full loadout that had a quarter of the error of random orders.
    // next() returns the number of whole orders so far; sums[part][step][number] / orders is the share, none the formula with nothing on.
    function createOrderSplit(formula, n, { rand = Math.random, steps = null, even = false } = {}) {
        const on = new Array(n).fill(0), perm = on.map((_, i) => i), from = on.map(() => (even ? rand() : 0)), primes = [], stride = [], top = (i) => (steps ? steps[i] : 1);
        const none = formula(on), zeros = () => perm.map((_, i) => Array.from({ length: top(i) }, () => new Array(none.length).fill(0))), sums = zeros(), squares = zeros();
        let orders = 0, at = 0, prev = none;
        for (let k = 2; even && stride.length < n; k++) if (!stride.some((_, i) => k % primes[i] === 0)) { primes.push(k); stride.push(Math.sqrt(k)); }
        function next() {
            if (at === 0 && prev === none) {
                if (!even) for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
                else if (orders % 2) perm.reverse();
                else { const key = from.map((x, i) => (x + orders / 2 * stride[i]) % 1); perm.sort((a, b) => key[a] - key[b]); }
                on.fill(0);
            }
            const i = perm[at], sum = sums[i][on[i]], square = squares[i][on[i]];
            on[i]++;
            const v = formula(on);
            v.forEach((x, k) => { const d = x - prev[k]; sum[k] += d; square[k] += d * d; });
            prev = v;
            if (on[i] === top(i)) at++;
            if (at === n) { at = 0; prev = none; orders++; }
            return orders;
        }
        return { next, none, sums, squares };
    }

    // ================= Per-hit log (pure) =================
    // One packed list per encounter of the damage events the recorder attributes (dealt side). Each event is delta-coded: milliseconds since the
    // previous event (the first from the encounter start), dealer slot, source index (into the encounter's source table), target monster index,
    // the amount (the HP drop), all as unsigned varints (7 bits per byte), then one flags byte (1 = hit, 2 = crit; a crit on a miss is 2, a plain
    // miss is 0). The byte stream is stored as base64 in one string: { src: [ability, ...], n, data, dropped? }. unpackHits decodes it.
    const HIT_FLAG = { HIT: 1, CRIT: 2 };
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    function bytesToB64(a) {
        let o = '';
        for (let i = 0; i < a.length; i += 3) {
            const n = (a[i] << 16) | ((a[i + 1] || 0) << 8) | (a[i + 2] || 0);
            o += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < a.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < a.length ? B64[n & 63] : '=');
        }
        return o;
    }
    function b64ToBytes(s) {
        const out = [];
        for (let i = 0; i < s.length; i += 4) {
            const c = [0, 1, 2, 3].map((k) => (s[i + k] === '=' || s[i + k] === undefined ? -1 : B64.indexOf(s[i + k])));
            const n = (c[0] << 18) | (c[1] << 12) | ((c[2] < 0 ? 0 : c[2]) << 6) | (c[3] < 0 ? 0 : c[3]);
            out.push((n >> 16) & 255);
            if (c[2] >= 0) out.push((n >> 8) & 255);
            if (c[3] >= 0) out.push(n & 255);
        }
        return out;
    }
    function pushVar(a, v) {
        v = v > 0 ? Math.floor(v) : 0;
        while (v >= 128) { a.push((v % 128) | 128); v = Math.floor(v / 128); }
        a.push(v);
    }
    // t0: the time the deltas start from (the encounter start). Beyond REC.MAX_HITS events nothing more is added and `dropped` counts them.
    function createHitLog(t0) {
        const L = { src: [], idx: new Map(), bytes: [], n: 0, last: t0, dropped: 0 };
        L.add = (t, slot, source, mon, amount, hit, crit) => {
            if (L.n >= REC.MAX_HITS) { L.dropped++; return; }
            let s = L.idx.get(source);
            if (s === undefined) { s = L.src.length; L.src.push(source); L.idx.set(source, s); }
            pushVar(L.bytes, t - L.last); L.last = t > L.last ? t : L.last;
            pushVar(L.bytes, slot); pushVar(L.bytes, s); pushVar(L.bytes, mon); pushVar(L.bytes, amount);
            L.bytes.push((hit ? HIT_FLAG.HIT : 0) | (crit ? HIT_FLAG.CRIT : 0));
            L.n++;
        };
        L.finish = () => { const h = { src: L.src.slice(), n: L.n, data: bytesToB64(L.bytes) }; if (L.dropped) h.dropped = L.dropped; return h; };
        return L;
    }
    function unpackHits(h, t0) {
        const b = b64ToBytes(h.data || ''), out = [];
        let p = 0, t = t0 || 0;
        const rd = () => { let v = 0, m = 1, c; do { c = b[p++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
        for (let i = 0; i < h.n; i++) {
            t += rd();
            const slot = rd(), s = rd(), mon = rd(), amount = rd(), f = b[p++];
            out.push({ t, slot, source: h.src[s], monster: mon, amount, hit: (f & HIT_FLAG.HIT) !== 0, crit: (f & HIT_FLAG.CRIT) !== 0 });
        }
        return out;
    }
    // The same list cut to some dealer slots (the self-only export must not carry other players' hits).
    function filterHits(h, slots, t0) {
        const L = createHitLog(t0);
        for (const e of unpackHits(h, t0)) if (slots.includes(e.slot)) L.add(e.t, e.slot, e.source, e.monster, e.amount, e.hit, e.crit);
        L.dropped = h.dropped || 0;
        return L.finish();
    }

    // ================= The game's time of a message (pure; no DOM) =================
    // The game's messages carry no time of their own, and a page that stood still (a computer at full load) reads minutes of them in seconds. This gives each
    // fight message the time it happened, on the PC's clock; a message read on time keeps the time it was read.
    // - How long an act takes is known (createBuffCredit's actMs), and a player begins the next one when one ends. So the acts seen say how much time has
    //   passed at least; a message read more than LATE_MS after that was read late. An act after a stun or a death counts from there.
    // - A cast that puts up a buff gets its exact time at the next battle start: the game writes when the buff began, on its own clock. The usual offset
    //   between the two clocks is the median of the last fights read on time, so a PC clock that is wrong by minutes makes no fight late.
    // - While late, the time follows the acts, and each battle start corrects it by the last such cast. A lag that stays the same over STEADY battle
    //   starts is no lag but the PC's clock, set forward: it is kept as it is (steady), and the times go on without a jump. Set back: the time goes on too.
    // - What it cannot know: how long a silence was in which nobody acted, and how late the page was before its first fight.
    const CLOCK = { LATE_MS: 3000, NEAR_MS: 250, JITTER_MS: 1000, BREAK_MS: 3000, USUAL: 20, STEADY: 3 };
    function createGameClock(abilities) {
        // raw: the last time read; back: what the PC's clock was set back by; at: the last time given; chain: the time by the acts alone; ends: when each player's last act ended;
        // able: the length of acts can be worked out at all (without it nothing is late); timed: that of an act of the fight under way was known.
        let pace = null, raw = null, back = 0, turned = false, at = null, chain = 0, lag = 0, steady = 0, late = false, able = false, timed = false, session = null, battle = null, lags = [];
        const usual = [], ends = new Map(), casts = new Map(), written = new Map();
        const tick = (t) => { if (raw !== null && t < raw) { back += raw - t; turned = true; } raw = t; return t + back; };
        // Late: the time g, never before the last one nor after the reading r; not late any more once the reading has caught up.
        function settle(g, r, near) {
            g = Math.min(r, Math.max(at, g)); lag = r - g; steady = Math.min(steady, lag);
            if (lag > steady + near) return g;
            late = false; lag = steady;
            return Math.max(at, r - lag);
        }
        // A battle start. over: the enemies of the fight before it are all dead, so this one began BREAK_MS after the last of them fell.
        function start(msg, t, over) {
            const r = tick(t), first = at === null, again = msg.combatStartTime === session && msg.battleId === battle, follows = !first && !again && msg.combatStartTime === session, off = usual.length ? usual.slice().sort((a, b) => a - b)[usual.length >> 1] : null;
            if (!pace) { const map = abilities(); if (map) pace = createBuffCredit(map); }
            able = !!pace && (msg.players || []).some((p) => p.combatDetails && p.combatDetails.attackInterval > 0);
            let g = r - lag, pair = null, from = -Infinity, to = Infinity;
            (msg.players || []).forEach((p, slot) => {
                for (const [k, b] of Object.entries(p.combatBuffMap || {})) {
                    const began = isoMs(b.startTime), def = pace && pace.buff(b.uniqueHrid || k), key = slot + k;
                    if (began === null || !(began > 0)) continue;
                    from = Math.max(from, began); if (b.duration > 0) to = Math.min(to, began + b.duration / 1e6);
                    const cast = able && def && written.get(key) !== began ? casts.get(def.ability + (def.aura ? '' : slot)) : undefined;
                    written.set(key, began);
                    if (cast !== undefined && (!pair || began > pair.began)) pair = { began, cast };
                }
            });
            if (first) at = g;
            else if (follows && late) g = settle(chain + CLOCK.BREAK_MS + (pair && off !== null ? pair.began + off - pair.cast : 0), r, CLOCK.JITTER_MS);
            else if (follows) {
                const by = pair && off !== null ? pair.cast - pair.began - off : over && timed && !pair ? g - chain - CLOCK.BREAK_MS : 0;
                if (by > CLOCK.LATE_MS) { late = true; g = settle(g - by, r, CLOCK.JITTER_MS); } else if (by < -CLOCK.JITTER_MS && steady > 0) { lag = steady = Math.max(0, steady + by); g = r - lag; } else if (pair) { usual.push(pair.cast - pair.began); if (usual.length > CLOCK.USUAL) usual.shift(); }
            } else { late = false; lag = steady; g = Math.max(at, r - lag); lags = []; } // sent again, or combat begun anew: a fresh start
            // Every buff sent is on: none began after this moment, none was over long before it.
            if (able && off !== null && !first && (g > to + off + CLOCK.LATE_MS || (late && g < from + off))) { late = true; g = settle(Math.max(from + off, Math.min(g, to + off)), r, CLOCK.JITTER_MS); }
            lags.push(lag); if (lags.length > CLOCK.STEADY) lags.shift();
            const same = late && lags.length === CLOCK.STEADY && Math.max(...lags) - Math.min(...lags) < CLOCK.JITTER_MS, by = late ? lag - steady : 0;
            if (same) { steady = lag; late = false; }
            if (!first && g <= at) { g = at + 1; }
            at = chain = g; session = msg.combatStartTime; battle = msg.battleId; timed = false;
            casts.clear(); ends.clear();
            // In a fight met half-way (the page's first one, or one sent again) the acts under way began before: each player counts from their next one.
            if (!first && !again) (msg.players || []).forEach((p, slot) => { if (p.currentHitpoints !== 0) ends.set(slot, g); });
            if (pace) pace.start({ players: msg.players }, g);
            return { t: g, late: by };
        }
        // A battle_updated. acts: { slot, ability, n } of each player who acted in it; freed: the players whose stun ended or who came back; down: who died.
        function update(t, acts, freed, down) {
            let r = tick(t), est = chain, short = 0;
            let known = false; // the length of an act in it is known
            for (const a of acts) {
                const ms = able && ends.has(a.slot) ? pace.actMs(a.slot, a.ability, ends.get(a.slot)) : 0;
                if (ms > 0) { known = timed = true; est = Math.max(est, ends.get(a.slot) + a.n * ms); }
            }
            if (turned && known) { const d = Math.max(0, est - (r - lag)); back += d; r += d; turned = false; }
            let g = Math.max(at, r - lag);
            if (!late && known) {
                if (g - est > CLOCK.LATE_MS) late = true;
                else if (est - g > CLOCK.JITTER_MS) { if (steady > 0) late = true; else if (est - g > CLOCK.LATE_MS) short = est - g; } // faster than it can have happened: the fight before it was read late
            }
            if (late) g = settle(est, r, CLOCK.NEAR_MS);
            at = g; chain = late || (acts.length && !known) ? g : est;
            for (const a of acts) { ends.set(a.slot, chain); casts.set(a.ability + a.slot, g); casts.set(a.ability, g); if (pace) pace.cast({ t: g, side: 'p', slot: a.slot, ability: a.ability }); }
            for (const slot of freed) { chain = Math.max(chain, Math.min(g, chain + CLOCK.LATE_MS)); ends.set(slot, late ? chain : g); }
            for (const slot of down) ends.delete(slot);
            return { t: g, late: late ? lag - steady : short };
        }
        // The game's time of a moment between two messages, or of a message with no fight in it.
        const now = (t) => (at === null ? t : Math.max(at, t + back - lag));
        return { start, update, now, late: () => late };
    }

    // ================= Combat recorder (read-only) =================
    // Spec: docs/codebase/toolasha-loot-tracker.md ("Recorder spec"). Pure state machine: handle(message, nowMs) per game message,
    // exportData(selfOnly) for the file, no DOM and no network. The likelihood split, shares and closed-form checks are NOT here.
    const REC = { MAX_ENCOUNTERS: 800, MAX_WINDOWS: 200, GAP_MS: 60000, DOT_TICK_MS: 3000, HOT_TICK_MS: 5000, MAX_AMBIGUOUS: 100, MAX_CASTS: 200, MAX_QUESTLOG: 300, MAX_PENDING_AGE: 2, MAX_HITS: 20000, MAX_TRACE: 1500, MAX_GROUPS: 8, RIPPLE_MP: 10, MAX_BYTES: 8 * 1048576 };
    // MAX_BYTES: the most the recording of one game server may take in script storage (its encounters and windows keys together, as stored text).
    // The userscript manager hands a script all of its storage in one browser message at start, and Chrome refuses one past 64 MiB: the script then
    // cannot start at all, and neither can the other scripts of that manager. Live plus test is 16 MiB, the other keys are capped by count well under
    // 1 MiB, so even with the message's own escaping (each quote of the stored JSON text is escaped again) it stays far under the limit. capRecorded.
    const REC_TYPES = ['new_battle', 'battle_updated', 'action_completed', 'quests_updated', 'init_character_data', 'talismans_updated', 'character_stats_updated', 'items_updated'];
    // Which game server a tab is on: the test server (test.milkywayidle.com) is told from the live one by host name. Everything the tab records,
    // stores or sends is tagged with it (a record carries `server`), and the test server's storage keys and sink keys carry a suffix or prefix.
    const serverOf = (host) => (/^test\./i.test(String(host || '')) ? 'test' : 'live');
    const serverKey = (key, server) => (server && server !== 'live' ? key + '.' + server : key);
    const talismanSlotted = (t) => t && Number(t.slotIndex) > 0;
    // The equipped talismans as the encounter records them: the game's own lines (modifier, grade), the line the talisman has locked, and from the
    // game's client data (talismanModifierDetailMap) the value at that grade and whether it is a unique line (group /special). pendingModifiers
    // (a roll not accepted yet) are not part of the talisman and are left out. A value the client data does not give is null, never guessed.
    function talismanLines(list, clientObj) {
        const detail = (clientObj && clientObj.talismanModifierDetailMap) || {};
        return (list || []).filter(talismanSlotted).sort((a, b) => a.slotIndex - b.slotIndex).map((t) => talismanRead(t, detail));
    }
    // One talisman of the game's list read into { id, type, slotIndex, locked, lines } (talismanLines' record), the one reader of a talisman's lines.
    // withPending: also pending, the roll waiting to be accepted, read line by line the same way, when the game holds one (absent otherwise).
    function talismanRead(t, detail, withPending) {
        const line = (m) => {
            const d = detail[m.hrid], gv = d && Array.isArray(d.gradeValues) ? d.gradeValues[m.grade - 1] : undefined;
            return { hrid: m.hrid, grade: m.grade, value: typeof gv === 'number' ? gv : null, locked: !!t.lockedModifierHrid && t.lockedModifierHrid === m.hrid, unique: d && d.groupHrid ? String(d.groupHrid).endsWith('/special') : null };
        };
        const r = { id: t.id, type: t.talismanTypeHrid || null, slotIndex: t.slotIndex, locked: t.lockedModifierHrid || '', lines: (t.modifiers || []).map(line) };
        if (withPending && Array.isArray(t.pendingModifiers) && t.pendingModifiers.length) r.pending = t.pendingModifiers.map(line);
        return r;
    }
    // The character export's talismanInventory: every talisman the character owns, equipped or not, the equipped ones first in slot order, then the
    // others in the game's order. Each is talismanRead's record with equipped (slotIndex above 0) and slotIndex 0 when it is not equipped, and pending
    // (a roll waiting to be accepted, never among lines) when the game holds one. null when there is no list or it is empty. tal: as buildExport's.
    function talismanInventory(characterObj, clientObj, tal) {
        const list = tal && tal.seen ? tal.list : characterObj && characterObj.characterTalismans;
        if (!Array.isArray(list)) return null;
        const detail = (clientObj && clientObj.talismanModifierDetailMap) || {};
        const all = list.filter((t) => t && typeof t === 'object');
        const on = all.filter(talismanSlotted).sort((a, b) => a.slotIndex - b.slotIndex), off = all.filter((t) => !talismanSlotted(t));
        const out = [...on, ...off].map((t) => { const equipped = talismanSlotted(t); return { ...talismanRead(t, detail, true), slotIndex: equipped ? Number(t.slotIndex) : 0, equipped }; });
        return out.length ? out : null;
    }
    // The simulator's talisman field from the game's talisman list: every line of every slotted talisman, in slot order, as { modifier: the
    // modifier id (the hrid's last part), grade }, and the talisman power (a fraction, 0.2 = +20 %) when the game gave one. null when there is
    // no list or no line. tal: as buildExport's.
    function talismansForSim(characterObj, clientObj, tal) {
        const live = tal && tal.seen;
        const list = live ? tal.list : characterObj && characterObj.characterTalismans;
        if (!Array.isArray(list)) return null;
        const lines = [];
        for (const t of talismanLines(list, clientObj)) for (const l of t.lines) if (l.hrid && Number.isInteger(l.grade)) lines.push({ modifier: String(l.hrid).split('/').pop(), grade: l.grade });
        if (!lines.length) return null;
        const cs = characterObj && characterObj.combatUnit && characterObj.combatUnit.combatDetails && characterObj.combatUnit.combatDetails.combatStats;
        const power = live && typeof tal.power === 'number' ? tal.power : cs && typeof cs.talismanPower === 'number' ? cs.talismanPower : null;
        return power === null ? { lines } : { power, lines };
    }
    const DOT_FALLBACK = { '/abilities/firestorm': { ratio: 1, ms: 6000 }, '/abilities/maim': { ratio: 1, ms: 9000 } };
    const HEAL_FALLBACK = ['/abilities/quick_aid'];
    // Abilities that heal their own caster by draining the target (an effect with hpDrainRatio > 0), used when the game's data cannot be read.
    const DRAIN_FALLBACK = ['/abilities/life_drain'];
    // The columns of a trace row: update number within the encounter, ms since the encounter start, side (0 player, 1 monster), unit index, the
    // unit's attack-attempt, damage-splat and HP-drop/rise changes in that update, crit-splat changed (0/1), index into the trace's `src` (the ability
    // or 'auto' being executed before the update), then the unit's attack, damage-splat and crit-splat counters after the update.
    const TRACE_FIELDS = ['msg', 'ms', 'side', 'idx', 'dAtk', 'dDmg', 'drop', 'rise', 'crit', 'src', 'atk', 'dmg', 'critN'];
    const LEVEL_KEYS = ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'].map((s) => s + 'Level');
    const bump = (o, k, v) => { o[k] = (o[k] || 0) + v; };
    const nz = (x, d) => (typeof x === 'number' && isFinite(x) ? x : d);
    const isoMs = (s) => { const v = Date.parse(s); return isFinite(v) ? v : null; };

    function addInto(t, s) {
        for (const [k, v] of Object.entries(s || {})) {
            if (typeof v === 'number') t[k] = (t[k] || 0) + v;
            else if (v && typeof v === 'object' && !Array.isArray(v)) addInto(t[k] || (t[k] = {}), v);
        }
    }

    // What the game's own data says about abilities (damage over time, heals, buffs) and items (food restore).
    function gameData(c) {
        const dot = { ...DOT_FALLBACK };
        const heal = new Set(HEAL_FALLBACK);
        const drain = new Set(DRAIN_FALLBACK);
        const buffAb = new Set(), cost = {};
        for (const [h, a] of Object.entries((c && c.abilityDetailMap) || {})) {
            if (a.manaCost > 0) cost[h] = a.manaCost;
            for (const e of a.abilityEffects || []) {
                if (e.damageOverTimeRatio > 0) dot[h] = { ratio: e.damageOverTimeRatio, ms: e.damageOverTimeDuration / 1e6 };
                if (String(e.effectType || '').endsWith('/heal')) heal.add(h);
                if (e.hpDrainRatio > 0) drain.add(h);
                if (e.buffs && e.buffs.length) buffAb.add(h);
            }
            if (a.buffs && a.buffs.length) buffAb.add(h);
        }
        return { dot, heal, drain, buffAb, cost, items: (c && c.itemDetailMap) || {} };
    }

    function newPlayerRec(slot, self) {
        return {
            slot, self: !!self,
            dealt: { total: 0, bySource: {}, byMonster: {} },
            taken: { total: 0, bySource: {} },
            healed: { total: 0, regen: 0, bySource: {}, heuristic: 0, unresolved: 0 },
            mana: { spent: 0, regained: 0 },
            attempts: 0, casts: {},
            events: { dealt: { events: 0, hits: 0, misses: 0, crits: 0, critsOnMiss: 0 }, received: { events: 0, hits: 0, misses: 0, crits: 0, critsOnMiss: 0 } },
            status: { stunnedMs: 0, blindedMs: 0, silencedMs: 0 },
            loot: {}, xp: {}, abilityXp: {}, consumablesUsed: {}, trades: {}, deaths: 0,
        };
    }

    function unitFrom(e, gd) {
        const cs = (e.combatDetails && e.combatDetails.combatStats) || {};
        return {
            hp: nz(e.currentHitpoints, 0), maxHp: nz(e.maxHitpoints, 0), mp: nz(e.currentManapoints, 0), maxMp: nz(e.maxManapoints, 0),
            atk: nz(e.attackAttemptCounter, 0), dmg: nz(e.damageSplatCounter, 0), crit: nz(e.criticalDamageSplatCounter, 0),
            ab: e.preparingAbilityHrid || '', auto: !!e.isPreparingAutoAttack,
            stun: !!e.isStunned, blind: !!e.isBlinded, sil: !!e.isSilenced, since: {},
            regenRate: nz(cs.hpRegenPer10, 0), bloom: nz(cs.bloom, 0), mpRegenRate: nz(cs.mpRegenPer10, 0), lifeSteal: nz(cs.lifeSteal, 0), manaLeech: nz(cs.manaLeech, 0), ripple: nz(cs.ripple, 0),
            canHeal: (e.combatAbilities || []).some((a) => a && gd.heal.has(a.abilityHrid)), dead: false,
        };
    }

    function snapOf(players) {
        return players.map((p) => {
            const loot = {};
            for (const v of Object.values(p.totalLootMap || {})) if (v && v.itemHrid) bump(loot, v.itemHrid, nz(v.count, 0));
            const cons = {};
            for (const c of p.combatConsumables || []) if (c && c.itemHrid) cons[c.itemHrid] = { count: nz(c.count, 0), avail: c.availableTime || '' };
            const buffs = {};
            for (const [k, b] of Object.entries(p.combatBuffMap || {})) buffs[k] = { uniqueHrid: b.uniqueHrid || k, typeHrid: b.typeHrid, ratioBoost: b.ratioBoost, ratioBoostLevelBonus: b.ratioBoostLevelBonus, flatBoost: b.flatBoost, flatBoostLevelBonus: b.flatBoostLevelBonus, startTime: b.startTime, duration: b.duration };
            return { loot, xp: { ...(p.totalSkillExperienceMap || {}) }, abilityXp: { ...(p.totalAbilityExperienceMap || {}) }, deaths: nz(p.deathCount, 0), cons, buffs };
        });
    }

    // Views of a row for the file and for the helper: the window without its internal key, and the party cut to the self slot.
    // The group export a window record carries (recorder.setGroup): { t, export (the paste-box text as an object), slots (seen, old, missing) }.
    // Cut to the self slot when only the own rows go.
    function selfGroup(g) {
        const keep = (g.slots || []).filter((s) => s.self).map((s) => String(s.slot));
        const ex = {};
        for (const [k, v] of Object.entries(g.export || {})) if (keep.includes(k)) ex[k] = v; else if (k === 'fight') ex[k] = v;
        if (Array.isArray((g.export || {}).selected)) ex.selected = keep.map(Number);
        return { ...g, export: ex, slots: (g.slots || []).filter((s) => s.self) };
    }
    const plainWin = (w) => ({ ...w, key: undefined });
    // Only the own slot's: the players, buff changes, casts, hits, trace rows and the actors of an ambiguous event (an event on a monster by other players
    // alone goes whole). The enemies' part stays. Used for the file and, as a row goes out, for the helper.
    const ownSlots = (r) => r.players.filter((p) => p.self).map((p) => p.slot);
    function pickSelfWin(w) {
        const own = ownSlots(w);
        return { ...w, key: undefined, players: w.players.filter((p) => p.self), buffEvents: w.buffEvents.filter((b) => own.includes(b.slot)), ...(w.group ? { group: selfGroup(w.group) } : {}) };
    }
    function selfTrace(tr, own) {
        const at = TRACE_FIELDS.indexOf('src'), src = [], rows = tr.rows.filter((r) => r[2] === 1 || own.includes(r[3]));
        return { ...tr, rows: rows.map((r) => { const name = tr.src[r[at]]; if (!src.includes(name)) src.push(name); return r.map((v, i) => (i === at ? src.indexOf(name) : v)); }), src };
    }
    function pickSelfEnc(e) {
        const own = ownSlots(e), mine = (x) => x.side === 'm' || own.includes(x.idx);
        return {
            ...e, ...(e.trace ? { trace: selfTrace(e.trace, own) } : {}), ...(e.hits ? { hits: filterHits(e.hits, own, e.startedAt) } : {}), players: e.players.filter((p) => p.self), casts: (e.casts || []).filter(mine),
            ambiguous: e.ambiguous.filter((a) => mine(a.target) && (a.target.side === 'p' || !a.actors.length || a.actors.some(mine))).map((a) => ({ ...a, actors: a.actors.filter(mine) })),
        };
    }
    const hasSelf = (S) => S.windows.some((w) => w.players.some((p) => p.self)) || S.encounters.some((e) => e.players.some((p) => p.self));

    function createRecorder(opts) {
        opts = opts || {};
        const getClient = opts.clientData || (() => null);
        const server = opts.server === 'test' ? 'test' : 'live';
        const trace = opts.trace !== undefined ? !!opts.trace : server === 'test'; // the raw per-update rows: on for the test server only (they make the stored rows larger)
        // from: where the talisman list comes from: 'game' (init_character_data seen on this page), 'saved' (the list last seen for this character, kept by
        // opts.saveTalismans; savedAt says when), null (not known).
        const noTalismans = () => ({ list: [], power: null, slots: null, belt: null, from: null, savedAt: null });
        const S = {
            server, tal: noTalismans(), selfId: null, zone: null, cur: null, prev: null, win: null, windows: [], encounters: [], quests: [],
            dot: [], series: [], carry: [], manaFood: [], manaWait: [], idx: 0, stats: { skippedUpdates: 0, lateUpdates: 0, closed: 0, negativeDiffs: 0 },
            groups: new Map(), lastGroup: null, setup: null, winSetup: null,
        };
        // The group export of each recent window, by its start (in memory only, never in the saved record: it is about 64 KB a window).
        // setGroup(g) gives the current one; a new window takes the last one given, and the browser part gives it again after the battle start.
        function groupFor(startedAt, g) {
            if (!g) return;
            S.groups.delete(startedAt);
            S.groups.set(startedAt, g);
            while (S.groups.size > REC.MAX_GROUPS) S.groups.delete(S.groups.keys().next().value);
        }
        // An open window whose own setup is not the present one keeps the group it has: its fights are over, or were fought before the change.
        function setGroup(g) { S.lastGroup = g || null; if (S.win && S.win.open && S.winSetup === S.setup) groupFor(S.win.startedAt, S.lastGroup); }
        // The own setup as it is now (setupKey), told at each change and before each battle start: a window holds the fights of one own setup. during: a fight
        // is under way. The game's client does not say whether that fight goes on with the old one, so it is marked: mixed.
        function setSetup(key, during) {
            if (during && S.setup !== null && key !== S.setup && S.cur && Object.values(S.cur.mU).some((u) => u.hp > 0)) S.cur.mixed = true;
            S.setup = key;
        }
        let gd = gameData(getClient());

        // One watcher may listen: start(message, t, selfId) after a battle start, cast({ t, side, slot, ability }) for each act with an ability that
        // carries buffs (side 'p' or 'm', after the hits of the same message), hit({ t, slot, source, monster, amount, hit, crit, from }) for each
        // damage event on a monster (slot -1 when no player can be named; from: for a damage-over-time tick, when the hit that started it landed),
        // life({ t, slot, up, revived }) when a player's HP reaches 0 (up false) or comes back (revived: by a teammate's Revive in the same message),
        // gain({ slot, source, hp, mp }) for HP or MP a player gained (source: 'regen', 'food:' + item, an ability, 'bloom', 'lifeSteal', 'manaLeech', 'ripple',
        // '?' when not known; food is told once the next battle start says what was eaten), eat({ slot, item }) for each food or drink used, told then too, update(t) after a battle_updated. It only listens: whatever it throws is caught here, and it is dropped and told once (failed), so it can
        // never stop or change the recording.
        let watcher = null;
        const watch = (w) => { watcher = w || null; };
        function tell(what, a, b, c, d) {
            if (!watcher) return;
            try { watcher[what](a, b, c, d); } catch (err) { const w = watcher; watcher = null; try { w.failed(err); } catch { /* nothing more to tell */ } }
        }

        const gain = (slot, source, hp, mp) => { if (watcher && watcher.gain) tell('gain', { slot, source, hp, mp }); };
        const eat = (slot, item) => { if (watcher && watcher.eat) tell('eat', { slot, item }); };

        // ---- messages ----
        // t: when the message was read. Everything recorded and told to the watcher stands at the game's time instead (createGameClock), which is t while the page
        // reads on time. A fight read late has late: the most ms a message of it was late; its times are then worked out, not read.
        const clock = createGameClock(() => { const c = getClient(); return (c && c.abilityDetailMap) || null; });
        function handle(msg, t) {
            if (!msg || typeof msg !== 'object') return;
            if (msg.type !== 'new_battle' && msg.type !== 'battle_updated') t = clock.now(t);
            switch (msg.type) {
                case 'init_character_data': setSelf(msg.character && msg.character.id); setTalismans(msg, t); setQuests(msg.characterQuests, t); break;
                case 'talismans_updated': updateTalismans(msg, t); break;
                case 'character_stats_updated': setTalismanStats(msg.combatUnit && msg.combatUnit.combatDetails && msg.combatUnit.combatDetails.combatStats); break;
                case 'quests_updated': setQuests(msg.endCharacterQuests, t); break;
                case 'items_updated': updateBelt(msg, t); break;
                case 'action_completed': updateBelt(msg, t); onAction(msg.endCharacterAction); break;
                case 'new_battle': gd = gameData(getClient()); onNewBattle(msg, t); break;
                case 'battle_updated': onUpdate(msg, t); break;
            }
        }

        // ---- whose page this is ----
        // Told by init_character_data, and by the game's own socket address (the browser part gives it before each message): a page whose script started
        // late never sees init_character_data until the socket reconnects. The talismans last seen for the character then stand in for the game's list.
        function setSelf(id) {
            if (id == null || String(id) === String(S.selfId)) return;
            S.selfId = id;
            S.tal = noTalismans();
            const k = opts.loadTalismans ? opts.loadTalismans(id) : null;
            if (k && Array.isArray(k.list)) Object.assign(S.tal, { list: k.list.filter((x) => x && x.id != null), belt: k.belt || null, from: 'saved', savedAt: nz(k.t, null) });
        }
        const isSelf = (p) => S.selfId != null && !!p.character && p.character.id != null && String(p.character.id) === String(S.selfId);

        // ---- the self character's talismans, kept from init_character_data (characterTalismans), talismans_updated and character_stats_updated ----
        function setTalismanStats(cs) {
            if (!cs || typeof cs !== 'object') return;
            if (typeof cs.talismanPower === 'number') S.tal.power = cs.talismanPower;
            if (typeof cs.talismanSlots === 'number') S.tal.slots = cs.talismanSlots;
        }
        function setTalismans(msg, t) {
            if (S.tal.from === 'saved') S.tal.list = [];
            S.tal.from = 'game'; S.tal.savedAt = null;
            if (Array.isArray(msg.characterTalismans)) { S.tal.list = msg.characterTalismans.filter((x) => x && x.id != null); S.tal.seen = true; }
            setTalismanStats(msg.combatUnit && msg.combatUnit.combatDetails && msg.combatUnit.combatDetails.combatStats);
            const belt = (msg.characterItems || []).find((i) => i && /\/belt$/.test(String(i.itemLocationHrid || '')));
            S.tal.belt = belt ? belt.itemHrid || null : null;
            if (S.tal.seen) keepTalismans(t);
        }
        // The list is kept for a later page that misses init_character_data; a change laid over a saved list keeps that list's time.
        function keepTalismans(t) { if (opts.saveTalismans && S.selfId != null) opts.saveTalismans(S.selfId, { t: S.tal.from === 'saved' ? S.tal.savedAt : t, list: S.tal.list, belt: S.tal.belt }); }
        function updateTalismans(msg, t) {
            const m = new Map(S.tal.list.map((x) => [x.id, x]));
            for (const x of Array.isArray(msg.endCharacterTalismans) ? msg.endCharacterTalismans : []) if (x && x.id != null) m.set(x.id, x);
            for (const id of Array.isArray(msg.deletedTalismanIds) ? msg.deletedTalismanIds : []) m.delete(id);
            S.tal.list = [...m.values()];
            if (S.tal.seen || S.tal.from === 'saved') keepTalismans(t);
        }
        // The belt follows the game's own change list; a list with no belt in it changes nothing.
        function updateBelt(msg, t) {
            const list = (Array.isArray(msg.endCharacterItems) ? msg.endCharacterItems : []).filter((i) => i && /\/belt$/.test(String(i.itemLocationHrid || '')));
            if (!list.length) return;
            const on = list.find((i) => i.count !== 0), belt = on ? on.itemHrid || null : null;
            if (belt === S.tal.belt) return;
            S.tal.belt = belt;
            if (S.tal.seen || S.tal.from === 'saved') keepTalismans(t);
        }
        // What an encounter records per player: the talisman power and slot count the game shows in the unit's combat stats (null when it shows none),
        // and for the self player the equipped talismans' lines (null when the list is not known) and the belt, with savedAt when both are the saved ones.
        function talismanOf(p, own) {
            const cs = (p.combatDetails && p.combatDetails.combatStats) || {};
            const t = { power: nz(cs.talismanPower, own ? S.tal.power : null), slots: nz(cs.talismanSlots, own ? S.tal.slots : null) };
            if (own) { t.belt = S.tal.belt; t.talismans = S.tal.from ? talismanLines(S.tal.list, getClient()) : null; if (S.tal.from === 'saved') t.savedAt = S.tal.savedAt; }
            return t;
        }

        function setQuests(list, t) {
            if (!Array.isArray(list)) return;
            const tasks = list.filter((q) => q && q.status === '/quest_status/in_progress').map((q) => ({ category: q.category, monsterHrid: q.monsterHrid || null, actionHrid: q.actionHrid || null, goalCount: q.goalCount, currentCount: q.currentCount }));
            const last = S.quests[S.quests.length - 1];
            if (last && JSON.stringify(last.tasks) === JSON.stringify(tasks)) return;
            S.quests.push({ t, tasks, server });
            if (S.quests.length > REC.MAX_QUESTLOG) S.quests.shift();
        }

        // A combat zone or a labyrinth run is the zone of the fights that follow (the labyrinth has no /actions/combat/ action: without it its fights kept the previous combat zone).
        const isFightAction = (hrid) => /^\/actions\/(combat|labyrinth)\//.test(String(hrid));
        // action_completed names it only when a fight ends; at a battle start the browser part tells the action under way (setZone), or the first fight after
        // a change of zone would go under the zone before it.
        function setZone(hrid) { if (isFightAction(hrid)) S.zone = hrid; }
        function onAction(a) { if (!a || !isFightAction(a.actionHrid)) return; setZone(a.actionHrid); if (S.win && !S.win.zone) S.win.zone = S.zone; }

        // ---- encounter start: close the previous one, pick the window, take the baseline ----
        // S.cur is let go before anything here can throw, and the new fight opens also when the old one could not be closed: an error costs the fight
        // it happened in, never the ones after it. The error itself goes on to the caller.
        // gap: the last fight's last message (lastAt), when it is more than REC.GAP_MS ago: a break in the connection, else null. Only the fight's own
        // messages count: after a reconnect others come first (init_character_data).
        const noteLate = (enc, ms) => { if (ms > 0) enc.late = Math.max(enc.late || 0, Math.round(ms)); };
        function onNewBattle(msg, read) {
            const old = S.cur;
            let t = clock.now(read), late = 0, gap = null;
            S.cur = null;
            const snap = snapOf(msg.players || []);
            try {
                ({ t, late } = clock.start(msg, read, !!old && Object.values(old.mU).every((u) => !(u.hp > 0))));
                if (old) { noteLate(old, late); if (t - old.lastAt > REC.GAP_MS) gap = old.lastAt; closeEncounter(old, snap, msg, t); }
            } finally { openEncounter(msg, snap, t, gap, late); }
        }
        // Closes the fight under way at its last message, as a stop of combat does, so that a save right before a reload holds it.
        function stop() { const old = S.cur; S.cur = null; if (old) closeEncounter(old, [], {}, old.lastAt); }
        function openEncounter(msg, snap, t, gap, late) {
            const players = msg.players || [], monsters = msg.monsters || [];
            ensureWindow(msg, players, monsters, snap, t, gap);
            const enc = {
                server, index: ++S.idx, battleId: msg.battleId, combatStartTime: msg.combatStartTime, startedAt: t, endedAt: null,
                monsters: monsters.map((m) => ({ hrid: m.hrid, isBoss: !!m.isBoss, tier: m.difficultyTier, maxHP: nz(m.maxHitpoints, 0), killMs: null })),
                players: players.map((p, i) => { const self = isSelf(p); const pr = newPlayerRec(i, self); pr.talisman = talismanOf(p, self); return pr; }),
                lastAt: t, pU: {}, mU: {}, pending: [], ambiguous: [], casts: [], unattributed: { dealt: 0, taken: 0 }, hl: createHitLog(t), ...(trace ? { tr: { src: [], idx: new Map(), rows: [], dropped: 0, n: 0 } } : {}),
            };
            players.forEach((p, i) => { enc.pU[i] = unitFrom(p, gd); });
            monsters.forEach((m, i) => { enc.mU[i] = unitFrom(m, gd); });
            noteLate(enc, late);
            S.cur = enc;
            S.prev = snap;
            tell('start', msg, t, S.selfId, late);
        }

        function winKey(msg, players, monsters) {
            return JSON.stringify([msg.combatStartTime, players.length, (monsters[0] && monsters[0].difficultyTier) || 0, players.map((p) => {
                const d = p.combatDetails || {}, cs = d.combatStats || {};
                return [cs.combatDropRate, cs.combatDropQuantity, cs.combatRareFind, LEVEL_KEYS.map((k) => Math.round(nz(d[k], 0) * 1000) / 1000)];
            })]);
        }

        function ensureWindow(msg, players, monsters, snap, t, gap) {
            const key = winKey(msg, players, monsters);
            const w = S.win;
            const zoneChanged = w && w.zone && S.zone && w.zone !== S.zone;
            const setupChanged = S.winSetup !== null && S.setup !== S.winSetup;
            if (w && w.key === key && !zoneChanged && !setupChanged) {
                S.winSetup = S.setup;
                if (gap !== null) { w.fragments[w.fragments.length - 1].endedAt = gap; w.fragments.push({ startedAt: t, endedAt: t, encounters: 0 }); }
                monstersSeen(w, monsters);
                diffBuffs(w, snap, t, msg.battleId);
                return;
            }
            if (w) delete w.open; // its end is its last fight's (closeEncounter)
            const nw = {
                open: true, server, key, zone: S.zone, difficultyTier: (monsters[0] && monsters[0].difficultyTier) || 0, combatStartTime: msg.combatStartTime,
                numberOfPlayers: players.length, startedAt: t, endedAt: t, battles: 0, kills: {}, fragments: [{ startedAt: t, endedAt: t, encounters: 0 }],
                players: players.map((p, i) => ({ slot: i, self: isSelf(p), stats: { combatDetails: p.combatDetails || null, abilities: p.combatAbilities || [], buffs: snap[i].buffs }, totals: {} })),
                buffEvents: [], monsterStats: {}, tasksAtStart: S.quests.length ? S.quests[S.quests.length - 1].tasks : null,
            };
            monstersSeen(nw, monsters);
            groupFor(nw.startedAt, S.lastGroup);
            S.windows.push(nw);
            if (S.windows.length > REC.MAX_WINDOWS) S.windows.shift();
            S.win = nw;
            S.winSetup = S.setup;
        }

        function monstersSeen(w, monsters) {
            for (const m of monsters) if (m.hrid && !w.monsterStats[m.hrid]) w.monsterStats[m.hrid] = { isBoss: !!m.isBoss, combatDetails: m.combatDetails || null, abilities: m.combatAbilities || [], buffs: m.combatBuffMap || {} };
        }

        function diffBuffs(w, snap, t, battleId) {
            if (!S.prev || S.prev.length !== snap.length) return;
            snap.forEach((s, slot) => {
                const before = S.prev[slot].buffs;
                for (const [k, b] of Object.entries(s.buffs)) {
                    if (!before[k]) w.buffEvents.push({ t, battleId, slot, change: 'added', ...b });
                    else if (before[k].startTime !== b.startTime || before[k].ratioBoost !== b.ratioBoost || before[k].flatBoost !== b.flatBoost) w.buffEvents.push({ t, battleId, slot, change: 'refreshed', ...b });
                }
                for (const [k, b] of Object.entries(before)) if (!s.buffs[k]) w.buffEvents.push({ t, battleId, slot, change: 'removed', ...b });
            });
            if (w.buffEvents.length > 2000) w.buffEvents.splice(0, w.buffEvents.length - 2000);
        }

        // ---- encounter close: snapshot differences, food, window sums ----
        function foodSpec(item) {
            const d = gd.items[item] && gd.items[item].consumableDetail;
            if (!d) return null;
            const ms = nz(d.recoveryDuration, 0) / 1e6;
            return { hp: nz(d.hitpointRestore, 0), mp: nz(d.manapointRestore, 0), n: ms > 0 ? Math.max(1, Math.round(ms / REC.HOT_TICK_MS)) : 1, cdMs: nz(d.cooldownDuration, 0) / 1e6, drink: !!(d.buffs && d.buffs.length) };
        }
        // How often an item was used between two snapshots. availableTime moves with each use, so it tells that there was one; the count tells how many,
        // up to one per cooldown between the two times (a long fight holds several). The rest of a count change is a trade.
        function usesBetween(b, c, sp) {
            if (!c.avail || !b.avail || c.avail === b.avail) return 0;
            const from = isoMs(b.avail), to = isoMs(c.avail);
            const most = sp && sp.cdMs > 0 && from != null && to != null ? Math.floor((to - from) / sp.cdMs + 0.01) : 1;
            return Math.max(1, Math.min(most, b.count - c.count));
        }
        const fits = (r, full, s) => (s.n === 1 ? (r === s.expected || (full && r <= s.expected)) : (Math.abs(r - s.per) <= 1.0001 || (full && r < s.per + 1)));

        // A fight lasts until the next one of the same combat session begins. A next one of another session (another combatStartTime) came after a stop:
        // the fight then ended with its last battle_updated (lastAt), however long the pause was.
        function closeEncounter(enc, snap, msg, now) {
            const same = enc.combatStartTime === msg.combatStartTime, t = same ? now : enc.lastAt;
            enc.endedAt = t;
            const ok = S.prev && S.prev.length === snap.length && same && snap.length === enc.players.length;
            const consumes = [];
            if (ok) {
                snap.forEach((s, slot) => {
                    const p = S.prev[slot], pr = enc.players[slot];
                    for (const [k, v] of Object.entries(s.loot)) { const d = v - nz(p.loot[k], 0); if (d < 0) { S.stats.negativeDiffs++; enc.negativeDiff = true; } else if (d > 0) pr.loot[k] = d; }
                    for (const [k, v] of Object.entries(s.xp)) { const d = v - nz(p.xp[k], 0); if (d > 0) pr.xp[k] = d; else if (d < 0) { S.stats.negativeDiffs++; enc.negativeDiff = true; } }
                    for (const [k, v] of Object.entries(s.abilityXp)) { const d = v - nz(p.abilityXp[k], 0); if (d > 0) pr.abilityXp[k] = d; }
                    pr.deaths = Math.max(0, s.deaths - p.deaths);
                    for (const [item, c] of Object.entries(s.cons)) {
                        const b = p.cons[item];
                        if (!b) continue;
                        const dc = c.count - b.count;
                        const sp = foodSpec(item), used = usesBetween(b, c, sp);
                        for (let left = used; left > 0; left--) { // only the last use's time is known
                            const rec = { item, consumedAtServer: left === 1 && sp && isoMs(c.avail) != null ? new Date(isoMs(c.avail) - sp.cdMs).toISOString() : null, expected: sp ? sp.hp : null, credited: 0, healMismatch: false, checked: !!(sp && sp.hp > 0 && !sp.drink) };
                            pr.consumes = pr.consumes || [];
                            pr.consumes.push(rec);
                            bump(pr.consumablesUsed, item, 1);
                            consumes.push({ slot, item, rec, sp });
                            eat(slot, item);
                        }
                        const trade = dc + used;
                        if (trade !== 0) bump(pr.trades, item, trade);
                    }
                });
            } else enc.diffSkipped = true;
            resolveHeals(enc, consumes);
            resolveMana(consumes);
            finalizeSeries(t, false);
            for (const [k, u] of Object.entries(enc.pU)) {
                for (const [f, key] of [['stun', 'stunnedMs'], ['blind', 'blindedMs'], ['sil', 'silencedMs']]) if (u[f] && u.since[f] != null) enc.players[k].status[key] += t - u.since[f];
            }
            for (const m of enc.monsters) if (m.killMs != null && S.win) bump(S.win.kills, m.hrid, 1);
            if (S.win) {
                S.win.battles++;
                S.win.endedAt = t;
                const fr = S.win.fragments[S.win.fragments.length - 1];
                fr.endedAt = t; fr.encounters++;
                enc.players.forEach((pr, i) => { const wp = S.win.players[i]; if (wp) { const { slot, self, consumes: _c, talisman: _t, ...rest } = pr; addInto(wp.totals, rest); } });
            }
            if (enc.hl && enc.hl.n) enc.hits = enc.hl.finish();
            if (enc.tr && enc.tr.rows.length) enc.trace = { fields: TRACE_FIELDS, src: enc.tr.src, rows: enc.tr.rows, ...(enc.tr.dropped ? { dropped: enc.tr.dropped } : {}) };
            delete enc.tr; delete enc.hl; delete enc.lastAt; delete enc.pU; delete enc.mU; delete enc.lastUp; delete enc.pending; delete enc.index;
            S.encounters.push(enc);
            if (S.encounters.length > REC.MAX_ENCOUNTERS) S.encounters.shift();
            S.stats.closed++;
            S.dirty = (S.dirty || 0) + 1;
        }

        function resolveHeals(enc, consumes) {
            const all = S.carry.concat(enc.pending);
            S.carry = [];
            for (const c of consumes) {
                if (!c.sp || c.sp.hp <= 0 || c.sp.drink) continue;
                const s = { slot: c.slot, item: c.item, rec: c.rec, expected: c.sp.hp, n: c.sp.n, per: c.sp.hp / c.sp.n, left: c.sp.n, ageEnc: 0, endAt: null };
                for (const p of all) if (!p.done && p.slot === c.slot && s.left > 0 && fits(p.r, p.full, s)) { p.done = true; s.left--; s.rec.credited += p.r; addHeal(enc.players[c.slot], 'food:' + c.item, p.r); if (!p.told) gain(c.slot, 'food:' + c.item, p.r, 0); }
                S.series.push(s);
            }
            for (const p of all) {
                if (p.done) continue;
                if (S.idx - p.idx >= REC.MAX_PENDING_AGE) { if (!p.told) gain(p.slot, '?', p.r, 0); enc.players[p.slot] && (enc.players[p.slot].healed.unresolved += p.r); enc.players[p.slot] && (enc.players[p.slot].healed.total += p.r); } else S.carry.push(p);
            }
        }

        // The same for MP, for the watcher only: the recording keeps no source of the MP gained.
        function resolveMana(consumes) {
            let wait = S.manaWait;
            for (const c of consumes) {
                if (!c.sp || c.sp.mp <= 0 || c.sp.drink) continue;
                const s = { slot: c.slot, item: c.item, expected: c.sp.mp, n: c.sp.n, per: c.sp.mp / c.sp.n, left: c.sp.n, ageEnc: 0 };
                wait = wait.filter((p) => { if (p.slot !== s.slot || !(s.left > 0) || !fits(p.r, p.full, s)) return true; s.left--; gain(s.slot, 'food:' + s.item, 0, p.r); return false; });
                S.manaFood.push(s);
            }
            S.manaWait = wait.filter((p) => { if (S.idx - p.idx < REC.MAX_PENDING_AGE) return true; gain(p.slot, '?', 0, p.r); return false; });
            S.manaFood = S.manaFood.filter((s) => s.left > 0 && ++s.ageEnc < 4);
        }

        function finalizeSeries(t, force) {
            S.series = S.series.filter((s) => {
                s.ageEnc++;
                if (s.left > 0 && s.ageEnc < 4 && !force) return true;
                s.rec.healMismatch = s.rec.checked && (s.rec.credited === 0 || s.rec.credited > s.expected + 2);
                return false;
            });
        }

        function addHeal(pr, src, r, heuristic) { pr.healed.total += r; pr.healed.bySource[src] = (pr.healed.bySource[src] || 0) + r; if (heuristic) pr.healed.heuristic += r; }

        // ---- battle_updated ----
        function step(u, e) {
            const p = { hp: u.hp, mp: u.mp, maxMp: u.maxMp, atk: u.atk, dmg: u.dmg, crit: u.crit, ab: u.ab, auto: u.auto, maxHp: u.maxHp };
            u.hp = nz(e.cHP, u.hp); u.maxHp = nz(e.mHP, u.maxHp); u.mp = nz(e.cMP, u.mp); u.maxMp = nz(e.mMP, u.maxMp);
            u.atk = nz(e.atkCounter, u.atk); u.dmg = nz(e.dmgCounter, u.dmg); u.crit = nz(e.critCounter, u.crit);
            // A record carries either the prepared ability (abilityHrid) or isAutoAtk: true; the other field is then absent.
            if (e.isAutoAtk === true) u.auto = true;
            else if (e.abilityHrid) { u.ab = e.abilityHrid; u.auto = false; }
            else if (e.isAutoAtk === false) u.auto = false;
            return { u, p, e, dAtk: u.atk - p.atk, exec: p.auto || !p.ab ? 'auto' : p.ab, dDmg: u.dmg - p.dmg, drop: Math.max(0, p.hp - u.hp), rise: Math.max(0, u.hp - p.hp), crit: u.crit !== p.crit, dMp: u.mp - p.mp };
        }

        function onUpdate(msg, read) {
            const enc = S.cur;
            if (!enc) { S.stats.skippedUpdates++; tell('update', clock.now(read), 0); return; }
            if (msg.battleId !== enc.battleId) { S.stats.lateUpdates++; return; }
            const pe = [], me = [];
            const msgN = enc.tr ? enc.tr.n++ : 0;
            enc.lastUp = Object.keys(enc.mU).reduce((a, k) => (enc.mU[k].hp > 0 ? Math.max(a, +k) : a), -1); // the last enemy up before this message
            for (const [k, e] of Object.entries(msg.pMap || {})) if (enc.pU[k]) { const x = step(enc.pU[k], e); x.side = 'p'; x.idx = +k; pe.push(x); }
            for (const [k, e] of Object.entries(msg.mMap || {})) if (enc.mU[k]) { const x = step(enc.mU[k], e); x.side = 'm'; x.idx = +k; me.push(x); }
            const pa = pe.filter((x) => x.dAtk > 0), ma = me.filter((x) => x.dAtk > 0), up = (x) => x.p.hp <= 0 && x.u.hp > 0;
            const { t, late } = clock.update(read, pa.map((x) => ({ slot: x.idx, ability: x.exec, n: x.dAtk })), pe.filter((x) => up(x) || (x.u.stun && x.e.isStunned === false)).map((x) => x.idx), pe.filter((x) => x.p.hp > 0 && x.u.hp <= 0).map((x) => x.idx));
            enc.lastAt = t; noteLate(enc, late);
            for (const x of pa) { const pr = enc.players[x.idx]; pr.attempts += x.dAtk; bump(pr.casts, x.exec, 1); if (x.dAtk > 1) bump(pr.casts, 'unknown', x.dAtk - 1); logCast(enc, t, x, 'p'); }
            for (const x of ma) logCast(enc, t, x, 'm');
            for (const x of me) if (x.dDmg > 0) damageEvent(enc, t, x, pa, 'm');
            for (const x of pe) if (x.dDmg > 0) damageEvent(enc, t, x, ma, 'p');
            for (const x of pe) if ((x.p.hp > 0) !== (x.u.hp > 0)) tell('life', { t, slot: x.idx, up: x.u.hp > 0, revived: x.u.hp > 0 && pa.some((a) => a.exec === '/abilities/revive') });
            for (const x of pa.concat(ma)) if (gd.buffAb.has(x.exec)) tell('cast', { t, side: x.side, slot: x.idx, ability: x.exec });
            for (const x of pe) {
                const pr = enc.players[x.idx];
                // what this player's own hits took from the enemies in this message
                const dealt = x.dAtk > 0 && pa.length === 1 ? me.reduce((a, m) => a + (m.dDmg > 0 ? m.drop : 0), 0) : 0;
                if (x.rise > 0) healEvent(enc, t, x, pa, pr, dealt);
                if (x.p.hp > 0) manaEvent(x, dealt);
                if (x.dMp < 0) pr.mana.spent += -x.dMp; else if (x.dMp > 0) pr.mana.regained += x.dMp;
                statusStep(x, t);
            }
            for (const x of me) {
                const mon = enc.monsters[x.idx];
                if (mon && mon.killMs == null && !x.u.dead && x.p.hp > 0 && (x.u.hp === 0 || x.e.isActive === false)) { x.u.dead = true; mon.killMs = t - enc.startedAt; }
            }
            if (enc.tr) for (const x of pe.concat(me)) if (x.dAtk > 0 || x.dDmg > 0 || x.drop > 0 || x.rise > 0 || x.crit) traceRow(enc, msgN, t, x);
            tell('update', t, late);
        }

        // One raw row per unit that changed in a battle_updated (TRACE_FIELDS names the columns). Nothing is decided here: no proc, no attribution.
        function traceRow(enc, msgN, t, x) {
            const tr = enc.tr;
            if (tr.rows.length >= REC.MAX_TRACE) { tr.dropped++; return; }
            let s = tr.idx.get(x.exec);
            if (s === undefined) { s = tr.src.length; tr.src.push(x.exec); tr.idx.set(x.exec, s); }
            tr.rows.push([msgN, t - enc.startedAt, x.side === 'm' ? 1 : 0, x.idx, x.dAtk, x.dDmg, x.drop, x.rise, x.crit ? 1 : 0, s, x.u.atk, x.u.dmg, x.u.crit]);
        }

        function statusStep(x, t) {
            for (const [f, k] of [['stun', 'isStunned'], ['blind', 'isBlinded'], ['sil', 'isSilenced']]) {
                if (x.e[k] === undefined) continue;
                const now = !!x.e[k], u = x.u;
                if (now && !u[f]) u.since[f] = t;
                if (!now && u[f] && u.since[f] != null) { S.cur.players[x.idx].status[f === 'stun' ? 'stunnedMs' : f === 'blind' ? 'blindedMs' : 'silencedMs'] += t - u.since[f]; u.since[f] = null; }
                u[f] = now;
            }
        }

        function logCast(enc, t, x, side) {
            if (!gd.buffAb.has(x.exec) || enc.casts.length >= REC.MAX_CASTS) return;
            enc.casts.push({ t, side, idx: x.idx, hrid: side === 'm' ? (enc.monsters[x.idx] || {}).hrid : null, ability: x.exec });
        }

        const tKey = (enc, side, idx) => (side === 'm' ? 'm:' + enc.battleId + ':' + idx : 'p:' + idx);

        function actorOf(enc, a) { return { side: a.side, idx: a.idx, hrid: a.side === 'm' ? (enc.monsters[a.idx] || {}).hrid : null, ability: a.exec, atkDelta: a.dAtk }; }

        function ambiguous(enc, t, x, side, actors, reason) {
            if (enc.ambiguous.length < REC.MAX_AMBIGUOUS) enc.ambiguous.push({ kind: side === 'm' ? 'dealt' : 'taken', reason, battleId: enc.battleId, t, target: { side, idx: x.idx, hrid: side === 'm' ? (enc.monsters[x.idx] || {}).hrid : null }, dmgDelta: x.dDmg, hpChange: x.drop, crit: x.crit, actors: actors.map((a) => actorOf(enc, a)) });
            enc.unattributed[side === 'm' ? 'dealt' : 'taken'] += x.drop;
            if (side === 'm') tell('hit', { t, slot: -1, source: null, monster: x.idx, amount: x.drop, hit: x.drop > 0, crit: x.crit, left: x.u.hp, last: x.idx === enc.lastUp, acted: actors.map((a) => a.idx) });
        }

        function damageEvent(enc, t, x, actors, side) {
            const d = x.dDmg, dmg = x.drop;
            if (d !== 1) { ambiguous(enc, t, x, side, actors, 'multi-event'); return; }
            let src = null, casterSide, casterIdx, ab, dotTick = false, from;
            if (actors.length === 1) { src = actors[0]; ab = src.exec; }
            else if (actors.length === 0) {
                const m = matchDot(tKey(enc, side, x.idx), t, dmg);
                if (m === 'many' || !m) { ambiguous(enc, t, x, side, actors, m === 'many' ? 'dot-overlap' : 'no-actor'); return; }
                src = { side: m.casterSide, idx: m.casterIdx, exec: m.ability, hrid: m.casterHrid }; ab = m.ability + ':dot'; dotTick = true; from = m.t;
            } else { ambiguous(enc, t, x, side, actors, 'multi-actor'); return; }
            const hit = dmg > 0;
            // A crit counts only on a hit; a crit-flagged event that did no damage is kept apart in critsOnMiss (nothing recorded is lost).
            const tally = (c) => { c.events++; if (hit) c.hits++; else c.misses++; if (x.crit) { if (hit) c.crits++; else c.critsOnMiss++; } };
            if (side === 'm') {
                const pr = enc.players[src.idx];
                if (!pr) { ambiguous(enc, t, x, side, actors, 'no-actor'); return; }
                const hrid = (enc.monsters[x.idx] || {}).hrid || '?';
                pr.dealt.total += dmg; bump(pr.dealt.byMonster, hrid, dmg);
                enc.hl.add(t, src.idx, ab, x.idx, dmg, hit, x.crit);
                tell('hit', { t, slot: src.idx, source: ab, monster: x.idx, amount: dmg, hit, crit: x.crit, from, left: x.u.hp, last: x.idx === enc.lastUp });
                const b = pr.dealt.bySource[ab] || (pr.dealt.bySource[ab] = { amount: 0, events: 0, hits: 0, misses: 0, crits: 0, critsOnMiss: 0 });
                b.amount += dmg; tally(b); tally(pr.events.dealt);
            } else {
                const pr = enc.players[x.idx];
                const hrid = src.hrid || (enc.monsters[src.idx] || {}).hrid || '?';
                pr.taken.total += dmg;
                const key = hrid + '::' + ab;
                const b = pr.taken.bySource[key] || (pr.taken.bySource[key] = { amount: 0, events: 0, hits: 0, misses: 0, crits: 0, critsOnMiss: 0 });
                b.amount += dmg; tally(b); tally(pr.events.received);
            }
            const dd = gd.dot[ab];
            if (!dotTick && hit && dd) {
                S.dot.push({ target: tKey(enc, side, x.idx), casterSide: side === 'm' ? 'p' : 'm', casterIdx: src.idx, casterHrid: side === 'm' ? null : (enc.monsters[src.idx] || {}).hrid, ability: ab, t, dmg });
                if (S.dot.length > 400) S.dot.splice(0, 200);
            }
        }

        function matchDot(target, t, dmg) {
            S.dot = S.dot.filter((e) => t - e.t < 15000);
            const hits = [], near = clock.late() ? REC.DOT_TICK_MS / 2 : 250; // a time worked out from the acts is not exact to a tick
            for (const e of S.dot) {
                if (e.target !== target) continue;
                const dd = gd.dot[e.ability];
                if (!dd) continue;
                const ticks = dd.ms / REC.DOT_TICK_MS, exp = (e.dmg * dd.ratio) / ticks;
                for (let k = 1; k <= ticks; k++) if (Math.abs(t - e.t - k * REC.DOT_TICK_MS) <= near && Math.abs(dmg - exp) <= 1.0001) { hits.push(e); break; }
            }
            return hits.length === 1 ? hits[0] : hits.length > 1 ? 'many' : null;
        }

        // Coming back after a death is no heal: only a Revive is told to the watcher.
        function healEvent(enc, t, x, pa, pr, dealt) {
            const r = x.rise, full = x.u.hp >= x.u.maxHp, back = !(x.p.hp > 0) && !pa.some((a) => a.exec === '/abilities/revive'), told = (source) => { if (!back) gain(x.idx, source, r, 0); };
            const regen = Math.floor(x.p.maxHp * x.u.regenRate);
            if (regen > 0 && (r === regen || (full && r < regen))) { pr.healed.total += r; pr.healed.regen += r; told('regen'); return; }
            for (const s of S.series) if (s.slot === x.idx && s.left > 0 && fits(r, full, s)) { s.left--; s.rec.credited += r; addHeal(pr, 'food:' + s.item, r); told('food:' + s.item); return; }
            // An ability that heals by itself: a heal ability cast in this update (Quick Aid), or the healed player's own cast of a drain ability
            // (Life Drain heals its caster). The HP gained goes under that ability's key; Bloom's heal on the same cast lands there too (the game
            // gives no source per heal, so it is not split).
            const healers = pa.filter((a) => gd.heal.has(a.exec) || (a === x && gd.drain.has(a.exec)));
            if (healers.length === 1) { addHeal(pr, healers[0].exec, r); told(healers[0].exec); return; }
            if (healers.length > 1) { healAmbiguous(enc, t, x, pa, 'multi-healer'); told('?'); pr.healed.unresolved += r; pr.healed.total += r; return; }
            if (pa.some((a) => a.dAtk >= 2 && a.u.canHeal)) { healAmbiguous(enc, t, x, pa, 'hidden-action'); told('?'); pr.healed.unresolved += r; pr.healed.total += r; return; }
            // Bloom: only in updates of casts whose ability does not heal by itself (a drain cast by another player is left out too).
            if (pa.some((a) => a.u.bloom > 0 && !gd.heal.has(a.exec) && !gd.drain.has(a.exec))) { addHeal(pr, 'bloom', r, true); told('bloom'); return; }
            // Life steal: HP on the player's own auto attack, at most that share of what it took. The recording has no name for it and keeps it as before.
            const steal = x.exec === 'auto' && dealt > 0 && x.u.lifeSteal > 0 && r <= Math.ceil(x.u.lifeSteal * dealt);
            if (steal) told('lifeSteal');
            enc.pending.push({ slot: x.idx, r, t, full, idx: S.idx, done: false, told: steal || back });
        }
        // Where a rise of MP came from, for the watcher only. A cast pays its cost in the same message, so Ripple's MP is what the cost came out too low by.
        function manaEvent(x, dealt) {
            if (!(watcher && watcher.gain)) return;
            const u = x.u, r = x.dMp, cost = x.dAtk > 0 ? gd.cost[x.exec] || 0 : 0, regen = Math.floor(x.p.maxMp * u.mpRegenRate), full = u.mp >= u.maxMp;
            if (x.dAtk > 0 && x.exec !== 'auto' && u.ripple > 0 && r + cost === REC.RIPPLE_MP) { gain(x.idx, 'ripple', 0, REC.RIPPLE_MP); return; }
            if (!(r > 0)) return;
            if (regen > 0 && (r === regen || (full && r < regen))) { gain(x.idx, 'regen', 0, r); return; }
            for (const s of S.manaFood) if (s.slot === x.idx && s.left > 0 && fits(r, full, s)) { s.left--; gain(x.idx, 'food:' + s.item, 0, r); return; }
            if (x.exec === 'auto' && dealt > 0 && u.manaLeech > 0 && r <= Math.ceil(u.manaLeech * dealt)) { gain(x.idx, 'manaLeech', 0, r); return; }
            S.manaWait.push({ slot: x.idx, r, full, idx: S.idx });
        }

        function healAmbiguous(enc, t, x, pa, reason) {
            if (enc.ambiguous.length < REC.MAX_AMBIGUOUS) enc.ambiguous.push({ kind: 'heal', reason, battleId: enc.battleId, t, target: { side: 'p', idx: x.idx }, amount: x.rise, actors: pa.map((a) => actorOf(enc, a)) });
        }

        // ---- export ----
        function exportData(selfOnly, nowMs) {
            const wins = S.windows.map(plainWin);
            let encs = S.encounters;
            let sel = wins;
            if (selfOnly) {
                if (!hasSelf(S)) throw new Error('selfOnly is on but the recorder cannot tell which player is you (reload the game page once with the exporter on, then fight).');
                sel = wins.map(pickSelfWin);
                encs = encs.map(pickSelfEnc);
            }
            return { format: 'mwics-loot', version: 1, server, exportedAt: new Date(nowMs || Date.now()).toISOString(), selfOnly: !!selfOnly, attribution: 'counter (exact) unless a field says heuristic; ambiguous ticks are raw, flagged, and split afterwards', healedBySource: HEALED_NOTE, windows: sel, encounters: encs, tasks: S.quests, lootLog: [], notes: { ...S.stats, openEncounterNotExported: !!S.cur } };
        }

        function persistable() { return { windows: S.windows, encounters: S.encounters, quests: S.quests, stats: S.stats }; }
        function restore(d) { if (!d) return; S.windows = d.windows || []; S.encounters = d.encounters || []; S.quests = d.quests || []; Object.assign(S.stats, d.stats || {}); if (S.windows.length) { S.win = null; for (const w of S.windows) delete w.open; } }
        // dropped: what capRecorded took out of the stored copy; this tab forgets the same rows, or its next save would merge them back in.
        function forget(dropped) {
            const e = new Set(dropped.encounters.map(encKey)), w = new Set(dropped.windows.map((x) => x.startedAt)), q = new Set(dropped.quests.map((x) => x.t));
            S.encounters = S.encounters.filter((x) => !e.has(encKey(x)));
            S.windows = S.windows.filter((x) => x.open || !w.has(x.startedAt));
            S.quests = S.quests.filter((x) => !q.has(x.t));
            if (S.groups) for (const t of w) S.groups.delete(t);
        }
        function clear() { S.windows = []; S.encounters = []; S.quests = []; S.win = null; S.cur = null; S.prev = null; S.dot = []; S.series = []; S.carry = []; S.manaFood = []; S.manaWait = []; S.stats = { skippedUpdates: 0, lateUpdates: 0, closed: 0, negativeDiffs: 0 }; S.groups = new Map(); }

        return { now: clock.now, handle, stop, setSelf, setZone, setGroup, setSetup, watch, exportData, persistable, restore, forget, clear, state: S };
    }

    // ================= Live damage panel: whose buffs were in a hit (pure; no DOM) =================
    // For a hit of D damage only a ratio is needed: the game's damage formula without a teammate's effect over the formula with it. What is not a
    // teammate's (gear, levels, the roll, a task bonus) cancels out or is already in the stats the game sends at each battle start. The even split of
    // what the teammates' effects add together is attributeBonuses' alone; nothing of the player's own takes part in it, so where a teammate's buff
    // multiplies the player's own bonuses that part is the teammate's.
    // - What is on: the buffs of the last new_battle with their strengths, moved on by the casts seen since. A buff runs out by its own duration.
    //   One whose cast was seen ends that long after the cast's message. For any other there is only the start time the game writes, on its own clock:
    //   the gap to the PC's is the median of (cast message - start time written). A gap that would have a buff the game just sent start in the future or
    //   be over already is wrong (messages that come minutes late): then it is not certain that the buff is still on, and a teammate's part is marked as an estimate.
    // - An aura's strength depends on its caster's levels, so a cast uses the last strength the game sent. Before the first one it is worked out as in the
    //   simulator (scaleAbilityBuff) from the levels of the last battle start, which a coffee drunk since can raise: marked as not exact.
    // - A debuff on an enemy is never sent: it is worked out from the hit that put it there, its ability's level and its duration.
    // - Curse (a weapon's stat, no ability): each landed hit of its wearer adds one to that enemy, CURSE.MAX at most, all renewed for CURSE.MS. The
    //   enemy then takes that much more damage from everyone. With two wearers the last one to hit has them all (as in the simulator; not seen in a recording).
    // - Whose it is: who was last seen to cast it, else the one party member with that ability equipped (or that stat), else nobody (slot -1).
    // - The talismans that change damage are their wearer's: Shatter is in a crit's penetration, Smite a factor of the whole hit, and the true damage
    //   Overkill adds is taken out of a hit before it is split.
    // Effects on chance or speed (CREDIT.AVERAGE) say how many more crits, hits or attacks there are over time, not which: marked as an average.
    const CREDIT = { EXACT_MAX: 10, SAMPLES: 200, CLOCK_CASTS: 31, CLOCK_OFF_MS: 3000, TICKS_MS: 20000, AVERAGE: ['critical_rate', 'accuracy', 'evasion', 'attack_speed', 'cast_speed'] };
    // Per damage type: the amplify stat and buff, the resistance stat and buff, the penetration stat.
    const DAMAGE_KINDS = {
        physical: ['physicalAmplify', 'physical_amplify', 'totalArmor', 'armor', 'armorPenetration'], water: ['waterAmplify', 'water_amplify', 'totalWaterResistance', 'water_resistance', 'waterPenetration'],
        nature: ['natureAmplify', 'nature_amplify', 'totalNatureResistance', 'nature_resistance', 'naturePenetration'], fire: ['fireAmplify', 'fire_amplify', 'totalFireResistance', 'fire_resistance', 'firePenetration'],
    };
    const CURSE = { ID: '/buff_uniques/curse', MAX: 5, MS: 15000 };
    // What a hit's size needs beside the stats: Smite is worth its whole share on an enemy of SMITE_HP max HP or more and less in proportion below;
    // Finisher counts on an enemy at half its HP or less; an auto attack on the last enemy up (the last in the fight's order, also when the attack reached others first) deals MAYHEM more (a Mayhem weapon) or has PIERCE more armor penetration (a Pierce weapon).
    const HIT_SIZE = { SMITE_HP: 10000, MAYHEM: 0.05, PIERCE: 0.1 };
    function createBuffCredit(abilityMap) {
        const tail = (h) => String(h || '').split('/').pop();
        // Per ability: its damage effect, times in seconds, the buffs it puts on its own side and on the enemies it hits; per buff id: its definition.
        const acts = {}, defs = { [CURSE.ID]: { id: CURSE.ID, ability: CURSE.ID, type: 'damage_taken', ms: CURSE.MS, foe: true } };
        for (const [h, a] of Object.entries(abilityMap || {})) {
            const effects = a.abilityEffects || [], x = acts[h] = { dmg: effects.find((e) => tail(e.effectType) === 'damage') || null, cooldown: nz(a.cooldownDuration, 0) / 1e9, cast: nz(a.castDuration, 0) / 1e9, own: [], foe: [] };
            for (const e of effects) for (const b of e.buffs || []) {
                const d = { id: b.uniqueHrid, ability: h, type: tail(b.typeHrid), b, ms: nz(b.duration, 0) / 1e6, aura: e.targetType === 'allAllies', leveled: !!(a.isSpecialAbility && b.multiplierForSkillHrid), foe: /enem/i.test(String(e.targetType)) };
                defs[d.id] = d;
                (d.foe ? x.foe : x.own).push(d);
            }
        }
        const atLevel = (d, level) => ({ r: nz(d.b.ratioBoost, 0) + (nz(level, 1) - 1) * nz(d.b.ratioBoostLevelBonus, 0), f: nz(d.b.flatBoost, 0) + (nz(level, 1) - 1) * nz(d.b.flatBoostLevelBonus, 0) });
        // An aura's strength from its caster's own level in its skill; null while the game's message does not hold that level.
        const scaled = (d, level, by) => {
            const v = atLevel(d, level), m = 1 + Number(by.d[tail(d.b.multiplierForSkillHrid) + 'Level']) * nz(d.b.multiplierPerSkillLevel, 0);
            return isFinite(m) ? { r: v.r * m, f: v.f * m } : null;
        };
        const caster = new Map(), strength = new Map(), written = new Map(), seenAt = new Map(), casts = new Map(), clock = [], ticks = new Map(), stores = new Map(), lastAct = new Map();
        let P = [], M = [], gap = 0;

        // A player or a monster as the battle start gives it. sent: per buff type, the sum inside the stats; fixed: the part of it that does not run out here.
        function unitOf(e, id) {
            const d = e.combatDetails || {}, u = { id, d, cs: d.combatStats || {}, dead: e.currentHitpoints === 0, maxHp: nz(e.maxHitpoints, 0), levels: new Map((e.combatAbilities || []).filter(Boolean).map((a) => [a.abilityHrid, a.level])), sent: {}, fixed: {}, on: new Map(), list: [] };
            for (const [k, b] of Object.entries(e.combatBuffMap || {})) {
                const def = defs[b.uniqueHrid || k], type = tail(b.typeHrid), v = { r: nz(b.ratioBoost, 0), f: nz(b.flatBoost, 0) };
                for (const to of def ? [u.sent] : [u.sent, u.fixed]) { const x = to[type] || (to[type] = { r: 0, f: 0 }); x.r += v.r; x.f += v.f; }
                if (def) u.list.push({ def, type, ...v, at: isoMs(b.startTime) });
            }
            return u;
        }
        const holds = (p, def) => (def.id === CURSE.ID ? p.cs.curse > 0 : p.levels.has(def.ability));
        // slot: the player a buff is on, -1 for a debuff on an enemy. What an enemy put on a player is no teammate's help: it stays that player's own.
        function ownerOf(def, slot) {
            if (slot >= 0 && !def.aura) return slot;
            const last = P.findIndex((p) => p.id === caster.get(def.id));
            return last >= 0 && holds(P[last], def) ? last : onlyOne(def);
        }
        function onlyOne(def) {
            const has = P.filter((p) => holds(p, def));
            return has.length === 1 ? P.indexOf(has[0]) : -1;
        }
        function start(msg, t) {
            P = (msg.players || []).map((p, i) => unitOf(p, p.character && p.character.id != null ? String(p.character.id) : 'slot' + i));
            M = (msg.monsters || []).map((m, i) => unitOf(m, 'm' + i));
            // A buff whose start time changed since the last battle start was cast in between, and the last cast seen is that one.
            const seen = new Set();
            P.forEach((p, slot) => {
                for (const b of p.list) {
                    const key = p.id + b.def.id, old = written.get(key);
                    b.owner = ownerOf(b.def, slot);
                    if (b.at === null) continue;
                    written.set(key, b.at);
                    const c = b.owner >= 0 && P[b.owner].id + b.def.ability;
                    if (old !== b.at) { if (casts.has(c)) seenAt.set(key, casts.get(c)); else seenAt.delete(key); }
                    if (old !== b.at && casts.has(c) && !seen.has(c)) { seen.add(c); clock.push(casts.get(c) - b.at); if (clock.length > CREDIT.CLOCK_CASTS) clock.shift(); }
                }
            });
            casts.clear();
            if (clock.length) gap = clock.slice().sort((a, b) => a - b)[clock.length >> 1];
            const age = (b) => t - b.at - gap, unseen = (u, b) => b.at !== null && !seenAt.has(u.id + b.def.id);
            const clockOff = [...P, ...M].some((u) => u.list.some((b) => unseen(u, b) && (age(b) < -CREDIT.CLOCK_OFF_MS || age(b) > b.def.ms + CREDIT.CLOCK_OFF_MS)));
            const endOf = (u, b) => {
                if (b.at === null) return Infinity;
                const end = (seenAt.has(u.id + b.def.id) ? seenAt.get(u.id + b.def.id) : b.at + gap) + b.def.ms;
                return end > t ? end : 2 * t - end; // still sent, so still on: the messages slowed down since it began; taken to last as long again as it is over
            };
            for (const p of P) for (const b of p.list) {
                p.on.set(b.def.id, { type: b.type, r: b.r, f: b.f, end: endOf(p, b), owner: b.owner, ability: b.def.ability, guess: clockOff && unseen(p, b) });
                if (b.owner >= 0) strength.set(P[b.owner].id + b.def.id, { r: b.r, f: b.f });
            }
            // A fight sent again half-way (a page reload) has enemies with buffs on them already.
            for (const m of M) for (const b of m.list) {
                const owner = b.def.foe ? ownerOf(b.def, -1) : null;
                m.on.set(b.def.id, { type: b.type, r: b.r, f: b.f, end: endOf(m, b), owner, ability: b.def.ability, guess: clockOff || (owner >= 0 && onlyOne(b.def) < 0), n: owner >= 0 && b.def.id === CURSE.ID ? Math.round(b.f / P[owner].cs.curse) : 0 });
            }
            for (const [k, x] of ticks) if (t - x.t > CREDIT.TICKS_MS) ticks.delete(k);
        }
        function cast(c) {
            const a = acts[c.ability], side = c.side === 'p' ? P : M, by = side[c.slot];
            if (!a || !by) return;
            if (side === P) casts.set(by.id + c.ability, c.t);
            for (const d of a.own) {
                const sent = strength.get(by.id + d.id), level = by.levels.get(c.ability), v = sent || (d.leveled ? scaled(d, level, by) : atLevel(d, level));
                if (side === P && d.aura) caster.set(d.id, by.id);
                if (v) for (const u of d.aura ? side : [by]) if (!u.dead) u.on.set(d.id, { type: d.type, r: v.r, f: v.f, end: c.t + d.ms, owner: side === P ? c.slot : null, ability: c.ability, guess: d.leveled && !sent });
            }
        }
        // A player who respawns has lost the buffs that run out, not those they gave to others; one brought back by Revive keeps them
        // (the simulator's processPlayerRespawnEvent and processRevive).
        function life(c) {
            const p = P[c.slot];
            if (!p) return;
            p.dead = !c.up;
            if (c.up && !c.revived) for (const [id, b] of p.on) if (b.end !== Infinity) p.on.delete(id);
        }
        // Puts an ability's debuffs on an enemy, as a hit of it does.
        function afflict(monster, ability, slot, t) {
            for (const d of acts[ability].foe) { caster.set(d.id, P[slot].id); M[monster].on.set(d.id, { type: d.type, ...atLevel(d, P[slot].levels.get(ability)), end: t + d.ms, owner: slot, ability }); }
        }
        // Just these abilities' debuffs on an enemy, whatever the battle start gave it (createItemModel).
        function expose(monster, abilities, slot, t) {
            for (const id of M[monster].on.keys()) if (defs[id].foe) M[monster].on.delete(id);
            for (const a of abilities) afflict(monster, a, slot, t);
        }
        // The hit's formula: f(on) with on[i] = teammates' effect i applies; f(on, true) = a crit's damage before rounding. null when a stat is missing.
        function formulaOf(h) {
            const p = P[h.slot], m = M[h.monster], act = h.source === 'auto' ? null : acts[h.source], e = act && act.dmg;
            if (!p || !m || (h.source !== 'auto' && !e)) return null;
            const style = tail(e ? e.combatStyleHrid : (p.cs.combatStyleHrids || [])[0]), kind = DAMAGE_KINDS[tail(e ? e.damageType : p.cs.damageType)];
            if (!kind) return null;
            const stats = [], effects = new Map();
            // One stat as base x (1 + ratios) + flats, over the buffs on now. total: its value at the battle start, whose buffs are taken out of it first.
            const stat = (u, type, total) => {
                const sent = u.sent[type] || { r: 0, f: 0 }, s = { base: (total - sent.f) / (1 + sent.r), ...(u.fixed[type] || { r: 0, f: 0 }) };
                const i = stats.push(s) - 1;
                for (const b of u.on.values()) {
                    if (b.type !== type || b.end <= h.t) continue;
                    if (b.owner === null || b.owner === h.slot) { s.r += b.r; s.f += b.f; continue; }
                    const avg = CREDIT.AVERAGE.includes(type) || !!b.guess, key = b.owner + b.ability + avg;
                    if (!effects.has(key)) effects.set(key, { slot: b.owner, ability: b.ability, avg, adds: [] });
                    effects.get(key).adds.push([i, b.r, b.f]);
                }
                return i;
            };
            const up = e ? nz(p.levels.get(h.source), 1) - 1 : 0, per = (k) => (e ? nz(e[k], 0) + up * nz(e[k + 'LevelBonus'], 0) : 0);
            const flat = per('baseDamageFlat'), top = (e ? per('baseDamageRatio') : 1) * p.d[style + 'MaxDamage'], armorPart = per('armorDamageRatio'), allPart = per('overallResistanceDamageRatio');
            const amp = stat(p, kind[1], 1 + nz(p.cs[kind[0]], 0)), taken = stat(m, 'damage_taken', 1 + nz(m.cs.damageTaken, 0)), res = stat(m, kind[3], m.d[kind[2]]), onLast = !e && !!h.last, pen = nz(p.cs[kind[4]], 0) + (onLast && kind[4] === 'armorPenetration' && p.cs.pierce > 0 ? HIT_SIZE.PIERCE : 0), critPen = pen + nz(p.cs.shatter, 0);
            const acc = stat(p, 'accuracy', p.d[style + 'AccuracyRating'] * (1 + per('bonusAccuracyRatio'))), ev = stat(m, 'evasion', m.d[style + 'EvasionRating']);
            const chance = h.crit ? stat(p, 'critical_rate', nz(p.cs.criticalRate, 0)) : -1, power = h.crit ? stat(p, 'critical_damage', 1 + nz(p.cs.criticalDamage, 0)) : -1;
            const speedNow = p.sent.attack_speed || { r: 0 }, speed = e ? stat(p, 'cast_speed', 1 + nz(p.d.totalCastSpeed, nz(p.cs.castSpeed, 0))) : stat(p, 'attack_speed', 1 + speedNow.r);
            const own = armorPart || allPart ? Object.values(DAMAGE_KINDS).map((k) => stat(p, k[3], p.d[k[2]])) : null;
            const wait = act ? act.cooldown * 100 / (100 + nz(p.cs.abilityHaste, 0)) : 0, post = 1 + nz(e ? p.cs.abilityDamage : p.cs.autoAttackDamage, 0);
            const mult = (1 + nz(p.cs.smite, 0) * Math.min(1, m.maxHp / HIT_SIZE.SMITE_HP)) * (h.left + h.amount <= m.maxHp / 2 ? 1 + nz(p.cs.finisher, 0) : 1) * (onLast && p.cs.mayhem > 0 ? 1 + HIT_SIZE.MAYHEM : 1);
            const list = [...effects.values()], R = new Float64Array(stats.length), F = new Float64Array(stats.length), x = (i) => stats[i].base * (1 + R[i]) + F[i];
            const odds = () => { const a = Math.pow(x(acc), 1.4), land = a / (a + Math.pow(x(ev), 1.4)); return { land, crit: h.crit ? Math.min(1, x(chance) + (style === 'ranged' ? 0.3 * land : 0)) : 0 }; };
            const set = (on) => { stats.forEach((s, i) => { R[i] = s.r; F[i] = s.f; }); list.forEach((u, k) => { if (!on || on[k]) for (const [i, r, f] of u.adds) { R[i] += r; F[i] += f; } }); };
            set(null);
            const all = odds().crit, pace = () => (act && wait > 0 ? 1 / (wait + act.cast / x(speed)) : x(speed));
            const f = (on, critOnly) => {
                set(on);
                const left = x(res), worn = (by) => { const w = by > 0 && left > 0 ? left / (1 + by) : left; return w < 0 ? (100 - w) / 100 : 100 / (100 + w); }, more = flat + (own ? armorPart * x(own[0]) + allPart * (x(own[0]) + (x(own[1]) + x(own[2]) + x(own[3])) / 3) / 2 : 0);
                const size = x(amp) * x(taken) * post, plain = size * worn(pen), sharp = size * worn(critPen), high = top + more, mean = (1 + more + high) / 2;
                if (critOnly) return [h.crit ? sharp * high * x(power) : 0, plain * high, plain * Math.max(1 + more, e ? 0 : nz(p.cs.consistency, 0) * high)].map((v) => v * mult);
                const o = odds(), stays = all > 0 ? o.crit / all : 1;
                const roll = h.crit ? stays * sharp * high * x(power) + (1 - stays) * plain * mean : plain * mean;
                return roll * o.land * pace();
            };
            return isFinite(f(null)) ? { f, list, odds: () => { set(null); return odds(); }, pace: () => { set(null); return pace(); } } : null;
        }
        // Overkill (a talisman): a kill stores a share of the damage beyond the enemy's last HP, and the wearer's next hit on the first target of an attack
        // adds the store as true damage (a miss keeps it, and so does the end of a fight). Returns the store's part of the hit: { v, avg, stored: what a known store held }. A crit has no
        // roll, so what a crit kill stored and what a crit carries are known; any other hit is somewhere between its lowest and highest roll: an average.
        // s.max is the most the store can hold. Two kills before the next hit add up (not seen in a recording). A tick neither stores nor adds.
        function overkill(h, m) {
            const p = P[h.slot], act = h.t + '|' + h.source, s = stores.get(p.id), rate = nz(p.cs.overkill, 0), first = lastAct.get(p.id) !== act, none = { v: 0, avg: false, stored: 0 };
            lastAct.set(p.id, act);
            if (!h.hit || (!s && !rate)) return none;
            const [crit, high, low] = m ? m.f(null, true) : [0, 0, 0], sure = Math.ceil(crit - 1e-9), kill = h.left <= 0, spent = first && s && s.act !== act ? s : null;
            let out = none, lowest = low;
            if (spent) {
                stores.delete(p.id);
                const v = Math.floor(spent.v + 1e-9), over = h.amount - sure;
                if (!m || (h.crit && over > spent.max + 2)) out = { v: Math.min(v, h.amount), avg: true };
                else if (h.crit) out = { v: over > 1 ? over : 0, avg: false };
                else if (!kill) out = { v: Math.max(0, Math.min(Math.max(v, h.amount - high), h.amount - low)), avg: spent.avg };
                else {
                    lowest = Math.min(high, Math.max(low, h.amount - v));
                    out = { v: h.amount >= high ? h.amount - (lowest + high) / 2 : high > lowest ? (h.amount - lowest) ** 2 / 2 / (high - lowest) : 0, avg: true };
                }
            }
            if (kill && rate && m) {
                const v = spent ? spent.v : 0, roll = h.crit ? sure : (Math.min(high, Math.max(lowest, h.amount - v)) + high) / 2, old = stores.get(p.id) || { v: 0, max: 0, avg: false };
                const most = (h.crit ? sure : high) + (spent ? spent.max : 0) - h.amount;
                stores.set(p.id, { act, v: old.v + rate * Math.max(0, roll + v - h.amount), max: old.max + rate * Math.max(0, most), avg: old.avg || !h.crit || !!(spent && spent.avg) });
            }
            return spent && !spent.avg ? { ...out, stored: Math.floor(spent.v + 1e-9) } : out;
        }
        // The teammates' parts of a hit, in damage: { parts: [{ slot, ability, v, avg }], effects, method, under }. The rest of the hit is the player's own.
        // under: the abilities whose debuffs of the hitter's own were on the enemy (Curse is a weapon's stat and not among them).
        function split(h) {
            let out = { parts: [], effects: 0, method: 'exact', under: [] };
            // A hit nobody can be named for may have used the store of any player who acted then.
            if (h.slot < 0) { if (h.hit) for (const i of h.acted || []) if (P[i]) stores.delete(P[i].id); return out; }
            if (!h.hit && !/:dot$/.test(h.source) && P[h.slot]) overkill(h, null);
            if (!h.hit) return out;
            const key = (source, t) => h.slot + '|' + h.monster + '|' + source + '|' + t;
            if (/:dot$/.test(h.source)) {
                const x = ticks.get(key(h.source.slice(0, -4), h.from));
                return x ? { ...x.out, parts: x.out.parts.map((p) => ({ ...p, v: p.v / x.amount * h.amount })) } : out;
            }
            const m = P.length > 1 ? formulaOf(h) : null, extra = P[h.slot] ? overkill(h, m || (P[h.slot].cs.overkill > 0 ? formulaOf(h) : null)) : { v: 0, avg: false, stored: 0 };
            out.stored = extra.stored;
            if (m && m.list.length) {
                const a = attributeBonuses(m.f, m.list, { exactMax: CREDIT.EXACT_MAX, samples: CREDIT.SAMPLES });
                out = { ...out, effects: m.list.length, method: a.method, parts: m.list.map((u, i) => ({ slot: u.slot, ability: u.ability, v: (h.amount - extra.v) * a.shapley[i] / a.full, avg: u.avg || extra.avg || a.method !== 'exact' })) };
            }
            const act = acts[h.source];
            if (M[h.monster]) out.under = [...new Set([...M[h.monster].on].filter(([id, b]) => b.owner === h.slot && b.end > h.t && id !== CURSE.ID).map(([, b]) => b.ability))].sort();
            if (act) {
                if (act.dmg && act.dmg.damageOverTimeRatio > 0) ticks.set(key(h.source, h.t), { t: h.t, amount: h.amount, out });
                if (M[h.monster]) afflict(h.monster, h.source, h.slot, h.t);
            }
            const curse = P[h.slot] ? nz(P[h.slot].cs.curse, 0) : 0, foe = M[h.monster];
            if (curse > 0 && foe) {
                const was = foe.on.get(CURSE.ID), n = Math.min(CURSE.MAX, (was && was.end > h.t ? was.n : 0) + 1);
                caster.set(CURSE.ID, P[h.slot].id);
                foe.on.set(CURSE.ID, { type: 'damage_taken', r: 0, f: curse * n, end: h.t + CURSE.MS, owner: h.slot, ability: CURSE.ID, n });
            }
            return out;
        }
        // What the same inputs say about a hit before it is split, to compare with recorded fights: a crit's damage (it has no roll), the chances.
        function predict(h) {
            const m = formulaOf({ ...h, crit: true });
            if (!m) return null;
            const [crit, high, low] = m.f(null, true);
            return { crit, high, low, odds: m.odds() };
        }
        // One source on one enemy with the stats of the last battle start: the mean damage of a hit that lands, the chance to land, how often it comes.
        function mean(h) {
            const m = formulaOf({ ...h, amount: 0, crit: true });
            if (!m) return null;
            const [crit, high, low] = m.f(null, true), o = m.odds();
            return { hit: o.crit * crit + (1 - o.crit) * (low + high) / 2, land: o.land, pace: m.pace() };
        }
        // How long an act of a player takes that begins at t, in ms: the wait of an auto attack or the cast of an ability, at the speed of that moment; 0 when not known.
        function actMs(slot, source, t) {
            const p = P[slot], act = source === 'auto' ? null : acts[source], type = act ? 'cast_speed' : 'attack_speed';
            if (!p || (source !== 'auto' && !act)) return 0;
            const sent = p.sent[type] || { r: 0, f: 0 }, on = { ...(p.fixed[type] || { r: 0, f: 0 }) };
            for (const b of p.on.values()) if (b.type === type && b.end > t) { on.r += b.r; on.f += b.f; }
            if (!act) return nz(p.d.attackInterval, 0) / 1e6 * (1 + sent.r + sent.f) / (1 + on.r + on.f);
            return act.cast * 1000 / (1 + nz(p.d.totalCastSpeed, nz(p.cs.castSpeed, 0)) - sent.r - sent.f + on.r + on.f);
        }
        // The one party member who has an ability (or the stat of Curse) at the last battle start, else -1.
        function only(ability) { const d = Object.values(defs).find((x) => x.ability === ability); return d ? onlyOne(d) : -1; }
        return { start, cast, life, split, expose, only, predict, mean, actMs, buff: (id) => defs[id] || null, clock: () => ({ gap, casts: clock.length }) };
    }

    // ================= Item lines: a player's stats out of gear, talismans, levels and buffs (pure; no DOM) =================
    // The game sends only totals. createStatModel builds the same totals from the parts, with the game's own item data, so that a part can be taken out or
    // another put in. The rules are the simulator's (src/combatsimulator/player.js, combatUnit.js), checked against the totals the game sent at recorded
    // battle starts (userscript/test/item-stats-recorded.test.mjs).
    // worn: { items: [{ slot, hrid, level }], talismans: [{ slot, lines: [{ hrid, grade }] }] }, slot of an item: 'ring', 'main_hand', ...
    const MELEE = ['stab', 'slash', 'smash'], STYLES = [...MELEE, 'ranged', 'magic'], SKILLS = ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'ranged', 'magic'];
    // The buffs the game adds into combatStats: buff type -> stat. Cast speed is not one: it is only in totalCastSpeed.
    const STAT_BUFFS = { physical_amplify: 'physicalAmplify', water_amplify: 'waterAmplify', nature_amplify: 'natureAmplify', fire_amplify: 'fireAmplify', healing_amplify: 'healingAmplify', critical_rate: 'criticalRate', critical_damage: 'criticalDamage', life_steal: 'lifeSteal', physical_thorns: 'physicalThorns', elemental_thorns: 'elementalThorns', retaliation: 'retaliation', tenacity: 'tenacity', damage_taken: 'damageTaken', wisdom: 'combatExperience' };
    const SPECIAL_LINE = '/talisman_modifier_groups/special';
    // Unarmed: what the game gives a player with no weapon.
    const UNARMED = { combatStyleHrids: ['/combat_styles/smash'], damageType: '/damage_types/physical', attackInterval: 3e9, primaryTraining: '/skills/melee' };
    const lastPart = (h) => String(h || '').split('/').pop();
    function wornOf(characterItems, talismans) {
        return {
            items: (characterItems || []).filter((i) => i && i.count !== 0 && COMBAT_SLOTS.includes(i.itemLocationHrid)).map((i) => ({ slot: lastPart(i.itemLocationHrid), hrid: i.itemHrid, level: i.enhancementLevel || 0 })),
            talismans: (talismans || []).filter(talismanSlotted).map((t) => ({ slot: Number(t.slotIndex), lines: (t.modifiers || []).map((m) => ({ hrid: m.hrid, grade: m.grade })) })),
        };
    }
    // The worn gear with one item put on, as the game does it: a two-handed weapon takes the place of both hands, and the other way round.
    function wear(worn, slot, item) {
        const out = slot === 'two_hand' ? ['two_hand', 'main_hand', 'off_hand'] : slot === 'main_hand' || slot === 'off_hand' ? [slot, 'two_hand'] : [slot];
        return { worn: { ...worn, items: [...worn.items.filter((i) => !out.includes(i.slot)), { slot, ...item }] }, instead: worn.items.filter((i) => out.includes(i.slot)) };
    }
    function createStatModel(c) {
        const items = c.itemDetailMap || {}, table = c.enhancementLevelTotalBonusMultiplierTable || [], mods = c.talismanModifierDetailMap || {};
        // A drink's buff -> the drinks that give it: the plain, the Super and the Ultra one of a coffee share its id.
        const drinkBuffs = new Map();
        for (const [hrid, i] of Object.entries(items)) for (const b of (i.consumableDetail && i.consumableDetail.buffs) || []) drinkBuffs.set(b.uniqueHrid, [...(drinkBuffs.get(b.uniqueHrid) || []), { hrid, r: nz(b.ratioBoost, 0), f: nz(b.flatBoost, 0) }]);
        // Which of them a buff is of: the one the player has with them that is as strong, else any of theirs, else the one as strong.
        function drinkOf(b, had) {
            const all = drinkBuffs.get(b.id), theirs = all.filter((x) => had.has(x.hrid)), strong = (x) => Math.abs(x.r - b.r) < 1e-6 && Math.abs(x.f - b.f) < 1e-6;
            return (theirs.find(strong) || theirs[0] || all.find(strong) || {}).hrid;
        }
        const detail = (hrid) => (items[hrid] && items[hrid].equipmentDetail) || null;
        // The combat slot an item goes in; null for anything else (a tool, a material).
        function slotOf(hrid) { const d = detail(hrid), s = d && lastPart(d.type); return s && COMBAT_SLOTS.includes('/item_locations/' + s) ? s : null; }
        // The stats of the worn gear added up: { sums, weapon, charm, bulwark }.
        function gear(worn) {
            const sums = {}, add = (k, v) => { sums[k] = (sums[k] || 0) + v; };
            let weapon = UNARMED, charm = null, bulwark = false, belt = false;
            for (const i of worn.items) {
                const d = detail(i.hrid);
                if (!d) continue;
                const s = d.combatStats || {}, up = d.combatEnhancementBonuses || {}, by = table[i.level] || 0;
                for (const [k, v] of Object.entries(s)) if (typeof v === 'number') add(k, v + by * (up[k] || 0));
                if (i.slot === 'main_hand' || i.slot === 'two_hand') { weapon = { ...s, attackInterval: s.attackInterval + by * (up.attackInterval || 0) }; bulwark = i.slot === 'two_hand' && i.hrid.includes('bulwark'); }
                if (i.slot === 'charm') charm = s.focusTraining || null;
                if (i.slot === 'belt') belt = true;
            }
            delete sums.attackInterval;
            const power = 1 + (sums.talismanPower || 0), best = new Map();
            for (const t of belt ? worn.talismans : []) {
                if (t.slot > (sums.talismanSlots || 0)) continue;
                for (const l of t.lines) {
                    const m = mods[l.hrid], v = m && m.gradeValues && m.gradeValues[l.grade - 1];
                    if (typeof v !== 'number' || m.targetHrid !== '/talisman_modifier_targets/combat_stat') continue;
                    // a special line counts once, at its best grade
                    if (m.groupHrid === SPECIAL_LINE) { if (!best.has(l.hrid) || best.get(l.hrid).v < v) best.set(l.hrid, { m, v }); } else for (const k of m.keys) add(k.charAt(0).toLowerCase() + k.slice(1), v * power);
                }
            }
            for (const { m, v } of best.values()) for (const k of m.keys) add(k.charAt(0).toLowerCase() + k.slice(1), v * power);
            return { sums, weapon, charm, bulwark };
        }
        // A player as a battle start sends them, taken apart: the levels with no buff and the buffs, a drink's with no Drink Concentration in it.
        function read(player) {
            const d = player.combatDetails, more = 1 + nz(d.combatStats.drinkConcentration, 0), levels = {};
            const buffs = Object.entries(player.combatBuffMap || {}).map(([k, b]) => { const id = b.uniqueHrid || k, drink = drinkBuffs.has(id), by = drink ? more : 1; return { id, type: lastPart(b.typeHrid), r: nz(b.ratioBoost, 0) / by, f: nz(b.flatBoost, 0) / by, drink, sent: b }; });
            const had = new Set((player.combatConsumables || []).filter(Boolean).map((x) => x.itemHrid));
            for (const b of buffs) if (b.drink) b.item = drinkOf(b, had);
            for (const s of SKILLS) { let r = 1, f = 0; for (const b of buffs) if (b.type === s + '_level') { r += b.r * (b.drink ? more : 1); f += b.f * (b.drink ? more : 1); } levels[s] = Math.round((nz(d[s + 'Level'], 1) - f) / r * 1e6) / 1e6; }
            return { levels, buffs };
        }
        // The totals the game would send for these levels, buffs and gear: { combatDetails, combatBuffMap }.
        function totals(levels, buffs, g) {
            const s = g.sums, get = (k) => s[k] || 0, more = 1 + get('drinkConcentration'), R = {}, F = {}, map = {};
            for (const b of buffs) {
                const by = b.drink ? more : 1, r = b.r * by, f = b.f * by;
                R[b.type] = (R[b.type] || 0) + r; F[b.type] = (F[b.type] || 0) + f;
                map[b.id] = { ...b.sent, uniqueHrid: b.id, typeHrid: '/buff_types/' + b.type, ratioBoost: r, flatBoost: f };
            }
            const r = (t) => R[t] || 0, f = (t) => F[t] || 0, cs = { ...s }, d = { combatStats: cs }, up = (base, t) => base * (1 + r(t)) + f(t);
            for (const [t, k] of Object.entries(STAT_BUFFS)) if (F[t]) cs[k] = get(k) + F[t];
            cs.combatStyleHrids = g.weapon.combatStyleHrids; cs.damageType = g.weapon.damageType; cs.primaryTraining = g.weapon.primaryTraining; cs.focusTraining = g.charm || '';
            cs.attackInterval = g.weapon.attackInterval / (1 + get('attackSpeed')); delete cs.attackSpeed;
            cs.hpRegenPer10 = up(0.01 + get('hpRegenPer10'), 'hp_regen'); cs.mpRegenPer10 = up(0.01 + get('mpRegenPer10'), 'mp_regen');
            cs.maxHitpointsRatio = r('max_hitpoints'); cs.maxManapointsRatio = r('max_manapoints');
            for (const [t, k] of [['combat_drop_rate', 'combatDropRate'], ['rare_find', 'combatRareFind'], ['combat_drop_quantity', 'combatDropQuantity']]) cs[k] = get(k) + (1 + get(k)) * r(t) + f(t);
            const L = {};
            for (const k of SKILLS) d[k + 'Level'] = L[k] = up(levels[k], k + '_level');
            d.maxHitpoints = Math.round((10 * (10 + L.stamina) + get('maxHitpoints')) * (1 + r('max_hitpoints')));
            d.maxManapoints = Math.round((10 * (10 + L.intelligence) + get('maxManapoints')) * (1 + r('max_manapoints')));
            const hits = (level, k) => (10 + level) * (1 + get(k)) * (1 + r('damage'));
            for (const k of STYLES) {
                d[k + 'AccuracyRating'] = (10 + L.attack) * (1 + get(k + 'Accuracy')) * (1 + r('accuracy'));
                d[k + 'MaxDamage'] = hits(MELEE.includes(k) ? L.melee : L[k], k + 'Damage');
                d[k + 'EvasionRating'] = up((10 + L.defense) * (1 + get(k + 'Evasion')), 'evasion');
            }
            d.defensiveMaxDamage = hits(L.defense, 'defensiveDamage');
            if (g.bulwark) d.smashMaxDamage += d.defensiveMaxDamage;
            for (const [total, k, t] of [['totalArmor', 'armor', 'armor'], ['totalWaterResistance', 'waterResistance', 'water_resistance'], ['totalNatureResistance', 'natureResistance', 'nature_resistance'], ['totalFireResistance', 'fireResistance', 'fire_resistance']]) d[total] = up(0.2 * L.defense + get(k), t);
            d.totalThreat = up(100 + get('threat'), 'threat');
            d.totalCastSpeed = get('castSpeed') + L.attack / 2000 + f('cast_speed');
            d.attackInterval = Math.max(5e8, cs.attackInterval / (1 + L.attack / 2000) / (1 + r('attack_speed')));
            return { combatDetails: d, combatBuffMap: map };
        }
        // Where the model's totals differ from the ones the game sent, by more than 1 part in a million: [[name, sent, model], ...]. Empty = the gear is really
        // the gear of that battle start and every rule holds. A stat the game leaves out is 0; one the model does not know is a difference.
        const SKIPPED = /^(current(Hitpoints|Manapoints)|combatLevel|taskDamage)$/;
        function differs(sent, model) {
            const out = [], cmp = (a, b, pre) => {
                for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
                    const x = a[k], y = b[k];
                    if (k === 'combatStats' || SKIPPED.test(k)) continue;
                    if (typeof x === 'number' || typeof y === 'number') { if (Math.abs((x || 0) - (y || 0)) > 1e-6 * Math.max(1, Math.abs(x || 0))) out.push([pre + k, x || 0, y || 0]); } else if (JSON.stringify(x || '') !== JSON.stringify(y || '')) out.push([pre + k, x, y]);
                }
            };
            cmp(sent, model, ''); cmp(sent.combatStats || {}, model.combatStats, 'combatStats.');
            return out;
        }
        return { gear, read, totals, differs, slotOf, detail };
    }

    // ================= Live damage panel: what it counts (pure; no DOM) =================
    // Fed by the recorder's watcher (recorder.watch): start at every new_battle, hit for every damage event on a monster, update after every
    // battle_updated. The hits are added up as they arrive, so the limit on the stored list of hits does not touch these sums.
    // - A fight lasts from its start to the start of the next one, so the wait between two fights counts, for at most IDLE_MS after its last
    //   message: a pause does not count. (In 2606 recorded fights the next one started 3.4 s after the last hit in the median and 4.5 s at most,
    //   and no two hits of a fight were more than 2.7 s apart.)
    // - A battle the game sends again (a reconnect: the same battleId and combatStartTime) is the same fight, which goes on. The time away counts like
    //   the wait between two fights, for at most IDLE_MS.
    // - A session is the fights since the zone or the party changed, since the button, or (auto) since combat was stopped and started again: the game then sends
    //   another combatStartTime (run), which a reconnect or a page reload does not change. Not in the Labyrinth or a dungeon (manyStarts). A session saved by 0.17.4 or older has no run and takes the next one it sees. It is saved per character at the end of each fight,
    //   so it goes on after a page reload; the fight a reload breaks off is not in it, except when the script itself reloads the page (stop). It keeps the
    //   last battle closed into it (closed): when the game sends that one again after the reload, its damage and time go on and it stays one fight.
    const PANEL = { NEXT_FIGHT_MS: 3000, IDLE_MS: 6000, REDRAW_MS: 500, NARROW: 900, POINTS: 60, STEP: 3000, NAMES: 24, COLORS: ['#5b9df0', '#e0a63a', '#45b89a', '#e27ba6', '#a583e8'], OTHER: '#7a8494' };
    // - The part of a player's damage that came from teammates' buffs (createBuffCredit) is kept per giver and ability as [exact, average]; giver -1
    //   (saved as '') is a buff whose caster is not known. Every player's own part is the rest, so a bar always adds up to the damage dealt.
    // - Per player also the damage by ability (by: [damage, blows, landed, crits]; a damage-over-time tick is no blow) and by enemy (foe: [damage]).
    // - Of the player whose page this is also the damage by ability and by which debuffs of their own were on the enemy (under: 'ability|debuff+debuff': [damage]).
    // - And the HP and MP gained by what gave them (gain: [HP, MP]). A session saved before 0.17.0 has none: its time until then (gainFrom) does not count for them.
    // - And how many of each food and drink were used (ate: [count], from ateFrom on, as gainFrom), with the ones worn at the last battle start (food).
    // - The session that ended last, whatever ended it, is kept under a key of its own until the next one ends (view 'last'): the same lists with the players in party
    //   order (players: [id, name]), its last moment (end) and the split of the own damage (split: createItemModel.outgoing, renewed at each battle start while it
    //   is known). At the button the fight under way counts in it as far as it came. A session with no damage is not kept.
    // - A line over time is { step, pts: [[ms, damage of each player, credited damage of each player]] }. Credited: the player's own damage plus what
    //   their buffs and debuffs added to teammates (a buff of unknown origin stays with the one who dealt the damage). A session saved before 0.16.0
    //   has no credited part: its points are read with credited = dealt.
    //   Each point but the last is at least step long; a full line joins its points
    //   two by two and doubles step, so it never has more than POINTS. Both lines start at STEP: a fight's points follow the clock, and a session's are the
    //   points of its fights one after the other. A session saved before 0.17.2 starts at 15 s or more and keeps it.
    // - named: a session saved by 0.17.4 or older has none. It gave a teammate's buff to nobody whenever the clock was uncertain; where only one member can have cast
    //   it, that part goes to them once the next battle start shows who has what (settle).
    // - late: in the fight, true when the page read it late; in the session, how many such fights it holds.
    // - What is saved has a bound: POINTS points, and NAMES names in each list (the damage of any further one goes to the name '', shown as "Others").
    // deps: place() = the fight's zone and tier as a text, null when not known; load(id) / save(id, session or null) = the saved session of a character;
    // loadLast / saveLast = the same for the one that ended; auto() = true when a stop and start of combat ends the session; manyStarts(place) = true where another combatStartTime is no stop; self() = the character of the page;
    // abilities() = the game's ability data, null while it cannot be read (then no part is claimed for anyone).
    function createDamageModel(deps) {
        let cur = null, last = null, session = null, selfId = null, credit = null, ended = null; // ended: { id, s }, the session that ended last
        const num = (v) => Number.isFinite(v) && v >= 0;
        // An object nested deep times whose innermost values are lists of n numbers.
        const tree = (o, deep, n, ok) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.values(o).every((v) => (deep ? tree(v, deep - 1, n, ok) : Array.isArray(v) && v.length === n && v.every(ok)));
        const readable = (s) => !!s && s.v === 1 && typeof s.party === 'string' && num(s.ms) && num(s.fights) && num(s.other) && !!s.dealt && typeof s.dealt === 'object' && Object.values(s.dealt).every(num)
            && tree(s.got, 2, 2, Number.isFinite) && tree(s.by, 1, 4, num) && tree(s.foe, 1, 1, num) && (s.late === undefined || num(s.late)) && (s.mine === undefined || tree(s.mine, 1, 3, Number.isFinite)) && (s.under === undefined || tree(s.under, 1, 1, num)) && (s.gain === undefined || (tree(s.gain, 1, 2, num) && num(s.gainFrom))) && (s.ate === undefined || (tree(s.ate, 1, 1, num) && num(s.ateFrom)))
            && !!s.line && s.line.step >= PANEL.STEP && Array.isArray(s.line.pts) && s.line.pts.length <= PANEL.POINTS && s.line.pts.every((p) => Array.isArray(p) && [1, 2].some((k) => p.length === k * s.party.split(',').length + 1) && p.every(num));
        const numbers = (l) => Array.isArray(l) && l.every(Number.isFinite), splitFits = (x) => !!x && num(x.total) && x.own > 0 && Number.isFinite(x.base) && Array.isArray(x.parts) && x.parts.every((p) => p && numbers(p.steps)) && !!x.regen && numbers(x.regen.base) && Array.isArray(x.regen.parts) && x.regen.parts.every((p) => p && numbers(p.of));
        const named = (s) => Array.isArray(s.players) && s.players.length === s.party.split(',').length && s.players.every((p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string'));
        // A 0.15.x session's points have no credited part. It is spread from the session's own sums: a player who dealt damage gets their credited
        // total in proportion to their damage in each point, one who dealt none in proportion to the party's; the points still add up to the sums.
        // A session saved before 0.16.1 has no own part by ability (mine): it starts empty.
        const widen = (s) => {
            const ids = s.party.split(','), n = ids.length, got = (r, g) => Object.values((s.got[r] || {})[g] || {}).reduce((a, v) => a + v[0] + v[1], 0);
            const dealt = ids.map((id) => s.dealt[id] || 0), party = dealt.reduce((a, d) => a + d, 0);
            const cred = ids.map((id, i) => dealt[i] - ids.reduce((a, g) => a + (g === id ? 0 : got(id, g)), 0) + ids.reduce((a, r) => a + (r === id ? 0 : got(r, id)), 0));
            s.line.pts = s.line.pts.map((p) => {
                if (p.length !== n + 1) return p;
                const sum = p.slice(1).reduce((a, d) => a + d, 0);
                return [...p, ...p.slice(1).map((d, i) => Math.max(0, dealt[i] > 0 ? d * cred[i] / dealt[i] : party > 0 ? cred[i] * sum / party : d))];
            });
            if (!s.mine) s.mine = {};
            if (!s.under) s.under = {};
            if (!s.gain) { s.gain = {}; s.gainFrom = s.ms; }
            if (!s.ate) { s.ate = {}; s.ateFrom = s.ms; }
            if (!splitFits(s.split)) delete s.split;
            if (!named(s)) delete s.players;
            if (!Array.isArray(s.food)) s.food = [];
            return s;
        };
        const zeros = (f) => [0, ...f.players.flatMap(() => [0, 0])];
        const put = (to, key, v) => {
            const k = Array.isArray(to[key]) || Object.keys(to).length < PANEL.NAMES ? key : '', x = to[k];
            if (x) v.forEach((n, i) => { x[i] += n; }); else to[k] = v.slice();
        };
        const mix = (to, from) => { for (const [k, v] of Object.entries(from)) { if (Array.isArray(v)) put(to, k, v); else mix(to[k] || (to[k] = {}), v); } return to; };
        const idOf = (f, slot) => (f.players[slot] ? f.players[slot].id : '');
        // Gives what an older version left with nobody to the one member who has that ability, as an estimate. Not where another member gave it in this session too.
        function settle(s, f) {
            const ids = s.party.split(','), n = ids.length, sum = (o) => Object.values(o).reduce((a, v) => a + v[0] + v[1], 0);
            for (const [r, got] of Object.entries(s.got)) for (const [ability, v] of Object.entries(got[''] || {})) {
                const slot = credit.only(ability), id = slot < 0 ? null : f.players[slot].id;
                if (id === null || Object.values(s.got).some((g) => Object.entries(g).some(([k, list]) => k !== '' && k !== id && list[ability]))) continue;
                const v1 = v[0] + v[1], own = (s.dealt[r] || 0) - Object.entries(got).reduce((a, [k, list]) => a + (k === '' ? 0 : sum(list)), 0);
                delete got[''][ability]; if (!Object.keys(got['']).length) delete got[''];
                if (id === r) continue; // their own: it was in their own damage all along
                put(got[id] || (got[id] = {}), ability, [0, v1]);
                if (own > 0) for (const m of Object.values(s.mine[r] || {})) for (const k of [0, 1]) m[k] *= Math.max(0, 1 - v1 / own);
                const i = n + 1 + ids.indexOf(r), j = n + 1 + ids.indexOf(id), all = s.line.pts.reduce((a, p) => a + p[i], 0), part = all > 0 ? Math.min(1, v1 / all) : 0;
                for (const p of s.line.pts) { const d = p[i] * part; p[i] -= d; p[j] += d; }
            }
            s.named = 1;
        }
        const KEPT = ['by', 'foe', 'got', 'mine', 'gain', 'under', 'ate'];
        // Adds a fight to lists kept by player id ({ by, foe, got }); in a fight they are by place in the party.
        const merge = (to, f) => f.players.forEach((p, i) => {
            for (const k of KEPT) mix(to[k][p.id] || (to[k][p.id] = {}), k === 'got' ? Object.fromEntries(Object.entries(f.got[i]).map(([g, v]) => [idOf(f, g), v])) : f[k][i]);
        });
        const timeOf = (f, now) => (f.ms !== null ? f.ms : Math.max(0, Math.min(now, f.last + PANEL.IDLE_MS) - f.t0));
        const plus = (a, b) => a.map((v, k) => v + b[k]);
        function halve(l) { const old = l.pts; l.step *= 2; l.pts = []; for (let i = 0; i < old.length; i += 2) l.pts.push(old[i + 1] ? plus(old[i], old[i + 1]) : old[i]); }
        // The point of a fight's line that t falls in.
        function pointAt(f, t) {
            const l = f.line, at = () => Math.max(0, Math.floor((t - f.t0) / l.step));
            while (at() >= PANEL.POINTS) halve(l);
            while (l.pts.length <= at()) l.pts.push(zeros(f));
            return l.pts[at()];
        }
        const fightPoints = (f, ms) => Array.from({ length: Math.max(1, f.line.pts.length, Math.ceil(ms / f.line.step)) }, (_, i) => [Math.max(0, Math.min(f.line.step, ms - i * f.line.step)), ...(f.line.pts[i] || zeros(f)).slice(1)]);
        // The points of a fight put at the end of a session's line, whose players stand in the order of their ids.
        function addFight(l, f, ms) {
            const order = f.players.map((x, i) => [x.id, i]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]);
            for (const q of fightPoints(f, ms)) {
                const p = [q[0], ...order.map((i) => q[1 + i]), ...order.map((i) => q[1 + order.length + i])], n = l.pts.length;
                if (n && l.pts[n - 1][0] < l.step) l.pts[n - 1] = plus(l.pts[n - 1], p); else l.pts.push(p);
                if (l.pts.length > PANEL.POINTS) halve(l);
            }
        }
        // The fight under way put into the session, as long as it is so far.
        function into(s, f, ms) {
            s.ms += ms; if (!f.again) s.fights++; if (f.late) s.late = (s.late || 0) + 1; s.closed = f.battle; s.other += f.other; s.end = f.last;
            f.players.forEach((p, i) => { s.dealt[p.id] = (s.dealt[p.id] || 0) + f.dealt[i]; });
            merge(s, f);
            addFight(s.line, f, ms);
            s.players = f.players.map((p) => [p.id, p.name]); s.food = f.food;
        }
        function close(t) {
            cur.ms = timeOf(cur, t);
            if (session) { into(session, cur, cur.ms); if (selfId != null) deps.save(selfId, session); }
            last = cur; cur = null;
        }
        // The session is over: it takes the place of the one that ended before it.
        function end() {
            const s = session; session = null;
            if (!s || selfId == null || !(Object.values(s.dealt).reduce((a, d) => a + d, s.other) > 0)) return;
            if (!s.players) s.players = s.party.split(',').map((id) => [id, '?']);
            ended = { id: selfId, s };
            if (deps.saveLast) deps.saveLast(selfId, s);
        }
        function lastSession() {
            const id = deps.self ? deps.self() : selfId;
            if (id == null) return null;
            if (!ended || ended.id !== id) { const s = deps.loadLast ? deps.loadLast(id) : null; ended = { id, s: readable(s) && named(s) ? widen(s) : null }; }
            return ended.s;
        }
        const lateBy = (ms) => { if (ms > 0) cur.late = true; }; // its times were worked out, not read (createGameClock)
        const watch = {
            // split: createItemModel.outgoing, read before the gear of this start is
            start(msg, t, self, late, split) {
                if (cur) lateBy(late);
                const players = (msg.players || []).map((p, i) => ({ id: p.character && p.character.id != null ? String(p.character.id) : 'slot' + i, name: (p.character && p.character.name) || '?' }));
                const party = players.map((p) => p.id).sort().join(), place = deps.place(), each = () => players.map(() => ({}));
                const battle = msg.battleId != null && msg.combatStartTime ? msg.battleId + '|' + msg.combatStartTime : null;
                // Sent again: cur goes on, and its start moves by the part of the time away that does not count. Not after "New session" (session is null):
                // what was dealt before it stays out of the new one.
                if (cur && session && self === selfId && battle !== null && battle === cur.battle && players.every((p, i) => p.id === idOf(cur, i)) && players.length === cur.players.length) {
                    cur.t0 += Math.max(0, t - cur.last - PANEL.IDLE_MS); cur.last = t;
                    if (credit) credit.start(msg, t);
                    return;
                }
                if (cur && session && split) session.split = split;
                if (cur) close(t);
                if (!session || self !== selfId) { const s = self != null ? deps.load(self) : null; session = readable(s) ? widen(s) : null; }
                selfId = self;
                const run = msg.combatStartTime ? String(msg.combatStartTime) : null;
                if (session && !session.players) session.players = session.party === party ? players.map((p) => [p.id, p.name]) : undefined;
                if (session && (session.party !== party || (place && session.place && place !== session.place) || (!!run && !!session.run && run !== session.run && !(deps.manyStarts && deps.manyStarts(place || session.place)) && !!deps.auto && deps.auto()))) end();
                if (!session) session = { v: 1, party, place, ms: 0, fights: 0, other: 0, dealt: {}, by: {}, foe: {}, got: {}, mine: {}, gain: {}, gainFrom: 0, ate: {}, ateFrom: 0, food: [], under: {}, named: 1, line: { step: PANEL.STEP, pts: [] } };
                if (!session.place) session.place = place;
                if (run) session.run = run;
                const again = battle !== null && battle === session.closed;
                cur = { battle, again, t0: t, last: t, ms: null, players, foes: (msg.monsters || []).map((m) => m.hrid || '?'), dealt: players.map(() => 0), cred: players.map(() => 0), by: each(), foe: each(), got: each(), mine: each(), gain: each(), under: each(), ate: each(), self: players.findIndex((p) => p.id === String(self)), food: (((msg.players || []).find((p, i) => players[i].id === String(self)) || {}).combatConsumables || []).map((x) => x && x.itemHrid).filter(Boolean), line: { step: PANEL.STEP, pts: [] }, other: 0 };
                if (!credit) { const map = deps.abilities ? deps.abilities() : null; if (map) credit = createBuffCredit(map); }
                cur.credit = !!credit && players.length > 1;
                lateBy(late);
                if (credit) credit.start(msg, t);
                if (credit && !session.named) settle(session, cur);
            },
            cast(c) { if (cur && credit) credit.cast(c); },
            life(c) { if (cur && credit) credit.life(c); },
            hit(h) {
                if (!cur) return;
                if (!(h.slot >= 0 && h.slot < cur.dealt.length)) { cur.other += h.amount; return; }
                const source = h.source || '?', blow = !/:dot$/.test(source);
                const pt = pointAt(cur, h.t), n = cur.dealt.length, { parts, under } = credit ? credit.split(h) : { parts: [], under: [] };
                cur.dealt[h.slot] += h.amount; pt[h.slot + 1] += h.amount;
                let mine = h.amount;
                for (const p of parts) if (p.slot >= 0 && p.slot < n) { cur.cred[p.slot] += p.v; pt[n + 1 + p.slot] += p.v; mine -= p.v; }
                cur.cred[h.slot] += mine; pt[n + 1 + h.slot] += mine;
                // The hitter's own part of the hit, by ability: the hit less the teammates' parts, shown solid like the own part of a player's bar (the
                // uncertainty is carried by those parts). [exact, average (none since 0.16.1; kept for the format), damage]
                put(cur.mine[h.slot], source, [mine, 0, h.amount]);
                put(cur.by[h.slot], source, [h.amount, +blow, +(blow && h.hit), +(blow && h.hit && !!h.crit)]);
                if (h.amount) put(cur.foe[h.slot], cur.foes[h.monster] || '?', [h.amount]);
                if (h.amount && h.slot === cur.self) put(cur.under[h.slot], source.replace(/:dot$/, '') + '|' + under.join('+'), [h.amount]);
                for (const p of parts) put(cur.got[h.slot][p.slot] || (cur.got[h.slot][p.slot] = {}), p.ability, p.avg ? [0, p.v] : [p.v, 0]);
            },
            gain(g) { if (cur && cur.gain[g.slot]) put(cur.gain[g.slot], g.source, [g.hp, g.mp]); },
            eat(e) { if (cur && cur.ate[e.slot]) put(cur.ate[e.slot], e.item, [1]); },
            update(t, late) { if (cur) { cur.last = t; lateBy(late); } },
            stop() { if (cur) close(cur.last); }, // the fight under way goes into the session as far as it came
        };
        // What to show now, in raw numbers: span 'fight', 'session' or 'last' (the session that ended last); null while there is nothing to show yet (waiting for a fight to start).
        // id: the player whose details are wanted too. mode 'credited': each bar is the player's own damage plus what their buffs and debuffs added
        // to teammates, taken out of those teammates' bars (the sum of the bars stays the same); anything else: the damage dealt.
        function view(span, now, id, mode) {
            let ms, fights, other, dealt, all, line, f, places, gainMs, ateMs, late, food, past = null;
            const credited = mode === 'credited';
            const perPlayer = (sum) => {
                const ids = f.players.map((p) => p.id).sort();
                all = Object.fromEntries(KEPT.map((k) => [k, f.players.map((p) => sum[k][p.id] || {})]));
                all.got = all.got.map((g) => Object.fromEntries(Object.entries(g).map(([k, v]) => [f.players.findIndex((q) => q.id === k), v])));
                places = f.players.map((p) => ids.indexOf(p.id));
            };
            if (span === 'last') {
                const s = past = lastSession();
                if (!s) return null;
                f = { players: s.players.map(([id, name]) => ({ id, name })), credit: s.players.length > 1 };
                ms = s.ms; gainMs = ms - s.gainFrom; ateMs = ms - s.ateFrom; fights = s.fights; other = s.other; late = s.late || 0; food = s.food;
                dealt = f.players.map((p) => s.dealt[p.id] || 0);
                perPlayer(s);
                line = { step: s.line.step, pts: s.line.pts.slice() };
            } else if (span === 'session') {
                const s = session;
                f = cur;
                if (!f || !s) return null;
                const live = timeOf(f, now), sum = Object.fromEntries(KEPT.map((k) => [k, mix({}, s[k])]));
                ms = s.ms + live; gainMs = ms - s.gainFrom; ateMs = ms - s.ateFrom; food = f.food; fights = s.fights + (f.again ? 0 : 1); other = s.other + f.other; late = (s.late || 0) + (f.late ? 1 : 0);
                dealt = f.players.map((p, i) => (s.dealt[p.id] || 0) + f.dealt[i]);
                merge(sum, f);
                perPlayer(sum);
                line = { step: s.line.step, pts: s.line.pts.slice() }; addFight(line, f, live);
            } else {
                f = cur && last && now - cur.t0 < PANEL.NEXT_FIGHT_MS ? last : cur || last;
                if (!f) return null;
                ms = gainMs = ateMs = timeOf(f, now); food = f.food; fights = 1; late = f.late ? 1 : 0; other = f.other; dealt = f.dealt; all = f;
                line = { step: f.line.step, pts: fightPoints(f, ms) }; places = f.players.map((p, i) => i);
            }
            // A last point shorter than the others is shown with the one before it: alone, a single hit in its first moment would be a peak.
            const n = line.pts.length;
            if (n > 1 && line.pts[n - 1][0] < line.step) line.pts.splice(n - 2, 2, plus(line.pts[n - 2], line.pts[n - 1]));
            const total = dealt.reduce((a, d) => a + d, 0) + other, sec = Math.max(1, ms / 1000), share = (d) => (total > 0 ? d / total : 0);
            const got = all.got.map((g) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Object.values(v).reduce(plus, [0, 0])])));
            const rows = f.players.map((p, slot) => {
                const pieces = Object.entries(got[slot]).map(([g, v]) => ({ slot: Number(g), exact: v[0], avg: v[1] })).sort((a, b) => (a.slot < 0) - (b.slot < 0) || a.slot - b.slot);
                const gaveAvg = got.reduce((a, g) => a + (g[slot] ? g[slot][1] : 0), 0), gave = got.reduce((a, g) => a + (g[slot] ? g[slot][0] : 0), 0) + gaveAvg;
                return { slot, id: p.id, name: p.name, dealt: dealt[slot], rate: dealt[slot] / sec, share: share(dealt[slot]), own: dealt[slot] - pieces.reduce((a, x) => a + x.exact + x.avg, 0), pieces, gave, gaveAvg, gaveRate: gave / sec };
            });
            // A fight's point is the rate of its own stretch; a session's is the session's average so far (damage and time up to that point), so its last
            // point is the bar's rate and the names at the lines' ends come in the bars' order.
            // took: the parts of a player's damage that teammates' buffs added (the dealt view's pieces); hit: the damage dealt.
            rows.forEach((r) => { r.took = r.pieces; r.hit = r.dealt; });
            if (credited) for (const r of rows) {
                const given = rows.filter((t) => t.slot !== r.slot).flatMap((t) => t.took.filter((p) => p.slot === r.slot).map((p) => ({ slot: t.slot, exact: p.exact, avg: p.avg })));
                r.pieces = [...given, ...r.took.filter((p) => p.slot < 0)];
                r.dealt = r.own + r.pieces.reduce((a, p) => a + p.exact + p.avg, 0); r.rate = r.dealt / sec; r.share = share(r.dealt);
            }
            let at = 0;
            const run = places.map(() => 0), points = line.pts.map((p) => {
                at += p[0];
                const n = (p.length - 1) / 2, d = places.map((k) => p[(credited ? n : 0) + k + 1]);
                d.forEach((x, i) => { run[i] += x; });
                return { at, ms: p[0], dealt: d, rates: span !== 'fight' ? run.map((x) => x / Math.max(1, at / 1000)) : d.map((x) => x / Math.max(1, p[0] / 1000)) };
            });
            const slot = rows.findIndex((r) => r.id === id);
            return { ms, fights, late, ...(past ? { end: past.end, split: past.split || null } : {}), total, rate: total / sec, other, otherRate: other / sec, otherShare: share(other), credit: f.credit, rows, line: { step: line.step, points }, detail: slot < 0 ? null : { ...detailOf(slot, dealt[slot], sec, all, credited ? rows[slot] : null), under: Object.entries(all.under[slot]).map(([key, [d]]) => [key, d]), gain: Object.entries(all.gain[slot]).map(([key, [hp, mp]]) => ({ key, hp: hp / Math.max(1, gainMs / 1000), mp: mp / Math.max(1, gainMs / 1000) })), food, ate: Object.entries(all.ate[slot]).map(([item, [n]]) => ({ item, n, day: n * 864e5 / Math.max(1000, ateMs) })) } };
        }
        // One player's damage by ability, by enemy and per teammate's buff, each with the most first; every share is of that player's own bar.
        // c: the player's credited row, for the credited view: by ability, each ability's own damage plus what it added to teammates (the part of
        // the player's damage that teammates' buffs added is taken out of each ability in proportion to its damage), and the teammates list says
        // what this player's buffs added to each teammate. By enemy is the damage dealt in both views.
        function detailOf(slot, dealt, sec, all, c) {
            const most = (o, of, base) => Object.entries(o).map(([key, v]) => { const x = of(v); return { key, ...x, rate: x.dealt / sec, share: base > 0 ? x.dealt / base : 0 }; }).sort((a, b) => b.dealt - a.dealt || (a.key < b.key ? -1 : 1));
            const base = c ? c.dealt : dealt, byAb = {}, mine = (all.mine && all.mine[slot]) || {}, old = {};
            // Each ability's own part is kept hit by hit (mine): exact, or an average when a part taken out of the hit was one. Damage from before
            // 0.16.1 has none: the rest of the own part is spread over it in proportion, as an average unless nothing was taken out of it.
            let oldDealt = 0, mineSum = 0;
            for (const [k, [d]] of Object.entries(all.by[slot])) { const m = mine[k] || [0, 0, 0]; old[k] = Math.max(0, d - m[2]); oldDealt += old[k]; mineSum += m[0] + m[1]; }
            const oldOwn = c ? Math.max(0, dealt - c.took.filter((p) => p.slot >= 0).reduce((a, p) => a + p.exact + p.avg, 0) - mineSum) : oldDealt;
            const keep = oldDealt > 0 ? oldOwn / oldDealt : 1, sure = Math.abs(keep - 1) < 1e-9;
            for (const [k, [d, blows, landed, crits]] of Object.entries(all.by[slot])) {
                const m = mine[k] || [0, 0, 0];
                byAb[k] = !c ? [d, 0, blows, landed, crits] : sure ? [m[0] + old[k], m[1], blows, landed, crits] : [m[0], m[1] + old[k] * keep, blows, landed, crits];
            }
            if (c) all.got.forEach((g, t) => { if (t !== slot) for (const [k, [e, a]] of Object.entries(g[slot] || {})) { const x = byAb[k] || (byAb[k] = [0, 0, 0, 0, 0]); x[0] += e; x[1] += a; } });
            const by = most(byAb, ([exact, avg, blows, landed, crits]) => ({ dealt: exact + avg, exact, avg, blows, landed, crits }), base), sum = (k) => by.reduce((a, x) => a + x[k], 0);
            const mates = (c ? all.got.flatMap((g, t) => (t === slot ? [] : most(g[slot] || {}, ([exact, avg]) => ({ slot: t, dealt: exact + avg, exact, avg }), base)))
                : Object.entries(all.got[slot]).flatMap(([g, list]) => most(list, ([exact, avg]) => ({ slot: Number(g), dealt: exact + avg, exact, avg }), base))).filter((x) => x.dealt > 0);
            return { slot, credited: !!c, by, foes: most(all.foe[slot], ([d]) => ({ dealt: d }), dealt), mates: mates.sort((a, b) => (a.slot < 0) - (b.slot < 0) || b.dealt - a.dealt), blows: sum('blows'), landed: sum('landed'), crits: sum('crits') };
        }
        // The session ends with the fight under way as far as it came; the rest of that fight is in no session: the next start makes the new one.
        function newSession(now, split) {
            if (session && cur && now !== undefined) { if (split) session.split = split; into(session, cur, timeOf(cur, now)); }
            end(); if (selfId != null) deps.save(selfId, null);
        }
        function clear() { const id = deps.self ? deps.self() : selfId; session = null; cur = null; last = null; ended = null; if (selfId != null) deps.save(selfId, null); if (id != null && deps.saveLast) deps.saveLast(id, null); }
        // True while the clock of the fight under way still runs, so the figures change with no new message.
        const ticking = (now) => !!cur && now < cur.last + PANEL.IDLE_MS;
        return { watch, view, newSession, clear, ticking, hasLast: () => !!lastSession() };
    }
    // ================= Item lines: what an item would do to the player's damage (pure; no DOM) =================
    // The figure is the damage recorded in this zone (createDamageModel's session), moved source by source by what the damage formula says of the stats with
    // the item on over the stats now: sum over sources and enemy types of recorded damage x expected(with the item) / expected(gear it was recorded with).
    // So the order of casts, mana, and the teammates' auras stay as they really were; an item that changes the order of casts is not caught.
    // What works by chance or by stacks and is no plain stat is put in at its mean: Fury (stacks of a long run at that hit chance), Curse (stacks at the
    // recorded hits per enemy), Pierce and Mayhem (enemies reached), Finisher (half of the damage is dealt under half HP), Echo, Blaze.
    // Not in it: Task Damage, Overkill, thorns and retaliation, mana, Ripple.
    // Of an item the player wears, the share: the even split (createOrderSplit) of the player's own damage over everything that adds to it: each worn item, its
    // enhancement, each talisman, each buff of the player's. What is left with all of it off is the levels' part. The teammates' buffs are off in it: their part
    // is the one the damage panel counts hit by hit (createDamageModel), so the items, the rest and the teammates add up to the recorded damage.
    // A buff that runs out counts at the share of the fight starts it was on at. The split is kept per source and enemy type, so it only has to be worked out
    // again when the stats change, not when the damage does; it is done in the page's idle time.
    // A debuff of the player's own on the enemies is a part too. The recorded damage is kept apart by which of them were on the enemy (createDamageModel's under),
    // so the damage dealt with none on gives them nothing, and no mean strength is needed.
    // Regeneration is split the same way, over what adds to the HP and MP of one tick: the most HP or MP times the share of it that comes back.
    // Every battle start checks the gear: when the stats built from it are not the ones the game sent, no line is shown for that fight.
    const ITEMS = { WEIGH_FIGHTS: 20, SAVE_MS: 60000, FURY_MAX: 5, ECHO: 0.5, ORDERS: 480, UPTIME_STEP: 0.05, STATE_MIN: 0.005, SLICE_MS: 3 };
    // Buffs with no part in the damage.
    const NO_DAMAGE = /^(hp_regen|mp_regen|wisdom|rare_find|combat_drop_rate|combat_drop_quantity|max_hitpoints|max_manapoints|stamina_level|intelligence_level|life_steal|healing_amplify|threat|tenacity)$/;
    // The gear stats that heal, the player or the party: a swap that changes one of them also changes how often someone dies, which no figure here counts.
    const HEALS = ['bloom', 'healingAmplify', 'lifeSteal'];
    // Buffs with a part in the regeneration.
    const BODY = /^(hp_regen|mp_regen|max_hitpoints|max_manapoints|stamina_level|intelligence_level)$/;
    // The Blaze weapon effect, which the game's ability data does not list (the simulator's ability.js).
    const BLAZE = '/abilities/blaze', BLAZE_ACT = { abilityEffects: [{ targetType: 'allEnemies', effectType: '/ability_effect_types/damage', combatStyleHrid: '/combat_styles/magic', damageType: '/damage_types/fire', baseDamageRatio: 0.3 }] };
    // deps: client() = the game's data; worn() = the gear worn now (wornOf), null when not known; self() = the character id; view(now, id) = the damage of the
    // session (createDamageModel.view); ticking(now) = a fight is under way; place() as createDamageModel's; load(id) / save(id, state);
    // idle(fn) = call fn(deadline) when the page has nothing to do (requestIdleCallback); ready() = told when a split is done; ahead() = false: a split is only
    // worked out once it is asked for (share, breakdown), not at every change of the stats.
    function createItemModel(deps) {
        let stats = null, acts = null, credit = null, cur = null, prev = null, who = null, savedAt = 0, wanted = null, job = null, done = null, before = null /* the last split for other gear */, asked = false, uptime = {};
        function setup() {
            if (stats) return true;
            const c = deps.client();
            if (!c || !c.itemDetailMap || !c.abilityDetailMap || !c.enhancementLevelTotalBonusMultiplierTable) return false;
            acts = { ...c.abilityDetailMap, [BLAZE]: BLAZE_ACT }; stats = createStatModel(c); credit = createBuffCredit(acts);
            return true;
        }
        const damageOf = (hrid) => ((acts[hrid] && acts[hrid].abilityEffects) || []).find((e) => lastPart(e.effectType) === 'damage') || null;
        const readable = (s) => !!s && s.v === 1 && !!s.worn && Array.isArray(s.buffs) && !!s.levels && !!s.foes && Object.keys(s.foes).length > 0 && !!s.sums && Array.isArray(s.sums.by) && s.sums.sec > 0;
        function know(id) { if (id == null || id === who) return; who = id; cur = null; const s = deps.load(id); prev = readable(s) ? s : null; }
        // The recorded damage as it stands: by source and by enemy type, over so many seconds.
        function sumsOf(now) {
            const v = deps.view(now, String(who)), d = v && v.detail, row = d && v.rows[d.slot];
            if (!d || !d.by.some((x) => x.dealt > 0)) return null;
            return { own: row.dealt > 0 ? row.own / row.dealt : 1, by: d.by.map((x) => [x.key, x.dealt]), foes: d.foes.map((x) => [x.key, x.dealt]), under: d.under || [], landed: d.landed, fights: v.fights, sec: Math.max(1, v.ms / 1000) };
        }
        function keep(t) { const s = cur && cur.fits ? sumsOf(t) : null; if (s) prev = { ...cur, sums: s }; return !!s; }
        const watch = {
            // Told before the damage model hears of the same start: its sums are still those of the fights before.
            start(msg, t, self) {
                if (self == null || !setup()) return;
                know(self);
                const slot = (msg.players || []).findIndex((x) => x.character && String(x.character.id) === String(self)), p = (msg.players || [])[slot];
                if (!p || !p.combatDetails || !p.combatDetails.combatStats) return;
                const place = deps.place(), party = msg.players.map((x) => x.character && x.character.id).sort().join();
                if (keep(t) && (t - savedAt >= ITEMS.SAVE_MS || cur.place !== place || cur.party !== party)) { savedAt = t; deps.save(self, prev); }
                const worn = deps.worn() || (prev && prev.worn), { levels, buffs } = stats.read(p);
                const fits = !!worn && !stats.differs(p.combatDetails, stats.totals(levels, buffs, stats.gear(worn)).combatDetails).length;
                if (!cur || cur.party !== party || (place && cur.place && cur.place !== place)) cur = { v: 1, party, place, foes: {}, fights: 0, enemies: 0, casts: {}, timed: {}, ms: 0 };
                if (cur.t0) cur.ms += Math.min(t, cur.last + PANEL.IDLE_MS) - cur.t0;
                Object.assign(cur, { place: cur.place || place, slot, t0: t, last: t, fits, worn, levels, buffs, abilities: (p.combatAbilities || []).filter(Boolean).map((a) => ({ abilityHrid: a.abilityHrid, level: a.level })) });
                cur.fights++;
                for (const { id, type, r, f } of buffs) if (credit.buff(id)) cur.timed[id] = { id, type, r, f, n: (cur.timed[id] ? cur.timed[id].n : 0) + 1 };
                for (const m of msg.monsters || []) if (m.hrid && m.combatDetails) { cur.enemies++; cur.foes[m.hrid] = { combatDetails: m.combatDetails, combatBuffMap: m.combatBuffMap || {}, maxHitpoints: m.maxHitpoints }; }
                const s = fits ? sumsOf(t) : null;
                if (s && (!deps.ahead || deps.ahead())) want({ ...cur, sums: s }, worn);
            },
            cast(c) { if (cur && c.side === 'p' && c.slot === cur.slot) cur.casts[c.ability] = (cur.casts[c.ability] || 0) + 1; },
            update(t) { if (cur) cur.last = t; },
        };
        // Everything the damage formula needs of a state with this gear on: each source's expected damage a second on each enemy type.
        function outlook(s, worn, buffs = s.buffs) {
            const g = stats.gear(worn), sum = (k) => g.sums[k] || 0, foes = Object.entries(s.foes), alive = Math.max(1, s.enemies / s.fights), many = Math.max(1, Math.round(alive)), up = (alive + 1) / 2;
            const begin = (list) => {
                const T = stats.totals(s.levels, list, g);
                credit.start({ players: [{ character: { id: 'me' }, combatAbilities: s.abilities, maxHitpoints: T.combatDetails.maxHitpoints, currentHitpoints: 1, ...T }], monsters: foes.map(([, m]) => ({ ...m, currentHitpoints: 1 })) }, s.t0);
                return T.combatDetails;
            };
            const mean = (source, monster, last) => {
                const at = (left) => credit.mean({ slot: 0, monster, source, t: s.t0, left, last });
                const full = at(foes[monster][1].maxHitpoints);
                return full && sum('finisher') > 0 ? { ...full, hit: (full.hit + at(0).hit) / 2 } : full;
            };
            // Fury stacks left over from the fight before are in the buffs sent: the mean takes their place.
            const calm = buffs.filter((b) => !/\/fury_/.test(b.id));
            let d = begin(calm);
            if (sum('fury') > 0) {
                const land = foes.reduce((a, _, i) => a + ((mean('auto', i) || { land: 1 }).land), 0) / foes.length, r = furyMean(land) * sum('fury');
                d = begin([...calm, ...['damage', 'accuracy'].map((type) => ({ id: '/buff_uniques/fury_' + type, type, r, f: 0 }))]);
            }
            const curse = sum('curse') > 0 ? 1 + sum('curse') * curseStacks(s.sums.landed / (s.sums.fights * alive)) : 1;
            const blazeOf = (i) => { if (!sum('blaze')) return 0; const m = mean(BLAZE, i); return sum('blaze') * up * m.hit * m.land / (1 + sum('abilityDamage')) * curse; }, blaze = foes.map((_, i) => { credit.expose(i, [], 0, s.t0); return blazeOf(i); });
            // debuffs: the abilities of the player's own whose debuffs are on the enemy
            const expected = (source, i, debuffs) => {
                credit.expose(i, debuffs, 0, s.t0);
                if (source === 'auto') {
                    const last = mean('auto', i, true), more = sum('pierce') || sum('mayhem');
                    if (!last) return null;
                    let v = last.hit * last.land;
                    if (more) { const m = mean('auto', i, false), q = m.land * sum('pierce') + (1 - m.land) * sum('mayhem'); v = 0; for (let a = 1; a <= many; a++) for (let k = 0; k < a; k++) v += Math.pow(q, k) * (k === a - 1 ? last : m).hit * m.land / many; }
                    return v * curse * 1e9 / d.attackInterval;
                }
                const e = damageOf(source), m = e && mean(source, i);
                return m ? ((/^all/i.test(String(e.targetType)) ? up : 1) * m.hit * m.land * curse * (1 + ITEMS.ECHO * sum('echo')) + blazeOf(i)) * m.pace : null;
            };
            return { expected, blaze };
        }
        // The share of the recorded damage dealt to each enemy type; all alike while few fights were seen.
        function weightsOf(s) {
            const names = Object.keys(s.foes), got = names.map((k) => (s.sums.foes.find((x) => x[0] === k) || [0, 0])[1]), all = got.reduce((a, x) => a + x, 0);
            return names.map((_, i) => (s.sums.fights >= ITEMS.WEIGH_FIGHTS && all > 0 ? got[i] / all : 1 / names.length));
        }
        // Of a source's recorded damage, the share dealt under each set of the player's own debuffs: [[abilities, share]]. Sets with next to no damage are left out.
        function statesOf(s, source) {
            const mine = new Set(s.abilities.map((a) => a.abilityHrid)), sets = new Map();
            for (const [key, v] of s.sums.under || []) {
                const cut = key.indexOf('|');
                if (cut < 0 || key.slice(0, cut) !== source) continue;
                const set = key.slice(cut + 1).split('+').filter((a) => mine.has(a)).join('+');
                sets.set(set, (sets.get(set) || 0) + v);
            }
            const all = [...sets.values()].reduce((a, v) => a + v, 0), kept = [...sets].filter(([, v]) => v > ITEMS.STATE_MIN * all), sum = kept.reduce((a, [, v]) => a + v, 0);
            return kept.length ? kept.map(([set, v]) => [set ? set.split('+') : [], v / sum]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)) : [[[], 1]];
        }
        // The recorded damage a second: by source, what no formula here says anything about (rest), and how often a cast comes that deals no damage by itself.
        function recorded(s) {
            const plain = (k) => k.replace(/:dot$/, ''), by = new Map();
            for (const [k, v] of s.sums.by) if (k === 'auto' || damageOf(plain(k))) by.set(plain(k), (by.get(plain(k)) || 0) + v / s.sums.sec);
            return {
                sources: [...by], rest: s.sums.by.filter(([k]) => k !== 'auto' && !acts[plain(k)]).reduce((a, [, v]) => a + v / s.sums.sec, 0),
                // Blaze also comes with the casts that deal no damage by themselves: those are counted, so their part is an absolute one.
                idle: Object.entries(s.casts).filter(([k]) => !damageOf(k)).reduce((a, [, n]) => a + n, 0) / Math.max(1, s.ms / 1000),
            };
        }
        // Damage a second with each of the given sets of gear.
        function damageWith(s, list) {
            const w = weightsOf(s), was = outlook(s, s.worn), { sources, rest, idle } = recorded(s);
            // was.expected is read before the next outlook: they share one formula, which holds the stats of its last start.
            const cells = new Map(sources.map(([k]) => [k, w.flatMap((y, i) => statesOf(s, k).map(([set, part]) => ({ i, set, w: y * part, base: was.expected(k, i, set) })))]));
            return list.map((worn) => {
                const to = outlook(s, worn);
                return sources.reduce((a, [k, v]) => a + v * cells.get(k).reduce((x, c) => x + c.w * (c.base > 0 ? to.expected(k, c.i, c.set) / c.base : 1), 0), rest) + idle * w.reduce((a, y, i) => a + y * to.blaze[i], 0);
            });
        }
        // The state a line is worked out against: this zone's once it has damage, else the last one saved.
        function against(now) {
            know(deps.self());
            if (!setup() || (cur && !cur.fits)) return null;
            const s = cur ? sumsOf(now) : null;
            if (!s) return prev ? { s: prev, live: false } : null;
            return { s: { ...cur, ms: Math.max(1, cur.ms + Math.min(now, cur.last + PANEL.IDLE_MS) - cur.t0), sums: s }, live: deps.ticking(now) };
        }
        // An item the player does not wear, put in the place of what is in its slot: { change (a fraction), rate (damage a second more), heals (it changes a stat of HEALS), instead, place, live }.
        // The time a player is dead and the casts are the recorded ones: change is that of the damage while alive.
        // null: nothing to say (no combat gear, worn already, no fight known, or gear that does not give the stats the game sent).
        function swap(hrid, level, now) {
            const a = against(now), slot = a && stats.slotOf(hrid);
            if (!slot) return null;
            const worn = deps.worn() || a.s.worn, { worn: next, instead } = wear(worn, slot, { hrid, level });
            if (instead.some((i) => i.hrid === hrid && i.level === level)) return null;
            const [had, has] = damageWith(a.s, [worn, next]);
            const [a0, a1] = [worn, next].map((w) => stats.gear(w).sums), heals = HEALS.some((k) => Math.abs((a1[k] || 0) - (a0[k] || 0)) > 1e-9);
            return had > 0 && isFinite(has) ? { change: has / had - 1, rate: has - had, heals, instead, place: a.s.place, live: a.live } : null;
        }
        // ---- the share of a worn item ----
        const wornKey = (worn) => JSON.stringify([worn.items, worn.talismans]);
        // The player's own buffs: those that do not run out as sent, those that do at the share of the fight starts they were on at. That share is only taken
        // anew once it moved by more than a step, or it would ask for a new split at nearly every fight.
        const forDamage = (b) => !NO_DAMAGE.test(b.type) && !/\/fury_/.test(b.id);
        function ownBuffs(s, use = forDamage) {
            const mine = new Set(s.abilities.map((a) => a.abilityHrid));
            return [...s.buffs.filter((b) => use(b) && !credit.buff(b.id)).map(({ id, type, r, f, drink, item }) => ({ id, type, r, f, drink, item })),
                ...Object.values(s.timed || {}).filter((b) => use(b) && !credit.buff(b.id).foe && mine.has(credit.buff(b.id).ability)).map((b) => { const now = b.n / s.fights; if (!(Math.abs(now - uptime[b.id]) <= ITEMS.UPTIME_STEP)) uptime[b.id] = now; const up = uptime[b.id]; return { id: b.id, type: b.type, r: b.r * up, f: b.f * up, drink: false, ability: credit.buff(b.id).ability }; })];
        }
        // Asks for the split of this state's damage with this gear on, unless it is there or under way. A split under way is finished first, except for other gear.
        function want(s, worn) {
            const buffs = ownBuffs(s), body = ownBuffs(s, (b) => BODY.test(b.type)), alive = s.enemies / s.fights, { sums } = stats.gear(worn), sources = [...new Set(['auto', ...s.abilities.map((a) => a.abilityHrid).filter(damageOf), ...recorded(s).sources.map(([k]) => k)])];
            const key = JSON.stringify([wornKey(worn), wornKey(s.worn), s.levels, buffs, body, s.abilities, sources.map((k) => [k, statesOf(s, k).map((x) => x[0])]), s.foes, sums.blaze || sums.pierce || sums.mayhem ? Math.round(alive) : 0, sums.curse ? Math.round(s.sums.landed / (s.sums.fights * Math.max(1, alive))) : 0]);
            if (done && done.key === key) { wanted = null; return; }
            wanted = { key, worn: wornKey(worn), make: () => ({ ...begin(s, worn, buffs, sources), body: beginBody(s, worn, body) }) };
            if (job && job.worn !== wanted.worn) job = null;
            if (!asked) { asked = true; deps.idle(work); }
        }
        // The parts and the formula of one split: numbers[c] = expected damage of one source on one enemy type under one set of the player's own debuffs over the expected one with the gear the damage was
        // recorded with; after those, per enemy type, the damage of Blaze on a cast.
        function begin(s, worn, buffs, sources) {
            const names = Object.keys(s.foes), full = outlook(s, s.worn, buffs);
            const cells = sources.flatMap((k) => names.flatMap((foe, i) => statesOf(s, k).map(([set]) => ({ k, foe, i, set, base: full.expected(k, i, set) })))).filter((c) => c.base > 0);
            const parts = [...worn.items.map((item) => ({ item, steps: item.level > 0 ? 2 : 1 })), ...worn.talismans.map((talisman) => ({ talisman, steps: 1 })), ...buffs.map((buff) => ({ buff, steps: 1 })), ...[...new Set(cells.flatMap((c) => c.set))].map((debuff) => ({ debuff, steps: 1 }))];
            const formula = (on) => {
                const o = { items: [], talismans: [] }, list = [], off = new Set(), had = new Map();
                parts.forEach((p, i) => { if (!on[i]) { if (p.debuff) off.add(p.debuff); return; } if (p.debuff) return; if (p.item) o.items.push(on[i] === p.steps ? p.item : { ...p.item, level: 0 }); else if (p.talisman) o.talismans.push(p.talisman); else list.push(p.buff); });
                const to = outlook(s, o, list);
                // with a debuff off, the damage under it is that of the set without it: worked out once
                const expected = (c) => { const set = off.size ? c.set.filter((a) => !off.has(a)) : c.set, key = c.k + c.i + set; if (!had.has(key)) had.set(key, to.expected(c.k, c.i, set) || 0); return had.get(key); };
                return [...cells.map((c) => expected(c) / c.base), ...to.blaze];
            };
            return { cells, names, parts, split: createOrderSplit(formula, parts.length, { steps: parts.map((p) => p.steps), even: true, rand: deps.rand }) };
        }
        // The same for one tick of the regeneration: [HP, MP]. Only what changes a tick is a part.
        function beginBody(s, worn, buffs) {
            const tick = (list) => { const { combatDetails: d } = stats.totals(s.levels, list.filter((p) => p.buff).map((p) => p.buff), stats.gear({ items: list.filter((p) => p.item).map((p) => p.item), talismans: list.filter((p) => p.talisman).map((p) => p.talisman) })); return [d.maxHitpoints * d.combatStats.hpRegenPer10, d.maxManapoints * d.combatStats.mpRegenPer10]; };
            const all = [...worn.items.map((item) => ({ item })), ...worn.talismans.map((talisman) => ({ talisman })), ...buffs.map((buff) => ({ buff }))], full = tick(all);
            const parts = all.filter((p) => { const without = tick(all.filter((q) => q !== p)); return full.some((x, k) => Math.abs(x - without[k]) > 1e-9 * x); });
            return { parts, full, split: createOrderSplit((on) => tick(parts.filter((_, i) => on[i])), parts.length, { even: true, rand: deps.rand }) };
        }
        function work(deadline) {
            asked = false;
            do {
                if (!job) { if (!wanted) return; const { key, worn, make } = wanted; wanted = null; job = { key, worn, ...make() }; job.todo = [job, job.body].filter((x) => x.parts.length).map((x) => x.split); }
                else if (job.todo.length) { if (job.todo[0].next() >= ITEMS.ORDERS) job.todo.shift(); }
                else {
                    if (done && done.worn !== job.worn) before = done;
                    done = job; job = null;
                    if (wanted && wanted.key === done.key) wanted = null;
                    if (deps.ready) deps.ready();
                }
            } while ((job || wanted) && deadline.timeRemaining() > ITEMS.SLICE_MS);
            if ((job || wanted) && !asked) { asked = true; deps.idle(work); }
        }
        // What the split says of the damage recorded: { total, parts: [{ item | talisman | buff | debuff, steps: damage a second of each step }] }, all in damage a second.
        // null while it is not worked out for this gear; one for the enemies and buffs of a moment ago stands until the next is done.
        // ask: false to only read a split that is there.
        function shares(s, worn, ask = true) {
            if (ask) want(s, worn);
            const split = [done, before].find((x) => x && x.worn === wornKey(worn));
            if (!split) return null;
            const { sources, rest, idle } = recorded(s), w = weightsOf(s), foes = Object.keys(s.foes), weight = (foe) => w[foes.indexOf(foe)] || 0, orders = ITEMS.ORDERS, factor = [];
            let total = rest;
            for (const [k, v] of sources) {
                const states = new Map(statesOf(s, k).map(([set, part]) => [String(set), part])), of = (c) => weight(c.foe) * (states.get(String(c.set)) || 0);
                const at = split.cells.map((c, i) => [c, i]).filter(([c]) => c.k === k), all = at.reduce((a, [c]) => a + of(c), 0);
                if (!(all > 0)) { total += v; continue; }
                for (const [c, i] of at) factor[i] = v * of(c) / all;
            }
            split.names.forEach((foe, i) => { factor[split.cells.length + i] = idle * weight(foe); });
            const sum = (list, by) => list.reduce((a, x, i) => a + x / by * (factor[i] || 0), 0), own = s.sums.own === undefined ? 1 : s.sums.own;
            const parts = split.parts.map(({ steps, ...p }, i) => ({ ...p, steps: split.split.sums[i].map((x) => own * sum(x, orders)) }));
            const none = own * sum(split.split.none, 1), mine = none + parts.reduce((a, p) => a + p.steps.reduce((x, y) => x + y, 0), 0);
            return { total: total + mine / own, own, base: none, parts, regen: regenOf(split.body) };
        }
        // The share of each part in the HP and the MP of a tick: { base: [HP, MP], parts: [{ item | talisman | buff, of: [HP, MP] }] }; the shares of each add up to 1.
        function regenOf({ parts, full, split }) {
            const part = (list, by) => list.map((x, k) => (full[k] > 0 ? x / by / full[k] : 0));
            return { base: part(split.none, 1), parts: parts.map((p, i) => ({ ...p, of: part(split.sums[i][0], ITEMS.ORDERS) })) };
        }
        // An item the player wears: { share (a fraction of the damage), rate (damage a second), place, live }, or { waits: true, place, live } while it is worked out.
        // null: nothing to say (not worn, no fight known, or gear that does not give the stats the game sent).
        function share(hrid, level, now) {
            const a = against(now), worn = a && (deps.worn() || a.s.worn), same = (i) => i.hrid === hrid && i.level === level;
            if (!worn || !worn.items.some(same)) return null;
            const r = shares(a.s, worn), at = { place: a.s.place, live: a.live };
            if (!r) return { waits: true, ...at };
            const rate = r.parts.find((p) => p.item && same(p.item)).steps.reduce((x, y) => x + y, 0);
            return r.total > 0 && isFinite(rate) ? { share: rate / r.total, rate, ...at } : null;
        }
        // All parts of the damage and of the regeneration at once (shares), with place and live as above; null when there is nothing to say, { waits: true } while it is worked out.
        function breakdown(now) {
            const a = against(now), worn = a && (deps.worn() || a.s.worn);
            return worn ? { ...(shares(a.s, worn) || { waits: true }), place: a.s.place, live: a.live } : null;
        }
        // The same of the damage so far with the gear of the last battle start, for the session to keep when it ends; the gear worn may be another by then. null when it was not worked out.
        function outgoing(now) {
            const s = setup() && cur && cur.fits ? sumsOf(now) : null;
            return s ? shares({ ...cur, ms: Math.max(1, cur.ms + Math.min(now, cur.last + PANEL.IDLE_MS) - cur.t0), sums: s }, cur.worn, false) : null;
        }
        return { watch, swap, share, breakdown, outgoing, clear() { cur = null; prev = null; wanted = null; job = null; done = null; before = null; uptime = {}; if (who != null) deps.save(who, null); } };
    }
    // The mean of Fury stacks at any hit chance, from a table filled as it is needed.
    const furyTable = [];
    function furyMean(land) {
        const x = Math.min(1, Math.max(0, land)) * 100, i = Math.floor(x), at = (k) => (furyTable[k] === undefined ? (furyTable[k] = furyStacks(k / 100)) : furyTable[k]);
        return x === i ? at(i) : at(i) + (at(i + 1) - at(i)) * (x - i);
    }
    // Fury: a hit adds a stack (FURY_MAX at most), a miss halves them; the mean over a long run. Curse: a hit adds one, the n-th hit on an enemy finds n - 1.
    function furyStacks(land) {
        let p = new Map([[0, 1]]), mean = 0;
        for (let k = 0; k < 60; k++) {
            const next = new Map(), put = (n, v) => { const x = Math.round(n * 256) / 256; next.set(x, (next.get(x) || 0) + v); };
            for (const [n, v] of p) { put(Math.min(ITEMS.FURY_MAX, n + 1), v * land); put(n / 2, v * (1 - land)); }
            p = next;
        }
        for (const [n, v] of p) mean += n * v;
        return mean;
    }
    function curseStacks(hits) { const n = Math.max(1, Math.round(hits)); let s = 0; for (let k = 0; k < n; k++) s += Math.min(CURSE.MAX, k); return s / n; }
    // The character's items after the game's own change list (items_updated, action_completed): one entry per hash, gone at count 0, as the game's page keeps them.
    function applyItemUpdates(items, updates) {
        const key = (i) => i.hash || i.itemLocationHrid + '::' + i.itemHrid + '::' + (i.enhancementLevel || 0), m = new Map((items || []).map((i) => [key(i), i]));
        for (const u of updates || []) {
            if (!u) continue;
            if (u.count === 0) { m.delete(key(u)); continue; }
            if (u.itemLocationHrid !== INVENTORY) for (const [k, i] of m) if (i.itemLocationHrid === u.itemLocationHrid && k !== key(u)) m.delete(k); // a slot holds one item
            m.set(key(u), u);
        }
        return [...m.values()];
    }

    // The rest of the character's setup after the game's own messages, laid over init_character_data (co) the way the game's page keeps it (its public client,
    // read 2026-12-31). Returns whether anything the export shows changed. A message without the field it is known for changes nothing.
    const SETUP_TYPES = ['combat_triggers_updated', 'all_combat_triggers_updated', 'action_type_consumable_slots_updated', 'abilities_updated', 'character_stats_updated', 'house_rooms_updated', 'achievements_updated', 'guild_updated', 'guild_buffs_updated', 'talismans_updated', 'character_updated'];
    function applySetupMessage(co, msg) {
        const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v), list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
        const take = (...keys) => { const got = keys.filter((k) => isMap(msg[k])); for (const k of got) co[k] = msg[k]; return got.length > 0; };
        switch (msg.type) {
            case 'combat_triggers_updated': {
                const food = msg.combatTriggerTypeHrid === '/combat_trigger_types/consumable', hrid = food ? msg.itemHrid : msg.abilityHrid, key = food ? 'consumableCombatTriggersMap' : 'abilityCombatTriggersMap';
                if (!hrid || msg.combatTriggers === undefined) return false;
                co[key] = { ...co[key], [hrid]: msg.combatTriggers || [] };
                return true;
            }
            case 'all_combat_triggers_updated': return take('consumableCombatTriggersMap', 'abilityCombatTriggersMap');
            case 'action_type_consumable_slots_updated': return take('actionTypeFoodSlotsMap', 'actionTypeDrinkSlotsMap');
            case 'house_rooms_updated': return take('characterHouseRoomMap');
            case 'guild_buffs_updated': if (msg.characterGuildBuffMap === undefined) return false; co.characterGuildBuffMap = msg.characterGuildBuffMap || {}; return true;
            case 'guild_updated': { // comes for much else too; the page takes no map (a guild left) as an empty one
                const was = JSON.stringify(co.guildBuildingLevelMap || {});
                co.guildBuildingLevelMap = msg.guildBuildingLevelMap || {};
                return JSON.stringify(co.guildBuildingLevelMap) !== was;
            }
            case 'character_stats_updated': {
                if (!isMap(msg.combatUnit)) return false;
                const was = co.combatUnit;
                co.combatUnit = msg.combatUnit.combatAbilities === undefined && was ? { ...msg.combatUnit, combatAbilities: was.combatAbilities } : msg.combatUnit;
                return true;
            }
            case 'achievements_updated': {
                const m = new Map(list(co.characterAchievements).map((a) => [a.achievementHrid, a]));
                let done = false;
                for (const a of list(msg.achievements)) { const was = m.get(a.achievementHrid); if (!!a.isCompleted !== !!(was && was.isCompleted)) done = true; m.set(a.achievementHrid, a); }
                co.characterAchievements = [...m.values()];
                return done;
            }
            case 'talismans_updated': {
                if (!Array.isArray(co.characterTalismans)) return false;
                const m = new Map(list(co.characterTalismans).map((x) => [x.id, x]));
                for (const x of list(msg.endCharacterTalismans)) if (x.id != null) m.set(x.id, x);
                for (const id of Array.isArray(msg.deletedTalismanIds) ? msg.deletedTalismanIds : []) m.delete(id);
                co.characterTalismans = [...m.values()];
                return true;
            }
            case 'character_updated': {
                if (!isMap(msg.character) || !co.character || msg.character.id !== co.character.id) return false;
                const was = co.character.name;
                co.character = msg.character;
                return co.character.name !== was;
            }
            case 'abilities_updated': case 'action_completed': return applyAbilities(co, list(msg.endCharacterAbilities).filter((a) => a.abilityHrid));
        }
        return false;
    }
    // A learned ability has its slot (slotNumber, 0 when not equipped), so the equipped ones (combatUnit.combatAbilities, what the export reads) follow at once.
    // Where the slots of those equipped now are not known, only their levels follow. More experience alone is no change.
    function applyAbilities(co, updates) {
        if (!updates.length) return false;
        const m = new Map((co.characterAbilities || []).filter(Boolean).map((a) => [a.abilityHrid, a])), worn = ((co.combatUnit && co.combatUnit.combatAbilities) || []).filter((a) => a && a.abilityHrid);
        const slotsKnown = worn.every((a) => m.has(a.abilityHrid) && m.get(a.abilityHrid).slotNumber > 0);
        let changed = false;
        for (const u of updates) { const was = m.get(u.abilityHrid) || {}; if (u.level !== was.level || (u.slotNumber || 0) !== (was.slotNumber || 0)) changed = true; m.set(u.abilityHrid, u); }
        co.characterAbilities = [...m.values()];
        if (!changed) return false;
        const now = slotsKnown ? co.characterAbilities.filter((a) => a.slotNumber > 0).sort((a, b) => a.slotNumber - b.slotNumber) : worn.map((a) => m.get(a.abilityHrid) || a);
        co.combatUnit = { ...co.combatUnit, combatAbilities: now.map((a) => ({ abilityHrid: a.abilityHrid, level: a.level || 1 })) };
        return true;
    }
    // The own setup a fight is fought with, as a comparable text: what buildExport gives, without what a battle start shows by itself (the levels; the talisman
    // power, which follows from the rest) and without the triggers of what is not equipped. No client data: reading it is slow, and the text only has to be the same for the same setup.
    function setupKey(co, tal) {
        const e = buildExport(co, null, { ...defaultToggles(), skillLevels: false, skillXp: false, gear: true, consumables: true, equippedAbilities: true, houseRooms: true, achievements: true, guildBuffs: true, learnedAbilities: false, inventory: false, talismanInventory: false, coin: false }, tal);
        const sorted = (o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)), trig = (h) => (h && Array.isArray(e.triggerMap[h]) ? e.triggerMap[h] : []).filter(Boolean).map((t) => [t.dependencyHrid, t.conditionHrid, t.comparatorHrid, t.value]);
        const eaten = (slots) => slots[COMBAT].map((x) => [x.itemHrid, trig(x.itemHrid)]);
        return JSON.stringify([
            e.player.equipment.map((i) => [i.itemLocationHrid, i.itemHrid, i.enhancementLevel]).sort((a, b) => (a[0] < b[0] ? -1 : 1)), e.talismans ? e.talismans.lines.map((l) => [l.modifier, l.grade]) : [],
            eaten(e.food), eaten(e.drinks), e.abilities.map((a) => [a.abilityHrid, a.level, trig(a.abilityHrid)]), sorted(e.houseRooms), sorted(e.achievements).filter((a) => a[1]).map((a) => a[0]), sorted(e.guildCombatBuffLevels),
        ]);
    }

    // Who helped whom, from what view() gives: a row per giver in party order, a cell per player with what the giver's buffs added to that player's damage
    // (null: nothing); on the giver's own place, the own damage. A last row (slot -1) holds the buffs of unknown origin, if any.
    function helpTable(v) {
        const row = (slot) => ({ slot, cells: v.rows.map((r) => (r.slot === slot ? { exact: r.own, avg: 0 } : r.took.find((p) => p.slot === slot) || null)) });
        return [...v.rows.map((r) => r.slot), ...(v.rows.some((r) => r.took.some((p) => p.slot < 0)) ? [-1] : [])].map(row);
    }
    // What a buff of the player's own is, for the view "Where it comes from": [kind, name]. rooms: the game's house rooms.
    function buffKind(b, rooms) {
        const id = lastPart(b.id), named = (s) => plainName(s).replace(/ Buff$/, '');
        if (b.drink) return ['drink', b.item || named(id)];
        if (id.startsWith('labyrinth_crate_')) return ['drink', null];
        if (id.startsWith('house_')) { const r = Object.values(rooms || {}).filter((x) => [...(x.actionBuffs || []), ...(x.globalBuffs || [])].some((y) => y.uniqueHrid === b.id)); return ['house', r.length === 1 ? r[0].name : named(id.slice(6))]; }
        if (/^achievement_|_buff$/.test(id)) return ['world', named(id)];
        return ['own', b.ability || b.id];
    }
    const lumped = (list, of) => { const m = new Map(); for (const x of list) { const had = m.get(x.key); if (had) for (const k of of) had[k] += x[k]; else m.set(x.key, x); } return [...m.values()].sort((a, b) => of.reduce((s, k) => s + b[k] - a[k], 0)); };
    // The lines of that view for the damage, from createItemModel.breakdown and the damage panel's list of teammates' buffs (view().detail.mates): the levels,
    // the item that brings the most and its enhancement, the rest of the gear, then the buffs by where they come from, each teammate's buff, and what no
    // formula splits. Together they are the recorded damage. { kind, key, rate, avg (the estimated part of it), list (what the line opens into) }.
    function sourceLines(b, mates, rooms) {
        const all = (p) => p.steps.reduce((x, y) => x + y, 0), gear = b.parts.filter((p) => p.item || p.talisman).map((p) => ({ kind: p.item ? 'item' : 'talisman', key: p.item ? p.item.slot : 'talisman' + p.talisman.slot, item: p.item, talisman: p.talisman, rate: all(p), steps: p.steps })).sort((x, y) => y.rate - x.rate);
        const top = gear.find((g) => g.item && g.rate > 0), rest = gear.filter((g) => g !== top), out = [{ kind: 'base', key: 'base', rate: b.base }];
        if (top) out.push({ ...top, bare: true, rate: top.steps[0] });
        if (top && top.steps.length > 1) out.push({ kind: 'plus', key: 'plus', item: top.item, rate: top.steps[1] });
        if (rest.length) out.push({ kind: 'gear', key: 'gear', rate: rest.reduce((a, g) => a + g.rate, 0), list: rest });
        const buffs = b.parts.filter((p) => p.buff || p.debuff).map((p) => { const [kind, name] = p.debuff ? ['own', p.debuff] : buffKind(p.buff, rooms); return { kind, key: kind + (name || ''), name, rate: all(p) }; }).filter((x) => Math.abs(x.rate) > 1e-6 * b.total);
        for (const kind of ['house', 'drink', 'world', 'own']) { const list = lumped(buffs.filter((x) => x.kind === kind), ['rate']); if (list.length) out.push({ kind, key: kind, rate: list.reduce((a, x) => a + x.rate, 0), list }); }
        for (const m of mates) out.push({ kind: 'mate', key: 'mate' + m.slot + m.key, slot: m.slot, ability: m.key, rate: m.rate, avg: m.dealt > 0 ? m.rate * m.avg / m.dealt : 0 });
        const left = b.total - out.reduce((a, x) => a + x.rate, 0);
        if (left > 0.0005 * b.total) out.push({ kind: 'rest', key: 'rest', rate: left });
        return out;
    }
    // A split kept with a session that ended, brought to the damage that session ended with: it was read at its last battle start, or for the gear before the last one.
    function keptSplit(split, row) {
        if (!split) return null;
        const k = (row.rate * (row.dealt > 0 ? row.own / row.dealt : 1)) / (split.total * split.own);
        return isFinite(k) ? { ...split, total: row.rate, base: split.base * k, parts: split.parts.map((p) => ({ ...p, steps: p.steps.map((x) => x * k) })) } : null;
    }
    // What one HP and one MP cost from the foods worn, the cheapest of them for each: { hp: { item, each } or null, mp }. items: the game's items; ask(item): null when not known.
    function foodPrices(foods, items, ask) {
        const best = (k) => foods.map((item) => { const d = items[item] && items[item].consumableDetail, n = d ? nz(d[k], 0) : 0, a = n > 0 ? ask(item) : null; return a > 0 ? { item, each: a / n } : null; }).filter(Boolean).sort((a, b) => a.each - b.each)[0] || null;
        return { hp: best('hitpointRestore'), mp: best('manapointRestore') };
    }
    // The same for the HP and MP gained a second, from view().detail.gain; regen: breakdown().regen, when it is there.
    // money: { ate: view().detail.ate, foods: foodPrices(), ask }, for a line's coin, a day: below 0 what the food eaten cost, above 0 what the HP and MP gained would have cost as the food
    // worn (an estimate); none where no price or no such food is known. Food that was eaten with nothing gained from it has a line too.
    function gainLines(gain, regen, rooms, money) {
        if (money) for (const { item } of money.ate) if (!gain.some((g) => g.key === 'food:' + item) && money.feeds(item)) gain = [...gain, { key: 'food:' + item, hp: 0, mp: 0 }];
        const lines = gainGroups(gain, regen, rooms), total = (l) => { const c = l.map((x) => x.coin).filter((x) => x !== undefined); return c.length ? c.reduce((a, x) => a + x, 0) : undefined; };
        const saved = (x) => total(['hp', 'mp'].filter((k) => money.foods[k] && Math.abs(x[k]) > 1e-9).map((k) => ({ coin: x[k] * 86400 * money.foods[k].each })));
        const spent = (x) => { const a = money.ate.find((e) => 'food:' + e.item === x.key), p = a ? money.ask(a.item) : null; return p > 0 ? -a.day * p : undefined; };
        if (money) for (const g of lines) { const of = g.kind === 'food' ? spent : g.kind === 'lost' ? () => undefined : saved; for (const x of g.list) x.coin = of(x); g.coin = g.kind === 'food' ? total(g.list) : of(g); }
        return lines;
    }
    function gainGroups(gain, regen, rooms) {
        const sum = (list, k) => list.reduce((a, x) => a + x[k], 0), group = (kind, list, inside) => (list.length ? [{ kind, key: kind, hp: sum(list, 'hp'), mp: sum(list, 'mp'), list: inside || [] }] : []), named = (l) => l.map((g) => ({ ...g, kind: 'gain' }));
        const of = (test) => gain.filter((g) => test(g.key)), back = of((k) => k === 'regen'), food = of((k) => k.startsWith('food:')), lost = of((k) => k === '?' || k === ''), heals = gain.filter((g) => ![...back, ...food, ...lost].includes(g));
        const hp = sum(back, 'hp'), mp = sum(back, 'mp'), split = regen && back.length ? [{ kind: 'base', key: 'base', hp: hp * regen.base[0], mp: mp * regen.base[1] }, ...lumped(regen.parts.map((p) => {
            const [kind, name] = p.buff ? buffKind(p.buff, rooms) : p.item ? ['item', p.item.slot] : ['talisman', p.talisman.slot];
            return { kind, key: kind + (name || ''), name, item: p.item, talisman: p.talisman, hp: hp * p.of[0], mp: mp * p.of[1] };
        }), ['hp', 'mp'])] : [];
        return [...group('regen', back, split), ...group('food', food, lumped(named(food), ['hp', 'mp'])), ...group('heals', heals, lumped(named(heals), ['hp', 'mp'])), ...group('lost', lost)];
    }
    // A sorted copy: most first; names from a to z; equal ones in party order.
    function sortDamageRows(rows, by) {
        const key = ['name', 'rate', 'share', 'gave'].includes(by) ? by : 'dealt';
        return rows.slice().sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) : b[key] - a[key]) || a.slot - b.slot);
    }
    // 12.3 k, 1.23 M (a narrow no-break space before the prefix).
    function compactNumber(v) {
        if (Math.round(v) < 1000) return String(Math.round(v));
        for (const [d, unit, digits] of [[1e3, 'k', 1], [1e6, 'M', 2]]) { const s = (v / d).toFixed(digits); if (Number(s) < 1000) return s + ' ' + unit; }
        return (v / 1e9).toFixed(2) + ' G';
    }
    // The distance of the marks on a scale up to max, at most n of them above 0: 1, 2 or 5 times a power of ten; and for a time, in seconds.
    function niceStep(max, n) { const p = Math.max(1, Math.pow(10, Math.floor(Math.log10(Math.max(1, max) / n)))); return [1, 2, 5, 10].map((k) => k * p).find((s) => max / s <= n) || 10 * p; }
    const TIME_STEPS = [1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 14400, 28800, 86400];
    function timeStep(sec, n) { return TIME_STEPS.find((s) => sec / s <= n) || 86400 * Math.ceil(sec / 86400 / n); }
    // '/abilities/rain_of_arrows' as 'Rain Of Arrows', for a name the game's data does not give.
    function plainName(hrid) { return String(hrid).split('/').pop().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '); }
    const PANEL_LABELS = {
        en: { title: 'Damage', party: 'Party', lateFight: 'Read late: its times and what buffs gave are estimated', lateFights: 'Fights read late: {n}. Their times and what buffs gave are estimated', lateTip: 'The game page stood still for a while and then read what it had missed all at once', fight: 'This fight', session: 'Session', last: 'Last session', ended: 'ended {t}', player: 'Player', rate: 'a second', share: 'share', gave: 'gave', other: 'Not attributed', waiting: 'Waiting for the next fight', fights: 'fights', oneFight: 'fight', fresh: 'New session', freshTip: 'Start the session over, from the next fight. This one stays as the last session', fold: 'Fold to the title', unfold: 'Unfold', sort: 'Order by this column', drag: 'Drag to move', total: 'Damage dealt: ', otherTip: 'Damage the game does not tie to one player', rateTip: 'Damage divided by the time of the fights and of the waits between them', gaveTip: "What this player's buffs added to teammates, a second", own: 'Own: ', added: 'Added by ', unknown: 'a buff of unknown origin', keyOwn: "Start of a bar: the player's own damage", keyMate: 'Other colours: added by that teammate', keyAvg: 'Striped and ≈: an estimate', keyGave: "Gave: what a player's buffs added to teammates", dealtView: 'Dealt', creditedView: 'Credited', dealtTip: 'Each bar: the damage the player dealt', creditedTip: "Each bar: the player's own damage plus what their buffs and debuffs added to teammates", keyCredit: "Credited: other colours are what the player's buffs and debuffs added to that teammate", addedTo: 'Added to ', toMates: 'Added to teammates', credTotal: 'Credited: ', over: 'Damage a second over time', overTip: 'Each point is the average of at least ', byAbility: 'by ability, damage a second', byEnemy: 'By enemy', byMates: 'Added by teammates', back: 'Back to the lines', pick: 'Click for the details', hitRate: 'Hit rate', hitTip: 'Blows on enemies that landed; damage over time is not counted', critRate: 'Crit rate', critTip: 'Crits among the blows that landed', auto: 'Auto attack', dot: 'over time', others: 'Others', grey: 'Origin not known', help: 'Who helped whom', fromTo: 'From ↓ to →', dealt: 'Damage dealt', helpNote: 'Outlined: own damage. All figures are a second.', lists: 'By ability', sources: 'Where it comes from', srcDamage: 'Damage a second: ', srcTip: 'The damage recorded this session, split evenly between all that adds to it', base: 'Base (levels)', plus: 'its +{n}', gear: 'Other gear ({n} items)', talisman: 'Talisman {n}', house: 'House rooms', drink: 'Coffee', crates: 'Labyrinth crates', world: 'Community, guild, achievements', ownBuffs: 'Own abilities', mate: "{p}'s {a}", rest: 'Not split', body: 'Health and mana', hps: 'Health: ', mps: 'Mana: ', coinDay: 'Coin a day', coinNote: "At the market's ask. Minus: the food eaten.", savedNote: '≈ +: what the same HP and MP would have cost as {f}.', noPrices: "The market's prices could not be read", ate: 'Eaten: {n} a day', gainTip: 'What was really gained: nothing counts while it is full', regen: 'Regeneration (every 10 s)', food: 'Food and drinks', heals: 'Heals and life steal', bloom: 'Bloom', lifeSteal: 'Life steal', manaLeech: 'Mana leech', ripple: 'Ripple', srcWaits: 'Working it out', srcNone: 'Not known: the gear this page knows does not give the stats the game sent', srcGone: 'It was not worked out while that session ran', srcNote: 'Average of the session: ' },
        pt: { title: 'Dano', party: 'Grupo', lateFight: 'Lida com atraso: os tempos e o que os buffs deram são estimativas', lateFights: 'Lutas lidas com atraso: {n}. Os tempos e o que os buffs deram são estimativas', lateTip: 'A página do jogo ficou parada por um tempo e depois leu de uma vez o que tinha perdido', fight: 'Esta luta', session: 'Sessão', last: 'Sessão anterior', ended: 'terminou {t}', player: 'Jogador', rate: 'por seg.', share: 'parte', gave: 'deu', other: 'Não atribuído', waiting: 'Esperando a próxima luta', fights: 'lutas', oneFight: 'luta', fresh: 'Nova sessão', freshTip: 'Recomeçar a sessão, a partir da próxima luta. Esta fica como a sessão anterior', fold: 'Recolher ao título', unfold: 'Abrir', sort: 'Ordenar por esta coluna', drag: 'Arraste para mover', total: 'Dano causado: ', otherTip: 'Dano que o jogo não liga a um só jogador', rateTip: 'Dano dividido pelo tempo das lutas e das esperas entre elas', gaveTip: 'O que os buffs deste jogador somaram aos colegas, por segundo', own: 'Próprio: ', added: 'Somado por ', unknown: 'um buff de origem desconhecida', keyOwn: 'Início da barra: dano do próprio jogador', keyMate: 'Outras cores: somado por esse colega', keyAvg: 'Listrado e ≈: uma estimativa', keyGave: 'Deu: o que os buffs do jogador somaram aos colegas', dealtView: 'Causado', creditedView: 'Creditado', dealtTip: 'Cada barra: o dano que o jogador causou', creditedTip: 'Cada barra: o dano próprio do jogador mais o que seus buffs e debuffs somaram aos colegas', keyCredit: 'Creditado: outras cores são o que os buffs e debuffs do jogador somaram a esse colega', addedTo: 'Somado a ', toMates: 'Somado aos colegas', credTotal: 'Creditado: ', over: 'Dano por segundo ao longo do tempo', overTip: 'Cada ponto é a média de pelo menos ', byAbility: 'por habilidade, dano por segundo', byEnemy: 'Por inimigo', byMates: 'Somado pelos colegas', back: 'Voltar às linhas', pick: 'Clique para ver os detalhes', hitRate: 'Taxa de acerto', hitTip: 'Golpes em inimigos que acertaram; dano ao longo do tempo não conta', critRate: 'Taxa de crítico', critTip: 'Críticos entre os golpes que acertaram', auto: 'Ataque automático', dot: 'contínuo', others: 'Outros', grey: 'Origem desconhecida', help: 'Quem ajudou quem', fromTo: 'De ↓ para →', dealt: 'Dano causado', helpNote: 'Com contorno: dano próprio. Todos os valores são por segundo.', lists: 'Por habilidade', sources: 'De onde vem', srcDamage: 'Dano por segundo: ', srcTip: 'O dano registrado nesta sessão, dividido por igual entre tudo o que soma a ele', base: 'Base (níveis)', plus: 'seu +{n}', gear: 'Outros itens ({n})', talisman: 'Talismã {n}', house: 'Cômodos da casa', drink: 'Café', crates: 'Caixas do labirinto', world: 'Comunidade, guilda, conquistas', ownBuffs: 'Habilidades próprias', mate: '{a} de {p}', rest: 'Não dividido', body: 'Vida e mana', hps: 'Vida: ', mps: 'Mana: ', coinDay: 'Moedas por dia', coinNote: 'Pelo preço de venda no mercado. Menos: a comida consumida.', savedNote: '≈ +: o que os mesmos HP e MP teriam custado em {f}.', noPrices: 'Não foi possível ler os preços do mercado', ate: 'Consumidos: {n} por dia', gainTip: 'O que foi de fato ganho: nada conta enquanto está cheio', regen: 'Regeneração (a cada 10 s)', food: 'Comida e bebida', heals: 'Curas e roubo de vida', bloom: 'Bloom', lifeSteal: 'Roubo de vida', manaLeech: 'Roubo de mana', ripple: 'Ripple', srcWaits: 'Calculando', srcNone: 'Não se sabe: o equipamento que esta página conhece não dá os atributos que o jogo enviou', srcGone: 'Não foi calculado enquanto essa sessão durou', srcNote: 'Média da sessão: ' },
        zh: { title: '伤害', party: '队伍', lateFight: '读取延迟：本场的时间与增益贡献为估算值', lateFights: '读取延迟的战斗：{n} 场，其时间与增益贡献为估算值', lateTip: '游戏页面停顿了一段时间，之后一次性读取了错过的内容', fight: '本场战斗', session: '本次统计', last: '上次统计', ended: '结束于 {t}', player: '玩家', rate: '每秒', share: '占比', gave: '贡献', other: '未归属', waiting: '等待下一场战斗', fights: '场战斗', oneFight: '场战斗', fresh: '重新统计', freshTip: '从下一场战斗起重新统计，当前统计保留为上次统计', fold: '收起到标题', unfold: '展开', sort: '按此列排序', drag: '拖动以移动', total: '造成伤害：', otherTip: '游戏数据无法归到某一位玩家的伤害', rateTip: '伤害除以战斗时间与战斗间等待时间之和', gaveTip: '该玩家的增益每秒为队友增加的伤害', own: '自身：', added: '增加自 ', unknown: '来源不明的增益', keyOwn: '条形开头：玩家自身的伤害', keyMate: '其他颜色：该队友增加的伤害', keyAvg: '条纹与 ≈：估算值', keyGave: '贡献：玩家的增益为队友增加的伤害', dealtView: '造成', creditedView: '归功', dealtTip: '每条：玩家造成的伤害', creditedTip: '每条：玩家自身伤害，加上其增益与减益为队友增加的伤害', keyCredit: '归功：其他颜色为该玩家的增益与减益为该队友增加的伤害', addedTo: '增加给 ', toMates: '为队友增加', credTotal: '归功伤害：', over: '每秒伤害走势', overTip: '每个点为平均值，时长至少 ', byAbility: '按技能，每秒伤害', byEnemy: '按敌人', byMates: '队友增加', back: '返回走势图', pick: '点击查看详情', hitRate: '命中率', hitTip: '对敌人的攻击中命中的比例；持续伤害不计', critRate: '暴击率', critTip: '命中的攻击中暴击的比例', auto: '自动攻击', dot: '持续伤害', others: '其他', grey: '来源不明', help: '谁帮助了谁', fromTo: '从 ↓ 到 →', dealt: '造成伤害', helpNote: '带边框：自身伤害。所有数字均为每秒。', lists: '按技能', sources: '伤害来源', srcDamage: '每秒伤害：', srcTip: '本次统计记录的伤害，在所有加成之间平均分摊', base: '基础（等级）', plus: '其 +{n}', gear: '其他装备（{n} 件）', talisman: '护符 {n}', house: '房屋', drink: '咖啡', crates: '迷宫补给箱', world: '社区、公会、成就', ownBuffs: '自身技能', mate: '{p}的{a}', rest: '未分摊', body: '生命与法力', hps: '生命：', mps: '法力：', coinDay: '每天金币', coinNote: '按市场卖价计算。负数：吃掉的食物。', savedNote: '≈ +：同样的 HP 与 MP 若来自{f}所需的花费。', noPrices: '无法读取市场价格', ate: '每天吃掉 {n} 个', gainTip: '实际获得的数值：已满时不计', regen: '恢复（每 10 秒）', food: '食物与饮料', heals: '治疗与吸血', bloom: '绽放', lifeSteal: '吸血', manaLeech: '吸取法力', ripple: '涟漪', srcWaits: '计算中', srcNone: '未知：本页所知的装备与游戏发送的属性不符', srcGone: '该次统计期间未完成计算', srcNote: '本次统计的平均值：' },
    };
    function panelLabels(lang) {
        const key = String(lang || '').toLowerCase().split('-')[0];
        return Object.prototype.hasOwnProperty.call(PANEL_LABELS, key) ? PANEL_LABELS[key] : PANEL_LABELS.en;
    }

    // ---- Helper sink ----
    // Hands the recorder's finished rows to a local helper (POST /v1/combat, docs/codebase/toolasha-loot-tracker.md, "Writing to disk").
    // It never touches the network itself: deps.post(body) -> Promise<{ok, status, text}> does, in the browser part. It only reads the recorder.
    // Queue and retry as the guild chat script; keys already handed over are remembered (deps.sent, deps.saveSent) so a reload does not resend.
    // An encounter is held back until SINK.DELAY later ones have closed: heal series credit a consume record up to 4 encounters late.
    // The note an export carries for healed.bySource (the game gives no source per heal, so one update's gain is never split).
    const HEALED_NOTE = "bloom: HP gained in updates of casts whose ability does not heal by itself. An ability that heals by itself (Quick Aid, Life Drain) holds all HP gained in its cast's update, the Bloom heal on that cast included.";
    const SINK = { DELAY: 4, BATCH_RECORDS: 64, BATCH_BYTES: 900 * 1024, MAX_QUEUE: 2000, MAX_SENT: 5000, RETRY_MIN_MS: 2000, RETRY_MAX_MS: 60000, LOST_MS: 300000, WINDOW_MS: 600000, IDLE_MS: 90000, FORMAT_VERSION: 1 };
    const encKey = (e) => 'enc:' + e.startedAt + ':' + e.battleId;
    const winKeyOf = (w) => 'win:' + w.startedAt + '#' + w.battles + '.' + w.buffEvents.length + (w.open ? '' : '.c');

    function createSink(deps) {
        const S = deps.recorder.state;
        // Which game server these rows come from: the body names it, and a test-server key carries the prefix 'test:' (the helper holds one copy per key,
        // so a test row and a live row with the same start time and battle id are never taken for each other). A live key stays as it was.
        const server = deps.server === 'test' ? 'test' : 'live';
        const pre = server === 'live' ? '' : server + ':';
        const st = {
            sent: new Set(deps.sent || []), order: (deps.sent || []).slice(), queued: new Set(), queue: [], maxRecords: SINK.BATCH_RECORDS,
            retryMs: SINK.RETRY_MIN_MS, flushing: false, pending: null, timerSet: false, idleSet: false, lastActivity: 0, sig: '', lastWin: new Map(),
            stats: { accepted: 0, duplicate: 0, rejected: 0, failed: 0, dropped: 0, lastStatus: null },
        };

        function add(key, type, data) {
            if (st.sent.has(key) || st.queued.has(key)) return;
            st.queued.add(key);
            st.queue.push({ key, type, data });
            if (st.queue.length > SINK.MAX_QUEUE) { st.queued.delete(st.queue.shift().key); st.stats.dropped++; }
        }

        // Only the own data is to go but the self slot is not known yet: nothing is queued or sent until it is.
        const held = () => !!deps.selfOnly() && !hasSelf(S);
        // The switch is read as a row goes out, not when it was queued: a row that waited in the queue when it was turned on is cut too.
        const outgoing = (r) => (!deps.selfOnly() || r.type === 'task' ? r : { ...r, data: r.type === 'encounter' ? pickSelfEnc(r.data) : pickSelfWin(r.data) });

        // Looks at the recorder and queues what is new. final: also the encounters still inside the delay and the open window.
        function scan(final) {
            if (!deps.enabled()) return;
            if (held()) return;
            const lastW = S.windows[S.windows.length - 1];
            const sig = [S.stats.closed, S.windows.length, lastW ? lastW.buffEvents.length + '.' + lastW.battles + (lastW.open ? 'o' : 'c') : '', S.quests.length, S.quests.length ? S.quests[S.quests.length - 1].t : ''].join('|');
            if (!final && sig === st.sig) return;
            st.sig = sig;
            const encs = S.encounters;
            for (let i = 0; i < encs.length; i++) {
                if (!final && encs.length - 1 - i < SINK.DELAY) break;
                add(pre + encKey(encs[i]), 'encounter', encs[i]);
            }
            for (const w of S.windows) {
                const key = pre + winKeyOf(w);
                if (st.sent.has(key) || st.queued.has(key)) continue;
                if (w.open && !final) {
                    const last = st.lastWin.get(w.startedAt);
                    if (last !== undefined && deps.now() - last < SINK.WINDOW_MS) continue;
                }
                st.lastWin.set(w.startedAt, deps.now());
                const data = plainWin(w);
                const g = S.groups && S.groups.get(w.startedAt);
                if (g) data.group = g; // the setup of that very window (recorder.setGroup)
                add(key, 'window', data);
            }
            for (const q of S.quests) add(pre + 'task:' + q.t, 'task', q);
        }

        function takeBatch() {
            const out = [];
            let bytes = 32;
            for (const q of st.queue) {
                const r = outgoing(q);
                const size = JSON.stringify(r).length + 1;
                if (out.length >= st.maxRecords || (out.length && bytes + size > SINK.BATCH_BYTES)) break;
                out.push(r);
                bytes += size;
            }
            return out;
        }

        // By key, not by position: the queue may have changed while the batch was out (a late answer, a drop at MAX_QUEUE, another tab's keys).
        function markSent(batch) {
            const done = new Set();
            for (const r of batch) {
                done.add(r.key);
                st.queued.delete(r.key);
                if (!st.sent.has(r.key)) { st.sent.add(r.key); st.order.push(r.key); }
            }
            st.queue = st.queue.filter((r) => !done.has(r.key));
            while (st.order.length > SINK.MAX_SENT) st.sent.delete(st.order.shift());
            if (deps.saveSent) adoptSent(deps.saveSent(st.order));
        }

        // Another game tab shares the sent list: keys it handed over count as sent here too, and are taken out of the queue.
        function adoptSent(keys) {
            if (!Array.isArray(keys)) return;
            for (const k of keys) if (!st.sent.has(k)) { st.sent.add(k); st.order.push(k); }
            while (st.order.length > SINK.MAX_SENT) st.sent.delete(st.order.shift());
            if (!st.queue.length) return;
            st.queue = st.queue.filter((r) => { if (!st.sent.has(r.key)) return true; st.queued.delete(r.key); return false; });
        }

        function countAnswer(res) {
            try { const b = JSON.parse(res.text); st.stats.accepted += b.accepted | 0; st.stats.duplicate += b.duplicate | 0; st.stats.rejected += b.rejected | 0; } catch { /* counts only */ }
        }

        // The watchdog gave up on a batch but its answer may still come (a background tab handles the watchdog and the answer at the same wake,
        // in either order). The batch stays pending: nothing is sent until its answer comes or SINK.LOST_MS passes; an ok answer marks its records
        // sent by key, even after that bound.
        function awaitLate(batch, late, startedAt) {
            const p = { batch };
            st.pending = p;
            deps.setTimer(() => {
                if (st.pending !== p) return;
                st.pending = null;
                st.stats.failed++;
                deps.log('send failed: no answer ' + SINK.LOST_MS + ' ms after the watchdog, queued=' + st.queue.length);
                scheduleRetry();
            }, SINK.LOST_MS);
            late.then((res) => {
                const mine = st.pending === p;
                if (mine) st.pending = null;
                if (res && res.ok) {
                    countAnswer(res);
                    markSent(batch);
                    deps.log('late answer counted: ' + batch.length + ' records marked sent, ' + (deps.now() - startedAt) + ' ms after the send' + (mine ? '' : ', after the bound'));
                    if (!mine) return;
                    st.retryMs = SINK.RETRY_MIN_MS;
                    if (st.queue.length) flush();
                    return;
                }
                if (!mine) return;
                st.stats.failed++;
                deps.log('send failed status=' + (res ? res.status : 'none') + ' (late) queued=' + st.queue.length);
                scheduleRetry();
            });
        }

        async function flush() {
            if (st.flushing || st.pending || !deps.enabled()) return;
            st.flushing = true;
            try {
                while (st.queue.length) {
                    if (deps.loadSent) adoptSent(deps.loadSent());
                    if (!st.queue.length || held()) break;
                    const batch = takeBatch();
                    let res;
                    const startedAt = deps.now();
                    try { res = await deps.post({ v: SINK.FORMAT_VERSION, server, records: batch }); } catch { res = { ok: false, status: 0 }; }
                    st.stats.lastStatus = res ? res.status : 0;
                    if (res && res.timedOut && res.late && typeof res.late.then === 'function') { awaitLate(batch, res.late, startedAt); return; }
                    if (res && res.ok) {
                        countAnswer(res);
                        markSent(batch);
                        st.retryMs = SINK.RETRY_MIN_MS;
                        continue;
                    }
                    if (res && (res.status === 413 || res.status === 400)) {
                        if (batch.length > 1) { st.maxRecords = Math.max(1, Math.floor(batch.length / 2)); continue; }
                        st.stats.rejected++; // a single record the helper refuses: not retried, still in the in-browser record
                        markSent(batch);
                        continue;
                    }
                    st.stats.failed++;
                    deps.log('send failed status=' + (res ? res.status : 'none') + ' queued=' + st.queue.length);
                    scheduleRetry();
                    return;
                }
            } finally {
                st.flushing = false;
            }
        }

        function scheduleRetry() {
            if (st.timerSet) return;
            st.timerSet = true;
            const wait = st.retryMs;
            st.retryMs = Math.min(st.retryMs * 2, SINK.RETRY_MAX_MS);
            deps.setTimer(() => { st.timerSet = false; flush(); }, wait);
        }

        // After a quiet stretch the rows still inside the delay go too.
        function armIdle() {
            if (st.idleSet) return;
            st.idleSet = true;
            deps.setTimer(() => {
                st.idleSet = false;
                if (deps.now() - st.lastActivity >= SINK.IDLE_MS) { scan(true); flush(); } else armIdle();
            }, SINK.IDLE_MS);
        }

        // Called after every message the recorder handled.
        function notify() {
            st.lastActivity = deps.now();
            scan(false);
            if (st.queue.length) flush();
            if (deps.enabled()) armIdle();
        }

        // Page closing: everything not yet queued goes into the queue and one send is tried.
        function finish() { scan(true); return flush(); }

        // Rows the storage cap took out (capRecorded): one this tab neither sent nor still holds in its queue is lost to the helper, and counts as dropped.
        // Nothing is owed while sending is off. A queued row stays queued: it can still go from memory.
        function noteDropped(dropped) {
            if (!deps.enabled()) return 0;
            const keys = [].concat(dropped.encounters.map((e) => pre + encKey(e)), dropped.windows.map((w) => pre + winKeyOf(w)), dropped.quests.map((q) => pre + 'task:' + q.t));
            let lost = 0;
            for (const k of keys) if (!st.sent.has(k) && !st.queued.has(k)) lost++;
            st.stats.dropped += lost;
            return lost;
        }

        return { notify, finish, flush, scan, noteDropped, state: st };
    }

    // The notice after a group copy or import: per slot what is missing, and how each gap can be filled.
    const KIND_LABEL = { skillLevels: 'levels', gear: 'gear', equippedAbilities: 'abilities', consumables: 'food and drinks', triggers: 'triggers', houseRooms: 'house rooms', achievements: 'achievements', guildBuffs: 'guild buffs' };
    const PROFILE_KINDS = ['skillLevels', 'gear', 'equippedAbilities', 'triggers', 'houseRooms', 'achievements', 'guildBuffs'];
    const GUILD_NOTE = { profile: ' (guild buffs from their profile)' };
    const listText = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
    // A member's profile age, and why an old one is old (buildGroupExport's seen and old). English only, as every notice of the Tracker.
    const OLD_LABEL = { beforeFight: 'before this fight began', abilities: 'abilities differ from this fight' };
    function ageText(ms) {
        const m = Math.floor(Math.max(0, ms) / 60000);
        if (m < 1) return 'just now';
        if (m < 60) return m + ' min ago';
        const h = Math.floor(m / 60);
        if (h < 24) return h + ' h ago';
        const d = Math.floor(h / 24);
        return d + (d === 1 ? ' day ago' : ' days ago');
    }
    const isOld = (s) => Array.isArray(s.old) && s.old.length > 0;
    // One slot's line: 'complete' only for a slot with nothing missing and a profile that is not old; an old one reads 'OLD profile'.
    function slotLine(s, now) {
        const age = Number.isFinite(s.seen) && Number.isFinite(now) ? ageText(now - s.seen) : null;
        const missing = s.missing.length ? 'missing ' + s.missing.map((k) => KIND_LABEL[k]).join(', ') : '';
        let body;
        if (isOld(s)) body = ['OLD profile' + (age ? ', opened ' + age : ''), listText(s.old.map((k) => OLD_LABEL[k] || k)), missing].filter(Boolean).join(', ');
        else body = [missing || 'complete', age ? 'profile opened ' + age : ''].filter(Boolean).join(', ');
        return 'slot ' + s.slot + (s.self ? ' (you)' : '') + ': ' + body + (GUILD_NOTE[s.guild] || '');
    }
    // now (ms): the time the ages are counted to; without it the lines carry no age.
    function groupNotice(what, slots, again, now) {
        const lines = slots.map((s) => slotLine(s, now));
        const oldSlots = slots.filter((s) => !s.self && isOld(s));
        const gaps = slots.some((s) => s.missing.length) || oldSlots.length > 0;
        const fromProfile = PROFILE_KINDS.filter((k) => slots.some((s) => !s.self && s.missing.includes(k)));
        const hints = [];
        if (oldSlots.length) hints.push('Open the profile of ' + listText(oldSlots.map((s) => (s.name ? s.name + ' (slot ' + s.slot + ')' : 'slot ' + s.slot))) + ' in the game' + again);
        if (fromProfile.length) hints.push('Open each member\'s profile in the game for ' + listText(fromProfile.map((k) => KIND_LABEL[k])) + again);
        const tail = slots.some((s) => s.missing.length) ? 'What is missing keeps its value in the simulator.' : '';
        return { lines, gaps, text: ('MWI Combat Tracker: ' + what + ' (' + slots.length + ' players). ' + lines.join('; ') + '. ' + hints.map((h) => h + '. ').join('') + tail).trim() };
    }


    // The label of the button this script adds to the simulator page, in the page's own language (the page sets <html lang> to pt-BR, zh or en).
    // "party" is the page's own word for it (locales/pt/common.json "grupo", locales/zh/common.json "队伍"); an unknown language gets English.
    const SIM_IMPORT_LABELS = {
        en: 'Import party from game (MWI Combat Tracker)',
        pt: 'Importar grupo do jogo (MWI Combat Tracker)',
        zh: '从游戏导入队伍 (MWI Combat Tracker)',
    };
    function simImportLabel(lang) {
        const key = String(lang || '').toLowerCase().split('-')[0];
        return Object.prototype.hasOwnProperty.call(SIM_IMPORT_LABELS, key) ? SIM_IMPORT_LABELS[key] : SIM_IMPORT_LABELS.en;
    }

    // A request whose callback never comes (the script manager lost it) would stop every later send for good: after ms with no callback
    // it counts as failed (status 0, timedOut) and the caller's retry takes over. start(done) issues the request.
    // A callback that comes after the watchdog (a background tab handles both at the same wake, in either order) resolves the result's
    // late promise with the real answer, so a caller that waits for it (the sink) can still count it; a caller that does not just ignores it.
    const REQUEST_WATCHDOG_MS = 30000;
    function guardRequest(start, ms, setTimer) {
        return new Promise((resolve) => {
            let settled = false, lateDone = null;
            const late = new Promise((r) => { lateDone = r; });
            const done = (r) => {
                if (!settled) { settled = true; resolve(r); return; }
                if (lateDone) { const f = lateDone; lateDone = null; f(r); }
            };
            setTimer(() => { if (!settled) { settled = true; resolve({ ok: false, status: 0, timedOut: true, late }); } else lateDone = null; }, ms);
            try { start(done); } catch { done({ ok: false, status: 0 }); }
        });
    }

    // ---- Several game tabs share one script storage ----
    // Every tab keeps its own copy in memory and saves it to the shared keys. A save that wrote the whole copy back made the last tab
    // to save overwrite what the others recorded. So a save reads the shared copy first and merges: rows by their own key (an encounter
    // by encKey, a window by its start, a task list by its time), the counters by what this tab added since it last loaded or saved,
    // the sent keys as a union. The tab's own memory (what the menu entries copy and count) is never changed by a save.
    function mergeRows(stored, mine, keyOf, timeOf, pick, cap) {
        const m = new Map();
        for (const r of Array.isArray(stored) ? stored : []) if (r && typeof r === 'object') m.set(keyOf(r), r);
        for (const r of mine) { const k = keyOf(r); m.set(k, m.has(k) ? pick(m.get(k), r) : r); }
        const out = [...m.values()].sort((a, b) => timeOf(a) - timeOf(b));
        return out.length > cap ? out.slice(out.length - cap) : out;
    }
    // A window grows while it is open, and only the tab that made it grows it: the copy that saw more battles, then more buffs, then later, is the newer.
    const newerWindow = (a, b) => {
        const rank = (w) => [w.battles || 0, (w.buffEvents || []).length, w.endedAt || 0];
        const ra = rank(a), rb = rank(b);
        for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i] ? a : b;
        return b;
    };
    // stored: the shared copy {encounters, windows, quests, stats} or null; mine: recorder.persistable(); base: this tab's stats when it last loaded or saved.
    function mergeRecorded(stored, mine, base) {
        const st = stored || {};
        const stats = { ...(st.stats || {}) };
        for (const [k, v] of Object.entries(mine.stats || {})) {
            if (typeof v !== 'number') { stats[k] = v; continue; }
            const b = base && typeof base[k] === 'number' ? base[k] : 0;
            stats[k] = (typeof stats[k] === 'number' ? stats[k] : 0) + Math.max(0, v - b);
        }
        return {
            encounters: mergeRows(st.encounters, mine.encounters, encKey, (e) => e.startedAt, (_o, n) => n, REC.MAX_ENCOUNTERS),
            windows: mergeRows(st.windows, mine.windows, (w) => 'w:' + w.startedAt, (w) => w.startedAt, newerWindow, REC.MAX_WINDOWS),
            quests: mergeRows(st.quests, mine.quests, (q) => 'q:' + q.t, (q) => q.t, (_o, n) => n, REC.MAX_QUESTLOG),
            stats,
        };
    }
    // The byte cap on what saveRecorded writes (REC.MAX_BYTES): the oldest rows, encounters, windows and task lines alike by their time, are dropped until
    // the two keys' text fits. d: { encounters, windows, quests, stats } as it would be stored. Returns the copy to store and the rows dropped.
    function capRecorded(d, maxBytes) {
        const dropped = { encounters: [], windows: [], quests: [] };
        const size = (x) => JSON.stringify(x).length;
        let total = size(d.encounters) + size({ windows: d.windows, quests: d.quests, stats: d.stats });
        if (total <= maxBytes) return { d, dropped };
        const rows = [].concat(d.encounters.map((r) => ['encounters', r.startedAt, r]), d.windows.map((r) => ['windows', r.startedAt, r]), d.quests.map((r) => ['quests', r.t, r]));
        rows.sort((a, b) => (Number(a[1]) || 0) - (Number(b[1]) || 0));
        const gone = new Set();
        for (const [kind, , r] of rows) {
            if (total <= maxBytes) break;
            gone.add(r);
            dropped[kind].push(r);
            total -= size(r) + 1; // the row and its comma
        }
        const keep = (a) => a.filter((r) => !gone.has(r));
        return { d: { encounters: keep(d.encounters), windows: keep(d.windows), quests: keep(d.quests), stats: d.stats }, dropped };
    }
    // The sent keys, oldest first: the shared list, then this tab's keys it lacks; the newest SINK.MAX_SENT stay.
    function mergeSent(stored, mine, max) {
        const seenKeys = new Set(), out = [];
        for (const k of [].concat(Array.isArray(stored) ? stored : [], mine || [])) if (typeof k === 'string' && !seenKeys.has(k)) { seenKeys.add(k); out.push(k); }
        return out.length > max ? out.slice(out.length - max) : out;
    }

    // The shared profiles (mwicsGroupState): the stored list and this tab's, one per player (same id, or same name), the newest by its own time first,
    // a tie keeps this tab's; the newest PROFILE_MAX stay. The party members are not merged: the last tab to save writes its own.
    function mergeProfiles(stored, mine) {
        const all = [].concat(Array.isArray(mine) ? mine : [], Array.isArray(stored) ? stored : []).filter((p) => p && typeof p === 'object');
        all.sort((a, b) => (Number(b.t) || 0) - (Number(a.t) || 0));
        const out = [];
        for (const p of all) if (!out.some((q) => (q.id != null && q.id === p.id) || (q.name && q.name === p.name))) out.push(p);
        return out.slice(0, PROFILE_MAX);
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { serverOf, serverKey, talismanLines, talismansForSim, talismanInventory, HEALED_NOTE, TRACE_FIELDS, mergeSnapIndex, snapLabel, SNAP_KEEP, mergeProfiles, mergeRecorded, capRecorded, mergeSent, encKey, PANEL, PANEL_LABELS, panelLabels, manyStarts, createDamageModel, createBuffCredit, createGameClock, CLOCK, CREDIT, sortDamageRows, compactNumber, niceStep, timeStep, plainName, helpTable, sourceLines, keptSplit, foodPrices, gainLines, createStatModel, wornOf, wear, createItemModel, ITEMS, furyStacks, furyMean, curseStacks, applyItemUpdates, applySetupMessage, SETUP_TYPES, setupKey, attributeBonuses, createOrderSplit, ATTR, createHitLog, unpackHits, filterHits, bytesToB64, b64ToBytes, buildExport, groupNotice, ageText, fightStartOf, abilityKey, selfGroup, buildGroupExport, checkGroupSnapshot, applyActionsUpdate, currentFight, groupWithSelection, applySelectionDom, SNAP_MAX_AGE_MS, trimBattle, trimProfile, PROFILE_MAX, KINDS, defaultToggles, createRecorder, createSink, SINK, gameData, REC, REC_TYPES, guardRequest, REQUEST_WATCHDOG_MS, simImportLabel, SIM_IMPORT_LABELS };
        return;
    }

    // ---- Browser side ----
    const page = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const TOGGLES_KEY = 'mwicsExporterToggles';
    let latest = null; // { characterObj, receivedAt }
    const seen = new WeakSet();
    // The game server this tab is on. The test server keeps its recording, sent keys, party state and snapshots under keys with a '.test' suffix, so
    // a live tab and a test tab share a script storage without mixing; the live keys are unchanged. The toggles, the helper address and the token are shared.
    const SERVER = serverOf(typeof location !== 'undefined' ? location.hostname : '');
    const RECORDER_KEY = 'mwicsRecorderToggles', REC_WIN_KEY = serverKey('mwicsRecorderWindows', SERVER), REC_ENC_KEY = serverKey('mwicsRecorderEncounters', SERVER);
    const TYPE_RE = /"type"\s*:\s*"([a-z_]+)"/;
    const SOCKET_CHARACTER_RE = /[?&]characterId=(\d+)/; // the game's socket address names the character the page plays
    function loadRecToggles() {
        const first = { recorder: true, selfOnly: false, damagePanel: true, itemLines: true, autoSession: true, autoReload: true };
        try { return { ...first, ...(JSON.parse(GM_getValue(RECORDER_KEY, '{}')) || {}) }; } catch { return first; }
    }
    let recToggles = loadRecToggles();
    // The talismans last seen, a key per character: { t, list (the game's own entries), belt }.
    const TALISMAN_PREFIX = serverKey('mwicsTalismans', SERVER) + '.';
    const recorder = createRecorder({
        clientData: () => clientData(), server: SERVER,
        loadTalismans: (id) => { try { return JSON.parse(GM_getValue(TALISMAN_PREFIX + id, 'null')); } catch { return null; } },
        saveTalismans: (id, v) => { try { GM_setValue(TALISMAN_PREFIX + id, JSON.stringify(v)); } catch (err) { console.error('[MWI Combat Tracker] could not save the talismans', err); } },
    });
    const VERSION = '0.18.0'; // keep equal to @version (a test checks it)
    const HELPER_URL_KEY = 'mwicsHelperUrl', HELPER_TOKEN_KEY = 'mwicsHelperToken', HELPER_MARK_KEY = 'mwicsHelperPaired', SENT_KEY = serverKey('mwicsSinkSent', SERVER), DEFAULT_HELPER_URL = 'http://127.0.0.1:47631';
    let helperToast = false;
    function helperUrl() { return String(GM_getValue(HELPER_URL_KEY, DEFAULT_HELPER_URL)).replace(/\/+$/, ''); }
    function helperToken() { return String(GM_getValue(HELPER_TOKEN_KEY, '')); }
    // Sending to the helper: the stored toggle when there is one; with none stored (a fresh install) it is on only when a helper token is held or this browser sent to a helper before (the mark below), so a fresh install without a helper starts off and asks
    // for nothing. A stored empty token is no sign of a helper: the menu entry answered with nothing leaves one.
    // A script manager takes a renamed script for a new one and gives it empty storage. So the game page's own storage keeps a mark that this browser sends to a helper (never the token: any script on the page can read it); a script that finds the mark is on and asks the helper for the token.
    function sendToHelperOn() { return recToggles.sendToHelper !== undefined ? recToggles.sendToHelper !== false : helperToken() !== '' || helperMarked(); }
    // Someone who uses the helper, or did: only they read anything about it in Status.
    function helperKnown() { return recToggles.sendToHelper === true || helperToken() !== '' || helperMarked(); }
    const WITHOUT_HELPER = ' Importing and the damage panel work without the helper. If you have none, turn off "Send to the helper" in Settings, in this script\'s menu.';
    function helperMarked() { try { return page.localStorage.getItem(HELPER_MARK_KEY) === '1'; } catch { return false; } }
    function markHelper() {
        try {
            if (!sendToHelperOn()) page.localStorage.removeItem(HELPER_MARK_KEY);
            else if (helperToken() !== '') page.localStorage.setItem(HELPER_MARK_KEY, '1');
        } catch { /* no page storage: a rename then needs the switch again */ }
    }
    function loadSent() { try { const a = JSON.parse(GM_getValue(SENT_KEY, '[]')); return Array.isArray(a) ? a : []; } catch { return []; } }
    // Stats of this tab's recorder as of its last load or save: a save adds only what the tab counted since (other tabs share the stored counters).
    let recBase = {};
    // The one request to the helper; every route goes through it. guardRequest makes a lost callback count as failed after REQUEST_WATCHDOG_MS.
    function helperCall(opts) {
        return guardRequest((done) => GM_xmlhttpRequest({
            ...opts,
            timeout: 10000,
            onload: (r) => done({ ok: r.status >= 200 && r.status < 300, status: r.status, text: r.responseText }),
            onerror: () => done({ ok: false, status: 0 }),
            ontimeout: () => done({ ok: false, status: 0 }),
        }), REQUEST_WATCHDOG_MS, (fn, ms) => setTimeout(fn, ms));
    }
    function helperRequest(body) {
        return helperCall({ method: 'POST', url: helperUrl() + '/v1/combat', headers: { 'X-MWI-Token': helperToken(), 'Content-Type': 'application/json' }, data: JSON.stringify(body) });
    }
    const sink = createSink({
        recorder,
        server: SERVER,
        enabled: () => !!recToggles.recorder && sendToHelperOn() && helperToken() !== '',
        selfOnly: () => !!recToggles.selfOnly,
        sent: loadSent(),
        loadSent,
        // Several game tabs share this list: the saved list is the union of the stored one and this tab's, and the union is handed back to the sink.
        saveSent: (keys) => { try { const merged = mergeSent(loadSent(), keys, SINK.MAX_SENT); GM_setValue(SENT_KEY, JSON.stringify(merged)); return merged; } catch (err) { console.error('[MWI Combat Tracker] could not save the sent keys', err); return undefined; } },
        post: async (body) => {
            const r = await helperRequest(body);
            if (!r.ok && !helperToast && document.body) { helperToast = true; toast('MWI Combat Tracker: helper not reachable or token wrong (status ' + r.status + '). Recorded data is kept and sending is retried.' + WITHOUT_HELPER, 15000); }
            return r;
        },
        now: () => Date.now(),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        log: (text) => console.debug('[MWI Combat Tracker] ' + new Date().toISOString() + ' ' + text),
    });
    // No paste: with no token the script asks the helper for it (GET /token; loopback and a script manager only, the helper refuses anything else).
    // The ask is made once per page load, and again at each backoff retry only while the token is still empty. The warning toast shows only when the ask failed.
    const NOTOKEN_TEXT = 'MWI Combat Tracker: the helper (the program that saves your recording to a file) does not answer, so nothing is sent to it. The recording stays in this browser.' + WITHOUT_HELPER;
    let tokenAsking = false, tokenRetryMs = SINK.RETRY_MIN_MS, tokenRetrySet = false, noTokenEl = null, noTokenWarned = false;
    function tokenRequest() {
        return helperCall({ method: 'GET', url: helperUrl() + '/token' });
    }
    function warnNoToken() {
        if (noTokenWarned || !document.body) return;
        noTokenWarned = true;
        noTokenEl = toast(NOTOKEN_TEXT, 15000);
    }
    function clearNoTokenWarning() { if (noTokenEl) { try { noTokenEl.remove(); } catch { /* already gone */ } noTokenEl = null; } noTokenWarned = false; }
    async function askForToken() {
        if (tokenAsking || helperToken() !== '' || !recToggles.recorder || !sendToHelperOn()) return; // sending to the helper off: no ask, no warning, no retries
        tokenAsking = true;
        let got = '';
        try {
            const r = await tokenRequest();
            if (r.ok) { try { const t = JSON.parse(r.text).token; if (typeof t === 'string' && t.length > 0 && t.length <= 256 && !/\s/.test(t)) got = t; } catch { /* not a token */ } }
        } catch { /* stays empty */ }
        tokenAsking = false;
        if (got !== '' && helperToken() === '') {
            GM_setValue(HELPER_TOKEN_KEY, got);
            markHelper();
            helperToast = false;
            clearNoTokenWarning();
            sink.scan(true);
            sink.flush();
            return;
        }
        if (helperToken() !== '') { clearNoTokenWarning(); return; } // pasted by hand meanwhile
        warnNoToken();
        if (!tokenRetrySet) {
            tokenRetrySet = true;
            const wait = tokenRetryMs;
            tokenRetryMs = Math.min(tokenRetryMs * 2, SINK.RETRY_MAX_MS);
            setTimeout(() => { tokenRetrySet = false; askForToken(); }, wait);
        }
    }
    function loadRecorded() {
        try {
            const w = JSON.parse(GM_getValue(REC_WIN_KEY, 'null')), e = JSON.parse(GM_getValue(REC_ENC_KEY, 'null'));
            if (w) recorder.restore({ ...w, encounters: e || [] });
            recBase = { ...recorder.state.stats };
        } catch (err) { console.error('[MWI Combat Tracker] could not load the recorded data', err); }
    }
    function readRecorded() {
        try {
            const w = JSON.parse(GM_getValue(REC_WIN_KEY, 'null')), e = JSON.parse(GM_getValue(REC_ENC_KEY, 'null'));
            return w || e ? { ...(w || {}), encounters: e || [] } : null;
        } catch { return null; }
    }
    // A save merges into the shared copy (several game tabs share it), so no tab overwrites another's rows. replace: the Clear menu entry, which empties it.
    // Returns whether it was saved.
    function saveRecorded(replace) {
        try {
            const mine = recorder.persistable();
            const capped = capRecorded(replace ? mine : mergeRecorded(readRecorded(), mine, recBase), REC.MAX_BYTES), d = capped.d, dr = capped.dropped;
            if (dr.encounters.length + dr.windows.length + dr.quests.length) {
                const lost = sink.noteDropped(dr);
                recorder.forget(dr);
                console.warn('[MWI Combat Tracker] storage cap ' + REC.MAX_BYTES / 1048576 + ' MiB: dropped the oldest ' + dr.encounters.length + ' encounters, ' + dr.windows.length + ' windows, ' + dr.quests.length + ' task lines; ' + lost + ' never reached the helper');
            }
            GM_setValue(REC_ENC_KEY, JSON.stringify(d.encounters));
            GM_setValue(REC_WIN_KEY, JSON.stringify({ windows: d.windows, quests: d.quests, stats: d.stats }));
            recBase = { ...mine.stats };
            recorder.state.dirty = 0;
            return true;
        } catch (err) { console.error('[MWI Combat Tracker] could not save the recorded data', err); return false; }
    }
    function recordedSize() { try { return (GM_getValue(REC_ENC_KEY, '').length + GM_getValue(REC_WIN_KEY, '').length) / 1048576; } catch { return 0; } }

    // What the game showed about the party: the last battle start's members and the shared profiles seen (kept across reloads).
    const GROUP_KEY = serverKey('mwicsGroupState', SERVER);
    let grp = { members: [], profiles: [] };
    try { const g = JSON.parse(GM_getValue(GROUP_KEY, 'null')); if (g && Array.isArray(g.members) && Array.isArray(g.profiles)) grp = g; } catch { /* start empty */ }
    // Several game tabs share this key: the profiles saved are the stored ones merged with this tab's (mergeProfiles); this tab's own list in memory is not changed.
    function saveGroup() { try { let stored = null; try { stored = JSON.parse(GM_getValue(GROUP_KEY, 'null')); } catch { /* no stored copy */ } GM_setValue(GROUP_KEY, JSON.stringify({ ...grp, profiles: mergeProfiles(stored && stored.profiles, grp.profiles) })); } catch (err) { console.error('[MWI Combat Tracker] could not save the party data', err); } }
    // The game's own current actions and party, kept live from init_character_data, actions_updated, action_completed and party_updated.
    // actionsWhole: the list began with init_character_data. On a page whose script started late it holds only what changed since, so its first entry may be
    // an action still waiting in the queue: the recorder is not told a zone from it.
    // partyNewer: the party came after the last battle start, so it says who is in the group (groupRoster). A message without the field says nothing.
    let liveActions = null, livePartyInfo = null, actionsWhole = false, partyNewer = false;
    function noteParty(info) { livePartyInfo = info || null; partyNewer = info !== undefined; }
    function noteAction(obj) { const ea = obj && obj.endCharacterAction; if (ea && Array.isArray(liveActions)) liveActions = liveActions.map((a) => (a && a.id === ea.id ? ea : a)); }
    // The fight under way, told by the head of the queue and the party at its battle start: null once combat was stopped or changed, up to the next battle start.
    let fightAt = null;
    function fightKey() { const a = currentAction({ actions: liveActions, partyInfo: livePartyInfo }), head = Array.isArray(liveActions) && liveActions[0]; return JSON.stringify([head ? head.id : null, a.hrid, a.status]); }
    function checkFight() { if (fightAt !== null && fightAt !== fightKey()) fightAt = null; }
    function tellSetup(during) {
        if (!latest || !recToggles.recorder) return;
        try { recorder.setSetup(setupKey(latest.characterObj, recorder.state.tal), during); } catch (err) { console.error('[MWI Combat Tracker] ' + new Date().toISOString() + ' could not read the own setup', err); }
    }
    // The setup follows the game's own messages; before, all but the gear and the levels stayed those of the page's load. A page that has not seen
    // init_character_data has nothing to lay a change over, and says nothing.
    function noteSetupMsg(obj) {
        if (!latest || !applySetupMessage(latest.characterObj, obj)) return;
        publishSoon();
        tellSetup(fightAt !== null);
    }
    // One change in the game (a loadout) can send several messages. The snapshot waits until a whole wait of QUIET_MS brought no other one, at most ROUNDS waits,
    // so that the simulator page never reads a setup half old and half new. settling: the wait under way, 0 for none.
    const SETTLE = { QUIET_MS: 300, ROUNDS: 6 };
    let settling = 0, moreCame = false;
    function publishSoon() {
        if (settling) { moreCame = true; return; }
        settling = 1; moreCame = false;
        setTimeout(settle, SETTLE.QUIET_MS);
    }
    function settle() {
        if (moreCame && settling < SETTLE.ROUNDS) { settling++; moreCame = false; setTimeout(settle, SETTLE.QUIET_MS); return; }
        settling = 0;
        writeSnapshot();
    }
    // The worn gear and the inventory follow the game's own change lists. A change of a worn slot is published, and one of the Coin held,
    // which an import takes as it is then.
    function noteItems(obj) {
        const list = obj && obj.endCharacterItems;
        if (!latest || !Array.isArray(list) || !list.length) return;
        const coin = () => (latest.characterObj.characterItems || []).find((i) => i && i.itemLocationHrid === INVENTORY && i.itemHrid === COIN)?.count || 0, had = coin();
        latest.characterObj.characterItems = applyItemUpdates(latest.characterObj.characterItems, list);
        if (coin() !== had) publishSoon();
        if (list.some((i) => i && COMBAT_SLOTS.includes(i.itemLocationHrid))) { publishSoon(); tellSetup(fightAt !== null); }
    }
    // So do the skill levels; a new level of a combat skill is published.
    function noteSkills(obj) {
        const list = obj && obj.endCharacterSkills;
        if (!latest || !Array.isArray(list) || !list.length) return;
        const m = new Map((latest.characterObj.characterSkills || []).map((s) => [s.skillHrid, s]));
        let up = false;
        for (const u of list) {
            if (!u || !u.skillHrid) continue;
            const was = m.get(u.skillHrid) || {}, now = { ...was, ...u };
            if (now.level !== was.level && COMBAT_SKILLS.includes(lastPart(u.skillHrid))) up = true;
            m.set(u.skillHrid, now);
        }
        latest.characterObj.characterSkills = [...m.values()];
        if (up) publishSnapshot();
    }
    function noteFightMsg(type, obj) {
        if (type === 'party_updated') noteParty(obj && obj.partyInfo);
        else if (type === 'actions_updated') liveActions = applyActionsUpdate(liveActions, obj && obj.endCharacterActions);
        checkFight();
        publishSnapshot();
    }
    function noteBattle(obj) { const m = trimBattle(obj); if (m.length) { grp.members = m; partyNewer = false; grp.fightStart = fightStartOf(obj); saveGroup(); publishSnapshot(); } }
    function noteProfile(obj) {
        const p = trimProfile(obj);
        if (!p) return;
        grp.profiles = [p, ...grp.profiles.filter((q) => !((q.id != null && q.id === p.id) || (q.name && q.name === p.name)))].slice(0, PROFILE_MAX);
        saveGroup();
        publishSnapshot();
        recordGroup();
    }
    // The recorder's window takes the group export as it stands now (the clipboard copy's, with the profile ages), so its record names the setup of that fight.
    function recordGroup() {
        if (!recToggles.recorder) return;
        try {
            const r = buildGroup();
            const t = Date.now();
            recorder.setGroup(r ? { t, export: groupWithSelection(r, liveFight(t)), slots: r.slots } : null);
        } catch (err) { console.error('[MWI Combat Tracker] could not keep the party with the recorded window', err); }
    }
    // The latest group export for the simulator page (same build as the clipboard copy), rewritten when the party, a profile,
    // the character data or the toggles change.
    const SNAP_KEY = serverKey('mwicsGroupSnapshot', SERVER), SNAP_INDEX_KEY = serverKey('mwicsGroupSnapshotIndex', SERVER), SNAP_CHAR_PREFIX = serverKey('mwicsGroupSnapshot', SERVER) + '.';
    function readSnapIndex() {
        try { const a = JSON.parse(GM_getValue(SNAP_INDEX_KEY, '[]')); return Array.isArray(a) ? a.filter((e) => e && e.id != null).sort((x, y) => (Number(y.t) || 0) - (Number(x.t) || 0)) : []; } catch { return []; }
    }
    // Saves this character's snapshot under its own key and in the index (merged with the other tabs' entries); a character past the newest SNAP_KEEP is blanked.
    function saveCharSnapshot(character, snap, text) {
        if (!character || character.id == null) return;
        GM_setValue(SNAP_CHAR_PREFIX + character.id, text);
        const { index, dropped } = mergeSnapIndex(readSnapIndex(), { id: character.id, name: character.name, t: snap.t }, SNAP_KEEP);
        GM_setValue(SNAP_INDEX_KEY, JSON.stringify(index));
        for (const id of dropped) GM_setValue(SNAP_CHAR_PREFIX + id, '');
    }
    function buildGroup(ownExport) {
        if (!latest) return null;
        return buildGroupExport({ characterObj: latest.characterObj, clientObj: clientData(), toggles: loadToggles(), members: grp.members, partyInfo: partyNewer ? livePartyInfo : undefined, profiles: grp.profiles, fightStart: grp.fightStart, ownExport: !!ownExport, tal: recToggles.recorder ? recorder.state.tal : null });
    }
    function liveFight(now) { return currentFight({ actions: liveActions, partyInfo: livePartyInfo, clientObj: clientData(), now }); }
    function publishSnapshot() { if (!settling) writeSnapshot(); } // else settle() writes it, whole
    function writeSnapshot() {
        try {
            const r = buildGroup(true);
            if (r) {
                const now = Date.now();
                const fight = liveFight(now);
                const snap = { t: now, group: r.group, slots: r.slots, selected: r.slots.map((x) => x.slot), ...(fight ? { fight } : {}) }, text = JSON.stringify(snap);
                GM_setValue(SNAP_KEY, text);
                saveCharSnapshot(latest.characterObj && latest.characterObj.character, snap, text);
            }
        } catch (err) { console.error('[MWI Combat Tracker] could not publish the party for the simulator', err); }
    }

    function loadToggles() {
        try { return { ...defaultToggles(), ...(JSON.parse(GM_getValue(TOGGLES_KEY, '{}')) || {}) }; } catch { return defaultToggles(); }
    }
    function saveToggles(t) { GM_setValue(TOGGLES_KEY, JSON.stringify(t)); publishSnapshot(); }

    // Read-only hook, chained onto whatever getter is already there (Toolasha and MWITools hook the same getter and chain
    // the same way, so load order does not matter). It reads the message the page already received; it never sends.
    function hook() {
        const proto = page.MessageEvent.prototype;
        const desc = Object.getOwnPropertyDescriptor(proto, 'data');
        const previousGet = desc.get;
        desc.get = function mwicsExporterGet() {
            const message = previousGet.call(this);
            try {
                const socket = this.currentTarget;
                if (!seen.has(this) && typeof message === 'string' && socket && GAME_SOCKET_HOSTS.some((h) => String(socket.url || '').includes(h))) {
                    seen.add(this);
                    const m = TYPE_RE.exec(message.slice(0, 120));
                    const type = m ? m[1] : null;
                    noteMessage(type || (message.includes('"close_session"') ? 'close_session' : null), socket.url, Date.now());
                    if (type === 'init_character_data' || message.includes('"init_character_data"')) {
                        const obj = JSON.parse(message);
                        if (obj.type === 'init_character_data') { latest = { characterObj: obj, receivedAt: new Date() }; liveActions = Array.isArray(obj.characterActions) ? obj.characterActions.slice() : null; actionsWhole = !!liveActions; noteParty(obj.partyInfo); checkFight(); writeSnapshot(); if (recToggles.recorder) { recorder.handle(obj, Date.now()); tellSetup(fightAt !== null); recordGroup(); sink.notify(); } }
                    } else if (type === 'profile_shared') {
                        noteProfile(JSON.parse(message));
                    } else if (type === 'party_updated' || type === 'actions_updated') {
                        noteFightMsg(type, JSON.parse(message));
                    } else if (type === 'skills_updated') {
                        noteSkills(JSON.parse(message));
                    } else if (type && SETUP_TYPES.includes(type) && !REC_TYPES.includes(type)) {
                        noteSetupMsg(JSON.parse(message));
                    } else if (type && REC_TYPES.includes(type)) {
                        if (type === 'new_battle' || type === 'battle_updated') noteBattleMessage(Date.now());
                        if (type === 'new_battle') noteFightRead();
                        const obj = JSON.parse(message);
                        if (type === 'new_battle') noteBattle(obj);
                        if (type === 'action_completed') { noteAction(obj); noteSkills(obj); }
                        if (type === 'action_completed' || type === 'items_updated') noteItems(obj);
                        if (recToggles.recorder) {
                            const who = SOCKET_CHARACTER_RE.exec(String(socket.url));
                            if (who) recorder.setSelf(Number(who[1]));
                            if (type === 'new_battle') tellSetup(false);
                            if (type === 'new_battle') recorder.setZone(currentAction({ actions: actionsWhole ? liveActions : null, partyInfo: livePartyInfo }).hrid);
                            recorder.handle(obj, Date.now());
                            if (type === 'new_battle') recordGroup(); // after the recorder picked the window this battle belongs to
                            if (recorder.state.dirty >= 20) saveRecorded();
                            sink.notify();
                        }
                        if (type === 'new_battle') fightAt = fightKey();
                        else if (type !== 'battle_updated') noteSetupMsg(obj); // after the recorder, which keeps the talismans the export reads
                    }
                }
            } catch (e) {
                readFailed = true;
                console.error('[MWI Combat Tracker] ' + new Date().toISOString() + ' read failed', e);
            }
            return message;
        };
        Object.defineProperty(proto, 'data', desc);
    }

    // ---- The recording has stopped: a notice, and one reload of the page ----
    // Two cases, each with a notice that stays until its case is over (clearStop): 'unread', the fights cannot be read; 'silent', none comes.
    const STOP_TEXT = {
        unread: 'MWI Combat Tracker: the last fights could not be read, so they are not recorded, or only in part. What was recorded before is kept. Reload the game page to start the recorder again.',
        silent: 'MWI Combat Tracker: a fight is under way, but the game has sent nothing of it for 10 minutes, so nothing is recorded. The connection may be lost: reload the game page.',
    };
    const stopEl = { unread: null, silent: null };
    function clearStop(kind) {
        if (reload && reload.kind === kind) endCountdown();
        if (stopEl[kind]) { stopEl[kind].remove(); stopEl[kind] = null; }
    }
    function showStop(kind) { if (!stopEl[kind] && document.body) stopEl[kind] = toast(STOP_TEXT[kind], 0); }
    function raiseStop(kind, now) {
        if (reload) return;
        if (document.body && reloadDue(kind, now)) { clearStop(kind); startCountdown(kind, now); } else showStop(kind);
    }

    // A read that failed (the hook's catch) costs its fight. READ_FAIL_FIGHTS fights in a row that each had one, with the next beginning, is no single bad
    // message: the recording has stopped, until a fight is read whole again.
    const READ_FAIL_FIGHTS = 2;
    let readFailed = false, failedFights = 0;
    function noteFightRead() {
        failedFights = readFailed ? failedFights + 1 : 0;
        readFailed = false;
        if (!failedFights) clearStop('unread');
        else if (failedFights >= READ_FAIL_FIGHTS) raiseStop('unread', Date.now());
    }

    // A connection can go silent with the game page none the wiser: a fight is under way for the page, and no battle message comes. LIMIT_MS is authored:
    // the longest wait for the next fight in the recordings to 2026-12-26 is 253 s (168,602 fights).
    // LATE_MS: a look that comes later than this after the one before found a tab the browser or the computer had put to sleep; its messages wait too, so
    // the silence is counted from that look on. A tab in the background is looked at once a minute at the least.
    const SILENCE = { LIMIT_MS: 10 * 60000, LOOK_MS: 30000, LATE_MS: 150000 };
    let quietFrom = Date.now(), lastLook = quietFrom;
    function noteBattleMessage(now) { quietFrom = now; clearStop('silent'); }
    // The Labyrinth is left out: it has rooms with no fight, and up to 599 s between two fights in the recordings. A party's action at the head of the queue
    // while the party is not battling waits for the party.
    function battlesDue(now) {
        const f = recToggles.recorder ? liveFight(now) : null;
        return !!f && (f.kind === 'combat' || f.kind === 'dungeon') && !(f.source === 'action' && liveActions[0].partyID);
    }
    function woke(now) {
        quietFrom = now;
        if (reload && reload.kind === 'silent') clearStop('silent'); else if (reload) reload.left = RELOAD.WAIT_MS;
    }
    function lookForSilence(now) {
        const late = now - lastLook > SILENCE.LATE_MS;
        lastLook = now;
        if (!battlesDue(now)) noteBattleMessage(now);
        else if (late) woke(now);
        else if (now - quietFrom >= SILENCE.LIMIT_MS) raiseStop('silent', now);
    }

    // The reload: after a countdown the player can refuse, at most once in EVERY_MS per server and character (the time is kept in the script's storage, so it
    // outlives the reload; a refusal counts too). It must not take the game away from another window with the same character:
    // - sessionClosed: the server ended this page's session (close_session: a server stop or, inferred, another window). No reload until the game sends
    //   the character data again, which the page's own reconnect brings.
    // - A silent connection is reloaded only when nothing at all came for LIMIT_MS: a chat line or an answer to the page's ping (every 10 minutes) shows
    //   that the server still talks to this page, and that the missing fights have another cause.
    // Inside Kongregate's frame the game does not reload its page either.
    const RELOAD = { WAIT_MS: 30000, TICK_MS: 1000, EVERY_MS: 3600000 }, RELOAD_PREFIX = serverKey('mwicsReload', SERVER) + '.';
    const RELOAD_WHY = {
        unread: 'the last fights could not be read, so they are not recorded, or only in part.',
        silent: 'a fight is under way, but the game has sent nothing for 10 minutes, so nothing is recorded.',
    };
    let lastMessage = Date.now(), sessionClosed = false, socketCharacter = null, reload = null; // reload: the countdown on the page { kind, left, last, el, line, timer }
    function noteMessage(type, url, now) {
        lastMessage = now;
        const who = SOCKET_CHARACTER_RE.exec(String(url));
        if (who) socketCharacter = who[1];
        if (type === 'close_session') sessionClosed = true;
        else if (type === 'init_character_data') sessionClosed = false;
    }
    function reloadKey() { const c = latest && latest.characterObj.character; return RELOAD_PREFIX + (socketCharacter || (c && c.id) || 0); }
    function reloadDue(kind, now) {
        return !!recToggles.recorder && !!recToggles.autoReload && !sessionClosed && !page.kongregate
            && ![countedAt, Number(GM_getValue(reloadKey(), 0)) || 0].some((t) => Math.abs(now - t) < RELOAD.EVERY_MS) && (kind !== 'silent' || now - lastMessage >= SILENCE.LIMIT_MS);
    }
    // False when the storage does not keep it: with no count there is no reload, and countedAt keeps the countdown from starting over at each look.
    let countedAt = 0;
    function countReload(now) { countedAt = now; try { GM_setValue(reloadKey(), now); return Number(GM_getValue(reloadKey(), 0)) === now; } catch { return false; } }
    // Text in the game's chat box that is not sent. After a whisper the game leaves "/w <name> " there for the next one: that is no text.
    function chatDraft() {
        const box = document.querySelector('input[name="chat_message"], input[class*="Chat_chatInput__"]'), text = box ? String(box.value).trim() : '';
        return text !== '' && !/^\/w(\s+\S*)?$/.test(text);
    }
    function startCountdown(kind, now) {
        const el = toast('', 0), line = document.createElement('div'), no = document.createElement('button');
        el.style.cssText += ';display:flex;align-items:center;gap:16px;box-sizing:border-box;width:max-content;max-width:min(680px,calc(100vw - 24px))';
        no.textContent = 'Not now';
        no.style.cssText = 'flex:none;background:#2d2f36;color:#e6e6e6;border:1px solid #555;border-radius:4px;padding:6px 14px;font:inherit;cursor:pointer';
        no.addEventListener('click', () => { countReload(Date.now()); standDown(); });
        el.appendChild(line); el.appendChild(no);
        reload = { kind, left: RELOAD.WAIT_MS, last: now, el, line, timer: setInterval(tickCountdown, RELOAD.TICK_MS) };
        drawCountdown(null);
    }
    function drawCountdown(waits) {
        reload.line.textContent = 'MWI Combat Tracker: ' + RELOAD_WHY[reload.kind] + ' What was recorded before is kept. The page reloads by itself ' + (waits || 'in ' + Math.ceil(reload.left / 1000) + ' s') + '.';
    }
    function endCountdown() { clearInterval(reload.timer); reload.el.remove(); reload = null; }
    function standDown() { if (!reload) return; const kind = reload.kind; endCountdown(); showStop(kind); }
    function tickCountdown() {
        if (!reload) return;
        const now = Date.now(), gone = now - reload.last;
        reload.last = now;
        if (gone > SILENCE.LATE_MS) { woke(now); return; }
        if (!reloadDue(reload.kind, now)) { standDown(); return; }
        const waits = chatDraft() ? 'once your chat message is sent or cleared' : page.navigator && page.navigator.onLine === false ? 'once this computer is online again' : null;
        if (!waits) reload.left -= Math.max(0, gone);
        if (reload.left <= 0) reloadPage(now); else drawCountdown(waits);
    }
    // What the memory holds is saved first, the fight under way too; a save that fails keeps the page. The page's end (pagehide) sends it to the helper, and
    // the next load sends what did not get through.
    function reloadPage(now) {
        const kind = reload.kind;
        if (!countReload(now)) { standDown(); return; }
        try { recorder.stop(); if (damage) damage.watch.stop(); } catch (err) { console.error('[MWI Combat Tracker] ' + new Date(now).toISOString() + ' could not close the fight before the reload', err); }
        if (!saveRecorded()) { standDown(); return; }
        console.info('[MWI Combat Tracker] ' + new Date(now).toISOString() + ' the recording has stopped (' + kind + '): the page is reloaded');
        endCountdown();
        location.reload();
    }

    function clientData() {
        try { return page.localStorageUtil?.getInitClientData?.() || null; } catch { return null; }
    }

    // ms: how long it stays, 3.5 s when not given; 0: until it is removed.
    function toast(text, ms) {
        const el = document.createElement('div');
        el.textContent = text;
        el.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1e1f24;color:#e6e6e6;border:1px solid #444;border-radius:6px;padding:10px 16px;font:14px sans-serif;box-shadow:0 4px 16px #0008';
        document.body.appendChild(el);
        if (ms !== 0) setTimeout(() => el.remove(), ms || 3500);
        return el;
    }

    function copyExport() {
        if (!latest) { toast('MWI Combat Tracker: no character data yet. Reload the game page with the exporter on, then try again.'); return; }
        const json = JSON.stringify(buildExport(latest.characterObj, clientData(), loadToggles(), recToggles.recorder ? recorder.state.tal : null));
        GM_setClipboard(json, 'text');
        toast('MWI Combat Tracker: copied (character data from ' + latest.receivedAt.toLocaleTimeString() + ').');
    }

    // The party as the sim's "All players import" text; null (with a toast) when there is nothing to give.
    function groupResult() {
        if (!latest) { toast('MWI Combat Tracker: no character data yet. Reload the game page with the exporter on, then try again.'); return null; }
        const r = buildGroup();
        if (!r) { toast('MWI Combat Tracker: no party data yet. Start a battle (or reload the game page), then try again.'); return null; }
        return r;
    }
    function copyGroup() {
        const r = groupResult();
        if (!r) return;
        GM_setClipboard(JSON.stringify(groupWithSelection(r, liveFight(Date.now()))), 'text');
        reportGroup('group copied', r.slots, ', then copy again');
    }
    function reportGroup(what, slots, again) {
        const n = groupNotice(what, slots, again, Date.now());
        console.info('[MWI Combat Tracker] ' + what + '. ' + n.lines.join('; '));
        toast(n.text, n.gaps ? 12000 : 3500);
    }

    // ---- The simulator page: a button that imports the party the game tab left in storage ----
    function addSimButton() {
        if (document.getElementById('mwicsImportParty')) return true;
        const anchor = document.getElementById('buttonImportExport');
        // Its own row under the button row (a new column inside that row would widen it and push the Dark Mode toggle out of line).
        const row = anchor && anchor.closest ? anchor.closest('.row') : null;
        if (!row) return false;
        const wrap = document.createElement('div');
        wrap.className = 'row mt-2';
        const col = document.createElement('div');
        col.className = 'col-md-auto';
        const b = document.createElement('button');
        b.id = 'mwicsImportParty'; b.type = 'button'; b.className = 'btn btn-primary';
        b.textContent = simImportLabel(document.documentElement.lang);
        b.addEventListener('click', importPartyFromGame);
        col.appendChild(b);
        wrap.appendChild(col);
        // The character picker: shown only when the game tabs have left two or more characters; default the most recent save.
        pickCol = document.createElement('div');
        pickCol.className = 'col-md-auto';
        pickCol.style.display = 'none';
        picker = document.createElement('select');
        picker.id = 'mwicsPartyPicker'; picker.className = 'form-select'; picker.title = 'Which character\'s party to import (MWI Combat Tracker)';
        picker.style.width = 'auto';
        picker.addEventListener('focus', refreshPicker);
        picker.addEventListener('mousedown', refreshPicker);
        pickCol.appendChild(picker);
        wrap.appendChild(pickCol);
        row.insertAdjacentElement('afterend', wrap);
        refreshPicker();
        setInterval(refreshPicker, 5000);
        return true;
    }
    let picker = null, pickCol = null, pickSig = '';
    const clockText = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    function refreshPicker() {
        if (!picker) return;
        const list = readSnapIndex();
        if (list.length < 2) { pickCol.style.display = 'none'; pickSig = ''; return; }
        pickCol.style.display = '';
        const sig = JSON.stringify(list);
        if (sig === pickSig || (typeof document !== 'undefined' && document.activeElement === picker)) return; // unchanged, or the list is open
        pickSig = sig;
        const keep = picker.value && list.some((e) => String(e.id) === picker.value) ? picker.value : String(list[0].id);
        picker.innerHTML = '';
        for (const e of list) {
            const o = document.createElement('option');
            o.value = String(e.id);
            o.textContent = snapLabel(e, clockText);
            picker.appendChild(o);
        }
        picker.value = keep;
    }
    function importPartyFromGame() {
        refreshPicker();
        const chosen = picker && pickCol.style.display !== 'none' && picker.value ? picker.value : null; // a character picked; else the single snapshot, as before
        const c = checkGroupSnapshot(GM_getValue(chosen ? SNAP_CHAR_PREFIX + chosen : SNAP_KEY, ''), Date.now());
        if (!c.ok) { toast(c.message, 8000); return; }
        const input = document.getElementById('inputSetGroupCombatAll'), go = document.getElementById('buttonImportSet'), tab = document.getElementById('group-combat-tab');
        if (!input || !go || !tab) { toast('MWI Combat Tracker: this simulator page has no Group Combat import.', 8000); return; }
        tab.click();
        input.value = JSON.stringify(c.group);
        go.click();
        const applied = applySelectionDom(document, c);
        if (applied.skipped.length) console.info('[MWI Combat Tracker] left as it is (the page does not offer it): ' + applied.skipped.join(', '));
        reportGroup('party imported from the game tab (' + c.ageMin + ' min old)', c.slots, ', then press this button again');
    }
    function startSim() {
        const timer = setInterval(() => { if (addSimButton()) clearInterval(timer); }, 500);
        // The page changes <html lang> when its language buttons are pressed: the button follows (a check once a second, no DOM observer).
        setInterval(() => { const b = document.getElementById('mwicsImportParty'), t = simImportLabel(document.documentElement.lang); if (b && b.textContent !== t) b.textContent = t; }, 1000);
    }

    // The combat recording as one JSON text; null (with a toast) when there is nothing to give.
    function recordingJson() {
        if (!recorder.state.encounters.length) { toast('MWI Combat Tracker: nothing recorded yet. Fight for a few encounters first (the recorder needs a battle that starts after the page loaded).'); return null; }
        try { return JSON.stringify(recorder.exportData(!!recToggles.selfOnly)); } catch (e) { toast('MWI Combat Tracker: ' + e.message); return null; }
    }
    function copyRecording() {
        const json = recordingJson();
        if (json === null) return;
        GM_setClipboard(json, 'text');
        toast('MWI Combat Tracker: combat recording copied (' + recorder.state.encounters.length + ' encounters, ' + (json.length / 1048576).toFixed(2) + ' MB).');
    }
    // Same content as the copy, written to a downloaded file (no clipboard), for players without a helper.
    function saveRecording() {
        const json = recordingJson();
        if (json === null) return;
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'mwics-combat-recording-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        toast('MWI Combat Tracker: combat recording saved as a file (' + recorder.state.encounters.length + ' encounters, ' + (json.length / 1048576).toFixed(2) + ' MB).');
    }
    function clearRecording() {
        recorder.clear();
        clearDamage();
        saveRecorded(true);
        toast('MWI Combat Tracker: recorded combat data cleared (what the helper already wrote to disk stays).');
    }
    function setHelperToken() {
        const v = page.prompt('Only for the helper, the program that saves your recording to a file (without it, press Cancel). Paste the token it printed:', helperToken());
        if (v !== null && (v.trim() !== '' || helperToken() !== '')) { GM_setValue(HELPER_TOKEN_KEY, v.trim()); markHelper(); helperToast = false; if (v.trim() !== '') clearNoTokenWarning(); sink.scan(true); sink.flush(); }
    }
    function setHelperUrl() {
        const v = page.prompt('Only for the helper, the program that saves your recording to a file (without it, press Cancel). Its address:', helperUrl());
        if (v !== null && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(v.trim())) GM_setValue(HELPER_URL_KEY, v.trim());
    }
    function helperStatus() {
        const s = sink.state.stats, name = 'MWI Combat Tracker v' + VERSION + (SERVER === 'test' ? ' (test server)' : '') + ': ';
        const on = sendToHelperOn() && recToggles.recorder;
        if (!helperKnown()) { toast(name + (recToggles.recorder ? 'recording, in this browser only' : 'the combat recorder is off') + '. ' + recorder.state.encounters.length + ' encounters recorded, ' + recordedSize().toFixed(2) + ' MB saved.'); return; }
        toast(name + (on && helperToken() === '' ? 'no answer from the helper yet, nothing is sent' : on ? 'sending to the helper' : 'sending to the helper is off') + '. Written ' + s.accepted + ', already held ' + s.duplicate + ', rejected ' + s.rejected + ', queued ' + sink.state.queue.length + ', failed sends ' + s.failed + ', dropped ' + s.dropped + '.');
    }

    function openSettings() {
        document.getElementById('mwics-exporter-settings')?.remove();
        const toggles = loadToggles();
        const wrap = document.createElement('div');
        wrap.id = 'mwics-exporter-settings';
        wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000a;display:flex;align-items:center;justify-content:center';
        const box = document.createElement('div');
        box.style.cssText = 'background:#1e1f24;color:#e6e6e6;border:1px solid #444;border-radius:8px;padding:16px 20px;min-width:320px;font:14px sans-serif;color-scheme:dark';
        const title = document.createElement('div');
        title.textContent = 'MWI Combat Tracker v' + VERSION + (SERVER === 'test' ? ' (test server)' : '') + ': what to export';
        title.style.cssText = 'font-weight:bold;margin-bottom:10px';
        box.appendChild(title);
        for (const k of KINDS) {
            const row = document.createElement('label');
            row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:4px 0;cursor:pointer';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !!toggles[k.key];
            cb.addEventListener('change', () => { toggles[k.key] = cb.checked; saveToggles(toggles); });
            row.appendChild(cb);
            row.appendChild(document.createTextNode(k.label));
            box.appendChild(row);
        }
        const sep = document.createElement('div');
        sep.textContent = 'Combat recorder (loot, damage, healing, buffs; kept in this browser)';
        sep.style.cssText = 'font-weight:bold;margin:12px 0 4px';
        box.appendChild(sep);
        for (const [key, label] of [['recorder', 'Combat recorder'], ['sendToHelper', 'Send to the helper (a program on your own computer that saves the recording to a file; leave this off if you have none)'], ['selfOnly', 'Only my own data (leave the other party members out of the recording and of what is sent to the helper)'], ['damagePanel', 'Damage panel over the game during fights (needs the combat recorder; it shows the whole party and sends nothing)'], ['autoSession', 'Start a new session in the damage panel when combat was stopped and started again (the one before stays there as "Last session")'], ['itemLines', "On an item's tooltip, what it would do to your damage (needs the combat recorder)"], ['autoReload', 'Reload the game page by itself when the recording has stopped (needs the combat recorder; at most once an hour, after a countdown you can refuse)']]) {
            const row = document.createElement('label');
            row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:4px 0;cursor:pointer';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = key === 'sendToHelper' ? sendToHelperOn() : !!recToggles[key];
            cb.addEventListener('change', () => { recToggles[key] = cb.checked; GM_setValue(RECORDER_KEY, JSON.stringify(recToggles)); if (key === 'sendToHelper') markHelper(); if (key === 'sendToHelper' && cb.checked) { sink.scan(true); sink.flush(); askForToken(); } if (key === 'recorder' && cb.checked) askForToken(); if (key === 'recorder' || key === 'damagePanel' || key === 'itemLines') syncPanel(); });
            row.appendChild(cb);
            row.appendChild(document.createTextNode(label));
            box.appendChild(row);
        }
        const size = document.createElement('div');
        size.textContent = 'Recorded so far: ' + recorder.state.encounters.length + ' encounters, ' + recordedSize().toFixed(2) + ' MB saved.';
        size.style.cssText = 'opacity:.7;padding:4px 0';
        box.appendChild(size);
        const renamed = document.createElement('div');
        renamed.textContent = 'This script was called MWICS Exporter until version 0.5.0. If both are installed, keep this one and remove the old one (save its combat recording first if you want it: settings and recordings do not carry over).';
        renamed.style.cssText = 'opacity:.7;padding:8px 0 0;max-width:520px';
        box.appendChild(renamed);
        const close = document.createElement('button');
        close.textContent = 'Close';
        close.style.cssText = 'margin-top:12px;background:#2d2f36;color:#e6e6e6;border:1px solid #555;border-radius:4px;padding:6px 14px;cursor:pointer';
        close.addEventListener('click', () => wrap.remove());
        box.appendChild(close);
        wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
        wrap.appendChild(box);
        document.body.appendChild(wrap);
    }

    // ---- Live damage panel: the box over the game page (what it counts: createDamageModel) ----
    // Its own element at the end of the page with a shadow root: the game's styles do not reach it, its styles do not reach the game, and no game
    // element is read or changed. z-index 1200 keeps it under the game's own dialogs (1300) and tooltips (1500).
    // It only watches the recorder. Every entry point is guarded: an error turns the panel off until the page reloads or the switch is set again.
    const PANEL_KEY = 'mwicsDamagePanel', PANEL_SESSION_PREFIX = serverKey('mwicsDamageSession', SERVER) + '.', PANEL_LAST_PREFIX = serverKey('mwicsDamageLast', SERVER) + '.';
    const PANEL_CSS = `
:host{all:initial}*{box-sizing:border-box}
.panel{position:fixed;display:flex;flex-direction:column;width:470px;overflow:hidden;background:#161b23;color:#e4e8ee;border:1px solid #2a323e;border-radius:10px;box-shadow:0 14px 40px #000a;font:13px/1.4 "Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;color-scheme:dark}
.panel.folded{width:auto}.panel.narrow{width:auto;left:8px}.panel.narrow.folded{left:auto}
.hd{display:flex;align-items:center;gap:8px;flex:none;height:40px;padding:0 12px;background:#1c222c;white-space:nowrap;cursor:move;touch-action:none;user-select:none}
.panel.narrow .hd{cursor:default}.hd b{font-size:14px;font-weight:600}.sp{flex:1}.mu{color:#98a3b3}.panel .late{color:#e0a63a}
button{all:unset;box-sizing:border-box;cursor:pointer;color:#98a3b3}button:hover{color:#e4e8ee}button:focus-visible{outline:2px solid #5b9df0;outline-offset:1px;border-radius:3px}
.seg{display:inline-flex;border:1px solid #2a323e;border-radius:6px;overflow:hidden}.seg button{padding:3px 8px;font-size:12px}.seg .on{background:#2b3544;color:#e4e8ee}
.fold{width:20px;text-align:center;font-size:16px;line-height:20px}
.bd{padding:8px 12px 10px;border-top:1px solid #2a323e;overflow-x:hidden;overflow-y:auto;scrollbar-color:#3a4555 transparent;scrollbar-width:thin}
.row{display:grid;grid-template-columns:112px minmax(0,1fr) 70px 52px;gap:8px;align-items:center;padding:4px}.row>*{min-width:0}.r{text-align:right}
.credit .row{grid-template-columns:84px minmax(0,1fr) 58px 48px 70px}.row>.gv,.key{display:none}.credit .row>.gv{display:block}.credit .key{display:flex}
.row.h{font-size:12px;padding-bottom:2px}.row.h .on{color:#e4e8ee}.nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar{display:flex;height:18px;border-radius:4px;overflow:hidden;background:#0f131a}.bar i{display:block;flex:0 1 auto;min-width:0;height:100%}.bar i+i{border-left:1px solid #12161d}
.avg{background-image:repeating-linear-gradient(135deg,#0007 0 3px,transparent 3px 7px)}.key{flex-wrap:wrap;gap:2px 14px;font-size:12px;padding:6px 4px 0;color:#98a3b3}.key i{display:inline-block;width:20px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px;background-color:#8b97a8}
.ft{display:flex;justify-content:space-between;gap:12px;font-size:12px;padding:6px 4px 0;color:#98a3b3}.ft button{text-decoration:underline;text-underline-offset:2px}.wait{padding:10px 4px;color:#98a3b3}
.pick{cursor:pointer;border-radius:6px}.pick:hover{background:#1c232e}.pick.sel{background:#232c39}.pick:focus-visible{outline:2px solid #5b9df0;outline-offset:-2px}
.sh{display:flex;flex-wrap:wrap;gap:2px 14px;align-items:baseline;font-size:12px;color:#98a3b3;padding:12px 4px 4px}.sh b{flex:1;font-weight:600}.rates{display:flex;gap:14px;flex-basis:100%}.sh button{margin-left:auto;text-decoration:underline;text-underline-offset:2px;white-space:nowrap}.sh button.tg{margin-left:0;flex:1;text-align:left;text-decoration:none;color:inherit}.tg::before{content:'▸ '}.tg[aria-expanded=true]::before{content:'▾ '}.shut .dr{display:none}
.chart{position:relative;height:164px}.chart svg{display:block;width:100%;height:100%}.chart text{fill:#98a3b3;font-size:11px}.chart .nm{position:absolute;right:0;font-size:12px;line-height:14px}
.dr{display:grid;grid-template-columns:128px minmax(0,1fr) 112px 52px;gap:8px;align-items:center;padding:3px 4px;border-top:1px solid #222a35}.sh+.dr{border-top:0}.dr .bar{height:8px;background:none}.dr>*{min-width:0}.dr>.r{white-space:nowrap}.dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:7px;vertical-align:-1px}
.tb{display:grid;gap:3px;padding:0 4px;align-items:center;font-size:12px}.tb>*{min-width:0}.tb .c{padding:5px 0;text-align:center;border-radius:4px;white-space:nowrap;background:#0f131a}.tb .own{background:none;box-shadow:inset 0 0 0 1px #2a323e;color:#98a3b3}.tb .t{text-align:center}.note{font-size:12px;color:#98a3b3;padding:6px 4px 0}
@media(max-width:430px){.tb{font-size:10px;gap:1px}}
@media(max-width:500px){.panel:not(.folded) .hd{flex-wrap:wrap;height:auto;gap:4px 10px;padding:8px 12px}.panel:not(.folded) .hd::after{content:'';order:1;flex-basis:100%}.hd .seg{order:2;flex:none}}
.panel.two:not(.folded) .hd{flex-wrap:wrap;height:auto;gap:4px 10px;padding:8px 12px}.panel.two:not(.folded) .hd::after{content:'';order:1;flex-basis:100%}.two .hd .seg{order:2;flex:none}
.view{margin:12px 4px 0}.src .dr{grid-template-columns:minmax(0,1.9fr) minmax(0,1fr) 66px 56px}.src .dr.gn{grid-template-columns:minmax(0,1fr) 78px 78px}.src .coin .dr.gn,.src .dr.gn.ch{grid-template-columns:minmax(0,1fr) 72px 72px 92px}.src .dr.ch{font-size:12px;color:#98a3b3;padding-bottom:0}.src .nm{padding-left:16px}.src .in .nm{padding-left:32px}.src .in{color:#b9c2ce}
.op{cursor:pointer}.op:hover{background:#1c232e}.op:focus-visible{outline:2px solid #5b9df0;outline-offset:-2px}.src .op .nm{padding-left:0}.op .nm::before{content:'▸';display:inline-block;width:16px}.op[aria-expanded=true] .nm::before{content:'▾'}
@media(max-width:500px){.src .coin .dr.gn,.src .dr.gn.ch{grid-template-columns:minmax(0,1fr) 58px 58px 76px;gap:4px}.src .coin .dr.gn .r{font-size:12px}}
[hidden]{display:none!important}`;
    let panel = null;
    function panelPrefs() { try { const p = JSON.parse(GM_getValue(PANEL_KEY, '{}')); return p && typeof p === 'object' ? p : {}; } catch { return {}; } }
    // Several tabs share these: a change is laid over the stored ones, never over what this tab read at its start.
    function savePanelPrefs(patch) { GM_setValue(PANEL_KEY, JSON.stringify({ ...panelPrefs(), ...patch })); }
    // The game keeps its language in the page's storage (i18next); the panel follows it.
    function gameLang() { try { return page.localStorage.getItem('i18nextLng') || document.documentElement.lang; } catch { return document.documentElement.lang; } }

    function placeText() { const f = liveFight(Date.now()); return f && f.kind !== 'idle' ? (f.zone || f.kind) + (f.tier ? ' T' + f.tier : '') : null; }
    function createPageDamage() {
        const load = (prefix) => (id) => { try { return JSON.parse(GM_getValue(prefix + id, 'null')); } catch { return null; } }, save = (prefix) => (id, s) => GM_setValue(prefix + id, s ? JSON.stringify(s) : '');
        return createDamageModel({
            place: placeText, self: () => recorder.state.selfId, auto: () => !!recToggles.autoSession, manyStarts: (place) => manyStarts(place, clientData()),
            load: load(PANEL_SESSION_PREFIX), save: save(PANEL_SESSION_PREFIX), loadLast: load(PANEL_LAST_PREFIX), saveLast: save(PANEL_LAST_PREFIX),
            abilities: () => { const c = clientData(); return (c && c.abilityDetailMap) || null; },
        });
    }
    // The asks of the game's public market file, which its own page serves (so no permission is needed) and renews about once an hour. It is read only when a view asks for a price.
    const MARKET_FILE = '/game_data/marketplace.json', MARKET_MS = 3600000, MARKET_RETRY_MS = 300000;
    function createPagePrices(ready) {
        let asks = null, next = 0, failed = false;
        function read() {
            next = Date.now() + MARKET_RETRY_MS;
            return fetch(MARKET_FILE, { credentials: 'omit' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((m) => { if (!m || !m.marketData) throw new Error('no marketData'); asks = m.marketData; failed = false; next = Date.now() + MARKET_MS; })
                .catch((err) => { failed = !asks; console.warn('[MWI Combat Tracker] ' + new Date().toISOString() + ' could not read the market prices', err); }).then(ready);
        }
        return {
            ask(item) { if (Date.now() >= next && typeof fetch === 'function') read(); const a = asks && asks[item] && asks[item]['0'] && asks[item]['0'].a; return a > 0 ? a : null; },
            failed: () => failed,
        };
    }
    // gear() = the item model (createPageItems), null when it is off: with it, the player whose page this is has the views "Where it comes from" and "Health and mana" in their details.
    const VIEWS = ['lists', 'sources', 'body'];
    function createPanel(model, gear, onError) {
        const guard = (fn) => (...a) => { try { return fn(...a); } catch (err) { onError(err); } };
        const prefs = { span: 'fight', mode: 'dealt', folded: false, right: 14, top: 58, ...panelPrefs() };
        if (!VIEWS.includes(prefs.view)) prefs.view = prefs.sources ? 'sources' : 'lists'; // sources: the switch of 0.17, with two views
        const prices = createPagePrices(() => { if (ui) draw(); });
        let ui = null, timer = null, lastDraw = 0, sortBy = 'dealt', picked = null, table = false, names = null, off = false, shown = 'fight'; /* the span on show */ const opened = new Set(); // opened: the lines of "Where it comes from" that show what is in them; picked: the id of the player whose details show; table: who helped whom shows

        const el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (parent) parent.appendChild(e); return e; };
        const button = (cls, parent, text, tip, fn) => { const b = el('button', cls, parent, text); b.type = 'button'; if (tip) { b.title = tip; b.setAttribute('aria-label', tip); } b.addEventListener('click', guard(fn)); return b; };
        const setText = (e, v) => { if (e.textContent !== v) e.textContent = v; };
        const setTitle = (e, v) => { if (e.title !== v) e.title = v; };
        const save = (patch) => { Object.assign(prefs, patch); savePanelPrefs(patch); };
        const percent = (v) => (v * 100).toFixed(1) + ' %', grouped = (d) => String(Math.round(d)).replace(/\B(?=(\d{3})+$)/g, ' ');
        const timeText = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min'; };
        // When something was: the time alone for today, else the day with it.
        const clockText = (t) => { const d = new Date(t), o = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(d.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' }) }; try { return d.toLocaleString(gameLang() || undefined, o); } catch { return d.toLocaleString(undefined, o); } };
        const colorOf = (slot) => (slot < 0 ? PANEL.OTHER : PANEL.COLORS[slot % PANEL.COLORS.length]);
        // The game data's own names of abilities and enemies (English), read once.
        function nameOf(hrid) {
            const c = names ? null : clientData();
            if (c) { names = new Map(); for (const map of [c.abilityDetailMap, c.combatMonsterDetailMap, c.itemDetailMap]) for (const [k, x] of Object.entries(map || {})) if (x && x.name) names.set(k, x.name); }
            return (names && names.get(hrid)) || plainName(hrid);
        }
        function sourceName(key) { const L = ui.L, dot = key.endsWith(':dot'); return key === '' ? L.others : key === 'auto' ? L.auto : nameOf(dot ? key.slice(0, -4) : key) + (dot ? ' (' + L.dot + ')' : ''); }

        function build() {
            const host = document.createElement('div');
            host.id = 'mwics-damage-panel';
            host.style.cssText = 'position:fixed;z-index:1200;top:0;left:0';
            const root = host.attachShadow({ mode: 'open' }), L = panelLabels(gameLang());
            el('style', '', root, PANEL_CSS);
            const box = el('div', 'panel', root), hd = el('div', 'hd', box);
            hd.title = L.drag;
            el('b', '', hd, L.title);
            const rate = el('span', '', hd), sumLabel = el('span', 'mu', rate, L.party + ' '), sum = el('span', '', rate);
            el('span', 'sp', hd);
            const seg = el('span', 'seg', hd), spans = {};
            for (const s of ['fight', 'session', 'last']) spans[s] = button('', seg, L[s], '', () => { save({ span: s }); draw(); });
            const modeSeg = el('span', 'seg mode', hd), modes = {};
            for (const m of ['dealt', 'credited']) modes[m] = button('', modeSeg, L[m + 'View'], L[m + 'Tip'], () => { save({ mode: m }); draw(); });
            const fold = button('fold', hd, '', L.fold, () => { save({ folded: !prefs.folded }); draw(); });
            const bd = el('div', 'bd', box), wait = el('div', 'wait', bd, L.waiting), list = el('div', '', bd), head = el('div', 'row h', list), titles = {};
            for (const [by, text, cls, tip] of [['name', L.player, ''], ['dealt', '', ''], ['rate', L.rate, 'r', L.rateTip], ['share', L.share, 'r'], ['gave', L.gave, 'r gv', L.gaveTip]]) {
                if (text) titles[by] = button(cls, head, text, (tip ? tip + '. ' : '') + L.sort, () => { sortBy = sortBy === by ? 'dealt' : by; draw(); }); else el('span', '', head);
            }
            const key = el('div', 'key', bd), keys = {};
            for (const [k, cls] of [['keyOwn', 'own'], ['keyMate', ''], ['keyAvg', 'avg'], ['keyGave', '']]) { const item = el('span', '', key); if (cls) el('i', cls, item); keys[k] = item.appendChild(document.createTextNode(L[k])); }
            const late = el('div', 'note late', bd); late.title = L.lateTip;
            const over = el('div', '', bd), overHead = el('div', 'sh', over), chart = el('div', 'chart', over);
            el('b', '', overHead, L.over);
            const open = button('', overHead, L.help, '', () => { table = true; draw(); });
            const help = el('div', 'help', bd), helpHead = el('div', 'sh', help), grid = el('div', 'tb', help);
            el('b', '', helpHead, L.help); button('', helpHead, L.back, '', () => { table = false; draw(); }); el('div', 'note', help, L.helpNote);
            const info = el('div', 'info', bd), lists = {}, view = el('div', 'seg view', info), views = {};
            for (const k of VIEWS) views[k] = button('', view, L[k], '', () => { save({ view: k }); draw(); });
            for (const k of ['by', 'foes', 'mates']) { const sec = el('div', '', info), sh = el('div', 'sh', sec); lists[k] = { sec, title: el('b', '', sh, { by: '', foes: L.byEnemy, mates: L.byMates }[k]), sh, rows: new Map() }; }
            lists.by.title.className = 'nm';
            // By enemy folds; closed unless opened, and remembered.
            lists.foes.title.remove();
            lists.foes.title = el('b', '', button('tg', lists.foes.sh, '', '', () => { save({ foes: !prefs.foes }); draw(); }));
            button('', lists.by.sh, L.back, '', () => { picked = null; draw(); });
            const rates = el('span', 'rates', lists.by.sh), hits = el('span', '', rates), crits = el('span', '', rates);
            hits.title = L.hitTip; crits.title = L.critTip;
            const part = (cls) => { const src = el('div', 'src', info), sh = el('div', 'sh', src), head = el('div', 'dr gn ch', src); head.hidden = true; return { src, sh, head, title: el('b', '', sh), rows: new Map(), box: el('div', cls, src), wait: el('div', 'wait', src), note: el('div', 'note', src), more: el('div', 'note', src) }; };
            const dmg = part('sd'), gains = part('sg');
            dmg.sh.title = L.srcTip; gains.sh.title = L.gainTip; for (const p of [dmg, gains]) button('', p.sh, L.back, '', () => { picked = null; draw(); });
            for (const t of ['', '', '', L.coinDay]) el('span', 'r', gains.head, t);
            const ft = el('div', 'ft', bd), span = el('span', '', ft), fresh = button('', ft, L.fresh, L.freshTip, () => { const now = recorder.now(Date.now()), items = gear(); model.newSession(now, items && items.outgoing(now)); draw(); });
            ui = { host, box, hd, L, rate, sumLabel, sum, seg, spans, modeSeg, modes, keys, late, fold, bd, wait, list, head, titles, key, over, overHead, open, help, grid, cells: [], chart, info, view, views, dmg, gains, lists, hits, crits, ft, span, fresh, rows: new Map() };
            drag();
            document.body.appendChild(host);
        }

        // The place is kept as the distance from the right and the top, so folding leaves the fold button under the mouse. A narrow window docks the box at the bottom.
        function layout() {
            const { box, bd } = ui, W = page.innerWidth, H = page.innerHeight, narrow = W < PANEL.NARROW;
            box.classList.toggle('narrow', narrow); box.classList.toggle('folded', prefs.folded);
            if (narrow) { Object.assign(box.style, { right: '8px', bottom: '8px', top: 'auto', maxHeight: '64vh' }); return; }
            const right = Math.max(0, Math.min(prefs.right, W - box.offsetWidth)), top = Math.max(0, Math.min(prefs.top, H - (prefs.folded ? box.offsetHeight : ui.hd.offsetHeight + Math.min(160, bd.scrollHeight))));
            Object.assign(box.style, { right: right + 'px', bottom: 'auto', top: top + 'px', maxHeight: Math.max(0, H - top - 8) + 'px' });
        }
        function drag() {
            let from = null;
            ui.hd.addEventListener('pointerdown', guard((e) => {
                if (e.button !== 0 || ui.box.classList.contains('narrow') || e.target.closest('button')) return;
                const r = ui.box.getBoundingClientRect();
                from = { x: e.clientX, y: e.clientY, right: page.innerWidth - r.right, top: r.top };
                ui.hd.setPointerCapture(e.pointerId);
            }));
            ui.hd.addEventListener('pointermove', guard((e) => { if (from) { prefs.right = from.right - (e.clientX - from.x); prefs.top = from.top + e.clientY - from.y; layout(); } }));
            const stop = guard(() => { if (!from) return; from = null; const r = ui.box.getBoundingClientRect(); save({ right: Math.round(page.innerWidth - r.right), top: Math.round(r.top) }); });
            ui.hd.addEventListener('pointerup', stop); ui.hd.addEventListener('pointercancel', stop);
        }

        // The rows are kept and only their changed texts and widths are written, so a row under the mouse is never swapped for another.
        function rowFor(key, color) {
            let r = ui.rows.get(key);
            if (!r) {
                const row = el('div', 'row');
                r = { row, name: el('span', 'nm', row), bar: el('div', 'bar', row), rate: el('span', 'r', row), share: el('span', 'r mu', row), gave: el('span', 'r mu gv', row), color, parts: new Map() };
                if (key !== 'other') {
                    const x = r, pick = guard(() => { picked = picked === x.id ? null : x.id; table = false; draw(); });
                    row.classList.add('pick'); row.tabIndex = 0; row.setAttribute('role', 'button');
                    row.addEventListener('click', pick);
                    row.addEventListener('keydown', guard((e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }));
                }
                ui.rows.set(key, r);
            }
            return r;
        }
        // A bar: the player's own damage, then per teammate what that one's buffs added, the exact part plain and the average striped.
        function fill(r, name, v, max, tip) {
            setText(r.name, name); setText(r.rate, compactNumber(v.rate)); setText(r.share, percent(v.share));
            setText(r.gave, v.gave ? (v.gaveAvg ? '≈ ' : '') + '+' + compactNumber(v.gaveRate) : v.gave === 0 ? '0' : '');
            const parts = [['own', r.color, v.own === undefined ? v.dealt : v.own, '']];
            for (const p of v.pieces || []) for (const k of ['exact', 'avg']) if (p[k] > 0) parts.push([p.slot + k, colorOf(p.slot), p[k], k === 'avg' ? 'avg' : '']);
            parts.forEach(([key, color, dealt, cls], i) => {
                let x = r.parts.get(key);
                if (!x) { x = { e: el('i', cls) }; x.e.style.backgroundColor = color; r.parts.set(key, x); }
                const w = (max > 0 ? (dealt / max) * 100 : 0).toFixed(2) + '%';
                if (x.w !== w) { x.w = w; x.e.style.width = w; }
                if (r.bar.children[i] !== x.e) r.bar.insertBefore(x.e, r.bar.children[i] || null);
            });
            for (const [key, x] of r.parts) if (!parts.some((p) => p[0] === key)) { x.e.remove(); r.parts.delete(key); }
            setTitle(r.row, tip);
        }
        // Puts the kept rows in this order after the first `skip` elements, and drops those that are gone.
        function arrange(parent, skip, kept, order) {
            for (const [k, r] of kept) if (!order.includes(r.row)) { r.row.remove(); kept.delete(k); }
            order.forEach((row, i) => { if (parent.children[i + skip] !== row) parent.insertBefore(row, parent.children[i + skip] || null); });
        }
        // One player's details, in the place of the lines.
        function drawInfo(d, name, v) {
            const { L, lists } = ui, mine = colorOf(d.slot), top = Math.max(1, ...[...d.by, ...d.foes].map((x) => x.dealt));
            const rate = (n, of) => (of ? percent(n / of) : '–');
            setText(lists.by.title, name + ': ' + L.byAbility); setText(lists.mates.title, d.credited ? L.toMates : L.byMates);
            setText(lists.foes.title, L.byEnemy); lists.foes.title.parentNode.setAttribute('aria-expanded', String(!!prefs.foes)); lists.foes.sec.classList.toggle('shut', !prefs.foes);
            setText(ui.hits, L.hitRate + ' ' + rate(d.landed, d.blows)); setText(ui.crits, L.critRate + ' ' + rate(d.crits, d.landed));
            for (const [k, list] of Object.entries(lists)) {
                list.sec.hidden = !d[k].length && k !== 'by';
                arrange(list.sec, 1, list.rows, d[k].map((x) => {
                    const key = k === 'mates' ? x.slot + x.key : x.key;
                    let r = list.rows.get(key);
                    if (!r) {
                        const row = el('div', 'dr'), first = el('span', 'nm', row), dot = k === 'mates' ? el('i', 'dot', first) : null;
                        r = { row, dot, name: el('span', '', first), mid: el('div', dot ? 'nm' : 'bar', row), rate: el('span', 'r', row), share: el('span', 'r mu', row) };
                        if (!dot) { r.fill = el('i', '', r.mid); r.guess = el('i', 'avg', r.mid); }
                        list.rows.set(key, r);
                    }
                    const what = k === 'foes' ? (x.key === '' ? L.others : nameOf(x.key)) : sourceName(x.key), who = !r.dot ? what : x.slot < 0 ? L.grey : v.rows[x.slot].name;
                    setText(r.name, who); setText(r.share, percent(x.share));
                    // A part both exact and an average (Critical Aura: crit damage exact, crit rate average) shows both, as the bar does.
                    const exact = x.dealt > 0 && x.exact ? x.rate * x.exact / x.dealt : 0;
                    setText(r.rate, x.avg && exact ? compactNumber(exact) + ' + ≈ ' + compactNumber(x.rate - exact) : (x.avg ? '≈ ' : '') + compactNumber(x.rate));
                    if (r.dot) { r.dot.style.backgroundColor = colorOf(x.slot); setText(r.mid, what); } else {
                        // The exact part solid, the average striped after it.
                        const ex = x.avg ? x.exact || 0 : x.dealt;
                        for (const [e, d] of [[r.fill, ex], [r.guess, x.avg || 0]]) { e.style.backgroundColor = mine; e.style.width = (Math.max(0, d) / top * 100).toFixed(2) + '%'; e.hidden = !(d > 0); }
                    }
                    const amount = x.avg ? [x.exact && grouped(x.exact), '≈ ' + grouped(x.avg)].filter(Boolean).join(' + ') : grouped(x.dealt);
                    setTitle(r.row, (r.dot ? who + ', ' : '') + what + '. ' + L.total + amount + (x.blows ? '\n' + L.hitRate + ' ' + rate(x.landed, x.blows) + ', ' + L.critRate + ' ' + rate(x.crits, x.landed) : ''));
                    return r.row;
                }));
            }
        }
        // Where the player's damage comes from, or their health and mana (body), in the place of the lists: averages of the session, or of the last one while that shows, whatever the bars show.
        function drawSources(now, body) {
            const { L, dmg, gains } = ui, c = clientData() || {}, old = shown === 'last', sv = model.view(old ? 'last' : 'session', now, picked), d = sv && sv.detail, items = gear(), b = !items || !d ? null : old ? keptSplit(sv.split, sv.rows[d.slot]) : items.breakdown(now), ready = !!b && !b.waits;
            const note = (at) => { at.note.hidden = !d || shown !== 'fight'; /* else the foot of the panel says it */ if (d) setText(at.note, L.srcNote + timeText(sv.ms) + ', ' + sv.fights + ' ' + (sv.fights === 1 ? L.oneFight : L.fights)); };
            const put = (t, o) => t.replace(/\{(\w)\}/g, (_, k) => o[k]), amount = (v) => (Math.abs(v) < 9.95 ? v.toFixed(1) : grouped(v));
            const itemName = (i, bare) => nameOf(i.hrid) + (i.level && !bare ? ' +' + i.level : '');
            const nameFor = (x) => ({
                item: () => itemName(x.item, x.bare), plus: () => put(L.plus, { n: x.item.level }), gear: () => put(L.gear, { n: x.list.length }), talisman: () => put(L.talisman, { n: x.talisman.slot }),
                mate: () => (x.slot < 0 ? L.grey + ': ' + sourceName(x.ability) : put(L.mate, { p: sv.rows[x.slot].name, a: sourceName(x.ability) })), lost: () => L.grey, own: () => (x.name ? nameOf(x.name) : L.ownBuffs), drink: () => (x.list ? L.drink : !x.name ? L.crates : x.name.startsWith('/') ? nameOf(x.name) : x.name),
                gain: () => (x.key.startsWith('food:') ? nameOf(x.key.slice(5)) : L[x.key] || sourceName(x.key)),
            }[x.kind] || (() => x.name || L[x.kind]))();
            // The lines one after the other, an open one with what is in it below; a line with one thing in it is that thing.
            const draw1 = (at, lines, prefix, write) => arrange(at.box, 0, at.rows, lines.flatMap((x) => { const one = x.list && x.list.length === 1 && x.kind !== 'regen' ? { ...x, ...x.list[0], list: null } : x, more = one.list && one.list.length > 1 ? one.list : []; return [[one, prefix + x.key, more.length], ...(opened.has(prefix + x.key) ? more.map((y) => [y, prefix + x.key + '/' + y.key, -1]) : [])]; }).map(([x, key, n]) => {
                let r = at.rows.get(key);
                if (!r) {
                    r = { row: el('div', 'dr') }; r.name = el('span', 'nm', r.row); write.make(r);
                    const flip = guard(() => { if (!r.row.classList.contains('op')) return; if (!opened.delete(key)) opened.add(key); draw(); });
                    r.row.addEventListener('click', flip); r.row.addEventListener('keydown', guard((e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } }));
                    at.rows.set(key, r);
                }
                r.row.classList.toggle('in', n < 0); r.row.classList.toggle('op', n > 0);
                if (n > 0) { r.row.tabIndex = 0; r.row.setAttribute('role', 'button'); r.row.setAttribute('aria-expanded', String(opened.has(key))); } else for (const a of ['tabindex', 'role', 'aria-expanded']) r.row.removeAttribute(a);
                setText(r.name, nameFor(x)); setTitle(r.row, r.name.textContent + (x.steps && x.steps.length > 1 && !x.bare ? '\n' + put(L.plus, { n: x.item.level }) + ': ' + grouped(x.steps[1]) + '/s' : ''));
                write.fill(r, x);
                return r.row;
            }));
            if (body) return drawBody();
            const lines = ready ? sourceLines(b, d.mates, c.houseRoomDetailMap) : [], top = Math.max(1, ...lines.map((x) => x.rate)), wide = (v) => (Math.max(0, v) / top * 100).toFixed(2) + '%';
            setText(dmg.title, L.srcDamage + (ready ? grouped(b.total) : d ? grouped(sv.rows[d.slot].dealt / Math.max(1, sv.ms / 1000)) : '–'));
            dmg.wait.hidden = ready; setText(dmg.wait, b && b.waits ? L.srcWaits : !d ? L.waiting : old ? L.srcGone : L.srcNone); dmg.more.hidden = true; note(dmg);
            draw1(dmg, lines, 'd:', {
                make: (r) => { r.bar = el('div', 'bar', r.row); r.sure = el('i', '', r.bar); r.guess = el('i', 'avg', r.bar); r.rate = el('span', 'r', r.row); r.share = el('span', 'r mu', r.row); },
                fill: (r, x) => {
                    const color = x.kind === 'mate' ? colorOf(x.slot) : x.kind === 'base' || x.kind === 'rest' ? PANEL.OTHER : colorOf(d.slot), avg = x.avg || 0;
                    for (const [e, v] of [[r.sure, x.rate - avg], [r.guess, avg]]) { e.style.backgroundColor = color; e.style.width = wide(v); e.hidden = !(v > 0); }
                    setText(r.rate, (avg ? '≈\u202f' : '') + grouped(x.rate)); setText(r.share, percent(b.total > 0 ? x.rate / b.total : 0));
                },
            });
            function drawBody() {
                const all = c.itemDetailMap || {}, feeds = (item) => { const x = all[item] && all[item].consumableDetail; return !!x && (x.hitpointRestore > 0 || x.manapointRestore > 0); };
                const foods = d ? foodPrices(d.food, all, prices.ask) : {}, got = d ? gainLines(d.gain, ready ? b.regen : null, c.houseRoomDetailMap, { ate: d.ate, foods, ask: prices.ask, feeds }) : [], sum = (k) => amount(got.reduce((a, x) => a + x[k], 0));
                const coin = got.some((x) => x.coin !== undefined), as = [...new Set([foods.hp, foods.mp].filter(Boolean).map((x) => nameOf(x.item)))];
                gains.sh.hidden = !d; gains.wait.hidden = !!d; setText(gains.wait, L.waiting); setText(gains.title, L.hps + sum('hp') + '\u202fHP/s\u2003' + L.mps + sum('mp') + '\u202fMP/s');
                gains.head.hidden = !coin; gains.box.classList.toggle('coin', coin);
                draw1(gains, got, 'g:', {
                    make: (r) => { r.row.classList.add('gn'); r.hp = el('span', 'r', r.row); r.mp = el('span', 'r', r.row); r.coin = el('span', 'r', r.row); },
                    fill: (r, x) => {
                        for (const [k, unit] of [['hp', '\u202fHP/s'], ['mp', '\u202fMP/s']]) setText(r[k], Math.abs(x[k]) >= 0.05 ? amount(x[k]) + unit : '');
                        r.coin.hidden = !coin; setText(r.coin, x.coin === undefined ? '' : x.coin < 0 ? '-' + compactNumber(-x.coin) : '≈\u202f+' + compactNumber(x.coin));
                        const ate = x.kind === 'gain' && d.ate.find((e) => 'food:' + e.item === x.key); if (ate) setTitle(r.row, r.name.textContent + '\n' + put(L.ate, { n: amount(ate.day) }));
                    },
                });
                const wants = d && (d.food.some(feeds) || d.ate.some((e) => feeds(e.item)));
                gains.more.hidden = !coin && !(wants && prices.failed()); setText(gains.more, coin ? L.coinNote + (as.length ? ' ' + put(L.savedNote, { f: as.join(', ') }) : '') : L.noPrices); note(gains);
            }
        }
        // Who helped whom, in the place of the lines. The cells are kept while the table has the same size, like the rows of the bars.
        function drawHelp(v) {
            const { grid, L } = ui, list = helpTable(v), sec = Math.max(1, v.ms / 1000), n = v.rows.length, size = (n + 2) * (list.length + 2);
            if (ui.cells.length !== size) { ui.cells = Array.from({ length: size }, () => el('span')); grid.replaceChildren(...ui.cells); grid.style.gridTemplateColumns = 'minmax(0,1.35fr) repeat(' + (n + 1) + ',minmax(0,1fr))'; }
            const part = (c) => (c ? c.exact + c.avg : 0), top = Math.max(1, ...list.flatMap((r) => r.cells.map((c, i) => (i === r.slot ? 0 : part(c)))));
            let i = 0;
            const put = (cls, text, color = '', back = '', tip = '') => { const e = ui.cells[i++]; if (e.className !== cls) e.className = cls; setText(e, text); setTitle(e, tip); e.style.color = color; e.style.backgroundColor = back; };
            const added = (d, avg) => (d ? (avg ? '≈ ' : '') + '+' + compactNumber(d / sec) : '0');
            put('nm mu', L.fromTo); for (const r of v.rows) put('nm t', r.name, colorOf(r.slot)); put('t mu', L.gave);
            for (const g of list) {
                const name = g.slot < 0 ? L.grey : v.rows[g.slot].name;
                put('nm', name, colorOf(g.slot), '', name);
                g.cells.forEach((c, to) => {
                    const own = to === g.slot, d = part(c);
                    put(own ? 'c own' : 'c', own ? compactNumber(d / sec) : added(d, c && c.avg), d ? '' : '#98a3b3', own || !d ? '' : colorOf(g.slot) + Math.round(50 + d / top * 100).toString(16), own ? name + ', ' + L.own + grouped(d) : name + ' → ' + v.rows[to].name + ': ' + (c && c.avg ? '≈ ' : '') + grouped(d));
                });
                put('t', g.slot < 0 ? '' : added(v.rows[g.slot].gave, v.rows[g.slot].gaveAvg));
            }
            put('nm mu', L.dealt); for (const r of v.rows) put('t', compactNumber(r.hit / sec)); put('', '');
        }
        // The lines: one per player, each point drawn in the middle of its time (a session's average so far at its end), with the names at their ends.
        function drawLines(v) {
            const { chart, L } = ui, W = Math.max(220, chart.clientWidth), H = 164, left = 44, right = 70, up = 8, down = 20, pts = v.line.points;
            const total = Math.max(1000, v.ms), top = Math.max(1, ...pts.flatMap((p) => p.rates)), x = (ms) => left + ms / total * (W - left - right), y = (r) => H - down - r / top * (H - up - down);
            setTitle(ui.overHead, L.overTip + timeText(v.line.step));
            const svg = (tag, at, parent, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, a] of Object.entries(at)) e.setAttribute(k, a); if (text !== undefined) e.textContent = text; if (parent) parent.appendChild(e); return e; };
            const g = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' }), yStep = niceStep(top, 3), xStep = timeStep(total / 1000, 5), unit = xStep < 60 ? [1, 's'] : xStep < 3600 ? [60, 'min'] : [3600, 'h'];
            for (let r = 0; r <= top; r += yStep) { svg('line', { x1: left, x2: W - right, y1: y(r), y2: y(r), stroke: '#262e3a' }, g); svg('text', { x: left - 6, y: y(r) + 4, 'text-anchor': 'end' }, g, compactNumber(r).replace(/\.0+(?= )/, '')); }
            for (let s = 0; s <= total / 1000; s += xStep) svg('text', { x: x(s * 1000), y: H - 4, 'text-anchor': 'middle' }, g, s / unit[0] + ' ' + unit[1]);
            const ends = v.rows.map((r) => {
                const rate = pts.map((p) => p.rates[r.slot]), path = [[0, rate[0]], ...pts.map((p, i) => [shown !== 'fight' ? p.at : p.at - p.ms / 2, rate[i]]), [v.ms, rate[rate.length - 1]]];
                svg('polyline', { points: path.map(([t, d]) => x(t).toFixed(1) + ',' + y(d).toFixed(1)).join(' '), fill: 'none', stroke: colorOf(r.slot), 'stroke-width': 1.8, 'stroke-linejoin': 'round' }, g);
                return { r, at: y(rate[rate.length - 1]) - 7 };
            }).sort((a, b) => a.at - b.at || a.r.slot - b.r.slot);
            // Names that would lie on each other are moved apart, first downwards, then up from the floor.
            ends.forEach((e, i) => { e.at = Math.max(e.at, i ? ends[i - 1].at + 14 : 0); });
            for (let i = ends.length - 1; i >= 0; i--) ends[i].at = Math.min(ends[i].at, (i + 1 < ends.length ? ends[i + 1].at : H - down + 7) - 14);
            chart.replaceChildren(g, ...ends.map(({ r, at }) => { const e = el('span', 'nm', null, r.name); Object.assign(e.style, { top: at.toFixed(1) + 'px', width: right - 6 + 'px', color: colorOf(r.slot) }); return e; }));
        }
        function draw() {
            if (off) return;
            if (!ui) build();
            const past = model.hasLast(); shown = prefs.span === 'last' && !past ? 'session' : prefs.span;
            const read = Date.now(), now = recorder.now(read), v = model.view(shown, now, picked, prefs.mode), { L } = ui, cred = prefs.mode === 'credited';
            lastDraw = read;
            for (const [s, b] of Object.entries(ui.spans)) b.classList.toggle('on', shown === s);
            ui.spans.last.hidden = !past; ui.box.classList.toggle('two', past); // three spans do not fit on the title's line
            for (const m of ['dealt', 'credited']) ui.modes[m].classList.toggle('on', cred === (m === 'credited'));
            ui.modeSeg.hidden = prefs.folded || !v || !v.credit;
            if (ui.keys.keyMate.data !== (cred ? L.keyCredit : L.keyMate)) ui.keys.keyMate.data = cred ? L.keyCredit : L.keyMate;
            setText(ui.fold, prefs.folded ? '+' : '–'); setTitle(ui.fold, prefs.folded ? L.unfold : L.fold); ui.fold.setAttribute('aria-label', ui.fold.title);
            ui.rate.hidden = !v; ui.seg.hidden = prefs.folded; ui.bd.hidden = prefs.folded; ui.wait.hidden = !!v; ui.list.hidden = !v; ui.key.hidden = !v; ui.late.hidden = !v || !v.late; ui.ft.hidden = !v; const help = !!v && v.credit && table && !v.detail; ui.help.hidden = !help; ui.over.hidden = !v || !!v.detail || help; ui.info.hidden = !v || !v.detail; ui.open.hidden = !v || !v.credit;
            if (v) setText(ui.sum, compactNumber(v.rate) + '/s');
            if (v && !prefs.folded) {
                ui.bd.classList.toggle('credit', v.credit);
                const max = Math.max(v.other, ...v.rows.map((r) => r.dealt));
                const tipOf = (r) => [r.name + '. ' + (cred ? L.credTotal : L.total) + grouped(r.dealt), ...(r.pieces.length ? [L.own + grouped(r.own)] : []), ...r.pieces.map((p) => (p.slot < 0 ? L.added + L.unknown : (cred ? L.addedTo : L.added) + v.rows[p.slot].name) + ': ' + [p.exact && grouped(p.exact), p.avg && '≈ ' + grouped(p.avg)].filter(Boolean).join(' + ')), L.pick].join('\n');
                const order = sortDamageRows(v.rows, sortBy).map((r) => { const e = rowFor(r.slot, colorOf(r.slot)), on = !!v.detail && v.detail.slot === r.slot; e.id = r.id; fill(e, r.name, r, max, tipOf(r)); e.row.classList.toggle('sel', on); e.row.setAttribute('aria-pressed', String(on)); return e.row; });
                if (v.other > 0) { const e = rowFor('other', PANEL.OTHER); fill(e, L.other, { dealt: v.other, rate: v.otherRate, share: v.otherShare }, max, L.otherTip + '. ' + L.total + grouped(v.other)); e.name.classList.add('mu'); order.push(e.row); }
                arrange(ui.list, 1, ui.rows, order);
                for (const [by, b] of Object.entries(ui.titles)) b.classList.toggle('on', sortBy === by);
                const time = timeText(v.ms);
                setText(ui.span, shown !== 'fight' ? time + ', ' + v.fights + ' ' + (v.fights === 1 ? L.oneFight : L.fights) + (v.end ? ', ' + L.ended.replace('{t}', clockText(v.end)) : '') : time);
                if (v.late) setText(ui.late, shown !== 'fight' ? L.lateFights.replace('{n}', v.late) : L.lateFight);
                ui.fresh.hidden = shown !== 'session';
                if (v.detail) {
                    const own = !!gear() && String(recorder.state.selfId) === v.rows[v.detail.slot].id, at = own ? prefs.view : 'lists';
                    ui.view.hidden = !own; for (const k of VIEWS) ui.views[k].classList.toggle('on', at === k);
                    drawInfo(v.detail, v.rows[v.detail.slot].name, v); ui.dmg.src.hidden = at !== 'sources'; ui.gains.src.hidden = at !== 'body';
                    if (at !== 'lists') { for (const l of Object.values(ui.lists)) l.sec.hidden = true; drawSources(now, at === 'body'); }
                } else if (help) drawHelp(v); else drawLines(v);
            }
            layout();
            if (model.ticking(now)) schedule();
        }
        // At most one redraw each REDRAW_MS, whatever the hits, outside the game's message handling; none while the tab is hidden.
        function schedule() {
            if (timer !== null || off) return;
            timer = setTimeout(guard(() => { timer = null; if (document.visibilityState !== 'hidden' && document.body) draw(); }), Math.max(0, lastDraw + PANEL.REDRAW_MS - Date.now()));
        }
        const onResize = guard(() => { if (ui) { layout(); schedule(); } }), /* the chart is drawn for the box's width */ onShow = guard(() => { if (document.visibilityState !== 'hidden') schedule(); });
        page.addEventListener('resize', onResize); document.addEventListener('visibilitychange', onShow);
        return {
            schedule,
            redraw: guard(() => { if (ui) draw(); }),
            remove() { off = true; if (timer !== null) clearTimeout(timer); page.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onShow); if (ui) ui.host.remove(); },
        };
    }
    // ---- Item lines: one line on the game's tooltip of an item (what it says: createItemModel) ----
    // The game's item tooltip is a popper at the end of the page. One element of our own class goes at the end of its text, as Toolasha's lines do; no line of
    // the game or of another script is read for a figure or changed. The item and its enhancement come from the game's own component (React keeps its
    // props on the element), else from the name on the tooltip.
    const LINE_MOVES = 5, ITEM_LINE = 'mwics-item-line', ITEM_TEXT = '[class*="ItemTooltipText_itemTooltipText"]', ITEM_PREFIX = serverKey('mwicsItemLines', SERVER) + '.';
    const ITEM_LABELS = {
        en: { share: 'Share of my damage: ', waits: 'working it out', instead: 'In place of {item}: ', empty: 'In the empty slot: ', and: ' and ', now: 'vs {place}, this fight', last: 'vs {place} (last fight)', alive: ', while alive', heals: 'Changes your healing: extra deaths are not counted', labyrinth: 'Labyrinth', combat: 'the last zone' },
        pt: { share: 'Parte do meu dano: ', waits: 'calculando', instead: 'No lugar de {item}: ', empty: 'No espaço vazio: ', and: ' e ', now: 'contra {place}, esta luta', last: 'contra {place} (última luta)', alive: ', sem contar mortes', heals: 'Muda sua cura: mortes a mais não entram na conta', labyrinth: 'Labirinto', combat: 'a última zona' },
        zh: { share: '占我的伤害：', waits: '计算中', instead: '替换{item}：', empty: '放入空栏位：', and: '和', now: '对比 {place}，本场战斗', last: '对比 {place}（上一场战斗）', alive: '，存活期间', heals: '会改变你的治疗：未计入额外死亡', labyrinth: '迷宫', combat: '上一个区域' },
    };
    // The item model of this page, one for the tooltip lines and the panel. ahead, ready: createItemModel's.
    function createPageItems(model, { ahead, ready }, onError) {
        const guard = (fn) => (...a) => { try { return fn(...a); } catch (err) { onError(err); } };
        let off = false;
        const items = createItemModel({
            ahead, ready,
            client: clientData, place: placeText, self: () => recorder.state.selfId, view: (now, id) => model.view('session', now, id), ticking: model.ticking,
            worn: () => (latest && latest.characterObj.character && String(latest.characterObj.character.id) === String(recorder.state.selfId) && Array.isArray(latest.characterObj.characterItems) ? wornOf(latest.characterObj.characterItems, recorder.state.tal.list) : null),
            load: (id) => { try { return JSON.parse(GM_getValue(ITEM_PREFIX + id, 'null')); } catch { return null; } },
            save: (id, s) => GM_setValue(ITEM_PREFIX + id, s ? JSON.stringify(s) : ''),
            idle: (fn) => { const run = guard((d) => { if (!off) fn(d); }); if (typeof page.requestIdleCallback === 'function') page.requestIdleCallback(run); else setTimeout(() => { const end = Date.now() + 8; run({ timeRemaining: () => end - Date.now() }); }, 50); },
        });
        return { start: guard(items.watch.start), cast: guard(items.watch.cast), update: guard(items.watch.update), clear: guard(items.clear), breakdown: guard(items.breakdown), outgoing: guard(items.outgoing), share: items.share, swap: items.swap, remove() { off = true; } };
    }
    function createItemLines(items, onError) {
        const guard = (fn) => (...a) => { try { return fn(...a); } catch (err) { onError(err); } };
        const watched = new Map(); // a tooltip on the page -> the observer of its content
        let names = null, off = false;
        const itemName = (i) => { const c = clientData(), d = c && c.itemDetailMap && c.itemDetailMap[i.hrid]; return ((d && d.name) || plainName(i.hrid)) + (i.level ? ' +' + i.level : ''); };
        function itemOf(text) {
            const key = Object.keys(text).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
            for (let f = key && text[key], n = 0; f && n < 80; f = f.return, n++) { const p = f.memoizedProps; if (p && typeof p.itemHrid === 'string') return { hrid: p.itemHrid, level: Number(p.enhancementLevel) || 0 }; }
            const el = text.querySelector('[class*="ItemTooltipText_name"]'), m = el && /^(.*?)(?:\s*\+(\d+))?$/.exec(el.textContent.trim()), c = clientData();
            if (!m || !c || !c.itemDetailMap) return null;
            if (!names) names = new Map(Object.entries(c.itemDetailMap).map(([k, d]) => [d.name, k]));
            return names.has(m[1]) ? { hrid: names.get(m[1]), level: Number(m[2]) || 0 } : null;
        }
        const signed = (v, text) => (v > 0 ? '+' : v < 0 ? '-' : '') + text;
        function placeName(place, L) {
            if (!place) return L.combat;
            const [zone, tier] = place.split(' T'), c = clientData(), d = c && c.actionDetailMap && c.actionDetailMap[zone];
            return (zone.startsWith('/') ? (d && d.name) || plainName(zone) : L[zone] || zone) + (tier ? ' T' + tier : '');
        }
        function draw(popper) {
            const text = popper.querySelector(ITEM_TEXT), old = popper.querySelector('.' + ITEM_LINE), item = text && itemOf(text);
            if (!item) { if (old) old.remove(); return; }
            const key = item.hrid + '|' + item.level;
            if (old && old.dataset.item === key && old.parentNode === text) {
                // Lines other scripts add later stay above this one. Only so many times: a script that also wants the last place must not start an endless exchange.
                const moved = Number(old.dataset.moved) || 0;
                if (text.lastElementChild !== old && moved < LINE_MOVES) { old.dataset.moved = moved + 1; text.appendChild(old); }
                return;
            }
            if (old) old.remove();
            const now = recorder.now(Date.now()), r = items.share(item.hrid, item.level, now) || items.swap(item.hrid, item.level, now);
            if (!r) return;
            const lang = String(gameLang() || '').toLowerCase().split('-')[0], L = ITEM_LABELS[Object.prototype.hasOwnProperty.call(ITEM_LABELS, lang) ? lang : 'en'];
            const worn = r.change === undefined, pct = Math.round((worn ? r.share : r.change) * 1000) / 10, rate = Math.round(r.rate), sign = worn ? (v, t) => (v < 0 ? '-' : '') + t : signed, box = document.createElement('div'), part = (tag, css, t, to) => { const e = document.createElement(tag); e.style.cssText = css; e.textContent = t; to.appendChild(e); return e; };
            box.className = ITEM_LINE; box.dataset.item = key; box.style.cssText = 'margin-top:6px;padding-top:6px;border-top:1px solid #4a5a72';
            const line = part('div', '', worn ? L.share : r.instead.length ? L.instead.replace('{item}', r.instead.map(itemName).join(L.and)) : L.empty, box);
            const fig = part('span', 'white-space:nowrap;color:' + (!worn && pct > 0 ? '#5fd38d' : pct < 0 ? '#ef7f7f' : 'inherit'), r.waits ? L.waits : '', line);
            if (r.waits) box.dataset.waits = '1';
            else part('b', '', sign(pct, Math.abs(pct).toFixed(1)) + '\u202f%', fig);
            if (!r.waits) fig.append(' (' + sign(rate, String(Math.abs(rate)).replace(/\B(?=(\d{3})+$)/g, '\u202f')) + '/s)');
            part('div', 'font-size:12px;opacity:.7', (r.live ? L.now : L.last).replace('{place}', placeName(r.place, L)) + (worn ? '' : L.alive), box);
            if (r.heals) part('div', 'font-size:12px;color:#e0a63a', L.heals, box);
            text.appendChild(box);
        }
        function attach(popper) {
            if (watched.has(popper)) return;
            const o = new MutationObserver(guard(() => draw(popper)));
            watched.set(popper, o);
            draw(popper);
            o.observe(popper, { childList: true, subtree: true, characterData: true });
        }
        const poppers = new MutationObserver(guard((list) => {
            for (const m of list) {
                for (const e of m.addedNodes) if (e.nodeType === 1 && e.classList.contains('MuiTooltip-popper')) attach(e);
                for (const e of m.removedNodes) if (watched.has(e)) { watched.get(e).disconnect(); watched.delete(e); }
            }
        }));
        const begin = guard(() => { if (!off) poppers.observe(document.body, { childList: true }); });
        if (document.body) begin(); else document.addEventListener('DOMContentLoaded', begin, { once: true });
        return {
            // a share is there: the tooltips that wait for one are written again
            ready: guard(() => { for (const e of watched.keys()) { const x = e.querySelector('.' + ITEM_LINE + '[data-waits]'); if (x) { x.remove(); draw(e); } } }),
            remove() { off = true; poppers.disconnect(); for (const [e, o] of watched) { o.disconnect(); const x = e.querySelector('.' + ITEM_LINE); if (x) x.remove(); } watched.clear(); },
        };
    }
    // The panel and the item lines follow their switches and the recorder's (they have nothing to read without the recorder) and share one count of the damage.
    // The panel shows itself at the first fight the page sees. An error in one of them turns only that one off; the recording goes on.
    let damage = null, items = null, lines = null;
    const turnedOff = (what, drop) => (err) => { console.error('[MWI Combat Tracker] ' + new Date().toISOString() + ' ' + what + ' turned off by an error; the recording goes on', err); drop(); };
    const damageWatch = {
        start: (msg, t, self, late) => { const split = items ? items.outgoing(t) : null; if (items) items.start(msg, t, self); damage.watch.start(msg, t, self, late, split); if (panel) panel.schedule(); },
        cast: (c) => { if (items) items.cast(c); damage.watch.cast(c); }, gain: (g) => damage.watch.gain(g), eat: (e) => damage.watch.eat(e), life: (c) => damage.watch.life(c), hit: (h) => damage.watch.hit(h),
        update: (t, late) => { if (items) items.update(t); damage.watch.update(t, late); if (panel) panel.schedule(); },
        failed: turnedOff('damage panel', () => { dropPanel(); dropLines(); }),
    };
    function syncPanel() {
        const wantPanel = !!recToggles.damagePanel && !!recToggles.recorder && typeof Element !== 'undefined' && !!Element.prototype.attachShadow;
        const wantLines = !!recToggles.itemLines && !!recToggles.recorder && typeof MutationObserver !== 'undefined';
        if ((wantPanel || wantLines) && !damage) { damage = createPageDamage(); recorder.watch(damageWatch); }
        if ((wantPanel || wantLines) && !items) items = createPageItems(damage, { ahead: () => !!lines, ready: () => { if (lines) lines.ready(); if (panel) panel.redraw(); } }, turnedOff('item lines', () => dropItems()));
        if (wantPanel && !panel) panel = createPanel(damage, () => items, turnedOff('damage panel', () => dropPanel()));
        if (wantLines && !lines) lines = createItemLines(items, turnedOff('item lines', () => dropLines()));
        if (!wantPanel) dropPanel();
        if (!wantLines) dropLines();
    }
    function dropDamage() { if (!panel && !lines && damage) { damage = null; if (items) { items.remove(); items = null; } recorder.watch(null); } }
    function dropItems() { const i = items; items = null; if (i) i.remove(); dropLines(); }
    function dropPanel() { const p = panel; panel = null; if (p) p.remove(); dropDamage(); }
    function dropLines() { const l = lines; lines = null; if (l) l.remove(); dropDamage(); }
    function clearDamage() { if (damage) damage.clear(); if (items) items.clear(); if (panel) panel.redraw(); }

    // On any page that is not the game this script only adds the import button to the simulator (no hook, no menu).
    if (!/(^|\.)milkywayidle\.com$/.test(typeof location !== 'undefined' ? location.hostname : 'www.milkywayidle.com')) { startSim(); return; }
    loadRecorded();
    hook();
    setInterval(() => lookForSilence(Date.now()), SILENCE.LOOK_MS);
    syncPanel();
    markHelper();
    askForToken();
    page.addEventListener('pagehide', () => { saveRecorded(); sink.finish(); });
    // Hidden is not closed: the fights go on, and the last ones may still be corrected (SINK.DELAY), so they are saved but not sent yet. A tab that ends
    // with no pagehide sends them from the saved copy at the next load.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveRecorded(); });
    GM_registerMenuCommand('Copy character export (player, gear, inventory)', copyExport);
    GM_registerMenuCommand('Copy group export (party, for Group Combat import)', copyGroup);
    GM_registerMenuCommand('Copy combat recording (clipboard)', copyRecording);
    GM_registerMenuCommand('Save combat recording (file)', saveRecording);
    GM_registerMenuCommand('Clear recorded combat data', clearRecording);
    GM_registerMenuCommand('Set helper token (only with the helper)', setHelperToken);
    GM_registerMenuCommand('Set helper address (only with the helper)', setHelperUrl);
    GM_registerMenuCommand('Status', helperStatus);
    GM_registerMenuCommand('Settings', openSettings);
})();
