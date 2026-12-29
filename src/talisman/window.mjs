// The Talisman planner window (#talismanModal): "what do I do next?". It reads the party from the page, the talismans live from the game page
// (live.mjs), from the Tracker's export or from what the player types,
// has the What-if runner measure what each line is worth (tools/whatif/runner/talisman-job.mjs), keeps that in the browser, and has a worker (answerWorker.mjs)
// work the answer out again at every new price or setting. What it draws is view.mjs's, what it reads and sends model.mjs's. Code doc: docs/codebase/talisman-planner.md, "The window".
import { morphInto } from '../whatif/morph.mjs';
import { whenText } from '../whatif/panel.mjs';
import { measureTime } from '../../tools/talisman/values/lines.mjs';
import { beltsOf } from '../../tools/talisman/values/wait.mjs';
import { makeRules } from '../../tools/talisman/rollplan/rules.mjs';
import { API, SETTINGS, SETTINGS_KEY, WATCH_DAYS, beltOn, importMark, isStale, measureBody, measureKey, playerKey, readStore, settleRoll, settledSetup, talismansOf, typedTalisman, writeStore } from './model.mjs';
import { MARKET_OLD_MS, answerFor, createLive, namesFor } from './live.mjs';
import { againHtml, answerBand, band, beltsHtml, biggerHtml, button, cardsHtml, esc, measureBand, watchHtml } from './view.mjs';

const POLL_MS = 2000, TYPING_MS = 600;

// deps: { t(key, params) (common:talismanPlanner.*), link(key) (common:whatIf.link.*), item(hrid, language?), line(id, language?), loadNames() (the names in every language, for the game page), items, abilities, modifiers, info (the game's records), guildLevels(setup), parseNumber,
//   page() -> { slots: [{ id, name, json }] (one at least), current (a slot id), body(marketplace) (panel.mjs searchBody of that party), place() (the zone and tier as text),
//     otherPlace (the page simulates a dungeon, a labyrinth or all zones), sameNames() (what to say when two of the players share a name, else '') },
//   kept(name) (the kept character export), liquidCoin(kept) (its Coin as text, '' for none), fetchMarketplace, storage() , rules() ('live' | 'test'), sim (the simulation's version), downloadUrl,
//   runner: { open(), close(), connect(), check(), view(), request(url, options) }, makeWorker? }
export function createTalismanWindow(deps) {
    const { t } = deps, el = (id) => document.getElementById(id), modal = el('talismanModal');
    const rules = makeRules(deps.modifiers, deps.info), belts = beltsOf(deps.items);
    const s = { open: false, market: null, marketError: null, page: null, name: null, player: {}, belt: null, from: null, talismans: null, draft: null, turn: 0, asked: null, got: {}, job: null, starting: false, poll: null, typing: {}, message: '', live: null, hand: null, linked: {}, marketAt: 0, unlock: null };
    const settings = () => ({ ...SETTINGS, ...readStore(deps.storage(), SETTINGS_KEY) });
    const keepPlayer = () => writeStore(deps.storage(), playerKey(s.name), s.player);

    // ---- what the page and the player say ----
    const request = (market) => { const r = s.page.body(market); return { ...r, setups: r.setups.map((x) => settledSetup(x, deps)) }; };
    const slotNow = () => s.page.slots.find((p) => p.name === s.name);
    function readPlayer() {
        const setup = JSON.parse(slotNow().json), kept = deps.kept(s.name), mark = importMark(kept, setup, belts);
        s.player = readStore(deps.storage(), playerKey(s.name));
        // What the game page told stands over the export until a newer import; what is typed stands over both until either of them changes.
        const live = s.player.live?.over === mark ? s.player.live : null, hand = s.player.hand?.mark === mark && (s.player.hand.sig ?? null) === (live?.sig ?? null) ? s.player.hand : null;
        s.mark = mark; s.live = live; s.hand = hand;
        const belt = live ? belts.find((b) => b.item === live.belt)?.item ?? null : beltOn(setup, belts);
        s.belt = hand ? hand.belt : belt;
        const slots = belts.find((b) => b.item === s.belt)?.slots ?? 0, read = talismansOf({ kept: live ? { talismanInventory: live.talismans } : kept, setup, slots, rules });
        s.beltFrom = hand && hand.belt !== belt ? 'hand' : 'page';
        s.talismans = hand?.talismans ? Array.from({ length: slots }, (_, i) => hand.talismans[i] ?? null) : read.talismans;
        s.kept = kept;
    }
    function readPage(name) {
        s.page = deps.page();
        s.name = name ?? (s.page.slots.find((p) => p.id === s.page.current) ?? s.page.slots[0]).name;
        s.draft = null; s.got = {}; s.asked = null;
        readPlayer();
        s.key = measureKey(request(null), s.name, belts);
    }
    function typed(change) { s.player.hand = { mark: s.mark, sig: s.live?.sig, belt: s.belt, talismans: s.talismans, ...change }; keepPlayer(); readPlayer(); drawSettings(); solve(); }
    const amount = (text) => { const v = deps.parseNumber(text); return v === null || (Number.isFinite(v) && v >= 0) ? v : NaN; };
    const savings = () => { const v = amount(s.player.savings ?? (Number.isFinite(s.live?.coin) ? String(s.live.coin) : deps.liquidCoin(s.kept))); return v === null || Number.isNaN(v) ? undefined : v; };
    const coinPerDay = () => { const v = s.player.coin === undefined ? null : amount(s.player.coin); return v === null || Number.isNaN(v) ? s.got.answer?.ownPerDay : v; };
    // Whether the game page of the player shown tells its changes by itself, and nothing typed stands over them.
    const linked = () => !!s.live && s.linked[s.name] === s.live.id && !s.hand;
    const say = () => ({ t, linked: linked(), item: deps.item, line: deps.line, rules, ...settings(), savings: savings(), coinPerDay: coinPerDay(), slots: belts.find((b) => b.item === s.belt)?.slots ?? 0 });

    // ---- the answer ----
    let worker = null;
    function solve() {
        const { limit, gain } = settings(), { values } = s.player;
        if (s.open && !s.page.sameNames() && values && s.market && (!s.belt || s.talismans)) {
            const ask = { limit, gain, belt: s.belt, talismans: s.belt ? s.talismans : null }, asked = JSON.stringify([ask, s.market.timestamp, s.player.at, s.name]);
            if (asked !== s.asked) {
                s.asked = asked; s.got = {}; s.turn++;
                worker ??= (deps.makeWorker ?? (() => new Worker(new URL('./answerWorker.mjs', import.meta.url))))();
                worker.onmessage = ({ data }) => { if (data.turn !== s.turn) return; s.got[data.part] = data.body ?? true; if (data.part === 'answer') drawSettings(); draw(); };
                worker.onerror = (e) => { s.got.error = e.message || 'worker'; worker = null; draw(); };
                worker.postMessage({ turn: s.turn, rules: deps.rules(), days: limit >= WATCH_DAYS ? [limit] : [limit, WATCH_DAYS], ask: { values, market: s.market, ...ask } });
            }
        } else { s.turn++; s.asked = null; s.got = {}; }
        draw();
    }
    async function readMarket() {
        s.marketError = null;
        try { s.market = await deps.fetchMarketplace(); s.marketAt = Date.now(); } catch (err) { s.marketError = String(err?.message || err); }
        solve();
    }

    // ---- the live link with the game page ----
    const live = createLive({ target: document, heard, left: (m) => { if (s.linked[m.name] === m.id) { delete s.linked[m.name]; if (s.open) { drawSettings(); draw(); } } } });
    function heard(m) {
        if (!s.open) return;
        s.linked[m.name] = m.id;
        if (m.name !== s.name) return live.say(m.id, m.sig, { state: 'other', shown: s.name });
        const was = s.live;
        if (was?.sig !== m.sig) delete s.player.hand; // for good: a roll that is refused brings the lines of before back, and what was typed over them must not come with them
        s.player.live = { id: m.id, sig: m.sig, belt: m.belt ?? null, talismans: m.talismans, coin: m.coin, at: new Date().toISOString(), over: s.mark };
        keepPlayer(); readPlayer();
        const changed = was?.sig !== m.sig;
        if (changed) { s.draft = null; s.turn++; s.asked = null; s.got = {}; } // an answer to the state before is never shown, or sent, as this one's
        drawSettings();
        if (changed && s.market && Date.now() - s.marketAt > MARKET_OLD_MS) { draw(); readMarket(); } else solve();
    }
    // What stands in the window, for the game page of its player: the answer, or why there is none.
    function publish() {
        if (!s.live || s.linked[s.name] !== s.live.id) return;
        const { answer, more, error } = s.got, said = answer && !more ? answerFor(answer, settings()) : null, ends = more || ['stopped', 'error'].includes(s.job?.state);
        const body = s.page.sameNames() || s.hand || s.marketError || error ? { state: 'look' }
            : said ? { ...said, ...namesFor(said, deps), ...(isStale(s.player, s.key, deps.sim) ? { stale: true } : {}) }
                : running() || more || !s.player.values ? { state: 'measure', running: running(), ...(s.job?.progress?.secondsLeft ? { left: 60 * Math.ceil(s.job.progress.secondsLeft / 60) } : {}), ...(running() ? {} : { takes: Math.round(maxSeconds()), ...(more ? { more: true } : {}), ...(ends ? { goOn: true } : {}) }) } : { state: 'working' };
        live.say(s.live.id, s.live.sig, body);
    }

    // ---- the measurement ----
    const running = () => s.starting || s.job?.state === 'running';
    const refused = (body) => (body?.talisman ? { id: body.talisman } : body?.id || body?.places || body?.gear || body?.busy ? t('measure.busy') : body?.error || t('measure.noAnswer'));
    async function start() {
        s.starting = true; s.message = ''; draw();
        const name = s.name;
        try {
            await readMarket();
            if (!s.market || s.marketError) return;
            const { limit, gain } = settings(), key = s.key;
            const { ok, body } = await deps.runner.request(API.start, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(measureBody({ request: request(s.market), player: name, belt: s.belt, belts, talismans: s.talismans, limit, gain })) });
            const why = ok ? null : refused(body);
            if (typeof why === 'string') { s.message = why; return; }
            if (!ok) { s.message = t('measure.busy'); return; } // another player's measurement: its own window entry follows it
            const store = readStore(deps.storage(), playerKey(name));
            writeStore(deps.storage(), playerKey(name), { ...store, job: { id: body.id, key } });
            if (name === s.name) { s.player.job = { id: body.id, key }; await follow(); }
        } catch (err) { s.message = t('measure.noAnswer'); deps.runner.check(); }
        finally { s.starting = false; draw(); }
    }
    async function stop() {
        const { id } = s.player.job ?? {};
        if (!id) return;
        s.job = { ...s.job, stopping: true }; draw();
        try { await deps.runner.request(API.stop(id), { method: 'POST' }); await follow(); } catch (err) { deps.runner.check(); }
    }
    // Asks for the player's own measurement now, and again while it runs; a finished one's values are kept in the browser and answered from.
    async function follow() {
        clearTimeout(s.poll);
        const job = s.player.job, name = s.name;
        if (!s.open || !job || deps.runner.view() !== 'search') { s.job = null; return draw(); }
        const again = () => { if (s.open && s.name === name) s.poll = setTimeout(follow, POLL_MS); };
        try {
            const { ok, body } = await deps.runner.request(API.status(job.id));
            if (s.name !== name) return;
            if (!ok) { delete s.player.job; s.job = null; keepPlayer(); return draw(); } // the runner's folder is gone: nothing to follow
            s.job = { state: body.state, progress: body.live?.progress ?? null, stopping: !!body.live?.stopping, error: body.error };
            if (body.state === 'running') again();
            else if (body.state === 'done' && body.values) {
                delete s.player.job; s.job = null;
                Object.assign(s.player, { values: body.values, key: job.key, sim: deps.sim ?? null, at: body.updated });
                keepPlayer(); drawSettings(); return solve();
            }
            draw();
        } catch (err) { if (err?.name === 'TimeoutError') again(); else { s.job = null; deps.runner.check(); draw(); } } // a busy PC answers late: asked again
    }

    // ---- drawing ----
    // The one line that says what to do when no runner of this page's version answers, or null when one does.
    function runnerLine() {
        const view = deps.runner.view(), get = (key) => `<a class="btn btn-secondary btn-sm" href="${esc(deps.downloadUrl)}" target="_blank" rel="noopener">${esc(deps.link(key))}</a>`;
        const line = (text, ...more) => `<span class="tp-runner" data-tp-runner="${esc(view)}">${esc(text)}</span> ${more.join(' ')}`;
        if (view === 'search') return null;
        if (view === 'connect') return line(t('runner.connect'), button('connect', deps.link('connect')), get('getRunner'));
        if (view === 'waiting') return line(t('runner.waiting'), get('getRunner'));
        if (view === 'old') return line(t('runner.old'), get('getNew'));
        if (view === 'blocked') return line(t('runner.blocked'));
        if (['unsupported', 'other', 'newer', 'framed'].includes(view)) return line(deps.link(view), ...(view === 'other' ? [button('connect', deps.link('connect'))] : []));
        return line(t('runner.checking'));
    }
    const maxSeconds = () => measureTime(rules, navigator.hardwareConcurrency || 4, s.player.values?.threadSeconds || undefined).seconds;
    function draw() { if (s.page && s.open) { drawAnswer(); publish(); } }
    function drawAnswer() {
        const twice = s.page.sameNames(); // a player is found by name: with two of one name nothing is measured or answered
        if (twice) return morphInto(el('tpAnswer'), `<div class="tp-note" data-tp-same>${esc(twice)}</div>`);
        const x = say(), { answer, belts: back, watch, bigger, more, error } = s.got, { slots } = x, unknown = s.belt && !s.talismans;
        const state = s.starting ? 'starting' : s.job?.state === 'running' ? (s.job.stopping ? 'stopping' : 'running') : s.job?.state === 'stopped' ? 'stopped' : s.job?.state === 'error' ? 'failed' : more ? 'more' : 'none';
        const m = { state, seconds: maxSeconds(), progress: s.job?.progress, error: s.job?.error, belt: !!s.belt, runner: runnerLine() };
        const out = [];
        if (s.page.otherPlace) out.push(`<div class="tp-note" data-tp-place>${esc(t('set.onePlace', { place: s.page.place() }))}</div>`);
        if (s.marketError) out.push(`<div class="tp-note">${esc(t('market.failed', { error: s.marketError }))} ${button('market', t('market.again'), 'secondary')}</div>`);
        if (s.message) out.push(`<div class="tp-note">${esc(s.message)}</div>`);
        const ask = !s.player.values || more || running() || ['stopped', 'failed'].includes(state);
        if (unknown) out.push(band('busy', esc(t('unknown.big')), [esc(t('unknown.text'))]));
        else if (ask) out.push(measureBand(m, x));
        if (s.player.values && !unknown && !more) {
            if (error) out.push(`<div class="tp-note">${esc(error)}</div>`);
            else if (answer) out.push(answerBand(answer, x, back), biggerHtml(bigger === true ? null : bigger, x));
            else if (!s.marketError) out.push(band('busy', '…', [esc(t(s.market ? 'working' : 'market.reading'))]));
        }
        if (s.belt) out.push(cardsHtml({ answer, talismans: s.talismans, slots, draft: s.draft }, x));
        const market = s.market ? t('market.at', { time: esc(whenText(s.market.timestamp * 1000)) }) : '';
        if (answer?.kind === 'wait' && !answer.slots && watch) out.push(watchHtml(watch === true ? null : watch, market, x));
        if (back && answer?.kind === 'wait') out.push(beltsHtml(back, x));
        if (answer?.again) out.push(againHtml(answer.again, x));
        if (isStale(s.player, s.key, deps.sim) && !running()) out.push(`<div class="tp-note" data-tp-stale>${esc(t('measure.stale', { date: whenText(s.player.at).slice(0, 10) }))} ${m.runner ?? button('start', t('measure.again'))}</div>`);
        morphInto(el('tpAnswer'), out.join(''));
    }
    const fill = (select, options, value) => { const had = [...select.options].map((o) => [o.value, o.text]); if (JSON.stringify(had) !== JSON.stringify(options)) select.replaceChildren(...options.map(([v, text]) => new Option(text, v))); select.value = value; };
    function drawSettings() {
        const now = settings(), slots = belts.find((b) => b.item === s.belt)?.slots ?? 0, buying = !!s.belt || s.got.answer?.kind === 'step';
        fill(el('tpPlayer'), s.page.slots.map((p) => [p.name, p.name]), s.name);
        fill(el('tpBelt'), [['', t('set.noBelt')], ...belts.map((b) => [b.item, t(b.slots === 1 ? 'set.beltSlot' : 'set.beltSlots', { belt: deps.item(b.item), n: b.slots })])], s.belt ?? '');
        fill(el('tpGain'), [['own', t('set.own')], ['party', t('set.party')]], now.gain);
        fill(el('tpFirst'), [['fill', t('set.fill')]], 'fill');
        const text = (id, value) => { const input = el(id); if (document.activeElement !== input) { input.value = value; input.classList.remove('is-invalid'); } };
        text('tpLimit', String(now.limit));
        const coin = (v) => (v === undefined || v === null || Number.isNaN(v) ? '' : String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ','));
        text('tpSavings', s.player.savings ?? coin(savings()));
        text('tpCoin', s.player.coin ?? coin(s.got.answer?.ownPerDay));
        el('tpPlayerHint').textContent = t('set.playerHint', { n: s.page.slots.length, place: s.page.place() });
        const seen = !s.live ? null : s.linked[s.name] === s.live.id ? t('set.live') : t('set.lastSeen', { time: whenText(s.live.at) });
        el('tpBeltHint').textContent = s.beltFrom === 'hand' ? t('set.hand') : seen ?? t('set.page');
        el('tpGainHint').textContent = t(now.gain === 'party' ? 'set.gainHintParty' : 'set.gainHint');
        el('tpSavingsHint').textContent = s.player.savings !== undefined ? t('set.hand') : savings() === undefined ? t('set.savingsNone') : Number.isFinite(s.live?.coin) ? seen : t('set.savingsHint');
        el('tpCoinHint').textContent = t(s.player.coin !== undefined ? 'set.hand' : 'set.coinHint');
        for (const part of modal.querySelectorAll('[data-tp-buying]')) part.hidden = !buying;
        for (const part of modal.querySelectorAll('[data-tp-many]')) part.hidden = slots < 2;
    }

    // ---- what the player does ----
    const setSetting = (change) => { writeStore(deps.storage(), SETTINGS_KEY, { ...settings(), ...change }); drawSettings(); solve(); };
    function openEditor(slot) {
        const now = s.talismans?.[slot], rows = (lines) => Array.from({ length: rules.maxLines }, (_, i) => ({ id: lines?.[i]?.id ?? '', grade: lines?.[i]?.grade ?? 1 }));
        s.draft = { slot, rows: rows(now?.lines), lock: now?.lock ?? -1, pending: rows(now?.pending) };
        draw();
    }
    function saveEditor() {
        const r = typedTalisman(s.draft), { slot } = s.draft;
        if (r.error) { s.draft.error = r.error; return draw(); }
        const next = (s.talismans ?? Array.from({ length: belts.find((b) => b.item === s.belt).slots }, () => null)).slice();
        next[slot] = r.talisman; s.draft = null;
        typed({ talismans: next });
    }
    const settle = (slot, useNew) => typed({ talismans: s.talismans.map((x, i) => (i === slot ? settleRoll(x, useNew) : x)) });
    modal.addEventListener('click', (event) => {
        const b = event.target.closest('[data-tp]');
        if (!b) return;
        const slot = Number(b.dataset.slot);
        ({ start, stop, connect: () => deps.runner.connect(), market: readMarket, edit: () => openEditor(slot), save: saveEditor, cancel: () => { s.draft = null; draw(); }, used: () => settle(slot, true), kept: () => settle(slot, false) })[b.dataset.tp]?.();
    });
    modal.addEventListener('change', (event) => {
        const f = event.target, { tpField } = f.dataset;
        if (tpField === 'lock') { s.draft.lock = Number(f.dataset.row); return; }
        if (tpField) { s.draft[tpField][Number(f.dataset.row)][f.dataset.of] = f.value; delete s.draft.error; return; }
        if (f.id === 'tpPlayer') { readPage(f.value); drawSettings(); s.job = null; solve(); follow(); live.ask(); }
        else if (f.id === 'tpBelt') typed({ belt: f.value || null, talismans: s.talismans });
        else if (f.id === 'tpGain') setSetting({ gain: f.value });
    });
    // A typed figure counts a moment after the last key; a field emptied goes back to where it starts.
    modal.addEventListener('input', (event) => {
        const f = event.target;
        if (!['tpLimit', 'tpSavings', 'tpCoin'].includes(f.id)) return;
        clearTimeout(s.typing[f.id]); // one timer a field: the next field typed in must not drop this one
        s.typing[f.id] = setTimeout(() => {
            const text = f.value.trim(), v = amount(text), bad = Number.isNaN(v) || (f.id === 'tpLimit' && v === 0);
            f.classList.toggle('is-invalid', bad);
            if (bad) return;
            if (f.id === 'tpLimit') return setSetting({ limit: v ?? SETTINGS.limit });
            const field = f.id === 'tpSavings' ? 'savings' : 'coin';
            if (v === null) delete s.player[field]; else s.player[field] = text;
            keepPlayer(); drawSettings(); draw();
        }, TYPING_MS);
    });
    modal.addEventListener('focusout', (event) => { if (s.page && ['tpLimit', 'tpSavings', 'tpCoin'].includes(event.target.id)) setTimeout(() => { if (s.open) drawSettings(); }, TYPING_MS + 100); });

    modal.addEventListener('show.bs.modal', () => {
        s.open = true; s.message = '';
        readPage(); drawSettings(); draw();
        deps.runner.open(); readMarket(); live.ask();
        Promise.resolve(deps.loadNames?.()).catch(() => {}); // not loaded: the names are English
        navigator.locks?.request('talismanPlanner', { mode: 'shared' }, () => new Promise((free) => { if (s.open) s.unlock = free; else free(); })).catch(() => {}); // a page that holds a lock is not frozen while it is hidden
    });
    window.addEventListener('pagehide', () => { if (s.open) live.gone(); });
    modal.addEventListener('hide.bs.modal', () => { s.open = false; live.gone(); s.unlock?.(); s.unlock = null; s.turn++; s.asked = null; clearTimeout(s.poll); for (const id of Object.values(s.typing)) clearTimeout(id); deps.runner.close(); });
    return {
        runnerChanged() { if (s.open) { draw(); follow(); } },
        languageChanged() { if (s.open) { drawSettings(); draw(); } },
    };
}
