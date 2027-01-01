// The Node side of the engine run (the run itself is engine-pure.mjs, which a bundler loads too): the loader hooks that let the engine under
// src/ load in plain Node, `root`, and the prices file. One seeded engine run of the party, with metrics read at several sim-hour
// checkpoints of the same run; the run is the one tools/calibration/run.mjs makes (same DTOs, buffs, seeding and prices).
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

register('../calibration/hooks.mjs', import.meta.url);

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '..', '..');

// Imported after the hooks are registered (an import above would run first).
const pure = await import('./engine-pure.mjs');
export const { ONE_HOUR, MARKET_TAX, seedRandom, installStreams, metrics, priceCheckpoint, buildDtos, xpPerBase, wisdomOf, dropValue, consumableCost, rareTableItems, dungeonRun, zoneMonsters, landedHits, installHealCounter } = pure;
export const DEFAULT_PRICES = path.join(root, 'tools', 'calibration', 'marketplace-2026-11-03.json');

// The price table of a marketplace file (engine-pure.mjs buildPrices), read once per file and cowbells setting.
const priceCache = new Map();
export function loadPrices(file = DEFAULT_PRICES, { cowbells = false } = {}) {
    const cached = file + (cowbells ? '#cowbells' : '');
    if (!priceCache.has(cached)) priceCache.set(cached, pure.buildPrices(JSON.parse(readFileSync(file, 'utf8')).marketData, { cowbells }));
    return priceCache.get(cached);
}
const tableOf = (opts) => loadPrices(opts.prices || DEFAULT_PRICES, { cowbells: opts.cowbells === true });

// opts: engine-pure.mjs runParty's, except that `prices` is a marketplace file path (default DEFAULT_PRICES) instead of the table.
export function runParty(opts) {
    return pure.runParty({ ...opts, priceTable: tableOf(opts) });
}

// A run's checkpoint at the prices of a file (engine-pure.mjs priceCheckpoint): the core's `sim.priceRun`, and the places look's.
export const priceRun = (file, { cowbells = false } = {}) => { const table = loadPrices(file, { cowbells }); return (cp) => pure.priceCheckpoint(cp, table); };

// The trigger counter's run (probe.mjs, the same function a page worker calls): opts as runParty's plus `players`; resolves { checkpoints, probe }.
// Loaded at its first call, not with this file: probe.mjs brings triggers.mjs, whose JSON import (with { type: 'json' }) is a second instance of the
// item map, and a test that adds items to the engine's map must reach the engine's own (whatif-dominated).
export const probeRun = async (opts) => (await import('./probe.mjs')).probeRun(runParty, opts);

// opts: engine-pure.mjs measureNeed's, with `prices` a file path as above.
export function measureNeed(opts) {
    return pure.measureNeed({ ...opts, priceTable: tableOf(opts) });
}

// opts: engine-pure.mjs measureAbility's, with `prices` a file path as above.
export function measureAbility(opts) {
    return pure.measureAbility({ ...opts, priceTable: tableOf(opts) });
}
