// The Web Worker that works the Talisman planner's answer out (tools/talisman/plan/answer.mjs) beside the page: some seconds for the answer itself, up to a minute
// for the tables under it, so each part is sent as soon as it is ready. It keeps the solver's state space between questions, and drops an older question between two parts.
//   in   { turn, rules ('live' | 'test'), days: [the watch table's limits], ask: { values, market, limit, gain, belt, talismans } }
//   out  { turn, part, body }: 'more' (the measurement stopped early and does not settle this question: nothing follows but 'end') | 'answer' (answer(), with ownPerDay: the
//        player's own profit per day) | 'belts' (under a "wait": every belt's payback so far, with `of`: how many there are) | 'watch' | 'bigger' | 'end' | 'error' (a text)
import { useRules } from '../combatsimulator/dataSet.js';
import itemDetailMap from '../combatsimulator/data/itemDetailMap.json';
import actionDetailMap from '../combatsimulator/data/actionDetailMap.json';
import talismanModifierDetailMap from '../combatsimulator/data/talismanModifierDetailMap.json';
import talismanInfo from '../combatsimulator/data/talismanInfo.json';
import experience from '../../tools/whatif/levelExperienceTable.json';
import { makeRules } from '../../tools/talisman/rollplan/rules.mjs';
import { BASE, lineValues, statOf } from '../../tools/talisman/values/lines.mjs';
import { beltsOf, settledWait } from '../../tools/talisman/values/wait.mjs';
import { settledDone } from '../../tools/talisman/values/done.mjs';
import { beltNow, createAnswerer } from '../../tools/talisman/plan/answer.mjs';
import { settleRoll } from './model.mjs';

let ctx = null, answerer = null, turn = 0;
function setUp(rules) {
    if (ctx) return;
    useRules(rules);
    ctx = { rules: makeRules(talismanModifierDetailMap, talismanInfo), items: itemDetailMap, actions: actionDetailMap, table: experience.table };
    answerer = createAnswerer(ctx);
}
// What the player nets a day now: the measured party without his talismans, and what the talismans on the belt add to it.
function ownPerDay({ values, belt, talismans }) {
    const power = beltsOf(ctx.items).find((b) => b.item === belt)?.power ?? 0;
    return statOf(values.cells[BASE].own).m + (belt ? beltNow(lineValues(values, ctx.rules, { power, gain: 'own', table: ctx.table }).v, talismans).profit : 0);
}

self.onmessage = async ({ data }) => {
    const mine = turn = data.turn, say = (part, body) => self.postMessage({ turn: mine, part, body });
    const newer = async () => { await new Promise((r) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); r(); }; port2.postMessage(0); }); return mine !== turn; }; // lets a newer question in; no timer: a hidden page's are slowed down
    try {
        if (await newer()) return;
        setUp(data.rules);
        const { ask } = data, { values } = ask;
        if (!values.full && (ask.talismans?.some((t) => t?.pending) || !(ask.belt ? settledDone(values, ctx, ask) : settledWait(values, ctx, ask)).settled)) { say('more'); say('end'); return; }
        const plan = answerer.open(ask), answer = plan.answer();
        say('answer', { ...answer, ownPerDay: ownPerDay(ask) });
        if (!ask.belt && answer.kind === 'wait') {
            const back = [];
            for (const b of plan.belts) {
                if (await newer()) return;
                back.push(plan.payback(b, { from: back.at(-1)?.days ? back.at(-1).days * 1.3 : undefined }));
                say('belts', { rows: back.slice(), of: plan.belts.length });
            }
            if (await newer()) return;
            say('watch', plan.watch(data.days, back));
        } else if (answer.kind === 'keep' || answer.step?.slot !== undefined) {
            if (await newer()) return;
            say('bigger', plan.biggerNow());
            // The step after a roll that is to be used is worked out while the player reads that: the answerer keeps it, and has it ready when it is asked for.
            if (answer.kind === 'keep' && answer.keep && !(await newer())) answerer.open({ ...ask, talismans: ask.talismans.map((x, i) => (i === answer.slot ? settleRoll(x, true) : x)) }).answer();
        }
        say('end');
    } catch (err) { say('error', String(err?.message || err)); }
};
