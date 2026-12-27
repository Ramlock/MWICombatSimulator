// The page's own functions, for tests that need no browser: each named function is cut out of src/main.js and run in a fresh context against a
// stub page, whose elements appear when they are first asked for. Used by tools/test/page-bugs.mjs.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
export const data = (name) => JSON.parse(fs.readFileSync(path.join(root, 'src', 'combatsimulator', 'data', name + '.json'), 'utf8'));

// A top-level function or object constant of src/main.js by name, as text. '' when src/main.js has none by that name, so the behaviour fails, not the cut.
export function cut(name) {
    const at = source.search(new RegExp(`^(?:(?:async )?function ${name}\\(|const ${name} = \\{)`, 'm'));
    if (at < 0) return '';
    const end = /\n\};?\n/g;
    end.lastIndex = at;
    end.exec(source);
    return source.slice(at, end.lastIndex).replace(/^const /, 'var ');
}
// The text of src/main.js from `from` up to and with the first `to` after it: for code outside a function.
export function between(from, to) {
    const at = source.indexOf(from);
    return at < 0 ? '' : source.slice(at, source.indexOf(to, at) + to.length) + '\n';
}

const classes = () => {
    const set = new Set();
    return { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c), toggle: (c, on = !set.has(c)) => (on ? set.add(c) : set.delete(c)) };
};
export function element(id = '') {
    const on = {}, attributes = {};
    return {
        id, value: '', checked: false, disabled: false, textContent: '', innerHTML: '', innerText: '', title: '', style: {}, dataset: {}, children: [], classList: classes(), on,
        addEventListener(type, f) { (on[type] ??= []).push(f); },
        setAttribute(k, v) { attributes[k] = v; },
        getAttribute: (k) => attributes[k] ?? null,
        appendChild(c) { this.children.push(c); return c; },
        append(...c) { this.children.push(...c); },
        replaceChildren(...c) { this.children = c; },
        querySelector: () => null,
        querySelectorAll: () => [],
        get firstElementChild() { return this.children[0] ?? null; },
    };
}
// names: the functions to cut; globals: what they use from the rest of src/main.js and the browser; missing(selector): true for an element the page
// does not have. Returns the context, el(id or selector) and run(code).
export function page(names, globals = {}, missing = () => false) {
    const els = {}, el = (id) => (els[id] ??= element(id));
    const one = (q) => (missing(q) ? null : el(q));
    const document = { getElementById: one, querySelector: one, querySelectorAll: () => [], createElement: () => element(), ...globals.document };
    const ctx = vm.createContext({ structuredClone, console, ...globals, document });
    ctx.window = ctx;
    vm.runInContext(names.map(cut).join(''), ctx);
    return { ctx, el, run: (code) => vm.runInContext(code, ctx) };
}
