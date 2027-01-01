// A run of places (tools/whatif/places.mjs) as a plan of the runner's job driver (chain-job.mjs). Code doc: docs/codebase/whatif-places.md.
import { createChainJob } from './chain-job.mjs';
import { placeList, newRecord, nextStep, foldStep, forcePlace, SURVIVAL_LEVERS, deathsLimitOf } from '../places.mjs';
import { gameMapFor } from '../gameData.mjs';
import { levelOf } from '../level.mjs';

// body: { request, places? ([{ zone, tier }], default every place of the request's Rules switch), survivalLevers? (default SURVIVAL_LEVERS), deathsLimit? }.
const plan = {
    kind: 'places', what: 'a run of places', nextStep, foldStep,
    refuse: (body) => (Number.isNaN(deathsLimitOf(body)) ? 'the deaths limit must be empty (no limit) or a positive number' : null),
    newRecord(id, body, confirm) {
        const req = body.request, rules = req.rules ?? req.options?.rules ?? 'live';
        const places = body.places ?? placeList(gameMapFor('actionDetailMap', rules === 'test' ? 'test' : 'live'));
        return newRecord({ id, goal: req.goal ?? 'profit', players: req.setups.length, places, levers: req.levers ?? ['equip'], survivalLevers: body.survivalLevers ?? SURVIVAL_LEVERS, deathsLimit: deathsLimitOf(body), confirm, sure: levelOf(req.sure).sure });
    },
    // The second look's extra looks (chargelook.mjs): what they can change, the searched characters, and the abilities each one's export says it has learned.
    lookSpec(step, req) {
        if (!step.charging) return {};
        const names = req.setups.map((s) => s.name), players = Array.isArray(req.players) ? req.players : names, ex = req.export;
        const exportOf = (p) => (ex && typeof ex[p] === 'object' ? ex[p] : ex?.name === p ? ex : null);
        return { charging: { reach: step.charging, players, learned: Object.fromEntries(players.map((p) => [p, exportOf(p)?.learnedAbilities ?? []])) } };
    },
    listed: (rec) => ({ home: rec.home }),
};

export function createPlacesJob(runner, opts) {
    const job = createChainJob(runner, plan, opts);
    // Search anyway (a dropped place, or one that dies at the deaths limit): it gets the full search; a finished run goes on for it.
    return { ...job, anyway: (id, key) => job.change(id, (rec) => forcePlace(rec, key)) };
}
