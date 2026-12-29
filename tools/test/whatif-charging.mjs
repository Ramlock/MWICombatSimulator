// Test: a stun or a silence kept for an enemy that charges up its attack, as a trigger candidate of the Triggers search (tools/whatif/triggers.mjs triggerCands)
// and of the ability loadout search (loadoutTriggers). Which zones and abilities, by name; whole searches on the synthetic pool where that trigger is worth more
// and where it is worth less, through the final check, the plan's step, the window's table and Apply; the wording in en, pt and zh; and nothing more in a zone
// where no monster charges. Made-up players only.
// Usage: node tools/test/run-tests.mjs whatif-charging.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { zoneMonsters } from '../whatif/engine.mjs';
import { endsCharge } from '../whatif/stylefit.mjs';
import { loadoutTriggers, triggerCands, zoneCharges } from '../whatif/triggers.mjs';
import { readChange, changeWords } from '../../src/whatif/trigger-words.mjs';
import { XP } from '../whatif/levers/houses.mjs';
import * as panel from '../../src/whatif/panel.mjs';
import { A, name, scenarioOf, search, tried, createCheck } from './synthetic/loadout-scenario.mjs';

const { check, end } = createCheck();
const PLAIN_CANDS = 11, PLAIN_RUNS = 1670 + 32; // 1,670 counted at afd1ae34, before this was built; 32: the loadout is checked on fresh runs before the plan buys it (16 seeds, with it and without)
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), data = (n) => JSON.parse(read('src/combatsimulator/data/' + n + '.json'));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b), P = '/combat_trigger_';
const term = (dep, cond, cmp, value) => ({ dependencyHrid: P + 'dependencies/' + dep, conditionHrid: P + 'conditions/' + cond, comparatorHrid: P + 'comparators/' + cmp, value });
const CHARGE = [term('targeted_enemy', 'charging_status', 'is_active', 0)];

// ---- Which zones, and which abilities ----
{
    const zones = Object.values(data('actionDetailMap')).filter((a) => a.combatZoneInfo).map((a) => a.hrid);
    for (const tier of [0, 5]) check(equal(zones.filter((z) => zoneCharges(zoneMonsters(z, tier))).map(name).sort(), ['constellation_temple', 'dragon_planet', 'evergreen_dragon', 'frostfire_dragon', 'sky_dragon']), `zones: a monster charges in Dragon Planet, with each of its dragons alone and in the Constellation Temple, at tier ${tier}; in no other zone`);
    check(zones.length > 40 && zoneCharges(null) === false && zoneCharges([]) === false, 'zones: no list of monsters, no charge');
    const all = Object.keys(data('abilityDetailMap')).filter(endsCharge).map(name).sort();
    check(equal(all, ['silencing_shot', 'stunning_blow']), 'abilities: the two that stun or silence and have a cooldown; not Entangle (none), not Nature\'s Veil (it blinds)', all.join());
}

// ---- The loadout search's candidates of one ability ----
{
    const inputs = { enemyHp: 900, partySize: 3, measured: Object.fromEntries(['silencing_shot', 'steady_shot', 'heal'].map((a) => [A(a), { hit: { mean: 400, n: 9 }, heal: { mean: 300, n: 9 } }])) }, T = (n, more) => loadoutTriggers(A(n), { ...inputs, ...more });
    const usual = T('silencing_shot'), both = T('silencing_shot', { charging: true });
    check(usual.length === 1 && usual[0].id === 'hit' && equal(both, [usual[0], { id: 'charging', triggers: CHARGE }]), 'loadout: its usual trigger, then the charging one alone', JSON.stringify(both));
    check(T('stunning_blow', { charging: true }).map((t) => t.id).join() === 'game,charging', 'loadout: one with nothing measured keeps the game\'s trigger beside it');
    const others = Object.keys(data('abilityDetailMap')).map(name).filter((n) => !['silencing_shot', 'stunning_blow'].includes(n));
    check(others.length > 40 && others.every((n) => equal(T(n), T(n, { charging: true }))), 'loadout: every other ability has the same candidates with and without a charging monster');
    both[1].triggers[0].value = 9;
    check(T('silencing_shot', { charging: true })[1].triggers[0].value === 0, 'loadout: each candidate has its own copy of the trigger');
}

// ---- The Triggers search's candidates ----
{
    const hp = (v) => term('targeted_enemy', 'current_hp', 'greater_than_equal', v), held = ['critical_aura', 'silencing_shot', 'steady_shot', 'entangle', 'stunning_blow'];
    const setupWith = (triggerMap = {}) => ({ name: 'P', abilities: held.map((a) => ({ abilityHrid: A(a), level: 30 })), food: { '/action_types/combat': [{ itemHrid: '/items/star_fruit_gummy' }] }, drinks: { '/action_types/combat': [] }, triggerMap });
    const cands = (map, charging) => triggerCands(setupWith(map), 'P', {}, charging === undefined ? {} : { charging }), more = (map) => { const was = new Set(cands(map).map((c) => c.id)); return cands(map, true).filter((c) => !was.has(c.id)); };
    check(equal(cands({}, false), cands({})) && cands({}).length === PLAIN_CANDS, `triggers: with no charging monster the same ${PLAIN_CANDS} candidates as before it was built`, String(cands({}).length));
    const plain = more({});
    check(plain.map((c) => c.id).join() === 'P:trig:silencing_shot:charging,P:trig:stunning_blow:charging' && plain.every((c) => equal(c.ops[0].triggers, CHARGE)), 'triggers: beside a trigger that always passes (the target has health) it is tried alone, once', plain.map((c) => c.id).join());
    const own = more({ [A('silencing_shot')]: [hp(500)], [A('stunning_blow')]: [] }), at = (id) => own.find((c) => c.id === 'P:trig:' + id)?.ops[0].triggers;
    check(own.length === 3 && equal(at('silencing_shot:addcharging'), [hp(500), ...CHARGE]) && equal(at('silencing_shot:charging'), CHARGE) && equal(at('stunning_blow:charging'), CHARGE), 'triggers: beside the ability\'s own trigger, and alone', own.map((c) => c.id).join());
    check(!more({ [A('silencing_shot')]: CHARGE }).some((c) => c.owner === A('silencing_shot')) && more({ [A('silencing_shot')]: [hp(500), ...CHARGE] }).filter((c) => c.owner === A('silencing_shot')).every((c) => c.ops[0].triggers.length === 1), 'triggers: one that has it already is not given it again');
    check(own.every((c) => { const text = c.desc.slice(c.desc.indexOf(' trigger: ') + 10), ch = readChange(text); return ch && changeWords(ch) === text; }), 'triggers: its text reads back as a change', own.map((c) => c.desc).join(' | '));
    check(!triggerCands(setupWith(), 'P', {}, { charging: true, fixed: ['silencing_shot'] }).some((c) => c.owner === A('silencing_shot')), 'triggers: a fixed owner gets none');
}

// ---- Whole searches: an archer who knows every ability, Silencing Shot worth having, its charging trigger worth `loot` more (or less) than its usual one ----
const HERE = { zone: '/actions/combat/dragon_planet', tier: 1 }, TINY = { loadoutRuns: 2, loadoutKeep: 4, maxSteps: 2 };
const abilities = Object.keys(data('abilityDetailMap'));
function partyOf(loot) {
    const sc = scenarioOf({ Archer: ['ranged', ['critical_aura', 'steady_shot', 'quick_shot']], Mage: ['mage'], Sword: ['slash'] }, { silencing_shot: 600000, rain_of_arrows: 200000 }, { triggers: [{ ability: 'silencing_shot', triggers: CHARGE, loot }] });
    sc.exports = { Archer: { name: 'Archer', learnedAbilities: abilities.map((abilityHrid) => ({ abilityHrid, level: 30, experience: XP[29] })) } };
    sc.model.abilityUses = { Archer: Object.fromEntries(abilities.map((a) => [a, 2000])) };
    return sc;
}
const S = A('silencing_shot'), withIt = (rows) => rows.filter((r) => r.abilities.includes(S)), triggerIn = (ops) => ops.find((o) => o.op === 'trigger' && o.hrid === S)?.triggers;
const bundles = (() => { const cx = { document: { addEventListener() {} } }; vm.runInNewContext(read('js/i18n.js') + '\n;globalThis.__b = { en: Wa.en.translation, pt: Pa, zh: Wa.zh.translation };', cx); return cx.__b; })();
const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(read(`locales/${l}/common.json`)).whatIf]));
const tOf = (l) => (key, params = {}) => { const s = key.split('.').reduce((x, k) => x?.[k], texts[l]); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in params ? String(params[k]) : m)) : '#' + key; };
const namesOf = (l) => panel.namesFrom(bundles[l], bundles.en, { trig: Object.fromEntries(Object.entries(texts[l].trig).map(([k, v]) => [k, v.replace('{{x}}', '{x}')])) });
const plain = (h) => h.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
// The game's own words (js/i18n.js), written here by hand.
const WORDS = { en: "Silencing Shot trigger: Target Enemy's Charging Status Is Active", pt: 'Tiro Silenciador gatilho: Do Inimigo Alvo Estado de Carregamento Está Ativo', zh: '沉默之箭 触发条件: 目标敌人的 蓄力状态 已生效' };
{
    const r = await search(partyOf(300000), { ...HERE, ...TINY }), l = r.result.loadout.Archer, sets = tried(r, 'loadout sets 1'), step = r.result.steps.find((s) => s.kind === 'loadout');
    check(l.loadouts === 350 && l.stages[0].rows === 525 && l.inputs.charging === true, 'wins: 350 loadouts, the 175 with Silencing Shot in two rows each', JSON.stringify([l.loadouts, l.stages[0].rows]));
    check(sets.filter((x) => x.id.endsWith('|charging')).length === 175 && sets.filter((x) => x.id.endsWith('|hit')).length === 175, 'wins: one row by each of its triggers');
    check(withIt(l.best).length === l.best.length && l.best.every((b) => b.triggers[S] === 'charging' && equal(triggerIn(b.ops), CHARGE)), 'wins: every loadout that goes on has it, on the charging trigger', JSON.stringify(l.best.map((b) => b.triggers[S])));
    check(new Set(l.best.map((b) => b.special + [...b.abilities].sort())).size === l.best.length, 'wins: a loadout goes on once, by its better trigger');
    check(tried(r, 'loadout orders 1').every((x) => x.id.endsWith('|charging')), 'wins: the orders are raced with the trigger it won with');
    check(l.final.length === l.best.length && l.final.every((f) => f.triggers[S] === 'charging' && equal(triggerIn(f.ops), CHARGE)), 'wins: the final check measures it with that trigger');
    check(step && equal(triggerIn(step.ops), CHARGE) && step.desc.endsWith('; silencing_shot trigger: targeted_enemy charging_status is_active'), 'wins: the plan\'s step sets it and says so', step?.desc);
    check(/silencing_shot trigger: targeted_enemy charging_status is_active/.test(r.markdown), 'wins: result.md says so');
    for (const lng of ['en', 'pt', 'zh']) {
        const html = panel.renderResult(r.result, tOf(lng), Date.now(), namesOf(lng)), rows = [...html.matchAll(/<tr data-loadout=[^]*?<\/tr>/g)].map((m) => plain(m[0]));
        check(rows.length === l.final.length && rows.every((x) => x.includes(WORDS[lng])), `${lng}: each row of the table names the trigger in the game's words`, rows[0]);
        const shown = panel.localizeDesc(step.desc, namesOf(lng), ['Archer'], 'Archer');
        check(shown.endsWith('; ' + WORDS[lng]) && !/[a-z]_[a-z]/.test(shown) && plain(html).includes(shown.split('; ')[0]), `${lng}: the chosen change too`, shown);
    }
    const slots = [{ id: 'player1', name: 'Archer', json: JSON.stringify({ abilities: [null, null, null, null, null], triggerMap: {} }) }], got = panel.applyToSlots(slots, panel.opsFor(r.result, 'steps:1')), after = got.slots && JSON.parse(got.slots.player1);
    check(equal(after?.triggerMap?.[S], CHARGE) && after.abilities.some((a) => a?.abilityHrid === S), 'wins: Apply puts it in the page\'s setup, which its export carries', JSON.stringify(got).slice(0, 300));
    const round = r.rounds.find((x) => x.stage === 'loadout orders 1') ?? r.rounds.find((x) => /^loadout/.test(x.stage));
    check(plain(panel.renderRounds(round, tOf('en'), namesOf('en'))).includes(WORDS.en), 'wins: the rounds tell its two rows apart');
}
{
    const r = await search(partyOf(-300000), { ...HERE, ...TINY }), l = r.result.loadout.Archer, step = r.result.steps.find((s) => s.kind === 'loadout');
    check(l.stages[0].rows === 525 && withIt(l.best).length === l.best.length && l.best.every((b) => b.triggers[S] === 'hit') && l.final.every((f) => f.triggers[S] === 'hit'), 'loses: both were tried, and every loadout goes on with its usual trigger', JSON.stringify(l.best.map((b) => b.triggers[S])));
    check(step && !/charging/.test(step.desc) && !/charging/.test(JSON.stringify(step.ops)) && !/data-charge/.test(panel.renderResult(r.result, tOf('en'), Date.now(), namesOf('en'))), 'loses: the step and the table say nothing of it', step?.desc);
}

// ---- A zone where no monster charges: the same rows and the same number of runs as before it was built (counted at afd1ae34 on this party) ----
{
    const r = await search(partyOf(300000), { ...TINY, zone: '/actions/combat/smelly_planet', tier: 1 }), l = r.result.loadout.Archer;
    check(l.stages[0].rows === 350 && l.loadouts === 350 && r.runs === PLAIN_RUNS && !('charging' in l.inputs), `no charge: ${PLAIN_RUNS} runs and one row a loadout, as before`, JSON.stringify([r.runs, l.stages.map((s) => [s.stage, s.rows, s.runs])]));
    check(!/charging/.test(JSON.stringify(r.result)), 'no charge: nothing in the result names it');
}
end();
