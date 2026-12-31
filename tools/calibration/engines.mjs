// Which engine predicts a day of the profit measure (tools/calibration/profit.mjs), and the trend file's sections.
// The game's patches change the combat rules, so a day is predicted with the engine that holds the rules the game had that day.
//
// A NEW GAME PATCH IS ONE LINE in ENGINES: { from: the time the live server switched (UTC), commit: the engine with its rules }.
// The commit must hold the whole fork (its src/ and tools/ run as they are at that commit), with the profit measure in it
// (tools/whatif/engine.mjs exports NEEDS, below). tools/test/profit-measure.mjs checks every line.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import * as R from './recording.mjs';

// Oldest first; the first line has no start. Each pin says why it holds the rules of its days.
export const ENGINES = [
    { from: null, commit: '30b9984a3906a4929850303d6f857dbd50be34ac' }, // before the 2026-12-23 patch: its src/ is the same as at the tag rules-before-2026-12-23
    { from: '2026-12-24T02:02:00Z', commit: 'e591a2bdbe2d7406ba502aa11f23ceb7589b3c60' }, // the 2026-12-23 patch: tag rules-from-2026-12-23; it holds 5a6c6f92, the live game's data and rules of that patch
];
export const NEEDS = ['runParty', 'loadPrices', 'dropValue', 'consumableCost', 'rareTableItems', 'metrics'];

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

// A day cut at the switches inside it: [{ day, label, start, end, engine }] in time order, engine = its ENGINES line. A whole day's
// label is the day itself, a part's names its bounds ("2026-12-23 until 23:02", "2026-12-23 from 23:02", local time as the day).
export function dayParts(day, engines = ENGINES) {
    const [dayStart, dayEnd] = R.dayBounds(day);
    return engines.map((engine, i) => {
        const from = engine.from ? Date.parse(engine.from) : -Infinity, to = engines[i + 1] ? Date.parse(engines[i + 1].from) : Infinity;
        const start = Math.max(dayStart, from), end = Math.min(dayEnd, to);
        const label = day + (start > dayStart ? ` from ${R.clockOf(start)}` : '') + (end < dayEnd ? ` until ${R.clockOf(end)}` : '');
        return { day, label, start, end, engine };
    }).filter((p) => p.end > p.start);
}

// The heading of an engine's section of the trend file; null for the first engine, whose lines come before any heading.
const headingOf = (engine) => (engine.from ? `## Rules from ${R.dayOf(Date.parse(engine.from))} ${R.clockOf(Date.parse(engine.from))}` : null);

// The parts a trend file already holds: a part with its own line, or whose whole day has one (written before the switch was in ENGINES).
export function missingParts(text, parts) {
    const done = new Set([...text.matchAll(/^\| (\d{4}-\d\d-\d\d[^|]*?) \|/gm)].map((m) => m[1]));
    return parts.filter((p) => !done.has(p.label) && !done.has(p.day));
}

// The trend text with a day's line at the end of its engine's section; the section is made, with the table's head, when it is not there yet.
// Every other line stays as it is. A section whose last table has other columns (written before a column was added) gets a new table below it.
export function addTrendLine(text, engine, line, tableHead, engines = ENGINES) {
    const lines = text.replace(/\n+$/, '').split('\n');
    const at = (e) => { const h = headingOf(e); return h ? lines.findIndex((l) => l === h || l.startsWith(h + ',')) : 0; };
    const next = engines.slice(engines.indexOf(engine) + 1).map(at).find((i) => i >= 0) ?? lines.length;
    let start = at(engine);
    if (start < 0) {
        lines.splice(next, 0, ...(lines[next - 1] ? [''] : []), `${headingOf(engine)}, engine ${engine.commit.slice(0, 8)}`, '', ...tableHead, line, ...(next < lines.length ? [''] : []));
        return lines.join('\n') + '\n';
    }
    let last = next - 1;
    while (last > start && !lines[last].startsWith('|')) last--;
    let top = last;
    while (top > start && lines[top - 1].startsWith('|')) top--;
    lines.splice(last + 1, 0, ...(lines[top] === tableHead[0] ? [] : ['', ...tableHead]), line);
    return lines.join('\n') + '\n';
}

// The files of an engine's commit, unpacked once from this repo's own history into <checkout>/.engines/<commit>/ (gitignored). It sits
// inside the checkout so the engine's one package (heap-js) is found as from the checkout itself.
export function engineTree(commit, dir = path.join(root, '.engines')) {
    const tree = path.join(dir, commit);
    if (existsSync(tree)) return tree;
    const part = `${tree}.part-${process.pid}`; // renamed when whole, so a cut-off unpacking is never used
    mkdirSync(part, { recursive: true });
    try {
        execFileSync('git', ['-C', root, 'archive', '--format=tar', '-o', path.join(part, 'tree.tar'), commit, 'src', 'tools'], { stdio: ['ignore', 'inherit', 'inherit'] });
        execFileSync('tar', ['-xf', 'tree.tar'], { cwd: part, stdio: ['ignore', 'inherit', 'inherit'] });
        rmSync(path.join(part, 'tree.tar'));
        renameSync(part, tree);
    } catch (e) {
        rmSync(part, { recursive: true, force: true });
        throw new Error(`engine ${commit} could not be unpacked (is the commit fetched?): ${e.message}`);
    }
    return tree;
}

// Whether an engine can run a recorded fight: its game data gives the zone a fight (Labyrinth has none). A zone its data does not know at
// all counts as one it can run, so a day of it fails with an error: the game has a patch that ENGINES has no line for.
export function canRun(gameMap, zone) {
    const action = gameMap('actionDetailMap')[zone];
    return !action || !!action.combatZoneInfo;
}

// An engine, ready to use: its tree, its own pricing (NEEDS) and its game maps (gameMap, tools/whatif/gameData.mjs).
export async function loadEngine(commit, dir) {
    const tree = engineTree(commit, dir);
    const from = (file) => import(pathToFileURL(path.join(tree, 'tools', 'whatif', file)).href);
    const engine = await from('engine.mjs'), { gameMap } = await from('gameData.mjs');
    const missing = NEEDS.filter((k) => typeof engine[k] !== 'function');
    if (missing.length) throw new Error(`engine ${commit} lacks ${missing.join(', ')} (tools/whatif/engine.mjs)`);
    return { ...engine, gameMap, tree };
}
