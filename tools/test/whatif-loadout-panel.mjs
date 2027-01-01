// Test: the ability loadout search in the What-if window (src/whatif/loadoutPanel.mjs and its places in panel.mjs), in en, pt and zh: which boxes show, the
// notice, the progress rows (made by the search's own tracker, tools/whatif/progress.mjs), the rounds with no gain, the results table, a loadout step in the
// chosen changes, its Apply. Made-up players and figures only.
// Usage: node tools/test/run-tests.mjs whatif-loadout-panel.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import * as panel from '../../src/whatif/panel.mjs';
import * as L from '../../src/whatif/loadoutPanel.mjs';
import { createParts } from '../whatif/progress.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const texts = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(readFileSync(new URL(`../../locales/${l}/common.json`, import.meta.url), 'utf8')).whatIf]));
const missing = new Set();
const tOf = (l) => (key, params = {}) => { const s = key.split('.').reduce((x, k) => x?.[k], texts[l]); if (typeof s !== 'string') { missing.add(l + ' ' + key); return '#' + key; } return s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in params ? String(params[k]) : m)); };
const t = tOf('en');
const plain = (h) => h.replace(/<span class="whatif-help"[^>]*>\?<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const names = panel.namesFrom({ abilityNames: { '/abilities/critical_aura': 'Critical Aura', '/abilities/speed_aura': 'Speed Aura', '/abilities/toxic_pollen': 'Toxic Pollen', '/abilities/natures_veil': "Nature's Veil", '/abilities/entangle': 'Entangle', '/abilities/rejuvenate': 'Rejuvenate', '/abilities/precision': 'Precision' } });
const A = (s) => '/abilities/' + s;

// ---- The boxes ----
{
    const shown = (at) => panel.LEVERS.map((l) => l.id).filter((id) => L.leverShown(id, at)), all = panel.LEVERS.map((l) => l.id);
    const planet = shown({ goal: 'profit', planet: true });
    check('profit on a planet: Ability loadout in place of Abilities, Ability order and New abilities, every other box as it was', JSON.stringify(planet) === JSON.stringify(all.filter((id) => !['abilities', 'order', 'books'].includes(id))) && planet.includes('loadout') && planet.includes('abilitylevels'), planet.join());
    for (const at of [{ goal: 'exp', planet: true }, { goal: 'profit', planet: false }, { goal: 'exp', planet: false }]) check(`${JSON.stringify(at)}: the boxes of before, and no Ability loadout`, JSON.stringify(shown(at)) === JSON.stringify(all.filter((id) => id !== 'loadout' && (id !== 'charms' || at.goal === 'profit'))), shown(at).join());
    for (const goal of ['profit', 'exp', 'runs', 'tokens']) check(`a dungeon, goal ${goal}: Ability loadout in place of the three`, shown({ goal, planet: false, dungeon: true }).join() === planet.filter((id) => id !== 'charms' || goal === 'profit').join());
    check('its default is the one constant', panel.LEVERS.find((l) => l.id === 'loadout').def === L.LOADOUT_BOX_TICKED);
    check('it needs no export: it is never drawn as off', !panel.EXPORT_LEVERS.includes('loadout'));
    const searched = [{ name: 'Ann', kept: { learnedAbilities: [] } }, { name: 'Bob', kept: null }, { name: 'Cid', kept: { inventory: [] } }];
    check('the notice names the searched players with no list of learned abilities, while the box is ticked', L.noList(searched, true).join() === 'Bob,Cid' && L.noList(searched, false).length === 0);
    for (const l of ['en', 'pt', 'zh']) check(`${l}: the notice names them and says ≤`, /Bob, Cid/.test(tOf(l)('loadout.noList', { players: 'Bob, Cid' })) && /≤/.test(tOf(l)('loadout.noList', { players: '' })));
}

// ---- The progress rows, from the search's own tracker ----
const parts = createParts({ stages: [{ k: 2 }], candidates: null, maxSteps: 3, kinds: ['foods'], loadouts: 2, loadoutPlayers: ['Ann', 'Bob'], loadoutFinal: true });
const race = (stage, more = {}) => ({ stage, runsPlanned: 100, runsDone: 40, candidatesLeft: 0, etaSeconds: null, round: 2, stageCandidates: 672, stageContending: 31, stagePaused: 4, stageDropped: 300, stageRuns: 212, stageSimHours: 10600, stageAcceptable: 1, inFlight: { runs: 24, ids: [] }, ...more });
{
    const kept = { 'loadout sets 1': { kept: 10, of: 672 } };
    parts.sync(race('foods')); parts.sync(race('loadout sets 1'));
    const rows = parts.sync(race('loadout orders 1', { loadoutKept: kept })).filter((r) => /^loadout/.test(r.kind));
    check('each searched player has its rows, by name, in the order they run: every player\'s final check after all the others; the specials row only once it runs', rows.map((r) => `${r.player} ${r.kind}`).join() === 'Ann loadout-sets,Ann loadout-orders,Bob loadout-sets,Bob loadout-orders,Ann loadout-final,Bob loadout-final', rows.map((r) => `${r.player} ${r.kind}`).join());
    const all = parts.sync(race('loadout orders 1', { loadoutKept: kept })), html = panel.renderParts({ state: 'running', progress: { parts: all, inFlight: { runs: 24 } } }, t);
    const row = (kind, nth = 0) => [...html.matchAll(new RegExp(`<tr class="whatif-part[^>]*data-kind="${kind}"[^]*?</tr>`, 'g'))][nth]?.[0] ?? '';
    check('a done stage: its name, Done, how many go on of how many', /Ann: every loadout, same level/.test(plain(row('loadout-sets'))) && /data-state="done"/.test(row('loadout-sets')) && /10 best of 672 go on/.test(plain(row('loadout-sets'))), plain(row('loadout-sets')));
    check('the running stage: its counts, its runs in flight and the two buttons, their tips its own', /Ann: other cast orders/.test(plain(row('loadout-orders'))) && /24/.test(plain(row('loadout-orders'))) && row('loadout-orders').includes(texts.en.loadout.acceptTip) && row('loadout-orders').includes(texts.en.loadout.skipTip.slice(0, 40)), plain(row('loadout-orders')));
    check('the waiting ones: the final check and the next player', /Ann: at your real levels, with books/.test(plain(row('loadout-final'))) && /data-state="waiting"/.test(row('loadout-final')) && /Bob: every loadout, same level/.test(plain(row('loadout-sets', 1))));
    check('a wider name column, only with these rows', /whatif-parts-loadout/.test(html) && !/whatif-parts-loadout/.test(panel.renderParts({ state: 'running', progress: { parts: all.filter((r) => !/^loadout/.test(r.kind)) } }, t)));
    const tank = parts.sync(race('loadout specials 2', { loadoutKept: kept })), spec = panel.renderParts({ state: 'running', progress: { parts: tank } }, t);
    check('a tank: its second pass has a row, whose help mark says a rare set can be missed', /Bob: every special, best sets/.test(plain(spec)) && spec.includes(texts.en.loadout.twoPasses));
    for (const l of ['pt', 'zh']) check(`${l}: the rows in the page's language`, plain(panel.renderParts({ state: 'running', progress: { parts: all } }, tOf(l))).includes(texts[l].loadout.part.sets.replace('{{player}}', 'Ann')));
    check('a stage the user ended is named by its player', panel.stageLabel('loadout orders 2', t, ['Ann', 'Bob']) === 'Bob: other cast orders' && panel.stageLabel('screen', t) === texts.en.progress.partScreen);
}

// ---- A dungeon: the auras first, then each player, then the second pass and the final check of the whole party ----
{
    const party = createParts({ stages: [{ k: 2 }], candidates: null, maxSteps: 3, kinds: [], loadouts: 2, loadoutPlayers: ['Ann', 'Bob'], loadoutParty: true }), kinds = (rows) => rows.filter((r) => /^loadout/.test(r.kind)).map((r) => `${r.player ?? '-'} ${r.kind.slice(8)} ${r.state}`).join();
    const look = party.sync({ stage: 'loadout auras 1', look: true, runsPlanned: 120, runsDone: 30, candidatesLeft: 120 });
    check('party: the auras, each player, the whole party, in that order; no final check of one player', kinds(look) === '- auras running,Ann sets waiting,Ann orders waiting,Bob sets waiting,Bob orders waiting,- party waiting', kinds(look));
    const lookHtml = panel.renderParts({ state: 'running', progress: { parts: look } }, t);
    check('party: a short look counts its runs and has no Accept or Skip yet', /Whole party: who holds which special ability/.test(plain(lookHtml)) && /30 \/ 120/.test(plain(lookHtml)) && !lookHtml.includes(texts.en.loadout.acceptTip), plain(lookHtml).slice(0, 400));
    const auras = panel.renderParts({ state: 'running', progress: { parts: party.sync(race('loadout auras 1')) } }, t);
    check('party: its race has both, and Skip says what then stays', auras.includes(texts.en.loadout.acceptTip) && auras.includes(texts.en.loadout.skipTipAuras.slice(0, 40)) && auras.includes('the special abilities the party holds now'));
    party.sync(race('loadout sets 1')); const spec = panel.renderParts({ state: 'running', progress: { parts: party.sync(race('loadout specials 1')) } }, t);
    check('party: the specials row says why a rare set can be missed, not that the player is a tank', spec.includes(texts.en.loadout.specialsAfter) && !spec.includes(texts.en.loadout.twoPasses));
    party.sync(race('loadout again 2')); const end = party.sync({ stage: 'loadout party 1', runsPlanned: 600, runsDone: 10, candidatesLeft: 0 }), said = plain(panel.renderParts({ state: 'running', progress: { parts: end } }, t));
    check('party: the second pass by its player, only for one that has it, then the check of all', kinds(end) === '- auras done,Ann sets done,Ann specials done,Ann orders skipped,Bob sets skipped,Bob orders skipped,Bob again done,- party running' && /Bob: best sets again/.test(said) && /Whole party: at your real levels, with books/.test(said), kinds(end));
    for (const stage of ['auras 1', 'again 2', 'party 1']) check(`party: ${stage} is a loadout stage (no chart, its own name)`, L.isLoadoutStage('loadout ' + stage) && !/^#|undefined/.test(panel.stageLabel('loadout ' + stage, t, ['Ann', 'Bob'])));
    const round = { round: 1, stage: 'loadout auras 1', goal: 'wave', simHours: 90, coverage: 1, candidates: {}, pools: [{ key: 'free', contending: 2, paused: 0, size: 2, leaders: [{ id: 'x', player: 'Ann', desc: 'Ann critical_aura, Bob speed_aura', status: 'pending', hours: 12 }] }] };
    check('party: a split of the auras reads who holds what, by the game\'s names', /Ann: Critical Aura, Bob: Speed Aura/.test(plain(panel.renderRounds(round, t, names))) && /Who holds what/.test(plain(panel.renderRounds(round, t, names))), plain(panel.renderRounds(round, t, names)));
}

// ---- The rounds: who leads, and no gain ----
{
    const lead = (id, desc, reading) => ({ id, player: 'Ann', desc, status: 'pending', reading, low: reading - 7, high: reading + 7, buyerNet: reading, netLow: 1, netHigh: 2, readingSeeds: 16, seeds: 16, hours: 1200, cost: 0 });
    const round = { round: 2, stage: 'loadout sets 1', simHours: 5000, coverage: 1, candidates: { contending: 31, paused: 4 }, pools: [{ key: 'free', contending: 31, paused: 4, size: 672, leaders: [lead('a', 'Ann loadout critical_aura, toxic_pollen, entangle', 987654), lead('b', 'Ann loadout speed_aura, toxic_pollen, rejuvenate', 876543)] }] };
    const h = panel.renderRounds(round, t, names), text = plain(h);
    check('rounds: the leaders in order, by the game\'s names, and why there is no gain', /data-loadout-rounds/.test(h) && text.indexOf('Critical Aura, Toxic Pollen, Entangle') > 0 && text.indexOf('Speed Aura, Toxic Pollen, Rejuvenate') > text.indexOf('Critical Aura') && text.includes(texts.en.loadout.noFigure), text);
    check('rounds: no gain of the common level is shown', !/98[78]|87[67]/.test(h), h);
    check('rounds: with no figure of how far each stands behind, an older runner\'s, no column is made for it', !/data-behind/.test(h));
    const far = structuredClone(round); Object.assign(far.pools[0].leaders[0], { behind: 0, behindLow: null, behindHigh: null }); Object.assign(far.pools[0].leaders[1], { behind: -120000, behindLow: -190000, behindHigh: -50000 });
    const f = panel.renderRounds(far, t, names), ft = plain(f);
    check('rounds: each loadout\'s distance behind the best one with its margin, and the best one named so', (f.match(/data-behind/g) || []).length >= 1 && /-120/.test(ft) && /±/.test(ft) && !/98[78]|87[67]/.test(f), ft);
    check('no "so far" row in the chosen changes comes from its rounds', panel.soFarSteps(round, { stage: 'loadout sets 1' }).length === 0);
}

// ---- The results table ----
const level = (a, known, to) => ({ ability: A(a), known, to });
const FINAL = [
    { player: 'Ann', id: 'a', special: A('critical_aura'), abilities: ['toxic_pollen', 'natures_veil', 'entangle'].map(A), status: 'in', levels: [level('critical_aura', 40, 40), level('toxic_pollen', 50, 50)], books: 0, cost: 0, gain: 1900000, gainSe: 300000, payback: 0, seeds: 16, notTaken: 'better' },
    { player: 'Ann', id: 'b', special: A('speed_aura'), abilities: ['toxic_pollen', 'rejuvenate', 'entangle'].map(A), status: 'in', levels: [level('rejuvenate', 0, 34), level('entangle', 12, 30)], books: 212, cost: 64000000, costBound: 'upper', gain: -800000, gainSe: 300000, payback: 41.2, seeds: 16, step: 1 },
    { player: 'Ann', id: 'c', special: A('critical_aura'), abilities: ['precision', 'entangle'].map(A), status: 'out', levels: [level('precision', 0, 1)], books: 1, cost: 100000, gain: -500000, gainSe: 100000, payback: null, seeds: 16, notTaken: 'noPayback', quick: true },
    { player: 'Ann', id: 'd', special: null, abilities: ['precision'].map(A), status: 'noSeller', missing: A('precision'), notTaken: 'noSeller' },
    { player: 'Ann', id: 'e', special: null, abilities: ['entangle'].map(A), status: 'castsUnknown', notTaken: 'castsUnknown' },
];
const step = { kind: 'loadout', player: 'Ann', desc: 'Ann loadout speed_aura 40, toxic_pollen 50, rejuvenate 34, entangle 30', loadout: FINAL[1], versus: 58.3, cost: 64000000, costBound: 'upper', buyerNet: -800000, buyerNetSe: 300000, payback: 41.2, ops: [{ op: 'ability', player: 'Ann', index: 0, ability: A('speed_aura'), level: 40 }, { op: 'ability', player: 'Ann', index: 2, ability: A('rejuvenate'), level: 34 }], accepted: true };
const result = { goal: 'profit', players: ['Ann', 'Bob'], setups: [{ name: 'Ann' }, { name: 'Bob' }], basePerUser: 30000000, steps: [step], singles: [], overBudget: [], loadout: { Ann: { role: 'tank', stages: [{ stage: 'sets' }, { stage: 'specials' }, { stage: 'orders' }], best: [], final: FINAL }, Bob: { role: 'mage', stages: [{ stage: 'sets' }], best: [{ id: 'x' }] } } };
{
    const h = panel.renderResult(result, t, Date.now(), names), table = /<table[^>]*whatif-loadouts[^>]*>([^]*?)<\/table>/.exec(h)?.[1] ?? '', rows = [...table.matchAll(/<tr data-loadout[^]*?<\/tr>/g)].map((m) => [...m[0].matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((c) => plain(c[1])));
    check('results: the heading, and the columns of the design', /Best ability loadouts, Ann · at your real levels, each checked on fresh runs/.test(plain(h)) && [...table.matchAll(/<th[^>]*>([^]*?)<\/th>/g)].map((m) => plain(m[1])).join('|') === '#|Cast order|New to you|Gain per day today|Books|Cost|Pays back in');
    check('a free one: nothing new, no books, better today; its ± is the 99 % range (16 runs, t 2.947: 300k reads 890k)', rows[0]?.[1] === "Critical Aura · Toxic Pollen, Nature's Veil, Entangle" && rows[0][2] === 'nothing, you know them all' && /^1[.,]?900k ± 890k$/.test(rows[0][3]) && rows[0][4] === '0' && rows[0][6] === 'better today', JSON.stringify(rows[0]));
    check('one with books: levels from the one the character has now, 0 when it is not known, the upper figure, the days; the one in the plan has the one chip', rows[1]?.[1] === 'Speed Aura · Toxic Pollen, Rejuvenate, Entangle in the plan' && rows[1][2] === 'Rejuvenate 0 → 34, Entangle 12 → 30' && /^≤ /.test(rows[1][5]) && /^4[12] days$/.test(rows[1][6]) && (table.match(/in the plan/g) || []).length === 1, JSON.stringify(rows[1]));
    check('one that does not pay back: a dash; a first book alone reads 0 → 1', rows[2]?.[6] === '—' && rows[2][2] === 'Precision 0 → 1', JSON.stringify(rows[2]));
    check('one not measured says why, with no figure', /nothing sells the book of Precision/.test(rows[3]?.[2]) && rows[3].length === 3 && /casts a day unknown/.test(rows[4]?.[2]), JSON.stringify(rows.slice(3)));
    check('one read on the short first runs only says so, with a help mark; the others do not', /quick check/.test(rows[2]?.[1]) && (table.match(/data-quick/g) || []).length === 1 && table.includes('its books and gain are less sure'), JSON.stringify(rows.map((r) => r[1])));
    check('a tank in a party: one line under its table says a rare set can be missed', (h.match(/data-two-passes/g) || []).length === 1);
    check('a player whose final check has not come yet has no table (the first stages\' gains are no figure)', !/data-loadouts="Bob"/.test(h));
    check('the chosen change: the abilities by name with their levels, and how it was bought', /Speed Aura 40, Toxic Pollen 50, Rejuvenate 34, Entangle 30/.test(plain(h)) && h.includes('Ability loadout: bought before the race'), plain(h).slice(0, 600));
    const slots = [{ id: 'player1', name: 'Ann', json: JSON.stringify({ abilities: [{ abilityHrid: A('critical_aura'), level: 40 }, { abilityHrid: A('toxic_pollen'), level: 50 }, null, null, null], triggerMap: {} }) }];
    const got = panel.applyToSlots(slots, panel.opsFor(result, 'steps:1')), after = got.slots && JSON.parse(got.slots.player1).abilities;
    check('Apply puts the loadout in the page\'s slot', after?.[0]?.abilityHrid === A('speed_aura') && after[2]?.abilityHrid === A('rejuvenate') && after[2].level === 34, JSON.stringify(got));
    check('an older result, with no loadout search, is drawn as before', !/whatif-loadouts/.test(panel.renderResult({ ...result, loadout: undefined, steps: [] }, t, Date.now(), names)));
    for (const l of ['pt', 'zh']) check(`${l}: the results in the page's language`, plain(panel.renderResult(result, tOf(l), Date.now(), names)).includes(texts[l].loadout.title.replace('{{player}}', 'Ann')));
}
// ---- A party's table: by waves or by profit, and why the others were not taken ----
{
    const row = (id, more) => ({ player: 'Ann', id, party: true, special: A('speed_aura'), abilities: ['toxic_pollen', 'entangle'].map(A), status: 'in', levels: [level('entangle', 0, 11)], books: 12, cost: 5000000, gain: 4.1, gainSe: 0.2, payback: null, seeds: 16, hours: 50, rankedBy: 'wave', ...more });
    const final = [row('a', { chosen: true, step: true }), row('b', { gain: 3.9, tied: true, notTaken: 'tied' }), row('c', { gain: -2, notTaken: 'noGain' }), row('d', { gain: undefined, gainSe: undefined, status: 'noSeller', notTaken: 'noSeller' }), row('e', { gain: undefined, gainSe: undefined, status: 'overBudget', notTaken: 'overBudget' })];
    const of = (rows, l = 'en') => panel.renderResult({ ...result, steps: [], rankedBy: {}, loadout: { Ann: { stages: [{ stage: 'specials' }], best: [], final: rows } } }, tOf(l), Date.now(), names), cells = (h) => [...h.matchAll(/<tr data-loadout[^]*?<\/tr>/g)].map((m) => plain(m[0]));
    const h = of(final), c = cells(h);
    check('party table, a failed tier: the gain in waves under that heading, never "no change", no payback', h.includes(texts.en.col.partyGainWaves) && /4\.1 ± 0\.6/.test(c[0]) && !/no change/.test(c.join()) && h.includes(texts.en.loadout.titleNoteParty), c.join(' | '));
    check('party table: each one not taken says why, the chosen one does not', !/too close/.test(c[0]) && /too close to the best choice/.test(c[1]) && /no clear gain/.test(c[2]) && /nothing sells a book it needs/.test(c[3]) && /over the budget/.test(c[4]), c.join(' | '));
    const coin = of(final.map((r) => ({ ...r, rankedBy: undefined, ...(r.gain === undefined ? {} : { gain: r.gain * 1e6, gainSe: 1e5, payback: 1.2 }) })));
    check('party table, a tier it passes: Coin a day and the payback', coin.includes(texts.en.loadout.col.gain) && coin.includes(texts.en.loadout.col.gainTipParty) && !coin.includes(texts.en.col.partyGainWaves) && /4[.,]?100k/.test(plain(coin)), plain(coin).slice(0, 500));
    for (const l of ['pt', 'zh']) check(`${l}: the party table in the page's language`, of(final, l).includes(texts[l].loadout.why.tied));
}
const keys = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [at + k + ' ' + [...v.matchAll(/\{\{\w+\}\}/g)].map((m) => m[0]).sort()] : keys(v, at + k + '.')));
for (const l of ['pt', 'zh']) check(`${l}: every string of the block, with the same fields`, JSON.stringify(keys(texts[l].loadout)) === JSON.stringify(keys(texts.en.loadout)) && !!texts[l].lever.loadout?.desc);
check('no string is missing', !missing.size, [...missing].join(', '));
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
