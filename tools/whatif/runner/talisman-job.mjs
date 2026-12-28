// The measurement of what each talisman line is worth to one player (tools/talisman/values/measure.mjs) as a plan of the runner's job driver (chain-job.mjs).
// Code doc: docs/codebase/talisman-planner.md.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMarketplace } from '../../../src/marketplace.mjs';
import { loadRules } from '../../talisman/rollplan/game-data.mjs';
import { BASE, GAINS, cellsFor, setupsFor } from '../../talisman/values/lines.mjs';
import { writeWhole } from '../files.mjs';
import { createChainJob } from './chain-job.mjs';

const MEASURE = fileURLToPath(new URL('../../talisman/values/measure.mjs', import.meta.url));
// The seeds of every line after each round, and a run's sim hours. The last round gives a line 1,920 sim hours; the early stop is checked after each other one.
export const ROUNDS = [8, 16, 32, 64, 96], HOURS = 20;

const marketOf = (body) => body.decision?.market ?? body.request.options?.marketplace;

// body: { request (the window's search request: its setups and options are read, nothing is searched), player (who wears the talismans),
//         decision?: { limit (payback limit in days), gain: 'own' | 'party', market? (the prices now, a marketplace.json body; else the request's own) } }.
// The decision only says when the measurement may stop early, so it is no part of what the job is: asked again with another limit, gain or market, the same
// measurement goes on from its runs when it had stopped early, and is answered as it is when it ran in full. Its runs keep the prices they started with.
const plan = {
    kind: 'talisman', what: 'a measurement of talisman lines',
    refuse(body) {
        if (!body.request.setups.some((s) => s?.name === body.player)) return 'player: one of the setups, by name';
        const d = body.decision;
        if (d == null) return null;
        if (!(Number(d.limit) > 0) || !Number.isFinite(Number(d.limit))) return 'decision.limit: the payback limit, in days';
        if (!GAINS.includes(d.gain)) return `decision.gain: one of ${GAINS.join(', ')}`;
        if (!isMarketplace(marketOf(body))) return 'decision.market: the marketplace.json body, { marketData, timestamp }';
        return null;
    },
    identity({ request, player }) {
        const { marketplace, prices, ...options } = request.options ?? {};
        return { player, setups: request.setups, options, rules: request.rules ?? null };
    },
    resumed: (stored, body) => ({ ...stored, decision: body.decision ? { ...body.decision, market: marketOf(body) } : undefined }),
    again: (rec, body) => (rec.values?.full ? rec : { ...rec, state: 'stopped', checked: false, decision: shownDecision(body) }),
    newRecord: (id, body) => ({ id, player: body.player, zone: body.request.options?.zone ?? null, tier: body.request.options?.tier ?? null, decision: shownDecision(body), values: null, checked: false }),
    nextStep: (rec) => (rec.checked ? { kind: 'done' } : { kind: 'tool', name: 'values' }),
    foldStep: (rec, step, outcome) => (step.kind === 'tool' ? { ...rec, values: outcome, checked: true } : rec),
    listed: (rec) => ({ player: rec.player, zone: rec.zone, tier: rec.tier, full: rec.values?.full ?? null }),
    // The step's process: its script, its spec and the file it answers with. dir: the job's folder.
    tool(step, { body, dir, base, prices, writeSetups }) {
        const { request, player, decision } = body, server = base.rules === 'test' ? 'test' : 'live';
        const cells = cellsFor(loadRules({}, { server })).map((c) => ({ ...c, setupsDir: path.join(dir, 'cells', c.cell.replace('|', '-')) }));
        for (const c of cells) writeSetups(setupsFor(request.setups, player, c), c.setupsDir);
        const market = path.join(dir, 'decision-market.json');
        if (decision) writeWhole(market, JSON.stringify(marketOf(body)));
        const { comdrop, comexp, moopass, seals, cowbells } = base;
        return {
            script: MEASURE, result: 'values.json',
            spec: { wearer: player, cells, hours: HOURS, rounds: ROUNDS, prices, zone: request.options?.zone, tier: request.options?.tier, comdrop, comexp, moopass, seals, cowbells, decision: decision ? { limit: Number(decision.limit), gain: decision.gain, market } : null },
        };
    },
};
const shownDecision = ({ decision }) => (decision ? { limit: Number(decision.limit), gain: decision.gain } : null);

export { BASE };
export const createTalismanJob = (runner, opts) => createChainJob(runner, plan, opts);
