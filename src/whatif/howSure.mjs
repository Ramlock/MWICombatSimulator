// The "How sure" slider of the What-if window (#whatIfSure in index.html): how sure a search must be, in %, sent as `sure` (tools/whatif/level.mjs reads it). Equal steps of the slider are
// equal steps of search time, not of the percentage, so it is quick on the left and slow on the right. Code doc: docs/codebase/whatif-window.md, "How sure".
import { SURE_USUAL } from '../../tools/whatif/level.mjs';

export { SURE_USUAL };
// The levels the slider stops at, each with the time a search takes there against one at 99 %: timed whole searches of an invented party (docs/codebase/whatif-runner.md, "How sure",
// the timing table), made to rise with the level. The one place these times live.
export const SURE_TIMES = [[90, 0.75], [95, 0.86], [98, 0.95], [99, 1], [99.5, 1.1], [99.9, 1.35], [99.99, 1.8], [99.999, 2.3]];
export const SURE_STOPS = SURE_TIMES.map(([level]) => level);
const FIRST = SURE_TIMES[0][1], LAST = SURE_TIMES.at(-1)[1];
export const timeOf = (level) => SURE_TIMES.find(([l]) => l === level)?.[1] ?? null;
// A level's place on the slider, 0 to 100, by its time; and the stop nearest to a place.
export const placeOf = (level) => 100 * (timeOf(level) - FIRST) / (LAST - FIRST);
export const stopAt = (place) => SURE_STOPS.reduce((a, l) => (Math.abs(placeOf(l) - place) < Math.abs(placeOf(a) - place) ? l : a));
// The stop a key moves to from `level`, null for a key that is not the slider's.
export function stopByKey(level, key) {
    const i = SURE_STOPS.indexOf(level), last = SURE_STOPS.length - 1;
    const to = { ArrowRight: i + 1, ArrowUp: i + 1, PageUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, PageDown: i - 1, Home: 0, End: last }[key];
    return to === undefined ? null : SURE_STOPS[Math.min(last, Math.max(0, to))];
}
// The words beside it: how long a search takes against 99 %, in tenths; at 99 % that it is the usual level.
export const sureTimeText = (level, t) => { const n = Number(timeOf(level).toFixed(1)); return level === SURE_USUAL ? t('sure.usual') : n === 1 ? t('sure.same') : t('sure.time', { n }); };
// The stops whose mark stands a line lower: one nearer than ROOM (a mark's width, in % of the slider) to the mark before it on the upper line.
const ROOM = 9;
export const SURE_LOW = (() => { let before = -ROOM; return SURE_STOPS.filter((l) => { if (placeOf(l) - before < ROOM) return true; before = placeOf(l); return false; }); })();

// The slider in its box: the range input, a mark under it at every stop (99 marked as the usual one), the level and the time. `get()` is the level picked.
export function makeSure(box, t) {
    const doc = box.ownerDocument, input = box.querySelector('input'), marks = box.querySelector('.whatif-sure-marks'), value = box.querySelector('[data-sure-value]'), time = box.querySelector('[data-sure-time]');
    let level = SURE_USUAL;
    function draw() {
        input.value = String(placeOf(level));
        value.textContent = level + ' %';
        time.textContent = sureTimeText(level, t);
        input.setAttribute('aria-valuetext', `${level} %, ${time.textContent}`);
        for (const m of marks.children) m.classList.toggle('whatif-sure-on', Number(m.dataset.sure) === level);
    }
    const pick = (to) => { if (to === level) return draw(); level = to; draw(); box.dispatchEvent(new box.ownerDocument.defaultView.Event('change', { bubbles: true })); };
    Object.assign(input, { min: '0', max: '100', step: 'any' });
    marks.replaceChildren(...SURE_STOPS.map((l) => {
        const m = doc.createElement('span'); m.dataset.sure = String(l); m.textContent = String(l); m.style.setProperty('--at', placeOf(l) / 100);
        if (l === SURE_USUAL) m.classList.add('whatif-sure-usual');
        if (SURE_LOW.includes(l)) m.classList.add('whatif-sure-low');
        m.addEventListener('click', () => pick(l)); return m;
    }));
    input.addEventListener('input', () => pick(stopAt(Number(input.value))));
    input.addEventListener('keydown', (event) => { const to = event.altKey || event.ctrlKey || event.metaKey ? null : stopByKey(level, event.key); if (to === null) return; event.preventDefault(); pick(to); });
    draw();
    return { get: () => level, set: (to) => { level = SURE_STOPS.includes(to) ? to : SURE_USUAL; draw(); }, draw };
}
