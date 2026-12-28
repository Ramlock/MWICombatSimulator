// The runner's side of the tree page (docs/codebase/whatif-branches.md), loaded only when the runner was started with --branches (server.mjs). It reads what the runner
// holds of the search that runs and what the others left in their folders; it starts, stops and writes nothing.
//   GET /branches                         the page (?id=<search>&lng=en|pt|zh; else the search that runs or the newest, and the browser's language)
//   GET /branches/list                    [{ id, state, when, players }], the running one first
//   GET /branches/tree?id&lng&v           { v, state, sub, root, columns, names }; { v, state, sub, same: true } when `v` is what the page has
//   GET /branches/step?id&lng&step        { html }: the step's list of ruled out changes
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync, statSync } from 'node:fs';
import { readJsonOr, readLines } from '../files.mjs';
import { stepLists } from '../step-lists.mjs';
import { stageLabel } from '../../../src/whatif/panel.mjs';
import { branchModel } from './model.mjs';
import { LANGUAGES, listHtml, pageHtml, treeHtml, wordsOf } from './view.mjs';

// The page's own words and the game's names, from the files the public page loads (js/i18n.js holds the game's bundles in a script).
export function loadWords(root) {
    const read = (f) => readFileSync(path.join(root, f), 'utf8'), context = { document: { addEventListener() {} } };
    vm.runInNewContext(read('js/i18n.js') + '\n;globalThis.__bundles = { en: Wa.en.translation, pt: Pa, zh: Wa.zh.translation };', context);
    const locales = Object.fromEntries(Object.keys(LANGUAGES).map((l) => [l, JSON.parse(read(`locales/${l}/common.json`))])), made = new Map();
    return (lng) => { if (!made.has(lng)) made.set(lng, wordsOf(lng, locales, context.__bundles)); return made.get(lng); };
}

// runner: { root, dirOf(id), live(id) -> the running search's own record or null, running() -> its id or null, results() -> the saved searches, requestOf(dir), savedReport(id) }
// Returns answer(url, req) -> { status, json } or { status, html }.
export function createBranches(runner) {
    const words = loadWords(runner.root), stamp = (f) => { const s = statSync(f, { throwIfNoEntry: false }); return s ? `${s.mtimeMs}-${s.size}` : '0'; };
    let held = null; // the search last read, so a page that asks again reads no file twice: { v, search, players, model }
    function searchOf(id) {
        const dir = runner.dirOf(id), s = runner.live(id), saved = s ? null : runner.savedReport(id), lists = path.join(dir, 'changes.jsonl');
        if (!s && !saved) return null;
        const v = [id, s ? `r${s.partialVersion ?? 0}-${s.roundVersion ?? 0}-${s.progress?.checkingStage ?? ''}` : stamp(saved.file), stamp(lists)].join('|');
        if (held?.v !== v) {
            const search = s ? { state: 'running', result: s.partial ?? null, rounds: s.rounds.map((x) => x.r), first: s.round?.provisional ? s.round : null }
                : { state: saved.entry.stopped ? 'stopped' : 'done', result: readJsonOr(saved.file), rounds: readLines(path.join(dir, 'rounds.jsonl')) };
            Object.assign(search, { progress: s?.progress ?? readJsonOr(path.join(dir, 'progress.json')), lists: stepLists(readLines(lists)) });
            held = { v, search, players: search.result?.setups?.map((x) => x.name) ?? runner.requestOf(dir)?.players ?? [], model: branchModel(search) };
        }
        if (s) held.model.elapsed = s.progress?.elapsedSeconds ?? null;
        return held;
    }
    function list() {
        const id = runner.running(), now = id ? [{ id, state: 'running', when: null, players: runner.requestOf(runner.dirOf(id))?.players ?? [] }] : [];
        return [...now, ...runner.results().map((r) => ({ id: r.id, state: r.stopped ? 'stopped' : 'done', when: r.finished, players: r.players ?? [] }))];
    }
    return (url, req) => {
        const ask = (k) => url.searchParams.get(k), what = url.pathname.replace(/^\/branches\/?/, '');
        const lng = ask('lng') ?? String(req.headers['accept-language'] ?? '').slice(0, 2).toLowerCase(), w = words(Object.hasOwn(LANGUAGES, lng) ? lng : 'en');
        if (what === '') return { status: 200, html: pageHtml(w) };
        if (what === 'list') return { status: 200, json: list() };
        if (what !== 'tree' && what !== 'step') return { status: 404, json: { error: 'no such endpoint' } };
        const got = searchOf(String(ask('id')));
        if (!got) return { status: 404, json: { error: 'no such search' } };
        const { v, model, players, search } = got;
        if (what === 'step') { const i = Number(ask('step')); return { status: 200, json: { html: listHtml(model, i, search.lists.get(model.columns[i]?.stage), w, players, search.result) } }; }
        const { sub, root, columns } = treeHtml(model, w, players);
        return { status: 200, json: ask('v') === v ? { v, state: model.state, sub, same: true } : { v, state: model.state, sub, root, columns, names: model.columns.map((c) => stageLabel(c.stage, w.t)) } };
    };
}
