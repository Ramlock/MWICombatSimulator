// Test: the search in level 95 gear. (1) The gear rule (tools/whatif/topgear.mjs) on the real item map: every kind of weapon, the slots with no level 95
// piece, what stays as worn, the levels raised. (2) The repeat loop (tools/whatif/gearrun.mjs): again until a run changes nothing, at most 3 runs, a run whose
// confirmation measured no gain carries nothing on. (3) A whole run through the runner (tools/whatif/runner/gear-job.mjs) on the synthetic scenario: the real
// optimizer and the real look process, no engine run. Generic setups only, no private data; a temporary folder, removed.
// Usage: node tools/test/run-tests.mjs whatif-gear.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mod = (p) => import(pathToFileURL(path.join(root, p)).href);
const T = await mod('tools/whatif/topgear.mjs');
const G = await mod('tools/whatif/gearrun.mjs');
const { gameMapFor } = await mod('tools/whatif/gameData.mjs');
const { applyOps } = await mod('src/whatif/applyOps.mjs');
let fails = 0;
const check = (ok, what, extra = '') => { if (!ok) { fails++; console.log('FAIL', what, extra); } else console.log('ok  ', what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const items = gameMapFor('itemDetailMap', 'live');

// ---- (1) The gear rule ----
const player = (weapon, more = [], levels = {}) => ({
    name: 'Ayla',
    player: {
        attackLevel: 120, meleeLevel: 120, defenseLevel: 120, rangedLevel: 120, magicLevel: 120, staminaLevel: 100, intelligenceLevel: 100, ...levels,
        equipment: [...(weapon ? [{ itemLocationHrid: '/item_locations/' + items[weapon].equipmentDetail.type.split('/').pop(), itemHrid: weapon, enhancementLevel: 12 }] : []), ...more.map(([slot, item, enhancementLevel = 0]) => ({ itemLocationHrid: '/item_locations/' + slot, itemHrid: item, enhancementLevel }))],
    },
});
const wearsOf = (g) => Object.fromEntries(g.wears.map((w) => [w.slot, w.item.replace('/items/', '')]));
const MELEE = { head: 'corsair_helmet', feet: 'pathbreaker_boots', hands: 'dodocamel_gauntlets', back: 'sinister_cape' };
const DPS = { ...MELEE, body: 'maelstrom_plate_body', legs: 'maelstrom_plate_legs' };
const RANGED = { head: 'acrobatic_hood', body: 'kraken_tunic', legs: 'kraken_chaps', feet: 'pathfinder_boots', hands: 'marksman_bracers', back: 'chimerical_quiver' };
const mage = (el) => ({ head: 'magicians_hat', body: `royal_${el}_robe_top`, legs: `royal_${el}_robe_bottoms`, feet: 'pathseeker_boots', hands: 'gemini_gloves', back: 'enchanted_cloak', off_hand: 'bishops_codex' });
for (const [weapon, want] of [
    ['cheese_sword', { main_hand: 'regal_sword', off_hand: 'knights_aegis', ...DPS }],
    ['cheese_spear', { main_hand: 'furious_spear', off_hand: 'knights_aegis', ...DPS }],
    ['cheese_mace', { main_hand: 'chaotic_flail', off_hand: 'knights_aegis', ...DPS }],
    ['werewolf_slasher', { two_hand: 'taurus_slasher', ...DPS }],
    ['cheese_bulwark', { two_hand: 'griffin_bulwark', ...MELEE, body: 'anchorbound_plate_body', legs: 'anchorbound_plate_legs' }],
    ['wooden_bow', { two_hand: 'cursed_bow', ...RANGED }],
    ['wooden_crossbow', { main_hand: 'sundering_crossbow', off_hand: 'orions_shield', ...RANGED }],
    ['wooden_fire_staff', { main_hand: 'blazing_trident', ...mage('fire') }],
    ['wooden_water_staff', { main_hand: 'rippling_trident', ...mage('water') }],
    ['wooden_nature_staff', { main_hand: 'blooming_trident', ...mage('nature') }],
]) {
    const g = T.topGear(player('/items/' + weapon), items, 5), got = wearsOf(g);
    const all = { ...want, neck: 'philosophers_necklace', earrings: 'philosophers_earrings', ring: 'philosophers_ring' };
    check(JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(all).sort()), `gear: ${weapon}: its weapon type stays, every slot by its style`, JSON.stringify(got));
    check(g.wears.every((w) => w.plus === (['neck', 'earrings', 'ring'].includes(w.slot) ? 0 : 5)), `gear: ${weapon}: all +5, the jewellery +0`);
    check(g.wears.filter((w) => w.below).map((w) => w.slot + w.level).join() === 'back80', `gear: ${weapon}: only the back is below level 95`, JSON.stringify(g.wears.filter((w) => w.below)));
}
{
    const refined = T.topGear(player('/items/regal_sword_refined', [['body', '/items/anchorbound_plate_body_refined', 14]]), items, 8);
    check(wearsOf(refined).main_hand === 'regal_sword' && refined.wears.every((w) => !/_refined$/.test(w.item)) && refined.wears.find((w) => w.slot === 'body').plus === 8, 'gear: a player in ★ gear goes down to the plain level 95 pieces at +8');
    const two = player('/items/cheese_sword', [['pouch', '/items/giant_pouch', 3], ['belt', '/items/talisman_belt', 2], ['charm', '/items/advanced_melee_charm', 1]], { defenseLevel: 88, meleeLevel: 60 });
    const g = T.topGear(two, items, 5), kept = g.wears.filter((w) => w.worn);
    check(kept.map((w) => `${w.slot}+${w.plus}`).sort().join() === 'belt+2,charm+1,pouch+3', 'gear: pouch, belt and charm stay as worn', JSON.stringify(kept));
    check(!T.topGear(player('/items/cheese_sword'), items, 5).wears.some((w) => ['belt', 'charm', 'pouch', 'trinket'].includes(w.slot)), 'gear: a player with no belt, charm or pouch gets none');
    check(JSON.stringify(g.raised.sort((a, b) => (a.skill < b.skill ? -1 : 1))) === JSON.stringify([{ skill: 'defense', from: 88, to: 95 }, { skill: 'melee', from: 60, to: 95 }]), 'gear: only the levels the new gear asks for are raised, to 95', JSON.stringify(g.raised));
    const [after] = applyOps([two], g.ops);
    check(after.player.defenseLevel === 95 && after.player.meleeLevel === 95 && after.player.attackLevel === 120, 'gear: the changes put the raised levels in the setup, a higher level stays');
    check(g.wears.every((w) => after.player.equipment.some((e) => e.itemLocationHrid === '/item_locations/' + w.slot && e.itemHrid === w.item && Number(e.enhancementLevel) === w.plus)) && after.player.equipment.length === g.wears.length, 'gear: the changed setup wears exactly what the list says');
    check(after.player.equipment.every((e) => (items[e.itemHrid].equipmentDetail.levelRequirements ?? []).every((r) => /total_level|charm/.test(r.skillHrid + e.itemHrid) || after.player[r.skillHrid.split('/').pop() + 'Level'] >= r.level)), 'gear: the player can wear all of it');
    check(T.topGear(player(null), items, 5).error === 'noWeapon', 'gear: no weapon, no style: said, not guessed');
}

// ---- (2) The repeat loop ----
{
    const setups = [player('/items/cheese_sword'), { ...player('/items/wooden_bow'), name: 'Bram' }];
    const rec0 = () => G.newGearRecord({ id: 'x', goal: 'profit', setups, searched: ['Ayla'], items, zone: '/actions/combat/fly', tier: 1 });
    const op = (n) => ({ op: 'food', player: 'Ayla', index: 0, item: '/items/f' + n });
    // Drives one record with a list of what each search finds; returns the steps taken.
    const drive = (outs) => {
        let r = rec0(); const steps = [];
        for (let i = 0, n = 0; i < 40; i++) { const s = G.nextGearStep(r); steps.push(s); if (s.kind === 'done') return { r, steps }; r = G.foldGearStep(r, s, s.kind === 'search' ? { id: 's' + n, ...(outs[n++] ?? { ops: [], gain: 0 }) } : { value: 1 }); }
        throw new Error('the loop never ends');
    };
    const r = rec0();
    check(r.order.join() === '+5,+8' && r.levers.join() === 'foods,drinks,abilities,order,triggers' && r.maxRuns === 3, 'loop: two setups, +5 and +8; only what buys nothing; at most 3 runs');
    check(r.rows['+5'].gearOps.every((o) => o.player === 'Ayla') && Object.keys(r.rows['+5'].players).join() === 'Ayla' && r.players === 2, 'loop: a player who is not searched keeps his own gear');
    const a = drive([{ ops: [op(1)], gain: 10 }, { ops: [], gain: 0 }]);
    const run = a.steps.filter((s) => s.kind === 'search' && s.place === '+5');
    check(run.length === 2 && run[1].ops.length === run[0].ops.length + 1, 'loop: run 2 starts from run 1\'s changes; it changes nothing, so it is the last', JSON.stringify(run.map((s) => s.ops.length)));
    const close = a.steps.find((s) => s.kind === 'close' && s.place === '+5');
    check(close.searchId === 's0' && close.ops.length === 1 && a.r.rows['+5'].ops.length === run[1].ops.length && a.r.rows['+5'].changed === false, 'loop: the total is measured on the last run that changed something', JSON.stringify(close));
    const b = drive([1, 2, 3, 4].map((n) => ({ ops: [op(n)], gain: 10 })));
    check(b.steps.filter((s) => s.kind === 'search' && s.place === '+5').length === 3 && b.r.rows['+5'].changed === true, 'loop: at most 3 runs, and the row says the last one still changed something');
    const c = drive([{ ops: [op(1)], gain: -5 }]), cc = c.steps.find((s) => s.kind === 'close' && s.place === '+5');
    check(c.steps.filter((s) => s.kind === 'search' && s.place === '+5').length === 1 && cc.ops.length === 0 && c.r.rows['+5'].ops.length === c.r.rows['+5'].gearOps.length, 'loop: changes whose confirmation measured no gain are not carried on, and the run ends', JSON.stringify(cc));
    check(a.steps.findIndex((s) => s.place === '+8') > a.steps.findIndex((s) => s === close), 'loop: +8 starts once +5 has its total');
    let e = null; try { G.newGearRecord({ id: 'x', goal: 'profit', setups: [player(null)], searched: ['Ayla'], items }); } catch (x) { e = x; }
    check(e?.status === 400 && e.noWeapon.join() === 'Ayla', 'loop: a searched player with no weapon is refused by name');
}

// ---- (3) A whole run through the runner, synthetic ----
const tmp = mkdtempSync(path.join(os.tmpdir(), 'whatif-gear-test-'));
try {
    const R = await mod('tools/whatif/runner/server.mjs');
    const sc = JSON.parse(readFileSync(path.join(root, 'tools/test/synthetic/scenario.json'), 'utf8'));
    sc.model.msPerRun = 0;
    sc.players = sc.players.slice(0, 1); // one player and drinks only: short searches
    sc.budgets = Object.fromEntries(sc.players.map((p) => [p.name, sc.budgets[p.name]])); // the optimizer refuses a budget of a player who is not there
    const scFile = path.join(tmp, 'scenario.json');
    writeFileSync(scFile, JSON.stringify(sc));
    const runner = R.createRunner({ resultsDir: path.join(tmp, 'results'), synthetic: scFile, lowPriority: false });
    const url = await runner.listen(0);
    const api = async (p, body) => { const r = await fetch(url + p.slice(1), body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
    const until = async (id, done) => { let s; for (let i = 0; i < 3000; i++) { s = (await api('/api/gear/' + id)).body; if (done(s)) break; await sleep(100); } return s; };
    const ended = (s) => s.state !== 'running';
    const body = { request: { goal: 'profit', options: { zone: '/actions/combat/fly', tier: 0 } }, levers: ['drinks', 'equip'] }; // the synthetic scenario has no trigger lever
    const t0 = Date.now(), st = await api('/api/gear', body), id = st.body.id;
    check(st.status === 200 && /^[0-9a-f]{12}$/.test(id), 'run: started', JSON.stringify(st.body));
    const search = await api('/api/search', { setups: sc.players, options: { zone: '/actions/combat/fly', tier: 0 }, goal: 'profit' }), places = await api('/api/places', { request: body.request });
    // While one of its searches runs, a window search is told of that search, as during a run of places.
    check(search.status === 409 && (search.body.gear === id || search.body.running) && places.status === 409 && places.body.gear === id, 'run: a window search and a run of places wait for it (409)', JSON.stringify([search, places]));
    await until(id, (s) => s.live?.searchId);
    const stp = await api(`/api/gear/${id}/stop`, {});
    let s = await until(id, ended);
    check(stp.body.stopping && s.state === 'stopped', 'run: Stop stops it', s.error ?? s.state);
    check((await api(`/api/gear/${id}/stop`, {})).body.resumed, 'run: Stop on a stopped run resumes it');
    s = await until(id, ended);
    console.log(`     (run in level 95 gear: ${((Date.now() - t0) / 1000).toFixed(1)} s, state ${s.state}${s.error ? ': ' + s.error : ''}; runs ${s.order?.map((k) => k + ': ' + s.rows[k].runs.length).join(', ')})`);
    check(s.state === 'done' && s.order.every((k) => s.rows[k].status === 'done' && Number.isFinite(s.rows[k].total?.value)), 'run: both setups end with a total', s.error ?? s.state);
    check(s.levers.join() === 'drinks', 'run: a kind of change that buys something is never taken');
    const dir = (x) => path.join(tmp, 'results', x), reqOf = (x) => JSON.parse(readFileSync(path.join(dir(x), 'request.json'), 'utf8'));
    for (const k of s.order) {
        const row = s.rows[k], first = reqOf(row.runs[0].id).setups, want = applyOps(sc.players, row.gearOps);
        check(row.runs.length >= 1 && row.runs.length <= 3 && (row.runs.length === 3 || !(row.runs.at(-1).gain > 0 && row.runs.at(-1).ops.length)), `run ${k}: ends when a run changes nothing, or at 3`, JSON.stringify(row.runs.map((r) => [r.ops.length, r.gain])));
        check(JSON.stringify(first.map((p) => p.player)) === JSON.stringify(want.map((p) => p.player)), `run ${k}: the first search runs on the invented gear`);
        check(row.runs.every((r) => reqOf(r.id).levers.join() === 'drinks'), `run ${k}: every search buys nothing`);
        const kept = row.runs.filter((r) => r.gain > 0 && r.ops.length);
        check(!kept.length || (row.total.runsReused === 16 && row.total.runsMade === 0), `run ${k}: the total reuses the confirmation's 16 runs`, JSON.stringify(row.total));
        if (row.runs.length > 1) check(JSON.stringify(reqOf(row.runs[1].id).setups) === JSON.stringify(applyOps(sc.players, [...row.gearOps, ...row.runs[0].ops])), `run ${k}: run 2 searches from run 1's result`);
    }
    check(s.rows['+5'].runs.length > 1 || s.rows['+8'].runs.length > 1, 'run: the scenario makes at least one setup run again');
    const again = await api('/api/gear', body), list = (await api('/api/gear')).body;
    check(again.body.id === id && !again.body.resumed && list.length === 1 && list[0].id === id && list[0].state === 'done' && list[0].zone === '/actions/combat/fly', 'run: the same request again returns the finished run; it is listed', JSON.stringify(list));
    check(existsSync(path.join(tmp, 'results', 'gear', id, 'gear.json')) && (await api('/api/places')).body.length === 0, 'run: its record is its own, not in the list of runs of places');
    await runner.close();
    // A runner with no scenario: a searched player with no weapon is refused before anything is written.
    const plain = R.createRunner({ resultsDir: path.join(tmp, 'plain'), lowPriority: false }), at = await plain.listen(0);
    const bare = await fetch(at + 'api/gear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request: { setups: [player(null)], goal: 'profit', options: {} } }) });
    const said = await bare.json();
    check(bare.status === 400 && said.noWeapon?.join() === 'Ayla' && !(await (await fetch(at + 'api/gear')).json()).length, 'run: a player with no weapon: 400 naming him, nothing kept', JSON.stringify(said));
    await plain.close();
    // The command line of its first search, with no scenario to fill the request in: the search refuses one without a budget for every searched player.
    let args = null;
    const seen = R.createRunner({ resultsDir: path.join(tmp, 'seen'), lowPriority: false, launch: (a) => { args = a; const h = { stop() {}, done() {} }; setTimeout(() => h.onExit?.(1, 'not in this test'), 50); return h; } }), to = await seen.listen(0);
    const both = [player('/items/cheese_sword'), { ...player('/items/wooden_bow'), name: 'Bram' }, { ...player('/items/wooden_bow'), name: 'Cora' }];
    await fetch(to + 'api/gear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request: { setups: both, players: ['Ayla', 'Bram'], goal: 'profit', options: { zone: '/actions/combat/fly', tier: 0 } } }) });
    for (let i = 0; i < 100 && !args; i++) await sleep(50);
    check(args?.[args.indexOf('--budgets') + 1] === 'Ayla=0,Bram=0' && args.includes('--budgets'), 'run: its searches carry "no limit" as the budget of every searched player', JSON.stringify(args));
    await sleep(200);
    await seen.close();
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
process.exit(fails ? 1 : 0);
