// The What-if window's place fields (Zone, Tier, Goal, Tokens), a dungeon among the zones: the DOM side; what a place has is decided in dungeonPanel.mjs.
// The window and the page show one place: the window takes the page's when it opens (pageZone), and a pick in the window sets the page's (setPagePlace), where a
// dungeon is a list and a switch of its own. An option of a dungeon carries its highest tier (data-max-tier), which is what tells it from a zone.
import { tierAt, goalAt, isDungeonGoal, tokensShown } from './dungeonPanel.mjs';

const el = (id) => document.getElementById(id);
const fire = (e) => e.dispatchEvent(new Event('change', { bubbles: true }));

// The highest tier of the dungeon picked in the window, or null when a zone is.
export const pickedMaxTier = () => { const max = el('selectWhatIfZone').selectedOptions[0]?.dataset.maxTier; return max === undefined ? null : Number(max); };
// The place the page simulates: its dungeon while its dungeon switch is on, else its zone.
export const pageZone = () => el(el('simDungeonToggle').checked ? 'selectDungeon' : 'selectZone').value;

// The Zone list, built from the page's two lists (so an option keeps the page's data-i18n key): the zones, then the dungeons ([{ hrid, maxTier }], dungeonsOf).
export function fillZones(dungeons, value) {
    const maxTier = new Map(dungeons.map((d) => [d.hrid, d.maxTier]));
    const group = (name, pageId) => {
        const g = document.createElement('optgroup');
        g.dataset.group = name;
        g.append(...[...el(pageId).options].map((o) => {
            const copy = new Option(o.textContent, o.value);
            if (o.dataset.i18n) copy.dataset.i18n = o.dataset.i18n;
            if (o.dataset.planet) copy.dataset.planet = o.dataset.planet;
            if (maxTier.has(o.value)) copy.dataset.maxTier = maxTier.get(o.value);
            return copy;
        }));
        return g;
    };
    el('selectWhatIfZone').replaceChildren(group('zones', 'selectZone'), group('dungeons', 'selectDungeon'));
    el('selectWhatIfZone').value = value;
}
// The headings of the two groups; the first says Planets while the list shows planets only. partySize: the largest party a dungeon takes.
export function nameZoneGroups(t, planetsOnly, partySize) {
    for (const g of el('selectWhatIfZone').querySelectorAll('optgroup')) g.label = g.dataset.group === 'dungeons' ? t('dungeon.dungeons', { n: partySize }) : t(planetsOnly ? 'dungeon.planets' : 'dungeon.zones');
}

// Tier, Goal and Tokens follow the picked place: only the tiers it has, a dungeon's own goals only in a dungeon, and the token setting where it changes something.
export function fitPlaceFields() {
    const max = pickedMaxTier(), dungeon = max !== null, tier = el('selectWhatIfTier'), goal = el('selectWhatIfGoal');
    const offer = (o, on) => { o.hidden = o.disabled = !on; };
    tier.value = tierAt(tier.value, max);
    for (const o of tier.options) offer(o, !dungeon || Number(o.value) <= max);
    goal.value = goalAt(goal.value, dungeon);
    for (const o of goal.options) offer(o, dungeon || !isDungeonGoal(o.value));
    el('whatIfTokensRow').hidden = !tokensShown(goal.value, dungeon);
}
// 'zero' when the picked place and goal ask for the token setting and tokens count as 0; undefined otherwise (searchBody then sends nothing).
export const tokensPicked = () => (!el('whatIfTokensRow').hidden && el('selectWhatIfTokens').value === 'zero' ? 'zero' : undefined);

// Sets the page to the window's place, with the page's own change events. The page's dungeon switch ticks all five of its players when it goes on and unticks
// them all when it goes off, so the ticks its first three players had before a dungeon are put back when a zone is picked again.
let ticksBefore = null;
export function setPagePlace() {
    const dungeon = pickedMaxTier() !== null, toggle = el('simDungeonToggle');
    if (toggle.checked !== dungeon) {
        const boxes = ['player1', 'player2', 'player3'].map(el), ticks = boxes.map((b) => b.checked);
        if (dungeon) ticksBefore = ticks;
        toggle.checked = dungeon;
        fire(toggle);
        if (!dungeon) { boxes.forEach((b, i) => { b.checked = (ticksBefore ?? ticks)[i]; }); ticksBefore = null; }
    }
    for (const [id, value] of [[dungeon ? 'selectDungeon' : 'selectZone', el('selectWhatIfZone').value], ['selectDifficulty', el('selectWhatIfTier').value]]) {
        if (el(id).value === value) continue;
        el(id).value = value;
        fire(el(id));
    }
}
