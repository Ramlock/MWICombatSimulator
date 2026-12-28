// Test: the tree of a What-if search (tools/whatif/branches/) and the full list of changes the search keeps for every step (tools/whatif/step-lists.mjs), on the
// synthetic simulation: a search with two steps, the same one stopped inside its second step and resumed, one saved without the lists, and the page on a real runner.
// Usage: node tools/test/run-tests.mjs whatif-branches.mjs [-- --keep <folder>]        Exit code 0 on pass, 1 on fail. --keep: leaves the made-up searches there (for the pictures).
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (f) => import(pathToFileURL(path.join(root, f)).href);
const { loadScenario, runSynthetic } = await imp('tools/whatif/synthetic.mjs');
const { createStepLists, stepLists } = await imp('tools/whatif/step-lists.mjs');
const { branchModel, wholeOf, CLOSE } = await imp('tools/whatif/branches/model.mjs');
const { loadWords } = await imp('tools/whatif/branches/routes.mjs');
const { treeHtml, listHtml } = await imp('tools/whatif/branches/view.mjs');
const { WORDS } = await imp('tools/whatif/branches/words.mjs');
const { createRunner } = await imp('tools/whatif/runner/server.mjs');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ---- The words ----
check('words: the three languages have the same keys, none empty', ['pt', 'zh'].every((l) => Object.keys(WORDS[l]).sort().join() === Object.keys(WORDS.en).sort().join() && Object.values(WORDS[l]).every(Boolean)));

// ---- The lists on their own ----
{
    const out = [], l = createStepLists((r) => out.push(r)), e = (id, state = 'out') => ({ id, desc: id, state, party: { v: 1234.56789, pm: null }, why: state === 'out' ? { out: 'bar', round: 1, stage: 'screen' } : null });
    l.round('foods', [e('f')]); l.end();
    check('lists: the foods and drinks races keep none', out.length === 0);
    l.round('screen', [e('a', 'leader'), e('b', 'leader'), e('c'), e('d')]); l.refuse('b', 'loss'); l.refuse('d', 'slow');
    l.round('screen', [e('a', 'leader'), e('c')]); // b failed its check after the first race: the step's next race does not hold it
    l.end({ taken: ['a'], next: new Set(['c', 'd']) }); l.end();
    const by = Object.fromEntries((out[0]?.changes ?? []).map((x) => [x.id, x]));
    check('lists: one write for a step, however many races and ends it has', out.length === 1 && out[0].stage === 'screen' && !out[0].unfinished);
    check('lists: what joined, what its check left out (also when a later race no longer holds it), what pays back too slowly, what goes on', by.a?.taken === true && by.b?.state === 'refuted' && by.b.goesOn === false && by.c?.why?.out === 'bar' && by.c.goesOn === true && by.d?.state === 'overPayback', JSON.stringify(by));
    check('lists: figures to 6 digits', by.c?.party.v === 1234.57);
    const whole = { stage: 'screen', changes: [1] }, half = { stage: 'screen', unfinished: true, changes: [2] };
    check('lists: read back, the later line of a step stands, but half a step never replaces its whole list', stepLists([half, whole]).get('screen') === whole && stepLists([whole, half]).get('screen') === whole && stepLists([null, { stage: 'x' }]).size === 0);
}

// ---- A search with two steps, whole ----
const scenario = loadScenario(path.join(root, 'tools/test/synthetic/scenario.json'));
const quiet = console.log, run = async (...a) => { console.log = () => {}; try { return await runSynthetic(scenario, { 'max-steps': 2 }, ...a); } finally { console.log = quiet; } };
const one = await run({}), names = scenario.players.map((p) => p.name);
const searchOf = (r, extra = {}) => ({ state: r.result.incomplete ? 'stopped' : 'done', progress: r.lastProgress, result: r.result, rounds: r.rounds, lists: stepLists(r.lists), ...extra });
const m = branchModel(searchOf(one)), stages = one.lists.map((l) => l.stage);
check('search: two steps joined, and one list each, in order, then the race that took nothing', one.result.steps.length === 2 && stages.join() === 'screen,greedy step 1,greedy step 2', `${one.result.steps.length} ${stages.join()}`);
check('search: every list holds every change its step raced, once', one.lists.every((l) => { const last = one.rounds.filter((r) => r.stage === l.stage).pop(), ids = l.changes.map((c) => c.id); return ids.length >= last.candidates.total && new Set(ids).size === ids.length; }));
check('search: every change that is out says why, in its own step', one.lists.every((l) => l.changes.every((c) => c.state !== 'out' || (c.why?.out && c.why.stage === l.stage))));
check('tree: one column per step, the joined change on top, then the ones close behind', m.columns.map((c) => c.status).join() === 'taken,taken,none' && m.columns.slice(0, 2).every((c, i) => c.cards[0].kind === 'taken' && c.cards[0].id === one.result.steps[i].id && c.cards.slice(1).every((x) => x.kind === 'close')), JSON.stringify(m.columns.map((c) => [c.status, c.cards.map((x) => x.kind)])));
check('tree: a column\'s cards and its ruled out count add up to the step\'s list', m.columns.every((c, i) => { const l = one.lists[i].changes; return c.cards.filter((x) => x.kind === 'close').length + c.ruled === l.filter((x) => !x.taken).length && c.cards.length <= CLOSE + 1; }));
check('tree: a joined step shows its fresh reading, and the whole branch adds the steps up', (() => { const [a, b] = one.result.steps, w = m.columns[1].cards[0].whole; return m.columns[0].cards[0].gain.v === a.fresh.gainPerUser && Math.abs(w.gain.v - a.fresh.gainPerUser - b.fresh.gainPerUser) < 1e-6 && w.cost === a.cost + b.cost; })());
check('tree: a branch with a part that has no figure has no total', wholeOf([{ gain: { v: 1, pm: 1 }, cost: 1 }, { gain: null, cost: 1 }]) === null);

const words = loadWords(root), en = words('en'), shown = treeHtml(m, en, names);
check('page: the old item and the new one are named with the game\'s words, no internal id', /→/.test(shown.columns[0]) && !/_/.test(text(shown.columns.join(' '))), text(shown.columns[0]));
check('page: a joined step shows its gain, its margin and its payback; the second one its whole branch', /\+.*±.*a day each/.test(text(shown.columns[0])) && /Whole branch/.test(shown.columns[1]) && !/Whole branch/.test(shown.columns[0]), text(shown.columns[0]));
for (const l of ['en', 'pt', 'zh']) { const html = treeHtml(m, words(l), names).columns.join('') + listHtml(m, 0, stepLists(one.lists).get('screen'), words(l), names, one.result); check(`page: every word is there in ${l}`, !/undefined|NaN|\{\w|result\.ch|progress\./.test(text(html)), text(html).slice(0, 400)); }
{
    const html = listHtml(m, 0, stepLists(one.lists).get('screen'), en, names, one.result), rows = (html.match(/<tr data-id/g) || []).length;
    check('page: the list a step\'s count opens has as many rows as the count says, each with its reason', rows === m.columns[0].ruled && rows > 0 && !/<td><\/td>/.test(html) && /best case under|beaten by|cannot pay back/.test(html), `${rows} of ${m.columns[0].ruled}`);
    const others = one.lists[0].changes.filter((c) => !c.taken && !c.why && c.goesOn === false && ['leader', 'contending', 'paused'].includes(c.state)), rowOf = (id) => html.split('<tr data-id="').find((r) => r.startsWith(id + '"')) ?? '';
    check('page: a change that left because another level for its place joined says which one, never that it leads', others.length > 0 && others.every((c) => /joined instead<[/]td>/.test(rowOf(c.id))) && !/>leading</.test(html), others.map((c) => text(rowOf(c.id))).join(' | '));
}

// ---- The same search stopped inside its second step, then resumed ----
let live = null;
const cut = await run({ onRound: (r, stop) => { if (r.stage === 'greedy step 1' && !r.provisional && r.round === 1) stop.requested = true; } });
const half = branchModel(searchOf(cut));
check('stopped: the first step has its whole list, the second one is kept as far as it got', cut.lists.map((l) => l.stage + (l.unfinished ? ' half' : '')).join() === 'screen,greedy step 1 half' && half.columns[1]?.status === 'stopped', JSON.stringify(cut.lists.map((l) => [l.stage, l.unfinished])));
check('stopped: the page says so over the list', /as its last round left it/.test(listHtml(half, 1, stepLists(cut.lists).get('greedy step 1'), en, names, cut.result)));
const back = await run({ records: cut.records, aux: cut.aux, onRound: (r) => { if (r.stage === 'greedy step 1' && !r.provisional) live ??= r; } });
const file = [...cut.lists, ...back.lists], again = branchModel(searchOf(back, { rounds: [...cut.rounds, ...back.rounds], lists: stepLists(file) }));
check('resumed: the lists are the uninterrupted search\'s, and so is the tree', JSON.stringify([...stepLists(file).values()].map((l) => l.changes)) === JSON.stringify(one.lists.map((l) => l.changes)) && JSON.stringify(again.columns) === JSON.stringify(m.columns));

// ---- While it runs ----
{
    const upTo = one.rounds.filter((r) => r.stage === 'screen' || (r.stage === 'greedy step 1' && r.round <= 1)), partial = { ...one.result, steps: one.result.steps.slice(0, 1) };
    const now = branchModel({ state: 'running', progress: { elapsedSeconds: 2460 }, result: partial, rounds: upTo, lists: stepLists(one.lists.slice(0, 1)) }), col = now.columns[1], html = treeHtml(now, en, names);
    check('running: the step that runs is being decided, its best change leads, the others are measured', col.status === 'deciding' && col.cards.length > 0 && col.cards.every((c) => c.kind === 'weighed') && col.cards[0].lead && /leader/.test(html.columns[1]) && /ruled out so far/.test(html.columns[1]));
    check('running: the head names the step and the minutes', html.sub === 'Change 2: running · 41 min in', html.sub);
    check('running: a list of the running step comes at its end', /saved when this step ends/.test(listHtml(now, 1, undefined, en, names)));
    const first = branchModel({ state: 'running', result: partial, rounds: one.rounds.filter((r) => r.stage === 'screen'), first: { ...live, provisional: true } });
    check('running: a first look at a step draws it before its first round has ended', first.columns.length === 2 && first.columns[1].status === 'deciding');
    check('running: before any step there is only the setup', branchModel({ state: 'running' }).columns.length === 0 && /Foods and drinks first/.test(treeHtml(branchModel({ state: 'running' }), en).sub));
}

// ---- A search saved without the lists, and the page on a runner ----
const old = branchModel(searchOf(one, { lists: new Map() }));
check('no lists: the search still draws, with the same joined changes and a count', old.columns.map((c) => c.cards[0]?.id).slice(0, 2).join() === m.columns.map((c) => c.cards[0]?.id).slice(0, 2).join() && old.columns[0].ruled > 0 && !old.columns[0].kept);
const at = process.argv.indexOf('--keep'), keep = at > 0 ? path.resolve(process.argv[at + 1]) : null, tmp = keep ?? mkdtempSync(path.join(os.tmpdir(), 'whatif-branches-'));
const lines = (list) => list.map((x) => JSON.stringify(x) + '\n').join('');
const save = (id, name, r, rounds, lists) => {
    const dir = path.join(tmp, id); mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, name), JSON.stringify(r.result)); writeFileSync(path.join(dir, 'rounds.jsonl'), lines(rounds)); writeFileSync(path.join(dir, 'progress.json'), JSON.stringify({ ...r.lastProgress, elapsedSeconds: 1500 }));
    if (lists) writeFileSync(path.join(dir, 'changes.jsonl'), lines(lists));
};
save('aaaaaaaaaaaa', 'result.json', back, [...cut.rounds, ...back.rounds], file); save('bbbbbbbbbbbb', 'result.json', one, one.rounds, null); save('cccccccccccc', 'partial.json', cut, cut.rounds, cut.lists);
const plain = createRunner({ resultsDir: tmp, lowPriority: false }), dev = createRunner({ resultsDir: tmp, lowPriority: false, branches: true });
try {
    const off = await plain.listen(0), url = await dev.listen(0), get = async (p, u = url) => { const r = await fetch(u + p); return { status: r.status, body: /json/.test(r.headers.get('content-type')) ? await r.json() : await r.text() }; };
    check('runner: without the switch there is no such page, and nothing of it', (await get('branches', off)).status === 404 && (await get('branches/list', off)).status === 404 && (await get('branches/tree?id=aaaaaaaaaaaa', off)).status === 404);
    const page = await get('branches?lng=pt');
    check('runner: with it the page is served, dark, in the language asked for', page.status === 200 && /color-scheme:dark/.test(page.body) && /lang="pt"/.test(page.body) && page.body.includes(WORDS.pt.title));
    const list = (await get('branches/list')).body, tree = (await get('branches/tree?id=aaaaaaaaaaaa')).body, same = (await get('branches/tree?id=aaaaaaaaaaaa&v=' + encodeURIComponent(tree.v))).body;
    check('runner: the saved searches are listed, the stopped one as stopped', list.length === 3 && list.find((x) => x.id === 'cccccccccccc')?.state === 'stopped');
    check('runner: the resumed search\'s tree is the model\'s, and an unchanged one is not sent again', JSON.stringify(tree.columns) === JSON.stringify(shown.columns) && same.same === true && !same.columns);
    check('runner: the search with no lists opens and says they were not kept', (await get('branches/tree?id=bbbbbbbbbbbb')).body.columns.length === 3 && /saved without the list/.test((await get('branches/step?id=bbbbbbbbbbbb&step=0')).body.html));
    check('runner: a search or a step that is not there', (await get('branches/tree?id=dddddddddddd')).status === 404 && (await get('branches/tree?id=..')).status === 404 && (await get('branches/step?id=aaaaaaaaaaaa&step=99')).body.html === '');
} finally { await plain.close(); await dev.close(); if (!keep) rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
