// Test: the talisman planner's prices (tools/talisman/rollplan/prices.mjs) and the lookup command's --market: the lowest ask or the crafting cost,
// each core counted once, never a vendor sell price; the step Coin on hand is counted in. Synthetic market and values only.
// Usage: node tools/test/talisman-prices.mjs        Exit code 0 on pass, 1 on fail.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRules, readData } from '../talisman/rollplan/game-data.mjs';
import { marketPrices, planItems, coinStep, toSteps } from '../talisman/rollplan/prices.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const it = (x) => '/items/' + x, snap = (asks) => ({ timestamp: 1798322760, marketData: Object.fromEntries(Object.entries(asks).map(([k, a]) => [it(k), { 0: { a, b: 1 } }])) });
const rules = loadRules(), items = planItems(rules), actions = readData('actionDetailMap.json');
check(`the plan's items: ${items.length} (3 cores, 7 orbs)`, items.length === 10);

{
    // made-up recipes: b is made from 2 a, c uses up a b, d needs itself, e has no ask and no recipe
    const act = { b: { outputItems: [{ itemHrid: it('b'), count: 1 }], inputItems: [{ itemHrid: it('a'), count: 2 }] },
        c: { outputItems: [{ itemHrid: it('c'), count: 1 }], inputItems: [{ itemHrid: it('a'), count: 1 }], upgradeItemHrid: it('b') },
        two: { outputItems: [{ itemHrid: it('two'), count: 2 }], inputItems: [{ itemHrid: it('a'), count: 3 }] },
        d: { outputItems: [{ itemHrid: it('d'), count: 1 }], inputItems: [{ itemHrid: it('d'), count: 1 }] } };
    const p = (asks, ...want) => { const r = marketPrices(snap(asks), want.map(it), act); return want.map((w) => r[it(w)]).join(); };
    check('the ask when it is lower than crafting', p({ a: 10, b: 15 }, 'b') === '15');
    check('crafting when it is lower than the ask, and when none is on sale (ask -1)', p({ a: 10, b: 25 }, 'b') === '20' && p({ a: 10, b: -1 }, 'b') === '20');
    check('an ingredient is itself crafted when that is cheaper, and counted once', p({ a: 10, b: 25, c: 100 }, 'c') === '30');
    check('a recipe that makes two halves the cost', p({ a: 10 }, 'two') === '15');
    let threw = '';
    try { p({ a: 10 }, 'b', 'e', 'd'); } catch (e) { threw = e.message; }
    check('an item with no ask and no usable recipe is refused by name, the others not', threw.includes(it('e')) && threw.includes(it('d')) && !threw.includes(it('b')), threw);
    threw = false; try { marketPrices({}, [it('a')], act); } catch { threw = true; }
    check('a file that is no market snapshot is refused', threw);
}
{
    // the game's own recipes: an Expert core takes an Advanced one, which takes a Basic one
    const rec = (x) => Object.values(actions).find((a) => a.outputItems?.[0]?.itemHrid === it(x)), inputs = new Set();
    for (const x of ['basic_talisman_core', 'advanced_talisman_core', 'expert_talisman_core']) rec(x).inputItems.forEach((i) => inputs.add(i.itemHrid));
    const m = { marketData: Object.fromEntries([...inputs].map((h) => [h, { 0: { a: 1000 } }])) }, own = (x) => rec(x).inputItems.reduce((s, i) => s + 1000 * i.count, 0);
    const r = marketPrices(m, ['basic', 'advanced', 'expert'].map((x) => it(x + '_talisman_core')));
    check('the game\'s cores: each recipe\'s own ingredients once, over the core below', r[it('basic_talisman_core')] === own('basic_talisman_core')
        && r[it('advanced_talisman_core')] === own('basic_talisman_core') + own('advanced_talisman_core')
        && r[it('expert_talisman_core')] === own('basic_talisman_core') + own('advanced_talisman_core') + own('expert_talisman_core'), JSON.stringify(r));
}
{
    check('the step of Coin: 10k up to 8M, then coarser, never more than 800 steps', coinStep(0) === 1e4 && coinStep(8e6) === 1e4 && [8.1e6, 5e8, 2e9, 1e11].every((c) => coinStep(c) > 1e4 && c / coinStep(c) <= 800 && c / coinStep(c) > 300));
    const s = toSteps({ x: 32.5e6, y: 1 }, 2.5e6);
    check('prices rounded to the nearest whole step, at least one', s.x === 32.5e6 && s.y === 2.5e6);
}
{
    const dir = mkdtempSync(join(tmpdir(), 'rollplan-prices-'));
    try {
        const mult = [1, 1.5, 2, 2.5, 3, 4].map((x) => x / 4), v = {};
        rules.mods.filter((m) => !m.unique).slice(0, 6).forEach((m, i) => { v[m.id] = mult.map((x) => x * (1.5e6 - i * 1e5)); });
        const asks = Object.fromEntries(items.map((h) => [h.split('/').pop(), 1e8])); asks.reshaping_orb = 32.5e6; asks.basic_talisman_core = 44e6;
        writeFileSync(join(dir, 'values.json'), JSON.stringify(v)); writeFileSync(join(dir, 'market.json'), JSON.stringify(snap(asks)));
        writeFileSync(join(dir, 'prices.json'), JSON.stringify(Object.fromEntries(Object.entries(asks).map(([k, c]) => [it(k), c]))));
        const run = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL('../talisman/rollplan/lookup.mjs', import.meta.url)), '--values', join(dir, 'values.json'), '--talisman', 'none', '--slots', '1', '--tiers', '1', ...a], { encoding: 'utf8' });
        const M = ['--market', join(dir, 'market.json')], ans = (...a) => { const r = run('--json', ...a); return r.status ? { action: 'exit ' + r.status + ' ' + r.stderr } : JSON.parse(r.stdout); };
        const none = run('--H', '100'), both = run('--H', '100', ...M, '--prices', join(dir, 'prices.json'));
        check('lookup command: no prices given is refused (no fallback to sell prices), and so are both', none.status === 2 && /--market/.test(none.stderr) && both.status === 2);
        const far = ans(...M, '--H', '2000'), same = ans('--prices', join(dir, 'prices.json'), '--H', '2000'), near = ans(...M, '--H', '20');
        check(`lookup command: the market's prices give the answer the same prices give in a file (${far.action}), and at 20 days nothing pays (${near.action})`, far.action === 'create' && far.action === same.action && far.value === same.value && near.action === 'leave empty', JSON.stringify({ far, same, near }));
        const rich = ans(...M, '--H', '2000', '--coin', '2000000000'), poor = ans(...M, '--H', '2000', '--coin', '40000000');
        check(`lookup command with 2000M Coin on hand at market prices: create (${rich.action}), worth at most the plan with unlimited Coin; 40M does not cover a core (${poor.action})`, rich.action === 'create' && rich.value > 0 && rich.value <= far.value * 1.05 && poor.action === 'leave empty', JSON.stringify({ rich, far, poor }));
        const text = run(...M, '--H', '2000');
        check('lookup command: says which market its prices are from', /Prices: the market of 2026-12-26 22:06 UTC/.test(text.stdout), text.stdout + text.stderr);
    } finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
