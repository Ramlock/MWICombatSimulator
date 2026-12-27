// A run in level 95 gear (tools/whatif/gearrun.mjs) as a plan of the runner's job driver (chain-job.mjs). Code doc: docs/codebase/whatif-gear.md.
import { createChainJob } from './chain-job.mjs';
import { newGearRecord, nextGearStep, foldGearStep } from '../gearrun.mjs';
import { gameMapFor } from '../gameData.mjs';

// body: { request (the window's search request; its `players` wear the gear, its `levers` are not read: the run buys nothing), levers? (some of FREE_LEVERS, default all) }.
const plan = {
    kind: 'gear', what: 'a run in level 95 gear', nextStep: nextGearStep, foldStep: foldGearStep,
    newRecord(id, body, confirm) {
        const req = body.request, rules = req.rules ?? req.options?.rules ?? 'live', names = req.setups.map((s) => s.name);
        return newGearRecord({ id, goal: req.goal ?? 'profit', setups: req.setups, searched: req.players ?? names, items: gameMapFor('itemDetailMap', rules === 'test' ? 'test' : 'live'), zone: req.options?.zone ?? null, tier: req.options?.tier ?? null, levers: body.levers, confirm });
    },
    // The search takes no request without a budget, and this run buys nothing: every searched player has none to keep to (0 = no limit).
    request: (req) => ({ ...req, budgets: Object.fromEntries((req.players ?? req.setups.map((s) => s.name)).map((n) => [n, 0])) }),
    listed: (rec) => ({ zone: rec.zone, tier: rec.tier }),
};

export const createGearJob = (runner, opts) => createChainJob(runner, plan, opts);
