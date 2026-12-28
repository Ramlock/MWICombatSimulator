// Test: the what-if search over places. (1) The pure module (tools/whatif/places.mjs): the place list by the Rules switch, a look's figure, the
// order of steps, the survival rule, the cut applied again before each place, Search anyway. (2) The shared run key (tools/whatif/runkey.mjs).
// (3) A whole run of places through the runner (tools/whatif/runner/places-job.mjs) on the synthetic scenario (tools/whatif/synthetic.mjs, with
// per-place figures): the real optimizer and the real look process, no engine run. Generic setups only, no private data; a temporary folder, removed.
// Usage: node tools/test/run-tests.mjs whatif-places.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (p) => import(pathToFileURL(path.join(root, p)).href);
const P = await mod('tools/whatif/places.mjs');
const K = await mod('tools/whatif/runkey.mjs');
const { RULES_VERSION } = await mod('src/combatsimulator/rulesSetting.mjs');
const { gameMapFor } = await mod('tools/whatif/gameData.mjs');
const { applyOps } = await mod('src/whatif/applyOps.mjs');
let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const near = (a, b, e) => Math.abs(a - b) <= e;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- (1) The pure module ----
{
    const live = P.placeList(gameMapFor('actionDetailMap', 'live')), test = P.placeList(gameMapFor('actionDetailMap', 'test'));
    check(live.length === 72 && test.length === 72, 'place list: 12 planets x T0-T5, under live and under test rules', `${live.length} ${test.length}`);
    check(test.some((p) => p.zone === '/actions/combat/dragon_planet') && live.some((p) => p.zone === '/actions/combat/dragon_planet'), 'place list: the Dragon Planet under both');
    check(live.slice(0, 6).every((p, i) => p.zone === live[0].zone && p.tier === i), 'place list: one planet at every tier, T0 first');
    check(P.placeKey(P.placeOf('/actions/combat/x#3')) === '/actions/combat/x#3' && P.placeOf('/actions/combat/x#3').tier === 3, 'place key: zone#tier both ways');
}
{
    // Four runs of 10, 12, 14, 16 on a 2-player party, 1 party death per hour: mean 13, sd 2.582, se 1.291, t(99 %, 3 df) 5.841 -> range +-7.54; 0.5 deaths per player-hour.
    const cp = (v, d = 1) => ({ simHours: 50, party: { profitAfterTaxPerDay: v, expPerHour: v * 10, deathsPerHour: d } });
    const f = P.figureOf([10, 12, 14, 16].map((v) => cp(v)), 'profit', 2);
    check(near(f.value, 13, 1e-9) && near(f.se, 1.2910, 1e-3) && near(f.hi - f.value, 7.541, 0.01) && near(f.lo, 13 - 7.541, 0.01) && f.n === 4, 'figure: mean, error and the 99 % t range of four runs', JSON.stringify(f));
    check(near(f.deathsPerPlayerHour, 0.5, 1e-12) && near(f.deathsLo, 0.5, 1e-12) && near(f.deathsHi, 0.5, 1e-12), 'deaths per player-hour: the party\'s over the players; the same in every run: its 99 % range is that value', JSON.stringify(f));
    // Deaths per player-hour 0, 1, 0, 1 (party 0, 2, 0, 2 on 2 players): mean 0.5, sd 0.57735, se 0.288675, t(99 %, 3 df) 5.8409 -> +-1.6861: the range takes in 0.
    const g = P.figureOf([0, 2, 0, 2].map((d) => cp(10, d)), 'profit', 2);
    check(near(g.deathsPerPlayerHour, 0.5, 1e-12) && near(g.deathsLo, 0.5 - 1.6861, 1e-3) && near(g.deathsHi, 0.5 + 1.6861, 1e-3), 'deaths: the 99 % t range of the runs\' deaths per player-hour', JSON.stringify(g));
    check(P.deathsMeasurable(f) && !P.deathsMeasurable(g) && !P.deathsMeasurable(P.figureOf([10, 12].map((v) => cp(v, 0)), 'profit', 2)), 'deaths measurable: only when the 99 % range excludes 0 (none at all, or a range taking in 0, is not)');
    // His rule, 2026-12-11: no placeholder anywhere; the deaths limit is a setting, empty (no limit) by default.
    const rec0 = P.newRecord({ id: 'z', goal: 'profit', players: 2, places: [{ zone: 'A', tier: 0 }], levers: ['equip'] });
    check(!Object.keys(P).some((x) => /placeholder/i.test(x)) && !/placeholder/i.test(JSON.stringify(rec0)), 'no placeholder: no export named so, no record field', Object.keys(P).join());
    check(rec0.deathsLimit === null && !('threshold' in rec0) && P.newRecord({ id: 'z', goal: 'profit', players: 2, places: [], levers: [], deathsLimit: 0.3 }).deathsLimit === 0.3, 'deaths limit: none by default; the run keeps the one set', JSON.stringify(rec0));
    check(P.deathsLimitOf({ deathsLimit: undefined }) === null && P.deathsLimitOf({ deathsLimit: 0.25 }) === 0.25 && P.deathsLimitOf({ deathsLimit: '' }) === null && Number.isNaN(P.deathsLimitOf({ deathsLimit: -1 })) && Number.isNaN(P.deathsLimitOf({ deathsLimit: 0 })) && Number.isNaN(P.deathsLimitOf({ deathsLimit: 'x' })), 'deaths limit of a request: empty is none, a positive number is kept, anything else is refused (NaN)');
    check(near(P.figureOf([10, 12, 14, 16].map((v) => cp(v)), 'exp', 2).value, 130, 1e-9), 'figure: the EXP goal reads EXP per hour');
    check(P.allowanceOf(5) === 10 && P.allowanceOf(-3) === 0 && P.allowanceOf(undefined) === 0, 'allowance: twice the confirmed gain, a loss counts as none');
    check(P.cutOf({ hi: 9 }, 20, 10) !== null && P.cutOf({ hi: 10 }, 20, 10) === null && P.cutOf({ hi: 0 }, null, 0) === null, 'cut: dropped only when the upper end plus the allowance is below the best lower end');
}
{
    // A walk through the steps with made-up outcomes, a deaths limit of 0.5 set. Places A..E: B has the best first look (home); its search confirms a gain of 5.
    const fig = (value, half = 1, deaths = 0, dHalf = 0) => ({ value, se: half / 3, lo: value - half, hi: value + half, n: 4, deathsPerPlayerHour: deaths, deathsLo: deaths - dHalf, deathsHi: deaths + dHalf });
    const pl = ['A', 'B', 'C', 'D', 'E'].map((z) => ({ zone: z, tier: 0 }));
    let r = P.newRecord({ id: 'x', goal: 'profit', players: 2, places: pl, levers: ['equip', 'foods'], deathsLimit: 0.5 });
    let s = P.nextStep(r);
    check(s.kind === 'look' && s.name === 'first' && s.places.length === 5 && s.ops.length === 0, 'steps: the first look, every place, nothing applied');
    r = P.foldStep(r, s, { 'A#0': fig(50), 'B#0': fig(60), 'C#0': fig(40), 'D#0': fig(55, 1, 2), 'E#0': fig(30) });
    check(r.home === 'B#0', 'steps: the home place is the best first look');
    s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'home' && s.place === 'B#0' && s.levers.join() === 'equip,foods', 'steps: the normal search at the home place, with the window\'s ticks');
    const homeOps = [{ op: 'enhance', player: 'p', slot: 'head', delta: 1 }];
    r = P.foldStep(r, s, P.searchOutcome('h1', { confirmation: { ops: homeOps, gain: 5, se: 1, accepted: true } }));
    check(r.allowance === 10 && r.homeOps.length === 1, 'steps: the home result is applied, the allowance is twice its confirmed gain');
    s = P.nextStep(r);
    check(s.kind === 'close' && s.role === 'home' && s.searchId === 'h1', 'steps: the closing look of the home search');
    r = P.foldStep(r, s, fig(65, 1));
    s = P.nextStep(r);
    check(s.kind === 'look' && s.name === 'second' && s.places.length === 4 && !s.places.includes('B#0') && s.ops === r.homeOps, 'steps: the second look, every other place, the home result applied');
    // Second look: A 58, D 57 (dies), C 52 (cut: 53 + 10 < 64), E 54 (not cut: 55 + 10 >= 64 at first; cut once A's total raises the best).
    r = P.foldStep(r, s, { 'A#0': fig(58), 'C#0': fig(52), 'D#0': fig(57, 1, 1), 'E#0': fig(54) });
    check(r.order.join() === 'A#0,D#0,E#0,C#0', 'steps: the places in descending order of the second look', r.order.join());
    s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'search' && s.place === 'A#0' && s.ops.length === 1, 'steps: A survives and can still win: its search, on the home result');
    r = P.foldStep(r, s, P.searchOutcome('a1', { confirmation: { ops: [{ op: 'enhance', player: 'p', slot: 'body', delta: 1 }], gain: 9 } }));
    s = P.nextStep(r);
    check(s.kind === 'close' && s.place === 'A#0', 'steps: the closing look of A');
    r = P.foldStep(r, s, fig(70, 1));
    check(r.rows['A#0'].status === 'searched' && r.rows['A#0'].ops.length === 2, 'steps: A searched; its changes are the home result then its own');
    s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'survival' && s.place === 'D#0' && s.levers.join() === 'abilities,order,triggers,foods', 'steps: D, with measurable deaths: a survival search first (abilities, order, triggers, foods)');
    r = P.foldStep(r, s, P.searchOutcome('d1', { confirmation: { ops: [{ op: 'food', player: 'p', index: 0, item: 'x' }], gain: 1 } }));
    s = P.nextStep(r);
    check(s.kind === 'close' && s.role === 'survival', 'steps: the closing look of the survival search');
    r = P.foldStep(r, s, fig(57, 1, 0.5));
    s = P.nextStep(r);
    check(s.kind === 'mark' && s.status === 'dies' && s.place === 'D#0' && s.reason.limit === 0.5, 'steps: deaths still at the limit set after its survival search: dropped as dies', JSON.stringify(s));
    r = P.foldStep(r, s, null);
    s = P.nextStep(r);
    check(s.kind === 'mark' && s.status === 'dropped' && s.place === 'E#0' && s.reason.bestLo === 69, 'steps: the cut applied again: E is dropped against A\'s total, the best so far', JSON.stringify(s));
    r = P.foldStep(r, s, null);
    s = P.nextStep(r); r = P.foldStep(r, s, null);
    check(r.rows['C#0'].status === 'dropped', 'steps: C dropped by the cut');
    s = P.nextStep(r);
    check(s.kind === 'done', 'steps: done once no place waits');
    r = P.foldStep(r, s, null);
    r = P.forcePlace(r, 'D#0');
    s = P.nextStep(r);
    check(r.phase === 'places' && s.kind === 'search' && s.role === 'search' && s.place === 'D#0' && s.ops.length === 2, 'Search anyway: D gets the full search on the home and survival results, no survival rule, no cut');
}
{
    // A survival search that works: the place is then judged by the cut on its closing look.
    const fig = (value, deaths = 0) => ({ value, se: 0.3, lo: value - 1, hi: value + 1, n: 4, deathsPerPlayerHour: deaths, deathsLo: deaths, deathsHi: deaths });
    let r = P.newRecord({ id: 'y', goal: 'profit', players: 1, places: [{ zone: 'A', tier: 0 }, { zone: 'B', tier: 0 }], levers: ['equip'] });
    r = P.foldStep(r, P.nextStep(r), { 'A#0': fig(10), 'B#0': fig(5) });
    r = P.foldStep(r, P.nextStep(r), P.searchOutcome('h', null));
    check(r.homeOps.length === 0 && r.allowance === 0, 'a home search that took no step: nothing applied, allowance 0');
    r = P.foldStep(r, P.nextStep(r), fig(10));
    r = P.foldStep(r, P.nextStep(r), { 'B#0': fig(9, 2) });
    r = P.foldStep(r, P.nextStep(r), P.searchOutcome('s', { confirmation: { ops: [{ op: 'food', player: 'p', index: 0, item: 'x' }], gain: 1 } }));
    r = P.foldStep(r, P.nextStep(r), fig(9.5, 0.1));
    const s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'search' && s.ops.length === 1, 'survival fixed: the closing look survives and can still win, so the full search follows on the survival result');
}
{
    // His rule, 2026-12-11, at the default (no deaths limit). A home; M: deaths 0.3, measurable (0.1 to 0.5); N: deaths 2, not measurable (-1 to 5).
    const fig = (value, deaths = 0, dHalf = 0) => ({ value, se: 0.3, lo: value - 1, hi: value + 1, n: 4, deathsPerPlayerHour: deaths, deathsLo: deaths - dHalf, deathsHi: deaths + dHalf });
    let r = P.newRecord({ id: 'w', goal: 'profit', players: 1, places: ['A', 'M', 'N'].map((zone) => ({ zone, tier: 0 })), levers: ['equip'] });
    r = P.foldStep(r, P.nextStep(r), { 'A#0': fig(10), 'M#0': fig(9), 'N#0': fig(8) });
    r = P.foldStep(r, P.nextStep(r), P.searchOutcome('h', null));
    r = P.foldStep(r, P.nextStep(r), fig(10));
    r = P.foldStep(r, P.nextStep(r), { 'M#0': fig(9.5, 0.3, 0.2), 'N#0': fig(9, 2, 3) });
    let s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'survival' && s.place === 'M#0', 'default: a place with measurable deaths (0.3, its range excluding 0) gets a survival search first', JSON.stringify(s));
    r = P.foldStep(r, s, P.searchOutcome('m-s', null));
    r = P.foldStep(r, P.nextStep(r), fig(9.5, 5, 0.5));
    s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'search' && s.place === 'M#0', 'default: no limit: a place still dying (5 per player-hour) after its survival search is not dropped for deaths; its figure decides', JSON.stringify(s));
    r = P.foldStep(r, s, P.searchOutcome('m', null));
    r = P.foldStep(r, P.nextStep(r), fig(9.6, 5, 0.5));
    s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'search' && s.place === 'N#0' && !r.rows['N#0'].survival, 'default: a place with no measurable deaths (2, its range taking in 0) gets no survival search', JSON.stringify(s));
}
{
    // MWI Manager's ruling 1 (T1035): the deaths limit applies to every place, not only after a survival search. Limit 0.5; N: deaths 0.8, not
    // measurable (-1.2 to 2.8), so no survival search, yet at or over the limit: dies. U: deaths 0.4, not measurable, under it: searched.
    const fig = (value, deaths = 0, dHalf = 0) => ({ value, se: 0.3, lo: value - 1, hi: value + 1, n: 4, deathsPerPlayerHour: deaths, deathsLo: deaths - dHalf, deathsHi: deaths + dHalf });
    let r = P.newRecord({ id: 'u', goal: 'profit', players: 1, places: ['A', 'N', 'U'].map((zone) => ({ zone, tier: 0 })), levers: ['equip'], deathsLimit: 0.5 });
    r = P.foldStep(r, P.nextStep(r), { 'A#0': fig(10), 'N#0': fig(9), 'U#0': fig(8) });
    r = P.foldStep(r, P.nextStep(r), P.searchOutcome('h', null));
    r = P.foldStep(r, P.nextStep(r), fig(10));
    r = P.foldStep(r, P.nextStep(r), { 'N#0': fig(9.5, 0.8, 2), 'U#0': fig(9, 0.4, 2) });
    let s = P.nextStep(r);
    check(s.kind === 'mark' && s.status === 'dies' && s.place === 'N#0' && s.reason.limit === 0.5 && !r.rows['N#0'].survival, 'limit set: a place with no survival search whose second-look deaths (0.8) are at or over the limit (0.5) dies', JSON.stringify(s));
    r = P.foldStep(r, s, null);
    s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'search' && s.place === 'U#0', 'limit set: a place under it (0.4 < 0.5) with no survival search is searched', JSON.stringify(s));
}
{
    // Ruling 2 (T1035, his pick, turn 3d65e808): with a deaths limit set, home is the best first-look place under it; with every place at or over
    // it, home is the best as before; with no limit, or on an old record, nothing changes.
    const fig = (value, deaths = 0) => ({ value, se: 0.3, lo: value - 1, hi: value + 1, n: 4, deathsPerPlayerHour: deaths, deathsLo: deaths, deathsHi: deaths });
    const home = (limit, looks, old = false) => {
        let r = P.newRecord({ id: 'h', goal: 'profit', players: 1, places: Object.keys(looks).map((zone) => ({ zone, tier: 0 })), levers: ['equip'], deathsLimit: limit });
        if (old) { delete r.deathsLimit; Object.assign(r, { version: 1, threshold: 0.5 }); }
        r = P.foldStep(r, P.nextStep(r), Object.fromEntries(Object.entries(looks).map(([z, f]) => [z + '#0', f])));
        return r.home;
    };
    check(home(0.5, { A: fig(10, 0.8), B: fig(9, 0.1), C: fig(8) }) === 'B#0', 'limit 0.5: the better first look A (deaths 0.8, over it) is not home; B, the best under it, is');
    check(home(0.5, { A: fig(10, 0.8), B: fig(9, 0.6) }) === 'A#0', 'limit 0.5, every place at or over it: home is the best first look, as before');
    check(home(null, { A: fig(10, 0.8), B: fig(9, 0.1) }) === 'A#0', 'no limit: home is the best first look, deaths aside');
    check(home(null, { A: fig(10, 0.8), B: fig(9, 0.1) }, true) === 'A#0', 'old record (threshold 0.5): home is the best first look, as it was picked then');
}
{
    // A record written before the rule (version 1: threshold 0.5, thresholdPlaceholder, looks without a deaths range) goes on by its own rule.
    const fig = (value, deaths = 0) => ({ value, se: 0.3, lo: value - 1, hi: value + 1, n: 4, deathsPerPlayerHour: deaths });
    let r = P.newRecord({ id: 'v', goal: 'profit', players: 1, places: ['A', 'D', 'E'].map((zone) => ({ zone, tier: 0 })), levers: ['equip'] });
    delete r.deathsLimit; Object.assign(r, { version: 1, threshold: 0.5, ['threshold' + 'Placeholder']: true });
    r = P.foldStep(r, P.nextStep(r), { 'A#0': fig(10), 'D#0': fig(9), 'E#0': fig(8) });
    r = P.foldStep(r, P.nextStep(r), P.searchOutcome('h', null));
    r = P.foldStep(r, P.nextStep(r), fig(10));
    r = P.foldStep(r, P.nextStep(r), { 'D#0': fig(9.5, 0.6), 'E#0': fig(9, 0.3) });
    let s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'survival' && s.place === 'D#0', 'old record: deaths 0.6, at or over its 0.5: a survival search (its own rule)', JSON.stringify(s));
    r = P.foldStep(r, s, P.searchOutcome('d-s', null));
    r = P.foldStep(r, P.nextStep(r), fig(9.5, 0.6));
    s = P.nextStep(r);
    check(s.kind === 'mark' && s.status === 'dies' && s.place === 'D#0', 'old record: still at or over 0.5 after it: dies', JSON.stringify(s));
    r = P.foldStep(r, s, null);
    s = P.nextStep(r);
    check(s.kind === 'search' && s.role === 'search' && s.place === 'E#0', 'old record: deaths 0.3, under its 0.5: no survival search', JSON.stringify(s));
    check(r.version === 1 && r.threshold === 0.5 && !('deathsLimit' in r), 'old record: its rule is not rewritten');
}

{
    // Only the 5 best other places by the second look are searched (his pick B, turn b4bb1a45). Up to 9 places: H home, then P1 (best second look) to P8.
    const { renderPlacesRun, placesProgress, placesSplit } = await mod('src/whatif/placesPanel.mjs');
    const fig = (value, deaths = 0, half = 1) => ({ value, se: 0.3, lo: value - half, hi: value + half, n: 4, deathsPerPlayerHour: deaths, deathsLo: deaths, deathsHi: deaths });
    const N = (n) => Array.from({ length: n }, (_, i) => 'P' + (i + 1));
    // A run up to the end of its second look: looks { <place>: figure }, the home search's gain and total.
    const atPlaces = (looks, { total = fig(100), gain = 50, version, deathsLimit = null } = {}) => {
        let r = P.newRecord({ id: 't', goal: 'profit', players: 1, places: ['H', ...Object.keys(looks)].map((zone) => ({ zone, tier: 0 })), levers: ['equip'], deathsLimit });
        if (version === 1) { delete r.deathsLimit; r.threshold = 0.5; }
        if (version) r.version = version;
        r = P.foldStep(r, P.nextStep(r), Object.fromEntries([['H#0', fig(100)], ...Object.keys(looks).map((z) => [z + '#0', fig(10)])]));
        r = P.foldStep(r, P.nextStep(r), P.searchOutcome('h', { confirmation: { ops: [], gain, cost: 0 } }));
        r = P.foldStep(r, P.nextStep(r), total);
        return P.foldStep(r, P.nextStep(r), Object.fromEntries(Object.entries(looks).map(([z, f]) => [z + '#0', f])));
    };
    // Runs every step left; the places searched (a survival search as <place>:s), in order. A closing look answers closes[place], else 90.
    const finish = (r, closes = {}) => {
        const ran = [];
        for (let i = 0; i < 100; i++) {
            const s = P.nextStep(r);
            if (s.kind === 'search') ran.push(s.place.slice(0, -2) + (s.role === 'survival' ? ':s' : ''));
            r = P.foldStep(r, s, s.kind === 'search' ? P.searchOutcome(s.place + s.role, { confirmation: { ops: [], gain: 1, cost: 0 } }) : s.kind === 'close' ? closes[s.place.slice(0, -2)] ?? fig(90) : null);
            if (s.kind === 'done') break;
        }
        return { r, ran: ran.join() };
    };
    const looks8 = Object.fromEntries(N(8).map((z, i) => [z, fig(90 - i)]).reverse()); // listed worst first: the list's order is not the look's
    const notBest = (r) => N(8).filter((z) => r.rows[z + '#0']?.status === 'dropped' && r.rows[z + '#0'].reason?.notBest === 5).join();
    const prog = (r, key = 'searches') => { const p = placesProgress({ ...r, state: 'stopped' }).find((x) => x.key === key); return p.done + '/' + p.total; };
    check(P.SEARCHED_PLACES === 5, 'top 5: one named constant holds the 5', String(P.SEARCHED_PLACES));
    const r8 = atPlaces(looks8);
    check(notBest(r8) === 'P6,P7,P8' && r8.rows['P6#0'].second.value === 85, 'top 5: once the second look is done, the places outside the 5 best are dropped with their own reason and keep their look', JSON.stringify(r8.rows['P6#0']));
    check(prog(r8) === '0/5', 'top 5: the progress counts only the places that will be searched', prog(r8));
    const d8 = finish(r8);
    check(d8.ran === 'P1,P2,P3,P4,P5' && d8.r.phase === 'done' && notBest(d8.r) === 'P6,P7,P8' && prog(d8.r) === '5/5', 'top 5: 8 other places, only the best 5 are searched, on top of home', d8.ran);
    const f6 = P.forcePlace(d8.r, 'P6#0');
    check(prog(f6) === '5/6', 'top 5: a forced sixth counts in the progress', prog(f6));
    const a6 = finish(f6);
    check(a6.ran === 'P6' && a6.r.rows['P6#0'].status === 'searched' && a6.r.rows['P6#0'].forced && !a6.r.rows['P6#0'].reason && notBest(a6.r) === 'P7,P8', 'top 5: Search anyway on the sixth searches it, on top of the 5; the others stay', a6.ran);
    check(notBest(atPlaces(Object.fromEntries(N(8).map((z) => [z, fig(90)])))) === 'P6,P7,P8', 'top 5: a tie goes by the order of the place list');
    // No allowance: after P1's total (lower end 89), P4 (upper end 88) and P5 (87) are cut. The set is fixed: P6 does not step in.
    const cut = finish(atPlaces(looks8, { gain: 0, total: { ...fig(100), lo: 85 } }));
    check(cut.ran === 'P1,P2,P3' && cut.r.rows['P4#0'].reason?.bestLo === 89 && cut.r.rows['P5#0'].reason?.bestLo === 89 && notBest(cut.r) === 'P6,P7,P8', 'top 5: a place the cut drops inside the 5 is not replaced by the sixth', JSON.stringify({ ran: cut.ran, r: cut.r.rows['P4#0'].reason }));
    const dying = { ...looks8, P3: fig(88, 2), P7: fig(84, 2) };
    const die = finish(atPlaces(dying, { deathsLimit: 0.5 }), { P3: fig(88, 2) });
    check(die.ran === 'P1,P2,P3:s,P4,P5' && die.r.rows['P3#0'].status === 'dies' && notBest(die.r) === 'P6,P7,P8', 'top 5: a place that dies inside the 5 is not replaced; one outside them gets no survival search', die.ran);
    check(prog(atPlaces(dying), 'survival') === '0/1', 'top 5: the count of survival searches leaves out the places outside the 5', prog(atPlaces(dying), 'survival'));
    for (const n of [4, 5]) { const f = finish(atPlaces(Object.fromEntries(N(n).map((z, i) => [z, fig(90 - i)])))); check(f.ran === N(n).join() && !notBest(f.r), `top 5: ${n} other places: all of them searched, no reason`, f.ran); }
    // A record saved before this rule (version 1 or 2) goes on by its own: every place that can still win.
    for (const version of [1, 2]) { const o = finish(atPlaces(looks8, { version })); check(o.ran === N(8).join() && !notBest(o.r) && o.r.version === version, `top 5: an old record (version ${version}) resumes by its old rule, every place searched`, o.ran); }
    const v2 = atPlaces({ A: fig(90, 0.3), B: fig(80, 0.9) }, { version: 2, deathsLimit: 0.5 });
    check(P.survivalDue(v2, v2.rows['A#0'].second) && P.runDeathsLimit(v2) === 0.5, 'top 5: a version 2 record keeps the deaths rule it was made with (measurable deaths, its deaths limit)');
    const homeV2 = P.foldStep({ ...P.newRecord({ id: 'q', goal: 'profit', players: 1, places: ['A', 'B'].map((zone) => ({ zone, tier: 0 })), levers: [], deathsLimit: 0.5 }), version: 2 }, { kind: 'look', name: 'first', places: ['A#0', 'B#0'] }, { 'A#0': fig(10, 0.8), 'B#0': fig(9) }).home;
    check(homeV2 === 'B#0', 'top 5: a version 2 record still picks its home under its deaths limit', homeV2);
    const html = renderPlacesRun({ ...d8.r, state: 'done' }, (key) => key, (z) => z);
    const row = (z) => html.split('<tr ').find((x) => x.includes(`data-place-row="${z}#0"`)) ?? '';
    check(row('P6').includes('places.st.notBest') && row('P6').includes('data-place-anyway="P6#0"') && row('P6').includes('85') && !row('P6').includes('places.st.dropped') && !row('P5').includes('notBest'), 'top 5: the table shows the reason, the look figure and Search anyway on a place outside the 5', row('P6'));
    // The table shows home and the 5 best; the rest sit behind one closed fold with their count (his words, turn 6b14f7a1).
    const split = (r) => { const s = placesSplit ? placesSplit(r) : { shown: [], rest: [] }; return [s.shown, s.rest].map((l) => l.map((x) => x.slice(0, -2)).join()).join(' | '); };
    const unseen = html.slice(html.indexOf('id="whatIfPlacesRest"'));
    check(split(d8.r) === 'H,P1,P2,P3,P4,P5 | P6,P7,P8' && /<tbody id="whatIfPlacesRest"[^>]* hidden>/.test(html) && unseen.includes('data-place-row="P6#0"') && !unseen.includes('data-place-row="P5#0"') && html.includes('data-whatif-more="whatIfPlacesRest"') && html.includes('data-num="3"'), 'fold: home and the 5 best shown, the other 3 behind a closed fold with their count', split(d8.r));
    check(split(f6) === 'H,P1,P2,P3,P4,P5,P6 | P7,P8' && split(a6.r) === split(f6), 'fold: a place sent to Search anyway moves up to the shown rows, before and after its search', split(f6));
    const early = P.newRecord({ id: 'e', goal: 'profit', players: 1, places: ['A', 'B', 'C'].map((zone) => ({ zone, tier: 0 })), levers: [] });
    const homed = P.foldStep(early, P.nextStep(early), { 'A#0': fig(1), 'B#0': fig(3), 'C#0': fig(2) });
    check(split(early) === ' | A,B,C' && split(homed) === 'B | C,A', 'fold: before the 5 are known only the home place shows, once picked', split(early) + ' ; ' + split(homed));
    {   // The Changes column counts changes, not ops: a two-hand swap (three ops) is one, each member of a set one, a player's new foods one; one left alone none.
        const op = (o) => ({ op: o, player: 'p' }), base = P.newRecord({ id: 'c', goal: 'profit', players: 1, places: ['A', 'B'].map((zone) => ({ zone, tier: 0 })), levers: [] });
        const home = P.searchOutcome('h', { steps: [{ ops: [op('equip'), op('equip'), op('equip')] }], best: { foods: { p: { items: [] }, q: { items: [], unchanged: true } }, drinks: {} }, confirmation: { ops: Array(7).fill(op('x')), gain: 5, cost: 1 } });
        const own = P.searchOutcome('b', { steps: [{ ops: Array(4).fill(op('x')), members: [{}, {}] }], best: { foods: {}, drinks: { p: { items: [], unchanged: true } } }, confirmation: { ops: Array(4).fill(op('x')), gain: 5, cost: 2 } });
        const run = (h) => { let r = P.foldStep(base, P.nextStep(base), { 'A#0': fig(3), 'B#0': fig(1) }); for (const out of [h, fig(9), { 'B#0': fig(8) }, own, fig(12)]) r = P.foldStep(r, P.nextStep(r), out); return r; };
        const cells = (r, z) => [...renderPlacesRun({ ...r, state: 'done' }, (key) => key, (x) => x).split('<tr ').find((x) => x.includes(`data-place-row="${z}#0"`)).matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
        const r = run(home), { changes, ...before } = home;
        check(cells(r, 'A')[4] === '2' && cells(r, 'B')[4] === '4' && r.rows['B#0'].cost === 3, 'changes: a place counts its changes, not the ops they are made of (the home search 2; the other place these 2 and its own 2)', JSON.stringify([cells(r, 'A'), cells(r, 'B')]));
        check(cells(run(before), 'B')[4] === '—' && P.searchOutcome('n', { steps: [], best: {} }).changes === 0, 'changes: a record made before searches kept their count shows none; a search that took no step has 0');
    }
    const o2 = atPlaces(looks8, { version: 2 });
    check(split(o2) === 'H,P1,P2,P3,P4,P5 | P6,P7,P8' && split(finish(o2).r) === 'H,P1,P2,P3,P4,P5,P6,P7,P8 | ', 'fold: an old record shows its home, its 5 best by the second look and any other place it searched', split(o2));
    check(!renderPlacesRun({ ...finish(o2).r, state: 'done' }, (key) => key, (z) => z).includes('whatIfPlacesRest'), 'fold: no fold when nothing is behind it');
}

// ---- (2) The run key ----
{
    const hash = (t) => createHash('sha1').update(t).digest('hex');
    const setups = [{ name: 'a', player: { equipment: [{ itemLocationHrid: '/item_locations/head', itemHrid: '/items/x', enhancementLevel: 1 }] } }];
    const o = K.runOptions({ zone: 'z', tier: 2, comexp: 20, comdrop: 20 }, 'f.json');
    check(Object.keys(o).join() === 'comdrop,comexp,tier,zone,prices', 'run options: in the key\'s own order whatever order they come in, and no Cowbells when they are off');
    const ko = K.keyOptionsOf(o, 'rel/f.json', 'live', 'abc'), op = [{ op: 'enhance', player: 'a', slot: 'head', delta: 1 }];
    check(K.runKey(hash, setups, op, ko) === K.runKey(hash, applyOps(setups, op), [], ko), 'run key: a party with a change applied keys as the change on the party (the closing look finds the search\'s runs)');
    check(K.runKey(hash, setups, [], ko) !== K.runKey(hash, setups, [], K.keyOptionsOf(o, 'rel/f.json', 'test', 'abc')), 'run key: a test-rules run never matches a live one');
    const keyOf = (o) => hash(JSON.stringify({ s: setups, o })).slice(0, 16), text = { comdrop: 20, comexp: 20, tier: 2, zone: 'z', prices: 'rel/f.json' };
    check(/^\d{4}-\d\d-\d\d$/.test(RULES_VERSION) && K.runKey(hash, setups, [], ko) === keyOf({ ...text, rulesVersion: RULES_VERSION, simVersion: 'abc' }), 'run key: the setups, the options, the version of the combat rules and that of the simulation');
    const old = [keyOf(text), keyOf({ ...text, rules: 'test' }), keyOf({ ...text, rulesVersion: '2026-01-01' })], now = ['live', 'test'].map((r) => K.runKey(hash, setups, [], K.keyOptionsOf(o, 'rel/f.json', r, 'abc')));
    check(now.every((k) => !old.includes(k)), 'run key: no run from before the patch (a key with no rules version, live or test, or an older version) is ever reused');
}

// ---- (3) A whole run of places through the runner, synthetic ----
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-places-test-'));
try {
    const R = await mod('tools/whatif/runner/server.mjs');
    const sc = JSON.parse(readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8'));
    const live = P.placeList(gameMapFor('actionDetailMap', 'live'));
    const [pA, pB, pC, pD] = [live[0], live[6], live[12], live[18]].map((p) => ({ zone: p.zone, tier: 0 }));
    const k = P.placeKey;
    // B is the best place (home); A is close behind (searched); C is far below (cut); D is good but the party dies there (3 deaths per hour, 3 players).
    sc.model.msPerRun = 0;
    sc.request = { ...sc.request, levers: ['equip'], 'max-steps': 1 }; // short searches: one step of equipment each
    // A is 70k behind B: the noise is drawn from the run key, which holds the temporary folder's random name, so 20k (under 2 errors of a 4-seed look) picked A as home now and then.
    sc.places = { [k(pA)]: { lootPerDay: 3430000 }, [k(pB)]: { lootPerDay: 3500000 }, [k(pC)]: { lootPerDay: 500000 }, [k(pD)]: { lootPerDay: 3200000, deathsPerHour: 3 } };
    const scFile = path.join(tmp, 'scenario.json');
    writeFileSync(scFile, JSON.stringify(sc));
    const runner = R.createRunner({ resultsDir: path.join(tmp, 'results'), synthetic: scFile, lowPriority: false });
    const url = await runner.listen(0);
    const api = async (p, body) => { const r = await fetch(url + p.slice(1), body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
    // The first run counts Cowbells (the page's setting on), the later ones do not.
    const SEALS = { [sc.players[0].name]: 'seal_of_damage' };
    const body = { request: { goal: 'profit', options: { zone: pA.zone, tier: 0, comdrop: 0, moopass: true, seals: SEALS, cowbells: true } }, places: [pA, pB, pC, pD], survivalLevers: ['order'], deathsLimit: 0.5 };
    const bad = await api('/api/places', { ...body, deathsLimit: -1 });
    check(bad.status === 400 && /deaths limit/i.test(bad.body.error), 'places: a deaths limit that is not a positive number is refused', JSON.stringify(bad));
    const t0 = Date.now();
    const st = await api('/api/places', body);
    check(st.status === 200 && /^[0-9a-f]{12}$/.test(st.body.id), 'places: started', JSON.stringify(st.body));
    const id = st.body.id;
    const blocked = await api('/api/search', { setups: sc.players, options: { zone: pA.zone, tier: 0 }, goal: 'profit' });
    check(blocked.status === 409 && blocked.body.places === id, 'places: a window search waits while a run of places runs (409, names it)');
    let s;
    for (let i = 0; i < 1800; i++) { s = (await api('/api/places/' + id)).body; if (s.state !== 'running') break; await sleep(200); }
    console.log(`     (run of places: ${((Date.now() - t0) / 1000).toFixed(1)} s, state ${s.state}${s.error ? ': ' + s.error : ''})`);
    check(s.state === 'done', 'places: the run finished by itself', s.error ?? s.state);
    check(JSON.stringify(s.setups?.map((x) => x.name)) === JSON.stringify(sc.players.map((x) => x.name)), 'places: the status carries the setups the run started from (Apply writes the result measured on them)', JSON.stringify(s.setups)?.slice(0, 200));
    check(s.home === k(pB) && s.rows[k(pB)].status === 'searched' && s.rows[k(pB)].home, 'places: the home place is the best first look (B), searched');
    check(s.rows[k(pA)].status === 'searched' && s.rows[k(pA)].total && s.rows[k(pA)].search?.id, 'places: A, close behind, can still win: searched, with its total');
    check(s.rows[k(pC)].status === 'dropped' && s.rows[k(pC)].reason?.bestLo != null, 'places: C, far below, dropped by the cut', JSON.stringify(s.rows[k(pC)].reason));
    check(s.rows[k(pD)].status === 'dies' && s.rows[k(pD)].survival?.id && near(s.rows[k(pD)].survival.close.deathsPerPlayerHour, 1, 1e-9), 'places: D, where the party dies (1 death per player-hour, at or over the limit 0.5 set), got a survival search and still dies', JSON.stringify(s.rows[k(pD)].status));
    check(s.order.join() === [k(pA), k(pD), k(pC)].join(), 'places: the second look orders the other places best first', s.order.join());
    const home = s.rows[k(pB)];
    check(home.search.ops.length > 0 && home.total.runsReused === 16 && home.total.runsMade === 0, 'closing look: the confirmation\'s 16 runs of the result are reused, none run again', JSON.stringify({ reused: home.total.runsReused, made: home.total.runsMade }));
    {   // The Cowbell setting on: the record, each search and each look carry it, and the closing look above found the search's runs under the same key.
        const { renderPlacesRun } = await mod('src/whatif/placesPanel.mjs');
        const saved = (...f) => JSON.parse(readFileSync(path.join(tmp, 'results', ...f), 'utf8'));
        check(JSON.stringify(saved('places', id, 'look-first', 'spec.json').seals) === JSON.stringify(SEALS) && JSON.stringify(saved(home.search.id, 'result.json').options.seals) === JSON.stringify(SEALS), 'a seal of the page: the first look and the home search both run with it');
        check(s.cowbells === true && saved(home.search.id, 'result.json').options.cowbells === true && saved('places', id, 'look-first', 'spec.json').cowbells === true, 'Cowbells on: the record, the home search and the first look all count them');
        check(renderPlacesRun(s, (key) => key, (z) => z).includes('data-cowbells') && !renderPlacesRun({ ...s, cowbells: undefined }, (key) => key, (z) => z).includes('data-cowbells'), 'Cowbells on: the run of places says so, and not without it');
    }
    check(s.looks.first.runsMade === 16 && s.looks.second.runsMade === 12, 'looks: 4 seeds per place, 4 places then the 3 others', JSON.stringify(s.looks));
    check(JSON.stringify(s.rows[k(pA)].ops.slice(0, home.ops.length)) === JSON.stringify(home.ops), 'places: a place\'s changes start with the home result');
    const again = await api('/api/places', body);
    check(again.status === 200 && again.body.id === id && !again.body.resumed, 'places: the same request again returns the finished run');
    const list = (await api('/api/places')).body;
    check(list.length === 1 && list[0].id === id && list[0].state === 'done', 'places: listed');
    const anyway = await api(`/api/places/${id}/anyway`, { place: k(pC) });
    check(anyway.status === 200 && anyway.body.resumed, 'Search anyway on a finished run: it goes on for that place');
    for (let i = 0; i < 900; i++) { s = (await api('/api/places/' + id)).body; if (s.state !== 'running') break; await sleep(200); }
    check(s.state === 'done' && s.rows[k(pC)].status === 'searched' && s.rows[k(pC)].forced, 'Search anyway: C searched', s.error ?? s.rows[k(pC)].status);
    // Stop and resume: a new run (other survival levers, no deaths limit: another id), stopped in its first steps, then resumed from its record.
    const { deathsLimit: _limit, ...body2 } = { ...body, request: { goal: 'profit', options: { zone: pA.zone, tier: 0 } }, survivalLevers: ['order', 'equip'] };
    const id2 = (await api('/api/places', body2)).body.id;
    for (let i = 0; i < 300; i++) { s = (await api('/api/places/' + id2)).body; if (s.step?.kind === 'search') break; await sleep(50); }
    const stp = await api(`/api/places/${id2}/stop`, {});
    for (let i = 0; i < 1800; i++) { s = (await api('/api/places/' + id2)).body; if (s.state !== 'running') break; await sleep(200); } // the step running now ends first
    check(stp.body.stopping && s.state === 'stopped', 'stop: the run stops with the step running now', s.state);
    const res = await api(`/api/places/${id2}/stop`, {});
    check(res.body.resumed, 'stop on a stopped run: resumes it');
    for (let i = 0; i < 1800; i++) { s = (await api('/api/places/' + id2)).body; if (s.state !== 'running') break; await sleep(200); }
    check(s.state === 'done' && s.home === k(pB), 'resume: the run goes on from its record and finishes', s.error ?? s.state);
    check(!('cowbells' in s), 'Cowbells off: the record has no word of them');
    check(s.deathsLimit === null && s.rows[k(pD)].survival?.id && s.rows[k(pD)].status !== 'dies', 'no deaths limit (the default): D got its survival search and is not dropped for its deaths', JSON.stringify({ limit: s.deathsLimit, status: s.rows[k(pD)].status }));
    // An old record (written before the deaths rule: version 1, threshold 0.5, thresholdPlaceholder, looks without a deaths range), stopped mid-run,
    // resumes by its own rule: D still dies after its survival search, and the record keeps its rule.
    const body3 = { ...body2, survivalLevers: ['equip'] }; // another id (the synthetic scenario has no trigger lever)
    const id3 = (await api('/api/places', body3)).body.id;
    for (let i = 0; i < 300; i++) { s = (await api('/api/places/' + id3)).body; if (s.step?.kind === 'search') break; await sleep(50); }
    await api(`/api/places/${id3}/stop`, {});
    for (let i = 0; i < 1800; i++) { s = (await api('/api/places/' + id3)).body; if (s.state !== 'running') break; await sleep(200); }
    const recFile3 = path.join(tmp, 'results', 'places', id3, 'places.json');
    const old = JSON.parse(readFileSync(recFile3, 'utf8'));
    delete old.deathsLimit; Object.assign(old, { version: 1, threshold: 0.5, ['threshold' + 'Placeholder']: true });
    for (const row of Object.values(old.rows)) if (row.first) { delete row.first.deathsLo; delete row.first.deathsHi; }
    writeFileSync(recFile3, JSON.stringify(old));
    const res3 = await api(`/api/places/${id3}/stop`, {});
    for (let i = 0; i < 1800; i++) { s = (await api('/api/places/' + id3)).body; if (s.state !== 'running') break; await sleep(200); }
    check(res3.body.resumed && s.state === 'done' && s.rows[k(pD)].status === 'dies' && s.version === 1 && s.threshold === 0.5 && !('deathsLimit' in s), 'old record: resumes and finishes by its own rule (D dies at its 0.5), not rewritten', s.error ?? JSON.stringify({ state: s.state, d: s.rows?.[k(pD)]?.status, v: s.version }));
    await runner.close();
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
process.exit(fails ? 1 : 0);
