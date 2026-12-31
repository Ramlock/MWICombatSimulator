// The rules of the What-if window that hold in every state (docs/codebase/whatif-window-states.md), written once: whatif-walk-page.mjs and its sisters put
// `walkInPage` into the page before the page's own scripts, and it looks at what is on show, never at the window's code.
//   __walk.look()             the rules on the window as it stands -> [{ rule, what }]
//   __walk.press()            every open-and-close button on show is pressed twice: each press changes something besides the button, the second puts it back
//   __walk.record(texts)      the figures on show against the search's own stored record (a window at rest: stopped, finished, reopened)
//   __walk.rows()             the rows of Search progress: [{ kind, label, phase, round }]; phase: waiting, skipped, no-round, rounds, checking, running (a part that is no race), done, ended, halted
//   __walk.found, __walk.seen the faults found by the sampler (every SAMPLE_MS while the window is open, each once, with the state it was in), and the states it saw
// texts: { <language>: the whatIf block of locales/<language>/common.json }.
export const SAMPLE_MS = 150;
export function walkInPage(texts, sampleMs) {
    const $ = (sel, from = document) => from.querySelector(sel), $$ = (sel, from = document) => [...from.querySelectorAll(sel)];
    const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const modal = () => document.getElementById('whatIfModal'), at = (id) => document.getElementById(id);
    const text = (e) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const language = () => (window.i18next?.language ?? 'en').slice(0, 2), T = () => texts[language()] ?? texts.en;
    const state = () => at('whatIfState')?.dataset.state;
    const leaves = (from) => { const out = [], w = document.createTreeWalker(from, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const s = w.currentNode.nodeValue.trim(); if (s && shown(w.currentNode.parentElement)) out.push([s, w.currentNode.parentElement]); } return out; };
    const rowEls = () => $$('#whatIfProgress tr.whatif-part').filter(shown);
    const RACES = ['foods', 'drinks', 'screen', 'step'];
    const isRace = (kind) => RACES.includes(kind) || kind.startsWith('loadout-');
    const phaseOf = (tr) => {
        const s = tr.dataset.state, chip = text($('.whatif-chip', tr.children[2])), checks = !!$('.whatif-part-what:not([data-left-out])', tr);
        if (s === 'running') return checks ? 'checking' : !isRace(tr.dataset.kind) ? 'running' : Number(text(tr.children[3])) > 1 ? 'rounds' : 'no-round';
        return s === 'done' && chip === T().progress.st.ended ? 'ended' : s;
    };
    const rowOf = (tr) => ({ kind: tr.dataset.kind, label: text($('.whatif-part-label b', tr)), phase: phaseOf(tr), round: Number(text(tr.children[3])) || 0 });
    // Which kind of part the list on show is of: the part that ran when its changes were first seen (a list left on show was drawn first under its own part).
    const kindGroup = (kind) => (kind.startsWith('loadout-') ? 'loadout' : ['screen', 'step'].includes(kind) ? 'changes' : kind), owners = new Map();
    const listKind = (box, running) => {
        const ids = $$('tr[data-cand]', box).map((tr) => tr.dataset.cand);
        if (!ids.length) return null;
        for (const id of ids) if (!owners.has(id)) owners.set(id, new Set([kindGroup(running)]));
        const own = ids.map((id) => owners.get(id));
        return own.some((o) => o.has(kindGroup(running))) ? kindGroup(running) : [...own[0]][0];
    };
    const stageOfRow = (row) => (row.kind === 'step' ? 'greedy step ' + ((/\d+/.exec(row.label)?.[0] ?? 0) - 1) : row.kind);
    const hasDigit = (e) => /\d/.test(text(e));
    const runs = new Map(); // the most runs each row has shown
    let wideSince = null, apart = new Map();
    let order = []; // the rows in the order they were first seen running

    const RULES = {
        // What is on show belongs to the part that runs, or its own row's button opened it.
        owner(say) {
            if (state() !== 'searching' || shown(at('whatIfBack'))) return;
            const running = rowEls().map((tr) => ({ tr, ...rowOf(tr) })).find((r) => r.tr.dataset.state === 'running');
            if (!running) return;
            const opened = rowEls().filter((tr) => $('[data-whatif-chart][aria-pressed="true"]', tr)).map((tr) => stageOfRow(rowOf(tr)));
            for (const e of $$('#whatIfCharts .whatif-chart-stage').filter(shown)) {
                const stage = e.dataset.stage.replace(/ groups$/, '');
                if (stage !== stageOfRow(running) && !opened.includes(stage)) say(`the chart of "${stage}" is on show while "${running.kind}" runs`);
            }
            const box = at('whatIfRounds'), kind = isRace(running.kind) ? listKind(box, running.kind) : null, firstLook = !!$('[data-rounds="firstLook"]', box), n = Number(text($('[data-rounds="round"]', box))) || 0;
            if (!isRace(running.kind)) return;
            if (kind && shown(box) && kind !== kindGroup(running.kind)) say(`the list of the ${kind} is on show while "${running.kind}" runs`);
            else if (kind && shown(box) && running.phase === 'no-round' && !firstLook && n > 1) say(`the list on show has ${n} rounds while "${running.kind}" has none yet`);
            if (shown($('#whatIfChips [data-round-chip]')) && !kind && !n) say(`chips over the chart while "${running.kind}" has no list yet`);
        },
        // The running part's list is on show, not behind a button.
        listOpen(say) {
            const box = at('whatIfRounds');
            if (state() === 'searching' && !shown(at('whatIfBack')) && rowEls().some((tr) => tr.dataset.state === 'running') && text(box) && !shown(box)) say('the list of changes is hidden while the search runs');
        },
        // A greyed control says why, on itself: a tooltip on it or on its label, or (a press that is still to show) its own words.
        greyed(say) {
            const unused = at('whatIfPlaceUnused'); // the line that says why the zone and the tier are not used
            const pending = [T().starting, T().stopping, T().progress.stageAccepting, T().progress.stageSkipping];
            for (const e of $$('button, input, select', modal()).filter((x) => x.disabled && shown(x))) {
                const label = e.labels?.[0], holder = e.closest('.form-check, tr, .input-group');
                if ([e, label, holder].some((x) => x?.title || x?.dataset?.tip)) continue;
                if (holder && /[^\s"]{2}/.test(getComputedStyle(holder, '::after').content.replace(/^(none|normal)$/, ''))) continue; // a badge the style sheet draws beside it says why ("needs the runner")
                if (shown(unused) && unused.parentElement.contains(e)) continue;
                if (e.matches('[data-runner-connect]')) continue; // pressed: the runner's answer is on its way
                if (pending.includes(text(e)) || (e.matches('[data-whatif-done]') && $$('[data-whatif-done], #buttonWhatIfSearch').some((b) => pending.includes(text(b))))) continue;
                say(`"${text(e) || text(label) || e.id}" is greyed and does not say why`);
            }
        },
        // No table with a head and no row, none whose figure columns hold no figure, no row of the report whose figures are all missing with no word why.
        tables(say) {
            for (const table of $$('table', modal()).filter((x) => shown(x) && $('thead th', x))) {
                const rows = $$('tbody tr', table), name = table.dataset.best ?? ([...table.classList].filter((c) => /^whatif-/.test(c)).pop() || table.id);
                if (!rows.length) { say(`the table "${name}" has a head and no row`); continue; }
                if (!$('thead th.num', table) || table.closest('#whatIfProgress')) continue;
                const figures = (tr) => $$('td.num, td.whatif-span', tr), hasDigit = (e) => /[^\s\u2013\u2014-]/.test(text(e).replace(/N\/A/g, '')); // a word in place of the figure counts
                const reason = (tr) => $('td[colspan]:not(.whatif-span), [data-row-state], .whatif-place-waiting, [class*="whatif-st-"]', tr) || /\S\s+\S/.test(text($('td:last-child:not(.num)', tr))); // or its last cell says why
                if (!rows.some((tr) => figures(tr).some(hasDigit) || reason(tr))) say(`the table "${name}" has figure columns and no figure`);
                else for (const tr of rows) if (figures(tr).length && !figures(tr).some(hasDigit) && !reason(tr)) say(`the table "${name}" has a row with no figure and no reason`);
            }
        },
        // A part that is done has something to say: runs, or words why there are none. A chart on show has a picture, but for the part that runs.
        said(say) {
            for (const tr of rowEls()) if (['done', 'ended'].includes(phaseOf(tr)) && !hasDigit(tr.children[4]) && !text($('.whatif-part-detail', tr))) say(`"${tr.dataset.kind}" is ${phaseOf(tr)} with no run and no word why`);
            const running = rowEls().filter((tr) => tr.dataset.state === 'running').map((tr) => stageOfRow(rowOf(tr)));
            for (const e of $$('#whatIfCharts .whatif-chart-stage').filter(shown)) if (!running.includes(e.dataset.stage.replace(/ groups$/, '')) && !$$('canvas', e).some(shown) && !$('.whatif-chart-stagehead.whatif-dim', e) && !$$('.whatif-chart-note', e).some((x) => shown(x) && text(x))) say(`the chart of "${e.dataset.stage}" is on show with no picture`);
        },
        // The rows of Search progress stand in the order they run: no row that waits over one that has run, and those that ran in the order they were seen to.
        order(say) {
            const rows = rowEls().map(rowOf), last = rows.map((r) => !['waiting', 'skipped'].includes(r.phase)).lastIndexOf(true), waits = rows.findIndex((r) => r.phase === 'waiting');
            if (waits >= 0 && waits < last) say(`"${rows[waits].kind}" waits over "${rows[last].kind}", which has run`);
            if (new Set(rows.map((r) => r.label)).size !== rows.length) say('two rows of Search progress have one name');
            if (order.some((k) => rows.some((r) => r.kind + r.label === k && r.phase === 'waiting'))) order = []; // another search's rows (a run of places goes from search to search)
            const ran = order.map((k) => rows.findIndex((r) => r.kind + r.label === k)).filter((i) => i >= 0);
            if (ran.some((x, i) => i && x < ran[i - 1])) say('the rows of Search progress stand in another order than they ran');
        },
        // The window's badge, its one button and its rows say the same.
        agree(tell) {
            // A run of places and the search in it are asked for one after the other: what they say apart counts once it holds.
            const now = Date.now(), before = apart, say = (what) => { apart.set(what, before.get(what) ?? now); if (!shown(at('whatIfPlacesRun')) || now - apart.get(what) > 2000) tell(what); };
            apart = new Map();
            const s = state(), b = at('buttonWhatIfSearch'), word = text(b), rows = rowEls().map(rowOf), runs = rows.filter((r) => ['no-round', 'rounds', 'checking', 'running'].includes(r.phase));
            if (!shown(b)) return;
            if (s === 'searching' && word !== T().stop) say(`the badge says searching, the button "${word}"`);
            if (['stopped', 'done', 'error', 'idle'].includes(s) && ![T().start, T().resume].includes(word)) say(`the badge says ${s}, the button "${word}"`);
            if (s !== 'searching' && s !== 'stopping' && s !== 'starting' && runs.length) say(`the badge says ${s} and "${runs[0].kind}" runs`);
            if (runs.length > 1) say(`${runs.length} rows run at once`);
            if (s === 'done' && rows.some((r) => ['waiting', 'halted'].includes(r.phase))) say(`the search is done and "${rows.find((r) => ['waiting', 'halted'].includes(r.phase)).kind}" ${rows.find((r) => ['waiting', 'halted'].includes(r.phase)).phase}`);
            if (s !== 'searching' && s !== 'stopping' && $$('#whatIfProgress [data-whatif-done]').some(shown)) say(`Accept or Skip is on show while the badge says ${s}`);
        },
        // Connect is on show whenever the browser still has to allow the runner.
        connect(say) {
            if (modal().dataset.runnerView === 'connect' && !$$('[data-runner-connect]', modal()).some(shown)) say('the browser still has to allow the runner and no Connect is on show');
        },
        // No text key, no hole and no broken value, in the text and in the tooltips; no text left in English after a change of language.
        words(say) {
            const bad = /\bcommon:|\bwhatIf\.[a-z]|\{\{|\}\}|\bundefined\b|\bNaN\b|\[object |(^|[^a-z])null([^a-z]|$)|\b(result|progress|rounds|chart|loadout|places|col|state|stateChip)\.[a-z]\w+\b/;
            const all = leaves(modal());
            for (const [s] of all) if (bad.test(s)) say(`the text "${s.slice(0, 80)}"`);
            for (const e of $$('[title], [data-tip]', modal()).filter(shown)) for (const s of [e.title, e.dataset.tip]) if (s && bad.test(s)) say(`the tooltip "${s.slice(0, 80)}" of ${e.id || e.className} "${text(e).slice(0, 30)}" in "${text(e.parentElement).slice(0, 40)}"`);
            for (const e of $$('.whatif-help', modal()).filter(shown)) if (!e.dataset.tip) say(`a help mark with nothing to say, at "${text(e.parentElement).slice(0, 40)}"`);
            if (language() !== 'en') for (const [s] of all) if (english[language()]?.has(s)) say(`"${s.slice(0, 60)}" is still in English (${language()})`);
        },
        // At rest, the chips over the chart count the changes of that chart: as many ruled out as its own row says.
        chips(say) {
            const chip = $('#whatIfChips [data-round-chip="out"] b'), stage = $$('#whatIfCharts .whatif-chart-stage').filter(shown).pop()?.dataset.stage.replace(/ groups$/, '');
            if (!['stopped', 'done'].includes(state()) || !shown(chip) || !stage) return;
            const tr = rowEls().find((x) => stageOfRow(rowOf(x)) === stage);
            // The chips are the last finished round's; a stage ended or stopped inside a round has ruled out more since.
            const [ruled, said] = [tr?.children[8], chip].map((e) => Number(text(e)) || 0), inside = ['ended', 'halted'].includes(tr && phaseOf(tr));
            if (tr && (inside ? said > ruled : said !== ruled)) say(`the chips over the chart of "${stage}" say ${text(chip)} ruled out, its row ${text(tr.children[8]) || 0}`);
        },
        // The runs of a part never fall, whatever a stop, a resume or a reload does.
        runsFall(say) {
            if (shown(at('whatIfBack')) || !rowEls().length) return;
            if (shown(at('whatIfPlacesRun')) && rowEls().some((tr) => rowOf(tr).phase === 'waiting' && runs.has(rowOf(tr).kind + text(tr.children[1])))) runs.clear(); // a run of places goes from search to search: these rows are another one's
            for (const tr of rowEls()) { const r = rowOf(tr), n = Number((text(tr.children[4]).split('/')[0]).replace(/[^\d]/g, '')) || 0, was = runs.get(r.kind + text(tr.children[1])) ?? 0; if (n < was) say(`"${r.kind}" showed ${was} runs and now ${n}`); if (n > was) runs.set(r.kind + text(tr.children[1]), n); }
        },
        // Two figures or chips of one line never touch.
        touch(say) {
            for (const head of $$('.whatif-parts-head, .whatif-chips', modal()).filter(shown)) {
                const boxes = $$('.whatif-fig, .whatif-chip', head).filter((e) => shown(e) && !e.parentElement.closest('.whatif-fig, .whatif-chip')).map((e) => ({ e, r: e.getBoundingClientRect() }));
                boxes.forEach((b, i) => { const a = boxes[i - 1]; if (a && a.r.top < b.r.bottom && b.r.top < a.r.bottom && b.r.left - a.r.right < 3) say(`"${text(a.e)}" and "${text(b.e)}" touch`); });
            }
        },
        // The page's Error box never opens.
        errorBox(say) { if (at('errorModal')?.classList.contains('show')) say(`the page's Error box is open: ${at('inputError').value.slice(0, 200)}`); },
        // A Show beside an empty list of earlier searches has nothing to show.
        earlier(say) { if (shown(at('buttonWhatIfLoad')) && !at('buttonWhatIfLoad').disabled && !at('selectWhatIfResult').options.length) say('Show can be pressed with no earlier search to show'); },
        // Links lead somewhere; nothing scrolls sideways.
        shape(say) {
            for (const a of $$('a', modal()).filter(shown)) if (!a.getAttribute('href') || a.getAttribute('href') === '#') say(`the link "${text(a)}" leads nowhere`);
            const body = $('.modal-body', modal());
            // A chart follows a new width a moment later (its own redraw), so only what lasts counts.
            if (body.scrollWidth <= body.clientWidth + 1) wideSince = null; else wideSince ??= performance.now();
            if (wideSince !== null && performance.now() - wideSince > 1500) say(`the window scrolls sideways by ${body.scrollWidth - body.clientWidth} px: ${[...new Set($$('*', body).filter((e) => shown(e) && e.getBoundingClientRect().right > body.getBoundingClientRect().left + body.clientWidth + 1).map((e) => e.id || e.className || e.tagName))].slice(0, 4).join(', ')}`);
        },
    };
    // The English texts without a hole whose translation differs, per language.
    const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v]] : flat(v, at + k + '.')));
    const english = Object.fromEntries(Object.keys(texts).filter((l) => l !== 'en').map((l) => {
        const own = new Map(flat(texts[l])), same = new Set(own.values());
        return [l, new Set(flat(texts.en).filter(([k, v]) => own.has(k) && own.get(k) !== v && !/\{\{/.test(v) && v.length > 3 && !same.has(v)).map(([, v]) => v))];
    }));

    const look = () => { const out = []; for (const [rule, f] of Object.entries(RULES)) f((what) => out.push({ rule, what })); return out; };

    // What the window shows, without one button: its texts and how many pictures. Two of these are equal when a press changed nothing.
    const picture = (but) => leaves(modal()).filter(([, e]) => !but.contains(e)).map(([s]) => s).join('|') + '#' + $$('canvas', modal()).filter(shown).length;
    const pressedOnce = new Set();
    async function press() {
        const out = [], had = new Set(look().map((f) => f.rule + f.what)), rest = () => new Promise((r) => setTimeout(r, 60));
        const keyOf = (b) => (b.id ? '#' + b.id : b.dataset.whatifChart ? `[data-whatif-chart="${b.dataset.whatifChart}"]` : `[data-whatif-more="${b.dataset.whatifMore}"]`);
        const keys = $$('[data-whatif-chart], [data-whatif-more], #buttonWhatIfRunnerSetup, #buttonWhatIfEditSetup', modal()).filter((b) => shown(b) && !b.disabled).map((b) => [keyOf(b), text(b)])
            .filter(([key]) => { const once = state() + key; if (!key.startsWith('#')) return true; if (pressedOnce.has(once)) return false; pressedOnce.add(once); return true; });
        for (const [key, name] of keys) {
            let b = $(key, modal());
            if (!shown(b)) continue;
            // A press acts at once, so nothing the search draws comes between the two looks.
            const before = picture(b), ran = state() === 'searching', stage = b.dataset.whatifChart, opens = stage && b.getAttribute('aria-pressed') !== 'true';
            // Its own stage's chart, or the words that say why its changes are not drawn, beside the switch to the figure that draws them.
            const own = () => $$('#whatIfCharts .whatif-chart-stage').filter((e) => shown(e) && e.dataset.stage.replace(/ groups$/, '') === stage), opened = () => own().some((e) => $$('canvas', e).some(shown) || ($$('.whatif-chart-switch', e).some(shown) && $$('.whatif-chart-note', e).some((n) => shown(n) && /\d/.test(text(n)))));
            b.click(); b = $(key, modal()) ?? b;
            let after = picture(b);
            if (after === before) { await rest(); b = $(key, modal()) ?? b; after = picture(b); }
            for (let i = 0; opens && !opened() && i < 20; i++) await rest(); // the charts are drawn at most every so often
            if (after !== before && opens && !opened()) out.push({ rule: 'press', what: `"${name}" (${key}) opens no picture: ${own().map(text).join(' / ') || 'nothing of its stage'}` });
            if (after === before) out.push({ rule: 'press', what: `"${name}" (${key}) changes nothing` });
            for (const f of look()) if (!had.has(f.rule + f.what)) out.push({ ...f, what: f.what + ` (after "${name}")` });
            await rest();
            b = $(key, modal());
            if (!shown(b)) { if (!ran && state() !== 'searching') out.push({ rule: 'press', what: `"${name}" (${key}) is gone after its press` }); continue; }
            const open = picture(b);
            b.click(); b = $(key, modal()) ?? b;
            if (picture(b) === open) out.push({ rule: 'press', what: `"${name}" (${key}) does not close again` });
            await rest();
        }
        return out;
    }

    // The search's stored files (src/whatif/idbStore.mjs): { <id>: { <name>: value } }.
    const stored = () => new Promise((resolve, reject) => {
        const o = indexedDB.open('mwi-whatif'); o.onerror = () => reject(o.error);
        o.onsuccess = () => { const db = o.result, s = db.transaction('aux').objectStore('aux'), k = s.getAllKeys(), v = s.getAll(); v.onsuccess = () => { db.close(); const all = {}; k.result.forEach(([id, name], i) => { (all[id] ??= {})[name] = v.result[i]; }); resolve(all); }; v.onerror = () => reject(v.error); };
    });
    // The same of a search in the runner (window.__runnerRecords): what it answers for the one with this id, or its newest.
    const fromRunner = async (id) => {
        const get = async (p) => (await fetch('/api/' + p)).json(), one = id ?? (await get('results'))[0]?.id;
        return one ? { [one]: { 'saved.json': '', 'result.json': await get('results/' + one), 'rounds.json': await get(`results/${one}/rounds`), 'progress.json': (await get('search/' + one)).progress } } : {};
    };
    // The figures on show: a number is drawn with its raw value in data-num (src/numberFormat.js), so it is compared before any rounding for show.
    const raw = (e) => { const x = e?.matches?.('[data-num]') ? e : $('[data-num]', e ?? document.createElement('i')); return x ? Number(x.dataset.num) : null; };
    const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(Math.abs(b) * 0.02, 1e-6);
    async function record(id = null) {
        const all = await (window.__runnerRecords ? fromRunner(id) : stored()), newest = id ?? Object.keys(all).sort((a, b) => String(all[b]['saved.json']).localeCompare(String(all[a]['saved.json'])))[0], own = all[newest], out = [];
        const say = (what) => out.push({ rule: 'record', what });
        if (!own) { say('no stored search'); return out; }
        const report = own['result.json'] ?? own['partial.json'], rounds = own['rounds.json'] ?? [], parts = own['progress.json']?.parts ?? [], rows = rowEls();
        let compared = 0;
        if (rows.length) {
            if (rows.length !== parts.length) say(`${rows.length} rows on show, ${parts.length} parts in the record`);
            rows.forEach((tr, i) => {
                const p = parts[i];
                if (!p || tr.dataset.kind !== p.kind) { say(`row ${i + 1} is "${tr.dataset.kind}", the record's "${p?.kind}"`); return; }
                const runs = p.round != null && p.state !== 'waiting' ? p.runs : null, on = raw(tr.children[4]);
                if (runs > 0) { compared++; if (!near(on, runs)) say(`"${p.kind}" shows ${on} runs, the record has ${runs}`); }
            });
        }
        const last = report?.round ?? rounds[rounds.length - 1], list = $$('#whatIfRounds tr[data-cand]').filter(shown);
        const leaders = new Map((last?.pools ?? []).flatMap((p) => p.leaders ?? []).map((l) => [l.id, l]));
        for (const tr of list) {
            const l = leaders.get(tr.dataset.cand);
            if (!l) { say(`the list has a change its last round has not (${last?.stage} ${last?.round})`); break; }
            const hours = $$('td.num', tr).map(raw).filter((v) => v !== null);
            if (Number.isFinite(l.hours)) { compared++; if (!hours.some((v) => near(v, l.hours))) say(`the list has no ${l.hours} hours for a change that has them`); }
        }
        const steps = $$('[data-whatif-apply^="steps:"]').filter(shown).length, want = (report?.steps ?? []).filter((s) => !s.timeOnly && !/^time/.test(String(s.costPath || ''))).length;
        if (text(at('whatIfResult')) && steps !== want) say(`${steps} chosen changes can be applied, the record has ${want}`);
        return Object.assign(out, { compared });
    }

    const w = window.__walk = { look, press, record: async (id) => { const r = await record(id); return { found: r, compared: r.compared ?? 0 }; }, rows: () => rowEls().map(rowOf), found: [], seen: {}, state, again() { order = []; runs.clear(); }, keep(list, where) {
        for (const f of list) { const same = f.rule + f.what.replace(/\d[\d.,]*/g, '#'); if (!kept.has(same)) { kept.add(same); w.found.push({ ...f, where: where ?? whereNow() }); } }
    } };
    const kept = new Set();
    const whereNow = () => { const r = rowEls().map(rowOf).find((x) => ['no-round', 'rounds', 'checking', 'running'].includes(x.phase)); return `${language()}, ${state()}${r ? `, ${r.kind} ${r.phase}` : ''}`; };
    setInterval(() => {
        if (!modal()?.classList.contains('show') || !window.i18next) return;
        for (const r of rowEls().map(rowOf)) {
            w.seen[`${r.kind} ${r.phase}`] = (w.seen[`${r.kind} ${r.phase}`] ?? 0) + 1;
            if (['no-round', 'rounds', 'checking', 'running'].includes(r.phase) && !order.includes(r.kind + r.label) && language() === 'en') order.push(r.kind + r.label);
        }
        w.keep(look());
    }, sampleMs);
}
