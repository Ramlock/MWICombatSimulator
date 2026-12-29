// The runner's routes (API in panel.mjs; docs/codebase/whatif-window.md, "The runner's interface") answered by the search in this page (pageSearch.mjs), so
// the window asks both the same way: (url, options) -> { ok, body }, as whatIfRequest in src/main.js reads a runner's answer. A refusal is { ok: false,
// body: { error, ... } } with the fields the runner sends; body.otherTab: another tab of this page runs a search.
// The places routes are the runner's alone. src/main.js loads this module, and with it the search's code, when the What-if window first opens.
import { createPageSearch } from './pageSearch.mjs';

const ok = (body) => ({ ok: true, body });
const refused = (body) => ({ ok: false, body });
const answer = (body) => (body.error ? refused(body) : ok(body));

export function createPageApi(search = createPageSearch()) {
    async function route(url, options) {
        const { pathname, searchParams } = new URL(url, 'http://page');
        const [, , kind, id, act] = pathname.split('/'), post = options.method === 'POST', body = () => JSON.parse(options.body ?? 'null');
        if (kind === 'search') {
            if (post && !id) return answer(await search.start(body()));
            if (post && act === 'stop') return answer(await search.stop(id));
            if (post && act === 'done') return answer(await search.done(id, body()?.mode));
            if (!post && id && !act) { const s = await search.status(id, Number(searchParams.get('since')) || 0); return s ? ok(s) : refused({ error: 'no such search' }); }
        }
        if (kind === 'results' && !post) {
            if (!id) return ok(await search.results());
            const r = act ? act === 'rounds' && await search.rounds(id) : await search.result(id);
            return r ? ok(r) : refused({ error: 'no such result' });
        }
        return refused({ error: 'no such endpoint' });
    }
    return {
        request: async (url, options = {}) => { try { return await route(url, options); } catch (e) { return refused({ error: e.message }); } },
        cut: search.cut,
    };
}
