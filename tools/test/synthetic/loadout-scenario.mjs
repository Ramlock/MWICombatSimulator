// A synthetic party for the tests of the ability loadout search (whatif-loadout-search.mjs, -classes.mjs, -stop.mjs): every ability has a gain written by the
// test, so the best loadouts are known beforehand (tools/whatif/synthetic.mjs describes a scenario).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadScenario, runSynthetic } from '../../whatif/synthetic.mjs';

const items = JSON.parse(readFileSync(new URL('../../../src/combatsimulator/data/itemDetailMap.json', import.meta.url), 'utf8'));
const source = loadScenario(fileURLToPath(new URL('./scenario.json', import.meta.url)));
export const A = (n) => '/abilities/' + n, name = (h) => h.split('/').pop();
const weapon = (style, damage) => Object.values(items).find((i) => /main_hand|two_hand/.test(i.equipmentDetail?.type || '') && i.equipmentDetail.combatStats?.combatStyleHrids?.[0]?.endsWith('/' + style) && !(i.equipmentDetail.combatStats.defensiveDamage > 0) && (!damage || i.equipmentDetail.combatStats.damageType?.endsWith('/' + damage)));
const WEAPON = { mage: weapon('magic', 'nature'), ranged: weapon('ranged'), stab: weapon('stab'), slash: weapon('slash'), tank: items['/items/cheese_bulwark'] };

// A party of `members` ({ <name>: [class, held abilities] }), 120 Intelligence (every slot open); the first one is searched. `gains`: { <ability>: loot per day
// it adds }, `base`: what each ability not named there adds; `firsts`: extra loot when that ability stands in the first normal slot; `triggers`: [{ ability,
// triggers, loot }], what casting an ability by that list adds. The setup as it is reads 0.
export function scenarioOf(members, gains = {}, { sd = 100, firsts = {}, triggers = [] } = {}) {
    const names = Object.keys(members), each = (v) => Object.fromEntries(names.map((n) => [n, v]));
    const players = names.map((n) => {
        const [cls, held = []] = members[n], w = WEAPON[cls], s = structuredClone(source.players[0]);
        s.name = n; s.player.intelligenceLevel = 120;
        for (const k of ['attackLevel', 'meleeLevel', 'rangedLevel', 'magicLevel', 'defenseLevel', 'staminaLevel']) s.player[k] = 120;
        s.player.equipment = [{ itemLocationHrid: '/item_locations/' + (w.equipmentDetail.type.endsWith('two_hand') ? 'two_hand' : 'main_hand'), itemHrid: w.hrid, enhancementLevel: 0 }];
        s.abilities = [0, 1, 2, 3, 4].map((i) => (held[i] ? { abilityHrid: A(held[i]), level: 30 } : null));
        return s;
    });
    const effects = [...triggers.map((t) => ({ match: { op: 'trigger', hrid: A(t.ability), triggers: t.triggers }, loot: t.loot })), ...Object.entries(firsts).map(([a, loot]) => ({ match: { op: 'ability', ability: A(a), index: 1 }, loot: loot + (gains[a] ?? 0) })), ...Object.entries(gains).map(([a, loot]) => ({ match: { op: 'ability', ability: A(a) }, loot }))];
    return { ...source, name: 'loadouts', players, effects, exports: undefined, budgets: each(0), model: { ...source.model, lootPerDay: 3e6, lootSd50: sd, supplies: each(1000), suppliesSd50: 0, need: each({ hp: 1, mp: 1 }), noiseSalt: 'l' },
        request: { goal: 'profit', levers: ['loadout'], maxSteps: 0 } };
}
// The whole search on it, for its first member (or `players`, a comma list), with the core's own lines kept off the log.
export async function search(sc, extra = {}, opts = {}) {
    const players = extra.players ?? sc.players[0].name, log = console.log;
    console.log = () => {};
    try { return await runSynthetic(sc, { ...extra, players, budgets: extra.budgets ?? players.split(',').map((p) => p + '=0').join() }, opts); } finally { console.log = log; }
}
export const say = console.log;

// One loadout as a text without its order; the most runs any setup got; every row a stage tried (<out>/loadouts.json); the rows' nets by id.
export const key = (l) => [name(l.special ?? 'none'), ...l.abilities.map(name).sort()].join(' ');
export const mostRuns = (r) => { const m = new Map(); for (const x of r.records) if (x.tag === 'variant') m.set(x.key, (m.get(x.key) || 0) + 1); return Math.max(...m.values()); };
export const tried = (r, stage) => r.aux.get('loadouts.json')[stage].rows;
const keyOfId = (id) => { const [special, abilities] = id.slice(id.indexOf('=') + 1).split('|'); return [special, ...abilities.split(',').sort()].join(' '); };
// The best `n` loadouts among the rows of a stage that no other beat, best first, by their measured nets.
export const bestOfRows = (rows, n) => [...new Set(rows.filter((x) => !('beatenBy' in x)).sort((a, b) => b.net - a.net).map((x) => keyOfId(x.id)))].slice(0, n);

// A sword party, and gains far below the setup as it is (every loadout loses to it) with ten equal best loadouts: Speed Aura, Crippling Slash, Berserk and any
// two of the other five.
export const PARTY = { Sword: ['slash', ['speed_aura', 'berserk', 'cleave']], Mage: ['mage'], Archer: ['ranged'] };
export const SLASH = ['precision', 'berserk', 'frenzy', 'crippling_slash', 'cleave', 'maim', 'scratch'], SPECIALS = ['insanity', 'speed_aura', 'critical_aura', 'fierce_aura', 'mystic_aura'];
export const TEN = Object.fromEntries([...SLASH, ...SPECIALS].map((a) => [a, ['speed_aura', 'crippling_slash', 'berserk'].includes(a) ? -700000 : -900000]));
export const TEN_KEYS = ['precision', 'frenzy', 'cleave', 'maim', 'scratch'].flatMap((a, i, l) => l.slice(i + 1).map((b) => ['speed_aura', ...['berserk', 'crippling_slash', a, b].sort()].join(' '))).sort();

export function createCheck() {
    let fails = 0;
    const check = (ok, what, extra = '') => { if (!ok) { fails++; say('FAIL', what, extra); } else say('ok  ', what); };
    return { check, end() { say(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0); } };
}
