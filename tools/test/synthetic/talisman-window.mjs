// What the Talisman planner window's tests share: an invented party, invented prices and invented line values, and the talismans that lead to each answer.
import { readFileSync } from 'node:fs';
import { loadRules, readData } from '../../talisman/rollplan/game-data.mjs';
import { seeded } from '../../talisman/rollplan/rollout.mjs';
import { BASE, cellsFor } from '../../talisman/values/lines.mjs';

export const rules = loadRules(), items = readData('itemDetailMap.json'), actions = readData('actionDetailMap.json');
export const T = (text, lock = -1, pending) => ({ lines: list(text), lock, ...(pending ? { pending: list(pending) } : {}) });
const list = (text) => text.split(' ').map((x) => { const [id, g] = x.split(':'); return { id, grade: Number(g) }; });

// The synthetic scenario under names of its own: Aster wears no belt, Briar a Dragon Belt.
export const [WITHOUT, WITH] = ['Aster', 'Briar'];
const DRAGON = '/items/dragon_belt';
export const wearing = (setup, item) => ({ ...setup, player: { ...setup.player, equipment: [...setup.player.equipment.filter((e) => e.itemLocationHrid !== '/item_locations/belt'), ...(item ? [{ itemLocationHrid: '/item_locations/belt', itemHrid: item, enhancementLevel: 0 }] : [])] } });
export function scenario({ msPerRun = 0 } = {}) {
    const sc = JSON.parse(readFileSync(new URL('./scenario.json', import.meta.url), 'utf8').replaceAll('Alice', WITHOUT).replaceAll('Bob', WITH).replaceAll('Cara', 'Cedar'));
    sc.players = sc.players.map((p) => (p.name === WITH ? wearing(p, DRAGON) : p));
    sc.model.msPerRun = msPerRun; sc.model.expBySkill = Object.fromEntries(sc.players.map((p) => [p.name, { melee: 5e5, stamina: 1e5 }]));
    sc.cells = { 'melee_damage|G6': { loot: 9e5 }, 'melee_accuracy|G6': { loot: 6e5 }, 'critical_rate|G6': { loot: 4e5 }, 'smite|G3': { loot: 3e5 }, 'smite|G6': { loot: 7e5 }, level_melee: { loot: 3e5 }, level_stamina: { loot: 1e4 } };
    return sc;
}

// Invented prices, all of them k times as high; `more` names others.
const PRICE = { basic_talisman_core: 2.2e6, advanced_talisman_core: 5.8e6, expert_talisman_core: 21e6, reshaping_orb: 1.6e6, reforging_orb: 6.8e6, focus_orb: 7.6e6, mutation_orb: 18e6, exchange_orb: 17e6, attunement_orb: 21e6, binding_orb: 52e6, talisman_belt: 8e6, dragon_belt: 30e6, orions_belt: 96e6, orions_belt_refined: 340e6 };
export const market = (k = 1, more = {}) => ({ timestamp: 1798322760, marketData: Object.fromEntries(Object.entries(PRICE).map(([i, a]) => [`/items/${i}`, { 0: { a: Math.round(more[i] ?? a * k), b: 1 } }])) });

// A measurement that ran in full: what each line is worth a day at G6 (Coin, the wearer's share), each run spread around it by `spread` of it; the party gets three times as much.
const GAIN = { magic_damage: 6.2e5, elemental_amplify: 5.6e5, cast_speed: 4.8e5, combat_drop_rate: 4.5e5, ability_damage: 4.3e5, critical_damage: 2.6e5, critical_rate: 2.4e5, elemental_penetration: 2.1e5, ability_haste: 1.5e5, magic_accuracy: 9e4, echo: 1.5e6, smite: 7e5 };
export function measured(wearer, { spread = 0.35, seeds = 96, own = 1.2e6 } = {}) {
    const rng = seeded(5), cells = {}, none = [], normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const runs = (mean) => { const x = Array.from({ length: seeds }, () => mean * (1 + spread * normal())); return { own: x, party: x.map((v) => 3 * v) }; };
    for (const c of cellsFor(rules)) {
        const g = c.grade, top = GAIN[c.line], gv = rules.byId[c.line]?.gradeValues;
        if (c.cell === BASE) cells[BASE] = { own: Array(seeds).fill(own), party: Array(seeds).fill(3 * own) };
        else if (top) cells[c.cell] = runs((top * gv[g - 1]) / gv[5]);
        else none.push(c.cell);
    }
    return { wearer, seeds: Array.from({ length: seeds }, (_, i) => i + 1), cells, none, levels: {}, xpSkills: [], full: true, threadSeconds: 6 };
}

// The talismans on Briar's Dragon Belt for each answer.
export const HELD = {
    rolling: [T('magic_damage:3 armor:2 threat:1'), T('threat:3 armor:2')],
    keep: [T('magic_damage:3 armor:2 threat:1', -1, 'magic_damage:5 cast_speed:4 threat:1'), T('threat:3 armor:2')],
    refuse: [T('magic_damage:3 armor:2 threat:1', -1, 'threat:2 armor:1 hp_regen:1'), T('threat:3 armor:2')],
    done: [T('magic_damage:5 cast_speed:5 ability_damage:4'), T('elemental_amplify:5 combat_drop_rate:5')],
};
// A character export as the Tracker writes it: the Coin held and the talismans, equipped by slot (1-based), with one spare that is not.
const line = (l) => ({ hrid: '/talisman_modifiers/' + l.id, grade: l.grade });
export const exported = (talismans, coin = 40e6) => ({ exportKind: 'character', learnedAbilities: [], inventory: [], coin, ...(talismans ? { talismanInventory: [
    ...talismans.flatMap((t, i) => (t ? [{ id: i + 1, type: '/talisman_types/combat', slotIndex: i + 1, equipped: true, locked: t.lock >= 0 ? '/talisman_modifiers/' + t.lines[t.lock].id : '', lines: t.lines.map(line), ...(t.pending ? { pending: t.pending.map(line) } : {}) }] : [])),
    { id: 99, type: '/talisman_types/combat', slotIndex: 1, equipped: false, locked: '', lines: [{ hrid: '/talisman_modifiers/armor', grade: 6 }] }] } : {}) });
