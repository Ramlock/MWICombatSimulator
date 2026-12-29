// Test: a dungeon in the What-if window without a browser (src/whatif/dungeonPanel.mjs and its places in panel.mjs; docs/codebase/whatif-dungeons.md, "In the
// window"): the tiers and goals a place has, what the request says of tokens, the figures of a dungeon per player, the run's worth, the four reasons a search was
// not made, the two columns of the chosen changes, the limits per player, and every text in English, Portuguese and Chinese. Made-up players and figures.
// The fields on the page itself: whatif-dungeon-page.mjs.
// Usage: node tools/test/run-tests.mjs whatif-dungeon-panel.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };

const P = await imp('src/whatif/panel.mjs');
const D = await imp('src/whatif/dungeonPanel.mjs');
const { flagArgs, requestShown } = await imp('src/whatif/request.mjs');
const actions = JSON.parse(read('src/combatsimulator/data/actionDetailMap.json'));
const LANGS = ['en', 'pt', 'zh'];
const texts = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(read(`locales/${l}/common.json`)).whatIf]));
const at = (o, key) => key.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
const bad = new Set();
const tOf = (lng) => (key, params = {}) => {
    const s = at(texts[lng], key);
    if (typeof s !== 'string') { bad.add(`${lng}: no text ${key}`); return '#' + key; }
    return s.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (params[k] === undefined) bad.add(`${lng}: ${key} asks for ${k}`); return String(params[k]); });
};
const t = tOf('en');
// A piece of the window as text: each number exact (its data-num), no tags.
const txt = (h) => h.replace(/<span data-num="([^"]+)"[^>]*>[^<]*<\/span>/g, '$1').replace(/<[^>]+>/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const shownText = (h) => h.replace(/<[^>]+>/g, '');
const tableRow = (h, i) => [...[...h.matchAll(/<tr[^>]*>([^]*?)<\/tr>/g)].filter((m) => /data-whatif-apply="steps:/.test(m[1]))[i][1].matchAll(/<td([^>]*)>([^]*?)<\/td>/g)];

// ---- The setup ----
check('the dungeons the Zone list offers, in the game\'s order, each up to T2', D.dungeonsOf(actions).map((d) => d.hrid.split('/').pop() + d.maxTier).join() === 'chimerical_den2,sinister_circus2,enchanted_fortress2,pirate_cove2,constellation_temple2', JSON.stringify(D.dungeonsOf(actions)));
check('the tier: kept where the place has it, T0 where it does not', D.tierAt('2', 2) === '2' && D.tierAt('3', 2) === '0' && D.tierAt('5', null) === '5' && D.tierAt('0', 2) === '0');
check('the goal: a dungeon\'s own goal is profit on a planet; the others stay', D.goalAt('runs', false) === 'profit' && D.goalAt('tokens', false) === 'profit' && D.goalAt('runs', true) === 'runs' && D.goalAt('exp', false) === 'exp' && D.goalAt('exp', true) === 'exp');
check('the token setting shows for profit in a dungeon only', D.tokensShown('profit', true) && !D.tokensShown('profit', false) && !['exp', 'runs', 'tokens'].some((g) => D.tokensShown(g, true)));
check('a goal the window has no words for reads as profit', ['profit', 'exp', 'runs', 'tokens', 'gold', undefined].map(D.goalWord).join() === 'profit,exp,runs,tokens,profit,profit');
{
    const slots = [{ id: '1', name: 'Alpha', json: '{"player":{}}' }], body = (tokens) => P.searchBody({ slots, goal: 'profit', budgets: { Alpha: 1 }, levers: ['equip'], zone: '/actions/combat/pirate_cove', tier: '1', tokens });
    check('the request: tokens go only when they count as 0, and reach the search and the summary bar', body('zero').options.tokens === 'zero' && !('tokens' in body('shop').options) && !('tokens' in body(undefined).options)
        && flagArgs(body('zero')).join(' ').includes('--tokens zero') && requestShown(body('zero')).tokens === 'zero' && !('tokens' in requestShown(body('shop'))));
}

// ---- The result: a party of three; the figures of result.dungeon are the party's ----
const perRun = { reward: 1500000, tokenValue: 400000, keysCost: 1100000, net: 400000, keys: { '/items/pirate_entry_key': 1, '/items/pirate_chest_key': 1 }, tokens: { '/items/pirate_token': { count: 400, value: 960, trade: { itemHrid: '/items/anchorbound_plate_body', count: 2000, price: 1000 } } }, shut: [], unknown: [], unpriced: [], tokensUnpriced: [] };
const dungeon = { seeds: 16, simHours: 800, coverage: 0.99, completed: 4800, failed: 96, completedPerHour: { v: 6.2912, pm: 0.0312 }, failedShare: { v: 0.0196, pm: 0.004 }, profitPerDay: { v: 90000000, pm: 1500000 }, profitTokensZeroPerDay: { v: -30000000, pm: 1500000 }, tokenValuePerDay: { v: 120000000, pm: 600000 }, expPerHour: { v: 1, pm: 0 }, deathsPerHour: { v: 0, pm: 0 }, perRun };
const step = (id, more) => ({ id, player: 'Alpha', desc: id, kind: 'equip', cost: 1e8, costPath: 'market', note: '', gainPerUser: 2e6, sePerUser: 2e5, buyerNet: 2e6, buyerNetSe: 2e5, payback: 50, runningCost: 1e8, accepted: true, ops: [], ...more });
const result = { goal: 'profit', players: ['Alpha'], setups: ['Alpha', 'Beta', 'Gamma'].map((name) => ({ name })), partySize: 3, zone: '/actions/combat/pirate_cove', tier: 1, basePerUser: 30000000, options: { tokens: 'shop' }, budgets: { Alpha: 1e9 }, singles: [], overBudget: [], changes: [], dungeon,
    steps: [step('head +1', { dungeon: { completedPerHour: { v: 6.4, pm: 0.03 }, failedShare: { v: 0.01, pm: 0.002 } } }), step('body +1', { dungeon: { completedPerHour: { v: 6.55, pm: 0.03 }, failedShare: null } }), step('a book')] };
const chipsOf = (h) => Object.fromEntries([...h.matchAll(/<span data-dungeon="(\w+)">([^]*?)<\/span><\/span>/g)].map((m) => [m[1], m[0]]));
const chip = (r, key) => D.dungeonChips(r, t).find((c) => c.includes(`data-dungeon="${key}"`)) ?? '';
{
    // 90 M, 120 M and -30 M a day over three players; the runs are the party's own count, so they are not divided.
    check('chips: profit, tokens and profit without tokens per player, a third of the party\'s', /^profit now, per player per day 30000000 ± 500000$/.test(txt(chip(result, 'profit'))) && /^tokens, per player per day 40000000 ± 200000$/.test(txt(chip(result, 'tokens'))) && /^profit with tokens at 0 -10000000 ± 500000$/.test(txt(chip(result, 'other'))), ['profit', 'tokens', 'other'].map((k) => txt(chip(result, k))).join(' | '));
    check('chips: the runs an hour as fine as their margin, never divided; the failed share in percent', shownText(chip(result, 'runs')) === 'completed runs per hour 6.29 ± 0.04' && shownText(chip(result, 'failed')) === 'failed runs 2% ± 0.4%', shownText(chip(result, 'runs')) + ' | ' + shownText(chip(result, 'failed')));
    check('a profit below zero without the tokens stands in the warning colour, one above does not', /whatif-chip-warn/.test(chip(result, 'other')) && !/whatif-chip-warn/.test(chip({ ...result, dungeon: { ...dungeon, profitTokensZeroPerDay: { v: 1, pm: 1 } } }, 'other')));
    const zero = { ...result, options: { tokens: 'zero' } };
    check('tokens counted as 0: the first chip is that profit, the last the one with the tokens traded', /^profit now, per player per day -10000000 /.test(txt(chip(zero, 'profit'))) && /^profit with tokens traded 30000000 /.test(txt(chip(zero, 'other'))));
    check('hover: the token\'s trade by its game name, the counts, the range', /anchorbound_plate_body, 2000 tokens each/.test(chip(result, 'tokens')) && /4800 runs completed and 96 failed/.test(chip(result, 'failed')) && /99 % range, from 800 simulated hours/.test(chip(result, 'profit')));
    check('any other place has no such chip, line or column', D.dungeonChips({ ...result, dungeon: undefined }, t).length === 0 && D.runLine({ ...result, dungeon: undefined }, t) === '' && D.stepHead({}, t) === '' && D.stepCells({}, {}) === '');
}
{
    const line = txt(D.runLine(result, t)), zero = txt(D.runLine({ ...result, options: { tokens: 'zero' } }, t));
    check('one run: the chests, the keys and what is left, per player; tokens at 0 are off the chests', line.startsWith('One completed run, per player: chests worth 1500000, keys 1100000, so 400000.') && zero.includes('chests worth 1100000, keys 1100000, so 0.'), line + ' | ' + zero);
    const odd = txt(D.runLine({ ...result, dungeon: { ...dungeon, perRun: { ...perRun, shut: ['/items/refined_chest'], unknown: ['/items/gem'], unpriced: ['/items/gem', '/items/cape', '/items/pirate_chest_key'] } } }, t));
    check('a chest left shut is named, and what has no known price: a reward that could be sold and a key, not an item nobody can sell', /holds: refined_chest\./.test(odd) && /No known price: gem, pirate_chest_key\./.test(odd), odd);
}
{
    const html = P.renderResult(result, t), row = (i) => tableRow(html, i).map((m) => [m[1], shownText(m[2])]), of = (i, mark) => row(i).find((c) => c[0].includes(mark))?.[1];
    check('chosen changes: each row\'s own runs an hour and failed share', of(0, 'data-step-runs') === '6.40 ± 0.03' && of(0, 'data-step-failed') === '1% ± 0.2%' && of(1, 'data-step-runs') === '6.55 ± 0.03', JSON.stringify([row(0), row(1)]));
    check('a figure that was not measured is a dash: no run ended, and a row never run as a whole', of(1, 'data-step-failed') === '—' && of(2, 'data-step-runs') === '—' && of(2, 'data-step-failed') === '—');
    const head = html.match(/<thead>([^]*?)<\/thead>/)[1], cols = (s) => (s.match(/<t[hd][ >]/g) || []).length;
    check('the head has as many cells as a row, in a dungeon and elsewhere', cols(head) === row(0).length && head.includes('Runs/h') && (() => { const h = P.renderResult({ ...result, dungeon: undefined }, t); return cols(h.match(/<thead>([^]*?)<\/thead>/)[1]) === tableRow(h, 0).length && !h.includes('data-step-runs'); })());
    for (const goal of ['runs', 'tokens']) {
        const h = P.renderResult({ ...result, goal, steps: result.steps.map((x) => ({ ...x, buyerNet: null, buyerNetSe: null, payback: null })) }, t); // as the core writes them for a goal with no buyer
        check(`goal ${goal}: its own gain column, and no buyer's gain or payback figure`, h.includes(texts.en.col[goal === 'runs' ? 'partyGainRuns' : 'partyGainTokens']) && !h.includes(`>${texts.en.col.partyGain}<`) && tableRow(h, 0).filter((m) => shownText(m[2]) === '—').length === 2, JSON.stringify(tableRow(h, 0).map((m) => shownText(m[2]))));
    }
}
{
    // The core's bar for a goal with no buyer is the party's: 0.75 over three players is 0.25.
    const ruled = (goal, more) => txt(P.renderResult({ ...result, goal, changes: [{ id: 'x', player: 'Alpha', desc: 'legs +1', kind: 'equip', cost: 1, state: 'out', party: null, buyer: null, payback: null, why: { round: 2, stage: 'screen', bar: 0.75, pct: 1, ...more } }] }, t));
    check('a ruled-out change names the limit per player, as the gains are', ruled('runs', { out: 'bar' }).includes('of the completed runs per hour (0.25)') && ruled('tokens', { out: 'bar', bar: 600000 }).includes('of a player\'s token value per day (200000)') && ruled('runs', { out: 'near', runs: 8 }).includes('(0.25): still too near') && ruled('profit', { out: 'bar', bar: 600000 }).includes('(600000)'), ruled('runs', { out: 'bar' }).slice(-300));
    const limit = (goal, v) => txt(P.renderRoundChips({ goal, round: 1, pools: [], candidates: {}, limit: { pct: 1, by: { Alpha: v } } }, t));
    check('the round\'s limit reads in the goal\'s unit', limit('runs', 0.0629).includes('0.0629 runs an hour') && limit('tokens', 400000).includes(texts.en.rounds.limitDay.split('}}')[1].trim()), limit('runs', 0.0629));
}

// ---- A tier the party fails: before and after, the changes in waves ----
const fails = { ...dungeon, completed: 0, failed: 320, completedPerHour: { v: 0, pm: 0 }, failedShare: { v: 1, pm: 0 }, wave: { v: 24.26, pm: 0.18 }, lastWave: 60, failing: true, failedLimit: 0.05 };
const waveStep = (id, waves, more) => step(id, { rankedBy: 'wave', gainPerUser: waves, sePerUser: 0.12, buyerNet: undefined, buyerNetSe: undefined, payback: null, dungeon: { completedPerHour: { v: 0, pm: 0 }, failedShare: { v: 1, pm: 0 }, wave: { v: 24.26 + waves, pm: 0.2 }, lastWave: 60 }, ...more });
const after = (share, wave) => ({ ...fails, failedShare: { v: share, pm: 0.01 }, wave: { v: wave, pm: 0.3 }, failing: share > 0.05 });
const FAILS = (more = {}) => ({ ...result, dungeon: fails, rankedBy: { screen: 'wave', result: 'wave' }, basePerUser: 24.26, steps: [waveStep('head +1', 3.41), waveStep('body +1', 2.1)], ...more });
{
    const block = (r, running = false) => { const h = P.renderResult(r, t, Date.now(), null, running); return { h, said: txt(/<div class="[^"]*whatif-callout[^"]*" data-failing="\w+">[^]*?<\/div>/.exec(h)?.[0] ?? ''), kind: /data-failing="(\w+)"/.exec(h)?.[1] }; };
    const still = block(FAILS({ dungeon: { ...fails, after: after(0.62, 51.4) } })), passes = block(FAILS({ rankedBy: { result: 'profit' }, dungeon: { ...fails, after: after(0.02, 60.4) } })), none = block(FAILS({ steps: [] })), now = block(FAILS({ steps: [] }), true);
    check('a failed tier: how many runs fail and the wave they reach, before and with the changes', still.kind === 'still' && /As it stands, 100 ?% of its runs fail and they reach wave 24\.\d+ ± 0\.\d+ of 60/.test(still.said) && /still fails: 62 ?% ± 1 ?% fail, at wave 51\.0/.test(still.said), still.said);
    // The ranking counts a completed run as wave 61; the player reads the last wave there is, or that every run is completed.
    const waveOf = (share, wave, lng = 't') => shownText(tableRow(P.renderResult(FAILS({ steps: [waveStep('head +1', 3, { dungeon: { completedPerHour: { v: 5, pm: 0.1 }, failedShare: share === null ? null : { v: share, pm: 0 }, wave: wave === null ? null : { v: wave, pm: 0.02 }, lastWave: 60 } })] }), lng === 't' ? t : tOf(lng)), 0).find((m) => m[1].includes('data-step-wave'))[2]);
    check('a wave the dungeon does not have is never shown: a word when every run is completed, else a completed run counts as the last wave', LANGS.every((l) => waveOf(0, 61, l) === texts[l].dungeon.finished) && waveOf(0.0001, 60.999) === '60.00 ± 0.02' && waveOf(0.1, 57.9) === '57.00 ± 0.02' && waveOf(1, 24.26) === '24.26 ± 0.02' && waveOf(null, null) === '—', [waveOf(0, 61), waveOf(0.0001, 60.999), waveOf(0.1, 57.9), waveOf(1, 24.26), waveOf(null, null)].join(' | '));
    const loses = (more) => P.renderResult(FAILS({ rankedBy: { screen: 'wave', result: 'profit' }, basePerUser: -9e9, basePm: 1, ...more }), t).includes(texts.en.result.baseLoses);
    check('a failed tier has no line on losing money at base; a tier the party passes has it', !loses({}) && !loses({ dungeon: { ...fails, after: after(0.02, 60.4) } }) && loses({ dungeon }));
    check('one the changes get through says so; one with no change found says that, but not while the search runs', passes.kind === 'passes' && /it passes: 2 ?%/.test(passes.said) && !/still fails/.test(passes.said) && /No change was found that takes it further/.test(none.said) && now.kind === 'now' && !/No change was found/.test(now.said), [passes.said, none.said, now.said].join(' | '));
    check('it names the limit and what the changes were ranked by; a tier the party passes has no such block', /5 ?% of the runs or fewer fail/.test(still.said) && /ranked by how many waves further/.test(still.said) && !/data-failing/.test(P.renderResult(result, t)), still.said);
    // The base figure of a search told by the waves is a wave; of one that ends on the profit, Coin: a gain in waves is far below that Coin's floor and still no "no change".
    for (const [what, r] of [['still fails', FAILS()], ['passes', FAILS({ basePerUser: 30000000, rankedBy: { screen: 'wave', result: 'profit' } })]]) {
        const row = tableRow(P.renderResult(r, t), 0).map((m) => [m[1], shownText(m[2])]);
        check(`${what}: a change's gain is in waves, with no buyer's gain and no payback, and its row has the wave the party reaches`, row.some(([, x]) => /^3\.4\d* ± 0\.\d+ waves$/.test(x)) && row.filter(([, x]) => x === '—').length === 2 && /^27\.\d+ ± 0\.\d+$/.test(row.find(([a]) => a.includes('data-step-wave'))?.[1] ?? ''), JSON.stringify(row));
    }
    const h = P.renderResult(FAILS(), t), cols = (s) => (s.match(/<t[hd][ >]/g) || []).length;
    check('its head has as many cells as a row; a tier the party passes has no wave column', cols(h.match(/<thead>([^]*?)<\/thead>/)[1]) === tableRow(h, 0).length && !/data-step-wave/.test(P.renderResult(result, t)));
    const conf = txt(P.renderResult(FAILS({ confirmation: { gainPerUser: 5.2, sePerUser: 0.2, cost: 2e8, payback: null } }), t));
    check('the gain column is headed by the waves when they ranked every change, by the search\'s goal when they did not', h.match(/<thead>([^]*?)<\/thead>/)[1].includes(texts.en.col.partyGainWaves) && !P.renderResult(result, t).match(/<thead>([^]*?)<\/thead>/)[1].includes(texts.en.col.partyGainWaves));
    const five = tableRow(P.renderResult(FAILS({ steps: [waveStep('head +1', 5, { sePerUser: 0.03 })] }), t), 0).map((m) => shownText(m[2]));
    check('a gain of whole waves keeps the decimals its error has', five.includes('5.00 ± 0.03 waves'), five.join(' | '));
    check('the confirmation says how many waves further, not Coin a day', /how much further the party gets: 5\.2\d* ± 0\.2 waves/.test(conf) && !conf.includes(texts.en.result.oldSplit), conf.slice(-500));
    const change = (more) => txt(P.renderResult(FAILS({ changes: [{ id: 'x', player: 'Alpha', desc: 'legs +1', kind: 'equip', cost: 1, state: 'out', party: { v: 0.05, pm: 0.11 }, buyer: null, payback: null, rankedBy: 'wave', why: { round: 2, stage: 'screen', bar: 0.75, pct: 1, out: 'bar' } }], ...more }), t));
    check('a ruled-out change names the limit in waves, per party', change({}).includes('% of the mean wave the party reaches (0.25)'), change({}));
    const rounds = { goal: 'wave', round: 1, stage: 'screen', pools: [{ key: 'free', contending: 1, paused: 0, size: 1, leaders: [{ id: 'a', player: 'Alpha', desc: 'legs +1', status: 'confirmed', reading: 2.4, low: 2, high: 2.8, readingSeeds: 16, seeds: 16, hours: 800, cost: 1 }] }], candidates: {}, limit: { pct: 1, by: { Alpha: 0.24 } } };
    check('a round by waves: its limit and its column are in waves, and the "so far" row too', txt(P.renderRoundChips(rounds, t)).includes('0.24 waves') && P.renderRounds(rounds, t).includes(texts.en.col.partyGainWaves) && P.soFarSteps(rounds, { stage: 'screen' })[0]?.rankedBy === 'wave', txt(P.renderRoundChips(rounds, t)));
}

// ---- The four reasons a search was not made ----
const REFUSED = [
    ['keys-over-chests', { chests: 1500000, keys: 1600000, tokens: 'shop' }, ['keys cost 1600000', 'chests are worth 1500000,']],
    ['keys-over-chests', { chests: 1100000, keys: 1200000, tokens: 'zero' }, ['keys cost 1200000', 'worth 1100000 with tokens at 0']],
    ['failed-runs', { failedShare: { v: 0.2, pm: 0.01 }, limit: 0.05 }, ['20 % of the runs fail', 'limit of 5 %']],
    ['no-run', {}, ['completed no run']],
    ['no-token-price', { tokens: ['/items/constellation_token'] }, ['known price: constellation_token']],
];
for (const [reason, more, words] of REFUSED) {
    const r = { ...result, steps: [], refused: { reason, ...more }, ...(reason === 'keys-over-chests' ? { dungeon: { perRun } } : {}) }, h = P.renderResult(r, t), said = txt(h).replace(/(\d)%/g, '$1 %');
    check(`refused, ${reason}${more.tokens === 'zero' ? ' with tokens at 0' : ''}: said with its figures, and no table of a search`, said.includes('No change was searched.') && words.every((w) => said.includes(w)) && h.includes(`data-refused="${reason}"`) && !h.includes('<table') && !h.includes('data-no-steps'), said);
    check(`refused, ${reason}: ${r.dungeon.seeds ? 'the measured figures stand' : 'nothing was measured, so no figure is made up'}, and what a run is worth`, h.includes('data-dungeon="runs"') === Boolean(r.dungeon.seeds) && h.includes('data-dungeon-run') && !/NaN|undefined/.test(h), said);
}
check('a reason this window does not know still says no change was searched', /No change was searched\.<\/b> later-reason/.test(D.refusedBlock({ refused: { reason: 'later-reason' } }, t)) && D.refusedBlock(result, t) === '');

// ---- The texts ----
for (const lng of LANGS) {
    const tl = tOf(lng), pages = [result, { ...result, options: { tokens: 'zero' }, dungeon: { ...dungeon, perRun: { ...perRun, shut: ['/items/a'], unpriced: ['/items/b'], unknown: ['/items/b'], tokens: { '/items/x': { trade: null } } } } }, { ...result, goal: 'runs' }, { ...result, goal: 'tokens' }, FAILS({ steps: [] }), FAILS({ dungeon: { ...fails, after: after(0.62, 51.4) }, confirmation: { gainPerUser: 5.2, sePerUser: 0.2, cost: 2e8, payback: null } }), FAILS({ dungeon: { ...fails, after: after(0.02, 60.4) } }), ...REFUSED.map(([reason, more]) => ({ ...result, refused: { reason, ...more } }))].map((r) => P.renderResult(r, tl));
    D.goalWord && ['profit', 'exp', 'runs', 'tokens'].forEach((g) => tl('goal.' + g));
    P.renderProgress({ state: 'running', progress: { stage: 'dungeon', runsDone: 1, runsPlanned: 16 } }, tl);
    tl('dungeon.dungeons', { n: 5 }); tl('dungeon.planets'); tl('dungeon.zones'); tl('places.dungeonGoal');
    check(`${lng}: every page of a dungeon has its words, each with its figures`, ![...bad].some((b) => b.startsWith(lng)) && pages.every((h) => !/#dungeon|undefined|NaN/.test(h)), [...bad].join('; '));
}
{
    const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v]] : flat(v, p + k + '.'))), holes = (s) => [...s.matchAll(/\{\{\w+\}\}/g)].map((m) => m[0]).sort().join();
    const en = flat(texts.en.dungeon), off = ['pt', 'zh'].flatMap((l) => en.filter(([k, v]) => { const s = at(texts[l].dungeon, k); return typeof s !== 'string' || s === v || holes(s) !== holes(v); }).map(([k]) => l + ' ' + k));
    check('Portuguese and Chinese have every text of the dungeon block, translated, with the same figures in it', en.length > 30 && off.length === 0, off.join());
    const keys = [...read('index.html').matchAll(/(?:data-i18n(?:-title)?="common:whatIf\.|data-whatif-tip=")([\w.]+)"/g)].map((m) => m[1]), none = keys.flatMap((k) => LANGS.filter((l) => typeof at(texts[l], k) !== 'string').map((l) => l + ' ' + k));
    check('every text the window\'s own fields ask for exists in the three languages', keys.includes('dungeon.tokensTip') && keys.includes('goal.runs') && none.length === 0, none.join());
}
console.log(failed ? `${failed} FAILED` : 'PASS');
process.exit(failed ? 1 : 0);
