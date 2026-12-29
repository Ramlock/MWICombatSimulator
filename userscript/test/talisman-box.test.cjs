// Node test: what the game page says of the Talisman planner's answer (userscript/mwics-exporter.user.js talismanSays, createTalismanBox): every state, in three languages.
// Invented characters and figures only. Run: node userscript/test/talisman-box.test.cjs [show]   (show: prints every box)
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { TALISMAN_TEXT, talismanSays, createTalismanBox, shortCoin } = require(path.join(__dirname, '..', 'mwics-exporter.user.js'));

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok - ' + name); };
const LANGS = ['en', 'pt', 'zh'], ORB = '/items/focus_orb', NOW = new Date(2026, 11, 29, 1, 5).getTime();
const names = { en: { [ORB]: 'Focus Orb', echo: 'Echo', smite: 'Smite' }, pt: { [ORB]: 'Orbe de Foco', echo: 'Eco', smite: 'Castigo' }, zh: { [ORB]: '专注灵珠', echo: '回响', smite: '惩击' } };
const answer = (more) => ({ state: 'answer', limit: 180, gain: 'own', slot: 0, cost: 41e6, profit: 690e3, margin: 24e3, now: 1, earns: 690e3, earnsMargin: 24e3, names, at: NOW - 111 * 60000, ...more });
const step = (action, more = {}) => ({ action, item: ORB, count: 1, price: 2.15e6, ...more });
const view = (a, state = 'answer') => ({ state, message: a, talismans: [], belt: '/items/dragon_belt', answer: a });
const says = (v, o = {}) => talismanSays(v, { lang: 'en', name: 'Aster', now: NOW, slot: 0, ...o });
const text = (s) => [s.big, ...s.lines].join(' ').replace(/\*/g, '');

const GOOD = answer({ kind: 'keep', useNew: true, by: 38e6, step: step('focus', { focus: ['echo', 'smite'] }) }), BAD = answer({ kind: 'keep', useNew: false, by: -21e6, step: step('reshaping', { item: '/items/reshaping_orb', price: 1.6e6 }) });
const NEXT = answer({ kind: 'step', step: step('focus', { focus: ['echo', 'smite'] }) });
const STATES = {
    'a good roll': [view(GOOD)], 'a good roll, in combat': [view(GOOD), { fighting: true }], 'a roll that is not worth it': [view(BAD)], 'a roll worth the same': [view({ ...BAD, by: 0 })], 'for the party': [view({ ...GOOD, gain: 'party' })],
    'a good roll, then nothing more': [view({ ...GOOD, step: { action: 'stop', price: 0 } })],
    'the next roll': [view(NEXT)], 'the next roll, on the other talisman': [view(NEXT), { slot: 1 }], 'the next roll, no talisman at hand': [view(NEXT), { slot: undefined }], 'the next roll, for the party': [view({ ...NEXT, gain: 'party' })],
    ...Object.fromEntries(['reforging', 'mutation', 'attunement', 'exchange', 'create'].map((a) => [a, [view(answer({ kind: 'step', step: step(a) }))]])),
    'add a line, in combat': [view(answer({ kind: 'step', step: step('upgrade', { count: 2 }) })), { fighting: true }], lock: [view(answer({ kind: 'step', step: step('bind', { lock: { id: 'echo', grade: 3 } }) }))], unlock: [view(answer({ kind: 'step', step: { action: 'unlock', price: 0 } }))],
    'the first belt': [view(answer({ kind: 'step', slot: undefined, step: step('belt') }))], 'a bigger belt': [view(answer({ kind: 'step', slot: undefined, cost: undefined, step: step('belt') }))],
    done: [view(answer({ kind: 'done' }))], 'wait, with a belt': [view(answer({ kind: 'wait' }))], 'wait, with no belt': [{ ...view(answer({ kind: 'wait' })), belt: null }], 'old values': [view({ ...NEXT, stale: true })],
    working: [view(null, 'working')], closed: [view(null, 'closed')], 'closed, with the last answer': [view(NEXT, 'closed')], 'closed, with a roll\'s answer': [view(GOOD, 'closed')],
    'not measured': [{ ...view(null, 'measure'), message: { takes: 2100 } }], 'measured too little': [{ ...view(null, 'measure'), message: { takes: 7500, more: true, goOn: true } }], measuring: [{ ...view(null, 'measure'), message: { running: true, left: 1260 } }], look: [view(null, 'look')], 'another player': [{ ...view(null, 'other'), message: { shown: 'Briar' } }],
};
if (process.argv[2] === 'show') for (const l of LANGS) for (const [k, [v, o]] of Object.entries(STATES)) { const s = says(v, { ...o, lang: l }); console.log(`${l} | ${k} | [${s.tone}] ${s.big}\n      ${s.lines.join('\n      ')}`); }

test('three languages: the same texts, each with the same places to fill in, and stars in pairs', () => {
    const keys = Object.keys(TALISMAN_TEXT.en), places = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    for (const l of LANGS) { assert.deepEqual(Object.keys(TALISMAN_TEXT[l]).sort(), keys.slice().sort()); for (const k of keys) { assert.equal(places(TALISMAN_TEXT[l][k]), places(TALISMAN_TEXT.en[k]), l + ' ' + k); assert.equal(TALISMAN_TEXT[l][k].split('*').length % 2, 1, l + ' ' + k); } }
});
test('every state says something in each of them, with nothing left to fill in', () => {
    for (const l of LANGS) for (const [k, [v, o]] of Object.entries(STATES)) { const s = says(v, { ...o, lang: l }); assert.ok(s.big && s.lines.length && s.lines.every((x) => x.trim() && x.split('*').length % 2 === 1), l + ' ' + k); assert.doesNotMatch(text(s), /[{}]|undefined|NaN|null|\/items\//, l + ' ' + k); }
    assert.equal(says({ state: 'none', message: null, talismans: [], belt: null, answer: null }), null);
    assert.equal(says(view(null)), null); // an answer to another state of the talismans is never shown
});
test('the two buttons are called what the game calls them', () => {
    const game = [...fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n.js'), 'utf8').matchAll(/"?keepCurrent"?: ("[^"]*"),\s*"?useNewRoll"?: ("[^"]*")/g)].map((m) => JSON.parse(m[1]) + '|' + JSON.parse(m[2]));
    assert.equal(game.length, 3);
    for (const l of LANGS) assert.ok(game.includes(TALISMAN_TEXT[l].keep + '|' + TALISMAN_TEXT[l].use), l);
    // and the planner page's two buttons what its own page calls them
    for (const l of LANGS) { const { start, goOn } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'locales', l, 'common.json'), 'utf8')).talismanPlanner.measure; assert.deepEqual([TALISMAN_TEXT[l].start, TALISMAN_TEXT[l].goOn], [start, goOn]); }
});
test('a roll that waits: which button, what it is worth, what comes after', () => {
    const good = says(view(GOOD)), bad = says(view(BAD));
    assert.deepEqual([good.tone, good.big, ...good.lines], ['good', 'Use New Roll', 'It is worth *38M* more to you over 180 days than going on from the current modifiers.', 'After that: *Focus Orb* on this talisman, 2,150k.']);
    assert.deepEqual([bad.tone, bad.big, ...bad.lines], ['hold', 'Keep Current', 'The new roll is worth *21M* less to you over 180 days than going on from the current modifiers.', 'After that: *Reshaping Orb* on this talisman, 1,600k.']);
    assert.match(text(says(view({ ...GOOD, gain: 'party' }))), /more to the party/);
    assert.match(text(says(view({ ...BAD, by: 0 }))), /no more than the current modifiers/);
    assert.match(text(says(view({ ...GOOD, step: { action: 'stop', price: 0 } }))), /After that: this talisman is done\./);
});
test('in combat: named only where the game refuses the step', () => {
    const line = /while you are in combat/, up = view(answer({ kind: 'step', step: step('upgrade') }));
    assert.match(text(says(view(GOOD), { fighting: true })), line); assert.match(text(says(up, { fighting: true })), line);
    for (const v of [view(BAD), view(NEXT)]) assert.doesNotMatch(text(says(v, { fighting: true })), line);
    for (const v of [view(GOOD), up]) assert.doesNotMatch(text(says(v)), line);
});
test('the next step: item and price, its lines, why, and the talisman by its number unless the box stands at it', () => {
    const here = says(view(NEXT));
    assert.deepEqual([here.tone, here.big, here.item, ...here.lines], ['step', 'Focus Orb · 2,150k', ORB, 'Focus on: *Echo, Smite*.', 'The grades stay, only the line types change.', 'Finishing this talisman takes 41M on average from here and ends at *690k ± 24k* per day: it pays back within your 180 days.']);
    assert.match(text(says(view(NEXT), { slot: 1 })), /Use it on talisman 1\./); assert.match(text(says(view(NEXT), { slot: undefined })), /Use it on talisman 1\./);
    assert.match(text(says(...STATES.lock)), /Lock Echo G3 on this talisman/); assert.match(says(...STATES['add a line, in combat']).big, /^2 × Focus Orb/); assert.equal(says(...STATES.unlock).big, 'Unlock');
    assert.match(text(says(...STATES['the first belt'])), /costs 41M in all/); assert.match(text(says(...STATES['a bigger belt'])), /talismans are done/);
    assert.equal(says(view(NEXT), { lang: 'pt-BR' }).big, 'Orbe de Foco · 2,150k'); assert.equal(says(view({ ...NEXT, names: undefined }), { lang: 'zh' }).big, 'Focus Orb · 2,150k'); assert.equal(says(view(NEXT), { lang: 'constructor' }).big, 'Focus Orb · 2,150k');
});
test('no answer: closed says when the last one came, a measurement how long it takes', () => {
    const closed = says(view(NEXT, 'closed'));
    assert.equal(closed.tone, 'off'); assert.equal(closed.open, true); assert.equal(closed.lines[1], 'At 2026-12-28 23:14 it said: *Focus Orb* on this talisman, 2,150k.');
    assert.equal(says(view({ ...GOOD, at: NOW - 60000 }, 'closed')).lines[1], 'At 01:04 it said: *Use New Roll*.'); assert.equal(says(view(null, 'closed')).lines.length, 1);
    assert.match(text(says(...STATES['not measured'])), /Click Start on its page; it can take up to 35 min\./); assert.match(text(says(...STATES['measured too little'])), /Click Go on .* up to 2 h 5 min\./); assert.match(text(says(...STATES.measuring)), /At most 21 min left\./);
    assert.match(text(says(...STATES['another player'])), /shows Briar\. Choose Aster/);
});
test('Coin is written as the planner writes it', () => assert.deepEqual([0, 850, 9999, 10000, 1.6e6, 9.999e6, 1.2e7, 1.5e10].map(shortCoin), ['0', '850', '9,999', '10k', '1,600k', '9,999k', '12M', '15B']));

// ---- the element ----
const doc = () => {
    const el = (tag) => ({ tag, kids: [], attrs: {}, hidden: false, textContent: '', appendChild(e) { this.kids.push(e); e.up = this; return e; }, remove() { this.up.kids.splice(this.up.kids.indexOf(this), 1); }, setAttribute(k, v) { this.attrs[k] = v; }, attachShadow() { return (this.shadow = el('shadow')); } });
    return { createElement: el, createElementNS: (_, tag) => el(tag) };
};
const all = (e, tag) => [...(e.tag === tag ? [e] : []), ...e.kids.flatMap((k) => all(k, tag))], words = (e) => e.textContent + e.kids.map(words).join('');
test('the box: hidden with nothing to say, one box after another, bold words, the item\'s picture, no button', () => {
    const b = createTalismanBox(doc(), 'https://example.org/', () => 'en'), root = b.host.shadow;
    b.show(null, ''); assert.equal(b.host.hidden, true);
    b.show(says(view(NEXT)), '/items.svg'); assert.equal(b.host.hidden, false);
    assert.equal(all(root, 'use')[0].attrs.href, '/items.svg#focus_orb'); assert.deepEqual(all(root, 'b').map((e) => e.textContent), ['Echo, Smite', '690k ± 24k']); assert.equal(all(root, 'a').length, 0);
    const kept = root.kids[1]; b.show(says(view(NEXT)), '/items.svg'); assert.equal(root.kids[1], kept); // the same again: not drawn anew
    b.show(says(view(NEXT)), ''); assert.equal(all(root, 'use').length, 0); // no picture known: the words alone
    b.show(says(view(null, 'closed')), ''); assert.equal(root.kids.length, 2); assert.equal(all(root, 'a')[0].href, 'https://example.org/'); assert.match(words(root.kids[1]), /^Planner page closedCombat Tracker/); assert.equal(all(root, 'button').length, 0);
    b.show(says(view({ ...GOOD, names: { en: { [ORB]: '<img src=x>*' } } })), ''); assert.equal(all(root, 'img').length, 0); assert.match(words(root.kids[1]), /<img src=x>/); // a name is text
    b.show(null, ''); assert.equal(b.host.hidden, true); assert.equal(root.kids.length, 1);
});
console.log(n + ' passed');
