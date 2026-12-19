// For the page tests: the built page asks one fixed address for its What-if runner (RUNNER_URL, port 8787) and no test may use that port, so a test
// swaps the address from outside the page. The swap is a script Chrome runs before the page's own (CDP Page.addScriptToEvaluateOnNewDocument);
// the shipped page has no switch for it: a link that could point our page at another server would have that server's answers drawn in our page.
// Docs: docs/codebase/whatif-window.md, "Reaching the runner".
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNNER_URL, RUNNER_API } from '../src/whatif/runnerLink.mjs';

export const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.map': 'application/json' };

// A stand-in runner's /api/version answer that this page's version accepts (its engine is no hash: no warning).
export const TEST_VERSION = { runner: 'test-runner', engine: 'test-engine', api: RUNNER_API };

// One file of the built page, or 404.
export function sendDist(req, res) {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(dist, p === '/' ? 'index.html' : p);
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
}

// Runs in the page. The runner's address becomes `address`, and the loopback permission a stand-in that behaves as Chrome's was measured to:
// 'prompt' holds a request until the state changes, then lets it go ('granted') or fails it ('denied'); 'denied' fails it at once; 'unknown' is a
// browser without the permission (the query throws). window.__runnerPermission.set(state) changes it, with the change event.
// null: only the address is swapped, and the permission is the browser's own.
function inPage(address, runnerUrl, start) {
    const real = window.fetch.bind(window), mine = (u) => typeof u === 'string' && u.startsWith(runnerUrl), there = (u) => address + u.slice(runnerUrl.length);
    if (start === null) { window.fetch = (u, o) => real(mine(u) ? there(u) : u, o); return; }
    const p = window.__runnerPermission = new EventTarget();
    p.state = start;
    p.set = (state) => { p.state = state; p.dispatchEvent(new Event('change')); };
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = async (d) => {
        if (!['loopback-network', 'local-network-access'].includes(d?.name)) return query(d);
        if (p.state === 'unknown') throw new TypeError('not a valid enum value of type PermissionName');
        return p;
    };
    window.fetch = async (u, o) => {
        if (!mine(u)) return real(u, o);
        if (p.state === 'prompt') await new Promise((go, no) => { p.addEventListener('change', go, { once: true }); o?.signal?.addEventListener('abort', () => no(o.signal.reason)); });
        if (p.state === 'denied' || p.state === 'prompt') throw new TypeError('Failed to fetch');
        return real(there(u), o);
    };
}

// Every page loaded in `page` from now on finds its runner at `address` (no trailing slash needed), with the permission in `permission`.
export const linkRunner = (page, address, permission = 'granted') => page.send('Page.addScriptToEvaluateOnNewDocument',
    { source: `(${inPage})(${JSON.stringify(address.replace(/\/$/, ''))}, ${JSON.stringify(RUNNER_URL)}, ${JSON.stringify(permission)});` });

// Serves the built page alone on a free loopback port: { base, close }.
export async function serveDist() {
    const server = http.createServer(sendDist);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { base: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}
