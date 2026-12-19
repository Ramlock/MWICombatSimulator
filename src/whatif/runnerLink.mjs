// How the public page and the local What-if runner find each other: the one place that names both addresses and the version of what they say to
// each other, shared by the page (src/main.js) and the runner (tools/whatif/runner/server.mjs), and the page's rules for what its window shows.
// DOM-free, tested in Node (tools/test/whatif-link.mjs). Docs: docs/codebase/whatif-window.md, "Reaching the runner"; docs/codebase/whatif-runner.md, "Who may ask".
export const PAGE_ORIGIN = 'https://ramlock.github.io';
export const PAGE_URL = 'https://ramlock.github.io/MWICombatSimulator/dist/';
export const RUNNER_PORT = 8787;
export const RUNNER_URL = 'http://127.0.0.1:' + RUNNER_PORT;
// The request and answer format. Raise it whenever a request or an answer changes shape: a new search option is one (an older runner refuses an
// option it does not know), a new field the page cannot do without is another.
export const RUNNER_API = 1;
