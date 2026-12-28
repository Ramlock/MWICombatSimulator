// Test: what a Cowbell counts, on its own and in a treasure chest, with the player's setting off (the default) and on. Off: 0, even when the Bag of 10
// Cowbells has a price, because a loose Cowbell can be neither sold nor bagged, so a chest is worth its other contents. On: a tenth of the bag after
// the bag's own market tax (18 %), each side from the same side of the bag. For the page, the what-if engine and the profit measure
// (src/unitPrice.mjs addDerivedPrices; tools/whatif/engine.mjs loadPrices and dropValue), and the setting's way through a what-if search: the request,
// the search's id, the search's arguments, the run key and the run itself. Made-up prices, hand-worked figures; the chests' contents are the game data's.
// Usage: node tools/test/cowbell-price.mjs        Exit code 0 on pass, 1 on fail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (p) => import(pathToFileURL(path.join(root, p)).href);
const loot = JSON.parse(fs.readFileSync(path.join(root, 'src/combatsimulator/data/openableLootDropMap.json'), 'utf8'));
const SMALL = '/items/small_treasure_chest', MEDIUM = '/items/medium_treasure_chest', LARGE = '/items/large_treasure_chest', BAG = '/items/bag_of_10_cowbells', COWBELL = '/items/cowbell';
const CHESTS = [SMALL, MEDIUM, LARGE];

let failed = 0;
const check = (name, ok, info = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + JSON.stringify(info))); if (!ok) failed++; };
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
const equal = (name, got, want) => check(name, near(got, want), { got, want });

// Expected Cowbells per chest, by hand from the game data: 0.1 x 1.5 + 0.01 x 11.5; 0.1 x 4 + 0.01 x 30; 0.1 x 7.5 + 0.01 x 60.
const COWBELLS = { [SMALL]: 0.265, [MEDIUM]: 0.7, [LARGE]: 1.35 };
const without = (chest, price) => loot[chest].reduce((s, d) => s + (d.itemHrid === COWBELL ? 0 : (d.minCount + d.maxCount) / 2 * d.dropRate * price(d.itemHrid)), 0);
const withRows = (rows) => { const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mwi-cowbell-')), 'marketplace.json'); fs.writeFileSync(file, JSON.stringify({ timestamp: 1, marketData: rows })); return file; };

// The tools: every tradable content at ask 100 and bid 90, the bag at ask 2000 and bid 1000 (a Cowbell is then 164 at the ask, 82 at the bid) or absent.
const E = await imp('tools/whatif/engine.mjs');
const rows = Object.fromEntries(CHESTS.flatMap((c) => loot[c]).map((d) => d.itemHrid).filter((h) => h !== COWBELL && h !== '/items/coin').map((h) => [h, { 0: { a: 100, b: 90 } }]));
const files = [withRows({ ...rows, [BAG]: { 0: { a: 2000, b: 1000 } } }), withRows(rows)];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mwi-cowbell-run-'));
try {
    const taxed = (chest) => without(chest, (h) => (h === '/items/coin' ? 1 : 96));
    for (const [label, file] of [['bag priced', files[0]], ['no bag in the list', files[1]]]) {
        const P = E.loadPrices(file), cowbell = E.dropValue(P, COWBELL);
        check(`tools, off, ${label}: a Cowbell is worth 0`, cowbell.pre === 0 && cowbell.post === 0, cowbell);
        for (const chest of CHESTS) {
            const v = E.dropValue(P, chest);
            check(`tools: ${chest} does hold Cowbells`, loot[chest].some((d) => d.itemHrid === COWBELL && d.dropRate > 0 && d.maxCount > 0));
            equal(`tools, off, ${label}: ${chest} is worth its other contents`, v.post, taxed(chest));
            equal(`tools, off, ${label}: ${chest}, the same before the market tax`, v.pre, taxed(chest));
        }
    }
    const P = E.loadPrices(files[0]), On = E.loadPrices(files[0], { cowbells: true });
    const other = Object.keys(rows)[0];
    for (const [label, list] of [['off', P], ['on', On]]) {
        const o = E.dropValue(list, other);
        check(`tools, ${label}: another item keeps its price and the 4 % tax`, near(o.pre, 100) && near(o.post, 96), o);
        check(`tools, ${label}: Coin is 1, not taxed`, E.dropValue(list, '/items/coin').pre === 1 && E.dropValue(list, '/items/coin').post === 1);
    }
    // The setting on.
    const c = E.dropValue(On, COWBELL);
    check('tools, on: a Cowbell is a tenth of the bag\'s ask less 18 %, with no other tax', near(c.pre, 164) && near(c.post, 164), c);
    for (const chest of CHESTS) {
        const v = E.dropValue(On, chest);
        equal(`tools, on: ${chest} holds ${COWBELLS[chest]} Cowbells at 164`, v.post, taxed(chest) + COWBELLS[chest] * 164);
        equal(`tools, on: ${chest}, the same before the market tax`, v.pre, v.post);
        equal(`tools, on, no bag in the list: ${chest} is worth its other contents`, E.dropValue(E.loadPrices(files[1], { cowbells: true }), chest).post, taxed(chest));
    }
    check('tools: the two settings of one price file never share a list', E.loadPrices(files[0]) === P && E.loadPrices(files[0], { cowbells: true }) === On && P !== On && E.dropValue(P, COWBELL).post === 0);

    // The page's list: a price before tax, by the side chosen; a side with no order takes the other one, as every price does.
    const U = await imp('src/unitPrice.mjs');
    const list = (bag, opts) => { const p = Object.fromEntries(Object.keys(rows).map((h) => [h, { ask: 100, bid: 90, vendor: 1 }])); if (bag) p[BAG] = { ...bag, vendor: 0 }; return U.addDerivedPrices(p, loot, opts); };
    const plain = (chest, side) => without(chest, (h) => (h === '/items/coin' ? 1 : side === 'ask' ? 100 : 90));
    const bags = [['bag priced', { ask: 2000, bid: 1000 }, { ask: 164, bid: 82 }], ['bag with no seller', { ask: -1, bid: 1000 }, { ask: 82, bid: 82 }], ['bag with no order', { ask: -1, bid: -1 }, { ask: 0, bid: 0 }], ['no bag in the list', null, { ask: 0, bid: 0 }]];
    for (const [label, bag, on] of bags) for (const side of ['ask', 'bid']) for (const [setting, opts, cowbell] of [['the default', undefined, 0], ['off', { cowbells: false }, 0], ['on', { cowbells: true }, on[side]]]) {
        const page = list(bag, opts);
        equal(`page, ${setting}, ${label}: a Cowbell at the ${side} is ${cowbell}`, U.unitPrice(page, COWBELL, side), cowbell);
        for (const chest of CHESTS) equal(`page, ${setting}, ${label}: ${chest} at the ${side}`, U.unitPrice(page, chest, side), plain(chest, side) + COWBELLS[chest] * cowbell);
    }
    {   // The switch pressed on a list already on the page: the same prices as a list made with the setting, both ways.
        const page = list({ ask: 2000, bid: 1000 }), off = JSON.stringify(page), on = JSON.stringify(list({ ask: 2000, bid: 1000 }, { cowbells: true }));
        U.addDerivedPrices(page, loot, { cowbells: true });
        check('page: switched on, the list is the one made with the setting on', JSON.stringify(page) === on && on !== off);
        U.addDerivedPrices(page, loot, { cowbells: false });
        check('page: switched off again, the list is the one it was', JSON.stringify(page) === off);
    }
    const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
    check('page: its price list goes through the shared function, with the switch', (main.match(/addDerivedPrices\(window\.prices, openableLootDropMap, \{ cowbells: countCowbells\(\) \}\)/g) || []).length === 2 && !/addDerivedPrices\([^)]*openableLootDropMap\)/.test(main) && !/prices\[chest\]\s*=/.test(main));
    check('page: a what-if start sends the switch', /rules: currentRules\(\)[^}]*cowbells: countCowbells\(\)/.test(main));
    for (const f of ['tools/calibration/run.mjs', 'tools/calibration/profit.mjs']) check(`${f}: never asks for Cowbells`, !/cowbells\s*:/.test(fs.readFileSync(path.join(root, f), 'utf8')));

    // ---- The setting's way through a what-if search ----
    const panel = await imp('src/whatif/panel.mjs'), R = await imp('tools/whatif/runner/server.mjs'), K = await imp('tools/whatif/runkey.mjs');
    const { RULES_VERSION } = await imp('src/combatsimulator/rulesSetting.mjs');
    const ask = (over) => panel.searchBody({ slots: [{ id: '1', name: 'Alpha', json: '{"player":{}}' }], goal: 'profit', budgets: { Alpha: 5 }, levers: ['equip'], zone: '/actions/combat/x', tier: '4', ...over });
    const before = ask({}), off = ask({ cowbells: false }), on = ask({ cowbells: true });
    check('request, off: no word of the setting, the request from before it', JSON.stringify(off) === JSON.stringify(before) && !JSON.stringify(off).includes('owbell'));
    check('request, on: options.cowbells, and nothing else changed', on.options.cowbells === true && JSON.stringify({ ...on, options: { ...on.options, cowbells: undefined } }) === JSON.stringify(before));
    check('search id: off keeps the id from before the setting, on is another search', R.searchId(off) === R.searchId(before) && R.searchId(on) !== R.searchId(off));
    check('Resume: a stopped search is not resumed with the setting changed', panel.settingsKey({ slots: [], goal: 'profit', levers: [], cowbells: true }) !== panel.settingsKey({ slots: [], goal: 'profit', levers: [], cowbells: false }));
    const argsOf = (body) => R.buildArgs(body, tmp);
    check('runner: on reaches the search as --cowbells, off passes nothing', argsOf(on).includes('--cowbells') && !argsOf(off).some((a) => /^--.*cowbell/.test(a)), argsOf(on));

    // The run key with the setting off, against a key built here by hand from its documented text (whatif-runner.md): what a stored run was saved under (its simulation version left out, null).
    const sha1 = (t) => createHash('sha1').update(t).digest('hex'), setups = [{ name: 'Alpha', player: { equipment: [] } }];
    const keyOf = (o) => K.runKey(sha1, setups, [], K.keyOptionsOf(K.runOptions(o, 'abs/f.json'), 'live', null));
    const at = { comdrop: 20, comexp: 20, tier: 4, zone: 'z' };
    const stored = sha1(JSON.stringify({ s: setups, o: { comdrop: 20, comexp: 20, tier: 4, zone: 'z', rulesVersion: RULES_VERSION } })).slice(0, 16);
    for (const [label, o] of [['not given', at], ['false', { ...at, cowbells: false }], ['undefined', { ...at, cowbells: undefined }]]) check(`run key, off (${label}): the key a stored run has`, keyOf(o) === stored, keyOf(o));
    check('run key, on: the same key, since the fights are the same and every reader prices the run itself (whatif-reprice.mjs)', keyOf({ ...at, cowbells: true }) === stored);
    check('run options: the setting is in them only when on', !('cowbells' in K.runOptions({ ...at, cowbells: false }, 'f')) && K.runOptions({ ...at, cowbells: true }, 'f').cowbells === true);
    // A real run with a search's options, on a zone whose monster drops small treasure chests: the same fights, and the setting adds the chests' Cowbells
    // to the profit, untaxed (so before and after the market tax alike), and to nothing else.
    const party = JSON.parse(fs.readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8')).players;
    const runWith = async (cowbells) => (await E.runParty({ ...K.runOptions({ comdrop: 20, comexp: 20, tier: 0, zone: '/actions/combat/fly', cowbells }, files[0]), setups: party, seed: 1, checkpoints: [3] })).checkpoints[0].party;
    const runOff = await runWith(false), runOn = await runWith(true), gain = runOn.profitAfterTaxPerDay - runOff.profitAfterTaxPerDay;
    check('run: with the setting on the profit rises by the Cowbells in the chests', gain > 0 && near(runOn.incomePerDay - runOff.incomePerDay, gain) && near(runOn.rareAfterTaxPerDay - runOff.rareAfterTaxPerDay, gain), { gain, runOff, runOn });
    // Each chest is worth 0.265 x 164 more, so the gain over that is the chests a day, and the rare drops without it are those chests' other contents.
    equal('run: by 0.265 Cowbells at 164 for each small chest', gain / (0.265 * 164) * taxed(SMALL), runOff.rareAfterTaxPerDay);
    check('run: the fights are the same', runOn.expPerHour === runOff.expPerHour && runOn.consumablesPerDay === runOff.consumablesPerDay);

    // The result says so.
    const locales = Object.fromEntries(['en', 'pt', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, `locales/${l}/common.json`), 'utf8'))]));
    for (const l of ['en', 'pt', 'zh']) {
        const t = (key) => key.split('.').reduce((o, k) => o?.[k], locales[l].whatIf) ?? '#' + key;
        const html = (cowbells) => panel.renderResult({ goal: 'profit', options: { zone: '/actions/combat/x', ...(cowbells ? { cowbells: true } : {}) }, basePerUser: 1000, steps: [], singles: [], setups: [] }, t);
        const word = locales[l].whatIf.result.cowbells;
        check(`result, ${l}: marked when made with the setting on, not when off`, typeof word === 'string' && html(true).includes(word) && html(true).includes('data-cowbells') && !html(false).includes('data-cowbells'));
        check(`page, ${l}: the switch has its label and hint`, ['countCowbells', 'countCowbellsHint'].every((k) => (locales[l].priceSettings[k] || '').length > 10));
    }
    const link = await imp('src/whatif/runnerLink.mjs');
    check('an older runner (request format 1) is told to update', link.afterProbe({ permission: 'granted', answer: { runner: '0.1.0', engine: 'abcdef01', api: 1 } }) === 'old');
} finally {
    for (const f of files) fs.rmSync(path.dirname(f), { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
