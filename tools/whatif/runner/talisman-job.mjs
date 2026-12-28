// The measurement of what each talisman line is worth to one player (tools/talisman/values/measure.mjs) as a plan of the runner's job driver (chain-job.mjs).
// Code doc: docs/codebase/talisman-planner.md.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMarketplace } from '../../../src/marketplace.mjs';
import { loadRules } from '../../talisman/rollplan/game-data.mjs';
import { BASE, GAINS, HOURS, ROUNDS, cellsFor, measuredParty, setupsFor } from '../../talisman/values/lines.mjs';
import { beltWorn, beltsOf } from '../../talisman/values/wait.mjs';
import { gameMap } from '../../whatif/gameData.mjs';
import { writeWhole } from '../files.mjs';
import { createChainJob } from './chain-job.mjs';

const MEASURE = fileURLToPath(new URL('../../talisman/values/measure.mjs', import.meta.url));
// decision.talismans: the wearer's talismans by slot, null for an empty one. Without them a player who wears a belt gets no early stop.
const aTalisman = (t) => t === null || (Array.isArray(t?.lines) && t.lines.length > 0 && t.lines.every((l) => typeof l?.id === 'string' && l.grade >= 1 && l.grade <= 6));

const ITEMS = gameMap('itemDetailMap'), BELTS = beltsOf(ITEMS).map((b) => b.item);
const marketOf = (body) => body.decision?.market ?? body.request.options?.marketplace;

// body: { request (the window's search request: its setups and options are read, nothing is searched), player (who wears the talismans),
//         decision?: { limit (payback limit in days), gain: 'own' | 'party', market? (the prices now, a marketplace.json body; else the request's own),
//         talismans?: [{ lines: [{ id, grade }], lock } | null] by slot } }.
// The wearer's talismans and talisman belt are no part of what the job is either (every cell takes them off): a new roll or a new belt goes on with the same runs.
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
        if (d.talismans !== undefined && !(Array.isArray(d.talismans) && d.talismans.every(aTalisman))) return 'decision.talismans: the talismans by slot, { lines: [{ id, grade }], lock } or null';
        return null;
    },
    identity({ request, player }) {
        const { marketplace, prices, ...options } = request.options ?? {};
        return { player, setups: measuredParty(request.setups, player, BELTS), options, rules: request.rules ?? null };
    },
    resumed: (stored, body) => ({ ...stored, request: { ...stored.request, setups: body.request.setups }, decision: body.decision ? { ...body.decision, market: marketOf(body) } : undefined }),
    again: (rec, body) => (rec.values?.full ? rec : { ...rec, state: 'stopped', checked: false, decision: shownDecision(body) }),
    newRecord: (id, body) => ({ id, player: body.player, zone: body.request.options?.zone ?? null, tier: body.request.options?.tier ?? null, decision: shownDecision(body), values: null, checked: false }),
    nextStep: (rec) => (rec.checked ? { kind: 'done' } : { kind: 'tool', name: 'values' }),
    foldStep: (rec, step, outcome) => (step.kind === 'tool' ? { ...rec, values: outcome, checked: true } : rec),
    listed: (rec) => ({ player: rec.player, zone: rec.zone, tier: rec.tier, full: rec.values?.full ?? null }),
    // The step's process: its script, its spec and the file it answers with. dir: the job's folder.
    tool(step, { body, dir, base, prices, writeSetups }) {
        const { request, player, decision } = body, server = base.rules === 'test' ? 'test' : 'live';
        const cells = cellsFor(loadRules({}, { server })).map((c) => ({ ...c, setupsDir: path.join(dir, 'cells', c.cell.replace('|', '-')) }));
        const party = measuredParty(request.setups, player, BELTS);
        for (const c of cells) writeSetups(setupsFor(party, player, c), c.setupsDir);
        const market = path.join(dir, 'decision-market.json');
        if (decision) writeWhole(market, JSON.stringify(marketOf(body)));
        const { comdrop, comexp, moopass, seals, cowbells } = base;
        return {
            script: MEASURE, result: 'values.json',
            spec: { wearer: player, belt: beltWorn(request.setups.find((s) => s.name === player), ITEMS)?.item ?? null, cells, hours: HOURS, rounds: ROUNDS, prices, zone: request.options?.zone, tier: request.options?.tier, comdrop, comexp, moopass, seals, cowbells, decision: decision ? { limit: Number(decision.limit), gain: decision.gain, market, talismans: decision.talismans?.map((t) => t && { lines: t.lines, lock: t.lock ?? -1 }) } : null },
        };
    },
};
const shownDecision = ({ decision }) => (decision ? { limit: Number(decision.limit), gain: decision.gain } : null);

export { BASE, HOURS, ROUNDS };
export const createTalismanJob = (runner, opts) => createChainJob(runner, plan, opts);
