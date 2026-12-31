// Test: a place where a monster charges is also looked at with the charge stopped (tools/whatif/chargelook.mjs, look.mjs, places.mjs). First that a place's own search
// reaches that change, the ability and its trigger together, from a normal loadout. Made-up players only.
// Usage: node tools/test/run-tests.mjs whatif-places-charge.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { zoneMonsters } from '../whatif/engine.mjs';
import { chargeVariants } from '../whatif/chargelook.mjs';
import { gameMap } from '../whatif/gameData.mjs';
import * as PL from '../whatif/places.mjs';
import { createRunner } from '../whatif/runner/server.mjs';
import { applyOps } from '../../src/whatif/applyOps.mjs';
import { renderPlacesRun } from '../../src/whatif/placesPanel.mjs';
import { XP } from '../whatif/levers/houses.mjs';
import { A, scenarioOf, search, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck();
const S = A('silencing_shot'), P = '/combat_trigger_', DRAGON = '/actions/combat/dragon_planet', QUIET = '/actions/combat/smelly_planet';
const CHARGE = [{ dependencyHrid: P + 'dependencies/targeted_enemy', conditionHrid: P + 'conditions/charging_status', comparatorHrid: P + 'comparators/is_active', value: 0 }];
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const abilities = Object.keys(JSON.parse(readFileSync(new URL('../../src/combatsimulator/data/abilityDetailMap.json', import.meta.url), 'utf8')));
const HELD = ['critical_aura', 'steady_shot', 'rain_of_arrows', 'penetrating_shot', 'quick_shot'];

// An archer with every slot full and a loadout that is good as it is: Silencing Shot cast as usual loses 400k a day, kept for the charge it is worth 1M more than that.
function party() {
    const sc = scenarioOf({ Archer: ['ranged', HELD], Mage: ['mage'], Sword: ['slash'] }, { silencing_shot: -400000 }, { triggers: [{ ability: 'silencing_shot', triggers: CHARGE, loot: 1000000 }] });
    sc.exports = { Archer: { name: 'Archer', learnedAbilities: abilities.map((abilityHrid) => ({ abilityHrid, level: 30, experience: XP[29] })) } };
    sc.model.abilityUses = { Archer: Object.fromEntries(abilities.map((a) => [a, 2000])) };
    return sc;
}

// ---- The place's own search finds it ----
for (const zone of [DRAGON, QUIET]) {
    const r = await search(party(), { zone, tier: 1, loadoutRuns: 2, loadoutKeep: 4, maxSteps: 2 }), ops = r.result.confirmation?.ops ?? [];
    const has = ops.some((o) => o.op === 'ability' && o.ability === S) && equal(ops.find((o) => o.op === 'trigger' && o.hrid === S)?.triggers, CHARGE);
    check(has === (zone === DRAGON), zone === DRAGON ? 'reach: the search of a place where a monster charges finds the ability with its trigger, though the ability alone loses' : 'reach: where none charges it does not', JSON.stringify([ops.length, r.result.confirmation?.gain, r.result.loadout.Archer.best.map((b) => b.id)]));
}

// ---- The variants ----
{
    const monsters = zoneMonsters(DRAGON, 1), items = gameMap('itemDetailMap'), all = (level) => abilities.map((abilityHrid) => ({ abilityHrid, level }));
    const of = (members, { reach = 'loadout', learned = {}, edit = () => {} } = {}) => { const setups = scenarioOf(members).players; edit(setups); return { setups, list: chargeVariants({ setups, monsters, items, reach, players: setups.map((s) => s.name), learnedOf: (p) => learned[p] }) }; };
    const after = ({ setups, list }, i = 0) => { const s = applyOps(setups, list[i].ops).find((x) => x.name === list[i].player); return { abilities: s.abilities.map((a) => a && a.abilityHrid.split('/').pop() + ' ' + a.level), triggers: s.triggerMap?.[list[i].ability] }; };
    const row = ({ list }) => list.map((v) => [v.player, v.ability, v.from].map((x) => x?.split('/').pop() ?? '-').join(' ')).join('; ');
    const good = ['critical_aura', 'rain_of_arrows', 'penetrating_shot', 'steady_shot', 'quick_shot'], one = of({ Archer: ['ranged', good] }), first = after(one);
    check(row(one) === 'Archer silencing_shot quick_shot; Archer silencing_shot steady_shot; Archer silencing_shot penetrating_shot', 'variants: a character alone gives three, the filler gives way first, then plain damage, then the shot that pierces', row(one));
    check(equal(first.abilities, ['critical_aura 30', 'rain_of_arrows 30', 'penetrating_shot 30', 'silencing_shot 30', 'steady_shot 30']) && equal(first.triggers, CHARGE), 'variants: it stands as early as the loadout search may put it, the others keep their order and level, the special stays, and its trigger is the charge alone', JSON.stringify(first));
    check(equal(after(of({ Archer: ['ranged', HELD] })).abilities, ['critical_aura 30', 'steady_shot 30', 'rain_of_arrows 30', 'penetrating_shot 30', 'silencing_shot 30']), 'variants: in a setup whose order that search does not use, it takes the slot itself');
    const three = of({ Archer: ['ranged', good], Mage: ['mage', ['mystic_aura', 'entangle']], Shield: ['tank', ['fierce_aura', 'smack']] });
    check(/^Archer silencing_shot quick_shot; Shield stunning_blow -; /.test(row(three)) && three.list.length === 3 && !row(three).includes('Mage'), 'variants: each character that may use one, an empty slot first; a mage may use none; three looks in all', row(three));
    const four = of({ A: ['ranged', good], B: ['ranged', good], C: ['ranged', good], D: ['ranged', good] });
    check(four.list.map((v) => v.player).join() === 'A,B,C,D', 'variants: four characters that may use one get one each', row(four));
    check(one.list[0].level === 30 && of({ Archer: ['ranged', good] }, { learned: { Archer: all(70) } }).list[0].level === 70 && of({ Archer: ['ranged', good] }, { learned: { Archer: all(4) } }).list[0].level === 30, 'variants: the higher of its own level and the median of the abilities held');
    check(!of({ Archer: ['ranged', good] }, { edit: (s) => { s[0].player.intelligenceLevel = 39; } }).list.length, 'variants: none when the character is under what the book asks (Intelligence 40)');
    const holds = ['critical_aura', 'rain_of_arrows', 'silencing_shot', 'steady_shot', 'quick_shot'], h = of({ Archer: ['ranged', holds] }), h2 = of({ Archer: ['ranged', holds] }, { reach: 'triggers' });
    check(h.list.length === 1 && equal(h.list[0].ops, [{ op: 'trigger', player: 'Archer', hrid: S, triggers: CHARGE }]) && equal(h2.list, h.list), 'variants: one who holds it already gets its trigger alone, also when only triggers are searched', JSON.stringify(h.list));
    check(!of({ Archer: ['ranged', holds] }, { edit: (s) => { s[0].triggerMap = { [S]: CHARGE }; } }).list.length && !of({ Archer: ['ranged', good] }, { reach: 'triggers' }).list.length, 'variants: none when it is on that trigger already, nor a new ability when only triggers are searched');
}

// ---- The steps, on made-up looks ----
const fig = (value, deaths = 0) => ({ value, se: 0.3, lo: value - 1, hi: value + 1, n: 4, deathsPerPlayerHour: deaths, deathsLo: deaths, deathsHi: deaths });
const look = (player, value, deaths) => ({ player, ability: S, from: null, level: 30, figure: fig(value, deaths) });
// Home at 100, places P1 to P7 at 90, 80, ... 30; `charge`: what the second look adds.
function atPlaces(charge, { levers = ['loadout'], goal = 'profit', version, deathsLimit = null } = {}) {
    let r = PL.newRecord({ id: 'x', goal, players: 1, places: ['H', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'].map((zone) => ({ zone, tier: 0 })), levers, deathsLimit });
    if (version) r.version = version;
    const at = (from) => Object.fromEntries(r.places.slice(from).map((k, i) => [k, fig(100 - 10 * (i + from))]));
    r = PL.foldStep(r, PL.nextStep(r), at(0));
    r = PL.foldStep(r, PL.nextStep(r), PL.searchOutcome('h', { confirmation: { ops: [], gain: 50 } }));
    r = PL.foldStep(r, PL.nextStep(r), fig(100));
    const step = PL.nextStep(r);
    return { step, r: PL.foldStep(r, step, at(1), { charge }) };
}
{
    const { step, r } = atPlaces({ 'P7#0': [look('Ann', 20), look('Ben', 85)], 'P2#0': [look('Ann', 70)], 'P6#0': [look('Ann', 45)] });
    check(step.charging === 'loadout' && r.order.join() === 'P1#0,P7#0,P2#0,P3#0,P4#0,P5#0,P6#0', 'steps: a place stands by the best of its looks', r.order.join());
    check(r.rows['P7#0'].charge.best === 1 && r.rows['P7#0'].charge.lifted && r.rows['P7#0'].status === 'waiting' && r.rows['P5#0'].reason?.notBest === 5 && r.rows['P7#0'].second.value === 30, 'steps: the seventh is among the 5 by its look with a charge stopped, and the fifth is out; its look as it is stays on the record');
    check(r.rows['P2#0'].charge.best === -1 && !r.rows['P2#0'].charge.lifted && r.rows['P6#0'].charge.best === 0 && r.rows['P6#0'].reason?.notBest === 5 && !r.rows['P6#0'].charge.lifted, 'steps: a worse look changes nothing; a better one that is not enough leaves it out');
    const plain = atPlaces(undefined).r;
    check(!JSON.stringify(plain).includes('charge') && plain.order.join() === 'P1#0,P2#0,P3#0,P4#0,P5#0,P6#0,P7#0', 'steps: with no such look the record says nothing of it');
    const asks = (o) => atPlaces(undefined, o).step.charging ?? null;
    check(equal([asks({ levers: ['equip', 'triggers'] }), asks({ levers: ['loadout'], goal: 'exp' }), asks({ levers: ['abilities', 'triggers'], goal: 'exp' }), asks({ levers: ['equip', 'abilities', 'order'] }), asks({ version: 3 })], ['triggers', null, 'triggers', null, null]), 'steps: no such look when the ticks hold no search that finds it, nor in a record made before this rule');
    // The cut and the deaths limit: P7's own search is due, its look with the charge stopped (85) can still win against a best total its look as it is (30) cannot.
    let q = { ...structuredClone(r), allowance: 0 };
    q.rows['H#0'].total = fig(82); q.rows['P1#0'].status = 'searched';
    const s = PL.nextStep(q);
    check(s.kind === 'search' && s.role === 'search' && s.place === 'P7#0' && equal(s.ops, []) && equal(s.levers, ['loadout']), 'steps: the cut reads that look, and the search starts from the home result without the variant', JSON.stringify(s));
    q.rows['H#0'].total = fig(90);
    check(PL.nextStep(q).reason?.hi === 86, 'steps: it is dropped when that look cannot win either');
    const d = atPlaces({ 'P1#0': [look('Ann', 95, 0)] }, { deathsLimit: 0.5 }).r;
    d.rows['P1#0'].second = fig(90, 2);
    check(PL.nextStep(d).role === 'search', 'steps: deaths go by that look: the party that dies there without it gets no survival search and is not dropped');
    const e = atPlaces({ 'P1#0': [look('Ann', 95, 0.2)] }, { deathsLimit: 0.5 }).r, sv = PL.nextStep(e);
    const e2 = PL.foldStep(PL.foldStep(e, sv, PL.searchOutcome('s', null)), { kind: 'close', role: 'survival', place: 'P1#0' }, fig(20, 3));
    check(sv.role === 'survival' && PL.nextStep(e2).role === 'search', 'steps: after a survival search, which starts from the loadout as it is, the place still stands by that look');

    // The window's line, in each language.
    const NAME = { en: 'Silencing Shot', pt: 'Tiro Silenciador', zh: '沉默之箭' }, TRIGGER = { en: 'enemy is charging', pt: 'inimigo carregando', zh: '敌人正在蓄力' };
    for (const lng of ['en', 'pt', 'zh']) {
        const texts = JSON.parse(readFileSync(new URL(`../../locales/${lng}/common.json`, import.meta.url), 'utf8')).whatIf;
        const t = (key, params = {}) => { const v = key.split('.').reduce((x, k) => x?.[k], texts); return typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in params ? String(params[k]) : m)) : '#' + key; };
        const html = renderPlacesRun({ ...r, state: 'running' }, t, (z) => z, false, () => NAME[lng]), lines = Object.fromEntries([...html.matchAll(/data-place-row="(P\d)#0"[^]*?<\/tr>(<tr class="whatif-place-charge">[^]*?<\/tr>)?/g)].map((m) => [m[1], m[2] ?? '']));
        const says = (k, ...words) => words.every((w) => lines[k].includes(w));
        check(says('P7', '85 ± 1', 'Ben', NAME[lng], TRIGGER[lng]) && says('P6', 'Ann', NAME[lng], TRIGGER[lng]) && says('P2', 'Ann', TRIGGER[lng]) && !html.includes('#places') && new Set(['P7', 'P6', 'P2'].map((k) => lines[k])).size === 3, `${lng}: the line names who, which ability and the trigger`, JSON.stringify(lines));
        check(['P1', 'P3', 'P4', 'P5'].every((k) => lines[k] === ''), `${lng}: no line at a place without such a look`);
        const bare = renderPlacesRun({ ...plain, state: 'running' }, t, (z) => z, false, () => NAME[lng]);
        check(!bare.includes('whatif-place-charge'), `${lng}: no line in a run without one`);
    }
}

// ---- Whole runs through the runner, on the synthetic pool ----
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-places-charge-'));
try {
    const sc = party(), zones = PL.placeList(gameMap('actionDetailMap'), [0]).map((p) => p.zone).filter((z) => z !== DRAGON), at = (zone, tier = 0) => ({ zone, tier }), dragon = at(DRAGON, 1), D = PL.placeKey(dragon);
    // Home 3.6M, five places at 3.3M, the Dragon Planet 3.1M: 3.7M with the charge stopped.
    const quiet = zones.slice(0, 6).map((z) => at(z)), loot = [3600000, 3340000, 3330000, 3320000, 3310000, 3300000];
    const { exports } = sc; delete sc.exports;
    // Two normal slots open (Intelligence 45), so the loadout searches are short; nobody dies, so there is no survival search.
    sc.players[0].player.intelligenceLevel = 45; sc.players[0].abilities = ['critical_aura', 'steady_shot', 'quick_shot'].map((a) => ({ abilityHrid: A(a), level: 30 })).concat(null, null);
    sc.model.deathsPerHour = 0;
    sc.request = { players: ['Archer'], maxSteps: 2 };
    sc.places = { ...Object.fromEntries(quiet.map((p, i) => [PL.placeKey(p), { lootPerDay: loot[i] }])), [D]: { lootPerDay: 3100000 } };
    const scFile = path.join(tmp, 'scenario.json');
    writeFileSync(scFile, JSON.stringify(sc));
    const runner = createRunner({ resultsDir: path.join(tmp, 'results'), synthetic: scFile, lowPriority: false }), url = await runner.listen(0);
    const api = async (p, body) => (await fetch(url + p, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    // `enough(record)`: what the checks read is there, so the run is stopped (each place's own search is a whole search).
    const run = async (levers, places, enough) => {
        const { id, error } = await api('api/places', { request: { goal: 'profit', levers, players: ['Archer'], setups: sc.players, export: exports, options: { zone: quiet[0].zone, tier: 0 } }, places });
        if (!id) throw new Error(error);
        for (;;) { const s = await api('api/places/' + id); if (s.error) throw new Error(s.error); if (s.state === 'running' && enough(s)) await api(`api/places/${id}/stop?want=stop`, {}); if (s.state !== 'running') return { ...s, spec: JSON.parse(readFileSync(path.join(tmp, 'results', 'places', id, 'look-second', 'spec.json'), 'utf8')) }; await new Promise((r) => setTimeout(r, 200)); }
    };
    const a = await run(['loadout'], [...quiet, dragon], (s) => s.rows[D].status === 'searched'), row = a.rows?.[D];
    check(a.home === PL.placeKey(quiet[0]) && row.charge?.looks.length === 2 && row.charge.best >= 0 && row.charge.lifted && row.status === 'searched', 'run: the Dragon Planet is among the 5 only with the charge stopped, and is searched', a.error ?? JSON.stringify({ state: a.state, home: a.home, row: { ...row, ops: 0, search: 0 } }).slice(0, 900));
    check(row?.ops?.some((o) => o.op === 'ability' && o.ability === S) && equal(row.ops.find((o) => o.op === 'trigger' && o.hrid === S)?.triggers, CHARGE), 'run: its own search finds the change', JSON.stringify(row?.ops)?.slice(0, 400));
    check(a.looks?.second.runsMade === 4 * (6 + 2), 'run: 2 looks more at that place (one a slot), 4 runs each, and none elsewhere', JSON.stringify(a.looks));
    check(a.places.filter((k) => a.rows[k].reason?.notBest).join() === PL.placeKey(quiet[5]) && a.places.every((k) => k === D || !('charge' in a.rows[k])), 'run: the place it pushed out of the 5 is the last one');
    const b = await run(['equip'], [...quiet, dragon], (s) => s.looks?.second);
    check(b.looks.second.runsMade === 4 * 6 && !('charging' in b.spec) && !JSON.stringify(b).includes('"charge') && b.rows[D].reason?.notBest === 5, 'run: without those ticks no look more, and the place is out', b.error ?? JSON.stringify(b.looks));
    await runner.close();
} finally { rmSync(tmp, { recursive: true, force: true }); }
end();
