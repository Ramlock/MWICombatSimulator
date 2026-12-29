// The Talisman planner window's side of the live link with the MWI Combat Tracker on the game page. The Tracker (userscript/mwics-exporter.user.js, createTalismanLink)
// passes each message on: a talisman, belt or Coin that changes in the game comes in here, the window's answer goes back. It rests on events alone, never on a timer:
// the browser slows the timers of a hidden page down to one a minute, and this page is hidden while its player plays.
// DOM-free, tested in Node (tools/test/talisman-live.mjs). Code doc: docs/codebase/talisman-planner.md, "The live link".
export const V = 1; // the messages' version: a page and a Tracker of two versions say nothing to each other
export const FROM_GAME = 'mwics-talisman-game', TO_GAME = 'mwics-talisman-planner';
export const MARKET_OLD_MS = 30 * 60000; // prices older than this are read again when the talismans change in the game

// target: what the events pass on (the document); heard(message): a character's state { id, name, sig, belt, talismans, coin }; left(message): its game page closed.
export function createLive({ target, heard, left, now = () => Date.now() }) {
    let n = 0, said = '';
    const post = (body) => target.dispatchEvent(new CustomEvent(TO_GAME, { detail: JSON.stringify({ v: V, ...body, t: now(), n: ++n }) }));
    target.addEventListener(FROM_GAME, (event) => {
        let m = null;
        try { m = JSON.parse(event.detail); } catch { return; }
        if (m?.v !== V || typeof m.id !== 'string' || typeof m.name !== 'string') return;
        if (m.bye) return left(m);
        if (typeof m.sig !== 'string' || !Array.isArray(m.talismans)) return;
        said = ''; // it asks: the answer goes out again, also when it is the one of before
        heard(m);
    });
    return {
        ask() { said = ''; post({ ask: true }); }, // every open game page says how its character stands
        say(id, sig, body) { const text = JSON.stringify([id, sig, body]); if (text !== said) { said = text; post({ id, sig, ...body }); } },
        gone() { said = ''; post({ gone: true }); },
    };
}

// The game's names of what an answer speaks of, in every language: { <language>: { <item hrid or line id>: name } }. The game page may be in another language than this one,
// and the Tracker has no names but English ones. item(hrid, language), line(id, language).
export const LANGUAGES = ['en', 'pt', 'zh'];
export function namesFor({ step }, { item, line }) {
    if (!step) return {};
    const lines = [...(step.focus ?? []), ...(step.lock ? [step.lock.id] : [])];
    return { names: Object.fromEntries(LANGUAGES.map((lng) => [lng, Object.fromEntries([...(step.item ? [[step.item, item(step.item, lng)]] : []), ...lines.map((id) => [id, line(id, lng)])])])) };
}

// What the game page is told of an answer (tools/talisman/plan/answer.mjs): the step and the figures of its reason. limit, gain: the settings it was worked out for.
export function answerFor(a, { limit, gain }) {
    const out = { state: 'answer', kind: a.kind, limit, gain };
    if (a.earns) Object.assign(out, { earns: a.earns.profit, earnsMargin: a.earns.margin });
    const slot = a.kind === 'keep' ? a.slot : a.kind === 'step' ? a.step.slot : undefined, c = slot === undefined ? null : a.slots[slot];
    if (a.kind === 'keep') Object.assign(out, { useNew: a.keep, by: c.roll.by });
    if (a.kind === 'step' && !c) Object.assign(out, { step: { action: a.step.action, item: a.step.item, count: a.step.count, price: a.step.price }, ...(a.plan ? { cost: a.plan.cost, profit: a.plan.profit, margin: a.plan.profitMargin } : {}) });
    if (!c) return out;
    const line = c.bind === undefined || !c.talisman ? null : c.talisman.lines[c.bind];
    return { ...out, slot, cost: c.cost, profit: c.profit, margin: c.profitMargin, now: c.now.profit,
        step: { action: c.action, ...(c.item ? { item: c.item.item, count: c.item.count } : {}), price: c.price, ...(c.focus?.length ? { focus: c.focus } : {}), ...(line ? { lock: line } : {}) } };
}
