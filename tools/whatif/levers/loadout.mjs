// The ability loadout search's candidates: which full sets of abilities a character can bring, and the cast orders of a set. Pure functions over the
// pool and the order places of ../stylefit.mjs; the search itself (rounds, triggers, levels) is not here.
//
// A loadout is one special and one ability in every other unlocked slot (fewer only when the pool is smaller than the slots). A mage's no-cooldown
// ability is in every loadout; a threat buff never stands beside another one; fillers come in only for the slots the other abilities cannot fill.
import { gameMap } from '../gameData.mjs';
import { abilityKind, orderPlace, triggerBasis, FILLERS } from '../stylefit.mjs';
import { loadoutTriggers } from '../triggers.mjs';
import { chargeNote } from '../../../src/whatif/trigger-words.mjs';
import abilitySlotsLevelRequirementList from '../../../src/combatsimulator/data/abilitySlotsLevelRequirementList.json' with { type: 'json' };
const abilityDetailMap = gameMap('abilityDetailMap');
const indexOf = (h) => abilityDetailMap[h].sortIndex;

// The unlocked slots of a setup: { special: whether slot 0 is open, normals: how many of the other four are }.
export function openAbilitySlots(setup) {
    const open = [0, 1, 2, 3, 4].filter((i) => (setup.player?.intelligenceLevel ?? 0) >= abilitySlotsLevelRequirementList[i + 1]);
    return { special: open.includes(0), normals: open.filter((i) => i > 0).length };
}

function choose(list, k) {
    if (k === 0) return [[]];
    if (list.length < k) return [];
    return [...choose(list.slice(1), k - 1).map((r) => [list[0], ...r]), ...choose(list.slice(1), k)];
}

// Every set of `slots` normal abilities, each in the game's ability order.
export function abilitySets(pool, slots) {
    if (slots <= 0) return [];
    const always = pool.last ? [pool.last] : [], n = slots - always.length;
    const threat = pool.normals.filter((h) => abilityKind(h) === 'threat'), others = pool.normals.filter((h) => !threat.includes(h));
    const most = others.length + (threat.length ? 1 : 0), regular = Math.min(n, most), fill = Math.min(n - regular, pool.fillers.length);
    const sets = [...choose(others, regular), ...threat.flatMap((t) => choose(others, regular - 1).map((r) => [t, ...r]))];
    return sets.flatMap((s) => choose(pool.fillers, fill).map((f) => [...s, ...f, ...always].sort((a, b) => indexOf(a) - indexOf(b))));
}

const permutations = (a) => (a.length <= 1 ? [a] : a.flatMap((x, k) => permutations([...a.slice(0, k), ...a.slice(k + 1)]).map((r) => [x, ...r])));

// Whether the rules want `a` cast before `b`. firstLook: the heals and defences also stand right after group 1.
function mustPrecede(a, b, firstLook) {
    if (a.heal && b.heal) return a.all && !b.all;
    if (a.free && b.free) return false;
    if (a.free) return b.group >= (firstLook ? 2 : 6);
    if (b.free) return a.group <= (firstLook ? 1 : 0);
    if (a.group !== b.group) return a.group < b.group;
    if (a.amplify && !b.amplify && b.damage) return true;
    return a.extra && !b.extra;
}
function fits(order, place, firstLook) {
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) if (mustPrecede(place.get(order[j]), place.get(order[i]), firstLook)) return false;
    const heals = order.map((h, i) => (place.get(h).heal ? i : -1)).filter((i) => i >= 0);
    return !heals.length || heals[heals.length - 1] - heals[0] === heals.length - 1; // the heals stand next to each other
}
const placesOf = (set, pool) => new Map(set.map((h) => [h, { ...orderPlace(h, { filler: pool ? pool.fillers.includes(h) : FILLERS.has(h) }), damage: abilityKind(h) === null }]));

// Every cast order of a set the rules allow.
export function allowedOrders(set, pool = null) {
    const place = placesOf(set, pool);
    return permutations(set).filter((o) => fits(o, place, false));
}

// The one order the first look casts a set in. Where the rules leave it open, two abilities the character holds now keep their order, and the others stand
// in the game's ability order: of the orders the rules allow, the one that breaks the fewest held pairs, then the fewest pairs of the game's order.
// held: the character's own normal abilities, in slot order.
export function firstOrder(set, held = [], pool = null) {
    const place = placesOf(set, pool), at = new Map(held.filter(Boolean).map((h, i) => [h, i]));
    const broken = (o) => {
        let own = 0, game = 0;
        for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) {
            if (at.has(o[i]) && at.has(o[j])) own += at.get(o[i]) > at.get(o[j]) ? 1 : 0;
            else game += indexOf(o[i]) > indexOf(o[j]) ? 1 : 0;
        }
        return own * 100 + game;
    };
    let best = null, least = Infinity;
    for (const o of permutations([...set].sort((a, b) => indexOf(a) - indexOf(b)))) {
        if (!fits(o, place, true)) continue;
        const n = broken(o);
        if (n < least) { best = o; least = n; }
    }
    return best;
}

// The first look's loadouts of a character: every set with every special, each in its first order: [{ special, abilities }]. special null: none can be used.
export function loadoutsOf(setup, pool) {
    const open = openAbilitySlots(setup), ab = setup.abilities || [], held = (ab.length === 5 ? ab.slice(1) : ab).map((a) => a?.abilityHrid);
    const specials = open.special && pool.specials.length ? pool.specials : [null];
    return abilitySets(pool, open.normals).map((s) => firstOrder(s, held, pool)).flatMap((abilities) => specials.map((special) => ({ special, abilities })));
}

// The one level the first look casts every ability at: the median of the abilities the character holds, the mean of the middle two rounded down for an even
// count; 1, what a first book gives, when it holds none.
export function firstLookLevel(setup) {
    const l = (setup.abilities || []).filter((a) => a?.abilityHrid && Number(a.level) > 0).map((a) => Number(a.level)).sort((a, b) => a - b);
    return l.length ? Math.floor((l[(l.length - 1) >> 1] + l[l.length >> 1]) / 2) : 1;
}

// The runs that measure what the trigger values need, one per ability of the pool whose value rests on its own hit or heal: [{ ability, ops }]. The character
// keeps its loadout, every ability at `level`; an ability it does not hold takes the first empty normal slot, else the last one; the measured ability casts by
// the game's own trigger.
export function measureRuns(setup, pool, level) {
    const player = setup.name, held = setup.abilities || [], open = openAbilitySlots(setup).normals, out = [];
    if (!open) return out;
    const levels = held.flatMap((a, index) => (a?.abilityHrid ? [{ op: 'ability', player, index, ability: a.abilityHrid, level }] : []));
    const slots = Array.from({ length: open }, (_, i) => i + 1), free = slots.find((i) => !held[i]?.abilityHrid) ?? open;
    for (const ability of [...pool.normals, ...pool.fillers]) {
        if (!['hit', 'heal'].includes(triggerBasis(ability))) continue;
        const put = held.some((a, i) => i > 0 && i <= open && a?.abilityHrid === ability) ? [] : [{ op: 'ability', player, index: free, ability, level }];
        out.push({ ability, ops: [...levels.filter((o) => !put.length || o.index !== free), ...put, { op: 'trigger', player, hrid: ability, triggers: structuredClone(abilityDetailMap[ability].defaultCombatTriggers || []) }] });
    }
    return out;
}

const combos = (lists) => lists.reduce((a, l) => a.flatMap((r) => l.map((x) => [...r, x])), [[]]);
const slug = (h) => (h ? h.split('/').pop() : 'none');

// The loadouts of a list as the race's candidates, one per combination of its abilities' trigger candidates (loadoutTriggers: two for a heal, and for a stun or silence where a monster charges). Each one's ops
// put the whole loadout on, every ability at `level`, and set its triggers; an open slot the loadout does not fill is emptied.
// list: [{ special, abilities, triggers }], triggers (optional): { <ability>: the id of the one trigger candidate to use }. inputs: loadoutTriggers' own.
export function loadoutCands(setup, list, { level, inputs }) {
    const player = setup.name, open = openAbilitySlots(setup), slots = [...(open.special ? [0] : []), ...Array.from({ length: open.normals }, (_, i) => i + 1)];
    const groups = slots.map((i) => `${player}:ability${i}`), known = new Map();
    const triggersOf = (h) => known.get(h) ?? known.set(h, loadoutTriggers(h, inputs)).get(h);
    return list.flatMap(({ special, abilities, triggers: only }) => {
        const at = (i) => (i === 0 ? special : abilities[i - 1]) ?? null, used = slots.map(at).filter(Boolean);
        const put = slots.filter((i) => at(i) || setup.abilities?.[i]?.abilityHrid).map((index) => ({ op: 'ability', player, index, ability: at(index), level }));
        return combos(used.map((h) => triggersOf(h).filter((t) => !only || t.id === only[h]).map((t) => ({ hrid: h, ...t })))).map((chosen) => {
            const triggers = Object.fromEntries(chosen.map((t) => [t.hrid, t.id])), split = chosen.filter((t) => triggersOf(t.hrid).length > 1).map((t) => t.id);
            const ops = [...put, ...chosen.map((t) => ({ op: 'trigger', player, hrid: t.hrid, triggers: t.triggers }))];
            return {
                id: `${player}:loadout=${slug(special)}|${abilities.map(slug).join(',')}${split.length ? '|' + split.join(',') : ''}`, kind: 'loadout', groups, player, monotone: false,
                desc: `${player} loadout ${[special, ...abilities].filter(Boolean).map(slug).join(', ')}${chargeNote({ triggers, ops })}`, special, abilities, triggers, cost: { cost: 0, known: true, path: 'loadout', note: '' },
                ops,
            };
        });
    });
}
