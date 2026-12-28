// The stat model of the item lines (createStatModel in userscript/mwics-exporter.user.js) against the totals the game itself sent: for every recorded battle
// start whose worn gear is recorded beside it, the totals built from gear, talismans, levels and buffs must be the sent ones, every stat of them.
// Recorded before the Tracker followed the worn gear: the gear beside a start is that of the page's load. So where the totals differ:
//  - a belt was left out of the recorded gear before 0.16.3: the one with the talisman slots and power the game sent is put on;
//  - after a swap of one item, some item in that slot must give every sent stat ("after one swap"): this checks a real swap;
//  - with more than 12 stats different, another set of gear was worn, which nothing recorded names: counted apart, never as a pass.
// The recordings are private and kept outside the repository; they are only read. Without them this is skipped.
// Run: MWICS_FIGHT_STARTS=<file> node userscript/test/item-stats-recorded.test.mjs [--old-items <file> --before <ISO date>]...
//   the file: a JSON list of { server, startedAt, slot, stats: { combatDetails, buffs }, group: { export } } (the helper's window records, own player only)
//   --old-items: the item data of before a patch, for the starts before --before (--server test|live: only that server's)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), J = (p) => JSON.parse(fs.readFileSync(p, 'utf8')), data = (n) => J(path.join(root, 'src', 'combatsimulator', 'data', n + '.json'));
const file = process.env.MWICS_FIGHT_STARTS || '';
if (!file || !fs.existsSync(file)) { console.log('SKIPPED item-stats-recorded: no recorded fight starts here (set MWICS_FIGHT_STARTS)'); process.exit(0); }
const { createStatModel, wear } = createRequire(import.meta.url)('../mwics-exporter.user.js');
const now = { itemDetailMap: data('itemDetailMap'), enhancementLevelTotalBonusMultiplierTable: data('enhancementLevelTotalBonusMultiplierTable'), talismanModifierDetailMap: data('talismanModifierDetailMap') };
const sets = [];
for (let i = 2, cur = null; i < process.argv.length; i += 2) {
    const [k, v] = [process.argv[i], process.argv[i + 1]];
    if (k === '--old-items') sets.push(cur = { c: { ...now, itemDetailMap: J(v) }, before: Infinity });
    if (k === '--old-talismans') cur.c.talismanModifierDetailMap = J(v);
    if (k === '--before') cur.before = Date.parse(v);
    if (k === '--server') cur.server = v;
}
sets.push({ c: now, before: Infinity });
for (const s of sets) s.model = createStatModel(s.c);

const tally = {};
// Every item of a slot at every enhancement level.
const candidates = (set, slot) => (set[slot] ||= Object.keys(set.c.itemDetailMap).filter((h) => set.model.slotOf(h) === slot).flatMap((hrid) => set.c.enhancementLevelTotalBonusMultiplierTable.map((_, level) => ({ slot, hrid, level }))));
for (const w of J(file)) {
    const e = w.group && Object.values(w.group.export).map((x) => { try { return typeof x === 'string' ? JSON.parse(x) : x; } catch { return null; } }).filter((x) => x && x.player && x.player.equipment)
        .find((x) => (w.group.slots || []).some((s) => s.self && s.name === x.name)) || (w.group && (() => { const s = (w.group.slots || []).find((x) => x.self), x = s && w.group.export[String(s.slot)]; try { return typeof x === 'string' ? JSON.parse(x) : x; } catch { return null; } })());
    if (!e || !e.player || !e.player.equipment) continue;
    const at = sets.findIndex((s) => w.startedAt < s.before && (!s.server || s.server === w.server)), { model } = sets[at];
    const worn = { items: e.player.equipment.map((i) => ({ slot: i.itemLocationHrid.split('/').pop(), hrid: i.itemHrid, level: i.enhancementLevel || 0 })), talismans: e.talismans ? [{ slot: 1, lines: e.talismans.lines.map((l) => ({ hrid: '/talisman_modifiers/' + l.modifier, grade: l.grade })) }] : [] };
    const { talismanSlots, talismanPower } = w.stats.combatDetails.combatStats;
    if (talismanSlots && !worn.items.some((i) => i.slot === 'belt')) for (const b of candidates(sets[at], 'belt')) { const g = model.gear({ items: [b], talismans: [] }).sums; if (g.talismanSlots === talismanSlots && Math.abs(g.talismanPower - talismanPower) < 1e-9) { worn.items.push(b); break; } }
    const player = { combatDetails: w.stats.combatDetails, combatBuffMap: w.stats.buffs }, { levels, buffs } = model.read(player);
    const check = (x) => model.differs(player.combatDetails, model.totals(levels, buffs, model.gear(x)).combatDetails);
    const diff = check(worn);
    const t = tally[w.server + (at === sets.length - 1 ? ', now' : ', older data ' + (at + 1))] ||= { same: 0, swapped: 0, other: 0, wrong: 0, talismans: 0, list: new Map() };
    if (!diff.length) { t.same++; if (e.talismans) t.talismans++; continue; }
    // The levels are read from the sent totals, so they cannot tell: other gear shows in the weapon, the charm or many stats at once.
    if (diff.length > 12) { t.other++; if (process.argv.includes('--list')) console.log(new Date(w.startedAt).toISOString(), w.server, diff.length, diff.map(([n, a, b]) => n + ' ' + (typeof a === 'number' ? +a.toPrecision(6) + ' / ' + +b.toPrecision(6) : a + ' / ' + b)).join('; ')); continue; }
    const swap = ['main_hand', 'two_hand', 'off_hand', 'charm', 'trinket', 'neck', 'ring', 'earrings', 'back', 'hands', 'head', 'body', 'legs', 'feet', 'pouch', 'belt'].flatMap((s) => candidates(sets[at], s)).find((i) => !check(wear(worn, i.slot, i).worn).length);
    if (swap) { t.swapped++; continue; }
    t.wrong++; const k = diff.map(([n, a, b]) => n + ' ' + (typeof a === 'number' ? +a.toPrecision(6) + ' / ' + +b.toPrecision(6) : a + ' / ' + b)).join('; '); t.list.set(k, (t.list.get(k) || 0) + 1);
}
let wrong = 0, same = 0;
for (const [k, t] of Object.entries(tally)) { wrong += t.wrong; same += t.same; console.log(`${k}: ${t.same} the same in every stat (${t.talismans} with talismans), ${t.swapped} the same after one swap, ${t.other} with other gear worn, ${t.wrong} different`); for (const [d, n] of t.list) console.log(`   ${n} x sent / model: ${d}`); }
assert.ok(same > 0, 'no start to check'); assert.equal(wrong, 0, 'starts whose totals differ');
console.log('ok - the totals built from the parts are the ones the game sent');
