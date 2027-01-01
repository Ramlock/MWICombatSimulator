// The "How sure" slider of the What-if window (#whatIfSure in index.html): how sure a search must be, in %, sent as `sure` (tools/whatif/level.mjs reads it). Equal steps of the slider are
// equal steps of search time, not of the percentage, so it is quick on the left and slow on the right. Code doc: docs/codebase/whatif-window.md, "How sure".
import { SURE_USUAL } from '../../tools/whatif/level.mjs';

export { SURE_USUAL };
// The time a search takes at a level against one at 99 %: measured as the runs of whole searches of 300 made-up parties (docs/codebase/whatif-runner.md, "How sure", the table). The one
// place these times live.
export const SURE_TIMES = [[95, 0.913], [98, 0.933], [99, 1], [99.5, 1.023], [99.9, 1.243], [99.99, 1.531], [99.999, 1.813]];
// The levels the slider stops at: values easy to read, at about equal steps of time; and those written under it.
export const SURE_STOPS = [95, 98.5, 99, 99.5, 99.7, 99.8, 99.9, 99.95, 99.97, 99.98, 99.99, 99.995, 99.997, 99.998, 99.999];
export const SURE_MARKS = [95, 99, 99.9, 99.99, 99.999];
const FIRST = SURE_TIMES[0][1], LAST = SURE_TIMES.at(-1)[1];
// Between two measured levels the time goes evenly with the nines of the level (each ten times fewer misses, the same again).
const nines = (level) => -Math.log10(1 - level / 100);
export function timeOf(level) {
    const i = SURE_TIMES.findIndex(([l]) => l >= level);
    if (i < 0 || level < SURE_TIMES[0][0]) return null;
    const [b, tb] = SURE_TIMES[i];
    if (b === level) return tb;
    const [a, ta] = SURE_TIMES[i - 1];
    return ta + (tb - ta) * (nines(level) - nines(a)) / (nines(b) - nines(a));
}
// A level's place on the slider, 0 to 100, by its time; and the stop nearest to a place.
export const placeOf = (level) => 100 * (timeOf(level) - FIRST) / (LAST - FIRST);
export const stopAt = (place) => SURE_STOPS.reduce((a, l) => (Math.abs(placeOf(l) - place) < Math.abs(placeOf(a) - place) ? l : a));
// The stop a key moves to from `level`, null for a key that is not the slider's.
export function stopByKey(level, key) {
    const i = SURE_STOPS.indexOf(level), last = SURE_STOPS.length - 1;
    const to = { ArrowRight: i + 1, ArrowUp: i + 1, PageUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, PageDown: i - 1, Home: 0, End: last }[key];
    return to === undefined ? null : SURE_STOPS[Math.min(last, Math.max(0, to))];
}
// The words beside it: how long a search takes against 99 %, in tenths, a shorter one in steps of 5 %; at 99 % that it is the usual level.
export function sureTimeText(level, t) {
    if (level === SURE_USUAL) return t('sure.usual');
    const time = timeOf(level), less = 5 * Math.round(20 * (1 - time)), n = Number(time.toFixed(1));
    return less > 0 ? t('sure.shorter', { n: less }) : n === 1 ? t('sure.same') : t('sure.time', { n });
}

// The slider in its box: the range input, the marks under it (99 as the usual one), the level and the time. `get()` is the level picked.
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
    marks.replaceChildren(...SURE_MARKS.map((l) => {
        const m = doc.createElement('span'); m.dataset.sure = String(l); m.textContent = String(l); m.style.setProperty('--at', placeOf(l) / 100);
        if (l === SURE_USUAL) m.classList.add('whatif-sure-usual');
        m.addEventListener('click', () => pick(l)); return m;
    }));
    input.addEventListener('input', () => pick(stopAt(Number(input.value))));
    input.addEventListener('keydown', (event) => { const to = event.altKey || event.ctrlKey || event.metaKey ? null : stopByKey(level, event.key); if (to === null) return; event.preventDefault(); pick(to); });
    draw();
    return { get: () => level, set: (to) => { level = SURE_STOPS.includes(to) ? to : SURE_USUAL; draw(); }, draw };
}
