// The rules of the What-if window that hold in every state (docs/codebase/whatif-window-states.md), written once: whatif-walk-page.mjs and its sisters put
// `walkInPage` into the page before the page's own scripts, and it looks at what is on show, never at the window's code.
//   __walk.look()             the rules on the window as it stands -> [{ rule, what }]
//   __walk.press()            every open-and-close button on show is pressed twice: each press changes something besides the button, the second puts it back; every row of Search
//                             progress is opened and closed by its button and by a click on the row: it shows its own chart and list, and nothing of another row
//   __walk.record(texts)      the figures on show against the search's own stored record (a window at rest: stopped, finished, reopened), with every row opened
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
    // The rows that open a chart and a list: an earlier search's own while it is on show, else the watched search's. A row's button carries the stage its figures go by.
    const openers = () => { const own = $$('#whatIfEarlierRows tr.whatif-part').filter(shown); return own.length ? own : shown(at('whatIfBack')) ? [] : rowEls(); };
    const opener = (tr) => $('[data-whatif-chart]', tr), expanded = (tr) => opener(tr)?.getAttribute('aria-expanded') === 'true', plain = (stage) => String(stage).replace(/ groups$/, '');
    const rowBut = (stage) => openers().map(opener).find((b) => b?.dataset.whatifChart === stage);
    const blocks = (stage) => $$('.whatif-chart-stage', modal()).filter((e) => shown(e) && (stage === undefined || plain(e.dataset.stage) === stage));
    const lists = (stage) => $$('#whatIfRounds [data-list-stage], .whatif-chart-stage [data-list-stage]').filter((e) => shown(e) && (stage === undefined || e.dataset.listStage === stage));
    // A picture with something in it, or the words that say why its changes are not drawn (beside the switch to the figure that draws them).
    const drawn = (e) => $$('canvas', e).some((c) => shown(c) && window.Chart?.getChart(c)?.data.datasets.length > 0) || ($$('.whatif-chart-switch', e).some(shown) && $$('.whatif-chart-note', e).some((n) => shown(n) && /\d/.test(text(n))));
    // A part of which nothing could be measured (loadouts no one sells) says so in place of the picture; its list has the reasons.
    const nothing = (stage) => blocks(stage).some((e) => $$('.whatif-chart-note', e).some((n) => shown(n) && text(n) === T().rows.unmeasured)) && lists(stage).some((l) => { const rows = $$('tr[data-cand]', l); return rows.length > 0 && rows.every((tr) => text($('[data-no-figure]', tr)).length > 1); });
    const filled = (stage) => lists(stage).some((l) => $$('tr[data-cand]', l).some((tr) => /\d/.test(text(tr)))), waitLine = (stage) => $$('#whatIfRounds [data-no-round]').some((e) => shown(e) && e.dataset.noRound === stage && text(e));
    // While the first runs of the part that runs are out, its chart is an empty frame that says so and its list has its changes with no figure yet.
    const waits = (stage) => openers().some((tr) => tr.dataset.state === 'running' && opener(tr)?.dataset.whatifChart === stage) && blocks(stage).some((e) => $$('.whatif-chart-note', e).some((n) => shown(n) && text(n).includes(T().chart.noFigures))) && lists(stage).some((l) => $('tr[data-cand]', l));
    const opened = (stage) => (blocks(stage).some(drawn) && filled(stage)) || waits(stage) || nothing(stage) || waitLine(stage), gone = (stage) => !blocks(stage).length && !lists(stage).length && !waitLine(stage);
    let busy = false; // the walk itself opens and closes rows
    // What a rule says counts once it has held for `ms` (figures that are fetched or drawn a moment later).
    const since = new Map(), lasts = (rule, ms, tell) => { const now = Date.now(), before = since.get(rule) ?? new Map(), next = new Map(); since.set(rule, next); return (what) => { next.set(what, before.get(what) ?? now); if (now - next.get(what) > ms) tell(what); }; };
    const stageOfRow = (row) => (row.kind === 'step' ? 'greedy step ' + ((/\d+/.exec(row.label)?.[0] ?? 0) - 1) : row.kind);
    const hasDigit = (e) => /\d/.test(text(e));
    const runs = new Map(); // the most runs each row has shown
    let clockWas = 0, overWas = [];
    let wideSince = null, apart = new Map();
    let order = []; // the rows in the order they were first seen running

    const RULES = {
        // Every chart and every list on show is of a row that is open, and an open row shows its own.
        owner(tell) {
            const rows = openers(), open = rows.filter(expanded).map((tr) => opener(tr).dataset.whatifChart), empty = lasts('owner', 1500, tell);
            if (!rows.length) return;
            const wait = $$('#whatIfRounds [data-no-round]').filter(shown).map((e) => e.dataset.noRound);
            for (const [what, list] of [['chart', blocks().map((e) => plain(e.dataset.stage))], ['list', lists().map((e) => e.dataset.listStage)], ['line', wait]]) for (const stage of new Set(list)) {
                if (!open.includes(stage)) tell(`the ${what} of "${stage}" is on show and its row is not open (open: ${open.join(', ') || 'none'})`);
                if (what === 'list' && list.filter((s) => s === stage).length > 1) tell(`the list of "${stage}" is on show twice`);
            }
            for (const stage of open) if (!opened(stage)) empty(`the row "${stage}" is open and shows no ${blocks(stage).some(drawn) ? 'list' : 'chart'}`);
        },
        // What an open row shows stands in the table directly after it, over the whole width, and a closed row has nothing there.
        under(tell) {
            const rows = openers(), say = lasts('under', 1000, tell);
            for (const tr of rows) {
                const stage = opener(tr)?.dataset.whatifChart, next = tr.nextElementSibling, part = next?.matches('.whatif-open-part') ? next : null;
                if (!expanded(tr)) { if (part) say(`"${stage ?? tr.dataset.kind}" is closed and a part stands under its row`); continue; }
                if (!part) { say(`"${stage}" is open and no part stands directly after its row`); continue; }
                const out = [...blocks(stage), ...lists(stage)].filter((e) => !part.contains(e)).length, strange = [...blocks(), ...lists()].filter((e) => part.contains(e) && ![...blocks(stage), ...lists(stage)].includes(e)).length;
                if (out || strange) say(`under "${stage}" ${out} of its own charts and lists are missing and ${strange} are of another row`);
                const gap = part.getBoundingClientRect().top - tr.getBoundingClientRect().bottom, width = part.getBoundingClientRect().width - tr.getBoundingClientRect().width;
                if (Math.abs(gap) > 2 || Math.abs(width) > 2) say(`the part of "${stage}" is ${Math.round(gap)} px from its row and ${Math.round(width)} px wider`);
            }
        },
        // A row without rounds has its figures side by side, with no round axis.
        sides(tell) {
            const say = lasts('sides', 1000, tell);
            for (const e of blocks().filter((x) => /^(base|confirmation|loadout party)/.test(x.dataset.stage))) for (const c of $$('canvas', e).filter(shown)) {
                const x = globalThis.Chart?.getChart(c)?.options.scales.x;
                if (x?.title.display) say(`the chart of "${e.dataset.stage}" has a round axis`);
            }
        },
        // A row that ran opens its chart and list, or says in words why there are none; one that has not run opens nothing.
        opens(tell) {
            const say = lasts('opens', 1500, tell);
            for (const tr of openers()) {
                const phase = phaseOf(tr), b = opener(tr), name = text($('.whatif-part-label b', tr));
                if (['waiting', 'skipped'].includes(phase)) { if (b || tr.dataset.whatifRow) say(`"${name}" has not run and can be opened`); continue; }
                if (!b && !$('[data-no-chart], [data-blank-chart], [data-nothing], [data-old-runner]', tr)) say(`"${name}" (${phase}) opens nothing and does not say why`);
                if (b && (tr.dataset.whatifRow !== b.dataset.whatifChart || !b.getAttribute('aria-label') || b.tabIndex < 0)) say(`"${name}" has a button the row or the keyboard cannot use`);
            }
        },
        // Left alone, the row that runs is the open one. The page says whose the open rows are (data-open-rows); by hand they are the walk's own presses (settle), never the page's own doing.
        follows(tell) {
            if (busy || state() !== 'searching') { since.delete('follows'); return; }
            if (byHand()) { since.delete('follows'); if (!leftByHand) tell('the open rows read as opened by hand, and nobody pressed one'); return; }
            const say = lasts('follows', 1500, tell), rows = shown(at('whatIfBack')) ? [] : openers(), running = rows.find((tr) => tr.dataset.state === 'running');
            if (running && opener(running) && (!expanded(running) || rows.filter(expanded).length > 1)) say(`"${running.dataset.kind}" runs and the open rows are ${rows.filter(expanded).map((tr) => tr.dataset.kind).join(', ') || 'none'}`);
        },
        // The running part's list is on show, not behind a button.
        listOpen(say) {
            const box = at('whatIfRounds');
            if (!busy && state() === 'searching' && !shown(at('whatIfBack')) && rowEls().some((tr) => tr.dataset.state === 'running') && text(box) && !shown(box)) say('the list of changes is hidden while the search runs');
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
            for (const e of blocks()) if (!running.includes(plain(e.dataset.stage)) && !waitLine(plain(e.dataset.stage)) && !$$('canvas', e).some(shown) && !$('.whatif-chart-stagehead.whatif-dim', e) && !$$('.whatif-chart-note', e).some((x) => shown(x) && text(x))) say(`the chart of "${e.dataset.stage}" is on show with no picture`);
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
            // The chips are the last finished round's; a stage ended or stopped inside a round has ruled out more since, or fewer when a winner its check left out (the row names it)
            // gave back the changes that only it had put out.
            const [ruled, said] = [tr?.children[8], chip].map((e) => Number(text(e)) || 0), inside = ['ended', 'halted', 'rounds'].includes(tr && phaseOf(tr)); // (a run of places: its search's row is asked for a moment after the badge)
            if (tr && (inside ? said > ruled && !$('[data-left-out]', tr) : said !== ruled)) say(`the chips over the chart of "${stage}" say ${text(chip)} ruled out, its row ${text(tr.children[8]) || 0}`);
        },
        // The runs of a part never fall, whatever a stop, a resume or a reload does.
        runsFall(say) {
            if (shown(at('whatIfBack')) || !rowEls().length) return;
            // A run of places goes from search to search: a row that was done and is not, or a clock that went back, is the next search's.
            const clock = (/(\d+):(\d\d):(\d\d)/.exec(text($('#whatIfProgress .whatif-parts-head'))) ?? []).slice(1).reduce((a, x) => a * 60 + Number(x), 0), over = rowEls().filter((tr) => tr.dataset.state === 'done').map((tr) => tr.dataset.kind);
            if (shown(at('whatIfPlacesRun')) && (clock < clockWas || rowEls().some((tr) => tr.dataset.state !== 'done' && overWas.includes(tr.dataset.kind)) || rowEls().some((tr) => rowOf(tr).phase === 'waiting' && runs.has(rowOf(tr).kind + text(tr.children[1]))))) runs.clear();
            clockWas = clock; overWas = over;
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
        const keyOf = (b) => (b.id ? '#' + b.id : `[data-whatif-more="${b.dataset.whatifMore}"]`);
        const keys = $$('[data-whatif-more], #buttonWhatIfRunnerSetup, #buttonWhatIfEditSetup', modal()).filter((b) => shown(b) && !b.disabled).map((b) => [keyOf(b), text(b)])
            .filter(([key]) => { const once = state() + key; if (!key.startsWith('#')) return true; if (pressedOnce.has(once)) return false; pressedOnce.add(once); return true; });
        for (const [key, name] of keys) {
            let b = $(key, modal());
            if (!shown(b)) continue;
            // A press acts at once, so nothing the search draws comes between the two looks.
            const before = picture(b), ran = state() === 'searching';
            b.click(); b = $(key, modal()) ?? b;
            let after = picture(b);
            if (after === before) { await rest(); b = $(key, modal()) ?? b; after = picture(b); }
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
        busy = true;
        try { await pressRows(out, had, rest); } finally { await settle(rest); leftByHand = byHand(); busy = false; }
        return out;
    }
    const runningStage = () => openers().filter((tr) => tr.dataset.state === 'running').map((tr) => opener(tr)?.dataset.whatifChart ?? '').join();
    const stagesOf = () => openers().map((tr) => opener(tr)?.dataset.whatifChart).filter(Boolean);
    // Every row that can be opened, by its button (what Enter and Space press, which keeps the focus) and by a click on the row, there and back.
    async function pressRows(out, had, rest) {
        for (const stage of stagesOf()) for (const how of ['button', 'row']) for (let n = 0; n < 2; n++) {
            const b = rowBut(stage), ran = runningStage(), was = state();
            if (!b) break;
            const open = b.getAttribute('aria-expanded') === 'true', right = () => { const now = rowBut(stage); return !!now && (now.getAttribute('aria-expanded') === 'true') === !open && (open ? gone(stage) : opened(stage)); };
            if (how === 'button') { b.focus(); b.click(); } else $('.whatif-part-label b', b.closest('tr')).click();
            for (let i = 0; !right() && i < 25; i++) await rest();
            if (runningStage() !== ran || state() !== was) break; // the search went on to its next part between the press and the look
            pressedRows++;
            if (!right()) out.push({ rule: 'press', what: `the ${how} of "${stage}" does not ${open ? 'close' : 'open'} its chart and list (button ${rowBut(stage)?.getAttribute('aria-expanded')}, ${blocks(stage).length} charts, ${lists(stage).length} lists)` });
            else if (how === 'button' && document.activeElement !== rowBut(stage)) out.push({ rule: 'press', what: `the button of "${stage}" loses the keyboard's focus when it is pressed` });
            for (const f of look()) if (!had.has(f.rule + f.what)) out.push({ ...f, what: f.what + ` (after the ${how} of "${stage}")` });
        }
    }
    let pressedRows = 0;
    const byHand = () => at('whatIfProgress')?.dataset.openRows === 'hand';
    let leftByHand = false; // the walk could not put the rows back (no part ran for a while): they stay as opened by hand until the next presses
    // The rows left as they are with nobody at the window: the one that runs (or, at rest, the one that was open) and no other.
    // The search may go on to its next part between two of the clicks: then again, until they stand so.
    async function settle(rest) {
        for (let round = 0; round < 10; round++) {
            for (let i = 0; state() === 'searching' && !runningStage() && i < 50; i++) await rest(); // between two parts
            const now = runningStage(), wrong = (stage) => { const b = rowBut(stage); return !!b && (b.getAttribute('aria-expanded') === 'true') !== (stage === now); };
            if (!now) return;
            for (const stage of stagesOf()) { if (runningStage() !== now) break; if (wrong(stage)) { rowBut(stage).click(); await rest(); } }
            await rest();
            if (runningStage() === now && !stagesOf().some(wrong)) return;
        }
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
        // Every row opened at once: each list holds the changes and the figures of its own part's last round, each chart only changes of its own part.
        busy = true;
        const shut = stagesOf().filter((s) => rowBut(s).getAttribute('aria-expanded') !== 'true'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (const s of shut) { rowBut(s)?.click(); await wait(30); }
        for (let i = 0; !stagesOf().every(opened) && i < 40; i++) await wait(50);
        for (const f of look()) out.push({ ...f, what: f.what + ' (every row open)' });
        for (const stage of stagesOf().length ? stagesOf() : lists().map((e) => e.dataset.listStage)) {
            const own = rounds.filter((r) => !r.provisional && plain(r.stage) === stage), last = own[own.length - 1], held = new Map(own.flatMap((r) => r.pools.filter((p) => p.leaders.some((l) => l.status !== 'refuted')).map((p) => [p.key, p]))), pools = [...held.values()]; // each pool as it last held a change
            if (!last) { say(`"${stage}" can be opened and the record has nothing of it`); continue; }
            const leaders = new Map(pools.flatMap((p) => p.leaders ?? []).map((l) => [l.id, l])), ever = new Set(own.flatMap((r) => r.pools.flatMap((p) => p.leaders.map((l) => l.id))));
            for (const tr of lists(stage).flatMap((l) => $$('tr[data-cand]', l))) {
                const l = leaders.get(tr.dataset.cand);
                if (!l) { say(`the list of "${stage}" has a change its last rounds have not (round ${last.round})`); break; }
                const figures = $$('td.num', tr).map(raw).filter((v) => v !== null);
                if (Number.isFinite(l.hours)) { compared++; if (!figures.some((v) => near(v, l.hours))) say(`the list of "${stage}" has no ${l.hours} hours for a change that has them`); }
                for (const [value, low, high] of [last.part ? [l.value, l.low, l.high] : [l.behind, l.behindLow, l.behindHigh]]) if (Number.isFinite(value) && value !== 0) { compared++; if (!figures.some((v) => near(v, value) || Math.abs(v - value) <= (high - low) / 4 ) && !(low < 0 && high > 0 && $$('td.num', tr).some((td) => /^≈ 0/.test(text(td))))) say(`the list of "${stage}" has not the figure ${value} of "${l.id}"`); }
            }
            for (const c of blocks(stage).flatMap((e) => $$('canvas', e))) for (const d of window.Chart.getChart(c)?.data.datasets ?? []) { compared++; if (!ever.has(d.id)) say(`the chart of "${stage}" draws "${d.id}", which is not of its part`); }
        }
        for (const s of shut) { rowBut(s)?.click(); await wait(30); }
        busy = false;
        const steps = $$('[data-whatif-apply^="steps:"]').filter(shown).length, want = (report?.steps ?? []).filter((s) => !s.timeOnly && !/^time/.test(String(s.costPath || ''))).length;
        if (text(at('whatIfResult')) && steps !== want) say(`${steps} chosen changes can be applied, the record has ${want}`);
        return Object.assign(out, { compared });
    }

    const w = window.__walk = { look, press, record: async (id) => { const r = await record(id); return { found: r, compared: r.compared ?? 0 }; }, rows: () => rowEls().map(rowOf), rowsPressed: () => pressedRows, found: [], seen: {}, state, again() { order = []; runs.clear(); }, keep(list, where) {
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
