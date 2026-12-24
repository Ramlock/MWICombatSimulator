// A player slot's setup as the rules on show know it. The page's own selects read an item, food, drink or ability that the loaded game data
// lacks (a test server item under Live server rules) as an empty slot, and turn a few old names into today's. A tab that is not on screen is
// kept as it was imported, so what goes to the what-if search takes the same step here. The kept slot itself is not changed: a switch to the
// rules that know the item shows it again.
const OLD_ABILITIES = {
    '/abilities/aqua_aura': '/abilities/mystic_aura', '/abilities/flame_aura': '/abilities/mystic_aura', '/abilities/sylvan_aura': '/abilities/mystic_aura',
    '/abilities/arcane_reflection': '/abilities/retribution',
};
const COMBAT = '/action_types/combat';

// json: the slot's setup JSON text; items, abilities: the loaded game maps. The text comes back unchanged when there is nothing to change.
export function setupInRules(json, items, abilities) {
    const setup = JSON.parse(json);
    if (!setup || typeof setup !== 'object') return json;
    const before = JSON.stringify(setup);
    if (Array.isArray(setup.player?.equipment)) setup.player.equipment = setup.player.equipment.filter((e) => !e?.itemHrid || items[e.itemHrid]);
    for (const kind of ['food', 'drinks']) {
        if (!Array.isArray(setup[kind]?.[COMBAT])) continue;
        // "power" in a drink's name is today's "melee", as doSoloImport reads it.
        const now = (hrid) => (kind === 'drinks' ? hrid.replace('power', 'melee') : hrid);
        setup[kind][COMBAT] = setup[kind][COMBAT].map((e) => (!e?.itemHrid || items[now(e.itemHrid)] ? e : { ...e, itemHrid: '' }));
    }
    if (Array.isArray(setup.abilities)) {
        setup.abilities = setup.abilities.map((e) => {
            if (!e?.abilityHrid || abilities[e.abilityHrid]) return e;
            const now = OLD_ABILITIES[e.abilityHrid];
            return { ...e, abilityHrid: now && abilities[now] ? now : '' };
        });
    }
    const after = JSON.stringify(setup);
    return after === before ? json : after;
}
