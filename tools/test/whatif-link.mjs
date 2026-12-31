// Test: the rules of src/whatif/runnerLink.mjs (what the What-if window shows for each permission, each answer and each version) and the texts
// they need in every language. No browser, no runner. The window itself: tools/test/whatif-get-runner-page.mjs.
// Usage: node tools/test/run-tests.mjs whatif-link.mjs   Exit code 0 on pass, 1 on fail.
import './heavyrun-guard.mjs';   // first, before any other import: runs only through the test loop (docs/codebase/test-loop.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGE_ORIGIN, PAGE_URL, RUNNER_URL, RUNNER_API, onOpen, afterProbe, engineDiffers, engineOf, siteSettingsAddress, placesUsable } from '../../src/whatif/runnerLink.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let failed = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) failed++; };
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));

check('the page address is on the page origin, and the runner address is loopback', PAGE_URL.startsWith(PAGE_ORIGIN + '/') && RUNNER_URL === 'http://127.0.0.1:8787');

// When the window opens: only a granted or an unknown permission is asked through; a prompt waits for Connect; a framed page asks nothing.
same('Places can be ticked with a runner connected or before the browser was asked, in no other view', ['search', 'connect', 'old', 'checking', 'unsupported', 'waiting', 'blocked', 'other', 'newer', 'framed', undefined].filter(placesUsable), ['search', 'connect']);
same('open, prompt: Connect, no request', onOpen({ framed: false, permission: 'prompt' }), { view: 'connect', probe: false });
same('open, granted: a silent request', onOpen({ framed: false, permission: 'granted' }), { view: 'checking', probe: true });
same('open, permission unknown to the browser: a request', onOpen({ framed: false, permission: null }), { view: 'checking', probe: true });
same('open, denied: the undo pane, no request', onOpen({ framed: false, permission: 'denied' }), { view: 'blocked', probe: false });
for (const permission of ['granted', 'prompt', 'denied', null]) same(`open, framed, ${permission}: no request`, onOpen({ framed: true, permission }), { view: 'framed', probe: false });

// A request that failed: the permission says why.
for (const [permission, view] of [['granted', 'waiting'], ['denied', 'blocked'], ['prompt', 'connect'], [null, 'unsupported']]) same(`no answer, ${permission}: ${view}`, afterProbe({ permission, answer: null }), view);
// An answer: what it is, then its version.
const v = (over) => ({ runner: '1.0.0', engine: 'abcdef01', api: RUNNER_API, ...over });
const view = (answer) => afterProbe({ permission: 'granted', answer });
same('the same format: the search', view(v()), 'search');
same('the same format, another engine: still the search', view(v({ engine: '12345678' })), 'search');
same('a lower format: too old', view(v({ api: RUNNER_API - 1 })), 'old');
same('no format named: too old', view({ runner: '0.1.0', engine: 'abcdef01' }), 'old');
same('a higher format: the page is older', view(v({ api: RUNNER_API + 1 })), 'newer');
for (const [what, answer] of [['{}', {}], ['a list', []], ['a text', 'hello'], ['a number', 5], ['no engine', { runner: 'x' }], ['a runner that is no text', { runner: 1, engine: 'x' }]]) same(`an answer that is ${what}: another program`, view(answer), 'other');

check('engine: the same hash, no warning', !engineDiffers(v(), 'abcdef01'));
check('engine: another hash, a warning', engineDiffers(v(), '12345678'));
check('engine: unknown on either side, no warning', !engineDiffers(v(), null) && !engineDiffers(v({ engine: 'unknown' }), 'abcdef01') && !engineDiffers(null, 'abcdef01'));
same('engine of the page: the hash of its bundle script', engineOf(['https://x/js/i18n.js?v=11111111', PAGE_URL + 'bundle.7cac2ea5.js']), '7cac2ea5');
same('engine of the page: none in a build without a hash', engineOf(['https://x/bundle.js', 'https://x/other.bundle.7cac2ea5.js', '']), null);
check('the built page names its engine', /^[0-9a-f]{8}$/.test(engineOf([...fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"/g)].map((m) => m[1])) ?? ''));

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
same('site settings, Chrome', siteSettingsAddress(CHROME), 'chrome://settings/content/siteDetails?site=https%3A%2F%2Framlock.github.io');
same('site settings, Edge', siteSettingsAddress(CHROME + ' Edg/157.0.0.0'), 'edge://settings/content/siteDetails?site=https%3A%2F%2Framlock.github.io');

// Every text of the panes is in every language, translated, and no text still sends the reader to the runner's own page (it has none).
const texts = Object.fromEntries(['en', 'zh', 'pt'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(root, 'locales', l, 'common.json'), 'utf8')).whatIf]));
const used = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/common:whatIf\.((?:get|link)\.\w+)/g)].map((m) => m[1]);
const at = (l, key) => key.split('.').reduce((o, k) => o?.[k], texts[l]);
check('the panes use the get and link texts', new Set(used).size >= 25, String(new Set(used).size));
for (const l of ['en', 'zh', 'pt']) {
    const all = ['get', 'link'].flatMap((g) => Object.keys(texts[l][g]).map((k) => g + '.' + k));
    same(`${l}: every text the panes use is there, and none is left over`, [used.filter((k) => !at(l, k)), all.filter((k) => !used.includes(k))], [[], []]);
    check(`${l}: no text names the runner's old page`, !all.some((k) => at(l, k).includes('127.0.0.1')));
    if (l !== 'en') same(`${l}: no text is left in English`, all.filter((k) => at(l, k) === at('en', k)), []);
}

console.log(failed ? failed + ' FAILED' : 'PASS');
process.exit(failed ? 1 : 0);
