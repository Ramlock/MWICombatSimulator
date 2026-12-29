// Test: the page's search worker (src/whatif/searchWorker.mjs) answers as the Node engine (tools/whatif/engine.mjs) on an invented party: a run with and without
// seals (src/whatif/seals.mjs), and the ability loadout search's measureAbility. The worker runs in plain Node, its message port a stand-in; the same
// worker bundled, in Chrome, is whatif-page-pool.mjs. The worker's result must equal the Node one figure for figure, and the seals must change it.
// Usage: node tools/test/run-tests.mjs whatif-page-worker.mjs        Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import { readFileSync } from 'node:fs';
import { DEFAULT_PRICES, runParty, measureAbility } from '../whatif/engine.mjs'; // registers the loader hooks: the worker is imported after it
import { PASS, flagArgs } from '../../src/whatif/request.mjs';

let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const setup = (name, item, abilities) => ({
    name, player: { staminaLevel: 90, intelligenceLevel: 95, attackLevel: 90, meleeLevel: 70, defenseLevel: 85, rangedLevel: 70, magicLevel: 95, equipment: [{ itemLocationHrid: '/item_locations/main_hand', itemHrid: '/items/' + item, enhancementLevel: 3 }] },
    abilities: abilities.map((a) => (a ? { abilityHrid: '/abilities/' + a, level: 30 } : null)), food: { '/action_types/combat': [] }, drinks: { '/action_types/combat': [] }, houseRooms: {}, triggerMap: {},
});
const setups = [setup('Mage', 'blooming_trident', ['mystic_aura', 'elemental_affinity', 'toxic_pollen', 'life_drain', 'rejuvenate']), setup('Fighter', 'cheese_sword', [null, 'berserk', 'cleave', 'scratch', null])];
const seals = { Mage: 'seal_of_damage+seal_of_wisdom' };
const base = { comdrop: 20, comexp: 20, tier: 0, zone: '/actions/combat/golem_cave', prices: DEFAULT_PRICES };

const answers = new Map();
globalThis.self = { postMessage: (m) => answers.get(m.id)(m) };
await import('../../src/whatif/searchWorker.mjs');
let id = 0;
const ask = (m) => new Promise((resolve) => { answers.set(++id, resolve); self.onmessage({ data: { ...m, id } }); });
await self.onmessage({ data: { type: 'init', setups, market: JSON.parse(readFileSync(DEFAULT_PRICES, 'utf8')).marketData, rules: 'live' } });

const inWorker = async (options) => (await ask({ type: 'task', task: { variant: 'base', ops: [], seed: 3, checkpoints: [2], options } }));
const inNode = async (options) => (await runParty({ ...options, setups, seed: 3, checkpoints: [2] })).checkpoints;
const wisdom = { Mage: 'seal_of_wisdom' }, plain = await inWorker(base), wise = await inWorker({ ...base, seals: wisdom }), sealed = await inWorker({ ...base, seals });
check('run: the worker answers what Node does', !plain.error && same(plain.result.checkpoints, await inNode(base)), plain.error);
check('run with seals: the worker answers what Node does', !sealed.error && same(sealed.result.checkpoints, await inNode({ ...base, seals })), sealed.error);
// Wisdom changes no fight, so on one seed only its owner's EXP moves; Damage changes the fight itself.
const at = (r) => r.result.checkpoints[0], xp = (r, who) => at(r).players[who].expPerHour;
check('run with seals: Wisdom raises the EXP of the player who has it, on the same fights, and of no other player', xp(wise, 'Mage') > xp(plain, 'Mage') * 1.05 && xp(wise, 'Fighter') === xp(plain, 'Fighter') && at(wise).encounters === at(plain).encounters, `${xp(plain, 'Mage')} ${xp(wise, 'Mage')}`);
check('run with seals: Damage changes the fights', !same(at(sealed).players.Fighter, at(plain).players.Fighter));

for (const ability of ['/abilities/rejuvenate', '/abilities/life_drain']) {
    const opts = { ...base, setups, name: 'Mage', ability, seeds: [1, 2], hours: 2 };
    const got = await ask({ type: 'call', fn: 'measureAbility', opts }), node = await measureAbility(opts);
    check(`measureAbility, ${ability.split('/').pop()}: the worker answers what Node does, and it measured something`, !got.error && same(got.result, node) && node.hit.n + node.heal.n > 0, got.error ?? JSON.stringify([got.result, node]));
}

// The request's seals and the near-runs option reach the search by the one flag list both hosts read.
check('request: seals go as "<player>=<seal>+<seal>", near-runs is a known option', flagArgs({ setups, options: { seals } }).join(' ').endsWith('--seals Mage=seal_of_damage+seal_of_wisdom') && PASS.includes('near-runs'));

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
