// Style fit of the what-if search: one place decides whether a piece of gear fits the player (`misfit`) and one whether an
// ability does (`abilityMisfit`); every candidate builder asks them, and what they drop is listed as left out. Gear or
// abilities of another style are never candidates, however good their other stats (Owner: "The other stats are too
// important"; "the what-if shouldn't even be TRYING to equip gear, abilities, coffees, etc., that don't match the player's
// combat style and element"). Everything is read from the game's own data; no item or ability is named here.
//
// Gear. What binds a piece (anything else is neutral and stays a candidate, unless a penalty rule below drops it):
//   - a POSITIVE base value of an offensive style stat: stab|slash|smash|melee, ranged or magic + Accuracy|Damage|Experience
//     (stab, slash, smash and melee all count as melee). Negative values (every melee and ranged piece carries a negative
//     magicAccuracy) and Evasion, Resistance, armor and the like say nothing about style.
//   - a POSITIVE base value of fire|water|nature + Amplify|Penetration binds it to that element.
//   - a weapon also binds to its own style (combatStats.combatStyleHrids[0]) and its element (combatStats.damageType).
// A piece fails the player when it is bound to styles that do not include his, or to elements that do not include his
// (only a mage has an element; a player with no element is never failed by an element binding, so a ranged piece with
// water amplify stays for a ranged player, and a style-free piece with an element amplify stays for melee and ranged),
// or by one of the two penalty rules:
//   P. a NEGATIVE value of his own style's Accuracy or Damage (melee: stab, slash, smash or melee), or, for a mage, of his
//      element's Amplify or Penetration (plate and bucklers for a mage: their magicAccuracy penalty);
//   F. for a ranged player, a piece whose level requirements name only Defense, with a negative magicAccuracy and no
//      positive stat of his style (the melee plate family, which carries no ranged penalty).
//
// Abilities. An ability fails the player by one of:
//   D. a damage effect whose combat style is not his (stab, slash, smash are melee); for a mage also one whose damage type is
//      not his element; for a melee player also one of another melee kind than his weapon's (a sword user is never offered
//      a stab or smash ability). An ability with no damage effect (heals, auras, buffs) is never failed by D.
//   B. a self buff with no damage effect, every boost of which helps only damage the player never deals. What a boost type
//      helps: `physical_amplify` physical damage, `<element>_amplify` that element's damage, `attack_speed` auto attacks
//      (a mage never auto attacks: drinkfill.mjs rule b); any other boost
//      helps everyone. What the player deals: his weapon's damage type, the damage type of every ability D keeps for him,
//      and auto attacks unless he is a mage. So a mage drops a physical amplify or attack speed buff, a melee player an
//      elemental amplify buff, and a ranged player keeps it (his style's abilities deal elemental damage).
//   H. a heal (a heal effect and no damage effect), for a player who is not a mage.
//   T. a tank buff (a self buff with no damage effect, every boost of which is threat, thorns, retaliation, evasion or
//      expose: Provoke's, on the enemies that attack the caster, as strong as his own resistances), for a
//      player who holds none now (`fit.tank`: a damage dealer is read as holding no tank buff; inferred). A buff with another boost (armor, resistances) is no tank buff here.
//
// The loadout search's own pool (abilityPool) and cast-order places (orderPlace) are at the end of this file.
//
// The player's style is the one the engine reads from his weapon (drinkfill.mjs combatStyleOf), `kind` its raw style
// (stab|slash|smash|ranged|magic); his element is his weapon's damageType when he is a mage, else null. Pure functions.
import { gameMap } from './gameData.mjs'; // the ability map of the set the rules setting picks
import { weaponStyleOf } from './drinkfill.mjs';
const abilityDetailMap = gameMap('abilityDetailMap');

const STYLE_STAT = /^(stab|slash|smash|melee|ranged|magic)(Accuracy|Damage|Experience)$/;
const ELEMENT_STAT = /^(fire|water|nature)(Amplify|Penetration)$/;
const MELEE = new Set(['stab', 'slash', 'smash', 'melee']);
const short = (h) => String(h).split('/').pop();
const group = (s) => (MELEE.has(s) ? 'melee' : s);

// { styles: ['melee'|'ranged'|'magic'], elements: ['fire'|'water'|'nature'] } the piece is bound to; empty = neutral.
export function boundsOf(item) {
    const cs = item?.equipmentDetail?.combatStats || {}, styles = new Set(), elements = new Set();
    for (const [k, v] of Object.entries(cs)) {
        if (!(v > 0)) continue;
        let m = STYLE_STAT.exec(k);
        if (m) { styles.add(group(m[1])); continue; }
        m = ELEMENT_STAT.exec(k);
        if (m) elements.add(m[1]);
    }
    const style = cs.combatStyleHrids?.[0];
    if (style) styles.add(group(short(style)));
    const dmg = cs.damageType && short(cs.damageType);
    if (dmg && dmg !== 'physical') elements.add(dmg);
    return { styles: [...styles].sort(), elements: [...elements].sort() };
}

// The player's { style, element, kind, tank, role } from the setup. role: 'mage' | 'ranged' | 'melee' | 'tank', the class the loadout
// search's pool goes by; a tank is a melee player whose weapon carries a positive defensiveDamage (every Bulwark does).
// tank: the character holds a tank buff now (rule T), whatever its role.
export function playerFit(setup, items) {
    const tank = (setup?.abilities || []).some((a) => a?.abilityHrid && isTankBuff(abilityDetailMap[a.abilityHrid]));
    const kind = weaponStyleOf(setup, items), style = group(kind);
    let element = null;
    if (style === 'magic') {
        for (const slot of ['main_hand', 'two_hand']) {
            const e = setup.player?.equipment?.find((x) => x.itemLocationHrid === '/item_locations/' + slot);
            const d = e && items[e.itemHrid]?.equipmentDetail?.combatStats?.damageType;
            if (d && short(d) !== 'physical') { element = short(d); break; }
        }
    }
    const role = style === 'magic' ? 'mage' : style === 'ranged' ? 'ranged' : weaponStat(setup, items, 'defensiveDamage') > 0 ? 'tank' : 'melee';
    return { style, element, kind, tank, role };
}

// One stat of the held weapon (the main hand's, else the two hand's), 0 with none.
function weaponStat(setup, items, stat) {
    for (const slot of ['main_hand', 'two_hand']) {
        const e = setup.player?.equipment?.find((x) => x.itemLocationHrid === '/item_locations/' + slot);
        if (e) return items[e.itemHrid]?.equipmentDetail?.combatStats?.[stat] ?? 0;
    }
    return 0;
}

// Rule P: the negative stats of the player's own style (and, for a mage, of his element) the piece carries.
function penaltiesOf(cs, fit) {
    const own = (k) => { const m = /^(stab|slash|smash|melee|ranged|magic)(Accuracy|Damage)$/.exec(k); return m && group(m[1]) === fit.style; };
    const elem = (k) => { const m = ELEMENT_STAT.exec(k); return m && fit.style === 'magic' && m[1] === fit.element; };
    return Object.entries(cs).filter(([k, v]) => v < 0 && (own(k) || elem(k))).map(([k]) => k).sort();
}
// Rule F: a Defense-only piece with a magic penalty and nothing for a ranged player.
function defenseOnlyFor(item, fit) {
    if (fit.style !== 'ranged') return false;
    const req = item?.equipmentDetail?.levelRequirements || [], cs = item?.equipmentDetail?.combatStats || {};
    return req.length > 0 && req.every((r) => short(r.skillHrid) === 'defense') && cs.magicAccuracy < 0 && !Object.entries(cs).some(([k, v]) => v > 0 && /^ranged(Accuracy|Damage|Experience)$/.test(k));
}

// null when the piece fits (or is neutral); else why it is kept out: its bounds { styles, elements }, plus `penalty` (rule P:
// the stats) or `defenseOnly: true` (rule F) when that is what drops it.
export function misfit(item, fit) {
    const b = boundsOf(item);
    const styleOK = !b.styles.length || b.styles.includes(fit.style);
    const elemOK = !b.elements.length || fit.element == null || b.elements.includes(fit.element);
    if (!styleOK || !elemOK) return b;
    const penalty = penaltiesOf(item?.equipmentDetail?.combatStats || {}, fit);
    if (penalty.length) return { ...b, penalty };
    if (defenseOnlyFor(item, fit)) return { ...b, defenseOnly: true };
    return null;
}

// ---- Abilities ----
const damageEffects = (det) => (det?.abilityEffects || []).filter((e) => short(e.effectType) === 'damage');
// Rule D on one ability: null, or { styles, elements } of the damage effects that do not fit.
function damageMisfit(det, fit) {
    const bad = damageEffects(det).filter((e) => {
        const kind = short(e.combatStyleHrid), dmg = short(e.damageType);
        if (group(kind) !== fit.style) return true;
        if (fit.style === 'magic' && fit.element != null && dmg !== fit.element) return true;
        return fit.style === 'melee' && MELEE.has(fit.kind) && fit.kind !== 'melee' && kind !== fit.kind;
    });
    if (!bad.length) return null;
    return { styles: [...new Set(bad.map((e) => short(e.combatStyleHrid)))].sort(), elements: [...new Set(bad.map((e) => short(e.damageType)).filter((d) => d && d !== 'physical'))].sort() };
}
// What a boost type helps: a damage kind ('physical', an element, 'auto' for auto attacks), or null for everyone.
function helps(typeHrid) {
    const t = short(typeHrid);
    if (t === 'physical_amplify') return 'physical';
    if (t === 'attack_speed') return 'auto';
    const m = /^(fire|water|nature)_amplify$/.exec(t);
    return m ? m[1] : null;
}
// The damage kinds the player deals (see the header, rule B). Cached per fit.
const dealsCache = new Map();
export function dealsOf(fit) {
    const key = `${fit.style}|${fit.element}|${fit.kind}`;
    let d = dealsCache.get(key);
    if (!d) {
        d = new Set(fit.style === 'magic' ? [] : ['auto', 'physical']);
        if (fit.style === 'magic' && fit.element) d.add(fit.element);
        for (const det of Object.values(abilityDetailMap)) if (!damageMisfit(det, fit)) for (const e of damageEffects(det)) d.add(short(e.damageType));
        dealsCache.set(key, d);
    }
    return d;
}
// Rule B on one ability: null, or { buffs: [boost types] } when it is a self buff that helps nothing the player deals.
function buffMisfit(det, fit) {
    const effects = det?.abilityEffects || [];
    if (!effects.length || damageEffects(det).length || !effects.every((e) => e.targetType === 'self' && short(e.effectType) === 'buff')) return null;
    const boosts = effects.flatMap((e) => e.buffs || []);
    if (!boosts.length) return null;
    const deals = dealsOf(fit);
    if (!boosts.every((b) => { const h = helps(b.typeHrid); return h != null && !deals.has(h); })) return null;
    return { styles: [], elements: [], buffs: [...new Set(boosts.map((b) => short(b.typeHrid)))].sort() };
}

// Rule H on one ability: null, or { heal: true } when it heals, deals no damage and the player is not a mage.
function healMisfit(det, fit) {
    if (fit.style === 'magic' || damageEffects(det).length || !(det?.abilityEffects || []).some((e) => short(e.effectType) === 'heal')) return null;
    return { styles: [], elements: [], heal: true };
}
// Whether an ability is a tank buff (rule T): a self buff with no damage effect, every boost of which is threat, thorns, retaliation, evasion or expose.
const TANK_BOOST = /^(threat|retaliation|evasion|expose|[a-z]+_thorns)$/;
function tankBoosts(det) {
    const effects = det?.abilityEffects || [];
    if (!effects.length || damageEffects(det).length || !effects.every((e) => e.targetType === 'self' && short(e.effectType) === 'buff')) return null;
    const boosts = effects.flatMap((e) => e.buffs || []).map((b) => short(b.typeHrid));
    return boosts.length && boosts.every((b) => TANK_BOOST.test(b)) ? [...new Set(boosts)].sort() : null;
}
export const isTankBuff = (det) => tankBoosts(det) != null;
// Rule T on one ability: null, or { tank: [boost types] } when it is a tank buff and the player holds none now.
function tankMisfit(det, fit) {
    const boosts = !fit.tank && tankBoosts(det);
    return boosts ? { styles: [], elements: [], tank: boosts } : null;
}

// null when the ability fits the player; else why it is kept out: { styles, elements } of its damage (rule D), or
// { styles: [], elements: [] } with `buffs` (rule B), `heal: true` (rule H) or `tank` (rule T). `ability` is an ability hrid or its detail.
export function abilityMisfit(ability, fit) {
    const det = typeof ability === 'string' ? abilityDetailMap[ability] : ability;
    if (!det) return null;
    return damageMisfit(det, fit) || buffMisfit(det, fit) || healMisfit(det, fit) || tankMisfit(det, fit);
}

// ---- The ability loadout search: which abilities a class may use, and where each stands in the cast order ----
// One pool per character: every ability with a book that the class rules leave, learned or not. The rules read what an ability does from the
// game's data; only the fillers are a named list, since nothing in the data tells Poke from Scratch or Smack.
//
// What a non-damage ability or boost is for:
//   accuracy | physical | element | auto   raises the holder's own damage (accuracy, physical amplify, element amplify, attack speed)
//   return    thorns, retaliation: damage dealt back to an attacker
//   defence   armor, resistances, evasion, life steal, tenacity, healing received
//   threat    draws the enemies' attacks
//   heal | revive
//   any       every other boost (damage, critical, cast speed): helps every class
const BOOST_KIND = [
    [/^threat$/, 'threat'], [/^(retaliation|[a-z]+_thorns)$/, 'return'], [/^(armor|(water|nature|fire)_resistance|evasion|life_steal|tenacity|healing_amplify)$/, 'defence'],
    [/^accuracy$/, 'accuracy'], [/^physical_amplify$/, 'physical'], [/^(water|nature|fire)_amplify$/, 'element'], [/^attack_speed$/, 'auto'], [/^(damage|critical_rate|critical_damage|cast_speed)$/, 'any'],
];
const boostKind = (typeHrid) => BOOST_KIND.find(([re]) => re.test(short(typeHrid)))?.[1] ?? null;
const effectsOf = (det) => det?.abilityEffects || [];
const has = (det, type) => effectsOf(det).some((e) => short(e.effectType) === type);
// The kind of an ability with no damage effect; null for a damage ability and for one the list above does not know.
export function abilityKind(ability) {
    const det = typeof ability === 'string' ? abilityDetailMap[ability] : ability;
    if (!det || has(det, 'damage')) return null;
    if (has(det, 'heal')) return 'heal';
    if (has(det, 'revive')) return 'revive';
    const kinds = new Set(effectsOf(det).flatMap((e) => e.buffs || []).map((b) => boostKind(b.typeHrid)));
    if (kinds.has('threat')) return 'threat'; // Provoke's second boost (it lowers its attackers' armor) does not make it another kind
    if (!kinds.size || kinds.has(null)) return null;
    return kinds.size === 1 ? [...kinds][0] : 'any'; // Speed Aura and Insanity mix attack speed with cast speed: they help every class
}
// A special that buffs the whole party.
export const isAura = (det) => !!det?.isSpecialAbility && effectsOf(det).length > 0 && effectsOf(det).every((e) => e.targetType === 'allAllies' && short(e.effectType) === 'buff');

const DEALER = ['accuracy', 'physical', 'auto'];
const CLASS_KINDS = { mage: ['accuracy', 'element', 'heal'], ranged: DEALER, melee: DEALER, tank: [...DEALER, 'return', 'defence', 'threat'] };
// The specials a class leaves out: Revive and Invincible for all but a mage, Guardian Aura for the two damage dealers. In a dungeon a tank may bring Invincible.
const SPECIAL_OUT = {
    mage: () => false,
    ranged: (det) => ['revive', 'defence'].includes(abilityKind(det)),
    melee: (det) => ['revive', 'defence'].includes(abilityKind(det)),
    tank: (det, dungeon) => abilityKind(det) === 'revive' || (!dungeon && abilityKind(det) === 'defence' && !isAura(det)),
};
// A defence that raises armor and resistances and nothing else (Toughness): in a dungeon every class may bring it.
const isArmorBuff = (det) => { const boosts = effectsOf(det).flatMap((e) => e.buffs || []); return abilityKind(det) === 'defence' && boosts.every((b) => /^(armor|(water|nature|fire)_resistance)$/.test(short(b.typeHrid))); };
// In a loadout only when the slots cannot be filled otherwise.
export const FILLERS = new Set(['/abilities/quick_shot', '/abilities/aqua_arrow', '/abilities/flame_arrow', '/abilities/poke']);

const itemDetailMap = gameMap('itemDetailMap');
const bookOf = new Map(Object.values(itemDetailMap).filter((i) => i.abilityBookDetail).map((i) => [i.abilityBookDetail.abilityHrid, i.abilityBookDetail]));

// Whether most of a zone's monster types (the boss is one of them) take the element better than physical damage: that resistance below their armor.
export const zoneWeakTo = (monsters, element) => !!monsters?.length && monsters.filter((m) => m[element] < m.armor).length * 2 > monsters.length;

// Why one ability is not in the character's pool, or null: 'noBook' | 'style' | 'class' | 'party' (alone, a buff that only draws attacks: Taunt; Provoke does more) |
// 'aura' (another member holds it) | 'auraNoUse' (it amplifies damage nobody in the party deals) | 'skill' (its book asks more than the character's level).
// fit: playerFit(setup). ctx: { dungeon: whether the place is one (its deaths last to the run's end, so its classes defend more); roles: every party member's role, this one included; auras: the abilities the others hold; levels: { intelligence, ... };
// known: the abilities the character has learned or holds (no book to read) }.
export function poolMisfit(ability, fit, ctx = {}) {
    const det = typeof ability === 'string' ? abilityDetailMap[ability] : ability, roles = ctx.roles || [fit.role];
    const book = det && bookOf.get(det.hrid);
    if (!book) return 'noBook';
    if (damageMisfit(det, fit)) return 'style';
    const kind = abilityKind(det);
    if (det.isSpecialAbility) {
        if (SPECIAL_OUT[fit.role](det, !!ctx.dungeon)) return 'class';
        if (isAura(det)) {
            if (ctx.auras && [...ctx.auras].includes(det.hrid)) return 'aura';
            if (kind === 'element' && !roles.includes('mage')) return 'auraNoUse';
            if (kind === 'physical' && roles.every((r) => r === 'mage')) return 'auraNoUse';
        }
    } else if (!has(det, 'damage')) {
        if (!CLASS_KINDS[fit.role].includes(kind) && !(ctx.dungeon && isArmorBuff(det))) return 'class';
        if (kind === 'threat' && roles.length < 2 && effectsOf(det).flatMap((e) => e.buffs || []).every((b) => boostKind(b.typeHrid) === 'threat')) return 'party';
    }
    const known = ctx.known && [...ctx.known].includes(det.hrid);
    if (!known && ctx.levels && (book.levelRequirements || []).some((r) => (ctx.levels[short(r.skillHrid)] ?? 0) < r.level)) return 'skill';
    return null;
}

// The character's pool: { normals, fillers, specials, last, dropped: [{ ability, why }] }, each list in the game's order. ctx as poolMisfit's, plus
// `monsters` (engine.mjs zoneMonsters): an elemental arrow is one of the normals where most of the zone's types are weak to its element, else a filler.
// last: a mage's no-cooldown ability, in every loadout and always the last cast (it is not in `normals`); null for the others.
export function abilityPool(fit, ctx = {}) {
    const out = { normals: [], fillers: [], specials: [], last: null, dropped: [] };
    for (const det of Object.values(abilityDetailMap).sort((a, b) => a.sortIndex - b.sortIndex)) {
        const why = poolMisfit(det, fit, ctx);
        if (why) { out.dropped.push({ ability: det.hrid, why }); continue; }
        if (det.isSpecialAbility) { out.specials.push(det.hrid); continue; }
        if (isNoCooldown(det)) { out.last = det.hrid; continue; }
        const element = damageEffects(det).map((e) => short(e.damageType)).find((d) => d !== 'physical');
        const filler = FILLERS.has(det.hrid) && !(element && zoneWeakTo(ctx.monsters, element));
        out[filler ? 'fillers' : 'normals'].push(det.hrid);
    }
    return out;
}
const isNoCooldown = (det) => has(det, 'damage') && !(det.cooldownDuration > 0);
const hitsSeveral = (det) => damageEffects(det).some((e) => e.targetType === 'allEnemies' || e.pierceChance > 0); // piercing goes on to the next enemy

// What an ability's trigger value is worked out from in the loadout search (triggers.mjs loadoutTriggers): 'enemies' (damage to several enemies: the zone's
// enemy health), 'hit' (single-target damage with a cooldown: its own mean hit), 'heal' (a heal of the holder or of the whole party: its own mean roll), or
// null (the game's own trigger: buffs, auras, threat, revive, a heal of the ally lowest in health, a no-cooldown ability).
export function triggerBasis(hrid) {
    const det = abilityDetailMap[hrid];
    if (damageEffects(det).length) return isNoCooldown(det) ? null : hitsSeveral(det) ? 'enemies' : 'hit';
    return effectsOf(det).some((e) => short(e.effectType) === 'heal' && e.targetType !== 'lowestHpAlly') ? 'heal' : null;
}

// Whether an ability can be kept for an enemy's charge: it stuns or silences the enemy it is cast at, which ends the charge (combatSimulator.js
// interruptCharge), and it has a cooldown. One without a cooldown is ready at any moment, so there is nothing to keep.
export const endsCharge = (hrid) => abilityDetailMap[hrid]?.cooldownDuration > 0 && effectsOf(abilityDetailMap[hrid]).some((e) => ['enemy', 'allEnemies'].includes(e.targetType) && (e.stunChance > 0 || e.silenceChance > 0));

// ctx of one party member from the party's setups. monsters: the zone's (engine.mjs zoneMonsters); dungeon: whether it is one; learned: the export's learned abilities, when there is one.
export function poolContext(setups, name, items, { monsters = null, dungeon = false, learned = [] } = {}) {
    const me = setups.find((s) => s.name === name), held = (s) => (s.abilities || []).map((a) => a?.abilityHrid).filter(Boolean);
    const p = me.player || {};
    return {
        roles: setups.map((s) => playerFit(s, items).role),
        auras: new Set(setups.filter((s) => s !== me).flatMap(held).filter((h) => isAura(abilityDetailMap[h]))),
        levels: Object.fromEntries(Object.entries(p).filter(([k]) => k.endsWith('Level')).map(([k, v]) => [k.slice(0, -5), v])),
        known: new Set([...held(me), ...(learned || []).map((l) => l.abilityHrid)]),
        monsters, dungeon,
    };
}

// Where an ability stands in the cast order: { group, free, extra, heal, all, amplify }.
// group: 0 threat buffs (first of all); 1 damage raisers that buff the holder or the party, or that hit every enemy; 2 other abilities that hit every
//   enemy, or pierce to the next one; 3 single-target damage raisers; 4 other single-target debuffs; 5 plain single-target damage; 6 fillers;
//   7 the no-cooldown ability (last of all).
// free: a heal or a defence, tried right after group 1 first and in the other places by the orders stage (group is null).
// extra: it buffs, debuffs or damages over time, so inside its group it goes before plain damage. heal, all: a heal, and whether it heals the whole party.
// amplify: it amplifies an element, so in group 1 it goes before the damage ability of the element.
const ENEMY_RAISER = (b) => { const t = short(b.typeHrid), v = (b.flatBoost || 0) + (b.ratioBoost || 0); return t === 'damage_taken' ? v > 0 : /^(armor|(water|nature|fire)_resistance|evasion)$/.test(t) && v < 0; };
export function orderPlace(hrid, { filler = false } = {}) {
    const det = abilityDetailMap[hrid], hits = damageEffects(det), kind = abilityKind(det);
    const place = (group, more) => ({ group, free: group == null, extra: false, heal: false, all: false, amplify: false, ...more });
    if (!hits.length) {
        if (kind === 'threat') return place(0);
        if (kind === 'heal') return place(null, { heal: true, all: effectsOf(det).some((e) => e.targetType === 'allAllies') });
        if (kind === 'defence') return place(null);
        return place(1, { extra: true, amplify: kind === 'element' });
    }
    if (isNoCooldown(det)) return place(7);
    if (filler) return place(6);
    const onEnemy = hits.flatMap((e) => e.buffs || []), raises = onEnemy.some(ENEMY_RAISER);
    const debuffs = onEnemy.length > 0 || hits.some((e) => e.stunChance > 0 || e.blindChance > 0 || e.silenceChance > 0);
    const extra = debuffs || hits.some((e) => e.damageOverTimeRatio > 0) || effectsOf(det).some((e) => short(e.effectType) === 'buff');
    const every = hits.some((e) => e.targetType === 'allEnemies');
    return place(every && raises ? 1 : hitsSeveral(det) ? 2 : raises ? 3 : debuffs ? 4 : 5, { extra });
}
