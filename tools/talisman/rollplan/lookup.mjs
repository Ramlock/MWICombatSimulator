// "What next": the planner's answer for one talisman in hand: stop, or which core or orb next, and what to lock or focus.
//
//   node tools/talisman/rollplan/lookup.mjs --values values.json --H 20 --talisman "echo:4*,magic_damage:6,armor:1"
//
//   --values    JSON { modifierId: [profit per day of one line at G1..G6] }, or { values: { name: {...} } } with --player name
//   --H         days: one Coin of profit per day is worth H Coin spent
//   --talisman  its lines as modifier:grade, * after the locked one; "none" for no talisman yet
//   --belt      the talismans already finished on the other slots, written the same way, separated by ; (default none)
//   --slots     how many slots the belt has, the finished ones included (default 3)
//   --prices    JSON { itemHrid: Coin } (default: each item's sell price in the game data)
//   --tiers     groups of near-equal plain modifiers (default 2)
//   --cache     a folder to keep what the later slots are worth, so the next question at the same H and values answers in seconds
//   --json      print the answer as JSON
//
// The first question at a new H solves the later slots too, which can take minutes. Run every --talisman of one slot with the same --belt.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { makeRules } from './rules.mjs';
import { makeJointPlanner } from './joint.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i].replace(/^--/, ''); args[k] = k === 'json' ? true : process.argv[++i]; }
const fail = (m) => { console.error(m); process.exit(2); };
if (!args.values || !(Number(args.H) > 0) || !args.talisman) fail('usage: lookup.mjs --values <file> --H <days> --talisman "modifier:grade,modifier:grade*" | none  [--player --belt --slots --prices --tiers --cache --json]');

const D = fileURLToPath(new URL('../../../src/combatsimulator/data/', import.meta.url)), json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const rules = makeRules(json(D + 'talismanModifierDetailMap.json'), json(D + 'talismanInfo.json'));
const file = json(args.values), values = file.values ? file.values[args.player] : file;
if (!values) fail(`no values for --player ${args.player}; the file has: ${Object.keys(file.values).join(', ')}`);
let prices = args.prices ? json(args.prices) : null;
if (!prices) {
    const items = json(D + 'itemDetailMap.json');
    prices = Object.fromEntries([rules.create, rules.bind, ...Object.values(rules.upgrade), ...Object.values(rules.orbs)].map((x) => [x.item, items[x.item].sellPrice]));
}

function parseTalisman(text) {
    if (text.trim() === 'none') return null;
    let lock = -1;
    const lines = text.split(',').map((x, i) => {
        const m = x.trim().match(/^([a-z_]+):([1-6])(\*?)$/);
        if (!m || !rules.byId[m[1]]) fail(`cannot read the line "${x.trim()}"; write modifier:grade, with one of: ${rules.mods.map((q) => q.id).join(', ')}`);
        if (m[3]) { if (lock >= 0) fail('only one line can be locked'); lock = i; }
        return { id: m[1], grade: Number(m[2]) };
    });
    if (lines.length > rules.maxLines) fail(`a talisman has at most ${rules.maxLines} lines`);
    if (new Set(lines.map((l) => l.id)).size < lines.length) fail('a talisman never holds the same modifier twice');
    if (lines.filter((l) => rules.byId[l.id].unique).length > 1) fail('a talisman holds at most one unique modifier');
    return { lines, lock };
}

const H = Number(args.H), slots = Number(args.slots ?? 3), tiers = Number(args.tiers ?? 2);
const belt = (args.belt ?? '').split(';').filter((x) => x.trim()).map(parseTalisman).filter(Boolean);
const planner = makeJointPlanner({ rules, values, prices, opts: { tiers } });
const cacheFile = args.cache ? join(args.cache, 'later-' + createHash('sha1').update(JSON.stringify([values, prices, H, tiers, rules.params])).digest('hex').slice(0, 16) + '.json') : null;
if (cacheFile && existsSync(cacheFile)) planner.importW(H, json(cacheFile));
const talisman = parseTalisman(args.talisman), r = planner.lookup(H, talisman, belt, slots);
if (cacheFile) { mkdirSync(args.cache, { recursive: true }); writeFileSync(cacheFile, JSON.stringify(planner.exportW(H))); }

if (args.json) console.log(JSON.stringify(r));
else {
    const M = (x) => (x / 1e6).toFixed(2) + 'M', name = (id) => rules.byId[id].name;
    const say = {
        stop: 'Stop: keep this talisman.', 'leave empty': 'Leave the slot empty: no talisman pays back at this H.', create: 'Create a new talisman' + (talisman ? ' (this one is not worth more orbs; keep it until the new one is better).' : '.'),
        upgrade: 'Upgrade: add a line.', unlock: 'Remove the lock (free), then ask again.', bind: 'Binding Orb: lock ' + (r.bindLine >= 0 ? `${name(talisman.lines[r.bindLine].id)} G${talisman.lines[r.bindLine].grade}` : '') + '.',
        focus: 'Focus Orb on: ' + (r.focus ?? []).map(name).join(', ') + '.',
    };
    console.log('Next: ' + (say[r.action] ?? r.action[0].toUpperCase() + r.action.slice(1) + ' Orb.'));
    if (r.state) console.log('The planner sees: ' + r.state);
    if (r.expected && r.action !== 'stop') console.log(`From here this slot is expected to cost ${M(r.expected.cost)} more Coin and end at ${M(r.expected.profit)} profit per day (exact expectation of the plan, not a measured figure).`);
    if (!['stop', 'leave empty', 'create', 'upgrade', 'unlock', 'bind'].includes(r.action)) console.log('After the roll, ask again with the new lines: keep the roll only if its value (--json, "value") is higher than ' + r.value.toFixed(0) + '.');
}
