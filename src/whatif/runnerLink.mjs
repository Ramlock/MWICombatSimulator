// How the public page and the local What-if runner find each other: the one place that names both addresses and the version of what they say to
// each other, shared by the page (src/main.js) and the runner (tools/whatif/runner/server.mjs), and the page's rules for what its window shows.
// DOM-free, tested in Node (tools/test/whatif-link.mjs). Docs: docs/codebase/whatif-window.md, "Reaching the runner"; docs/codebase/whatif-runner.md, "Who may ask".
export const PAGE_ORIGIN = 'https://ramlock.github.io';
export const PAGE_URL = 'https://ramlock.github.io/MWICombatSimulator/dist/';
export const RUNNER_PORT = 8787;
export const RUNNER_URL = 'http://127.0.0.1:' + RUNNER_PORT;
// The request and answer format. Raise it whenever a request or an answer changes shape: a new search option is one (an older runner refuses an
// option it does not know), a new field the page cannot do without is another.
export const RUNNER_API = 4; // 4: how sure a search must be (`sure`); 3: a dungeon as the zone, the goals runs and tokens, options.tokens

export const RUNNER_TIMEOUT_MS = 3000; // every request to the runner
export const RUNNER_RETRY_MS = 3000;   // how often an open window asks again for a runner that does not answer
// The browser permission for requests to this PC, by its name and by the older alias a browser may still know it under.
export const PERMISSION_NAMES = ['loopback-network', 'local-network-access'];

// The window's views (the panes of index.html, shown by data-runner-view): 'search', 'old' (the search pane, starts refused), and the panes
// 'checking', 'connect', 'unsupported', 'waiting', 'blocked', 'other', 'newer', 'framed'.
// What the window does when it opens: { view, probe }. `permission` is 'prompt', 'granted', 'denied', or null when the browser does not know the
// permission. A probe is sent only where it cannot raise the browser's prompt: 'prompt' waits for a click on Connect (or on Start with Places ticked, which connects first). A framed page asks nothing.
export function onOpen({ framed, permission }) {
    if (framed) return { view: 'framed', probe: false };
    if (permission === 'denied') return { view: 'blocked', probe: false };
    if (permission === 'prompt') return { view: 'connect', probe: false };
    return { view: 'checking', probe: true };
}

// The view after a request for /api/version. `answer`: its body, or null when the request failed. A closed port, a blocked permission and a runner
// that refuses the page all fail alike, so the permission, read after the request, says which it was.
export function afterProbe({ permission, answer }) {
    if (answer === null || answer === undefined) return permission === 'granted' ? 'waiting' : permission === 'denied' ? 'blocked' : permission === 'prompt' ? 'connect' : 'unsupported';
    if (typeof answer !== 'object' || typeof answer.runner !== 'string' || typeof answer.engine !== 'string') return 'other';
    const api = Number.isInteger(answer.api) ? answer.api : 0; // a runner from before `api` sends none
    return api < RUNNER_API ? 'old' : api > RUNNER_API ? 'newer' : 'search';
}

// Whether a run of places, which only the runner does, can be asked for in this view: with a runner connected, or where the page cannot know before a click whether one is there.
export const placesUsable = (view) => view === 'search' || view === 'connect';

// Whether the runner's simulator is another release's than the page's (a warning, never a block). Unknown on either side: no warning.
export const engineDiffers = (answer, pageEngine) => !!pageEngine && /^[0-9a-f]+$/.test(answer?.engine ?? '') && answer.engine !== pageEngine;

// The page's own engine: the hash in its bundle.<hash>.js script address (webpack.config.js), null for a build without one.
export const engineOf = (scriptSrcs) => scriptSrcs.map((s) => /(?:^|\/)bundle\.([0-9a-f]+)\.js(?:[?#]|$)/.exec(s)?.[1]).find(Boolean) ?? null;

// The browser's own settings page for this site's permissions, as text to copy (a page cannot link to it).
export const siteSettingsAddress = (userAgent) => (/\bEdg\//.test(userAgent) ? 'edge' : 'chrome') + '://settings/content/siteDetails?site=' + encodeURIComponent(PAGE_ORIGIN);
